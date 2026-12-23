// Seed to scenario. The menus offer two patrol shifts, two guided tours and a
// free-ride day. Any other seed string still produces a
// complete, deterministic shift, any seed that starts KESTREL-TOUR the Kestrel
// tour, and any seed that starts HOURGLASS-TOUR the Hourglass Traverse.

import type { ZoneId } from './resort';
import { ZONES } from './resort';
import { stream } from './rng';
import { renamedSeed } from './seed-names';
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

/** The advanced tour: The Hourglass Traverse. Out of bounds through Hourglass Gully, back in through the timber. */
export const HOURGLASS_SEED = 'HOURGLASS-TOUR-0801';
/** A morning when the upper gully holds a wind slab and the board says so, for testing the turn-around by hand. */
export const HOURGLASS_LOADED_SEED = 'HOURGLASS-TOUR-LOADED';
/** A morning when both ways into the gully are posted closed: the right call is another way down, or none. */
export const HOURGLASS_CLOSED_SEED = 'HOURGLASS-TOUR-CLOSED';
export const HOURGLASS_FIVE_SEED = 'HOURGLASS-TOUR-FIVE';
export const HOURGLASS_TEN_SEED = 'HOURGLASS-TOUR-TEN';
/** Five guests who are all strong riders: the one booking Hourglass Timberline is offered to as the way off the Toe. */
export const HOURGLASS_EXPERT_SEED = 'HOURGLASS-TOUR-EXPERT';

/** The Riding Playground: no shift, no group, no incident. A place to ride and tune the riding. */
export const PLAYGROUND_SEED = 'RIDING-PLAYGROUND';
export const FIRST_TRACKS_SEED = 'FIRST-TRACKS-1001';

/** HELI-DROP: four guests, Moxie and the Lead flown from the resort to the Wild Mountain and guided down it. */
export const HELI_DROP_SEED = 'HELI-DROP-1201';
/** Four expert riders on a calm day: the couloir can be authorised after a recon pass. */
export const HELI_DROP_EXPERT_SEED = 'HELI-DROP-EXPERT';
/** A front on the peak at first: every flight is held until the weather window opens. */
export const HELI_DROP_STORM_SEED = 'HELI-DROP-STORM';
/**
 * KEEP UP WITH TOMAS: a day off. The Lead, Moxie and Tomas fly out to the Wild Mountain and Tomas leads, a different
 * way down each lap, fast. Keep up: be at the valley pickup's aircraft no more than ten seconds after him.
 */
export const HELI_TOMAS_SEED = 'HELI-DROP-TOMAS';
/**
 * MOXIE'S DAY OFF: the Lead, Moxie and the helicopter on the Wild Mountain, and nobody else. Moxie has six minutes a
 * run to put twenty squirrels up trees; the Lead flags five rocks on the way down. You start out as Moxie.
 */
export const HELI_MOXIE_SEED = 'HELI-DROP-MOXIE';
/**
 * MOXIE TAKES POINT: a rescue. Four snowboarders with no guide and no avalanche gear are under a slide just above the
 * Wild Mountain's tree line, in the last of the afternoon with a storm coming in. The Lead, Tomas and Moxie have ten
 * minutes: find the slide from the aircraft, then Moxie finds the four and the Lead and Tomas dig and sled them out.
 */
export const HELI_POINT_SEED = 'HELI-DROP-POINT';
/**
 * TITAN MOUNTAIN — AN EXTREME DAY WITH TOMAS: the biggest mountain yet, half as big again as the Wild Mountain. A dawn
 * flight from the resort, a pad of the party's choosing, then two missions at once down to the snowcat at the foot:
 * chase Tomas, hitting his jumps, and Moxie trees 30 squirrels in 10 minutes. Done, the snowcat plows the road up to
 * Titan Lodge, and a second run goes from there: Tomas faster, Moxie 35 in 8. See titan-day.ts.
 */
export const HELI_TITAN_SEED = 'HELI-DROP-TITAN';
/**
 * THE VALLEY ROAD RUN: the helicopter is grounded and four riders are down in tree wells at the foot of the Wild
 * Mountain. The Lead and Moxie take the resort's new high-speed snowmobile along the valley road, Moxie finds the
 * four among the squirrels, the snowcat arrives at ten minutes, and the two of them ride the road home. It is not a
 * heli-drop, so it has a seed of its own; it was HELI-DROP-ROAD, and that still opens it (see seed-names.ts).
 */
export const SNOWMOBILE_ROAD_SEED = 'SNOWMOBILE-ROAD';
/**
 * THE NIGHT AVALANCHE: a slide across the River Road has taken three cars down toward the river, with one to three
 * people in each. The Lead and Moxie take the high-speed sled up the road at dusk; it is night when they get there.
 * The rest is the Valley Road Run's rules. It was HELI-DROP-NIGHT, and that still opens it.
 */
export const SNOWMOBILE_NIGHT_SEED = 'SNOWMOBILE-NIGHT';
/**
 * THE SNOWCAT NIGHT: a slide off the East Col has buried the lift crew at the top station. The Lead drives the
 * snowcat, Tomas and Moxie in the back, up the old East Road in the dark and a blizzard; Moxie takes point on the
 * debris; the storm shuts the mountain at fifteen minutes and they sit the night out in the machine, then drive it
 * down the Glacier Bowl in the early morning. See snowcat-night.ts. Nothing flies, so it is not a heli-drop and has a
 * seed of its own; it was HELI-DROP-SNOWCAT, and that still opens it.
 */
export const SNOWCAT_NIGHT_SEED = 'SNOWCAT-NIGHT';
const HELI_DROP_PREFIX = 'HELI-DROP';
/** The call-outs by road on the fast sled. They run on the heli-drop's rules, with the helicopter grounded. */
const SNOWMOBILE_PREFIX = 'SNOWMOBILE';
/** The Snowcat Night: the heli-drop's rules too, with the helicopter grounded. */
const SNOWCAT_PREFIX = 'SNOWCAT';

/** A Snowcat Night: the named seed, or any seed of its own made from it, under its name now or the one it had. */
export function isCatDay(seed: string): boolean {
  return renamedSeed(seed).toUpperCase().startsWith(SNOWCAT_NIGHT_SEED);
}

/** A Night Avalanche: the named seed, or any seed of its own made from it, under its name now or the one it had. */
export function isNightDay(seed: string): boolean {
  return renamedSeed(seed).toUpperCase().startsWith(SNOWMOBILE_NIGHT_SEED);
}

/**
 * A call-out by road on the fast sled: a Valley Road Run or a Night Avalanche, the named seed or any seed of its own
 * made from one, under its name now or the one it had.
 */
export function isRoadDay(seed: string): boolean {
  const key = renamedSeed(seed).toUpperCase();
  return key.startsWith(SNOWMOBILE_ROAD_SEED) || key.startsWith(SNOWMOBILE_NIGHT_SEED);
}

/** A Moxie Takes Point rescue: the named seed, or any seed of its own made from it. */
export function isPointDay(seed: string): boolean {
  return seed.trim().toUpperCase().startsWith(HELI_POINT_SEED);
}

/** A Moxie's Day Off: the named seed, or any seed of its own made from it. */
export function isMoxieDay(seed: string): boolean {
  return seed.trim().toUpperCase().startsWith(HELI_MOXIE_SEED);
}

/** A Titan Mountain day: the named seed, or any seed of its own made from it. */
export function isTitanDay(seed: string): boolean {
  return seed.trim().toUpperCase().startsWith(HELI_TITAN_SEED);
}

/** A Keep Up with Tomas day: the named seed, or any seed of its own made from it. */
export function isTomasDay(seed: string): boolean {
  return seed.trim().toUpperCase().startsWith(HELI_TOMAS_SEED);
}

const TOUR_PREFIX = 'KESTREL-TOUR';
const HOURGLASS_PREFIX = 'HOURGLASS-TOUR';
const PLAYGROUND_PREFIX = 'RIDING-PLAYGROUND';

export type ScenarioKind = 'shift' | 'tour' | 'playground' | 'day-off' | 'heli-drop';
/** Which guided tour a tour seed plays. Both run on the same rules; the definition in sim/tours.ts is what differs. */
export type TourId = 'kestrel' | 'hourglass';

export function tourIdOf(seed: string): TourId | null {
  const key = seed.trim().toUpperCase();
  return key.startsWith(HOURGLASS_PREFIX) ? 'hourglass' : key.startsWith(TOUR_PREFIX) ? 'kestrel' : null;
}

export function scenarioKind(seed: string): ScenarioKind {
  const key = seed.trim().toUpperCase();
  if (key.startsWith(PLAYGROUND_PREFIX)) return 'playground';
  if (key === FIRST_TRACKS_SEED) return 'day-off';
  // The fast sled's call-outs and the Snowcat Night are played on the heli-drop's rules: the same sim, with the
  // helicopter grounded.
  if (key.startsWith(HELI_DROP_PREFIX) || key.startsWith(SNOWMOBILE_PREFIX) || key.startsWith(SNOWCAT_PREFIX)) return 'heli-drop';
  return tourIdOf(seed) ? 'tour' : 'shift';
}

/** The scenarios the briefing offers, in the order it lists them. */
export const SCENARIOS: readonly { seed: string; kind: ScenarioKind; title: string; label: string; blurb: string }[] = [
  { seed: DEFAULT_SEED, kind: 'shift', title: 'Stormline', label: 'Default shift', blurb: 'Storm closing in' },
  { seed: ALTERNATE_SEED, kind: 'shift', title: 'Clearing', label: 'Alternate shift', blurb: 'Storm breaking' },
  { seed: TOUR_SEED, kind: 'tour', title: 'Kestrel to the Cache', label: 'Guided tour', blurb: 'Kestrel to the Cache' },
  { seed: HOURGLASS_SEED, kind: 'tour', title: 'The Hourglass Traverse', label: 'Advanced tour', blurb: 'The Hourglass Traverse' },
  { seed: FIRST_TRACKS_SEED, kind: 'day-off', title: 'Day Off & First Tracks', label: 'Day Off & First Tracks', blurb: 'No guests. First chair with Moxie, fresh snow, and ten runs.' },
  { seed: HOURGLASS_EXPERT_SEED, kind: 'tour', title: 'The Hourglass Traverse — Expert Group', label: 'Expert tour', blurb: 'Strong riders, with an optional double-black finish if Timberline is open.' },
  {
    seed: HELI_DROP_SEED,
    kind: 'heli-drop',
    title: 'HELI-DROP — THE WILD MOUNTAIN',
    label: 'Heli-Drop',
    blurb: 'Fly four guests and Moxie from the resort helipad to a remote peak twice the resort’s vertical. Check every guest, choose the line, guide the group down, and get everyone to the valley pickup.',
  },
  {
    seed: HELI_TOMAS_SEED,
    kind: 'heli-drop',
    title: 'KEEP UP WITH TOMAS — THE WILD MOUNTAIN',
    label: 'Keep Up with Tomas',
    blurb: 'A day off with Tomas, Moxie and the helicopter. Tomas skis fast and takes a different way down every lap, airing every jump he finds. Keep up: hit his jumps after him, and be at the copter no more than 10 seconds after him. He keeps moving fast: he slows only for a landing the hero camera replays, and waits out an epic wreck. Play the Lead or Moxie at any time.',
  },
  {
    seed: HELI_MOXIE_SEED,
    kind: 'heli-drop',
    title: 'MOXIE’S DAY OFF — THE WILD MOUNTAIN',
    label: 'Moxie’s Day Off',
    blurb: 'Just the Lead, Moxie and the helicopter. You start as Moxie: the timber is full of white, gray and brown squirrels, with more white ones out on the snowfields, and she means to tree 20 of them in 6 minutes. Smell them out, chase them, dive into the snow after the ones that tunnel. In the last minute they are all out. The Lead flags 5 rocks on the way down and waits at the copter. Play either at any time.',
  },
  {
    seed: HELI_POINT_SEED,
    kind: 'heli-drop',
    title: 'MOXIE TAKES POINT — THE WILD MOUNTAIN',
    label: 'Moxie Takes Point',
    blurb: 'A rescue. Late afternoon, snow falling hard: four snowboarders with no guide and no avalanche gear are buried by a slide just above the tree line. Find the slide from the helicopter, then you are Moxie: only her nose and ears can find them. One has a radio, two have whistles, one can only shout. The Lead and Tomas dig where she marks, sled each one to the landing site, and the helicopter lifts them out one at a time. 10 minutes before the storm shuts the mountain, and the slide is somewhere new every time. Switch to the Lead at any time to dig and haul.',
  },
  {
    seed: HELI_TITAN_SEED,
    kind: 'heli-drop',
    title: 'TITAN MOUNTAIN — AN EXTREME DAY WITH TOMAS',
    label: 'Titan Mountain',
    blurb: 'The biggest mountain yet: half as big again as the Wild Mountain, Alaskan spines and cliff bands on its steep top third, old-growth glades and a creek below. Fly out at first light with Tomas and Moxie and land on whichever pad is open. Chase Tomas to the snowcat at the foot, hitting his jumps and the small cliffs he sends, while Moxie trees 30 squirrels in 10 minutes. Mind the tree wells and the creek. Do both and drive the snowcat up the road to Titan Lodge, plowing as you go, then ski or fly again: Tomas is faster, and Moxie needs 35 in 8. Play the Lead or Moxie at any time.',
  },
  {
    seed: SNOWCAT_NIGHT_SEED,
    kind: 'heli-drop',
    title: 'THE SNOWCAT NIGHT — UP THE EAST ROAD',
    label: 'Snowcat Night',
    blurb: 'Dark, and a blizzard. A big slide off the East Col has buried the four of the lift crew who were closing the top station. Nothing can fly: you drive the snowcat, Tomas and Moxie in the back, from the valley road up the old East Road on the far right of the Wild Mountain. Blade down to groom the road and cut the drifts, blade up to make time. On the debris you are Moxie, with her nose and ears, and squirrels in the way. The storm, the wind and the cold only get worse for 15 minutes; then everyone sits the night out in the snowcat, and in the early morning you drive it down the other side, over the ridge and down the Glacier Bowl, with the blade to hold it on the steep.',
  },
  {
    seed: SNOWMOBILE_ROAD_SEED,
    kind: 'heli-drop',
    title: 'THE VALLEY ROAD RUN — SLED TO THE WILD MOUNTAIN',
    label: 'Valley Road Run',
    blurb: 'The helicopter is grounded and four riders are down in tree wells at the foot of the Wild Mountain, with no avalanche gear. Take the resort’s new high-speed snowmobile, Moxie on the back: over the hills and through the woods on the half-plowed valley road, jumping the frozen creek, about 2 minutes flat out. The snowcat is 10 minutes behind, and the clock starts when you leave. At the landing site you are Moxie: one rider has a radio, all four have whistles, and the timber is full of squirrels. Her nose has both, so stay on the people. Get all four out early and the squirrels are hers until the snowcat pulls in. Then ride the road home.',
  },
  {
    seed: SNOWMOBILE_NIGHT_SEED,
    kind: 'heli-drop',
    title: 'THE NIGHT AVALANCHE — SLED UP THE RIVER ROAD',
    label: 'Night Avalanche',
    blurb: 'An emergency. A slide has come down across the River Road, the only road to the resort, and swept three cars off it and down the grade toward the river, with one to three people in each. Take the high-speed sled, Moxie on the back, headlight on: it is dusk when you leave, night when you get there, and snowing harder than on the valley road. The mountain is on one side and the drop to the icy river on the other, about 2 minutes flat out. There are two short cuts: a narrow old trestle across the river’s bend, and a tunnel through the mountain’s spur. The snowcat is 10 minutes behind, and the clock starts when you leave. At the slide you are Moxie: find the three cars under the snow below the road, by nose, by a horn, by shouting, or by hazard lights blinking up through the snow, and leave the squirrels alone. The Lead digs where she marks, and a car dug down to gives up everyone in it. When the snowcat pulls in, time is up, and the two of you ride home. The cars lie somewhere new every play.',
  },
];

/**
 * A seed given as its digits alone ("1201", "0412") is the named scenario whose seed ends in those digits,
 * when exactly one does: `?seed=1201` is HELI-DROP-1201, not a random shift. A renamed scenario's old name is its
 * new one: `?seed=HELI-DROP-ROAD` is SNOWMOBILE-ROAD, `?seed=HELI-DROP-SNOWCAT` is SNOWCAT-NIGHT. Anything else is
 * left as typed.
 */
export function canonicalSeed(seed: string): string {
  const key = renamedSeed(seed.trim());
  if (!/^\d{3,6}$/.test(key)) return key;
  const named = SCENARIOS.filter((s) => s.seed.endsWith(`-${key}`));
  return named.length === 1 ? named[0].seed : key;
}

/** `tour` is the morning after: the storm has gone through and left its snow behind. */
export type StormPattern = 'closing' | 'clearing' | 'tour';

/** How many guests are on a tour seed: five to ten. */
export function tourGroupSize(seed: string): number {
  const key = seed.trim().toUpperCase();
  if (key === TOUR_SEED) return 7;
  if (key === TOUR_FIVE_SEED) return 5;
  if (key === TOUR_TEN_SEED) return 10;
  if (key === TOUR_LOADED_SEED) return 6;
  if (key === HOURGLASS_SEED) return 8;
  if (key === HOURGLASS_FIVE_SEED) return 5;
  if (key === HOURGLASS_TEN_SEED) return 10;
  if (key === HOURGLASS_LOADED_SEED) return 6;
  if (key === HOURGLASS_CLOSED_SEED) return 7;
  if (key === HOURGLASS_EXPERT_SEED) return 5;
  return stream(key, 'tour-group').int(5, 10);
}

/**
 * What the seed decides about the Hourglass Traverse: whether each way into the gully is posted open, and
 * whether the wind left a slab in the upper gully and in North Bowl. Authored for the named seeds, drawn for
 * the rest. It is a fictional game condition, not a forecast.
 */
export interface HourglassConditions {
  /** The Rope Gate is posted open. It still needs North Bowl open to reach it. */
  ropeGate: boolean;
  /** The upper entry on the ridge is posted open. */
  upperEntry: boolean;
  /** A wind slab sits in the upper gully. Nothing out there is ever controlled. */
  loaded: boolean;
  /** North Bowl holds a slab the Ridge Cannon will release. */
  bowlLoaded: boolean;
}

export function hourglassConditions(seed: string): HourglassConditions {
  const key = seed.trim().toUpperCase();
  if (key === HOURGLASS_SEED || key === HOURGLASS_FIVE_SEED || key === HOURGLASS_TEN_SEED || key === HOURGLASS_EXPERT_SEED) return { ropeGate: true, upperEntry: true, loaded: false, bowlLoaded: false };
  if (key === HOURGLASS_LOADED_SEED) return { ropeGate: true, upperEntry: true, loaded: true, bowlLoaded: true };
  if (key === HOURGLASS_CLOSED_SEED) return { ropeGate: false, upperEntry: false, loaded: true, bowlLoaded: true };
  const rng = stream(key, 'hourglass-conditions');
  return { ropeGate: rng.chance(0.75), upperEntry: rng.chance(0.7), loaded: rng.chance(0.3), bowlLoaded: rng.chance(0.4) };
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
  /** The Hourglass Traverse only: how the two ways into the gully are posted this morning. */
  access?: { ropeGate: boolean; upperEntry: boolean };
}

export function patternForSeed(seed: string): StormPattern {
  if (scenarioKind(seed) !== 'shift') return 'tour';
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
  if (scenarioKind(seed) === 'day-off') return createFirstTracksScenario();
  if (scenarioKind(seed) === 'heli-drop') return createHeliDropScenario(seed);
  if (scenarioKind(seed) === 'playground') return createPlaygroundScenario(seed);
  if (pattern === 'tour') return tourIdOf(seed) === 'hourglass' ? createHourglassScenario(seed) : createTourScenario(seed);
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

function createFirstTracksScenario(): Scenario {
  const sc = createPlaygroundScenario(FIRST_TRACKS_SEED);
  return {
    ...sc,
    kind: 'day-off',
    name: 'Day Off & First Tracks',
    stormBoard: ['You’re off duty today. First chair is yours. Enjoy the fresh snow!'],
    weatherOpening: { label: 'Clear at first light', windKmh: 10, ceiling: 'flyable', snowRate: 0.02, visibility: 1, cloudCover: 0.2 },
    zones: {
      ...sc.zones,
      'north-bowl': {
        ...sc.zones['north-bowl'],
        // A dormant weak layer can react only after several sustained loading fronts, not on first chair.
        truth: { ...sc.zones['north-bowl'].truth, weakLayer: 0.7 },
        archive: [archive('North Bowl was quiet at opening. Watch the upper slopes if the wind starts loading them.', 60, false)],
      },
    },
  };
}

/** The resort is quiet behind the group: the day's snow is on the Wild Mountain, which has no managed sectors. */
function createHeliDropScenario(seed: string): Scenario {
  const sc = createPlaygroundScenario(seed);
  return {
    ...sc,
    kind: 'heli-drop',
    name: 'HELI-DROP — The Wild Mountain',
    stormBoard: ['Heli day. Four guests booked for the Wild Mountain. Meet them at the resort helipad.'],
    weatherOpening: { label: 'Clear and cold', windKmh: 10, ceiling: 'flyable', snowRate: 0, visibility: 1, cloudCover: 0.15 },
  };
}

/**
 * The Riding Playground: the tour morning with the snow arranged so every kind of surface is somewhere on the
 * mountain. The bowl is loaded deep, the chutes are scoured to wind-pack, the glades hold a lighter fall of fresh
 * powder, and the runs are groomed. Invented for trying the riding out; nothing here is a forecast.
 */
function createPlaygroundScenario(seed: string): Scenario {
  const tempTrend: TempTrend = 'cooling';
  const base: Record<ZoneId, { load: number; weak: number; estimate: number; snow: number }> = {
    'north-bowl': { load: 0.3, weak: 0.2, estimate: 0.8, snow: 46 },
    'kestrel-chutes': { load: 0.2, weak: 0.2, estimate: 0.3, snow: 18 },
    'spruce-glades': { load: 0.2, weak: 0.2, estimate: 0.3, snow: 28 },
    hourglass: { load: 0.3, weak: 0.2, estimate: 0.75, snow: 44 },
  };
  const zones = {} as Scenario['zones'];
  for (const id of Object.keys(ZONES) as ZoneId[]) {
    const b = base[id];
    zones[id] = {
      truth: { load: b.load, weakLayer: b.weak },
      readings: { snowfallCm: b.snow, loadEstimate: b.estimate, slope: ZONES[id].slope, tempTrend },
      archive: [archive('Riding Playground: practice snow. Nothing here is a forecast.', 60, false)],
    };
  }
  const clear: Weather = { label: 'Clear and cold', windKmh: 12, ceiling: 'flyable', snowRate: 0.03, visibility: 1 };
  return {
    seed,
    kind: 'playground',
    pattern: 'tour',
    name: 'Riding Playground',
    stormBoard: ['Riding Playground: the mountain to yourself. Groomed runs, fresh and deep powder, wind-pack, trees and rocks.'],
    windFrom: 'South-west',
    tempTrend,
    weatherOpening: clear,
    weatherBuilding: clear,
    weatherStorm: clear,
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

/**
 * The morning of the Hourglass Traverse. Same clear, cold day after the storm. The seed decides how the two
 * ways into the gully are posted and whether the wind left a slab out there, and the board says what the
 * boundary patrol saw. Nothing on it says the gully is safe, because nothing out there is controlled.
 */
function createHourglassScenario(seed: string): Scenario {
  const rng = stream(seed, 'snowpack');
  const jitter = (): number => rng.range(-0.02, 0.02);
  const c = hourglassConditions(seed);
  const tempTrend: TempTrend = 'cooling';

  const base: Record<ZoneId, { load: number; weak: number; estimate: number; snow: number }> = {
    'north-bowl': c.bowlLoaded ? { load: 0.86, weak: 0.8, estimate: 0.75, snow: 44 } : { load: 0.36, weak: 0.3, estimate: 0.55, snow: 38 },
    'kestrel-chutes': { load: 0.8, weak: 0.75, estimate: 0.8, snow: 40 },
    'spruce-glades': { load: 0.3, weak: 0.3, estimate: 0.3, snow: 36 },
    hourglass: c.loaded ? { load: 0.86, weak: 0.8, estimate: 0.8, snow: 46 } : { load: 0.34, weak: 0.3, estimate: 0.5, snow: 39 },
  };

  const notes: Record<ZoneId, Observation[]> = {
    'north-bowl': [archive(c.bowlLoaded ? 'Ridge station: south-west gusts loaded the bowl all night.' : 'Ridge station: the bowl sat to windward most of the night. Fresh snow, little drifting.', 150, false)],
    'kestrel-chutes': [archive("Ridge station: the chutes took the wind all night. Not on today's tour.", 150, false)],
    'spruce-glades': [archive('Sweep log: soft and sheltered. Deep wells under the big spruce either side of the lane.', 17 * 60, false)],
    hourglass: [
      archive(
        c.loaded
          ? 'Boundary log, first light: fresh wind slab under the ridge in the upper gully, shooting cracks at the rope. Not controlled.'
          : 'Boundary log, first light: new snow settled in the gully, little drifting, no cracking seen from the rope. One look. Not controlled.',
        60,
        false,
      ),
    ],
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

  const clear: Weather = { label: 'Clear and cold', windKmh: 16, ceiling: 'flyable', snowRate: 0.05, visibility: 1 };

  return {
    seed,
    kind: 'tour',
    pattern: 'tour',
    name: 'The Hourglass Traverse',
    stormBoard: [
      `${base.hourglass.snow} cm of new snow up high and the wind has dropped. Clear and cold.`,
      'North Bowl is closed until control work says otherwise. Spruce Glades is open. Kestrel Chutes stays closed today.',
      'Hourglass Gully is outside the resort boundary: no control work and no patrol sweep. Nothing on this board says it is safe. Going in is your call, and so is turning the group round.',
      `${c.ropeGate ? 'Rope Gate: posted open, once North Bowl is open to reach it.' : 'Rope Gate: posted CLOSED today. A closed gate stays closed.'} ${c.upperEntry ? 'Upper entry on the ridge: posted open.' : 'Upper entry on the ridge: posted CLOSED today.'}`,
      c.loaded
        ? 'Boundary patrol, first light: fresh wind slab under the ridge in the upper gully, with shooting cracks at the rope.'
        : 'Boundary patrol, first light: new snow in the upper gully, little drifting, no cracking seen. That is one look from the rope.',
      'Tomas is at Bowl Bench with the sled: he can ride to the Rope Gate and to Hourglass Toe, and no further. Ines and the snowcat keep to the cat tracks.',
    ],
    windFrom: 'South-west',
    tempTrend,
    weatherOpening: clear,
    weatherBuilding: clear,
    weatherStorm: clear,
    zones,
    access: { ropeGate: c.ropeGate, upperEntry: c.upperEntry },
  };
}
