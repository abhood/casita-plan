"""Through-wall echoes: a radar that sees a person in the next room through the wall must not add a second person."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from planlib import plan_to_sensor  # noqa: E402
from planlib.tracking import Tracker, TrackerSettings, tracker_from_floor  # noqa: E402

# bedroom "a" and a toilet room "b" side by side; a wall at x = 12.2 with a door at y 4..7; one radar in each room
FLOOR = {
    "id": "main",
    "rooms": [{"id": "a", "name": "A", "polygon": [[0, 0], [12, 0], [12, 10], [0, 10]]},
              {"id": "b", "name": "B", "polygon": [[12.4, 0], [24, 0], [24, 10], [12.4, 10]]}],
    "walls": [{"id": "w", "a": [12.2, 0], "b": [12.2, 10], "thickness": 0.4}],
    "openings": [{"id": "door_ab", "kind": "door", "a": [12.2, 4], "b": [12.2, 7]}],
    "sensors": [{"id": "ra", "kind": "ld2450", "at": [0.2, 2], "heading": 90, "fov": 150, "range": 30,
                 "coverage": ["a"]},
                {"id": "rb", "kind": "ld2450", "at": [23.8, 2], "heading": 270, "fov": 150, "range": 30,
                 "coverage": ["b"]}],
}
TOILET = (13.5, 1.5)          # the real person, seen directly by rb
ECHO = (11.3, 1.6)            # ra's view of them through the wall, inside its coverage room


def tracker(**settings) -> Tracker:
    return tracker_from_floor(FLOOR, TrackerSettings(**settings))


def raw(tr: Tracker, **by_radar):
    out = {}
    for rid, pts in by_radar.items():
        rc = tr.radars[rid]
        out[rid] = [dict(zip("xy", plan_to_sensor(rc.at, rc.heading, px, py, rc.mirror))) for px, py in pts]
    return out


def people(tr: Tracker, frames: dict, n: int = 20) -> list:
    for i in range(n):
        tr.update(100.0 + i * 0.1, frames)
    return [t for t in tr.tracks if t.counted]


def test_echo_through_wall_is_dropped():
    tr = tracker()
    ts = people(tr, raw(tr, ra=[ECHO], rb=[TOILET]))
    assert len(ts) == 1
    assert ts[0].room == "b"


def test_established_track_wins_over_a_new_echo():
    # the person walked into the bedroom first and is tracked there; then rb sees an echo of them in the toilet room
    tr = tracker()
    people(tr, raw(tr, ra=[ECHO]))
    ts = people(tr, raw(tr, ra=[ECHO], rb=[TOILET]))
    assert len(ts) == 1
    assert ts[0].room == "a"


def test_echo_kept_when_turned_off():
    tr = tracker(wall_ghost_ft=0)
    assert len(people(tr, raw(tr, ra=[ECHO], rb=[TOILET]))) == 2


def test_echo_alone_is_kept():
    # nobody seen on the other side: the radar's detection is all there is
    tr = tracker()
    assert len(people(tr, raw(tr, ra=[ECHO]))) == 1


def test_real_person_far_from_the_wall_is_kept():
    tr = tracker()
    assert len(people(tr, raw(tr, ra=[(6, 2)], rb=[TOILET]))) == 2


def test_people_either_side_of_a_doorway_are_kept():
    # the line between them passes through the door, not the wall
    tr = tracker()
    dets = tr.fuse(tr.project("ra", raw(tr, ra=[(10.6, 5.5)])["ra"]) + tr.project("rb", raw(tr, rb=[(13.4, 5.5)])["rb"]))
    assert len(dets) == 2
    assert len(tr.wall_bleed(dets)) == 2


def test_crosses_wall():
    tr = tracker()
    assert tr.crosses_wall((11, 2), (13, 2))
    assert not tr.crosses_wall((11, 5.5), (13, 5.5))       # through the door
    assert not tr.crosses_wall((2, 2), (11, 2))
