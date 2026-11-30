# Installation

Requirements: Home Assistant **2026.11** or newer (the version it is tested on). The radar part also needs the
**ESPHome** integration (and, for building firmware, the ESPHome Device Builder add-on or the `esphome` CLI).

## 1. Install the integration

### HACS (recommended)

1. *HACS → ⋮ → Custom repositories*: add `https://github.com/abhood/casita-plan`, type **Integration**.
2. Find **Casita Plan** in HACS and download it.
3. Restart Home Assistant.

### Manual

1. Download the repository (or a release zip) and copy `custom_components/casita_plan` into
   `/config/custom_components/casita_plan`.
2. Restart Home Assistant.

The built frontend (`custom_components/casita_plan/www/casita-plan.js`) is committed, so there is nothing to build.

## 2. Add the integration

*Settings → Devices & services → Add integration → **Casita Plan***. It asks no questions. Then:

- `/config/casita_plan/plan.yaml` is created, holding an empty plan, if it does not exist.
- A **Casita Plan** item appears in the sidebar for every user. Only administrators can edit.
- `custom:casita-plan-card` becomes available on all dashboards. You don't need to add a resource.

Only one Casita Plan entry is allowed.

## 3. Make a plan

You have three options. You can mix them.

| Way | Best for |
|---|---|
| **Draw it in the editor.** Open the panel and press **Edit**; see [editor.md](editor.md). | Most people |
| **Start from the demo.** Copy [`examples/demo-house/plan.yaml`](../examples/demo-house/plan.yaml) to `/config/casita_plan/plan.yaml`, then edit it. | Seeing every feature working before you draw your own |
| **Generate it from Python.** Write a build script with `planlib`; see [python-authoring.md](python-authoring.md). | Big plans, measured drawings, repeatable changes |

The plan uses **feet**. x runs east (right) and y runs **south** (down the screen). Pick any origin; the outside
north-west corner of the house works well. Set the floor's `extent` to the area you want framed. See
[plan-format.md](plan-format.md).

> Tip: get a tape measure or the builder's drawings, and lay down the exterior walls first. Everything else snaps to
> them.

### Optional: a background image

To draw over a scanned floor plan or a rendered SVG, put the image in `/config/casita_plan/assets/`. Then add this to
the plan, with the extent giving the image's corners in plan feet:

```yaml
background:
  image: my-floorplan.svg
  extent: [-3, -3, 47, 36]   # x0, y0, x1, y1 in feet: where the image's corners land
```

The image is served only to logged-in users, through signed URLs.

## 4. Add radars (optional)

1. Build a node: [hardware.md](hardware.md) and [the enclosure](../hardware/enclosure/README.md).
2. Flash it: [esphome.md](esphome.md). Adopt it in Home Assistant, and **exclude its target entities from the
   recorder**.
3. Place it on the plan: [radar-placement.md](radar-placement.md).

Rooms without a radar can still show occupancy from ordinary PIR, mmWave or occupancy `binary_sensor`s. Add those as
*presence* sensors in the editor.

## 5. Use it

- Put the card on dashboards: [card.md](card.md).
- Build automations on the occupancy entities, or import the room-lighting blueprint:
  [entities-and-automations.md](entities-and-automations.md).

## Updating

Update through HACS (or copy the folder again) and restart Home Assistant. Your plan lives in `/config/casita_plan/`
and is never touched by an update. If the panel looks stale after an update, refresh the browser; the bundle URL
changes with every build.

## Uninstalling

Remove the integration entry, delete `custom_components/casita_plan`, and restart. Delete `/config/casita_plan/` too
if you don't want to keep your plan and its backups.
