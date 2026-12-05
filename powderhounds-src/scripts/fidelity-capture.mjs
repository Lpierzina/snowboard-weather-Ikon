// Paired, actual renderer evidence. Run against a Vite server (including an unmodified baseline).
// Usage: node scripts/fidelity-capture.mjs /absolute/output [http://127.0.0.1:5173] [camera|full]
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

try {
  if (mode === 'camera') {
    const report = {};
    for (const name of ['legacy', 'cinematic', 'survey', 'alpine']) report[name] = await lab(`camera=${name}`, `camera-${name}`);
    await writeFile(join(out, 'cameras.json'), JSON.stringify(report, null, 2));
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
      if (detail === 'high') {
        await page.evaluate(() => {
          const perf = [...document.querySelectorAll('pre')].find((node) => node.textContent.includes('GPU'));
          if (perf) perf.style.visibility = 'hidden';
        });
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
      const panZoom = await page.evaluate(async () => {
        const frames = [];
        const started = performance.now();
        let last = started;
        const canvas = document.querySelector('#game canvas:not(.terrain3d)');
        // Drive the same wheel handler as normal input while sampling delivered browser frames.
        for (let i = 0; i < 18; i++) {
          const x = 660 + 135 * Math.sin(i * 0.4);
          canvas.dispatchEvent(new WheelEvent('wheel', { clientX: x, clientY: 430, deltaY: i < 9 ? -58 : 58, bubbles: true }));
          const now = await new Promise(requestAnimationFrame);
          frames.push(now - last);
          last = now;
        }
        return frames.slice(1).sort((a, b) => a - b);
      });
      await pause(450);
      const p = await page.evaluate(() => window.__powderhounds.project({ x: 1180, y: 1080 }));
      await page.mouse.move(p.x, p.y);
      await page.mouse.wheel(0, -520);
      await pause(650);
      report[detail] = { fit, zoomed: await sample(), panZoomP50Ms: median(panZoom), panZoomP95Ms: panZoom[Math.floor(panZoom.length * 0.95)] };
    }
    for (const [name, x, y, zoom] of [['north-bowl', 1200, 1150, 0.74], ['hourglass', 420, 1530, 0.60], ['kestrel', 2550, 1070, 0.82], ['spruce-glades', 2600, 2810, 0.76]]) {
      await lab(`x=${x}&y=${y}&zoom=${zoom}`, name);
    }
    await writeFile(join(out, 'performance.json'), JSON.stringify(report, null, 2));
  }
} finally {
  await browser.close();
}
