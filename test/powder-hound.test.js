import test from 'node:test';
import assert from 'node:assert/strict';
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

