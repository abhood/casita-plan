# How tracking works

The tracker is pure Python ([`planlib/tracking.py`](../planlib/tracking.py), shipped in the integration as
`core/tracking.py`), so it is unit-tested without Home Assistant. The integration's engine feeds it.

## The pipeline

Whenever a watched entity changes, at most **10 times a second**, plus a housekeeping tick every 0.5 s:

1. **Read.** For each LD2450 sensor in the plan (status not `disabled`), read targets 1–3:
   `sensor.<device>_target_<n>_x`, `_y`, `_speed`. Unavailable targets and targets at exactly (0, 0) are skipped.
   Home Assistant may convert the radar's millimetres into your unit system (inches on US installs), so values are
   converted back to mm from each entity's `unit_of_measurement`.
2. **Transform.** Radar frame → plan feet. x is lateral (+ to the radar's right, flipped if `mirror`) and y is forward:
   `plan = mount + lateral·right(heading) + forward·forward(heading)`.
3. **Gate.** Drop points:
   - closer than 150 mm, or further than `range` + 1 ft
   - outside `fov`/2 + 5° of the boresight
   - outside every `coverage` room. Each room is widened by `room_margin_ft`, because walls are thick and the radar is
     noisy.
   - inside any **ignore zone**
4. **Fuse.** Detections from *different* radars closer than `fuse_dist_ft` merge into one, weighted toward the nearer
   radar (weight ≈ 1/distance).
5. **Track.** An alpha-beta filter per person. Detections are matched to predicted tracks, nearest first, within a gate
   of `gate_ft` + `max_speed_ftps`·dt. Unmatched detections start new tracks. A track is **confirmed** after 2 hits.
   Unconfirmed tracks die after 0.6 s without a hit.
6. **Coast.** A confirmed track that stops getting hits slows down (its velocity halves each update). It lives for
   `coast_s` seconds, or for `hold_s` if a presence sensor in its room is on.
7. **Assign rooms and zones.** Rooms are sticky: a track keeps its room until it is more than `room_hold_ft` past the
   boundary. This stops someone standing in a doorway from flickering between two rooms.
8. **Publish.** Tracks and raw points go to the panel and cards over the websocket. Room and zone counts update the
   entities. Nothing is recorded.

## Still people

The LD2450 reports motion. Someone reading on the couch can drop out within seconds to minutes. Two things keep them on
the plan:

- **Presence sensors** in the room (PIR, LD2410, other mmWave, occupancy): while one is on, a confirmed track in that
  room is held for up to `hold_s` (45 s by default) after its last detection. The room's `occupied` entity also stays
  on.
- **The LD2450's own presence timeout** (`number.<node>_presence_timeout`) affects its *Presence* binary sensor, not the
  X/Y targets. You can also use that binary sensor as the room's presence sensor in the plan.

## Ghosts

Typical sources: ceiling fans, curtains, HVAC vents, robot vacuums, pets, running water, and reflections off big metal
or glass surfaces. In order of preference, fix them by:

1. moving or re-aiming the radar,
2. narrowing its `fov` / `range`, or tightening its coverage rooms,
3. drawing an **ignore zone** over the spot.

One-off ghosts never become confirmed tracks, so they don't reach the entities.

## Tuning

Add a `tracking:` block at the top level of the plan. Every key is optional:

```yaml
tracking:
  fuse_dist_ft: 2.0       # detections from different radars closer than this are one person
  gate_ft: 3.5            # max jump to match a detection to a track (plus max_speed_ftps × dt)
  max_speed_ftps: 10.0    # speed cap for the filter (a brisk walk is about 5 ft/s)
  alpha: 0.55             # position smoothing: higher follows the radar more closely, lower is smoother
  beta: 0.15              # velocity smoothing
  coast_s: 2.5            # keep a track this long without detections...
  hold_s: 45.0            # ...or this long while a presence sensor in its room is on
  room_margin_ft: 0.6     # tolerance when clipping detections to coverage rooms
  room_hold_ft: 1.5       # how far past a room boundary a track must go before it changes room
```

Changes apply as soon as the plan is saved.

Symptoms and what to adjust:

| Symptom | Try |
|---|---|
| One person shows as two dots where radars overlap | Calibrate both radars first; then raise `fuse_dist_ft` a little |
| Two people close together merge into one | Lower `fuse_dist_ft` / `gate_ft` |
| Dots jitter | Lower `alpha` |
| Dots lag behind people | Raise `alpha`; check the node's `update_interval` |
| People vanish when they sit down | Add a presence sensor for the room; raise `hold_s` |
| Lights go off when someone pauses in a doorway | Raise `room_hold_ft` |
