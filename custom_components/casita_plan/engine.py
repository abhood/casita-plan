"""HA runtime around core.tracking.

Feeds one Tracker per floor from the radars' frame events (esphome.casita_plan_frame: all three targets at once) or,
as a fallback, from their per-target X/Y/speed entities. Adds presence-sensor holds, conditional ignore zones,
person naming, transition events, radar health, detection heatmaps, ignore-zone learning and frame recording.
"""
from __future__ import annotations

import json
import logging
import time
from datetime import timedelta
from pathlib import Path
from typing import Any, Callable

from homeassistant.const import STATE_ON
from homeassistant.core import CALLBACK_TYPE, Event, HomeAssistant, callback
from homeassistant.helpers import area_registry as ar
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_call_later, async_track_state_change_event, async_track_time_interval

from .const import EVENT_TRANSITION, FRAME_EVENT, PLAN_DIR, SIGNAL_EVENT, SIGNAL_OCCUPANCY, SIGNAL_TRACKS
from .core.learn import Heatmap, suggest_ignore_zones
from .core.tracking import Tracker, TrackerSettings, tracker_from_floor

_LOGGER = logging.getLogger(__name__)
TARGETS = (1, 2, 3)
MIN_INTERVAL = 0.1          # s: at most 10 tracker updates per second
TICK = 0.5                  # s: housekeeping tick (expires tracks when nothing changes)
FRAME_FRESH = 2.5           # s: a radar that sent a frame event this recently is read from frames, not entities
TRACK_ID_STRIDE = 100000    # track ids are offset per floor so they stay unique across floors
HEATMAP_HALF_LIFE = 6 * 3600
RECORD_MAX_S = 3600
PRESENCE_KINDS = ("motion", "occupancy", "presence", "ld2410", "mmwave")
INACTIVE_STATES = ("off", "unavailable", "unknown", "idle", "closed", "", "0")


def norm_device(name: str) -> str:
    return (name or "").strip().lower().replace("-", "_").replace(" ", "_")


def radar_entities(sensor: dict) -> dict[int, dict[str, str]]:
    """{target_n: {"x": entity_id, "y": ..., "speed": ...}} for one LD2450 sensor config."""
    explicit = sensor.get("entities") or {}
    prefix = sensor.get("entity_prefix") or norm_device(sensor.get("device") or sensor["id"])
    return {n: {k: explicit.get(f"target_{n}_{k}", f"sensor.{prefix}_target_{n}_{k}") for k in ("x", "y", "speed")}
            for n in TARGETS}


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
    return value * _TO_MM.get(state.attributes.get("unit_of_measurement"), 1.0)


def parse_frame(f: str) -> list[dict]:
    """"x1,y1,s1;x2,y2,s2;x3,y3,s3" -> targets (no-target slots dropped)."""
    out = []
    for n, part in enumerate(str(f).split(";"), 1):
        try:
            x, y, sp = (float(v) for v in part.split(","))
        except ValueError:
            continue
        if x == 0 and y == 0:
            continue
        out.append({"x": x, "y": y, "speed": sp, "n": n})
    return out


class RadarHealth:
    def __init__(self) -> None:
        self.last = 0.0           # last time this radar delivered data
        self.rate = 0.0           # updates / s (exponential average)
        self.source = "none"      # frames | entities | none
        self.targets = 0

    def frame(self, now: float) -> None:
        if self.last and now > self.last:
            inst = 1.0 / max(now - self.last, 1e-3)
            self.rate = 0.8 * self.rate + 0.2 * inst if self.rate else inst
        self.last = now


class PlanEngine:
    def __init__(self, hass: HomeAssistant):
        self.hass = hass
        self.doc: dict = {}
        self.trackers: dict[str, Tracker] = {}
        self._radar_floor: dict[str, str] = {}
        self._radar_ents: dict[str, dict[int, dict[str, str]]] = {}
        self._radar_link: dict[str, str] = {}
        self._device_radar: dict[str, str] = {}
        self._frames: dict[str, tuple[float, list[dict]]] = {}
        self.health: dict[str, RadarHealth] = {}
        self._presence: dict[str, list[str]] = {}      # entity -> rooms
        self._conditional: dict[str, list[tuple[str, str, str | None]]] = {}   # entity -> [(floor, zone, state)]
        self._people: list[dict] = []
        self._unsubs: list[CALLBACK_TYPE] = []
        self._listeners: set[Callable[[dict], None]] = set()
        self._pending: CALLBACK_TYPE | None = None
        self._last_run = 0.0
        self.occupancy: dict[str, int] = {}
        self.dwell: dict[str, float] = {}
        self.present_rooms: set[str] = set()
        self.person_rooms: dict[str, str | None] = {}
        self.last_payload: dict[str, Any] = {"tracks": [], "raw": [], "ts": 0}
        self.recent_events: list[dict] = []
        self.heatmaps: dict[str, Heatmap] = {}
        self.learning: dict[str, Any] | None = None
        self.recording: dict[str, Any] | None = None

    # ------------------------------------------------------------------ lifecycle
    @callback
    def async_configure(self, doc: dict) -> None:
        self.async_stop()
        self.doc = doc
        fields = TrackerSettings.__dataclass_fields__
        settings = TrackerSettings(**{k: v for k, v in (doc.get("tracking") or {}).items() if k in fields})
        self.trackers, self._radar_floor = {}, {}
        self._radar_ents, self._radar_link, self._device_radar = {}, {}, {}
        self._presence, self._conditional = {}, {}
        for i, floor in enumerate(doc.get("floors") or []):
            fid = floor.get("id", f"floor{i}")
            tr = tracker_from_floor(floor, settings)
            tr._ids = iter(range(i * TRACK_ID_STRIDE + 1, (i + 1) * TRACK_ID_STRIDE))
            self.heatmaps.setdefault(fid, Heatmap(0.5, HEATMAP_HALF_LIFE))
            self.trackers[fid] = tr
            for s in floor.get("sensors", []) or []:
                if s.get("kind") == "ld2450" and s["id"] in tr.radars:
                    self._radar_floor[s["id"]] = fid
                    self._radar_ents[s["id"]] = radar_entities(s)
                    prefix = s.get("entity_prefix") or norm_device(s.get("device") or s["id"])
                    self._radar_link[s["id"]] = f"binary_sensor.{prefix}_radar_link"
                    self._device_radar[norm_device(s.get("device") or s.get("entity_prefix") or s["id"])] = s["id"]
                    self.health.setdefault(s["id"], RadarHealth())
                elif s.get("kind") in PRESENCE_KINDS and s.get("entity") and s.get("rooms"):
                    self._presence.setdefault(s["entity"], []).extend(s["rooms"])
            for z in floor.get("zones", []) or []:
                if z.get("kind") == "ignore" and z.get("active_when"):
                    self._conditional.setdefault(z["active_when"], []).append((fid, z["id"], z.get("active_state")))
        self.health = {k: v for k, v in self.health.items() if k in self._radar_floor}
        self._people = [p for p in doc.get("people") or [] if p.get("entity") and p.get("name")]

        watch = [e for tm in self._radar_ents.values() for t in tm.values() for e in t.values()]
        watch += list(self._presence) + list(self._conditional) + [p["entity"] for p in self._people]
        if watch:
            self._unsubs.append(async_track_state_change_event(self.hass, sorted(set(watch)), self._on_state))
        self._unsubs.append(self.hass.bus.async_listen(FRAME_EVENT, self._on_frame))
        self._unsubs.append(async_track_time_interval(self.hass, self._on_tick, timedelta(seconds=TICK)))
        self._recompute_presence()
        self._recompute_conditional()
        self._run()
        _LOGGER.debug("engine: %d floors, %d radars, %d presence entities", len(self.trackers), len(self._radar_floor),
                      len(self._presence))

    @callback
    def async_stop(self) -> None:
        for u in self._unsubs:
            u()
        self._unsubs = []
        if self._pending:
            self._pending()
            self._pending = None

    @property
    def tracks(self) -> list:
        return [t for tr in self.trackers.values() for t in tr.tracks]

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
        eid = event.data["entity_id"]
        if eid in self._presence:
            self._recompute_presence()
        if eid in self._conditional:
            self._recompute_conditional()
        self._schedule()

    @callback
    def _on_frame(self, event: Event) -> None:
        rid = self._device_radar.get(norm_device(event.data.get("device", "")))
        if not rid:
            return
        now = time.time()
        self._frames[rid] = (now, parse_frame(event.data.get("f", "")))
        self.health[rid].frame(now)
        self._schedule()

    @callback
    def _on_tick(self, _now) -> None:
        now = time.time()
        if self.learning and now >= self.learning["until"]:
            self.learning["done"] = True
        if self.recording and now >= self.recording["until"]:
            self.hass.async_create_task(self.async_record_stop())
        if any(tr.tracks for tr in self.trackers.values()) or self.last_payload["raw"] or self.learning or self.recording \
                or self._radar_floor:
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
        if wait > 0:
            self._pending = async_call_later(self.hass, wait, _fire)
        else:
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

    @callback
    def _recompute_conditional(self) -> None:
        inactive: dict[str, set[str]] = {fid: set() for fid in self.trackers}
        for ent, zones in self._conditional.items():
            st = self.hass.states.get(ent)
            state = st.state if st else ""
            for fid, zid, want in zones:
                active = (state == want) if want else state not in INACTIVE_STATES
                if not active:
                    inactive[fid].add(zid)
        for fid, tr in self.trackers.items():
            tr.inactive_zones = inactive[fid]

    # ------------------------------------------------------------------ core
    def read_raw(self, now: float) -> dict[str, list[dict]]:
        raw: dict[str, list[dict]] = {}
        for rid, tm in self._radar_ents.items():
            h = self.health[rid]
            fr = self._frames.get(rid)
            if fr and now - fr[0] <= FRAME_FRESH:
                raw[rid] = fr[1]
                h.source = "frames"
            else:
                pts, newest = [], 0.0
                for n, ents in tm.items():
                    sx, sy = self.hass.states.get(ents["x"]), self.hass.states.get(ents["y"])
                    if sx is not None and sx.state not in ("unavailable", "unknown"):
                        newest = max(newest, sx.last_updated.timestamp())
                    x, y = _num(sx), _num(sy)
                    if x is None or y is None or (x == 0 and y == 0):
                        continue
                    pts.append({"x": x, "y": y, "speed": _num(self.hass.states.get(ents["speed"])) or 0.0, "n": n})
                raw[rid] = pts
                if newest:
                    h.source = "entities"
                    if newest > h.last:
                        h.frame(newest)
                elif not fr:
                    h.source = "none"
            h.targets = len(raw[rid])
        return raw

    def health_payload(self, now: float) -> dict:
        out = {}
        for rid, h in self.health.items():
            link = self.hass.states.get(self._radar_link.get(rid, ""))
            out[rid] = {"source": h.source, "age": round(now - h.last, 1) if h.last else None, "rate": round(h.rate, 1),
                        "targets": h.targets, "link": link.state if link else None}
        return out

    @callback
    def _run(self) -> None:
        if not self.trackers:
            return
        self._last_run = time.monotonic()
        now = time.time()
        raw = self.read_raw(now)
        all_events: list[dict] = []
        occ: dict[str, int] = {}
        dwell: dict[str, float] = {}
        for fid, tr in self.trackers.items():
            fraw = {rid: pts for rid, pts in raw.items() if self._radar_floor.get(rid) == fid}
            tr.update(now, fraw, self.present_rooms)
            self._feed_maps(fid, tr, fraw, now)
            for k, v in tr.occupancy(now).items():
                occ[k] = occ.get(k, 0) + v
            for k, v in tr.dwell(now).items():
                dwell[k] = max(dwell.get(k, 0.0), v)
            all_events += [{**e, "floor": fid} for e in tr.events]
        self._name_people()
        tracks = [{**t.as_dict(now), "floor": fid} for fid, tr in self.trackers.items() for t in tr.tracks]
        if self.recording:
            self.recording["buf"].append({"t": round(now, 3), "raw": raw})
            if len(self.recording["buf"]) >= 50:
                self._flush_recording()
        self.last_payload = {
            "ts": now,
            "tracks": tracks,
            "raw": [{"sensor": rid, "n": p.get("n", 0), "x": p["x"], "y": p["y"], "speed": p.get("speed", 0.0)}
                    for rid, pts in raw.items() for p in pts],
            "present_rooms": sorted(self.present_rooms),
            "health": self.health_payload(now),
            "learning": self.learn_status(now) if self.learning else None,
            "recording": self.recording["path"].name if self.recording else None,
        }
        for cb in list(self._listeners):
            try:
                cb(self.last_payload)
            except Exception:  # noqa: BLE001 - one bad subscriber must not stop the others
                _LOGGER.exception("track subscriber failed")
        async_dispatcher_send(self.hass, SIGNAL_TRACKS, self.last_payload)
        for e in all_events:
            self.hass.bus.async_fire(EVENT_TRANSITION, e)
            async_dispatcher_send(self.hass, SIGNAL_EVENT, e)
        if all_events:
            self.recent_events = (self.recent_events + [{**e, "ts": round(now, 2)} for e in all_events])[-50:]
        changed = occ != self.occupancy or {k: int(v) for k, v in dwell.items()} != {k: int(v) for k, v in self.dwell.items()}
        self.occupancy, self.dwell = occ, dwell
        if changed:
            async_dispatcher_send(self.hass, SIGNAL_OCCUPANCY)

    def _feed_maps(self, fid: str, tr: Tracker, fraw: dict, now: float) -> None:
        hm = self.heatmaps[fid]
        learn = self.learning and not self.learning.get("done")
        for rid, pts in fraw.items():
            if not pts:
                continue
            for d in tr.project(rid, pts):
                hm.add(d.x, d.y, now)
            if learn:
                lhm = self.learning["maps"].setdefault(fid, Heatmap(0.5))
                for d in tr.project(rid, pts, apply_ignore=False):
                    lhm.add(d.x, d.y, now)

    # ------------------------------------------------------------------ people
    def _person_rooms(self, state: str) -> set[str]:
        """Room ids matching a room-presence state (an HA area id or name, or a plan room id or name)."""
        s = (state or "").strip().lower()
        if not s or s in ("unknown", "unavailable", "not_home", "away"):
            return set()
        area_ids = {s}
        for area in ar.async_get(self.hass).async_list_areas():
            if area.name.lower() == s:
                area_ids.add(area.id)
        out = set()
        for floor in self.doc.get("floors") or []:
            for r in floor.get("rooms", []) or []:
                if (r.get("area") or "").lower() in area_ids or r["id"].lower() == s or (r.get("name") or "").lower() == s:
                    out.add(r["id"])
        return out

    def _name_people(self) -> None:
        if not self._people:
            return
        tracks = [t for t in self.tracks if t.confirmed]
        claimed: dict[int, str] = {}
        for p in self._people:
            st = self.hass.states.get(p["entity"])
            rooms = self._person_rooms(st.state if st else "")
            here = [t for t in tracks if t.room in rooms and t.id not in claimed]
            named = [t for t in here if t.name == p["name"]]
            if len(here) == 1:
                claimed[here[0].id] = p["name"]
            elif named:
                claimed[named[0].id] = p["name"]          # several people here: keep the one already labelled
            self.person_rooms[p["name"]] = next((t.room for t in tracks if claimed.get(t.id) == p["name"]), None)
        for t in self.tracks:
            t.name = claimed.get(t.id)

    # ------------------------------------------------------------------ learning ignore zones
    def learn_start(self, duration_s: float) -> dict:
        now = time.time()
        self.learning = {"start": now, "until": now + duration_s, "maps": {}, "done": False}
        return self.learn_status(now)

    def learn_status(self, now: float | None = None) -> dict:
        if not self.learning:
            return {"active": False}
        now = now or time.time()
        return {"active": not self.learning["done"], "remaining": max(0, round(self.learning["until"] - now)),
                "points": int(sum(m.total for m in self.learning["maps"].values()))}

    def learn_stop(self, min_count: float = 5.0) -> dict:
        if not self.learning:
            return {"suggestions": []}
        out = []
        for fid, hm in self.learning["maps"].items():
            out += [{**z, "floor": fid} for z in suggest_ignore_zones(hm.cells, hm.cell, min_count=min_count)]
        self.learning = None
        return {"suggestions": out}

    # ------------------------------------------------------------------ recording raw frames (for replay / tuning)
    def record_start(self, duration_s: float) -> str:
        d = Path(self.hass.config.path(PLAN_DIR, "recordings"))
        name = time.strftime("rec-%Y%m%d-%H%M%S.jsonl")
        self.recording = {"path": d / name, "until": time.time() + min(duration_s, RECORD_MAX_S), "buf": [],
                          "header": {"plan_revision": self.doc.get("revision"), "radars": sorted(self._radar_floor),
                                     "format": "casita_plan.recording/1"}}
        return name

    def _flush_recording(self) -> None:
        rec = self.recording
        if not rec or not rec["buf"]:
            return
        lines, rec["buf"] = rec["buf"], []
        header = rec.pop("header", None)

        def _write():
            rec["path"].parent.mkdir(parents=True, exist_ok=True)
            with rec["path"].open("a", encoding="utf-8") as fh:
                if header:
                    fh.write(json.dumps({"header": header}) + "\n")
                for ln in lines:
                    fh.write(json.dumps(ln, separators=(",", ":")) + "\n")
        self.hass.async_add_executor_job(_write)

    async def async_record_stop(self) -> str | None:
        if not self.recording:
            return None
        self._flush_recording()
        name = self.recording["path"].name
        self.recording = None
        return name
