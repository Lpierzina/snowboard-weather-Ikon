// Browser check for THE SNOWCAT NIGHT, on the live game through the dev fixture. The scenario button on the board,
// the opening scene on the valley road in the dark, the snowcat on the East Road under its own lamps with the blade
// down and corduroy behind it, a drift met with the blade up (it wallows) and then cut with it down, the slide with
// Moxie out in front and the machine's beacon on the snow, the rescue run to its end by the game's own Lead and
// Tomas, the night scene and the morning's wide shot of the machine under a night of snow, the drive over the ridge,
// the steep of the Glacier Bowl with the blade up (it runs away) and down (it is held), the valley road and the
// results. The machine is driven by the scenario's own pilot through the fixture: no hand is on a controller here.
// `--captures DIR` saves a picture of each step.
//   node scripts/snowcat-night-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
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
  const sim = window.__powderhoundsFixture; const hd = sim.hd; const c = hd.cat; const p = hd.point; const s = sim.state;
  const chase = window.__powderhounds.fieldPerformance.chase;
  return {
    stage: hd.stage, region: hd.region, leg: c.leg, scene: c.scene?.id ?? null, blade: c.blade, groomed: c.groomed, cut: c.driftsCut, drifts: c.drifts.length, wallowed: c.wallowed,
    runaways: c.runaways, running: c.running, snowed: c.snowed, morning: c.morning, cold: c.cold, aboard: c.aboard.length, up: c.up, down: c.down,
    left: p.left, phase: p.phase, saved: p.saved, statuses: p.victims.map((v) => v.status), names: p.victims.map((v) => v.name), owner: s.control.owner, mode: s.player.mode,
    moxieAboard: s.moxie.aboard, squirrels: hd.hunt?.squirrels.length ?? 0, snow: s.weather.snowRate, missionPhase: s.phase, speed: s.cat.motion?.speed ?? 0, grade: s.cat.motion?.grade ?? 0,
    at: { x: Math.round(s.cat.pos.x), y: Math.round(s.cat.pos.y) },
    seat: window.__powderhounds.catCamera?.shown ?? null,
    chase: chase && { active: chase.active, subject: chase.subject, seat: chase.seat, night: chase.night, lamp: chase.lamp, beacon: chase.beacon },
  };
});
/**
 * Drive on the scenario's own pilot, ahead of the clock on the wall, until `stop` says so or the stage changes.
 * `blade`: 'pilot' leaves it to the pilot, true and false hold it down and up.
 */
const drive = (stop, blade = 'pilot', most = 400) => page.evaluate(async ([stop, blade, most]) => {
  const { catPilot, catNightWorld, driftAt } = await import('/powderhounds/src/sim/snowcat-night.ts');
  const sim = window.__powderhoundsFixture; const s = sim.state; const hd = sim.hd; const c = hd.cat; const stage = hd.stage;
  const world = catNightWorld(() => hd.point.site.deposit, (q) => { const d = driftAt(c.drifts, q); return c.leg === 'up' && !!d && !d.cut; });
  // eslint-disable-next-line no-new-func
  const done = new Function('c', 's', 'hd', `return (${stop});`);
  for (let t = 0; t < most * 30 && hd.stage === stage && !c.scene; t++) {
    const m = s.cat.motion;
    if (!m || done(c, s, hd)) break;
    const p = catPilot(c, m, world);
    const want = blade === 'pilot' ? p.blade : blade;
    if (c.blade !== want) sim.toggleCatBlade();
    if (m.status === 'blocked') sim.interact();
    sim.setSnowcatInput(p.input);
    sim.step(1 / 30);
    if (t % 4 === 0) await new Promise((r) => requestAnimationFrame(r));
  }
}, [stop, blade, most]);
const step = (seconds, stop = 'false') => page.evaluate(async ([seconds, stop]) => {
  const sim = window.__powderhoundsFixture; const hd = sim.hd; const c = hd.cat; const s = sim.state;
  // eslint-disable-next-line no-new-func
  const done = new Function('c', 's', 'hd', `return (${stop});`);
  for (let t = 0; t < seconds * 30 && !done(c, s, hd); t++) {
    sim.step(1 / 30);
    if (t % 300 === 0) await new Promise((r) => setTimeout(r, 0));
  }
}, [seconds, stop]);

// --- the board, and the opening scene ----------------------------------------------------------------------------
await page.locator('#start-patrol').click();
const button = page.locator('.seed[data-seed="HELI-DROP-SNOWCAT"]');
assert.match((await button.textContent()) ?? '', /Snowcat Night/i, 'the scenario is on the board');
await button.click();
await until(() => window.__powderhounds.view === 'field' && !!window.__powderhoundsFixture?.hd?.cat);
let st = await state();
assert.equal(st.stage, 'cat-up');
assert.equal(st.region, 'wild');
assert.equal(st.scene, 'depart', 'the night opens on a scene');
assert.equal(st.mode, 'snowcat', 'the Lead is at the sticks');
assert.ok(st.moxieAboard, 'Moxie is in the back');
assert.deepEqual(st.statuses, ['buried', 'buried', 'buried', 'buried']);
await page.waitForSelector('.scene', { state: 'attached' });
assert.match(await text('.scene'), /SNOWCAT NIGHT/i);
await until(() => window.__powderhounds.fieldPerformance.chase?.active, 120_000);
await shot('s01-depart-scene', 3500);
st = await state();
assert.equal(st.chase.subject, 'cat', 'the scene is shot from outside the machine');
assert.ok(st.chase.night > 0.9, `it is night (${st.chase.night})`);
await page.keyboard.press('Enter');

// --- the East Road, blade down ------------------------------------------------------------------------------------
await until(() => !window.__powderhoundsFixture.hd.cat.scene);
await drive('c.up > 16', true);
// The driver's seat is the camera the machine starts with: the road through the windscreen, in its own lamps.
await shot('s02a-drivers-seat-night');
st = await state();
assert.equal(st.seat, 'cab', 'the drive starts in the driver’s seat');
assert.equal(st.chase.seat, 'cab');
assert.ok(st.chase.night > 0.9 && st.chase.lamp > 0, 'night through the glass, and the lamps on the road');
assert.match(await text('.panel__note'), /driver’s seat/);
// C is the view from outside, which the rest of the pictures are taken from.
await page.keyboard.press('KeyC');
await until(() => window.__powderhounds.catCamera?.shown === 'exterior');
await shot('s02-east-road-blade-down');
st = await state();
assert.equal(st.chase.seat, 'exterior');
assert.ok(st.chase.active && st.chase.subject === 'cat', 'the camera is behind the snowcat');
assert.ok(st.chase.lamp > 0, 'its lamps light the road');
assert.ok(st.snow > 0.55, 'it is snowing hard from the start');
assert.ok(st.groomed > 300, `the blade is laying corduroy (${st.groomed})`);
assert.match(await text('[data-cat-hud]'), /BLADE DOWN/);
assert.match(await text('[data-cat-hud]'), /until the storm shuts the mountain/);
assert.match(await text('.status__phase'), /SNOWCAT NIGHT/i);

// X lifts the blade and drops it again.
await page.keyboard.press('KeyX');
await page.waitForTimeout(300);
assert.equal((await state()).blade, false, 'X lifts the blade');
assert.match(await text('[data-cat-hud]'), /BLADE UP/);
await page.keyboard.press('KeyX');
await page.waitForTimeout(300);
assert.equal((await state()).blade, true, 'and drops it');

// --- a drift: blade up it wallows, blade down it cuts ----------------------------------------------------------------
await drive('c.drifts.some((d) => Math.hypot(d.pos.x - s.cat.pos.x, d.pos.y - s.cat.pos.y) < d.half + 150)', true);
await shot('s03-drift-across-the-road', 1500);
await drive('c.wallowed > 0', false, 30);
st = await state();
assert.equal(st.wallowed, 1, 'blade up, the machine wallows in the drift');
await drive('c.up > 1e9', false, 2);
st = await state();
assert.ok(st.speed < 20, `it is down to a crawl (${st.speed})`);
assert.match(await text('[data-cat-hud]'), /Wallowing/);
await shot('s04-wallowing-blade-up', 1200);
await drive('c.driftsCut > 0', true, 40);
st = await state();
assert.equal(st.cut, 1, 'blade down, it cuts through');
await shot('s05-cut-through', 800);

// --- the top of the road, and the slide ---------------------------------------------------------------------------------
await drive('false', 'pilot');
st = await state();
assert.equal(st.scene, 'arrive', 'out of the trees: the slide');
assert.ok(st.cut >= st.drifts - 1, 'the pilot cut the rest');
await shot('s06-arrive-scene', 2500);
await page.keyboard.press('Enter');
await until(() => window.__powderhoundsFixture.hd.stage === 'descent');
st = await state();
assert.equal(st.owner, 'moxie', 'Moxie takes point');
assert.equal(st.phase, 'rescue');
assert.equal(st.mode, 'foot');
assert.ok(!st.moxieAboard);
assert.ok(st.squirrels > 0, 'squirrels in the timber under the slide');
assert.ok(st.left > 400, `there is time left for the search (${st.left})`);
await shot('s07-moxie-on-the-debris', 3000);
st = await state();
assert.equal(st.chase.subject, 'moxie');
assert.ok(st.chase.night > 0.9 && st.chase.lamp > 0, 'dark, and a light on her collar');
assert.match(await text('.heli__point'), /in the snowcat/);

// The game's own Lead, Tomas and Moxie run the rescue.
await page.evaluate(() => window.__powderhoundsFixture.switchCharacter());
await step(400, 'hd.point.victims.some((v) => v.status === "digging" && v.dig > 0.5)');
await shot('s08-digging-in-the-storm', 2500);
await step(900, 'c.leg === "night"');
st = await state();
assert.equal(st.leg, 'night');
assert.equal(st.scene, 'hunker', 'the night in the snowcat');
assert.ok(st.saved >= 3, `the crew are in the warm (${st.saved})`);
assert.equal(st.aboard, st.saved);
assert.equal(st.mode, 'snowcat');
await shot('s09-hunker-scene', 4500);
assert.match(await text('.scene'), /Nothing moves tonight/i);
await page.keyboard.press('Enter');

// --- the morning ------------------------------------------------------------------------------------------------------
await until(() => window.__powderhoundsFixture.hd.cat.scene?.id === 'dawn');
await shot('s10-dawn-wide', 2600);
st = await state();
assert.equal(st.snowed, 1, 'the machine is under a night of snow');
await shot('s11-dawn-closer', 4200);
await shot('s12-dawn-hero', 4600);
st = await state();
assert.ok(st.chase.night < 0.1, `it is morning (${st.chase.night})`);
assert.equal(st.snow, 0, 'the storm is over');
if (st.scene) await page.keyboard.press('Enter');
await until(() => window.__powderhoundsFixture.hd.cat.leg === 'down');

// Over the ridge on the pilot, then the steep with the blade up, and with it down.
await drive('s.cat.pos.x < 2500', 'pilot');
await shot('s13-under-the-summit', 1500);
// The seat again in the morning, and back out.
await page.keyboard.press('KeyC');
await until(() => window.__powderhounds.catCamera?.shown === 'cab');
await shot('s13a-drivers-seat-morning', 1800);
assert.equal((await state()).chase.seat, 'cab');
await page.keyboard.press('KeyC');
await until(() => window.__powderhounds.catCamera?.shown === 'exterior');
await drive('s.cat.motion.grade > 0.6', 'pilot');
await drive('c.runaways > 0', false, 40);
st = await state();
assert.ok(st.runaways >= 1, 'blade up on the steep, the machine runs away');
assert.ok(st.speed > 100, `faster than its drive would take it (${st.speed})`);
assert.match(await text('[data-cat-hud]'), /Running away|hill has/i);
await shot('s14-running-away', 500);
await drive('s.cat.motion.speed < 60', true, 20);
st = await state();
assert.ok(st.speed < 60, `the blade holds it (${st.speed})`);
await shot('s15-blade-holds-the-steep', 800);

await drive('false', 'pilot');
st = await state();
assert.equal(st.scene, 'home');
await shot('s16-the-valley-road', 2500);
await page.keyboard.press('Enter');
await until(() => window.__powderhoundsFixture.state.phase === 'debrief');
await shot('s17-results', 1500);
const debrief = await text('.debrief');
assert.match(debrief, /SNOWCAT NIGHT/);
assert.match(debrief, /Drifts cut/);
assert.match(debrief, /In the snowcat/);
assert.doesNotMatch(debrief, /Flown out/);
st = await state();
assert.deepEqual(errors, [], `no page errors: ${errors.join(' | ')}`);
console.log(`snowcat night ok: up ${Math.round(st.up)} s, down ${Math.round(st.down)} s, saved ${st.saved}, drifts ${st.cut}/${st.drifts}, wallowed ${st.wallowed}, runaways ${st.runaways}`);
await browser.close();
