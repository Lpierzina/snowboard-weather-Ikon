// Browser check for First-Person, on the live game through the dev fixture: on Titan Mountain the Lead's camera steps
// Third-Person, Elevated, Tactical, First-Person with C, and in First-Person the lens is at the Lead's eyes with their own
// figure left out; played as Moxie, C steps behind her, from above, and her own eyes. `--captures DIR` saves a picture
// of each. Then on a phone held upright, touch only, on Keep Up with Tomas: First-Person by the Camera button, ski tips at
// the foot of the view, and a Tuck button beside the brake that a second thumb holds while the first steers.
//   node scripts/first-person-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, devices } from 'playwright-core';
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

const page = await context.newPage();
page.setDefaultTimeout(300_000);
page.on('pageerror', (e) => errors.push(e.message));
await page.routeWebSocket('**', () => {});
const url = new URL(devUrl);
url.searchParams.set('fixture', 'moxie');
await page.goto(url.href);
await page.locator('#start-patrol').click();
await page.locator('.seed[data-seed="HELI-DROP-TITAN"]').click();
await page.waitForFunction(() => window.__powderhounds.view === 'field' && !!document.querySelector('.heli'), null, { timeout: 300_000, polling: 200 });
const until = (fn, timeout = 300_000) => page.waitForFunction(fn, null, { timeout, polling: 50 });
const fixture = (fn, a) => page.evaluate(fn, a);
const shot = async (name) => {
  if (!captures) return;
  await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  await page.screenshot({ path: join(captures, `${name}.jpg`), type: 'jpeg', quality: 84 });
};
const chase = () => fixture(() => {
  const c = window.__powderhounds.fieldPerformance?.chase;
  return { mode: window.__powderhounds.leadCamera.mode, active: c?.active, subject: c?.subject, eyes: c?.eyes ?? null, eye: c?.eye ?? null, fov: c?.fov, pitch: c?.pitch };
});

await fixture(() => window.__powderhoundsFixture.skipTitanScene());
await until(() => !!window.__powderhoundsFixture.hd.titan?.board, 120_000);
const chosen = await fixture(() => window.__powderhoundsFixture.chooseTitanPad('west-shoulder-lz'));
assert.ok(chosen.ok, JSON.stringify(chosen));
await until(() => window.__powderhoundsFixture.hd.stage === 'descent' && window.__powderhoundsFixture.hd.titan?.scene?.id === 'reveal');
await fixture(() => window.__powderhoundsFixture.skipTitanScene());
await until(() => !window.__powderhoundsFixture.hd.titan?.scene);
await until(() => window.__powderhounds.fieldPerformance?.chase?.active && window.__powderhounds.fieldPerformance.chase.subject === 'lead');
// The riding tutorial holds the whole HUD up while it is open: it is read and put away first.
const gotIt = page.locator('button', { hasText: 'Got it' });
if (await gotIt.count()) await gotIt.first().click();

// C round the Lead's cameras: Third-Person, the two from above, First-Person.
const order = [(await chase()).mode];
for (let i = 0; i < 3; i++) {
  await page.keyboard.press('KeyC');
  await page.waitForTimeout(150);
  order.push((await chase()).mode);
}
assert.deepEqual(order, ['follow', 'elevated', 'tactical', 'first'], `C steps the cameras: ${order}`);
await until(() => window.__powderhounds.fieldPerformance?.chase?.eyes === 'lead');
await page.waitForTimeout(800);
const standing = await chase();
console.log(JSON.stringify({ standing }));
const player = await fixture(() => window.__powderhoundsFixture.state.player.pos);
assert.ok(Math.hypot(standing.eye.at[0] - player.x, standing.eye.at[1] - player.y) < 6, `the lens is where the Lead is: ${JSON.stringify({ standing, player })}`);
await shot('fp01-lead-first-standing');

// Riding: down the fall line, the eyes go with them.
await fixture(() => {
  const sim = window.__powderhoundsFixture;
  const step = sim.step.bind(sim);
  window.__held = false;
  sim.step = (dt) => {
    if (window.__held) return;
    if (sim.state.control.owner === 'lead') { sim.setMoveInput({ x: 0.15, y: 1 }, { carve: null, tuck: 1 }); sim.setBrake(false); }
    const n = Math.max(1, Math.ceil(dt / (1 / 60)));
    for (let i = 0; i < n; i++) step(dt / n);
  };
});
await until(() => (window.__powderhoundsFixture.state.player.ride?.speed ?? 0) > 90 || !!window.__powderhoundsFixture.state.player.ride?.down, 120_000);
await page.waitForTimeout(300);
await fixture(() => { window.__held = true; });
await page.waitForTimeout(500);
const riding = await chase();
console.log(JSON.stringify({ riding, speed: await fixture(() => window.__powderhoundsFixture.state.player.ride?.speed) }));
await shot('fp02-lead-first-riding');
const lens = await fixture(() => ({ view: window.__powderhounds.eyes?.view, tips: window.__powderhounds.eyes?.tips, gear: window.__powderhoundsFixture.state.player.gear, tint: getComputedStyle(document.querySelector('.eyes-tint')).display, hud: document.querySelector('.hud').className }));
console.log(JSON.stringify({ lens }));
assert.equal(lens.view, 'goggles', 'through the goggles');
// On skis (the default), the Lead sees two ski tips at the foot of the view, not a board.
assert.equal(lens.gear, 'ski', 'riding on skis');
assert.equal(lens.tips, 'ski', 'the ski tips are drawn at the foot of the view');
assert.equal(lens.tint, 'block', 'the lens colour is over the picture');
assert.match(lens.hud, /hud--eyes/, 'the HUD steps back');

// What the goggles pick out: put the Lead above a tree well, a fallen trunk and one of the walls nobody survives, in
// turn, held still, and read what is marked on the lens.
const marked = {};
for (const what of ['well', 'downfall', 'cliff']) {
  const placed = await fixture(async (what) => {
    const titan = await import('/powderhounds/src/sim/titan-mountain.ts');
    const hazards = await import('/powderhounds/src/sim/titan-hazards.ts');
    const s = window.__powderhoundsFixture.state;
    let target;
    if (what === 'well') target = titan.titanScenery().find((q) => titan.hasWell(q) && q.pos.y > 4000)?.pos;
    else if (what === 'downfall') target = titan.titanDebris().find((d) => d.kind === 'log' && d.a.y > 4000)?.a;
    else { const c = hazards.TITAN_CLIFFS[0]; const e = c.edge[Math.floor(c.edge.length / 2)]; target = { x: e.x - c.toward.x * 1, y: e.y - c.toward.y * 1 }; }
    if (!target) return null;
    const back = what === 'cliff' ? 180 : 70;
    s.player.pos = { x: target.x, y: target.y - back };
    if (s.player.ride) { s.player.ride.heading = Math.PI / 2; s.player.ride.speed = 60; s.player.ride.air = null; }
    return target;
  }, what);
  assert.ok(placed, `found a ${what} to look at`);
  await page.waitForTimeout(900);
  const seen = await fixture(() => window.__powderhounds.eyes.lens);
  marked[what] = seen.filter((m) => m.kind === what);
  await shot(`fp02${what === 'well' ? 'a' : what === 'downfall' ? 'b' : 'c'}-goggles-${what}`);
}
console.log(JSON.stringify({ marked }));
assert.ok(marked.well.length > 0, 'a tree well marked');
assert.ok(marked.downfall.length > 0, 'downfall marked');
assert.ok(marked.cliff.some((m) => /too big/.test(m.label)), 'the cliff too big marked');

// The Ice Blue lens, picked in Settings mid-run.
await page.locator('.topbtns [data-act="settings"]').click();
await page.locator('[data-act="lens"][data-tint="blue"]').click();
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
await shot('fp03-lead-first-ice-blue');

// O on the go: Down, Up, Auto. Up, there is no lens, and riding the wind and snow get in the eyes, in every camera.
await page.keyboard.press('KeyO');
await fixture(() => { window.__held = false; });
await until(() => window.__powderhounds.eyes?.bare > 0.3, 60_000);
await fixture(() => { window.__held = true; });
await page.waitForTimeout(400);
const bare = await fixture(() => ({ ...window.__powderhounds.eyes, goggles: window.__powderhounds.lead.goggles, tint: getComputedStyle(document.querySelector('.eyes-tint')).display, blur: document.querySelector('.eyes-blur').style.backdropFilter }));
console.log(JSON.stringify({ bare }));
assert.equal(bare.goggles, 'off');
assert.equal(bare.view, 'bare', 'no lens with the goggles up');
assert.equal(bare.tint, 'none');
assert.match(bare.blur, /blur\(/, 'the picture smeared');
await shot('fp04-lead-first-goggles-up');
// Third-Person, goggles still up: just as hard to see.
await page.keyboard.press('KeyC');
await page.waitForTimeout(150);
await fixture(() => { window.__held = false; });
await page.waitForTimeout(600);
await fixture(() => { window.__held = true; });
await page.waitForTimeout(300);
const behind = await fixture(() => ({ ...window.__powderhounds.eyes, mode: window.__powderhounds.leadCamera.mode }));
console.log(JSON.stringify({ behind }));
assert.equal(behind.mode, 'follow');
assert.ok(behind.bare > 0.3, 'bare eyes in Third-Person too');
await shot('fp05-third-person-goggles-up');
await page.keyboard.press('KeyO');
await page.waitForTimeout(100);
assert.equal(await fixture(() => window.__powderhounds.lead.goggles), 'auto', 'O again: Auto');
await page.keyboard.press('KeyO');
await page.waitForTimeout(100);
assert.equal(await fixture(() => window.__powderhounds.lead.goggles), 'on', 'O again: Down');
await fixture(() => { window.__held = false; });

// Moxie: Tab to play her, then V round her cameras (behind her, from above) to her own eyes.
await page.keyboard.press('Tab');
await until(() => window.__powderhoundsFixture.state.control.owner === 'moxie', 30_000);
const dogCams = [];
const dogCam = () => fixture(() => ({ camera: window.__powderhoundsFixture.state.control.camera, eyes: window.__powderhounds.fieldPerformance?.chase?.eyes ?? null, subject: window.__powderhounds.fieldPerformance?.chase?.subject, aboard: window.__powderhoundsFixture.state.moxie.aboard }));
dogCams.push(await dogCam());
for (let i = 0; i < 2; i++) {
  await page.keyboard.press('KeyV');
  await page.waitForTimeout(400);
  dogCams.push(await dogCam());
}
console.log(JSON.stringify({ dogCams }));
assert.deepEqual(dogCams.map((d) => d.camera), ['follow', 'tactical', 'follow'], 'V steps her cameras');
await until(() => window.__powderhounds.fieldPerformance?.chase?.eyes === 'moxie', 30_000);
// Changing places brings the whole HUD up for a moment; then it steps back for her.
await until(() => document.querySelector('.hud').classList.contains('hud--eyes-dog'), 30_000);
await page.waitForTimeout(600);
const dog = await fixture(() => ({ ...window.__powderhounds.eyes, chase: window.__powderhounds.fieldPerformance.chase.eye, moxie: window.__powderhoundsFixture.state.moxie.pos, hud: document.querySelector('.hud').className }));
console.log(JSON.stringify({ dog }));
assert.equal(dog.view, 'dog');
assert.ok(dog.chase.at[2] > 0, 'her eyes are placed');
assert.ok(dog.sense.some((m) => m.kind === 'lead') && dog.sense.some((m) => m.kind === 'bottom'), `she knows where the Lead and the bottom are: ${JSON.stringify(dog.sense)}`);
await shot('fp06-moxie-eyes');

// --- a phone, touch only: First-Person on Keep Up with Tomas, and a tuck under a thumb ----------------------------
// A play-test on a phone in First-Person found skis showing as a snowboard and no way to tuck. Taps only: a key press
// under touch emulation flips the HUD to its desktop layout.
{
  const phone = await browser.newContext({ ...devices['Pixel 7'] });
  const pp = await phone.newPage();
  pp.setDefaultTimeout(300_000);
  pp.on('pageerror', (e) => errors.push(e.message));
  await pp.routeWebSocket('**', () => {});
  const at = new URL(devUrl);
  at.searchParams.set('fixture', 'moxie');
  await pp.goto(at.href);
  const run = (fn, a) => pp.evaluate(fn, a);
  const wait = (fn, timeout = 120_000) => pp.waitForFunction(fn, null, { timeout, polling: 50 });
  await pp.locator('#start-patrol').tap();
  await pp.locator('.seed[data-seed="HELI-DROP-TOMAS"]').tap();
  await wait(() => window.__powderhounds.view === 'field' && !!document.querySelector('.heli'), 300_000);
  // The helipad's errands done through the fixture; the run itself is played by touch.
  await run(() => {
    const sim = window.__powderhoundsFixture; const s = sim.state; const hd = sim.hd;
    for (let i = 0; i < 5; i++) sim.dismissExplanation();
    s.player.pos = { x: s.moxie.pos.x + 10, y: s.moxie.pos.y };
    sim.readyMoxie(); sim.dismissExplanation();
    s.player.pos = { x: hd.heli.pos.x - 60, y: hd.heli.pos.y + 30 };
    sim.takeBriefing(); sim.dismissExplanation(); sim.board(); sim.dismissExplanation();
  });
  for (let i = 0; i < 400; i++) {
    const stage = await run(() => { const sim = window.__powderhoundsFixture; sim.dismissExplanation(); if (!sim.checkSkip()) sim.skipFlight(); return sim.hd.stage; });
    if (stage === 'descent') break;
    await pp.waitForTimeout(500);
  }
  await wait(() => !!window.__powderhoundsFixture.hd.tomas?.startedAt);
  for (let i = 0; i < 5 && (await run(() => window.__powderhounds.leadCamera.mode)) !== 'first'; i++) {
    await pp.locator('[data-act="lead-camera-next"]').first().tap();
    await pp.waitForTimeout(500);
  }
  await wait(() => window.__powderhounds.leadCamera.mode === 'first' && window.__powderhounds.eyes?.view === 'goggles', 30_000);
  await wait(() => window.__powderhounds.eyes?.tips === 'ski', 30_000);
  const kit = await run(() => ({ gear: window.__powderhoundsFixture.state.player.gear, tips: window.__powderhounds.eyes.tips, hud: document.querySelector('.hud').className }));
  console.log(JSON.stringify({ phoneKit: kit }));
  assert.equal(kit.gear, 'ski', 'on skis by default');
  assert.equal(kit.tips, 'ski', 'two ski tips at the foot of the First-Person view on a phone');
  assert.match(kit.hud, /hud--touch|hud--compact|hud--eyes/, 'the touch HUD is up');
  // Standing, there is nothing to tuck for.
  assert.equal(await pp.locator('.deck [data-act="tuck"]').count(), 0, 'no Tuck standing still');

  // One thumb on the stick, pushed ahead: down the hill.
  const cdp = await phone.newCDPSession(pp);
  const fingers = new Map();
  const touch = (type, leaving) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: (leaving ?? [...fingers.values()]).map((f) => ({ ...f, radiusX: 9, radiusY: 9, force: 1 })) });
  const box = async (sel) => { const b = await pp.locator(sel).first().boundingBox(); assert.ok(b, `${sel} on screen`); return { x: b.x + b.width / 2, y: b.y + b.height / 2, r: b.width / 2 }; };
  const stick = await box('.stick');
  fingers.set(1, { id: 1, x: stick.x, y: stick.y });
  await touch('touchStart');
  for (let i = 1; i <= 6; i++) { fingers.get(1).y = stick.y - stick.r * 0.13 * i; await touch('touchMove'); await pp.waitForTimeout(16); }
  await wait(() => !!document.querySelector('.deck [data-act="tuck"]') && (window.__powderhoundsFixture.state.player.ride?.speed ?? 0) > 30, 60_000);
  const before = await run(() => ({ speed: window.__powderhoundsFixture.state.player.ride.speed, tuck: window.__powderhoundsFixture.state.player.ride.tuck, quick: [...document.querySelectorAll('.deck__quick [data-act]')].map((e) => e.dataset.act) }));
  console.log(JSON.stringify({ going: before }));
  assert.ok(before.quick.includes('tuck') && before.quick.includes('brake'), `Tuck sits beside the brake once going: ${before.quick}`);
  assert.ok(before.tuck < 0.2, 'standing up before Tuck is held');
  // A thumb-sized target, on screen, clear of every other one by at least 3.5 px.
  const room = await run(() => {
    const boxes = [...document.querySelectorAll('#hud [data-act], #hud .stick')].map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ el, r }) => r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden' && r.bottom > 0 && r.top < innerHeight)
      .map(({ el, r }) => ({ name: el.classList.contains('stick') ? 'stick' : el.dataset.act, x: r.left, y: r.top, w: r.width, h: r.height }));
    const t = boxes.find((b) => b.name === 'tuck');
    const near = boxes.filter((b) => b !== t).map((b) => ({ name: b.name, gap: Math.max(b.x - (t.x + t.w), t.x - (b.x + b.w), b.y - (t.y + t.h), t.y - (b.y + b.h)) }));
    return { w: t.w, h: t.h, inside: t.x >= 0 && t.y >= 0 && t.x + t.w <= innerWidth && t.y + t.h <= innerHeight, closest: near.sort((a, b) => a.gap - b.gap)[0] };
  });
  console.log(JSON.stringify({ tuckRoom: room }));
  assert.ok(room.w >= 48 && room.h >= 48 && room.inside, `Tuck is 48 px or more and on screen: ${room.w} x ${room.h}`);
  assert.ok(room.closest.gap >= 3.5, `Tuck is clear of ${room.closest.name}: ${room.closest.gap} px`);
  // A second thumb holds Tuck while the first steers.
  const tuckAt = await box('.deck [data-act="tuck"]');
  fingers.set(2, { id: 2, x: tuckAt.x, y: tuckAt.y });
  await touch('touchStart');
  await wait(() => (window.__powderhoundsFixture.state.player.ride?.tuck ?? 0) > 0.6, 30_000);
  await pp.waitForTimeout(400);
  const held = await run(() => ({ tuck: window.__powderhoundsFixture.state.player.ride.tuck, speed: window.__powderhoundsFixture.state.player.ride.speed, pressed: document.querySelector('.deck [data-act="tuck"]')?.getAttribute('aria-pressed'), eye: window.__powderhounds.fieldPerformance?.chase?.eye?.at?.[2] }));
  console.log(JSON.stringify({ held }));
  assert.ok(held.tuck > 0.6, 'held, the Lead is down in a tuck');
  assert.equal(held.pressed, 'true', 'the Tuck button is lit while held');
  if (captures) await pp.screenshot({ path: join(captures, 'fp07-phone-tuck.jpg'), type: 'jpeg', quality: 84 });
  // Let go of Tuck, keep steering: the Lead stands up again.
  const lift = fingers.get(2);
  fingers.delete(2);
  await touch('touchEnd', [lift]);
  await wait(() => (window.__powderhoundsFixture.state.player.ride?.tuck ?? 1) < 0.2, 30_000);
  const after = await run(() => ({ tuck: window.__powderhoundsFixture.state.player.ride?.tuck, held: window.__powderhounds.state && document.querySelector('.deck [data-act="tuck"]')?.getAttribute('aria-pressed') }));
  console.log(JSON.stringify({ released: after }));
  assert.notEqual(after.held, 'true', 'the Tuck button goes dark when let go');
  const stickUp = fingers.get(1);
  fingers.delete(1);
  await touch('touchEnd', [stickUp]);
  await phone.close();
}

console.log(JSON.stringify({ errors }));
assert.deepEqual(errors, [], 'no page errors');
await browser.close();
