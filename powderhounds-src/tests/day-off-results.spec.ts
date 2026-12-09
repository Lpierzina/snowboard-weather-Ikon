import { describe, expect, it } from 'vitest';
import { DAY_OFF_STORAGE_KEY, DayOffStore } from '../src/app/day-off-store';
import type { KeyValueStorage } from '../src/app/day-off-store';
import { DAY_OFF_LINE_VERTICAL, DayOffSim, onDayOffLine } from '../src/sim/day-off';
import type { DayOffLine } from '../src/sim/day-off';
import { readRecords } from '../src/sim/day-off-records';
import { DAY_OFF_LINE_IDS, DAY_OFF_RULES, DAY_OFF_SCORE, scoreRun, validRun } from '../src/sim/day-off-scoring';
import type { RideLanding } from '../src/sim/day-off-scoring';
import { dist } from '../src/sim/geometry';
import type { Vec } from '../src/sim/geometry';
import { LIFTS } from '../src/sim/lifts';
import { elevation } from '../src/sim/relief';
import { ITINERARIES, NODES, zoneAt } from '../src/sim/resort';
import type { RideResult } from '../src/sim/riding';
import { TIMBERLINE, TIMBERLINE_APPROACH, TIMBERLINE_ID } from '../src/sim/timberline';

const MAIN = LIFTS['summit-express'];
const DT = 1 / 20;

/** What the jump and closure work adds to a ride's step: read by Day Off if it is there. */
interface Extra {
  landing?: RideLanding;
  closed?: boolean | string[];
}

/** The real simulation, with a way to hand it the optional parts of a ride step that the base ride does not produce yet. */
class ProbeSim extends DayOffSim {
  next: Extra | null = null;
  always: Extra | null = null;
  protected override ridePlayer(dt: number, pace = 1): RideResult {
    const out = super.ridePlayer(dt, pace);
    if (out.moved > 0) {
      Object.assign(out, this.always ?? {}, this.next ?? {});
      this.next = null;
    }
    return out;
  }
}

class MemoryStorage implements KeyValueStorage {
  private readonly items = new Map<string, string>();
  writes = 0;
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.writes++;
    this.items.set(key, value);
  }
  get saved(): string | null {
    return this.items.get(DAY_OFF_STORAGE_KEY) ?? null;
  }
}

/** Step the day the way the app does: the simulation, then the store's look at its finished results. */
function until(sim: DayOffSim, condition: () => boolean, seconds: number, store?: DayOffStore): void {
  for (let i = 0; i < seconds / DT && !condition(); i++) {
    sim.step(DT);
    store?.sync(sim.day);
  }
  expect(condition(), `at ${JSON.stringify(sim.state.player.pos)} in ${sim.day.stage}`).toBe(true);
}

function chair(sim: DayOffSim, store?: DayOffStore): void {
  const action = sim.currentInteraction();
  expect(action, action?.reason).toMatchObject({ id: 'board-lift', ok: true });
  expect(sim.interact().ok).toBe(true);
  until(sim, () => sim.day.stage === 'choose-line' || sim.day.stage === 'riding', 40, store);
}

function reach(sim: DayOffSim, target: Vec, range: number, seconds: number, store?: DayOffStore): void {
  expect(sim.setMoveTarget(target).ok).toBe(true);
  until(sim, () => {
    sim.strideToward(target);
    return dist(sim.state.player.pos, target) < range || sim.day.stage === 'run-complete' || sim.day.stage === 'finished';
  }, seconds, store);
}

function wayDown(id: DayOffLine): Vec[] {
  if (id === TIMBERLINE_ID) return [...TIMBERLINE_APPROACH.slice(1, -1), ...TIMBERLINE.line.slice(1)];
  const it = ITINERARIES.find((candidate) => candidate.id === id)!;
  return it.zoneId ? [...it.approach.slice(1, -1), ...it.descent] : it.approach.slice(1);
}

/** Ride a line's marked way from wherever the Lead is to the runout. */
function descend(sim: DayOffSim, id: DayOffLine, store?: DayOffStore, points = wayDown(id)): void {
  const before = sim.day.results.length;
  for (const point of points) {
    if (sim.day.results.length > before) break;
    reach(sim, point, 30, 55, store);
  }
}

function lap(sim: DayOffSim, id: DayOffLine, store?: DayOffStore): void {
  const before = sim.day.results.length;
  if (sim.day.line !== id) expect(sim.selectLine(id).ok).toBe(true);
  descend(sim, id, store);
  expect(sim.day.results).toHaveLength(before + 1);
}

/** Back to the loading area and stopped, ready for the next chair. */
function toChair(sim: DayOffSim, store?: DayOffStore): void {
  expect(sim.setMoveTarget(MAIN.base).ok).toBe(true);
  until(sim, () => {
    sim.strideToward(MAIN.base);
    return dist(sim.state.player.pos, MAIN.base) < 60;
  }, 40, store);
  sim.setMoveTarget(null);
  sim.setBrake(true);
  until(sim, () => sim.currentInteraction()?.ok === true, 12, store);
  sim.setBrake(false);
}

function stop(sim: DayOffSim): void {
  sim.setMoveTarget(null);
  sim.setBrake(true);
  until(sim, () => (sim.state.player.ride?.speed ?? 0) < 1, 12);
  sim.setBrake(false);
}

describe('Day Off measurements', () => {
  it('knows each line’s own ground', () => {
    for (const id of DAY_OFF_LINE_IDS) expect(DAY_OFF_LINE_VERTICAL[id], id).toBeGreaterThan(300);
    expect(onDayOffLine('homeward', { x: 1960, y: 1150 })).toBe(true);
    expect(onDayOffLine('homeward', NODES.plaza)).toBe(false);
    expect(onDayOffLine('homeward', { x: 1450, y: 938 })).toBe(false);
    expect(onDayOffLine('north-bowl', { x: 1450, y: 938 })).toBe(true);
    expect(onDayOffLine('north-bowl', { x: 1960, y: 1150 })).toBe(false);
    expect(onDayOffLine('kestrel-chutes', { x: 1450, y: 938 })).toBe(false);
  });

  it.each(DAY_OFF_LINE_IDS.map((id) => [id] as const))('seals a valid, credited, full descent of %s and saves it once, when it finishes', (id) => {
    const sim = new DayOffSim();
    const storage = new MemoryStorage();
    const store = new DayOffStore(storage);
    chair(sim, store);
    // The chair is not a run: nothing is being measured, and nothing has been written.
    expect(sim.day.current).toBeNull();
    const top = elevation(sim.state.player.pos.x, sim.state.player.pos.y);
    expect(sim.selectLine(id).ok).toBe(true);
    expect(sim.day.current).toMatchObject({ distance: 0, drop: 0, time: 0, elapsed: 0 });
    let written = 0;
    const before = sim.day.results.length;
    for (const point of wayDown(id)) {
      if (sim.day.results.length > before) break;
      reach(sim, point, 30, 55, store);
      if (!sim.day.results.length) written = storage.writes;
    }
    // Riding, however far, writes nothing until the run is a result.
    expect(written).toBe(0);
    expect(sim.day.results).toHaveLength(1);
    const run = sim.day.results[0];
    expect(validRun(run)).toBe(true);
    expect(Object.isFrozen(run)).toBe(true);
    expect(run).toMatchObject({ line: id, gear: 'ski', falls: 0, closed: false, traversed: true, newLine: true, full: true, moxieJumps: 0 });
    expect(run.distance).toBeGreaterThan(DAY_OFF_RULES.minRide);
    // All of the height from where the chair set the Lead down, and none of the chair's.
    const bottom = elevation(sim.state.player.pos.x, sim.state.player.pos.y);
    expect(Math.abs(run.drop - (top - bottom))).toBeLessThan(10);
    expect(run.lineDrop).toBeGreaterThanOrEqual(DAY_OFF_RULES.lineShare * DAY_OFF_LINE_VERTICAL[id]);
    expect(run.elapsed).toBeGreaterThanOrEqual(run.time);
    expect(run.distance).toBeLessThanOrEqual(run.topSpeed * run.time * (1 + 1e-6));
    expect(run.score).toBe(scoreRun(run).total);
    expect(scoreRun(run).explore).toBe(DAY_OFF_SCORE.newLine);
    expect(sim.day.current).toBeNull();
    expect(sim.day.unfinished).toBe(0);

    expect(storage.writes).toBe(1);
    expect(store.note(0)).toMatchObject({ counted: true, first: true, saved: true });
    const saved = readRecords(storage.saved);
    expect(saved.status).toBe('ok');
    expect(Object.keys(saved.records.lines)).toEqual([id]);
    expect(saved.records.lines[id]).toMatchObject({ runs: 1, cleanRuns: 1, score: run.score, cleanScore: run.score, fastest: Math.round(run.elapsed * 100) / 100 });
    expect(saved.records.totals.distance).toBeCloseTo(run.distance, 1);
  });

  it('credits a line once a day and keeps the fastest descent and best clean run across laps', () => {
    const sim = new DayOffSim();
    const storage = new MemoryStorage();
    const store = new DayOffStore(storage);
    chair(sim, store);
    lap(sim, 'homeward', store);
    toChair(sim, store);
    chair(sim, store);
    lap(sim, 'homeward', store);
    const [first, second] = sim.day.results;
    expect(first).toMatchObject({ newLine: true, traversed: true, full: true });
    expect(second).toMatchObject({ newLine: false, traversed: true, full: true });
    expect(scoreRun(second).explore).toBe(0);
    expect(validRun(second)).toBe(true);
    const best = readRecords(storage.saved).records.lines.homeward!;
    expect(best.runs).toBe(2);
    expect(best.score).toBe(Math.max(first.score, second.score));
    expect(best.fastest).toBeCloseTo(Math.min(first.elapsed, second.elapsed), 2);
    expect(best.cleanScore).toBe(Math.max(...[first, second].filter((run) => run.falls === 0).map((run) => run.score)));
    // The clock is the day's own: the second run's time of day is later, its weather its own.
    expect(second.hour).toBeGreaterThan(first.hour);
  });

  it('discards an interrupted lap at the incident and leaves the prior personal best untouched', () => {
    const sim = new DayOffSim();
    const storage = new MemoryStorage();
    const store = new DayOffStore(storage);
    chair(sim, store);
    lap(sim, 'homeward', store);
    const saved = storage.saved;
    toChair(sim, store);
    chair(sim, store);
    expect(sim.selectLine('homeward').ok).toBe(true);
    reach(sim, wayDown('homeward')[1], 30, 55, store);
    expect(sim.day.current!.distance).toBeGreaterThan(0);
    expect(sim.reportHazard({ kind: 'rock', impact: 110 }).ok).toBe(true);
    expect(sim.state.control.owner).toBe('moxie');
    expect(sim.day.current).toBeNull();
    expect(sim.day.unfinished).toBe(1);
    expect(store.sync(sim.day)).toEqual([]);
    expect(storage.saved).toBe(saved);
  });

  it('does not credit a line to a run that touched it and went another way', () => {
    const sim = new DayOffSim();
    chair(sim);
    expect(sim.selectLine('north-bowl').ok).toBe(true);
    // Into the top of the bowl far enough to have reached it, then out again and down Homeward.
    reach(sim, { x: 1672, y: 782 }, 30, 30);
    reach(sim, { x: 1570, y: 880 }, 40, 30);
    expect(sim.day.lineReached).toBe(true);
    descend(sim, 'north-bowl', undefined, wayDown('homeward').slice(1));
    expect(sim.day.results).toHaveLength(1);
    const run = sim.day.results[0];
    expect(validRun(run)).toBe(true);
    expect(run.line).toBe('north-bowl');
    expect(run.lineDrop).toBeLessThan(DAY_OFF_RULES.lineShare * DAY_OFF_LINE_VERTICAL['north-bowl']);
    expect(run).toMatchObject({ traversed: false, newLine: false, full: false });
    expect(scoreRun(run).explore).toBe(0);
    const store = new DayOffStore(new MemoryStorage());
    store.sync(sim.day);
    // It is a run, with a score; it is not the line's fastest descent.
    expect(store.records.lines['north-bowl']).toMatchObject({ runs: 1, score: run.score, fastest: null });
    // The line is still there to be credited to a run that rides it.
    toChair(sim);
    chair(sim);
    lap(sim, 'north-bowl');
    expect(sim.day.results[1]).toMatchObject({ line: 'north-bowl', traversed: true, newLine: true, full: true });
  });

  it('drops a run at a lift: a tow in the middle of one starts a new run, and is no full descent', () => {
    const sim = new DayOffSim();
    chair(sim);
    expect(sim.selectLine('north-bowl').ok).toBe(true);
    const tow = LIFTS['boulder-tow'];
    reach(sim, tow.base, 40, 30);
    stop(sim);
    expect(sim.day.current!.distance).toBeGreaterThan(0);
    until(sim, () => sim.currentInteraction()?.ok === true, 20);
    expect(sim.interact().ok).toBe(true);
    until(sim, () => sim.day.stage === 'ascending', 30);
    // Boarded: the run in progress is gone, counted as unfinished and as nothing else.
    expect(sim.day).toMatchObject({ current: null, line: null, lineReached: false, unfinished: 1, results: [] });
    until(sim, () => sim.day.stage === 'choose-line', 120);
    expect(sim.day.current).toBeNull();
    expect(dist(sim.state.player.pos, tow.top)).toBeLessThan(80);
    expect(sim.selectLine('north-bowl').ok).toBe(true);
    expect(sim.day.current).toMatchObject({ distance: 0, drop: 0, elapsed: 0 });
    descend(sim, 'north-bowl', undefined, ITINERARIES.find((it) => it.id === 'north-bowl')!.descent.slice(2));
    expect(sim.day.results).toHaveLength(1);
    const run = sim.day.results[0];
    expect(validRun(run)).toBe(true);
    // Measured from the tow's top, on skis: a run, but not a descent from Summit Station.
    expect(run.full).toBe(false);
    const store = new DayOffStore(new MemoryStorage());
    store.sync(sim.day);
    expect(store.records.lines['north-bowl']).toMatchObject({ runs: 1, fastest: null });
  });

  it('does not measure a walk, or score the ground regained on one', () => {
    const sim = new DayOffSim();
    chair(sim);
    expect(sim.selectLine('homeward').ok).toBe(true);
    reach(sim, { x: 1960, y: 1150 }, 30, 55);
    stop(sim);
    const at = { ...sim.day.current! };
    const low = elevation(sim.state.player.pos.x, sim.state.player.pos.y);
    expect(sim.setHiking(true).ok).toBe(true);
    sim.setMoveInput({ x: 0, y: -1 });
    until(sim, () => elevation(sim.state.player.pos.x, sim.state.player.pos.y) > low + 25, 60);
    sim.setMoveInput({ x: 0, y: 0 });
    // The walk moved the Lead and the run's clock, and nothing the run is scored on.
    expect(sim.day.current).toMatchObject({ distance: at.distance, drop: at.drop, time: at.time, topSpeed: at.topSpeed, cleanCarves: at.cleanCarves });
    expect(sim.day.current!.elapsed).toBeGreaterThan(at.elapsed);
    expect(sim.day.current!.hikeFloor).toBeCloseTo(low, 0);
    expect(sim.setHiking(false).ok).toBe(true);
    // Riding the same pitch again adds nothing until the Lead is back down where they stepped out.
    sim.setMoveTarget({ x: 2080, y: 1600 });
    until(sim, () => {
      sim.strideToward({ x: 2080, y: 1600 });
      const here = elevation(sim.state.player.pos.x, sim.state.player.pos.y);
      if (here > low + DAY_OFF_RULES.hikeSlack + 1) expect(sim.day.current!.distance).toBe(at.distance);
      return sim.day.current!.hikeFloor === null;
    }, 30);
    expect(sim.day.current!.distance).toBeGreaterThan(at.distance);
    lap(sim, 'homeward');
    const run = sim.day.results[0];
    expect(validRun(run)).toBe(true);
    expect(run.elapsed).toBeGreaterThan(run.time + 1);
  });

  it('never makes a result of a run that was not finished, and writes none of it', () => {
    const sim = new DayOffSim();
    const storage = new MemoryStorage();
    const store = new DayOffStore(storage);
    chair(sim, store);
    // Homeward picked, and the whole mountain ridden another way: the line is never reached, so the run never finishes.
    expect(sim.selectLine('homeward').ok).toBe(true);
    for (const point of wayDown('kestrel-chutes')) reach(sim, point, 30, 55, store);
    expect(sim.day.lineReached).toBe(false);
    expect(sim.day.stage).toBe('riding');
    expect(sim.day.current!.distance).toBeGreaterThan(3000);
    expect(dist(sim.state.player.pos, NODES.plaza)).toBeLessThan(167);
    stop(sim);
    expect(sim.finishDay().ok).toBe(true);
    store.sync(sim.day);
    expect(sim.day).toMatchObject({ stage: 'finished', current: null, results: [], unfinished: 1 });
    expect(sim.state.phase).toBe('debrief');
    expect(storage.writes).toBe(0);
    expect(storage.saved).toBeNull();
  });
});

describe('Day Off Replay and Finish', () => {
  it('offers Replay only after a run, and lines the same run up from the next chair', () => {
    const sim = new DayOffSim();
    expect(sim.checkReplay()).toBe('Finish a run first');
    expect(sim.replayRun().ok).toBe(false);
    chair(sim);
    expect(sim.replayRun()).toEqual({ ok: false, reason: 'Finish a run first' });
    lap(sim, 'kestrel-chutes');
    expect(sim.day.stage).toBe('run-complete');
    expect(sim.checkReplay()).toBeNull();
    expect(sim.switchCharacter().ok).toBe(true);
    expect(sim.replayRun()).toEqual({ ok: false, reason: 'Switch to the Lead to do that' });
    expect(sim.switchCharacter().ok).toBe(true);
    expect(sim.replayRun().ok).toBe(true);
    expect(sim.day.replay).toBe('kestrel-chutes');
    expect(sim.state.waypoint?.label).toBe('Summit Express · loading');
    expect(sim.replayRun().ok).toBe(true);
    toChair(sim);
    chair(sim);
    // Off the chair with the line already picked, a fresh run on it, and Replay used up.
    expect(sim.day).toMatchObject({ stage: 'riding', line: 'kestrel-chutes', lineReached: false, replay: null });
    expect(sim.day.current).toMatchObject({ distance: 0, elapsed: 0 });
    // Any other open line can still be chosen before this one is reached.
    expect(sim.selectLine('homeward').ok).toBe(true);
    lap(sim, 'homeward');
    expect(sim.day.results.map((run) => run.line)).toEqual(['kestrel-chutes', 'homeward']);
  });

  it('does not replay onto a line that has closed', () => {
    const sim = new DayOffSim();
    chair(sim);
    lap(sim, 'spruce-glades');
    expect(sim.replayRun().ok).toBe(true);
    sim.state.zones['spruce-glades'].status = 'closed';
    toChair(sim);
    chair(sim);
    expect(sim.day).toMatchObject({ stage: 'choose-line', line: null, current: null, replay: null });
    expect(sim.drainEvents().some((e) => e.kind === 'toast' && /Spruce Glades is closed/.test(e.text))).toBe(true);
  });

  it('finishes from the results at the lodge, and takes Replay with it', () => {
    const sim = new DayOffSim();
    chair(sim);
    lap(sim, 'homeward');
    expect(sim.replayRun().ok).toBe(true);
    expect(sim.checkFinishDay()).toBeNull();
    expect(sim.finishDay().ok).toBe(true);
    expect(sim.day).toMatchObject({ stage: 'finished', replay: null, unfinished: 0 });
    expect(sim.day.results).toHaveLength(1);
    expect(sim.replayRun().ok).toBe(false);
  });
});

describe('Day Off jumps, closures and Moxie', () => {
  it('scores landings off natural features once each, and only measures a pop', () => {
    const sim = new ProbeSim();
    chair(sim);
    expect(sim.selectLine('homeward').ok).toBe(true);
    const land = (landing: RideLanding): void => {
      sim.next = { landing };
      until(sim, () => sim.next === null, 10);
    };
    reach(sim, { x: 1960, y: 1150 }, 200, 55);
    land({ quality: 'clean', height: 3.5, feature: 'summit-roller', impact: 4 });
    land({ quality: 'rough', height: 5, feature: 'summit-roller', impact: 9 });
    land({ quality: 'clean', height: 7, feature: null, impact: 3 });
    land({ quality: 'rough', height: 2, feature: 'cache-drop', impact: 8 });
    expect(sim.day.current).toMatchObject({ jumps: 4, cleanLandings: 2, roughLandings: 2, bestAir: 7, featureClean: 1, featureRough: 1, featureAir: 5, falls: 0 });
    // A landing that is a fall is a fall, once.
    land({ quality: 'fall', height: 6, feature: 'cache-drop', impact: 20 });
    expect(sim.day.current).toMatchObject({ jumps: 5, falls: 1, featureRough: 1, bestAir: 7 });
    lap(sim, 'homeward');
    const run = sim.day.results[0];
    expect(validRun(run)).toBe(true);
    expect(run).toMatchObject({ jumps: 5, cleanLandings: 2, roughLandings: 2, featureClean: 1, featureRough: 1, featureAir: 5, bestAir: 7, falls: 1 });
    const s = scoreRun(run);
    expect(s.air).toBe(DAY_OFF_SCORE.cleanLanding + DAY_OFF_SCORE.roughLanding + 5 * DAY_OFF_SCORE.perAirMetre);
    expect(s.falls).toBe(-DAY_OFF_SCORE.fall);
    expect(s.clean).toBe(0);
    const store = new DayOffStore(new MemoryStorage());
    store.sync(sim.day);
    expect(store.records.lines.homeward).toMatchObject({ runs: 1, cleanRuns: 0, cleanScore: null, air: 5 });
    expect(store.records.totals.jumps).toBe(5);
  });

  it('gives a run that crossed closed ground no score and no record', () => {
    const sim = new ProbeSim();
    const storage = new MemoryStorage();
    const store = new DayOffStore(storage);
    chair(sim, store);
    expect(sim.selectLine('homeward').ok).toBe(true);
    reach(sim, { x: 1960, y: 1150 }, 200, 55, store);
    const at = { ...sim.day.current! };
    // The ride says its steps swept closed ground, and the Lead kept moving: none of it is measured, all of it is held against the run.
    sim.always = { closed: ['hourglass'] };
    const from = { ...sim.state.player.pos };
    until(sim, () => dist(from, sim.state.player.pos) > 40, 10, store);
    sim.always = null;
    expect(sim.day.current!.closed).toBe(true);
    expect(sim.day.current).toMatchObject({ distance: at.distance, drop: at.drop, time: at.time });
    lap(sim, 'homeward', store);
    const run = sim.day.results[0];
    expect(validRun(run)).toBe(true);
    expect(run).toMatchObject({ closed: true, score: 0, newLine: false, full: false });
    expect(store.note(0)).toMatchObject({ counted: false, saved: false, bests: [] });
    expect(storage.writes).toBe(0);
    expect(storage.saved).toBeNull();
    // The line was not credited, so a clean lap of it still can be; and that one is recorded.
    toChair(sim, store);
    chair(sim, store);
    lap(sim, 'homeward', store);
    expect(sim.day.results[1]).toMatchObject({ closed: false, newLine: true, full: true });
    expect(readRecords(storage.saved).records.lines.homeward).toMatchObject({ runs: 1, score: sim.day.results[1].score });
  });

  it('marks a run whose rider is standing on closed ground, however they got there', () => {
    const sim = new DayOffSim();
    chair(sim);
    expect(sim.selectLine('north-bowl').ok).toBe(true);
    reach(sim, { x: 1450, y: 900 }, 60, 55);
    expect(zoneAt(sim.state.player.pos)?.id).toBe('north-bowl');
    expect(sim.day.current!.closed).toBe(false);
    sim.state.zones['north-bowl'].status = 'closed';
    sim.step(DT);
    expect(sim.day.current!.closed).toBe(true);
  });

  it('only leaves a step unmeasured when the ride was stopped at closed ground', () => {
    const sim = new ProbeSim();
    chair(sim);
    expect(sim.selectLine('homeward').ok).toBe(true);
    reach(sim, { x: 1960, y: 1150 }, 200, 55);
    stop(sim);
    const at = { ...sim.day.current! };
    // Flagged with the Lead held where they stand: nothing is measured and the run is not marked.
    sim.always = { closed: true };
    sim.step(DT);
    expect(sim.day.current).toMatchObject({ distance: at.distance, closed: false });
  });

  it('counts Moxie’s feature jumps with the next finished run, and never scores them', () => {
    const sim = new DayOffSim();
    const moxie = sim.state.control.moxie as { featureJumps?: number };
    chair(sim);
    moxie.featureJumps = 3;
    lap(sim, 'homeward');
    const plain = new DayOffSim();
    chair(plain);
    lap(plain, 'homeward');
    expect(sim.day.results[0].moxieJumps).toBe(3);
    expect(plain.day.results[0].moxieJumps).toBe(0);
    expect(sim.day.results[0].score).toBe(plain.day.results[0].score);
    toChair(sim);
    chair(sim);
    moxie.featureJumps = 4;
    lap(sim, 'homeward');
    expect(sim.day.results[1].moxieJumps).toBe(1);
    // A count that is not one is no jumps at all.
    for (const junk of [NaN, -2, 1.5, '7' as unknown as number]) {
      const odd = new DayOffSim();
      (odd.state.control.moxie as { featureJumps?: number }).featureJumps = junk;
      chair(odd);
      lap(odd, 'homeward');
      expect(odd.day.results[0].moxieJumps, String(junk)).toBe(0);
      expect(validRun(odd.day.results[0])).toBe(true);
    }
  });
});
