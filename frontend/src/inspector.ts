import { LitElement, css, html, nothing, svg, type TemplateResult } from "lit";
import { ALARM_TYPES, APPLIANCE_TYPES, READING_TYPES } from "./devices";
import { CATEGORIES, FINISHES, GLASSES, MODELS, drawPath, finishFor, glassFor, modelFor, paramsFor, type FixtureModel } from "./fixtures";
import { OBJECT_TYPES, objectSize } from "./objects";
import type { Collection, Floor, Hass, Pt } from "./types";

/** Fields holding lengths or positions in feet: shown and typed in metres when the plan displays metric. */
const LENGTH_KEYS = new Set(["at", "a", "b", "label_at", "range", "height", "thickness", "w", "d", "hinge", "swing_to"]);
const M = 0.3048;

type Field =
  | { key: string; label: string; type: "text" | "number" | "entity"; step?: number; domains?: string[]; ro?: boolean }
  | { key: string; label: string; type: "bool" }
  | { key: string; label: string; type: "select"; options: string[] }
  | { key: string; label: string; type: "rooms" }
  | { key: string; label: string; type: "point" }
  | { key: string; label: string; type: "entities"; domains?: string[] };

const ZONE_TYPE_HINT: Record<string, string> = {
  seating: "A person who goes still here stays counted for 10 min (45 min while the hold entity is on).",
  bed: "A person who goes still here stays counted for 30 min (10 h while the hold entity is on: a sleep-mode helper or bed sensor).",
  workstation: "A person who goes still here stays counted for 10 min (1 h while the hold entity is on, e.g. the PC).",
  bath: "A person who goes still here stays counted for 10 min (40 min while the hold entity is on).",
};

const FIELDS: Record<string, Field[]> = {
  ld2450: [
    { key: "name", label: "Name", type: "text" },
    { key: "device", label: "ESPHome device (node name)", type: "text" },
    { key: "status", label: "Status", type: "select", options: ["proposed", "active", "disabled"] },
    { key: "at", label: "Mount (ft)", type: "point" },
    { key: "heading", label: "Heading ° (0 = up/north, cw)", type: "number", step: 1 },
    { key: "fov", label: "Field of view °", type: "number", step: 1 },
    { key: "range", label: "Range ft", type: "number", step: 0.5 },
    { key: "height", label: "Mount height ft", type: "number", step: 0.25 },
    { key: "mirror", label: "Mirror left/right (mounted upside down)", type: "bool" },
    { key: "coverage", label: "Coverage rooms (detections outside are dropped)", type: "rooms" },
  ],
  presence: [
    { key: "name", label: "Name", type: "text" },
    { key: "kind", label: "Kind", type: "select", options: ["occupancy", "motion", "presence", "ld2410", "mmwave", "contact", "other"] },
    { key: "entity", label: "Entity", type: "entity", domains: ["binary_sensor"] },
    { key: "at", label: "Position (ft)", type: "point" },
    { key: "rooms", label: "Marks these rooms occupied", type: "rooms" },
    { key: "hidden", label: "Hidden", type: "bool" },
  ],
  camera: [
    { key: "name", label: "Name", type: "text" },
    { key: "entity", label: "Camera entity", type: "entity", domains: ["camera"] },
    { key: "model", label: "Hardware model (text)", type: "text" },
    { key: "at", label: "Position (ft)", type: "point" },
    { key: "heading", label: "Heading °", type: "number", step: 1 },
    { key: "fov", label: "Field of view °", type: "number", step: 1 },
  ],
  lights: [
    { key: "name", label: "Name", type: "text" },
    { key: "entity", label: "Light entity", type: "entity", domains: ["light", "switch"] },
    { key: "fan", label: "Fan entity (tap the blades for speed)", type: "entity", domains: ["fan"] },
    { key: "at", label: "Position (ft)", type: "point" },
    { key: "size", label: "Size ft (diameter / width)", type: "number", step: 0.05 },
    { key: "rotate", label: "Rotation ° (wall fixtures: 0 = wall to the north)", type: "number", step: 5 },
  ],
  openings: [
    { key: "kind", label: "Kind", type: "select", options: ["door", "double_door", "french_door", "pocket_door", "bifold", "bypass", "barn_door", "dutch_door", "gate", "window", "casement", "bay_window", "slider", "garage_door", "opening"] },
    { key: "entity", label: "Contact / cover entity", type: "entity", domains: ["binary_sensor", "cover"] },
    { key: "lock", label: "Lock entity", type: "entity", domains: ["lock"] },
    { key: "a", label: "End A", type: "point" },
    { key: "b", label: "End B", type: "point" },
    { key: "cut", label: "Cuts the wall", type: "bool" },
  ],
  walls: [
    { key: "a", label: "End A", type: "point" },
    { key: "b", label: "End B", type: "point" },
    { key: "thickness", label: "Thickness ft", type: "number", step: 0.01 },
    { key: "exterior", label: "Exterior", type: "bool" },
  ],
  rooms: [
    { key: "name", label: "Name", type: "text" },
    { key: "area", label: "HA area id", type: "text" },
    { key: "label_at", label: "Label position", type: "point" },
  ],
  zones: [
    { key: "name", label: "Name", type: "text" },
    { key: "kind", label: "Kind", type: "select", options: ["zone", "ignore"] },
    { key: "type", label: "Type: keeps a person who sits or lies still (the radar loses them)", type: "select",
      options: ["", "seating", "bed", "workstation", "bath"] },
    { key: "min_dwell_s", label: "Occupied only after staying (s): skips people walking through", type: "number", step: 1 },
    { key: "hold_s", label: "Keep a still person this long (s; empty = the type's default)", type: "number", step: 1 },
    { key: "hold_when", label: "... longer while this is on (TV, PC, sleep mode, bed sensor)", type: "entity",
      domains: ["media_player", "switch", "binary_sensor", "input_boolean", "light", "fan", "sensor", "device_tracker"] },
    { key: "hold_max_s", label: "... for this long (s; empty = the type's default)", type: "number", step: 1 },
  ],
  ignore_zone: [
    { key: "name", label: "Name", type: "text" },
    { key: "kind", label: "Kind", type: "select", options: ["zone", "ignore"] },
    { key: "active_when", label: "Only ignore while this is on (fan, heater, curtain motor; empty = always)", type: "entity",
      domains: ["fan", "switch", "climate", "cover", "binary_sensor", "input_boolean", "media_player", "light"] },
    { key: "active_state", label: "... in this state (empty = any 'on'-like state)", type: "text" },
  ],
  labels: [
    { key: "text", label: "Text", type: "text" },
    { key: "at", label: "Position", type: "point" },
    { key: "size", label: "Size", type: "number", step: 0.1 },
  ],
  thermostat: [
    { key: "name", label: "Name", type: "text" },
    { key: "entity", label: "Climate entity", type: "entity", domains: ["climate"] },
    { key: "variant", label: "Style (minisplit = wall unit, wall to the north)", type: "select", options: ["simple", "full", "minisplit", "hot_tub"] },
    { key: "at", label: "Position (ft)", type: "point" },
    { key: "size", label: "Scale", type: "number", step: 0.1 },
    { key: "rotate", label: "Rotation °", type: "number", step: 90 },
  ],
  vacuum: [
    { key: "name", label: "Name", type: "text" },
    { key: "entity", label: "Vacuum entity", type: "entity", domains: ["vacuum"] },
    { key: "battery", label: "Battery sensor (optional)", type: "entity", domains: ["sensor"] },
    { key: "error", label: "Problem / error entity (optional)", type: "entity", domains: ["binary_sensor", "sensor"] },
    { key: "at", label: "Widget position (ft)", type: "point" },
    { key: "dock", label: "Dock position for radar tracking (ft): tracks leaving it while cleaning are not people", type: "point" },
    { key: "size", label: "Scale", type: "number", step: 0.1 },
  ],
  energy: [
    { key: "name", label: "Title", type: "text" },
    { key: "power", label: "Power now (W)", type: "entity", domains: ["sensor"] },
    { key: "energy", label: "Energy today (kWh / Wh)", type: "entity", domains: ["sensor"] },
    { key: "cost", label: "Cost today (optional)", type: "entity", domains: ["sensor"] },
    { key: "period", label: "Rate period (optional: on_peak / off_peak ...)", type: "entity", domains: ["sensor"] },
    { key: "circuits", label: "Circuits (the card lists the busiest)", type: "entities", domains: ["sensor"] },
    { key: "max_power", label: "Full-scale power W (bar)", type: "number", step: 500 },
    { key: "at", label: "Position (ft)", type: "point" },
    { key: "size", label: "Scale", type: "number", step: 0.1 },
    { key: "rotate", label: "Rotation °", type: "number", step: 90 },
  ],
  car: [
    { key: "name", label: "Name", type: "text" },
    { key: "lock", label: "Lock entity", type: "entity", domains: ["lock"] },
    { key: "level", label: "Fuel / battery level (%)", type: "entity", domains: ["sensor"] },
    { key: "range", label: "Range (optional)", type: "entity", domains: ["sensor"] },
    { key: "charging", label: "Charging (optional)", type: "entity", domains: ["binary_sensor"] },
    { key: "tracker", label: "Location tracker (shows Away)", type: "entity", domains: ["device_tracker", "person"] },
    { key: "footprint", label: "Car length / width ft", type: "point" },
    { key: "at", label: "Car centre (ft)", type: "point" },
    { key: "rotate", label: "Rotation ° (0 = nose north)", type: "number", step: 90 },
    { key: "size", label: "Badge scale", type: "number", step: 0.1 },
  ],
  hot_tub: [
    { key: "name", label: "Name", type: "text" },
    { key: "variant", label: "Style", type: "select", options: ["hot_tub", "simple", "full", "minisplit"] },
    { key: "entity", label: "Climate entity (water temperature / target)", type: "entity", domains: ["climate"] },
    { key: "heating", label: "Heating (binary_sensor, optional)", type: "entity", domains: ["binary_sensor"] },
    { key: "status", label: "Status text sensor (optional)", type: "entity", domains: ["sensor"] },
    { key: "soak", label: "Next soak date/time (input_datetime)", type: "entity", domains: ["input_datetime"] },
    { key: "cancel", label: "Cancel-soak script", type: "entity", domains: ["script", "automation"] },
    { key: "jets", label: "Jets (optional)", type: "entity", domains: ["fan", "switch"] },
    { key: "lights", label: "Lights (optional)", type: "entity", domains: ["switch", "light"] },
    { key: "at", label: "Position (ft)", type: "point" },
    { key: "size", label: "Scale", type: "number", step: 0.1 },
  ],
  appliance: [
    { key: "name", label: "Name", type: "text" },
    { key: "type", label: "Appliance", type: "select", options: APPLIANCE_TYPES },
    { key: "running", label: "Running (binary_sensor, or a state sensor)", type: "entity", domains: ["binary_sensor", "sensor", "switch"] },
    { key: "min_power", label: "Running when power ≥ W (only if 'Running' is a power sensor)", type: "number", step: 50 },
    { key: "progress", label: "Progress % (optional)", type: "entity", domains: ["sensor"] },
    { key: "remaining", label: "Time left or finish time (optional)", type: "entity", domains: ["sensor"] },
    { key: "error", label: "Error (red alert, optional)", type: "entity", domains: ["binary_sensor", "sensor"] },
    { key: "warning", label: "Warning / alarm code (amber alert, optional)", type: "entity", domains: ["binary_sensor", "sensor"] },
    { key: "navigate", label: "Tap opens dashboard path (optional, e.g. /casita-home/shed)", type: "text" },
    { key: "label", label: "Printer: label on the lid", type: "text" },
    { key: "footprint", label: "Printer: width × depth (ft)", type: "point" },
    { key: "at", label: "Position (ft)", type: "point" },
    { key: "rotate", label: "Rotation (°, front faces south at 0)", type: "number", step: 90 },
    { key: "size", label: "Scale", type: "number", step: 0.1 },
  ],
  media: [
    { key: "name", label: "Name", type: "text" },
    { key: "entity", label: "Media player", type: "entity", domains: ["media_player"] },
    { key: "media_type", label: "Icon", type: "select", options: ["auto", "tv", "speaker"] },
    { key: "hide_off", label: "Hide while off", type: "bool" },
    { key: "at", label: "Position (ft)", type: "point" },
    { key: "rotate", label: "Rotation °", type: "number", step: 90 },
    { key: "size", label: "Scale", type: "number", step: 0.1 },
  ],
  reading: [
    { key: "name", label: "Caption (optional)", type: "text" },
    { key: "entity", label: "Sensor", type: "entity", domains: ["sensor", "number", "input_number"] },
    { key: "sensor_type", label: "Measures (auto = from the sensor's device class)", type: "select", options: READING_TYPES },
    { key: "warn_above", label: "Amber at or above (optional)", type: "number", step: 1 },
    { key: "alarm_above", label: "Red at or above (optional)", type: "number", step: 1 },
    { key: "warn_below", label: "Amber at or below (optional)", type: "number", step: 1 },
    { key: "alarm_below", label: "Red at or below (optional)", type: "number", step: 1 },
    { key: "at", label: "Position (ft)", type: "point" },
    { key: "size", label: "Scale", type: "number", step: 0.1 },
  ],
  alarm: [
    { key: "name", label: "Name", type: "text" },
    { key: "alarm_type", label: "Alarm", type: "select", options: ALARM_TYPES },
    { key: "entity", label: "Alarm sensor (on = alarm)", type: "entity", domains: ["binary_sensor", "sensor", "siren", "alarm_control_panel"] },
    { key: "battery", label: "Battery sensor (badge under 20%, optional)", type: "entity", domains: ["sensor"] },
    { key: "hide_ok", label: "Hide while all clear", type: "bool" },
    { key: "at", label: "Position (ft)", type: "point" },
    { key: "size", label: "Scale", type: "number", step: 0.1 },
  ],
  cover: [
    { key: "name", label: "Name", type: "text" },
    { key: "entity", label: "Cover entity", type: "entity", domains: ["cover"] },
    { key: "cover_type", label: "Style", type: "select", options: ["blind", "curtain"] },
    { key: "length", label: "Width ft", type: "number", step: 0.25 },
    { key: "at", label: "Centre (ft)", type: "point" },
    { key: "rotate", label: "Rotation ° (along the window)", type: "number", step: 15 },
  ],
  objects: [
    { key: "type", label: "Type", type: "select", options: Object.keys(OBJECT_TYPES) },
    { key: "at", label: "Centre (ft)", type: "point" },
    { key: "w", label: "Width ft", type: "number", step: 0.25 },
    { key: "d", label: "Depth ft", type: "number", step: 0.25 },
    { key: "rotate", label: "Rotation °", type: "number", step: 15 },
    { key: "color", label: "Colour (CSS, optional)", type: "text" },
  ],
  text_object: [
    { key: "text", label: "Text", type: "text" },
    { key: "at", label: "Position (ft)", type: "point" },
    { key: "size", label: "Size", type: "number", step: 0.1 },
    { key: "rotate", label: "Rotation °", type: "number", step: 15 },
  ],
};

/** <casita-plan-inspector>: property sheet for the selected plan item. Emits "item-change" (commit) and "item-delete". */
export class CasitaPlanInspector extends LitElement {
  static properties = { hass: { attribute: false }, floor: { attribute: false }, coll: {}, item: { attribute: false }, units: {} };
  hass!: Hass;
  floor!: Floor;
  coll?: Collection;
  item?: any;
  units: "ft" | "m" = "ft";

  private get metric(): boolean { return this.units === "m"; }
  private label(f: Field): string { return this.metric && LENGTH_KEYS.has(f.key) ? f.label.replace(/\bft\b/g, "m") : f.label; }
  /** stored feet -> shown value */
  private show(key: string, v: number): number { return this.metric && LENGTH_KEYS.has(key) ? Math.round((v * M) * 1000) / 1000 : v; }
  /** typed value -> stored feet */
  private store(key: string, v: number): number { return this.metric && LENGTH_KEYS.has(key) ? Math.round((v / M) * 10000) / 10000 : v; }

  private _cat?: string;

  private fieldsFor(): Field[] {
    if (!this.coll || !this.item) return [];
    if (this.coll === "devices") return FIELDS[this.item.kind === "thermostat" && this.item.variant === "hot_tub" ? "hot_tub" : this.item.kind] ?? [];
    if (this.coll === "sensors") {
      const k = this.item.kind;
      return k === "ld2450" ? FIELDS.ld2450 : k === "camera" ? FIELDS.camera : FIELDS.presence;
    }
    if (this.coll === "zones" && this.item.kind === "ignore") return FIELDS.ignore_zone;
    if (this.coll === "objects" && this.item.type === "text") return FIELDS.text_object;
    return FIELDS[this.coll] ?? [];
  }

  private set(key: string, value: unknown): void {
    if (value === "" || value === undefined || (Array.isArray(value) && value.length === 0 && key !== "coverage" && key !== "rooms")) delete this.item[key];
    else this.item[key] = value;
    this.dispatchEvent(new CustomEvent("item-change", { detail: { id: this.item.id }, bubbles: true, composed: true }));
    this.requestUpdate();
  }

  private roomLabel(r: { id: string; name?: string }): string {
    const n = r.name ?? r.id;
    return this.floor.rooms.filter((x) => (x.name ?? x.id) === n).length > 1 ? `${n} (${r.id})` : n;
  }

  private entityOptions(domains?: string[]): string[] {
    return Object.keys(this.hass?.states ?? {}).filter((e) => !domains || domains.includes(e.split(".")[0])).sort();
  }

  private renderField(f: Field): TemplateResult {
    const v = this.item[f.key];
    switch (f.type) {
      case "bool":
        return html`<label class="row chk"><input type="checkbox" .checked=${!!v}
          @change=${(e: Event) => this.set(f.key, (e.target as HTMLInputElement).checked)} />${f.label}</label>`;
      case "select":
        return html`<label class="row">${f.label}<select @change=${(e: Event) => this.set(f.key, (e.target as HTMLSelectElement).value)}>
          ${f.options.map((o) => html`<option ?selected=${v === o} value=${o}>${o}</option>`)}</select></label>`;
      case "number": {
        const ph = this.coll === "objects" && (f.key === "w" || f.key === "d") ? String(this.show(f.key, objectSize(this.item)[f.key === "w" ? 0 : 1])) : "";
        return html`<label class="row">${this.label(f)}<input type="number" step=${f.step ?? 0.1} placeholder=${ph}
          .value=${v === undefined || v === null ? "" : String(this.show(f.key, Number(v)))}
          @change=${(e: Event) => { const t = (e.target as HTMLInputElement).value; this.set(f.key, t === "" ? undefined : this.store(f.key, Number(t))); }} /></label>`;
      }
      case "point":
        return html`<label class="row">${this.label(f)}<span class="pt">
          ${[0, 1].map((i) => html`<input type="number" step=${this.metric && LENGTH_KEYS.has(f.key) ? "0.01" : "0.0833"}
            .value=${v ? String(this.show(f.key, v[i])) : ""}
            @change=${(e: Event) => { const n = this.store(f.key, Number((e.target as HTMLInputElement).value)); const p = [...(v ?? [0, 0])]; p[i] = n; this.set(f.key, p); }} />`)}
          </span></label>`;
      case "rooms": {
        const sel: string[] = v ?? [];
        return html`<div class="row">${f.label}<div class="rooms">${this.floor.rooms.map((r) => html`
          <label class="chip ${sel.includes(r.id) ? "on" : ""}"><input type="checkbox" .checked=${sel.includes(r.id)}
            @change=${(e: Event) => this.set(f.key, (e.target as HTMLInputElement).checked ? [...sel, r.id] : sel.filter((x) => x !== r.id))} />${this.roomLabel(r)}</label>`)}
          </div></div>`;
      }
      case "entities": {
        const list: string[] = v ?? [];
        return html`<label class="row">${f.label}<textarea rows=${Math.min(10, Math.max(3, list.length + 1))} placeholder="one entity_id per line"
            .value=${list.join("\n")}
            @change=${(e: Event) => this.set(f.key, (e.target as HTMLTextAreaElement).value.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean))}></textarea>
          ${list.filter((x) => !this.hass?.states[x]).length ? html`<span class="hint bad">not found: ${list.filter((x) => !this.hass?.states[x]).join(", ")}</span>` : nothing}
        </label>`;
      }
      case "entity": {
        const listId = `ents-${f.key}`;
        const st = v ? this.hass?.states[v] : undefined;
        return html`<label class="row">${f.label}<input list=${listId} .value=${v ?? ""} placeholder="entity_id"
            @change=${(e: Event) => this.set(f.key, (e.target as HTMLInputElement).value.trim())} />
          <datalist id=${listId}>${this.entityOptions((f as any).domains).map((e) => html`<option value=${e}>${this.hass.states[e]?.attributes.friendly_name ?? ""}</option>`)}</datalist>
          ${v ? html`<span class="hint ${st ? "" : "bad"}">${st ? `${st.attributes.friendly_name ?? ""} — ${st.state}` : "entity not found"}</span>` : nothing}
        </label>`;
      }
      default:
        return html`<label class="row">${f.label}<input .value=${v ?? ""} ?disabled=${(f as any).ro}
          @change=${(e: Event) => this.set(f.key, (e.target as HTMLInputElement).value)} /></label>`;
    }
  }

  // ------------------------------------------------------------------------------------------------ fixture library
  private thumb(m: FixtureModel, on: boolean): TemplateResult {
    const item = this.item ?? {};
    const same = modelFor(item).id === m.id;
    const o = { size: m.size, on, color: "#ffd58a", level: 1, finish: same ? finishFor(m, item) : FINISHES[m.finish],
      glass: same ? glassFor(m, item) : (GLASSES[m.glass ?? "opal"] ?? GLASSES.opal), p: same ? paramsFor(m, item) : paramsFor(m, {}) };
    const h = m.kind === "path" ? 1.0 : m.box ? m.box(o) : m.size * 0.6;
    const body = m.kind === "path" ? drawPath(o, [[-0.9, -0.15], [0, 0.3], [0.9, -0.15]], m) : m.draw(o);
    const blades = m.blades ? m.blades(o) : nothing;
    return html`<svg viewBox=${`${-h} ${-h} ${2 * h} ${2 * h}`} class="thumb">${svg`${blades}${body}`}</svg>`;
  }

  private setModel(m: FixtureModel): void {
    const it = this.item;
    if (this.coll === "sensors") { it.look = m.id; }
    else {
      const prev = modelFor(it);
      it.model = m.id;
      if (prev.id !== m.id) {
        it.size = m.size;
        if (it.style === undefined || !it.path) it.style = m.kind === "fan" ? "fan" : it.style ?? "bulb";
        for (const d of m.params ?? []) if (it[d.key] === undefined) it[d.key] = d.default;
      }
    }
    this.set("finish", this.item.finish);      // emit change
  }

  private renderLook(): TemplateResult {
    const it = this.item;
    const isCam = this.coll === "sensors";
    const cur = modelFor(it);
    const pathItem = !!it.path;
    const pool = Object.values(MODELS).filter((m) => (isCam ? m.kind === "camera" : m.kind !== "camera" && (m.kind === "path") === pathItem));
    const cats = CATEGORIES.filter((c) => pool.some((m) => m.category === c));
    const cat = this._cat && cats.includes(this._cat) ? this._cat : cur.category;
    const finishes = cur.finishes ?? Object.keys(FINISHES);
    const p = paramsFor(cur, it);
    const finishId = it.finish ?? (Object.entries(FINISHES).find(([, f]) => f === finishFor(cur, it))?.[0] ?? cur.finish);
    return html`<div class="look">
      <div class="lookhead">Look: <b>${cur.name}</b></div>
      ${cats.length > 1 ? html`<div class="cats">${cats.map((c) => html`<button class="cat ${c === cat ? "on" : ""}"
        @click=${() => { this._cat = c; this.requestUpdate(); }}>${c}</button>`)}</div>` : nothing}
      <div class="grid">${pool.filter((m) => m.category === cat).map((m) => html`<button class="tile ${m.id === cur.id ? "on" : ""}"
          title=${m.name} @click=${() => this.setModel(m)}>${this.thumb(m, !isCam)}<span>${m.name}</span></button>`)}</div>
      <div class="row">Finish<div class="swatches">${finishes.map((k) => html`<button class="sw ${finishId === k ? "on" : ""}" title=${FINISHES[k].name}
          style=${`background:${FINISHES[k].base};border-color:${FINISHES[k].edge}`} @click=${() => this.set("finish", k)}></button>`)}
        <span class="hint">${FINISHES[finishId]?.name ?? ""}</span></div></div>
      ${cur.usesGlass ? html`<label class="row">Glass<select @change=${(e: Event) => this.set("glass", (e.target as HTMLSelectElement).value)}>
          ${Object.entries(GLASSES).map(([k, g]) => html`<option value=${k} ?selected=${(it.glass ?? cur.glass ?? "opal") === k}>${g.name}</option>`)}</select></label>` : nothing}
      ${(cur.params ?? []).map((d) => d.type === "select"
        ? html`<label class="row">${d.label}<select @change=${(e: Event) => this.set(d.key, (e.target as HTMLSelectElement).value)}>
            ${d.options!.map(([v, l]) => html`<option value=${v} ?selected=${String(p[d.key]) === v}>${l}</option>`)}</select></label>`
        : html`<label class="row">${d.label}<input type="number" min=${d.min ?? nothing} max=${d.max ?? nothing} step=${d.step ?? 1}
            .value=${String(p[d.key] ?? "")} @change=${(e: Event) => { const t = (e.target as HTMLInputElement).value; this.set(d.key, t === "" ? undefined : Number(t)); }} /></label>`)}
    </div>`;
  }

  protected render() {
    if (!this.item) return html`<div class="empty">Select something on the plan, or use a tool from the toolbar to add a sensor, zone, light or wall.
      <ul><li>Drag to move. Drag the orange handle to aim a sensor.</li><li>Rooms/zones: drag corners; double-click an edge to add a corner;
      Alt-click a corner to delete it.</li><li>Alt while dragging = no snapping. Shift while aiming = free angle.</li>
      <li>Select a radar to see its live targets drawn with the pose you are editing.</li></ul></div>`;
    const managed: string | undefined = this.item.managed_by;
    const isRadar = this.coll === "sensors" && this.item.kind === "ld2450";
    return html`
      <div class="head"><b>${this.item.name ?? this.item.id}</b><span class="coll">${this.coll}${this.item.kind ? ` · ${this.item.kind}` : ""}${this.item.type ? ` · ${this.item.type}` : ""}</span></div>
      <div class="id">id: ${this.item.id}</div>
      ${managed ? html`<div class="managed">Managed by <code>${managed}</code>: re-running that script overwrites changes.
        <button @click=${() => this.set("managed_by", undefined)}>Detach</button></div>` : nothing}
      ${this.item.position === "guess" ? html`<div class="managed">Position is a guess. Drag it to where the sensor really is.
        <button @click=${() => this.set("position", undefined)}>Mark as placed</button></div>` : nothing}
      ${this.coll === "lights" || (this.coll === "sensors" && this.item.kind === "camera") ? this.renderLook() : nothing}
      ${this.fieldsFor().map((f) => this.renderField(f))}
      ${this.coll === "lights" && this.item.fan ? html`<div class="actions">
        <button @click=${this.addFanIgnore} title="Radars see spinning blades as people: ignore the spot under this fan while it runs">
          Ignore radar under this fan</button></div>` : nothing}
      ${this.coll === "zones" && this.item.type ? html`<div class="hint">${ZONE_TYPE_HINT[this.item.type] ?? ""}</div>` : nothing}
      ${this.coll === "openings" && this.item.hinge && this.item.swing_to ? html`<div class="actions">
        <button @click=${this.flipSwing} title="Open the door to the other side of the wall">Flip swing side</button>
        <button @click=${this.flipHinge} title="Move the hinge to the other end">Flip hinge end</button></div>` : nothing}
      ${isRadar ? html`<div class="hint">Entities used: <code>sensor.${(this.item.entity_prefix || this.item.device || this.item.id).replace(/-/g, "_")}_target_1_x</code> … target_3. Set <b>Status</b> to active once the node is online.</div>` : nothing}
      <div class="actions"><button class="danger" @click=${() => this.dispatchEvent(new CustomEvent("item-delete", { detail: { id: this.item.id }, bubbles: true, composed: true }))}>Delete</button></div>`;
  }

  /** A conditional ignore zone (a 12-sided circle under the blades), active only while the fan runs. */
  private addFanIgnore = (): void => {
    const it = this.item, zones = (this.floor.zones ??= []);
    const r = Math.max(1.5, (it.size ?? 4.4) / 2 + 0.4);
    let id = `${it.id}_fan_ignore`, n = 2;
    while (zones.some((z) => z.id === id)) id = `${it.id}_fan_ignore_${n++}`;
    zones.push({ id, kind: "ignore", name: `${it.name ?? it.id} fan`, active_when: it.fan,
      polygon: Array.from({ length: 12 }, (_, k) => [round(it.at[0] + r * Math.cos((k * Math.PI) / 6)), round(it.at[1] + r * Math.sin((k * Math.PI) / 6))] as Pt) });
    this.dispatchEvent(new CustomEvent("item-change", { detail: { id }, bubbles: true, composed: true }));
  };

  /** Door: swing to the other side of the wall (mirror swing_to across the wall line). */
  private flipSwing = (): void => {
    const it = this.item, h = it.hinge, s = it.swing_to;
    const dx = it.b[0] - it.a[0], dy = it.b[1] - it.a[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    const rx = s[0] - h[0], ry = s[1] - h[1], along = rx * ux + ry * uy;
    const px = rx - along * ux, py = ry - along * uy;
    this.set("swing_to", [round(h[0] + along * ux - px), round(h[1] + along * uy - py)]);
  };
  /** Door: hinge at the other end, same side of the wall. */
  private flipHinge = (): void => {
    const it = this.item;
    const atA = Math.hypot(it.hinge[0] - it.a[0], it.hinge[1] - it.a[1]) < Math.hypot(it.hinge[0] - it.b[0], it.hinge[1] - it.b[1]);
    const from = atA ? it.a : it.b, to = atA ? it.b : it.a;
    const off: [number, number] = [it.hinge[0] - from[0], it.hinge[1] - from[1]];
    const sw: [number, number] = [it.swing_to[0] - it.hinge[0], it.swing_to[1] - it.hinge[1]];
    it.hinge = [round(to[0] + off[0]), round(to[1] + off[1])];
    this.set("swing_to", [round(it.hinge[0] + sw[0]), round(it.hinge[1] + sw[1])]);
  };

  static styles = css`
    :host { display: block; font-size: 13px; color: var(--primary-text-color, #e6e9ee); }
    .empty { color: var(--secondary-text-color, #9aa5b1); line-height: 1.45; }
    .empty ul { padding-left: 18px; }
    .head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 15px; }
    .coll, .id { color: var(--secondary-text-color, #9aa5b1); font-size: 12px; }
    .row { display: flex; flex-direction: column; gap: 3px; margin: 9px 0; }
    .row.chk { flex-direction: row; align-items: center; gap: 6px; }
    textarea { font: 12px monospace; resize: vertical; }
    .look { border: 1px solid var(--divider-color, #3a4350); border-radius: 8px; padding: 8px; margin: 10px 0; }
    .lookhead { margin-bottom: 6px; }
    .cats { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
    .cat { background: transparent; color: inherit; border: 1px solid var(--divider-color, #3a4350); border-radius: 12px; padding: 2px 8px; font-size: 11px; }
    .cat.on { background: var(--primary-color, #03a9f4); border-color: transparent; }
    .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
    .tile { display: flex; flex-direction: column; align-items: center; gap: 2px; background: #10141a; border: 1px solid #2c3440;
      border-radius: 8px; padding: 4px; color: inherit; font-size: 10px; line-height: 1.15; text-align: center; }
    .tile.on { border-color: var(--primary-color, #03a9f4); box-shadow: 0 0 0 1px var(--primary-color, #03a9f4); }
    .thumb { width: 56px; height: 56px; }
    .swatches { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
    .sw { width: 24px; height: 24px; border-radius: 50%; border: 2px solid; padding: 0; }
    .sw.on { outline: 2px solid var(--primary-color, #03a9f4); outline-offset: 2px; }
    input, textarea, select { background: var(--input-fill-color, #1d232c); color: inherit; border: 1px solid var(--divider-color, #3a4350); border-radius: 6px;
      padding: 5px 7px; font: inherit; min-width: 0; }
    .pt { display: flex; gap: 6px; } .pt input { width: 50%; }
    .rooms { display: flex; flex-wrap: wrap; gap: 4px; }
    .chip { border: 1px solid var(--divider-color, #3a4350); border-radius: 12px; padding: 2px 8px; cursor: pointer; font-size: 12px; }
    .chip.on { background: var(--primary-color, #03a9f4); border-color: transparent; color: #fff; }
    .chip input { display: none; }
    .hint { font-size: 11px; color: var(--secondary-text-color, #9aa5b1); } .hint.bad { color: #ef5350; }
    .managed { background: rgba(255, 179, 0, 0.12); border: 1px solid rgba(255, 179, 0, 0.4); border-radius: 6px; padding: 6px 8px; margin: 8px 0; font-size: 12px; }
    button { background: var(--primary-color, #03a9f4); color: #fff; border: 0; border-radius: 6px; padding: 5px 10px; cursor: pointer; font: inherit; }
    button.danger { background: #c62828; }
    .actions { margin-top: 14px; }
    code { font-size: 11px; }
  `;
}
if (!customElements.get("casita-plan-inspector")) customElements.define("casita-plan-inspector", CasitaPlanInspector);

const round = (v: number) => Math.round(v * 10000) / 10000;
