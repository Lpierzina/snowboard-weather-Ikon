const PROVIDERS = {
  forecast: 'https://api.open-meteo.com/v1/forecast',
  ensemble: 'https://ensemble-api.open-meteo.com/v1/ensemble',
  archive: 'https://archive-api.open-meteo.com/v1/archive'
};

const ALLOWED_PARAMETERS = new Set([
  'latitude', 'longitude', 'elevation', 'hourly', 'daily', 'past_days',
  'forecast_days', 'start_date', 'end_date', 'timeformat', 'timezone',
  'wind_speed_unit', 'temperature_unit', 'precipitation_unit', 'models'
]);
const ALLOWED_HOURLY = new Set([
  'snowfall', 'precipitation', 'rain', 'temperature_2m', 'wind_speed_10m',
  'wind_gusts_10m', 'visibility', 'freezing_level_height', 'snow_depth', 'weather_code'
]);
const ALLOWED_MODELS = new Set(['gfs_seamless', 'icon_seamless', 'ecmwf_ifs025']);
const memoryCache = new Map();
const FRESH_MS = 30 * 60 * 1000;
const STALE_MS = 24 * 60 * 60 * 1000;

const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

function cacheGet(key, allowStale = false) {
  const cached = memoryCache.get(key);
  if (!cached) return null;
  const age = Date.now() - cached.time;
  if (age <= FRESH_MS || (allowStale && age <= STALE_MS)) return { ...cached, stale: age > FRESH_MS };
  memoryCache.delete(key);
  return null;
}

function cacheSet(key, value) {
  memoryCache.set(key, { value, time: Date.now() });
  if (memoryCache.size > 250) {
    const oldest = [...memoryCache.entries()].sort((a, b) => a[1].time - b[1].time).slice(0, 50);
    oldest.forEach(([oldKey]) => memoryCache.delete(oldKey));
  }
}

async function fetchJson(url, options = {}) {
  const cached = cacheGet(url);
  if (cached) return cached;
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await fetch(url, { ...options, signal: controller.signal });
      if (!response.ok) {
        const error = new Error(`Weather provider returned ${response.status}`);
        error.status = response.status;
        throw error;
      }
      const value = await response.json();
      cacheSet(url, value);
      return { value, stale: false };
    } catch (error) {
      lastError = error;
      if (error.status && error.status < 500 && error.status !== 429) break;
      if (attempt < 2) await sleep(200 * (2 ** attempt));
    } finally {
      clearTimeout(timeout);
    }
  }
  const stale = cacheGet(url, true);
  if (stale) return stale;
  throw lastError;
}

function validatedProviderUrl(endpoint, query) {
  const base = PROVIDERS[endpoint];
  if (!base) throw Object.assign(new Error('Unsupported weather endpoint'), { status: 400 });
  const params = new URLSearchParams();
  for (const [key, rawValue] of Object.entries(query)) {
    if (key === 'endpoint' || rawValue === undefined) continue;
    if (!ALLOWED_PARAMETERS.has(key)) {
      throw Object.assign(new Error(`Unsupported weather parameter: ${key}`), { status: 400 });
    }
    const value = Array.isArray(rawValue) ? rawValue[0] : String(rawValue);
    if (value.length > 2_000 || /[\r\n]/.test(value)) {
      throw Object.assign(new Error('Invalid weather parameter'), { status: 400 });
    }
    params.set(key, value);
  }
  if (!params.has('latitude') || !params.has('longitude')) {
    throw Object.assign(new Error('Latitude and longitude are required'), { status: 400 });
  }
  const coordinates = (name, minimum, maximum) => {
    const values = params.get(name).split(',');
    if (!values.length || values.length > 5 || values.some(value => !Number.isFinite(Number(value)) || Number(value) < minimum || Number(value) > maximum)) {
      throw Object.assign(new Error(`Invalid ${name}`), { status: 400 });
    }
    return values;
  };
  const latitudes = coordinates('latitude', -90, 90);
  const longitudes = coordinates('longitude', -180, 180);
  if (latitudes.length !== longitudes.length) throw Object.assign(new Error('Coordinate counts must match'), { status: 400 });
  if (params.has('elevation')) {
    const elevations = coordinates('elevation', -500, 9_000);
    if (elevations.length !== latitudes.length) throw Object.assign(new Error('Elevation count must match coordinates'), { status: 400 });
  }
  if (params.has('hourly') && params.get('hourly').split(',').some(item => !ALLOWED_HOURLY.has(item))) {
    throw Object.assign(new Error('Unsupported hourly weather field'), { status: 400 });
  }
  if (params.has('daily') && params.get('daily') !== 'snowfall_sum') {
    throw Object.assign(new Error('Unsupported daily weather field'), { status: 400 });
  }
  if (params.has('models') && params.get('models').split(',').some(item => !ALLOWED_MODELS.has(item))) {
    throw Object.assign(new Error('Unsupported forecast model'), { status: 400 });
  }
  for (const [name, maximum] of [['forecast_days', 16], ['past_days', 7]]) {
    if (params.has(name) && (!Number.isInteger(Number(params.get(name))) || Number(params.get(name)) < 0 || Number(params.get(name)) > maximum)) {
      throw Object.assign(new Error(`Invalid ${name}`), { status: 400 });
    }
  }
  if (params.has('timezone') && !/^(auto|UTC|[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)*)$/.test(params.get('timezone'))) {
    throw Object.assign(new Error('Invalid timezone'), { status: 400 });
  }
  const url = `${base}?${params}`;
  if (url.length > 8_000) throw Object.assign(new Error('Weather request is too large'), { status: 413 });
  return url;
}

const snowRatio = temperatureC => {
  if (temperatureC <= -12) return 1.5;
  if (temperatureC <= -7) return 1.3;
  if (temperatureC <= -2) return 1.1;
  return 0.7;
};

function metSnowfall(details, symbolCode, temperatureC) {
  const precipitationMm = Number(details?.precipitation_amount) || 0;
  const snowWeather = /snow|sleet/.test(symbolCode || '');
  if (!snowWeather && !(temperatureC <= 0 && precipitationMm > 0)) return 0;
  return precipitationMm * snowRatio(temperatureC);
}

function normalizeMetForecast(body, latitude, longitude, elevation) {
  const timeseries = body?.properties?.timeseries;
  if (!Array.isArray(timeseries)) throw new Error('MET Norway returned an unexpected response');
  const hourly = {
    time: [], snowfall: [], precipitation: [], rain: [], temperature_2m: [],
    wind_speed_10m: [], wind_gusts_10m: [], visibility: [],
    freezing_level_height: [], snow_depth: [], weather_code: []
  };
  for (const item of timeseries) {
    const instant = item?.data?.instant?.details || {};
    const next = item?.data?.next_1_hours || item?.data?.next_6_hours || {};
    const precipitation = Number(next.details?.precipitation_amount) || 0;
    const temperature = Number.isFinite(Number(instant.air_temperature)) ? Number(instant.air_temperature) : null;
    const symbol = next.summary?.symbol_code || '';
    const snowfall = metSnowfall(next.details, symbol, temperature);
    hourly.time.push(Math.floor(Date.parse(item.time) / 1000));
    hourly.snowfall.push(snowfall);
    hourly.precipitation.push(precipitation);
    hourly.rain.push(Math.max(0, precipitation - snowfall / Math.max(0.1, snowRatio(temperature))));
    hourly.temperature_2m.push(temperature);
    hourly.wind_speed_10m.push(Number.isFinite(Number(instant.wind_speed)) ? Number(instant.wind_speed) * 3.6 : null);
    hourly.wind_gusts_10m.push(Number.isFinite(Number(instant.wind_speed_of_gust)) ? Number(instant.wind_speed_of_gust) * 3.6 : null);
    hourly.visibility.push(null);
    hourly.freezing_level_height.push(null);
    hourly.snow_depth.push(null);
    hourly.weather_code.push(null);
  }
  return {
    latitude: Number(latitude),
    longitude: Number(longitude),
    elevation: Number(elevation),
    timezone: 'UTC',
    generationtime_ms: null,
    provider: 'MET Norway Locationforecast',
    provider_updated_at: body?.properties?.meta?.updated_at,
    hourly
  };
}

async function fetchMet(query) {
  const latitude = Number(query.latitude);
  const longitude = Number(query.longitude);
  const elevation = Number(query.elevation);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
      !Number.isFinite(elevation) || elevation < -500 || elevation > 9_000) {
    throw Object.assign(new Error('Valid latitude, longitude, and elevation are required'), { status: 400 });
  }
  const params = new URLSearchParams({
    lat: latitude.toFixed(4),
    lon: longitude.toFixed(4),
    altitude: String(Math.round(elevation))
  });
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/complete?${params}`;
  const contact = process.env.POWDER_CHASE_CONTACT || 'https://github.com/Lpierzina/snowboard-weather-Ikon';
  const result = await fetchJson(url, { headers: { 'User-Agent': `PowderChase/4.0 ${contact}` } });
  return { value: normalizeMetForecast(result.value, latitude, longitude, elevation), stale: result.stale };
}

export async function getWeather(endpoint, query) {
  if (endpoint === 'met') return fetchMet(query);
  return fetchJson(validatedProviderUrl(endpoint, query));
}

