"""Event entities: one per radar-covered room and per zone, firing enter / leave (with the doorway used), and for rooms
`approach` when someone is about to walk in (a second or two of warning, e.g. to pre-light a hallway)."""
from __future__ import annotations

from homeassistant.components.event import EventEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .binary_sensor import device_info
from .const import DOMAIN, SIGNAL_EVENT
from .entities_spec import occupancy_targets


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    add([MovementEvent(entry, t) for t in occupancy_targets(hass.data[DOMAIN]["store"].doc) if t["radar"]])


def movement(target: dict, e: dict) -> tuple[str, dict] | None:
    """(event_type, attributes) for a tracker transition `e`, as seen by the room / zone `target`, or None."""
    key, typ = target["key"], e.get("type")
    extra: dict = {"track": e.get("track")}
    if e.get("name"):
        extra["person"] = e["name"]
    if target["kind"] == "room":
        if typ == "room" and e.get("to") == key:
            return "enter", {**extra, "from": e.get("from"), "via": e.get("via")}
        if typ == "room" and e.get("from") == key:
            return "leave", {**extra, "to": e.get("to"), "via": e.get("via")}
        if typ == "new" and e.get("room") == key:
            return "enter", {**extra, "from": None}
        if typ == "lost" and e.get("room") == key:
            return "leave", {**extra, "to": None}
        if typ == "approach" and e.get("to") == key:
            return "approach", {**extra, "from": e.get("room"), "via": e.get("via"), "eta": e.get("eta")}
        return None
    if typ == "zone_enter" and e.get("zone") == key:
        return "enter", extra
    if (typ == "zone_leave" and e.get("zone") == key) or (typ == "lost" and key in (e.get("zones") or [])):
        return "leave", extra
    return None


class MovementEvent(EventEntity):
    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_icon = "mdi:walk"

    def __init__(self, entry: ConfigEntry, t: dict):
        self._t = t
        self._attr_event_types = ["enter", "leave", "approach"] if t["kind"] == "room" else ["enter", "leave"]
        self._attr_unique_id = f"{entry.entry_id}_{t['kind']}_{t['key']}_movement"
        self._attr_name = f"{t['name']} movement" if t["kind"] == "room" else f"Zone {t['name']} movement"
        self._attr_device_info = device_info(entry)
        self.entity_id = f"event.plan_{t['key']}_movement"

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_EVENT, self._on_event))

    @callback
    def _on_event(self, e: dict) -> None:
        m = movement(self._t, e)
        if m:
            self._trigger_event(*m)
            self.async_write_ha_state()
