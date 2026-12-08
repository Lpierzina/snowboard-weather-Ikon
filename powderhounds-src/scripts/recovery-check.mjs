// Real browser input/rendering and simulated standard Xbox hardware. The dev fixture sets the
// initial practice location, not the recovery state. No fixture is used from the first throttle input onwards.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { CHROME, arg } from './tour-check.mjs';

const base = arg('url', 'http://127.0.0.1:5173/powderhounds/');
const out = arg('artifacts', '/tmp/powderhounds-recovery-evidence');
const baseline = process.argv.includes('--before');
const sampleOnly = baseline || process.argv.includes('--sample-only');
const mode = arg('case', 'rock');
const start = arg('point', null)?.split(',').map(Number);
const buttons = { a: 0, b: 1, x: 2, lt: 6, rt: 7, view: 8, up: 12, down: 13 };
const size = { width: 1280, height: 720 };
const browser = await chromium.launch({ executablePath: CHROME,
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
await mkdir(out, { recursive: true });

try {
  const context = await browser.newContext({ viewport: size, ...(sampleOnly ? {} : { recordVideo: { dir: out, size } }) });
  const page = await context.newPage();
  page.setDefaultTimeout(90_000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.routeWebSocket('**', () => {});
  await page.addInitScript(() => {
    localStorage.setItem('powderhounds.settings.v1', JSON.stringify({
      sound: false, hintSeen: true, leadView: 'follow', cameraChosen: true,
    }));
    const pad = window.recoveryPad = { axes: [0, 0, 0, 0], buttons: Array(17).fill(0), reads: 0, haptics: [] };
    const vibrationActuator = { type: 'dual-rumble', effects: ['dual-rumble'],
      playEffect: (name, levels) => { pad.haptics.push([name, levels]); return Promise.resolve('complete'); },
      reset: () => Promise.resolve('complete') };
    Object.defineProperty(navigator, 'getGamepads', { value: () => {
      pad.reads++;
      return [{ id: 'Xbox simulated', index: 0, mapping: 'standard', connected: true, axes: pad.axes,
        buttons: pad.buttons.map((value) => ({ value, pressed: value >= .5, touched: value > 0 })), vibrationActuator }];
    } });
  });
  const until = async (fn, value = null) => {
    try {
      await page.waitForFunction(fn, value);
    } catch (error) {
      console.error(await page.evaluate(() => {
        const game = window.__powderhounds;
        if (!game) return document.title;
        const s = game.state;
        return { title: game.title, view: game.view, phase: s.phase, player: s.player.mode,
          sled: s.snowmobile.motion?.status, controller: game.controller, errors: document.body.innerText.slice(0, 300) };
      }).catch(() => null));
      throw new Error(`Waiting for ${fn.toString()}`, { cause: error });
    }
  };
  const set = async (keys = {}, steer = 0, walk = 0) => {
    const reads = await page.evaluate(({ entries, steer, walk }) => {
      const pad = window.recoveryPad;
      pad.buttons.fill(0);
      for (const [index, value] of entries) pad.buttons[index] = value;
      pad.axes[0] = steer;
      pad.axes[1] = walk;
      return pad.reads;
    }, { entries: Object.entries(keys).map(([id, value]) => [buttons[id], value]), steer, walk });
    await until((n) => window.recoveryPad.reads >= n + 2, reads);
  };
  const tap = async (button) => { await set({ [button]: 1 }); await set(); };
  const state = () => page.evaluate(() => {
    const g = window.__powderhounds, s = g.state;
    return { sled: s.snowmobile, player: s.player, tomas: s.tomas, phase: s.phase, camera: g.leadCamera,
      radio: s.radio.map((m) => m.text), clock: s.clock.shift, perf: g.fieldPerformance, haptics: window.recoveryPad.haptics.length };
  });
  const screenshot = (name) => page.screenshot({ path: join(out, `${name}.png`) });
  const sample = () => page.evaluate(async () => {
    const rows = [];
    for (let i = 0; i < 32; i++) {
      await new Promise(requestAnimationFrame);
      const { simulationMs, updateMs, chase } = window.__powderhounds.fieldPerformance;
      rows.push({ simulationMs, updateMs, chaseDrawMs: chase?.drawMs ?? null });
    }
    return rows;
  });
  const url = new URL(base);
  for (const [k, v] of Object.entries({ seed: 'STORMLINE-0412', fixture: 'moxie', perf: '1' })) url.searchParams.set(k, v);
  await page.goto(url.href);
  await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  await until(() => window.__powderhoundsFixture && !document.querySelector('#start-patrol')?.disabled);
  await tap('a');
  if (await page.evaluate(() => window.__powderhounds.title)) await tap('a');
  await until(() => !window.__powderhounds.title && !!document.querySelector('.overlay--board'));
  await tap('b');
  await until(() => !document.querySelector('.overlay--board'));
  await page.evaluate(() => {
    const sim = window.__powderhoundsFixture;
    sim.markZone('north-bowl');
    sim.setWaypointToLandmark('north-bowl');
    sim.decideSnowcat(false);
    if (!sim.headOut().ok) throw new Error('Could not start patrol');
  });
  if (await page.evaluate(() => window.__powderhounds.view !== 'field')) await tap('view');
  await until(() => window.__powderhounds.view === 'field' && window.__powderhounds.camera.blend < .04);
  if (start) {
    await page.evaluate(([x, y, heading]) => {
      const { state: s } = window.__powderhoundsFixture;
      s.snowmobile.pos = s.player.pos = { x, y };
      s.snowmobile.facing = s.player.facing = { x: Math.cos(heading), y: Math.sin(heading) };
      s.player.moveTarget = null;
    }, start);
  }
  await tap('a');
  await until(() => window.__powderhounds.state.player.mode === 'snowmobile' && !!window.__powderhounds.state.snowmobile.motion);
  const timings = { mounted: await sample() };
  const initial = await state();
  console.log(`${mode}: mounted on ${initial.sled.motion.snow}`);

  if (sampleOnly) {
    await screenshot(baseline ? 'before_snowmobile' : 'after_snowmobile');
    await writeFile(join(out, baseline ? 'baseline-snowmobile.json' : 'updated-snowmobile.json'), JSON.stringify({ initial, timings }, null, 2));
  } else {
    assert.ok(start, 'Supply a reproducible deep shoulder with --point x,y,heading');
    // Back may first dismiss the initial probe tip or a map selection.
    for (let i = 0; i < 4 && !(await page.evaluate(() => window.__powderhounds.controller.hud)); i++) await tap('b');
    assert.ok(await page.evaluate(() => window.__powderhounds.controller.hud), 'normal riding still offers the B-button HUD');
    await tap('b');
    await until(() => !window.__powderhounds.controller.hud);
    console.log(`${mode}: normal B opens and closes Commands`);
    await set({ rt: 1 });
    await until(() => window.__powderhounds.state.snowmobile.motion.status === 'bogged');
    await set();
    const bog = await state();
    console.log(`${mode}: ${bog.sled.motion.buried ? 'buried' : 'mild bog'} at ${Math.round(bog.sled.pos.x)},${Math.round(bog.sled.pos.y)}`);
    await screenshot(`${mode}_bog`);
    if (mode === 'rock') {
      assert.equal(bog.sled.motion.buried, false, 'this location should cause a shallow bog');
      for (let taps = 0; taps < 6; taps++) {
        await until(() => window.__powderhounds.state.snowmobile.motion.bounceWait === 0);
        await tap('b');
        if ((await state()).sled.motion.status === 'riding') break;
      }
      const upright = await state();
      assert.equal(upright.sled.motion.status, 'riding');
      assert.ok(upright.sled.motion.bounces > bog.sled.motion.bounces);
      assert.equal(upright.sled.motion.jumps, initial.sled.motion.jumps, 'rocking stays on the snow');
      console.log(`${mode}: released after ${upright.sled.motion.bounces - bog.sled.motion.bounces} rock taps`);
      await set({ x: 1 }, .85);
      await until((heading) => Math.abs(Math.atan2(Math.sin(window.__powderhounds.state.snowmobile.motion.heading - heading),
        Math.cos(window.__powderhounds.state.snowmobile.motion.heading - heading))) > .20, upright.sled.motion.heading);
      await screenshot('snowmobile_pivot');
      await set();
    } else if (mode === 'shovel') {
      assert.equal(bog.sled.motion.buried, true, 'this location should bury the track');
      await tap('a'); // Dismount
      await until(() => window.__powderhounds.state.player.mode === 'foot');
      await tap('a'); // Take the shovel
      await until(() => !!window.__powderhounds.state.snowmobile.shovelTarget);
      // Walk from the rider's step-off spot to the highlight with the left stick.
      for (let i = 0; i < 40; i++) {
        const stick = await page.evaluate(() => {
          const game = window.__powderhounds;
          const { player, snowmobile } = game.state;
          const dx = snowmobile.shovelTarget.x - player.pos.x, dy = snowmobile.shovelTarget.y - player.pos.y;
          const gap = Math.hypot(dx, dy);
          if (gap < 16) return null;
          const yaw = game.leadCamera.shown ? game.leadCamera.yaw : -Math.PI / 2;
          const scale = .68 / gap;
          return [scale * (-dx * Math.sin(yaw) + dy * Math.cos(yaw)),
            scale * (-dx * Math.cos(yaw) - dy * Math.sin(yaw))];
        });
        if (!stick) break;
        await set({}, ...stick);
      }
      await set();
      await until(() => {
        const { player, snowmobile } = window.__powderhounds.state;
        return Math.hypot(player.pos.x - snowmobile.shovelTarget.x, player.pos.y - snowmobile.shovelTarget.y) < 20;
      });
      await tap('a'); // Dig out the track
      await until(() => window.__powderhounds.state.player.channel?.kind === 'shovel-snowmobile');
      await screenshot('snowmobile_shoveling');
      await until(() => window.__powderhounds.state.snowmobile.motion.status === 'riding');
      await tap('a'); // Remount
    } else if (mode === 'tow') {
      await tap('up');
      const command = '[data-act="pad-command"][data-id="vehicle-recovery"]';
      await page.locator(command).waitFor();
      // Move focus with the real D-pad until the contextual radio command is selected.
      for (let i = 0; i < 30 && !(await page.evaluate((q) => document.activeElement?.matches(q), command)); i++) await tap('down');
      assert.ok(await page.evaluate((q) => document.activeElement?.matches(q), command), 'radio command is selectable by controller');
      await tap('a');
      await until(() => !!window.__powderhounds.state.snowmobile.recovery?.rope.hitched);
      await screenshot('snowmobile_tow_line');
      timings.towing = await sample();
      await until(() => window.__powderhounds.state.radio.some((m) => /back on the groomed trail/i.test(m.text)));
      const delivered = await state();
      assert.ok(Math.hypot(delivered.sled.pos.x - bog.sled.pos.x, delivered.sled.pos.y - bog.sled.pos.y) > 5);
      assert.equal(delivered.sled.motion.status, 'riding');
      await set({ rt: .85 });
      await until(() => window.__powderhounds.state.snowmobile.motion.speed > 5);
      await set();
    } else throw new Error(`Unknown recovery case: ${mode}`);
    const after = await state();
    assert.equal(after.player.mode, 'snowmobile');
    assert.equal(after.camera.mode, initial.camera.mode, 'recovery does not change the selected camera');
    assert.ok(after.haptics > bog.haptics, 'vehicle feedback reaches the controller output');
    assert.deepEqual(errors, [], 'no browser errors');
    console.log(`${mode}: recovery verified, controller and camera retained`);
    await writeFile(join(out, `${mode}-drive.json`), JSON.stringify({ initial, bog, after, timings }, null, 2));
  }
  await context.close();
} finally {
  await browser.close();
}
