// Browser check for THE NIGHT AVALANCHE, on the live game through the dev fixture. The scenario button on the board,
// the opening scene at dusk, the fast sled on the River Road in the follow camera with its headlight coming up as
// the light goes, the old trestle and the tunnel through the spur (the sled is set down on each, since the road's
// own driver keeps to the road), night at the slide with Moxie out in front and the minimap of the gorge, the
// hazard lights of one car, the Lead digging down to a car and the people in it out, the Classic map in the dark,
// the snowcat at ten minutes, the road home by headlight and the night's results. The sled is driven by the road's
// own pilot and the Lead is walked to each mark, both through the fixture: no hand is on a controller here.
// `--captures DIR` saves a picture of each step.
//   node scripts/night-run-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
const devUrl = arg('url', null);
assert.ok(devUrl, 'Pass --url for the local Vite server (the run is driven through the dev fixture)');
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
url.searchParams.set('speed', '1');
url.searchParams.set('camera', 'follow');
await page.goto(url.href);
if (captures) await mkdir(captures, { recursive: true });

const until = (fn, timeout = 400_000) => page.waitForFunction(fn, null, { timeout, polling: 100 });
const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? '', sel);
const shot = async (name, wait = 2200) => {
  await page.waitForTimeout(wait);
  if (!captures) return;
  await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  await page.screenshot({ path: join(captures, `${name}.jpg`), type: 'jpeg', quality: 80 });
};
const state = () => page.evaluate(() => {
  const sim = window.__powderhoundsFixture; const hd = sim.hd; const r = hd.road; const p = hd.point; const s = sim.state;
  const chase = window.__powderhounds.fieldPerformance.chase;
  return {
    stage: hd.stage, region: hd.region, leg: r.leg, scene: r.scene?.id ?? null, title: r.scene?.title ?? null, s: r.s, of: r.of, resets: r.resets, out: r.out, back: r.back,
    left: p.left, seconds: p.seconds, phase: p.phase, statuses: p.victims.map((v) => v.status), people: p.victims.map((v) => v.car.people.length), owner: s.control.owner, mode: s.player.mode,
    aboard: s.moxie.aboard, squirrels: hd.hunt?.squirrels.length ?? 0, snow: s.weather.snowRate, missionPhase: s.phase, cat: !!r.cat,
    chase: chase && { active: chase.active, subject: chase.subject, night: chase.night, lamp: chase.lamp, trees: chase.trees },
  };
});
/** Drive on the road's own pilot, ahead of the clock on the wall, until the sled is `to` along the road or the stage changes. */
const drive = (way, to) => page.evaluate(async ([way, to]) => {
  const { riverPilot } = await import('/powderhounds/src/sim/river-road.ts');
  const sim = window.__powderhoundsFixture; const s = sim.state; const hd = sim.hd; const stage = hd.stage;
  for (let t = 0; t < 400 * 30 && hd.stage === stage && (way > 0 ? hd.road.s < to : hd.road.s > to); t++) {
    const m = s.snowmobile.motion;
    if (hd.road.scene) break;
    if (m) sim.setSnowmobileControls(riverPilot(s.player.pos, m.heading, m.speed, way, 1));
    sim.step(1 / 30);
    if (t % 600 === 0) await new Promise((r) => setTimeout(r, 0));
  }
}, [way, to]);
const onCut = (index, k) => page.evaluate(async ([index, k]) => {
  const { RIVER_CUTS, riverWayAt } = await import('/powderhounds/src/sim/river-road.ts');
  const c = RIVER_CUTS[index]; const p = c.points[Math.floor(c.points.length * k)];
  const fix = riverWayAt(p.x, p.y);
  window.__powderhoundsFixture.seatRoadSled(fix.s, 1, fix);
  return { on: fix.on, kind: c.kind, name: c.name };
}, [index, k]);

// --- the board, and the opening scene ----------------------------------------------------------------------------
await page.locator('#start-patrol').click();
const button = page.locator('.seed[data-seed="HELI-DROP-NIGHT"]');
assert.match((await button.textContent()) ?? '', /Night Avalanche/i, 'the scenario is on the board');
await button.click();
await until(() => window.__powderhounds.view === 'field' && !!window.__powderhoundsFixture?.hd?.road);
let st = await state();
assert.equal(st.stage, 'road-out');
assert.equal(st.region, 'river');
assert.equal(st.scene, 'depart', 'the night opens on a scene');
assert.ok(st.aboard, 'Moxie is on the back of the sled');
assert.deepEqual(st.statuses, ['buried', 'buried', 'buried']);
assert.ok(st.people.every((n) => n >= 1 && n <= 3), 'one to three people in each car');
await page.waitForSelector('.scene', { state: 'attached' });
assert.match(await text('.scene'), /RIVER ROAD/i);
await shot('n01-depart-scene', 2500);
await page.keyboard.press('Enter');

// --- dusk, and the drive -----------------------------------------------------------------------------------------
await until(() => !window.__powderhoundsFixture.hd.road.scene);
await drive(1, 900);
await shot('n02-dusk-on-the-road');
st = await state();
assert.ok(st.chase?.active && st.chase.subject === 'lead', 'the follow camera is behind the sled');
assert.ok(st.chase.night < 0.3, `it is still dusk (${st.chase.night})`);
assert.ok(st.snow > 0.5, 'it is snowing hard from the start');
assert.match(await text('[data-road-hud]'), /until the snowcat/);
assert.match(await text('.status__phase'), /NIGHT AVALANCHE/);

let cut = await onCut(0, 0.3);
assert.deepEqual([cut.on, cut.kind], ['cut', 'bridge']);
await shot('n03-the-old-trestle');
cut = await onCut(1, 0.42);
assert.deepEqual([cut.on, cut.kind], ['cut', 'tunnel']);
await shot('n04-the-spur-tunnel');

// Back on the road past the tunnel, with the dusk gone.
await page.evaluate(() => { const sim = window.__powderhoundsFixture; sim.seatRoadSled(26000, 1); sim.hd.point.seconds = Math.max(sim.hd.point.seconds, 110); });
await page.waitForFunction(() => window.__powderhounds.fieldPerformance.chase.night > 0.9, null, { timeout: 30_000 }).catch(() => {});
await drive(1, 29500);
await shot('n05-night-headlight', 350);
st = await state();
assert.ok(st.chase.night > 0.9, `night in the follow camera (${st.chase.night})`);
assert.ok(st.chase.lamp > 1, `the headlight is lit (${st.chase.lamp})`);

// --- the slide ---------------------------------------------------------------------------------------------------
await drive(1, Infinity);
st = await state();
assert.equal(st.scene, 'arrive', 'a scene at the slide');
await shot('n06-arrive-scene', 1500);
await page.keyboard.press('Enter');
await until(() => window.__powderhoundsFixture.hd.stage === 'descent' && !window.__powderhoundsFixture.hd.road.scene);
st = await state();
assert.equal(st.region, 'river', 'the rescue is in the gorge, below the road');
assert.equal(st.owner, 'moxie', 'Moxie takes point');
assert.equal(st.phase, 'rescue');
assert.ok(st.squirrels > 3, 'squirrels about the slide');
await shot('n07-moxie-at-the-slide', 5000);
st = await state();
assert.ok(st.chase.lamp > 1, 'a light on foot');
assert.match(await text('.minimap--wild'), /cars found 0\/3/);
assert.match(await text('[data-point-phase]'), /Cars found 0 of 3/);

// The car with its hazard lights going is found by coming within sight of it.
const lit = await page.evaluate(() => {
  const sim = window.__powderhoundsFixture; const p = sim.hd.point; const s = sim.state;
  const v = p.victims.find((q) => q.tell === 'lights');
  // Set down up the grade from the car, towards the parked sled: the other side of it is the river.
  const up = { x: s.snowmobile.pos.x - v.hole.x, y: s.snowmobile.pos.y - v.hole.y }; const far = Math.hypot(up.x, up.y) || 1;
  s.moxie.pos = { x: v.hole.x + (up.x / far) * 75, y: v.hole.y + (up.y / far) * 75 };
  return v.id;
});
await page.waitForFunction((id) => window.__powderhoundsFixture.hd.point.victims[id].foundAt !== null, lit, { timeout: 20_000 });
await shot('n08-hazard-lights', 800);

// The Lead is played, and walked to each of Moxie's marks; Moxie searches on her own.
await page.keyboard.press('Tab');
await until(() => window.__powderhoundsFixture.state.control.owner === 'lead');
const dig = (n) => page.evaluate(async (n) => {
  const sim = window.__powderhoundsFixture; const p = sim.hd.point; const s = sim.state;
  const out = () => p.victims.filter((v) => v.outAt !== null).length;
  for (let t = 0; t < 500 * 30 && out() < n && p.phase === 'rescue'; t++) {
    const mark = p.victims.filter((v) => v.status === 'found' || v.status === 'digging').sort((a, b) => Math.hypot(a.hole.x - s.player.pos.x, a.hole.y - s.player.pos.y) - Math.hypot(b.hole.x - s.player.pos.x, b.hole.y - s.player.pos.y))[0];
    const d = mark ? Math.hypot(mark.hole.x - s.player.pos.x, mark.hole.y - s.player.pos.y) : 0;
    sim.setMoveInput(mark && d > 25 ? { x: (mark.hole.x - s.player.pos.x) / d, y: (mark.hole.y - s.player.pos.y) / d } : { x: 0, y: 0 });
    sim.step(1 / 30);
    if (t % 600 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  sim.setMoveInput({ x: 0, y: 0 });
  const v = p.victims.find((q) => q.outAt !== null);
  return { out: out(), car: v?.name, people: v?.car.people, phase: p.phase, left: Math.round(p.left), stat: p.victims.map((q) => q.status).join(',') };
}, n);
let dug = await dig(1);
assert.equal(dug.out, 1, 'the first car is open');
await shot('n09-first-car-open', 1500);
assert.match(await text('[data-point-phase]'), /people out [1-3] of/);
await page.keyboard.press('c');
await shot('n10-classic-map-at-night', 2500);
await page.keyboard.press('c');
await page.waitForTimeout(800);
dug = await dig(3);
assert.equal(dug.out, 3, `all three cars are open: ${JSON.stringify(dug)}`);
st = await state();
assert.equal(st.phase, 'bonus', 'what is left of the ten minutes is Moxie’s');
await shot('n11-all-out-bonus', 1500);

// --- the snowcat, and home ---------------------------------------------------------------------------------------
await page.evaluate(async () => {
  const sim = window.__powderhoundsFixture; const hd = sim.hd;
  for (let t = 0; t < 700 * 30 && !hd.road.scene; t++) { sim.step(1 / 30); if (t % 600 === 0) await new Promise((r) => setTimeout(r, 0)); }
});
st = await state();
assert.equal(st.scene, 'snowcat');
assert.ok(st.seconds >= 599, 'the snowcat is in at ten minutes');
assert.match(await text('.scene'), /All three cars are open/);
await shot('n12-snowcat-scene', 2500);
await page.keyboard.press('Enter');
await until(() => window.__powderhoundsFixture.hd.stage === 'road-back');
st = await state();
assert.ok(st.aboard, 'Moxie is on the back again');
await drive(-1, 30000);
await shot('n13-road-home', 3000);
st = await state();
assert.ok(st.chase.lamp > 1, 'home by headlight');
await drive(-1, -Infinity);
await until(() => window.__powderhoundsFixture.hd.road.scene?.id === 'home' || window.__powderhoundsFixture.state.phase === 'debrief');
await page.keyboard.press('Enter');
await until(() => window.__powderhoundsFixture.state.phase === 'debrief');
await page.waitForSelector('.debrief', { state: 'attached' });
assert.match(await text('.debrief'), /THE NIGHT AVALANCHE/);
assert.match(await text('.debrief'), /People out of the snow/);
assert.match(await text('.debrief'), /The River Road/);
assert.match(await text('.debrief'), /3\/3\s*Cars open before the snowcat/);
assert.doesNotMatch(await text('.debrief'), /different trees|Wild Mountain/);
await shot('n14-results', 1500);
st = await state();
assert.deepEqual(errors, [], 'no page errors');
console.log(`ok · out ${Math.round(st.out)} s · back ${Math.round(st.back)} s · resets ${st.resets}`);
await browser.close();
