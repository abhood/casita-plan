# Entities, events and automations

All entities belong to one device, **Casita Plan**. Entity ids are fixed, built from the room or zone `id` in the plan
(or the person's name), across every floor.

## Which entities you get

| Entity | Created for | State | Attributes |
|---|---|---|---|
| `binary_sensor.plan_<room>_occupied` | every room covered by a radar (`coverage`) or by a presence sensor (`rooms`) | on while a confirmed track is in the room **or** any of its presence sensors is on | `people`, `radar_covered`, `presence_sensor_on`, `floor`, `names` |
| `binary_sensor.plan_<zone>_occupied` | every zone (`kind: zone`) | on while a confirmed track is inside (after `min_dwell_s`, held for `hold_s`) | `people`, `names` |
| `sensor.plan_<room>_people` | every radar-covered room | confirmed tracks in the room | |
| `sensor.plan_<zone>_people` | every zone | confirmed tracks in the zone | |
| `sensor.plan_<zone>_dwell` | every zone | seconds the longest-present person has been in it (0 when empty) | |
| `sensor.plan_house_people` | always | all confirmed tracks | |
| `sensor.plan_<person>_room` | every entry under `people:` | room id of the track carrying that name, or unknown | `tracking` (tracked / unknown / away), `zones`, `track`, `presence_rooms` |
| `event.plan_<room>_movement` | every radar-covered room | fires `enter` / `leave`, and `approach` a moment before someone walks in | `from` / `to`, `via` (door or opening), `eta` (approach), `person`, `track` |
| `event.plan_<zone>_movement` | every zone | fires `enter` / `leave` | `person`, `track` |
| `binary_sensor.plan_<room or zone>_active` | every room or zone with an `activity` block | on while someone is in it by its rules, also where no radar sees them ([plan-format.md](plan-format.md#activity-rooms-and-zones)) | `reason` (occupied, from &lt;room&gt;, approach via &lt;opening&gt;), `since`, `visits`, `release_at` (at the latest), `names`, `released` (why it last went off: exit to &lt;room&gt;, timeout, walked past, empty) |

- Rooms only covered by presence sensors get an `occupied` entity but no `people` count or movement events, because a
  PIR cannot count.
- Adding, removing or renaming a room, zone, person or sensor coverage reloads the integration, so the entities follow
  the plan.
- A track counts once it is **confirmed** (seen in at least two updates). One-off ghost points never reach the
  entities. Vacuums (with a `dock`) and pets (with `pet_filter`) are tracked but never counted.
- A person who sits or lies still in a zone with a `type` (seating, bed, workstation, bath) stays counted after the
  radar loses them; see [tracking.md](tracking.md#still-people).

## The transition event

Every room change, zone enter / leave, new track and lost track is also fired on the event bus as
`casita_plan_transition`:

```yaml
event_type: casita_plan_transition
data:
  type: room            # new | room | zone_enter | zone_leave | lost | approach | active | inactive
  track: 3
  from: hall
  to: master_bedroom
  via: master_door      # the opening the track passed within doorway_ft of (room changes only)
  name: Alex            # when the track is named (see tracking.md#naming-people)
  floor: main
```

`active` / `inactive` are about a space with an `activity` block, not a track: `{type: active, space: east_hall,
reason: from hall_bathroom, floor: main}`, `{type: inactive, space: east_hall, reason: exit to living}`.

## Using them

They are ordinary entities, so use them in any trigger or condition:

```yaml
triggers:
  - trigger: state
    entity_id: binary_sensor.plan_couch_occupied
    to: "on"
actions:
  - action: light.turn_on
    target: {entity_id: light.reading_lamp}
```

Direction-aware, with the movement event entity:

```yaml
triggers:
  - trigger: state
    entity_id: event.plan_master_bedroom_movement
conditions:
  - condition: template
    value_template: >
      {{ trigger.to_state.attributes.event_type == 'enter'
         and trigger.to_state.attributes.via == 'master_door' }}
actions:
  - action: light.turn_on
    target: {entity_id: light.bedside_left}
    data: {brightness_pct: 10}
```

Or with the bus event:

```yaml
triggers:
  - trigger: event
    event_type: casita_plan_transition
    event_data: {type: room, to: kitchen}
```

Ideas:

- **Zones for intent:** "someone on the couch for 5 s" (`min_dwell_s: 5`) dims the lights for TV; "someone at the
  desk" turns on the desk lamp; "someone at the bathroom door at night" turns on the night light.
- **Direction:** entering the bedroom through the hall door at night turns on a dim light; leaving through it turns
  the room off at once.
- **Ahead of time:** the hallway's `approach` event turns its night light on a second or two before someone walks in
  (example in [tracking.md](tracking.md#approach-events)).
- **Everyone in bed:** use a deterministic automation, not an assistant: when the bed zones' `occupied` entities are
  on and `sensor.plan_house_people` equals the number of people in them for 10 minutes after 23:00, turn off the
  living room.
- **Fast lights-off:** when a room's people count drops to 0 at the same moment a neighbouring room's count goes up,
  the person walked out, so the lights can go off at once instead of waiting for a timeout. The blueprint below does
  this.
- **Dwell:** `sensor.plan_desk_dwell` above 3600 reminds you to stand up.
- **Who:** `sensor.plan_alex_room` follows a named person room to room.
- **Counting:** `sensor.plan_house_people` > 1 holds a "guests" scene.

## Services (for scripts and AI assistants)

The integration registers services that return data, so a script, or an AI assistant connected through Home
Assistant's MCP server, can read and edit the plan:

| Service | Does | Returns |
|---|---|---|
| `casita_plan.get_plan` | the plan (optionally one `floor`), plus a short description of the format | `revision`, `plan`, `schema` |
| `casita_plan.upsert` | add items, or merge fields into items with the same id (`null` removes a field); validated and saved as one revision | `revision`, `changes` |
| `casita_plan.remove` | remove items by id | `revision`, `removed` |
| `casita_plan.validate` | check a whole plan, or upserts against the current plan, without saving | `valid`, `errors` |
| `casita_plan.get_status` | who is where right now | `people_total`; `people` (per name: `state`, `room`, `zones`); per floor `rooms` (people, occupied), `zones` (type, people, dwell), `tracks` (room, zones, `held`, moving, seconds unseen), `others` (vacuums, pets), `open_doors`; `recent` (the last 20 transitions with `ago_s`) |

`get_status` is meant for questions ("is anyone still downstairs?", "where is Alex?") asked through Assist or an MCP
client. Make the decisions that run every night (lights off when everyone is in bed) ordinary automations on the
occupancy entities: they are predictable and they work when the assistant is not running.

`upsert` and `remove` take an optional `base_revision` and refuse the change if the plan moved on. `managed_by`
tags the items (the editor then shows who added them).

```yaml
action: casita_plan.upsert
data:
  base_revision: 12
  managed_by: llm
  items:
    - collection: lights
      item: {id: porch, at: [28, 32.6], entity: light.porch, model: lantern}
    - collection: zones
      item: {id: desk, kind: zone, name: Desk, polygon: [[2, 2], [6, 2], [6, 5], [2, 5]], min_dwell_s: 10}
response_variable: result
```

## The room-lighting blueprint

[`blueprints/automation/casita_plan/room-lighting.yaml`](../blueprints/automation/casita_plan/room-lighting.yaml) is an
optional, fairly complete per-room lighting automation (Home Assistant 2026.5+). It works with any presence sensor, and
it uses Casita Plan's people sensors for "fast off".

Import it: *Settings → Automations & scenes → Blueprints → Import blueprint*. Use the raw GitHub URL of the file, or
copy it to `/config/blueprints/automation/casita_plan/`. Then create one automation per room.

What it does:

- **On:** presence turns the room's lights on at the *day* level, the *evening* level after sunset, or the *Night Mode*
  level. With an illuminance sensor, nothing comes on if the room is already bright enough.
- **Off:** a timer (`timer.*` helper) restarts while someone is present, or while a *usage* entity (TV, fan, oven) is on
  and someone is home. When it ends, the lights dim to a warning level for a few seconds, then go off; moving during
  the warning brings them back.
- **Fast off by radar:** give it the radar's link sensor, the room's `sensor.plan_<room>_people`, and the neighbouring
  rooms' people sensors. If the room empties as a neighbour's count rises, the lights go off after a short delay,
  without the timer. If the track just vanishes (someone sitting still), the timer decides instead.
- **Night Mode:** in Night Mode (an `input_boolean` you choose), only the room's night lights come on. Extra lights
  never do.
- **Hold switches:** while any is on, presence leaves the lights alone. Use one for "movie mode" or a manual override.
- **Fixed-colour bulbs** can be held back until Adaptive Lighting is near their colour (needs the Adaptive Lighting
  custom integration, and "in colour range" sensors you provide).
- **Every number** (levels, delays, lux threshold, warning time) can come from an `input_number` helper instead of a
  fixed value, so you can tune them from a dashboard.

Required: a presence sensor, a timer helper, a Night Mode `input_boolean` (create one even if you never turn it on),
and the main lights. Everything else is optional.

## Recorder

The occupancy entities are cheap to record. The radar nodes' raw target entities and frame events are **not**;
exclude them as shown in [esphome.md](esphome.md#4-keep-radar-data-out-of-the-recorder).
