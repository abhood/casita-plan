"""The integration ships a vendored copy of planlib's runtime modules (HACS installs only custom_components/).
This test fails when the two drift apart: edit planlib/, then run `python tools/sync_core.py`."""
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
CORE = ROOT / "custom_components" / "casita_plan" / "core"


@pytest.mark.parametrize("name", ["geometry.py", "model.py", "tracking.py", "calibration.py", "learn.py", "coverage.py", "identity.py",
                                  "activity.py"])
def test_core_matches_planlib(name):
    assert (CORE / name).read_bytes() == (ROOT / "planlib" / name).read_bytes(), f"run tools/sync_core.py ({name} differs)"
