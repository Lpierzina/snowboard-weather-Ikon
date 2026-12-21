// Choose Your Lead, through the browser: the two cards on the title screen and the Lead Appearance picker in
// Settings, by keyboard, mouse, touch and a simulated Xbox controller; the choice saved and still there after a
// reload; a saved value that is not one of the two falling back to the female Lead; the HUD's portrait following the
// choice; and nothing about the shift changing with it. Then the patrol's Goggles (on by default) and Lens pickers in
// Settings: each saved, drawn on the HUD's portraits at once, and still set after a reload.
//
//   node scripts/lead-select-check.mjs [--url http://127.0.0.1:5173/powderhounds/]
//
// Against the built game by default (npm run powderhounds:build first), served the way the other checks serve it.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { arg, serveRepo } from './tour-check.mjs';

const KEY = 'powderhounds.settings.v1';
const B = { a: 0, b: 1, left: 14, right: 15, up: 12, down: 13 };

function installController() {
  const sim = window.testPad = { connected: true, axes: [0, 0, 0, 0], buttons: Array(17).fill(0), reads: 0 };
  Object.defineProperty(navigator, 'getGamepads', { value: () => {
    sim.reads++;
    return sim.connected ? [{
      index: 0, id: 'Xbox simulated', connected: true, mapping: 'standard', axes: sim.axes,
      buttons: sim.buttons.map((value) => ({ value, pressed: value >= 0.5, touched: value > 0 })), timestamp: performance.now(),
    }] : [];
  } });
}

async function press(page, button, frames = 2) {
  for (const value of [1, 0]) {
    const target = await page.evaluate(({ b, v, f }) => {
      window.testPad.buttons[b] = v;
      return window.testPad.reads + f;
    }, { b: B[button], v: value, f: frames });
    await page.waitForFunction((n) => window.testPad.reads >= n, target, { timeout: 15000 });
  }
}

const results = [];
const check = (ok, label, detail = '') => {
  results.push({ ok: !!ok, label });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
};

const cards = (page) => page.evaluate(() => [...document.querySelectorAll('.lead-card')].map((c) => ({
  lead: c.dataset.lead,
  checked: c.getAttribute('aria-checked'),
  tab: c.tabIndex,
  chosen: c.classList.contains('is-chosen'),
  portrait: getComputedStyle(c.querySelector('.lead-card__portrait')).backgroundImage,
  focused: document.activeElement === c,
  rect: c.getBoundingClientRect().toJSON(),
})));
const lead = (page) => page.evaluate(() => window.__powderhounds.lead);
const saved = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null')?.leadLook ?? null, KEY);
const ready = (page) => page.waitForFunction(() => !document.querySelector('#start-patrol')?.disabled && !!window.__powderhounds, null, { timeout: 180000 });

const lives = await serveRepo();
const base = arg('url', `${lives.origin}/powderhounds/`);
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--enable-unsafe-swiftshader'] });
try {
  // --- keyboard and mouse, then a reload ----------------------------------------------------------------------
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base);
    await ready(page);
    let c = await cards(page);
    check(c.length === 2 && c[0].lead === 'female' && c[1].lead === 'male', 'two cards, Female Lead then Male Lead');
    check(c[0].checked === 'true' && c[1].checked === 'false' && c[0].chosen && !c[1].chosen, 'with nothing saved the female Lead is chosen');
    check(c.every((x) => x.portrait.startsWith('url("data:image/png')) && c[0].portrait !== c[1].portrait, 'each card shows its own portrait', c.map((x) => `${x.portrait.length} chars`).join(' / '));
    check(await page.evaluate(() => document.activeElement?.id === 'start-patrol'), 'Start Patrol keeps the focus, so Enter still starts at once');
    check(await page.evaluate(() => document.querySelector('.title__cards')?.getAttribute('role') === 'radiogroup' && !!document.querySelector('#choose-lead')), 'the cards are a labelled radio group');
    const button = await page.evaluate(() => document.querySelector('#start-patrol').getBoundingClientRect().toJSON());
    check(c.every((x) => x.rect.y + x.rect.height <= button.y), 'the cards sit above Start Patrol', `${Math.round(c[0].rect.y + c[0].rect.height)} <= ${Math.round(button.y)}`);

    // Choosing the Lead already in use still saves it: a player who picks the default has made a choice.
    const before = await saved(page);
    await page.click('.lead-card[data-lead="female"]');
    check((await saved(page)) === 'female' && (await lead(page)).drawn === 'female', 'a click on the female card, already chosen, saves her', `saved before: ${before}`);
    await page.focus('#start-patrol');

    await page.keyboard.press('Shift+Tab');
    c = await cards(page);
    check(c[0].focused, 'Shift+Tab from Start Patrol lands on the chosen card');
    await page.keyboard.press('ArrowRight');
    c = await cards(page);
    check(c[1].checked === 'true' && c[1].focused && c[1].tab === 0 && c[0].tab === -1, 'ArrowRight chooses the male Lead and moves the focus with it');
    check((await saved(page)) === 'male' && (await lead(page)).drawn === 'male', 'the choice is saved at once and drawn at once');
    await page.keyboard.press('ArrowRight');
    check((await cards(page))[0].checked === 'true', 'the arrows go round the two');
    await page.keyboard.press('Escape');
    check(await page.evaluate(() => document.activeElement?.id === 'start-patrol'), 'Escape goes back to Start Patrol');
    await page.click('.lead-card[data-lead="male"]');
    check((await cards(page))[1].checked === 'true' && (await saved(page)) === 'male', 'a click chooses');

    await page.reload();
    await ready(page);
    c = await cards(page);
    check(c[1].checked === 'true' && (await lead(page)).chosen === 'male' && (await lead(page)).drawn === 'male', 'after a reload the male Lead is still chosen');

    // On through Start Patrol: the briefing is up as before, and the HUD's Lead portrait is the male Lead's.
    await page.click('#start-patrol');
    await page.waitForFunction(() => !!document.querySelector('.overlay--board'), null, { timeout: 30000 });
    check(true, 'Start Patrol is the Continue: the briefing opens as it always has');
    const portrait = () => page.evaluate(() => getComputedStyle(document.querySelector('#hud') ?? document.body).getPropertyValue('--portrait-lead').trim().slice(0, 120));
    const malePortrait = await portrait();
    // Settings: Lead Appearance, from the gear button on the top bar once the briefing is put away.
    await page.click('.overlay--board [data-act="close-overlay"]');
    await page.locator('.tbtn[data-act="settings"]').click({ timeout: 15000 });
    await page.waitForSelector('[data-act="lead-look"][data-look="female"]', { timeout: 15000 });
    const picker = await page.evaluate(() => [...document.querySelectorAll('[data-act="lead-look"]')].map((b) => ({ look: b.dataset.look, text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') ?? b.className })));
    check(picker.length === 2 && /Lead Appearance/.test(await page.evaluate(() => document.querySelector('#lead-look-title')?.textContent ?? '')), 'Settings has Lead Appearance: Female / Male', picker.map((p) => p.text).join(' | '));
    await page.click('[data-act="lead-look"][data-look="female"]');
    await page.waitForFunction(() => window.__powderhounds.lead.drawn === 'female', null, { timeout: 5000 });
    await page.waitForTimeout(300);
    const femalePortrait = await portrait();
    check((await saved(page)) === 'female', 'Settings saves the female Lead');
    check(femalePortrait && malePortrait && femalePortrait !== malePortrait, 'the HUD portrait changes with the Lead');

    // Goggles: On, Auto, Off, with On the default; and the Lens: Mirror, Dark, Photochromic, with Mirror the default.
    const pickerOf = (act, key) => page.evaluate(({ act, key }) => [...document.querySelectorAll(`[data-act="${act}"]`)].map((b) => ({ value: b.dataset[key], text: b.textContent.trim(), pressed: b.getAttribute('aria-pressed') === 'true' })), { act, key });
    const setting = (key) => page.evaluate(({ k, key }) => JSON.parse(localStorage.getItem(k) ?? 'null')?.[key] ?? null, { k: KEY, key });
    const crew = () => page.evaluate(() => ['--portrait-lead', '--portrait-tomas'].map((v) => getComputedStyle(document.querySelector('#hud') ?? document.body).getPropertyValue(v).trim()).join('|'));
    const worn = await pickerOf('goggles', 'mode');
    check(worn.map((b) => b.value).join() === 'on,auto,off' && worn[0].pressed && !worn[1].pressed && !worn[2].pressed && (await lead(page)).gogglesDrawn === 'on',
      'Settings has Goggles: On / Auto / Off, On by default', worn.map((b) => `${b.text}${b.pressed ? '*' : ''}`).join(' | '));
    const tints = await pickerOf('lens', 'tint');
    check(tints.map((b) => b.value).join() === 'mirror,dark,photochromic' && tints[0].pressed && (await lead(page)).lensDrawn === 'mirror',
      'Settings has Lens: Mirror / Dark / Photochromic, Mirror by default', tints.map((b) => `${b.text}${b.pressed ? '*' : ''}`).join(' | '));
    const goggledFaces = await crew();
    await page.click('[data-act="goggles"][data-mode="off"]');
    await page.waitForFunction(() => window.__powderhounds.lead.gogglesDrawn === 'off', null, { timeout: 5000 });
    await page.waitForTimeout(300);
    const bareFaces = await crew();
    check((await setting('goggles')) === 'off' && bareFaces !== goggledFaces, 'Goggles Off is saved and the Lead\'s and Tomas\'s portraits are drawn again');
    await page.waitForSelector('[data-act="lens"][data-tint="dark"]', { timeout: 5000 });
    await page.click('[data-act="lens"][data-tint="dark"]');
    await page.waitForFunction(() => window.__powderhounds.lead.lensDrawn === 'dark', null, { timeout: 5000 });
    await page.waitForTimeout(300);
    check((await setting('lens')) === 'dark' && (await crew()) !== bareFaces, 'Lens Dark is saved and the portraits are drawn again');
    await page.reload();
    await page.waitForFunction(() => !!window.__powderhounds?.lead, null, { timeout: 180000 });
    const after = await lead(page);
    check(after.goggles === 'off' && after.gogglesDrawn === 'off' && after.lens === 'dark' && after.lensDrawn === 'dark', 'after a reload the goggles are still off and the lens still dark', JSON.stringify(after));
    check(errors.length === 0, 'no page errors', errors.join(' | '));
    await context.close();
  }

  // --- a saved goggles or lens value that is not one ----------------------------------------------------------
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    await context.addInitScript((k) => localStorage.setItem(k, JSON.stringify({ goggles: 'sideways', lens: 'rose', sound: false })), KEY);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base);
    await ready(page);
    const l = await lead(page);
    check(l.goggles === 'on' && l.gogglesDrawn === 'on' && l.lens === 'mirror' && l.lensDrawn === 'mirror', 'saved goggles and lens values that are not one fall back to On and Mirror', JSON.stringify(l));
    check(errors.length === 0, 'and nothing breaks', errors.join(' | '));
    await context.close();
  }

  // --- a saved value that is not a Lead ------------------------------------------------------------------------
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    await context.addInitScript((k) => localStorage.setItem(k, JSON.stringify({ leadLook: 'goblin', sound: false })), KEY);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base);
    await ready(page);
    const c = await cards(page);
    check(c[0].checked === 'true' && (await lead(page)).chosen === 'female', 'a saved value that is not a Lead falls back to the female Lead');
    check(errors.length === 0, 'and nothing breaks', errors.join(' | '));
    await context.close();
  }

  // --- the controller ------------------------------------------------------------------------------------------
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(installController);
    await page.goto(base);
    await ready(page);
    await press(page, 'up');
    const at = await page.evaluate(() => document.activeElement?.dataset?.lead ?? document.activeElement?.id);
    check(at === 'male' || at === 'female', 'D-pad Up from Start Patrol reaches the cards', at);
    if (at === 'male') await press(page, 'left');
    check(await page.evaluate(() => document.activeElement?.dataset?.lead === 'female'), 'left and right move between the cards');
    await press(page, 'right');
    check(await page.evaluate(() => document.activeElement?.dataset?.lead === 'male'), 'right moves to the male Lead');
    await press(page, 'a');
    check((await cards(page))[1].checked === 'true' && (await saved(page)) === 'male', 'A chooses the focused card');
    await press(page, 'b');
    check(await page.evaluate(() => document.activeElement?.id === 'start-patrol' && window.__powderhounds.title), 'B goes back to Start Patrol, and the title stays up');
    await press(page, 'a', 8);
    await page.waitForFunction(() => !!document.querySelector('.overlay--board'), null, { timeout: 30000 });
    check((await lead(page)).drawn === 'male', 'A on Start Patrol carries on with the male Lead');
    check(errors.length === 0, 'no page errors', errors.join(' | '));
    await context.close();
  }

  // --- touch -------------------------------------------------------------------------------------------------------
  {
    const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto(base);
    await ready(page);
    await page.tap('.lead-card[data-lead="male"]');
    const c = await cards(page);
    check(c[1].checked === 'true' && (await saved(page)) === 'male', 'a tap chooses (phone on its side)');
    const button = await page.evaluate(() => document.querySelector('#start-patrol').getBoundingClientRect().toJSON());
    check(c.every((x) => x.rect.height >= 47.5) && button.y + button.height <= 390 - 20, 'cards big enough to tap and Start Patrol still on screen', `${Math.round(c[0].rect.height)} px cards, button ends ${Math.round(button.y + button.height)}`);
    await context.close();
  }
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    const page = await context.newPage();
    await page.goto(base);
    await ready(page);
    const c = await cards(page);
    const button = await page.evaluate(() => document.querySelector('#start-patrol').getBoundingClientRect().toJSON());
    check(c.every((x) => x.rect.x >= 0 && x.rect.x + x.rect.width <= 390 && x.rect.y + x.rect.height <= button.y), 'upright phone: both cards fit across the screen, above Start Patrol');
    await context.close();
  }
} finally {
  await browser.close();
  lives.server.close();
}
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `FAIL ${failed.length} of ${results.length}` : `PASS ${results.length} checks`);
assert.equal(failed.length, 0);
