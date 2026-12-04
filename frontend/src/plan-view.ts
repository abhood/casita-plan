import { LitElement, css, html, nothing, svg, type PropertyValues, type SVGTemplateResult } from "lit";
import { fireMoreInfo } from "./api";
import { devicePopover, fanPopover, renderDevice, type Ctx, type PopButton, type PopInfo, type Popover } from "./devices";
import { bulbSpacing, drawPath, finishFor, glassFor, modelFor, paramsFor, pathBulbs, sizeFor, type DrawOpts } from "./fixtures";
import {
  bearing, centroid, dist, fmtLen, fovPolygon, headingVectors, pointInPolygon, polygonArea, projectToSegment, pts, roomFromWalls, round4,
  segmentRect, sensorToPlan, snap,
} from "./geometry";
import { OBJECT_TYPES, renderObject } from "./objects";
import type {
  Collection, CoverageMap, Device, Floor, Hass, Heatmap, LayerKey, Light, Opening, PlanDoc, Pt, Room, Sensor, Track, TrackPayload, Wall,
  Zone,
} from "./types";
import { DEFAULT_LAYERS } from "./types";

const WALL = "#eef1f5";
const GLASS = "#7cc4ff";
const OPEN = "#ff9f43";
const TRACK_COLORS = ["#ff5d8f", "#4dd4ff", "#a3ff5c", "#ffd23f", "#c78bff", "#ff8c42", "#5cffc8", "#ff6b6b"];
const SENSOR_COLORS = ["#ff8c1a", "#29b6f6", "#ab47bc", "#66bb6a", "#ef5350", "#ffee58"];
const GLOW: Record<string, number> = {
  recessed: 4.5, fan: 7, chandelier: 8, flush: 6, vanity: 4, pendant: 5, lamp: 4.5, flood: 11, sconce: 4, bulb: 4, string: 1.6,
};

export type Tool = "select" | "pan" | "add-radar" | "add-presence" | "add-light" | "add-camera" | "add-label" | "add-wall" |
  "add-zone" | "add-ignore" | "add-room" | "add-device" | "add-opening" | "add-object" | "measure" | "auto-room" | "bg-scale" |
  "calibrate";

/** Opening kinds drawn with a swing: the tool gives them a hinge and swing_to, so "Flip swing side" works. */
const SWINGING = new Set<string>(["door", "double_door", "french_door", "dutch_door", "gate", "casement"]);
/** What a tap on a [data-*] element does (see activate). */
const TAP_SEL = "[data-nav],[data-tap],[data-call],[data-pop],[data-bump]";

interface Drag {
  id: string; coll: Collection; handle: string; start: Pt; orig: any; pointerId: number; moved: boolean;
  /** other selected items moving with it (multi-select) */
  group?: { coll: Collection; id: string; orig: any }[];
}

/** <casita-plan-view>: renders one floor of the plan, live, with pan/zoom and (optionally) editing. */
export class CasitaPlanView extends LitElement {
  static properties = {
    hass: { attribute: false },
    plan: { attribute: false },
    tracks: { attribute: false },
    layers: { attribute: false },
    bgUrl: { attribute: false },
    region: { attribute: false },
    editing: { type: Boolean },
    tool: { attribute: false },
    selected: { attribute: false },
    snapStep: { attribute: false },
    pending: { attribute: false },
    deviceKind: { attribute: false },
    floorId: { attribute: false },
    heatmap: { attribute: false },
    analysis: { attribute: false },
    openingKind: { attribute: false },
    objectType: { attribute: false },
    multi: { attribute: false },
    suggestions: { attribute: false },
    calPoints: { attribute: false },
    placeEntity: { attribute: false },
  };

  hass!: Hass;
  plan!: PlanDoc;
  tracks: TrackPayload = { ts: 0, tracks: [], raw: [] };
  layers: Record<LayerKey, boolean> = { ...DEFAULT_LAYERS };
  bgUrl?: string;
  /** The background failed to load (usually a signed URL that went stale after a Home Assistant restart). */
  private bgError = (): void => {
    this.dispatchEvent(new CustomEvent("casita-bg-error", { bubbles: true, composed: true }));
  };
  region?: [number, number, number, number];
  editing = false;
  tool: Tool = "select";
  selected?: string;
  snapStep = 1 / 12;
  /** polygon / wall being drawn by an add-* tool */
  pending: Pt[] = [];
  /** device kind placed by the add-device tool */
  deviceKind: Device["kind"] = "thermostat";
  /** which floor to show (default: the first) */
  floorId?: string;
  /** detection heatmap (layer "heatmap") and radar coverage analysis (layer "analysis") from the integration */
  heatmap?: Heatmap;
  analysis?: CoverageMap;
  /** door / window kind placed by add-opening, furniture type placed by add-object */
  openingKind: Opening["kind"] = "door";
  objectType = "sofa";
  /** extra selected ids (shift-click) */
  multi: string[] = [];
  /** suggested ignore zones (learning) drawn dashed until accepted */
  suggestions: Pt[][] = [];
  /** calibration: plan points already clicked */
  calPoints: Pt[] = [];
  /** entity bound to the next light placed (unplaced-lights tray) */
  placeEntity?: string;
  /** measure tool result */
  private measure?: [Pt, Pt];
  /** open popover (fan speeds, vacuum, car, thermostat): what it is for and where */
  private pop?: { kind: string; id: string; at: Pt };
  /** thermostat targets bumped with +/- but not yet confirmed by HA (debounced) */
  private pendingTemps = new Map<string, { value: number; timer: number; until: number }>();

  private vb = { x: 0, y: 0, w: 52, h: 59 };
  private vbInit = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private panStart?: { cx: number; cy: number; vb: { x: number; y: number; w: number; h: number } };
  private pinchStart?: { d: number; vb: { x: number; y: number; w: number; h: number }; mid: Pt };
  private drag?: Drag;
  private tapStart?: { x: number; y: number; t: number; target: Element | null };
  private longPress?: number;
  private trails = new Map<number, Array<[number, number, number]>>();
  private hover?: Pt;

  get floor(): Floor { return this.plan.floors.find((f) => f.id === this.floorId) ?? this.plan.floors[0]; }

  get units(): "ft" | "m" { return this.plan?.display_units === "m" ? "m" : "ft"; }

  // ------------------------------------------------------------------------------------------------ lifecycle
  protected willUpdate(changed: PropertyValues): void {
    if ((changed.has("plan") || changed.has("region")) && this.plan && !this.vbInit) this.fit();
    if (changed.has("floorId") && changed.get("floorId") !== undefined && this.plan) this.fit();
    if (changed.has("tool")) this.measure = undefined;
    if (changed.has("tracks")) this.updateTrails();
  }

  fit(): void {
    const [x0, y0, x1, y1] = this.region ?? this.floor.extent;
    this.vb = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    this.vbInit = true;
    this.requestUpdate();
  }

  private updateTrails(): void {
    const now = Date.now() / 1000;
    const seen = new Set<number>();
    for (const t of this.tracks.tracks) {
      seen.add(t.id);
      const tr = this.trails.get(t.id) ?? [];
      const last = tr[tr.length - 1];
      if (!last || Math.hypot(last[0] - t.x, last[1] - t.y) > 0.05) tr.push([t.x, t.y, now]);
      this.trails.set(t.id, tr.filter((p) => now - p[2] < 6));
    }
    for (const id of [...this.trails.keys()]) if (!seen.has(id)) this.trails.delete(id);
  }

  // ------------------------------------------------------------------------------------------------ coords
  private svgEl(): SVGSVGElement | null { return this.renderRoot.querySelector("svg.plan"); }

  toPlan(clientX: number, clientY: number): Pt {
    const el = this.svgEl();
    const m = el?.getScreenCTM();
    if (!el || !m) return [0, 0];
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return [p.x, p.y];
  }

  private snapPt(p: Pt, ev?: PointerEvent | MouseEvent, exclude?: string): Pt {
    if (ev?.altKey) return [round4(p[0]), round4(p[1])];
    const v = this.editing ? this.nearVertex(p, exclude) : undefined;
    if (v) return v;
    return [round4(snap(p[0], this.snapStep)), round4(snap(p[1], this.snapStep))];
  }

  /** An existing corner (wall end, room / zone corner, opening end) close to p, to snap to. */
  private nearVertex(p: Pt, exclude?: string): Pt | undefined {
    const f = this.floor;
    const r = Math.max(0.2, this.vb.w / 140);
    let best: Pt | undefined, bd = r;
    const consider = (q: Pt) => { const d = dist(p, q); if (d < bd) { bd = d; best = q; } };
    for (const w of f.walls) if (w.id !== exclude) { consider(w.a); consider(w.b); }
    for (const o of f.openings) if (o.id !== exclude) { consider(o.a); consider(o.b); }
    for (const rm of f.rooms) if (rm.id !== exclude) rm.polygon.forEach(consider);
    for (const z of f.zones ?? []) if (z.id !== exclude) z.polygon.forEach(consider);
    for (const q of this.pending) consider(q);
    return best ? [best[0], best[1]] : undefined;
  }

  /** p moved onto the nearest wall centre line (for doors and windows), if one is within 1.5 ft. */
  private onWall(p: Pt): { q: Pt; wall?: Wall } {
    let best: { q: Pt; wall?: Wall } = { q: p }, bd = 1.5;
    for (const w of this.floor.walls) {
      const r = projectToSegment(p, w.a, w.b);
      if (r.d < bd) { bd = r.d; best = { q: [round4(snap(r.q[0], 1 / 12)), round4(snap(r.q[1], 1 / 12))], wall: w }; }
    }
    return best;
  }

  // ------------------------------------------------------------------------------------------------ events
  private onWheel(ev: WheelEvent): void {
    ev.preventDefault();
    const p = this.toPlan(ev.clientX, ev.clientY);
    const f = Math.pow(1.0015, ev.deltaY);
    this.zoomAt(p, f);
  }

  private zoomAt(p: Pt, f: number, base = this.vb): void {
    const w = Math.min(200, Math.max(2, base.w * f));
    const k = w / base.w;
    this.vb = { x: p[0] - (p[0] - base.x) * k, y: p[1] - (p[1] - base.y) * k, w, h: base.h * k };
    this.requestUpdate();
  }

  private onPointerDown(ev: PointerEvent): void {
    const svgEl = this.svgEl();
    if (!svgEl) return;
    svgEl.setPointerCapture(ev.pointerId);
    this.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.drag = undefined;
      this.pinchStart = { d: Math.hypot(a.x - b.x, a.y - b.y), vb: { ...this.vb }, mid: this.toPlan((a.x + b.x) / 2, (a.y + b.y) / 2) };
      this.panStart = undefined;
      return;
    }
    const target = ev.composedPath()[0] as Element;
    const p = this.toPlan(ev.clientX, ev.clientY);

    if (this.editing && this.tool !== "select" && this.tool !== "pan" && ev.button === 0) {
      const raw = this.tool === "measure" || this.tool === "bg-scale" || this.tool === "calibrate" || this.tool === "auto-room";
      this.placeTool(raw ? (this.tool === "measure" && !ev.altKey ? this.nearVertex(p) ?? p : p) : this.snapPt(p, ev), ev);
      return;
    }

    const hit = (target as Element).closest?.("[data-id]") as SVGElement | null;
    if (this.editing && this.tool === "select" && hit && ev.button === 0) {
      const id = hit.dataset.id!;
      const coll = hit.dataset.coll as Collection;
      const handle = hit.dataset.handle ?? "body";
      const item = ((this.floor[coll] as any[] | undefined) ?? []).find((i: any) => i.id === id);
      if (item) {
        if (ev.shiftKey && this.selected && this.selected !== id) {
          // shift-click: add to / remove from the multi-selection
          const m = new Set(this.multi);
          if (m.has(id)) m.delete(id); else m.add(id);
          this.multi = [...m];
          this.dispatch("multi", { ids: this.multi });
          this.requestUpdate();
          return;
        }
        if (this.selected !== id && !this.multi.includes(id)) { this.multi = []; this.dispatch("multi", { ids: [] }); }
        this.selected = id;
        this.dispatch("select", { id });
        if (handle.startsWith("v:") && ev.altKey && (coll === "rooms" || coll === "zones")) {
          const poly = (item as Room | Zone).polygon;
          if (poly.length > 3) { poly.splice(Number(handle.slice(2)), 1); this.dispatch("plan-commit", {}); }
          return;
        }
        if ((item as any).managed_by && handle === "body" && !ev.shiftKey) {
          // managed objects can still be moved; the inspector warns and offers Detach
        }
        const group = handle === "body" ? this.multi.filter((m) => m !== id).map((m) => this.findItem(m))
          .filter((x): x is { coll: Collection; item: any } => !!x).map((x) => ({ coll: x.coll, id: x.item.id, orig: structuredClone(x.item) })) : [];
        this.drag = { id, coll, handle, start: p, orig: structuredClone(item), pointerId: ev.pointerId, moved: false, group };
        return;
      }
    }
    if (this.editing && this.tool === "select" && !hit && ev.button === 0) {
      this.selected = undefined;
      this.multi = [];
      this.dispatch("select", { id: undefined });
      this.dispatch("multi", { ids: [] });
    }
    // view mode taps
    this.tapStart = { x: ev.clientX, y: ev.clientY, t: Date.now(), target: (target as Element).closest?.(TAP_SEL) ?? null };
    if (this.tapStart.target) {
      const ds = (this.tapStart.target as SVGElement).dataset;
      const ent = ds.tap ?? ds.entity;
      if (ent) this.longPress = window.setTimeout(() => { this.longPress = undefined; this.tapStart = undefined; this.pop = undefined; fireMoreInfo(this, ent); }, 550);
    }
    this.panStart = { cx: ev.clientX, cy: ev.clientY, vb: { ...this.vb } };
  }

  private onPointerMove(ev: PointerEvent): void {
    if (this.pointers.has(ev.pointerId)) this.pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (this.editing && this.tool !== "select" && this.pending.length) {
      const q = this.toPlan(ev.clientX, ev.clientY);
      this.hover = this.tool === "add-opening" ? this.onWall(q).q : this.tool === "measure" || this.tool === "bg-scale" ? q : this.snapPt(q, ev);
      this.requestUpdate();
    }
    if (this.pinchStart && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      this.zoomAt(this.pinchStart.mid, this.pinchStart.d / Math.max(d, 1), this.pinchStart.vb);
      return;
    }
    if (this.drag && this.drag.pointerId === ev.pointerId) {
      this.applyDrag(this.toPlan(ev.clientX, ev.clientY), ev);
      return;
    }
    if (this.panStart) {
      const dx = ev.clientX - this.panStart.cx, dy = ev.clientY - this.panStart.cy;
      if (Math.hypot(dx, dy) > 6 && this.longPress) { clearTimeout(this.longPress); this.longPress = undefined; }
      const el = this.svgEl();
      if (!el) return;
      const k = this.panStart.vb.w / el.clientWidth;
      const kk = Math.max(k, this.panStart.vb.h / el.clientHeight);
      this.vb = { ...this.vb, x: this.panStart.vb.x - dx * kk, y: this.panStart.vb.y - dy * kk };
      this.requestUpdate();
    }
  }

  private onPointerUp(ev: PointerEvent): void {
    this.pointers.delete(ev.pointerId);
    if (this.pointers.size < 2) this.pinchStart = undefined;
    if (this.longPress) { clearTimeout(this.longPress); this.longPress = undefined; }
    if (this.drag && this.drag.pointerId === ev.pointerId) {
      const moved = this.drag.moved;
      this.drag = undefined;
      if (moved) this.dispatch("plan-commit", {});
      return;
    }
    const tap = this.tapStart;
    this.tapStart = undefined;
    this.panStart = undefined;
    if (!tap || Math.hypot(ev.clientX - tap.x, ev.clientY - tap.y) >= 8 || Date.now() - tap.t >= 550) return;
    if (!tap.target) {
      if (this.pop) { this.pop = undefined; this.requestUpdate(); }
      return;
    }
    this.activate(tap.target as SVGElement);
  }

  /** A tap on an interactive element: service call, thermostat bump, popover opener, toggle or more-info. */
  private activate(el: SVGElement): void {
    const ds = el.dataset;
    if (this.editing) {
      if (ds.tap ?? ds.entity) fireMoreInfo(this, (ds.tap ?? ds.entity)!);
      return;
    }
    if (ds.nav) { this.navigate(ds.nav); return; }
    if (ds.bump) {
      const [ent, delta] = ds.bump.split("|");
      this.bumpTemp(ent, Number(delta));
      return;
    }
    if (ds.call && ds.entity) {
      const [domain, service] = ds.call.split(".");
      if (ds.confirm && !confirm(ds.confirm)) return;
      this.hass.callService(domain, service, { entity_id: ds.entity, ...(ds.payload ? JSON.parse(ds.payload) : {}) });
      return;
    }
    if (ds.pop) {
      const [kind, id] = ds.pop.split(":");
      const same = this.pop && this.pop.kind === kind && this.pop.id === id;
      this.pop = same ? undefined : { kind, id, at: this.toPlanFromEl(el) };
      this.requestUpdate();
      return;
    }
    const ent = ds.tap;
    if (!ent) return;
    if ((ds.action ?? "more-info") === "toggle") {
      const domain = ent.split(".")[0];
      this.hass.callService(["light", "switch", "fan", "input_boolean"].includes(domain) ? domain : "homeassistant", "toggle", { entity_id: ent });
    } else fireMoreInfo(this, ent);
  }

  /** Centre of an element in plan coordinates (where a popover points). */
  private toPlanFromEl(el: SVGElement): Pt {
    const r = el.getBoundingClientRect();
    return this.toPlan(r.left + r.width / 2, r.top + r.height / 2);
  }

  private runButton(b: PopButton): void {
    if (b.disabled) return;
    if (b.more) { this.openMore(b.more); return; }
    if (b.nav) { this.navigate(b.nav); return; }
    if (b.bump) { this.bumpTemp(b.bump.entity, b.bump.delta); return; }
    if (b.call) {
      if (b.confirm && !confirm(b.confirm)) return;
      this.hass.callService(b.call.domain, b.call.service, b.call.data);
    }
  }

  /** Thermostat +/-: show the new target at once, send it after a short pause so several taps make one call. */
  private bumpTemp(entity: string, delta: number): void {
    const s = this.hass?.states[entity];
    if (!s) return;
    const a = s.attributes;
    const prev = this.pendingTemps.get(entity);
    if (prev) clearTimeout(prev.timer);
    const lo = typeof a.min_temp === "number" ? a.min_temp : -Infinity, hi = typeof a.max_temp === "number" ? a.max_temp : Infinity;
    const clamp = (v: number) => Math.round(Math.min(hi, Math.max(lo, v)) * 10) / 10;
    if (typeof a.temperature !== "number" && typeof a.target_temp_low === "number") {
      // range mode: shift both ends
      this.hass.callService("climate", "set_temperature", { entity_id: entity, target_temp_low: clamp(a.target_temp_low + delta),
        target_temp_high: clamp(a.target_temp_high + delta) });
      return;
    }
    const value = clamp((prev?.value ?? (typeof a.temperature === "number" ? a.temperature : 70)) + delta);
    const timer = window.setTimeout(() => {
      this.hass.callService("climate", "set_temperature", { entity_id: entity, temperature: value });
      const p = this.pendingTemps.get(entity);
      if (p) p.until = Date.now() + 8000;          // keep showing it until HA reports it (or 8 s pass)
    }, 700);
    this.pendingTemps.set(entity, { value, timer, until: Infinity });
    this.requestUpdate();
  }

  private pendingTemp = (entity: string): number | undefined => {
    const p = this.pendingTemps.get(entity);
    if (!p) return undefined;
    const t = this.hass?.states[entity]?.attributes.temperature;
    if ((t === p.value && p.until !== Infinity) || Date.now() > p.until) { this.pendingTemps.delete(entity); return undefined; }
    return p.value;
  };

  private ctx(): Ctx {
    return {
      st: (id?: string) => (id ? this.hass?.states[id] : undefined), editing: this.editing,
      tempUnit: this.hass?.config?.unit_system?.temperature ?? "°F", pendingTemp: this.pendingTemp,
    };
  }

  private onContextMenu = (e: Event): void => {
    const t = (e.composedPath()[0] as Element).closest?.(TAP_SEL) as SVGElement | null;
    if (!t) return;
    e.preventDefault();
    // a touch long-press fires both the long-press timer and contextmenu: open more-info only once
    if (this.longPress) { clearTimeout(this.longPress); this.longPress = undefined; }
    else if (!this.tapStart) return;             // the long-press timer already opened it
    this.tapStart = undefined;
    const ent = t.dataset.tap ?? t.dataset.entity;
    if (ent) { this.pop = undefined; fireMoreInfo(this, ent); }
  };

  private onDblClick(ev: MouseEvent): void {
    if (this.editing && (this.tool === "add-zone" || this.tool === "add-ignore" || this.tool === "add-room")) {
      this.finishPolygon();
      return;
    }
    if (this.editing && this.tool === "select") {
      // insert a vertex on the selected room/zone edge nearest the click
      const sel = this.selected && this.findItem(this.selected);
      if (sel && (sel.coll === "rooms" || sel.coll === "zones")) {
        const p = this.snapPt(this.toPlan(ev.clientX, ev.clientY), ev);
        const poly = (sel.item as Room).polygon;
        let best = 0, bd = Infinity;
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], b = poly[(i + 1) % poly.length];
          const d = Math.hypot(p[0] - (a[0] + b[0]) / 2, p[1] - (a[1] + b[1]) / 2);
          if (d < bd) { bd = d; best = i; }
        }
        poly.splice(best + 1, 0, p);
        this.dispatch("plan-commit", {});
        return;
      }
    }
    if (!this.editing) this.fit();
  }

  // ------------------------------------------------------------------------------------------------ editing
  findItem(id: string): { coll: Collection; item: any } | undefined {
    for (const coll of ["sensors", "lights", "devices", "openings", "walls", "zones", "rooms", "labels", "objects"] as Collection[]) {
      const item = ((this.floor[coll] as any[] | undefined) ?? []).find((i) => i.id === id);
      if (item) return { coll, item };
    }
    return undefined;
  }

  private applyDrag(p: Pt, ev: PointerEvent): void {
    const d = this.drag!;
    const item: any = ((this.floor[d.coll] as any[] | undefined) ?? []).find((i) => i.id === d.id);
    if (!item) return;
    const dx = p[0] - d.start[0], dy = p[1] - d.start[1];
    if (!d.moved && Math.hypot(dx, dy) < 0.05) return;
    d.moved = true;
    const mv = (q: Pt): Pt => [round4(snap(q[0] + dx, ev.altKey ? 0 : this.snapStep)), round4(snap(q[1] + dy, ev.altKey ? 0 : this.snapStep))];
    const o = d.orig;
    if (d.handle === "heading") {
      let h = bearing(item.at, p);
      if (!ev.shiftKey) h = Math.round(h / 5) * 5;
      item.heading = round4(h % 360);
    } else if (d.handle === "a" || d.handle === "b") {
      item[d.handle] = d.coll === "openings" ? this.onWall(p).q : this.snapPt(p, ev, item.id);
    } else if (d.handle.startsWith("v:")) {
      item.polygon[Number(d.handle.slice(2))] = this.snapPt(p, ev, item.id);
    } else {
      const move = (it: any, orig: any) => {
        if (orig.at) it.at = mv(orig.at);
        if (orig.a) { it.a = mv(orig.a); it.b = mv(orig.b); }
        if (orig.hinge) { it.hinge = mv(orig.hinge); it.swing_to = mv(orig.swing_to); }
        if (orig.polygon) it.polygon = orig.polygon.map(mv);
        if (orig.path) it.path = orig.path.map(mv);
        if (orig.label_at) it.label_at = mv(orig.label_at);
      };
      move(item, o);
      for (const g of d.group ?? []) {
        const it = ((this.floor[g.coll] as any[] | undefined) ?? []).find((i) => i.id === g.id);
        if (it) move(it, g.orig);
      }
    }
    this.dispatch("plan-change", {});
    this.requestUpdate();
  }

  private uniqueId(prefix: string): string {
    const ids = new Set<string>();
    for (const f of this.plan.floors) for (const c of Object.values(f)) if (Array.isArray(c)) for (const i of c as any[]) if (i?.id) ids.add(i.id);
    let n = 1;
    while (ids.has(`${prefix}_${n}`)) n++;
    return `${prefix}_${n}`;
  }

  private placeTool(p: Pt, _ev: PointerEvent): void {
    const f = this.floor;
    const roomAt = (q: Pt) => f.rooms.find((r) => pointInPolygon(q, r.polygon))?.id;
    let created: { coll: Collection; item: any } | undefined;
    switch (this.tool) {
      case "add-radar": {
        const room = roomAt(p);
        created = { coll: "sensors", item: { id: this.uniqueId("radar"), kind: "ld2450", at: p, heading: 180, fov: 120, range: 19.7,
          height: 6, mirror: false, device: "", coverage: room ? [room] : [], status: "proposed" } };
        break;
      }
      case "add-presence": {
        const room = roomAt(p);
        created = { coll: "sensors", item: { id: this.uniqueId("presence"), kind: "occupancy", at: p, entity: "", rooms: room ? [room] : [] } };
        break;
      }
      case "add-camera":
        created = { coll: "sensors", item: { id: this.uniqueId("camera"), kind: "camera", at: p, heading: 180, fov: 95, range: 30, entity: "" } };
        break;
      case "add-light": {
        const ent = this.placeEntity;
        const base = ent ? ent.split(".")[1] : "light";
        created = { coll: "lights", item: { id: this.uniqueId(base.replace(/[^a-z0-9_]/g, "_")), style: "bulb", at: p, entity: ent ?? "", size: 0.6 } };
        break;
      }
      case "add-object": {
        const t = this.objectType;
        const def = OBJECT_TYPES[t] ?? OBJECT_TYPES.rect;
        const item: any = { id: this.uniqueId(t), type: t, at: p };
        if (t === "text") item.text = "Text";
        else if (t === "polygon") item.polygon = [[p[0] - 1, p[1] - 1], [p[0] + 1, p[1] - 1], [p[0] + 1, p[1] + 1], [p[0] - 1, p[1] + 1]];
        else { item.w = def[1]; item.d = def[2]; item.rotate = 0; }
        created = { coll: "objects", item };
        break;
      }
      case "add-opening": {
        const { q, wall } = this.onWall(p);
        if (!this.pending.length) { this.pending = [q]; this.requestUpdate(); return; }
        const a = this.pending[0];
        this.pending = [];
        if (dist(a, q) < 0.5) { this.requestUpdate(); return; }
        const item: any = { id: this.uniqueId(this.openingKind), kind: this.openingKind, a, b: q };
        if (SWINGING.has(this.openingKind)) {
          // hinge at the first end, swinging 90 degrees to the left of a -> b (flip it in the inspector)
          const L = dist(a, q), n: Pt = [-(q[1] - a[1]) / L, (q[0] - a[0]) / L];
          item.hinge = a;
          item.swing_to = [round4(a[0] + n[0] * L), round4(a[1] + n[1] * L)];
        }
        if (wall?.exterior && this.openingKind === "opening") item.kind = "door";
        created = { coll: "openings", item };
        break;
      }
      case "measure": case "bg-scale": {
        if (!this.pending.length) { this.pending = [p]; this.measure = undefined; this.requestUpdate(); return; }
        const a = this.pending[0];
        this.pending = [];
        if (this.tool === "bg-scale") { this.dispatch("bg-scale", { a, b: p }); return; }
        this.measure = [a, p];
        this.requestUpdate();
        return;
      }
      case "auto-room": {
        const poly = roomFromWalls(p, f.walls, f.extent);
        if (!poly) { this.dispatch("notice", { text: "No closed room there: the walls around that point leave a gap (or the point is inside a wall)." }); return; }
        const n = f.rooms.length + 1;
        created = { coll: "rooms", item: { id: this.uniqueId("room"), name: `Room ${n}`, polygon: poly } };
        break;
      }
      case "calibrate":
        this.dispatch("cal-point", { p });
        return;
      case "add-label":
        created = { coll: "labels", item: { id: this.uniqueId("label"), text: "Label", at: p, size: 1 } };
        break;
      case "add-device": {
        const k = this.deviceKind;
        const item: any = { id: this.uniqueId(k), kind: k, at: p };
        if (k === "thermostat") item.variant = "simple";
        if (k === "appliance") item.type = "washer";
        if (k === "reading") item.sensor_type = "auto";
        if (k === "alarm") item.alarm_type = "smoke";
        if (k === "cover") { item.length = 3; item.cover_type = "blind"; }
        if (k === "energy") item.variant = "full";
        created = { coll: "devices", item };
        break;
      }
      case "add-wall":
        if (!this.pending.length) { this.pending = [p]; this.requestUpdate(); return; }
        created = { coll: "walls", item: { id: this.uniqueId("wall"), a: this.pending[0], b: p, thickness: 0.36 } };
        this.pending = [];
        break;
      case "add-zone": case "add-ignore": case "add-room": {
        if (this.pending.length >= 3 && Math.hypot(p[0] - this.pending[0][0], p[1] - this.pending[0][1]) < 0.6) {
          this.finishPolygon();
          return;
        }
        this.pending = [...this.pending, p];
        this.requestUpdate();
        return;
      }
      default:
        return;
    }
    if (created) this.commitNew(created.coll, created.item);
  }

  private finishPolygon(): void {
    const poly = this.pending;
    this.pending = [];
    if (poly.length < 3) { this.requestUpdate(); return; }
    if (this.tool === "add-room") this.commitNew("rooms", { id: this.uniqueId("room"), name: "New room", polygon: poly });
    else this.commitNew("zones", { id: this.uniqueId(this.tool === "add-ignore" ? "ignore" : "zone"),
      kind: this.tool === "add-ignore" ? "ignore" : "zone", name: this.tool === "add-ignore" ? "Ignore" : "Zone", polygon: poly });
  }

  private commitNew(coll: Collection, item: any): void {
    if (!this.floor[coll]) (this.floor as any)[coll] = [];
    (this.floor[coll] as any[]).push(item);
    this.selected = item.id;
    this.dispatch("plan-commit", {});
    this.dispatch("select", { id: item.id });
    this.dispatch("tool-done", { id: item.id });
  }

  private dispatch(name: string, detail: Record<string, unknown>): void {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  // ------------------------------------------------------------------------------------------------ state helpers
  private st(id?: string) { return id ? this.hass?.states[id] : undefined; }
  private isOn(id?: string): boolean {
    const s = this.st(id)?.state;
    return s === "on" || s === "open" || s === "opening" || s === "closing" || s === "unlocked" || s === "detected";
  }

  private occupiedRooms(): Set<string> {
    const out = new Set<string>(this.tracks.present_rooms ?? []);
    for (const t of this.tracks.tracks) if (t.confirmed && !t.kind && t.room) out.add(t.room);
    return out;
  }

  // ------------------------------------------------------------------------------------------------ render
  protected render() {
    if (!this.plan) return html`<div class="empty">Loading plan…</div>`;
    const f = this.floor;
    const L = this.layers;
    const vb = this.vb;
    const occupied = this.occupiedRooms();
    const sel = this.selected;
    const ext = (f as any).background?.extent ?? this.plan.background?.extent ?? f.extent;
    const tracks = this.tracks.tracks.filter((t) => !t.floor || t.floor === f.id);
    return html`
      <svg class="plan ${this.editing ? "editing" : ""} tool-${this.tool}" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}"
        preserveAspectRatio="xMidYMid meet"
        @wheel=${this.onWheel} @pointerdown=${this.onPointerDown} @pointermove=${this.onPointerMove}
        @pointerup=${this.onPointerUp} @pointercancel=${this.onPointerUp} @dblclick=${this.onDblClick}
        @contextmenu=${this.onContextMenu}>
        <defs>
          ${this.renderWallMask(f)}
          ${this.renderLightDefs(f)}
          ${this.renderCoverageClips(f)}
        </defs>
        ${L.background && this.bgUrl ? svg`<image href=${this.bgUrl} x=${ext[0]} y=${ext[1]} width=${ext[2] - ext[0]}
            height=${ext[3] - ext[1]} preserveAspectRatio="xMidYMid meet" class="bg" @error=${this.bgError}></image>` : nothing}
        ${L.rooms ? f.rooms.map((r) => this.renderRoom(r, occupied.has(r.id), sel === r.id || this.multi.includes(r.id))) : nothing}
        ${L.objects ? (f.objects ?? []).map((o) => renderObject(o as any, this.editing ? o.id : undefined, sel === o.id || this.multi.includes(o.id))) : nothing}
        ${L.analysis && this.analysis ? this.renderAnalysis(this.analysis) : nothing}
        ${L.heatmap && this.heatmap ? this.renderHeatmap(this.heatmap) : nothing}
        ${L.zones ? (f.zones ?? []).map((z) => this.renderZone(z, sel === z.id)) : nothing}
        ${L.coverage || this.editing ? (f.sensors ?? []).filter((s) => s.kind === "ld2450").map((s) => this.renderCoverage(s, sel === s.id)) : nothing}
        ${L.lights ? this.renderGlows(f) : nothing}
        ${L.walls ? svg`<g class="walls" mask="url(#wallmask)">${f.walls.map((w) => this.renderWall(w))}</g>` : nothing}
        ${L.openings ? f.openings.map((o) => this.renderOpening(o, sel === o.id)) : nothing}
        ${L.lights ? f.lights.map((l) => this.renderLight(l, sel === l.id)) : nothing}
        ${L.sensors || L.cameras ? (f.sensors ?? []).map((s) => this.renderSensor(s, sel === s.id)) : nothing}
        ${L.devices ? (f.devices ?? []).map((d) => renderDevice(d, this.ctx(), sel === d.id)) : nothing}
        ${L.labels ? this.renderLabels(f) : nothing}
        ${L.raw ? this.renderRaw(f) : nothing}
        ${L.tracks ? this.renderTracks(tracks) : nothing}
        ${this.suggestions.length ? svg`<g class="suggest" pointer-events="none">${this.suggestions.map((poly) => svg`<polygon points=${pts(poly)}></polygon>`)}</g>` : nothing}
        ${this.editing ? this.renderSelectedOverlay() : nothing}
        ${this.editing && this.pending.length ? this.renderPending() : nothing}
        ${this.measure ? this.renderMeasure(this.measure[0], this.measure[1]) : nothing}
        ${this.calPoints.length ? svg`<g class="calpts" pointer-events="none">${this.calPoints.map((q, i) => svg`<circle cx=${q[0]} cy=${q[1]} r="0.35"></circle>
          <text x=${q[0]} y=${q[1] - 0.6}>${i + 1}</text>`)}</g>` : nothing}
      </svg>
      ${!this.editing && this.pop ? this.renderPopover() : nothing}`;
  }

  private renderWallMask(f: Floor): SVGTemplateResult {
    const [x0, y0, x1, y1] = f.extent;
    return svg`<mask id="wallmask" maskUnits="userSpaceOnUse" x=${x0 - 5} y=${y0 - 5} width=${x1 - x0 + 10} height=${y1 - y0 + 10}>
      <rect x=${x0 - 5} y=${y0 - 5} width=${x1 - x0 + 10} height=${y1 - y0 + 10} fill="white"></rect>
      ${f.openings.filter((o) => o.cut !== false).map((o) => svg`<polygon points=${pts(segmentRect(o.a, o.b, 1.4))} fill="black"></polygon>`)}
    </mask>`;
  }

  private renderRoom(r: Room, occupied: boolean, selected: boolean): SVGTemplateResult {
    return svg`<polygon class="room ${occupied ? "occupied" : ""} ${selected ? "sel" : ""}" points=${pts(r.polygon)}
      data-id=${this.editing ? r.id : nothing} data-coll="rooms"></polygon>`;
  }

  private renderZone(z: Zone, selected: boolean): SVGTemplateResult {
    const occ = this.tracks.tracks.some((t) => t.confirmed && !t.kind && t.zones.includes(z.id));
    const c = centroid(z.polygon);
    return svg`<g class="zone ${z.kind} ${occ ? "occupied" : ""} ${selected ? "sel" : ""}" data-id=${this.editing ? z.id : nothing} data-coll="zones">
      <polygon points=${pts(z.polygon)}></polygon>
      ${this.editing || occ ? svg`<text x=${c[0]} y=${c[1]} class="zlabel">${z.name ?? z.id}</text>` : nothing}
    </g>`;
  }

  private renderCoverageClips(f: Floor): SVGTemplateResult[] {
    const rooms = new Map(f.rooms.map((r) => [r.id, r]));
    return (f.sensors ?? []).filter((s) => s.kind === "ld2450" && s.coverage?.length).map((s) => svg`
      <clipPath id=${`cov-${s.id}`}>${s.coverage!.map((id) => rooms.get(id)).filter(Boolean).map((r) =>
        svg`<polygon points=${pts(r!.polygon)}></polygon>`)}</clipPath>`);
  }

  private renderCoverage(s: Sensor, selected: boolean): SVGTemplateResult {
    const color = this.sensorColor(s.id);
    const wedge = pts(fovPolygon(s.at, s.heading ?? 0, s.fov ?? 120, s.range ?? 19.7));
    return svg`<g class="coverage" pointer-events="none">
      <polygon points=${wedge} fill=${color} fill-opacity=${selected ? 0.22 : 0.12}
        clip-path=${s.coverage?.length ? `url(#cov-${s.id})` : nothing}></polygon>
      ${selected ? svg`<polygon points=${wedge} fill="none" stroke=${color} stroke-width="0.06" stroke-dasharray="0.3 0.2"></polygon>` : nothing}
    </g>`;
  }

  private renderWall(w: Wall): SVGTemplateResult {
    return svg`<polygon class="wall ${w.style ?? ""}" points=${pts(segmentRect(w.a, w.b, w.thickness))}
      data-id=${this.editing ? w.id : nothing} data-coll="walls"></polygon>`;
  }

  private renderOpening(o: Opening, selected: boolean): SVGTemplateResult {
    const open = this.isOn(o.entity);
    const col = open ? OPEN : WALL;
    const editAttrs = { id: this.editing ? o.id : undefined };
    const tap = !this.editing && o.entity ? o.entity : undefined;
    const lockSt = this.st(o.lock)?.state;
    const mid: Pt = [(o.a[0] + o.b[0]) / 2, (o.a[1] + o.b[1]) / 2];
    const dx = o.b[0] - o.a[0], dy = o.b[1] - o.a[1];
    const L = Math.hypot(dx, dy) || 1;
    const n: Pt = [-dy / L, dx / L];
    let body: SVGTemplateResult;
    const u: Pt = [dx / L, dy / L];
    // which side of the wall leaves swing to (the swing_to side, else the left of a -> b)
    const side = o.swing_to ? Math.sign((o.swing_to[0] - o.a[0]) * n[0] + (o.swing_to[1] - o.a[1]) * n[1]) || 1 : 1;
    const at = (p: Pt, t: number, k: number): Pt => [p[0] + u[0] * t + n[0] * k, p[1] + u[1] * t + n[1] * k];
    const xy = (p: Pt) => `${p[0]},${p[1]}`;
    const showOpen = o.entity ? open : true;
    /** a leaf hinged at `h`, `len` long, lying toward `dir` (+1 = toward b) when closed, swung 90° to `side` when shown open */
    const leaf = (h: Pt, dir: number, len: number, color = col, dash?: string, swing = showOpen) => {
      const closed = at(h, dir * len, 0), opened = at(h, 0, side * len);
      const sweep = dir * side > 0 ? 1 : 0;
      const end = swing ? opened : closed;
      return svg`<path d=${`M${xy(closed)}A${len},${len} 0 0 ${sweep} ${xy(opened)}`} stroke=${color} stroke-opacity=${open ? 0.9 : 0.45}
          stroke-width="0.04" fill="none"></path>
        <path d=${`M${xy(h)}L${xy(end)}`} stroke=${color} stroke-width=${open ? 0.12 : 0.09} stroke-linecap="round"
          stroke-dasharray=${dash ?? nothing}></path>`;
    };
    const winLines = (glass = open ? OPEN : GLASS) => {
      const off = (k: number): string => `M${xy(at(o.a, 0, k))}L${xy(at(o.b, 0, k))}`;
      return svg`<path d=${off(-0.25) + off(0.25)} stroke=${WALL} stroke-width="0.06" fill="none"></path>
        <path d=${off(0)} stroke=${glass} stroke-width="0.14" fill="none"></path>`;
    };
    if (o.kind === "double_door" || o.kind === "french_door") {
      const c = o.kind === "french_door" && !open ? GLASS : col;
      body = svg`${leaf(o.a, 1, L / 2, c)}${leaf(o.b, -1, L / 2, c)}`;
    } else if (o.kind === "dutch_door") {
      // a door split in two: the top half can open alone (drawn as a second, shorter leaf)
      body = svg`${leaf(o.a, 1, L, col)}<path d=${`M${xy(at(o.a, L * 0.15, 0))}L${xy(at(o.a, L * 0.85, 0))}`} stroke=${WALL}
        stroke-width="0.05" stroke-dasharray="0.08 0.08"></path>`;
    } else if (o.kind === "gate") {
      body = leaf(o.a, 1, L, open ? OPEN : "#b08a5a", "0.1 0.07");
    } else if (o.kind === "casement") {
      body = svg`${winLines()}${o.entity && !open ? nothing : svg`<g opacity=${o.entity ? 1 : 0.5}>${L > 3 ? svg`${leaf(o.a, 1, L / 2, col, undefined, true)}${leaf(o.b, -1, L / 2, col, undefined, true)}`
        : leaf(o.a, 1, L, col, undefined, true)}</g>`}`;
    } else if (o.kind === "bay_window") {
      // three glazed faces projecting out from the wall to the swing side (1.5 ft deep, angled 45°)
      const dpt = Math.min(2, L * 0.3) * side;
      const q: Pt[] = [o.a, at(o.a, Math.abs(dpt), dpt), at(o.b, -Math.abs(dpt), dpt), o.b];
      body = svg`<polyline points=${q.map(xy).join(" ")} fill="none" stroke=${WALL} stroke-width="0.22" stroke-linejoin="round"></polyline>
        <polyline points=${q.map(xy).join(" ")} fill="none" stroke=${open ? OPEN : GLASS} stroke-width="0.1" stroke-linejoin="round"></polyline>`;
    } else if (o.kind === "pocket_door") {
      // the leaf slides into a pocket inside the wall beyond end a
      const slide = showOpen && o.entity ? L - 0.15 : 0;
      body = svg`<polygon points=${pts(segmentRect(at(o.a, -L, 0), o.a, 0.3))} fill="none" stroke=${WALL} stroke-width="0.03"
          stroke-dasharray="0.12 0.08" opacity="0.7"></polygon>
        <polygon points=${pts(segmentRect(at(o.a, -slide, 0), at(o.b, -slide, 0), 0.1))} fill=${open ? OPEN : "#d7dde5"} stroke=${col}
          stroke-width="0.03"></polygon>`;
    } else if (o.kind === "bifold") {
      // panels fold in pairs to the jambs; closed they lie almost flat across the opening
      const pairs = L > 3.5 ? 2 : 1, pw = L / (pairs * 2);
      const zig = (from: Pt, dir: number, folded: boolean): string => {
        const step = folded ? 0.12 : pw, depth = folded ? pw * 0.95 : 0.09;
        return [from, at(from, dir * step, side * depth), at(from, dir * step * 2, 0)].map(xy).join(" ");
      };
      const folded = showOpen && !!o.entity;
      const c = open ? OPEN : "#d7dde5";
      body = svg`<polyline points=${zig(o.a, 1, folded)} fill="none" stroke=${c} stroke-width="0.09" stroke-linejoin="round"></polyline>
        ${pairs === 2 ? svg`<polyline points=${zig(o.b, -1, folded)} fill="none" stroke=${c} stroke-width="0.09" stroke-linejoin="round"></polyline>` : nothing}`;
    } else if (o.kind === "bypass") {
      // two panels on two tracks (closet doors); open: the front panel slides over the back one
      const slide = open ? L / 2 - 0.15 : 0, c = open ? OPEN : "#d7dde5";
      body = svg`<path d=${`M${xy(at(o.a, 0, -0.08))}L${xy(at(o.a, L / 2 + 0.15, -0.08))}`} stroke="#c3ccd7" stroke-width="0.1"></path>
        <path d=${`M${xy(at(o.a, L / 2 - 0.15 - slide, 0.08))}L${xy(at(o.a, L - slide, 0.08))}`} stroke=${c} stroke-width="0.1"></path>`;
    } else if (o.kind === "window") {
      const off = (k: number): string => `M${o.a[0] + n[0] * k},${o.a[1] + n[1] * k}L${o.b[0] + n[0] * k},${o.b[1] + n[1] * k}`;
      body = svg`<path d=${off(-0.25) + off(0.25)} stroke=${WALL} stroke-width="0.06" fill="none"></path>
        <path d=${off(0)} stroke=${open ? OPEN : GLASS} stroke-width="0.14" fill="none"></path>`;
    } else if (o.kind === "slider") {
      const h = 0.5;
      const u: Pt = [dx / L, dy / L];
      const at = (t: number, k: number): string => `${o.a[0] + u[0] * t + n[0] * k},${o.a[1] + u[1] * t + n[1] * k}`;
      // fixed panel: a .. middle (inner track); sliding panel: middle .. b (outer track), which slides over the fixed one when open
      const slide = open ? L / 2 - 0.15 : 0;
      body = svg`<path d=${`M${at(0, -0.1)}L${at(L / 2 + 0.15, -0.1)}`} stroke=${GLASS} stroke-width="0.14"></path>
        <path d=${`M${at(L / 2 - 0.15 - slide, 0.1)}L${at(L - slide, 0.1)}`} stroke=${open ? OPEN : GLASS} stroke-width="0.16"></path>
        ${open ? svg`<path d=${`M${at(L - slide + 0.1, 0)}L${at(L, 0)}`} stroke=${OPEN} stroke-width="0.06" stroke-dasharray="0.18 0.12"></path>` : nothing}
        <path d=${`M${o.a[0] - n[0] * h / 2},${o.a[1] - n[1] * h / 2}l${n[0] * h},${n[1] * h}M${o.b[0] - n[0] * h / 2},${o.b[1] - n[1] * h / 2}l${n[0] * h},${n[1] * h}`}
          stroke=${WALL} stroke-width="0.12"></path>`;
    } else if (o.kind === "garage_door") {
      body = svg`<polygon points=${pts(segmentRect(o.a, o.b, 0.26))} fill=${open ? "rgba(255,159,67,.35)" : "#c9d1db"}
        stroke=${open ? OPEN : WALL} stroke-width="0.05" stroke-dasharray=${open ? "0.4 0.25" : nothing}></polygon>`;
    } else if (o.kind === "barn_door") {
      const slide = open ? 0.6 : 0;
      const a: Pt = [o.a[0] + dx * slide - n[0] * 0.35, o.a[1] + dy * slide - n[1] * 0.35];
      const b: Pt = [o.b[0] + dx * slide - n[0] * 0.35, o.b[1] + dy * slide - n[1] * 0.35];
      body = svg`<polygon points=${pts(segmentRect(a, b, 0.14))} fill="#f4f6f9" stroke="#c3ccd7" stroke-width="0.03"></polygon>`;
    } else if (o.hinge && o.swing_to) {
      const h = o.hinge;
      const far0 = Math.hypot(o.a[0] - h[0], o.a[1] - h[1]) > Math.hypot(o.b[0] - h[0], o.b[1] - h[1]) ? o.a : o.b;
      // the hinge sits on the wall face, a/b on its centre line: move the latch end by the same offset so the closed
      // leaf runs straight along the wall instead of at a slant
      const off = (h[0] - o.a[0]) * n[0] + (h[1] - o.a[1]) * n[1];
      const far: Pt = [far0[0] + n[0] * off, far0[1] + n[1] * off];
      const r = Math.hypot(far[0] - h[0], far[1] - h[1]);
      const ang0 = Math.atan2(far[1] - h[1], far[0] - h[0]);
      const ang1 = Math.atan2(o.swing_to[1] - h[1], o.swing_to[0] - h[0]);
      let d = ang1 - ang0;
      d = ((d + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
      const sweep = d > 0 ? 1 : 0;
      const showOpen = o.entity ? open : true;
      const leafEnd: Pt = showOpen ? [h[0] + r * Math.cos(ang1), h[1] + r * Math.sin(ang1)] : far;
      body = svg`<path d=${`M${far[0]},${far[1]}A${r},${r} 0 0 ${sweep} ${h[0] + r * Math.cos(ang1)},${h[1] + r * Math.sin(ang1)}`}
          stroke=${col} stroke-opacity=${open ? 0.9 : 0.45} stroke-width="0.04" fill="none"></path>
        <path d=${`M${h[0]},${h[1]}L${leafEnd[0]},${leafEnd[1]}`} stroke=${col} stroke-width=${open ? 0.12 : 0.09} stroke-linecap="round"></path>`;
    } else {
      body = svg`<path d=${`M${o.a[0]},${o.a[1]}L${o.b[0]},${o.b[1]}`} stroke=${col} stroke-width="0.06" stroke-dasharray="0.2 0.15"></path>`;
    }
    const lock = o.lock && lockSt ? svg`<g class="lock" data-tap=${!this.editing ? o.lock : nothing} transform=${`translate(${mid[0] - n[0] * 0.9},${mid[1] - n[1] * 0.9})`}>
        <circle r="0.32" fill=${lockSt === "locked" ? "#2e7d32" : "#c62828"} stroke="#fff" stroke-width="0.04"></circle>
        <path d="M-0.12,0.02h0.24v0.16h-0.24z M-0.08,0.02v-0.08a0.08,0.08 0 0 1 0.16,0v0.08" fill="none" stroke="#fff" stroke-width="0.04"></path>
      </g>` : nothing;
    return svg`<g class="opening ${selected ? "sel" : ""}" data-id=${editAttrs.id ?? nothing} data-coll="openings"
        data-tap=${tap ?? nothing}>
      <polygon points=${pts(segmentRect(o.a, o.b, 1.0))} fill="transparent"></polygon>
      ${body}${lock}
    </g>`;
  }

  private lightColor(l: Light): string {
    const a = this.st(l.entity)?.attributes ?? {};
    if (Array.isArray(a.rgb_color)) return `rgb(${a.rgb_color.join(",")})`;
    if (a.color_temp_kelvin) {
      const k = a.color_temp_kelvin as number;
      return k < 3200 ? "#ffc46b" : k < 4500 ? "#ffe2a8" : "#f2f4ff";
    }
    return "#ffd58a";
  }

  private renderLightDefs(f: Floor): SVGTemplateResult[] {
    return f.lights.filter((l) => l.entity && this.isOn(l.entity)).map((l) => svg`
      <radialGradient id=${`glow-${l.id}`}>
        <stop offset="0%" stop-color=${this.lightColor(l)} stop-opacity="0.85"></stop>
        <stop offset="35%" stop-color=${this.lightColor(l)} stop-opacity="0.35"></stop>
        <stop offset="100%" stop-color=${this.lightColor(l)} stop-opacity="0"></stop>
      </radialGradient>`);
  }

  private glowClip(p: Pt): string | undefined {
    const r = this.floor.rooms.find((rm) => pointInPolygon(p, rm.polygon) && rm.area !== "outside");
    return r ? `url(#clip-room-${r.id})` : undefined;
  }

  private renderGlows(f: Floor): SVGTemplateResult {
    const on = f.lights.filter((l) => l.entity && this.isOn(l.entity));
    const rooms = new Set<string>();
    for (const l of on) for (const p of l.at ? [l.at] : l.path ?? []) {
      const r = f.rooms.find((rm) => pointInPolygon(p, rm.polygon) && rm.area !== "outside");
      if (r) rooms.add(r.id);
    }
    return svg`<g class="glows" pointer-events="none">
      <defs>${f.rooms.filter((r) => rooms.has(r.id)).map((r) => svg`<clipPath id=${`clip-room-${r.id}`}><polygon points=${pts(r.polygon)}></polygon></clipPath>`)}</defs>
      ${on.map((l) => {
        const b = (this.st(l.entity)?.attributes.brightness ?? 255) / 255;
        const R = (modelFor(l).glow || GLOW[l.style] || 4) * (0.45 + 0.55 * Math.sqrt(b));
        // strings glow from every bulb, not from the wire's end points
        const m = modelFor(l);
        const centers = l.at ? [l.at] : pathBulbs(l.path ?? [], bulbSpacing(m, paramsFor(m, l)));
        return centers.map((c) => svg`<circle cx=${c[0]} cy=${c[1]} r=${R} fill=${`url(#glow-${l.id})`}
          clip-path=${this.glowClip(c) ?? nothing}></circle>`);
      })}
    </g>`;
  }

  private fixtureOpts(l: Light | Sensor, model = modelFor(l as any)): DrawOpts {
    const ent = (l as any).entity as string | undefined;
    const on = (l as any).kind === "camera" ? false : this.isOn(ent);
    const b = (this.st(ent)?.attributes.brightness ?? 255) / 255;
    return { size: sizeFor(model, l as any), on, color: on ? this.lightColor(l as Light) : "#6b7380", level: b,
      finish: finishFor(model, l as any), glass: glassFor(model, l as any), p: paramsFor(model, l as any) };
  }

  private renderLight(l: Light, selected: boolean): SVGTemplateResult {
    const model = modelFor(l);
    const o = this.fixtureOpts(l, model);
    const tap = !this.editing && l.entity ? l.entity : undefined;
    const cls = `light ${o.on ? "on" : ""} ${selected ? "sel" : ""} ${l.entity ? "" : "unbound"}`;
    const id = this.editing ? l.id : undefined;
    if (l.path) {
      return svg`<g class=${`${cls} string`} data-id=${id ?? nothing} data-coll="lights" data-tap=${tap ?? nothing} data-action="toggle">
        <polyline points=${pts(l.path)} fill="none" stroke="transparent" stroke-width="0.8"></polyline>
        ${drawPath(o, l.path, model.kind === "path" ? model : modelFor({ path: l.path }))}
      </g>`;
    }
    const [x, y] = l.at!;
    const rot = Number(l.rotate) || 0;
    if (model.kind === "fan") {
      const fan = l.fan ? this.st(l.fan) : undefined;
      const fanOn = fan?.state === "on";
      const pct = typeof fan?.attributes.percentage === "number" ? fan.attributes.percentage : 66;
      const dur = (1.7 - 1.2 * Math.min(1, Math.max(0, pct / 100))).toFixed(2);
      const pop = !this.editing && l.fan ? `fan:${l.id}` : undefined;
      const R = Math.max(1.4, o.size / 2);
      return svg`<g class=${cls} data-id=${id ?? nothing} data-coll="lights" transform=${`translate(${x},${y}) rotate(${rot})`}>
        <g class="fan-blades" data-pop=${pop ?? nothing} data-entity=${l.fan ?? nothing}
            data-tap=${!pop && tap ? tap : nothing} data-action="toggle">
          <circle r=${R} fill="transparent"></circle>
          <g>${model.blades!(o)}${fanOn ? svg`<animateTransform attributeName="transform" type="rotate" from="0" to="360" dur=${`${dur}s`}
            repeatCount="indefinite"></animateTransform>` : nothing}</g>
        </g>
        <g data-tap=${tap ?? nothing} data-pop=${!tap && pop ? pop : nothing} data-entity=${!tap ? l.fan ?? nothing : nothing} data-action="toggle">
          <circle r="0.55" fill="transparent"></circle>${model.draw(o)}
        </g>
        ${fanOn && !this.editing ? svg`<g pointer-events="none" transform=${`rotate(${-rot})`}>
          <rect x="-0.42" y=${R * 0.55} width="0.84" height="0.36" rx="0.18" fill="#161b22" fill-opacity="0.85" stroke="#4fc3f7" stroke-width="0.03"></rect>
          <text y=${R * 0.55 + 0.19} class="fanlabel">${Math.round(pct)}%</text></g>` : nothing}
      </g>`;
    }
    return svg`<g class=${cls} data-id=${id ?? nothing} data-coll="lights" data-tap=${tap ?? nothing} data-action="toggle"
        transform=${`translate(${x},${y}) rotate(${rot})`}>
      <circle r=${Math.max(o.size / 2, 0.6)} fill="transparent"></circle>
      ${model.draw(o)}
    </g>`;
  }

  /**
   * The detail card for the tapped widget, in HTML over the plan so it stays a readable, touch-sized size at any zoom:
   * a card beside the widget on wide screens, a bottom sheet on phones.
   */
  private renderPopover() {
    const pop = this.pop!;
    let model: Popover | undefined;
    if (pop.kind === "fan") {
      const l = this.floor.lights.find((x) => x.id === pop.id);
      if (l?.fan) model = fanPopover(l.fan, l.entity, l.name ?? this.st(l.fan)?.attributes.friendly_name ?? "Fan", this.ctx());
    } else {
      const d = (this.floor.devices ?? []).find((x) => x.id === pop.id);
      if (d) model = devicePopover(pop.kind, d, this.ctx());
    }
    if (!model) return nothing;
    const el = this.svgEl();
    const cw = el?.clientWidth || this.clientWidth || 600, ch = el?.clientHeight || this.clientHeight || 600;
    const sheet = cw < 600;
    let style = "";
    if (!sheet) {
      // plan point -> host pixels (viewBox with xMidYMid meet)
      const vb = this.vb, sc = Math.min(cw / vb.w, ch / vb.h);
      const ax = (pop.at[0] - vb.x) * sc + (cw - vb.w * sc) / 2, ay = (pop.at[1] - vb.y) * sc + (ch - vb.h * sc) / 2;
      const W = 320;
      const left = Math.min(Math.max(8, ax + 24 + W > cw - 8 ? ax - 24 - W : ax + 24), cw - W - 8);
      // open downward from a widget in the top half of the view, upward from one in the bottom half
      if (ay < ch / 2) { const top = Math.max(8, ay - 40); style = `left:${left}px; top:${top}px; max-height:${ch - top - 8}px;`; }
      else { const bot = Math.max(8, ch - ay - 40); style = `left:${left}px; bottom:${bot}px; max-height:${ch - bot - 8}px;`; }
    }
    const button = (b: PopButton) => html`<button class="pbtn ${b.active ? "active" : ""} ${b.wide ? "wide" : ""} ${b.danger ? "danger" : ""}"
        ?disabled=${b.disabled && !b.bump} aria-pressed=${b.active ? "true" : "false"}
        @click=${(e: Event) => { e.stopPropagation(); this.runButton(b); }}>${b.label}</button>`;
    const rows = (rs?: PopButton[][]) => (rs ?? []).map((r) => html`<div class="prow">${r.map(button)}</div>`);
    const info = (i: PopInfo) => html`<div class="pinfo ${i.more ? "link" : ""}" @click=${() => i.more && this.openMore(i.more)}>
        <span class="plabel">${i.label}</span><span class="pval" style=${i.color ? `color:${i.color}` : ""}>${i.value}</span>
        ${i.bar !== undefined ? html`<span class="pbar"><span style="width:${Math.round(Math.max(0, Math.min(1, i.bar)) * 100)}%;
          ${i.color ? `background:${i.color}` : ""}"></span></span>` : nothing}
      </div>`;
    return html`<div class="pback ${sheet ? "show" : ""}" @click=${this.closePop}></div>
      <div class="pcard ${sheet ? "sheet" : ""}" style="${style} --accent:${model.accent ?? "#4b5360"}" role="dialog" aria-label=${model.title}
          @pointerdown=${(e: Event) => e.stopPropagation()} @wheel=${(e: Event) => e.stopPropagation()}>
        ${sheet ? html`<div class="grab"></div>` : nothing}
        <div class="phead">
          <div class="ptitles"><div class="ptitle">${model.title}</div>${model.subtitle ? html`<div class="psub">${model.subtitle}</div>` : nothing}</div>
          ${model.hero ? html`<div class="phero"><span style=${model.hero.color ? `color:${model.hero.color}` : ""}>${model.hero.value}</span>
            ${model.hero.caption ? html`<small>${model.hero.caption}</small>` : nothing}</div>` : nothing}
          <button class="pclose" aria-label="Close" @click=${this.closePop}>✕</button>
        </div>
        ${(model.sections ?? []).map((s) => html`<div class="psec">
          ${s.title ? html`<div class="pstitle">${s.title}</div>` : nothing}
          ${s.text ? html`<div class="ptext">${s.text}</div>` : nothing}
          ${(s.info ?? []).map(info)}
          ${rows(s.buttons)}
        </div>`)}
        ${model.rows?.length ? html`<div class="psec">${rows(model.rows)}</div>` : nothing}
      </div>`;
  }

  private closePop = (): void => { this.pop = undefined; this.requestUpdate(); };

  private openMore(ent: string): void { this.pop = undefined; this.requestUpdate(); fireMoreInfo(this, ent); }

  private navigate(path: string): void {
    this.pop = undefined;
    this.requestUpdate();
    // HA's frontend router listens for location-changed after a pushState
    history.pushState(null, "", path);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }

  private sensorColor(id: string): string {
    const radars = (this.floor.sensors ?? []).filter((s) => s.kind === "ld2450").map((s) => s.id);
    const i = radars.indexOf(id);
    return SENSOR_COLORS[(i < 0 ? 0 : i) % SENSOR_COLORS.length];
  }

  private renderSensor(s: Sensor, selected: boolean): SVGTemplateResult | typeof nothing {
    if (s.hidden && !this.editing) return nothing;
    if (s.kind === "camera" && !this.layers.cameras) return nothing;
    if (s.kind !== "camera" && !this.layers.sensors) return nothing;
    const [x, y] = s.at;
    const id = this.editing ? s.id : undefined;
    const ent = s.entity;
    const on = this.isOn(ent);
    const h = s.heading ?? 0;
    if (s.kind === "ld2450" || s.kind === "ld2410" || s.kind === "mmwave") {
      const c = this.sensorColor(s.id);
      const proposed = s.status === "proposed";
      const avail = this.tracks.raw.some((r) => r.sensor === s.id);
      return svg`<g class="sensor radar ${selected ? "sel" : ""} ${proposed ? "proposed" : ""}" data-id=${id ?? nothing} data-coll="sensors"
          transform=${`translate(${x},${y}) rotate(${h})`}>
        <circle r="0.7" fill="transparent"></circle>
        <rect x="-0.32" y="-0.12" width="0.64" height="0.3" rx="0.06" fill=${proposed ? "none" : c} stroke=${c} stroke-width="0.06"
          stroke-dasharray=${proposed ? "0.12 0.08" : nothing}></rect>
        <path d="M0,-0.12 L0,-0.55 M-0.12,-0.42 L0,-0.58 L0.12,-0.42" stroke=${c} stroke-width="0.06" fill="none"></path>
        ${avail ? svg`<circle cx="0.24" cy="0.04" r="0.06" fill="#7CFC00"></circle>` : nothing}
      </g>`;
    }
    if (s.kind === "camera") {
      const model = modelFor(s as any);
      const unavailable = !!ent && this.st(ent)?.state === "unavailable";
      return svg`<g class="sensor camera ${selected ? "sel" : ""} ${unavailable ? "offline" : ""}" data-id=${id ?? nothing} data-coll="sensors"
          data-tap=${!this.editing && ent ? ent : nothing} transform=${`translate(${x},${y}) rotate(${h})`}>
        <circle r="0.6" fill="transparent"></circle>
        ${model.draw(this.fixtureOpts(s, model))}
      </g>`;
    }
    // presence / occupancy / motion / contact / other
    const c = on ? "#ffb300" : "#9aa5b1";
    return svg`<g class="sensor presence ${on ? "on" : ""} ${selected ? "sel" : ""} ${s.position === "guess" ? "guess" : ""}"
        data-id=${id ?? nothing} data-coll="sensors" data-tap=${!this.editing && ent ? ent : nothing}>
      <circle cx=${x} cy=${y} r="0.55" fill="transparent"></circle>
      ${on ? svg`<circle cx=${x} cy=${y} r="0.35" class="pulse" fill=${c}></circle>` : nothing}
      <circle cx=${x} cy=${y} r="0.3" fill="#1d232c" stroke=${c} stroke-width="0.07"></circle>
      <path d=${`M${x - 0.16},${y}q0.16,-0.16 0.32,0q-0.16,0.16 -0.32,0z`} fill="none" stroke=${c} stroke-width="0.05"></path>
      <circle cx=${x} cy=${y} r="0.06" fill=${c}></circle>
    </g>`;
  }

  private renderLabels(f: Floor): SVGTemplateResult {
    return svg`<g class="labels">
      ${f.rooms.filter((r) => r.label_at).map((r) => svg`<text x=${r.label_at![0]} y=${r.label_at![1]} class="rlabel">${r.name ?? r.id}</text>`)}
      ${(f.labels ?? []).map((l) => svg`<text x=${l.at[0]} y=${l.at[1]} class="ulabel" style=${`font-size:${0.9 * (l.size ?? 1)}px`}
        data-id=${this.editing ? l.id : nothing} data-coll="labels">${l.text}</text>`)}
    </g>`;
  }

  private renderRaw(f: Floor): SVGTemplateResult {
    const sensors = new Map((f.sensors ?? []).map((s) => [s.id, s]));
    return svg`<g class="raw" pointer-events="none">${this.tracks.raw.map((r) => {
      const s = sensors.get(r.sensor);
      if (!s) return nothing;
      const p = sensorToPlan(s.at, s.heading ?? 0, r.x, r.y, !!s.mirror);
      const c = this.sensorColor(s.id);
      return svg`<path d=${`M${p[0] - 0.25},${p[1] - 0.25}l0.5,0.5m0,-0.5l-0.5,0.5`} stroke=${c} stroke-width="0.09"></path>`;
    })}</g>`;
  }

  private renderTracks(tracks: Track[]): SVGTemplateResult {
    return svg`<g class="tracks" pointer-events="none">
      ${[...this.trails.entries()].map(([id, tr]) => {
        if (tr.length < 2) return nothing;
        const c = TRACK_COLORS[id % TRACK_COLORS.length];
        return svg`<polyline points=${tr.map((p) => `${p[0]},${p[1]}`).join(" ")} fill="none" stroke=${c} stroke-width="0.18"
          stroke-linecap="round" stroke-linejoin="round" opacity="0.45"></polyline>`;
      })}
      ${tracks.map((t) => {
        const c = TRACK_COLORS[t.id % TRACK_COLORS.length];
        const sp = Math.hypot(t.vx, t.vy);
        if (t.kind) {
          // a vacuum or a pet: tracked so it cannot steal a person's track, but not counted
          return svg`<g class="track other" style=${`transform:translate(${t.x}px,${t.y}px)`}>
            <circle r="0.5" fill="#64748b" stroke="#cbd5e1" stroke-width="0.08"></circle>
            ${t.kind === "vacuum" ? svg`<circle r="0.22" fill="none" stroke="#e2e8f0" stroke-width="0.08"></circle>`
              : svg`<g fill="#e2e8f0"><circle cx="0" cy="0.12" r="0.16"></circle><circle cx="-0.2" cy="-0.12" r="0.08"></circle>
                <circle cx="0" cy="-0.2" r="0.08"></circle><circle cx="0.2" cy="-0.12" r="0.08"></circle></g>`}
            <text class="tname other" y="-0.8">${t.kind}</text></g>`;
        }
        return svg`<g class="track ${t.confirmed ? "" : "tentative"} ${t.held ? "held" : ""}" style=${`transform:translate(${t.x}px,${t.y}px)`}>
          <circle r="1.1" fill=${c} opacity="0.18"></circle>
          <circle r="0.62" fill=${t.confirmed ? c : "none"} stroke="#fff" stroke-width="0.1"
            stroke-dasharray=${t.confirmed ? nothing : "0.2 0.15"}></circle>
          ${sp > 0.4 ? svg`<path d=${`M0,0L${(t.vx / sp) * 1.2},${(t.vy / sp) * 1.2}`} stroke="#fff" stroke-width="0.1" stroke-linecap="round"></path>` : nothing}
          ${t.held ? svg`<circle r="0.95" fill="none" stroke=${c} stroke-width="0.07" stroke-dasharray="0.25 0.18"></circle>` : nothing}
          ${t.name ? svg`<text class="tname" y="-1.05">${t.name}</text>` : nothing}
        </g>`;
      })}
    </g>`;
  }

  private renderSelectedOverlay(): SVGTemplateResult | typeof nothing {
    if (!this.selected) return nothing;
    const found = this.findItem(this.selected);
    if (!found) return nothing;
    const { coll, item } = found;
    const H = (p: Pt, handle: string, cls = "") =>
      svg`<circle class="handle ${cls}" cx=${p[0]} cy=${p[1]} r="0.28" data-id=${item.id} data-coll=${coll} data-handle=${handle}></circle>`;
    const out: SVGTemplateResult[] = [];
    if (coll === "sensors" && item.heading !== undefined) {
      const { fwd } = headingVectors(item.heading);
      const hp: Pt = [item.at[0] + fwd[0] * 2.5, item.at[1] + fwd[1] * 2.5];
      out.push(svg`<path d=${`M${item.at[0]},${item.at[1]}L${hp[0]},${hp[1]}`} class="hline"></path>`, H(hp, "heading", "rot"));
      if (item.kind === "ld2450") out.push(this.renderLivePreview(item));
    }
    if (coll === "walls" || coll === "openings") {
      out.push(H(item.a, "a"), H(item.b, "b"), this.lenLabel(item.a, item.b));
    }
    if (coll === "rooms" || coll === "zones") {
      out.push(svg`<polygon points=${pts(item.polygon)} class="selpoly"></polygon>`);
      item.polygon.forEach((p: Pt, i: number) => out.push(H(p, `v:${i}`)));
      item.polygon.forEach((p: Pt, i: number) => out.push(this.lenLabel(p, item.polygon[(i + 1) % item.polygon.length])));
      const c = centroid(item.polygon), A = polygonArea(item.polygon);
      out.push(svg`<text class="dim area" x=${c[0]} y=${c[1] + 0.9}>${this.units === "m" ? `${(A * 0.0929).toFixed(1)} m²` : `${Math.round(A)} sq ft`}</text>`);
    }
    if (item.at) out.push(svg`<circle cx=${item.at[0]} cy=${item.at[1]} r="0.75" class="selring"></circle>`);
    for (const m of this.multi) {
      const x = this.findItem(m)?.item;
      if (x?.at) out.push(svg`<circle cx=${x.at[0]} cy=${x.at[1]} r="0.75" class="selring"></circle>`);
      else if (x?.polygon) out.push(svg`<polygon points=${pts(x.polygon)} class="selpoly"></polygon>`);
      else if (x?.a) out.push(svg`<path d=${`M${x.a[0]},${x.a[1]}L${x.b[0]},${x.b[1]}`} class="selline"></path>`);
    }
    return svg`<g class="overlay">${out}</g>`;
  }

  /** While a radar is selected, re-project its live raw targets with the (unsaved) pose being edited. */
  private renderLivePreview(s: Sensor): SVGTemplateResult {
    const pts_ = this.tracks.raw.filter((r) => r.sensor === s.id).map((r) => sensorToPlan(s.at, s.heading ?? 0, r.x, r.y, !!s.mirror));
    return svg`<g pointer-events="none">${pts_.map((p) => svg`<circle cx=${p[0]} cy=${p[1]} r="0.45" fill="none" stroke="#fff"
      stroke-width="0.12"></circle><circle cx=${p[0]} cy=${p[1]} r="0.12" fill="#fff"></circle>`)}</g>`;
  }

  private renderPending(): SVGTemplateResult {
    const p = this.hover ? [...this.pending, this.hover] : this.pending;
    const last = p.length >= 2 ? this.lenLabel(p[p.length - 2], p[p.length - 1]) : nothing;
    if (this.tool === "measure" || this.tool === "bg-scale") {
      return p.length === 2 ? this.renderMeasure(p[0], p[1]) : svg`<g class="pending"><circle cx=${p[0][0]} cy=${p[0][1]} r="0.2"></circle></g>`;
    }
    if (this.tool === "add-wall" || this.tool === "add-opening") {
      return svg`<g class="pending">${p.length === 2 ? svg`<polygon points=${pts(segmentRect(p[0], p[1], this.tool === "add-wall" ? 0.36 : 0.5))}></polygon>` : nothing}
        ${p.map((q) => svg`<circle cx=${q[0]} cy=${q[1]} r="0.2"></circle>`)}${last}</g>`;
    }
    return svg`<g class="pending"><polyline points=${pts(p)}></polyline>${this.pending.map((q) => svg`<circle cx=${q[0]} cy=${q[1]} r="0.2"></circle>`)}${last}</g>`;
  }

  /** A length written beside the segment a-b. */
  private lenLabel(a: Pt, b: Pt): SVGTemplateResult {
    const L = dist(a, b);
    if (L < 0.4) return svg``;
    const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const n: Pt = [-(b[1] - a[1]) / L, (b[0] - a[0]) / L];
    let ang = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    if (ang > 90) ang -= 180;
    if (ang < -90) ang += 180;
    const at: Pt = [mid[0] + n[0] * 0.55, mid[1] + n[1] * 0.55];
    return svg`<text class="dim" transform=${`translate(${at[0]},${at[1]}) rotate(${ang})`}>${fmtLen(L, this.units)}</text>`;
  }

  private renderMeasure(a: Pt, b: Pt): SVGTemplateResult {
    return svg`<g class="measure" pointer-events="none"><path d=${`M${a[0]},${a[1]}L${b[0]},${b[1]}`}></path>
      <circle cx=${a[0]} cy=${a[1]} r="0.15"></circle><circle cx=${b[0]} cy=${b[1]} r="0.15"></circle>${this.lenLabel(a, b)}</g>`;
  }

  private renderHeatmap(h: Heatmap): SVGTemplateResult {
    const max = Math.max(h.max, 1e-6);
    return svg`<g class="heat" pointer-events="none">${h.cells.map(([i, j, v]) => {
      const k = Math.min(1, Math.sqrt(v / max));
      return svg`<rect x=${i * h.cell} y=${j * h.cell} width=${h.cell} height=${h.cell}
        fill=${`hsl(${Math.round(220 - 220 * k)},90%,55%)`} fill-opacity=${(0.15 + 0.55 * k).toFixed(2)}></rect>`;
    })}</g>`;
  }

  private renderAnalysis(c: CoverageMap): SVGTemplateResult {
    const col = ["rgba(239,83,80,0.32)", "rgba(102,187,106,0.28)", "rgba(66,165,245,0.36)"];
    const half = c.step / 2;
    return svg`<g class="analysis" pointer-events="none">${c.cells.map(([x, y, n]) => svg`<rect x=${x - half} y=${y - half}
      width=${c.step} height=${c.step} fill=${col[Math.min(n, 2)]}></rect>`)}</g>`;
  }

  static styles = css`
    :host { display: block; position: relative; width: 100%; height: 100%; }
    svg.plan { width: 100%; height: 100%; display: block; touch-action: none; user-select: none; background: var(--casita-plan-bg, #141820); }
    svg.editing.tool-select { cursor: default; }
    svg.editing:not(.tool-select):not(.tool-pan) { cursor: crosshair; }
    .empty { padding: 24px; color: var(--secondary-text-color); }
    .bg { pointer-events: none; }
    .room { fill: transparent; stroke: none; transition: fill 0.4s; }
    .room.occupied { fill: rgba(255, 196, 0, 0.13); }
    svg.editing .room { stroke: rgba(63, 169, 255, 0.35); stroke-width: 0.05; stroke-dasharray: 0.3 0.2; }
    .room.sel { fill: rgba(63, 169, 255, 0.12); }
    .zone polygon { fill: rgba(92, 255, 200, 0.06); stroke: rgba(92, 255, 200, 0.5); stroke-width: 0.06; stroke-dasharray: 0.35 0.2; }
    .zone.occupied polygon { fill: rgba(92, 255, 200, 0.2); }
    .zone.ignore polygon { fill: rgba(255, 80, 80, 0.1); stroke: rgba(255, 80, 80, 0.6); }
    .zone.sel polygon { stroke-width: 0.1; }
    .zlabel, .rlabel, .ulabel { fill: #f6f8fb; font: 500 0.6px sans-serif; text-anchor: middle; dominant-baseline: middle; pointer-events: none; opacity: 0.75; }
    .rlabel { font-size: 0.85px; opacity: 0.85; }
    .ulabel { pointer-events: auto; }
    .wall { fill: #eef1f5; }
    .wall.mockup { fill: rgba(185, 196, 209, 0.55); }
    .light, .opening[data-tap], .sensor[data-tap], .lock[data-tap] { cursor: pointer; }
    .light.unbound circle:not([fill="transparent"]) { opacity: 0.45; }
    .blade { fill-opacity: 0.66; }
    .light.unbound > * { opacity: 0.55; }
    .fan-blades { cursor: pointer; }
    .fanlabel { fill: #e8f6ff; font: 600 0.2px sans-serif; text-anchor: middle; dominant-baseline: central; }
    .sensor.camera.offline { opacity: 0.45; }
    .device text { font-family: sans-serif; pointer-events: none; }
    .device [data-tap], .device [data-pop], .device [data-call], .device [data-bump], .alert[data-tap] { cursor: pointer; }
    .device.sel > * { filter: drop-shadow(0 0 0.15px #42a5f5); }
    .breathe { animation: breathe 2.4s ease-in-out infinite; }
    .alarm-on { animation: alarmflash 1s ease-in-out infinite; }
    @keyframes alarmflash { 50% { opacity: 0.05; } }
    .eq rect { animation: eq 0.9s ease-in-out infinite alternate; transform-box: fill-box; transform-origin: bottom; }
    .eq rect:nth-child(2) { animation-delay: -0.3s; } .eq rect:nth-child(3) { animation-delay: -0.6s; }
    @keyframes eq { to { transform: scaleY(0.35); } }
    @keyframes breathe { 50% { stroke-opacity: 0.45; } }
    .spin-slow { animation: spin 6s linear infinite; transform-box: fill-box; transform-origin: center; }
    .indeterminate { animation: slide 1.4s ease-in-out infinite alternate; }
    @keyframes slide { to { transform: translateX(0.52px); } }
    .alert.error path:first-child { animation: blink 1.2s steps(2, start) infinite; }
    @keyframes blink { to { opacity: 0.55; } }
    .pback { position: absolute; inset: 0; display: none; }
    .pback.show { display: block; background: rgba(0, 0, 0, 0.35); }
    .pcard { position: absolute; width: 320px; scrollbar-width: thin; scrollbar-color: #4b5360 transparent; box-sizing: border-box; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
      background: #1c222b; color: #e8edf2; border: 1px solid rgba(255, 255, 255, 0.14); border-top: 3px solid var(--accent);
      border-radius: 14px; padding: 12px 14px 14px; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.55);
      font-family: var(--paper-font-body1_-_font-family, Roboto, sans-serif); font-size: 14px; z-index: 2; }
    .pcard.sheet { left: 0; right: 0; bottom: 0; width: auto; max-height: 75%; border-radius: 18px 18px 0 0;
      padding: 6px 16px calc(16px + env(safe-area-inset-bottom)); }
    .grab { width: 40px; height: 4px; border-radius: 2px; background: #4b5360; margin: 2px auto 8px; }
    .phead { display: flex; align-items: flex-start; gap: 10px; }
    .ptitles { flex: 1; min-width: 0; }
    .ptitle { font-size: 16px; font-weight: 600; color: #fff; }
    .psub { font-size: 13px; color: var(--accent); margin-top: 2px; font-weight: 500; }
    .phero { text-align: right; line-height: 1; }
    .phero span { font-size: 30px; font-weight: 700; color: #fff; }
    .phero small { display: block; font-size: 11px; color: #9aa5b1; margin-top: 3px; }
    .pclose { background: none; border: 0; color: #9aa5b1; font-size: 16px; padding: 2px 2px 8px 8px; cursor: pointer; }
    .psec { margin-top: 12px; }
    .pstitle { font-size: 11px; letter-spacing: 0.06em; text-transform: uppercase; color: #8a95a3; margin-bottom: 6px; font-weight: 600; }
    .ptext { color: #c3ccd6; line-height: 1.35; margin-bottom: 6px; }
    .pinfo { display: grid; grid-template-columns: 1fr auto; align-items: center; column-gap: 8px; padding: 5px 0; }
    .pinfo + .pinfo { border-top: 1px solid rgba(255, 255, 255, 0.06); }
    .pinfo.link { cursor: pointer; }
    .pinfo.link:hover .plabel { color: #fff; }
    .plabel { color: #c3ccd6; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pval { font-weight: 600; color: #fff; font-variant-numeric: tabular-nums; }
    .pbar { grid-column: 1 / -1; height: 4px; border-radius: 2px; background: #2c3440; margin-top: 4px; overflow: hidden; }
    .pbar span { display: block; height: 100%; background: #4fc3f7; border-radius: 2px; }
    .prow { display: flex; gap: 6px; margin-top: 6px; }
    .pbtn { flex: 1 1 0; min-width: 0; min-height: 40px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.12);
      background: #2a323d; color: #fff; font: inherit; font-weight: 600; cursor: pointer; padding: 0 6px; white-space: nowrap; }
    .pbtn.wide { flex-grow: 2; }
    .pbtn:hover:not(:disabled) { background: #35404d; }
    .pbtn.active { background: var(--primary-color, #03a9f4); border-color: transparent; }
    .pbtn.danger { color: #ff8a80; border-color: rgba(239, 83, 80, 0.5); }
    .pbtn:disabled { background: #20262f; cursor: default; color: #fff; font-size: 17px; }
    .sheet .pbtn { min-height: 46px; font-size: 15px; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .pulse { animation: pulse 1.6s ease-out infinite; transform-box: fill-box; transform-origin: center; }
    @keyframes pulse { 0% { opacity: 0.6; transform: scale(1); } 100% { opacity: 0; transform: scale(3.2); } }
    .sensor.presence.guess circle:nth-of-type(2), .sensor.presence.guess circle:nth-of-type(1) { stroke-dasharray: 0.1 0.08; }
    .track { transition: transform 0.12s linear; }
    .track.tentative { opacity: 0.6; }
    .overlay .handle { fill: #fff; stroke: #1976d2; stroke-width: 0.07; cursor: grab; }
    .overlay .handle.rot { fill: #ffb300; }
    .overlay .hline { stroke: #ffb300; stroke-width: 0.06; stroke-dasharray: 0.2 0.12; }
    .overlay .selring { fill: none; stroke: #42a5f5; stroke-width: 0.08; stroke-dasharray: 0.2 0.12; pointer-events: none; }
    .overlay .selpoly { fill: rgba(66, 165, 245, 0.1); stroke: #42a5f5; stroke-width: 0.08; pointer-events: none; }
    .sel .wall, polygon.wall.sel { fill: #90caf9; }
    .opening.sel polygon { fill: rgba(66, 165, 245, 0.25) !important; }
    .light.sel circle:first-child, .sensor.sel circle:first-child { fill: rgba(66, 165, 245, 0.25) !important; }
    .pending polyline { fill: rgba(92, 255, 200, 0.1); stroke: #5cffc8; stroke-width: 0.08; }
    .pending polygon { fill: rgba(144, 202, 249, 0.6); }
    .pending circle { fill: #5cffc8; }
    .dim { fill: #ffe082; font: 600 0.42px sans-serif; text-anchor: middle; dominant-baseline: middle; pointer-events: none;
      paint-order: stroke; stroke: #141820; stroke-width: 0.12px; }
    .dim.area { fill: #b3e5fc; font-size: 0.5px; }
    .measure path { stroke: #ffe082; stroke-width: 0.06; stroke-dasharray: 0.25 0.12; }
    .measure circle { fill: #ffe082; }
    .tname { fill: #fff; font: 600 0.55px sans-serif; text-anchor: middle; paint-order: stroke; stroke: #141820; stroke-width: 0.14px; }
    .tname.other { fill: #cbd5e1; font-size: 0.4px; font-weight: 500; }
    .track.held { opacity: 0.8; }
    .otext { fill: #c9d1db; font: 500 0.7px sans-serif; text-anchor: middle; dominant-baseline: middle; }
    .object.sel > * { filter: drop-shadow(0 0 0.12px #42a5f5); }
    .object.sel rect, .object.sel polygon, .object.sel ellipse { stroke: #42a5f5; }
    svg.editing .object { cursor: grab; }
    .suggest polygon { fill: rgba(255, 80, 80, 0.12); stroke: #ff5252; stroke-width: 0.08; stroke-dasharray: 0.3 0.15; }
    .calpts circle { fill: #ffb300; stroke: #fff; stroke-width: 0.06; }
    .calpts text { fill: #ffb300; font: 700 0.6px sans-serif; text-anchor: middle; }
    .overlay .selline { stroke: #42a5f5; stroke-width: 0.5; stroke-opacity: 0.35; pointer-events: none; }
  `;
}

if (!customElements.get("casita-plan-view")) customElements.define("casita-plan-view", CasitaPlanView);
