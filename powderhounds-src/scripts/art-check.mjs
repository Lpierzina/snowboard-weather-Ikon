// Art check: the operations map and the field view photographed from fixed camera
// positions, with frame times, so two builds can be compared picture for picture.
//
//   node scripts/art-check.mjs --tag before     against the committed build
//   node scripts/art-check.mjs --tag after
//   node scripts/art-check.mjs --compare before,after   writes side-by-side pairs of two runs
//   node scripts/art-check.mjs --tag try --only fit,summit-station --quick   some views, no frame timing
//
// Every view is reached the same way on every build: the fitted map, a wheel zoom
// anchored on a world point, then a drag that brings that point to the middle of
// the map area. The landmarks' screen positions on the fitted map are written to
// <tag>-landmarks.json, so a change that moved one shows up as a diff.

import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = resolve(here, '..', '..');

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const TAG = arg('tag', 'after');
const COMPARE = arg('compare', '');
const ONLY = arg('only', '').split(',').filter(Boolean);
const QUICK = args.includes('--quick');
const OUT = resolve(arg('out', join(here, '..', 'e2e-output', 'art')));
const CHROME = process.env.CHROME ?? '/usr/local/bin/google-chrome';

/** World points the close views centre on, and the zoom each is photographed at. */
const VIEWS = [
  { name: 'upper-mountain', at: { x: 1500, y: 1050 }, zoom: 0.36 },
  { name: 'summit-station', at: { x: 1790, y: 760 }, zoom: 0.85 },
  { name: 'north-bowl', at: { x: 1180, y: 1100 }, zoom: 0.6 },
  { name: 'kestrel-chutes', at: { x: 2520, y: 980 }, zoom: 0.6 },
  { name: 'hourglass', at: { x: 420, y: 1500 }, zoom: 0.55 },
  { name: 'timberline-cache', at: { x: 2330, y: 1960 }, zoom: 0.85 },
  { name: 'tower-three', at: { x: 1700, y: 2480 }, zoom: 0.7 },
  { name: 'spruce-glades', at: { x: 2560, y: 2850 }, zoom: 0.45 },
  { name: 'base-area', at: { x: 1450, y: 4420 }, zoom: 0.7 },
];

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function serveRepo() {
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let file = normalize(join(repoRoot, path));
      if (!file.startsWith(repoRoot)) throw new Error('outside root');
      if (path.endsWith('/')) file = join(file, 'index.html');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end('not found');
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

const camera = (page) => page.evaluate(() => ({ ...window.__powderhounds.camera }));
const project = (page, p) => page.evaluate((w) => window.__powderhounds.project(w), p);

async function settle(page) {
  let last = await camera(page);
  let still = 0;
  for (let i = 0; i < 80; i++) {
    await sleep(90);
    const next = await camera(page);
    still = Math.abs(next.zoom - last.zoom) < 1e-5 && Math.abs(next.x - last.x) < 0.01 && Math.abs(next.y - last.y) < 0.01 ? still + 1 : 0;
    last = next;
    if (still >= 3) return next;
  }
  return last;
}

async function open(browser, origin, width, height, touch = false) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const t0 = performance.now();
  // One seed, so the weather and the crew are the same in every photograph.
  await page.goto(`${origin}/powderhounds/?seed=STORMLINE-0412`);
  await page.waitForFunction(() => window.__powderhounds && !document.getElementById('boot'), null, { timeout: 60000 });
  const boot = performance.now() - t0;
  await page.click('#start-patrol');
  await page.waitForFunction(() => document.getElementById('title').hidden, null, { timeout: 5000 });
  await page.click('[data-act="close-overlay"]');
  if ((await page.evaluate(() => window.__powderhounds.view)) !== 'ops') await page.keyboard.press('m');
  await page.waitForFunction(() => window.__powderhounds.view === 'ops' && window.__powderhounds.camera.blend > 0.99, null, { timeout: 15000 });
  await settle(page);
  return { context, page, errors, boot };
}

/** Frame intervals over a few seconds, from requestAnimationFrame. */
function frameTimes(page, ms = 3000) {
  if (QUICK) return Promise.resolve(null);
  return page.evaluate(
    (ms) =>
      new Promise((done) => {
        const t = [];
        let last = performance.now();
        const end = last + ms;
        const tick = (now) => {
          t.push(now - last);
          last = now;
          if (now < end) requestAnimationFrame(tick);
          else {
            t.sort((a, b) => a - b);
            const pick = (q) => t[Math.min(t.length - 1, Math.floor(t.length * q))];
            done({ frames: t.length, median: pick(0.5), p95: pick(0.95) });
          }
        };
        requestAnimationFrame(tick);
      }),
    ms,
  );
}

async function shot(page, name) {
  const file = join(OUT, `${TAG}-${name}.png`);
  await page.screenshot({ path: file });
  console.log(`  shot  ${file}`);
}

async function zoomTo(page, view) {
  const area = await page.evaluate(() => {
    const top = document.querySelector('.status')?.getBoundingClientRect().bottom ?? 0;
    const bottom = document.querySelector('.abilities')?.getBoundingClientRect().top ?? window.innerHeight;
    const left = document.querySelector('.party')?.getBoundingClientRect().right ?? 0;
    const right = document.querySelector('.panel')?.getBoundingClientRect().left ?? window.innerWidth;
    return { x: (left + right) / 2, y: (top + bottom) / 2 };
  });
  const fit = (await camera(page)).zoom;
  const p = await project(page, view.at);
  await page.mouse.move(p.x, p.y);
  await page.mouse.wheel(0, -Math.log(view.zoom / fit) / 0.0014);
  await settle(page);
  const q = await project(page, view.at);
  await page.mouse.move(q.x, q.y);
  await page.mouse.down();
  await page.mouse.move(area.x, area.y, { steps: 8 });
  await page.mouse.up();
  return settle(page);
}

async function desktop(browser, origin, report) {
  console.log('\n== Desktop 1366x900 ==');
  const { context, page, errors, boot } = await open(browser, origin, 1366, 900);
  report.boot = boot;
  report.renderer = await page.evaluate(() => window.__powderhounds.renderer);
  const landmarks = await page.evaluate(async () => {
    const out = {};
    for (const [id, pos] of Object.entries({
      'bowl-shoulder': { x: 1200, y: 540 },
      'summit-station': { x: 1790, y: 800 },
      'ridge-cannon': { x: 1960, y: 716 },
      'rope-gate': { x: 660, y: 1335 },
      'bowl-bench': { x: 990, y: 1790 },
      'timberline-cache': { x: 2360, y: 1940 },
      'tower-three': { x: 1680, y: 2540 },
      'base-lodge': { x: 1450, y: 4500 },
      'patrol-hut': { x: 960, y: 4330 },
      'aid-station': { x: 1930, y: 4460 },
    }))
      out[id] = window.__powderhounds.project(pos);
    return { points: out, labels: window.__powderhounds.labelBoxes?.() ?? [] };
  });
  await writeFile(join(OUT, `${TAG}-landmarks.json`), JSON.stringify(landmarks, null, 2));
  await shot(page, 'map-fit-1366x900');
  report.fit = await frameTimes(page);
  console.log(`  fit view frames: ${JSON.stringify(report.fit)}`);
  report.views = {};
  for (const view of VIEWS) {
    if (ONLY.length && !ONLY.includes(view.name)) continue;
    await page.click('[data-act="fit"]');
    await settle(page);
    const cam = await zoomTo(page, view);
    await shot(page, `map-${view.name}-1366x900`);
    if (view.name === 'summit-station' || view.name === 'spruce-glades') report.views[view.name] = await frameTimes(page, 2000);
    report.views[view.name] = { ...(report.views[view.name] ?? {}), camera: cam };
  }
  // The field view where the shift starts.
  if (ONLY.length && !ONLY.includes('field')) {
    report.errors = errors;
    await context.close();
    return;
  }
  await page.click('[data-act="fit"]');
  await page.keyboard.press('m');
  await page.waitForFunction(() => window.__powderhounds.view === 'field' && window.__powderhounds.camera.blend < 0.01, null, { timeout: 15000 });
  await settle(page);
  await shot(page, 'field-start-1366x900');
  report.field = await frameTimes(page);
  console.log(`  field view frames: ${JSON.stringify(report.field)}`);
  report.errors = errors;
  await context.close();
}

async function phone(browser, origin, report) {
  console.log('\n== Phone 390x844 ==');
  const { context, page, errors } = await open(browser, origin, 390, 844, true);
  const toggle = await page.$('[data-act="panel-toggle"]');
  if (toggle && (await toggle.getAttribute('aria-expanded')) === 'true') await toggle.tap();
  await settle(page);
  await shot(page, 'map-fit-390x844');
  report.phone = await frameTimes(page);
  report.phoneErrors = errors;
  await context.close();
}

/** Each before/after pair side by side, scaled to half size, as one PNG. */
async function compare(browser, tags) {
  const [a, b] = tags.split(',');
  const page = await browser.newPage();
  const names = [...VIEWS.map((v) => `map-${v.name}-1366x900`), 'map-fit-1366x900', 'field-start-1366x900', 'map-fit-390x844'];
  for (const name of names) {
    const fa = join(OUT, `${a}-${name}.png`);
    const fb = join(OUT, `${b}-${name}.png`);
    if (!existsSync(fa) || !existsSync(fb)) continue;
    const [da, db] = await Promise.all([readFile(fa), readFile(fb)]);
    const png = await page.evaluate(
      async ({ da, db, a, b }) => {
        const load = async (b64) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await img.decode();
          return img;
        };
        const [ia, ib] = await Promise.all([load(da), load(db)]);
        const k = ia.width > 600 ? 0.5 : 1;
        const w = Math.round(ia.width * k);
        const h = Math.round(ia.height * k);
        const c = document.createElement('canvas');
        c.width = w * 2 + 8;
        c.height = h + 28;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#0d1626';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(ia, 0, 28, w, h);
        ctx.drawImage(ib, w + 8, 28, w, h);
        ctx.fillStyle = '#ffb02e';
        ctx.font = 'bold 16px sans-serif';
        ctx.fillText(a, 8, 20);
        ctx.fillText(b, w + 16, 20);
        return c.toDataURL('image/png').split(',')[1];
      },
      { da: da.toString('base64'), db: db.toString('base64'), a, b },
    );
    const file = join(OUT, `compare-${name}.png`);
    await writeFile(file, Buffer.from(png, 'base64'));
    console.log(`  pair  ${file}`);
  }
  await page.close();
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const { server, origin } = await serveRepo();
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    if (COMPARE) await compare(browser, COMPARE);
    else {
      console.log(`PowderHounds art check (${TAG}) against ${origin}/powderhounds/`);
      const report = { tag: TAG };
      await desktop(browser, origin, report);
      if (!ONLY.length || ONLY.includes('phone')) await phone(browser, origin, report);
      else report.phoneErrors = [];
      await writeFile(join(OUT, `${TAG}-report.json`), JSON.stringify(report, null, 2));
      console.log(`\nboot ${report.boot} ms, renderer ${report.renderer}, errors ${report.errors.length + report.phoneErrors.length}`);
      if (report.errors.length + report.phoneErrors.length) {
        console.log([...report.errors, ...report.phoneErrors].slice(0, 4).join('\n'));
        process.exitCode = 1;
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
