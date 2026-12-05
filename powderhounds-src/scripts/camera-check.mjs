#!/usr/bin/env node
// Patrol Camera browser check. Plays both shifts in headless Chrome against the production
// build and checks the camera panel the way a player meets it: with a mouse, with the
// keyboard, and with fingers on a phone, in the operations map and in the field view.
//
// Usage:
//   node scripts/camera-check.mjs                 serves ../ (the repo root) itself
//   node scripts/camera-check.mjs --url http://127.0.0.1:8080
//   node scripts/camera-check.mjs --only desktop,phone,sizes,missing
//   node scripts/camera-check.mjs --seed CLEARING-0907
//   node scripts/camera-check.mjs --shots /some/dir   also writes the two reference screenshots there:
//                                                     a desktop with Moxie searching, a phone with the drone up
//
// The script reads game state through window.__powderhounds (state, patrolCamera, project).
// It never writes state: everything is done with pointer, key and touch events.

import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { withMap } from './map-mode.mjs';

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
const SHOTS = arg('shots', null);
const CHROME = process.env.CHROME ?? '/usr/local/bin/google-chrome';
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';

const SEEDS = ['STORMLINE-0412', 'CLEARING-0907'];
const RUN_SEEDS = SEEDS.filter((seed) => !arg('seed', null) || arg('seed', null) === seed);
const PLACES = {
  'north-bowl': { x: 1180, y: 1080 },
  hourglass: { x: 400, y: 1010 },
  'hourglass-toe': { x: 640, y: 2250 },
};
const TOE_ENTRY = [
  { x: 640, y: 2250 },
  { x: 560, y: 2185 },
  { x: 500, y: 2080 },
];
const STAGE_WORDS = { launching: /^Launching from /, 'en-route': /^En route to /, scanning: /^Scanning .*: \d+% covered$/, returning: /^Returning to /, landed: /^Landed at / };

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

/** Fingers on the glass, sent as real touch events. */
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
  async drag(from, to, { steps = 8, pause = 16, settle = 60 } = {}) {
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
  constructor(page, cdp, touch) {
    this.page = page;
    this.touch = touch ? new Fingers(cdp) : null;
  }

  state() {
    return this.page.evaluate(() => window.__powderhounds.state);
  }
  info() {
    return this.page.evaluate(() => ({ view: window.__powderhounds.view, camera: window.__powderhounds.camera, controls: window.__powderhounds.controls, map: window.__powderhounds.map, w: window.innerWidth, h: window.innerHeight }));
  }
  project(pos) {
    return this.page.evaluate((p) => window.__powderhounds.project(p), pos);
  }
  /** What the Patrol Camera is showing, from the director and from the elements on screen. */
  cam() {
    return this.page.evaluate(() => {
      const c = window.__powderhounds.patrolCamera;
      const slot = document.querySelector('.hud-camera');
      const text = (sel) => slot.querySelector(sel)?.textContent ?? '';
      const on = slot.querySelector('.cam__img.is-on');
      const missing = slot.querySelector('.cam__photo').classList.contains('is-missing');
      return {
        ...c,
        name: text('.cam__name'),
        status: text('.cam__status'),
        tag: text('.cam__tag'),
        // The build fingerprints each photo: lead-standby-drelGm2W.webp is lead-standby.webp.
        shown: on && !missing ? decodeURIComponent(on.currentSrc || on.src).split('/').pop().replace(/-[\w-]{8}\.webp$/, '.webp') : null,
        loaded: !!on && on.complete && on.naturalWidth > 0,
        fallback: missing,
      };
    });
  }
  async waitCam(want, label, timeout = 6000) {
    try {
      await this.page.waitForFunction(
        (w) => {
          const c = window.__powderhounds.patrolCamera;
          return !!c && Object.entries(w).every(([k, v]) => c[k] === v);
        },
        want,
        { timeout, polling: 30 },
      );
    } catch {
      throw new Error(`Patrol Camera never showed ${label}: it shows ${JSON.stringify(await this.page.evaluate(() => window.__powderhounds.patrolCamera))}`);
    }
    return this.cam();
  }
  /** Wait for the photo on screen to be the one the director asked for. */
  async waitPhoto(file) {
    await this.page.waitForFunction(
      (f) => {
        const on = document.querySelector('.hud-camera .cam__img.is-on');
        return !!on && on.complete && on.naturalWidth > 0 && (on.currentSrc || on.src).includes(f.replace('.webp', ''));
      },
      file,
      { timeout: 8000, polling: 30 },
    );
  }

  async until(test, { timeout = 60, every = 100, label = 'condition' } = {}) {
    const deadline = Date.now() + (timeout * 1000) / Math.min(SPEED, 1);
    for (;;) {
      const s = await this.state();
      if (await test(s)) return s;
      if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
      await sleep(every);
    }
  }

  /** Rectangles of the camera's parts that are on screen, and of every other control, in CSS pixels. */
  layout() {
    return this.page.evaluate(() => {
      const box = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (r.width < 1 || r.height < 1 || style.visibility === 'hidden' || style.display === 'none') return null;
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      };
      const slot = document.querySelector('.hud-camera');
      const cam = slot.hidden ? [] : [box(slot.querySelector('.cam__card')), box(slot.querySelector('.cam__sheet'))].filter(Boolean);
      const others = [];
      for (const el of document.querySelectorAll('#hud [data-act], #hud .stick, #hud .member, #hud .radio, #hud .maptools, #hud .legend, #hud .abilities, #hud .prompt, #hud .hud-deck > *, #hud .hud-right > *, #hud .hud-top > *')) {
        if (slot.contains(el)) continue;
        const b = box(el);
        if (!b) continue;
        const name = el.dataset.act ? `${el.dataset.act}${el.dataset.id ? `:${el.dataset.id}` : ''}` : el.className.toString().split(' ')[0];
        others.push({ name, ...b });
      }
      return {
        cam,
        others,
        party: box(document.querySelector('.party')),
        lastMember: box(Array.from(document.querySelectorAll('.party .member')).pop()),
        radio: box(document.querySelector('#hud .radio')),
        maptools: box(document.querySelector('#hud .maptools')),
        w: window.innerWidth,
        h: window.innerHeight,
      };
    });
  }

  /** Every control a finger can press, as scripts/touch-check.mjs lists them. */
  targets() {
    return this.page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('#hud [data-act], #hud .stick')) {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        if (r.bottom < 0 || r.top > window.innerHeight || r.right < 0 || r.left > window.innerWidth) continue;
        const name = el.classList.contains('stick') ? 'stick' : `${el.dataset.act}${el.dataset.id ? `:${el.dataset.id}` : ''}${el.dataset.action ? `:${el.dataset.action}` : ''}${el.dataset.dir ? `:${el.dataset.dir}` : ''}`;
        let l = r.left;
        let t = r.top;
        let rt = r.right;
        let b = r.bottom;
        for (let up = el.parentElement; up && up.id !== 'hud'; up = up.parentElement) {
          const flow = getComputedStyle(up).overflowY;
          if (flow !== 'auto' && flow !== 'scroll') continue;
          const c = up.getBoundingClientRect();
          l = Math.max(l, c.left);
          t = Math.max(t, c.top);
          rt = Math.min(rt, c.right);
          b = Math.min(b, c.bottom);
        }
        if (rt - l < 1 || b - t < 1) continue;
        out.push({ name, x: l, y: t, w: rt - l, h: b - t, fullW: r.width, fullH: r.height });
      }
      return out;
    });
  }

  onCanvas(point) {
    return this.page.evaluate(({ x, y }) => x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight && document.elementFromPoint(x, y)?.tagName === 'CANVAS', point);
  }
  async settle(pos) {
    const software = (await this.info()).map.software;
    if (software) await sleep(1200);
    let p = await this.project(pos);
    for (let i = 0; i < 40; i++) {
      await sleep(software ? 260 : 70);
      const next = await this.project(pos);
      const moved = Math.hypot(next.x - p.x, next.y - p.y);
      p = next;
      if (moved < 0.5) break;
    }
    return p;
  }
  box(selector) {
    return this.page.evaluate((sel) => {
      for (const el of document.querySelectorAll(sel)) {
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        return { x: r.left, y: r.top, w: r.width, h: r.height, text: (el.textContent ?? '').replace(/\s+/g, ' ').trim() };
      }
      return null;
    }, selector);
  }
  async visible(selector) {
    return (await this.box(selector)) !== null;
  }
  toasts() {
    return this.page.evaluate(() => Array.from(document.querySelectorAll('.toast')).map((t) => t.textContent));
  }

  /** Press a control once: one click with a mouse, one tap with a finger. */
  async press(selector) {
    if (!this.touch) {
      await this.page.click(selector, { timeout: 8000, force: true });
      return;
    }
    // A control inside a scrolling sheet is brought into it first, as a finger would scroll to it.
    await this.page.evaluate((sel) => {
      const el = Array.from(document.querySelectorAll(sel)).find((e) => e.getBoundingClientRect().width > 0);
      el?.scrollIntoView({ block: 'nearest' });
    }, selector);
    await sleep(120);
    const b = await this.box(selector);
    if (!b) throw new Error(`Nothing to tap: ${selector}`);
    const point = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
    const hit = await this.page.evaluate(({ x, y, sel }) => !!document.elementFromPoint(x, y)?.closest(sel), { ...point, sel: selector });
    if (!hit) throw new Error(`${selector} is covered at ${Math.round(point.x)},${Math.round(point.y)}`);
    await this.touch.tap(point.x, point.y);
    await sleep(90);
  }

  async setView(view) {
    const info = await this.info();
    if (info.view !== view) {
      if (this.touch) await this.press('.topbtns [data-act="view"]');
      else await this.page.keyboard.press('m');
    }
    await this.page.waitForFunction((v) => window.__powderhounds.view === v && Math.abs(window.__powderhounds.camera.blend - (v === 'ops' ? 1 : 0)) < 0.01, view, { timeout: 15000 });
  }

  /** Bring a place onto clear map by dragging with one finger. */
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
      await this.touch.drag(from, to);
      await sleep(120);
    }
    throw new Error(`Could not bring ${Math.round(pos.x)},${Math.round(pos.y)} onto clear map`);
  }

  async clickWorld(pos, button = 'left') {
    if (this.touch) await this.showOnMap(pos);
    const p = await this.settle(pos);
    if (!(await this.onCanvas(p))) throw new Error(`World point ${Math.round(pos.x)},${Math.round(pos.y)} is not clickable on screen (${Math.round(p.x)},${Math.round(p.y)})`);
    if (this.touch) await this.touch.tap(p.x, p.y);
    else await this.page.mouse.click(p.x, p.y, { button });
    await sleep((await this.info()).map.software ? 350 : 80);
    return p;
  }

  async closePanel() {
    if (await this.visible('[data-act="deselect"]')) await this.press('[data-act="deselect"]');
    await this.page.waitForFunction(() => !document.querySelector('.panel--zone, .panel--landmark'), null, { timeout: 5000 });
  }

  /** Walk on foot by clicking the snow. */
  async walkTo(target, tolerance = 14, timeout = 90) {
    await this.setView('field');
    const deadline = Date.now() + (timeout * 1000) / Math.min(SPEED, 1);
    let lastGap = Infinity;
    let stuck = 0;
    let blocked = 0;
    for (;;) {
      const s = await this.state();
      const gap = dist(s.player.pos, target);
      if (gap <= tolerance) return true;
      if (Date.now() > deadline) return false;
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

  async ride(pos, { tolerance = 70, timeout = 200 } = {}) {
    await this.setView('ops');
    await this.closePanel();
    await this.clickWorld(pos);
    const kind = await this.page.waitForFunction(() => (document.querySelector('.panel--landmark') ? 'landmark' : document.querySelector('.panel--zone') ? 'zone' : null), null, { timeout: 5000 });
    if ((await kind.jsonValue()) === 'zone') await this.press('[data-act="zone"][data-action="waypoint"]');
    else await this.press('[data-act="landmark-waypoint"]');
    await this.closePanel();
    await sleep(120);
    await this.page.keyboard.press('g');
    const deadline = Date.now() + (timeout * 1000) / Math.min(SPEED, 1);
    let still = 0;
    let last = null;
    for (;;) {
      const s = await this.state();
      if (dist(s.player.pos, pos) <= tolerance) return true;
      if (Date.now() > deadline) return false;
      still = last && dist(last, s.player.pos) < 0.5 ? still + 1 : 0;
      last = s.player.pos;
      if (still > 12) return false;
      await sleep(150);
    }
  }
}

async function open(browser, origin, { seed, width, height, touch = false, scale = 2, reducedMotion = false, blockPhotos = false, speed = SPEED }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: touch ? scale : 1,
    ...(touch ? { hasTouch: true, isMobile: true, userAgent: PHONE_UA } : {}),
    ...(reducedMotion ? { reducedMotion: 'reduce' } : {}),
  });
  const page = await context.newPage();
  const errors = [];
  const failedRequests = [];
  const photos = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !(blockPhotos && /Failed to load resource/.test(m.text()))) errors.push(m.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`);
  });
  page.on('request', (r) => {
    // The opening screen's poster is not one of the camera's photos.
    if (r.resourceType() === 'image' && /\.webp(\?|$)/.test(r.url()) && !/moxie-leads/.test(r.url())) photos.push(decodeURIComponent(r.url()).split('/').pop());
  });
  if (blockPhotos) await page.route(/\.webp(\?|$)/, (route) => (route.request().resourceType() === 'image' ? route.abort() : route.continue()));
  await page.addInitScript(() => {
    try {
      localStorage.clear();
    } catch {
      // Storage may be unavailable; the game falls back to its defaults.
    }
  });
  const params = new URLSearchParams();
  if (seed !== SEEDS[0]) params.set('seed', seed);
  if (speed !== 1) params.set('speed', String(speed));
  await page.goto(withMap(`${origin}/powderhounds/${params.size ? `?${params}` : ''}`));
  await page.waitForFunction(() => window.__powderhounds && !document.getElementById('boot'), null, { timeout: 30000 });
  const cdp = await context.newCDPSession(page);
  const player = new Player(page, cdp, touch);
  // The opening screen first, then the storm board every check below starts from.
  await player.press('#start-patrol');
  await page.waitForSelector('.overlay--board');
  await page.waitForFunction(() => document.getElementById('title').hidden, null, { timeout: 5000 });
  return { context, page, player, errors, failedRequests, photos };
}

const overlaps = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;
const round = (b) => (b ? `${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.w)}x${Math.round(b.h)}` : 'none');

/** The camera covers no other control, and sits inside the screen. */
async function clearOfControls(p, check, stage) {
  const l = await p.layout();
  const hits = [];
  for (const c of l.cam) for (const o of l.others) if (overlaps(c, o)) hits.push(o.name);
  const off = l.cam.filter((c) => c.x < -0.5 || c.y < -0.5 || c.x + c.w > l.w + 0.5 || c.y + c.h > l.h + 0.5);
  check.ok(l.cam.length > 0 && hits.length === 0 && off.length === 0, `${stage}: the camera covers no other control and stays on screen`, hits.length ? `covers ${[...new Set(hits)].join(', ')}` : l.cam.map(round).join(' + '));
  return l;
}

/** Sizes and spacing of every touch target on screen now: the same rule scripts/touch-check.mjs applies. */
async function auditTargets(p, check, stage) {
  const t = await p.targets();
  const info = await p.info();
  const small = t.filter((x) => x.fullW < 47.5 || x.fullH < 47.5);
  const off = t.filter((x) => x.x < -0.5 || x.y < -0.5 || x.x + x.w > info.w + 0.5 || x.y + x.h > info.h + 0.5);
  let overlap = null;
  let gap = Infinity;
  for (let i = 0; i < t.length; i++) {
    for (let j = i + 1; j < t.length; j++) {
      const a = t[i];
      const b = t[j];
      const dx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w));
      const dy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h));
      const d = Math.max(dx, dy);
      if (d < -1) overlap = `${a.name} / ${b.name}`;
      else gap = Math.min(gap, d);
    }
  }
  const detail = small.length ? `small: ${small.map((x) => `${x.name} ${Math.round(x.fullW)}x${Math.round(x.fullH)}`).join(', ')}` : off.length ? `off screen: ${off.map((x) => x.name).join(', ')}` : overlap ? `overlap: ${overlap}` : `${t.length} targets, closest pair ${gap === Infinity ? 'n/a' : `${Math.round(gap)} px`} apart`;
  check.ok(small.length === 0 && off.length === 0 && !overlap && gap >= 3.5, `${stage}: every touch target is 48 px or more, on screen, and clear of its neighbours`, detail);
  return t;
}

const sameView = (a, b) => JSON.stringify(a.camera) === JSON.stringify(b.camera) && JSON.stringify(a.controls.clear) === JSON.stringify(b.controls.clear);

/** Mark the zone, set the waypoint, leave the snowcat at base, and head out into the field view. */
async function headOut(p) {
  const page = p.page;
  await p.setView('ops');
  await p.closePanel();
  await p.clickWorld(PLACES['north-bowl']);
  await page.waitForSelector('.panel--zone');
  await p.press(p.touch ? '.panel__pin [data-act="zone"][data-action="waypoint"]' : '[data-act="zone"][data-action="waypoint"]');
  await p.closePanel();
  if (p.touch && (await p.visible('.panel--briefing.is-folded [data-act="panel-toggle"]'))) await p.press('.panel--briefing [data-act="panel-toggle"]');
  if (p.touch && !(await p.visible('[data-act="stage"][data-staged="0"]'))) await p.press('.panel--briefing [data-act="panel-toggle"]');
  await page.locator('[data-act="stage"][data-staged="0"]').scrollIntoViewIfNeeded();
  await sleep(150);
  await p.press('[data-act="stage"][data-staged="0"]');
  await page.locator('[data-act="head-out"]').scrollIntoViewIfNeeded();
  await sleep(150);
  await p.press('[data-act="head-out"]');
  await p.until((s) => s.phase === 'opening', { label: 'opening phase' });
  await p.setView('field');
  await sleep(300);
  if (await p.visible('[data-act="hint-ok"]')) await p.press('[data-act="hint-ok"]');
  await sleep(200);
}

/**
 * One drone flight, watched on the camera. The caption has to be the flight's own status line in every
 * sample, the photo has to be the in-flight one only while the drone is in the air, and a change of
 * view in the middle must neither restart the flight nor reload the photo.
 */
async function watchDrone(p, check, tag, { openSheet = false } = {}) {
  const page = p.page;
  const stages = [];
  const bad = [];
  let switched = null;
  let fetchedBefore = null;
  let landed = null;
  const deadline = Date.now() + 120000;
  for (;;) {
    const x = await page.evaluate(() => {
      const s = window.__powderhounds.state;
      const c = window.__powderhounds.patrolCamera;
      const slot = document.querySelector('.hud-camera');
      return {
        flight: s.drone.flight ? { stage: s.drone.flight.stage, elapsed: s.drone.flight.elapsed } : null,
        cam: c,
        status: slot.querySelector('.cam__status')?.textContent ?? '',
        crew: document.querySelector('.member[data-key="drone"] .member__line')?.textContent ?? null,
        tracker: document.querySelector('.tracker__drone')?.textContent ?? null,
        view: window.__powderhounds.view,
      };
    });
    if (!x.flight) break;
    if (stages[stages.length - 1] !== x.flight.stage) stages.push(x.flight.stage);
    if (x.cam.subject === 'drone') {
      if (!STAGE_WORDS[x.flight.stage].test(x.status)) bad.push(`${x.flight.stage}: "${x.status}"`);
      if (x.crew !== null && x.crew !== x.status) bad.push(`crew strip "${x.crew}" vs camera "${x.status}"`);
      if (x.tracker !== null && x.tracker !== `Drone: ${x.status}`) bad.push(`objective "${x.tracker}" vs camera "${x.status}"`);
      const flying = x.flight.stage !== 'landed';
      if ((x.cam.state === 'active') !== flying) bad.push(`${x.flight.stage} shown with the ${x.cam.state} photo`);
      if (!flying) landed = { mode: x.cam.mode, state: x.cam.state, status: x.status, tag: x.cam.tag ?? '' };
    } else if (x.cam.mode !== 'preview') {
      bad.push(`camera left the drone for ${x.cam.subject} during ${x.flight.stage}`);
    }
    if ((x.flight.stage === 'en-route' || x.flight.stage === 'scanning') && switched === null) {
      if (openSheet && !(await p.cam()).open) await p.press('.cam__card');
      fetchedBefore = (await p.cam()).fetched;
      const before = x.flight.elapsed;
      const view = x.view;
      await p.setView(view === 'ops' ? 'field' : 'ops');
      const mid = await page.evaluate(() => ({ f: window.__powderhounds.state.drone.flight, c: window.__powderhounds.patrolCamera }));
      await p.setView(view);
      const after = await page.evaluate(() => ({ f: window.__powderhounds.state.drone.flight, c: window.__powderhounds.patrolCamera }));
      // A flight that lands during the switch brings up the standby photo, which is a change of state and not a reload.
      const airborne = !!after.f && after.f.stage !== 'landed';
      switched = {
        ok: !!mid.f && !!after.f && mid.f.elapsed >= before && after.f.elapsed >= mid.f.elapsed && mid.c.subject === 'drone' && after.c.subject === 'drone' && (!airborne || (mid.c.event === 'drone' && after.c.event === 'drone' && after.c.fetched === fetchedBefore)),
        detail: `${before.toFixed(1)} s > ${(mid.f?.elapsed ?? 0).toFixed(1)} s > ${(after.f?.elapsed ?? 0).toFixed(1)} s, ${after.c.fetched - fetchedBefore} photos fetched by the switch, ${after.f?.stage ?? 'landed'} after it`,
      };
    }
    if (Date.now() > deadline) throw new Error('Drone flight did not finish');
    await sleep(50);
  }
  const order = stages.map((x) => Object.keys(STAGE_WORDS).indexOf(x));
  // The view switch takes a few seconds of flight, so a stage can pass unseen. What matters is that none repeats.
  check.ok(stages.length >= 3 && stages.some((x) => x === 'scanning' || x === 'returning') && order.every((x, i) => i === 0 || x > order[i - 1]), `${tag}: the flight runs launch, scan and return once, in order`, stages.join(' > '));
  check.ok(bad.length === 0, `${tag}: the caption is the flight's own status in every frame, and matches the crew strip and objective line`, bad.slice(0, 3).join(' | '));
  if (switched) check.ok(switched.ok, `${tag}: switching views mid-flight keeps the same flight on the camera, with nothing restarted or reloaded`, switched.detail);
  else check.ok(false, `${tag}: the flight was seen in the air`);
  check.ok(!!landed && landed.mode === 'done' && landed.state === 'standby' && /^Landed at /.test(landed.status), `${tag}: landing shows the completed status on the standby photo`, landed ? `${landed.status}, ${landed.mode}` : 'never seen landed');
  return stages;
}

// --- desktop: mouse and keyboard ------------------------------------------------

async function desktop(browser, origin, seed) {
  const check = new Check(`desktop ${seed}`);
  console.log(`\n== ${seed}, desktop 1440 x 900: mouse and keyboard, operations map and field view ==`);
  const session = await open(browser, origin, { seed, width: 1440, height: 900 });
  const { page, player: p } = session;
  const hover = async (selector) => {
    const b = await p.box(selector);
    await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2, { steps: 3 });
  };
  const away = () => page.mouse.move(720, 60, { steps: 2 });
  try {
    await p.press('[data-act="close-overlay"]');
    await p.setView('ops');
    await away();
    await sleep(400);

    // Placement: in the crew column, under the last crew card, above the zoom buttons and the radio.
    let c = await p.waitCam({ subject: 'lead', mode: 'idle' }, 'the lead at idle');
    await p.waitPhoto('lead-standby.webp');
    c = await p.cam();
    check.ok(c.form === 'full' && c.state === 'standby' && c.shown === 'lead-standby.webp' && c.loaded, 'Briefing: the panel opens on the lead at the hut, with the photo loaded', `${c.caption}`);
    let l = await clearOfControls(p, check, 'Operations map');
    const panel = l.cam[0];
    check.ok(Math.abs(panel.x - l.party.x) < 1.5 && panel.y >= l.lastMember.y + l.lastMember.h && panel.y + panel.h <= Math.min(l.maptools.y, l.radio.y), 'The panel lines up with the left edge of the roster, below Ines and above the zoom buttons and the radio', `panel ${round(panel)}, roster x ${Math.round(l.party.x)}, zoom y ${Math.round(l.maptools.y)}, radio y ${Math.round(l.radio.y)}`);
    const ratio = await page.evaluate(() => {
      const r = document.querySelector('.cam__photo').getBoundingClientRect();
      return r.width / r.height;
    });
    check.ok(ratio > 1.5 && ratio < 2.4, 'The photo is landscape', `${ratio.toFixed(2)} : 1`);
    check.ok(session.photos.length <= 2, 'Only the photo on screen has been fetched: the rest load when wanted', session.photos.join(', '));

    // Hover, leave, quick pass, pin.
    const view0 = await p.info();
    await hover('.member[data-key="moxie"]');
    c = await p.waitCam({ subject: 'moxie', mode: 'preview' }, 'a preview of Moxie');
    await p.waitPhoto('moxie-standby.webp');
    c = await p.cam();
    check.ok(c.state === 'standby' && c.shown === 'moxie-standby.webp' && /^Moxie · /.test(c.caption) && c.pin === null, 'Hovering Moxie shows her portrait and her status', `${c.caption}, tag ${c.tag}`);
    const cue = await page.textContent('.member[data-key="moxie"] .member__line');
    check.ok(c.status === cue, 'The caption is her status line from the roster', `"${c.status}"`);
    check.ok(sameView(view0, await p.info()) && JSON.stringify((await p.layout()).cam[0]) === JSON.stringify(panel), 'Opening a preview moves neither the map nor the panel');
    await away();
    c = await p.waitCam({ subject: 'lead', mode: 'idle' }, 'the idle card after leaving');
    check.ok(true, 'Leaving restores the idle card');

    await hover('.member[data-key="tomas"]');
    await sleep(40);
    await away();
    let flicked = false;
    for (let i = 0; i < 12; i++) {
      flicked ||= (await p.cam()).subject !== 'lead';
      await sleep(40);
    }
    check.ok(!flicked, 'A pointer that crosses a card and moves on cancels the pending preview');

    await p.press('.member[data-key="moxie"]');
    await away();
    c = await p.waitCam({ subject: 'moxie', mode: 'pinned', pin: 'moxie' }, 'Moxie pinned');
    const pressed = await page.getAttribute('.member[data-key="moxie"]', 'aria-pressed');
    check.ok(c.tag === 'Pinned' && pressed === 'true', 'Clicking her card pins it, and the pin survives the pointer leaving', `tag ${c.tag}`);
    await hover('.member[data-key="tomas"]');
    c = await p.waitCam({ subject: 'tomas', mode: 'preview' }, 'a preview of Tomas over the pin');
    check.ok(/^Tomas · /.test(c.caption), 'Hovering another card previews it over the pin', c.caption);
    await away();
    await p.waitCam({ subject: 'moxie', mode: 'pinned' }, 'the pin after leaving');
    check.ok(true, 'Leaving restores the pinned card');

    // Keyboard focus.
    await page.evaluate(() => document.activeElement?.blur?.());
    let focused = false;
    for (let i = 0; i < 60 && !focused; i++) {
      await page.keyboard.press('Tab');
      focused = await page.evaluate(() => document.activeElement?.matches?.('.member[data-key="ines"]') ?? false);
    }
    c = focused ? await p.waitCam({ subject: 'ines', mode: 'preview' }, 'Ines on keyboard focus') : await p.cam();
    check.ok(focused && c.subject === 'ines' && c.state === 'standby', 'Keyboard focus on a roster card previews it', c.caption);
    await page.keyboard.press('Enter');
    await sleep(120);
    c = await p.cam();
    check.ok(c.pin === 'ines', 'Enter on the focused card pins it', `pin ${c.pin}`);
    await page.keyboard.press('Enter');
    await sleep(120);
    let reached = false;
    for (let i = 0; i < 60 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => document.activeElement?.matches?.('.ab[data-id="helicopter"]') ?? false);
    }
    const heli0 = (await p.state()).heli.state;
    c = reached ? await p.waitCam({ subject: 'helicopter' }, 'the helicopter on keyboard focus') : await p.cam();
    check.ok(reached && c.state === 'standby' && c.shown !== 'helicopter-active.webp' && c.why.length > 0 && (await p.state()).heli.state === heli0, 'Keyboard focus on a locked ability shows its standby photo and its reason, and does not use it', `${c.caption}. Locked: ${c.why}`);
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.waitForFunction(() => window.__powderhounds.patrolCamera.subject !== 'helicopter', null, { timeout: 3000 }).catch(() => {});
    c = await p.cam();
    check.ok(c.subject !== 'helicopter' && c.pin === null, 'Leaving focus restores the card that was there', `${c.subject}, ${c.mode}`);
    await p.press('.member[data-key="moxie"]');
    await away();
    await p.waitCam({ subject: 'moxie', mode: 'pinned' }, 'Moxie pinned again');

    // A locked tool: hover shows standby and the reason. Nothing starts.
    const before = await p.state();
    for (const [id, subject] of [
      ['helicopter', 'helicopter'],
      ['ridge-cannon', 'cannon'],
      ['drone', 'drone'],
      ['moxie-search', 'moxie'],
    ]) {
      await hover(`.ab[data-id="${id}"]`);
      c = await p.waitCam({ subject }, `${id} on hover`);
      await sleep(250);
      c = await p.cam();
      const why = await page.evaluate((x) => document.querySelector(`.ab[data-id="${x}"]`)?.classList.contains('ab--locked') ?? false, id);
      check.ok(c.state === 'standby' && (!why || c.why.length > 0), `Hovering the locked ${id} button shows its standby photo${why ? ' and why it is unavailable' : ''}`, `${c.caption}${c.why ? `. Locked: ${c.why}` : ''}`);
    }
    await away();
    const after = await p.state();
    check.ok(
      after.heli.state === before.heli.state && !after.drone.flight && after.drone.batteries === before.drone.batteries && after.facts.mitigations.length === 0 && after.moxie.sends === before.moxie.sends && !(await p.visible('.overlay--dialog')) && (await p.info()).controls.targeting === null,
      'Hovering locked tools activates nothing: no flight, no shot, no dispatch, no dialog',
    );

    // A map marker: hover previews, click keeps doing what it did.
    const drone0 = (await p.state()).drone.pos;
    const pad = await p.settle(drone0);
    if (await p.onCanvas(pad)) {
      await page.mouse.move(pad.x, pad.y, { steps: 3 });
      c = await p.waitCam({ subject: 'drone', mode: 'preview' }, 'the drone pad marker on hover');
      check.ok(c.state === 'standby' && c.shown !== 'drone-active.webp' && (await p.info()).controls.selection.id === view0.controls.selection.id, 'Hovering the drone on its pad previews it at standby and selects nothing', c.caption);
      await away();
      await p.waitCam({ subject: 'moxie', mode: 'pinned' }, 'the pin after the marker');
    } else {
      check.ok(false, 'The drone pad is on clear map to hover');
    }

    // The drone: one click on the existing button launches it, and the camera follows the same flight.
    await p.clickWorld(PLACES.hourglass);
    await page.waitForSelector('.panel--zone');
    await hover('[data-act="zone"][data-action="drone"]');
    c = await p.waitCam({ subject: 'drone' }, 'the drone on hover of its zone button');
    check.ok(c.state === 'standby' && !(await p.state()).drone.flight, 'Hovering the drone button previews the drone on its pad, and launches nothing', c.caption);
    await p.press('[data-act="zone"][data-action="drone"]');
    let s = await p.until((x) => !!x.drone.flight, { timeout: 5, every: 30, label: 'drone launch' });
    check.ok(!!s.drone.flight, 'One click on the drone button launches it, as before');
    await away();
    c = await p.waitCam({ subject: 'drone', mode: 'action', state: 'active' }, 'the drone in action');
    check.ok(c.event === 'drone' && c.pin === 'moxie', 'The flight takes the camera from the pinned photo', `${c.caption}, tag ${c.tag}`);
    await watchDrone(p, check, 'Drone');
    c = await p.waitCam({ subject: 'moxie', mode: 'pinned' }, 'the pin after the flight', 9000);
    check.ok(true, 'Then the camera returns to the pinned photo');
    await p.closePanel();

    // Field view.
    await headOut(p);
    await away();
    await sleep(500);
    l = await clearOfControls(p, check, 'Field view');
    c = await p.cam();
    check.ok(c.form !== 'none' && c.pin === 'moxie', 'The panel and its pin carry over to the field view', `${c.form}, ${c.caption}`);
    const field0 = await p.info();
    await hover('.member[data-key="ines"]');
    c = await p.waitCam({ subject: 'ines', mode: 'preview' }, 'Ines on hover in the field view');
    await p.waitPhoto('ines-standby.webp');
    await sleep(300);
    const field1 = await p.info();
    check.ok(JSON.stringify(field0.controls.clear) === JSON.stringify(field1.controls.clear) && field0.camera.zoom === field1.camera.zoom, 'Field view: a preview changes neither the zoom nor the clear area the game keeps the patroller in');
    await away();

    // Movement, zoom, radio and map selection with the panel up.
    s = await p.state();
    const from = { ...s.player.pos };
    await page.keyboard.down('d');
    await sleep(900);
    await page.keyboard.up('d');
    s = await p.state();
    check.ok(dist(s.player.pos, from) > 15, 'Movement keys still move the patroller with the panel open', `${Math.round(dist(s.player.pos, from))} m`);
    await p.setView('ops');
    const z0 = (await p.info()).camera.zoom;
    await p.press('[data-act="zoom"][data-dir="1"]');
    await sleep(500);
    const z1 = (await p.info()).camera.zoom;
    check.ok(z1 > z0, 'The zoom buttons still zoom', `${z0.toFixed(3)} > ${z1.toFixed(3)}`);
    await p.press('[data-act="fit"]');
    await sleep(600);
    await p.press('[data-act="radio-toggle"]');
    await page.waitForFunction(
      () => document.querySelector('[data-act="radio-toggle"]')?.getAttribute('aria-expanded') === 'true' || !!document.querySelector('.radio.is-open, .radio--open'),
      null,
      { timeout: 30000 },
    );
    const logOpen = await page.evaluate(() => document.querySelector('[data-act="radio-toggle"]')?.getAttribute('aria-expanded') === 'true' || !!document.querySelector('.radio.is-open, .radio--open'));
    check.ok(logOpen, 'The radio log still opens');
    await clearOfControls(p, check, 'Radio log open');
    await p.press('[data-act="radio-toggle"]');
    await sleep(250);
    await p.clickWorld(PLACES['north-bowl']);
    await page.waitForSelector('.panel--zone');
    check.ok(true, 'Clicking a zone on the map still selects it');
    await p.closePanel();

    // Out to the debris, and send Moxie.
    await p.setView('field');
    s = await p.state();
    await p.walkTo(s.snowmobile.pos, 42);
    await page.keyboard.press('e');
    await p.until((x) => x.player.mode === 'snowmobile', { timeout: 5, label: 'mounted' });
    if (!(await p.visible('[data-act="report"]'))) await p.press('[data-act="tracker-toggle"]');
    await p.press('[data-act="report"]');
    await page.waitForSelector('.overlay--dialog');
    await p.press('[data-act="dialog-ok"]');
    await p.until((x) => x.phase === 'incident', { timeout: 60, label: 'dispatch' });
    c = await p.cam();
    check.ok(c.subject !== 'tomas' || c.mode === 'preview', 'Tomas riding to the incident on his own does not take the camera from the pin', `${c.caption}`);
    check.ok(await p.ride(PLACES['hourglass-toe']), 'Rode to Hourglass Toe');
    await p.setView('field');
    await page.keyboard.press('e');
    await p.until((x) => x.player.mode === 'foot', { timeout: 5, label: 'on foot' });
    check.ok(await p.follow(TOE_ENTRY, 20), 'Walked onto the debris');
    await away();

    s = await p.state();
    const area = s.incident.searchArea;
    await hover('.ab[data-id="moxie-search"]');
    c = await p.waitCam({ subject: 'moxie' }, 'Moxie on hover of Search');
    check.ok(c.state === 'standby' && c.why === '' && (await p.state()).moxie.sends === s.moxie.sends, 'Hovering the available Search button previews Moxie at heel and sends nobody', c.caption);
    await p.press('.ab[data-id="moxie-search"]');
    await page.waitForSelector('.hintline--target', { timeout: 4000 });
    check.ok((await p.info()).controls.targeting === 'moxie', 'One click on Search still starts its targeting, as before');
    const offsets = [
      { x: 0, y: 0 },
      { x: 0, y: 190 },
      { x: 0, y: -190 },
      { x: 120, y: 90 },
    ];
    let sent = false;
    for (const o of offsets) {
      const target = { x: area.center.x + o.x, y: area.center.y + o.y };
      if ((await p.info()).controls.targeting !== 'moxie') await page.keyboard.press('1');
      const screen = await p.project(target);
      if (!(await p.onCanvas(screen))) {
        await page.keyboard.press('Escape');
        await p.walkTo(target, 180, 60);
        await page.keyboard.press('1');
      }
      await p.clickWorld(target);
      s = await p.until((x) => x.moxie.state !== 'heel', { timeout: 3, every: 30, label: 'Moxie sent' }).catch(() => p.state());
      if (s.moxie.state !== 'heel') {
        sent = true;
        break;
      }
    }
    check.ok(sent, 'One click on the debris sends Moxie, as before');
    await away();
    c = await p.waitCam({ subject: 'moxie', mode: 'action', state: 'active' }, 'Moxie searching');
    await p.waitPhoto('moxie-search.webp');
    c = await p.cam();
    const line = await page.textContent('.member[data-key="moxie"] .member__line');
    check.ok(c.shown === 'moxie-search.webp' && c.event === 'moxie-search' && c.tag === 'In action' && c.status === line && c.why === '', 'Starting a search shows the in-action photo, captioned with her cue from the current shift', c.caption);
    if (SHOTS && seed === SEEDS[1]) {
      await sleep(300);
      await page.screenshot({ path: join(SHOTS, 'patrol-camera-desktop-moxie-searching.png') });
    }
    await page.screenshot({ path: join(outDir, `camera-desktop-${seed}-moxie-searching.png`) });

    // A deliberate hover detours, then the action comes back. An overlapping tool does not take the camera for good.
    await hover('.member[data-key="tomas"]');
    c = await p.waitCam({ subject: 'tomas' }, 'Tomas on hover during the search');
    await away();
    s = await p.state();
    if (['ranging', 'clue', 'interest', 'alert'].includes(s.moxie.state)) {
      c = await p.waitCam({ subject: 'moxie', mode: 'action' }, 'Moxie again after the hover');
      check.ok(c.state !== 'standby', 'A hover previews another subject, then the camera returns to the action', c.caption);
    } else {
      check.note(`Moxie had finished her pattern (${s.moxie.state}) before the hover ended`);
    }
    const seen = [];
    await page.keyboard.press('3');
    const stop = Date.now() + 5200;
    let last = '';
    while (Date.now() < stop) {
      const x = await page.evaluate(() => `${window.__powderhounds.patrolCamera.subject}/${window.__powderhounds.patrolCamera.file}`);
      if (x !== last) seen.push(x);
      last = x;
      await sleep(40);
    }
    check.ok(seen.length <= 4, 'Overlapping actions do not flicker: a probe reading during the search changes the photo a handful of times at most', seen.join(' > '));
    s = await p.until((x) => x.moxie.state === 'alert' || x.moxie.state === 'heel' || x.moxie.state === 'recovering', { timeout: 90, every: 80, label: 'Moxie finishes her pattern' });
    if (s.moxie.state === 'alert') {
      c = await p.waitCam({ subject: 'moxie', state: 'alert' }, 'Moxie alerting');
      await p.waitPhoto('moxie-alert.webp');
      check.ok(c.event === 'moxie-alert', 'Her alert, a rescue event, takes the camera with its own photo', c.caption);
    } else {
      c = await p.cam();
      check.ok(c.subject !== 'moxie' || c.state !== 'active', 'When the search ends without an alert the in-action photo goes with it', `${c.caption}, ${c.mode}`);
    }

    // Restart, then change shift: the camera starts clean each time.
    await page.keyboard.press('Space');
    await page.waitForSelector('.overlay--pause');
    await p.press('.overlay--pause [data-act="restart"]');
    await page.waitForSelector('.overlay--board');
    c = await p.cam();
    check.ok(c.pin === null && c.event === null && c.subject === 'lead' && c.mode === 'idle' && c.state === 'standby', 'Restarting the shift clears the pin and whatever was in progress', `${c.caption}, ${c.mode}`);
    const other = SEEDS.find((x) => x !== seed);
    await p.press('[data-act="close-overlay"]');
    await page.waitForFunction(() => !document.querySelector('.overlay--board'), null, { timeout: 5000 });
    await sleep(300);
    await p.press('.member[data-key="tomas"]');
    await away();
    await sleep(250);
    check.ok((await p.cam()).pin === 'tomas', 'A card can be pinned again after the restart');
    await page.keyboard.press('Space');
    await page.waitForSelector('.overlay--pause');
    await p.press('.overlay--pause [data-act="restart"]');
    await page.waitForSelector('.overlay--board');
    await p.press(`.seed[data-seed="${other}"]`);
    await page.waitForFunction((x) => window.__powderhounds.seed === x, other, { timeout: 8000 });
    await sleep(300);
    c = await p.cam();
    check.ok(c.pin === null && c.event === null && c.subject === 'lead' && c.mode === 'idle', `Changing shift to ${other} clears the panel too`, `${c.caption}`);
  } catch (error) {
    check.ok(false, 'Desktop run played through', error.message);
    await page.screenshot({ path: join(outDir, `camera-desktop-${seed}-failure.png`) }).catch(() => {});
  }
  check.ok(session.errors.length === 0, 'No page errors or console errors', session.errors.slice(0, 3).join(' | '));
  check.ok(session.failedRequests.length === 0, 'Every asset request succeeded', session.failedRequests.slice(0, 3).join(' | '));
  await session.context.close();
  return check;
}

// --- phone: touch only ----------------------------------------------------------

async function phone(browser, origin, seed) {
  const check = new Check(`phone ${seed}`);
  console.log(`\n== ${seed}, phone 390 x 844: touch only, operations map and field view ==`);
  const session = await open(browser, origin, { seed, width: 390, height: 844, touch: true });
  const { page, player: p } = session;
  try {
    await p.press('[data-act="close-overlay"]');
    await page.waitForFunction(() => !document.querySelector('.overlay--board'), null, { timeout: 5000 });
    await sleep(500);
    let c = await p.cam();
    check.ok(c.form === 'compact' && !c.open, 'The phone gets the compact preview card, closed', `${c.caption}`);
    await auditTargets(p, check, 'Briefing, card closed');
    await clearOfControls(p, check, 'Briefing, card closed');
    const view0 = await p.info();

    await p.press('.cam__card');
    c = await p.waitCam({ open: true }, 'the photo opened by a tap');
    await p.waitPhoto(c.file);
    await sleep(300);
    check.ok(c.subject === 'lead', 'A tap on the card opens the photo', c.caption);
    await auditTargets(p, check, 'Briefing, photo open');
    await clearOfControls(p, check, 'Briefing, photo open');
    check.ok(sameView(view0, await p.info()), 'Opening the photo does not move the map');
    await page.screenshot({ path: join(outDir, `camera-phone-${seed}-briefing-open.png`) });
    await p.press('.cam__photo');
    c = await p.waitCam({ subject: 'moxie' }, 'the next subject after a tap on the photo');
    check.ok(c.state === 'standby', 'A tap on the photo steps to the next subject', c.caption);
    await p.press('.cam__cap');
    await sleep(150);
    c = await p.cam();
    check.ok(c.pin === 'moxie', 'A tap on the caption pins what is shown', `pin ${c.pin}`);
    await p.press('.cam__close');
    await sleep(200);
    c = await p.cam();
    check.ok(!c.open && c.pin === 'moxie' && c.subject === 'moxie', 'The cross dismisses the photo and keeps the pin on the card', `${c.caption}`);
    await p.press('.cam__card');
    await p.waitCam({ open: true }, 'the photo reopened');
    await p.press('.cam__card');
    await sleep(200);
    check.ok(!(await p.cam()).open, 'A second tap on the card dismisses it as well');

    // One tap on the map still selects, with the photo open; the photo gets out of the way of the sheet it opens.
    await p.press('.cam__card');
    await p.waitCam({ open: true }, 'the photo open before a map tap');
    if (await p.visible('.panel--briefing:not(.is-folded) [data-act="panel-toggle"]')) {
      check.note('The briefing sheet is open under the photo');
    }
    const fold = await p.box('.panel--briefing [data-act="panel-toggle"]');
    if (fold) {
      await p.press('.panel--briefing [data-act="panel-toggle"]');
      await sleep(250);
    }
    await p.showOnMap(PLACES.hourglass);
    if (!(await p.cam()).open) {
      await p.press('.cam__card');
      await p.waitCam({ open: true }, 'the photo open before a map tap');
    }
    const point = await p.settle(PLACES.hourglass);
    check.ok(await p.onCanvas(point), 'With the photo open the zone is still on clear map');
    await p.touch.tap(point.x, point.y);
    await page.waitForSelector('.panel--zone', { timeout: 5000 });
    check.ok(true, 'One tap on the map selects the zone with the photo open');
    await sleep(300);
    await auditTargets(p, check, 'Zone sheet');

    // The drone: one tap on its existing button. The photo is a consequence of the tap.
    const droneButton = '[data-act="zone"][data-action="drone"]';
    await page.locator(droneButton).first().scrollIntoViewIfNeeded();
    await sleep(200);
    const s0 = await p.state();
    await p.press(droneButton);
    let s = await p.until((x) => !!x.drone.flight, { timeout: 5, every: 30, label: 'drone launch' });
    check.ok(!!s.drone.flight && s.drone.batteries === s0.drone.batteries - 1, 'One tap on the drone button launches it: the camera did not take the tap');
    c = await p.waitCam({ subject: 'drone', state: 'active' }, 'the drone in action on the card');
    check.ok(c.event === 'drone' && c.mode === 'action', 'The compact card switches to the flight', c.caption);
    await p.closePanel();
    await sleep(250);
    await watchDrone(p, check, 'Drone', { openSheet: true });
    c = await p.waitCam({ subject: 'moxie', mode: 'pinned' }, 'the pin after the flight', 9000);
    check.ok(true, 'After the landing the card returns to the pinned photo');
    if ((await p.cam()).open) await p.press('.cam__close');

    // Field view: the thumbs keep their controls.
    await headOut(p);
    await sleep(400);
    c = await p.cam();
    check.ok(c.form === 'compact', 'Field view keeps the compact card', c.caption);
    await auditTargets(p, check, 'Field view, card closed');
    await p.press('.cam__card');
    await p.waitCam({ open: true }, 'the photo open in the field view');
    await sleep(300);
    await auditTargets(p, check, 'Field view, photo open');
    const l = await clearOfControls(p, check, 'Field view, photo open');
    const sheet = l.cam[l.cam.length - 1];
    const stick = await p.box('.stick');
    const action = await p.box('.action');
    check.ok(!!stick && !!action && !overlaps(sheet, stick) && !overlaps(sheet, action) && sheet.y + sheet.h < Math.min(stick.y, action.y), 'The open photo sits above the thumbstick and the action button, not over them', `photo ${round(sheet)}, stick ${round(stick)}, action ${round(action)}`);
    await page.screenshot({ path: join(outDir, `camera-phone-${seed}-field-open.png`) });
    s = await p.state();
    const from = { ...s.player.pos };
    const id = await p.touch.down(stick.x + stick.w / 2, stick.y + stick.h / 2);
    await p.touch.move(id, stick.x + stick.w / 2 + stick.w * 0.4, stick.y + stick.h / 2);
    await sleep(900);
    await p.touch.up(id);
    s = await p.state();
    check.ok(dist(s.player.pos, from) > 15 && (await p.cam()).open, 'The thumbstick moves the patroller with the photo open', `${Math.round(dist(s.player.pos, from))} m`);

    // The tools tray: Info previews without using; without Info one tap still uses the tool.
    await p.press('.qt--tools');
    await page.waitForSelector('.tray');
    await sleep(200);
    check.ok(!(await p.cam()).open, 'Opening the tools tray puts the photo away');
    await auditTargets(p, check, 'Tools tray');
    const b0 = await p.state();
    await p.press('.tray [data-act="tray-info"]');
    await sleep(150);
    await auditTargets(p, check, 'Tools tray, Info on');
    await p.press('.tray .tool[data-id="helicopter"]');
    c = await p.waitCam({ subject: 'helicopter', open: true }, 'the helicopter from Info');
    s = await p.state();
    check.ok(c.state === 'standby' && c.why.length > 0 && s.heli.state === b0.heli.state && !(await p.visible('.tray')) && (await p.toasts()).length === 0, 'Info, then a tool: its standby photo and its reason, and the tool is not used', `${c.caption}. Locked: ${c.why}`);
    await p.press('.cam__close');
    await p.press('.qt--tools');
    await page.waitForSelector('.tray');
    await sleep(200);
    await p.press('.tray .tool[data-id="helicopter"]');
    await sleep(250);
    const toast = (await p.toasts()).join(' | ');
    check.ok(toast.length > 0, 'Without Info a single tap on a tool acts as before: the locked one says why', toast);
    if (await p.visible('.tray')) await p.press('.tray [data-act="tray-toggle"]');
    await sleep(200);

    // One tap on the action button still acts, with the photo open beside it.
    await p.press('.cam__card');
    await p.waitCam({ open: true }, 'the photo open before the action button');
    s = await p.state();
    const stickBox = await p.box('.stick');
    const finger = await p.touch.down(stickBox.x + stickBox.w / 2, stickBox.y + stickBox.h / 2);
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      s = await p.state();
      const gap = dist(s.player.pos, s.snowmobile.pos);
      if (gap < 36) break;
      const reach = stickBox.w * 0.4;
      await p.touch.move(finger, stickBox.x + stickBox.w / 2 + ((s.snowmobile.pos.x - s.player.pos.x) / gap) * reach, stickBox.y + stickBox.h / 2 + ((s.snowmobile.pos.y - s.player.pos.y) / gap) * reach);
      await sleep(40);
    }
    await p.touch.up(finger);
    await sleep(250);
    const title = await page.evaluate(() => document.querySelector('.action b')?.textContent ?? '');
    await p.press('.action');
    s = await p.until((x) => x.player.mode === 'snowmobile', { timeout: 5, label: 'mounted by one tap' }).catch(() => p.state());
    check.ok(title === 'Mount' && s.player.mode === 'snowmobile', 'One tap on the action button still acts with the photo open', `"${title}"`);
  } catch (error) {
    check.ok(false, 'Phone run played through', error.message);
    await page.screenshot({ path: join(outDir, `camera-phone-${seed}-failure.png`) }).catch(() => {});
  }
  check.ok(session.errors.length === 0, 'No page errors or console errors', session.errors.slice(0, 3).join(' | '));
  check.ok(session.failedRequests.length === 0, 'Every asset request succeeded', session.failedRequests.slice(0, 3).join(' | '));
  await session.context.close();
  return check;
}

// --- other sizes ------------------------------------------------------------------

async function sizes(browser, origin) {
  const check = new Check('sizes');
  console.log('\n== Other sizes: short and sideways phones, a tablet, smaller desktops ==');
  const cases = [
    { name: 'Small phone upright (360 x 640)', width: 360, height: 640, touch: true },
    { name: 'Short upright viewport (375 x 553)', width: 375, height: 553, touch: true },
    { name: 'Phone on its side (667 x 375)', width: 667, height: 375, touch: true },
    { name: 'Phone on its side, toolbars showing (844 x 340)', width: 844, height: 340, touch: true },
    { name: 'Tablet (1024 x 768)', width: 1024, height: 768, touch: true },
    { name: 'Laptop (1280 x 720)', width: 1280, height: 720, touch: false },
    { name: 'Short desktop window (1024 x 600)', width: 1024, height: 600, touch: false },
  ];
  for (const k of cases) {
    const session = await open(browser, origin, { seed: SEEDS[1], width: k.width, height: k.height, touch: k.touch });
    const { page, player: p } = session;
    try {
      await p.press('[data-act="close-overlay"]');
      await page.waitForFunction(() => !document.querySelector('.overlay--board'), null, { timeout: 5000 });
      await sleep(500);
      for (const stage of ['briefing', 'field']) {
        if (stage === 'field') {
          await headOut(p);
          await sleep(400);
        }
        const c = await p.cam();
        if (c.form === 'none') {
          const l = await p.layout();
          check.ok(l.cam.length === 0, `${k.name}, ${stage}: no room, so the camera stays out of the way entirely`);
          if (k.touch) await auditTargets(p, check, `${k.name}, ${stage}`);
          continue;
        }
        await clearOfControls(p, check, `${k.name}, ${stage}, ${c.form}`);
        if (k.touch) await auditTargets(p, check, `${k.name}, ${stage}`);
        if (c.form === 'compact') {
          const view0 = await p.info();
          await p.press('.cam__card');
          await p.waitCam({ open: true }, 'the photo open');
          await p.waitPhoto((await p.cam()).file);
          await sleep(250);
          await clearOfControls(p, check, `${k.name}, ${stage}, photo open`);
          if (k.touch) await auditTargets(p, check, `${k.name}, ${stage}, photo open`);
          check.ok(sameView(view0, await p.info()), `${k.name}, ${stage}: opening the photo does not move the map`);
          await page.screenshot({ path: join(outDir, `camera-size-${k.width}x${k.height}-${stage}-open.png`) });
          await p.press('.cam__close');
          await sleep(200);
          check.ok(!(await p.cam()).open, `${k.name}, ${stage}: the photo is dismissed`);
        } else {
          await page.screenshot({ path: join(outDir, `camera-size-${k.width}x${k.height}-${stage}.png`) });
        }
      }
    } catch (error) {
      check.ok(false, `${k.name}: played through`, error.message);
      await page.screenshot({ path: join(outDir, `camera-size-${k.width}x${k.height}-failure.png`) }).catch(() => {});
    }
    check.ok(session.errors.length === 0 && session.failedRequests.length === 0, `${k.name}: no errors and no failed requests`, [...session.errors, ...session.failedRequests].slice(0, 2).join(' | '));
    await session.context.close();
  }
  return check;
}

// --- missing photos and reduced motion -------------------------------------------

async function missing(browser, origin) {
  const check = new Check('missing');
  console.log('\n== Missing photos, and reduced motion ==');
  const good = await open(browser, origin, { seed: SEEDS[0], width: 1440, height: 900 });
  const bad = await open(browser, origin, { seed: SEEDS[0], width: 1440, height: 900, blockPhotos: true });
  try {
    for (const s of [good, bad]) {
      await s.player.press('[data-act="close-overlay"]');
      await s.page.mouse.move(720, 60);
      await sleep(600);
    }
    const a = await good.player.layout();
    const b = await bad.player.layout();
    let c = await bad.player.cam();
    check.ok(JSON.stringify(a.cam) === JSON.stringify(b.cam), 'With every photo failing, the panel is exactly where and as large as it is with photos', round(b.cam[0]));
    const fallback = await bad.page.evaluate(() => {
      const m = document.querySelector('.cam__missing');
      const r = m.getBoundingClientRect();
      const icon = m.querySelector('.cam__icon');
      const broken = Array.from(document.querySelectorAll('.hud-camera img')).filter((i) => {
        const st = getComputedStyle(i);
        return !i.hidden && st.display !== 'none' && Number(st.opacity) > 0.01 && i.getBoundingClientRect().width > 0 && !(i.complete && i.naturalWidth > 0);
      }).length;
      return { shown: r.width > 0 && getComputedStyle(m).display !== 'none', icon: icon.getBoundingClientRect().width > 0 && icon.className, text: m.textContent.replace(/\s+/g, ' ').trim(), broken };
    });
    check.ok(c.fallback && fallback.shown && /portrait--lead/.test(fallback.icon) && fallback.broken === 0, 'A missing photo is replaced by the existing game icon and the status text, with no broken image on screen', fallback.text);
    check.ok(c.name === 'Lead' && c.status.length > 0, 'The caption strip still names the subject and its status', `${c.name} · ${c.status}`);
    const seen = new Set();
    for (const key of ['moxie', 'tomas', 'ines']) {
      const box = await bad.player.box(`.member[data-key="${key}"]`);
      await bad.page.mouse.move(box.x + box.w / 2, box.y + box.h / 2, { steps: 3 });
      c = await bad.player.waitCam({ subject: key }, `${key} without photos`);
      await sleep(350);
      seen.add(JSON.stringify((await bad.player.layout()).cam));
      c = await bad.player.cam();
      check.ok(c.fallback && c.name.length > 0 && c.status.length > 0, `Hovering ${key} without photos shows the icon card and status`, `${c.name} · ${c.status}`);
    }
    check.ok(seen.size === 1 && [...seen][0] === JSON.stringify(a.cam), 'Stepping between subjects without photos causes no layout shift');
    check.ok(bad.errors.length === 0, 'A failed photo raises no page error', bad.errors.slice(0, 2).join(' | '));
  } catch (error) {
    check.ok(false, 'Missing-photo run played through', error.message);
  }
  await good.context.close();
  await bad.context.close();

  const calm = await open(browser, origin, { seed: SEEDS[0], width: 1440, height: 900, reducedMotion: true });
  const lively = await open(browser, origin, { seed: SEEDS[0], width: 1440, height: 900 });
  try {
    const fade = (s) => s.page.evaluate(() => getComputedStyle(document.querySelector('.cam__img')).transitionDuration);
    const on = await fade(lively);
    const off = await fade(calm);
    const ms = (x) => Math.max(...x.split(',').map((v) => (v.trim().endsWith('ms') ? parseFloat(v) : parseFloat(v) * 1000)));
    check.ok(ms(on) > 0 && ms(on) <= 400, 'Photos change with a short crossfade', on);
    check.ok(ms(off) === 0, 'With reduced motion the crossfade is off', off);
  } catch (error) {
    check.ok(false, 'Reduced-motion run played through', error.message);
  }
  await calm.context.close();
  await lively.context.close();
  return check;
}

// --- the phone reference screenshot ------------------------------------------------

/** A phone with the drone in the air and the photo open, at normal speed so the scan is on screen long enough to photograph. */
async function phoneShot(browser, origin, file) {
  const check = new Check('phone screenshot');
  console.log('\n== Phone reference screenshot: the drone scanning, photo open ==');
  const session = await open(browser, origin, { seed: SEEDS[1], width: 390, height: 844, touch: true, speed: 1 });
  const { page, player: p } = session;
  try {
    await p.press('[data-act="close-overlay"]');
    await page.waitForFunction(() => !document.querySelector('.overlay--board'), null, { timeout: 5000 });
    await sleep(400);
    await p.press('.panel--briefing [data-act="panel-toggle"]');
    await sleep(250);
    await p.clickWorld(PLACES.hourglass);
    await page.waitForSelector('.panel--zone', { timeout: 5000 });
    await sleep(300);
    await p.press('[data-act="zone"][data-action="drone"]');
    await p.until((x) => !!x.drone.flight, { timeout: 5, every: 30, label: 'drone launch' });
    await p.closePanel();
    await p.until((x) => x.drone.flight?.stage === 'scanning', { timeout: 60, every: 50, label: 'the drone over the sector' });
    await p.press('.cam__card');
    const c = await p.waitCam({ subject: 'drone', state: 'active', open: true }, 'the drone photo open');
    await p.waitPhoto('drone-active.webp');
    for (let i = 0; i < 40 && (await p.toasts()).length > 0; i++) await sleep(100);
    await sleep(300);
    const now = await p.cam();
    const stage = (await p.state()).drone.flight?.stage ?? 'none';
    await page.screenshot({ path: file });
    check.ok(c.event === 'drone' && now.open && now.shown === 'drone-active.webp' && stage !== 'landed' && stage !== 'none', 'Phone screenshot taken with the drone in the air and its photo open', `${now.caption} (${stage})`);
  } catch (error) {
    check.ok(false, 'Phone screenshot taken', error.message);
  }
  await session.context.close();
  return check;
}

async function main() {
  await mkdir(outDir, { recursive: true });
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  let origin = arg('url', null);
  let server = null;
  if (origin) origin = origin.replace(/\/powderhounds\/?$/, '');
  else {
    if (!existsSync(join(repoRoot, 'powderhounds', 'index.html'))) throw new Error('No build at ../powderhounds/. Run `npm run build` first.');
    ({ server, origin } = await serveRepo());
  }
  console.log(`Patrol Camera check against ${origin}/powderhounds/ at ${SPEED}x`);
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const want = (name) => !ONLY || ONLY.split(',').includes(name);
  const checks = [];
  if (want('desktop')) for (const seed of RUN_SEEDS) checks.push(await desktop(browser, origin, seed));
  if (want('phone')) for (const seed of RUN_SEEDS) checks.push(await phone(browser, origin, seed));
  if (want('sizes')) checks.push(await sizes(browser, origin));
  if (want('missing')) checks.push(await missing(browser, origin));
  if (SHOTS && want('shots')) checks.push(await phoneShot(browser, origin, join(SHOTS, 'patrol-camera-phone-drone-active.png')));
  await browser.close();
  server?.close();

  const failed = checks.flatMap((c) => c.failed.map((f) => `${c.name}: ${f.label}${f.detail ? ` (${f.detail})` : ''}`));
  const total = checks.reduce((n, c) => n + c.results.length, 0);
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
