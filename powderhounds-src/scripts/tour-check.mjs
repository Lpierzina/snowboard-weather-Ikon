// Guided tour check: plays "Kestrel to the Cache" in the built game in system
// Chrome, on a desktop viewport with mouse and keyboard and on a phone-sized
// viewport with touch only, and asserts on what a player can see.
//
//   node scripts/tour-check.mjs                     serve the repo root, run every scenario
//   node scripts/tour-check.mjs --only clean,five   some of them (see SCENARIOS below)
//   node scripts/tour-check.mjs --url http://localhost:5199/powderhounds/   use a running server
//   node scripts/tour-check.mjs --speed 1           real-time pacing (default 3)
//   node scripts/tour-check.mjs --captures <dir>    also copy the named captures there
//
// Every scenario is deterministic: a seed, and a Lead who makes the same
// choices each time. Nothing is forced inside the game. A guest misses the turn
// because the Lead did not stop the group there; the slope releases because it
// was opened against what the recheck said.
//
// The phone scenarios never send a key or a mouse event. This is Chrome's touch
// emulation on a desktop machine. It is not a phone.

import { chromium } from 'playwright-core';
import { withMap } from './map-mode.mjs';
import { createServer } from 'node:http';
import { copyFile, readFile, readdir, rm, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
export const repoRoot = resolve(here, '..', '..');
export const outDir = resolve(here, '..', 'e2e-output');

const args = process.argv.slice(2);
export const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
export const SPEED = Number(arg('speed', '3'));
const ONLY = arg('only', null);
const CAPTURES = arg('captures', null);
export const CHROME = process.env.CHROME ?? '/usr/local/bin/google-chrome';

const TOUR_SEED = 'KESTREL-TOUR-0601';
const HOURGLASS_SEED = 'HOURGLASS-TOUR-0801';
const FIVE_SEED = 'KESTREL-TOUR-FIVE';
const TEN_SEED = 'KESTREL-TOUR-TEN';
const LOADED_SEED = 'KESTREL-TOUR-LOADED';
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
export const DISCLAIMER = /PowderHounds is a game\..*invented for play\..*not avalanche forecasting, training or safety guidance/;

// Where the guide's notes say the hazards are. A marker within reach of one tells the group about it.
const HAZARDS = {
  'east-pocket': { tool: 'cliff', pos: { x: 2732, y: 1110 } },
  'chute-rib': { tool: 'rock', pos: { x: 2426, y: 1080 } },
  'glade-wells': { tool: 'no-entry', pos: { x: 2612, y: 2690 } },
};
const SUMMIT_STATION = { x: 1790, y: 800 };
const BASE_LODGE = { x: 1450, y: 4500 };
const AID = { x: 1880, y: 4392 };

export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const inside = (q, polygon) => {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.map': 'application/json' };

export async function serveRepo() {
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

export class Check {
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

/** Fingers on the glass, sent through the DevTools protocol. */
class Fingers {
  constructor(cdp) {
    this.cdp = cdp;
    this.points = new Map();
    this.next = 1;
  }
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

/** One player: a mouse and a keyboard, or fingers. Everything it does goes through what is on screen. */
export class Player {
  constructor(page, cdp, check, tag, touch, prefix = 'tour') {
    this.prefix = prefix;
    this.page = page;
    this.fingers = new Fingers(cdp);
    this.check = check;
    this.tag = tag;
    this.touch = touch;
    this.shots = 0;
    this.captures = [];
  }

  state() {
    return this.page.evaluate(() => window.__powderhounds.state);
  }
  info() {
    return this.page.evaluate(() => ({ view: window.__powderhounds.view, camera: window.__powderhounds.camera, map: window.__powderhounds.map, seed: window.__powderhounds.seed, controls: window.__powderhounds.controls, tools: window.__powderhounds.tourTools, w: window.innerWidth, h: window.innerHeight }));
  }
  project(pos) {
    return this.page.evaluate((p) => window.__powderhounds.project(p), pos);
  }
  /** Every tour marker as the scene draws it: world position, and where that is on screen. */
  markers() {
    return this.page.evaluate(() => window.__powderhounds.tourMarkers());
  }
  async shot(name, capture = null) {
    this.shots++;
    const file = join(outDir, `${this.prefix}-${this.tag}-${String(this.shots).padStart(2, '0')}-${name}.png`);
    await this.page.screenshot({ path: file });
    if (capture) this.captures.push({ file, as: capture });
    return file;
  }
  async simWait(seconds) {
    await sleep((seconds * 1000) / SPEED);
  }
  async until(test, { timeout = 60, every = 120, label = 'condition' } = {}) {
    const deadline = Date.now() + (timeout * 1000) / Math.min(SPEED, 1);
    for (;;) {
      const s = await this.state();
      if (await test(s)) return s;
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
      await sleep(every);
    }
  }

  box(selector) {
    return this.page.evaluate((sel) => {
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        return { x: r.left, y: r.top, w: r.width, h: r.height, text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(), label: el.getAttribute('aria-label') ?? '', disabled: el.getAttribute('aria-disabled') === 'true' };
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
  texts(selector) {
    return this.page.evaluate((sel) => Array.from(document.querySelectorAll(sel)).map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()), selector);
  }
  onCanvas(point) {
    return this.page.evaluate(({ x, y }) => x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight && document.elementFromPoint(x, y)?.tagName === 'CANVAS', point);
  }

  /** Press a HUD control: a click, or one finger. A control scrolled out of its panel is scrolled into it first. */
  async press(selector) {
    await this.page.evaluate((sel) => {
      const el = Array.from(document.querySelectorAll(sel)).find((e) => e.getBoundingClientRect().width > 0);
      el?.scrollIntoView({ block: 'nearest' });
    }, selector);
    await sleep(60);
    let b = await this.box(selector);
    // A panel that scrolls smoothly is still moving: wait for the control to come to rest.
    for (let i = 0; i < 12 && b; i++) {
      await sleep(40);
      const next = await this.box(selector);
      const still = !!next && Math.abs(next.y - b.y) < 0.5 && Math.abs(next.x - b.x) < 0.5;
      b = next;
      if (still) break;
    }
    if (!b) throw new Error(`Nothing to press: ${selector}`);
    const point = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const hit = await this.page.evaluate(({ x, y, sel }) => !!document.elementFromPoint(x, y)?.closest(sel), { ...point, sel: selector });
    if (!hit) throw new Error(`${selector} is covered at ${Math.round(point.x)},${Math.round(point.y)}`);
    if (this.touch) await this.fingers.tap(point.x, point.y);
    else await this.page.mouse.click(point.x, point.y);
    await sleep(110);
    return b;
  }

  async settle(pos) {
    let p = await this.project(pos);
    for (let i = 0; i < 40; i++) {
      await sleep(70);
      const next = await this.project(pos);
      const moved = Math.hypot(next.x - p.x, next.y - p.y);
      p = next;
      if (moved < 0.5) break;
    }
    return p;
  }

  /** Operations map: drag until a place is on clear map, not under a sheet or a button. */
  async showOnMap(pos) {
    for (let i = 0; i < 8; i++) {
      const p = await this.settle(pos);
      const { controls } = await this.info();
      const c = controls.clear;
      const inside = p.x > c.l + 24 && p.x < c.r - 24 && p.y > c.t + 24 && p.y < c.b - 24;
      if (inside && (await this.onCanvas(p))) return p;
      const centre = { x: (c.l + c.r) / 2, y: (c.t + c.b) / 2 };
      const want = { x: centre.x - p.x, y: centre.y - p.y };
      const reach = { x: Math.max(40, (c.r - c.l) / 2 - 30), y: Math.max(40, (c.b - c.t) / 2 - 30) };
      const d = { x: Math.max(-reach.x, Math.min(reach.x, want.x)), y: Math.max(-reach.y, Math.min(reach.y, want.y)) };
      const from = { x: centre.x - d.x / 2, y: centre.y - d.y / 2 };
      const to = { x: centre.x + d.x / 2, y: centre.y + d.y / 2 };
      if (!(await this.onCanvas(from))) throw new Error('No clear map to drag');
      if (this.touch) await this.fingers.drag(from, to, { steps: 8, pause: 16 });
      else {
        await this.page.mouse.move(from.x, from.y);
        await this.page.mouse.down();
        await this.page.mouse.move(to.x, to.y, { steps: 8 });
        await this.page.mouse.up();
      }
      await sleep(140);
    }
    throw new Error(`Could not bring ${Math.round(pos.x)},${Math.round(pos.y)} onto clear map`);
  }

  /** Press a place on the operations map. */
  async pressMap(pos) {
    await this.page.waitForFunction(() => !Array.from(document.querySelectorAll('.toast')).some((t) => /Classic 2D/i.test(t.textContent ?? '')), null, { timeout: 6000 }).catch(() => {});
    const p = await this.showOnMap(pos);
    if (this.touch) await this.fingers.tap(p.x, p.y);
    else await this.page.mouse.click(p.x, p.y);
    await sleep(140);
    const hidden = await this.page.evaluate(() => Array.from(document.querySelectorAll('.toast')).some((t) => /Classic 2D/i.test(t.textContent ?? '')));
    if (hidden && (await this.info()).map.mode === 'dimensional') {
      // This is the player-facing fallback for a folded sight line: use the visible 2D control,
      // make the same placement without guessing an offset, then return to the requested test view.
      await this.press('[data-act="map-mode"]');
      await this.page.waitForFunction(() => window.__powderhounds.map.mode === 'classic' && window.__powderhounds.camera.tilt < 0.01, null, { timeout: 15000 });
      const flat = await this.showOnMap(pos);
      if (this.touch) await this.fingers.tap(flat.x, flat.y);
      else await this.page.mouse.click(flat.x, flat.y);
      await sleep(140);
      await this.press('[data-act="map-mode"]');
      await this.page.waitForFunction(() => window.__powderhounds.map.mode === 'dimensional' && window.__powderhounds.camera.tilt > 0.99, null, { timeout: 15000 });
    }
    return p;
  }

  async setView(view) {
    const info = await this.info();
    if (info.view !== view) {
      if (this.touch) await this.press('.topbtns [data-act="view"]');
      else await this.page.keyboard.press('m');
    }
    await this.page.waitForFunction((v) => window.__powderhounds.view === v && Math.abs(window.__powderhounds.camera.blend - (v === 'ops' ? 1 : 0)) < 0.01, view, { timeout: 15000 });
  }

  /** A folded sheet on a phone is opened with its own button. */
  async openSheet() {
    if (await this.visible('.panel.is-min [data-act="panel-toggle"]')) await this.press('.panel.is-min [data-act="panel-toggle"]');
  }
  async closePanel() {
    if (await this.visible('[data-act="deselect"]')) await this.press('[data-act="deselect"]');
    await this.page.waitForFunction(() => !document.querySelector('.panel--zone, .panel--landmark'), null, { timeout: 5000 });
  }
  /** The first-run controls card sits over the snow until it is put away. */
  async dismissHint() {
    if (await this.visible('[data-act="hint-ok"]')) await this.press('[data-act="hint-ok"]');
  }

  // --- the two group commands, and the ride -----------------------------------

  async hold() {
    if (this.touch) await this.press('[data-act="tour-hold"]');
    else await this.page.keyboard.press('r');
    await sleep(120);
  }
  async follow() {
    if (this.touch) await this.press('[data-act="tour-follow"]');
    else await this.page.keyboard.press('t');
    await sleep(120);
  }
  /** Ride the Line: G on a keyboard, its button under a thumb. */
  async go() {
    if (this.touch) await this.press('[data-act="ride"]');
    else await this.page.keyboard.press('g');
    await sleep(120);
  }

  /** What the interact control offers right now, as the player reads it. */
  action() {
    return this.page.evaluate((touch) => {
      if (touch) {
        const el = document.querySelector('.action[data-act="interact"]');
        if (!el || el.classList.contains('action--none')) return null;
        return { id: el.getAttribute('data-id'), ok: !el.classList.contains('action--locked'), label: el.getAttribute('aria-label') ?? '' };
      }
      const el = document.querySelector('.prompt[data-act="interact"]');
      if (!el) return null;
      return { id: null, ok: !el.classList.contains('prompt--locked'), label: (el.querySelector('span')?.textContent ?? '') + ' ' + (el.querySelector('em')?.textContent ?? '') };
    }, this.touch);
  }
  async interact() {
    if (this.touch) await this.press('.action[data-act="interact"]');
    else await this.page.keyboard.press('e');
    await sleep(140);
  }
  async holdInteract(done, options) {
    if (this.touch) {
      const b = await this.box('.action[data-act="interact"]');
      const id = await this.fingers.down(b.x + b.w / 2, b.y + b.h / 2);
      try {
        return await this.until(done, options);
      } finally {
        await this.fingers.up(id);
      }
    }
    await this.page.keyboard.down('e');
    try {
      return await this.until(done, options);
    } finally {
      await this.page.keyboard.up('e');
    }
  }

  /** Use a patrol tool: its number key, or its button beside the action button or in the tools tray. */
  async tool(id) {
    const order = ['moxie-search', 'moxie-recall', 'probe', 'patrol-charge', 'ridge-cannon', 'drone', 'snowcat', 'helicopter'];
    if (!this.touch) {
      await this.page.keyboard.press(String(order.indexOf(id) + 1));
      return;
    }
    if (await this.visible(`.deck__quick .qt[data-id="${id}"]`)) {
      await this.press(`.deck__quick .qt[data-id="${id}"]`);
      return;
    }
    if (!(await this.visible('.tray'))) await this.press('.qt--tools');
    await this.page.waitForSelector('.tray', { timeout: 3000 });
    await this.press(`.tray .tool[data-id="${id}"]`);
  }

  // --- movement ----------------------------------------------------------------

  async stickTo(target, tolerance, timeout, stop) {
    const b = await this.box('.stick__base');
    if (!b) throw new Error('The thumbstick is not on screen');
    const c = { x: b.x + b.w / 2, y: b.y + b.h / 2, r: b.w / 2 };
    const deadline = Date.now() + (timeout * 1000) / Math.min(SPEED, 1);
    const id = await this.fingers.down(c.x, c.y);
    let last = Infinity;
    let stuck = 0;
    let hiked = false;
    try {
      for (;;) {
        const s = await this.state();
        const gap = dist(s.player.pos, target);
        if (gap <= tolerance || (stop && (await stop(s)))) return true;
        if (Date.now() > deadline) return false;
        stuck = gap > last - 0.5 ? stuck + 1 : 0;
        last = gap;
        // Out of momentum on a hill that will not ride: off the skis and walk it, with the other thumb, as the readout says to.
        if (stuck > 8 && !hiked && s.player.mode === 'ski' && (s.player.ride?.speed ?? 0) < 6) {
          const hike = await this.box('[data-act="hike"]');
          if (hike && !hike.disabled) {
            await this.fingers.tap(hike.x + hike.w / 2, hike.y + hike.h / 2);
            await sleep(120);
            hiked = true;
            stuck = 0;
            last = Infinity;
            continue;
          }
        }
        if (stuck > 30) return false;
        const reach = c.r * 0.8;
        await this.fingers.move(id, c.x + ((target.x - s.player.pos.x) / gap) * reach, c.y + ((target.y - s.player.pos.y) / gap) * reach);
        await sleep(40);
      }
    } finally {
      await this.fingers.up(id);
      await sleep(60);
    }
  }

  /** Go somewhere under the player's own steam: clicks on the snow, or the thumbstick. */
  async moveTo(target, tolerance = 16, timeout = 120, stop = null) {
    await this.setView('field');
    if (this.touch) return this.stickTo(target, tolerance, timeout, stop);
    const deadline = Date.now() + (timeout * 1000) / Math.min(SPEED, 1);
    let lastGap = Infinity;
    let stuck = 0;
    let blocked = 0;
    for (;;) {
      const s = await this.state();
      const gap = dist(s.player.pos, target);
      if (gap <= tolerance || (stop && (await stop(s)))) return true;
      if (Date.now() > deadline) return false;
      stuck = gap > lastGap - 1 ? stuck + 1 : 0;
      lastGap = gap;
      if (stuck > 25) return false;
      const from = await this.project(s.player.pos);
      const there = await this.project(target);
      let point = there;
      if (!(await this.onCanvas(there))) {
        const dx = there.x - from.x;
        const dy = there.y - from.y;
        const len = Math.hypot(dx, dy) || 1;
        point = null;
        for (const reach of [240, 180, 130, 90, 60, 36]) {
          const candidate = { x: from.x + (dx / len) * Math.min(reach, len), y: from.y + (dy / len) * Math.min(reach, len) };
          if (await this.onCanvas(candidate)) {
            point = candidate;
            break;
          }
        }
        if (!point) {
          if (++blocked > 12) throw new Error('No clear snow to click toward the target');
          await sleep(150);
          continue;
        }
      }
      await this.page.mouse.click(point.x, point.y);
      await sleep(Math.max(120, 450 / SPEED));
    }
  }

  /** Back up the Lead's own line to a place, by way of the markers already passed, rather than across rock or timber. */
  async walkBack(target, tolerance = 60) {
    const s = await this.state();
    const passed = s.tour.route.filter((p) => p.reached);
    let nearHere = 0;
    let nearThere = 0;
    passed.forEach((p, i) => {
      if (dist(p.pos, s.player.pos) < dist(passed[nearHere].pos, s.player.pos)) nearHere = i;
      if (dist(p.pos, target) < dist(passed[nearThere].pos, target)) nearThere = i;
    });
    const step = nearThere >= nearHere ? 1 : -1;
    const close = (x) => dist(x.player.pos, target) <= tolerance;
    for (let i = nearHere; i !== nearThere + step; i += step) {
      if (close(await this.state())) return true;
      await this.moveTo(passed[i].pos, 26, 120, close);
    }
    return this.moveTo(target, tolerance, 120);
  }

  async ping() {
    await this.until((s) => s.search.pingCooldown <= 0, { timeout: 10, every: 60, label: 'probe ready' });
    const now = await this.state();
    if (now.search.strike) return now;
    const before = now.search.pings;
    await this.tool('probe');
    return this.until((s) => s.search.pings > before, { timeout: 10, every: 60, label: 'probe reading' });
  }

  /** Home in using only the Echo Probe's bars and its closer/farther trend. */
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
      await this.moveTo({ x: origin.x + h.x * stride, y: origin.y + h.y * stride }, 5, 12);
      s = await this.ping();
      if (s.search.strike) break;
      if (s.search.lastReading?.trend === 'closer') {
        failures = 0;
        continue;
      }
      await this.moveTo(origin, 5, 12);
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
}

export async function open(browser, origin, { seed, fixture = null, width, height, tag, check, touch, prefix = 'tour' }) {
  const context = await browser.newContext(touch ? { viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: PHONE_UA } : { viewport: { width, height }, deviceScaleFactor: 1 });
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
  if (fixture) params.set('fixture', fixture);
  else params.set('seed', seed);
  if (SPEED !== 1) params.set('speed', String(SPEED));
  const url = `${origin}/powderhounds/?${params}`;
  await page.goto(withMap(url), { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__powderhounds && !document.getElementById('boot'), null, { timeout: 60000 });
  const cdp = await context.newCDPSession(page);
  const player = new Player(page, cdp, check, tag, touch, prefix);
  // The opening screen is the same one every scenario starts from.
  const title = await page.evaluate(() => ({ up: window.__powderhounds.title, heading: document.querySelector('.title__tag')?.textContent ?? '' }));
  check.ok(title.up && /Follow Her Lead/i.test(title.heading.replace(/\s+/g, ' ')) && (await player.visible('#start-patrol')), 'The tour link opens on the Follow Her Lead screen, with Start Patrol');
  await player.press('#start-patrol');
  await page.waitForSelector('.overlay--board');
  await page.waitForFunction(() => document.getElementById('title').hidden, null, { timeout: 5000 });
  return { context, page, player, errors, failedRequests, url };
}

// --- the tour, as a player plays it ---------------------------------------------

async function board(p, check, plan) {
  const page = p.page;
  const b = await page.evaluate(() => ({
    title: document.getElementById('board-title')?.textContent ?? '',
    seeds: Array.from(document.querySelectorAll('.board__seeds:not(.board__seeds--qa) .seed')).map((el) => ({ code: el.querySelector('code')?.textContent ?? '', pressed: el.getAttribute('aria-pressed') === 'true', text: (el.textContent ?? '').replace(/\s+/g, ' ').trim() })),
    fiction: document.querySelector('.board__fiction')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    text: document.querySelector('.overlay--board')?.textContent?.replace(/\s+/g, ' ') ?? '',
  }));
  const s = await p.state();
  const info = await p.info();
  check.ok(info.seed === plan.seed && s.tour && s.phase === 'briefing', `The link starts the guided tour on seed ${plan.seed}`, info.seed);
  check.ok(/Kestrel to the Cache/.test(b.title), 'The briefing is headed Kestrel to the Cache', b.title);
  const codes = b.seeds.map((x) => x.code);
  check.ok(codes.includes('STORMLINE-0412') && codes.includes('CLEARING-0907') && codes.includes(TOUR_SEED) && codes.includes(HOURGLASS_SEED) && b.seeds.length === 4, 'The scenario picker offers Stormline, Clearing and both tours, side by side', codes.join(', '));
  const pressed = b.seeds.filter((x) => x.pressed);
  if (plan.seed === TOUR_SEED) check.ok(pressed.length === 1 && pressed[0].code === TOUR_SEED, 'The tour seed link preselects the tour in the briefing', pressed.map((x) => x.text).join(' | '));
  check.ok(s.tour.guests.length === plan.guests && new RegExp(`${plan.guests} guests`).test(b.text), `The briefing says how many guests are booked: ${plan.guests}`, `${s.tour.guests.length} in the group`);
  check.ok(/Moxie/.test(b.text) && /Tomas/.test(b.text), 'It names the cast as the game spells them: Moxie sweeps, Tomas has the sled');
  check.ok(DISCLAIMER.test(b.fiction), 'The fictional-game disclaimer is on the briefing', b.fiction);
  check.ok(s.guests.every((g) => g.state === 'away') && s.player.mode !== 'ski', 'Nobody is on the hill yet: the group is met at the summit, after the plan');
  await p.shot('briefing');
  await p.press('[data-act="close-overlay"]');
  await page.waitForFunction(() => !document.querySelector('.overlay--board') && window.__powderhounds.view === 'ops', null, { timeout: 8000 });
  await page.waitForFunction(() => Math.abs(window.__powderhounds.camera.blend - 1) < 0.01, null, { timeout: 15000 });
  check.ok(await p.visible('.panel [data-act="tour-meet"]').catch(() => false) || (await p.visible('.mtools')), 'Open the operations map lands on the tour plan, with the marker tools');
}

/** Arm a marker tool and place one marker with a click or a tap on the map. */
export async function place(p, tool, pos) {
  if ((await p.info()).tools.tool !== tool) await p.press(`.mtool--${tool}`);
  await p.pressMap(pos);
}

export async function selectMarker(p, name) {
  const marker = (await p.markers()).find((m) => m.name === name);
  if (!marker) throw new Error(`No marker called ${name}`);
  await p.pressMap(marker.world);
  // The HUD is committed on the game frame, which can run slower than the
  // click interval in a software-rendered browser.
  await p.page.waitForFunction(
    (expected) => document.querySelector('#tour-marker-name')?.textContent?.trim() === expected,
    name, { timeout: 5000 },
  ).catch(() => {});
  const got = await p.text('#tour-marker-name');
  if (got !== name) throw new Error(`Pressed ${name}, selected ${got ?? 'nothing'}`);
  return marker;
}

/** The plan: markers on the map, the conditions, and the control work. */
async function planning(p, check, plan) {
  const page = p.page;
  let s = await p.state();
  const start = s.tour;
  check.ok(start.route.length >= 8 && start.check.connected && start.route[0].name === 'Summit Station' && start.route[start.route.length - 1].name === 'Base Lodge', 'The briefing opens on a connected starter line from Summit Station to Base Lodge', `${start.route.length} markers, ${Math.round(start.check.length)} m`);
  const names = start.route.map((r) => r.name);
  check.ok(['Kestrel entrance', 'Glades Gate', 'Cache Road turn', 'Tower Three'].every((n) => names.includes(n)) && start.check.zones.includes('kestrel-chutes') && start.check.zones.includes('spruce-glades'), 'It runs Summit Station, Kestrel Chutes, Spruce Glades, Cache Road, Base Lodge', start.check.zones.join(', '));
  check.ok(dist(start.route[0].pos, SUMMIT_STATION) < 220 && dist(start.route[start.route.length - 1].pos, BASE_LODGE) < 280, 'The ends of the line sit at the named landmarks on the mountain');
  check.ok(!start.check.ok && start.check.issues.some((i) => i.kind === 'closed') && s.zones['kestrel-chutes'].status === 'closed', 'The starter line is flagged: it crosses Kestrel Chutes, which is closed', start.check.issues[0]?.text ?? '');
  if (p.touch) await p.openSheet();
  const verdict = (await p.text('.rcheck')) ?? '';
  check.ok(/closed/i.test(verdict), 'The route check on the plan says which sector is in the way', verdict);
  const conditions = (await p.text('.panel--tour, .panel')) ?? '';
  check.ok(/fictional game model/i.test(conditions) && /Kestrel Chutes/.test(conditions) && /Spruce Glades/.test(conditions), 'The plan shows the in-game conditions and both sectors, marked as a fictional game model');

  // Hazard markers, placed where the guide's notes say.
  const before = start.hazards.length;
  for (const id of plan.mark) {
    if (start.guideNotes.find((n) => n.id === id)?.covered) continue;
    await place(p, HAZARDS[id].tool, HAZARDS[id].pos);
  }
  s = await p.state();
  const placed = s.tour.hazards.length - before;
  const wanted = plan.mark.filter((id) => !start.guideNotes.find((n) => n.id === id)?.covered).length;
  check.ok(placed === wanted && plan.mark.every((id) => s.tour.guideNotes.find((n) => n.id === id)?.covered), `Hazard markers go down with ${p.touch ? 'a tap' : 'a click'} each: ${placed} placed`, s.tour.hazards.map((h) => `${h.kind} at ${Math.round(h.pos.x)},${Math.round(h.pos.y)}`).join('; '));
  const kinds = new Set((await p.markers()).map((m) => m.kind));
  check.ok(['waypoint', 'regroup'].every((k) => kinds.has(k)) && s.tour.hazards.every((h) => kinds.has(h.kind)), 'Waypoints, regroup points and each kind of hazard are drawn as different markers', [...kinds].join(', '));

  if (plan.edit) {
    // A waypoint added to the line, moved, and taken away again.
    const length = s.tour.route.length;
    await place(p, 'waypoint', { x: 1392, y: 3150 });
    s = await p.state();
    const added = s.tour.route.find((r) => dist(r.pos, { x: 1392, y: 3150 }) < 30);
    check.ok(s.tour.route.length === length + 1 && !!added && s.tour.check.connected, 'A waypoint placed on Cache Road joins the line where it was put', added ? `${added.name} at ${Math.round(added.pos.x)},${Math.round(added.pos.y)}` : 'not found');
    await p.press('[data-act="tour-tool-done"]');
    check.ok((await p.info()).tools.tool === null, 'Done puts the marker tool away');
    await selectMarker(p, added.name);
    await p.press('[data-act="tour-marker"][data-action="move"]');
    await p.pressMap({ x: 1420, y: 3085 });
    s = await p.state();
    const moved = s.tour.route.find((r) => r.id === added.id);
    check.ok(!!moved && dist(moved.pos, { x: 1420, y: 3085 }) < 30 && s.tour.check.connected, 'Move, then a press on the map, puts the marker somewhere else and the line is checked again', moved ? `${Math.round(moved.pos.x)},${Math.round(moved.pos.y)}` : 'gone');
    await selectMarker(p, moved.name);
    await p.press('[data-act="tour-marker"][data-action="regroup"]');
    s = await p.state();
    check.ok(s.tour.route.find((r) => r.id === added.id)?.regroup === true, 'Any waypoint can be made a regroup point');
    await p.press('[data-act="tour-marker"][data-action="remove"]');
    s = await p.state();
    check.ok(s.tour.route.length === length && !s.tour.route.some((r) => r.id === added.id) && s.tour.check.connected, 'Remove takes it off the line again');
  } else if ((await p.info()).tools.tool !== null) {
    await p.press('[data-act="tour-tool-done"]');
  }

  if (plan.openTurn) {
    // The Lead decides not to stop the group at the Cache Road turn.
    const turn = await selectMarker(p, 'Cache Road turn');
    await p.press('[data-act="tour-marker"][data-action="regroup"]');
    s = await p.state();
    check.ok(s.tour.route.find((r) => r.id === turn.id)?.regroup === false && s.tour.check.connected, 'The Cache Road turn is left as a plain waypoint: nobody is told to stop there');
    await p.press('[data-act="tour-marker"][data-action="close"]');
  }

  // A broken line cannot be led: drag a marker into the timber and the check says so, then put it back.
  if (plan.edit) {
    const tower = await selectMarker(p, 'Lower Cache Road');
    await p.press('[data-act="tour-marker"][data-action="move"]');
    await p.pressMap({ x: 700, y: 3300 });
    s = await p.state();
    const broken = !s.tour.check.connected || s.tour.check.issues.some((i) => i.kind !== 'closed');
    const refused = dist(s.tour.route.find((r) => r.id === tower.id).pos, tower.world) < 1;
    check.ok(broken || refused, 'A marker cannot be left where the line would cross timber', refused ? 'the move was refused' : s.tour.check.issues.find((i) => i.kind !== 'closed')?.text ?? 'line not connected');
    if (!refused) {
      if ((await p.info()).tools.move === null) {
        await selectMarker(p, 'Lower Cache Road');
        await p.press('[data-act="tour-marker"][data-action="move"]');
      }
      await p.pressMap(tower.world);
      s = await p.state();
    } else if ((await p.info()).tools.move !== null) {
      await p.press('[data-act="tour-marker"][data-action="move"]');
      check.ok((await p.info()).tools.move === null, 'Cancel puts the marker down where it was');
    }
    check.ok(s.tour.check.connected && !s.tour.check.issues.some((i) => i.kind !== 'closed'), 'Put back on the road, the line is whole again');
    if (await p.visible('[data-act="tour-marker"][data-action="close"]')) await p.press('[data-act="tour-marker"][data-action="close"]');
  }

  // The same markers, at the same places, whichever view is up.
  const onMap = await p.markers();
  const truth = [...s.tour.route.map((r) => r.pos), ...s.tour.hazards.map((h) => h.pos)];
  check.ok(onMap.length === truth.length && onMap.every((m, i) => dist(m.world, truth[i]) < 0.01 && m.visible), 'Every marker is drawn at its own world coordinates on the operations map', `${onMap.length} markers`);
  await p.shot('markers-on-map');
  await p.setView('field');
  await sleep(250);
  const inField = await p.markers();
  const projected = await Promise.all(inField.slice(0, 6).map((m) => p.project(m.world)));
  check.ok(inField.length === onMap.length && inField.every((m, i) => dist(m.world, onMap[i].world) < 0.01) && projected.every((q, i) => dist(q, inField[i].screen) < 1), 'Switching to the field view moves no marker: same markers, same world coordinates', `${inField.length} markers`);
  await p.setView('ops');
  const back = await p.markers();
  const after = await p.state();
  check.ok(back.every((m, i) => dist(m.world, onMap[i].world) < 0.01) && after.tour.route.length === s.tour.route.length && after.tour.hazards.length === s.tour.hazards.length && after.phase === 'briefing', 'And back on the map the plan is as it was left');

  if (plan.kestrel !== 'none') await control(p, check, plan);
  // The plan as it will be led: line, regroup flags and hazard markers, with the route check beside it.
  await p.page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 8000 }).catch(() => {});
  if (!p.touch) await p.page.mouse.move(8, 8);
  await p.shot('marked-route', plan.captureRoute ? 'marked-route' : null);
  if (plan.snowcat) {
    if (p.touch) await p.openSheet();
    await p.press('[data-act="stage"][data-staged="1"]');
    s = await p.state();
    check.ok(s.cat.staged, 'Ines stages the snowcat at Timberline Cache during the plan, as on a patrol shift', s.cat.status);
  }
  void page;
}

/** Control work on Kestrel Chutes: the existing Ridge Cannon, Tomas's recheck, and the reopen. */
async function control(p, check, plan) {
  const page = p.page;
  if (p.touch) await p.openSheet();
  await p.press('.sector[data-zone="kestrel-chutes"]');
  await page.waitForSelector('.panel--zone', { timeout: 5000 });
  if (p.touch) await p.openSheet();
  let s = await p.state();
  const hazards = s.tour.hazards.length;
  if (plan.kestrel === 'cannon') {
    await p.press('[data-act="zone"][data-action="cannon"]');
    await page.waitForSelector('.overlay--dialog', { timeout: 3000 }).catch(() => {});
    const dialog = (await p.text('.overlay--dialog')) ?? '';
    check.ok(/Ridge Cannon/.test(dialog) && /Kestrel Chutes/.test(dialog), 'The Ridge Cannon is the same game action as on patrol: preset zone, confirm to fire');
    await p.press('[data-act="dialog-ok"]');
    s = await p.until((x) => x.cannonCooldown > 0, { timeout: 20, label: 'cannon fired' });
    await p.simWait(4);
    s = await p.state();
    const z = s.zones['kestrel-chutes'];
    check.ok(z.status === 'needs-recheck' || (z.released && z.status === 'closed'), 'After the shot the sector reads Needs recheck: firing does not open it', `${z.status}${z.released ? `, released (${z.released})` : ''}`);
    const chip = (await p.text('.panel--zone .panel__head')) ?? '';
    check.ok(/recheck|closed/i.test(chip), 'The resulting sector status is on its panel', chip);
    check.ok(!s.tour.check.ok && s.tour.hazards.length === hazards && s.tour.guideNotes.length === 3, 'The shot leaves the line shut and every cliff, rib and tree-well warning where it was');
    await p.shot('after-cannon');
  }
  if (p.touch) await p.openSheet();
  await p.press('[data-act="zone"][data-action="tomas"]');
  s = await p.until((x) => x.zones['kestrel-chutes'].status === 'rechecked', { timeout: 240, label: "Tomas's recheck" });
  check.ok(s.tomas.zoneId === 'kestrel-chutes' || /Kestrel/.test(s.tomas.status), 'Tomas is posted for the recheck, as patrol support', s.tomas.status);
  const z = s.zones['kestrel-chutes'];
  if (plan.kestrel === 'recheck-only') check.ok(z.estimate.min >= 2, 'With no cannon shot his recheck does not come back low: the slope is still loaded', `estimate ${z.estimate.min} to ${z.estimate.max}`);
  if (p.touch) await p.openSheet();
  await p.press('[data-act="zone"][data-action="reopen"]');
  s = await p.until((x) => x.zones['kestrel-chutes'].status === 'open', { timeout: 10, label: 'Kestrel Chutes open' });
  s = await p.until((x) => x.tour.check.ok, { timeout: 5, label: 'reopened route check' }).catch(() => p.state());
  check.ok(s.tour.check.ok, 'Reopened after the recheck, Kestrel Chutes is open and the line can be led', s.tour.check.issues[0]?.text ?? (await p.text('.status__wx .heli')) ?? '');
  await p.closePanel();
}

/** Meet the group, check the roster and the beacons, and stand where a Lead stands. */
async function muster(p, check, plan) {
  const page = p.page;
  if (p.touch) await p.openSheet();
  await p.press('[data-act="tour-meet"]');
  let s = await p.until((x) => x.phase === 'muster', { timeout: 10, label: 'muster' });
  await page.waitForFunction(() => window.__powderhounds.view === 'field' && window.__powderhounds.camera.blend < 0.01, null, { timeout: 15000 });
  const t = s.tour;
  const lead = s.player;
  const along = (q) => (q.x - lead.pos.x) * lead.facing.x + (q.y - lead.pos.y) * lead.facing.y;
  const behind = s.guests.map((g) => along(g.pos));
  check.ok(s.guests.length === plan.guests && s.guests.every((g) => g.state !== 'away') && lead.mode === 'ski' && dist(lead.pos, SUMMIT_STATION) < 220, `Meet the Group at Summit puts the Lead and all ${plan.guests} guests at Summit Station`, `${s.guests.length} guests, Lead ${Math.round(dist(lead.pos, SUMMIT_STATION))} m from the station`);
  check.ok(behind.every((d) => d < -30), 'The Lead is in front and every guest is behind', `nearest ${Math.round(-Math.max(...behind))} m back, farthest ${Math.round(-Math.min(...behind))} m`);
  check.ok(along(s.moxie.pos) < Math.min(...behind), 'Moxie is behind the last guest', `${Math.round(-along(s.moxie.pos))} m back`);
  const screen = await Promise.all([lead.pos, s.moxie.pos, ...s.guests.map((g) => g.pos)].map((q) => p.project(q)));
  const size = await p.info();
  check.ok(screen.every((q) => q.x > 0 && q.x < size.w && q.y > 0 && q.y < size.h), 'The whole formation is on screen in the field view');

  if (p.touch) await p.openSheet();
  const roster = await page.evaluate(() => Array.from(document.querySelectorAll('.panel .roster .guest')).map((el) => ({ name: el.querySelector('.guest__who b')?.textContent ?? '', text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(), beacon: !!el.querySelector('.guest__beacon.is-on') })));
  check.ok(roster.length === plan.guests && new Set(roster.map((r) => r.name)).size === plan.guests && roster.every((r, i) => r.name === t.guests[i].name), 'The roster lists every guest by name', roster.map((r) => r.name).join(', '));
  check.ok(new Set(t.guests.map((g) => g.kind)).size === 2 && roster.some((r) => /Skier/.test(r.text)) && roster.some((r) => /Snowboarder/.test(r.text)), 'It is a mix of skiers and snowboarders', `${t.guests.filter((g) => g.kind === 'ski').length} on skis, ${t.guests.filter((g) => g.kind === 'board').length} on boards`);
  check.ok(new Set(t.guests.map((g) => g.outfit)).size === plan.guests, 'Each guest wears a different outfit');
  check.ok(t.guests.some((g) => g.confidence > 0.7) && t.guests.some((g) => g.confidence < 0.4) && new Set(t.guests.map((g) => Math.round(g.ability * 10))).size > 2, 'They differ in ability, confidence and how closely they follow');
  const out = await p.box('[data-act="tour-lead-out"]');
  check.ok(t.guests.every((g) => !g.beacon) && roster.every((r) => !r.beacon) && out?.disabled && /beacon/i.test(out.text + out.label), 'Lead Out waits for the beacon check', out?.text ?? 'no button');

  // Nothing moves until the Lead chooses to go.
  const spots = s.guests.map((g) => ({ ...g.pos }));
  if (!p.touch) {
    await page.keyboard.down('s');
    await p.simWait(2);
    await page.keyboard.up('s');
  } else await p.simWait(2);
  s = await p.state();
  check.ok(s.phase === 'muster' && dist(s.player.pos, lead.pos) < 1 && s.guests.every((g, i) => dist(g.pos, spots[i]) < 0.5), 'The group stands still at the summit until the Lead leads out');

  await p.press('[data-act="tour-beacons"]');
  s = await p.until((x) => x.tour.beaconsChecked, { timeout: 5, label: 'beacon check' });
  // The panel is redrawn on the next frame: wait for it to say so before reading it.
  await page.waitForFunction((n) => new RegExp(`${n} of ${n}`).test(document.querySelector('.panel')?.textContent ?? ''), plan.guests, { timeout: 3000 }).catch(() => {});
  const note = (await p.text('.panel')) ?? '';
  check.ok(s.tour.guests.every((g) => g.beacon) && new RegExp(`${plan.guests} of ${plan.guests}`).test(note), `The beacon check confirms every guest is carrying one: ${plan.guests} of ${plan.guests}`);
  check.ok(/carried equipment/i.test(note) && /does not show where a guest is/i.test(note), 'The roster says a beacon is carried equipment, not a way to see where a guest is');
  await p.shot('summit-formation');

  // The map and back: the group is where it was, and so is every marker.
  const marks = await p.markers();
  await p.setView('ops');
  await sleep(200);
  await p.setView('field');
  const again = await p.state();
  const marksAgain = await p.markers();
  check.ok(again.phase === 'muster' && again.guests.every((g, i) => dist(g.pos, spots[i]) < 0.5) && again.tour.beaconsChecked && marksAgain.every((m, i) => dist(m.world, marks[i].world) < 0.01), 'Map and back at the summit: the group has not moved, the beacon check stands, the markers are where they were');

  if (plan.reroute) {
    // Kestrel Chutes was left closed. The group holds at the summit until the Lead reroutes.
    if (p.touch) await p.openSheet();
    const stuck = await p.box('[data-act="tour-lead-out"]');
    check.ok(s.zones['kestrel-chutes'].status === 'closed' && stuck?.disabled && /closed/i.test(stuck.text + stuck.label) && /Reroute, or hold/i.test(stuck.text + stuck.label), 'With the sector still closed the group holds at the summit: Lead Out says reroute or hold', stuck?.text ?? 'no button');
    await p.press('[data-act="tour-lead-out"]').catch(() => {});
    check.ok((await p.state()).phase === 'muster', 'Pressing it anyway takes nobody into closed terrain');
    await p.press(`[data-act="tour-preset"][data-id="${plan.reroute}"]`);
    s = await p.state();
    check.ok(s.tour.check.ok && !s.tour.check.zones.includes('kestrel-chutes') && s.zones['kestrel-chutes'].status === 'closed', 'The Homeward bypass is offered there and is a line that can be led, with Kestrel Chutes still closed', s.tour.check.zones.join(', '));
    check.ok(s.tour.check.zones.includes('spruce-glades') && s.tour.route.some((r) => r.name === 'Cache Road turn') && s.guests.every((g, i) => dist(g.pos, spots[i]) < 0.5), 'The reroute still goes through Spruce Glades and out by the Cache Road turn, and the group has not moved');
    await p.setView('ops');
    for (const id of plan.remark) await place(p, HAZARDS[id].tool, HAZARDS[id].pos);
    if ((await p.info()).tools.tool !== null) await p.press('[data-act="tour-tool-done"]');
    s = await p.state();
    check.ok(plan.remark.every((id) => s.tour.guideNotes.find((n) => n.id === id)?.covered), 'Hazard markers can still be placed from the summit, on the map');
    await p.setView('field');
  }
  if (p.touch) await p.openSheet();
  await p.press('[data-act="tour-lead-out"]');
  s = await p.until((x) => x.phase === 'tour', { timeout: 5, label: 'lead out' });
  check.ok(s.tour.order === 'follow' && s.tour.headcount.withGroup === plan.guests, 'Lead Out starts the descent, and only then', (await p.text('#tour-count')) ?? '');
  // The riding HUD comes up with the descent, on the next frame drawn: the commands, and the riding controls card the first time.
  await page.waitForSelector('[data-act="tour-hold"]', { state: 'visible', timeout: 5000 }).catch(() => {});
  await p.dismissHint();
  const cmds = await Promise.all([p.box('[data-act="tour-hold"]'), p.box('[data-act="tour-follow"]')]);
  check.ok(cmds.every(Boolean) && /Hold/.test(cmds[0].text + cmds[0].label) && /Follow/.test(cmds[1].text + cmds[1].label), `Hold / Regroup and Follow Me are on screen as ${p.touch ? 'two buttons beside the action button' : 'two buttons with their keys, R and T'}`);
  if (p.touch) check.ok(cmds.every((b) => b.w >= 44 && b.h >= 44), 'Both are thumb-sized', cmds.map((b) => `${Math.round(b.w)}x${Math.round(b.h)}`).join(', '));
}

/**
 * Ride the marked line, waiting for the group at each regroup point. Stops early when an incident starts,
 * or when `until` says so. Returns what happened on the way.
 */
export async function ride(p, check, plan, { until = null, watch = null } = {}) {
  const seen = { regroups: [], carving: 0, turns: new Map(), minGap: Infinity, capture: false, early: null };
  const deadline = Date.now() + (900 * 1000) / Math.min(SPEED, 1);
  let riding = false;
  for (;;) {
    const s = await p.state();
    if (s.phase !== 'tour') return { ...seen, state: s, stopped: s.phase };
    if (until && (await until(s))) return { ...seen, state: s, stopped: 'until' };
    if (Date.now() > deadline) throw new Error('The ride never finished');
    const t = s.tour;
    const count = t.headcount;
    if (!seen.early && t.route[t.route.length - 1].reached && count.atLodge + count.handedOff < count.total) seen.early = { in: count.atLodge + count.handedOff, of: count.total };
    const info = await p.info();
    const with_ = t.guests.filter((g) => g.status === 'with-group').map((g) => s.guests[g.id]);
    const moving = with_.filter((g) => g.state === 'skiing');
    for (const g of moving) {
      if (Math.abs(g.lean) > 0.15) seen.carving++;
      const last = seen.turns.get(g.id);
      const side = Math.sign(g.lean);
      if (side !== 0 && (!last || last.side !== side)) seen.turns.set(g.id, { side, n: (last?.n ?? 0) + 1 });
    }
    // Room between riders is judged on the first open descent, between the first two regroup points, with everyone under way.
    if (seen.regroups.length === 1 && t.order === 'follow' && moving.length === with_.length) for (let i = 0; i < moving.length; i++) for (let j = i + 1; j < moving.length; j++) seen.minGap = Math.min(seen.minGap, dist(moving[i].pos, moving[j].pos));
    if (watch) await watch(s, seen);
    // Once, with the Lead under way and nothing asking for attention: what the Riding HUD leaves of the screen.
    if (!seen.hud && s.player.mode === 'ski' && (s.player.ride?.speed ?? 0) > 55 && t.order === 'follow' && !t.alert && t.warnings.length === 0 && info.view === 'field') {
      seen.hud = true;
      await ridingHud(p, check);
    }
    // The group dropping in behind the Lead, in the chute.
    if (plan.captureDropIn && !seen.capture && s.player.pos.y > 760 && s.player.pos.y < 1250 && s.player.pos.x > 2330 && moving.length >= Math.min(4, with_.length)) {
      const lead = s.player;
      const behind = moving.filter((g) => (g.pos.x - lead.pos.x) * lead.facing.x + (g.pos.y - lead.pos.y) * lead.facing.y < 0).length;
      if (behind === moving.length) {
        seen.capture = true;
        await p.shot('group-drops-in', 'group-drops-in');
      }
    }
    const h = t.hold;
    // A line followed for the Lead gathers the group at the top of a climb and calls them on by itself: not a regroup point, and not this loop's to end.
    if (t.crest) {
      await sleep(110);
      continue;
    }
    if (t.order === 'hold' && h) {
      riding = false;
      if (h.gathered >= h.of) {
        const near = with_.filter((g) => dist(g.pos, h.pos) < 190).length;
        if (!seen.regroups.includes(h.name)) {
          seen.regroups.push(h.name);
          if (!t.route[t.route.length - 1].reached) check.ok(near === with_.length, `Regroup at ${h.name}: the group stops there instead of chasing on, all ${with_.length} in`, `${near} within reach of the point`);
          if (plan.regroupShot === h.name) await p.shot(`regroup-${h.name.toLowerCase().replace(/\s+/g, '-')}`);
          if (plan.switchAt === h.name) await switchViews(p, check, h.name);
        }
        const last = t.route[t.route.length - 1];
        if (last.reached) {
          await sleep(200);
          continue;
        }
        await stillLeading(p, () => p.follow());
      }
    } else if (!info.controls.riding && !riding) {
      const box = p.touch ? await p.box('[data-act="ride"]') : { disabled: false };
      if (box && !box.disabled) riding = await stillLeading(p, () => p.go());
    } else riding = info.controls.riding;
    await sleep(110);
  }
}

/**
 * The Riding HUD, with the Lead riding at speed: the readout and the group commands are on screen, every control is
 * inside the window, and nothing but snow is below the rider.
 */
async function ridingHud(p, check) {
  const s = await p.state();
  const me = await p.project(s.player.pos);
  const info = await p.info();
  const hud = await p.page.evaluate(() => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const shown = (el) => {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return r.width >= 1 && r.height >= 1 && style.visibility !== 'hidden' && style.display !== 'none' ? r : null;
    };
    const name = (el) => el.className.toString().split(' ')[0] || el.tagName.toLowerCase();
    // The middle third of the window, from just under the rider's line to the bottom edge.
    const box = { l: w * 0.32, r: w * 0.68, t: h * 0.45, b: h };
    const over = [];
    const outside = [];
    for (const el of document.querySelectorAll('#hud > div > *')) {
      // Passing messages and the arrows that point at markers are not panels.
      if (el.closest('.hud-edges, .hud-toasts, .hud-overlay')) continue;
      const r = shown(el);
      if (!r) continue;
      if (r.left < box.r && r.right > box.l && r.top < box.b && r.bottom > box.t) over.push(name(el));
      if (r.left < -1 || r.top < -1 || r.right > w + 1 || r.bottom > h + 1) outside.push(name(el));
    }
    const text = (sel) => {
      const el = document.querySelector(sel);
      return el && shown(el) ? (el.textContent ?? '').replace(/\s+/g, ' ').trim() : '';
    };
    const has = (sel) => Array.from(document.querySelectorAll(sel)).some((el) => shown(el));
    return {
      over,
      outside,
      read: { speed: text('#ride-speed'), snow: text('#ride-surface'), ground: text('#ride-terrain'), doing: text('#ride-turn') },
      commands: has('[data-act="tour-hold"]') && has('[data-act="tour-follow"]'),
      abilities: has('.abilities .ab') || has('[data-act="hud-show"]') || has('.qt--tools'),
      controls: has('[data-act="ride-controls"]'),
      all: has('[data-act="hud-toggle"]') || has('[data-act="hud-show"]'),
      top: has('.status') && has('.topbtns [data-act="view"]') && has('.topbtns [data-act="pause"]'),
    };
  });
  const r = hud.read;
  check.ok(/^\d+$/.test(r.speed) && r.snow !== '' && r.ground !== '' && r.doing !== '', 'Riding: the readout gives the speed, the snow, the ground and what the rider is doing', `${r.speed} km/h · ${r.snow} · ${r.ground} · ${r.doing}`);
  check.ok(hud.top && hud.commands && hud.abilities, 'Riding: mission status, Map, Pause, the group commands and a way to every ability are on screen');
  check.ok(hud.controls && hud.all, 'Riding: the riding controls and the whole HUD are one press away');
  check.ok(hud.outside.length === 0, 'Riding: no HUD control reaches past the edge of the window', hud.outside.join(', '));
  check.ok(await p.onCanvas(me), 'Riding: the Lead is not under the HUD', `at ${Math.round(me.x)},${Math.round(me.y)}`);
  if (!p.touch) {
    const play = info.controls.play;
    check.ok(hud.over.length === 0, 'Riding: nothing is docked over the snow below the rider, in the lower middle of the screen', hud.over.join(', '));
    // Whichever way downhill points on screen, the snow the Lead is about to ride is in view and not under a panel.
    const ahead = await p.project({ x: s.player.pos.x + s.player.facing.x * 240, y: s.player.pos.y + s.player.facing.y * 240 });
    check.ok(me.x > play.l && me.x < play.r && me.y > play.t && me.y < play.b && (await p.onCanvas(ahead)), 'Riding: the Lead is in the clear playfield, with the snow 240 m ahead of them in view', `Lead at ${Math.round(me.x)},${Math.round(me.y)}, ahead ${Math.round(ahead.x)},${Math.round(ahead.y)}, playfield ${Math.round(play.l)},${Math.round(play.t)} to ${Math.round(play.r)},${Math.round(play.b)}`);
  }
}

/**
 * Press a group command read off the screen a moment ago. If Moxie alerted in between, the command is no
 * longer offered: that is the game moving on, not a failure, and the ride loop sees the incident next time round.
 */
export async function stillLeading(p, press) {
  try {
    await press();
    return true;
  } catch (error) {
    if ((await p.state()).phase === 'tour') throw error;
    return false;
  }
}

/** Mid-tour, at a regroup point: over to the map and back. The group and the plan are untouched. */
async function switchViews(p, check, where) {
  const before = await p.state();
  const marks = await p.markers();
  await p.setView('ops');
  await sleep(200);
  const onMap = await p.markers();
  await p.openSheet();
  const roster = await p.texts('.panel .roster .guest');
  const mid = await p.state();
  check.ok(onMap.length === marks.length && onMap.every((m, i) => dist(m.world, marks[i].world) < 0.01 && m.visible), `At ${where}, the map shows the same markers at the same world coordinates`);
  check.ok(roster.length === before.tour.guests.length && roster.every((r) => /With the group/.test(r)), 'The map carries the roster: every guest with the group', `${roster.length} guests listed`);
  await p.shot('map-mid-tour');
  await p.setView('field');
  const after = await p.state();
  const still = after.guests.every((g, i) => dist(g.pos, before.guests[i].pos) < 60);
  check.ok(after.phase === 'tour' && mid.tour.order === 'hold' && after.tour.order === 'hold' && after.tour.hold?.name === where && still && after.tour.route.filter((r) => r.reached).length === before.tour.route.filter((r) => r.reached).length, 'Back in the field view the group is still gathered where it was: nothing reset');
  await p.dismissHint();
}

/** The last stretch: the lodge, the count, and the debrief. */
async function finish(p, check, plan, expect, ridden) {
  const page = p.page;
  const s = await p.until((x) => x.phase === 'debrief', { timeout: 900, every: 80, label: 'the final headcount' });
  // The Lead is at the lodge before the group is.
  const early = ridden?.early;
  check.ok(!!early, 'The Lead reaching Base Lodge does not end the tour: it waits for the count', early ? `${early.in} of ${early.of} accounted for when the Lead arrived` : 'never seen short');
  const h = s.tour.headcount;
  check.ok(h.atLodge + h.handedOff === h.total && h.separated === 0 && h.awaitingRescue === 0 && h.withGroup === 0, 'The tour ends only when every guest is accounted for', `${h.atLodge} at Base Lodge, ${h.handedOff} handed off, of ${h.total}`);
  check.ok(h.atLodge === expect.atLodge && h.handedOff === expect.handedOff, `Headcount: ${expect.atLodge} at Base Lodge and ${expect.handedOff} handed off at the Base Aid Station`);
  await page.waitForSelector('.overlay--debrief', { timeout: 8000 });
  const d = await page.evaluate(() => ({
    rows: Array.from(document.querySelectorAll('#debrief-headcount .guest')).map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()),
    text: document.querySelector('.overlay--debrief')?.textContent?.replace(/\s+/g, ' ') ?? '',
    headings: Array.from(document.querySelectorAll('.debrief__tour h2')).map((el) => el.textContent),
  }));
  check.ok(d.rows.length === plan.guests && d.rows.filter((r) => /At Base Lodge/.test(r)).length === expect.atLodge && d.rows.filter((r) => /Handed off/.test(r)).length === expect.handedOff, 'The debrief counts every guest by name', `${d.rows.length} rows`);
  check.ok(['Headcount', 'Guest experience', 'Route and regroup choices', 'Incidents'].every((x) => d.headings.includes(x)), 'It reports the headcount, the route and regroup choices, the incidents and the guest experience', d.headings.join(', '));
  check.ok(DISCLAIMER.test(d.text), 'The fictional-game disclaimer is on the debrief');
  check.ok(!/\b\d+:\d\d\b/.test(d.rows.join(' ')) && !/fastest|speed bonus/i.test(d.text), 'There is no stopwatch in the count and nothing is awarded for speed');
  await p.shot('debrief');
  return s;
}

export async function closing(session, check, plan) {
  const { page, player: p, errors, failedRequests } = session;
  const inputs = await page.evaluate(() => window.__inputs);
  if (plan.touch) check.ok(inputs.keys === 0 && inputs.mouse === 0 && inputs.touch > 0, 'The whole tour was played by touch: no key and no mouse reached the page', `${inputs.touch} touches`);
  check.ok(errors.length === 0 && failedRequests.length === 0, 'No console errors and no failed requests', [...errors, ...failedRequests].slice(0, 3).join(' | '));
  return p;
}

// --- scenarios ----------------------------------------------------------------------

/** A clean run: the plan made properly, every regroup point used, nobody lost. */
async function clean(browser, origin, plan, check) {
  check.name = plan.title;
  console.log(`\n${plan.title}`);
  const session = await open(browser, origin, { ...plan, check });
  const p = session.player;
  await board(p, check, plan);
  await planning(p, check, plan);
  await muster(p, check, plan);

  let heldMid = false;
  const result = await ride(p, check, plan, {
    watch: async (s) => {
      // Hold / Regroup between regroup points, on Cache Road: the group gathers where the Lead says.
      if (plan.midHold && !heldMid && s.tour.order === 'follow' && s.player.pos.y > 3600 && s.player.pos.y < 3900) {
        heldMid = true;
        await p.hold();
        const held = await p.until((x) => x.tour.order === 'hold' && x.tour.hold && x.tour.hold.gathered >= x.tour.hold.of, { timeout: 120, label: 'the group gathering on Cache Road' });
        const near = held.tour.guests.filter((g) => dist(held.guests[g.id].pos, held.tour.hold.pos) < 190).length;
        check.ok(near === held.tour.guests.length && dist(held.tour.hold.pos, held.player.pos) < 260, 'Hold / Regroup away from a marker gathers the group where the Lead is', `${near} of ${held.tour.guests.length} at ${held.tour.hold.name}`);
        await p.follow();
        const on = await p.until((x) => x.tour.order === 'follow', { timeout: 10, label: 'Follow Me' });
        check.ok(on.tour.order === 'follow', 'Follow Me sets them moving again');
      }
    },
  });
  check.ok(result.stopped === 'debrief' || result.state.tour.route[result.state.tour.route.length - 1].reached, 'The marked line rides all the way from Summit Station to Base Lodge');
  const wanted = result.state.tour.route.filter((r) => r.regroup).map((r) => r.name);
  check.ok(wanted.every((n) => result.regroups.includes(n)), 'The group gathered at every regroup point on the line', result.regroups.join(', '));
  const turns = [...result.turns.values()].map((t) => t.n);
  check.ok(result.carving > 40 && turns.length === plan.guests && Math.min(...turns) >= 6, 'The guests carve linked turns behind the Lead: nobody slides down as a marker', `fewest turns by one guest: ${Math.min(...turns)}`);
  check.ok(result.minGap > 6, 'They keep room between each other on the way down', `closest two riders came: ${Math.round(result.minGap)} m`);
  if (plan.captureDropIn) check.ok(result.capture, 'The group drops into Kestrel Chutes behind the Lead');
  const turn = result.regroups.indexOf('Cache Road turn');
  check.ok(turn >= 0 && result.regroups.indexOf('Tower Three') > turn && result.regroups.indexOf('Glades Gate') < turn, 'The way out is Glades Gate, the Cache Road turn, then Cache Road by Tower Three: the junction is its own stop');
  const s = await finish(p, check, plan, { atLodge: plan.guests, handedOff: 0 }, result);
  check.ok(s.tour.incidents.length === 0 && s.people.length === 0 && s.debrief.rank === 'Lead Guide', 'A well-guided run has no incident forced on it, and earns the best outcome', `${s.debrief.rank}, ${Math.round(s.debrief.total)}`);
  check.ok(/Clean run/.test(s.debrief.headline ?? (await p.text('#debrief-title')) ?? ''), 'The debrief calls it a clean run', (await p.text('#debrief-title')) ?? '');
  await closing(session, check, plan);
  await session.context.close();
  return { tag: plan.tag, check, debrief: s.debrief, captures: p.captures };
}

/** What both incident scenarios share: ride until Moxie says the group is not whole. */
async function untilAlert(p, check, plan) {
  let warned = null;
  const result = await ride(p, check, plan, {
    watch: async (s) => {
      const w = s.tour.warnings.find((x) => x.kind === 'missed-turn');
      if (w && !warned) {
        warned = { ...w, moxie: s.moxie.cue, status: s.tour.guests[w.guestId].status };
        const lines = await p.texts('.hintline--warn, .toast');
        warned.lines = lines.join(' | ');
        await p.shot('missed-turn-warning');
      }
    },
  });
  if (plan.openTurn) {
    check.ok(!!warned && warned.status === 'with-group', 'A guest missing the Cache Road turn is flagged while they are still with the group', warned?.text ?? 'no warning');
    check.ok(!!warned && /watch/i.test(warned.moxie) && new RegExp(warned.text.split(' ')[0]).test(warned.lines), 'Moxie stops at the rear to watch them and the HUD names the guest: there is time to call them back', warned ? `Moxie: ${warned.moxie}` : '');
  }
  return { result, warned };
}

export async function alertChecks(p, check, s, kind, holdNow = false) {
  const page = p.page;
  const t = s.tour;
  const names = t.alert.guestIds.map((id) => t.guests[id].name);
  check.ok(s.phase === 'incident' && t.alert.kind === kind && names.length >= 1, `Moxie's alert: ${kind === 'avalanche' ? 'the slope has released under the group' : 'the group is one short'}`, t.alert.text);
  // The guests give the Lead a few seconds for a word before they stop on their own. A Lead who is watching gives it at once.
  if (holdNow && !t.alert.held) await p.hold();
  await p.until(async () => (await page.evaluate(() => window.__powderhounds.patrolCamera))?.subject === 'moxie', { timeout: 10, every: 100, label: 'Moxie on the Patrol Camera' }).catch(() => {});
  const cam = await page.evaluate(() => window.__powderhounds.patrolCamera);
  const radio = s.radio.filter((m) => m.from === 'Moxie').map((m) => m.text);
  check.ok(radio.some((m) => names.some((n) => m.includes(n))), 'She says so on the radio, by name', radio[radio.length - 1] ?? '');
  check.ok(cam?.subject === 'moxie' && /alert/i.test(`${cam.caption} ${cam.file}`), 'The Patrol Camera cuts to Moxie alerting', cam ? `${cam.caption} (${cam.file})` : 'no camera');
  check.ok(s.moxie.state !== 'heel', 'She has broken formation: she is not at heel behind the group', s.moxie.cue);
  const missing = t.alert.guestIds.map((id) => s.guests[id]);
  const lastSeen = t.alert.guestIds.map((id) => t.guests[id].lastSeen);
  check.ok(missing.every((g, i) => g.state === 'away' && lastSeen[i] && dist(g.pos, lastSeen[i]) < 1), 'Nothing shows where the missing guest is: the game gives a last-seen place and no more');
  check.ok(t.alert.guestIds.every((id) => t.guests[id].status === 'separated') && t.headcount.separated === names.length, 'The roster marks them Separated', (await p.text('#tour-count')) ?? '');
  // Let the Patrol Camera finish its cut to Moxie before the picture is taken.
  await sleep(350);
  await p.shot('moxie-alert', 'moxie-alert');
  return names;
}

/** Hold the rest of the group somewhere they can wait. They stay there while the Lead is away. */
async function holdGroup(p, check) {
  let s = await p.state();
  if (!s.tour.alert.held) await p.hold();
  s = await p.until((x) => x.tour.alert?.held && x.tour.order === 'hold', { timeout: 10, label: 'group held' });
  // A regroup point the Lead has already been through, or, on a stretch with none in reach (the slow traverse up Cache Road), on the Lead.
  const hold = s.tour.hold;
  const atPoint = !!hold && s.tour.route.some((r) => r.regroup && r.reached && dist(r.pos, hold.pos) < 200);
  const onLead = !!hold && /^(on your position|where they stand)$/.test(hold.name) && s.tour.guests.filter((g) => g.status === 'with-group').every((g) => dist(s.guests[g.id].pos, hold.pos) < 420);
  check.ok(atPoint || onLead, 'Hold / Regroup holds the rest of the group somewhere they can reach: a regroup point, or where the Lead called it', hold?.name ?? '');
  await p.simWait(3);
  s = await p.state();
  const held = s.tour.guests.filter((g) => g.status === 'with-group').map((g) => ({ id: g.id, pos: { ...s.guests[g.id].pos } }));
  held.hold = hold ? { ...hold.pos } : null;
  return held;
}

export async function groupStayed(p, check, held) {
  const s = await p.state();
  const moved = held.map((h) => dist(s.guests[h.id].pos, h.pos));
  // Anyone who was still walking in to the place they were told to wait has finished doing that, and no more.
  const there = held.map((h) => (held.hold ? dist(s.guests[h.id].pos, held.hold) : Infinity));
  check.ok(moved.every((d, i) => d < 120 || there[i] < 190), 'The guests waiting did not carry on downhill while the Lead was away', `most anyone moved: ${Math.round(Math.max(0, ...moved))} m${held.hold ? `, furthest from the hold: ${Math.round(Math.max(0, ...there))} m` : ''}`);
}

/** Back to the waiting group, and on. */
async function backToGroup(p, check) {
  let s = await p.state();
  if (s.tour.hold) {
    await p.walkBack(s.tour.hold.pos, 70);
    await p.moveTo(s.tour.hold.pos, 50, 120);
  }
  await p.follow();
  s = await p.until((x) => x.phase === 'tour' && (x.tour.order === 'follow' || x.tour.hold?.gathered >= x.tour.hold?.of), { timeout: 30, label: 'the group moving again' });
  // Walked back up to them, the Lead may still be carrying their skis: riding the line clips back in where the hill runs down.
  check.ok(s.phase === 'tour' && (s.player.mode === 'ski' || !!s.player.hike), 'Back with the group, Follow Me takes the tour on down an open line', s.player.hike ? 'on foot, skis carried' : s.player.mode);
  await p.dismissHint();
}

/** A guest misses the Cache Road turn and is left to it: lost, found by Moxie, brought back by the Lead. */
async function missedTurn(browser, origin, plan, check) {
  check.name = plan.title;
  console.log(`\n${plan.title}`);
  const session = await open(browser, origin, { ...plan, check });
  const p = session.player;
  await board(p, check, plan);
  await planning(p, check, plan);
  await muster(p, check, plan);
  const { result } = await untilAlert(p, check, plan);
  let s = result.state;
  check.ok(result.stopped === 'incident', 'Left alone, the guest is not counted in silence: the tour stops for them');
  const names = await alertChecks(p, check, s, 'missing');
  const held = await holdGroup(p, check);
  const guest = s.tour.guests[s.tour.alert.guestIds[0]];

  // Go back to where they were last seen. Moxie narrows it down.
  await p.walkBack(guest.lastSeen, 70);
  s = await p.until((x) => x.tour.guests[guest.id].status === 'located', { timeout: 240, label: 'Moxie locating the lost guest' });
  const marker = s.search.markers.find((m) => m.kind === 'alert');
  check.ok(!!marker && s.guests[guest.id].state === 'away', 'Moxie narrows it to an area and alerts there: still no dot on the guest', s.moxie.cue);
  check.ok(s.tour.guests[guest.id].status === 'located' && /Located/i.test(s.tour.guests[guest.id].line), 'The roster moves them from Separated to Located', s.tour.guests[guest.id].line);
  await p.shot('lost-guest-located');
  // Walk in on her alert: someone standing on the snow is seen before any probe is needed.
  const seenThem = (x) => x.tour.guests[guest.id].incident === 'lost' && x.guests[guest.id].state !== 'away';
  await p.moveTo(marker.center, 12, 120, seenThem);
  s = await p.until(seenThem, { timeout: 30, label: 'the Lead seeing the lost guest' });
  check.ok(dist(s.guests[guest.id].pos, guest.lastSeen) > 60, 'They are found where they went, not where they were last seen', `${Math.round(dist(s.guests[guest.id].pos, guest.lastSeen))} m away`);
  await p.moveTo(s.guests[guest.id].pos, 36, 120);
  const offer = await p.until(async () => (await p.action())?.ok, { timeout: 20, every: 150, label: 'the bring-back prompt' }).then(() => p.action());
  check.ok(/Bring .* back|Bring Back/i.test(offer?.label ?? ''), 'An uninjured lost guest is simply brought back: no rescue kit, no sled', offer?.label ?? '');
  await p.interact();
  s = await p.until((x) => x.tour.guests[guest.id].status === 'with-group' && x.phase === 'tour', { timeout: 20, label: 'the guest rejoining' });
  check.ok(s.tour.guests[guest.id].incident === 'lost' && s.people.every((x) => x.status === 'rescued'), `${names[0]} is back with the Lead and the incident is closed`);
  await groupStayed(p, check, held);
  await backToGroup(p, check);
  const rest = await ride(p, check, plan);
  check.ok(rest.stopped === 'debrief' || rest.state.tour.route[rest.state.tour.route.length - 1].reached, 'The tour goes on down Cache Road to Base Lodge');
  const done = await finish(p, check, plan, { atLodge: plan.guests, handedOff: 0 }, rest);
  const row = (await p.texts('#debrief-headcount .guest')).find((r) => r.includes(names[0])) ?? '';
  check.ok(/found and brought back/i.test(row) && done.debrief.tour.incidents.length === 1, 'The debrief records the guest who missed the turn as found and brought back', row);
  check.ok(done.debrief.rank !== 'Lead Guide', 'Getting them back earns credit, and it is still not the best outcome: that is a clean run', `${done.debrief.rank}, ${Math.round(done.debrief.total)}`);
  await closing(session, check, plan);
  await session.context.close();
  return { tag: plan.tag, check, debrief: done.debrief, captures: p.captures };
}

/** Stabilise whoever is on the snow in front of the Lead: three presses, as on a patrol shift. */
export async function stabilise(p, s) {
  const id = s.patient.personId;
  await p.moveTo(s.patient.pos, 26, 60, async () => /stabil/i.test((await p.action())?.label ?? ''));
  return p.until(
    async (x) => {
      if (x.people[id].status === 'rescued' || x.patient?.stabilized) return true;
      if (!x.player.channel && (await p.action())?.ok) await p.interact().catch(() => {});
      return false;
    },
    { timeout: 60, every: 150, label: 'stabilised' },
  );
}

/** Ines and the snowcat, called from the same tool as on a patrol shift. */
export async function callCat(p, check) {
  await p.tool('snowcat');
  const s = await p.until((x) => x.cat.state !== 'parked', { timeout: 10, label: 'snowcat called' });
  check.ok(/Ines|Rolling|Waiting|Driving/i.test(s.cat.status), 'Ines and the snowcat are on call for the transport, as on patrol', s.cat.status);
  return s;
}

/** Tomas arrives with the sled and takes the patient: the handoff the Lead does not do alone. */
async function handover(p, check, plan, names) {
  const page = p.page;
  let s = await p.state();
  if (plan.snowcat === 'call' && s.cat.state === 'parked') s = await callCat(p, check);
  const waiting = s.tour.guests.filter((g) => g.status === 'awaiting-rescue').map((g) => g.name);
  check.ok(waiting.length === names.length, `The roster has ${waiting.length === 1 ? 'the patient' : 'the patients'} Awaiting rescue`, waiting.join(', '));
  if (s.patient) await p.moveTo(s.patient.pos, 30, 60);
  const early = await p.action();
  if (early && !early.ok) check.ok(/Tomas/.test(early.label), 'Until Tomas arrives the handover is offered and held back, with the reason', early.label);
  await p.until(async () => (await p.action())?.ok && /Hand .* over|Hand Over/i.test((await p.action())?.label ?? ''), { timeout: 400, every: 200, label: 'Tomas on scene with the sled' });
  s = await p.state();
  check.ok(s.tomas.state === 'on-scene' && dist(s.tomas.pos, s.player.pos) < 160, 'Tomas reaches the scene with the sled', s.tomas.status);
  await p.shot('tomas-on-scene');
  await p.interact();
  s = await p.until((x) => !!x.tour.transport && x.phase === 'tour', { timeout: 20, label: 'the handover' });
  check.ok(s.tour.transport.carrier === 'sled' && s.tomas.state === 'transport' && s.tour.transport.names.length === names.length, 'The Lead hands over to Tomas, who takes the sled for the Base Aid Station', s.tomas.status);
  check.ok(s.player.mode === 'ski' && s.tour.guests.filter((g) => g.status === 'awaiting-rescue').length === names.length, 'The Lead is free to go back to the group, and the patient is not counted until the aid station has them');
  const cam = await page.evaluate(() => window.__powderhounds.patrolCamera);
  check.note(`Patrol Camera after the handover: ${cam?.caption ?? 'none'}`);
  await p.shot('tomas-handoff', plan.captureHandoff ? 'tomas-handoff' : null);
}

/** The tree wells below the turn are left off the plan and nobody is stopped at the turn: a tree-well rescue. */
async function treeWell(browser, origin, plan, check) {
  check.name = plan.title;
  console.log(`\n${plan.title}`);
  const session = await open(browser, origin, { ...plan, check });
  const p = session.player;
  await board(p, check, plan);
  await planning(p, check, plan);
  await muster(p, check, plan);
  const { result } = await untilAlert(p, check, plan);
  let s = result.state;
  check.ok(result.stopped === 'incident', 'With the tree wells unmarked and no stop at the turn, a guest goes past it and does not come back');
  const names = await alertChecks(p, check, s, 'missing');
  const held = await holdGroup(p, check);
  const guest = s.tour.guests[s.tour.alert.guestIds[0]];
  const statuses = [guest.status];
  const track = (x) => {
    const now = x.tour.guests[guest.id].status;
    if (statuses[statuses.length - 1] !== now) statuses.push(now);
  };

  await p.walkBack(guest.lastSeen, 70);
  s = await p.until(
    (x) => {
      track(x);
      return x.search.markers.some((m) => m.kind === 'alert') || !!x.patient;
    },
    { timeout: 300, label: "Moxie's find" },
  );
  const marker = s.search.markers.find((m) => m.kind === 'alert');
  check.ok(!!marker && s.people.some((x) => x.status === 'located'), 'Moxie works the trees and alerts on the spot: located, not yet rescued', s.moxie.cue);
  await p.shot('moxie-find');
  if (!s.patient) {
    // Under the snow at the foot of a tree: nothing to see from the lane. The beacon is what the probe hears.
    await p.moveTo(marker.center, 12, 120);
    check.ok(s.guests[guest.id].state === 'away', 'Nothing shows on the snow: a guest in a tree well is found with the beacon tools, not by eye');
    const struck = await p.homeIn();
    track(await p.state());
    check.ok(struck, 'The Echo Probe strikes on their beacon inside her alert area');
    if (plan.snowcat === 'call') {
      const cat = await callCat(p, check);
      check.ok(cat.facts.cat.calledAt !== null && !cat.patient, 'The snowcat can be called on the confirmed strike, before the digging is done');
    }
    s = await p.holdInteract(
      (x) => {
        track(x);
        return !!x.patient;
      },
      { timeout: 90, every: 100, label: 'digging out the tree well' },
    );
  }
  check.ok(!!s.patient && s.tour.guests[guest.id].incident === 'tree-well', `Holding ${p.touch ? 'the action button' : 'E'} digs the guest out of the tree well`, s.patient?.condition ?? '');
  s = await stabilise(p, s);
  track(s);
  check.ok(s.people.every((x) => x.status === 'rescued'), 'The Lead stabilises them with the existing rescue interaction');
  await handover(p, check, plan, names);
  await groupStayed(p, check, held);
  await backToGroup(p, check);
  const rest = await ride(p, check, plan, { watch: async (x) => track(x) });
  check.ok(rest.stopped === 'debrief' || rest.state.tour.route[rest.state.tour.route.length - 1].reached, 'After the rescue the tour carries on down the open line: no closed terrain needed to finish');
  const done = await finish(p, check, plan, { atLodge: plan.guests - 1, handedOff: 1 }, rest);
  track(done);
  check.ok(statuses.join(' > ') === 'separated > located > awaiting-rescue > handed-off', 'The guest is tracked through every state: separated, located, awaiting rescue, handed off', statuses.join(' > '));
  const tr = done.tour.transport;
  check.ok(tr.carrier === 'delivered' && dist(tr.pos, AID) < 5, `The handoff is completed at the Base Aid Station${plan.snowcat ? ' by snowcat' : " by Tomas's sled"}`, `${done.facts.evacMode}`);
  if (plan.snowcat) check.ok(done.facts.evacMode === 'snowcat' && !!done.facts.cat.loadedWhere, 'Tomas met Ines on the way and the snowcat carried the patient down', done.facts.cat.loadedWhere ?? '');
  const row = (await p.texts('#debrief-headcount .guest')).find((r) => r.includes(names[0])) ?? '';
  check.ok(/Handed off/.test(row) && done.debrief.rank !== 'Lead Guide', 'The debrief counts them as handed off: credit for getting them back, none for the incident', `${row} · ${done.debrief.rank}`);
  await closing(session, check, plan);
  await session.context.close();
  return { tag: plan.tag, check, debrief: done.debrief, captures: p.captures };
}

/** Kestrel Chutes opened against what the recheck said, on a loaded morning: more than one guest caught. */
async function avalanche(browser, origin, plan, check) {
  check.name = plan.title;
  console.log(`\n${plan.title}`);
  const session = await open(browser, origin, { ...plan, check });
  const p = session.player;
  const page = p.page;
  await board(p, check, plan);
  await planning(p, check, plan);
  await muster(p, check, plan);
  const result = await ride(p, check, plan);
  let s = result.state;
  check.ok(result.stopped === 'incident' && s.tour.alert?.kind === 'avalanche' && s.zones['kestrel-chutes'].released === 'natural', 'Opened on a loaded recheck with no cannon shot, Kestrel Chutes releases under the group', s.tour.alert?.text ?? '');
  const caught = s.tour.alert.guestIds.length;
  check.ok(caught > 1 && s.people.length === caught, 'More than one guest is caught', `${caught} caught, ${s.people.length} to find`);
  const names = await alertChecks(p, check, s, 'avalanche', true);
  check.ok(s.zones['kestrel-chutes'].status === 'closed', 'The sector closes behind the slide');
  const held = await holdGroup(p, check);
  const debris = s.zones['kestrel-chutes'] && (await p.state()).debris.find((d) => d.zoneId === 'kestrel-chutes').polygon;
  s = await p.state();
  check.ok(!inside(s.tour.hold.pos, debris) && s.tour.guests.filter((g) => g.status === 'with-group').every((g) => !inside(s.guests[g.id].pos, debris)), 'That regroup point is above the debris: nobody waiting is standing on it', s.tour.hold.name);
  const progress = () => page.evaluate(() => document.getElementById('rescue-progress')?.textContent ?? null);

  let resumes = 0;
  for (let n = 0; n < caught; n++) {
    s = await p.until((x) => x.search.markers.some((m) => m.kind === 'alert' && x.people[m.personId]?.status === 'located') || !!x.patient, { timeout: 300, every: 100, label: `Moxie's alert on person ${n + 1}` });
    const marker = s.search.markers.find((m) => m.kind === 'alert' && s.people[m.personId]?.status === 'located');
    if (n > 0) {
      resumes = s.facts.moxieResumes;
      check.ok(resumes >= n, `With ${caught - n} still missing, Moxie ranges out again without being sent`, `${resumes} resumes`);
    }
    if (!s.patient) {
      await p.moveTo(marker.center, 12, 120);
      const struck = await p.homeIn();
      check.ok(struck, `The Echo Probe confirms the strike on person ${n + 1}: the beacon is what it hears`);
      s = await p.holdInteract((x) => !!x.patient, { timeout: 90, every: 100, label: 'excavation' });
      check.ok(!!s.patient, `Holding ${p.touch ? 'the action button' : 'E'} digs them out`, s.patient.condition);
    }
    const id = s.patient.personId;
    s = await stabilise(p, s);
    s = await p.until((x) => x.people[id].status === 'rescued', { timeout: 20, label: 'rescue counted' });
    const count = s.people.filter((x) => x.status === 'rescued').length;
    check.ok(count === n + 1, `Rescue ${n + 1} of ${caught} counted, one at a time`, (await progress()) ?? `${count} rescued`);
    if (n < caught - 1) check.ok(s.phase === 'incident' && s.tour.guests.some((g) => g.status === 'separated' || g.status === 'located'), 'The incident stays open while anyone is still under the snow');
    await p.shot(`rescued-${n + 1}`);
  }
  check.ok(s.facts.rescues.length === caught, 'The existing multi-person rescue flow ran for each of them', `${s.facts.rescues.length} rescues`);
  await handover(p, check, plan, names);
  await groupStayed(p, check, held);
  s = await p.state();
  const ahead = s.tour.route.filter((r) => !r.reached);
  check.ok(s.tour.check.ok && ahead.every((r) => !inside(r.pos, debris)) && ahead.some((r) => r.name === 'Below the west chute'), 'The marked line has moved to the exit patrol flagged down the west chute: nothing ahead is on the debris', ahead.slice(0, 5).map((r) => r.name).join(' > '));
  const said = s.radio.filter((m) => m.from === 'Tomas').map((m) => m.text).find((m) => /debris/.test(m)) ?? '';
  check.ok(/flagged the way out/.test(said), 'Tomas says so on the radio', said);
  if (inside(s.player.pos, debris)) {
    const refused = await p.page.evaluate(() => document.querySelector('[data-act="tour-follow"]')?.getAttribute('aria-label') ?? '');
    check.ok(/debris/.test(refused ?? ''), 'Follow Me is held back while the Lead is standing on the debris, with the reason', refused ?? 'allowed');
  }
  await p.shot('flagged-exit');
  await backToGroup(p, check);
  let crossed = 0;
  const rest = await ride(p, check, plan, {
    watch: async (x) => {
      if (x.phase === 'tour' && x.guests.some((g) => g.state !== 'away' && inside(g.pos, debris))) crossed++;
    },
  });
  s = rest.state;
  check.ok(rest.stopped === 'debrief' || s.tour.route[s.tour.route.length - 1].reached, 'The rest of the group is led out to Base Lodge');
  check.ok(crossed === 0 && s.tour.stats.closedSeconds === 0, 'Nobody is taken across the debris or into another closed sector to finish', `${s.tour.stats.closedSeconds.toFixed(1)} s in closed terrain`);
  const done = await finish(p, check, plan, { atLodge: plan.guests - caught, handedOff: caught }, rest);
  check.ok(/Held at .* while you went back for/.test(done.debrief.tour.regroups.join(' ')), 'The debrief records where the group was held while the Lead went back', done.debrief.tour.regroups[done.debrief.tour.regroups.length - 1]);
  check.ok(!/content|again tomorrow/.test(done.debrief.tour.experience), 'The guest experience summary does not pretend it was a good day', done.debrief.tour.experience);
  check.ok(/released under the group/.test(done.debrief.tour.incidents.join(' ')) && /Test Kestrel Chutes/.test(done.debrief.suggestion.title), 'The debrief names the avalanche and says what to do next time: test the slope first', done.debrief.suggestion.title);
  check.ok(done.debrief.rank !== 'Lead Guide', 'A rare avalanche is never the best outcome, whatever the rescue', `${done.debrief.rank}, ${Math.round(done.debrief.total)}`);
  await closing(session, check, plan);
  await session.context.close();
  return { tag: plan.tag, check, debrief: done.debrief, captures: p.captures };
}

/** A guest who misses the turn is called back in time: one command, no incident. */
async function calledBack(browser, origin, plan, check) {
  check.name = plan.title;
  console.log(`\n${plan.title}`);
  const session = await open(browser, origin, { ...plan, check });
  const p = session.player;
  await board(p, check, plan);
  await planning(p, check, plan);
  await muster(p, check, plan);
  let called = null;
  const result = await ride(p, check, plan, {
    watch: async (s) => {
      const w = s.tour.warnings.find((x) => x.kind === 'missed-turn');
      if (!w || called) return;
      called = { name: s.tour.guests[w.guestId].name, id: w.guestId };
      await p.shot('missed-turn-warning');
      await p.hold();
      const after = await p.until((x) => !x.tour.warnings.some((y) => y.kind === 'missed-turn'), { timeout: 10, label: 'the call back' });
      check.ok(after.tour.stats.callBacks >= 1 && after.tour.guests[w.guestId].status === 'with-group' && after.phase === 'tour', `One Hold / Regroup calls ${called.name} back before the turn is lost`, after.tour.guests[w.guestId].line);
    },
  });
  check.ok(!!called, 'With no stop at the Cache Road turn, the guest who follows least closely misses it');
  check.ok(result.stopped === 'debrief' || result.state.tour.route[result.state.tour.route.length - 1].reached, 'The tour goes on to Base Lodge');
  const done = await finish(p, check, plan, { atLodge: plan.guests, handedOff: 0 }, result);
  check.ok(done.tour.incidents.length === 0 && done.people.length === 0, 'Called back in time, it never becomes an incident', `${done.debrief.rank}, ${Math.round(done.debrief.total)}`);
  await closing(session, check, plan);
  await session.context.close();
  return { tag: plan.tag, check, debrief: done.debrief, captures: p.captures };
}

const DESKTOP = { width: 1440, height: 900, touch: false };
const PHONE = { width: 390, height: 844, touch: true };
const ALL = ['east-pocket', 'chute-rib', 'glade-wells'];

const SCENARIOS = {
  clean: (b, o, c) => clean(b, o, { ...DESKTOP, tag: 'clean', title: 'Clean run on a desktop: KESTREL-TOUR-0601, seven guests, mouse and keyboard', seed: TOUR_SEED, guests: 7, mark: ALL, edit: true, kestrel: 'cannon', captureRoute: true, captureDropIn: true, switchAt: 'Timberline Cache', midHold: true, regroupShot: 'Kestrel runout' }, c),
  'clean-phone': (b, o, c) => clean(b, o, { ...PHONE, tag: 'clean-phone', title: 'Clean run on a phone (390 x 844), touch only: KESTREL-TOUR-0601', seed: TOUR_SEED, guests: 7, mark: ALL, edit: true, kestrel: 'cannon', captureDropIn: true, switchAt: 'Glades Gate', midHold: true, regroupShot: 'Cache Road turn' }, c),
  'missed-turn': (b, o, c) => missedTurn(b, o, { ...PHONE, tag: 'missed-turn', title: 'A guest misses the Cache Road turn, on a phone, touch only: lost, found by Moxie, brought back', seed: TOUR_SEED, guests: 7, mark: ALL, openTurn: true, kestrel: 'cannon' }, c),
  'called-back': (b, o, c) => calledBack(b, o, { ...DESKTOP, tag: 'called-back', title: 'A guest misses the Cache Road turn and is called back in time, on a desktop', seed: TOUR_SEED, guests: 7, mark: ALL, openTurn: true, kestrel: 'cannon' }, c),
  'tree-well': (b, o, c) => treeWell(b, o, { ...DESKTOP, tag: 'tree-well', title: 'Tree-well rescue on a desktop: Moxie locates, the Lead stabilises, Tomas takes the sled to the Base Aid Station', seed: TOUR_SEED, guests: 7, mark: ['east-pocket', 'chute-rib'], openTurn: true, kestrel: 'cannon', captureHandoff: true }, c),
  'tree-well-phone': (b, o, c) => treeWell(b, o, { ...PHONE, tag: 'tree-well-phone', title: 'Tree-well rescue on a phone, touch only, with Ines and the snowcat called for the transport', seed: TOUR_SEED, guests: 7, mark: ['east-pocket', 'chute-rib'], openTurn: true, kestrel: 'cannon', snowcat: 'call' }, c),
  avalanche: (b, o, c) => avalanche(b, o, { ...DESKTOP, tag: 'avalanche', title: 'Avalanche with more than one guest caught, on a desktop: KESTREL-TOUR-LOADED opened against the recheck', seed: LOADED_SEED, guests: 6, mark: ALL, kestrel: 'recheck-only' }, c),
  five: (b, o, c) => clean(b, o, { ...PHONE, tag: 'five', title: 'A group of five on a phone, touch only: KESTREL-TOUR-FIVE by the Homeward bypass, Kestrel Chutes left closed', seed: FIVE_SEED, fixture: 'tour-five', guests: 5, mark: [], reroute: 'homeward', remark: ALL, kestrel: 'none' }, c),
  ten: (b, o, c) => clean(b, o, { ...DESKTOP, tag: 'ten', title: 'A group of ten on a desktop: KESTREL-TOUR-TEN down the main chute', seed: TEN_SEED, fixture: 'tour-ten', guests: 10, mark: ALL, kestrel: 'cannon', regroupShot: 'Kestrel entrance' }, c),
};

async function main() {
  await mkdir(outDir, { recursive: true });
  let origin = arg('url', null);
  let server = null;
  if (origin) origin = origin.replace(/\/powderhounds\/?$/, '');
  else {
    if (!existsSync(join(repoRoot, 'powderhounds', 'index.html'))) throw new Error('No build at ../powderhounds/. Run `npm run build` first.');
    ({ server, origin } = await serveRepo());
  }
  console.log(`PowderHounds guided tour check against ${origin}/powderhounds/ at ${SPEED}x`);
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

  const want = ONLY ? ONLY.split(',') : Object.keys(SCENARIOS);
  const results = [];
  for (const tag of want) {
    if (!SCENARIOS[tag]) throw new Error(`No scenario called ${tag}. There are: ${Object.keys(SCENARIOS).join(', ')}`);
    const check = new Check(tag);
    // Pictures from an earlier run of this scenario would otherwise sit beside the new ones under other numbers.
    for (const old of await readdir(outDir)) if (new RegExp(`^tour-${tag}-\\d+-`).test(old)) await rm(join(outDir, old));
    try {
      results.push(await SCENARIOS[tag](browser, origin, check));
    } catch (error) {
      check.ok(false, `${tag} ran to the end`, error instanceof Error ? error.message : String(error));
      results.push({ tag, check, debrief: null, captures: [] });
    }
  }
  await browser.close();
  server?.close();

  if (CAPTURES) {
    await mkdir(CAPTURES, { recursive: true });
    for (const r of results) for (const c of r.captures) await copyFile(c.file, join(CAPTURES, `${c.as}${r.tag.endsWith('phone') || ['missed-turn', 'five'].includes(r.tag) ? '-phone' : ''}-${r.tag}.png`));
  }
  const all = results.map((r) => r.check);
  const failed = all.flatMap((c) => c.failed.map((f) => `${c.name}: ${f.label}${f.detail ? ` (${f.detail})` : ''}`));
  const total = all.reduce((n, c) => n + c.results.length, 0);
  await writeFile(join(outDir, 'tour-summary.json'), JSON.stringify({ speed: SPEED, origin, scenarios: results.map((r) => ({ tag: r.tag, passed: r.check.results.filter((x) => x.pass).length, failed: r.check.failed.length, total: r.check.results.length, score: r.debrief ? Math.round(r.debrief.total) : null, rank: r.debrief?.rank ?? null, captures: r.captures.map((c) => basename(c.file)) })), failed }, null, 2));
  console.log(`\n${total - failed.length} of ${total} guided tour checks passed.`);
  if (failed.length) {
    console.log('Failed:');
    for (const f of failed) console.log(`  - ${f}`);
    process.exit(1);
  }
}

// The harness above is shared with hourglass-check.mjs. The Kestrel scenarios only run when this file is the one started.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
