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
    # min_dwell_s: only "occupied" after someone stays (not when they walk past).
    # type: seating keeps a person who sits so still the radar loses them (10 min; 45 min while the TV is on)
    p.zone("couch", [(22, 24), (36, 24), (36, 27.5), (22, 27.5)], name="Couch", min_dwell_s=5, type="seating",
           hold_when="media_player.living_tv")
    p.zone("dining_table", [(20.5, 4.5), (27.5, 4.5), (27.5, 10.5), (20.5, 10.5)], name="Dining Table", min_dwell_s=10)
    # a conditional ignore zone: the ceiling fan's blades only fool the radar while the fan is spinning
    p.zone("living_fan_ignore", [(27, 21), (31, 21), (31, 25), (27, 25)], kind="ignore", name="Living fan",
           active_when="fan.living_fan")

    # ---------------------------------------------------------------- furniture (the `objects` layer)
    p.object("master_bed", "bed", (6.5, 7), w=5, d=6.7, rotate=90)
    p.object("bedroom_bed", "bed", (5, 27), w=3.3, d=6.3, rotate=90)
    p.object("bedroom_desk", "desk", (11.5, 29.8), w=4, d=2)
    p.object("bath_tub", "tub", (8.2, 20.3), w=5, d=2.6)
    p.object("bath_toilet", "toilet", (10, 15.6), rotate=0)
    p.object("dining_table_obj", "table", (24, 7.5), w=6, d=3.5)
    p.object("kitchen_island", "island", (37, 8.5), w=7, d=3)
    p.object("kitchen_counter", "counter", (37, 1.6), w=12.5, d=2)
    p.object("kitchen_range", "range", (40.5, 1.7))
    p.object("kitchen_fridge", "fridge", (42.2, 11), w=2.6, d=3, rotate=90)
    p.object("living_rug", "rug", (29, 25.8), w=10, d=6.5)
    p.object("living_sofa", "sofa", (29, 26.2), w=9, d=3.2, rotate=180)
    p.object("living_tv", "tv", (29, 21.2), w=5, d=0.4)
    p.object("living_chair", "chair", (38.5, 23), rotate=270)
    p.object("living_plant", "plant", (42.3, 15.2))
    p.object("living_coffee_table", "coffee_table", (29, 23.6), w=4, d=2)
    p.object("master_nightstand_l", "nightstand", (1.4, 3.2), w=1.8, d=1.5, rotate=90)
    p.object("master_nightstand_r", "nightstand", (1.4, 10.8), w=1.8, d=1.5, rotate=90)
    p.object("bedroom_dresser", "dresser", (11.6, 22.9), w=4, d=1.6)

    # ---------------------------------------------------------------- people: names follow room-presence entities
    p.doc["people"] = [{"name": "Alex", "entity": "sensor.alex_phone_area"}]

    # ---------------------------------------------------------------- device widgets
    p.device("thermostat", "thermostat", (16, 9.5), entity="climate.thermostat", name="Thermostat", variant="simple", size=2)
    # dock: tracks that leave the dock while the vacuum is out are the vacuum, not a person
    p.device("vacuum", "vacuum", (42, 12.5), entity="vacuum.robot", battery="sensor.robot_battery",
             error="binary_sensor.robot_problem", dock=(42.5, 13.5))
    p.device("washer", "appliance", (2.5, 20), type="washer", name="Washer", running="binary_sensor.washer_running",
             progress="sensor.washer_progress", remaining="sensor.washer_remaining")
    p.device("living_tv_player", "media", (35.2, 21.2), entity="media_player.living_tv", name="TV", media_type="tv", size=1.5)
    p.device("living_temperature", "reading", (41, 29.4), entity="sensor.living_temperature", sensor_type="auto", size=1.6)
    p.device("bedroom_co2", "reading", (4, 30.4), entity="sensor.bedroom_co2", sensor_type="auto", size=1.6)
    p.device("hall_smoke", "alarm", (16, 18.8), entity="binary_sensor.hall_smoke", alarm_type="smoke", name="Smoke alarm",
             battery="sensor.hall_smoke_battery")
    p.device("bath_leak", "alarm", (11.7, 21.1), entity="binary_sensor.bath_leak", alarm_type="leak", name="Leak sensor")
    p.device("living_blinds", "cover", (36, 31.1), entity="cover.living_blinds", name="Living blinds", length=6, cover_type="blind")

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
