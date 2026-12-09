// What a Day Off run measured, and what it scores.
//
// A run is measured from the rider's own ride and nothing else: metres the skis
// or the board actually slid, the height they lost doing it, the speed they
// carried, the turns that held an edge and the jumps that came back to the snow.
// A chair, a tow and a walk add nothing to any of it, and ground regained on
// foot is not scored a second time.
//
// Air is counted two ways. Every jump that comes back to the snow is measured,
// a pop off ordinary snow included. Only a landing off one of the mountain's
// own features earns points, and each feature earns them once a run, so a rider
// cannot hop their way down to a score.
//
// A line is credited once a day, to the first run that really rode it: enough
// of the height of the line's own ground, lost on skis or a board. Height is
// lost once on the way down, so a detour, a second lap or a wander back and
// forth cannot add to it. A run that crossed closed ground scores nothing.
//
// The score is a sum the debrief can print line by line. It is worked out from
// the finished run's own numbers, so a result whose score does not match its
// measurements is not a result: `validRun` refuses it, and nothing refused here
// is shown as a result or saved as a personal best.

import type { Itinerary } from './resort';
import type { TurnPhase } from './riding';
import { SNOW } from './snow';
import type { Surface } from './snow';
import { TIMBERLINE_ID } from './timberline';
import type { RiderKind } from './types';

export type DayOffLine = Itinerary['id'] | typeof TIMBERLINE_ID;
export const DAY_OFF_LINE_IDS: readonly DayOffLine[] = ['homeward', 'north-bowl', 'kestrel-chutes', 'spruce-glades', TIMBERLINE_ID];

/** Finished runs in one day. */
export const DAY_OFF_LIMIT = 10;

export type LandingQuality = 'clean' | 'rough' | 'fall';

/**
 * What the ride reports on the step a jump comes back to the snow. `height` is peak terrain clearance in metres.
 * `feature` names the natural feature it left from, and is null for a pop off ordinary snow.
 */
export interface RideLanding {
  quality: LandingQuality;
  height: number;
  feature: string | null;
  impact?: number;
}

/** Tunable. What makes a run a run, and a turn a clean carve. */
export const DAY_OFF_RULES = {
  /** A run needs this many metres ridden and this much height lost on skis or a board. */
  minRide: 900,
  minDrop: 160,
  /** A clean carve holds an edge at least this fast, turning at least this hard. */
  carveSpeed: 26,
  carveTurn: 0.12,
  /** After a walk, riding counts again once the rider is within this many metres of height of where they stepped out. */
  hikeSlack: 3,
  /**
   * A full descent rides all of the height from Summit Station to the runout, less this much for where the rider
   * was standing when they picked the line. Only a full descent can be a line's fastest.
   */
  fullSlack: 40,
  /** A run has ridden its line when it lost this share of the height of the line's own ground while on it. */
  lineShare: 0.6,
} as const;

/** Tunable. Every point a run can earn or lose. */
export const DAY_OFF_SCORE = {
  /** Points per metre ridden, and per metre a second of top speed. */
  perMetre: 0.1,
  perSpeed: 2,
  /** Points per clean carve, for the first `carveCap` of them. */
  carve: 15,
  carveCap: 60,
  /**
   * Points for each natural feature landed, once a run each, and per metre of the biggest air off one that was
   * ridden away from, up to `airCap` metres. A pop off ordinary snow is measured and earns nothing.
   */
  cleanLanding: 120,
  roughLanding: 40,
  perAirMetre: 25,
  airCap: 12,
  /** What each fall costs, and the share of the run's points a run with no falls adds. */
  fall: 150,
  cleanRun: 0.2,
  /** For the first run of the day to ride a line: once a line, however many times it is ridden after. */
  newLine: 250,
} as const;

/** The most a single run can plausibly measure. Anything outside is a broken record, not a great run. */
export const DAY_OFF_BOUNDS = {
  distance: 60_000,
  drop: 3_000,
  time: 7_200,
  elapsed: 86_400,
  speed: 400,
  carves: 5_000,
  radius: 100_000,
  falls: 500,
  jumps: 2_000,
  air: 500,
  features: 200,
  featureName: 64,
  moxieJumps: 2_000,
  hour: 1_000,
  weather: 80,
} as const;

/** The numbers a score is worked out from. */
export interface RunFacts {
  /** Metres ridden on skis or a board. */
  distance: number;
  /** Height lost while riding, in metres, less any ridden back up. */
  drop: number;
  /** Seconds in motion on skis or a board. */
  time: number;
  /** Seconds from the first metre ridden to the runout, with every stop, fall, walk and wait in it. */
  elapsed: number;
  topSpeed: number;
  cleanCarves: number;
  /** The tightest clean carve's radius in metres, or null with no clean carve. */
  bestCarve: number | null;
  falls: number;
  /** Every jump that came back to the snow, however it landed and whatever it left from. */
  jumps: number;
  cleanLandings: number;
  roughLandings: number;
  /** The biggest air that was ridden away from, in metres. */
  bestAir: number;
  /** Natural features landed, each counted once at its best: clean, or rough and never clean. */
  featureClean: number;
  featureRough: number;
  /** The biggest air off a natural feature that was ridden away from, in metres. */
  featureAir: number;
  /** Height lost riding the line's own ground: its sector, or Homeward above the Cache. */
  lineDrop: number;
  /** The rider crossed closed or unauthorized ground. Such a run scores nothing and sets no record. */
  closed: boolean;
}

/** A run in progress. `turn`, `fallen`, `hikeFloor` and `features` are the measurement's own bookkeeping. */
export interface RunMeasure extends RunFacts {
  snow: Surface;
  /** The best landing so far off each natural feature. */
  features: Record<string, 'clean' | 'rough'>;
  turn: TurnPhase;
  /** A fall has been counted and the rider is still on the snow from it. */
  fallen: boolean;
  /** The height the rider walked from, while they are still above it: riding does not count again until they are back down to it. */
  hikeFloor: number | null;
}

/** One finished, validated run. */
export interface DayOffResult extends RunFacts {
  line: DayOffLine;
  gear: RiderKind;
  snow: Surface;
  weather: string;
  hour: number;
  /** The run rode its line: it lost enough of the line's own height on it. */
  traversed: boolean;
  /** The first run of the day to ride this line. It is credited once. */
  newLine: boolean;
  /** A whole descent of the line from Summit Station: the only kind that can be its fastest. */
  full: boolean;
  /** Feature jumps Moxie made since the run before. They are counted, never scored. */
  moxieJumps: number;
  score: number;
}

export interface RunScore {
  distance: number;
  speed: number;
  carving: number;
  air: number;
  /** Zero or negative. */
  falls: number;
  /** The clean-run bonus: zero with any fall. */
  clean: number;
  /** For a line ridden for the first time today. */
  explore: number;
  total: number;
}

/** One step of the rider's own ride. `from` and `to` are the heights it started and ended at. */
export interface RideSample {
  dt: number;
  moved: number;
  speed: number;
  phase: TurnPhase;
  turnRate: number;
  down: number;
  from: number;
  to: number;
  tumbled: boolean;
  landing: RideLanding | null;
  /** The step ended on the line's own ground. */
  onLine: boolean;
  /** The step's sweep met closed or unauthorized ground. */
  closed: boolean;
}

export function newRun(snow: Surface): RunMeasure {
  return {
    distance: 0, drop: 0, time: 0, elapsed: 0, topSpeed: 0, cleanCarves: 0, bestCarve: null, falls: 0,
    jumps: 0, cleanLandings: 0, roughLandings: 0, bestAir: 0, featureClean: 0, featureRough: 0, featureAir: 0,
    lineDrop: 0, closed: false,
    snow, features: {}, turn: 'glide', fallen: false, hikeFloor: null,
  };
}

const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const count = (v: unknown, most: number): v is number => real(v) && Number.isInteger(v) && v >= 0 && v <= most;
const within = (v: unknown, least: number, most: number): v is number => real(v) && v >= least && v <= most;

/**
 * A landing the measurement can use: a known quality and a finite height, or null. Anything that is not the name
 * of a feature reads as a pop off ordinary snow, which is measured and earns nothing.
 */
export function readLanding(value: unknown): RideLanding | null {
  if (typeof value !== 'object' || value === null) return null;
  const { quality, height, feature } = value as Partial<RideLanding>;
  if (quality !== 'clean' && quality !== 'rough' && quality !== 'fall') return null;
  return {
    quality,
    height: real(height) ? Math.min(Math.max(height, 0), DAY_OFF_BOUNDS.air) : 0,
    feature: typeof feature === 'string' && feature.length > 0 && feature.length <= DAY_OFF_BOUNDS.featureName ? feature : null,
  };
}

/** The run's clock. It starts with the first metre ridden and does not stop for anything but a pause. */
export function measureClock(m: RunMeasure, dt: number): void {
  if (m.distance > 0 && real(dt) && dt > 0) m.elapsed += dt;
}

/** The rider is on closed or unauthorized ground, or crossed some, however they got there. The run is marked for good. */
export function measureClosed(m: RunMeasure): void {
  m.closed = true;
}

/** The rider walked this step, from this height. What they regain on foot is not ridden twice. */
export function measureHike(m: RunMeasure, from: number): void {
  if (!real(from)) return;
  m.hikeFloor = Math.min(m.hikeFloor ?? from, from);
  m.turn = 'glide';
}

/** Add one step of riding to a run. A step that is not finite numbers adds nothing. */
export function measureRide(m: RunMeasure, s: RideSample): void {
  if (![s.dt, s.moved, s.speed, s.turnRate, s.down, s.from, s.to].every(real) || s.dt <= 0 || s.moved < 0 || s.speed < 0) return;
  // Closed ground is not part of any run: nothing ridden across it is measured. Whether the rider got anywhere
  // on it, which marks the whole run, is for `measureClosed`.
  if (s.closed) {
    m.turn = 'glide';
    return;
  }
  const landing = s.landing;
  // A fall costs the same wherever it happens, and one fall is one fall however it is reported.
  const fell = s.tumbled || landing?.quality === 'fall';
  if (fell && !m.fallen) m.falls++;
  m.fallen = fell || (m.fallen && s.down > 0);

  if (m.hikeFloor !== null) {
    if (s.to > m.hikeFloor + DAY_OFF_RULES.hikeSlack) {
      m.turn = 'glide';
      return;
    }
    m.hikeFloor = null;
  }

  if (s.moved > 0) {
    // The step that starts the run is on its clock too. Every later one is put there by `measureClock`.
    if (m.distance === 0) m.elapsed += s.dt;
    m.distance += s.moved;
    m.time += s.dt;
    m.drop += s.from - s.to;
    if (s.onLine) m.lineDrop += s.from - s.to;
  }
  m.topSpeed = Math.max(m.topSpeed, s.speed, s.moved / s.dt);

  if (landing) {
    m.jumps++;
    if (landing.quality !== 'fall') {
      if (landing.quality === 'clean') m.cleanLandings++;
      else m.roughLandings++;
      m.bestAir = Math.max(m.bestAir, landing.height);
      if (landing.feature !== null) landFeature(m, landing.feature, landing.quality, landing.height);
    }
  }

  if (s.moved > 0 && s.phase === 'carve' && s.down === 0 && s.speed >= DAY_OFF_RULES.carveSpeed && Math.abs(s.turnRate) >= DAY_OFF_RULES.carveTurn) {
    if (m.turn !== 'carve') m.cleanCarves++;
    const radius = s.speed / Math.abs(s.turnRate);
    m.bestCarve = Math.min(m.bestCarve ?? radius, radius);
    m.turn = 'carve';
  } else if (s.phase !== 'carve' || s.moved < s.dt) {
    m.turn = s.phase === 'carve' ? 'glide' : s.phase;
  }
}

/** A natural feature ridden away from. It counts once a run, at the best it was landed. */
function landFeature(m: RunMeasure, feature: string, quality: 'clean' | 'rough', height: number): void {
  const was = Object.hasOwn(m.features, feature) ? m.features[feature] : null;
  if (was === null && m.featureClean + m.featureRough >= DAY_OFF_BOUNDS.features) return;
  m.featureAir = Math.max(m.featureAir, height);
  if (was === 'clean' || was === quality) return;
  if (was === 'rough') m.featureRough--;
  if (quality === 'clean') m.featureClean++;
  else m.featureRough++;
  // Defined, not assigned, so a feature named like one of an object's own members is only ever a name.
  Object.defineProperty(m.features, feature, { value: quality, enumerable: true, writable: true, configurable: true });
}

/** Whether a run in progress has ridden far enough and lost enough height to count. */
export function runQualifies(m: RunFacts): boolean {
  return m.distance >= DAY_OFF_RULES.minRide && m.drop >= DAY_OFF_RULES.minDrop;
}

export function scoreRun(r: RunFacts & { newLine: boolean }): RunScore {
  const S = DAY_OFF_SCORE;
  if (r.closed) return { distance: 0, speed: 0, carving: 0, air: 0, falls: 0, clean: 0, explore: 0, total: 0 };
  const distance = Math.round(r.distance * S.perMetre);
  const speed = Math.round(r.topSpeed * S.perSpeed);
  const carving = Math.min(r.cleanCarves, S.carveCap) * S.carve;
  const air = r.featureClean * S.cleanLanding + r.featureRough * S.roughLanding + Math.round(Math.min(r.featureAir, S.airCap) * S.perAirMetre);
  const falls = r.falls === 0 ? 0 : -r.falls * S.fall;
  const earned = Math.max(0, distance + speed + carving + air + falls);
  const clean = r.falls === 0 ? Math.round(earned * S.cleanRun) : 0;
  const explore = r.newLine ? S.newLine : 0;
  return { distance, speed, carving, air, falls, clean, explore, total: earned + clean + explore };
}

/**
 * Whether a value is a finished run this game could have measured: every field present and of its type, every
 * number finite and inside what one descent can hold, the counts consistent with each other, and the score the one
 * its own measurements give.
 */
export function validRun(value: unknown): value is DayOffResult {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const r = value as Partial<DayOffResult>;
  const B = DAY_OFF_BOUNDS;
  if (typeof r.line !== 'string' || !DAY_OFF_LINE_IDS.includes(r.line)) return false;
  if (r.gear !== 'ski' && r.gear !== 'board') return false;
  if (typeof r.snow !== 'string' || !Object.hasOwn(SNOW, r.snow)) return false;
  if (typeof r.weather !== 'string' || r.weather.length === 0 || r.weather.length > B.weather) return false;
  if (!within(r.hour, 0, B.hour)) return false;
  if (!within(r.distance, DAY_OFF_RULES.minRide, B.distance) || !within(r.drop, DAY_OFF_RULES.minDrop, B.drop)) return false;
  if (!within(r.time, 0, B.time) || r.time <= 0 || !within(r.topSpeed, 0, B.speed) || r.topSpeed <= 0) return false;
  // The clock ran for every second the rider was moving, and for the ones they were not.
  if (!within(r.elapsed, 0, B.elapsed) || r.elapsed < r.time * (1 - 1e-9) - 1e-9) return false;
  if (typeof r.full !== 'boolean' || typeof r.traversed !== 'boolean' || typeof r.newLine !== 'boolean' || typeof r.closed !== 'boolean') return false;
  // A line is credited to a run that rode it on open ground, and only a run that rode it is a whole descent of it.
  if (!within(r.lineDrop, 0, r.drop) || (r.traversed && r.lineDrop <= 0)) return false;
  if ((r.newLine || r.full) && (!r.traversed || r.closed)) return false;
  // Nobody covers more ground than their top speed allows in the time they were moving.
  if (r.distance > r.topSpeed * r.time * (1 + 1e-6) + 1e-6) return false;
  if (!count(r.cleanCarves, B.carves)) return false;
  if (r.bestCarve === null ? r.cleanCarves !== 0 : !within(r.bestCarve, 0, B.radius) || r.bestCarve <= 0 || r.cleanCarves === 0) return false;
  if (!count(r.falls, B.falls) || !count(r.jumps, B.jumps) || !count(r.cleanLandings, B.jumps) || !count(r.roughLandings, B.jumps)) return false;
  const landed = r.cleanLandings + r.roughLandings;
  // Every jump is a clean landing, a rough one or a fall, and a jump that ended in a fall is one of the falls.
  if (landed > r.jumps || r.jumps - landed > r.falls) return false;
  if (!within(r.bestAir, 0, B.air) || (r.bestAir > 0 && landed === 0)) return false;
  // A feature landed clean was a clean landing, one landed rough a rough one, and no air off a feature beats the run's biggest.
  if (!count(r.featureClean, B.features) || !count(r.featureRough, B.features) || r.featureClean + r.featureRough > B.features) return false;
  if (r.featureClean > r.cleanLandings || r.featureRough > r.roughLandings) return false;
  if (!within(r.featureAir, 0, r.bestAir) || (r.featureAir > 0 && r.featureClean + r.featureRough === 0)) return false;
  if (!count(r.moxieJumps, B.moxieJumps)) return false;
  return count(r.score, Number.MAX_SAFE_INTEGER) && r.score === scoreRun(r as DayOffResult).total;
}

export interface RunContext {
  line: DayOffLine;
  gear: RiderKind;
  weather: string;
  hour: number;
  /** The height of the line's own ground, in metres. */
  lineVertical: number;
  /** The run started where Summit Express set the rider down, and rode all of the height from there. */
  fromSummit: boolean;
  /** No earlier run today has been credited with this line. */
  firstToday: boolean;
  moxieJumps: number;
}

/** Turn a finished measurement into a result, or null when it does not hold up as one. */
export function sealRun(m: RunMeasure, ctx: RunContext): DayOffResult | null {
  const facts: RunFacts = {
    distance: m.distance, drop: m.drop, time: m.time, elapsed: m.elapsed, topSpeed: m.topSpeed, cleanCarves: m.cleanCarves,
    bestCarve: m.bestCarve, falls: m.falls, jumps: m.jumps, cleanLandings: m.cleanLandings, roughLandings: m.roughLandings,
    bestAir: m.bestAir, featureClean: m.featureClean, featureRough: m.featureRough, featureAir: m.featureAir,
    lineDrop: Math.min(Math.max(m.lineDrop, 0), Math.max(m.drop, 0)), closed: m.closed === true,
  };
  if (!Object.values(facts).every((v) => v === null || typeof v === 'boolean' || real(v))) return null;
  if (!real(ctx.lineVertical) || ctx.lineVertical <= 0) return null;
  const traversed = facts.lineDrop >= DAY_OFF_RULES.lineShare * ctx.lineVertical;
  const credited = traversed && !facts.closed;
  const newLine = credited && ctx.firstToday === true;
  const run: DayOffResult = {
    ...facts, line: ctx.line, gear: ctx.gear, snow: m.snow, weather: ctx.weather, hour: ctx.hour,
    traversed, newLine, full: credited && ctx.fromSummit === true, moxieJumps: ctx.moxieJumps,
    score: scoreRun({ ...facts, newLine }).total,
  };
  return validRun(run) ? Object.freeze(run) : null;
}
