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
  page.setDefaultTimeout(45_000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|shader.*(fail|invalid)/i.test(m.text())) errors.push(m.text()); });
  await page.routeWebSocket('**', () => {});
  await page.addInitScript(({ detail }) => {
    localStorage.setItem('powderhounds.settings.v1', JSON.stringify({ terrain: detail, sound: false, hintSeen: true }));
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
  const before = await ride();
  assert.equal(before.chase, null, 'Elevated Guided View is the default');
  const elevated = await bench();
  await page.keyboard.press('k');
  await until(() => window.__powderhounds.fieldPerformance.chase?.mix === 1);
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
  const endVideo = captures && await beginCapture(page, join(captures, 'hourglass_lead'));
  await shot('lead_follow_skiing');
  await page.keyboard.press('j');
  await until((yaw) => {
    const v = window.__powderhounds.fieldPerformance.chase?.yaw - yaw;
    return Math.abs(Math.atan2(Math.sin(v), Math.cos(v))) > 2.15;
  }, ski.chase.yaw);
  await shot('lead_rear_glance');
  await until(() => Math.sin(window.__powderhounds.fieldPerformance.chase?.yaw) > .65);
  assert.ok((await ride()).ride.odometer > ski.ride.odometer, 'Rear glance leaves the rider moving down the line');
  if (endVideo) {
    await page.waitForTimeout(600);
    await endVideo();
  }
  await page.keyboard.press('k');
  await until(() => window.__powderhounds.fieldPerformance.chase?.active === false);
  const back = await ride();
  assert.deepEqual(back.route, before.route, 'Changing camera during a descent does not replace the tour route');
  assert.ok(back.ride.odometer > ski.ride.odometer && back.ride.speed > 0, 'Camera changes neither reset the descent nor stop the rider');

  // Hold R3 to enter, use the right stick alone to look, and hold R3 to check the rear.
  await pad({ r3: 1 }, 28);
  await pad({ r3: 0 });
  await until(() => window.__powderhounds.controller.active && window.__powderhounds.fieldPerformance.chase?.mix === 1);
  await pad({ axes: [0, 0, .85, 0] }, 15);
  const peek = await ride();
  await pad({ axes: [0, 0, 0, 0] }, 16);
  const center = await ride();
  assert.ok(Math.abs(Math.atan2(Math.sin(peek.chase.yaw - center.chase.yaw), Math.cos(peek.chase.yaw - center.chase.yaw))) > .12);
  await pad({ r3: 1 }, 22);
  await until(() => Math.sin(window.__powderhounds.fieldPerformance.chase?.yaw) < -.65);
  await pad({ r3: 0 });
  await until(() => Math.sin(window.__powderhounds.fieldPerformance.chase?.yaw) > .65);
  console.log('Hourglass: ski run, group framing, camera continuity, keyboard and Xbox rear look verified');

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
  await page.keyboard.press('c');
  await until(() => window.__powderhounds.state.player.gear === 'board');
  await page.keyboard.press('4');
  await until(() => window.__powderhounds.state.playground.station === 'powder');
  await page.keyboard.press('k');
  await until(() => window.__powderhounds.fieldPerformance.chase?.mix === 1);
  if (captures) await page.waitForTimeout(2100);
  await page.keyboard.down('w');
  await until(() => window.__powderhounds.state.player.ride?.speed > 29 && window.__powderhounds.state.player.ride.odometer > 22);
  await page.keyboard.up('w');
  await shot('lead_follow_snowboard');
  assert.deepEqual(errors, [], 'No browser or shader errors');
  console.log(JSON.stringify({ reduced, detail, renderer: first.renderer, elevated, follow, resolution: [first.chase.width, first.chase.height], firstBuildMs: first.chase.buildMs,
    gpuTimer: first.chase.gpuMs, draws: first.chase.drawCalls, triangles: first.chase.triangles }, null, 2));
} finally {
  await browser.close();
}
