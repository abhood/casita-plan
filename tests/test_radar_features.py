"""Calibration, assignment, events, conditional ignore zones, learned zones and coverage analysis."""
import itertools
import math
import random
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import pytest  # noqa: E402

from planlib import Plan, plan_to_sensor  # noqa: E402
from planlib.calibration import solve_pose  # noqa: E402
from planlib.coverage import coverage_map, suggest_coverage  # noqa: E402
from planlib.learn import Heatmap, suggest_ignore_zones  # noqa: E402
from planlib.tracking import BIG, Track, Tracker, TrackerSettings, hungarian, tracker_from_floor  # noqa: E402

FLOOR = Plan.load(ROOT / "examples" / "demo-house" / "plan.yaml").floor()


# ---------------------------------------------------------------- assignment
def brute(cost):
    n, m = len(cost), len(cost[0])
    best = (math.inf, [])
    rows = range(n)
    for cols in itertools.permutations(range(m), min(n, m)):
        pairs = list(zip(rows, cols)) if n <= m else None
        if pairs is None:
            continue
        c = sum(cost[r][k] for r, k in pairs)
        best = min(best, (c, pairs))
    return best[0]


@pytest.mark.parametrize("seed", range(8))
def test_hungarian_matches_brute_force(seed):
    rnd = random.Random(seed)
    n, m = rnd.randint(1, 4), rnd.randint(1, 5)
    if n > m:
        n, m = m, n
    cost = [[rnd.uniform(0, 10) for _ in range(m)] for _ in range(n)]
    pairs = hungarian(cost)
    assert len(pairs) == n
    assert sum(cost[r][c] for r, c in pairs) == pytest.approx(brute(cost))
    tpairs = hungarian([list(r) for r in zip(*cost)])          # tall matrix
    assert sum(cost[c][r] for r, c in tpairs) == pytest.approx(brute(cost))


def test_hungarian_skips_gated_pairs():
    assert hungarian([[BIG, 1.0], [BIG, BIG]]) == [(0, 1)]


def test_crossing_people_keep_their_ids():
    rooms = [{"id": "r", "polygon": [[0, 0], [30, 0], [30, 30], [0, 30]]}]
    from planlib.tracking import RadarConfig
    radar = RadarConfig("r1", (15, 29.5), 0, fov=160, range=40)
    tr = Tracker(rooms, [], [radar])
    t, a_id = 0.0, None
    for k in range(30):                    # A walks east, B walks west, crossing at x = 15
        t += 0.1
        a = (9 + k * 0.4, 15.0)
        b = (21 - k * 0.4, 16.2)
        tr.update(t, {"r1": [dict(zip("xy", plan_to_sensor(radar.at, 0, *p))) for p in (a, b)]})
        if k == 3:
            a_id = min(tr.tracks, key=lambda x: x.x).id
    assert len(tr.tracks) == 2
    east = max(tr.tracks, key=lambda x: x.x)
    assert east.id == a_id and east.vx > 0 and east.y == pytest.approx(15.0, abs=0.3)


# ---------------------------------------------------------------- calibration
@pytest.mark.parametrize("mirror", [False, True])
def test_solve_pose_recovers_truth(mirror):
    at, heading = (12.3, 4.7), 137.0
    rnd = random.Random(1)
    pts = [(rnd.uniform(5, 20), rnd.uniform(8, 20)) for _ in range(5)]
    pairs = [(plan_to_sensor(at, heading, *p, mirror), p) for p in pts]
    fit = solve_pose(pairs)
    assert fit.mirror == mirror
    assert fit.heading == pytest.approx(heading, abs=1e-6)
    assert fit.at == pytest.approx(at, abs=1e-6) and fit.rms_ft < 1e-6


def test_solve_pose_with_noise_and_fixed_mount():
    at, heading = (0.0, 0.0), 300.0
    rnd = random.Random(2)
    pairs = []
    for _ in range(4):
        p = (rnd.uniform(-15, -3), rnd.uniform(-10, 2))
        x, y = plan_to_sensor(at, heading, *p)
        pairs.append(((x + rnd.gauss(0, 30), y + rnd.gauss(0, 30)), p))
    fit = solve_pose(pairs, mirror=False, mount=at)
    assert abs((fit.heading - heading + 180) % 360 - 180) < 3 and fit.rms_ft < 0.4
    with pytest.raises(ValueError):
        solve_pose(pairs[:1])


# ---------------------------------------------------------------- events, zones
def walk(tr, radar, path, t0=0.0, dt=0.15):
    rc = tr.radars[radar]
    t = t0
    for p in path:
        t += dt
        tr.update(t, {radar: [dict(zip("xy", plan_to_sensor(rc.at, rc.heading, *p, rc.mirror)))]})
        yield t, list(tr.events)


def test_room_change_event_names_the_doorway():
    floor = {"rooms": [{"id": "a", "polygon": [[0, 0], [10, 0], [10, 10], [0, 10]]},
                       {"id": "b", "polygon": [[10.4, 0], [20, 0], [20, 10], [10.4, 10]]}],
             "openings": [{"id": "door_ab", "kind": "door", "a": [10.2, 4], "b": [10.2, 7]}],
             "sensors": [{"id": "r", "kind": "ld2450", "at": [0.2, 5.5], "heading": 90, "fov": 120, "range": 25}]}
    tr = tracker_from_floor(floor)
    evs = [e for _, es in walk(tr, "r", [(3 + i * 0.5, 5.5) for i in range(30)]) for e in es]
    rooms = [e for e in evs if e["type"] == "room"]
    assert rooms and rooms[0]["from"] == "a" and rooms[0]["to"] == "b" and rooms[0]["via"] == "door_ab"


def test_zone_events_dwell_and_hold():
    zones = [{"id": "sofa", "polygon": [[4, 4], [8, 4], [8, 8], [4, 8]], "min_dwell_s": 1.0, "hold_s": 30}]
    rooms = [{"id": "r", "polygon": [[0, 0], [20, 0], [20, 20], [0, 20]]}]
    from planlib.tracking import RadarConfig
    tr = Tracker(rooms, zones, [RadarConfig("rad", (10, 19.5), 0, fov=160, range=30)])
    evs = [e for _, es in walk(tr, "rad", [(6, 6)] * 4) for e in es]
    assert any(e["type"] == "zone_enter" and e["zone"] == "sofa" for e in evs)
    assert "sofa" not in tr.occupancy()                    # not yet 1 s in the zone
    list(walk(tr, "rad", [(6, 6)] * 40, t0=0.6))           # sits for 6 s
    assert tr.occupancy().get("sofa") == 1 and tr.dwell()["sofa"] >= 1.0
    tr.update(30.0, {"rad": []})                           # vanished, but within the zone's 30 s hold
    assert len(tr.tracks) == 1
    tr.update(45.0, {"rad": []})
    assert tr.tracks == [] and tr.events[0]["type"] == "lost"


def test_conditional_ignore_zone():
    zones = [{"id": "fan", "kind": "ignore", "polygon": [[4, 4], [8, 4], [8, 8], [4, 8]], "active_when": "fan.x"}]
    rooms = [{"id": "r", "polygon": [[0, 0], [20, 0], [20, 20], [0, 20]]}]
    from planlib.tracking import RadarConfig
    tr = Tracker(rooms, zones, [RadarConfig("rad", (10, 19.5), 0, fov=160, range=30)])
    list(walk(tr, "rad", [(6, 6)] * 3))
    assert tr.tracks == []                                 # fan on: ignored
    tr.inactive_zones = {"fan"}
    list(walk(tr, "rad", [(6, 6)] * 3, t0=5))
    assert len(tr.tracks) == 1


# ---------------------------------------------------------------- learning, coverage
def test_heatmap_decay_and_suggested_zones():
    hm = Heatmap(cell_ft=0.5, half_life_s=100)
    for k in range(20):
        hm.add(6.1, 6.1, now=k)
        hm.add(6.6, 6.2, now=k)
    hm.add(15, 15, now=20)                                 # a single stray point
    zones = suggest_ignore_zones(hm.cells, hm.cell, min_count=3)
    assert len(zones) == 1
    (x0, y0), _, (x1, y1), _ = zones[0]["polygon"]
    assert x0 < 6.1 < x1 and y0 < 6.1 < y1 and x1 - x0 < 3
    before = hm.total
    hm.add(0, 0, now=120)
    assert hm.total < before                               # decayed


def test_coverage_analysis_on_demo_house():
    cm = coverage_map(FLOOR)
    assert cm["rooms"]["living"]["covered"] > 0.5
    assert cm["rooms"]["bedroom"]["covered"] == 0          # no radar there
    assert cm["rooms"]["living"]["overlap"] > 0            # living and dining radars overlap
    radar = next(s for s in FLOOR["sensors"] if s["id"] == "radar_master_bedroom")
    assert suggest_coverage(radar, FLOOR)[0] == "master_bedroom"
