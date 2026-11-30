"""Websocket API for the panel / card."""
from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .const import DOMAIN
from .store import RevisionConflict


def async_register(hass: HomeAssistant) -> None:
    websocket_api.async_register_command(hass, ws_plan_get)
    websocket_api.async_register_command(hass, ws_plan_save)
    websocket_api.async_register_command(hass, ws_plan_subscribe)
    websocket_api.async_register_command(hass, ws_tracks_subscribe)
    websocket_api.async_register_command(hass, ws_assets)


def _data(hass: HomeAssistant):
    return hass.data[DOMAIN]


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
    """Push the whole plan whenever it is saved (by any client, or edited on disk)."""
    from homeassistant.helpers.dispatcher import async_dispatcher_connect
    from .const import SIGNAL_PLAN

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
    from homeassistant.helpers.dispatcher import async_dispatcher_connect
    from .const import SIGNAL_TRACKS

    @callback
    def _send(payload: dict):
        connection.send_message(websocket_api.event_message(msg["id"], payload))

    # via the dispatcher, not the engine instance: an integration reload replaces the engine and must not end the stream
    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_TRACKS, _send)
    connection.send_result(msg["id"])
    data = hass.data.get(DOMAIN)
    if data and data.get("engine"):
        _send(data["engine"].last_payload)


@websocket_api.websocket_command({vol.Required("type"): "casita_plan/assets"})
@websocket_api.async_response
async def ws_assets(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    store = _data(hass)["store"]

    def _list():
        out = []
        for base in (store.dir, store.dir / "assets"):
            if base.exists():
                out += [p.name for p in base.iterdir() if p.is_file() and p.suffix.lower() in (".svg", ".png", ".jpg", ".webp")]
        return sorted(set(out))
    connection.send_result(msg["id"], {"assets": await hass.async_add_executor_job(_list)})
