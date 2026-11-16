import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { sourceHash } from '../powderhounds-src/scripts/source-hash.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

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
  const assets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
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
