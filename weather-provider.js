import { normalizeForecast, normalizeModelResponse } from './forecast-normalizer.js';
import { localDateKey, rowsInWindow } from './forecast-aggregation.js';

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const ENSEMBLE_URL = 'https://ensemble-api.open-meteo.com/v1/ensemble';
const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
const CACHE_MS = 30 * 60 * 1000;
const STALE_CACHE_MS = 48 * 60 * 60 * 1000;
const STORAGE_PREFIX = 'powder-chase-weather:';
const memoryCache = new Map();

const HOURLY = [
  'snowfall', 'precipitation', 'rain', 'temperature_2m', 'wind_speed_10m',
  'wind_gusts_10m', 'visibility', 'freezing_level_height', 'snow_depth', 'weather_code'
].join(',');

function gatewayUrl(endpoint, params) {
  const origin = typeof location === 'undefined' ? 'http://localhost' : location.origin;
  const gateway = new URL('/api/weather', origin);
  gateway.searchParams.set('endpoint', endpoint);
  for (const [key, value] of params) gateway.searchParams.set(key, value);
  return gateway.toString();
}

function readStored(key) {
  if (typeof localStorage === 'undefined') return null;
  try {
    const cached = JSON.parse(localStorage.getItem(`${STORAGE_PREFIX}${key}`));
    if (cached && Date.now() - cached.time <= STALE_CACHE_MS) return cached;
  } catch {
    // Browser cache failures must never block live weather.
  }
  return null;
}

function store(key, value) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify({ time: Date.now(), value }));
  } catch {
    const weatherKeys = Object.keys(localStorage).filter(item => item.startsWith(STORAGE_PREFIX));
    weatherKeys.slice(0, Math.ceil(weatherKeys.length / 3)).forEach(item => localStorage.removeItem(item));
    try { localStorage.setItem(`${STORAGE_PREFIX}${key}`, JSON.stringify({ time: Date.now(), value })); } catch { /* no-op */ }
  }
}

async function fetchJson(url, signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 7_500);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`Weather service returned ${response.status}`);
    return response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error.name === 'AbortError') throw new Error('Weather service timed out');
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

async function requestJson(url, signal, endpoint) {
  const cached = memoryCache.get(url);
  if (cached && Date.now() - cached.time < CACHE_MS) return cached.value;
  const source = new URL(url);
  const candidates = [gatewayUrl(endpoint, source.searchParams), url];
  let lastError;
  for (const candidate of candidates) {
    try {
      const value = await fetchJson(candidate, signal);
      memoryCache.set(url, { time: Date.now(), value });
      store(url, value);
      return value;
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      lastError = error;
    }
  }
  const stale = readStored(url);
  if (stale) {
    memoryCache.set(url, stale);
    return stale.value;
  }
  throw lastError;
}

async function requestMetForecast(resort, level = 'mid', signal) {
  const point = resort.elevations?.[level] || resort;
  const params = new URLSearchParams({
    latitude: point.lat ?? resort.lat,
    longitude: point.lon ?? resort.lon,
    elevation: point.elevation ?? resort.elevation
  });
  const key = `met:${params}`;
  const cached = memoryCache.get(key);
  if (cached && Date.now() - cached.time < CACHE_MS) return cached.value;
  try {
    const value = await fetchJson(gatewayUrl('met', params), signal);
    memoryCache.set(key, { time: Date.now(), value });
    store(key, value);
    return value;
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    const stale = readStored(key);
    if (stale) return stale.value;
    throw error;
  }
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
  try {
    const body = await requestJson(`${FORECAST_URL}?${params}`, signal, 'forecast');
    const results = Array.isArray(body) ? body : [body];
    if (results.length !== resorts.length) throw new Error('Unexpected forecast response size');
    return results.map(result => normalizeForecast(result));
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    const fallbacks = await Promise.allSettled(resorts.map(async resort => {
      const body = await requestMetForecast(resort, 'mid', signal);
      return normalizeForecast(body, 'MET Norway independent fallback');
    }));
    if (fallbacks.every(result => result.status === 'rejected')) throw error;
    return fallbacks.map(result => result.status === 'fulfilled' ? result.value : null);
  }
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
  try {
    const response = await requestJson(`${FORECAST_URL}?${params}`, signal, 'forecast');
    return normalizeForecast(response, 'Open-Meteo best match');
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    const response = await requestMetForecast(resort, level, signal);
    return normalizeForecast(response, 'MET Norway independent fallback');
  }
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
      const response = await requestJson(`${FORECAST_URL}?${params}`, signal, 'forecast');
      const normalized = normalizeModelResponse(response, model.name, model.id);
      const rows = rowsInWindow(normalized, hours);
      return normalized && rows.length ? normalized : null;
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      return null;
    }
  });
  jobs.push((async () => {
    try {
      const response = await requestMetForecast(resort, level, signal);
      return normalizeForecast(response, 'MET Norway independent forecast');
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      return null;
    }
  })());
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
    const response = await requestJson(`${ENSEMBLE_URL}?${params}`, signal, 'ensemble');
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
    const response = await requestJson(`${ARCHIVE_URL}?${params}`, signal, 'archive');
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
  fallback: 'MET Norway Locationforecast (independent forecast; snowfall is estimated from precipitation type, amount, and temperature)',
  models: MODEL_CONFIG.map(model => model.name),
  ensemble: 'NOAA GFS ensemble via Open-Meteo',
  historical: 'Open-Meteo Historical Weather API reanalysis plus recent model data',
  observations: null,
  cacheMinutes: CACHE_MS / 60000
};
