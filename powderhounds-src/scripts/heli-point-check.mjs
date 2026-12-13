// Browser check for MOXIE TAKES POINT, on the live game through the dev fixture. The scenario button on the board,
// the call-out at the helipad with the player as Moxie, Load up, the air search along the tree line with nothing on
// the snow until the slide is near enough to pick out, her bark, the landing beside the debris, then the rescue: her
// nose and ears on the scent ring, a find, the Lead and Tomas digging at her mark, a sled towed to the landing site,
// the aircraft lifting one at a time, a turn as the Lead, the storm closing in, the last lift, the bonus round in the
// timber under the slide (squirrels, until the party goes home), the rescue's screen and the debrief. In the follow
// camera her flags, whoever is dug out and the snow out of each hole are solid, and the mountain's painted trees
// are left out of it. Then the same call-out played again, where the slide is somewhere else, with Moxie left sitting:
// the ten minutes run out and the search is called off. `--captures DIR` saves a picture of each.
//   node scripts/heli-point-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
// `--stop-after NAME` ends the check once that picture is taken, for looking at one step of it.
const stopAfter = arg('stop-after', null);
// `--play N` is which play of the rescue this device is on: the slide is somewhere else for each.
const play = Number(arg('play', '0'));
const devUrl = arg('url', null);
assert.ok(devUrl, 'Pass --url for the local Vite server (the run is driven through the dev fixture)');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? (CHROME.startsWith('/usr/local') ? '/opt/pw-browsers/chromium' : CHROME),
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
// The count of plays is kept on the device: set before the game reads it, so the check always gets the same slide.
await context.addInitScript((n) => { if (!sessionStorage.getItem('point-check')) { sessionStorage.setItem('point-check', '1'); localStorage.setItem('powderhounds.heliDrop.pointPlays', String(n)); } }, play);
const page = await context.newPage();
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
  if (stopAfter === name) {
    console.log(`stopped after ${name}`);
    await browser.close();
    process.exit(0);
  }
};
const perf = () => page.evaluate(() => { const p = window.__powderhounds.fieldPerformance; return { chase: p.chase && { active: p.chase.active, subject: p.chase.subject }, point: p.point, hunt: p.hunt, follow: p.follow }; });
const rescue = () => fixture(() => {
  const sim = window.__powderhoundsFixture; const p = sim.hd.point; const s = sim.state;
  return {
    stage: sim.hd.stage, phase: p.phase, seconds: p.seconds, left: p.left, k: p.storm.k, spotted: p.spotted, inSight: p.inSight, spottedBy: p.spottedBy, saved: p.saved, calledOff: p.calledOff,
    owner: s.control.owner, site: p.site.index, where: p.site.where, toe: p.site.toe, lift: p.lift.phase, flown: p.lift.flown,
    victims: p.victims.map((v) => ({ name: v.name, signal: v.signal, status: v.status, pos: v.pos, foundAt: v.foundAt })),
    lead: p.rescuers.lead.task, tomas: p.rescuers.tomas.task, sense: p.sense, weather: { ...s.weather },
  };
});

/** The board, the scenario's button, and the call-out at the pad. */
const openScenario = async () => {
  await page.locator('#start-patrol').click();
  assert.match(await page.locator('.seed[data-seed="HELI-DROP-POINT"]').textContent(), /Moxie Takes Point/);
  await page.locator('.seed[data-seed="HELI-DROP-POINT"]').click();
  await until(() => window.__powderhounds.view === 'field' && !!document.querySelector('.heli'));
  await page.waitForTimeout(3000);
  await fixture(() => { const s = window.__powderhoundsFixture; for (let i = 0; i < 5; i++) s.dismissExplanation(); });
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(1500);
};

/**
 * The hands on the controls. As Moxie: across the debris row by row at a run, nose down along a scent once she has
 * one, toward a whistle or a shout when that is all she has, a press of Investigate right over someone, and to the
 * holes to help dig once all four are marked. As the Lead: to the nearest of her marks nobody has, stand to dig and
 * pack, walk the sled to the landing site. `__bot = 'idle'` leaves Moxie sitting where she is.
 */
const installBot = () => fixture(async () => {
  const { pointer } = await import('/powderhounds/src/sim/point-rescue.ts');
  const sim = window.__powderhoundsFixture;
  if (sim.__botted) return;
  sim.__botted = true;
  const step = sim.step.bind(sim);
  const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const unit = (a, b) => { const L = D(a, b) || 1; return { x: (b.x - a.x) / L, y: (b.y - a.y) / L }; };
  let cast = 0, tick = 0;
  window.__hold = null;
  window.__want = null;
  window.__bot = 'moxie';
  window.__bark = false;
  const drive = () => {
    const hd = sim.hd; const s = sim.state; const p = hd.point; const m = s.moxie;
    tick++;
    if (p.phase === 'air-search') { sim.setDogInput({ x: 0, y: 0, bark: window.__bark && tick % 40 < 20 }); return; }
    if (hd.stage !== 'descent') return;
    if (s.control.owner === 'moxie') {
      if (window.__bot === 'idle') { sim.setDogInput({ x: 0, y: 0 }); return; }
      if (p.phase === 'bonus' && window.__bot !== 'home') {
        // The bonus round: after the nearest squirrel that is not up a tree yet.
        const left = hd.hunt.squirrels.filter((q) => q.mode !== 'treed').sort((a, b) => D(a.pos, m.pos) - D(b.pos, m.pos));
        const d = left.length ? unit(m.pos, left[0].pos) : { x: 0, y: 0 };
        sim.setDogInput({ x: d.x, y: d.y, sprint: true });
        return;
      }
      if (p.phase !== 'rescue') { const d = unit(m.pos, hd.heli.pos); sim.setDogInput({ x: d.x, y: d.y, sprint: p.phase === 'bonus' }); return; }
      const at = pointer(p.sense);
      let to = p.site.casts[cast % p.site.casts.length];
      if (D(m.pos, to) < 34) cast++;
      to = p.site.casts[cast % p.site.casts.length];
      if (at.toward) to = { x: m.pos.x + at.toward.x * 80, y: m.pos.y + at.toward.y * 80 };
      let under = p.sense.under && p.sense.id !== null;
      if (!p.victims.some((q) => q.status === 'buried')) {
        const holes = p.victims.filter((q) => q.status === 'found' || q.status === 'digging').sort((a, b) => D(a.hole, m.pos) - D(b.hole, m.pos));
        if (holes.length) { to = holes[0].hole; under = D(m.pos, to) < 24; }
      }
      const d = unit(m.pos, to);
      sim.setDogInput(under ? { x: 0, y: 0, focus: true, investigate: tick % 8 === 0 } : { x: d.x, y: d.y, focus: !!at.toward && at.what === 'scent', sprint: !at.toward });
    } else {
      const lead = p.rescuers.lead;
      // Standing where they are, to watch the aircraft take somebody.
      if (window.__bot === 'wait') { sim.setMoveTarget(null); return; }
      let to = p.site.lz;
      if (lead.carrying === null) {
        const open = p.victims.filter((v) => (v.status === 'found' || v.status === 'digging' || v.status === 'out') && (v.by === null || v.by === 'lead'));
        if (open.length) to = open.sort((a, b) => D(a.pos, lead.pos) - D(b.pos, lead.pos))[0].hole;
      }
      sim.setMoveTarget(D(s.player.pos, to) > 12 ? to : null);
    }
  };
  sim.step = (dt) => {
    if (window.__hold === 'hold') return;
    const n = Math.max(1, Math.ceil(dt / (1 / 60)));
    for (let i = 0; i < n; i++) {
      drive();
      step(dt / n);
      if (window.__want && window.__want(sim, pointer)) { window.__want = null; window.__hold = 'hold'; break; }
    }
  };
  // Time nobody needs to watch: the same steps, as fast as they run.
  window.__fast = (seconds, done) => {
    for (let t = 0; t < seconds; t += 1 / 30) {
      if (window.__hold === 'hold') return true;
      sim.step(1 / 30);
      if (done && done(sim)) return true;
    }
    return false;
  };
});
/** Stop the game the moment `fn(sim, pointer)` holds, for a picture of it. */
const holdWhen = async (fn, what, timeout = 300_000) => {
  await fixture((src) => { window.__hold = null; window.__want = (0, eval)(`(${src})`); }, fn.toString());
  await until(() => window.__hold === 'hold' || window.__powderhoundsFixture.hd.stage === 'complete', timeout);
  assert.notEqual(await fixture(() => window.__powderhoundsFixture.hd.stage), 'complete', `the rescue ended before there was a picture of "${what}"`);
  await page.waitForTimeout(1800);
};
const release = () => fixture(() => { window.__hold = null; });

// How the rescue goes, for whoever reads the log.
const progress = setInterval(async () => {
  const at = await page.evaluate(() => {
    const sim = window.__powderhoundsFixture; const p = sim?.hd?.point; if (!p) return null; const m = sim.state.moxie;
    return `${Math.round(p.seconds)}s ${p.phase} saved ${p.saved} ${p.victims.map((v) => v.status).join(',')} lift ${p.lift.phase} ${sim.state.control.owner} at ${Math.round(m.pos.x)},${Math.round(m.pos.y)} ${sim.hd.stage}${window.__hold ? ` [${window.__hold}]` : ''}`;
  }).catch(() => null);
  if (at) console.log(at);
}, 10_000);

// ======================================================================================
// The call-out
// ======================================================================================
await openScenario();
const pad = await fixture(() => { const sim = window.__powderhoundsFixture; const p = sim.hd.point; return { pointDay: sim.hd.pointDay, owner: sim.state.control.owner, guests: sim.hd.guests.map((g) => g.name), stage: sim.hd.stage, phase: p.phase, attempt: p.attempt, left: p.left, signals: p.victims.map((v) => v.signal).sort() }; });
assert.deepEqual(pad, { pointDay: true, owner: 'moxie', guests: ['Tomas'], stage: 'helipad', phase: 'standby', attempt: play, left: 600, signals: ['radio', 'voice', 'whistle', 'whistle'] });
assert.match(await text('[data-heli-step]'), /You are Moxie\. Run to the helicopter/);
assert.match(await text('.heli__body'), /no guide and no avalanche gear/);
assert.match(await text('.heli__body'), /only Moxie’s nose and ears can find them\. 10:00/);
assert.equal(await page.locator('[data-point-riders] .chip').count(), 4);
assert.match(await text('.tracker__head'), /Moxie Takes Point/);
assert.match(await text('.clock'), /Rescue clock ?10:00/);
await shot('p01-helipad');
await installBot();
await page.locator('.heli [data-cmd="load-up"]').click();
await until(() => window.__powderhoundsFixture.hd.stage === 'flight-out');
await page.waitForTimeout(1500);
assert.match(await text('[data-heli-step]'), /The clock starts when you are over it/);

// Over the mountain: the clock starts, Kai runs the tree line, and there is nothing on the snow to see yet.
await holdWhen((sim) => sim.hd.point.phase === 'air-search' && sim.hd.point.seconds > 4, 'the air search');
let r = await rescue();
assert.equal(r.phase, 'air-search');
assert.ok(!r.inSight && !r.spotted, 'the slide is not in sight at the start of the sweep');
assert.match(await text('[data-heli-step]'), /Find the slide!/);
assert.match(await text('.clock'), /Find the slide ?9:\d\d/);
assert.equal(await page.locator('.heli [data-cmd="spot"]').count(), 1);
assert.equal((await perf()).point.ground, false, 'no debris is drawn before it is in sight');
await shot('p02-air-search');
// A bark with nothing in sight is only a bark.
await page.locator('.heli [data-cmd="spot"]').click();
await page.waitForTimeout(400);
assert.equal((await rescue()).spotted, false);

// Near enough to pick out: the torn slope and the debris are on the snow below, and nobody has said anything yet.
await holdWhen((sim) => sim.hd.point.inSight, 'the slide in sight');
r = await rescue();
assert.ok(r.inSight && !r.spotted && r.phase === 'air-search', JSON.stringify({ inSight: r.inSight, spotted: r.spotted, phase: r.phase }));
await page.waitForTimeout(1200);
assert.equal((await perf()).point.ground, true, 'the debris is drawn once it is in sight');
await shot('p03-slide-in-sight');
await release();
await page.locator('.heli [data-cmd="spot"]').click();
await until(() => window.__powderhoundsFixture.hd.point.spotted);
r = await rescue();
assert.equal(r.spottedBy, 'moxie');
assert.equal(r.phase, 'landing');
await page.waitForTimeout(1500);
assert.match(await text('.heli__point'), /Moxie saw it first/);

// On the snow beside the toe of the debris.
await holdWhen((sim) => sim.hd.point.phase === 'rescue' && sim.hd.stage === 'descent' && sim.state.clock.shift > 0 && sim.hd.point.seconds > 0 && !sim.hd.moxieAboard, 'the landing');
await page.waitForTimeout(1500);
r = await rescue();
assert.equal(r.owner, 'moxie');
assert.ok(r.victims.every((v) => v.status === 'buried'));
assert.match(await text('.tracker__head'), /on the debris/);
assert.match(await text('.heli__point'), /Found 0 of 4 · flown out 0 of 4/);
assert.match(await text('.heli__point'), /Nose & ears:/);
assert.equal(await page.locator('.heli__victim').count(), 4);
assert.match(await text('.clock'), /Flown out 0 of 4 ?\d:\d\d/);
await shot('p04-landed');
const first = { site: r.site, toe: r.toe, victims: r.victims.map((v) => v.pos) };
const minimap = () => page.evaluate(() => document.querySelector('.minimap--wild')?.textContent?.replace(/\s+/g, ' ').trim() ?? '');
// The blown snow across the picture: how white the veil is where no flake is (the least of a grid of samples), 0..1.
const veil = () => page.evaluate(() => {
  const c = document.querySelector('canvas.flurry');
  if (!c || c.style.display === 'none') return 0;
  const g = c.getContext('2d');
  let least = 255;
  for (let i = 1; i < 6; i++) for (let j = 1; j < 6; j++) least = Math.min(least, g.getImageData(Math.floor((c.width * i) / 6), Math.floor((c.height * j) / 6), 1, 1).data[3]);
  return least / 255;
});
assert.match(await minimap(), /\d:\d\d · found 0\/4 · saved 0\/4/);
await release();

// ======================================================================================
// Moxie has point
// ======================================================================================
// Her nose has someone: the ring on the snow round her points along it. Nobody else has anything to go on.
await holdWhen((sim, pointer) => { const at = pointer(sim.hd.point.sense); return sim.state.control.owner === 'moxie' && at.what === 'scent' && !!at.toward && at.strength > 0.45 && !sim.hd.point.sense.under; }, 'a scent');
let nose = await page.evaluate(() => window.__powderhounds.scentHud);
assert.ok(nose.shown && nose.mode === 'rescue' && nose.pointing && nose.strength > 0.4, JSON.stringify(nose));
assert.match(nose.title, /scent/i);
assert.match(await text('.heli__scent'), /scent, (ahead|behind|to the)/i);
// The storm is across the picture already, and thin: she can see the whole of the debris through it.
const veilEarly = await veil();
assert.ok(veilEarly > 0.005 && veilEarly < 0.08, `a thin veil of blown snow at the start: ${veilEarly}`);
await shot('p05-on-scent');
await release();

// Right over them: she digs, and that is the mark. The Lead and Tomas come to it.
await holdWhen((sim) => sim.hd.point.victims.some((v) => v.foundAt !== null && sim.hd.point.seconds - v.foundAt > 1.2), 'the first find');
r = await rescue();
const found1 = r.victims.filter((v) => v.foundAt !== null);
assert.equal(found1.length >= 1, true);
assert.match(await text('.heli__point'), /Found [1-4] of 4/);
assert.ok((await perf()).point.flags >= 1, 'her mark is flagged on the snow');
assert.match(await minimap(), /found [1-4]\/4/);
// In the follow camera her flag is a thing stood in the snow, not a picture of one; the mountain's painted trees and
// rocks are left out of the picture (the camera stands each up itself); and nothing on the snow is drawn as a marker
// over whatever is in front of it.
let seen = await perf();
assert.ok(seen.chase?.active, 'Moxie is in the follow camera on the debris');
assert.ok(seen.point.solid >= 1, `her flag is solid in the follow camera: ${JSON.stringify(seen.point)}`);
assert.ok(seen.follow.leftOut > 0, `the painted trees and rocks are left out of the follow camera: ${JSON.stringify(seen.follow)}`);
assert.ok(seen.follow.onTop < 40, `nothing on the snow is drawn over everything: ${JSON.stringify(seen.follow)}`);
await shot('p06-found');
await release();

// A turn as the Lead: the hole she marked, dug by standing at it. The Lead cannot find anybody.
await holdWhen((sim) => { const p = sim.hd.point; const lead = p.rescuers.lead; return lead.task === 'dig' && lead.victim !== null && p.victims[lead.victim].dig > 0.2; }, 'the Lead digging');
assert.equal((await fixture(() => window.__powderhoundsFixture.switchCharacter())).ok, true);
await page.waitForTimeout(2500);
r = await rescue();
assert.equal(r.owner, 'lead');
assert.equal(r.lead, 'dig');
assert.match(await text('.heli__point'), /You cannot find them: she can/);
assert.match(await text('.heli__point'), /Digging \d+%/);
assert.match(await page.locator('.party').first().textContent(), /Digging/);
assert.equal(await fixture(() => window.__powderhoundsFixture.abilities().some((a) => a.ok)), false, 'no probe and no transceiver search: there is nothing under the snow for them to hear');
// The flag, and the two heaps of what has come out of the hole so far.
seen = await perf();
assert.ok(seen.point.solid >= 3, `the flag and the snow thrown out of the hole are solid: ${JSON.stringify(seen.point)}`);
await shot('p07-lead-digging');
await release();

// Out of the snow, packed, and on the sled behind the Lead to the landing site.
await holdWhen((sim) => { const p = sim.hd.point; const lead = p.rescuers.lead; return lead.carrying !== null && Math.hypot(lead.pos.x - p.site.lz.x, lead.pos.y - p.site.lz.y) < 260 && Math.hypot(lead.pos.x - p.victims[lead.carrying].hole.x, lead.pos.y - p.victims[lead.carrying].hole.y) > 60; }, 'the sled');
r = await rescue();
assert.equal(r.lead, 'tow');
assert.ok((await perf()).point.loaded >= 1, 'somebody is on a sled');
assert.match(await text('.heli__point'), /On the Lead’s sled/);
await shot('p08-sled');
await release();

// At the landing site the aircraft takes them, one at a time. The Lead stands and watches this one go.
await holdWhen((sim) => sim.hd.point.victims.some((v) => v.status === 'staged'), 'the landing site');
await fixture(() => { window.__bot = 'wait'; });
await holdWhen((sim) => { const l = sim.hd.point.lift; return l.phase === 'loading' && l.timer < 2.5; }, 'the lift');
r = await rescue();
assert.equal(r.lift, 'loading');
assert.match(await text('[data-point-lift]'), /Loading \w+ · one at a time/);
seen = await perf();
assert.ok(seen.point.bodies >= 1, 'whoever is waiting for the aircraft is drawn at the landing site');
assert.ok(seen.point.solid >= seen.point.bodies + seen.point.flags, `and is solid in the follow camera, like the flags: ${JSON.stringify(seen.point)}`);
await shot('p09-lift');
await fixture(() => { window.__bot = 'moxie'; });
await release();
await until(() => window.__powderhoundsFixture.hd.point.saved >= 1 || window.__powderhoundsFixture.hd.stage === 'complete');
r = await rescue();
assert.ok(r.saved >= 1);
assert.match(await text('.clock'), /Flown out [1-4] of 4/);

// The whole mountain on the map: the slide, her marks, the landing site and the aircraft.
await fixture(() => { window.__hold = 'hold'; });
await page.keyboard.press('m');
await page.waitForTimeout(2500);
await shot('p10-map');
await page.keyboard.press('m');
await page.waitForTimeout(1200);
assert.equal((await fixture(() => window.__powderhoundsFixture.switchCharacter())).ok, true);
assert.equal((await rescue()).owner, 'moxie');
await release();

// With all four marked there is nothing left for her nose: her paws are for the holes.
await holdWhen((sim) => sim.hd.point.victims.some((v) => v.status === 'digging' && v.dug.moxie && v.dug.people >= 1), 'Moxie helping to dig', 400_000);
assert.match(await fixture(() => window.__powderhoundsFixture.state.control.moxie.interaction), /Digging for \w+: \d+%/);
nose = await page.evaluate(() => window.__powderhounds.scentHud);
assert.equal(nose.title, 'Digging');
await shot('p11-moxie-digs');
await release();

// ======================================================================================
// All four aboard with weather to spare: the bonus round
// ======================================================================================
// The last of them goes down to the aid tent like the others, and until the storm shuts the mountain the timber
// under the slide is hers.
const bonus = () => fixture(() => {
  const sim = window.__powderhoundsFixture; const h = sim.hd.hunt; const p = sim.hd.point;
  return { phase: p.phase, left: p.left, seconds: p.seconds, ended: p.bonus?.ended ?? null, hunt: h && { bonus: h.bonus, over: h.over, treed: h.treed, squirrels: h.squirrels.length, kinds: [...new Set(h.squirrels.map((q) => q.kind))].length } };
});
await holdWhen((sim) => sim.hd.point.phase === 'bonus' && sim.hd.point.lift.phase === 'outbound' && sim.hd.heli.phase !== 'landed', 'the bonus round', 400_000);
let b = await bonus();
assert.equal((await rescue()).saved, 4);
assert.ok(b.hunt && b.hunt.bonus && !b.hunt.over && b.hunt.treed === 0 && b.hunt.squirrels >= 10 && b.hunt.kinds === 3, JSON.stringify(b));
assert.ok(b.left > 40, `weather to spare: ${b.left}`);
assert.match(await text('.heli__point'), /All four are out · \d:\d\d of weather left/);
assert.match(await text('[data-point-bonus]'), /Bonus Squirrels treed 0/);
assert.match(await text('.heli__point'), /run back to it to finish early/);
assert.match(await text('.clock'), /Bonus · treed 0 ?\d:\d\d/);
assert.match(await minimap(), /Bonus · \d:\d\d · treed 0 · all four out/);
await shot('p11b-bonus-start');
await release();

// Down into the trees: one up a trunk, with Moxie under it.
await holdWhen((sim) => { const h = sim.hd.hunt; const m = sim.state.moxie.pos; return !!h && h.treed >= 1 && h.squirrels.some((q) => q.mode === 'treed' && Math.hypot(q.pos.x - m.x, q.pos.y - m.y) < 110); }, 'a squirrel treed', 300_000);
b = await bonus();
assert.equal(b.phase, 'bonus');
assert.ok(b.hunt.treed >= 1, JSON.stringify(b));
assert.match(await text('[data-bonus-treed]'), /^[1-9]\d*$/);
assert.match(await text('.clock'), /Bonus · treed [1-9]/);
seen = await perf();
assert.ok(seen.hunt.squirrels >= 1, `the squirrels are drawn: ${JSON.stringify(seen.hunt)}`);
assert.ok(seen.hunt.solid >= 1, `and solid in the follow camera: ${JSON.stringify(seen.hunt)}`);
assert.ok(seen.follow.leftOut > 0 && seen.follow.onTop < 40, `in the timber, every tree is stood up once and nothing is drawn over everything: ${JSON.stringify(seen.follow)}`);
nose = await page.evaluate(() => window.__powderhounds.scentHud);
assert.equal(nose.mode, 'hunt', 'her nose is on squirrels now');
await shot('p11c-bonus-treed');
await release();

// A few more, and home once the aircraft is back on the pad: running back to it ends the round early.
await holdWhen((sim) => { const p = sim.hd.point; return p.phase !== 'bonus' || (sim.hd.hunt.treed >= 3 && p.lift.phase === 'pad' && sim.hd.heli.at === 'slide-lz' && sim.hd.heli.phase === 'landed'); }, 'three treed and the aircraft back', 300_000);
b = await bonus();
console.log('bonus', JSON.stringify(b));
assert.ok(b.hunt.treed >= 3, JSON.stringify(b));
await shot('p11d-bonus-timber');
await fixture(() => { window.__bot = 'home'; });
await release();

// The last of them aboard.
await until(() => window.__powderhoundsFixture.hd.stage === 'complete', 400_000);
await page.waitForTimeout(1500);
const run = await fixture(() => window.__powderhoundsFixture.hd.runs[0].point);
console.log('play 1', JSON.stringify({ saved: run.saved, seconds: Math.round(run.seconds), spottedAt: Math.round(run.spottedAt), by: run.spottedBy, where: run.where, bonus: run.bonus, victims: run.victims.map((v) => `${v.name} ${Math.round(v.foundAt)}/${Math.round(v.outAt)}/${Math.round(v.savedAt)}`) }));
assert.ok(run.allSaved && run.saved === 4 && !run.calledOff && run.seconds < 600 && run.spottedBy === 'moxie', JSON.stringify(run));
assert.ok(run.bonus && run.bonus.treed >= 3 && ['early', 'all', 'storm'].includes(run.bonus.ended), JSON.stringify(run.bonus));
assert.match(await text('.heli__complete h2'), /^ALL FOUR SAVED — \d:\d\d TO SPARE$/);
assert.match(await text('.heli__complete'), /Found by Moxie ?4 of 4/);
assert.match(await text('[data-point-bonus-result]'), /Bonus: squirrels treed ?\d+ in \d:\d\d/);
assert.equal(await fixture(() => window.__powderhoundsFixture.hd.hunt), null, 'the squirrels have the timber to themselves again');
assert.equal(await page.locator('.heli__rescued tbody tr[data-status="saved"]').count(), 4);
assert.match(await text('.clock'), /All four out/);
await shot('p12-all-saved');
await until(() => window.__powderhoundsFixture.continueFromCompletion().ok);
await page.waitForTimeout(800);
assert.equal(await fixture(() => window.__powderhoundsFixture.hd.stage), 'return-flight', 'no second drop on a call-out: straight home');
await fixture(() => window.__fast(400, (sim) => sim.hd.stage === 'results'));
await until(() => !!document.querySelector('.debrief--heli'));
await page.waitForTimeout(800);
assert.match(await text('.debrief--heli'), /MOXIE TAKES POINT/);
assert.match(await text('.debrief--heli'), /All four found, dug out and flown out, with \d:\d\d to spare/);
assert.match(await text('.debrief__total'), /4\/4 ?Flown out/);
assert.match(await text('.debrief--heli'), /Bonus: squirrels treed ?\d+/);
await shot('p13-debrief');

// ======================================================================================
// Played again: the slide is somewhere else, and this time the storm wins
// ======================================================================================
await page.locator('.debrief__again [data-act="restart"]').click();
await until(() => window.__powderhounds.view === 'field' && !!document.querySelector('.heli') && window.__powderhoundsFixture.hd.stage === 'helipad' && window.__powderhoundsFixture.hd.point?.phase === 'standby');
await page.waitForTimeout(1500);
await installBot();
await page.locator('.heli [data-cmd="load-up"]').click();
await fixture(() => { window.__bark = true; });
// Nobody needs to watch the flight twice: to the landing as fast as it runs, barking all the way.
await fixture(() => window.__fast(300, (sim) => sim.hd.point.phase === 'rescue'));
r = await rescue();
assert.equal(r.phase, 'rescue');
assert.notEqual(r.site, first.site, 'the slide is somewhere else');
assert.ok(Math.abs(r.toe.x - first.toe.x) > 200, `and not close to where it was: ${Math.round(first.toe.x)} then ${Math.round(r.toe.x)}`);
// She finds one, and then is left sitting: the rest is the clock and the weather.
await fixture(() => window.__fast(400, (sim) => sim.hd.point.victims.some((v) => v.foundAt !== null)));
await fixture(() => { window.__bot = 'idle'; });
await fixture(() => window.__fast(600, (sim) => sim.hd.point.seconds >= 545));
await fixture(() => { window.__hold = 'hold'; });
await page.waitForTimeout(3000);
r = await rescue();
assert.ok(r.seconds >= 545 && r.left < 60 && !r.calledOff, JSON.stringify({ seconds: r.seconds, left: r.left }));
// The last minute: the snow is at its heaviest, she can see very little and smell less.
assert.ok(r.k > 0.9 && r.weather.snowRate > 0.93 && r.weather.visibility < 0.52, JSON.stringify({ k: r.k, weather: r.weather }));
assert.match(await text('[data-point-storm]'), /Whiteout|Blizzard|can’t see|closing/i);
assert.match(await text('.clock'), /Flown out [0-4] of 4 ?0:\d\d/);
assert.equal(await page.locator('.clock.clock--warn').count(), 1);
// And it shows: the veil of blown snow is many times what it was, and still not a blank screen.
const veilLate = await veil();
assert.ok(veilLate > veilEarly * 4 && veilLate > 0.2 && veilLate < 0.5, `the veil in the last minute: ${veilLate} against ${veilEarly} at the start`);
await shot('p14-last-minute');
await release();
await holdWhen((sim) => sim.hd.point.calledOff && sim.hd.point.wrapping > 1.5, 'the call-off');
r = await rescue();
assert.ok(r.calledOff && r.phase === 'wrap-up');
assert.match(await text('.heli__point'), /Search called off/);
assert.match(await text('.clock'), /Search called off/);
await shot('p15-called-off');
await fixture(() => { window.__bot = 'moxie'; window.__hold = null; });
await fixture(() => window.__fast(200, (sim) => sim.hd.stage === 'complete'));
await until(() => window.__powderhoundsFixture.hd.stage === 'complete');
await page.waitForTimeout(1500);
const off = await fixture(() => window.__powderhoundsFixture.hd.runs[0].point);
console.log('play 2', JSON.stringify({ saved: off.saved, found: off.found, calledOff: off.calledOff, where: off.where, victims: off.victims.map((v) => `${v.name} ${v.status}`) }));
assert.ok(off.calledOff && !off.allSaved && off.saved < 4 && off.found >= 1, JSON.stringify(off));
assert.match(await text('.heli__complete h2'), /SEARCH CALLED OFF$/);
assert.ok(await page.locator('.heli__rescued tbody tr[data-status="lost"]').count() >= 1, 'whoever was not reached is on the screen as that');
await shot('p16-search-over');
await until(() => window.__powderhoundsFixture.continueFromCompletion().ok);
await fixture(() => window.__fast(400, (sim) => sim.hd.stage === 'results'));
await until(() => !!document.querySelector('.debrief--heli'));
await page.waitForTimeout(800);
assert.match(await text('.debrief--heli'), /flown out before the storm shut the mountain|called off/);
await shot('p17-debrief-called-off');

clearInterval(progress);
assert.deepEqual(errors, [], `page errors: ${errors.join(' | ')}`);
console.log('heli-point-check: ok');
await browser.close();
