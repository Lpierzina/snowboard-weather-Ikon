// Browser check for THE SNOWCAT NIGHT, on the live game through the dev fixture. The scenario button on the board,
// the opening scene on the valley road in the dark, the snowcat on the East Road under its own lamps with the blade
// down and corduroy behind it, a drift met with the blade up (it wallows) and then cut with it down, the slide with
// Moxie out in front and the machine's beacon on the snow, the rescue run to its end by the game's own Lead and
// Tomas, the night scene and the morning's wide shot of the machine under a night of snow, the drive over the ridge,
// the two scenes in the back of the machine (Tomas geared up with Moxie lying alert at his boots and the Lead driving,
// and everyone asleep in the morning while the Lead gets ready), the pine down across the East Road and Tomas out with
// the chainsaw while Moxie stays in (Tomas staying in the 3-D camera and round the machine, never through it), the rock
// band on the ridge in the morning, driven round by the couloir, the night's snow shaken off the roof as it moves off,
// the two small cliff bands in the lower timber gone round slowly through the trees, the pine down across the gap round
// the second cut into rounds (the saw in Tomas's hands, chips flying, on a camera of its own) and the rounds shoved off
// by the blade,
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
    windfalls: c.windfalls.map((w) => ({ kind: w.kind, leg: w.leg, cleared: w.cleared, round: w.round, seen: w.seen, lane: w.lane !== undefined, rounds: w.rounds?.length ?? 0, hit: w.rounds?.filter((r) => r.hit).length ?? 0, pos: { x: Math.round(w.pos.x), y: Math.round(w.pos.y) } })),
    tight: c.tight, shed: c.shed,
    cabHud: !!document.querySelector('.hud--cab'), door: document.querySelector('[data-cat-door]')?.getAttribute('data-cat-door') ?? null,
    stage: hd.stage, region: hd.region, leg: c.leg, scene: c.scene?.id ?? null, blade: c.blade, groomed: c.groomed, cut: c.driftsCut, drifts: c.drifts.length, wallowed: c.wallowed,
    runaways: c.runaways, running: c.running, snowed: c.snowed, morning: c.morning, cold: c.cold, aboard: c.aboard.length, up: c.up, down: c.down,
    left: p.left, phase: p.phase, saved: p.saved, statuses: p.victims.map((v) => v.status), names: p.victims.map((v) => v.name), owner: s.control.owner, mode: s.player.mode,
    moxieAboard: s.moxie.aboard, squirrels: hd.hunt?.squirrels.length ?? 0, snow: s.weather.snowRate, missionPhase: s.phase, speed: s.cat.motion?.speed ?? 0, grade: s.cat.motion?.grade ?? 0,
    at: { x: Math.round(s.cat.pos.x), y: Math.round(s.cat.pos.y) },
    seat: window.__powderhounds.catCamera?.shown ?? null,
    turbo: c.turbo, boosts: c.boosts, heard: window.__powderhounds.heard, flakes: chase?.flakes ?? 0, sense: p.storm.sense, wind: p.storm.windKmh,
    nose: { said: s.control.moxie.interaction, clue: s.control.moxie.clue, subject: sim.noseSubject(), hud: window.__powderhounds.scentHud },
    chase: chase && { active: chase.active, subject: chase.subject, seat: chase.seat, night: chase.night, lamp: chase.lamp, beacon: chase.beacon, figures: chase.figures },
  };
});
/**
 * Drive on the scenario's own pilot, ahead of the clock on the wall, until `stop` says so or the stage changes.
 * `blade`: 'pilot' leaves it to the pilot, true and false hold it down and up.
 */
const drive = (stop, blade = 'pilot', most = 400) => page.evaluate(async ([stop, blade, most]) => {
  const { catPilot, catNightWorld, catSawPilot, driftAt } = await import('/powderhounds/src/sim/snowcat-night.ts');
  const sim = window.__powderhoundsFixture; const s = sim.state; const hd = sim.hd; const c = hd.cat; const stage = hd.stage;
  const world = catNightWorld(() => hd.point.site.deposit, (q) => { const d = driftAt(c.drifts, q); return c.leg === 'up' && !!d && !d.cut; }, () => c.windfalls);
  // eslint-disable-next-line no-new-func
  const done = new Function('c', 's', 'hd', 'sim', `return (${stop});`);
  for (let t = 0; t < most * 30 && hd.stage === stage && !c.scene; t++) {
    if (done(c, s, hd, sim)) break;
    // A tree down across the way: Tomas out to each cut in turn, and back in at the door.
    if (c.saw) {
      const hand = catSawPilot(c, s.player.pos);
      sim.setMoveInput(hand.move);
      if (hand.act) sim.interact();
      sim.step(1 / 30);
      if (t % 4 === 0) await new Promise((r) => requestAnimationFrame(r));
      continue;
    }
    const m = s.cat.motion;
    if (!m) break;
    const p = catPilot(c, m, world);
    if (p.stop && Math.abs(m.speed) < 4) sim.interact();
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

// --- in the back of the machine: Tomas geared up, Moxie lying at his boots watching the Lead, the Lead driving ---------
await until(() => window.__powderhoundsFixture.hd.cat.scene?.id === 'aboard');
assert.match(await text('.scene'), /In the back of the snowcat/i);
await shot('s01b-aboard-tomas-and-moxie', 1800);
st = await state();
assert.equal(st.chase.subject, 'cat', 'shot from inside the machine');
assert.equal(st.flakes, 0, 'no snow falls in the back of the machine');
assert.ok(st.chase.figures >= 2, `the Lead and Tomas are drawn as solid figures in the back (${st.chase.figures})`);
for (const name of ['cat-engine-cab', 'cab-radio']) assert.ok(st.heard.includes(name), `${name} was played in the back (${st.heard.join(', ')})`);
await shot('s01c-aboard-the-lead-driving', 5200);
await page.keyboard.press('Enter');

// --- the East Road, blade down ------------------------------------------------------------------------------------
await until(() => !window.__powderhoundsFixture.hd.cat.scene);
// A hand on the throttle from a stand: the turbo comes in for its two seconds, and the bar over the road says so.
await page.waitForTimeout(600);
await page.keyboard.down('KeyW');
await until(() => window.__powderhoundsFixture.hd.cat.turbo > 0, 20_000);
await page.waitForTimeout(500);
assert.match(await text('[data-cat-hud]'), /TURBO/);
st = await state();
assert.equal(st.boosts, 1, 'pulling away brings the turbo in once');
assert.ok(st.heard.includes('cat-turbo'), `the turbo's whistle was played (${st.heard.join(', ')})`);
if (captures) await page.screenshot({ path: join(captures, 's01a-turbo-pulling-away.jpg'), type: 'jpeg', quality: 80 });
await until(() => window.__powderhoundsFixture.hd.cat.turbo === 0, 60_000);
await page.keyboard.up('KeyW');
st = await state();
assert.ok(st.up < 4, `and it is out again two seconds on (${st.up} s into the drive)`);
assert.doesNotMatch(await text('[data-cat-hud]'), /TURBO/);
await drive('c.up > 16', true);
// The driver's seat is the camera the machine starts with: the road through the windscreen, in its own lamps.
await shot('s02a-drivers-seat-night');
st = await state();
assert.equal(st.seat, 'cab', 'the drive starts in the driver’s seat');
assert.equal(st.chase.seat, 'cab');
assert.ok(st.chase.night > 0.9 && st.chase.lamp > 0, 'night through the glass, and the lamps on the road');
assert.ok(st.cabHud, 'in the seat the HUD steps back off the dash');
assert.equal(await page.locator('.catdash--cab').isVisible().catch(() => false), false, 'the flat dash is not laid over the machine’s own gauges');
assert.match(await text('.panel__note'), /driver’s seat/);
assert.match(await text('.panel__note'), /turbo/i);
// What was played in the seat: the diesel behind the cab, the storm through the seals, the radio on the dash.
for (const name of ['cat-engine', 'cat-engine-cab', 'storm-wind-cab', 'cab-radio']) assert.ok(st.heard.includes(name), `${name} was played (${st.heard.join(', ')})`);
assert.ok(st.flakes > 600, `it is snowing hard from the start (${st.flakes} flakes)`);
if (captures) for (const k of [1, 2]) { await page.waitForTimeout(330); await page.screenshot({ path: join(captures, `s02b-wipers-${k}.jpg`), type: 'jpeg', quality: 80 }); }
// C is the view from outside, which the rest of the pictures are taken from.
await page.keyboard.press('KeyC');
await until(() => window.__powderhounds.catCamera?.shown === 'exterior');
await shot('s02-east-road-blade-down');
st = await state();
assert.equal(st.chase.seat, 'exterior');
assert.ok(!st.cabHud, 'outside, the HUD is all there again');
for (const name of ['cat-engine-out', 'storm-wind']) assert.ok(st.heard.includes(name), `${name} was played (${st.heard.join(', ')})`);
assert.ok(st.heard.indexOf('storm-wind') > st.heard.indexOf('storm-wind-cab'), 'outside, the wind is the open one');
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
const boostsBefore = (await state()).boosts;
await drive('c.wallowed > 0 && c.turbo > 0', false, 30);
st = await state();
assert.ok(st.boosts > boostsBefore && st.turbo > 1.5, `driving into the drift brought the turbo in again (${boostsBefore} → ${st.boosts}, ${st.turbo} s left)`);
assert.equal(st.wallowed, 1, 'blade up, the machine wallows in the drift');
await drive('c.up > 1e9', false, 2.4);
st = await state();
assert.ok(st.speed < 20, `it is down to a crawl (${st.speed})`);
assert.match(await text('[data-cat-hud]'), /Wallowing/);
await shot('s04-wallowing-blade-up', 1200);
await drive('c.driftsCut > 0', true, 40);
st = await state();
assert.equal(st.cut, 1, 'blade down, it cuts through');
await shot('s05-cut-through', 800);

// --- a pine down across the East Road: Tomas out with the chainsaw, Moxie stays in ---------------------------------
await drive('(() => { const i = sim.currentInteraction(); return i && i.id === "cat-saw" && i.ok; })()', 'pilot');
await shot('s05a-pine-across-the-road', 1500);
assert.match(await text('[data-cat-hud]'), /tree|pine/i);
await page.keyboard.press('KeyE');
await until(() => !!window.__powderhoundsFixture.hd.cat.saw);
st = await state();
assert.equal(st.mode, 'foot', 'Tomas is out on foot');
assert.ok(st.moxieAboard, 'Moxie stays in the snowcat');
assert.match(await text('[data-cat-hud]'), /CHAINSAW/);
await shot('s05a2-tomas-out-in-3d', 1200);
st = await state();
assert.ok(st.chase.active && st.chase.subject === 'lead', `Tomas out on foot stays in the 3-D camera (${st.chase.subject})`);
assert.ok(st.door !== null, 'the HUD gives the way back to the lit door');
const inside = await page.evaluate(async () => {
  const { catSawPilot, inCatHull } = await import('/powderhounds/src/sim/snowcat-night.ts');
  const sim = window.__powderhoundsFixture; const c = sim.hd.cat; const s = sim.state;
  let inside = 0;
  for (let t = 0; t < 90 * 30 && c.saw && !(c.saw.at !== null && c.saw.t > 1.2); t++) {
    const hand = catSawPilot(c, s.player.pos);
    sim.setMoveInput(hand.move);
    if (hand.act) sim.interact();
    sim.step(1 / 30);
    if (c.saw && inCatHull(s.player.pos, c.saw.cat, c.saw.heading, 0)) inside++;
    if (t % 4 === 0) await new Promise((r) => requestAnimationFrame(r));
  }
  sim.setMoveInput({ x: 0, y: 0 });
  return inside;
});
assert.equal(inside, 0, 'Tomas never walks through the machine');
await shot('s05b-tomas-cutting', 300);
st = await state();
assert.ok(Number(st.door) > 0, `at the cut, the HUD says how far back the door is (${st.door})`);
assert.ok(st.heard.includes('chainsaw-cut'), `the saw in the trunk was played (${st.heard.join(', ')})`);
await drive('!c.saw && c.windfalls[0].cleared', 'pilot', 120);
st = await state();
assert.equal(st.mode, 'snowcat', 'and back at the sticks');
await shot('s05c-pine-cut-out', 1500);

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

// A hand on Moxie first: her nose is on people, the ring on the snow says so, and she finds the first of them.
assert.ok(st.sense >= 1, `the storm has not taken her nose (${st.sense})`);
assert.doesNotMatch(st.nose.said, /trees|Nothing on the air/);
const hunt = await page.evaluate(async () => {
  const { pointer } = await import('/powderhounds/src/sim/point-rescue.ts');
  const sim = window.__powderhoundsFixture; const s = sim.state; const p = sim.hd.point;
  const said = new Set(); const huds = new Set(); const subjects = new Set();
  let cast = 0;
  for (let t = 0; t < 240 * 30 && !p.victims.some((v) => v.foundAt !== null); t++) {
    const m = s.moxie; const at = pointer(p.sense);
    if (Math.hypot(m.pos.x - p.site.casts[cast % p.site.casts.length].x, m.pos.y - p.site.casts[cast % p.site.casts.length].y) < 34) cast++;
    let to = p.site.casts[cast % p.site.casts.length];
    if (at.toward) to = { x: m.pos.x + at.toward.x * 80, y: m.pos.y + at.toward.y * 80 };
    const over = p.sense.under && p.sense.id !== null;
    const dx = to.x - m.pos.x; const dy = to.y - m.pos.y; const l = Math.hypot(dx, dy) || 1;
    sim.setDogInput(over ? { x: 0, y: 0, focus: true, investigate: t % 4 === 0 } : { x: dx / l, y: dy / l, focus: !!at.toward && at.what === 'scent', sprint: !at.toward });
    sim.step(1 / 30);
    said.add(s.control.moxie.interaction.replace(/\d+/g, 'N'));
    subjects.add(sim.noseSubject());
    if (t % 3 === 0) {
      await new Promise((r) => requestAnimationFrame(r));
      const hud = window.__powderhounds.scentHud;
      if (hud.shown) huds.add(`${hud.mode}: ${hud.title} / ${hud.detail}`);
    }
    if (window.__snap !== true && at.what === 'scent' && at.toward && at.strength > 0.6) { window.__snap = true; break; }
  }
  sim.setDogInput({ x: 0, y: 0, focus: true });
  return { said: [...said], huds: [...huds], subjects: [...subjects], found: p.victims.filter((v) => v.foundAt !== null).length, heard: window.__powderhounds.heard };
});
await shot('s07a-moxie-has-a-person', 900);
st = await state();
assert.doesNotMatch(hunt.said.join(' | '), /Head for the trees|Nothing on the air|copter/i, hunt.said.join(' | '));
assert.match(hunt.said.join(' | '), /scent, (ahead|behind|to the)/, hunt.said.join(' | '));
assert.ok(hunt.subjects.includes('human'), 'her nose is on a person');
assert.ok(hunt.huds.length > 0, 'the ring is on the snow round her');
assert.doesNotMatch(hunt.huds.join(' | '), /Head for the trees|^hunt: Nothing on the air/, hunt.huds.join(' | '));
assert.match(hunt.huds.join(' | '), /rescue: /, hunt.huds.join(' | '));
for (const name of ['cat-engine-out', 'storm-wind']) assert.ok(hunt.heard.includes(name), `${name} was played on foot (${hunt.heard.join(', ')})`);
console.log('  her nose said:', hunt.said.slice(0, 12).join(' | '));
console.log('  the ring said:', hunt.huds.slice(0, 10).join(' | '));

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

// --- first light, in the back: everyone asleep, and the Lead up first getting it ready -------------------------------
await until(() => window.__powderhoundsFixture.hd.cat.scene?.id === 'wake');
assert.match(await text('.scene'), /First light, in the back of the snowcat/i);
await shot('s09a-wake-everyone-asleep', 1800);
st = await state();
assert.ok(st.chase.figures >= 2 + Math.min(4, st.aboard), `the Lead, Tomas and the crew are solid figures in the back (${st.chase.figures})`);
await shot('s09b-wake-the-lead-readying', 6200);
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
// Moving off, the night's snow comes off the roof in slabs.
await drive('c.shed > 0.5 && c.snowed < 0.8', 'pilot', 30);
await shot('s12-shaking-off-the-snow', 150);
st = await state();
assert.ok(st.shed > 0, 'the snow is coming off it');
await drive('c.snowed <= 0.31', 'pilot', 30);
assert.ok((await state()).snowed > 0.25, 'down to what lies in the corners, and no further');

// Over the ridge on the pilot: the rock band across the track, driven round close by the couloir; then the steep
// with the blade up, and with it down.
st = await state();
const band = st.windfalls.find((w) => w.leg === 'down');
assert.ok(band, 'something lies across the way down');
assert.equal(band.kind, 'rocks', 'on the ridge it is a band of rock, not a tree');
await drive('c.windfalls.some((w) => w.kind === "rocks" && w.seen)', 'pilot');
assert.match((await page.textContent('body')) ?? '', /Rock across the (ridge )?track/i, 'the rock band is called out on the way down');
await shot('s12a-rock-band-on-the-ridge', 1500);
assert.equal(await page.evaluate(() => { const i = window.__powderhoundsFixture.currentInteraction(); return i?.id === 'cat-saw' && i.ok; }), false, 'no saw is offered at the rock');
await drive('c.windfalls.some((w) => w.kind === "rocks" && w.round)', 'pilot', 120);
await shot('s12b-round-the-rock-band', 900);
assert.ok((await state()).windfalls.some((w) => w.kind === 'rocks' && w.round), 'the rock band is driven round');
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

// --- two small cliff bands across the fall line in the lower timber: round them slowly through the trees -----------
st = await state();
const cliffs = st.windfalls.filter((w) => w.kind === 'cliff');
assert.equal(cliffs.length, 2, 'two cliff bands in the timber');
await drive('c.windfalls.some((w) => w.kind === "cliff" && w.seen)', 'pilot');
await shot('s15a-cliff-band-in-the-timber', 1200);
assert.match((await page.textContent('body')) ?? '', /Cliff band/, 'the band is called out');
await drive('c.tight', 'pilot', 60);
st = await state();
assert.ok(st.tight && st.speed < 85 * 0.42 + 2, `slow in among the trees (${st.speed})`);
await drive('c.windfalls.some((w) => w.kind === "cliff" && w.round)', 'pilot', 120);
await shot('s15b-round-through-the-trees', 600);
// A pine down across the gap round the second: Tomas out with the saw, on a camera of its own, and into rounds.
await drive('(() => { const i = sim.currentInteraction(); return i && i.id === "cat-saw" && i.ok; })()', 'pilot');
await shot('s15c-pine-across-the-gap', 1500);
await page.keyboard.press('KeyE');
await until(() => !!window.__powderhoundsFixture.hd.cat.saw);
await drive('c.saw && c.saw.at !== null && c.saw.t > 1', 'pilot', 90);
await shot('s15d-tomas-sawing-the-pine', 300);
assert.ok((await state()).mode === 'foot', 'Tomas is out with the saw');
await drive('c.windfalls.some((w) => w.lane !== undefined && w.cleared)', 'pilot', 120);
await shot('s15e-the-pine-in-rounds', 400);
await drive('!c.saw', 'pilot', 120);
await drive('c.windfalls.some((w) => w.lane !== undefined && w.rounds.some((r) => r.hit))', 'pilot', 40);
await shot('s15f-the-blade-through-the-rounds', 200);
await drive('c.windfalls.filter((w) => w.kind === "cliff").every((w) => w.round)', 'pilot', 200);
st = await state();
const pine = st.windfalls.find((w) => w.lane);
assert.ok(pine && pine.cleared && pine.rounds > 0, 'the pine across the gap is in rounds');
assert.ok(st.windfalls.filter((w) => w.kind === 'cliff').every((w) => w.round), 'both bands gone round');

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
assert.match(debrief, /Fallen trees/);
assert.match(debrief, /The rock band/);
assert.match(debrief, /Driven round by the couloir/);
assert.match(debrief, /Cliff bands/);
assert.match(debrief, /2 gone round through the trees/);
assert.match(debrief, /In the snowcat/);
assert.doesNotMatch(debrief, /Flown out/);
st = await state();
assert.deepEqual(errors, [], `no page errors: ${errors.join(' | ')}`);
console.log(`snowcat night ok: up ${Math.round(st.up)} s, down ${Math.round(st.down)} s, saved ${st.saved}, drifts ${st.cut}/${st.drifts}, wallowed ${st.wallowed}, runaways ${st.runaways}`);
await browser.close();
