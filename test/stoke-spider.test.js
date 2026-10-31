import test from 'node:test';
import assert from 'node:assert/strict';
import { spiderPoints, stokeSpiderAxes } from '../stoke-spider.js';

test('stoke spider normalizes and caps measured snow metrics', () => {
  const axes = stokeSpiderAxes({
    seasonSnowCm: 375,
    forecastSnowCm: 150,
    snowDepthCm: 125,
    recent7dCm: null
  }, 72);

  assert.deepEqual(axes.map(axis => axis.ratio), [0.5, 1, 0.5, null]);
});

test('spider points place four metrics clockwise from the top', () => {
  const points = spiderPoints([
    { id: 'top', ratio: 1 },
    { id: 'right', ratio: 1 },
    { id: 'bottom', ratio: 1 },
    { id: 'left', ratio: 1 }
  ], 100, 50);

  assert.deepEqual(points.map(point => [Math.round(point.x), Math.round(point.y)]), [
    [100, 50],
    [150, 100],
    [100, 150],
    [50, 100]
  ]);
});
