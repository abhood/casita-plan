"""Radar pose calibration: solve mount point, heading and mirror from matched points.

Each pair is (sensor-frame target in mm, where that target really is in plan feet). The "real" point is either a spot
the user stood on (clicked on the plan) or where an already-calibrated radar saw the same person (cross-calibration).

The plan model is  p = m + M(h) s'  with s' = (+-x, y) / 304.8 ft and M(h) = [[cos h, sin h], [sin h, -cos h]]
(columns: the sensor's right and forward vectors in the y-down plan frame). For a fixed mirror the least-squares
heading has a closed form, so we just try both mirror values.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Sequence

from .geometry import MM_PER_FT, sensor_to_plan

Pair = tuple[Sequence[float], Sequence[float]]       # ((x_mm, y_mm), (px_ft, py_ft))


@dataclass
class PoseFit:
    at: tuple[float, float]
    heading: float              # degrees clockwise from plan-up, 0..360
    mirror: bool
    rms_ft: float               # root-mean-square residual
    max_ft: float
    residuals: list[float]

    def as_dict(self) -> dict:
        return {"at": [round(self.at[0], 3), round(self.at[1], 3)], "heading": round(self.heading, 1), "mirror": self.mirror,
                "rms_ft": round(self.rms_ft, 3), "max_ft": round(self.max_ft, 3),
                "residuals": [round(r, 3) for r in self.residuals]}


def _M(h: float, a: Sequence[float]) -> tuple[float, float]:
    c, s = math.cos(h), math.sin(h)
    return (a[0] * c + a[1] * s, a[0] * s - a[1] * c)


def _fit(pairs: list[Pair], mirror: bool, mount: Sequence[float] | None) -> PoseFit:
    sp = [((-x if mirror else x) / MM_PER_FT, y / MM_PER_FT) for (x, y), _ in pairs]
    pp = [(float(p[0]), float(p[1])) for _, p in pairs]
    n = len(pairs)
    if mount is None:
        sc = (sum(a[0] for a in sp) / n, sum(a[1] for a in sp) / n)
        pc = (sum(b[0] for b in pp) / n, sum(b[1] for b in pp) / n)
    else:
        sc, pc = (0.0, 0.0), (float(mount[0]), float(mount[1]))
    sxx = sxy = 0.0
    for a, b in zip(sp, pp):
        a1, a2 = a[0] - sc[0], a[1] - sc[1]
        b1, b2 = b[0] - pc[0], b[1] - pc[1]
        sxx += b1 * a1 - b2 * a2
        sxy += b1 * a2 + b2 * a1
    h = math.atan2(sxy, sxx)
    if mount is None:
        r = _M(h, sc)
        at = (pc[0] - r[0], pc[1] - r[1])
    else:
        at = (float(mount[0]), float(mount[1]))
    heading = math.degrees(h) % 360.0
    res = []
    for (x, y), p in pairs:
        q = sensor_to_plan(at, heading, x, y, mirror)
        res.append(math.hypot(q[0] - p[0], q[1] - p[1]))
    rms = math.sqrt(sum(r * r for r in res) / n)
    return PoseFit(at, heading, mirror, rms, max(res), res)


def solve_pose(pairs: list[Pair], mirror: bool | None = None, mount: Sequence[float] | None = None) -> PoseFit:
    """Best pose for the pairs.

    mirror: force a value, or None to pick the better fit (needs 3+ points not in a line: with 2 points both fit exactly,
            so the current value should be passed in).
    mount:  keep this mount point and solve the heading only (1+ points).
    """
    need = 1 if mount is not None else 2
    if len(pairs) < need:
        raise ValueError(f"need at least {need} points")
    options = [mirror] if mirror is not None else [False, True]
    fits = [_fit(pairs, m, mount) for m in options]
    return min(fits, key=lambda f: f.rms_ft)
