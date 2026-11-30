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

const clampInt = (v: unknown, lo: number, hi: number, d: number): number => Math.max(lo, Math.min(hi, Math.round(Number(v)) || d));
const shadeParam = (d: string): ParamDef => ({ key: "shade", label: "Shade", type: "select", default: d,
  options: Object.entries(SHADES).map(([k, v]) => [k, v.name]) });
const bladeShapeParam: ParamDef = { key: "blade_shape", label: "Blade shape", type: "select", default: "paddle",
  options: [["paddle", "Paddle"], ["leaf", "Palm leaf"], ["propeller", "Propeller"], ["aero", "Long aerofoil"]] };
const bladeFinishParam = (d: string): ParamDef => ({ key: "blade_finish", label: "Blade finish", type: "select", default: d,
  options: Object.entries(BLADES).map(([k, v]) => [k, v.name]) });

/** n fan blades from radius hub to Rb. Paddle keeps the original fixed widths; the other shapes scale with the fan. */
function fanBlades(n: number, Rb: number, shape: string, b: Palette, hub = 0.4): SVGTemplateResult {
  const k = Math.max(0.25, Rb / 2.1);
  return svg`${[...Array(n).keys()].map((i) => {
    const a = ((i * (360 / n) + 18) * Math.PI) / 180;
    const u: Pt = [Math.cos(a), Math.sin(a)], v: Pt = [-u[1], u[0]];
    const at = (r: number, w: number): Pt => [r * u[0] + w * v[0], r * u[1] + w * v[1]];
    let pts: Pt[];
    if (shape === "leaf") {
      pts = [at(hub, 0.06 * k), at(hub + (Rb - hub) * 0.4, 0.3 * k), at(hub + (Rb - hub) * 0.78, 0.25 * k), at(Rb, 0),
        at(hub + (Rb - hub) * 0.78, -0.21 * k), at(hub + (Rb - hub) * 0.4, -0.26 * k), at(hub, -0.06 * k)];
    } else if (shape === "propeller") {
      pts = [at(hub, 0.12 * k), at(hub + (Rb - hub) * 0.5, 0.34 * k), at(hub + (Rb - hub) * 0.9, 0.22 * k), at(Rb, 0.02 * k),
        at(hub + (Rb - hub) * 0.88, -0.1 * k), at(hub + (Rb - hub) * 0.45, -0.09 * k), at(hub, -0.1 * k)];
    } else if (shape === "aero") {
      pts = [at(hub, 0.09 * k), at(Rb, 0.07 * k), at(Rb, -0.07 * k), at(hub, -0.09 * k)];
    } else {
      const w0 = 0.13, w1 = n > 5 ? 0.17 : 0.21;
      pts = [at(hub, w0), at(Rb, w1), at(Rb, -w1), at(hub, -w0)];
    }
    return svg`${P(pts, b.base, b.edge, Math.min(0.035, Rb * 0.03), "blade")}${L(at(hub + 0.1 * k, 0), at(Rb - 0.12 * k, 0), b.hi, Math.min(0.02, Rb * 0.02), 0.55)}`;
  })}`;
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
      bladeFinishParam("walnut"), bladeShapeParam,
      { key: "light_kit", label: "Light kit", type: "select", default: "yes", options: [["yes", "Light kit"], ["no", "No light"]] },
    ],
    blades: (o) => fanBlades(clampInt(o.p.blades, 3, 8, 5), Math.max(1.4, o.size / 2), String(o.p.blade_shape), BLADES[o.p.blade_finish] ?? BLADES.walnut),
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
  // ---------------------------------------------------------------- more ceiling
  {
    id: "track", name: "Track light", category: "Ceiling", kind: "light", size: 4, finish: "black", glow: 5,
    params: [{ key: "heads", label: "Heads", type: "int", min: 1, max: 8, default: 4 }],
    draw: (o) => {
      const n = clampInt(o.p.heads, 1, 8, 4), h = o.size / 2, f = o.finish, g = lit(o, GLASSES.clear);
      const xs = n === 1 ? [0] : [...Array(n).keys()].map((i) => -h + 0.3 + ((o.size - 0.6) * i) / (n - 1));
      return svg`${R(-h, -0.06, o.size, 0.12, 0.04, f.base, f.edge, 0.02)}
        ${xs.map((x, i) => { const dy = i % 2 ? 0.17 : -0.17; return svg`${L([x, 0], [x, dy], f.base, 0.07)}${C(x, dy, 0.14, f.base, f.edge, 0.025)}
          ${C(x, dy, 0.08, g.base, g.edge, 0.015)}`; })}`;
    },
    box: (o) => o.size * 0.55,
  },
  {
    id: "panel", name: "LED panel / troffer", category: "Ceiling", kind: "light", size: 2, finish: "white", glow: 6,
    params: [{ key: "depth", label: "Length ft", type: "number", min: 0.5, max: 8, step: 0.25, default: 4 }],
    draw: (o) => {
      const w = o.size, d = Number(o.p.depth) || 4, g = lit(o, GLASSES.white);
      return svg`${R(-w / 2 + 0.04, -d / 2 + 0.06, w, d, 0.05, "black")}${R(-w / 2, -d / 2, w, d, 0.05, o.finish.base, o.finish.edge, 0.04)}
        ${R(-w / 2 + 0.12, -d / 2 + 0.12, w - 0.24, d - 0.24, 0.03, g.base, g.edge, 0.02)}
        ${L([-w / 2 + 0.12, -d / 6], [w / 2 - 0.12, -d / 6], o.finish.edge, 0.025, 0.6)}${L([-w / 2 + 0.12, d / 6], [w / 2 - 0.12, d / 6], o.finish.edge, 0.025, 0.6)}`;
    },
    box: (o) => Math.max(o.size, Number(o.p.depth) || 4) * 0.6,
  },
  {
    id: "flush_crystal", name: "Crystal flush mount", category: "Ceiling", kind: "light", size: 1.3, finish: "brushed", glow: 6,
    draw: (o) => {
      const r = o.size / 2, c = o.on ? o.color : "#e8eef6";
      return svg`${shadow(r)}${C(0, 0, r, o.finish.base, o.finish.edge, r * 0.05)}
        ${[0.85, 0.65, 0.45].map((k, i) => svg`<circle r=${r * k} fill=${i % 2 ? "#ffffff" : c} fill-opacity=${o.on ? 0.9 : 0.75}
          stroke="#cfd9e4" stroke-width=${r * 0.03} stroke-dasharray=${`${r * 0.08} ${r * 0.05}`}></circle>`)}
        ${C(0, 0, r * 0.2, o.on ? "#fffdf6" : "#f5f8fb", "#b8c4d1", r * 0.03)}`;
    },
  },
  {
    id: "skylight", name: "Skylight / light tube", category: "Ceiling", kind: "light", size: 1.6, finish: "white", glow: 7,
    params: [{ key: "round", label: "Shape", type: "select", default: "square", options: [["square", "Square"], ["round", "Round (tube)"]] }],
    draw: (o) => {
      const r = o.size / 2, sky = o.on ? o.color : "#a9c7e3";
      return o.p.round === "round"
        ? svg`${C(0, 0, r, o.finish.base, o.finish.edge, r * 0.08)}${C(0, 0, r * 0.78, sky, "#e8f2fb", r * 0.04)}${C(-r * 0.25, -r * 0.25, r * 0.18, "#ffffff")}`
        : svg`${R(-r, -r, 2 * r, 2 * r, r * 0.06, o.finish.base, o.finish.edge, r * 0.06)}${R(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6, r * 0.04, sky, "#e8f2fb", r * 0.03)}
          ${L([-r * 0.8, r * 0.8], [r * 0.8, -r * 0.8], "#ffffff", r * 0.05, 0.6)}`;
    },
  },
  // ---------------------------------------------------------------- more pendants
  {
    id: "ring", name: "LED ring / halo", category: "Pendants & chandeliers", kind: "light", size: 2.2, finish: "black", glow: 7,
    params: [{ key: "rings", label: "Rings", type: "int", min: 1, max: 3, default: 1 }],
    draw: (o) => {
      const r = o.size / 2, n = clampInt(o.p.rings, 1, 3, 1), c = o.on ? o.color : "#dfe4ea";
      return svg`${[...Array(n).keys()].map((i) => { const rr = r * (1 - i * 0.28); return svg`<circle r=${rr} fill="none" stroke=${o.finish.base} stroke-width=${0.16}></circle>
        <circle r=${rr} fill="none" stroke=${c} stroke-width="0.08"></circle>`; })}
        ${[0, 120, 240].map((a) => { const t = (a * Math.PI) / 180; return C(r * Math.cos(t), r * Math.sin(t), 0.05, o.finish.edge); })}`;
    },
  },
  {
    id: "sputnik", name: "Sputnik chandelier", category: "Pendants & chandeliers", kind: "light", size: 2.6, finish: "brass", glass: "clear", glow: 8, usesGlass: true,
    params: [{ key: "arms", label: "Lights", type: "int", min: 6, max: 30, default: 12 }],
    draw: (o) => {
      const n = clampInt(o.p.arms, 6, 30, 12), r = o.size / 2, f = o.finish, g = lit(o);
      const arms = [...Array(n).keys()].map((i) => { const a = (i * 2.399963) % (2 * Math.PI); const rr = r * (0.55 + 0.4 * ((i * 7) % 5) / 4); return [rr * Math.cos(a), rr * Math.sin(a)] as Pt; });
      return svg`${arms.map((q) => L([0, 0], q, f.base, 0.035))}${arms.map((q) => svg`${C(q[0], q[1], 0.11, g.base, g.edge, 0.02)}${C(q[0] - 0.03, q[1] - 0.03, 0.03, g.hi)}`)}
        ${C(0, 0, 0.2, f.base, f.edge, 0.03)}`;
    },
  },
  {
    id: "cage_pendant", name: "Cage pendant", category: "Pendants & chandeliers", kind: "light", size: 0.8, finish: "black", glass: "seeded", glow: 5, usesGlass: true,
    draw: (o) => {
      const r = o.size / 2, f = o.finish, g = lit(o);
      return svg`${C(0, 0, r * 0.42, g.base, g.edge, r * 0.04)}${C(-r * 0.12, -r * 0.12, r * 0.1, g.hi)}
        <circle r=${r} fill="none" stroke=${f.base} stroke-width=${r * 0.08}></circle>
        ${[0, 45, 90, 135].map((a) => { const t = (a * Math.PI) / 180; return L([r * Math.cos(t), r * Math.sin(t)], [-r * Math.cos(t), -r * Math.sin(t)], f.base, r * 0.05); })}
        ${C(0, 0, r * 0.14, f.base, f.edge, r * 0.03)}`;
    },
  },
  {
    id: "lantern_pendant", name: "Lantern pendant", category: "Pendants & chandeliers", kind: "light", size: 1.4, finish: "black", glass: "clear", glow: 6, usesGlass: true,
    draw: (o) => {
      const r = o.size / 2, f = o.finish, g = lit(o);
      return svg`${shadow(r)}${R(-r, -r, 2 * r, 2 * r, r * 0.08, f.base, f.edge, r * 0.05)}${R(-r * 0.82, -r * 0.82, r * 1.64, r * 1.64, r * 0.04, g.base, g.edge, r * 0.03)}
        ${L([-r, 0], [r, 0], f.base, r * 0.07)}${L([0, -r], [0, r], f.base, r * 0.07)}${C(0, 0, r * 0.22, o.on ? g.hi : f.base, f.edge, r * 0.04)}`;
    },
  },
  {
    id: "drum_pendant", name: "Drum pendant", category: "Pendants & chandeliers", kind: "light", size: 2, finish: "brushed", glow: 7,
    params: [shadeParam("linen")],
    draw: (o) => {
      const r = o.size / 2, s = SHADES[o.p.shade] ?? SHADES.linen;
      return svg`${shadow(r)}${C(0, 0, r, s.base, s.edge, r * 0.04)}${C(0, 0, r * 0.9, o.on ? o.color : s.hi)}
        ${[0, 120, 240].map((a) => { const t = (a * Math.PI) / 180; return L([0, 0], [r * 0.9 * Math.cos(t), r * 0.9 * Math.sin(t)], o.finish.base, r * 0.03); })}
        ${C(0, 0, r * 0.12, o.finish.base, o.finish.edge, r * 0.03)}`;
    },
  },
  {
    id: "linear_pendant", name: "Linear / island pendants", category: "Pendants & chandeliers", kind: "light", size: 6, finish: "black", glass: "opal", glow: 6, usesGlass: true,
    params: [{ key: "count", label: "Pendants", type: "int", min: 1, max: 8, default: 3 },
      { key: "style", label: "Pendant", type: "select", default: "dome", options: [["dome", "Metal dome"], ["globe", "Globe"], ["bar", "One LED bar"]] }],
    draw: (o) => {
      const n = clampInt(o.p.count, 1, 8, 3), h = o.size / 2, f = o.finish;
      if (o.p.style === "bar") {
        return svg`${R(-h + 0.04, -0.13, o.size, 0.3, 0.12, "black")}${R(-h, -0.17, o.size, 0.3, 0.12, f.base, f.edge, 0.03)}
          ${R(-h + 0.1, -0.08, o.size - 0.2, 0.12, 0.06, o.on ? o.color : "#c9d0d8")}`;
      }
      const xs = n === 1 ? [0] : [...Array(n).keys()].map((i) => -h + 0.6 + ((o.size - 1.2) * i) / (n - 1));
      const rr = Math.min(0.55, (o.size / n) * 0.36);
      return svg`${L([-h, 0], [h, 0], f.base, 0.05, 0.6)}${xs.map((x) => o.p.style === "globe" ? globe(o, x, 0, rr / 1.18)
        : svg`${o.on ? C(x, 0, rr * 1.04, o.color) : nothing}${C(x, 0, rr * 0.97, f.base, f.edge, rr * 0.05)}${C(x, 0, rr * 0.14, f.base, f.edge, rr * 0.05)}`)}`;
    },
    box: (o) => o.size * 0.55,
  },
  {
    id: "cluster", name: "Multi-pendant cluster", category: "Pendants & chandeliers", kind: "light", size: 2.4, finish: "brass", glass: "opal", glow: 7, usesGlass: true,
    params: [{ key: "count", label: "Pendants", type: "int", min: 3, max: 15, default: 7 }, shapeParam],
    draw: (o) => {
      const n = clampInt(o.p.count, 3, 15, 7), r = o.size / 2, gr = Math.min(0.28, r / Math.sqrt(n) * 0.75);
      const pts: Pt[] = [...Array(n).keys()].map((i) => { const rr = (r - gr) * Math.sqrt((i + 0.5) / n), a = i * 2.399963; return [rr * Math.cos(a), rr * Math.sin(a)]; });
      return svg`${C(0, 0, 0.22, o.finish.base, o.finish.edge, 0.03)}${pts.map((q) => globe(o, q[0], q[1], gr, o.p.shape))}`;
    },
  },
  // ---------------------------------------------------------------- wall (indoor; 0 = wall to the north)
  {
    id: "sconce_shade", name: "Wall sconce with shade", category: "Wall", kind: "light", size: 0.7, finish: "brass", glow: 4,
    params: [shadeParam("linen")],
    draw: (o) => {
      const w = o.size, s = SHADES[o.p.shade] ?? SHADES.linen;
      return svg`${R(-0.09, -0.33, 0.18, 0.08, 0.02, o.finish.base, o.finish.edge, 0.02)}${L([0, -0.27], [0, -0.08], o.finish.base, 0.04)}
        <path d=${`M${-w / 2},-0.1 A${w / 2},${w / 2} 0 0 0 ${w / 2},-0.1 Z`} fill=${s.base} stroke=${s.edge} stroke-width="0.03"></path>
        <path d=${`M${-w * 0.36},-0.1 A${w * 0.36},${w * 0.36} 0 0 0 ${w * 0.36},-0.1 Z`} fill=${o.on ? o.color : s.hi}></path>`;
    },
  },
  {
    id: "sconce_cylinder", name: "Cylinder up/down sconce", category: "Wall", kind: "light", size: 0.4, finish: "white", glow: 4,
    draw: (o) => {
      const r = o.size / 2;
      return svg`${R(-r * 0.9, -0.33, r * 1.8, 0.07, 0.02, o.finish.base, o.finish.edge, 0.02)}${C(0, -0.33 + r + 0.04, r, o.finish.base, o.finish.edge, r * 0.1)}
        ${C(0, -0.33 + r + 0.04, r * 0.55, o.on ? o.color : "#c9d0d8")}`;
    },
  },
  {
    id: "swing_arm", name: "Swing-arm wall lamp", category: "Wall", kind: "light", size: 0.7, finish: "brass", glow: 4.5,
    params: [shadeParam("cream"), { key: "reach", label: "Arm reach ft", type: "number", min: 0.5, max: 3, step: 0.1, default: 1.4 }],
    draw: (o) => {
      const r = o.size / 2, s = SHADES[o.p.shade] ?? SHADES.cream, reach = Number(o.p.reach) || 1.4;
      return svg`${R(-0.1, -0.33, 0.2, 0.09, 0.02, o.finish.base, o.finish.edge, 0.02)}${L([0, -0.26], [0, -0.26 + reach], o.finish.base, 0.05)}
        ${C(0, -0.26 + reach, r, s.base, s.edge, r * 0.08)}${C(0, -0.26 + reach, r * 0.6, o.on ? o.color : s.hi)}`;
    },
    box: (o) => Math.max(o.size, Number(o.p.reach) || 1.4) * 0.8,
  },
  {
    id: "picture_light", name: "Picture light", category: "Wall", kind: "light", size: 1.5, finish: "brass", glow: 3,
    draw: (o) => {
      const w = o.size;
      return svg`${R(-0.06, -0.33, 0.12, 0.08, 0.02, o.finish.base, o.finish.edge, 0.02)}${L([0, -0.26], [0, -0.08], o.finish.base, 0.035)}
        ${R(-w / 2, -0.12, w, 0.13, 0.06, o.finish.base, o.finish.edge, 0.025)}${o.on ? R(-w / 2 + 0.05, -0.02, w - 0.1, 0.05, 0.02, o.color) : nothing}`;
    },
    box: (o) => o.size * 0.6,
  },
  {
    id: "mirror_light", name: "Backlit mirror", category: "Wall", kind: "light", size: 3, finish: "white", glow: 4,
    params: [{ key: "round", label: "Shape", type: "select", default: "rect", options: [["rect", "Rectangle"], ["round", "Round"]] }],
    draw: (o) => {
      const w = o.size, c = o.on ? o.color : "#8b97a5";
      return svg`${R(-w / 2, -0.33, w, 0.12, o.p.round === "round" ? 0.06 : 0.01, "#b8cbe0", c, 0.05)}
        ${o.on ? R(-w / 2 - 0.05, -0.21, w + 0.1, 0.04, 0.02, o.color) : nothing}`;
    },
    box: (o) => o.size * 0.6,
  },
  // ---------------------------------------------------------------- more lamps
  {
    id: "desk_lamp", name: "Desk / task lamp", category: "Lamps", kind: "light", size: 0.45, finish: "black", glow: 3.5,
    draw: (o) => {
      const f = o.finish, r = o.size / 2;
      return svg`${C(-0.35, 0.35, 0.2, f.base, f.edge, 0.025)}${L([-0.35, 0.35], [-0.1, -0.05], f.base, 0.05)}${L([-0.1, -0.05], [0, 0], f.base, 0.05)}
        ${C(0, 0, r, f.base, f.edge, r * 0.1)}${C(0, 0, r * 0.6, o.on ? o.color : "#c9d0d8")}`;
    },
    box: () => 0.7,
  },
  {
    id: "tripod_lamp", name: "Tripod floor lamp", category: "Lamps", kind: "light", size: 1.5, finish: "black", glow: 5,
    params: [shadeParam("white")],
    draw: (o) => {
      const r = o.size / 2, s = SHADES[o.p.shade] ?? SHADES.white, f = o.finish;
      const legs = [90, 210, 330].map((a) => { const t = (a * Math.PI) / 180; return [r * 1.15 * Math.cos(t), r * 1.15 * Math.sin(t)] as Pt; });
      return svg`${legs.map((q) => L([0, 0], q, f.base, 0.05))}${legs.map((q) => C(q[0], q[1], 0.05, f.edge))}
        <circle r=${r} fill=${s.base} fill-opacity="0.9" stroke=${s.edge} stroke-width=${r * 0.06}></circle>${C(0, 0, r * 0.7, o.on ? o.color : s.hi)}`;
    },
    box: (o) => o.size * 0.7,
  },
  {
    id: "torchiere", name: "Torchiere (uplight)", category: "Lamps", kind: "light", size: 1.2, finish: "brushed", glass: "opal", glow: 6, usesGlass: true,
    draw: (o) => {
      const r = o.size / 2, g = lit(o);
      return svg`${shadow(r)}${C(0, 0, r, o.finish.base, o.finish.edge, r * 0.06)}${C(0, 0, r * 0.82, g.base, g.edge, r * 0.04)}
        ${C(0, 0, r * 0.45, o.on ? g.hi : mix(g.base, "#000", 0.06))}`;
    },
  },
  {
    id: "bedside_pair", name: "Bedside lamps (pair)", category: "Lamps", kind: "light", size: 0.6, finish: "brass", glow: 4,
    params: [shadeParam("cream"), { key: "gap", label: "Distance apart ft", type: "number", min: 2, max: 12, step: 0.25, default: 6.5 }],
    draw: (o) => {
      const r = o.size / 2, s = SHADES[o.p.shade] ?? SHADES.cream, g = (Number(o.p.gap) || 6.5) / 2;
      return svg`${[-g, g].map((x) => svg`${C(x, 0, r, s.base, s.edge, r * 0.09)}${C(x, 0, r * 0.66, o.on ? o.color : s.hi)}
        ${C(x, 0, r * 0.2, o.on ? "#fffaf0" : o.finish.base, o.finish.edge, r * 0.04)}`)}`;
    },
    box: (o) => (Number(o.p.gap) || 6.5) * 0.6,
  },
  // ---------------------------------------------------------------- more outdoor
  {
    id: "bollard", name: "Bollard / path light", category: "Outdoor", kind: "light", size: 0.5, finish: "black", glow: 3.5,
    draw: (o) => {
      const r = o.size / 2, f = o.finish;
      return svg`${shadow(r)}${C(0, 0, r, f.base, f.edge, r * 0.1)}${C(0, 0, r * 0.62, o.on ? o.color : "#596270")}
        ${[0, 60, 120].map((a) => { const t = (a * Math.PI) / 180; return L([r * 0.62 * Math.cos(t), r * 0.62 * Math.sin(t)], [-r * 0.62 * Math.cos(t), -r * 0.62 * Math.sin(t)], f.base, r * 0.12); })}
        ${C(0, 0, r * 0.25, f.base)}`;
    },
  },
  {
    id: "post_lantern", name: "Post lantern", category: "Outdoor", kind: "light", size: 1, finish: "black", glass: "clear", glow: 7, usesGlass: true,
    draw: (o) => {
      const r = o.size / 2, f = o.finish, g = lit(o);
      return svg`${shadow(r)}<polygon points=${[0, 1, 2, 3, 4, 5].map((i) => { const t = ((60 * i + 30) * Math.PI) / 180; return `${r * Math.cos(t)},${r * Math.sin(t)}`; }).join(" ")}
          fill=${f.base} stroke=${f.edge} stroke-width=${r * 0.06}></polygon>
        ${C(0, 0, r * 0.62, g.base, g.edge, r * 0.04)}${C(0, 0, r * 0.2, f.base, f.edge, r * 0.04)}`;
    },
  },
  {
    id: "landscape_spot", name: "Landscape spotlight", category: "Outdoor", kind: "light", size: 0.4, finish: "black", glow: 4,
    draw: (o) => {
      const f = o.finish, c = o.on ? o.color : "#c4d3e2";
      return svg`${C(0, 0.12, 0.08, f.edge)}${R(-0.11, -0.25, 0.22, 0.34, 0.08, f.base, f.edge, 0.025)}${R(-0.08, -0.27, 0.16, 0.05, 0.02, c)}
        ${o.on ? svg`<path d="M-0.08,-0.3 L-0.45,-1.1 A0.6,0.6 0 0 1 0.45,-1.1 L0.08,-0.3Z" fill=${o.color} opacity="0.18"></path>` : nothing}`;
    },
    box: () => 0.7,
  },
  {
    id: "step_light", name: "Step / deck light", category: "Outdoor", kind: "light", size: 0.35, finish: "black", glow: 2.5,
    draw: (o) => {
      const w = o.size;
      return svg`${R(-w / 2, -0.33, w, 0.12, 0.03, o.finish.base, o.finish.edge, 0.02)}${R(-w * 0.35, -0.27, w * 0.7, 0.04, 0.02, o.on ? o.color : "#7e8996")}
        ${o.on ? svg`<path d=${`M${-w / 2},-0.21 L${-w},0.25 L${w},0.25 L${w / 2},-0.21Z`} fill=${o.color} opacity="0.16"></path>` : nothing}`;
    },
  },
  // ---------------------------------------------------------------- more strings & strips
  { id: "neon_flex", name: "Neon flex / cove light", category: "Strings & strips", kind: "path", size: 0.12, finish: "white", glow: 2,
    draw: (o) => thumbPath(o) },
  { id: "rope_light", name: "Rope light", category: "Strings & strips", kind: "path", size: 0.1, finish: "white", glow: 1.4,
    draw: (o) => thumbPath(o) },
  {
    id: "fan_drum", name: "Fan with drum shade (fandelier)", category: "Fans", kind: "fan", size: 2.2, finish: "brushed", glow: 6,
    params: [shadeParam("white"), { key: "blades", label: "Blades", type: "int", min: 3, max: 8, default: 5 }, bladeFinishParam("white")],
    blades: (o) => fanBlades(clampInt(o.p.blades, 3, 8, 5), o.size * 0.42, "propeller", BLADES[o.p.blade_finish] ?? BLADES.white, 0.2),
    draw: (o) => {
      const r = o.size / 2, s = SHADES[o.p.shade] ?? SHADES.white;
      return svg`<circle r=${r} fill=${o.on ? o.color : s.base} fill-opacity="0.28" stroke=${s.edge} stroke-width=${r * 0.08}></circle>
        <circle r=${r} fill="none" stroke=${o.finish.base} stroke-width=${r * 0.025}></circle>${C(0, 0, 0.2, o.finish.base, o.finish.edge, 0.03)}`;
    },
    box: (o) => o.size * 0.6,
  },
  {
    id: "fan_hvls", name: "Large industrial fan (HVLS)", category: "Fans", kind: "fan", size: 8, finish: "black", glow: 0,
    params: [{ key: "blades", label: "Blades", type: "int", min: 3, max: 10, default: 6 }, bladeFinishParam("brushed")],
    blades: (o) => fanBlades(clampInt(o.p.blades, 3, 10, 6), o.size / 2, "aero", BLADES[o.p.blade_finish] ?? BLADES.brushed, 0.45),
    draw: (o) => svg`${shadow(0.5)}${C(0, 0, 0.5, o.finish.base, o.finish.edge, 0.05)}${C(0, 0, 0.2, o.finish.edge)}`,
    box: (o) => o.size * 0.55,
  },
  {
    id: "fan_pedestal", name: "Pedestal / desk fan", category: "Fans", kind: "fan", size: 1.4, finish: "white", glow: 0,
    params: [{ key: "blades", label: "Blades", type: "int", min: 3, max: 6, default: 5 }, bladeFinishParam("white")],
    blades: (o) => fanBlades(clampInt(o.p.blades, 3, 6, 5), o.size * 0.42, "propeller", BLADES[o.p.blade_finish] ?? BLADES.white, 0.08),
    draw: (o) => {
      const r = o.size / 2, f = o.finish;
      return svg`<circle r=${r} fill="none" stroke=${f.edge} stroke-width=${r * 0.06}></circle><circle r=${r * 0.7} fill="none" stroke=${f.edge} stroke-width=${r * 0.02} opacity="0.6"></circle>
        ${[0, 30, 60, 90, 120, 150].map((a) => { const t = (a * Math.PI) / 180; return L([r * Math.cos(t), r * Math.sin(t)], [-r * Math.cos(t), -r * Math.sin(t)], f.edge, r * 0.015, 0.5); })}
        ${C(0, 0, r * 0.17, f.base, f.edge, r * 0.04)}`;
    },
    box: (o) => o.size * 0.6,
  },
  {
    id: "fan_exhaust", name: "Bath exhaust fan", category: "Fans", kind: "fan", size: 0.9, finish: "white", glow: 4,
    params: [{ key: "light_kit", label: "Light", type: "select", default: "no", options: [["no", "Fan only"], ["yes", "Fan + light"]] }],
    blades: (o) => fanBlades(6, o.size * 0.36, "propeller", BLADES.white, 0.06),
    draw: (o) => {
      const h = o.size / 2, f = o.finish;
      return svg`<rect x=${-h} y=${-h} width=${o.size} height=${o.size} rx=${h * 0.12} fill="none" stroke=${f.edge} stroke-width=${h * 0.12}></rect>
        ${[-0.6, -0.3, 0, 0.3, 0.6].map((k) => L([-h * 0.85, k * h], [h * 0.85, k * h], f.edge, h * 0.06, 0.8))}
        ${o.p.light_kit === "yes" ? C(0, 0, h * 0.4, o.on ? o.color : "#eef0f3", f.edge, h * 0.05) : nothing}`;
    },
  },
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
  {
    id: "cam_floodlight", name: "Floodlight camera", category: "Cameras", kind: "camera", size: 0.8, finish: "white", glow: 0, finishes: ["white", "black"],
    draw: (o) => svg`${R(-0.36, 0.1, 0.72, 0.12, 0.03, o.finish.base, o.finish.edge, 0.025)}
      ${[-0.24, 0.24].map((x) => svg`${R(x - 0.14, -0.22, 0.28, 0.3, 0.06, o.finish.base, o.finish.edge, 0.025)}${R(x - 0.11, -0.25, 0.22, 0.06, 0.02, "#e9eef4")}`)}
      ${C(0, -0.06, 0.12, o.finish.base, o.finish.edge, 0.025)}${C(0, -0.12, 0.05, "#0f1318")}`,
  },
  {
    id: "cam_ptz", name: "PTZ dome camera", category: "Cameras", kind: "camera", size: 0.8, finish: "white", glow: 0, finishes: ["white", "black"],
    draw: (o) => svg`${C(0, 0, 0.38, o.finish.base, o.finish.edge, 0.035)}${C(0, 0, 0.29, "rgba(20,26,34,0.8)", "#8f9aa7", 0.02)}
      ${R(-0.1, -0.24, 0.2, 0.14, 0.04, "#2b323c")}${C(0, -0.2, 0.06, "#0f1318", "#59636f", 0.015)}`,
  },
  {
    id: "cam_battery", name: "Battery / cube camera", category: "Cameras", kind: "camera", size: 0.4, finish: "white", glow: 0, finishes: ["white", "black"],
    draw: (o) => svg`${R(-0.15, -0.17, 0.3, 0.3, 0.08, o.finish.base, o.finish.edge, 0.025)}${C(0, -0.08, 0.07, "#0f1318", "#59636f", 0.015)}
      ${C(0.09, 0.06, 0.02, "#4fc3f7")}`,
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
  if (model.id === "neon_flex") {
    return svg`${o.on ? svg`<polyline points=${pts} fill="none" stroke=${o.color} stroke-width="0.32" stroke-linecap="round" stroke-linejoin="round"
        opacity="0.3"></polyline>` : nothing}<polyline points=${pts} fill="none" stroke=${o.on ? o.color : "#aab4bf"} stroke-width="0.12"
        stroke-linecap="round" stroke-linejoin="round"></polyline>
      <polyline points=${pts} fill="none" stroke="#ffffff" stroke-width="0.035" stroke-linecap="round" opacity=${o.on ? 0.8 : 0.3}></polyline>`;
  }
  if (model.id === "rope_light") {
    return svg`<polyline points=${pts} fill="none" stroke=${o.on ? mix(o.color, "#ffffff", 0.2) : "#7f8a97"} stroke-width="0.1" stroke-linecap="round"
        stroke-linejoin="round" opacity="0.55"></polyline>
      <polyline points=${pts} fill="none" stroke=${o.on ? o.color : "#c0a460"} stroke-width="0.07" stroke-dasharray="0.04 0.08" stroke-linecap="round"></polyline>`;
  }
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
const CATEGORY_ORDER = ["Ceiling", "Pendants & chandeliers", "Wall", "Vanity", "Fans", "Lamps", "Outdoor", "Strings & strips", "Cameras"];
export const CATEGORIES = [...new Set([...CATEGORY_ORDER, ...M.map((m) => m.category)])].filter((c) => M.some((m) => m.category === c));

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
