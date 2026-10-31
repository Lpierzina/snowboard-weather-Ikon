export const ELEVATION_LEVELS = ['base', 'mid', 'summit'];

export function availableElevationLevels(resort) {
  return ELEVATION_LEVELS.filter(level => Number.isFinite(resort.elevations?.[level]?.elevation));
}

export function elevationStatus(resort, level) {
  const point = resort.elevations?.[level];
  if (!point || !Number.isFinite(point.elevation)) {
    return { available: false, reason: 'Elevation data unavailable.' };
  }
  return {
    available: true,
    point,
    method: 'Model-adjusted forecast',
    disclosure: 'Open-Meteo statistically downscales a gridded model forecast to the selected terrain elevation. It is not an instrument reading at that elevation.'
  };
}
