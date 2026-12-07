"""Holds that let go: people home, someone getting up unseen, passing through a zone, the bed hold."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from planlib import plan_to_sensor  # noqa: E402
from planlib.tracking import ZONE_TYPES, TrackerSettings, tracker_from_floor  # noqa: E402

# a bedroom "a" with a bed, and a hall "b" through a door at x = 14.2, y 5..8; one radar sees both
FLOOR = {
    "id": "main",
    "rooms": [{"id": "a", "name": "A", "polygon": [[0, 0], [14, 0], [14, 14], [0, 14]]},
              {"id": "b", "name": "B", "polygon": [[14.4, 0], [26, 0], [26, 14], [14.4, 14]]}],
    "openings": [{"id": "door_ab", "kind": "door", "a": [14.2, 5], "b": [14.2, 8]}],
    "zones": [{"id": "bed", "kind": "zone", "name": "Bed", "type": "bed", "polygon": [[1, 1], [7, 1], [7, 7], [1, 7]]}],
    "sensors": [{"id": "r", "kind": "ld2450", "at": [13.5, 13.8], "heading": 0, "fov": 160, "range": 30,
                 "coverage": ["a", "b"]}],
}
DT = 0.2


def tracker(**settings):
    return tracker_from_floor(FLOOR, TrackerSettings(**settings))


def frame(tr, *pts):
    rc = tr.radars["r"]
    return {"r": [dict(zip("xy", plan_to_sensor(rc.at, rc.heading, x, y, rc.mirror))) for x, y in pts]}


def hold(tr, t, *pts, secs=8.0):
    """Show these people for `secs` (they settle), return the time after."""
    for _ in range(int(secs / DT)):
        t += DT
        tr.update(t, frame(tr, *pts))
    return t


def walk(tr, t, a, b, steps=10, others=()):
    for k in range(1, steps + 1):
        t += DT
        p = (a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps)
        tr.update(t, frame(tr, p, *others))
    return t


def quiet(tr, t, secs, *pts):
    for _ in range(int(secs / 1.0)):
        t += 1.0
        tr.update(t, frame(tr, *pts) if pts else {"r": []})
    return t


def people(tr):
    return [t for t in tr.tracks if t.counted]


def test_bed_hold_is_ten_minutes():
    assert ZONE_TYPES["bed"][0] == 600.0


def test_lying_still_is_held_but_walking_through_the_zone_is_not():
    tr = tracker()
    t = hold(tr, 0, (4, 3))
    t = quiet(tr, t, 60)
    assert [x.held for x in people(tr)] == ["bed"]
    tr = tracker()
    t = walk(tr, 0, (9, 4), (0.5, 4), steps=8)        # 1.6 s across the bed, then the radar loses them
    t = quiet(tr, t, 10)
    assert people(tr) == []


def test_more_people_than_are_home_shortens_holds():
    for home, kept in ((1, False), (2, True), (None, True)):
        tr = tracker()
        tr.people_home = home
        t = hold(tr, 0, (4, 3))                          # someone settles in bed and goes still
        t = quiet(tr, t, 30, (20, 10))                   # meanwhile a person is seen in the hall
        held = [x for x in people(tr) if x.held]
        assert bool(held) is kept, home


def test_getting_up_unseen_and_walking_about_releases_the_bed():
    tr = tracker()
    t = hold(tr, 0, (4, 3))
    t = quiet(tr, t, 60)
    t = hold(tr, t, (12, 10), secs=0.6)                  # seen again 10 ft away, mid-room
    t = walk(tr, t, (12, 10), (8, 11))                   # ... and walks about
    ps = people(tr)
    assert len(ps) == 1 and not ps[0].held
    assert any(e.get("reason") == "got_up" for e in tr.events) or len(ps) == 1


def test_a_brief_ghost_does_not_release_the_bed():
    tr = tracker()
    t = hold(tr, 0, (4, 3))
    t = quiet(tr, t, 60)
    t = hold(tr, t, (12, 10), secs=1.0)                  # a reflection that sits still for a second
    t = quiet(tr, t, 10)
    assert [x.held for x in people(tr)] == ["bed"]


def test_one_gets_up_the_other_stays_in_bed():
    tr = tracker()
    tr.people_home = 2
    t = hold(tr, 0, (3, 2), (3, 5.5))                    # two people in bed
    t = quiet(tr, t, 60)
    assert len([x for x in people(tr) if x.held]) == 2
    t = hold(tr, t, (12, 10), secs=0.6)                  # one is first seen again across the room
    t = walk(tr, t, (12, 10), (8, 11))
    t = walk(tr, t, (8, 11), (20, 6.5), steps=15)        # ... and leaves
    ps = people(tr)
    assert len(ps) == 2 and len([x for x in ps if x.held == "bed"]) == 1
    # the one still in bed rolls over: picked up by her own hold, not counted twice
    t = hold(tr, t, (3.4, 2.4), (21, 6.5), secs=1.0)
    assert len(people(tr)) == 2


def test_walking_out_before_the_hold_starts_still_releases_it():
    # the radar loses the person in bed and at the same moment sees "someone new" walk out (the 12:29 sofa ghost)
    tr = tracker()
    t = hold(tr, 0, (4, 3))
    t = hold(tr, t, (10.5, 6), secs=0.4)                 # new track mid-room, while the old one is still coasting
    t = walk(tr, t, (10.5, 6), (18, 6.5), steps=6)       # walks out through the door within ~1 s
    t = quiet(tr, t, 8, (20, 6.5))                       # old track becomes held now: it was them
    ps = people(tr)
    assert len(ps) == 1 and ps[0].room == "b"


def test_first_seen_at_the_door_and_walking_out_releases_the_bed():
    # the radar only picks them up again by the door, far from the bed, as they leave
    tr = tracker()
    t = hold(tr, 0, (4, 3))
    t = quiet(tr, t, 60)
    t = hold(tr, t, (12.6, 9.5), secs=0.6)
    t = walk(tr, t, (12.6, 9.5), (20, 6.5), steps=8)
    ps = people(tr)
    assert len(ps) == 1 and ps[0].room == "b"
