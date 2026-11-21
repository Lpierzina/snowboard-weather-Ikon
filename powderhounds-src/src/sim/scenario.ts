// Seed to scenario. Three seeds are documented and supported in the menus: two
// patrol shifts and one guided tour. Any other seed string still produces a
// complete, deterministic shift, and any seed that starts KESTREL-TOUR a tour.

import type { ZoneId } from './resort';
import { ZONES } from './resort';
import { stream } from './rng';
import type { PublicReadings, SnowpackTruth, TempTrend } from './snowpack';
import type { Observation, Weather } from './types';

/** The teaching seed. The ceiling drops and the helicopter is grounded. */
export const DEFAULT_SEED = 'STORMLINE-0412';
/** The alternate seed. The storm breaks and the helicopter can fly. */
export const ALTERNATE_SEED = 'CLEARING-0907';

/** The guided tour: Kestrel to the Cache. The storm is over and guests are on the Lead's line. */
export const TOUR_SEED = 'KESTREL-TOUR-0601';
/** A tour morning where the cannon gets a result in Kestrel Chutes, for testing the reroute by hand. */
export const TOUR_LOADED_SEED = 'KESTREL-TOUR-LOADED';
export const TOUR_FIVE_SEED = 'KESTREL-TOUR-FIVE';
export const TOUR_TEN_SEED = 'KESTREL-TOUR-TEN';

const TOUR_PREFIX = 'KESTREL-TOUR';

export type ScenarioKind = 'shift' | 'tour';

export function scenarioKind(seed: string): ScenarioKind {
  return seed.trim().toUpperCase().startsWith(TOUR_PREFIX) ? 'tour' : 'shift';
}

/** The scenarios the briefing offers, in the order it lists them. */
export const SCENARIOS: readonly { seed: string; kind: ScenarioKind; title: string; label: string; blurb: string }[] = [
  { seed: DEFAULT_SEED, kind: 'shift', title: 'Stormline', label: 'Default shift', blurb: 'Storm closing in' },
  { seed: ALTERNATE_SEED, kind: 'shift', title: 'Clearing', label: 'Alternate shift', blurb: 'Storm breaking' },
  { seed: TOUR_SEED, kind: 'tour', title: 'Kestrel to the Cache', label: 'Guided tour', blurb: 'Kestrel to the Cache' },
];

/** `tour` is the morning after: the storm has gone through and left its snow behind. */
export type StormPattern = 'closing' | 'clearing' | 'tour';

/** How many guests are on a tour seed: five to ten. */
export function tourGroupSize(seed: string): number {
  const key = seed.trim().toUpperCase();
  if (key === TOUR_SEED) return 7;
  if (key === TOUR_FIVE_SEED) return 5;
  if (key === TOUR_TEN_SEED) return 10;
  if (key === TOUR_LOADED_SEED) return 6;
  return stream(key, 'tour-group').int(5, 10);
}

/** Whether the overnight wind left a slab in Kestrel Chutes that control work will release. */
export function tourKestrelLoaded(seed: string): boolean {
  const key = seed.trim().toUpperCase();
  if (key === TOUR_SEED || key === TOUR_FIVE_SEED || key === TOUR_TEN_SEED) return false;
  if (key === TOUR_LOADED_SEED) return true;
  return stream(key, 'tour-kestrel').chance(0.35);
}

export interface Scenario {
  seed: string;
  kind: ScenarioKind;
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
  if (scenarioKind(seed) === 'tour') return 'tour';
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
  if (pattern === 'tour') return createTourScenario(seed);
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
    kind: 'shift',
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

/**
 * The morning of a guided tour. The storm has passed, the sky is clear and the wind
 * has dropped. Whether the chutes still hold a slab is the one thing the seed decides
 * about the snow, and the readings only hint at it.
 */
function createTourScenario(seed: string): Scenario {
  const rng = stream(seed, 'snowpack');
  const jitter = (): number => rng.range(-0.02, 0.02);
  const loaded = tourKestrelLoaded(seed);
  const tempTrend: TempTrend = 'cooling';

  const base: Record<ZoneId, { load: number; weak: number; estimate: number; snow: number }> = {
    'north-bowl': { load: 0.8, weak: 0.75, estimate: 0.8, snow: 44 },
    'kestrel-chutes': loaded ? { load: 0.9, weak: 0.8, estimate: 0.7, snow: 38 } : { load: 0.36, weak: 0.3, estimate: 0.55, snow: 34 },
    'spruce-glades': { load: 0.3, weak: 0.3, estimate: 0.3, snow: 36 },
    hourglass: { load: 0.8, weak: 0.75, estimate: 0.75, snow: 42 },
  };

  const notes: Record<ZoneId, Observation[]> = {
    'north-bowl': [archive('Ridge station: south-west gusts loaded the bowl all night. Not on today\'s tour.', 150, false)],
    'kestrel-chutes': [
      archive('Sweep log: wind-scoured ribs, thin cover in the chute throats.', 17 * 60, true),
      archive(loaded ? 'Ridge station: the wind swung north-west before dawn and poured snow into the chutes.' : 'Ridge station: chutes sat to windward most of the night. Fresh snow, little drifting.', 150, false),
    ],
    'spruce-glades': [archive('Sweep log: soft and sheltered, no wind effect in the trees. Deep wells under the big spruce off the lane.', 17 * 60, false)],
    hourglass: [archive('Boundary log: west rope line re-set at first light. Hourglass stays closed.', 60, false)],
  };

  const zones = {} as Scenario['zones'];
  for (const id of Object.keys(ZONES) as ZoneId[]) {
    const b = base[id];
    zones[id] = {
      truth: { load: b.load + jitter(), weakLayer: b.weak + jitter() },
      readings: { snowfallCm: b.snow + rng.int(-1, 1), loadEstimate: b.estimate, slope: ZONES[id].slope, tempTrend },
      archive: notes[id],
    };
  }

  const clear: Weather = { label: 'Clear and cold', windKmh: 14, ceiling: 'flyable', snowRate: 0.04, visibility: 1 };

  return {
    seed,
    kind: 'tour',
    pattern: 'tour',
    name: 'Kestrel to the Cache',
    stormBoard: [
      `${base['kestrel-chutes'].snow} cm of new snow in the chutes and the glades. Clear, cold and calm.`,
      'Kestrel Chutes is closed until control work says otherwise. Spruce Glades is open. North Bowl stays closed today.',
      'Tomas has the sled and the Ridge Cannon crew is standing by. Moxie sweeps behind the group.',
    ],
    windFrom: loaded ? 'North-west' : 'South-west',
    tempTrend,
    weatherOpening: clear,
    weatherBuilding: clear,
    weatherStorm: clear,
    zones,
  };
}
