// Browser check: plays whole shifts in the built game with real keyboard and
// mouse input, in system Chrome, and asserts on what a player can see.
//
//   node scripts/e2e.mjs                 serve the repo root, play every scenario
//   node scripts/e2e.mjs --only staged   one scenario (staged, base, air, narrow, one, two, three, two-touch)
//   node scripts/e2e.mjs --url http://localhost:5199/powderhounds/   use a running server
//   node scripts/e2e.mjs --speed 1       real-time pacing (default 3: the game's ?speed= time scale)
//
// The script reads the same public state the HUD reads (window.__powderhounds).
// It has no access to the buried position and has to find the guest the way a
// player does: send Moxie, walk to her alert, home in with the probe.

import { chromium } from 'playwright-core';
import { withMap } from './map-mode.mjs';
import { patient, pause as sleep, steady, watch } from './frames.mjs';
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = resolve(here, '..', '..');
const outDir = resolve(here, '..', 'e2e-output');

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const SPEED = Number(arg('speed', '3'));
const ONLY = arg('only', null);
const CHROME = process.env.CHROME ?? '/usr/local/bin/google-chrome';

const DEFAULT_SEED = 'STORMLINE-0412';
const ALTERNATE_SEED = 'CLEARING-0907';
// The local fixtures: seeds known to bury one, two and three people. Opened as ?fixture=one|two|three.
const FIXTURES = { one: 'RESCUE-ONE-01', two: 'RESCUE-TWO-07', three: 'RESCUE-THREE-31' };
/** The drone pad beside the Patrol Hut. */
const DRONE_PAD = { x: 866, y: 4404 };
const FLIGHT_STAGES = ['launching', 'en-route', 'scanning', 'returning', 'landed'];

// World coordinates of named places, read from the page's landmark panel flow where possible.
const PLACES = {
  'bowl-shoulder': { x: 1200, y: 540 },
  'kestrel-notch': { x: 2400, y: 470 },
  'tower-three': { x: 1680, y: 2540 },
  'spruce-line': { x: 1320, y: 2262 },
  'north-bowl': { x: 1180, y: 1080 },
  'kestrel-chutes': { x: 2520, y: 960 },
  hourglass: { x: 400, y: 1010 },
  'bowl-bench': { x: 990, y: 1790 },
  'bench-lz': { x: 960, y: 1935 },
  'hourglass-toe': { x: 640, y: 2250 },
  'aid-station': { x: 1930, y: 4460 },
  aid: { x: 1880, y: 4392 },
  'timberline-cache': { x: 2360, y: 1940 },
  'base-lodge': { x: 1450, y: 4500 },
};
const TOE_ENTRY = [
  { x: 640, y: 2250 },
  { x: 560, y: 2185 },
  { x: 500, y: 2080 },
];
const TOE_TRAIL = [
  { x: 640, y: 2250 },
  { x: 770, y: 2232 },
  { x: 905, y: 2080 },
  { x: 990, y: 1790 },
];

const ZONE_NAMES = { 'north-bowl': 'North Bowl', 'kestrel-chutes': 'Kestrel Chutes' };

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.map': 'application/json' };

/** A plain static server over the repo root, the way the site is hosted: directories resolve to index.html, nothing else is rewritten. */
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

class Check {
  constructor(name) {
    this.name = name;
    this.results = [];
  }
  ok(condition, label, detail = '') {
    this.results.push({ pass: !!condition, label, detail });
    console.log(`  ${condition ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
    return !!condition;
  }
  note(label) {
    console.log(`  ....  ${label}`);
  }
  get failed() {
    return this.results.filter((r) => !r.pass);
  }
}

class Player {
  constructor(page, check, tag, touch = false) {
    this.touch = touch;
    this.page = page;
    this.check = check;
    this.tag = tag;
    this.shots = 0;
    this.banners = new Set();
    this.minClue = Infinity;
  }

  state() {
    return this.page.evaluate(() => window.__powderhounds.state);
  }
  /**
   * Moxie's track since she last ranged out unsent, added up in the page on every frame it draws. She covers 200 m
   * a second, 600 m of it per second of wall time at ?speed=3, so a path pieced together from here, between key
   * presses and screenshots, joins the ends of a cast with one straight line. Safe to call again.
   */
  trackMoxie() {
    return this.page.evaluate(() => {
      if (window.__moxieTrack) return;
      const track = { resumes: -1, from: null, path: 0, alerted: false, states: [] };
      let last = null;
      const frame = () => {
        const s = window.__powderhounds.state;
        const at = { x: s.moxie.pos.x, y: s.moxie.pos.y };
        if (track.resumes !== s.facts.moxieResumes) {
          // The frame before she moved is where she set out from.
          Object.assign(track, { resumes: s.facts.moxieResumes, from: last ?? at, path: 0, alerted: false, states: [] });
        }
        if (last && !track.alerted) track.path += Math.hypot(at.x - last.x, at.y - last.y);
        if (!track.states.includes(s.moxie.state)) track.states.push(s.moxie.state);
        if (s.moxie.state === 'alert') track.alerted = true;
        last = at;
        requestAnimationFrame(frame);
      };
      window.__moxieTrack = track;
      requestAnimationFrame(frame);
    });
  }
  moxieTrack() {
    return this.page.evaluate(() => ({ ...window.__moxieTrack }));
  }
  /**
   * Note, in the page and frame by frame, the first frame of each drone flight: where the drone was and how high.
   * Read from here, the launch is a frame old at most; read from the script it is as old as the wait before the read.
   */
  trackLaunch() {
    return this.page.evaluate(() => {
      if (window.__droneLaunch) return;
      const track = { first: null };
      let flying = false;
      const frame = () => {
        const d = window.__powderhounds.state.drone;
        if (d.flight && !flying) track.first = { pos: { ...d.pos }, altitude: d.altitude, base: { ...d.flight.base }, stage: d.flight.stage };
        flying = !!d.flight;
        requestAnimationFrame(frame);
      };
      window.__droneLaunch = track;
      requestAnimationFrame(frame);
    });
  }
  launchSeen() {
    return this.page.evaluate(() => window.__droneLaunch?.first ?? null);
  }
  info() {
    return this.page.evaluate(() => ({ view: window.__powderhounds.view, camera: window.__powderhounds.camera, seed: window.__powderhounds.seed, renderer: window.__powderhounds.renderer }));
  }
  project(pos) {
    return this.page.evaluate((p) => window.__powderhounds.project(p), pos);
  }
  async shot(name) {
    this.shots++;
    const file = join(outDir, `${this.tag}-${String(this.shots).padStart(2, '0')}-${name}.png`);
    await this.page.screenshot({ path: file });
    return file;
  }
  /** Wait on simulation time, not wall time, so the script behaves the same at any ?speed=. */
  async simWait(seconds) {
    await sleep((seconds * 1000) / SPEED);
  }
  async until(test, { timeout = 60, every = 120, label = 'condition' } = {}) {
    const deadline = performance.now() + (timeout * 1000) / Math.min(SPEED, 1) ;
    for (;;) {
      const s = await this.state();
      await this.observe();
      if (await test(s)) return s;
      if (performance.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
      await sleep(every);
    }
  }
  /** Things a player would notice in passing: landmark banners. */
  async observe() {
    const banner = await this.page.evaluate(() => document.querySelector('.banner')?.textContent ?? null);
    if (banner) this.banners.add(banner);
  }

  async setView(view) {
    const info = await this.info();
    if (info.view !== view) {
      if (this.touch) await this.click('.topbtns [data-act="view"]');
      else await this.page.keyboard.press('m');
    }
    await this.page.waitForFunction((v) => window.__powderhounds.view === v && Math.abs(window.__powderhounds.camera.blend - (v === 'ops' ? 1 : 0)) < 0.01, view, { timeout: patient(15000) });
  }

  /** True when a screen point is over the game canvas and not under a HUD panel. */
  onCanvas(point) {
    return this.page.evaluate(({ x, y }) => x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight && document.elementFromPoint(x, y)?.tagName === 'CANVAS', point);
  }

  async clickWorld(pos, button = 'left') {
    // Wait for the camera to settle, so the click lands where the player would see the point.
    // Someone on the move takes the field camera with them, and it does not stop: one look is all there is.
    const p = (await this.state()).player.moving ? (await sleep(70), await this.project(pos)) : await steady(this.page, { pos });
    if (!(await this.onCanvas(p))) throw new Error(`World point ${Math.round(pos.x)},${Math.round(pos.y)} is not clickable on screen (${Math.round(p.x)},${Math.round(p.y)})`);
    await this.page.mouse.click(p.x, p.y, { button });
  }

  async click(selector) {
    await this.page.click(selector, { timeout: patient(8000) });
  }

  /** Press a button the game marks unavailable. It stays pressable so that pressing it explains why. */
  async pressLocked(selector) {
    await this.page.click(selector, { timeout: patient(8000), force: true });
  }

  /** Walk on foot by clicking the snow, the way a mouse player does. */
  async walkTo(target, tolerance = 14, timeout = 90) {
    await this.setView('field');
    const deadline = performance.now() + (timeout * 1000) / Math.min(SPEED, 1);
    let lastGap = Infinity;
    let stuck = 0;
    let blocked = 0;
    for (;;) {
      const s = await this.state();
      await this.observe();
      const gap = dist(s.player.pos, target);
      if (gap <= tolerance) return true;
      if (performance.now() > deadline) return false;
      stuck = gap > lastGap - 1 ? stuck + 1 : 0;
      lastGap = gap;
      if (stuck > 25) return false;
      const here = await this.project(s.player.pos);
      const there = await this.project(target);
      let point = there;
      if (!(await this.onCanvas(there))) {
        const dx = there.x - here.x;
        const dy = there.y - here.y;
        const len = Math.hypot(dx, dy) || 1;
        point = null;
        for (const reach of [240, 180, 130, 90, 60, 36]) {
          const candidate = { x: here.x + (dx / len) * Math.min(reach, len), y: here.y + (dy / len) * Math.min(reach, len) };
          if (await this.onCanvas(candidate)) {
            point = candidate;
            break;
          }
        }
        if (!point) {
          // A HUD overlay may still be closing; give it a moment before giving up.
          if (++blocked > 12) throw new Error('No clear snow to click toward the target');
          await sleep(150);
          continue;
        }
      }
      await this.page.mouse.click(point.x, point.y);
      await sleep(Math.max(120, 450 / SPEED));
    }
  }

  async follow(points, tolerance = 18) {
    for (const p of points) {
      if (!(await this.walkTo(p, tolerance))) return false;
    }
    return true;
  }

  /** Hold real movement keys toward a point for a while. */
  async keysToward(target, seconds) {
    const s = await this.state();
    const dx = target.x - s.player.pos.x;
    const dy = target.y - s.player.pos.y;
    const keys = [];
    if (Math.abs(dx) > Math.abs(dy) * 0.4) keys.push(dx > 0 ? 'd' : 'a');
    if (Math.abs(dy) > Math.abs(dx) * 0.4) keys.push(dy > 0 ? 's' : 'w');
    for (const k of keys) await this.page.keyboard.down(k);
    await this.simWait(seconds);
    for (const k of keys) await this.page.keyboard.up(k);
  }

  async closePanel() {
    if (await this.page.isVisible('[data-act="deselect"]')) await this.click('[data-act="deselect"]');
    await this.page.waitForFunction(() => !document.querySelector('.panel--zone, .panel--landmark'), null, { timeout: patient(5000) });
  }

  /** Set a waypoint from the operations map: a landmark through its panel, anything else by right-click. */
  async waypoint(target) {
    await this.setView('ops');
    await this.closePanel();
    if (typeof target === 'string') {
      await this.clickWorld(PLACES[target]);
      const kind = await this.page.waitForFunction(() => (document.querySelector('.panel--landmark') ? 'landmark' : document.querySelector('.panel--zone') ? 'zone' : null), null, { timeout: patient(5000) });
      if ((await kind.jsonValue()) === 'zone') await this.click('[data-act="zone"][data-action="waypoint"]');
      else await this.click('[data-act="landmark-waypoint"]');
      await this.closePanel();
    } else {
      await this.clickWorld(target, 'right');
    }
    await sleep(120);
  }

  /** Follow the route to the waypoint with G, as a player would, and wait to get there. */
  async ride(target, { tolerance = 60, timeout = 150, view = 'ops', goal = typeof target === 'string' ? PLACES[target] : target } = {}) {
    await this.waypoint(target);
    await this.go();
    if (view === 'field') await this.setView('field');
    const deadline = performance.now() + (timeout * 1000) / Math.min(SPEED, 1);
    let still = 0;
    let last = null;
    for (;;) {
      const s = await this.state();
      await this.observe();
      if (dist(s.player.pos, goal) <= tolerance) return true;
      if (performance.now() > deadline) return false;
      still = last && dist(last, s.player.pos) < 0.5 ? still + 1 : 0;
      last = s.player.pos;
      if (still > 12) return false;
      await sleep(150);
    }
  }

  async interact(expect) {
    const label = await this.page.evaluate(() => document.querySelector('.prompt span')?.textContent ?? null);
    if (expect && !(label ?? '').toLowerCase().includes(expect.toLowerCase())) throw new Error(`Expected a "${expect}" prompt, saw "${label}"`);
    if (this.touch) await this.click('.prompt');
    else await this.page.keyboard.press('e');
    await sleep(150);
    return label;
  }

  /** Use an ability by its number key, or by its button in the on-screen bar. */
  async ability(id) {
    const order = ['moxie-search', 'moxie-recall', 'probe', 'patrol-charge', 'ridge-cannon', 'drone', 'snowcat', 'helicopter'];
    if (this.touch) await this.page.click(`.ab[data-id="${id}"]`, { force: true });
    else await this.page.keyboard.press(String(order.indexOf(id) + 1));
  }

  async go() {
    if (this.touch) await this.click('[data-act="ride"]');
    else await this.page.keyboard.press('g');
  }

  async holdInteract(done, options) {
    if (this.touch) {
      const box = await this.page.locator('.prompt').boundingBox();
      await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await this.page.mouse.down();
      const s = await this.until(done, options);
      await this.page.mouse.up();
      return s;
    }
    await this.page.keyboard.down('e');
    const s = await this.until(done, options);
    await this.page.keyboard.up('e');
    return s;
  }

  async toastText() {
    return this.page.evaluate(() => Array.from(document.querySelectorAll('.toast')).map((t) => t.textContent));
  }

  async ping() {
    await this.until((s) => s.search.pingCooldown <= 0, { timeout: 10, every: 60, label: 'probe ready' });
    const before = (await this.state()).search.pings;
    await this.ability('probe');
    return this.until((s) => s.search.pings > before, { timeout: 10, every: 60, label: 'probe reading' });
  }

  /** Home in using only the probe's bars and closer/farther trend. */
  async homeIn(maxPings = 90) {
    const headings = [
      { x: 0, y: 1 },
      { x: 1, y: 0 },
      { x: 0, y: -1 },
      { x: -1, y: 0 },
    ];
    let stride = 34;
    let heading = 0;
    let failures = 0;
    let s = await this.ping();
    for (let i = 0; i < maxPings && !s.search.strike; i++) {
      const origin = { ...s.player.pos };
      const h = headings[heading];
      await this.walkTo({ x: origin.x + h.x * stride, y: origin.y + h.y * stride }, 5, 12);
      s = await this.ping();
      if (s.search.strike) break;
      if (s.search.lastReading?.trend === 'closer') {
        failures = 0;
        continue;
      }
      await this.walkTo(origin, 5, 12);
      s = await this.ping();
      heading = (heading + 1) % headings.length;
      failures++;
      if (failures >= headings.length) {
        failures = 0;
        stride = Math.max(8, stride * 0.55);
      }
    }
    return !!s.search.strike;
  }

  /** Count pixels of a colour family near a screen point, from a real screenshot. */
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
          if (family === 'dark-green' && r < 70 && g > 30 && g < 110 && b < 100 && g >= r) n++;
          if (family === 'red' && r > 190 && g < 110 && b < 110) n++;
        }
        return n;
      },
      { b64: png.toString('base64'), family },
    );
  }
}

async function open(browser, origin, { seed, width, height, tag, check, touch, fixture }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  const page = watch(await context.newPage());
  const errors = [];
  const failedRequests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`);
  });
  const params = new URLSearchParams();
  if (fixture) params.set('fixture', fixture);
  else if (seed !== DEFAULT_SEED) params.set('seed', seed);
  if (SPEED !== 1) params.set('speed', String(SPEED));
  const url = `${origin}/powderhounds/${params.size ? `?${params}` : ''}`;
  await page.goto(withMap(url));
  await page.waitForFunction(() => window.__powderhounds && !document.getElementById('boot'), null, { timeout: patient(30000) });
  await startPatrol(page, check);
  const player = new Player(page, check, tag, touch);
  return { context, page, player, errors, failedRequests, url };
}

/** The opening screen comes before every shift. Press Start Patrol as a player would; the shift starts from the storm board as before. */
async function startPatrol(page, check) {
  const before = await page.evaluate(() => ({ title: window.__powderhounds.title, board: !!document.querySelector('.overlay--board'), s: window.__powderhounds.state }));
  check.ok(before.title && !before.board && (await page.isVisible('#start-patrol')), 'The opening screen comes first, with Start Patrol and no storm board yet');
  await page.click('#start-patrol');
  await page.waitForSelector('.overlay--board');
  await page.waitForFunction(() => document.getElementById('title').hidden, null, { timeout: patient(5000) });
  const after = await page.evaluate(() => ({ title: window.__powderhounds.title, s: window.__powderhounds.state }));
  check.ok(!after.title && after.s.phase === 'briefing' && after.s.clock.shift === 0 && after.s.briefing.budgetUsed === 0 && after.s.briefing.budgetTotal === before.s.briefing.budgetTotal, 'Start Patrol opens the briefing with the shift not started and no recon time used', `${after.s.briefing.budgetTotal - after.s.briefing.budgetUsed} of ${after.s.briefing.budgetTotal} min`);
}

// --- the shift, as a player plays it ---------------------------------------------

/** What the HUD says about the drone, wherever this layout puts it. */
function droneWords(page) {
  return page.evaluate(() => {
    const text = (sel) => document.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    return { crew: text('.member[data-key="drone"]'), line: text('.droneline'), tracker: text('.tracker__drone'), bar: !!document.querySelector('.member[data-key="drone"] .bar, .droneline .bar') };
  });
}

/**
 * Watch one drone flight from the pad and back, the way a player would: in both views, while
 * still walking about. `during` runs once, while the drone is scanning.
 */
async function watchFlight(p, check, where, { during = null, relaunch = null, walk = false } = {}) {
  const page = p.page;
  const seen = [];
  const coverage = [];
  const words = new Set();
  let first = await p.launchSeen();
  let last = null;
  let cluesBeforeScan = null;
  let switched = null;
  let moved = null;
  let refused = null;
  let modal = false;
  let hasBar = false;
  const start = await p.state();
  const cluesAtLaunch = start.search.spottedClues.length;
  const deadline = performance.now() + 90000;
  for (;;) {
    const s = await p.state();
    const f = s.drone.flight;
    if (!f) break;
    if (!first) first = { pos: { ...s.drone.pos }, altitude: s.drone.altitude, base: { ...f.base }, stage: f.stage };
    last = { pos: { ...s.drone.pos }, altitude: s.drone.altitude, stage: f.stage };
    if (seen[seen.length - 1] !== f.stage) {
      seen.push(f.stage);
      if (f.stage === 'scanning') cluesBeforeScan = s.search.spottedClues.length;
    }
    const w = await droneWords(page);
    for (const t of [w.crew, w.line, w.tracker]) if (t) words.add(t.replace(/\d+%/, 'N%'));
    hasBar ||= w.bar;
    coverage.push(f.coverage);
    modal ||= await page.isVisible('.overlay--dialog, .overlay--pause');
    if (f.stage === 'en-route' && refused === null && relaunch) {
      // A second launch while it is airborne is refused, and the flight carries on untouched.
      const before = { elapsed: f.elapsed, batteries: s.drone.batteries };
      await relaunch();
      await sleep(200);
      const after = await p.state();
      const toast = (await p.toastText()).join(' | ');
      refused = { ok: !!after.drone.flight && after.drone.batteries === before.batteries && after.drone.flight.elapsed >= before.elapsed, toast };
    }
    if (f.stage === 'scanning' && switched === null) {
      // Switching views shows the same flight at the same stage; nothing restarts.
      const view = (await p.info()).view;
      const before = f.elapsed;
      await p.setView(view === 'ops' ? 'field' : 'ops');
      const mid = (await p.state()).drone.flight;
      await p.shot(`drone-${where}-${view === 'ops' ? 'field' : 'map'}`);
      await p.setView(view);
      const after = (await p.state()).drone.flight;
      switched = { ok: !!mid && !!after && mid.elapsed >= before && after.elapsed >= mid.elapsed && FLIGHT_STAGES.indexOf(after.stage) >= FLIGHT_STAGES.indexOf('scanning'), from: before, to: after?.elapsed ?? 0 };
      if (during) await during(await p.state());
    }
    if (walk && moved === null && (f.stage === 'en-route' || f.stage === 'scanning')) {
      // The player still steers while the drone is up.
      const from = { ...s.player.pos };
      await p.keysToward({ x: from.x + 120, y: from.y + 10 }, 1.2);
      const now = await p.state();
      moved = { m: dist(now.player.pos, from), airborne: !!now.drone.flight && now.drone.flight.stage !== 'landed' };
    }
    if (performance.now() > deadline) throw new Error('Drone flight did not finish');
    await sleep(60);
  }
  const end = await p.state();
  const order = seen.map((x) => FLIGHT_STAGES.indexOf(x));
  check.ok(seen[0] === 'launching' && seen.includes('scanning') && seen[seen.length - 1] === 'landed' && order.every((x, i) => i === 0 || x > order[i - 1]), `Drone (${where}): one flight runs Launching, En route, Scanning, Returning, Landed`, seen.join(' > '));
  check.ok(!!first && dist(first.pos, DRONE_PAD) < 1 && dist(first.base, DRONE_PAD) < 1 && first.altitude < 0.35, `Drone (${where}): launches from the pad at the Patrol Hut`, first ? `${Math.round(first.pos.x)},${Math.round(first.pos.y)}` : '');
  check.ok(dist(end.drone.pos, DRONE_PAD) < 1 && end.drone.altitude === 0 && last?.stage === 'landed', `Drone (${where}): lands on the same pad`, `${Math.round(end.drone.pos.x)},${Math.round(end.drone.pos.y)}`);
  check.ok(coverage.every((c, i) => i === 0 || c >= coverage[i - 1]) && coverage[coverage.length - 1] === 1, `Drone (${where}): coverage only grows, to the whole sector`);
  const said = [...words].join(' | ');
  // At 3x the climb off the pad is under half a second, so the first words read may already be En route.
  check.ok(/Launching|En route/.test(said) && /Scanning .*% covered/.test(said) && /Returning/.test(said) && /Landed/.test(said) && hasBar, `Drone (${where}): the HUD names each stage in words, with a progress bar`, said.slice(0, 220));
  check.ok(!modal, `Drone (${where}): no dialog or pause takes the screen during the flight`);
  if (switched) check.ok(switched.ok, `Drone (${where}): switching views mid-flight does not restart it`, `${switched.from.toFixed(1)} s > ${switched.to.toFixed(1)} s`);
  if (refused) check.ok(refused.ok && /already in the air/i.test(refused.toast), `Drone (${where}): a second launch while airborne is refused`, refused.toast);
  if (moved) check.ok(moved.m > 8 && moved.airborne, `Drone (${where}): the patroller still walks while the drone is airborne`, `${Math.round(moved.m)} m`);
  return { start, end, cluesAtLaunch, cluesBeforeScan };
}

async function briefing(p, check, { stage, recon = 'field', zone = 'north-bowl', hourglassDrone = false }) {
  const zoneName = ZONE_NAMES[zone];
  const page = p.page;
  check.ok(await page.isVisible('.overlay--board'), 'Storm board opens the shift');
  const fiction = await page.textContent('.board__fiction');
  check.ok(/not avalanche forecasting/i.test(fiction ?? ''), 'Storm board says the model is fictional');
  await p.shot('storm-board');
  await p.click('[data-act="close-overlay"]');
  await p.setView('ops');

  // Head out is refused with a reason until the snowcat decision is made.
  await p.pressLocked('[data-act="head-out"]');
  const refusal = await page.textContent('[data-act="head-out"] .btn__why');
  check.ok(/snowcat/i.test(refusal ?? ''), 'Head out is blocked with a reason before the snowcat decision', refusal ?? '');
  const tradeoff = await page.textContent('.panel--briefing');
  check.ok(/Staging takes/.test(tradeoff ?? '') && /recon time/.test(tradeoff ?? ''), 'Snowcat tradeoff is explained before the choice');

  if (hourglassDrone) {
    // A drone flight along the rope line: remote intel that pays off at dispatch.
    await p.clickWorld(PLACES.hourglass);
    await page.waitForSelector('.panel--zone');
    const title = await page.textContent('.panel--zone h2');
    const filedBefore = (await p.state()).zones.hourglass.observations.filter((o) => o.source === 'drone').length;
    await p.trackLaunch();
    await p.click('[data-act="zone"][data-action="drone"]');
    await sleep(250);
    const s = await p.state();
    check.ok(title === 'Hourglass Gully' && s.facts.recon.some((r) => r.kind === 'drone' && r.zoneId === 'hourglass'), 'Briefing drone flight over Hourglass is recorded', `${s.briefing.budgetUsed} min used, ${s.drone.batteries} battery left`);
    check.ok(!!s.drone.flight && s.zones.hourglass.observations.filter((o) => o.source === 'drone').length === filedBefore, 'The drone has to fly there first: nothing is filed the instant the button is pressed', s.drone.flight?.stage ?? 'no flight');
    const flown = await watchFlight(p, check, 'briefing', { relaunch: () => p.pressLocked('[data-act="zone"][data-action="drone"]') });
    check.ok(flown.end.zones.hourglass.observations.filter((o) => o.source === 'drone').length === filedBefore + 1, 'The drone observation is filed once the sweep is flown');
    await p.closePanel();
  }

  // Mark the zone and set the waypoint from the map.
  await p.clickWorld(PLACES[zone]);
  await page.waitForSelector('.panel--zone');
  check.ok(((await page.textContent('.panel--zone h2')) ?? '') === zoneName, `Clicking ${zoneName} on the map selects it`);
  const before = await page.textContent('.panel--zone .estimate');
  check.ok(/Not inspected today/.test(before ?? '') && / to /.test(before ?? ''), 'Uninspected zone shows a range, not a score', (before ?? '').replace(/\s+/g, ' ').slice(0, 90));
  const readings = await page.textContent('.panel--zone .readings');
  check.ok(/Recent snowfall/.test(readings ?? '') && /Wind loading/.test(readings ?? '') && /Slope/.test(readings ?? '') && /Temperature trend/.test(readings ?? ''), 'Zone panel lists snowfall, wind loading, slope and temperature trend');
  const obs = await page.textContent('.panel--zone .observations');
  check.ok(/h old|min old/.test(obs ?? ''), 'Known observations show their age');
  await p.click('[data-act="zone"][data-action="mark"]');
  await p.click('[data-act="zone"][data-action="waypoint"]');
  const droneWhy = await page.evaluate(() => document.querySelector('[data-act="zone"][data-action="drone"] .btn__why')?.textContent ?? null);
  if (droneWhy) check.ok(/wind|batter|looked/i.test(droneWhy), 'Drone limit is explained on its button', droneWhy);
  if (recon === 'field') await p.click('[data-act="zone"][data-action="field"]');
  if (recon === 'drone') await p.click('[data-act="zone"][data-action="drone"]');
  await sleep(200);
  const after = await page.textContent('.panel--zone .estimate');
  check.ok(after !== before, 'Recon changes the estimate', (after ?? '').replace(/\s+/g, ' ').slice(0, 70));
  await p.click('[data-act="zone"][data-action="close"]');
  await page.waitForSelector('.panel--zone .chip--closed');
  check.ok(/Closed/.test((await page.textContent('.panel--zone .chip')) ?? ''), `${zoneName} reads Closed on the map panel`);
  const hatch = await p.pixelsNear(await p.project(PLACES[zone]), 60, 'red');
  check.ok(hatch > 30, `${zoneName} is drawn closed on the map itself`, `${hatch} red px`);
  await p.shot('briefing-zone');
  await p.closePanel();
  await p.click(`[data-act="stage"][data-staged="${stage ? '1' : '0'}"]`);
  await sleep(150);
  let s = await p.state();
  check.ok(s.mark === zone && s.waypoint?.label === zoneName, `${zoneName} is marked with a waypoint`);
  check.ok(s.briefing.catDecision === (stage ? 'staged' : 'base'), `Snowcat decision recorded: ${stage ? 'staged' : 'left at base'}`, `${s.briefing.budgetUsed} of ${s.briefing.budgetTotal} min used`);
  await p.shot('briefing-map');
  return s;
}

/** Acceptance (a): the map and the mountain are the same place. */
async function sameWorld(p, check, { zone = 'north-bowl' }) {
  const page = p.page;
  await p.setView('ops');
  const ops = {
    wp: await p.project(PLACES[zone]),
    t3: await p.project(PLACES['tower-three']),
    sl: await p.project(PLACES['spruce-line']),
    zoom: (await p.info()).camera.zoom,
  };
  const flagOps = await p.pixelsNear(ops.wp, 26, 'amber');
  if (await p.onCanvas(ops.t3)) {
    const amberOps = await p.pixelsNear(ops.t3, 14, 'amber');
    check.ok(amberOps > 4, 'Map: Tower Three marker is drawn where its world coordinates project', `${amberOps} amber px`);
  } else {
    check.note('Tower Three sits under the briefing sheet at this width; its map marker is checked in the desktop runs');
  }
  check.ok(flagOps > 4, `Map: the ${ZONE_NAMES[zone]} waypoint is drawn at the zone anchor`, `${flagOps} amber px`);
  const labels = await page.evaluate(() => window.__powderhounds.labels?.() ?? null);
  if (labels) check.ok(labels.includes('Tower Three') && labels.includes('Spruce Line'), 'Map labels Tower Three and Spruce Line');
  return ops;
}

async function opening(p, check, { control = 'cannon', zone = 'north-bowl' }) {
  const other = zone === 'north-bowl' ? 'kestrel-chutes' : 'north-bowl';
  const page = p.page;
  await p.click('[data-act="head-out"]');
  await p.until((s) => s.phase === 'opening', { label: 'opening phase' });
  await p.setView('field');
  await p.shot('field-start');
  const hint = await page.isVisible('.hint');
  check.ok(hint, 'Compact first-run controls hint is shown');
  if (hint) await p.click('[data-act="hint-ok"]');

  // WASD: walk a little by keyboard, then mount.
  let s = await p.state();
  const start = { ...s.player.pos };
  await p.keysToward({ x: start.x + 200, y: start.y }, 1.5);
  s = await p.state();
  check.ok(dist(s.player.pos, start) > 20, 'WASD moves the patroller', `${Math.round(dist(s.player.pos, start))} m`);
  await p.walkTo(s.snowmobile.pos, 42);
  await p.interact('Mount');
  s = await p.until((x) => x.player.mode === 'snowmobile', { timeout: 5, label: 'mounted' });
  check.ok(true, 'Snowmobile mounted with E');

  // Occupied terrain blocks mitigation, with the reason on screen.
  s = await p.until((x) => x.zones[other].guestsInside > 0 || x.clock.shift > 70, { timeout: 80, label: `guests reach ${ZONE_NAMES[other]}` });
  if (s.zones[other].guestsInside > 0) {
    await p.setView('ops');
    await p.closePanel();
    await p.clickWorld(PLACES[other]);
    await page.waitForSelector('.panel--zone');
    const why = await page.textContent('[data-act="zone"][data-action="cannon"] .btn__why');
    await p.pressLocked('[data-act="zone"][data-action="cannon"]');
    await sleep(200);
    const toast = (await p.toastText()).join(' | ');
    const noDialog = !(await page.isVisible('.overlay--dialog'));
    const after = await p.state();
    check.ok(!!why && noDialog && after.zones[other].mitigations.length === 0, `Ridge Cannon is refused on open, occupied ${ZONE_NAMES[other]}`, `${after.zones[other].guestsInside} guests inside: ${why}`);
    check.ok(toast.length > 0, 'The refusal reason is shown as a HUD message', toast);
    await p.shot('cannon-blocked');
    await p.closePanel();
  } else {
    check.note(`No guests reached ${ZONE_NAMES[other]} in time; occupied-terrain refusal is covered by the unit specs`);
  }

  if (control === 'cannon') {
    await p.setView('ops');
    await p.closePanel();
    await p.clickWorld(PLACES[zone]);
    await page.waitForSelector('.panel--zone');
    await p.until((x) => x.zones[zone].guestsInside === 0, { timeout: 60, label: 'zone empty' });
    await p.click('[data-act="zone"][data-action="cannon"]');
    await page.waitForSelector('.overlay--dialog');
    const body = await page.textContent('.overlay--dialog');
    check.ok(!/\d+\s?(kg|g|lb|m\/s|degrees|°)/i.test(body ?? ''), 'Cannon confirmation is a plain confirm with no real parameters');
    await p.shot('cannon-confirm');
    await p.click('[data-act="dialog-ok"]');
    await p.simWait(2.5);
    await p.shot('slide-on-map');
    s = await p.until((x) => x.zones[zone].status === 'needs-recheck', { timeout: 20, label: 'needs recheck' });
    await page.waitForSelector('.panel--zone .chip--needs-recheck');
    const chip = await page.textContent('.panel--zone .chip');
    check.ok(/Needs recheck/.test(chip ?? ''), 'After control work the zone reads Needs recheck, not Safe', chip ?? '');
    check.ok(!/\bsafe\b/i.test(chip ?? ''), 'No zone status ever says Safe');
    await p.closePanel();
  }
  return s;
}

async function rideUp(p, check, ops) {
  // Ride to the control point above North Bowl, past Tower Three and Spruce Line, watching the field view.
  check.ok(await p.ride('tower-three', { view: 'field', tolerance: 60 }), 'Rode Cache Road to Tower Three');
  await sleep(500);
  const field = { t3: await p.project(PLACES['tower-three']), zoom: (await p.info()).camera.zoom };
  const amber = await p.pixelsNear({ x: field.t3.x, y: field.t3.y - 40 }, 60, 'amber');
  check.ok(amber > 20, 'Field: the amber-banded Tower Three stands where the map put it', `${amber} amber px`);
  check.ok(field.zoom > ops.zoom * 3, 'Field view is the same world, closer in', `zoom ${ops.zoom.toFixed(2)} -> ${field.zoom.toFixed(2)}`);
  await p.shot('field-tower-three');
  return field;
}

async function recheckAndReport(p, check, { control, zone = 'north-bowl' }) {
  const point = zone === 'north-bowl' ? 'bowl-shoulder' : 'kestrel-notch';
  const page = p.page;
  if (control === 'cannon' || control === 'charge') {
    check.ok(await p.ride(point, { view: 'field', tolerance: 70 }), `Rode Ridge Road to the control point above ${ZONE_NAMES[zone]}`);
    check.ok(p.banners.has('Tower Three'), 'Passing Tower Three is announced on the mountain', [...p.banners].join(', '));
    check.ok(p.banners.has('Spruce Line'), 'Crossing Spruce Line is announced on the mountain');
    await p.shot('control-point');
    if (control === 'charge') {
      const before = await p.state();
      await p.ability('patrol-charge');
      await page.waitForSelector('.overlay--dialog');
      const body = await page.textContent('.overlay--dialog');
      check.ok(/Patrol Charge/.test(body ?? '') && !/\d+\s?(kg|g|lb|m\/s|degrees|°)\b/i.test(body ?? ''), 'Patrol Charge is a plain confirm at the marked control point');
      await p.click('[data-act="dialog-ok"]');
      const after = await p.until((x) => x.zones[zone].status === 'needs-recheck', { timeout: 20, label: 'needs recheck' });
      check.ok(after.charges === before.charges - 1, 'Patrol Charge is limited-use', `${after.charges} left`);
      await p.simWait(2.5);
      await p.shot('slide-in-field');
      const settled = await p.until((x) => x.slides.length === 0, { timeout: 20, label: 'slide settles' });
      if (settled.zones[zone].released) check.ok(settled.debris.some((d) => d.zoneId === zone), 'The release left debris in the shared state both views draw from');
      else check.note('The charge did not release this zone on this seed; it still needs a recheck');
      await p.until((x) => !x.player.channel && x.zones[zone].status === 'needs-recheck', { timeout: 10, label: 'ready to inspect' });
    }
    await p.interact('Inspect');
    await p.until((s) => s.zones[zone].status === 'rechecked', { timeout: 20, label: 'recheck done' });
    const s = await p.state();
    check.ok(s.zones[zone].status === 'rechecked', 'Recheck at the control point leaves the zone rechecked and still closed');
  }
  await p.setView('ops');
  await p.shot('ops-after-control');
  await p.setView('field');
}

async function pauseHolds(p, check) {
  const page = p.page;
  await page.keyboard.press('Space');
  await page.waitForSelector('.overlay--pause');
  const a = await p.state();
  await sleep(1500);
  const b = await p.state();
  const same =
    a.clock.shift === b.clock.shift &&
    a.clock.incident === b.clock.incident &&
    a.clock.openingRemaining === b.clock.openingRemaining &&
    a.weather.windKmh === b.weather.windKmh &&
    a.moxie.pos.x === b.moxie.pos.x &&
    a.moxie.stamina === b.moxie.stamina &&
    a.search.digProgress === b.search.digProgress &&
    a.cat.remaining === b.cat.remaining &&
    a.cannonCooldown === b.cannonCooldown &&
    (a.patient?.vitality ?? 0) === (b.patient?.vitality ?? 0);
  check.ok(b.paused && same, 'Paused: clocks, weather, Moxie, cooldowns and patient all hold for 1.5 s', `shift ${b.clock.shift.toFixed(2)} s`);
  await page.keyboard.press('1');
  await sleep(150);
  const c = await p.state();
  check.ok(c.moxie.sends === a.moxie.sends, 'Paused: ability keys do nothing');
  await p.shot('paused');
  await page.keyboard.press('Space');
  await p.until((s) => !s.paused, { timeout: 5, label: 'resume' });
  await page.waitForSelector('.overlay--pause', { state: 'detached' });
}

async function report(p, check) {
  const page = p.page;
  if (!(await page.isVisible('[data-act="report"]'))) await p.click('[data-act="tracker-toggle"]');
  await p.click('[data-act="report"]');
  await page.waitForSelector('.overlay--dialog');
  await p.click('[data-act="dialog-ok"]');
  const s = await p.until((x) => x.phase === 'incident', { timeout: 60, label: 'dispatch' });
  await p.shot('dispatch');
  const clock = await page.textContent('#incident-clock');
  check.ok(!!clock, 'Incident clock is visible in the field view', clock ?? '');
  await p.setView('ops');
  check.ok(!!(await page.textContent('#incident-clock')), 'Incident clock is visible on the map');
  check.ok(!!s.incident && s.incident.searchArea.radius > 0, 'Dispatch gives a last-known point and a search area', `radius ${s.incident?.searchArea.radius} m${s.incident?.intel ? ', tightened by the morning drone photo' : ''}`);
  await p.shot('incident-map');
  return s;
}

async function respond(p, check) {
  // Toe Trail keeps the crew out of closed North Bowl.
  check.ok(await p.ride('hourglass-toe', { tolerance: 70, timeout: 200 }), 'Rode to Hourglass Toe on connected routes');
  await p.setView('field');
  await p.interact('Dismount');
  await p.until((s) => s.player.mode === 'foot', { timeout: 5, label: 'on foot' });
  check.ok(await p.follow(TOE_ENTRY, 20), 'Walked onto the debris');
  await p.shot('debris');
}

async function search(p, check, { useMoxie = true, drone = null }) {
  const page = p.page;
  let s = await p.state();
  const area = s.incident.searchArea;
  if (drone === 'grounded') {
    await p.ability('drone');
    await sleep(250);
    const toast = (await p.toastText()).join(' | ');
    const now = await p.state();
    check.ok(!now.drone.flight && /wind/i.test(toast), 'Drone is refused in the storm wind, with the reason shown', toast);
  }
  if (drone === 'fly') {
    await p.trackLaunch();
    await p.ability('drone');
    s = await p.until((x) => !!x.drone.flight, { timeout: 5, every: 40, label: 'drone launch' });
    check.ok(s.search.spottedClues.length === 0, 'Pressing Drone reveals nothing by itself', `${s.search.spottedClues.length} objects at launch`);
    const flown = await watchFlight(p, check, 'debris', { relaunch: () => p.ability('drone'), walk: true });
    s = flown.end;
    check.ok(flown.cluesBeforeScan === flown.cluesAtLaunch, 'Surface objects appear as the sweep passes over them, not before', `${flown.cluesBeforeScan} before the scan, ${s.search.spottedClues.length} after`);
    check.ok(s.search.spottedClues.length > 0 && !s.search.strike, 'Drone marks surface objects on the debris and no burial position', `${s.search.spottedClues.length} objects, ${s.drone.batteries} battery left`);
    check.ok(s.people.every((x) => x.status === 'unlocated' && x.pos === null), 'The drone locates and rescues nobody');
  }
  if (useMoxie) {
    const offsets = [
      { x: 0, y: 0 },
      { x: 0, y: 190 },
      { x: 0, y: -190 },
      { x: 120, y: 90 },
      { x: -120, y: -90 },
    ];
    let alerted = false;
    const seen = new Set();
    for (const o of offsets) {
      const target = { x: area.center.x + o.x, y: area.center.y + o.y };
      s = await p.until((x) => x.moxie.state === 'heel' && x.moxie.stamina >= 30, { timeout: 90, label: 'Moxie ready' });
      if (dist(s.player.pos, target) > 330) await p.walkTo(target, 300, 90);
      await p.ability('moxie-search');
      await page.waitForSelector('.hintline--target', { timeout: patient(4000) });
      const screen = await p.project(target);
      if (!(await p.onCanvas(screen))) {
        await page.keyboard.press('Escape');
        await p.walkTo(target, 180, 60);
        await p.ability('moxie-search');
      }
      await p.clickWorld(target);
      s = await p.until((x) => x.moxie.sends > s.moxie.sends || x.moxie.state !== 'heel', { timeout: 3, every: 30, label: 'Moxie sent' }).catch(() => p.state());
      seen.add(s.moxie.state);
      if (s.moxie.state === 'heel') continue;
      if (!seen.size) await p.shot('moxie-sent');
      s = await p.until(
        (x) => {
          seen.add(x.moxie.state);
          return x.moxie.state === 'alert' || x.moxie.state === 'heel' || x.moxie.state === 'recovering';
        },
        { timeout: 90, every: 80, label: 'Moxie finishes her pattern' },
      );
      if (s.moxie.state === 'alert') {
        alerted = true;
        break;
      }
    }
    check.ok(seen.has('ranging'), 'Moxie ranges ahead when sent', [...seen].join(', '));
    check.ok(alerted, 'Moxie alerts on an area');
    const marker = s.search.markers.find((m) => m.kind === 'alert');
    check.ok(!!marker && marker.radius >= 60, 'Her alert marks an area, not a pin', marker ? `radius ${marker.radius} m` : '');
    const cue = await page.textContent('.member[data-key="moxie"] .member__line');
    check.ok(/alert|here|dig|bark/i.test(cue ?? ''), 'Her portrait says what she is doing in words', cue ?? '');
    await p.shot('moxie-alert');
    await p.walkTo(marker.center, 12, 60);
  } else {
    // Manual path: sweep the search area with the probe alone.
    const spots = [];
    for (let y = area.center.y - area.radius; y <= area.center.y + area.radius; y += 150) {
      for (let x = area.center.x - area.radius; x <= area.center.x + area.radius; x += 150) spots.push({ x, y });
    }
    let heard = false;
    for (const spot of spots) {
      if (dist(spot, area.center) > area.radius) continue;
      if (!(await p.walkTo(spot, 14, 45))) continue;
      s = await p.ping();
      if ((s.search.lastReading?.bars ?? 0) > 0) {
        heard = true;
        break;
      }
    }
    check.ok(heard, 'Manual sweep: the probe picks up a signal without Moxie', `${s.search.pings} pings`);
  }
  const struck = await p.homeIn();
  s = await p.state();
  check.ok(struck, 'Echo Probe confirms a strike', `${s.search.pings} pings`);
  await page.waitForSelector('.probe--strike', { timeout: patient(3000) }).catch(() => {});
  const readout = await page.textContent('.probe');
  check.ok(/Strike/.test(readout ?? ''), 'Probe readout shows bars and words', (readout ?? '').trim());
  await p.shot('strike');
  return s;
}

/** After a rescue with someone still missing: Moxie goes out again unsent, and the next alert is hers to give. */
async function followMoxie(p, check, done, total, resumed) {
  const page = p.page;
  let s = await p.state();
  // Counted from the rescue itself: she is already off by the time the repeated presses have been checked.
  const sends = resumed.sends;
  const rescued = new Set(s.people.filter((x) => x.status === 'rescued').map((x) => x.id));
  const states = new Set([resumed.state]);
  let shot = false;
  s = await p.until(
    async (x) => {
      states.add(x.moxie.state);
      if (!shot && x.moxie.state === 'ranging') {
        shot = true;
        await p.shot(`moxie-resumes-after-${done}`);
      }
      return x.search.markers.some((m) => m.kind === 'alert');
    },
    { timeout: 240, every: 80, label: `Moxie's alert on person ${done + 1}` },
  );
  // Where she set out from and how far she ran come from the page, which saw every frame of it.
  const track = await p.moxieTrack();
  for (const state of track.states) states.add(state);
  const from = track.from;
  const path = track.path;
  const marker = s.search.markers.find((m) => m.kind === 'alert');
  // The sim counts each time she goes out unsent; her states are sampled, so a short cast can fall between two reads.
  check.ok(s.facts.moxieResumes === done && s.moxie.sends === sends, `After rescue ${done} of ${total}, Moxie ranges out again without being sent`, `${s.facts.moxieResumes} unsent, ${s.moxie.sends - sends} sends since; seen ${[...states].join(', ')}`);
  const straight = dist(from, marker.center);
  check.ok(path > straight * 1.25 + 40, 'She works a new line to the next find: no beeline', `ran ${Math.round(path)} m to an alert ${Math.round(straight)} m away`);
  check.ok(!rescued.has(marker.personId) && s.people[marker.personId].status === 'located', 'Her alert marks a new person as located, not rescued', `person ${marker.personId + 1}: ${s.people.map((x) => x.status).join(', ')}`);
  check.ok(s.people.filter((x) => x.status === 'rescued').length === done && s.phase === 'incident' && !s.patient, 'The alert alone rescues nobody');
  const cue = await page.textContent('.member[data-key="moxie"] .member__line');
  check.ok(/alert|here|dig|bark/i.test(cue ?? ''), 'Moxie holds the find and says so', cue ?? '');
  await p.shot(`moxie-alert-${done + 1}`);
  await p.walkTo(marker.center, 12, 90);
  // She alerts once per person: still one alert marker, for the same person, when the patroller arrives.
  const arrived = await p.state();
  const alerts = arrived.search.markers.filter((m) => m.kind === 'alert');
  check.ok(alerts.length === 1 && alerts[0].personId === marker.personId, 'One alert per person while she holds it', `${alerts.length} alert marker`);
  const struck = await p.homeIn();
  s = await p.state();
  check.ok(struck, `Echo Probe confirms the strike on person ${done + 1}`, `${s.search.pings} pings`);
  return s;
}

async function rescue(p, check, { call, index = 0, people = 1 }) {
  const page = p.page;
  const last = index === people - 1;
  // Before the dig: she is off again the moment this rescue counts.
  if (!last) await p.trackMoxie();
  if (call === 'snowcat') await p.ability('snowcat');
  if (call === 'helicopter') await p.ability('helicopter');
  await sleep(200);
  let s = await p.state();
  if (call === 'snowcat') check.ok(s.cat.state !== 'parked', 'Snowcat called with 7', s.cat.status);
  if (call === 'helicopter') check.ok(s.heli.state === 'inbound' || s.heli.state === 'landed', 'Helicopter called with 8', s.heli.status);

  s = await p.holdInteract((x) => !!x.patient, { timeout: 90, every: 100, label: 'excavation' });
  check.ok(!!s.patient, 'Holding E digs the guest out', `condition ${s.patient.condition}`);
  await p.shot(people > 1 ? `patient-out-${index + 1}` : 'patient-out');
  const id = s.patient.personId;
  if (people > 1) check.ok(s.people[id].status !== 'rescued' && s.people.filter((x) => x.status === 'rescued').length === index, 'Digging someone out is not yet a rescue: they still need stabilising', s.people.map((x) => x.status).join(', '));
  // Three abstract stabilisation steps, one press of E each.
  s = await p.until(
    async (x) => {
      if (x.people[id].status === 'rescued' || x.patient?.stabilized) return true;
      if (!x.player.channel) await p.interact().catch(() => {});
      return false;
    },
    { timeout: 40, every: 150, label: 'stabilised' },
  );
  if (!last) {
    // Someone is still under the snow: the shift goes on, the count moves by exactly one, and the search is open again.
    s = await p.until((x) => x.people[id].status === 'rescued' && !x.patient, { timeout: 10, label: 'rescue counted' });
    const count = s.people.filter((x) => x.status === 'rescued').length;
    const progress = await page.evaluate(() => document.getElementById('rescue-progress')?.textContent ?? null);
    check.ok(count === index + 1 && progress === `${index + 1} of ${people} rescued`, `Progress reads ${index + 1} of ${people} rescued`, progress ?? 'no count on screen');
    check.ok(s.phase === 'incident' && !s.debrief && !/All accounted for/.test((await page.textContent('.hud')) ?? ''), 'The mission is not complete while anyone is still buried');
    // Pressing the rescue action again where they were dug out changes nothing.
    for (let i = 0; i < 3; i++) {
      if (p.touch) await page.click('.prompt', { timeout: 500 }).catch(() => {});
      else await page.keyboard.press('e');
      await sleep(120);
    }
    const again = await p.state();
    check.ok(again.people.filter((x) => x.status === 'rescued').length === count && !again.patient, 'Repeating the action does not count anyone twice', again.people.map((x) => x.status).join(', '));
    return { state: s.moxie.state, sends: s.moxie.sends };
  }
  s = await p.until((x) => x.phase === 'evacuation', { timeout: 20, label: 'evacuation phase' });
  if (people > 1) {
    const progress = await page.evaluate(() => document.getElementById('rescue-progress')?.textContent ?? null);
    check.ok(s.people.every((x) => x.status === 'rescued') && progress === 'All accounted for', 'All accounted for shows once every person has been rescued', progress ?? 'no count on screen');
  }
  const card = await page.textContent('.member[data-key="patient"]');
  check.ok(/Stable|Guarded|Serious|Critical/.test(card ?? ''), 'Patient has a readable condition state', (card ?? '').replace(/\s+/g, ' ').trim());
  s = await p.until((x) => x.player.mode === 'towing', { timeout: 20, label: 'sled hitched' }).catch(async () => {
    await p.interact();
    return p.until((x) => x.player.mode === 'towing', { timeout: 20, label: 'sled hitched' });
  });
  await p.shot('packaged');
  return s;
}

async function towToBench(p, check) {
  check.ok(await p.follow([...TOE_ENTRY].reverse(), 20), 'Towed the sled back off the debris');
  // The snowmobile cannot take a patient: its prompt refuses with a reason.
  const s = await p.state();
  if (dist(s.player.pos, s.snowmobile.pos) < 140) {
    await p.walkTo(s.snowmobile.pos, 50, 20);
    const why = await p.page.evaluate(() => document.querySelector('.prompt--locked em')?.textContent ?? null);
    check.ok(!!why, 'Snowmobile refuses a patient, with the reason on the prompt', why ?? '');
  }
  check.ok(await p.follow(TOE_TRAIL.slice(1), 26), 'Towed the sled up Toe Trail to Bowl Bench');
}

async function evacSnowcat(p, check) {
  const page = p.page;
  let s = await p.until((x) => x.cat.state === 'waiting', { timeout: 300, label: 'snowcat at Bowl Bench' });
  await p.shot('snowcat-waiting');
  await p.walkTo(s.cat.pos, 58, 40);
  await p.interact('snowcat');
  s = await p.until((x) => x.player.mode === 'snowcat', { timeout: 10, label: 'loaded' });
  check.ok(s.patient.carrier === 'snowcat', 'Patient loaded into the snowcat at Bowl Bench');
  check.ok(await p.ride('aid-station', { goal: PLACES.aid, tolerance: 90, timeout: 240, view: 'field' }), 'Drove the snowcat down the groomed route to the Base Aid Station');
  await p.shot('snowcat-at-base');
  await p.interact();
  return p.until((x) => x.phase === 'debrief', { timeout: 40, label: 'debrief' });
}

async function evacHelicopter(p, check) {
  const page = p.page;
  await p.walkTo(PLACES['bench-lz'], 34, 60);
  let s = await p.until((x) => x.heli.state === 'landed', { timeout: 120, label: 'helicopter on the pad' });
  await p.shot('helicopter-landed');
  await p.interact();
  s = await p.until((x) => x.patient.carrier === 'helicopter' || x.phase === 'debrief', { timeout: 10, label: 'handoff' });
  check.ok(true, 'Patient handed off at Bench Landing Zone');
  return p.until((x) => x.phase === 'debrief', { timeout: 60, label: 'debrief' });
}

async function evacSled(p, check) {
  // No snowcat, no helicopter: tow the sled down the groomed route by hand.
  check.ok(await p.ride('aid-station', { goal: PLACES.aid, tolerance: 90, timeout: 420, view: 'field' }), 'Towed the sled down the groomed route to the Base Aid Station');
  await p.shot('sled-at-base');
  await p.interact();
  return p.until((x) => x.phase === 'debrief', { timeout: 40, label: 'debrief' });
}

async function debrief(p, check, s) {
  const page = p.page;
  await page.waitForSelector('.overlay--debrief');
  const d = s.debrief;
  check.ok(!!d && d.scores.length === 5, 'Debrief scores preparedness, decisions, crew safety, rescue and delivery', d ? d.scores.map((c) => `${c.label} ${Math.round(c.score)}`).join(', ') : '');
  check.ok(d.timeline.length >= 6 && d.connections.length >= 1, 'Debrief has a timeline and morning-to-outcome connections', `${d.timeline.length} entries, ${d.connections.length} connections`);
  check.ok(!!d.suggestion?.title, 'Debrief suggests one thing to try differently', d.suggestion?.title ?? '');
  const again = await page.evaluate(() => {
    const b = document.querySelector('.debrief__again .btn--primary');
    return b ? { text: b.textContent, seed: b.getAttribute('data-seed'), focused: document.activeElement === b } : null;
  });
  check.ok(!!again && /Play Again/.test(again.text) && again.seed === s.seed, 'Play Again is the primary action and defaults to the same seed', again ? `${again.seed}${again.focused ? ', focused' : ''}` : '');
  const other = await page.evaluate(() => document.querySelector('.debrief__again .btn:not(.btn--primary)')?.getAttribute('data-seed') ?? null);
  check.ok(!!other && other !== s.seed, 'The other seed is offered separately', other ?? '');
  await p.shot('debrief');
  await page.evaluate(() => document.querySelector('.debrief')?.scrollTo(0, 520));
  await p.shot('debrief-scores');
  return d;
}

function publicPositions(s) {
  const out = [];
  for (const m of s.search.markers) if (m.kind !== 'strike') out.push({ what: `marker:${m.kind}`, pos: m.center });
  for (const c of s.search.spottedClues) out.push({ what: 'clue', pos: c.pos });
  if (s.incident) {
    out.push({ what: 'search-centre', pos: s.incident.searchArea.center });
    out.push({ what: 'last-known', pos: s.incident.lastKnown });
  }
  return out;
}

async function playShift(browser, origin, plan) {
  const check = new Check(plan.tag);
  console.log(`\n== ${plan.title} ==`);
  const session = await open(browser, origin, { seed: plan.seed, width: plan.width ?? 1366, height: plan.height ?? 800, tag: plan.tag, check, touch: !!plan.touch, fixture: plan.fixture });
  const { page, player: p } = session;
  const info = await p.info();
  check.ok(info.seed === plan.seed, `Loaded seed ${plan.seed}`, `${session.url}, ${info.renderer}`);
  const result = { tag: plan.tag, check };
  try {
    await briefing(p, check, plan);
    const ops = await sameWorld(p, check, plan);
    await opening(p, check, plan);
    if (plan.control !== 'none') {
      await rideUp(p, check, ops);
      await recheckAndReport(p, check, plan);
    }
    if (plan.pauseCheck) await pauseHolds(p, check);
    await report(p, check);
    await respond(p, check);
    const beforeSearch = await p.state();
    const people = beforeSearch.people.length;
    if (plan.people) {
      check.ok(people === plan.people, `The ${plan.fixture} fixture buries ${plan.people}`, `${people} missing`);
      const call = beforeSearch.radio.map((r) => r.text).join(' ');
      check.ok(plan.people === 1 ? !/are missing/.test(call) : new RegExp(`${['', '', 'Two', 'Three'][plan.people]} people are missing`).test(call), 'Dispatch says how many are missing');
      check.ok(beforeSearch.people.every((x) => x.status === 'unlocated' && x.pos === null), 'Everyone starts unlocated, with no position in the shared state');
    }
    const dugOut = [];
    let resumed = null;
    for (let index = 0; index < people; index++) {
      const found = index === 0 ? await search(p, check, plan) : await followMoxie(p, check, index, people, resumed);
      // Nothing the game showed before the strike was the buried spot itself.
      const strike = found.search.strike;
      const shown = publicPositions(found);
      const closest = shown.reduce((best, x) => (dist(x.pos, strike) < best.d ? { d: dist(x.pos, strike), what: x.what } : best), { d: Infinity, what: '' });
      check.ok(closest.d > 20, 'No marker, clue or dispatch point sat on the buried guest', `closest was ${closest.what} at ${Math.round(closest.d)} m; search area ${beforeSearch.incident.searchArea.radius} m`);
      for (const other of dugOut) check.ok(dist(other, strike) > 150, 'Each person is in their own pocket of the debris', `${Math.round(dist(other, strike))} m from the last find`);
      dugOut.push({ ...strike });
      resumed = await rescue(p, check, { ...plan, call: index === 0 ? plan.call : null, index, people });
    }
    if (plan.pauseCheck) await pauseHolds(p, check);
    let final;
    if (plan.evac === 'sled') {
      check.ok(await p.follow([...TOE_ENTRY].reverse(), 20), 'Towed the sled back off the debris');
      final = await evacSled(p, check);
    } else {
      await towToBench(p, check);
      final = plan.evac === 'snowcat' ? await evacSnowcat(p, check) : await evacHelicopter(p, check);
    }
    check.ok(final.facts.deliveredAt !== null && final.facts.evacMode === plan.evac, `Patient delivered by ${plan.evac}`, `incident clock ${Math.round(final.clock.incident)} s`);
    check.ok(final.facts.restricted.length === 0, 'The crew was never logged inside closed or out-of-bounds-only terrain on the crew-safe line', `${final.facts.restrictedSeconds.toFixed(1)} s`);
    result.debrief = await debrief(p, check, final);
    result.facts = final.facts;
    result.final = final;
    if (plan.after) await plan.after(session, check, final);
  } catch (error) {
    check.ok(false, `Shift played to the debrief`, error.message);
    await p.shot('failure').catch(() => {});
  }
  check.ok(session.errors.length === 0, 'No page errors or console errors', session.errors.slice(0, 3).join(' | '));
  check.ok(session.failedRequests.length === 0, 'Every asset request succeeded', session.failedRequests.slice(0, 3).join(' | '));
  await session.context.close();
  return result;
}

async function replayCheck(session, check, final) {
  const { page, player: p } = session;
  const firstIncident = final.incident;
  const firstReadings = JSON.stringify(Object.values(final.zones).map((z) => z.readings.snowfallCm));
  await p.click('.debrief__again .btn--primary');
  await page.waitForSelector('.overlay--board');
  let s = await p.state();
  check.ok(s.phase === 'briefing' && s.seed === final.seed && s.clock.shift === 0 && s.patient === null, 'Play Again restarts the same seed from the briefing');
  check.ok(!(await page.isVisible('#title')) && (await page.evaluate(() => window.__powderhounds.title)) === false, 'Play Again goes to the storm board, not back to the opening screen');
  check.ok(JSON.stringify(Object.values(s.zones).map((z) => z.readings.snowfallCm)) === firstReadings, 'Same seed: the storm board readings repeat exactly');
  // Refresh on the game route: assets load again and the seed in the URL is honoured.
  await page.reload();
  await page.waitForFunction(() => window.__powderhounds && !document.getElementById('boot'), null, { timeout: patient(30000) });
  s = await p.state();
  check.ok(s.seed === final.seed && s.phase === 'briefing' && (await page.isVisible('#start-patrol')), 'Refresh at /powderhounds/ reloads the game on the same seed, at the opening screen', page.url());
  return firstIncident;
}

/** Play Again on a fixture: the same seed draws the same party, and nothing from the last shift is left running. */
async function fixtureReplay(session, check, final) {
  const { page, player: p } = session;
  const headline = final.debrief?.headline ?? '';
  if (final.people.length > 1) check.ok(new RegExp(`All ${final.people.length} accounted for`).test(headline), 'The debrief counts everyone', headline.slice(0, 90));
  await p.click('.debrief__again .btn--primary');
  await page.waitForSelector('.overlay--board');
  const fixtures = await page.evaluate(() => Array.from(document.querySelectorAll('.board__seeds--qa .seed code')).map((x) => x.textContent));
  check.ok(fixtures.length === 3 && Object.values(FIXTURES).every((seed) => fixtures.includes(seed)), 'The storm board offers the three fixtures when opened with ?fixture=', fixtures.join(', '));
  const s = await p.state();
  check.ok(s.seed === final.seed && s.phase === 'briefing' && s.people.length === 0 && s.patient === null && s.search.markers.length === 0, 'Play Again restarts the fixture from a clean briefing');
  check.ok(!s.drone.flight && dist(s.drone.pos, DRONE_PAD) < 1 && s.guests.every((g) => g.state === 'waiting'), 'Restart clears the drone and puts the riders back in the lift line');
}

async function main() {
  await mkdir(outDir, { recursive: true });
  let origin = arg('url', null);
  let server = null;
  if (origin) origin = origin.replace(/\/powderhounds\/?$/, '');
  else {
    if (!existsSync(join(repoRoot, 'powderhounds', 'index.html'))) throw new Error('No build at ../powderhounds/. Run `npm run build` first.');
    ({ server, origin } = await serveRepo());
  }
  console.log(`PowderHounds browser check against ${origin}/powderhounds/ at ${SPEED}x`);
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

  const plans = [
    { tag: 'staged', title: 'Default seed, snowcat staged at Timberline Cache, ground evacuation', seed: DEFAULT_SEED, stage: true, recon: 'field', control: 'cannon', evac: 'snowcat', call: 'snowcat', pauseCheck: true, drone: 'grounded' },
    { tag: 'base', title: 'Default seed, snowcat left at Base Lodge, same inputs otherwise', seed: DEFAULT_SEED, stage: false, recon: 'field', control: 'cannon', evac: 'snowcat', call: 'snowcat', drone: 'grounded' },
    { tag: 'air', title: 'Alternate seed: Patrol Charge, drone, helicopter evacuation, then Play Again and refresh', seed: ALTERNATE_SEED, stage: false, recon: 'field', zone: 'kestrel-chutes', control: 'charge', evac: 'helicopter', call: 'helicopter', drone: 'fly', after: replayCheck },
    { tag: 'narrow', title: 'Narrow layout (390 x 844), on-screen controls: drone recon, manual search, sled evacuation', seed: DEFAULT_SEED, stage: false, recon: 'field', hourglassDrone: true, control: 'none', evac: 'sled', call: null, useMoxie: false, width: 390, height: 844, touch: true },
    ...[
      ['one', 1],
      ['two', 2],
      ['three', 3],
    ].map(([fixture, people]) => ({ tag: fixture, title: `Fixture ?fixture=${fixture}: ${people} buried, every one found and rescued, then Play Again`, seed: FIXTURES[fixture], fixture, people, stage: true, recon: 'field', control: 'none', evac: 'snowcat', call: 'snowcat', after: fixtureReplay })),
    { tag: 'two-touch', title: 'Fixture ?fixture=two on a narrow touchscreen (390 x 844): probe to the first, Moxie leads to the second, sled evacuation', seed: FIXTURES.two, fixture: 'two', people: 2, stage: false, recon: 'field', control: 'none', evac: 'sled', call: null, useMoxie: false, width: 390, height: 844, touch: true, after: fixtureReplay },
  ].filter((plan) => !ONLY || ONLY.split(',').includes(plan.tag));

  const results = [];
  for (const plan of plans) results.push(await playShift(browser, origin, plan));

  const staged = results.find((r) => r.tag === 'staged');
  const base = results.find((r) => r.tag === 'base');
  const compare = new Check('staging');
  if (staged?.facts && base?.facts) {
    console.log('\n== Staging comparison on the default seed ==');
    const a = staged.facts;
    const b = base.facts;
    compare.ok(a.heliGroundedAt !== null && b.heliGroundedAt !== null, 'Helicopter is grounded in both runs');
    compare.ok(a.cat.from !== b.cat.from, 'The snowcat really started from different places', `${a.cat.from} vs ${b.cat.from}`);
    compare.ok(a.cat.routeLength < b.cat.routeLength, 'Staged snowcat drove a shorter route to the pickup', `${Math.round(a.cat.routeLength)} m vs ${Math.round(b.cat.routeLength)} m`);
    const waitA = a.cat.arrivedAt - a.cat.calledAt;
    const waitB = b.cat.arrivedAt - b.cat.calledAt;
    compare.ok(waitA < waitB, 'Staged snowcat reached the pickup sooner after the call', `${Math.round(waitA)} s vs ${Math.round(waitB)} s`);
    const textA = staged.debrief.connections.map((c) => `${c.cause} ${c.effect}`).join(' ');
    const textB = base.debrief.connections.map((c) => `${c.cause} ${c.effect}`).join(' ');
    compare.ok(/Timberline/.test(textA) && /Base Lodge/.test(textB) && textA !== textB, 'Each debrief names its own staging decision and what it did');
    compare.note(`Staged: ${staged.debrief.connections.find((c) => /cat|Timberline/i.test(c.cause + c.effect))?.effect ?? ''}`);
    compare.note(`Base:   ${base.debrief.connections.find((c) => /cat|Base Lodge/i.test(c.cause + c.effect))?.effect ?? ''}`);
    compare.note(`Delivery on the incident clock: staged ${Math.round(staged.final.clock.incident)} s, base ${Math.round(base.final.clock.incident)} s`);
  }

  await browser.close();
  server?.close();

  const all = [...results.map((r) => r.check), compare];
  const failed = all.flatMap((c) => c.failed.map((f) => `${c.name}: ${f.label}${f.detail ? ` (${f.detail})` : ''}`));
  const total = all.reduce((n, c) => n + c.results.length, 0);
  const summary = {
    speed: SPEED,
    origin,
    scenarios: results.map((r) => ({ tag: r.tag, passed: r.check.results.filter((x) => x.pass).length, failed: r.check.failed.length, total: r.check.results.length, score: r.debrief ? Math.round(r.debrief.total) : null })),
    failed,
  };
  await writeFile(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
  console.log(`\n${total - failed.length} of ${total} checks passed.`);
  if (failed.length) {
    console.log('Failed:');
    for (const f of failed) console.log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
