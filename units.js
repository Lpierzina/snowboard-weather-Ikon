export const KMH_TO_MPH = 0.621371;
export const M_TO_FT = 3.28084;
export const KM_TO_MI = 0.621371;
export const CM_PER_IN = 2.54;

export const celsiusToFahrenheit = value => value * 9 / 5 + 32;
export const fahrenheitToCelsius = value => (value - 32) * 5 / 9;
export const kmhToMph = value => value * KMH_TO_MPH;
export const mphToKmh = value => value / KMH_TO_MPH;
export const cmToInches = value => value / CM_PER_IN;
export const inchesToCm = value => value * CM_PER_IN;
export const metersToFeet = value => value * M_TO_FT;
export const feetToMeters = value => value / M_TO_FT;
export const kmToMiles = value => value * KM_TO_MI;
export const milesToKm = value => value / KM_TO_MI;

const finite = value => Number.isFinite(value);
const number = (value, digits = 0) => finite(value)
  ? value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits })
  : '—';

export function formatTemperature(celsius, system) {
  return finite(celsius) ? `${number(system === 'metric' ? celsius : celsiusToFahrenheit(celsius))}°${system === 'metric' ? 'C' : 'F'}` : '—';
}

export function formatWind(kmh, system) {
  return finite(kmh) ? `${number(system === 'metric' ? kmh : kmhToMph(kmh))} ${system === 'metric' ? 'km/h' : 'mph'}` : '—';
}

export function formatSnow(cm, system, digits = 1) {
  return finite(cm) ? `${number(system === 'metric' ? cm : cmToInches(cm), digits)} ${system === 'metric' ? 'cm' : 'in'}` : '—';
}

export function formatElevation(meters, system) {
  return finite(meters) ? `${number(system === 'metric' ? meters : metersToFeet(meters))} ${system === 'metric' ? 'm' : 'ft'}` : 'Unavailable';
}

export function formatVisibility(meters, system) {
  if (!finite(meters)) return '—';
  const km = meters / 1000;
  return `${number(system === 'metric' ? km : kmToMiles(km), 1)} ${system === 'metric' ? 'km' : 'mi'}`;
}

export function formatFreezingLevel(meters, system) {
  return formatElevation(meters, system);
}
