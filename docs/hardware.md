# Hardware: the radar node

Each node is an **HLK-LD2450** 24 GHz radar driven by a **Seeed Studio XIAO ESP32-C6**, running ESPHome. It reports up
to three moving targets (x, y and speed) several times a second over Wi-Fi. The parts are inexpensive and
widely available.

You only need nodes for people tracking. The floor plan, lights, doors and PIR-based room occupancy all work without
them.

## Parts per node

| Qty | Part | Notes |
|---|---|---|
| 1 | **HLK-LD2450** 24 GHz radar module (Hi-Link) | Tracks 3 targets, about ±60° and up to about 6 m (19.7 ft). Needs 5 V; its UART is 3.3 V logic. Usually sold with a 4-wire lead. |
| 1 | **Seeed Studio XIAO ESP32-C6** | Wi-Fi 6, ESP-IDF in ESPHome. Built-in ceramic antenna, plus a U.FL connector for an external one. The ESPHome package targets this board. |
| 4 | Short wires | 5V, GND, TX and RX. Solder them to the XIAO pads; the enclosure has notches for the solder joints. |
| 1 | USB-C cable + 5 V USB power supply | Powers both boards through the XIAO. Any decent phone charger works. |
| 1 set | Printed enclosure | [`hardware/enclosure`](../hardware/enclosure/README.md): body, snap-in bottom plate and, for wall mounting, a bracket. PLA or PETG. |
| 2 | Picture-hanging nails, 1.2–1.6 mm (or 18 ga brads), 25–32 mm long | Wall bracket only. |
| optional | 2.4 GHz U.FL antenna | Only if Wi-Fi is weak where the node goes. Set `external_antenna: ALWAYS_ON`. |

Tools: soldering iron, a 3D printer (or a print service), and a computer with Chrome or Edge for the first USB flash.

> The enclosure has XIAO ESP32-C3 notes in its comments, but the ESPHome package in this repo is written for the
> ESP32-C6 (pins, RF switch, ESP-IDF). The C3 is untested.

## Wiring

```
HLK-LD2450                XIAO ESP32-C6
──────────                ─────────────
5V   ───────────────────► 5V   (VBUS: USB 5 V passes straight through)
GND  ───────────────────► GND
TX   ───────────────────► D7   (GPIO17, UART RX)
RX   ◄─────────────────── D6   (GPIO16, UART TX)
```

- TX goes to RX and RX to TX. If the *Radar Link* sensor stays off, swapping these two is the first thing to try.
- The LD2450 must have **5 V**. The XIAO's 5V pin only carries power when the XIAO is powered over USB-C, which is how
  the node is meant to run.
- The UART runs at **256000 baud**, 8N1. The package sets this.
- The XIAO ESP32-C6 has an RF switch. The package drives **GPIO3 low** to power it, and **GPIO14** to pick the antenna:
  low for the built-in ceramic antenna, high for the U.FL connector.

The radar's antenna face is the side with the patch antennas (no components). It must face out through the
enclosure's thin front wall. Keep metal, foil labels and carbon-filled filament away from that wall.

## Power

USB 5 V into the XIAO powers everything. Run the cable down the wall or along a shelf to a USB charger. For a tidy
install, use a USB-C outlet or a recessed USB receptacle behind the node.

## How many nodes, and where

One LD2450 covers a typical room. A big open-plan space usually needs two, which also gives the tracker overlap to fuse.
Start with the rooms where you want fast, precise automations, such as lights off the moment someone leaves. Leave
radar out of bathrooms with glass shower screens and running water until the main rooms work, because water and glass
make ghost targets.

See [radar-placement.md](radar-placement.md) for mounting height, aiming and calibration.

## Next

1. Print and assemble the enclosure: [hardware/enclosure/README.md](../hardware/enclosure/README.md).
2. Flash the node: [esphome.md](esphome.md).
