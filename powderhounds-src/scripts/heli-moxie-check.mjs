// Browser check for MOXIE'S DAY OFF, on the live game through the dev fixture. The scenario button on the board, the
// helipad with the player as Moxie and nobody to check in, Load up, the flight to the summit, then the run: Moxie
// after the squirrels with the stick, sprint and nose (the bot the sim tests use, steering round the trees), the
// trees near her solid in the Follow camera and a squirrel up one, a turn as the Lead with Send Moxie and the flag,
// the map, time running out, the copter, the run's screen and the day's debrief. `--captures DIR` saves a picture of each.
//   node scripts/heli-moxie-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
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
assert.match(await text('.heli__body'), /tree 20 squirrels in 5:00/);
await shot('m01-helipad');
await page.locator('.heli [data-cmd="load-up"]').click();
await until(() => window.__powderhoundsFixture.hd.stage === 'flight-out');
await page.waitForTimeout(1500);
assert.match(await text('[data-heli-step]'), /Kai flies you both to the summit/);
await skipLegs('descent');
await page.waitForTimeout(2500);

// The bench at the summit: still Moxie, the clock running in the top bar, the run's block on the panel, her own map.
const drop = await fixture(() => { const sim = window.__powderhoundsFixture; const h = sim.hd.hunt; return { owner: sim.state.control.owner, route: sim.hd.route, squirrels: h.squirrels.length, kinds: [...new Set(h.squirrels.map((q) => q.kind))].sort(), rocks: h.rocks.length, lap: h.lap }; });
assert.equal(drop.owner, 'moxie');
assert.equal(drop.route, 'timber-ghost');
assert.ok(drop.squirrels >= 40 && drop.rocks >= 10 && drop.lap === 1, JSON.stringify(drop));
assert.deepEqual(drop.kinds, ['brown', 'gray', 'white']);
assert.match(await text('.clock'), /Treed 0 of 20 ?\d:\d\d/);
assert.ok(await page.locator('.heli__hunt').isVisible(), 'the run’s block is on the panel');
assert.match(await text('.heli__hunt'), /\d:\d\d left · Run 1 of 2/);
assert.match(await text('.heli__hunt'), /Nose:/);
assert.equal(await page.locator('.heli [data-cmd="send-moxie"]').count(), 0, 'no Send Moxie while playing her');
assert.match(await page.evaluate(() => document.querySelector('.minimap--wild')?.textContent ?? ''), /\d:\d\d · treed 0\/20 · flags \d\/5.*Lead · [\d.]+ k?m · Copter · [\d.]+ k?m/);
await shot('m02-drop');

// Moxie's stick: at the nearest squirrel she knows of, round the trees; by nose when she sees none; else down the line.
await fixture(async () => {
  const { wayAround } = await import('/powderhounds/src/sim/obstacles.ts');
  const { withRegion } = await import('/powderhounds/src/sim/region.ts');
  const { WILD_TERRAIN, WILD_ROUTES } = await import('/powderhounds/src/sim/wild-mountain.ts');
  const { closestPointOnPolyline, pointAlong } = await import('/powderhounds/src/sim/geometry.ts');
  const { known } = await import('/powderhounds/src/sim/squirrels.ts');
  const sim = window.__powderhoundsFixture;
  const step = sim.step.bind(sim);
  const line = WILD_ROUTES['timber-ghost'].line;
  const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  window.__hold = null;
  window.__watch = null;
  let target = null, mark = { x: 0, y: 0 }, markAt = 0, detour = 0;
  const skip = new Map();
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
            if (D(mark, m.pos) < 12 && detour <= now) { detour = now + 6; if (target !== null) skip.set(target, now + 25); if (hunt.scent.id !== null) skip.set(hunt.scent.id, now + 25); target = null; }
            mark = { ...m.pos }; markAt = now;
          }
          const cur = target !== null ? hunt.squirrels[target] : null;
          if (cur && (cur.mode === 'treed' || (!known(cur) && cur.mode !== 'tunnel'))) target = null;
          if (target === null && detour <= now) {
            let best = Infinity;
            for (const q of hunt.squirrels) { if (q.mode === 'treed' || q.mode === 'climb' || q.seenByMoxie > 1 || (skip.get(q.id) ?? 0) > now) continue; const d = D(q.pos, m.pos); if (d < best) { best = d; target = q.id; } }
          }
          const q = target !== null ? hunt.squirrels[target] : null;
          let to = q ? (q.mode === 'tunnel' ? (hunt.scent.under && hunt.scent.id === q.id ? q.pos : q.lastSeen ?? q.pos) : q.pos) : null;
          const focus = !!q && q.mode === 'tunnel' && D(m.pos, q.lastSeen ?? q.pos) < 120;
          if (!to && detour <= now && hunt.scent.toward && (skip.get(hunt.scent.id ?? -1) ?? 0) <= now) to = { x: m.pos.x + hunt.scent.toward.x * 100, y: m.pos.y + hunt.scent.toward.y * 100 };
          if (!to && detour > now) to = { x: m.pos.x + (Math.floor(detour) % 2 ? 30 : -30), y: m.pos.y + 100 };
          if (!to) to = pointAlong(line, closestPointOnPolyline(m.pos, line).along + 200);
          const around = withRegion(WILD_TERRAIN, () => wayAround(m.pos, to, 3.5));
          const L = D(around, m.pos) || 1;
          sim.setDogInput({ x: (around.x - m.pos.x) / L, y: (around.y - m.pos.y) / L, sprint: !focus && !!q && D(m.pos, q.pos) < 160, focus });
        }
      }
      step(dt / n);
      if (hunt && window.__hold && window.__hold !== 'hold' && !window.__watch) {
        const near = (c, r) => D(c.pos, s.moxie.pos) < r;
        const hit = window.__hold === 'want-run' ? hunt.squirrels.find((c) => (c.mode === 'flee' || c.mode === 'to-tree') && c.moving && near(c, 90) && D(c.pos, s.moxie.pos) > 40)
          : window.__hold === 'want-treed' ? hunt.squirrels.find((c) => c.mode === 'treed' && c.t > 0.6 && c.t < 3 && near(c, 90)) : null;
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
  await until(() => window.__hold === 'hold', 240_000);
  await page.waitForTimeout(1800);
};
const release = () => fixture(() => { window.__hold = null; });

// How the run goes, every twenty seconds of it, for whoever reads the log.
const progress = setInterval(async () => {
  const at = await page.evaluate(() => { const sim = window.__powderhoundsFixture; const h = sim.hd.hunt; const m = sim.state.moxie; return h ? `${Math.round(h.seconds)}s treed ${h.treed} flags ${h.flags} ${sim.state.control.owner} at ${Math.round(m.pos.x)},${Math.round(m.pos.y)} ${sim.hd.stage}${window.__hold ? ` [${window.__hold}]` : ''}` : null; }).catch(() => null);
  if (at) console.log(at);
}, 10_000);

// Into the timber. The trees near her are solid, and a squirrel is running from her.
await hold('want-run');
const running = await perf();
assert.ok(running.chase?.active && running.chase.subject === 'moxie', `the Follow camera is on Moxie: ${JSON.stringify(running.chase)}`);
assert.ok(running.chase.solid > 5 && running.chase.solid < running.chase.trees, `trees near her are solid, the rest cutouts: ${JSON.stringify(running.chase)}`);
assert.ok(running.hunt.squirrels > 0, `squirrels are drawn: ${JSON.stringify(running.hunt)}`);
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

// The rest of the five minutes. The AI Lead flags its five and is at the copter before the clock runs out.
await until(() => window.__powderhoundsFixture.hd.hunt.leadAt !== null || window.__powderhoundsFixture.hd.stage === 'complete', 300_000);
const waiting = await fixture(() => { const h = window.__powderhoundsFixture.hd.hunt; return { flags: h.flags, leadAt: h.leadAt, left: h.left, treed: h.treed, flagsDrawn: window.__powderhounds.fieldPerformance.hunt.flags }; });
assert.ok(waiting.flags >= 5 && waiting.leadAt !== null && waiting.leadAt < 300, JSON.stringify(waiting));
assert.equal(waiting.flagsDrawn, waiting.flags, 'every flag is standing on the mountain');
await page.waitForTimeout(600);
assert.match(await text('.heli__hunt'), /Lead at the copter/);
await shot('m07-lead-waiting');

// Time: the Lead calls her in, and the run's screen has the count.
await until(() => window.__powderhoundsFixture.hd.stage === 'complete', 300_000);
clearInterval(progress);
await page.waitForTimeout(1200);
const run = await fixture(() => window.__powderhoundsFixture.hd.runs[0].hunt);
assert.ok(run && run.treed >= 8 && run.flags >= 5 && run.seconds >= 299, JSON.stringify(run));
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
console.log('run', JSON.stringify(run));
console.log('heli-moxie-check: ok');
await browser.close();
