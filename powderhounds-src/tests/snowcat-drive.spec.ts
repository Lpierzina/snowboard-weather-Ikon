// The evacuation snowcat as a machine: what the sticks and pedals do to it on ground the test makes up.
// The mission's own roads, closures and patient are in snowcat-mission.spec.ts.

import { describe, expect, test } from 'vitest';
import { EVAC } from '../src/sim/evacuation';
import type { Vec } from '../src/sim/geometry';
import {
  SNOWCAT_DRIVE,
  haltSnowcat,
  newSnowcatMotion,
  recoverSnowcatMotion,
  seatSnowcat,
  snowcatAssist,
  snowcatEngaged,
  snowcatFacing,
  stepSnowcatDrive,
} from '../src/sim/snowcat-drive';
import type { SnowcatDriveEvent, SnowcatDriveInput, SnowcatMotion, SnowcatWorld } from '../src/sim/snowcat-drive';

const DT = 1 / 30;
const T = SNOWCAT_DRIVE;
const flat = (depth = 0): SnowcatWorld => ({ heightAt: () => 0, depthAt: () => depth });
/** A plane that drops `grade` for every unit travelled east. */
const hill = (grade: number): SnowcatWorld => ({ heightAt: (x) => -grade * x, depthAt: () => 0 });
const GO: SnowcatDriveInput = { steer: 0, throttle: 1, brake: 0 };
const REST: SnowcatDriveInput = { steer: 0, throttle: 0, brake: 0 };
const BRAKE: SnowcatDriveInput = { steer: 0, throttle: 0, brake: 1 };

function drive(m: SnowcatMotion, input: SnowcatDriveInput, world: SnowcatWorld, seconds: number, dt = DT): { events: SnowcatDriveEvent[]; moved: number } {
  const events: SnowcatDriveEvent[] = [];
  let moved = 0;
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    const out = stepSnowcatDrive(m, input, world, dt);
    events.push(...out.events);
    moved += out.moved;
  }
  return { events, moved };
}

const east = (): SnowcatMotion => newSnowcatMotion({ x: 0, y: 0 }, 0);

describe('longitudinal momentum', () => {
  test('flat out on a packed level road is the speed the evacuation rules already drive it at', () => {
    expect(T.topSpeed).toBe(EVAC.catDriveSpeed);
    const m = east();
    drive(m, GO, flat(), 6);
    expect(m.speed).toBeCloseTo(EVAC.catDriveSpeed, 1);
    expect(m.y).toBeCloseTo(0, 6);
    expect(m.x).toBeGreaterThan(300);
  });

  test('it takes a moment to get moving and a moment to shed it: light, but not a switch', () => {
    const m = east();
    drive(m, GO, flat(), 0.5);
    expect(m.speed).toBeGreaterThan(8);
    expect(m.speed).toBeLessThan(T.topSpeed * 0.4);
    drive(m, GO, flat(), 2.5);
    expect(m.speed).toBeGreaterThan(T.topSpeed * 0.97);

    // Let go: it rolls on, slowing all the way, and stands within a couple of seconds.
    const from = m.x;
    drive(m, REST, flat(), 0.5);
    expect(m.speed).toBeGreaterThan(T.topSpeed * 0.5);
    expect(m.speed).toBeLessThan(T.topSpeed);
    drive(m, REST, flat(), 2.5);
    expect(m.speed).toBe(0);
    const coasted = m.x - from;
    expect(coasted).toBeGreaterThan(50);
    expect(coasted).toBeLessThan(120);
  });

  test('the brake stops it in a fraction of the distance a coast takes, and shows on the tail lamps', () => {
    const a = east();
    const b = east();
    drive(a, GO, flat(), 4);
    drive(b, GO, flat(), 4);
    const from = a.x;
    drive(a, REST, flat(), 4);
    let braked = 0;
    for (let i = 0; i < 120 && b.speed > 0; i++) {
      stepSnowcatDrive(b, BRAKE, flat(), DT);
      braked = b.x - from;
      if (i === 3) expect(b.brake).toBeGreaterThan(0.5);
    }
    expect(b.speed).toBe(0);
    expect(braked).toBeLessThan((a.x - from) * 0.5);
    expect(braked).toBeGreaterThan(5);
  });

  test('part throttle is part of the pace, and it never runs away with nothing held', () => {
    const m = east();
    drive(m, { steer: 0, throttle: 0.5, brake: 0 }, flat(), 6);
    expect(m.speed).toBeCloseTo(T.topSpeed * 0.5, 0);
    // Parked nose-down on a steep pitch with nothing held, it stays where it is.
    const parked = east();
    drive(parked, REST, hill(0.6), 5);
    expect(parked.speed).toBe(0);
    expect(parked.x).toBe(0);
  });

  test('the brake held at a standstill backs it up, slowly, for as long as it is held', () => {
    const m = east();
    drive(m, BRAKE, flat(), T.reverseDelay * 0.5);
    expect(m.reverse).toBe(false);
    expect(m.speed).toBe(0);
    drive(m, BRAKE, flat(), 3);
    expect(m.reverse).toBe(true);
    expect(m.speed).toBeCloseTo(-T.reverseSpeed, 0);
    expect(m.x).toBeLessThan(-30);
    expect(m.tracks.left).toBeLessThan(0);
    expect(m.tracks.right).toBeLessThan(0);
    // Let go and it stops and is out of reverse; the throttle then takes it forward again.
    drive(m, REST, flat(), 1.5);
    expect(m.reverse).toBe(false);
    expect(m.speed).toBe(0);
    drive(m, GO, flat(), 1);
    expect(m.speed).toBeGreaterThan(20);
  });

  test('braking from speed does not snap it into reverse', () => {
    const m = east();
    drive(m, GO, flat(), 4);
    let lowest = Infinity;
    for (let i = 0; i < 20; i++) {
      stepSnowcatDrive(m, BRAKE, flat(), DT);
      lowest = Math.min(lowest, m.speed);
    }
    expect(lowest).toBeGreaterThanOrEqual(0);
  });

  test('hard on the brake at pace is said once, in proportion to the pace, each time it is put on', () => {
    const brakes = (events: readonly SnowcatDriveEvent[]) => events.filter((e) => e.kind === 'brake');
    const m = east();
    expect(brakes(drive(m, GO, flat(), 4).events)).toHaveLength(0);
    const pace = m.speed;
    // Held all the way to a stand: one report, when it comes on, while the tail lamps are already lit.
    const stop = brakes(drive(m, BRAKE, flat(), 2).events);
    expect(stop).toHaveLength(1);
    expect(stop[0].strength).toBeGreaterThan(0.5);
    expect(stop[0].strength).toBeLessThanOrEqual(1);
    expect(stop[0].at.x).toBeGreaterThan(0);
    expect(m.braking).toBe(false);
    expect(pace).toBeGreaterThan(T.brakeFrom);

    // Pumped, it is said again for each time it is put on at pace.
    const pumped = east();
    drive(pumped, GO, flat(), 4);
    let said = 0;
    for (let i = 0; i < 2; i++) {
      said += brakes(drive(pumped, BRAKE, flat(), 0.2).events).length;
      expect(pumped.braking).toBe(true);
      drive(pumped, GO, flat(), 2);
      expect(pumped.braking).toBe(false);
    }
    expect(said).toBe(2);

    // From less pace it is a lighter report, and from a crawl there is none.
    const slow = east();
    drive(slow, { steer: 0, throttle: 0.5, brake: 0 }, flat(), 4);
    const lighter = brakes(drive(slow, BRAKE, flat(), 2).events);
    expect(lighter).toHaveLength(1);
    expect(lighter[0].strength).toBeLessThan(stop[0].strength);
    const crawl = east();
    drive(crawl, { steer: 0, throttle: 0.25, brake: 0 }, flat(), 4);
    expect(crawl.speed).toBeLessThan(T.brakeFrom);
    expect(brakes(drive(crawl, BRAKE, flat(), 2).events)).toHaveLength(0);
  });

  test('easing off, a touch of brake and backing up are not hard braking', () => {
    const brakes = (events: readonly SnowcatDriveEvent[]) => events.filter((e) => e.kind === 'brake');
    const coast = east();
    drive(coast, GO, flat(), 4);
    expect(brakes(drive(coast, REST, flat(), 4).events)).toHaveLength(0);
    const touch = east();
    drive(touch, GO, flat(), 4);
    expect(brakes(drive(touch, { steer: 0, throttle: 0, brake: T.brakeHard - 0.15 }, flat(), 3).events)).toHaveLength(0);
    const back = east();
    const backing = drive(back, BRAKE, flat(), 4);
    expect(back.speed).toBeLessThan(-20);
    expect(brakes(backing.events)).toHaveLength(0);
    expect(back.braking).toBe(false);
  });
});

describe('differential steering', () => {
  test('with no throttle the belts run against each other and it turns on the spot', () => {
    const m = east();
    drive(m, { steer: 1, throttle: 0, brake: 0 }, flat(), 1.5);
    expect(m.speed).toBe(0);
    expect(Math.hypot(m.x, m.y)).toBeLessThan(1e-9);
    expect(m.yawRate).toBeCloseTo(T.pivotYaw, 2);
    // Positive steer is to the driver's right: from east it comes round toward the south, down the map.
    expect(m.heading).toBeGreaterThan(1);
    expect(snowcatFacing(m).y).toBeGreaterThan(0.8);
    expect(m.tracks.left).toBeGreaterThan(0);
    expect(m.tracks.right).toBeLessThan(0);
    expect(m.tracks.left).toBeCloseTo(-m.tracks.right, 6);

    const other = east();
    drive(other, { steer: -1, throttle: 0, brake: 0 }, flat(), 1.5);
    expect(other.heading).toBeCloseTo(-m.heading, 6);
    expect(other.tracks.right).toBeGreaterThan(0);
  });

  test('at speed the outside belt runs faster, the turn is gentler and it costs a little pace', () => {
    const straight = east();
    const turning = east();
    drive(straight, GO, flat(), 4);
    drive(turning, { steer: 1, throttle: 1, brake: 0 }, flat(), 4);
    expect(turning.yawRate).toBeGreaterThan(0.3);
    expect(turning.yawRate).toBeLessThan(T.pivotYaw * 0.8);
    expect(turning.tracks.left).toBeGreaterThan(turning.tracks.right);
    expect(turning.tracks.right).toBeGreaterThan(0);
    expect(turning.speed).toBeLessThan(straight.speed * 0.85);
    expect(turning.speed).toBeGreaterThan(straight.speed * 0.5);
    expect((turning.tracks.left + turning.tracks.right) / 2).toBeCloseTo(turning.speed, 6);
  });

  test('steering eases in and out rather than snapping', () => {
    const m = east();
    stepSnowcatDrive(m, { steer: 1, throttle: 0, brake: 0 }, flat(), DT);
    expect(m.yawRate).toBeGreaterThan(0);
    expect(m.yawRate).toBeLessThan(T.pivotYaw * 0.2);
    drive(m, { steer: 1, throttle: 0, brake: 0 }, flat(), 1);
    drive(m, REST, flat(), 1.5);
    expect(m.yawRate).toBe(0);
    expect(m.steer).toBe(0);
  });

  test('backing up, the same stick turns the same way', () => {
    const m = east();
    drive(m, { steer: 1, throttle: 0, brake: 1 }, flat(), 3);
    expect(m.speed).toBeLessThan(-10);
    expect(m.yawRate).toBeGreaterThan(0);
  });
});

describe('terrain and snow depth', () => {
  test('a climb takes pace and pick-up, a descent gives a little, and neither stops it', () => {
    const level = east();
    const up = east();
    const down = east();
    drive(level, GO, flat(), 1);
    drive(up, GO, hill(-0.5), 1);
    drive(down, GO, hill(0.5), 1);
    expect(up.speed).toBeLessThan(level.speed * 0.9);
    expect(up.grade).toBeCloseTo(-0.5, 6);
    expect(down.grade).toBeCloseTo(0.5, 6);
    drive(level, GO, flat(), 6);
    drive(up, GO, hill(-0.5), 6);
    drive(down, GO, hill(0.5), 6);
    expect(up.speed).toBeLessThan(level.speed * 0.85);
    expect(up.speed).toBeGreaterThan(level.speed * 0.6);
    expect(down.speed).toBeGreaterThan(level.speed);
    expect(down.speed).toBeLessThan(level.speed * (1 + T.downhillGain) + 0.01);
  });

  test('the slope across it is read under the belts', () => {
    const m = newSnowcatMotion({ x: 0, y: 0 }, -Math.PI / 2);
    // Facing up the map on a plane that falls away to the east: the low side is on its right.
    stepSnowcatDrive(m, REST, hill(0.4), DT);
    expect(m.sideGrade).toBeCloseTo(0.4, 6);
    expect(m.grade).toBeCloseTo(0, 6);
  });

  test('deep snow is slower to get through, slower to pick up in and harder to turn in, and is felt', () => {
    const packed = east();
    const deep = east();
    drive(packed, GO, flat(0), 1);
    drive(deep, GO, flat(1), 1);
    expect(deep.speed).toBeLessThan(packed.speed * 0.75);
    const felt = drive(deep, GO, flat(1), 6).events;
    const firm = drive(packed, GO, flat(0), 6).events;
    expect(deep.speed).toBeCloseTo(T.topSpeed * (1 - T.depthLoss), 0);
    expect(deep.depth).toBe(1);
    expect(felt.filter((e) => e.kind === 'tracks').length).toBeGreaterThan(3);
    expect(firm.filter((e) => e.kind === 'tracks')).toEqual([]);

    const a = east();
    const b = east();
    drive(a, { steer: 1, throttle: 0, brake: 0 }, flat(0), 1.5);
    drive(b, { steer: 1, throttle: 0, brake: 0 }, flat(1), 1.5);
    expect(b.yawRate).toBeCloseTo(a.yawRate * (1 - T.depthYaw), 2);
    // Deep snow drags a coast down sooner.
    const c = east();
    const d = east();
    drive(c, GO, flat(0), 4);
    drive(d, GO, flat(0), 4);
    drive(c, REST, flat(0), 0.5);
    drive(d, REST, flat(1), 0.5);
    expect(d.speed).toBeLessThan(c.speed);
  });
});

/** A road running east along y = 0, `half` wide either side, with nothing else. */
const road = (half: number, reason = 'Off the road'): SnowcatWorld => ({
  ...flat(),
  confine: (_from, to) => (Math.abs(to.y) <= half ? null : { pos: { x: to.x, y: Math.sign(to.y) * half }, reason }),
});

/** A wall across the way at x = `at`, facing west. */
const wall = (at: number): SnowcatWorld => ({
  ...flat(),
  solid: (_from: Vec, to: Vec) => (to.x > at ? { normal: { x: -1, y: 0 }, kind: 'a test wall' } : null),
});

describe('roads, walls and getting stuck', () => {
  test('it slides along the edge of its road when it meets it at an angle', () => {
    const m = newSnowcatMotion({ x: 0, y: 0 }, 0.35);
    const out = drive(m, GO, road(30), 5);
    expect(m.y).toBeCloseTo(30, 6);
    expect(m.x).toBeGreaterThan(150);
    expect(m.status).toBe('driving');
    expect(out.events.filter((e) => e.kind === 'blocked')).toEqual([]);
  });

  test('held square against the edge it stops, says it is blocked once, and keeps answering the controls', () => {
    const m = newSnowcatMotion({ x: 0, y: 0 }, Math.PI / 2);
    const out = drive(m, GO, road(30, 'Off the snowcat road'), 6);
    expect(m.y).toBeCloseTo(30, 6);
    expect(Math.abs(m.speed)).toBeLessThan(25);
    expect(m.status).toBe('blocked');
    expect(m.reason).toBe('Off the snowcat road');
    const blocked = out.events.filter((e) => e.kind === 'blocked');
    expect(blocked).toHaveLength(1);
    expect(blocked[0]).toMatchObject({ reason: 'Off the snowcat road' });

    // Backing off the edge is all it takes: once it has travelled clear it is driving again.
    const back = drive(m, BRAKE, road(30), 3);
    expect(m.y).toBeLessThan(30 - T.freeAfter);
    expect(m.status).toBe('driving');
    expect(m.reason).toBeNull();
    expect(back.events.filter((e) => e.kind === 'freed')).toHaveLength(1);
  });

  test('a wall stops it with a blow in proportion to the speed, and never throws it back', () => {
    const fast = east();
    const out = drive(fast, GO, wall(300), 8);
    const hits = out.events.filter((e): e is Extract<SnowcatDriveEvent, { kind: 'impact' }> => e.kind === 'impact');
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0].what).toBe('a test wall');
    expect(hits[0].strength).toBeGreaterThan(0.8);
    expect(fast.x).toBeLessThanOrEqual(300);
    expect(fast.x).toBeGreaterThan(295);
    expect(fast.status).toBe('blocked');
    expect(fast.reason).toBe('Against a test wall');

    const slow = newSnowcatMotion({ x: 280, y: 0 }, 0);
    const light = drive(slow, { steer: 0, throttle: 0.3, brake: 0 }, wall(300), 3).events.filter((e) => e.kind === 'impact');
    expect(light.length).toBeGreaterThanOrEqual(1);
    expect(light[0].strength).toBeLessThan(hits[0].strength);
    expect(slow.x).toBeLessThanOrEqual(300);
  });

  test('the blow shows on the machine for a moment and fades', () => {
    const m = newSnowcatMotion({ x: 200, y: 0 }, 0);
    let peak = 0;
    for (let i = 0; i < 90; i++) {
      stepSnowcatDrive(m, GO, wall(300), DT);
      peak = Math.max(peak, m.impact);
    }
    expect(peak).toBeGreaterThan(0.5);
    drive(m, REST, wall(300), 1.5);
    expect(m.impact).toBe(0);
  });

  test('a wall grazed at an angle is slid along, with one blow and not a string of them', () => {
    const m = newSnowcatMotion({ x: 250, y: 0 }, 1.2);
    const out = drive(m, GO, wall(300), 5);
    expect(m.x).toBeLessThanOrEqual(300);
    expect(m.x).toBeGreaterThan(299);
    expect(m.y).toBeGreaterThan(220);
    expect(m.status).toBe('driving');
    expect(out.events.filter((e) => e.kind === 'impact')).toHaveLength(1);
    expect(m.touching).toBeGreaterThan(0);
  });

  test('pressed into a wall it reports the one blow, however long it is held there', () => {
    const m = newSnowcatMotion({ x: 200, y: 0 }, 0);
    const out = drive(m, GO, wall(300), 8);
    expect(out.events.filter((e) => e.kind === 'impact')).toHaveLength(1);
    // Backed off and driven in again, it is a new blow.
    drive(m, BRAKE, wall(300), 3);
    expect(m.touching).toBe(0);
    const again = drive(m, GO, wall(300), 4);
    expect(again.events.filter((e) => e.kind === 'impact')).toHaveLength(1);
  });

  test('standing somewhere it may not be, it is blocked at once and can still drive out', () => {
    const shut: SnowcatWorld = {
      ...flat(),
      confine: (from, to) => (to.x < 100 ? (to.x > from.x ? null : { pos: { ...from }, reason: 'Cache Road is closed' }) : null),
    };
    const m = east();
    const first = stepSnowcatDrive(m, REST, shut, DT);
    expect(first.events).toEqual([{ kind: 'blocked', at: { x: 0, y: 0 }, strength: 1, reason: 'Cache Road is closed' }]);
    expect(m.status).toBe('blocked');
    const out = drive(m, GO, shut, 4);
    expect(m.x).toBeGreaterThan(100 + T.freeAfter);
    expect(m.status).toBe('driving');
    expect(out.events.filter((e) => e.kind === 'freed')).toHaveLength(1);
    expect(out.events.filter((e) => e.kind === 'blocked')).toEqual([]);
  });

  test('recovery puts it back standing where it is told, and reports it', () => {
    const m = newSnowcatMotion({ x: 0, y: 0 }, Math.PI / 2);
    drive(m, GO, road(30), 6);
    expect(m.status).toBe('blocked');
    const odometer = m.odometer;
    const event = recoverSnowcatMotion(m, { x: 12, y: 0 }, 0);
    expect(event).toEqual({ kind: 'recovered', at: { x: 12, y: 0 }, strength: 1 });
    expect(m).toMatchObject({ status: 'driving', reason: null, x: 12, y: 0, heading: 0, speed: 0, yawRate: 0, throttle: 0, brake: 0, stall: 0 });
    expect(m.odometer).toBe(odometer);
    drive(m, GO, road(30), 2);
    expect(m.x).toBeGreaterThan(60);
    expect(m.status).toBe('driving');
  });
});

describe('stepping', () => {
  test('a long frame and a short one cover the same ground', () => {
    const a = east();
    const b = east();
    const input: SnowcatDriveInput = { steer: 0.4, throttle: 0.8, brake: 0 };
    drive(a, input, hill(0.2), 4, 1 / 30);
    drive(b, input, hill(0.2), 4, 1 / 10);
    expect(b.x).toBeCloseTo(a.x, 6);
    expect(b.y).toBeCloseTo(a.y, 6);
    expect(b.heading).toBeCloseTo(a.heading, 6);
    expect(b.speed).toBeCloseTo(a.speed, 6);
  });

  test('the same input gives the same drive, and nonsense is held at nothing', () => {
    const a = east();
    const b = east();
    const input: SnowcatDriveInput = { steer: -0.3, throttle: 1, brake: 0 };
    drive(a, input, road(40), 5);
    drive(b, input, road(40), 5);
    expect(b).toEqual(a);

    const m = east();
    expect(stepSnowcatDrive(m, GO, flat(), 0)).toEqual({ events: [], moved: 0 });
    expect(stepSnowcatDrive(m, GO, flat(), NaN)).toEqual({ events: [], moved: 0 });
    drive(m, { steer: NaN, throttle: Infinity, brake: -4 }, flat(), 2);
    expect({ ...m, engine: 0 }).toEqual(east());
    expect(m.engine).toBeGreaterThan(0);
    drive(m, { steer: 9, throttle: 9, brake: 0 }, flat(), 6);
    expect(m.speed).toBeLessThanOrEqual(T.topSpeed);
    expect(Number.isFinite(m.x) && Number.isFinite(m.y) && Number.isFinite(m.heading)).toBe(true);
  });

  test('halting and seating leave a standing machine', () => {
    const m = east();
    drive(m, { steer: 1, throttle: 1, brake: 0 }, flat(), 3);
    const at = { x: m.x, y: m.y };
    haltSnowcat(m);
    expect(m).toMatchObject({ speed: 0, yawRate: 0, throttle: 0, brake: 0, steer: 0, reverse: false, x: at.x, y: at.y, tracks: { left: 0, right: 0 } });
    seatSnowcat(m, { x: 5, y: 6 }, 1);
    expect(m).toMatchObject({ x: 5, y: 6, heading: 1, status: 'driving', speed: 0 });
  });
});

describe('driving it from a direction or a destination', () => {
  const run = (m: SnowcatMotion, seconds: number, input: Vec, target: Vec | null, through: boolean, world = flat()): void => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      stepSnowcatDrive(m, snowcatAssist({ x: m.x, y: m.y }, m.heading, m.speed, input, target, through), world, DT);
    }
  };

  test('a held direction turns it that way and drives it, and a light touch is a slower pace', () => {
    const m = east();
    run(m, 6, { x: 0, y: 1 }, null, false);
    expect(snowcatFacing(m).y).toBeGreaterThan(0.99);
    expect(m.speed).toBeGreaterThan(T.topSpeed * 0.95);
    expect(m.y).toBeGreaterThan(200);

    const light = east();
    run(light, 6, { x: 0.4, y: 0 }, null, false);
    expect(light.speed).toBeCloseTo(T.topSpeed * 0.4, 0);
  });

  test('a direction behind it is turned to on the spot before it sets off', () => {
    const m = east();
    run(m, 1, { x: -1, y: 0.01 }, null, false);
    expect(Math.hypot(m.x, m.y)).toBeLessThan(2);
    expect(Math.abs(m.yawRate)).toBeGreaterThan(0.6);
    run(m, 6, { x: -1, y: 0.01 }, null, false);
    expect(m.x).toBeLessThan(-150);
    expect(snowcatFacing(m).x).toBeLessThan(-0.99);
  });

  test('it pulls up on a destination, and runs through a point that more of the route follows', () => {
    const target = { x: 400, y: 60 };
    const m = east();
    run(m, 14, { x: 0, y: 0 }, target, false);
    expect(Math.hypot(m.x - target.x, m.y - target.y)).toBeLessThan(T.assistShort + 4);
    expect(m.speed).toBeLessThanOrEqual(T.assistCreep + 0.5);

    const through = east();
    let pace = 0;
    for (let i = 0; i < 14 / DT; i++) {
      stepSnowcatDrive(through, snowcatAssist({ x: through.x, y: through.y }, through.heading, through.speed, { x: 0, y: 0 }, target, true), flat(), DT);
      if (Math.hypot(through.x - target.x, through.y - target.y) < 20) pace = Math.max(pace, through.speed);
    }
    expect(pace).toBeGreaterThan(T.topSpeed * 0.8);
  });

  test('with nothing asked of it, it is brought to a stand', () => {
    const m = east();
    drive(m, GO, flat(), 3);
    expect(snowcatAssist({ x: m.x, y: m.y }, m.heading, m.speed, { x: 0, y: 0 }, null, false)).toEqual({ throttle: 0, brake: T.assistStop, steer: 0 });
    run(m, 2, { x: 0, y: 0 }, null, false);
    expect(m.speed).toBe(0);
    expect(snowcatAssist({ x: m.x, y: m.y }, m.heading, m.speed, { x: 0, y: 0 }, null, false)).toEqual({ throttle: 0, brake: 0, steer: 0 });
    // Standing with nothing asked, it does not creep off backwards.
    run(m, 3, { x: 0, y: 0 }, null, false);
    expect(m.speed).toBe(0);
    expect(m.reverse).toBe(false);
  });

  test('handed back while it is backing up, it stops rather than backing on', () => {
    const m = east();
    drive(m, BRAKE, flat(), 3);
    expect(m.speed).toBeLessThan(-20);
    expect(snowcatAssist({ x: m.x, y: m.y }, m.heading, m.speed, { x: 0, y: 0 }, null, false)).toEqual({ throttle: 0, brake: 0, steer: 0 });
    run(m, 2, { x: 0, y: 0 }, null, false);
    expect(m.speed).toBe(0);
    expect(m.reverse).toBe(false);
    // Sent somewhere ahead from a roll backward, it stops that first and then goes.
    const back = east();
    drive(back, BRAKE, flat(), 3);
    run(back, 6, { x: 0, y: 0 }, { x: 300, y: 0 }, false);
    expect(back.x).toBeGreaterThan(250);
    expect(back.speed).toBeGreaterThanOrEqual(0);
  });

  test('what counts as the sticks being held', () => {
    expect(snowcatEngaged(null)).toBe(false);
    expect(snowcatEngaged(REST)).toBe(false);
    expect(snowcatEngaged({ steer: 0.005, throttle: 0, brake: 0.005 })).toBe(false);
    expect(snowcatEngaged({ steer: -0.2, throttle: 0, brake: 0 })).toBe(true);
    expect(snowcatEngaged(BRAKE)).toBe(true);
  });
});
