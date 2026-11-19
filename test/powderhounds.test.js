import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { sourceHash } from '../powderhounds-src/scripts/source-hash.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const bytes = (path) => readFile(new URL(`../${path}`, import.meta.url));

/** Width and height from a WebP file's header. */
function webpSize(file) {
  assert.equal(file.toString('latin1', 0, 4), 'RIFF');
  assert.equal(file.toString('latin1', 8, 12), 'WEBP');
  const kind = file.toString('latin1', 12, 16);
  if (kind === 'VP8 ') return { width: file.readUInt16LE(26) & 0x3fff, height: file.readUInt16LE(28) & 0x3fff };
  if (kind === 'VP8L') {
    const bits = file.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (kind === 'VP8X') return { width: file.readUIntLE(24, 3) + 1, height: file.readUIntLE(27, 3) + 1 };
  throw new Error(`not a WebP image chunk: ${kind}`);
}

test('PowderHounds is linked from Powder Chase and the Powder Hound page', async () => {
  const home = await read('index.html');
  const hound = await read('powder-hound/index.html');

  assert.match(home, /<a href="\.\/powderhounds\/"[^>]*>Play PowderHounds/);
  assert.match(hound, /<a href="\.\.\/powderhounds\/">Play PowderHounds<\/a>/);
});

test('adding PowderHounds keeps the existing Powder Hound page and Snow Lab routes', async () => {
  const home = await read('index.html');
  const hound = await read('powder-hound/index.html');

  assert.match(home, /<a href="\.\/powder-hound\/" class="hound-nav">Powder Hound<\/a>/);
  for (const anchor of ['storms', 'finder', 'snow-map', 'favorites']) {
    assert.ok(home.includes(`id="${anchor}"`), `home page keeps #${anchor}`);
  }
  assert.match(hound, /<section id="snow-lab">/);
  assert.match(hound, /<a href="#snow-lab">Snow Lab<\/a>/);
  assert.match(hound, /<a href="#forecasts">Official Forecasts<\/a>/);
});

test('the committed PowderHounds build loads every asset from /powderhounds/', async () => {
  const html = await read('powderhounds/index.html');
  const assets = [...html.matchAll(/(?:src|srcset|href)="([^"]+)"/g)]
    .map((match) => match[1])
    .filter((url) => !url.startsWith('data:'));

  assert.ok(assets.some((url) => url.endsWith('.js')), 'the game script is referenced');
  assert.ok(assets.some((url) => url.endsWith('.css')), 'the HUD stylesheet is referenced');
  for (const url of assets) {
    assert.match(url, /^\/powderhounds\/assets\//, `${url} is served from the game route, so a refresh on /powderhounds/ or /powderhounds finds it`);
    await access(new URL(`..${url}`, import.meta.url));
  }
  assert.ok(assets.every((url) => !/^(https?:)?\/\//.test(url)), 'no external asset service');
});

test('the committed PowderHounds build matches its source', async () => {
  const { sourceHash: built } = JSON.parse(await read('powderhounds/build-info.json'));
  const current = await sourceHash(fileURLToPath(new URL('../powderhounds-src/', import.meta.url)));

  assert.equal(built, current, 'powderhounds-src changed without a rebuild: run `npm run powderhounds:build`');
});

test('the PowderHounds opening screen is the supplied poster, kept unchanged and served as local WebP', async () => {
  const original = await bytes('powderhounds-src/art/moxie-leads-through-the-storm.jpg');
  assert.equal(
    createHash('sha256').update(original).digest('hex'),
    '458144f2016ea16ba12145f28edcc072bf0ac8ada78ec8a17ef42d00265fc3b6',
    'the supplied artwork is kept byte for byte; the WebP files are derived from it by powderhounds-src/scripts/title-art.mjs',
  );

  const html = await read('powderhounds/index.html');
  const poster = /<img[^>]*class="title__img"[^>]*>/.exec(html)?.[0] ?? '';
  const crop = /<source[^>]*>/.exec(html)?.[0] ?? '';
  const files = [
    { tag: poster, attr: 'src', name: /^\/powderhounds\/assets\/moxie-leads-[\w-]+\.webp$/, source: 'moxie-leads.webp', width: 1024, height: 576 },
    { tag: crop, attr: 'srcset', name: /^\/powderhounds\/assets\/moxie-leads-portrait-[\w-]+\.webp$/, source: 'moxie-leads-portrait.webp', width: 568, height: 576 },
  ];
  for (const { tag, attr, name, source, width, height } of files) {
    const url = new RegExp(`${attr}="([^"]+)"`).exec(tag)?.[1] ?? '';
    assert.match(url, name, `${source} is referenced from the game route`);
    // The size is in the markup so the picture's place is held before it arrives.
    assert.ok(tag.includes(`width="${width}"`) && tag.includes(`height="${height}"`), `${source} carries its width and height`);
    const built = await bytes(url.slice(1));
    assert.deepEqual(webpSize(built), { width, height });
    assert.ok(built.equals(await bytes(`powderhounds-src/src/assets/title/${source}`)), `${source} in the build is the file in the source tree`);
    assert.ok(built.length < 150 * 1024, `${source} is ${built.length} bytes`);
  }
  assert.match(crop, /media="\(max-width: 600px\) and \(orientation: portrait\)"/, 'the character-side crop is for upright phones');
  assert.match(poster, /alt="[^"]*Moxie[^"]*Lead[^"]*"/, 'the poster has a text description');
});

test('the PowderHounds opening screen is plain markup, not drawn by the game script: a heading, the tagline and a real Start Patrol button', async () => {
  const html = await read('powderhounds/index.html');
  const title = html.indexOf('<div id="title"');

  assert.ok(title > 0, 'the opening screen is in the page as served');
  assert.match(html, /<link rel="stylesheet"[^>]*href="\/powderhounds\/assets\/[^"]+\.css"/, 'and is laid out by the stylesheet');
  assert.match(html, /<script type="module"[^>]*src="\/powderhounds\/assets\/[^"]+\.js"/, 'the game script is a module, so it does not hold up the first paint');
  const screen = html.slice(title);
  assert.match(screen, /<h1 id="title-name"[^>]*>\s*<span class="title__sr">PowderHounds<\/span>/);
  assert.equal([...html.matchAll(/<h1\b/g)].length, 1, 'one heading names the game');
  assert.match(screen, /<p class="title__tag">Follow Her Lead\.<\/p>/);
  assert.match(screen.replace(/<\/?span>/g, ''), /Take the first patrol shift after the storm\. Search the mountain with Moxie\./);
  assert.match(screen, /<button type="button" id="start-patrol"[^>]*>Start Patrol<\/button>/);
  assert.doesNotMatch(html, /<(audio|video)\b|autoplay/i, 'nothing plays by itself');
});
