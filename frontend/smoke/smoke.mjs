// Playwright smoke test: load the dev harness in a real browser in each main state and fail on any page error,
// console error, or missing piece of UI. Run from frontend/: `npm run smoke` (build the bundle first).
// Uses Playwright's Chromium (`npx playwright install chromium`), or set SMOKE_CHANNEL=msedge / chrome to use an
// installed browser.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = normalize(join(fileURLToPath(import.meta.url), "../../.."));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".css": "text/css" };

const server = createServer(async (req, res) => {
  const path = normalize(join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname)));
  if (!path.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  try {
    const body = await readFile(path);
    res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/frontend/harness/index.html`;

// [name, query, selector that must exist (searched through shadow roots), optional text that must appear]
const CASES = [
  ["panel", "", "casita-plan-view svg", "people"],
  ["editor", "edit=1&sel=radar_living", "casita-plan-inspector", "Calibrate"],
  ["radar tools", "side=radar", ".side", "Coverage"],
  ["settings", "edit=1&side=settings", ".side", "Tracking"],
  ["lights tray", "edit=1&side=lights", ".side", null],
  ["calibration", "edit=1&cal=radar_living", ".steps", "Solve"],
  ["multi-select", "edit=1&multi=living_sofa,living_chair", ".multibar", null],
  ["measure", "edit=1&tool=measure", "casita-plan-view svg", null],
  ["layers", "layers=heatmap,analysis,raw,coverage", "casita-plan-view svg", null],
  ["metric", "edit=1&metric&sel=couch", "casita-plan-inspector", null],
  ["empty plan", "empty", ".welcome", "Upload"],
  ["card", "el=casita-plan-card&region=living", "casita-plan-view svg", null],
  ["spanish", "edit=1&lang=es", "casita-plan-view svg", "Guardar"],
  ["german onboarding", "empty&lang=de", ".welcome", "Bild hochladen"],
  ["catalogue", "catalog&layers=labels", "casita-plan-view svg", null],
  ["catalogue edit", "catalog&edit=1", "casita-plan-view svg", null],
  ["media popover", "tap=media:living_tv_player", ".pcard", "Pause"],
  ["cover popover", "tap=cover:living_blinds", ".pcard", "Tilt"],
  ["held, vacuum and pet tracks", "el=casita-plan-card&others", "casita-plan-view svg", "vacuum"],
  ["zone type inspector", "edit=1&sel=couch", "casita-plan-inspector", "seating"],
  ["fan ignore shortcut", "edit=1&sel=living_fan", "casita-plan-inspector", "Ignore radar under this fan"],
];

const browser = await chromium.launch(process.env.SMOKE_CHANNEL ? { channel: process.env.SMOKE_CHANNEL } : {});
let failed = 0;
for (const [name, query, selector, text] of CASES) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon/.test(m.location().url ?? "")) errors.push(`console: ${m.text()} ${m.location().url ?? ""}`); });
  try {
    await page.goto(`${base}?${query}`, { waitUntil: "load" });
    await page.waitForTimeout(1500);
    const err = await page.$("#err");
    if (err) errors.push(`harness: ${await err.textContent()}`);
    // Playwright CSS selectors pierce open shadow roots.
    if (!(await page.locator(selector).first().count())) errors.push(`missing ${selector}`);
    if (text && !(await page.getByText(text, { exact: false }).first().count())) errors.push(`missing text "${text}"`);
  } catch (e) {
    errors.push(String(e));
  }
  await page.close();
  if (errors.length) {
    failed++;
    console.log(`FAIL ${name}\n  ${errors.join("\n  ")}`);
  } else console.log(`ok   ${name}`);
}
await browser.close();
server.close();
if (failed) { console.log(`${failed} of ${CASES.length} failed`); process.exit(1); }
console.log(`all ${CASES.length} passed`);
