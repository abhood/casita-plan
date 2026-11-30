#!/usr/bin/env python3
"""Copy Casita Plan to a Home Assistant config folder (a Samba share, an SSH mount or a local path) and pull GUI edits back.

This is a developer convenience. Most people install through HACS and never need it.

    python tools/deploy.py component            # sync core, build the frontend, copy custom_components/casita_plan
    python tools/deploy.py plan                 # copy your plan -> <config>/casita_plan/plan.yaml (refuses if HA's is newer)
    python tools/deploy.py pull                 # copy HA's plan.yaml (with GUI edits) back over your local plan
    python tools/deploy.py background FILE      # copy a background image (SVG/PNG/JPG/WEBP) -> <config>/casita_plan/assets/
    python tools/deploy.py all                  # component + plan

Options / environment:
    --config PATH   or CASITA_HA_CONFIG   the HA config folder, e.g. \\\\homeassistant.local\\config or /mnt/ha-config
    --plan PATH     or CASITA_PLAN        your local plan file (default: plan/plan.yaml, which git ignores)

On Windows, open the share once in Explorer and save the Samba credentials first.
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from tools.sync_core import sync  # noqa: E402

COMP = ROOT / "custom_components" / "casita_plan"
IMAGE_TYPES = {".svg", ".png", ".jpg", ".jpeg", ".webp"}


def build_frontend() -> None:
    fe = ROOT / "frontend"
    npm = "npm.cmd" if os.name == "nt" else "npm"
    if not (fe / "node_modules").exists():
        subprocess.run([npm, "ci"], cwd=fe, check=True)
    subprocess.run([npm, "run", "build"], cwd=fe, check=True)


def rev(path: Path) -> int:
    try:
        return int(yaml.safe_load(path.read_text(encoding="utf-8")).get("revision", 0))
    except FileNotFoundError:
        return -1


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=["component", "plan", "pull", "background", "all"])
    ap.add_argument("file", nargs="?", help="image file for 'background'")
    ap.add_argument("--config", default=os.environ.get("CASITA_HA_CONFIG"), help="Home Assistant config folder")
    ap.add_argument("--plan", default=os.environ.get("CASITA_PLAN", str(ROOT / "plan" / "plan.yaml")), help="local plan file")
    ap.add_argument("--force", action="store_true", help="overwrite HA's plan even if it has a newer revision")
    a = ap.parse_args()
    if not a.config:
        sys.exit("Pass --config <HA config folder> or set CASITA_HA_CONFIG.")
    cfg = Path(a.config)
    if not cfg.exists():
        sys.exit(f"{cfg} is not reachable (on Windows, open it in Explorer once and save the credentials).")
    dest_dir = cfg / "casita_plan"
    local_plan = Path(a.plan)
    ha_plan = dest_dir / "plan.yaml"

    if a.what in ("component", "all"):
        sync()
        build_frontend()
        dst = cfg / "custom_components" / "casita_plan"
        shutil.copytree(COMP, dst, dirs_exist_ok=True, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
        print("copied integration ->", dst, "(restart HA the first time, or after Python changes)")
    if a.what in ("plan", "all"):
        if not local_plan.exists():
            sys.exit(f"{local_plan} does not exist (pass --plan, or run 'pull' to start from HA's copy)")
        dest_dir.mkdir(exist_ok=True)
        lr, hr = rev(local_plan), rev(ha_plan)
        if hr > lr and not a.force:
            sys.exit(f"HA's plan is revision {hr}, local is {lr}: GUI edits would be lost. Run 'pull' first (or --force).")
        shutil.copy2(local_plan, ha_plan)
        print(f"copied plan revision {lr} -> {ha_plan} (HA picks it up within 30 s)")
    if a.what == "background":
        src = Path(a.file or "")
        if not src.is_file() or src.suffix.lower() not in IMAGE_TYPES:
            sys.exit(f"background needs an image file ({', '.join(sorted(IMAGE_TYPES))})")
        (dest_dir / "assets").mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dest_dir / "assets" / src.name)
        print(f"copied {src.name} -> {dest_dir / 'assets'}; set `background: {{image: {src.name}, extent: [x0, y0, x1, y1]}}` "
              "in the plan")
    if a.what == "pull":
        if not ha_plan.exists():
            sys.exit("no plan on HA yet")
        local_plan.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ha_plan, local_plan)
        print(f"pulled revision {rev(local_plan)} -> {local_plan}")


if __name__ == "__main__":
    main()
