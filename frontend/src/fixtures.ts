// Fixture library: top-down artwork for lights, fans and cameras, drawn live in plan feet around (0, 0).
// Every model is parametric (finish, glass, number of arms / bulbs / blades, ...) so one entry covers a family of fixtures.
// Orientation: "north" (-y) is the wall for wall-mounted fixtures; the caller rotates by the item's `rotate`.
import { nothing, svg, type SVGTemplateResult } from "lit";
import type { Pt } from "./types";

export interface Palette { name: string; base: string; edge: string; hi: string }

export const FINISHES: Record<string, Palette> = {
  orb: { name: "Oil-rubbed bronze", base: "#2b1d14", edge: "#6a4c33", hi: "#8d6a47" },
  brushed: { name: "Brushed nickel", base: "#a3a8ae", edge: "#d3d7db", hi: "#eef0f2" },
  stainless: { name: "Stainless", base: "#c4cad1", edge: "#eef1f4", hi: "#ffffff" },
  black: { name: "Matte black", base: "#121418", edge: "#4a525c", hi: "#6f7884" },
  white: { name: "White", base: "#eef0f3", edge: "#aeb7c2", hi: "#ffffff" },
  brass: { name: "Brass", base: "#a8843c", edge: "#dcc07a", hi: "#f4dfa6" },
};

export const GLASSES: Record<string, Palette> = {
  opal: { name: "Opal (off-white)", base: "#efe8d6", edge: "#fbf7ec", hi: "#fffdf6" },
  clear: { name: "Clear", base: "#d9e4ee", edge: "#f4f8fb", hi: "#ffffff" },
  seeded: { name: "Seeded / amber", base: "#e6c88c", edge: "#f6e3b6", hi: "#fff6dc" },
  white: { name: "White", base: "#f8f9fb", edge: "#cdd5de", hi: "#ffffff" },
};

export const BLADES: Record<string, Palette> = {
  walnut: { name: "Dark walnut", base: "#2b1c13", edge: "#6a4c33", hi: "#8d6a47" },
  oak: { name: "Light oak", base: "#9c7448", edge: "#c9a476", hi: "#e3c79e" },
  black: { name: "Black", base: "#0c0d10", edge: "#59616d", hi: "#7d8795" },
  white: { name: "White", base: "#e9edf1", edge: "#aab4c0", hi: "#ffffff" },
  brushed: { name: "Brushed nickel", base: "#a3a8ae", edge: "#d3d7db", hi: "#eef0f2" },
};

export const SHADES: Record<string, Palette> = {
  linen: { name: "Linen", base: "#ecddbc", edge: "#f8efd8", hi: "#dccaa2" },
  cream: { name: "Cream", base: "#f3e8cb", edge: "#fbf4e0", hi: "#e5d6ad" },
  white: { name: "White", base: "#f6f7f9", edge: "#ffffff", hi: "#e3e7ec" },
  grey: { name: "Grey", base: "#8f98a3", edge: "#c3cad3", hi: "#a9b1bb" },
  black: { name: "Black", base: "#1b1e23", edge: "#565f6b", hi: "#2c3138" },
};

export interface ParamDef {
  key: string; label: string; type: "int" | "select" | "number";
  min?: number; max?: number; step?: number; options?: [string, string][]; default: string | number;
}

export interface DrawOpts {
  size: number;                    // ft (diameter / width)
  on: boolean;
  color: string;                   // light colour when on
  level: number;                   // brightness 0..1
  finish: Palette;
  glass: Palette;
  p: Record<string, any>;          // model parameters (defaults filled in)
}

export interface FixtureModel {
  id: string; name: string; category: string; kind: "light" | "fan" | "camera" | "path";
  size: number; finish: string; glass?: string; glow: number;
  params?: ParamDef[];
  finishes?: string[];             // allowed finishes (default: all)
  usesGlass?: boolean;
  draw(o: DrawOpts): SVGTemplateResult;
  blades?(o: DrawOpts): SVGTemplateResult;   // fans: the part that spins
  box?(o: DrawOpts): number;                 // half-extent for thumbnails (default size * 0.6)
}

// ------------------------------------------------------------------------------------------------ drawing helpers
const C = (x: number, y: number, r: number, fill: string, stroke = "none", sw = 0, extra = "") =>
  svg`<circle cx=${x} cy=${y} r=${Math.max(r, 0.001)} fill=${fill} stroke=${stroke} stroke-width=${sw} class=${extra || nothing}></circle>`;
const P = (points: Pt[], fill: string, stroke = "none", sw = 0, extra = "") =>
  svg`<polygon points=${points.map((q) => `${q[0].toFixed(3)},${q[1].toFixed(3)}`).join(" ")} fill=${fill} stroke=${stroke}
    stroke-width=${sw} stroke-linejoin="round" class=${extra || nothing}></polygon>`;
const L = (a: Pt, b: Pt, stroke: string, sw: number, opacity = 1) =>
  svg`<line x1=${a[0]} y1=${a[1]} x2=${b[0]} y2=${b[1]} stroke=${stroke} stroke-width=${sw} stroke-linecap="round" opacity=${opacity}></line>`;
const R = (x: number, y: number, w: number, h: number, rx: number, fill: string, stroke = "none", sw = 0) =>
  svg`<rect x=${x} y=${y} width=${w} height=${h} rx=${rx} fill=${fill} stroke=${stroke} stroke-width=${sw}></rect>`;
const shadow = (r: number, dx = 0.03, dy = 0.045) => svg`<circle cx=${dx} cy=${dy} r=${r} fill="black" opacity="0.26"></circle>`;

/** Glass colours: the fixture's own glass when off, the light's colour when on. */
function lit(o: DrawOpts, g: Palette = o.glass): Palette {
  if (!o.on) return g;
  return { name: "", base: o.color, edge: "#fff8e1", hi: "#fffdf6" };
}

/** One globe / shade seen from below, used by vanities, chandeliers and pendants. */
function globe(o: DrawOpts, x: number, y: number, r: number, shape = "globe"): SVGTemplateResult {
  const g = lit(o);
  const f = o.finish;
  if (shape === "cone") {
    return svg`${C(x, y, r * 1.05, f.base, f.edge, r * 0.12)}${C(x, y, r * 0.62, g.base, g.edge, r * 0.08)}${C(x, y, r * 0.25, g.hi)}`;
  }
  if (shape === "candle") {
    return svg`${C(x, y, r * 0.75, f.base, f.edge, r * 0.12)}${C(x, y, r * 0.38, g.base, g.edge, r * 0.08)}`;
  }
  if (shape === "bell") {
    return svg`${C(x, y, r * 1.05, g.base, g.edge, r * 0.1)}${C(x, y, r * 0.7, g.hi, "none", 0)}${C(x, y, r * 0.28, f.base, f.edge, r * 0.08)}`;
  }
  return svg`${C(x + r * 0.15, y + r * 0.2, r * 1.12, "black", "none", 0, "shadow")}
    ${C(x, y, r * 1.18, f.base, f.edge, r * 0.1)}${C(x, y, r, g.base, g.edge, r * 0.09)}
    ${C(x, y, r * 0.66, o.on ? g.hi : mix(g.base, "#000", 0.06))}${C(x - r * 0.25, y - r * 0.25, r * 0.22, g.hi)}`;
}

/** True for finishes too dark to see on a dark floor (bronze, black). */
export function isDark(c: string): boolean {
  const v = hex(c);
  return !!v && 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] < 90;
}

export function mix(a: string, b: string, t: number): string {
  const pa = hex(a), pb = hex(b);
  if (!pa || !pb) return a;
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * t));
  return `rgb(${c.join(",")})`;
}
function hex(c: string): number[] | undefined {
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  const r = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/i.exec(c);
  return r ? [Number(r[1]), Number(r[2]), Number(r[3])] : undefined;
}

const shapeParam: ParamDef = { key: "shape", label: "Glass shape", type: "select", default: "globe",
  options: [["globe", "Globe"], ["cone", "Cone / shade"], ["bell", "Bell"], ["candle", "Candle"]] };

// ------------------------------------------------------------------------------------------------ models
const M: FixtureModel[] = [
  // ---------------------------------------------------------------- ceiling
  {
    id: "recessed", name: "Recessed can", category: "Ceiling", kind: "light", size: 0.53, finish: "white", glow: 4.5,
    draw: (o) => {
      const r = o.size / 2, g = lit(o, GLASSES.seeded);
      return svg`${shadow(r)}${C(0, 0, r, o.finish.base, o.finish.edge, r * 0.12)}${C(0, 0, r * 0.68, g.base, o.on ? g.edge : "#c9a24a", r * 0.06)}
        ${C(-r * 0.15, -r * 0.15, r * 0.2, "#fffbe9")}`;
    },
  },
  {
    id: "recessed_square", name: "Square recessed / wafer", category: "Ceiling", kind: "light", size: 0.55, finish: "white", glow: 4.5,
    draw: (o) => {
      const r = o.size / 2, g = lit(o, GLASSES.white);
      return svg`${R(-r, -r, 2 * r, 2 * r, r * 0.12, o.finish.base, o.finish.edge, r * 0.1)}${R(-r * 0.7, -r * 0.7, r * 1.4, r * 1.4, r * 0.08, g.base, g.edge, r * 0.05)}`;
    },
  },
  {
    id: "dome", name: "Flush dome", category: "Ceiling", kind: "light", size: 0.98, finish: "orb", glass: "opal", glow: 6, usesGlass: true,
    draw: (o) => {
      const r = o.size / 2, g = lit(o);
      return svg`${shadow(r + 0.02)}${C(0, 0, r, o.finish.base, o.finish.edge, r * 0.05)}${C(0, 0, r * 0.86, g.base, g.edge, r * 0.04)}
        ${C(0, 0, r * 0.58, o.on ? g.hi : mix(g.base, "#000", 0.06))}
        ${C(0, 0, r * 0.1, o.finish.base, o.finish.edge, r * 0.03)}${C(-r * 0.22, -r * 0.22, r * 0.17, g.hi)}`;
    },
  },
  {
    id: "drum", name: "Drum flush mount", category: "Ceiling", kind: "light", size: 1.2, finish: "brushed", glow: 6,
    params: [{ key: "shade", label: "Shade", type: "select", default: "linen", options: Object.entries(SHADES).map(([k, v]) => [k, v.name]) }],
    draw: (o) => {
      const r = o.size / 2, s = SHADES[o.p.shade] ?? SHADES.linen;
      const inner = o.on ? o.color : s.hi;
      return svg`${shadow(r)}${C(0, 0, r, s.base, s.edge, r * 0.05)}${C(0, 0, r * 0.84, inner, o.finish.edge, r * 0.04)}
        ${C(0, 0, r * 0.12, o.finish.base, o.finish.edge, r * 0.03)}`;
    },
  },
  {
    id: "semi_flush", name: "Semi-flush bowl", category: "Ceiling", kind: "light", size: 1.1, finish: "orb", glass: "opal", glow: 6, usesGlass: true,
    draw: (o) => {
      const r = o.size / 2, g = lit(o);
      return svg`${shadow(r)}${C(0, 0, r, g.base, g.edge, r * 0.05)}${C(0, 0, r * 0.7, o.on ? g.hi : g.base, "none", 0)}
        ${[0, 120, 240].map((a) => { const t = (a * Math.PI) / 180; return L([0, 0], [Math.cos(t) * r * 0.95, Math.sin(t) * r * 0.95], o.finish.base, r * 0.06); })}
        ${C(0, 0, r * 0.18, o.finish.base, o.finish.edge, r * 0.04)}`;
    },
  },
  {
    id: "spot", name: "Spot / gimbal", category: "Ceiling", kind: "light", size: 0.45, finish: "black", glow: 4,
    draw: (o) => {
      const r = o.size / 2, g = lit(o, GLASSES.clear);
      return svg`${C(0, 0, r, o.finish.base, o.finish.edge, r * 0.1)}${C(0, r * 0.15, r * 0.55, g.base, g.edge, r * 0.06)}`;
    },
  },
  {
    id: "bulb", name: "Bare bulb", category: "Ceiling", kind: "light", size: 0.4, finish: "black", glass: "clear", glow: 4, usesGlass: true,
    draw: (o) => {
      const r = o.size / 2, g = lit(o);
      return svg`${C(0, 0, r, g.base, g.edge, r * 0.08)}${C(0, 0, r * 0.35, o.finish.base, o.finish.edge, r * 0.06)}${C(-r * 0.3, -r * 0.3, r * 0.18, g.hi)}`;
    },
  },
  // ---------------------------------------------------------------- pendants & chandeliers
  {
    id: "pendant_simple", name: "Pendant (outline)", category: "Pendants & chandeliers", kind: "light", size: 0.66, finish: "white", glow: 5,
    draw: (o) => {
      const r = o.size / 2;
      return svg`${C(0, 0, r, o.on ? o.color : "rgba(255,255,255,0.55)")}
        <circle r=${r} fill="none" stroke="#fff" stroke-width=${r * 0.08} stroke-dasharray=${`${r * 0.3} ${r * 0.2}`}></circle>${C(0, 0, r * 0.2, "#3a424d")}`;
    },
  },
  {
    id: "pendant_globe", name: "Globe pendant", category: "Pendants & chandeliers", kind: "light", size: 0.9, finish: "orb", glass: "opal", glow: 5, usesGlass: true,
    draw: (o) => { const r = o.size / 2; return svg`${globe(o, 0, 0, r / 1.18)}`; },
  },
  {
    id: "pendant_dome", name: "Metal dome pendant", category: "Pendants & chandeliers", kind: "light", size: 1.1, finish: "black", glow: 5,
    draw: (o) => {
      const r = o.size / 2;
      return svg`${shadow(r)}${o.on ? C(0, 0, r * 1.04, o.color, "none", 0) : nothing}${C(0, 0, r * 0.97, o.finish.base, o.finish.edge, r * 0.04)}
        ${C(0, 0, r * 0.6, "none", o.finish.hi, r * 0.03)}${C(0, 0, r * 0.14, o.finish.base, o.finish.edge, r * 0.04)}`;
    },
  },
  {
    id: "ramsele", name: "IKEA RAMSELE (faceted)", category: "Pendants & chandeliers", kind: "light", size: 1.42, finish: "white", glow: 6,
    draw: (o) => {
      const r = o.size / 2;
      const ring = (rr: number, a0: number): Pt[] => [0, 1, 2, 3, 4].map((k) => [rr * Math.cos(((a0 + 72 * k) * Math.PI) / 180), rr * Math.sin(((a0 + 72 * k) * Math.PI) / 180)]);
      const p1 = ring(r * 0.38, -90), p2 = ring(r * 0.7, -54), p3 = ring(r * 0.985, -90);
      const face = o.on ? o.color : "#f8f9fb", lines = o.on ? "#fff3d6" : "#c3ccd6";
      const edges: [Pt, Pt][] = [];
      for (let k = 0; k < 5; k++) edges.push([p1[k], p2[k]], [p1[(k + 1) % 5], p2[k]], [p2[k], p3[k]], [p2[k], p3[(k + 1) % 5]]);
      return svg`${shadow(r, 0.05, 0.07)}${C(0, 0, r, face, "#cdd5de", r * 0.04)}${P(p1, o.on ? "#fffdf6" : "#ffffff", "#b9c3ce", r * 0.03)}
        ${edges.map(([a, b]) => L(a, b, lines, r * 0.03))}${C(0, 0, r * 0.1, "#e8edf3", "#9aa6b4", r * 0.02)}`;
    },
  },
  {
    id: "chandelier", name: "Chandelier", category: "Pendants & chandeliers", kind: "light", size: 2.6, finish: "orb", glass: "opal", glow: 8, usesGlass: true,
    params: [
      { key: "arms", label: "Lights", type: "int", min: 3, max: 12, default: 5 }, shapeParam,
      { key: "hoop", label: "Ring", type: "select", default: "yes", options: [["yes", "Ring"], ["no", "Arms only"]] },
    ],
    draw: (o) => {
      const n = Math.max(3, Math.min(12, Number(o.p.arms) || 5));
      const gr = Math.min(0.21 * (o.size / 2.6) * 1.25, (Math.PI * o.size * 0.4) / n / 2.6);
      const R0 = o.size / 2 - gr * 1.25;
      const f = o.finish;
      const angs = [...Array(n).keys()].map((k) => ((30 + (360 * k) / n) * Math.PI) / 180);
      // a contrasting outline under the frame keeps dark finishes visible on dark floors when the light is off
      const halo = isDark(f.base) ? "rgba(243,232,203,0.55)" : "rgba(10,12,16,0.55)";
      const arm = (a: number, color: string, w: number, op = 1) =>
        L([0.16 * Math.cos(a), 0.16 * Math.sin(a)], [R0 * Math.cos(a), R0 * Math.sin(a)], color, w, op);
      const ring = (color: string, w: number) => svg`<circle r=${R0 * 0.62} fill="none" stroke=${color} stroke-width=${w}></circle>`;
      return svg`${o.p.hoop !== "no" ? ring(halo, o.size * 0.05) : nothing}${angs.map((a) => arm(a, halo, o.size * 0.05))}
        ${o.p.hoop !== "no" ? svg`${ring(f.hi, o.size * 0.03)}${ring(f.base, o.size * 0.016)}` : nothing}
        ${angs.map((a) => svg`${arm(a, f.hi, o.size * 0.03)}${arm(a, f.base, o.size * 0.016)}`)}
        ${angs.map((a) => globe(o, R0 * Math.cos(a), R0 * Math.sin(a), gr, o.p.shape))}
        ${C(0, 0, o.size * 0.09, halo)}${C(0, 0, o.size * 0.077, f.base, f.hi, o.size * 0.012)}${C(0, 0, o.size * 0.04, f.edge)}`;
    },
  },
  // ---------------------------------------------------------------- vanity
  {
    id: "vanity", name: "Vanity bar", category: "Vanity", kind: "light", size: 1.37, finish: "orb", glass: "opal", glow: 4, usesGlass: true,
    params: [{ key: "bulbs", label: "Lights", type: "int", min: 1, max: 6, default: 2 }, shapeParam],
    draw: (o) => {
      const n = Math.max(1, Math.min(6, Number(o.p.bulbs) || 2));
      const gr = Math.min(0.21, (o.size / n) * 0.34);
      const half = o.size / 2;
      const xs = n === 1 ? [0] : [...Array(n).keys()].map((i) => -half + 0.2 + ((o.size - 0.4) * i) / (n - 1));
      const wy = -0.33, gy = wy + 0.4;
      return svg`${R(-half, wy - 0.05, o.size, 0.1, 0.03, o.finish.base, o.finish.edge, 0.02)}
        ${L([-half + 0.12, wy + 0.04], [half - 0.12, wy + 0.04], o.finish.hi, 0.012, 0.8)}
        ${xs.map((x) => svg`${L([x, wy + 0.05], [x, gy], o.finish.edge, 0.07)}${L([x, wy + 0.05], [x, gy], o.finish.base, 0.035)}`)}
        ${xs.map((x) => globe(o, x, gy, gr, o.p.shape))}`;
    },
    box: (o) => Math.max(o.size * 0.6, 0.6),
  },
  // ---------------------------------------------------------------- fans
  {
    id: "fan", name: "Ceiling fan", category: "Fans", kind: "fan", size: 4.25, finish: "orb", glass: "opal", glow: 7, usesGlass: true,
    params: [
      { key: "blades", label: "Blades", type: "int", min: 3, max: 8, default: 5 },
      { key: "blade_finish", label: "Blade finish", type: "select", default: "walnut", options: Object.entries(BLADES).map(([k, v]) => [k, v.name]) },
      { key: "light_kit", label: "Light kit", type: "select", default: "yes", options: [["yes", "Light kit"], ["no", "No light"]] },
    ],
    blades: (o) => {
      const n = Math.max(3, Math.min(8, Number(o.p.blades) || 5));
      const b = BLADES[o.p.blade_finish] ?? BLADES.walnut;
      const Rb = Math.max(1.4, o.size / 2);
      return svg`${[...Array(n).keys()].map((k) => {
        const a = ((k * (360 / n) + 18) * Math.PI) / 180;
        const u: Pt = [Math.cos(a), Math.sin(a)], v: Pt = [-u[1], u[0]];
        const w0 = 0.13, w1 = n > 5 ? 0.17 : 0.21;
        const pts: Pt[] = [[0.4 * u[0] + w0 * v[0], 0.4 * u[1] + w0 * v[1]], [Rb * u[0] + w1 * v[0], Rb * u[1] + w1 * v[1]],
          [Rb * u[0] - w1 * v[0], Rb * u[1] - w1 * v[1]], [0.4 * u[0] - w0 * v[0], 0.4 * u[1] - w0 * v[1]]];
        return svg`${P(pts, b.base, b.edge, 0.035, "blade")}${L([0.5 * u[0], 0.5 * u[1]], [(Rb - 0.12) * u[0], (Rb - 0.12) * u[1]], b.hi, 0.02, 0.55)}`;
      })}`;
    },
    draw: (o) => {
      const g = lit(o);
      const f = o.finish;
      return svg`${shadow(0.42)}${C(0, 0, 0.4, f.base, f.edge, 0.035)}${C(0, 0, 0.34, "none", f.hi, 0.02)}
        ${o.p.light_kit !== "no" ? svg`${C(0, 0, 0.27, g.base, g.edge, 0.03)}${C(0, 0, 0.18, o.on ? g.hi : "#e2d9c0")}${C(-0.06, -0.06, 0.05, g.hi)}` : C(0, 0, 0.12, f.edge)}`;
    },
    box: (o) => o.size * 0.55,
  },
  // ---------------------------------------------------------------- lamps
  {
    id: "table_lamp", name: "Table lamp", category: "Lamps", kind: "light", size: 0.64, finish: "brass", glow: 4.5,
    params: [{ key: "shade", label: "Shade", type: "select", default: "cream", options: Object.entries(SHADES).map(([k, v]) => [k, v.name]) }],
    draw: (o) => {
      const r = o.size / 2, s = SHADES[o.p.shade] ?? SHADES.cream;
      return svg`${shadow(r, 0.025, 0.035)}${C(0, 0, r, s.base, s.edge, r * 0.09)}${C(0, 0, r * 0.66, o.on ? o.color : s.hi)}
        ${C(0, 0, r * 0.2, o.on ? "#fffaf0" : o.finish.base, o.finish.edge, r * 0.04)}`;
    },
  },
  {
    id: "sphere_lamp", name: "Sphere lamp", category: "Lamps", kind: "light", size: 0.72, finish: "white", glass: "opal", glow: 4.5, usesGlass: true,
    draw: (o) => {
      const r = o.size / 2, g = lit(o);
      return svg`${shadow(r, 0.04, 0.05)}${C(0, 0, r, g.base, g.edge, r * 0.08)}${C(0, 0, r * 0.78, o.on ? g.hi : mix(g.base, "#000", 0.05))}
        ${C(0, 0, r * 0.5, g.base)}${C(-r * 0.28, -r * 0.28, r * 0.2, g.hi)}`;
    },
  },
  {
    id: "floor_lamp", name: "Floor lamp", category: "Lamps", kind: "light", size: 1.3, finish: "black", glow: 5,
    params: [{ key: "shade", label: "Shade", type: "select", default: "linen", options: Object.entries(SHADES).map(([k, v]) => [k, v.name]) }],
    draw: (o) => {
      const r = o.size / 2, s = SHADES[o.p.shade] ?? SHADES.linen;
      return svg`${shadow(r)}${C(0, 0, r, s.base, s.edge, r * 0.06)}${C(0, 0, r * 0.72, o.on ? o.color : s.hi)}${C(0, 0, r * 0.12, o.finish.base, o.finish.edge, r * 0.03)}`;
    },
  },
  {
    id: "arc_lamp", name: "Boom / arc floor lamp", category: "Lamps", kind: "light", size: 1.42, finish: "black", glow: 5,
    params: [
      { key: "shade", label: "Shade", type: "select", default: "linen", options: Object.entries(SHADES).map(([k, v]) => [k, v.name]) },
      { key: "reach", label: "Arm reach ft (shade to pole)", type: "number", min: 0, max: 12, step: 0.25, default: 6 },
      { key: "angle", label: "Arm direction ° (from shade to base)", type: "number", min: 0, max: 359, step: 1, default: 118 },
      { key: "base", label: "Base diameter ft", type: "number", min: 0.5, max: 3, step: 0.05, default: 1.58 },
    ],
    draw: (o) => {
      const r = o.size / 2, s = SHADES[o.p.shade] ?? SHADES.linen;
      const reach = Number(o.p.reach) || 0;
      const a = ((Number(o.p.angle) || 0) * Math.PI) / 180;
      const pole: Pt = [Math.sin(a) * reach, -Math.cos(a) * reach];
      const br = (Number(o.p.base) || 1.58) / 2;
      // the pole rises from the far edge of the weighted base
      const bc: Pt = [pole[0] - Math.sin(a) * (br - 0.25), pole[1] + Math.cos(a) * (br - 0.25)];
      // the weighted base sits under the sofa / chaise: only a dotted outline, so the furniture stays visible
      return svg`<circle cx=${bc[0]} cy=${bc[1]} r=${br} fill="none" stroke="#d6dde6" stroke-width="0.035"
          stroke-dasharray="0.04 0.09"></circle>
        ${L(pole, [0, 0], "#f1e6cf", 0.1, 0.5)}${L(pole, [0, 0], o.finish.base, 0.055)}
        ${C(pole[0], pole[1], 0.12, o.finish.base, "#d6dde6", 0.03)}
        <circle r=${r} fill=${s.base} fill-opacity="0.85" stroke=${s.edge} stroke-width=${r * 0.05}></circle>
        ${C(0, 0, r * 0.74, o.on ? o.color : s.hi)}${C(0, 0, 0.13, "#fff6dc")}`;
    },
    box: (o) => Math.max(o.size, (Number(o.p.reach) || 0) + (Number(o.p.base) || 1.6) / 2 + 0.3),
  },
  // ---------------------------------------------------------------- outdoor
  {
    id: "lantern", name: "Wall lantern", category: "Outdoor", kind: "light", size: 0.5, finish: "orb", glass: "opal", glow: 6, usesGlass: true,
    draw: (o) => {
      const w = o.size, g = lit(o), f = o.finish;
      return svg`${R(-w / 2, -0.33, w, 0.09, 0.02, f.base, f.edge, 0.025)}${R(-w * 0.4, -0.24, w * 0.8, 0.55, 0.05, f.base, f.edge, 0.03)}
        ${R(-w * 0.28, -0.18, w * 0.56, 0.43, 0.04, g.base, g.edge, 0.025)}${L([0, -0.16], [0, 0.23], o.on ? g.hi : "#e2d9c0", 0.02)}`;
    },
  },
  {
    id: "wall_sconce", name: "Up/down wall sconce", category: "Outdoor", kind: "light", size: 0.45, finish: "black", glow: 4,
    draw: (o) => {
      const w = o.size, f = o.finish;
      return svg`${R(-w / 2, -0.3, w, 0.08, 0.02, f.base, f.edge, 0.02)}${R(-w * 0.32, -0.22, w * 0.64, 0.34, 0.12, f.base, f.edge, 0.03)}
        ${o.on ? svg`${C(0, -0.05, w * 0.18, o.color)}` : C(0, -0.05, w * 0.12, f.hi)}`;
    },
  },
  {
    id: "flood", name: "Flood light", category: "Outdoor", kind: "light", size: 1.05, finish: "black", glow: 11,
    params: [{ key: "heads", label: "Heads", type: "int", min: 1, max: 3, default: 2 }],
    draw: (o) => {
      const n = Math.max(1, Math.min(3, Number(o.p.heads) || 2));
      const dirs = [[-90], [-90, 180], [-90, 180, -135]][n - 1];
      const f = o.finish, lens = o.on ? o.color : "#c4d3e2";
      const k = o.size / 1.05;
      return svg`${dirs.map((d) => {
        const a = (d * Math.PI) / 180, u: Pt = [Math.cos(a), Math.sin(a)], v: Pt = [-u[1], u[0]];
        const hc: Pt = [0.58 * k * u[0], 0.58 * k * u[1]];
        const rect = (c: Pt, l: number, w: number): Pt[] => [[c[0] + u[0] * l / 2 + v[0] * w / 2, c[1] + u[1] * l / 2 + v[1] * w / 2],
          [c[0] + u[0] * l / 2 - v[0] * w / 2, c[1] + u[1] * l / 2 - v[1] * w / 2], [c[0] - u[0] * l / 2 - v[0] * w / 2, c[1] - u[1] * l / 2 - v[1] * w / 2],
          [c[0] - u[0] * l / 2 + v[0] * w / 2, c[1] - u[1] * l / 2 + v[1] * w / 2]];
        return svg`${L([0, 0], [0.34 * k * u[0], 0.34 * k * u[1]], f.base, 0.07 * k)}${P(rect(hc, 0.5 * k, 0.36 * k), f.base, f.edge, 0.03)}
          ${P(rect([hc[0] + 0.21 * k * u[0], hc[1] + 0.21 * k * u[1]], 0.07 * k, 0.3 * k), lens)}`;
      })}${C(0, 0, 0.17 * k, f.base, f.edge, 0.035)}${C(0, 0, 0.06 * k, f.edge)}`;
    },
    box: (o) => o.size * 0.9,
  },
  // ---------------------------------------------------------------- strings & strips (drawn along a path)
  { id: "string_market", name: "Market string lights", category: "Strings & strips", kind: "path", size: 0.21, finish: "black", glass: "seeded", glow: 2.2,
    usesGlass: true, params: [{ key: "spacing", label: "Bulb spacing ft", type: "number", min: 0.3, max: 5, step: 0.1, default: 1.6 }],
    draw: (o) => thumbPath(o) },
  { id: "string_fairy", name: "Fairy lights", category: "Strings & strips", kind: "path", size: 0.08, finish: "black", glass: "clear", glow: 1.2,
    params: [{ key: "spacing", label: "Bulb spacing ft", type: "number", min: 0.1, max: 2, step: 0.05, default: 0.35 }],
    draw: (o) => thumbPath(o) },
  { id: "led_strip", name: "LED strip / under-cabinet", category: "Strings & strips", kind: "path", size: 0.1, finish: "white", glow: 1.4,
    draw: (o) => thumbPath(o) },
  // ---------------------------------------------------------------- cameras (forward = -y; rotated by the sensor heading)
  {
    id: "cam_bullet", name: "Bullet camera", category: "Cameras", kind: "camera", size: 0.6, finish: "white", glow: 0,
    finishes: ["white", "black"],
    draw: (o) => {
      const f = o.finish;
      return svg`${R(-0.17, 0.12, 0.34, 0.1, 0.02, f.base, f.edge, 0.025)}${L([0, 0.12], [0, 0.02], f.edge, 0.06)}
        ${R(-0.12, -0.42, 0.24, 0.48, 0.07, f.base, f.edge, 0.03)}${R(-0.13, -0.47, 0.26, 0.12, 0.03, "#5b6470", "none", 0)}
        ${R(-0.08, -0.47, 0.16, 0.05, 0.02, "#0f1318")}`;
    },
  },
  {
    id: "cam_turret", name: "Turret / eyeball camera", category: "Cameras", kind: "camera", size: 0.55, finish: "white", glow: 0, finishes: ["white", "black"],
    draw: (o) => svg`${C(0, 0, 0.26, o.finish.base, o.finish.edge, 0.03)}${C(0, -0.06, 0.15, "#2b323c", "#59636f", 0.02)}${C(0, -0.1, 0.06, "#0f1318")}`,
  },
  {
    id: "cam_dome", name: "Dome camera", category: "Cameras", kind: "camera", size: 0.6, finish: "white", glow: 0, finishes: ["white", "black"],
    draw: (o) => svg`${C(0, 0, 0.29, o.finish.base, o.finish.edge, 0.03)}${C(0, 0, 0.2, "rgba(20,26,34,0.75)", "#8f9aa7", 0.02)}${C(0, -0.07, 0.06, "#0f1318", "#59636f", 0.015)}`,
  },
  {
    id: "cam_dual", name: "Dual-lens PTZ (TrackMix)", category: "Cameras", kind: "camera", size: 0.6, finish: "white", glow: 0, finishes: ["white", "black"],
    draw: (o) => svg`${R(-0.2, 0.08, 0.4, 0.12, 0.03, o.finish.base, o.finish.edge, 0.025)}${C(0, -0.08, 0.24, o.finish.base, o.finish.edge, 0.03)}
      ${R(-0.18, -0.3, 0.36, 0.12, 0.04, "#1a1f26", "#59636f", 0.015)}${C(-0.08, -0.25, 0.04, "#4b7bd8")}${C(0.08, -0.25, 0.04, "#4b7bd8")}`,
  },
  {
    id: "cam_doorbell", name: "Video doorbell", category: "Cameras", kind: "camera", size: 0.4, finish: "black", glow: 0, finishes: ["white", "black"],
    draw: (o) => svg`${R(-0.11, -0.08, 0.22, 0.16, 0.04, o.finish.base, o.finish.edge, 0.025)}${C(0, -0.11, 0.05, "#0f1318", "#59636f", 0.015)}
      ${C(0, 0.03, 0.035, "#4fc3f7")}`,
  },
  {
    id: "cam_indoor", name: "Indoor pan-tilt camera", category: "Cameras", kind: "camera", size: 0.5, finish: "white", glow: 0, finishes: ["white", "black"],
    draw: (o) => svg`${C(0, 0.04, 0.2, o.finish.base, o.finish.edge, 0.03)}${R(-0.15, -0.24, 0.3, 0.26, 0.09, o.finish.base, o.finish.edge, 0.03)}
      ${C(0, -0.2, 0.07, "#0f1318", "#59636f", 0.015)}`,
  },
];

function thumbPath(o: DrawOpts): SVGTemplateResult {
  const path: Pt[] = [[-0.9, -0.2], [0, 0.25], [0.9, -0.2]];
  return drawPath(o, path, M.find((m) => m.id === "string_market")!);
}

export function bulbSpacing(model: FixtureModel, p: Record<string, any>): number {
  return Math.max(0.08, Number(p.spacing) || (model.id === "string_fairy" ? 0.35 : model.id === "led_strip" ? 1.0 : 1.6));
}

/** Points every `spacing` ft along a polyline, the first half a spacing in (where the bulbs hang / glows go). */
export function pathBulbs(path: Pt[], spacing: number): Pt[] {
  const bulbs: Pt[] = [];
  let pos = spacing / 2;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (len > 0 && pos <= len && bulbs.length < 2000) {
      bulbs.push([a[0] + ((b[0] - a[0]) * pos) / len, a[1] + ((b[1] - a[1]) * pos) / len]);
      pos += spacing;
    }
    pos -= len;
  }
  return bulbs;
}

/** Bulbs (or a lit strip) along a polyline. Used for every `path` model. */
export function drawPath(o: DrawOpts, path: Pt[], model: FixtureModel): SVGTemplateResult {
  const pts = path.map((q) => `${q[0]},${q[1]}`).join(" ");
  if (model.id === "led_strip") {
    return svg`<polyline points=${pts} fill="none" stroke=${o.finish.base} stroke-width="0.16" stroke-linecap="round" stroke-linejoin="round"></polyline>
      <polyline points=${pts} fill="none" stroke=${o.on ? o.color : "#8c96a3"} stroke-width="0.07" stroke-linecap="round"
        stroke-linejoin="round" opacity=${o.on ? 1 : 0.6}></polyline>`;
  }
  const bulbs = pathBulbs(path, bulbSpacing(model, o.p));
  const r = model.id === "string_fairy" ? 0.045 : 0.105;
  const g = lit(o, model.id === "string_fairy" ? GLASSES.clear : GLASSES.seeded);
  return svg`<polyline points=${pts} fill="none" stroke="#7f8a97" stroke-width="0.03"></polyline>
    ${[path[0], path[path.length - 1]].map((h) => C(h[0], h[1], 0.07, "#aab4c1"))}
    ${bulbs.map((b) => svg`${o.on ? C(b[0], b[1], r * 2.4, o.color, "none", 0, "halo") : nothing}${C(b[0], b[1], r, g.base, o.on ? g.edge : "#d9ae52", r * 0.2)}`)}`;
}

export const MODELS: Record<string, FixtureModel> = Object.fromEntries(M.map((m) => [m.id, m]));
export const CATEGORIES = [...new Set(M.map((m) => m.category))];

/** The model an older plan item gets from its `style` (lights) or camera id. */
const LEGACY: Record<string, string> = {
  recessed: "recessed", flush: "dome", pendant: "pendant_simple", chandelier: "chandelier", vanity: "vanity", fan: "fan",
  lamp: "table_lamp", sconce: "lantern", flood: "flood", bulb: "bulb", string: "string_market",
};

export function modelFor(item: { model?: string; look?: string; style?: string; kind?: string; path?: unknown; id?: string }): FixtureModel {
  if (item.kind === "camera") {
    // cameras keep `model` for the hardware name (doorbell, trackmix, rlc811a ...); their look is `look`
    if (item.look && MODELS[item.look]?.kind === "camera") return MODELS[item.look];
    const s = `${item.model ?? ""} ${item.id ?? ""}`.toLowerCase();
    return MODELS[/doorbell/.test(s) ? "cam_doorbell" : /trackmix|dual|ptz/.test(s) ? "cam_dual" : /e1|indoor/.test(s) ? "cam_indoor"
      : /dome/.test(s) ? "cam_dome" : /turret|eyeball/.test(s) ? "cam_turret" : "cam_bullet"];
  }
  if (item.model && MODELS[item.model] && MODELS[item.model].kind !== "camera") return MODELS[item.model];
  if (item.path) return MODELS.string_market;
  return MODELS[LEGACY[item.style ?? ""] ?? "bulb"] ?? MODELS.bulb;
}

/** Model parameters with defaults applied. Legacy items keep their old look (6-light chandelier, 2-globe vanity). */
export function paramsFor(model: FixtureModel, item: Record<string, any>): Record<string, any> {
  const p: Record<string, any> = {};
  for (const d of model.params ?? []) p[d.key] = item[d.key] ?? d.default;
  if (!item.model && model.id === "chandelier" && item.arms === undefined) p.arms = 6;
  if (!item.model && model.id === "fan" && item.blade_finish === undefined && /bedroom$|patio/.test(item.id ?? "") && !/master/.test(item.id ?? "")) {
    p.blade_finish = "black";
  }
  return p;
}

export function finishFor(model: FixtureModel, item: Record<string, any>): Palette {
  let f = item.finish;
  if (!f && !item.model && model.id === "fan" && /bedroom$|patio/.test(item.id ?? "") && !/master/.test(item.id ?? "")) f = "black";
  return FINISHES[f ?? model.finish] ?? FINISHES[model.finish] ?? FINISHES.black;
}

export function glassFor(model: FixtureModel, item: Record<string, any>): Palette {
  return GLASSES[item.glass ?? model.glass ?? "opal"] ?? GLASSES.opal;
}

/** Default drawing size for an item (its own `size` when it has one). */
export function sizeFor(model: FixtureModel, item: Record<string, any>): number {
  const s = Number(item.size);
  return s > 0 ? s : model.size;
}
