// Mirrors planlib/geometry.py.  Plan frame: feet, x east, y SOUTH (= SVG y-down).  Heading: deg clockwise from north.
import type { Pt } from "./types";

export const MM_PER_FT = 304.8;

export function headingVectors(h: number): { fwd: Pt; right: Pt } {
  const r = (h * Math.PI) / 180;
  return { fwd: [Math.sin(r), -Math.cos(r)], right: [Math.cos(r), Math.sin(r)] };
}

export function sensorToPlan(at: Pt, heading: number, xmm: number, ymm: number, mirror = false): Pt {
  const { fwd, right } = headingVectors(heading);
  const lat = (mirror ? -xmm : xmm) / MM_PER_FT;
  const fw = ymm / MM_PER_FT;
  return [at[0] + lat * right[0] + fw * fwd[0], at[1] + lat * right[1] + fw * fwd[1]];
}

export function fovPolygon(at: Pt, heading: number, fov: number, range: number, steps = 24): Pt[] {
  const pts: Pt[] = [[at[0], at[1]]];
  for (let i = 0; i <= steps; i++) {
    const { fwd } = headingVectors(heading - fov / 2 + (fov * i) / steps);
    pts.push([at[0] + fwd[0] * range, at[1] + fwd[1] * range]);
  }
  return pts;
}

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function centroid(poly: Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[(i + poly.length - 1) % poly.length];
    const [x1, y1] = poly[i];
    const c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  if (Math.abs(a) < 1e-9) return [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length];
  return [cx / (3 * a), cy / (3 * a)];
}

export function segmentRect(a: Pt, b: Pt, t: number): Pt[] {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = Math.hypot(dx, dy) || 1e-9;
  const nx = (-dy / L) * (t / 2), ny = (dx / L) * (t / 2);
  return [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny]];
}

export const pts = (p: Pt[]) => p.map((q) => `${q[0].toFixed(3)},${q[1].toFixed(3)}`).join(" ");

export function snap(v: number, step: number): number {
  return step > 0 ? Math.round(v / step) * step : v;
}

export function bearing(from: Pt, to: Pt): number {
  // heading (deg clockwise from north) of the vector from -> to, in the y-down frame
  const d = Math.atan2(to[0] - from[0], -(to[1] - from[1])) * (180 / Math.PI);
  return (d + 360) % 360;
}

export function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export const round4 = (v: number) => Math.round(v * 10000) / 10000;

export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Closest point on segment a-b to p, how far along it (0..1) and how far away. */
export function projectToSegment(p: Pt, a: Pt, b: Pt): { q: Pt; t: number; d: number } {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L2 = dx * dx + dy * dy || 1e-9;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2));
  const q: Pt = [a[0] + t * dx, a[1] + t * dy];
  return { q, t, d: dist(p, q) };
}

/** A length for display: 12' 4" in feet mode, 3.76 m in metric mode. */
export function fmtLen(ft: number, units: "ft" | "m" = "ft"): string {
  if (units === "m") return `${(ft * 0.3048).toFixed(2)} m`;
  const neg = ft < 0 ? "-" : "";
  let inches = Math.round(Math.abs(ft) * 12);
  const f = Math.floor(inches / 12);
  inches -= f * 12;
  return `${neg}${f}' ${inches}"`;
}

/** Parse a typed length: 12'4", 12' 4, 12.5, 3.2m, 320cm, 48in. Returns feet, or NaN. Bare numbers use `units`. */
export function parseLen(text: string, units: "ft" | "m" = "ft"): number {
  const s = text.trim().toLowerCase().replace(/\s+/g, " ");
  let m = s.match(/^(-?\d+(?:\.\d+)?)\s*(m|cm|mm|in|"|ft|')?$/);
  if (m) {
    const v = Number(m[1]);
    switch (m[2]) {
      case "m": return v / 0.3048;
      case "cm": return v / 30.48;
      case "mm": return v / 304.8;
      case "in": case '"': return v / 12;
      case "ft": case "'": return v;
      default: return units === "m" ? v / 0.3048 : v;
    }
  }
  m = s.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft)\s*(\d+(?:\.\d+)?)\s*(?:"|in)?$/);
  if (m) return Number(m[1]) + Number(m[2]) / 12;
  return NaN;
}

export function polygonArea(poly: Pt[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
}

/** Ramer-Douglas-Peucker on a closed ring. */
export function simplifyRing(ring: Pt[], eps: number): Pt[] {
  if (ring.length < 4) return ring;
  let ib = 0, best = -1;
  for (let i = 0; i < ring.length; i++) {
    const d = dist(ring[0], ring[i]);
    if (d > best) { best = d; ib = i; }
  }
  const rdp = (line: Pt[]): Pt[] => {
    if (line.length < 3) return line;
    let idx = 0, dmax = 0;
    for (let i = 1; i < line.length - 1; i++) {
      const d = distToSegment(line[i], line[0], line[line.length - 1]);
      if (d > dmax) { dmax = d; idx = i; }
    }
    if (dmax <= eps) return [line[0], line[line.length - 1]];
    return [...rdp(line.slice(0, idx + 1)).slice(0, -1), ...rdp(line.slice(idx))];
  };
  const a = rdp(ring.slice(0, ib + 1));
  const b = rdp([...ring.slice(ib), ring[0]]);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

/**
 * The room the walls enclose around `seed`: flood-fill a grid whose cells near a wall are blocked, then trace the
 * outline of the filled area. Undefined when the fill escapes (the walls do not close around the point).
 */
export function roomFromWalls(seed: Pt, walls: { a: Pt; b: Pt; thickness: number }[], extent: [number, number, number, number],
  cell = 0.25): Pt[] | undefined {
  const x0 = extent[0] - 2, y0 = extent[1] - 2, x1 = extent[2] + 2, y1 = extent[3] + 2;
  const W = Math.ceil((x1 - x0) / cell), H = Math.ceil((y1 - y0) / cell);
  if (W * H > 4_000_000) return undefined;
  const blocked = new Uint8Array(W * H);
  for (const w of walls) {
    const r = w.thickness / 2;
    const gx0 = Math.max(0, Math.floor((Math.min(w.a[0], w.b[0]) - r - x0) / cell) - 1);
    const gx1 = Math.min(W - 1, Math.ceil((Math.max(w.a[0], w.b[0]) + r - x0) / cell) + 1);
    const gy0 = Math.max(0, Math.floor((Math.min(w.a[1], w.b[1]) - r - y0) / cell) - 1);
    const gy1 = Math.min(H - 1, Math.ceil((Math.max(w.a[1], w.b[1]) + r - y0) / cell) + 1);
    for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
      if (distToSegment([x0 + (gx + 0.5) * cell, y0 + (gy + 0.5) * cell], w.a, w.b) <= r + cell * 0.25) blocked[gy * W + gx] = 1;
    }
  }
  const sx = Math.floor((seed[0] - x0) / cell), sy = Math.floor((seed[1] - y0) / cell);
  if (sx < 0 || sy < 0 || sx >= W || sy >= H || blocked[sy * W + sx]) return undefined;
  const fill = new Uint8Array(W * H);
  const stack = [sy * W + sx];
  fill[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const gx = i % W, gy = (i - gx) / W;
    if (gx === 0 || gy === 0 || gx === W - 1 || gy === H - 1) return undefined;     // leaked out of the house
    for (const j of [i - 1, i + 1, i - W, i + W]) if (!fill[j] && !blocked[j]) { fill[j] = 1; stack.push(j); }
  }
  // boundary edges between filled and empty cells, directed so the filled side is on the right (clockwise, y down)
  const next = new Map<number, number>();
  const K = (x: number, y: number) => y * (W + 1) + x;
  const F = (gx: number, gy: number) => gx >= 0 && gy >= 0 && gx < W && gy < H && fill[gy * W + gx] === 1;
  for (let gy = 0; gy < H; gy++) for (let gx = 0; gx < W; gx++) {
    if (!F(gx, gy)) continue;
    if (!F(gx, gy - 1)) next.set(K(gx, gy), K(gx + 1, gy));
    if (!F(gx + 1, gy)) next.set(K(gx + 1, gy), K(gx + 1, gy + 1));
    if (!F(gx, gy + 1)) next.set(K(gx + 1, gy + 1), K(gx, gy + 1));
    if (!F(gx - 1, gy)) next.set(K(gx, gy + 1), K(gx, gy));
  }
  if (!next.size) return undefined;
  const start = Math.min(...next.keys());           // top-most, then left-most corner: on the outer loop
  const ring: Pt[] = [];
  let cur = start;
  for (let guard = 0; guard <= next.size; guard++) {
    const cx = cur % (W + 1), cy = (cur - cx) / (W + 1);
    ring.push([x0 + cx * cell, y0 + cy * cell]);
    const n = next.get(cur);
    if (n === undefined || n === start) break;
    cur = n;
  }
  const simple = simplifyRing(ring, cell * 1.2).map((p): Pt => [round4(snap(p[0], 1 / 12)), round4(snap(p[1], 1 / 12))]);
  return simple.length >= 3 ? simple : undefined;
}
