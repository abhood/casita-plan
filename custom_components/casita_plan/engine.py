"""HA runtime around core.tracking: listens to radar + presence entities, runs the tracker, pushes tracks."""
from __future__ import annotations

import logging
import time
from typing import Any, Callable

from homeassistant.const import STATE_ON
from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_call_later, async_track_state_change_event, async_track_time_interval

from .const import SIGNAL_OCCUPANCY, SIGNAL_TRACKS
from .core.tracking import Tracker, TrackerSettings, radars_from_plan

_LOGGER = logging.getLogger(__name__)
TARGETS = (1, 2, 3)
MIN_INTERVAL = 0.1          # s: at most 10 tracker updates per second
TICK = 0.5                  # s: housekeeping tick (expires tracks when nothing changes)


def radar_entities(sensor: dict) -> dict[int, dict[str, str]]:
    """{target_n: {"x": entity_id, "y": ..., "speed": ...}} for one LD2450 sensor config."""
    explicit = sensor.get("entities") or {}
    prefix = sensor.get("entity_prefix") or (sensor.get("device") or sensor["id"]).replace("-", "_").lower()
    out: dict[int, dict[str, str]] = {}
    for n in TARGETS:
        out[n] = {k: explicit.get(f"target_{n}_{k}", f"sensor.{prefix}_target_{n}_{k}") for k in ("x", "y", "speed")}
    return out


# HA converts the LD2450's mm / mm/s into the user's unit system (inches on US installs), so scale back to mm.
_TO_MM = {"mm": 1.0, "cm": 10.0, "m": 1000.0, "in": 25.4, "ft": 304.8, "yd": 914.4,
          "mm/s": 1.0, "cm/s": 10.0, "m/s": 1000.0, "in/s": 25.4, "ft/s": 304.8,
          "km/h": 1000 / 3.6, "mph": 447.04}


def _num(state) -> float | None:
    """Numeric state in mm (or mm/s), whatever unit HA displays it in."""
    if state is None or state.state in ("unknown", "unavailable", ""):
        return None
    try:
        value = float(state.state)
    except ValueError:
        return None
    unit = state.attributes.get("unit_of_measurement")
    return value * _TO_MM.get(unit, 1.0)


class PlanEngine:
    def __init__(self, hass: HomeAssistant):
        self.hass = hass
        self.floor: dict = {}
        self.tracker: Tracker | None = None
        self._unsubs: list[CALLBACK_TYPE] = []
        self._radar_ents: dict[str, dict[int, dict[str, str]]] = {}
        self._presence: dict[str, list[str]] = {}      # entity -> rooms
        self._listeners: set[Callable[[dict], None]] = set()
        self._pending: CALLBACK_TYPE | None = None
        self._last_run = 0.0
        self.occupancy: dict[str, int] = {}
        self.present_rooms: set[str] = set()
        self.last_payload: dict[str, Any] = {"tracks": [], "raw": [], "ts": 0}

    # ------------------------------------------------------------------ lifecycle
    @callback
    def async_configure(self, doc: dict) -> None:
        self.async_stop()
        self.floor = (doc.get("floors") or [{}])[0]
        radars = radars_from_plan(self.floor)
        settings = TrackerSettings(**(doc.get("tracking") or {}))
        self.tracker = Tracker(self.floor.get("rooms", []), self.floor.get("zones", []), radars, settings)
        sensors = {s["id"]: s for s in self.floor.get("sensors", []) or []}
        self._radar_ents = {r.id: radar_entities(sensors[r.id]) for r in radars}
        self._presence = {}
        for s in sensors.values():
            if s.get("kind") in ("motion", "occupancy", "presence", "ld2410", "mmwave") and s.get("entity") and s.get("rooms"):
                self._presence.setdefault(s["entity"], []).extend(s["rooms"])
        watch = [e for tm in self._radar_ents.values() for t in tm.values() for e in t.values()] + list(self._presence)
        if watch:
            self._unsubs.append(async_track_state_change_event(self.hass, watch, self._on_state))
        self._unsubs.append(async_track_time_interval(self.hass, self._on_tick, _td(TICK)))
        self._recompute_presence()
        self._run()
        _LOGGER.debug("engine: %d radars, %d presence entities", len(radars), len(self._presence))

    @callback
    def async_stop(self) -> None:
        for u in self._unsubs:
            u()
        self._unsubs = []
        if self._pending:
            self._pending()
            self._pending = None

    # ------------------------------------------------------------------ listeners
    @callback
    def subscribe(self, cb: Callable[[dict], None]) -> CALLBACK_TYPE:
        self._listeners.add(cb)
        cb(self.last_payload)

        @callback
        def _unsub():
            self._listeners.discard(cb)
        return _unsub

    # ------------------------------------------------------------------ events
    @callback
    def _on_state(self, event: Event) -> None:
        if event.data["entity_id"] in self._presence:
            self._recompute_presence()
        self._schedule()

    @callback
    def _on_tick(self, _now) -> None:
        if self.tracker and (self.tracker.tracks or self.last_payload["raw"]):
            self._schedule()

    @callback
    def _schedule(self) -> None:
        if self._pending:
            return
        wait = max(0.0, MIN_INTERVAL - (time.monotonic() - self._last_run))

        @callback
        def _fire(_now=None):
            self._pending = None
            self._run()
        self._pending = async_call_later(self.hass, wait, _fire) if wait > 0 else None
        if wait <= 0:
            _fire()

    @callback
    def _recompute_presence(self) -> None:
        rooms: set[str] = set()
        for ent, rs in self._presence.items():
            st = self.hass.states.get(ent)
            if st and st.state == STATE_ON:
                rooms.update(rs)
        if rooms != self.present_rooms:
            self.present_rooms = rooms
            async_dispatcher_send(self.hass, SIGNAL_OCCUPANCY)

    # ------------------------------------------------------------------ core
    def read_raw(self) -> dict[str, list[dict]]:
        raw: dict[str, list[dict]] = {}
        for rid, tm in self._radar_ents.items():
            pts = []
            for n, ents in tm.items():
                x = _num(self.hass.states.get(ents["x"]))
                y = _num(self.hass.states.get(ents["y"]))
                if x is None or y is None or (x == 0 and y == 0):
                    continue
                pts.append({"x": x, "y": y, "speed": _num(self.hass.states.get(ents["speed"])) or 0.0, "n": n})
            raw[rid] = pts
        return raw

    @callback
    def _run(self) -> None:
        if not self.tracker:
            return
        self._last_run = time.monotonic()
        now = time.time()
        raw = self.read_raw()
        tracks = self.tracker.update(now, raw, self.present_rooms)
        self.last_payload = {
            "ts": now,
            "tracks": [t.as_dict(now) for t in tracks],
            "raw": [{"sensor": rid, "n": p["n"], "x": p["x"], "y": p["y"], "speed": p["speed"]}
                    for rid, pts in raw.items() for p in pts],
            "present_rooms": sorted(self.present_rooms),
        }
        for cb in list(self._listeners):
            try:
                cb(self.last_payload)
            except Exception:  # noqa: BLE001 - one bad subscriber must not stop the others
                _LOGGER.exception("track subscriber failed")
        # websocket subscribers listen on the dispatcher, so they survive an integration reload (new engine instance)
        async_dispatcher_send(self.hass, SIGNAL_TRACKS, self.last_payload)
        occ = self.tracker.occupancy()
        if occ != self.occupancy:
            self.occupancy = occ
            async_dispatcher_send(self.hass, SIGNAL_OCCUPANCY)


def _td(seconds: float):
    from datetime import timedelta
    return timedelta(seconds=seconds)
