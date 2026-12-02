"""Websocket API for the panel / card."""
from __future__ import annotations

import base64
import binascii
import re
import time
from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.helpers.dispatcher import async_dispatcher_connect

from .const import DOMAIN, SIGNAL_PLAN, SIGNAL_TRACKS
from .core.calibration import solve_pose
from .core.coverage import coverage_map, suggest_coverage
from .store import RevisionConflict

TARGET_RE = re.compile(r"^sensor\.(.+)_target_1_x$")
MAX_UPLOAD = 15 * 1024 * 1024
IMAGE_TYPES = (".svg", ".png", ".jpg", ".jpeg", ".webp")


def async_register(hass: HomeAssistant) -> None:
    for cmd in (ws_plan_get, ws_plan_save, ws_plan_subscribe, ws_tracks_subscribe, ws_assets, ws_upload,
                ws_discover, ws_calibrate, ws_coverage, ws_coverage_suggest, ws_heatmap, ws_learn_start, ws_learn_stop, ws_ghosts,
                ws_record_start, ws_record_stop, ws_recordings, ws_events):
        websocket_api.async_register_command(hass, cmd)


def _data(hass: HomeAssistant):
    return hass.data[DOMAIN]


def _floor(hass: HomeAssistant, floor_id: str | None) -> dict:
    floors = _data(hass)["store"].doc.get("floors") or [{}]
    return next((f for f in floors if f.get("id") == floor_id), floors[0])


# ---------------------------------------------------------------------------------------------- plan
@websocket_api.websocket_command({vol.Required("type"): "casita_plan/plan/get"})
@websocket_api.async_response
async def ws_plan_get(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    store = _data(hass)["store"]
    await store.async_reload_if_changed()
    connection.send_result(msg["id"], {"plan": store.doc, "can_edit": connection.user.is_admin})


@websocket_api.websocket_command({
    vol.Required("type"): "casita_plan/plan/save",
    vol.Required("plan"): dict,
    vol.Required("base_revision"): int,
})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_plan_save(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    store = _data(hass)["store"]
    try:
        doc = await store.async_save(msg["plan"], msg["base_revision"])
    except RevisionConflict as err:
        connection.send_error(msg["id"], "revision_conflict", str(err))
        return
    except ValueError as err:
        connection.send_error(msg["id"], "invalid_plan", str(err))
        return
    connection.send_result(msg["id"], {"revision": doc["revision"]})


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/plan/subscribe"})
@callback
def ws_plan_subscribe(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Push the whole plan whenever it is saved (by any client, a service call, or edited on disk)."""

    @callback
    def _send(doc):
        connection.send_message(websocket_api.event_message(msg["id"], {"plan": doc}))

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_PLAN, _send)
    connection.send_result(msg["id"])
    # push the current plan at once, so a client that reconnects after a save elsewhere is not left on a stale copy
    data = hass.data.get(DOMAIN)
    if data and data.get("store") and data["store"].doc:
        _send(data["store"].doc)


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/tracks/subscribe"})
@callback
def ws_tracks_subscribe(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    @callback
    def _send(payload: dict):
        connection.send_message(websocket_api.event_message(msg["id"], payload))

    # via the dispatcher, not the engine instance: an integration reload replaces the engine and must not end the stream
    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_TRACKS, _send)
    connection.send_result(msg["id"])
    data = hass.data.get(DOMAIN)
    if data and data.get("engine"):
        _send(data["engine"].last_payload)


# ---------------------------------------------------------------------------------------------- assets
@websocket_api.websocket_command({vol.Required("type"): "casita_plan/assets"})
@websocket_api.async_response
async def ws_assets(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    store = _data(hass)["store"]

    def _list():
        out = []
        for base in (store.dir, store.dir / "assets"):
            if base.exists():
                out += [p.name for p in base.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_TYPES]
        return sorted(set(out))
    connection.send_result(msg["id"], {"assets": await hass.async_add_executor_job(_list)})


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/assets/upload", vol.Required("name"): str,
                                  vol.Required("data"): str})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_upload(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Store a background image (base64, optionally a data: URL) in /config/casita_plan/assets/."""
    name = re.sub(r"[^A-Za-z0-9._-]+", "_", msg["name"]).lstrip(".")
    if not name or not name.lower().endswith(IMAGE_TYPES):
        connection.send_error(msg["id"], "invalid", f"the file must be one of {', '.join(IMAGE_TYPES)}")
        return
    try:
        raw = base64.b64decode(msg["data"].split(",", 1)[-1], validate=True)
    except (binascii.Error, ValueError):
        connection.send_error(msg["id"], "invalid", "data is not base64")
        return
    if len(raw) > MAX_UPLOAD:
        connection.send_error(msg["id"], "too_large", "images must be under 15 MB")
        return
    dest = _data(hass)["store"].dir / "assets" / name

    def _write():
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(raw)
    await hass.async_add_executor_job(_write)
    connection.send_result(msg["id"], {"name": name, "bytes": len(raw)})


# ---------------------------------------------------------------------------------------------- radar tools
@websocket_api.websocket_command({vol.Required("type"): "casita_plan/radars/discover"})
@callback
def ws_discover(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Every device with LD2450-style target entities (Casita nodes, Everything Presence Lite, Apollo MTR-1, ...)."""
    ents, devs = er.async_get(hass), dr.async_get(hass)
    data = hass.data.get(DOMAIN) or {}
    in_plan: dict[str, str] = {}
    for floor in data["store"].doc.get("floors") or [] if data.get("store") else []:
        for s in floor.get("sensors", []) or []:
            if s.get("kind") == "ld2450":
                in_plan[s.get("entity_prefix") or (s.get("device") or s["id"]).replace("-", "_").lower()] = s["id"]
    health = data["engine"].health if data.get("engine") else {}
    seen: set[str] = set()
    out = []
    for eid in sorted(set(hass.states.async_entity_ids("sensor")) | {e.entity_id for e in ents.entities.values()}):
        m = TARGET_RE.match(eid)
        if not m or m.group(1) in seen:
            continue
        prefix = m.group(1)
        seen.add(prefix)
        entry = ents.async_get(eid)
        dev = devs.async_get(entry.device_id) if entry and entry.device_id else None
        radar = in_plan.get(prefix)
        st = hass.states.get(eid)
        out.append({
            "prefix": prefix,
            "device": prefix.replace("_", "-"),
            "name": (dev.name_by_user or dev.name) if dev else prefix.replace("_", " ").title(),
            "manufacturer": dev.manufacturer if dev else None,
            "model": dev.model if dev else None,
            "area": dev.area_id if dev else None,
            "in_plan": radar,
            "frames": bool(radar and radar in health and health[radar].source == "frames"),
            "available": bool(st and st.state not in ("unavailable", "unknown")),
        })
    connection.send_result(msg["id"], {"radars": sorted(out, key=lambda r: r["name"] or "")})


@websocket_api.websocket_command({
    vol.Required("type"): "casita_plan/calibrate/solve",
    vol.Required("pairs"): list,                     # [[[x_mm, y_mm], [px_ft, py_ft]], ...]
    vol.Optional("mirror"): vol.Any(None, bool),
    vol.Optional("mount"): vol.Any(None, list),
})
@callback
def ws_calibrate(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    try:
        pairs = [((float(p[0][0]), float(p[0][1])), (float(p[1][0]), float(p[1][1]))) for p in msg["pairs"]]
        mount = msg.get("mount")
        fit = solve_pose(pairs, mirror=msg.get("mirror"), mount=(float(mount[0]), float(mount[1])) if mount else None)
    except (ValueError, IndexError, TypeError) as err:
        connection.send_error(msg["id"], "invalid", str(err))
        return
    connection.send_result(msg["id"], fit.as_dict())


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/coverage", vol.Optional("floor"): str,
                                  vol.Optional("step", default=1.0): vol.Coerce(float)})
@websocket_api.async_response
async def ws_coverage(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    floor = _floor(hass, msg.get("floor"))
    connection.send_result(msg["id"], await hass.async_add_executor_job(coverage_map, floor, max(0.25, msg["step"])))


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/coverage/suggest", vol.Required("sensor"): dict,
                                  vol.Optional("floor"): str})
@websocket_api.async_response
async def ws_coverage_suggest(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    floor = _floor(hass, msg.get("floor"))
    rooms = await hass.async_add_executor_job(suggest_coverage, msg["sensor"], floor)
    connection.send_result(msg["id"], {"rooms": rooms})


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/heatmap", vol.Optional("floor"): str})
@callback
def ws_heatmap(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    eng = _data(hass)["engine"]
    fid = msg.get("floor") or next(iter(eng.heatmaps), None)
    hm = eng.heatmaps.get(fid)
    connection.send_result(msg["id"], hm.as_dict(time.time()) if hm else {"cell": 0.5, "cells": [], "max": 0, "total": 0})


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/learn/start",
                                  vol.Optional("duration", default=600): vol.All(vol.Coerce(float), vol.Range(10, 86400))})
@websocket_api.require_admin
@callback
def ws_learn_start(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    connection.send_result(msg["id"], _data(hass)["engine"].learn_start(msg["duration"]))


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/learn/stop",
                                  vol.Optional("min_count", default=5.0): vol.Coerce(float)})
@websocket_api.require_admin
@callback
def ws_learn_stop(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    connection.send_result(msg["id"], _data(hass)["engine"].learn_stop(msg["min_count"]))


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/ghosts"})
@callback
def ws_ghosts(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Ignore-zone suggestions from tracks that sat in one spot for a long time without ever walking in."""
    connection.send_result(msg["id"], {"suggestions": _data(hass)["engine"].ghost_suggestions()})


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/record/start",
                                  vol.Optional("duration", default=300): vol.All(vol.Coerce(float), vol.Range(5, 3600))})
@websocket_api.require_admin
@callback
def ws_record_start(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    connection.send_result(msg["id"], {"file": _data(hass)["engine"].record_start(msg["duration"])})


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/record/stop"})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_record_stop(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    connection.send_result(msg["id"], {"file": await _data(hass)["engine"].async_record_stop()})


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/recordings"})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_recordings(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    d = _data(hass)["store"].dir / "recordings"

    def _list():
        if not d.exists():
            return []
        return sorted(({"file": p.name, "bytes": p.stat().st_size} for p in d.glob("*.jsonl")), key=lambda r: r["file"])
    connection.send_result(msg["id"], {"recordings": await hass.async_add_executor_job(_list)})


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/events"})
@callback
def ws_events(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """The last 50 transitions (room changes, zone enter / leave, new / lost tracks)."""
    connection.send_result(msg["id"], {"events": _data(hass)["engine"].recent_events})
