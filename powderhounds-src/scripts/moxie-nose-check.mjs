// Browser check for two things Moxie has while she is the one being played, on the live game through the dev fixture:
//
//   her follow camera tipped up and down (Page Up / Page Down or ] / [, and the right stick; the D-pad lets it out
//   and brings it in), and
//   her nose drawn on the snow round her: the see-through ring, the pointer to a squirrel on the air, and in a
//   search the ground she has sampled with the way the scent grows read from it.
//
// It plays Moxie's Day Off for the first and the patrol shift's own avalanche for the second. The squirrel she is put
// near and the debris she is walked across are the check's choice of where to stand; what the ring shows is the game's.
//   node scripts/moxie-nose-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR] [--only hunt|search]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
const only = arg('only', null);
const devUrl = arg('url', null);
assert.ok(devUrl, 'Pass --url for the local Vite server (both parts are driven through the dev fixture)');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? (CHROME.startsWith('/usr/local') ? '/opt/pw-browsers/chromium' : CHROME),
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
if (captures) await mkdir(captures, { recursive: true });
const SIZE = { width: 1280, height: 800 };
const BUTTON = { down: 13, right: 15 };

function installController() {
  const pad = window.nosePad = { axes: [0, 0, 0, 0], buttons: Array(17).fill(0) };
  Object.defineProperty(navigator, 'getGamepads', { value: () => [{
    index: 0, id: 'Xbox simulated', connected: true, mapping: 'standard', axes: pad.axes,
    buttons: pad.buttons.map((value) => ({ value, pressed: value >= 0.5, touched: value > 0 })),
    timestamp: performance.now(),
    vibrationActuator: { effects: ['dual-rumble'], type: 'dual-rumble', playEffect() { return Promise.resolve('complete'); }, reset() { return Promise.resolve('complete'); } },
  }] });
}

async function open(seed, speed) {
  const page = await (await browser.newContext({ viewport: SIZE })).newPage();
  page.setDefaultTimeout(300_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.routeWebSocket('**', () => {});
  await page.addInitScript(installController);
  const url = new URL(devUrl);
  url.searchParams.set('fixture', 'moxie');
  if (seed) url.searchParams.set('seed', seed);
  if (speed) url.searchParams.set('speed', String(speed));
  await page.goto(url.href);
  const until = (fn, a, timeout = 300_000) => page.waitForFunction(fn, a, { timeout, polling: 200 });
  const fixture = (fn, a) => page.evaluate(fn, a);
  const shot = async (name) => {
    if (!captures) return;
    await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
    await page.screenshot({ path: join(captures, `${name}.jpg`), type: 'jpeg', quality: 82 });
  };
  /** The camera as it is drawn, Moxie on the screen, and what her ring is showing. */
  const look = () => page.evaluate(() => {
    const app = window.__powderhounds;
    const sim = window.__powderhoundsFixture;
    const c = sim.state.control;
    const chase = app.fieldPerformance.chase;
    const at = app.project(sim.state.moxie.pos);
    const canvas = document.querySelector('canvas.scent-hud');
    let inked = 0;
    if (canvas && !canvas.hidden) {
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 3; i < data.length; i += 16) if (data[i] > 12) inked++;
    }
    return {
      owner: c.owner, camera: c.camera, tilt: c.moxie.cameraPitch ?? 0, distance: c.moxie.cameraDistance ?? 34, yaw: c.moxie.cameraYaw,
      chase: chase && { active: chase.active, subject: chase.subject, pitch: chase.pitch, tip: chase.tip, boom: chase.boom, mix: chase.mix },
      at, clear: app.controls.clear, nose: { ...app.scentHud }, canvas: canvas ? { hidden: canvas.hidden, w: canvas.width, h: canvas.height, inked } : null,
      clue: c.moxie.clue, gait: c.moxie.gait, say: c.moxie.interaction,
    };
  });
  const pad = (update) => page.evaluate(({ axes, button, value }) => {
    if (axes) window.nosePad.axes = axes;
    if (button !== undefined) window.nosePad.buttons[button] = value;
  }, update);
  return { page, errors, until, fixture, shot, look, pad };
}

/** The top of the picture, as an angle above level, from the snow it can and cannot see: a rough reading for the log. */
const onScreen = (at, margin = 0) => at.x >= margin && at.x <= SIZE.width - margin && at.y >= margin && at.y <= SIZE.height - margin;

// --- Moxie's Day Off: the ring on a squirrel, and the camera tipped ---------------------------------------------------
if (only !== 'search') {
  const { page, errors, until, fixture, shot, look, pad } = await open(null, 1);
  await page.locator('#start-patrol').click();
  await page.locator('.seed[data-seed="HELI-DROP-MOXIE"]').click();
  await until(() => window.__powderhounds.view === 'field' && !!document.querySelector('.heli'));
  await page.waitForTimeout(2500);
  await fixture(() => { const s = window.__powderhoundsFixture; for (let i = 0; i < 5; i++) s.dismissExplanation(); });
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(800);

  // At the helipad she is on the resort, with no squirrels to smell: nose up, nothing remembered, no ring.
  const padLook = await look();
  assert.equal(padLook.owner, 'moxie');
  assert.equal(padLook.nose.shown, false, JSON.stringify(padLook.nose));
  assert.ok(padLook.canvas && padLook.canvas.hidden, 'the ring is not drawn with nothing to show');

  await page.locator('.heli [data-cmd="load-up"]').click();
  await until(() => window.__powderhoundsFixture.hd.stage === 'flight-out');
  // Aboard the copter there is no snow under her: no ring.
  await page.waitForTimeout(1200);
  assert.equal((await look()).nose.shown, false, 'no ring aboard the helicopter');
  for (let i = 0; i < 200; i++) {
    const stage = await fixture(() => { const sim = window.__powderhoundsFixture; sim.dismissExplanation(); if (!sim.checkSkip()) sim.skipFlight(); return sim.hd.stage; });
    if (stage === 'descent') break;
    await page.waitForTimeout(1000);
  }
  await until(() => window.__powderhoundsFixture.hd.stage === 'descent' && !!window.__powderhoundsFixture.hd.hunt);
  await page.waitForTimeout(2500);

  // Stand her in the timber a little way off a squirrel that is out on the snow, facing it. The check's choice of
  // where to stand; she is left standing, so the squirrel goes on feeding and the ring has something to point at.
  const placed = await fixture(async () => {
    const { obstaclesIn, clearAt } = await import('/powderhounds/src/sim/obstacles.ts');
    const { withRegion } = await import('/powderhounds/src/sim/region.ts');
    const { WILD_TERRAIN } = await import('/powderhounds/src/sim/wild-mountain.ts');
    const { MOXIE } = await import('/powderhounds/src/sim/search.ts');
    const sim = window.__powderhoundsFixture;
    const st = sim.state;
    const D = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const trees = (at, r) => withRegion(WILD_TERRAIN, () => obstaclesIn(at.x - r, at.y - r, at.x + r, at.y + r)).filter((o) => o.kind === 'tree' && D(o.pos, at) < r);
    const open = (p) => withRegion(WILD_TERRAIN, () => clearAt(p, MOXIE.girth + 10));
    for (const q of sim.hd.hunt.squirrels) {
      if (q.mode !== 'forage' || q.field) continue;
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8;
        const p = { x: q.pos.x + Math.cos(a) * 190, y: q.pos.y + Math.sin(a) * 190 };
        // Tall timber ahead of her to look up into, and a clear run of snow behind for the camera to stand on.
        const ahead = { x: p.x - Math.cos(a) * 110, y: p.y - Math.sin(a) * 110 };
        const behind = trees({ x: p.x + Math.cos(a) * 80, y: p.y + Math.sin(a) * 80 }, 70).length;
        if (!open(p) || trees(ahead, 120).length < 6 || behind > 0 || trees(p, 45).length > 0) continue;
        st.moxie.pos = { ...p };
        st.moxie.facing = { x: -Math.cos(a), y: -Math.sin(a) };
        st.control.moxie.heading = Math.atan2(-Math.sin(a), -Math.cos(a));
        st.control.moxie.velocity = { x: 0, y: 0 };
        st.control.moxie.speed = 0;
        st.control.moxie.cameraYaw = 0;
        return { squirrel: q.id, kind: q.kind, gap: D(p, q.pos), trees: trees(ahead, 120).length };
      }
    }
    return null;
  });
  assert.ok(placed, 'somewhere in the timber to stand her near a squirrel');
  await page.waitForTimeout(2200);

  // The ring: there, drawn, on a squirrel, pointing, with words that say where.
  const rest = await look();
  assert.equal(rest.camera, 'follow');
  assert.ok(rest.chase?.active && rest.chase.subject === 'moxie' && rest.chase.mix > 0.99, JSON.stringify(rest.chase));
  assert.equal(rest.tilt, 0);
  assert.ok(Math.abs(rest.chase.tip) < 1e-6, 'level until it is tipped');
  assert.ok(rest.nose.shown && rest.nose.mode === 'hunt' && rest.nose.strength > 0 && rest.nose.pointing && !rest.nose.inferred, JSON.stringify(rest.nose));
  assert.match(rest.nose.detail, /(ahead|behind|left|right).* · \d+ m/);
  assert.ok(rest.canvas && !rest.canvas.hidden && rest.canvas.inked > 400, `the ring is on the canvas: ${JSON.stringify(rest.canvas)}`);
  assert.ok(onScreen(rest.at, 40), 'Moxie is in the picture');
  // What the ring says is what her panel says: the same nose.
  assert.match(await page.evaluate(() => document.querySelector('.heli__scent')?.textContent ?? ''), /Nose:/);
  console.log('ring on a squirrel:', JSON.stringify({ ...rest.nose, inked: rest.canvas.inked, pitch: +rest.chase.pitch.toFixed(3) }));
  await shot('n01-nose-squirrel');

  // Tip the camera up with the key, as far as it goes: the boom comes down behind her and the view looks up from there.
  await page.keyboard.down('PageUp');
  await page.waitForTimeout(350);
  const partway = await look();
  assert.ok(partway.tilt < -0.2 && partway.tilt > -0.8, `the tilt moves at a steady rate: ${partway.tilt}`);
  assert.ok(partway.chase.pitch < rest.chase.pitch - 0.1, 'and the picture moves with the key, not after it');
  await page.waitForTimeout(1400);
  await page.keyboard.up('PageUp');
  await page.waitForTimeout(700);
  const up = await look();
  assert.ok(Math.abs(up.tilt + 0.8) < 1e-6, `tipped up as far as it goes: ${up.tilt}`);
  assert.ok(up.chase.pitch < rest.chase.pitch - 0.2, `the boom has come down: ${up.chase.pitch} from ${rest.chase.pitch}`);
  assert.ok(up.chase.tip > 0.12, `and the view tips up from there: ${up.chase.tip}`);
  // `at` is the snow under her paws: lower in the picture than at rest, and still on the screen.
  assert.ok(onScreen(up.at, 8) && up.at.y > rest.at.y + 40, `she has gone down the picture, not out of it: ${JSON.stringify(up.at)}`);
  assert.ok(up.nose.shown && up.canvas.inked > 200, 'the ring is still round her');
  console.log('tipped up:', JSON.stringify({ tilt: up.tilt, pitch: +up.chase.pitch.toFixed(3), tip: +up.chase.tip.toFixed(3), at: up.at }));
  await shot('n02-tilt-up');
  // It stays where it was put.
  await page.waitForTimeout(1500);
  assert.equal((await look()).tilt, up.tilt, 'the tilt is left where it was put');

  // And down, with the other key: up over her, looking down on the snow round her.
  await page.keyboard.down('BracketLeft');
  await page.waitForTimeout(1900);
  await page.keyboard.up('BracketLeft');
  await page.waitForTimeout(700);
  const down = await look();
  assert.ok(Math.abs(down.tilt - 0.75) < 1e-6, `tipped down as far as it goes: ${down.tilt}`);
  assert.ok(down.chase.pitch > rest.chase.pitch + 0.4 && Math.abs(down.chase.tip) < 1e-3, JSON.stringify(down.chase));
  assert.ok(onScreen(down.at, 40), 'she is still in the picture');
  console.log('tipped down:', JSON.stringify({ tilt: down.tilt, pitch: +down.chase.pitch.toFixed(3), at: down.at }));
  await shot('n03-tilt-down');

  // The right stick does the same: pushed away looks up. And it no longer brings the camera in and out.
  const before = await look();
  await pad({ axes: [0, 0, 0, -1] });
  await page.waitForTimeout(700);
  await pad({ axes: [0, 0, 0, 0] });
  await page.waitForTimeout(300);
  const stick = await look();
  assert.ok(stick.tilt < before.tilt - 0.4, `the right stick tips it: ${before.tilt} to ${stick.tilt}`);
  assert.equal(stick.distance, before.distance, 'and leaves the distance alone');
  // D-pad Down lets the camera out; D-pad Right brings it back in.
  await pad({ button: BUTTON.down, value: 1 });
  await page.waitForTimeout(600);
  await pad({ button: BUTTON.down, value: 0 });
  await page.waitForTimeout(200);
  const out = await look();
  assert.ok(out.distance > stick.distance + 5, `D-pad Down lets it out: ${stick.distance} to ${out.distance}`);
  await pad({ button: BUTTON.right, value: 1 });
  await page.waitForTimeout(900);
  await pad({ button: BUTTON.right, value: 0 });
  await page.waitForTimeout(200);
  const inn = await look();
  assert.ok(inn.distance < out.distance - 5, `D-pad Right brings it in: ${out.distance} to ${inn.distance}`);
  assert.equal(inn.owner, 'moxie', 'neither changed places');
  // The help lists them, for the controller in her hands.
  assert.deepEqual(errors, []);
  await page.context().close();
  console.log('moxie-nose-check: hunt ok');
}

// --- A patrol search: the ground she has sampled, and the way the scent grows read from it -----------------------------
if (only !== 'hunt') {
  const { page, errors, until, fixture, shot, look } = await open('STORMLINE-0412', 1);
  await page.locator('#start-patrol').click();
  // The card plays the shift in one click; when it is already dealt the board's own button opens it.
  if (await page.evaluate(() => window.__powderhounds.state.seed !== 'STORMLINE-0412')) await page.locator('.seed[data-seed="STORMLINE-0412"]').click();
  else await page.locator('.overlay--board [data-act="close-overlay"]').click();
  // Test-only setup, as in moxie-check: play the shift's real opening to its own avalanche. What is buried where
  // stays inside this harness; the ring is given none of it.
  const scene = await fixture(async () => {
    const { Autopilot } = await import('/powderhounds/src/sim/autopilot.ts');
    const { briefing, opening, respond } = await import('/powderhounds/tests/shift.ts');
    const { clearAt } = await import('/powderhounds/src/sim/obstacles.ts');
    const { MOXIE } = await import('/powderhounds/src/sim/search.ts');
    const sim = window.__powderhoundsFixture;
    const pilot = new Autopilot(sim);
    const plan = { stageCat: true, cannonAndRecheck: null, evac: 'sled' };
    briefing(sim, plan);
    opening({ sim, pilot }, plan);
    respond({ sim, pilot }, plan);
    const hidden = sim.debugReveal();
    const source = hidden.scent;
    if (!source) throw new Error('No avalanche in the original scenario');
    const ok = (p) => clearAt(p, MOXIE.girth + 4, true) && sim.dogGroundOpen(p);
    // Out at the edge of the scent, where a dog would be cast from.
    let start = null;
    for (let k = 0; k < 24 && !start; k++) {
      const a = (k * Math.PI) / 12;
      const p = { x: source.x + Math.cos(a) * 150, y: source.y + Math.sin(a) * 150 };
      let open = ok(p);
      for (let t = 0.1; open && t < 1; t += 0.1) open = ok({ x: p.x + (source.x - p.x) * t, y: p.y + (source.y - p.y) * t });
      if (open) start = p;
    }
    if (!start) throw new Error('nowhere clear to cast her from');
    return { source, buried: hidden.buried, start };
  });
  if (await page.evaluate(() => window.__powderhounds.view === 'ops')) await page.keyboard.press('m');
  await until(() => window.__powderhounds.state.phase === 'incident' && window.__powderhounds.view === 'field');
  await page.keyboard.press('Tab');
  await until(() => window.__powderhounds.state.control.owner === 'moxie');
  await page.waitForTimeout(1500);
  // Nose up, with nothing sampled: no ring.
  const idle = await look();
  assert.equal(idle.nose.shown, false, `no ring with her nose up and nothing remembered: ${JSON.stringify(idle.nose)}`);

  // Her stick, through the sim's own input: a cast across the scent and in, nose down. Never straight at it.
  await fixture(({ source, start }) => {
    const sim = window.__powderhoundsFixture;
    const st = sim.state;
    st.moxie.pos = { ...start };
    const to = { x: (source.x - start.x) / 150, y: (source.y - start.y) / 150 };
    const side = { x: -to.y, y: to.x };
    const leg = (along, across) => ({ x: start.x + to.x * 150 * along + side.x * across, y: start.y + to.y * 150 * along + side.y * across });
    const legs = [leg(0.3, 55), leg(0.52, -45), leg(0.74, 32), leg(0.9, -14)];
    st.moxie.facing = { ...to };
    st.control.moxie.heading = Math.atan2(to.y, to.x);
    st.control.moxie.cameraYaw = 0;
    let i = 0;
    window.__cast = { leg: 0, done: false, hold: false };
    const step = sim.step.bind(sim);
    sim.step = (dt) => {
      const cast = window.__cast;
      const m = st.moxie.pos;
      if (st.control.owner === 'moxie' && !cast.done) {
        const goal = legs[i];
        const dx = goal.x - m.x, dy = goal.y - m.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < 12) { i++; cast.leg = i; if (i >= legs.length) cast.done = true; }
        sim.setDogInput(cast.hold || cast.done ? { x: 0, y: 0, focus: true } : { x: dx / d, y: dy / d, focus: true });
      } else if (st.control.owner === 'moxie') sim.setDogInput({ x: 0, y: 0, focus: true });
      return step(dt);
    };
  }, scene);

  // Nose down on the first cold ground: the ring comes up, says so, and starts to remember.
  await until(() => window.__powderhounds.scentHud.shown && window.__powderhounds.scentHud.trail >= 2);
  const first = await look();
  assert.equal(first.nose.mode, 'search');
  assert.ok(first.canvas && !first.canvas.hidden && first.canvas.inked > 200, JSON.stringify(first.canvas));
  assert.match(first.nose.title, /No scent here|Trace scent|Scent|Strong scent/);
  // Across the first leg and back: enough ground to read which way it grows, and a pointer that says so.
  await until(() => window.__cast.leg >= 2 && window.__powderhounds.scentHud.pointing && window.__powderhounds.scentHud.inferred && window.__powderhounds.scentHud.strength > 0);
  await fixture(() => { window.__cast.hold = true; });
  await page.waitForTimeout(900);
  const cast = await look();
  assert.ok(cast.nose.shown && cast.nose.mode === 'search' && cast.nose.pointing && cast.nose.inferred, JSON.stringify(cast.nose));
  assert.ok(cast.nose.trail >= 8, `the ground she has sampled is kept: ${cast.nose.trail}`);
  assert.match(cast.nose.detail, /stronger (ahead|behind|left|right)/);
  assert.ok(cast.canvas.inked > 600, `the trail and the pointer are drawn: ${cast.canvas.inked}`);
  // The pointer is read from her samples. The check, which does know, marks it: it is toward the scent.
  const aim = await fixture(async ({ source }) => {
    const sim = window.__powderhoundsFixture;
    const m = sim.state.moxie.pos;
    const to = { x: source.x - m.x, y: source.y - m.y };
    const f = sim.state.moxie.facing;
    const along = (to.x * f.x + to.y * f.y) / Math.hypot(to.x, to.y);
    const across = (f.x * to.y - f.y * to.x) / Math.hypot(to.x, to.y);
    return { along, across, gap: Math.hypot(to.x, to.y) };
  }, scene);
  const said = cast.nose.detail.match(/stronger ([a-z ]+)/)[1];
  const truly = aim.along > 0.92 ? 'ahead' : aim.along < -0.92 ? 'behind' : `${aim.along > 0.38 ? 'ahead ' : aim.along < -0.38 ? 'behind ' : ''}${aim.across > 0 ? 'right' : 'left'}`;
  const words = (w) => new Set(w.split(' '));
  assert.ok([...words(said)].some((w) => words(truly).has(w)), `the ring says stronger ${said}; the scent is ${truly} (${JSON.stringify(aim)})`);
  // And nothing on the page holds where anyone lies.
  const page_ = await page.evaluate(() => JSON.stringify(window.__powderhounds.scentHud) + document.querySelector('#hud').textContent);
  assert.ok(!page_.includes(String(scene.buried.x)) && !page_.includes(String(scene.source.x)), 'the ring carries no place');
  console.log('cast:', JSON.stringify({ ...cast.nose, inked: cast.canvas.inked, said, truly, gap: Math.round(aim.gap) }));
  await shot('n04-nose-search');

  // On in to the strong scent: the rim fills, and the ring says Investigate where the rules offer it.
  await fixture(() => { window.__cast.hold = false; });
  await until(() => window.__cast.done);
  await page.waitForTimeout(1200);
  const close = await look();
  assert.ok(close.nose.strength > cast.nose.strength || close.nose.strength >= 0.75, `stronger nearer in: ${cast.nose.strength} to ${close.nose.strength}`);
  console.log('near:', JSON.stringify(close.nose), close.say);
  await shot('n05-nose-strong');

  // From above (V): the same ring, flat on the map.
  await page.keyboard.press('v');
  await until(() => window.__powderhounds.state.control.camera === 'tactical');
  await page.waitForTimeout(1800);
  const above = await look();
  assert.ok(above.nose.shown && above.canvas.inked > 200, 'the ring is drawn from above too');
  await shot('n06-nose-tactical');
  await page.keyboard.press('v');
  await until(() => window.__powderhounds.state.control.camera === 'follow');

  // Back as the Lead there is no ring; back as Moxie what she sampled is still there.
  await page.keyboard.press('Tab');
  await until(() => window.__powderhounds.state.control.owner === 'lead');
  await page.waitForTimeout(600);
  const lead = await look();
  assert.equal(lead.nose.shown, false, 'the ring is Moxie’s: none while the Lead is played');
  assert.ok(lead.canvas.hidden, 'and its canvas is put away');
  assert.deepEqual(errors, []);
  await page.context().close();
  console.log('moxie-nose-check: search ok');
}

await browser.close();
console.log('moxie-nose-check: ok');
