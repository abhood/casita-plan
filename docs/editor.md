# The panel and the editor

**Casita Plan** in the sidebar opens the full-screen live plan. Every user can view it; administrators can edit.

## Viewing

- **Pan and zoom** with drag and wheel or pinch. **Fit** (toolbar) frames the whole floor.
- **Floors:** with more than one floor, a drop-down in the header switches between them.
- **Tap a light** to toggle it. **Long-press** (or right-click) any bound item to open Home Assistant's more-info
  dialog. Tap a fan's blades for its speed controls.
- **Tap a device widget** (thermostat, vacuum, energy, car, appliance) for its detail card.
- **People** are the moving dots, each with a short trail, and a name when one is known
  ([naming people](tracking.md#naming-people)). The header shows how many people are tracked.
- **Layers** (toolbar) switch parts of the scene on and off. Your choice is remembered in the browser:

| Layer | Shows |
|---|---|
| Background image | The plan's background image, if it has one |
| Furniture | Beds, sofas, tables, kitchen and bath fixtures (the `objects` collection) |
| Occupancy | Room fills; occupied rooms tint |
| Walls, Doors/windows, Lights, Labels | What they say. Doors and windows show open/closed, and locks show their state |
| Sensors | Radar, PIR and other sensor icons; PIR rooms pulse on motion |
| Radar coverage | Each radar's field-of-view wedge (off by default) |
| Cameras | Camera icons and their view cones |
| Zones | Zones and ignore zones |
| People | Live tracks |
| Raw radar points | Each radar's unfused targets (off by default; for calibration) |
| Detection heatmap | Where the radars have seen people in the last few hours |
| Coverage analysis | Each room's floor coloured by how many radars see it |
| Devices | Device widgets |

## Starting a new plan

An empty plan shows a short guide:

1. **Background (optional).** Upload a floor plan, sketch or listing image (PNG, JPG, WebP or SVG). Then, in Settings,
   press **Scale from a known length**, click both ends of a wall or door on the image, and type its real length
   (`12'6"`, `150in`, `3.8m`). The image is scaled about the first point. Its edges can also be typed in feet.
2. **Walls.** Draw them over the image. Ends snap to existing corners, so walls join up.
3. **Rooms.** Use **Auto room** and click inside each space: the area the walls close around the click becomes a room
   (inside faces, to within 3″). Open-plan spaces with no wall between them come out as one room; draw those by hand,
   or add a short wall where you want the split.
4. **Doors and windows**, then **radars**: Radar tools → Place (see [radar-placement.md](radar-placement.md)).
5. **Lights.** The bulb-with-a-question-mark button lists `light.*` entities that are not on the plan yet. Click one,
   then click where it is.

## Editing

Press **Edit**. The toolbar gains the drawing tools, a snap setting (1″, 3″, 6″, 1′ or off), undo/redo, **Save** and
**Done**.

| Tool | How |
|---|---|
| Select / move | Click an item to select it; drag it, or drag its handles (wall ends, polygon corners, a sensor's heading handle). Shift-click to select more. |
| Draw wall | Click the two ends. Ends snap to existing corners; the length shows while you draw. |
| Auto room | Click inside a space closed by walls. |
| Draw room | Click the corners, then double-click (or click the first corner) to finish. |
| Add door / window | Pick the kind (door, window, slider, barn door, garage door, opening), then click its two ends on a wall: they snap onto the wall's centre line. Doors swing 90°; use **Flip swing side** / **Flip hinge end** in the inspector. |
| Add LD2450 radar | Click the mount point, then aim it. See [radar-placement.md](radar-placement.md). |
| Add presence / PIR sensor | Click its position; pick the `binary_sensor` and the rooms it marks occupied. |
| Draw zone | Click the corners, then double-click to finish. Each zone becomes entities. |
| Draw ignore zone | The same, for places where the radar sees ghosts (fans, curtains, vents). |
| Add light | Click its position; pick the `light` (or `switch`) and, for a ceiling fan, the `fan`. Choose a fixture look. |
| Add camera | Click its position; pick the `camera`, then set heading and field of view. |
| Add furniture | Pick the type, then click its centre. Set width, depth and rotation in the inspector. |
| Add device widget | Choose thermostat, vacuum, energy, car or appliance, then click to place it. |
| Add label | Click to place free text. |
| Measure | Click two points (they snap to corners; hold Alt for free points). The distance stays until you click again. |

A selected wall or opening shows its length; a selected room or zone shows each side's length and its area, in feet
and inches or metres (Settings → Display). The side being drawn shows its length too.

The **inspector** on the right edits the selected item. Fields with an entity offer Home Assistant's entities. In metric
display, positions and lengths are shown and typed in metres; the file stays in feet.

### Several items at once

Shift-click adds items to the selection (or removes them). A bar appears with:

- **align** left, right, top, bottom, or centres (by each item's position, or the bounding box of walls, rooms and zones)
- **duplicate**, **delete**, **clear selection**

Dragging any selected item moves them all. Arrow keys nudge the selection by 1″ (Shift: 1′).

### Floors

The floor drop-down's **+ Add floor…** creates an empty floor with the same extent. Settings → Floor renames or deletes
the shown floor. Each floor can have its own background image. Entities from every floor live side by side; room and
zone ids are unique across the plan.

### Plan settings

The cog button opens:

| Section | What |
|---|---|
| Display | Feet and inches, or metres |
| Floor | Name; add or delete floors |
| Background image | Upload, scale from a known length, edges in feet, remove |
| People names | Name → room-presence entity ([naming people](tracking.md#naming-people)) |
| Tracking | The [tracking settings](tracking.md#tuning); empty fields use the defaults |

### Fixture looks

Lights are drawn from a parametric fixture library. Choose a model, then its options (finish, glass, number of arms,
bulbs or blades, shade and so on):

- **Ceiling:** recessed can, square recessed, flush dome, drum, semi-flush bowl, spot, bare bulb, track light (1-8 heads),
  LED panel / troffer, crystal flush mount, skylight / light tube
- **Pendants and chandeliers:** outline pendant, globe pendant, metal dome pendant, faceted pendant, chandelier, LED
  ring / halo (1-3 rings), sputnik, cage pendant, lantern pendant, drum pendant, linear / island pendants (1-8, or one
  LED bar), multi-pendant cluster
- **Wall** (rotate so the wall is to the north): sconce with shade, cylinder up/down sconce, swing-arm lamp, picture
  light, backlit mirror
- **Vanity:** vanity bar (1-6 lights)
- **Fans:** ceiling fan (3-8 blades; paddle, palm-leaf, propeller or aerofoil blades; with or without a light kit), fan
  with a drum shade (fandelier), large industrial (HVLS) fan, pedestal / desk fan, bath exhaust fan. The blades spin
  at the fan's speed.
- **Lamps:** table lamp, sphere lamp, floor lamp, arc floor lamp, desk / task lamp, tripod floor lamp, torchiere,
  bedside lamps (a pair on one entity)
- **Outdoor:** wall lantern, up/down sconce, flood light, bollard / path light, post lantern, landscape spotlight, step
  light
- **Strings and strips:** market string lights, fairy lights, LED strip, neon flex / cove light, rope light. These
  follow a path instead of a point.
- **Cameras:** bullet, turret, dome, dual-lens PTZ, video doorbell, indoor pan-tilt, floodlight camera, PTZ dome,
  battery / cube camera

![Every light, fan and camera in the library, on and off](images/library-lights.png)

### Doors, windows and furniture

The door / window tool places any opening kind: door, double door, French door, pocket door, bifold, bypass (closet)
doors, barn door, Dutch door, gate, window, casement window, bay window, slider, garage door, or a plain opening.
Swinging kinds get a hinge and a swing side (**Flip swing side** in the inspector). With a contact sensor they show
open and closed live: leaves swing, pocket doors slide into the wall, bifolds fold, bypass panels slide over each other.

![Every opening kind, closed (top) and open (bottom)](images/library-openings.png)

Furniture comes in groups (living, dining & kitchen, bedroom, bath & laundry, office & utility, fitness & play,
outdoor, structure), about 80 types in all; see [plan-format.md](plan-format.md#objects). Each has a sensible
default size; set width, depth, rotation and colour in the inspector.

![The furniture library](images/library-furniture.png)

To see the whole library at once, open the dev harness with `?catalog` ([development.md](development.md)).

### Zones for still people, vacuums and fans

- **Zone type.** Select a zone and set **Type** (seating, bed, workstation, bath) to keep a person who goes still
  there counted, and **... longer while this is on** to a TV, PC or sleep-mode entity. The inspector shows how long
  each type holds. See [tracking.md](tracking.md#still-people).
- **Vacuum dock.** Select the vacuum widget and set **Dock position** so the robot is not counted as a person.
- **Fan shortcut.** Select a ceiling fan and press **Ignore radar under this fan**: it adds an ignore zone under the
  blades that is only active while the fan runs.
- **Still-track suggestions.** Radar tools → Learn ignore zones → **Suggest from still tracks** proposes ignore zones
  over spots where a "person" appeared mid-room and has not moved for 15 minutes.

On the plan, a person held by a zone has a dashed ring; vacuums and pets are small grey discs labelled with what they
are, and are left out of the people count.

### Keyboard

| Keys | Action |
|---|---|
| Ctrl/⌘ + Z, Ctrl/⌘ + Shift + Z, Ctrl/⌘ + Y | Undo, redo |
| Ctrl/⌘ + S | Save |
| Ctrl/⌘ + C, Ctrl/⌘ + V, Ctrl/⌘ + D | Copy, paste (offset 1 ft, new ids), duplicate |
| Arrow keys (Shift + arrows) | Nudge the selection 1″ (1′) |
| Delete / Backspace | Delete the selection |
| Esc | Back to Select; cancel the shape being drawn; clear the multi-selection |
| Alt while dragging or placing | No snapping |
| Shift while aiming a sensor | Free angle (otherwise 5° steps) |

On a touch screen: drag to move, pinch to zoom, tap to select; double-tap a room or zone edge to add a corner.

### Saving

**Save** sends the whole plan, together with the revision you started from. If the plan changed in the meantime
(another browser, a script, a service call, or a hand edit of the file), the save is **refused** instead of overwriting
the other change. Press **Done** to reload, then redo your edit. Every save keeps a backup of the previous file in
`/config/casita_plan/backups/` (the last 20).

Items written by a Python build script (or a service call with `managed_by`) carry a **Managed by `…`** badge. If you
change one, the next run of that script overwrites your change. Press **Detach** to make the GUI its owner; scripts
then leave it alone.
