import { LitElement, css, html, nothing } from "lit";
import { peopleCount, setLanguage } from "./i18n";
import { assetUrl, forgetAssetUrl, getPlan, subscribePlan, subscribeTracks } from "./api";
import "./plan-view";
import type { Hass, LayerKey, PlanDoc, Pt, TrackPayload } from "./types";
import { DEFAULT_LAYERS } from "./types";

interface CardConfig {
  type: string;
  title?: string;
  /** room id(s) to frame, or [x0, y0, x1, y1] in feet */
  region?: string | string[] | [number, number, number, number];
  padding?: number;
  height?: string;
  layers?: Partial<Record<LayerKey, boolean>>;
  show_people_count?: boolean;
  /** floor id to show (default: the first floor) */
  floor?: string;
  /** card background behind the plan (any CSS colour), e.g. "var(--card-background-color)" or "transparent" */
  background?: string;
}

/** Lovelace card: `type: custom:casita-plan-card`. View-only; tap lights to toggle, long-press for more-info. */
export class CasitaPlanCard extends LitElement {
  static properties = { hass: { attribute: false }, _cfg: { state: true }, _plan: { state: true }, _tracks: { state: true }, _bg: { state: true } };
  hass!: Hass;
  private _cfg!: CardConfig;
  private _plan?: PlanDoc;
  private _tracks: TrackPayload = { ts: 0, tracks: [], raw: [] };
  private _bg?: string;
  private unsubs: Array<() => void> = [];
  private _connected = false;
  /** after a failed connect, wait before retrying (doubles up to a minute) instead of retrying on every hass update */
  private _retryAt = 0;
  private _retryMs = 2000;

  static getStubConfig() { return { region: "living", height: "420px" }; }
  setConfig(c: CardConfig) { if (!c) throw new Error("invalid config"); this._cfg = c; }
  getCardSize() { return 6; }
  getGridOptions() { return { columns: 12, rows: 6, min_rows: 3 }; }

  connectedCallback(): void { super.connectedCallback(); if (this.hass && !this._connected) this.connect(); }
  disconnectedCallback(): void { super.disconnectedCallback(); this.unsubs.forEach((u) => u()); this.unsubs = []; this._connected = false; }
  protected updated(): void { if (this.hass && !this._connected && this.isConnected && Date.now() >= this._retryAt) this.connect(); }

  private _bgKey?: string;
  private _bgRetryAt = 0;
  /** Re-sign the background once its URL stops working (at most every 30 s, so a missing file does not loop). */
  private bgError = (): void => {
    const key = this._bgKey;
    if (!key || !this.hass || Date.now() < this._bgRetryAt) return;
    this._bgRetryAt = Date.now() + 30000;
    forgetAssetUrl(key);
    assetUrl(this.hass, key).then((u) => { if (this._bgKey === key) this._bg = u; }).catch(() => undefined);
  };

  private async connect(): Promise<void> {
    this._connected = true;
    try {
      this._plan = (await getPlan(this.hass)).plan;
      const fl: any = this._plan.floors.find((f) => f.id === this._cfg.floor);
      const bgImg = fl?.background?.image ?? (!fl || fl === this._plan.floors[0] ? this._plan.background?.image : undefined);
      this._bgKey = bgImg;
      if (bgImg && this.layers().background) this._bg = await assetUrl(this.hass, bgImg).catch(() => undefined);
      const u1 = await subscribeTracks(this.hass, (p) => (this._tracks = p));
      this.unsubs.push(() => void u1());
      const u2 = await subscribePlan(this.hass, (p) => (this._plan = p));
      this.unsubs.push(() => void u2());
      this._retryMs = 2000;
    } catch (e) {
      this._connected = false;
      this.unsubs.forEach((u) => u()); this.unsubs = [];
      this._retryAt = Date.now() + this._retryMs; this._retryMs = Math.min(60000, this._retryMs * 2);
      setTimeout(() => this.requestUpdate(), this._retryAt - Date.now() + 50);
      console.warn("casita-plan-card", e);
    }
  }

  private layers(): Record<LayerKey, boolean> {
    return { ...DEFAULT_LAYERS, ...(this._cfg?.layers ?? {}) };
  }

  private region(): [number, number, number, number] | undefined {
    const r = this._cfg?.region;
    if (!r || !this._plan) return undefined;
    if (Array.isArray(r) && typeof r[0] === "number") return r as [number, number, number, number];
    const ids = Array.isArray(r) ? (r as string[]) : [r as string];
    const floor = this._plan.floors.find((f) => f.id === this._cfg.floor) ?? this._plan.floors[0];
    const pts: Pt[] = floor.rooms.filter((x) => ids.includes(x.id)).flatMap((x) => x.polygon);
    if (!pts.length) return undefined;
    const pad = this._cfg.padding ?? 1;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
  }

  protected render() {
    setLanguage(this.hass);
    if (!this._cfg) return nothing;
    const fid = this._plan?.floors.find((f) => f.id === this._cfg.floor)?.id ?? this._plan?.floors[0]?.id;
    const people = this._tracks.tracks.filter((t) => t.confirmed && !t.kind && (!t.floor || t.floor === fid)).length;
    const bgStyle = this._cfg.background ? `--casita-plan-bg:${this._cfg.background};` : "";
    return html`<ha-card .header=${this._cfg.title}>
      <div class="wrap" style=${`height:${this._cfg.height ?? "420px"};${bgStyle}`}>
        <casita-plan-view .hass=${this.hass} .plan=${this._plan} .tracks=${this._tracks} .layers=${this.layers()} .bgUrl=${this._bg}
          @casita-bg-error=${this.bgError}
          .region=${this.region()} .floorId=${fid}></casita-plan-view>
        ${this._cfg.show_people_count !== false && people ? html`<div class="count">${peopleCount(people)}</div>` : nothing}
      </div>
    </ha-card>`;
  }

  static styles = css`
    ha-card { overflow: hidden; }
    .wrap { position: relative; }
    .count { position: absolute; left: 10px; bottom: 8px; background: rgba(0, 0, 0, 0.55); color: #fff; font-size: 12px; padding: 2px 8px; border-radius: 10px; }
  `;
}
if (!customElements.get("casita-plan-card")) customElements.define("casita-plan-card", CasitaPlanCard);

(window as any).customCards = (window as any).customCards || [];
(window as any).customCards.push({ type: "casita-plan-card", name: "Casita Plan", description: "Live floor plan with lights, doors and people tracking", preview: false });
