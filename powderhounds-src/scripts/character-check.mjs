#!/usr/bin/env node
// Build first; point --url at another built copy to compare browser pacing.
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { CHROME, serveRepo } from './tour-check.mjs';

const { values } = parseArgs({ options: {
  url: { type: 'string' },
  only: { type: 'string', default: 'high,low,touch,gamepad' },
  hardware: { type: 'boolean' },
  ms: { type: 'string', default: '2600' },
} });
const scenes = values.only.split(',');
const sampleMs = Number(values.ms);
assert(scenes.every((s) => ['high', 'low', 'touch', 'gamepad'].includes(s)));
assert(sampleMs >= 1000 && sampleMs <= 30000);
const local = values.url ? null : await serveRepo();
const base = new URL(values.url ?? '/powderhounds/', local?.origin);
const args = values.hardware ? ['--enable-gpu', '--ignore-gpu-blocklist']
  : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

async function open(page, seed) {
  const url = new URL(base);
  url.searchParams.set('seed', seed);
  url.searchParams.set('map-start', 'classic');
  // The game hook is the readiness signal; software rendering can delay the load event.
  await page.goto(url.toString(), { waitUntil: 'commit', timeout: 60_000 });
  await page.waitForFunction(() => window.__powderhounds && !document.getElementById('boot'), null, { timeout: 60_000 });
}

async function measure(page, profile) {
  const low = profile === 'low';
  await page.addInitScript((terrain) => localStorage.setItem('powderhounds.settings.v1', JSON.stringify({ terrain })), low ? 'low' : 'high');
  await open(page, 'HOURGLASS-TOUR-0801');
  await page.locator('#start-patrol').click();
  await page.locator('.overlay--board [data-act="close-overlay"]').click();
  await page.locator('.overlay--board').waitFor({ state: 'hidden' });
  const folded = page.locator('.panel.is-min [data-act="panel-toggle"]');
  if (await folded.isVisible()) await folded.click();
  await page.locator('[data-act="tour-preset"][data-id="upper-entry"]').click();
  await page.locator('[data-act="tour-meet"]').click();
  await page.waitForFunction(() => window.__powderhounds.state.phase === 'muster', null, { timeout: 30_000 });
  if (await page.evaluate(() => window.__powderhounds.view !== 'field')) await page.locator('.topbtns [data-act="view"]').click();
  await page.waitForFunction(() => {
    const h = window.__powderhounds;
    return h.state.phase === 'muster' && h.state.tour.guests.length === 8 && h.view === 'field' && h.camera.blend < 0.02;
  }, null, { timeout: 30_000 });
  return page.evaluate(async (duration) => {
    const h = window.__powderhounds;
    const intervals = [], update = [], actor = [], paints = [], uploads = [];
    let bytes = 0, icon = null;
    let start, previous;
    await new Promise((resolve) => {
      function frame(at) {
        start ??= at;
        if (previous !== undefined) {
          intervals.push(at - previous);
          update.push(h.effects().updateMs);
          const v = h.characterFrames?.();
          if (v) {
            bytes = v.bytes;
            icon = v.icon;
            actor.push(v.paintMs + v.uploadMs);
            paints.push(v.painted);
            if (v.painted) uploads.push(v.uploadMs);
          }
        }
        previous = at;
        if (at - start < duration) requestAnimationFrame(frame);
        else resolve();
      }
      requestAnimationFrame(frame);
    });
    const median95 = (values) => {
      if (!values.length) return null;
      values.sort((a, b) => a - b);
      return {
        p50: +values[Math.ceil(values.length * 0.5) - 1].toFixed(2),
        p95: +values[Math.ceil(values.length * 0.95) - 1].toFixed(2),
      };
    };
    return {
      renderer: h.renderer, software: h.map.software, guests: h.state.tour.guests.length,
      viewport: [innerWidth, innerHeight], frames: intervals.length, animationAtlasBytes: bytes, icon,
      frameIntervalMs: median95(intervals), effectUpdateMs: median95(update),
      actorPaintAndUploadSubmitMs: median95(actor), paintedFrames: median95(paints), atlasUploadSubmitMs: median95(uploads),
    };
  }, sampleMs);
}

async function gamepad(page) {
  // Swap only the platform input source. Actual App polling and ride physics run normally.
  await page.addInitScript(() => {
    const gamepad = window.testPad = {
      index: 0, id: 'Xbox simulated', mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })),
    };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [gamepad] });
  });
  await open(page, 'RIDING-PLAYGROUND');
  await page.waitForFunction(() => window.__powderhounds.state.player.ride, null, { timeout: 20_000 });
  const start = await page.evaluate(() => {
    const p = window.__powderhounds.state.player;
    // Keep near the fall line with a gentle X input just above the dead zone.
    window.testPad.axes[0] = 0.26;
    return { ...p.pos };
  });
  await page.waitForFunction((pos) => {
    const p = window.__powderhounds.state.player;
    return p.ride?.speed > 24 && Math.hypot(p.pos.x - pos.x, p.pos.y - pos.y) > 20;
  }, start, { timeout: 20_000 });
  const rolling = await page.evaluate(() => {
    const { ride } = window.__powderhounds.state.player;
    // Cross directly into a carve, without taking the stick back to neutral.
    window.testPad.axes[0] = -0.75;
    return +ride.speed.toFixed(2);
  });
  await page.waitForFunction(() => window.__powderhounds.state.player.ride?.lean > 0.06, null, { timeout: 8000 });
  const beforeBrake = await page.evaluate(() => {
    window.testPad.buttons[6] = { pressed: true, value: 1 }; // LT
    return window.__powderhounds.state.player.ride.speed;
  });
  await page.waitForFunction((before) => {
    const ride = window.__powderhounds.state.player.ride;
    return ride?.braking > 0.1 && ride.speed < before - 1;
  }, beforeBrake, { timeout: 8000 });
  await page.evaluate(() => {
    window.testPad.axes.splice(0, 2, 0, 0);
    window.testPad.buttons[6] = { pressed: false, value: 0 };
  });
  return { rolling, beforeBrake: +beforeBrake.toFixed(2), simulatedHardwareInput: true, turned: true, braked: true };
}

let browser;
try {
  browser = await chromium.launch({ executablePath: CHROME, args });
  for (const profile of scenes) {
    const touch = profile === 'touch';
    const context = await browser.newContext({
      viewport: touch ? { width: 844, height: 390 } : { width: 1440, height: 900 },
      hasTouch: touch, isMobile: touch, deviceScaleFactor: 1,
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const result = await (profile === 'gamepad' ? gamepad(page) : measure(page, profile));
      assert.deepEqual(errors, [], `Browser errors in ${profile}`);
      console.log(JSON.stringify({ profile, ...result }));
    } catch (error) {
      process.exitCode = 1;
      console.error(JSON.stringify({ profile, error: error.message }));
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  local?.server.close();
}
