export const WEIGHTS = Object.freeze({
  snowfall: 0.40,
  quality: 0.20,
  wind: 0.15,
  observed: 0.10,
  visibility: 0.10,
  reliability: 0.05
});

const clamp = value => Math.max(0, Math.min(100, value));
const interpolate = (value, stops) => {
  if (!Number.isFinite(value)) return null;
  if (value <= stops[0][0]) return stops[0][1];
  for (let index = 1; index < stops.length; index++) {
    const [x2, y2] = stops[index];
    const [x1, y1] = stops[index - 1];
    if (value <= x2) return y1 + (y2 - y1) * ((value - x1) / (x2 - x1));
  }
  return stops.at(-1)[1];
};

export const snowfallScore = cm => interpolate(cm, [[0, 0], [2.54, 20], [15.24, 60], [30.48, 85], [50.8, 100]]);
export const windScore = kmh => interpolate(kmh, [[0, 100], [24, 95], [40, 72], [55, 42], [72, 10], [90, 0]]);
export const visibilityScore = meters => interpolate(meters, [[0, 0], [500, 10], [1000, 30], [3000, 65], [8000, 90], [16000, 100]]);
export const observedSnowScore = cm => interpolate(cm, [[0, 0], [2.54, 25], [10.16, 65], [20.32, 90], [30.48, 100]]);

export function snowQualityAssessment(summary, elevationM) {
  if (!summary || !Number.isFinite(summary.averageTemperatureC) || !Number.isFinite(summary.snowfallCm)) {
    return { score: null, label: 'Insufficient information', explanation: 'Temperature and snowfall data are required.' };
  }
  if ((summary.rainMm || 0) > 1 || (Number.isFinite(summary.averageFreezingLevelM) && Number.isFinite(elevationM) && summary.averageFreezingLevelM > elevationM + 150)) {
    return { score: 20, label: 'Rain or mixed precipitation risk', explanation: 'Forecast rain or a freezing level above the selected elevation increases mixed-precipitation risk.' };
  }
  if (summary.averageTemperatureC <= -8) {
    return { score: 92, label: 'Potentially dry powder', explanation: 'Cold temperatures and forecast snowfall suggest dry-powder potential; snow density has not been measured.' };
  }
  if (summary.averageTemperatureC <= -2) {
    return { score: 76, label: 'Mixed or moderate-density snow', explanation: 'Subfreezing temperatures support favorable snow quality, but actual density is unmeasured.' };
  }
  if (summary.averageTemperatureC <= 1) {
    return { score: 48, label: 'Potentially wet/heavy snow', explanation: 'Temperatures near freezing may produce denser snow. This is a forecast estimate, not an observation.' };
  }
  return { score: 25, label: 'Rain or mixed precipitation risk', explanation: 'Temperatures above freezing increase wet-snow or mixed-precipitation risk.' };
}

export function calculatePowderScore(input) {
  const raw = {
    snowfall: snowfallScore(input.snowfallCm),
    quality: input.qualityScore,
    wind: windScore(input.maximumWindKmh),
    observed: observedSnowScore(input.observedSnowCm),
    visibility: visibilityScore(input.averageVisibilityM),
    reliability: input.reliabilityScore
  };
  const essential = ['snowfall', 'quality', 'wind'];
  if (essential.some(key => !Number.isFinite(raw[key]))) {
    return { score: null, label: 'Score unavailable', coverage: 0, components: raw, contributions: {} };
  }

  const available = Object.entries(raw).filter(([, value]) => Number.isFinite(value));
  const availableWeight = available.reduce((sum, [key]) => sum + WEIGHTS[key], 0);
  const weighted = available.reduce((sum, [key, value]) => sum + value * WEIGHTS[key], 0);
  const score = clamp(weighted / availableWeight);
  const contributions = Object.fromEntries(available.map(([key, value]) => [
    key,
    { score: Math.round(value), points: value * WEIGHTS[key] / availableWeight, max: 100 * WEIGHTS[key] / availableWeight }
  ]));
  return {
    score: Math.round(score),
    label: score >= 90 ? 'Exceptional potential' : score >= 75 ? 'High potential' : score >= 60 ? 'Good potential' : score >= 40 ? 'Mixed conditions' : 'Limited powder potential',
    coverage: Math.round(availableWeight * 100),
    components: raw,
    contributions,
    partial: availableWeight < 0.999
  };
}
