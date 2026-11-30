"""People-count sensors: per radar-covered room / zone, plus the whole house."""
from __future__ import annotations

from homeassistant.components.sensor import SensorEntity, SensorStateClass
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .binary_sensor import device_info
from .const import DOMAIN, SIGNAL_OCCUPANCY
from .entities_spec import occupancy_targets


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    ents = [PeopleSensor(hass, entry, t) for t in occupancy_targets(hass.data[DOMAIN]["store"].doc) if t["radar"]]
    ents.append(PeopleSensor(hass, entry, {"key": "house", "name": "House", "kind": "house", "radar": True}))
    add(ents)


class PeopleSensor(SensorEntity):
    _attr_has_entity_name = True
    _attr_should_poll = False
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_native_unit_of_measurement = "people"
    _attr_icon = "mdi:account-multiple"

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, t: dict):
        self.hass = hass
        self._t = t
        self._attr_unique_id = f"{entry.entry_id}_{t['kind']}_{t['key']}_people"
        self._attr_name = "People tracked" if t["kind"] == "house" else f"{t['name']} people"
        self._attr_device_info = device_info(entry)
        self.entity_id = f"sensor.plan_{t['key']}_people"

    @property
    def native_value(self) -> int:
        eng = self.hass.data[DOMAIN]["engine"]
        if self._t["kind"] == "house":
            return sum(1 for t in (eng.tracker.tracks if eng.tracker else []) if t.confirmed)
        return eng.occupancy.get(self._t["key"], 0)

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_OCCUPANCY, self._update))

    @callback
    def _update(self) -> None:
        self.async_write_ha_state()
