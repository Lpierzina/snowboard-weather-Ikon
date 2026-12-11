// Browser check for HELI-DROP — THE WILD MOUNTAIN, played with the standard Gamepad API as an Xbox pad presents it.
// The helipad checklist, the pilot's dialogue, the skip, the route board and the first orders on the mountain are
// all done with the stick, the D-pad and A on the real HUD. `--captures DIR` saves screenshots of each stage.
// `--rest` then rides the rest of the descent at simulation speed through the dev fixture, with the same stick and
// brake input the sim tests use, and plays the pickup, completion, bonus offer and results with the pad.
//   node scripts/heli-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR] [--rest]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
const devUrl = arg('url', null);
const rest = process.argv.includes('--rest');
assert.ok(devUrl, 'Pass --url for the local Vite server (the checklist is played live; --rest needs the dev fixture)');
const B = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15 };
const size = { width: 1280, height: 800 };
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? (CHROME.startsWith('/usr/local') ? '/opt/pw-browsers/chromium' : CHROME),
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

function installController() {
  const pad = (window.moxiePad = { axes: [0, 0, 0, 0], buttons: Array(17).fill(0), rumble: [] });
  Object.defineProperty(navigator, 'getGamepads', {
    value: () => [
      {
        index: 0, id: 'Xbox simulated', connected: true, mapping: 'standard', axes: pad.axes,
        buttons: pad.buttons.map((value) => ({ value, pressed: value >= 0.5, touched: value > 0 })),
        timestamp: performance.now(),
        vibrationActuator: {
          effects: ['dual-rumble'], type: 'dual-rumble',
          playEffect(type, options) { pad.rumble.push({ type, ...options, at: performance.now() }); return Promise.resolve('complete'); },
          reset() { return Promise.resolve('complete'); },
        },
      },
    ],
  });
}

const context = await browser.newContext({ viewport: size, reducedMotion: 'no-preference' });
const page = await context.newPage();
page.setDefaultTimeout(120_000);
await page.routeWebSocket('**', () => {});
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(installController);
const url = new URL(devUrl);
url.searchParams.set('map-start', 'classic');
url.searchParams.set('fixture', 'moxie');
// Software WebGL draws about ten frames a second here; run the game clock three times faster, as the tour check does.
url.searchParams.set('speed', arg('speed', '3'));
await page.goto(url.href);
if (captures) await mkdir(captures, { recursive: true });
const shot = async (name) => {
  if (!captures) return;
  await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  await page.screenshot({ path: join(captures, `${name}.jpg`), type: 'jpeg', quality: 82 });
  console.log('capture', name);
};
const until = (fn, value, timeout = 90_000) => page.waitForFunction(fn, value, { timeout, polling: 100 });
const frames = (count = 2) => page.evaluate(async (count) => { for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame); }, count);
const set = (update) => page.evaluate(({ button, value, axes }) => {
  if (axes) window.moxiePad.axes = axes;
  if (button !== undefined) window.moxiePad.buttons[button] = value;
}, update);
const press = async (button, ms = 110) => {
  await set({ button, value: 1 });
  await Promise.all([frames(), page.waitForTimeout(ms)]);
  await set({ button, value: 0 });
  await frames(3);
};
const hd = () => page.evaluate(() => {
  const h = window.__powderhoundsFixture.hd;
  return { stage: h.stage, region: h.region, guests: h.guests.map((g) => ({ id: g.id, name: g.name, met: g.met, pos: g.pos, checks: g.checks })), leadAboard: h.leadAboard, moxieAboard: h.moxieAboard, agl: h.heli.agl, dialogue: h.dialogue?.id ?? null, routes: h.routes.length, route: h.route };
});

// The title, then the controller takes over.
await page.locator('#start-patrol').click();
await page.locator('.seed[data-seed="HELI-DROP-1201"]').click();
await until(() => window.__powderhounds.view === 'field' && !!document.querySelector('.heli'));
// Wake the pad with a nudge of the right stick, so no A press does a field action before the check starts.
await set({ axes: [0, 0, 0.6, 0] });
await frames(4);
await set({ axes: [0, 0, 0, 0] });
await until(() => window.__powderhounds.controller.active);
assert.equal(await page.evaluate(() => window.__powderhoundsFixture.hd.checklist.moxieReady), false, 'nothing was readied before the check');
await shot('01-helipad');

/** Drive the Lead with the left stick to a point, through the camera the player has. */
async function walkTo(target, within) {
  const result = await page.evaluate(async ({ target, within }) => {
    const game = window.__powderhounds;
    const pad = window.moxiePad;
    const start = performance.now();
    // Like a player: head for the target, and when a building or a tree stops the Lead, step round it.
    let check = { at: performance.now(), pos: { ...game.state.player.pos } };
    let side = null;
    let flip = 1;
    try {
      for (;;) {
        const p = game.state.player.pos;
        let dx = target.x - p.x;
        let dy = target.y - p.y;
        const r = Math.hypot(dx, dy);
        if (r <= within) return { ok: true, r };
        if (performance.now() - start > 90_000) return { ok: false, r };
        const now = performance.now();
        if (side && now > side.until) side = null;
        if (now - check.at > 900) {
          if (Math.hypot(p.x - check.pos.x, p.y - check.pos.y) < 4 && !side) {
            side = { until: now + 1300, dx: -dy * flip, dy: dx * flip };
            flip = -flip;
          }
          check = { at: now, pos: { ...p } };
        }
        if (side) {
          dx = side.dx;
          dy = side.dy;
        }
        const len = Math.hypot(dx, dy) || 1;
        const scale = Math.max(0.45, Math.min(0.9, r / 60)) / len;
        const cam = game.leadCamera;
        if (cam.shown) {
          const yaw = cam.yaw;
          pad.axes = [(dx * -Math.sin(yaw) + dy * Math.cos(yaw)) * scale, -(dx * Math.cos(yaw) + dy * Math.sin(yaw)) * scale, 0, 0];
        } else pad.axes = [dx * scale, dy * scale, 0, 0];
        await new Promise(requestAnimationFrame);
      }
    } finally {
      pad.axes = [0, 0, 0, 0];
    }
  }, { target, within });
  assert.ok(result.ok, `the Lead walked to ${JSON.stringify(target)} with the stick (stopped ${result.r?.toFixed(1)} away)`);
  await frames(3);
}

/** Open the HUD with D-pad Up, move focus with the D-pad to a heli button, and press it with A. */
async function padButton(cmd, a = '') {
  const sel = `#hud button[data-act="heli"][data-cmd="${cmd}"]${a ? `[data-a="${a}"]` : ''}`;
  try {
    await until((sel) => { const b = document.querySelector(sel); return !!b && !b.disabled && !b.getAttribute('aria-disabled'); }, sel, 30_000);
  } catch (error) {
    const why = await page.evaluate((sel) => `${document.querySelector(sel)?.textContent ?? 'no such button'} lead ${JSON.stringify(window.__powderhounds.state.player.pos)} moxie ${JSON.stringify(window.__powderhounds.state.moxie.pos)} cam ${JSON.stringify(window.__powderhounds.leadCamera)}`, sel);
    throw new Error(`${sel} never became available: ${why}`);
  }
  if (!(await page.evaluate(() => window.__powderhounds.controller.hud))) await press(B.up);
  await until(() => window.__powderhounds.controller.hud, null, 10_000);
  for (let i = 0; i < 80; i++) {
    const where = await page.evaluate((sel) => {
      const target = document.querySelector(sel);
      const all = [...document.querySelectorAll('#hud button:not([disabled]), #hud [tabindex="0"]')];
      return { on: document.activeElement === target, at: all.indexOf(document.activeElement), to: all.indexOf(target) };
    }, sel);
    if (where.on) {
      await press(B.a);
      return;
    }
    await press(where.at < 0 || where.to > where.at ? B.down : B.up, 70);
  }
  throw new Error(`Could not reach ${sel} with the D-pad`);
}
/** Back to the field: B leaves the HUD. */
async function leaveHud() {
  if (await page.evaluate(() => window.__powderhounds.controller.hud)) await press(B.b);
}

// Dismiss the first explanation with the pad, if one is up.
const dismiss = async () => {
  if (await page.evaluate(() => !!document.querySelector('#hud button[data-cmd="explained"]'))) {
    await padButton('explained');
    await leaveHud();
  }
};

// --- the checklist, guest by guest ----------------------------------------
await dismiss();
// The guests make their own way from the lodge and the car park to the muster spot by the pad.
const muster = await page.evaluate(async () => (await import('/powderhounds/src/sim/heli-drop-plan.ts')).HELIPAD.muster);
await until((m) => window.__powderhoundsFixture.hd.guests.every((g) => Math.hypot(g.pos.x - m.x, g.pos.y - m.y) < 40), muster, 180_000);
let state = await hd();
for (const g of state.guests) {
  const live = await page.evaluate((id) => ({ ...window.__powderhoundsFixture.hd.guests.find((x) => x.id === id).pos }), g.id);
  await walkTo(live, 24);
  await padButton('meet', g.id);
  await dismiss();
  for (const item of ['transceiver', 'helmet', 'radio']) {
    await padButton('check', g.id);
    await dismiss();
    const now = await hd();
    const guest = now.guests.find((x) => x.id === g.id);
    if (guest.checks[item] === 'fault') {
      await padButton('fix', g.id);
      await dismiss();
    }
  }
  await leaveHud();
  if (g === state.guests[1]) await shot('02-checklist');
}
state = await hd();
for (const g of state.guests) {
  assert.ok(g.met, `${g.name} was met`);
  for (const item of ['transceiver', 'helmet', 'radio']) assert.equal(g.checks[item], 'ready', `${g.name}'s ${item} checked ok with the pad`);
}
// Moxie keeps to heel as the Lead comes, so walk to where she is now until she is in reach.
for (let i = 0; i < 4; i++) {
  const gapToMoxie = await page.evaluate(() => { const s = window.__powderhounds.state; return Math.hypot(s.moxie.pos.x - s.player.pos.x, s.moxie.pos.y - s.player.pos.y); });
  if (gapToMoxie < 40) break;
  await walkTo(await page.evaluate(() => ({ ...window.__powderhounds.state.moxie.pos })), 18);
}
await padButton('moxie');
await dismiss();
const heliPos = await page.evaluate(() => window.__powderhoundsFixture.hd.heli.pos);
await walkTo(heliPos, 36);
await padButton('briefing');
await dismiss();
await padButton('board');
await dismiss();
await leaveHud();
await until(() => window.__powderhoundsFixture.hd.leadAboard && window.__powderhoundsFixture.hd.moxieAboard);
await until(() => window.__powderhoundsFixture.hd.heli.agl > 40);
await shot('03-liftoff');
const liftoffRumble = await page.evaluate(() => window.moxiePad.rumble.length);
assert.ok(liftoffRumble > 0, 'the aircraft asked the pad for rumble (the effect calls are recorded; no physical motor is involved)');

// --- the flight: the pilot's question, the skip and the cameras --------------
await until(() => !!window.__powderhoundsFixture.hd.dialogue);
await shot('04-pilot-dialogue');
await padButton('dialogue', 'recon');
await dismiss();
await padButton('camera');
await padButton('skip');
await until(() => window.__powderhoundsFixture.hd.routes.length > 0 && window.__powderhoundsFixture.hd.region === 'wild');
await shot('05-route-board');
await padButton('route', 'glacier-bowl');
await until(() => window.__powderhoundsFixture.hd.stage === 'descent');
await dismiss();
await leaveHud();
await frames(10);
await shot('06-summit-drop');
state = await hd();
assert.equal(state.region, 'wild');
const where = await page.locator('#where').textContent();
assert.match(where, /Summit Landing/, 'the HUD names the Wild Mountain landing');

// --- Third-Person Follow on the Wild Mountain ----------------------------------
// The descent opens in the follow camera, drawn from the Wild Mountain's own field; R3 steps to the views from above.
await until(() => window.__powderhounds.leadCamera.mode === 'follow' && window.__powderhounds.leadCamera.shown, null, 120_000);
await frames(20);
await shot('06b-summit-follow');
const follow = await page.evaluate(() => ({ ...window.__powderhounds.leadCamera, perf: window.__powderhounds.fieldPerformance }));
console.log('follow', JSON.stringify(follow));
const cameraFrom = async (mode) => {
  for (let i = 0; i < 4 && (await page.evaluate(() => window.__powderhounds.leadCamera.mode)) !== mode; i++) await press(B.rs);
  assert.equal(await page.evaluate(() => window.__powderhounds.leadCamera.mode), mode, `R3 reached the ${mode} camera`);
};
// The Wild Mountain's own minimap, with the next regroup and what is left of the line.
const mini = await page.evaluate(() => document.querySelector('.minimap--wild')?.textContent ?? null);
assert.ok(mini && /Bowl Rim · \d+ m/.test(mini) && /To pickup/.test(mini), `the Wild Mountain minimap is up with the next regroup (${mini})`);
// The scripted ride below steers by map direction, which a view from above reads directly.
await cameraFrom('elevated');
await frames(10);
await shot('06c-summit-elevated');

// --- the first pitch with the stick, and a group order from the HUD ---------------
await padButton('order', 'hold');
assert.equal(await page.evaluate(() => window.__powderhoundsFixture.hd.order), 'hold');
await padButton('order', 'follow');
await leaveHud();
assert.equal(await page.evaluate(() => window.__powderhoundsFixture.hd.order), 'follow');
// Ride toward the first stop on the line, Bowl Rim, steering with the stick the way a player would.
const rim = { x: 1540, y: 1260 };
const gap = (p) => Math.hypot(p.x - rim.x, p.y - rim.y);
const before = await page.evaluate(() => ({ ...window.__powderhounds.state.player.pos }));
const rode = await page.evaluate(async (rim) => {
  const game = window.__powderhounds;
  const pad = window.moxiePad;
  const { closestPointOnPolyline, pointAlong } = await import('/powderhounds/src/sim/geometry.ts');
  const { WILD_ROUTES } = await import('/powderhounds/src/sim/wild-mountain.ts');
  const line = WILD_ROUTES['glacier-bowl'].line;
  const start = performance.now();
  let top = 0;
  const trace = [];
  let traced = 0;
  try {
    // Follow the guide's line with the stick, a little ahead of where the Lead is; push with A from a standstill,
    // hold LT to keep the speed down, and stop with LT at the rim.
    while (performance.now() - start < 120_000) {
      const p = game.state.player;
      const r = Math.hypot(rim.x - p.pos.x, rim.y - p.pos.y);
      const speed = p.ride?.speed ?? 0;
      top = Math.max(top, speed);
      if (performance.now() - traced > 3000) {
        traced = performance.now();
        trace.push([Math.round(p.pos.x), Math.round(p.pos.y), Math.round(speed), p.mode, p.ride?.fallen ?? p.ride?.down ?? '']);
      }
      // At the stop the rim's call comes up; stop there and answer it.
      const offered = !!window.__powderhoundsFixture?.hd.decision;
      if ((offered || r < 70) && speed < 2) return { r, top, offered };
      const aim = r < 150 ? rim : pointAlong(line, closestPointOnPolyline(p.pos, line).along + 90);
      const dx = aim.x - p.pos.x;
      const dy = aim.y - p.pos.y;
      const len = Math.hypot(dx, dy) || 1;
      const there = offered || r < 70;
      pad.axes = there ? [0, 0, 0, 0] : [(dx / len) * 0.8, (dy / len) * 0.8, 0, 0];
      pad.buttons[6] = there || speed > (r < 150 ? 12 : 26) ? 1 : 0;
      pad.buttons[0] = !there && speed < 6 ? 1 : 0;
      await new Promise(requestAnimationFrame);
    }
    return { r: Math.hypot(rim.x - game.state.player.pos.x, rim.y - game.state.player.pos.y), top, trace };
  } finally {
    pad.axes = [0, 0, 0, 0];
    pad.buttons[6] = 0;
    pad.buttons[0] = 0;
  }
}, rim);
assert.ok(rode.r < 90 || rode.offered, `the Lead rode to Bowl Rim and stopped there with the stick and LT (${rode.r?.toFixed(0)} units off, top ${rode.top?.toFixed(0)}, ${JSON.stringify(rode.trace)})`);
const after = await page.evaluate(() => ({ ...window.__powderhounds.state.player.pos }));
assert.ok(gap(after) < gap(before) - 30, `the Lead rode toward Bowl Rim with the stick (${gap(before).toFixed(0)} → ${gap(after).toFixed(0)} units away)`);
await frames(10);
await shot('07-bowl-rim');
// The call at the rim is a real choice on the HUD: ski cut, one at a time.
await until(() => !!window.__powderhoundsFixture.hd.decision);
await shot('08-rim-decision');
await padButton('decide', 'one-at-a-time');
await leaveHud();
assert.equal(await page.evaluate(() => window.__powderhoundsFixture.hd.spacing), 'one-at-a-time');
await press(B.view);
await frames(10);
await shot('09-wild-map');
await press(B.view);
await cameraFrom('follow');
await until(() => window.__powderhounds.leadCamera.shown, null, 60_000);
await frames(10);
await shot('09b-rim-follow');

if (rest) {
  // The rest of the trip at simulation speed, through the dev fixture: the same stick-and-brake descent the sim
  // tests ride (tests/heli-drive.ts rideDown: stick input along the line, a stop at each regroup, the first call at
  // each decision), then time passing until the aircraft is down at the valley. No position is set by hand.
  const down = await page.evaluate(async () => {
    const sim = window.__powderhoundsFixture;
    const { rideDown, stepFor } = await import('/powderhounds/tests/heli-drive.ts');
    const reached = rideDown(sim, { seconds: 1500 });
    stepFor(sim, 400, () => sim.checkBoardPickup() === null || sim.checkBoardPickup() === 'Walk to the helicopter');
    const h = sim.hd;
    return { reached, stage: h.stage, why: sim.checkBoardPickup(), pos: sim.state.player.pos, ride: sim.state.player.ride?.speed, mode: sim.state.player.mode, stop: h.stopIndex, regroup: h.regroup, decision: h.decision?.stopId ?? null, order: h.order, guests: h.guests.map((g) => [g.mode, Math.round(g.pos.x), Math.round(g.pos.y)]), owner: sim.state.control.owner, phase: sim.state.phase, incident: h.current?.kind ?? null };
  });
  assert.ok(down.reached, `the group reached the valley pickup (${JSON.stringify(down)})`);
  await frames(10);
  // The HUD reads the ground on the mountain the party is on, never the resort's at the same numbers.
  const ground = await page.evaluate(() => document.getElementById('ride-terrain')?.textContent ?? '');
  assert.ok(!/Impassable|Cliff edge/.test(ground), `the valley pickup reads as rideable ground, not "${ground}"`);
  await shot('10-valley-pickup');
  const aircraft = await page.evaluate(() => ({ ...window.__powderhoundsFixture.hd.heli.pos }));
  await walkTo(aircraft, 36);
  await padButton('board-pickup');
  await until(() => window.__powderhoundsFixture.hd.stage === 'complete');
  await leaveHud();
  await frames(10);
  const title = await page.evaluate(() => window.__powderhoundsFixture.hd.completion?.title);
  assert.equal(title, 'WILD MOUNTAIN — DESCENT COMPLETE!');
  await shot('11-descent-complete');
  await padButton('continue');
  // ONE MORE HELI DROP? is offered only when fuel, the hour and the Wild Mountain's weather allow; otherwise the
  // pilot says why and flies home.
  await until(() => !!document.querySelector('#hud button[data-cmd="bonus-no"]') || window.__powderhoundsFixture.hd.bonus === 'unavailable');
  const bonus = await page.evaluate(() => ({ bonus: window.__powderhoundsFixture.hd.bonus, reason: window.__powderhoundsFixture.hd.bonusReason }));
  console.log('bonus', JSON.stringify(bonus));
  if (bonus.bonus === 'offered') {
    await leaveHud();
    await shot('12-one-more-drop');
    await padButton('bonus-no');
  } else {
    assert.ok(bonus.reason, 'a bonus that is not offered says why');
    await frames(10);
    await shot('12-no-second-drop');
  }
  await leaveHud();
  await page.evaluate(async () => {
    const sim = window.__powderhoundsFixture;
    const { stepFor } = await import('/powderhounds/tests/heli-drive.ts');
    stepFor(sim, 600, () => sim.hd.stage === 'results');
  });
  await until(() => !!document.querySelector('.debrief'));
  await frames(10);
  await shot('13-results');
}

assert.deepEqual(errors, [], 'no page errors');
console.log('heli-check: ok');
await browser.close();
