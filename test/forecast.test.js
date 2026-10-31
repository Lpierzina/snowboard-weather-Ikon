import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregateRows, consolidateModels, currentSnowDepth, localDateKey, summarizeRecentSnow } from '../forecast-aggregation.js';
import { normalizeForecast } from '../forecast-normalizer.js';
import { uncertaintyFromTotals } from '../forecast-uncertainty.js';
import { fetchSeasonSnowfall, snowfallSeasonStart } from '../weather-provider.js';

test('normalizer preserves missing values and rejects invalid time rows', () => {
  const forecast = normalizeForecast({
    elevation: 2000,
    timezone: 'America/Denver',
    hourly: {
      time: [100, 200, 'bad'],
      snowfall: [1, -2, 4],
      snow_depth: [0.4, 0.35, 0.3],
      temperature_2m: [-5, null, -4],
      wind_speed_10m: [10, 20, 30]
    }
  });
  assert.equal(forecast.rows.length, 2);
  assert.deepEqual(forecast.rows.map(row => row.snowfallCm), [1, 0]);
  assert.equal(forecast.rows[1].temperatureC, null);
  assert.equal(forecast.rows[0].snowDepthM, 0.4);
});

test('hourly snowfall aggregation handles partial values', () => {
  const result = aggregateRows([
    { time: 1, snowfallCm: 2, precipitationMm: 3, rainMm: 0, temperatureC: -4, windKmh: 10, gustKmh: 20, visibilityM: 5000, freezingLevelM: 1500 },
    { time: 2, snowfallCm: 3, precipitationMm: 4, rainMm: 0, temperatureC: null, windKmh: 30, gustKmh: null, visibilityM: null, freezingLevelM: 1700 }
  ]);
  assert.equal(result.snowfallCm, 5);
  assert.equal(result.maximumWindKmh, 30);
  assert.equal(result.averageTemperatureC, -4);
});

test('local date grouping respects resort time zones', () => {
  const timestamp = Date.parse('2026-01-01T02:00:00Z') / 1000;
  assert.equal(localDateKey(timestamp, 'America/Denver'), '2025-12-31');
  assert.equal(localDateKey(timestamp, 'Asia/Tokyo'), '2026-01-01');
});

test('recent snow and current depth only use past model rows', () => {
  const now = 10_000;
  const forecast = {
    rows: [
      { time: now - 25 * 3600, snowfallCm: 8, snowDepthM: 0.2 },
      { time: now - 2 * 3600, snowfallCm: 2, snowDepthM: 0.3 },
      { time: now, snowfallCm: 1, snowDepthM: 0.32 },
      { time: now + 3600, snowfallCm: 9, snowDepthM: 0.4 }
    ]
  };
  assert.equal(summarizeRecentSnow(forecast, 24, now), 3);
  assert.equal(currentSnowDepth(forecast, now), 32);
});

test('snowfall season starts in October north and May south', () => {
  assert.equal(snowfallSeasonStart(40, new Date('2026-01-15T00:00:00Z')), '2025-10-01');
  assert.equal(snowfallSeasonStart(40, new Date('2026-10-15T00:00:00Z')), '2026-10-01');
  assert.equal(snowfallSeasonStart(-36, new Date('2026-02-15T00:00:00Z')), '2025-05-01');
  assert.equal(snowfallSeasonStart(-36, new Date('2026-06-15T00:00:00Z')), '2026-05-01');
});

test('season snowfall requests the selected terrain elevation', async () => {
  const originalFetch = global.fetch;
  let requestedUrl;
  global.fetch = async url => {
    requestedUrl = new URL(url);
    return { ok: true, json: async () => ({ daily: { snowfall_sum: [1, 2] } }) };
  };
  try {
    const result = await fetchSeasonSnowfall(
      { lat: 44, lon: -110, elevation: 2000 },
      { rows: [], timezone: 'UTC' },
      undefined,
      new Date('2026-10-31T12:00:00Z'),
      { lat: 44.1, lon: -110.1, elevation: 3000 }
    );
    assert.equal(requestedUrl.searchParams.get('latitude'), '44.1');
    assert.equal(requestedUrl.searchParams.get('longitude'), '-110.1');
    assert.equal(requestedUrl.searchParams.get('elevation'), '3000');
    assert.equal(result.snowfallCm, 3);
  } finally {
    global.fetch = originalFetch;
  }
});

test('model consolidation uses a median and uncertainty uses percentiles', () => {
  const consolidated = consolidateModels([
    { summary: { snowfallCm: 10 } },
    { summary: { snowfallCm: 30 } },
    { summary: { snowfallCm: 20 } }
  ]);
  assert.equal(consolidated.snowfallCm, 20);
  const uncertainty = uncertaintyFromTotals([0, 10, 20, 30, 40]);
  assert.equal(uncertainty.median, 20);
  assert.equal(uncertainty.validMembers, 5);
  assert.ok(uncertainty.p10 < uncertainty.p90);
});
