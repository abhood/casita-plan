"""Which rooms / zones / people get entities (all floors)."""
from __future__ import annotations

import re

PRESENCE_KINDS = ("motion", "occupancy", "presence", "ld2410", "mmwave")


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", (text or "").lower()).strip("_") or "person"


def occupancy_targets(doc: dict) -> list[dict]:
    """[{key, name, kind: room|zone, radar: bool, floor}] for every zone and every room some sensor covers."""
    out = []
    for floor in doc.get("floors") or []:
        fid = floor.get("id", "main")
        rooms = {r["id"]: r for r in floor.get("rooms", []) or []}
        radar_rooms: set[str] = set()
        presence_rooms: set[str] = set()
        for s in floor.get("sensors", []) or []:
            if s.get("status") == "disabled":
                continue
            if s.get("kind") == "ld2450":
                radar_rooms.update(s.get("coverage") or [])
            elif s.get("kind") in PRESENCE_KINDS and s.get("entity"):
                presence_rooms.update(s.get("rooms") or [])
        for rid in sorted(radar_rooms | presence_rooms):
            if rid in rooms:
                out.append({"key": rid, "name": rooms[rid].get("name") or rid, "kind": "room", "radar": rid in radar_rooms,
                            "floor": fid})
        for z in floor.get("zones", []) or []:
            if z.get("kind", "zone") == "zone":
                out.append({"key": z["id"], "name": z.get("name") or z["id"], "kind": "zone", "radar": True, "floor": fid})
    return out


def activity_targets(doc: dict) -> list[dict]:
    """[{key, name, kind: room|zone, floor}] for every room and zone with an enabled `activity` block."""
    out = []
    for floor in doc.get("floors") or []:
        for coll, kind in (("rooms", "room"), ("zones", "zone")):
            for it in floor.get(coll, []) or []:
                act = it.get("activity")
                if isinstance(act, dict) and act.get("enabled") is not False and it.get("kind", "zone") == "zone":
                    out.append({"key": it["id"], "name": it.get("name") or it["id"], "kind": kind,
                                "floor": floor.get("id", "main")})
    return out


def people_targets(doc: dict) -> list[dict]:
    return [{"key": slug(p["name"]), "name": p["name"]} for p in doc.get("people") or [] if p.get("name") and p.get("entity")]


def entity_keys(doc: dict) -> tuple:
    """When this changes, the set of entities changed and the config entry reloads."""
    return (tuple(sorted((k["key"], k["name"], k["radar"]) for k in occupancy_targets(doc))),
            tuple(sorted((p["key"], p["name"]) for p in people_targets(doc))),
            tuple(sorted((a["key"], a["name"]) for a in activity_targets(doc))))
