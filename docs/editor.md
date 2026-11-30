# The panel and the editor

**Casita Plan** in the sidebar opens the full-screen live plan. Every user can view it; administrators can edit.

## Viewing

- **Pan and zoom** with drag and wheel or pinch. **Fit** (toolbar) frames the whole floor.
- **Tap a light** to toggle it. **Long-press** (or right-click) any bound item to open Home Assistant's more-info
  dialog. Tap a fan's blades for its speed controls.
- **Tap a device widget** (thermostat, vacuum, energy, car, appliance) for its detail card.
- **People** are the moving dots, each with a short trail. The header shows how many people are tracked.
- **Layers** (toolbar) switch parts of the scene on and off. Your choice is remembered in the browser:

| Layer | Shows |
|---|---|
| Furniture | The background image, if the plan has one |
| Occupancy | Room fills; occupied rooms tint |
| Walls, Doors/windows, Lights, Labels | What they say. Doors and windows show open/closed, and locks show their state |
| Sensors | Radar, PIR and other sensor icons; PIR rooms pulse on motion |
| Radar coverage | Each radar's field-of-view wedge (off by default) |
| Cameras | Camera icons and their view cones |
| Zones | Zones and ignore zones |
| People | Live tracks |
| Raw radar points | Each radar's unfused targets (off by default; for calibration) |
| Devices | Device widgets |

## Editing

Press **Edit**. The toolbar gains the drawing tools, a snap setting (1″, 3″, 6″, 1′ or off), undo/redo, **Save** and
**Done**.

| Tool | How |
|---|---|
| Select / move | Click an item to select it; drag it, or drag its handles (wall ends, polygon corners, a sensor's heading handle). |
| Add LD2450 radar | Click the mount point, then aim it. See [radar-placement.md](radar-placement.md). |
| Add presence / PIR sensor | Click its position; pick the `binary_sensor` and the rooms it marks occupied. |
| Add light | Click its position; pick the `light` (or `switch`) and, for a ceiling fan, the `fan`. Choose a fixture look. |
| Add camera | Click its position; pick the `camera`, then set heading and field of view. |
| Draw zone | Click the corners, then double-click to finish. Each zone becomes entities. |
| Draw ignore zone | The same, for places where the radar sees ghosts (fans, curtains, vents). |
| Draw wall | Click the two ends. |
| Draw room | Click the corners, then double-click to finish. |
| Add label | Click to place free text. |
| Add device widget | Choose thermostat, vacuum, energy, car or appliance, then click to place it. |

The **inspector** on the right edits the selected item. Fields with an entity use Home Assistant's entity picker.

> **Doors and windows:** existing openings can be selected, moved and edited (kind, contact or cover entity, lock).
> There is no tool to add new ones yet, so add them in the plan file or from Python
> ([plan-format.md](plan-format.md#openings)). A `door` needs only `a` and `b`; `hinge` and `swing_to` add the swing.

### Fixture looks

Lights are drawn from a parametric fixture library. Choose a model, then its options (finish, glass, number of arms,
bulbs or blades, shade and so on):

- **Ceiling:** recessed can, square recessed, flush dome, drum, semi-flush bowl, spot, bare bulb
- **Pendants and chandeliers:** outline pendant, globe pendant, metal dome pendant, faceted pendant, chandelier
- **Vanity:** vanity bar. **Fans:** ceiling fan, with or without a light kit.
- **Lamps:** table lamp, sphere lamp, floor lamp, arc floor lamp
- **Outdoor:** wall lantern, up/down sconce, flood light
- **Strings and strips:** market string lights, fairy lights, LED strip. These follow a path instead of a point.
- **Cameras:** bullet, turret, dome, dual-lens PTZ, video doorbell, indoor pan-tilt

### Keyboard

| Keys | Action |
|---|---|
| Ctrl/⌘ + Z, Ctrl/⌘ + Shift + Z, Ctrl/⌘ + Y | Undo, redo |
| Ctrl/⌘ + S | Save |
| Delete / Backspace | Delete the selected item |
| Esc | Back to Select; cancel the shape being drawn |

### Saving

**Save** sends the whole plan, together with the revision you started from. If the plan changed in the meantime
(another browser, a script, or a hand edit of the file), the save is **refused** instead of overwriting the other
change. Press **Done** to reload, then redo your edit. Every save keeps a backup of the previous file in
`/config/casita_plan/backups/` (the last 20).

Items written by a Python build script carry a **Managed by `script:…`** badge. If you change one, the next run of that
script overwrites your change. Press **Detach** to make the GUI its owner; scripts then leave it alone.
