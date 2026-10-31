import test from 'node:test';
import assert from 'node:assert/strict';
import { ELEVATION_DATA_SOURCE, RESORT_METADATA } from '../resort-metadata.js';

test('every directory resort has usable base and summit metadata', () => {
  const entries = Object.entries(RESORT_METADATA);
  assert.equal(entries.length, 53);
  for (const [id, resort] of entries) {
    assert.ok(Number.isFinite(resort.baseM), `${id} needs a base elevation`);
    assert.ok(Number.isFinite(resort.summitM), `${id} needs a summit elevation`);
    assert.ok(resort.baseM < resort.summitM, `${id} elevations must be ordered`);
    assert.match(resort.website, /^https:\/\//, `${id} needs an official HTTPS website`);
  }
});

test('elevation metadata identifies its public source', () => {
  assert.match(ELEVATION_DATA_SOURCE.url, /^https:\/\//);
  assert.ok(ELEVATION_DATA_SOURCE.name);
});
