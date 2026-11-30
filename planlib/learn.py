"""Detection heatmaps and learned ignore zones.

A Heatmap counts detections on a square grid (plan feet), optionally decaying so it reflects roughly the last day.
`suggest_ignore_zones` turns the hot cells of a heatmap recorded while the house was empty into ignore-zone rectangles.
"""
from __future__ import annotations

import math
from typing import Iterable


class Heatmap:
    def __init__(self, cell_ft: float = 0.5, half_life_s: float | None = None):
        self.cell = cell_ft
        self.half_life = half_life_s
        self.cells: dict[tuple[int, int], float] = {}
        self._t: float | None = None
        self.total = 0.0

    def _decay_to(self, now: float) -> None:
        if self.half_life and self._t is not None and now > self._t:
            f = 0.5 ** ((now - self._t) / self.half_life)
            if f < 0.999:
                self.cells = {k: v * f for k, v in self.cells.items() if v * f >= 0.01}
                self.total *= f
                self._t = now
        if self._t is None:
            self._t = now

    def add(self, x: float, y: float, now: float = 0.0, weight: float = 1.0) -> None:
        self._decay_to(now)
        k = (math.floor(x / self.cell), math.floor(y / self.cell))
        self.cells[k] = self.cells.get(k, 0.0) + weight
        self.total += weight

    def as_dict(self, now: float | None = None) -> dict:
        if now is not None:
            self._decay_to(now)
        return {"cell": self.cell, "cells": [[k[0], k[1], round(v, 2)] for k, v in self.cells.items() if v >= 0.05],
                "max": round(max(self.cells.values(), default=0.0), 2), "total": round(self.total, 1)}


def _components(hot: set[tuple[int, int]]) -> list[set[tuple[int, int]]]:
    seen: set[tuple[int, int]] = set()
    out = []
    for c in hot:
        if c in seen:
            continue
        comp, stack = set(), [c]
        seen.add(c)
        while stack:
            cx, cy = stack.pop()
            comp.add((cx, cy))
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    n = (cx + dx, cy + dy)
                    if n in hot and n not in seen:
                        seen.add(n)
                        stack.append(n)
        out.append(comp)
    return out


def suggest_ignore_zones(cells: dict[tuple[int, int], float] | Iterable, cell_ft: float, min_count: float = 3.0,
                         min_cells: int = 1, pad_ft: float = 0.5, max_zones: int = 12) -> list[dict]:
    """Rectangles (as ignore-zone dicts without ids) covering clusters of cells hit at least `min_count` times.

    cells: {(i, j): count} or an iterable of [i, j, count]."""
    if not isinstance(cells, dict):
        cells = {(int(c[0]), int(c[1])): float(c[2]) for c in cells}
    hot = {k for k, v in cells.items() if v >= min_count}
    zones = []
    for comp in _components(hot):
        if len(comp) < min_cells:
            continue
        xs = [c[0] for c in comp]
        ys = [c[1] for c in comp]
        x0, y0 = min(xs) * cell_ft - pad_ft, min(ys) * cell_ft - pad_ft
        x1, y1 = (max(xs) + 1) * cell_ft + pad_ft, (max(ys) + 1) * cell_ft + pad_ft
        hits = sum(cells[c] for c in comp)
        zones.append({"kind": "ignore", "hits": round(hits, 1),
                      "polygon": [[round(x0, 2), round(y0, 2)], [round(x1, 2), round(y0, 2)],
                                  [round(x1, 2), round(y1, 2)], [round(x0, 2), round(y1, 2)]]})
    zones.sort(key=lambda z: -z["hits"])
    return zones[:max_zones]
