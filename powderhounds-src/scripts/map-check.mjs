// Map check: screenshots and interaction checks for the operations map and the
// field view, in system Chrome against the committed build.
//
//   node scripts/map-check.mjs --tag after            screenshots plus checks
//   node scripts/map-check.mjs --tag before --shots   screenshots only (works on older builds)
//   node scripts/map-check.mjs --out /some/dir        where the PNGs go (default e2e-output/map)
//
// Like e2e.mjs it reads only the public state on window.__powderhounds and
// drives the game with real mouse and keyboard input.

import { chromium } from 'playwright-core';
import { withMap } from './map-mode.mjs';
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
const TAG = arg('tag', 'after');
const SHOTS_ONLY = args.includes('--shots');
const OUT = resolve(arg('out', join(here, '..', 'e2e-output', 'map')));
const CHROME = process.env.CHROME ?? '/usr/local/bin/google-chrome';
const SPEED = 4;

const PLACES = {
  summit: { x: 1790, y: 800 },
  'base-lodge': { x: 1450, y: 4500 },
  'aid-station': { x: 1930, y: 4460 },
  'patrol-hut': { x: 960, y: 4330 },
  'tower-three': { x: 1710, y: 2485 },
  'timberline-cache': { x: 2360, y: 1940 },
  'north-bowl': { x: 1180, y: 1080 },
  'kestrel-chutes': { x: 2520, y: 960 },
  'spruce-glades': { x: 2590, y: 2800 },
  hourglass: { x: 400, y: 1010 },
};
/** Cache Road and the High Traverse: the cat track from the hut to Timberline Cache. */
const CAT_TRACK = [
  { x: 985, y: 4418 },
  { x: 1080, y: 3950 },
  { x: 1280, y: 3400 },
  { x: 1500, y: 2900 },
  { x: 1680, y: 2540 },
  { x: 2050, y: 2500 },
  { x: 2172, y: 2200 },
  { x: 2260, y: 1995 },
];

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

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
  project(pos) {
    return this.page.evaluate((p) => window.__powderhounds.project(p), pos);
  }
  /** Map labels with their screen rectangles: [{ id, text, status, leader, x, y, w, h }]. */
  labels() {
    return this.page.evaluate(() => window.__powderhounds.labelBoxes?.() ?? null);
  }
  fit() {
    return this.page.evaluate(() => window.__powderhounds.fit?.() ?? null);
  }
  map() {
    return this.page.evaluate(() => ({ ...window.__powderhounds.map }));
  }
  onCanvas(point) {
    return this.page.evaluate(({ x, y }) => x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight && document.elementFromPoint(x, y)?.tagName === 'CANVAS', point);
  }
  /** Wait until the camera has held still for three samples in a row. Software rendering can be slower than one sample. */
  async settle() {
    const software = (await this.map()).software;
    if (software) await sleep(1200);
    let last = await this.camera();
    let still = 0;
    for (let i = 0; i < 120; i++) {
      // SwiftShader can take about a second to produce a terrain frame. Sampling faster can
      // mistake a blocked renderer for a camera that has actually settled.
      await sleep(software ? 1200 : 90);
      const next = await this.camera();
      still = Math.abs(next.zoom - last.zoom) < 1e-5 && Math.abs(next.x - last.x) < 0.01 && Math.abs(next.y - last.y) < 0.01 ? still + 1 : 0;
      last = next;
      if (still >= 3) return next;
    }
    return last;
  }
  async setView(view) {
    const now = await this.page.evaluate(() => window.__powderhounds.view);
    if (now !== view) await this.page.keyboard.press('m');
    await this.page.waitForFunction((v) => window.__powderhounds.view === v && Math.abs(window.__powderhounds.camera.blend - (v === 'ops' ? 1 : 0)) < 0.01, view, { timeout: 15000 });
    await this.settle();
  }
  async clickWorld(pos, button = 'left') {
    await this.settle();
    const p = await this.project(pos);
    if (!(await this.onCanvas(p))) throw new Error(`World point ${Math.round(pos.x)},${Math.round(pos.y)} is not clickable at ${Math.round(p.x)},${Math.round(p.y)}`);
    await this.page.mouse.click(p.x, p.y, { button });
    await sleep((await this.map()).software ? 350 : 120);
    return p;
  }
  async shot(name) {
    const file = join(OUT, `${TAG}-${name}.png`);
    await this.page.screenshot({ path: file });
    console.log(`  shot  ${file}`);
    return file;
  }
  async until(test, label, timeout = 60000) {
    const deadline = Date.now() + timeout;
    for (;;) {
      const s = await this.state();
      if (await test(s)) return s;
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
      await sleep(120);
    }
  }
  /** Count pixels of a colour family in a box around a screen point. */
  async pixelsNear(point, radius, family) {
    const png = await this.page.screenshot({ clip: { x: Math.max(0, point.x - radius), y: Math.max(0, point.y - radius), width: radius * 2, height: radius * 2 } });
    return this.page.evaluate(
      async ({ b64, family }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0);
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          if (family === 'amber' && r > 215 && g > 130 && g < 215 && b < 110) n++;
          if (family === 'red' && r > 190 && g < 110 && b < 110) n++;
        }
        return n;
      },
      { b64: png.toString('base64'), family },
    );
  }
}

async function open(browser, origin, width, height, query = '') {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(withMap(`${origin}/powderhounds/${query}`));
  await page.waitForFunction(() => window.__powderhounds && !document.getElementById('boot'), null, { timeout: 30000 });
  const session = new Session(page, errors);
  // The opening screen first, then the storm board.
  await page.click('#start-patrol');
  await page.waitForFunction(() => document.getElementById('title').hidden, null, { timeout: 5000 });
  await page.click('[data-act="close-overlay"]');
  await session.setView('ops');
  return { context, session };
}

/** The screen rectangle left for the map between the HUD panels. */
function mapArea(page) {
  return page.evaluate(() => {
    const rect = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? { left: r.left, right: r.right, top: r.top, bottom: r.bottom } : null;
    };
    return { party: rect('.party'), panel: rect('.panel'), abilities: rect('.abilities'), status: rect('.status'), width: window.innerWidth, height: window.innerHeight };
  });
}

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

async function framingChecks(s, name) {
  const page = s.page;
  const area = await mapArea(page);
  const points = {};
  for (const id of ['summit', 'base-lodge', 'aid-station', 'patrol-hut', 'timberline-cache', 'north-bowl', 'kestrel-chutes', 'spruce-glades', 'hourglass']) points[id] = await s.project(PLACES[id]);
  const clear = {};
  for (const [id, p] of Object.entries(points)) clear[id] = await s.onCanvas(p);
  const hidden = Object.entries(clear).filter(([, v]) => !v).map(([id]) => id);
  ok(hidden.length === 0, `${name}: summit, Base Lodge and every zone are on the map and clear of the HUD`, hidden.length ? `covered: ${hidden.join(', ')}` : `summit y ${Math.round(points.summit.y)}, lodge y ${Math.round(points['base-lodge'].y)}`);

  const fit = await s.fit();
  if (fit) {
    const cam = await s.camera();
    ok(Math.abs(cam.zoom - fit.zoom) < 1e-4, `${name}: default zoom is the fitted zoom`, `zoom ${cam.zoom.toFixed(4)}`);
    const corners = [await s.project({ x: 0, y: fit.top }), await s.project({ x: 3200, y: fit.bottom })];
    const inside = corners[0].y >= (area.status?.bottom ?? 0) - 1 && corners[1].y <= (area.abilities?.top ?? area.height) + 1;
    ok(inside, `${name}: the resort fits between the status bar and the ability bar`, `resort ${Math.round(corners[0].y)}..${Math.round(corners[1].y)} px, clear ${Math.round(area.status?.bottom ?? 0)}..${Math.round(area.abilities?.top ?? area.height)} px`);
    const wide = (await s.project({ x: 3200, y: 0 })).x - (await s.project({ x: 0, y: 0 })).x;
    const tall = (await s.project({ x: 0, y: 4800 })).y - (await s.project({ x: 0, y: 0 })).y;
    const dimensional = (await s.map()).mode === 'dimensional';
    const proportional = Math.abs(wide / tall - 3200 / 4800) < 0.001;
    ok(dimensional ? !proportional : proportional, `${name}: ${dimensional ? 'the terrain projection changes the flat sheet proportions' : 'the mountain keeps its proportions'}`, `${Math.round(wide)} x ${Math.round(tall)} px`);
  }

  const labels = await s.labels();
  if (labels) {
    const find = (text) => labels.find((l) => l.text === text);
    const pairs = [
      ['Hourglass Gully', 'North Bowl'],
      ['Base Lodge', 'Base Aid Station'],
    ];
    for (const [a, b] of pairs) {
      const la = find(a);
      const lb = find(b);
      ok(!!la && !!lb && !overlap(la, lb), `${name}: "${a}" and "${b}" are both shown and do not overlap`, la && lb ? `${a} at ${Math.round(la.x)},${Math.round(la.y)} ${Math.round(la.w)}x${Math.round(la.h)}; ${b} at ${Math.round(lb.x)},${Math.round(lb.y)} ${Math.round(lb.w)}x${Math.round(lb.h)}` : 'missing');
    }
    const clashes = [];
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) if (overlap(labels[i], labels[j])) clashes.push(`${labels[i].text} / ${labels[j].text}`);
    }
    ok(clashes.length === 0, `${name}: no two visible map labels overlap`, clashes.slice(0, 4).join('; '));
    const names = labels.map((l) => l.text);
    const need = ['North Bowl', 'Kestrel Chutes', 'Spruce Glades', 'Hourglass Gully', 'Base Lodge', 'Tower Three', 'Timberline Cache', 'Spruce Line'];
    const missing = need.filter((n) => !names.includes(n));
    ok(missing.length === 0, `${name}: zone names and the memorable landmarks are labelled at default zoom`, missing.length ? `missing ${missing.join(', ')}` : `${labels.length} labels`);
    ok(!labels.some((l) => /^OPEN$/.test(l.status ?? '') || /\bOPEN\b/.test(l.text)), `${name}: no oversized OPEN text on the zones`);
  }

  // The cat track from the hut to Timberline Cache stays on screen and clear of the HUD the whole way.
  let covered = 0;
  for (const p of CAT_TRACK) if (!(await s.onCanvas(await s.project(p)))) covered++;
  ok(covered === 0, `${name}: Cache Road can be traced from Base Lodge to Timberline Cache without panning`, covered ? `${covered} of ${CAT_TRACK.length} points covered` : '');
}

async function briefingShots(browser, origin) {
  for (const [w, h] of [
    [1366, 900],
    [1920, 1080],
  ]) {
    console.log(`\n== Briefing map ${w}x${h} ==`);
    const { context, session: s } = await open(browser, origin, w, h);
    await s.shot(`briefing-map-${w}x${h}`);
    if (!SHOTS_ONLY) {
      await framingChecks(s, `${w}x${h}`);
      ok(s.errors.length === 0, `${w}x${h}: no page or console errors`, s.errors.slice(0, 2).join(' | '));
    }
    await context.close();
  }
}

async function narrow(browser, origin) {
  console.log('\n== Narrow 390x844 ==');
  const { context, session: s } = await open(browser, origin, 390, 844);
  await s.shot('narrow-briefing-390x844');
  if (!SHOTS_ONLY) {
    const page = s.page;
    const toggle = await page.$('[data-act="panel-toggle"]');
    ok(!!toggle, 'narrow: the briefing panel has a collapse control');
    if (toggle) {
      const before = await page.evaluate(() => document.querySelector('.panel')?.getBoundingClientRect().height ?? 0);
      const expanded = await page.evaluate(() => document.querySelector('[data-act="panel-toggle"]')?.getAttribute('aria-expanded'));
      if (expanded === 'true') await page.click('[data-act="panel-toggle"]');
      await s.settle();
      const after = await page.evaluate(() => document.querySelector('.panel')?.getBoundingClientRect().height ?? 0);
      ok(after < 90, 'narrow: collapsed, the briefing is a single header row', `${Math.round(before)} px -> ${Math.round(after)} px`);
      await s.shot('narrow-collapsed-390x844');
      await framingChecks(s, 'narrow collapsed');
      ok(await page.isVisible('.topbtns [data-act="view"]'), 'narrow: the map/field toggle is still there');
      ok(await page.isVisible('[data-act="fit"]'), 'narrow: Fit Resort is on screen');
      ok(await page.isVisible('.abilities'), 'narrow: the ability bar is still there');
      // A tap on the map selects a zone while the briefing is collapsed.
      await s.clickWorld(PLACES['north-bowl']);
      await page.waitForSelector('.panel--zone', { timeout: 4000 });
      ok(((await page.textContent('.panel--zone h2')) ?? '') === 'North Bowl', 'narrow: tapping North Bowl on the collapsed map selects it');
      await s.shot('narrow-zone-390x844');
      await page.click('[data-act="deselect"]');
      await page.click('[data-act="panel-toggle"]');
      await s.settle();
      const reopened = await page.evaluate(() => document.querySelector('.panel')?.getBoundingClientRect().height ?? 0);
      ok(reopened > 200, 'narrow: the briefing expands again', `${Math.round(reopened)} px`);
    }
    ok(s.errors.length === 0, 'narrow: no page or console errors', s.errors.slice(0, 2).join(' | '));
  }
  await context.close();
}

async function interaction(browser, origin) {
  console.log('\n== Interaction 1366x900 ==');
  const { context, session: s } = await open(browser, origin, 1366, 900, `?speed=${SPEED}`);
  const page = s.page;

  // Pan and zoom survive opening and closing an info panel.
  const fit0 = await s.camera();
  const at = await s.project({ x: 1500, y: 1500 });
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -420);
  await s.settle();
  const start = await s.project({ x: 1700, y: 1900 });
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y + 40, { steps: 6 });
  await page.mouse.up();
  const moved = await s.settle();
  ok(moved.zoom > fit0.zoom * 1.3, 'Scroll zooms the map in', `${fit0.zoom.toFixed(3)} -> ${moved.zoom.toFixed(3)}`);

  await s.clickWorld(PLACES['north-bowl']);
  await page.waitForSelector('.panel--zone');
  const open1 = await s.settle();
  ok(((await page.textContent('.panel--zone h2')) ?? '') === 'North Bowl', 'After zoom and pan, a click on North Bowl selects North Bowl');
  ok(Math.abs(open1.zoom - moved.zoom) < 1e-4 && Math.abs(open1.x - moved.x) < 0.5 && Math.abs(open1.y - moved.y) < 0.5, 'Opening the zone panel keeps the pan and zoom', `dx ${(open1.x - moved.x).toFixed(2)}, dy ${(open1.y - moved.y).toFixed(2)}`);
  await page.click('[data-act="deselect"]');
  const closed1 = await s.settle();
  ok(Math.abs(closed1.zoom - moved.zoom) < 1e-4 && Math.abs(closed1.x - moved.x) < 0.5 && Math.abs(closed1.y - moved.y) < 0.5, 'Closing the panel keeps the pan and zoom');

  for (const [id, title] of [
    ['kestrel-chutes', 'Kestrel Chutes'],
    ['hourglass', 'Hourglass Gully'],
  ]) {
    const p = await s.project(PLACES[id]);
    if (!(await s.onCanvas(p))) continue;
    await s.clickWorld(PLACES[id]);
    await page.waitForSelector('.panel--zone');
    ok(((await page.textContent('.panel--zone h2')) ?? '') === title, `Zoomed and panned: a click on ${title} selects ${title}`);
    await page.click('[data-act="deselect"]');
  }

  // Fit Resort brings the whole mountain back.
  await page.click('[data-act="fit"]');
  await page.waitForFunction(() => !window.__powderhounds.fit().adjusted, null, { timeout: 60000 });
  const refit = await s.settle();
  ok(Math.abs(refit.zoom - fit0.zoom) < 1e-4 && Math.abs(refit.x - fit0.x) < 0.5 && Math.abs(refit.y - fit0.y) < 0.5, 'Fit Resort returns to the fitted view', `zoom ${refit.zoom.toFixed(4)}`);

  // Decorative terrain around the resort does nothing when clicked.
  const outside = await s.project({ x: -160, y: 2400 });
  if (await s.onCanvas(outside)) {
    await s.clickWorld(PLACES['north-bowl']);
    await page.waitForSelector('.panel--zone');
    await page.mouse.click(outside.x, outside.y);
    await sleep((await s.map()).software ? 1200 : 150);
    ok(!(await page.$('.panel--zone, .panel--landmark')), 'A click on the decorative foothills selects nothing');
    const before = await s.state();
    await page.mouse.click(outside.x, outside.y, { button: 'right' });
    await sleep((await s.map()).software ? 1200 : 150);
    const after = await s.state();
    ok(JSON.stringify(after.waypoint) === JSON.stringify(before.waypoint), 'A right-click on the decorative foothills sets no waypoint');
  }

  // Resize: zone clicks still land.
  for (const [w, h] of [
    [1100, 700],
    [1600, 1000],
    [1366, 900],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await sleep((await s.map()).software ? 1200 : 250);
    await s.settle();
    for (const [id, title] of [
      ['north-bowl', 'North Bowl'],
      ['spruce-glades', 'Spruce Glades'],
    ]) {
      await s.clickWorld(PLACES[id]);
      await page.waitForSelector('.panel--zone');
      const got = (await page.textContent('.panel--zone h2')) ?? '';
      ok(got === title, `After resizing to ${w}x${h}, a click on ${title} selects ${title}`, got);
      await page.click('[data-act="deselect"]');
      await sleep(80);
    }
  }
  await s.shot('fit-after-resize-1366x900');

  // Select North Bowl, set a waypoint, and find it in the same place in the field view.
  await s.clickWorld(PLACES['north-bowl']);
  await page.waitForSelector('.panel--zone');
  await s.shot('north-bowl-selected-1366x900');
  await page.click('[data-act="zone"][data-action="waypoint"]');
  await sleep(150);
  let st = await s.state();
  ok(st.waypoint && st.waypoint.pos.x === PLACES['north-bowl'].x && st.waypoint.pos.y === PLACES['north-bowl'].y, 'Waypoint is stored at the North Bowl anchor in world coordinates', JSON.stringify(st.waypoint?.pos));
  const flagOps = await s.pixelsNear(await s.project(st.waypoint.pos), 26, 'amber');
  ok(flagOps > 4, 'Map: the waypoint flag is drawn at the North Bowl anchor', `${flagOps} amber px`);
  await s.shot('north-bowl-waypoint-1366x900');
  await page.click('[data-act="deselect"]');

  // Head out and ride to Tower Three.
  await page.click('[data-act="stage"][data-staged="0"]');
  await page.click('[data-act="head-out"]');
  await s.until((x) => x.phase === 'opening', 'opening phase');
  await s.setView('field');
  if (await page.isVisible('[data-act="hint-ok"]')) await page.click('[data-act="hint-ok"]');
  for (let i = 0; i < 60; i++) {
    st = await s.state();
    if (dist(st.player.pos, st.snowmobile.pos) < 42) break;
    const p = await s.project(st.snowmobile.pos);
    await page.mouse.click(p.x, p.y);
    await sleep(250);
  }
  await page.keyboard.press('e');
  await s.until((x) => x.player.mode === 'snowmobile', 'mounted', 8000);

  await s.setView('ops');
  await s.clickWorld(PLACES['tower-three']);
  await page.waitForSelector('.panel--landmark');
  ok(((await page.textContent('.panel--landmark h2')) ?? '') === 'Tower Three', 'A click on the Tower Three marker selects Tower Three');
  await page.click('[data-act="landmark-waypoint"]');
  await page.click('[data-act="deselect"]');
  await page.keyboard.press('g');
  await sleep(300);
  await s.shot('route-to-tower-three-1366x900');
  await s.setView('field');
  await s.until((x) => dist(x.player.pos, PLACES['tower-three']) < 90, 'arrive at Tower Three', 120000);
  await sleep(600);
  await s.settle();
  const t3 = await s.project(PLACES['tower-three']);
  const amber = await s.pixelsNear({ x: t3.x, y: t3.y - 40 }, 60, 'amber');
  ok(amber > 20, 'Field: the amber-banded Tower Three stands where the map put it', `${amber} amber px`);
  await s.shot('field-tower-three-1366x900');

  // Back to North Bowl: ride up, and find the waypoint flag at the same world point in the field view.
  await s.setView('ops');
  await s.clickWorld(PLACES['north-bowl'], 'right');
  await sleep(150);
  st = await s.state();
  const wp = st.waypoint.pos;
  ok(dist(wp, PLACES['north-bowl']) < 12, 'Right-click on North Bowl sets the waypoint under the cursor', `${Math.round(wp.x)},${Math.round(wp.y)}`);
  await page.keyboard.press('g');
  await s.setView('field');
  let last = null;
  let still = 0;
  for (let i = 0; i < 900; i++) {
    st = await s.state();
    if (dist(st.player.pos, wp) < 520) break;
    still = last && dist(last, st.player.pos) < 0.5 ? still + 1 : 0;
    last = st.player.pos;
    if (still > 14) break;
    await sleep(150);
  }
  // The snowmobile stops where the route network ends. Walk the rest of the way, as a player would.
  st = await s.state();
  if (dist(st.player.pos, wp) > 240) {
    await page.keyboard.press('e');
    await s.until((x) => x.player.mode === 'foot', 'dismounted', 8000);
    for (let i = 0; i < 240; i++) {
      st = await s.state();
      const gap = dist(st.player.pos, wp);
      if (gap < 200) break;
      const here = await s.project(st.player.pos);
      const there = await s.project(wp);
      const reach = Math.min(170, Math.hypot(there.x - here.x, there.y - here.y));
      const len = Math.hypot(there.x - here.x, there.y - here.y) || 1;
      await page.mouse.click(here.x + ((there.x - here.x) / len) * reach, here.y + ((there.y - here.y) / len) * reach);
      await sleep(300);
    }
  }
  await sleep(500);
  await s.settle();
  const flag = await s.project(wp);
  if (await s.onCanvas(flag)) {
    const amberFlag = await s.pixelsNear({ x: flag.x + 8, y: flag.y - 24 }, 40, 'amber');
    ok(amberFlag > 40, 'Field: the North Bowl waypoint flag stands at the same world point the map used', `${amberFlag} amber px at ${Math.round(flag.x)},${Math.round(flag.y)}`);
  } else {
    ok(false, 'Field: the North Bowl waypoint is on screen', `${Math.round(flag.x)},${Math.round(flag.y)}; player ${Math.round(st.player.pos.x)},${Math.round(st.player.pos.y)}`);
  }
  await s.shot('field-north-bowl-waypoint-1366x900');

  // A closure made on the map is the same closure in the field. The player is standing in North
  // Bowl after the waypoint check, so use the empty Spruce Glades rather than asking to close
  // terrain around the patroller.
  await s.setView('ops');
  await s.clickWorld(PLACES['spruce-glades']);
  await page.waitForFunction(() => document.querySelector('.panel--zone h2')?.textContent === 'Spruce Glades', null, { timeout: 30000 });
  await s.until((x) => x.zones['spruce-glades'].guestsInside === 0, 'Spruce Glades empty', 90000);
  if ((await s.state()).zones['spruce-glades'].status !== 'open') {
    await page.click('[data-act="zone"][data-action="reopen"]');
    await s.until((x) => x.zones['spruce-glades'].status === 'open', 'Spruce Glades reopened', 30000);
  }
  await page.click('[data-act="zone"][data-action="close"]');
  await page.waitForSelector('.panel--zone .chip--closed');
  await page.click('[data-act="deselect"]');
  await sleep(200);
  await s.shot('north-bowl-closed-1366x900');
  const labels = await s.labels();
  const glades = labels?.find((l) => l.text === 'Spruce Glades');
  ok(glades?.status === 'CLOSED', 'Map: Spruce Glades carries an explicit CLOSED chip', glades?.status ?? '');
  const oob = labels?.find((l) => l.text === 'Hourglass Gully');
  ok(oob?.status === 'OUT OF BOUNDS', 'Map: Hourglass Gully carries an explicit OUT OF BOUNDS chip', oob?.status ?? '');

  ok(s.errors.length === 0, 'interaction: no page or console errors', s.errors.slice(0, 2).join(' | '));
  await context.close();
}

/** Tower Three in the field view on an untouched shift, for the before/after pair. */
async function fieldShot(browser, origin) {
  console.log('\n== Field view at Tower Three 1366x900 ==');
  const { context, session: s } = await open(browser, origin, 1366, 900, `?speed=${SPEED}`);
  const page = s.page;
  await page.click('[data-act="stage"][data-staged="0"]');
  await page.click('[data-act="head-out"]');
  await s.until((x) => x.phase === 'opening', 'opening phase');
  await s.setView('field');
  if (await page.isVisible('[data-act="hint-ok"]')) await page.click('[data-act="hint-ok"]');
  await s.shot('field-patrol-hut-1366x900');
  for (let i = 0; i < 60; i++) {
    const st = await s.state();
    if (dist(st.player.pos, st.snowmobile.pos) < 42) break;
    const p = await s.project(st.snowmobile.pos);
    await page.mouse.click(p.x, p.y);
    await sleep(250);
  }
  await page.keyboard.press('e');
  await s.until((x) => x.player.mode === 'snowmobile', 'mounted', 8000);
  await s.setView('ops');
  await s.clickWorld(PLACES['tower-three']);
  await page.waitForSelector('.panel--landmark');
  await page.click('[data-act="landmark-waypoint"]');
  await page.click('[data-act="deselect"]');
  await page.keyboard.press('g');
  await s.setView('field');
  await s.until((x) => dist(x.player.pos, PLACES['tower-three']) < 90, 'arrive at Tower Three', 120000);
  await sleep(600);
  await s.settle();
  await s.shot('field-tower-three-1366x900');
  await context.close();
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const { server, origin } = await serveRepo();
  console.log(`PowderHounds map check (${TAG}) against ${origin}/powderhounds/`);
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    await briefingShots(browser, origin);
    await narrow(browser, origin);
    if (SHOTS_ONLY) await fieldShot(browser, origin);
    else await interaction(browser, origin);
  } finally {
    await browser.close();
    server.close();
  }
  const failed = results.filter((r) => !r.pass);
  await writeFile(join(OUT, `${TAG}-summary.json`), JSON.stringify({ tag: TAG, total: results.length, failed: failed.map((f) => `${f.label}${f.detail ? ` (${f.detail})` : ''}`) }, null, 2));
  if (!SHOTS_ONLY) console.log(`\n${results.length - failed.length} of ${results.length} map checks passed.`);
  if (failed.length) {
    for (const f of failed) console.log(`  - ${f.label}${f.detail ? ` (${f.detail})` : ''}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
