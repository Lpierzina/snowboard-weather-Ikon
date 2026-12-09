import { describe, expect, it } from 'vitest';
import {
  DAY_OFF_BOUNDS, DAY_OFF_RULES, DAY_OFF_SCORE, measureClock, measureClosed, measureHike, measureRide, newRun, readLanding,
  runQualifies, scoreRun, sealRun, validRun,
} from '../src/sim/day-off-scoring';
import type { DayOffResult, RideSample, RunContext, RunMeasure } from '../src/sim/day-off-scoring';

const DT = 1 / 20;

/** One step downhill at 80 m/s: 4 m ridden and 2 m of height lost, on the line. */
function step(over: Partial<RideSample> = {}): RideSample {
  return { dt: DT, moved: 4, speed: 80, phase: 'glide', turnRate: 0, down: 0, from: 1000, to: 998, tumbled: false, landing: null, onLine: true, closed: false, ...over };
}

/** Ride `steps` steps, losing height all the way, and keep the run's clock the way the simulation does. */
function ride(m: RunMeasure, steps: number, over: Partial<RideSample> = {}): void {
  for (let i = 0; i < steps; i++) {
    measureClock(m, DT);
    const from = 2000 - m.drop;
    measureRide(m, step({ from, to: from - 2, ...over }));
  }
}

const CTX: RunContext = { line: 'homeward', gear: 'ski', weather: 'Clear and cold', hour: 8.2, lineVertical: 500, fromSummit: true, firstToday: true, moxieJumps: 0 };

/** A finished, valid run: 1,200 m ridden and 600 m lost in 15 s. */
function finished(prepare: (m: RunMeasure) => void = () => undefined, ctx: Partial<RunContext> = {}): DayOffResult {
  const m = newRun('groomed');
  prepare(m);
  ride(m, 300);
  const run = sealRun(m, { ...CTX, ...ctx });
  expect(run).not.toBeNull();
  return run!;
}

describe('Day Off measurement', () => {
  it('measures distance, height, time and speed from ridden steps only', () => {
    const m = newRun('powder');
    ride(m, 10);
    expect(m.distance).toBeCloseTo(40);
    expect(m.drop).toBeCloseTo(20);
    expect(m.lineDrop).toBeCloseTo(20);
    expect(m.time).toBeCloseTo(10 * DT);
    expect(m.elapsed).toBeCloseTo(10 * DT);
    expect(m.topSpeed).toBe(80);
    // Standing still is not riding: no distance, no time moving, but the run's clock keeps going.
    measureClock(m, 3);
    measureRide(m, step({ moved: 0, speed: 0, to: 1000 }));
    expect(m.distance).toBeCloseTo(40);
    expect(m.time).toBeCloseTo(10 * DT);
    expect(m.elapsed).toBeCloseTo(10 * DT + 3);
    // Off the line's own ground the run still counts, the line's height does not.
    measureRide(m, step({ onLine: false }));
    expect(m.drop).toBeCloseTo(22);
    expect(m.lineDrop).toBeCloseTo(20);
  });

  it('does not start the clock before the first metre is ridden', () => {
    const m = newRun('groomed');
    measureClock(m, 30);
    expect(m.elapsed).toBe(0);
    ride(m, 1);
    expect(m.elapsed).toBeCloseTo(DT);
  });

  it('adds nothing for a step that is not finite numbers', () => {
    const m = newRun('groomed');
    const before = structuredClone(m);
    for (const bad of [{ moved: NaN }, { speed: Infinity }, { dt: 0 }, { dt: -1 }, { moved: -5 }, { from: NaN }, { to: undefined as unknown as number }, { turnRate: NaN }]) {
      measureRide(m, step(bad));
    }
    expect(m).toEqual(before);
  });

  it('never lets ground covered exceed top speed times time moving', () => {
    const m = newRun('groomed');
    // The ride reports a low end-of-step speed after covering ground quickly: the measured speed still covers it.
    measureRide(m, step({ moved: 6, speed: 10 }));
    measureRide(m, step({ moved: 1, speed: 0 }));
    expect(m.distance).toBeLessThanOrEqual(m.topSpeed * m.time * (1 + 1e-9));
    expect(m.topSpeed).toBeCloseTo(120);
  });

  it('counts a clean carve once for as long as the edge holds, and keeps the tightest radius', () => {
    const m = newRun('groomed');
    const carve = { phase: 'carve' as const, speed: 60, turnRate: 0.5 };
    measureRide(m, step(carve));
    measureRide(m, step(carve));
    measureRide(m, step({ ...carve, turnRate: 1 }));
    expect(m.cleanCarves).toBe(1);
    expect(m.bestCarve).toBeCloseTo(60);
    measureRide(m, step({ phase: 'release' }));
    measureRide(m, step({ ...carve, speed: DAY_OFF_RULES.carveSpeed - 1 }));
    measureRide(m, step({ ...carve, turnRate: DAY_OFF_RULES.carveTurn / 2 }));
    measureRide(m, step({ ...carve, down: 0.5 }));
    expect(m.cleanCarves).toBe(1);
    measureRide(m, step({ phase: 'transition' }));
    measureRide(m, step(carve));
    expect(m.cleanCarves).toBe(2);
  });

  it('counts one fall however it is reported, and the next fall as another', () => {
    const m = newRun('groomed');
    measureRide(m, step({ tumbled: true, down: 1.25, landing: { quality: 'fall', height: 3, feature: 'kicker' } }));
    measureRide(m, step({ tumbled: true, down: 1.2 }));
    measureRide(m, step({ down: 0.4, landing: { quality: 'fall', height: 0, feature: null } }));
    expect(m.falls).toBe(1);
    measureRide(m, step({ down: 0 }));
    measureRide(m, step({ tumbled: true, down: 1.25 }));
    expect(m.falls).toBe(2);
    // A jump that ended in a fall is a jump, and no kind of landing.
    expect(m.jumps).toBe(2);
    expect(m.cleanLandings + m.roughLandings).toBe(0);
    expect(m.bestAir).toBe(0);
  });

  it('measures every landing but credits each natural feature once, at its best', () => {
    const m = newRun('groomed');
    const land = (quality: 'clean' | 'rough', height: number, feature: string | null): void => measureRide(m, step({ landing: { quality, height, feature, impact: 2 } }));
    land('clean', 4, null);
    land('clean', 6, null);
    land('rough', 3, 'cornice');
    land('rough', 2, 'cornice');
    land('clean', 2.5, 'cornice');
    land('rough', 5, 'cornice');
    land('clean', 1, 'wind-lip');
    land('rough', 1.5, '__proto__');
    expect(m).toMatchObject({ jumps: 8, cleanLandings: 4, roughLandings: 4, bestAir: 6, featureClean: 2, featureRough: 1, featureAir: 5 });
    expect(Object.keys(m.features).sort()).toEqual(['__proto__', 'cornice', 'wind-lip']);
    expect(Object.getPrototypeOf(m.features)).toBe(Object.prototype);
    // Pops off ordinary snow are on the record and worth nothing.
    const pops = newRun('groomed');
    for (let i = 0; i < 40; i++) measureRide(pops, step({ landing: { quality: 'clean', height: 8, feature: null } }));
    expect(pops).toMatchObject({ jumps: 40, cleanLandings: 40, bestAir: 8, featureClean: 0, featureAir: 0 });
    expect(scoreRun({ ...pops, newLine: false }).air).toBe(0);
    expect(scoreRun({ ...m, newLine: false }).air).toBe(2 * DAY_OFF_SCORE.cleanLanding + DAY_OFF_SCORE.roughLanding + 5 * DAY_OFF_SCORE.perAirMetre);
  });

  it('reads only a landing it can trust', () => {
    expect(readLanding(undefined)).toBeNull();
    expect(readLanding(null)).toBeNull();
    expect(readLanding('clean')).toBeNull();
    expect(readLanding({ quality: 'perfect', height: 3 })).toBeNull();
    expect(readLanding({ quality: 'clean', height: 3.5, feature: 'cornice', impact: 9 })).toEqual({ quality: 'clean', height: 3.5, feature: 'cornice' });
    expect(readLanding({ quality: 'rough', height: NaN })).toEqual({ quality: 'rough', height: 0, feature: null });
    expect(readLanding({ quality: 'clean', height: -4, feature: '' })).toEqual({ quality: 'clean', height: 0, feature: null });
    expect(readLanding({ quality: 'clean', height: 1e9, feature: 7 })).toEqual({ quality: 'clean', height: DAY_OFF_BOUNDS.air, feature: null });
    expect(readLanding({ quality: 'clean', height: 1, feature: 'x'.repeat(DAY_OFF_BOUNDS.featureName + 1) })?.feature).toBeNull();
  });

  it('does not score ground regained on foot a second time', () => {
    const m = newRun('groomed');
    ride(m, 100);
    const at = { ...m };
    const low = 2000 - m.drop;
    // Step out and walk 60 m of height back up, then ride the same pitch again.
    measureHike(m, low);
    measureHike(m, low + 30);
    expect(m.hikeFloor).toBe(low);
    for (let h = low + 60; h - 2 > low + DAY_OFF_RULES.hikeSlack; h -= 2) {
      measureRide(m, step({ from: h, to: h - 2, phase: 'carve', speed: 60, turnRate: 0.5, landing: { quality: 'clean', height: 4, feature: 'roller' } }));
    }
    expect(m).toMatchObject({ distance: at.distance, drop: at.drop, time: at.time, cleanCarves: 0, jumps: 0, featureClean: 0 });
    // A fall up there still costs.
    measureRide(m, step({ from: low + 20, to: low + 18, tumbled: true }));
    expect(m.falls).toBe(1);
    // Back at the height they walked from, the run goes on.
    measureRide(m, step({ from: low + 2, to: low }));
    expect(m.hikeFloor).toBeNull();
    expect(m.distance).toBeCloseTo(at.distance + 4);
    // Walking down is not riding either: that height is never in the run.
    measureHike(m, low);
    measureRide(m, step({ from: low - 100, to: low - 102 }));
    expect(m.drop).toBeCloseTo(at.drop + 4);
  });

  it('leaves a step that met closed ground unmeasured, and marks a run that crossed any', () => {
    const m = newRun('groomed');
    ride(m, 5);
    const at = structuredClone(m);
    measureRide(m, step({ closed: true, phase: 'carve', speed: 60, turnRate: 0.5, landing: { quality: 'clean', height: 4, feature: 'roller' } }));
    expect(m).toEqual(at);
    measureClosed(m);
    expect(m.closed).toBe(true);
    ride(m, 300);
    const run = sealRun(m, CTX)!;
    expect(run).toMatchObject({ closed: true, score: 0, newLine: false, full: false, traversed: true });
    expect(scoreRun(run)).toEqual({ distance: 0, speed: 0, carving: 0, air: 0, falls: 0, clean: 0, explore: 0, total: 0 });
    expect(validRun(run)).toBe(true);
  });
});

describe('Day Off score', () => {
  it('adds up line by line from the run’s own measurements', () => {
    const run = finished((m) => {
      ride(m, 1, { phase: 'carve', speed: 60, turnRate: 0.5 });
      ride(m, 1, { landing: { quality: 'clean', height: 3, feature: 'cornice' } });
    });
    const s = scoreRun(run);
    expect(s.distance).toBe(Math.round(run.distance * DAY_OFF_SCORE.perMetre));
    expect(s.speed).toBe(Math.round(run.topSpeed * DAY_OFF_SCORE.perSpeed));
    expect(s.carving).toBe(DAY_OFF_SCORE.carve);
    expect(s.air).toBe(DAY_OFF_SCORE.cleanLanding + 3 * DAY_OFF_SCORE.perAirMetre);
    expect(s.falls).toBe(0);
    expect(s.clean).toBe(Math.round((s.distance + s.speed + s.carving + s.air) * DAY_OFF_SCORE.cleanRun));
    expect(s.explore).toBe(DAY_OFF_SCORE.newLine);
    expect(s.total).toBe(s.distance + s.speed + s.carving + s.air + s.clean + s.explore);
    expect(run.score).toBe(s.total);
    expect(Number.isInteger(run.score)).toBe(true);
  });

  it('charges every fall, takes the clean-run bonus away, and never goes below nothing', () => {
    const clean = finished();
    const fallen = finished((m) => measureRide(m, step({ tumbled: true, down: 1 })));
    expect(scoreRun(fallen).falls).toBe(-DAY_OFF_SCORE.fall);
    expect(scoreRun(fallen).clean).toBe(0);
    expect(fallen.score).toBeLessThan(clean.score - DAY_OFF_SCORE.fall);
    const wreck = finished((m) => {
      for (let i = 0; i < 40; i++) {
        ride(m, 1, { tumbled: true, down: 1 });
        ride(m, 1);
      }
    }, { firstToday: false });
    expect(wreck.falls).toBe(40);
    expect(wreck.score).toBe(0);
  });

  it('caps carving and the biggest air, so neither can be farmed', () => {
    const base = { ...finished(), newLine: false };
    expect(scoreRun({ ...base, cleanCarves: 5000 }).carving).toBe(DAY_OFF_SCORE.carveCap * DAY_OFF_SCORE.carve);
    expect(scoreRun({ ...base, featureClean: 1, featureAir: 400 }).air).toBe(DAY_OFF_SCORE.cleanLanding + DAY_OFF_SCORE.airCap * DAY_OFF_SCORE.perAirMetre);
  });

  it('credits a line to the first run of the day that really rode it', () => {
    expect(finished()).toMatchObject({ traversed: true, newLine: true, full: true });
    // Ridden again the same day: a run like any other, and no second credit.
    const again = finished(undefined, { firstToday: false });
    expect(again).toMatchObject({ traversed: true, newLine: false, full: true });
    expect(finished().score - again.score).toBe(DAY_OFF_SCORE.newLine);
    // A detour: the run is long enough and loses its height, but hardly any of it on the line's own ground.
    const detour = sealRun((() => {
      const m = newRun('groomed');
      ride(m, 100);
      ride(m, 250, { onLine: false });
      return m;
    })(), CTX)!;
    expect(detour.lineDrop).toBeCloseTo(200);
    expect(detour).toMatchObject({ traversed: false, newLine: false, full: false });
    // Riding all of it, but not from where the chair set the rider down, is the line and not its fastest descent.
    expect(finished(undefined, { fromSummit: false })).toMatchObject({ traversed: true, newLine: true, full: false });
  });
});

describe('Day Off results', () => {
  it('seals a qualifying measurement into a frozen, valid result', () => {
    const run = finished();
    expect(validRun(run)).toBe(true);
    expect(Object.isFrozen(run)).toBe(true);
    expect(run).toMatchObject({ line: 'homeward', gear: 'ski', snow: 'groomed', weather: 'Clear and cold', falls: 0, moxieJumps: 0 });
    expect(run.distance).toBeCloseTo(1200);
    expect(run.drop).toBeCloseTo(600);
    expect(run.elapsed).toBeCloseTo(15);
    expect(run).not.toHaveProperty('hikeFloor');
    expect(run).not.toHaveProperty('features');
  });

  it('refuses a measurement that is too short, too flat or not a number', () => {
    const short = newRun('groomed');
    ride(short, 200);
    expect(runQualifies(short)).toBe(false);
    expect(sealRun(short, CTX)).toBeNull();
    const flat = newRun('groomed');
    for (let i = 0; i < 400; i++) measureRide(flat, step({ from: 1000, to: 999.7 }));
    expect(flat.distance).toBeGreaterThan(DAY_OFF_RULES.minRide);
    expect(runQualifies(flat)).toBe(false);
    expect(sealRun(flat, CTX)).toBeNull();
    for (const [key, value] of [['distance', NaN], ['topSpeed', Infinity], ['time', -1], ['falls', 1.5], ['bestAir', NaN], ['elapsed', NaN]] as const) {
      const m = newRun('groomed');
      ride(m, 300);
      (m as unknown as Record<string, number>)[key] = value;
      expect(sealRun(m, CTX), key).toBeNull();
    }
    const m = newRun('groomed');
    ride(m, 300);
    expect(sealRun(m, { ...CTX, lineVertical: NaN })).toBeNull();
    expect(sealRun(m, { ...CTX, line: 'hourglass' as never })).toBeNull();
    expect(sealRun(m, { ...CTX, weather: '' })).toBeNull();
    expect(sealRun(m, { ...CTX, moxieJumps: -1 })).toBeNull();
  });

  it('rejects every malformed result', () => {
    const good = finished((m) => {
      ride(m, 1, { phase: 'carve', speed: 60, turnRate: 0.5 });
      ride(m, 1, { landing: { quality: 'clean', height: 3, feature: 'cornice' } });
      ride(m, 1, { landing: { quality: 'rough', height: 2, feature: null } });
    });
    expect(validRun(good)).toBe(true);
    expect(validRun(JSON.parse(JSON.stringify(good)))).toBe(true);
    const bad: Record<string, unknown>[] = [
      { line: 'hourglass' }, { line: 7 }, { gear: 'sled' }, { snow: 'slush' }, { snow: 'toString' }, { weather: '' }, { weather: 'x'.repeat(200) }, { weather: 5 },
      { hour: NaN }, { hour: -1 },
      { distance: DAY_OFF_RULES.minRide - 1 }, { distance: Infinity }, { distance: '1200' }, { distance: DAY_OFF_BOUNDS.distance + 1 },
      { drop: DAY_OFF_RULES.minDrop - 1 }, { drop: NaN }, { drop: DAY_OFF_BOUNDS.drop + 1 },
      { time: 0 }, { time: -3 }, { time: 1 }, { topSpeed: 0 }, { topSpeed: DAY_OFF_BOUNDS.speed + 1 }, { topSpeed: 1 },
      { elapsed: good.time - 1 }, { elapsed: NaN }, { elapsed: DAY_OFF_BOUNDS.elapsed + 1 },
      { cleanCarves: 1.5 }, { cleanCarves: -1 }, { cleanCarves: 0 }, { bestCarve: null }, { bestCarve: 0 }, { bestCarve: -4 }, { bestCarve: NaN },
      { falls: -1 }, { falls: 0.5 }, { falls: '0' },
      { jumps: 1 }, { jumps: 3 }, { cleanLandings: 5 }, { roughLandings: -1 }, { bestAir: -1 }, { bestAir: NaN }, { bestAir: 1 },
      { featureClean: 2 }, { featureRough: 2 }, { featureClean: 0 }, { featureAir: 9 }, { featureAir: -1 },
      { lineDrop: -1 }, { lineDrop: good.drop + 1 }, { lineDrop: NaN },
      { closed: 'no' }, { closed: true }, { traversed: false }, { traversed: 1 }, { newLine: 'yes' }, { newLine: false }, { full: null },
      { moxieJumps: -1 }, { moxieJumps: 2.5 },
      { score: good.score + 1 }, { score: good.score - 1 }, { score: NaN }, { score: String(good.score) },
    ];
    for (const patch of bad) expect(validRun({ ...good, ...patch }), JSON.stringify(patch)).toBe(false);
    for (const key of Object.keys(good)) {
      const missing: Record<string, unknown> = { ...good };
      delete missing[key];
      expect(validRun(missing), `without ${key}`).toBe(false);
    }
    for (const junk of [null, undefined, 0, 'run', [], [good], () => good]) expect(validRun(junk)).toBe(false);
    // A run in progress is not a result.
    const m = newRun('groomed');
    ride(m, 300);
    expect(validRun(m)).toBe(false);
  });
});
