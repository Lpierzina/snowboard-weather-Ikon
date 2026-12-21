// The Echo Probe on a controller, in a browser, with simulated navigator.getGamepads() snapshots: in reach of the
// search the probe is in hand, A pings, each answer is shown and sent to the actuator, a refused press is shown as
// one, and B puts the first-time tutorial away for good. Then the search itself, on the pad alone: the left stick
// and A home in on the buried guest by what each reading says, to a confirmed strike; A is held to dig; and A
// stabilises and packages the patient.
//
// Needs the Vite dev server (--url). The dev-only fixture is used once, to play the shift's opening and the ride to
// the debris with the rules' own autopilot, as moxie-check does. From the edge of the debris on, nothing is staged:
// the Lead is moved by the stick, every ping is an A press, and the check reads only the public state (where the
// Lead stands, the search area dispatch gave, and each reading's bars and trend). It never asks where anyone is buried.
//
//   node scripts/probe-pad-check.mjs --url http://localhost:5173/powderhounds/ [--out dir] [--trace]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { CHROME, arg, dist, outDir } from './tour-check.mjs';

const B = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15 };
const SEED = 'STORMLINE-0412';
const SETTINGS = 'powderhounds.settings.v1';
const shots = arg('out', outDir);
const trace = process.argv.includes('--trace');
/** Pings the search may take from the first signal to a strike. The rules' own autopilot allows itself 80. */
const MAX_PINGS = 80;

/** What a reading amounts to, from its public bars and trend: the card's cue. Kept apart from the game's own copy on purpose. */
const cueOf = (r) => r.band === 'strike' ? 'confirmed' : r.bars > 0 && r.trend === 'closer' ? 'improving' : r.bars <= 1 || r.trend === 'farther' ? 'weak' : 'steady';
/**
 * What the hands were given, from what the actuator was sent: null for nothing, else how long it ran and the peak of
 * each motor. The game sends levels a frame at a time, so a pattern's beats are not told apart here: its motors are.
 */
function feel(effects) {
  const on = effects.filter((e) => e.weakMagnitude + e.strongMagnitude > 0.004);
  if (!on.length) return null;
  const end = on[on.length - 1];
  return {
    ms: Math.round(end.at + (end.duration ?? 0) - on[0].at),
    weak: +Math.max(...on.map((e) => e.weakMagnitude)).toFixed(3),
    strong: +Math.max(...on.map((e) => e.strongMagnitude)).toFixed(3),
  };
}

function installController() {
  const sim = window.testPad = { axes: [0, 0, 0, 0], buttons: Array(17).fill(0), reads: 0, rumble: [] };
  const actuator = {
    effects: ['dual-rumble'],
    type: 'dual-rumble',
    playEffect(type, options) { sim.rumble.push({ type, at: performance.now(), ...options }); return Promise.resolve('complete'); },
    reset() { sim.rumble.push({ type: 'reset', at: performance.now(), weakMagnitude: 0, strongMagnitude: 0 }); return Promise.resolve('complete'); },
  };
  Object.defineProperty(navigator, 'getGamepads', { value: () => {
    sim.reads++;
    return [{
      index: 0, id: 'Xbox simulated', connected: true, mapping: 'standard', axes: sim.axes,
      buttons: sim.buttons.map((value) => ({ value, pressed: value >= 0.5, touched: value > 0 })),
      vibrationActuator: actuator, timestamp: performance.now(),
    }];
  } });
}

class Pad {
  constructor(page) { this.page = page; }
  async update(update, frames = 1) {
    const target = await this.page.evaluate(({ axes, button, value, frames }) => {
      if (axes) window.testPad.axes = axes;
      if (button !== undefined) window.testPad.buttons[button] = value;
      return window.testPad.reads + frames;
    }, { ...update, frames });
    await this.page.waitForFunction((n) => window.testPad.reads >= n, target, { timeout: 15000 });
  }
  async press(button, frames = 1) {
    await this.update({ button: B[button], value: 1 }, frames);
    await this.update({ button: B[button], value: 0 });
  }
  async choose(selector) {
    for (let attempt = 0; attempt < 55; attempt++) {
      const step = await this.page.evaluate((q) => {
        const from = document.activeElement;
        if (from?.matches(q)) return 'at-target';
        const root = document.querySelector('.hud-overlay .overlay') || document.querySelector('#hud');
        const visible = (el) => !el.disabled && el.getClientRects().length && getComputedStyle(el).visibility === 'visible';
        const list = [...(root?.querySelectorAll('button, a[href], input[type=range], input[type=checkbox], select') ?? [])].filter(visible);
        const to = list.findIndex((el) => el.matches(q));
        if (to < 0) return `missing ${q}`;
        return (to - list.indexOf(from) + list.length) % list.length > list.length / 2 ? 'up' : 'down';
      }, selector);
      if (step === 'at-target') return this.press('a');
      if (step.startsWith('missing')) throw new Error(step);
      await this.press(step);
    }
    throw new Error(`Controller could not focus ${selector}`);
  }
  state() { return this.page.evaluate(() => window.__powderhounds.state); }
  until(predicate, arg = null, timeout = 12000) { return this.page.waitForFunction(predicate, arg, { timeout }); }
  text(selector) { return this.page.evaluate((q) => document.querySelector(q)?.textContent?.replace(/\s+/g, ' ').trim() ?? null, selector); }
  cue() { return this.page.evaluate(() => document.querySelector('.probe-pad')?.dataset.cue ?? null); }
  saved() { return this.page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').probePadHintSeen === true, SETTINGS); }
  legend() { return this.text('.pad-prompts'); }
  /** How many effects the actuator has been sent. */
  mark() { return this.page.evaluate(() => window.testPad.rumble.length); }
  /** What the actuator was sent since a mark. */
  sent(mark) { return this.page.evaluate((n) => window.testPad.rumble.slice(n), mark); }
  /** The passing notices have gone, so a picture shows the card and not what happened to be said over it. */
  async settled(timeout = 12000) {
    await this.page.waitForFunction(() => !document.querySelector('.toasts .toast'), null, { timeout }).catch(() => {});
    await this.update({}, 2);
  }
  /**
   * Walk the Lead to a point with the left stick: each frame the stick is held toward it from where the public state
   * says the Lead is. From above, up on the stick is up the map. Gives up when the Lead stops getting nearer.
   */
  async walkTo(target, tolerance = 5, seconds = 25) {
    const end = await this.page.evaluate(({ target, tolerance, seconds }) => new Promise((resolve) => {
      const game = window.__powderhounds;
      const began = performance.now();
      let best = Infinity;
      let bestAt = began;
      const tick = () => {
        const p = game.state.player.pos;
        const dx = target.x - p.x;
        const dy = target.y - p.y;
        const left = Math.hypot(dx, dy);
        const now = performance.now();
        if (left < best - 0.5) { best = left; bestAt = now; }
        if (left <= tolerance || now - bestAt > 900 || now - began > seconds * 1000) {
          window.testPad.axes = [0, 0, 0, 0];
          return resolve({ reached: left <= tolerance, left, pos: { x: p.x, y: p.y } });
        }
        const push = Math.min(1, Math.max(0.5, left / 24)) / left;
        window.testPad.axes = [dx * push, dy * push, 0, 0];
        requestAnimationFrame(tick);
      };
      tick();
    }), { target, tolerance, seconds });
    await this.update({ axes: [0, 0, 0, 0] }, 2);
    return end;
  }
  /**
   * One ping with A, with no tool picked: waits out the settle time, presses, and reads the answer back from the
   * public state, the card and the actuator. Checks that the three agree.
   */
  async ping() {
    await this.until(() => window.__powderhounds.state.search.pingCooldown <= 0);
    await this.until(() => /A Ping/.test(document.querySelector('.pad-prompts')?.textContent?.replace(/\s+/g, ' ') ?? ''));
    const before = (await this.state()).search.pings;
    const mark = await this.mark();
    await this.press('a');
    await this.until((n) => window.__powderhounds.state.search.pings === n + 1, before);
    const s = await this.state();
    const reading = s.search.lastReading;
    const cue = cueOf(reading);
    if (reading.band === 'strike') await this.until(() => document.querySelector('.probe-pad')?.dataset.cue === 'confirmed');
    else {
      await this.until((c) => document.querySelector('.probe-pad')?.dataset.cue === c, cue);
      assert.match(await this.text('.probe-pad'), /Settling|A Ping/, 'the card shows the probe settling');
    }
    // Long enough for the longest answer to have played out.
    await this.page.waitForTimeout(480);
    const felt = feel(await this.sent(mark));
    if (reading.bars === 0) assert.equal(felt, null, 'no signal is not felt: there is nothing to feel');
    else assert.ok(felt && felt.weak > 0, `a ${reading.band} reading is felt, on the light motor at least`);
    if (trace) console.log(`    ping ${s.search.pings}: ${reading.band} ${reading.trend} → ${cue} ${JSON.stringify(felt)} at ${Math.round(s.player.pos.x)},${Math.round(s.player.pos.y)}`);
    return { reading, cue, felt, pos: s.player.pos, card: await this.text('.probe-pad') };
  }
}

const base = arg('url', null);
assert.ok(base, 'Pass --url for the local Vite server, e.g. --url http://localhost:5173/powderhounds/');
const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
try {
  await mkdir(shots, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1180, height: 780 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(installController);
  const url = new URL(base);
  url.searchParams.set('map-start', 'classic');
  url.searchParams.set('fixture', 'moxie');
  await page.goto(url.toString());
  const pad = new Pad(page);
  await pad.until(() => !document.querySelector('#start-patrol')?.disabled && !!window.__powderhounds);
  await pad.press('a', 8);
  await pad.until(() => !!document.querySelector('.overlay--board'));
  // A on the scenario's card plays it at once: the board closes on its operations map.
  await pad.choose(`.seed[data-seed="${SEED}"]`);
  await pad.until((s) => window.__powderhounds.seed === s && !document.querySelector('.overlay--board'), SEED);
  await pad.until(() => window.__powderhounds.view === 'ops' && window.__powderhounds.camera.blend > 0.96);

  assert.equal(await pad.text('.probe-pad'), null, 'no probe card before there is anyone to search for');

  // The real opening, played by the rules: the slide runs and dispatch gives a search area a long ride away.
  await page.evaluate(async () => {
    const { Autopilot } = await import('/powderhounds/src/sim/autopilot.ts');
    const { briefing, opening } = await import('/powderhounds/tests/shift.ts');
    const sim = window.__powderhoundsFixture;
    if (!sim) throw new Error('The fixture URL must be served by Vite dev');
    const plan = { stageCat: true, evac: 'snowcat', useMoxie: true };
    const run = { sim, pilot: new Autopilot(sim) };
    briefing(sim, plan);
    opening(run, plan);
    window.probeRun = { run, plan };
  });
  await pad.until(() => window.__powderhounds.state.phase === 'incident');
  // Out onto the snow, past whatever dispatch put up.
  for (let i = 0; i < 8; i++) {
    const at = await page.evaluate(() => ({ view: window.__powderhounds.view, over: !!document.querySelector('.hud-overlay .overlay') || window.__powderhounds.controller.hud }));
    if (at.over) await pad.press('b');
    else if (at.view === 'ops') await pad.press('view');
    else break;
    await pad.update({}, 4);
  }
  await pad.until(() => window.__powderhounds.view === 'field' && !document.querySelector('.hud-overlay .overlay') && !window.__powderhounds.controller.hud);
  await pad.update({}, 6);
  assert.equal(await pad.text('.probe-pad'), null, 'out of reach of the search the card stays away');
  assert.equal(await pad.text('.probe-tutorial'), null, 'and so does the tutorial');
  assert.doesNotMatch(await pad.text('.pad-prompts') ?? '', /A Ping/, 'and A is what it was');
  console.log('  Dispatch: the search is on, a ride away, and nothing has changed on the pad');

  // Ridden in and walked onto the debris: the card, the legend and, this first time, the tutorial.
  await page.evaluate(async () => {
    const { respond } = await import('/powderhounds/tests/shift.ts');
    respond(window.probeRun.run, window.probeRun.plan);
  });
  await pad.until(() => !!document.querySelector('.probe-pad') && !!document.querySelector('.probe-tutorial'));
  assert.match(await pad.text('.probe-pad'), /Echo Probe/);
  assert.match(await pad.text('.probe-tutorial'), /B Got it/);
  await pad.until(() => /A Ping/.test(document.querySelector('.pad-prompts')?.textContent?.replace(/\s+/g, ' ') ?? ''));
  assert.match(await pad.text('.probe-pad'), /A Ping.*Next/, 'the card shows the button and the next step');
  assert.equal(await pad.cue(), 'ready');
  assert.equal((await pad.state()).search.pings, 0);
  await pad.settled();
  await page.screenshot({ path: join(shots, 'probe-pad-tutorial.png') });

  // A pings with no tool picked. This far from anyone the probe hears nothing, and nothing is what is felt: a
  // reading with no bars is on the card and silent in the hands.
  const first = await pad.ping();
  assert.equal((await pad.state()).search.pings, 1);
  assert.equal(first.reading.bars, 0, 'the edge of the debris is out of the probe\'s range on this seed');
  assert.equal(first.cue, 'weak');
  assert.match(first.card, /No signal/);
  await pad.until(() => window.__powderhounds.state.search.pingCooldown <= 0);
  assert.match(await pad.text('.probe-pad'), /A Ping.*Next.*search area/, 'the card shows the button and where to go');
  await page.screenshot({ path: join(shots, 'probe-pad-reading.png') });
  console.log(`  A pinged: ${first.reading.band}, ${first.reading.trend} → card "${first.cue}", actuator silent`);

  // Pressed again before the probe settles: refused by the rules, shown and felt as refused, and nothing counted.
  await pad.press('a');
  await pad.until(() => window.__powderhounds.state.search.pings === 2);
  const knock = await pad.mark();
  await pad.press('a');
  await pad.until(() => document.querySelector('.probe-pad')?.dataset.cue === 'invalid');
  assert.match(await pad.text('.probe-pad'), /Probe settling/);
  assert.equal((await pad.state()).search.pings, 2, 'a refused press is not a ping');
  await page.screenshot({ path: join(shots, 'probe-pad-invalid.png') });
  await page.waitForTimeout(300);
  const refused = feel(await pad.sent(knock));
  assert.ok(refused && refused.strong > 0 && refused.weak === 0, `a refused press is a knock on the heavy motor alone: ${JSON.stringify(refused)}`);
  console.log(`  A again too soon: refused, the card said why, and the pad knocked ${JSON.stringify(refused)}`);

  // The refusal goes by itself and the reading is back on the card.
  await pad.until(() => document.querySelector('.probe-pad')?.dataset.cue === 'weak');
  assert.match(await pad.text('.probe-pad'), /No signal.*Next/);

  // B puts the tutorial away, and only that. It is remembered.
  assert.equal(await pad.saved(), false);
  await pad.press('b');
  await pad.until(() => !document.querySelector('.probe-tutorial'));
  assert.equal(await pad.saved(), true, 'the dismissal is saved');
  assert.equal(await page.evaluate(() => window.__powderhounds.controller.hud), false, 'B did not also open the HUD');
  assert.match(await pad.text('.probe-pad'), /Echo Probe/, 'the card stays');
  // B means what it meant again.
  await pad.press('b');
  await pad.until(() => window.__powderhounds.controller.hud === true);
  await pad.press('b');
  await pad.until(() => window.__powderhounds.controller.hud === false);
  console.log('  B dismissed the tutorial; the next B browsed the HUD as before');

  // The bumpers still pick tools, the probe among them, and a picked tool still comes first.
  await pad.press('rb');
  await pad.until(() => /Moxie: Search/.test(document.querySelector('.pad-status')?.textContent ?? ''));
  assert.equal(await pad.text('.probe-pad'), null, 'another picked tool has its own line');
  await pad.press('rb');
  await pad.press('rb');
  await pad.until(() => /Cancel/.test(document.querySelector('.probe-pad')?.textContent ?? ''));
  await pad.until(() => window.__powderhounds.state.search.pingCooldown <= 0);
  await pad.press('a');
  await pad.until(() => window.__powderhounds.state.search.pings === 3);
  // Used, a picked tool is put away, as it always was. In a search the probe is still in hand.
  await pad.until(() => !!document.querySelector('.probe-pad') && !/Cancel/.test(document.querySelector('.probe-pad').textContent));
  console.log('  LB/RB picked the probe and A used it, as before; once used the search kept it in hand');

  // ── The search, on the pad alone ──────────────────────────────────────────────────────────────────────────────
  // From here the Lead is walked with the left stick and every ping is an A press. What steers it is what a player
  // has: the search area on the map and, from each reading, the bars and whether it was closer than the last.
  const from = await page.evaluate(() => ({ camera: window.__powderhounds.leadCamera, area: window.__powderhounds.state.incident.searchArea, pos: window.__powderhounds.state.player.pos }));
  assert.equal(from.camera.shown, false, 'the Lead is seen from above, so up on the stick is up the map');
  const seen = { weak: 0, steady: 0, improving: 0, confirmed: 0 };
  const heard = [];
  const take = async () => {
    const p = await pad.ping();
    seen[p.cue]++;
    heard.push(p);
    return p;
  };

  // "Walk further into the search area and ping again", as the card says, until the probe hears anything.
  let last = await take();
  for (let leg = 0; leg < 12 && last.reading.bars === 0; leg++) {
    const here = (await pad.state()).player.pos;
    const gap = dist(here, from.area.center);
    assert.ok(gap > 12, 'the middle of the search area was reached with no signal at all');
    const stride = Math.min(55, gap);
    await pad.walkTo({ x: here.x + (from.area.center.x - here.x) * stride / gap, y: here.y + (from.area.center.y - here.y) * stride / gap }, 6);
    last = await take();
  }
  assert.ok(last.reading.bars > 0, 'walking into the search area found a signal');
  const walked = dist(from.pos, last.pos);
  console.log(`  Left stick into the search area: first signal (${last.reading.band}) after ${Math.round(walked)} m and ${heard.length} pings`);

  // Then by the trend alone: a step, a ping, and on if it was closer; back and another way if it was not.
  const headings = [{ x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }, { x: 1, y: 0 }];
  // Start with the way the Lead was already going.
  const going = { x: from.area.center.x - from.pos.x, y: from.area.center.y - from.pos.y };
  let heading = headings.reduce((best, h, i) => h.x * going.x + h.y * going.y > headings[best].x * going.x + headings[best].y * going.y ? i : best, 0);
  let stride = 34;
  let failures = 0;
  let improving = null;
  const homing = heard.length;
  while (last.reading.band !== 'strike') {
    assert.ok(heard.length - homing < MAX_PINGS, `no strike in ${MAX_PINGS} pings: last was ${last.reading.band}, ${last.reading.trend}`);
    const origin = (await pad.state()).player.pos;
    const h = headings[heading];
    await pad.walkTo({ x: origin.x + h.x * stride, y: origin.y + h.y * stride }, 4, 8);
    last = await take();
    if (last.reading.band === 'strike') break;
    if (last.cue === 'improving') {
      failures = 0;
      if (!improving) {
        // The first time it is closer: said and shown, and felt as nothing like a refusal.
        improving = last;
        assert.match(last.card, /Signal improving/);
        assert.match(last.card, /Next (Keep going this way|Almost there: keep going) and ping again/);
        assert.ok(last.felt.weak > refused.weak, 'improving is on the light motor, which a refusal never is');
        await page.screenshot({ path: join(shots, 'probe-pad-improving.png') });
        console.log(`  Improving: "${last.reading.band}, closer" on the card, felt as ${JSON.stringify(last.felt)}`);
      }
      continue;
    }
    if (last.reading.trend === 'closer') continue;
    await pad.walkTo(origin, 4, 8);
    last = await take();
    if (last.reading.band === 'strike') break;
    heading = (heading + 1) % headings.length;
    if (++failures >= headings.length) {
      failures = 0;
      stride = Math.max(8, stride * 0.55);
    }
  }
  assert.ok(improving, 'the way in went through at least one improving reading');

  // A strike: confirmed on the card and in the public state, felt as the one heavy thump, and A is the shovel's.
  const strike = last;
  const struck = await pad.state();
  assert.ok(struck.search.strike, 'the rules confirmed the strike');
  assert.equal(struck.patient, null);
  assert.equal(strike.cue, 'confirmed');
  assert.ok(seen.confirmed === 1);
  const hardest = Math.max(...heard.filter((p) => p !== strike && p.felt).map((p) => p.felt.strong));
  assert.ok(strike.felt.strong > 2 * hardest && strike.felt.strong > refused.strong,
    `a strike lands on the heavy motor, far harder than any other reading (${hardest}) or a refusal: ${JSON.stringify(strike.felt)}`);
  await pad.until(() => /Strike confirmed/.test(document.querySelector('.probe-pad')?.textContent ?? '') && /Dig \(hold\)/.test(document.querySelector('.probe-pad').textContent));
  assert.match(await pad.text('.probe-pad'), /Strike confirmed.*A Dig \(hold\).*Next Hold A to dig/);
  assert.doesNotMatch(await pad.legend(), /A Ping/, 'A is no longer the probe\'s');
  console.log(`  Strike confirmed after ${heard.length - homing} pings by trend (${JSON.stringify(seen)}), felt as ${JSON.stringify(strike.felt)}`);
  await pad.settled(6000);
  await page.screenshot({ path: join(shots, 'probe-pad-strike.png') });

  // A tap is one stroke; holding A digs. The guest comes out with A still down, and the held button does nothing more.
  const dug = struck.search.digProgress;
  await pad.update({ button: B.a, value: 1 }, 12);
  const digging = (await pad.state()).search.digProgress;
  assert.ok(digging > dug, `holding A digs: ${dug.toFixed(2)} → ${digging.toFixed(2)}`);
  await page.screenshot({ path: join(shots, 'probe-pad-dig.png') });
  await pad.until(() => !!window.__powderhounds.state.patient, null, 30000);
  await pad.update({}, 6);
  const out = await pad.state();
  assert.equal(out.patient.stabilizeStep, 0, 'A still held from the dig did not start on the patient');
  assert.equal(out.player.channel, null);
  await pad.update({ button: B.a, value: 0 }, 2);
  assert.equal(await pad.text('.probe-pad'), null, 'the guest is out and the probe\'s card has gone');
  assert.doesNotMatch(await pad.legend(), /A Ping/);
  console.log(`  Held A to dig: ${out.patient.name} is out (${out.patient.condition})`);

  // A stabilises, a step at a time, and the last step packages the patient in the sled.
  for (let step = 0; step < 3; step++) {
    await pad.until((n) => window.__powderhounds.state.patient?.stabilizeStep === n && !window.__powderhounds.state.player.channel, step);
    await pad.press('a');
    await pad.until((n) => window.__powderhounds.state.player.channel?.kind === 'stabilize' || (window.__powderhounds.state.patient?.stabilizeStep ?? 9) > n, step);
    if (step === 1) await page.screenshot({ path: join(shots, 'probe-pad-stabilise.png') });
    await pad.until((n) => (window.__powderhounds.state.patient?.stabilizeStep ?? 9) > n, step);
  }
  const packaged = await pad.state();
  assert.equal(packaged.patient.stabilized, true);
  assert.equal(packaged.patient.carrier, 'sled', 'packaged in the rescue sled');
  assert.equal(packaged.player.mode, 'towing');
  assert.equal(packaged.phase, 'evacuation');
  assert.equal(packaged.people[0].status, 'rescued');
  assert.equal(packaged.search.pings, struck.search.pings, 'none of those presses was a ping');
  assert.equal(await pad.text('.probe-pad'), null);
  await page.screenshot({ path: join(shots, 'probe-pad-packaged.png') });
  console.log('  A three times: stabilised and packaged in the sled, and the shift moved on to the evacuation');


  // A new visit does not show it again.
  await page.reload();
  assert.equal(await pad.saved(), true);
  assert.deepEqual(errors, []);
  console.log('PASS Echo Probe on a controller — simulated Xbox snapshots through the browser UI');
  await context.close();
} finally {
  await browser.close();
}
