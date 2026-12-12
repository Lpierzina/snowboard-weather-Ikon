// The snowmobile on its own: a sled, a rider's three controls and a world made of four functions. Nothing here
// needs the mountain, so every hill, drift, wall and fence is a few lines the test can read, and one last test
// drives the real relief to show the two agree.

import { describe, expect, test } from 'vitest';
import type { Vec } from '../src/sim/geometry';
import { Rng } from '../src/sim/rng';
import type { Surface } from '../src/sim/snow';
import { SNOW } from '../src/sim/snow';
import type { SnowmobileEvent, SnowmobileInput, SnowmobileMode, SnowmobileSnow, SnowmobileSolid, SnowmobileState, SnowmobileWorld } from '../src/sim/snowmobile';
import {
  SNOWMOBILE, SNOWMOBILE_MODE, SNOWMOBILE_SNOW, haltSnowmobile, newSnowmobile, recoverSnowmobile, seatSnowmobile, snowmobileFacing,
  snowmobileHeading, snowmobileSnow, stepSnowmobile,
} from '../src/sim/snowmobile';
import { terrainHeight } from '../src/sim/terrain-height';

const DT = 1 / 30;
const MODES: readonly SnowmobileMode[] = ['arcade', 'sim-lite'];
const SNOWS: readonly SnowmobileSnow[] = ['packed', 'soft', 'deep'];
const EAST = 0;
const DOWN_MAP = Math.PI / 2;

const pedals = (throttle = 0, brake = 0, steer = 0): SnowmobileInput => ({ throttle, brake, steer });
const GO = pedals(1);
const IDLE = pedals();
const BRAKE = pedals(0, 1);

/** A tilted plane: `east` and `south` are the rise for each unit travelled east and down the map. */
function plane(snow: SnowmobileSnow = 'packed', east = 0, south = 0): SnowmobileWorld {
  return { heightAt: (x, y) => east * x + south * y, snowAt: () => snow };
}

/** A sled sitting on the snow, pointed east unless told otherwise. */
function sled(world: SnowmobileWorld, mode: SnowmobileMode = 'arcade', heading = EAST, at: Vec = { x: 0, y: 0 }): SnowmobileState {
  const s = newSnowmobile(at, heading, mode);
  seatSnowmobile(s, world);
  return s;
}

/** Hold an input for a time, collecting what happened. `each` sees the sled after every frame. */
function drive(s: SnowmobileState, input: SnowmobileInput, seconds: number, world: SnowmobileWorld, each?: (s: SnowmobileState, events: SnowmobileEvent[]) => void, dt = DT): SnowmobileEvent[] {
  const events: SnowmobileEvent[] = [];
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i++) {
    const step = stepSnowmobile(s, input, world, dt);
    events.push(...step.events);
    each?.(s, step.events);
  }
  return events;
}

const kinds = (events: SnowmobileEvent[]): string[] => events.map((e) => e.kind);
const of = <K extends SnowmobileEvent['kind']>(events: SnowmobileEvent[], kind: K): Extract<SnowmobileEvent, { kind: K }>[] =>
  events.filter((e): e is Extract<SnowmobileEvent, { kind: K }> => e.kind === kind);

/** A sled already at its top speed on the flat. */
function atSpeed(world: SnowmobileWorld, mode: SnowmobileMode = 'arcade', heading = EAST): SnowmobileState {
  const s = sled(world, mode, heading);
  drive(s, GO, 6, plane(world.snowAt(0, 0)));
  s.x = 0;
  s.y = 0;
  return s;
}

function numbersOf(s: SnowmobileState): number[] {
  return Object.values(s).filter((v): v is number => typeof v === 'number');
}

describe('the sled and its axes', () => {
  test('a new sled is parked on the snow, pointed up the map, in arcade', () => {
    const world = plane('soft', 0.2, -0.3);
    const s = newSnowmobile({ x: 40, y: 90 });
    expect(s.mode).toBe('arcade');
    expect(s.status).toBe('riding');
    expect(s.heading).toBeCloseTo(-Math.PI / 2);
    expect(snowmobileFacing(s).y).toBeCloseTo(-1);
    seatSnowmobile(s, world);
    expect(s.z).toBe(world.heightAt(40, 90));
    expect(s.ground).toBe(s.z);
    expect(s.snow).toBe('soft');
    expect(s.speed).toBe(0);
    // Pointed up the map, the snow rises ahead and falls away to the right, where east is downhill.
    expect(s.pitch).toBeCloseTo(Math.atan(0.3));
    expect(s.roll).toBeCloseTo(Math.atan(-0.2));
  });

  test('heading is the rules own: 0 is east, a quarter turn is down the map, and a facing vector converts', () => {
    const world = plane();
    const east = sled(world, 'arcade', EAST);
    drive(east, GO, 2, world);
    expect(east.x).toBeGreaterThan(100);
    expect(Math.abs(east.y)).toBeLessThan(1e-6);
    const down = sled(world, 'arcade', DOWN_MAP);
    drive(down, GO, 2, world);
    expect(down.y).toBeGreaterThan(100);
    expect(Math.abs(down.x)).toBeLessThan(1e-6);
    expect(snowmobileHeading({ x: 0, y: 1 })).toBeCloseTo(DOWN_MAP);
    expect(snowmobileHeading({ x: -0.4, y: -0.9 })).toBeCloseTo(Math.atan2(-0.9, -0.4));
    const f = snowmobileFacing(down);
    expect(f.x).toBeCloseTo(0);
    expect(f.y).toBeCloseTo(1);
  });

  test.each(MODES)('%s: steering right turns the sled toward its right, and backing up turns it the other way', (mode) => {
    const world = plane();
    const s = sled(world, mode);
    drive(s, pedals(1, 0, 1), 1.5, world);
    // East, turning right, is turning down the map.
    expect(s.heading).toBeGreaterThan(0.3);
    expect(s.y).toBeGreaterThan(5);
    expect(s.yawRate).toBeGreaterThan(0);
    const back = sled(world, mode);
    drive(back, pedals(0, 1, 1), 2.5, world);
    expect(back.forward).toBeLessThan(-10);
    expect(back.heading).toBeLessThan(-0.1);
  });

  test.each(MODES)('%s: a stopped sled cannot be steered round on the spot', (mode) => {
    const world = plane();
    const s = sled(world, mode);
    drive(s, pedals(0, 0, 1), 3, world);
    expect(s.heading).toBe(0);
    expect(s.x).toBe(0);
    expect(s.y).toBe(0);
  });
});

describe('throttle, brake and reverse', () => {
  test.each(MODES)('%s: the throttle comes on smoothly and the sled builds to its top speed and no further', (mode) => {
    const world = plane();
    const T = SNOWMOBILE_MODE[mode];
    const s = sled(world, mode);
    let lastThrottle = 0;
    let lastSpeed = 0;
    let biggestStep = 0;
    drive(s, GO, 8, world, () => {
      expect(s.throttle).toBeGreaterThanOrEqual(lastThrottle);
      expect(s.forward).toBeGreaterThanOrEqual(lastSpeed - 1e-9);
      biggestStep = Math.max(biggestStep, s.throttle - lastThrottle, 0);
      // Never more in a frame than the engine has to give.
      expect(s.forward - lastSpeed).toBeLessThanOrEqual(T.accel * DT + 1e-6);
      lastThrottle = s.throttle;
      lastSpeed = s.forward;
    });
    // A slammed pedal is still a ramp: no frame takes more than a quarter of it.
    expect(biggestStep).toBeLessThan(0.25);
    expect(s.throttle).toBe(1);
    expect(s.forward).toBeGreaterThan(T.topSpeed * 0.98);
    expect(s.forward).toBeLessThanOrEqual(T.topSpeed + 0.01);
    expect(s.speed).toBeCloseTo(s.forward);
    expect(Math.hypot(s.vx, s.vy)).toBeCloseTo(s.speed);
  });

  test('half a throttle is a lower speed, not a slower climb to the same one', () => {
    const world = plane();
    const half = sled(world);
    drive(half, pedals(0.5), 10, world);
    const full = sled(world);
    drive(full, GO, 10, world);
    expect(half.forward).toBeGreaterThan(120);
    expect(half.forward).toBeLessThan(full.forward - 40);
  });

  test.each(MODES)('%s: a shut throttle is momentum being spent, not a stop', (mode) => {
    const world = plane();
    const s = atSpeed(world, mode);
    let last = s.forward;
    let stoppedAt = -1;
    let t = 0;
    drive(s, IDLE, 14, world, () => {
      t += DT;
      expect(s.forward).toBeLessThanOrEqual(last + 1e-9);
      expect(s.forward).toBeGreaterThanOrEqual(0);
      last = s.forward;
      if (stoppedAt < 0 && s.forward === 0) stoppedAt = t;
    });
    expect(stoppedAt).toBeGreaterThan(2);
    expect(s.x).toBeGreaterThan(300);
    expect(s.forward).toBe(0);
  });

  test('simulation lite carries its speed further than arcade', () => {
    const world = plane();
    const arcade = atSpeed(world, 'arcade');
    const sim = atSpeed(world, 'sim-lite');
    drive(arcade, IDLE, 14, world);
    drive(sim, IDLE, 14, world);
    expect(sim.x).toBeGreaterThan(arcade.x * 1.2);
  });

  test.each(MODES)('%s: the brake stops the sled well short of where it would coast to, and never throws it backwards', (mode) => {
    const world = plane();
    const coast = atSpeed(world, mode);
    drive(coast, IDLE, 14, world);
    const s = atSpeed(world, mode);
    let last = s.forward;
    let sharpest = 0;
    drive(s, BRAKE, 1.6, world, () => {
      sharpest = Math.max(sharpest, last - s.forward);
      last = s.forward;
    });
    expect(s.x).toBeLessThan(coast.x * 0.5);
    // Braking is firm and it is not a wall: a frame takes off no more than the brake and the snow can.
    expect(sharpest).toBeLessThan((SNOWMOBILE_MODE[mode].brake + 150) * DT);
    expect(s.forward).toBeGreaterThanOrEqual(-SNOWMOBILE_MODE[mode].reverseSpeed);
  });

  test.each(MODES)('%s: the brake held at a standstill selects reverse after a beat, and the throttle takes it forward again', (mode) => {
    const world = plane();
    const T = SNOWMOBILE_MODE[mode];
    const s = sled(world, mode);
    // A dab of brake on a parked sled does nothing.
    const dab = drive(s, BRAKE, SNOWMOBILE.reverseDelay * 0.6, world);
    expect(s.reverse).toBe(false);
    expect(s.x).toBe(0);
    expect(kinds(dab)).toEqual([]);
    drive(s, IDLE, 0.2, world);
    expect(s.shift).toBe(0);

    let last = 0;
    const backing = drive(s, BRAKE, 5, world, () => {
      // Reverse comes on as smoothly as the throttle does.
      expect(Math.abs(s.forward - last)).toBeLessThanOrEqual(T.accel * DT);
      last = s.forward;
    });
    // Selected once, and the brake is the throttle from then on.
    expect(of(backing, 'engine').map((e) => e.what)).toEqual(['reverse', 'rev']);
    expect(s.reverse).toBe(true);
    expect(s.forward).toBeLessThan(-T.reverseSpeed * 0.9);
    expect(s.forward).toBeGreaterThanOrEqual(-T.reverseSpeed - 0.01);
    expect(s.x).toBeLessThan(-100);
    expect(s.heading).toBe(0);

    // The throttle is the brake while it is rolling backwards, then forward drive.
    const furthest = s.x;
    let lowest = 0;
    const forward = drive(s, GO, 4, world, () => {
      lowest = Math.min(lowest, s.x);
      expect(Math.abs(s.forward - last)).toBeLessThanOrEqual((T.brake + 150) * DT);
      last = s.forward;
    });
    expect(of(forward, 'engine').map((e) => e.what)).toEqual(['forward', 'rev']);
    expect(s.reverse).toBe(false);
    expect(lowest).toBeGreaterThan(furthest - 30);
    expect(s.forward).toBeGreaterThan(150);
  });

  test('braking at speed does not select reverse until the sled has stopped', () => {
    const world = plane();
    const s = atSpeed(world);
    let reversedAt: number | null = null;
    drive(s, BRAKE, 3, world, () => {
      if (s.reverse && reversedAt === null) reversedAt = s.forward;
      if (!s.reverse) expect(s.forward).toBeGreaterThanOrEqual(0);
    });
    expect(reversedAt).not.toBeNull();
    expect(Math.abs(reversedAt!)).toBeLessThan(SNOWMOBILE.reverseBelow);
  });

  test('opening the throttle from idle is one rev, however long it is held', () => {
    const world = plane();
    const s = sled(world);
    const events = [...drive(s, GO, 3, world), ...drive(s, pedals(0.8), 1, world)];
    expect(of(events, 'engine').map((e) => e.what)).toEqual(['rev']);
    drive(s, IDLE, 1, world);
    expect(of(drive(s, GO, 1, world), 'engine')).toHaveLength(1);
    expect(s.engine).toBeGreaterThan(0.9);
  });
});

describe('the same drive at any frame rate', () => {
  /** Rolling ground with a stripe of each snow, so the script crosses hills, sidehills and three surfaces. */
  const rolling: SnowmobileWorld = {
    heightAt: (x, y) => 26 * Math.sin(x / 190) + 18 * Math.cos(y / 150) - 0.12 * y,
    snowAt: (x) => SNOWS[Math.floor((x + 4000) / 420) % 3],
  };

  /** What the rider holds at a moment given in 120ths of a second, so every frame rate asks the same thing. */
  function script(tick: number): SnowmobileInput {
    const t = tick / 120;
    if (t < 2) return pedals(1, 0, 0);
    if (t < 3.5) return pedals(1, 0, 0.7);
    if (t < 5) return pedals(0.6, 0, -1);
    if (t < 5.8) return pedals(0, 1, 0);
    if (t < 7.5) return pedals(1, 0, -0.4);
    return pedals(0.8, 0, 0.5);
  }

  function run(mode: SnowmobileMode, frame: (i: number) => number, seconds = 9): SnowmobileState {
    const s = sled(rolling, mode, 0.4, { x: 30, y: 60 });
    let t = 0;
    for (let i = 0; t < seconds - 1e-9; i++) {
      const dt = Math.min(frame(i), seconds - t);
      stepSnowmobile(s, script(Math.round(t * 120)), rolling, dt);
      t += dt;
    }
    return s;
  }

  test.each(MODES)('%s: 30, 60 and 120 frames a second are the same drive to the last digit', (mode) => {
    const thirty = run(mode, () => 1 / 30);
    const sixty = run(mode, () => 1 / 60);
    const fine = run(mode, () => 1 / 120);
    expect(thirty.odometer).toBeGreaterThan(900);
    for (const other of [sixty, fine]) {
      expect(other.x).toBeCloseTo(thirty.x, 6);
      expect(other.y).toBeCloseTo(thirty.y, 6);
      expect(other.heading).toBeCloseTo(thirty.heading, 8);
      expect(other.forward).toBeCloseTo(thirty.forward, 6);
      expect(other.status).toBe(thirty.status);
    }
  });

  test.each(MODES)('%s: an odd refresh rate and a stuttering one end within a sled length of it', (mode) => {
    const steady = run(mode, () => 1 / 60);
    const odd = run(mode, () => 1 / 144);
    const stutter = run(mode, (i) => [1 / 60, 1 / 24, 1 / 90, 1 / 144, 1 / 15][i % 5]);
    for (const other of [odd, stutter]) {
      expect(Math.hypot(other.x - steady.x, other.y - steady.y)).toBeLessThan(12);
      expect(Math.abs(other.forward - steady.forward)).toBeLessThan(4);
      expect(Math.abs(other.heading - steady.heading)).toBeLessThan(0.05);
    }
  });

  test.each(MODES)('%s: the same inputs give the same drive, and a copied state carries on identically', (mode) => {
    expect(run(mode, () => DT)).toEqual(run(mode, () => DT));
    const whole = sled(rolling, mode, 0.4, { x: 30, y: 60 });
    const first = sled(rolling, mode, 0.4, { x: 30, y: 60 });
    for (let i = 0; i < 150; i++) {
      stepSnowmobile(whole, script(i * 4), rolling, DT);
      stepSnowmobile(first, script(i * 4), rolling, DT);
    }
    // Plain data: it survives being written out and read back, and nothing lives outside it.
    const resumed = JSON.parse(JSON.stringify(first)) as SnowmobileState;
    expect(resumed).toEqual(first);
    for (let i = 150; i < 270; i++) {
      stepSnowmobile(whole, script(i * 4), rolling, DT);
      stepSnowmobile(resumed, script(i * 4), rolling, DT);
    }
    expect(resumed).toEqual(whole);
  });

  test('a frame of no time, or of nonsense, changes nothing, and a very long one is cut short', () => {
    const world = plane();
    const s = atSpeed(world);
    const before = { ...s };
    for (const dt of [0, -1, Number.NaN, -Infinity]) {
      expect(stepSnowmobile(s, GO, world, dt)).toEqual({ events: [], moved: 0 });
      expect(s).toEqual(before);
    }
    const step = stepSnowmobile(s, GO, world, 30);
    expect(step.moved).toBeGreaterThan(0);
    expect(step.moved).toBeLessThanOrEqual(SNOWMOBILE.maxSpeed * SNOWMOBILE.maxFrame);
    stepSnowmobile(s, GO, world, Infinity);
    expect(numbersOf(s).every(Number.isFinite)).toBe(true);
  });
});

describe('packed, soft and deep snow', () => {
  test('the table is ordered: deeper snow grips less, drags more, tops out lower and sinks a track sooner', () => {
    for (let i = 1; i < SNOWS.length; i++) {
      const firm = SNOWMOBILE_SNOW[SNOWS[i - 1]];
      const softer = SNOWMOBILE_SNOW[SNOWS[i]];
      expect(softer.grip).toBeLessThan(firm.grip);
      expect(softer.steer).toBeLessThan(firm.steer);
      expect(softer.drag).toBeGreaterThan(firm.drag);
      expect(softer.top).toBeLessThan(firm.top);
      expect(softer.sink).toBeGreaterThan(firm.sink);
    }
    expect(SNOWMOBILE_SNOW.packed.sink).toBe(0);
  });

  test('every riding surface has a snow for the sled', () => {
    const surfaces = Object.keys(SNOW) as Surface[];
    expect(surfaces).toHaveLength(6);
    for (const surface of surfaces) expect(SNOWS).toContain(snowmobileSnow(surface));
    expect(snowmobileSnow('groomed')).toBe('packed');
    expect(snowmobileSnow('wind-packed')).toBe('packed');
    expect(snowmobileSnow('powder')).toBe('soft');
    expect(snowmobileSnow('deep')).toBe('deep');
    // Ice at the foot of the Wild Mountain's couloir is as firm as it gets.
    expect(snowmobileSnow('icy')).toBe('packed');
  });

  test.each(MODES)('%s: top speed on the flat is the snow share of it, and softer snow is slower off the mark', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    const reached: number[] = [];
    const early: number[] = [];
    for (const snow of SNOWS) {
      const world = plane(snow);
      const s = sled(world, mode);
      drive(s, GO, 1, world);
      early.push(s.x);
      drive(s, GO, 11, world);
      reached.push(s.forward);
      expect(s.status).toBe('riding');
      expect(s.snow).toBe(snow);
      expect(s.forward).toBeGreaterThan(T.topSpeed * SNOWMOBILE_SNOW[snow].top * 0.97);
      expect(s.forward).toBeLessThanOrEqual(T.topSpeed * SNOWMOBILE_SNOW[snow].top + 0.01);
    }
    expect(reached[0]).toBeGreaterThan(reached[1] + 20);
    expect(reached[1]).toBeGreaterThan(reached[2] + 20);
    expect(early[0]).toBeGreaterThan(early[1]);
    expect(early[1]).toBeGreaterThan(early[2] * 1.3);
  });

  test.each(MODES)('%s: soft snow takes the speed off a coasting sled sooner', (mode) => {
    const coasted = SNOWS.map((snow) => {
      const s = atSpeed(plane('packed'), mode);
      drive(s, IDLE, 14, plane(snow));
      expect(s.forward).toBe(0);
      return s.x;
    });
    expect(coasted[0]).toBeGreaterThan(coasted[1] * 1.15);
    expect(coasted[1]).toBeGreaterThan(coasted[2] * 1.15);
  });

  test.each(MODES)('%s: the track spins in deep snow and hooks up on packed', (mode) => {
    const deep = plane('deep');
    const d = sled(deep, mode);
    const spun = drive(d, GO, 1.5, deep);
    expect(of(spun, 'traction').map((e) => e.what)).toEqual(['spin']);
    expect(of(spun, 'traction')[0].strength).toBeGreaterThanOrEqual(SNOWMOBILE.spinCue);
    const packed = plane('packed');
    const p = sled(packed, mode);
    let most = 0;
    const gripped = drive(p, GO, 1.5, packed, () => (most = Math.max(most, p.spin)));
    expect(most).toBeLessThan(0.01);
    expect(of(gripped, 'traction')).toEqual([]);
  });

  test.each(MODES)('%s: a turn is wider on soft snow, and the sled slides where the snow cannot hold it', (mode) => {
    const turned = SNOWS.map((snow) => {
      const world = plane(snow);
      const s = sled(world, mode);
      drive(s, pedals(0.5), 3, world);
      const from = s.heading;
      let slid = 0;
      drive(s, pedals(0.5, 0, 1), 1, world, () => (slid = Math.max(slid, Math.abs(s.slip))));
      return { turn: s.heading - from, slid };
    });
    expect(turned[0].turn).toBeGreaterThan(turned[1].turn);
    expect(turned[1].turn).toBeGreaterThan(turned[2].turn);
    expect(turned[0].turn).toBeGreaterThan(0.6);
    for (const { slid } of turned) expect(slid).toBeLessThan(1);
  });

  test('flat out on soft snow a simulation lite sled runs wide of its skis, and an arcade one goes where it is pointed', () => {
    const world = plane('soft');
    const wide = MODES.map((mode) => {
      const s = atSpeed(world, mode);
      let slid = 0;
      const events = drive(s, pedals(1, 0, 1), 1.5, world, () => (slid = Math.max(slid, Math.abs(s.slip))));
      return { slid, slides: of(events, 'traction').filter((e) => e.what === 'slide').length };
    });
    expect(wide[0].slid).toBeLessThan(1);
    expect(wide[0].slides).toBe(0);
    expect(wide[1].slid).toBeGreaterThan(15);
  });
});

describe('hills', () => {
  test.each(MODES)('%s: it is slower up a hill and faster down one, and reports the grade it is on', (mode) => {
    const speedOn = (east: number): SnowmobileState => {
      const world = plane('packed', east);
      const s = sled(world, mode);
      drive(s, GO, 10, world);
      return s;
    };
    const up = speedOn(0.42);
    const flat = speedOn(0);
    const down = speedOn(-0.42);
    expect(up.forward).toBeLessThan(flat.forward - 40);
    expect(down.forward).toBeGreaterThan(flat.forward + 40);
    expect(down.forward).toBeLessThanOrEqual(SNOWMOBILE.maxSpeed);
    expect(up.grade).toBeCloseTo(-0.42);
    expect(down.grade).toBeCloseTo(0.42);
    expect(flat.grade).toBeCloseTo(0);
    expect(up.pitch).toBeCloseTo(Math.atan(0.42), 3);
    expect(down.pitch).toBeCloseTo(-Math.atan(0.42), 3);
  });

  test('pitch and roll are read off the caller heights along and across the heading', () => {
    // The snow rises to the north: pointed east it falls away to the right, pointed up the map it rises ahead.
    const world = plane('packed', 0, -0.3);
    const across = sled(world, 'arcade', EAST);
    drive(across, pedals(0.4), 1.5, world);
    expect(across.pitch).toBeCloseTo(0, 3);
    expect(across.roll).toBeCloseTo(Math.atan(0.3), 2);
    expect(across.sideGrade).toBeCloseTo(0.3);
    expect(across.grade).toBeCloseTo(0);
    const up = sled(world, 'arcade', -DOWN_MAP);
    drive(up, pedals(0.4), 1.5, world);
    expect(up.pitch).toBeCloseTo(Math.atan(0.3), 3);
    expect(up.roll).toBeCloseTo(0, 3);
    expect(up.grade).toBeCloseTo(-0.3);
    const west = sled(world, 'arcade', Math.PI);
    drive(west, pedals(0.4), 1.5, world);
    expect(west.roll).toBeCloseTo(-Math.atan(0.3), 2);
    expect(west.sideGrade).toBeCloseTo(-0.3);
  });

  test('a parked arcade sled stays put on any slope it could be ridden to, pointed any way', () => {
    for (const east of [0.42, -0.42, 0.95, -0.95]) {
      for (const heading of [EAST, DOWN_MAP, Math.PI, 1]) {
        const world = plane('packed', east);
        const s = sled(world, 'arcade', heading, { x: 50, y: 50 });
        drive(s, IDLE, 5, world);
        expect(s.x).toBe(50);
        expect(s.y).toBe(50);
        expect(s.speed).toBe(0);
      }
    }
  });

  test('simulation lite holds an ordinary pitch and rolls back down a steep one', () => {
    const ordinary = plane('packed', 0.42);
    const held = sled(ordinary, 'sim-lite');
    drive(held, IDLE, 5, ordinary);
    expect(held.x).toBe(0);
    const steep = plane('packed', 0.95);
    const rolled = sled(steep, 'sim-lite');
    drive(rolled, IDLE, 3, steep);
    expect(rolled.forward).toBeLessThan(-20);
    expect(rolled.x).toBeLessThan(-30);
    // The brake holds it where the idle track does not.
    const braked = sled(steep, 'sim-lite');
    drive(braked, pedals(0, 0.6), 0.2, steep);
    expect(Math.abs(braked.x)).toBeLessThan(0.5);
  });

  test.each(MODES)('%s: momentum is what gets a sled up a pitch it cannot climb from a standstill', (mode) => {
    // Flat run-in, then a headwall steeper than the track can hold.
    const world: SnowmobileWorld = { heightAt: (x) => Math.max(0, x - 400) * 1.3, snowAt: () => 'packed' };
    const standing = sled(world, mode, EAST, { x: 395, y: 0 });
    let standingBest = 0;
    drive(standing, GO, 6, world, () => (standingBest = Math.max(standingBest, standing.x)));
    const running = sled(world, mode);
    let runningBest = 0;
    drive(running, GO, 8, world, () => (runningBest = Math.max(runningBest, running.x)));
    expect(standingBest).toBeLessThan(440);
    expect(runningBest).toBeGreaterThan(standingBest + 40);
    // Neither reaches the top: the hill wins in the end, and packed snow never bogs a sled that stalls on it.
    expect(runningBest).toBeLessThan(900);
    expect(running.x).toBeLessThan(runningBest - 20);
    expect(running.status).toBe('riding');
    expect(running.bog).toBe(0);
  });

  test('across a steep soft sidehill arcade holds its line and simulation lite slides down it', () => {
    // The snow falls away to the south: pointed east, downhill is to the right.
    const world = plane('deep', 0, -0.8);
    const lines = MODES.map((mode) => {
      const s = atSpeed(world, mode);
      const events = drive(s, pedals(0.7), 3, world);
      expect(of(events, 'tip')).toEqual([]);
      expect(s.status).toBe('riding');
      expect(s.x).toBeGreaterThan(200);
      expect(s.roll).toBeGreaterThan(0.5);
      return s;
    });
    expect(Math.abs(lines[0].y)).toBeLessThan(0.5);
    expect(lines[0].slip).toBe(0);
    expect(lines[1].y).toBeGreaterThan(8);
    expect(lines[1].slip).toBeGreaterThan(2);
  });

  test('a sidehill too steep to sit on rolls a simulation lite sled, which is righted after a wait; arcade never rolls', () => {
    const world = plane('packed', 0, -1.15);
    const sim = sled(world, 'sim-lite');
    let building = 0;
    const events: SnowmobileEvent[] = [];
    for (let i = 0; i < 200 && sim.status !== 'tipped'; i++) {
      events.push(...stepSnowmobile(sim, pedals(0.3), world, DT).events);
      if (sim.status === 'riding') building = Math.max(building, sim.tilt);
    }
    const tips = of(events, 'tip');
    expect(tips).toHaveLength(1);
    // Downhill is to the right, and that is the side it goes over on.
    expect(tips[0].side).toBe(1);
    expect(building).toBeGreaterThan(0.5);
    expect(sim.status).toBe('tipped');
    expect(sim.speed).toBe(0);
    const where = { x: sim.x, y: sim.y };
    let lying = 0;
    let over = 0;
    const later = drive(sim, GO, SNOWMOBILE_MODE['sim-lite'].tipSeconds + 0.2, world, () => {
      if (sim.status !== 'tipped') return;
      lying += DT;
      over = Math.max(over, sim.roll);
      expect({ x: sim.x, y: sim.y }).toEqual(where);
    });
    expect(over).toBeGreaterThan(1);
    expect(lying).toBeGreaterThan(SNOWMOBILE_MODE['sim-lite'].tipSeconds - 0.1);
    expect(of(later, 'recovered').map((e) => e.from)).toEqual(['tipped']);

    const arcade = sled(world, 'arcade');
    const calm = drive(arcade, pedals(0.3), 8, world);
    expect(of(calm, 'tip')).toEqual([]);
    expect(arcade.tilt).toBe(0);
    expect(arcade.status).toBe('riding');
  });
});

describe('altitude, air and landing', () => {
  /** A kicker: flat, a ramp up from x=300 to x=380, then flat again at the run-in height. */
  const kicker = (rise = 0.5, snow: SnowmobileSnow = 'packed'): SnowmobileWorld => ({
    heightAt: (x) => (x > 300 && x <= 380 ? (x - 300) * rise : 0),
    snowAt: () => snow,
  });
  /** Flat, then a drop of `height` at x=300. */
  const cliff = (height: number, runout = 0): SnowmobileWorld => ({
    heightAt: (x) => (x <= 300 ? 0 : -height - (x - 300) * runout),
    snowAt: () => 'packed',
  });

  test.each(MODES)('%s: on the snow the sled is at exactly the height the caller gives, on any ground', (mode) => {
    const world: SnowmobileWorld = {
      heightAt: (x, y) => 40 * Math.sin(x / 260) + 30 * Math.cos(y / 210) + 0.1 * x,
      snowAt: () => 'packed',
    };
    const s = sled(world, mode, 0.6);
    let checked = 0;
    drive(s, pedals(0.7, 0, 0.15), 10, world, () => {
      expect(s.ground).toBe(world.heightAt(s.x, s.y));
      expect(s.z).toBeGreaterThanOrEqual(s.ground);
      expect(s.clearance).toBe(s.z - s.ground);
      if (s.status === 'riding') {
        checked++;
        expect(s.z).toBe(s.ground);
        expect(s.air).toBe(0);
      }
    });
    expect(checked).toBeGreaterThan(250);
    expect(s.odometer).toBeGreaterThan(800);
  });

  test.each(MODES)('%s: a kicker throws the sled into the air and it comes back down on the snow', (mode) => {
    const world = kicker();
    const s = sled(world, mode);
    let highest = 0;
    let longest = 0;
    let driven = 0;
    const events = drive(s, GO, 4, world, () => {
      expect(s.z).toBeGreaterThanOrEqual(s.ground);
      highest = Math.max(highest, s.clearance);
      longest = Math.max(longest, s.air);
      if (s.status === 'airborne') {
        expect(s.clearance).toBeGreaterThan(0);
        // Nothing drives or stops a sled in the air.
        expect(s.spin).toBeLessThan(0.05);
        driven++;
      }
    });
    const seen = kinds(events).filter((k) => k === 'launch' || k === 'landing');
    expect(seen).toEqual(['launch', 'landing']);
    const landing = of(events, 'landing')[0];
    expect(landing.at.x).toBeGreaterThan(380);
    expect(landing.air).toBeCloseTo(longest, 1);
    expect(landing.crash).toBe(false);
    expect(highest).toBeGreaterThan(8);
    expect(longest).toBeGreaterThan(0.25);
    expect(driven).toBeGreaterThan(6);
    expect(s.status).toBe('riding');
    expect(s.jumps).toBe(1);
    expect(s.air).toBe(0);
    expect(s.z).toBe(0);
    expect(s.x).toBeGreaterThan(600);
  });

  test('a landing compresses the suspension, which settles back to rest', () => {
    const world = kicker();
    const s = sled(world);
    let deepest = 0;
    let landed = false;
    drive(s, GO, 4, world, (_, events) => {
      if (of(events, 'landing').length > 0) landed = true;
      if (landed) deepest = Math.max(deepest, s.suspension);
      expect(s.suspension).toBeGreaterThanOrEqual(0);
      expect(s.suspension).toBeLessThanOrEqual(1);
    });
    expect(deepest).toBeGreaterThan(SNOWMOBILE.suspensionRest + 0.1);
    drive(s, IDLE, 3, plane());
    expect(s.suspension).toBeCloseTo(SNOWMOBILE.suspensionRest, 2);
  });

  test('in the air the nose follows the flight and the suspension hangs', () => {
    const world = cliff(60);
    const s = atSpeed(world);
    let nose = 0;
    let hang = 1;
    drive(s, GO, 1.4, world, () => {
      if (s.status !== 'airborne') return;
      nose = Math.min(nose, s.pitch);
      hang = Math.min(hang, s.suspension);
    });
    expect(nose).toBeLessThan(-0.05);
    expect(hang).toBeLessThan(SNOWMOBILE.suspensionRest - 0.1);
  });

  test('coming down at the same rate, a slope that falls away under the sled is a softer landing than the flat', () => {
    const land = (east: number): Extract<SnowmobileEvent, { kind: 'landing' }> => {
      const world = plane('packed', east);
      const s = atSpeed(world);
      // A sled a moment from touching down, going east at speed and falling.
      s.status = 'airborne';
      s.air = 0.5;
      s.z = world.heightAt(s.x, s.y) + 4;
      s.vz = -190;
      const landing = of(drive(s, IDLE, 0.3, world), 'landing')[0];
      expect(landing).toBeDefined();
      expect(landing.air).toBeGreaterThan(0.5);
      return landing;
    };
    const flat = land(0);
    const slope = land(-0.55);
    expect(flat.strength).toBeGreaterThan(0.6);
    expect(flat.crash).toBe(false);
    expect(slope.strength).toBeLessThan(0.2);
    expect(slope.hard).toBe(false);
  });

  test('a long drop is a hard landing in arcade and a crash in simulation lite, which gets up again', () => {
    const world = cliff(120);
    const arcade = atSpeed(world, 'arcade');
    const fell = of(drive(arcade, GO, 2.5, world), 'landing')[0];
    expect(fell.hard).toBe(true);
    expect(fell.crash).toBe(false);
    expect(fell.strength).toBe(1);
    expect(arcade.status).toBe('riding');
    expect(arcade.crashes).toBe(0);
    // It costs speed all the same.
    expect(arcade.x).toBeGreaterThan(450);

    const sim = atSpeed(world, 'sim-lite');
    const events: SnowmobileEvent[] = [];
    let downFor = 0;
    events.push(...drive(sim, GO, 5, world, () => {
      if (sim.status !== 'crashed') return;
      downFor += DT;
      expect(sim.speed).toBe(0);
      expect(sim.z).toBe(sim.ground);
    }));
    const landing = of(events, 'landing')[0];
    expect(landing.crash).toBe(true);
    expect(sim.crashes).toBe(1);
    expect(downFor).toBeGreaterThan(SNOWMOBILE_MODE['sim-lite'].crashSeconds - 0.1);
    expect(downFor).toBeLessThan(SNOWMOBILE_MODE['sim-lite'].crashSeconds + 0.1);
    expect(of(events, 'recovered').map((e) => e.from)).toEqual(['crashed']);
    expect(sim.status).toBe('riding');
    expect(sim.forward).toBeGreaterThan(50);
  });

  test('ripples a sled rides over are not jumps', () => {
    const world: SnowmobileWorld = { heightAt: (x, y) => 2.5 * Math.sin(x / 40) + 1.5 * Math.cos(y / 33), snowAt: () => 'packed' };
    const s = sled(world, 'arcade', 0.3);
    const events = drive(s, GO, 8, world);
    expect(of(events, 'launch')).toEqual([]);
    expect(of(events, 'landing')).toEqual([]);
    expect(s.jumps).toBe(0);
  });

  test('a sharp bump taken on the snow is a jolt, and only one at a time', () => {
    // A kink in the snow too small to throw the sled: 0.12 up, then 0.12 down, at a walking pace.
    const world: SnowmobileWorld = { heightAt: (x) => 6 * Math.abs(Math.sin(x / 50)), snowAt: () => 'packed' };
    const s = sled(world);
    const events = drive(s, GO, 5, world);
    const rough = of(events, 'rough');
    expect(rough.length).toBeGreaterThan(1);
    expect(rough.length).toBeLessThanOrEqual(Math.ceil(5 / SNOWMOBILE.roughQuiet));
    for (const e of rough) expect(e.strength).toBeGreaterThan(0);
  });

  test.each(MODES)('%s: a bottomless drop, a spike and a height that is not a number are all survived', (mode) => {
    const rng = new Rng(`sled-heights-${mode}`);
    let call = 0;
    const world: SnowmobileWorld = {
      heightAt: (x, y) => {
        call++;
        if (x > 900 && x < 1500) return -1e7;
        if (call % 37 === 0) return Number.NaN;
        if (call % 101 === 0) return Infinity;
        if (call % 211 === 0) return 5000;
        return 12 * Math.sin(x / 70) + 9 * Math.cos(y / 55);
      },
      snowAt: () => SNOWS[call % 3],
    };
    const s = sled(world, mode);
    let longest = 0;
    for (let i = 0; i < 1500; i++) {
      const dt = rng.pick([1 / 30, 1 / 60, 1 / 20, 1 / 144]);
      const events = stepSnowmobile(s, pedals(rng.next(), rng.chance(0.2) ? rng.next() : 0, rng.range(-1, 1)), world, dt).events;
      longest = Math.max(longest, s.air);
      expect(numbersOf(s).every(Number.isFinite), JSON.stringify(s)).toBe(true);
      expect(s.z).toBeGreaterThanOrEqual(s.ground);
      expect(s.clearance).toBeLessThanOrEqual(SNOWMOBILE.maxClearance + 1e-6);
      expect(s.air).toBeLessThanOrEqual(SNOWMOBILE.maxAir + 1e-9);
      expect(s.speed).toBeLessThanOrEqual(SNOWMOBILE.maxSpeed + 1e-6);
      expect(Math.abs(s.vz)).toBeLessThanOrEqual(SNOWMOBILE.maxFall);
      for (const e of events) {
        expect(Number.isFinite(e.at.x) && Number.isFinite(e.at.y)).toBe(true);
        expect(e.strength).toBeGreaterThanOrEqual(0);
        expect(e.strength).toBeLessThanOrEqual(1);
      }
    }
    expect(longest).toBeGreaterThan(0.2);
  });

  test('a fall that never meets the snow is ended, and not as a crash', () => {
    // The snow drops away as fast as the sled can fall after it.
    let floor = -60;
    const world: SnowmobileWorld = { heightAt: (x) => (x <= 300 ? 0 : floor), snowAt: () => 'packed' };
    const s = atSpeed(world, 'sim-lite');
    const events: SnowmobileEvent[] = [];
    let longest = 0;
    for (let i = 0; i < 30 * 7; i++) {
      if (s.status === 'airborne') floor = s.z - 100;
      events.push(...stepSnowmobile(s, GO, world, DT).events);
      longest = Math.max(longest, s.air);
      expect(s.clearance).toBeLessThanOrEqual(SNOWMOBILE.maxClearance + 1e-6);
    }
    expect(longest).toBeGreaterThan(SNOWMOBILE.maxAir - 0.1);
    expect(longest).toBeLessThanOrEqual(SNOWMOBILE.maxAir + 1e-9);
    const landings = of(events, 'landing');
    expect(landings.length).toBeGreaterThan(0);
    expect(landings[0].crash).toBe(false);
  });

  test.each(MODES)('%s: snow that stands up like a wall stops the sled instead of lifting it', (mode) => {
    const world: SnowmobileWorld = { heightAt: (x) => (x >= 200 ? 90 : 0), snowAt: () => 'packed' };
    const s = sled(world, mode);
    const events = drive(s, GO, 4, world, () => {
      expect(s.x).toBeLessThan(200);
      expect(s.z).toBeLessThan(1);
    });
    const hits = of(events, 'impact');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].what).toBe('terrain');
    expect(hits[0].normal.x).toBeCloseTo(-1);
  });
});

describe('solid things', () => {
  /** A wall across the way from x=200, `thick` deep, that only knows whether a point is inside it. */
  function wall(thick: number, calls?: { from: Vec; to: Vec }[]): SnowmobileWorld {
    return {
      ...plane(),
      solid: (from, to) => {
        calls?.push({ from: { ...from }, to: { ...to } });
        return to.x >= 200 && to.x <= 200 + thick && to.x > from.x ? { normal: { x: -1, y: 0 }, kind: 'wall' } : null;
      },
    };
  }

  test.each([1 / 30, 1 / 12, SNOWMOBILE.maxFrame])('a thin wall is never stepped over, in frames of %f seconds', (dt) => {
    const calls: { from: Vec; to: Vec }[] = [];
    const world = wall(SNOWMOBILE.sweep + 0.5, calls);
    for (const mode of MODES) {
      const s = sled(world, mode);
      drive(s, GO, 5, world, () => expect(s.x).toBeLessThan(200), dt);
      expect(s.x).toBeGreaterThan(190);
    }
    expect(calls.length).toBeGreaterThan(50);
    for (const { from, to } of calls) expect(Math.hypot(to.x - from.x, to.y - from.y)).toBeLessThanOrEqual(SNOWMOBILE.sweep + 1e-9);
  });

  test.each(MODES)('%s: a slow touch is a bump the sled can back away from', (mode) => {
    const world = wall(30);
    const s = sled(world, mode, EAST, { x: 170, y: 0 });
    const events = drive(s, pedals(0.5), 2, world);
    const hits = of(events, 'impact');
    expect(hits).toHaveLength(1);
    expect(hits[0].crash).toBe(false);
    expect(hits[0].what).toBe('wall');
    expect(hits[0].normal).toEqual({ x: -1, y: 0 });
    expect(hits[0].strength).toBeGreaterThan(0);
    expect(hits[0].strength).toBeLessThan(1);
    expect(s.status).toBe('riding');
    expect(s.bumps).toBe(1);
    expect(s.crashes).toBe(0);
    expect(s.x).toBeLessThan(200);
    expect(s.x).toBeGreaterThan(195);
    // Leaning on it is not a string of new hits.
    expect(of(drive(s, GO, 2, world), 'impact')).toEqual([]);
    drive(s, BRAKE, 2.5, world);
    expect(s.x).toBeLessThan(150);
  });

  test.each(MODES)('%s: a glancing touch slides the sled along the wall', (mode) => {
    const world = wall(30);
    const s = sled(world, mode, 0.5, { x: 150, y: 0 });
    const events = drive(s, pedals(0.35), 4, world, () => expect(s.x).toBeLessThan(200));
    expect(of(events, 'impact').every((e) => !e.crash)).toBe(true);
    expect(s.status).toBe('riding');
    expect(s.y).toBeGreaterThan(50);
    expect(s.vy).toBeGreaterThan(20);
    // It has come round to run along the wall.
    expect(s.heading).toBeCloseTo(DOWN_MAP, 1);
  });

  test.each(MODES)('%s: a fast hit is a crash that stops the sled, keeps it down for a while and then lets it go', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    const world = wall(30);
    const s = sled(world, mode);
    let downFor = 0;
    let where: Vec | null = null;
    const events = drive(s, GO, 2 + T.crashSeconds + 0.5, world, () => {
      if (s.status !== 'crashed') return;
      where ??= { x: s.x, y: s.y };
      downFor += DT;
      // Whatever is held, a crashed sled goes nowhere.
      expect({ x: s.x, y: s.y }).toEqual(where);
      expect(s.speed).toBe(0);
    });
    // One crash. With the throttle still held it noses back into the wall afterwards, and that is only a bump.
    const hits = of(events, 'impact');
    expect(hits.filter((e) => e.crash)).toHaveLength(1);
    expect(hits[0].crash).toBe(true);
    expect(hits[0].strength).toBe(1);
    expect(s.crashes).toBe(1);
    expect(downFor).toBeGreaterThan(T.crashSeconds - 0.05);
    expect(downFor).toBeLessThan(T.crashSeconds + 0.05);
    expect(of(events, 'recovered').map((e) => e.from)).toEqual(['crashed']);
    expect(kinds(events).indexOf('recovered')).toBeGreaterThan(kinds(events).indexOf('impact'));
    expect(s.status).toBe('riding');
    expect(where!.x).toBeLessThan(200);
    // And it can be backed out.
    drive(s, BRAKE, 2.5, world);
    expect(s.x).toBeLessThan(170);
  });

  test('simulation lite crashes at a speed arcade bumps at', () => {
    const between = (SNOWMOBILE_MODE.arcade.crashSpeed + SNOWMOBILE_MODE['sim-lite'].crashSpeed) / 2;
    const world = wall(30);
    const results = MODES.map((mode) => {
      const s = sled(world, mode, EAST, { x: 190, y: 0 });
      s.vx = between;
      const hit = of(drive(s, IDLE, 0.3, world), 'impact')[0];
      return { crash: hit.crash, status: s.status };
    });
    expect(results[0]).toEqual({ crash: false, status: 'riding' });
    expect(results[1]).toEqual({ crash: true, status: 'crashed' });
  });

  test('a hit the sled is already moving away from does not hold it', () => {
    // A caller that reports an overlap every time, facing the way the sled is going.
    const world: SnowmobileWorld = { ...plane(), solid: () => ({ normal: { x: 1, y: 0 }, kind: 'overlap' }) };
    const s = sled(world);
    const events = drive(s, GO, 2, world);
    expect(of(events, 'impact')).toEqual([]);
    expect(s.x).toBeGreaterThan(100);
  });

  test('a hit with no usable normal is taken head on', () => {
    for (const normal of [{ x: 0, y: 0 }, { x: Number.NaN, y: 1 }, undefined as unknown as Vec]) {
      const world: SnowmobileWorld = { ...plane(), solid: (_, to) => (to.x >= 200 ? ({ normal, kind: 'post' } as SnowmobileSolid) : null) };
      const s = sled(world, 'arcade', 0.3, { x: 150, y: 0 });
      const events = drive(s, pedals(0.4), 3, world, () => expect(s.x).toBeLessThan(200));
      const hit = of(events, 'impact')[0];
      expect(hit.normal.x).toBeLessThan(0);
      expect(Math.hypot(hit.normal.x, hit.normal.y)).toBeCloseTo(1);
      expect(numbersOf(s).every(Number.isFinite)).toBe(true);
    }
  });

  test('a sled struck in the air is brought down where it was hit', () => {
    const world: SnowmobileWorld = {
      heightAt: (x) => (x > 300 && x <= 380 ? (x - 300) * 0.5 : 0),
      snowAt: () => 'packed',
      solid: (from, to) => (to.x >= 420 && to.x > from.x ? { normal: { x: -1, y: 0 }, kind: 'tree' } : null),
    };
    const s = sled(world);
    let struckHigh = false;
    const events = drive(s, GO, 5, world, (_, now) => {
      if (of(now, 'impact').some((e) => e.crash)) struckHigh = s.clearance > 1;
      expect(s.x).toBeLessThan(420);
      expect(s.z).toBeGreaterThanOrEqual(s.ground);
    });
    expect(of(events, 'impact')[0].crash).toBe(true);
    expect(struckHigh).toBe(true);
    expect(of(events, 'recovered')).toHaveLength(1);
    expect(s.z).toBe(0);
    expect(s.status).toBe('riding');
  });
});

describe('permission', () => {
  /** Everything from x=200 east is closed. */
  function closure(asked?: Vec[]): SnowmobileWorld {
    return {
      ...plane(),
      blocked: (_, to) => {
        asked?.push({ ...to });
        return to.x >= 200 ? 'closed' : null;
      },
    };
  }

  test.each(MODES)('%s: a refusal stops the sled at the line, is never a crash, and is said once', (mode) => {
    const world = closure();
    const s = sled(world, mode);
    const events = drive(s, GO, 5, world, () => {
      expect(s.x).toBeLessThan(200);
      expect(s.status).toBe('riding');
    }, 1 / 12);
    const refusals = of(events, 'blocked');
    expect(refusals).toHaveLength(1);
    expect(refusals[0].reason).toBe('closed');
    expect(refusals[0].strength).toBeGreaterThan(0.5);
    expect(of(events, 'impact')).toEqual([]);
    expect(s.crashes).toBe(0);
    expect(s.x).toBeGreaterThan(195);
    expect(s.speed).toBeLessThan(5);
    // Backed off and driven at it again, it is said again.
    drive(s, BRAKE, 2.5, world);
    expect(s.x).toBeLessThan(170);
    expect(of(drive(s, GO, 3, world), 'blocked')).toHaveLength(1);
  });

  test.each(MODES)('%s: met at an angle, the sled is turned along the line and keeps going', (mode) => {
    const asked: Vec[] = [];
    const world = closure(asked);
    const s = sled(world, mode, 0.6, { x: 100, y: 0 });
    const events = drive(s, pedals(0.6), 4, world, () => expect(s.x).toBeLessThan(200));
    expect(of(events, 'blocked')).toHaveLength(1);
    expect(s.y).toBeGreaterThan(150);
    expect(s.vy).toBeGreaterThan(20);
    expect(asked.length).toBeGreaterThan(100);
  });

  test('steering picks the side when a line is met square on', () => {
    const left = sled(closure(), 'arcade', EAST, { x: 190, y: 0 });
    drive(left, pedals(1, 0, -1), 1.2, closure(), () => expect(left.x).toBeLessThan(200));
    const right = sled(closure(), 'arcade', EAST, { x: 190, y: 0 });
    drive(right, pedals(1, 0, 1), 1.2, closure(), () => expect(right.x).toBeLessThan(200));
    expect(left.y).toBeLessThan(-10);
    expect(right.y).toBeGreaterThan(10);
    expect(left.y).toBeCloseTo(-right.y, 6);
    // With the bars straight it does not pick a side for the rider: it stops at the line.
    const square = sled(closure(), 'arcade', EAST, { x: 190, y: 0 });
    drive(square, GO, 3, closure());
    expect(square.y).toBe(0);
    expect(square.heading).toBe(0);
  });

  test('permission is asked before collision, and a corner with no way out just stops the sled', () => {
    const order: string[] = [];
    const world: SnowmobileWorld = {
      ...plane(),
      blocked: (_, to) => {
        order.push('blocked');
        return to.x >= 200 ? 'edge of the map' : null;
      },
      solid: (from, to) => {
        order.push('solid');
        return Math.abs(to.y) > 3 && Math.abs(to.y) > Math.abs(from.y) ? { normal: { x: 0, y: -Math.sign(to.y) }, kind: 'building' } : null;
      },
    };
    const s = sled(world);
    const events = drive(s, GO, 4, world, () => {
      expect(s.x).toBeLessThan(200);
      expect(Math.abs(s.y)).toBeLessThanOrEqual(3);
    });
    expect(order[0]).toBe('blocked');
    expect(of(events, 'blocked')[0].reason).toBe('edge of the map');
    expect(s.status).toBe('riding');
    expect(s.speed).toBeLessThan(5);
    expect(numbersOf(s).every(Number.isFinite)).toBe(true);
  });

  test.each(MODES)('%s: a sled a closure comes down around can drive out of it, and not back in', (mode) => {
    let closed = false;
    const world: SnowmobileWorld = { ...plane(), blocked: (_, to) => (closed && to.x >= 200 ? 'closed' : null) };
    const s = sled(world, mode, Math.PI, { x: 420, y: 0 });
    closed = true;
    // Pointed west, out of it. It is told where it is, and it is not held there.
    const leaving = drive(s, GO, 3, world);
    expect(of(leaving, 'blocked').length).toBeGreaterThan(0);
    expect(of(leaving, 'blocked')[0].reason).toBe('closed');
    expect(s.x).toBeLessThan(150);
    expect(s.status).toBe('riding');
    // Turned round and driven back at it, the line holds.
    seatSnowmobile(s, world, { x: 100, y: 0 }, EAST);
    drive(s, GO, 4, world, () => expect(s.x).toBeLessThan(200));
    expect(s.x).toBeGreaterThan(195);
  });

  test('a world with no collision and no permission is open snow', () => {
    const s = sled(plane());
    const events = drive(s, GO, 3, plane());
    expect(kinds(events)).toEqual(['engine']);
    expect(s.x).toBeGreaterThan(500);
  });
});

describe('bogging down and getting out', () => {
  /** Deep snow up an ordinary pitch: more than the track can climb from a crawl. */
  const climb = plane('deep', 0.42);

  /** A sled that has just dug itself in with the throttle open, at the frame it happened. */
  function bogged(mode: SnowmobileMode): SnowmobileState {
    const s = sled(climb, mode);
    const events: SnowmobileEvent[] = [];
    for (let i = 0; i < 150 && s.status !== 'bogged'; i++) events.push(...stepSnowmobile(s, GO, climb, DT).events);
    expect(of(events, 'bog')).toHaveLength(1);
    expect(of(events, 'rock')).toEqual([]);
    expect(s.status).toBe('bogged');
    return s;
  }

  /** Brake, then throttle, then brake, each held for `beat` seconds, until free or out of time. */
  function rockOut(s: SnowmobileState, beat: number, seconds = 12, dt = DT): { shoves: number; events: SnowmobileEvent[] } {
    const events: SnowmobileEvent[] = [];
    for (let i = 0; i * dt < seconds && s.status === 'bogged'; i++) {
      const back = Math.floor((i * dt) / beat) % 2 === 0;
      events.push(...stepSnowmobile(s, back ? BRAKE : GO, climb, dt).events);
    }
    return { shoves: of(events, 'rock').length, events };
  }

  test.each(MODES)('%s: a sled asked to climb deep snow from a crawl digs itself in, with warning', (mode) => {
    const s = sled(climb, mode);
    const meter: number[] = [];
    let spunFirst = false;
    const events: SnowmobileEvent[] = [];
    drive(s, GO, 4, climb, (_, now) => {
      events.push(...now);
      if (s.status === 'riding') meter.push(s.bog);
      if (of(now, 'traction').length > 0 && s.status === 'riding') spunFirst = true;
    });
    expect(spunFirst).toBe(true);
    expect(kinds(events).filter((k) => k === 'bog')).toHaveLength(1);
    // The meter climbs over a second or more before the sled is stuck: there is time to see it coming.
    expect(meter.length * DT).toBeGreaterThan(1);
    expect(meter.filter((b) => b > 0.25 && b < 1).length).toBeGreaterThan(8);
    for (let i = 1; i < meter.length; i++) expect(meter[i]).toBeGreaterThanOrEqual(meter[i - 1]);
    expect(s.status).toBe('bogged');
    expect(s.bog).toBe(1);
    expect(s.speed).toBe(0);
  });

  test.each(MODES)('%s: speed keeps a sled on top: deep snow on the flat never bogs it, from a standstill or at a run', (mode) => {
    const world = plane('deep');
    const s = sled(world, mode);
    let worst = 0;
    const events = [
      ...drive(s, GO, 8, world, () => (worst = Math.max(worst, s.bog))),
      ...drive(s, pedals(0.5, 0, 0.6), 6, world, () => (worst = Math.max(worst, s.bog))),
      ...drive(s, IDLE, 4, world),
      ...drive(s, GO, 4, world, () => (worst = Math.max(worst, s.bog))),
    ];
    expect(of(events, 'bog')).toEqual([]);
    expect(worst).toBeLessThan(0.3);
    expect(s.bog).toBe(0);
    expect(s.status).toBe('riding');
  });

  test.each(MODES)('%s: a sled stopped in deep snow with the throttle shut does not sink', (mode) => {
    const s = sled(climb, mode);
    drive(s, IDLE, 20, climb);
    expect(s.bog).toBe(0);
    expect(s.status).toBe('riding');
  });

  test.each(MODES)('%s: easing it along on a little throttle, or backing it out, does not dig it in', (mode) => {
    // Too little throttle to climb: the sled sits there, and the track is not working hard enough to sink.
    const eased = sled(climb, mode);
    const sat = drive(eased, pedals(0.3), 20, climb);
    expect(of(sat, 'bog')).toEqual([]);
    expect(eased.bog).toBe(0);
    expect(eased.x).toBeLessThan(5);
    // Backing up through deep snow on the flat, from a standstill and for as long as it likes.
    const flat = plane('deep');
    const backed = sled(flat, mode);
    let worst = 0;
    const events = drive(backed, BRAKE, 10, flat, () => (worst = Math.max(worst, backed.bog)));
    expect(of(events, 'bog')).toEqual([]);
    expect(worst).toBeLessThan(0.4);
    expect(backed.bog).toBe(0);
    expect(backed.x).toBeLessThan(-150);
  });

  test.each(MODES)('%s: a sled held at a line it may not cross does not dig in while it is told so', (mode) => {
    const world: SnowmobileWorld = { ...plane('deep'), blocked: (_, to) => (to.x >= 60 ? 'closed' : null) };
    const s = sled(world, mode, EAST, { x: 40, y: 0 });
    const events = drive(s, GO, 12, world, () => expect(s.x).toBeLessThan(60));
    expect(of(events, 'bog')).toEqual([]);
    expect(s.status).toBe('riding');
    expect(s.x).toBeGreaterThan(59);
    expect(of(events, 'blocked')).toHaveLength(1);
  });

  test.each(MODES)('%s: a run-up carries it through deep snow that stops it from a crawl', (mode) => {
    // A flat packed run-in, then a short deep climb, then packed again.
    const world: SnowmobileWorld = {
      heightAt: (x) => Math.min(Math.max(0, x - 400), 110) * 0.42,
      snowAt: (x) => (x > 400 && x < 510 ? 'deep' : 'packed'),
    };
    const slow = sled(world, mode, EAST, { x: 405, y: 0 });
    expect(of(drive(slow, GO, 6, world), 'bog')).toHaveLength(1);
    expect(slow.x).toBeLessThan(510);
    const fast = sled(world, mode);
    expect(of(drive(fast, GO, 6, world), 'bog')).toEqual([]);
    expect(fast.x).toBeGreaterThan(700);
    expect(fast.status).toBe('riding');
  });

  test.each(MODES)('%s: a bogged sled goes nowhere, and no input never frees it', (mode) => {
    const s = bogged(mode);
    const where = { x: s.x, y: s.y, z: s.z };
    const events = drive(s, IDLE, 30, climb, () => expect({ x: s.x, y: s.y, z: s.z }).toEqual(where));
    expect(events).toEqual([]);
    expect(s.status).toBe('bogged');
    expect(s.rock).toBe(0);
    // Steering alone is not a way out either.
    drive(s, pedals(0, 0, 1), 5, climb);
    expect(s.status).toBe('bogged');
    expect({ x: s.x, y: s.y }).toEqual({ x: where.x, y: where.y });
  });

  test('rocking it frees it: three shoves in arcade, five in simulation lite', () => {
    const counts = MODES.map((mode) => {
      const s = bogged(mode);
      const { shoves, events } = rockOut(s, 0.4);
      const rocks = of(events, 'rock');
      expect(rocks.map((e) => e.dir)).toEqual(rocks.map((_, i) => (i % 2 === 0 ? -1 : 1)));
      for (let i = 1; i < rocks.length; i++) expect(rocks[i].strength).toBeGreaterThan(rocks[i - 1].strength);
      expect(kinds(events)[kinds(events).length - 1]).toBe('recovered');
      expect(of(events, 'recovered').map((e) => e.from)).toEqual(['bogged']);
      expect(s.status).toBe('riding');
      expect(s.bog).toBeLessThanOrEqual(SNOWMOBILE.bogAfter);
      return shoves;
    });
    expect(counts).toEqual([3, 5]);
  });

  test.each(MODES)('%s: it comes out the way of the last shove, and has a moment before it can dig in again', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    const s = bogged(mode);
    const { events } = rockOut(s, 0.4);
    const last = of(events, 'rock').pop()!;
    expect(Math.sign(s.forward)).toBe(last.dir);
    expect(Math.abs(s.forward)).toBeGreaterThan(T.rockKick * 0.8);
    expect(s.reverse).toBe(last.dir < 0);
    expect(s.firm).toBeGreaterThan(T.firm - 0.1);
    // Flat out up the same hill again, it does not sink while that moment lasts.
    const again = drive(s, last.dir > 0 ? GO : BRAKE, T.firm - 0.2, climb);
    expect(of(again, 'bog')).toEqual([]);
    expect(s.status).toBe('riding');
  });

  test.each(MODES)('%s: mashing the pedals faster than the sled can rock does not count for more', (mode) => {
    const s = bogged(mode);
    const { shoves, events } = rockOut(s, 1 / 60, 0.5, 1 / 60);
    expect(shoves).toBeLessThanOrEqual(Math.ceil(0.5 / SNOWMOBILE.rockBeat));
    expect(shoves).toBeGreaterThan(0);
    // And it is not punished: the progress stays.
    expect(s.status === 'bogged' ? s.rock : 1).toBeGreaterThan(0.2);
    expect(of(events, 'bog')).toEqual([]);
  });

  test.each(MODES)('%s: just holding the throttle gets it out in the end, slower than rocking', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    const rocked = bogged(mode);
    let rockedFor = 0;
    for (; rocked.status === 'bogged' && rockedFor < 30; rockedFor += DT) stepSnowmobile(rocked, Math.floor(rockedFor / 0.4) % 2 === 0 ? BRAKE : GO, climb, DT);
    const held = bogged(mode);
    let heldFor = 0;
    const events: SnowmobileEvent[] = [];
    for (; held.status === 'bogged' && heldFor < 30; heldFor += DT) events.push(...stepSnowmobile(held, GO, climb, DT).events);
    expect(held.status).toBe('riding');
    // The pedal that dug it in is never a shove of its own.
    expect(of(events, 'rock')).toEqual([]);
    expect(of(events, 'recovered')).toHaveLength(1);
    expect(heldFor).toBeCloseTo(1 / T.rockHold, 0);
    expect(heldFor).toBeGreaterThan(rockedFor * 3);
    expect(held.forward).toBeGreaterThan(0);
  });

  test.each(MODES)('%s: letting go and trying the same pedal again is a shove too', (mode) => {
    const s = bogged(mode);
    const events: SnowmobileEvent[] = [];
    let t = 0;
    for (; s.status === 'bogged' && t < 30; t += DT) events.push(...stepSnowmobile(s, Math.floor(t / 0.3) % 2 === 0 ? IDLE : GO, climb, DT).events);
    const rocks = of(events, 'rock');
    expect(rocks.length).toBeGreaterThanOrEqual(2);
    expect(rocks.every((e) => e.dir === 1)).toBe(true);
    expect(s.status).toBe('riding');
    expect(t).toBeLessThan(0.5 / SNOWMOBILE_MODE[mode].rockHold);
  });

  test.each(MODES)('%s: recovering by hand frees it at once, and does nothing to a sled that is not stuck', (mode) => {
    const s = bogged(mode);
    const where = { x: s.x, y: s.y };
    const event = recoverSnowmobile(s);
    expect(event).toMatchObject({ kind: 'recovered', from: 'bogged', at: where });
    expect(s.status).toBe('riding');
    expect(s.bog).toBe(0);
    expect(s.speed).toBe(0);
    expect({ x: s.x, y: s.y }).toEqual(where);
    expect(recoverSnowmobile(s)).toBeNull();
    // It drives away downhill.
    drive(s, BRAKE, 3, climb);
    expect(s.x).toBeLessThan(where.x - 40);
  });

  test('recovering by hand also rights a crashed or a rolled sled without the wait', () => {
    const wall: SnowmobileWorld = { ...plane(), solid: (from, to) => (to.x >= 200 && to.x > from.x ? { normal: { x: -1, y: 0 }, kind: 'wall' } : null) };
    const crashed = sled(wall, 'sim-lite');
    drive(crashed, GO, 2, wall, () => {
      if (crashed.status === 'crashed' && crashed.down > 1) expect(recoverSnowmobile(crashed)).toMatchObject({ from: 'crashed' });
    });
    expect(crashed.crashes).toBe(1);
    expect(crashed.status).toBe('riding');

    const sidehill = plane('packed', 0, -1.15);
    const rolled = sled(sidehill, 'sim-lite');
    for (let i = 0; i < 200 && rolled.status !== 'tipped'; i++) stepSnowmobile(rolled, pedals(0.3), sidehill, DT);
    expect(rolled.status).toBe('tipped');
    expect(recoverSnowmobile(rolled)).toMatchObject({ kind: 'recovered', from: 'tipped' });
    expect(rolled.status).toBe('riding');
    expect(rolled.tipped).toBe(0);
    expect(rolled.tilt).toBe(0);
  });

  test('arcade is the more forgiving of the two all the way through', () => {
    const a = SNOWMOBILE_MODE.arcade;
    const sim = SNOWMOBILE_MODE['sim-lite'];
    expect(a.bogRate).toBeLessThan(sim.bogRate);
    expect(a.bogSpeed).toBeLessThan(sim.bogSpeed);
    expect(a.rockGain).toBeGreaterThan(sim.rockGain);
    expect(a.rockHold).toBeGreaterThan(sim.rockHold);
    expect(a.crashSpeed).toBeGreaterThan(sim.crashSpeed);
    expect(a.crashLanding).toBeGreaterThan(sim.crashLanding);
    expect(a.crashSeconds).toBeLessThan(sim.crashSeconds);
    expect(a.sideGrip).toBeGreaterThan(sim.sideGrip);
    expect(a.throttleUp).toBeGreaterThan(sim.throttleUp);
    const stuck = MODES.map((mode) => {
      const s = sled(climb, mode);
      let t = 0;
      drive(s, GO, 6, climb, () => {
        if (s.status === 'riding') t += DT;
      });
      return t;
    });
    expect(stuck[0]).toBeGreaterThan(stuck[1]);
  });

  test.each(MODES)('%s: the same stall and the same rocking end the same way every time', (mode) => {
    const once = (): SnowmobileState => {
      const s = bogged(mode);
      rockOut(s, 0.33);
      drive(s, GO, 2, climb);
      return s;
    };
    expect(once()).toEqual(once());
  });
});

describe('arcade and simulation lite', () => {
  test('arcade answers the controls sooner and turns tighter', () => {
    const world = plane();
    const [arcade, sim] = MODES.map((mode) => {
      const s = sled(world, mode);
      drive(s, GO, 0.2, world);
      const throttle = s.throttle;
      drive(s, GO, 2, world);
      const from = s.heading;
      drive(s, pedals(1, 0, 1), 1, world);
      return { throttle, turned: s.heading - from };
    });
    expect(arcade.throttle).toBeGreaterThan(sim.throttle + 0.1);
    expect(arcade.turned).toBeGreaterThan(sim.turned + 0.15);
  });

  test('arcade can swing the sled in the air; simulation lite barely', () => {
    const world: SnowmobileWorld = { heightAt: (x) => (x <= 300 ? 0 : -80), snowAt: () => 'packed' };
    const swung = MODES.map((mode) => {
      const s = atSpeed(world, mode);
      for (let i = 0; i < 240 && s.status !== 'airborne'; i++) stepSnowmobile(s, GO, world, 1 / 120);
      expect(s.status).toBe('airborne');
      const from = s.heading;
      for (let i = 0; i < 30 && s.status === 'airborne'; i++) stepSnowmobile(s, pedals(1, 0, 1), world, 1 / 120);
      expect(s.status).toBe('airborne');
      // The sled turns; where it is going does not.
      expect(Math.abs(s.vy)).toBeLessThan(1e-6);
      expect(s.slip).toBeLessThan(-5);
      return s.heading - from;
    });
    expect(swung[0]).toBeGreaterThan(0.1);
    expect(swung[1]).toBeGreaterThan(0);
    expect(swung[1]).toBeLessThan(swung[0] * 0.5);
  });

  test('the mode can be changed while driving, and the next step uses it', () => {
    const world = plane('packed', 0, -1.15);
    const s = sled(world, 'arcade');
    drive(s, pedals(0.3), 3, world);
    expect(s.status).toBe('riding');
    s.mode = 'sim-lite';
    expect(of(drive(s, pedals(0.3), 4, world), 'tip')).toHaveLength(1);
    // A mode nobody has heard of drives as arcade.
    const odd = sled(plane());
    odd.mode = 'expert' as SnowmobileMode;
    drive(odd, GO, 8, plane());
    expect(odd.forward).toBeCloseTo(SNOWMOBILE_MODE.arcade.topSpeed, 0);
  });
});

describe('inputs and hand-overs', () => {
  test('inputs out of range are clamped and anything that is not a number is no input', () => {
    const world = plane();
    const wild = sled(world);
    drive(wild, pedals(7, -3, 0), 8, world);
    const full = sled(world);
    drive(full, GO, 8, world);
    expect(wild).toEqual(full);
    const hard = sled(world);
    drive(hard, pedals(1, 0, 40), 2, world);
    const lock = sled(world);
    drive(lock, pedals(1, 0, 1), 2, world);
    expect(hard).toEqual(lock);
    const none = sled(world);
    const events = drive(none, pedals(Number.NaN, Number.NaN, Number.NaN), 3, world);
    expect(events).toEqual([]);
    expect(none.x).toBe(0);
    const other = sled(world);
    drive(other, { throttle: Infinity, brake: undefined as unknown as number, steer: -Infinity }, 3, world);
    expect(numbersOf(other).every(Number.isFinite)).toBe(true);
    expect(other.x).toBe(0);
  });

  test('a sled whose numbers have been spoiled is put right, and one with no position is left alone', () => {
    const world = plane();
    const s = atSpeed(world);
    s.vx = Number.NaN;
    s.heading = Infinity;
    s.z = Number.NaN;
    s.suspension = Number.NaN;
    drive(s, GO, 2, world);
    expect(numbersOf(s).every(Number.isFinite)).toBe(true);
    expect(s.forward).toBeGreaterThan(100);
    const lost = sled(world);
    lost.x = Number.NaN;
    expect(stepSnowmobile(lost, GO, world, DT)).toEqual({ events: [], moved: 0 });
  });

  test('a sled moved by hand is picked up on the snow where it now is', () => {
    const world: SnowmobileWorld = { heightAt: (x, y) => 0.3 * x + 20 * Math.sin(y / 80), snowAt: () => 'soft' };
    const s = sled(world);
    drive(s, GO, 2, world);
    s.x = 900;
    s.y = -340;
    stepSnowmobile(s, IDLE, world, DT);
    expect(s.z).toBeCloseTo(world.heightAt(s.x, s.y), 6);
    expect(s.status).toBe('riding');
    seatSnowmobile(s, world, { x: 10, y: 20 }, DOWN_MAP);
    expect({ x: s.x, y: s.y, heading: s.heading, speed: s.speed, z: s.z }).toEqual({ x: 10, y: 20, heading: DOWN_MAP, speed: 0, z: world.heightAt(10, 20) });
  });

  test('halting parks it where it is, out of whatever it was in', () => {
    const world = plane('deep', 0.42);
    const s = sled(world);
    drive(s, GO, 4, world);
    expect(s.status).toBe('bogged');
    const where = { x: s.x, y: s.y, heading: s.heading };
    haltSnowmobile(s);
    expect({ x: s.x, y: s.y, heading: s.heading }).toEqual(where);
    expect(s.status).toBe('riding');
    expect(s.bog).toBe(0);
    expect(s.speed).toBe(0);
    expect(s.throttle).toBe(0);
    drive(s, IDLE, 2, world);
    expect({ x: s.x, y: s.y }).toEqual({ x: where.x, y: where.y });
  });

  test('step reports the ground covered, and the odometer adds it up', () => {
    const world = plane();
    const s = sled(world);
    let total = 0;
    for (let i = 0; i < 90; i++) total += stepSnowmobile(s, pedals(1, 0, 0.3), world, DT).moved;
    expect(total).toBeGreaterThan(300);
    expect(s.odometer).toBeCloseTo(total, 6);
  });
});

describe('everything at once', () => {
  test.each(MODES)('%s: a long random drive through hills, trees, fences and every snow never leaves a bad number behind', (mode) => {
    const rng = new Rng(`sled-fuzz-${mode}`);
    const trees: Vec[] = [];
    for (let i = 0; i < 90; i++) trees.push({ x: rng.range(-800, 800), y: rng.range(-800, 800) });
    const inside = (p: Vec): boolean => Math.abs(p.x) < 750 && Math.abs(p.y) < 750;
    // A kicker every 600 units.
    const ridge = (x: number): number => {
      const u = Math.abs((((x % 600) + 600) % 600) - 300);
      return u < 40 ? 22 * (1 - u / 40) : 0;
    };
    const world: SnowmobileWorld = {
      heightAt: (x, y) => 45 * Math.sin(x / 210) * Math.cos(y / 170) + 6 * Math.sin((x + y) / 37) + ridge(x),
      snowAt: (x, y) => SNOWS[Math.abs(Math.floor(x / 300) + Math.floor(y / 300)) % 3],
      blocked: (_, to) => (inside(to) ? null : 'edge'),
      solid: (from, to) => {
        for (const tree of trees) {
          const d = Math.hypot(to.x - tree.x, to.y - tree.y);
          if (d < 10 && d < Math.hypot(from.x - tree.x, from.y - tree.y)) return { normal: { x: (to.x - tree.x) / (d || 1), y: (to.y - tree.y) / (d || 1) }, kind: 'tree' };
        }
        return null;
      },
    };
    const s = sled(world, mode, 1, { x: 20, y: 20 });
    const seen = new Set<string>();
    const statuses = new Set<string>();
    let input = GO;
    let still = 0;
    let backing = 0;
    for (let i = 0; i < 9000; i++) {
      // Mostly random, with just enough sense to back out of whatever has stopped it for a second.
      still = s.speed < 1 ? still + 1 : 0;
      if (still > 40 && backing <= 0) backing = 70;
      if (backing-- > 0) {
        input = pedals(0, 1, backing % 2 === 0 ? 0.8 : -0.8);
      } else if (i % 45 === 0 || backing === -1) {
        const r = rng.next();
        input = r < 0.72 ? pedals(rng.range(0.4, 1), 0, rng.range(-0.6, 0.6)) : r < 0.86 ? pedals(0, rng.next(), rng.range(-1, 1)) : r < 0.92 ? IDLE : pedals(rng.next(), rng.next(), rng.range(-1, 1));
      }
      const before = { x: s.x, y: s.y };
      const step = stepSnowmobile(s, input, world, rng.pick([1 / 30, 1 / 60, 1 / 45]));
      statuses.add(s.status);
      for (const e of step.events) {
        seen.add(e.kind);
        expect(e.strength).toBeGreaterThanOrEqual(0);
        expect(e.strength).toBeLessThanOrEqual(1);
      }
      expect(numbersOf(s).every(Number.isFinite), JSON.stringify(s)).toBe(true);
      expect(inside(s)).toBe(true);
      expect(s.z).toBeGreaterThanOrEqual(s.ground);
      expect(s.speed).toBeLessThanOrEqual(SNOWMOBILE.maxSpeed + 1e-6);
      expect(Math.hypot(s.x - before.x, s.y - before.y)).toBeLessThanOrEqual(step.moved + 1e-6);
      expect(s.bog).toBeGreaterThanOrEqual(0);
      expect(s.bog).toBeLessThanOrEqual(1);
      expect(s.suspension).toBeGreaterThanOrEqual(0);
      expect(s.suspension).toBeLessThanOrEqual(1);
      expect(Math.abs(s.heading)).toBeLessThanOrEqual(Math.PI + 1e-9);
      if (s.status === 'bogged' || s.status === 'crashed' || s.status === 'tipped') expect(s.speed).toBe(0);
    }
    expect(s.odometer).toBeGreaterThan(3000);
    for (const kind of ['engine', 'traction', 'launch', 'landing', 'impact', 'blocked', 'bog', 'recovered']) expect(seen, kind).toContain(kind);
    expect(statuses).toContain('airborne');
    expect(statuses).toContain('bogged');
    // Plain data all the way down: nothing a JSON round trip would lose (a negative zero aside).
    const plain = (v: unknown): unknown => (typeof v === 'number' ? v + 0 : v);
    expect(Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(s))).map(([k, v]) => [k, plain(v)])))
      .toEqual(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, plain(v)])));
  });

  test('on the real mountain the sled sits on the relief the terrain is drawn from', () => {
    const world: SnowmobileWorld = { heightAt: terrainHeight, snowAt: () => 'packed' };
    // From the patrol hut, up the hill.
    const s = sled(world, 'arcade', -DOWN_MAP, { x: 1078, y: 4430 });
    expect(s.z).toBe(terrainHeight(1078, 4430));
    let riding = 0;
    drive(s, pedals(0.8, 0, 0.1), 6, world, () => {
      expect(numbersOf(s).every(Number.isFinite)).toBe(true);
      expect(s.z).toBeGreaterThanOrEqual(s.ground);
      if (s.status !== 'riding') return;
      riding++;
      expect(s.z).toBe(terrainHeight(s.x, s.y));
    });
    expect(riding).toBeGreaterThan(120);
    expect(s.y).toBeLessThan(4430 - 300);
    expect(s.grade).toBeLessThan(0);
  });
});
