import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import pytest  # noqa: E402

from planlib import Plan, PlanError, plan_to_sensor, point_in_polygon, sensor_to_plan, validate  # noqa: E402
from planlib.geometry import heading_vectors  # noqa: E402

PLAN = ROOT / "examples" / "demo-house" / "plan.yaml"


def test_heading_vectors_cardinal():
    for h, fwd, right in [(0, (0, -1), (1, 0)), (90, (1, 0), (0, 1)), (180, (0, 1), (-1, 0)), (270, (-1, 0), (0, -1))]:
        f, r = heading_vectors(h)
        assert f == pytest.approx(fwd, abs=1e-9) and r == pytest.approx(right, abs=1e-9)


def test_sensor_transform_roundtrip():
    for mirror in (False, True):
        x, y = sensor_to_plan((10, 20), 235, 812.0, 2440.0, mirror)
        assert plan_to_sensor((10, 20), 235, x, y, mirror) == pytest.approx((812.0, 2440.0), abs=1e-6)


def test_sensor_forward_is_heading():
    # a target straight ahead 3048 mm (10 ft) of a west-facing sensor is 10 ft west of it
    assert sensor_to_plan((30, 25), 270, 0, 3048) == pytest.approx((20, 25), abs=1e-9)
    # positive x is to the sensor's right: facing west, right is north (-y)
    assert sensor_to_plan((30, 25), 270, 304.8, 0) == pytest.approx((30, 24), abs=1e-9)
    assert sensor_to_plan((30, 25), 270, 304.8, 0, mirror=True) == pytest.approx((30, 26), abs=1e-9)


def test_point_in_polygon():
    sq = [(0, 0), (4, 0), (4, 4), (0, 4)]
    assert point_in_polygon((2, 2), sq) and not point_in_polygon((5, 2), sq)


def test_demo_plan_is_valid():
    p = Plan.load(PLAN)
    assert validate(p.doc) == []
    f = p.floor()
    ids = {r["id"] for r in f["rooms"]}
    assert {"living", "kitchen", "dining", "master_bedroom", "bathroom"} <= ids
    radars = [s for s in f["sensors"] if s["kind"] == "ld2450"]
    assert len(radars) == 3
    # every radar's coverage rooms exist
    rooms = {r["id"]: r for r in f["rooms"]}
    for s in radars:
        for rid in s["coverage"]:
            assert rid in rooms


def test_lights_inside_extent():
    f = Plan.load(PLAN).floor()
    x0, y0, x1, y1 = f["extent"]
    for lt in f["lights"]:
        for pt in ([lt["at"]] if "at" in lt else lt["path"]):
            assert x0 - 1 <= pt[0] <= x1 + 2 and y0 - 1 <= pt[1] <= y1 + 1, lt["id"]


def test_script_does_not_clobber_gui_objects(tmp_path):
    p = Plan.new()
    p.zone("couch", [(0, 0), (3, 0), (3, 3)])                # GUI-created (no managed_by)
    p.script("demo").zone("couch", [(0, 0), (9, 0), (9, 9)])
    assert p.floor()["zones"][0]["polygon"][1] == [3, 0]
    p.script("demo").light("l1", at=(1, 1), entity="light.a")
    p.script("other")
    with pytest.raises(PermissionError):
        p.light("l1", at=(2, 2))
    p.script("demo").light("l1", at=(2, 2))
    assert p.floor()["lights"][0]["at"] == [2, 2]
    out = p.save(tmp_path / "x.plan.yaml")
    assert Plan.load(out).doc["revision"] == 1


def test_invalid_plan_rejected(tmp_path):
    p = Plan.new()
    p.floor()["rooms"].append({"id": "Bad Id", "polygon": [[0, 0]]})
    with pytest.raises(PlanError):
        p.save(tmp_path / "bad.yaml")
    assert any("bad id" in e for e in validate(p.doc))
    assert math.isfinite(1.0)
