export type Pt = [number, number];

export interface Room { id: string; name?: string; area?: string; polygon: Pt[]; label_at?: Pt; managed_by?: string }
export interface Wall { id: string; a: Pt; b: Pt; thickness: number; exterior?: boolean; style?: string; managed_by?: string }
export interface Opening {
  id: string; kind: "door" | "window" | "slider" | "garage_door" | "opening" | "barn_door";
  a: Pt; b: Pt; entity?: string; lock?: string; hinge?: Pt; swing_to?: Pt; cut?: boolean; managed_by?: string;
}
export interface Light {
  id: string; style: string; at?: Pt; path?: Pt[]; entity?: string; fan?: string; size?: number; symbol?: string;
  name?: string; managed_by?: string;
  /** fixture library look (see fixtures.ts): model id, finish, glass, rotation and model parameters (arms, bulbs, blades, ...) */
  model?: string; finish?: string; glass?: string; rotate?: number; [param: string]: unknown;
}
export interface Sensor {
  id: string; kind: string; at: Pt; heading?: number; fov?: number; range?: number; height?: number; mirror?: boolean;
  entity?: string; device?: string; coverage?: string[]; rooms?: string[]; status?: string; model?: string; hidden?: boolean;
  position?: string; name?: string; managed_by?: string; entity_prefix?: string; finish?: string;
}
export interface Zone { id: string; kind: "zone" | "ignore"; name?: string; polygon: Pt[]; managed_by?: string }
export interface Label { id: string; text: string; at: Pt; size?: number; managed_by?: string }
/** Live widgets: thermostats, vacuums, energy panels, cars, appliance status badges (see devices.ts). */
export interface Device {
  id: string; kind: "thermostat" | "vacuum" | "energy" | "car" | "appliance"; at: Pt; name?: string; rotate?: number; size?: number;
  variant?: "simple" | "full" | "minisplit" | "hot_tub"; entity?: string;     // hot_tub: a thermostat drawn as the hot tub panel
  navigate?: string;                                                                   // tap opens this dashboard path instead of more-info
  heating?: string; status?: string; soak?: string; cancel?: string; jets?: string; lights?: string;   // hot tub
  battery?: string; error?: string; warning?: string;                                  // vacuum / appliance alerts
  type?: string; running?: string; progress?: string; remaining?: string;              // appliance
  label?: string;                                                                      // printer: text on the lid when idle
  min_power?: number;                                                                  // appliance: running = power sensor >= this many W
  power?: string; energy?: string; cost?: string; period?: string; circuits?: string[]; max_power?: number; top?: number;   // energy
  lock?: string; level?: string; range?: string; tracker?: string; charging?: string; footprint?: [number, number];        // car
  managed_by?: string;
}
export interface PlanObject { id: string; type: string; at: Pt; rotate?: number; managed_by?: string; [k: string]: unknown }

export interface Floor {
  id: string; name?: string; extent: [number, number, number, number];
  rooms: Room[]; walls: Wall[]; openings: Opening[]; lights: Light[]; objects: PlanObject[]; sensors: Sensor[];
  zones: Zone[]; labels: Label[]; devices?: Device[];
}
export interface PlanDoc {
  version: number; revision: number; units: string; floors: Floor[];
  background?: { image: string; extent: [number, number, number, number] };
  unplaced?: { lights?: string[] };
  [k: string]: unknown;
}

export type Collection = "rooms" | "walls" | "openings" | "lights" | "objects" | "sensors" | "zones" | "labels" | "devices";
export const COLLECTIONS: Collection[] = ["rooms", "walls", "openings", "lights", "objects", "sensors", "zones", "labels", "devices"];

export interface Track {
  id: number; x: number; y: number; vx: number; vy: number; room?: string | null; zones: string[];
  confirmed: boolean; sources: string[]; age: number; stale: number;
}
export interface RawPoint { sensor: string; n: number; x: number; y: number; speed: number }
export interface TrackPayload { ts: number; tracks: Track[]; raw: RawPoint[]; present_rooms?: string[] }

export interface HassEntity { entity_id: string; state: string; attributes: Record<string, any>; last_changed: string }
export interface Hass {
  states: Record<string, HassEntity>;
  user?: { is_admin: boolean };
  themes?: { darkMode?: boolean };
  config?: { unit_system?: { temperature?: string } };
  callWS<T>(msg: Record<string, unknown>): Promise<T>;
  callService(domain: string, service: string, data?: Record<string, unknown>): Promise<unknown>;
  connection: {
    subscribeMessage<T>(cb: (msg: T) => void, msg: Record<string, unknown>): Promise<() => Promise<void>>;
  };
}

export type LayerKey = "background" | "rooms" | "walls" | "openings" | "lights" | "sensors" | "coverage" | "cameras" |
  "zones" | "tracks" | "raw" | "labels" | "devices";
export const DEFAULT_LAYERS: Record<LayerKey, boolean> = {
  background: true, rooms: true, walls: true, openings: true, lights: true, sensors: true, coverage: false, cameras: true,
  zones: true, tracks: true, raw: false, labels: false, devices: true,
};
