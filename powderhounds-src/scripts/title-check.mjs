// Browser check for the opening screen: the "Moxie Leads Through the Storm" poster, Start Patrol,
// and the hand-over to the patrol briefing. Runs the built game in system Chrome.
//
//   node scripts/title-check.mjs                 serve the repo root and run every check
//   node scripts/title-check.mjs --only flow     one group (flow, sizes, loading, missing, motion, seeds)
//   node scripts/title-check.mjs --url http://localhost:5199/powderhounds/   use a running server
//
// The four links (default, ?seed=CLEARING-0907, ?seed=STORMLINE-0412, ?seed=KESTREL-TOUR-0601) are each opened on a
// desktop, an upright phone and a phone on its side, and Start Patrol is pressed by tap, by mouse and from the keyboard.
// Screenshots go to e2e-output/title-*.png.

import { chromium } from 'playwright-core';
import { withMap } from './map-mode.mjs';

/** The map every page of this run is held on, when `POWDERHOUNDS_MAP` names one. */
const HELD_MAP = ['classic', 'dimensional'].includes(process.env.POWDERHOUNDS_MAP) ? process.env.POWDERHOUNDS_MAP : null;
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = resolve(here, '..', '..');
const outDir = resolve(here, '..', 'e2e-output');

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const ONLY = arg('only', null);
const CHROME = process.env.CHROME ?? '/usr/local/bin/google-chrome';
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';

const DEFAULT_SEED = 'STORMLINE-0412';
const ALTERNATE_SEED = 'CLEARING-0907';
const TOUR_SEED = 'KESTREL-TOUR-0601';
const HOURGLASS_SEED = 'HOURGLASS-TOUR-0801';
const SCENARIO_NAMES = { [DEFAULT_SEED]: 'Stormline', [ALTERNATE_SEED]: 'Clearing', [TOUR_SEED]: 'Kestrel to the Cache', [HOURGLASS_SEED]: 'The Hourglass Traverse' };
const PATROL_HEADING = /First Chair After the Storm/;
const TOUR_HEADING = /Kestrel to the Cache/;
const HOURGLASS_HEADING = /The Hourglass Traverse/;
const headingOf = (seed) => (seed === HOURGLASS_SEED ? HOURGLASS_HEADING : seed === TOUR_SEED ? TOUR_HEADING : PATROL_HEADING);
const LINE = 'Take the first patrol shift after the storm. Search the mountain with Moxie.';

// Where things are in the supplied 1024 x 576 poster, in its own pixels.
const POSTER = { w: 1024, h: 576 };
const ART = {
  /** POWDERHOUNDS and FOLLOW HER LEAD., with nothing lettered right of x = 443. */
  lettering: { x: 41, y: 206, w: 402, h: 97 },
  /** Moxie's head, from the tips of her ears to her nose in the debris. */
  face: { x: 484, y: 255, w: 126, h: 223 },
  harness: { x: 705, y: 164, w: 124, h: 150 },
  lead: { x: 852, y: 52, w: 146, h: 243 },
};
/** The upright-phone picture is this part of the poster (scripts/title-art.mjs). */
const PORTRAIT_CROP = { x: 456, y: 0, w: 568, h: 576 };

const LINKS = [
  { name: 'default link', query: '', seed: DEFAULT_SEED },
  { name: '?seed=CLEARING-0907', query: '?seed=CLEARING-0907', seed: ALTERNATE_SEED },
  { name: '?seed=STORMLINE-0412', query: '?seed=STORMLINE-0412', seed: DEFAULT_SEED },
  { name: '?seed=KESTREL-TOUR-0601', query: '?seed=KESTREL-TOUR-0601', seed: TOUR_SEED },
  { name: '?seed=HOURGLASS-TOUR-0801', query: '?seed=HOURGLASS-TOUR-0801', seed: HOURGLASS_SEED },
];

const DEVICES = [
  { tag: 'desktop', name: 'Desktop (1440 x 900)', width: 1440, height: 900, touch: false, layout: 'poster', ways: ['enter', 'space', 'click'] },
  { tag: 'phone-portrait', name: 'Narrow upright phone (360 x 640)', width: 360, height: 640, touch: true, layout: 'reflow', ways: ['tap', 'tab-enter'] },
  { tag: 'phone-landscape', name: 'Phone on its side (844 x 390)', width: 844, height: 390, touch: true, layout: 'poster', ways: ['tap', 'tab-enter'] },
];

/** Other screens the layout has to hold on. Looked at, measured, and Start Patrol pressed once. */
const SIZES = [
  { tag: '1920x1080', width: 1920, height: 1080, touch: false, layout: 'poster' },
  { tag: '1366x768', width: 1366, height: 768, touch: false, layout: 'poster' },
  { tag: '1280x720', width: 1280, height: 720, touch: false, layout: 'poster' },
  { tag: '2560x1080', width: 2560, height: 1080, touch: false, layout: 'poster' },
  { tag: '1280x1024', width: 1280, height: 1024, touch: false, layout: 'poster' },
  { tag: 'tablet-landscape-1024x768', width: 1024, height: 768, touch: true, layout: 'poster' },
  { tag: 'tablet-landscape-1180x820', width: 1180, height: 820, touch: true, layout: 'poster' },
  { tag: 'tablet-portrait-768x1024', width: 768, height: 1024, touch: true, layout: 'poster' },
  { tag: 'phone-landscape-667x375', width: 667, height: 375, touch: true, layout: 'poster' },
  { tag: 'phone-landscape-568x320', width: 568, height: 320, touch: true, layout: 'poster' },
  { tag: 'phone-landscape-932x430', width: 932, height: 430, touch: true, layout: 'poster' },
  { tag: 'phone-portrait-320x568', width: 320, height: 568, touch: true, layout: 'reflow' },
  { tag: 'phone-portrait-375x553', width: 375, height: 553, touch: true, layout: 'reflow' },
  { tag: 'phone-portrait-390x844', width: 390, height: 844, touch: true, layout: 'reflow' },
  { tag: 'phone-portrait-430x932', width: 430, height: 932, touch: true, layout: 'reflow' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.map': 'application/json' };

/** A plain static server over the repo root, the way the site is hosted. */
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

class Check {
  constructor(name) {
    this.name = name;
    this.results = [];
  }
  ok(condition, label, detail = '') {
    this.results.push({ pass: !!condition, label, detail });
    console.log(`  ${condition ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
    return !!condition;
  }
  get failed() {
    return this.results.filter((r) => !r.pass);
  }
}

const inside = (inner, outer, slack = 0.75) => inner.x >= outer.x - slack && inner.y >= outer.y - slack && inner.x + inner.w <= outer.x + outer.w + slack && inner.y + inner.h <= outer.y + outer.h + slack;
const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const box = (b) => (b ? `${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.w)}x${Math.round(b.h)}` : 'none');
const near = (a, b, slack = 0.6) => !!a && !!b && Math.abs(a.x - b.x) <= slack && Math.abs(a.y - b.y) <= slack && Math.abs(a.w - b.w) <= slack && Math.abs(a.h - b.h) <= slack;

async function open(browser, origin, { width, height, touch, query = '', reducedMotion = false, blockArt = false, holdArt = 0, wait = true }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: touch ? 2 : 1,
    ...(touch ? { hasTouch: true, isMobile: true, userAgent: PHONE_UA } : {}),
    ...(reducedMotion ? { reducedMotion: 'reduce' } : {}),
  });
  const page = await context.newPage();
  const errors = [];
  const failedRequests = [];
  const art = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !(blockArt && /Failed to load resource/.test(m.text()))) errors.push(m.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`);
    if (/moxie-leads/.test(r.url())) art.push({ url: r.url(), type: r.headers()['content-type'] ?? '', status: r.status() });
  });
  if (blockArt) await page.route(/moxie-leads[^/]*\.webp(\?|$)/, (route) => route.abort());
  else if (holdArt) {
    await page.route(/moxie-leads[^/]*\.webp(\?|$)/, async (route) => {
      await sleep(holdArt);
      await route.continue().catch(() => {});
    });
  }
  await page.addInitScript(() => {
    // Every sound the page could make goes through an AudioContext; count them, and anything that plays by itself.
    window.__audio = { contexts: 0 };
    const Original = window.AudioContext;
    if (Original) {
      window.AudioContext = class extends Original {
        constructor(...a) {
          super(...a);
          window.__audio.contexts++;
        }
      };
    }
    try {
      localStorage.clear();
    } catch {
      // Storage may be unavailable; the game falls back to its defaults.
    }
  });
  const url = `${origin}/powderhounds/${query}`;
  await page.goto(withMap(url), { waitUntil: wait ? 'load' : 'commit' });
  if (wait) await ready(page);
  return { context, page, errors, failedRequests, art, url, touch, width, height };
}

function ready(page) {
  return page.waitForFunction(() => window.__powderhounds && !document.getElementById('boot'), null, { timeout: 30000 });
}

/** Everything the opening screen shows, as a player's eyes would measure it. */
function look(page) {
  return page.evaluate((held) => {
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    };
    const shown = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return r.width > 2 && r.height > 2 && style.visibility !== 'hidden' && style.display !== 'none' && style.clipPath === 'none' && Number(style.opacity) > 0.5;
    };
    const q = (sel) => document.querySelector(sel);
    /** The words a screen reader gets: text, without anything marked aria-hidden. */
    const spoken = (el) => {
      if (!el) return '';
      const copy = el.cloneNode(true);
      for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
      return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
    };
    const title = q('#title');
    /** Can the opening screen be scrolled at all, by a finger or by the page? */
    const scrolls = (() => {
      if (!title) return 0;
      const was = title.scrollTop;
      title.scrollTop = was + 40;
      const moved = title.scrollTop - was;
      title.scrollTop = was;
      return moved;
    })();
    const img = q('.title__img');
    const button = q('#start-patrol');
    const name = q('#title-name');
    const tag = q('.title__tag');
    const line = q('.title__line');
    const hud = q('#hud');
    const imgStyle = img ? getComputedStyle(img) : null;
    const buttonStyle = button ? getComputedStyle(button) : null;
    const top = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !!hit && (hit === el || el.contains(hit));
    };
    return {
      vw: window.innerWidth,
      vh: window.innerHeight,
      scroll: { x: document.documentElement.scrollWidth - window.innerWidth, y: document.documentElement.scrollHeight - window.innerHeight, title: scrolls },
      titleOn: window.__powderhounds?.title ?? null,
      titleShown: !!title && !title.hidden && getComputedStyle(title).display !== 'none',
      titleRect: rect(title),
      titleBackground: title ? getComputedStyle(title).backgroundColor : '',
      missing: !!title?.classList.contains('is-art-missing'),
      board: !!q('.overlay--board'),
      overlays: document.querySelectorAll('.overlay').length,
      hudInert: !!hud?.inert,
      hudHidden: hud ? getComputedStyle(hud).visibility === 'hidden' : false,
      headings: Array.from(document.querySelectorAll('h1')).map(spoken),
      img: img ? { rect: rect(img), src: img.currentSrc, natural: { w: img.naturalWidth, h: img.naturalHeight }, complete: img.complete, fit: imgStyle.objectFit, position: imgStyle.objectPosition, alt: img.alt, attrs: { w: img.getAttribute('width'), h: img.getAttribute('height') }, shown: imgStyle.visibility !== 'hidden' } : null,
      artRect: rect(q('.title__art')),
      stage: rect(q('.title__stage')),
      copy: rect(q('.title__copy')),
      name: { tag: name?.tagName ?? '', text: spoken(name), rect: rect(name), shown: shown(name), wordmark: rect(q('.title__wordmark')), wordmarkHidden: q('.title__wordmark')?.getAttribute('aria-hidden') === 'true' },
      tagline: { text: (tag?.textContent ?? '').trim(), rect: rect(tag), shown: shown(tag), size: tag ? parseFloat(getComputedStyle(tag).fontSize) : 0 },
      line: { text: (line?.textContent ?? '').replace(/\s+/g, ' ').trim(), rect: rect(line), shown: shown(line), size: line ? parseFloat(getComputedStyle(line).fontSize) : 0 },
      button: button
        ? {
            tag: button.tagName,
            type: button.type,
            text: (button.textContent ?? '').trim(),
            rect: rect(button),
            disabled: button.disabled,
            onTop: top(button),
            background: buttonStyle.backgroundImage + ' ' + buttonStyle.backgroundColor,
            focused: document.activeElement === button,
            focusVisible: button.matches(':focus-visible'),
            outline: { style: buttonStyle.outlineStyle, width: parseFloat(buttonStyle.outlineWidth), color: buttonStyle.outlineColor, offset: parseFloat(buttonStyle.outlineOffset) },
          }
        : null,
      active: document.activeElement?.id || document.activeElement?.tagName || '',
      media: document.querySelectorAll('audio, video').length,
      audio: window.__audio?.contexts ?? -1,
      animations: title ? title.getAnimations({ subtree: true }).length : 0,
      state: window.__powderhounds ? JSON.stringify(window.__powderhounds.state) : '',
      view: window.__powderhounds?.view ?? null,
      seed: window.__powderhounds?.seed ?? null,
      // A check run with POWDERHOUNDS_MAP set opens every page with `map=` added to its address. That is the
      // check's own parameter, so the address is compared without it, and `pinKept` says it is still there.
      search: held ? ((rest) => (rest.length ? `?${rest.join('&')}` : ''))(window.location.search.replace(/^\?/, '').split('&').filter((kv) => kv && kv !== `map=${held}`)) : window.location.search,
      pinKept: !held || window.location.search.replace(/^\?/, '').split('&').includes(`map=${held}`),
    };
  }, HELD_MAP);
}

/** The part of the poster a picture element is showing, in the poster's own pixels. */
function posterWindow(img, layout) {
  const source = layout === 'reflow' ? PORTRAIT_CROP : { x: 0, y: 0, ...POSTER };
  const [px, py] = img.position.split(' ').map((v) => parseFloat(v) / 100);
  const scale = img.fit === 'cover' ? Math.max(img.rect.w / source.w, img.rect.h / source.h) : Math.min(img.rect.w / source.w, img.rect.h / source.h);
  const drawn = { w: source.w * scale, h: source.h * scale };
  const off = { x: (img.rect.w - drawn.w) * px, y: (img.rect.h - drawn.h) * py };
  return {
    scale,
    seen: { x: source.x - off.x / scale, y: source.y - off.y / scale, w: img.rect.w / scale, h: img.rect.h / scale },
    /** A poster rectangle, where it lands on the screen. */
    toScreen: (r) => ({ x: img.rect.x + off.x + (r.x - source.x) * scale, y: img.rect.y + off.y + (r.y - source.y) * scale, w: r.w * scale, h: r.h * scale }),
  };
}

/** Is the picture dark behind the words? Mean brightness of a screenshot region, 0 to 255. */
async function brightness(page, clip) {
  const png = await page.screenshot({ clip: { x: Math.max(0, clip.x), y: Math.max(0, clip.y), width: Math.max(1, clip.w), height: Math.max(1, clip.h) } });
  return page.evaluate(async (b64) => {
    const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    return sum / (data.length / 4);
  }, png.toString('base64'));
}

/** The opening screen as it stands: the poster, the title, the line, the button. */
async function checkScreen(session, check, device, label) {
  const { page } = session;
  const v = await look(page);
  const view = { x: 0, y: 0, w: v.vw, h: v.vh };
  const reflow = device.layout === 'reflow';

  check.ok(v.titleOn === true && v.titleShown && near(v.titleRect, view, 1), `${label}: the opening screen fills the screen and is the first thing shown`, box(v.titleRect));
  check.ok(!v.board && v.overlays === 0 && v.hudInert && v.hudHidden, `${label}: no briefing, map panel or dialog is behind it for a player or a screen reader to reach`);
  check.ok(v.scroll.x <= 0 && v.scroll.y <= 0 && v.scroll.title <= 0, `${label}: nothing scrolls sideways and nothing is pushed below the fold`, `${v.scroll.x},${v.scroll.y},${v.scroll.title}`);

  const img = v.img;
  const wanted = reflow ? /\/powderhounds\/assets\/moxie-leads-portrait-[\w-]+\.webp$/ : /\/powderhounds\/assets\/moxie-leads-(?!portrait)[\w-]+\.webp$/;
  const natural = reflow ? PORTRAIT_CROP : POSTER;
  check.ok(!!img && wanted.test(new URL(img.src).pathname) && img.natural.w === natural.w && img.natural.h === natural.h, `${label}: the artwork is the ${reflow ? 'character-side crop of the' : 'whole'} supplied poster, a WebP served by the site`, img ? `${new URL(img.src).pathname.split('/').pop()} ${img.natural.w}x${img.natural.h}` : '');
  check.ok(session.art.length > 0 && session.art.every((a) => a.status === 200 && /image\/webp/.test(a.type) && new URL(a.url).origin === new URL(session.url).origin), `${label}: only local WebP files are fetched for it`, session.art.map((a) => a.url.split('/').pop()).join(', '));
  check.ok(!!img && img.alt.length > 40 && /Moxie/.test(img.alt) && /Lead/.test(img.alt), `${label}: the picture has a text description`);
  if (!img) return v;

  const win = posterWindow(img, device.layout);
  const seen = win.seen;
  const onScreen = (r) => {
    const s = win.toScreen(r);
    return { x: Math.max(s.x, img.rect.x, 0), y: Math.max(s.y, img.rect.y, 0), w: Math.min(s.x + s.w, img.rect.x + img.rect.w, v.vw) - Math.max(s.x, img.rect.x, 0), h: Math.min(s.y + s.h, img.rect.y + img.rect.h, v.vh) - Math.max(s.y, img.rect.y, 0) };
  };
  const share = (r) => {
    const s = onScreen(r);
    return (Math.max(0, s.w) * Math.max(0, s.h)) / (r.w * r.h * win.scale * win.scale);
  };
  const b = v.button;
  const buttonArt = b ? { x: seen.x + (b.rect.x - img.rect.x) / win.scale, y: seen.y + (b.rect.y - img.rect.y) / win.scale, w: b.rect.w / win.scale, h: b.rect.h / win.scale } : null;

  if (!reflow) {
    check.ok(inside(img.rect, view) && Math.abs(img.rect.w / img.rect.h - POSTER.w / POSTER.h) < 0.004 && near(seen, { x: 0, y: 0, ...POSTER }, 1), `${label}: the whole poster is on screen as one picture, uncropped and unstretched`, `${box(img.rect)} in ${v.vw}x${v.vh}`);
    check.ok(Math.abs(img.rect.w - v.vw) < 1.5 || Math.abs(img.rect.h - v.vh) < 1.5, `${label}: the poster is as large as the screen allows`);
    check.ok(share(ART.lettering) > 0.999 && share(ART.face) > 0.999 && share(ART.harness) > 0.999 && share(ART.lead) > 0.999, `${label}: the baked-in lettering, Moxie and the Lead are all in view`);
    const lettering = win.toScreen(ART.lettering);
    check.ok(lettering.x + lettering.w < v.vw / 2 && win.toScreen(ART.lead).x > v.vw / 2, `${label}: the title stays on the left, the characters on the right`);
    check.ok(!v.name.shown && !v.tagline.shown && v.name.rect.w <= 1.5 && v.name.rect.h <= 1.5, `${label}: no second title is drawn over the poster's own lettering`);
    const capHeight = (268 - 206) * win.scale;
    check.ok(capHeight >= 26, `${label}: the poster's lettering is large enough to read`, `POWDERHOUNDS ${Math.round(capHeight)} px tall, ${Math.round(400 * win.scale)} px wide`);
    if (b && buttonArt) {
      check.ok(buttonArt.y > ART.lettering.y + ART.lettering.h + 4, `${label}: Start Patrol sits below the tagline, clear of the poster's title`, `${Math.round(buttonArt.y - (ART.lettering.y + ART.lettering.h))} poster px under it`);
      check.ok(overlap(buttonArt, ART.face) === 0 && overlap(buttonArt, ART.harness) === 0 && overlap(buttonArt, ART.lead) === 0 && buttonArt.x + buttonArt.w < ART.face.x - 20, `${label}: Start Patrol is clear of Moxie and the Lead`, `button ends at poster x ${Math.round(buttonArt.x + buttonArt.w)}, Moxie starts at ${ART.face.x}`);
      const letteringMid = lettering.x + lettering.w / 2;
      check.ok(Math.abs(b.rect.x + b.rect.w / 2 - letteringMid) < lettering.w * 0.08, `${label}: Start Patrol is centred under the lettering`);
    }
    if (v.line.shown) {
      const lineArt = { x: seen.x + (v.line.rect.x - img.rect.x) / win.scale, y: seen.y + (v.line.rect.y - img.rect.y) / win.scale, w: v.line.rect.w / win.scale, h: v.line.rect.h / win.scale };
      check.ok(lineArt.y > ART.lettering.y + ART.lettering.h && overlap(lineArt, ART.face) === 0 && lineArt.x + lineArt.w < ART.face.x, `${label}: the line sits under the tagline, off the artwork's title and off Moxie`);
    }
  } else {
    check.ok(seen.x >= ART.lettering.x + ART.lettering.w + 8, `${label}: the crop starts right of the poster's lettering, so no part of a baked-in letter shows`, `crop starts at poster x ${Math.round(seen.x)}, lettering ends at ${ART.lettering.x + ART.lettering.w}`);
    check.ok(img.rect.x <= 0.5 && img.rect.x + img.rect.w >= v.vw - 0.5 && img.rect.y <= 0.5 && img.rect.h >= v.vh * 0.36, `${label}: the picture runs edge to edge across the top of the screen`, box(img.rect));
    check.ok(share(ART.face) > 0.999, `${label}: Moxie's face is in the picture`, `${Math.round(share(ART.face) * 100)}%`);
    check.ok(share(ART.harness) > 0.999, `${label}: her orange harness is in the picture`, `${Math.round(share(ART.harness) * 100)}%`);
    check.ok(share(ART.lead) > 0.8, `${label}: the Lead is in the picture`, `${Math.round(share(ART.lead) * 100)}%`);
    const face = win.toScreen(ART.face);
    check.ok(face.y + face.h < img.rect.y + img.rect.h * 0.91, `${label}: her face is above where the picture fades into the page`);
    check.ok(v.name.shown && v.name.tag === 'H1' && v.name.wordmark && v.name.wordmark.w >= v.vw * 0.7 && inside(v.name.wordmark, view), `${label}: PowderHounds is live text, large and inside the screen`, box(v.name.wordmark));
    check.ok(v.tagline.shown && /^Follow Her Lead\.$/.test(v.tagline.text) && v.tagline.size >= 12 && inside(v.tagline.rect, view), `${label}: Follow Her Lead. is live text`, `${v.tagline.size}px`);
    check.ok(v.name.rect.y >= img.rect.y + img.rect.h - 2 && v.tagline.rect.y >= v.name.rect.y + v.name.rect.h - 1, `${label}: the title reads under the picture, the tagline under the title`);
  }

  check.ok(v.headings.length === 1 && v.headings[0] === 'PowderHounds' && v.name.tag === 'H1' && v.name.wordmarkHidden, `${label}: one real heading names the game, read once by a screen reader`, v.headings.join(' | '));
  check.ok(v.tagline.text === 'Follow Her Lead.', `${label}: the tagline is in the page as text`);
  check.ok(v.line.text === LINE, `${label}: the line under the title is the one asked for`);
  if (v.line.shown && b) {
    check.ok(inside(v.line.rect, view) && v.line.rect.y + v.line.rect.h <= b.rect.y && v.line.size >= 12 && v.line.size <= parseFloat(String(b.rect.h)) && v.line.rect.h <= v.line.size * 1.4 * 2 + 2, `${label}: the line fits on two rows above the button, smaller than the button`, `${v.line.size}px`);
  }

  check.ok(!!b && b.tag === 'BUTTON' && b.type === 'button' && b.text === 'Start Patrol' && !b.disabled && b.onTop, `${label}: Start Patrol is a real button, enabled and not covered`);
  if (b) {
    const amber = /rgb\(2\d\d, 1[3-9]\d, \d{1,2}\)/.test(b.background);
    check.ok(amber, `${label}: the button is amber`, b.background.slice(0, 80));
    const minHeight = device.touch ? 48 : 44;
    check.ok(b.rect.h >= minHeight - 0.5 && b.rect.w >= 150 && inside(b.rect, view), `${label}: the button is large enough to press and wholly on screen`, box(b.rect));
    const margin = { bottom: v.vh - (b.rect.y + b.rect.h), side: Math.min(b.rect.x, v.vw - (b.rect.x + b.rect.w)) };
    check.ok(margin.bottom >= (reflow ? 28 : 20) && margin.side >= 12, `${label}: the button keeps clear of the screen edges, where browser bars and the home indicator sit`, `${Math.round(margin.bottom)} px from the bottom, ${Math.round(margin.side)} px from the side`);
    check.ok(device.touch ? !b.focused : b.focused, device.touch ? `${label}: nothing is focused for a touch player, so no keyboard pops up and no ring shows` : `${label}: Start Patrol is focused for a keyboard player`, v.active);
  }
  check.ok(v.media === 0 && v.audio === 0, `${label}: nothing plays by itself: no audio or video element, no audio context before a press`, `${v.audio} contexts`);
  check.ok(v.animations === 0, `${label}: the screen holds still; no animation is running`, `${v.animations}`);
  return v;
}

async function press(session, selector) {
  const { page } = session;
  if (session.touch) await page.tap(selector);
  else await page.click(selector);
}

/** Press Start Patrol one way. Returns what the screen showed just before. */
async function startPatrol(session, check, way, label) {
  const { page } = session;
  if (way === 'tap') await page.tap('#start-patrol');
  else if (way === 'click') await page.click('#start-patrol');
  else {
    if (way === 'tab-enter') {
      // A phone or tablet with a keyboard attached: nothing is focused yet, and the first Tab lands on the button.
      await page.keyboard.press('Tab');
    }
    const v = await look(page);
    const o = v.button.outline;
    check.ok(v.button.focused && v.button.focusVisible && o.style === 'solid' && o.width >= 2 && /rgb\(255, 255, 255\)/.test(o.color), `${label}: keyboard focus on Start Patrol shows a solid white ring`, `${o.width}px ${o.style} ${o.color}, offset ${o.offset}px`);
    if (way === 'space') await page.keyboard.press('Space');
    else {
      // Held a moment, as a real key press is: the repeats must not press anything on the next screen.
      await page.keyboard.down('Enter');
      for (let i = 0; i < 4; i++) {
        await sleep(40);
        await page.keyboard.down('Enter');
      }
      await page.keyboard.up('Enter');
    }
  }
}

/** One link on one device, Start Patrol pressed one way, through to the operations map and back out to a restart. */
async function flow(browser, origin, device, link, way, shots) {
  const check = new Check(`${device.tag} ${link.name} ${way}`);
  const label = `${device.tag}, ${link.name}`;
  console.log(`\n== ${device.name}, ${link.name}, Start Patrol by ${way} ==`);
  const session = await open(browser, origin, { ...device, query: link.query });
  const { page } = session;
  try {
    const before = await checkScreen(session, check, device, label);
    check.ok(before.seed === link.seed && before.search === link.query && before.pinKept, `${label}: the link's shift is held while the title is up`, `${before.seed}, "${before.search}"`);
    if (shots) await page.screenshot({ path: join(outDir, `title-${device.tag}-${link.seed.toLowerCase()}${link.query ? '-link' : ''}.png`) });

    // Sitting on the opening screen costs nothing: no clock, no recon minute, no drone, no key.
    await sleep(1500);
    if (!device.touch) {
      await page.evaluate(() => document.getElementById('start-patrol').blur());
      for (const key of ['m', 'Space', 'Escape', 'e', '1', 'w']) await page.keyboard.press(key);
      await page.evaluate(() => document.getElementById('start-patrol').focus());
    }
    const waited = await look(page);
    const s0 = JSON.parse(before.state);
    const s1 = JSON.parse(waited.state);
    check.ok(waited.state === before.state && waited.view === before.view && waited.titleOn === true, `${label}: 1.5 s on the opening screen${device.touch ? '' : ', and game keys pressed,'} change nothing in the shift`);
    check.ok(s1.phase === 'briefing' && s1.clock.shift === 0 && s1.briefing.budgetUsed === 0 && s1.paused === false && !s1.drone.flight, `${label}: the shift clock is at zero, all ${s1.briefing.budgetTotal} recon minutes are unspent, nothing is deployed`);

    await startPatrol(session, check, way, label);
    await page.waitForSelector('.overlay--board', { timeout: 5000 });
    const just = await look(page);
    check.ok(just.titleOn === false && just.board, `${label}: Start Patrol (${way}) opens the patrol briefing`);
    check.ok(just.active === 'board-title', `${label}: focus moves into the briefing, onto its heading`, just.active);
    await page.waitForFunction(() => document.getElementById('title').hidden, null, { timeout: 2000 });
    await sleep(120);
    const after = await look(page);
    const s2 = JSON.parse(after.state);
    const picker = await page.evaluate(() => ({
      seeds: Array.from(document.querySelectorAll('.board__seeds:not(.board__seeds--qa) .seed')).map((el) => ({ seed: el.getAttribute('data-seed'), pressed: el.getAttribute('aria-pressed') })),
      open: document.querySelector('.overlay--board [data-act="close-overlay"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      heading: document.querySelector('#board-title')?.textContent ?? '',
      inBoard: !!document.activeElement?.closest('.overlay--board'),
      dialog: document.querySelector('.overlay--board')?.getAttribute('role'),
    }));
    check.ok(after.board && !after.titleShown && !after.hudInert && !after.hudHidden && picker.inBoard && picker.dialog === 'dialog', `${label}: the briefing is the only screen up, the opening screen is gone, and focus is still inside the briefing`);
    const pressed = picker.seeds.filter((x) => x.pressed === 'true').map((x) => x.seed);
    const offered = picker.seeds.map((x) => x.seed).join(',');
    check.ok(offered === [DEFAULT_SEED, ALTERNATE_SEED, TOUR_SEED, HOURGLASS_SEED].join(',') && pressed.length === 1 && pressed[0] === link.seed && after.seed === link.seed && s2.seed === link.seed, `${label}: the briefing offers Stormline, Clearing, Kestrel to the Cache and The Hourglass Traverse, with ${SCENARIO_NAMES[link.seed]} ${link.seed} selected`, `picker ${pressed.join(',')} of ${offered}, game ${after.seed}`);
    const tour = link.seed === TOUR_SEED || link.seed === HOURGLASS_SEED;
    check.ok(/Open the operations map/.test(picker.open) && headingOf(link.seed).test(picker.heading), `${label}: the briefing ${tour ? 'is the guided tour, with' : 'still has'} its ${tour ? 'scenario' : 'shift'} picker and Open the operations map`, `${picker.heading} · ${picker.open}`);
    check.ok(tour ? !!s2.tour && s2.tour.guests.length >= 5 && s2.tour.guests.length <= 10 && s2.guests.every((g) => g.state === 'away') && s2.phase === 'briefing' : !s2.tour, tour ? `${label}: the tour is dealt with its guests on the roster and nobody on the hill yet` : `${label}: a patrol shift has no tour in it`, tour ? `${s2.tour?.guests.length} guests` : '');
    check.ok(after.search === link.query && after.pinKept, `${label}: the address is left as it was opened`, `"${after.search}"`);
    check.ok(s2.phase === 'briefing' && s2.clock.shift === 0 && s2.briefing.budgetUsed === 0 && s2.briefing.budgetTotal === s0.briefing.budgetTotal && s2.briefing.catDecision === null && !s2.drone.flight && s2.paused === false, `${label}: Start Patrol starts no countdown and deploys no one: ${s2.briefing.budgetTotal - s2.briefing.budgetUsed} of ${s2.briefing.budgetTotal} recon minutes, shift clock 0`);
    check.ok(JSON.stringify({ ...s2 }) === JSON.stringify({ ...s0 }), `${label}: the shift is exactly as it was dealt before the title was shown`);
    if (shots) await page.screenshot({ path: join(outDir, `briefing-${device.tag}-${link.seed.toLowerCase()}${link.query ? '-link' : ''}.png`) });

    // On to the map, as before.
    await press(session, '.overlay--board [data-act="close-overlay"]');
    await page.waitForFunction(() => !document.querySelector('.overlay--board'), null, { timeout: 5000 });
    let s = JSON.parse((await look(page)).state);
    check.ok(s.phase === 'briefing' && s.clock.shift === 0 && s.briefing.budgetUsed === 0, `${label}: Open the operations map shows the map with the recon budget untouched`);

    // The opening screen plays once. Views, pause and restart never bring it back.
    const titleGone = async () => {
      const x = await look(page);
      return x.titleOn === false && !x.titleShown;
    };
    const first = (await look(page)).view;
    await press(session, '.topbtns [data-act="view"]');
    await page.waitForFunction((was) => window.__powderhounds.view !== was, first, { timeout: 5000 });
    const other = (await look(page)).view;
    const viewOk = await titleGone();
    await press(session, '.topbtns [data-act="view"]');
    await page.waitForFunction((was) => window.__powderhounds.view === was, first, { timeout: 5000 });
    check.ok(viewOk && (await titleGone()) && other !== first, `${label}: switching between the map and the field view does not replay the opening screen`, `${first} > ${other} > ${first}`);

    await press(session, '.topbtns [data-act="pause"]');
    await page.waitForSelector('.overlay--pause', { timeout: 5000 });
    const pausedOk = await titleGone();
    await press(session, '.overlay--pause [data-act="pause"]');
    await page.waitForFunction(() => !document.querySelector('.overlay--pause'), null, { timeout: 5000 });
    check.ok(pausedOk && (await titleGone()), `${label}: pausing and resuming does not replay the opening screen`);

    await press(session, '.topbtns [data-act="pause"]');
    await page.waitForSelector('.overlay--pause', { timeout: 5000 });
    await press(session, '.overlay--pause [data-act="restart"]');
    await page.waitForSelector('.overlay--board', { timeout: 5000 });
    let x = await look(page);
    check.ok(x.titleOn === false && !x.titleShown && x.board && x.seed === link.seed, `${label}: Restart shift goes straight to the briefing on the same shift, not the opening screen`, x.seed);

    // Picking the other shift in the briefing restarts on it, as before, and still shows no title.
    const otherSeed = link.seed === DEFAULT_SEED ? ALTERNATE_SEED : DEFAULT_SEED;
    await press(session, `.board__seeds [data-seed="${otherSeed}"]`);
    await page.waitForFunction((seed) => window.__powderhounds.seed === seed, otherSeed, { timeout: 5000 });
    x = await look(page);
    check.ok(x.titleOn === false && !x.titleShown && x.board && x.search === (otherSeed === DEFAULT_SEED ? '' : `?seed=${otherSeed}`) && x.pinKept, `${label}: the shift picker still switches shift and rewrites the address, with no opening screen`, `${x.seed}, "${x.search}"`);

    // And on to the third scenario and back from it, the same way.
    const third = link.seed === TOUR_SEED ? ALTERNATE_SEED : TOUR_SEED;
    await press(session, `.board__seeds [data-seed="${third}"]`);
    await page.waitForFunction((seed) => window.__powderhounds.seed === seed && document.querySelector('.board__seeds:not(.board__seeds--qa) .seed[aria-pressed="true"]')?.getAttribute('data-seed') === seed, third, { timeout: 5000 });
    x = await look(page);
    const board = await page.evaluate(() => ({ heading: document.querySelector('#board-title')?.textContent ?? '', pressed: Array.from(document.querySelectorAll('.board__seeds:not(.board__seeds--qa) .seed[aria-pressed="true"]')).map((el) => el.getAttribute('data-seed')) }));
    const s3 = JSON.parse(x.state);
    check.ok(x.titleOn === false && !x.titleShown && x.board && x.search === `?seed=${third}` && x.pinKept && board.pressed.join(',') === third && (third === TOUR_SEED ? TOUR_HEADING.test(board.heading) && !!s3.tour : PATROL_HEADING.test(board.heading) && !s3.tour), `${label}: picking ${SCENARIO_NAMES[third]} in the briefing deals that scenario and rewrites the address`, `${board.heading}, "${x.search}"`);
  } catch (error) {
    check.ok(false, `${label}: ran to the end`, error.message.split('\n')[0]);
    await page.screenshot({ path: join(outDir, `title-failure-${device.tag}.png`) }).catch(() => {});
  }
  check.ok(session.errors.length === 0, `${label}: no page errors or console errors`, session.errors.slice(0, 3).join(' | '));
  check.ok(session.failedRequests.length === 0, `${label}: every asset request succeeded`, session.failedRequests.slice(0, 3).join(' | '));
  await session.context.close();
  return check;
}

/** The layout on the other screens people open the game on. */
async function sizes(browser, origin) {
  const check = new Check('sizes');
  console.log('\n== The opening screen on other screen sizes ==');
  for (const size of SIZES) {
    const label = `${size.tag}`;
    const session = await open(browser, origin, { ...size });
    try {
      await checkScreen(session, check, size, label);
      await session.page.screenshot({ path: join(outDir, `title-size-${size.tag}.png`) });
      await press(session, '#start-patrol');
      await session.page.waitForSelector('.overlay--board', { timeout: 5000 });
      const v = await look(session.page);
      check.ok(v.active === 'board-title' && v.seed === DEFAULT_SEED, `${label}: Start Patrol opens the briefing`);
    } catch (error) {
      check.ok(false, `${label}: ran to the end`, error.message.split('\n')[0]);
    }
    check.ok(session.errors.length === 0 && session.failedRequests.length === 0, `${label}: no errors and no failed requests`, [...session.errors, ...session.failedRequests].slice(0, 2).join(' | '));
    await session.context.close();
  }

  // A phone turned while the title is up: the layout follows, and the screen is not replayed or skipped.
  console.log('\n== A phone turned while the title is up ==');
  const session = await open(browser, origin, { width: 390, height: 844, touch: true });
  try {
    await session.page.setViewportSize({ width: 844, height: 390 });
    await sleep(500);
    session.art.length = Math.max(1, session.art.length);
    await checkScreen(session, check, { touch: true, layout: 'poster' }, 'turned to landscape');
    await session.page.setViewportSize({ width: 390, height: 844 });
    await sleep(500);
    await checkScreen(session, check, { touch: true, layout: 'reflow' }, 'turned back upright');
  } catch (error) {
    check.ok(false, 'turned phone: ran to the end', error.message.split('\n')[0]);
  }
  await session.context.close();
  return check;
}

/** The picture arrives late: nothing on the screen moves when it does, or when the game finishes loading. */
async function loading(browser, origin) {
  const check = new Check('loading');
  console.log('\n== The poster arrives late: the layout is reserved ==');
  for (const device of DEVICES) {
    const session = await open(browser, origin, { ...device, holdArt: 4000, wait: false });
    const { page } = session;
    try {
      await page.waitForSelector('#start-patrol', { state: 'attached', timeout: 10000 });
      const measure = () =>
        page.evaluate(() => {
          const rect = (sel) => {
            const r = document.querySelector(sel)?.getBoundingClientRect();
            return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : null;
          };
          const img = document.querySelector('.title__img');
          return { loaded: img.complete && img.naturalWidth > 0, ready: !document.getElementById('boot'), stage: rect('.title__stage'), art: rect('.title__art'), img: rect('.title__img'), copy: rect('.title__copy'), name: rect('.title__name'), tag: rect('.title__tag'), line: rect('.title__line'), button: rect('#start-patrol'), disabled: document.getElementById('start-patrol').disabled, status: document.getElementById('boot')?.textContent ?? '' };
        });
      const early = await measure();
      check.ok(!early.loaded && early.img.w > 0 && early.img.h > 0 && early.button.w > 0, `${device.tag}: before the picture has arrived its place is already held and the button is drawn`, `picture ${box(early.img)}`);
      if (!early.ready) check.ok(early.disabled && /Loading/.test(early.status), `${device.tag}: until the game has loaded the button is disabled and says why`, early.status);
      await page.screenshot({ path: join(outDir, `title-loading-${device.tag}.png`) });
      await page.waitForFunction(() => {
        const img = document.querySelector('.title__img');
        return img.complete && img.naturalWidth > 0;
      }, null, { timeout: 15000 });
      await ready(page);
      await sleep(200);
      const late = await measure();
      const same = ['stage', 'art', 'img', 'copy', 'name', 'tag', 'line', 'button'].filter((k) => !near(early[k], late[k], 0.5));
      check.ok(late.loaded && late.ready && same.length === 0, `${device.tag}: nothing moves when the picture and the game arrive`, same.length ? `moved: ${same.map((k) => `${k} ${box(early[k])} > ${box(late[k])}`).join('; ')}` : `button ${box(late.button)}`);
      check.ok(!late.disabled, `${device.tag}: the button is enabled once the game is ready`);
    } catch (error) {
      check.ok(false, `${device.tag}: ran to the end`, error.message.split('\n')[0]);
    }
    await session.context.close();
  }
  const html = await readFile(join(repoRoot, 'powderhounds', 'index.html'), 'utf8').catch(() => '');
  if (html) {
    check.ok(/<img[^>]*class="title__img"[^>]*width="1024"[^>]*height="576"/.test(html) && /<source[^>]*width="568"[^>]*height="576"/.test(html), 'The picture and its phone crop carry their width and height in the markup');
    check.ok(/viewport-fit=cover/.test(html), 'The page asks for the whole screen, so the safe-area insets are reported');
    const css = /href="(\/powderhounds\/assets\/[^"]+\.css)"/.exec(html);
    const sheet = css ? await readFile(join(repoRoot, css[1]), 'utf8').catch(() => '') : '';
    check.ok(/safe-area-inset-bottom/.test(sheet) && /safe-area-inset-left/.test(sheet) && /safe-area-inset-right/.test(sheet), 'The opening screen pads itself by the device safe-area insets');
  }
  return check;
}

/** The poster cannot be fetched at all. */
async function missing(browser, origin) {
  const check = new Check('missing');
  console.log('\n== The poster fails to load ==');
  for (const device of DEVICES) {
    const session = await open(browser, origin, { ...device, blockArt: true });
    const { page } = session;
    try {
      await page.waitForFunction(() => document.getElementById('title').classList.contains('is-art-missing'), null, { timeout: 5000 });
      await sleep(150);
      const v = await look(page);
      const view = { x: 0, y: 0, w: v.vw, h: v.vh };
      await page.screenshot({ path: join(outDir, `title-missing-${device.tag}.png`) });
      check.ok(v.missing && v.img && !v.img.shown, `${device.tag}: the broken picture is not shown`);
      check.ok(v.name.shown && v.name.tag === 'H1' && v.name.text === 'PowderHounds' && v.name.wordmark.w >= Math.min(v.vw * 0.3, 300) && inside(v.name.wordmark, view), `${device.tag}: PowderHounds shows as text`, box(v.name.wordmark));
      check.ok(v.tagline.shown && v.tagline.text === 'Follow Her Lead.' && inside(v.tagline.rect, view) && v.tagline.rect.y >= v.name.rect.y + v.name.rect.h - 1, `${device.tag}: Follow Her Lead. shows as text under it`, `${v.tagline.size}px`);
      const b = v.button;
      check.ok(b && !b.disabled && b.onTop && inside(b.rect, view) && b.rect.y >= v.tagline.rect.y + v.tagline.rect.h, `${device.tag}: Start Patrol is under them, on screen and enabled`, box(b?.rect));
      const around = { x: Math.min(v.name.wordmark.x, b.rect.x) - 8, y: v.name.wordmark.y - 8, w: Math.max(v.name.wordmark.w, b.rect.w) + 16, h: v.tagline.rect.y + v.tagline.rect.h - v.name.wordmark.y + 16 };
      const lum = await brightness(page, around);
      const whole = await brightness(page, view);
      check.ok(lum < 110 && whole < 70, `${device.tag}: the words are on a dark background`, `brightness ${Math.round(whole)} of 255 over the screen, ${Math.round(lum)} around the title with its light lettering`);
      check.ok(v.scroll.x <= 0 && v.scroll.title <= 0, `${device.tag}: nothing overflows`);
      await press(session, '#start-patrol');
      await page.waitForSelector('.overlay--board', { timeout: 5000 });
      const after = await look(page);
      check.ok(after.titleOn === false && after.active === 'board-title', `${device.tag}: Start Patrol still opens the briefing`);
    } catch (error) {
      check.ok(false, `${device.tag}: ran to the end`, error.message.split('\n')[0]);
    }
    check.ok(session.errors.length === 0, `${device.tag}: no page errors`, session.errors.slice(0, 2).join(' | '));
    await session.context.close();
  }
  return check;
}

/** The hand-over is a quick fade, and is skipped for reduced motion. */
async function motion(browser, origin) {
  const check = new Check('motion');
  console.log('\n== The fade, and reduced motion ==');
  const watch = async (options) => {
    const session = await open(browser, origin, { width: 1440, height: 900, touch: false, ...options });
    const { page } = session;
    const result = await page.evaluate(async () => {
      const title = document.getElementById('title');
      const style = getComputedStyle(title);
      const duration = style.transitionProperty === 'none' ? 0 : Math.max(...style.transitionDuration.split(',').map((v) => parseFloat(v) * (v.trim().endsWith('ms') ? 1 : 1000)));
      const t0 = performance.now();
      // The moment the opening screen is taken away, noted as it happens. Timing it after the two-frame wait below
      // would add however long those frames took, and on a software renderer one frame of the map can be a second.
      let gone = null;
      const seen = new MutationObserver(() => {
        if (title.hidden && gone === null) gone = performance.now() - t0;
      });
      seen.observe(title, { attributes: true, attributeFilter: ['hidden'] });
      document.getElementById('start-patrol').click();
      const immediately = { hidden: title.hidden, leaving: title.classList.contains('is-leaving'), inert: title.inert, board: false };
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      immediately.board = !!document.querySelector('.overlay--board');
      while (!title.hidden && performance.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 10));
      await Promise.resolve();
      seen.disconnect();
      return { duration, immediately, took: gone ?? performance.now() - t0, hidden: title.hidden, property: style.transitionProperty };
    });
    await session.context.close();
    return result;
  };
  try {
    const lively = await watch({});
    check.ok(lively.property === 'opacity' && lively.duration > 0 && lively.duration <= 250, 'The only transition is a fade of the opening screen, a quarter second at most', `${lively.property} ${lively.duration} ms`);
    check.ok(lively.immediately.leaving && lively.immediately.inert && lively.immediately.board && lively.hidden && lively.took <= 500, 'The briefing is up at once behind the fade, and the opening screen is gone within half a second', `${Math.round(lively.took)} ms`);
    const calm = await watch({ reducedMotion: true });
    check.ok(calm.duration === 0 && calm.immediately.hidden && !calm.immediately.leaving && calm.immediately.board, 'With reduced motion there is no fade: the opening screen is gone on the press', `${Math.round(calm.took)} ms`);
  } catch (error) {
    check.ok(false, 'motion: ran to the end', error.message.split('\n')[0]);
  }
  return check;
}

/** The seed parser and its fallbacks are as they were; the title is in front of every one of them. */
async function seeds(browser, origin) {
  const check = new Check('seeds');
  console.log('\n== Seed links and fallbacks ==');
  const cases = [
    { query: '?seed=', seed: DEFAULT_SEED, why: 'an empty seed falls back to the default shift' },
    { query: '?seed=%20%20', seed: DEFAULT_SEED, why: 'a blank seed falls back to the default shift' },
    { query: '?seed=%20CLEARING-0907%20', seed: ALTERNATE_SEED, why: 'spaces around a seed are trimmed' },
    { query: '?seed=MY-OWN-SHIFT-77', seed: 'MY-OWN-SHIFT-77', why: 'any other seed is played as given' },
    { query: '?fixture=two', seed: 'RESCUE-TWO-07', why: 'a fixture link opens its fixture' },
    { query: '?fixture=nope', seed: DEFAULT_SEED, why: 'an unknown fixture falls back to the default shift' },
    { query: '?seed=CLEARING-0907&fixture=two', seed: ALTERNATE_SEED, why: 'a seed wins over a fixture' },
    { query: '?seed=CLEARING-0907&speed=2', seed: ALTERNATE_SEED, why: 'other parameters are left alone' },
    { query: '?seed=KESTREL-TOUR-0601', seed: TOUR_SEED, why: 'the guided tour link opens the tour' },
    { query: '?seed=%20KESTREL-TOUR-0601%20', seed: TOUR_SEED, why: 'spaces around the tour seed are trimmed' },
    { query: '?fixture=tour-five', seed: 'KESTREL-TOUR-FIVE', why: 'a tour fixture link opens its fixture' },
    { query: '?seed=HOURGLASS-TOUR-0801', seed: HOURGLASS_SEED, why: 'the Hourglass Traverse link opens the advanced tour' },
    { query: '?fixture=hourglass-loaded', seed: 'HOURGLASS-TOUR-LOADED', why: 'an Hourglass fixture link opens its fixture' },
  ];
  for (const c of cases) {
    const session = await open(browser, origin, { width: 1280, height: 800, touch: false, query: c.query });
    try {
      const before = await look(session.page);
      await session.page.keyboard.press('Enter');
      await session.page.waitForSelector('.overlay--board', { timeout: 5000 });
      const after = await look(session.page);
      const pressed = await session.page.evaluate(() => Array.from(document.querySelectorAll('.board__seeds .seed[aria-pressed="true"]')).map((el) => el.getAttribute('data-seed')));
      const known = [DEFAULT_SEED, ALTERNATE_SEED, TOUR_SEED, HOURGLASS_SEED, 'RESCUE-TWO-07', 'KESTREL-TOUR-FIVE', 'HOURGLASS-TOUR-LOADED'].includes(c.seed);
      check.ok(before.titleOn === true && before.titleShown && !before.board && before.seed === c.seed && after.seed === c.seed && after.search === c.query && after.pinKept && (known ? pressed.length === 1 && pressed[0] === c.seed : pressed.length === 0), `${c.query}: ${c.why}, behind the opening screen and after it`, `${after.seed}${pressed.length ? `, picker ${pressed[0]}` : ', no picker button pressed'}`);
    } catch (error) {
      check.ok(false, `${c.query}: ran to the end`, error.message.split('\n')[0]);
    }
    await session.context.close();
  }
  return check;
}

async function main() {
  await mkdir(outDir, { recursive: true });
  let origin = arg('url', null);
  let server = null;
  if (origin) origin = origin.replace(/\/powderhounds\/?$/, '');
  else {
    if (!existsSync(join(repoRoot, 'powderhounds', 'index.html'))) throw new Error('No build at ../powderhounds/. Run `npm run build` first.');
    ({ server, origin } = await serveRepo());
  }
  console.log(`PowderHounds opening screen check against ${origin}/powderhounds/`);
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const want = (group) => !ONLY || ONLY.split(',').includes(group);

  const checks = [];
  if (want('flow')) {
    for (const device of DEVICES) {
      for (const [i, link] of LINKS.entries()) {
        // Every link on every device, with the ways of pressing the button shared out so each is used on each device.
        const ways = device.touch ? device.ways : [device.ways[i % device.ways.length]];
        for (const [j, way] of ways.entries()) checks.push(await flow(browser, origin, device, link, way, j === 0));
      }
    }
  }
  if (want('sizes')) checks.push(await sizes(browser, origin));
  if (want('loading')) checks.push(await loading(browser, origin));
  if (want('missing')) checks.push(await missing(browser, origin));
  if (want('motion')) checks.push(await motion(browser, origin));
  if (want('seeds')) checks.push(await seeds(browser, origin));

  await browser.close();
  server?.close();

  const failed = checks.flatMap((c) => c.failed.map((f) => `${c.name}: ${f.label}${f.detail ? ` (${f.detail})` : ''}`));
  const total = checks.reduce((n, c) => n + c.results.length, 0);
  await writeFile(join(outDir, 'title-summary.json'), JSON.stringify({ origin, groups: checks.map((c) => ({ name: c.name, passed: c.results.length - c.failed.length, total: c.results.length })), failed }, null, 2));
  console.log(`\n${total - failed.length} of ${total} checks passed.`);
  if (failed.length) {
    console.log('Failed:');
    for (const f of failed) console.log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
