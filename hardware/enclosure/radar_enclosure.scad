// SPDX-FileCopyrightText: 2026 Adam Hood
// SPDX-License-Identifier: CERN-OHL-P-2.0
//
// Casita radar node enclosure, v3: HLK-LD2450 + Seeed XIAO ESP32-C6 / C3
//
// One-piece body: a base holding the XIAO, sloping up (45 deg, support-free) into a tower holding the LD2450.
// The only opening is the bottom. Assembly: slide the LD2450 up its channels into the tower, fit the XIAO, then snap the
// bottom plate in (no screws). LD2450 stands LONG SIDE VERTICAL, antenna face looking out through the 1.2 mm front wall.
// Mount all nodes the same way up (connector end down) so one bench test settles the Mirror flag for all.
//
// Two versions:
//   shelf  XIAO lies flat in a tray behind the radar, USB-C exits the BACK.
//   wall   A round body: a 30 mm cylinder with a flat face for the radar and a 45-degree chamfered top.
//          XIAO stands on end, USB-C points DOWN through the bottom plate and a hollow detent collar. The collar clicks
//          into wall_bracket: one small L, a thin back plate hidden behind the box and a round shelf under it, held to the
//          wall by two small picture-hanging nails.
//
// ---- v3 changes and why ----
// Bottom plate snap (was two 0.35 mm bumps in a 1.6 mm skirt: it rocked).
//   Each side wall carries a 12 mm, 45-degree ridge on its inside, 2 mm above its free bottom edge, in the middle of the wall
//   where it flexes most. Walls are solid (no slits, so nothing to bridge). The plate's plug, now 3.5 mm deep, has a matching
//   V-groove. The walls bow out 0.3 mm to let the plug pass. The groove sits 0.1 mm low, so the walls stay bowed 0.1 mm with
//   the plate home: the ridge wedges against the groove's upper face and pulls the plate up against the body. No play in any
//   direction, and it clicks. Pry at the back notch to open: the 45-degree faces let go. Too stiff or too loose: ridge_h.
//   On the round wall body the ridges sit on the left and right of the cylinder; its open bottom ring goes slightly oval to
//   let the plate in. The plug's groove runs all the way round.
// XIAO rails: notches where the 5V, GND, D6 and D7 wires are soldered, so the blobs don't stop the board seating (see xiao_wired).
// Wall mount, no set screw:
//   The collar has 24 V-grooves (15-degree steps) and a small lip at its end. The bracket shelf has two curved spring fingers,
//   cut free in the plane of the shelf (strain along the printed lines again), each with a V-tooth. Push the box down: the lip
//   spreads the fingers and clicks past them. The box is now held, and turns in 15-degree clicks with no backlash. The teeth
//   are preloaded 0.1 mm against the groove flanks. A firm pull lifts it off.
// Wall bracket, kept small and out of sight:
//   The back plate sits directly behind the box, narrower and lower than it, so from the front only the round shelf under the
//   box shows, and that is no wider than the box. The box turns all the way round, its corners clearing the back plate by 1 mm.
//   The collar is slimmer (14 mm bore: the USB-C plug still passes) so the shelf stays inside the box's outline.
// Picture-hanging nails:
//   Two nails go through the back plate angled 45 degrees down into the wall, as picture hangers do (far stronger in drywall
//   than straight nails). They sit near the top of the plate, where the box's weight pulls the plate away from the wall; the
//   bottom of the shelf pushes against the wall. The heads seat in pockets below the plate face, so the box turns past them.
//   Nail the bracket up before clicking the box on: start each nail with a hammer, then drive the last few mm with a nail set
//   (or the point of another nail), because the wall stops the hammer face just short of the plate.
//
// Every part prints WITHOUT supports in the orientation it is exported in:
//   body_shelf / body_wall      open bottom on the bed
//   plate_shelf                 outside face on the bed
//   plate_wall                  inside face on the bed (collar up)
//   wall_bracket                upright, shelf bottom on the bed
// Export:  openscad -D 'part="body_wall"' -o body_wall.stl radar_enclosure.scad
// Preview: part = "preview_shelf" | "preview_wall" | "preview_mount" | "section_snap" | "detail_fins" | "detail_detent"

part = "preview_wall";

/* [LD2450 - measure yours and adjust] */
radar_w = 15.0;      // board width (horizontal)
radar_h = 44.0;      // board length (vertical)
radar_t = 1.2;       // PCB thickness
radar_gap = 2.0;     // air between antenna face and the inside of the front wall
radar_back = 6.0;    // room behind the radar for its connector and wires
radar_lip = 0.8;     // how far the channel lips overlap the PCB edges
front_t = 1.2;       // front wall / radome (no metal- or carbon-filled filament)

/* [XIAO] */
xiao_front_lip = 0.6;  // shelf tray lip over the XIAO's front (antenna) edge; keep it clear of parts near that edge
xiao_l = 21.0;
xiao_w = 17.8;
xiao_t = 1.0;
xiao_parts = 3.4;    // component-side height incl. USB-C receptacle
usb_overhang = 0.8;  // receptacle sticks out past the PCB edge
xiao_pitch = 2.54;
xiao_pin1 = 2.88;    // centre of pin 1 (the pins next to the USB-C end) from the USB-C end of the PCB
// Pads with a wire soldered on, so the rails get a notch there. Columns as seen from the component side with USB-C at the top:
// "R" = 5V, GND, 3V3, D10, D9, D8, D7 (pins 1..7 from the USB end), "L" = D0 .. D6.
xiao_wired = [["R", 1], ["R", 2], ["R", 7], ["L", 7]];   // 5V, GND, D7 (radar TX), D6 (radar RX)
notch_len = 3.8;     // length of each notch along the board edge

/* [Shell and snap-in plate] */
w = 1.6;             // wall
rr = 2.0;            // corner radius
skirt = 3.5;         // plug height = how far the body walls reach below the plate top
flange_t = 1.6;      // plate flange (outside skin)
plate_tol = 0.15;    // plug clearance per side
ridge_h = 0.45;      // snap ridge height (45-degree faces); the walls bow out ridge_h - plate_tol to let the plug in
ridge_len = 12;      // ridge length, centred on each side wall
groove_d = 0.7;      // plug groove depth
snap_pre = 0.1;      // preload: the walls stay bowed this much with the plate home

/* [Wall mount] */
shelf_t = 6;         // bracket shelf = detent finger height
collar_od = 19;
collar_id = 14;      // the USB-C plug passes up through this (the 13 x 8.5 slot fits a 14 circle)
det_n = 24;          // detent steps per turn (24 = 15 degrees)
det_d = 0.5;         // groove depth
det_pre = 0.1;       // tooth preload against the groove flanks (no backlash)
lip = 0.4;           // collar retention lip
finger_t = 1.5;      // spring finger thickness (radial)
finger_slot = 1.0;
finger_span = 80;    // degrees of arc per finger
bp_t = 4;            // back plate thickness
bp_w = 22;           // back plate width (the box is 30)
bp_h = 26;           // back plate height above the shelf top (the box is ~51 tall)
nail_d = 1.8;        // nail hole (fits 1.2-1.6 mm picture-hanging nails / 18 ga brads, 25-32 mm long)
nail_x = 6;          // nails at +-nail_x
nail_z = 20;         // height where each nail enters the plate face, above the shelf top
nail_recess = 2.0;   // head seat depth below the face, measured along the nail
head_d = 4.6;        // head pocket diameter
box_clear = 1.0;     // box corners to back plate, at any angle

$fn = 64;

// ---------------------------------------------------------------- derived
y_r0 = front_t + radar_gap;          // radar PCB front
y_r1 = y_r0 + radar_t + 0.4;         // radar slot back
tiw = radar_w + 0.6;                 // tower inside
tid = radar_gap + (radar_t + 0.4) + radar_back;
tw = tiw + 2 * w;                    // tower outside
td = front_t + tid + w;
roof_z = radar_h + 0.3;              // radar rests on the bottom plate, top 0.3 below the roof
top_z = roof_z + w;
y_zone = front_t + tid;              // everything behind this belongs to the XIAO
P = skirt + flange_t;                // plate thickness (both versions)

// shelf: XIAO flat in a tray behind the radar zone, USB-C to the back wall
sh_b0 = y_zone + 1.3;                // XIAO front edge
sh_bd = sh_b0 + xiao_l + usb_overhang + w;
sh_bw = 33;
sh_bh = 9;
sh_zusb = 1.5 + xiao_t + 1.6;        // USB-C centre height above the plate
sh_hold_z = 1.5 + xiao_t + 3.2 + 0.1;  // underside of the body ledge that holds the USB-C socket down

// wall: XIAO on end, parts side forward, USB-C down
wl_yf = y_zone + 2 + xiao_parts;     // XIAO PCB front face
wl_yb = wl_yf + xiao_t;
wl_yusb = wl_yf - 1.6;
wl_bw = 30;                          // cylinder diameter
cyl_c = 11;                          // cylinder centre behind the front face (the flat face is ~20 mm wide)
wl_bd = cyl_c + wl_bw / 2;           // depth
cyl_r = wl_bw / 2;
top_ch = 3;                          // 45-degree chamfer round the top
wl_bh = 23;
wl_xtop = xiao_l + 0.3;              // top stop for the XIAO

function bw(v) = v == "shelf" ? sh_bw : wl_bw;
function bd(v) = v == "shelf" ? sh_bd : wl_bd;
function bh(v) = v == "shelf" ? sh_bh : wl_bh;

// snap heights (z = 0 is the plate top)
ridge_z = -2.0;
groove_z = ridge_z + ridge_h - groove_d - plate_tol - snap_pre;

// wall mount
r_c = collar_od / 2;
r_hole = r_c + lip + 0.25;
r_tip = r_c - det_d - det_pre;
r_shelf = r_hole + finger_t + finger_slot + 1.8;
groove_len = shelf_t + 0.15;          // collar length engaged by the fingers
collar_len = groove_len + 2 * lip + 0.6;
// the round body's sweep about the pivot (the collar sits over the USB-C plug, off the cylinder centre)
sweep = max(cyl_r + abs(cyl_c - wl_yusb), norm([sqrt(cyl_r * cyl_r - cyl_c * cyl_c), wl_yusb]));
pivot_off = bp_t + sweep + box_clear;    // wall to pivot centre

echo(str("shelf body ", sh_bw, " x ", sh_bd, " x ", top_z, " mm;  wall body ", wl_bw, " x ", wl_bd, " x ", top_z, " mm"));
echo(str("wall bracket: back plate ", bp_w, " wide x ", bp_h + shelf_t, " tall x ", bp_t, "; shelf ", 2 * r_shelf, " wide, reaches ",
    pivot_off + r_shelf, " from the wall; box front ", pivot_off + wl_yusb, ", box back ", pivot_off - (wl_bd - wl_yusb), " from the wall"));

// ---------------------------------------------------------------- helpers
module rrect(x0, y0, x1, y1, r) translate([x0 + r, y0 + r]) offset(r = r) square([x1 - x0 - 2 * r, y1 - y0 - 2 * r]);
module rslot(a, b, h) {              // rounded rectangle a (x) by b (y), extruded h along z, centred
    r = min(a, b) / 2;
    hull() for (x = [-a / 2 + r, a / 2 - r]) for (y = [-b / 2 + r, b / 2 - r]) translate([x, y, 0]) cylinder(r = r, h = h);
}
module mirror_cx(B) { children(); translate([B, 0, 0]) mirror([1, 0, 0]) children(); }
module prism_xz(pts, len = 400) rotate([90, 0, 0]) linear_extrude(len, center = true) polygon(pts);   // 2D (x, z), along y
module prism_yz(pts, len = 400) rotate([90, 0, 90]) linear_extrude(len, center = true) polygon(pts); // 2D (y, z), along x
function arc(r, a0, a1, n = 24) = [for (i = [0:n]) let(a = a0 + (a1 - a0) * i / n) [r * cos(a), r * sin(a)]];
module sector(r0, r1, a0, a1) polygon(concat(arc(r1, a0, a1), arc(r0, a1, a0)));
module teardrop_y(d, len) {
    hull() { rotate([-90, 0, 0]) cylinder(d = d, h = len); translate([0, 0, -d * 0.707]) cube([0.01, len, 0.01]); }
}

// XIAO pin positions
function pin_from_usb(k) = xiao_pin1 + (k - 1) * xiao_pitch;
function wired_side(p, v) = (p[0] == "R") == (v == "shelf") ? 1 : -1;   // +1 = +x side of the board in that version

// ---------------------------------------------------------------- body
module d2d(inset) {                  // wall body section: circle with a flat front, edges rounded
    rd = inset == 0 ? 2 : 0.6;
    offset(r = rd) offset(delta = -rd) intersection() {
        translate([wl_bw / 2, cyl_c]) circle(cyl_r - inset, $fn = 128);
        translate([-1, front_t * inset / w]) square([wl_bw + 2, wl_bd + 2]);
    }
}
module wall_shape(inset) {           // the round wall body, chamfered top; inset as body_shape
    zb = inset == 0 ? -skirt : -skirt - 1;
    zt = top_z - inset;
    ch = top_ch - inset * (2 - sqrt(2));   // keeps the chamfer wall as thick as the side wall
    hull() {
        translate([0, 0, zb]) linear_extrude(zt - ch - zb) d2d(inset);
        translate([0, 0, zt - 0.01]) linear_extrude(0.01) offset(delta = -ch) d2d(inset);
    }
}
module body_shape(v, inset) {        // inset 0 = outside, w = inside (constant-thickness 45-deg shell)
    if (v == "wall") wall_shape(inset); else box_shape(v, inset);
}
module box_shape(v, inset) {
    B = bw(v); Dd = bd(v); Hb = bh(v); R = Dd - td;
    x0 = inset; y0 = front_t * inset / w; x1 = B - inset; y1 = Dd - inset;
    tx0 = (B - tw) / 2 + inset; tx1 = (B + tw) / 2 - inset; ty1 = td - inset;
    r = inset == 0 ? rr : 0.6;
    zb = inset == 0 ? -skirt : -skirt - 1;
    zt = top_z - inset;
    hull() {
        translate([0, 0, zb]) linear_extrude(Hb - zb) rrect(x0, y0, x1, y1, r);
        translate([0, 0, Hb + R - 0.01]) linear_extrude(0.01) rrect(tx0, y0, tx1, ty1, r);
    }
    translate([0, 0, Hb + R - 0.02]) linear_extrude(zt - (Hb + R) + 0.02) rrect(tx0, y0, tx1, ty1, r);
}

module radar_channels(B) {           // C-channels on the front wall: the PCB slides up them. They start at the plate top with a
    ex = B / 2 + radar_w / 2;        // 45-degree underside (prints without support, and leads the PCB in)
    intersection() {
        mirror_cx(B) {
            translate([ex + 0.3, front_t - 0.01, 0]) cube([1.2, y_r1 + 1.2 - front_t + 0.01, roof_z + 0.01]);
            translate([ex - radar_lip, front_t - 0.01, 0]) cube([radar_lip + 1.5, radar_gap + 0.01, roof_z + 0.01]);
            translate([ex - radar_lip, y_r1, 0]) cube([radar_lip + 1.5, 1.2, roof_z + 0.01]);
        }
        prism_yz([[front_t - 50, 0], [front_t, 0], [front_t + 100, 100], [front_t - 50, 100]]);
    }
}

module xiao_fins(B) {                // wall version: slots holding the XIAO on end, closed at the top
    mirror_cx(B) intersection() {
        difference() {
            translate([w - 0.01, wl_yf - 1.2, 0]) cube([B / 2 - xiao_w / 2 + 1.0 - w + 0.01, xiao_t + 2.4, wl_xtop + 1.5]);
            translate([B / 2 - xiao_w / 2 - 0.3, wl_yf - 0.15, -1]) cube([1.5, xiao_t + 0.3, wl_xtop + 1]);
        }
        prism_xz([[w - 50, 0], [w, 0], [w + 100, 100], [w - 50, 100]]);   // 45-degree underside from the wall
    }
}

module fin_reliefs(B) {              // wall version: room for the solder blobs and wires on the wired pads
    for (p = xiao_wired) {
        s = wired_side(p, "wall");
        z = pin_from_usb(p[1]);      // USB-C end of the PCB is at z = 0 (down)
        xe = B / 2 + s * xiao_w / 2;
        translate([s < 0 ? xe - 1.8 : xe - 1.6, wl_yf - 1.8, z - notch_len / 2]) cube([3.4, xiao_t + 3.6, notch_len]);
    }
}

module snap_ridges(v) {              // 45-degree ridge on the inside of each side wall, centred along it
    B = bw(v); y0 = (bd(v) - ridge_len) / 2;
    ri = cyl_r - w; a = ridge_len / ri * 180 / PI;
    if (v == "wall") for (k = [0, 180]) translate([B / 2, cyl_c, 0]) rotate(k - a / 2) rotate_extrude(angle = a, $fn = 128)
        polygon([[ri + 0.3, ridge_z - ridge_h], [ri - ridge_h, ridge_z], [ri + 0.3, ridge_z + ridge_h]]);
    else mirror_cx(B) translate([0, y0, 0]) rotate([-90, 0, 0])
        linear_extrude(ridge_len) polygon([[w - 0.3, -(ridge_z - ridge_h)], [w + ridge_h, -ridge_z], [w - 0.3, -(ridge_z + ridge_h)]]);
}

module body(v) {
    B = bw(v); Dd = bd(v);
    difference() {
        union() {
            difference() { body_shape(v, 0); body_shape(v, w); }
            intersection() {         // keep internal features inside the shell
                body_shape(v, w - 0.4);   // reaches 0.4 mm into the walls so features fuse with them
                union() {
                    radar_channels(B);
                    if (v == "wall") xiao_fins(B);
                    // shelf: ledge across the back wall, just above the XIAO's USB-C socket, holds the board down
                    if (v == "shelf") translate([0, Dd - w - 2.5, sh_hold_z]) cube([B, 2.5 + 0.01, w]);
                }
            }
            snap_ridges(v);
        }
        if (v == "wall") fin_reliefs(B);
        // 0.5 mm lead-in chamfer round the inside bottom edge (also eats the first-layer squish)
        if (v == "wall") hull() {
            translate([0, 0, -skirt - 0.01]) linear_extrude(0.01) offset(delta = 0.5) d2d(w);
            translate([0, 0, -skirt + 0.5]) linear_extrude(0.01) d2d(w);
        } else hull() {
            translate([0, 0, -skirt - 0.01]) linear_extrude(0.01) offset(delta = 0.5) rrect(w, front_t, B - w, Dd - w, 0.6);
            translate([0, 0, -skirt + 0.5]) linear_extrude(0.01) rrect(w, front_t, B - w, Dd - w, 0.6);
        }
        // heat vents near the top: three in the back, one each side
        if (v == "wall") {
            for (dx = [-4, 0, 4]) translate([B / 2 + dx - 0.7, cyl_c + 8, roof_z - 10]) cube([1.4, 10, 8]);
            for (x = [-1, B - 4]) translate([x, cyl_c - 0.7, roof_z - 10]) cube([5, 1.4, 8]);
        } else {
            for (dx = [-4, 0, 4]) translate([B / 2 + dx - 0.7, td - w - 1, roof_z - 10]) cube([1.4, w + 2, 8]);
            for (x = [(B - tw) / 2 - 1, (B + tw) / 2 - w - 1]) translate([x, 7.6, roof_z - 10]) cube([w + 2, 1.4, 8]);
        }
        // shelf: USB-C notch, open at the bottom edge of the back wall
        if (v == "shelf") translate([B / 2, Dd - w - 1, 0]) {
            translate([-4.8, 0, -skirt - 1]) cube([9.6, w + 2, sh_zusb + skirt + 1]);
            translate([0, 0, sh_zusb]) rotate([-90, 0, 0]) rslot(9.6, 2 * (sh_hold_z - sh_zusb), w + 2);
        }
    }
}

// ---------------------------------------------------------------- bottom plates (flange + snap-in plug)
// flange: full footprint below the body (z -P .. -skirt); plug: fits inside the skirt (z -skirt .. 0); plate top = z 0
module plug_slice(z, d) translate([0, 0, z]) linear_extrude(0.01) offset(delta = -plate_tol - d) d2d(w);
module plate_base(v) {
    if (v == "wall") {
        translate([0, 0, -P]) linear_extrude(flange_t + 0.01) d2d(0);
        gz = groove_z; gd = groove_d;    // plug in 45-degree steps: the groove runs all the way round
        hull() { plug_slice(-skirt, 0); plug_slice(gz - gd, 0); }
        hull() { plug_slice(gz - gd, 0); plug_slice(gz, gd); }
        hull() { plug_slice(gz, gd); plug_slice(gz + gd, 0); }
        hull() { plug_slice(gz + gd, 0); plug_slice(-0.5, 0); }
        hull() { plug_slice(-0.5, 0); plug_slice(-0.01, 0.5); }   // lead-in
    } else plate_base_box(v);
}
module plate_base_box(v) {
    B = bw(v); Dd = bd(v); t = plate_tol;
    translate([0, 0, -P]) linear_extrude(flange_t + 0.01) rrect(0, 0, B, Dd, rr);
    difference() {
        hull() {                     // plug, with a 0.5 mm lead-in chamfer round its top edge
            translate([0, 0, -skirt]) linear_extrude(skirt - 0.5) rrect(w + t, front_t + t, B - w - t, Dd - w - t, 0.4);
            translate([0, 0, -0.01]) linear_extrude(0.01) offset(delta = -0.5) rrect(w + t, front_t + t, B - w - t, Dd - w - t, 0.4);
        }
        // V-grooves for the wall ridges, left and right
        for (s = [0, 1]) translate([s == 0 ? w + t : B - w - t, 0, 0]) mirror([s, 0, 0])
            prism_xz([[-0.25, groove_z - groove_d - 0.25], [groove_d, groove_z], [-0.25, groove_z + groove_d + 0.25]]);
    }
}
module pry_notch(v, x) {             // a gap between flange and body edge for a screwdriver tip
    translate([x - 3, bd(v) - 1.4, -skirt - 0.8]) cube([6, 3, 0.81]);
}

module plate_shelf() {
    B = sh_bw; Dd = sh_bd; cx = B / 2;
    difference() {
        union() {
            plate_base("shelf");
            // XIAO tray: front wall with a lip over the board's front edge, side walls, rails under the PCB edges
            translate([cx - 10.2, y_zone, 0]) cube([20.4, 1.0, 3.4]);
            translate([cx - xiao_w / 2, y_zone + 0.99, 1.5 + xiao_t + 0.1]) cube([xiao_w, 0.3 + xiao_front_lip + 0.01, 0.8]);
            mirror_cx(B) {
                translate([cx - 10.2, y_zone, 0]) cube([1.0, Dd - w - y_zone - 0.2, 3.1]);
                translate([cx - 8.9, sh_b0, 0]) cube([1.0, xiao_l, 1.5]);
            }
            // fills the USB notch below the plug, from the flange up
            translate([cx - 4.6, Dd - w - plate_tol - 0.01, -skirt - 0.01]) cube([9.2, w + plate_tol - 0.1, sh_zusb - 1.4 + skirt]);
        }
        // notches in the rails and tray walls at the wired pads (the USB-C end of the board is at the back, +y)
        for (p = xiao_wired) {
            s = wired_side(p, "shelf");
            y = sh_b0 + xiao_l - pin_from_usb(p[1]);
            translate([s > 0 ? cx + 7.6 : cx - 10.6, y - notch_len / 2, 0.01]) cube([3.0, notch_len, 3.5]);
        }
        pry_notch("shelf", cx + 10);
        for (dx = [-2.5, 0, 2.5]) translate([cx + dx - 0.7, sh_b0 + 2, -P - 1]) cube([1.4, xiao_l - 4, P + 2]);   // intake vents
        for (x = [8, B - 8]) for (y = [9, Dd - 9]) translate([x, y, -P - 0.01]) cylinder(d = 8.4, h = 0.8);   // rubber feet
    }
}

// collar: top at z = 0 (the plate's underside), hangs down collar_len. V-grooves for the detent, then the retention lip.
module collar() {
    difference() {
        union() {
            translate([0, 0, -groove_len]) linear_extrude(groove_len + 0.01) difference() {
                circle(r_c, $fn = 96);
                for (i = [0:det_n - 1]) rotate(i * 360 / det_n)
                    translate([r_c, 0]) polygon([[0.3, -(det_d + 0.3)], [-det_d, 0], [0.3, det_d + 0.3]]);
            }
            rotate_extrude($fn = 96) polygon([
                [collar_id / 2, -groove_len + 0.01], [r_c, -groove_len + 0.01],
                [r_c + lip, -groove_len - lip], [r_c, -groove_len - 2 * lip],          // lip, 45-degree both faces
                [r_c, -collar_len + 0.5], [r_c - 0.5, -collar_len], [collar_id / 2, -collar_len]]);   // lead-in
        }
        translate([0, 0, -collar_len - 1]) cylinder(d = collar_id, h = collar_len + 2);
    }
}

module plate_wall() {
    B = wl_bw; Dd = wl_bd; cx = B / 2;
    difference() {
        union() {
            plate_base("wall");
            translate([cx, wl_yusb, -P]) collar();
        }
        translate([cx, wl_yusb, -P - 1]) rslot(13, 8.5, P + 2);    // USB-C plug opening
        pry_notch("wall", cx);
    }
}

// ---------------------------------------------------------------- wall bracket (wall at y = 0, shelf top at z = 0, pivot at (0, pivot_off))
module shelf_2d() {
    difference() {
        hull() { translate([-bp_w / 2, 0]) square([bp_w, bp_t]); translate([0, pivot_off]) circle(r_shelf, $fn = 96); }
        translate([0, pivot_off]) {
            circle(r_hole, $fn = 96);
            for (m = [0, 1]) mirror([m, 0]) {
                a1 = finger_span / 2; gap = 1.0 / r_hole * 180 / PI;
                sector(r_hole + finger_t, r_hole + finger_t + finger_slot, -a1, a1 + gap);   // behind the finger
                sector(r_hole - 0.5, r_hole + finger_t + 0.01, a1, a1 + gap);              // frees its front end
            }
        }
    }
}
module detent_teeth() {              // V-teeth near the free ends of the fingers
    translate([0, pivot_off, -shelf_t]) linear_extrude(shelf_t) for (m = [0, 1]) mirror([m, 0]) {
        a = finger_span / 2 - 9; hw = (r_hole + 0.3 - r_tip) / r_hole * 180 / PI;
        polygon([[(r_hole + 0.3) * cos(a - hw), (r_hole + 0.3) * sin(a - hw)], [r_tip * cos(a), r_tip * sin(a)],
                 [(r_hole + 0.3) * cos(a + hw), (r_hole + 0.3) * sin(a + hw)]]);
    }
}
// nail seat: origin at the centre of the head seat, +z along the nail (into the wall, 45 degrees down)
module nail_seat(x) translate([x, bp_t - nail_recess * 0.7071, nail_z - nail_recess * 0.7071]) rotate([135, 0, 0]) children();
module wall_bracket() {
    difference() {
        union() {
            translate([0, 0, -shelf_t]) linear_extrude(shelf_t) shelf_2d();
            detent_teeth();
            translate([0, bp_t, 0]) rotate([90, 0, 0]) linear_extrude(bp_t)          // back plate, rounded top corners
                translate([-bp_w / 2, -shelf_t]) offset(r = 4) offset(delta = -4) square([bp_w, bp_h + shelf_t]);
        }
        // lead-in round the collar hole (also chamfers the tooth tops)
        translate([0, pivot_off, -(r_hole + 0.6 - r_tip + 0.1) + 0.01]) cylinder(r1 = r_tip - 0.1, r2 = r_hole + 0.6, h = r_hole + 0.6 - r_tip + 0.1);
        for (sx = [-1, 1]) nail_seat(sx * nail_x) {
            cylinder(d = nail_d, h = 30, $fn = 24);
            translate([0, 0, -10]) cylinder(d = head_d, h = 10, $fn = 32);           // head pocket, open to the face
            cylinder(d1 = nail_d + 1.2, d2 = nail_d, h = 0.6, $fn = 24);             // lead-in for the nail tip
        }
    }
}

// ---------------------------------------------------------------- previews
module radar_dummy(B) color("darkgreen") translate([B / 2 - radar_w / 2, y_r0, 0]) cube([radar_w, radar_t, radar_h]);
module xiao_shelf_dummy() {
    color("royalblue") translate([sh_bw / 2 - xiao_w / 2, sh_b0, 1.5]) cube([xiao_w, xiao_l, xiao_t]);
    color("silver") translate([sh_bw / 2 - 4.45, sh_b0 + xiao_l + usb_overhang - 7.3, 1.5 + xiao_t]) cube([8.9, 7.3, 3.2]);
}
module xiao_wall_dummy() {
    color("royalblue") translate([wl_bw / 2 - xiao_w / 2, wl_yf, 0]) cube([xiao_w, xiao_t, xiao_l]);
    color("silver") translate([wl_bw / 2 - 4.45, wl_yf - 3.2, -usb_overhang]) cube([8.9, 3.2, 7.3]);
    for (p = xiao_wired) {           // solder blobs on the wired pads
        s = wired_side(p, "wall");
        color("gold") translate([wl_bw / 2 + s * (xiao_w / 2 - 0.4), wl_yf + xiao_t / 2, pin_from_usb(p[1])]) sphere(d = 1.6, $fn = 16);
    }
}
module mount_assembly(explode) {     // bracket + nails in box coordinates, box assembled on top
    translate([wl_bw / 2, wl_yusb + pivot_off, -P - explode]) mirror([0, 1, 0]) {
        color("burlywood") wall_bracket();
        for (sx = [-1, 1]) color("dimgray") nail_seat(sx * nail_x) {
            cylinder(d = 1.4, h = 28, $fn = 12); translate([0, 0, -0.5]) cylinder(d = 3.2, h = 0.5, $fn = 16);
        }
        if (explode == 0) color([0.8, 0.8, 0.8, 0.3]) translate([-40, -3, -40]) cube([80, 3, 110]);   // the wall
    }
}

if (part == "preview_shelf") {
    color([0.93, 0.93, 0.96, 0.45]) body("shelf");
    radar_dummy(sh_bw);
    xiao_shelf_dummy();
    color([0.75, 0.78, 0.85]) translate([0, 0, -14]) plate_shelf();
} else if (part == "preview_wall") {
    color([0.93, 0.93, 0.96, 0.45]) body("wall");
    radar_dummy(wl_bw);
    xiao_wall_dummy();
    color([0.75, 0.78, 0.85]) translate([0, 0, -12]) plate_wall();
    mount_assembly(28);
} else if (part == "preview_mount") {
    mount_assembly(0);
    color([0.93, 0.93, 0.96]) body("wall");
    color([0.75, 0.78, 0.85]) plate_wall();
} else if (part == "section_snap") {    // cut through the snap ridges, plate home
    intersection() {
        union() { color([0.93, 0.93, 0.96]) body("wall"); color([0.75, 0.78, 0.85]) plate_wall(); }
        translate([-5, cyl_c, -12]) cube([50, 0.4, 25]);
    }
} else if (part == "detail_fins") {     // the XIAO fins with the solder-blob notches, front wall removed
    intersection() { body("wall"); translate([-1, wl_yf - 3, -5]) cube([40, 10, 30]); }
    xiao_wall_dummy();
} else if (part == "detail_detent") {
    intersection() { wall_bracket(); translate([-30, 0, -shelf_t - 0.01]) cube([60, 60, shelf_t + 0.02]); }
    color([0.75, 0.78, 0.85]) translate([0, pivot_off, 0]) collar();
} else if (part == "body_shelf") {
    translate([0, 0, skirt]) body("shelf");
} else if (part == "body_wall") {
    translate([0, 0, skirt]) body("wall");
} else if (part == "plate_shelf") {
    translate([0, 0, P]) plate_shelf();
} else if (part == "plate_wall") {
    rotate([180, 0, 0]) plate_wall();
} else if (part == "wall_bracket") {
    translate([0, 0, shelf_t]) wall_bracket();
}
