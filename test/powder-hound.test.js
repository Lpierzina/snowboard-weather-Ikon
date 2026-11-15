import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  dogSpotlight,
  forecastCenters,
  lessons,
  officialResources,
  resortForecastLinks,
  reviews,
  snowLayers,
  videos
} from '../powder-hound/content.js';
import { getSlopeScene, slopePresets, slopeScenes } from '../powder-hound/slope-simulator.js';

const isHttps = value => {
  const url = new URL(value);
  return url.protocol === 'https:';
};

test('forecast directory contains only secure outbound links and useful coverage', () => {
  assert.ok(forecastCenters.length >= 12);
  assert.ok(forecastCenters.every(center => center.name && center.region && center.states && isHttps(center.url)));
  assert.ok(officialResources.every(resource => isHttps(resource.url)));
});

test('mapped resorts point only to explicit official forecast pages', () => {
  assert.ok(Object.keys(resortForecastLinks).length > 0);
  for (const mapping of Object.values(resortForecastLinks)) {
    assert.ok(mapping.label);
    assert.ok(isHttps(mapping.url));
    assert.notEqual(mapping.url, 'https://avalanche.org/');
  }
});

test('Snow Lab content is attributed and clearly reviewed', () => {
  assert.ok(snowLayers.length >= 4);
  assert.ok(lessons.length >= 5);
  for (const lesson of lessons) {
    assert.ok(lesson.source);
    assert.ok(isHttps(lesson.sourceUrl));
    assert.match(lesson.lastReviewed, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(lesson.review);
  }
});

test('video and dog sources are credited, while unapproved nominations remain hidden', () => {
  assert.equal(videos.length, 2);
  assert.ok(videos.every(video => video.creator && isHttps(video.sourceUrl)));
  assert.equal(dogSpotlight.video.id, '1AQnKO50Ea0');
  assert.equal(dogSpotlight.video.creator, 'Oregon Public Broadcasting · Oregon Field Guide');
  assert.equal(dogSpotlight.nominationUrl, null);
});

test('gear cards do not claim field testing or expose unconfigured offers', () => {
  assert.ok(reviews.length >= 4);
  assert.ok(reviews.every(review => review.type !== 'Field-tested'));
  assert.ok(reviews.every(review => review.tested && review.notTested && review.reviewed));
  assert.ok(reviews.every(review => review.offer === null));
});

test('subroute assets work without relying on a trailing slash', async () => {
  const html = await readFile(new URL('../powder-hound/index.html', import.meta.url), 'utf8');
  assert.match(html, /href="\/powder-hound\/styles\.css"/);
  assert.match(html, /src="\/powder-hound\/app\.js"/);
  assert.match(html, /powder-hound-social\.png/);
  assert.match(html, /name="twitter:image"/);
});

test('Build a Slope defines all 12 authored teaching scenes', () => {
  assert.equal(Object.keys(slopeScenes).length, 12);
  const expected = {
    'bonded|none|none': 'hold',
    'bonded|fresh|none': 'hold',
    'bonded|wind|none': 'hold',
    'bonded|none|rider': 'hold',
    'bonded|fresh|rider': 'hold',
    'bonded|wind|rider': 'hold',
    'weak|none|none': 'hold',
    'weak|fresh|none': 'hold',
    'weak|wind|none': 'release',
    'weak|none|rider': 'stop',
    'weak|fresh|rider': 'stop',
    'weak|wind|rider': 'release'
  };
  for (const [key, outcome] of Object.entries(expected)) {
    const scene = slopeScenes[key];
    assert.equal(scene.outcome, outcome, key);
    assert.ok(scene.stages.length >= 2, key);
    assert.ok(scene.explanation && scene.tryNext, key);
  }
});

test('Build a Slope presets use the same deterministic scene table', () => {
  assert.equal(getSlopeScene(slopePresets.bonded).outcome, 'hold');
  assert.equal(getSlopeScene(slopePresets.stops).outcome, 'stop');
  assert.equal(getSlopeScene(slopePresets.releases).outcome, 'release');
});

test('Build a Slope keeps education links and no-script Snow Lab content in the page', async () => {
  const html = await readFile(new URL('../powder-hound/index.html', import.meta.url), 'utf8');
  const simulator = await readFile(new URL('../powder-hound/slope-simulator.js', import.meta.url), 'utf8');
  assert.match(html, /data-slope-simulator/);
  assert.match(html, /<noscript>/);
  assert.match(html, /Fictional teaching example/);
  assert.match(simulator, /avalanche-release\/slab-avalanche-release/);
  assert.match(html, /avalanche-courses/);
});

test('Build a Slope exposes staged playback and labeled surface shapes without native SVG tooltips', async () => {
  const html = await readFile(new URL('../powder-hound/index.html', import.meta.url), 'utf8');
  assert.match(html, /class="stage-strip"/);
  assert.match(html, /data-action="pause"/);
  assert.match(html, /data-action="compare"/);
  assert.match(html, /WIND-LOADED POCKET/);
  assert.match(html, /aria-label="Fictional mountain snowpack cross-section"/);
  assert.match(html, /aria-describedby="terrain-description"/);
  assert.doesNotMatch(html, /<title id="terrain-title">/);
});
