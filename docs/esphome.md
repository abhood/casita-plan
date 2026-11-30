# ESPHome: flashing a radar node

The firmware is one shared package, [`esphome/packages/ld2450-xiao-c6.yaml`](../esphome/packages/ld2450-xiao-c6.yaml),
plus a small file per node that sets its name and API key. Tested with ESPHome **2026.11**. The package sets
`min_version: 2025.11.0`.

## 1. Make the node file

Copy [`esphome/radar-node.example.yaml`](../esphome/radar-node.example.yaml) to a file named after the node, for
example `radar-living.yaml`:

```yaml
substitutions:
  node_name: radar-living          # becomes the device name and the entity id prefix
  friendly_name: Radar Living
  api_key: "…"                     # 32 random bytes, base64 (see below)
  external_antenna: ALWAYS_OFF     # ALWAYS_ON if you fitted a U.FL antenna

packages:
  radar: !include packages/ld2450-xiao-c6.yaml
```

Generate a fresh API encryption key for each node:

```sh
python -c "import os,base64;print(base64.b64encode(os.urandom(32)).decode())"
```

The node file holds a secret, so keep it out of git. This repo's `.gitignore` ignores `esphome/*.yaml` apart from the
example files.

**Static IP (optional).** The package uses DHCP. If mDNS is unreliable on your network, add a `wifi: manual_ip:` block
to the node file (it is in the example, commented out). ESPHome merges it into the package's `wifi:` section.

## 2. Build and flash

### With the ESPHome Device Builder add-on

1. Copy the package to `/config/esphome/packages/ld2450-xiao-c6.yaml`, and your node file to
   `/config/esphome/radar-living.yaml`. The Samba or File editor add-on works for this.
2. Make sure `/config/esphome/secrets.yaml` has `wifi_ssid` and `wifi_password`. The
   [example](../esphome/secrets.example.yaml) shows the format.
3. The node now shows in the Device Builder. For the **first** flash, plug the XIAO into the computer running your
   browser and choose *Install → Plug into this computer* (Chrome or Edge). After that, use *Install → Wirelessly*.

### With the CLI

```sh
pip install esphome
cd esphome
cp secrets.example.yaml secrets.yaml      # fill in your Wi-Fi
esphome run radar-living.yaml             # first time: pick the USB port
```

If the XIAO is not detected over USB, hold **BOOT**, tap **RESET**, release **BOOT**, and try again.

## 3. Adopt it in Home Assistant

Home Assistant discovers the node (*Settings → Devices & services → ESPHome*). Accept it, and paste the node's
`api_key` when asked. If discovery does not work, add the ESPHome integration by hand using the node's IP address.

## 4. Keep radar data out of the recorder

Each node sends up to 10 frame events a second, and publishes target X, Y and speed. Recording that would add hundreds
of thousands of rows a day to your database, and nothing needs the history. Add this to `configuration.yaml` (the
recorder has no UI for it) and restart:

```yaml
recorder:
  exclude:
    event_types:
      - esphome.casita_plan_frame
    entity_globs:
      - sensor.radar_*_target_*
```

Adjust the glob if your node names don't start with `radar-`.

## Frame events

Every `update_interval` (when something changed, and at least once a second), the node fires one Home Assistant event
with all three targets:

```yaml
event_type: esphome.casita_plan_frame
data:
  device: radar-living                 # the node name: matched to the radar's `device` in the plan
  f: "812,2410,0;0,0,0;0,0,0"          # x,y,speed per target in mm and mm/s; 0,0,0 = no target
```

Casita Plan prefers these over the per-target entities: one message per update instead of nine state changes, and
the three targets always belong to the same radar frame. The radar's Health (in the panel) shows which it is using.
ESPHome devices may fire `esphome.*` events without the *Allow the device to perform Home Assistant actions* option.

To use the per-target entities only, set `frame_events: "false"`. To keep the frames but hide the nine target
entities from Home Assistant, set `targets_internal: "true"`.

## What the node exposes

With `node_name: radar-living`, the entity ids come out as `…radar_living_…`:

| Entity | What |
|---|---|
| `sensor.radar_living_target_{1,2,3}_x` / `_y` | Target position in mm. x is to the radar's right, y is forward. **These are what Casita Plan reads.** |
| `sensor.radar_living_target_{1,2,3}_speed` | Target speed (throttled to 2 Hz) |
| `sensor.radar_living_target_count` | Targets currently seen |
| `binary_sensor.radar_living_presence`, `_moving_target`, `_still_target` | The LD2450's own presence flags |
| `binary_sensor.radar_living_radar_link` | On while the ESP is receiving frames from the radar. Off means check the wiring. |
| `switch.radar_living_multi_target_tracking` | Multi-target mode (leave on) |
| `switch.radar_living_radar_bluetooth` | The LD2450's own Bluetooth. Kept **off**: it is only for the vendor's phone app. |
| `number.radar_living_presence_timeout` | How long the LD2450 holds *Presence* after the last target |
| `button.…_radar_restart`, `_radar_factory_reset`, `_restart` | Maintenance |
| `text_sensor.radar_living_radar_firmware` | LD2450 firmware version |
| `sensor.radar_living_wifi_signal` | Diagnostic |

Casita Plan finds the radar from its **ESPHome device (node name)** in the editor: frame events carry it as `device`,
and `radar-living` becomes `sensor.radar_living_target_1_x` and so on for the entities. The panel's Radar tools list
every device with LD2450 target entities, so you can place one without typing its name. If you renamed entities, set `entity_prefix` on the sensor in the
plan, or list every entity under `entities:`; see [plan-format.md](plan-format.md#sensors).

## Package settings

Set these in the node file's `substitutions:` to override the package defaults:

| Substitution | Default | Meaning |
|---|---|---|
| `update_interval` | `100ms` | X/Y are published at most this often, but a target disappearing (0 or NaN) is always sent at once. ESPHome's own LD2450 default is 1 s, which is too slow for smooth dots. |
| `external_antenna` | `ALWAYS_OFF` | `ALWAYS_ON` switches the XIAO's RF switch to the U.FL connector. |
| `frame_events` | `"true"` | Fire `esphome.casita_plan_frame` events (see [Frame events](#frame-events)). |
| `targets_internal` | `"false"` | `"true"` keeps the target X / Y / speed sensors inside the node (frames only). |

Other details: logging goes to the USB port only (`baud_rate: 0`), because the UART is used by the radar. The XIAO's
RF switch is powered on at boot (GPIO3 low), and the fallback hotspot is `<friendly_name> Fallback`, with a captive
portal.

## Troubleshooting

- **Radar Link off, no targets:** TX and RX are swapped, or the radar has no 5 V (the XIAO must be USB-powered).
- **Targets in the wrong place on the plan:** that is placement, not firmware; see
  [radar-placement.md](radar-placement.md).
- **Health says "entities", not "frames":** the node runs an older package, or `frame_events` is off. Re-flash it.
- **Dots move in steps / lag:** check Wi-Fi signal (below about −75 dBm is marginal); consider the external antenna.
- More in [troubleshooting.md](troubleshooting.md).
