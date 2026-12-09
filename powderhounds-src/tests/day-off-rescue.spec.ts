import { describe, expect, it } from 'vitest';
import { DayOffSim } from '../src/sim/day-off';
import { RESCUE, hazardOf, seriousCause } from '../src/sim/day-off-rescue';
import type { DayOffRescueState, RescueStage, RideOutcome } from '../src/sim/day-off-rescue';
import { EVAC } from '../src/sim/evacuation';
import { dist, normalize, sub } from '../src/sim/geometry';
import type { Vec } from '../src/sim/geometry';
import { TUNING } from '../src/sim/mission';
import type { HitKind } from '../src/sim/obstacles';
import { NODES } from '../src/sim/resort';
import { RIDE_RULES } from '../src/sim/riding';

const DT = 1 / 20;

/** Standing starts above a trunk in the powder near Bowl Bench: tucked straight at it, the Lead arrives well over the serious threshold. */
const TREE_LINES: readonly { from: Vec; dir: Vec }[] = [
  { from: { x: 909.293089809274, y: 1910.764961545111 }, dir: { x: 0, y: 1 } },
  { from: { x: 940.44065, y: 1912.2949 }, dir: { x: -0.2377026, y: 0.971338 } },
];
/** Open groomed snow on Toe Trail, clear of anything planted. */
const OPEN_SNOW = { x: 880, y: 2120 };

function rescueOf(sim: DayOffSim): DayOffRescueState {
  expect(sim.day.rescue).not.toBeNull();
  return sim.day.rescue as DayOffRescueState;
}

/** Ride the real physics into a real tree. */
function rideIntoTree(sim: DayOffSim, line = TREE_LINES[0]): DayOffRescueState {
  sim.state.player.pos = { ...line.from };
  for (let i = 0; i < 400 && !sim.day.rescue; i++) {
    sim.setMoveInput(line.dir, { tuck: 1 });
    sim.step(DT);
  }
  return rescueOf(sim);
}

/** A reported hit of a given size where the Lead stands, with Moxie beside them. */
function fallAt(sim: DayOffSim, at: Vec, impact = 100, kind: 'tree' | 'boulder' | 'rock' | 'cliff' | 'building' | 'drop' = 'boulder'): DayOffRescueState {
  sim.state.player.pos = { ...at };
  sim.state.moxie.pos = { x: at.x - 20, y: at.y + 12 };
  expect(sim.reportHazard({ kind, impact })).toEqual({ ok: true });
  return rescueOf(sim);
}

function runMoxieTo(sim: DayOffSim, to: Vec, range: number, seconds = 120): void {
  for (let i = 0; i < seconds / DT && dist(sim.state.moxie.pos, to) > range; i++) {
    const d = normalize(sub(to, sim.state.moxie.pos));
    sim.setDogInput({ x: d.x, y: d.y, sprint: true });
    sim.step(DT);
  }
  sim.setDogInput({ x: 0, y: 0 });
  expect(dist(sim.state.moxie.pos, to)).toBeLessThanOrEqual(range);
}

function bark(sim: DayOffSim): void {
  for (let i = 0; i < 12; i++) sim.step(DT);
  sim.setDogInput({ x: 0, y: 0, bark: true });
  sim.step(DT);
  sim.setDogInput({ x: 0, y: 0 });
}

interface Trace {
  stages: RescueStage[];
  /** The furthest anybody moved in one tick. */
  tomas: number;
  patient: number;
  lead: number;
}

/** Run to a stage, or to the debrief, recording the order of the stages and the longest single step anybody took. */
function run(sim: DayOffSim, done: (r: DayOffRescueState) => boolean, seconds = 600, each?: (r: DayOffRescueState) => void): Trace {
  const r = rescueOf(sim);
  const s = sim.state;
  const trace: Trace = { stages: [r.stage], tomas: 0, patient: 0, lead: 0 };
  for (let i = 0; i < seconds / DT && s.phase !== 'debrief' && !done(r); i++) {
    const tomas = { ...s.tomas.pos };
    const patient = { ...s.patient!.pos };
    const lead = { ...s.player.pos };
    each?.(r);
    sim.step(DT);
    trace.tomas = Math.max(trace.tomas, dist(tomas, s.tomas.pos));
    trace.patient = Math.max(trace.patient, dist(patient, s.patient!.pos));
    trace.lead = Math.max(trace.lead, dist(lead, s.player.pos));
    if (trace.stages[trace.stages.length - 1] !== r.stage) trace.stages.push(r.stage);
  }
  return trace;
}

const handedOff = (r: DayOffRescueState): boolean => r.stage === 'handed-off';
const never = (): boolean => false;

describe('what counts as a serious fall', () => {
  const south = { speed: 100, heading: Math.PI / 2 };
  const hit = (kind: HitKind, extra: Partial<RideOutcome> = {}): RideOutcome => ({
    moved: 1, tumbled: true, arrived: false, hit: { kind, normal: { x: 0, y: -1 }, prop: null }, ...extra,
  });

  it('is a tumble at a quarter over the speed that starts one, into something solid', () => {
    expect(RESCUE.seriousImpact).toBe(RIDE_RULES.tumbleAt * 1.25);
    expect(seriousCause({ kind: 'tree', impact: RESCUE.seriousImpact - 0.1 }, 'groomed')).toBeNull();
    expect(seriousCause({ kind: 'tree', impact: RESCUE.seriousImpact }, 'groomed')).toBe('tree');
    expect(seriousCause({ kind: 'tree', impact: RESCUE.seriousImpact }, 'powder')).toBe('tree-well');
    expect(seriousCause({ kind: 'tree', impact: RESCUE.seriousImpact }, 'deep')).toBe('tree-well');
    expect(seriousCause({ kind: 'boulder', impact: 120 }, 'powder')).toBe('rock');
    expect(seriousCause({ kind: 'rock', impact: 120 }, 'groomed')).toBe('rock');
    expect(seriousCause({ kind: 'cliff', impact: 120 }, 'groomed')).toBe('cliff');
    expect(seriousCause({ kind: 'building', impact: 120 }, 'groomed')).toBe('structure');
  });

  it('never counts a bush or the edge of the map, however fast', () => {
    expect(seriousCause({ kind: 'bush', impact: 400 }, 'powder')).toBeNull();
    expect(seriousCause({ kind: 'edge', impact: 400 }, 'powder')).toBeNull();
  });

  it('counts a landing that was a fall by its closing speed or by how far the rider came down', () => {
    expect(seriousCause({ kind: 'drop', impact: 40, height: RESCUE.seriousDrop - 1 }, 'powder')).toBeNull();
    expect(seriousCause({ kind: 'drop', impact: 40, height: RESCUE.seriousDrop }, 'powder')).toBe('drop');
    expect(seriousCause({ kind: 'drop', impact: RESCUE.seriousImpact, height: 2 }, 'powder')).toBe('drop');
  });

  it('works the closing speed out from the hit when the physics does not give one, and uses the physics when it does', () => {
    expect(hazardOf(hit('tree'), south)).toEqual({ kind: 'tree', impact: 100 });
    expect(hazardOf(hit('tree'), { speed: 100, heading: Math.PI / 4 })?.impact).toBeCloseTo(100 * Math.SQRT1_2, 6);
    expect(hazardOf(hit('tree', { impact: 93 }), south)).toEqual({ kind: 'tree', impact: 93 });
    expect(hazardOf({ moved: 1, tumbled: false, arrived: false, hit: null }, south)).toBeNull();
    expect(hazardOf({ ...hit('tree'), tumbled: false }, south)).toBeNull();
  });

  it('reports something solid actually hit before an ordinary fall on landing', () => {
    const landing = { quality: 'fall' as const, height: 12, impact: 60, drop: 44 };
    expect(hazardOf(hit('cliff', { impact: 95, landing }), south)).toEqual({ kind: 'cliff', impact: 95, height: 44 });
    expect(hazardOf(hit('tree', { impact: 50, landing: { ...landing, impact: 96 } }), south)).toEqual({ kind: 'tree', impact: 96, height: 44 });
    expect(hazardOf(hit('rock', { impact: 91, landing }), south)?.kind).toBe('rock');
    // A cliff band hit at the bottom of a long fall is serious for the fall, and is still the cliff.
    expect(seriousCause(hazardOf(hit('cliff', { impact: 30, landing }), south)!, 'groomed')).toBe('cliff');
    // Brushing a bush or the map edge on the way down does not hide the drop.
    expect(hazardOf(hit('bush', { impact: 95, landing }), south)).toEqual({ kind: 'drop', impact: 60, height: 44 });
    // Nothing hit: the landing is the hazard, by net descent when the physics gives it and by peak clearance when not.
    expect(hazardOf({ moved: 1, tumbled: true, arrived: false, hit: null, landing }, south)).toEqual({ kind: 'drop', impact: 60, height: 44 });
    expect(hazardOf({ moved: 1, tumbled: true, arrived: false, hit: null, landing: { quality: 'fall', height: 31, impact: 60 } }, south)).toEqual({ kind: 'drop', impact: 60, height: 31 });
    expect(hazardOf({ moved: 1, tumbled: false, arrived: false, hit: null, landing: { quality: 'rough', height: 80, impact: 200 } }, south)).toBeNull();
  });
});

describe('a serious fall on a day off', () => {
  it('comes from riding the real mountain into a real tree, and leaves the player with Moxie', () => {
    const sim = new DayOffSim();
    const r = rideIntoTree(sim);
    const s = sim.state;
    expect(r.stage).toBe('down');
    expect(r.cause).toBe('tree-well');
    expect(r.impact).toBeGreaterThanOrEqual(RESCUE.seriousImpact);
    expect(dist(r.at, { x: 909.3, y: 2190.8 })).toBeLessThan(25);
    expect(s.phase).toBe('day-off');
    expect(s.control.owner).toBe('moxie');
    expect(s.patient).toMatchObject({ name: 'The Lead', carrier: 'snow', stabilized: false });
    expect(dist(s.patient!.pos, r.at)).toBe(0);
    expect(s.tomas.state).toBe('posted');
    expect(s.radio[s.radio.length - 1].text).toContain('radio check');
    expect(sim.drainEvents().some((e) => e.kind === 'toast' && e.text.includes('Unhurt'))).toBe(false);

    const other = new DayOffSim();
    expect(rideIntoTree(other, TREE_LINES[1]).cause).toMatch(/^tree/);
  });

  it('leaves an ordinary tumble as something the Lead gets up from', () => {
    const sim = new DayOffSim();
    sim.state.player.pos = { ...OPEN_SNOW };
    expect(sim.reportHazard({ kind: 'tree', impact: RESCUE.seriousImpact - 1 })).toEqual({ ok: false, reason: 'Not a serious fall' });
    expect(sim.reportHazard({ kind: 'bush', impact: 300 }).ok).toBe(false);
    expect(sim.day.rescue).toBeNull();
    expect(sim.state.control.owner).toBe('lead');
    expect(sim.state.patient).toBeNull();
  });

  it('does not happen to Moxie, and not to a Lead who is not riding', () => {
    const sim = new DayOffSim();
    sim.state.player.pos = { ...OPEN_SNOW };
    expect(sim.switchCharacter().ok).toBe(true);
    expect(sim.reportHazard({ kind: 'tree', impact: 200 })).toEqual({ ok: false, reason: 'The Lead is not riding' });
    expect(sim.day.rescue).toBeNull();

    // The very trunk that put the Lead down: Moxie runs into it flat out and is a dog who ran into a tree.
    const hurt = new DayOffSim();
    const r = rideIntoTree(hurt);
    const trunk = { x: r.at.x - 6, y: r.at.y + 10 };
    hurt.state.moxie.pos = { x: r.at.x, y: r.at.y - 60 };
    for (let i = 0; i < 80; i++) {
      const d = normalize(sub(trunk, hurt.state.moxie.pos));
      hurt.setDogInput({ x: d.x, y: d.y, sprint: true });
      hurt.step(DT);
    }
    expect(hurt.state.control.owner).toBe('moxie');
    expect(hurt.state.moxie.stamina).toBeGreaterThan(0);
    expect(hurt.state.patient!.name).toBe('The Lead');
    expect(hurt.reportHazard({ kind: 'tree', impact: 200 })).toEqual({ ok: false, reason: 'The Lead is already down' });
  });

  it('holds the day still around the Lead: no switch back, no line, no calling it a day', () => {
    const sim = new DayOffSim();
    fallAt(sim, OPEN_SNOW);
    expect(sim.switchCharacter()).toEqual({ ok: false, reason: 'The Lead is hurt and cannot be played' });
    expect(sim.state.control.owner).toBe('moxie');
    expect(sim.checkLine('homeward')).toBe('The Lead is hurt');
    expect(sim.checkFinishDay()).toBe('The Lead is being brought down to the Base Aid Station');
    expect(sim.finishDay().ok).toBe(false);
    const at = { ...sim.state.player.pos };
    sim.setMoveInput({ x: 0, y: 1 }, { tuck: 1 });
    for (let i = 0; i < 60; i++) sim.step(DT);
    expect(sim.state.player.pos).toEqual(at);
  });
});

describe('raising the alarm', () => {
  it('is Moxie barking beside the Lead', () => {
    const sim = new DayOffSim();
    const r = fallAt(sim, OPEN_SNOW);
    expect(r.prompt).toBe('The Lead is hurt • Bark to raise the alarm');
    bark(sim);
    expect(r.alarm).toMatchObject({ by: 'moxie' });
    expect(r.stage).toBe('responding');
    expect(sim.state.tomas.state).toBe('responding');
    expect(sim.state.radio.some((m) => m.from === 'Dispatch' && m.text.includes('Tomas, go'))).toBe(true);
  });

  it('is not a bark from somewhere else: she has to get to the Lead first', () => {
    const sim = new DayOffSim();
    const r = fallAt(sim, OPEN_SNOW);
    sim.state.moxie.pos = { x: OPEN_SNOW.x, y: OPEN_SNOW.y + RESCUE.indicateRange + 60 };
    bark(sim);
    expect(r.alarm).toBeNull();
    expect(r.prompt).toBe('Get to the Lead and bark to raise the alarm');
    expect(sim.state.tomas.state).toBe('posted');
    runMoxieTo(sim, r.at, RESCUE.indicateRange - 20);
    bark(sim);
    expect(r.alarm).toMatchObject({ by: 'moxie' });
  });

  it('is the missed radio check when nobody barks, so the Lead is never left there', () => {
    const sim = new DayOffSim();
    const r = fallAt(sim, OPEN_SNOW);
    sim.state.moxie.pos = { ...NODES.plaza };
    run(sim, never, RESCUE.overdueSeconds - 1);
    expect(r.alarm).toBeNull();
    expect(r.stage).toBe('down');
    run(sim, never, 2);
    expect(r.alarm).toMatchObject({ by: 'overdue' });
    expect(r.alarm!.at - r.downAt).toBeCloseTo(RESCUE.overdueSeconds, 0);
    expect(r.stage).toBe('responding');
    run(sim, handedOff);
    expect(r.stage).toBe('handed-off');
  });
});

describe('Tomas bringing the Lead down', () => {
  it('rides the patrol routes, walks the last of it, stabilises, packages, pulls the sled out and hands over at the aid station', () => {
    const sim = new DayOffSim();
    const r = rideIntoTree(sim);
    const s = sim.state;
    runMoxieTo(sim, r.at, 40);
    bark(sim);
    expect(r.alarm?.by).toBe('moxie');

    const seen: Record<string, Vec> = {};
    const trace = run(sim, never, 600, (now) => {
      seen[now.stage] ??= { ...s.tomas.pos };
      if (now.stage === 'stabilizing' || now.stage === 'packaging') {
        // He is with the Lead, and the Lead has not been moved.
        expect(dist(s.tomas.pos, r.at)).toBeLessThanOrEqual(RESCUE.reach + 0.5);
        expect(dist(s.patient!.pos, r.at)).toBe(0);
      }
      if (now.stage !== 'transport' && now.stage !== 'handed-off' && now.stage !== 'hauling') expect(s.patient!.carrier).toBe('snow');
    });

    expect(trace.stages).toEqual(['responding', 'approach', 'stabilizing', 'packaging', 'hauling', 'transport', 'handed-off']);
    // Nobody is ever put anywhere: the longest step anyone takes is their speed for one tick.
    expect(trace.tomas).toBeLessThanOrEqual(RESCUE.rideSpeed * DT + 1e-6);
    expect(trace.patient).toBeLessThanOrEqual(RESCUE.sledSpeed * DT + 1e-6);
    expect(trace.lead).toBeLessThanOrEqual(RESCUE.sledSpeed * DT + 1e-6);

    const t = r.times;
    expect(t.rolledAt! < t.parkedAt! && t.parkedAt! < t.arrivedAt! && t.arrivedAt! < t.stabilizedAt!).toBe(true);
    expect(t.stabilizedAt! < t.packagedAt! && t.packagedAt! < t.hitchedAt! && t.hitchedAt! < t.deliveredAt!).toBe(true);
    expect(t.stabilizedAt! - t.arrivedAt!).toBeCloseTo(TUNING.stabilizeSteps * TUNING.stabilizeStepSeconds, 0);
    expect(t.packagedAt! - t.stabilizedAt!).toBeCloseTo(RESCUE.packageSeconds, 0);
    expect(r.stabilizeStep).toBe(TUNING.stabilizeSteps);

    // He started from his post, came off the snowmobile on a patrol route, and went back to it with the sled.
    expect(dist(seen.responding, NODES.summit)).toBeLessThan(RESCUE.rideSpeed * DT + 1);
    expect(r.distance.ridden).toBeGreaterThan(1500);
    expect(r.distance.walked).toBeGreaterThan(5);
    expect(r.distance.hauled).toBeGreaterThan(5);
    expect(Math.abs(r.distance.hauled - r.distance.walked)).toBeLessThan(RESCUE.crumb + 1);
    expect(r.distance.sledded).toBeGreaterThan(2000);
    expect(dist(seen.transport, seen.approach)).toBeLessThan(2);

    expect(s.phase).toBe('debrief');
    expect(s.patient).toMatchObject({ carrier: 'delivered', stabilized: true });
    expect(dist(s.tomas.pos, NODES.aid)).toBeLessThanOrEqual(EVAC.deliverRange);
    expect(dist(s.patient!.pos, NODES.aid)).toBeLessThanOrEqual(EVAC.deliverRange + RESCUE.rope);
    expect(s.facts.evacMode).toBe('sled');
    expect(s.facts.deliveredAt).toBe(t.deliveredAt);
    expect(sim.day.stage).toBe('finished');
    expect(sim.day.endReason).toContain('tree well');
    expect(sim.day.endReason).toContain('Base Aid Station');
    expect(s.radio.filter((m) => m.from === 'Tomas').map((m) => m.text.split('.')[0])).toEqual([
      expect.stringContaining('Responding from Summit Station with the sled'),
      expect.stringContaining('Off the snowmobile'),
      'With the Lead',
      'Lead is packaged',
      'Sled is hitched',
      'The Lead is with the Base Aid Station',
    ]);
  });

  it('plays out the same way every time', () => {
    const play = (): string => {
      const sim = new DayOffSim();
      const r = rideIntoTree(sim);
      runMoxieTo(sim, r.at, 40);
      bark(sim);
      const path: number[] = [];
      run(sim, never, 600, () => path.push(sim.state.tomas.pos.x, sim.state.tomas.pos.y, sim.state.patient!.vitality));
      return JSON.stringify({ r, path, end: sim.day.endReason, radio: sim.state.radio.map((m) => m.text) });
    };
    expect(play()).toBe(play());
  });
});
