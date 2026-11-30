# Troubleshooting

## Integration

**"Casita Plan" is not in the Add integration list.** The folder must be exactly
`/config/custom_components/casita_plan/` (with `manifest.json` inside), and Home Assistant must have been restarted
after copying it.

**The integration fails to set up.** Check *Settings → System → Logs* for `casita_plan`. Usually `plan.yaml` is invalid:
the message names the item (`main/rooms/Living: bad id`). Fix the file, or restore one from
`/config/casita_plan/backups/`, then reload the integration.

**My edits to plan.yaml don't show.** The file is checked every 30 s, and when a panel loads. If the new file is
invalid, the old plan stays and an error is logged.

**"Save refused: someone else (or a script) changed the plan."** The plan changed since you started editing. Press
**Done** to reload, then redo your edit. This is deliberate: it stops two editors overwriting each other.

**Entities are missing or have old names.** A room gets an `occupied` entity only if a radar's `coverage` or a presence
sensor's `rooms` includes it; a zone always gets one. Changing these reloads the integration automatically. If an old
entity id lingers, delete it in *Settings → Entities*.

## Panel and card

**Blank panel or "Custom element doesn't exist: casita-plan-card".** Refresh the browser (on the mobile app: *Settings →
Companion app → Debugging → Reset frontend cache*). The bundle is loaded by the integration, so it must be set up.

**The background image doesn't show.** The image must be in `/config/casita_plan/` or `/config/casita_plan/assets/`,
and `background.image` must be the bare file name (no folders). Its `extent` decides where it lands.

**Lights don't toggle from the card.** Tapping toggles the bound `entity`. Check it exists and that the user is allowed
to control it.

## Radar

**No dots at all.**
1. *Radar Link* on the node is off: wiring (TX↔RX swapped, no 5 V); see [hardware.md](hardware.md).
2. Entities exist but show `unavailable`: the node is offline; check Wi-Fi.
3. Entities update but nothing appears on the plan. Open Radar tools and look at the radar's **Health**: source
   *none* means the engine finds neither frame events nor entities for it.
   - the radar's **ESPHome device** in the plan doesn't match the node name / entity ids (`radar-living` →
     `sensor.radar_living_target_1_x`); set `entity_prefix` if yours differ
   - its **Status** is `disabled`
   - its **coverage** rooms exclude where you are standing
   - you are inside an ignore zone
   Turn on *Raw radar points*: if raw points show but no track, gating is dropping them.

**Dots are mirrored or rotated.** Run the calibration wizard:
[radar-placement.md](radar-placement.md#calibrating-with-the-wizard).

**Dots are in the right direction but too near or too far.** Check the mount position. On US installs, check the target
entities' unit of measurement: the engine converts inches, feet, centimetres and metres back to mm, but an entity with
no unit is taken as mm.

**Ghost people.** See [tracking.md](tracking.md#ghosts). Ceiling fans are the usual cause: draw an ignore zone under
the blades with `active_when` set to the fan, or let Radar tools → Learn ignore zones find the spots.

**One person shows as two.** The two radars disagree about where the person is. Calibrate each separately, then see
the tuning table in [tracking.md](tracking.md#tuning).

**The database grows fast.** Frame events or target entities are being recorded. Exclude them:
[esphome.md](esphome.md#4-keep-radar-data-out-of-the-recorder).

**Reporting a tracking problem.** Download the integration's diagnostics (Settings → Devices & services → Casita
Plan → ⋮), and if you can, a short recording (Radar tools → Record) of the problem happening.

## ESPHome

**The first flash doesn't find the board.** Use a data-capable USB-C cable. Hold **BOOT**, tap **RESET**, release
**BOOT**, and retry.

**The node keeps dropping off Wi-Fi.** Check `sensor.<node>_wifi_signal`. Below about −75 dBm, move the node or fit a
U.FL antenna (`external_antenna: ALWAYS_ON`). A static IP helps if mDNS is the problem.
