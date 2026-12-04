// Terrain check: the Dimensional Map, in system Chrome against the committed build.
//
//   node scripts/terrain-check.mjs                 checks plus screenshots
//   node scripts/terrain-check.mjs --out /some/dir where the PNGs go (default e2e-output/terrain)
//   node scripts/terrain-check.mjs --only toggle   one section: dimensional, toggle, scenarios, phone, fallback, detail, occlusion, perf, sizes
//   node scripts/terrain-check.mjs --origin http://127.0.0.1:5173   against a running dev server instead
//
// It proves the things a picture cannot: that a place on the mountain is where a click on it lands in both
// map views, that the map can be switched and the field view is left alone, that all four scenarios open
// on it, and that the game does not need it. It also takes the same view in both modes for comparison and
// times the terrain renderer. Like the other checks it reads only window.__powderhounds and drives the
// game with real mouse and keyboard input.

import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = resolve(here, '..', '..');

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const OUT = resolve(arg('out', join(here, '..', 'e2e-output', 'terrain')));
const ONLY = arg('only', null);
const ORIGIN = arg('origin', null);
const CHROME = process.env.CHROME ?? '/usr/local/bin/google-chrome';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const CHROME_ARGS = ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

const ZONES = {
  'north-bowl': { name: 'North Bowl', pos: { x: 1180, y: 1080 } },
  'kestrel-chutes': { name: 'Kestrel Chutes', pos: { x: 2520, y: 960 } },
  'spruce-glades': { name: 'Spruce Glades', pos: { x: 2590, y: 2800 } },
  hourglass: { name: 'Hourglass Gully', pos: { x: 400, y: 1010 } },
};
const LANDMARKS = {
  'base-lodge': { name: 'Base Lodge', pos: { x: 1450, y: 4500 } },
  'patrol-hut': { name: 'Patrol Hut', pos: { x: 960, y: 4330 } },
  'aid-station': { name: 'Base Aid Station', pos: { x: 1930, y: 4460 } },
  'spruce-line': { name: 'Spruce Line', pos: { x: 1320, y: 2262 } },
  'timberline-cache': { name: 'Timberline Cache', pos: { x: 2360, y: 1940 } },
  'summit-station': { name: 'Summit Station', pos: { x: 1790, y: 800 } },
  'ridge-cannon': { name: 'Ridge Cannon', pos: { x: 1960, y: 716 } },
  'bowl-shoulder': { name: 'Bowl Shoulder', pos: { x: 1200, y: 540 } },
  'kestrel-notch': { name: 'Kestrel Notch', pos: { x: 2400, y: 470 } },
  'glades-gate': { name: 'Glades Gate', pos: { x: 2470, y: 2220 } },
  'bowl-gate': { name: 'Bowl Gate', pos: { x: 1290, y: 1700 } },
  'bowl-bench': { name: 'Bowl Bench', pos: { x: 990, y: 1790 } },
  'bench-lz': { name: 'Bench Landing Zone', pos: { x: 960, y: 1935 } },
  'rope-gate': { name: 'Rope Gate', pos: { x: 660, y: 1335 } },
  'hourglass-toe': { name: 'Hourglass Toe', pos: { x: 640, y: 2250 } },
};
const SCENARIOS = [
  { seed: 'STORMLINE-0412', tour: false },
  { seed: 'CLEARING-0907', tour: false },
  { seed: 'KESTREL-TOUR-0601', tour: true },
  { seed: 'HOURGLASS-TOUR-0801', tour: true },
];
/** The slice the Dimensional Map was first proved on: Summit Station, North Bowl, Hourglass Gully, the Rope Gate and the forest below Spruce Line. */
const SLICE = { x: 1000, y: 1500 };

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

async function serveRepo() {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let file = normalize(join(repoRoot, path));
      if (!file.startsWith(repoRoot)) throw new Error('outside root');
      if (path.endsWith('/')) file = join(file, 'index.html');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

const results = [];
const report = { performance: {}, shots: [] };
function ok(condition, label, detail = '') {
  results.push({ pass: !!condition, label, detail });
  console.log(`  ${condition ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  return !!condition;
}

class Session {
  constructor(page, errors) {
    this.page = page;
    this.errors = errors;
  }
  state() {
    return this.page.evaluate(() => window.__powderhounds.state);
  }
  camera() {
    return this.page.evaluate(() => ({ ...window.__powderhounds.camera }));
  }
  map() {
    return this.page.evaluate(() => ({ ...window.__powderhounds.map }));
  }
  controls() {
    return this.page.evaluate(() => window.__powderhounds.controls);
  }
  project(pos) {
    return this.page.evaluate((p) => window.__powderhounds.project(p), pos);
  }
  unproject(point) {
    return this.page.evaluate((p) => window.__powderhounds.unproject(p), point);
  }
  labels() {
    return this.page.evaluate(() => window.__powderhounds.labelBoxes());
  }
  fit() {
    return this.page.evaluate(() => window.__powderhounds.fit());
  }
  terrainCanvas() {
    return this.page.evaluate(() => {
      const c = document.querySelector('#game canvas.terrain3d');
      if (!c) return null;
      const game = document.querySelector('#game canvas:not(.terrain3d)');
      const order = c.compareDocumentPosition(game) & Node.DOCUMENT_POSITION_FOLLOWING ? 'under' : 'over';
      return { visible: getComputedStyle(c).visibility === 'visible', width: c.width, height: c.height, order, pointer: getComputedStyle(c).pointerEvents };
    });
  }
  onCanvas(point) {
    return this.page.evaluate(({ x, y }) => x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight && document.elementFromPoint(x, y)?.tagName === 'CANVAS', point);
  }
  /**
   * Wait until the camera has held still. Without graphics hardware one frame of the Dimensional Map can
   * take most of a second, so "still" is several samples wider apart than a frame.
   */
  async settle() {
    let last = await this.camera();
    let still = 0;
    for (let i = 0; i < 120; i++) {
      await sleep(260);
      const next = await this.camera();
      const same = Math.abs(next.zoom - last.zoom) < 1e-5 && Math.abs(next.x - last.x) < 0.01 && Math.abs(next.y - last.y) < 0.01 && Math.abs(next.tilt - last.tilt) < 1e-4 && Math.abs(next.blend - last.blend) < 1e-4;
      still = same ? still + 1 : 0;
      last = next;
      if (still >= 4) return next;
    }
    return last;
  }
  async setView(view) {
    const now = await this.page.evaluate(() => window.__powderhounds.view);
    if (now !== view) await this.page.keyboard.press('m');
    await this.page.waitForFunction((v) => window.__powderhounds.view === v && Math.abs(window.__powderhounds.camera.blend - (v === 'ops' ? 1 : 0)) < 0.01, view, { timeout: 60000 });
    return this.settle();
  }
  /** Wait for the map to finish turning to a mode. */
  async mode(mode) {
    await this.page.waitForFunction((m) => window.__powderhounds.map.mode === m && Math.abs(window.__powderhounds.camera.tilt - (m === 'dimensional' ? 1 : 0)) < 1e-3, mode, { timeout: 90000 });
    return this.settle();
  }
  async clickWorld(pos, button = 'left') {
    const p = await this.project(pos);
    if (!(await this.onCanvas(p))) throw new Error(`World point ${Math.round(pos.x)},${Math.round(pos.y)} is not clickable at ${Math.round(p.x)},${Math.round(p.y)}`);
    await this.page.mouse.click(p.x, p.y, { button });
    await sleep(350);
    return p;
  }
  async tapWorld(pos) {
    const p = await this.project(pos);
    if (!(await this.onCanvas(p))) throw new Error(`World point ${Math.round(pos.x)},${Math.round(pos.y)} cannot be tapped at ${Math.round(p.x)},${Math.round(p.y)}`);
    await this.page.touchscreen.tap(p.x, p.y);
    await sleep(350);
    return p;
  }
  /** Every control of the HUD that is on screen, by name, with its box. */
  targets() {
    return this.page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('#hud [data-act]')) {
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (r.width < 1 || r.height < 1 || style.visibility === 'hidden' || style.display === 'none') continue;
        if (el.closest('.panel__scroll, .radio__list')) continue;
        out.push({ name: `${el.dataset.act}${el.dataset.dir ? `:${el.dataset.dir}` : ''}${el.dataset.id ? `:${el.dataset.id}` : ''}`, x: r.left, y: r.top, w: r.width, h: r.height });
      }
      return out;
    });
  }
  async wheelAt(pos, delta) {
    const p = await this.project(pos);
    await this.page.mouse.move(p.x, p.y);
    await this.page.mouse.wheel(0, delta);
    await this.settle();
    return p;
  }
  async shot(name) {
    // Messages about the last click fade by themselves; the picture is of the map.
    await this.page.waitForFunction(() => document.querySelectorAll('.toasts .toast').length === 0, null, { timeout: 12000 }).catch(() => {});
    const file = join(OUT, `${name}.png`);
    await this.page.screenshot({ path: file });
    report.shots.push(file);
    console.log(`  shot  ${file}`);
    return file;
  }
  /** The terrain alone: the HUD and the game's own canvas (routes, zones, names) put away for one picture. */
  async bareShot(name) {
    await this.page.evaluate(() => {
      document.getElementById('hud').style.visibility = 'hidden';
      document.querySelector('#game canvas:not(.terrain3d)').style.visibility = 'hidden';
    });
    await sleep(200);
    const file = await this.shot(name);
    await this.page.evaluate(() => {
      document.getElementById('hud').style.visibility = '';
      document.querySelector('#game canvas:not(.terrain3d)').style.visibility = '';
    });
    return file;
  }
}

/**
 * Open the game and walk through the opening screen and the board to the operations map.
 * `map` pins the map view for the visit; null leaves it to the game and the saved setting.
 */
async function open(browser, origin, { width = 1366, height = 900, seed = 'STORMLINE-0412', map = null, init = null, settings = null, touch = false, query = null, watch = null } = {}) {
  const context = await browser.newContext(touch ? { viewport: { width, height }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, userAgent: PHONE_UA } : { viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript((saved) => {
    try {
      if (!sessionStorage.getItem('terrain-check')) {
        localStorage.clear();
        if (saved) localStorage.setItem('powderhounds.settings.v1', JSON.stringify(saved));
        sessionStorage.setItem('terrain-check', '1');
      }
    } catch {
      // Storage may be unavailable; the game falls back to its defaults.
    }
  }, settings);
  if (init) await page.addInitScript(init);
  const params = new URLSearchParams({ seed });
  if (map) params.set('map', map);
  for (const [key, value] of Object.entries(query ?? {})) params.set(key, value);
  if (watch) page.on('request', (request) => watch(request.url()));
  await page.goto(`${origin}/powderhounds/?${params}`);
  await page.waitForFunction(() => window.__powderhounds && !document.getElementById('boot'), null, { timeout: 60000 });
  const session = new Session(page, errors);
  // A phone is driven with touches only: the game shows whichever controls suit the input used last.
  const press = (selector) => (touch ? page.tap(selector) : page.click(selector));
  await press('#start-patrol');
  await page.waitForFunction(() => document.getElementById('title').hidden, null, { timeout: 8000 });
  await press('[data-act="close-overlay"]');
  await page.waitForFunction(() => !document.querySelector('.overlay--board') && window.__powderhounds.view === 'ops', null, { timeout: 15000 });
  await session.setView('ops');
  return { context, page, session };
}

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** True when the map is drawn as a flat sheet: equal steps on the mountain are equal steps on the screen. */
async function affine(s) {
  const a = await s.project({ x: 800, y: 1200 });
  const b = await s.project({ x: 1600, y: 2400 });
  const c = await s.project({ x: 2400, y: 3600 });
  const d = await s.project({ x: 2400, y: 1200 });
  const straight = Math.abs(b.x - a.x - (c.x - b.x)) < 0.5 && Math.abs(b.y - a.y - (c.y - b.y)) < 0.5;
  const square = Math.abs((d.x - a.x) / 1600 - (c.y - d.y) / 2400) < 1e-3;
  return straight && square && Math.abs(d.y - a.y) < 0.5;
}

// --- the Dimensional Map --------------------------------------------------------

async function dimensional(browser, origin) {
  console.log('\n== Dimensional Map, 1366x900, STORMLINE-0412 ==');
  const { context, page, session: s } = await open(browser, origin, { map: 'dimensional' });
  await s.mode('dimensional');
  const map = await s.map();
  const canvas = await s.terrainCanvas();
  ok(map.available && map.mode === 'dimensional' && Math.abs(map.tilt - 1) < 1e-3, 'The operations map opens as the Dimensional Map', `mode ${map.mode}, tilt ${map.tilt}`);
  ok(!!canvas && canvas.visible && canvas.order === 'under' && canvas.pointer === 'none', 'The terrain is drawn on its own canvas, under the game, and takes no clicks', JSON.stringify(canvas));
  ok(map.triangles > 100000 && map.sprites > 3000 && map.frames > 0, 'The terrain is a height mesh with the forest, buildings and lift standing on it', `${map.triangles} triangles, ${map.sprites} standing sprites, built in ${Math.round(map.buildMs)} ms`);
  ok((await page.evaluate(() => window.__powderhounds.renderer)) === 'webgl', 'The game itself still draws with its own renderer');
  ok(!(await affine(s)), 'The map is a projection of the mountain, not a flat sheet');

  // Height shows. Across Hourglass Gully at one world row, the wall is drawn above the floor it stands beside.
  const floor = await s.project({ x: 408, y: 1085 });
  const wall = await s.project({ x: 675, y: 1085 });
  const cam0 = await s.camera();
  ok(floor.y - wall.y > 120 * cam0.zoom, 'Hourglass Gully: the wall stands above the floor on screen at the same row of the map', `wall ${Math.round(floor.y - wall.y)} px higher at zoom ${cam0.zoom.toFixed(3)}`);
  const bowlFloor = await s.project({ x: 1185, y: 1100 });
  const bowlRim = await s.project({ x: 1775, y: 1100 });
  ok(bowlFloor.y - bowlRim.y > 150 * cam0.zoom, 'North Bowl: the floor sits below its east shoulder on screen at the same row of the map', `${Math.round(bowlFloor.y - bowlRim.y)} px`);
  const summit = await s.project(LANDMARKS['summit-station'].pos);
  const lodge = await s.project(LANDMARKS['base-lodge'].pos);
  ok(summit.y < lodge.y - 300, 'The summit is at the top of the map and the base at the bottom', `summit y ${Math.round(summit.y)}, lodge y ${Math.round(lodge.y)}`);

  // A place on the mountain and a click on it agree.
  let worst = 0;
  let worstAt = '';
  const covered = [];
  for (const [id, place] of Object.entries({ ...ZONES, ...LANDMARKS })) {
    const p = await s.project(place.pos);
    const back = await s.unproject(p);
    const error = back ? dist(back, place.pos) : Infinity;
    if (error > worst) {
      worst = error;
      worstAt = id;
    }
    if (!(await s.onCanvas(p))) covered.push(id);
  }
  ok(worst < 3, 'World to screen and screen to world agree at every zone and landmark', `worst ${worst.toFixed(2)} m at ${worstAt}`);
  ok(covered.length === 0, 'Every zone and landmark is on the fitted map and clear of the HUD', covered.join(', '));

  const fit = await s.fit();
  ok(Math.abs(cam0.zoom - fit.zoom) < 1e-4 && !fit.adjusted, 'The map opens fitted to the resort', `zoom ${cam0.zoom.toFixed(4)}`);

  // Zones and landmarks are picked with a click.
  for (const [id, zone] of Object.entries(ZONES)) {
    await s.clickWorld(zone.pos);
    const sel = (await s.controls()).selection;
    const title = (await page.textContent('.panel--zone h2').catch(() => null)) ?? '';
    ok(sel.zone === id && title === zone.name, `Click selects ${zone.name}`, `selection ${sel.zone ?? sel.landmark ?? 'none'}, panel "${title}"`);
  }
  for (const [id, place] of Object.entries(LANDMARKS)) {
    await s.clickWorld(place.pos);
    const sel = (await s.controls()).selection;
    ok(sel.landmark === id, `Click selects ${place.name}`, `selection ${sel.landmark ?? sel.zone ?? 'none'}`);
  }
  await s.shot('dimensional-selected-1366x900');
  await page.click('[data-act="deselect"]').catch(() => {});

  // A click on the sky selects nothing and sets nothing.
  let skyAt = null;
  for (let y = 60; y < 260 && !skyAt; y += 12) {
    for (const dx of [0, -120, 120, -260, 260]) {
      const at = { x: summit.x + dx, y };
      if ((await s.onCanvas(at)) && (await s.unproject(at)) === null) {
        skyAt = at;
        break;
      }
    }
  }
  ok(skyAt !== null, 'There is sky above the peaks on the fitted map', skyAt ? `at ${Math.round(skyAt.x)},${Math.round(skyAt.y)} px` : 'none found clear of the HUD');
  if (skyAt) {
    await s.clickWorld(ZONES['north-bowl'].pos);
    const waypointBefore = (await s.state()).waypoint;
    await page.mouse.click(skyAt.x, skyAt.y);
    await sleep(300);
    const sel = (await s.controls()).selection;
    ok(sel.zone === null && sel.landmark === null, 'A click on the sky clears the selection and selects nothing');
    await page.mouse.click(skyAt.x, skyAt.y, { button: 'right' });
    await sleep(300);
    ok(JSON.stringify((await s.state()).waypoint) === JSON.stringify(waypointBefore), 'A right-click on the sky sets no waypoint');
  }

  // Waypoints: a right-click on the snow, and on a landmark.
  await s.clickWorld({ x: 1300, y: 3050 }, 'right');
  let st = await s.state();
  ok(st.waypoint && dist(st.waypoint.pos, { x: 1300, y: 3050 }) < 4, 'Right-click sets a waypoint at the place under the pointer', st.waypoint ? `${Math.round(st.waypoint.pos.x)},${Math.round(st.waypoint.pos.y)}` : 'none');
  await s.clickWorld(LANDMARKS['timberline-cache'].pos, 'right');
  st = await s.state();
  ok(st.waypoint?.landmarkId === 'timberline-cache', 'Right-click on a landmark sets the waypoint to it', st.waypoint?.label ?? 'none');

  // Names.
  const labels = await s.labels();
  const names = labels.map((l) => l.text);
  const need = ['North Bowl', 'Kestrel Chutes', 'Spruce Glades', 'Hourglass Gully', 'Base Lodge', 'Tower Three', 'Timberline Cache', 'Spruce Line', 'Summit Station'];
  const missing = need.filter((n) => !names.includes(n));
  ok(missing.length === 0, 'Zone names and the memorable landmarks are labelled on the fitted map', missing.length ? `missing ${missing.join(', ')}` : `${labels.length} labels`);
  const clashes = [];
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) if (overlap(labels[i], labels[j])) clashes.push(`${labels[i].text} / ${labels[j].text}`);
  ok(clashes.length === 0, 'No two map labels overlap', clashes.slice(0, 4).join('; '));
  const adrift = [];
  for (const id of Object.keys(ZONES)) {
    const label = labels.find((l) => l.id === id);
    const at = await s.project(ZONES[id].pos);
    if (!label || Math.hypot(label.x + label.w / 2 - at.x, label.y + label.h / 2 - at.y) > 170) adrift.push(id);
  }
  ok(adrift.length === 0, 'Each zone name sits on its zone', adrift.join(', '));
  await s.shot('dimensional-fit-1366x900');
  await s.bareShot('dimensional-fit-terrain-only-1366x900');

  // Zoom keeps the place under the pointer, and the names stay.
  const before = await s.wheelAt(SLICE, -520);
  const after = await s.project(SLICE);
  const cam1 = await s.camera();
  ok(cam1.zoom > cam0.zoom * 1.6 && dist(before, after) < 4, 'Scrolling zooms on the place under the pointer', `zoom ${cam0.zoom.toFixed(3)} -> ${cam1.zoom.toFixed(3)}, drift ${dist(before, after).toFixed(1)} px`);
  const zoomed = await s.labels();
  ok(zoomed.some((l) => l.text === 'North Bowl') && zoomed.some((l) => l.text === 'Hourglass Gully') && zoomed.some((l) => l.text === 'Rope Gate'), 'Zoomed in, the zone names stay and the smaller places are named', `${zoomed.length} labels`);
  const zoomClashes = [];
  for (let i = 0; i < zoomed.length; i++) for (let j = i + 1; j < zoomed.length; j++) if (overlap(zoomed[i], zoomed[j])) zoomClashes.push(`${zoomed[i].text} / ${zoomed[j].text}`);
  ok(zoomClashes.length === 0, 'Zoomed in, no two map labels overlap', zoomClashes.slice(0, 4).join('; '));
  await s.clickWorld(LANDMARKS['rope-gate'].pos);
  ok((await s.controls()).selection.landmark === 'rope-gate', 'Zoomed in, a click selects the Rope Gate');
  await s.clickWorld(ZONES.hourglass.pos);
  ok((await s.controls()).selection.zone === 'hourglass' && /OUT OF BOUNDS|Out of bounds/i.test((await page.textContent('.panel--zone')) ?? ''), 'Hourglass Gully is still out of bounds: its panel says so');
  await page.click('[data-act="deselect"]').catch(() => {});
  await s.shot('dimensional-slice-1366x900');
  await s.bareShot('dimensional-slice-terrain-only-1366x900');

  // Dragging moves the map with the pointer.
  const grab = await s.project({ x: 1300, y: 1500 });
  await page.mouse.move(grab.x, grab.y);
  await page.mouse.down();
  await page.mouse.move(grab.x + 60, grab.y + 40, { steps: 4 });
  await page.mouse.move(grab.x + 120, grab.y + 80, { steps: 4 });
  await page.mouse.up();
  await s.settle();
  const dragged = await s.project({ x: 1300, y: 1500 });
  ok(Math.abs(dragged.x - grab.x - 120) < 4 && Math.abs(dragged.y - grab.y - 80) < 4, 'Dragging pans the map: the place under the pointer follows it', `moved ${Math.round(dragged.x - grab.x)},${Math.round(dragged.y - grab.y)} px`);

  // Fit Resort brings the whole mountain back.
  await page.keyboard.press('f');
  await page.waitForFunction(() => !window.__powderhounds.fit().adjusted, null, { timeout: 60000 });
  const cam2 = await s.settle();
  ok(Math.abs(cam2.zoom - (await s.fit()).zoom) < 1e-4, 'Fit Resort returns to the fitted Dimensional Map', `zoom ${cam2.zoom.toFixed(4)}`);

  // The field view is the same top-down view it was.
  const field = await s.setView('field');
  const hidden = await s.terrainCanvas();
  ok(field.tilt === 0 && field.blend === 0 && hidden && !hidden.visible, 'M goes to the field view: top-down, with the terrain canvas put away', `tilt ${field.tilt}, zoom ${field.zoom.toFixed(2)}`);
  ok(await affine(s), 'The field view is the flat top-down view: world coordinates map straight to the screen');
  const you = await s.project((await s.state()).player.pos);
  ok(you.x > 0 && you.x < 1366 && you.y > 0 && you.y < 900, 'The patroller is on screen in the field view', `${Math.round(you.x)},${Math.round(you.y)}`);
  await s.shot('dimensional-field-view-1366x900');
  const back = await s.setView('ops');
  await s.mode('dimensional');
  ok(Math.abs((await s.camera()).tilt - 1) < 1e-3 && back.blend === 1, 'M comes back to the Dimensional Map');
  st = await s.state();
  ok(st.waypoint?.landmarkId === 'timberline-cache', 'The waypoint set on the map is still there after the trip to the field view');

  ok(s.errors.length === 0, 'Dimensional Map: no page or console errors', s.errors.slice(0, 2).join(' | '));
  await context.close();
}

// --- Dimensional and Classic, the same mountain -----------------------------------

async function toggle(browser, origin) {
  console.log('\n== Map view toggle, 1366x900 ==');
  const { context, page, session: s } = await open(browser, origin);
  const first = await s.map();
  ok(first.available, 'The Dimensional Map is available here', first.gpu);
  // Where WebGL runs on the processor the classic map is what opens; with graphics hardware it is the Dimensional Map.
  ok(first.mode === (first.software ? 'classic' : 'dimensional') && first.saved === 'auto', `With nothing saved the map opens ${first.software ? 'classic, because WebGL is running on the processor here' : 'dimensional'}`, `mode ${first.mode}, software ${first.software}`);
  ok(await page.isVisible('[data-act="map-mode"]'), 'The map tools have the map view button beside Fit Resort');

  if (first.mode !== 'classic') {
    await page.click('[data-act="map-mode"]');
    await s.mode('classic');
  }
  ok(await affine(s), 'Classic Top-Down Map: a flat sheet, as before');
  ok((await page.getAttribute('[data-act="map-mode"]', 'aria-pressed')) === 'false', 'The button says the classic map is showing');
  const classicCanvas = await s.terrainCanvas();
  ok(!classicCanvas || !classicCanvas.visible, 'On the classic map the terrain canvas is not shown');

  // Select a zone and set a waypoint on the classic map, then turn the map.
  await s.clickWorld(ZONES['kestrel-chutes'].pos);
  await s.clickWorld({ x: 1300, y: 3050 }, 'right');
  await s.shot('classic-fit-1366x900');
  const classicAt = {};
  for (const [id, place] of Object.entries({ ...ZONES, ...LANDMARKS })) classicAt[id] = await s.project(place.pos);

  await page.click('[data-act="map-mode"]');
  await s.mode('dimensional');
  let map = await s.map();
  ok(map.mode === 'dimensional' && map.saved === 'dimensional', 'The button turns the map to the Dimensional Map and the choice is saved', `saved ${map.saved}`);
  ok((await page.getAttribute('[data-act="map-mode"]', 'aria-pressed')) === 'true', 'The button says the Dimensional Map is showing');
  ok(!(await affine(s)), 'Dimensional Map: the same places, laid on the terrain');
  let st = await s.state();
  let sel = (await s.controls()).selection;
  ok(sel.zone === 'kestrel-chutes' && st.waypoint && dist(st.waypoint.pos, { x: 1300, y: 3050 }) < 4, 'The selection and the waypoint are the same places on both maps', `selection ${sel.zone}, waypoint ${Math.round(st.waypoint?.pos.x ?? 0)},${Math.round(st.waypoint?.pos.y ?? 0)}`);
  let worst = 0;
  for (const place of Object.values({ ...ZONES, ...LANDMARKS })) {
    const back = await s.unproject(await s.project(place.pos));
    worst = Math.max(worst, back ? dist(back, place.pos) : Infinity);
  }
  ok(worst < 3, 'Every place still comes back from the screen to itself after the turn', `worst ${worst.toFixed(2)} m`);
  let moved = 0;
  for (const id of Object.keys(classicAt)) if (dist(classicAt[id], await s.project({ ...ZONES, ...LANDMARKS }[id].pos)) > 6) moved++;
  ok(moved > 10, 'The places are drawn where the terrain puts them, not where the flat sheet did', `${moved} of ${Object.keys(classicAt).length} moved on screen`);
  await s.shot('dimensional-fit-same-view-1366x900');

  // The keyboard does the same, and the map can be turned while zoomed in on a place.
  await page.click('[data-act="deselect"]').catch(() => {});
  await page.keyboard.press('p');
  await s.mode('classic');
  ok((await s.map()).saved === 'classic', 'P turns the map back to the classic view', `saved ${(await s.map()).saved}`);
  await s.wheelAt(SLICE, -520);
  const centre = { x: 1366 / 2, y: 900 / 2 };
  const looked = await s.unproject(centre);
  const zoomClassic = (await s.camera()).zoom / (await s.fit()).zoom;
  await s.shot('classic-slice-1366x900');
  await page.keyboard.press('p');
  await s.mode('dimensional');
  const lookedNow = await s.project(looked);
  const zoomDimensional = (await s.camera()).zoom / (await s.fit()).zoom;
  ok(dist(lookedNow, centre) < 140, 'Turning the map while zoomed in keeps the place being looked at in view', `it moved ${Math.round(dist(lookedNow, centre))} px from the middle`);
  ok(Math.abs(zoomDimensional / zoomClassic - 1) < 0.05, 'and keeps as much of the mountain on screen', `${zoomClassic.toFixed(2)}x fit -> ${zoomDimensional.toFixed(2)}x fit`);
  await s.shot('dimensional-slice-same-view-1366x900');
  await s.clickWorld(ZONES['north-bowl'].pos);
  ok((await s.controls()).selection.zone === 'north-bowl', 'A click selects North Bowl on the zoomed Dimensional Map');
  await page.click('[data-act="deselect"]').catch(() => {});

  // The setting is in Settings too, and it survives a reload.
  await page.click('[data-act="settings"]');
  await page.waitForSelector('#settings-title');
  ok(await page.isVisible('[data-act="set"][data-key="mapMode"]'), 'Settings has the Dimensional map switch');
  ok(await page.isVisible('[data-act="set"][data-key="terrain"]'), 'Settings has the Terrain detail switch');
  await page.click('[data-act="close-overlay"]');
  await page.reload();
  await page.waitForFunction(() => window.__powderhounds && !document.getElementById('boot'), null, { timeout: 60000 });
  await page.click('#start-patrol');
  await page.click('[data-act="close-overlay"]');
  await s.setView('ops');
  await s.mode('dimensional');
  map = await s.map();
  ok(map.mode === 'dimensional' && map.saved === 'dimensional', 'After a reload the map opens in the view that was chosen', `mode ${map.mode}`);

  // The field view does not change with the map view.
  const fieldDimensional = await s.setView('field');
  const dimensionalYou = await s.project((await s.state()).player.pos);
  const dimensionalFlat = await affine(s);
  await s.setView('ops');
  await s.mode('dimensional');
  await page.keyboard.press('p');
  await s.mode('classic');
  const fieldClassic = await s.setView('field');
  const classicYou = await s.project((await s.state()).player.pos);
  ok(dimensionalFlat && fieldDimensional.tilt === 0 && Math.abs(fieldDimensional.zoom - fieldClassic.zoom) < 1e-6 && dist(dimensionalYou, classicYou) < 0.5, 'The field view is the same camera whichever map is chosen', `zoom ${fieldDimensional.zoom.toFixed(3)} / ${fieldClassic.zoom.toFixed(3)}, patroller at ${Math.round(dimensionalYou.x)},${Math.round(dimensionalYou.y)} / ${Math.round(classicYou.x)},${Math.round(classicYou.y)}`);

  ok(s.errors.length === 0, 'Toggle: no page or console errors', s.errors.slice(0, 2).join(' | '));
  await context.close();
}

// --- the four scenarios -------------------------------------------------------------

async function scenarios(browser, origin) {
  for (const scenario of SCENARIOS) {
    console.log(`\n== ${scenario.seed} on the Dimensional Map ==`);
    const { context, page, session: s } = await open(browser, origin, { seed: scenario.seed, map: 'dimensional' });
    await s.mode('dimensional');
    const st = await s.state();
    const seed = await page.evaluate(() => window.__powderhounds.seed);
    ok(seed === scenario.seed && !!st.tour === scenario.tour, `${scenario.seed}: the scenario opens on the Dimensional Map`, `phase ${st.phase}${st.tour ? `, ${st.tour.route.length} route markers` : ''}`);

    if (scenario.tour) {
      // The marked line and its markers are places on the mountain like any other.
      const markers = await page.evaluate(() => window.__powderhounds.tourMarkers());
      let off = 0;
      for (const m of markers) if (dist(m.screen, await s.project(m.world)) > 1.5) off++;
      ok(markers.length >= 6 && off === 0, `${scenario.seed}: every route marker is drawn where its place on the mountain is`, `${markers.length} markers, ${off} adrift`);
      const shown = markers.filter((m) => m.visible);
      let picked = 0;
      let tried = 0;
      const failed = [];
      for (const m of shown) {
        if (!(await s.onCanvas(m.screen))) continue;
        tried++;
        await page.mouse.click(m.screen.x, m.screen.y);
        await sleep(350);
        const tools = await page.evaluate(() => window.__powderhounds.tourTools);
        if (tools.marker === m.id) picked++;
        else failed.push(m.name);
        await page.keyboard.press('Escape');
        await sleep(120);
      }
      ok(tried >= 5 && picked === tried, `${scenario.seed}: a click on a route marker selects that marker`, `${picked} of ${tried}${failed.length ? `; missed ${failed.join(', ')}` : ''}`);
      // Placing a marker with a tool puts it under the pointer.
      const spot = { x: 2050, y: 3300 };
      const count = st.tour.route.length + st.tour.hazards.length;
      if (await page.isVisible('.mtool--rock')) {
        await page.click('.mtool--rock');
        await s.clickWorld(spot);
        const now = await s.state();
        const made = [...now.tour.route, ...now.tour.hazards].find((m) => dist(m.pos, spot) < 6);
        ok(now.tour.route.length + now.tour.hazards.length === count + 1 && !!made, `${scenario.seed}: a marker placed with a tool lands on the place that was clicked`, made ? `${Math.round(made.pos.x)},${Math.round(made.pos.y)}` : 'not placed');
        await page.keyboard.press('Escape');
      }
    } else {
      await s.clickWorld(ZONES['north-bowl'].pos);
      ok((await s.controls()).selection.zone === 'north-bowl', `${scenario.seed}: a click selects North Bowl`);
      await s.clickWorld(LANDMARKS['bowl-shoulder'].pos);
      ok((await s.controls()).selection.landmark === 'bowl-shoulder', `${scenario.seed}: a click selects the Bowl Shoulder control point`);
      await page.click('[data-act="deselect"]').catch(() => {});
    }
    // Hourglass stays what it is in every scenario.
    const zones = (await s.state()).zones;
    ok(zones.hourglass && (await s.labels()).some((l) => l.id === 'hourglass' && /OUT OF BOUNDS/.test(l.status)), `${scenario.seed}: Hourglass Gully is marked out of bounds on the map`);
    await s.shot(`scenario-${scenario.seed.toLowerCase()}-dimensional`);
    const field = await s.setView('field');
    ok(field.tilt === 0 && (await affine(s)), `${scenario.seed}: the field view is top-down`);
    ok(s.errors.length === 0, `${scenario.seed}: no page or console errors`, s.errors.slice(0, 2).join(' | '));
    await context.close();
  }
}

// --- small screens ------------------------------------------------------------------

/** Sizes and spacing of the controls on screen: a finger needs 48 px, and no two may touch. */
async function audit(s, stage, width, height) {
  const t = await s.targets();
  const small = t.filter((x) => x.w < 47.5 || x.h < 47.5);
  ok(small.length === 0, `${stage}: every control is at least 48 px`, small.length ? small.map((x) => `${x.name} ${Math.round(x.w)}x${Math.round(x.h)}`).join(', ') : `${t.length} controls`);
  const off = t.filter((x) => x.x < -0.5 || x.y < -0.5 || x.x + x.w > width + 0.5 || x.y + x.h > height + 0.5);
  ok(off.length === 0, `${stage}: every control is fully on screen`, off.map((x) => x.name).join(', '));
  const touching = [];
  for (let i = 0; i < t.length; i++) for (let j = i + 1; j < t.length; j++) if (overlap(t[i], t[j])) touching.push(`${t[i].name} / ${t[j].name}`);
  ok(touching.length === 0, `${stage}: no two controls overlap`, touching.slice(0, 3).join('; '));
}

async function framed(s, stage) {
  const covered = [];
  const places = { ...ZONES, 'summit-station': LANDMARKS['summit-station'], 'base-lodge': LANDMARKS['base-lodge'], 'patrol-hut': LANDMARKS['patrol-hut'], 'aid-station': LANDMARKS['aid-station'] };
  for (const [id, place] of Object.entries(places)) if (!(await s.onCanvas(await s.project(place.pos)))) covered.push(id);
  ok(covered.length === 0, `${stage}: the summit, the base and every zone are on the fitted map, clear of the HUD`, covered.join(', '));
}

async function phone(browser, origin) {
  const width = 390;
  const height = 844;
  console.log(`\n== Upright phone, ${width}x${height}, touch only ==`);
  {
    // The view is chosen the way a player would have, in Settings, not held by the address: the button has to work.
    const { context, page, session: s } = await open(browser, origin, { width, height, touch: true, settings: { mapMode: 'dimensional' } });
    await s.mode('dimensional');
    const hud = () => page.evaluate(() => document.getElementById('hud').className);
    ok(/hud--touch/.test(await hud()) && /hud--portrait/.test(await hud()), 'The phone gets the touch controls, upright');
    ok((await s.map()).detail === 'low', 'A phone starts on low terrain detail', (await s.map()).detail);
    const toggle = '.panel--briefing [data-act="panel-toggle"]';
    if ((await page.getAttribute(toggle, 'aria-expanded')) === 'true') await page.tap(toggle);
    await s.settle();
    await framed(s, 'Phone, briefing folded');
    ok(await page.isVisible('[data-act="map-mode"]'), 'Phone, briefing folded: the map view button is with the map tools');
    await audit(s, 'Phone, briefing folded', width, height);
    await s.shot('phone-briefing-dimensional-390x844');
    await s.tapWorld(ZONES['north-bowl'].pos);
    ok((await s.controls()).selection.zone === 'north-bowl', 'Phone: a tap selects North Bowl on the Dimensional Map');
    await page.tap('[data-act="deselect"]');

    // Into the shift: the Tools button and the action button join the bottom row.
    if ((await page.getAttribute(toggle, 'aria-expanded')) !== 'true') await page.tap(toggle);
    await page.tap('[data-act="stage"][data-staged="0"]');
    await page.tap('[data-act="head-out"]');
    await page.waitForFunction(() => window.__powderhounds.state.phase === 'opening', null, { timeout: 30000 });
    if ((await page.evaluate(() => window.__powderhounds.view)) !== 'ops') await page.tap('.topbtns [data-act="view"]');
    await page.waitForFunction(() => window.__powderhounds.view === 'ops' && window.__powderhounds.camera.blend > 0.99, null, { timeout: 60000 });
    await s.mode('dimensional');
    if (await page.isVisible('[data-act="hint-ok"]')) await page.tap('[data-act="hint-ok"]');
    if (await page.isVisible('[data-act="deselect"]')) await page.tap('[data-act="deselect"]');
    await s.settle();
    ok(/hud--deck/.test(await hud()) && (await page.isVisible('[data-act="tray-toggle"]')), 'Phone, in the shift: the Tools button is on the bottom row');
    ok(await page.isVisible('[data-act="map-mode"]'), 'Phone, in the shift: the map view button is still on screen');
    await audit(s, 'Phone, in the shift', width, height);
    await framed(s, 'Phone, in the shift');
    await s.shot('phone-shift-dimensional-390x844');
    await page.tap('[data-act="map-mode"]');
    await s.mode('classic');
    ok((await s.map()).saved === 'classic' && (await affine(s)), 'Phone: a tap on the button turns the map to the classic view');
    await audit(s, 'Phone, classic map', width, height);
    await s.shot('phone-shift-classic-390x844');
    await page.tap('[data-act="map-mode"]');
    await s.mode('dimensional');
    ok((await s.map()).saved === 'dimensional' && !(await affine(s)), 'Phone: and back to the Dimensional Map');

    // A sheet takes the lower half of the screen, and the button gives way to it.
    await s.tapWorld(LANDMARKS['timberline-cache'].pos);
    await sleep(600);
    ok((await s.controls()).selection.landmark === 'timberline-cache', 'Phone: a tap selects Timberline Cache');
    ok(!(await page.isVisible('[data-act="map-mode"]')), 'Phone: with a sheet open the map view button steps aside');
    await audit(s, 'Phone, landmark sheet', width, height);
    await page.tap('[data-act="deselect"]');
    await sleep(300);
    ok(await page.isVisible('[data-act="map-mode"]'), 'Phone: and comes back when the sheet closes');
    ok(s.errors.length === 0, 'Phone: no page or console errors', s.errors.slice(0, 2).join(' | '));
    await context.close();
  }

  console.log(`\n== Narrow window, ${width}x${height}, mouse ==`);
  {
    const { context, page, session: s } = await open(browser, origin, { width, height, map: 'dimensional' });
    await s.mode('dimensional');
    const toggle = '.panel--briefing [data-act="panel-toggle"]';
    if ((await page.getAttribute(toggle, 'aria-expanded')) === 'true') await page.click(toggle);
    await s.settle();
    await framed(s, 'Narrow window, briefing folded');
    await s.clickWorld(ZONES['spruce-glades'].pos);
    ok((await s.controls()).selection.zone === 'spruce-glades', 'Narrow window: a click selects Spruce Glades');
    await page.click('[data-act="deselect"]');
    await s.shot('narrow-dimensional-390x844');
    ok(s.errors.length === 0, 'Narrow window: no page or console errors', s.errors.slice(0, 2).join(' | '));
    await context.close();
  }
}

// --- the game does not need it ----------------------------------------------------

async function fallback(browser, origin) {
  console.log('\n== No WebGL 2: the classic map alone ==');
  {
    const { context, page, session: s } = await open(browser, origin, {
      map: 'dimensional',
      init: () => {
        const real = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
          return kind === 'webgl2' ? null : real.call(this, kind, ...rest);
        };
      },
    });
    const map = await s.map();
    ok(!map.available && map.mode === 'classic' && map.tilt === 0, 'Without WebGL 2 the map is the classic map, even when the Dimensional Map is asked for', `mode ${map.mode}`);
    ok((await s.terrainCanvas()) === null, 'No terrain canvas is made');
    ok(!(await page.isVisible('[data-act="map-mode"]')), 'The map view button is not offered: there is nothing to switch to');
    ok(await affine(s), 'The classic map is drawn as it always was');
    await s.clickWorld(ZONES['north-bowl'].pos);
    ok((await s.controls()).selection.zone === 'north-bowl', 'The game plays on: a click selects North Bowl');
    await page.keyboard.press('p');
    await sleep(400);
    ok((await s.map()).mode === 'classic', 'P does nothing but say why');
    await page.click('[data-act="deselect"]').catch(() => {});
    await page.click('[data-act="settings"]');
    await page.waitForSelector('#settings-title');
    ok(/not available/i.test((await page.textContent('.sheet')) ?? '') && !(await page.isVisible('[data-key="mapMode"]')), 'Settings says the Dimensional map is not available');
    await page.click('[data-act="close-overlay"]');
    await s.shot('fallback-no-webgl2-1366x900');
    ok(s.errors.length === 0, 'No WebGL 2: no page or console errors', s.errors.slice(0, 2).join(' | '));
    await context.close();
  }

  console.log('\n== No WebGL at all ==');
  {
    const { context, session: s, page } = await open(browser, origin, {
      map: 'dimensional',
      init: () => {
        const real = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
          return /webgl/i.test(String(kind)) ? null : real.call(this, kind, ...rest);
        };
      },
    });
    const map = await s.map();
    ok((await page.evaluate(() => window.__powderhounds.renderer)) === 'canvas' && !map.available && map.mode === 'classic', 'With no WebGL the game starts on its canvas renderer with the classic map', `mode ${map.mode}`);
    await s.clickWorld(ZONES['spruce-glades'].pos);
    ok((await s.controls()).selection.zone === 'spruce-glades', 'and a click selects Spruce Glades');
    ok(s.errors.length === 0, 'No WebGL: no page or console errors', s.errors.slice(0, 2).join(' | '));
    await context.close();
  }

  console.log('\n== The terrain context is lost while the map is showing ==');
  {
    const { context, page, session: s } = await open(browser, origin, { map: 'dimensional' });
    await s.mode('dimensional');
    await page.evaluate(() => {
      const gl = document.querySelector('#game canvas.terrain3d').getContext('webgl2');
      window.__lose = gl.getExtension('WEBGL_lose_context');
      window.__lose.loseContext();
    });
    await page.waitForFunction(() => !window.__powderhounds.map.available && window.__powderhounds.camera.tilt === 0, null, { timeout: 30000 });
    await s.settle();
    const lost = await s.map();
    ok(lost.mode === 'classic' && (await affine(s)) && !(await s.terrainCanvas()).visible, 'The map falls back to the classic view in place', `mode ${lost.mode}`);
    await s.clickWorld(ZONES['north-bowl'].pos);
    ok((await s.controls()).selection.zone === 'north-bowl', 'and the game plays on');
    await page.evaluate(() => window.__lose.restoreContext());
    await page.waitForFunction(() => window.__powderhounds.map.available, null, { timeout: 30000 });
    await s.mode('dimensional');
    ok((await s.map()).mode === 'dimensional' && !(await affine(s)), 'When the context comes back, so does the Dimensional Map');
    ok(s.errors.filter((e) => !/context/i.test(e)).length === 0, 'Context loss: no page errors', s.errors.slice(0, 2).join(' | '));
    await context.close();
  }
}

// --- detail and frame time -------------------------------------------------------

async function detail(browser, origin) {
  console.log('\n== Terrain detail and frame time, 1366x900 ==');
  const { context, page, session: s } = await open(browser, origin, { map: 'dimensional' });
  await s.mode('dimensional');
  const time = async () => {
    const samples = [];
    for (let i = 0; i < 5; i++) samples.push(await page.evaluate(() => window.__powderhounds.terrainFrame()));
    return median(samples);
  };
  const high = await s.map();
  const highFit = await time();
  // Standing still costs nothing: the terrain is only drawn again when the picture changes.
  const framesBefore = (await s.map()).frames;
  await sleep(1500);
  const idle = (await s.map()).frames - framesBefore;
  ok(idle === 0, 'A still map draws no terrain frames at all', `${idle} frames in 1.5 s`);
  await s.wheelAt(SLICE, -520);
  const highSlice = await time();

  await page.keyboard.press('f');
  await page.waitForFunction(() => !window.__powderhounds.fit().adjusted, null, { timeout: 60000 });
  await s.settle();
  await page.click('[data-act="settings"]');
  await page.waitForSelector('#settings-title');
  await page.click('[data-act="set"][data-key="terrain"]');
  await page.click('[data-act="close-overlay"]');
  await page.waitForFunction(() => window.__powderhounds.map.detail === 'low', null, { timeout: 30000 });
  await s.settle();
  const low = await s.map();
  const lowFit = await time();
  ok(high.detail === 'high' && low.detail === 'low' && low.triangles < high.triangles * 0.4, 'Terrain detail: Low draws a mesh a quarter the size', `${high.triangles} -> ${low.triangles} triangles`);
  await s.shot('dimensional-low-detail-1366x900');
  await s.wheelAt(SLICE, -520);
  const lowSlice = await time();
  ok((await page.evaluate(() => JSON.parse(localStorage.getItem('powderhounds.settings.v1')).terrain)) === 'low', 'The detail setting is saved');
  await s.clickWorld(ZONES['north-bowl'].pos);
  ok((await s.controls()).selection.zone === 'north-bowl', 'On low detail the map works the same: a click selects North Bowl');

  const perf = {
    gpu: high.gpu,
    software: high.software,
    viewport: '1366x900',
    buildMs: Math.round(high.buildMs),
    high: { triangles: high.triangles, sprites: high.sprites, fitFrameMs: Math.round(highFit * 10) / 10, sliceFrameMs: Math.round(highSlice * 10) / 10 },
    low: { triangles: low.triangles, sprites: low.sprites, fitFrameMs: Math.round(lowFit * 10) / 10, sliceFrameMs: Math.round(lowSlice * 10) / 10 },
  };
  report.performance = perf;
  console.log(`  perf  ${perf.gpu}`);
  console.log(`  perf  built in ${perf.buildMs} ms`);
  console.log(`  perf  high: ${perf.high.triangles} triangles, ${perf.high.sprites} sprites, ${perf.high.fitFrameMs} ms a frame fitted, ${perf.high.sliceFrameMs} ms zoomed in`);
  console.log(`  perf  low:  ${perf.low.triangles} triangles, ${perf.low.sprites} sprites, ${perf.low.fitFrameMs} ms a frame fitted, ${perf.low.sliceFrameMs} ms zoomed in`);
  if (perf.software) console.log('  perf  WebGL is running on the processor here, so these are not the frame times of a machine with graphics hardware.');
  else ok(perf.high.fitFrameMs < 16.7, 'High detail holds 60 frames a second on this hardware', `${perf.high.fitFrameMs} ms`);
  ok(lowFit < highFit, 'Low detail is cheaper to draw than high', `${perf.high.fitFrameMs} ms -> ${perf.low.fitFrameMs} ms`);
  ok(s.errors.length === 0, 'Detail: no page or console errors', s.errors.slice(0, 2).join(' | '));
  await context.close();
}

/** The messages on screen now. */
const toasts = (page) => page.evaluate(() => [...document.querySelectorAll('.toasts .toast')].map((t) => t.textContent ?? ''));

/** The "behind the ridge" tags on the map: which things each one stands for, and what it says. */
const behindTags = (page) => page.evaluate(() => [...document.querySelectorAll('.edge--behind')].map((t) => ({ keys: (t.dataset.behind ?? '').split(' '), text: t.textContent ?? '' })));

/**
 * Ground the fixed camera cannot see: what a click on it does, how the routes, the crew and the marks on it are
 * drawn, and that the Classic map reaches it.
 */
async function occlusion(browser, origin) {
  console.log('\nHidden ground: picking, the drawn routes, and who is behind a ridge');
  // Saved, not pinned by the address: this visit also turns to the Classic map and back.
  const { context, page, session: s } = await open(browser, origin, { settings: { mapMode: 'dimensional' } });
  await s.mode('dimensional');
  const info = await page.evaluate(() => {
    const o = window.__powderhounds.occlusion();
    return { hiddenRoutes: o.hiddenRoutes, points: o.routePoints };
  });
  ok(info.hiddenRoutes.length === 1 && info.hiddenRoutes[0].edge === 'bowl-traverse' && info.hiddenRoutes[0].metres > 150 && info.hiddenRoutes[0].metres < 250, 'One stretch of the route network is out of the camera\'s sight: part of the Bowl Traverse', info.hiddenRoutes.map((r) => `${r.name} ${Math.round(r.metres)} m`).join(', '));

  // The stretch behind the Hourglass Wall, close up.
  const west = info.points.filter((p) => p.x < 800);
  const target = west[Math.floor(west.length / 2)];
  for (let i = 0; i < 5; i++) await s.wheelAt(target, -600);
  const at = await s.project(target);
  const sight = await page.evaluate((p) => window.__powderhounds.sightline(p), at);
  const nearSlope = sight.length ? dist(sight[0], target) : 0;
  ok(sight.length >= 2 && nearSlope > 30 && sight.some((h, k) => k > 0 && dist(h, target) < 3), 'Where the hidden traverse is drawn, the line of sight meets a nearer slope first and the route behind it', `near slope ${Math.round(nearSlope)} m in front; ${sight.length} crossings`);
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await sleep(350);
  let st = await s.state();
  let said = (await toasts(page)).join(' | ');
  const onRoute = st.waypoint ? Math.min(...info.points.map((p) => dist(p, st.waypoint.pos))) : Infinity;
  ok(st.waypoint && onRoute < 0.5 && dist(st.waypoint.pos, target) < 12, 'A right-click on the drawn traverse sets the waypoint on the traverse, not on the nearer slope', st.waypoint ? `waypoint ${Math.round(st.waypoint.pos.x)},${Math.round(st.waypoint.pos.y)}, ${dist(st.waypoint.pos, target).toFixed(1)} m from the point clicked, ${Math.round(dist(st.waypoint.pos, sight[0]))} m from the near slope` : 'no waypoint');
  ok(/Bowl Traverse behind the ridge/.test(said), 'The message says the waypoint is on the route behind the ridge', said);
  // The waypoint flag stands on hidden ground: the map says where it is.
  await sleep(400);
  let tags = await behindTags(page);
  let cues = await page.evaluate(() => window.__powderhounds.occlusion().cues);
  ok(cues.includes('waypoint') && tags.some((t) => t.keys.includes('waypoint') && /Waypoint/.test(t.text) && /behind the ridge/.test(t.text)), 'A waypoint behind a ridge keeps a tag on the map', tags.map((t) => t.text.trim()).join(' | '));
  await s.shot('hidden-traverse-waypoint');

  // Off the drawn line: the click is for the slope that is seen, and the map says more lies behind it.
  const candidate = await page.evaluate(
    ({ at, points }) => {
      const hook = window.__powderhounds;
      const cover = hook.occlusion().cover;
      const zoom = hook.camera.zoom;
      for (const dy of [-60, -80, -100, 60, 80, -40, 40, -120]) {
        for (const dx of [0, -40, 40, -80, 80]) {
          const p = { x: at.x + dx, y: at.y + dy };
          if (document.elementFromPoint(p.x, p.y)?.tagName !== 'CANVAS') continue;
          const hits = hook.sightline(p);
          if (hits.length < 3 || cover(hits[2]) < 6) continue;
          // Clear of the drawn line by more than a pointer's reach.
          const near = Math.min(...points.map((q) => Math.hypot(hook.project(q).x - p.x, hook.project(q).y - p.y)));
          if (near < 30 * Math.max(1, zoom)) continue;
          return { p, first: hits[0], behind: hits[2] };
        }
      }
      return null;
    },
    { at, points: west },
  );
  ok(candidate !== null, 'There is seen slope beside the drawn line with hidden ground behind it', candidate ? `at ${Math.round(candidate.p.x)},${Math.round(candidate.p.y)} px` : 'none found');
  if (candidate) {
    await page.waitForFunction(() => document.querySelectorAll('.toasts .toast').length === 0, null, { timeout: 12000 }).catch(() => {});
    await page.mouse.click(candidate.p.x, candidate.p.y, { button: 'right' });
    await sleep(350);
    st = await s.state();
    said = (await toasts(page)).join(' | ');
    const drawn = await s.project(st.waypoint.pos);
    ok(dist(st.waypoint.pos, candidate.first) < 1 && dist(drawn, candidate.p) < 1.5, 'A right-click on the seen slope sets the waypoint exactly there: nothing is nudged toward the hidden ground', `${dist(st.waypoint.pos, candidate.first).toFixed(2)} m from the ground under the pointer, drawn ${dist(drawn, candidate.p).toFixed(2)} px from the click`);
    ok(/near slope/.test(said) && /Classic map/.test(said), 'The map says the ground behind is out of sight and that the Classic map reaches it', said);
  }

  // Clicks land where they are made, zoomed and panned, on open snow, on the wall and at the crests.
  const spots = await page.evaluate(() => {
    const hook = window.__powderhounds;
    const out = [];
    const open = [];
    for (let y = 150; y <= 760; y += 31) {
      for (let x = 380; x <= 1000; x += 37) {
        if (document.elementFromPoint(x, y)?.tagName !== 'CANVAS') continue;
        const hits = hook.sightline({ x, y });
        if (hits.length === 0) continue;
        // Lines of sight that cross a ridge first: steep faces and crests are where a pick goes wrong.
        (hits.length >= 3 ? out : open).push({ x, y, crossings: hits.length });
      }
    }
    const pick = (list, n) => list.filter((_, k) => k % Math.max(1, Math.ceil(list.length / n)) === 0).slice(0, n);
    return [...pick(out, 12), ...pick(open, 6)];
  });
  const check = async (label, list) => {
    let worstPx = 0;
    let worstM = 0;
    let behind = 0;
    let landmarks = 0;
    for (const spot of list) {
      const want = await s.unproject(spot);
      await page.mouse.click(spot.x, spot.y, { button: 'right' });
      await sleep(120);
      const now = await s.state();
      if (!now.waypoint) continue;
      if (now.waypoint.landmarkId) {
        landmarks++;
        continue;
      }
      const drawn = await s.project(now.waypoint.pos);
      const px = dist(drawn, spot);
      // On the drawn hidden traverse the click goes to the route, which is drawn within a pointer's reach of it.
      if (dist(now.waypoint.pos, want) > 1 && info.points.some((p) => dist(p, now.waypoint.pos) < 0.5)) {
        behind++;
        worstPx = Math.max(worstPx, px - 10 * (await s.camera()).zoom);
        continue;
      }
      worstPx = Math.max(worstPx, px);
      worstM = Math.max(worstM, dist(now.waypoint.pos, want));
    }
    ok(list.length >= 8 && worstPx < 1.5 && worstM < 0.5, label, `${list.length} clicks, ${list.filter((x) => x.crossings >= 3).length} through a ridge; worst ${worstPx.toFixed(2)} px and ${worstM.toFixed(2)} m from the ground under the pointer${behind ? `; ${behind} on the drawn hidden route` : ''}${landmarks ? `; ${landmarks} on a landmark` : ''}`);
  };
  await check('Zoomed in on the wall, every right-click sets the waypoint on the ground drawn under the pointer', spots);
  // Pan by dragging, then again.
  await page.mouse.move(700, 500);
  await page.mouse.down();
  await page.mouse.move(640, 430, { steps: 6 });
  await page.mouse.up();
  await s.settle();
  await s.wheelAt(await s.unproject({ x: 700, y: 450 }), 300);
  const panned = await page.evaluate(() => {
    const hook = window.__powderhounds;
    const out = [];
    for (let y = 170; y <= 740 && out.length < 14; y += 70) {
      for (let x = 400; x <= 980 && out.length < 14; x += 83) {
        if (document.elementFromPoint(x, y)?.tagName !== 'CANVAS') continue;
        const hits = hook.sightline({ x, y });
        if (hits.length) out.push({ x, y, crossings: hits.length });
      }
    }
    return out;
  });
  await check('After a drag and a zoom out, clicks still land on the ground drawn under the pointer', panned);

  // The Classic map reaches the hidden ground directly, and the place is the same place on both maps.
  await page.keyboard.press('p');
  await s.mode('classic');
  await s.clickWorld(target, 'right');
  st = await s.state();
  ok(st.waypoint && dist(st.waypoint.pos, target) < 3, 'On the Classic map the same stretch of the traverse is in plain view and takes a waypoint directly', st.waypoint ? `${dist(st.waypoint.pos, target).toFixed(1)} m from the point` : 'no waypoint');
  ok((await behindTags(page)).length === 0, 'The Classic map has nothing behind a ridge: no tags');
  await page.keyboard.press('p');
  await s.mode('dimensional');
  st = await s.state();
  cues = await page.evaluate(() => window.__powderhounds.occlusion().cues);
  ok(st.waypoint && dist(st.waypoint.pos, target) < 3 && cues.includes('waypoint'), 'Back on the Dimensional Map the waypoint is where it was set, tagged behind the ridge');

  // Someone standing on hidden ground. The Lead is put there for the picture: the check is of the drawing.
  const home = { ...st.player.pos };
  const stand = async (pos) => {
    await page.evaluate((p) => {
      const player = window.__powderhounds.state.player;
      player.pos.x = p.x;
      player.pos.y = p.y;
    }, pos);
    await sleep(700);
    const o = await page.evaluate(() => {
      const x = window.__powderhounds.occlusion();
      return { cropped: x.cropped, hidden: x.hidden, cues: x.cues };
    });
    return { ...o, tags: await behindTags(page) };
  };
  const seen = await stand({ x: 1180, y: 1080 });
  ok(!seen.cues.includes('lead') && !seen.tags.some((t) => t.keys.includes('lead')), 'In plain view on North Bowl the Lead is drawn whole, with no tag', `cues ${seen.cues.join(', ') || 'none'}`);
  const gone = await stand(target);
  ok(gone.cues.includes('lead') && gone.hidden >= 1 && gone.tags.some((t) => t.keys.includes('lead') && /You/.test(t.text) && /behind the ridge/.test(t.text)), 'Behind the Hourglass Wall the Lead is not drawn over the wall, and a tag on the map says where they are', gone.tags.map((t) => t.text.trim()).join(' | '));
  await s.shot('lead-behind-the-ridge');
  // Walking up to the crest from behind: first a head above the skyline, then all of them.
  const line = await page.evaluate((from) => {
    const cover = window.__powderhounds.occlusion().cover;
    const out = [];
    // South from the hidden point, toward the camera, until the ground is in sight.
    for (let d = 0; d <= 140; d += 2) out.push({ x: from.x, y: from.y + d, cover: cover({ x: from.x, y: from.y + d }) });
    return out;
  }, target);
  let partly = null;
  for (const p of line.filter((q) => q.cover > 3 && q.cover < 40).sort((a, b) => b.cover - a.cover)) {
    const o = await stand(p);
    if (o.cropped >= 1 && !o.cues.includes('lead')) {
      partly = { p, o };
      break;
    }
  }
  ok(partly !== null, 'Part-way over the crest the Lead is drawn down to the skyline and no further, with no tag while most of them shows', partly ? `ground ${partly.p.cover.toFixed(1)} map units below the skyline; ${partly.o.cropped} sprite cut at it` : 'no such place found on the line to the crest');
  if (partly) await s.shot('lead-at-the-crest');
  await stand(home);

  ok(s.errors.length === 0, 'Hidden ground: no page or console errors', s.errors.slice(0, 2).join(' | '));
  await context.close();
}

/** The developer performance readout: there with ?perf=, absent without it, and never a number it did not measure. */
async function perf(browser, origin) {
  console.log('\nDeveloper performance readout (?perf=1)');
  const plain = [];
  const without = await open(browser, origin, { map: 'dimensional', watch: (url) => plain.push(url) });
  await without.session.mode('dimensional');
  const absent = await without.page.evaluate(() => ({ perf: window.__powderhounds.perf, overlay: document.querySelectorAll('.perf').length }));
  ok(absent.perf === null && absent.overlay === 0 && !plain.some((url) => /perf-[^/]*\.js/.test(url)), 'Without ?perf= there is no readout and its code is not fetched', `${plain.filter((url) => /\.js/.test(url)).length} scripts loaded`);
  await without.context.close();

  const { context, page, session: s } = await open(browser, origin, { settings: { mapMode: 'dimensional' }, query: { perf: '1' } });
  await s.mode('dimensional');
  await page.waitForFunction(() => window.__powderhounds.perf && document.querySelector('.perf'), null, { timeout: 20000 });
  // A little camera work, so there are terrain frames to count.
  await s.wheelAt({ x: 1180, y: 1080 }, -400);
  await s.wheelAt({ x: 1180, y: 1080 }, 400);
  await sleep(600);
  const map = await s.map();
  const snap = await page.evaluate(() => window.__powderhounds.perf.snapshot());
  const text = (await page.textContent('.perf')) ?? '';
  const t = snap.terrain;
  ok(!!t && t.drawCalls === 3 && t.triangles === map.triangles && t.spriteInstances === map.sprites && t.spriteTriangles === map.sprites * 2, 'The readout counts the terrain frame: three draw calls, the mesh triangles and the sprite instances', t ? `${t.drawCalls} draw calls, ${t.triangles} triangles, ${t.spriteInstances} instances` : 'no terrain');
  ok(snap.frame.cpuMs && snap.frame.cpuMs.samples > 5 && snap.frame.cpuMs.mean > 0 && snap.frame.intervalMs && t.submitMs && t.submitMs.samples > 0, 'CPU frame time, frame spacing and the terrain submit time are measured', `cpu ${snap.frame.cpuMs?.mean} ms over ${snap.frame.cpuMs?.samples} frames; submit ${t.submitMs?.mean} ms over ${t.submitMs?.samples} terrain frames`);
  const steps = Object.values(snap.build.steps).reduce((a, b) => a + b, 0);
  ok(snap.build.totalMs > 0 && Math.abs(steps - snap.build.totalMs) < Math.max(5, snap.build.totalMs * 0.02), 'Terrain build time is reported with its steps, and they add up', `${snap.build.totalMs} ms: ${Object.entries(snap.build.steps).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  const m = snap.memory.terrain;
  ok(m.total === m.vertices + m.indices + m.instances + m.textures + m.framebuffer && m.indices === t.triangles * 12 && m.textures > 0 && m.framebuffer > 0 && snap.memory.gameTextures > 0, 'GPU memory is estimated from what was uploaded: mesh, indices, sprites, textures and the canvas', `${(m.total / 1048576).toFixed(1)} MB terrain, ${(snap.memory.gameTextures / 1048576).toFixed(1)} MB game atlases`);
  ok(typeof snap.overlayDrawCalls === 'number' && snap.overlayDrawCalls > 0, 'The game canvas\'s own draw calls are counted', `${snap.overlayDrawCalls} in the last frame`);
  ok(snap.stalls.overMs === 50 && typeof snap.stalls.frames === 'number' && (snap.stalls.longTasks === null || typeof snap.stalls.longTasks === 'number'), 'Main-thread stalls are counted: frames over 50 ms apart, and long tasks where the browser reports them', `${snap.stalls.frames} frames, ${snap.stalls.longTasks ?? 'n/a'} long tasks in ${(snap.stalls.watchedMs / 1000).toFixed(1)} s`);
  // GPU time is a measurement or it is absent. It is never made up from the CPU time.
  const gpuHonest = snap.gpu.timerQuery ? t.gpuMs === null || t.gpuMs.samples > 0 : t.gpuMs === null && /no timer query/.test(text);
  ok(gpuHonest, 'GPU frame time comes from the timer query or is reported as unavailable', snap.gpu.timerQuery ? `timer query present: ${t.gpuMs ? `${t.gpuMs.mean} ms over ${t.gpuMs.samples} frames` : 'no sample yet'}` : 'no timer query here');
  ok(!snap.gpu.software || /not GPU numbers/.test(text), 'On software WebGL the readout says its numbers are not GPU numbers', snap.gpu.renderer);
  ok(/draws\s+terrain 3/.test(text) && /memory est\./.test(text) && /build/.test(text) && /stalls/.test(text), 'The overlay shows draw calls, triangles, build time, memory and stalls');
  await s.shot('perf-overlay');

  // The overlay is not the map: pressing its button selects nothing.
  const before = await s.state();
  await page.click('.perf [data-perf="copy"]');
  await sleep(300);
  const after = await s.state();
  ok((await s.controls()).selection.zone === null && JSON.stringify(after.waypoint) === JSON.stringify(before.waypoint), 'A press on the overlay does not reach the map');

  const cam0 = await s.settle();
  const report = await page.evaluate(() => window.__powderhounds.perf.benchmark({ seconds: 3 }));
  const cam1 = await s.settle();
  ok(!report.error && report.benchmark.frames > 0 && report.terrain.submitMs.samples > 0 && report.benchmark.finishedFrameMs.fitted > 0 && report.benchmark.finishedFrameMs.zoomed > 0, 'The benchmark flies its camera path and reports the frames it drew', report.error ?? `${report.benchmark.frames} frames in ${report.benchmark.seconds} s; finished frame ${report.benchmark.finishedFrameMs.fitted} ms fitted, ${report.benchmark.finishedFrameMs.zoomed} ms zoomed`);
  ok(Math.abs(cam1.zoom - cam0.zoom) < 1e-4 && Math.abs(cam1.x - cam0.x) < 0.5 && Math.abs(cam1.y - cam0.y) < 0.5, 'and puts the camera back where it was');
  ok(!report.error && (!report.gpu.software || /not measurements of graphics hardware/.test(report.benchmark.note)), 'A benchmark on software WebGL is labelled as not a hardware measurement', report.error ?? report.benchmark.note);
  await page.keyboard.press('p');
  await s.mode('classic');
  const refused = await page.evaluate(() => window.__powderhounds.perf.benchmark({ seconds: 1 }));
  ok(!!refused.error && /Dimensional Map/.test(refused.error), 'On the Classic map the benchmark says what it needs instead of reporting nothing', refused.error ?? 'ran');
  ok(s.errors.length === 0, 'Readout: no page or console errors', s.errors.slice(0, 2).join(' | '));
  await context.close();
}

/**
 * The fitted map in windows of other sizes. The camera looks along the slope, so places up and down the hill
 * from each other are drawn closer together than on the flat sheet, and closer still in a small window: at
 * 1024 x 600 the Bowl Gate marker is under 20 px from North Bowl's name. Each must still be the one a click
 * on it selects.
 */
async function sizes(browser, origin) {
  console.log('\n== Dimensional Map: clicks on the fitted map at other window sizes ==');
  const { context, page, session: s } = await open(browser, origin, { map: 'dimensional' });
  await s.mode('dimensional');
  for (const [w, h] of [
    [1024, 600],
    [1100, 700],
    [1280, 720],
    [1600, 1000],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await sleep(400);
    const cam = await s.settle();
    const fit = await s.fit();
    ok(Math.abs(cam.zoom - fit.zoom) < 1e-4 && !fit.adjusted, `${w}x${h}: the map is fitted to the window`, `zoom ${cam.zoom.toFixed(4)}`);
    const gate = await s.project(LANDMARKS['bowl-gate'].pos);
    const bowl = await s.project(ZONES['north-bowl'].pos);
    const wrongZones = [];
    for (const [id, zone] of Object.entries(ZONES)) {
      await s.clickWorld(zone.pos);
      const sel = (await s.controls()).selection;
      if (sel.zone !== id || sel.landmark) wrongZones.push(`${zone.name} gave ${sel.landmark ?? sel.zone ?? 'nothing'}`);
    }
    ok(wrongZones.length === 0, `${w}x${h}: a click on each zone's name selects that zone`, wrongZones.join('; ') || `Bowl Gate is ${Math.round(dist(gate, bowl))} px from North Bowl's name`);
    const wrongMarks = [];
    let clicked = 0;
    for (const [id, place] of Object.entries(LANDMARKS)) {
      if (!(await s.onCanvas(await s.project(place.pos)))) continue;
      await s.clickWorld(place.pos);
      clicked++;
      const sel = (await s.controls()).selection;
      if (sel.landmark !== id) wrongMarks.push(`${place.name} gave ${sel.landmark ?? sel.zone ?? 'nothing'}`);
    }
    ok(wrongMarks.length === 0 && clicked >= 12, `${w}x${h}: a click on each landmark's marker selects that landmark`, wrongMarks.join('; ') || `${clicked} landmarks`);
    await page.click('[data-act="deselect"]').catch(() => {});
    await sleep(300);
  }
  ok(s.errors.length === 0, 'Other window sizes: no page or console errors', s.errors.slice(0, 2).join(' | '));
  await context.close();
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const { server, origin } = ORIGIN ? { server: null, origin: ORIGIN.replace(/\/$/, '') } : await serveRepo();
  console.log(`PowderHounds terrain check against ${origin}/powderhounds/`);
  const browser = await chromium.launch({ executablePath: CHROME, args: CHROME_ARGS });
  const sections = { dimensional, toggle, scenarios, phone, fallback, detail, occlusion, perf, sizes };
  try {
    for (const [name, run] of Object.entries(sections)) {
      if (ONLY && ONLY !== name) continue;
      await run(browser, origin);
    }
  } finally {
    await browser.close();
    server?.close();
  }
  const failed = results.filter((r) => !r.pass);
  await writeFile(join(OUT, 'summary.json'), JSON.stringify({ total: results.length, failed: failed.map((f) => `${f.label}${f.detail ? ` (${f.detail})` : ''}`), ...report }, null, 2));
  console.log(`\n${results.length - failed.length} of ${results.length} terrain checks passed.`);
  if (failed.length) {
    for (const f of failed) console.log(`  - ${f.label}${f.detail ? ` (${f.detail})` : ''}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
