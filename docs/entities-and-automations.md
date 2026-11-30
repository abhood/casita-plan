# Entities and automations

All entities belong to one device, **Casita Plan**. Entity ids are fixed, built from the room or zone `id` in the plan.

## Which entities you get

| Entity | Created for | State | Attributes |
|---|---|---|---|
| `binary_sensor.plan_<room>_occupied` | every room covered by a radar (`coverage`) or by a presence sensor (`rooms`) | on while a confirmed track is in the room **or** any of its presence sensors is on | `people`, `radar_covered`, `presence_sensor_on` |
| `binary_sensor.plan_<zone>_occupied` | every zone (`kind: zone`) | on while a confirmed track is inside | `people` |
| `sensor.plan_<room>_people` | every radar-covered room | confirmed tracks in the room | |
| `sensor.plan_<zone>_people` | every zone | confirmed tracks in the zone | |
| `sensor.plan_house_people` | always | all confirmed tracks | |

- Rooms only covered by presence sensors get an `occupied` entity but no `people` count, because a PIR cannot count.
- Adding, removing or renaming a room, zone or sensor's coverage reloads the integration, so the entities follow the
  plan.
- A track counts once it is **confirmed** (seen in at least two updates). One-off ghost points never reach the
  entities.

## Using them

They are ordinary entities, so use them in any trigger or condition:

```yaml
triggers:
  - trigger: state
    entity_id: binary_sensor.plan_couch_occupied
    to: "on"
    for: "00:00:05"
actions:
  - action: light.turn_on
    target: {entity_id: light.reading_lamp}
```

Ideas:

- **Zones for intent:** "someone on the couch" dims the lights for TV; "someone at the desk" turns on the desk lamp;
  "someone at the bathroom door at night" turns on the night light.
- **Fast lights-off:** when a room's people count drops to 0 at the same moment a neighbouring room's count goes up,
  the person walked out, so the lights can go off at once instead of waiting for a timeout. The blueprint below does
  this.
- **Counting:** `sensor.plan_house_people` > 1 holds a "guests" scene.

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

The occupancy entities are cheap to record. The radar nodes' raw target entities are **not**; exclude them as shown in
[esphome.md](esphome.md#4-keep-the-target-entities-out-of-the-recorder).
