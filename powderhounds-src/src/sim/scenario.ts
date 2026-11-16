// Seed to shift. Two seeds are documented and supported in the menus; any other
// seed string still produces a complete, deterministic shift.

import type { ZoneId } from './resort';
import { ZONES } from './resort';
import { stream } from './rng';
import type { PublicReadings, SnowpackTruth, TempTrend } from './snowpack';
import type { Observation, Weather } from './types';

/** The teaching seed. The ceiling drops and the helicopter is grounded. */
export const DEFAULT_SEED = 'STORMLINE-0412';
/** The alternate seed. The storm breaks and the helicopter can fly. */
export const ALTERNATE_SEED = 'CLEARING-0907';

export type StormPattern = 'closing' | 'clearing';

export interface Scenario {
  seed: string;
  pattern: StormPattern;
  name: string;
  /** Lines for the storm board in the hut. */
  stormBoard: string[];
  windFrom: string;
  tempTrend: TempTrend;
  weatherOpening: Weather;
  weatherBuilding: Weather;
  weatherStorm: Weather;
  zones: Record<ZoneId, { truth: SnowpackTruth; readings: PublicReadings; archive: Observation[] }>;
}

export function patternForSeed(seed: string): StormPattern {
  if (seed === DEFAULT_SEED) return 'closing';
  if (seed === ALTERNATE_SEED) return 'clearing';
  return stream(seed, 'pattern').chance(0.5) ? 'closing' : 'clearing';
}

const archive = (text: string, ageMinutesAtBriefing: number, stale: boolean): Observation => ({
  source: 'archive',
  text,
  ageMinutesAtBriefing,
  takenAt: null,
  stale,
});

export function createScenario(seed: string): Scenario {
  const pattern = patternForSeed(seed);
  const rng = stream(seed, 'snowpack');
  const jitter = (): number => rng.range(-0.02, 0.02);
  const closing = pattern === 'closing';
  const tempTrend: TempTrend = closing ? 'steady' : 'warming';

  // A south-west flow loads the north-east bowl; a north-west flow loads the
  // south-east chutes. Glades sit low and sheltered either way.
  const base = closing
    ? {
        'north-bowl': { load: 0.85, weak: 0.8, estimate: 0.8, snow: 46 },
        'kestrel-chutes': { load: 0.32, weak: 0.25, estimate: 0.45, snow: 31 },
        'spruce-glades': { load: 0.5, weak: 0.5, estimate: 0.5, snow: 38 },
        hourglass: { load: 0.8, weak: 0.75, estimate: 0.75, snow: 44 },
      }
    : {
        'north-bowl': { load: 0.42, weak: 0.4, estimate: 0.5, snow: 29 },
        'kestrel-chutes': { load: 0.88, weak: 0.75, estimate: 0.85, snow: 41 },
        'spruce-glades': { load: 0.45, weak: 0.6, estimate: 0.45, snow: 33 },
        hourglass: { load: 0.7, weak: 0.8, estimate: 0.65, snow: 36 },
      };

  const notes: Record<ZoneId, Observation[]> = {
    'north-bowl': [
      archive('Sweep log: skied clean at last chair, before the storm arrived.', 17 * 60, true),
      archive(closing ? 'Ridge station: south-west gusts stripping the ridge into the bowl since midnight.' : 'Ridge station: north-west flow overnight, bowl mostly in the lee.', 150, false),
    ],
    'kestrel-chutes': [
      archive('Sweep log: wind-scoured ribs, thin cover in the chute throats.', 17 * 60, true),
      archive(closing ? 'Ridge station: chutes sat to windward most of the night.' : 'Ridge station: north-west gusts pouring snow into the chutes since midnight.', 150, false),
    ],
    'spruce-glades': [archive('Sweep log: soft and sheltered, no wind effect in the trees.', 17 * 60, true)],
    hourglass: [archive('Boundary log: west rope line drifted over. Tracks seen ducking into Hourglass.', 14 * 60, false)],
  };

  const zones = {} as Scenario['zones'];
  for (const id of Object.keys(ZONES) as ZoneId[]) {
    const b = base[id];
    zones[id] = {
      truth: { load: b.load + jitter(), weakLayer: b.weak + jitter() },
      readings: {
        snowfallCm: b.snow + rng.int(-1, 1),
        loadEstimate: b.estimate,
        slope: ZONES[id].slope,
        tempTrend,
      },
      archive: notes[id],
    };
  }

  const weatherOpening: Weather = closing
    ? { label: 'Storm lull', windKmh: 50, ceiling: 'marginal', snowRate: 0.45, visibility: 0.85 }
    : { label: 'Storm lull', windKmh: 34, ceiling: 'marginal', snowRate: 0.4, visibility: 0.85 };
  const weatherBuilding: Weather = closing
    ? { label: 'Wind building', windKmh: 58, ceiling: 'marginal', snowRate: 0.7, visibility: 0.7 }
    : { label: 'Breaks in the cloud', windKmh: 30, ceiling: 'marginal', snowRate: 0.25, visibility: 0.9 };
  const weatherStorm: Weather = closing
    ? { label: 'Whiteout pulse', windKmh: 72, ceiling: 'grounded', snowRate: 1, visibility: 0.5 }
    : { label: 'Storm breaking', windKmh: 24, ceiling: 'flyable', snowRate: 0.12, visibility: 1 };

  const stormBoard = closing
    ? [
        '46 cm overnight on the ridge. South-west wind, gusting 50 and forecast to build.',
        'Ceiling is forecast to drop through the morning. The helicopter is on standby but do not plan around it.',
        'The west rope line is drifted over. Locals have been ducking it into Hourglass.',
      ]
    : [
        '41 cm overnight on the ridge. North-west wind, easing through the morning.',
        'The storm is forecast to break and it is warming. The helicopter is on standby and may get a window.',
        'The west rope line is drifted over. Locals have been ducking it into Hourglass.',
      ];

  return {
    seed,
    pattern,
    name: closing ? 'Storm closing in' : 'Storm breaking',
    stormBoard,
    windFrom: closing ? 'South-west' : 'North-west',
    tempTrend,
    weatherOpening,
    weatherBuilding,
    weatherStorm,
    zones,
  };
}
