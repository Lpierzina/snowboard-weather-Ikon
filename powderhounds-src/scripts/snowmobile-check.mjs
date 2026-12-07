// Real browser patrol through the in-game controls; the standard Xbox Gamepad API is emulated.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { beginCapture } from './gameplay-capture.mjs';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
const detail = process.argv.includes('--low') ? 'low' : 'high';
const url = new URL(arg('url', 'http://127.0.0.1:5173/powderhounds/'));
url.searchParams.set('seed', arg('seed', 'STORMLINE-0412'));
url.searchParams.set('map-start', 'classic');
url.searchParams.set('perf', '1');
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
  page.setDefaultTimeout(40_000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => { if (/GL_INVALID|shader.*(fail|invalid)/i.test(m.text())) errors.push(m.text()); });
  await page.routeWebSocket('**', () => {});
  await page.addInitScript(({ detail }) => {
    localStorage.setItem('powderhounds.settings.v1', JSON.stringify({ terrain: detail, sound: false, hintSeen: true, leadView: 'follow' }));
    const pad = window.testPad = { axes: [0, 0, 0, 0], buttons: Array(17).fill(0), reads: 0, rumbles: [] };
    const vibrationActuator = { effects: ['dual-rumble'],
      playEffect: (_kind, options) => { pad.rumbles.push(options); return Promise.resolve('complete'); },
      reset: () => Promise.resolve('complete') };
    Object.defineProperty(navigator, 'getGamepads', { value: () => {
      pad.reads++;
      return [{ id: 'Xbox simulated', index: 0, mapping: 'standard', connected: true, axes: pad.axes,
        buttons: pad.buttons.map((value) => ({ value, pressed: value >= .5, touched: value > 0 })), vibrationActuator, timestamp: performance.now() }];
    } });
  }, { detail });
  await page.goto(url.href);
  if (captures) await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  const until = (fn, value = null) => page.waitForFunction(fn, value);
  const act = (key) => page.locator(`[data-act="${key}"]`).click();
  const input = async ({ axes, button, value }, frames = 2) => {
    const target = await page.evaluate(({ axes, button, value, frames }) => {
      const p = window.testPad;
      if (axes) p.axes = axes;
      if (button !== undefined) p.buttons[button] = value;
      return p.reads + frames;
    }, { axes, button, value, frames });
    await until((n) => window.testPad.reads >= n, target);
  };
  const press = async (button) => { await input({ button, value: 1 }); await input({ button, value: 0 }); };
  const shot = async (name) => {
    if (!captures) return;
    await mkdir(captures, { recursive: true });
    await page.screenshot({ path: join(captures, `${name}.png`) });
  };
  const current = () => page.evaluate(() => {
    const p = window.__powderhounds;
    return { at: p.state.player.pos, sled: p.state.snowmobile.motion, dog: p.state.moxie.cue,
      chase: p.fieldPerformance.chase, gear: p.state.player.mode };
  });
  const benchmark = (count = 20) => page.evaluate(async (n) => {
    const data = { frame: [], scene: [], simulation: [], camera: [], submit: [], gpu: [] };
    for (let i = 0; i < n; i++) {
      await new Promise(requestAnimationFrame);
      const { frameMs, updateMs, simulationMs, chase } = window.__powderhounds.fieldPerformance;
      for (const [k, v] of Object.entries({ frame: frameMs, scene: updateMs, simulation: simulationMs,
        camera: chase?.rigMs, submit: chase?.drawMs, gpu: chase?.gpuMs })) if (Number.isFinite(v)) data[k].push(v);
    }
    return Object.fromEntries(Object.entries(data).map(([k, values]) => {
      values.sort((a, b) => a - b);
      return [k, values.length ? { median: values[Math.floor(values.length * .5)], p95: values[Math.floor(values.length * .95)] } : null];
    }));
  }, count);
  await page.locator('#start-patrol').click();
  await page.locator('.overlay--board [data-act="close-overlay"]').click();
  await until(() => window.__powderhounds.view === 'ops' && window.__powderhounds.camera.blend > .97);
  const zone = await page.evaluate(() => window.__powderhounds.project({ x: 1180, y: 1080 }));
  await page.mouse.click(zone.x, zone.y);
  await page.locator('[data-act="zone"][data-action="mark"]').click();
  await page.locator('[data-act="zone"][data-action="waypoint"]').click();
  await act('deselect');
  await page.locator('[data-act="stage"][data-staged="0"]').click();
  await act('head-out');
  await page.mouse.move(600, 400);
  await until(() => window.__powderhounds?.fieldPerformance.chase?.swoop >= .98);
  const foot = await benchmark();
  await page.evaluate(() => document.activeElement?.blur());
  const start = captures && await beginCapture(page, join(captures, 'stormline_snowmobile'));
  await press(0);
  await until(() => window.__powderhounds.state.player.mode === 'snowmobile' &&
    window.__powderhounds.state.moxie.aboard);
  const mounted = await current();
  await shot('snowmobile_rear_pad');
  await input({ button: 7, value: .42 });
  await until(() => window.__powderhounds.state.snowmobile.motion?.speed > 15);
  const rolling = await current();
  await input({ button: 7, value: .95, axes: [.21, 0, 0, 0] });
  await until((start) => {
    const s = window.__powderhounds.state;
    return s.snowmobile.motion?.speed > 46 && Math.hypot(s.player.pos.x - start.x, s.player.pos.y - start.y) > 10;
  }, mounted.at);
  await input({ axes: [0, 0, 0, 0] });
  const fast = await current();
  assert.ok(fast.sled.speed > rolling.sled.speed);
  assert.ok(Math.hypot(fast.at.x - mounted.at.x, fast.at.y - mounted.at.y) > 10);
  assert.equal(fast.chase?.subject, 'lead');
  assert.equal(fast.chase?.sled?.vehicles, 1, 'mounted sled is drawn by the dimensional renderer');
  assert.ok(fast.chase.sled.triangles > 0);
  await shot('snowmobile_in_motion');
  const moving = await benchmark(12);
  await input({ button: 7, value: 0 });
  await input({ button: 6, value: .75 });
  await until(() => window.__powderhounds.state.snowmobile.motion?.speed < 10);
  await input({ button: 6, value: 0 });
  await press(0);
  await until(() => window.__powderhounds.state.player.mode === 'foot');
  assert.equal((await current()).gear, 'foot');
  await shot('snowmobile_dismounted');
  const rumbles = await page.evaluate(() => window.testPad.rumbles.length);
  assert.ok(rumbles > 0, 'a vehicle cue reached the simulated vibration API');
  assert.deepEqual(errors, [], 'no browser runtime errors');
  if (start) await start();
  console.log(JSON.stringify({ detail, seed: url.searchParams.get('seed'), rollingSpeed: rolling.sled.speed,
    fastSpeed: fast.sled.speed, chase: fast.chase, rumbles, foot, moving }, null, 2));
} finally {
  await browser.close();
}
