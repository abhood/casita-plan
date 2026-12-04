"""Track handover, typed-zone holds, vacuum and pet tagging, doorway approach events, ghost suggestions and sticky
identities, on a small two-room floor."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import pytest  # noqa: E402

from planlib import plan_to_sensor  # noqa: E402
from planlib.identity import Identities  # noqa: E402
from planlib.model import validate  # noqa: E402
from planlib.tracking import PET, VACUUM, Tracker, TrackerSettings, tracker_from_floor  # noqa: E402

# two 12 x 10 ft rooms side by side, a door between them, one radar on the west wall looking east at both
FLOOR = {
    "id": "main",
    "rooms": [{"id": "a", "name": "A", "polygon": [[0, 0], [12, 0], [12, 10], [0, 10]]},
              {"id": "b", "name": "B", "polygon": [[12.4, 0], [24, 0], [24, 10], [12.4, 10]]}],
    "openings": [{"id": "door_ab", "kind": "door", "a": [12.2, 4], "b": [12.2, 7], "entity": "binary_sensor.door_ab"}],
    "zones": [{"id": "sofa", "kind": "zone", "type": "seating", "polygon": [[2, 1], [6, 1], [6, 3], [2, 3]]},
              {"id": "desk", "kind": "zone", "type": "workstation", "hold_s": 30, "hold_max_s": 300,
               "hold_when": "switch.pc", "polygon": [[18, 7], [22, 7], [22, 9.5], [18, 9.5]]}],
    "sensors": [{"id": "r", "kind": "ld2450", "at": [0, 5], "heading": 90, "fov": 150, "range": 30}],
    "devices": [{"id": "robot", "kind": "vacuum", "at": [20, 2], "entity": "vacuum.robot", "dock": [20, 2]}],
}


def tracker(**settings) -> Tracker:
    return tracker_from_floor(FLOOR, TrackerSettings(**settings))


def at(tr: Tracker, *pts):
    rc = tr.radars["r"]
    out = []
    for px, py in pts:
        x, y = plan_to_sensor(rc.at, rc.heading, px, py, rc.mirror)
        out.append({"x": x, "y": y})
    return {"r": out}


def run(tr, t0, pts, n=5, dt=0.2):
    t = t0
    for _ in range(n):
        t += dt
        tr.update(t, at(tr, *pts))
    return t


# ---------------------------------------------------------------- handover
def test_handover_continues_a_lost_person():
    tr = tracker()
    t = run(tr, 0, [(8, 5)])
    trk = tr.tracks[0]
    trk.name = "Sam"
    tid = trk.id
    tr.update(t + 4, {"r": []})                          # gone past coast_s
    assert tr.tracks == [] and [e["type"] for e in tr.events] == ["lost"]
    run(tr, t + 6, [(9.5, 5.5)], n=3)                    # picked up again 1.6 ft away, 2 s later
    assert len(tr.tracks) == 1
    trk = tr.tracks[0]
    assert trk.id == tid and trk.name == "Sam" and trk.resumed == 1
    assert any(e["type"] == "new" and e.get("resumed") for e in tr.events) or trk.announced


def test_no_handover_when_far_or_late():
    tr = tracker()
    t = run(tr, 0, [(8, 5)])
    tid = tr.tracks[0].id
    tr.update(t + 4, {"r": []})
    run(tr, t + 5, [(8, 0.7)], n=3)                      # 4.3 ft away: too far
    assert tr.tracks[0].id != tid
    tr2 = tracker()
    t = run(tr2, 0, [(8, 5)])
    tid = tr2.tracks[0].id
    tr2.update(t + 4, {"r": []})
    run(tr2, t + 20, [(8, 5)], n=3)                      # same spot but 16 s after it was lost
    assert tr2.tracks[0].id != tid


# ---------------------------------------------------------------- typed zone holds
def test_seating_zone_holds_a_still_person():
    tr = tracker()
    t = run(tr, 0, [(4, 2)])
    assert tr.tracks[0].zones == ["sofa"]
    tr.update(t + 300, {"r": []})                        # 5 min unseen: seating holds 10 min by default
    assert len(tr.tracks) == 1 and tr.tracks[0].held == "sofa"
    assert tr.occupancy() == {"a": 1, "sofa": 1}
    tr.update(t + 700, {"r": []})
    assert tr.tracks == []


def test_hold_when_extends_and_explicit_hold_overrides_type():
    tr = tracker()
    t = run(tr, 0, [(20, 8)])
    tr.update(t + 60, {"r": []})                         # desk: hold_s 30 overrides the workstation default
    assert tr.tracks == []
    tr = tracker()
    tr.extended_zones = {"desk"}                         # switch.pc on: hold_max_s 300
    t = run(tr, 0, [(20, 8)])
    tr.update(t + 200, {"r": []})
    assert len(tr.tracks) == 1 and tr.tracks[0].held == "desk"


def test_standing_up_from_a_held_seat_is_the_same_track():
    tr = tracker()
    t = run(tr, 0, [(4, 2)])
    tid = tr.tracks[0].id
    tr.update(t + 120, {"r": []})
    run(tr, t + 121, [(4.5, 3.5)], n=3)                  # stands up next to the sofa
    assert [x.id for x in tr.tracks] == [tid] and tr.tracks[0].held is None


def walk(tr, t0, pts, dt=0.1):
    """One detection per update along pts (fine steps, so the per-update gate is tight, as in the integration)."""
    t = t0
    for p in pts:
        t += dt
        tr.update(t, at(tr, p))
    return t


def test_held_person_is_picked_up_a_few_feet_away():
    tr = tracker()
    t = run(tr, 0, [(4, 2)])
    tid = tr.tracks[0].id
    tr.update(t + 120, {"r": []})
    assert tr.tracks[0].held == "sofa"
    t = walk(tr, t + 120, [(9.5, 4.5)] * 3)             # first seen 6 ft from the seat, beyond the per-update gate
    assert [x.id for x in tr.tracks] == [tid] and tr.tracks[0].held is None


def test_getting_up_unseen_and_walking_out_releases_the_hold():
    tr = tracker(held_reach_ft=2.0)                      # too far for the reach: a new track appears ...
    t = run(tr, 0, [(4, 2)])
    held_id = tr.tracks[0].id
    tr.tracks[0].name = "Sam"
    tr.update(t + 120, {"r": []})
    pts = [(8 + 0.3 * i, 5.5) for i in range(30)]       # ... and walks out through the door into room b
    t = walk(tr, t + 120, pts)
    people = [x for x in tr.tracks if x.counted]
    assert len(people) == 1 and people[0].id != held_id and people[0].room == "b"
    assert people[0].name == "Sam"                       # the name follows the person who got up
    assert tr.occupancy().get("sofa", 0) == 0


def test_someone_else_walking_through_keeps_the_hold():
    tr = tracker()
    t = run(tr, 0, [(4, 2)])
    held_id = tr.tracks[0].id
    tr.update(t + 120, {"r": []})
    pts = [(20 - 0.3 * i, 5.5) for i in range(30)]      # someone comes in from room b (born there) and goes back
    t = walk(tr, t + 120, pts + list(reversed(pts)))
    assert any(x.id == held_id and x.held == "sofa" for x in tr.tracks)


# ---------------------------------------------------------------- vacuums and pets
def test_vacuum_leaving_its_dock_is_not_a_person():
    tr = tracker()
    tr.vacuums_out = {"robot"}
    t = 0
    for k in range(10):                                  # leaves the dock heading west
        t += 0.2
        tr.update(t, at(tr, (20 - k * 0.3, 2.5)))
    assert len(tr.tracks) == 1 and tr.tracks[0].kind == VACUUM
    assert tr.occupancy() == {} and not any(e["type"] in ("new", "room") for e in tr.events)
    tr.vacuums_out = set()                               # docked again, but this track is still out in the room
    tr.update(t + 0.2, at(tr, (17, 2.5)))
    assert tr.tracks[0].kind == "person"


def test_dock_spawn_is_a_person_while_the_vacuum_is_docked():
    tr = tracker()
    run(tr, 0, [(20, 2.5)])
    assert tr.tracks[0].kind == "person"


def test_pet_filter_tags_spawns_in_a_closed_empty_room():
    tr = tracker(pet_filter=True, pet_quiet_s=60)
    tr.update(0.1, {"r": []})
    run(tr, 100, [(18, 4)])                              # door closed, nobody in B for 100 s
    assert tr.tracks[0].kind == PET and tr.occupancy() == {}
    tr2 = tracker(pet_filter=True, pet_quiet_s=60)
    tr2.open_doors = {"door_ab"}
    tr2.update(0.1, {"r": []})
    run(tr2, 100, [(18, 4)])
    assert tr2.tracks[0].kind == "person"


# ---------------------------------------------------------------- approach
def test_approach_event_before_reaching_a_door():
    tr = tracker()
    t, evs = 0.0, []
    for k in range(20):                                  # walk east toward the door at 3 ft/s
        t += 0.2
        tr.update(t, at(tr, (4 + k * 0.6, 5.5)))
        evs += tr.events
    ap = [e for e in evs if e["type"] == "approach"]
    assert len(ap) == 1
    assert ap[0]["to"] == "b" and ap[0]["via"] == "door_ab" and ap[0]["room"] == "a" and ap[0]["eta"] <= 2.5
    room = [e for e in evs if e["type"] == "room"]
    assert room and room[0]["to"] == "b" and evs.index(ap[0]) < evs.index(room[0])


def test_no_approach_when_walking_along_the_wall():
    tr = tracker()
    t, evs = 0.0, []
    for k in range(15):                                  # walk south, parallel to the dividing wall
        t += 0.2
        tr.update(t, at(tr, (9, 1 + k * 0.5)))
        evs += tr.events
    assert not [e for e in evs if e["type"] == "approach"]


# ---------------------------------------------------------------- ghosts
def test_ghost_candidates_skip_typed_zones_and_walkers():
    tr = tracker(ghost_min_s=60)
    t = 0.0
    for k in range(400):                                 # a reflection jittering at (9, 8) and a still person on the sofa
        t += 0.2
        j = 0.15 if k % 2 else -0.15
        tr.update(t, at(tr, (9 + j, 8), (4, 2 + j)))
    ghosts = tr.ghost_candidates()
    assert len(ghosts) == 1 and ghosts[0]["at"] == pytest.approx([9, 8], abs=0.3) and ghosts[0]["room"] == "a"


# ---------------------------------------------------------------- identities
def _person(tr, t, pt, n=5):
    return run(tr, t, [pt], n=n)


def test_identity_binds_when_unambiguous_and_sticks_when_the_phone_stays_behind():
    tr = tracker()
    ids = Identities(["Sam"])
    t = _person(tr, 0, (6, 5))
    ids.update(t, tr.tracks, {"Sam": {"a"}})
    assert tr.tracks[0].name == "Sam" and ids.people["Sam"].state == "tracked"
    for k in range(20):                                  # walks into B; the phone stays in A
        t += 0.2
        tr.update(t, at(tr, (9 + k * 0.6, 5.5)))
        ids.update(t, tr.tracks, {"Sam": {"a"}})
    assert tr.tracks[0].room == "b" and tr.tracks[0].name == "Sam" and ids.people["Sam"].room == "b"


def test_identity_waits_while_two_people_share_the_room():
    tr = tracker()
    ids = Identities(["Sam"])
    t = run(tr, 0, [(4, 5), (9, 5)])
    ids.update(t, tr.tracks, {"Sam": {"a"}})
    assert not any(x.name for x in tr.tracks) and ids.people["Sam"].state == "unknown"


def test_identity_dropped_when_named_tracks_cross():
    tr = tracker()
    t = run(tr, 0, [(4, 3), (9, 8)])
    tr.tracks[0].name, tr.tracks[1].name = "Sam", "Alex"
    ids = Identities(["Sam", "Alex"])
    for k in range(12):                                  # walk toward each other until they meet
        t += 0.2
        f = min(1.0, k / 10)
        tr.update(t, at(tr, (4 + 2.5 * f, 3 + 2.5 * f), (9 - 2.5 * f, 8 - 2.5 * f)))
        ids.update(t, tr.tracks, {"Sam": {"a"}, "Alex": {"a"}})
    assert all(x.name is None for x in tr.tracks)
    assert {e["reason"] for e in ids.events if e["type"] == "unbind"} <= {"crossed"}


def test_identity_dropped_after_presence_moves_elsewhere():
    tr = tracker()
    ids = Identities(["Sam"])
    t = _person(tr, 0, (6, 5))
    ids.update(t, tr.tracks, {"Sam": {"a"}})
    t = _person(tr, t, (6, 5), n=2)
    ids.update(t, tr.tracks, {"Sam": {"b"}})            # the tag moved to B but the track did not
    assert tr.tracks[0].name == "Sam"                    # ... not yet (presence can lead a walking person)
    t = _person(tr, t + 25, (6, 5), n=2)
    ids.update(t, tr.tracks, {"Sam": {"b"}})
    assert tr.tracks[0].name is None and ids.people["Sam"].state == "unknown"


def test_identity_ignores_vacuums_and_marks_away():
    tr = tracker()
    tr.vacuums_out = {"robot"}
    t = run(tr, 0, [(20, 2.3)])
    ids = Identities(["Sam"])
    ids.update(t, tr.tracks, {"Sam": {"b"}}, away=())
    assert tr.tracks[0].name is None
    ids.update(t, tr.tracks, {"Sam": set()}, away=["Sam"])
    assert ids.people["Sam"].state == "away"


# ---------------------------------------------------------------- validation
def test_validate_zone_types_and_dock():
    doc = {"version": 1, "revision": 0, "floors": [dict(FLOOR)]}
    assert validate(doc) == []
    bad = {"version": 1, "revision": 0, "floors": [{**FLOOR, "zones": [{**FLOOR["zones"][0], "type": "couch"}],
                                                     "devices": [{**FLOOR["devices"][0], "dock": [1]}]}]}
    errs = validate(bad)
    assert any("type must be one of" in e for e in errs) and any("dock must be" in e for e in errs)
