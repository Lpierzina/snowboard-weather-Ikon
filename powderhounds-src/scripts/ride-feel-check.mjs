// Browser check for the feel of a run on skis, on the live game through the dev fixture: on the Wild Mountain (Keep Up
// with Tomas), flat out, the follow camera comes in close and the snow streams past; on Titan Mountain a big landing
// comes back as a hero replay from its own angle, with the whole day held still under it, and a crash at speed is a
// tumble down the snow that is replayed too. `--captures DIR` saves a screenshot of each.
//   node scripts/ride-feel-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
const devUrl = arg('url', null);
assert.ok(devUrl, 'Pass --url for the local Vite server (the runs are driven through the dev fixture)');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? (CHROME.startsWith('/usr/local') ? '/opt/pw-browsers/chromium' : CHROME),
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const errors = [];
if (captures) await mkdir(captures, { recursive: true });

async function open(seed) {
  const page = await context.newPage();
  page.setDefaultTimeout(300_000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.routeWebSocket('**', () => {});
  const url = new URL(devUrl);
  url.searchParams.set('fixture', 'moxie');
  await page.goto(url.href);
  await page.locator('#start-patrol').click();
  await page.locator(`.seed[data-seed="${seed}"]`).click();
  await page.waitForFunction(() => window.__powderhounds.view === 'field' && !!document.querySelector('.heli'), null, { timeout: 300_000, polling: 200 });
  return page;
}
const tools = (page) => ({
  until: (fn, timeout = 300_000) => page.waitForFunction(fn, null, { timeout, polling: 50 }),
  fixture: (fn, a) => page.evaluate(fn, a),
  shot: async (name) => {
    if (!captures) return;
    await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
    await page.screenshot({ path: join(captures, `${name}.jpg`), type: 'jpeg', quality: 82 });
  },
});

/**
 * The Lead's driver, put round the sim's step: down Tomas's line, tucked, A at each jump, braking only for the bottom.
 * `window.__held` stops the day for a picture.
 */
const DRIVE = () => {
  const sim = window.__powderhoundsFixture;
  const step = sim.step.bind(sim);
  const along = (l, p) => { let best = { d: Infinity, a: 0 }; let acc = 0; for (let i = 0; i < l.length - 1; i++) { const a = l[i], b = l[i + 1]; const dx = b.x - a.x, dy = b.y - a.y; const L = Math.hypot(dx, dy); const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (L * L))); const d = Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y); if (d < best.d) best = { d, a: acc + L * t }; acc += L; } return best.a; };
  const at = (l, s) => { let acc = 0; for (let i = 0; i < l.length - 1; i++) { const a = l[i], b = l[i + 1]; const L = Math.hypot(b.x - a.x, b.y - a.y); if (acc + L >= s) { const t = (s - acc) / L; return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; } acc += L; } return l[l.length - 1]; };
  const length = (l) => { let acc = 0; for (let i = 0; i < l.length - 1; i++) acc += Math.hypot(l[i + 1].x - l[i].x, l[i + 1].y - l[i].y); return acc; };
  window.__held = false;
  window.__drive = true;
  sim.step = (dt) => {
    if (window.__held) return;
    const hd = sim.hd; const s = sim.state;
    if (window.__drive === true && hd.stage === 'descent' && s.control.owner === 'lead' && sim.tomasLine?.line) {
      const l = sim.tomasLine.line;
      const me = along(l, s.player.pos);
      const end = me > length(l) - 160 ? l[l.length - 1] : at(l, me + 200);
      const dx = end.x - s.player.pos.x, dy = end.y - s.player.pos.y; const L = Math.hypot(dx, dy) || 1;
      const brake = (s.player.ride?.speed ?? 0) > 205 || L < 60;
      sim.setMoveInput({ x: dx / L, y: dy / L }, { carve: null, tuck: brake ? 0 : 1 });
      sim.setBrake(brake);
      if (/^Jump \+ trick/.test(sim.rideAHint() ?? '') && (s.player.ride?.speed ?? 0) > 25) sim.requestRideA();
    }
    // Straight down the hill, flat out, into whatever is there.
    if (window.__drive === 'down') {
      sim.setMoveInput({ x: 0, y: 1 }, { carve: null, tuck: 1 });
      sim.setBrake(false);
    }
    const n = Math.max(1, Math.ceil(dt / (1 / 60)));
    for (let i = 0; i < n; i++) step(dt / n);
  };
};

// ---- The Wild Mountain, Keep Up with Tomas: flat out, the camera in close and the snow streaming past. ----
{
  const page = await open('HELI-DROP-TOMAS');
  const { until, fixture, shot } = tools(page);
  await page.waitForTimeout(2500);
  await fixture(() => {
    const sim = window.__powderhoundsFixture; const s = sim.state; const hd = sim.hd;
    for (let i = 0; i < 5; i++) sim.dismissExplanation();
    s.player.pos = { x: s.moxie.pos.x + 10, y: s.moxie.pos.y };
    sim.readyMoxie(); sim.dismissExplanation();
    s.player.pos = { x: hd.heli.pos.x - 60, y: hd.heli.pos.y + 30 };
    sim.takeBriefing(); sim.dismissExplanation();
    sim.board(); sim.dismissExplanation();
  });
  for (let i = 0; i < 200; i++) {
    const stage = await fixture(() => { const sim = window.__powderhoundsFixture; sim.dismissExplanation(); if (!sim.checkSkip()) sim.skipFlight(); return sim.hd.stage; });
    if (stage === 'descent') break;
    await page.waitForTimeout(800);
  }
  await fixture(DRIVE);
  // Flat out on the follow camera behind the Lead.
  await until(() => {
    const r = window.__powderhoundsFixture.state.player.ride;
    const c = window.__powderhounds.fieldPerformance?.chase;
    return !!r && !r.air && r.speed > 150 && c?.active && c.subject === 'lead' && c.close > 0.5;
  }, 240_000);
  await fixture(() => { window.__held = true; });
  await page.waitForTimeout(700);
  const fast = await fixture(() => { const f = window.__powderhounds.fieldPerformance; return { speed: window.__powderhoundsFixture.state.player.ride.speed, close: f.chase.close, boom: f.chase.boom, snow: f.speedSnow, spray: f.spray, region: window.__powderhoundsFixture.hd.heli.region }; });
  assert.equal(fast.region, 'wild');
  assert.ok(fast.close > 0.5, `in close at speed: ${JSON.stringify(fast)}`);
  assert.ok(fast.snow.shown > 0.3 && fast.snow.streaks > 10, `the snow streams past: ${JSON.stringify(fast)}`);
  await shot('rf01-wild-flat-out');
  console.log(JSON.stringify({ wild: fast }));
  await page.close();
}

// ---- Titan Mountain: a hero replay of a big landing, then a tumble at speed and its replay. ----
{
  const page = await open('HELI-DROP-TITAN');
  const { until, fixture, shot } = tools(page);
  await fixture(() => window.__powderhoundsFixture.skipTitanScene());
  await until(() => !!window.__powderhoundsFixture.hd.titan?.board, 120_000);
  const chosen = await fixture(() => window.__powderhoundsFixture.chooseTitanPad('west-shoulder-lz'));
  assert.ok(chosen.ok, JSON.stringify(chosen));
  await until(() => window.__powderhoundsFixture.hd.stage === 'descent' && window.__powderhoundsFixture.hd.titan?.scene?.id === 'reveal');
  await fixture(() => window.__powderhoundsFixture.skipTitanScene());
  await until(() => !window.__powderhoundsFixture.hd.titan?.scene);
  // The next landing worth a replay is replayed: the dice for it are found through the rules' own module.
  await fixture(async () => {
    const rules = await import('/powderhounds/src/sim/replay-rules.ts');
    const sim = window.__powderhoundsFixture;
    let n = sim.hd.replays.landings;
    while (!rules.heroRoll(sim.scenario.seed, n).replay) n++;
    sim.hd.replays.landings = n;
  });
  await fixture(DRIVE);
  await until(() => window.__powderhoundsFixture.hd.replay?.on === true, 240_000);
  // Held: the clock does not move while it plays, and the picture is the replay's own camera, framed as one.
  const shift = await fixture(() => window.__powderhoundsFixture.state.clock.shift);
  await until(() => { const r = window.__powderhounds.fieldPerformance?.replay; return !!r && r.t > r.length * 0.45; }, 20_000);
  await fixture(() => { window.__held = true; });
  await page.waitForTimeout(600);
  const hero = await fixture(() => {
    const f = window.__powderhounds.fieldPerformance;
    const tag = document.querySelector('.replay-frame');
    return { replay: f.replay, subject: f.chase?.subject, active: f.chase?.active, cue: window.__powderhoundsFixture.hd.replay, shift: window.__powderhoundsFixture.state.clock.shift, tag: tag && !tag.hidden ? tag.textContent : null };
  });
  assert.equal(hero.subject, 'replay', JSON.stringify(hero));
  assert.equal(hero.replay.kind, 'jump');
  assert.equal(hero.shift, shift, 'the day is held while the replay plays');
  assert.match(hero.tag ?? '', /Replay/);
  // A frame a sample: a few seconds of it, however slowly the software renderer here draws.
  assert.ok(hero.replay.tape > 20, `there is a tape to cut it from: ${hero.replay.tape}`);
  await shot('rf02-hero-replay');
  console.log(JSON.stringify({ hero: { what: hero.cue.what, shot: hero.replay.shot, length: hero.replay.length } }));
  await fixture(() => { window.__held = false; });
  // Then straight back to the run behind the Lead, the clock going again.
  await until(() => !window.__powderhoundsFixture.hd.replay && window.__powderhounds.fieldPerformance?.chase?.subject === 'lead', 20_000);
  await page.waitForTimeout(500);
  assert.ok(await fixture(() => window.__powderhoundsFixture.state.clock.shift) > shift);
  assert.equal(await fixture(() => document.querySelector('.replay-frame')?.hidden), true);

  // A crash at speed: flat out into a trunk in the timber, with dice that make it a tumble.
  await fixture(async () => {
    const rules = await import('/powderhounds/src/sim/replay-rules.ts');
    const obstacles = await import('/powderhounds/src/sim/obstacles.ts');
    const region = await import('/powderhounds/src/sim/region.ts');
    const titan = await import('/powderhounds/src/sim/titan-mountain.ts');
    const hazards = await import('/powderhounds/src/sim/wild-hazards.ts');
    const sim = window.__powderhoundsFixture;
    const s = sim.state;
    let n = sim.hd.replays.crashes;
    while (!rules.tumbleRoll(sim.scenario.seed, n).tumble) n++;
    sim.hd.replays.crashes = n;
    const p = s.player.pos;
    const tree = region.withRegion(titan.TITAN_TERRAIN, () => obstacles.allObstacles()
      .filter((o) => o.kind === 'tree' && o.pos.y > p.y + 300 && o.pos.y < p.y + 3000)
      .find((o) => {
        const from = { x: o.pos.x, y: o.pos.y - 70 };
        return obstacles.clearAt(from) && obstacles.clearAt({ x: o.pos.x, y: o.pos.y - 35 }) && !hazards.lethalCliffAt(from) && [40, 80].every((d) => obstacles.clearAt({ x: o.pos.x + 24, y: o.pos.y + d }));
      }));
    window.__drive = 'down';
    const from = { x: tree.pos.x, y: tree.pos.y - 70 };
    s.player.pos = { ...from };
    const r = s.player.ride;
    r.pos = { ...from }; r.heading = Math.PI / 2; r.speed = 175; r.air = null;
  });
  await until(() => { const t = window.__powderhoundsFixture.hd.tumble; return !!t && t.t > 0.35; }, 20_000);
  await fixture(() => { window.__held = true; });
  await page.waitForTimeout(700);
  const live = await fixture(() => ({ tumble: window.__powderhoundsFixture.hd.tumble, drawn: window.__powderhounds.fieldPerformance.tumble, spray: window.__powderhounds.fieldPerformance.spray, cue: window.__powderhoundsFixture.hd.replay }));
  assert.ok(live.drawn && Math.abs(live.drawn.turn) > 0.5, `the Lead is drawn going over: ${JSON.stringify(live)}`);
  assert.equal(live.cue?.kind, 'crash');
  await shot('rf03-tumble');
  console.log(JSON.stringify({ tumble: { kind: live.tumble.kind, speed: Math.round(live.tumble.speed), spray: live.spray, what: live.cue.what } }));
  await fixture(() => { window.__held = false; });
  await until(() => { const r = window.__powderhounds.fieldPerformance?.replay; return !!r && r.kind === 'crash' && r.t > r.length * 0.4; }, 20_000);
  await fixture(() => { window.__held = true; });
  await page.waitForTimeout(600);
  const crash = await fixture(() => { const f = window.__powderhounds.fieldPerformance; return { replay: f.replay, subject: f.chase?.subject, drawn: f.tumble, tag: document.querySelector('.replay-frame')?.textContent ?? '' }; });
  assert.equal(crash.subject, 'replay');
  assert.ok(crash.replay.length > 2.9 && crash.replay.length < 3.4, `about three seconds: ${crash.replay.length}`);
  assert.match(crash.tag, /km\/h/);
  await shot('rf04-crash-replay');
  console.log(JSON.stringify({ crashReplay: { shot: crash.replay.shot, length: crash.replay.length, drawn: crash.drawn } }));
  await fixture(() => { window.__held = false; });
  await until(() => !window.__powderhoundsFixture.hd.replay && !window.__powderhoundsFixture.hd.tumble, 20_000);
  await until(() => window.__powderhoundsFixture.state.player.ride?.down === 0, 20_000);
  await page.close();
}

assert.deepEqual(errors, [], `no page errors: ${errors.join(' | ')}`);
await browser.close();
console.log('ride feel check: ok');
