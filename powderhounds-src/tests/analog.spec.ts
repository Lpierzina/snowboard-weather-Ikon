// A controller's motion: the carve axis, a brake held part of the way, a tuck, and a stick's push on foot. All of
// it goes through the rules the keys go through, and the keys ride exactly as they did.
import { describe, expect, it } from 'vitest';
import type { Vec } from '../src/sim/geometry';
import { dist } from '../src/sim/geometry';
import { MissionSim } from '../src/sim/mission';
import { PlaygroundSim } from '../src/sim/playground';
import { slopeAt } from '../src/sim/relief';
import type { RideInput, RideState } from '../src/sim/riding';
import { HIKE, RIDE, RIDE_RULES, brakeShare, carveLine, newRide, rideAccel, stepRide, tuckGain, walkShare } from '../src/sim/riding';
import { DEFAULT_SEED, PLAYGROUND_SEED, TOUR_SEED, createScenario } from '../src/sim/scenario';
import { SnowField, conditionsOf } from '../src/sim/snow';
import { briefing } from './shift';

/** Open snow on the tour's homeward run: a steady pitch falling down the map, with room to run. */
const OPEN: Vec = { x: 1975, y: 1000 };
const ZERO: Vec = { x: 0, y: 0 };
const KINDS = ['ski', 'board'] as const;

function field(): SnowField {
  const sc = createScenario(TOUR_SEED);
  return new SnowField(conditionsOf(sc, sc.weatherOpening.windKmh));
}

const keys = (x: number, y: number, brake = false): RideInput => ({ steer: { x, y }, brake, target: null, through: false, pace: 1 });
const pad = (carve: number | null, brake = 0, tuck = 0, pace = 1): RideInput => ({ steer: { x: 0, y: 0 }, carve, brake: brake > 0, brakeAmount: brake, tuck, target: null, through: false, pace });

function run(r: RideState, input: RideInput, seconds: number, snow: SnowField, dt = 1 / 60, each?: (r: RideState) => void): RideState {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) {
    stepRide(r, input, snow, dt);
    each?.(r);
  }
  return r;
}

/** A rider brought up to speed straight down the map with the axis barely off centre. */
function rolling(kind: 'ski' | 'board', snow: SnowField, seconds = 4): RideState {
  return run(newRide(kind, OPEN), pad(0.05), seconds, snow);
}

const copy = (r: RideState): RideState => structuredClone(r);

describe('the shapes a controller is read through', () => {
  it('centred, the carve axis points straight down the map; hard over, across it and still a little down', () => {
    expect(carveLine(0)).toEqual({ x: 0, y: 1 });
    for (const a of [-1, -0.4, 0.2, 1]) {
      const line = carveLine(a);
      expect(Math.hypot(line.x, line.y)).toBeCloseTo(1, 12);
      expect(Math.sign(line.x)).toBe(Math.sign(a));
      expect(line.y).toBeGreaterThan(0);
    }
    expect(carveLine(1).x).toBeGreaterThan(carveLine(0.5).x);
    expect(carveLine(5)).toEqual(carveLine(1));
    expect(carveLine(Number.NaN)).toEqual({ x: 0, y: 1 });
  });

  it('a held brake with no amount is the whole brake, and a trigger part way in is part of it', () => {
    expect(brakeShare(false, 1)).toBe(0);
    expect(brakeShare(true)).toBe(1);
    expect(brakeShare(true, 1)).toBe(1);
    expect(brakeShare(true, Number.NaN)).toBe(1);
    expect(brakeShare(true, 0)).toBe(0);
    let last = 0;
    for (const a of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      const share = brakeShare(true, a);
      expect(share).toBeGreaterThan(last);
      expect(share).toBeLessThan(a);
      last = share;
    }
  });

  it('on foot a key, a diagonal and a thumbstick on a phone are the whole pace; a stick part way is part of it', () => {
    expect(walkShare(0)).toBe(1);
    expect(walkShare(1)).toBe(1);
    expect(walkShare(Math.SQRT2)).toBe(1);
    expect(walkShare(Math.hypot(0.6 / 1, 0.8 / 1))).toBe(1);
    expect(walkShare(0.5)).toBe(0.5);
    expect(walkShare(0.05)).toBe(HIKE.creep);
  });
});

describe.each(KINDS)('keys on %s are untouched', (kind) => {
  it('a ride steered by direction is the same with the controller fields absent, empty or at rest', () => {
    const script: [number, number, boolean][] = [[0, 1, false], [1, 1, false], [-1, 0.2, false], [0, 0, false], [0.3, 0.95, false], [0, 0, true], [1, 0, false]];
    const plain = newRide(kind, OPEN);
    const empty = newRide(kind, OPEN);
    const full = newRide(kind, OPEN);
    const a = field();
    const b = field();
    const c = field();
    for (const [x, y, brake] of script) {
      run(plain, keys(x, y, brake), 1.5, a);
      run(empty, { ...keys(x, y, brake), carve: null, tuck: 0, brakeAmount: undefined }, 1.5, b);
      run(full, { ...keys(x, y, brake), brakeAmount: 1 }, 1.5, c);
    }
    expect(empty).toEqual(plain);
    expect(full).toEqual(plain);
  });

  it('a direction held outranks the carve axis', () => {
    const a = run(newRide(kind, OPEN), keys(0.3, 0.95), 3, field());
    const b = run(newRide(kind, OPEN), { ...keys(0.3, 0.95), carve: -1 }, 3, field());
    expect(b).toEqual(a);
  });

  it('below running speed a centred axis is what letting go of the keys is', () => {
    const snow = field();
    const slow = run(newRide(kind, OPEN), pad(0.3), 0.15, snow);
    expect(slow.speed).toBeGreaterThan(1);
    expect(slow.speed).toBeLessThan(RIDE_RULES.standBelow);
    const let_go = run(copy(slow), keys(0, 0), 3, field());
    const centred = run(copy(slow), pad(0), 3, field());
    expect(centred).toEqual(let_go);
    expect(centred.speed).toBe(0);
  });
});

describe.each(KINDS)('the carve axis on %s', (kind) => {
  it('centred at a standstill, the rider stands; a tuck does not start them either', () => {
    const snow = field();
    const r = run(newRide(kind, OPEN), pad(0), 3, snow);
    expect(r.odometer).toBe(0);
    run(r, pad(0, 0, 1), 3, snow);
    run(r, pad(null, 0, 1), 3, snow);
    expect(r.odometer).toBe(0);
    expect(r.tuck).toBe(0);
  });

  it('off centre it sets them going, and toward the side it is pushed', () => {
    const right = run(newRide(kind, OPEN), pad(0.8), 3, field());
    const left = run(newRide(kind, OPEN), pad(-0.8), 3, field());
    expect(right.pos.x - OPEN.x).toBeGreaterThan(20);
    expect(left.pos.x - OPEN.x).toBeLessThan(-20);
    expect(right.pos.y).toBeGreaterThan(OPEN.y);
    expect(left.pos.y).toBeGreaterThan(OPEN.y);
  });

  it('centred at speed the run goes on, straight down the map, so a turn can pass through the middle', () => {
    const snow = field();
    const r = rolling(kind, snow, 2.5);
    const before = r.speed;
    expect(before).toBeGreaterThan(RIDE_RULES.standBelow * 2);
    run(r, pad(0), 3, snow);
    expect(r.speed).toBeGreaterThan(before * 0.9);
    expect(r.heading).toBeCloseTo(Math.PI / 2, 2);
    expect(r.phase).not.toBe('brake');
  });

  it('a small push is a gentle turn and a full one a hard carve', () => {
    const turn = (carve: number): { lean: number; rate: number; x: number } => {
      const snow = field();
      const r = rolling(kind, snow, 2.5);
      const from = r.pos.x;
      let lean = 0;
      let rate = 0;
      run(r, pad(carve), 1.5, snow, 1 / 60, (s) => {
        lean = Math.max(lean, Math.abs(s.lean));
        rate = Math.max(rate, Math.abs(s.turnRate));
      });
      return { lean, rate, x: r.pos.x - from };
    };
    const light = turn(0.15);
    const half = turn(0.5);
    const hard = turn(1);
    expect(light.lean).toBeLessThan(half.lean);
    expect(half.lean).toBeLessThan(hard.lean);
    expect(light.rate).toBeLessThan(half.rate * 0.5);
    expect(half.rate).toBeLessThan(hard.rate);
    expect(light.lean).toBeLessThan(0.3);
    expect(hard.lean).toBeGreaterThan(0.6);
    expect(light.x).toBeGreaterThan(0);
    expect(light.x).toBeLessThan(hard.x);
  });

  it('turns no faster than the same line asked for with the keys', () => {
    const snow = field();
    const base = rolling(kind, snow, 2.5);
    const line = carveLine(1);
    const byKeys = copy(base);
    const byAxis = copy(base);
    let keyRate = 0;
    let axisRate = 0;
    run(byKeys, keys(line.x, line.y), 1.5, field(), 1 / 60, (s) => (keyRate = Math.max(keyRate, Math.abs(s.turnRate))));
    run(byAxis, pad(1), 1.5, field(), 1 / 60, (s) => (axisRate = Math.max(axisRate, Math.abs(s.turnRate))));
    expect(axisRate).toBeCloseTo(keyRate, 9);
    expect(byAxis.pos.x).toBeCloseTo(byKeys.pos.x, 6);
  });

  it('rides the same at 30, 60 and 144 frames a second', () => {
    const ride = (dt: number): RideState => {
      const snow = field();
      const r = newRide(kind, OPEN);
      run(r, pad(0.3), 1.5, snow, dt);
      run(r, pad(-0.7, 0, 0.5), 1.5, snow, dt);
      run(r, pad(0.7), 1.5, snow, dt);
      run(r, pad(0, 0.5), 0.75, snow, dt);
      return r;
    };
    const at60 = ride(1 / 60);
    for (const dt of [1 / 30, 1 / 144]) {
      const other = ride(dt);
      expect(dist(other.pos, at60.pos)).toBeLessThan(6);
      expect(Math.abs(other.speed - at60.speed)).toBeLessThan(3);
    }
  });
});

describe.each(KINDS)('a brake part of the way on, on %s', (kind) => {
  const stop = (amount: number, seconds = 8): { dist: number; time: number; speed: number; skid: number; phases: Set<string> } => {
    const snow = field();
    const r = rolling(kind, snow);
    const from = r.odometer;
    let time = -1;
    let t = 0;
    let skid = 0;
    const phases = new Set<string>();
    run(r, pad(0, amount), seconds, snow, 1 / 60, (s) => {
      t += 1 / 60;
      if (time < 0 && s.speed === 0) time = t;
      if (t < 0.4) {
        skid = Math.max(skid, s.braking);
        phases.add(s.phase);
      }
    });
    return { dist: r.odometer - from, time, speed: r.speed, skid, phases };
  };

  it('all the way on is the brake key', () => {
    const snow = field();
    const base = rolling(kind, snow);
    const key = run(copy(base), keys(0, 0, true), 2, field());
    const trigger = run(copy(base), pad(0, 1), 2, field());
    expect(trigger).toEqual(key);
    expect(key.speed).toBe(0);
  });

  it('the harder it is held, the shorter the stop', () => {
    const light = stop(0.25);
    const half = stop(0.6);
    const firm = stop(0.8);
    const full = stop(1);
    expect(full.time).toBeGreaterThan(0);
    expect(firm.time).toBeGreaterThan(full.time);
    expect(half.time).toBeGreaterThan(firm.time);
    expect(full.dist).toBeLessThan(firm.dist);
    expect(firm.dist).toBeLessThan(half.dist);
    expect(half.dist).toBeLessThan(light.dist);
    // A light squeeze checks the speed on a pitch like this one. It does not stop the rider.
    expect(light.time).toBe(-1);
    expect(light.speed).toBeGreaterThan(RIDE_RULES.standBelow);
    expect(light.speed).toBeLessThan(stop(0, 8).speed * 0.85);
  });

  it('throws as much snow as it is on, and reads as braking only once it is mostly on', () => {
    const light = stop(0.3);
    const full = stop(1);
    expect(light.skid).toBeGreaterThan(0);
    expect(light.skid).toBeLessThan(full.skid * 0.5);
    expect(light.phases.has('brake')).toBe(false);
    expect(full.phases.has('brake')).toBe(true);
    expect(stop(0.8).phases.has('brake')).toBe(true);
  });

  it('leaves less of the edge to turn with', () => {
    const swing = (amount: number): number => {
      const snow = field();
      const r = rolling(kind, snow);
      let rate = 0;
      run(r, pad(1, amount), 0.5, snow, 1 / 60, (s) => (rate = Math.max(rate, Math.abs(s.turnRate))));
      return rate;
    };
    expect(swing(0.6)).toBeLessThan(swing(0) * 0.75);
    expect(swing(0.6)).toBeGreaterThan(0);
  });
});

describe('a tuck takes drag off and does nothing else', () => {
  it('the gain in the rules is the drag it sheds, whatever the pitch, and nothing standing still', () => {
    for (const kind of KINDS) {
      for (const pushing of [true, false]) {
        const onPitch = rideAccel(kind, 80, 0.4, 'groomed', 0, pushing, undefined, 1) - rideAccel(kind, 80, 0.4, 'groomed', 0, pushing);
        const onFlat = rideAccel(kind, 80, 0, 'groomed', 0, pushing, undefined, 1) - rideAccel(kind, 80, 0, 'groomed', 0, pushing);
        const uphill = rideAccel(kind, 80, -0.3, 'groomed', 0, pushing, undefined, 1) - rideAccel(kind, 80, -0.3, 'groomed', 0, pushing);
        expect(onPitch).toBeGreaterThan(0);
        expect(onFlat).toBeCloseTo(onPitch, 9);
        expect(uphill).toBeCloseTo(onPitch, 9);
        // Drag goes with the square of speed, and so does what a tuck saves.
        const slower = rideAccel(kind, 40, 0.4, 'groomed', 0, pushing, undefined, 1) - rideAccel(kind, 40, 0.4, 'groomed', 0, pushing);
        expect(slower).toBeCloseTo(onPitch / 4, 9);
        const half = rideAccel(kind, 80, 0.4, 'groomed', 0, pushing, undefined, 0.5) - rideAccel(kind, 80, 0.4, 'groomed', 0, pushing);
        expect(half).toBeCloseTo(onPitch / 2, 9);
      }
      // Slow enough to be pushing, the push is what it was: crouching takes none of it away and adds none.
      const saved = (pushing: boolean): number => rideAccel(kind, 10, 0.05, 'groomed', 0, pushing, undefined, 1) - rideAccel(kind, 10, 0.05, 'groomed', 0, pushing);
      expect(rideAccel(kind, 10, 0.05, 'groomed', 0, true)).toBeGreaterThan(rideAccel(kind, 10, 0.05, 'groomed', 0, false));
      expect(saved(true)).toBeCloseTo(saved(false), 12);
      // On the flat it never makes speed: a rider past what they can push to only loses it more slowly.
      expect(rideAccel(kind, 80, 0, 'groomed', 0, true, undefined, 1)).toBeLessThan(0);
      expect(rideAccel(kind, 0, 0, 'groomed', 0, true, undefined, 1)).toBe(rideAccel(kind, 0, 0, 'groomed'));
      expect(rideAccel(kind, 0, 0.4, 'groomed', 0, false, undefined, 1)).toBe(rideAccel(kind, 0, 0.4, 'groomed', 0, false));
      expect(tuckGain(kind, 0)).toBe(1);
    }
  });

  it('a rider side on to the hill has less to gain than one facing down it', () => {
    expect(RIDE.board.tuck).toBeLessThan(RIDE.ski.tuck);
    expect(tuckGain('board', 1)).toBeLessThan(tuckGain('ski', 1));
    // A full tuck is worth having: about a fifth more speed on skis where the hill is doing the work, never a motor.
    expect(tuckGain('ski', 1)).toBeGreaterThan(1.18);
    expect(tuckGain('ski', 1)).toBeLessThan(1.25);
    expect(tuckGain('board', 1)).toBeGreaterThan(1.1);
    expect(tuckGain('board', 0.5)).toBeLessThan(tuckGain('board', 1));
  });

  it.each(KINDS)('down the hill on %s it runs faster, by no more than the drag allows', (kind) => {
    const snow = field();
    const up = rolling(kind, snow, 2.5);
    const down = copy(up);
    run(up, pad(0), 4, field());
    run(down, pad(0, 0, 1), 4, field());
    expect(down.tuck).toBeCloseTo(1, 6);
    expect(up.tuck).toBe(0);
    expect(down.speed).toBeGreaterThan(up.speed * 1.03);
    expect(down.speed).toBeLessThan(up.speed * tuckGain(kind, 1) * 1.05);
    // Half a squeeze is between the two.
    const half = run(copy(rolling(kind, field(), 2.5)), pad(0, 0, 0.5), 4, field());
    expect(half.speed).toBeGreaterThan(up.speed);
    expect(half.speed).toBeLessThan(down.speed);
  });

  it.each(KINDS)('with nothing steered on %s it holds the line the rider is on', (kind) => {
    const snow = field();
    const r = run(newRide(kind, OPEN), keys(0.6, 0.8), 3, snow);
    const heading = r.heading;
    const speed = r.speed;
    run(r, { ...keys(0, 0), tuck: 1 }, 1.5, snow);
    expect(r.heading).toBeCloseTo(heading, 4);
    expect(r.speed).toBeGreaterThan(speed * 0.9);
    // And let go of, the run settles as it always did.
    run(r, keys(0, 0), 6, snow);
    expect(r.speed).toBe(0);
  });

  it.each(KINDS)('an edge set hard, the brake or a pace held down stands the rider up on %s', (kind) => {
    const snow = field();
    const base = rolling(kind, snow);
    let least = 1;
    run(copy(base), pad(1, 0, 1), 1.2, field(), 1 / 60, (s) => (least = Math.min(least, s.tuck)));
    expect(least).toBeLessThan(0.25);
    expect(run(copy(base), pad(0, 0.3, 1), 0.5, field()).tuck).toBe(0);
    expect(run(copy(base), pad(0, 1, 1), 0.5, field()).tuck).toBe(0);
    const held = run(copy(base), pad(0, 0, 1, 0.6), 4, field());
    const upright = run(copy(base), pad(0, 0, 0, 0.6), 4, field());
    expect(held.tuck).toBe(0);
    expect(held.speed).toBe(upright.speed);
  });
});

describe('through the shift', () => {
  const DT = 1 / 30;
  const playground = (kind: 'ski' | 'board'): PlaygroundSim => {
    const sim = new PlaygroundSim(PLAYGROUND_SEED);
    sim.goStation('groomed');
    sim.setGear(kind);
    return sim;
  };
  const steps = (sim: MissionSim, seconds: number, each: () => void): void => {
    for (let i = 0; i < seconds / DT; i++) {
      each();
      sim.step(DT);
    }
  };

  it.each(KINDS)('the carve axis, the tuck and the trigger reach the %s ride with the input they came with', (kind) => {
    const sim = playground(kind);
    const from = { ...sim.state.player.pos };
    steps(sim, 3, () => sim.setMoveInput(ZERO, { carve: 0.6, tuck: 0 }));
    const ride = sim.state.player.ride!;
    expect(sim.state.player.pos.x).toBeGreaterThan(from.x + 10);
    expect(sim.state.player.pos.y).toBeGreaterThan(from.y);
    steps(sim, 2, () => sim.setMoveInput(ZERO, { carve: 0, tuck: 1 }));
    expect(ride.tuck).toBeGreaterThan(0.5);
    // The next input without them has none of them: nothing is left held.
    steps(sim, 0.2, () => sim.setMoveInput({ x: 0, y: 1 }));
    expect(ride.tuck).toBe(0);
    steps(sim, 0.5, () => sim.setMoveInput(ZERO, { carve: 0, tuck: Number.NaN }));
    expect(ride.tuck).toBe(0);
    const speed = ride.speed;
    expect(speed).toBeGreaterThan(RIDE_RULES.standBelow);
    sim.setBrake(true, 0.3);
    steps(sim, 0.5, () => sim.setMoveInput(ZERO, { carve: 0 }));
    expect(ride.speed).toBeGreaterThan(0);
    expect(ride.speed).toBeLessThan(speed);
    sim.setBrake(true, 1);
    steps(sim, 2, () => sim.setMoveInput(ZERO, { carve: 0 }));
    expect(ride.speed).toBe(0);
    sim.setBrake(false);
    steps(sim, 2, () => sim.setMoveInput(ZERO, { carve: 0, tuck: 1 }));
    expect(ride.speed).toBe(0);
  });

  it('a spot being ridden to is given up when the axis is pushed, not while it rests', () => {
    const sim = playground('board');
    const p = sim.state.player;
    const spot = { x: p.pos.x + 40, y: p.pos.y + 260 };
    expect(sim.setMoveTarget(spot).ok).toBe(true);
    sim.setMoveInput(ZERO, { carve: 0, tuck: 0.4 });
    expect(p.moveTarget).not.toBeNull();
    sim.setMoveInput(ZERO, { carve: 0.004 });
    expect(p.moveTarget).not.toBeNull();
    steps(sim, 1.5, () => sim.setMoveInput(ZERO, { carve: 0 }));
    expect(p.moveTarget).not.toBeNull();
    expect(dist(p.pos, spot)).toBeLessThan(250);
    sim.setMoveInput(ZERO, { carve: -0.3 });
    expect(p.moveTarget).toBeNull();
  });

  it.each(KINDS)('carrying the %s uphill, a stick part way over walks at part of the pace', (kind) => {
    const climb = (push: number): number => {
      const sim = playground(kind);
      expect(sim.toggleHiking().ok).toBe(true);
      const from = { ...sim.state.player.pos };
      steps(sim, 4, () => {
        const fall = slopeAt(sim.state.player.pos).fall;
        sim.setMoveInput({ x: -fall.x * push, y: -fall.y * push });
      });
      return dist(sim.state.player.pos, from);
    };
    const full = climb(1);
    const half = climb(0.5);
    const touch = climb(0.05);
    expect(full).toBeGreaterThan(2);
    expect(half / full).toBeCloseTo(0.5, 1);
    expect(touch / full).toBeCloseTo(HIKE.creep, 1);
    expect(climb(Math.SQRT2)).toBeCloseTo(full, 9);
  });

  it('on a patrol shift the same holds on foot, and a key is the whole pace', () => {
    const walk = (v: Vec): number => {
      const sim = new MissionSim(DEFAULT_SEED);
      briefing(sim, { stageCat: true, evac: 'snowcat' });
      const p = sim.state.player;
      if (p.mode !== 'foot') expect(sim.interact().ok).toBe(true);
      expect(p.mode).toBe('foot');
      const from = { ...p.pos };
      steps(sim, 1, () => sim.setMoveInput(v));
      return dist(p.pos, from);
    };
    const full = walk({ x: 1, y: 0 });
    expect(full).toBeGreaterThan(1);
    expect(walk({ x: 0.5, y: 0 }) / full).toBeCloseTo(0.5, 6);
    expect(walk({ x: 0.04, y: 0 }) / full).toBeCloseTo(HIKE.creep, 6);
    expect(walk({ x: 3, y: 0 })).toBeCloseTo(full, 9);
    expect(walk({ x: 1 - 1e-12, y: 0 })).toBeCloseTo(full, 9);
  });
});
