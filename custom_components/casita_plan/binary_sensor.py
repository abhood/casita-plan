"""Occupied binary_sensors per covered room and per zone (radar tracks OR the room's presence/PIR sensors), and an
active binary_sensor per room or zone with an `activity` block (its rules: occupied, someone walked in from a room or
is about to, until they are seen coming out or max_s passes)."""
from __future__ import annotations

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.util import dt as dt_util

from .const import DOMAIN, SIGNAL_OCCUPANCY
from .entities_spec import activity_targets, occupancy_targets


def device_info(entry: ConfigEntry) -> DeviceInfo:
    return DeviceInfo(identifiers={(DOMAIN, entry.entry_id)}, name="Casita Plan", manufacturer="Casita Plan",
                      model="Floor plan tracker")


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    doc = hass.data[DOMAIN]["store"].doc
    add([OccupiedSensor(hass, entry, t) for t in occupancy_targets(doc)] + [ActiveSensor(hass, entry, t) for t in activity_targets(doc)])


class OccupiedSensor(BinarySensorEntity):
    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_device_class = BinarySensorDeviceClass.OCCUPANCY

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, t: dict):
        self.hass = hass
        self._t = t
        self._attr_unique_id = f"{entry.entry_id}_{t['kind']}_{t['key']}_occupied"
        self._attr_name = f"{t['name']} occupied" if t["kind"] == "room" else f"Zone {t['name']} occupied"
        self._attr_device_info = device_info(entry)
        self.entity_id = f"binary_sensor.plan_{t['key']}_occupied"

    @property
    def is_on(self) -> bool:
        eng = self.hass.data[DOMAIN]["engine"]
        return eng.occupancy.get(self._t["key"], 0) > 0 or (self._t["kind"] == "room" and self._t["key"] in eng.present_rooms)

    @property
    def extra_state_attributes(self):
        eng = self.hass.data[DOMAIN]["engine"]
        attrs = {"people": eng.occupancy.get(self._t["key"], 0), "radar_covered": self._t["radar"],
                 "presence_sensor_on": self._t["key"] in eng.present_rooms, "floor": self._t.get("floor")}
        names = sorted({t.name for t in eng.tracks if t.name and t.counted
                        and (t.room == self._t["key"] or self._t["key"] in t.zones)})
        if names:
            attrs["names"] = names
        return attrs

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_OCCUPANCY, self._update))

    @callback
    def _update(self) -> None:
        self.async_write_ha_state()


class ActiveSensor(BinarySensorEntity):
    """Someone is in this space by its activity rules (also while no radar sees them there)."""
    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_device_class = BinarySensorDeviceClass.OCCUPANCY

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, t: dict):
        self.hass = hass
        self._t = t
        self._attr_unique_id = f"{entry.entry_id}_{t['kind']}_{t['key']}_active"
        self._attr_name = f"{t['name']} active" if t["kind"] == "room" else f"Zone {t['name']} active"
        self._attr_device_info = device_info(entry)
        self._attr_icon = "mdi:account-arrow-right"
        self.entity_id = f"binary_sensor.plan_{t['key']}_active"

    def _state(self) -> dict | None:
        return self.hass.data[DOMAIN]["engine"].activity_state(self._t["key"])

    @property
    def available(self) -> bool:
        return self._state() is not None

    @property
    def is_on(self) -> bool:
        st = self._state()
        return bool(st and st["active"])

    @property
    def extra_state_attributes(self):
        st = dict(self._state() or {})
        st.pop("active", None)
        for k in ("since", "release_at"):
            if st.get(k):
                st[k] = dt_util.utc_from_timestamp(st[k]).isoformat()
        return {**st, "floor": self._t.get("floor")}

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_OCCUPANCY, self._update))

    @callback
    def _update(self) -> None:
        self.async_write_ha_state()
