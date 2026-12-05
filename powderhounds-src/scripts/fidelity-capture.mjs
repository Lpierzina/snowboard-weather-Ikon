// Paired, actual renderer evidence. Run against a Vite server (including an unmodified baseline).
// Usage: node scripts/fidelity-capture.mjs /absolute/output [http://127.0.0.1:5173] [camera|review|full]
import { chromium } from 'playwright-core';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const [out, origin = 'http://127.0.0.1:5173', mode = 'full'] = process.argv.slice(2);
if (!out) throw new Error('Provide an output directory');
await mkdir(out, { recursive: true });
const hardware = process.env.POWDERHOUNDS_GPU === 'hardware';
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/local/bin/google-chrome',
  args: hardware ? ['--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, deviceScaleFactor: 1 });
const shot = (name) => page.screenshot({ path: join(out, `${name}.png`) });
const lab = async (q, name) => {
  await page.goto(`${origin}/powderhounds/terrain-lab.html?${q}`);
  await page.waitForFunction(() => window.__lab?.ready || window.__lab?.failed);
  if (await page.evaluate(() => window.__lab.failed)) throw new Error('Terrain lab could not render');
  await shot(name);
  return page.evaluate(() => ({ stats: window.__lab.stats, view: window.__lab.view, camera: window.__lab.camera }));
};
const median = (a) => [...a].sort((a, b) => a - b)[Math.floor(a.length / 2)];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const camera = () => page.evaluate(() => ({ ...window.__powderhounds.camera }));
const settle = async () => {
  let prev = await camera();
  for (let i = 0, still = 0; i < 45 && still < 3; i++) {
    await pause(225);
    const now = await camera();
    const same = Math.abs(prev.zoom - now.zoom) < 1e-5 && Math.hypot(prev.x - now.x, prev.y - now.y) < 0.02;
    still = same ? still + 1 : 0;
    prev = now;
  }
};
const closeups = async () => {
  for (const [name, x, y, zoom] of [['north-bowl', 1200, 1030, 0.50], ['hourglass', 420, 1400, 0.39], ['kestrel', 2550, 950, 0.53], ['spruce-glades', 2600, 2810, 0.76]]) {
    await lab(`x=${x}&y=${y}&zoom=${zoom}`, name);
  }
};

try {
  if (mode === 'camera') {
    const report = {};
    for (const name of ['legacy', 'cinematic', 'survey', 'alpine']) report[name] = await lab(`camera=${name}`, `camera-${name}`);
    await writeFile(join(out, 'cameras.json'), JSON.stringify(report, null, 2));
  } else if (mode === 'review') {
    await lab('', 'terrain-only');
    await lab('storm=0.8', 'storm-terrain');
    await closeups();
  } else {
    const report = { browser: browser.version(), viewport: '1366x900 @1x', seed: 'CLEARING-0907' };
    for (const detail of ['high', 'low']) {
      await page.goto(`${origin}/powderhounds/?map=dimensional&perf=1&seed=${report.seed}`);
      await page.waitForFunction(() => window.__powderhounds && !document.getElementById('boot'));
      await page.click('#start-patrol');
      await page.click('[data-act=close-overlay]');
      await page.waitForFunction(() => window.__powderhounds.map.mode === 'dimensional' && window.__powderhounds.camera.tilt > 0.999);
      if (detail === 'low') {
        await page.click('[data-act=settings]');
        await page.click('[data-act=set][data-key=terrain]');
        await page.click('[data-act=close-overlay]');
        await page.waitForFunction(() => window.__powderhounds.map.detail === 'low');
      }
      await page.waitForFunction(() => document.querySelector('.dev-perf')?.textContent.includes('GPU'));
      await settle();
      const perfPanel = await page.locator('.dev-perf').textContent();
      await page.locator('.dev-perf').evaluate((node) => { node.style.visibility = 'hidden'; });
      if (detail === 'high') {
        await shot('resort');
        await page.evaluate(() => {
          document.getElementById('hud').style.visibility = 'hidden';
          document.querySelector('#game canvas:not(.terrain3d)').style.visibility = 'hidden';
        });
        await shot('terrain-only');
        await page.evaluate(() => {
          document.getElementById('hud').style.visibility = '';
          document.querySelector('#game canvas:not(.terrain3d)').style.visibility = '';
        });
      }
      const sample = async () => {
        const sync = [], submit = [];
        for (let i = 0; i < 7; i++) {
          const [ms, cpu] = await page.evaluate(() => [window.__powderhounds.terrainFrame(), window.__powderhounds.map.drawMs]);
          sync.push(ms);
          submit.push(cpu);
        }
        return { syncMs: median(sync), cpuSubmitMs: median(submit), map: await page.evaluate(() => ({ ...window.__powderhounds.map })) };
      };
      const fit = await sample();
      const p = await page.evaluate(() => window.__powderhounds.project({ x: 1180, y: 1450 }));
      await page.mouse.move(p.x, p.y);
      await page.evaluate(() => {
        const benchmark = { frames: [], startDraws: window.__powderhounds.map.frames, id: 0 };
        let last = null;
        const tick = (now) => {
          if (last !== null) benchmark.frames.push(now - last);
          last = now;
          benchmark.id = requestAnimationFrame(tick);
        };
        benchmark.id = requestAnimationFrame(tick);
        window.__fidelityFrame = benchmark;
      });
      await page.mouse.wheel(0, -520);
      await page.mouse.down();
      await page.mouse.move(p.x + 96, p.y + 55, { steps: 15 });
      await page.mouse.move(p.x, p.y, { steps: 15 });
      await page.mouse.up();
      const { frames, draws } = await page.evaluate(() => {
        const b = window.__fidelityFrame;
        cancelAnimationFrame(b.id);
        return { frames: b.frames.sort((a, a2) => a - a2), draws: window.__powderhounds.map.frames - b.startDraws };
      });
      if (draws < 2 || !frames.length) throw new Error('Pan/zoom did not move the terrain renderer');
      await settle();
      report[detail] = { perfPanel, fit, zoomed: await sample(), movingDraws: draws, panZoomP50Ms: median(frames), panZoomP95Ms: frames[Math.floor(frames.length * 0.95)] };
    }
    await closeups();
    await writeFile(join(out, 'performance.json'), JSON.stringify(report, null, 2));
  }
} finally {
  await browser.close();
}
