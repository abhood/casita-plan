# Casita Plan

**A live floor plan for Home Assistant, with multi-radar people tracking.**

Casita Plan draws your house from a single plan file: walls, doors, windows, rooms, lights, fans, sensors, cameras and
device widgets. All of it reflects live Home Assistant state. Add a few cheap 24 GHz radars (HLK-LD2450 on a Seeed XIAO
ESP32-C6) and it also tracks people. Each person is a moving dot on the plan, and every room and zone you draw gets
real `occupied` and `people` entities you can use in automations.

![The panel showing the demo house](docs/images/panel.png)

- **Sidebar panel and Lovelace card.** Lights glow with their brightness and colour, fans spin, and doors, windows,
  locks and garage doors show their state. Rooms tint when occupied. Tap a light to toggle it, or long-press for
  more-info.
- **Editor inside Home Assistant.** Trace a floor plan image scaled from one known length, draw walls, click inside
  them to make rooms, put doors and windows on the walls, add furniture, zones and ignore zones. Place lights, radars,
  PIR sensors and cameras. Multiple floors, metric or imperial, snapping, measuring, multi-select, copy/paste,
  undo/redo and revision-checked saves.
- **Multi-radar tracking.** Each radar's targets are transformed into plan coordinates, clipped to the rooms the radar
  should see (24 GHz goes through drywall), filtered through ignore zones, fused across radars, matched to people with
  the Hungarian algorithm and smoothed by a Kalman filter. Presence sensors and zone holds keep still people on the
  plan, and a phone's room presence can name them.
- **Radar tools.** Find radars in Home Assistant and place them; a calibration wizard (stand in a few spots, click
  where you are); coverage analysis per room; a detection heatmap; learned and conditional ignore zones; radar health;
  frame recording with offline replay.
- **Entities for automations.** `binary_sensor.plan_<room>_occupied`, `sensor.plan_<room>_people`, the same for every
  zone you draw, zone dwell time, `sensor.plan_<person>_room`, `event.plan_<room>_movement` (enter / leave, through
  which door, and `approach` a moment before someone walks in), and `sensor.plan_house_people`. Services let scripts
  and AI assistants read and edit the plan and ask who is where.
- **Smarter occupancy.** Seating, bed, desk and bath zones keep people who sit or lie still; tracks are handed over
  across short dropouts; robot vacuums (and, behind closed doors, pets) are followed but not counted; names stick to
  people as they move.
- **Hardware you can build.** An ESPHome package for the radar node, and a printable, support-free enclosure with a
  snap-in base and a wall bracket that clicks round in 15° steps.
- **Scriptable.** The plan is plain YAML. `planlib`, a small Python library, can generate or update it without
  clobbering changes made in the GUI.

| Editor | Card cropped to one room |
|---|---|
| ![Editor with a radar selected](docs/images/editor.png) | ![Card](docs/images/card.png) |

![Radar tools: discovered radars, health, coverage, learn ignore zones and recording](docs/images/radar-tools.png)

*(Screenshots show the fictional demo house in [`examples/demo-house`](examples/demo-house), rendered in the dev
harness.)*

## Quick start

1. **Install the integration.** Install it with HACS (*HACS → ⋮ → Custom repositories →* this repo, type
   *Integration*), or copy `custom_components/casita_plan` into your `/config/custom_components/`. Restart Home
   Assistant.
2. **Add it.** Go to *Settings → Devices & services → Add integration → Casita Plan*. A **Casita Plan** entry appears
   in the sidebar.
3. **Draw your house.** Open the panel, press **Edit** and draw walls, rooms, lights and sensors. Or start from
   [`examples/demo-house/plan.yaml`](examples/demo-house/plan.yaml) by copying it to
   `/config/casita_plan/plan.yaml`.
4. **Optional: add radars.** Build a node ([hardware](docs/hardware.md)), flash it with
   [ESPHome](docs/esphome.md), and add it to the plan ([placement and calibration](docs/radar-placement.md)).
5. **Optional: put the card on a dashboard.**
   ```yaml
   type: custom:casita-plan-card
   region: living        # a room id, a list of room ids, or [x0, y0, x1, y1] in feet
   height: 420px
   ```

The full walkthrough is in [docs/installation.md](docs/installation.md).

## Documentation

| | |
|---|---|
| [Installation](docs/installation.md) | HACS or manual install, first plan, updating |
| [Architecture](docs/architecture.md) | How the pieces fit together |
| [Hardware](docs/hardware.md) | Parts list, wiring, power, and where to buy |
| [Enclosure](hardware/enclosure/README.md) | Printing, assembly and wall mounting |
| [ESPHome](docs/esphome.md) | Flashing a radar node, settings, recorder exclusions |
| [Radar placement and calibration](docs/radar-placement.md) | Where to mount radars, heading and mirror, ignore zones |
| [Panel and editor](docs/editor.md) | Using the sidebar panel and drawing your plan |
| [Dashboard card](docs/card.md) | `custom:casita-plan-card` options |
| [Entities and automations](docs/entities-and-automations.md) | Occupancy entities and the room-lighting blueprint |
| [Plan file format](docs/plan-format.md) | Every collection and field in `plan.yaml` |
| [How tracking works](docs/tracking.md) | The pipeline, and the `tracking:` tuning settings |
| [Python authoring](docs/python-authoring.md) | `planlib`, build scripts, deploy and preview tools |
| [Development](docs/development.md) | Building, testing, the dev harness, releasing |
| [Troubleshooting](docs/troubleshooting.md) | Common problems and fixes |

## Repository layout

```
custom_components/casita_plan/   Home Assistant integration (Python) + the built frontend bundle (www/casita-plan.js)
frontend/                        Panel, card and editor source (TypeScript + Lit, built with esbuild)
planlib/                         Plan model, validation, authoring DSL, geometry and tracker (pure Python)
esphome/                         ESPHome package for the XIAO ESP32-C6 + LD2450 node, and an example node file
hardware/enclosure/              OpenSCAD source, STLs and renders for the radar node enclosure
blueprints/                      Optional room-lighting automation blueprint that uses the occupancy entities
examples/demo-house/             A fictional house: build script and the plan it produces
tools/                           deploy, preview and sync helpers for developers
tests/                           pytest suite (model, DSL, tracker)
docs/                            Documentation
```

## Status

Version 0.1 runs every day in the author's house, with LD2450 radar nodes on Home Assistant 2026.11. Expect rough
edges.
Issues and pull requests are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).

Limits worth knowing: one floor; names need a room-presence source (Bermuda and a phone, watch or tag) and drop to
"unknown" when people cross paths; and the LD2450 loses people who sit very still (seating and bed zones, PIR and
presence sensors cover that; see [tracking](docs/tracking.md)).

## License

| What | License |
|---|---|
| Software: the integration, frontend, `planlib`, tools, tests, ESPHome configs and blueprint | [MIT](LICENSE) |
| Hardware: the enclosure design in `hardware/` (OpenSCAD source, STLs, renders) | [CERN-OHL-P-2.0](LICENSES/CERN-OHL-P-2.0.txt) |
| Documentation: `docs/` and the README files | [CC BY 4.0](LICENSES/CC-BY-4.0.txt) |

The built bundle includes [Lit](https://lit.dev) (BSD-3-Clause); see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
Product names (HLK-LD2450, Seeed XIAO, Home Assistant, ESPHome and others) are trademarks of their owners. This
project is not affiliated with any of them.
