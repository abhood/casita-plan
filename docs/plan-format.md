# Plan file format

Home Assistant keeps the plan at `/config/casita_plan/plan.yaml`. It is plain YAML, validated on every load and save by
`validate()` in [`planlib/model.py`](../planlib/model.py). A complete example is
[`examples/demo-house/plan.yaml`](../examples/demo-house/plan.yaml).

## Coordinates

- **Units: feet.** Decimals are fine (`14.25` is 14′ 3″).
- **x grows east (right), y grows south (down the screen),** as in SVG. Pick any origin; the outside north-west corner
  of the house is a good one.
- **Headings are degrees clockwise from plan-up:** 0 = up/north, 90 = right/east, 180 = down/south, 270 = left/west.
- Points are `[x, y]`. Polygons are lists of points (at least 3, not closed: the last point joins the first).

## Top level

```yaml
version: 1              # schema version (must be 1)
revision: 12            # bumped on every save; used to refuse conflicting saves
units: ft
frame: {x: east, y: south, heading: deg clockwise from plan-up (north)}   # informational
floors:
  - id: main
    name: Main floor
    extent: [-3, -3, 47, 36]      # x0, y0, x1, y1: the area "fit" frames
    rooms: [...]
    walls: [...]
    openings: [...]
    lights: [...]
    sensors: [...]
    zones: [...]
    labels: [...]
    devices: [...]
    objects: [...]
background:                         # optional image under the first floor
  image: floorplan.svg              # a file in /config/casita_plan/ or /config/casita_plan/assets/
  extent: [-3, -3, 47, 36]          # where the image's corners land, in feet
display_units: ft                   # ft | m: what the editor shows and accepts (the file is always in feet)
people:                             # optional: names for tracks, see tracking.md#naming-people
  - name: Alex
    entity: sensor.alex_phone_area
household: [person.alex, person.sam] # optional: who lives here (default: every person entity), see
                                    # tracking.md#still-people; holds are short while more are on the plan
tracking: {}                        # optional tracker tuning, see tracking.md#tuning
```

Every floor is tracked and drawn; the panel and cards switch between them. A floor other than the first can carry its
own `background:` (same keys). Floor ids must be unique.

## Common rules

- Every item in every collection has an `id`: lowercase letters, digits, `_` and `-`, starting with a letter or
  digit. Ids are unique across the **whole plan**, because they become entity ids.
- `managed_by: script:<name>` marks an item a Python build script owns (see
  [python-authoring.md](python-authoring.md)). Leave it off for anything you maintain by hand or in the GUI.
- `name` is optional almost everywhere. It is shown in the UI and used for entity names.
- Unknown keys are kept and ignored, so you can add notes.

## rooms

```yaml
- id: living
  name: Living Room
  area: living_room              # optional: the HA area id (for reference)
  polygon: [[14.2, 22], [18.2, 22], [18.2, 14], [43.5, 14], [43.5, 31.5], [14.2, 31.5]]
  label_at: [30, 29]             # optional label position
```

Draw room polygons on the **inside** faces of the walls. Rooms are used for occupancy tint, for radar coverage
clipping, and for entities. Rooms next to each other may share edges.

### activity (rooms and zones)

A room or zone with an `activity` block gets `binary_sensor.plan_<id>_active`: on while someone is in the space by
these rules, including while no radar can see them there. That is the point for a hallway between two radar rooms:
people are only seen going in and coming out at its edges.

```yaml
- id: east_hall
  name: Hall
  polygon: [[35, 12.85], [38, 12.85], [38, 19.9], [35, 19.9]]
  activity:
    enabled: true                # optional (false: no entity)
    max_s: 90                    # a visit nobody saw end ends after this long (they went into a room with no radar)
    exit_to: [living, hall_bathroom]   # rooms where people are seen coming back out (default: the enter_from rooms)
    stay_out_s: 4                # ... a visit ends once the person seen coming out is still out there this long
    rules:
      - occupied: true           # active while the tracker counts someone in here (or a presence sensor is on)
        hold_s: 0                # ... and this long after
      - enter_from: hall_bathroom   # someone walks out of this room into here: the radar sees them cross ...
        via: hall_bath_door         # ... through this opening (optional) ...
        lost_in: [hall_bath_doorway]   # ... or loses them in one of these zones of that room (they walked out of view)
        bounce_s: 1.0               # ... and they are not back in that room this soon after
      - approach: east_hall_archway # someone heads through this opening into here (active before they arrive) ...
        confirm_s: 5                # ... and is lost from view or seen in here within this long (else: walked past)
```

Each rule needs exactly one of `occupied`, `enter_from` or `approach`. A person seen coming out means: a radar sees a
track leave the space into an `exit_to` room, or a new track appear in an `exit_to` room at an opening from the space
(or the walker reappear there). It must still be there, outside the space, `stay_out_s` later. That ends their visit,
or the oldest one when the space cannot tell who it was.

`lost_in` works best with a small zone just inside the door (see `sigma_ft` under [zones](#zones)): someone at the sink
or on the toilet whom the radar loses is not in it, so only a walk out of the door counts.

## walls

```yaml
- id: ext_n
  a: [0, 0.25]                   # centre-line ends
  b: [44, 0.25]
  thickness: 0.5                 # feet
  exterior: true                 # optional: drawn heavier
```

## openings

```yaml
- id: front_door
  kind: door                     # see the table below
  a: [24, 31.75]                 # the two ends of the opening, on the wall's centre line
  b: [27, 31.75]
  entity: binary_sensor.front_door   # optional: contact sensor (or cover.* for a garage door)
  lock: lock.front_door              # optional
  hinge: [27, 31.5]              # swinging kinds: hinge point...
  swing_to: [27, 28.5]           # ...and where the leaf ends when fully open (draws the swing arc)
  cut: true                      # optional: cut the opening out of the wall
  approach_ft: 3                 # optional: approach events only this close (default: tracking approach_ft)
  approach_s: 1.5                # optional: ...and this soon (default: tracking approach_s)
```

An opening with an `entity` shows open/closed live. A `lock` adds a lock badge.

| `kind` | Drawn as | Notes |
|---|---|---|
| `door` | one leaf and its swing arc | `hinge` + `swing_to` |
| `double_door`, `french_door` | two leaves meeting in the middle (French: glazed) | swing to the `swing_to` side |
| `dutch_door` | a door split across the middle | `hinge` + `swing_to` |
| `gate` | a dashed (picket) leaf | `hinge` + `swing_to` |
| `pocket_door` | a leaf that slides into the wall beyond end `a` | |
| `bifold` | panels that fold to the jamb (both jambs when wider than 3.5 ft) | folds to the `swing_to` side |
| `bypass` | two panels on two tracks (closet doors) | |
| `barn_door` | a panel on the face of the wall that slides past `b` | |
| `slider` | a fixed and a sliding glass panel | |
| `garage_door` | a panel; dashed when open | `entity` may be a `cover` |
| `window` | glazing between two frame lines | |
| `casement` | glazing; the sashes swing out when open | |
| `bay_window` | three glazed faces projecting to the `swing_to` side | |
| `opening` | a dashed line (a cased opening or archway) | |

Windows (`window`, `casement`, `bay_window`) are never reported as the doorway of a room change.

## lights

```yaml
- id: living_fan
  at: [29, 23]
  entity: light.living_fan_light     # light.* or switch.*
  fan: fan.living_fan                # optional: ceiling fan (the blades spin; tap them for speed)
  style: fan                         # legacy hint used when there is no `model`
  model: fan                         # look from the fixture library (see below)
  finish: black                      # orb | brushed | stainless | black | white | brass
  glass: opal                        # opal | clear | seeded | white
  size: 4.25                         # feet (diameter / width)
  rotate: 0                          # wall fixtures: 0 = mounted on a wall to the north
  blades: 3                          # model parameters...
  blade_finish: walnut
  light_kit: "yes"

- id: kitchen_under_cabinet          # strings and strips follow a path instead of a point
  path: [[31, 1.6], [42.6, 1.6]]
  entity: light.kitchen_under_cabinet
  model: led_strip
```

Several fixtures can share one entity; for example, three pendants on `light.kitchen_pendants`. They then glow
together.

**Models** (`model:`) and their parameters:

| Model | Parameters |
|---|---|
| `recessed`, `recessed_square`, `dome`, `semi_flush`, `spot`, `bulb` | |
| `pendant_simple`, `pendant_globe`, `pendant_dome`, `ramsele`, `sphere_lamp` | |
| `drum`, `table_lamp`, `floor_lamp` | `shade` (linen, cream, white, grey, black) |
| `chandelier` | `arms` (3–12), `shape` (globe, cone, bell, candle), `hoop` (`yes`/`no`) |
| `vanity` | `bulbs` (1–6), `shape` |
| `fan` | `blades` (3–8), `blade_finish` (walnut, oak, black, white, brushed), `light_kit` (`yes`/`no`) |
| `arc_lamp` | `shade`, `reach` (ft), `angle` (°), `base` (ft) |
| `lantern`, `wall_sconce`, `led_strip` | |
| `flood` | `heads` (1–3) |
| `string_market`, `string_fairy` | `spacing` (ft) |

The editor shows the same list with previews. Omitted parameters take their defaults.

## sensors

```yaml
# LD2450 radar
- id: radar_living
  kind: ld2450
  at: [43.2, 31.2]               # mount point
  heading: 315                   # facing direction
  fov: 120                       # degrees (required for ld2450 / ld2410 / mmwave / camera)
  range: 19.7                    # feet (required for the same kinds)
  height: 6                      # feet, informational
  mirror: false                  # flip left/right (radar mounted upside down)
  device: radar-living           # ESPHome node name -> sensor.radar_living_target_<n>_x / _y / _speed
  coverage: [living]             # drop detections outside these rooms
  status: active                 # proposed | active | disabled (disabled = ignored by the tracker)
  # entity_prefix: my_radar      # optional: use sensor.my_radar_target_<n>_x ... instead
  # entities:                    # optional: name every entity yourself
  #   target_1_x: sensor.something
  #   target_1_y: ...
  #   target_1_speed: ...

# Presence / PIR / occupancy sensor
- id: pir_bathroom
  kind: motion                   # motion | occupancy | presence | ld2410 | mmwave
  at: [13.2, 21.2]
  entity: binary_sensor.bathroom_motion
  rooms: [bathroom]              # these rooms are occupied while the entity is on
  hidden: false                  # optional: don't draw the icon

# Camera
- id: cam_front
  kind: camera
  at: [22.5, 32.2]
  heading: 180
  fov: 95
  range: 30
  entity: camera.front_door
  model: doorbell                # hardware name (free text); `look` picks the icon: cam_bullet, cam_turret,
                                 # cam_dome, cam_dual, cam_doorbell, cam_indoor
```

Other kinds, `contact` and `other`, are drawn but take no part in tracking.

## zones

```yaml
- id: couch
  kind: zone                     # zone -> entities; ignore -> radar detections inside are dropped
  name: Couch
  polygon: [[22, 24], [36, 24], [36, 27.5], [22, 27.5]]
  min_dwell_s: 5                 # optional: only count someone after they stay this long
  type: seating                  # optional: seating | bed | workstation | bath (keeps a still person counted)
  hold_when: media_player.living_tv   # optional: hold longer while this entity is on...
  hold_state: playing            # ...or in exactly this state
  hold_s: 600                    # optional: how long to keep a person the radar lost here (default: from type)
  hold_max_s: 2700               # optional: ...and while hold_when is on (default: from type)
  sigma_ft: 0.5                  # optional: how blurry a person is to this zone (default: tracking zone_sigma_ft)
  activity: {...}                # optional: see rooms -> activity

- id: living_fan_ignore
  kind: ignore
  polygon: [[27, 21], [31, 21], [31, 25], [27, 25]]
  active_when: fan.living_fan    # optional: only ignore while this entity is on...
  active_state: "on"             # ...or in exactly this state
```

Zones can overlap rooms and each other. Ignore zones apply to every radar on their floor.

**Soft zones.** A person is a blur, not a point: radar error is about a foot, as big as a small zone. A person is in
a zone once at least `zone_enter_p` (60 %) of their blur has been inside it (averaged over `zone_tau_s`, 0.3 s), and
leaves it when that falls below `zone_leave_p` (30 %). So someone standing on a zone's edge does not flicker in and
out, and someone a foot outside a 1.5 ft doorway strip is not in it. The blur is `sigma_ft` (default
`zone_sigma_ft`, 0.5 ft) combined with the tracker's own uncertainty. When the radar loses someone, the place they
were last seen decides. Set `zone_soft: false` under `tracking` to go back to the point test.

A zone's `type` says what people do there, so a person the radar loses (because they sat or lay still) stays counted:

| `type` | Held | Held while `hold_when` is on | Typical `hold_when` |
|---|---|---|---|
| `seating` | 10 min | 45 min | the TV (`media_player`), a reading lamp |
| `bed` | 10 min | 10 h | a sleep-mode helper, a bed occupancy sensor |
| `workstation` | 10 min | 1 h | the PC (a switch, or a `device_tracker` / ping sensor) |
| `bath` | 10 min | 40 min | the bathroom fan |

`hold_s` and `hold_max_s` override the type's numbers; a zone with only `hold_s` and no `type` works as before. The hold
only applies to a track that was *inside* the zone when the radar lost it: someone who gets up and walks away is still
seen walking away. Typed zones are never suggested as ghost ignore zones.

## labels

```yaml
- id: label_porch
  text: Porch
  at: [28, 34.4]
  size: 0.9                      # text height scale
```

## devices

Live widgets. All take `id`, `kind`, `at`, and optionally `name`, `size` (scale) and `rotate`. Tapping a widget opens
its detail card; `navigate: /dashboard-path` opens a dashboard instead.

| `kind` | Fields |
|---|---|
| `thermostat` | `entity` (climate), `variant`: `simple` · `full` · `minisplit` (a wall unit; wall to the north) · `hot_tub` |
| `thermostat` + `variant: hot_tub` | `entity` (climate), and optionally `heating`, `status` (text sensor), `soak` (input_datetime), `cancel` (script), `jets`, `lights` |
| `vacuum` | `entity` (vacuum), optionally `battery`, `error`; `at` places the widget. `dock: [x, y]`: while the vacuum is not `docked`, a radar track that appears within `dock_ft` of this point is the vacuum: it is followed (so it cannot steal a person's track) but never counted |
| `energy` | `power` (W), optionally `energy` (today), `cost`, `period` (rate period sensor), `circuits` (a list of power sensors; the busiest are listed), `max_power`, `top` |
| `car` | `lock`, `level` (fuel or battery %), optionally `range`, `charging`, `tracker` (shows *Away*), `footprint: [length, width]` |
| `appliance` | `type`: washer · dryer · dishwasher · range · oven · microwave · printer · fridge · water_heater · air_purifier · humidifier · dehumidifier · coffee · ev_charger · pool_pump · freezer · sump_pump · lawn_mower · generic. `running` (binary_sensor, a state sensor, or a power sensor with `min_power`), optionally `progress`, `remaining`, `error`, `warning`, `label` |
| `media` | `entity` (media_player): what is playing, with play/pause, tracks, volume and source in its card. `media_type`: auto · tv · speaker; `hide_off: true` hides it while off |
| `reading` | `entity` (any numeric sensor): its value in a coloured pill. `sensor_type`: auto (from the device class) · temperature · humidity · co2 · pm25 · voc · aqi · illuminance · pressure · noise · power · battery · generic. CO₂, PM2.5, VOC, AQI, humidity, noise and battery have built-in amber / red levels; override with `warn_above`, `alarm_above`, `warn_below`, `alarm_below`. Tap for more-info |
| `alarm` | `entity` (binary_sensor; on = alarm), `alarm_type`: smoke · co · leak · glass · freeze · gas · siren · generic. Red and flashing in alarm, dashed when unavailable; optional `battery` adds a badge under 20 %; `hide_ok: true` hides it while all is clear |
| `cover` | `entity` (cover): blinds, shades or curtains drawn `length` ft wide along x (rotate along the window), filled by how far they are closed. `cover_type`: blind · curtain. Its card has open / stop / close, position and tilt |

![Media player, readings, alarms and a curtain](images/library-widgets.png)

## objects

Furniture and fixtures, drawn on the *Furniture* layer:

```yaml
- id: living_sofa
  type: sofa
  at: [29, 26.2]                 # centre
  w: 9                           # width (along x before rotation), ft; default per type
  d: 3.2                         # depth, ft
  rotate: 180                    # degrees clockwise
  color: "#3b4552"               # optional fill
```

`type` (each has a default width × depth, so `w` and `d` are optional):

| Group | Types |
|---|---|
| Living | sofa · sectional · loveseat · chair · armchair · recliner · ottoman · coffee_table · side_table · tv · media_console · bookshelf · fireplace · piano · upright_piano · rug · round_rug · plant |
| Dining & kitchen | table · round_table · dining_set (draws its chairs) · bench · bar_stool · counter · island · cabinet · fridge · range · cooktop · wall_oven · dishwasher · sink (2 basins from 2.6 ft wide) · pantry |
| Bedroom | bed · bunk_bed · crib · nightstand · dresser · wardrobe · closet · vanity_table |
| Bath & laundry | toilet · tub · freestanding_tub · shower · vanity (2 basins from 4.5 ft wide) · washer · dryer · laundry_sink |
| Office & utility | desk · l_desk · office_chair · file_cabinet · workbench · shelving · water_heater · furnace · electrical_panel · trash |
| Fitness & play | treadmill · exercise_bike · pool_table · ping_pong · pet_bed |
| Outdoor | car · bike · hot_tub · pool · grill · patio_set · lounger · umbrella · fire_pit · tree · shrub · raised_bed · ac_unit |
| Structure | stairs · spiral_stairs · column · rect · circle |

Plus `polygon` (with `polygon:` instead of `at`/`w`/`d`) and `text` (with `text:` and `size`). The front of a piece
(a sofa's seat, a dresser's drawers) faces +y before rotation.

## tracking

Optional tuning for the tracker; see [tracking.md](tracking.md#tuning).

## Validation errors

A plan that fails validation is not loaded. The error names the item, e.g.
`main/sensors/radar_living: heading required for ld2450`. When a save from the editor fails validation, the plan on disk
is left as it was. When a hand-edited file fails, the integration keeps the last good plan and logs the error. If it is
invalid when Home Assistant starts, the integration does not set up until the file is fixed.
