"""Soft zones (a person is a blur, not a point) and space activity (a hall no radar sees, active from its edges)."""
import copy
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from planlib import plan_to_sensor  # noqa: E402
from planlib.activity import Activity  # noqa: E402
from planlib.model import validate  # noqa: E402
from planlib.tracking import TrackerSettings, blur_inside, tracker_from_floor  # noqa: E402

# living (radar) | hall (no radar) | bath (radar), like the east hall between the living room and the hall bath:
#
#   living x 0-10        hall x 10.4-13.4     bath x 13.8-20, y 4-10
#   archway x 10.2, y 2-6                     bath door x 13.6, y 7-9.5; doorway strip x 13.8-15.4, y 7.2-10
#                                             toilet x 18-20, y 4-6 (untyped: no hold)
HALL_ACTIVITY = {"max_s": 60, "stay_out_s": 3, "exit_to": ["living", "bath"],
                 "rules": [{"occupied": True},
                           {"enter_from": "bath", "lost_in": ["bath_doorway"], "bounce_s": 1.0},
                           {"approach": "archway", "confirm_s": 4}]}
FLOOR = {
    "id": "main",
    "rooms": [{"id": "living", "name": "Living", "polygon": [[0, 0], [10, 0], [10, 10], [0, 10]]},
              {"id": "hall", "name": "Hall", "polygon": [[10.4, 0], [13.4, 0], [13.4, 10], [10.4, 10]],
               "activity": HALL_ACTIVITY},
              {"id": "bath", "name": "Bath", "polygon": [[13.8, 4], [20, 4], [20, 10], [13.8, 10]]}],
    "openings": [{"id": "archway", "kind": "opening", "a": [10.2, 2], "b": [10.2, 6], "approach_ft": 3, "approach_s": 1.5},
                 {"id": "bath_door", "kind": "door", "a": [13.6, 7], "b": [13.6, 9.5]}],
    "zones": [{"id": "bath_doorway", "kind": "zone", "name": "Doorway", "polygon": [[13.8, 7.2], [15.4, 7.2], [15.4, 10], [13.8, 10]]},
              {"id": "toilet", "kind": "zone", "name": "Toilet", "polygon": [[18, 4], [20, 4], [20, 6], [18, 6]]}],
    "sensors": [{"id": "r_living", "kind": "ld2450", "at": [1, 9.8], "heading": 0, "fov": 160, "range": 30, "coverage": ["living"]},
                {"id": "r_bath", "kind": "ld2450", "at": [20, 7], "heading": 270, "fov": 140, "range": 30, "coverage": ["bath"]}],
}
DT = 0.2


class Sim:
    def __init__(self, floor=None, **settings):
        self.floor = floor or FLOOR
        self.tr = tracker_from_floor(self.floor, TrackerSettings(**settings))
        self.act = Activity(self.floor, self.tr)
        self.t = 1000.0
        self.events, self.acts = [], []

    def _raw(self, pts):
        raw = {rid: [] for rid in self.tr.radars}
        for x, y in pts:
            rid = "r_living" if x < 10.2 else "r_bath"
            rc = self.tr.radars[rid]
            sx, sy = plan_to_sensor(rc.at, rc.heading, x, y, rc.mirror)
            raw[rid].append({"x": sx, "y": sy})
        return raw

    def step(self, *pts, dt=DT):
        self.t += dt
        self.tr.update(self.t, self._raw(pts))
        self.events += self.tr.events
        self.acts += self.act.update(self.t)

    def stay(self, secs, *pts):
        for _ in range(round(secs / DT)):
            self.step(*pts)

    def walk(self, a, b, secs):
        n = round(secs / DT)
        for k in range(1, n + 1):
            self.step((a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n))

    def gone(self, secs):
        self.stay(secs)

    @property
    def hall(self):
        return self.act.spaces["hall"]

    def kinds(self, typ):
        return [e for e in self.events if e["type"] == typ]


# ---------------------------------------------------------------------------------------------------- soft zones
def test_blur_share_of_a_rectangle():
    rect = [[0, 0], [2, 0], [2, 2], [0, 2]]
    assert blur_inside(1, 1, 0.01, rect) > 0.99
    assert abs(blur_inside(2, 1, 0.5, rect) - 0.477) < 0.001                # on an edge: half in (less the corners)
    assert abs(blur_inside(2, 1, 0.5, rect, None) - 0.477) < 0.01           # sampled agrees with exact
    assert blur_inside(3, 1, 0.5, rect) < 0.03                              # a foot outside: barely
    tri = [[0, 0], [4, 0], [0, 4]]                                         # not a rectangle: sampled
    assert blur_inside(0.8, 0.8, 0.3, tri) > 0.95 and blur_inside(5, 5, 0.3, tri) == 0.0
    assert abs(blur_inside(2, 2, 0.4, tri) - 0.5) < 0.1


def _edge_jitter(soft):
    """A person standing on the doorway strip's edge, the radar putting them 0.15 ft either side of it each frame."""
    sim = Sim(zone_soft=soft)
    for k in range(60):
        sim.step((15.4 + (0.15 if k % 2 else -0.15), 8.5))
    return [e for e in sim.events if e["type"] in ("zone_enter", "zone_leave") and e["zone"] == "bath_doorway"]


def test_soft_zone_does_not_flicker_at_its_edge():
    assert len(_edge_jitter(False)) > 20                                   # the point flips in and out every frame
    assert len(_edge_jitter(True)) <= 1                                    # the blur settles on one side


def test_soft_zone_enters_and_leaves_promptly():
    sim = Sim()
    sim.stay(1.0, (17.5, 8.5))                                             # at the sink, 2 ft from the strip
    assert "bath_doorway" not in sim.tr.tracks[0].zones
    sim.walk((17.5, 8.5), (14.5, 8.5), 1.0)
    sim.stay(0.8, (14.5, 8.5))                                             # in the middle of the strip
    assert "bath_doorway" in sim.tr.tracks[0].zones
    sim.walk((14.5, 8.5), (17.5, 8.5), 1.0)
    sim.stay(0.4, (17.5, 8.5))
    assert "bath_doorway" not in sim.tr.tracks[0].zones


def test_soft_zone_ignores_a_person_a_foot_off_a_small_zone():
    sim = Sim()
    sim.stay(10, (16.4, 8.5))                                              # 1 ft past the strip's edge, for 10 s
    assert not [e for e in sim.events if e["type"] == "zone_enter" and e["zone"] == "bath_doorway"]


def test_unseen_person_keeps_their_zones():
    sim = Sim()
    sim.stay(2, (14.6, 8.5))
    sim.gone(4)
    lost = sim.kinds("lost")
    assert lost and lost[0]["zones"] == ["bath_doorway"]


# ---------------------------------------------------------------------------------------------------- activity
def test_walking_out_of_the_bath_activates_the_hall():
    sim = Sim()
    sim.stay(3, (17.5, 8.5))                                               # washing hands
    sim.walk((17.5, 8.5), (14.3, 8.5), 1.0)                                # to the door ...
    sim.gone(2.8)                                                          # ... out of the radar's view: lost in the strip
    assert sim.kinds("lost")[-1]["zones"] == ["bath_doorway"]
    assert sim.hall.active is False                                        # waiting out the bounce
    sim.gone(1.0)
    assert sim.hall.active and sim.hall.reason == "from bath"
    assert sim.acts[-1] == {"type": "active", "space": "hall", "reason": "from bath"}
    sim.gone(60)                                                           # into the bedroom (no radar): max_s
    assert not sim.hall.active and sim.hall.released == "timeout"


def test_sitting_on_the_toilet_and_vanishing_does_not():
    sim = Sim()
    sim.walk((15, 8.5), (19, 5), 2.0)
    for k in range(50):                                                    # sitting, jittering
        sim.step((19 + 0.2 * (k % 3 - 1), 5 + 0.15 * (k % 2)))
    sim.gone(20)                                                           # the radar loses a still person
    assert sim.kinds("lost") and not sim.acts and not sim.hall.active


def test_standing_at_the_sink_near_the_door_does_not():
    sim = Sim()
    for k in range(40):
        sim.step((16.3 + 0.25 * (k % 2), 8.5))                             # 0.9-1.15 ft from the strip, noisy
    sim.gone(20)
    assert sim.kinds("lost") and not sim.acts


def test_doorway_bounce_does_not_activate():
    sim = Sim()
    sim.walk((17.5, 8.5), (14.3, 8.5), 1.0)
    sim.gone(2.8)                                                          # lost in the strip ...
    assert sim.kinds("lost")
    sim.stay(1.5, (14.5, 8.6))                                             # ... and straight back (same person, resumed)
    assert not sim.acts and not sim.hall.active


def test_approach_from_the_living_room_then_out_again():
    sim = Sim()
    sim.stay(1, (3, 4))
    sim.walk((3, 4), (9.6, 4), 1.4)                                        # brisk walk at the archway
    assert sim.hall.active and sim.hall.reason == "approach via archway"   # pre-lit, before they are through
    sim.gone(4)                                                            # through the archway, out of view: confirmed
    assert sim.hall.visits and sim.hall.visits[0].confirm_by is None
    sim.gone(15)
    assert sim.hall.active
    sim.walk((9.7, 4), (6, 4), 1.0)                                        # back out into the living room
    assert sim.hall.active                                                 # ... must stay out stay_out_s
    sim.stay(3.5, (6, 4))
    assert not sim.hall.active and sim.hall.released == "exit to living"


def test_approach_then_walking_past_releases():
    sim = Sim()
    sim.stay(1, (3, 4))
    sim.walk((3, 4), (9.3, 4), 1.4)
    assert sim.hall.active
    sim.walk((9.3, 4), (9.3, 8), 1.5)                                      # turns and walks along the wall instead
    sim.stay(4, (9.3, 8))
    assert not sim.hall.active and sim.hall.released == "walked past"


def test_back_into_the_bath_releases():
    sim = Sim()
    sim.walk((17.5, 8.5), (14.3, 8.5), 1.0)
    sim.gone(15)                                                           # in the hall (handover window over)
    assert sim.hall.active
    sim.walk((14.2, 8.4), (17, 6), 1.2)                                    # back in, to the tub side
    sim.stay(3.2, (17, 6))
    assert not sim.hall.active and sim.hall.released == "exit to bath"


def test_occupied_rule_with_hold_on_a_zone():
    floor = copy.deepcopy(FLOOR)
    floor["zones"].append({"id": "reading", "kind": "zone", "name": "Reading", "polygon": [[2, 2], [5, 2], [5, 5], [2, 5]],
                           "activity": {"rules": [{"occupied": True, "hold_s": 5}]}})
    sim = Sim(floor)
    sim.stay(2, (3.5, 3.5))
    sp = sim.act.spaces["reading"]
    assert sp.active and sp.reason == "occupied"
    sim.walk((3.5, 3.5), (8, 8), 1.0)
    sim.stay(3, (8, 8))
    assert sp.active and sp.reason == "occupied (hold)"
    sim.stay(3, (8, 8))
    assert not sp.active and sp.released == "empty"


def test_disabled_activity_is_ignored():
    floor = copy.deepcopy(FLOOR)
    floor["rooms"][1]["activity"] = {**HALL_ACTIVITY, "enabled": False}
    assert Sim(floor).act.spaces == {}


def test_state_reports_why():
    sim = Sim()
    sim.walk((17.5, 8.5), (14.3, 8.5), 1.0)
    sim.gone(5)
    st = sim.act.state("hall", sim.t)
    assert st["active"] and st["reason"] == "from bath" and st["visits"] == 1 and 50 < st["release_at"] - sim.t <= 60


# ---------------------------------------------------------------------------------------------------- validation
def _doc(floor):
    return {"version": 1, "revision": 1, "floors": [floor]}


def test_activity_validates():
    assert validate(_doc(FLOOR)) == []
    bad = copy.deepcopy(FLOOR)
    bad["rooms"][1]["activity"] = {"max_s": -1, "exit_to": ["nowhere"], "stay_out_s": "x",
                                   "rules": [{"enter_from": "attic"}, {"approach": "no_door"}, {"lost_in": ["bath_doorway"]},
                                             {"occupied": True, "hold_s": -2}, {"enter_from": "bath", "lost_in": ["nope"]}]}
    bad["zones"][0]["sigma_ft"] = 0
    errs = "\n".join(validate(_doc(bad)))
    for want in ("max_s", "exit_to", "stay_out_s", "attic", "no_door", "rules[2]", "hold_s", "nope", "sigma_ft"):
        assert want in errs, want
