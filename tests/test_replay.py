"""tools/replay.py on a synthetic recording: someone walks from the living room into the dining room."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from planlib import Plan, plan_to_sensor  # noqa: E402
from planlib.tracking import radars_from_plan  # noqa: E402
from tools import replay  # noqa: E402

PLAN = ROOT / "examples" / "demo-house" / "plan.yaml"


def make_recording(path: Path) -> None:
    floor = Plan.load(PLAN).floor()
    radars = {r.id: r for r in radars_from_plan(floor)}
    lines = [json.dumps({"header": {"plan_revision": 1, "radars": sorted(radars), "format": "casita_plan.recording/1"}})]
    t = 1000.0
    # walk north from the living room (24, 26) into the dining room (24, 8)
    for i in range(60):
        px, py = 24.0, 26.0 - i * 0.3
        raw = {}
        for rid in ("radar_living", "radar_dining"):
            rc = radars[rid]
            x, y = plan_to_sensor(rc.at, rc.heading, px, py, rc.mirror)
            raw[rid] = [{"x": x, "y": y, "speed": 0, "n": 1}] if y > 0 and abs(x) < y * 1.7 else []
        lines.append(json.dumps({"t": round(t, 3), "raw": raw}))
        t += 0.2
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def test_replay_summary(tmp_path, capsys):
    rec = tmp_path / "rec.jsonl"
    make_recording(rec)
    header, frames = replay.load(rec)
    assert header["format"] == "casita_plan.recording/1" and len(frames) == 60
    summary = replay.replay(Plan.load(PLAN), frames, {}, quiet=False)
    out = capsys.readouterr().out
    assert "living -> dining" in out
    assert summary["tracks_confirmed"] == 1
    assert summary["occupied_s"].get("dining", 0) > 0 and summary["occupied_s"].get("living", 0) > 0


def test_replay_cli_with_override(tmp_path, capsys):
    rec = tmp_path / "rec.jsonl"
    make_recording(rec)
    assert replay.main([str(rec), "--plan", str(PLAN), "-q", "--set", "gate_ft=5", "--csv", str(tmp_path / "t.csv")]) == 0
    summary = json.loads(capsys.readouterr().out)
    assert summary["settings"]["gate_ft"] == 5.0
    assert (tmp_path / "t.csv").read_text().startswith("t,floor,track")
