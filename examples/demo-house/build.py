#!/usr/bin/env python3
"""Build the fictional demo house used by the tests, the dev harness and the README screenshots.

It is also a worked example of authoring a plan from Python with planlib:

    python examples/demo-house/build.py          # writes examples/demo-house/plan.yaml and frontend/harness/plan.json

The house: 44 x 32 ft, one storey. Bedrooms down the west side, a hall, and an open dining / kitchen / living space
with two LD2450 radars. Coordinates are feet, x east, y SOUTH (down the screen), origin at the outside NW corner.
Entity ids are made up: swap in your own when you copy this.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT))

from planlib import Plan  # noqa: E402

EXT = 0.5      # exterior wall thickness (ft)
INT = 0.4      # interior wall thickness (ft)


def build() -> Plan:
    p = Plan.new(name="Demo house", extent=(-3, -3, 47, 36)).script("demo")
    p.doc["revision"] = 0

    # ---------------------------------------------------------------- rooms (inside faces of the walls)
    p.room("master_bedroom", [(0.5, 0.5), (13.8, 0.5), (13.8, 13.8), (0.5, 13.8)], "Master Bedroom", area="master_bedroom",
           label_at=(7, 10))
    p.room("bathroom", [(0.5, 14.2), (13.8, 14.2), (13.8, 21.8), (0.5, 21.8)], "Bathroom", area="bathroom", label_at=(7, 18))
    p.room("bedroom", [(0.5, 22.2), (13.8, 22.2), (13.8, 31.5), (0.5, 31.5)], "Bedroom", area="bedroom", label_at=(7, 27))
    p.room("hall", [(14.2, 0.5), (17.8, 0.5), (17.8, 22), (14.2, 22)], "Hall", area="hallway", label_at=(16, 18))
    p.room("dining", [(18.2, 0.5), (30, 0.5), (30, 14), (18.2, 14)], "Dining", area="dining_room", label_at=(24, 12))
    p.room("kitchen", [(30, 0.5), (43.5, 0.5), (43.5, 14), (30, 14)], "Kitchen", area="kitchen", label_at=(37, 12))
    p.room("living", [(14.2, 22), (18.2, 22), (18.2, 14), (43.5, 14), (43.5, 31.5), (14.2, 31.5)], "Living Room",
           area="living_room", label_at=(30, 29))

    # ---------------------------------------------------------------- walls (centre lines)
    p.wall("ext_n", (0, 0.25), (44, 0.25), EXT, exterior=True)
    p.wall("ext_e", (43.75, 0), (43.75, 32), EXT, exterior=True)
    p.wall("ext_s", (44, 31.75), (0, 31.75), EXT, exterior=True)
    p.wall("ext_w", (0.25, 32), (0.25, 0), EXT, exterior=True)
    p.wall("w_wing", (14, 0.5), (14, 31.5), INT)                 # bedrooms | hall + living
    p.wall("w_bed_bath", (0.5, 14), (14, 14), INT)
    p.wall("w_bath_bed", (0.5, 22), (14, 22), INT)
    p.wall("w_hall", (18, 0.5), (18, 22), INT)                    # hall | dining + living
    p.wall("w_pantry", (30, 0.5), (30, 5), INT)                   # a stub between dining and kitchen

    # ---------------------------------------------------------------- openings (a, b on the wall; doors: hinge + swing)
    p.opening("front_door", "door", (24, 31.75), (27, 31.75), entity="binary_sensor.front_door",
              lock="lock.front_door", hinge=[27, 31.5], swing_to=[27, 28.5])
    p.opening("back_slider", "slider", (21, 0.25), (27, 0.25), entity="binary_sensor.back_door")
    p.opening("master_door", "door", (14, 3), (14, 5.8), hinge=[14, 3], swing_to=[11.2, 3])
    p.opening("bath_door", "door", (14, 16), (14, 18.5), hinge=[14, 18.5], swing_to=[11.5, 18.5])
    p.opening("bedroom_door", "door", (14, 24), (14, 26.8), hinge=[14, 24], swing_to=[11.2, 24])
    p.opening("hall_living", "opening", (14.2, 22), (17.8, 22))
    p.opening("master_window", "window", (0.25, 4), (0.25, 8), entity="binary_sensor.master_window")
    p.opening("bedroom_window", "window", (0.25, 25), (0.25, 29), entity="binary_sensor.bedroom_window")
    p.opening("kitchen_window", "window", (34, 0.25), (38, 0.25), entity="binary_sensor.kitchen_window")
    p.opening("living_window_s", "window", (33, 31.75), (39, 31.75))
    p.opening("living_window_e", "window", (43.75, 20), (43.75, 26))

    # ---------------------------------------------------------------- lights (model = look from the fixture library)
    p.light("master_fan", (7, 7), "light.master_fan_light", style="fan", fan="fan.master_fan",
            model="fan", finish="brushed", blade_finish="oak", blades=5, light_kit="yes", glass="opal", size=4.25)
    p.light("master_lamp_l", (1.4, 3.2), "light.bedside_left", style="lamp", model="table_lamp", finish="brass")
    p.light("master_lamp_r", (1.4, 10.8), "light.bedside_right", style="lamp", model="table_lamp", finish="brass")
    p.light("bath_vanity", (5, 14.7), "light.bathroom_vanity", style="vanity", model="vanity", finish="black",
            glass="opal", bulbs=3)
    p.light("bath_shower", (11.5, 19.5), "light.bathroom_shower", style="recessed", model="recessed")
    p.light("bedroom_dome", (7, 27), "light.bedroom_light", style="flush", model="dome", finish="brushed", glass="opal")
    p.light("hall_1", (16, 5), "light.hall", style="recessed", model="recessed")
    p.light("hall_2", (16, 14), "light.hall", style="recessed", model="recessed")
    p.light("dining_chandelier", (24, 7.5), "light.dining_chandelier", style="chandelier", model="chandelier",
            finish="black", glass="clear", arms=6)
    for i, x in enumerate((34, 37, 40)):
        p.light(f"kitchen_pendant_{i + 1}", (x, 9), "light.kitchen_pendants", style="pendant", model="pendant_globe",
                finish="brass", glass="clear")
    p.light("kitchen_under_cabinet", entity="light.kitchen_under_cabinet", style="string", model="led_strip",
            path=[(31, 1.6), (42.6, 1.6)])
    p.light("living_fan", (29, 23), "light.living_fan_light", style="fan", fan="fan.living_fan",
            model="fan", finish="black", blade_finish="walnut", blades=3, light_kit="yes", glass="opal", size=4.25)
    p.light("living_floor_lamp", (19.2, 30.4), "light.reading_lamp", style="lamp", model="arc_lamp", finish="black", reach=3)
    p.light("porch", (28, 32.6), "light.porch", style="sconce", model="lantern", finish="black", glass="seeded")

    # ---------------------------------------------------------------- sensors
    # LD2450 radars: `device` is the ESPHome node name; its entities are sensor.<device with _>_target_<n>_x/_y/_speed.
    p.sensor("radar_living", "ld2450", (43.2, 31.2), heading=315, height=6, device="radar-living",
             coverage=["living"], status="active", mirror=False)
    p.sensor("radar_dining", "ld2450", (18.7, 0.9), heading=135, height=6, device="radar-dining",
             coverage=["dining", "kitchen", "living"], status="active", mirror=False)
    p.sensor("radar_master_bedroom", "ld2450", (13.4, 7), heading=270, height=6, device="radar-master-bedroom",
             coverage=["master_bedroom"], status="active", mirror=False)
    # Plain presence / PIR sensors light up whole rooms and keep still people's tracks alive.
    p.sensor("pir_bathroom", "motion", (13.2, 21.2), entity="binary_sensor.bathroom_motion", rooms=["bathroom"])
    p.sensor("pir_bedroom", "occupancy", (13.2, 31), entity="binary_sensor.bedroom_occupancy", rooms=["bedroom"])
    p.sensor("cam_front", "camera", (22.5, 32.2), heading=180, fov=95, range=30, entity="camera.front_door",
             model="doorbell")

    # ---------------------------------------------------------------- zones -> HA entities; ignore zones drop ghosts
    p.zone("couch", [(22, 24), (36, 24), (36, 27.5), (22, 27.5)], name="Couch")
    p.zone("dining_table", [(20.5, 4.5), (27.5, 4.5), (27.5, 10.5), (20.5, 10.5)], name="Dining Table")
    p.zone("living_fan_ignore", [(27, 21), (31, 21), (31, 25), (27, 25)], kind="ignore", name="Living fan")

    # ---------------------------------------------------------------- device widgets
    p.device("thermostat", "thermostat", (16, 9.5), entity="climate.thermostat", name="Thermostat", variant="simple", size=2)
    p.device("vacuum", "vacuum", (42, 12.5), entity="vacuum.robot", battery="sensor.robot_battery",
             error="binary_sensor.robot_problem")
    p.device("washer", "appliance", (2.5, 20), type="washer", name="Washer", running="binary_sensor.washer_running",
             progress="sensor.washer_progress", remaining="sensor.washer_remaining")

    p.label("label_porch", "Porch", (28, 34.4), size=0.9)
    return p


def main() -> None:
    p = build()
    out = p.save(HERE / "plan.yaml", bump=True)
    print("wrote", out.relative_to(ROOT))
    harness = ROOT / "frontend" / "harness" / "plan.json"
    harness.write_text(json.dumps(p.doc, indent=1), encoding="utf-8")
    print("wrote", harness.relative_to(ROOT))


if __name__ == "__main__":
    main()
