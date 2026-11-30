# Architecture

```
 Python build scripts (planlib) ─┐                       ┌─ GUI editor (sidebar panel, admins)
                                 │  file on disk          │  websocket save, revision-checked
                                 ▼                        ▼
                       /config/casita_plan/plan.yaml  ◄── the one plan model
                                 │
          custom_components/casita_plan  (Home Assistant integration)
            ├─ PlanStore        load, validate, save with revision check, keeps 20 backups, re-reads the file
            │                   every 30 s if it changed on disk
            ├─ PlanEngine       watches radar X/Y/speed entities + presence entities → Tracker
            │    └─ core/tracking.py   transform → gate → fuse → track   (same code as planlib.tracking)
            ├─ entities         binary_sensor.plan_*_occupied, sensor.plan_*_people, sensor.plan_house_people
            ├─ websocket API    casita_plan/plan/get · plan/save · plan/subscribe · tracks/subscribe · assets
            ├─ asset view       /api/casita_plan/asset/<name>  (background images; auth required, signed URLs)
            └─ frontend bundle  www/casita-plan.js → sidebar panel "Casita Plan" + custom:casita-plan-card

 ESPHome radar nodes (XIAO ESP32-C6 + HLK-LD2450) ── native API ──► sensor.<node>_target_<n>_x / _y / _speed
```

## The plan model

Everything lives in one YAML document, described in [plan-format.md](plan-format.md). It is plain data: lists of rooms,
walls, openings, lights, sensors, zones, labels and device widgets on a floor, each with a unique `id`. The editor, the
integration and the Python library all read and write the same file:

- **The GUI** saves through the websocket. Each save must name the revision it started from. If someone else saved in
  the meantime, the save is refused, so two editors never overwrite each other silently.
- **Python scripts** use `planlib`. Items a script writes carry `managed_by: script:<name>`. A script only updates its
  own items and never touches anything drawn in the GUI. In the editor, managed items show a **Detach** button that
  hands them over to the GUI. See [python-authoring.md](python-authoring.md).
- **Editing the file by hand** also works. The integration notices the change within 30 s and pushes the new plan to
  every open panel and card.

## Tracking

The integration subscribes to the target entities of every LD2450 sensor in the plan (status not `disabled`). At most
10 times a second it reads all targets, converts them from the radar's frame (mm, x = right, y = forward) into plan
feet using the radar's mount point, heading and mirror flag, and drops points outside the radar's coverage rooms or
inside ignore zones. It then merges detections of the same person seen by several radars, and updates smoothed tracks.
See [tracking.md](tracking.md).

Live tracks go only to websocket subscribers (the panel and cards). They are never written to the recorder. Room and
zone counts become entities.

## Frontend

One ES module, built from `frontend/src` with esbuild, holds:

- `casita-plan-view`: the shared SVG scene (pan/zoom, layers, live state, device widgets, fixture artwork).
- `casita-plan-panel`: the sidebar panel, with the editor (tools, inspector, undo/redo, save).
- `casita-plan-card`: the dashboard card (view only).

The integration serves the bundle and registers it with the frontend, so the card works on every dashboard without
adding a resource by hand.

## Why the integration carries a copy of planlib

HACS installs only `custom_components/casita_plan`. The geometry, model and tracking modules are therefore copied into
`custom_components/casita_plan/core/`. `planlib/` is the copy you edit. `tools/sync_core.py` refreshes the integration's
copy, and a test fails if the two differ.
