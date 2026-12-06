// Browser smoke check for real lift rides, using only the player's controls.
// npm run dev -- --host 127.0.0.1 --port 5199
// node scripts/lift-check.mjs --url http://127.0.0.1:5199/powderhounds/ --shots /opt/cursor/artifacts
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME, Check, dist, Player, serveRepo } from './tour-check.mjs';

const served = arg('url', '') ? null : await serveRepo();
const url = new URL(arg('url', served ? `${served.origin}/powderhounds/` : ''));
url.searchParams.set('seed', 'CLEARING-0907');
url.searchParams.set('speed', '2');
url.searchParams.set('map-start', 'dimensional');
const shots = arg('shots', '');
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 800 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const p = new Player(page, await context.newCDPSession(page), new Check('lift network'), 'patrol', false, 'lift');
  await page.goto(url.href);
  await page.locator('#start-patrol').click();
  await page.waitForSelector('.overlay--board [data-act="close-overlay"]', { timeout: 30000 });
  await p.press('.overlay--board [data-act="close-overlay"]');
  await page.waitForSelector('.panel--briefing', { timeout: 20000 });
  await p.openSheet();
  await p.press('[data-act="stage"][data-staged="0"]');
  await page.evaluate(() => {
    window.patrolLiftsSeen = new Set();
    const watch = () => {
      for (const [id, lift] of Object.entries(window.__powderhounds.state.lifts)) {
        if (lift.passengers.some(({ rider }) => rider.startsWith('patrol:'))) window.patrolLiftsSeen.add(id);
      }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
  await p.press('[data-act="head-out"]');
  await p.setView('field');
  await p.dismissHint();

  const waitLead = (id) => p.until((s) => s.lifts[id].passengers.some((rider) => rider.rider === 'lead'), { timeout: 12, label: `${id} boarding` });
  const waitOff = (id) => p.until((s) => !s.lifts[id].passengers.some((rider) => rider.rider === 'lead'), { timeout: 30, label: `${id} unloading` });
  const board = async (id, name) => {
    await p.until(async () => (await p.text('.prompt[data-act="interact"]'))?.includes(name), { timeout: 10, label: `${name} interaction` });
    await p.interact();
    return waitLead(id);
  };
  for (const point of [{ x: 1130, y: 4300 }, { x: 1450, y: 4245 }, { x: 1640, y: 4182 }]) {
    assert.ok(await p.moveTo(point, 30, 20), `could not walk to ${JSON.stringify(point)} from ${JSON.stringify((await p.state()).player.pos)}`);
  }
  await p.until((s) => !s.player.moving);
  await board('summit-express', 'Summit Express');
  const seat = await p.until((s) => s.lifts['summit-express'].passengers.some((rider) => rider.rider === 'lead' && rider.elapsed > 6));
  assert.ok(seat.player.pos.y < 3100, 'Lead moves with the chair');
  if (shots) await page.screenshot({ path: join(shots, 'summit_express_gameplay.png') });
  await page.keyboard.press('Space');
  const paused = await p.until((s) => s.paused);
  await page.waitForTimeout(250);
  assert.deepEqual((await p.state()).player.pos, paused.player.pos, 'the chair stops on pause');
  await page.keyboard.press('Space');
  const summit = await waitOff('summit-express');
  assert.ok(dist(summit.player.pos, { x: 1780, y: 820 }) < 60);
  console.log('PASS Summit Express: boarding, uphill travel, pause, unload');

  await p.setView('ops');
  await page.waitForFunction(() => window.__powderhounds.map.mode === 'dimensional');
  assert.match(await p.text('.legend'), /Kestrel Tow · (ready|running)/);
  assert.match(await p.text('.legend'), /Boulder Tow · (ready|running)/);
  if (shots) await page.screenshot({ path: join(shots, 'operating_lifts_dimensional_map.png') });
  const perf = await page.evaluate(() => ({
    scene: window.__powderhounds.effects(),
    map: window.__powderhounds.map,
    terrainMs: window.__powderhounds.terrainFrame(),
  }));
  console.log('PERF', JSON.stringify({ sceneMs: perf.scene.updateMs, frameMs: perf.scene.frameMs, terrainMs: perf.terrainMs, drawCalls: perf.map.drawCalls, quality: perf.scene.quality }));
  await p.press('[data-act="map-mode"]');
  await page.waitForFunction(() => window.__powderhounds.map.mode === 'classic');
  assert.match(await p.text('.legend'), /Summit Express · (ready|running)/);
  await p.setView('field');

  const tow = arg('tow', 'kestrel');
  const boulder = tow === 'boulder';
  const id = boulder ? 'boulder-tow' : 'kestrel-tow';
  const name = boulder ? 'Boulder Tow' : 'Kestrel Tow';
  assert.ok(await p.moveTo(boulder ? { x: 1700, y: 802 } : { x: 1985, y: 830 }, 25, 20), `could not approach ${name}`);
  await p.until((s) => !s.player.moving);
  await board(id, name);
  if (shots) await page.screenshot({ path: join(shots, `${tow}_tow_gameplay.png`) });
  const top = await waitOff(id);
  assert.ok(dist(top.player.pos, boulder ? { x: 1200, y: 540 } : { x: 2400, y: 470 }) < 30);
  await page.waitForFunction(() => window.patrolLiftsSeen.size === 3, null, { timeout: 30000 });
  assert.deepEqual(errors, []);
  console.log(`PASS ${name}: distinct loading terminal, real uphill transport, unload at the landmark`);
  console.log('PASS autonomous patrol skiers/snowboarders boarded all three operating lifts');
} finally {
  await browser.close();
  served?.server.close();
}
