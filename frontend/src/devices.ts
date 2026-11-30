// Device widgets drawn on the plan: thermostats, robot vacuums, energy panels, cars and appliance status badges.
// Everything is in plan feet around the device's `at` (scaled by its `size`), and interactive elements use the plan view's
// data-* protocol: data-tap (toggle / more-info), data-call (a service), data-pop (open a popover), data-bump (thermostat +/-).
import { nothing, svg, type SVGTemplateResult } from "lit";
import type { Device, HassEntity } from "./types";

export interface Ctx {
  st(id?: string): HassEntity | undefined;
  editing: boolean;
  tempUnit: string;
  /** thermostat targets the user has just bumped, not yet confirmed by HA */
  pendingTemp(entity: string): number | undefined;
}

export interface PopButton {
  label: string; active?: boolean; disabled?: boolean; wide?: boolean; danger?: boolean;
  call?: { domain: string; service: string; data: Record<string, unknown> };
  confirm?: string; more?: string; bump?: { entity: string; delta: number }; nav?: string;
}
/** One label / value line of a detail card; `bar` (0..1) draws a meter under it, `more` makes it open that entity. */
export interface PopInfo { label: string; value: string; color?: string; bar?: number; more?: string }
export interface PopSection { title?: string; text?: string; info?: PopInfo[]; buttons?: PopButton[][] }
/**
 * A detail card opened by tapping a widget: a big headline value, then sections of facts and buttons.
 * Shown as a floating card next to the widget on wide screens and as a bottom sheet on phones.
 */
export interface Popover {
  title: string; subtitle?: string; accent?: string;
  hero?: { value: string; caption?: string; color?: string };
  sections?: PopSection[];
  /** buttons after the sections (the short form used by fans) */
  rows?: PopButton[][];
}

export const DEVICE_KINDS: [string, string][] = [
  ["thermostat", "Thermostat"], ["vacuum", "Robot vacuum"], ["energy", "Energy / power panel"], ["car", "Car"],
  ["appliance", "Appliance status"], ["media", "Media player (TV, speaker)"], ["reading", "Sensor reading (temperature, CO₂, …)"],
  ["alarm", "Safety alarm (smoke, CO, leak, …)"], ["cover", "Blinds / shade / curtain"],
];
export const READING_TYPES = ["auto", "temperature", "humidity", "co2", "pm25", "voc", "aqi", "illuminance", "pressure", "noise", "power",
  "battery", "generic"];
export const ALARM_TYPES = ["smoke", "co", "leak", "glass", "freeze", "gas", "siren", "generic"];
export const APPLIANCE_TYPES = ["washer", "dryer", "dishwasher", "range", "oven", "microwave", "printer", "fridge", "water_heater",
  "air_purifier", "humidifier", "dehumidifier", "coffee", "ev_charger", "pool_pump", "freezer", "sump_pump", "lawn_mower", "generic"];

const BAD = new Set(["unknown", "unavailable", "", "none", "None"]);
const IDLE = new Set(["off", "idle", "ready", "stop", "stopped", "finish", "finished", "end", "none", "standby", "unknown",
  "unavailable", "", "failed", "offline", "0", "pause_off"]);
const OK_ALERT = new Set(["off", "none", "None", "ok", "normal", "ready", "no_error", "0", "unknown", "unavailable", "", "false", "clear"]);

const ACTION_COLOR: Record<string, string> = {
  heating: "#ff8a3d", preheating: "#ff8a3d", cooling: "#42a5f5", drying: "#ffd54f", fan: "#9ccc65", idle: "#7f8a97", off: "#4b5360",
};
const MODE_COLOR: Record<string, string> = { heat: "#ff8a3d", cool: "#42a5f5", heat_cool: "#ab47bc", auto: "#66bb6a", dry: "#ffd54f",
  fan_only: "#9ccc65", off: "#7f8a97" };

const num = (s?: HassEntity): number | undefined => {
  if (!s || BAD.has(s.state)) return undefined;
  const v = Number(s.state);
  return Number.isFinite(v) ? v : undefined;
};
const T = (x: number, y: number, text: string, size: number, fill = "#f2f5f8", anchor = "middle", weight = 500, extra = "") =>
  svg`<text x=${x} y=${y} font-size=${size} fill=${fill} text-anchor=${anchor} dominant-baseline="central"
    font-weight=${weight} class=${extra || nothing}>${text}</text>`;
const fmtTemp = (v: number | undefined, _unit: string) => (v === undefined ? "--" : `${Number.isInteger(v) ? v : v.toFixed(1)}°`);

function name(ctx: Ctx, d: Device, ent?: string): string {
  return d.name ?? ctx.st(ent)?.attributes.friendly_name ?? d.id;
}

/** Minutes left from a remaining-time entity (min / h / s) or a finish-time timestamp. */
export function minutesLeft(s?: HassEntity): number | undefined {
  if (!s || BAD.has(s.state)) return undefined;
  const v = Number(s.state);
  if (Number.isFinite(v)) {
    const u = String(s.attributes.unit_of_measurement ?? "min").toLowerCase();
    const m = u.startsWith("h") ? v * 60 : u === "s" ? v / 60 : u === "d" ? v * 1440 : v;
    return m > 0 ? m : undefined;
  }
  const t = Date.parse(s.state);
  if (!Number.isFinite(t)) return undefined;
  const m = (t - Date.now()) / 60000;
  return m > 0 ? m : undefined;
}
const fmtMin = (m: number) => (m >= 90 ? `${Math.floor(m / 60)}h${String(Math.round(m % 60)).padStart(2, "0")}` : `${Math.max(1, Math.round(m))}m`);

export function isRunning(s?: HassEntity): boolean {
  if (!s) return false;
  return (s.entity_id ?? "").startsWith("binary_sensor.") || (s.entity_id ?? "").startsWith("switch.") ? s.state === "on" : !IDLE.has(s.state.toLowerCase?.() ?? s.state);
}
/** "error" | "warning" | undefined for an alert entity (problem binary_sensor or an alarm/error-code sensor). */
export function alertLevel(s: HassEntity | undefined, level: "error" | "warning"): "error" | "warning" | undefined {
  if (!s) return undefined;
  if ((s.entity_id ?? "").startsWith("binary_sensor.")) return s.state === "on" ? level : undefined;
  return alarmCodes(s).faults.length ? level : undefined;
}

/** Status notices that are not faults (Samsung reports "DoorA_Opened" while the door is open). */
const INFO_CODE = /door.?\w?_?(opened|closed|open)|^(none|ok|normal|ready|clear|no_?error|0)$/i;
/** Refill / clean reminders: shown in the appliance card, not as an alert on the plan. */
const SUPPLY_CODE = /rinse|salt|detergent|filter|descal|clean/i;
const CODE_NAMES: Record<string, string> = { rinsea_empty: "Rinse aid empty", salt_empty: "Salt empty", detergent_empty: "Detergent empty" };
/** Split an alarm-code sensor ("RinseA_Empty, DoorA_Opened") into real faults and refill reminders. */
export function alarmCodes(s?: HassEntity): { faults: string[]; reminders: string[] } {
  if (!s || OK_ALERT.has(s.state)) return { faults: [], reminders: [] };
  const codes = s.state.split(/[,;|]/).map((c) => c.trim()).filter((c) => c && !INFO_CODE.test(c));
  const nice = (c: string) => CODE_NAMES[c.toLowerCase()] ?? c.replace(/_/g, " ");
  return { faults: codes.filter((c) => !SUPPLY_CODE.test(c)).map(nice), reminders: codes.filter((c) => SUPPLY_CODE.test(c)).map(nice) };
}

// ------------------------------------------------------------------------------------------------ shared glyphs
export function alertBadge(x: number, y: number, r: number, level: "error" | "warning", tap?: string, nav?: string): SVGTemplateResult {
  const c = level === "error" ? "#e53935" : "#ffb300";
  return svg`<g class="alert ${level}" data-tap=${tap ?? nothing} data-nav=${nav ?? nothing} transform=${`translate(${x},${y})`}>
    <path d=${`M0,${-r} L${r * 0.95},${r * 0.72} L${-r * 0.95},${r * 0.72} Z`} fill=${c} stroke="#fff" stroke-width=${r * 0.12} stroke-linejoin="round"></path>
    <path d=${`M0,${-r * 0.42} L0,${r * 0.18}`} stroke=${level === "error" ? "#fff" : "#1d232c"} stroke-width=${r * 0.2} stroke-linecap="round"></path>
    <circle cy=${r * 0.45} r=${r * 0.11} fill=${level === "error" ? "#fff" : "#1d232c"}></circle>
  </g>`;
}

/** Small appliance icons in a box of side s centred on (0, 0). */
function applianceIcon(type: string, s: number, c = "#e8edf2"): SVGTemplateResult {
  const h = s / 2, sw = s * 0.08;
  const box = svg`<rect x=${-h} y=${-h} width=${s} height=${s} rx=${s * 0.14} fill="none" stroke=${c} stroke-width=${sw}></rect>`;
  switch (type) {
    case "washer": case "dryer":
      return svg`${box}<circle cy=${s * 0.08} r=${s * 0.27} fill="none" stroke=${c} stroke-width=${sw}></circle>
        <line x1=${-h * 0.6} y1=${-h * 0.62} x2=${-h * 0.2} y2=${-h * 0.62} stroke=${c} stroke-width=${sw}></line>
        ${type === "dryer" ? svg`<circle cx=${h * 0.5} cy=${-h * 0.62} r=${sw * 0.7} fill=${c}></circle>` : nothing}`;
    case "dishwasher":
      return svg`${box}<line x1=${-h} y1=${-h * 0.45} x2=${h} y2=${-h * 0.45} stroke=${c} stroke-width=${sw}></line>
        ${[-0.35, 0, 0.35].map((k) => svg`<circle cx=${k * s} cy=${h * 0.3} r=${sw * 0.8} fill=${c}></circle>`)}`;
    case "range": case "oven":
      return svg`${box}${[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => svg`<circle cx=${a * h * 0.45} cy=${b * h * 0.45} r=${s * 0.14}
        fill="none" stroke=${c} stroke-width=${sw * 0.8}></circle>`)}`;
    case "microwave":
      return svg`<rect x=${-h} y=${-h * 0.7} width=${s} height=${s * 0.7} rx=${s * 0.1} fill="none" stroke=${c} stroke-width=${sw}></rect>
        <rect x=${-h * 0.75} y=${-h * 0.45} width=${s * 0.5} height=${s * 0.45} rx=${s * 0.05} fill="none" stroke=${c} stroke-width=${sw * 0.8}></rect>`;
    case "printer":
      return svg`${box}<line x1=${-h * 0.6} y1=${h * 0.45} x2=${h * 0.6} y2=${h * 0.45} stroke=${c} stroke-width=${sw}></line>
        <path d=${`M${-h * 0.2},${-h * 0.6} h${h * 0.4} l${-h * 0.2},${h * 0.5} z`} fill=${c}></path>`;
    case "water_heater":
      return svg`<rect x=${-h * 0.75} y=${-h} width=${s * 0.75} height=${s} rx=${s * 0.3} fill="none" stroke=${c} stroke-width=${sw}></rect>
        <path d=${`M0,${h * 0.55} c${-h * 0.42},0 ${-h * 0.42},${-h * 0.5} ${-h * 0.05},${-h * 0.95} c${h * 0.05},${h * 0.35} ${h * 0.4},${h * 0.35} ${h * 0.3},${h * 0.6}
          c0,${h * 0.2} ${-h * 0.1},${h * 0.35} ${-h * 0.25},${h * 0.35}z`} fill=${c}></path>`;
    case "fridge":
      return svg`<rect x=${-h * 0.7} y=${-h} width=${s * 0.7} height=${s} rx=${s * 0.1} fill="none" stroke=${c} stroke-width=${sw}></rect>
        <line x1=${-h * 0.7} y1=${-h * 0.2} x2=${h * 0.7} y2=${-h * 0.2} stroke=${c} stroke-width=${sw}></line>`;
    case "air_purifier": case "humidifier": case "dehumidifier":
      return svg`<rect x=${-h * 0.7} y=${-h} width=${s * 0.7} height=${s} rx=${s * 0.16} fill="none" stroke=${c} stroke-width=${sw}></rect>
        ${type === "air_purifier" ? svg`<circle cy=${-h * 0.35} r=${s * 0.17} fill="none" stroke=${c} stroke-width=${sw * 0.8}></circle>
          ${[0.2, 0.45, 0.7].map((k) => svg`<line x1=${-h * 0.4} y1=${k * h} x2=${h * 0.4} y2=${k * h} stroke=${c} stroke-width=${sw * 0.7}></line>`)}`
        : svg`<path d=${`M0,${-h * 0.55} C${h * 0.35},${-h * 0.1} ${h * 0.35},${h * 0.35} 0,${h * 0.4} C${-h * 0.35},${h * 0.35} ${-h * 0.35},${-h * 0.1} 0,${-h * 0.55}Z`}
            fill=${c}></path>${type === "dehumidifier" ? svg`<line x1=${-h * 0.5} y1=${h * 0.5} x2=${h * 0.5} y2=${-h * 0.6} stroke="#161b22" stroke-width=${sw * 1.6}></line>
            <line x1=${-h * 0.5} y1=${h * 0.5} x2=${h * 0.5} y2=${-h * 0.6} stroke=${c} stroke-width=${sw * 0.7}></line>` : nothing}`}`;
    case "coffee":
      return svg`<path d=${`M${-h * 0.75},${-h * 0.35} h${s * 0.6} v${s * 0.4} a${s * 0.22},${s * 0.22} 0 0 1 ${-s * 0.22},${s * 0.22} h${-s * 0.16}
          a${s * 0.22},${s * 0.22} 0 0 1 ${-s * 0.22},${-s * 0.22}z`} fill="none" stroke=${c} stroke-width=${sw}></path>
        <path d=${`M${h * 0.45},${-h * 0.2} a${s * 0.14},${s * 0.14} 0 0 1 0,${s * 0.3}`} fill="none" stroke=${c} stroke-width=${sw}></path>
        <path d=${`M${-h * 0.35},${-h * 0.6} q${h * 0.15},${-h * 0.2} 0,${-h * 0.35} M${h * 0.05},${-h * 0.6} q${h * 0.15},${-h * 0.2} 0,${-h * 0.35}`} fill="none"
          stroke=${c} stroke-width=${sw * 0.7}></path>`;
    case "ev_charger":
      return svg`<rect x=${-h * 0.65} y=${-h} width=${s * 0.65} height=${s} rx=${s * 0.12} fill="none" stroke=${c} stroke-width=${sw}></rect>
        <path d=${`M${h * 0.08},${-h * 0.6} L${-h * 0.25},${h * 0.05} H${h * 0.02} L${-h * 0.1},${h * 0.6} L${h * 0.28},${-h * 0.08} H${0}Z`} fill=${c}></path>`;
    case "pool_pump": case "sump_pump":
      return svg`${box}${[-0.25, 0.15].map((k) => svg`<path d=${`M${-h * 0.7},${k * s} q${h * 0.35},${-h * 0.25} ${h * 0.7},0 t${h * 0.7},0`} fill="none" stroke=${c}
          stroke-width=${sw * 0.8}></path>`)}
        ${type === "sump_pump" ? svg`<path d=${`M0,${h * 0.75} V${-h * 0.75} M${-h * 0.25},${-h * 0.45} L0,${-h * 0.75} L${h * 0.25},${-h * 0.45}`} fill="none"
          stroke=${c} stroke-width=${sw}></path>` : nothing}`;
    case "freezer":
      return svg`${box}${[0, 60, 120].map((a) => { const t = (a * Math.PI) / 180;
        return svg`<line x1=${Math.cos(t) * h * 0.6} y1=${Math.sin(t) * h * 0.6} x2=${-Math.cos(t) * h * 0.6} y2=${-Math.sin(t) * h * 0.6} stroke=${c}
          stroke-width=${sw * 0.8}></line>`; })}`;
    case "lawn_mower":
      return svg`<rect x=${-h * 0.8} y=${-h * 0.3} width=${s * 0.8} height=${s * 0.55} rx=${s * 0.12} fill="none" stroke=${c} stroke-width=${sw}></rect>
        <circle cx=${-h * 0.5} cy=${h * 0.5} r=${s * 0.12} fill=${c}></circle><circle cx=${h * 0.5} cy=${h * 0.5} r=${s * 0.12} fill=${c}></circle>
        <line x1=${h * 0.2} y1=${-h * 0.3} x2=${h * 0.8} y2=${-h * 0.95} stroke=${c} stroke-width=${sw}></line>`;
    default:
      return svg`${box}<circle r=${s * 0.18} fill=${c}></circle>`;
  }
}

function lockGlyph(locked: boolean, s: number): SVGTemplateResult {
  return svg`<path d=${`M${-s * 0.32},${-s * 0.02} h${s * 0.64} v${s * 0.5} h${-s * 0.64} z`} fill="#fff"></path>
    <path d=${locked ? `M${-s * 0.2},${-s * 0.02} v${-s * 0.18} a${s * 0.2},${s * 0.2} 0 0 1 ${s * 0.4},0 v${s * 0.18}`
      : `M${-s * 0.2},${-s * 0.02} v${-s * 0.18} a${s * 0.2},${s * 0.2} 0 0 1 ${s * 0.4},0 v${-s * 0.05}`}
      fill="none" stroke="#fff" stroke-width=${s * 0.1}></path>`;
}

// ------------------------------------------------------------------------------------------------ widgets
export function renderDevice(d: Device, ctx: Ctx, selected: boolean): SVGTemplateResult | typeof nothing {
  const body = d.kind === "thermostat" ? (d.variant === "full" ? thermostatFull(d, ctx) : d.variant === "minisplit" ? miniSplit(d, ctx)
      : d.variant === "hot_tub" ? hotTub(d, ctx) : thermostatSimple(d, ctx))
    : d.kind === "vacuum" ? vacuum(d, ctx)
    : d.kind === "energy" ? energy(d, ctx)
    : d.kind === "car" ? car(d, ctx)
    : d.kind === "appliance" ? appliance(d, ctx)
    : d.kind === "media" ? media(d, ctx)
    : d.kind === "reading" ? reading(d, ctx)
    : d.kind === "alarm" ? alarm(d, ctx)
    : d.kind === "cover" ? cover(d, ctx) : nothing;
  if (body === nothing) return nothing;
  const s = d.size ?? 1;
  return svg`<g class="device ${d.kind} ${selected ? "sel" : ""}" data-id=${ctx.editing ? d.id : nothing} data-coll="devices"
      transform=${`translate(${d.at[0]},${d.at[1]}) rotate(${d.rotate ?? 0}) scale(${s})`}>${body}</g>`;
}

function climateState(d: Device, ctx: Ctx) {
  const s = ctx.st(d.entity);
  const a = s?.attributes ?? {};
  const action: string = a.hvac_action ?? (s?.state === "off" ? "off" : "idle");
  const pending = d.entity ? ctx.pendingTemp(d.entity) : undefined;
  const target: number | undefined = pending ?? (typeof a.temperature === "number" ? a.temperature : undefined);
  const range = target === undefined && typeof a.target_temp_low === "number" ? [a.target_temp_low, a.target_temp_high] : undefined;
  return { s, a, action, target, range, current: typeof a.current_temperature === "number" ? a.current_temperature : undefined };
}

function thermostatSimple(d: Device, ctx: Ctx): SVGTemplateResult {
  const { s, action, target, range, current } = climateState(d, ctx);
  const ring = ACTION_COLOR[action] ?? ACTION_COLOR.idle;
  const pop = !ctx.editing && d.entity ? `thermostat:${d.id}` : undefined;
  const sub = range ? `${Math.round(range[0])}–${Math.round(range[1])}` : target !== undefined ? `→ ${fmtTemp(target, ctx.tempUnit)}` : s?.state ?? "";
  return svg`<g data-pop=${pop ?? nothing} data-entity=${d.entity ?? nothing}>
    <circle r="0.66" fill="#1b2029" stroke=${ring} stroke-width="0.1" class=${action === "heating" || action === "cooling" ? "breathe" : nothing}></circle>
    ${T(0, -0.08, s ? fmtTemp(current, ctx.tempUnit) : "?", 0.44, "#fff", "middle", 600)}
    ${T(0, 0.3, sub, 0.17, ring)}
  </g>`;
}

/** Ductless indoor head on a wall (wall to the north): white unit, louver, status light; tap for the climate controls. */
function miniSplit(d: Device, ctx: Ctx): SVGTemplateResult {
  const { s, action, target, current } = climateState(d, ctx);
  const c = ACTION_COLOR[action] ?? ACTION_COLOR.idle;
  const running = !!s && s.state !== "off";
  const W = 2.6;
  return svg`<g data-pop=${!ctx.editing && d.entity ? `thermostat:${d.id}` : nothing} data-entity=${d.entity ?? nothing}>
    <rect x=${-W / 2 - 0.1} y="-0.45" width=${W + 0.2} height="1.6" fill="transparent"></rect>
    <rect x=${-W / 2} y="-0.32" width=${W} height="0.6" rx="0.14" fill="#f3f5f8" stroke="#9aa6b4" stroke-width="0.04"></rect>
    <line x1=${-W / 2 + 0.15} x2=${W / 2 - 0.15} y1="0.17" y2="0.17" stroke=${running ? c : "#b9c3ce"} stroke-width="0.07" stroke-linecap="round"
      class=${action === "heating" || action === "cooling" ? "breathe" : nothing}></line>
    <circle cx=${W / 2 - 0.25} cy="-0.12" r="0.06" fill=${running ? c : "#7f8a97"}></circle>
    <rect x="-0.95" y="0.42" width="1.9" height="0.56" rx="0.28" fill="#1b2029" stroke=${c} stroke-width="0.05"></rect>
    ${T(-0.5, 0.7, s ? fmtTemp(current, ctx.tempUnit) : "?", 0.3, "#fff", "middle", 700)}
    ${T(0.42, 0.7, !s ? "" : s.state === "off" ? "off" : target !== undefined ? `→ ${fmtTemp(target, ctx.tempUnit)}` : s.state, 0.22, c, "middle", 600)}
  </g>`;
}

function thermostatFull(d: Device, ctx: Ctx): SVGTemplateResult {
  const { s, a, action, target, range, current } = climateState(d, ctx);
  const ring = ACTION_COLOR[action] ?? ACTION_COLOR.idle;
  const W = 3.4, H = 2.5, x0 = -W / 2, y0 = -H / 2;
  const step = Number(a.target_temp_step) || (ctx.tempUnit === "°C" ? 0.5 : 1);
  const modes: string[] = (a.hvac_modes ?? []).slice(0, 5);
  const live = !ctx.editing && !!s;
  const mw = (W - 0.3) / Math.max(1, modes.length);
  const label = (m: string) => ({ heat_cool: "auto", fan_only: "fan" } as Record<string, string>)[m] ?? m;
  return svg`<rect x=${x0} y=${y0} width=${W} height=${H} rx="0.28" fill="#161b22" fill-opacity="0.94" stroke=${ring} stroke-width="0.07"></rect>
    <g data-tap=${live ? d.entity : nothing} data-action="more-info">
      ${T(x0 + 0.18, y0 + 0.24, name(ctx, d, d.entity), 0.2, "#aeb8c4", "start")}
      ${T(-W / 2 + W - 0.18, y0 + 0.24, action, 0.18, ring, "end", 600)}
      ${T(x0 + 0.95, y0 + 0.95, fmtTemp(current, ctx.tempUnit), 0.74, "#fff", "middle", 600)}
      ${typeof a.current_humidity === "number" ? T(x0 + 0.95, y0 + 1.48, `${Math.round(a.current_humidity)}% RH`, 0.17, "#9aa5b1") : nothing}
    </g>
    <g class="btn" data-bump=${live && (target !== undefined || range) ? `${d.entity}|${-step}` : nothing} data-entity=${d.entity ?? nothing}>
      <circle cx=${0.38} cy=${y0 + 0.95} r="0.26" fill="#262d38" stroke="#3b4553" stroke-width="0.03"></circle>${T(0.38, y0 + 0.93, "−", 0.36, "#fff")}
    </g>
    ${T(1.02, y0 + 0.95, range ? `${Math.round(range[0])}–${Math.round(range[1])}` : fmtTemp(target, ctx.tempUnit), range ? 0.3 : 0.42, MODE_COLOR[s?.state ?? "off"] ?? "#fff", "middle", 600)}
    <g class="btn" data-bump=${live && (target !== undefined || range) ? `${d.entity}|${step}` : nothing} data-entity=${d.entity ?? nothing}>
      <circle cx=${1.62} cy=${y0 + 0.95} r="0.26" fill="#262d38" stroke="#3b4553" stroke-width="0.03"></circle>${T(1.62, y0 + 0.93, "+", 0.36, "#fff")}
    </g>
    ${modes.map((m, i) => {
      const on = s?.state === m;
      const cx = x0 + 0.15 + mw * i + mw / 2;
      return svg`<g class="btn" data-call=${live ? "climate.set_hvac_mode" : nothing} data-entity=${d.entity ?? nothing}
          data-payload=${JSON.stringify({ hvac_mode: m })}>
        <rect x=${cx - mw / 2 + 0.04} y=${y0 + H - 0.66} width=${mw - 0.08} height="0.44" rx="0.2" fill=${on ? MODE_COLOR[m] ?? "#03a9f4" : "#262d38"}
          stroke="#3b4553" stroke-width="0.02"></rect>
        ${T(cx, y0 + H - 0.44, label(m), 0.17, on ? "#111" : "#d5dbe2", "middle", 600)}
      </g>`;
    })}`;
}

/** "2026-11-24 19:00:00" (input_datetime) -> Date, or undefined when unset / in the past. */
function upcoming(s?: HassEntity): Date | undefined {
  if (!s || BAD.has(s.state)) return undefined;
  const ts = typeof s.attributes.timestamp === "number" ? s.attributes.timestamp * 1000 : Date.parse(s.state.replace(" ", "T"));
  return Number.isFinite(ts) && ts > Date.now() - 2 * 3600e3 ? new Date(ts) : undefined;
}
const clock = (t: Date) => t.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const dayClock = (t: Date) => (t.toDateString() === new Date().toDateString() ? clock(t) : `${t.toLocaleDateString([], { weekday: "short" })} ${clock(t)}`);

/** Hot tub status shared by the chip and its card. */
function tubState(d: Device, ctx: Ctx) {
  const c = climateState(d, ctx);
  const heating = ctx.st(d.heating)?.state === "on" || c.action === "heating";
  const off = c.s?.state === "off";
  const status = (ctx.st(d.status)?.state ?? "").replace(/\*\*/g, "").trim();
  return { ...c, heating, off, status: BAD.has(status) ? "" : status, soak: upcoming(ctx.st(d.soak)),
    jets: ctx.st(d.jets)?.state === "on", lights: ctx.st(d.lights)?.state === "on",
    color: heating ? "#ff8a3d" : off ? "#7f8a97" : "#4fc3f7" };
}

/** Hot tub chip: water temperature, heating or holding, and the next soak. Tap for the card (soaks, target, jets, lights). */
function hotTub(d: Device, ctx: Ctx): SVGTemplateResult {
  const t = tubState(d, ctx);
  const W = 3.6, H = 1.3, x0 = -W / 2, y0 = -H / 2;
  const line2 = t.soak ? `Soak ${dayClock(t.soak)}` : t.target !== undefined && !t.off ? `→ ${fmtTemp(t.target, ctx.tempUnit)}` : "";
  return svg`<g data-pop=${!ctx.editing && t.s ? `hot_tub:${d.id}` : nothing} data-entity=${d.entity ?? nothing}>
    <rect x=${x0} y=${y0} width=${W} height=${H} rx=${H / 2} fill="#11161d" fill-opacity="0.92" stroke=${t.color} stroke-width="0.07"
      class=${t.heating ? "breathe" : nothing}></rect>
    ${T(x0 + 0.95, 0.02, t.s ? fmtTemp(t.current, ctx.tempUnit) : "?", 0.62, "#fff", "middle", 700)}
    ${t.heating ? svg`<g transform=${`translate(${x0 + 1.95},-0.24)`}>${flame(0.3, t.color)}</g>` : nothing}
    ${T(x0 + (t.heating ? 2.2 : 1.75), -0.24, t.heating ? "Heating" : t.off ? "Off" : "Ready", 0.22, t.color, "start", 700)}
    ${line2 ? T(x0 + 1.75, 0.24, line2, 0.22, t.soak ? "#a5e8a9" : "#aeb8c4", "start", 600) : nothing}
  </g>`;
}

function flame(s: number, c: string): SVGTemplateResult {
  const h = s / 2;
  return svg`<path d=${`M0,${h} c${-h * 0.9},0 ${-h * 0.9},${-h * 1.1} ${-h * 0.1},${-h * 2} c${h * 0.1},${h * 0.7} ${h * 0.85},${h * 0.7} ${h * 0.65},${h * 1.3}
    c0,${h * 0.4} ${-h * 0.2},${h * 0.7} ${-h * 0.55},${h * 0.7}z`} transform=${`translate(${-h * 0.05},0)`} fill=${c}></path>`;
}

function vacuum(d: Device, ctx: Ctx): SVGTemplateResult {
  const s = ctx.st(d.entity);
  const state = s?.state ?? "unknown";
  const batt = num(ctx.st(d.battery)) ?? (typeof s?.attributes.battery_level === "number" ? s.attributes.battery_level : undefined);
  const err = alertLevel(ctx.st(d.error), "error") ?? (state === "error" ? "error" : undefined);
  const c = state === "cleaning" ? "#4fc3f7" : state === "returning" ? "#ffd54f" : err ? "#e53935" : state === "docked" ? "#66bb6a" : "#9aa5b1";
  const r = 0.58;
  return svg`<g data-pop=${!ctx.editing && d.entity ? `vacuum:${d.id}` : nothing} data-entity=${d.entity ?? nothing}>
      ${state === "cleaning" ? svg`<circle r=${r + 0.22} fill="none" stroke=${c} stroke-width="0.06" stroke-dasharray="0.25 0.2" class="spin-slow"></circle>` : nothing}
      <circle r=${r} fill="#20262f" stroke=${c} stroke-width="0.08"></circle>
      <circle cy=${-r * 0.42} r=${r * 0.2} fill="#3a4350" stroke="#59636f" stroke-width="0.03"></circle>
      ${T(0, r * 0.18, state === "docked" ? "docked" : state, 0.17, c, "middle", 600)}
      ${batt !== undefined ? T(0, r * 0.52, `${Math.round(batt)}%`, 0.16, "#cfd6de") : nothing}
    </g>
    ${err ? alertBadge(r * 0.85, -r * 0.85, 0.3, err, d.error ?? d.entity) : nothing}`;
}

const fmtW = (v?: number) => (v === undefined ? "--" : Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)} kW` : `${Math.round(v)} W`);
const cleanCircuit = (n: string) => n.replace(/^power monitor\s*/i, "").replace(/\s*power$/i, "");

/** Everything the energy chip and its card show. */
function energyState(d: Device, ctx: Ctx) {
  const p = watts(ctx.st(d.power));
  const e = num(ctx.st(d.energy));
  const eu = String(ctx.st(d.energy)?.attributes.unit_of_measurement ?? "kWh");
  const kwh = e === undefined ? undefined : eu === "Wh" ? e / 1000 : eu === "MWh" ? e * 1000 : e;
  const cost = num(ctx.st(d.cost));
  const period = ctx.st(d.period)?.state;
  const max = d.max_power ?? 12000;
  const peak = period === "on_peak" || period === "critical_peak";
  const pc = peak ? "#ef5350" : period === "off_peak" ? "#66bb6a" : period === "super_off_peak" ? "#42a5f5" : "#7f8a97";
  const plabel = period === "critical_peak" ? "Critical peak" : peak ? "Peak price" : period === "super_off_peak" ? "Cheapest rate"
    : period === "off_peak" ? "Off-peak" : "";
  const frac = p === undefined ? 0 : Math.max(0, Math.min(1, p / max));
  const level = frac > 0.6 ? "#ef5350" : frac > 0.3 ? "#ffb300" : "#66bb6a";
  const circuits = (d.circuits ?? []).map((id) => ({ id, s: ctx.st(id), v: watts(ctx.st(id)) ?? 0 }))
    .filter((c) => c.s && c.v >= 20).sort((a, b) => b.v - a.v);
  return { p, kwh, cost, period, max, peak, pc, plabel, frac, level, circuits };
}

function bolt(s: number, c: string): SVGTemplateResult {
  const h = s / 2;
  return svg`<path d=${`M${h * 0.25},${-h} L${-h * 0.6},${h * 0.15} H${-h * 0.02} L${-h * 0.25},${h} L${h * 0.6},${-h * 0.15} H${h * 0.02} Z`} fill=${c}></path>`;
}

/** Energy chip: power right now, a load meter and the price period. Tap for today's use, cost and the busiest circuits. */
function energy(d: Device, ctx: Ctx): SVGTemplateResult {
  const e = energyState(d, ctx);
  const W = 3.2, H = 1.15, x0 = -W / 2, y0 = -H / 2;
  return svg`<g data-pop=${!ctx.editing ? `energy:${d.id}` : nothing} data-entity=${d.power ?? nothing}>
    <rect x=${x0} y=${y0} width=${W} height=${H} rx="0.3" fill="#161b22" fill-opacity="0.94" stroke=${e.period ? e.pc : "#3b4553"} stroke-width="0.06"></rect>
    <g transform=${`translate(${x0 + 0.34},${-0.1})`}>${bolt(0.42, e.peak ? e.pc : "#ffd54f")}</g>
    ${T(x0 + 0.62, -0.1, fmtW(e.p), 0.46, "#fff", "start", 700)}
    ${e.peak ? T(x0 + W - 0.16, -0.1, "PEAK", 0.17, e.pc, "end", 800) : nothing}
    <rect x=${x0 + 0.2} y="0.27" width=${W - 0.4} height="0.11" rx="0.055" fill="#262d38"></rect>
    <rect x=${x0 + 0.2} y="0.27" width=${(W - 0.4) * e.frac} height="0.11" rx="0.055" fill=${e.level}></rect>
  </g>`;
}

function car(d: Device, ctx: Ctx): SVGTemplateResult {
  const lock = ctx.st(d.lock);
  const locked = lock?.state === "locked";
  const level = num(ctx.st(d.level));
  const range = num(ctx.st(d.range));
  const ru = ctx.st(d.range)?.attributes.unit_of_measurement ?? "mi";
  const where = ctx.st(d.tracker)?.state;
  const away = !!where && where !== "home" && !BAD.has(where);
  const charging = ctx.st(d.charging)?.state === "on";
  const [Lc, Wc] = d.footprint ?? [16.1, 6.0];
  const live = !ctx.editing;
  const lowC = level !== undefined && level < 20 ? "#ef5350" : level !== undefined && level < 40 ? "#ffb300" : "#66bb6a";
  const BW = 2.6, BH = 1.0;
  return svg`${away ? svg`<g data-tap=${live && d.tracker ? d.tracker : nothing} data-action="more-info">
        <rect x=${-Wc / 2} y=${-Lc / 2} width=${Wc} height=${Lc} rx="1.2" fill="#141820" fill-opacity="0.82" stroke="#7f8a97"
          stroke-width="0.06" stroke-dasharray="0.4 0.25"></rect>
        ${T(0, -1.4, "Away", 0.6, "#cfd6de", "middle", 600)}
        ${T(0, -0.7, where === "not_home" ? "" : where!, 0.36, "#9aa5b1")}
      </g>` : nothing}
    <g transform=${`translate(0,${away ? 1.2 : 0})`}>
      <rect x=${-BW / 2} y=${-BH / 2} width=${BW} height=${BH} rx="0.5" fill="#161b22" fill-opacity="0.94" stroke="#3b4553" stroke-width="0.05"></rect>
      <g class="btn" data-pop=${live && d.lock ? `car:${d.id}` : nothing} data-entity=${d.lock ?? nothing}>
        <circle cx=${-BW / 2 + 0.5} r="0.36" fill=${!lock ? "#4b5360" : locked ? "#2e7d32" : "#c62828"} stroke="#fff" stroke-width="0.04"></circle>
        <g transform=${`translate(${-BW / 2 + 0.5},-0.05)`}>${lockGlyph(locked, 0.5)}</g>
      </g>
      <g data-tap=${live && d.level ? d.level : nothing} data-action="more-info">
        ${T(-BW / 2 + 1.0, -0.18, level !== undefined ? `${Math.round(level)}%${charging ? " ⚡" : ""}` : "--", 0.3, "#fff", "start", 600)}
        <rect x=${-BW / 2 + 1.0} y="0.1" width="1.4" height="0.12" rx="0.06" fill="#262d38"></rect>
        <rect x=${-BW / 2 + 1.0} y="0.1" width=${1.4 * Math.max(0, Math.min(1, (level ?? 0) / 100))} height="0.12" rx="0.06" fill=${lowC}></rect>
        ${range !== undefined ? T(-BW / 2 + 1.0, 0.36, `${Math.round(range)} ${ru}`, 0.15, "#aeb8c4", "start") : nothing}
      </g>
    </g>`;
}

/** Watts from a power sensor (W or kW). */
function watts(s?: HassEntity): number | undefined {
  const v = num(s);
  if (v === undefined) return undefined;
  return String(s!.attributes.unit_of_measurement ?? "W").toLowerCase() === "kw" ? v * 1000 : v;
}

function appliance(d: Device, ctx: Ctx): SVGTemplateResult | typeof nothing {
  const runS = ctx.st(d.running);
  // with min_power, "running" is a power sensor: running while it draws at least that many watts (e.g. a water heater heating)
  const w = d.min_power !== undefined ? watts(runS) : undefined;
  const running = d.min_power !== undefined ? (w ?? 0) >= d.min_power : isRunning(runS);
  const paused = !!runS && /pause/i.test(runS.state);
  const pct = num(ctx.st(d.progress));
  const left = minutesLeft(ctx.st(d.remaining));
  const al = alertLevel(ctx.st(d.error), "error") ?? alertLevel(ctx.st(d.warning), "warning");
  const type = d.type ?? "generic";
  const W = 1.9, H = 0.52;
  const live = !ctx.editing;
  const frac = pct !== undefined ? Math.max(0, Math.min(1, pct / 100)) : undefined;
  const text = left !== undefined ? fmtMin(left) : pct !== undefined ? `${Math.round(pct)}%` : paused ? "paused"
    : w !== undefined ? (w >= 1000 ? `${(w / 1000).toFixed(1)} kW` : `${Math.round(w)} W`) : "on";
  const barC = paused ? "#ffb300" : d.type === "water_heater" ? "#ff8a3d" : "#4fc3f7";
  const nav = live && d.navigate ? d.navigate : undefined;
  const pop = live && !nav ? `appliance:${d.id}` : undefined;
  const pill = (y: number) => svg`<g data-pop=${pop ?? nothing} data-nav=${nav ?? nothing} data-entity=${d.running ?? nothing}
        transform=${`translate(0,${y})`}>
        <rect x=${-W / 2} y=${-H / 2} width=${W} height=${H} rx=${H / 2} fill="#161b22" fill-opacity="0.92" stroke=${barC} stroke-width="0.04"></rect>
        <g transform=${`translate(${-W / 2 + 0.28},0)`}>${applianceIcon(type, 0.3, barC)}</g>
        <rect x=${-W / 2 + 0.55} y="-0.06" width="0.78" height="0.12" rx="0.06" fill="#2c3440"></rect>
        ${frac !== undefined ? svg`<rect x=${-W / 2 + 0.55} y="-0.06" width=${0.78 * frac} height="0.12" rx="0.06" fill=${barC}></rect>`
          : svg`<rect x=${-W / 2 + 0.55} y="-0.06" width="0.26" height="0.12" rx="0.06" fill=${barC} class="indeterminate"></rect>`}
        ${T(W / 2 - 0.14, 0, text, 0.2, "#fff", "end", 600)}
      </g>`;
  const badge = (x: number, y: number) => svg`<g data-pop=${pop ?? nothing}>${alertBadge(x, y, 0.3, al!, undefined, nav)}</g>`;
  if (type === "printer") {
    // the printer itself (Bambu Lab X2D footprint by default), always shown; the progress pill floats above it while printing
    const [pw, pd] = d.footprint ?? [1.29, 1.33];
    const online = !!runS && !BAD.has(runS.state) && runS.state.toLowerCase() !== "offline";
    const lid = al === "error" ? "#e53935" : running ? barC : "#323946";
    return svg`<g data-pop=${pop ?? nothing} data-nav=${nav ?? nothing} data-entity=${d.running ?? nothing} opacity=${online || ctx.editing ? 1 : 0.6}>
        <rect x=${-pw / 2 + 0.04} y=${-pd / 2 + 0.06} width=${pw} height=${pd} rx="0.08" fill="#000" fill-opacity="0.3"></rect>
        <rect x=${-pw / 2} y=${-pd / 2} width=${pw} height=${pd} rx="0.08" fill="#262b34" stroke="#8791a0" stroke-width="0.035"></rect>
        <rect x=${-pw / 2 + 0.1} y=${-pd / 2 + 0.1} width=${pw - 0.2} height=${pd - 0.36} rx="0.05" fill=${lid}
          fill-opacity=${running || al === "error" ? 0.35 : 1} stroke="#4b5563" stroke-width="0.025" class=${running ? "breathe" : nothing}></rect>
        ${running ? svg`<rect x=${-0.09} y=${-0.12} width="0.18" height="0.18" rx="0.03" fill=${barC} fill-opacity="0.85"></rect>` : nothing}
        <rect x=${-pw / 2 + 0.1} y=${pd / 2 - 0.22} width=${pw - 0.2} height="0.1" fill="#80bfff" fill-opacity="0.33"></rect>
        <rect x=${-pw / 2 + 0.13} y=${pd / 2 - 0.185} width="0.34" height="0.07" fill=${online ? "#79c7ff" : "#3b4553"} fill-opacity="0.8"></rect>
        ${!running ? T(0, -0.12, d.label ?? "X2D", 0.17, "#cfd8e2", "middle", 700) : nothing}
      </g>
      ${running ? pill(-pd / 2 - H / 2 - 0.12) : nothing}
      ${al ? badge(pw / 2 - 0.05, -pd / 2 + 0.05) : nothing}`;
  }
  if (!running && !al && !ctx.editing) return nothing;
  return svg`${running ? pill(0) : ctx.editing && !al ? svg`<g opacity="0.55">
        <rect x=${-0.3} y=${-0.3} width="0.6" height="0.6" rx="0.12" fill="#161b22" stroke="#7f8a97" stroke-width="0.03" stroke-dasharray="0.08 0.06"></rect>
        ${applianceIcon(type, 0.36, "#aeb8c4")}</g>` : nothing}
    ${al ? badge(running ? W / 2 - 0.05 : 0, running ? -H / 2 - 0.12 : 0) : nothing}`;
}

// ------------------------------------------------------------------------------------------------ media player
function media(d: Device, ctx: Ctx): SVGTemplateResult | typeof nothing {
  const s = ctx.st(d.entity);
  const state = s?.state ?? "unavailable";
  const a = s?.attributes ?? {};
  const on = !!s && !["off", "standby", "unavailable", "unknown"].includes(state);
  if (!on && !ctx.editing && d.hide_off) return nothing;
  const tv = d.media_type === "tv" || (d.media_type !== "speaker" && (a.device_class === "tv" || /tv|television/i.test(d.entity ?? "")));
  const playing = state === "playing";
  const c = playing ? "#ab47bc" : on ? "#7e57c2" : "#6b7380";
  const title = String(a.media_title ?? a.app_name ?? a.source ?? (on ? state : "off"));
  const short = title.length > 16 ? `${title.slice(0, 15)}…` : title;
  const W = Math.max(1.9, 1.05 + short.length * 0.105), H = 0.56;
  return svg`<g data-pop=${!ctx.editing && d.entity ? `media:${d.id}` : nothing} data-entity=${d.entity ?? nothing} opacity=${on || ctx.editing ? 1 : 0.6}>
      <rect x=${-W / 2} y=${-H / 2} width=${W} height=${H} rx=${H / 2} fill="#161b22" fill-opacity="0.92" stroke=${c} stroke-width="0.04"></rect>
      <g transform=${`translate(${-W / 2 + 0.3},0)`}>${tv
        ? svg`<rect x="-0.16" y="-0.12" width="0.32" height="0.21" rx="0.03" fill="none" stroke=${c} stroke-width="0.035"></rect>
          <line x1="-0.08" y1="0.15" x2="0.08" y2="0.15" stroke=${c} stroke-width="0.035"></line>`
        : svg`<rect x="-0.12" y="-0.17" width="0.24" height="0.34" rx="0.05" fill="none" stroke=${c} stroke-width="0.035"></rect>
          <circle cy="0.05" r="0.07" fill="none" stroke=${c} stroke-width="0.03"></circle><circle cy="-0.1" r="0.025" fill=${c}></circle>`}</g>
      ${playing ? svg`<g transform=${`translate(${W / 2 - 0.3},0)`} class="eq">${[-0.08, 0, 0.08].map((x, i) => svg`<rect x=${x - 0.025} y=${-0.12 + i * 0.04}
          width="0.05" height=${0.24 - i * 0.04} fill=${c}></rect>`)}</g>`
        : on ? svg`<g transform=${`translate(${W / 2 - 0.3},0)`}><rect x="-0.09" y="-0.1" width="0.06" height="0.2" fill=${c}></rect>
          <rect x="0.03" y="-0.1" width="0.06" height="0.2" fill=${c}></rect></g>` : nothing}
      ${T(-W / 2 + 0.55, 0.07, short, 0.19, "#eef2f6", "start", 500)}
    </g>`;
}

// ------------------------------------------------------------------------------------------------ sensor reading
const READ_CLASS: Record<string, string> = { carbon_dioxide: "co2", pm25: "pm25", volatile_organic_compounds: "voc",
  volatile_organic_compounds_parts: "voc", aqi: "aqi", sound_pressure: "noise", atmospheric_pressure: "pressure" };
const READ_TAG: Record<string, string> = { co2: "CO₂", pm25: "PM", voc: "VOC", aqi: "AQ", pressure: "hPa", noise: "dB" };
/** [warn, alarm] above (or below when the pair is reversed) for well-known measures */
const READ_LIMITS: Record<string, { above?: [number, number]; below?: [number, number] }> = {
  co2: { above: [1000, 1500] }, pm25: { above: [12, 35] }, voc: { above: [300, 1000] }, aqi: { above: [50, 100] },
  humidity: { above: [60, 70], below: [30, 20] }, battery: { below: [30, 15] }, noise: { above: [70, 85] },
};

export function readingKind(d: Device, s?: HassEntity): string {
  if (d.sensor_type && d.sensor_type !== "auto") return d.sensor_type;
  const dc = String(s?.attributes.device_class ?? "");
  return READ_CLASS[dc] ?? (READING_TYPES.includes(dc) ? dc : "generic");
}

function readingGlyph(kind: string, c: string): SVGTemplateResult {
  switch (kind) {
    case "temperature":
      return svg`<path d="M-0.04,0.06 V-0.15 a0.04,0.04 0 0 1 0.08,0 V0.06" fill="none" stroke=${c} stroke-width="0.03"></path><circle cy="0.1" r="0.07" fill=${c}></circle>`;
    case "humidity":
      return svg`<path d="M0,-0.17 C0.1,-0.04 0.12,0.04 0.12,0.07 a0.12,0.12 0 0 1 -0.24,0 C-0.12,0.04 -0.1,-0.04 0,-0.17Z" fill=${c}></path>`;
    case "illuminance":
      return svg`<circle r="0.07" fill=${c}></circle>${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => { const t = (a * Math.PI) / 180;
        return svg`<line x1=${Math.cos(t) * 0.11} y1=${Math.sin(t) * 0.11} x2=${Math.cos(t) * 0.17} y2=${Math.sin(t) * 0.17} stroke=${c} stroke-width="0.03"></line>`; })}`;
    case "power":
      return bolt(0.34, c);
    case "battery":
      return svg`<rect x="-0.15" y="-0.08" width="0.27" height="0.16" rx="0.03" fill="none" stroke=${c} stroke-width="0.03"></rect>
        <rect x="0.12" y="-0.035" width="0.035" height="0.07" fill=${c}></rect>`;
    default:
      return READ_TAG[kind] ? T(0, 0.05, READ_TAG[kind], READ_TAG[kind].length > 2 ? 0.13 : 0.16, c, "middle", 800)
        : svg`<circle r="0.08" fill="none" stroke=${c} stroke-width="0.03"></circle>`;
  }
}

function reading(d: Device, ctx: Ctx): SVGTemplateResult {
  const s = ctx.st(d.entity);
  const v = num(s);
  const kind = readingKind(d, s);
  const unit = String(s?.attributes.unit_of_measurement ?? "");
  const lim = READ_LIMITS[kind] ?? {};
  const above: [number, number] | undefined = d.warn_above !== undefined || d.alarm_above !== undefined
    ? [d.warn_above ?? Infinity, d.alarm_above ?? Infinity] : lim.above;
  const below: [number, number] | undefined = d.warn_below !== undefined || d.alarm_below !== undefined
    ? [d.warn_below ?? -Infinity, d.alarm_below ?? -Infinity] : lim.below;
  let level: "ok" | "warn" | "alarm" = "ok";
  if (v !== undefined) {
    if ((above && v >= above[1]) || (below && v <= below[1])) level = "alarm";
    else if ((above && v >= above[0]) || (below && v <= below[0])) level = "warn";
  }
  let c = level === "alarm" ? "#e53935" : level === "warn" ? "#ffb300" : "#9ccc65";
  if (kind === "temperature" && v !== undefined && level === "ok") {
    const f = /C/.test(unit) ? v * 1.8 + 32 : v;
    c = f < 64 ? "#42a5f5" : f > 79 ? "#ff8a3d" : "#e8edf2";
  }
  if (v === undefined) c = "#6b7380";
  const val = v === undefined ? (s ? s.state : "--") : Math.abs(v) >= 100 || Number.isInteger(v) ? String(Math.round(v)) : v.toFixed(1);
  const u = kind === "temperature" ? "°" : ["%", "ppm", "lx", "W", "dB", "µg/m³"].includes(unit) ? (unit === "µg/m³" ? "" : unit) : "";
  const text = `${val}${u === "°" || u === "%" ? u : u ? ` ${u}` : ""}`;
  const W = Math.max(1.15, 0.62 + text.length * 0.13), H = 0.5;
  return svg`<g data-tap=${!ctx.editing && d.entity ? d.entity : nothing} data-entity=${d.entity ?? nothing}>
      <rect x=${-W / 2} y=${-H / 2} width=${W} height=${H} rx=${H / 2} fill="#161b22" fill-opacity="0.9" stroke=${c} stroke-width="0.04"
        class=${level === "alarm" ? "breathe" : nothing}></rect>
      <g transform=${`translate(${-W / 2 + 0.28},0)`}>${readingGlyph(kind, c)}</g>
      ${T(-W / 2 + 0.52, 0.07, text, 0.21, "#f2f5f8", "start", 600)}
      ${d.name ? T(0, H / 2 + 0.2, d.name, 0.15, "#aeb8c4") : nothing}
    </g>`;
}

// ------------------------------------------------------------------------------------------------ safety alarm
function alarmGlyph(type: string, c: string): SVGTemplateResult {
  switch (type) {
    case "leak":
      return svg`<path d="M0,-0.2 C0.12,-0.05 0.14,0.04 0.14,0.08 a0.14,0.14 0 0 1 -0.28,0 C-0.14,0.04 -0.12,-0.05 0,-0.2Z" fill=${c}></path>`;
    case "glass":
      return svg`<rect x="-0.15" y="-0.17" width="0.3" height="0.34" fill="none" stroke=${c} stroke-width="0.03"></rect>
        <path d="M-0.15,-0.05 L-0.03,0.02 L-0.08,0.17 M-0.03,0.02 L0.15,-0.08" fill="none" stroke=${c} stroke-width="0.03"></path>`;
    case "freeze":
      return svg`${[0, 60, 120].map((a) => { const t = (a * Math.PI) / 180;
        return svg`<line x1=${Math.cos(t) * 0.17} y1=${Math.sin(t) * 0.17} x2=${-Math.cos(t) * 0.17} y2=${-Math.sin(t) * 0.17} stroke=${c} stroke-width="0.035"></line>`; })}`;
    case "siren":
      return svg`<path d="M-0.15,0.12 V0 a0.15,0.15 0 0 1 0.3,0 V0.12Z" fill=${c}></path><rect x="-0.19" y="0.12" width="0.38" height="0.05" fill=${c}></rect>`;
    case "co": case "gas":
      return T(0, 0.06, type === "co" ? "CO" : "GAS", type === "co" ? 0.19 : 0.15, c, "middle", 800);
    default:   // smoke / generic: a ceiling detector
      return svg`<circle r="0.17" fill="none" stroke=${c} stroke-width="0.03"></circle><circle r="0.09" fill="none" stroke=${c} stroke-width="0.025"></circle>
        <circle r="0.03" fill=${c}></circle>`;
  }
}

function alarm(d: Device, ctx: Ctx): SVGTemplateResult | typeof nothing {
  const s = ctx.st(d.entity);
  const bad = !s || BAD.has(s.state);
  const on = !!s && ["on", "detected", "wet", "triggered", "alarm", "problem", "true"].includes(s.state.toLowerCase());
  const batt = num(ctx.st(d.battery));
  const low = batt !== undefined && batt < 20;
  if (!on && !bad && !low && d.hide_ok && !ctx.editing) return nothing;
  const c = on ? "#e53935" : bad ? "#ffb300" : "#66bb6a";
  const r = 0.36;
  return svg`<g data-tap=${!ctx.editing && d.entity ? d.entity : nothing} data-entity=${d.entity ?? nothing}>
      ${on ? svg`<circle r=${r + 0.22} fill="#e53935" opacity="0.25" class="alarm-on"></circle>` : nothing}
      <circle r=${r} fill=${on ? "#e53935" : "#161b22"} fill-opacity=${on ? 1 : 0.88} stroke=${c} stroke-width="0.05"
        stroke-dasharray=${bad ? "0.08 0.06" : nothing}></circle>
      ${alarmGlyph(d.alarm_type ?? "smoke", on ? "#ffffff" : c)}
    </g>
    ${low ? svg`<g data-tap=${!ctx.editing && d.battery ? d.battery : nothing}>${alertBadge(r * 0.8, -r * 0.8, 0.22, "warning")}</g>` : nothing}`;
}

// ------------------------------------------------------------------------------------------------ blinds / shades / curtains
function cover(d: Device, ctx: Ctx): SVGTemplateResult {
  const s = ctx.st(d.entity);
  const a = s?.attributes ?? {};
  const len = d.length ?? 3;
  const pos = typeof a.current_position === "number" ? a.current_position : s?.state === "closed" ? 0 : s?.state ? 100 : 50;
  const closedFrac = Math.max(0, Math.min(1, 1 - pos / 100));
  const moving = s?.state === "opening" || s?.state === "closing";
  const c = moving ? "#4fc3f7" : closedFrac > 0.95 ? "#8d6e63" : closedFrac < 0.05 ? "#9ccc65" : "#d7ccc8";
  const curtain = d.cover_type === "curtain";
  const H = 0.28, x0 = -len / 2;
  const slats = Math.max(2, Math.round(len * closedFrac * 3));
  const body = curtain
    // curtains close from both sides toward the middle
    ? svg`${[-1, 1].map((sd) => { const w = (len / 2) * closedFrac, xs = sd < 0 ? x0 : len / 2 - w;
        return svg`<rect x=${xs} y=${-H / 2} width=${Math.max(0.05, w)} height=${H} fill=${c} fill-opacity="0.85"></rect>
          ${[...Array(Math.max(1, Math.round(w * 3))).keys()].map((i) => svg`<line x1=${xs + ((i + 0.5) * w) / Math.max(1, Math.round(w * 3))} y1=${-H / 2}
            x2=${xs + ((i + 0.5) * w) / Math.max(1, Math.round(w * 3))} y2=${H / 2} stroke="#161b22" stroke-width="0.02" opacity="0.5"></line>`)}`; })}`
    : svg`<rect x=${x0} y=${-H / 2} width=${Math.max(0.05, len * closedFrac)} height=${H} fill=${c} fill-opacity="0.85"></rect>
        ${[...Array(slats).keys()].map((i) => svg`<line x1=${x0 + ((i + 0.5) * len * closedFrac) / slats} y1=${-H / 2} x2=${x0 + ((i + 0.5) * len * closedFrac) / slats}
          y2=${H / 2} stroke="#161b22" stroke-width="0.02" opacity="0.5"></line>`)}`;
  return svg`<g data-pop=${!ctx.editing && d.entity ? `cover:${d.id}` : nothing} data-entity=${d.entity ?? nothing}>
      <rect x=${x0 - 0.06} y=${-H / 2 - 0.06} width=${len + 0.12} height=${H + 0.12} rx="0.06" fill="#161b22" fill-opacity="0.6" stroke=${c} stroke-width="0.03"></rect>
      ${body}
      ${moving ? T(0, -H / 2 - 0.12, s!.state === "opening" ? "▲" : "▼", 0.2, c) : nothing}
    </g>`;
}

// ------------------------------------------------------------------------------------------------ popovers
export function fanPopover(fanId: string, lightId: string | undefined, title: string, ctx: Ctx): Popover {
  const f = ctx.st(fanId);
  const a = f?.attributes ?? {};
  const pct: number = f?.state === "on" ? (typeof a.percentage === "number" ? a.percentage : 100) : 0;
  const stepPct = Number(a.percentage_step) || 100 / 3;
  const n = Math.max(1, Math.min(6, Math.round(100 / stepPct)));
  const names = n === 3 ? ["Low", "Med", "High"] : n === 2 ? ["Low", "High"] : [...Array(n).keys()].map((i) => String(i + 1));
  const speeds: PopButton[] = [...Array(n).keys()].map((i) => {
    const p = Math.round(((i + 1) * 100) / n);
    return { label: names[i], active: f?.state === "on" && Math.abs(pct - p) < stepPct / 2 + 0.5,
      call: { domain: "fan", service: "set_percentage", data: { entity_id: fanId, percentage: p } } };
  });
  const rows: PopButton[][] = [[{ label: "Off", active: f?.state === "off", call: { domain: "fan", service: "turn_off", data: { entity_id: fanId } } }, ...speeds]];
  const second: PopButton[] = [];
  if (lightId) {
    const on = ctx.st(lightId)?.state === "on";
    second.push({ label: on ? "Light off" : "Light on", active: on, call: { domain: "light", service: on ? "turn_off" : "turn_on", data: { entity_id: lightId } } });
  }
  if (a.direction) {
    second.push({ label: a.direction === "forward" ? "Reverse" : "Forward",
      call: { domain: "fan", service: "set_direction", data: { entity_id: fanId, direction: a.direction === "forward" ? "reverse" : "forward" } } });
  }
  second.push({ label: "More…", more: fanId });
  rows.push(second);
  return { title, subtitle: !f ? "fan not found" : f.state === "on" ? `${Math.round(pct)}%` : "off", rows };
}

const cap = (t: string) => (t ? t[0].toUpperCase() + t.slice(1).replace(/_/g, " ") : t);
const toggle = (ent: string, label: string, ctx: Ctx): PopButton => ({
  label, active: ctx.st(ent)?.state === "on", call: { domain: ent.split(".")[0], service: "toggle", data: { entity_id: ent } } });
const bumpRow = (ent: string, value: string, step: number, can: boolean): PopButton[] => [
  { label: "−", disabled: !can, bump: { entity: ent, delta: -step } }, { label: value, wide: true, disabled: true },
  { label: "+", disabled: !can, bump: { entity: ent, delta: step } }];

export function devicePopover(kind: string, d: Device, ctx: Ctx): Popover | undefined {
  if (kind === "media") {
    const s = ctx.st(d.entity);
    if (!s) return undefined;
    const a = s.attributes, ent = d.entity!;
    const mp = (service: string, data: Record<string, unknown> = {}) => ({ domain: "media_player", service, data: { entity_id: ent, ...data } });
    const on = !["off", "standby", "unavailable", "unknown"].includes(s.state);
    const vol = typeof a.volume_level === "number" ? Math.round(a.volume_level * 100) : undefined;
    const sub = [a.media_artist, a.media_title].filter(Boolean).join(" – ") || String(a.app_name ?? a.source ?? cap(s.state));
    const sections: PopSection[] = [];
    if (on) {
      sections.push({ buttons: [[{ label: "⏮", call: mp("media_previous_track") },
        { label: s.state === "playing" ? "⏸ Pause" : "▶ Play", wide: true, active: s.state === "playing", call: mp("media_play_pause") },
        { label: "⏭", call: mp("media_next_track") }]] });
      if (vol !== undefined) {
        sections.push({ title: "Volume", buttons: [[{ label: "−", call: mp("volume_set", { volume_level: Math.max(0, (vol - 5) / 100) }) },
          { label: a.is_volume_muted ? "muted" : `${vol}%`, wide: true, call: mp("volume_mute", { is_volume_muted: !a.is_volume_muted }) },
          { label: "+", call: mp("volume_set", { volume_level: Math.min(1, (vol + 5) / 100) }) }]] });
      }
      const sources: string[] = (a.source_list ?? []).slice(0, 6);
      if (sources.length) sections.push({ title: "Source", buttons: [sources.map((src) => ({ label: src, active: a.source === src, call: mp("select_source", { source: src }) }))] });
    }
    return {
      title: name(ctx, d, ent), subtitle: sub, accent: s.state === "playing" ? "#ab47bc" : "#7e57c2", sections,
      rows: [[{ label: on ? "Turn off" : "Turn on", call: mp(on ? "turn_off" : "turn_on") }, { label: "More…", more: ent }]],
    };
  }
  if (kind === "cover") {
    const s = ctx.st(d.entity);
    if (!s) return undefined;
    const ent = d.entity!, a = s.attributes;
    const cv = (service: string, data: Record<string, unknown> = {}) => ({ domain: "cover", service, data: { entity_id: ent, ...data } });
    const pos = typeof a.current_position === "number" ? a.current_position : undefined;
    const sections: PopSection[] = [{ buttons: [[{ label: "Open", active: s.state === "open" && (pos === undefined || pos === 100), call: cv("open_cover") },
      { label: "Stop", call: cv("stop_cover") }, { label: "Close", active: s.state === "closed", call: cv("close_cover") }]] }];
    if (pos !== undefined) {
      sections.push({ title: "Position", buttons: [[25, 50, 75].map((p) => ({ label: `${p}%`, active: Math.abs(pos - p) < 5, call: cv("set_cover_position", { position: p }) }))] });
    }
    if (typeof a.current_tilt_position === "number") {
      sections.push({ title: "Tilt", buttons: [[0, 50, 100].map((p) => ({ label: p === 0 ? "Closed" : p === 100 ? "Open" : "Half",
        active: Math.abs(a.current_tilt_position - p) < 5, call: cv("set_cover_tilt_position", { tilt_position: p }) }))] });
    }
    return { title: name(ctx, d, ent), subtitle: pos !== undefined ? `${cap(s.state)} · ${pos}% open` : cap(s.state), accent: "#8d6e63", sections,
      rows: [[{ label: "More…", more: ent }]] };
  }
  if (kind === "thermostat") {
    const { s, a, action, target, range, current } = climateState(d, ctx);
    if (!s) return undefined;
    const step = Number(a.target_temp_step) || (ctx.tempUnit === "°C" ? 0.5 : 1);
    const modes: string[] = (a.hvac_modes ?? []).slice(0, 6);
    const info: PopInfo[] = [];
    if (typeof a.current_humidity === "number") info.push({ label: "Humidity", value: `${Math.round(a.current_humidity)}%` });
    if (a.fan_mode) info.push({ label: "Fan", value: cap(String(a.fan_mode)) });
    return {
      title: name(ctx, d, d.entity), subtitle: s.state === "off" ? "Off" : `${cap(action)} · ${cap(s.state)}`,
      accent: ACTION_COLOR[action] ?? ACTION_COLOR.idle,
      hero: { value: fmtTemp(current, ctx.tempUnit), caption: "now", color: "#fff" },
      sections: [
        ...(info.length ? [{ info }] : []),
        { title: "Set to", buttons: [bumpRow(d.entity!, range ? `${Math.round(range[0])}–${Math.round(range[1])}` : fmtTemp(target, ctx.tempUnit), step,
          target !== undefined || !!range)] },
        { title: "Mode", buttons: [modes.map((m) => ({ label: ({ heat_cool: "Auto", fan_only: "Fan" } as Record<string, string>)[m] ?? cap(m),
          active: s.state === m, call: { domain: "climate", service: "set_hvac_mode", data: { entity_id: d.entity, hvac_mode: m } } }))] },
      ],
      rows: [[{ label: "More…", more: d.entity }]],
    };
  }
  if (kind === "hot_tub") {
    const t = tubState(d, ctx);
    if (!t.s) return undefined;
    const step = Number(t.a.target_temp_step) || 1;
    const at = (h: number): Date => { const x = new Date(); x.setHours(h, 0, 0, 0); if (x.getTime() < Date.now() + 15 * 60e3) x.setDate(x.getDate() + 1); return x; };
    const schedule = (x: Date): PopButton => ({
      label: `${x.toDateString() === new Date().toDateString() ? "" : "Tmrw "}${x.toLocaleTimeString([], { hour: "numeric" })}`,
      active: !!t.soak && Math.abs(t.soak.getTime() - x.getTime()) < 60e3,
      call: { domain: "input_datetime", service: "set_datetime", data: { entity_id: d.soak, timestamp: Math.round(x.getTime() / 1000) } },
    });
    const sections: PopSection[] = [];
    if (t.status) sections.push({ text: t.status });
    if (d.soak) {
      const buttons: PopButton[][] = [[schedule(at(18)), schedule(at(19)), schedule(at(20)), schedule(at(21))]];
      if (t.soak && d.cancel) buttons.push([{ label: "Cancel soak", wide: true, danger: true, confirm: `Cancel the soak at ${dayClock(t.soak)}?`,
        call: { domain: d.cancel.split(".")[0], service: d.cancel.startsWith("script.") ? "turn_on" : "trigger", data: { entity_id: d.cancel } } }]);
      sections.push({ title: "Next soak", info: [{ label: t.soak ? "Ready by" : "Nothing scheduled", value: t.soak ? dayClock(t.soak) : "",
        color: "#a5e8a9", more: d.soak }], buttons });
    }
    sections.push({ title: "Water temperature", buttons: [bumpRow(d.entity!, fmtTemp(t.target, ctx.tempUnit), step, t.target !== undefined)] });
    const ctl: PopButton[] = [];
    if (d.jets) ctl.push(toggle(d.jets, "Jets", ctx));
    if (d.lights) ctl.push(toggle(d.lights, "Lights", ctx));
    ctl.push({ label: "More…", more: d.entity });
    return {
      title: d.name ?? "Hot tub", accent: t.color,
      subtitle: t.off ? "Off" : t.heating ? `Heating to ${fmtTemp(t.target, ctx.tempUnit)}` : `Holding at ${fmtTemp(t.target, ctx.tempUnit)}`,
      hero: { value: fmtTemp(t.current, ctx.tempUnit), caption: "water now", color: "#fff" },
      sections, rows: [ctl],
    };
  }
  if (kind === "energy") {
    const e = energyState(d, ctx);
    const top = e.circuits.slice(0, 8);
    const biggest = Math.max(1, ...top.map((c) => c.v));
    const today: PopInfo[] = [];
    if (e.kwh !== undefined) today.push({ label: "Used", value: `${e.kwh.toFixed(1)} kWh`, more: d.energy });
    if (e.cost !== undefined) today.push({ label: "Cost", value: `$${e.cost.toFixed(2)}`, more: d.cost });
    if (e.plabel) today.push({ label: "Rate now", value: e.plabel, color: e.pc, more: d.period });
    const sections: PopSection[] = [];
    if (today.length) sections.push({ title: "Today", info: today });
    if (top.length) sections.push({ title: "Using the most now", info: top.map((c) => ({
      label: cleanCircuit(c.s!.attributes.friendly_name ?? c.id), value: fmtW(c.v), bar: c.v / biggest, more: c.id })) });
    return {
      title: d.name ?? "Power", subtitle: e.peak ? "Peak pricing: hold off on big loads" : e.plabel || undefined, accent: e.period ? e.pc : e.level,
      hero: { value: fmtW(e.p), caption: `${Math.round(e.frac * 100)}% of ${fmtW(e.max)}`, color: e.level },
      sections,
      rows: [[{ label: "Energy dashboard", wide: true, nav: "/energy" }, { label: "History", more: d.power }]],
    };
  }
  if (kind === "appliance") {
    const runS = ctx.st(d.running);
    const w = d.min_power !== undefined ? watts(runS) : undefined;
    const running = d.min_power !== undefined ? (w ?? 0) >= d.min_power : isRunning(runS);
    const pct = num(ctx.st(d.progress));
    const left = minutesLeft(ctx.st(d.remaining));
    const err = alertLevel(ctx.st(d.error), "error") ? ctx.st(d.error) : undefined;
    const warn = alertLevel(ctx.st(d.warning), "warning") ? ctx.st(d.warning) : undefined;
    const info: PopInfo[] = [];
    if (pct !== undefined) info.push({ label: "Progress", value: `${Math.round(pct)}%`, bar: pct / 100, more: d.progress });
    if (left !== undefined) info.push({ label: "Done at", value: clock(new Date(Date.now() + left * 60e3)), more: d.remaining });
    if (w !== undefined) info.push({ label: "Drawing", value: fmtW(w), more: d.running });
    for (const [s, c] of [[err, "#ef5350"], [warn, "#ffb300"]] as const) {
      if (!s) continue;
      const bin = (s.entity_id ?? "").startsWith("binary_sensor.");
      if (bin) info.push({ label: String(s.attributes.friendly_name ?? "Problem"), value: "On", color: c, more: s.entity_id });
      else for (const f of alarmCodes(s).faults) info.push({ label: "Alert", value: f, color: c, more: s.entity_id });
    }
    for (const r of [...alarmCodes(ctx.st(d.error)).reminders, ...alarmCodes(ctx.st(d.warning)).reminders]) {
      info.push({ label: "Reminder", value: r, color: "#9ad7ff", more: d.warning ?? d.error });
    }
    const st = runS && !BAD.has(runS.state) && !/^(on|off|[\d.]+)$/.test(runS.state) ? cap(runS.state) : "Running";
    return {
      title: name(ctx, d, d.running), accent: err ? "#ef5350" : warn ? "#ffb300" : "#4fc3f7",
      subtitle: running ? st : "Not running",
      hero: left !== undefined ? { value: fmtMin(left), caption: "left" } : undefined,
      sections: info.length ? [{ info }] : [], rows: [[{ label: "More…", more: d.running ?? d.warning }]],
    };
  }
  if (kind === "vacuum") {
    const s = ctx.st(d.entity);
    if (!s) return undefined;
    const batt = num(ctx.st(d.battery)) ?? (typeof s.attributes.battery_level === "number" ? s.attributes.battery_level : undefined);
    const err = alertLevel(ctx.st(d.error), "error");
    const c = (service: string): PopButton["call"] => ({ domain: "vacuum", service, data: { entity_id: d.entity } });
    const info: PopInfo[] = [];
    if (batt !== undefined) info.push({ label: "Battery", value: `${Math.round(batt)}%`, bar: batt / 100, more: d.battery });
    if (err) info.push({ label: "Problem", value: "Needs attention", color: "#ef5350", more: d.error });
    return {
      title: name(ctx, d, d.entity), subtitle: cap(s.state), accent: err ? "#ef5350" : s.state === "cleaning" ? "#4fc3f7" : "#66bb6a",
      sections: info.length ? [{ info }] : [],
      rows: [[{ label: "Start", active: s.state === "cleaning", call: c("start") }, { label: "Pause", call: c("pause") },
        { label: "Dock", active: s.state === "returning", call: c("return_to_base") }],
        [{ label: "Locate", call: c("locate") }, { label: "More…", more: d.entity }]],
    };
  }
  if (kind === "car") {
    const l = ctx.st(d.lock);
    if (!l) return undefined;
    const level = num(ctx.st(d.level));
    const range = num(ctx.st(d.range));
    const where = ctx.st(d.tracker)?.state;
    const info: PopInfo[] = [];
    if (level !== undefined) info.push({ label: d.charging ? "Battery" : "Fuel", value: `${Math.round(level)}%`, bar: level / 100,
      color: level < 20 ? "#ef5350" : undefined, more: d.level });
    if (range !== undefined) info.push({ label: "Range", value: `${Math.round(range)} ${ctx.st(d.range)?.attributes.unit_of_measurement ?? "mi"}`, more: d.range });
    if (where && !BAD.has(where)) info.push({ label: "Where", value: where === "home" ? "Home" : where === "not_home" ? "Away" : where, more: d.tracker });
    return {
      title: name(ctx, d, d.lock), subtitle: l.state === "locked" ? "Locked" : cap(l.state), accent: l.state === "locked" ? "#66bb6a" : "#ef5350",
      sections: info.length ? [{ info }] : [],
      rows: [[{ label: "Lock", active: l.state === "locked", call: { domain: "lock", service: "lock", data: { entity_id: d.lock } } },
        { label: "Unlock", active: l.state === "unlocked", confirm: "Unlock the car?", call: { domain: "lock", service: "unlock", data: { entity_id: d.lock } } },
        { label: "More…", more: d.lock }]],
    };
  }
  return undefined;
}
