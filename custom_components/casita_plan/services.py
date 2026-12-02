"""Services with response data, so scripts and AI assistants (e.g. through the Home Assistant MCP server) can read and
edit the plan (casita_plan.get_plan, casita_plan.upsert, casita_plan.remove, casita_plan.validate) and read what is
happening right now (casita_plan.get_status)."""
from __future__ import annotations

import copy
from typing import Any

import voluptuous as vol

from homeassistant.core import HomeAssistant, ServiceCall, ServiceResponse, SupportsResponse
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import config_validation as cv

from .const import DOMAIN
from .core.model import COLLECTIONS, validate
from .store import RevisionConflict

SCHEMA_SUMMARY = """Casita Plan model (YAML/JSON). Units: feet. x grows east (right), y grows SOUTH (down). Headings: degrees
clockwise from plan-up (0 = north/up, 90 = east). Points are [x, y]; polygons are lists of points (>= 3, not closed).
Every item has a unique lowercase id ([a-z0-9][a-z0-9_-]*) across the whole plan. Collections per floor:
- rooms: {id, name, area?, polygon, label_at?}   (inside faces of the walls)
- walls: {id, a, b, thickness, exterior?}        (centre line)
- openings: {id, kind: door|double_door|french_door|pocket_door|bifold|bypass|barn_door|dutch_door|gate|window|casement|bay_window|slider|garage_door|opening, a, b, entity?, lock?, hinge?, swing_to?}
- lights: {id, at | path, entity (light.*/switch.*), fan?, model?, finish?, glass?, size?, rotate?}
- sensors: ld2450 radar {id, kind: ld2450, at, heading, fov: 120, range: 19.7, device (ESPHome node name), coverage: [room ids],
  status: proposed|active|disabled, mirror?}; presence {id, kind: motion|occupancy|presence|ld2410|mmwave, at, entity,
  rooms: [room ids]}; camera {id, kind: camera, at, heading, fov, range, entity}
- zones: {id, kind: zone|ignore, name, polygon, type?: seating|bed|workstation|bath (keeps a still person counted),
  hold_s?, hold_max_s?, hold_when? (entity: use hold_max_s while on), min_dwell_s?,
  active_when? (ignore zones: only while entity on)}
- labels: {id, text, at, size?}
- devices: {id, kind: thermostat|vacuum|energy|car|appliance|media|reading|alarm|cover, at, entity?/...};
  vacuum: dock? [x, y] (radar tracks that leave the dock while it cleans are not counted as people)
- objects (furniture): {id, type: bed|sofa|chair|table|desk|cabinet|counter|island|toilet|tub|shower|sink|fridge|range|washer|
  dryer|dishwasher|tv|rug|plant|car|stairs|rect|circle|polygon|text, at, w?, d?, rotate?}
Build order that works: rooms -> walls -> openings -> lights matched to light.* entities -> sensors -> zones."""

ITEM = vol.Schema({vol.Required("collection"): vol.In(COLLECTIONS), vol.Required("item"): dict,
                   vol.Optional("floor"): cv.string})
UPSERT_SCHEMA = vol.Schema({vol.Required("items"): [ITEM], vol.Optional("base_revision"): vol.Coerce(int),
                            vol.Optional("managed_by"): cv.string})
REMOVE_SCHEMA = vol.Schema({vol.Required("ids"): vol.All(cv.ensure_list, [cv.string]),
                            vol.Optional("base_revision"): vol.Coerce(int)})
VALIDATE_SCHEMA = vol.Schema({vol.Optional("plan"): dict, vol.Optional("items"): [ITEM]})
GET_SCHEMA = vol.Schema({vol.Optional("floor"): cv.string, vol.Optional("include_schema", default=True): cv.boolean})
STATUS_SCHEMA = vol.Schema({})


def _find(doc: dict, item_id: str) -> tuple[dict, str, int] | None:
    for f in doc.get("floors") or []:
        for coll in COLLECTIONS:
            for i, it in enumerate(f.get(coll) or []):
                if it.get("id") == item_id:
                    return f, coll, i
    return None


def apply_upserts(doc: dict, items: list[dict], managed_by: str | None = None) -> tuple[dict, list[str]]:
    """Return (new doc, change notes). Existing items are merged (a key set to null is removed); new ones appended."""
    doc = copy.deepcopy(doc)
    notes = []
    floors = doc.setdefault("floors", [])
    for n, entry in enumerate(items):
        coll, item = entry["collection"], dict(entry["item"])
        if not isinstance(item.get("id"), str):
            raise ServiceValidationError(f"items[{n}]: item needs an id")
        if managed_by:
            item["managed_by"] = managed_by
        hit = _find(doc, item["id"])
        if hit:
            f, old_coll, i = hit
            if old_coll != coll:
                raise ServiceValidationError(f"items[{n}]: id {item['id']} already exists in {old_coll}, not {coll}")
            merged = {**f[old_coll][i], **item}
            f[old_coll][i] = {k: v for k, v in merged.items() if v is not None}
            notes.append(f"updated {coll}[{item['id']}]")
        else:
            fid = entry.get("floor")
            f = next((x for x in floors if x.get("id") == fid), None) if fid else (floors[0] if floors else None)
            if f is None:
                raise ServiceValidationError(f"items[{n}]: no floor {fid!r}")
            f.setdefault(coll, []).append({k: v for k, v in item.items() if v is not None})
            notes.append(f"added {coll}[{item['id']}]")
    return doc, notes


def _check(doc: dict) -> None:
    errs = validate(doc)
    if errs:
        raise ServiceValidationError("invalid plan: " + "; ".join(errs[:15]))


async def _save(hass: HomeAssistant, doc: dict, base_revision: int | None) -> dict:
    store = hass.data[DOMAIN]["store"]
    current = int(store.doc.get("revision", 0))
    if base_revision is not None and base_revision != current:
        raise ServiceValidationError(f"the plan is at revision {current}, not {base_revision}: get_plan again and retry")
    try:
        return await store.async_save(doc, current)
    except RevisionConflict as err:
        raise ServiceValidationError(str(err)) from err
    except ValueError as err:
        raise ServiceValidationError(str(err)) from err


def async_register(hass: HomeAssistant) -> None:
    async def get_plan(call: ServiceCall) -> ServiceResponse:
        doc = hass.data[DOMAIN]["store"].doc
        if call.data.get("floor"):
            doc = {**doc, "floors": [f for f in doc.get("floors") or [] if f.get("id") == call.data["floor"]]}
        out: dict[str, Any] = {"revision": doc.get("revision"), "plan": doc}
        if call.data.get("include_schema", True):
            out["schema"] = SCHEMA_SUMMARY
        return out

    async def upsert(call: ServiceCall) -> ServiceResponse:
        doc, notes = apply_upserts(hass.data[DOMAIN]["store"].doc, call.data["items"], call.data.get("managed_by"))
        _check(doc)
        saved = await _save(hass, doc, call.data.get("base_revision"))
        return {"revision": saved["revision"], "changes": notes}

    async def remove(call: ServiceCall) -> ServiceResponse:
        doc = copy.deepcopy(hass.data[DOMAIN]["store"].doc)
        removed, missing = [], []
        for item_id in call.data["ids"]:
            hit = _find(doc, item_id)
            if not hit:
                missing.append(item_id)
                continue
            f, coll, i = hit
            f[coll].pop(i)
            removed.append(f"{coll}[{item_id}]")
        if missing:
            raise ServiceValidationError(f"no such ids: {', '.join(missing)}")
        _check(doc)
        saved = await _save(hass, doc, call.data.get("base_revision"))
        return {"revision": saved["revision"], "removed": removed}

    async def validate_svc(call: ServiceCall) -> ServiceResponse:
        if "plan" in call.data:
            doc = call.data["plan"]
            notes: list[str] = []
        else:
            try:
                doc, notes = apply_upserts(hass.data[DOMAIN]["store"].doc, call.data.get("items") or [])
            except ServiceValidationError as err:
                return {"valid": False, "errors": [str(err)]}
        errs = validate(doc)
        return {"valid": not errs, "errors": errs, "changes": notes}

    async def get_status(call: ServiceCall) -> ServiceResponse:
        """Who is where right now: people per room and zone, named people, open doors and the last transitions."""
        return hass.data[DOMAIN]["engine"].status()

    hass.services.async_register(DOMAIN, "get_plan", get_plan, GET_SCHEMA, supports_response=SupportsResponse.ONLY)
    hass.services.async_register(DOMAIN, "get_status", get_status, STATUS_SCHEMA, supports_response=SupportsResponse.ONLY)
    hass.services.async_register(DOMAIN, "upsert", upsert, UPSERT_SCHEMA, supports_response=SupportsResponse.OPTIONAL)
    hass.services.async_register(DOMAIN, "remove", remove, REMOVE_SCHEMA, supports_response=SupportsResponse.OPTIONAL)
    hass.services.async_register(DOMAIN, "validate", validate_svc, VALIDATE_SCHEMA, supports_response=SupportsResponse.ONLY)
