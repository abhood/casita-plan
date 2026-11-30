// Furniture and fixtures drawn on the plan (the `objects` collection): simple, quiet top-down shapes.
import { nothing, svg, type SVGTemplateResult } from "lit";
import { pts } from "./geometry";
import type { PlanObject } from "./types";

/** type -> [label, default width ft, default depth ft]. Width runs along x before rotation, depth along y. */
export const OBJECT_TYPES: Record<string, [string, number, number]> = {
  bed: ["Bed", 5, 6.7], sofa: ["Sofa", 7, 3], chair: ["Chair", 2.3, 2.3], table: ["Table", 6, 3.5], desk: ["Desk", 5, 2.5],
  cabinet: ["Cabinet", 3, 2], counter: ["Counter", 6, 2], island: ["Island", 6, 3], toilet: ["Toilet", 1.6, 2.4],
  tub: ["Bathtub", 5, 2.6], shower: ["Shower", 3, 3], sink: ["Sink", 2, 1.6], fridge: ["Fridge", 3, 2.6],
  range: ["Range", 2.5, 2.2], washer: ["Washer", 2.3, 2.3], dryer: ["Dryer", 2.3, 2.3], dishwasher: ["Dishwasher", 2, 2],
  tv: ["TV", 4.5, 0.4], rug: ["Rug", 8, 5], plant: ["Plant", 1.5, 1.5], car: ["Car", 6, 15], stairs: ["Stairs", 3.5, 10],
  rect: ["Box", 2, 2], circle: ["Round", 2, 2], polygon: ["Shape", 0, 0], text: ["Text", 0, 0],
};

const FILL = "#2a313b", EDGE = "#56606d", SOFT = "#3a434f", ACCENT = "#6d7886";

export function objectSize(o: PlanObject): [number, number] {
  const d = OBJECT_TYPES[o.type] ?? OBJECT_TYPES.rect;
  return [Number(o.w ?? d[1]) || d[1], Number(o.d ?? d[2]) || d[2]];
}

function body(o: PlanObject, w: number, d: number): SVGTemplateResult {
  const x = -w / 2, y = -d / 2;
  const box = (rx = 0.15, fill = o.color ?? FILL) =>
    svg`<rect x=${x} y=${y} width=${w} height=${d} rx=${rx} fill=${fill} stroke=${EDGE} stroke-width="0.05"></rect>`;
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
    case "sink":
      return svg`${box(0.1)}<ellipse rx=${w * 0.32} ry=${d * 0.3} fill="#26313d" stroke=${ACCENT} stroke-width="0.04"></ellipse>`;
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
