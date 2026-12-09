import { describe, expect, it } from 'vitest';
import { DayOffSim } from '../src/sim/day-off';
import { add, scale } from '../src/sim/geometry';
import { NATURAL_FEATURES } from '../src/sim/natural-features';
import { clearAt } from '../src/sim/obstacles';
import { AIR_GRAVITY, groundAt, judgeLanding, launchRide, POP_SPEED } from '../src/sim/ride-air';
import { newRide, stepRide, type RideInput } from '../src/sim/riding';
import { createScenario, FIRST_TRACKS_SEED } from '../src/sim/scenario';
import { SnowField, conditionsOf } from '../src/sim/snow';

const field = () => {
  const sc = createScenario(FIRST_TRACKS_SEED);
  return new SnowField(conditionsOf(sc, sc.weatherOpening.windKmh));
};
const DT = 1 / 120;
const home = NATURAL_FEATURES.find((f) => f.id === 'homeward-roll')!;
const input = (f = home): RideInput => ({ steer: f.forward, target: null, brake: false, through: false, pace: 1, naturalJumps: true });

describe('terrain flight', () => {
  it.each(NATURAL_FEATURES)('$name has a clear optional runup and a rideable landing', (f) => {
    const start = add(f.lip, scale(f.forward, -21));
    const near = add(f.lip, scale(f.forward, -6));
    const lower = add(f.lip, scale(f.forward, 30));
    for (let d = -25; d <= 35; d += 2) {
      expect(clearAt(add(f.lip, scale(f.forward, d))), `clear ${f.id} at ${d}`).toBe(true);
    }
    expect(groundAt(lower)).toBeLessThan(groundAt(near));
    const snow = field();
    const ride = newRide('ski', start, f.forward);
    ride.speed = f.minSpeed + 7;
    let flight = 0;
    let landing;
    for (let i = 0; i < 180 && !landing; i++) {
      const out = stepRide(ride, input(f), snow, DT);
      if (ride.air) flight += DT;
      landing = out.landing;
    }
    expect(flight).toBeGreaterThan(0.13);
    expect(landing?.quality, JSON.stringify({ landing, flight, pos: ride.pos, hit: ride.lastHit })).toBe('clean');
    expect(landing?.feature).toBe(f.id);
    expect(landing?.height).toBeGreaterThan(1.1);
    expect(ride.speed).toBeGreaterThan(f.minSpeed * 0.86);
    expect(ride.compression).toBeGreaterThan(0.3);
  });

  it.each(NATURAL_FEATURES.filter((f) => f.id.startsWith('timberline-')))('$name can be passed without taking its lip', (f) => {
    const across = { x: f.forward.y, y: -f.forward.x };
    const passages = [-1, 1].map((side) => {
      const bypass = add(f.lip, scale(across, side * (f.width + 3)));
      return Array.from({ length: 16 }, (_, i) => add(bypass, scale(f.forward, -24 + 4 * i)))
        .every((p) => clearAt(p));
    });
    expect(passages).toContain(true);
  });

  it('uses the real approach speed, applies gravity, and has bounded airtime steering', () => {
    const start = add(home.lip, scale(home.forward, -30));
    const slow = newRide('board', start, home.forward);
    const fast = newRide('board', start, home.forward);
    slow.speed = POP_SPEED * 0.5;
    fast.speed = 59;
    const snow = field();
    const pop = { ...input(), pop: true, naturalJumps: false };
    expect(stepRide(slow, pop, snow, DT).launched).toBeUndefined();
    expect(stepRide(fast, pop, snow, DT).launched).toBe(true);
    const v = fast.air!.vertical;
    const heading = fast.heading;
    const y = fast.pos.y;
    stepRide(fast, { ...pop, pop: false, steer: { x: 1, y: 0 } }, snow, 0.1);
    expect(fast.air!.vertical).toBeCloseTo(v - AIR_GRAVITY * 0.1, 7);
    expect(Math.abs(fast.heading - heading)).toBeLessThanOrEqual(0.051);
    expect(fast.pos.y - y).toBeGreaterThan(5);
  });

  it('ends a bad landing in recoverable downtime, preserving no momentum from the impact', () => {
    const start = add(home.lip, scale(home.forward, -35));
    const snow = field();
    const ride = newRide('ski', start, home.forward);
    ride.speed = 55;
    ride.air = launchRide(start, home.forward, 55, null)!;
    ride.air.vertical = -85; // deterministic high normal impact at this actual slope
    expect(judgeLanding(ride.air, ride.speed, 0).quality).toBe('fall');
    const out = stepRide(ride, input(), snow, DT);
    expect(out.landing?.quality).toBe('fall');
    expect(out.tumbled).toBe(true);
    expect(ride.speed).toBe(0);
    expect(ride.down).toBeGreaterThan(1);
    stepRide(ride, input(), snow, 2.2);
    expect(ride.down).toBe(0);
    expect(ride.speed).toBeGreaterThan(0);
  });

  it('distinguishes vertical drop from valid jump clearance', () => {
    const start = add(home.lip, scale(home.forward, -35));
    const air = launchRide(start, home.forward, 55, null)!;
    air.peak = 13;
    expect(judgeLanding(air, 55, 0, 0, air.startZ)).toMatchObject({ height: 13, drop: 0 });
    expect(judgeLanding(air, 55, 0, 0, air.startZ - 30)).toMatchObject({ height: 13, drop: 30 });
  });

  it('cannot cross a closed strip while airborne or record a landing on it', () => {
    const start = add(home.lip, scale(home.forward, -35));
    const snow = field();
    const ride = newRide('ski', start, home.forward);
    ride.speed = 60;
    const boundary = start.y + 3;
    const pop = { ...input(), pop: true, allowed: (p: { y: number }) => p.y < boundary };
    const out = stepRide(ride, pop, snow, 0.15);
    expect(out.launched).toBe(true);
    expect(out.landing).toBeUndefined();
    expect(ride.pos.y).toBeLessThan(boundary);
    expect(ride.air).toBeNull();
  });
});

it('Moxie bounds off a real roll, lands and stays under the player’s control', () => {
  const sim = new DayOffSim();
  const dog = sim.state.moxie;
  dog.pos = add(home.lip, scale(home.forward, -34));
  dog.facing = home.forward;
  expect(sim.switchCharacter().ok).toBe(true);
  let airtime = 0;
  for (let i = 0; i < 180 && sim.state.control.moxie.featureJumps === 0; i++) {
    sim.setDogInput(home.forward);
    sim.step(1 / 60);
    if (sim.state.control.moxie.gait === 'jump') airtime += 1 / 60;
  }
  expect(airtime).toBeGreaterThan(0.1);
  expect(sim.state.control.moxie.featureJumps).toBe(1);
  expect(sim.state.control.moxie.speed).toBeGreaterThan(20);
  expect(sim.state.control.owner).toBe('moxie');
});
