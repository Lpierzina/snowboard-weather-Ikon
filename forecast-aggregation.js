const finite = values => values.filter(Number.isFinite);
const mean = values => {
  const valid = finite(values);
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null;
};
const max = values => {
  const valid = finite(values);
  return valid.length ? Math.max(...valid) : null;
};

export function rowsInWindow(forecast, hours, nowSeconds = Date.now() / 1000) {
  return (forecast?.rows || []).filter(row => row.time >= nowSeconds - 3600 && row.time < nowSeconds + hours * 3600);
}

export function rowsInPastWindow(forecast, hours, nowSeconds = Date.now() / 1000) {
  return (forecast?.rows || []).filter(row => row.time >= nowSeconds - hours * 3600 && row.time <= nowSeconds);
}

export function aggregateRows(rows) {
  if (!rows?.length) return null;
  return {
    snowfallCm: rows.reduce((sum, row) => sum + (Number.isFinite(row.snowfallCm) ? row.snowfallCm : 0), 0),
    precipitationMm: rows.reduce((sum, row) => sum + (Number.isFinite(row.precipitationMm) ? row.precipitationMm : 0), 0),
    rainMm: rows.reduce((sum, row) => sum + (Number.isFinite(row.rainMm) ? row.rainMm : 0), 0),
    averageTemperatureC: mean(rows.map(row => row.temperatureC)),
    maximumWindKmh: max(rows.map(row => row.windKmh)),
    maximumGustKmh: max(rows.map(row => row.gustKmh)),
    averageVisibilityM: mean(rows.map(row => row.visibilityM)),
    averageFreezingLevelM: mean(rows.map(row => row.freezingLevelM)),
    startTime: rows[0].time,
    endTime: rows.at(-1).time,
    count: rows.length
  };
}

export function summarizeForecast(forecast, hours, nowSeconds) {
  return aggregateRows(rowsInWindow(forecast, hours, nowSeconds));
}

export function summarizeRecentSnow(forecast, hours, nowSeconds = Date.now() / 1000) {
  const rows = rowsInPastWindow(forecast, hours, nowSeconds);
  if (!rows.length) return null;
  return rows.reduce((sum, row) => sum + (Number.isFinite(row.snowfallCm) ? row.snowfallCm : 0), 0);
}

export function currentSnowDepth(forecast, nowSeconds = Date.now() / 1000) {
  const rows = (forecast?.rows || []).filter(row => row.time <= nowSeconds && Number.isFinite(row.snowDepthM));
  return rows.length ? rows.at(-1).snowDepthM * 100 : null;
}

export function localDateKey(timestamp, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date(timestamp * 1000));
  const value = type => parts.find(part => part.type === type)?.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

export function aggregateByLocalDay(forecast, timeZone = forecast?.timezone || 'UTC', nowSeconds = Date.now() / 1000) {
  const grouped = new Map();
  for (const row of forecast?.rows || []) {
    if (row.time < nowSeconds - 3600) continue;
    const key = localDateKey(row.time, timeZone);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(row);
  }
  return [...grouped.entries()].map(([date, rows]) => ({ date, rows, summary: aggregateRows(rows) }));
}

export function consolidateModels(modelSummaries) {
  const valid = modelSummaries.filter(item => Number.isFinite(item?.summary?.snowfallCm));
  if (!valid.length) return null;
  const totals = valid.map(item => item.summary.snowfallCm).sort((a, b) => a - b);
  const middle = Math.floor(totals.length / 2);
  return {
    snowfallCm: totals.length % 2 ? totals[middle] : (totals[middle - 1] + totals[middle]) / 2,
    method: 'Median of normalized model totals for the same elevation and period',
    modelCount: valid.length
  };
}
