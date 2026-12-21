// Browser integration with simulated navigator.getGamepads() snapshots. No synthetic DOM input is used
// to play; the deliberate input-source/focus checks at the end use a key and a window blur.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, dist, serveRepo } from './tour-check.mjs';

const B = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15 };
const SEEDS = ['STORMLINE-0412', 'CLEARING-0907', 'KESTREL-TOUR-0601', 'HOURGLASS-TOUR-0801'];
const map = arg('map', 'classic');
assert.ok(['classic', 'dimensional'].includes(map), 'Pass --map classic or --map dimensional');

function installController() {
  const sim = window.testPad = {
    connected: true, axes: [0, 0, 0, 0], buttons: Array(17).fill(0), reads: 0, rumble: [],
  };
  const actuator = {
    effects: ['dual-rumble'],
    type: 'dual-rumble',
    playEffect(type, options) { sim.rumble.push({ type, ...options }); return Promise.resolve('complete'); },
    reset() { sim.rumble.push({ reset: true }); return Promise.resolve('complete'); },
  };
  Object.defineProperty(navigator, 'getGamepads', { value: () => {
    sim.reads++;
    return sim.connected ? [{
      index: 0, id: 'Xbox simulated', connected: true, mapping: 'standard', axes: sim.axes,
      buttons: sim.buttons.map((value) => ({ value, pressed: value >= 0.5, touched: value > 0 })),
      vibrationActuator: actuator, timestamp: performance.now(),
    }] : [];
  } });
}

class Pad {
  constructor(page) { this.page = page; }
  async update(update, frames = 1) {
    const target = await this.page.evaluate(({ axes, button, value, connected, frames }) => {
      if (axes) window.testPad.axes = axes;
      if (button !== undefined) window.testPad.buttons[button] = value;
      if (connected !== undefined) window.testPad.connected = connected;
      return window.testPad.reads + frames;
    }, { ...update, frames });
    await this.page.waitForFunction((n) => window.testPad.reads >= n, target, { timeout: 15000 });
  }
  async press(button, frames = 1) {
    await this.update({ button: B[button], value: 1 }, frames);
    await this.update({ button: B[button], value: 0 });
  }
  async focus(selector) {
    // Up/down are sequential menu navigation, including below the visible scroll fold.
    let active;
    for (let attempt = 0; attempt < 55; attempt++) {
      active = await this.page.evaluate((q) => {
        const from = document.activeElement;
        if (from?.matches(q)) return 'at-target';
        const root = document.querySelector('.hud-overlay .overlay') || document.querySelector('#hud');
        const visible = (el) => !el.disabled && el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
        const list = [...(root?.querySelectorAll('button, a[href], input[type=range], input[type=checkbox], select') ?? [])].filter(visible);
        const to = list.findIndex((el) => el.matches(q));
        if (to < 0) return `missing ${q} (current: ${from?.outerHTML.slice(0, 170)})`;
        const forward = (to - list.indexOf(from) + list.length) % list.length;
        return forward > list.length / 2 ? 'up' : 'down';
      }, selector);
      if (active === 'at-target') return;
      if (active.startsWith('missing')) throw new Error(active);
      await this.press(active);
    }
    const element = await this.page.evaluate(() => document.activeElement?.outerHTML.slice(0, 320));
    throw new Error(`Controller could not focus ${selector}; active ${element}`);
  }
  async choose(selector) {
    await this.focus(selector);
    await this.press('a');
  }
  async state() { return this.page.evaluate(() => window.__powderhounds.state); }
  async aim(point) {
    for (let i = 0; i < 80; i++) {
      const { at, target } = await this.page.evaluate((p) => ({
        at: window.__powderhounds.controller.cursor, target: window.__powderhounds.project(p),
      }), point);
      if (!at) { await this.update({}); continue; }
      const d = dist(at, target);
      if (d < 7) break;
      const scale = Math.max(0.35, Math.min(1, d / 82));
      await this.update({ axes: [0, 0, (target.x - at.x) * scale / d, (target.y - at.y) * scale / d] }, 2);
      if (i === 79) throw new Error('Could not steer the controller map cursor onto the target');
    }
    await this.update({ axes: [0, 0, 0, 0] });
  }
  async until(predicate, arg = null, timeout = 12000) {
    await this.page.waitForFunction(predicate, arg, { timeout });
  }
}

const command = (id) => `[data-act="pad-command"][data-id="${id}"]`;
const bonusRoute = arg('bonus', null);

async function leadToLodge(pad, heading) {
  const deadline = Date.now() + 180_000;
  let notedHold = null;
  let holdingSince = 0;
  let lastCall = -Infinity;
  let lastTrace = -Infinity;
  const bonus = heading === 'Bonus';
  if ((await pad.state()).tour.pace !== 'slow') await pad.press('down');
  while ((await pad.state()).phase === 'tour' && Date.now() < deadline) {
    const state = await pad.state();
    const t = state.tour;
    if (process.argv.includes('--trace') && state.clock.shift - lastTrace >= 20) {
      lastTrace = state.clock.shift;
      console.log(`  ${heading} trace:`, JSON.stringify({
        clock: Math.round(state.clock.shift), lead: state.player.pos, moveTarget: state.player.moveTarget,
        hold: t.hold, warnings: t.warnings.map((w) => w.kind), next: t.route.find((node) => !node.reached)?.name,
        guests: t.hold && t.guests.map((g) => [g.name, g.status, Math.round(dist(state.guests[g.id].pos, t.hold.pos))]),
      }));
    }
    if (state.clock.shift > lastCall + 3 && t.guests.some((g) => ['drifting', 'missed-turn', 'stopped', 'refusing', 'hesitating'].includes(g.trouble))) {
      await pad.press('down');
      lastCall = state.clock.shift;
    }
    if (t.order === 'hold' && t.hold) {
      if (notedHold !== t.hold.name) {
        notedHold = t.hold.name;
        holdingSince = state.clock.shift;
        console.log(`  Regrouping at ${notedHold}`);
      }
      const nearby = t.guests.filter((g) => g.status === 'with-group')
        .every((g) => dist(state.guests[g.id].pos, t.hold.pos) < 190);
      const ready = t.hold.gathered >= t.hold.of || !bonus && nearby && state.clock.shift > holdingSince + 8;
      if (ready && !t.route.at(-1).reached) {
        await pad.press('y');
        if (bonus && (await pad.state()).tour.pace !== 'slow') await pad.press('down');
      } else await pad.update({}, 8);
    } else if (!(await pad.page.evaluate(() => window.__powderhounds.controls.riding))) {
      await pad.press('up');
      await pad.choose(command('ride'));
    } else await pad.update({}, 8);
  }
  const s = await pad.state();
  assert.equal(s.phase, 'debrief', `${heading} stopped at ${s.tour.hold?.name ?? s.tour.stage}, ${s.tour.hold?.gathered ?? '-'} of ${s.tour.hold?.of ?? '-'} in, next: ${s.tour.route.find((node) => !node.reached)?.name ?? 'home'}, warnings: ${s.tour.warnings.map((w) => w.kind).join(', ') || 'none'}, incidents: ${JSON.stringify(s.tour.incidents)}`);
  return s;
}

async function bonusRun(pad, original) {
  const screenshots = arg('shots', null);
  const shot = async (name) => {
    if (screenshots) await pad.page.screenshot({ path: join(screenshots, `${name}.png`) });
  };
  const stateBefore = await pad.state();
  assert.equal(stateBefore.tour.bonus?.stage, 'offered');
  await pad.until(() => !!document.querySelector('[data-act="bonus-accept"]'));
  await pad.until(() => /Finish Tour/.test(document.querySelector('.pad-prompts--menu')?.textContent ?? ''));
  await shot('bonus_offer');
  await pad.choose('[data-act="bonus-accept"]');
  await pad.until(() => window.__powderhounds.state.tour.bonus?.stage === 'transfer');

  const transfer = async (id) => {
    await pad.press('up');
    await pad.until((selector) => /Go to the Lift/.test(document.querySelector(selector)?.textContent ?? ''), command('ride'));
    await pad.choose(command('ride'));
    await pad.until(() => {
      const prompt = document.querySelector('.prompt[data-act="interact"]');
      return !!prompt && !prompt.disabled && prompt.getAttribute('aria-disabled') !== 'true' && /Board/.test(prompt.textContent);
    }, null, 30000);
    await pad.page.locator('.prompt[data-act="interact"] .xbox-key--a').waitFor();
    await pad.press('a');
    await pad.until((lift) => window.__powderhounds.state.lifts[lift].passengers.some((p) => p.rider === 'lead' && p.elapsed > 1), id, 30000);
    await shot(`bonus_${id}`);
  };

  await transfer('summit-express');
  await pad.update({ connected: false });
  const paused = await pad.state();
  assert.ok(paused.paused, 'disconnect pauses the occupied chair');
  await pad.update({}, 6);
  assert.deepEqual((await pad.state()).player.pos, paused.player.pos, 'the chair does not move while disconnected and paused');
  await pad.update({ connected: true, axes: [0, 0, 0, 0] });
  await pad.press('menu');
  await pad.until(() => !window.__powderhounds.state.paused, null, 5000);
  try {
    await pad.until(() => window.__powderhounds.state.tour.bonus?.stage === 'summit', null, 40000);
  } catch (error) {
    const stuck = await pad.state();
    console.log('  Summit transfer trace:', JSON.stringify({
      clock: stuck.clock.shift, paused: stuck.paused, lead: stuck.player.pos, bonus: stuck.tour.bonus,
      lift: stuck.lifts['summit-express'], dog: [stuck.moxie.pos, stuck.moxie.cue],
      guests: stuck.guests.map((g) => [g.id, g.state, g.pos]),
    }));
    throw error;
  }
  const summit = await pad.state();
  assert.equal(summit.tour.bonus.gathered, original.tour.guests.length);
  assert.equal(summit.moxie.shuttle, false);
  assert.notEqual(summit.weather.windKmh, stateBefore.weather.windKmh, 'weather evolves between the tour and summit');
  await pad.until(() => {
    const prompts = document.querySelector('.pad-prompts--menu')?.textContent ?? '';
    return /Pause/.test(prompts) && !/Back/.test(prompts);
  });
  await shot('bonus_summit_choice');
  await pad.choose('[data-act="bonus-play-moxie"]');
  await pad.until(() => window.__powderhounds.state.control.owner === 'moxie');
  assert.equal((await pad.state()).tour.bonus.stage, 'summit', 'Moxie does not approve a run');
  assert.equal(await pad.page.locator('[data-act="bonus-route"]').count(), 0, 'route decisions stay with the Lead');
  await pad.update({ button: B.left, value: 1 });
  try { await pad.until(() => window.__powderhounds.state.control.owner === 'lead'); }
  finally { await pad.update({ button: B.left, value: 0 }); }
  assert.deepEqual((await pad.state()).player.pos, summit.player.pos, 'the Lead stayed at the decision point');
  const choice = `[data-act="bonus-route"][data-id="${bonusRoute}"]`;
  try { await pad.until((selector) => document.querySelector(selector)?.getAttribute('aria-disabled') === null, choice, 30000); }
  catch (error) {
    const option = await pad.page.locator(choice).textContent({ timeout: 1000 }).catch(() => 'option missing');
    throw new Error(`Bonus route did not become available: ${option}`, { cause: error });
  }
  await pad.choose(choice);
  if (bonusRoute !== 'summit-express') {
    await pad.until(() => window.__powderhounds.state.tour.bonus?.stage === 'transfer');
    await transfer(bonusRoute);
    await pad.until(() => window.__powderhounds.state.tour.bonus?.stage === 'tow-top', null, 30000);
    await pad.choose('[data-act="bonus-lead-out"]');
  }
  const done = await leadToLodge(pad, 'Bonus');
  assert.equal(done.tour.bonus.stage, 'complete');
  assert.equal(done.tour.headcount.atLodge, original.tour.guests.length);
  assert.deepEqual(done.debrief, original.debrief);
  assert.equal(await pad.page.locator('[data-act="bonus-accept"]').count(), 0);
  await shot('bonus_final_headcount');
  const rumble = await pad.page.evaluate(() => window.testPad.rumble.filter((r) => r.type === 'dual-rumble').length);
  assert.ok(rumble > 0, 'gameplay requested supported dual rumble');
  console.log(`  Bonus: ${bonusRoute}, disconnect/pause, ${done.tour.headcount.atLodge} home, original result retained (${rumble} simulated actuator calls)`);
}

async function tour(pad, seed) {
  await pad.press('x'); // map to HUD
  await pad.choose(`[data-act="tour-preset"][data-id="${seed.startsWith('HOUR') ? 'ridge-homeward' : 'homeward'}"]`);
  assert.equal((await pad.state()).tour.check.ok, true, 'the selected in-bounds route must actually be open');
  if (bonusRoute === 'kestrel-tow' || bonusRoute === 'boulder-tow') {
    const zone = bonusRoute === 'kestrel-tow' ? 'kestrel-chutes' : 'north-bowl';
    await pad.choose(`.sector[data-zone="${zone}"]`);
    await pad.until(() => !!document.querySelector('.panel--zone'));
    await pad.choose('[data-act="zone"][data-action="cannon"]');
    await pad.choose('[data-act="dialog-ok"]');
    await pad.until(() => window.__powderhounds.state.cannonCooldown > 0);
    await pad.choose('[data-act="zone"][data-action="tomas"]');
    await pad.until((id) => window.__powderhounds.state.zones[id].status === 'rechecked', zone, 60000);
    await pad.choose('[data-act="zone"][data-action="reopen"]');
    await pad.until((id) => window.__powderhounds.state.zones[id].status === 'open', zone);
    await pad.press('b');
    await pad.press('b');
    await pad.press('x');
    console.log(`  ${zone}: cannon, patrol recheck and reopening via controller`);
  }
  if (seed.startsWith('HOUR') && arg('shot', null)) {
    await pad.focus('[data-act="tour-meet"]');
    await pad.page.screenshot({ path: arg('shot', null) });
  }
  await pad.choose('[data-act="tour-meet"]');
  await pad.until(() => window.__powderhounds.state.phase === 'muster');
  await pad.press('y');
  assert.equal((await pad.state()).phase, 'muster', 'Y must not skip the beacon check or Lead Out');
  await pad.press('b');
  await pad.choose('[data-act="tour-beacons"]');
  await pad.choose('[data-act="tour-lead-out"]');
  await pad.until(() => window.__powderhounds.state.phase === 'tour');
  console.log('  Tour: permitted route planned, beacons checked, group released');
  await pad.press('right');
  await pad.until(() => !!document.querySelector('.pad-status')?.textContent?.includes('With the group'));
  await pad.press('up');
  await pad.until(() => !!document.querySelector('#pad-commands'));
  const text = await pad.page.locator('#pad-commands').locator('..').textContent();
  assert.match(text, new RegExp(`${(await pad.state()).tour.guests.length} total`));
  await pad.press('b');
  await pad.press('x', 12);
  assert.equal((await pad.state()).tour.order, 'hold');
  await pad.press('y');
  if ((await pad.state()).tour.order === 'hold') {
    await pad.until(() => {
      const { hold } = window.__powderhounds.state.tour;
      return hold?.gathered >= hold?.of;
    }, null, 25000);
    await pad.press('y');
  }
  assert.equal((await pad.state()).tour.order, 'follow');
  if (seed.startsWith('HOUR')) {
    await pad.press('down');
    assert.equal((await pad.state()).tour.pace, 'slow');
    await pad.press('y');
  }
  await pad.update({ button: B.lt, value: 1 }, 4);
  await pad.update({ button: B.lt, value: 0 });
  await pad.press('ls');
  await pad.until(() => !!window.__powderhounds.state.player.hike);
  const before = (await pad.state()).player.pos;
  await pad.update({ axes: [0, -0.65, 0, 0] }, 15);
  await pad.update({ axes: [0, 0, 0, 0] });
  assert.ok(dist(before, (await pad.state()).player.pos) > 0.1, 'analog walking moves the Lead');
  const projectLead = () => pad.page.evaluate(() => {
    const app = window.__powderhounds;
    return app.project(app.state.player.pos);
  });
  const middle = await projectLead();
  await pad.update({ axes: [0, 0, 0.85, 0] }, 24);
  const peek = await projectLead();
  assert.ok(middle.x - peek.x > 5, 'right stick looks away from the Lead in the expected direction');
  await pad.update({ axes: [0, 0, 0, 0] }, 30);
  assert.ok(Math.abs((await projectLead()).x - middle.x) < Math.abs(peek.x - middle.x), 'the camera recenters on release');
  await pad.press('rs');
  await pad.press('ls');
  await pad.until(() => !window.__powderhounds.state.player.hike);
  await pad.press('up');
  await pad.choose(command('gear'));
  await pad.until(() => window.__powderhounds.state.player.gear === 'board');
  await pad.press('up');
  await pad.choose(command('gear'));
  await pad.until(() => window.__powderhounds.state.player.gear === 'ski');
  console.log('  Tour: guest selection, hold/follow, hike, camera and gear controls verified');

  if (bonusRoute || seed.startsWith('HOUR') && process.argv.includes('--finish-hourglass')) {
    const s = await leadToLodge(pad, 'Tour');
    assert.equal(s.tour.headcount.atLodge, seed.startsWith('HOUR') ? 8 : 7);
    if (bonusRoute) return bonusRun(pad, s);
    if (s.tour.bonus?.stage === 'offered') {
      await pad.press('b');
      assert.equal((await pad.state()).tour.bonus.stage, 'declined');
    }
    await pad.press('b');
    await pad.until(() => !!document.querySelector('.overlay--board'));
    console.log('  Hourglass tour: eight guests home, results → scenario board');
  }
}

async function shift(pad) {
  // Snap/select a zone by stick and confirm the waypoint through the same buttons as mouse.
  await pad.aim({ x: 1180, y: 1080 });
  await pad.press('a');
  await pad.until(() => !!document.querySelector('.panel--zone'));
  await pad.press('x');
  await pad.choose('[data-act="zone"][data-action="mark"]');
  await pad.choose('[data-act="zone"][data-action="waypoint"]');
  assert.ok((await pad.state()).waypoint);
  assert.ok((await pad.state()).mark);
  await pad.press('b'); // back to map, preserving the mark
  await pad.press('b'); // close the zone panel
  await pad.press('x'); // briefing actions
  await pad.choose('[data-act="stage"][data-staged="0"]');
  await pad.choose('[data-act="head-out"]');
  await pad.until(() => window.__powderhounds.view === 'field');
  await pad.press('b');
  await pad.choose('[data-act="report"]');
  await pad.choose('[data-act="dialog-ok"]');
  await pad.until(() => window.__powderhounds.state.phase === 'incident', null, 60000);
  if ((await pad.page.evaluate(() => window.__powderhounds.controller.hud))) await pad.press('b');
  await pad.press('up');
  await pad.choose(command('moxie-search'));
  await pad.until(() => window.__powderhounds.view === 'ops' && window.__powderhounds.controller.cursor);
  await pad.aim((await pad.state()).player.pos);
  await pad.press('a');
  await pad.until(() => window.__powderhounds.state.moxie.sends === 1);
  await pad.press('view');
  await pad.until(() => window.__powderhounds.view === 'field');
  await pad.press('rb');
  await pad.press('rb');
  await pad.press('rb');
  await pad.until(() => !!document.querySelector('.pad-status')?.textContent?.includes('Echo Probe'));
  await pad.press('a');
  await pad.until(() => !!window.__powderhounds.state.search.lastReading);
  console.log('  Patrol: report, wait for dispatch, send Moxie and take a probe reading');
}

const lives = await serveRepo();
const base = arg('url', `${lives.origin}/powderhounds/`);
const browser = await chromium.launch({
  executablePath: process.env.CHROME || undefined,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', ...(process.argv.includes('--canvas') ? ['--disable-webgl'] : [])],
});
try {
  for (const seed of SEEDS.filter((s) => !arg('only', null) || s === arg('only', null))) {
    const context = await browser.newContext({
      viewport: { width: 1180, height: 780 },
      reducedMotion: process.argv.includes('--full-motion') ? 'no-preference' : 'reduce',
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(installController);
    const url = new URL(base);
    url.searchParams.set('map-start', map);
    url.searchParams.set('speed', bonusRoute || seed.startsWith('HOUR') && process.argv.includes('--finish-hourglass') ? '8' : '3');
    await page.goto(url.toString());
    const pad = new Pad(page);
    await pad.until(() => !document.querySelector('#start-patrol')?.disabled && !!window.__powderhounds);
    await pad.press('a', 8);
    await pad.until(() => !!document.querySelector('.overlay--board'));
    console.log(`  Opened mission board; selecting ${seed}`);
    // A on a scenario card plays it at once: the board closes on its operations map.
    await pad.choose(`.seed[data-seed="${seed}"]`);
    await pad.until((s) => window.__powderhounds.seed === s && !document.querySelector('.overlay--board'), seed);
    await pad.until(() => window.__powderhounds.view === 'ops' && window.__powderhounds.camera.blend > 0.96);
    assert.equal(await page.evaluate(() => window.__powderhounds.map.mode), map, 'the requested map is active');
    const zoom = await page.evaluate(() => window.__powderhounds.camera.zoom);
    await pad.update({ button: B.rt, value: 0.45 }, 14);
    await pad.update({ button: B.rt, value: 0 });
    assert.ok(await page.evaluate((z) => window.__powderhounds.camera.zoom > z * 1.05, zoom));
    await pad.update({ button: B.lt, value: 1 }, 22);
    await pad.update({ button: B.lt, value: 0 });
    if (seed.includes('TOUR')) await tour(pad, seed);
    else await shift(pad);

    if (!['briefing', 'debrief'].includes((await pad.state()).phase)) {
      await pad.press('menu', 8);
      assert.equal((await pad.state()).paused, true);
      await pad.choose('.overlay--pause [data-act="settings"]');
      console.log('  Pause settings opened');
      await pad.focus('[data-pad-range="leftDeadZone"]');
      assert.equal(await page.locator('.pad-prompts__adjust').isVisible(), true, 'the controller legend tells players how to adjust sliders');
      assert.equal(await page.locator('.pad-prompts__select').isVisible(), false, 'A is not advertised on a slider');
      const range = page.locator('[data-pad-range="leftDeadZone"]');
      const before = Number(await range.inputValue());
      await pad.press('right');
      assert.ok(Number(await range.inputValue()) > before, 'gamepad can adjust and persist a slider');
      const rumble = await page.evaluate(() => window.testPad.rumble.length);
      await pad.focus('[data-act="pad-vibration-test"]');
      assert.equal(await page.locator('.pad-prompts__select').isVisible(), true, 'the A prompt returns on a button');
      await pad.press('a');
      await pad.until((n) => window.testPad.rumble.slice(n).some((r) => r.type === 'dual-rumble'), rumble);
      console.log('  Audible/visual alerts unchanged; Settings requested a simulated actuator test');
      await pad.press('b');
      await pad.press('menu');
      assert.equal((await pad.state()).paused, false);
      await pad.update({ axes: [0.8, 0, 0, 0] }, 3);
      await pad.update({ connected: false });
      assert.equal((await pad.state()).paused, true, 'disconnect pauses an active outing');
      await pad.update({ connected: true, axes: [0, 0, 0, 0] });
      await pad.press('menu');
      assert.equal((await pad.state()).paused, false);
      await page.keyboard.press('Escape');
      await pad.until(() => !window.__powderhounds.controller.active);
      await pad.press('menu');
      await pad.press('menu');
      await page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
      assert.equal((await pad.state()).paused, true, 'controller focus loss pauses an active outing');
      await page.evaluate(() => { window.dispatchEvent(new Event('focus')); });
      await pad.update({});
      await pad.press('menu');
      assert.equal((await pad.state()).paused, false);
    }
    assert.deepEqual(errors, []);
    console.log(`PASS ${seed} — simulated Xbox snapshots through the browser UI`);
    await context.close();
  }
} finally {
  await browser.close();
  lives.server.close();
}
