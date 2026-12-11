// Screenshots of the Wild Mountain freeride for review: the follow camera at the summit with the minimap, a lethal
// cliff and its warning, a small drop aired with a trick, the downed timber, the AI Lead while Moxie is played, and
// the end of an expedition after a fall from a cliff.
//
// This is a capture script, not a test. To frame each picture it puts the Lead where the picture is taken, through
// the dev fixture, with the riding model doing the rest; tests/heli-freeride.spec.ts and scripts/heli-check.mjs are
// where the rules are checked. Every placement is printed.
//   node scripts/heli-freeride-captures.mjs --url http://127.0.0.1:5173/powderhounds/ --captures DIR
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
const devUrl = arg('url', null);
assert.ok(devUrl && captures, 'Pass --url for the local Vite server and --captures DIR');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? (CHROME.startsWith('/usr/local') ? '/opt/pw-browsers/chromium' : CHROME),
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })).newPage();
page.setDefaultTimeout(180_000);
await page.routeWebSocket('**', () => {});
function installController() {
  const pad = (window.moxiePad = { axes: [0, 0, 0, 0], buttons: Array(17).fill(0), rumble: [] });
  Object.defineProperty(navigator, 'getGamepads', {
    value: () => [{
      index: 0, id: 'Xbox simulated', connected: true, mapping: 'standard', axes: pad.axes,
      buttons: pad.buttons.map((value) => ({ value, pressed: value >= 0.5, touched: value > 0 })),
      timestamp: performance.now(),
      vibrationActuator: { effects: ['dual-rumble'], type: 'dual-rumble', playEffect(type, o) { pad.rumble.push({ type, ...o, at: performance.now() }); return Promise.resolve('complete'); }, reset() { return Promise.resolve('complete'); } },
    }],
  });
}
await page.addInitScript(installController);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (/switch refused/.test(m.text())) console.log(m.text()); });
const url = new URL(devUrl);
url.searchParams.set('fixture', 'moxie');
// Full quality on the software renderer runs about a frame a second here; `--full` asks for it anyway.
if (process.argv.includes('--full')) url.searchParams.set('chase-quality', 'full');
await page.goto(url.href);
await mkdir(captures, { recursive: true });
const frames = (count = 2) => page.evaluate(async (count) => { for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame); }, count);
const shot = async (name) => {
  await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  await page.screenshot({ path: join(captures, `${name}.jpg`), type: 'jpeg', quality: 84 });
  console.log('capture', name);
};
const until = (fn, value, timeout = 120_000) => page.waitForFunction(fn, value, { timeout, polling: 100 });

await page.locator('#start-patrol').click();
await page.locator('.seed[data-seed="HELI-DROP-1201"]').click();
await until(() => window.__powderhounds?.view === 'field' && !!window.__powderhoundsFixture?.hd);
// The helipad and the flight, as the sim tests play them; then the summit.
await page.evaluate(async () => {
  const sim = window.__powderhoundsFixture;
  const drive = await import('/powderhounds/tests/heli-drive.ts');
  drive.doChecklist(sim);
  drive.flyToRouteBoard(sim, false);
  sim.chooseRoute('glacier-bowl');
});
// The wild camera is built during the flight; give the scene the frames to finish it before the descent.
await until(() => window.__powderhoundsFixture.hd.stage === 'descent' || window.__powderhoundsFixture.hd.heli.phase === 'hover', null);
await page.evaluate(async () => {
  const sim = window.__powderhoundsFixture;
  const drive = await import('/powderhounds/tests/heli-drive.ts');
  drive.waitForDescent(sim);
});
await page.evaluate(() => { window.moxiePad.axes = [0, 0, 0.6, 0]; });
await frames(4);
await page.evaluate(() => { window.moxiePad.axes = [0, 0, 0, 0]; });
await until(() => window.__powderhounds.leadCamera.shown, null, 180_000);
await frames(30);
await shot('f01-summit-follow-minimap');

/** Put the Lead at a point, facing a way, stopped on their skis, and let the camera settle behind them. */
async function place(label, at, facing, settle = 40) {
  console.log('placed', label, JSON.stringify(at));
  await page.evaluate(({ at, facing }) => {
    const sim = window.__powderhoundsFixture;
    const p = sim.state.player;
    p.pos = { ...at };
    p.facing = { ...facing };
    if (p.ride) {
      p.ride.pos = { ...at };
      p.ride.heading = Math.atan2(facing.y, facing.x);
      p.ride.speed = 0;
    }
  }, { at, facing });
  await frames(settle);
}

const hazards = await page.evaluate(async () => {
  const h = await import('/powderhounds/src/sim/wild-hazards.ts');
  const w = await import('/powderhounds/src/sim/wild-mountain.ts');
  const debris = w.wildDebris();
  return { cliffs: h.LETHAL_CLIFFS, drops: h.WILD_DROPS, log: debris.find((d) => d.kind === 'log' && Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) > 60) };
});

// A lethal cliff, from its safe side: the lip, the drop beyond, and the warning.
{
  const c = hazards.cliffs.find((x) => x.id === 'bowl-sidewall');
  const mid = c.edge[Math.floor(c.edge.length / 2)];
  await place('above the Glacier Bowl sidewall, 30 units from the lip', { x: mid.x - c.toward.x * 30, y: mid.y - c.toward.y * 30 }, { x: c.toward.x * 0.8, y: 0.6 });
  await shot('f02-cliff-warning');
}

// A small drop aired, with a trick in the air and the landing it makes.
{
  const d = hazards.drops.find((x) => x.id === 'apron-ledge');
  await place('above Apron Ledge, 40 units up the run-in', { x: d.lip.x - d.forward.x * 40, y: d.lip.y - d.forward.y * 40 }, d.forward, 1);
  // Ridden with the pad as a player would: RT held to tuck and run straight, A at the lip (A jumps at a takeoff) and
  // A again in the air for the trick.
  // Software WebGL draws about ten frames a second here, which is most of a small drop's flight in one frame. For
  // this sequence the sim's step is scaled to a quarter, as `?speed=0.25` does, so the pad is read every few hundredths of a second as it would be at
  // full frame rate. The physics and the input path are unchanged; the speed goes back after the landing.
  await page.evaluate(() => {
    const sim = window.__powderhoundsFixture;
    const step = Object.getPrototypeOf(sim).step;
    sim.step = (dt) => step.call(sim, dt * 0.25);
  });
  await page.evaluate((d) => { window.__powderhoundsFixture.state.player.ride.speed = d.minSpeed + 6; }, d);
  const atLip = await page.evaluate(async (d) => {
    const sim = window.__powderhoundsFixture;
    const pad = window.moxiePad;
    pad.buttons[7] = 1;
    const start = performance.now();
    while (performance.now() - start < 90_000) {
      const p = sim.state.player;
      if (p.ride?.air) return 'flew';
      const along = (p.pos.x - d.lip.x) * d.forward.x + (p.pos.y - d.lip.y) * d.forward.y;
      // A pop about five units before the lip carries the half second a grab wants; the page reads the pad a frame
      // or two after the press, so it goes down a little earlier.
      if (along > -8) {
        pad.buttons[0] = 1;
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
        pad.buttons[0] = 0;
        return 'lip';
      }
      await new Promise(requestAnimationFrame);
    }
    return 'never';
  }, d);
  console.log('run-in reached', atLip);
  console.log('state', JSON.stringify(await page.evaluate(() => {
    const g = window.__powderhounds;
    const sim = window.__powderhoundsFixture;
    return { pos: sim.state.player.pos, speed: sim.state.player.ride?.speed, paused: sim.state.paused, view: g.view, controller: g.controller, clock: sim.state.clock.shift, mode: sim.state.player.mode, order: sim.hd.order, stage: sim.hd.stage, fatal: sim.hd.freeride.fatal };
  })));
  let air = { tricked: false, flew: false };
  // In the air, A as soon as a trick can start: the flight is short.
  air = await page.evaluate(async () => {
    const sim = window.__powderhoundsFixture;
    const pad = window.moxiePad;
    const start = performance.now();
    let flew = false;
    while (performance.now() - start < 60_000) {
      const ride = sim.state.player.ride;
      flew ||= !!ride?.air;
      if (ride?.trick) {
        pad.buttons[0] = 0;
        return { flew, tricked: true, name: ride.trick.id, height: ride.air?.height ?? 0 };
      }
      if (flew && !ride?.air) break;
      // A goes down on the first frame a trick can start (the press is the edge) and stays down through it.
      pad.buttons[0] = sim.canTrickRide() ? 1 : 0;
      await new Promise(requestAnimationFrame);
    }
    pad.buttons[0] = 0;
    return { flew, tricked: false };
  });
  console.log('trick', JSON.stringify(air));
  await frames(2);
  await shot('f03-drop-trick-air');
  await until(() => !!window.__powderhoundsFixture.hd.freeride.lastTrick, null, 30_000).catch(() => {});
  await page.evaluate(() => { window.moxiePad.buttons[7] = 0; });
  await frames(6);
  await shot('f04-drop-landing');
  console.log('landed', JSON.stringify(await page.evaluate(() => window.__powderhoundsFixture.hd.freeride.lastTrick)));
  await page.evaluate(() => { delete window.__powderhoundsFixture.step; });
}

// Downed timber in the glades, across the way.
{
  const l = hazards.log;
  const mid = { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 };
  const n = { x: -(l.b.y - l.a.y), y: l.b.x - l.a.x };
  const len = Math.hypot(n.x, n.y);
  const dir = n.y > 0 ? { x: n.x / len, y: n.y / len } : { x: -n.x / len, y: -n.y / len };
  await place('in the timber, 40 units above a fallen trunk', { x: mid.x - dir.x * 40, y: mid.y - dir.y * 40 }, dir);
  await shot('f05-downed-timber');
}

// Moxie played: the AI Lead carries on down the line.
{
  const c = hazards.cliffs[0];
  void c;
  await place('back on the Glacier Bowl line below Bowl Rim', { x: 1430, y: 1700 }, { x: 0, y: 1 }, 10);
  await page.evaluate(() => {
    const sim = window.__powderhoundsFixture;
    sim.state.moxie.pos = { x: sim.state.player.pos.x + 20, y: sim.state.player.pos.y - 10 };
    if (sim.hd.decision) sim.decide(sim.hd.decision.options[0].id);
    const r = sim.switchCharacter();
    if (!r.ok) console.log('switch refused', r.reason ?? JSON.stringify(r));
  });
  await frames(80);
  await shot('f06-moxie-ai-lead');
  const lead = await page.evaluate(() => ({ owner: window.__powderhoundsFixture.state.control.owner, ai: window.__powderhoundsFixture.hd.aiLead, pos: window.__powderhoundsFixture.state.player.pos }));
  console.log('ai lead', JSON.stringify(lead));
  await page.evaluate(() => window.__powderhoundsFixture.switchCharacter());
  await frames(30);
}

// The end of an expedition: the Lead over the lip of a lethal cliff.
{
  const c = hazards.cliffs.find((x) => x.id === 'bowl-sidewall');
  const mid = c.edge[Math.floor(c.edge.length / 2)];
  await place('over the Glacier Bowl sidewall lip', { x: mid.x + c.toward.x * 12, y: mid.y + c.toward.y * 12 }, c.toward, 20);
  await until(() => !!window.__powderhoundsFixture.hd.freeride.fatal, null, 30_000);
  await frames(20);
  await shot('f07-expedition-ended');
}

assert.deepEqual(errors, [], 'no page errors');
console.log('heli-freeride-captures: ok');
await browser.close();
