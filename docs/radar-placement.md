# Radar placement and calibration

## How an LD2450 sees

- **Field of view:** about ±60° horizontally (`fov: 120`), out to about 6 m (`range: 19.7` ft). Accuracy is best close
  in, roughly ±15 cm, and worse toward the edge of the range.
- **It tracks motion.** Someone sitting perfectly still fades out after a while. Casita Plan works around this with
  presence sensors; see [tracking.md](tracking.md#still-people).
- **24 GHz passes through drywall, wood and glass.** A radar in the living room happily reports someone in the kitchen
  behind it. Every radar therefore has **coverage rooms**, and detections outside them are dropped.
- **Moving things that aren't people show up:** ceiling fans, curtains in a draught, HVAC vents, robot vacuums, pets,
  and water. Draw **ignore zones** over the ones you can't avoid.

## Choosing a spot

- **Height about 1.5–2 m (5–6.5 ft),** on a wall, aimed horizontally across the room. A corner aimed diagonally
  covers the most floor.
- **Aim across the paths people walk,** not along them, and not at windows, fans or curtains.
- **In open-plan spaces, overlap two radars.** Where both see a person, the tracker merges the two detections into one
  track and weights it toward the nearer radar.
- **Nothing metal in front of it.** That includes metallic paint, foil labels, and the back of a TV.
- **Plan before you drill.** In the editor, add the radar with **Status: proposed**. Its coverage wedge (the
  *Radar coverage* layer) shows on the plan before any hardware exists.

## Adding a radar to the plan

In the panel, press **Edit**, choose **Add LD2450 radar**, and click the mount point. Then set, in the inspector:

| Field | Meaning |
|---|---|
| **ESPHome device (node name)** | The node's `node_name`, e.g. `radar-living`. The entities `sensor.radar_living_target_{1..3}_{x,y,speed}` are found from it. |
| **Status** | `proposed` (planned), `active` (installed) or `disabled` (ignored by the tracker). Proposed radars are still tracked if their entities exist. |
| **Mount (ft)** | Where the radar is, in plan feet. |
| **Heading °** | The direction the radar faces: 0 = up/north on the plan, 90 = right/east, clockwise. Drag the round heading handle to aim it. |
| **Field of view / Range** | Defaults 120° and 19.7 ft. Narrow them to cut off the edges you don't trust. |
| **Mount height** | For reference (ft). |
| **Mirror** | Flips left/right, for a radar mounted upside down. See below. |
| **Coverage rooms** | Detections outside these rooms (with a small margin for wall thickness) are dropped. |

Save. The integration re-reads the plan straight away, and that radar's live dots appear.

## Calibrating

You need the panel open on a phone or tablet, and someone to walk around.

1. **Turn on the *Raw radar points* layer** (layers button). Raw points are each radar's unfused targets, drawn as the radar
   reports them.
2. **Check left and right (Mirror).** Stand in front of the radar, then step to *its* right (your left, as you face
   it). If the dot moves to the radar's left on the plan, tick **Mirror**. If every node is mounted the same way up, as
   the enclosure is designed, the answer is the same for all of them.
3. **Fix the heading.** Walk straight away from the radar. The dots should go straight out along the middle of the
   wedge. If they veer, select the radar and drag the heading handle. While a radar is selected in the editor, its live
   targets are re-projected with the **unsaved** pose, so you can tune heading and mount position until the dots match
   where you are standing. Then save.
4. **Fix the position.** Stand on a few spots you can find on the plan (a doorway, the corner of a rug). Nudge the
   mount point until the dots land there.
5. **Check the coverage.** Walk just outside the room, behind the radar and through the next room. No dots should
   appear there. If they do, check the coverage rooms. If they appear at a wall's edge, the room polygon may be too
   generous.
6. **Draw ignore zones** where dots appear with nobody there: under a running ceiling fan, in front of a vent or a
   curtain. Use the editor's **Draw ignore zone** tool.

With two radars overlapping, calibrate each on its own first (hide the other's raw points by standing outside its
wedge). Then walk the overlap: you should see **one** track, and the track's sources list both radars.

## Presence sensors alongside radar

Add your room's PIR, mmWave (such as the LD2410) or occupancy `binary_sensor`s with **Add presence / PIR sensor**. Set
**Marks these rooms occupied**. They do two things:

- The room's `binary_sensor.plan_<room>_occupied` turns on when they do, radar or not.
- A confirmed radar track in that room is kept (up to `hold_s`, 45 s by default) while they are on, so a person who
  sits still and fades from the radar does not vanish.
