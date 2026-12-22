// Browser check for Titan Mountain's scenes, on the live game through the dev fixture: the boarding at the resort pad
// (the gear into the basket on the left skid, everyone in at the door, buckled up on the bench inside), the headset
// talk and the day's missions over the flight, the reveal on a top pad (the camera out over the fall line and back
// up the face), and lunch on the Après patio at the lodge (staged there through the fixture). Each is filmed by the
// 3-D camera as a scene of its own. `--captures DIR` saves a screenshot of each.
//   node scripts/titan-scenes-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
const devUrl = arg('url', null);
assert.ok(devUrl, 'Pass --url for the local Vite server (the scenes are staged through the dev fixture)');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? (CHROME.startsWith('/usr/local') ? '/opt/pw-browsers/chromium' : CHROME),
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
page.setDefaultTimeout(300_000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.routeWebSocket('**', () => {});
const url = new URL(devUrl);
url.searchParams.set('fixture', 'moxie');
await page.goto(url.href);
if (captures) await mkdir(captures, { recursive: true });

const until = (fn, timeout = 300_000) => page.waitForFunction(fn, null, { timeout, polling: 100 });
const fixture = (fn, a) => page.evaluate(fn, a);
const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? '', sel);
const shot = async (name) => {
  if (!captures) return;
  await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  await page.screenshot({ path: join(captures, `${name}.jpg`), type: 'jpeg', quality: 82 });
};
/** Held at a moment of a scene for its picture: the sim stops stepping while `window.__held` is set. */
const hold = async (name) => {
  await fixture(() => { window.__held = true; });
  await page.waitForTimeout(1800);
  const info = await fixture(() => ({ scene: window.__powderhoundsFixture.hd.titan?.scene?.id ?? null, t: window.__powderhoundsFixture.hd.titan?.scene?.t ?? null, subject: window.__powderhounds.fieldPerformance?.chase?.subject ?? null, active: !!window.__powderhounds.fieldPerformance?.chase?.active }));
  await shot(name);
  await fixture(() => { window.__held = false; });
  return info;
};
const sceneAt = (id, t) => until(`(() => { const s = window.__powderhoundsFixture?.hd.titan?.scene; return s && s.id === '${id}' && s.t >= ${t}; })()`);

await page.locator('#start-patrol').click();
await page.locator('.seed[data-seed="HELI-DROP-TITAN"]').click();
await until(() => window.__powderhounds.view === 'field' && !!document.querySelector('.heli'));
await fixture(() => {
  const sim = window.__powderhoundsFixture;
  const step = sim.step.bind(sim);
  window.__held = false;
  sim.step = (dt) => { if (!window.__held) step(dt); };
});
const opening = await fixture(() => ({ scene: window.__powderhoundsFixture.hd.titan?.scene?.id ?? null, stage: window.__powderhoundsFixture.hd.stage }));
assert.deepEqual(opening, { scene: 'board', stage: 'flight-out' });

// The boarding: three shots, by the basket, at the door, and inside.
await sceneAt('board', 2.2);
const gear = await hold('ts01-board-gear');
assert.equal(gear.subject, 'titan', `the boarding is filmed by its own camera: ${JSON.stringify(gear)}`);
await sceneAt('board', 8.6);
const door = await hold('ts02-board-door');
await sceneAt('board', 12.6);
const cabin = await hold('ts03-board-cabin');
const belted = await fixture(() => ({ ...window.__powderhoundsFixture.hd.heli.belted, basket: window.__powderhoundsFixture.hd.heli.basket, lead: window.__powderhoundsFixture.hd.leadAboard, moxie: window.__powderhoundsFixture.hd.moxieAboard }));
assert.ok(belted.lead && belted.moxie && belted.basket === 2, `all aboard, the gear in the basket: ${JSON.stringify(belted)}`);

// Over the headsets on the way: Tomas's challenge, the squirrels, and the day's two missions as a card.
await sceneAt('dawn', 9.5);
const panel = await text('section.tracker.heli');
assert.match(panel, /Try to keep up with me today, Old (Man|Timer)!!/, 'Tomas over the headset');
assert.match(panel, /SQUIRRELS/);
assert.ok(await page.locator('section.tracker.heli [data-titan-comms]').count() > 0, 'headset lines marked as comms');
await shot('ts04-comms');
await sceneAt('dawn', 16.5);
assert.ok(await page.locator('section.tracker.heli [data-titan-brief]').count() === 1, 'the day’s missions as a card');
await shot('ts05-brief');

// The reveal on the top pad, out and round and back in behind the Lead.
await page.locator('section.tracker.heli [data-cmd="titan-skip-scene"]').click();
await until(() => !!window.__powderhoundsFixture.hd.titan?.board && window.__powderhoundsFixture.hd.heli.region === 'titan');
await page.locator('section.tracker.heli [data-cmd="titan-pad"][data-a="glacier-col-lz"]').click();
await sceneAt('reveal', 1.2);
const r1 = await hold('ts06-reveal-start');
assert.equal(r1.subject, 'titan');
await sceneAt('reveal', 3.4);
await hold('ts07-reveal-side');
await sceneAt('reveal', 5.4);
await hold('ts08-reveal-below');
await until(() => !window.__powderhoundsFixture.hd.titan?.scene && window.__powderhoundsFixture.hd.stage === 'descent');
await page.waitForTimeout(1500);
await shot('ts09-into-follow');

// Lunch at the Après, staged at the lodge through the fixture.
await fixture(() => {
  const sim = window.__powderhoundsFixture;
  const hd = sim.hd;
  hd.stage = 'lodge';
  hd.titan.lodge = true;
  hd.titan.scene = null;
  hd.tomas = null;
  if (hd.hunt) hd.hunt.over = true;
  const r = sim.lunchAtApres();
  if (!r.ok) throw new Error(r.reason);
});
await sceneAt('lunch', 4);
const lunch = await hold('ts10-lunch');
assert.equal(lunch.subject, 'titan');
await sceneAt('lunch', 10);
await hold('ts11-lunch-late');

assert.deepEqual(errors, []);
console.log(JSON.stringify({ gear, door, cabin, belted, r1, lunch }, null, 1));
await browser.close();
