import { normalizeForecast, normalizeModelResponse } from './forecast-normalizer.js';
import { localDateKey, rowsInWindow } from './forecast-aggregation.js';

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const ENSEMBLE_URL = 'https://ensemble-api.open-meteo.com/v1/ensemble';
const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
const CACHE_MS = 30 * 60 * 1000;
const memoryCache = new Map();

const HOURLY = [
  'snowfall', 'precipitation', 'rain', 'temperature_2m', 'wind_speed_10m',
  'wind_gusts_10m', 'visibility', 'freezing_level_height', 'snow_depth', 'weather_code'
].join(',');

async function requestJson(url, signal) {
  const cached = memoryCache.get(url);
  if (cached && Date.now() - cached.time < CACHE_MS) return cached.value;
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Weather service returned ${response.status}`);
  const value = await response.json();
  memoryCache.set(url, { time: Date.now(), value });
  return value;
}

export async function fetchForecastBatch(resorts, signal) {
  const params = new URLSearchParams({
    latitude: resorts.map(item => item.lat).join(','),
    longitude: resorts.map(item => item.lon).join(','),
    elevation: resorts.map(item => item.elevation).join(','),
    hourly: HOURLY,
    past_days: '7',
    forecast_days: '8',
    timeformat: 'unixtime',
    timezone: 'auto',
    wind_speed_unit: 'kmh',
    temperature_unit: 'celsius',
    precipitation_unit: 'mm'
  });
  const body = await requestJson(`${FORECAST_URL}?${params}`, signal);
  const results = Array.isArray(body) ? body : [body];
  if (results.length !== resorts.length) throw new Error('Unexpected forecast response size');
  return results.map(result => normalizeForecast(result));
}

export async function fetchElevationForecast(resort, level, signal) {
  const point = resort.elevations?.[level];
  if (!point || !Number.isFinite(point.elevation)) return null;
  const params = new URLSearchParams({
    latitude: point.lat ?? resort.lat,
    longitude: point.lon ?? resort.lon,
    elevation: point.elevation,
    hourly: HOURLY,
    past_days: '7',
    forecast_days: '8',
    timeformat: 'unixtime',
    timezone: resort.timezone || 'auto',
    wind_speed_unit: 'kmh',
    temperature_unit: 'celsius',
    precipitation_unit: 'mm'
  });
  const response = await requestJson(`${FORECAST_URL}?${params}`, signal);
  return normalizeForecast(response, 'Open-Meteo best match');
}

const MODEL_CONFIG = [
  { id: 'gfs_seamless', name: 'NOAA GFS' },
  { id: 'icon_seamless', name: 'DWD ICON' },
  { id: 'ecmwf_ifs025', name: 'ECMWF IFS 0.25°' }
];

export async function fetchModelComparison(resort, level, hours, signal) {
  const point = resort.elevations?.[level];
  if (!point) return [];
  const jobs = MODEL_CONFIG.map(async model => {
    const params = new URLSearchParams({
      latitude: point.lat ?? resort.lat,
      longitude: point.lon ?? resort.lon,
      elevation: point.elevation,
      models: model.id,
      hourly: HOURLY,
      forecast_days: '8',
      timeformat: 'unixtime',
      timezone: resort.timezone || 'auto'
    });
    try {
      const response = await requestJson(`${FORECAST_URL}?${params}`, signal);
      const normalized = normalizeModelResponse(response, model.name, model.id);
      const rows = rowsInWindow(normalized, hours);
      return normalized && rows.length ? normalized : null;
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      return null;
    }
  });
  return (await Promise.all(jobs)).filter(Boolean);
}

export async function fetchEnsembleTotals(resort, level, hours, signal) {
  const point = resort.elevations?.[level];
  if (!point) return [];
  const params = new URLSearchParams({
    latitude: point.lat ?? resort.lat,
    longitude: point.lon ?? resort.lon,
    elevation: point.elevation,
    models: 'gfs_seamless',
    hourly: 'snowfall',
    forecast_days: '8',
    timeformat: 'unixtime',
    timezone: resort.timezone || 'auto'
  });
  try {
    const response = await requestJson(`${ENSEMBLE_URL}?${params}`, signal);
    const hourly = response?.hourly;
    if (!hourly?.time) return [];
    const now = Date.now() / 1000;
    const indexes = hourly.time.map(Number).map((time, index) => ({ time, index }))
      .filter(item => item.time >= now - 3600 && item.time < now + hours * 3600)
      .map(item => item.index);
    return Object.entries(hourly)
      .filter(([key, values]) => key.startsWith('snowfall_member') && Array.isArray(values))
      .map(([, values]) => indexes.reduce((sum, index) => sum + Math.max(0, Number(values[index]) || 0), 0))
      .filter(Number.isFinite);
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    return [];
  }
}

const dateKey = date => date.toISOString().slice(0, 10);

export function snowfallSeasonStart(latitude, now = new Date()) {
  const month = now.getUTCMonth();
  const year = now.getUTCFullYear();
  const southern = latitude < 0;
  const startMonth = southern ? 4 : 9;
  const startYear = month >= startMonth ? year : year - 1;
  return `${startYear}-${String(startMonth + 1).padStart(2, '0')}-01`;
}

export async function fetchSeasonSnowfall(resort, forecast, signal, now = new Date(), point = resort.elevations?.mid ?? resort) {
  const startDate = snowfallSeasonStart(resort.lat, now);
  const archiveEndDate = new Date(now);
  archiveEndDate.setUTCDate(archiveEndDate.getUTCDate() - 6);
  const archiveEnd = dateKey(archiveEndDate);
  if (archiveEnd < startDate) return null;
  const params = new URLSearchParams({
    latitude: point.lat ?? resort.lat,
    longitude: point.lon ?? resort.lon,
    elevation: point.elevation ?? resort.elevation,
    start_date: startDate,
    end_date: archiveEnd,
    daily: 'snowfall_sum',
    timezone: resort.timezone || 'auto'
  });
  try {
    const response = await requestJson(`${ARCHIVE_URL}?${params}`, signal);
    if (!Array.isArray(response?.daily?.snowfall_sum)) return null;
    const archivedCm = response.daily.snowfall_sum.reduce((sum, value) => sum + Math.max(0, Number(value) || 0), 0);
    const nowSeconds = now.getTime() / 1000;
    const recentCm = (forecast?.rows || [])
      .filter(row => row.time <= nowSeconds && localDateKey(row.time, forecast.timezone) > archiveEnd)
      .reduce((sum, row) => sum + (Number.isFinite(row.snowfallCm) ? row.snowfallCm : 0), 0);
    return { snowfallCm: archivedCm + recentCm, startDate };
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    return null;
  }
}

export const providerMetadata = {
  forecast: 'Open-Meteo Forecast API (best-match, statistically downscaled to the requested elevation)',
  models: MODEL_CONFIG.map(model => model.name),
  ensemble: 'NOAA GFS ensemble via Open-Meteo',
  historical: 'Open-Meteo Historical Weather API reanalysis plus recent model data',
  observations: null,
  cacheMinutes: CACHE_MS / 60000
};
