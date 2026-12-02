export type Pt = [number, number];

export interface Room { id: string; name?: string; area?: string; polygon: Pt[]; label_at?: Pt; managed_by?: string }
export interface Wall { id: string; a: Pt; b: Pt; thickness: number; exterior?: boolean; style?: string; managed_by?: string }
export interface Opening {
  id: string; kind: "door" | "double_door" | "french_door" | "pocket_door" | "bifold" | "bypass" | "barn_door" | "dutch_door" | "gate" | "window" | "casement" | "bay_window" | "slider" | "garage_door" | "opening";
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
export interface Zone {
  id: string; kind: "zone" | "ignore"; name?: string; polygon: Pt[]; managed_by?: string;
  hold_s?: number; min_dwell_s?: number; active_when?: string; active_state?: string;
  /** still-person hold: seating | bed | workstation | bath (see ZONE_TYPES in planlib/tracking.py) */
  type?: "seating" | "bed" | "workstation" | "bath"; hold_max_s?: number; hold_when?: string; hold_state?: string;
}
export interface Label { id: string; text: string; at: Pt; size?: number; managed_by?: string }
/** Live widgets: thermostats, vacuums, energy panels, cars, appliance status badges (see devices.ts). */
export interface Device {
  id: string; kind: "thermostat" | "vacuum" | "energy" | "car" | "appliance" | "media" | "reading" | "alarm" | "cover"; at: Pt; name?: string; rotate?: number; size?: number;
  variant?: "simple" | "full" | "minisplit" | "hot_tub"; entity?: string;     // hot_tub: a thermostat drawn as the hot tub panel
  navigate?: string;                                                                   // tap opens this dashboard path instead of more-info
  heating?: string; status?: string; soak?: string; cancel?: string; jets?: string; lights?: string;   // hot tub
  battery?: string; error?: string; warning?: string;                                  // vacuum / appliance alerts
  dock?: Pt;                                                                           // vacuum: where it docks (radar)
  type?: string; running?: string; progress?: string; remaining?: string;              // appliance
  label?: string;                                                                      // printer: text on the lid when idle
  min_power?: number;                                                                  // appliance: running = power sensor >= this many W
  power?: string; energy?: string; cost?: string; period?: string; circuits?: string[]; max_power?: number; top?: number;   // energy
  lock?: string; level?: string; range?: string; tracker?: string; charging?: string; footprint?: [number, number];        // car
  media_type?: "auto" | "tv" | "speaker"; hide_off?: boolean;                          // media player
  sensor_type?: string; warn_above?: number; alarm_above?: number; warn_below?: number; alarm_below?: number;   // reading
  alarm_type?: string; hide_ok?: boolean;                                              // alarm (battery: low-battery badge)
  length?: number; cover_type?: "blind" | "curtain";                                   // cover
  managed_by?: string;
}
export interface PlanObject {
  id: string; type: string; at: Pt; rotate?: number; w?: number; d?: number; text?: string; polygon?: Pt[];
  color?: string; managed_by?: string; [k: string]: unknown;
}

export interface Floor {
  id: string; name?: string; extent: [number, number, number, number];
  rooms: Room[]; walls: Wall[]; openings: Opening[]; lights: Light[]; objects: PlanObject[]; sensors: Sensor[];
  zones: Zone[]; labels: Label[]; devices?: Device[];
}
export interface PlanDoc {
  version: number; revision: number; units: string; floors: Floor[];
  background?: { image: string; extent: [number, number, number, number] };
  unplaced?: { lights?: string[] };
  display_units?: "ft" | "m";
  tracking?: Record<string, number | string | boolean>;
  people?: Person[];
  [k: string]: unknown;
}

export interface Person { name: string; entity: string }

export type Collection = "rooms" | "walls" | "openings" | "lights" | "objects" | "sensors" | "zones" | "labels" | "devices";
export const COLLECTIONS: Collection[] = ["rooms", "walls", "openings", "lights", "objects", "sensors", "zones", "labels", "devices"];

export interface Track {
  id: number; x: number; y: number; vx: number; vy: number; room?: string | null; zones: string[];
  confirmed: boolean; sources: string[]; age: number; stale: number; name?: string; floor?: string;
  kind?: "vacuum" | "pet"; held?: string;
}
export interface RawPoint { sensor: string; n: number; x: number; y: number; speed: number }
export interface RadarHealth { source: "frames" | "entities" | "none"; age: number | null; rate: number; targets: number; link: string | null }
export interface LearnStatus { active: boolean; remaining: number; points: number }
export interface TrackPayload {
  ts: number; tracks: Track[]; raw: RawPoint[]; present_rooms?: string[];
  health?: Record<string, RadarHealth>; learning?: LearnStatus | null; recording?: string | null;
}
export interface Heatmap { cell: number; cells: [number, number, number][]; max: number; total: number }
export interface CoverageMap {
  step: number; cells: [number, number, number][];
  rooms: Record<string, { covered: number; overlap: number; radars: string[]; area_ft2: number }>;
}
export interface DiscoveredRadar {
  prefix: string; device: string; name: string; manufacturer?: string | null; model?: string | null; area?: string | null;
  in_plan?: string | null; frames: boolean; available: boolean;
}
export interface PoseFit { at: Pt; heading: number; mirror: boolean; rms_ft: number; max_ft: number; residuals: number[] }

export interface HassEntity { entity_id: string; state: string; attributes: Record<string, any>; last_changed: string }
export interface Hass {
  states: Record<string, HassEntity>;
  user?: { is_admin: boolean };
  themes?: { darkMode?: boolean };
  config?: { unit_system?: { temperature?: string; length?: string } };
  language?: string;
  callWS<T>(msg: Record<string, unknown>): Promise<T>;
  callService(domain: string, service: string, data?: Record<string, unknown>): Promise<unknown>;
  connection: {
    subscribeMessage<T>(cb: (msg: T) => void, msg: Record<string, unknown>): Promise<() => Promise<void>>;
  };
}

export type LayerKey = "background" | "rooms" | "walls" | "openings" | "lights" | "sensors" | "coverage" | "cameras" |
  "zones" | "tracks" | "raw" | "labels" | "devices" | "objects" | "heatmap" | "analysis";
export const DEFAULT_LAYERS: Record<LayerKey, boolean> = {
  background: true, rooms: true, walls: true, openings: true, lights: true, sensors: true, coverage: false, cameras: true,
  zones: true, tracks: true, raw: false, labels: false, devices: true, objects: true, heatmap: false, analysis: false,
};
