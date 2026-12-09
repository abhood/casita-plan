# How tracking works

The tracker is pure Python ([`planlib/tracking.py`](../planlib/tracking.py), shipped in the integration as
`core/tracking.py`), so it is unit-tested without Home Assistant. The integration's engine
([`engine.py`](../custom_components/casita_plan/engine.py)) feeds it, with one tracker per floor.

## The pipeline

Whenever new radar data arrives, at most **10 times a second**, plus a housekeeping tick every 0.5 s:

1. **Read.** For each LD2450 sensor in the plan (status not `disabled`):
   - **Frame events** (preferred). Nodes built with the Casita ESPHome package fire `esphome.casita_plan_frame` with all
     three targets in one message (`"x1,y1,s1;x2,y2,s2;x3,y3,s3"`, mm and mm/s). Its `device` field is matched to the
     radar's `device` in the plan. A radar that sent a frame in the last 2.5 s is read from frames only.
   - **Entities** (fallback, and for other LD2450 devices such as the Everything Presence Lite):
     `sensor.<device>_target_<n>_x`, `_y`, `_speed`. Home Assistant may convert the radar's millimetres into your unit
     system (inches on US installs), so values are converted back to mm from each entity's `unit_of_measurement`.

   Targets at exactly (0, 0) mean "no target" and are skipped.
2. **Transform.** Radar frame → plan feet. x is lateral (+ to the radar's right, flipped if `mirror`) and y is forward:
   `plan = mount + lateral·right(heading) + forward·forward(heading)`.
3. **Gate.** Drop points:
   - closer than 150 mm, or further than `range` + 1 ft
   - outside `fov`/2 + 5° of the boresight
   - outside every `coverage` room. Each room is widened by `room_margin_ft`, because walls are thick and the radar is
     noisy.
   - inside an active **ignore zone** (see [Ghosts](#ghosts))
4. **Fuse.** Detections from *different* radars closer than `fuse_dist_ft` merge into one by inverse-variance weighting.
   A radar's error grows with distance (`meas_sigma_ft` + `meas_sigma_per_ft` × range), so the nearer radar counts more.
5. **Associate.** Each track predicts where its person is now. Detections are assigned to tracks by the **Hungarian
   algorithm**: the assignment with the smallest total distance, within a gate of `gate_ft` + `max_speed_ftps`·dt.
   Unlike nearest-first matching, two people walking past each other keep their own IDs. Unmatched detections start
   new tracks, unless a person was lost within `handover_s` and `handover_ft` of the spot: then the lost track is
   **handed over** and continues with its id, name and zone timers (see [Handover](#handover)). A track is
   **confirmed** after 2 hits; unconfirmed tracks die after 0.6 s without a hit.
6. **Filter.** A constant-velocity **Kalman filter** per axis smooths each track. It uses the detection's own error, so
   far-away radar points move a track less than close ones. `accel_noise` sets how quickly it follows changes of speed.
   (`filter: alpha_beta` selects the older fixed-gain filter.)
7. **Coast.** A confirmed track that stops getting hits slows down (its velocity halves each update). It lives for
   `coast_s` seconds, or longer when something says the person is still there:
   - a presence sensor in its room is on (up to `hold_s`)
   - it is inside a zone with a `type` (seating, bed, workstation, bath) or its own `hold_s`
8. **Rooms and zones.** Rooms are sticky: a track keeps its room until it is more than `room_hold_ft` past the
   boundary. This stops someone standing in a doorway from flickering between two rooms.
9. **Events.** Each update produces transitions:

   | type | when | fields |
   |---|---|---|
   | `new` | a track is confirmed | `track`, `room`, `name` |
   | `room` | a confirmed track changes room | `from`, `to`, `via` (the door or opening within `doorway_ft`), `name` |
   | `zone_enter` / `zone_leave` | a confirmed track enters or leaves a zone | `zone`, `name` |
   | `lost` | a confirmed track expires | `room`, `zones`, `name` |
   | `approach` | a person walking toward a doorway will reach it within `approach_s` | `room`, `to`, `via`, `eta` (s), `dist` (ft), `name` |

   Vacuums and pets (see [Not people](#not-people)) produce no events.

   They are fired on the Home Assistant bus as `casita_plan_transition` and drive the
   [movement event entities](entities-and-automations.md).
10. **Publish.** Tracks, raw points and radar health go to the panel and cards over the websocket. Room and zone counts
    update the entities.

## Still people

The LD2450 reports motion. Someone reading on the couch can drop out within seconds to minutes. Three things keep them
on the plan:

- **Presence sensors** in the room (PIR, LD2410, other mmWave, occupancy): while one is on, a confirmed track in that
  room is held for up to `hold_s` (45 s by default) after its last detection. The room's `occupied` entity also stays
  on.
- **Typed zones.** Draw a zone over the couch, bed, desk or tub and set its `type` (seating, bed, workstation, bath).
  A person the radar loses inside it stays counted for the type's hold (10 min on seating, 10 min in bed), and much
  longer while the zone's `hold_when` entity is on: the TV is playing, sleep mode is on, the PC is on. Only someone
  who settled in the zone is held, at least `settle_s` (6 s) in it before the radar lost them, so walking past the
  couch leaves nothing behind. The dot is drawn with a dashed ring while it is held. When they get up, the radar
  usually sees them move next to the zone and the same track continues (up to `held_reach_ft`, 8 ft away). See
  [plan-format.md](plan-format.md#zones) for the numbers.
- **Zone holds.** Any zone can also set its own `hold_s` (and `hold_max_s` with `hold_when`).
- **The LD2450's own presence timeout** (`number.<node>_presence_timeout`) affects its *Presence* binary sensor, not the
  X/Y targets. You can also use that binary sensor as the room's presence sensor in the plan.

**Letting go of a hold.** Often the radar loses someone as they get up and first sees them again further away, as a
new person, so the hold would leave a ghost behind in the bed or chair. The hold is released (the `lost` event says
`reason: got_up`) when a person who appeared in that room after the held one:

- walks out of the room within `held_exit_s` (120 s) of appearing, even when the hold only starts up to
  `exit_memory_s` (30 s) after they left;
- or walks at least `getup_walk_ft` (4 ft) inside the room, having appeared mid-room (not at a doorway, where a
  second person would come in) near the held one. A reflection that blinks on for a second does not move that far.

**People home.** The household is every `person` entity, or the plan's `household:` list of them. While more people
are on the plan than are home, the unseen ones (held in a zone or by a presence sensor) are let go after
`surplus_hold_s` (20 s), only as many as the excess and the ones nearest where someone new just appeared first. While
the count matches (or nobody's home status is known) holds work as above, and a new person in the room does not
release anyone: if one of two people gets out of bed, the other stays counted. A guest makes the count exceed the
household, so holds are short while they visit; the people the radar can see are always counted.

A zone's `min_dwell_s` does the opposite: the zone only counts someone after they have stayed that long, so walking
past the couch doesn't turn on the reading lamp.

## Handover

The LD2450 drops people now and then: someone stands still for a few seconds, walks behind a pillar, or two people
pass close together. Without help their track ends and a new one starts a moment later. With handover, a new detection
within `handover_ft` (4 ft) of where a person was lost, within `handover_s` (10 s), continues that person: same track
id, same name, same zone timers, and a vacuum stays a vacuum. The `new` event that follows has `resumed: true`.

## Naming people

The radar can't tell who someone is, but a phone (or watch, or tag) can tell which room they are in. List people at the
top of the plan (or in the panel: Settings → People names):

```yaml
people:
  - name: Alex
    entity: sensor.alex_phone_area     # Bermuda, ESPresense, or any sensor whose state is a room / area
```

The entity's state is matched to plan rooms by Home Assistant area id or name, or by room id or name. `not_home` or
`away` means the person is out.

Names are **sticky**. A name is put on a track only when that is unambiguous: the person's room has exactly one
confirmed track without a name, and no other unnamed person is in that room too. From then on the name stays with the
track as it moves, through handovers, even if the phone is left on the kitchen table. The name is dropped, and the
person shows as `unknown` until it is unambiguous again, when:

- two named people pass within 1.8 ft of each other (the radar may have swapped them), or
- the person's room presence points at a room their track is not in or next to, for 20 s or more (the phone went
  somewhere without them, or the binding was wrong), or they are reported away.

The name shows next to the dot, in the occupied sensors' `names` attribute, in transition events, and in
`sensor.plan_<name>_room` (whose `tracking` attribute is `tracked`, `unknown` or `away`).

Room presence from phones needs a Bluetooth source in each room. Run `bluetooth_proxy` on ESP32 boards (a separate
board is better than the radar node, whose radio is busy with Wi-Fi) and use Bermuda to turn the signal strengths into
an area. Android phones can advertise an iBeacon from the Home Assistant app (BLE Transmitter sensor); iPhones cannot
advertise in the background, so for an iPhone user, track a watch or a small BLE tag instead.

## Not people

**Robot vacuums.** Give the vacuum widget a `dock: [x, y]` (Edit → select the vacuum). While the vacuum is anything
but `docked`, a track that appears within `dock_ft` (3 ft) of the dock is tagged as the vacuum. It is still tracked,
so it cannot take over a person's track as it passes them, but it is not counted, named or reported, and the plan
draws it as a grey disc. When the vacuum docks, a "vacuum" track that is still roaming elsewhere turns back into a
person. The LD2450 follows three targets, so while the vacuum runs, one of a radar's slots is taken.

**Pets** (opt-in: `tracking: {pet_filter: true}`, or Settings → Tracking). A track that appears mid-room (not through
a doorway) in a room whose every doorway has a contact sensor and is closed, where no person has been for
`pet_quiet_s` (30 min), and whose presence sensors are off, cannot be a person who walked in: it is tagged as a pet.
This only works for rooms closed with sensored doors; elsewhere a cat is counted like a person. The radar gives no
signal strength or size, so there is no way to tell a cat from a person by the way it moves.

## Approach events

When a person walks toward a doorway (at least `approach_speed_ftps`, within `approach_ft`) on a path that goes
through it, heading within about 53° of straight through (`approach_cos`), and will be there within `approach_s`, an
`approach` event fires once, before they get there. Walking past the doorway, even close to it, does not count. The
event carries `eta` (s) and `dist` (ft). The destination room's movement entity fires `approach` with `from`, `via`
and `eta`, so a hallway or bathroom light can be on by the time they walk in.

A wide archway that people walk past can ask for a closer, later approach with its own `approach_ft` and `approach_s`
(see [plan-format.md](plan-format.md#openings)).

```yaml
- id: hall_archway
  kind: opening
  a: [34.8, 12.85]
  b: [34.8, 17.3]
  approach_ft: 3      # only within 3 ft of the archway...
  approach_s: 1.5     # ...and there within 1.5 s
```

For example:

```yaml
triggers:
  - trigger: state
    entity_id: event.plan_hall_movement
conditions:
  - condition: state
    entity_id: event.plan_hall_movement
    attribute: event_type
    state: approach
  - condition: time
    after: "22:00:00"
    before: "06:00:00"
actions:
  - action: light.turn_on
    target: {entity_id: light.hall_night}
    data: {brightness_pct: 5}
```

## Ghosts

Typical sources: ceiling fans, curtains, HVAC vents, robot vacuums, pets, running water, and reflections off big metal
or glass surfaces. In order of preference, fix them by:

1. moving or re-aiming the radar,
2. narrowing its `fov` / `range`, or tightening its coverage rooms,
3. drawing an **ignore zone** over the spot. Give it `active_when: fan.living_fan` and it only applies while the fan
   is on, so people under the fan are still tracked when it is off. `active_state` sets the state to match
   (default: any on-like state).
4. letting the integration **learn** the ignore zones. In the panel, open Radar tools → Learn ignore zones and press
   Start with the rooms empty, with fans and HVAC running as usual. Afterwards it suggests rectangles over the
   cells that kept triggering, and you review them before they are added.
5. **Suggest from still tracks** (same place, any time): the integration keeps an eye on tracks that appeared mid-room
   (not through a doorway) and have stayed within about half a foot of one spot for 15 minutes (`ghost_min_s`,
   `ghost_spread_ft`). Those are usually reflections. It suggests a circle over each; nothing is added until you accept.
   Zones with a `type` (seating, bed, ...) are never suggested, because a person reading in the same chair every
   evening looks just like a ghost.

**Through-wall echoes.** An LD2450 sees through drywall, so a radar can report a person in the next room, and its
coverage rooms then pull that report just inside its own room as a second person (someone on the toilet showing up in
the bedroom, for example). When the next room's radar sees that person too, the tracker treats the pair as one person:
two detections from different radars within `wall_ghost_ft` (4 ft) of each other, with a wall (not a door) between
them, where neither radar could see the other detection except through that wall. It keeps the one an existing track
was already following (the person walked in; the echo pops up), or with no history the one nearer its own radar. It
needs the walls drawn in the plan and a radar covering each side; set `wall_ghost_ft: 0` to turn it off. Somebody standing right against
the wall on the other side is dropped too while it applies, so keep the distance small.

For a ceiling fan, select the fan in the editor and press **Ignore radar under this fan**: it draws a circle under the
blades that is only active while the fan runs.

One-off ghosts never become confirmed tracks, so they don't reach the entities.

## Seeing what the radars see

- **Raw radar points** layer: every target as an ✕ in its radar's colour.
- **Detection heatmap** layer: where detections have landed over the last few hours (each hit fades with a 6-hour
  half-life). Hot spots where nobody walks are ghosts.
- **Health** (Radar tools, or the Live box when a radar is selected): data source (frame events or entities), update
  rate, seconds since the last data, and the node's UART link sensor.
- **Diagnostics**: Settings → Devices & services → Casita Plan → ⋮ → Download diagnostics. It includes radar
  config, health, current tracks, raw points and the last 50 transitions, with names removed.

## Recording and replay

Radar tools → Record saves raw frames (up to 10 minutes) to `/config/casita_plan/recordings/rec-*.jsonl`. Copy the
file to your computer and replay it through the tracker with different settings:

```bash
python tools/replay.py rec-20261130-201500.jsonl --plan plan/plan.yaml
python tools/replay.py rec-20261130-201500.jsonl --plan plan/plan.yaml --set gate_ft=4.5 --set accel_noise=3 -q
```

It prints each transition and a summary: confirmed tracks, tracks dropped and re-created nearby (gate or coast too
tight), and seconds each room and zone was occupied. `--csv` writes every track position for plotting.

## Tuning

Add a `tracking:` block at the top level of the plan, or use the panel (Settings → Tracking). Every key is optional:

```yaml
tracking:
  filter: kalman          # kalman | alpha_beta
  fuse_dist_ft: 2.0       # detections from different radars closer than this are one person
  gate_ft: 3.5            # max jump to match a detection to a track (plus max_speed_ftps × dt)
  max_speed_ftps: 10.0    # speed cap (a brisk walk is about 5 ft/s)
  accel_noise: 6.0        # kalman: how quickly a track follows changes of speed (ft/s²)
  meas_sigma_ft: 0.25     # kalman: radar error close to the radar (ft)...
  meas_sigma_per_ft: 0.03 # ...growing by this much per foot of range
  alpha: 0.55             # alpha_beta only: position smoothing
  beta: 0.15              # alpha_beta only: velocity smoothing
  coast_s: 2.5            # keep a track this long without detections...
  hold_s: 45.0            # ...or this long while a presence sensor in its room is on
  room_margin_ft: 0.6     # tolerance when clipping detections to coverage rooms
  room_hold_ft: 1.5       # how far past a room boundary a track must go before it changes room
  doorway_ft: 2.5         # how close to an opening a room change must be to report it as `via`
  wall_ghost_ft: 4.0      # drop a radar's through-wall echo of a person another radar sees directly (0 = off)
  settle_s: 6             # a zone holds only a person who stayed in it this long before the radar lost them
  surplus_hold_s: 20      # while more people are on the plan than are home, unseen people are kept this long
  getup_walk_ft: 4        # a new person who walks this far near a held one releases the hold (they got up)
  exit_memory_s: 30       # ... or who walked out of the room up to this long before the hold started
  handover_s: 10.0        # a new track this soon after a person was lost nearby continues that person...
  handover_ft: 4.0        # ...if it appears within this distance
  dock_ft: 3.0            # a track appearing this near a vacuum's dock while it is out is the vacuum
  pet_filter: false       # tag tracks appearing in a closed, long-empty room as pets
  pet_quiet_s: 1800       # ...long-empty: no person in it for this long
  approach_ft: 6.0        # approach events: within this distance of a doorway...
  approach_s: 2.5         # ...reaching it within this many seconds...
  approach_speed_ftps: 1.2  # ...walking at least this fast
  approach_cos: 0.6       # ...on a path through it, within ~53 degrees of straight through
  ghost_min_s: 900        # still-track ghost suggestions: lasted this long...
  ghost_spread_ft: 0.6    # ...without moving more than this (RMS)
  zone_soft: true         # soft zones: a person is a blur (see plan-format.md#zones); false: the point decides
  zone_sigma_ft: 0.5      # ...this wide (1 sigma); a zone's own sigma_ft overrides it
  zone_tau_s: 0.3         # ...the share of it inside a zone averaged over about this long
  zone_enter_p: 0.6       # ...in the zone from this share
  zone_leave_p: 0.3       # ...out of it below this
```

Changes apply as soon as the plan is saved.

Symptoms and what to adjust:

| Symptom | Try |
|---|---|
| One person shows as two dots where radars overlap | Calibrate both radars first; then raise `fuse_dist_ft` a little |
| Two people close together merge into one | Lower `fuse_dist_ft` / `gate_ft` |
| Dots jitter | Lower `accel_noise` (or `alpha` with `alpha_beta`) |
| Dots lag behind people | Raise `accel_noise`; check the node sends frame events (Health shows "frames", ~10/s) |
| People vanish when they sit down | Draw a zone over the seat with `type: seating` (or `bed`, `workstation`); add a presence sensor for the room |
| The vacuum counts as a person | Give the vacuum widget a `dock` |
| A person stays on the couch after leaving | Shorten the zone's `hold_s` / `hold_max_s`, or use a `hold_when` that turns off when they leave |
| One person gets two ids after a pause | Raise `handover_s` / `handover_ft` |
| Lights go off when someone pauses in a doorway | Raise `room_hold_ft` |
| A person at the edge of a zone flickers in and out | Raise the zone's `sigma_ft`, or widen the gap between `zone_enter_p` and `zone_leave_p` |
| A small zone misses people who are in it | Lower its `sigma_ft` (the blur spills out of a zone narrower than about 3 × `sigma_ft`) |
| Walking past turns a zone on | Give the zone `min_dwell_s` |
