import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import pytest  # noqa: E402

from planlib import Plan, plan_to_sensor  # noqa: E402
from planlib.tracking import Tracker, radars_from_plan  # noqa: E402

FLOOR = Plan.load(ROOT / "examples" / "demo-house" / "plan.yaml").floor()


def tracker(**kw):
    return Tracker(FLOOR["rooms"], FLOOR.get("zones", []), radars_from_plan(FLOOR), **kw)


def seen_by(tr, radar_id, px, py):
    rc = tr.radars[radar_id]
    x, y = plan_to_sensor(rc.at, rc.heading, px, py, rc.mirror)
    return {"x": x, "y": y}


def test_single_person_walk_is_one_track():
    tr = tracker()
    t = 0.0
    for i in range(25):                      # walk west across the living room at 2 ft/s (x 38 -> 28.4)
        t += 0.2
        px, py = 38.0 - i * 0.4, 28.5
        tr.update(t, {"radar_living": [seen_by(tr, "radar_living", px, py)]})
    assert len(tr.tracks) == 1
    trk = tr.tracks[0]
    assert trk.confirmed and trk.room == "living"
    assert trk.x == pytest.approx(38.0 - 24 * 0.4, abs=1.0) and trk.vx < -1.0


def test_two_radars_see_one_person_fused():
    tr = tracker()
    px, py = 30.0, 17.0                      # living room north end: inside both living and dining radar coverage
    for k in range(5):
        tr.update(0.2 * (k + 1), {"radar_living": [seen_by(tr, "radar_living", px + 0.3, py)],
                                  "radar_dining": [seen_by(tr, "radar_dining", px - 0.3, py + 0.2)]})
    assert len(tr.tracks) == 1 and set(tr.tracks[0].sources) == {"radar_living", "radar_dining"}
    assert tr.occupancy() == {"living": 1}


def test_detection_through_wall_is_rejected():
    tr = tracker()
    # the master-bedroom radar looks west; a point beyond its south wall, in the bathroom,: a point inside the bath must be dropped
    tr.update(0.2, {"radar_master_bedroom": [seen_by(tr, "radar_master_bedroom", 6.0, 17.0)]})
    assert tr.tracks == []


def test_track_expires_without_presence_but_holds_with_it():
    # (38, 20): in the living room, clear of the couch zone (whose hold_s would keep the track)
    tr = tracker()
    for k in range(4):
        tr.update(0.2 * (k + 1), {"radar_living": [seen_by(tr, "radar_living", 38, 20)]})
    tr.update(4.0, {"radar_living": []})
    assert tr.tracks == []
    tr2 = tracker()
    for k in range(4):
        tr2.update(0.2 * (k + 1), {"radar_living": [seen_by(tr2, "radar_living", 38, 20)]})
    tr2.update(20.0, {"radar_living": []}, present_rooms={"living"})
    assert len(tr2.tracks) == 1


def test_zone_hold_keeps_a_still_person():
    tr = tracker()           # the demo couch zone is type: seating (held 10 min)
    for k in range(40):      # sits down: 8 s on the couch
        tr.update(0.2 * (k + 1), {"radar_living": [seen_by(tr, "radar_living", 28, 26)]})
    tr.update(300.0, {"radar_living": []})
    assert len(tr.tracks) == 1 and "couch" in tr.tracks[0].zones and tr.tracks[0].held == "couch"
    tr.update(700.0, {"radar_living": []})
    assert tr.tracks == []


def test_two_people_two_tracks():
    tr = tracker()
    for k in range(6):
        tr.update(0.2 * (k + 1), {"radar_living": [seen_by(tr, "radar_living", 34, 22), seen_by(tr, "radar_living", 38, 29)]})
    assert len([t for t in tr.tracks if t.confirmed]) == 2
    assert tr.occupancy()["living"] == 2


def test_room_is_sticky_near_a_boundary():
    from planlib.tracking import Track
    rooms = [{"id": "kitchen", "polygon": [[0, 0], [10, 0], [10, 10], [0, 10]]},
             {"id": "dining", "polygon": [[10, 0], [20, 0], [20, 10], [10, 10]]}]
    tr = Tracker(rooms, [], [])
    trk = Track(1, 9.0, 5.0, hits=5, last_seen=0.0, created=0.0)
    tr.tracks = [trk]
    tr.update(0.1, {})
    assert trk.room == "kitchen"
    for k, x in enumerate([10.4, 9.8, 10.9, 10.2]):     # jitter across the boundary, within 1.5 ft
        trk.x, trk.last_seen = x, 0.1 * (k + 2)
        tr.update(0.1 * (k + 2), {})
        assert trk.room == "kitchen"
    trk.x, trk.last_seen = 12.0, 1.0                    # clearly in the dining room
    tr.update(1.0, {})
    assert trk.room == "dining"
