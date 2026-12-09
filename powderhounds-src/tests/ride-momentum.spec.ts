import { describe, expect, it } from 'vitest';
import { MissionSim } from '../src/sim/mission';
import { RIDE, RIDE_RULES, newRide, rideAccel, steadySpeed, stepRide, type RideInput } from '../src/sim/riding';
import { slopeAt } from '../src/sim/relief';
import { FIRST_TRACKS_SEED } from '../src/sim/scenario';
import { SNOW, SnowField, conditionsOf } from '../src/sim/snow';
import { createScenario } from '../src/sim/scenario';
import type { RiderKind } from '../src/sim/types';

const flat = { x: 1100, y: 4390 };
const coast: RideInput = { steer: { x: 0, y: 0 }, brake: false, target: null, through: false, pace: 1 };
const dt = RIDE_RULES.step;

function measured(kind: RiderKind, grade: number, tuck: number, previous = false) {
  const t = RIDE[kind];
  let speed = 65;
  let distance = 0;
  for (let i = 0; i < 4 / dt; i++) {
    // Stage A's full quadratic air loss; same grade, initial momentum and fixed timestep.
    const old = t.gravity * grade - t.friction * SNOW.groomed.drag
      - (t.gravity * 0.45 - t.friction) * (speed / (t.down * SNOW.groomed.glide)) ** 2 * (1 - t.tuck * tuck);
    speed = Math.max(0, speed + (previous ? old : rideAccel(kind, speed, grade, 'groomed', 0, false, undefined, tuck)) * dt);
    distance += speed * dt;
  }
  return { speed, distance };
}

describe.each(['ski', 'board'] as const)('momentum on %s', (kind) => {
  it('solves the sustained pace consistently with the shared force model', () => {
    for (const grade of [-0.3, -0.02, 0, 0.03, 0.14, 0.45, 0.82]) {
      for (const snow of ['tracked', 'deep'] as const) {
        const speed = steadySpeed(kind, grade, snow);
        expect(speed).toBeGreaterThanOrEqual(0);
        expect(rideAccel(kind, speed, grade, snow)).toBeCloseTo(0, 3);
      }
    }
  });

  it('carries measurably farther through a flat and retains speed on a moderate descent', () => {
    const flatBefore = measured(kind, 0, 0, true);
    const flatAfter = measured(kind, 0, 0);
    expect(flatAfter.speed).toBeGreaterThan(flatBefore.speed + 2);
    expect(flatAfter.distance).toBeGreaterThan(flatBefore.distance + 6);
    const gentle = measured(kind, 0.14, 0);
    const tucked = measured(kind, 0.14, 1);
    expect(gentle.speed).toBeGreaterThan(50);
    expect(tucked.distance).toBeGreaterThan(gentle.distance + 3);
    expect(measured(kind, 0, 1).speed).toBeLessThan(65);
    expect(measured(kind, -0.3, 1).speed).toBe(0);
  });

  it('moves across actual flat terrain with a capped, spaced propulsive stride', () => {
    const sc = createScenario(FIRST_TRACKS_SEED);
    const snow = new SnowField(conditionsOf(sc, sc.weatherOpening.windKmh));
    const fall = slopeAt(flat).fall;
    const ride = newRide(kind, flat, { x: fall.y, y: -fall.x });
    const push = { ...coast, push: true };
    const beats: number[] = [];
    for (let i = 0; i < 180; i++) {
      if (stepRide(ride, push, snow, 1 / 60).pushed) beats.push(i);
    }
    expect(ride.odometer).toBeGreaterThan(kind === 'ski' ? 45 : 30);
    expect(ride.speed).toBeLessThan(kind === 'ski' ? 48 : 34);
    expect(beats.length).toBeGreaterThan(2);
    expect(beats.slice(1).every((n, i) => n - beats[i] >= (kind === 'ski' ? 38 : 44))).toBe(true);
    expect(ride.pushSide).toBe(kind === 'ski' && beats.length % 2 === 0 ? -1 : 1);
    stepRide(ride, { ...push, brake: true }, snow, 0.3);
    expect(ride.speed).toBe(0);
  });

  it('cannot plant uphill on a steep face or propel on a chair', () => {
    const sc = createScenario(FIRST_TRACKS_SEED);
    const snow = new SnowField(conditionsOf(sc, sc.weatherOpening.windKmh));
    const as = { x: 1975, y: 1000 };
    const fall = slopeAt(as).fall;
    const ride = newRide(kind, as, { x: -fall.x, y: -fall.y });
    expect(stepRide(ride, { ...coast, push: true }, snow, 1).pushed).toBeUndefined();
    expect(ride.odometer).toBe(0);
    expect(new MissionSim(FIRST_TRACKS_SEED).canPropelRide()).toBe(false);
  });
});
