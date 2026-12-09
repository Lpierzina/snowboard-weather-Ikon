// Vite-only browser smoke. Scenario entry, Xbox boarding, route selection and
// Moxie use the live UI. The dev fixture feeds targets to the real rider for a
// reproducible Homeward lap without teleporting actors or editing results.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const seed = 'FIRST-TRACKS-1001';
const url = new URL(process.env.DAY_OFF_URL ?? 'http://127.0.0.1:5173/powderhounds/');
const artifacts = process.env.DAY_OFF_ARTIFACTS;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/local/bin/google-chrome',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const pad = window.dayOffPad = { buttons: Array(17).fill(0), reads: 0 };
    Object.defineProperty(navigator, 'getGamepads', { value: () => {
      pad.reads++;
      return [{ index: 0, id: 'Xbox simulated', connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: pad.buttons.map((value) => ({ value, pressed: value > 0.5, touched: false })) }];
    } });
  });
  const wait = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 45_000 });
  const state = () => page.evaluate(() => window.__powderhounds.state);
  const shot = (name) => artifacts && page.screenshot({ path: join(artifacts, `${name}.png`) });
  const updatePad = async (id, value) => {
    const reads = await page.evaluate(([n, v]) => {
      window.dayOffPad.buttons[n] = v;
      return window.dayOffPad.reads;
    }, [id, value]);
    await wait((n) => window.dayOffPad.reads > n + 4, reads);
  };
  const pressPad = async (id) => {
    await updatePad(id, 1);
    await updatePad(id, 0);
  };

  await page.goto(url.href);
  await page.locator('#start-patrol').click();
  await page.locator(`.seed[data-seed="${seed}"]`).click();
  await wait(() => !!document.querySelector('.hud--day-off') && window.__powderhounds.view === 'field'
    && !document.querySelector('.overlay--board'));
  assert.equal((await state()).guests.length, 0);
  assert.equal(await page.locator('.abilitybar, .party').count(), 0);

  // Reload the same direct link with the existing isolated dev fixture and
  // clock scaling. The first Xbox A is a context interaction, not a DOM click.
  url.search = new URLSearchParams({ seed, fixture: 'moxie', speed: '3', perf: '1' });
  await page.goto(url.href);
  await wait(() => !!window.__powderhoundsFixture && !!document.querySelector('[data-act="interact"]'));
  await pressPad(0);
  await wait(() => window.__powderhounds.state.lifts['summit-express'].passengers.some((p) => p.rider === 'lead'));
  assert.equal((await state()).moxie.shuttle, true);
  await wait(() => {
    const ride = window.__powderhounds.state.lifts['summit-express'].passengers.find((p) => p.rider === 'lead');
    return ride?.elapsed >= 7;
  });
  assert.equal((await state()).guests.length, 0);
  await shot('first_tracks_first_chair');
  await wait(() => window.__powderhounds.state.dayOff.stage === 'choose-line');
  assert.equal((await state()).moxie.aboard, false);
  await pressPad(12);
  await wait(() => window.__powderhounds.controller.hud);
  // Use the physical-style DOM controls also available on mouse/touch to pick a line.
  await page.locator('[data-act="day-line"][data-id="homeward"]').click();
  await wait(() => window.__powderhounds.state.dayOff.line === 'homeward');

  await page.getByRole('button', { name: 'Play as Moxie' }).click();
  await wait(() => window.__powderhounds.state.control.owner === 'moxie');
  await page.keyboard.down('KeyX');
  await wait(() => window.__powderhounds.state.control.moxie.jumpHeight > 0);
  await page.keyboard.up('KeyX');
  await page.getByRole('button', { name: 'Switch to the Lead' }).first().click();
  await wait(() => window.__powderhounds.state.control.owner === 'lead');

  await page.keyboard.press('KeyM');
  await wait(() => window.__powderhounds.view === 'ops');
  await page.keyboard.press('KeyM');
  await wait(() => window.__powderhounds.view === 'field');
  await wait(() => window.__powderhounds.state.guests.length > 0);

  await page.evaluate(async () => {
    const { ITINERARIES } = await import(new URL('src/sim/resort.ts', location.href).href);
    const sim = window.__powderhoundsFixture;
    const targets = ITINERARIES[0].approach.slice(1);
    const gap = (p) => Math.hypot(p.x - sim.state.player.pos.x, p.y - sim.state.player.pos.y);
    let active = null;
    function ride() {
      if (sim.day.results.length) return;
      if (!active || gap(active) < 30) {
        active = targets.shift();
        if (!active) return;
        sim.setMoveTarget(active);
      }
      sim.strideToward(active);
      requestAnimationFrame(ride);
    }
    requestAnimationFrame(ride);
  });
  await wait(() => (window.__powderhounds.state.dayOff.current?.distance ?? 0) > 400);
  const perf = await page.evaluate(() => ({
    field: window.__powderhounds.fieldPerformance,
    map: window.__powderhounds.map.gpu,
  }));
  console.log(JSON.stringify({ frameMs: perf.field.frameMs, sceneMs: perf.field.updateMs,
    simulationMs: perf.field.simulationMs, follow: perf.field.chase?.active, gpu: perf.map }));
  await wait(() => window.__powderhounds.state.dayOff.results.length === 1);
  const result = (await state()).dayOff.results[0];
  assert.ok(result.distance > 900 && result.topSpeed > 0);
  await shot('first_tracks_run_results');
  await page.locator('[data-act="day-finish"]').click();
  await wait(() => window.__powderhounds.state.phase === 'debrief');
  assert.match(await page.locator('.debrief').innerText(), /1\/10/);
  assert.deepEqual(errors, []);
  console.log('Passed: scenario selection, Xbox first chair, shuttle reunion, line picker, playable Moxie jump, map round trip, public traffic, a measured descent and debrief.');
} finally {
  await browser.close();
}
