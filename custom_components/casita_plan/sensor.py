"""People-count sensors (per radar-covered room / zone, plus the whole house), zone dwell time, and named people."""
from __future__ import annotations

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import UnitOfTime
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .binary_sensor import device_info
from .const import DOMAIN, SIGNAL_OCCUPANCY
from .entities_spec import occupancy_targets, people_targets


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, add: AddEntitiesCallback) -> None:
    doc = hass.data[DOMAIN]["store"].doc
    targets = occupancy_targets(doc)
    ents: list[SensorEntity] = [PeopleSensor(hass, entry, t) for t in targets if t["radar"]]
    ents.append(PeopleSensor(hass, entry, {"key": "house", "name": "House", "kind": "house", "radar": True}))
    ents += [DwellSensor(hass, entry, t) for t in targets if t["kind"] == "zone"]
    ents += [PersonRoomSensor(hass, entry, p) for p in people_targets(doc)]
    add(ents)


class _Base(SensorEntity):
    _attr_has_entity_name = True
    _attr_should_poll = False

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_OCCUPANCY, self._update))

    @callback
    def _update(self) -> None:
        self.async_write_ha_state()

    @property
    def _eng(self):
        return self.hass.data[DOMAIN]["engine"]


class PeopleSensor(_Base):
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
        if self._t["kind"] == "house":
            return sum(1 for t in self._eng.tracks if t.counted)
        return self._eng.occupancy.get(self._t["key"], 0)


class DwellSensor(_Base):
    """Seconds the longest-present person has been in the zone (0 when empty)."""
    _attr_device_class = SensorDeviceClass.DURATION
    _attr_native_unit_of_measurement = UnitOfTime.SECONDS
    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_icon = "mdi:timer-outline"

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, t: dict):
        self.hass = hass
        self._t = t
        self._attr_unique_id = f"{entry.entry_id}_zone_{t['key']}_dwell"
        self._attr_name = f"Zone {t['name']} dwell"
        self._attr_device_info = device_info(entry)
        self.entity_id = f"sensor.plan_{t['key']}_dwell"

    @property
    def native_value(self) -> int:
        return int(self._eng.dwell.get(self._t["key"], 0))


class PersonRoomSensor(_Base):
    """The room a named person's radar track is in (from the plan's `people:` list); unknown while no track is bound."""
    _attr_icon = "mdi:account-search"

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry, p: dict):
        self.hass = hass
        self._p = p
        self._attr_unique_id = f"{entry.entry_id}_person_{p['key']}_room"
        self._attr_name = f"{p['name']} room"
        self._attr_device_info = device_info(entry)
        self.entity_id = f"sensor.plan_{p['key']}_room"

    @property
    def native_value(self) -> str | None:
        return self._eng.person_rooms.get(self._p["name"])

    @property
    def extra_state_attributes(self):
        p = self._eng.identities.people.get(self._p["name"])
        if not p:
            return None
        return {"tracking": p.state, "zones": p.zones, "track": p.track, "presence_rooms": p.presence}
