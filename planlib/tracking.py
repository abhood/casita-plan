"""Multi-radar people tracking: transform -> gate -> fuse -> track.  Pure Python (no HA), shared with the integration.

Inputs per update: for each radar, a list of raw targets in sensor coordinates (x = lateral mm, + right; y = forward mm).
Output: smoothed tracks in plan feet with velocity, room and zone membership.
"""
from __future__ import annotations

import itertools
import math
from dataclasses import dataclass, field
from typing import Iterable

from .geometry import point_in_polygon, sensor_to_plan

FT_PER_M = 3.28084


@dataclass
class RadarConfig:
    id: str
    at: tuple[float, float]
    heading: float
    fov: float = 120.0
    range: float = 19.7
    mirror: bool = False
    coverage: list[str] = field(default_factory=list)      # room ids detections must fall in (empty = anywhere)
    min_range_mm: float = 150.0


@dataclass
class Detection:
    x: float
    y: float
    sources: list[str]
    weight: float = 1.0
    speed: float = 0.0          # cm/s from the radar (signed: + away)


@dataclass
class Track:
    id: int
    x: float
    y: float
    vx: float = 0.0
    vy: float = 0.0
    hits: int = 1
    last_seen: float = 0.0
    created: float = 0.0
    sources: list[str] = field(default_factory=list)
    room: str | None = None
    zones: list[str] = field(default_factory=list)

    @property
    def confirmed(self) -> bool:
        return self.hits >= 2

    def as_dict(self, now: float) -> dict:
        return {"id": self.id, "x": round(self.x, 3), "y": round(self.y, 3), "vx": round(self.vx, 3), "vy": round(self.vy, 3),
                "room": self.room, "zones": self.zones, "confirmed": self.confirmed, "sources": self.sources,
                "age": round(now - self.created, 1), "stale": round(now - self.last_seen, 2)}


@dataclass
class TrackerSettings:
    fuse_dist_ft: float = 2.0          # detections from different radars closer than this are one person
    gate_ft: float = 3.5               # max jump to associate a detection with a track (scaled up by dt)
    max_speed_ftps: float = 10.0       # walking fast ~ 5 ft/s
    alpha: float = 0.55                # position smoothing
    beta: float = 0.15                 # velocity smoothing
    coast_s: float = 2.5               # keep a track this long without detections
    hold_s: float = 45.0               # ... or this long while presence sensors in its room are on
    room_margin_ft: float = 0.6        # tolerance when clipping to coverage rooms (walls are thick, radar is noisy)
    room_hold_ft: float = 1.5          # a track keeps its room until it is this far past the boundary (stops
                                       # someone standing in an open doorway flipping between two rooms)


class Tracker:
    def __init__(self, rooms: list[dict], zones: list[dict], radars: list[RadarConfig],
                 settings: TrackerSettings | None = None):
        self.rooms = {r["id"]: r for r in rooms}
        self.zones = [z for z in zones if z.get("kind", "zone") == "zone"]
        self.ignore = [z for z in zones if z.get("kind") == "ignore"]
        self.radars = {r.id: r for r in radars}
        self.s = settings or TrackerSettings()
        self.tracks: list[Track] = []
        self._ids = itertools.count(1)
        self._t = 0.0

    # ------------------------------------------------------------------ geometry helpers
    def room_at(self, x: float, y: float, candidates: Iterable[str] | None = None) -> str | None:
        ids = list(candidates) if candidates else list(self.rooms)
        for rid in ids:
            r = self.rooms.get(rid)
            if r and point_in_polygon((x, y), r["polygon"]):
                return rid
        return None

    def _near_room(self, x: float, y: float, rid: str, margin: float | None = None) -> bool:
        r = self.rooms.get(rid)
        if not r:
            return False
        if point_in_polygon((x, y), r["polygon"]):
            return True
        m = self.s.room_margin_ft if margin is None else margin
        d = m * 0.7071
        offsets = ((m, 0), (-m, 0), (0, m), (0, -m), (d, d), (d, -d), (-d, d), (-d, -d))
        return any(point_in_polygon((x + dx, y + dy), r["polygon"]) for dx, dy in offsets)

    def zones_at(self, x: float, y: float) -> list[str]:
        return [z["id"] for z in self.zones if point_in_polygon((x, y), z["polygon"])]

    # ------------------------------------------------------------------ pipeline
    def to_plan(self, radar_id: str, targets: list[dict]) -> list[Detection]:
        """targets: [{x, y, speed?}] in mm.  Returns gated plan-frame detections."""
        rc = self.radars[radar_id]
        out = []
        for t in targets:
            x_mm, y_mm = float(t["x"]), float(t["y"])
            dist = math.hypot(x_mm, y_mm)
            if dist < rc.min_range_mm or dist / 304.8 > rc.range + 1:
                continue
            ang = math.degrees(math.atan2(x_mm, y_mm))
            if abs(ang) > rc.fov / 2 + 5:
                continue
            px, py = sensor_to_plan(rc.at, rc.heading, x_mm, y_mm, rc.mirror)
            if rc.coverage and not any(self._near_room(px, py, rid) for rid in rc.coverage):
                continue
            if any(point_in_polygon((px, py), z["polygon"]) for z in self.ignore):
                continue
            # nearer = more accurate; weight ~ 1/d
            out.append(Detection(px, py, [radar_id], weight=1.0 / max(dist / 1000.0, 0.5), speed=float(t.get("speed", 0) or 0)))
        return out

    def fuse(self, dets: list[Detection]) -> list[Detection]:
        """Greedy merge of detections from *different* radars within fuse_dist."""
        fused: list[Detection] = []
        for d in sorted(dets, key=lambda d: -d.weight):
            for f in fused:
                if d.sources[0] not in f.sources and math.hypot(d.x - f.x, d.y - f.y) <= self.s.fuse_dist_ft:
                    w = f.weight + d.weight
                    f.x = (f.x * f.weight + d.x * d.weight) / w
                    f.y = (f.y * f.weight + d.y * d.weight) / w
                    f.weight = w
                    f.sources = f.sources + d.sources
                    break
            else:
                fused.append(Detection(d.x, d.y, list(d.sources), d.weight, d.speed))
        return fused

    def update(self, now: float, raw: dict[str, list[dict]], present_rooms: set[str] | None = None) -> list[Track]:
        """raw: {radar_id: [targets...]}.  present_rooms: rooms whose presence/PIR sensors are on (keeps still people)."""
        dt = max(1e-3, now - self._t) if self._t else 0.1
        self._t = now
        dets = []
        for rid, targets in raw.items():
            if rid in self.radars:
                dets += self.to_plan(rid, targets)
        dets = self.fuse(dets)

        # predict
        for tr in self.tracks:
            tdt = min(dt, 1.0)
            tr.x += tr.vx * tdt
            tr.y += tr.vy * tdt

        # associate (greedy nearest, confirmed tracks first)
        pairs = sorted(((math.hypot(d.x - t.x, d.y - t.y), i, j) for i, t in enumerate(self.tracks) for j, d in enumerate(dets)),
                       key=lambda p: (p[0], not self.tracks[p[1]].confirmed))
        gate = self.s.gate_ft + self.s.max_speed_ftps * min(dt, 1.0)
        used_t, used_d = set(), set()
        for dist, i, j in pairs:
            if dist > gate or i in used_t or j in used_d:
                continue
            used_t.add(i)
            used_d.add(j)
            t, d = self.tracks[i], dets[j]
            rx, ry = d.x - t.x, d.y - t.y
            t.x += self.s.alpha * rx
            t.y += self.s.alpha * ry
            t.vx += self.s.beta * rx / dt
            t.vy += self.s.beta * ry / dt
            sp = math.hypot(t.vx, t.vy)
            if sp > self.s.max_speed_ftps:
                t.vx, t.vy = t.vx / sp * self.s.max_speed_ftps, t.vy / sp * self.s.max_speed_ftps
            t.hits += 1
            t.last_seen = now
            t.sources = d.sources

        for j, d in enumerate(dets):
            if j not in used_d:
                self.tracks.append(Track(next(self._ids), d.x, d.y, last_seen=now, created=now, sources=d.sources))

        # coast / expire
        present_rooms = present_rooms or set()
        keep = []
        for i, t in enumerate(self.tracks):
            if i not in used_t and t.last_seen != now:
                t.vx *= 0.5           # a person who vanished from radar has most likely stopped
                t.vy *= 0.5
            age = now - t.last_seen
            limit = self.s.hold_s if (t.confirmed and t.room in present_rooms) else self.s.coast_s
            if not t.confirmed and age > 0.6:
                continue
            if age <= limit:
                keep.append(t)
        self.tracks = keep

        for t in self.tracks:
            new = self.room_at(t.x, t.y)
            # keep the current room while the track is still within room_hold_ft of it
            if not (t.room and new != t.room and self._near_room(t.x, t.y, t.room, self.s.room_hold_ft)):
                t.room = new or t.room
            t.zones = self.zones_at(t.x, t.y)
        return self.tracks

    def occupancy(self) -> dict[str, int]:
        """{room_or_zone_id: confirmed people count}."""
        counts: dict[str, int] = {}
        for t in self.tracks:
            if not t.confirmed:
                continue
            for k in ([t.room] if t.room else []) + t.zones:
                counts[k] = counts.get(k, 0) + 1
        return counts


def radars_from_plan(floor: dict) -> list[RadarConfig]:
    out = []
    for s in floor.get("sensors", []) or []:
        if s.get("kind") != "ld2450" or s.get("status") == "disabled":
            continue
        out.append(RadarConfig(id=s["id"], at=(s["at"][0], s["at"][1]), heading=float(s.get("heading", 0)),
                               fov=float(s.get("fov", 120)), range=float(s.get("range", 19.7)), mirror=bool(s.get("mirror")),
                               coverage=list(s.get("coverage") or [])))
    return out
