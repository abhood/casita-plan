import { LitElement, css, html, nothing } from "lit";
import { assetUrl, getPlan, savePlan, subscribePlan, subscribeTracks } from "./api";
import "./inspector";
import "./plan-view";
import type { CasitaPlanView, Tool } from "./plan-view";
import { DEVICE_KINDS } from "./devices";
import type { Collection, Device, Hass, LayerKey, PlanDoc, TrackPayload } from "./types";
import { DEFAULT_LAYERS } from "./types";

const LAYER_LABELS: [LayerKey, string][] = [
  ["background", "Furniture"], ["rooms", "Occupancy"], ["walls", "Walls"], ["openings", "Doors/windows"], ["lights", "Lights"],
  ["sensors", "Sensors"], ["coverage", "Radar coverage"], ["cameras", "Cameras"], ["zones", "Zones"], ["tracks", "People"],
  ["raw", "Raw radar points"], ["labels", "Labels"], ["devices", "Devices (climate, energy, car, appliances)"],
];
const TOOLS: [Tool, string, string][] = [
  ["select", "mdi:cursor-default", "Select / move"],
  ["add-radar", "mdi:radar", "Add LD2450 radar"],
  ["add-presence", "mdi:motion-sensor", "Add presence / PIR sensor"],
  ["add-light", "mdi:lightbulb-outline", "Add light"],
  ["add-camera", "mdi:cctv", "Add camera"],
  ["add-zone", "mdi:vector-polygon", "Draw zone (click corners, double-click to finish)"],
  ["add-ignore", "mdi:cancel", "Draw ignore zone (fans, curtains, vents)"],
  ["add-wall", "mdi:wall", "Draw wall (click two ends)"],
  ["add-room", "mdi:floor-plan", "Draw room"],
  ["add-label", "mdi:format-text", "Add label"],
  ["add-device", "mdi:widgets-outline", "Add device widget (thermostat, vacuum, energy, car, appliance)"],
];
const LS_LAYERS = "casita-plan-layers";

/** Sidebar panel: full-screen live plan + editor. */
export class CasitaPlanPanel extends LitElement {
  static properties = {
    hass: { attribute: false }, narrow: { type: Boolean }, panel: { attribute: false },
    _plan: { state: true }, _tracks: { state: true }, _editing: { state: true }, _tool: { state: true }, _sel: { state: true },
    _dirty: { state: true }, _msg: { state: true }, _layers: { state: true }, _bg: { state: true }, _showLayers: { state: true },
    _snap: { state: true }, _devKind: { state: true },
  };
  hass!: Hass;
  narrow = false;
  private _plan?: PlanDoc;
  private _serverRev = 0;
  private _tracks: TrackPayload = { ts: 0, tracks: [], raw: [] };
  private _editing = false;
  private _tool: Tool = "select";
  private _sel?: string;
  private _dirty = false;
  private _msg = "";
  private _layers: Record<LayerKey, boolean> = { ...DEFAULT_LAYERS, ...JSON.parse(localStorage.getItem(LS_LAYERS) ?? "{}") };
  private _bg?: string;
  private _showLayers = false;
  private _snap = 1 / 12;
  private _devKind: Device["kind"] = "thermostat";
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
  }
  protected updated(): void {
    if (this.hass && !this._connected && this.isConnected && Date.now() >= this._retryAt) this.connect();
  }

  private async connect(): Promise<void> {
    this._connected = true;
    try {
      const r = await getPlan(this.hass);
      this._plan = r.plan;
      this._serverRev = r.plan.revision;
      this._canEdit = r.can_edit;
      if (r.plan.background?.image) this._bg = await assetUrl(this.hass, r.plan.background.image).catch(() => undefined);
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
    } catch (e: any) {
      this._msg = `Could not load the plan: ${e?.message ?? e}`;
      this._connected = false;
      this.unsubs.forEach((u) => u()); this.unsubs = [];
      this._retryAt = Date.now() + this._retryMs; this._retryMs = Math.min(60000, this._retryMs * 2);
      setTimeout(() => this.requestUpdate(), this._retryAt - Date.now() + 50);
    }
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this._editing) return;
    const tag = (e.composedPath()[0] as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? this.doRedo() : this.doUndo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); this.doRedo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); this.save(); }
    else if (e.key === "Escape") { this._tool = "select"; const v = this.view(); if (v) { v.pending = []; v.requestUpdate(); } }
    else if ((e.key === "Delete" || e.key === "Backspace") && this._sel) { e.preventDefault(); this.deleteItem(this._sel); }
  };

  private view(): CasitaPlanView | null { return this.renderRoot.querySelector("casita-plan-view"); }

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
    this._tool = "select";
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
      this._msg = `Saved (revision ${r.revision}).`;
      setTimeout(() => { if (this._msg.startsWith("Saved")) this._msg = ""; }, 3000);
    } catch (e: any) {
      this._msg = e?.code === "revision_conflict"
        ? "Save refused: someone else (or a script) changed the plan. Press Done to reload, then redo your edit."
        : `Save failed: ${e?.message ?? e}`;
    } finally {
      this._saving = false;
    }
  }

  private deleteItem(id: string): void {
    const f = this._plan!.floors[0];
    for (const c of Object.keys(f) as Collection[]) {
      const arr = (f as any)[c];
      if (Array.isArray(arr)) {
        const i = arr.findIndex((x: any) => x?.id === id);
        if (i >= 0) { arr.splice(i, 1); break; }
      }
    }
    this._sel = undefined;
    this.commit();
  }

  private selectedItem(): { coll?: Collection; item?: any } {
    if (!this._sel || !this._plan) return {};
    const f = this._plan.floors[0];
    for (const c of ["sensors", "lights", "devices", "openings", "walls", "zones", "rooms", "labels", "objects"] as Collection[]) {
      const it = (f[c] as any[] | undefined)?.find((x) => x.id === this._sel);
      if (it) return { coll: c, item: it };
    }
    return {};
  }

  private setLayer(k: LayerKey, v: boolean): void {
    this._layers = { ...this._layers, [k]: v };
    localStorage.setItem(LS_LAYERS, JSON.stringify(this._layers));
  }

  // ------------------------------------------------------------------------------------------------ render
  protected render() {
    const sel = this.selectedItem();
    const people = this._tracks.tracks.filter((t) => t.confirmed).length;
    return html`
      <div class="top">
        <ha-menu-button .hass=${this.hass} .narrow=${this.narrow}></ha-menu-button>
        <div class="title">Casita Plan</div>
        <div class="stat" title="People tracked by radar">${people} ${people === 1 ? "person" : "people"}</div>
        <div class="spacer"></div>
        ${this._editing ? html`
          <div class="tools">${TOOLS.map(([t, icon, label]) => html`<button class="tool ${this._tool === t ? "on" : ""}" title=${label}
            @click=${() => { this._tool = t; const v = this.view(); if (v) v.pending = []; }}><ha-icon icon=${icon}></ha-icon></button>`)}</div>
          ${this._tool === "add-device" ? html`<select class="snap" title="Device to add"
              @change=${(e: Event) => (this._devKind = (e.target as HTMLSelectElement).value as Device["kind"])}>
            ${DEVICE_KINDS.map(([k, l]) => html`<option value=${k} ?selected=${this._devKind === k}>${l}</option>`)}</select>` : nothing}
          <select class="snap" title="Snap" @change=${(e: Event) => (this._snap = Number((e.target as HTMLSelectElement).value))}>
            ${[[1 / 12, '1"'], [0.25, '3"'], [0.5, '6"'], [1, "1'"], [0, "off"]].map(([v, l]) =>
              html`<option value=${v} ?selected=${this._snap === v}>snap ${l}</option>`)}
          </select>
          <button class="tool" title="Undo (Ctrl+Z)" ?disabled=${this.undo.length < 2} @click=${this.doUndo}><ha-icon icon="mdi:undo"></ha-icon></button>
          <button class="tool" title="Redo (Ctrl+Y)" ?disabled=${!this.redo.length} @click=${this.doRedo}><ha-icon icon="mdi:redo"></ha-icon></button>
          <button class="primary" ?disabled=${!this._dirty} @click=${this.save}>Save</button>
          <button @click=${this.cancelEdit}>Done</button>` : html`
          ${this._canEdit ? html`<button @click=${this.startEdit}><ha-icon icon="mdi:pencil"></ha-icon> Edit</button>` : nothing}`}
        <button class="tool" title="Layers" @click=${() => (this._showLayers = !this._showLayers)}><ha-icon icon="mdi:layers-outline"></ha-icon></button>
        <button class="tool" title="Fit" @click=${() => this.view()?.fit()}><ha-icon icon="mdi:fit-to-screen-outline"></ha-icon></button>
      </div>
      ${this._msg ? html`<div class="msg">${this._msg}</div>` : nothing}
      <div class="body">
        <casita-plan-view .hass=${this.hass} .plan=${this._plan} .tracks=${this._tracks} .layers=${this._layers} .bgUrl=${this._bg}
          .editing=${this._editing} .tool=${this._tool} .selected=${this._sel} .snapStep=${this._snap} .deviceKind=${this._devKind}
          @select=${(e: CustomEvent) => (this._sel = e.detail.id)}
          @plan-change=${() => { this._dirty = true; this.requestUpdate(); }}
          @plan-commit=${() => this.commit()}
          @tool-done=${() => (this._tool = "select")}></casita-plan-view>
        ${this._showLayers ? html`<div class="layers">${LAYER_LABELS.map(([k, l]) => html`<label><input type="checkbox" .checked=${this._layers[k]}
            @change=${(e: Event) => this.setLayer(k, (e.target as HTMLInputElement).checked)} />${l}</label>`)}</div>` : nothing}
        ${this._editing && this._plan ? html`<aside class="side">
          <casita-plan-inspector .hass=${this.hass} .floor=${this._plan.floors[0]} .coll=${sel.coll} .item=${sel.item}
            @item-change=${() => this.commit()} @item-delete=${(e: CustomEvent) => this.deleteItem(e.detail.id)}></casita-plan-inspector>
        </aside>` : nothing}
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
    button.tool.on { background: rgba(3, 169, 244, 0.35); }
    button.primary { background: var(--primary-color, #03a9f4); border-color: transparent; }
    button:disabled { opacity: 0.4; cursor: default; }
    .snap { background: transparent; color: inherit; border: 1px solid rgba(255, 255, 255, 0.25); border-radius: 8px; padding: 4px; }
    .snap option { color: #000; }
    .msg { padding: 6px 12px; background: rgba(255, 179, 0, 0.15); font-size: 13px; }
    .body { flex: 1; display: flex; min-height: 0; position: relative; }
    casita-plan-view { flex: 1; min-width: 0; }
    .side { width: 300px; overflow-y: auto; padding: 12px; box-sizing: border-box; border-left: 1px solid var(--divider-color, #333);
      background: var(--card-background-color, #1c2128); }
    .layers { position: absolute; right: 12px; top: 8px; background: var(--card-background-color, #1c2128); border-radius: 10px; padding: 10px 14px;
      display: flex; flex-direction: column; gap: 6px; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.5); font-size: 14px; z-index: 2; }
    .layers label { display: flex; gap: 8px; align-items: center; }
    @media (max-width: 700px) { .side { position: absolute; bottom: 0; left: 0; right: 0; width: auto; max-height: 45%; border-left: 0; border-top: 1px solid var(--divider-color, #333); } }
  `;
}
if (!customElements.get("casita-plan-panel")) customElements.define("casita-plan-panel", CasitaPlanPanel);
