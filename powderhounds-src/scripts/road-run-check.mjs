// Browser check for THE VALLEY ROAD RUN, on the live game through the dev fixture. The scenario button on the board,
// the opening scene (bars, title, words, skipped with Enter), the fast sled on the valley road in the follow camera
// with the clock, the road bar and the speed over it, a creek jumped, the scene at the foot of the Wild Mountain, the
// tree-well search as Moxie with squirrels about, the Lead digging at her marks with the sled parked at the landing
// site, the bonus once all four are out, the snowcat pulling in, the road home and the day's results. The sled is
// driven by the road's own pilot and the Lead is walked to each mark, both through the fixture: no hand is on a
// controller here. `--captures DIR` saves a picture of each step.
//   node scripts/road-run-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
const stopAfter = arg('stop-after', null);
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
const shot = async (name) => {
  if (!captures) return;
  await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  await page.screenshot({ path: join(captures, `${name}.jpg`), type: 'jpeg', quality: 80 });
  if (stopAfter === name) { console.log(`stopped after ${name}`); await browser.close(); process.exit(0); }
};
const state = () => page.evaluate(() => {
  const sim = window.__powderhoundsFixture; const hd = sim.hd; const r = hd.road; const p = hd.point; const s = sim.state;
  const chase = window.__powderhounds.fieldPerformance.chase;
  return {
    stage: hd.stage, region: hd.region, leg: r.leg, scene: r.scene?.id ?? null, s: r.s, of: r.of, speed: r.speed, flights: r.flights, resets: r.resets, out: r.out, back: r.back,
    left: p.left, phase: p.phase, statuses: p.victims.map((v) => v.status), saved: p.saved, owner: s.control.owner, mode: s.player.mode, aboard: s.moxie.aboard,
    squirrels: hd.hunt?.squirrels.length ?? 0, treed: hd.hunt?.treed ?? 0, distracted: r.distracted, cat: r.cat && { k: r.cat.k }, missionPhase: s.phase,
    chase: chase && { active: chase.active, subject: chase.subject, trees: chase.trees },
  };
});
/** Run the sim on ahead of the clock on the wall, a second of the game at a time, until `done` or `limit` seconds. */
const ahead = (done, limit) => page.evaluate(async ([src, lim]) => {
  const test = new Function('sim', `return (${src})(sim)`);
  const sim = window.__powderhoundsFixture;
  let t = 0;
  for (; t < lim && !test(sim); t += 1) {
    for (let i = 0; i < 30 && !test(sim); i++) sim.step(1 / 30);
    if (t % 20 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  return t;
}, [done.toString(), limit]);

// --- the board -------------------------------------------------------------------------------------------------------
await page.locator('#start-patrol').click();
const button = page.locator('.seed[data-seed="SNOWMOBILE-ROAD"]');
assert.match((await button.textContent()) ?? '', /Valley Road Run/i, 'the scenario is on the board');
await button.click();
await until(() => window.__powderhounds.view === 'field' && !!window.__powderhoundsFixture?.hd?.road);

// --- the opening scene ---------------------------------------------------------------------------------------------
let st = await state();
assert.equal(st.stage, 'road-out');
assert.equal(st.region, 'valley');
assert.equal(st.scene, 'depart', 'the day opens on a scene');
assert.equal(st.mode, 'snowmobile');
assert.ok(st.aboard, 'Moxie is on the back of the sled');
await page.waitForSelector('.scene', { state: 'attached' });
assert.match(await text('.scene'), /VALLEY ROAD/i);
await page.waitForTimeout(2500);
await shot('01-depart-scene');
await page.keyboard.press('Enter');
await until(() => !window.__powderhoundsFixture.hd.road.scene);
assert.equal(await page.locator('.scene').count(), 0, 'Enter ends the scene');

// --- the road out -----------------------------------------------------------------------------------------------------
await page.evaluate(async () => {
  const { roadPilot } = await import('/powderhounds/src/sim/valley-road.ts');
  const sim = window.__powderhoundsFixture;
  const step = sim.step.bind(sim);
  sim.step = (dt) => {
    const hd = sim.hd; const s = sim.state;
    if ((hd.stage === 'road-out' || hd.stage === 'road-back') && !hd.road.scene && s.snowmobile.motion) {
      const m = s.snowmobile.motion;
      sim.setSnowmobileControls(roadPilot(s.player.pos, m.heading, m.speed, hd.stage === 'road-out' ? 1 : -1, 1));
    } else if (hd.stage === 'descent' && s.control.owner === 'lead') {
      // The Lead walks to the nearest of Moxie's marks and digs there.
      const at = s.player.pos;
      const mark = hd.point.victims.filter((v) => v.status === 'found' || v.status === 'digging').sort((a, b) => Math.hypot(a.hole.x - at.x, a.hole.y - at.y) - Math.hypot(b.hole.x - at.x, b.hole.y - at.y))[0];
      const d = mark ? Math.hypot(mark.hole.x - at.x, mark.hole.y - at.y) : 0;
      sim.setMoveInput(mark && d > 25 ? { x: (mark.hole.x - at.x) / d, y: (mark.hole.y - at.y) / d } : { x: 0, y: 0 });
    }
    step(dt);
  };
});
await page.waitForTimeout(7000);
st = await state();
assert.ok(st.speed > 150, `the sled is moving fast (${st.speed.toFixed(0)})`);
assert.ok(st.chase?.active && st.chase.subject === 'lead', 'the follow camera is behind the sled');
assert.match(await text('.roadhud'), /until the snowcat/);
assert.match(await text('.roadhud'), /km\/h/);
assert.match(await text('.status'), /VALLEY ROAD RUN/);
assert.match(await text('.status'), /Helicopter grounded/);
await shot('02-on-the-road');
await until(() => window.__powderhoundsFixture.hd.road.airborne);
await shot('03-over-the-creek');
await until(() => window.__powderhoundsFixture.hd.road.flights >= 1 && !window.__powderhoundsFixture.hd.road.airborne);
await page.waitForTimeout(1500);
await shot('04-after-the-jump');
await ahead((sim) => !!sim.hd.road.scene || sim.hd.stage !== 'road-out', 400);
st = await state();
assert.equal(st.scene, 'arrive', 'reaching the Wild Mountain plays a scene');
assert.ok(st.out > 90 && st.out < 180, `flat out the road is about two minutes (${st.out.toFixed(0)} s)`);
assert.ok(st.flights >= 3, `the creek was jumped (${st.flights})`);
await page.waitForTimeout(2500);
await shot('05-arrive-scene');
await page.keyboard.press('Enter');
await until(() => window.__powderhoundsFixture.hd.stage === 'descent' && !window.__powderhoundsFixture.hd.road.scene);

// --- the tree wells, as Moxie ----------------------------------------------------------------------------------
st = await state();
assert.equal(st.region, 'wild');
assert.equal(st.owner, 'moxie', 'the search is Moxie’s');
assert.equal(st.statuses.length, 4);
assert.ok(st.squirrels >= 8, `squirrels are about (${st.squirrels})`);
assert.ok(st.left > 400, `most of the ten minutes is left (${st.left.toFixed(0)} s)`);
await until(() => window.__powderhounds.fieldPerformance.chase?.active && window.__powderhounds.fieldPerformance.chase.subject === 'moxie', 60_000).catch(() => {});
await page.waitForTimeout(2500);
assert.match(await text('.heli__point'), /until the snowcat/);
assert.equal(await page.locator('.heli__victim').count(), 4, 'the four are on the panel');
await shot('06-moxie-at-the-wells');
// Hand her to her own nose, take the Lead, and dig where she marks.
await page.evaluate(() => window.__powderhoundsFixture.switchCharacter());
await ahead((sim) => sim.hd.point.victims.some((v) => v.status === 'digging'), 300);
await page.waitForTimeout(2500);
await shot('07-lead-digging');
await ahead((sim) => sim.hd.point.victims.some((v) => v.status === 'staged'), 300);
await page.waitForTimeout(2000);
await shot('08-first-one-out');
await ahead((sim) => sim.hd.point.victims.every((v) => v.status === 'staged') || !!sim.hd.road.scene, 600);
st = await state();
assert.ok(st.statuses.every((v) => v === 'staged'), `all four are out before the snowcat (${st.statuses.join(', ')})`);
assert.equal(st.phase, 'bonus', 'with all four out, the squirrels are Moxie’s');
await page.evaluate(() => window.__powderhoundsFixture.switchCharacter());
await page.waitForTimeout(3000);
await shot('09-bonus-squirrels');

// --- the snowcat, and home --------------------------------------------------------------------------------------
await ahead((sim) => sim.hd.road.scene?.id === 'snowcat', 700);
st = await state();
assert.equal(st.scene, 'snowcat', 'the snowcat arriving plays a scene');
await until(() => window.__powderhoundsFixture.hd.road.cat?.k >= 1, 60_000);
await page.waitForTimeout(600);
await shot('10-snowcat-scene');
await until(() => window.__powderhoundsFixture.hd.stage === 'road-back', 60_000);
st = await state();
assert.equal(st.region, 'valley');
assert.equal(st.saved, 4, 'all four go home in the snowcat');
assert.equal(st.owner, 'lead');
await until(() => !window.__powderhoundsFixture.hd.road.scene);
await page.waitForTimeout(6000);
await shot('11-road-home');
await ahead((sim) => sim.hd.road.scene?.id === 'home' || sim.state.phase === 'debrief', 400);
st = await state();
assert.equal(st.scene, 'home', 'the resort plays the last scene');
await page.waitForTimeout(2500);
await shot('12-home-scene');
await until(() => window.__powderhoundsFixture.state.phase === 'debrief', 60_000);
await page.waitForSelector('#debrief-title', { state: 'attached' });
assert.match(await text('#debrief-title'), /VALLEY ROAD RUN/);
assert.match(await text('.debrief'), /4 of 4|all four/i);
await page.waitForTimeout(800);
await shot('13-results');

assert.deepEqual(errors, [], 'no page errors');
console.log(`road-run-check: ok · out ${st.out.toFixed(0)} s · back ${st.back.toFixed(0)} s · jumps ${st.flights} · spills ${st.resets} · treed ${st.treed}`);
await browser.close();
