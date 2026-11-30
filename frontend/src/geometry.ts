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
