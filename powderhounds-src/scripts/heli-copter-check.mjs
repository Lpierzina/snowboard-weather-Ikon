// Browser check for the helicopter itself, on the live game through the dev fixture: the Lead crouching under the
// turning rotor on the resort pad, the rotor heard spooling up, the snow it tears up as it lifts off (the dust-off)
// and none of it once it is up over the timber, the cockpit camera with Kai flying and the rotor heard through the
// shell, and the dust-off again as it settles on the Wild Mountain. `--captures DIR` saves a screenshot of each step.
//   node scripts/heli-copter-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, CHROME } from './tour-check.mjs';

const captures = arg('captures', null);
const devUrl = arg('url', null);
assert.ok(devUrl, 'Pass --url for the local Vite server (the flight is driven through the dev fixture)');
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? (CHROME.startsWith('/usr/local') ? '/opt/pw-browsers/chromium' : CHROME),
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
page.setDefaultTimeout(400_000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.routeWebSocket('**', () => {});
const url = new URL(devUrl);
url.searchParams.set('fixture', 'moxie');
await page.goto(url.href);
if (captures) await mkdir(captures, { recursive: true });

const until = (fn, timeout = 400_000) => page.waitForFunction(fn, null, { timeout, polling: 100 });
const fixture = (fn, a) => page.evaluate(fn, a);
const shot = async (name) => {
  if (!captures) return;
  await page.addStyleTag({ content: '.dev-perf { visibility: hidden }' });
  await page.screenshot({ path: join(captures, `${name}.jpg`), type: 'jpeg', quality: 82 });
};
const heli = () => fixture(() => {
  const hd = window.__powderhoundsFixture.hd;
  const info = window.__powderhoundsChase?.info();
  return { phase: hd.heli.phase, agl: hd.heli.agl, rotor: hd.heli.rotor, region: hd.heli.region, camera: hd.camera, subject: info?.subject ?? null, dust: info?.heli?.dust ?? 0, particles: info?.heli?.particles ?? 0 };
});

// Keep Up with Tomas, on the resort pad.
await page.locator('#start-patrol').click();
await page.locator('.seed[data-seed="HELI-DROP-TOMAS"]').click();
await until(() => window.__powderhounds.view === 'field' && !!document.querySelector('.heli'));
await page.waitForTimeout(2500);
await fixture(() => { const s = window.__powderhoundsFixture; for (let i = 0; i < 5; i++) s.dismissExplanation(); });
await page.keyboard.press('Escape').catch(() => {});

// The rotor turning on the pad and the Lead standing under it: a crouch, a hand on the helmet.
const under = await fixture(() => {
  const sim = window.__powderhoundsFixture; const s = sim.state; const hd = sim.hd;
  hd.heli.rotor = 1;
  s.player.pos = { x: hd.heli.pos.x - 40, y: hd.heli.pos.y + 25 };
  return { rotor: hd.heli.rotor };
});
assert.equal(under.rotor, 1);
await until(() => window.__powderhounds.riderPoses().includes('crouch'), 10_000);
const poses = await fixture(() => window.__powderhounds.riderPoses());
assert.ok(poses.includes('crouch'), `someone crouches under the turning rotor: ${poses.join(', ')}`);
await shot('c01-crouched-under-the-rotor');
// Out from under it, they stand again.
await fixture(() => { const sim = window.__powderhoundsFixture; sim.state.player.pos = { x: sim.hd.heli.pos.x - 400, y: sim.hd.heli.pos.y + 200 }; });
await page.waitForTimeout(600);
const away = await fixture(() => ({ poses: window.__powderhounds.riderPoses(), heard: window.__powderhounds.heard }));
const sounds = away.heard.length > 0;
if (sounds) assert.ok(away.heard.includes('rotor-loop') && away.heard.includes('rotor-out'), `the rotor is heard turning on the pad: ${away.heard.join(', ')}`);

// Moxie readied, the briefing, aboard: it spools up and lifts off, and the snow comes up under it.
const boarded = await fixture(() => {
  const sim = window.__powderhoundsFixture; const s = sim.state; const hd = sim.hd;
  hd.heli.rotor = 0;
  s.player.pos = { x: s.moxie.pos.x + 10, y: s.moxie.pos.y };
  const m = sim.readyMoxie(); sim.dismissExplanation();
  s.player.pos = { x: hd.heli.pos.x - 60, y: hd.heli.pos.y + 30 };
  const b = sim.takeBriefing(); sim.dismissExplanation();
  const r = sim.board(); sim.dismissExplanation();
  return [m.ok, b.ok, r.ok];
});
assert.deepEqual(boarded, [true, true, true]);
await until(() => { const h = window.__powderhoundsFixture.hd.heli; window.__powderhoundsFixture.dismissExplanation(); return h.agl > 4 && h.agl < 40; });
let lift = await heli();
for (let i = 0; i < 10 && lift.particles < 8; i++) {
  await page.waitForTimeout(120);
  lift = await heli();
}
assert.equal(lift.subject, 'heli', `the follow camera is on the aircraft: ${JSON.stringify(lift)}`);
assert.ok(lift.dust > 0.5, `the rotor tears up the snow as it lifts off: ${JSON.stringify(lift)}`);
assert.ok(lift.particles >= 8, `and the snow is in the air round it: ${JSON.stringify(lift)}`);
await shot('c02-dust-off');
// Up over the timber: none.
await until(() => window.__powderhoundsFixture.hd.heli.agl > 220);
await page.waitForTimeout(2500);
const high = await heli();
assert.ok(high.dust === 0, `none torn up from up here: ${JSON.stringify(high)}`);
assert.ok(high.particles === 0, `and what was is down: ${JSON.stringify(high)}`);
await shot('c03-over-the-timber');

// The cockpit: Kai flying, the rotor through the shell.
await fixture(() => { const sim = window.__powderhoundsFixture; while (sim.hd.camera !== 'cabin') sim.cycleCamera(); });
await page.waitForTimeout(1500);
const cockpit = await fixture(() => ({ camera: window.__powderhoundsFixture.hd.camera, heard: window.__powderhounds.heard }));
assert.equal(cockpit.camera, 'cabin');
if (sounds) assert.ok(cockpit.heard.includes('rotor-cabin'), `the rotor is heard from the cabin: ${cockpit.heard.join(', ')}`);
await shot('c04-cockpit');
await fixture(() => { const sim = window.__powderhoundsFixture; while (sim.hd.camera !== 'exterior') sim.cycleCamera(); });

// Down on the Wild Mountain's pad: the dust-off again as it settles.
await until(() => { const sim = window.__powderhoundsFixture; sim.dismissExplanation(); const h = sim.hd.heli; return h.region === 'wild' && (h.phase === 'landing' || h.phase === 'hover') && h.agl < 50; });
let settle = await heli();
for (let i = 0; i < 20 && settle.particles < 8; i++) {
  await page.waitForTimeout(120);
  settle = await heli();
}
assert.ok(settle.particles >= 8, `the snow comes up as it settles: ${JSON.stringify(settle)}`);
await shot('c05-settling');

assert.deepEqual(errors, []);
console.log(JSON.stringify({ poses, sounds, heard: cockpit.heard, lift, high, settle }, null, 1));
await browser.close();
