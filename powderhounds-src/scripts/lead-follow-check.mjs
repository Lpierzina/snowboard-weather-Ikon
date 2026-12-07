// Play the live Hourglass tour using real browser input, including a simulated standard Xbox pad.
// node scripts/lead-follow-check.mjs [--url URL] [--captures DIR] [--reduced] [--low]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { beginCapture } from './gameplay-capture.mjs';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
const reduced = process.argv.includes('--reduced');
const detail = process.argv.includes('--low') ? 'low' : 'high';
const url = new URL(arg('url', 'http://127.0.0.1:5173/powderhounds/'));
url.searchParams.set('seed', 'HOURGLASS-TOUR-0801');
url.searchParams.set('map-start', 'classic');
url.searchParams.set('perf', '1');
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 760 }, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  // Software WebGL under a loaded machine draws the follow camera at a few frames a second, and the game's clock runs with the frames.
  page.setDefaultTimeout(120_000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|shader.*(fail|invalid)/i.test(m.text())) errors.push(m.text()); });
  await page.routeWebSocket('**', () => {});
  await page.addInitScript(({ detail }) => {
    // Once: what the game saves after that is what it comes back with.
    if (!localStorage.getItem('powderhounds.settings.v1')) localStorage.setItem('powderhounds.settings.v1', JSON.stringify({ terrain: detail, sound: false, hintSeen: true }));
    const pad = window.testPad = { axes: [0, 0, 0, 0], buttons: Array(17).fill(0), reads: 0 };
    Object.defineProperty(navigator, 'getGamepads', { value: () => {
      pad.reads++;
      return [{ id: 'Xbox simulated', index: 0, mapping: 'standard', connected: true, axes: pad.axes,
        buttons: pad.buttons.map((value) => ({ value, pressed: value >= .5, touched: value > 0 })), timestamp: performance.now() }];
    } });
  }, { detail });
  await page.goto(url.href);
  if (captures) await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  const until = (fn, value = null) => page.waitForFunction(fn, value);
  const camera = () => page.evaluate(() => window.__powderhounds.leadCamera);
  const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const pad = async ({ axes, r3 }, frames = 1) => {
    const target = await page.evaluate(({ axes, r3, frames }) => {
      const p = window.testPad;
      if (axes) p.axes = axes;
      if (r3 !== undefined) p.buttons[11] = r3;
      return p.reads + frames;
    }, { axes, r3, frames });
    await until((n) => window.testPad.reads >= n, target);
  };
  const ride = () => page.evaluate(() => {
    const game = window.__powderhounds;
    const s = game.state;
    return { phase: s.phase, ride: s.player.ride, pos: s.player.pos, route: s.tour.route.map((m) => m.name),
      guests: s.tour.headcount, chase: game.fieldPerformance.chase, playerOnScreen: game.project(s.player.pos),
      guestOnScreen: s.guests.filter((g) => g.state !== 'away').map((g) => game.project(g.pos)), renderer: game.map.gpu };
  });
  /** The same, where there is no tour: the playground. */
  const spot = () => page.evaluate(() => {
    const game = window.__powderhounds;
    return { pos: { ...game.state.player.pos }, ride: game.state.player.ride, chase: game.fieldPerformance.chase };
  });
  const bench = () => page.evaluate(async () => {
    const samples = { frame: [], scene: [], rig: [], submit: [] };
    for (let i = 0; i < 32; i++) {
      await new Promise(requestAnimationFrame);
      const { frameMs, updateMs, chase } = window.__powderhounds.fieldPerformance;
      samples.frame.push(frameMs);
      samples.scene.push(updateMs);
      if (chase?.active) {
        samples.rig.push(chase.rigMs);
        samples.submit.push(chase.drawMs);
      }
    }
    return Object.fromEntries(Object.entries(samples).filter(([, values]) => values.length).map(([name, values]) => {
      values.sort((a, b) => a - b);
      return [name, { median: values[Math.floor(values.length * .5)], p95: values[Math.floor(values.length * .95)] }];
    }));
  });
  const shot = async (name) => {
    if (!captures) return;
    await mkdir(captures, { recursive: true });
    await page.screenshot({ path: join(captures, `${name}.png`) });
  };
  const act = (key) => page.locator(`[data-act="${key}"]`).click();
  await page.locator('#start-patrol').click();
  await page.locator('.overlay--board [data-act="close-overlay"]').click();
  await page.locator('[data-act="tour-preset"][data-id="ridge-homeward"]').click();
  for (const key of ['tour-meet', 'tour-beacons', 'tour-lead-out']) await act(key);
  await until(() => window.__powderhounds.state.phase === 'tour' && window.__powderhounds.view === 'field');
  await page.evaluate(() => document.activeElement?.blur());
  // A save with no camera in it opens on Third-Person Follow where there is graphics hardware to draw it, and on
  // the Elevated Guided View where WebGL is running on the processor. Neither is recorded as the player's choice.
  const opened = await camera();
  const software = await page.evaluate(() => window.__powderhounds.map.software);
  assert.equal(opened.chosen, false, 'The camera the game opens on is not recorded as a choice');
  assert.equal(opened.mode, software ? 'elevated' : 'follow', 'Third-Person Follow is the default wherever it can be drawn at speed');
  if (opened.mode === 'follow') {
    await page.keyboard.press('k');
    await until(() => window.__powderhounds.leadCamera.mode === 'elevated' && !window.__powderhounds.fieldPerformance.chase?.active);
  }
  const before = await ride();
  assert.ok(!before.chase?.active, 'The Elevated Guided View is drawn without the follow camera');
  const elevated = await bench();
  await page.keyboard.press('k');
  await until(() => window.__powderhounds.fieldPerformance.chase?.mix === 1);
  assert.deepEqual(await page.evaluate(() => ({ ...window.__powderhounds.leadCamera, toasts: [...document.querySelectorAll('.toast')].filter((t) => t.textContent.startsWith('Camera: ')).length })).then(({ mode, chosen, shown, toasts }) => ({ mode, chosen, shown, toasts })),
    { mode: 'follow', chosen: true, shown: true, toasts: 1 }, 'K picks Third-Person Follow, records the choice and says so once');
  const first = await ride();
  assert.equal(first.chase.subject, 'lead');
  assert.deepEqual(first.route, before.route);
  assert.equal(first.guests.total, before.guests.total);
  assert.equal(first.phase, before.phase);
  assert.ok(first.playerOnScreen.x > 0 && first.playerOnScreen.x < 1200 && first.playerOnScreen.y < 760);
  const follow = await bench();
  await page.keyboard.press('g');
  await until(() => window.__powderhounds.state.player.ride?.speed > 24);
  const ski = await ride();
  assert.ok(ski.guestOnScreen.some(({ x, y }) => x > 0 && x < 1200 && y > 0 && y < 760), 'Nearby guests can be framed');
  // The line leaves the summit through the lift station, where there is no room for a camera behind anyone: the
  // view from above stands in and says so, and the follow camera comes back down once the Lead is clear of it.
  const station = await page.evaluate(async () => {
    const seen = { hold: '', pops: 0 };
    let last = window.__powderhounds.leadCamera.mix;
    const deadline = performance.now() + 90_000;
    while (!(window.__powderhounds.leadCamera.shown && window.__powderhounds.leadCamera.mix === 1 && window.__powderhounds.state.player.pos.y > 885)) {
      await new Promise(requestAnimationFrame);
      const c = window.__powderhounds.leadCamera;
      if (performance.now() > deadline) {
        const { pos, ride } = window.__powderhounds.state.player;
        throw new Error(`The Lead did not reach the clear track below Summit Station in Follow: y ${pos.y.toFixed(0)}, speed ${(ride?.speed ?? 0).toFixed(0)}, shown ${c.shown}, mix ${c.mix.toFixed(2)}, hold "${c.hold}"`);
      }
      if (c.hold) seen.hold = c.hold;
      // Handing back, the follow picture is never gone one frame and all there the next.
      if (last === 0 && c.mix === 1) seen.pops++;
      last = c.mix;
    }
    return seen;
  });
  assert.equal(station.pops, 0, 'The follow camera comes back down; it does not blink back in');
  assert.match(station.hold, /No room for the follow camera/, 'The HUD says why the view from above is standing in');
  const endVideo = captures && await beginCapture(page, join(captures, 'hourglass_lead'));
  await shot('lead_follow_skiing');
  // J looks behind for as long as it is held, and the view comes back when it is let go.
  await page.keyboard.down('j');
  await until((yaw) => {
    const game = window.__powderhounds;
    const v = game.fieldPerformance.chase?.yaw - yaw;
    return game.leadCamera.mode === 'follow' && game.leadCamera.shown && Math.abs(Math.atan2(Math.sin(v), Math.cos(v))) > 2.15;
  }, ski.chase.yaw);
  await shot('lead_rear_glance');
  await page.waitForTimeout(700);
  assert.ok(Math.sin((await ride()).chase.yaw) < -.65, 'The look behind lasts as long as J is held');
  await page.keyboard.up('j');
  await until(() => Math.sin(window.__powderhounds.fieldPerformance.chase?.yaw) > .65);
  assert.ok((await ride()).ride.odometer > ski.ride.odometer, 'Rear glance leaves the rider moving down the line');
  let clipSaved;
  if (endVideo) {
    await page.waitForTimeout(600);
    // Saving is CPU work outside the game. Keep testing while it finishes so
    // the rider does not reach the next waypoint during video encoding.
    clipSaved = endVideo().then(() => null, (error) => error);
  }
  await page.keyboard.press('k');
  await until(() => window.__powderhounds.fieldPerformance.chase?.active === false);
  const back = await ride();
  assert.deepEqual(back.route, before.route, 'Changing camera during a descent does not replace the tour route');
  assert.ok(back.ride.odometer > ski.ride.odometer && back.ride.speed > 0, 'Camera changes neither reset the descent nor stop the rider');

  // C steps through all three and comes back round to where it started.
  for (const mode of ['tactical', 'follow', 'elevated']) {
    await page.keyboard.press('c');
    await until((m) => window.__powderhounds.leadCamera.mode === m, mode);
  }
  await until(() => window.__powderhounds.fieldPerformance.chase?.active === false);
  assert.deepEqual((await ride()).route, before.route, 'Stepping through the cameras leaves the tour route alone');

  // From above, a held R3 goes straight to Third-Person Follow.
  const click = async () => {
    await pad({ r3: 1 });
    await pad({ r3: 0 }, 2);
  };
  await pad({ r3: 1 }, 28);
  await pad({ r3: 0 });
  await until(() => window.__powderhounds.controller.active && window.__powderhounds.leadCamera.shown && window.__powderhounds.fieldPerformance.chase?.mix === 1);
  // The right stick alone turns the view, and the fall line the controls are read against does not move.
  const ahead = await ride();
  await pad({ axes: [0, 0, .85, 0] }, 15);
  const peek = await ride();
  const looked = await camera();
  assert.ok(turn(peek.chase.yaw, ahead.chase.yaw) > .12 && looked.turned, 'The right stick turns the follow camera');
  assert.ok(turn(looked.yaw, Math.PI / 2) < .9, 'Turning the view does not move where behind the rider is');
  // With the view turned, a click of R3 puts it back behind the Lead and does not change camera. The stick is still
  // held over: it waits to be let go.
  assert.ok((await camera()).shown, 'Third-Person Follow is still the picture with the view turned', JSON.stringify(await camera()));
  await click();
  await until(() => !window.__powderhounds.leadCamera.turned && Math.abs(window.__powderhounds.leadCamera.orbit) < .03);
  assert.equal((await camera()).mode, 'follow', 'The first click of R3 recentres a turned view');
  await pad({ axes: [0, 0, 0, 0] }, 4);
  // Held, R3 looks behind; let go, the view comes back.
  await pad({ r3: 1 }, 22);
  await until(() => Math.sin(window.__powderhounds.fieldPerformance.chase?.yaw) < -.65);
  await pad({ r3: 0 });
  await until(() => Math.sin(window.__powderhounds.fieldPerformance.chase?.yaw) > .65);
  assert.equal((await camera()).mode, 'follow', 'Looking behind does not change camera');
  // With the view behind the Lead, each click is the next camera.
  for (const mode of ['elevated', 'tactical', 'follow']) {
    await click();
    await until((m) => window.__powderhounds.leadCamera.mode === m, mode);
  }
  await until(() => window.__powderhounds.fieldPerformance.chase?.mix === 1);
  const after = await ride();
  assert.deepEqual(after.route, before.route, 'The controller camera leaves the tour route alone');
  assert.ok(after.ride.odometer > back.ride.odometer, 'The rider went on down the line throughout');
  console.log('Hourglass: ski run, group framing, camera continuity, three-camera cycle, keyboard and Xbox rear look and recentre verified');

  // The choice is kept: the game comes back on the camera that was picked.
  await page.reload();
  await until(() => !!window.__powderhounds);
  assert.deepEqual(await camera().then(({ mode, chosen }) => ({ mode, chosen })), { mode: 'follow', chosen: true }, 'A picked camera is saved');

  // Practice station starts stopped, so the existing gear control accepts a board.
  const boardUrl = new URL(url);
  boardUrl.searchParams.set('seed', 'RIDING-PLAYGROUND');
  await page.goto(boardUrl.href);
  if (captures) await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  await until(() => !!window.__powderhounds);
  if (await page.evaluate(() => window.__powderhounds.title)) await page.locator('#start-patrol').click();
  await until(() => !window.__powderhounds.title && window.__powderhounds.state.phase === 'practice'
    && window.__powderhounds.state.player.ride?.speed <= 6 && !document.querySelector('.overlay'));
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('n');
  await until(() => window.__powderhounds.state.player.gear === 'board');
  await page.keyboard.press('4');
  await until(() => window.__powderhounds.state.playground.station === 'powder');
  // Third-Person Follow was picked on the tour and is still the camera here.
  await until(() => window.__powderhounds.fieldPerformance.chase?.mix === 1);
  if (captures) await page.waitForTimeout(2100);
  await page.keyboard.down('w');
  await until(() => window.__powderhounds.state.player.ride?.speed > 29 && window.__powderhounds.state.player.ride.odometer > 22);
  // W is down the hill in this picture. The picture goes to the view from above with W still held: the rider keeps
  // going down the hill. The next key pressed is read against the view from above.
  await shot('lead_follow_snowboard');
  const downhill = await spot();
  await page.keyboard.press('c');
  await until(() => window.__powderhounds.leadCamera.mode === 'elevated' && !window.__powderhounds.fieldPerformance.chase?.active);
  await page.waitForTimeout(500);
  const held = await spot();
  assert.ok(held.pos.y > downhill.pos.y + 4 && held.ride.speed > 10, 'A key held across a camera change goes on steering the same way on the mountain');
  await page.keyboard.up('w');
  await page.keyboard.down('d');
  await until((x) => window.__powderhounds.state.player.pos.x > x + 12, held.pos.x);
  await page.keyboard.up('d');
  await page.keyboard.press('k');
  await until(() => window.__powderhounds.fieldPerformance.chase?.mix === 1);
  // Walking back up the hill, the camera comes round behind the Lead: they are not seen from the front.
  await page.keyboard.down('b');
  await until(() => window.__powderhounds.state.player.ride?.speed <= 1);
  await page.keyboard.up('b');
  await page.keyboard.press('v');
  await until(() => !!window.__powderhounds.state.player.hike);
  // S is toward the camera, wherever it is looking: the Lead walks at the lens.
  const foot = await spot();
  const lens = (await camera()).yaw;
  await page.keyboard.down('s');
  await until(({ x, y }) => Math.hypot(window.__powderhounds.state.player.pos.x - x, window.__powderhounds.state.player.pos.y - y) > 8, foot.pos);
  const off = await spot();
  const way = Math.atan2(off.pos.y - foot.pos.y, off.pos.x - foot.pos.x);
  assert.ok(turn(way, lens + Math.PI) < .6, 'On foot, down on the keys is toward the camera');
  // The camera comes round behind them, and the held key goes on meaning the way it meant when it went down.
  await until((w) => {
    const v = window.__powderhounds.leadCamera.yaw - w;
    return Math.abs(Math.atan2(Math.sin(v), Math.cos(v))) < .35;
  }, way);
  const round = await spot();
  await page.waitForTimeout(400);
  const still = await spot();
  assert.ok(turn(Math.atan2(still.pos.y - round.pos.y, still.pos.x - round.pos.x), way) < .3, 'The Lead walks on the same way while the camera comes round behind them');
  await page.keyboard.up('s');
  // The camera is behind them now. A fresh press of W carries on the way they were going.
  await page.keyboard.down('w');
  await until(({ x, y }) => Math.hypot(window.__powderhounds.state.player.pos.x - x, window.__powderhounds.state.player.pos.y - y) > 8, still.pos);
  const on = await spot();
  await page.keyboard.up('w');
  assert.ok(turn(Math.atan2(on.pos.y - still.pos.y, on.pos.x - still.pos.x), way) < .5, 'With the camera behind a walker, up on the keys is the way they are going');
  assert.deepEqual(errors, [], 'No browser or shader errors');
  const clipError = await clipSaved;
  if (clipError) throw clipError;
  console.log(JSON.stringify({ reduced, detail, renderer: first.renderer, elevated, follow, resolution: [first.chase.width, first.chase.height], firstBuildMs: first.chase.buildMs,
    gpuTimer: first.chase.gpuMs, draws: first.chase.drawCalls, triangles: first.chase.triangles }, null, 2));
} finally {
  await browser.close();
}
