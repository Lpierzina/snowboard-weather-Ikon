import { describe, expect, it } from 'vitest';
import { DayOffSim } from '../src/sim/day-off';
import { RESCUE, hazardOf, seriousCause } from '../src/sim/day-off-rescue';
import type { DayOffRescueState, RescueStage, RideOutcome } from '../src/sim/day-off-rescue';
import { EVAC, VITALITY } from '../src/sim/evacuation';
import { footRoute } from '../src/sim/foot-route';
import { dist, normalize, pointInPolygon, sub } from '../src/sim/geometry';
import type { Vec } from '../src/sim/geometry';
import { leadGroundBlock } from '../src/sim/lead-response';
import { TUNING } from '../src/sim/mission';
import type { HitKind } from '../src/sim/obstacles';
import { NODES, WORLD, ZONES, zoneAt } from '../src/sim/resort';
import { RIDE_RULES } from '../src/sim/riding';
import { DIG, PROBE } from '../src/sim/search';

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
    const patient = s.patient ? { ...s.patient.pos } : null;
    const lead = { ...s.player.pos };
    each?.(r);
    sim.step(DT);
    trace.tomas = Math.max(trace.tomas, dist(tomas, s.tomas.pos));
    if (patient && s.patient) trace.patient = Math.max(trace.patient, dist(patient, s.patient.pos));
    trace.lead = Math.max(trace.lead, dist(lead, s.player.pos));
    if (trace.stages[trace.stages.length - 1] !== r.stage) trace.stages.push(r.stage);
  }
  return trace;
}

const handedOff = (r: DayOffRescueState): boolean => r.stage === 'handed-off';
const holding = (r: DayOffRescueState): boolean => r.travel === 'holding';
const sledding = (r: DayOffRescueState): boolean => r.stage === 'transport' && r.travel === 'snowmobile';

/** Dense debris over the whole mountain: every trail is buried, and no patrol route is open. */
const EVERYWHERE = [{ x: 0, y: 0 }, { x: WORLD.width, y: 0 }, { x: WORLD.width, y: WORLD.height }, { x: 0, y: WORLD.height }];
const box = (c: Vec, half: number): Vec[] => [{ x: c.x - half, y: c.y - half }, { x: c.x + half, y: c.y - half }, { x: c.x + half, y: c.y + half }, { x: c.x - half, y: c.y + half }];
const bury = (sim: DayOffSim, polygon: Vec[]): void => {
  sim.state.debris.push({ zoneId: 'north-bowl', kind: 'natural', polygon, coverage: 1 });
};
const tomasSaid = (sim: DayOffSim, text: string): boolean => sim.state.radio.some((m) => m.from === 'Tomas' && m.text.includes(text));
/** Ground open to crew on a day off with nothing shut but the out-of-bounds gully. */
const inBounds = (p: Vec): boolean => zoneAt(p)?.kind !== 'boundary';
/** Beyond Hourglass Gully: no patrol route goes there, and the straight way from the nearest one is out of bounds. */
const FAR_SIDE = { x: 200, y: 1450 };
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
      if (now.stage === 'extricating' || now.stage === 'stabilizing' || now.stage === 'packaging') {
        // He is with the Lead, and the Lead has not been moved.
        expect(dist(s.tomas.pos, r.at)).toBeLessThanOrEqual(RESCUE.reach + 0.5);
        expect(dist(s.patient!.pos, r.at)).toBe(0);
      }
      if (now.stage !== 'transport' && now.stage !== 'handed-off' && now.stage !== 'hauling') expect(s.patient!.carrier).toBe('snow');
    });

    expect(trace.stages).toEqual(['responding', 'approach', 'extricating', 'stabilizing', 'packaging', 'hauling', 'transport', 'handed-off']);
    // Nobody is ever put anywhere: the longest step anyone takes is their speed for one tick.
    expect(trace.tomas).toBeLessThanOrEqual(RESCUE.rideSpeed * DT + 1e-6);
    expect(trace.patient).toBeLessThanOrEqual(RESCUE.sledSpeed * DT + 1e-6);
    expect(trace.lead).toBeLessThanOrEqual(RESCUE.sledSpeed * DT + 1e-6);

    const t = r.times;
    expect(t.rolledAt! < t.parkedAt! && t.parkedAt! < t.arrivedAt! && t.arrivedAt! < t.dugOutAt! && t.dugOutAt! < t.stabilizedAt!).toBe(true);
    expect(t.stabilizedAt! < t.packagedAt! && t.packagedAt! < t.hitchedAt! && t.hitchedAt! < t.deliveredAt!).toBe(true);
    expect(t.dugOutAt! - t.arrivedAt!).toBeCloseTo(1 / DIG.tomasPerSecond, 0);
    expect(t.stabilizedAt! - t.dugOutAt!).toBeCloseTo(TUNING.stabilizeSteps * TUNING.stabilizeStepSeconds, 0);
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
      'At the tree well',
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

describe('when the way is shut', () => {
  it('takes the patrol routes that are open, round a trail that is not', () => {
    const plain = new DayOffSim();
    fallAt(plain, OPEN_SNOW);
    bark(plain);
    run(plain, sledding);
    const usual = plain.state.tomas.path.map((p) => ({ ...p }));
    const shut = usual.find((p) => dist(p, { x: 1950, y: 3300 }) < 1) as Vec;
    expect(shut).toBeDefined();
    run(plain, never);

    const sim = new DayOffSim();
    const r = fallAt(sim, OPEN_SNOW);
    bark(sim);
    run(sim, sledding);
    bury(sim, box(shut, 40));
    const s = sim.state;
    sim.step(DT);
    const trace = run(sim, never, 600, () => {
      expect(pointInPolygon(s.tomas.pos, box(shut, 40))).toBe(false);
      expect(s.tomas.path.some((p) => pointInPolygon(p, box(shut, 40)))).toBe(false);
    });
    expect(trace.stages).toEqual(['transport', 'handed-off']);
    expect(s.phase).toBe('debrief');
    expect(r.distance.hauled).toBe(plain.day.rescue!.distance.hauled);
    expect(r.distance.sledded).toBeGreaterThan(plain.day.rescue!.distance.sledded + 1000);
    expect(trace.tomas).toBeLessThanOrEqual(RESCUE.sledSpeed * DT + 1e-6);
  });

  it('rides as near as the open roads go when the trail to the Lead is buried, and walks the rest', () => {
    const sim = new DayOffSim();
    const r = fallAt(sim, OPEN_SNOW);
    const slide = box({ x: 1290, y: 1700 }, 70);
    bury(sim, slide);
    bark(sim);
    const s = sim.state;
    expect(s.tomas.path.some((p) => pointInPolygon(p, slide))).toBe(false);
    const trace = run(sim, never, 600, (now) => {
      if (now.travel === 'snowmobile') expect(pointInPolygon(s.tomas.pos, slide)).toBe(false);
    });
    expect(trace.stages).toEqual(['responding', 'approach', 'stabilizing', 'packaging', 'hauling', 'transport', 'handed-off']);
    expect(r.distance.ridden).toBeGreaterThan(1000);
    expect(r.distance.walked).toBeGreaterThan(500);
    expect(Math.abs(r.distance.hauled - r.distance.walked)).toBeLessThan(10);
    expect(r.authorized).toEqual([]);
    expect(s.phase).toBe('debrief');
  });

  it('walks in and pulls the sled out by hand when every patrol route is shut, without waiting for one', () => {
    const sim = new DayOffSim();
    const r = fallAt(sim, OPEN_SNOW);
    bury(sim, EVERYWHERE);
    bark(sim);
    const s = sim.state;
    expect(r.stage).toBe('approach');
    expect(r.parked).toMatchObject({ name: 'Summit Station' });
    expect(tomasSaid(sim, 'No open patrol route gets me nearer than Summit Station')).toBe(true);
    let stopped = 0;
    const trace = run(sim, never, 900, (now) => {
      if (now.travel === 'holding') stopped++;
    });
    expect(trace.stages).toEqual(['approach', 'stabilizing', 'packaging', 'hauling', 'handed-off']);
    expect(stopped).toBe(0);
    // He does not pull a loaded sled back up to a snowmobile that can go nowhere.
    expect(tomasSaid(sim, 'No patrol route is open from the snowmobile at Summit Station')).toBe(true);
    expect(tomasSaid(sim, 'pulling the Lead down across the snow by hand')).toBe(true);
    expect(r.parked).toBeNull();
    expect(r.distance.ridden).toBe(0);
    expect(r.distance.sledded).toBe(0);
    expect(r.distance.walked).toBeGreaterThan(1000);
    expect(r.distance.hauled).toBeGreaterThan(2000);
    expect(trace.tomas).toBeLessThanOrEqual(RESCUE.footSpeed * DT + 1e-6);
    expect(trace.patient).toBeLessThanOrEqual(RESCUE.haulSpeed * DT + 1e-6);
    expect(s.phase).toBe('debrief');
    expect(dist(s.tomas.pos, NODES.aid)).toBeLessThanOrEqual(EVAC.deliverRange);
    expect(s.patient!.carrier).toBe('delivered');
  });

  it('walks from his post when no road goes nearer, and goes back to the snowmobile he left there', () => {
    // Just along the ridge from Summit Station: the nearest road is the spur to the Ridge Cannon, which ends in rock.
    const sim = new DayOffSim();
    const r = fallAt(sim, { x: 2040, y: 830 });
    bark(sim);
    const s = sim.state;
    expect(r.parked).toMatchObject({ pos: NODES.summit });
    const trace = run(sim, never, 600);
    expect(trace.stages).toEqual(['approach', 'stabilizing', 'packaging', 'hauling', 'transport', 'handed-off']);
    expect(r.distance.ridden).toBe(0);
    expect(r.distance.walked).toBeGreaterThan(150);
    expect(Math.abs(r.distance.hauled - r.distance.walked)).toBeLessThan(10);
    expect(r.distance.sledded).toBeGreaterThan(3000);
    expect(s.phase).toBe('debrief');
  });

  it('leaves the snowmobile and goes on by hand when the routes shut under him on the way down', () => {
    const sim = new DayOffSim();
    const r = fallAt(sim, OPEN_SNOW);
    bark(sim);
    run(sim, (now) => sledding(now) && now.distance.sledded > 800);
    bury(sim, EVERYWHERE);
    const s = sim.state;
    const left = { ...s.tomas.pos };
    const trace = run(sim, never, 900);
    expect(trace.stages).toEqual(['transport', 'hauling', 'handed-off']);
    expect(tomasSaid(sim, 'Leaving the snowmobile and taking the sled on by hand')).toBe(true);
    expect(r.distance.sledded).toBeLessThan(820);
    expect(r.distance.hauled).toBeGreaterThan(dist(left, NODES.aid) - EVAC.deliverRange);
    expect(trace.patient).toBeLessThanOrEqual(RESCUE.sledSpeed * DT + 1e-6);
    expect(s.phase).toBe('debrief');
    expect(s.patient!.carrier).toBe('delivered');
  });

  it('finds a longer way round over open ground when the straight way is out of bounds', () => {
    const sim = new DayOffSim();
    const r = fallAt(sim, FAR_SIDE);
    bark(sim);
    const s = sim.state;
    run(sim, holding);
    expect(r).toMatchObject({ stage: 'approach', travel: 'holding', block: 'closure' });
    expect(r.prompt).toContain('Tomas has no way on');
    expect(tomasSaid(sim, 'Moxie, show me a way round')).toBe(true);
    const stoppedAt = s.clock.shift;
    run(sim, (now) => now.travel !== 'holding');
    expect(s.clock.shift - stoppedAt).toBeCloseTo(RESCUE.holdSeconds, 0);
    expect(tomasSaid(sim, 'I have a longer way round on foot')).toBe(true);
    const trace = run(sim, never, 900, () => {
      expect(zoneAt(s.tomas.pos)?.kind).not.toBe('boundary');
      expect(zoneAt(s.patient!.pos)?.kind).not.toBe('boundary');
    });
    expect(trace.stages).toEqual(['approach', 'stabilizing', 'packaging', 'hauling', 'transport', 'handed-off']);
    expect(r.authorized).toEqual([]);
    expect(r.guided).toBe(0);
    expect(r.distance.walked).toBeGreaterThan(1200);
    expect(trace.tomas).toBeLessThanOrEqual(RESCUE.rideSpeed * DT + 1e-6);
    expect(s.phase).toBe('debrief');
  });

  it('follows Moxie’s bark a leg at a time while he is stopped: not from out of earshot, and not onto closed ground', () => {
    const sim = new DayOffSim();
    const r = fallAt(sim, FAR_SIDE);
    bark(sim);
    const s = sim.state;
    run(sim, holding);
    const tomas = { ...s.tomas.pos };

    // Beside the Lead she is too far off for him to hear.
    expect(dist(s.moxie.pos, tomas)).toBeGreaterThan(RESCUE.earshot);
    sim.drainEvents();
    bark(sim);
    expect(r.guide).toBeNull();
    expect(sim.drainEvents().some((e) => e.kind === 'toast' && e.text.includes('Tomas cannot hear Moxie'))).toBe(true);

    // In the gully between them she is in earshot and out of bounds: he will not follow her there.
    const gully = { x: tomas.x - 120, y: tomas.y };
    expect(zoneAt(gully)?.kind).toBe('boundary');
    s.moxie.pos = { ...gully };
    bark(sim);
    expect(r.guide).toBeNull();
    expect(sim.drainEvents().some((e) => e.kind === 'toast' && e.text.includes('cannot follow Moxie onto that ground'))).toBe(true);

    // On open ground up the rope line she shows him the first leg of the way round.
    const way = footRoute(tomas, FAR_SIDE, RESCUE.reach, inBounds) as { pos: Vec }[];
    const lead = way[6].pos;
    expect(leadGroundBlock(lead, inBounds)).toBeNull();
    expect(dist(lead, tomas)).toBeGreaterThan(150);
    s.moxie.pos = { ...lead };
    bark(sim);
    expect(r.guide).toEqual(lead);
    expect(r.guided).toBe(1);
    expect(tomasSaid(sim, 'I hear you, Moxie')).toBe(true);
    const trace = run(sim, (now) => now.guide === null, 30);
    expect(r.guide).toBeNull();
    expect(dist(s.tomas.pos, lead)).toBeLessThanOrEqual(RESCUE.guideRange + 0.5);
    expect(trace.tomas).toBeLessThanOrEqual(RESCUE.footSpeed * DT + 1e-6);
    expect(tomasSaid(sim, 'I have a longer way round on foot')).toBe(false);

    // A bark while he has a way of his own changes nothing.
    run(sim, (now) => now.travel === 'foot' && now.stage === 'approach', 30);
    bark(sim);
    expect(r.guided).toBe(1);
    run(sim, never, 900);
    expect(s.phase).toBe('debrief');
    expect(s.patient!.carrier).toBe('delivered');
  });

  it('is cleared across the one closed sector the Lead is in, by name and on the radio, and across nothing else', () => {
    const sim = new DayOffSim();
    const at = { x: 2560, y: 2800 };
    expect(zoneAt(at)?.id).toBe('spruce-glades');
    const r = fallAt(sim, at);
    const s = sim.state;
    // Everything that can be shut is shut. Only the sector the Lead is lying in is any use to him.
    for (const id of ['spruce-glades', 'north-bowl', 'kestrel-chutes'] as const) s.zones[id].status = 'closed';
    bark(sim);
    const stood = new Set<string>();
    const trace = run(sim, never, 900, (now) => {
      const zone = zoneAt(s.tomas.pos);
      if (zone) stood.add(zone.id);
      // Not a step into the closure before Dispatch has said so.
      if (zone?.id === 'spruce-glades') expect(now.authorized).toEqual(['spruce-glades']);
    });
    expect(trace.stages).toEqual(['responding', 'approach', 'stabilizing', 'packaging', 'hauling', 'transport', 'handed-off']);
    expect(r.authorized).toEqual(['spruce-glades']);
    expect([...stood]).toEqual(['spruce-glades']);
    const cleared = s.radio.filter((m) => m.from === 'Dispatch' && m.text.includes('You are cleared across'));
    expect(cleared.map((m) => m.text)).toEqual(['Tomas, no open ground gets you to the Lead. You are cleared across Spruce Glades on foot, for this rescue and nothing else. Spruce Glades stays closed to everyone but you. Exposure logged.']);
    expect(tomasSaid(sim, 'Copy, cleared across Spruce Glades on foot')).toBe(true);
    expect(s.timeline.filter((e) => e.tag === 'crew' && e.text.includes('Dispatch cleared him across Spruce Glades on foot, for this rescue only'))).toHaveLength(1);
    // The closure itself is untouched, and the snowmobile never went in: it rode the roads round it both ways.
    expect(s.zones['spruce-glades'].status).toBe('closed');
    expect(Math.abs(r.distance.hauled - r.distance.walked)).toBeLessThan(30);
    expect(s.phase).toBe('debrief');
    expect(s.patient!.carrier).toBe('delivered');
  });

  it('is never cleared onto a slope that is still sliding: he waits at its edge until it has stopped', () => {
    const sim = new DayOffSim();
    const at = { x: 2560, y: 2800 };
    const r = fallAt(sim, at);
    const s = sim.state;
    s.zones['spruce-glades'].status = 'closed';
    // Keep this test release running long enough for Tomas to reach its rope.
    s.slides.push({ id: 9002, zoneId: 'spruce-glades', kind: 'natural', progress: 0.2, duration: 300 });
    bark(sim);
    run(sim, never, 90, (now) => {
      expect(zoneAt(s.tomas.pos)?.id).not.toBe('spruce-glades');
      expect(now.authorized).toEqual([]);
    });
    expect(r).toMatchObject({ stage: 'approach', travel: 'holding', block: 'closure' });
    expect(s.radio.some((m) => m.text.includes('You are cleared across'))).toBe(false);
    // He has come as near as the roads go, and is standing at the rope.
    expect(dist(s.tomas.pos, at)).toBeLessThan(600);
    expect(tomasSaid(sim, 'that I am allowed to take')).toBe(true);
    s.slides = [];
    run(sim, never, 900);
    expect(r.authorized).toEqual(['spruce-glades']);
    expect(s.phase).toBe('debrief');
  });

  it('ends at the Base Aid Station from a fall anywhere on the mountain', () => {
    let falls = 0;
    for (let y = 600; y < 4400; y += 230) {
      for (let x = 200; x < 3500; x += 230) {
        const at = { x, y };
        if (leadGroundBlock(at, inBounds)) continue;
        const sim = new DayOffSim();
        sim.state.player.pos = { ...at };
        sim.state.moxie.pos = { x: at.x - 10, y: at.y + 10 };
        if (!sim.reportHazard({ kind: 'boulder', impact: 100 }).ok) continue;
        falls++;
        bark(sim);
        const trace = run(sim, never, 900);
        const where = `fall at ${x},${y}: ${sim.day.rescue!.status}`;
        expect(sim.state.phase, where).toBe('debrief');
        expect(sim.state.patient!.carrier, where).toBe('delivered');
        expect(dist(sim.state.tomas.pos, NODES.aid), where).toBeLessThanOrEqual(EVAC.deliverRange);
        expect(trace.tomas, where).toBeLessThanOrEqual(RESCUE.rideSpeed * DT + 1e-6);
        expect(trace.patient, where).toBeLessThanOrEqual(RESCUE.sledSpeed * DT + 1e-6);
      }
    }
    expect(falls).toBeGreaterThan(150);
  }, 120_000);
});

describe('a slide that takes the Lead', () => {
  const LAST_SEEN = { x: 1200, y: 900 };
  const UNDER = { x: 1190, y: 1400 };
  const BOWL = ZONES['north-bowl'];

  /** The slide's own side of it, which is somebody else's to model: the slope releases, shuts, and leaves its debris. */
  function release(sim: DayOffSim): void {
    const s = sim.state;
    s.slides.push({ id: 9001, zoneId: 'north-bowl', kind: 'natural', progress: 0, duration: TUNING.slideSeconds });
    s.debris.push({ zoneId: 'north-bowl', kind: 'natural', polygon: BOWL.debrisPolygon, coverage: 1 });
    s.zones['north-bowl'].status = 'closed';
    s.zones['north-bowl'].released = 'natural';
  }

  /** Caught where they were last seen, carried down a step at a time for as long as the slide runs, and left under the debris. */
  function slide(sim: DayOffSim): DayOffRescueState {
    const s = sim.state;
    s.player.pos = { ...LAST_SEEN };
    s.moxie.pos = { x: LAST_SEEN.x + 40, y: LAST_SEEN.y - 30 };
    release(sim);
    expect(sim.reportCaught('north-bowl')).toEqual({ ok: true });
    const ticks = TUNING.slideSeconds / DT;
    for (let i = 1; i <= ticks; i++) {
      s.player.pos = { x: LAST_SEEN.x + ((UNDER.x - LAST_SEEN.x) * i) / ticks, y: LAST_SEEN.y + ((UNDER.y - LAST_SEEN.y) * i) / ticks };
      sim.step(DT);
    }
    s.slides = [];
    expect(sim.reportBuried()).toEqual({ ok: true });
    return rescueOf(sim);
  }

  /** Moxie, played: nose down to where the scent is strongest, then dig there until she alerts. */
  function find(sim: DayOffSim): Vec {
    const s = sim.state;
    const alertPoint = sim.debugReveal().alertPoint as Vec;
    runMoxieTo(sim, alertPoint, 20);
    for (let i = 0; i < 2 / DT && s.control.moxie.speed > 1; i++) sim.step(DT);
    sim.setDogInput({ x: 0, y: 0, focus: true });
    sim.step(DT);
    expect(s.control.moxie.clue).toBeGreaterThan(0.58);
    expect(s.control.moxie.interaction).toBe('Strong scent here • Investigate');
    sim.setDogInput({ x: 0, y: 0, investigate: true });
    for (let i = 0; i < 2 / DT && s.people[0].status === 'unlocated'; i++) sim.step(DT);
    sim.setDogInput({ x: 0, y: 0 });
    return alertPoint;
  }

  it('needs a slide to have run, takes the Lead whoever is being played, and never on a lift or twice', () => {
    expect(pointInPolygon(UNDER, BOWL.debrisPolygon)).toBe(true);
    const sim = new DayOffSim();
    sim.state.player.pos = { ...LAST_SEEN };
    expect(sim.reportCaught('north-bowl')).toEqual({ ok: false, reason: 'Nothing has slid in North Bowl' });
    expect(sim.reportBuried()).toEqual({ ok: false, reason: 'The Lead is not in a slide' });
    release(sim);
    // The player has Moxie and the Lead is standing waiting: the slide reaches them all the same.
    expect(sim.switchCharacter().ok).toBe(true);
    expect(sim.reportCaught('north-bowl')).toEqual({ ok: true });
    expect(sim.day.rescue).toMatchObject({ stage: 'caught', cause: 'avalanche', slideZone: 'north-bowl', at: LAST_SEEN });
    expect(sim.state.control.owner).toBe('moxie');
    expect(sim.reportCaught('north-bowl')).toEqual({ ok: false, reason: 'The Lead is already down' });
    expect(sim.reportHazard({ kind: 'tree', impact: 200 }).ok).toBe(false);

    const riding = new DayOffSim();
    release(riding);
    expect(riding.interact().ok).toBe(true);
    for (let i = 0; i < 5 / DT && riding.day.stage !== 'ascending'; i++) riding.step(DT);
    expect(riding.day.stage).toBe('ascending');
    expect(riding.reportCaught('north-bowl')).toEqual({ ok: false, reason: 'The Lead is on a lift' });
  });

  it('stops the day round the Lead with nobody on the snow to see, and leaves the slide to carry them', () => {
    const sim = new DayOffSim();
    const s = sim.state;
    s.player.pos = { ...LAST_SEEN };
    release(sim);
    expect(sim.reportCaught('north-bowl')).toEqual({ ok: true });
    const r = rescueOf(sim);
    expect(r.summary).toBe('The Lead was caught and buried in a slide in North Bowl');
    expect(s.control.owner).toBe('moxie');
    expect(s.control.leadStatus).toBe('The Lead is in the slide');
    expect(sim.switchCharacter().ok).toBe(false);
    expect(sim.checkFinishDay()).not.toBeNull();
    // Caught, they are the slide's to move: nothing here holds them still or sends anyone yet.
    for (let i = 0; i < 3 * RESCUE.overdueSeconds / DT; i++) sim.step(DT);
    expect(r.stage).toBe('caught');
    expect(r.alarm).toBeNull();
    expect(s.player.pos).toEqual(LAST_SEEN);
    expect(s.people).toHaveLength(0);
    s.player.pos = { ...UNDER };
    expect(sim.reportBuried()).toEqual({ ok: true });
    expect(r.stage).toBe('buried');
    expect(s.patient).toBeNull();
    expect(s.people).toEqual([expect.objectContaining({ status: 'unlocated', name: null, pos: null })]);
    expect(s.control.leadStatus).toBe('The Lead is buried');
    expect(r.prompt).toContain('Search the debris');
    // Nothing a view reads says where they are: the rescue still points at where they were last seen.
    expect(r.at).toEqual(LAST_SEEN);
    expect(sim.debugReveal().buried).toEqual(UNDER);
    expect(pointInPolygon(sim.debugReveal().alertPoint as Vec, BOWL.debrisPolygon)).toBe(true);
    // A bark is not an indication here: there is nobody to bark beside.
    bark(sim);
    expect(r.alarm).toBeNull();
  });

  it('is found by Moxie working the scent, probed and dug out by Tomas, and brought down like any other patient', () => {
    const sim = new DayOffSim();
    const r = slide(sim);
    const s = sim.state;
    expect(r.stage).toBe('buried');

    // Where the Lead was last seen there is nothing to smell; on the debris, over them, there is.
    sim.setDogInput({ x: 0, y: 0, focus: true });
    sim.step(DT);
    expect(s.control.moxie.clue).toBe(0);
    const mark = find(sim);
    expect(s.people[0]).toMatchObject({ status: 'located', locatedBy: 'moxie' });
    expect(s.search.markers.filter((m) => m.kind === 'alert').map((m) => m.center)).toEqual([mark]);
    expect(r.located).toBe(true);
    expect(r.alarm).toMatchObject({ by: 'moxie' });
    expect(r.at).toEqual(mark);
    expect(r.stage).toBe('responding');
    expect(s.radio.some((m) => m.from === 'Dispatch' && m.text.includes('Moxie has alerted on the North Bowl debris'))).toBe(true);
    // Having alerted, there is nothing left for her to find.
    sim.setDogInput({ x: 0, y: 0, focus: true });
    sim.step(DT);
    expect(s.control.moxie.clue).toBe(0);
    sim.setDogInput({ x: 0, y: 0 });

    let digging = 0;
    const trace = run(sim, never, 900, (now) => {
      if (now.stage === 'probing' || now.stage === 'digging') expect(s.patient).toBeNull();
      if (now.stage === 'digging') {
        digging++;
        expect(dist(s.tomas.pos, UNDER)).toBeLessThanOrEqual(PROBE.strike + 0.5);
      }
      if (s.patient && now.stage !== 'hauling' && now.stage !== 'transport' && now.stage !== 'handed-off') expect(s.patient.pos).toEqual(UNDER);
    });
    expect(trace.stages).toEqual(['responding', 'approach', 'probing', 'digging', 'stabilizing', 'packaging', 'hauling', 'transport', 'handed-off']);
    expect(s.search.markers.filter((m) => m.kind === 'strike')).toHaveLength(1);
    // Moxie stayed on her alert, digging too: both rates, for the whole of it.
    expect(digging * DT).toBeCloseTo(1 / (DIG.tomasPerSecond + DIG.moxiePerSecond), 0);
    const t = r.times;
    expect(t.dugOutAt! > t.arrivedAt! && t.stabilizedAt! > t.dugOutAt!).toBe(true);
    // The clock ran on them all the time they were under the snow.
    expect(s.facts.vitalityAtExcavation).toBeCloseTo(100 - VITALITY.buriedPerSecond * (t.dugOutAt! - r.downAt), 0);
    expect(s.people[0]).toMatchObject({ excavated: true, name: 'The Lead' });
    // He walked the shut, spent slope without being cleared across it, and nobody was put anywhere.
    expect(r.authorized).toEqual([]);
    expect(r.distance.walked).toBeGreaterThan(100);
    expect(trace.tomas).toBeLessThanOrEqual(RESCUE.rideSpeed * DT + 1e-6);
    expect(trace.patient).toBeLessThanOrEqual(RESCUE.sledSpeed * DT + 1e-6);
    expect(s.phase).toBe('debrief');
    expect(s.patient).toMatchObject({ name: 'The Lead', carrier: 'delivered', stabilized: true });
    expect(dist(s.tomas.pos, NODES.aid)).toBeLessThanOrEqual(EVAC.deliverRange);
    expect(sim.day.endReason).toContain('caught and buried in a slide in North Bowl');
  });

  it('is still found with no alert: Tomas goes to where they were last seen and probes down the debris, slowly, digging alone', () => {
    const sim = new DayOffSim();
    const r = slide(sim);
    const s = sim.state;
    s.moxie.pos = { ...NODES.plaza };
    run(sim, (now) => now.alarm !== null, RESCUE.overdueSeconds + 2);
    expect(r.alarm).toMatchObject({ by: 'overdue' });
    expect(r.at).toEqual(LAST_SEEN);
    let probing = 0;
    let digging = 0;
    const trace = run(sim, never, 900, (now) => {
      if (now.stage === 'probing') probing++;
      if (now.stage === 'digging') digging++;
    });
    expect(trace.stages).toEqual(['responding', 'approach', 'probing', 'digging', 'stabilizing', 'packaging', 'hauling', 'transport', 'handed-off']);
    expect(probing * DT).toBeGreaterThan((dist(LAST_SEEN, UNDER) - RESCUE.reach - PROBE.strike) / RESCUE.probeSpeed);
    expect(digging * DT).toBeCloseTo(1 / DIG.tomasPerSecond, 0);
    expect(r.located).toBe(false);
    expect(s.people[0]).toMatchObject({ excavated: true, locatedBy: null });
    expect(r.at).toEqual(UNDER);
    expect(tomasSaid(sim, 'No mark to work from')).toBe(true);
    expect(s.phase).toBe('debrief');
    expect(s.patient!.carrier).toBe('delivered');
  });

  it('keeps Tomas off the slope until the slide on it has stopped', () => {
    const sim = new DayOffSim();
    const s = sim.state;
    s.player.pos = { ...LAST_SEEN };
    s.moxie.pos = { ...NODES.plaza };
    release(sim);
    s.slides[0].duration = 300;
    expect(sim.reportCaught('north-bowl')).toEqual({ ok: true });
    s.player.pos = { ...UNDER };
    expect(sim.reportBuried()).toEqual({ ok: true });
    const r = rescueOf(sim);
    // Still running: he is sent, and comes as far as its edge.
    run(sim, never, RESCUE.overdueSeconds + 60, (now) => {
      expect(zoneAt(s.tomas.pos)?.id).not.toBe('north-bowl');
      expect(now.authorized).toEqual([]);
    });
    expect(r).toMatchObject({ stage: 'approach', travel: 'holding', block: 'closure' });
    s.slides = [];
    run(sim, (now) => now.stage === 'probing', 120);
    expect(zoneAt(s.tomas.pos)?.id).toBe('north-bowl');
    // The spent slope is his to walk without a word from Dispatch: it is where the work is.
    expect(r.authorized).toEqual([]);
  });

  it('turns Tomas for Moxie’s mark when she alerts after he has set off', () => {
    const sim = new DayOffSim();
    const r = slide(sim);
    const s = sim.state;
    run(sim, (now) => now.stage === 'probing', RESCUE.overdueSeconds + 120);
    expect(r.alarm).toMatchObject({ by: 'overdue' });
    expect(dist(s.tomas.pos, LAST_SEEN)).toBeLessThanOrEqual(RESCUE.reach + 0.5);
    const mark = find(sim);
    expect(r.located).toBe(true);
    expect(r.alarm).toMatchObject({ by: 'overdue' });
    expect(r.at).toEqual(mark);
    expect(tomasSaid(sim, 'Copy Moxie’s alert')).toBe(true);
    const trace = run(sim, (now) => now.stage === 'digging', 300);
    expect(trace.stages.slice(-3)).toEqual(['approach', 'probing', 'digging']);
    expect(trace.tomas).toBeLessThanOrEqual(RESCUE.footSpeed * DT + 1e-6);
    expect(dist(s.tomas.pos, UNDER)).toBeLessThanOrEqual(PROBE.strike + 0.5);
    run(sim, never, 900);
    expect(s.phase).toBe('debrief');
  });
});
