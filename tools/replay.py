"""Replay a raw-radar recording through the tracker, to tune tracking settings without walking around the house.

Record in the panel (Radar tools -> Record), copy /config/casita_plan/recordings/rec-*.jsonl here, then:

    python tools/replay.py rec-20261130-201500.jsonl --plan plan/plan.yaml
    python tools/replay.py rec.jsonl --plan plan/plan.yaml --set gate_ft=4.5 --set accel_noise=3
    python tools/replay.py rec.jsonl --plan plan/plan.yaml --csv tracks.csv

Prints every transition (new / room / zone / lost) and a summary: tracks created, time each room was occupied,
the longest-lived tracks, and how often tracks were dropped and re-created nearby (a sign the gate or coast is too tight).
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from planlib import Plan  # noqa: E402
from planlib.activity import Activity  # noqa: E402
from planlib.tracking import TrackerSettings, tracker_from_floor  # noqa: E402


def load(path: Path) -> tuple[dict, list[dict]]:
    header, frames = {}, []
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            rec = json.loads(line)
            if "header" in rec:
                header = rec["header"]
            else:
                frames.append(rec)
    frames.sort(key=lambda r: r["t"])
    return header, frames


def parse_set(values: list[str]) -> dict:
    out = {}
    fields = TrackerSettings.__dataclass_fields__
    for v in values:
        k, _, raw = v.partition("=")
        if k not in fields:
            raise SystemExit(f"unknown setting {k!r}; choose from {', '.join(fields)}")
        out[k] = raw if fields[k].type in ("str", str) else float(raw)
    return out


def replay(plan: Plan, frames: list[dict], overrides: dict, quiet: bool = False, csv_path: Path | None = None) -> dict:
    doc = plan.doc
    base = {k: v for k, v in (doc.get("tracking") or {}).items() if k in TrackerSettings.__dataclass_fields__}
    settings = TrackerSettings(**{**base, **overrides})
    trackers = {f.get("id", "main"): tracker_from_floor(f, settings) for f in doc["floors"]}
    activities = {f.get("id", "main"): Activity(f, trackers[f.get("id", "main")]) for f in doc["floors"]}
    active_s: dict[str, float] = defaultdict(float)
    activations: dict[str, int] = defaultdict(int)
    zone_flips = 0
    radar_floor = {rid: fid for fid, tr in trackers.items() for rid in tr.radars}
    occupied = defaultdict(float)
    created = 0
    lifetimes: dict[tuple[str, int], list[float]] = {}
    reborn = 0
    lost_at: list[tuple[float, float, float]] = []
    writer = None
    if csv_path:
        fh = csv_path.open("w", newline="", encoding="utf-8")
        writer = csv.writer(fh)
        writer.writerow(["t", "floor", "track", "x", "y", "room", "zones", "confirmed"])
    t0 = frames[0]["t"] if frames else 0.0
    prev_t = t0
    for fr in frames:
        now = fr["t"]
        dt = now - prev_t
        prev_t = now
        for fid, tr in trackers.items():
            raw = {rid: pts for rid, pts in fr["raw"].items() if radar_floor.get(rid) == fid}
            tr.update(now, raw)
            act_events = activities[fid].update(now)
            for sp in activities[fid].spaces.values():
                if sp.active:
                    active_s[sp.id] += dt
            for e in act_events:
                if e["type"] == "active":
                    activations[e["space"]] += 1
            for k, n in tr.occupancy(now).items():
                if n:
                    occupied[k] += dt
            for e in tr.events + act_events:
                if e["type"] in ("zone_enter", "zone_leave"):
                    zone_flips += 1
                if e["type"] == "new":
                    created += 1
                    t = next((x for x in tr.tracks if x.id == e["track"]), None)
                    if t and any(now - lt < 3.0 and math.hypot(t.x - lx, t.y - ly) < 4.0 for lt, lx, ly in lost_at):
                        reborn += 1
                elif e["type"] == "lost":
                    span = lifetimes.get((fid, e["track"]))
                    if span:
                        lost_at.append((now, span[2], span[3]))
                if not quiet:
                    print(f"{now - t0:8.2f}s  {fid:<8} {describe(e)}")
            for t in tr.tracks:
                if t.confirmed:
                    span = lifetimes.setdefault((fid, t.id), [now, now, t.x, t.y])
                    span[1], span[2], span[3] = now, t.x, t.y
                if writer:
                    writer.writerow([round(now - t0, 3), fid, t.id, round(t.x, 2), round(t.y, 2), t.room, "|".join(t.zones), t.confirmed])
    if writer:
        fh.close()
    longest = sorted(((v[1] - v[0], k) for k, v in lifetimes.items()), reverse=True)[:5]
    return {"duration_s": round(prev_t - t0, 1), "frames": len(frames), "tracks_confirmed": len(lifetimes), "tracks_created": created,
            "reborn_nearby": reborn, "zone_changes": zone_flips, "occupied_s": {k: round(v, 1) for k, v in sorted(occupied.items())},
            "active_s": {k: round(v, 1) for k, v in sorted(active_s.items())}, "activations": dict(activations),
            "longest_tracks_s": [(f"{k[0]}#{k[1]}", round(d, 1)) for d, k in longest], "settings": vars(settings)}


def describe(e: dict) -> str:
    if e["type"] in ("active", "inactive"):
        return f"SPACE {e['space']} {e['type'].upper()}: {e['reason']}"
    who = f"#{e['track']}" + (f" ({e['name']})" if e.get("name") else "")
    if e["type"] == "room":
        via = f" via {e['via']}" if e.get("via") else ""
        return f"{who} {e['from']} -> {e['to']}{via}"
    if e["type"] in ("zone_enter", "zone_leave"):
        return f"{who} {'entered' if e['type'] == 'zone_enter' else 'left'} zone {e['zone']}"
    if e["type"] == "new":
        return f"{who} appeared in {e.get('room')}"
    if e["type"] == "lost":
        zones = f" (zones {', '.join(e['zones'])})" if e.get("zones") else ""
        why = f" [{e['reason']}]" if e.get("reason") else ""
        return f"{who} lost in {e.get('room')}{zones}{why}"
    return json.dumps(e)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("recording", type=Path)
    ap.add_argument("--plan", type=Path, default=ROOT / "plan" / "plan.yaml", help="plan.yaml the recording was made with")
    ap.add_argument("--set", action="append", default=[], metavar="KEY=VALUE", help="override a tracking setting (repeatable)")
    ap.add_argument("--quiet", "-q", action="store_true", help="only print the summary")
    ap.add_argument("--csv", type=Path, help="write every track position to this CSV")
    args = ap.parse_args(argv)
    header, frames = load(args.recording)
    if not frames:
        print("no frames in the recording", file=sys.stderr)
        return 1
    plan = Plan.load(args.plan)
    if header.get("plan_revision") not in (None, plan.doc.get("revision")):
        print(f"note: recorded with plan revision {header['plan_revision']}, replaying with {plan.doc.get('revision')}", file=sys.stderr)
    summary = replay(plan, frames, parse_set(args.set), quiet=args.quiet, csv_path=args.csv)
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
