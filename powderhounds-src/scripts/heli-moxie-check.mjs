// Browser check for MOXIE'S DAY OFF, on the live game through the dev fixture. The scenario button on the board, the
// helipad with the player as Moxie and nobody to check in, Load up, the flight to the summit, then the run: Moxie
// after the squirrels with the stick, sprint and nose (the bot the sim tests use, steering round the trees), the
// squirrels as solid figures close to (posed for that one picture), the trees near her solid in the Follow camera
// and a squirrel running among them, one up a tree, chirps and the darts they set off, a white one chased off a
// snowfield back to the timber, a turn as the Lead with Send
// Moxie and the flag, the map, the last minute with every squirrel out, time running out, the copter, the run's
// screen and the day's debrief. `--captures DIR` saves a picture of each.
//   node scripts/heli-moxie-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
// `--stop-after NAME` ends the check once that picture is taken, for looking at one step of it.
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
const skipLegs = async (to) => {
  for (let i = 0; i < 200; i++) {
    const stage = await fixture(() => { const sim = window.__powderhoundsFixture; sim.dismissExplanation(); if (!sim.checkSkip()) sim.skipFlight(); return sim.hd.stage; });
    if (stage === to) return;
    await page.waitForTimeout(1000);
  }
  assert.fail(`never reached ${to}`);
};
const perf = () => page.evaluate(() => { const p = window.__powderhounds.fieldPerformance; return { chase: p.chase && { active: p.chase.active, subject: p.chase.subject, trees: p.chase.trees, solid: p.chase.solidTrees, triangles: p.chase.triangles, drawMs: p.chase.drawMs }, hunt: p.hunt }; });

// The board: Moxie's Day Off is one of its scenarios.
await page.locator('#start-patrol').click();
assert.match(await page.locator('.seed[data-seed="HELI-DROP-MOXIE"]').textContent(), /Moxie’s Day Off/);
await page.locator('.seed[data-seed="HELI-DROP-MOXIE"]').click();
await until(() => window.__powderhounds.view === 'field' && !!document.querySelector('.heli'));
await page.waitForTimeout(3000);
await fixture(() => { const s = window.__powderhoundsFixture; for (let i = 0; i < 5; i++) s.dismissExplanation(); });
await page.keyboard.press('Escape').catch(() => {});
await page.waitForTimeout(1500);

// The helipad: the player is Moxie, there is nobody to check in, and the Lead is walking over.
const pad = await fixture(() => { const sim = window.__powderhoundsFixture; return { moxieDay: sim.hd.moxieDay, owner: sim.state.control.owner, guests: sim.hd.guests.length, stage: sim.hd.stage }; });
assert.deepEqual(pad, { moxieDay: true, owner: 'moxie', guests: 0, stage: 'helipad' });
assert.match(await text('[data-heli-step]'), /You are Moxie\. Run to the helicopter/);
assert.match(await text('.heli__body'), /tree 20 squirrels in 6:00/);
await shot('m01-helipad');
await page.locator('.heli [data-cmd="load-up"]').click();
await until(() => window.__powderhoundsFixture.hd.stage === 'flight-out');
await page.waitForTimeout(1500);
assert.match(await text('[data-heli-step]'), /Kai flies you both to the summit/);
await skipLegs('descent');
await page.waitForTimeout(2500);

// The bench at the summit: still Moxie, the clock running in the top bar, the run's block on the panel, her own map.
const drop = await fixture(() => { const sim = window.__powderhoundsFixture; const h = sim.hd.hunt; return { owner: sim.state.control.owner, route: sim.hd.route, squirrels: h.squirrels.length, kinds: [...new Set(h.squirrels.map((q) => q.kind))].sort(), rocks: h.rocks.length, lap: h.lap, field: h.squirrels.filter((q) => q.field).map((q) => q.kind), left: h.left, frenzy: h.frenzy }; });
assert.equal(drop.owner, 'moxie');
assert.equal(drop.route, 'timber-ghost');
assert.ok(drop.squirrels >= 40 && drop.rocks >= 10 && drop.lap === 1, JSON.stringify(drop));
assert.deepEqual(drop.kinds, ['brown', 'gray', 'white']);
// Six minutes of it, and a dozen white ones out on the snowfields as well as the ones in the timber.
assert.ok(drop.left > 350 && drop.left <= 360 && drop.frenzy === false, JSON.stringify(drop));
assert.ok(drop.field.length === 12 && drop.field.every((k) => k === 'white') && drop.squirrels >= 52, JSON.stringify(drop));
assert.match(await text('.clock'), /Treed 0 of 20 ?\d:\d\d/);
assert.ok(await page.locator('.heli__hunt').isVisible(), 'the run’s block is on the panel');
assert.match(await text('.heli__hunt'), /\d:\d\d left · Run 1 of 2/);
assert.match(await text('.heli__hunt'), /Nose:/);
assert.equal(await page.locator('.heli [data-cmd="send-moxie"]').count(), 0, 'no Send Moxie while playing her');
assert.match(await page.evaluate(() => document.querySelector('.minimap--wild')?.textContent ?? ''), /\d:\d\d · treed 0\/20 · flags \d\/5.*Lead · [\d.]+ k?m · Copter · [\d.]+ k?m/);
await shot('m02-drop');

// Moxie's stick: at the nearest squirrel she knows of, round the trees; by nose when she sees none; else down the line.
await fixture(async () => {
  const { wayAround, obstaclesIn } = await import('/powderhounds/src/sim/obstacles.ts');
  const { withRegion } = await import('/powderhounds/src/sim/region.ts');
  const { WILD_TERRAIN, WILD_ROUTES } = await import('/powderhounds/src/sim/wild-mountain.ts');
  const { closestPointOnPolyline, pointAlong } = await import('/powderhounds/src/sim/geometry.ts');
  const { known, HUNT } = await import('/powderhounds/src/sim/squirrels.ts');
  const sim = window.__powderhoundsFixture;
  const step = sim.step.bind(sim);
  const line = WILD_ROUTES['timber-ghost'].line;
  const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  window.__hold = null;
  window.__watch = null;
  let target = null, mark = { x: 0, y: 0 }, markAt = 0, detour = 0, backOut = 0, heading = { x: 0, y: 1 };
  const skip = new Map();
  // What is heard on the way: chirps, the darts they set off, and the first white one treed off a snowfield.
  // And how much of their time the ones feeding near her or the Lead spend on the move, before the last minute and in it.
  const heard = { chirps: 0, darts: 0, fieldTreed: null, calm: { out: 0, moving: 0 }, last: { out: 0, moving: 0 } };
  window.__heard = heard;
  // For the pictures. A point is in the picture when it is on the screen ahead of her, clear of the panels: measured
  // from where she is drawn, so it holds at any size of window.
  const shown = (pos, me) => { const app = window.__powderhounds; const at = app.project(pos); const m = app.project(me); return at.x > m.x * 0.55 && at.x < m.x * 1.36 && at.y > m.y * 0.24 && at.y < m.y * 0.93; };
  window.__shown = shown;
  /** In among the trees: enough of them close by that some are solid whatever the renderer's reach. */
  const inTimber = (at) => withRegion(WILD_TERRAIN, () => obstaclesIn(at.x - 220, at.y - 220, at.x + 220, at.y + 220)).filter((o) => o.kind === 'tree' && D(o.pos, at) < 220).length >= 10;
  let wanted = null, wantedAt = 0;
  const keepOff = HUNT.padReach + 110;
  window.__prefer = null;
  const age = new Map();
  const darting = new Set();
  const listen = (hunt) => {
    const st = sim.state;
    const tally = hunt.frenzy ? heard.last : heard.calm;
    for (const q of hunt.squirrels) {
      // The ones far from both of them are not stepped at all: they are nobody's to see.
      if (q.mode === 'forage' && !hunt.over && (D(q.pos, st.moxie.pos) <= HUNT.asleep || D(q.pos, st.player.pos) <= HUNT.asleep)) { tally.out++; if (q.moving) tally.moving++; }
      if (q.chirpAge < (age.get(q.id) ?? Infinity)) heard.chirps++;
      age.set(q.id, q.chirpAge);
      if (q.darting && !darting.has(q.id)) { heard.darts++; darting.add(q.id); } else if (!q.darting) darting.delete(q.id);
      if (q.field && q.mode === 'treed' && heard.fieldTreed === null) {
        heard.fieldTreed = { id: q.id, kind: q.kind, toTree: D(q.pos, q.tree.pos) };
        window.__prefer = null;
      }
    }
  };
  sim.step = (dt) => {
    if (window.__hold === 'hold') return;
    const hd = sim.hd; const s = sim.state; const hunt = hd.hunt;
    const n = Math.max(1, Math.ceil(dt / (1 / 60)));
    for (let i = 0; i < n; i++) {
      if (hunt && (hd.stage === 'descent' || hd.stage === 'pickup') && s.control.owner === 'moxie') {
        const m = s.moxie; const now = hunt.seconds;
        const watch = window.__watch;
        if (watch) {
          // Round to the side of the tree the squirrel is on, then in toward the trunk, looking up at it.
          const goal = watch.close ? watch.tree : watch.from;
          if (!watch.close && D(m.pos, watch.from) < 10) watch.close = true;
          if (watch.close && D(m.pos, watch.tree) < 46) { sim.setDogInput({ x: 0, y: 0 }); window.__hold = 'hold'; window.__watch = null; break; }
          const around = withRegion(WILD_TERRAIN, () => wayAround(m.pos, goal, 3.5));
          const L = D(around, m.pos) || 1;
          sim.setDogInput({ x: (around.x - m.pos.x) / L, y: (around.y - m.pos.y) / L });
        } else {
          if (now - markAt > 1.5) {
            // Wedged against a trunk or a fallen log: back out the way she came before going round.
            if (D(mark, m.pos) < 12 && detour <= now) { backOut = now + 1.2; detour = now + 6; if (target !== null) skip.set(target, now + 25); if (hunt.scent.id !== null) skip.set(hunt.scent.id, now + 25); target = null; }
            mark = { ...m.pos }; markAt = now;
          }
          const cur = target !== null ? hunt.squirrels[target] : null;
          // Sent after the white ones of the snowfields (for the picture of one): the nearest of them, known or not.
          const afield = window.__prefer === 'field';
          if (afield && detour <= now) {
            let best = Infinity;
            target = null;
            for (const q of hunt.squirrels) { if (!q.field || q.mode === 'treed' || (skip.get(q.id) ?? 0) > now) continue; const d = D(q.pos, m.pos); if (d < best) { best = d; target = q.id; } }
          } else if (cur && (cur.mode === 'treed' || (!known(cur) && cur.mode !== 'tunnel'))) target = null;
          if (target === null && detour <= now && !afield) {
            let best = Infinity;
            for (const q of hunt.squirrels) { if (q.mode === 'treed' || q.mode === 'climb' || q.seenByMoxie > 1 || (skip.get(q.id) ?? 0) > now || (hd.stage === 'pickup' && D(q.pos, hd.heli.pos) < keepOff)) continue; const d = D(q.pos, m.pos); if (d < best) { best = d; target = q.id; } }
          }
          const q = target !== null ? hunt.squirrels[target] : null;
          let to = q ? (q.mode === 'tunnel' ? (hunt.scent.under && hunt.scent.id === q.id ? q.pos : q.lastSeen ?? q.pos) : q.pos) : null;
          const focus = !!q && q.mode === 'tunnel' && D(m.pos, q.lastSeen ?? q.pos) < 120;
          if (!to && detour <= now && hunt.scent.toward && (skip.get(hunt.scent.id ?? -1) ?? 0) <= now) to = { x: m.pos.x + hunt.scent.toward.x * 100, y: m.pos.y + hunt.scent.toward.y * 100 };
          if (!to && detour > now) to = { x: m.pos.x + (Math.floor(detour) % 2 ? 30 : -30), y: m.pos.y + 100 };
          if (!to) to = pointAlong(line, closestPointOnPolyline(m.pos, line).along + 200);
          // This run is to see time run out: she keeps clear of the copter, where running up to the door would end it.
          if (hd.stage === 'pickup' && (D(to, hd.heli.pos) < keepOff || D(m.pos, hd.heli.pos) < keepOff)) { if (target !== null) skip.set(target, now + 25); target = null; to = pointAlong(line, Math.max(0, closestPointOnPolyline(m.pos, line).along - 400)); }
          const around = withRegion(WILD_TERRAIN, () => wayAround(m.pos, to, 3.5));
          const L = D(around, m.pos) || 1;
          const dir = backOut > now ? { x: -heading.x, y: -heading.y } : { x: (around.x - m.pos.x) / L, y: (around.y - m.pos.y) / L };
          if (backOut <= now && Math.hypot(dir.x, dir.y) > 0.5) heading = dir;
          sim.setDogInput({ x: dir.x, y: dir.y, sprint: !focus && !!q && D(m.pos, q.pos) < 160, focus: focus && backOut <= now });
        }
      }
      step(dt / n);
      if (hunt) listen(hunt);
      if (hunt && window.__hold && window.__hold !== 'hold' && !window.__watch) {
        const near = (c, r) => D(c.pos, s.moxie.pos) < r;
        if (wanted !== window.__hold) { wanted = window.__hold; wantedAt = hunt.seconds; }
        // A while without the picture it would like, it takes the one it can get.
        const patient = hunt.seconds - wantedAt < 20;
        const inShot = (c) => !patient || shown(c.pos, s.moxie.pos);
        const hit = window.__hold === 'want-run' ? hunt.squirrels.find((c) => (c.mode === 'flee' || c.mode === 'to-tree') && c.moving && near(c, 110) && D(c.pos, s.moxie.pos) > 45 && inShot(c) && inTimber(s.moxie.pos))
          : window.__hold === 'want-treed' ? hunt.squirrels.find((c) => c.mode === 'treed' && c.t > 0.6 && c.t < 3 && near(c, 90))
          : window.__hold === 'want-field' ? hunt.squirrels.find((c) => c.field && (c.mode === 'flee' || c.mode === 'to-tree') && c.moving && near(c, 110) && D(c.pos, s.moxie.pos) > 45 && inShot(c)) : null;
        if (hit && window.__hold === 'want-treed') {
          const t = hit.tree.pos;
          window.__hit = hit.id;
          window.__watch = { tree: { x: t.x, y: t.y }, from: { x: t.x + Math.cos(hit.side) * 85, y: t.y + Math.sin(hit.side) * 85 }, close: false };
        } else if (hit) { window.__hit = hit.id; window.__hold = 'hold'; break; }
      }
    }
  };
});
const hold = async (what) => {
  await fixture((w) => { window.__hold = w; }, what);
  await until(() => window.__hold === 'hold' || window.__powderhoundsFixture.hd.stage === 'complete', 240_000);
  assert.notEqual(await fixture(() => window.__powderhoundsFixture.hd.stage), 'complete', `the run ended before there was a picture of "${what}"`);
  await page.waitForTimeout(1800);
};
const release = () => fixture(() => { window.__hold = null; });

// How the run goes, every twenty seconds of it, for whoever reads the log.
const progress = setInterval(async () => {
  const at = await page.evaluate(() => { const sim = window.__powderhoundsFixture; const h = sim.hd.hunt; const m = sim.state.moxie; return h ? `${Math.round(h.seconds)}s treed ${h.treed} flags ${h.flags} ${sim.state.control.owner} at ${Math.round(m.pos.x)},${Math.round(m.pos.y)} ${sim.hd.stage}${window.__hold ? ` [${window.__hold}]` : ''}` : null; }).catch(() => null);
  if (at) console.log(at);
}, 10_000);

// The squirrels themselves, close to. This one picture is posed: with the run stopped, the seven nearest squirrels
// are set down on the open snow in front of her (sat up, running, nose down, one chirping), looked at, and put back
// where and as they were. Every one of them is a solid figure, in all three coats.
await fixture(() => { window.__hold = 'hold'; });
await page.waitForTimeout(600);
const before = (await perf()).hunt.solid;
const posed = await fixture(async () => {
  const sim = window.__powderhoundsFixture; const hunt = sim.hd.hunt; const m = sim.state.moxie;
  const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // Ahead and aside as the camera has them, which is not quite the way she faces: found from where it draws a
  // point either way of her.
  const app = window.__powderhounds;
  const me = app.project(m.pos);
  const east = app.project({ x: m.pos.x + 40, y: m.pos.y });
  const south = app.project({ x: m.pos.x, y: m.pos.y + 40 });
  const ex = east.x - me.x, sx = south.x - me.x;
  let f = { x: sx, y: -ex };
  const L = Math.hypot(f.x, f.y) || 1;
  f = { x: f.x / L, y: f.y / L };
  if (app.project({ x: m.pos.x + f.x * 40, y: m.pos.y + f.y * 40 }).y > me.y) f = { x: -f.x, y: -f.y };
  let r = { x: -f.y, y: f.x };
  if (app.project({ x: m.pos.x + r.x * 40, y: m.pos.y + r.y * 40 }).x < me.x) r = { x: -r.x, y: -r.y };
  const nearest = (kind, n) => hunt.squirrels.filter((q) => q.kind === kind && (q.mode === 'forage' || q.mode === 'alert')).sort((a, b) => D(a.pos, m.pos) - D(b.pos, m.pos)).slice(0, n);
  const [w1, w2, w3] = nearest('white', 3); const [g1, g2] = nearest('gray', 2); const [b1, b2] = nearest('brown', 2);
  const picks = [w1, w2, w3, g1, g2, b1, b2];
  window.__posed = picks.map((q) => ({ q, was: structuredClone(q) }));
  const put = (q, ahead, aside, face, how) => {
    q.pos = { x: m.pos.x + f.x * ahead + r.x * aside, y: m.pos.y + f.y * ahead + r.y * aside };
    q.facing = { x: f.x * face[0] + r.x * face[1], y: f.y * face[0] + r.y * face[1] };
    Object.assign(q, { mode: 'alert', moving: false, height: 0, chirp: 0, goal: null }, how);
  };
  // A bound, caught gathered or stretched out: the view draws it from the squirrel's own clock.
  const stride = (q, phase) => ((((phase - q.id * 0.37) % 1) + 1) % 1) / 6.5 + 2 / 6.5;
  // Beside her: a white one stretched out in a bound, a brown one sat up and chirping, a gray one sat up, a brown
  // one in the air. Ahead of her: a gray one gathered, a white one chirping, a white one with its nose down.
  put(w1, 26, -46, [0, 1], { mode: 'flee', moving: true, t: stride(w1, 0.5) });
  put(b1, 24, -24, [-0.6, 0.8], { chirp: 0.7 });
  put(g1, 24, 24, [-0.6, -0.8], {});
  put(b2, 26, 44, [0, -1], { mode: 'flee', moving: true, t: stride(b2, 0.56), height: 5 });
  put(g2, 62, -36, [0, 1], { mode: 'flee', moving: true, t: stride(g2, 0.06) });
  put(w2, 64, -13, [-0.7, 0.7], { chirp: 0.7 });
  put(w3, 62, 36, [0, -1], { mode: 'forage' });
  return picks.map((q) => ({ id: q.id, kind: q.kind }));
});
await page.waitForTimeout(2500);
const portrait = await fixture(() => ({ solid: window.__powderhounds.fieldPerformance.hunt.solid, drawn: window.__powderhounds.fieldPerformance.hunt.squirrels, onScreen: window.__posed.filter(({ q }) => { const app = window.__powderhounds; const at = app.project(q.pos); const m = app.project(window.__powderhoundsFixture.state.moxie.pos); return at.x > m.x * (at.y > m.y * 0.62 ? 0.2 : 0.47) && at.x < m.x * (at.y < m.y * 0.7 ? 1.42 : 1.68) && at.y > m.y * 0.24 && at.y < m.y; }).length, at: window.__posed.map(({ q }) => { const a = window.__powderhounds.project(q.pos); return [Math.round(a.x), Math.round(a.y)]; }), me: window.__powderhounds.project(window.__powderhoundsFixture.state.moxie.pos) }));
assert.deepEqual(posed.map((q) => q.kind), ['white', 'white', 'white', 'gray', 'gray', 'brown', 'brown']);
assert.ok(portrait.solid >= 7 && portrait.solid <= 16 && portrait.drawn >= 7, `the seven in front of her are solid figures: ${JSON.stringify(portrait)}`);
await shot('m11-squirrels');
assert.equal(portrait.onScreen, 7, `and all of them are in the picture: ${JSON.stringify(portrait)}`);
await fixture(() => { for (const { q, was } of window.__posed) Object.assign(q, was); window.__posed = null; });
await page.waitForTimeout(400);
assert.equal((await perf()).hunt.solid, before, 'put back, the summit is as it was');
await release();

// Into the timber. The trees near her are solid, and a squirrel is running from her.
await hold('want-run');
const running = await perf();
assert.ok(running.chase?.active && running.chase.subject === 'moxie', `the Follow camera is on Moxie: ${JSON.stringify(running.chase)}`);
assert.ok(running.chase.solid > 5 && running.chase.solid < running.chase.trees, `trees near her are solid, the rest cutouts: ${JSON.stringify(running.chase)}`);
assert.ok(running.hunt.squirrels > 0, `squirrels are drawn: ${JSON.stringify(running.hunt)}`);
assert.ok(running.hunt.solid > 0 && running.hunt.solid <= 16, `and the ones near her are solid figures: ${JSON.stringify(running.hunt)}`);
const quarry = await fixture(() => { const q = window.__powderhoundsFixture.hd.hunt.squirrels[window.__hit]; return { mode: q.mode, kind: q.kind }; });
assert.ok(['flee', 'to-tree'].includes(quarry.mode), JSON.stringify(quarry));
assert.match(await text('.heli__scent'), /Nose: .*(scent|Right here|Under the snow)/);
await shot('m03-running');
await release();

// Stayed on, it trees: the count goes up, and it is on a bough of that tree, on her side of it.
await hold('want-treed');
const treed = await fixture(() => { const sim = window.__powderhoundsFixture; const h = sim.hd.hunt; const q = h.squirrels[window.__hit]; return { treed: h.treed, mode: q.mode, gap: Math.hypot(q.tree.pos.x - sim.state.moxie.pos.x, q.tree.pos.y - sim.state.moxie.pos.y) }; });
assert.ok(treed.treed >= 1 && treed.mode === 'treed' && treed.gap < 60, JSON.stringify(treed));
assert.match(await text('.heli__hunt'), new RegExp(`Treed ${treed.treed} of 20`));
assert.match(await text('.clock'), new RegExp(`Treed ${treed.treed} of 20`));
await shot('m04-treed');
// Her map has it, where the tree is.
const onMap = await page.evaluate(() => document.querySelector('.minimap--wild')?.textContent ?? '');
assert.match(onMap, new RegExp(`treed ${treed.treed}/20`));
await release();

// One she has spooked chirps, and another near it darts at the sound.
await until(() => window.__heard.chirps >= 1 && window.__heard.darts >= 1, 240_000);

// Out onto a snowfield after a white one: it runs for the trees, and is treed there.
await fixture(() => { window.__prefer = 'field'; });
await hold('want-field');
const afield = await fixture(() => { const q = window.__powderhoundsFixture.hd.hunt.squirrels[window.__hit]; return { kind: q.kind, field: q.field, mode: q.mode }; });
assert.ok(afield.field && afield.kind === 'white' && ['flee', 'to-tree'].includes(afield.mode), JSON.stringify(afield));
await shot('m12-snowfield');
await release();
await until(() => window.__heard.fieldTreed !== null, 240_000);
const fieldTreed = await fixture(() => window.__heard.fieldTreed);
assert.ok(fieldTreed.kind === 'white' && fieldTreed.toTree < 40, JSON.stringify(fieldTreed));

// A turn as the Lead: Moxie goes on chasing what she sees, and the panel offers Send Moxie and the flag.
await until(() => window.__powderhoundsFixture.hd.hunt.treed >= 4, 240_000);
await fixture(() => { window.__hold = 'hold'; });
await fixture(() => window.__powderhoundsFixture.switchCharacter());
await page.waitForTimeout(2500);
assert.equal(await fixture(() => window.__powderhoundsFixture.state.control.owner), 'lead');
assert.equal(await page.locator('.heli [data-cmd="send-moxie"]').count(), 1, 'Send Moxie is on the Lead’s panel');
assert.equal(await page.locator('.heli [data-cmd="flag"]').count(), 1, 'and the flag');
assert.match(await text('.heli__hunt'), /Moxie: /);
assert.match(await page.locator('.party').first().textContent(), /flagging rocks|On foot|At the/);
await shot('m05-as-lead');
// The whole mountain on the map, with the run on it.
await page.keyboard.press('m');
await page.waitForTimeout(2500);
await shot('m06-map');
await page.keyboard.press('m');
await page.waitForTimeout(1200);
await fixture(() => window.__powderhoundsFixture.switchCharacter());
assert.equal(await fixture(() => window.__powderhoundsFixture.state.control.owner), 'moxie');
await release();

// The rest of the six minutes. The AI Lead flags its five and is at the copter before the clock runs out; and in
// the last minute every squirrel is out. Whichever comes first is looked at first.
const leadWaiting = async () => {
  await until(() => window.__powderhoundsFixture.hd.hunt.leadAt !== null || window.__powderhoundsFixture.hd.stage === 'complete');
  const waiting = await fixture(() => { const h = window.__powderhoundsFixture.hd.hunt; return { flags: h.flags, leadAt: h.leadAt, left: h.left, treed: h.treed, flagsDrawn: window.__powderhounds.fieldPerformance.hunt.flags }; });
  assert.ok(waiting.flags >= 5 && waiting.leadAt !== null && waiting.leadAt < 360, JSON.stringify(waiting));
  assert.equal(waiting.flagsDrawn, waiting.flags, 'every flag is standing on the mountain');
  await page.waitForTimeout(600);
  assert.match(await text('.heli__hunt'), /Lead at the copter/);
  await shot('m07-lead-waiting');
};
const lastMinute = async () => {
  await until(() => window.__powderhoundsFixture.hd.hunt.frenzy || window.__powderhoundsFixture.hd.stage === 'complete');
  // A few seconds into it, so that they are up and about.
  await until(() => window.__powderhoundsFixture.hd.hunt.left < 48 || window.__powderhoundsFixture.hd.stage === 'complete');
  await fixture(() => { window.__hold = 'hold'; });
  await page.waitForTimeout(1500);
  const last = await fixture(() => { const h = window.__powderhoundsFixture.hd.hunt; const w = window.__heard; return { frenzy: h.frenzy, left: h.left, calm: w.calm.moving / Math.max(1, w.calm.out), last: w.last.moving / Math.max(1, w.last.out), samples: w.last.out, solid: window.__powderhounds.fieldPerformance.hunt.solid }; });
  assert.ok(last.frenzy && last.left <= 60 && last.left > 36, JSON.stringify(last));
  // Twelve seconds of it: the ones feeding near her and the Lead have spent most of that on the move, and more of
  // it than they did in the five minutes before.
  assert.ok(last.samples > 200 && last.last > 0.5 && last.last > last.calm * 1.15, `the ones on the snow are on the move: ${JSON.stringify(last)}`);
  assert.match(await text('.clock'), /Last minute · \d+ of 20 ?0:\d\d/);
  assert.equal(await page.locator('.heli__hunt[data-hunt-frenzy="true"]').count(), 1, 'the panel knows it is the last minute');
  assert.match(await text('.heli__hunt'), /Last minute: they are all out/);
  assert.match(await page.evaluate(() => document.querySelector('.minimap--wild')?.textContent ?? ''), /last minute/);
  await shot('m13-last-minute');
  await release();
  return last;
};
const first = await fixture(() => new Promise((done) => { const look = () => { const h = window.__powderhoundsFixture.hd.hunt; if (h.frenzy) done('frenzy'); else if (h.leadAt !== null) done('lead'); else setTimeout(look, 200); }; look(); }));
let last;
if (first === 'lead') { await leadWaiting(); last = await lastMinute(); } else { last = await lastMinute(); await leadWaiting(); }
console.log('last minute', JSON.stringify(last));

// Time: the Lead calls her in, and the run's screen has the count.
await until(() => window.__powderhoundsFixture.hd.stage === 'complete', 300_000);
clearInterval(progress);
await page.waitForTimeout(1200);
const run = await fixture(() => window.__powderhoundsFixture.hd.runs[0].hunt);
assert.ok(run && run.treed >= 8 && run.flags >= 5 && run.seconds >= 359, JSON.stringify(run));
// All the way down there was more chirping than treeing, and squirrels darting at it.
const heard = await fixture(() => window.__heard);
assert.ok(heard.chirps > run.treed && heard.darts >= 3, JSON.stringify(heard));
assert.ok(heard.last.moving / Math.max(1, heard.last.out) > 0.5 && heard.last.moving / Math.max(1, heard.last.out) > (heard.calm.moving / Math.max(1, heard.calm.out)) * 1.15, `the whole of the last minute they were on the move: ${JSON.stringify(heard)}`);
assert.match(await text('.heli__complete h2'), run.done ? new RegExp(`^MOXIE TREED ${run.treed} SQUIRRELS!$`) : new RegExp(`^${run.treed} OF 20 SQUIRRELS TREED$`));
assert.match(await text('.heli__complete'), /Squirrels treed/);
assert.match(await text('.heli__complete'), /Rocks flagged/);
await shot('m08-run-complete');
await until(() => window.__powderhoundsFixture.continueFromCompletion().ok);
await page.waitForTimeout(800);
if (run.done) {
  // Done in the time: one more run is offered. Home from here, for the debrief.
  assert.match(await text('.heli__bonus'), /ONE MORE RUN, MOXIE\?/);
  await shot('m09-one-more-run');
  await fixture(() => window.__powderhoundsFixture.declineBonus());
} else {
  assert.equal(await fixture(() => window.__powderhoundsFixture.hd.stage), 'return-flight');
}
await skipLegs('results');
await until(() => !!document.querySelector('.debrief--heli'));
await page.waitForTimeout(800);
assert.match(await text('.debrief--heli'), /MOXIE’S DAY OFF/);
assert.match(await text('.debrief--heli'), new RegExp(`Moxie treed ${run.treed} squirrels`));
await shot('m10-debrief');

assert.deepEqual(errors, []);
console.log('run', JSON.stringify(run), 'heard', JSON.stringify(heard));
console.log('heli-moxie-check: ok');
await browser.close();
