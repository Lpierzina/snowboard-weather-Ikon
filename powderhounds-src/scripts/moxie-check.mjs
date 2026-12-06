// Browser verification of the live field using the same standard Gamepad API as an Xbox pad.
// `--captures /path` also records the handoffs and locomotion. `--canvas` verifies the fallback.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME, dist, serveRepo } from './tour-check.mjs';

const captures = arg('captures', null);
const canvasOnly = process.argv.includes('--canvas');
const low = process.argv.includes('--low');
const exercise = process.argv.includes('--exercise');
const rescue = process.argv.includes('--rescue');
const seed = arg('seed', rescue ? 'STORMLINE-0412' : 'HOURGLASS-TOUR-0801');
const devUrl = arg('url', null);
assert.ok(!(rescue || exercise) || devUrl, 'Pass --url for the local Vite server to run a controlled fixture');
const B = { a: 0, x: 2, y: 3, lt: 6, rt: 7, view: 8, menu: 9, left: 14 };
const size = { width: 1200, height: 760 };
const server = await serveRepo();
const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', ...(canvasOnly ? ['--disable-webgl'] : [])],
});

function installController() {
  const pad = window.moxiePad = { axes: [0, 0, 0, 0], buttons: Array(17).fill(0), rumble: [] };
  Object.defineProperty(navigator, 'getGamepads', { value: () => [{
    index: 0, id: 'Xbox simulated', connected: true, mapping: 'standard', axes: pad.axes,
    buttons: pad.buttons.map((value) => ({ value, pressed: value >= 0.5, touched: value > 0 })),
    timestamp: performance.now(),
    vibrationActuator: {
      effects: ['dual-rumble'],
      type: 'dual-rumble',
      playEffect(type, options) { pad.rumble.push({ type, ...options }); return Promise.resolve('complete'); },
      reset() { return Promise.resolve('complete'); },
    },
  }] });
}

/** Chrome supplies screenshots from the actual game tab; encode with system ffmpeg when requested. */
async function record(context, page) {
  if (!captures) return async () => {};
  await mkdir(captures, { recursive: true });
  const session = await context.newCDPSession(page);
  const frames = [];
  session.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    frames.push({ data, at: metadata.timestamp ?? Date.now() / 1000 });
    void session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await session.send('Page.startScreencast', { format: 'jpeg', quality: 87, maxWidth: size.width, maxHeight: size.height, everyNthFrame: 1 });
  return async (save) => {
    await session.send('Page.stopScreencast');
    await session.detach();
    if (!save) return;
    assert.ok(frames.length > 10, 'the field recording contains live browser frames');
    const file = join(captures, rescue ? 'stormline_moxie_rescue_recording_demo.mp4'
      : exercise ? 'hourglass_guest_search_recording_demo.mp4' : 'hourglass_moxie_controller_recording_demo.mp4');
    const ff = spawn(process.env.FFMPEG ?? 'ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', '30',
      '-vcodec', 'mjpeg', '-i', 'pipe:0', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file],
    { stdio: ['pipe', 'ignore', 'inherit'] });
    const done = new Promise((resolve, reject) => {
      ff.once('error', reject);
      ff.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`)));
      ff.stdin.on('error', reject);
    });
    const start = frames[0].at;
    let i = 0;
    for (let t = start; t <= frames.at(-1).at; t += 1 / 30) {
      while (i + 1 < frames.length && frames[i + 1].at <= t) i++;
      ff.stdin.write(Buffer.from(frames[i].data, 'base64'));
    }
    ff.stdin.end();
    await done;
  };
}

let finishRecording = async () => {};
async function verify() {
  const context = await browser.newContext({ viewport: size, reducedMotion: 'no-preference' });
  const page = await context.newPage();
  // Keep the loaded game fixed while the dev server is still watching the working tree.
  if (devUrl) await page.routeWebSocket('**', () => {});
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(installController);
  if (low) await page.addInitScript(() => localStorage.setItem('powderhounds.settings.v1', JSON.stringify({ terrain: 'low' })));
  const url = new URL(devUrl ?? `${server.origin}/powderhounds/`);
  url.searchParams.set('seed', seed);
  url.searchParams.set('map-start', 'classic');
  url.searchParams.set('perf', '1');
  if (rescue || exercise) url.searchParams.set('fixture', 'moxie');
  await page.goto(url.href);
  if (captures) await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  const until = (fn, value) => page.waitForFunction(fn, value, { timeout: 25_000 });
  const state = () => page.evaluate(() => window.__powderhounds.state);
  const set = (update) => page.evaluate(({ button, value, axes }) => {
    if (axes) window.moxiePad.axes = axes;
    if (button !== undefined) window.moxiePad.buttons[button] = value;
  }, update);
  const press = async (button, ms = 115) => {
    await set({ button, value: 1 });
    await page.waitForTimeout(ms);
    await set({ button, value: 0 });
  };
  const switchPad = async (owner) => {
    await set({ button: B.left, value: 1 });
    try { await until((target) => window.__powderhounds.state.control.owner === target, owner); }
    finally { await set({ button: B.left, value: 0 }); }
    // Let the app observe neutral after handing over before sending the new character's buttons.
    await page.waitForTimeout(140);
  };
  const click = (selector) => page.locator(selector).click();
  const steerToward = async (target, strength = 0.72) => {
    const { state: s, dogFacing } = await page.evaluate(() => ({
      state: window.__powderhounds.state, dogFacing: window.__powderhounds.dogFacing,
    }));
    const yaw = s.control.camera === 'follow' && !canvasOnly ? dogFacing : -Math.PI / 2;
    const dx = target.x - s.moxie.pos.x;
    const dy = target.y - s.moxie.pos.y;
    const scale = strength / (Math.hypot(dx, dy) || 1);
    await set({ axes: [(dx * -Math.sin(yaw) + dy * Math.cos(yaw)) * scale, -(dx * Math.cos(yaw) + dy * Math.sin(yaw)) * scale, 0, 0] });
  };
  const sample = () => page.evaluate(async () => {
    const intervals = [];
    let prev = await new Promise(requestAnimationFrame);
    for (let i = 0; i < 80; i++) {
      const current = await new Promise(requestAnimationFrame);
      intervals.push(current - prev);
      prev = current;
    }
    intervals.sort((a, b) => a - b);
    const game = window.__powderhounds;
    return {
      frameMedianMs: intervals[40], frameP95Ms: intervals[75],
      field: game.fieldPerformance, phaser: game.renderer,
      heapBytes: performance.memory?.usedJSHeapSize,
      rumbleCalls: window.moxiePad.rumble.length,
    };
  });

  await click('#start-patrol');
  if ((await state()).seed !== seed) await click(`.seed[data-seed="${seed}"]`);
  await click('.overlay--board [data-act="close-overlay"]');
  if (rescue) {
    // Test-only setup: play the real opening and respond to its original avalanche.
    // The scenario truth stays inside the dev harness and is never part of the production UI.
    const destination = await page.evaluate(async () => {
      const { Autopilot } = await import('/powderhounds/src/sim/autopilot.ts');
      const { briefing, opening, respond } = await import('/powderhounds/tests/shift.ts');
      const sim = window.__powderhoundsFixture;
      if (!sim) throw new Error('The Moxie fixture URL must be served by Vite dev');
      const pilot = new Autopilot(sim);
      const plan = { stageCat: true, cannonAndRecheck: null, evac: 'sled' };
      briefing(sim, plan);
      opening({ sim, pilot }, plan);
      respond({ sim, pilot }, plan);
      const at = sim.debugReveal().alertPoint;
      if (!at) throw new Error('No avalanche target in the original scenario');
      const origin = sim.state.player.pos;
      const bearing = { x: origin.x - at.x, y: origin.y - at.y };
      const r = Math.hypot(bearing.x, bearing.y) || 1;
      pilot.moveTo({ x: at.x + bearing.x * 80 / r, y: at.y + bearing.y * 80 / r }, 18, 30);
      window.moxieConfirm = () => pilot.moveTo(at, 8, 40) && pilot.homeIn();
      window.moxieStabilize = () => pilot.stabilize();
      return at;
    });
    if (await page.evaluate(() => window.__powderhounds.view === 'ops')) await page.keyboard.press('m');
    await until(() => window.__powderhounds.state.phase === 'incident' && window.__powderhounds.view === 'field');
    finishRecording = await record(context, page);
    await switchPad('moxie');
    await set({ button: B.lt, value: 1 });
    let sniffed = false;
    for (let i = 0; i < 220; i++) {
      const d = (await state()).control.moxie;
      if (d.interaction.includes('Investigate') && dist((await state()).moxie.pos, destination) < 30) break;
      sniffed ||= d.clue > 0;
      await steerToward(destination);
      await page.waitForTimeout(70);
    }
    await set({ axes: [0, 0, 0, 0], button: B.lt, value: 0 });
    assert.ok(sniffed, 'Moxie sampled the avalanche scent');
    assert.match((await state()).control.moxie.interaction, /Investigate/);
    await page.waitForTimeout(200);
    await press(B.x);
    await until(() => window.__powderhounds.state.control.moxie.digProgress > 0.25);
    if (captures) await page.screenshot({ path: join(captures, 'stormline_moxie_dig.png') });
    await until(() => window.__powderhounds.state.people.some((p) => p.locatedBy === 'moxie'));
    const indicated = await state();
    assert.equal(indicated.search.strike, null, 'a dog alert cannot confirm a probe strike');
    assert.equal(indicated.patient, null, 'a dog alert cannot extract a patient');
    await switchPad('lead');
    assert.ok(await page.evaluate(() => window.moxieConfirm()), 'Lead confirms with Echo Probe');
    await until(() => window.__powderhounds.state.search.strike !== null);
    await set({ button: B.a, value: 1 });
    await until(() => window.__powderhounds.state.patient !== null);
    await set({ button: B.a, value: 0 });
    assert.ok(await page.evaluate(() => window.moxieStabilize()), 'Lead performs stabilization');
    await until(() => window.__powderhounds.state.people.some((p) => p.locatedBy === 'moxie' && p.status === 'rescued'));
    await page.waitForTimeout(1200);
    await finishRecording(true);
    finishRecording = async () => {};
    assert.deepEqual(errors, [], 'no browser exceptions');
    console.log(JSON.stringify({ scenario: seed, find: 'Moxie', probeExcavationAndStabilization: 'Lead' }));
    await context.close();
    return;
  }
  await click('[data-act="tour-preset"][data-id="ridge-homeward"]');
  await click('[data-act="tour-meet"]');
  await click('[data-act="tour-beacons"]');
  await click('[data-act="tour-lead-out"]');
  await until(() => window.__powderhounds.state.phase === 'tour' && window.__powderhounds.view === 'field');
  assert.equal((await state()).tour.headcount.withGroup, 8);

  if (exercise) {
    // Controlled fixture against the Vite dev server only. The existing separation is
    // triggered on a real TourSim; the player still has to find, signal and check the guest.
    await page.evaluate(async () => {
      const { clearAt } = await import('/powderhounds/src/sim/obstacles.ts');
      const { zoneAt } = await import('/powderhounds/src/sim/resort.ts');
      const { Autopilot } = await import('/powderhounds/src/sim/autopilot.ts');
      const { guideDown, finishTour } = await import('/powderhounds/tests/tour.ts');
      const sim = window.__powderhoundsFixture;
      if (!sim) throw new Error('The Moxie fixture URL must be served by Vite dev');
      window.moxieExercise = () => {
          const s = sim.state;
          const id = s.tour.guests.findLast((g) => g.status === 'with-group').id;
          const start = s.moxie.pos;
          for (const turn of [0, 0.4, -0.4, 0.9, -0.9, Math.PI]) {
            const yaw = s.control.moxie.heading + turn;
            const direction = { x: Math.cos(yaw), y: Math.sin(yaw) };
            const point = (r) => ({ x: start.x + direction.x * r, y: start.y + direction.y * r });
            const at = point(120);
            const clear = (p) => {
              const zone = zoneAt(p);
              return clearAt(p, 6) && (!zone || (zone.kind !== 'boundary' && s.zones[zone.id].status === 'open'));
            };
            const fromLead = (t) => ({ x: s.player.pos.x + (at.x - s.player.pos.x) * t, y: s.player.pos.y + (at.y - s.player.pos.y) * t });
            if (![15, 30, 45, 60, 75, 90, 105, 120].every((r) => clear(point(r)))
                || ![0.1, 0.25, 0.4, 0.55, 0.7, 0.85].every((f) => clear(fromLead(f)))) continue;
            sim.separate(id, 'lost', at, s.guests[id].pos, direction, 'Lost sight of the group in a controlled search exercise');
            return at;
          }
          throw new Error('No clear guest-search exercise ground near Moxie');
      };
      window.moxieFinishTour = () => {
        const run = { sim, pilot: new Autopilot(sim) };
        guideDown(run, { preset: 'ridge-homeward' });
        return finishTour(run);
      };
    });
  }

  if (!exercise) finishRecording = await record(context, page);
  await set({ axes: [0, 0.75, 0, 0] });
  await page.waitForTimeout(330);
  await set({ axes: [0, 0, 0, 0] });
  await press(B.left, 110);
  assert.equal((await state()).control.owner, 'lead', 'a D-pad tap does not switch');
  const before = await state();
  await switchPad('moxie');
  await until(() => window.__powderhounds.state.control.leadStatus.includes('guiding'));
  await page.waitForTimeout(750);
  const running = await state();
  assert.ok(dist(running.player.pos, before.player.pos) > 3, 'AI Lead continues moving along the plan');
  assert.deepEqual(running.tour.route.map((p) => p.pos), before.tour.route.map((p) => p.pos));
  assert.equal(running.tour.headcount.withGroup, 8);
  assert.equal(running.phase, 'tour');
  assert.equal(running.control.notice, 'NOW PLAYING: MOXIE');
  if (!exercise) await page.getByText('NOW PLAYING: MOXIE', { exact: true }).waitFor();

  await set({ axes: [0, -0.85, 0, 0] });
  await set({ button: B.rt, value: 1 });
  await until(() => window.__powderhounds.state.control.moxie.speed > 30);
  await set({ button: B.a, value: 1 });
  await until(() => window.__powderhounds.state.control.moxie.jumpHeight > 0.4);
  if (captures && !exercise) await page.screenshot({ path: join(captures, 'hourglass_moxie_jump.png') });
  await set({ button: B.a, value: 0 });
  await until(() => window.__powderhounds.state.control.moxie.jumpHeight === 0);
  assert.ok(dist((await state()).moxie.pos, running.moxie.pos) > 3);
  if (!canvasOnly) {
    await set({ axes: [0, 0, 0.62, 0], button: B.rt, value: 0 });
    await until(() => Math.abs(window.__powderhounds.state.control.moxie.cameraYaw) > 0.07);
  } else await set({ button: B.rt, value: 0 });
  await set({ axes: [0, 0, 0, 0] });
  if (captures && !exercise) await page.screenshot({ path: join(captures, 'hourglass_moxie_follow.png') });

  if (exercise) {
    await until(() => typeof window.moxieExercise === 'function');
    const destination = await page.evaluate(() => window.moxieExercise());
    finishRecording = await record(context, page);
    await until(() => window.__powderhounds.state.phase === 'incident');
    assert.equal((await state()).tour.headcount.separated, 1);
    await page.waitForTimeout(140);
    await set({ button: B.lt, value: 1 });
    // Steer on the gamepad and stop on the game's own local interaction cue.
    let sniffed = false;
    for (let i = 0; i < 140; i++) {
      const s = await state();
      const d = s.control.moxie;
      if (d.interaction.includes('Bark')) break;
      sniffed ||= d.clue > 0;
      await steerToward(destination);
      await page.waitForTimeout(70);
    }
    await set({ axes: [0, 0, 0, 0], button: B.lt, value: 0 });
    assert.ok(sniffed, 'the fictional scent cue was readable during the search');
    assert.match((await state()).control.moxie.interaction, /Bark/);
    await press(B.y);
    await until(() => window.__powderhounds.state.people.some((p) => p.locatedBy === 'moxie'));
    await until(() => window.__powderhounds.state.tour.alert?.held);
    await until(() => window.__powderhounds.state.control.leadStatus.includes('Approaching') || window.__powderhounds.state.control.leadStatus.includes('Switch to Lead'));
    assert.equal((await state()).tour.order, 'hold');
    await until(() => window.__powderhounds.state.control.leadStatus.startsWith('At the response point'));
    if (captures) await page.screenshot({ path: join(captures, 'hourglass_moxie_guest_alert.png') });
  }

  // Collect display pacing and the game's own renderer counters without recording overhead.
  await switchPad('lead');
  if (exercise) {
    await press(B.a);
    await until(() => window.__powderhounds.state.phase === 'tour' && window.__powderhounds.state.tour.headcount.withGroup === 8);
    await page.waitForTimeout(700);
    assert.ok(await page.evaluate(() => window.moxieFinishTour()), 'the original route still completes after rejoining the guest');
    await until(() => window.__powderhounds.state.phase === 'debrief');
    const finished = await state();
    const home = finished.debrief.tour.headcount.filter((guest) => guest.status === 'at-lodge').length;
    assert.equal(home, 8);
    assert.ok(finished.tour.incidents.some((incident) => incident.foundBy.includes('moxie')));
    await page.waitForTimeout(1300);
    await finishRecording(true);
    finishRecording = async () => {};
    assert.deepEqual(errors, [], 'no browser exceptions');
    console.log(JSON.stringify({ scenario: seed, group: home, reunitedBy: 'Moxie and Lead' }));
    await context.close();
    return;
  }
  await page.getByText('NOW PLAYING: LEAD', { exact: true }).waitFor();
  await page.waitForTimeout(600);
  await finishRecording(true);
  finishRecording = async () => {};
  const leadPerf = await sample();
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Tab');
  await until(() => window.__powderhounds.state.control.owner === 'moxie');
  await page.waitForTimeout(700);
  const perf = await sample();
  assert.ok(perf.rumbleCalls > 0, 'Moxie gameplay uses the existing supported haptic actuator');
  await press(B.view);
  await until(() => window.__powderhounds.view === 'ops');
  await press(B.view);
  await until(() => window.__powderhounds.view === 'field');
  await press(B.menu);
  await until(() => window.__powderhounds.state.paused);
  const paused = await state();
  await page.keyboard.press('Tab');
  assert.equal((await state()).control.owner, 'moxie', 'switching does not move or detach a paused actor');
  assert.deepEqual((await state()).moxie.pos, paused.moxie.pos);
  await page.getByRole('button', { name: 'Restart shift' }).click();
  await until(() => window.__powderhounds.state.phase === 'briefing');
  assert.equal((await state()).control.owner, 'lead', 'a restart begins with the Lead');
  assert.deepEqual(errors, [], 'no browser exceptions');
  console.log(JSON.stringify({ scenario: paused.seed, rendererFallback: canvasOnly, detail: low ? 'low' : 'high', lead: leadPerf, moxie: perf }, null, 2));
  await context.close();
}

try {
  await verify();
} finally {
  await finishRecording(false);
  await browser.close();
  await new Promise((resolve) => server.server.close(resolve));
}
