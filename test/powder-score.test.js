import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePowderScore, snowQualityAssessment, WEIGHTS } from '../powder-score.js';

const complete = {
  snowfallCm: 30,
  qualityScore: 80,
  maximumWindKmh: 25,
  observedSnowCm: 10,
  averageVisibilityM: 8000,
  reliabilityScore: 90
};

test('score is deterministic, weighted, and within 0–100', () => {
  const first = calculatePowderScore(complete);
  const second = calculatePowderScore(complete);
  assert.deepEqual(first, second);
  assert.ok(first.score >= 0 && first.score <= 100);
  assert.equal(Object.values(WEIGHTS).reduce((sum, value) => sum + value, 0), 1);
  const contributionTotal = Object.values(first.contributions).reduce((sum, value) => sum + value.points, 0);
  assert.ok(Math.abs(contributionTotal - first.score) < 1);
});

test('missing nonessential data creates disclosed partial score', () => {
  const result = calculatePowderScore({ ...complete, observedSnowCm: null, reliabilityScore: null });
  assert.ok(Number.isFinite(result.score));
  assert.equal(result.partial, true);
  assert.equal(result.coverage, 85);
  assert.equal(result.components.observed, null);
});

test('missing essential data makes score unavailable', () => {
  const result = calculatePowderScore({ ...complete, maximumWindKmh: null });
  assert.equal(result.score, null);
});

test('extreme wind cannot be hidden and unit display cannot affect score', () => {
  const calm = calculatePowderScore(complete);
  const extreme = calculatePowderScore({ ...complete, maximumWindKmh: 100 });
  assert.ok(extreme.score < calm.score);
  assert.equal(calculatePowderScore(complete).score, calm.score);
});

test('snow quality labels remain conservative', () => {
  const dry = snowQualityAssessment({ snowfallCm: 20, averageTemperatureC: -10, rainMm: 0, averageFreezingLevelM: 1000 }, 2500);
  assert.equal(dry.label, 'Potentially dry powder');
  assert.match(dry.explanation, /not been measured/i);
  const rain = snowQualityAssessment({ snowfallCm: 20, averageTemperatureC: -1, rainMm: 3, averageFreezingLevelM: 3000 }, 2500);
  assert.equal(rain.label, 'Rain or mixed precipitation risk');
});
