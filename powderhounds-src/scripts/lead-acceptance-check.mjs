// The Choose Your Lead acceptance walk-through, in a browser, on one profile from start to finish:
//
//   1. start the game with no Lead saved and choose the Female Lead;
//   2. play First Tracks: the Lead is drawn female and the HUD shows the female portrait;
//   3. in Settings, switch to the Male Lead during play: the male portrait at once, and the same shift carrying on;
//   4. play as Moxie and back: the Lead stays the male Lead;
//   5. reload and play the rescue with Tomas (Moxie Takes Point), the snowmobile (Valley Road Run), Snowcat Night and
//      Heli-Drop. Each starts with the Male Lead still chosen, the Lead drawn male and the male HUD portrait;
//   6. reload once more: the Male Lead is still chosen.
//
// The portraits are compared with the title cards' own: the HUD never shows one Lead's portrait for the other.
//
//   node scripts/lead-acceptance-check.mjs [--url http://127.0.0.1:5173/powderhounds/] [--shots]
//
// Against the built game by default (npm run powderhounds:build first). --shots writes pictures to e2e-output/.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { arg, outDir, serveRepo } from './tour-check.mjs';

const KEY = 'powderhounds.settings.v1';
const shots = process.argv.includes('--shots');
const results = [];
const check = (ok, label, detail = '') => {
  results.push(!!ok);
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
};
/** A CSS image as its data URL, however the browser quotes it. */
const unwrap = (s) => (s ?? '').trim().replace(/^url\(["']?/, '').replace(/["']?\)$/, '');

const lives = await serveRepo();
const base = arg('url', `${lives.origin}/powderhounds/`);
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
try {
  if (shots) mkdirSync(outDir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // Only the camera question is answered in advance, so the game goes straight to the field. No Lead is saved.
  await context.addInitScript((k) => {
    if (sessionStorage.getItem('lead-acceptance')) return;
    sessionStorage.setItem('lead-acceptance', '1');
    localStorage.setItem(k, JSON.stringify({ leadView: 'follow', cameraChosen: true, sound: false }));
  }, KEY);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  const lead = () => page.evaluate(() => window.__powderhounds.lead);
  const saved = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null')?.leadLook ?? null, KEY);
  const hud = (who) => page.evaluate((w) => getComputedStyle(document.querySelector('#hud') ?? document.body).getPropertyValue(`--portrait-${w}`), who).then(unwrap);
  const ready = () => page.waitForFunction(() => !document.querySelector('#start-patrol')?.disabled && !!window.__powderhounds, null, { timeout: 240000 });
  const cards = () => page.evaluate(() => [...document.querySelectorAll('.lead-card')].map((c) => ({
    lead: c.dataset.lead,
    checked: c.getAttribute('aria-checked'),
    portrait: getComputedStyle(c.querySelector('.lead-card__portrait')).backgroundImage,
  })));
  const shot = async (name) => { if (shots) await page.screenshot({ path: join(outDir, `lead-acceptance-${name}.jpg`), type: 'jpeg', quality: 82 }); };
  const play = async (seed) => {
    await page.click('#start-patrol');
    await page.locator(`.seed[data-seed="${seed}"]`).click({ timeout: 60000 });
    await page.waitForFunction((s) => window.__powderhounds.seed === s && !window.__powderhounds.title, seed, { timeout: 300000 });
    await page.waitForTimeout(5000);
  };
  const open = async () => {
    await page.goto(base, { waitUntil: 'domcontentloaded', timeout: 240000 });
    await ready();
  };

  // 1. Start; choose the Female Lead.
  await open();
  let c = await cards();
  const portrait = { female: unwrap(c[0]?.portrait), male: unwrap(c[1]?.portrait) };
  check(c.length === 2 && portrait.female.startsWith('data:image/png') && portrait.male.startsWith('data:image/png') && portrait.female !== portrait.male, 'the title has the two cards, each with its own portrait');
  await page.click('.lead-card[data-lead="female"]');
  check((await lead()).chosen === 'female' && (await saved()) === 'female', 'the Female Lead is chosen and saved');

  // 2. First Tracks.
  await play('FIRST-TRACKS-1001');
  check((await lead()).drawn === 'female', 'First Tracks: the Lead is drawn female');
  check((await hud('lead')) === portrait.female, 'First Tracks: the HUD shows the female portrait');
  await shot('01-first-tracks-female');

  // 3. Settings: the Male Lead, during play.
  await page.locator('.overlay [data-act="close-overlay"]').first().click({ timeout: 5000 }).catch(() => {});
  await page.locator('.tbtn[data-act="settings"]').click({ timeout: 15000 });
  await page.click('[data-act="lead-look"][data-look="male"]');
  await page.waitForFunction(() => window.__powderhounds.lead.drawn === 'male', null, { timeout: 10000 });
  await page.waitForTimeout(400);
  check((await saved()) === 'male', 'Settings: the Male Lead is saved');
  check((await hud('lead')) === portrait.male, 'Settings: the HUD shows the male portrait at once');
  check((await page.evaluate(() => window.__powderhounds.seed)) === 'FIRST-TRACKS-1001', 'Settings: the same shift carries on');
  await page.keyboard.press('Escape');
  await page.locator('.overlay [data-act="close-overlay"]').first().click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(1500);
  await shot('02-first-tracks-male');

  // 4. Moxie.
  const swap = page.locator('[data-act="switch-character"]').first();
  if (await swap.count()) {
    await swap.click();
    await page.waitForTimeout(2500);
    const label = await page.locator('[data-act="switch-character"]').first().getAttribute('aria-label');
    check(/^Switch to the Lead/.test(label ?? ''), 'Play as Moxie: Moxie is the one played', label ?? '');
    check((await lead()).drawn === 'male' && (await hud('lead')) === portrait.male, 'Play as Moxie: the Lead is still the Male Lead, and his portrait');
    await shot('03-moxie');
    await page.locator('[data-act="switch-character"]').first().click();
    await page.waitForTimeout(1500);
  } else {
    check(false, 'Play as Moxie: the switch is offered');
  }

  // 5. The other scenarios, each after a reload.
  for (const [seed, name, crew] of [
    ['HELI-DROP-POINT', 'Moxie Takes Point (the rescue with Tomas)', 'tomas'],
    ['SNOWMOBILE-ROAD', 'Valley Road Run (the snowmobile)', null],
    ['HELI-DROP-SNOWCAT', 'Snowcat Night', null],
    ['HELI-DROP-1201', 'Heli-Drop', null],
  ]) {
    await open();
    c = await cards();
    check(c[1]?.checked === 'true' && (await lead()).chosen === 'male', `${name}: after a reload the Male Lead is still chosen`);
    await play(seed);
    check((await lead()).drawn === 'male' && (await hud('lead')) === portrait.male, `${name}: the Lead is drawn male, with the male portrait`);
    if (crew) check((await hud(crew)).startsWith('data:image/png'), `${name}: Tomas has his portrait`);
    if (seed === 'HELI-DROP-SNOWCAT') check((await page.evaluate(() => window.__powderhounds.catCamera))?.driving === true, `${name}: the Lead is at the snowcat's controls`);
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(800);
    await shot(`04-${seed.toLowerCase()}`);
  }

  // 6. A last reload.
  await open();
  c = await cards();
  check(c[1]?.checked === 'true' && (await saved()) === 'male' && (await lead()).drawn === 'male', 'after a last reload the Male Lead is still chosen and drawn');
  check(errors.length === 0, 'no page errors', errors.join(' | '));
} finally {
  await browser.close();
  lives.server.close();
}
const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} checks passed`);
process.exit(passed === results.length ? 0 : 1);
