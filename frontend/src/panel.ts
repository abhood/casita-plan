import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import {
  assetUrl, forgetAssetUrl, coverageMap, discoverRadars, getPlan, ghosts, heatmap, learnStart, learnStop, recordStart, recordStop, savePlan, solvePose,
  subscribePlan, subscribeTracks, suggestCoverage, uploadAsset,
} from "./api";
import { DEVICE_KINDS } from "./devices";
import { dist, fmtLen, parseLen, round4 } from "./geometry";
import { peopleCount, setLanguage, t } from "./i18n";
import "./inspector";
import { OBJECT_GROUPS, OBJECT_TYPES } from "./objects";
import "./plan-view";
import type { CasitaPlanView, Tool } from "./plan-view";
import type {
  Collection, CoverageMap, Device, DiscoveredRadar, Floor, Hass, Heatmap, LayerKey, Opening, PlanDoc, PoseFit, Pt, Sensor, TrackPayload,
} from "./types";
import { DEFAULT_LAYERS } from "./types";

const LAYER_LABELS: [LayerKey, string][] = [
  ["background", "Background image"], ["objects", "Furniture"], ["rooms", "Occupancy"], ["walls", "Walls"], ["openings", "Doors/windows"],
  ["lights", "Lights"], ["sensors", "Sensors"], ["coverage", "Radar coverage"], ["cameras", "Cameras"], ["zones", "Zones"],
  ["tracks", "People"], ["raw", "Raw radar points"], ["heatmap", "Detection heatmap"], ["analysis", "Coverage analysis"],
  ["labels", "Labels"], ["devices", "Devices (climate, energy, car, appliances)"],
];
const TOOLS: [Tool, string, string][] = [
  ["select", "mdi:cursor-default", "Select / move (Shift-click to select several)"],
  ["add-wall", "mdi:wall", "Draw wall (click two ends; ends snap to corners)"],
  ["auto-room", "mdi:format-color-fill", "Auto room: click inside a space closed by walls"],
  ["add-room", "mdi:floor-plan", "Draw room by hand"],
  ["add-opening", "mdi:door", "Add door / window (click two ends on a wall)"],
  ["add-radar", "mdi:radar", "Add LD2450 radar"],
  ["add-presence", "mdi:motion-sensor", "Add presence / PIR sensor"],
  ["add-zone", "mdi:vector-polygon", "Draw zone (click corners, double-click to finish)"],
  ["add-ignore", "mdi:cancel", "Draw ignore zone (fans, curtains, vents)"],
  ["add-light", "mdi:lightbulb-outline", "Add light"],
  ["add-camera", "mdi:cctv", "Add camera"],
  ["add-object", "mdi:sofa-outline", "Add furniture"],
  ["add-device", "mdi:widgets-outline", "Add device widget (thermostat, vacuum, energy, car, appliance)"],
  ["add-label", "mdi:format-text", "Add label"],
  ["measure", "mdi:ruler", "Measure (click two points)"],
];
export const OPENING_KINDS: Opening["kind"][] = ["door", "double_door", "french_door", "pocket_door", "bifold", "bypass", "barn_door", "dutch_door", "gate", "window", "casement", "bay_window", "slider", "garage_door", "opening"];
const TRACKING_FIELDS: [string, string, number, number][] = [
  ["fuse_dist_ft", "Merge detections closer than (ft)", 2.0, 0.1],
  ["gate_ft", "Max jump between updates (ft)", 3.5, 0.1],
  ["max_speed_ftps", "Max walking speed (ft/s)", 10, 0.5],
  ["coast_s", "Keep a lost person for (s)", 2.5, 0.5],
  ["hold_s", "... or while a presence sensor is on (s)", 45, 5],
  ["accel_noise", "Responsiveness (higher follows faster)", 6, 0.5],
  ["meas_sigma_ft", "Radar error close in (ft)", 0.25, 0.05],
  ["meas_sigma_per_ft", "Radar error growth per ft", 0.03, 0.005],
  ["room_margin_ft", "Room edge tolerance (ft)", 0.6, 0.1],
  ["room_hold_ft", "Room change hysteresis (ft)", 1.5, 0.1],
  ["doorway_ft", "Doorway match distance (ft)", 2.5, 0.1],
  ["wall_ghost_ft", "Drop through-wall echoes within (ft, 0 = off)", 4, 0.5],
  ["echo_young_s", "Remove echo-born tracks younger than (s)", 15, 1],
  ["handover_s", "Pick up a lost person again within (s)", 10, 1],
  ["handover_ft", "... if they reappear within (ft)", 4, 0.5],
  ["held_reach_ft", "Held (still) person: pick up again within (ft)", 8, 0.5],
  ["held_exit_s", "Held person who got up unseen: release if a new person walks out within (s)", 120, 10],
  ["dock_ft", "Vacuum: tracks leaving within (ft) of the dock", 3, 0.5],
  ["approach_ft", "Approach events: within (ft) of a door", 6, 0.5],
  ["approach_s", "... reaching it within (s)", 2.5, 0.5],
  ["approach_speed_ftps", "... walking at least (ft/s)", 1.2, 0.1],
  ["pet_quiet_s", "Pet filter: room empty for (s)", 1800, 60],
];
const LS_LAYERS = "casita-plan-layers";
const LS_FLOOR = "casita-plan-floor";

type Side = "none" | "radar" | "settings" | "lights";
interface Cal { radar: string; pairs: [Pt, Pt][]; keepMount: boolean; fit?: PoseFit; error?: string }

/** Sidebar panel: full-screen live plan + editor. */
export class CasitaPlanPanel extends LitElement {
  static properties = {
    hass: { attribute: false }, narrow: { type: Boolean }, panel: { attribute: false },
    _plan: { state: true }, _tracks: { state: true }, _editing: { state: true }, _tool: { state: true }, _sel: { state: true },
    _dirty: { state: true }, _msg: { state: true }, _layers: { state: true }, _bg: { state: true }, _showLayers: { state: true },
    _snap: { state: true }, _devKind: { state: true }, _floor: { state: true }, _multi: { state: true }, _side: { state: true },
    _openKind: { state: true }, _objType: { state: true }, _radars: { state: true }, _cal: { state: true }, _heat: { state: true },
    _cov: { state: true }, _suggest: { state: true }, _placeEntity: { state: true }, _learnFor: { state: true }, _busy: { state: true },
  };
  hass!: Hass;
  narrow = false;
  private _plan?: PlanDoc;
  private _serverRev = 0;
  private _tracks: TrackPayload = { ts: 0, tracks: [], raw: [] };
  private _editing = false;
  private _tool: Tool = "select";
  private _sel?: string;
  private _multi: string[] = [];
  private _dirty = false;
  private _msg = "";
  private _layers: Record<LayerKey, boolean> = { ...DEFAULT_LAYERS, ...JSON.parse(localStorage.getItem(LS_LAYERS) ?? "{}") };
  private _bg?: string;
  private _bgKey = "";
  private _showLayers = false;
  private _snap = 1 / 12;
  private _devKind: Device["kind"] = "thermostat";
  private _openKind: Opening["kind"] = "door";
  private _objType = "sofa";
  private _floor = localStorage.getItem(LS_FLOOR) ?? "";
  private _side: Side = "none";
  private _radars?: DiscoveredRadar[];
  private _pendingRadar?: DiscoveredRadar;
  private _cal?: Cal;
  private _heat?: Heatmap;
  private _heatTimer?: number;
  private _cov?: CoverageMap;
  private _suggest: Pt[][] = [];
  private _placeEntity?: string;
  private _learnFor = 600;
  private _busy = false;
  private _clipboard: { coll: Collection; item: any }[] = [];
  /** true between sending a save and its reply: our own plan push must not look like someone else's change */
  private _saving = false;
  private _canEdit = false;
  private undo: string[] = [];
  private redo: string[] = [];
  private unsubs: Array<() => void> = [];
  private _connected = false;
  /** after a failed connect, wait before retrying (doubles up to a minute) instead of retrying on every hass update */
  private _retryAt = 0;
  private _retryMs = 2000;

  connectedCallback(): void {
    super.connectedCallback();
    window.addEventListener("keydown", this.onKey);
    if (this.hass && !this._connected) this.connect();
  }
  disconnectedCallback(): void {
    super.disconnectedCallback();
    window.removeEventListener("keydown", this.onKey);
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    this._connected = false;
    clearInterval(this._heatTimer);
  }
  protected updated(): void {
    if (this.hass && !this._connected && this.isConnected && Date.now() >= this._retryAt) this.connect();
    this.refreshBackground();
  }

  private async connect(): Promise<void> {
    this._connected = true;
    try {
      const r = await getPlan(this.hass);
      this._plan = r.plan;
      this._serverRev = r.plan.revision;
      this._canEdit = r.can_edit;
      const u1 = await subscribeTracks(this.hass, (p) => (this._tracks = p));
      this.unsubs.push(() => void u1());
      const u2 = await subscribePlan(this.hass, (plan) => {
        if (plan.revision <= this._serverRev) return;          // our own save, or the initial push of what we already have
        if (this._saving) return;
        if (this._dirty) { this._msg = `The plan was changed elsewhere (revision ${plan.revision}). Save will be refused; reload to get it.`; return; }
        this._plan = plan;
        this._serverRev = plan.revision;
      });
      this.unsubs.push(() => void u2());
      this._retryMs = 2000;
      if (this._layers.heatmap) this.toggleHeat(true);
      if (this._layers.analysis) this.loadCoverage();
    } catch (e: any) {
      this._msg = `Could not load the plan: ${e?.message ?? e}`;
      this._connected = false;
      this.unsubs.forEach((u) => u()); this.unsubs = [];
      this._retryAt = Date.now() + this._retryMs; this._retryMs = Math.min(60000, this._retryMs * 2);
      setTimeout(() => this.requestUpdate(), this._retryAt - Date.now() + 50);
    }
  }

  // ------------------------------------------------------------------------------------------------ floors
  private get floor(): Floor | undefined {
    const fl = this._plan?.floors;
    return fl ? fl.find((f) => f.id === this._floor) ?? fl[0] : undefined;
  }
  private floorIndex(): number { return Math.max(0, this._plan?.floors.indexOf(this.floor!) ?? 0); }
  /** background image of the shown floor: the floor's own, or (first floor only) the plan-wide one */
  private background(): { image: string; extent: [number, number, number, number] } | undefined {
    const f = this.floor as any;
    return f?.background ?? (this.floorIndex() === 0 ? this._plan?.background : undefined);
  }
  private refreshBackground(): void {
    const key = this.background()?.image ?? "";
    if (key === this._bgKey || !this.hass) return;
    this._bgKey = key;
    if (!key) { this._bg = undefined; return; }
    assetUrl(this.hass, key).then((u) => { if (this._bgKey === key) this._bg = u; }).catch(() => (this._bg = undefined));
  }
  private _bgRetryAt = 0;
  /** Re-sign the background once its URL stops working (at most every 30 s, so a missing file does not loop). */
  private bgError = (): void => {
    const key = this._bgKey;
    if (!key || !this.hass || Date.now() < this._bgRetryAt) return;
    this._bgRetryAt = Date.now() + 30000;
    forgetAssetUrl(key);
    assetUrl(this.hass, key).then((u) => { if (this._bgKey === key) this._bg = u; }).catch(() => undefined);
  }
  private setFloor(id: string): void {
    this._floor = id;
    localStorage.setItem(LS_FLOOR, id);
    this._sel = undefined; this._multi = []; this._cov = undefined;
    if (this._layers.heatmap) this.loadHeat();
    if (this._layers.analysis) this.loadCoverage();
  }
  private addFloor(): void {
    const name = prompt("Name of the new floor (e.g. Upstairs, Basement):");
    if (!name || !this._plan) return;
    if (!this._editing) this.startEdit();
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "floor";
    let id = base, n = 2;
    while (this._plan.floors.some((f) => f.id === id)) id = `${base}_${n++}`;
    const ext = this.floor?.extent ?? [0, 0, 40, 30];
    this._plan.floors.push({ id, name, extent: [...ext] as [number, number, number, number], rooms: [], walls: [], openings: [],
      lights: [], objects: [], sensors: [], zones: [], labels: [], devices: [] });
    this.commit();
    this.setFloor(id);
  }
  private deleteFloor(): void {
    const f = this.floor;
    if (!f || !this._plan || this._plan.floors.length < 2) return;
    if (!confirm(`Delete the floor "${f.name ?? f.id}" and everything on it?`)) return;
    if (!this._editing) this.startEdit();
    this._plan.floors = this._plan.floors.filter((x) => x.id !== f.id);
    this.commit();
    this.setFloor(this._plan.floors[0].id);
  }

  // ------------------------------------------------------------------------------------------------ keys
  private onKey = (e: KeyboardEvent) => {
    if (!this._editing) return;
    const tag = (e.composedPath()[0] as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === "z") { e.preventDefault(); e.shiftKey ? this.doRedo() : this.doUndo(); }
    else if (mod && k === "y") { e.preventDefault(); this.doRedo(); }
    else if (mod && k === "s") { e.preventDefault(); this.save(); }
    else if (mod && k === "c") { e.preventDefault(); this.copy(); }
    else if (mod && k === "v") { e.preventDefault(); this.paste(); }
    else if (mod && k === "d") { e.preventDefault(); this.copy(); this.paste(); }
    else if (e.key === "Escape") { this.setTool("select"); this._multi = []; }
    else if ((e.key === "Delete" || e.key === "Backspace") && this._sel) { e.preventDefault(); this.deleteSelection(); }
    else if (e.key.startsWith("Arrow") && this._sel) {
      e.preventDefault();
      const step = e.shiftKey ? 1 : 1 / 12;
      const d: Pt = e.key === "ArrowLeft" ? [-step, 0] : e.key === "ArrowRight" ? [step, 0] : e.key === "ArrowUp" ? [0, -step] : [0, step];
      for (const it of this.selectedItems()) moveItem(it.item, d);
      this.commit();
    }
  };

  private view(): CasitaPlanView | null { return this.renderRoot.querySelector("casita-plan-view"); }
  private setTool(t: Tool): void {
    this._tool = t;
    const v = this.view();
    if (v) { v.pending = []; v.requestUpdate(); }
    if (t !== "add-light") this._placeEntity = undefined;
    if (t !== "add-radar") this._pendingRadar = undefined;
  }

  // ------------------------------------------------------------------------------------------------ edit state
  private startEdit(): void {
    this._editing = true;
    this._plan = structuredClone(this._plan!);
    this.undo = [JSON.stringify(this._plan)];
    this.redo = [];
    this._layers = { ...this._layers, coverage: true };
  }

  private async cancelEdit(): Promise<void> {
    if (this._dirty && !confirm("Discard unsaved changes?")) return;
    this._editing = false;
    this._dirty = false;
    this._sel = undefined;
    this._multi = [];
    this._cal = undefined;
    this._suggest = [];
    if (this._side === "lights") this._side = "none";
    this.setTool("select");
    const r = await getPlan(this.hass);
    this._plan = r.plan;
    this._serverRev = r.plan.revision;
    this._msg = "";
  }

  private commit(): void {
    const snap = JSON.stringify(this._plan);
    if (this.undo[this.undo.length - 1] !== snap) {
      this.undo.push(snap);
      if (this.undo.length > 200) this.undo.shift();
      this.redo = [];
      this._dirty = true;
    }
    this._plan = { ...this._plan! };
    this.requestUpdate();
  }
  private doUndo(): void {
    if (this.undo.length < 2) return;
    this.redo.push(this.undo.pop()!);
    this._plan = JSON.parse(this.undo[this.undo.length - 1]);
    this._dirty = this.undo.length > 1;
  }
  private doRedo(): void {
    const s = this.redo.pop();
    if (!s) return;
    this.undo.push(s);
    this._plan = JSON.parse(s);
    this._dirty = true;
  }

  private async save(): Promise<void> {
    if (!this._plan || this._saving) return;
    this._saving = true;
    try {
      const r = await savePlan(this.hass, this._plan, this._serverRev);
      this._serverRev = r.revision;
      this._plan = { ...this._plan, revision: r.revision };
      this._dirty = false;
      this.undo = [JSON.stringify(this._plan)];
      this.redo = [];
      this.flash(`Saved (revision ${r.revision}).`);
      if (this._layers.analysis) this.loadCoverage();
    } catch (e: any) {
      this._msg = e?.code === "revision_conflict"
        ? "Save refused: someone else (or a script) changed the plan. Press Done to reload, then redo your edit."
        : `Save failed: ${e?.message ?? e}`;
    } finally {
      this._saving = false;
    }
  }

  private flash(text: string, ms = 3000): void {
    this._msg = text;
    setTimeout(() => { if (this._msg === text) this._msg = ""; }, ms);
  }

  // ------------------------------------------------------------------------------------------------ selection
  private findItem(id: string): { coll: Collection; item: any } | undefined {
    const f = this.floor;
    if (!f) return undefined;
    for (const c of ["sensors", "lights", "devices", "openings", "walls", "zones", "rooms", "labels", "objects"] as Collection[]) {
      const it = (f[c] as any[] | undefined)?.find((x) => x.id === id);
      if (it) return { coll: c, item: it };
    }
    return undefined;
  }
  private selectedItem(): { coll?: Collection; item?: any } { return (this._sel && this.findItem(this._sel)) || {}; }
  private selectedItems(): { coll: Collection; item: any }[] {
    const ids = [...new Set([...(this._sel ? [this._sel] : []), ...this._multi])];
    return ids.map((i) => this.findItem(i)).filter((x): x is { coll: Collection; item: any } => !!x);
  }

  private deleteItem(id: string): void {
    const f = this.floor!;
    for (const c of Object.keys(f) as Collection[]) {
      const arr = (f as any)[c];
      if (Array.isArray(arr)) {
        const i = arr.findIndex((x: any) => x?.id === id);
        if (i >= 0) { arr.splice(i, 1); break; }
      }
    }
  }
  private deleteSelection(): void {
    const items = this.selectedItems();
    if (items.length > 1 && !confirm(`Delete ${items.length} items?`)) return;
    for (const it of items) this.deleteItem(it.item.id);
    this._sel = undefined;
    this._multi = [];
    this.commit();
  }

  private copy(): void {
    this._clipboard = this.selectedItems().map((x) => ({ coll: x.coll, item: structuredClone(x.item) }));
    if (this._clipboard.length) this.flash(`Copied ${this._clipboard.length} item${this._clipboard.length > 1 ? "s" : ""}.`, 1500);
  }
  private paste(): void {
    const f = this.floor;
    if (!f || !this._clipboard.length) return;
    const ids = new Set<string>();
    for (const fl of this._plan!.floors) for (const c of Object.values(fl)) if (Array.isArray(c)) for (const i of c as any[]) if (i?.id) ids.add(i.id);
    const fresh: string[] = [];
    for (const { coll, item } of this._clipboard) {
      const it = structuredClone(item);
      const base = String(it.id).replace(/_\d+$/, "");
      let n = 2;
      while (ids.has(`${base}_${n}`)) n++;
      it.id = `${base}_${n}`;
      ids.add(it.id);
      delete it.managed_by;
      moveItem(it, [1, 1]);
      if (!f[coll]) (f as any)[coll] = [];
      (f[coll] as any[]).push(it);
      fresh.push(it.id);
    }
    this._sel = fresh[0];
    this._multi = fresh.slice(1);
    this.commit();
  }

  /** Line up the selected items (by their position, or by their bounding box for walls / rooms / zones). */
  private align(how: "left" | "right" | "top" | "bottom" | "hcenter" | "vcenter"): void {
    const items = this.selectedItems();
    if (items.length < 2) return;
    const boxes = items.map((x) => bbox(x.item));
    const ax = how === "left" ? Math.min(...boxes.map((b) => b[0])) : how === "right" ? Math.max(...boxes.map((b) => b[2]))
      : boxes.reduce((s, b) => s + (b[0] + b[2]) / 2, 0) / boxes.length;
    const ay = how === "top" ? Math.min(...boxes.map((b) => b[1])) : how === "bottom" ? Math.max(...boxes.map((b) => b[3]))
      : boxes.reduce((s, b) => s + (b[1] + b[3]) / 2, 0) / boxes.length;
    items.forEach((x, i) => {
      const b = boxes[i];
      const d: Pt = how === "left" ? [ax - b[0], 0] : how === "right" ? [ax - b[2], 0] : how === "hcenter" ? [ax - (b[0] + b[2]) / 2, 0]
        : how === "top" ? [0, ay - b[1]] : how === "bottom" ? [0, ay - b[3]] : [0, ay - (b[1] + b[3]) / 2];
      moveItem(x.item, d);
    });
    this.commit();
  }

  private setLayer(k: LayerKey, v: boolean): void {
    this._layers = { ...this._layers, [k]: v };
    localStorage.setItem(LS_LAYERS, JSON.stringify(this._layers));
    if (k === "heatmap") this.toggleHeat(v);
    if (k === "analysis" && v) this.loadCoverage();
  }

  // ------------------------------------------------------------------------------------------------ radar tools
  private loadRadars = async (): Promise<void> => {
    try { this._radars = await discoverRadars(this.hass); } catch (e: any) { this._radars = []; this._msg = `Radar discovery failed: ${e?.message ?? e}`; }
  };
  private addDiscovered(r: DiscoveredRadar): void {
    if (!this._editing) this.startEdit();
    this._tool = "add-radar";
    this._pendingRadar = r;
    this.flash(`Click where "${r.name}" is mounted, then aim it with the orange handle.`, 6000);
  }
  private onToolDone(id: string): void {
    const r = this._pendingRadar;
    const placed = this._placeEntity;
    this.setTool("select");
    if (r) {
      const it = this.findItem(id)?.item;
      if (it) {
        it.device = r.device; it.entity_prefix = r.prefix; it.name = r.name; it.status = "active";
        it.id = this.freeId(r.prefix.startsWith("radar") ? r.prefix : `radar_${r.prefix}`, id);
        this._sel = it.id;
        this.commit();
      }
    }
    if (placed) this._side = "lights";
  }
  private freeId(want: string, current: string): string {
    const ids = new Set<string>();
    for (const fl of this._plan!.floors) for (const c of Object.values(fl)) if (Array.isArray(c)) for (const i of c as any[]) if (i?.id && i.id !== current) ids.add(i.id);
    let id = want.toLowerCase().replace(/[^a-z0-9_-]+/g, "_"), n = 2;
    while (ids.has(id)) id = `${want}_${n++}`;
    return id;
  }

  private toggleHeat(on: boolean): void {
    clearInterval(this._heatTimer);
    if (!on) { this._heat = undefined; return; }
    this.loadHeat();
    this._heatTimer = window.setInterval(() => this.loadHeat(), 15000);
  }
  private async loadHeat(): Promise<void> {
    try { this._heat = await heatmap(this.hass, this.floor?.id); } catch { /* older integration */ }
  }
  private async loadCoverage(): Promise<void> {
    if (!this._plan) return;
    try { this._cov = await coverageMap(this.hass, this.floor?.id, 0.75); } catch (e: any) { this._msg = `Coverage: ${e?.message ?? e}`; }
  }

  private startLearn = async (): Promise<void> => {
    try { await learnStart(this.hass, this._learnFor); this.flash("Learning: leave the rooms empty (fans and curtains may run).", 6000); }
    catch (e: any) { this._msg = `Learn: ${e?.message ?? e}`; }
  };
  private stopLearn = async (): Promise<void> => {
    try {
      const s = await learnStop(this.hass);
      const fid = this.floor?.id;
      this._suggest = s.filter((z) => !fid || z.floor === fid).map((z) => z.polygon);
      this.flash(this._suggest.length ? `${this._suggest.length} spot${this._suggest.length > 1 ? "s" : ""} kept triggering the radars with nobody there.`
        : "Nothing kept triggering the radars: no ignore zones needed.", 6000);
    } catch (e: any) { this._msg = `Learn: ${e?.message ?? e}`; }
  };
  private suggestGhosts = async (): Promise<void> => {
    try {
      const fid = this.floor?.id;
      const s = await ghosts(this.hass);
      this._suggest = s.filter((z) => !fid || z.floor === fid).map((z) => z.polygon);
      this.flash(this._suggest.length ? `${this._suggest.length} spot${this._suggest.length > 1 ? "s" : ""} held a 'person' who never walked in or moved.`
        : "No still tracks that look like reflections. Mark seating, beds and desks as zone types so they are never suggested.", 6000);
    } catch (err) {
      this.flash(`Could not get suggestions: ${(err as Error).message}`, 6000);
    }
  };

  private acceptSuggestions = (): void => {
    if (!this._editing) this.startEdit();
    const f = this.floor!;
    f.zones = f.zones ?? [];
    let n = 1;
    for (const poly of this._suggest) {
      while (f.zones.some((z) => z.id === `ignore_learned_${n}`)) n++;
      f.zones.push({ id: `ignore_learned_${n}`, kind: "ignore", name: "Learned ignore", polygon: poly });
    }
    this._suggest = [];
    this.commit();
  };

  private toggleRecord = async (): Promise<void> => {
    try {
      if (this._tracks.recording) { const f = await recordStop(this.hass); this.flash(`Saved ${f ?? "the recording"} in /config/casita_plan/recordings.`, 6000); }
      else { const f = await recordStart(this.hass, 600); this.flash(`Recording raw radar frames to ${f} (10 min max).`, 6000); }
    } catch (e: any) { this._msg = `Record: ${e?.message ?? e}`; }
  };

  // calibration wizard
  private startCal(radar: string): void {
    this._cal = { radar, pairs: [], keepMount: true };
    this._tool = "calibrate";
  }
  private onCalPoint(p: Pt): void {
    const cal = this._cal;
    if (!cal) return;
    const raw = this._tracks.raw.filter((r) => r.sensor === cal.radar);
    if (raw.length !== 1) {
      cal.error = raw.length ? `The radar sees ${raw.length} targets: only the person standing at the spot should be in view.`
        : "The radar sees nobody right now: stand still in its view, then click your spot.";
      this._cal = { ...cal };
      return;
    }
    cal.pairs.push([[raw[0].x, raw[0].y], [round4(p[0]), round4(p[1])]]);
    cal.error = undefined;
    cal.fit = undefined;
    this._cal = { ...cal };
  }
  private solveCal = async (): Promise<void> => {
    const cal = this._cal!;
    const s = this.findItem(cal.radar)?.item as Sensor | undefined;
    try {
      cal.fit = await solvePose(this.hass, cal.pairs, null, cal.keepMount && s ? s.at : null);
      cal.error = undefined;
    } catch (e: any) { cal.error = e?.message ?? String(e); }
    this._cal = { ...cal };
  };
  private applyCal = (): void => {
    const cal = this._cal!;
    const s = this.findItem(cal.radar)?.item as Sensor | undefined;
    if (!s || !cal.fit) return;
    if (!cal.keepMount) s.at = [round4(cal.fit.at[0]), round4(cal.fit.at[1])];
    s.heading = round4(cal.fit.heading);
    s.mirror = cal.fit.mirror;
    this._cal = undefined;
    this.setTool("select");
    this.commit();
    this.flash("Radar pose updated from calibration. Save to keep it.");
  };

  private async autoCoverage(s: Sensor): Promise<void> {
    try {
      s.coverage = await suggestCoverage(this.hass, s, this.floor?.id);
      this.commit();
    } catch (e: any) { this._msg = `Coverage: ${e?.message ?? e}`; }
  }

  // ------------------------------------------------------------------------------------------------ background
  private async uploadBackground(file: File): Promise<void> {
    if (!this._editing) this.startEdit();
    this._busy = true;
    try {
      const name = await uploadAsset(this.hass, file);
      const f = this.floor as any;
      const bg = { image: name, extent: [...(this.background()?.extent ?? f.extent)] as [number, number, number, number] };
      if (this.floorIndex() === 0) this._plan!.background = bg; else f.background = bg;
      this._bgKey = "";
      this.commit();
      this.flash("Background added. Now use 'Scale from a known length' in Settings so it matches real distances.", 8000);
    } catch (e: any) { this._msg = `Upload failed: ${e?.message ?? e}`; }
    this._busy = false;
  }
  private onBgScale(a: Pt, b: Pt): void {
    this.setTool("select");
    const bg = this.background();
    if (!bg) return;
    const units = this._plan?.display_units ?? "ft";
    const ans = prompt(`That line measures ${fmtLen(dist(a, b), units)} on the image. How long is it really? (e.g. 12'6", 3.8m)`);
    if (!ans) return;
    const real = parseLen(ans, units);
    if (!(real > 0)) { this._msg = `Could not read "${ans}" as a length.`; return; }
    const k = real / dist(a, b);
    const e = bg.extent;
    bg.extent = [round4(a[0] + (e[0] - a[0]) * k), round4(a[1] + (e[1] - a[1]) * k), round4(a[0] + (e[2] - a[0]) * k), round4(a[1] + (e[3] - a[1]) * k)];
    this.commit();
    this.flash(`Background scaled by ${k.toFixed(3)}. Adjust its position in Settings if needed.`, 6000);
  }

  // ------------------------------------------------------------------------------------------------ render
  protected render() {
    setLanguage(this.hass);
    const sel = this.selectedItem();
    const people = this._tracks.tracks.filter((t) => t.confirmed && !t.kind).length;
    const floors = this._plan?.floors ?? [];
    const f = this.floor;
    const empty = !!f && !f.rooms.length && !f.walls.length && !this.background();
    const showSide = this._side !== "none" || (this._editing && !!this._plan);
    return html`
      <div class="top">
        <ha-menu-button .hass=${this.hass} .narrow=${this.narrow}></ha-menu-button>
        <div class="title">Casita Plan</div>
        ${floors.length > 1 || this._editing ? html`<select class="snap" title=${t("Floor")} @change=${(e: Event) => {
            const el = e.target as HTMLSelectElement;
            if (el.value === "__add") { el.value = f!.id; this.addFloor(); } else this.setFloor(el.value); }}>
          ${floors.map((x) => html`<option value=${x.id} ?selected=${x === f}>${x.name ?? x.id}</option>`)}
          ${this._editing ? html`<option value="__add">${t("+ Add floor…")}</option>` : nothing}</select>` : nothing}
        <div class="stat" title=${t("People tracked by radar")}>${peopleCount(people)}</div>
        <div class="spacer"></div>
        ${this._editing ? html`
          <div class="tools">${TOOLS.map(([tl, icon, label]) => html`<button class="tool ${this._tool === tl ? "on" : ""}" title=${t(label)}
            @click=${() => this.setTool(tl)}><ha-icon icon=${icon}></ha-icon></button>`)}</div>
          ${this.renderToolOptions()}
          <select class="snap" title=${t("Snap")} @change=${(e: Event) => (this._snap = Number((e.target as HTMLSelectElement).value))}>
            ${[[1 / 12, '1"'], [0.25, '3"'], [0.5, '6"'], [1, "1'"], [0, t("off")]].map(([v, l]) =>
              html`<option value=${v} ?selected=${this._snap === v}>${t("snap")} ${l}</option>`)}
          </select>
          <button class="tool" title=${t("Undo (Ctrl+Z)")} ?disabled=${this.undo.length < 2} @click=${this.doUndo}><ha-icon icon="mdi:undo"></ha-icon></button>
          <button class="tool" title=${t("Redo (Ctrl+Y)")} ?disabled=${!this.redo.length} @click=${this.doRedo}><ha-icon icon="mdi:redo"></ha-icon></button>
          <button class="primary" ?disabled=${!this._dirty} @click=${this.save}>${t("Save")}</button>
          <button @click=${this.cancelEdit}>${t("Done")}</button>` : html`
          ${this._canEdit ? html`<button @click=${this.startEdit}><ha-icon icon="mdi:pencil"></ha-icon> ${t("Edit")}</button>` : nothing}`}
        ${this._canEdit ? html`
          <button class="tool ${this._side === "radar" ? "on" : ""}" title=${t("Radar tools: find radars, coverage, heatmap, learn ignore zones")}
            @click=${() => this.openSide("radar")}><ha-icon icon="mdi:radar"></ha-icon></button>
          ${this._editing ? html`<button class="tool ${this._side === "lights" ? "on" : ""}" title=${t("Lights not on the plan yet")}
            @click=${() => this.openSide("lights")}><ha-icon icon="mdi:lightbulb-question-outline"></ha-icon></button>` : nothing}
          <button class="tool ${this._side === "settings" ? "on" : ""}" title=${t("Plan settings: units, floors, background, people, tracking")}
            @click=${() => this.openSide("settings")}><ha-icon icon="mdi:cog-outline"></ha-icon></button>` : nothing}
        <button class="tool" title=${t("Layers")} @click=${() => (this._showLayers = !this._showLayers)}><ha-icon icon="mdi:layers-outline"></ha-icon></button>
        <button class="tool" title=${t("Fit")} @click=${() => this.view()?.fit()}><ha-icon icon="mdi:fit-to-screen-outline"></ha-icon></button>
      </div>
      ${this._msg ? html`<div class="msg"><span>${this._msg}</span><button class="x" @click=${() => (this._msg = "")}>✕</button></div>` : nothing}
      ${this._multi.length && this._editing ? this.renderMultiBar() : nothing}
      <div class="body">
        <casita-plan-view .hass=${this.hass} .plan=${this._plan} .tracks=${this._tracks} .layers=${this._layers} .bgUrl=${this._bg}
          @casita-bg-error=${this.bgError}
          .editing=${this._editing} .tool=${this._tool} .selected=${this._sel} .snapStep=${this._snap} .deviceKind=${this._devKind}
          .floorId=${f?.id} .heatmap=${this._heat} .analysis=${this._cov} .openingKind=${this._openKind} .objectType=${this._objType}
          .multi=${this._multi} .suggestions=${this._suggest} .calPoints=${this._cal?.pairs.map((p) => p[1]) ?? []}
          .placeEntity=${this._placeEntity}
          @select=${(e: CustomEvent) => (this._sel = e.detail.id)}
          @multi=${(e: CustomEvent) => (this._multi = e.detail.ids)}
          @plan-change=${() => { this._dirty = true; this.requestUpdate(); }}
          @plan-commit=${() => this.commit()}
          @tool-done=${(e: CustomEvent) => this.onToolDone(e.detail.id)}
          @notice=${(e: CustomEvent) => this.flash(e.detail.text, 6000)}
          @cal-point=${(e: CustomEvent) => this.onCalPoint(e.detail.p)}
          @bg-scale=${(e: CustomEvent) => this.onBgScale(e.detail.a, e.detail.b)}></casita-plan-view>
        ${empty && this._canEdit && this._side === "none" ? this.renderWelcome() : nothing}
        ${this._showLayers ? html`<div class="layers">${LAYER_LABELS.map(([k, l]) => html`<label><input type="checkbox" .checked=${this._layers[k]}
            @change=${(e: Event) => this.setLayer(k, (e.target as HTMLInputElement).checked)} />${t(l)}</label>`)}
          ${this._layers.analysis && this._cov ? this.renderCoverageTable() : nothing}</div>` : nothing}
        ${showSide ? html`<aside class="side">
          ${this._side === "radar" ? this.renderRadarSide() : this._side === "settings" ? this.renderSettings()
            : this._side === "lights" ? this.renderLightsTray() : html`
            ${this._cal ? this.renderCal() : nothing}
            <casita-plan-inspector .hass=${this.hass} .floor=${f} .coll=${sel.coll} .item=${sel.item} .units=${this._plan?.display_units ?? "ft"}
              @item-change=${() => this.commit()}
              @item-delete=${(e: CustomEvent) => { this.deleteItem(e.detail.id); this._sel = undefined; this.commit(); }}></casita-plan-inspector>
            ${sel.coll === "sensors" && sel.item?.kind === "ld2450" ? this.renderRadarExtras(sel.item) : nothing}`}
        </aside>` : nothing}
      </div>`;
  }

  private openSide(s: Side): void {
    this._side = this._side === s ? "none" : s;
    if (this._side === "radar" && !this._radars) this.loadRadars();
  }

  private renderToolOptions(): TemplateResult | typeof nothing {
    const sel = (title: string, opts: [string, string][], cur: string, set: (v: string) => void) => html`<select class="snap" title=${title}
      @change=${(e: Event) => set((e.target as HTMLSelectElement).value)}>${opts.map(([k, l]) => html`<option value=${k} ?selected=${cur === k}>${l}</option>`)}</select>`;
    if (this._tool === "add-device") return sel("Device to add", DEVICE_KINDS, this._devKind, (v) => (this._devKind = v as Device["kind"]));
    if (this._tool === "add-opening") return sel("Kind", OPENING_KINDS.map((k) => [k, k.replace(/_/g, " ")]), this._openKind, (v) => (this._openKind = v as Opening["kind"]));
    if (this._tool === "add-object") {
      return html`<select class="snap" title="Furniture" @change=${(e: Event) => (this._objType = (e.target as HTMLSelectElement).value)}>
        ${OBJECT_GROUPS.map(([g, ks]) => html`<optgroup label=${g}>${ks.map((k) => html`<option value=${k} ?selected=${this._objType === k}>${OBJECT_TYPES[k][0]}</option>`)}</optgroup>`)}
      </select>`;
    }
    return nothing;
  }

  private renderMultiBar(): TemplateResult {
    const n = this.selectedItems().length;
    const b = (how: "left" | "right" | "top" | "bottom" | "hcenter" | "vcenter", icon: string, tip: string) =>
      html`<button class="tool" title=${t(tip)} @click=${() => this.align(how)}><ha-icon icon=${icon}></ha-icon></button>`;
    return html`<div class="multibar">${t("{n} selected", { n })}
      ${b("left", "mdi:align-horizontal-left", "Align left")}${b("hcenter", "mdi:align-horizontal-center", "Align centres (horizontal)")}
      ${b("right", "mdi:align-horizontal-right", "Align right")}${b("top", "mdi:align-vertical-top", "Align top")}
      ${b("vcenter", "mdi:align-vertical-center", "Align centres (vertical)")}${b("bottom", "mdi:align-vertical-bottom", "Align bottom")}
      <button class="tool" title=${t("Duplicate (Ctrl+D)")} @click=${() => { this.copy(); this.paste(); }}><ha-icon icon="mdi:content-duplicate"></ha-icon></button>
      <button class="tool" title=${t("Delete")} @click=${() => this.deleteSelection()}><ha-icon icon="mdi:delete-outline"></ha-icon></button>
      <button class="tool" title=${t("Clear selection")} @click=${() => { this._multi = []; }}><ha-icon icon="mdi:close"></ha-icon></button></div>`;
  }

  private renderWelcome(): TemplateResult {
    return html`<div class="welcome">
      <h2>${t("Let's draw your home")}</h2>
      <ol>
        <li><b>${t("Start from a picture")}</b> ${t("(optional): a floor plan, sketch or listing image.")}
          <label class="filebtn">${t("Upload image")}<input type="file" accept=".svg,.png,.jpg,.jpeg,.webp"
            @change=${(e: Event) => { const fl = (e.target as HTMLInputElement).files?.[0]; if (fl) this.uploadBackground(fl); }} /></label>
          ${t("Then scale it from one wall whose length you know (Settings).")}</li>
        <li><b>${t("Draw the walls")}</b> <ha-icon icon="mdi:wall"></ha-icon>${t(": click both ends. Ends snap to each other.")}</li>
        <li><b>${t("Make rooms")}</b> <ha-icon icon="mdi:format-color-fill"></ha-icon>${t(": click inside each space the walls close.")}</li>
        <li><b>${t("Add doors and windows")}</b> <ha-icon icon="mdi:door"></ha-icon>${t(", then place your")} <b>${t("radars")}</b>
          <button @click=${() => this.openSide("radar")}>${t("find radars")}</button></li>
      </ol>
      <button class="primary" @click=${() => { if (!this._editing) this.startEdit(); this.setTool("add-wall"); }}>${t("Start drawing walls")}</button>
    </div>`;
  }

  private renderCoverageTable(): TemplateResult {
    const f = this.floor!;
    return html`<div class="covtable"><div class="lg"><span class="c0"></span>none <span class="c1"></span>1 radar <span class="c2"></span>2+</div>
      ${f.rooms.filter((r) => this._cov!.rooms[r.id]).map((r) => {
        const c = this._cov!.rooms[r.id];
        return html`<div class="covrow"><span>${r.name ?? r.id}</span><span class=${c.covered < 0.6 ? "bad" : ""}>${Math.round(c.covered * 100)}%</span></div>`;
      })}${this._dirty ? html`<div class="hint">Shows the saved plan: save to include your edits.</div>` : nothing}</div>`;
  }

  private renderRadarExtras(s: Sensor): TemplateResult {
    const h = this._tracks.health?.[s.id];
    const raw = this._tracks.raw.filter((r) => r.sensor === s.id).length;
    return html`<div class="box">
      <div class="boxhead">Live</div>
      ${h ? html`<div class="kv"><span>Data</span><b class=${h.source === "none" ? "bad" : ""}>${h.source === "frames" ? "frame events"
            : h.source === "entities" ? "per-target entities" : "nothing yet"}</b></div>
        <div class="kv"><span>Update rate</span><b>${h.rate ? `${h.rate}/s` : "-"}</b></div>
        <div class="kv"><span>Last data</span><b class=${h.age !== null && h.age > 30 ? "bad" : ""}>${h.age === null ? "never" : `${h.age}s ago`}</b></div>
        ${h.link ? html`<div class="kv"><span>Radar UART link</span><b class=${h.link === "on" ? "" : "bad"}>${h.link === "on" ? "ok" : h.link}</b></div>` : nothing}`
        : html`<div class="hint">Save the plan to start reading this radar.</div>`}
      <div class="kv"><span>Targets now</span><b>${raw}</b></div>
      <div class="btns">
        <button @click=${() => this.startCal(s.id)} title="Stand at a few spots and click them: the radar's angle (and position) is solved">Calibrate…</button>
        <button @click=${() => this.autoCoverage(s)} title="Pick the rooms this radar's field of view reaches">Auto coverage</button>
      </div></div>`;
  }

  private renderCal(): TemplateResult {
    const c = this._cal!;
    const need = c.keepMount ? 1 : 2;
    const units = this._plan?.display_units ?? "ft";
    return html`<div class="box cal">
      <div class="boxhead">Calibrate ${c.radar}</div>
      <ol class="steps"><li>One person stands still where this radar sees them (only them).</li>
        <li>Click exactly where they stand on the plan. Repeat at 3-5 spots spread across the room.</li></ol>
      <label class="chk"><input type="checkbox" .checked=${c.keepMount}
          @change=${(e: Event) => { c.keepMount = (e.target as HTMLInputElement).checked; c.fit = undefined; this._cal = { ...c }; }} />
        The mount position on the plan is right (solve the angle only)</label>
      ${c.pairs.map((p, i) => html`<div class="kv"><span>${i + 1}. radar saw ${Math.round(p[0][0])}, ${Math.round(p[0][1])} mm</span>
        <button class="x" @click=${() => { c.pairs.splice(i, 1); c.fit = undefined; this._cal = { ...c }; }}>✕</button></div>`)}
      ${c.error ? html`<div class="hint bad">${c.error}</div>` : nothing}
      ${c.fit ? html`<div class="kv"><span>Heading</span><b>${c.fit.heading.toFixed(1)}°${c.fit.mirror ? " (mirrored)" : ""}</b></div>
        ${c.keepMount ? nothing : html`<div class="kv"><span>Mount</span><b>${c.fit.at.map((v) => v.toFixed(2)).join(", ")}</b></div>`}
        <div class="kv"><span>Fit error</span><b class=${c.fit.rms_ft > 1 ? "bad" : ""}>${fmtLen(c.fit.rms_ft, units)} rms</b></div>` : nothing}
      <div class="btns">
        <button ?disabled=${c.pairs.length < need} @click=${this.solveCal}>Solve</button>
        <button class="primary" ?disabled=${!c.fit} @click=${this.applyCal}>Apply</button>
        <button @click=${() => { this._cal = undefined; this.setTool("select"); }}>Cancel</button>
      </div></div>`;
  }

  private renderRadarSide(): TemplateResult {
    const health = this._tracks.health ?? {};
    const learning = this._tracks.learning;
    const radars = (this.floor?.sensors ?? []).filter((s) => s.kind === "ld2450");
    return html`<div class="sidehead">Radar tools<button class="x" @click=${() => (this._side = "none")}>✕</button></div>
      <div class="box"><div class="boxhead">Radars in Home Assistant <button class="link" @click=${this.loadRadars}>refresh</button></div>
        ${this._radars === undefined ? html`<div class="hint">Looking…</div>` : !this._radars.length
          ? html`<div class="hint">No LD2450 radars found. Flash a node with the Casita ESPHome package (or use any device whose entities are named
            <code>sensor.*_target_1_x</code>) and add it to Home Assistant.</div>`
          : this._radars.map((r) => html`<div class="radar">
            <div><b>${r.name}</b><div class="hint">${[r.manufacturer, r.model].filter(Boolean).join(" ") || r.prefix}${r.available ? "" : " · offline"}</div></div>
            ${r.in_plan ? html`<span class="tag" title="Already on the plan">${r.in_plan}</span>`
              : html`<button @click=${() => this.addDiscovered(r)}>Place</button>`}</div>`)}
      </div>
      <div class="box"><div class="boxhead">Health</div>
        ${radars.length ? radars.map((s) => { const h = health[s.id]; return html`<div class="kv"><span>${s.name ?? s.id}</span>
          <b class=${!h || h.source === "none" || (h.age ?? 0) > 30 ? "bad" : ""}>${!h ? "not saved yet" : h.source === "none" ? "no data"
            : `${h.rate}/s · ${h.source === "frames" ? "frames" : "entities"}`}</b></div>`; }) : html`<div class="hint">No radars on this floor.</div>`}
      </div>
      <div class="box"><div class="boxhead">Coverage</div>
        <label class="chk"><input type="checkbox" .checked=${this._layers.analysis}
          @change=${(e: Event) => this.setLayer("analysis", (e.target as HTMLInputElement).checked)} />
          Colour each room's floor by how many radars see it (red = none)</label>
        ${this._layers.analysis && this._cov ? this.renderCoverageTable() : nothing}
        <label class="chk"><input type="checkbox" .checked=${this._layers.heatmap}
          @change=${(e: Event) => this.setLayer("heatmap", (e.target as HTMLInputElement).checked)} />
          Detection heatmap (where people have been in the last few hours)</label>
      </div>
      <div class="box"><div class="boxhead">Learn ignore zones</div>
        <div class="hint">Fans, curtains, plants and vents can look like people. Leave the rooms empty and let the radars watch: the spots that kept
          triggering are suggested as ignore zones for you to review.</div>
        ${learning?.active ? html`<div class="kv"><span>Watching… ${Math.ceil(learning.remaining / 60)} min left</span><b>${learning.points} hits</b></div>
            <div class="btns"><button class="primary" @click=${this.stopLearn}>Stop and suggest</button></div>`
          : learning ? html`<div class="btns"><button class="primary" @click=${this.stopLearn}>Show suggestions</button></div>`
          : html`<div class="btns"><select class="snap" @change=${(e: Event) => (this._learnFor = Number((e.target as HTMLSelectElement).value))}>
              ${[[300, "5 min"], [600, "10 min"], [1800, "30 min"], [3600, "1 hour"], [28800, "8 hours (overnight)"]].map(([v, l]) =>
                html`<option value=${v} ?selected=${this._learnFor === v}>${l}</option>`)}</select>
              <button @click=${this.startLearn}>Start</button></div>`}
        ${!learning?.active ? html`<div class="btns"><button @click=${this.suggestGhosts}
            title="Spots where a 'person' appeared mid-room and has not moved for 15 min or more (seating, bed, workstation and bath zones are skipped)">
            Suggest from still tracks</button></div>` : nothing}
        ${this._suggest.length ? html`<div class="btns"><button class="primary" @click=${this.acceptSuggestions}>Add ${this._suggest.length} ignore
          zone${this._suggest.length > 1 ? "s" : ""}</button><button @click=${() => (this._suggest = [])}>Discard</button></div>` : nothing}
      </div>
      <div class="box"><div class="boxhead">Record</div>
        <div class="hint">Saves raw radar frames to /config/casita_plan/recordings/, to replay with <code>tools/replay.py</code> when tuning tracking.</div>
        <div class="btns"><button @click=${this.toggleRecord}>${this._tracks.recording ? `Stop (${this._tracks.recording})` : "Record 10 min"}</button></div>
      </div>`;
  }

  private renderLightsTray(): TemplateResult {
    const used = new Set<string>();
    for (const fl of this._plan?.floors ?? []) for (const l of fl.lights) { if (l.entity) used.add(l.entity); if (l.fan) used.add(l.fan); }
    const ents = Object.keys(this.hass?.states ?? {}).filter((e) => e.startsWith("light.") && !used.has(e)
      && !this.hass.states[e].attributes.entity_id).sort();      // light groups list their members in entity_id: skip them
    return html`<div class="sidehead">Lights not on the plan<button class="x" @click=${() => (this._side = "none")}>✕</button></div>
      <div class="hint">Click a light, then click where it is on the plan.</div>
      ${ents.length ? ents.map((e) => html`<button class="row ${this._placeEntity === e ? "on" : ""}"
          @click=${() => { this.setTool("add-light"); this._placeEntity = e; }}>
        <ha-icon icon="mdi:lightbulb-outline"></ha-icon><span>${this.hass.states[e].attributes.friendly_name ?? e}</span><small>${e}</small></button>`)
        : html`<div class="hint">Every light is placed.</div>`}`;
  }

  private renderSettings(): TemplateResult {
    const plan = this._plan!;
    const f = this.floor!;
    const tr = (plan.tracking ?? {}) as Record<string, number | string | boolean>;
    const bg = this.background();
    const people = plan.people ?? [];
    const change = (fn: () => void) => { if (!this._editing) this.startEdit(); fn(); this.commit(); };
    return html`<div class="sidehead">Plan settings<button class="x" @click=${() => (this._side = "none")}>✕</button></div>
      ${this._editing ? nothing : html`<div class="hint">Changing anything here starts editing; press Save to keep it.</div>`}
      <div class="box"><div class="boxhead">Display</div>
        <label class="kv"><span>Units</span><select class="snap"
            @change=${(e: Event) => change(() => (this._plan!.display_units = (e.target as HTMLSelectElement).value as "ft" | "m"))}>
          <option value="ft" ?selected=${plan.display_units !== "m"}>feet and inches</option>
          <option value="m" ?selected=${plan.display_units === "m"}>metres</option></select></label>
        <div class="hint">The plan is stored in feet either way; this changes the lengths you see and type.</div>
      </div>
      <div class="box"><div class="boxhead">Floor</div>
        <label class="kv"><span>Name</span><input .value=${f.name ?? f.id}
          @change=${(e: Event) => change(() => (this.floor!.name = (e.target as HTMLInputElement).value))} /></label>
        <div class="btns"><button @click=${() => this.addFloor()}>Add floor</button>
          ${plan.floors.length > 1 ? html`<button class="danger" @click=${() => this.deleteFloor()}>Delete this floor</button>` : nothing}</div>
      </div>
      <div class="box"><div class="boxhead">Background image</div>
        <label class="filebtn">${bg ? "Replace image" : "Upload image"}<input type="file" accept=".svg,.png,.jpg,.jpeg,.webp"
          @change=${(e: Event) => { const fl = (e.target as HTMLInputElement).files?.[0]; if (fl) this.uploadBackground(fl); }} /></label>
        ${this._busy ? html`<span class="hint">Uploading…</span>` : nothing}
        ${bg ? html`<div class="hint">${bg.image}</div>
          <div class="btns"><button @click=${() => { if (!this._editing) this.startEdit(); this._side = "none"; this.setTool("bg-scale");
              this.flash("Click both ends of something on the image whose real length you know (a wall, a door).", 8000); }}>Scale from a known length</button></div>
          <div class="ext">${(["left", "top", "right", "bottom"] as const).map((l, i) => html`<label>${l}<input type="number" step="0.25"
            .value=${String(bg.extent[i])} @change=${(e: Event) => change(() => { bg.extent[i] = Number((e.target as HTMLInputElement).value); })} /></label>`)}</div>
          <div class="btns"><button class="danger" @click=${() => change(() => {
            if (this.floorIndex() === 0) delete this._plan!.background; else delete (this.floor as any).background; })}>Remove</button></div>` : nothing}
      </div>
      <div class="box"><div class="boxhead">People names</div>
        <div class="hint">Link each person to a room-level presence entity (Bermuda, ESPresense, a phone's or watch's area sensor). When they are the only
          unnamed track in that room, their dot gets their name and keeps it as they move, even if the phone stays behind. The name is dropped
          when two named people cross paths or the phone moves to another room, and comes back when it is unambiguous again.
          <code>sensor.plan_&lt;name&gt;_room</code> follows them.</div>
        ${people.map((p, i) => html`<div class="person"><input placeholder="Name" .value=${p.name}
            @change=${(e: Event) => change(() => { people[i].name = (e.target as HTMLInputElement).value.trim(); })} />
          <input placeholder="sensor.phone_area" list="person-ents" .value=${p.entity}
            @change=${(e: Event) => change(() => { people[i].entity = (e.target as HTMLInputElement).value.trim(); })} />
          <button class="x" @click=${() => change(() => { people.splice(i, 1); this._plan!.people = people; })}>✕</button></div>`)}
        <datalist id="person-ents">${Object.keys(this.hass?.states ?? {}).filter((e) => /^(sensor|device_tracker|person)\./.test(e))
          .map((e) => html`<option value=${e}></option>`)}</datalist>
        <div class="btns"><button @click=${() => change(() => { this._plan!.people = [...people, { name: "", entity: "" }]; })}>Add person</button></div>
      </div>
      <div class="box"><div class="boxhead">Tracking</div>
        <label class="kv"><span>Filter</span><select class="snap"
            @change=${(e: Event) => change(() => { this._plan!.tracking = { ...tr, filter: (e.target as HTMLSelectElement).value }; })}>
          <option value="kalman" ?selected=${(tr.filter ?? "kalman") === "kalman"}>Kalman (smooth, predicts)</option>
          <option value="alpha_beta" ?selected=${tr.filter === "alpha_beta"}>alpha-beta (simple)</option></select></label>
        ${TRACKING_FIELDS.map(([k, label, def, step]) => html`<label class="kv"><span>${label}</span><input type="number" step=${step}
          placeholder=${String(def)} .value=${tr[k] === undefined ? "" : String(tr[k])}
          @change=${(e: Event) => change(() => {
            const v = (e.target as HTMLInputElement).value; const t = { ...tr };
            if (v === "") delete t[k]; else t[k] = Number(v);
            this._plan!.tracking = t; })} /></label>`)}
        <label class="kv" title="A track that appears mid-room in a room whose doors all have contact sensors, are closed, and nobody has been in for a while, is a pet">
          <span>Pet filter (needs door sensors)</span><input type="checkbox" .checked=${!!tr.pet_filter}
          @change=${(e: Event) => change(() => {
            const t = { ...tr };
            if ((e.target as HTMLInputElement).checked) t.pet_filter = true; else delete t.pet_filter;
            this._plan!.tracking = t; })} /></label>
        <div class="hint">Empty = default. Takes effect when saved.</div>
      </div>`;
  }

  static styles = css`
    :host { display: flex; flex-direction: column; height: 100vh; background: var(--primary-background-color, #111); color: var(--primary-text-color, #eee); }
    .top { display: flex; align-items: center; gap: 6px; padding: 4px 8px; height: 52px; box-sizing: border-box;
      background: var(--app-header-background-color, #1c2128); color: var(--app-header-text-color, #fff); border-bottom: 1px solid var(--divider-color, #333); flex-wrap: nowrap; overflow-x: auto; }
    .title { font-size: 20px; margin-right: 10px; white-space: nowrap; }
    .stat { font-size: 13px; opacity: 0.8; white-space: nowrap; }
    .spacer { flex: 1; }
    .tools { display: flex; gap: 2px; }
    button { background: transparent; color: inherit; border: 1px solid rgba(255, 255, 255, 0.25); border-radius: 8px; padding: 5px 10px;
      cursor: pointer; font: inherit; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
    button.tool { border-color: transparent; padding: 5px 6px; }
    button.tool.on, button.row.on { background: rgba(3, 169, 244, 0.35); }
    button.primary { background: var(--primary-color, #03a9f4); border-color: transparent; color: #fff; }
    button.danger { border-color: rgba(239, 83, 80, 0.6); color: #ff8a80; }
    button.link { border: 0; padding: 0 4px; color: var(--primary-color, #03a9f4); font-size: 12px; }
    button.x { border: 0; padding: 0 4px; opacity: 0.7; }
    button:disabled { opacity: 0.4; cursor: default; }
    .snap, input, select { background: var(--input-fill-color, #1d232c); color: inherit; border: 1px solid rgba(255, 255, 255, 0.25); border-radius: 8px;
      padding: 4px; font: inherit; min-width: 0; }
    .snap option { color: #000; background: #fff; }
    .msg { padding: 6px 12px; background: rgba(255, 179, 0, 0.15); font-size: 13px; display: flex; align-items: center; gap: 8px; justify-content: space-between; }
    .multibar { padding: 4px 12px; background: rgba(66, 165, 245, 0.15); font-size: 13px; display: flex; align-items: center; gap: 4px; }
    .body { flex: 1; display: flex; min-height: 0; position: relative; }
    casita-plan-view { flex: 1; min-width: 0; }
    .side { width: 320px; overflow-y: auto; padding: 12px; box-sizing: border-box; border-left: 1px solid var(--divider-color, #333);
      background: var(--card-background-color, #1c2128); font-size: 13px; }
    .sidehead { display: flex; justify-content: space-between; align-items: center; font-size: 16px; font-weight: 600; margin-bottom: 8px; }
    .box { border: 1px solid var(--divider-color, #3a4350); border-radius: 10px; padding: 8px 10px; margin: 0 0 10px; }
    .box.cal { border-color: #ffb300; }
    .boxhead { font-weight: 600; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center; }
    .kv { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 3px 0; }
    .kv input, .kv select { width: 120px; }
    .bad { color: #ef5350; }
    .hint { font-size: 12px; color: var(--secondary-text-color, #9aa5b1); line-height: 1.4; margin: 4px 0; }
    .hint.bad { color: #ef5350; }
    .btns { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
    .chk { display: flex; gap: 6px; align-items: flex-start; margin: 6px 0; }
    .steps { padding-left: 18px; margin: 4px 0; line-height: 1.4; }
    .radar { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 5px 0; border-top: 1px solid rgba(255, 255, 255, 0.06); }
    .tag { font-size: 11px; padding: 2px 6px; border-radius: 8px; background: rgba(102, 187, 106, 0.25); }
    .person { display: grid; grid-template-columns: 1fr 1.4fr auto; gap: 4px; margin: 4px 0; }
    .ext { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; margin-top: 6px; }
    .ext label { display: flex; flex-direction: column; font-size: 11px; color: var(--secondary-text-color, #9aa5b1); }
    .filebtn { display: inline-flex; align-items: center; border: 1px solid rgba(255, 255, 255, 0.25); border-radius: 8px; padding: 5px 10px; cursor: pointer; margin: 4px 0; }
    .filebtn input { display: none; }
    button.row { width: 100%; justify-content: flex-start; border: 0; border-radius: 6px; padding: 6px; display: grid; grid-template-columns: auto 1fr;
      text-align: left; column-gap: 6px; }
    button.row small { grid-column: 2; opacity: 0.6; font-size: 11px; }
    .layers { position: absolute; right: 12px; top: 8px; background: var(--card-background-color, #1c2128); border-radius: 10px; padding: 10px 14px;
      display: flex; flex-direction: column; gap: 6px; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5); font-size: 14px; z-index: 2; max-height: 80%; overflow-y: auto; }
    .layers label { display: flex; gap: 8px; align-items: center; }
    .covtable { font-size: 12px; margin-top: 6px; }
    .covrow { display: flex; justify-content: space-between; padding: 1px 0; }
    .lg { display: flex; gap: 6px; align-items: center; margin-bottom: 4px; }
    .lg span { display: inline-block; width: 10px; height: 10px; border-radius: 2px; }
    .c0 { background: rgba(239, 83, 80, 0.8); } .c1 { background: rgba(102, 187, 106, 0.8); } .c2 { background: rgba(66, 165, 245, 0.8); }
    .welcome { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(540px, 90%); background: var(--card-background-color, #1c2128);
      border-radius: 14px; padding: 18px 22px; box-shadow: 0 8px 28px rgba(0, 0, 0, 0.55); line-height: 1.5; z-index: 1; box-sizing: border-box; }
    .welcome h2 { margin: 0 0 8px; }
    .welcome ol { padding-left: 20px; }
    .welcome li { margin: 6px 0; }
    .welcome ha-icon { --mdc-icon-size: 18px; vertical-align: -3px; }
    code { font-size: 11px; }
    @media (max-width: 700px) {
      .side { position: absolute; bottom: 0; left: 0; right: 0; width: auto; max-height: 50%; border-left: 0; border-top: 1px solid var(--divider-color, #333); z-index: 3; }
    }
  `;
}
if (!customElements.get("casita-plan-panel")) customElements.define("casita-plan-panel", CasitaPlanPanel);

// ---------------------------------------------------------------------------------------------- helpers
function moveItem(it: any, d: Pt): void {
  const mv = (p: Pt): Pt => [round4(p[0] + d[0]), round4(p[1] + d[1])];
  if (it.at) it.at = mv(it.at);
  if (it.a) { it.a = mv(it.a); it.b = mv(it.b); }
  if (it.hinge) it.hinge = mv(it.hinge);
  if (it.swing_to) it.swing_to = mv(it.swing_to);
  if (it.polygon) it.polygon = it.polygon.map(mv);
  if (it.path) it.path = it.path.map(mv);
  if (it.label_at) it.label_at = mv(it.label_at);
}

function bbox(it: any): [number, number, number, number] {
  const ps: Pt[] = it.polygon ?? it.path ?? (it.a ? [it.a, it.b] : it.at ? [it.at] : []);
  const xs = ps.map((p) => p[0]), ys = ps.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
