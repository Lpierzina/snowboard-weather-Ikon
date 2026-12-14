// Touch check: plays whole shifts in the built game with touch input only, in
// phone-sized viewports in system Chrome, and asserts on what a player can see.
//
//   node scripts/touch-check.mjs                    serve the repo root, run every scenario
//   node scripts/touch-check.mjs --only portrait    one scenario (portrait, landscape, sizes, hybrid)
//   node scripts/touch-check.mjs --url http://localhost:5199/powderhounds/   use a running server
//   node scripts/touch-check.mjs --speed 1          real-time pacing (default 3)
//
// Every finger is a touch point sent through the DevTools protocol, so two of
// them can be down at once: a thumb on the stick and a thumb on a tool, or two
// fingers pinching the map. The phone scenarios never send a key or a mouse
// event, and each one ends by asking the page whether it received any.
//
// This is Chrome's touch emulation on a desktop machine. It is not a phone.

import { chromium } from 'playwright-core';
import { withMap } from './map-mode.mjs';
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
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

const PLACES = {
  'tower-three': { x: 1680, y: 2540 },
  'north-bowl': { x: 1180, y: 1080 },
  'kestrel-chutes': { x: 2520, y: 960 },
  'bowl-bench': { x: 990, y: 1790 },
  'bench-lz': { x: 960, y: 1935 },
  'hourglass-toe': { x: 640, y: 2250 },
  'aid-station': { x: 1930, y: 4460 },
  aid: { x: 1880, y: 4392 },
  // The snowcat's unloading bay: the head of the Aid Station approach, well short of the building.
  'aid-bay': { x: 1581.27, y: 4290.63 },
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

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.map': 'application/json' };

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

/** Fingers on the glass. Each one keeps its identity from touch-down to lift, and any number can be down together. */
class Fingers {
  constructor(cdp) {
    this.cdp = cdp;
    this.points = new Map();
    this.next = 1;
  }
  /** touchStart and touchMove list every finger that is down. touchEnd and touchCancel list the fingers that are leaving. */
  async send(type, points = [...this.points.values()]) {
    const touchPoints = points.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, id: p.id, radiusX: 9, radiusY: 9, force: 1 }));
    await this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  }
  async down(x, y) {
    const id = this.next++;
    this.points.set(id, { id, x, y });
    await this.send('touchStart');
    return id;
  }
  async move(id, x, y) {
    const p = this.points.get(id);
    if (!p) return;
    p.x = x;
    p.y = y;
    await this.send('touchMove');
  }
  async up(id) {
    const p = this.points.get(id);
    if (!p) return;
    this.points.delete(id);
    await this.send('touchEnd', [p]);
  }
  /** The system takes every touch away: an incoming call, an edge swipe. */
  async cancelAll() {
    this.points.clear();
    await this.send('touchCancel', []);
  }
  async tap(x, y, hold = 50) {
    const id = await this.down(x, y);
    await sleep(hold);
    await this.up(id);
  }
  async drag(from, to, { steps = 10, pause = 16, settle = 60 } = {}) {
    const id = await this.down(from.x, from.y);
    for (let i = 1; i <= steps; i++) {
      await sleep(pause);
      await this.move(id, from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
    }
    await sleep(settle);
    await this.up(id);
  }
}

class Player {
  constructor(page, cdp, check, tag) {
    this.page = page;
    this.touch = new Fingers(cdp);
    this.check = check;
    this.tag = tag;
    this.shots = 0;
    this.banners = new Set();
  }

  state() {
    return this.page.evaluate(() => window.__powderhounds.state);
  }
  info() {
    return this.page.evaluate(() => ({ view: window.__powderhounds.view, camera: window.__powderhounds.camera, map: window.__powderhounds.map, seed: window.__powderhounds.seed, controls: window.__powderhounds.controls, w: window.innerWidth, h: window.innerHeight }));
  }
  project(pos) {
    return this.page.evaluate((p) => window.__powderhounds.project(p), pos);
  }
  async shot(name) {
    this.shots++;
    const file = join(outDir, `touch-${this.tag}-${String(this.shots).padStart(2, '0')}-${name}.png`);
    await this.page.screenshot({ path: file });
    return file;
  }
  async simWait(seconds) {
    await sleep((seconds * 1000) / SPEED);
  }
  async until(test, { timeout = 60, every = 120, label = 'condition' } = {}) {
    const deadline = Date.now() + (timeout * 1000) / Math.min(SPEED, 1);
    for (;;) {
      const s = await this.state();
      const banner = await this.page.evaluate(() => document.querySelector('.banner')?.textContent ?? null);
      if (banner) this.banners.add(banner);
      if (await test(s)) return s;
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
      await sleep(every);
    }
  }

  /** The on-screen box of the first visible element that matches, or null. */
  box(selector) {
    return this.page.evaluate((sel) => {
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        return { x: r.left, y: r.top, w: r.width, h: r.height, text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(), label: el.getAttribute('aria-label') ?? '' };
      }
      return null;
    }, selector);
  }
  async visible(selector) {
    return (await this.box(selector)) !== null;
  }
  text(selector) {
    return this.page.evaluate((sel) => document.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null, selector);
  }

  /** True when a screen point is over the game canvas and not under a HUD element. */
  onCanvas(point) {
    return this.page.evaluate(({ x, y }) => x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight && document.elementFromPoint(x, y)?.tagName === 'CANVAS', point);
  }

  /** Scroll with a finger, the way a reader does, until the element is inside its scrolling panel. */
  async reveal(selector) {
    for (let i = 0; i < 14; i++) {
      const where = await this.page.evaluate((sel) => {
        const el = Array.from(document.querySelectorAll(sel)).find((e) => e.getBoundingClientRect().width > 0);
        if (!el) return null;
        let scroller = el.parentElement;
        while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement;
        const r = el.getBoundingClientRect();
        if (!scroller) return { r: { top: r.top, bottom: r.bottom }, c: null };
        const c = scroller.getBoundingClientRect();
        return { r: { top: r.top, bottom: r.bottom }, c: { top: Math.max(0, c.top), bottom: Math.min(window.innerHeight, c.bottom), left: c.left, width: c.width } };
      }, selector);
      if (!where) throw new Error(`Nothing on screen matches ${selector}`);
      if (!where.c) return;
      const { r, c } = where;
      const below = r.bottom - (c.bottom - 6);
      const above = c.top + 6 - r.top;
      if (below <= 0 && above <= 0) return;
      const span = (c.bottom - c.top) * 0.55;
      const x = c.left + c.width * 0.5;
      const mid = (c.top + c.bottom) / 2;
      const by = below > 0 ? Math.min(below + 24, span) : -Math.min(above + 24, span);
      await this.touch.drag({ x, y: mid + by / 2 }, { x, y: mid - by / 2 }, { steps: 8, pause: 22, settle: 120 });
      await sleep(260);
    }
    throw new Error(`Could not scroll ${selector} into view by touch`);
  }

  /** Tap a HUD control with one finger. */
  async tap(selector, { reveal = true } = {}) {
    if (reveal) await this.reveal(selector).catch(() => {});
    const b = await this.box(selector);
    if (!b) throw new Error(`Nothing to tap: ${selector}`);
    const point = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const hit = await this.page.evaluate(({ x, y, sel }) => !!document.elementFromPoint(x, y)?.closest(sel), { ...point, sel: selector });
    if (!hit) throw new Error(`${selector} is covered at ${Math.round(point.x)},${Math.round(point.y)}`);
    await this.touch.tap(point.x, point.y);
    await sleep(90);
    return b;
  }

  async setView(view) {
    const info = await this.info();
    if (info.view !== view) await this.tap('.topbtns [data-act="view"]');
    await this.page.waitForFunction((v) => window.__powderhounds.view === v && Math.abs(window.__powderhounds.camera.blend - (v === 'ops' ? 1 : 0)) < 0.01, view, { timeout: 15000 });
  }

  async settle(pos) {
    const software = (await this.info()).map.software;
    if (software) await sleep(1200);
    let p = await this.project(pos);
    for (let i = 0; i < 40; i++) {
      await sleep(software ? 1200 : 70);
      const next = await this.project(pos);
      const moved = Math.hypot(next.x - p.x, next.y - p.y);
      p = next;
      if (moved < 0.5) break;
    }
    return p;
  }

  /** Tap a place in the world with one finger. */
  async tapWorld(pos) {
    const p = await this.settle(pos);
    if (!(await this.onCanvas(p))) throw new Error(`World point ${Math.round(pos.x)},${Math.round(pos.y)} is not on clear screen (${Math.round(p.x)},${Math.round(p.y)})`);
    await this.touch.tap(p.x, p.y);
    await sleep(80);
    return p;
  }

  /** Operations map: drag with one finger until a place is on clear map, not under a sheet or a button. */
  async showOnMap(pos) {
    for (let i = 0; i < 8; i++) {
      const p = await this.settle(pos);
      const { controls } = await this.info();
      const c = controls.clear;
      const inside = p.x > c.l + 30 && p.x < c.r - 30 && p.y > c.t + 30 && p.y < c.b - 30;
      if (inside && (await this.onCanvas(p))) return p;
      const centre = { x: (c.l + c.r) / 2, y: (c.t + c.b) / 2 };
      const want = { x: centre.x - p.x, y: centre.y - p.y };
      const reach = { x: Math.max(40, (c.r - c.l) / 2 - 30), y: Math.max(40, (c.b - c.t) / 2 - 30) };
      const d = { x: Math.max(-reach.x, Math.min(reach.x, want.x)), y: Math.max(-reach.y, Math.min(reach.y, want.y)) };
      const from = { x: centre.x - d.x / 2, y: centre.y - d.y / 2 };
      const to = { x: centre.x + d.x / 2, y: centre.y + d.y / 2 };
      if (!(await this.onCanvas(from))) throw new Error('No clear map to drag');
      await this.touch.drag(from, to, { steps: 8, pause: 16 });
      await sleep(120);
    }
    throw new Error(`Could not bring ${Math.round(pos.x)},${Math.round(pos.y)} onto clear map by dragging`);
  }

  /** Two fingers on the map, spreading or closing around a point. */
  async pinch(centre, from, to, { steps = 10, stagger = false } = {}) {
    const a = await this.touch.down(centre.x - from / 2, centre.y);
    await sleep(30);
    const b = await this.touch.down(centre.x + from / 2, centre.y);
    for (let i = 1; i <= steps; i++) {
      const spread = from + ((to - from) * i) / steps;
      await sleep(18);
      await this.touch.move(a, centre.x - spread / 2, centre.y);
      await this.touch.move(b, centre.x + spread / 2, centre.y);
    }
    await sleep(50);
    if (stagger) {
      // One finger leaves first and the other lingers and slides: the usual untidy end of a pinch.
      await this.touch.up(a);
      await sleep(60);
      await this.touch.move(b, centre.x + to / 2 + 3, centre.y + 2);
      await sleep(60);
      await this.touch.up(b);
    } else {
      await this.touch.up(a);
      await this.touch.up(b);
    }
    await sleep(150);
  }

  async closePanel() {
    if (await this.visible('[data-act="deselect"]')) await this.tap('[data-act="deselect"]', { reveal: false });
    await this.page.waitForFunction(() => !document.querySelector('.panel--zone, .panel--landmark'), null, { timeout: 5000 });
  }

  // --- movement --------------------------------------------------------------

  stickCentre() {
    return this.box('.stick__base').then((b) => (b ? { x: b.x + b.w / 2, y: b.y + b.h / 2, r: b.w / 2 } : null));
  }

  /** Hold the thumbstick toward a point until the patroller is within reach of it. */
  async stickTo(target, tolerance = 30, timeout = 90) {
    await this.setView('field');
    const c = await this.stickCentre();
    if (!c) throw new Error('The thumbstick is not on screen');
    const deadline = Date.now() + (timeout * 1000) / Math.min(SPEED, 1);
    const id = await this.touch.down(c.x, c.y);
    let last = Infinity;
    let stuck = 0;
    try {
      for (;;) {
        const s = await this.state();
        const gap = dist(s.player.pos, target);
        if (gap <= tolerance) return true;
        if (Date.now() > deadline) return false;
        stuck = gap > last - 0.5 ? stuck + 1 : 0;
        last = gap;
        if (stuck > 30) return false;
        const reach = c.r * 0.8;
        await this.touch.move(id, c.x + ((target.x - s.player.pos.x) / gap) * reach, c.y + ((target.y - s.player.pos.y) / gap) * reach);
        await sleep(40);
      }
    } finally {
      await this.touch.up(id);
      await sleep(60);
    }
  }

  /** Walk somewhere: the stick for the distance, taps on the snow for the last few steps. */
  async walkTo(target, tolerance = 14, timeout = 90) {
    await this.setView('field');
    let s = await this.state();
    if (dist(s.player.pos, target) > Math.max(70, tolerance)) await this.stickTo(target, Math.max(48, tolerance), timeout);
    const deadline = Date.now() + (timeout * 1000) / Math.min(SPEED, 1);
    let last = Infinity;
    let stuck = 0;
    for (;;) {
      s = await this.state();
      const gap = dist(s.player.pos, target);
      if (gap <= tolerance) return true;
      if (Date.now() > deadline) return false;
      stuck = gap > last - 1 ? stuck + 1 : 0;
      last = gap;
      if (stuck > 25) return false;
      const there = await this.project(target);
      if (await this.onCanvas(there)) await this.touch.tap(there.x, there.y);
      else if (!(await this.stickTo(target, Math.max(tolerance, 10), 8))) return false;
      await sleep(Math.max(120, 450 / SPEED));
    }
  }

  async follow(points, tolerance = 18) {
    for (const p of points) {
      if (!(await this.walkTo(p, tolerance))) return false;
    }
    return true;
  }

  // --- map and route ---------------------------------------------------------

  /** Select a landmark or zone on the map with a tap, then press Set Waypoint in its sheet. */
  async waypoint(place) {
    await this.setView('ops');
    await this.closePanel();
    await this.showOnMap(PLACES[place]);
    await this.tapWorld(PLACES[place]);
    await this.page.waitForFunction(() => document.querySelector('.panel--landmark, .panel--zone'), null, { timeout: 5000 });
    const button = (await this.visible('.panel__pin [data-act="landmark-waypoint"]')) ? '.panel__pin [data-act="landmark-waypoint"]' : '.panel__pin [data-act="zone"][data-action="waypoint"]';
    await this.tap(button, { reveal: false });
    const s = await this.state();
    if (s.waypoint?.landmarkId !== place) throw new Error(`Wanted a waypoint at ${place}, got ${s.waypoint?.label ?? 'none'}`);
  }

  /** Follow Route, the on-screen button for what G does on a keyboard. */
  async go() {
    await this.tap('[data-act="ride"]', { reveal: false });
    await sleep(150);
  }

  async ride(place, { tolerance = 60, timeout = 150, view = 'ops', goal = PLACES[place] } = {}) {
    await this.waypoint(place);
    await this.go();
    await this.closePanel();
    if (view === 'field') await this.setView('field');
    const deadline = Date.now() + (timeout * 1000) / Math.min(SPEED, 1);
    let still = 0;
    let last = null;
    let facing = null;
    for (;;) {
      const s = await this.state();
      const banner = await this.page.evaluate(() => document.querySelector('.banner')?.textContent ?? null);
      if (banner) this.banners.add(banner);
      if (dist(s.player.pos, goal) <= tolerance) return true;
      if (Date.now() > deadline) return false;
      // The snowcat turns round where it stands before it sets off: turning is not being stuck.
      const turned = facing && Math.abs(facing.x * s.player.facing.y - facing.y * s.player.facing.x) > 0.01;
      still = last && dist(last, s.player.pos) < 0.5 && !turned ? still + 1 : 0;
      last = s.player.pos;
      facing = s.player.facing;
      if (still > 14) return false;
      await sleep(150);
    }
  }

  // --- actions and tools -----------------------------------------------------

  /** The size the game is drawn at, in CSS pixels. */
  canvasSize() {
    return this.page.evaluate(() => {
      const r = document.querySelector('#game canvas').getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height) };
    });
  }

  /** What the big action button says it will do. */
  action() {
    return this.page.evaluate(() => {
      const el = document.querySelector('.action');
      if (!el) return null;
      return { title: el.querySelector('b')?.textContent ?? '', note: el.querySelector('small')?.textContent ?? '', id: el.getAttribute('data-id'), locked: el.classList.contains('action--locked'), none: el.classList.contains('action--none'), busy: el.classList.contains('action--busy') };
    });
  }

  async act(expect) {
    const a = await this.action();
    if (expect && a?.title !== expect) throw new Error(`Expected the action button to say "${expect}", it says "${a?.title ?? 'nothing'}"`);
    await this.tap('.action', { reveal: false });
    await sleep(120);
    return a;
  }

  /** Use a tool: from the buttons beside the action button when it is there, from the tray when it is not. */
  async tool(id) {
    if (await this.visible(`.deck__quick .qt[data-id="${id}"]`)) {
      await this.tap(`.deck__quick .qt[data-id="${id}"]`, { reveal: false });
      return 'quick';
    }
    if (!(await this.visible('.tray'))) await this.tap('.qt--tools', { reveal: false });
    await this.page.waitForSelector('.tray', { timeout: 3000 });
    await this.tap(`.tray .tool[data-id="${id}"]`);
    return 'tray';
  }

  async toastText() {
    return this.page.evaluate(() => Array.from(document.querySelectorAll('.toast')).map((t) => t.textContent));
  }

  async ping() {
    await this.until((s) => s.search.pingCooldown <= 0, { timeout: 10, every: 60, label: 'probe ready' });
    const now = await this.state();
    if (now.search.strike) return now;
    const before = now.search.pings;
    await this.tool('probe');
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

  /** Every control on screen that a finger can press, with its size. */
  targets() {
    return this.page.evaluate(() => {
      const out = [];
      const seen = new Set();
      for (const el of document.querySelectorAll('#hud [data-act], #hud .stick')) {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) continue;
        if (seen.has(el)) continue;
        seen.add(el);
        const name = el.classList.contains('stick') ? 'stick' : `${el.dataset.act}${el.dataset.id ? `:${el.dataset.id}` : ''}${el.dataset.action ? `:${el.dataset.action}` : ''}${el.dataset.dir ? `:${el.dataset.dir}` : ''}`;
        // A control inside a scrolling box may be scrolled partly out of it: it is sized whole, and placed by the part that shows.
        let scroll = false;
        let l = r.left;
        let t = r.top;
        let rt = r.right;
        let b = r.bottom;
        for (let up = el.parentElement; up && up.id !== 'hud'; up = up.parentElement) {
          const flow = getComputedStyle(up).overflowY;
          if (flow !== 'auto' && flow !== 'scroll') continue;
          scroll = true;
          const c = up.getBoundingClientRect();
          l = Math.max(l, c.left);
          t = Math.max(t, c.top);
          rt = Math.min(rt, c.right);
          b = Math.min(b, c.bottom);
        }
        if (rt - l < 1 || b - t < 1) continue;
        out.push({ name, x: l, y: t, w: rt - l, h: b - t, fullW: r.width, fullH: r.height, scroll });
      }
      return out;
    });
  }
}

/** Sizes and spacing of what is on screen now. Controls inside a scrolling panel are sized, but may be scrolled partly out of it. */
async function auditTargets(p, check, stage) {
  const t = await p.targets();
  const info = await p.info();
  const small = t.filter((x) => x.fullW < 47.5 || x.fullH < 47.5);
  check.ok(small.length === 0, `${stage}: every touch target is at least 48 px`, small.length ? small.map((x) => `${x.name} ${Math.round(x.fullW)}x${Math.round(x.fullH)}`).join(', ') : `${t.length} targets`);
  const fixed = t;
  const off = fixed.filter((x) => x.x < -0.5 || x.y < -0.5 || x.x + x.w > info.w + 0.5 || x.y + x.h > info.h + 0.5);
  check.ok(off.length === 0, `${stage}: every control is fully on screen`, off.map((x) => `${x.name} at ${Math.round(x.x)},${Math.round(x.y)}`).join(', '));
  let overlap = null;
  let gap = Infinity;
  for (let i = 0; i < fixed.length; i++) {
    for (let j = i + 1; j < fixed.length; j++) {
      const a = fixed[i];
      const b = fixed[j];
      const dx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w));
      const dy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h));
      const d = Math.max(dx, dy);
      if (d < -1) overlap = `${a.name} / ${b.name}`;
      else gap = Math.min(gap, d);
    }
  }
  check.ok(!overlap && gap >= 3.5, `${stage}: no two controls touch`, overlap ? `overlap: ${overlap}` : `closest pair is ${gap === Infinity ? 'n/a' : `${Math.round(gap)} px`} apart`);
  return t;
}

/** No key caps on screen: nothing tells a touch player to press a key. */
async function noKeyboardWords(p, check, stage) {
  const found = await p.page.evaluate(() => {
    const out = [];
    for (const k of document.querySelectorAll('#hud kbd')) {
      const r = k.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push(k.textContent);
    }
    const text = Array.from(document.querySelectorAll('#hud .hud-right, #hud .hud-bottom, #hud .hud-overlay, #hud .hud-deck, #hud .hud-tray'))
      .map((e) => e.innerText ?? '')
      .join(' ');
    const words = text.match(/\b(right-click|Shift-click|WASD|Esc\b|press [A-Z]\b|hold E\b|\(E\)|\([1-8]\)|move key|Space\b)/gi) ?? [];
    return [...out, ...words];
  });
  check.ok(found.length === 0, `${stage}: no keyboard or mouse instruction on screen`, found.slice(0, 6).join(', '));
}

async function open(browser, origin, { seed, width, height, tag, check, touch = true, scale = 2 }) {
  const context = await browser.newContext(touch ? { viewport: { width, height }, deviceScaleFactor: scale, hasTouch: true, isMobile: true, userAgent: PHONE_UA } : { viewport: { width, height }, deviceScaleFactor: 1, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  const failedRequests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`);
  });
  // Count every key and every mouse pointer the page receives, so a touch run can prove it used neither.
  await page.addInitScript(() => {
    window.__inputs = { keys: 0, mouse: 0, touch: 0 };
    window.addEventListener('keydown', () => window.__inputs.keys++, true);
    window.addEventListener('pointerdown', (e) => (e.pointerType === 'mouse' ? window.__inputs.mouse++ : window.__inputs.touch++), true);
    window.addEventListener('wheel', () => window.__inputs.mouse++, true);
    try {
      localStorage.clear();
    } catch {
      // Storage may be unavailable; the game falls back to its defaults.
    }
  });
  const params = new URLSearchParams();
  if (seed !== DEFAULT_SEED) params.set('seed', seed);
  if (SPEED !== 1) params.set('speed', String(SPEED));
  const url = `${origin}/powderhounds/${params.size ? `?${params}` : ''}`;
  await page.goto(withMap(url));
  await page.waitForFunction(() => window.__powderhounds && !document.getElementById('boot'), null, { timeout: 30000 });
  const cdp = await context.newCDPSession(page);
  const player = new Player(page, cdp, check, tag);
  // The opening screen first. Start Patrol is pressed with whatever this run plays with: a finger, or the mouse.
  if (touch) await player.tap('#start-patrol', { reveal: false });
  else await page.click('#start-patrol');
  await page.waitForSelector('.overlay--board');
  await page.waitForFunction(() => document.getElementById('title').hidden, null, { timeout: 5000 });
  return { context, page, cdp, player, errors, failedRequests, url };
}

// --- the shift, played by touch -----------------------------------------------

async function board(p, check, plan) {
  const page = p.page;
  const info = await p.info();
  check.ok(info.controls.touch === true && info.controls.layout === plan.layout, `Touch controls and the ${plan.layout} layout from the first frame`, `${info.w} x ${info.h}`);
  check.ok(await p.visible('.overlay--board'), 'Storm board opens the shift');
  const controls = await p.text('.board__controls');
  check.ok(/thumb/i.test(controls ?? '') && !/WASD/.test(controls ?? ''), 'Storm board describes the touch controls', controls ?? '');
  await noKeyboardWords(p, check, 'Storm board');
  await p.shot('storm-board');
  await p.tap('[data-act="close-overlay"]');
  await page.waitForFunction(() => !document.querySelector('.overlay--board'), null, { timeout: 5000 });
  await p.setView('ops');
  await sleep(400);
}

/** Pinch, pan and scroll in the briefing, where a stray tap would select a zone. */
async function mapGestures(p, check, plan) {
  const page = p.page;
  const zone = PLACES['north-bowl'];

  // The briefing sheet folds away and back.
  const sheet = await p.box('.panel--briefing');
  check.ok(!!sheet, 'Briefing opens as a sheet over the map');
  const before = await p.info();
  if (plan.layout === 'portrait') {
    check.ok(sheet.y > before.h * 0.3, 'Portrait: the briefing sheet leaves the top of the mountain in view', `sheet starts at ${Math.round(sheet.y)} of ${before.h} px`);
  }
  await p.tap('.panel--briefing [data-act="panel-toggle"]', { reveal: false });
  await sleep(250);
  const folded = await p.box('.panel--briefing');
  check.ok(folded.h < 100 && folded.h < sheet.h * 0.5, 'The briefing sheet folds to one row', `${Math.round(sheet.h)} px -> ${Math.round(folded.h)} px`);
  await p.shot('briefing-folded');
  await p.tap('.panel--briefing [data-act="panel-toggle"]', { reveal: false });
  await sleep(250);

  // Scroll the briefing with a finger. The map under the sheet must not move, and nothing gets selected.
  const cam0 = (await p.info()).camera;
  const scroller = await p.box('.panel--briefing .panel__scroll');
  const x = scroller.x + scroller.w * 0.5;
  const span = Math.min(160, scroller.h * 0.6);
  await p.touch.drag({ x, y: scroller.y + scroller.h / 2 + span / 2 }, { x, y: scroller.y + scroller.h / 2 - span / 2 }, { steps: 8, pause: 22, settle: 120 });
  await sleep(350);
  const scrolled = await page.evaluate(() => document.querySelector('.panel--briefing .panel__scroll').scrollTop);
  const cam1 = await p.info();
  check.ok(scrolled > 30, 'A finger scrolls the briefing sheet', `scrolled ${Math.round(scrolled)} px`);
  check.ok(Math.abs(cam1.camera.x - cam0.x) < 0.5 && Math.abs(cam1.camera.y - cam0.y) < 0.5 && cam1.camera.zoom === cam0.zoom, 'Scrolling the sheet does not move or zoom the map');
  check.ok(!cam1.controls.selection.zone && !cam1.controls.selection.landmark && (await p.state()).waypoint === null, 'Scrolling the sheet selects nothing and sets no waypoint');

  // Fold the sheet to work on the map.
  await p.tap('.panel--briefing [data-act="panel-toggle"]', { reveal: false });
  await sleep(250);
  const at = await p.showOnMap(zone);

  // Pinch out over a zone: the map zooms, and the fingers lifting do not select the zone under them.
  const z0 = (await p.info()).camera.zoom;
  await p.pinch(at, 50, 170);
  let now = await p.info();
  const z1 = now.camera.zoom;
  check.ok(z1 > z0 * 1.5, 'Two fingers spreading zoom the map in', `zoom ${z0.toFixed(3)} -> ${z1.toFixed(3)}`);
  check.ok(!now.controls.selection.zone && !now.controls.selection.landmark, 'Ending a pinch does not select the zone under the fingers');
  check.ok((await p.state()).waypoint === null && (await p.state()).mark === null, 'Ending a pinch sets no waypoint and no mark');

  // The untidy pinch: one finger lifts first, the other slides a little, then lifts.
  const at2 = await p.showOnMap(zone);
  await p.pinch(at2, 150, 90, { stagger: true });
  now = await p.info();
  check.ok(now.camera.zoom < z1 * 0.9, 'Two fingers closing zoom the map out', `zoom ${z1.toFixed(3)} -> ${now.camera.zoom.toFixed(3)}`);
  check.ok(!now.controls.selection.zone && !now.controls.selection.landmark && (await p.state()).waypoint === null, 'A pinch that ends one finger at a time still selects nothing');

  // One finger drags the map. The lift at the end of the drag is not a tap.
  const at3 = await p.showOnMap(zone);
  const c0 = (await p.info()).camera;
  await p.touch.drag(at3, { x: at3.x + 46, y: at3.y + 38 }, { steps: 8 });
  await sleep(150);
  now = await p.info();
  check.ok(dist(now.camera, c0) * now.camera.zoom > 30, 'One finger drags the map', `${Math.round(dist(now.camera, c0) * now.camera.zoom)} px`);
  check.ok(!now.controls.selection.zone && !now.controls.selection.landmark && (await p.state()).waypoint === null, 'Ending a drag does not select a zone or set a waypoint');
  const scrollY = await page.evaluate(() => ({ y: window.scrollY, scale: window.visualViewport?.scale ?? 1 }));
  check.ok(scrollY.y === 0 && scrollY.scale === 1, 'Map gestures do not scroll or zoom the browser page');

  // The buttons do the same job as the pinch.
  const zb = (await p.info()).camera.zoom;
  await p.tap('[data-act="zoom"][data-dir="1"]', { reveal: false });
  await sleep(200);
  const zi = (await p.info()).camera.zoom;
  await p.tap('[data-act="zoom"][data-dir="-1"]', { reveal: false });
  await sleep(200);
  const zo = (await p.info()).camera.zoom;
  await p.tap('[data-act="fit"]', { reveal: false });
  // One software-rendered dimensional frame can take about a second; Fit Resort is an animation over several.
  await page.waitForFunction(() => !window.__powderhounds.fit().adjusted, null, { timeout: 60000 });
  const fit = await page.evaluate(() => ({ zoom: window.__powderhounds.camera.zoom, fit: window.__powderhounds.fit().zoom }));
  check.ok(zi > zb * 1.2 && zo < zi * 0.9 && Math.abs(fit.zoom - fit.fit) < 0.002, 'Zoom In, Zoom Out and Fit Resort work by touch', `${zb.toFixed(3)} -> ${zi.toFixed(3)} -> ${zo.toFixed(3)} -> fit ${fit.zoom.toFixed(3)}`);
  await auditTargets(p, check, 'Map with the sheet folded');
  await p.shot('map-gestures');
}

async function briefing(p, check, plan) {
  const page = p.page;
  const zone = 'north-bowl';

  // A deliberate tap selects the zone, and the sheet that opens does not hide it.
  await p.showOnMap(PLACES[zone]);
  await p.tapWorld(PLACES[zone]);
  await page.waitForSelector('.panel--zone');
  check.ok((await p.text('.panel--zone h2')) === 'North Bowl', 'A deliberate tap on North Bowl selects it');
  await sleep(700);
  const anchor = await p.project(PLACES[zone]);
  check.ok(await p.onCanvas(anchor), 'The selected zone stays in view beside its sheet', `anchor at ${Math.round(anchor.x)},${Math.round(anchor.y)}`);
  const pin = await p.box('.panel__pin [data-act="zone"][data-action="waypoint"]');
  check.ok(!!pin && /Set Waypoint/.test(pin.text), 'The zone sheet shows a Set Waypoint button', pin ? `${Math.round(pin.w)} x ${Math.round(pin.h)} px` : '');
  check.ok(!(await p.visible('.panel__pin [data-act="ride"]')), 'Follow Route is not offered during the briefing, when the route cannot be followed yet');
  await auditTargets(p, check, 'Zone sheet');
  await noKeyboardWords(p, check, 'Zone sheet');
  await p.shot('zone-sheet');

  await p.tap('.panel__pin [data-act="zone"][data-action="mark"]', { reveal: false });
  await p.tap('.panel__pin [data-act="zone"][data-action="waypoint"]', { reveal: false });
  let s = await p.state();
  check.ok(s.mark === zone && s.waypoint?.label === 'North Bowl', 'Mark and Set Waypoint work from the sheet', s.waypoint?.label ?? '');

  // Fold the zone sheet: the route actions stay on screen.
  await p.tap('.panel--zone [data-act="panel-toggle"]', { reveal: false });
  await sleep(200);
  check.ok(await p.visible('.panel__pin [data-act="zone"][data-action="waypoint"]'), 'Set Waypoint stays visible when the zone sheet is folded');
  await p.tap('.panel--zone [data-act="panel-toggle"]', { reveal: false });
  await sleep(200);

  // Recon and closing the zone are further down the sheet: scroll to them.
  const before = await p.text('.panel--zone .estimate');
  await p.tap('[data-act="zone"][data-action="field"]');
  await sleep(250);
  check.ok((await p.text('.panel--zone .estimate')) !== before, 'Field site visit from the sheet changes the estimate');
  await p.tap('[data-act="zone"][data-action="close"]');
  await page.waitForSelector('.panel--zone .chip--closed');
  check.ok(true, 'North Bowl closed from the sheet');

  // The selection and the waypoint are still there after a look at the field view.
  await p.setView('field');
  await sleep(200);
  await p.setView('ops');
  const info = await p.info();
  s = await p.state();
  check.ok(
    info.controls.selection.zone === zone && s.waypoint?.label === 'North Bowl' && s.mark === zone,
    'Switching to the field view and back keeps the selected zone and the waypoint',
    `selection ${info.controls.selection.zone ?? 'none'}, waypoint ${s.waypoint?.label ?? 'none'}, mark ${s.mark ?? 'none'}`,
  );
  await p.closePanel();

  // Stage the snowcat and head out, both further down the briefing sheet.
  await p.tap('.panel--briefing [data-act="panel-toggle"]', { reveal: false }).catch(() => {});
  await sleep(250);
  if (!(await p.visible('.panel--briefing .panel__scroll'))) await p.tap('.panel--briefing [data-act="panel-toggle"]', { reveal: false });
  const briefingText = await p.text('.panel--briefing');
  check.ok(/Tap a zone/.test(briefingText ?? '') && !/Press M/.test(briefingText ?? ''), 'The briefing is worded for touch');
  await p.tap(`[data-act="stage"][data-staged="${plan.stage ? '1' : '0'}"]`);
  await sleep(200);
  s = await p.state();
  check.ok(s.briefing.catDecision === (plan.stage ? 'staged' : 'base'), `Snowcat ${plan.stage ? 'staged at Timberline Cache' : 'left at Base Lodge'} by touch`, `${s.briefing.budgetUsed} of ${s.briefing.budgetTotal} min used`);
  await p.shot('briefing');
  await p.tap('[data-act="head-out"]');
  await p.until((x) => x.phase === 'opening', { label: 'opening phase' });
}

/** The thumb controls: stick, action button, tools tray, and everything that must let go of them. */
async function fieldControls(p, check, plan) {
  const page = p.page;
  await p.setView('field');
  await sleep(300);
  const hint = await p.text('.hint');
  check.ok(/thumb|stick/i.test(hint ?? ''), 'First-run hint describes the touch controls', hint ?? '');
  await noKeyboardWords(p, check, 'Field view');
  await p.shot('field-start');
  await p.tap('[data-act="hint-ok"]', { reveal: false });
  await sleep(150);
  check.ok(!(await p.visible('.hint')), 'The hint goes away when dismissed');

  // Layout: stick lower left, action lower right, the patroller between them and uncovered.
  const info = await p.info();
  const stick = await p.box('.stick');
  const action = await p.box('.action');
  check.ok(!!stick && stick.x < info.w * 0.3 && stick.y + stick.h > info.h * 0.7, 'The thumbstick is in the lower left', stick ? `${Math.round(stick.x)},${Math.round(stick.y)} ${Math.round(stick.w)} px` : 'missing');
  check.ok(!!action && action.x + action.w > info.w * 0.7 && action.y + action.h > info.h * 0.7 && action.w >= 96 && action.h >= 60, 'One large action button is in the lower right', action ? `${Math.round(action.w)} x ${Math.round(action.h)} px` : 'missing');
  let s = await p.state();
  const me = await p.project(s.player.pos);
  check.ok(await p.onCanvas(me), 'The patroller is not under the HUD or the thumb controls', `at ${Math.round(me.x)},${Math.round(me.y)}`);
  const c = info.controls.clear;
  check.ok(me.x > c.l && me.x < c.r && me.y > c.t && me.y < c.b, 'The patroller stands in the clear part of the screen', `clear ${Math.round(c.l)},${Math.round(c.t)} to ${Math.round(c.r)},${Math.round(c.b)}`);
  check.ok(await p.visible('.topbtns [data-act="view"]') && (await p.visible('.topbtns [data-act="pause"]')) && (await p.visible('.tracker__head')), 'Map, Pause and the current objective are on screen');
  await auditTargets(p, check, 'Field view');

  // The stick moves the patroller, and stops when the thumb lifts.
  const centre = await p.stickCentre();
  const start = { ...s.player.pos };
  let thumb = await p.touch.down(centre.x, centre.y);
  await p.touch.move(thumb, centre.x + centre.r * 0.8, centre.y);
  // Short walks: the lodge is not far to the east, and walking into its wall is not what is being tested.
  await p.simWait(0.5);
  s = await p.state();
  const moved = dist(s.player.pos, start);
  check.ok(moved > 20 && s.player.pos.x > start.x, 'The thumbstick moves the patroller', `${Math.round(moved)} m east`);

  // Second thumb, while the first is still on the stick: open the tools tray.
  await p.tap('.qt--tools', { reveal: false });
  await page.waitForSelector('.tray', { timeout: 3000 });
  const mid = await p.state();
  await p.simWait(0.35);
  s = await p.state();
  check.ok(dist(s.player.pos, mid.player.pos) > 8 && (await p.info()).controls.stick.x > 0.5, 'A second thumb opens Tools while the first keeps moving', `${Math.round(dist(s.player.pos, mid.player.pos))} m more`);
  await p.touch.up(thumb);
  await sleep(120);
  const stopA = await p.state();
  await p.simWait(0.6);
  const stopB = await p.state();
  check.ok(dist(stopA.player.pos, stopB.player.pos) < 0.5 && (await p.info()).controls.stick.x === 0, 'Lifting the thumb stops the patroller at once');

  // The tray: every ability, each with its name and its state in words.
  const tools = await page.evaluate(() => Array.from(document.querySelectorAll('.tray .tool')).map((t) => ({ id: t.dataset.id, name: t.querySelector('b')?.textContent ?? '', state: t.querySelector('.tool__state')?.textContent ?? '', locked: t.classList.contains('tool--locked') })));
  // Since Play as Moxie, the tray ends with the tool that changes who is played: it is not an ability and has no id.
  const abilities = tools.filter((t) => t.id);
  check.ok(abilities.length === 8 && tools.length - abilities.length <= 1 && tools.every((t) => t.name && t.state), 'The tools tray lists all eight abilities with a name and a state', tools.map((t) => t.name).join(', '));
  const locked = tools.filter((t) => t.locked);
  check.ok(locked.length > 0 && locked.every((t) => t.state.length > 4 && t.state !== 'Ready'), 'Each locked tool says what it is waiting for, with no hover', locked.slice(0, 2).map((t) => `${t.name}: ${t.state}`).join(' | '));
  await auditTargets(p, check, 'Tools tray');
  await p.shot('tools-tray');
  await p.tap('.tray [data-act="tray-toggle"]', { reveal: false });
  await sleep(150);
  check.ok(!(await p.visible('.tray')), 'The tray closes');

  // The system takes the touch away mid-move.
  thumb = await p.touch.down(centre.x, centre.y);
  await p.touch.move(thumb, centre.x, centre.y + centre.r * 0.8);
  await p.simWait(0.5);
  await p.touch.cancelAll();
  await sleep(120);
  const cancelA = await p.state();
  await p.simWait(0.6);
  const cancelB = await p.state();
  check.ok(dist(cancelA.player.pos, cancelB.player.pos) < 0.5 && (await p.info()).controls.stick.y === 0, 'A cancelled touch releases the stick');

  // Switch to the map with the thumb still on the stick.
  thumb = await p.touch.down(centre.x, centre.y);
  await p.touch.move(thumb, centre.x - centre.r * 0.8, centre.y);
  await p.simWait(0.4);
  await p.tap('.topbtns [data-act="view"]', { reveal: false });
  await sleep(150);
  let now = await p.info();
  const viewA = await p.state();
  await p.simWait(0.6);
  const viewB = await p.state();
  check.ok(now.view === 'ops' && now.controls.stick.x === 0 && dist(viewA.player.pos, viewB.player.pos) < 0.5, 'Switching to the map mid-move stops the patroller');
  await p.touch.move(thumb, centre.x - centre.r * 0.5, centre.y - 10);
  await sleep(60);
  await p.touch.up(thumb);
  await sleep(200);
  now = await p.info();
  s = await p.state();
  check.ok(!now.controls.selection.zone && !now.controls.selection.landmark && s.player.moveTarget === null, 'The thumb that was on the stick does nothing to the map when it lifts');
  await p.setView('field');
  const backA = await p.state();
  await p.simWait(0.6);
  const backB = await p.state();
  check.ok(dist(backA.player.pos, backB.player.pos) < 0.5 && backB.player.moveTarget === null, 'Back in the field view the patroller is still standing: no stuck movement');

  // Pause with the thumb on the stick.
  thumb = await p.touch.down(centre.x, centre.y);
  await p.touch.move(thumb, centre.x + centre.r * 0.8, centre.y);
  await p.simWait(0.4);
  await p.tap('.topbtns [data-act="pause"]', { reveal: false });
  await page.waitForSelector('.overlay--pause');
  check.ok((await p.info()).controls.stick.x === 0, 'Pausing mid-move releases the stick');
  await noKeyboardWords(p, check, 'Pause');
  await p.touch.up(thumb);
  await p.tap('.overlay--pause [data-act="pause"]', { reveal: false });
  await page.waitForFunction(() => !document.querySelector('.overlay--pause'), null, { timeout: 5000 });
  const pauseA = await p.state();
  await p.simWait(0.6);
  const pauseB = await p.state();
  check.ok(!pauseB.paused && dist(pauseA.player.pos, pauseB.player.pos) < 0.5, 'After resuming, the patroller is standing: no stuck movement');

  // Drag on the map, switch to the field with the finger still down: no order is given to the patroller.
  await p.setView('ops');
  const spot = await p.showOnMap(PLACES['kestrel-chutes']);
  const finger = await p.touch.down(spot.x, spot.y);
  await p.touch.move(finger, spot.x + 20, spot.y + 14);
  await sleep(40);
  await p.touch.move(finger, spot.x + 40, spot.y + 28);
  await p.tap('.topbtns [data-act="view"]', { reveal: false });
  await sleep(120);
  await p.touch.up(finger);
  await sleep(250);
  now = await p.info();
  s = await p.state();
  check.ok(now.view === 'field' && s.player.moveTarget === null && !now.controls.selection.zone && s.waypoint?.label === 'North Bowl', 'Switching views in the middle of a map drag gives no order and changes no selection or waypoint');

  // Help, reached from Pause, lists the touch controls.
  await p.tap('.topbtns [data-act="pause"]', { reveal: false });
  await page.waitForSelector('.overlay--pause');
  await p.tap('.overlay--pause [data-act="help"]');
  await page.waitForSelector('#help-title');
  const help = await p.text('.sheet .keys');
  check.ok(/Stick/.test(help ?? '') && /Follow Route/.test(help ?? '') && /pinch/i.test(help ?? ''), 'Controls help lists the touch controls');
  await noKeyboardWords(p, check, 'Controls help');
  // Reading panels scroll under a finger like any page.
  const sheet = await p.box('.overlay .sheet');
  const top0 = await page.evaluate(() => document.querySelector('.hud-overlay .overlay').scrollTop + (document.querySelector('.hud-overlay .sheet').scrollTop ?? 0));
  await p.touch.drag({ x: sheet.x + sheet.w / 2, y: info.h * 0.7 }, { x: sheet.x + sheet.w / 2, y: info.h * 0.3 }, { steps: 8, pause: 22, settle: 120 });
  await sleep(350);
  const top1 = await page.evaluate(() => document.querySelector('.hud-overlay .overlay').scrollTop + (document.querySelector('.hud-overlay .sheet').scrollTop ?? 0));
  const fits = await page.evaluate(() => document.querySelector('.hud-overlay .overlay').scrollHeight <= document.querySelector('.hud-overlay .overlay').clientHeight + 2);
  check.ok(top1 > top0 + 20 || fits, 'The controls list scrolls under a finger', fits ? 'fits without scrolling' : `scrolled ${Math.round(top1 - top0)} px`);
  await p.shot('help');
  await p.tap('.overlay [data-act="close-overlay"]');
  await sleep(200);
  if (await p.visible('.overlay--pause')) await p.tap('.overlay--pause [data-act="pause"]', { reveal: false });
  await page.waitForFunction(() => !document.querySelector('.overlay'), null, { timeout: 5000 });
}

async function opening(p, check, plan) {
  const page = p.page;
  // Walk to the snowmobile with the stick; the action button names the action.
  let s = await p.state();
  await p.walkTo(s.snowmobile.pos, 42);
  const label = await p.act('Mount');
  s = await p.until((x) => x.player.mode === 'snowmobile', { timeout: 5, label: 'mounted' });
  check.ok(label.title === 'Mount', 'The action button says Mount beside the snowmobile, and mounts it');

  // Select a landmark on the map, set the waypoint, follow the route.
  await p.waypoint('tower-three');
  check.ok(await p.visible('.panel__pin [data-act="ride"]'), 'The landmark sheet offers Follow Route next to Set Waypoint');
  const target = await p.project(PLACES['tower-three']);
  check.ok(await p.onCanvas(target), 'The selected landmark stays in view beside its sheet');
  await auditTargets(p, check, 'Landmark sheet');
  await p.shot('landmark-sheet');
  await p.go();
  await sleep(200);
  check.ok((await p.info()).controls.riding && (await p.visible('[data-act="stop-route"]')), 'Follow Route starts the ride, and the button becomes Stop');
  await p.tap('[data-act="stop-route"]', { reveal: false });
  await sleep(200);
  const stopA = await p.state();
  await p.simWait(0.6);
  const stopB = await p.state();
  check.ok(!(await p.info()).controls.riding && dist(stopA.player.pos, stopB.player.pos) < 0.5, 'Stop ends the ride');
  await p.closePanel();
  // Follow Route is also beside the objective, in both views.
  await p.setView('field');
  check.ok(await p.visible('.tracker [data-act="ride"]'), 'Follow Route is beside the objective in the field view');
  await p.tap('.tracker [data-act="ride"]', { reveal: false });
  s = await p.until((x) => dist(x.player.pos, PLACES['tower-three']) <= 70, { timeout: 150, label: 'ride to Tower Three' });
  check.ok(true, 'Rode Cache Road to Tower Three on Follow Route');
  await p.shot('tower-three');

  // Report terrain set: the objective opens with a tap.
  await p.tap('[data-act="tracker-toggle"]', { reveal: false });
  await sleep(150);
  await auditTargets(p, check, 'Objectives open');
  await p.tap('[data-act="report"]');
  await page.waitForSelector('.overlay--dialog');
  await p.tap('[data-act="dialog-ok"]');
  s = await p.until((x) => x.phase === 'incident', { timeout: 60, label: 'dispatch' });
  check.ok(!!(await p.text('#incident-clock')), 'The incident clock is on screen in the field view', (await p.text('#incident-clock')) ?? '');
  await p.setView('ops');
  check.ok(!!(await p.text('#incident-clock')), 'The incident clock is on screen on the map');
  await p.shot('incident-map');
}

async function respond(p, check) {
  check.ok(await p.ride('hourglass-toe', { tolerance: 70, timeout: 200 }), 'Rode to Hourglass Toe: tap the landmark, Set Waypoint, Follow Route');
  // The ride ended on the map, where there is no stick. Stepping off there has to lead to walking.
  const label = await p.act('Dismount');
  await p.until((s) => s.player.mode === 'foot', { timeout: 5, label: 'on foot' });
  check.ok(label.title === 'Dismount', 'The action button says Dismount on the snowmobile');
  await p.page.waitForFunction(() => window.__powderhounds.view === 'field' && window.__powderhounds.camera.blend < 0.01, null, { timeout: 15000 }).catch(() => {});
  check.ok((await p.info()).view === 'field' && (await p.visible('.stick')), 'Dismounting on the map brings up the field view and the thumbstick');
  check.ok(await p.follow(TOE_ENTRY, 20), 'Walked onto the debris with the stick');

  // Back on the map, on foot with nothing in reach: the action button says where the stick is, and goes there.
  await p.setView('ops');
  const walk = await p.action();
  check.ok(!(await p.visible('.stick')) && walk?.title === 'Field View' && /walk/i.test(walk.note), 'On the map on foot, the action button offers the field view to walk', `${walk?.title} / ${walk?.note}`);
  await auditTargets(p, check, 'Map on foot');
  await p.shot('map-on-foot');
  await p.tap('.action', { reveal: false });
  await p.page.waitForFunction(() => window.__powderhounds.view === 'field' && window.__powderhounds.camera.blend < 0.01, null, { timeout: 15000 }).catch(() => {});
  check.ok((await p.info()).view === 'field' && (await p.visible('.stick')), 'That button brings up the field view and the thumbstick');
  await p.shot('debris');
}

/** The drone pad beside the Patrol Hut. */
const DRONE_PAD = { x: 866, y: 4404 };

/** The Drone tool by touch: it flies out, sweeps and comes home while the thumbs keep the patroller. */
async function droneByTouch(p, check) {
  const page = p.page;
  const closeTray = async () => {
    if (await p.visible('.tray')) await p.tap('.tray [data-act="tray-toggle"]', { reveal: false });
  };
  await p.setView('field');
  const before = await p.state();
  const how = await p.tool('drone');
  let s = await p.until((x) => !!x.drone.flight, { timeout: 5, every: 40, label: 'drone launch' });
  check.ok(dist(s.drone.flight.base, DRONE_PAD) < 1 && s.search.spottedClues.length === before.search.spottedClues.length, 'Drone launches from the pad at the Patrol Hut, and the tap itself reveals nothing', `from the ${how}`);
  await closeTray();

  // The left thumb still steers while it is in the air.
  const from = { ...s.player.pos };
  const c = await p.stickCentre();
  check.ok(!!c, 'The thumbstick stays on screen during the flight');
  const id = await p.touch.down(c.x, c.y);
  await p.touch.move(id, c.x + c.r * 0.8, c.y);
  await p.simWait(1.5);
  const mid = await p.state();
  await p.touch.up(id);
  await sleep(80);
  check.ok(dist(mid.player.pos, from) > 8 && !!mid.drone.flight && mid.drone.flight.stage !== 'landed', 'The stick steers the patroller while the drone is airborne', `${Math.round(dist(mid.player.pos, from))} m, drone ${mid.drone.flight?.stage}`);
  check.ok(!(await p.visible('.overlay--dialog')) && !(await p.visible('.overlay--pause')), 'No dialog opens for the flight');

  s = await p.until((x) => x.drone.flight?.stage === 'scanning' || !x.drone.flight, { timeout: 30, every: 50, label: 'drone over the sector' });
  const line = await p.box('.tracker__drone');
  const crew = await p.box('.member[data-key="drone"]');
  const info = await p.info();
  check.ok(!!line && /Drone: (Scanning .*% covered|Returning)/.test(line.text), 'The objective line says what the drone is doing', line?.text ?? 'no drone line');
  check.ok(!!crew && crew.x >= 0 && crew.x + crew.w <= info.w, 'The drone joins the crew strip with its progress bar, inside the screen', crew ? `${Math.round(crew.x)}..${Math.round(crew.x + crew.w)} of ${info.w} px` : '');
  await p.shot('drone-scanning');

  // A second launch is refused, and the flight on the map is the same flight.
  const first = (await p.state()).drone;
  await p.tool('drone');
  await sleep(200);
  const toast = (await p.toastText()).join(' | ');
  await closeTray();
  await p.setView('ops');
  await sleep(250);
  await p.shot('drone-on-map');
  const onMap = (await p.state()).drone;
  await p.setView('field');
  check.ok(/already in the air/i.test(toast) && onMap.batteries === first.batteries, 'A second launch while it is airborne is refused, with the reason', toast);
  check.ok(!!onMap.flight && onMap.flight.elapsed >= (first.flight?.elapsed ?? 0), 'Switching to the map and back shows the same flight: it does not restart', `${(first.flight?.elapsed ?? 0).toFixed(1)} s > ${(onMap.flight?.elapsed ?? 0).toFixed(1)} s`);

  s = await p.until((x) => !x.drone.flight, { timeout: 90, label: 'drone back on the pad' });
  check.ok(dist(s.drone.pos, DRONE_PAD) < 1 && s.drone.altitude === 0, 'The drone lands on the pad it left from', `${Math.round(s.drone.pos.x)},${Math.round(s.drone.pos.y)}`);
  check.ok(s.search.spottedClues.length > 0 && !s.search.strike && s.people.every((x) => x.status === 'unlocated'), 'Its sweep marked surface objects and located nobody', `${s.search.spottedClues.length} objects`);
}

async function search(p, check, plan) {
  const page = p.page;
  let s = await p.state();
  const area = s.incident.searchArea;
  const quick = await page.evaluate(() => Array.from(document.querySelectorAll('.deck__quick .qt')).map((q) => q.dataset.id));
  check.ok(['moxie-search', 'moxie-recall', 'probe'].every((id) => quick.includes(id)), 'Search, Recall and the Echo Probe have their own buttons during the search', quick.join(', '));
  await auditTargets(p, check, 'Search controls');
  await noKeyboardWords(p, check, 'Search');

  // Targeting mode: a visible Cancel, and backing out sends nobody.
  await p.tool('moxie-search');
  await page.waitForSelector('.targetbar');
  const bar = await p.text('.targetbar');
  const cancel = await p.box('.targetbar [data-act="cancel-target"]');
  check.ok(/Tap the snow/.test(bar ?? '') && !!cancel && cancel.w >= 48 && cancel.h >= 48, 'Search opens a targeting mode with a visible Cancel button', bar ?? '');
  await p.shot('targeting');
  const beforeCancel = await p.state();
  await p.tap('.targetbar [data-act="cancel-target"]', { reveal: false });
  await sleep(200);
  let now = await p.info();
  s = await p.state();
  check.ok(now.controls.targeting === null && s.moxie.sends === beforeCancel.moxie.sends && dist(s.player.pos, beforeCancel.player.pos) < 0.5, 'Cancel leaves targeting without sending Moxie or moving the patroller');

  const offsets = [
    { x: 0, y: 0 },
    { x: 0, y: 190 },
    { x: 0, y: -190 },
    { x: 120, y: 90 },
    { x: -120, y: -90 },
  ];
  let alerted = false;
  let first = true;
  const seen = new Set();
  let watched = 0;
  let covered = 0;
  for (const o of offsets) {
    const target = { x: area.center.x + o.x, y: area.center.y + o.y };
    s = await p.until((x) => x.moxie.state === 'heel' && x.moxie.stamina >= 30, { timeout: 90, label: 'Moxie ready' });
    if (dist(s.player.pos, target) > 300) await p.walkTo(target, 260, 90);
    let screen = await p.settle(target);
    if (!(await p.onCanvas(screen))) {
      await p.walkTo(target, 150, 60);
      screen = await p.settle(target);
    }
    await p.tool('moxie-search');
    await page.waitForSelector('.targetbar', { timeout: 4000 });
    const before = await p.state();
    await p.tapWorld(target);
    await sleep(200);
    s = await p.state();
    if (first) {
      first = false;
      check.ok(s.moxie.sends === before.moxie.sends + 1, 'A tap on the snow in targeting mode sends Moxie there');
      check.ok(s.player.moveTarget === null && dist(s.player.pos, before.player.pos) < 0.5, 'That tap does not also move the patroller');
      check.ok((await p.info()).controls.targeting === null && !(await p.visible('.targetbar')), 'Targeting ends once the target is placed');
    }
    if (s.moxie.state === 'heel') continue;
    // Watch her work: her position must stay on clear screen, not under a panel or a thumb control.
    s = await p.until(
      async (x) => {
        seen.add(x.moxie.state);
        if (x.moxie.state === 'ranging' || x.moxie.state === 'clue' || x.moxie.state === 'interest' || x.moxie.state === 'alert') {
          watched++;
          const at = await p.project(x.moxie.pos);
          if (!(await p.onCanvas(at))) covered++;
        }
        return x.moxie.state === 'alert' || x.moxie.state === 'heel' || x.moxie.state === 'recovering';
      },
      { timeout: 90, every: 80, label: 'Moxie finishes her pattern' },
    );
    if (seen.has('ranging') && !p.sawMoxie) {
      p.sawMoxie = true;
    }
    if (s.moxie.state === 'alert') {
      alerted = true;
      break;
    }
  }
  check.ok(seen.has('ranging'), 'Moxie ranges ahead when sent', [...seen].join(', '));
  check.ok(alerted, 'Moxie alerts on an area');
  check.ok(watched > 5 && covered / watched < 0.06, 'Moxie stays in view while she works: not under the HUD, the stick or the action button', `${watched - covered} of ${watched} sightings on clear screen`);
  const marker = s.search.markers.find((m) => m.kind === 'alert');
  const markerAt = await p.settle(marker.center);
  now = await p.info();
  const c = now.controls.clear;
  check.ok((await p.onCanvas(markerAt)) && markerAt.x > c.l && markerAt.x < c.r && markerAt.y > c.t && markerAt.y < c.b, 'Her alert area is in the clear part of the screen', `at ${Math.round(markerAt.x)},${Math.round(markerAt.y)}, clear ${Math.round(c.l)},${Math.round(c.t)} to ${Math.round(c.r)},${Math.round(c.b)}`);
  const cue = await p.text('.tracker__moxie');
  check.ok(/alert|here|dig|bark/i.test(cue ?? ''), 'The objective row says what Moxie is doing, in words', cue ?? '');
  await p.shot('moxie-alert');
  await p.walkTo(marker.center, 12, 60);

  // Move with one thumb and use the probe with the other.
  const centre = await p.stickCentre();
  await p.until((x) => x.search.pingCooldown <= 0, { timeout: 10, every: 60, label: 'probe ready' });
  const thumb = await p.touch.down(centre.x, centre.y);
  await p.touch.move(thumb, centre.x + centre.r * 0.7, centre.y);
  await p.simWait(0.3);
  const a = await p.state();
  await p.tap('.deck__quick .qt[data-id="probe"]', { reveal: false });
  const held = (await p.info()).controls.stick.x;
  await p.simWait(0.3);
  const b = await p.state();
  await p.touch.up(thumb);
  check.ok(b.search.pings === a.search.pings + 1 && held > 0.5 && dist(a.player.pos, b.player.pos) > 6, 'One thumb moves while the other uses the Echo Probe', `${b.search.pings} pings, ${Math.round(dist(a.player.pos, b.player.pos))} m walked during the press`);
  await p.walkTo(marker.center, 12, 30);

  const struck = await p.homeIn();
  s = await p.state();
  // The walking ping can be the one that strikes, with the patroller already past the spot. Go back and stand on the flag.
  if (s.search.strike && dist(s.player.pos, s.search.strike) > 10) {
    await p.walkTo(s.search.strike, 8, 30);
    s = await p.state();
  }
  check.ok(struck, 'Echo Probe confirms the find', `${s.search.pings} pings`);
  await page.waitForSelector('.probe--strike', { timeout: 3000 }).catch(() => {});
  const readout = await p.text('.probe');
  check.ok(/Strike/.test(readout ?? ''), 'Probe readout shows bars and words', readout ?? '');
  const readoutBox = await p.box('.probe');
  const stick = await p.box('.stick');
  const action = await p.box('.action');
  const clearOf = (r, o) => r.x + r.w <= o.x || o.x + o.w <= r.x || r.y + r.h <= o.y || o.y + o.h <= r.y;
  check.ok(clearOf(readoutBox, stick) && clearOf(readoutBox, action), 'The probe readout is not under either thumb');
  await p.shot('strike');
  return s;
}

async function rescue(p, check, plan) {
  const page = p.page;
  const quick = await page.evaluate(() => Array.from(document.querySelectorAll('.deck__quick .qt')).map((q) => q.dataset.id));
  check.ok(quick.includes('snowcat') && quick.includes('helicopter'), 'After the strike the evacuation calls take the quick buttons', quick.join(', '));
  if (plan.evac === 'snowcat') {
    // The grounded helicopter explains itself on its tile in the tray.
    await p.tap('.qt--tools', { reveal: false });
    await page.waitForSelector('.tray');
    const heli = await p.text('.tray .tool[data-id="helicopter"] .tool__state');
    check.ok(/ground|ceiling|storm|fly/i.test(heli ?? ''), 'The grounded helicopter says why on its tile', heli ?? '');
    await p.shot('tray-grounded');
    await p.tap('.tray [data-act="tray-toggle"]', { reveal: false });
  }
  const via = await p.tool(plan.evac === 'snowcat' ? 'snowcat' : 'helicopter');
  await sleep(250);
  let s = await p.state();
  if (plan.evac === 'snowcat') check.ok(s.cat.state !== 'parked', `Snowcat called from the ${via} button`, s.cat.status);
  else check.ok(s.heli.state === 'inbound' || s.heli.state === 'landed', `Helicopter called from the ${via} button`, s.heli.status);

  // Excavate: the label, then a held press.
  const label = await p.action();
  check.ok(label?.title === 'Excavate' && /hold/i.test(label.note), 'The action button says Excavate and that it is held', `${label?.title} / ${label?.note}`);
  await auditTargets(p, check, 'Excavation');
  const box = await p.box('.action');
  const finger = await p.touch.down(box.x + box.w / 2, box.y + box.h / 2);
  await p.simWait(1.2);
  const partway = await p.state();
  check.ok(partway.search.digProgress > 0.1 || !!partway.patient, 'Holding Excavate digs', `${Math.round(partway.search.digProgress * 100)}%`);
  await p.shot('excavating');
  // A second thumb touching the stick does not let go of the dig.
  if (!partway.patient) {
    const centre = await p.stickCentre();
    const other = await p.touch.down(centre.x, centre.y);
    await sleep(80);
    await p.touch.up(other);
    await p.simWait(0.6);
    const later = await p.state();
    check.ok(later.search.digProgress > partway.search.digProgress || !!later.patient, 'A second touch elsewhere does not interrupt the held dig');
  }
  s = await p.until((x) => !!x.patient, { timeout: 90, every: 100, label: 'excavation' });
  await p.touch.up(finger);
  check.ok(!!s.patient, 'Holding Excavate digs the guest out', `condition ${s.patient.condition}`);
  await p.shot('patient-out');

  let named = false;
  s = await p.until(
    async (x) => {
      if (x.patient.stabilized) return true;
      if (!x.player.channel) {
        const a = await p.action();
        if (a?.title === 'Stabilise') {
          named = true;
          await p.tap('.action', { reveal: false }).catch(() => {});
        }
      }
      return false;
    },
    { timeout: 40, every: 150, label: 'stabilised' },
  );
  check.ok(named, 'The action button says Stabilise for each step');
  s = await p.until((x) => x.phase === 'evacuation', { timeout: 20, label: 'evacuation phase' });
  s = await p.until((x) => x.player.mode === 'towing', { timeout: 20, label: 'sled hitched' });
  await noKeyboardWords(p, check, 'Evacuation');
  await p.shot('packaged');
  return s;
}

async function towToBench(p, check) {
  check.ok(await p.follow([...TOE_ENTRY].reverse(), 20), 'Towed the sled back off the debris with the stick');
  const s = await p.state();
  if (dist(s.player.pos, s.snowmobile.pos) < 140) {
    await p.walkTo(s.snowmobile.pos, 50, 20);
    const a = await p.action();
    check.ok(a?.locked && /patient/i.test(a.note), 'Beside the snowmobile the action button is locked and says why', `${a?.title}: ${a?.note}`);
    await p.shot('snowmobile-refuses');
  }
  check.ok(await p.follow(TOE_TRAIL.slice(1), 26), 'Towed the sled up Toe Trail to Bowl Bench');
}

async function evacHelicopter(p, check) {
  await p.walkTo(PLACES['bench-lz'], 34, 60);
  await p.until((x) => x.heli.state === 'landed', { timeout: 120, label: 'helicopter on the pad' });
  const label = await p.action();
  check.ok(label?.title === 'Hand Off', 'The action button says Hand Off at the landed helicopter', `${label?.title} / ${label?.note}`);
  await p.shot('helicopter-landed');
  await p.act('Hand Off');
  await p.until((x) => x.patient.carrier === 'helicopter' || x.phase === 'debrief', { timeout: 10, label: 'handoff' });
  check.ok(true, 'Patient handed off at Bench Landing Zone');
  return p.until((x) => x.phase === 'debrief', { timeout: 60, label: 'debrief' });
}

async function evacSnowcat(p, check) {
  let s = await p.until((x) => x.cat.state === 'waiting', { timeout: 300, label: 'snowcat at Bowl Bench' });
  await p.walkTo(s.cat.pos, 58, 40);
  const label = await p.action();
  check.ok(label?.title === 'Load Patient', 'The action button says Load Patient at the snowcat', `${label?.title} / ${label?.note}`);
  await p.shot('snowcat-waiting');
  await p.act('Load Patient');
  s = await p.until((x) => x.patient?.carrier === 'snowcat', { timeout: 10, label: 'patient secured' });
  check.ok(s.player.mode === 'foot' && s.cat.state === 'waiting', 'Patient secured in the snowcat at Bowl Bench, the Lead still beside it');
  // Driving is a step of its own: the same button, now offering the sticks.
  const drive = await p.action();
  check.ok(/^Drive/.test(drive?.title ?? ''), 'The action button offers the sticks of the loaded snowcat', `${drive?.title} / ${drive?.note}`);
  await p.act();
  s = await p.until((x) => x.player.mode === 'snowcat', { timeout: 10, label: 'at the sticks' });
  check.ok(s.cat.state === 'driven' && !!s.cat.motion, 'The Lead took the sticks of the evacuation snowcat');
  check.ok(await p.ride('aid-station', { goal: PLACES['aid-bay'], tolerance: 18, timeout: 240, view: 'field' }), 'Drove the snowcat into the unloading bay at the Base Aid Station: tap the landmark, Set Waypoint, Follow Route');
  await p.until((x) => Math.abs(x.cat.motion?.speed ?? 0) < 1, { timeout: 20, label: 'snowcat stopped in the bay' });
  const unload = await p.action();
  check.ok(unload?.title === 'Unload', 'The action button says Unload at the Aid Station', `${unload?.title} / ${unload?.note}`);
  await p.shot('snowcat-at-base');
  await p.act('Unload');
  return p.until((x) => x.phase === 'debrief', { timeout: 40, label: 'debrief' });
}

async function debrief(p, check, s) {
  const page = p.page;
  await page.waitForSelector('.overlay--debrief');
  const d = s.debrief;
  check.ok(!!d && d.scores.length === 5 && d.timeline.length >= 6, 'The debrief opens with scores and a timeline', d ? `${Math.round(d.total)} points, ${d.rank}` : '');
  const again = await p.box('.debrief__again .btn--primary');
  check.ok(!!again && /Play Again/.test(again.text) && again.h >= 48, 'Play Again is a full-size button', again ? `${Math.round(again.w)} x ${Math.round(again.h)} px` : '');
  await p.shot('debrief');
  const info = await p.info();
  const top0 = await page.evaluate(() => document.querySelector('.overlay--debrief').scrollTop + document.querySelector('.debrief').scrollTop);
  await p.touch.drag({ x: info.w / 2, y: info.h * 0.75 }, { x: info.w / 2, y: info.h * 0.25 }, { steps: 8, pause: 22, settle: 120 });
  await sleep(400);
  const top1 = await page.evaluate(() => document.querySelector('.overlay--debrief').scrollTop + document.querySelector('.debrief').scrollTop);
  check.ok(top1 > top0 + 40, 'The debrief scrolls under a finger', `scrolled ${Math.round(top1 - top0)} px`);
  await noKeyboardWords(p, check, 'Debrief');
  await p.shot('debrief-scrolled');
}

async function playShift(browser, origin, plan) {
  const check = new Check(plan.tag);
  console.log(`\n== ${plan.title} ==`);
  const session = await open(browser, origin, { seed: plan.seed, width: plan.width, height: plan.height, tag: plan.tag, check });
  const { page, player: p } = session;
  const info = await p.info();
  check.ok(info.seed === plan.seed, `Loaded seed ${plan.seed}`, session.url);
  const result = { tag: plan.tag, check };
  try {
    await board(p, check, plan);
    await mapGestures(p, check, plan);
    await briefing(p, check, plan);
    await fieldControls(p, check, plan);
    await opening(p, check, plan);
    await respond(p, check);
    if (plan.drone) await droneByTouch(p, check);
    await search(p, check, plan);
    await rescue(p, check, plan);
    await towToBench(p, check);
    const final = plan.evac === 'snowcat' ? await evacSnowcat(p, check) : await evacHelicopter(p, check);
    check.ok(final.facts.deliveredAt !== null && final.facts.evacMode === plan.evac, `Patient delivered by ${plan.evac}: the shift ran from briefing to debrief on touch alone`, `incident clock ${Math.round(final.clock.incident)} s`);
    await debrief(p, check, final);
    result.debrief = final.debrief;
  } catch (error) {
    check.ok(false, 'Shift played to the debrief by touch', error.message);
    await p.shot('failure').catch(() => {});
  }
  const inputs = await page.evaluate(() => window.__inputs);
  check.ok(inputs.keys === 0 && inputs.mouse === 0 && inputs.touch > 50, 'The page received touches only: no key and no mouse event', `${inputs.touch} touches, ${inputs.keys} keys, ${inputs.mouse} mouse events`);
  check.ok(session.errors.length === 0, 'No page errors or console errors', session.errors.slice(0, 3).join(' | '));
  check.ok(session.failedRequests.length === 0, 'Every asset request succeeded', session.failedRequests.slice(0, 3).join(' | '));
  await session.context.close();
  return result;
}

/** Other screens: a small phone both ways, a toolbar that changes height, safe areas, a tablet. */
async function sizes(browser, origin) {
  const check = new Check('sizes');
  console.log('\n== Other phone sizes, safe areas, a changing toolbar, and a tablet ==');
  const cases = [
    { name: 'Small phone upright (360 x 640)', width: 360, height: 640, layout: 'portrait' },
    { name: 'Short upright viewport, toolbars showing (375 x 553)', width: 375, height: 553, layout: 'portrait' },
    { name: 'Small phone on its side (667 x 375)', width: 667, height: 375, layout: 'landscape' },
    { name: 'Phone on its side, toolbars showing (844 x 340)', width: 844, height: 340, layout: 'landscape' },
    // A tablet is held like a phone, and gets the phone's layouts: the picture in the middle, the controls at the thumbs.
    { name: 'Tablet on its side (1024 x 768)', width: 1024, height: 768, layout: 'landscape' },
    { name: 'Tablet upright (768 x 1024)', width: 768, height: 1024, layout: 'portrait' },
  ];
  for (const c of cases) {
    const tag = `${c.width}x${c.height}`;
    const session = await open(browser, origin, { seed: ALTERNATE_SEED, width: c.width, height: c.height, tag, check });
    const { page, player: p } = session;
    try {
      const info = await p.info();
      check.ok(info.controls.layout === c.layout && info.controls.touch, `${c.name}: ${c.layout} layout with touch controls`);
      await p.tap('[data-act="close-overlay"]');
      await page.waitForFunction(() => !document.querySelector('.overlay--board'), null, { timeout: 5000 });
      await sleep(500);
      await auditTargets(p, check, `${c.name}, briefing`);
      await p.shot('briefing');
      // Fold the briefing if it folds here, then pick a zone with a tap.
      if (c.layout !== 'wide') {
        await p.tap('.panel--briefing [data-act="panel-toggle"]', { reveal: false });
        await sleep(200);
      }
      await p.showOnMap(PLACES['north-bowl']);
      await p.tapWorld(PLACES['north-bowl']);
      await page.waitForSelector('.panel--zone');
      await sleep(600);
      check.ok(await p.onCanvas(await p.project(PLACES['north-bowl'])), `${c.name}: the selected zone is not under its panel`);
      check.ok(await p.visible('.panel__pin [data-act="zone"][data-action="waypoint"]'), `${c.name}: Set Waypoint is on screen`);
      await auditTargets(p, check, `${c.name}, zone selected`);
      await p.shot('zone');
      await p.tap('.panel__pin [data-act="zone"][data-action="waypoint"]', { reveal: false });
      await p.closePanel();
      if (c.layout !== 'wide') {
        await p.tap('.panel--briefing [data-act="panel-toggle"]', { reveal: false });
        await sleep(200);
      }
      await p.tap('[data-act="stage"][data-staged="1"]');
      await p.tap('[data-act="head-out"]');
      await p.until((x) => x.phase === 'opening', { label: 'opening phase' });
      await p.setView('field');
      await sleep(300);
      await p.tap('[data-act="hint-ok"]', { reveal: false });
      await sleep(200);
      await auditTargets(p, check, `${c.name}, field`);
      const s = await p.state();
      const me = await p.project(s.player.pos);
      const now = await p.info();
      const cl = now.controls.clear;
      check.ok((await p.onCanvas(me)) && me.x > cl.l && me.x < cl.r && me.y > cl.t && me.y < cl.b, `${c.name}: the patroller is in the clear, between the HUD and the thumbs`, `clear area ${Math.round(cl.r - cl.l)} x ${Math.round(cl.b - cl.t)} px`);
      check.ok((await p.visible('.stick')) && (await p.visible('.action')) && (await p.visible('.topbtns [data-act="view"]')) && (await p.visible('.tracker__head')), `${c.name}: stick, action button, Map and the objective are all on screen`);
      const centre = await p.stickCentre();
      const thumb = await p.touch.down(centre.x, centre.y);
      await p.touch.move(thumb, centre.x + centre.r * 0.8, centre.y);
      await p.simWait(0.8);
      await p.touch.up(thumb);
      const after = await p.state();
      check.ok(dist(after.player.pos, s.player.pos) > 15, `${c.name}: the stick moves the patroller`);
      await p.tap('.qt--tools', { reveal: false });
      await page.waitForSelector('.tray');
      await sleep(150);
      await auditTargets(p, check, `${c.name}, tools tray`);
      await p.shot('field-tray');
      await p.tap('.tray [data-act="tray-toggle"]', { reveal: false });
      await sleep(150);
      await p.shot('field');

      if (c.width === 360) {
        // The browser's toolbars slide in and out: the viewport gets shorter, then taller again.
        for (const h of [560, 640]) {
          await page.setViewportSize({ width: 360, height: h });
          await sleep(500);
          const t = await p.targets();
          const off = t.filter((x) => !x.scroll && (x.y < -0.5 || x.y + x.h > h + 0.5));
          const stick = await p.box('.stick');
          check.ok(off.length === 0 && stick.y + stick.h <= h + 0.5, `Toolbar change: at ${h} px tall every control is still on screen`, off.map((x) => x.name).join(', '));
          const st = await p.state();
          check.ok(await p.onCanvas(await p.project(st.player.pos)), `Toolbar change: at ${h} px tall the patroller is still uncovered`);
          const drawn = await p.canvasSize();
          check.ok(Math.abs(drawn.w - 360) <= 1 && Math.abs(drawn.h - h) <= 1, `Toolbar change: at ${h} px tall the mountain is redrawn to fill the screen`, `${drawn.w} x ${drawn.h}`);
        }
        // Rotate with a thumb on the stick: nothing stays held.
        const c2 = await p.stickCentre();
        const held = await p.touch.down(c2.x, c2.y);
        await p.touch.move(held, c2.x + c2.r * 0.8, c2.y);
        await p.simWait(0.3);
        await page.setViewportSize({ width: 640, height: 360 });
        await sleep(500);
        const rotated = await p.info();
        const ra = await p.state();
        await p.simWait(0.5);
        const rb = await p.state();
        check.ok(rotated.controls.layout === 'landscape' && rotated.controls.stick.x === 0 && dist(ra.player.pos, rb.player.pos) < 0.5, 'Rotating the phone mid-move releases the stick and switches to the landscape layout');
        await p.touch.up(held);
        const turned = await p.canvasSize();
        check.ok(Math.abs(turned.w - 640) <= 1 && Math.abs(turned.h - 360) <= 1, 'After rotating, the mountain is redrawn to fill the screen', `${turned.w} x ${turned.h}`);
        await auditTargets(p, check, 'After rotating to 640 x 360');
        await p.shot('rotated');
      }

      if (c.width === 844 || c.width === 375) {
        // Notch and home indicator.
        const insets = c.width === 844 ? { top: 0, left: 47, right: 47, bottom: 21 } : { top: 47, left: 0, right: 0, bottom: 34 };
        let supported = true;
        try {
          await session.cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
        } catch {
          supported = false;
        }
        await sleep(400);
        const applied = supported ? await page.evaluate(() => getComputedStyle(document.getElementById('hud')).getPropertyValue('inset')) : '';
        if (supported && /[1-9]/.test(applied)) {
          const t = await p.targets();
          const w = c.width;
          const h = c.height;
          const out = t.filter((x) => !x.scroll && (x.x < insets.left - 0.5 || x.x + x.w > w - insets.right + 0.5 || x.y < insets.top - 0.5 || x.y + x.h > h - insets.bottom + 0.5));
          check.ok(out.length === 0, `${c.name}: with safe-area insets every control stays inside the safe area`, out.length ? out.map((x) => x.name).join(', ') : `insets ${JSON.stringify(insets)}`);
          await p.shot('safe-area');
        } else {
          check.note(`${c.name}: this Chrome cannot emulate safe-area insets; the CSS uses env(safe-area-inset-*) and is not exercised here`);
        }
      }
    } catch (error) {
      check.ok(false, `${c.name}: checks completed`, error.message);
      await p.shot('failure').catch(() => {});
    }
    const inputs = await page.evaluate(() => window.__inputs);
    check.ok(inputs.keys === 0 && inputs.mouse === 0, `${c.name}: touches only`, `${inputs.touch} touches`);
    check.ok(session.errors.length === 0, `${c.name}: no page errors`, session.errors.slice(0, 3).join(' | '));
    await session.context.close();
  }
  return { tag: 'sizes', check };
}

/** A laptop with a touchscreen: the controls follow whichever input was used last, and neither set blocks the other. */
async function hybrid(browser, origin) {
  const check = new Check('hybrid');
  console.log('\n== Hybrid device: mouse and keyboard, then touch, then keyboard again (1366 x 800) ==');
  const session = await open(browser, origin, { seed: ALTERNATE_SEED, width: 1366, height: 800, tag: 'hybrid', check, touch: false });
  const { page, player: p } = session;
  try {
    // Chrome's touch emulation reports a coarse primary pointer, which a touchscreen laptop does not. What can be
    // checked here is the hand-over: whichever input was used last decides which controls show.
    await page.click('[data-act="close-overlay"]');
    let info = await p.info();
    check.ok(info.controls.touch === false && info.controls.layout === 'wide', 'A mouse click puts the desktop controls up');
    await page.click('[data-act="stage"][data-staged="0"]');
    await page.click('[data-act="head-out"]');
    await p.until((x) => x.phase === 'opening', { label: 'opening phase' });
    await page.waitForFunction(() => window.__powderhounds.view === 'field' && window.__powderhounds.camera.blend < 0.01);
    check.ok((await p.visible('.abilities')) && !(await p.visible('.stick')) && !(await p.visible('.deck')), 'Desktop: the ability bar is shown, the thumb controls are not');
    check.ok(/WASD/.test((await p.text('.hint')) ?? ''), 'Desktop: the first-run hint names the keys');
    await page.click('[data-act="hint-ok"]');

    // A finger on the screen brings up the thumb controls.
    const start = await p.state();
    info = await p.info();
    await p.touch.tap(info.w / 2 + 120, info.h / 2 + 40);
    await sleep(300);
    info = await p.info();
    check.ok(info.controls.touch === true && (await p.visible('.stick')) && (await p.visible('.action')) && !(await p.visible('.abilities')), 'A touch brings up the stick and the action button in place of the ability bar');
    const walked = await p.until((x) => dist(x.player.pos, start.player.pos) > 10, { timeout: 10, label: 'tap to move' });
    check.ok(!!walked, 'A tap on the snow still moves the patroller');
    await p.shot('touch');
    const centre = await p.stickCentre();
    const a = await p.state();
    const thumb = await p.touch.down(centre.x, centre.y);
    await p.touch.move(thumb, centre.x, centre.y - centre.r * 0.8);
    await p.simWait(0.8);
    await p.touch.up(thumb);
    const b = await p.state();
    check.ok(b.player.pos.y < a.player.pos.y - 10, 'The stick works on a wide screen');

    // Back to the keyboard: the desktop controls return and the keys still work.
    const c = await p.state();
    await page.keyboard.down('d');
    await p.simWait(0.8);
    await page.keyboard.up('d');
    const d = await p.state();
    info = await p.info();
    check.ok(info.controls.touch === false && (await p.visible('.abilities')) && !(await p.visible('.stick')), 'A movement key brings the desktop controls back');
    check.ok(d.player.pos.x > c.player.pos.x + 10, 'WASD still moves the patroller');
    await page.keyboard.press('m');
    await page.waitForFunction(() => window.__powderhounds.view === 'ops' && window.__powderhounds.camera.blend > 0.99);
    const spot = await p.project(PLACES['kestrel-chutes']);
    await page.mouse.click(spot.x, spot.y, { button: 'right' });
    await sleep(150);
    check.ok((await p.state()).waypoint?.label === 'Kestrel Chutes', 'Right-click still sets a waypoint');
    const z0 = (await p.info()).camera.zoom;
    await page.mouse.move(600, 400);
    await page.mouse.wheel(0, -400);
    await sleep(200);
    check.ok((await p.info()).camera.zoom > z0 * 1.2, 'The mouse wheel still zooms the map');
    await page.keyboard.press('Escape');
    await p.shot('desktop');
  } catch (error) {
    check.ok(false, 'Hybrid checks completed', error.message);
    await p.shot('failure').catch(() => {});
  }
  check.ok(session.errors.length === 0, 'No page errors or console errors', session.errors.slice(0, 3).join(' | '));
  await session.context.close();
  return { tag: 'hybrid', check };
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
  console.log(`PowderHounds touch check against ${origin}/powderhounds/ at ${SPEED}x (Chrome touch emulation, not a phone)`);
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

  const want = (tag) => !ONLY || ONLY.split(',').includes(tag);
  const results = [];
  if (want('portrait')) {
    results.push(await playShift(browser, origin, { tag: 'portrait', title: 'CLEARING-0907 on an upright phone (390 x 844), touch only: staged snowcat, drone, Moxie, airlift', seed: ALTERNATE_SEED, width: 390, height: 844, layout: 'portrait', stage: true, evac: 'helicopter', drone: true }));
  }
  if (want('landscape')) {
    results.push(await playShift(browser, origin, { tag: 'landscape', title: 'Default storm seed on a phone on its side (844 x 390), touch only: staged snowcat, ground evacuation', seed: DEFAULT_SEED, width: 844, height: 390, layout: 'landscape', stage: true, evac: 'snowcat' }));
  }
  if (want('sizes')) results.push(await sizes(browser, origin));
  if (want('hybrid')) results.push(await hybrid(browser, origin));

  await browser.close();
  server?.close();

  const all = results.map((r) => r.check);
  const failed = all.flatMap((c) => c.failed.map((f) => `${c.name}: ${f.label}${f.detail ? ` (${f.detail})` : ''}`));
  const total = all.reduce((n, c) => n + c.results.length, 0);
  await writeFile(join(outDir, 'touch-summary.json'), JSON.stringify({ speed: SPEED, origin, scenarios: results.map((r) => ({ tag: r.tag, passed: r.check.results.filter((x) => x.pass).length, failed: r.check.failed.length, total: r.check.results.length, score: r.debrief ? Math.round(r.debrief.total) : null })), failed }, null, 2));
  console.log(`\n${total - failed.length} of ${total} touch checks passed.`);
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
