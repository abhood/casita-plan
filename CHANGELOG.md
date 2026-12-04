# Changelog

All notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Through-wall echoes

- A radar with a clear line to a person (say through the edge of a doorway) that reports them beside it, behind a
  wall, no longer counts as a second person: it only vouches for two people if it also reports someone at the real
  spot.
- A detection that only reaches a person the other radar just stopped seeing (sitting still on the toilet) through
  a wall is their echo too.
- A young track that was following an echo is removed at once (`lost` with `reason: echo`) instead of coasting and
  holding its room. `echo_young_s` (15 s) sets how young.

### Held people who get up

- A person held in a typed zone (bed, seat) is picked up again by a detection up to `held_reach_ft` (8 ft) away, not
  only within the per-update gate, so standing up from a wide bed continues the same track.
- If the radar misses someone getting up and a new person appears in that room and walks out within `held_exit_s`
  (2 min), the hold is released and the name moves to the walker, instead of a ghost staying in the bed for 30 min.
  The dropped hold fires `lost` with `reason: got_up`.

### Through-wall echoes

- A radar's view of a person through a wall (pulled into its own room as a second person) is dropped when another
  radar sees that person directly within `wall_ghost_ft` (default 4 ft) on the other side of a wall.

### Radar and tracking

- Radar nodes send one `esphome.casita_plan_frame` event per frame (all three targets); the engine prefers it over
  the per-target entities. New package substitutions `frame_events` and `targets_internal`.
- Hungarian assignment and a Kalman filter with range-dependent measurement noise (`filter: alpha_beta` keeps the old
  filter); inverse-variance fusion across radars.
- Every floor is tracked, one tracker per floor.
- Zones: `min_dwell_s` and `hold_s`. Ignore zones: `active_when` / `active_state`.
- Transitions (`new`, `room` with the `via` door, `zone_enter`, `zone_leave`, `lost`) are fired as
  `casita_plan_transition`.
- People naming from room-presence entities (`people:` in the plan).
- New entities: `event.plan_*_movement`, `sensor.plan_*_dwell`, `sensor.plan_<person>_room`; occupied sensors gain
  `floor` and `names`.
- Radar tools in the panel: discovery and placing, calibration wizard (pose solver), coverage analysis and auto
  coverage, detection heatmap, learned ignore zones, health, frame recording. `tools/replay.py` replays recordings.
- Services `get_plan`, `upsert`, `remove`, `validate` (for scripts and AI assistants); diagnostics download.

### Designer

- Onboarding for an empty plan; background image upload and scaling from a known length; per-floor backgrounds.
- Multiple floors (switch, add, rename, delete).
- Door / window tool snapping to walls, swing and hinge flips; auto room from walls; measure tool; corner snapping;
  live lengths and room areas.
- Shift-click multi-select with align, duplicate, delete; copy / paste / duplicate shortcuts; arrow-key nudging.
- Furniture layer and tool; metric display; settings panel with tracking settings and people names; tray of lights
  not yet on the plan.
- Card: `floor` and `background` options.
- Panel and card follow the Home Assistant language; Spanish and German translations of the main UI.

### Occupancy and identity

- Track handover: a person lost by the radar and picked up again nearby within 10 s keeps their track id, name and
  zone timers.
- Zone types (`seating`, `bed`, `workstation`, `bath`) keep a still person counted (10 min to 30 min), longer while the
  zone's `hold_when` entity is on (TV playing, sleep mode, PC on). Held people are drawn with a dashed ring.
- Robot vacuums: give the vacuum widget a `dock`, and the robot is tracked but never counted. Optional pet filter for
  rooms closed with sensored doors.
- Sticky names: a name is bound when the person's room presence is unambiguous and stays with the track as they move,
  even without the phone; dropped to `unknown` when named people cross or the phone moves elsewhere. The person sensor
  gains `tracking`, `zones`, `track` and `presence_rooms` attributes.
- `approach` events on room movement entities a moment before someone walks through a doorway.
- `casita_plan.get_status` service: who is where, held tracks, vacuums and pets, open doors, recent transitions.
- Ignore-zone suggestions from still tracks that never walked in; a one-click ignore zone under a ceiling fan.
- New tracking settings: `handover_s`, `handover_ft`, `dock_ft`, `pet_filter`, `pet_quiet_s`, `approach_ft`,
  `approach_s`, `approach_speed_ftps`, `ghost_min_s`, `ghost_spread_ft` (most also in Settings → Tracking).

### Design library

- Lights: track lights, LED panels, crystal flush mounts, skylights, LED rings, sputnik, cage, lantern, drum, linear
  and cluster pendants; a new Wall category (shaded and cylinder sconces, swing-arm lamp, picture light, backlit
  mirror); desk, tripod, torchiere and paired bedside lamps; bollards, post lanterns, landscape spots and step lights;
  neon flex and rope light.
- Fans: blade shapes (paddle, palm leaf, propeller, aerofoil), fandelier, industrial HVLS, pedestal and bath exhaust
  fans. Cameras: floodlight, PTZ dome, battery cube.
- Doors and windows: double, French, pocket, bifold, bypass, Dutch, gate, casement and bay window, each animated open
  and closed.
- Furniture: about 80 types in eight groups (sectional, dining set with chairs, grand piano, bunk bed, crib, wardrobe,
  freestanding tub, double vanity, treadmill, pool table, hot tub, pool, grill, patio set, trees, ...); a grouped
  drop-down in the editor.
- Device widgets: media player (with transport, volume and source controls), sensor reading with colour thresholds,
  safety alarm (smoke, CO, leak, glass, freeze, gas, siren), blinds / curtains with position and tilt controls; nine
  more appliance types.
- The dev harness's `?catalog` page shows the whole library; the smoke test covers it.

### Testing

- Integration tests against Home Assistant in CI, recording replay tests, and a Playwright smoke test of the panel,
  editor and card.

## [0.1.0] - first public release

- Home Assistant integration: plan storage with revision-checked saves and backups, websocket API, sidebar panel and
  `custom:casita-plan-card`.
- Live floor plan: walls, rooms, doors and windows (contact, cover and lock state), parametric fixture library for
  lights, fans and cameras, device widgets (thermostat, vacuum, energy, car, appliances).
- Editor: walls, rooms, zones, ignore zones, radars, presence sensors, lights, cameras, labels and device widgets;
  entity pickers, snapping, undo/redo, live re-projection of a selected radar's targets.
- Multi-radar people tracking (HLK-LD2450): transform, coverage clipping, ignore zones, cross-radar fusion, alpha-beta
  tracks, presence-sensor hold.
- Entities: `binary_sensor.plan_*_occupied`, `sensor.plan_*_people`, `sensor.plan_house_people`.
- `planlib` Python library with an ownership-aware authoring DSL; deploy, preview and sync tools.
- ESPHome package for the Seeed XIAO ESP32-C6 + LD2450 radar node.
- 3D-printable enclosure (shelf and wall versions, snap-in base, clicking wall bracket).
- Room-lighting automation blueprint.
- Fictional demo house, tests and CI.
