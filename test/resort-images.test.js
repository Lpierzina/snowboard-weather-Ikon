import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import { RESORT_IMAGES } from '../resort-images.js';

test('every resort has a local, attributed mountain photo', async () => {
  const appSource = await readFile(new URL('../app.js', import.meta.url), 'utf8');
  const resortIds = [...appSource.matchAll(/\{id:'([^']+)',name:/g)].map(match => match[1]);

  assert.equal(resortIds.length, 50);
  assert.deepEqual(Object.keys(RESORT_IMAGES), resortIds);

  await Promise.all(resortIds.map(async id => {
    const image = RESORT_IMAGES[id];
    assert.match(image.src, new RegExp(`^assets/resorts/${id}\\.webp$`));
    assert.ok(image.alt.includes('mountain'));
    assert.match(image.source, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.ok(image.credit);
    assert.ok(image.license);
    await access(new URL(`../${image.src}`, import.meta.url));
  }));
});
