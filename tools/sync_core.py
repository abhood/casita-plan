#!/usr/bin/env python3
"""Copy planlib's runtime modules into the integration (custom_components/casita_plan/core/).

HACS and manual installs only ship custom_components/casita_plan, so the integration carries its own copy of the
geometry, model and tracking code. planlib/ is the one to edit; run this afterwards (CI checks they match).

    python tools/sync_core.py
"""
from __future__ import annotations

import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CORE = ROOT / "custom_components" / "casita_plan" / "core"
CORE_FILES = ("geometry.py", "model.py", "tracking.py", "calibration.py", "learn.py", "coverage.py", "identity.py", "activity.py")


def sync() -> None:
    CORE.mkdir(exist_ok=True)
    (CORE / "__init__.py").write_text('"""Vendored copy of planlib (do not edit here: edit planlib/ and run tools/sync_core.py)."""\n',
                                      encoding="utf-8")
    for f in CORE_FILES:
        shutil.copyfile(ROOT / "planlib" / f, CORE / f)
    print("synced planlib ->", CORE.relative_to(ROOT))


if __name__ == "__main__":
    sync()
