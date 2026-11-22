import { describe, expect, it } from 'vitest';
import { clearAt, nearestObstacle, terrainAt } from '../src/sim/obstacles';
import { PLAYGROUND, PlaygroundSim, STATIONS } from '../src/sim/playground';
import { slopeAt } from '../src/sim/relief';
import { RIDE, resetRideTuning, rideTuned, tuneRide } from '../src/sim/riding';
import { PLAYGROUND_SEED, createScenario, scenarioKind } from '../src/sim/scenario';
import type { StationId } from '../src/sim/types';

const SURFACE: Record<StationId, string> = { groomed: 'groomed', turns: 'groomed', stop: 'groomed', powder: 'powder', deep: 'deep', wind: 'wind-packed', trees: 'powder', rocks: 'powder' };

function run(sim: PlaygroundSim, seconds: number, each?: () => void): void {
  for (let i = 0; i < seconds * 30; i++) {
    each?.();
    sim.step(1 / 30);
  }
}

describe('riding playground', () => {
  it('is its own kind of scenario', () => {
    expect(scenarioKind(PLAYGROUND_SEED)).toBe('playground');
    expect(scenarioKind('riding-playground-2')).toBe('playground');
    expect(createScenario(PLAYGROUND_SEED).name).toBe('Riding Playground');
  });

  it('starts ready to ride, with no briefing', () => {
    const sim = new PlaygroundSim(PLAYGROUND_SEED);
    expect(sim.state.phase).toBe('practice');
    expect(sim.state.player.ride).not.toBeNull();
    expect(sim.state.playground?.station).toBe('groomed');
  });

  it('has a station on every kind of snow, each on clear rideable ground', () => {
    const sim = new PlaygroundSim(PLAYGROUND_SEED);
    for (const st of STATIONS) {
      expect(sim.snow.surfaceAt(st.pos), st.id).toBe(SURFACE[st.id]);
      expect(clearAt(st.pos), st.id).toBe(true);
      expect(terrainAt(st.pos), st.id).not.toBe('impassable');
      expect(slopeAt(st.pos).pitch, st.id).toBeGreaterThan(0.1);
      expect(sim.goStation(st.id).ok).toBe(true);
      expect(sim.state.player.ride?.speed).toBe(0);
      expect(sim.state.player.ride?.surface).toBe(SURFACE[st.id]);
    }
  });

  it('times a run through the gates and counts the ones missed', () => {
    for (const kind of ['ski', 'board'] as const) {
      const sim = new PlaygroundSim(PLAYGROUND_SEED);
      sim.goStation('turns');
      sim.setGear(kind);
      const pg = sim.state.playground!;
      // Ride at each gate in turn: its middle, then the next.
      run(sim, 40, () => {
        const next = pg.gates.find((g) => g.state === 'ahead');
        const p = sim.state.player.pos;
        const aim = next ? { x: (next.left.x + next.right.x) / 2, y: (next.left.y + next.right.y) / 2 + 30 } : { x: p.x, y: p.y };
        const d = Math.hypot(aim.x - p.x, aim.y - p.y) || 1;
        sim.setMoveInput(next ? { x: (aim.x - p.x) / d, y: (aim.y - p.y) / d } : { x: 0, y: 0 });
        sim.setBrake(!next);
      });
      expect(pg.course.state, kind).toBe('done');
      expect(pg.course.cleared, kind).toBe(PLAYGROUND.gates);
      expect(pg.course.missed, kind).toBe(0);
      expect(pg.course.best, kind).toBeCloseTo(pg.course.time, 5);
      expect(pg.course.time, kind).toBeGreaterThan(5);
    }
  });

  it('counts a gate ridden round as missed', () => {
    const sim = new PlaygroundSim(PLAYGROUND_SEED);
    sim.goStation('turns');
    const pg = sim.state.playground!;
    // Straight down the middle of the run: every gate is off to one side.
    run(sim, 30, () => sim.setMoveInput(pg.course.state === 'done' ? { x: 0, y: 0 } : { x: 0.26, y: 0.97 }));
    expect(pg.course.state).toBe('done');
    expect(pg.course.missed).toBeGreaterThan(0);
    expect(pg.course.best).toBeNull();
  });

  it('measures a stop past the line, and a board takes longer than skis', () => {
    const distance = {} as Record<'ski' | 'board', number>;
    for (const kind of ['ski', 'board'] as const) {
      const sim = new PlaygroundSim(PLAYGROUND_SEED);
      sim.goStation('stop');
      sim.setGear(kind);
      const pg = sim.state.playground!;
      run(sim, 20, () => {
        const over = pg.stop.state !== 'ready';
        sim.setMoveInput(over ? { x: 0, y: 0 } : { x: 0.3, y: 0.95 });
        sim.setBrake(over);
      });
      expect(pg.stop.state, kind).toBe('stopped');
      expect(pg.stop.from, kind).toBeGreaterThan(PLAYGROUND.measureFrom);
      expect(pg.stop.distance, kind).toBeGreaterThan(3);
      expect(pg.readout.brakeDistance, kind).not.toBeNull();
      expect(pg.readout.topSpeed, kind).toBeGreaterThanOrEqual(pg.stop.from);
      distance[kind] = pg.stop.distance! / pg.stop.from;
    }
    expect(distance.board).toBeGreaterThan(distance.ski);
  });

  it('reads out the turn being made and the time to speed', () => {
    const sim = new PlaygroundSim(PLAYGROUND_SEED);
    sim.goStation('groomed');
    const pg = sim.state.playground!;
    run(sim, 3, () => sim.setMoveInput({ x: 0.3, y: 0.95 }));
    expect(pg.readout.toSpeed).toBeGreaterThan(0.3);
    run(sim, 1.2, () => sim.setMoveInput({ x: 1, y: 0.2 }));
    expect(pg.readout.tightest).toBeGreaterThan(10);
    expect(pg.readout.tightest).toBeLessThan(200);
  });

  it('setting down at a station clears the last run', () => {
    const sim = new PlaygroundSim(PLAYGROUND_SEED);
    run(sim, 4, () => sim.setMoveInput({ x: 0.3, y: 0.95 }));
    expect(sim.state.playground!.readout.topSpeed).toBeGreaterThan(40);
    sim.goStation('trees');
    expect(sim.state.playground!.readout.topSpeed).toBe(0);
    expect(sim.state.player.ride?.speed).toBe(0);
    expect(Math.hypot(sim.state.moxie.pos.x - sim.state.player.pos.x, sim.state.moxie.pos.y - sim.state.player.pos.y)).toBeLessThan(80);
  });

  it('keeps Moxie with the rider down the hill', () => {
    const sim = new PlaygroundSim(PLAYGROUND_SEED);
    run(sim, 12, () => sim.setMoveInput({ x: 0.3, y: 0.95 }));
    run(sim, 4, () => {
      sim.setMoveInput({ x: 0, y: 0 });
      sim.setBrake(true);
    });
    const m = sim.state.moxie.pos;
    const p = sim.state.player.pos;
    expect(Math.hypot(m.x - p.x, m.y - p.y)).toBeLessThan(120);
  });

  it('Moxie goes round the trees the rider weaves through, and slows to a stop beside them', () => {
    const sim = new PlaygroundSim(PLAYGROUND_SEED);
    sim.goStation('trees');
    let inTrunk = 0;
    let fastest = 0;
    let before = { ...sim.state.moxie.pos };
    const target = { x: 2420, y: 3180 };
    sim.setMoveTarget(target);
    run(sim, 14, () => {
      const m = sim.state.moxie.pos;
      if (nearestObstacle(m, 0)) inTrunk++;
      fastest = Math.max(fastest, Math.hypot(m.x - before.x, m.y - before.y) * 30);
      before = { ...m };
    });
    expect(inTrunk).toBe(0);
    expect(fastest).toBeGreaterThan(40);
    // Stopped with the rider, not still running and not snapped onto them.
    const m = sim.state.moxie;
    const p = sim.state.player.pos;
    expect(sim.state.player.ride?.speed).toBeLessThan(2);
    expect(m.moving).toBe(false);
    expect(Math.hypot(m.pos.x - p.x, m.pos.y - p.y)).toBeGreaterThan(8);
    expect(Math.hypot(m.pos.x - p.x, m.pos.y - p.y)).toBeLessThan(90);
  });

  it('puts guests on the hill only when asked', () => {
    const sim = new PlaygroundSim(PLAYGROUND_SEED);
    const before = sim.state.guests.map((g) => ({ ...g.pos }));
    run(sim, 6);
    expect(sim.state.guests.every((g, i) => g.pos.x === before[i].x && g.pos.y === before[i].y)).toBe(true);
    sim.setTraffic(true);
    run(sim, 30);
    expect(sim.state.guests.some((g, i) => g.pos.x !== before[i].x || g.pos.y !== before[i].y)).toBe(true);
  });

  it('is deterministic', () => {
    const ride = (): string => {
      const sim = new PlaygroundSim(PLAYGROUND_SEED);
      sim.goStation('trees');
      run(sim, 8, () => sim.setMoveInput({ x: Math.sin(sim.state.clock.shift * 2) * 0.7, y: 0.8 }));
      return JSON.stringify([sim.state.player.pos, sim.state.player.ride?.speed, sim.state.moxie.pos]);
    };
    expect(ride()).toBe(ride());
  });

  it('tunes one number at a time, within limits, and puts the table back', () => {
    resetRideTuning();
    const shipped = RIDE.board.radius;
    expect(rideTuned()).toBe(false);
    expect(tuneRide('board', 'radius', 1)).toBeGreaterThan(shipped);
    expect(RIDE.ski.radius).toBeLessThan(shipped);
    expect(rideTuned()).toBe(true);
    for (let i = 0; i < 100; i++) tuneRide('board', 'radius', -1);
    expect(RIDE.board.radius).toBe(8);
    resetRideTuning();
    expect(RIDE.board.radius).toBe(shipped);
    expect(rideTuned()).toBe(false);
  });

  it('a tuned number changes the ride', () => {
    const top = (): number => {
      const sim = new PlaygroundSim(PLAYGROUND_SEED);
      run(sim, 6, () => sim.setMoveInput({ x: 0.3, y: 0.95 }));
      return sim.state.playground!.readout.topSpeed;
    };
    resetRideTuning();
    const before = top();
    for (let i = 0; i < 4; i++) tuneRide('ski', 'down', -1);
    const after = top();
    resetRideTuning();
    expect(after).toBeLessThan(before - 8);
  });
});
