// Downhill momentum: carving keeps speed, a tuck pays where the hill is doing the work, the flat carries what was
// brought onto it, steep climbs stop a rider, pushes get them going, and every natural jump can be reached from rest.
// Everything runs on the real mountain and the scenarios' own snow.

import { describe, expect, test } from 'vitest';
import type { Vec } from '../src/sim/geometry';
import { add, dist, scale } from '../src/sim/geometry';
import { NATURAL_FEATURES } from '../src/sim/natural-features';
import { slopeAt } from '../src/sim/relief';
import type { RideInput } from '../src/sim/riding';
import { RIDER_PUSH, newRide, rideAccel, stepRide, tuckGain } from '../src/sim/riding';
import { FIRST_TRACKS_SEED, TOUR_SEED, createScenario } from '../src/sim/scenario';
import { SnowField, conditionsOf } from '../src/sim/snow';
import type { RiderKind } from '../src/sim/types';

const DT = 1 / 30;
const KINDS: readonly RiderKind[] = ['ski', 'board'];
/** A clean stretch of Homeward, well clear of anything to hit for the length of these runs. */
const HOMEWARD: Vec = { x: 1975, y: 1000 };
/** The base area run-out above the plaza: next to no pitch, groomed, clear to the east. */
const FLAT: Vec = { x: 1300, y: 4360 };
const ACROSS: Vec = { x: 1, y: 0 };

function field(seed = TOUR_SEED): SnowField {
  const sc = createScenario(seed);
  return new SnowField(conditionsOf(sc, sc.weatherOpening.windKmh));
}

const ask = (over: Partial<RideInput> = {}): RideInput => ({ steer: { x: 0, y: 0 }, brake: false, target: null, through: false, pace: 1, ...over });

interface Run {
  average: number;
  slowest: number;
  hits: number;
}

/** Eleven seconds from a standstill, the first three left out of the averages. */
function descend(kind: RiderKind, snow: SnowField, input: (t: number) => RideInput): Run {
  const r = newRide(kind, HOMEWARD);
  let sum = 0;
  let n = 0;
  let slowest = Infinity;
  let hits = 0;
  for (let i = 0; i < 11 / DT; i++) {
    const t = i * DT;
    if (stepRide(r, input(t), snow, DT).hit) hits++;
    if (t <= 3) continue;
    sum += r.speed;
    n++;
    slowest = Math.min(slowest, r.speed);
  }
  return { average: sum / n, slowest, hits };
}

/** Linked turns off the carve axis: edge to edge every 1.3 s, most of the way across. */
const linked = (tuck = 0) => (t: number): RideInput => ask({ carve: 0.85 * Math.sign(Math.sin((2 * Math.PI * t) / 2.6)), tuck });
const straight = (): RideInput => ask({ steer: { x: 0, y: 1 } });

describe('carving keeps momentum', () => {
  test.each(KINDS)('%s: linked carved turns keep most of a straight run’s speed, and never bog down', (kind) => {
    const snow = field();
    const line = descend(kind, snow, straight);
    const carved = descend(kind, snow, linked());
    expect(line.hits).toBe(0);
    expect(carved.hits).toBe(0);
    // Before this tuning a linked carve on skis averaged 51 against 112 straight (46 on a board): turning was a brake.
    expect(carved.average).toBeGreaterThan(line.average * 0.72);
    expect(carved.slowest).toBeGreaterThan(line.average * 0.5);
    // Turns still cost something: a carve is not faster than the fall line.
    expect(carved.average).toBeLessThan(line.average);
  });

  test.each(KINDS)('%s: in fresh First Tracks powder the same turns still run, not stick', (kind) => {
    const snow = field(FIRST_TRACKS_SEED);
    const carved = descend(kind, snow, linked());
    expect(carved.hits).toBe(0);
    expect(carved.average).toBeGreaterThan(70);
    expect(carved.slowest).toBeGreaterThan(45);
  });
});

describe('the tuck', () => {
  test.each(KINDS)('%s: takes drag off and pays off on a descent', (kind) => {
    const snow = field();
    expect(tuckGain(kind, 1)).toBeGreaterThan(kind === 'ski' ? 1.18 : 1.1);
    expect(tuckGain(kind, 0)).toBe(1);
    // At speed on a pitch the hill pulls harder against less drag.
    expect(rideAccel(kind, 90, 0.45, 'groomed', 0, false, undefined, 1)).toBeGreaterThan(rideAccel(kind, 90, 0.45, 'groomed', 0, false) + 1);
    expect(descend(kind, snow, linked(1)).average).toBeGreaterThan(descend(kind, snow, linked(0)).average);
  });

  test.each(KINDS)('%s: is not an engine: nothing from a standstill, nothing up a climb', (kind) => {
    const snow = field();
    expect(rideAccel(kind, 0, 0, 'groomed', 0, false, undefined, 1)).toBe(0);
    expect(rideAccel(kind, 40, -0.3, 'groomed', 0, false, undefined, 1)).toBeLessThan(-30);
    // Crouched and still, with nothing steered, a rider stays put.
    const still = newRide(kind, FLAT, ACROSS);
    for (let i = 0; i < 90; i++) stepRide(still, ask({ tuck: 1 }), snow, DT);
    expect(still.speed).toBe(0);
    expect(dist(still.pos, FLAT)).toBeLessThan(0.01);
  });
});

describe('the flat, the climb and the push', () => {
  test.each(KINDS)('%s: speed carried onto the flat run-out lasts several seconds', (kind) => {
    const snow = field();
    expect(slopeAt(FLAT).pitch).toBeLessThan(0.03);
    const r = newRide(kind, FLAT, ACROSS);
    r.speed = 60;
    for (let i = 0; i < 3 / DT; i++) expect(stepRide(r, ask({ steer: ACROSS }), snow, DT).hit).toBeNull();
    // Three seconds on: a board, with no skate of its own, still has half of it (it had 28 before this tuning).
    expect(r.speed).toBeGreaterThan(30);
    expect(dist(r.pos, FLAT)).toBeGreaterThan(110);
  });

  test.each(KINDS)('%s: pointed straight up a steep pitch, a fast rider stops quickly and stays stopped', (kind) => {
    const snow = field();
    const fall = slopeAt(HOMEWARD).fall;
    const up = { x: -fall.x, y: -fall.y };
    const r = newRide(kind, HOMEWARD, up);
    r.speed = 60;
    let seconds = 0;
    while (r.speed > 0.5 && seconds < 6) {
      stepRide(r, ask({ steer: up }), snow, DT);
      seconds += DT;
    }
    expect(seconds).toBeLessThan(2.5);
    const climbedTo = { ...r.pos };
    for (let i = 0; i < 60; i++) stepRide(r, ask({ steer: up }), snow, DT);
    // Nobody keeps sliding uphill on what they carried in.
    expect(climbedTo.y - r.pos.y).toBeLessThan(1);
    expect(dist(r.pos, HOMEWARD)).toBeLessThan(100);
  });

  test('a pole push gets skis going on the flat, a one-foot kick gets a board going less, and neither is held speed', () => {
    const snow = field();
    const start = (kind: RiderKind, push: boolean, seconds: number): { speed: number; pushes: number } => {
      const r = newRide(kind, FLAT, ACROSS);
      let pushes = 0;
      for (let i = 0; i < seconds / DT; i++) if (stepRide(r, ask({ steer: ACROSS, push }), snow, DT).pushed) pushes++;
      return { speed: r.speed, pushes };
    };
    for (const kind of KINDS) {
      const pushed = start(kind, true, 1);
      const idle = start(kind, false, 1);
      expect(pushed.pushes).toBeGreaterThan(0);
      expect(idle.pushes).toBe(0);
      expect(pushed.speed, kind).toBeGreaterThan(idle.speed * 1.6);
      // Pushing tops out at a push's pace: it is a way to get going, not a motor.
      expect(start(kind, true, 4).speed).toBeLessThan(RIDER_PUSH[kind].speed + 1);
    }
    expect(start('ski', true, 1).speed).toBeGreaterThan(start('board', true, 1).speed);
  });
});

describe('natural jumps', () => {
  test.each(NATURAL_FEATURES.flatMap((f) => KINDS.map((kind) => ({ f, kind, id: f.id }))))('$id on $kind: reached from a standstill 120 back, above its minimum speed, without touching anything', ({ f, kind }) => {
    const snow = field(FIRST_TRACKS_SEED);
    const r = newRide(kind, add(f.lip, scale(f.forward, -120)), f.forward);
    let launch: number | null = null;
    let hits = 0;
    for (let i = 0; i < 1200 && launch === null; i++) {
      const to = { x: f.lip.x - r.pos.x, y: f.lip.y - r.pos.y };
      const d = Math.hypot(to.x, to.y);
      const steer = d > 8 ? { x: to.x / d, y: to.y / d } : f.forward;
      const out = stepRide(r, ask({ steer, naturalJumps: true }), snow, 1 / 60);
      if (out.hit) hits++;
      if (out.launched) launch = r.speed;
      if (dist(r.pos, f.lip) > 180) break;
    }
    expect(hits).toBe(0);
    expect(launch).not.toBeNull();
    expect(launch!).toBeGreaterThan(f.minSpeed);
  });

  test('the same approach always takes off the same way', () => {
    const f = NATURAL_FEATURES.find((n) => n.id === 'homeward-roll')!;
    const takeoff = (): string => {
      const snow = field(FIRST_TRACKS_SEED);
      const r = newRide('board', add(f.lip, scale(f.forward, -90)), f.forward);
      for (let i = 0; i < 1200; i++) {
        if (stepRide(r, ask({ steer: f.forward, naturalJumps: true }), snow, 1 / 60).launched) return JSON.stringify({ pos: r.pos, speed: r.speed, air: r.air });
      }
      return 'never';
    };
    const first = takeoff();
    expect(first).not.toBe('never');
    expect(takeoff()).toBe(first);
  });
});
