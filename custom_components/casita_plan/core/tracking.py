"""Multi-radar people tracking: transform -> gate -> fuse -> associate -> filter.  Pure Python (no HA), shared with the
integration.

Inputs per update: for each radar, a list of raw targets in sensor coordinates (x = lateral mm, + right; y = forward mm).
Output: smoothed tracks in plan feet with velocity, room and zone membership, plus transition events
(room changes with the doorway used, zone enter / leave, track lost).
"""
from __future__ import annotations

import itertools
import math
from dataclasses import dataclass, field, replace
from typing import Iterable

from .geometry import point_in_polygon, segment_distance, segment_intersection, sensor_to_plan

FT_PER_M = 3.28084
MM_PER_FT = 304.8
BIG = 1e9


#: openings people can't walk through (not credited as the doorway of a room change)
WINDOW_KINDS = ("window", "casement", "bay_window")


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
    speed: float = 0.0          # radar-reported speed (signed: + away), mm/s
    sigma: float = 0.3          # expected position error, ft


#: still-person hold by zone `type`: (seconds a lost track is kept in the zone, seconds while its `hold_when` entity is on)
ZONE_TYPES: dict[str, tuple[float, float]] = {
    "seating": (600.0, 2700.0),      # sofa, armchair, recliner: 10 min, 45 min while e.g. the TV plays
    "bed": (600.0, 36000.0),         # 10 min, 10 h while e.g. a sleep-mode helper or bed sensor is on
    "workstation": (600.0, 3600.0),  # desk: 10 min, 1 h while e.g. the PC is on
    "bath": (600.0, 2400.0),         # tub, toilet: 10 min, 40 min while e.g. the fan or a leak-free tub sensor is on
}
#: track kinds: only people are counted, named and reported
PERSON, VACUUM, PET = "person", "vacuum", "pet"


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
    zone_since: dict[str, float] = field(default_factory=dict)
    zone_p: dict[str, float] = field(default_factory=dict)    # soft zones: smoothed share of this person inside each zone
    zone_last: dict[str, float] = field(default_factory=dict)  # ... the share at the last sighting (unsmoothed)
    zone_t: float = 0.0                                       # ... as of this time
    name: str | None = None                  # person label (set by the integration's identity binding)
    announced: bool = False                  # enter events sent (a track only reports once it is confirmed)
    kind: str = PERSON                       # person | vacuum | pet (vacuums and pets are tracked but not counted)
    origin: str = "spawn"                    # door: first seen near a doorway; spawn: appeared mid-room
    held: str | None = None                  # zone id keeping this (undetected, still) person on the plan
    resumed: int = 0                         # times this track was handed over from a lost one
    lost_at: float = 0.0
    approached: dict[str, float] = field(default_factory=dict)   # opening id -> when an approach event was sent
    # position statistics (for ghost detection): first point, running mean, sum of squared distances, farthest point
    n: int = 0
    x0: float = 0.0
    y0: float = 0.0
    mx: float = 0.0
    my: float = 0.0
    m2: float = 0.0
    max_disp: float = 0.0
    # Kalman covariance per axis, row-major [[p_pos, p_pv], [p_vp, p_vel]]
    px: list[float] = field(default_factory=lambda: [1.0, 0.0, 0.0, 4.0])
    py: list[float] = field(default_factory=lambda: [1.0, 0.0, 0.0, 4.0])

    @property
    def confirmed(self) -> bool:
        return self.hits >= 2

    @property
    def counted(self) -> bool:
        """A confirmed person (not a vacuum or a pet): what occupancy, events and names are about."""
        return self.hits >= 2 and self.kind == PERSON

    @property
    def spread(self) -> float:
        """RMS distance of this track's positions from their mean, ft."""
        return math.sqrt(self.m2 / self.n) if self.n > 1 else 0.0

    def observe(self) -> None:
        """Add the current position to the running statistics."""
        if self.n == 0:
            self.x0, self.y0, self.mx, self.my = self.x, self.y, self.x, self.y
        self.n += 1
        dx, dy = self.x - self.mx, self.y - self.my
        self.mx += dx / self.n
        self.my += dy / self.n
        self.m2 += dx * (self.x - self.mx) + dy * (self.y - self.my)
        self.max_disp = max(self.max_disp, math.hypot(self.x - self.x0, self.y - self.y0))

    def as_dict(self, now: float) -> dict:
        d = {"id": self.id, "x": round(self.x, 3), "y": round(self.y, 3), "vx": round(self.vx, 3), "vy": round(self.vy, 3),
             "room": self.room, "zones": self.zones, "confirmed": self.confirmed, "sources": self.sources,
             "age": round(now - self.created, 1), "stale": round(now - self.last_seen, 2)}
        if self.name:
            d["name"] = self.name
        if self.kind != PERSON:
            d["kind"] = self.kind
        if self.held:
            d["held"] = self.held
        return d


@dataclass
class TrackerSettings:
    fuse_dist_ft: float = 2.0          # detections from different radars closer than this are one person
    wall_ghost_ft: float = 4.0         # drop a radar's through-wall view of a person another radar sees directly, if
                                       # within this distance on the other side of a wall (0 = off)
    echo_young_s: float = 15.0         # a track this young whose detections turn out to be through-wall echoes is removed
    gate_ft: float = 3.5               # max jump to associate a detection with a track (plus max_speed_ftps * dt)
    max_speed_ftps: float = 10.0       # walking fast ~ 5 ft/s
    filter: str = "kalman"             # kalman | alpha_beta
    alpha: float = 0.55                # alpha_beta: position smoothing
    beta: float = 0.15                 # alpha_beta: velocity smoothing
    accel_noise: float = 6.0           # kalman: how hard people change speed, ft/s^2 (higher = follows more closely)
    meas_sigma_ft: float = 0.25        # kalman: radar position error close in, ft ...
    meas_sigma_per_ft: float = 0.03    # ... growing by this much per ft of range
    coast_s: float = 2.5               # keep a track this long without detections
    hold_s: float = 45.0               # ... or this long while presence sensors in its room are on
    room_margin_ft: float = 0.6        # tolerance when clipping to coverage rooms (walls are thick, radar is noisy)
    room_hold_ft: float = 1.5          # a track keeps its room until it is this far past the boundary
    doorway_ft: float = 2.5            # how near an opening a room change must happen to be credited to it
    handover_s: float = 10.0           # a new track this soon after a person was lost nearby continues that person ...
    handover_ft: float = 4.0           # ... if it appears within this distance (keeps id, name, zone timers)
    held_reach_ft: float = 8.0         # a person held in a zone (still, unseen) is picked up by a detection this near
    held_exit_s: float = 120.0         # a new person who appears in a held person's room and walks out within this
                                       # long was that person getting up: the hold is released (no ghost left behind)
    exit_memory_s: float = 30.0        # ... also when the hold only starts this soon after they walked out
    getup_walk_ft: float = 4.0         # ... or when they walk at least this far inside the room (a ghost blip does not)
    settle_s: float = 6.0              # a zone holds a person only after they spent this long in it (not passing through)
    surplus_hold_s: float = 20.0       # while more people are on the plan than are home, an unseen person is kept at
                                       # most this long (zone and presence holds included)
    dock_ft: float = 3.0               # a track appearing this near a vacuum's dock while it is out is the vacuum
    pet_filter: bool = False           # tag tracks that appear in a closed, long-empty room as pets
    pet_quiet_s: float = 1800.0        # ... "long-empty": no person in the room for this long
    approach_ft: float = 6.0           # approach events: a person within this distance of a doorway ...
    approach_s: float = 2.5            # ... who will reach it within this many seconds ...
    approach_speed_ftps: float = 1.2   # ... walking at least this fast toward it
    approach_cos: float = 0.6          # ... heading through it within ~53 degrees of straight on (cos of the angle)
    ghost_min_s: float = 900.0         # ghost suggestions: a track that appeared mid-room, lasted this long ...
    ghost_spread_ft: float = 0.6       # ... and never moved more than this (RMS) is probably a reflection
    zone_soft: bool = True             # soft zones: a person is a blur, not a point (False: the point decides, as before)
    zone_sigma_ft: float = 0.5         # ... at least this wide (1 sigma, ft; a zone's own `sigma_ft` overrides it) ...
    zone_tau_s: float = 0.3            # ... and the share of it inside a zone is averaged over about this long ...
    zone_enter_p: float = 0.6          # ... a person enters a zone when that share reaches this ...
    zone_leave_p: float = 0.3          # ... and leaves it when it falls below this (in between: no change)


# ---------------------------------------------------------------------------------------------------- soft zones
def _phi(z: float) -> float:
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


def _rect(poly: list) -> tuple[float, float, float, float] | None:
    """(x0, x1, y0, y1) when the polygon is an axis-aligned rectangle, else None."""
    pts = [tuple(p) for p in poly]
    if len(pts) == 5 and pts[0] == pts[-1]:
        pts = pts[:4]
    if len(pts) != 4:
        return None
    for (ax, ay), (bx, by) in zip(pts, pts[1:] + pts[:1]):
        if abs(ax - bx) > 1e-6 and abs(ay - by) > 1e-6:
            return None
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return min(xs), max(xs), min(ys), max(ys)


#: sample offsets (in sigmas) and Gaussian weights for zones that are not rectangles: a 12 x 12 grid over +-2.75 sigma
#: (offset half a step so no sample sits on the person's own x or y, where a zone edge through them would split it unevenly)
_STEPS = [(i + 0.5) * 0.5 for i in range(-6, 6)]
_GRID = [(a, b, math.exp(-0.5 * (a * a + b * b))) for a in _STEPS for b in _STEPS]
_GRID_W = sum(w for _, _, w in _GRID)


_AUTO = object()


def blur_inside(x: float, y: float, sigma: float, poly: list, rect=_AUTO) -> float:
    """Share of a round Gaussian blur (centre x, y, standard deviation sigma ft) that lies inside the polygon: exact for
    an axis-aligned rectangle, sampled otherwise. rect: the polygon's _rect(), if already known."""
    if rect is _AUTO:
        rect = _rect(poly)
    if rect is not None:
        x0, x1, y0, y1 = rect
        return max(0.0, (_phi((x1 - x) / sigma) - _phi((x0 - x) / sigma)) * (_phi((y1 - y) / sigma) - _phi((y0 - y) / sigma)))
    xs, ys = [p[0] for p in poly], [p[1] for p in poly]
    r = 3 * sigma
    if x + r < min(xs) or x - r > max(xs) or y + r < min(ys) or y - r > max(ys):
        return 0.0
    return sum(w for i, j, w in _GRID if point_in_polygon((x + i * sigma, y + j * sigma), poly)) / _GRID_W


# ---------------------------------------------------------------------------------------------------- assignment
def hungarian(cost: list[list[float]]) -> list[tuple[int, int]]:
    """Minimum-cost assignment for a rectangular cost matrix. Returns (row, col) pairs; pairs costing >= BIG are dropped.
    O(n^3), e-maxx formulation (rows <= cols; the matrix is transposed otherwise)."""
    if not cost or not cost[0]:
        return []
    transpose = len(cost) > len(cost[0])
    a = [list(r) for r in zip(*cost)] if transpose else cost
    n, m = len(a), len(a[0])
    u, v, p, way = [0.0] * (n + 1), [0.0] * (m + 1), [0] * (m + 1), [0] * (m + 1)
    for i in range(1, n + 1):
        p[0] = i
        j0 = 0
        minv = [math.inf] * (m + 1)
        used = [False] * (m + 1)
        while True:
            used[j0] = True
            i0, delta, j1 = p[j0], math.inf, 0
            for j in range(1, m + 1):
                if not used[j]:
                    cur = a[i0 - 1][j - 1] - u[i0] - v[j]
                    if cur < minv[j]:
                        minv[j], way[j] = cur, j0
                    if minv[j] < delta:
                        delta, j1 = minv[j], j
            for j in range(m + 1):
                if used[j]:
                    u[p[j]] += delta
                    v[j] -= delta
                else:
                    minv[j] -= delta
            j0 = j1
            if p[j0] == 0:
                break
        while True:
            j1 = way[j0]
            p[j0] = p[j1]
            j0 = j1
            if j0 == 0:
                break
    out = []
    for j in range(1, m + 1):
        if p[j]:
            r, c = p[j] - 1, j - 1
            if transpose:
                r, c = c, r
            if cost[r][c] < BIG:
                out.append((r, c))
    return out


# ---------------------------------------------------------------------------------------------------- kalman (per axis)
def _kf_predict(pos: float, vel: float, P: list[float], dt: float, q: float) -> tuple[float, float, list[float]]:
    """Constant-velocity prediction with white-acceleration process noise q (ft/s^2)."""
    p00, p01, p10, p11 = P
    q2 = q * q
    return pos + vel * dt, vel, [p00 + dt * (p10 + p01) + dt * dt * p11 + q2 * dt ** 4 / 4,
                                 p01 + dt * p11 + q2 * dt ** 3 / 2,
                                 p10 + dt * p11 + q2 * dt ** 3 / 2,
                                 p11 + q2 * dt * dt]


def _kf_update(pos: float, vel: float, P: list[float], z: float, r: float) -> tuple[float, float, list[float]]:
    """Position measurement z with standard deviation r."""
    p00, p01, p10, p11 = P
    s = p00 + r * r
    k0, k1 = p00 / s, p10 / s
    y = z - pos
    return pos + k0 * y, vel + k1 * y, [(1 - k0) * p00, (1 - k0) * p01, p10 - k1 * p00, p11 - k1 * p01]


# ---------------------------------------------------------------------------------------------------- tracker
class Tracker:
    def __init__(self, rooms: list[dict], zones: list[dict], radars: list[RadarConfig],
                 settings: TrackerSettings | None = None, openings: list[dict] | None = None,
                 docks: dict[str, tuple[float, float]] | None = None, walls: list[dict] | None = None):
        self.rooms = {r["id"]: r for r in rooms}
        self.walls = [w for w in (walls or []) if w.get("a") and w.get("b") and w.get("style") != "mockup"]
        self.zones = [z for z in zones if z.get("kind", "zone") == "zone"]
        self._zone_rect = {z["id"]: _rect(z["polygon"]) for z in self.zones}
        self.ignore = [z for z in zones if z.get("kind") == "ignore"]
        self.openings = [o for o in (openings or []) if o.get("a") and o.get("b") and o.get("kind") not in WINDOW_KINDS]
        self.radars = {r.id: r for r in radars}
        self.s = settings or TrackerSettings()
        self.docks = dict(docks or {})              # vacuum device id -> dock point
        self.tracks: list[Track] = []
        self.inactive_zones: set[str] = set()      # conditional ignore zones whose `active_when` entity is off
        self.extended_zones: set[str] = set()      # typed zones whose `hold_when` entity is on (longer hold)
        self.vacuums_out: set[str] = set()         # vacuum device ids that are away from their dock
        self.open_doors: set[str] = set()          # opening ids whose entity reports open (or unknown)
        self.people_home: int | None = None        # household members at home (None: unknown, no limit)
        self.people_elsewhere: int = 0             # people counted on other floors
        self._exits: list[tuple[float, Track, str]] = []   # (when, walker, room) a new person walked out of a room
        self._released_by: set[int] = set()        # walkers that already released a hold
        self.events: list[dict] = []               # transitions from the last update()
        self._ids = itertools.count(1)
        self._t = 0.0
        self._t0: float | None = None
        self._lost: list[Track] = []               # recently lost people, for handover
        self._room_seen: dict[str, float] = {}     # room -> last time a person was in it
        # rooms each doorway joins (an opening whose midpoint is within 1 ft of the room)
        self.door_rooms: dict[str, list[str]] = {}
        for o in self.openings:
            mx, my = (o["a"][0] + o["b"][0]) / 2, (o["a"][1] + o["b"][1]) / 2
            self.door_rooms[o["id"]] = [rid for rid in self.rooms if self._near_room(mx, my, rid, 1.0)]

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

    def near_room(self, x: float, y: float, rid: str, margin: float) -> bool:
        return self._near_room(x, y, rid, margin)

    def zones_at(self, x: float, y: float) -> list[str]:
        return [z["id"] for z in self.zones if point_in_polygon((x, y), z["polygon"])]

    def zone_share(self, t: Track) -> dict[str, float]:
        """{zone id: share of t's position blur inside it} for the zones it reaches. The blur is the zone's `sigma_ft`
        (or zone_sigma_ft) combined with the tracker's own position uncertainty."""
        var = max(t.px[0], t.py[0])
        out = {}
        for z in self.zones:
            sig = math.sqrt(float(z.get("sigma_ft") or self.s.zone_sigma_ft) ** 2 + var)
            p = blur_inside(t.x, t.y, min(max(sig, 0.05), 3.0), z["polygon"], self._zone_rect.get(z["id"]))
            if p > 1e-4:
                out[z["id"]] = p
        return out

    def _zones_for(self, t: Track, now: float) -> list[str]:
        """Zones a track is in. Soft zones: the share of its blur inside each zone, averaged over zone_tau_s, with an
        enter and a lower leave threshold, so a person near a small zone's edge does not flicker in and out of it, and
        radar error of a foot does not put someone at the sink into the doorway. Unseen tracks keep their zones."""
        s = self.s
        if not s.zone_soft:
            return self.zones_at(t.x, t.y)
        if t.last_seen != now:
            if t.zone_t != t.last_seen:
                return list(t.zones)               # unseen: they keep the zones they had
            # just went out of view: where they were last seen counts in full (a person walking into a doorway strip
            # and vanishing there is in it, though the average had not caught up yet)
            t.zone_p, t.zone_t = dict(t.zone_last), -1.0
            return [z["id"] for z in self.zones
                    if t.zone_p.get(z["id"], 0.0) >= (s.zone_leave_p if z["id"] in t.zones else s.zone_enter_p)]
        share = self.zone_share(t)
        t.zone_last = share
        if t.zone_t <= 0:
            t.zone_p = dict(share)                 # first sight (or seen again): take it as it is
        else:
            a = 1.0 - math.exp(-max(now - t.zone_t, 0.0) / max(s.zone_tau_s, 1e-3))
            t.zone_p = {z: v for z in set(t.zone_p) | set(share)
                        if (v := t.zone_p.get(z, 0.0) + a * (share.get(z, 0.0) - t.zone_p.get(z, 0.0))) > 1e-3}
        t.zone_t = now
        return [z["id"] for z in self.zones
                if t.zone_p.get(z["id"], 0.0) >= (s.zone_leave_p if z["id"] in t.zones else s.zone_enter_p)]

    def ignored(self, x: float, y: float) -> bool:
        return any(z["id"] not in self.inactive_zones and point_in_polygon((x, y), z["polygon"]) for z in self.ignore)

    def doorway(self, x: float, y: float, a: str, b: str) -> str | None:
        """The opening nearest (x, y) that joins rooms a and b, if one is within doorway_ft."""
        best, best_d = None, self.s.doorway_ft
        for o in self.openings:
            d = segment_distance((x, y), o["a"], o["b"])
            if d > best_d:
                continue
            rooms = self.door_rooms.get(o["id"], [])
            if a in rooms and b in rooms:
                best, best_d = o["id"], d
        return best

    def near_doorway(self, x: float, y: float) -> bool:
        return any(segment_distance((x, y), o["a"], o["b"]) <= self.s.doorway_ft for o in self.openings)

    def closed_rooms(self) -> set[str]:
        """Rooms whose every doorway has a contact sensor reporting closed (nobody can walk in unseen)."""
        doors: dict[str, list[dict]] = {}
        for o in self.openings:
            for rid in self.door_rooms.get(o["id"], []):
                doors.setdefault(rid, []).append(o)
        return {rid for rid, os_ in doors.items()
                if all(o.get("entity") and o["id"] not in self.open_doors for o in os_)}

    def zone_hold(self, z: dict) -> float:
        """Seconds a lost track stays in zone z: its hold_s (or its type's default), longer while `hold_when` is on."""
        base, ext = ZONE_TYPES.get(z.get("type") or "", (0.0, 0.0))
        base = float(z.get("hold_s", base) or 0.0)
        ext = float(z.get("hold_max_s", ext) or 0.0)
        return max(base, ext) if z["id"] in self.extended_zones else base

    # ------------------------------------------------------------------ pipeline
    def project(self, radar_id: str, targets: list[dict], gate_coverage: bool = True,
                apply_ignore: bool = True) -> list[Detection]:
        """targets: [{x, y, speed?}] in mm.  Returns plan-frame detections that pass the gates."""
        rc = self.radars[radar_id]
        out = []
        for t in targets:
            x_mm, y_mm = float(t["x"]), float(t["y"])
            dist = math.hypot(x_mm, y_mm)
            if dist < rc.min_range_mm or dist / MM_PER_FT > rc.range + 1:
                continue
            ang = math.degrees(math.atan2(x_mm, y_mm))
            if abs(ang) > rc.fov / 2 + 5:
                continue
            px, py = sensor_to_plan(rc.at, rc.heading, x_mm, y_mm, rc.mirror)
            if gate_coverage and rc.coverage and not any(self._near_room(px, py, rid) for rid in rc.coverage):
                continue
            if apply_ignore and self.ignored(px, py):
                continue
            out.append(Detection(px, py, [radar_id], weight=1.0 / max(dist / 1000.0, 0.5),
                                 speed=float(t.get("speed", 0) or 0),
                                 sigma=self.s.meas_sigma_ft + self.s.meas_sigma_per_ft * dist / MM_PER_FT))
        return out

    to_plan = project      # older name

    def crosses_wall(self, a: tuple[float, float], b: tuple[float, float], skip_a_ft: float = 0.0) -> bool:
        """Whether the straight line a-b passes through a wall (not through a door or other walkable opening).
        Crossings within skip_a_ft of a are ignored (a radar mounted on a wall)."""
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        for w in self.walls:
            hit = segment_intersection(a, b, w["a"], w["b"])
            if hit is None or hit[0] * length < skip_a_ft:
                continue
            if not any(segment_distance(hit[1], o["a"], o["b"]) <= 0.3 for o in self.openings):
                return True
        return False

    def wall_bleed(self, dets: list[Detection]) -> list[Detection]:
        """Drop a radar's view of a person through a wall. Two detections from different radars within wall_ghost_ft
        of each other, with a wall (not a door) between them, where each radar could only see the other detection
        through that wall, are one person: one radar sees them directly, the other through the wall (its coverage
        rooms pull that view just inside its own room). The one an established track was already following is kept
        (the person walked in, the echo pops up); with no track history, the one nearer its own radar."""
        lim = self.s.wall_ghost_ft
        if lim <= 0 or not self.walls or len(self.radars) < 2:
            return dets

        def sees(det: Detection, p: tuple[float, float]) -> bool:
            # some radar of det has a clear line to p *and* reports someone there besides det: two people. A radar
            # with a clear line (say through the edge of a doorway) that reports nobody at p is just misplacing the
            # person at p, which is the echo case.
            return any(src in self.radars and not self.crosses_wall(self.radars[src].at, p, 0.5)
                       and any(o is not det and src in o.sources and math.hypot(o.x - p[0], o.y - p[1]) <= self.s.fuse_dist_ft
                               for o in dets)
                       for src in det.sources)

        def rank(det: Detection, other: Detection) -> tuple[float, float]:
            # the oldest track this detection continues (near it, and nearer it than the other one)
            near = [t.created for t in self.tracks
                    if math.hypot(t.x - det.x, t.y - det.y) <= min(self.s.gate_ft, math.hypot(t.x - other.x, t.y - other.y))]
            rng = min((math.hypot(self.radars[r].at[0] - det.x, self.radars[r].at[1] - det.y)
                       for r in det.sources if r in self.radars), default=BIG)
            return (min(near) if near else BIG, rng)          # lower is more trustworthy

        drop: set[int] = set()
        for i, d in enumerate(dets):
            for k in range(i + 1, len(dets)):
                e = dets[k]
                if i in drop or k in drop or set(d.sources) & set(e.sources):
                    continue
                if math.hypot(d.x - e.x, d.y - e.y) > lim or not self.crosses_wall((d.x, d.y), (e.x, e.y)):
                    continue
                if sees(d, (e.x, e.y)) or sees(e, (d.x, d.y)):
                    continue                                    # a radar sees both directly: two people
                drop.add(k if rank(d, e) <= rank(e, d) else i)

        # The same with a person the other radar has just stopped seeing (sitting still on the toilet, lying in the
        # tub or bed): their track is still on the plan, coasting or held, so a detection that only reaches that spot
        # through a wall is their echo. Kept when an older track on this side already follows it (a real person there).
        for i, d in enumerate(dets):
            if i in drop:
                continue
            for t in self.tracks:
                if not t.counted or set(t.sources) & set(d.sources):
                    continue
                if math.hypot(t.x - d.x, t.y - d.y) > lim or not self.crosses_wall((d.x, d.y), (t.x, t.y)):
                    continue
                if sees(d, (t.x, t.y)):
                    continue
                own = [u.created for u in self.tracks if u is not t and set(u.sources) & set(d.sources)
                       and math.hypot(u.x - d.x, u.y - d.y) <= self.s.gate_ft]
                if own and min(own) < t.created:
                    continue
                drop.add(i)
                break
        self._echoes = [d for i, d in enumerate(dets) if i in drop]
        return [d for i, d in enumerate(dets) if i not in drop]

    def fuse(self, dets: list[Detection]) -> list[Detection]:
        """Greedy merge of detections from *different* radars within fuse_dist (inverse-variance weighted)."""
        fused: list[Detection] = []
        for d in sorted(dets, key=lambda d: d.sigma):
            for f in fused:
                if d.sources[0] not in f.sources and math.hypot(d.x - f.x, d.y - f.y) <= self.s.fuse_dist_ft:
                    wf, wd = 1 / f.sigma ** 2, 1 / d.sigma ** 2
                    f.x = (f.x * wf + d.x * wd) / (wf + wd)
                    f.y = (f.y * wf + d.y * wd) / (wf + wd)
                    f.sigma = (wf + wd) ** -0.5
                    f.weight += d.weight
                    f.sources = f.sources + d.sources
                    break
            else:
                fused.append(Detection(d.x, d.y, list(d.sources), d.weight, d.speed, d.sigma))
        return fused

    def _spawn(self, d: Detection, now: float, present_rooms: set[str]) -> Track:
        """A track for an unmatched detection: a lost person picked up again nearby (handover), or a new track."""
        cov = [d.sigma ** 2, 0.0, 0.0, 4.0]
        self._lost = [t for t in self._lost if now - t.lost_at <= self.s.handover_s]
        best, best_d = None, self.s.handover_ft
        for t in self._lost:
            dist = math.hypot(d.x - t.x, d.y - t.y)
            if dist <= best_d:
                best, best_d = t, dist
        if best is not None:
            self._lost.remove(best)
            return replace(best, x=d.x, y=d.y, vx=0.0, vy=0.0, hits=1, last_seen=now, sources=d.sources, px=cov,
                           py=list(cov), announced=False, held=None, resumed=best.resumed + 1, approached={},
                           zones=list(best.zones), zone_since=dict(best.zone_since), zone_p=dict(best.zone_p), zone_t=0.0)
        t = Track(next(self._ids), d.x, d.y, last_seen=now, created=now, sources=d.sources, px=cov, py=list(cov))
        t.origin = "door" if self.near_doorway(d.x, d.y) else "spawn"
        if any(vid in self.vacuums_out and math.hypot(d.x - p[0], d.y - p[1]) <= self.s.dock_ft
               for vid, p in self.docks.items()):
            t.kind = VACUUM
        elif self.s.pet_filter and t.origin == "spawn":
            room = self.room_at(d.x, d.y)
            if room and room in self.closed_rooms() and room not in present_rooms \
                    and now - self._room_seen.get(room, self._t0 or now) >= self.s.pet_quiet_s:
                t.kind = PET
        return t

    def update(self, now: float, raw: dict[str, list[dict]], present_rooms: set[str] | None = None) -> list[Track]:
        """raw: {radar_id: [targets...]}.  present_rooms: rooms whose presence/PIR sensors are on (keeps still people)."""
        dt = max(1e-3, now - self._t) if self._t else 0.1
        self._t = now
        if self._t0 is None:
            self._t0 = now
        self.events = []
        present_rooms = present_rooms or set()
        dets = []
        for rid, targets in raw.items():
            if rid in self.radars:
                dets += self.project(rid, targets)
        self._echoes = []
        dets = self.wall_bleed(self.fuse(dets))
        s = self.s
        # a young track that was following what now turns out to be a through-wall echo was that echo: drop it now
        # rather than letting it coast (and hold its room) after its detections stop counting
        for t in list(self.tracks):
            if now - t.created > s.echo_young_s or t.held:
                continue
            if any(set(e.sources) & set(t.sources) and math.hypot(e.x - t.x, e.y - t.y) <= s.gate_ft for e in self._echoes) \
                    and not any(math.hypot(d.x - t.x, d.y - t.y) <= s.gate_ft for d in dets):
                self.tracks.remove(t)
                if t.announced:
                    self.events.append({"type": "lost", "track": t.id, "room": t.room, "zones": list(t.zones),
                                        "name": t.name, "reason": "echo"})
        tdt = min(dt, 1.0)

        # predict
        for tr in self.tracks:
            if s.filter == "kalman":
                tr.x, tr.vx, tr.px = _kf_predict(tr.x, tr.vx, tr.px, tdt, s.accel_noise)
                tr.y, tr.vy, tr.py = _kf_predict(tr.y, tr.vy, tr.py, tdt, s.accel_noise)
            else:
                tr.x += tr.vx * tdt
                tr.y += tr.vy * tdt

        # associate: optimal assignment within the gate, confirmed tracks slightly preferred
        gate = s.gate_ft + s.max_speed_ftps * tdt
        cost = []
        for t in self.tracks:
            # a held person (sitting or lying still, unseen) may first be seen again a few feet away as they get up
            g = max(gate, s.held_reach_ft) if t.held else gate
            row = []
            for d in dets:
                dist = math.hypot(d.x - t.x, d.y - t.y)
                row.append(dist - (0.05 if t.confirmed else 0.0) if dist <= g else BIG)
            cost.append(row)
        pairs = hungarian(cost) if self.tracks and dets else []
        used_t = {i for i, _ in pairs}
        used_d = {j for _, j in pairs}
        for i, j in pairs:
            t, d = self.tracks[i], dets[j]
            if s.filter == "kalman":
                t.x, t.vx, t.px = _kf_update(t.x, t.vx, t.px, d.x, d.sigma)
                t.y, t.vy, t.py = _kf_update(t.y, t.vy, t.py, d.y, d.sigma)
            else:
                rx, ry = d.x - t.x, d.y - t.y
                t.x += s.alpha * rx
                t.y += s.alpha * ry
                t.vx += s.beta * rx / dt
                t.vy += s.beta * ry / dt
            sp = math.hypot(t.vx, t.vy)
            if sp > s.max_speed_ftps:
                t.vx, t.vy = t.vx / sp * s.max_speed_ftps, t.vy / sp * s.max_speed_ftps
            t.hits += 1
            t.last_seen = now
            t.sources = d.sources
            t.held = None
            t.observe()

        for j, d in enumerate(dets):
            if j not in used_d:
                t = self._spawn(d, now, present_rooms)
                t.observe()
                self.tracks.append(t)

        # coast / expire; a lost person is kept for handover_s in case they are picked up again nearby
        zones = {z["id"]: z for z in self.zones}
        keep = []
        trim = self._surplus(now)
        for i, t in enumerate(self.tracks):
            if i not in used_t and t.last_seen != now:
                t.vx *= 0.5           # a person who vanished from radar has most likely stopped
                t.vy *= 0.5
            age = now - t.last_seen
            if not t.confirmed:
                limit, t.held = 0.6, None
            else:
                limit = max(s.coast_s, s.hold_s) if t.room in present_rooms else s.coast_s
                held_by, zone_limit = None, 0.0
                for zid in t.zones:
                    # only a person who settled in the zone is held there, not one who walked through it
                    if t.last_seen - t.zone_since.get(zid, t.last_seen) < s.settle_s:
                        continue
                    h = self.zone_hold(zones[zid]) if zid in zones else 0.0
                    if h > zone_limit:
                        held_by, zone_limit = zid, h
                if id(t) in trim:      # more people on the plan than are home: this unseen one is probably gone
                    cap = max(s.coast_s, s.surplus_hold_s)
                    limit, zone_limit = min(limit, cap), min(zone_limit, cap)
                was_held = t.held
                t.held = held_by if limit < age <= zone_limit else None
                limit = max(limit, zone_limit)
                if t.held and not was_held and self._exit_for(t, now):
                    continue                          # someone just got up from here and walked out
            if age <= limit:
                keep.append(t)
                continue
            if not t.confirmed and not t.resumed:
                continue
            t.lost_at = t.lost_at if not t.confirmed and t.resumed else now
            self._lost.append(t)
            if t.counted:
                self.events.append({"type": "lost", "track": t.id, "room": t.room, "zones": list(t.zones), "name": t.name})
        self.tracks = keep

        # vacuums back on their dock: any "vacuum" track still roaming elsewhere was a person after all
        if not self.vacuums_out:
            for t in self.tracks:
                if t.kind == VACUUM and not any(math.hypot(t.x - p[0], t.y - p[1]) <= s.dock_ft for p in self.docks.values()):
                    t.kind, t.announced = PERSON, False

        released: list[tuple[Track, str]] = []
        for t in self.tracks:
            new = self.room_at(t.x, t.y)
            old = t.room
            # keep the current room while the track is still within room_hold_ft of it
            if not (t.room and new != t.room and self._near_room(t.x, t.y, t.room, s.room_hold_ft)):
                t.room = new or t.room
            zs = self._zones_for(t, now)
            if not t.counted:
                t.zone_since = {z: t.zone_since.get(z, now) for z in zs}
                t.zones = zs
                continue
            if t.room:
                self._room_seen[t.room] = now
            if old and t.room != old and t.announced:
                self.events.append({"type": "room", "track": t.id, "from": old, "to": t.room,
                                    "via": self.doorway(t.x, t.y, old, t.room), "name": t.name})
                if not t.resumed and now - t.created <= s.held_exit_s and self.room_at(t.x0, t.y0) == old:
                    released.append((t, old))
                    self._exits.append((now, t, old))
            if not t.announced:
                t.announced = True
                ev = {"type": "new", "track": t.id, "room": t.room, "name": t.name}
                if t.resumed:
                    ev["resumed"] = True
                self.events.append(ev)
                for z in t.zones:
                    if z in zs:
                        self.events.append({"type": "zone_enter", "track": t.id, "zone": z, "name": t.name})
            for z in zs:
                if z not in t.zones:
                    t.zone_since[z] = now
                    self.events.append({"type": "zone_enter", "track": t.id, "zone": z, "name": t.name})
            for z in t.zones:
                if z not in zs:
                    t.zone_since.pop(z, None)
                    self.events.append({"type": "zone_leave", "track": t.id, "zone": z, "name": t.name})
            t.zones = zs
            self._approach(t, now)
        for t, room in released:
            if self._too_many():
                self._release_held(t, room)
        # a new person who appeared mid-room where someone is held and has walked a few feet: the held person got up
        for t in list(self.tracks):
            if self._too_many() and t.counted and not t.resumed and t.origin == "spawn" and t.id not in self._released_by \
                    and now - t.created <= s.held_exit_s and t.max_disp >= s.getup_walk_ft and t.room \
                    and self.room_at(t.x0, t.y0) == t.room:
                self._release_held(t, t.room, near=True)
        self._exits = [e for e in self._exits if now - e[0] <= s.exit_memory_s]
        self._released_by &= {t.id for t in self.tracks} | {w.id for _, w, _ in self._exits}
        return self.tracks

    def _too_many(self) -> bool:
        """More people on the plan than are home (or nobody's home status is known): a hold may be released."""
        if self.people_home is None:
            return True
        return sum(1 for t in self.tracks if t.counted) + self.people_elsewhere > self.people_home

    def _surplus(self, now: float) -> set[int]:
        """The unseen people to let go of sooner while more people are on the plan than are home: as many as the
        excess, those nearest where someone new just appeared first (the one who got up), then the longest unseen."""
        if self.people_home is None:
            return set()
        excess = sum(1 for t in self.tracks if t.counted) + self.people_elsewhere - self.people_home
        if excess <= 0:
            return set()
        cap = max(self.s.coast_s, self.s.surplus_hold_s)
        young = [(u.x0, u.y0) for u in self.tracks if u.counted and now - u.created <= self.s.held_exit_s]
        stale = [u for u in self.tracks if u.counted and now - u.last_seen > cap]
        stale.sort(key=lambda u: (min((math.hypot(u.x - a, u.y - b) for a, b in young), default=0.0), u.last_seen))
        return {id(u) for u in stale[:excess]}

    def _exit_for(self, h: Track, now: float) -> bool:
        """Whether a person who appeared after h, in h's room, walked out of that room in the last exit_memory_s:
        then h, only now becoming held, is the one who got up (the radar lost them as they stood). Drops h."""
        for when, walker, room in self._exits:
            if room == h.room and walker is not h and walker.created >= h.created and walker.id not in self._released_by \
                    and h.counted and self._too_many():
                self._released_by.add(walker.id)
                if walker.name is None and h.name:
                    walker.name = h.name
                self.events.append({"type": "lost", "track": h.id, "room": h.room, "zones": list(h.zones),
                                    "name": h.name, "reason": "got_up", "continued_by": walker.id})
                return True
        return False

    def _release_held(self, walker: Track, room: str, near: bool = False) -> None:
        """A person who appeared in `room` and has just walked out of it, while someone is held (still, unseen) in a
        zone there: the radar missed them getting up, so the held person is this walker. Drop the hold (the nearest
        one to where the walker first appeared) instead of leaving a ghost in the bed or chair. near: only a held person
        near where the walker appeared (they walked about inside the room rather than out of it)."""
        if walker.id in self._released_by:
            return
        held = [h for h in self.tracks if h.held and h.room == room and h is not walker and h.counted
                and h.created <= walker.created
                and (not near or math.hypot(h.x - walker.x0, h.y - walker.y0) <= self.s.held_reach_ft + self.s.getup_walk_ft)]
        if not held:
            return
        h = min(held, key=lambda h: math.hypot(h.x - walker.x0, h.y - walker.y0))
        self._released_by.add(walker.id)
        self.tracks.remove(h)
        if walker.name is None and h.name:
            walker.name = h.name
        self.events.append({"type": "lost", "track": h.id, "room": h.room, "zones": list(h.zones), "name": h.name,
                            "reason": "got_up", "continued_by": walker.id})

    def _approach(self, t: Track, now: float) -> None:
        """Emit an `approach` event when a person's path goes through a doorway (not just near it) and they will be
        there within approach_s. An opening can set its own `approach_ft` / `approach_s`: a wide archway that people
        walk past can ask for them to be closer and sooner."""
        s = self.s
        t.approached = {k: v for k, v in t.approached.items() if now - v < 10.0}
        sp = math.hypot(t.vx, t.vy)
        if sp < s.approach_speed_ftps or now - t.last_seen > 0.6:
            return
        ux, uy = t.vx / sp, t.vy / sp
        best = None
        for o in self.openings:
            reach = float(o.get("approach_ft") or s.approach_ft)
            within = float(o.get("approach_s") or s.approach_s)
            d = segment_distance((t.x, t.y), o["a"], o["b"])
            if d > reach or d < 0.4 or o["id"] in t.approached:
                continue
            (ax, ay), (bx, by) = o["a"], o["b"]
            ex, ey = bx - ax, by - ay
            length = math.hypot(ex, ey) or 1e-6
            nx, ny = -ey / length, ex / length
            side = (t.x - ax) * nx + (t.y - ay) * ny          # signed distance from the opening's line
            facing = ux * nx + uy * ny                         # cos of the angle to straight through
            if side * facing >= 0 or abs(facing) < s.approach_cos:
                continue                                       # walking away from it, along it, or across at a slant
            travel = abs(side) / abs(facing)                   # feet along their path to the opening's line
            along = ((t.x + ux * travel - ax) * ex + (t.y + uy * travel - ay) * ey) / length
            if along < -0.5 or along > length + 0.5:
                continue                                       # their path passes beside the opening, not through it
            eta = travel / sp
            if eta <= within and (best is None or eta < best[1]):
                best = (o, eta, d)
        if best is None:
            return
        o, eta, d = best
        rooms = self.door_rooms.get(o["id"], [])
        to = next((r for r in rooms if r != t.room), None)
        if t.room and t.room not in rooms:
            return                                    # a doorway that does not lead out of this room
        t.approached[o["id"]] = now
        self.events.append({"type": "approach", "track": t.id, "room": t.room, "to": to, "via": o["id"],
                            "eta": round(eta, 1), "dist": round(d, 1), "name": t.name})

    def occupancy(self, now: float | None = None) -> dict[str, int]:
        """{room_or_zone_id: confirmed people count}. Zones with `min_dwell_s` count a person only after that long."""
        now = self._t if now is None else now
        dwell = {z["id"]: float(z.get("min_dwell_s") or 0) for z in self.zones}
        counts: dict[str, int] = {}
        for t in self.tracks:
            if not t.counted:
                continue
            keys = [t.room] if t.room else []
            keys += [z for z in t.zones if now - t.zone_since.get(z, now) >= dwell.get(z, 0.0)]
            for k in keys:
                counts[k] = counts.get(k, 0) + 1
        return counts

    def dwell(self, now: float | None = None) -> dict[str, float]:
        """{zone_id: seconds the longest-present person has been in it}."""
        now = self._t if now is None else now
        out: dict[str, float] = {}
        for t in self.tracks:
            if t.counted:
                for z, since in t.zone_since.items():
                    out[z] = max(out.get(z, 0.0), now - since)
        return out

    def ghost_candidates(self, now: float | None = None) -> list[dict]:
        """Tracks that look like a reflection rather than a person: appeared mid-room (not through a doorway), outside any
        typed (seating / bed / ...) zone, and have sat within ghost_spread_ft of one spot for ghost_min_s or more."""
        now = self._t if now is None else now
        typed = [z for z in self.zones if z.get("type")]
        out = []
        for t in self.tracks:
            if t.kind == VACUUM or t.origin != "spawn" or now - t.created < self.s.ghost_min_s or t.n < 20:
                continue
            if t.spread > self.s.ghost_spread_ft or t.max_disp > 3 * self.s.ghost_spread_ft + 0.5:
                continue
            if any(point_in_polygon((t.mx, t.my), z["polygon"]) for z in typed):
                continue
            out.append({"track": t.id, "at": [round(t.mx, 2), round(t.my, 2)], "radius": round(max(1.0, 2 * t.spread + 0.6), 2),
                        "age": round(now - t.created), "room": t.room})
        return out


def radars_from_plan(floor: dict) -> list[RadarConfig]:
    out = []
    for s in floor.get("sensors", []) or []:
        if s.get("kind") != "ld2450" or s.get("status") == "disabled":
            continue
        out.append(RadarConfig(id=s["id"], at=(s["at"][0], s["at"][1]), heading=float(s.get("heading", 0)),
                               fov=float(s.get("fov", 120)), range=float(s.get("range", 19.7)), mirror=bool(s.get("mirror")),
                               coverage=list(s.get("coverage") or [])))
    return out


def docks_from_plan(floor: dict) -> dict[str, tuple[float, float]]:
    """{vacuum device id: dock point} for vacuum widgets with a `dock`."""
    return {d["id"]: (float(d["dock"][0]), float(d["dock"][1])) for d in floor.get("devices", []) or []
            if d.get("kind") == "vacuum" and isinstance(d.get("dock"), (list, tuple)) and len(d["dock"]) == 2}


def tracker_from_floor(floor: dict, settings: TrackerSettings | None = None) -> Tracker:
    return Tracker(floor.get("rooms", []) or [], floor.get("zones", []) or [], radars_from_plan(floor), settings,
                   floor.get("openings", []) or [], docks_from_plan(floor), floor.get("walls", []) or [])
