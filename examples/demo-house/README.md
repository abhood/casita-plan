# Demo house

A fictional 44 × 32 ft single-storey house, used by the tests, the dev harness and the README screenshots. It shows every
feature: rooms, walls, doors and windows, a range of fixture models, three LD2450 radars with coverage rooms, PIR and
occupancy sensors, a camera, zones, an ignore zone under a ceiling fan, and device widgets.

- `build.py`: builds the plan with [planlib](../../docs/python-authoring.md). Read it as an authoring example.
- `plan.yaml`: the output. Copy it to `/config/casita_plan/plan.yaml` to try Casita Plan before drawing your own house.

All entity ids are made up (`light.kitchen_pendants`, `sensor.radar_living_target_1_x`, …). Items whose entities don't
exist simply show as off.

```sh
python examples/demo-house/build.py     # rewrites plan.yaml and frontend/harness/plan.json
```
