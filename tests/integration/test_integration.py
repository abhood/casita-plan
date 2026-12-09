"""End-to-end: load the demo plan, feed radar frame events, check entities, events, services and websocket commands."""
from __future__ import annotations

import asyncio
import shutil
from pathlib import Path
from unittest.mock import patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import ServiceValidationError

from custom_components.casita_plan.const import DOMAIN, EVENT_TRANSITION, FRAME_EVENT

DEMO = Path(__file__).parents[2] / "examples" / "demo-house" / "plan.yaml"


@pytest.fixture
async def setup(hass: HomeAssistant):
    d = Path(hass.config.path("casita_plan"))
    d.mkdir(parents=True, exist_ok=True)
    shutil.copy(DEMO, d / "plan.yaml")
    entry = MockConfigEntry(domain=DOMAIN, title="Casita Plan", data={})
    entry.add_to_hass(hass)
    with patch("homeassistant.components.panel_custom.async_register_panel"):
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    yield entry
    await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()


async def _frames(hass: HomeAssistant, device: str, frame: str, n: int = 12) -> None:
    for _ in range(n):
        hass.bus.async_fire(FRAME_EVENT, {"device": device, "f": frame})
        await asyncio.sleep(0.12)
        await hass.async_block_till_done()


async def test_entities_created(hass: HomeAssistant, setup) -> None:
    assert hass.states.get("binary_sensor.plan_living_occupied").state == "off"
    assert hass.states.get("sensor.plan_living_people").state == "0"
    assert hass.states.get("sensor.plan_house_people").state == "0"
    assert hass.states.get("sensor.plan_couch_dwell") is not None
    assert hass.states.get("event.plan_living_movement") is not None


async def test_frame_events_drive_occupancy(hass: HomeAssistant, setup) -> None:
    fired = []
    hass.bus.async_listen(EVENT_TRANSITION, lambda e: fired.append(e.data))
    # 2 m straight out from the living-room radar (mounted in the south-east corner, facing north-west)
    await _frames(hass, "radar-living", "0,2000,0;0,0,0;0,0,0")
    assert hass.states.get("binary_sensor.plan_living_occupied").state == "on"
    assert hass.states.get("sensor.plan_living_people").state == "1"
    assert hass.states.get("sensor.plan_house_people").state == "1"
    eng = hass.data[DOMAIN]["engine"]
    assert eng.health["radar_living"].source == "frames"
    assert eng.last_payload["health"]["radar_living"]["rate"] > 0
    assert any(e["type"] == "new" and e["room"] == "living" for e in fired)
    assert hass.states.get("event.plan_living_movement").attributes.get("event_type") == "enter"


async def test_unknown_device_frames_ignored(hass: HomeAssistant, setup) -> None:
    await _frames(hass, "someone-elses-radar", "0,2000,0;0,0,0;0,0,0", n=4)
    assert hass.states.get("sensor.plan_house_people").state == "0"


async def test_services_edit_plan(hass: HomeAssistant, setup) -> None:
    res = await hass.services.async_call(DOMAIN, "get_plan", {}, blocking=True, return_response=True)
    rev = res["revision"]
    assert "schema" in res and res["plan"]["floors"]

    res = await hass.services.async_call(
        DOMAIN, "upsert",
        {"items": [{"collection": "labels", "item": {"id": "test_label", "text": "Hello", "at": [5, 5]}}],
         "base_revision": rev, "managed_by": "llm"},
        blocking=True, return_response=True)
    assert res["revision"] == rev + 1
    assert res["changes"] == ["added labels[test_label]"]
    store = hass.data[DOMAIN]["store"]
    assert any(lb["id"] == "test_label" and lb["managed_by"] == "llm" for lb in store.doc["floors"][0]["labels"])

    with pytest.raises(ServiceValidationError):     # stale revision
        await hass.services.async_call(DOMAIN, "remove", {"ids": ["test_label"], "base_revision": rev},
                                       blocking=True, return_response=True)
    res = await hass.services.async_call(DOMAIN, "remove", {"ids": ["test_label"]}, blocking=True, return_response=True)
    assert res["removed"] == ["labels[test_label]"]

    res = await hass.services.async_call(
        DOMAIN, "validate", {"items": [{"collection": "labels", "item": {"id": "BAD ID", "text": "x", "at": [1, 1]}}]},
        blocking=True, return_response=True)
    assert res["valid"] is False and res["errors"]


async def test_websocket_tools(hass: HomeAssistant, setup, hass_ws_client) -> None:
    ws = await hass_ws_client(hass)
    # calibration: radar at (10, 10) facing east; targets at 1 m and 2 m ahead, 1 m to the side
    ft = 1 / 304.8
    pairs = [[[0, 1000], [10 + 1000 * ft, 10]], [[1000, 2000], [10 + 2000 * ft, 10 + 1000 * ft]],
             [[-1000, 1500], [10 + 1500 * ft, 10 - 1000 * ft]]]
    await ws.send_json({"id": 1, "type": "casita_plan/calibrate/solve", "pairs": pairs})
    msg = await ws.receive_json()
    assert msg["success"], msg
    assert abs(msg["result"]["heading"] - 90) < 0.5
    assert abs(msg["result"]["at"][0] - 10) < 0.05 and abs(msg["result"]["at"][1] - 10) < 0.05

    await ws.send_json({"id": 2, "type": "casita_plan/coverage", "step": 1.0})
    msg = await ws.receive_json()
    assert msg["success"] and "living" in msg["result"]["rooms"]

    hass.states.async_set("sensor.ep_lite_target_1_x", "0", {"unit_of_measurement": "mm"})
    await ws.send_json({"id": 3, "type": "casita_plan/radars/discover"})
    msg = await ws.receive_json()
    assert msg["success"]
    assert any(r["prefix"] == "ep_lite" and r["in_plan"] is None for r in msg["result"]["radars"])

    await ws.send_json({"id": 4, "type": "casita_plan/learn/start", "duration": 60})
    assert (await ws.receive_json())["success"]
    await _frames(hass, "radar-living", "0,2000,0;0,0,0;0,0,0", n=8)
    await ws.send_json({"id": 5, "type": "casita_plan/learn/stop", "min_count": 3})
    msg = await ws.receive_json()
    assert msg["success"] and msg["result"]["suggestions"], msg

    await ws.send_json({"id": 6, "type": "casita_plan/heatmap"})
    msg = await ws.receive_json()
    assert msg["success"] and msg["result"]["total"] > 0


async def test_get_status_and_ghosts(hass: HomeAssistant, setup, hass_ws_client) -> None:
    await _frames(hass, "radar-living", "0,2000,0;0,0,0;0,0,0")
    res = await hass.services.async_call(DOMAIN, "get_status", {}, blocking=True, return_response=True)
    assert res["people_total"] == 1
    floor = next(iter(res["floors"].values()))
    assert floor["rooms"]["living"]["people"] == 1 and floor["tracks"][0]["room"] == "living"
    assert floor["zones"]["couch"]["type"] == "seating"
    assert any(e["type"] == "new" for e in res["recent"])
    assert res["people"]["Alex"]["state"] in ("unknown", "tracked", "away")
    assert "approach" in hass.states.get("event.plan_living_movement").attributes["event_types"]

    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "casita_plan/ghosts"})
    msg = await ws.receive_json()
    assert msg["success"] and msg["result"]["suggestions"] == []


async def test_vacuum_out_is_not_counted(hass: HomeAssistant, setup) -> None:
    hass.states.async_set("vacuum.robot", "cleaning")
    await hass.async_block_till_done()
    eng = hass.data[DOMAIN]["engine"]
    assert any(tr.vacuums_out for tr in eng.trackers.values())
    hass.states.async_set("vacuum.robot", "docked")
    await hass.async_block_till_done()
    assert not any(tr.vacuums_out for tr in eng.trackers.values())


async def test_people_home_reaches_the_tracker(hass: HomeAssistant, setup) -> None:
    eng = hass.data[DOMAIN]["engine"]
    await _frames(hass, "radar-living", "0,2000,0;0,0,0;0,0,0", n=2)
    assert all(tr.people_home is None for tr in eng.trackers.values())       # no person entities: no limit
    hass.states.async_set("person.a", "home")
    hass.states.async_set("person.b", "not_home")
    await _frames(hass, "radar-living", "0,2000,0;0,0,0;0,0,0", n=2)
    assert all(tr.people_home == 1 for tr in eng.trackers.values())


async def test_diagnostics(hass: HomeAssistant, setup) -> None:
    from custom_components.casita_plan.diagnostics import async_get_config_entry_diagnostics
    diag = await async_get_config_entry_diagnostics(hass, setup)
    assert diag["plan_summary"]["floors"][0]["rooms"] >= 5
    assert {r["id"] for r in diag["radars"]} >= {"radar_living"}


async def test_activity_sensor(hass: HomeAssistant) -> None:
    """A room with an `activity` block gets binary_sensor.plan_<room>_active and active / inactive transitions."""
    import yaml
    d = Path(hass.config.path("casita_plan"))
    d.mkdir(parents=True, exist_ok=True)
    doc = yaml.safe_load(DEMO.read_text(encoding="utf-8"))
    living = next(r for r in doc["floors"][0]["rooms"] if r["id"] == "living")
    living["activity"] = {"max_s": 30, "rules": [{"occupied": True, "hold_s": 0}]}
    (d / "plan.yaml").write_text(yaml.safe_dump(doc, sort_keys=False), encoding="utf-8")
    entry = MockConfigEntry(domain=DOMAIN, title="Casita Plan", data={})
    entry.add_to_hass(hass)
    with patch("homeassistant.components.panel_custom.async_register_panel"):
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    fired = []
    hass.bus.async_listen(EVENT_TRANSITION, lambda e: fired.append(e.data))
    assert hass.states.get("binary_sensor.plan_living_active").state == "off"
    await _frames(hass, "radar-living", "0,2000,0;0,0,0;0,0,0")
    st = hass.states.get("binary_sensor.plan_living_active")
    assert st.state == "on" and st.attributes["reason"] == "occupied"
    assert any(e["type"] == "active" and e["space"] == "living" for e in fired)
    assert hass.data[DOMAIN]["engine"].status()["floors"][doc["floors"][0]["id"]]["spaces"]["living"]["active"]
    await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
