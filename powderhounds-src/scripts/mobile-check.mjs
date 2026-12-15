// The picture on a phone and on a tablet: is the action in view, or are the menus on it?
//
//   CHROME=/opt/pw-browsers/chromium node scripts/mobile-check.mjs [--url http://127.0.0.1:5173/powderhounds/] [--out dir] [--only road,moxie,point,shift] [--sizes phone-upright,phone-side,tablet-side,tablet-upright]
//
// Each episode is started by touch at a phone upright, a phone on its side and a tablet each way up, and taken to
// the part where something is happening: the sled on the road, Moxie hunting, Moxie at the slide, the shift on the
// hill. There it measures how much of the screen the HUD's panels and buttons stand on, and whether the middle of
// the picture, where the one you are playing is drawn, is clear. Then it tries the two things a finger is for here:
// the mission panel's heading opens and folds it, and a touch on the other one's portrait changes who you play.
//
// This is an emulated touchscreen in headless Chromium. It is not a phone, and says nothing of how one feels.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const URL = arg('url', 'http://127.0.0.1:5173/powderhounds/');
const OUT = arg('out', '');
const ONLY = arg('only', 'road,moxie,point,shift').split(',');
const WANT = arg('sizes', '') ? arg('sizes', '').split(',') : null;
const SIZES = [
  { key: 'phone-upright', width: 390, height: 844, layout: 'portrait', most: 0.45 },
  { key: 'phone-side', width: 844, height: 390, layout: 'landscape', most: 0.5 },
  { key: 'tablet-side', width: 1024, height: 768, layout: 'landscape', most: 0.3 },
  { key: 'tablet-upright', width: 768, height: 1024, layout: 'portrait', most: 0.3 },
];
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

let passed = 0;
const failures = [];
function ok(cond, what, detail = '') {
  if (cond) passed++;
  else failures.push(what);
  console.log(`  ${cond ? 'PASS' : 'FAIL'}  ${what}${detail ? `  (${detail})` : ''}`);
}

/**
 * What the HUD stands on. Every box in it that is drawn (a panel with a background, a button, a bar) is laid on a
 * grid of the screen: the share of the grid under one is the cover, and `middle` is the share of the middle of the
 * picture (the middle 40% across, from 35% to 70% down) that is under one.
 * A toast is on the screen for three or four seconds and is counted in the cover, but not against the middle:
 * what must stay off the middle is what stays.
 */
const cover = (page) =>
  page.evaluate(() => {
    const W = innerWidth, H = innerHeight, N = 48;
    const boxes = [];
    for (const el of document.querySelectorAll('.hud *')) {
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || Number(cs.opacity) < 0.05) continue;
      const alpha = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return 0; const p = m[1].split(/[,/ ]+/).filter(Boolean); return p.length > 3 ? Number(p[3]) : 1; };
      const drawn = alpha(cs.backgroundColor) > 0.2 || cs.backgroundImage !== 'none' || el.tagName === 'BUTTON' || el.tagName === 'CANVAS' || el.tagName === 'IMG';
      if (!drawn) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || r.right <= 0 || r.bottom <= 0 || r.left >= W || r.top >= H) continue;
      if (r.width >= W * 0.98 && r.height >= H * 0.98) continue; // A full-screen tint is weather, not a menu.
      boxes.push({ l: r.left, t: r.top, r: r.right, b: r.bottom, passing: el.closest('.hud-toasts') !== null, who: el.className?.toString().split(' ')[0] || el.tagName });
    }
    let all = 0, mid = 0, midOf = 0;
    const on = new Map();
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = ((i + 0.5) / N) * W, y = ((j + 0.5) / N) * H;
      const hit = boxes.find((b) => x >= b.l && x <= b.r && y >= b.t && y <= b.b);
      const middle = x > W * 0.3 && x < W * 0.7 && y > H * 0.35 && y < H * 0.7;
      if (middle) midOf++;
      if (hit) { all++; if (middle && !boxes.some((b) => !b.passing && x >= b.l && x <= b.r && y >= b.t && y <= b.b)) continue; if (middle) { mid++; on.set(hit.who, (on.get(hit.who) ?? 0) + 1); } }
    }
    return { all: all / (N * N), middle: mid / midOf, on: [...on.keys()].join(' ') };
  });

const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
if (OUT) await mkdir(OUT, { recursive: true });

async function open(size, seed) {
  const ctx = await browser.newContext({ viewport: { width: size.width, height: size.height }, hasTouch: true, isMobile: true, userAgent: UA, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.routeWebSocket('**', () => {});
  await page.goto(`${URL}?fixture=moxie&speed=1`);
  await page.locator('#start-patrol').tap();
  await page.locator(`.seed[data-seed="${seed}"]`).tap();
  await page.waitForTimeout(3000);
  const shot = async (name) => {
    if (!OUT) return;
    await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
    await page.screenshot({ path: join(OUT, `${seed}-${size.key}-${name}.jpg`), type: 'jpeg', quality: 72 });
  };
  /** The cards that teach the controls come up once each; a player reads them and they are gone. */
  const hints = async () => { for (let i = 0; i < 4; i++) if (!(await page.locator('.hint button').first().tap({ timeout: i ? 1200 : 3500 }).then(() => true, () => false))) break; };
  return { ctx, page, errors, shot, hints };
}

function clear(c, size, what) {
  ok(c.middle === 0, `${what}: nothing stands on the middle of the picture`, c.middle ? `${Math.round(c.middle * 100)}% under ${c.on}` : '');
  ok(c.all <= size.most, `${what}: the HUD stands on no more than ${Math.round(size.most * 100)}% of the screen`, `${Math.round(c.all * 100)}%`);
}

/** The folded panel: one row, and its heading opens and folds it. */
async function fold(page, size, what) {
  const head = page.locator('.heli--fold .tracker__head');
  const box = await page.locator('.heli--fold').boundingBox();
  ok(!!box && box.height <= 64, `${what}: the mission panel is folded to one row`, box ? `${Math.round(box.height)} px` : 'no panel');
  ok(!!box && (await head.boundingBox()).height >= 40, `${what}: its heading is big enough for a thumb`);
  await head.tap();
  await page.waitForTimeout(400);
  ok(await page.locator('.heli--fold.is-open .heli__body').count() === 1, `${what}: a touch on the heading opens it`);
  await page.locator('.heli--fold .tracker__head').tap();
  await page.waitForTimeout(400);
  ok(await page.locator('.heli--fold.is-open').count() === 0, `${what}: and another folds it again`);
}

for (const size of SIZES) {
  if (WANT && !WANT.includes(size.key)) continue;
  console.log(`\n${size.key} (${size.width} x ${size.height})`);

  if (ONLY.includes('road')) {
    const { ctx, page, errors, shot, hints } = await open(size, 'HELI-DROP-ROAD');
    ok(await page.evaluate((l) => document.querySelector('.hud').classList.contains(`hud--${l}`) && document.querySelector('.hud').classList.contains('hud--touch'), size.layout), `Layout is ${size.layout}, with the touch controls`);
    await page.evaluate(() => window.__powderhoundsFixture.skipScene());
    await page.waitForTimeout(1200);
    await hints();
    // Two thumbs: the right one holds the Gas pedal, the left one is on the stick, which only steers.
    const stick = await page.locator('.stick').boundingBox();
    const gas = await page.locator('[data-act="gas"]').boundingBox();
    const brakeBox = await page.locator('.deck--pedals [data-act="brake"]').boundingBox();
    ok(!!gas && !!brakeBox && Math.min(gas.width, gas.height, brakeBox.width, brakeBox.height) >= 48, 'Road: Gas and Brake are pedals a thumb can hold', gas && brakeBox ? `${Math.round(gas.width)}x${Math.round(gas.height)} and ${Math.round(brakeBox.width)}x${Math.round(brakeBox.height)}` : 'missing');
    const cdp = await ctx.newCDPSession(page);
    const points = { gas: { x: gas.x + gas.width / 2, y: gas.y + gas.height / 2, id: 2, radiusX: 9, radiusY: 9, force: 1 } };
    const touch = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: Object.values(points) });
    await touch('touchStart');
    // The stick pushed straight up does nothing on its own: it is the pedal that goes.
    points.stick = { x: stick.x + stick.width / 2, y: stick.y + stick.height / 2, id: 1, radiusX: 9, radiusY: 9, force: 1 };
    await touch('touchStart');
    await page.waitForTimeout(1300);
    const thumb = async (type) => { if (type === 'touchEnd') { await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [] }); } };
    ok(await page.evaluate(() => window.__powderhoundsFixture.hd.stage === 'road-out' && window.__powderhoundsFixture.hd.road.speed > 5), 'Road: the sled is under way');
    await shot('road');
    clear(await cover(page), size, 'Road');
    ok(await page.locator('section.heli').count() === 0, 'Road: the mission panel is put away; the road bar says it all');
    ok(await page.locator('.roadhud').count() === 1, 'Road: the road bar is up');
    await thumb('touchEnd', 0);
    // On to the tree wells, where the game hands you Moxie.
    await page.evaluate(() => { const sim = window.__powderhoundsFixture; for (let i = 0; i < 30 * 400 && sim.hd.stage === 'road-out'; i++) { if (sim.hd.road.scene) sim.skipScene(); else { if (i === 5) sim.seatRoadSled(sim.hd.road.of - 500, 1); sim.setSnowmobileControls({ throttle: 1, brake: 0, steer: 0 }); } sim.step(1 / 30); } if (sim.hd.road.scene) sim.skipScene(); sim.dismissExplanation(); });
    await page.waitForTimeout(3000);
    await hints();
    await page.waitForTimeout(500);
    ok(await page.evaluate(() => window.__powderhoundsFixture.state.control.owner === 'moxie'), 'Tree wells: playing Moxie');
    await shot('wells');
    clear(await cover(page), size, 'Tree wells');
    await fold(page, size, 'Tree wells');
    ok(errors.length === 0, 'Road: no page errors', errors.join(' | '));
    await ctx.close();
  }

  for (const [key, seed, name] of [['moxie', 'HELI-DROP-MOXIE', 'Day off'], ['point', 'HELI-DROP-POINT', 'Takes Point']]) {
    if (!ONLY.includes(key)) continue;
    const { ctx, page, errors, shot, hints } = await open(size, seed);
    await hints();
    await page.evaluate(() => { const sim = window.__powderhoundsFixture; sim.loadUp(); for (let t = 0; t < 500 * 30 && sim.hd.stage !== 'descent'; t++) sim.step(1 / 30); for (let t = 0; t < 60; t++) sim.step(1 / 30); sim.dismissExplanation(); });
    // Long enough for what was said on the way up to have gone from the screen.
    await page.waitForTimeout(5200);
    await hints();
    await page.waitForTimeout(500);
    ok(await page.evaluate(() => window.__powderhoundsFixture.hd.stage === 'descent'), `${name}: on the mountain`);
    await shot('descent');
    clear(await cover(page), size, name);
    await fold(page, size, name);
    ok(errors.length === 0, `${name}: no page errors`, errors.join(' | '));
    await ctx.close();
  }

  if (ONLY.includes('shift')) {
    const { ctx, page, errors, shot, hints } = await open(size, 'STORMLINE-0412');
    await page.locator('[data-act="close-overlay"]').tap({ timeout: 4000 }).catch(() => {});
    await page.evaluate(() => { const sim = window.__powderhoundsFixture; sim.decideSnowcat(true); sim.headOut(); for (let i = 0; i < 90; i++) sim.step(1 / 30); });
    await page.locator('[data-act="view"]').tap({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await hints();
    await page.waitForTimeout(500);
    const who = () => page.evaluate(() => window.__powderhoundsFixture.state.control.owner);
    ok((await who()) === 'lead', 'Shift: playing the Lead');
    await shot('shift');
    const cards = await page.evaluate(() => Array.from(document.querySelectorAll('.member--play')).map((m) => { const r = m.getBoundingClientRect(); return { who: m.dataset.who, you: m.classList.contains('is-you'), w: Math.round(r.width), h: Math.round(r.height), locked: m.getAttribute('aria-disabled') === 'true' }; }));
    ok(cards.length === 2 && cards.some((c) => c.who === 'lead' && c.you) && cards.some((c) => c.who === 'moxie' && !c.you), 'Shift: the Lead’s portrait and Moxie’s are buttons, and the Lead’s is marked', JSON.stringify(cards));
    ok(cards.every((c) => c.w >= 48 && c.h >= 48), 'Shift: each is at least 48 px each way');
    await page.locator('.member--play[data-who="moxie"]').tap();
    await page.waitForTimeout(1500);
    ok((await who()) === 'moxie', 'Shift: a touch on Moxie’s portrait and you are Moxie');
    ok(await page.locator('.member--play[data-who="moxie"].is-you').count() === 1, 'Shift: and hers is the one marked');
    await hints();
    await shot('shift-moxie');
    clear(await cover(page), size, 'Shift as Moxie');
    await page.locator('.member--play[data-who="lead"]').tap();
    await page.waitForTimeout(1500);
    ok((await who()) === 'lead', 'Shift: a touch on the Lead’s and you are the Lead again');
    ok(errors.length === 0, 'Shift: no page errors', errors.join(' | '));
    await ctx.close();
  }
}

await browser.close();
console.log(`\n${passed} of ${passed + failures.length} mobile checks passed`);
if (failures.length) { console.log(failures.map((f) => `  - ${f}`).join('\n')); process.exit(1); }
