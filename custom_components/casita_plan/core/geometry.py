"""Geometry shared by the Python tools and (mirrored in TypeScript) by the HA card / integration.

Plan frame: feet, x = east, y = SOUTH (y grows toward the front of the house, same as SVG's y-down).
Headings: degrees clockwise from plan-up (north / back of the house). 0 = north, 90 = east, 180 = south, 270 = west.
"""
from __future__ import annotations

import math
from typing import Iterable, Sequence

MM_PER_FT = 304.8

Point = tuple[float, float]


def heading_vectors(heading_deg: float) -> tuple[Point, Point]:
    """(forward, right) unit vectors for a sensor facing `heading_deg`, in the y-down plan frame."""
    h = math.radians(heading_deg)
    fwd = (math.sin(h), -math.cos(h))
    right = (math.cos(h), math.sin(h))
    return fwd, right


def sensor_to_plan(mount: Sequence[float], heading_deg: float, x_mm: float, y_mm: float,
                   mirror: bool = False) -> Point:
    """LD2450-style target (x = lateral mm, + to the sensor's right; y = forward mm) -> plan feet."""
    fwd, right = heading_vectors(heading_deg)
    lat = (-x_mm if mirror else x_mm) / MM_PER_FT
    fw = y_mm / MM_PER_FT
    return (mount[0] + lat * right[0] + fw * fwd[0], mount[1] + lat * right[1] + fw * fwd[1])


def plan_to_sensor(mount: Sequence[float], heading_deg: float, px: float, py: float,
                   mirror: bool = False) -> Point:
    """Inverse of sensor_to_plan -> (x_mm, y_mm)."""
    fwd, right = heading_vectors(heading_deg)
    dx, dy = px - mount[0], py - mount[1]
    lat = (dx * right[0] + dy * right[1]) * MM_PER_FT
    fw = (dx * fwd[0] + dy * fwd[1]) * MM_PER_FT
    return (-lat if mirror else lat, fw)


def fov_polygon(mount: Sequence[float], heading_deg: float, fov_deg: float, range_ft: float,
                steps: int = 24) -> list[Point]:
    """Wedge outline (mount, arc points) for drawing a sensor's coverage."""
    pts = [(float(mount[0]), float(mount[1]))]
    for i in range(steps + 1):
        a = heading_deg - fov_deg / 2 + fov_deg * i / steps
        f, _ = heading_vectors(a)
        pts.append((mount[0] + f[0] * range_ft, mount[1] + f[1] * range_ft))
    return pts


def point_in_polygon(p: Sequence[float], poly: Iterable[Sequence[float]]) -> bool:
    """Even-odd ray cast."""
    x, y = p
    pts = list(poly)
    inside = False
    j = len(pts) - 1
    for i in range(len(pts)):
        xi, yi = pts[i]
        xj, yj = pts[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def polygon_area(poly: Iterable[Sequence[float]]) -> float:
    pts = list(poly)
    return abs(sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts)))) / 2


def polygon_centroid(poly: Iterable[Sequence[float]]) -> Point:
    pts = list(poly)
    a = cx = cy = 0.0
    for i in range(len(pts)):
        x0, y0 = pts[i - 1]
        x1, y1 = pts[i]
        c = x0 * y1 - x1 * y0
        a += c
        cx += (x0 + x1) * c
        cy += (y0 + y1) * c
    if abs(a) < 1e-12:
        return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
    return (cx / (3 * a), cy / (3 * a))


def segment_rect(a: Sequence[float], b: Sequence[float], thickness: float) -> list[Point]:
    """Corners of a wall segment drawn with butt caps (a rectangle of the given thickness around a-b)."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dy) or 1e-9
    nx, ny = -dy / L * thickness / 2, dx / L * thickness / 2
    return [(a[0] + nx, a[1] + ny), (b[0] + nx, b[1] + ny), (b[0] - nx, b[1] - ny), (a[0] - nx, a[1] - ny)]


def segment_intersection(a: Sequence[float], b: Sequence[float], c: Sequence[float], d: Sequence[float]
                         ) -> tuple[float, Point] | None:
    """Where segments a-b and c-d cross: (fraction along a-b, point), or None (parallel segments never cross)."""
    rx, ry = b[0] - a[0], b[1] - a[1]
    sx, sy = d[0] - c[0], d[1] - c[1]
    den = rx * sy - ry * sx
    if abs(den) < 1e-12:
        return None
    qx, qy = c[0] - a[0], c[1] - a[1]
    t = (qx * sy - qy * sx) / den
    u = (qx * ry - qy * rx) / den
    if not (0.0 <= t <= 1.0 and 0.0 <= u <= 1.0):
        return None
    return t, (a[0] + t * rx, a[1] + t * ry)


def segment_distance(p: Sequence[float], a: Sequence[float], b: Sequence[float]) -> float:
    """Distance from point p to segment a-b."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    L2 = dx * dx + dy * dy
    t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2))
    return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
