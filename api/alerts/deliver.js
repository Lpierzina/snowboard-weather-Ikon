import {
  kv, recordKey, sendPowderAlert, siteUrl, subscriberSetKey
} from '../_lib/alerts.js';
import { ALERT_RESORTS } from '../_lib/resorts.js';
import { getWeather } from '../_lib/weather.js';

const COOLDOWN_MS = 48 * 60 * 60 * 1000;

async function forecastInches(resort) {
  const query = {
    latitude: String(resort.lat),
    longitude: String(resort.lon),
    elevation: String(resort.elevation),
    hourly: 'snowfall',
    forecast_days: '4',
    timeformat: 'unixtime',
    timezone: 'UTC'
  };
  let body;
  try {
    body = (await getWeather('forecast', query)).value;
  } catch {
    body = (await getWeather('met', query)).value;
  }
  const now = Date.now() / 1000;
  const snowfallCm = (body?.hourly?.time || []).reduce((total, time, index) => {
    const timestamp = Number(time);
    if (timestamp < now - 3600 || timestamp >= now + 72 * 3600) return total;
    return total + Math.max(0, Number(body.hourly.snowfall?.[index]) || 0);
  }, 0);
  return snowfallCm / 2.54;
}

export default async function handler(request, response) {
  if (request.method !== 'GET') return response.status(405).json({ error: 'Method not allowed' });
  const expected = process.env.CRON_SECRET;
  if (!expected || request.headers.authorization !== `Bearer ${expected}`) {
    return response.status(401).json({ error: 'Unauthorized' });
  }
  try {
    const ids = (await kv(['SMEMBERS', subscriberSetKey]) || []).slice(0, 10_000);
    const forecastCache = new Map();
    let delivered = 0;
    let failed = 0;
    for (const id of ids) {
      const raw = await kv(['GET', recordKey(id)]);
      if (!raw) {
        await kv(['SREM', subscriberSetKey, id]);
        continue;
      }
      const record = JSON.parse(raw);
      if (record.status !== 'active') continue;
      record.lastAlerts ||= {};
      const candidates = [];
      for (const resortId of record.resorts || []) {
        const resort = ALERT_RESORTS.get(resortId);
        if (!resort) continue;
        const lastAt = Date.parse(record.lastAlerts[resortId] || 0);
        if (Number.isFinite(lastAt) && Date.now() - lastAt < COOLDOWN_MS) continue;
        if (!forecastCache.has(resortId)) {
          forecastCache.set(resortId, forecastInches(resort).catch(() => null));
        }
        const snowfall = await forecastCache.get(resortId);
        if (Number.isFinite(snowfall) && snowfall >= record.thresholdInches) candidates.push({ resort, snowfall });
      }
      candidates.sort((a, b) => b.snowfall - a.snowfall);
      for (const candidate of candidates.slice(0, 2)) {
        const unsubscribeUrl = `${siteUrl(request)}/api/alerts/unsubscribe?token=${encodeURIComponent(record.unsubscribeToken)}`;
        try {
          await sendPowderAlert(record, candidate.resort, candidate.snowfall, unsubscribeUrl);
          record.lastAlerts[candidate.resort.id] = new Date().toISOString();
          delivered += 1;
        } catch {
          failed += 1;
        }
      }
      await kv(['SET', recordKey(id), JSON.stringify(record)]);
    }
    return response.status(200).json({ checked: ids.length, delivered, failed });
  } catch {
    return response.status(500).json({ error: 'Alert delivery failed' });
  }
}

