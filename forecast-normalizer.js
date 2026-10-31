const numeric = value => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

export function normalizeForecast(response, model = 'Open-Meteo best match') {
  const hourly = response?.hourly;
  if (!hourly || !Array.isArray(hourly.time)) return null;

  const rows = hourly.time.map((time, index) => ({
    time: numeric(time),
    snowfallCm: Math.max(0, numeric(hourly.snowfall?.[index]) ?? 0),
    precipitationMm: Math.max(0, numeric(hourly.precipitation?.[index]) ?? 0),
    rainMm: Math.max(0, numeric(hourly.rain?.[index]) ?? 0),
    temperatureC: numeric(hourly.temperature_2m?.[index]),
    windKmh: Math.max(0, numeric(hourly.wind_speed_10m?.[index]) ?? 0),
    gustKmh: Math.max(0, numeric(hourly.wind_gusts_10m?.[index]) ?? 0),
    visibilityM: numeric(hourly.visibility?.[index]),
    freezingLevelM: numeric(hourly.freezing_level_height?.[index]),
    snowDepthM: numeric(hourly.snow_depth?.[index]),
    weatherCode: numeric(hourly.weather_code?.[index])
  })).filter(row => Number.isFinite(row.time));

  return {
    model,
    latitude: numeric(response.latitude),
    longitude: numeric(response.longitude),
    elevationM: numeric(response.elevation),
    timezone: response.timezone || 'UTC',
    generatedAt: Date.now(),
    rows
  };
}

export function normalizeModelResponse(response, model, variableSuffix = '') {
  if (!response?.hourly?.time) return null;
  const suffix = variableSuffix ? `_${variableSuffix}` : '';
  const hourly = response.hourly;
  const mapped = {
    ...response,
    hourly: {
      time: hourly.time,
      snowfall: hourly[`snowfall${suffix}`] || hourly.snowfall,
      precipitation: hourly[`precipitation${suffix}`] || hourly.precipitation,
      rain: hourly[`rain${suffix}`] || hourly.rain,
      temperature_2m: hourly[`temperature_2m${suffix}`] || hourly.temperature_2m,
      wind_speed_10m: hourly[`wind_speed_10m${suffix}`] || hourly.wind_speed_10m,
      wind_gusts_10m: hourly[`wind_gusts_10m${suffix}`] || hourly.wind_gusts_10m,
      visibility: hourly[`visibility${suffix}`] || hourly.visibility,
      freezing_level_height: hourly[`freezing_level_height${suffix}`] || hourly.freezing_level_height,
      snow_depth: hourly[`snow_depth${suffix}`] || hourly.snow_depth,
      weather_code: hourly[`weather_code${suffix}`] || hourly.weather_code
    }
  };
  return normalizeForecast(mapped, model);
}
