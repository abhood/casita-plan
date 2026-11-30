// Furniture and fixtures drawn on the plan (the `objects` collection): simple, quiet top-down shapes.
import { nothing, svg, type SVGTemplateResult } from "lit";
import { pts } from "./geometry";
import type { PlanObject } from "./types";

/** type -> [label, default width ft, default depth ft]. Width runs along x before rotation, depth along y. */
export const OBJECT_TYPES: Record<string, [string, number, number]> = {
  // living
  sofa: ["Sofa", 7, 3], sectional: ["Sectional (L)", 10, 7], loveseat: ["Loveseat", 5, 3], chair: ["Chair", 2.3, 2.3],
  armchair: ["Armchair", 3, 3], recliner: ["Recliner", 3, 3.3], ottoman: ["Ottoman", 2, 2], coffee_table: ["Coffee table", 4, 2],
  side_table: ["Side table", 1.6, 1.6], tv: ["TV", 4.5, 0.4], media_console: ["TV / media console", 6, 1.5],
  bookshelf: ["Bookshelf", 3, 1], fireplace: ["Fireplace", 5, 2], piano: ["Grand piano", 5, 6], upright_piano: ["Upright piano", 5, 2],
  rug: ["Rug", 8, 5], round_rug: ["Round rug", 6, 6], plant: ["Plant", 1.5, 1.5],
  // dining & kitchen
  table: ["Table", 6, 3.5], round_table: ["Round table", 4, 4], dining_set: ["Dining table + chairs", 6, 3.5], bench: ["Bench", 4, 1.3],
  bar_stool: ["Bar stool", 1.3, 1.3], counter: ["Counter", 6, 2], island: ["Island", 6, 3], cabinet: ["Cabinet", 3, 2],
  fridge: ["Fridge", 3, 2.6], range: ["Range", 2.5, 2.2], cooktop: ["Cooktop", 3, 1.8], wall_oven: ["Wall oven", 2.5, 2.2],
  dishwasher: ["Dishwasher", 2, 2], sink: ["Sink (wide = double)", 2, 1.6], pantry: ["Pantry", 3, 2],
  // bedroom
  bed: ["Bed", 5, 6.7], bunk_bed: ["Bunk bed", 3.4, 6.7], crib: ["Crib", 2.5, 4.5], nightstand: ["Nightstand", 1.8, 1.5],
  dresser: ["Dresser", 5, 1.7], wardrobe: ["Wardrobe", 4, 2], closet: ["Closet rod / shelf", 6, 2], vanity_table: ["Dressing table", 3.5, 1.6],
  // bath & laundry
  toilet: ["Toilet", 1.6, 2.4], tub: ["Bathtub", 5, 2.6], freestanding_tub: ["Freestanding tub", 5.5, 2.7], shower: ["Shower", 3, 3],
  vanity: ["Bath vanity (wide = 2 sinks)", 3, 1.8], washer: ["Washer", 2.3, 2.3], dryer: ["Dryer", 2.3, 2.3],
  laundry_sink: ["Laundry sink", 2, 1.8],
  // office & utility
  desk: ["Desk", 5, 2.5], l_desk: ["L-shaped desk", 6, 5], office_chair: ["Office chair", 2.1, 2.1], file_cabinet: ["File cabinet", 1.5, 2],
  workbench: ["Workbench", 6, 2.5], shelving: ["Shelving", 4, 1.5], water_heater: ["Water heater", 2, 2], furnace: ["Furnace / air handler", 2.5, 2.5],
  electrical_panel: ["Electrical panel", 1.4, 0.4], trash: ["Bins", 2, 2],
  // fitness & play
  treadmill: ["Treadmill", 3, 6.5], exercise_bike: ["Exercise bike", 2, 4], pool_table: ["Pool table", 4.5, 8.5], ping_pong: ["Table tennis", 5, 9],
  pet_bed: ["Pet bed", 3, 2.4],
  // outdoor
  car: ["Car", 6, 15], bike: ["Bicycle", 1.8, 5.8], hot_tub: ["Hot tub", 7, 7], pool: ["Pool", 16, 32], grill: ["Grill", 5, 2.2],
  patio_set: ["Patio table + chairs", 4, 4], lounger: ["Lounge chair", 2.3, 6.5], umbrella: ["Umbrella", 9, 9], fire_pit: ["Fire pit", 4, 4],
  tree: ["Tree", 10, 10], shrub: ["Shrub", 3, 3], raised_bed: ["Raised garden bed", 4, 8], ac_unit: ["A/C condenser", 3, 3],
  // structure
  stairs: ["Stairs", 3.5, 10], spiral_stairs: ["Spiral stairs", 5, 5], column: ["Column", 1, 1],
  rect: ["Box", 2, 2], circle: ["Round", 2, 2], polygon: ["Shape", 0, 0], text: ["Text", 0, 0],
};

/** The furniture drop-down, grouped. */
export const OBJECT_GROUPS: [string, string[]][] = [
  ["Living", ["sofa", "sectional", "loveseat", "chair", "armchair", "recliner", "ottoman", "coffee_table", "side_table", "tv", "media_console", "bookshelf", "fireplace", "piano", "upright_piano", "rug", "round_rug", "plant"]],
  ["Dining & kitchen", ["table", "round_table", "dining_set", "bench", "bar_stool", "counter", "island", "cabinet", "fridge", "range", "cooktop", "wall_oven", "dishwasher", "sink", "pantry"]],
  ["Bedroom", ["bed", "bunk_bed", "crib", "nightstand", "dresser", "wardrobe", "closet", "vanity_table"]],
  ["Bath & laundry", ["toilet", "tub", "freestanding_tub", "shower", "vanity", "washer", "dryer", "laundry_sink"]],
  ["Office & utility", ["desk", "l_desk", "office_chair", "file_cabinet", "workbench", "shelving", "water_heater", "furnace", "electrical_panel", "trash"]],
  ["Fitness & play", ["treadmill", "exercise_bike", "pool_table", "ping_pong", "pet_bed"]],
  ["Outdoor", ["car", "bike", "hot_tub", "pool", "grill", "patio_set", "lounger", "umbrella", "fire_pit", "tree", "shrub", "raised_bed", "ac_unit"]],
  ["Structure", ["stairs", "spiral_stairs", "column", "rect", "circle"]],
];

const FILL = "#2a313b", EDGE = "#56606d", SOFT = "#3a434f", ACCENT = "#6d7886", WATER = "#1d4e6e", WATER_EDGE = "#5fa8d3",
  LEAF = "#24402e", LEAF_EDGE = "#3c6b4a", LEAF_HI = "#4f8a61", FIRE = "#ff8a3d";

export function objectSize(o: PlanObject): [number, number] {
  const d = OBJECT_TYPES[o.type] ?? OBJECT_TYPES.rect;
  return [Number(o.w ?? d[1]) || d[1], Number(o.d ?? d[2]) || d[2]];
}

function body(o: PlanObject, w: number, d: number): SVGTemplateResult {
  const x = -w / 2, y = -d / 2;
  const box = (rx = 0.15, fill = o.color ?? FILL) =>
    svg`<rect x=${x} y=${y} width=${w} height=${d} rx=${rx} fill=${fill} stroke=${EDGE} stroke-width="0.05"></rect>`;
  const rr = (rx0: number, ry0: number, rw: number, rh: number, rad = 0.08, fill = SOFT, stroke = EDGE, sw = 0.04, extra = "") =>
    svg`<rect x=${rx0} y=${ry0} width=${Math.max(0.01, rw)} height=${Math.max(0.01, rh)} rx=${rad} fill=${fill} stroke=${stroke} stroke-width=${sw}
      stroke-dasharray=${extra || nothing}></rect>`;
  const ln = (x1: number, y1: number, x2: number, y2: number, stroke = EDGE, sw = 0.04, dash = "") =>
    svg`<path d=${`M${x1},${y1}L${x2},${y2}`} stroke=${stroke} stroke-width=${sw} stroke-dasharray=${dash || nothing} fill="none"></path>`;
  const ci = (cx: number, cy: number, r: number, fill = SOFT, stroke = EDGE, sw = 0.04) =>
    svg`<circle cx=${cx} cy=${cy} r=${Math.max(0.01, r)} fill=${fill} stroke=${stroke} stroke-width=${sw}></circle>`;
  const m = Math.min(w, d);
  switch (o.type) {
    case "bed": {
      const pw = Math.min(2.2, (w - 0.5) / 2);
      return svg`${box(0.2)}
        <rect x=${x + 0.2} y=${y + 0.25} width=${pw} height="1.1" rx="0.25" fill=${SOFT} stroke=${EDGE} stroke-width="0.04"></rect>
        <rect x=${w / 2 - 0.2 - pw} y=${y + 0.25} width=${pw} height="1.1" rx="0.25" fill=${SOFT} stroke=${EDGE} stroke-width="0.04"></rect>
        <path d=${`M${x},${y + d * 0.38}H${w / 2}`} stroke=${EDGE} stroke-width="0.05"></path>`;
    }
    case "sofa": {
      const arm = Math.min(0.7, w / 8), back = Math.min(0.8, d / 3);
      return svg`${box(0.25)}
        <rect x=${x + arm} y=${y + back} width=${w - 2 * arm} height=${d - back} rx="0.1" fill=${SOFT} stroke=${EDGE} stroke-width="0.04"></rect>
        ${[1, 2].map((i) => svg`<path d=${`M${x + arm + ((w - 2 * arm) * i) / 3},${y + back}v${d - back}`} stroke=${EDGE} stroke-width="0.04"></path>`)}`;
    }
    case "chair":
      return svg`${box(0.25)}<rect x=${x} y=${y} width=${w} height=${d * 0.25} rx="0.12" fill=${SOFT} stroke=${EDGE} stroke-width="0.04"></rect>`;
    case "toilet":
      return svg`<rect x=${x} y=${y} width=${w} height=${d * 0.32} rx="0.1" fill=${FILL} stroke=${EDGE} stroke-width="0.05"></rect>
        <ellipse cx="0" cy=${y + d * 0.32 + (d * 0.68) / 2} rx=${w * 0.45} ry=${(d * 0.68) / 2} fill=${FILL} stroke=${EDGE} stroke-width="0.05"></ellipse>`;
    case "tub":
      return svg`${box(0.2)}<rect x=${x + 0.25} y=${y + 0.25} width=${w - 0.5} height=${d - 0.5} rx=${Math.min(0.9, d / 3)} fill="#26313d"
        stroke=${ACCENT} stroke-width="0.04"></rect><circle cx=${w / 2 - 0.55} cy="0" r="0.08" fill=${ACCENT}></circle>`;
    case "shower":
      return svg`${box(0.05)}<path d=${`M${x},${y}L${w / 2},${d / 2}M${w / 2},${y}L${x},${d / 2}`} stroke=${SOFT} stroke-width="0.04"></path>
        <circle r="0.12" fill=${ACCENT}></circle>`;
    case "sink": case "laundry_sink": case "vanity": {
      const n = o.type === "sink" ? (w >= 2.6 ? 2 : 1) : o.type === "vanity" ? (w >= 4.5 ? 2 : 1) : 1;
      const bw = (w / n) * (o.type === "sink" ? 0.36 : 0.3), bd = d * (o.type === "laundry_sink" ? 0.36 : 0.3);
      return svg`${box(0.1)}${[...Array(n).keys()].map((i) => {
        const cx = x + (w / n) * (i + 0.5);
        return svg`<ellipse cx=${cx} cy=${o.type === "vanity" ? d * 0.05 : 0} rx=${bw} ry=${bd} fill="#26313d" stroke=${ACCENT} stroke-width="0.04"></ellipse>
          ${ci(cx, y + 0.15, 0.06, ACCENT, "none", 0)}`;
      })}`;
    }
    case "range":
      return svg`${box(0.05)}${[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => svg`<circle cx=${(i * w) / 4} cy=${(j * d) / 4}
        r=${Math.min(w, d) * 0.15} fill="none" stroke=${ACCENT} stroke-width="0.05"></circle>`)}`;
    case "washer": case "dryer":
      return svg`${box(0.1)}<circle r=${Math.min(w, d) * 0.32} fill="none" stroke=${ACCENT} stroke-width="0.06"></circle>`;
    case "fridge": case "dishwasher": case "cabinet": case "counter": case "island":
      return svg`${box(0.05)}${o.type === "fridge" ? svg`<path d=${`M0,${y}v${d}`} stroke=${EDGE} stroke-width="0.04"></path>` : nothing}`;
    case "tv":
      return svg`<rect x=${x} y=${y} width=${w} height=${d} rx="0.05" fill="#11151a" stroke=${ACCENT} stroke-width="0.04"></rect>`;
    case "rug":
      return svg`<rect x=${x} y=${y} width=${w} height=${d} rx="0.1" fill=${o.color ?? "rgba(120,130,145,0.12)"} stroke=${SOFT}
        stroke-width="0.06" stroke-dasharray="0.25 0.15"></rect>`;
    case "plant":
      return svg`<circle r=${w / 2} fill="#24402e" stroke="#3c6b4a" stroke-width="0.05"></circle>
        ${[0, 72, 144, 216, 288].map((a) => svg`<path d=${`M0,0L${(Math.sin((a * Math.PI) / 180) * w) / 2.4},${(-Math.cos((a * Math.PI) / 180) * w) / 2.4}`}
          stroke="#4f8a61" stroke-width="0.06"></path>`)}`;
    case "car":
      return svg`<rect x=${x} y=${y} width=${w} height=${d} rx=${w * 0.3} fill=${o.color ?? FILL} stroke=${EDGE} stroke-width="0.06"></rect>
        <rect x=${x + w * 0.12} y=${y + d * 0.22} width=${w * 0.76} height=${d * 0.16} rx="0.3" fill="#1b232c"></rect>
        <rect x=${x + w * 0.12} y=${y + d * 0.68} width=${w * 0.76} height=${d * 0.1} rx="0.3" fill="#1b232c"></rect>`;
    case "stairs": {
      const n = Math.max(2, Math.round(d / 0.85));
      return svg`${box(0)}${Array.from({ length: n - 1 }, (_, i) => svg`<path d=${`M${x},${y + ((i + 1) * d) / n}h${w}`} stroke=${EDGE}
        stroke-width="0.04"></path>`)}<path d=${`M0,${d / 2 - 0.3}V${y + 0.4}M-0.3,${y + 0.75}L0,${y + 0.4}L0.3,${y + 0.75}`} stroke=${ACCENT}
        stroke-width="0.06" fill="none"></path>`;
    }
    // ------------------------------------------------ living
    case "sectional": {
      const sd = Math.min(3.2, d * 0.45, w * 0.45), back = Math.min(0.8, sd / 3);
      return svg`<path d=${`M${x},${y}H${w / 2}V${y + sd}H${x + sd}V${d / 2}H${x}Z`} fill=${o.color ?? FILL} stroke=${EDGE} stroke-width="0.05"
          stroke-linejoin="round"></path>
        ${rr(x + back, y + back, w - back - 0.6, sd - back, 0.1)}${rr(x + back, y + sd, sd - back, d - sd - 0.6, 0.1)}
        ${[1, 2].map((i) => ln(x + sd + ((w - sd - 0.6) * i) / 3, y + back, x + sd + ((w - sd - 0.6) * i) / 3, y + sd))}`;
    }
    case "loveseat": case "armchair": case "recliner": {
      const arm = Math.min(0.55, w / 6), back = Math.min(o.type === "recliner" ? 0.9 : 0.7, d / 3);
      return svg`${box(0.25)}${rr(x + arm, y + back, w - 2 * arm, d - back, 0.1)}
        ${o.type === "loveseat" ? ln(0, y + back, 0, d / 2) : nothing}
        ${o.type === "recliner" ? rr(x + arm, d / 2 - 0.25, w - 2 * arm, 0.5, 0.1, FILL, EDGE, 0.03, "0.08 0.06") : nothing}`;
    }
    case "ottoman":
      return svg`${box(Math.min(0.4, m / 3))}${[[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].map(([i, j]) => ci((i * w) / 4, (j * d) / 4, 0.05, EDGE, "none", 0))}`;
    case "coffee_table": case "side_table":
      return svg`${box(o.type === "side_table" ? m / 2.5 : 0.25)}${rr(x + 0.15, y + 0.15, w - 0.3, d - 0.3, 0.15, "none", SOFT, 0.03)}`;
    case "media_console": case "bookshelf": case "shelving": case "pantry": {
      const n = Math.max(1, Math.round(w / (o.type === "media_console" ? 2 : 1.2)));
      return svg`${box(0.05)}${[...Array(n - 1).keys()].map((i) => ln(x + (w * (i + 1)) / n, y, x + (w * (i + 1)) / n, d / 2))}
        ${o.type !== "media_console" ? ln(x, y + d * 0.5, w / 2, y + d * 0.5, SOFT, 0.03, "0.1 0.08") : nothing}`;
    }
    case "fireplace":
      return svg`${box(0.05)}<path d=${`M${x + w * 0.2},${y}L${x + w * 0.3},${y + d * 0.65}H${w / 2 - w * 0.3}L${w / 2 - w * 0.2},${y}Z`} fill="#1a1d22"
          stroke=${ACCENT} stroke-width="0.04"></path>
        <path d=${`M${-0.25},${y + d * 0.45}q0.25,-0.5 0.25,-0.3q0.1,-0.25 0.25,0.3z`} fill=${FIRE} opacity="0.75"></path>`;
    case "piano":
      return svg`<path d=${`M${x},${y}H${w / 2}V${y + d * 0.25}C${w / 2},${y + d * 0.6} ${x + w * 0.4},${y + d * 0.55} ${x + w * 0.35},${d / 2}H${x}Z`}
          fill=${o.color ?? "#15181d"} stroke=${EDGE} stroke-width="0.05"></path>
        ${rr(x, y, w, 0.55, 0.02, "#e9edf1", EDGE, 0.03)}
        ${[...Array(Math.max(4, Math.round(w * 3))).keys()].map((i) => ln(x + (i * w) / Math.max(4, Math.round(w * 3)), y, x + (i * w) / Math.max(4, Math.round(w * 3)), y + 0.32, "#1a1d22", 0.06))}`;
    case "upright_piano":
      return svg`${box(0.05, o.color ?? "#15181d")}${rr(x + 0.2, d / 2 - 0.5, w - 0.4, 0.5, 0.02, "#e9edf1", EDGE, 0.03)}`;
    case "round_rug":
      return svg`<ellipse rx=${w / 2} ry=${d / 2} fill=${o.color ?? "rgba(120,130,145,0.12)"} stroke=${SOFT} stroke-width="0.06" stroke-dasharray="0.25 0.15"></ellipse>`;
    // ------------------------------------------------ dining & kitchen
    case "round_table":
      return svg`<ellipse rx=${w / 2} ry=${d / 2} fill=${o.color ?? FILL} stroke=${EDGE} stroke-width="0.05"></ellipse>`;
    case "dining_set": case "patio_set": {
      const round = o.type === "patio_set";
      const chairs: [number, number, number][] = [];
      if (round) {
        const n = Math.max(3, Math.min(8, Math.round((Math.PI * w) / 2.2)));
        for (let i = 0; i < n; i++) { const a = (i * 2 * Math.PI) / n; chairs.push([Math.sin(a) * (w / 2 + 0.6), -Math.cos(a) * (d / 2 + 0.6), (a * 180) / Math.PI]); }
      } else {
        const n = Math.max(1, Math.floor((w - 0.3) / 2.1));
        for (let i = 0; i < n; i++) { const cx = x + (w * (i + 0.5)) / n; chairs.push([cx, y - 0.65, 0], [cx, d / 2 + 0.65, 180]); }
        if (d >= 3) chairs.push([x - 0.65, 0, 270], [w / 2 + 0.65, 0, 90]);
      }
      return svg`${chairs.map(([cx, cy, a]) => svg`<g transform=${`translate(${cx},${cy}) rotate(${a})`}>${rr(-0.75, -0.7, 1.5, 1.4, 0.2, SOFT)}
          ${rr(-0.75, -0.7, 1.5, 0.3, 0.1, FILL)}</g>`)}
        ${round ? svg`<ellipse rx=${w / 2} ry=${d / 2} fill=${o.color ?? FILL} stroke=${EDGE} stroke-width="0.05"></ellipse>${ci(0, 0, 0.12, ACCENT, "none", 0)}` : box(0.2)}`;
    }
    case "bench":
      return svg`${box(0.1)}${[1, 2].map((i) => ln(x, y + (d * i) / 3, w / 2, y + (d * i) / 3, SOFT, 0.03))}`;
    case "bar_stool": case "office_chair":
      return o.type === "bar_stool"
        ? svg`${ci(0, 0, m / 2, o.color ?? FILL)}${ci(0, 0, m / 2 - 0.15, SOFT, EDGE, 0.03)}`
        : svg`${[0, 72, 144, 216, 288].map((a) => { const t = (a * Math.PI) / 180; return ln(0, 0, Math.sin(t) * m / 2, -Math.cos(t) * m / 2, ACCENT, 0.05); })}
          ${ci(0, 0.05, m * 0.33, o.color ?? FILL)}<path d=${`M${-m * 0.33},${-m * 0.22}Q0,${-m * 0.52} ${m * 0.33},${-m * 0.22}`} stroke=${SOFT}
          stroke-width="0.14" fill="none" stroke-linecap="round"></path>`;
    case "cooktop":
      return svg`${box(0.05, "#15181d")}${[[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].slice(0, w > 2.7 ? 5 : 4).map(([i, j]) => svg`<circle
        cx=${(i * w) / 3.6} cy=${(j * d) / 4} r=${m * 0.16} fill="none" stroke=${ACCENT} stroke-width="0.04"></circle>`)}`;
    case "wall_oven":
      return svg`${box(0.05)}${rr(x + 0.2, y + 0.2, w - 0.4, d - 0.6, 0.05, "#15181d", ACCENT, 0.03)}${ln(x + 0.3, d / 2 - 0.25, w / 2 - 0.3, d / 2 - 0.25, ACCENT, 0.06)}`;
    // ------------------------------------------------ bedroom
    case "bunk_bed":
      return svg`${box(0.15)}${rr(x + 0.2, y + 0.25, w - 0.4, 1, 0.25)}${ln(x, y + d * 0.4, w / 2, y + d * 0.4)}
        ${ln(w / 2 - 0.25, y + 0.4, w / 2 - 0.25, d / 2 - 0.4, ACCENT, 0.05)}
        ${[0.3, 0.5, 0.7].map((k) => ln(w / 2 - 0.45, y + d * k, w / 2 - 0.05, y + d * k, ACCENT, 0.04))}`;
    case "crib":
      return svg`${box(0.1)}${rr(x + 0.15, y + 0.15, w - 0.3, d - 0.3, 0.1, "#2f3641", EDGE, 0.03)}
        ${[...Array(Math.max(3, Math.round(d * 3))).keys()].map((i) => { const yy = y + 0.1 + ((d - 0.2) * i) / Math.max(2, Math.round(d * 3) - 1);
          return svg`${ln(x, yy, x + 0.12, yy, ACCENT, 0.03)}${ln(w / 2 - 0.12, yy, w / 2, yy, ACCENT, 0.03)}`; })}`;
    case "nightstand":
      return svg`${box(0.08)}${ln(x + 0.15, d / 2 - 0.15, w / 2 - 0.15, d / 2 - 0.15, SOFT, 0.04)}`;
    case "dresser": case "file_cabinet": case "vanity_table": {
      const n = o.type === "dresser" ? Math.max(2, Math.round(w / 1.7)) : 1;
      return svg`${box(0.05)}${[...Array(n).keys()].map((i) => ln(x + (w * i) / n + 0.2, d / 2 - 0.15, x + (w * (i + 1)) / n - 0.2, d / 2 - 0.15, ACCENT, 0.05))}
        ${o.type === "vanity_table" ? ci(0, y + 0.1, 0.35, "#9fb6cc", EDGE, 0.03) : nothing}`;
    }
    case "wardrobe": case "closet":
      return svg`${o.type === "wardrobe" ? box(0.05) : rr(x, y, w, d, 0.02, "none", SOFT, 0.04, "0.18 0.1")}
        ${ln(x + 0.15, 0, w / 2 - 0.15, 0, ACCENT, 0.05)}
        ${[...Array(Math.max(2, Math.round(w * 2))).keys()].map((i) => { const xx = x + 0.3 + ((w - 0.6) * i) / Math.max(1, Math.round(w * 2) - 1);
          return ln(xx, -d * 0.32, xx, d * 0.32, SOFT, 0.03); })}
        ${o.type === "wardrobe" ? ln(0, y, 0, d / 2, EDGE, 0.03) : nothing}`;
    // ------------------------------------------------ bath
    case "freestanding_tub":
      return svg`<rect x=${x} y=${y} width=${w} height=${d} rx=${d / 2} fill=${o.color ?? "#e3e8ee"} stroke=${EDGE} stroke-width="0.05"></rect>
        <rect x=${x + 0.2} y=${y + 0.2} width=${w - 0.4} height=${d - 0.4} rx=${(d - 0.4) / 2} fill="#26313d" stroke=${ACCENT} stroke-width="0.04"></rect>
        ${ci(x + 0.55, 0, 0.08, ACCENT, "none", 0)}`;
    // ------------------------------------------------ office & utility
    case "l_desk": {
      const t = Math.min(2.5, w * 0.45, d * 0.45);
      return svg`<path d=${`M${x},${y}H${w / 2}V${y + t}H${x + t}V${d / 2}H${x}Z`} fill=${o.color ?? FILL} stroke=${EDGE} stroke-width="0.05"
        stroke-linejoin="round"></path>`;
    }
    case "workbench":
      return svg`${box(0.05)}${rr(w / 2 - 0.9, d / 2 - 0.25, 0.6, 0.35, 0.03, ACCENT, EDGE, 0.03)}
        ${ln(x + 0.2, y + 0.25, w / 2 - 0.2, y + 0.25, SOFT, 0.03, "0.1 0.15")}`;
    case "water_heater":
      return svg`${ci(0, 0, m / 2, o.color ?? FILL)}${ci(0, 0, m * 0.3, SOFT)}${ci(-m * 0.12, -m * 0.12, m * 0.07, ACCENT, "none", 0)}
        ${ci(m * 0.12, -m * 0.12, m * 0.07, ACCENT, "none", 0)}`;
    case "furnace": case "ac_unit":
      return svg`${box(0.08)}${ci(0, 0, m * 0.36, "none", ACCENT, 0.05)}
        ${[0, 60, 120].map((a) => { const t = (a * Math.PI) / 180; return ln(Math.cos(t) * m * 0.33, Math.sin(t) * m * 0.33, -Math.cos(t) * m * 0.33, -Math.sin(t) * m * 0.33, SOFT, 0.05); })}
        ${o.type === "ac_unit" ? [...Array(6).keys()].map((i) => ln(x + 0.12, y + 0.2 + ((d - 0.4) * i) / 5, x + 0.32, y + 0.2 + ((d - 0.4) * i) / 5, EDGE, 0.03)) : nothing}`;
    case "electrical_panel":
      return svg`${box(0.03, "#5b6470")}${[...Array(Math.max(2, Math.round(w * 4))).keys()].map((i) => ln(x + 0.1 + ((w - 0.2) * i) / Math.max(1, Math.round(w * 4) - 1), y + 0.08,
        x + 0.1 + ((w - 0.2) * i) / Math.max(1, Math.round(w * 4) - 1), d / 2 - 0.08, "#2a313b", 0.04))}`;
    case "trash":
      return svg`${[-1, 1].map((i) => svg`${rr((i * w) / 4 - w / 4 + 0.05, y, w / 2 - 0.1, d, 0.1, i < 0 ? "#2f4a3a" : "#2f3f55")}
        ${ln((i * w) / 4 - w / 4 + 0.15, y + 0.25, (i * w) / 4 + w / 4 - 0.25, y + 0.25, EDGE)}`)}`;
    // ------------------------------------------------ fitness & play
    case "treadmill":
      return svg`${box(0.15)}${rr(x + 0.35, y + 1, w - 0.7, d - 1.3, 0.1, "#15181d", EDGE, 0.03)}${rr(x, y, w, 0.7, 0.15, SOFT)}`;
    case "exercise_bike":
      return svg`${rr(-w * 0.15, y + 0.1, w * 0.3, d - 0.2, 0.1, o.color ?? FILL)}${ci(0, y + 0.6, w * 0.32, SOFT)}${rr(-w / 2, y + 0.3, w, 0.18, 0.08, ACCENT, EDGE, 0.02)}
        ${rr(-0.35, d / 2 - 1.4, 0.7, 0.9, 0.3, SOFT)}`;
    case "pool_table":
      return svg`${box(0.15, o.color ?? "#4a3322")}${rr(x + 0.35, y + 0.35, w - 0.7, d - 0.7, 0.05, "#1f6b44", "#164d31", 0.04)}
        ${[[x + 0.3, y + 0.3], [w / 2 - 0.3, y + 0.3], [x + 0.3, 0], [w / 2 - 0.3, 0], [x + 0.3, d / 2 - 0.3], [w / 2 - 0.3, d / 2 - 0.3]].map(([cx, cy]) =>
          ci(cx, cy, 0.14, "#0b0d10", "none", 0))}`;
    case "ping_pong":
      return svg`${box(0.05, o.color ?? "#1f3f6b")}${ln(x, 0, w / 2, 0, "#e9edf1", 0.08)}${ln(0, y, 0, d / 2, "#e9edf1", 0.03)}`;
    case "pet_bed":
      return svg`<ellipse rx=${w / 2} ry=${d / 2} fill=${o.color ?? FILL} stroke=${EDGE} stroke-width="0.05"></ellipse>
        <ellipse rx=${w / 2 - 0.35} ry=${d / 2 - 0.35} fill=${SOFT} stroke=${EDGE} stroke-width="0.03"></ellipse>`;
    // ------------------------------------------------ outdoor
    case "bike":
      return svg`${ci(0, y + w * 0.5, w * 0.48, "none", ACCENT, 0.08)}${ci(0, d / 2 - w * 0.5, w * 0.48, "none", ACCENT, 0.08)}
        ${ln(0, y + 0.3, 0, d / 2 - 0.3, EDGE, 0.1)}${ln(-w / 2, y + 1.3, w / 2, y + 1.3, EDGE, 0.08)}`;
    case "hot_tub":
      return svg`${box(Math.min(1.2, m / 4), o.color ?? "#4a3a2c")}${rr(x + 0.5, y + 0.5, w - 1, d - 1, Math.min(1, m / 5), WATER, WATER_EDGE, 0.05)}
        ${[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([i, j]) => ci((i * (w - 1.6)) / 2, (j * (d - 1.6)) / 2, 0.1, "#bfe3f5", "none", 0))}`;
    case "pool": {
      const steps = Math.min(3, d / 6);
      return svg`${rr(x - 0.4, y - 0.4, w + 0.8, d + 0.8, 0.8, "#6b6455", "#8a826f", 0.05)}${rr(x, y, w, d, 0.6, WATER, WATER_EDGE, 0.06)}
        ${[1, 2, 3].map((i) => ln(x + 0.3, y + (steps * i) / 3, w / 2 - 0.3, y + (steps * i) / 3, WATER_EDGE, 0.04))}`;
    }
    case "grill":
      return svg`${rr(x, y, w * 0.25, d, 0.1, SOFT)}${rr(w / 2 - w * 0.25, y, w * 0.25, d, 0.1, SOFT)}${rr(x + w * 0.25, y, w * 0.5, d, 0.3, o.color ?? "#1a1d22")}
        ${[...Array(5).keys()].map((i) => ln(x + w * 0.3, y + 0.3 + ((d - 0.6) * i) / 4, w / 2 - w * 0.3, y + 0.3 + ((d - 0.6) * i) / 4, ACCENT, 0.04))}`;
    case "lounger":
      return svg`${box(0.2)}${rr(x + 0.1, y + 0.1, w - 0.2, d * 0.3, 0.15, FILL)}
        ${[...Array(5).keys()].map((i) => ln(x + 0.15, y + d * 0.42 + (d * 0.5 * i) / 5, w / 2 - 0.15, y + d * 0.42 + (d * 0.5 * i) / 5, EDGE, 0.03))}`;
    case "umbrella": {
      const n = 8, r = m / 2;
      const pts8 = [...Array(n).keys()].map((i) => { const t = ((i * 360) / n + 22.5) * (Math.PI / 180); return `${r * Math.cos(t)},${r * Math.sin(t)}`; }).join(" ");
      return svg`<polygon points=${pts8} fill=${o.color ?? "#e8e0cc"} fill-opacity="0.55" stroke="#bfb6a0" stroke-width="0.05"></polygon>
        ${[...Array(n).keys()].map((i) => { const t = ((i * 360) / n + 22.5) * (Math.PI / 180); return ln(0, 0, r * Math.cos(t), r * Math.sin(t), "#bfb6a0", 0.03); })}
        ${ci(0, 0, 0.12, "#8a826f", "none", 0)}`;
    }
    case "fire_pit":
      return svg`${ci(0, 0, m / 2, "#5b5348", "#8a826f", 0.06)}${ci(0, 0, m / 2 - 0.4, "#1a1d22", "#3a342d", 0.04)}
        <path d=${`M${-m * 0.12},${m * 0.1}q${m * 0.12},${-m * 0.3} ${m * 0.12},${-m * 0.2}q${m * 0.06},${-m * 0.1} ${m * 0.12},${m * 0.2}z`} fill=${FIRE} opacity="0.85"></path>`;
    case "tree": case "shrub": {
      const lobes = o.type === "tree" ? 9 : 6, r = m / 2;
      return svg`${[...Array(lobes).keys()].map((i) => { const t = (i * 2 * Math.PI) / lobes; return ci(Math.cos(t) * r * 0.55, Math.sin(t) * r * 0.55, r * 0.48,
          o.color ?? LEAF, LEAF_EDGE, 0.05); })}${ci(0, 0, r * 0.6, o.color ?? LEAF, "none", 0)}
        ${o.type === "tree" ? ci(0, 0, Math.max(0.2, r * 0.08), "#5b4636", "none", 0) : nothing}`;
    }
    case "raised_bed":
      return svg`${box(0.05, "#5b4636")}${rr(x + 0.2, y + 0.2, w - 0.4, d - 0.4, 0.03, "#3a2e24", "none", 0)}
        ${[...Array(Math.max(2, Math.round(d / 1.5))).keys()].map((i) => ci(0, y + 0.75 + i * 1.5, Math.min(0.45, w / 5), LEAF_HI, LEAF_EDGE, 0.03))}`;
    // ------------------------------------------------ structure
    case "spiral_stairs": {
      const r = m / 2, n = 12;
      return svg`${ci(0, 0, r, o.color ?? FILL)}${[...Array(n).keys()].map((i) => { const t = (i * 2 * Math.PI) / n; return ln(0, 0, Math.cos(t) * r, Math.sin(t) * r, EDGE, 0.04); })}
        ${ci(0, 0, 0.25, ACCENT, "none", 0)}<path d=${`M${r * 0.65},0A${r * 0.65},${r * 0.65} 0 1 1 0,${-r * 0.65}`} stroke=${ACCENT} stroke-width="0.06"
        fill="none"></path>`;
    }
    case "column":
      return w === d && o.color === undefined && o.w === undefined ? ci(0, 0, w / 2, "#c9d1db", "#e7ecf1", 0.04)
        : svg`<rect x=${x} y=${y} width=${w} height=${d} fill=${o.color ?? "#c9d1db"} stroke="#e7ecf1" stroke-width="0.04"></rect>`;
    case "circle":
      return svg`<ellipse rx=${w / 2} ry=${d / 2} fill=${o.color ?? FILL} stroke=${EDGE} stroke-width="0.05"></ellipse>`;
    case "table": case "desk": default:
      return box(o.type === "table" ? 0.25 : 0.08);
  }
}

/** One object. `id` set = editable (gets data-id for selection and dragging). */
export function renderObject(o: PlanObject, id?: string, selected = false): SVGTemplateResult {
  const cls = `object ${selected ? "sel" : ""}`;
  if (o.type === "polygon" && Array.isArray(o.polygon)) {
    return svg`<g class=${cls} data-id=${id ?? nothing} data-coll="objects"><polygon points=${pts(o.polygon)} fill=${o.color ?? FILL}
      stroke=${EDGE} stroke-width="0.05"></polygon></g>`;
  }
  const [x, y] = o.at;
  if (o.type === "text") {
    return svg`<g class=${cls} data-id=${id ?? nothing} data-coll="objects" transform=${`translate(${x},${y}) rotate(${Number(o.rotate) || 0})`}>
      <text class="otext" style=${`font-size:${0.7 * (Number(o.size) || 1)}px`}>${o.text ?? ""}</text></g>`;
  }
  const [w, d] = objectSize(o);
  return svg`<g class=${cls} data-id=${id ?? nothing} data-coll="objects" transform=${`translate(${x},${y}) rotate(${Number(o.rotate) || 0})`}>
    ${body(o, w, d)}
  </g>`;
}
