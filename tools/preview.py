#!/usr/bin/env python3
"""Draw a plan model to a PNG (rooms, walls, openings, lights, sensor wedges, zones), optionally over a background image.
Handy to check a plan written by a script, or that a plan lines up with a scanned floor plan.

    python tools/preview.py examples/demo-house/plan.yaml                       # -> preview.png
    python tools/preview.py plan/plan.yaml -o check.png --background scan.png   # background stretched to the floor extent

Needs matplotlib (pip install -r requirements-dev.txt).
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import matplotlib  # noqa: E402

matplotlib.use("Agg")
import matplotlib.image as mpimg  # noqa: E402
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import Polygon as MPoly  # noqa: E402

from planlib import Plan, fov_polygon  # noqa: E402
from planlib.geometry import segment_rect  # noqa: E402


def main(plan_path, out="preview.png", bg=None):
    p = Plan.load(plan_path)
    f = p.floor()
    x0, y0, x1, y1 = f["extent"]
    fig = plt.figure(figsize=(12, 12 * (y1 - y0) / (x1 - x0)), dpi=110)
    ax = fig.add_axes([0, 0, 1, 1])
    if bg and Path(bg).exists():
        ax.imshow(mpimg.imread(bg), extent=(x0, x1, y1, y0), alpha=0.55)
    ax.set_xlim(x0, x1)
    ax.set_ylim(y1, y0)
    ax.set_aspect("equal")
    ax.axis("off")
    for rm in f["rooms"]:
        ax.add_patch(MPoly(rm["polygon"], closed=True, fc=(0.2, 0.6, 1, 0.12), ec="#3fa9ff", lw=1.0))
        lx, ly = rm.get("label_at") or rm["polygon"][0]
        ax.text(lx, ly, rm["id"], color="#9fd3ff", fontsize=6, ha="center")
    for w in f["walls"]:
        ax.add_patch(MPoly(segment_rect(w["a"], w["b"], w["thickness"]), closed=True, fc="none", ec="#ff4d4d", lw=0.8))
    for o in f["openings"]:
        (ax_, ay), (bx, by) = o["a"], o["b"]
        ax.plot([ax_, bx], [ay, by], color="#ffd23f", lw=2.2)
        if "hinge" in o:
            ax.plot([o["hinge"][0], o["swing_to"][0]], [o["hinge"][1], o["swing_to"][1]], color="#ffd23f", lw=0.8)
    for lt in f["lights"]:
        if "at" in lt:
            ax.plot(*lt["at"], "o", ms=4, color="#00ff88" if lt.get("entity") else "#ff00ff")
        else:
            xs, ys = zip(*lt["path"])
            ax.plot(xs, ys, color="#00ff88", lw=1)
    for z in f.get("zones") or []:
        ign = z.get("kind") == "ignore"
        ax.add_patch(MPoly(z["polygon"], closed=True, fc=(1, 0.2, 0.2, 0.15) if ign else (0.6, 0.3, 1, 0.15),
                           ec="#ff6b6b" if ign else "#b388ff", lw=0.8, ls="--"))
    for s in f["sensors"]:
        if s.get("hidden"):
            continue
        if "heading" in s and s["kind"] != "camera":
            ax.add_patch(MPoly(fov_polygon(s["at"], s["heading"], s["fov"], s["range"]), closed=True,
                               fc=(1, 0.5, 0, 0.12), ec="#ff8c1a", lw=1.0))
        ax.plot(*s["at"], "s" if s["kind"] == "ld2450" else "^", ms=6, color="#ff8c1a")
        ax.text(s["at"][0] + 0.3, s["at"][1] - 0.3, s["id"], color="#ffb366", fontsize=5)
    fig.savefig(out, facecolor="#141820")
    print("wrote", out)


if __name__ == "__main__":
    import argparse

    ap = argparse.ArgumentParser(description="Draw a plan model to a PNG.")
    ap.add_argument("plan", help="plan YAML file")
    ap.add_argument("-o", "--out", default="preview.png")
    ap.add_argument("--background", help="image drawn under the model, stretched to the floor extent")
    a = ap.parse_args()
    main(a.plan, a.out, a.background)
