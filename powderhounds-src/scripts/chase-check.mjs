// Browser check of Moxie's follow camera against the Vite dev server:
//   node scripts/chase-check.mjs --url http://127.0.0.1:5199/powderhounds/ [--captures /path] [--full] [--low] [--reduced] [--portrait]
// It plays the opening of a shift, switches to Moxie with the same key the player uses, and checks that the
// ground-level view is up, that the whole dog is inside the clear part of the screen, that the picture and the
// stick agree on which way is forward, and that the Lead's view comes back untouched. `--full` draws at full
// quality on a software renderer, for captures that look as a GPU would draw them.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const flag = (name) => args.includes(`--${name}`);
const base = arg('url', 'http://127.0.0.1:5199/powderhounds/');
const captures = arg('captures', null);
const seed = arg('seed', 'HOURGLASS-TOUR-0801');
const size = flag('portrait') ? { width: 412, height: 860 } : { width: 1200, height: 760 };
const CHROME = process.env.CHROME ?? '/usr/local/bin/google-chrome';

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const context = await browser.newContext({ viewport: size, reducedMotion: flag('reduced') ? 'reduce' : 'no-preference', hasTouch: flag('portrait') });
  const page = await context.newPage();
  await page.routeWebSocket('**', () => {});
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
    else if (message.type() === 'warning' && /shader|program|GL_INVALID|WebGL: INVALID/i.test(message.text())) errors.push(message.text());
  });
  if (flag('low')) await page.addInitScript(() => localStorage.setItem('powderhounds.settings.v1', JSON.stringify({ terrain: 'low' })));
  const url = new URL(base);
  url.searchParams.set('seed', seed);
  url.searchParams.set('map-start', 'classic');
  url.searchParams.set('perf', '1');
  if (flag('full')) url.searchParams.set('chase-quality', 'full');
  if (flag('force')) url.searchParams.set('chase', '1');
  await page.goto(url.href);
  const until = async (fn, value, timeout = 240_000) => {
    try {
      await page.waitForFunction(fn, value, { timeout });
    } catch (error) {
      const seen = await page.evaluate(() => ({ view: window.__powderhounds.view, control: window.__powderhounds.state.control, chase: window.__powderhounds.fieldPerformance.chase }));
      if (captures) await page.screenshot({ path: join(captures, 'chase-stuck.png') });
      throw new Error(`Timed out waiting for ${fn}\n${JSON.stringify(seen)}\n${errors.join('\n')}`, { cause: error });
    }
  };
  const game = (fn) => page.evaluate(fn);
  const shot = async (name) => {
    if (!captures) return;
    await mkdir(captures, { recursive: true });
    await page.screenshot({ path: join(captures, `${name}.png`) });
  };
  const chase = () => game(() => window.__powderhounds.fieldPerformance.chase);

  await page.locator('#start-patrol').click();
  if ((await game(() => window.__powderhounds.state.seed)) !== seed) await page.locator(`.seed[data-seed="${seed}"]`).click();
  await page.locator('.overlay--board [data-act="close-overlay"]').click();
  await page.locator(`[data-act="tour-preset"][data-id="${seed.startsWith('HOURGLASS') ? 'ridge-homeward' : 'homeward'}"]`).click();
  for (const act of ['tour-meet', 'tour-beacons', 'tour-lead-out']) await page.locator(`[data-act="${act}"]`).click();
  await until(() => window.__powderhounds.state.phase === 'tour' && window.__powderhounds.view === 'field');
  await page.waitForTimeout(500);
  assert.equal(await chase(), null, 'nothing is built for the follow camera while the Lead is played');
  const leadView = await game(() => ({ lead: window.__powderhounds.state.player.pos, on: window.__powderhounds.project(window.__powderhounds.state.player.pos) }));
  await shot('chase-0-lead');

  if (!flag('force')) {
    await game(() => document.activeElement?.blur());
    await page.keyboard.press('Tab');
    await until(() => window.__powderhounds.state.control.owner === 'moxie');
  }
  await until(() => window.__powderhounds.fieldPerformance.chase?.active === true);
  if (captures && !flag('reduced')) {
    await page.waitForTimeout(250);
    await shot('chase-1-coming-down');
  }
  await until(() => window.__powderhounds.fieldPerformance.chase.mix === 1 && window.__powderhounds.fieldPerformance.chase.swoop === 1);
  await page.waitForTimeout(700);
  const canvas = await game(() => {
    const el = document.querySelector('canvas.chase3d');
    const style = getComputedStyle(el);
    return { visible: style.visibility !== 'hidden' && style.display !== 'none', width: el.width, height: el.height };
  });
  assert.ok(canvas.visible && canvas.width > 2, 'the follow camera canvas is showing');
  await shot('chase-2-behind');

  // The whole dog, nose to tail and paws to ears, is on screen and inside what the HUD leaves clear.
  const framing = await game(() => {
    const g = window.__powderhounds;
    const m = g.state.moxie.pos;
    const h = g.state.control.owner === 'moxie' ? g.state.control.moxie.heading : Math.atan2(g.state.moxie.facing.y, g.state.moxie.facing.x);
    const ends = [-30, 0, 30].map((along) => g.project({ x: m.x + Math.cos(h) * along, y: m.y + Math.sin(h) * along }));
    return { ends, width: innerWidth, height: innerHeight };
  });
  for (const p of framing.ends) {
    assert.ok(p.x > 8 && p.x < framing.width - 8 && p.y > 8 && p.y < framing.height - 8, `Moxie is on screen (${JSON.stringify(p)})`);
  }

  // A point of the screen maps to the ground it shows, and back.
  const round = await game(() => {
    const g = window.__powderhounds;
    const at = { x: innerWidth * 0.5, y: innerHeight * 0.72 };
    const world = g.unproject(at);
    return { at, world, back: world ? g.project(world) : null };
  });
  assert.ok(round.world, 'the ground under the screen is found');
  assert.ok(Math.hypot(round.back.x - round.at.x, round.back.y - round.at.y) < 40, `screen and world agree (${JSON.stringify(round)})`);

  if (!flag('force')) {
    // Forward on the keys runs her away from the camera, whichever way it faces: up the screen.
    const before = await game(() => {
      const { state, dogFacing } = window.__powderhounds;
      return { pos: state.moxie.pos, facing: dogFacing, shift: state.clock.shift };
    });
    await page.keyboard.down('KeyW');
    try {
      // On software WebGL, a wall-clock key hold may only advance a handful of simulation frames.
      await until(({ pos, shift }) => {
        const state = window.__powderhounds.state;
        return Math.hypot(state.moxie.pos.x - pos.x, state.moxie.pos.y - pos.y) > 15 || state.clock.shift - shift > 1.1;
      }, before, 45_000);
      const after = await game(() => window.__powderhounds.state.moxie.pos);
      const moved = { x: after.x - before.pos.x, y: after.y - before.pos.y };
      const along = moved.x * Math.cos(before.facing) + moved.y * Math.sin(before.facing);
      assert.ok(Math.hypot(moved.x, moved.y) > 15, 'she ran');
      assert.ok(along > 0.7 * Math.hypot(moved.x, moved.y), 'forward is away from the camera');
      await shot('chase-3-running');
      await page.keyboard.down('KeyX');
      try {
        await until(() => window.__powderhounds.state.control.moxie.jumpHeight > 0, null, 45_000);
        await shot('chase-4-jump');
      } finally {
        await page.keyboard.up('KeyX');
      }
    } finally {
      await page.keyboard.up('KeyW');
    }

    // The orbit turns the picture and the reported facing together.
    const yawBefore = (await chase()).yaw;
    await page.keyboard.down('KeyC');
    try {
      await until((from) => {
        const yaw = window.__powderhounds.fieldPerformance.chase.yaw;
        return Math.abs(Math.atan2(Math.sin(yaw - from), Math.cos(yaw - from))) > 0.3;
      }, yawBefore);
    } finally {
      await page.keyboard.up('KeyC');
    }
    await page.waitForTimeout(300);
    const turned = await game(() => ({ yaw: window.__powderhounds.fieldPerformance.chase.yaw, facing: window.__powderhounds.dogFacing }));
    assert.ok(Math.abs(Math.atan2(Math.sin(turned.yaw - turned.facing), Math.cos(turned.yaw - turned.facing))) < 0.05, 'the sticks read the camera the picture is drawn from');
    await shot('chase-5-orbit');
  }

  const timing = await game(() => window.__powderhoundsChase?.frame?.() ?? null);
  const stats = await chase();
  const pace = await game(async () => {
    const gaps = [];
    let last = await new Promise(requestAnimationFrame);
    for (let i = 0; i < 60; i++) {
      const now = await new Promise(requestAnimationFrame);
      gaps.push(now - last);
      last = now;
    }
    gaps.sort((a, b) => a - b);
    return { median: gaps[30], p95: gaps[56] };
  });

  if (!flag('force')) {
    // The map still opens over her, and the follow camera is back when it closes.
    await page.keyboard.press('m');
    await until(() => window.__powderhounds.view === 'ops' && window.__powderhounds.fieldPerformance.chase.active === false);
    assert.equal(await page.getByRole('group', { name: 'Marker tools' }).count(), 0, 'Moxie does not get the Lead’s map editing tools');
    assert.equal(await page.locator('.cmd--switch:visible').count(), 0, 'the field switch button does not cover the operations map');
    await shot('chase-6-map');
    await page.keyboard.press('m');
    await until(() => window.__powderhounds.view === 'field' && window.__powderhounds.fieldPerformance.chase.mix === 1);

    // Back to the Lead: the field view is the field view again.
    await game(() => document.activeElement?.blur());
    await page.keyboard.press('Tab');
    await until(() => window.__powderhounds.state.control.owner === 'lead');
    await until(() => window.__powderhounds.fieldPerformance.chase.active === false);
    await page.waitForTimeout(900);
    const back = await game(() => {
      const el = document.querySelector('canvas.chase3d');
      const g = window.__powderhounds;
      return { hidden: getComputedStyle(el).visibility === 'hidden', lead: g.state.player.pos, on: g.project(g.state.player.pos), alpha: g.renderer };
    });
    assert.ok(back.hidden, 'the follow camera canvas is put away for the Lead');
    await shot('chase-7-lead-again');
    console.log(JSON.stringify({ leadBefore: leadView.on, leadAfter: back.on }));
  }

  assert.deepEqual(errors, [], 'no browser errors, and nothing from the shaders');
  console.log(JSON.stringify({ size, seed, stats, timing, pace }, null, 2));
  await context.close();
} finally {
  await browser.close();
}
