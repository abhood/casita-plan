"""Radar coverage analysis for placement planning.

`coverage_map` samples every room on a grid and counts how many radars effectively cover each sample (inside the
radar's wedge, within range, and inside one of its coverage rooms). Rooms with samples at 0 have blind spots; samples
at 2+ are where fusion can work. `suggest_coverage` proposes coverage rooms for one radar from what its wedge reaches.
"""
from __future__ import annotations

import math

from .geometry import heading_vectors, point_in_polygon, polygon_area, segment_distance


def in_wedge(sensor: dict, x: float, y: float) -> bool:
    at = sensor["at"]
    dx, dy = x - at[0], y - at[1]
    d = math.hypot(dx, dy)
    if d > float(sensor.get("range", 19.7)) or d < 0.5:
        return False
    fwd, right = heading_vectors(float(sensor.get("heading", 0)))
    ang = math.degrees(math.atan2(dx * right[0] + dy * right[1], dx * fwd[0] + dy * fwd[1]))
    return abs(ang) <= float(sensor.get("fov", 120)) / 2


def _bbox(poly):
    xs = [p[0] for p in poly]
    ys = [p[1] for p in poly]
    return min(xs), min(ys), max(xs), max(ys)


def _room_samples(room: dict, step: float):
    x0, y0, x1, y1 = _bbox(room["polygon"])
    y = y0 + step / 2
    while y < y1:
        x = x0 + step / 2
        while x < x1:
            if point_in_polygon((x, y), room["polygon"]):
                yield x, y
            x += step
        y += step


def _exterior_blocks(sensor: dict, x: float, y: float, walls: list[dict]) -> bool:
    """True if the line of sight crosses an exterior wall (24 GHz passes drywall, not brick/siding + insulation)."""
    a = sensor["at"]
    for w in walls:
        if not w.get("exterior"):
            continue
        if _segments_cross(a, (x, y), w["a"], w["b"]) and segment_distance(a, w["a"], w["b"]) > 0.6:
            return True
    return False


def _segments_cross(p1, p2, q1, q2) -> bool:
    def orient(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    d1, d2 = orient(q1, q2, p1), orient(q1, q2, p2)
    d3, d4 = orient(p1, p2, q1), orient(p1, p2, q2)
    return (d1 * d2 < 0) and (d3 * d4 < 0)


def suggest_coverage(sensor: dict, floor: dict, min_fraction: float = 0.2, min_area_ft2: float = 12.0,
                     step: float = 0.5) -> list[str]:
    """Rooms that a meaningful share of the radar's wedge reaches (and an exterior wall doesn't block)."""
    walls = floor.get("walls", []) or []
    out = []
    for room in floor.get("rooms", []) or []:
        total = seen = 0
        for x, y in _room_samples(room, step):
            total += 1
            if in_wedge(sensor, x, y) and not _exterior_blocks(sensor, x, y, walls):
                seen += 1
        if total and seen and (seen / total >= min_fraction or seen * step * step >= min_area_ft2):
            out.append(room["id"])
    return out


def coverage_map(floor: dict, step: float = 1.0, include_proposed: bool = True) -> dict:
    """{step, cells: [[x, y, n_radars]], rooms: {room_id: {covered: fraction, overlap: fraction, radars: [...]}}}."""
    radars = [s for s in floor.get("sensors", []) or [] if s.get("kind") == "ld2450" and s.get("status") != "disabled"
              and (include_proposed or s.get("status") != "proposed")]
    cells, rooms = [], {}
    for room in floor.get("rooms", []) or []:
        n_total = n_cov = n_overlap = 0
        seen_by: set[str] = set()
        for x, y in _room_samples(room, step):
            n = 0
            for s in radars:
                cov = s.get("coverage") or []
                if cov and room["id"] not in cov:
                    continue
                if in_wedge(s, x, y):
                    n += 1
                    seen_by.add(s["id"])
            cells.append([round(x, 2), round(y, 2), n])
            n_total += 1
            n_cov += n > 0
            n_overlap += n > 1
        if n_total:
            rooms[room["id"]] = {"covered": round(n_cov / n_total, 3), "overlap": round(n_overlap / n_total, 3),
                                 "radars": sorted(seen_by), "area_ft2": round(polygon_area(room["polygon"]), 1)}
    return {"step": step, "cells": cells, "rooms": rooms}
