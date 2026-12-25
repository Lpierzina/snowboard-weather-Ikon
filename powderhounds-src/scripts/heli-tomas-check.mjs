// Browser check for KEEP UP WITH TOMAS, on the live game through the dev fixture. The scenario button on the board,
// the helipad with Tomas already checked in, the flight to his drop-in, then the Lead after him down his line with the
// stick, the brake and A (the driver the sim tests use), the goggles in First-Person with his jumps, the pillows and
// what is in the line marked on them, the hero camera on a trick off one of his jumps, a turn as Moxie on the way,
// the copter, Moxie's twenty at the foot (handed to the player behind her, the briefing, her three cameras, the hunt,
// the run to the door), the lap screen, one more lap offered, and the day's debrief. `--captures DIR` saves a
// screenshot of each.
//   node scripts/heli-tomas-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
const devUrl = arg('url', null);
/** Moxie's job at the foot of each lap (TOMAS_HUNT.goal in src/sim/heli-tomas.ts). */
const GOAL = 15;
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
const fixture = (fn) => page.evaluate(fn);
const text = (sel) => page.evaluate((s) => document.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim() ?? '', sel);
const shot = async (name) => {
  if (!captures) return;
  await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  await page.screenshot({ path: join(captures, `${name}.jpg`), type: 'jpeg', quality: 80 });
};
const skipLegs = async (to) => {
  for (let i = 0; i < 200; i++) {
    const stage = await fixture(() => { const sim = window.__powderhoundsFixture; sim.dismissExplanation(); if (!sim.checkSkip()) sim.skipFlight(); return sim.hd.stage; });
    if (stage === to) return;
    await page.waitForTimeout(1000);
  }
  assert.fail(`never reached ${to}`);
};

// The board: Keep Up with Tomas is one of its scenarios.
await page.locator('#start-patrol').click();
await page.locator('.seed[data-seed="HELI-DROP-TOMAS"]').click();
await until(() => window.__powderhounds.view === 'field' && !!document.querySelector('.heli'));
await page.waitForTimeout(3000);
await fixture(() => { const s = window.__powderhoundsFixture; for (let i = 0; i < 5; i++) s.dismissExplanation(); });
await page.keyboard.press('Escape').catch(() => {});
await page.waitForTimeout(1500);
const pad = await fixture(() => { const hd = window.__powderhoundsFixture.hd; return { tomasDay: hd.tomasDay, guests: hd.guests.map((g) => [g.name, g.met]) }; });
assert.deepEqual(pad, { tomasDay: true, guests: [['Tomas', true]] });
assert.match(await text('[data-heli-step]'), /Walk to the helicopter/);
assert.match(await text('.heli__checklist'), /Checked by Tomas himself/);
await shot('t01-helipad');

// Moxie readied, the briefing, aboard; the flight to the summit skipped as the HUD's button skips it.
const boarded = await fixture(() => {
  const sim = window.__powderhoundsFixture; const s = sim.state; const hd = sim.hd;
  s.player.pos = { x: s.moxie.pos.x + 10, y: s.moxie.pos.y };
  const m = sim.readyMoxie(); sim.dismissExplanation();
  s.player.pos = { x: hd.heli.pos.x - 60, y: hd.heli.pos.y + 30 };
  const b = sim.takeBriefing(); sim.dismissExplanation();
  const r = sim.board(); sim.dismissExplanation();
  return [m.ok, b.ok, r.ok];
});
assert.deepEqual(boarded, [true, true, true]);
await page.waitForTimeout(2000);
assert.match(await text('[data-heli-step]'), /Tomas picks the line today/);
// The flight out is flown, not skipped, as far as the other mountain: the helicopter flies into a snow flurry, the
// picture changes mountain inside the whiteout, and it clears over the Wild Mountain. The first run is lit as morning.
const veil = () => page.evaluate(() => { const c = document.querySelector('canvas.flurry'); return !!c && c.style.display !== 'none'; });
assert.equal(await veil(), false, 'no flurry on the pad');
await until(() => { const a = window.__powderhoundsFixture.crossingAhead(); window.__powderhoundsFixture.dismissExplanation(); return a !== null && a < 330; });
assert.equal(await veil(), true, 'the flurry builds before the crossing');
await shot('t01b-flurry');
await until(() => window.__powderhoundsFixture.hd.heli.region === 'wild');
assert.equal(await veil(), true, 'and is still over the picture as the Wild Mountain comes in');
await shot('t01c-flurry-clearing');
await until(() => { const c = document.querySelector('canvas.flurry'); return !!c && c.style.display === 'none'; });
const morning = await page.evaluate(() => window.__powderhounds.fieldPerformance?.chase ?? null);
assert.ok(morning && morning.morning > 0.9 && morning.noon < 0.1, `the first run is lit as morning: ${JSON.stringify(morning && [morning.morning, morning.noon])}`);
await shot('t01d-over-the-wild');
await skipLegs('descent');
await page.waitForTimeout(500);
assert.ok(await page.locator('.heli__keepup').isVisible(), 'the keep-up block is on the panel');
assert.equal(await page.locator('.heli [data-cmd="order"]').count(), 0, 'no group orders on a Tomas day');
await shot('t02-drop-in');

// The Lead after him: a driver that sets the stick before each step, as the sim tests do, and stays on his tail.
await fixture(() => {
  const sim = window.__powderhoundsFixture;
  const step = sim.step.bind(sim);
  const along = (line, p) => { let best = { d: Infinity, a: 0 }; let acc = 0; for (let i = 0; i < line.length - 1; i++) { const a = line[i], b = line[i + 1]; const dx = b.x - a.x, dy = b.y - a.y; const L = Math.hypot(dx, dy); const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (L * L))); const d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y); if (d < best.d) best = { d, a: acc + L * t }; acc += L; } return best.a; };
  const at = (line, s) => { let acc = 0; for (let i = 0; i < line.length - 1; i++) { const a = line[i], b = line[i + 1]; const L = Math.hypot(b.x - a.x, b.y - a.y); if (acc + L >= s) { const t = (s - acc) / L; return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; } acc += L; } return line[line.length - 1]; };
  window.__trickHeld = null;
  sim.step = (dt) => {
    // Held still on the Lead's first trick, mid-trick, for its picture; let go again once it is taken.
    if (window.__trickHeld === 'hold') return;
    const hd = sim.hd; const s = sim.state;
    if (hd.stage === 'descent' && s.control.owner === 'lead') {
      const line = sim.tomasLine.line;
      const me = along(line, s.player.pos);
      const him = along(line, hd.guests[0].pos);
      const end = me > 9000 ? hd.heli.pos : at(line, me + 200);
      const dx = end.x - s.player.pos.x, dy = end.y - s.player.pos.y; const L = Math.hypot(dx, dy) || 1;
      const limit = hd.tomas?.tomasAt === null && me > him - 40 ? Math.max(20, hd.guests[0].speed - 5) : 90;
      sim.setMoveInput({ x: dx / L, y: dy / L });
      sim.setBrake((s.player.ride?.speed ?? 0) > limit || Math.hypot(hd.heli.pos.x - s.player.pos.x, hd.heli.pos.y - s.player.pos.y) < 70);
      // A as the HUD offers a trick off the jump ahead, as a player presses it coming into one.
      if (/^Jump \+ trick/.test(sim.rideAHint() ?? '') && (s.player.ride?.speed ?? 0) > 25) sim.requestRideA();
    }
    const n = Math.max(1, Math.ceil(dt / (1 / 60)));
    for (let i = 0; i < n; i++) step(dt / n);
    const tr = s.player.ride?.air ? s.player.ride.trick : null;
    if (window.__trickHeld === null && tr && tr.phase === 'execution' && tr.t > 0.05) window.__trickHeld = 'hold';
  };
});
// A at a jump is a trick off it: the Lead's first, drawn on the figure in the air, then landed and scored.
await until(() => window.__trickHeld === 'hold');
await page.waitForTimeout(600);
const held = await fixture(() => { const r = window.__powderhoundsFixture.state.player.ride; return { air: !!r?.air, trick: r?.trick?.id ?? null, view: window.__powderhounds.view }; });
assert.ok(held.air && held.trick, JSON.stringify(held));
await shot('t03a-trick');
await fixture(() => { window.__trickHeld = 'done'; });
await until(() => window.__powderhoundsFixture.hd.freeride.leadership.tricks.length >= 1);
const firstTrick = await fixture(() => window.__powderhoundsFixture.hd.freeride.leadership.tricks[0]);
assert.notEqual(firstTrick.landing, 'fall', JSON.stringify(firstTrick));
await page.waitForTimeout(1500);
assert.match(await text('.heli__keepup'), /(behind|ahead of|level with) Tomas/);
assert.match(await page.locator('.party').first().textContent(), /chasing Tomas/);
assert.match(await page.evaluate(() => document.querySelector('.minimap--wild')?.textContent ?? ''), /Tomas · \d+ m away/);
// Moxie's count on the way down, in the top bar and on the minimap: she trees what she can close by the Lead.
assert.match(await text('.hud-top .clock'), new RegExp(`Moxie on the way\\s*\\d+/${GOAL}`));
assert.match(await page.evaluate(() => document.querySelector('.minimap--wild')?.textContent ?? ''), new RegExp(`On the way · treed \\d+/${GOAL}`));
// The Lead and Tomas are solid figures in the Follow camera, as Moxie is.
const solid = await page.evaluate(() => window.__powderhounds.fieldPerformance?.chase?.figures ?? 0);
assert.ok(solid >= 1, `people are built solid in the Follow camera: ${solid}`);
await shot('t03-chasing');
await until(() => (window.__powderhoundsFixture.hd.tomas?.matched.length ?? 0) >= 1);
await page.waitForTimeout(300);
// The panel's count is the sim's: at least the one, and no more than he has had matched by now.
const shown = Number((await text('.heli__keepup')).match(/his jumps matched: (\d+) of \d+/)?.[1]);
const matchedNow = await fixture(() => window.__powderhoundsFixture.hd.tomas.matched.length);
assert.ok(shown >= 1 && shown <= matchedNow, `panel ${shown}, sim ${matchedNow}`);
await shot('t04-matched');

// First-Person through the goggles: C round to it, and what the lens marks on the way down his line.
for (let i = 0; i < 4 && (await fixture(() => window.__powderhounds.leadCamera.mode)) !== 'first'; i++) {
  await page.keyboard.press('KeyC');
  await page.waitForTimeout(400);
}
assert.equal(await fixture(() => window.__powderhounds.leadCamera.mode), 'first');
await until(() => window.__powderhounds.fieldPerformance?.chase?.eyes === 'lead', 60_000);
const marked = new Set();
let markShot = false;
for (let i = 0; i < 60 && (await fixture(() => window.__powderhoundsFixture.hd.stage)) === 'descent'; i++) {
  const lens = await fixture(() => window.__powderhounds.eyes?.lens ?? []);
  const air = await fixture(() => !!window.__powderhoundsFixture.state.player.ride?.air);
  for (const m of lens) marked.add(m.kind);
  const lip = (l) => l.some((m) => m.kind === 'pillow' || m.kind === 'jump');
  // Its picture on the snow, with the mark still on the lens once the shot is taken.
  if (!markShot && !air && lip(lens)) {
    await shot('t04b-goggles-marked');
    markShot = lip(await fixture(() => window.__powderhounds.eyes?.lens ?? []));
  }
  if (marked.size >= 2 && markShot && i > 12) break;
  await page.waitForTimeout(250);
}
console.log('goggle marks', JSON.stringify([...marked]));
assert.ok(marked.has('pillow') || marked.has('jump'), `the lens marks his jumps and the pillows: ${JSON.stringify([...marked])}`);
// And back behind the Lead.
await page.keyboard.press('KeyC');
await until(() => window.__powderhounds.leadCamera.mode !== 'first', 30_000);

// The hero camera, if a landing has been replayed by now: on screen for its picture.
if (await fixture(() => !!window.__powderhoundsFixture.hd.replay?.on)) await shot('t04c-hero-replay');

// A turn as Moxie: the AI Lead chases him meanwhile, and the panel says so.
// Not in the air: the switch waits for the Lead to land, as Tab does.
await until(() => { const sim = window.__powderhoundsFixture; if (sim.state.control.owner !== 'moxie' && !sim.characterSwitchBlock()) sim.switchCharacter(); return sim.state.control.owner === 'moxie'; }, 60_000);
await page.waitForTimeout(2500);
assert.equal(await fixture(() => window.__powderhoundsFixture.state.control.owner), 'moxie');
assert.match(await text('.heli__body'), /AI Lead chasing Tomas/);
await shot('t05-as-moxie');
await fixture(() => window.__powderhoundsFixture.switchCharacter());

await until(() => window.__powderhoundsFixture.hd.stage === 'pickup');
const lap = await fixture(() => window.__powderhoundsFixture.hd.current?.tomas);
// The hero camera: never more than three landings worth it in a row go by without one.
const replays = await fixture(() => ({ ...window.__powderhoundsFixture.hd.replays }));
console.log('replays', JSON.stringify(replays));
const onTheWay = await fixture(() => window.__powderhoundsFixture.hd.hunt?.treed ?? 0);
console.log('moxie on the way', onTheWay);
assert.ok(replays.played >= 1 || replays.landings <= 3, `a replay within every four landings worth one: ${JSON.stringify(replays)}`);
assert.ok(lap && Number.isFinite(lap.gap) && lap.jumps > 0, JSON.stringify(lap));
await page.waitForTimeout(1000);
await shot('t06-copter');

// Moxie's twenty: once the Lead has stopped, the player is Moxie, behind her, and the job is on the screen.
await until(() => { const h = window.__powderhoundsFixture.hd.hunt; return !!h?.gate && h.briefAt !== null && h.briefAt !== undefined; }, 60_000);
await page.waitForTimeout(700);
const job = await fixture(() => ({ owner: window.__powderhoundsFixture.state.control.owner, camera: window.__powderhoundsFixture.state.control.camera, eyes: window.__powderhounds.fieldPerformance?.chase?.eyes ?? null, view: window.__powderhounds.view, board: window.__powderhoundsFixture.checkBoardPickup(), squirrels: window.__powderhoundsFixture.hd.hunt.squirrels.length }));
console.log('moxie job', JSON.stringify(job));
assert.equal(job.owner, 'moxie');
assert.equal(job.camera, 'follow');
assert.equal(job.eyes, null, 'behind her, not her eyes');
assert.equal(job.view, 'field');
assert.match(job.board, new RegExp(`Moxie has treed ${GOAL}`));
assert.ok(await page.locator('.foot-brief').isVisible(), 'the briefing card is up');
const card = await text('.foot-brief');
for (const want of [new RegExp(`MOXIE’S JOB · ${GOAL} SQUIRRELS`), /Behind her/, /From above \(2-D\)/, /Her eyes/]) assert.match(card, want);
// One may already be up a tree from her run in.
assert.match(await text('.heli__body'), new RegExp(`Treed \\d+ of ${GOAL}`));
// The card sits in the clear: not over the minimap beside the panel, nor over the roster.
const boxes = await page.evaluate(() => {
  const box = (q) => { const r = document.querySelector(q)?.getBoundingClientRect(); return r ? { l: r.left, r: r.right, t: r.top, b: r.bottom } : null; };
  return { card: box('.foot-brief'), map: box('.minimap--wild'), roster: box('.hud-left') };
});
assert.ok(boxes.card && boxes.map && boxes.card.r <= boxes.map.l, `the job card clears the minimap: ${JSON.stringify(boxes)}`);
assert.ok(!boxes.roster || boxes.card.l >= boxes.roster.r, `the job card clears the roster: ${JSON.stringify(boxes)}`);
await shot('t06b-moxie-job');
// Her three cameras, V round them, as the card says: from above, her eyes, and behind her again.
assert.match(card, /From above \(2-D\): V:/);
await page.keyboard.press('KeyV');
await until(() => window.__powderhoundsFixture.state.control.camera === 'tactical', 30_000);
await page.waitForTimeout(800);
await shot('t06c-moxie-2d');
await page.keyboard.press('KeyV');
await until(() => window.__powderhounds.fieldPerformance?.chase?.eyes === 'moxie', 30_000);
await page.waitForTimeout(800);
await shot('t06d-moxie-eyes');
await page.keyboard.press('KeyV');
await until(() => window.__powderhoundsFixture.state.control.camera === 'follow' && !window.__powderhounds.fieldPerformance?.chase?.eyes, 30_000);
// The hunt: after the nearest squirrel not yet treed, sprinting, then to the copter's door once she has twenty.
await fixture(() => {
  const sim = window.__powderhoundsFixture;
  const step = sim.step.bind(sim);
  sim.step = (dt) => {
    const hd = sim.hd; const s = sim.state; const m = s.moxie;
    if (hd.stage === 'pickup' && s.control.owner === 'moxie' && hd.hunt?.gate) {
      const q = hd.hunt.over ? null : hd.hunt.squirrels.filter((x) => x.mode !== 'treed').sort((a, b) => Math.hypot(a.pos.x - m.pos.x, a.pos.y - m.pos.y) - Math.hypot(b.pos.x - m.pos.x, b.pos.y - m.pos.y))[0];
      const to = q ? q.pos : hd.heli.pos;
      const dx = to.x - m.pos.x, dy = to.y - m.pos.y; const L = Math.hypot(dx, dy) || 1;
      sim.setDogInput({ x: dx / L, y: dy / L, sprint: true });
    } else if (hd.stage !== 'pickup' && s.control.owner === 'moxie') sim.setDogInput({ x: 0, y: 0 });
    step(dt);
  };
});
// One treed at the foot, past the ones she brought down (up to ten), and the card's time (TOMAS_HUNT.brief, 12 s of
// the sim's clock) used up. Waiting for six treed was enough when she brought down four to seven; with ten it was
// already true at the hand-over, while the card was still up.
await page.waitForFunction((n) => {
  const sim = window.__powderhoundsFixture; const h = sim.hd.hunt;
  return !!h && h.treed > n && h.briefAt !== null && h.briefAt !== undefined && sim.state.clock.shift - h.briefAt > 12;
}, onTheWay, { timeout: 300_000, polling: 200 });
await page.waitForTimeout(300);
assert.match(await text('.heli__body'), new RegExp(`Treed \\d+ of ${GOAL}`));
// The card has gone; the job is a line in the panel, and the panel ends above Moxie's card.
assert.equal(await page.locator('.foot-brief').count(), 0);
assert.match(await text('[data-foot-brief]'), new RegExp(`Moxie’s job: ${GOAL} up trees for the next ride\\. V: behind her, from above \\(2-D\\), her eyes\\.`));
const stack = await page.evaluate(() => ({ panel: document.querySelector('section.heli')?.getBoundingClientRect().bottom, dog: document.querySelector('.mox')?.getBoundingClientRect().top }));
assert.ok(stack.panel && stack.dog && stack.panel <= stack.dog + 1, `the panel ends above Moxie's card: ${JSON.stringify(stack)}`);
await shot('t06e-moxie-hunting');
await until(() => window.__powderhoundsFixture.hd.stage === 'complete', 400_000);
const foot = await fixture(() => window.__powderhoundsFixture.hd.runs.at(-1)?.foot);
console.log('moxie at the foot', JSON.stringify(foot));
assert.ok(foot && foot.treed >= GOAL, JSON.stringify(foot));
await page.waitForTimeout(1000);
assert.match(await text('.heli__complete h2'), /^(YOU KEPT UP WITH TOMAS!|YOU BEAT TOMAS DOWN!|TOMAS BY \d+\.\d SECONDS)$/);
assert.match(await text('.heli__complete'), /His jumps matched/);
assert.match(await text('.heli__complete'), /Moxie at the pickup\s*\d+ treed in \d+:\d\d/);
await shot('t07-lap-complete');
await until(() => window.__powderhoundsFixture.continueFromCompletion().ok);
await page.waitForTimeout(500);
assert.match(await text('.heli__bonus'), /ONE MORE LAP WITH TOMAS\?/);
await shot('t08-one-more-lap');
// With the first run done the day has turned to a bright clear midday.
await until(() => (window.__powderhounds.fieldPerformance?.chase?.noon ?? 0) > 0.9, 60_000);
const noon = await page.evaluate(() => window.__powderhounds.fieldPerformance.chase);
assert.ok(noon.morning < 0.1, `midday after the first run: ${JSON.stringify([noon.morning, noon.noon])}`);
await shot('t08b-midday');

// Home from here, for the debrief.
await fixture(() => window.__powderhoundsFixture.declineBonus());
await skipLegs('results');
await until(() => !!document.querySelector('.debrief--heli'));
await page.waitForTimeout(800);
assert.match(await text('.debrief--heli'), /KEEP UP WITH TOMAS — THE DAY/);
assert.match(await text('.debrief--heli'), /Laps kept up/);
await shot('t09-debrief');

assert.deepEqual(errors, []);
console.log('lap', JSON.stringify(lap));
console.log('heli-tomas-check: ok');
await browser.close();
