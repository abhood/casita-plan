"""Casita Plan model: load / validate / save `*.plan.yaml`.

The model is plain data (dicts and lists) so the GUI, the HA integration and Python scripts all share one format.
See docs/plan-format.md for the schema; `validate()` enforces it.
"""
from __future__ import annotations

import copy
import re
from pathlib import Path
from typing import Any

import yaml

from .geometry import polygon_area
from .tracking import ZONE_TYPES

SCHEMA_VERSION = 1
ID_RE = re.compile(r"^[a-z0-9][a-z0-9_\-]*$")

# collections that live on a floor, each a list of objects with a unique `id`
COLLECTIONS = ("rooms", "walls", "openings", "lights", "objects", "sensors", "zones", "labels", "devices")
DEVICE_KINDS = {"thermostat", "vacuum", "energy", "car", "appliance", "media", "reading", "alarm", "cover"}

SENSOR_KINDS = {"ld2450", "ld2410", "mmwave", "motion", "occupancy", "presence", "camera", "contact", "other"}
OPENING_KINDS = {"door", "double_door", "french_door", "pocket_door", "bifold", "bypass", "barn_door", "dutch_door", "gate",
                 "window", "casement", "bay_window", "slider", "garage_door", "opening"}
ZONE_KINDS = {"zone", "ignore"}
UNITS = {"ft", "m"}
OBJECT_TYPES = {"sofa", "sectional", "loveseat", "chair", "armchair", "recliner", "ottoman", "coffee_table", "side_table", "tv",
                "media_console", "bookshelf", "fireplace", "piano", "upright_piano", "rug", "round_rug", "plant", "table",
                "round_table", "dining_set", "bench", "bar_stool", "counter", "island", "cabinet", "fridge", "range", "cooktop",
                "wall_oven", "dishwasher", "sink", "pantry", "bed", "bunk_bed", "crib", "nightstand", "dresser", "wardrobe",
                "closet", "vanity_table", "toilet", "tub", "freestanding_tub", "shower", "vanity", "washer", "dryer",
                "laundry_sink", "desk", "l_desk", "office_chair", "file_cabinet", "workbench", "shelving", "water_heater",
                "furnace", "electrical_panel", "trash", "treadmill", "exercise_bike", "pool_table", "ping_pong", "pet_bed",
                "car", "bike", "hot_tub", "pool", "grill", "patio_set", "lounger", "umbrella", "fire_pit", "tree", "shrub",
                "raised_bed", "ac_unit", "stairs", "spiral_stairs", "column", "rect", "circle", "polygon", "text"}


class PlanError(ValueError):
    pass


def _num_pair(v: Any) -> bool:
    return isinstance(v, (list, tuple)) and len(v) == 2 and all(isinstance(c, (int, float)) for c in v)


def validate(doc: dict) -> list[str]:
    """Return a list of problems (empty = valid)."""
    errs: list[str] = []
    if doc.get("version") != SCHEMA_VERSION:
        errs.append(f"version must be {SCHEMA_VERSION}")
    if not isinstance(doc.get("revision"), int):
        errs.append("revision must be an integer")
    if doc.get("display_units", "ft") not in UNITS:
        errs.append(f"display_units must be one of {sorted(UNITS)}")
    for i, person in enumerate(doc.get("people") or []):
        if not isinstance(person, dict) or not isinstance(person.get("name"), str) or not isinstance(person.get("entity"), str):
            errs.append(f"people[{i}]: needs name and entity (a room/area sensor, e.g. from Bermuda)")
    hh = doc.get("household")
    if hh is not None and (not isinstance(hh, list) or not all(isinstance(e, str) and e.startswith("person.") for e in hh)):
        errs.append("household must be a list of person entity ids (person.*)")
    floors = doc.get("floors")
    if not isinstance(floors, list) or not floors:
        return errs + ["floors must be a non-empty list"]
    floor_ids = [f.get("id") for f in floors]
    if len(set(floor_ids)) != len(floor_ids):
        errs.append("floor ids must be unique")
    seen_global: dict[str, str] = {}
    for f in floors:
        fid = f.get("id", "?")
        for coll in COLLECTIONS:
            for item in f.get(coll, []) or []:
                iid = item.get("id")
                where = f"{fid}/{coll}/{iid}"
                if not isinstance(iid, str) or not ID_RE.match(iid):
                    errs.append(f"{where}: bad id")
                    continue
                if iid in seen_global:
                    errs.append(f"{where}: duplicate id (also {seen_global[iid]})")
                seen_global[iid] = where
                errs += [f"{where}: {m}" for m in _validate_item(coll, item)]
        for coll in ("rooms", "zones"):
            for item in f.get(coll, []) or []:
                if "activity" in item:
                    errs += [f"{fid}/{coll}/{item.get('id')}: activity: {m}" for m in _validate_activity(item["activity"], f)]
    return errs


def _number(v: Any, positive: bool = False) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and (v > 0 if positive else v >= 0)


def _validate_activity(act: Any, floor: dict) -> list[str]:
    """A room's or zone's `activity` block (see planlib/activity.py), checked against the floor's ids."""
    if not isinstance(act, dict):
        return ["must be a mapping"]
    e: list[str] = []
    rooms = {r.get("id") for r in floor.get("rooms", []) or []}
    zones = {z.get("id") for z in floor.get("zones", []) or [] if z.get("kind", "zone") == "zone"}
    openings = {o.get("id") for o in floor.get("openings", []) or []}
    for k in ("max_s", "stay_out_s"):
        if k in act and not _number(act[k], positive=k == "max_s"):
            e.append(f"{k} must be a number {'> 0' if k == 'max_s' else '>= 0'}")
    if "enabled" in act and not isinstance(act["enabled"], bool):
        e.append("enabled must be true or false")
    ex = act.get("exit_to")
    if ex is not None and not (isinstance(ex, list) and all(r in rooms for r in ex)):
        e.append(f"exit_to must be a list of room ids on this floor (got {ex!r})")
    rules = act.get("rules", [])
    if not isinstance(rules, list):
        return e + ["rules must be a list"]
    for i, r in enumerate(rules):
        w = f"rules[{i}]"
        if not isinstance(r, dict) or sum(1 for k in ("occupied", "enter_from", "approach") if r.get(k)) != 1:
            e.append(f"{w}: needs exactly one of occupied: true, enter_from: <room>, approach: <opening>")
            continue
        if r.get("enter_from") and r["enter_from"] not in rooms:
            e.append(f"{w}: enter_from {r['enter_from']!r} is not a room on this floor")
        if r.get("via") and r["via"] not in openings:
            e.append(f"{w}: via {r['via']!r} is not an opening on this floor")
        if r.get("approach") and r["approach"] not in openings:
            e.append(f"{w}: approach {r['approach']!r} is not an opening on this floor")
        li = r.get("lost_in")
        if li is not None and not (isinstance(li, list) and all(z in zones for z in li)):
            e.append(f"{w}: lost_in must be a list of zone ids on this floor (got {li!r})")
        for k in ("bounce_s", "confirm_s", "hold_s"):
            if k in r and not _number(r[k]):
                e.append(f"{w}: {k} must be a number >= 0")
    return e


def _validate_item(coll: str, it: dict) -> list[str]:
    e: list[str] = []
    if coll in ("rooms", "zones"):
        poly = it.get("polygon")
        if not (isinstance(poly, list) and len(poly) >= 3 and all(_num_pair(p) for p in poly)):
            e.append("polygon needs >= 3 [x, y] points")
        elif polygon_area(poly) <= 0.01:
            e.append("polygon has no area")
        if coll == "zones":
            if it.get("kind", "zone") not in ZONE_KINDS:
                e.append(f"kind must be one of {sorted(ZONE_KINDS)}")
            for k in ("hold_s", "min_dwell_s"):
                if k in it and (not isinstance(it[k], (int, float)) or it[k] < 0):
                    e.append(f"{k} must be a number >= 0")
            for k in ("active_when", "hold_when"):
                if k in it and not (isinstance(it[k], str) and "." in it[k]):
                    e.append(f"{k} must be an entity id")
            if "hold_max_s" in it and (not isinstance(it["hold_max_s"], (int, float)) or it["hold_max_s"] < 0):
                e.append("hold_max_s must be a number >= 0")
            if "sigma_ft" in it and not _number(it["sigma_ft"], positive=True):
                e.append("sigma_ft must be a number > 0")
            if it.get("type") is not None and it["type"] not in ZONE_TYPES:
                e.append(f"type must be one of {sorted(ZONE_TYPES)}")
    elif coll == "walls":
        if not (_num_pair(it.get("a")) and _num_pair(it.get("b"))):
            e.append("needs a and b points")
        if not isinstance(it.get("thickness"), (int, float)) or it["thickness"] <= 0:
            e.append("thickness must be > 0")
    elif coll == "openings":
        if it.get("kind") not in OPENING_KINDS:
            e.append(f"kind must be one of {sorted(OPENING_KINDS)}")
        if not (_num_pair(it.get("a")) and _num_pair(it.get("b"))):
            e.append("needs a and b points")
        for k in ("approach_ft", "approach_s"):
            if k in it and (not isinstance(it[k], (int, float)) or isinstance(it[k], bool) or it[k] <= 0):
                e.append(f"{k} must be a number > 0")
    elif coll in ("lights", "objects", "labels"):
        if not _num_pair(it.get("at")) and not it.get("path") and not (coll == "objects" and it.get("polygon")):
            e.append("needs at [x, y] (or path for strings of lights)")
        if coll == "objects" and it.get("type") not in OBJECT_TYPES:
            e.append(f"type must be one of {sorted(OBJECT_TYPES)}")
    elif coll == "devices":
        if it.get("kind") not in DEVICE_KINDS:
            e.append(f"kind must be one of {sorted(DEVICE_KINDS)}")
        if not _num_pair(it.get("at")):
            e.append("needs at [x, y]")
        if it.get("kind") == "vacuum" and "dock" in it and not _num_pair(it["dock"]):
            e.append("dock must be an [x, y] point")
        if "circuits" in it and not (isinstance(it["circuits"], list) and all(isinstance(c, str) for c in it["circuits"])):
            e.append("circuits must be a list of entity ids")
    elif coll == "sensors":
        if it.get("kind") not in SENSOR_KINDS:
            e.append(f"kind must be one of {sorted(SENSOR_KINDS)}")
        if not _num_pair(it.get("at")):
            e.append("needs at [x, y]")
        if it.get("kind") in ("ld2450", "ld2410", "mmwave", "camera"):
            for k in ("heading", "fov", "range"):
                if not isinstance(it.get(k), (int, float)):
                    e.append(f"{k} required for {it.get('kind')}")
    return e


class Plan:
    """Thin wrapper around the model dict with load/save and lookup helpers (the DSL lives in dsl.py)."""

    def __init__(self, doc: dict, path: Path | None = None):
        self.doc = doc
        self.path = path

    # ------------------------------------------------------------------ io
    @classmethod
    def load(cls, path: str | Path) -> "Plan":
        p = Path(path)
        doc = yaml.safe_load(p.read_text(encoding="utf-8"))
        plan = cls(doc, p)
        errs = validate(doc)
        if errs:
            raise PlanError("invalid plan:\n  " + "\n  ".join(errs))
        return plan

    @classmethod
    def new(cls, floor_id: str = "main", name: str = "Main floor", extent=(-3, -12.2, 49, 46.8)) -> "Plan":
        return cls({"version": SCHEMA_VERSION, "revision": 0, "units": "ft",
                    "frame": {"x": "east", "y": "south", "heading": "deg clockwise from plan-up (north)"},
                    "floors": [{"id": floor_id, "name": name, "extent": list(extent),
                                **{c: [] for c in COLLECTIONS}}]})

    def dumps(self) -> str:
        self.doc = _clean(self.doc)
        return yaml.dump(self.doc, Dumper=_Dumper, sort_keys=False, allow_unicode=True, width=140)

    def save(self, path: str | Path | None = None, bump: bool = True) -> Path:
        errs = validate(self.doc)
        if errs:
            raise PlanError("refusing to save an invalid plan:\n  " + "\n  ".join(errs))
        if bump:
            self.doc["revision"] = int(self.doc.get("revision", 0)) + 1
        p = Path(path) if path else self.path
        if p is None:
            raise PlanError("no path")
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(self.dumps(), encoding="utf-8")
        self.path = p
        return p

    # ------------------------------------------------------------------ lookup
    def floor(self, floor_id: str | None = None) -> dict:
        fl = self.doc["floors"]
        if floor_id is None:
            return fl[0]
        for f in fl:
            if f["id"] == floor_id:
                return f
        raise KeyError(floor_id)

    def find(self, item_id: str) -> tuple[dict, str, dict]:
        """(floor, collection, item) for an id anywhere in the plan."""
        for f in self.doc["floors"]:
            for coll in COLLECTIONS:
                for it in f.get(coll, []) or []:
                    if it.get("id") == item_id:
                        return f, coll, it
        raise KeyError(item_id)

    def items(self, coll: str, floor_id: str | None = None):
        floors = [self.floor(floor_id)] if floor_id else self.doc["floors"]
        for f in floors:
            yield from (f.get(coll) or [])

    def copy(self) -> "Plan":
        return Plan(copy.deepcopy(self.doc), self.path)


def _clean(v: Any) -> Any:
    """Plain python types only (numpy scalars -> float/int, tuples -> lists); drop None-valued keys."""
    if isinstance(v, dict):
        return {k: _clean(x) for k, x in v.items() if x is not None}
    if isinstance(v, (list, tuple)):
        return [_clean(x) for x in v]
    if isinstance(v, bool) or v is None or isinstance(v, str):
        return v
    if isinstance(v, int):
        return int(v)
    if hasattr(v, "item"):                       # numpy scalar
        return _clean(v.item())
    if isinstance(v, float):
        return round(float(v), 4)
    return v


class _Dumper(yaml.SafeDumper):
    """Compact YAML: short numeric lists ([x, y] points, extents) stay on one line."""


def _repr_list(dumper, data):
    nums = all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in data)
    pairs = all(isinstance(v, (list, tuple)) and len(v) == 2 and all(isinstance(c, (int, float)) for c in v) for v in data)
    flow = bool(data) and ((len(data) <= 4 and nums) or pairs)
    return dumper.represent_sequence("tag:yaml.org,2002:seq", data, flow_style=flow)


def _repr_float(dumper, v):
    s = f"{v:.4f}".rstrip("0").rstrip(".")
    if s in ("-0", ""):
        s = "0"
    if "." not in s:
        s += ".0"
    return dumper.represent_scalar("tag:yaml.org,2002:float", s)


_Dumper.add_representer(list, _repr_list)
_Dumper.add_representer(tuple, _repr_list)
_Dumper.add_representer(float, _repr_float)
