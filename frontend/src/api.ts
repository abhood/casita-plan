import type { CoverageMap, DiscoveredRadar, Hass, Heatmap, PlanDoc, PoseFit, Pt, Sensor, TrackPayload } from "./types";

export async function getPlan(hass: Hass): Promise<{ plan: PlanDoc; can_edit: boolean }> {
  return hass.callWS({ type: "casita_plan/plan/get" });
}

export async function savePlan(hass: Hass, plan: PlanDoc, baseRevision: number): Promise<{ revision: number }> {
  return hass.callWS({ type: "casita_plan/plan/save", plan, base_revision: baseRevision });
}

export function subscribePlan(hass: Hass, cb: (plan: PlanDoc) => void) {
  return hass.connection.subscribeMessage<{ plan: PlanDoc }>((m) => cb(m.plan), { type: "casita_plan/plan/subscribe" });
}

export function subscribeTracks(hass: Hass, cb: (p: TrackPayload) => void) {
  return hass.connection.subscribeMessage<TrackPayload>(cb, { type: "casita_plan/tracks/subscribe" });
}

const signed = new Map<string, { url: string; at: number }>();
export async function assetUrl(hass: Hass, name: string): Promise<string> {
  const hit = signed.get(name);
  if (hit && Date.now() - hit.at < 6 * 3600e3) return hit.url;
  const r = await hass.callWS<{ path: string }>({ type: "auth/sign_path", path: `/api/casita_plan/asset/${name}`, expires: 86400 });
  signed.set(name, { url: r.path, at: Date.now() });
  return r.path;
}

/** Drop a cached signed URL. Home Assistant's signing key changes on every restart, so a cached URL can stop
 *  working long before it expires; the views call this when the background fails to load, then sign again. */
export function forgetAssetUrl(name: string): void {
  signed.delete(name);
}

export function fireMoreInfo(node: HTMLElement, entityId: string) {
  node.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
}

// ---------------------------------------------------------------------------------------------- radar tools
export const discoverRadars = (hass: Hass) =>
  hass.callWS<{ radars: DiscoveredRadar[] }>({ type: "casita_plan/radars/discover" }).then((r) => r.radars);

/** pairs: [[x_mm, y_mm] seen by the radar, [x_ft, y_ft] where that spot is on the plan] */
export const solvePose = (hass: Hass, pairs: [Pt, Pt][], mirror?: boolean | null, mount?: Pt | null) =>
  hass.callWS<PoseFit>({ type: "casita_plan/calibrate/solve", pairs, mirror: mirror ?? null, mount: mount ?? null });

export const coverageMap = (hass: Hass, floor?: string, step = 1) =>
  hass.callWS<CoverageMap>({ type: "casita_plan/coverage", ...(floor ? { floor } : {}), step });

export const suggestCoverage = (hass: Hass, sensor: Sensor, floor?: string) =>
  hass.callWS<{ rooms: string[] }>({ type: "casita_plan/coverage/suggest", sensor, ...(floor ? { floor } : {}) }).then((r) => r.rooms);

export const heatmap = (hass: Hass, floor?: string) => hass.callWS<Heatmap>({ type: "casita_plan/heatmap", ...(floor ? { floor } : {}) });

export const learnStart = (hass: Hass, duration: number) => hass.callWS({ type: "casita_plan/learn/start", duration });
export const learnStop = (hass: Hass, minCount = 5) =>
  hass.callWS<{ suggestions: { polygon: Pt[]; hits: number; floor: string }[] }>({ type: "casita_plan/learn/stop", min_count: minCount })
    .then((r) => r.suggestions);

/** Ignore-zone suggestions from tracks that sat in one spot for a long time without ever walking in. */
export const ghosts = (hass: Hass) =>
  hass.callWS<{ suggestions: { polygon: Pt[]; floor: string; room?: string; minutes: number }[] }>({ type: "casita_plan/ghosts" })
    .then((r) => r.suggestions);

export const recordStart = (hass: Hass, duration: number) =>
  hass.callWS<{ file: string }>({ type: "casita_plan/record/start", duration }).then((r) => r.file);
export const recordStop = (hass: Hass) => hass.callWS<{ file: string | null }>({ type: "casita_plan/record/stop" }).then((r) => r.file);

export async function uploadAsset(hass: Hass, file: File): Promise<string> {
  const data = await new Promise<string>((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result));
    r.onerror = () => bad(r.error);
    r.readAsDataURL(file);
  });
  const res = await hass.callWS<{ name: string }>({ type: "casita_plan/assets/upload", name: file.name, data });
  signed.delete(res.name);
  return res.name;
}
