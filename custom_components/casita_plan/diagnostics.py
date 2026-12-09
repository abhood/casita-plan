"""Settings -> Devices & services -> Casita Plan -> Download diagnostics."""
from __future__ import annotations

import time
from typing import Any

from homeassistant.components.diagnostics import async_redact_data
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import DOMAIN

REDACT = {"people", "name", "text", "label"}


async def async_get_config_entry_diagnostics(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, Any]:
    data = hass.data.get(DOMAIN) or {}
    store, eng = data.get("store"), data.get("engine")
    doc = store.doc if store else {}
    now = time.time()
    return {
        "plan_summary": {
            "revision": doc.get("revision"),
            "floors": [{"id": f.get("id"), **{c: len(f.get(c) or []) for c in
                                              ("rooms", "walls", "openings", "lights", "sensors", "zones", "devices", "objects")}}
                       for f in doc.get("floors") or []],
            "tracking": doc.get("tracking") or {},
            "people": len(doc.get("people") or []),
        },
        "radars": [async_redact_data(s, REDACT) for f in doc.get("floors") or [] for s in f.get("sensors") or []
                   if s.get("kind") == "ld2450"],
        "zones": [async_redact_data(z, REDACT) for f in doc.get("floors") or [] for z in f.get("zones") or []],
        "health": eng.health_payload(now) if eng else {},
        "tracks": [async_redact_data(t, {"name"}) for t in (eng.last_payload.get("tracks") if eng else [])],
        "raw": eng.last_payload.get("raw") if eng else [],
        "occupancy": eng.occupancy if eng else {},
        "activity": {k: act.state(k, now) for act in (eng.activity.values() if eng else []) for k in act.spaces},
        "recent_events": [async_redact_data(e, {"name"}) for e in (eng.recent_events if eng else [])],
    }
