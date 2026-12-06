import { clamp, smoothstep } from './geometry';
import { stream } from './rng';
import type { Scenario } from './scenario';
import type { Weather } from './types';

type WeatherKey = Weather & { cloudCover: number; gustKmh: number };

function key(weather: Weather): WeatherKey {
  return { ...weather, cloudCover: weather.cloudCover ?? clamp((1 - weather.visibility) * 1.4 + weather.snowRate * 0.6, 0, 1), gustKmh: weather.gustKmh ?? 0 };
}

function blend(a: WeatherKey, b: WeatherKey, t: number, label: string, ceiling: Weather['ceiling']): WeatherKey {
  const mix = (x: number, y: number): number => x + (y - x) * t;
  return {
    label, ceiling,
    windKmh: mix(a.windKmh, b.windKmh),
    snowRate: mix(a.snowRate, b.snowRate),
    visibility: mix(a.visibility, b.visibility),
    cloudCover: mix(a.cloudCover, b.cloudCover),
    gustKmh: mix(a.gustKmh, b.gustKmh),
  };
}

/** The fixed briefing forecast remains authoritative for the originally authored patrol events. */
export function patrolWeather(sc: Scenario, elapsed: number, opening: number, authority: Weather): WeatherKey {
  const initial = key(sc.weatherOpening);
  const building = key(sc.weatherBuilding);
  const storm = key(sc.weatherStorm);
  const progress = elapsed / opening;
  if (progress < 0.66) return blend(initial, building, smoothstep(0.26, 0.66, progress), authority.label, authority.ceiling);
  return blend(building, storm, smoothstep(0.67, 1, progress), authority.label, authority.ceiling);
}

/** Sample a seeded sequence at any elapsed game time. No random draws occur in the tick. */
export class TourWeather {
  private readonly profile: readonly { at: number; weather: WeatherKey }[];
  private readonly gustPhase: number;

  constructor(sc: Scenario) {
    const rng = stream(sc.seed, 'mountain-weather');
    const first = key(sc.weatherOpening);
    this.gustPhase = rng.range(0, Math.PI * 2);
    const size = rng.range(0.62, 1);
    const pace = rng.range(0.82, 1.15);
    const front = (label: string, wind: number, snow: number, visibility: number, clouds: number, gust: number): WeatherKey => ({
      ...first, label,
      windKmh: first.windKmh + wind * size, snowRate: Math.max(first.snowRate, snow * size),
      visibility: 1 - (1 - visibility) * size, cloudCover: clouds, gustKmh: gust * size,
    });
    const partly = front('Partly cloudy', 6, 0.09, 0.97, 0.45, 3);
    const light = front('Light snowfall', 10, 0.3, 0.86, 0.72, 6);
    const moderate = front('Moderate snowfall', 19, 0.62, 0.72, 0.89, 11);
    const heavy = front('Heavy snowfall', 18, 1, 0.51, 0.96, 10);
    const windy = front('Blowing snow', 32, 0.8, 0.42, 0.99, 16);
    const improve = front('Visibility improving', 5, 0.18, 0.93, 0.54, 4);
    const earlyFlurry = rng.chance(0.45);
    const sequence = earlyFlurry
      ? [first, light, partly, improve, moderate, windy, heavy, improve, first]
      : [first, partly, light, moderate, heavy, windy, moderate, improve, first];
    this.profile = sequence.map((weather, i) => ({ at: i * 50 * pace, weather }));
  }

  sample(elapsed: number): WeatherKey {
    const t = Math.max(0, elapsed) % this.profile[this.profile.length - 1].at;
    const i = this.profile.findIndex((entry) => entry.at > t);
    const a = this.profile[i - 1];
    const b = this.profile[i];
    const share = smoothstep(a.at, b.at, t);
    const deteriorating = a.weather.visibility - b.weather.visibility > 0.12 && share >= 0.32 && share < 0.62;
    const label = deteriorating ? 'Visibility deteriorating' : share < 0.5 ? a.weather.label : b.weather.label;
    const weather = blend(a.weather, b.weather, share, label, a.weather.ceiling);
    // A passing band of stronger wind, not an always-on treatment of the sky.
    weather.gustKmh *= Math.pow(0.5 + 0.5 * Math.sin(elapsed / 6 + this.gustPhase), 4);
    return weather;
  }
}

export function snowParticleCount(cap: number, weather: Weather, quality: number, low: boolean, still: boolean, mapBlend: number): number {
  return Math.round(cap * clamp(weather.snowRate * 0.92 + 0.04, 0, 1) * clamp(quality, 0, 1)
    * (low ? 0.55 : 1) * (still ? 0.3 : 1) * (1 - clamp(mapBlend, 0, 1) * 0.55));
}
