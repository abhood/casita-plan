// ?catalog: replace the demo floor with one item of everything in the design library, labelled, so new fixtures,
// doors, furniture and widgets can be checked at a glance (and by the smoke test).
export function buildCatalog(plan, states) {
  const lib = window.casitaPlanLibrary;
  const S = (state, attributes = {}) => ({ state, attributes });
  const f = { id: "main", name: "Catalogue", rooms: [], walls: [], openings: [], lights: [], sensors: [], zones: [], labels: [], devices: [], objects: [] };
  let n = 0;
  const id = (p) => `${p}_${++n}`;
  const label = (text, x, y, size = 0.42) => f.labels.push({ id: id("l"), text, at: [x, y], size });
  const title = (text, y) => label(text, 2, y, 0.9);
  let y = 2;

  // ------------------------------------------------ lights, fans, cameras
  Object.assign(states, {
    "light.cat_on": { state: "on", attributes: { brightness: 220, color_temp_kelvin: 2700 } },
    "light.cat_off": S("off"), "fan.cat": S("on", { percentage: 66, percentage_step: 33.333333 }),
  });
  const cats = [...new Set(lib.fixtures.map((m) => m.category))];
  for (const cat of cats) {
    title(cat, y); y += 1.6;
    let x = 2, rowH = 0;
    for (const [i, m] of lib.fixtures.filter((q) => q.category === cat).entries()) {
      const big = m.kind === "fan" ? Math.max(4.4, m.size + 0.6) : m.kind === "path" ? 4.4 : Math.max(3.4, Math.min(8, m.size + 1.6));
      if (x + big > 62) { x = 2; y += rowH + 1.4; rowH = 0; }
      const cx = x + big / 2, cy = y + big / 2;
      const ent = i % 3 === 2 ? "light.cat_off" : "light.cat_on";
      if (m.kind === "camera") {
        f.sensors.push({ id: id("cam"), kind: "camera", at: [cx, cy], heading: 180, fov: 90, look: m.id, entity: "camera.front_door" });
      } else if (m.kind === "path") {
        f.lights.push({ id: id("lt"), style: "string", model: m.id, entity: ent, path: [[cx - 1.8, cy], [cx, cy + 0.7], [cx + 1.8, cy]] });
      } else {
        f.lights.push({ id: id("lt"), style: "bulb", model: m.id, at: [cx, cy], entity: ent, ...(m.kind === "fan" ? { fan: "fan.cat" } : {}) });
      }
      label(m.name, cx, y + big + 0.25);
      x += big + 0.8; rowH = Math.max(rowH, big);
    }
    y += rowH + 2.2;
  }

  // ------------------------------------------------ doors and windows: closed (top) and open (bottom)
  Object.assign(states, { "binary_sensor.cat_closed": S("off"), "binary_sensor.cat_open": S("on") });
  title("Doors and windows (closed / open)", y); y += 1.8;
  {
    let x = 2;
    for (const k of lib.openings) {
      for (const [row, ent] of [[0, "binary_sensor.cat_closed"], [1, "binary_sensor.cat_open"]]) {
        const wy = y + 1.2 + row * 5;
        const a = [x, wy], b = [x + 3.4, wy];
        f.walls.push({ id: id("w"), a: [x - 0.8, wy], b: [x + 4.2, wy], thickness: 0.4 });
        const o = { id: id("o"), kind: k, a, b, entity: ent };
        if (["door", "double_door", "french_door", "dutch_door", "gate", "casement"].includes(k)) { o.hinge = a; o.swing_to = [x, wy + 3.4]; }
        f.openings.push(o);
      }
      label(k.replace(/_/g, " "), x + 1.7, y + 11);
      x += 5.8;
      if (x > 60) { x = 2; y += 12.5; }
    }
    y += 13.5;
  }

  // ------------------------------------------------ furniture, by group
  for (const [group, keys] of lib.objectGroups) {
    title(`Furniture: ${group}`, y); y += 1.6;
    let x = 2, rowH = 0;
    for (const k of keys) {
      const [name, w, d] = lib.objects[k];
      const bw = Math.max(w, 2.5), bd = Math.max(d, 2);
      if (x + bw > 62) { x = 2; y += rowH + 1.6; rowH = 0; }
      f.objects.push({ id: id("ob"), type: k, at: [x + bw / 2, y + bd / 2], rotate: 0 });
      label(name, x + bw / 2, y + bd + 0.45);
      x += bw + 1.6; rowH = Math.max(rowH, bd);
    }
    y += rowH + 2.4;
  }

  // ------------------------------------------------ device widgets
  Object.assign(states, {
    "media_player.cat_tv": S("playing", { device_class: "tv", media_title: "Nature documentary", volume_level: 0.3, friendly_name: "Living TV",
      source_list: ["HDMI 1", "Streaming"], source: "Streaming" }),
    "media_player.cat_speaker": S("paused", { media_title: "Morning playlist", media_artist: "Various", volume_level: 0.2 }),
    "sensor.cat_temp": S("71.2", { unit_of_measurement: "°F", device_class: "temperature" }),
    "sensor.cat_hum": S("64", { unit_of_measurement: "%", device_class: "humidity" }),
    "sensor.cat_co2": S("1620", { unit_of_measurement: "ppm", device_class: "carbon_dioxide" }),
    "sensor.cat_pm": S("8", { unit_of_measurement: "µg/m³", device_class: "pm25" }),
    "sensor.cat_lux": S("340", { unit_of_measurement: "lx", device_class: "illuminance" }),
    "sensor.cat_power": S("1520", { unit_of_measurement: "W", device_class: "power" }),
    "sensor.cat_batt": S("12", { unit_of_measurement: "%", device_class: "battery" }),
    "binary_sensor.cat_alarm_off": S("off"), "binary_sensor.cat_alarm_on": S("on"),
    "cover.cat_blind": S("open", { current_position: 40, current_tilt_position: 50 }), "cover.cat_curtain": S("closing", { current_position: 30 }),
    "binary_sensor.cat_run": S("on"), "sensor.cat_progress": S("55", { unit_of_measurement: "%" }),
  });
  title("Device widgets", y); y += 2;
  plan.catalogDevices = [0, y - 3, 64, 0];
  const dev = (kind, x, yy, extra, cap) => { f.devices.push({ id: id("d"), kind, at: [x, yy], ...extra }); label(cap, x, yy + 1.1); };
  let x = 3;
  const next = (w = 3.6) => { if (x + w > 62) { x = 3; y += 3.2; } const cx = x + w / 2 - 1.8; x += w; return cx; };
  dev("media", next(4), y, { entity: "media_player.cat_tv" }, "media (tv, playing)");
  dev("media", next(4), y, { entity: "media_player.cat_speaker", media_type: "speaker" }, "media (speaker, paused)");
  for (const [e, t] of [["sensor.cat_temp", "temperature"], ["sensor.cat_hum", "humidity"], ["sensor.cat_co2", "co2"], ["sensor.cat_pm", "pm2.5"],
    ["sensor.cat_lux", "illuminance"], ["sensor.cat_power", "power"], ["sensor.cat_batt", "battery"]]) dev("reading", next(), y, { entity: e, sensor_type: "auto" }, `reading: ${t}`);
  for (const [i, a] of lib.alarms.entries()) dev("alarm", next(2.6), y, { alarm_type: a, entity: i % 3 === 1 ? "binary_sensor.cat_alarm_on" : "binary_sensor.cat_alarm_off" }, `alarm: ${a}`);
  dev("cover", next(4.5), y, { entity: "cover.cat_blind", length: 3.5, cover_type: "blind" }, "cover: blind 40%");
  dev("cover", next(4.5), y, { entity: "cover.cat_curtain", length: 3.5, cover_type: "curtain" }, "cover: curtain");
  x = 3; y += 3.4;
  for (const a of lib.appliances.filter((q) => q !== "printer")) dev("appliance", next(3), y, { type: a, running: "binary_sensor.cat_run", progress: "sensor.cat_progress" }, a.replace(/_/g, " "));
  y += 3;

  plan.catalogDevices[3] = y;
  plan.floors[0] = { ...f, extent: [0, 0, 64, y] };
  delete plan.background;
  return plan;
}
