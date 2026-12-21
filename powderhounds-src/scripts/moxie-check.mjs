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
const regroup = process.argv.includes('--continue');
const seed = arg('seed', rescue ? 'STORMLINE-0412' : 'HOURGLASS-TOUR-0801');
const region = seed.split('-')[0].toLowerCase();
const hourglass = region === 'hourglass';
const groupSize = hourglass ? 8 : 7;
const devUrl = arg('url', null);
assert.ok(!(rescue || exercise) || devUrl, 'Pass --url for the local Vite server to run a controlled fixture');
assert.ok(!exercise || (hourglass && !rescue), 'The controlled missing-guest exercise is for the Hourglass tour');
assert.ok(!regroup || (!rescue && !exercise), '--continue checks the guided-tour regroup without a rescue fixture');
const B = { a: 0, x: 2, y: 3, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, down: 13, left: 14 };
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
  await session.send('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: size.width, maxHeight: size.height, everyNthFrame: 2 });
  return async (save) => {
    try {
      await session.send('Page.stopScreencast');
      await session.detach();
    } catch (error) {
      if (save) throw error;
    }
    if (!save) return;
    assert.ok(frames.length > 10, 'the field recording contains live browser frames');
    const file = join(captures, rescue ? `${region}_moxie_rescue_recording_demo.mp4`
      : exercise ? 'hourglass_guest_search_recording_demo.mp4'
      : regroup ? `${region}_moxie_bark_to_continue_recording_demo.mp4` : `${region}_moxie_controller_recording_demo.mp4`);
    const fps = 20;
    const ff = spawn(process.env.FFMPEG ?? 'ffmpeg', ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', `${fps}`,
      '-vcodec', 'mjpeg', '-i', 'pipe:0', '-c:v', 'libx264', '-preset', 'veryfast', '-threads', '2', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file],
    { stdio: ['pipe', 'ignore', 'inherit'] });
    const done = new Promise((resolve, reject) => {
      ff.once('error', reject);
      ff.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}`)));
      ff.stdin.on('error', reject);
    });
    let remainingTicks = 0;
    for (let i = 0; i < frames.length; i++) {
      // Respect the recorded cadence without holding a stale frame through a host scheduling stall.
      remainingTicks += Math.min(0.33, Math.max(0, (frames[i + 1]?.at ?? frames[i].at + 1 / fps) - frames[i].at)) * fps;
      if (remainingTicks < 1) continue;
      const jpg = Buffer.from(frames[i].data, 'base64');
      while (remainingTicks >= 1) {
        ff.stdin.write(jpg);
        remainingTicks--;
      }
    }
    ff.stdin.end();
    await done;
  };
}

let finishRecording = async () => {};
let activePage;
async function verify() {
  const context = await browser.newContext({ viewport: size, reducedMotion: 'no-preference' });
  const page = activePage = await context.newPage();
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
  const until = (fn, value) => page.waitForFunction(fn, value, { timeout: 55_000 });
  const state = () => page.evaluate(() => window.__powderhounds.state);
  const set = (update) => page.evaluate(({ button, value, axes }) => {
    if (axes) window.moxiePad.axes = axes;
    if (button !== undefined) window.moxiePad.buttons[button] = value;
  }, update);
  const frames = (count = 2) => page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
  }, count);
  const press = async (button, ms = 115) => {
    await set({ button, value: 1 });
    await Promise.all([frames(), page.waitForTimeout(ms)]);
    await set({ button, value: 0 });
    await frames();
  };
  const switchPad = async (owner) => {
    await set({ button: B.left, value: 1 });
    try { await until((target) => window.__powderhounds.state.control.owner === target, owner); }
    finally { await set({ button: B.left, value: 0 }); }
    // Let the app observe neutral after handing over before sending the new character's buttons.
    await frames();
  };
  const checkDogView = () => until((fallback) => {
    const game = window.__powderhounds;
    const canvas = document.querySelector('canvas.chase3d');
    const style = canvas ? getComputedStyle(canvas) : null;
    const visible = style && style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.9;
    const frame = game.fieldPerformance.chase;
    return fallback ? game.state.control.camera === 'tactical' && !visible
      : game.state.control.camera === 'follow' && visible && frame?.mix >= 0.99 && frame.drawCalls > 0;
  }, canvasOnly);
  const click = (selector) => page.locator(selector).click();
  // The patrol fixture can start on either side of debris or a boulder. Pick legal test
  // waypoints near the indication; the dog still gets there through ordinary controller input.
  const patrolApproach = (target) => page.evaluate(async (target) => {
    const sim = window.__powderhoundsFixture;
    const { clearAt, OBSTACLE } = await import('/powderhounds/src/sim/obstacles.ts');
    const { MOXIE } = await import('/powderhounds/src/sim/search.ts');
    const start = { ...sim.state.moxie.pos };
    const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const clear = (p) => clearAt(p, MOXIE.girth + 1, true) && sim.dogGroundOpen(p);
    const reachable = (a, b) => {
      const count = Math.ceil(gap(a, b) / 4);
      for (let i = 1; i <= count; i++) {
        const t = i / count;
        if (!clear({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })) return false;
      }
      return true;
    };
    const candidateAt = (p, r, k) => ({ x: p.x + Math.cos(k * Math.PI / 8) * r, y: p.y + Math.sin(k * Math.PI / 8) * r });
    const options = [target, ...[16, 25].flatMap((r) => Array.from({ length: 16 }, (_, k) => candidateAt(target, r, k)))].filter(clear);
    const direct = options.find((p) => reachable(start, p));
    if (direct) return [direct];
    const frontier = [{ p: start, ix: 0, iy: 0, route: [] }];
    const visited = new Set(['0,0']);
    const spacing = Math.max(16, 2 * OBSTACLE.rider);
    for (let i = 0; i < frontier.length && i < 250; i++) {
      const current = frontier[i];
      const end = options.find((p) => reachable(current.p, p));
      if (end) return [...current.route, end];
      for (const [dx, dy] of [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]) {
        const ix = current.ix + dx, iy = current.iy + dy, key = `${ix},${iy}`;
        if (visited.has(key)) continue;
        const p = { x: start.x + ix * spacing, y: start.y + iy * spacing };
        if (!reachable(current.p, p)) continue;
        visited.add(key);
        frontier.push({ p, ix, iy, route: [...current.route, p] });
      }
    }
    throw new Error(`No legal rescue approach from ${JSON.stringify(start)} to ${JSON.stringify(target)}`);
  }, target);
  // Send ordinary Gamepad API input against the current picture. Read live state in the page to
  // avoid a round trip and a full world snapshot each time the camera turns.
  const searchViaPad = (target, prompt, waypoints = [target]) => page.evaluate(async ({ target, prompt, waypoints }) => {
    const game = window.__powderhounds;
    const pad = window.moxiePad;
    const start = performance.now();
    const shift = game.state.clock.shift;
    let sniffed = false;
    let remaining = Infinity;
    let waypoint = 0;
    pad.buttons[6] = 1;
    try {
      do {
        const s = game.state;
        const { interaction, clue } = s.control.moxie;
        sniffed ||= clue > 0;
        remaining = Math.hypot(target.x - s.moxie.pos.x, target.y - s.moxie.pos.y);
        if (interaction.includes(prompt) && remaining < 30) return { sniffed, interaction };
        const next = waypoints[waypoint];
        const dx = next.x - s.moxie.pos.x;
        const dy = next.y - s.moxie.pos.y;
        const r = Math.hypot(dx, dy);
        if (r < 6 && waypoint < waypoints.length - 1) {
          waypoint++;
          continue;
        }
        const yaw = game.dogFacing;
        const scale = Math.max(0.35, Math.min(0.78, r / 85)) / (r || 1);
        pad.axes = [(dx * -Math.sin(yaw) + dy * Math.cos(yaw)) * scale, -(dx * Math.cos(yaw) + dy * Math.sin(yaw)) * scale, 0, 0];
        await new Promise(requestAnimationFrame);
      // Preserve the simulation-time limit, while allowing software WebGL to render enough ticks.
      } while (game.state.clock.shift - shift < 12 && performance.now() - start < 180_000);
      return { sniffed, interaction: `${game.state.control.moxie.interaction} (${remaining.toFixed(1)} units from the test destination)` };
    } finally {
      pad.axes = [0, 0, 0, 0];
      pad.buttons[6] = 0;
    }
  }, { target, prompt, waypoints });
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
  const waitForClueResponse = async () => {
    // Keep sniffing in place using the normal gamepad binding. No bark, dig, or test
    // position is passed to the actual rescue response.
    await set({ button: B.lt, value: 1 });
    try {
      await until(() => window.__powderhounds.state.control.leadResponse.basis === 'clue');
    } finally {
      await set({ button: B.lt, value: 0 });
    }
    const snapshot = await state();
    assert.equal(snapshot.control.owner, 'moxie');
    assert.ok(snapshot.control.leadResponse.confidence >= 0.52);
    assert.ok(dist(snapshot.moxie.pos, snapshot.control.leadResponse.destination) < 3, 'the first destination is Moxie’s reported point');
    assert.ok(snapshot.radio.some((r) => r.from === 'Lead' && r.text.startsWith('Copy, Moxie. Strong scent')));
    assert.ok(!snapshot.people.some((p) => p.locatedBy === 'moxie'), 'Lead responds before the find');
    assert.equal(snapshot.patient, null);
    return snapshot;
  };

  await click('#start-patrol');
  // A scenario's card plays it in one click; the one already dealt is opened with the board's own button.
  if ((await state()).seed !== seed) await click(`.seed[data-seed="${seed}"]`);
  else await click('.overlay--board [data-act="close-overlay"]');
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
    await checkDogView();
    assert.match(await page.locator('.tracker').innerText(), /Focus and sweep for scent/);
    assert.doesNotMatch(await page.locator('.tracker').innerText(), /Echo Probe|hold E/);
    const approach = await patrolApproach(destination);
    const { sniffed, interaction } = await searchViaPad(destination, 'Strong scent here', approach);
    assert.ok(sniffed, 'Moxie sampled the avalanche scent');
    assert.match(interaction, /Investigate/);
    const clue = await waitForClueResponse();
    assert.equal(clue.search.strike, null);
    assert.equal(clue.control.leadResponse.group, null, 'patrol does not invent a tour group');
    if (captures) await page.screenshot({ path: join(captures, `${region}_moxie_clue_response.png`) });
    await set({ button: B.x, value: 1 });
    try {
      await until(() => {
        const progress = window.__powderhounds.state.control.moxie.digProgress;
        return progress > 0.25 && progress < 1;
      });
      if (captures) await page.screenshot({ path: join(captures, `${region}_moxie_dig.png`) });
    } finally {
      await set({ button: B.x, value: 0 });
    }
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
  await click(`[data-act="tour-preset"][data-id="${hourglass ? 'ridge-homeward' : 'homeward'}"]`);
  await click('[data-act="tour-meet"]');
  await click('[data-act="tour-beacons"]');
  await click('[data-act="tour-lead-out"]');
  await until(() => window.__powderhounds.state.phase === 'tour' && window.__powderhounds.view === 'field');
  assert.equal((await state()).tour.headcount.withGroup, groupSize);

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
            // Advance the actual notice timer, so the dispatch setup does not depend on host frame pacing.
            for (let frame = 0; frame < 60 && s.phase === 'tour'; frame++) sim.step(0.05);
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
  if (regroup) {
    await press(B.x); // Lead's normal Hold / Regroup command.
    await until(() => window.__powderhounds.state.tour.order === 'hold');
  }
  const before = await state();
  await switchPad('moxie');
  assert.equal((await state()).control.notice, 'NOW PLAYING: MOXIE');
  await checkDogView();
  if (regroup) {
    const prompt = page.locator('.tracker').getByRole('button', { name: /^Bark to continue/ });
    await prompt.waitFor();
    const waiting = await state();
    const next = waiting.tour.route.find((p) => !p.reached);
    assert.ok(next, 'the tour still has an approved waypoint ahead');
    assert.match(await prompt.innerText(), /\bY\b/);
    assert.ok((await prompt.innerText()).includes(next.name), 'the prompt names the next approved waypoint');
    assert.match(await page.locator('.tracker').innerText(), /All guests accounted for/);
    if (captures) await page.screenshot({ path: join(captures, `${region}_moxie_bark_prompt.png`) });
    await press(B.y);
    await until(({ pos, follows }) => {
      const { control, player, tour } = window.__powderhounds.state;
      return control.owner === 'moxie' && tour.order === 'follow' && tour.stats.follows === follows + 1
        && Math.hypot(player.pos.x - pos.x, player.pos.y - pos.y) > 5;
    }, { pos: waiting.player.pos, follows: waiting.tour.stats.follows });
    await prompt.waitFor({ state: 'hidden' });
    const after = await state();
    assert.deepEqual(after.tour.route.map((p) => p.pos), waiting.tour.route.map((p) => p.pos));
    assert.equal(after.tour.headcount.withGroup, groupSize);
    assert.ok(after.radio.some((msg) => msg.from === 'Lead' && msg.text.includes(`Continuing toward ${next.name}`)));
    await page.waitForTimeout(1100);
    await finishRecording(true);
    finishRecording = async () => {};
    assert.deepEqual(errors, [], 'no browser exceptions');
    console.log(JSON.stringify({ scenario: seed, group: groupSize, controlled: after.control.owner, continuedToward: next.name }));
    await context.close();
    return;
  }
  await until(() => window.__powderhounds.state.control.leadStatus.includes('guiding'));
  await until(({ x, y }) => {
    const p = window.__powderhounds.state.player.pos;
    return Math.hypot(p.x - x, p.y - y) > 3;
  }, before.player.pos);
  const running = await state();
  assert.deepEqual(running.tour.route.map((p) => p.pos), before.tour.route.map((p) => p.pos));
  assert.equal(running.tour.headcount.withGroup, groupSize);
  assert.equal(running.phase, 'tour');
  await page.locator('[aria-label="Playing as Moxie"]').first().waitFor();
  assert.equal(await page.locator('[data-act="ability"]').count(), 0, 'the dog HUD does not expose human tools');
  assert.equal(await page.locator('.tracker [data-act="ride"]').count(), 0, 'the dog objective card does not expose Lead route controls');

  await set({ axes: [0, -0.85, 0, 0] });
  await set({ button: B.rt, value: 1 });
  await until(() => window.__powderhounds.state.control.moxie.speed > 30);
  await set({ button: B.a, value: 1 });
  await until(() => window.__powderhounds.state.control.moxie.jumpHeight > 0.4);
  if (captures) await page.screenshot({ path: join(captures, `${region}_moxie_jump.png`) });
  await set({ button: B.a, value: 0 });
  await until(() => window.__powderhounds.state.control.moxie.jumpHeight === 0);
  assert.ok(dist((await state()).moxie.pos, running.moxie.pos) > 3);
  if (!canvasOnly) {
    await set({ axes: [0, 0, 0.62, 0], button: B.rt, value: 0 });
    await until(() => Math.abs(window.__powderhounds.state.control.moxie.cameraYaw) > 0.07);
  } else await set({ button: B.rt, value: 0 });
  await set({ axes: [0, 0, 0, 0] });
  if (captures) await page.screenshot({ path: join(captures, `${region}_moxie_follow.png`) });
  if (!exercise && !canvasOnly) {
    // The right stick pulled back tips the camera down over her, and leaves the distance alone; D-pad Down lets it out.
    const distance = (await state()).control.moxie.cameraDistance ?? 34;
    await set({ axes: [0, 0, 0, 0.6] });
    await until(() => (window.__powderhounds.state.control.moxie.cameraPitch ?? 0) > 0.1);
    await set({ axes: [0, 0, 0, 0] });
    assert.equal((await state()).control.moxie.cameraDistance ?? 34, distance, 'the right stick does not move the camera in or out');
    await set({ button: B.down, value: 1 });
    await until((before) => window.__powderhounds.state.control.moxie.cameraDistance > before + 0.25, distance);
    await set({ button: B.down, value: 0 });
    await press(B.rb);
    await until(() => window.__powderhounds.state.control.camera === 'tactical');
    await press(B.rb);
    await until(() => window.__powderhounds.state.control.camera === 'follow');
    await checkDogView();
  }

  if (exercise) {
    await until(() => typeof window.moxieExercise === 'function');
    const destination = await page.evaluate(() => window.moxieExercise());
    await until(() => window.__powderhounds.state.phase === 'incident');
    assert.equal((await state()).tour.headcount.separated, 1);
    finishRecording = await record(context, page);
    await page.waitForTimeout(140);
    const { sniffed, interaction } = await searchViaPad(destination, 'Bark');
    assert.ok(sniffed, 'the fictional scent cue was readable during the search');
    assert.match(interaction, /Bark/);
    const clue = await waitForClueResponse();
    await until((pos) => {
      const { control, player, tour } = window.__powderhounds.state;
      const r = control.leadResponse;
      return control.owner === 'moxie' && r.basis === 'clue' && r.group?.gathered === r.group?.of
        && tour.headcount.withGroup === 7 && Math.hypot(player.pos.x - pos.x, player.pos.y - pos.y) > 5
        && (r.phase === 'approaching' || r.phase === 'staged');
    }, clue.player.pos);
    if (captures) await page.screenshot({ path: join(captures, 'hourglass_moxie_lead_approaching.png') });
    await until(() => window.__powderhounds.state.control.leadResponse.phase === 'staged');
    if (captures) await page.screenshot({ path: join(captures, 'hourglass_moxie_lead_staged.png') });
    await press(B.y);
    await until(() => window.__powderhounds.state.people.some((p) => p.locatedBy === 'moxie'));
    await until(() => window.__powderhounds.state.tour.alert?.held);
    await until(() => window.__powderhounds.state.control.leadStatus.includes('Approaching') || window.__powderhounds.state.control.leadStatus.includes('Switch to Lead'));
    assert.equal((await state()).tour.order, 'hold');
    await until(() => window.__powderhounds.state.control.leadStatus.startsWith('At the response point'));
    if (captures) await page.screenshot({ path: join(captures, 'hourglass_moxie_guest_alert.png') });
  }

  // Collect display pacing and the game's own renderer counters without recording overhead.
  const handoff = exercise ? (await state()).player.pos : null;
  await switchPad('lead');
  if (exercise) {
    assert.ok(dist((await state()).player.pos, handoff) < 1, 'handoff keeps the Lead at the response point');
    await press(B.a);
    await until(() => window.__powderhounds.state.phase === 'tour' && window.__powderhounds.state.tour.headcount.withGroup === 8);
    await page.waitForTimeout(700);
    await finishRecording(true);
    finishRecording = async () => {};
    assert.ok(await page.evaluate(() => window.moxieFinishTour()), 'the original route still completes after rejoining the guest');
    await until(() => window.__powderhounds.state.phase === 'debrief');
    const finished = await state();
    const home = finished.debrief.tour.headcount.filter((guest) => guest.status === 'at-lodge').length;
    assert.equal(home, 8);
    assert.ok(finished.tour.incidents.some((incident) => incident.foundBy.includes('moxie')));
    assert.deepEqual(errors, [], 'no browser exceptions');
    console.log(JSON.stringify({ scenario: seed, group: home, reunitedBy: 'Moxie and Lead' }));
    await context.close();
    return;
  }
  await page.getByText('NOW PLAYING: LEAD', { exact: true }).waitFor();
  await page.waitForTimeout(600);
  await finishRecording(true);
  finishRecording = async () => {};
  await until(() => !window.__powderhounds.fieldPerformance.chase?.active);
  const leadPerf = await sample();
  await page.evaluate(() => document.activeElement?.blur());
  await page.keyboard.press('Tab');
  await until(() => window.__powderhounds.state.control.owner === 'moxie');
  await checkDogView();
  await page.waitForTimeout(700);
  const perf = await sample();
  assert.ok(perf.rumbleCalls > 0, 'Moxie gameplay uses the existing supported haptic actuator');
  await press(B.view);
  await until(() => window.__powderhounds.view === 'ops');
  await press(B.view);
  await until(() => window.__powderhounds.view === 'field');
  await checkDogView();
  if (!canvasOnly) {
    const lostContext = await page.evaluate(() => {
      const ext = document.querySelector('canvas.chase3d').getContext('webgl2')?.getExtension('WEBGL_lose_context');
      ext?.loseContext();
      return !!ext;
    });
    if (lostContext) {
      await until(() => {
        const game = window.__powderhounds;
        return game.state.control.camera === 'tactical' && game.fieldPerformance.chase?.failed && !game.fieldPerformance.chase.active;
      });
      assert.equal((await state()).control.owner, 'moxie', 'losing the chase context does not change control ownership');
    }
  }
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
} catch (error) {
  const snapshot = await activePage?.evaluate(() => {
    const game = window.__powderhounds;
    if (!game) return null;
    const { phase, paused, clock, control, moxie, tour } = game.state;
    return { phase, paused, clock, view: game.view, control, moxie: moxie.pos, headcount: tour?.headcount,
      chase: game.fieldPerformance.chase, renderer: game.renderer };
  }).catch(() => null);
  if (snapshot) console.error(JSON.stringify(snapshot, null, 2));
  throw error;
} finally {
  await finishRecording(false);
  await browser.close();
  await new Promise((resolve) => server.server.close(resolve));
}
