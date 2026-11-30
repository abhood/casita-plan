// Single bundle: the sidebar panel, the Lovelace card and the shared plan view (each define() is guarded).
import { ALARM_TYPES, APPLIANCE_TYPES, DEVICE_KINDS, READING_TYPES } from "./devices";
import { MODELS } from "./fixtures";
import { OBJECT_GROUPS, OBJECT_TYPES } from "./objects";
import "./plan-view";
import "./inspector";
import { OPENING_KINDS } from "./panel";
import "./card";

// The design library, for the dev harness's catalogue page and for anyone generating plans in the browser.
(window as any).casitaPlanLibrary = {
  fixtures: Object.values(MODELS).map((m) => ({ id: m.id, name: m.name, category: m.category, kind: m.kind, size: m.size })),
  objects: OBJECT_TYPES, objectGroups: OBJECT_GROUPS, openings: OPENING_KINDS, devices: DEVICE_KINDS,
  appliances: APPLIANCE_TYPES, readings: READING_TYPES, alarms: ALARM_TYPES,
};
