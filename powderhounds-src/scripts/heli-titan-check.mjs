// Browser check for TITAN MOUNTAIN, on the live game through the dev fixture. The scenario card, the boarding and
// its Skip, the pad board and a pad picked with its button, the Lead after Tomas down the Keyhole with the stick, the
// brake and A (off the toes of the spines up top, then the cat road's berm), the 2-D map and the Follow camera on the
// mountain, the hand
// over to Moxie at the snowcat, her count made, the snowcat up the road and the lodge's choice. `--captures DIR` saves
// a screenshot of each step.
//   node scripts/heli-titan-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
const devUrl = arg('url', null);
assert.ok(devUrl, 'Pass --url for the local Vite server (the descent is driven through the dev fixture)');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? (CHROME.startsWith('/usr/local') ? '/opt/pw-browsers/chromium' : CHROME),
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
page.setDefaultTimeout(400_000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.routeWebSocket('**', () => {});
const url = new URL(devUrl);
url.searchParams.set('fixture', 'moxie');
url.searchParams.set('speed', '2');
await page.goto(url.href);
if (captures) await mkdir(captures, { recursive: true });

const until = (fn, timeout = 400_000) => page.waitForFunction(fn, null, { timeout, polling: 200 });
const fixture = (fn, a) => page.evaluate(fn, a);
const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? '', sel);
const shot = async (name) => {
  if (!captures) return;
  await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  await page.screenshot({ path: join(captures, `${name}.jpg`), type: 'jpeg', quality: 80 });
};
const timings = {};

// The board: Titan Mountain is one of its scenarios, one click straight in.
await page.locator('#start-patrol').click();
const t0 = Date.now();
await page.locator('.seed[data-seed="HELI-DROP-TITAN"]').click();
await until(() => window.__powderhounds.view === 'field' && !!document.querySelector('.heli'));
timings.open = Date.now() - t0;
await page.waitForTimeout(1500);
const opening = await fixture(() => { const hd = window.__powderhoundsFixture.hd; return { scene: hd.titan?.scene?.id ?? null, guests: hd.guests.map((g) => g.name), stage: hd.stage }; });
assert.deepEqual(opening, { scene: 'board', guests: ['Tomas'], stage: 'flight-out' });
assert.ok(await page.locator('section.tracker.heli [data-cmd="titan-skip-scene"]').isVisible(), 'the boarding has its Skip');
await shot('ti01-boarding');

// Skip: the loading-up and the flight are skipped, everyone belted in, to the pad board over Titan Mountain (the
// scenes check plays them through).
const t1 = Date.now();
await page.locator('section.tracker.heli [data-cmd="titan-skip-scene"]').click();
await until(() => !!window.__powderhoundsFixture.hd.titan?.board && window.__powderhoundsFixture.hd.heli.region === 'titan');
timings.toBoard = Date.now() - t1;
await page.waitForTimeout(1500);
assert.equal(await page.locator('section.tracker.heli [data-titan-pad]').count(), 5, 'the four top pads and the lodge’s');
// Under each pad, Tomas's two lines down from it, either one to land for.
assert.equal(await page.locator('section.tracker.heli [data-titan-pad] [data-cmd="titan-pad"]').count(), 10, 'two lines under every pad');
for (const pad of ['titan-summit-lz', 'west-shoulder-lz', 'glacier-col-lz', 'hanging-shelf-lz', 'lodge-lz']) {
  assert.equal(await page.locator(`section.tracker.heli [data-cmd="titan-pad"][data-a="${pad}"]`).count(), 2, `two lines from ${pad}`);
}
const shut = await page.locator('section.tracker.heli [data-titan-pad][data-available="false"]').count();
assert.ok(shut < 5, 'some pad is open');
const ground = await fixture(() => ({ built: !!window.__powderhounds.wildGround, region: window.__powderhoundsFixture.hd.heli.region }));
assert.equal(ground.region, 'titan');
await shot('ti02-pad-board');

// Glacier Col's pad, by its button: the Keyhole, down through the spines and off the cat road's berm.
await page.locator('section.tracker.heli [data-cmd="titan-pad"][data-a="glacier-col-lz"][data-b="col-keyhole"]').click();
await until(() => window.__powderhoundsFixture.hd.stage === 'descent');
// The look round at the face from the pad, skipped here (the scenes check plays it through).
await until(() => window.__powderhoundsFixture.hd.titan?.scene?.id === 'reveal');
await page.locator('section.tracker.heli [data-cmd="titan-skip-scene"]').click();
await until(() => !window.__powderhoundsFixture.hd.titan?.scene);
const line = await fixture(() => window.__powderhoundsFixture.hd.titan.line);
assert.equal(line, 'col-keyhole');
await page.waitForTimeout(1500);
assert.match(await text('section.tracker.heli'), /of 30/);
await shot('ti03-drop-in');

// The Lead after him: a driver that sets the stick and the tuck before each step, as the sim tests do, A at each jump, and held
// still in the air off a toe of the spines, and then off the berm, for their pictures.
await fixture(() => {
  const sim = window.__powderhoundsFixture;
  const step = sim.step.bind(sim);
  const along = (l, p) => { let best = { d: Infinity, a: 0 }; let acc = 0; for (let i = 0; i < l.length - 1; i++) { const a = l[i], b = l[i + 1]; const dx = b.x - a.x, dy = b.y - a.y; const L = Math.hypot(dx, dy); const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (L * L))); const d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y); if (d < best.d) best = { d, a: acc + L * t }; acc += L; } return best.a; };
  const at = (l, s) => { let acc = 0; for (let i = 0; i < l.length - 1; i++) { const a = l[i], b = l[i + 1]; const L = Math.hypot(b.x - a.x, b.y - a.y); if (acc + L >= s) { const t = (s - acc) / L; return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; } acc += L; } return l[l.length - 1]; };
  const length = (l) => { let acc = 0; for (let i = 0; i < l.length - 1; i++) acc += Math.hypot(l[i + 1].x - l[i].x, l[i + 1].y - l[i].y); return acc; };
  window.__bermHeld = null;
  window.__spineHeld = null;
  sim.step = (dt) => {
    if (window.__bermHeld === 'hold' || window.__spineHeld === 'hold') return;
    const hd = sim.hd; const s = sim.state;
    if (hd.stage === 'descent' && s.control.owner === 'lead') {
      const l = sim.tomasLine.line;
      const me = along(l, s.player.pos);
      const end = me > length(l) - 160 ? l[l.length - 1] : at(l, me + 200);
      const dx = end.x - s.player.pos.x, dy = end.y - s.player.pos.y; const L = Math.hypot(dx, dy) || 1;
      // Tucked, as the sim tests ride, and on his tail at his pace once there.
      const tail = hd.tomas?.tomasAt === null && me > along(l, hd.guests[0].pos) - 40;
      const brake = (s.player.ride?.speed ?? 0) > (tail ? Math.max(20, hd.guests[0].speed - 5) : 200) || L < 60;
      sim.setMoveInput({ x: dx / L, y: dy / L }, { carve: null, tuck: brake ? 0 : 1 });
      sim.setBrake(brake);
      if (/^Jump \+ trick/.test(sim.rideAHint() ?? '') && (s.player.ride?.speed ?? 0) > 25) sim.requestRideA();
    }
    // Moxie played, after the nearest squirrel she has still to tree.
    if (s.control.owner === 'moxie' && hd.hunt) {
      const m = s.moxie;
      const q = hd.hunt.squirrels.filter((x) => x.mode !== 'treed').sort((a, b) => Math.hypot(a.pos.x - m.pos.x, a.pos.y - m.pos.y) - Math.hypot(b.pos.x - m.pos.x, b.pos.y - m.pos.y))[0];
      if (q && !hd.hunt.over && hd.hunt.treed < (hd.hunt.goal ?? 0)) { const dx = q.pos.x - m.pos.x, dy = q.pos.y - m.pos.y; const L = Math.hypot(dx, dy) || 1; sim.setDogInput({ x: dx / L, y: dy / L, sprint: true }); }
      else sim.setDogInput({ x: 0, y: 0 });
    }
    const n = Math.max(1, Math.ceil(dt / (1 / 60)));
    for (let i = 0; i < n; i++) step(dt / n);
    const r = s.player.ride;
    if (window.__spineHeld === null && r?.air?.feature?.startsWith('titan-spine-') && r.trick && r.air.duration > 0.2) window.__spineHeld = 'hold';
    if (window.__bermHeld === null && r?.air?.feature?.startsWith('titan-road-berm') && r.trick && r.air.duration > 0.25) window.__bermHeld = 'hold';
  };
});
await until(() => window.__spineHeld === 'hold', 120_000);
await page.waitForTimeout(1200);
const offToe = await fixture(() => { const r = window.__powderhoundsFixture.state.player.ride; return { air: !!r?.air, feature: r?.air?.feature ?? null, trick: r?.trick?.id ?? null }; });
assert.ok(offToe.air && offToe.trick && /^titan-spine-col-keyhole-/.test(offToe.feature), `in the air off a toe of the spines with a trick: ${JSON.stringify(offToe)}`);
await shot('ti04a-off-the-spines');
await fixture(() => { window.__spineHeld = 'done'; });
await until(() => window.__powderhoundsFixture.hd.freeride.leadership.tricks.some((k) => k.feature === 'the spines'), 60_000);
const toe = await fixture(() => window.__powderhoundsFixture.hd.freeride.leadership.tricks.find((k) => k.feature === 'the spines'));
assert.notEqual(toe.landing, 'fall', JSON.stringify(toe));
await until(() => window.__bermHeld === 'hold', 120_000);
await page.waitForTimeout(1200);
const off = await fixture(() => { const r = window.__powderhoundsFixture.state.player.ride; return { air: !!r?.air, trick: r?.trick?.id ?? null, view: window.__powderhounds.view, chase: !!window.__powderhounds.fieldPerformance?.chase }; });
assert.ok(off.air && off.trick, `in the air off the berm with a trick: ${JSON.stringify(off)}`);
await shot('ti04-off-the-berm');
await fixture(() => { window.__bermHeld = 'done'; });
await until(() => window.__powderhoundsFixture.hd.freeride.leadership.tricks.some((k) => k.feature === 'Cat Road Berm'), 60_000);
const landed = await fixture(() => window.__powderhoundsFixture.hd.freeride.leadership.tricks.find((k) => k.feature === 'Cat Road Berm'));
assert.notEqual(landed.landing, 'fall', JSON.stringify(landed));
await page.waitForTimeout(2500);
const minimap = await page.evaluate(() => document.querySelector('.minimap--wild')?.textContent?.replace(/\s+/g, ' ') ?? '');
assert.match(minimap, /Tomas/);
const perf = await page.evaluate(() => window.__powderhounds.fieldPerformance ?? null);
await shot('ti05-in-the-glades');

// Down to the snowcat: the player is handed Moxie with her count still to make, and she makes it.
await until(() => window.__powderhoundsFixture.state.control.owner === 'moxie' || window.__powderhoundsFixture.hd.stage === 'complete', 400_000);
const handed = await fixture(() => ({ owner: window.__powderhoundsFixture.state.control.owner, handed: window.__powderhoundsFixture.hd.titan.handed, cat: window.__powderhoundsFixture.state.cat.status }));
await shot('ti06-moxie-at-the-foot');
await until(() => window.__powderhoundsFixture.hd.stage === 'complete', 600_000);
await page.waitForTimeout(1500);
const done = await fixture(() => window.__powderhoundsFixture.hd.titan.last);
assert.equal(done.done, true, JSON.stringify(done));
await shot('ti07-both-missions');
// Moxie runs back to the Lead; then the snowcat to the lodge, rather than the copter to the top.
await until(() => window.__powderhoundsFixture.checkContinue() === null, 120_000);
// A player takes a moment over the choice: the copter is on the pad beside them, and nobody climbs into it.
await page.waitForTimeout(10_000);
const waiting = await fixture(() => { const hd = window.__powderhoundsFixture.hd; return { stage: hd.stage, lead: hd.leadAboard, moxie: hd.moxieAboard, tomas: hd.guests[0].mode }; });
assert.deepEqual(waiting, { stage: 'complete', lead: false, moxie: false, tomas: waiting.tomas }, `waiting at the foot: ${JSON.stringify(waiting)}`);
assert.ok(waiting.tomas !== 'seated' && waiting.tomas !== 'boarding', `Tomas waits with them: ${JSON.stringify(waiting)}`);
assert.ok(await page.locator('section.tracker.heli [data-cmd="titan-onward"][data-a="fly"]').isVisible(), 'the copter to the top');
await page.locator('section.tracker.heli [data-cmd="titan-onward"][data-a="cat"]').click();
await until(() => window.__powderhoundsFixture.hd.stage === 'cat-up');
await page.waitForTimeout(2500);
assert.ok(await page.locator('section.tracker.heli [data-cmd="cat-blade"]').isVisible(), 'the blade button');
await shot('ti08-snowcat');
// The Lead drives it: the stick moves the snowcat, with the Lead, Tomas and Moxie in it, and Kai flies up alone.
const parkedAt = await fixture(() => ({ ...window.__powderhoundsFixture.state.cat.pos }));
await page.keyboard.down('w');
await page.waitForTimeout(4000);
await page.keyboard.up('w');
const drive = await fixture((from) => {
  const sim = window.__powderhoundsFixture; const s = sim.state; const hd = sim.hd;
  const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  return { moved: d(s.cat.pos, from), mode: s.player.mode, lead: hd.leadAboard, moxie: hd.moxieAboard, leadToCat: d(s.player.pos, s.cat.pos), tomasToCat: d(hd.guests[0].pos, s.cat.pos), moxieToCat: d(s.moxie.pos, s.cat.pos), dest: hd.heli.dest };
}, parkedAt);
assert.ok(drive.moved > 20 && drive.mode === 'snowcat' && !drive.lead && !drive.moxie, `the Lead drives the snowcat: ${JSON.stringify(drive)}`);
assert.ok(drive.leadToCat < 1 && drive.tomasToCat < 1 && drive.moxieToCat < 1, `all three in the snowcat: ${JSON.stringify(drive)}`);
assert.match(await text('section.tracker.heli'), /snowcat/i);
await shot('ti08b-driving');
await page.locator('section.tracker.heli [data-cmd="titan-skip-drive"]').click();
await until(() => window.__powderhoundsFixture.hd.stage === 'lodge');
await page.waitForTimeout(2500);
assert.ok(await page.locator('section.tracker.heli [data-cmd="titan-ski"]').isVisible(), 'ski off the lodge');
assert.ok(await page.locator('section.tracker.heli [data-cmd="titan-fly"]').isVisible(), 'fly to the top');
await shot('ti09-lodge');

console.log(JSON.stringify({ timings, line, shut, handed, waiting, drive, spines: toe, berm: landed, perf: perf && { chase: perf.chase && { figures: perf.chase.figures, build: perf.chase.build ?? null } }, minimap: minimap.slice(0, 160) }, null, 1));
assert.deepEqual(errors, [], `page errors: ${errors.join(' | ')}`);
await browser.close();
console.log('titan check: ok');
