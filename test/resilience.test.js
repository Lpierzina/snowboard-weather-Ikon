import test from 'node:test';
import assert from 'node:assert/strict';
import { getWeather } from '../api/_lib/weather.js';
import { validateSubscription } from '../api/_lib/alerts.js';

test('weather gateway rejects parameters outside its allowlist', async () => {
  await assert.rejects(
    () => getWeather('forecast', { latitude: '40', longitude: '-111', redirect: 'https://example.com' }),
    /Unsupported weather parameter/
  );
});

test('MET Norway fallback converts precipitation, temperature, and wind to normalized weather fields', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      properties: {
        meta: { updated_at: '2026-11-13T22:00:00Z' },
        timeseries: [{
          time: '2026-11-14T00:00:00Z',
          data: {
            instant: { details: { air_temperature: -8, wind_speed: 10, wind_speed_of_gust: 15 } },
            next_1_hours: { summary: { symbol_code: 'heavysnow' }, details: { precipitation_amount: 2 } }
          }
        }]
      }
    })
  });
  try {
    const result = await getWeather('met', { latitude: '40.1234', longitude: '-111.1234', elevation: '2500' });
    assert.equal(result.value.provider, 'MET Norway Locationforecast');
    assert.equal(result.value.hourly.wind_speed_10m[0], 36);
    assert.equal(result.value.hourly.wind_gusts_10m[0], 54);
    assert.equal(result.value.hourly.snowfall[0], 2.6);
  } finally {
    global.fetch = originalFetch;
  }
});

test('alert signup accepts known favorite resorts and validates contact details', () => {
  const subscription = validateSubscription({
    channel: 'email',
    contact: ' Rider@Example.com ',
    resorts: ['snowbird', 'alta', 'not-a-resort'],
    thresholdInches: 12
  });
  assert.equal(subscription.contact, 'rider@example.com');
  assert.deepEqual(subscription.resorts, ['snowbird', 'alta']);
  assert.equal(subscription.thresholdInches, 12);
  assert.throws(
    () => validateSubscription({ channel: 'sms', contact: '206-555-1234', resorts: ['snowbird'] }),
    /international format/
  );
});

