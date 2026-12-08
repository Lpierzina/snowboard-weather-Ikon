// The snowcat evacuation, played in a browser with a simulated standard Xbox pad, on both patrol shifts.
//
// The morning, the search and the rescue are played by the rules through the same scripted patroller the specs use
// (tests/shift.ts), stepping the game's own live simulation up to the patient packaged and towed to Bowl Bench.
// Nothing after that is scripted inside the game: the pad walks the Lead to the snowcat, loads the patient, takes the
// sticks, drives the road to the Base Aid Station on the left stick and the two triggers, looks out of the cab and
// from outside, opens the Operations Map, stops in the marked bay, unloads, and reads the debrief. No phase, player
// mode, position or camera is set by hand anywhere in it.
//
// On the storm shift part of the road is driven by Follow Route, picked from the controller's commands, and taken
// back by hand; on the clearing shift every metre is driven by hand.
//
// Needs the Vite dev server (--url): the scripted patroller is imported from the sources and steps the live
// simulation through the dev-only handle. Hot reloads are shut off, so a file saved under the server cannot restart
// the game in the middle of a drive.
//
//   node scripts/evac-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--seeds STORMLINE-0412,CLEARING-0907]
//                               [--artifacts DIR] [--work DIR]
//
// --artifacts: where the screenshots, the recordings and the evidence go, and only once every check has passed.
// The recording is Playwright's own (recordVideo), which needs its ffmpeg: `npx playwright-core install ffmpeg`.
// The pad is navigator.getGamepads() answered with a standard-mapping snapshot. It is not a physical controller.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import { sourceHash } from './source-hash.mjs';
import { CHROME, arg, outDir } from './tour-check.mjs';

const run = promisify(execFile);
const W = 1280;
const H = 720;
const base = arg('url', null);
assert.ok(base, 'Pass --url for the local Vite server, e.g. --url http://127.0.0.1:5173/powderhounds/');
const artifacts = arg('artifacts', null);
const work = resolve(arg('work', join(outDir, 'evac-check')));
const only = arg('seeds', null)?.split(',') ?? null;

/** The two patrol shifts, each with the morning the specs play for it, and how its drive is driven. */
const SHIFTS = [
  {
    seed: 'STORMLINE-0412', tag: 'stormline', weather: 'storm closing in',
    plan: { stageCat: true, evac: 'snowcat' },
    assist: true,
  },
  {
    seed: 'CLEARING-0907', tag: 'clearing', weather: 'storm breaking',
    plan: { stageCat: true, evac: 'snowcat', recon: [{ kind: 'field', zoneId: 'kestrel-chutes' }], close: ['kestrel-chutes'], cannonAndRecheck: 'kestrel-chutes' },
    assist: false,
  },
].filter((shift) => !only || only.includes(shift.seed));
assert.ok(SHIFTS.length, `No such patrol shift: ${only}`);

const B = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15 };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Runs before the game's own scripts: the pad, and a recorder of every frame, phase and debrief the page sees. */
function install() {
  if (!localStorage.getItem('powderhounds.settings.v1')) localStorage.setItem('powderhounds.settings.v1', JSON.stringify({ sound: false, hintSeen: true }));
  const pad = window.testPad = { axes: [0, 0, 0, 0], buttons: Array(17).fill(0), reads: 0 };
  Object.defineProperty(navigator, 'getGamepads', { value: () => {
    pad.reads++;
    return [{ id: 'Xbox simulated', index: 0, mapping: 'standard', connected: true, axes: pad.axes,
      buttons: pad.buttons.map((value) => ({ value, pressed: value >= .5, touched: value > 0 })), timestamp: performance.now() }];
  } });
  const watch = window.evacWatch = { frames: [], phases: [], debriefs: 0, debriefUp: false, delivered: [], prompts: [], hands: {}, segment: 'boot', drive: null, samples: [] };
  let last = 0;
  const tick = (now) => {
    requestAnimationFrame(tick);
    const game = window.__powderhounds;
    if (!game) return;
    const s = game.state;
    if (last) watch.frames.push({ segment: watch.segment, ms: now - last });
    last = now;
    if (watch.phases.at(-1)?.phase !== s.phase) watch.phases.push({ phase: s.phase, clock: s.clock.shift, seed: game.seed });
    const up = !!document.querySelector('.overlay--debrief');
    if (up && !watch.debriefUp) watch.debriefs++;
    watch.debriefUp = up;
    if (s.facts.deliveredAt !== null && watch.delivered.at(-1) !== s.facts.deliveredAt) watch.delivered.push(s.facts.deliveredAt);
    // Each thing offered to A, the first time it is offered that way: what it says, and whether it is locked.
    const prompt = document.querySelector('.prompt[data-act="interact"]');
    const text = prompt?.textContent?.replace(/\s+/g, ' ').trim();
    if (text && !watch.prompts.some((p) => p.text === text)) watch.prompts.push({ text, locked: prompt.classList.contains('prompt--locked'), clock: +s.clock.shift.toFixed(2), segment: watch.segment });
    watch.drive?.(now, game, s);
  };
  requestAnimationFrame(tick);
}

/**
 * The driver's hands, in the page so that they keep up with the frames: each frame it looks at where the snowcat is
 * and which way it points, and moves the left stick and the two triggers. It reads the road, never the rules, and
 * touches nothing but the pad. `plan` is the road as the navigation shows it, a line of points to the unloading bay.
 */
function installDriver({ route, bay, top }) {
  const watch = window.evacWatch;
  const pad = window.testPad;
  const lengths = [0];
  for (let i = 1; i < route.length; i++) lengths.push(lengths[i - 1] + Math.hypot(route[i].x - route[i - 1].x, route[i].y - route[i - 1].y));
  const total = lengths.at(-1);
  const at = (along) => {
    const d = Math.max(0, Math.min(total, along));
    let i = 1;
    while (i < route.length - 1 && lengths[i] < d) i++;
    const span = lengths[i] - lengths[i - 1] || 1;
    const t = (d - lengths[i - 1]) / span;
    return { x: route[i - 1].x + (route[i].x - route[i - 1].x) * t, y: route[i - 1].y + (route[i].y - route[i - 1].y) * t };
  };
  let along = 0;
  const locate = (p) => {
    // Forward only, and not far: a road that doubles back beside itself is not jumped across.
    let best = along;
    let near = Infinity;
    // The last point looked at is the end of the reach itself, so the end of the road can be arrived at.
    const far = Math.min(total, along + 160);
    for (let d = Math.max(0, along - 20); ; d = Math.min(far, d + 4)) {
      const q = at(d);
      const gap = Math.hypot(q.x - p.x, q.y - p.y);
      if (gap < near) {
        near = gap;
        best = d;
      }
      if (d >= far) break;
    }
    along = best;
    return near;
  };
  const turnTo = (heading, from, to) => {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const fx = Math.cos(heading);
    const fy = Math.sin(heading);
    return Math.atan2(fx * dy - fy * dx, fx * dx + fy * dy);
  };
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const driver = window.evacDriver = { mode: 'hands-off', cap: 1, stopAt: null, along: 0, total, off: 0, done: false };
  let sampled = 0;
  let before = null;
  watch.drive = (now, game, s) => {
    const m = s.cat.motion;
    if (s.player.mode !== 'snowcat' || !m) return;
    const pos = s.cat.pos;
    const heading = Math.atan2(s.cat.facing.y, s.cat.facing.x);
    driver.off = locate(pos);
    driver.along = along;
    let steer = 0;
    let rt = 0;
    let lt = 0;
    if (driver.mode === 'drive') {
      const speed = m.speed;
      const reach = clamp(46 + Math.abs(speed) * 0.7, 46, 110);
      const turn = turnTo(heading, pos, at(along + reach));
      // The bend coming: how far the road ahead has turned from the way the machine points.
      const bend = Math.abs(turnTo(heading, at(along + reach), at(along + reach + 90)));
      const left = (driver.stopAt ?? total) - along;
      if (left <= 2) {
        // Where it is to stand: off the throttle, and on the brake only while it is still rolling forward.
        lt = speed > 4 ? 1 : 0;
        if (Math.abs(speed) < 1) driver.done = true;
      } else if (Math.abs(turn) > 0.9) {
        steer = Math.sign(turn);
        lt = speed > 8 ? 0.7 : 0;
      } else {
        let pace = top * driver.cap * (1 - 0.7 * clamp(Math.abs(turn) / 0.9, 0, 1)) * (1 - 0.45 * clamp(bend / 1.2, 0, 1));
        // Late on the brake for a stop: it is held at pace until the last of the road, and pulled up on LT.
        pace = Math.min(pace, Math.max(9, Math.sqrt(2 * 100 * Math.max(0, left - 10))));
        steer = clamp(turn * 2.4, -1, 1);
        if (speed > pace + 4) lt = clamp((speed - pace) / 24, 0.25, 1);
        else rt = clamp(pace / top, 0, 1);
      }
    } else if (driver.mode === 'brake') {
      lt = m.speed > 4 ? 1 : 0;
      if (Math.abs(m.speed) < 1) driver.done = true;
    }
    if (driver.mode !== 'free') {
      pad.axes = [steer, 0, pad.axes[2], pad.axes[3]];
      pad.buttons[7] = rt;
      pad.buttons[6] = lt;
    }
    // Every frame at the sticks, added up for the part of the drive it belongs to. The machine's side of it is what
    // the last frame's hands did: this runs before the game's own step.
    const t = watch.hands[watch.segment] ??= { frames: 0, units: 0, rtFullFrames: 0, rtPartFrames: 0, ltFrames: 0, rightFrames: 0, leftFrames: 0, throttleMax: 0, brakeMax: 0, steerMax: 0, steerMin: 0, speedMax: 0, speedMin: 0, shedOnLt: 0, followingFrames: 0, targetFrames: 0, restFrames: 0, offMax: 0 };
    const held = { lx: pad.axes[0], rt: pad.buttons[7], lt: pad.buttons[6] };
    t.frames++;
    if (before && before.segment === watch.segment) {
      t.units += Math.max(0, along - before.along);
      if (before.lt > 0.2 && before.speed > 0) t.shedOnLt += Math.max(0, before.speed - m.speed);
    }
    if (held.rt >= 0.9) t.rtFullFrames++;
    else if (held.rt > 0.05) t.rtPartFrames++;
    if (held.lt > 0.2) t.ltFrames++;
    if (held.lx > 0.3) t.rightFrames++;
    if (held.lx < -0.3) t.leftFrames++;
    if (held.lx === 0 && held.rt === 0 && held.lt === 0) t.restFrames++;
    t.throttleMax = Math.max(t.throttleMax, m.throttle);
    t.brakeMax = Math.max(t.brakeMax, m.brake);
    t.steerMax = Math.max(t.steerMax, m.steer);
    t.steerMin = Math.min(t.steerMin, m.steer);
    t.speedMax = Math.max(t.speedMax, m.speed);
    t.speedMin = Math.min(t.speedMin, m.speed);
    t.offMax = Math.max(t.offMax, driver.off);
    if (game.controls.riding) t.followingFrames++;
    if (s.player.moveTarget !== null) t.targetFrames++;
    before = { segment: watch.segment, along, speed: m.speed, lt: held.lt };
    if (now - sampled >= 240) {
      sampled = now;
      watch.samples.push({
        segment: watch.segment, mode: driver.mode, wall: Math.round(now), clock: +s.clock.shift.toFixed(2),
        x: +pos.x.toFixed(1), y: +pos.y.toFixed(1), heading: +heading.toFixed(3), speed: +m.speed.toFixed(1),
        along: Math.round(along), off: +driver.off.toFixed(1), bay: +Math.hypot(pos.x - bay.x, pos.y - bay.y).toFixed(1),
        pad: { lx: +pad.axes[0].toFixed(2), rt: +pad.buttons[7].toFixed(2), lt: +pad.buttons[6].toFixed(2), rx: +pad.axes[2].toFixed(2), r3: pad.buttons[11] },
        machine: { steer: +m.steer.toFixed(2), throttle: +m.throttle.toFixed(2), brake: +m.brake.toFixed(2), reverse: m.reverse, status: m.status },
        following: game.controls.riding, target: s.player.moveTarget !== null, view: game.view, camera: game.catCamera.shown,
      });
    }
  };
}

class Pad {
  constructor(page) { this.page = page; }
  async set(change, reads = 2) {
    const target = await this.page.evaluate(({ change, B, reads }) => {
      const p = window.testPad;
      if (change.axes) p.axes = change.axes;
      for (const [name, index] of Object.entries(B)) if (change[name] !== undefined) p.buttons[index] = change[name];
      return p.reads + reads;
    }, { change, B, reads });
    await this.page.waitForFunction((n) => window.testPad.reads >= n, target);
  }
  async press(name) {
    await this.set({ [name]: 1 });
    await this.set({ [name]: 0 });
  }
  rest() { return this.set({ axes: [0, 0, 0, 0], lt: 0, rt: 0, rs: 0, a: 0 }); }
  /** Step the menu's focus to a control and press A on it, as gamepad-check does. */
  async choose(selector) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const step = await this.page.evaluate((q) => {
        const from = document.activeElement;
        if (from?.matches(q)) return 'here';
        const root = document.querySelector('.hud-overlay .overlay') || document.querySelector('#hud');
        const visible = (el) => !el.disabled && el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
        const list = [...(root?.querySelectorAll('button, a[href], input[type=range], input[type=checkbox], select') ?? [])].filter(visible);
        const to = list.findIndex((el) => el.matches(q));
        if (to < 0) return `missing ${q}`;
        return (to - list.indexOf(from) + list.length) % list.length > list.length / 2 ? 'up' : 'down';
      }, selector);
      if (step === 'here') return this.press('a');
      if (step.startsWith('missing')) throw new Error(step);
      await this.press(step);
    }
    throw new Error(`The controller could not reach ${selector}`);
  }
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const round = (v, n = 1) => Math.round(v * 10 ** n) / 10 ** n;
const stats = (list) => {
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const pick = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const mean = list.reduce((a, b) => a + b, 0) / list.length;
  return { frames: list.length, meanMs: round(mean), medianMs: round(pick(0.5)), p95Ms: round(pick(0.95)), maxMs: round(sorted.at(-1)), meanFps: round(1000 / mean, 2) };
};

async function playShift(browser, shift, dir, held) {
  const context = held.context = await browser.newContext({ viewport: { width: W, height: H }, reducedMotion: 'no-preference', recordVideo: { dir, size: { width: W, height: H } } });
  const page = held.page = await context.newPage();
  // Software WebGL draws the snowcat's cameras at a few frames a second, and the game's clock runs with the frames.
  page.setDefaultTimeout(240_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|shader.*(fail|invalid)/i.test(m.text())) errors.push(m.text()); });
  // No hot reloads: a file saved under the dev server must not restart the game in the middle of the check.
  await page.routeWebSocket('**', () => {});
  await page.addInitScript(install);
  const url = new URL(base);
  url.searchParams.set('fixture', 'moxie');
  url.searchParams.set('seed', shift.seed);
  const started = Date.now();
  const pad = new Pad(page);
  const until = (fn, value = null, timeout = undefined) => page.waitForFunction(fn, value, timeout ? { timeout } : undefined);
  const frames = (n = 3) => page.evaluate(async (count) => { for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame); }, n);
  const segment = (name) => page.evaluate((n) => { window.evacWatch.segment = n; }, name);
  const shots = [];
  const shot = async (name, caption) => {
    await frames(2);
    const file = `${shift.tag}-${String(shots.length + 1).padStart(2, '0')}-${name}.png`;
    await page.screenshot({ path: join(dir, file) });
    shots.push({ file, caption, atMs: Date.now() - started });
  };
  const look = () => page.evaluate(() => {
    const game = window.__powderhounds;
    const s = game.state;
    const text = (q) => document.querySelector(q)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const chase = game.fieldPerformance.chase;
    return {
      phase: s.phase, clock: s.clock.shift, mode: s.player.mode, pos: { ...s.player.pos }, view: game.view,
      cat: { state: s.cat.state, status: s.cat.status, pos: { ...s.cat.pos }, heading: Math.atan2(s.cat.facing.y, s.cat.facing.x), speed: s.cat.motion?.speed ?? null, motion: s.cat.motion?.status ?? null },
      patient: s.patient ? { carrier: s.patient.carrier, pos: { ...s.patient.pos }, stabilized: s.patient.stabilized, vitality: s.patient.vitality } : null,
      facts: { deliveredAt: s.facts.deliveredAt, evacMode: s.facts.evacMode, loadedAt: s.facts.cat.loadedAt, loadedWhere: s.facts.cat.loadedWhere, driveDistance: s.facts.cat.driveDistance },
      people: s.people.map((p) => p.status),
      camera: { cat: { ...game.catCamera }, lead: { mode: game.leadCamera.mode, shown: game.leadCamera.shown, chosen: game.leadCamera.chosen } },
      chase: chase ? { active: chase.active, subject: chase.subject, seat: chase.seat, mix: chase.mix, boom: chase.boom, width: chase.width, height: chase.height, drawMs: chase.drawMs, triangles: chase.triangles, drawCalls: chase.drawCalls } : null,
      onScreen: game.project(s.cat.pos),
      controller: game.controller.active, following: game.controls.riding, target: s.player.moveTarget !== null,
      prompt: text('.prompt[data-act="interact"]'), promptLocked: !!document.querySelector('.prompt--locked[data-act="interact"]'),
      dash: text('[data-key="cat-dash"]'), legend: text('.pad-prompts'), navcard: text('.navcard'),
      toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent.trim()),
      debriefs: document.querySelectorAll('.overlay--debrief').length,
      map: { mode: game.map.mode, software: game.map.software, gpu: game.map.gpu },
      waypoint: s.waypoint?.label ?? null,
    };
  });

  // --- Start Patrol, on the pad -------------------------------------------------------------------------------------
  await page.goto(url.href);
  await until(() => !document.querySelector('#start-patrol')?.disabled && !!window.__powderhounds && !!window.__powderhoundsFixture);
  assert.equal(await page.evaluate(() => window.__powderhounds.seed), shift.seed);
  await segment('title');
  await pad.press('a');
  await until(() => window.__powderhounds.controller.active);
  if (await page.evaluate(() => window.__powderhounds.title)) await pad.press('a');
  await until(() => !window.__powderhounds.title);
  await until(() => !!document.querySelector('.overlay--board'));
  await pad.press('b');
  await until(() => !document.querySelector('.overlay--board'));
  const opened = await look();
  assert.equal(opened.phase, 'briefing');
  assert.equal(opened.controller, true, 'the simulated pad is the input in use');

  // --- The morning, the slide, the search and the rescue: the scripted patroller, on the live simulation --------------
  await segment('scripted-shift');
  const stages = [];
  const stage = async (name, body) => {
    const t0 = Date.now();
    const result = await page.evaluate(body, shift.plan);
    const now = await look();
    stages.push({ stage: name, phase: now.phase, clock: round(now.clock, 2), wallMs: Date.now() - t0, people: now.people, ...result });
    await frames(3);
    return now;
  };
  await stage('briefing', async (plan) => {
    const { briefing } = await import('/powderhounds/tests/shift.ts');
    const sim = window.__powderhoundsFixture;
    briefing(sim, plan);
    return { zones: Object.fromEntries(Object.entries(sim.state.zones).map(([id, z]) => [id, z.status])) };
  });
  await until(() => window.__powderhounds.state.phase !== 'briefing');
  if ((await look()).view !== 'field') await pad.press('view');
  await until(() => window.__powderhounds.view === 'field' && window.__powderhounds.camera.blend < 0.04);
  await stage('opening', async (plan) => {
    const { opening } = await import('/powderhounds/tests/shift.ts');
    const { Autopilot } = await import('/powderhounds/src/sim/autopilot.ts');
    const sim = window.__powderhoundsFixture;
    const run = window.evacRun = { sim, pilot: new Autopilot(sim) };
    opening(run, plan);
    return { incident: !!sim.state.incident };
  });
  await shot('incident', 'The slide is called in: the incident, after the scripted morning');
  await stage('respond', async (plan) => {
    const { respond } = await import('/powderhounds/tests/shift.ts');
    window.evacApproach = respond(window.evacRun, plan);
    return { approach: window.evacApproach };
  });
  await stage('search-and-rescue', async (plan) => {
    const { rescueEveryone } = await import('/powderhounds/tests/shift.ts');
    const sim = window.evacRun.sim;
    const rescued = [];
    rescueEveryone(window.evacRun, plan, (n) => rescued.push({ n, clock: sim.state.clock.shift }));
    return { rescued, catCalledAt: sim.state.facts.cat.calledAt };
  });
  await shot('patient-packaged', 'Everyone found, dug out and stabilised: the patient packaged in the sled');
  const bench = await stage('tow-to-bench', async () => {
    const { towToBench } = await import('/powderhounds/tests/shift.ts');
    towToBench(window.evacRun, window.evacApproach);
    // The patroller's hands come off here, and it is not used again.
    const sim = window.evacRun.sim;
    sim.setMoveInput({ x: 0, y: 0 });
    sim.setMoveTarget(null);
    delete window.evacRun;
    return {};
  });
  assert.equal(bench.phase, 'evacuation', 'the rescue was played through to the evacuation');
  assert.equal(bench.mode, 'towing', 'the Lead is towing the packaged patient');
  assert.equal(bench.patient?.carrier, 'sled');
  assert.ok(bench.people.every((status) => status === 'rescued'), 'everyone the slide caught is out');
  assert.equal(bench.facts.deliveredAt, null);
  assert.equal(bench.debriefs, 0);
  console.log(`  ${shift.seed}: scripted to Bowl Bench at ${Math.round(bench.clock)} s of shift (${stages.map((s) => `${s.stage} ${s.wallMs} ms`).join(', ')}); ${bench.map.software ? 'software' : 'hardware'} WebGL (${bench.map.gpu})`);

  // --- Beside the snowcat, on the pad: load the patient, then take the sticks ---------------------------------------
  await segment('load');
  await until(() => window.__powderhounds.state.cat.state === 'waiting');
  // Walk the sled the last few steps up to the machine on the left stick. From above, the stick is read north-up.
  const walk = await look();
  const toCat = { x: walk.cat.pos.x - walk.pos.x, y: walk.cat.pos.y - walk.pos.y };
  const far = Math.hypot(toCat.x, toCat.y) || 1;
  await pad.set({ axes: [toCat.x / far, toCat.y / far, 0, 0] });
  await until((from) => Math.hypot(window.__powderhounds.state.player.pos.x - from.x, window.__powderhounds.state.player.pos.y - from.y) > 8, walk.pos);
  await pad.rest();
  await until(() => /Load the patient into the snowcat/.test(document.querySelector('.prompt[data-act="interact"]')?.textContent ?? ''));
  const beside = await look();
  assert.equal(beside.mode, 'towing');
  assert.equal(beside.promptLocked, false, 'loading is offered beside the waiting snowcat');
  assert.ok(dist(beside.pos, walk.pos) > 8, 'the left stick walked the Lead and the sled');
  await shot('load-prompt', 'Beside the waiting snowcat at Bowl Bench: A loads the patient');
  await pad.press('a');
  await until(() => window.__powderhounds.state.patient?.carrier === 'snowcat');
  await frames(4);
  const loaded = await look();
  assert.equal(loaded.mode, 'foot', 'loading secures the patient and leaves the Lead on the snow');
  assert.equal(loaded.cat.state, 'waiting');
  assert.equal(loaded.facts.loadedWhere, 'Bowl Bench');
  assert.match(loaded.prompt, /Drive Evacuation Snowcat/, 'the sticks are offered as a step of their own');
  assert.equal(loaded.promptLocked, false);
  assert.equal(loaded.camera.cat.shown, null);
  await shot('patient-secured', 'Patient secured aboard; the Lead still on the snow: A takes the sticks');
  await pad.press('a');
  await until(() => window.__powderhounds.state.player.mode === 'snowcat');
  await segment('cab-seated');
  const seatedAt = Date.now();
  await until(() => window.__powderhounds.catCamera.shown === 'cab' && window.__powderhounds.fieldPerformance.chase?.mix === 1);
  const cabUpMs = Date.now() - seatedAt;
  await frames(4);
  const seated = await look();
  assert.equal(seated.cat.state, 'driven');
  assert.deepEqual(seated.cat.pos, loaded.cat.pos, 'taking the sticks does not move the machine');
  assert.equal(seated.cat.speed, 0);
  assert.equal(seated.camera.lead.chosen, false, 'no camera was ever picked for the Lead');
  assert.equal(seated.camera.cat.picked, 'cab', "nor for the snowcat: the Driver's Seat is where it opens");
  assert.equal(seated.camera.cat.shown, 'cab', "and the Driver's Seat is the picture on screen");
  assert.equal(seated.chase.subject, 'cat');
  assert.equal(seated.chase.seat, 'cab');
  assert.equal(seated.chase.boom, 0, 'the lens is at the driver\'s eyes');
  assert.equal(seated.camera.lead.shown, false, 'the Lead\'s own camera is not the one on screen');
  // Software WebGL leaves the Lead the view from above. The seat is drawn all the same, with Third-Person Follow never picked.
  if (seated.map.software) assert.notEqual(seated.camera.lead.mode, 'follow');
  assert.match(seated.dash, /0 ?km\/h/, 'the dash reads the speed');
  assert.match(seated.dash, /N/);
  assert.match(seated.dash, /Patient aboard/);
  for (const word of ['Steer', 'Throttle', 'Brake / Reverse', 'Glance', 'Outside']) assert.match(seated.legend, new RegExp(word), `the controller row lists ${word}`);
  assert.match(seated.navcard, /To Base Aid Station/, 'the navigation card names where the patient is going');
  assert.equal(seated.prompt, null, 'nothing is offered to A at the bench');

  // The road as the navigation marks it, for the hands to follow. Read once; nothing is written to the game.
  const road = await page.evaluate(async () => {
    const { planDriveToBay } = await import('/powderhounds/src/sim/autopilot.ts');
    const { AID_UNLOAD, EVAC } = await import('/powderhounds/src/sim/evacuation.ts');
    const { SNOWCAT_DRIVE } = await import('/powderhounds/src/sim/snowcat-drive.ts');
    const { EDGES, LANDMARKS, LIFT, NODES } = await import('/powderhounds/src/sim/resort.ts');
    const { closestPointOnPolyline } = await import('/powderhounds/src/sim/geometry.ts');
    const sim = window.__powderhoundsFixture;
    const shut = sim.blockedSnowcatEdges();
    const route = planDriveToBay(sim.state.cat.pos, shut).filter((p, i, all) => i === 0 || Math.hypot(p.x - all[i - 1].x, p.y - all[i - 1].y) > 1);
    const connector = EDGES.find((e) => e.id === 'aid-station-y');
    const fork = connector ? closestPointOnPolyline(NODES[connector.a], route) : null;
    return { route, shut: [...shut], fork, queue: LIFT.base, bay: { x: AID_UNLOAD.center.x, y: AID_UNLOAD.center.y, radius: AID_UNLOAD.radius, heading: AID_UNLOAD.heading }, door: { ...AID_UNLOAD.handoff }, corridor: EVAC.catCorridor, deliverRange: EVAC.deliverRange, unloadSpeed: EVAC.unloadSpeed, top: SNOWCAT_DRIVE.topSpeed, aidStation: LANDMARKS['aid-station'].pos };
  });
  const total = road.route.slice(1).reduce((sum, p, i) => sum + dist(p, road.route[i]), 0);
  assert.ok(total > 3000, `a real road to drive (${Math.round(total)} units)`);
  assert.ok(dist(road.route.at(-1), road.bay) < 1, 'the road ends in the marked bay');
  assert.ok(dist(road.bay, road.door) > 300, `the bay is out at the head of the approach, well off the Aid Station (${Math.round(dist(road.bay, road.door))} units from its door)`);
  assert.ok(road.route.every((p) => dist(p, road.door) > 300), 'and the road to it goes no nearer the building');
  await page.evaluate(installDriver, { route: road.route, bay: road.bay, top: road.top });

  const driver = (change) => page.evaluate((c) => { Object.assign(window.evacDriver, c); }, change);
  const legs = [];
  /** Drive by hand to a point along the road and stand there. Every input is the pad's: left stick, RT, LT. */
  const drive = async (name, to, { cap = 1, shotAt = null, shotName = null, caption = null } = {}) => {
    await segment(name);
    const before = await look();
    const from = await page.evaluate(() => window.evacDriver.along);
    const wall = Date.now();
    await driver({ mode: 'drive', stopAt: to, cap, done: false });
    let taken = shotAt === null;
    let top = 0;
    for (;;) {
      const now = await page.evaluate(() => {
        const d = window.evacDriver;
        const s = window.__powderhounds.state;
        return { done: d.done, along: d.along, speed: s.cat.motion.speed, status: s.cat.motion.status, reason: s.cat.motion.reason, mode: s.player.mode, following: window.__powderhounds.controls.riding, target: s.player.moveTarget !== null };
      });
      top = Math.max(top, now.speed);
      assert.equal(now.mode, 'snowcat');
      assert.equal(now.status, 'driving', `${name}: held at ${Math.round(now.along)} of ${Math.round(total)}: ${now.reason}`);
      assert.ok(!now.following && !now.target, `${name}: nothing is following a route for the driver`);
      if (!taken && now.along >= shotAt && now.speed > 25) {
        await shot(shotName, caption);
        taken = true;
      }
      if (now.done) break;
      assert.ok(Date.now() - wall < 900_000, `${name}: still ${Math.round(to - now.along)} units short after fifteen minutes`);
      await sleep(150);
    }
    assert.ok(taken, `${name}: never got up to pace for its picture`);
    await driver({ mode: 'hands-off' });
    await frames(3);
    const after = await look();
    assert.ok(Math.abs(after.cat.speed) < 1.5, `${name}: standing at the end of it`);
    legs.push({ leg: name, hands: 'simulated pad: left stick, RT, LT', camera: after.camera.cat.shown, fromUnits: Math.round(from), toUnits: Math.round(to), topSpeed: round(top), simSeconds: round(after.clock - before.clock), wallMs: Date.now() - wall });
    return after;
  };
  /** A click of the right stick: the other of the snowcat's two cameras. */
  const camera = async (to) => {
    await pad.press('rs');
    await until((mode) => window.__powderhounds.catCamera.shown === mode && window.__powderhounds.fieldPerformance.chase?.mix === 1, to);
    await frames(to === 'exterior' ? 20 : 4);
    const now = await look();
    assert.equal(now.camera.cat.picked, to, 'the snowcat\'s camera is the one that changed, and is remembered');
    assert.equal(now.chase.seat, to);
    assert.equal(now.camera.lead.mode, seated.camera.lead.mode, 'the Lead\'s own camera is as it was');
    if (to === 'exterior') {
      assert.ok(now.chase.boom > 120, `the camera stands off behind the machine (${Math.round(now.chase.boom)} units)`);
      assert.ok(now.onScreen.x > W * 0.2 && now.onScreen.x < W * 0.8 && now.onScreen.y > H * 0.2 && now.onScreen.y < H, 'with the machine in the picture');
      assert.match(now.legend, /Cab/, 'the controller row says a click goes back to the cab');
      assert.ok(now.toasts.some((t) => /Camera: Exterior Follow/.test(t)), 'one line says which camera it is');
    } else {
      assert.equal(now.chase.boom, 0, 'back in the seat');
      assert.match(now.legend, /Outside/);
    }
    return now;
  };
  const toMap = async () => {
    await segment('operations-map');
    const before = await look();
    await pad.press('view');
    await until(() => window.__powderhounds.view === 'ops' && window.__powderhounds.camera.blend > 0.96);
    await frames(12);
    const map = await look();
    assert.match(map.navcard, /Snowcat route/, 'the card stays up on the Operations Map, in full');
    assert.match(map.navcard, /Base Aid Station/);
    assert.ok(dist(map.cat.pos, before.cat.pos) < 2 && Math.abs(map.cat.speed) < 1, 'with the map open the machine stands');
    const seen = await page.evaluate((aid) => ({ cat: window.__powderhounds.project(window.__powderhounds.state.cat.pos), aid: window.__powderhounds.project(aid) }), road.bay);
    for (const at of [seen.cat, seen.aid]) assert.ok(at.x > 0 && at.x < W && at.y > 0 && at.y < H, 'the snowcat and the Base Aid Station are both on the map');
    return map;
  };
  const fromMap = async () => {
    await pad.press('view');
    await until(() => window.__powderhounds.view === 'field' && window.__powderhounds.camera.blend < 0.04 && window.__powderhounds.catCamera.shown !== null && window.__powderhounds.fieldPerformance.chase?.mix === 1);
    await frames(4);
  };

  // --- Driver's Seat: turn round on the spot and out along the High Traverse ------------------------------------------
  // Exercise both directions independently of which way this seed's route first curves.
  await segment('manual-steering');
  await driver({ mode: 'free' });
  for (const sign of [-1, 1]) {
    const heading = (await look()).cat.heading;
    await pad.set({ axes: [sign, 0, 0, 0] });
    await until(({ heading, sign }) => {
      const difference = window.__powderhounds.state.cat.motion.heading - heading;
      return sign * Math.atan2(Math.sin(difference), Math.cos(difference)) > .24;
    }, { heading, sign });
    await pad.set({ axes: [0, 0, 0, 0] });
    await frames(4);
  }
  await driver({ mode: 'hands-off' });
  assert.ok(dist((await look()).cat.pos, seated.cat.pos) < 4, 'left and right steer the tracks at a standstill');

  const first = shift.assist ? 640 : 900;
  const out = await drive('manual-cab-1', first, { shotAt: 300, shotName: 'cab-driving', caption: "Driver's Seat, under way on the High Traverse: left stick steering, RT throttle" });
  assert.equal(out.camera.cat.shown, 'cab');
  assert.ok(out.facts.driveDistance > first * 0.8, 'the drive is counted');
  const turned = Math.abs(Math.atan2(Math.sin(out.cat.heading - seated.cat.heading), Math.cos(out.cat.heading - seated.cat.heading)));
  assert.ok(turned > 1.5, `it was turned round to leave the bench (${turned.toFixed(2)} rad)`);

  // The right stick turns the driver's head and nothing else.
  await segment('cab-glance');
  await pad.set({ axes: [0, 0, 1, 0] });
  await until(() => window.__powderhounds.catCamera.yaw > 1);
  const glance = await look();
  assert.ok(dist(glance.cat.pos, out.cat.pos) < 2 && Math.abs(glance.cat.heading - out.cat.heading) < 0.02, 'a glance does not move or turn the machine');
  await shot('cab-glance-right', "Driver's Seat, standing: the right stick glances out of the side glass");
  await pad.set({ axes: [0, 0, 0, 0] });
  await until(() => window.__powderhounds.catCamera.yaw === 0 && !window.__powderhounds.catCamera.looking);
  let reverse = null;
  if (!shift.assist) {
    // A held R3 looks behind for as long as it is held, and is not a click.
    await pad.set({ rs: 1 });
    await until(() => Math.abs(window.__powderhounds.catCamera.yaw) > 2.2);
    await shot('cab-look-behind', "Driver's Seat: R3 held, looking back up the road");
    await pad.set({ rs: 0 });
    await until(() => window.__powderhounds.catCamera.yaw === 0);
    assert.equal((await look()).camera.cat.picked, 'cab', 'letting go is not a click: the camera is the one it was');
    // LT held at a standstill backs it up; let go, it stops.
    await segment('manual-reverse');
    await driver({ mode: 'free' });
    await pad.set({ lt: 1 });
    await until(() => (window.__powderhounds.state.cat.motion?.speed ?? 0) < -8);
    await until((from) => Math.hypot(window.__powderhounds.state.cat.pos.x - from.x, window.__powderhounds.state.cat.pos.y - from.y) > 12, out.cat.pos);
    const backing = await look();
    assert.match(backing.dash, /R/, 'the dash says reverse');
    assert.ok(Math.abs(backing.cat.heading - out.cat.heading) < 0.1, 'and the machine has not turned round to do it');
    const ahead = { x: Math.cos(out.cat.heading), y: Math.sin(out.cat.heading) };
    const went = (backing.cat.pos.x - out.cat.pos.x) * ahead.x + (backing.cat.pos.y - out.cat.pos.y) * ahead.y;
    assert.ok(went < -10, `it backed up along its own line (${went.toFixed(1)} units)`);
    await shot('cab-reversing', "Driver's Seat: LT held from a standstill, backing up");
    await pad.set({ lt: 0 });
    await until(() => Math.abs(window.__powderhounds.state.cat.motion?.speed ?? 0) < 1);
    await driver({ mode: 'hands-off' });
    reverse = { units: round(went), speed: round(backing.cat.speed) };
  }

  // --- Exterior Follow -------------------------------------------------------------------------------------------------
  await segment('camera-exterior');
  const outside = await camera('exterior');
  await shot('exterior-standing', 'Exterior Follow after a click of R3: the snowcat on its road');
  const second = shift.assist ? 1500 : 2300;
  const third = Math.min(3350, road.fork ? road.fork.along + 20 : Infinity);
  await drive('manual-exterior-1', second, { shotAt: first + 320, shotName: 'exterior-driving', caption: 'Exterior Follow, under way: the same left stick and triggers' });

  // --- The Operations Map ----------------------------------------------------------------------------------------------
  const map = await toMap();
  let assisted = null;
  if (shift.assist) {
    // Mark the Base Aid Station with the map cursor: the right stick aims it, Y sets the waypoint.
    // The stick is eased off as the cursor closes, and the cursor is only taken as there once it has stopped there.
    const aim = () => page.evaluate((p) => ({ at: window.__powderhounds.controller.cursor, target: window.__powderhounds.project(p) }), road.aidStation);
    for (let i = 0; ; i++) {
      assert.ok(i < 240, 'the map cursor reached the Base Aid Station');
      const { at, target } = await aim();
      if (!at) {
        await pad.set({});
        continue;
      }
      const d = dist(at, target);
      if (d < 6) {
        await pad.set({ axes: [0, 0, 0, 0] }, 4);
        const rested = await aim();
        if (rested.at && dist(rested.at, rested.target) < 9) break;
        continue;
      }
      const push = 0.2 + 0.8 * Math.max(0.05, Math.min(1, d / 260));
      await pad.set({ axes: [0, 0, ((target.x - at.x) * push) / d, ((target.y - at.y) * push) / d] }, 1);
    }
    await pad.set({ axes: [0, 0, 0, 0] });
    await pad.press('y');
    await until(() => window.__powderhounds.state.waypoint?.label === 'Base Aid Station', undefined, 20000).catch(async () => {
      assert.fail(`Y on the Base Aid Station set its waypoint; the waypoint is ${JSON.stringify(await page.evaluate(() => window.__powderhounds.state.waypoint))}`);
    });
    await frames(6);
    await shot('operations-map', 'Operations Map from the snowcat: the route card, and the waypoint set on the Base Aid Station with the pad cursor');
    await fromMap();

    // --- Follow Route, from the controller's commands: the game drives, the hands are off --------------------------
    await segment('follow-route-menu');
    await pad.press('up');
    const ride = '[data-act="pad-command"][data-id="ride"]';
    await until((q) => /Follow Route/.test(document.querySelector(q)?.textContent ?? ''), ride);
    await pad.choose(ride);
    await until(() => window.__powderhounds.controls.riding && window.__powderhounds.state.player.moveTarget !== null);
    await segment('follow-route-assist');
    const began = await look();
    assert.ok(began.toasts.some((t) => /Following the route toward Base Aid Station/.test(t)), 'the game says it is following the route');
    // Cover a full assisted stretch, then drive the shorter Y approach by hand.
    const upTo = 2350;
    let taken = false;
    const wall = Date.now();
    for (;;) {
      const now = await page.evaluate(() => {
        const s = window.__powderhounds.state;
        const p = window.testPad;
        return { along: window.evacDriver.along, speed: s.cat.motion.speed, status: s.cat.motion.status, reason: s.cat.motion.reason, following: window.__powderhounds.controls.riding, pad: [p.axes[0], p.buttons[7], p.buttons[6]] };
      });
      assert.deepEqual(now.pad, [0, 0, 0], 'the stick and both triggers are at rest while the route is followed');
      assert.equal(now.status, 'driving', `Follow Route was held at ${Math.round(now.along)}: ${now.reason}`);
      if (!taken && now.along > second + 350 && now.speed > 25) {
        await shot('follow-route', 'Follow Route: the snowcat driving itself down Homeward, stick and triggers at rest');
        taken = true;
      }
      if (now.along >= upTo) break;
      assert.ok(now.following, `Follow Route let go at ${Math.round(now.along)}, short of ${upTo}`);
      assert.ok(Date.now() - wall < 900_000, 'Follow Route is still going after fifteen minutes');
      await sleep(150);
    }
    assert.ok(taken);
    const let_ = await look();
    assisted = { fromUnits: Math.round(second), toUnits: Math.round(upTo), simSeconds: round(let_.clock - began.clock), wallMs: Date.now() - wall };
    legs.push({ leg: 'follow-route-assist', hands: 'none: Follow Route', camera: let_.camera.cat.shown, ...assisted });
    // Taking the stick and a trigger takes the machine back, at once.
    await segment('take-over');
    await driver({ mode: 'drive', stopAt: third, cap: 1, done: false });
    await until(() => !window.__powderhounds.controls.riding && window.__powderhounds.state.player.moveTarget === null);
  } else {
    await shot('operations-map', 'Operations Map from the snowcat: the route card and the road to the Base Aid Station');
    await fromMap();
  }
  assert.equal((await look()).camera.cat.shown, 'exterior', 'back from the map, the camera is the one it was');

  // --- By hand again, back in the seat, down to the flats -------------------------------------------------------------
  if (shift.assist) await drive('manual-exterior-2', third, road.fork ? {
    shotAt: road.fork.along - 110, shotName: 'signed-aid-station-fork',
    caption: 'Exterior Follow: approaching the marked Aid Station Y fork from Homeward',
  } : undefined);
  else {
    await camera('cab');
    await drive('manual-cab-2', third, { shotAt: second + 400, shotName: 'cab-homeward', caption: "Driver's Seat, coming down Homeward" });
    await camera('exterior');
  }

  // --- The marked unloading bay ----------------------------------------------------------------------------------------
  // Short of the paint: close enough to be told, not close enough to unload.
  const edge = total - (road.bay.radius + road.deliverRange) / 2;
  if (road.fork) assert.ok(road.fork.distance < 1, 'guidance goes through the Aid Station Y fork');
  const approachShot = road.fork
    ? { shotAt: Math.min(edge - 45, Math.max(third + 60, road.fork.along + 40)), shotName: 'exterior-aid-station-y', caption: 'Exterior Follow: leaving Homeward on the groomed Aid Station connector' }
    : { shotAt: third + 250, shotName: 'exterior-base-flats', caption: 'Exterior Follow: across the flats toward the Base Aid Station' };
  const short = await drive('manual-approach', edge, approachShot);
  const gap = dist(short.cat.pos, road.bay);
  assert.ok(gap > road.bay.radius && gap < road.deliverRange, `standing just outside the bay (${Math.round(gap)} units from its middle)`);
  assert.match(short.prompt, /Unload at the Base Aid Station/);
  assert.equal(short.promptLocked, true);
  assert.match(short.prompt, /Pull into the marked unloading bay first/);
  await pad.press('a');
  await frames(4);
  const refused = await look();
  assert.equal(refused.facts.deliveredAt, null, 'A outside the bay unloads nothing');
  assert.equal(refused.patient.carrier, 'snowcat');
  await shot('bay-outside', 'Stopped just short of the marked bay: Unload is offered, locked, with the reason');

  const parked = await drive('manual-bay', total, { cap: 0.5 });
  await until(() => window.__powderhounds.state.cat.status === 'Stopped in the unloading bay');
  await frames(4);
  const bay = await look();
  assert.ok(dist(bay.cat.pos, road.bay) <= road.bay.radius, `stopped in the marked bay (${Math.round(dist(bay.cat.pos, road.bay))} units from its middle, radius ${road.bay.radius})`);
  assert.ok(dist(bay.cat.pos, road.door) > 280, `and well clear of the Aid Station (${Math.round(dist(bay.cat.pos, road.door))} units from its door)`);
  assert.ok(Math.abs(bay.cat.speed) <= road.unloadSpeed);
  assert.match(bay.prompt, /Unload at the Base Aid Station/);
  assert.equal(bay.promptLocked, false, 'standing in the bay, Unload is offered');
  assert.match(bay.dash, /N/);
  assert.equal(bay.facts.deliveredAt, null);
  assert.equal(bay.phase, 'evacuation');
  const bayOnScreen = await page.evaluate((p) => window.__powderhounds.project(p), road.bay);
  assert.ok(bayOnScreen.x > 0 && bayOnScreen.x < W && bayOnScreen.y > 0 && bayOnScreen.y < H, 'the bay is in the picture');
  await shot('bay-stopped', 'Stopped in the marked unloading bay at the Base Aid Station: A unloads');
  // Standing, the right stick walks the outside camera round the machine and tips it, and it stays where it is left.
  await segment('bay-look-round');
  const behindIt = await page.evaluate(() => ({ ...window.__powderhounds.leadCamera }));
  await pad.set({ axes: [0, 0, 1, 0] });
  await until((from) => Math.abs(window.__powderhounds.leadCamera.orbit - from) > 1.1, behindIt.orbit);
  await pad.set({ axes: [0, 0, 0, 1] });
  await until((from) => Math.abs(window.__powderhounds.leadCamera.pitch - from) > 0.12, behindIt.pitch, 8000).catch(() => {});
  await pad.set({ axes: [0, 0, 0, 0] });
  await frames(12);
  const round_ = await look();
  const roundIt = await page.evaluate(() => ({ ...window.__powderhounds.leadCamera }));
  assert.ok(Math.abs(roundIt.orbit - behindIt.orbit) > 1, 'the right stick turned the outside camera round the machine');
  assert.ok(dist(round_.cat.pos, bay.cat.pos) < 1 && Math.abs(round_.cat.heading - bay.cat.heading) < 0.01, 'and the machine did not move for it');
  assert.equal(round_.promptLocked, false);
  await shot('bay-from-the-side', 'The same stop, the outside camera walked round on the right stick: the snowcat in the bay at the head of the Aid Station approach');

  // --- Unload, and the debrief, once ----------------------------------------------------------------------------------
  await segment('unload');
  await pad.press('a');
  await until(() => window.__powderhounds.state.facts.deliveredAt !== null);
  const handed = await look();
  assert.equal(handed.facts.evacMode, 'snowcat');
  assert.ok(handed.toasts.length >= 0);
  await until(() => window.__powderhounds.state.phase === 'debrief' && !!document.querySelector('.overlay--debrief'));
  await segment('debrief');
  await frames(6);
  await shot('debrief', 'The debrief, after the patient is handed over');
  // Left alone for a while: one debrief, one delivery, and the machine where it stopped.
  await frames(90);
  const end = await look();
  const debrief = await page.evaluate(() => {
    const d = window.__powderhounds.state.debrief;
    const text = (q) => document.querySelector(q)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    return {
      seed: d.seed, headline: d.headline, total: d.total, rank: d.rank,
      evac: d.connections.filter((c) => /snowcat|cat\b/i.test(`${c.cause} ${c.effect}`)).map((c) => `${c.cause} → ${c.effect}`),
      timeline: d.timeline.filter((t) => /snowcat|Aid Station/i.test(t.text)).map((t) => t.text),
      onScreen: { seed: text('.overlay--debrief .board__kicker code'), title: text('#debrief-title'), total: text('.debrief__total b') },
    };
  });
  const watch = await page.evaluate(() => {
    const w = window.evacWatch;
    return { frames: w.frames, phases: w.phases, debriefs: w.debriefs, delivered: w.delivered, samples: w.samples, prompts: w.prompts, hands: w.hands };
  });
  assert.equal(end.phase, 'debrief');
  assert.equal(end.debriefs, 1, 'one debrief on screen');
  assert.equal(watch.debriefs, 1, 'and it came up once');
  assert.equal(watch.phases.filter((p) => p.phase === 'debrief').length, 1, 'the shift went to its debrief once');
  assert.deepEqual(watch.phases.map((p) => p.phase), ['briefing', 'opening', 'incident', 'evacuation', 'debrief'].filter((p) => watch.phases.some((seen) => seen.phase === p)), 'the phases ran in order, each once');
  assert.ok(watch.phases.every((p) => p.seed === shift.seed), 'on the one shift, never restarted');
  assert.equal(watch.delivered.length, 1, 'the patient was handed over once');
  assert.equal(end.facts.deliveredAt, handed.facts.deliveredAt);
  assert.equal(end.facts.evacMode, 'snowcat');
  assert.equal(end.patient.carrier, 'snowcat');
  assert.equal(end.mode, 'snowcat');
  assert.deepEqual(end.cat.pos, handed.cat.pos, 'the machine stays where it was unloaded');
  assert.equal(debrief.seed, shift.seed);
  assert.equal(debrief.onScreen.seed, shift.seed, 'the debrief on screen is this shift\'s');
  assert.equal(debrief.onScreen.title, debrief.headline);
  assert.ok(debrief.timeline.some((t) => /delivered to the Base Aid Station by snowcat/.test(t)), 'the timeline records the delivery by snowcat');
  assert.ok(debrief.timeline.some((t) => /medical team met the snowcat in the unloading bay/.test(t)), 'and the hand-over to the Aid Station\'s medical team, from the bay to the door');
  assert.ok(dist(end.patient.pos, road.door) < 1, 'the patient is at the receiving door');
  assert.ok(watch.samples.every((sample) => dist(sample, road.door) > 280), 'the machine was never driven up to the building');
  if (road.fork) assert.ok(watch.samples.every((sample) => dist(sample, road.queue) > 190), 'the loaded snowcat stayed out of the chairlift loading area');
  assert.ok(watch.prompts.some((p) => p.locked && /Stop the snowcat before unloading/.test(p.text)), 'rolling into the bay, Unload was offered locked until it stopped');
  assert.ok(end.facts.driveDistance > total * 0.9, `the whole road was driven (${Math.round(end.facts.driveDistance)} of ${Math.round(total)} units)`);

  // --- What the hands did, from the count kept of every frame at the sticks --------------------------------------------
  const sum = (list, key) => list.reduce((total, t) => total + t[key], 0);
  const peak = (list, key) => list.reduce((most, t) => Math.max(most, t[key]), -Infinity);
  const manual = Object.entries(watch.hands).filter(([name]) => name.startsWith('manual-')).map(([, t]) => t);
  const followed = watch.hands['follow-route-assist'] ?? null;
  assert.equal(sum(manual, 'followingFrames') + sum(manual, 'targetFrames'), 0, 'by hand, no route was being followed and no place was being driven to, in any frame');
  assert.ok(sum(manual, 'rtFullFrames') > 20 && peak(manual, 'throttleMax') > 0.9 && peak(manual, 'speedMax') > 60, 'RT held down is the throttle, and the machine gets up to pace on it');
  assert.ok(sum(manual, 'rtPartFrames') > 5, 'RT part of the way down is part of the throttle');
  assert.ok(sum(manual, 'rightFrames') > 3 && peak(manual, 'steerMax') > 0.5, 'the left stick steers it right');
  assert.ok(sum(manual, 'leftFrames') > 3 && Math.min(...manual.map((t) => t.steerMin)) < -0.5, 'and left');
  assert.ok(sum(manual, 'ltFrames') > 3 && peak(manual, 'brakeMax') > 0.5 && sum(manual, 'shedOnLt') > 100, `LT is the brake: ${Math.round(sum(manual, 'shedOnLt'))} units a second of pace shed with it down`);
  assert.ok(peak(Object.values(watch.hands), 'offMax') <= road.corridor + 1, 'and it never left its road');
  if (shift.assist) {
    assert.ok(followed && followed.frames > 20, 'the assisted stretch is on record');
    assert.equal(followed.restFrames, followed.frames, 'followed for the driver with the stick and both triggers at rest in every frame');
    assert.equal(followed.followingFrames, followed.frames);
    assert.ok(followed.units > 800, `Follow Route drove ${Math.round(followed.units)} units of the road`);
  } else assert.equal(sum(Object.values(watch.hands), 'followingFrames') + sum(Object.values(watch.hands), 'targetFrames'), 0, 'on this shift nothing was ever followed for the driver');
  const byHand = sum(manual, 'units');
  const byRoute = followed?.units ?? 0;
  // Measure coverage of the actual course: the unloading bay ends the approach
  // before the station door, so a valid drive no longer covers the old mileage.
  const manualCoverage = byHand / total;
  assert.ok(manualCoverage > (shift.assist ? 0.72 : 0.98), `driven by hand: ${Math.round(byHand)} of ${Math.round(total)} units (${Math.round(manualCoverage * 100)}%)`);

  assert.deepEqual(errors, [], 'no page errors');
  const video = page.video();
  await context.close();
  const recording = `${shift.tag}-evacuation.webm`;
  await rename(await video.path(), join(dir, recording));

  const timing = {};
  for (const name of [...new Set(watch.frames.map((f) => f.segment))]) {
    if (name === 'boot' || name === 'scripted-shift') continue;
    timing[name] = stats(watch.frames.filter((f) => f.segment === name).map((f) => f.ms));
  }
  const drivingFrames = watch.frames.filter((f) => /^(manual-|follow-route-assist|take-over)/.test(f.segment)).map((f) => f.ms);
  await writeFile(join(dir, `${shift.tag}-drive-log.json`), `${JSON.stringify({ seed: shift.seed, note: 'One line every quarter second at the sticks: where the snowcat was, what the simulated pad held, what the machine did with it.', road: road.route, samples: watch.samples }, null, 1)}\n`);
  console.log(`  ${shift.seed}: ${Math.round(byHand)} units by hand${shift.assist ? `, ${Math.round(byRoute)} by Follow Route` : ''}; unloaded standing ${Math.round(dist(bay.cat.pos, road.bay))} units from the middle of the bay; debrief once: ${debrief.headline} (${Math.round(debrief.total)}, ${debrief.rank})`);
  return {
    seed: shift.seed, weather: shift.weather, plan: shift.plan,
    renderer: { webgl: seated.map.software ? 'software' : 'hardware', gpu: seated.map.gpu, chaseResolution: `${seated.chase.width}x${seated.chase.height}`, viewport: `${W}x${H}` },
    scripted: { note: 'tests/shift.ts on the live simulation: briefing, opening, respond, rescueEveryone, towToBench. Not used after Bowl Bench.', stages },
    cameras: { leadCamera: seated.camera.lead.mode, leadCameraChosen: seated.camera.lead.chosen, snowcatCameraOnTakingTheSticks: seated.camera.cat.shown, driversSeatUpMs: cabUpMs, exteriorBoomUnits: Math.round(outside.chase.boom) },
    road: { units: Math.round(total), shutSnowcatRoads: road.shut, points: road.route.length },
    legs, reverse, hands: watch.hands,
    drive: { byHandUnits: Math.round(byHand), byFollowRouteUnits: Math.round(byRoute), gameCountedUnits: Math.round(end.facts.driveDistance), loadedAt: round(end.facts.loadedAt, 2), deliveredAt: round(end.facts.deliveredAt, 2), loadToDeliverySimSeconds: round(end.facts.deliveredAt - end.facts.loadedAt) },
    bay: { radius: road.bay.radius, stoppedUnitsFromMiddle: round(dist(bay.cat.pos, road.bay)), stoppedUnitsFromAidStationDoor: round(dist(bay.cat.pos, road.door)), headingOffBay: round(Math.abs(Math.atan2(Math.sin(bay.cat.heading - road.bay.heading), Math.cos(bay.cat.heading - road.bay.heading))), 2), speedAtUnload: round(bay.cat.speed, 2), refusedOutside: 'Pull into the marked unloading bay first', refusedRolling: 'Stop the snowcat before unloading' },
    debrief: { ...debrief, timesShown: watch.debriefs, deliveries: watch.delivered.length, phases: watch.phases },
    prompts: watch.prompts,
    frameTiming: { note: 'requestAnimationFrame intervals in the page, milliseconds. The game steps at most 100 ms a frame, so below 10 frames a second its clock runs slower than the wall.', driving: stats(drivingFrames), bySegment: timing },
    screenshots: shots, recording, driveLog: `${shift.tag}-drive-log.json`, wallSeconds: round((Date.now() - started) / 1000),
  };
}

/** What a recording is, as ffprobe reads it: its size, its length and how many frames are in it. */
async function probe(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height,nb_read_frames,avg_frame_rate:format=duration,size', '-of', 'json', file]);
  const { streams: [stream], format } = JSON.parse(stdout);
  return { codec: stream.codec_name, width: stream.width, height: stream.height, frames: Number(stream.nb_read_frames), seconds: round(Number(format.duration)), bytes: Number(format.size), averageFps: round(Number(stream.nb_read_frames) / Number(format.duration), 2) };
}

await rm(work, { recursive: true, force: true });
await mkdir(work, { recursive: true });
const hashBefore = await sourceHash(resolve(outDir, '..'));
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = [];
let version;
try {
  version = browser.version();
  for (const shift of SHIFTS) {
    const dir = join(work, shift.tag);
    await mkdir(dir, { recursive: true });
    console.log(`${shift.seed} (${shift.weather})`);
    const held = {};
    try {
      results.push({ dir, ...(await playShift(browser, shift, dir, held)) });
    } catch (error) {
      // What the page had on record when it went wrong, for whoever reads the failure. Nothing is kept as evidence.
      const state = await held.page?.evaluate(() => {
        const s = window.__powderhounds?.state;
        const w = window.evacWatch;
        return { segment: w?.segment, phases: w?.phases, hands: w?.hands, prompts: w?.prompts, driver: window.evacDriver, last: w?.samples.slice(-40), phase: s?.phase, mode: s?.player.mode, cat: s?.cat, toasts: [...document.querySelectorAll('.toast')].map((t) => t.textContent.trim()) };
      }).catch((e) => ({ unreadable: String(e) }));
      await held.page?.screenshot({ path: join(dir, 'failure.png') }).catch(() => {});
      await writeFile(join(dir, 'failure.json'), `${JSON.stringify({ error: String(error?.stack ?? error), state }, null, 1)}\n`);
      await held.context?.close().catch(() => {});
      throw error;
    }
  }
} finally {
  await browser.close();
}

// Every check has passed. Only now is anything kept.
const files = [];
for (const result of results) {
  const { dir } = result;
  delete result.dir;
  const webm = join(dir, result.recording);
  const mp4 = webm.replace(/\.webm$/, '.mp4');
  // The same frames, re-encoded for players that will not open WebM. The WebM is Playwright's own recording.
  await run('ffmpeg', ['-loglevel', 'error', '-y', '-i', webm, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
  result.recordings = { playwright: { file: result.recording, ...(await probe(webm)) }, mp4: { file: result.recording.replace(/\.webm$/, '.mp4'), ...(await probe(mp4)) } };
  delete result.recording;
  for (const name of await readdir(dir)) files.push(join(dir, name));
}
const evidence = {
  check: 'PowderHounds snowcat evacuation, browser end to end',
  ranAt: new Date().toISOString(),
  url: base,
  browser: `Chrome ${version}, headless, via playwright-core`,
  input: 'navigator.getGamepads() answered with a standard-mapping snapshot ("Xbox simulated"). Not a physical controller and not a Windows Xbox driver; no vibration was felt by anyone.',
  rendering: 'Software WebGL (SwiftShader) on a machine with no graphics hardware. The frame times below are of that, and say nothing about any GPU.',
  sourceHash: { before: hashBefore, after: await sourceHash(resolve(outDir, '..')), note: 'Hash of the PowderHounds sources. If the two differ, files were being edited while the check ran; each page loaded its modules once, with hot reload shut off.' },
  shifts: results,
};
await writeFile(join(work, 'evidence.json'), `${JSON.stringify(evidence, null, 1)}\n`);
files.push(join(work, 'evidence.json'));
if (artifacts) {
  await mkdir(artifacts, { recursive: true });
  for (const file of files) await copyFile(file, join(artifacts, basename(file)));
}
for (const result of results) {
  const r = result.recordings.playwright;
  const f = result.frameTiming.driving;
  console.log(`  ${result.seed}: ${result.screenshots.length} screenshots; recording ${r.seconds} s, ${r.frames} frames at ${r.width}x${r.height}; driving frames ${f.meanFps} a second (median ${f.medianMs} ms, 95th ${f.p95Ms} ms), ${result.renderer.webgl} WebGL`);
}
console.log(`evac-check passed: ${results.map((r) => r.seed).join(', ')}${artifacts ? `; evidence in ${artifacts}` : `; evidence in ${work}`}`);
