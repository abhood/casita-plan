import type { Hass, PlanDoc, TrackPayload } from "./types";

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

export function fireMoreInfo(node: HTMLElement, entityId: string) {
  node.dispatchEvent(new CustomEvent("hass-more-info", { detail: { entityId }, bubbles: true, composed: true }));
}
