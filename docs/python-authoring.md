# Python authoring: planlib and the tools

`planlib` reads, validates and writes plan files. Its fluent API makes it practical to generate a plan from
measurements, keep part of it in code (for example "all the lights"), or make bulk changes. The GUI and scripts can
share one plan safely.

```sh
pip install -r requirements-dev.txt      # pyyaml, pytest, matplotlib
```

Run scripts from the repository root, or put the repository on `PYTHONPATH`.

## A build script

```python
from planlib import Plan

p = Plan.load("plan/plan.yaml").script("lights")       # everything written below is tagged managed_by: script:lights

p.light("dining_chandelier", (24, 7.5), "light.dining_chandelier", model="chandelier", finish="black", arms=6)
for i, x in enumerate((34, 37, 40)):
    p.light(f"kitchen_pendant_{i + 1}", (x, 9), "light.kitchen_pendants", model="pendant_globe", finish="brass")

p.save()                                                 # validates, bumps revision, writes
```

[`examples/demo-house/build.py`](../examples/demo-house/build.py) builds a whole house this way.

### Builders

All of them are **upserts by id**: a new id is added, and an existing id is updated in place.

| Method | Writes |
|---|---|
| `room(id, polygon, name=None, area=None, **kw)` | `rooms` |
| `wall(id, a, b, thickness, exterior=False, **kw)` | `walls` |
| `opening(id, kind, a, b, entity=None, **kw)` | `openings` (pass `hinge=`, `swing_to=`, `lock=` as keywords) |
| `light(id, at=None, entity=None, style="bulb", path=None, **kw)` | `lights` (`model=`, `finish=` and model parameters as keywords) |
| `sensor(id, kind, at, heading=None, fov=None, range=None, height=None, **kw)` | `sensors` (radars, cameras and mmWave sensors get default `fov`/`range`) |
| `zone(id, polygon, kind="zone", name=None, **kw)` | `zones` |
| `label(id, text, at, size=1.0, **kw)` | `labels` |
| `device(id, kind, at, **kw)` | `devices` |
| `object(id, type, at, rotate=0.0, **kw)` | `objects` |

Other methods: `remove(id)`, `find(id) → (floor, collection, item)`, `items(collection)`, `floor(id=None)`,
`on_floor(id)`, `copy()`, and `prune_script(keep_ids)`, which deletes this script's items that it did not write in this
run. `Plan.new()` starts an empty plan.

### Ownership rules (no clobbering)

With `.script("name")` set:

- New items are tagged `managed_by: script:name`.
- An existing item tagged with **the same** script is updated.
- An existing item with **no** tag belongs to the GUI. It is left untouched, and the builder returns the GUI's version.
- An existing item tagged by **another** script raises `PermissionError`. Remove its tag (or the item) first if the
  takeover is intended.

In the editor, managed items show a **Detach** button. Detaching removes the tag, so the GUI owns the item from then on.

Without `.script(...)`, builders update anything. That suits one-off fix-ups.

### Validation

`Plan.load()` and `Plan.save()` both validate, and raise `PlanError` listing every problem. `validate(doc)` returns the
list without raising.

### Geometry helpers

```python
from planlib import sensor_to_plan, plan_to_sensor, fov_polygon, point_in_polygon, heading_vectors
sensor_to_plan(mount=(43.2, 31.2), heading_deg=315, x_mm=500, y_mm=2000)   # -> (x, y) in plan feet
```

## Working with the plan Home Assistant uses

The live plan is `/config/casita_plan/plan.yaml` on the Home Assistant host. The integration re-reads it within 30 s
when it changes on disk, and pushes it to every open panel and card. So you can:

- edit it in place (File editor or Studio Code Server add-on, Samba, SSH), or
- keep a copy in `plan/plan.yaml` in this repository (git ignores it) and use `tools/deploy.py`:

```sh
export CASITA_HA_CONFIG=/mnt/ha-config        # or \\homeassistant.local\config on Windows (Samba add-on)
python tools/deploy.py pull                   # HA's plan (with your GUI edits) -> plan/plan.yaml
python my_build_script.py                     # change plan/plan.yaml
python tools/deploy.py plan                   # -> HA; refused if HA's revision is newer (pull first, or --force)
python tools/deploy.py background floor.svg   # -> /config/casita_plan/assets/
```

## Previewing without Home Assistant

```sh
python tools/preview.py plan/plan.yaml -o preview.png [--background scan.png]
```

This draws rooms, walls, openings, lights (green = has an entity, magenta = none), sensor wedges and zones. With
`--background`, a scanned plan is stretched to the floor's `extent` underneath, so you can check that your coordinates
line up.

## Tracker experiments

The tracker runs without Home Assistant too. See [`tests/test_tracking.py`](../tests/test_tracking.py):

```python
from planlib import Plan, plan_to_sensor
from planlib.tracking import Tracker, radars_from_plan

floor = Plan.load("examples/demo-house/plan.yaml").floor()
tr = Tracker(floor["rooms"], floor["zones"], radars_from_plan(floor))
x, y = plan_to_sensor((43.2, 31.2), 315, 35, 28)       # where radar_living would see someone at (35, 28)
for k in range(3):
    tr.update(0.2 * (k + 1), {"radar_living": [{"x": x, "y": y}]})
print(tr.tracks, tr.occupancy())                         # one confirmed track; occupancy {"living": 1}
```
