"""Which rooms / zones get occupancy entities."""
from __future__ import annotations

PRESENCE_KINDS = ("motion", "occupancy", "presence", "ld2410", "mmwave")


def occupancy_targets(doc: dict) -> list[dict]:
    """[{key, name, kind: room|zone, radar: bool}] for every zone and every room some sensor covers."""
    floor = (doc.get("floors") or [{}])[0]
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
    out = []
    for rid in sorted(radar_rooms | presence_rooms):
        if rid in rooms:
            out.append({"key": rid, "name": rooms[rid].get("name") or rid, "kind": "room", "radar": rid in radar_rooms})
    for z in floor.get("zones", []) or []:
        if z.get("kind", "zone") == "zone":
            out.append({"key": z["id"], "name": z.get("name") or z["id"], "kind": "zone", "radar": True})
    return out
