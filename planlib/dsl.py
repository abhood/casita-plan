"""Fluent authoring API for build scripts.

Every method is an *upsert keyed by id*: re-running a script updates its own objects and leaves everything else
(GUI-placed sensors, zones, nudged lights) alone.  Objects written by a script carry `managed_by: script:<name>`;
the GUI shows them locked and offers "Detach" before editing.

    from planlib import Plan
    p = Plan.load("plan/plan.yaml").script("sensors")
    p.sensor("radar_office", kind="ld2450", at=(45.3, 26), heading=270, height=6, device="radar_office", coverage=["office"])
    p.save()
"""
from __future__ import annotations

from typing import Any, Sequence

from .model import COLLECTIONS, Plan as _BasePlan


def _pt(p: Sequence[float]) -> list[float]:
    return [round(float(p[0]), 4), round(float(p[1]), 4)]


class Plan(_BasePlan):
    _script: str | None = None
    _floor_id: str | None = None

    # ----------------------------------------------------------------- context
    def script(self, name: str) -> "Plan":
        """Tag everything written from now on as managed by `script:<name>`."""
        self._script = name
        return self

    def on_floor(self, floor_id: str) -> "Plan":
        self._floor_id = floor_id
        return self

    def _upsert(self, coll: str, item: dict, force: bool = False) -> dict:
        assert coll in COLLECTIONS
        f = self.floor(self._floor_id)
        lst = f.setdefault(coll, [])
        if self._script:
            item["managed_by"] = f"script:{self._script}"
        for i, old in enumerate(lst):
            if old.get("id") == item["id"]:
                owner = old.get("managed_by")
                if owner and self._script and owner != f"script:{self._script}" and not force:
                    raise PermissionError(f"{item['id']} is managed by {owner}; pass force=True to take it over")
                if not owner and self._script and not force:
                    # GUI-owned (detached) object: a script never overwrites it
                    return old
                merged = {**old, **item}
                lst[i] = merged
                return merged
        lst.append(item)
        return item

    def remove(self, item_id: str) -> None:
        f, coll, it = self.find(item_id)
        f[coll].remove(it)

    def prune_script(self, keep_ids: set[str]) -> int:
        """Delete objects managed by the current script that it did not write this run."""
        tag, n = f"script:{self._script}", 0
        for f in self.doc["floors"]:
            for coll in COLLECTIONS:
                before = len(f.get(coll) or [])
                f[coll] = [it for it in (f.get(coll) or []) if it.get("managed_by") != tag or it["id"] in keep_ids]
                n += before - len(f[coll])
        return n

    # ----------------------------------------------------------------- builders
    def device(self, id: str, kind: str, at, **kw) -> dict:
        """A live widget: thermostat, vacuum, energy panel, car, appliance status, media player, sensor reading, safety alarm or blind."""
        return self._upsert("devices", {"id": id, "kind": kind, "at": _pt(at), **kw})

    def room(self, id: str, polygon, name: str | None = None, area: str | None = None, **kw) -> dict:
        return self._upsert("rooms", {"id": id, "name": name or id.replace("_", " ").title(), "area": area,
                                      "polygon": [_pt(p) for p in polygon], **kw})

    def wall(self, id: str, a, b, thickness: float, exterior: bool = False, **kw) -> dict:
        return self._upsert("walls", {"id": id, "a": _pt(a), "b": _pt(b), "thickness": thickness,
                                      **({"exterior": True} if exterior else {}), **kw})

    def opening(self, id: str, kind: str, a, b, entity: str | None = None, **kw) -> dict:
        return self._upsert("openings", {"id": id, "kind": kind, "a": _pt(a), "b": _pt(b), "entity": entity, **kw})

    def light(self, id: str, at=None, entity: str | None = None, style: str = "bulb", path=None, **kw) -> dict:
        it: dict[str, Any] = {"id": id, "style": style, "entity": entity}
        if at is not None:
            it["at"] = _pt(at)
        if path is not None:
            it["path"] = [_pt(p) for p in path]
        return self._upsert("lights", {**it, **kw})

    def object(self, id: str, type: str, at, rotate: float = 0.0, **kw) -> dict:
        return self._upsert("objects", {"id": id, "type": type, "at": _pt(at), "rotate": rotate, **kw})

    def sensor(self, id: str, kind: str, at, heading: float | None = None, fov: float | None = None,
               range: float | None = None, height: float | None = None, **kw) -> dict:
        defaults = {"ld2450": (120.0, 19.7), "ld2410": (120.0, 19.7), "mmwave": (120.0, 19.7), "camera": (90.0, 30.0)}
        d = defaults.get(kind)
        it: dict[str, Any] = {"id": id, "kind": kind, "at": _pt(at)}
        if heading is not None:
            it["heading"] = float(heading)
        if d or fov is not None:
            it["fov"] = float(fov if fov is not None else d[0])
        if d or range is not None:
            it["range"] = float(range if range is not None else d[1])
        if height is not None:
            it["height"] = float(height)
        return self._upsert("sensors", {**it, **kw})

    def zone(self, id: str, polygon, kind: str = "zone", name: str | None = None, **kw) -> dict:
        return self._upsert("zones", {"id": id, "kind": kind, "name": name or id.replace("_", " ").title(),
                                      "polygon": [_pt(p) for p in polygon], **kw})

    def label(self, id: str, text: str, at, size: float = 1.0, **kw) -> dict:
        return self._upsert("labels", {"id": id, "text": text, "at": _pt(at), "size": size, **kw})
