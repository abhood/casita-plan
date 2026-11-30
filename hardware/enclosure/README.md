# Radar node enclosure

A support-free, screwless 3D-printed case for one **HLK-LD2450** and one **Seeed XIAO ESP32-C6**. It comes in two
versions:

| | `shelf` | `wall` |
|---|---|---|
| Look | ![shelf](preview/shelf_front.png) | ![wall](preview/wall_mounted_front.png) |
| XIAO | Lies flat in a tray behind the radar; USB-C exits the back | Stands on end; USB-C points down through a collar |
| Mounting | Stands on a shelf or furniture | Clicks into a small wall bracket held by two picture-hanging nails, and turns in 15° steps to aim |

In both, the LD2450 stands **long side vertical** in channels in a tower. Its antenna face looks out through a 1.2 mm
front wall that acts as the radome. The only opening is the bottom, closed by a snap-in plate.

## Files

| File | What |
|---|---|
| `radar_enclosure.scad` | The parametric OpenSCAD source. Every dimension is a named variable. |
| `stl/body_shelf.stl`, `stl/plate_shelf.stl` | Shelf version |
| `stl/body_wall.stl`, `stl/plate_wall.stl`, `stl/wall_bracket.stl` | Wall version |
| `preview/*.png` | Renders: sections through the snap, the detent, the XIAO notches and so on |

## Printing

Every part prints **without supports** in the orientation it is exported in:

| Part | On the bed |
|---|---|
| `body_shelf` / `body_wall` | open bottom down |
| `plate_shelf` | outside face down |
| `plate_wall` | inside face down (collar up) |
| `wall_bracket` | upright, shelf bottom down |

- **Material:** PLA or PETG. **Do not** use metal-filled or carbon-filled filament, or metallic paint, for the body.
  The front wall is the radar's window.
- A normal 0.4 mm nozzle and a standard-quality profile are a reasonable start. The snap and the detent are tuned with
  the variables below, not with slicer tricks.
- The spring fingers on the bracket are cut free in the plane of the shelf, so they flex along the printed lines. Print
  the bracket upright as exported.

## Assembly

1. **Solder** four wires to the XIAO: **5V**, **GND**, **D7** (from the radar's TX) and **D6** (to the radar's RX).
   See [docs/hardware.md](../../docs/hardware.md). The rails have notches at exactly these pads, so the solder joints
   don't stop the board seating.
2. **Flash the XIAO first** over USB ([docs/esphome.md](../../docs/esphome.md)). After that, updates go over Wi-Fi.
3. **Slide the LD2450** up its channels into the tower, antenna face toward the thin front wall, connector end down.
4. **Fit the XIAO**: flat in the tray with USB-C at the back (shelf), or on end with USB-C down (wall).
5. **Snap the bottom plate in.** Ridges inside the walls click into a V-groove round the plate's plug; the walls bow
   out slightly to let it pass. To open it, pry at the notch at the back: the 45° faces let go.

> **Mount every node the same way up** (connector end down, as designed). Then one bench test settles the *Mirror*
> setting for all of them; see [docs/radar-placement.md](../../docs/radar-placement.md).

## Wall mounting

![side view](preview/wall_mounted_side.png)

1. Hold the bracket where you want the node. About 1.5–2 m (5–6.5 ft) up works well for most rooms.
2. Drive two picture-hanging nails (1.2–1.6 mm, or 18 ga brads, 25–32 mm long) through the angled holes. They go into
   the wall at 45° downward, like picture hangers, which holds far better in drywall than straight nails. Start each
   with a hammer, then sink the last few millimetres with a nail set (or the point of another nail), because the wall
   stops the hammer face just short of the plate.
3. Feed the USB-C cable up through the bracket's collar hole, plug it in, and push the box down onto the bracket until
   it clicks.
4. Turn the box to aim it. It clicks in 15° steps with no backlash. A firm pull lifts it off.

## Customizing

Open `radar_enclosure.scad` in OpenSCAD. The Customizer groups the parameters:

- **LD2450:** `radar_w`, `radar_h`, `radar_t`. Measure your module; batches vary slightly.
- **XIAO:** board size, and `xiao_wired`, the pads that get a notch.
- **Shell and snap-in plate:** wall thickness `w`, `plate_tol` (plug clearance per side), and `ridge_h`. If the plate
  is **too stiff or too loose, change `ridge_h`** first.
- **Wall mount:** collar size, `det_n` (detent steps per turn; 24 = 15°), `det_pre` (tooth preload), nail size and
  position, and the bracket's back plate size.

Export a part from the command line:

```sh
openscad -D 'part="body_wall"' -o stl/body_wall.stl radar_enclosure.scad
```

Parts: `body_shelf`, `plate_shelf`, `body_wall`, `plate_wall`, `wall_bracket`. Previews: `preview_shelf`,
`preview_wall`, `preview_mount`, `section_snap`, `detail_fins`, `detail_detent`.

## License

The enclosure design (source, STLs and renders) is licensed under the
[CERN Open Hardware Licence v2 – Permissive](../../LICENSES/CERN-OHL-P-2.0.txt). You may make, sell and modify it. Keep
the copyright and licence notices with the source.
