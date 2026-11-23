// Mountain Riding: the slope, the snow, the ride model and what a rider can hit.
// Everything here runs on the real mountain: the painted relief, the scenery
// list the field view draws, and the scenarios' own snow readings.

import { describe, expect, test } from 'vitest';
import type { Vec } from '../src/sim/geometry';
import { dist, pointInPolygon } from '../src/sim/geometry';
import type { Obstacle } from '../src/sim/obstacles';
import { OBSTACLE, allObstacles, clearAt, inWall, moveThrough, nearestClear, nearestObstacle, terrainAt, wayAround } from '../src/sim/obstacles';
import { slopeAt } from '../src/sim/relief';
import { KESTREL_RIBS, NODES, PLAY_BOUNDS, ROCKS, ZONES, walkable } from '../src/sim/resort';
import type { RideInput, RideState, TurnPhase } from '../src/sim/riding';
import { HIKE, RIDE, RIDE_RULES, climbLimit, cruiseSpeed, hikeEffort, hikeSpeed, newRide, paceFactor, pushOf, rideAccel, stepRide, turnLimit } from '../src/sim/riding';
import { ALTERNATE_SEED, DEFAULT_SEED, HOURGLASS_SEED, TOUR_SEED, createScenario } from '../src/sim/scenario';
import { buildScenery } from '../src/sim/scenery';
import type { Surface } from '../src/sim/snow';
import { SNOW, SNOW_RULES, SnowField, baseSurface, conditionsOf } from '../src/sim/snow';
import type { RiderKind } from '../src/sim/types';

const DT = 1 / 30;
const KINDS: readonly RiderKind[] = ['ski', 'board'];
/** A clean stretch of Homeward, groomed, well clear of anything to hit. */
const HOMEWARD: Vec = { x: 1975, y: 1000 };

function field(seed = TOUR_SEED): SnowField {
  const sc = createScenario(seed);
  return new SnowField(conditionsOf(sc, sc.weatherOpening.windKmh));
}

const hold = (steer: Vec, brake = false): RideInput => ({ steer, brake, target: null, through: false, pace: 1 });
const DOWN = hold({ x: 0, y: 1 });
const NOTHING = hold({ x: 0, y: 0 });

function run(r: RideState, input: RideInput, seconds: number, snow: SnowField, each?: (r: RideState) => void): void {
  const steps = Math.round(seconds / DT);
  for (let i = 0; i < steps; i++) {
    stepRide(r, input, snow, DT);
    each?.(r);
  }
}

/** A rider up to speed straight down Homeward. */
function atSpeed(kind: RiderKind, snow: SnowField): RideState {
  const r = newRide(kind, HOMEWARD);
  run(r, DOWN, 3, snow);
  return r;
}

describe('the slope', () => {
  test('world +y is downhill everywhere, and pitch stays a share between 0 and 1', () => {
    for (let y = PLAY_BOUNDS.minY; y <= PLAY_BOUNDS.maxY; y += 90) {
      for (let x = PLAY_BOUNDS.minX; x <= PLAY_BOUNDS.maxX; x += 90) {
        const s = slopeAt({ x, y });
        expect(s.fall.y, `fall line at ${x},${y}`).toBeGreaterThan(0.6);
        expect(Math.hypot(s.fall.x, s.fall.y)).toBeCloseTo(1, 5);
        expect(s.pitch).toBeGreaterThanOrEqual(0);
        expect(s.pitch).toBeLessThanOrEqual(1);
      }
    }
  });

  test('the headwalls are steep, the runs are moderate, and the base area runs out flat', () => {
    expect(slopeAt({ x: 1000, y: 620 }).pitch).toBeGreaterThan(0.8);
    const run = slopeAt({ x: 2000, y: 1300 }).pitch;
    expect(run).toBeGreaterThan(0.3);
    expect(run).toBeLessThan(0.7);
    expect(slopeAt(NODES.plaza).pitch).toBeLessThan(0.2);
    expect(slopeAt({ x: 1500, y: 4500 }).pitch).toBeLessThan(0.02);
  });

  test('the same point always gives the same slope', () => {
    const p = { x: 1234.5, y: 987.25 };
    expect(slopeAt(p)).toEqual(slopeAt({ ...p }));
  });
});

describe('snow surfaces', () => {
  test('come from what the resort and the scenario already say', () => {
    const snow = field(TOUR_SEED);
    expect(snow.surfaceAt({ x: 2000, y: 1300 })).toBe('groomed');
    expect(snow.surfaceAt(NODES.plaza)).toBe('groomed');
    // A traverse is packed by the people on it.
    expect(snow.surfaceAt({ x: 1560, y: 620 })).toBe('tracked');
    // Under the trees, off every run: sheltered and deep.
    expect(snow.surfaceAt({ x: 900, y: 3000 })).toBe('deep');
    expect(['powder', 'deep']).toContain(field(HOURGLASS_SEED).surfaceAt({ x: 400, y: 900 }));
  });

  test('every scenario gets every point a surface from its own readings', () => {
    for (const seed of [DEFAULT_SEED, ALTERNATE_SEED, TOUR_SEED, HOURGLASS_SEED]) {
      const sc = createScenario(seed);
      const cond = conditionsOf(sc, sc.weatherOpening.windKmh);
      const seen = new Set<Surface>();
      for (let y = 500; y < 4600; y += 70) for (let x = 100; x < 3100; x += 70) seen.add(baseSurface({ x, y }, cond));
      expect([...seen].sort(), seed).toEqual(expect.arrayContaining(['deep', 'groomed', 'tracked']));
      // The bowl and the chutes ride as the wind left them: loaded deep, scoured hard, or plain powder.
      for (const id of ['north-bowl', 'kestrel-chutes'] as const) {
        const z = cond.zones[id];
        const want: Surface = z.loadEstimate <= SNOW_RULES.scouredAt ? 'wind-packed' : z.loadEstimate >= SNOW_RULES.loadedAt || z.snowfallCm >= SNOW_RULES.deepCm ? 'deep' : 'powder';
        expect(baseSurface(ZONES[id].anchor, cond), `${seed} ${id}`).toBe(want);
      }
    }
  });

  test('the ridge wind packs exposed alpine snow, and only when it blows', () => {
    const sc = createScenario(DEFAULT_SEED);
    const windy = conditionsOf(sc, 50);
    const calm = conditionsOf(sc, 5);
    let packed = 0;
    for (let x = 1300; x < 2200; x += 40) {
      for (let y = 520; y < 900; y += 40) {
        const p = { x, y };
        if (baseSurface(p, windy) === 'wind-packed') packed++;
        if (!pointInPolygon(p, ZONES['north-bowl'].polygon) && !pointInPolygon(p, ZONES['kestrel-chutes'].polygon)) expect(baseSurface(p, calm)).not.toBe('wind-packed');
      }
    }
    expect(packed).toBeGreaterThan(5);
  });

  test('powder that keeps being ridden becomes tracked snow, and groomed stays groomed', () => {
    const snow = field(TOUR_SEED);
    const powder = { x: 900, y: 3000 };
    const away = { x: 900, y: 3100 };
    expect(snow.surfaceAt(powder)).toBe('deep');
    for (let i = 0; i < SNOW_RULES.trackedAfter; i++) {
      expect(snow.surfaceAt(powder)).toBe('deep');
      snow.ride(away, powder);
    }
    expect(snow.surfaceAt(powder)).toBe('tracked');
    const groomed = { x: 2000, y: 1300 };
    for (let i = 0; i < 20; i++) snow.ride(away, groomed);
    expect(snow.surfaceAt(groomed)).toBe('groomed');
  });

  test('each surface feels different, by the table', () => {
    expect(SNOW.groomed.glide).toBeGreaterThan(SNOW.powder.glide);
    expect(SNOW.powder.glide).toBeGreaterThan(SNOW.deep.glide);
    expect(SNOW.deep.drag).toBeGreaterThan(SNOW.powder.drag);
    expect(SNOW.deep.spray).toBeGreaterThan(SNOW.powder.spray);
    expect(SNOW.powder.spray).toBeGreaterThan(SNOW.groomed.spray);
    expect(SNOW['wind-packed'].chop).toBeGreaterThan(SNOW.groomed.chop);
    expect(SNOW['wind-packed'].grip).toBeLessThan(SNOW.groomed.grip);
  });
});

describe('momentum', () => {
  test.each(KINDS)('%s: a rider pointed downhill builds speed, and does not start at full speed', (kind) => {
    const snow = field();
    const r = newRide(kind, HOMEWARD);
    const speeds: number[] = [];
    run(r, DOWN, 3, snow, (now) => speeds.push(now.speed));
    expect(speeds[0]).toBeLessThan(10);
    expect(speeds[14]).toBeGreaterThan(speeds[0] + 20);
    expect(speeds[14]).toBeLessThan(RIDE[kind].down * 0.75);
    for (let i = 1; i < 30; i++) expect(speeds[i]).toBeGreaterThanOrEqual(speeds[i - 1] - 1e-9);
    expect(speeds[speeds.length - 1]).toBeGreaterThan(RIDE[kind].down * 0.9);
    expect(r.pos.y).toBeGreaterThan(HOMEWARD.y + 150);
  });

  test.each(KINDS)('%s: the hill pulls: quicker off the mark pointed down it than across it, and not at all pointed up it', (kind) => {
    const snow = field();
    const after = (steer: Vec): number => {
      const r = newRide(kind, HOMEWARD, steer);
      run(r, hold(steer), 0.8, snow);
      return r.speed;
    };
    const fall = slopeAt(HOMEWARD).fall;
    const down = after(fall);
    const across = after({ x: -fall.y, y: fall.x });
    const up = after({ x: -fall.x, y: -fall.y });
    expect(down).toBeGreaterThan(across * 1.4);
    expect(across).toBeGreaterThan(up + 4);
    // Straight back up an ordinary pitch from a standstill: no key held gets anybody moving.
    expect(up).toBe(0);
  });

  test.each(KINDS)('%s: cruising speed rises with the pitch and falls in soft snow', (kind) => {
    const steep = cruiseSpeed(kind, 1, 0.9, SNOW.groomed, 'groomed');
    const easy = cruiseSpeed(kind, 1, 0.3, SNOW.groomed, 'groomed');
    expect(steep).toBeGreaterThan(easy * 1.15);
    expect(cruiseSpeed(kind, 1, 0.45, SNOW.deep, 'deep')).toBeLessThan(cruiseSpeed(kind, 1, 0.45, SNOW.groomed, 'groomed'));
    // The pitch only helps a rider pointed down it.
    expect(cruiseSpeed(kind, 0, 0.9, SNOW.groomed, 'groomed')).toBeCloseTo(cruiseSpeed(kind, 0, 0.3, SNOW.groomed, 'groomed'), 6);
  });

  test.each(KINDS)('%s: letting go glides to a stop; the brake stops in well under half the distance', (kind) => {
    const snow = field();
    const stop = (input: RideInput): { distance: number; seconds: number } => {
      const r = atSpeed(kind, snow);
      const from = { ...r.pos };
      let seconds = 0;
      while (r.speed > 0.5 && seconds < 10) {
        stepRide(r, input, snow, DT);
        seconds += DT;
      }
      return { distance: dist(from, r.pos), seconds };
    };
    const glide = stop(NOTHING);
    const brake = stop(hold({ x: 0, y: 1 }, true));
    expect(glide.distance).toBeGreaterThan(30);
    expect(glide.distance).toBeLessThan(120);
    expect(glide.seconds).toBeGreaterThan(0.6);
    expect(brake.distance).toBeLessThan(glide.distance * 0.5);
    expect(brake.distance).toBeGreaterThan(5);
  });

  test('a board floats in deep snow where skis sink', () => {
    const loss = (kind: RiderKind): number => 1 - cruiseSpeed(kind, 1, 0.45, SNOW.deep, 'deep') / cruiseSpeed(kind, 1, 0.45, SNOW.groomed, 'groomed');
    expect(loss('board')).toBeLessThan(loss('ski') - 0.03);
    // A guest at home in powder gives up less speed to it than one who is not.
    expect(paceFactor('ski', 1, 0.45, 'deep', 1)).toBeGreaterThan(paceFactor('ski', 1, 0.45, 'deep', 0) + 0.05);
    expect(paceFactor('ski', 1, 0.45, 'groomed', 0)).toBeCloseTo(paceFactor('ski', 1, 0.45, 'groomed', 1), 6);
  });
});

describe('uphill, across and on the flat', () => {
  const fallAt = (p: Vec): Vec => slopeAt(p).fall;
  /** Hold a line relative to the fall line under the rider: 1 straight down it, 0 across it, -1 straight back up it. */
  const line = (r: RideState, downhill: number): RideInput => {
    const f = fallAt(r.pos);
    const side = Math.sqrt(1 - downhill * downhill);
    return hold({ x: f.x * downhill - f.y * side, y: f.y * downhill + f.x * side });
  };
  /** A rider already moving on a heading, as if they had carried the speed in from above. */
  const moving = (kind: RiderKind, downhill: number, speed: number, at: Vec = HOMEWARD): RideState => {
    const r = newRide(kind, at);
    const input = line(r, downhill);
    r.heading = Math.atan2(input.steer.y, input.steer.x);
    r.speed = speed;
    return r;
  };

  test.each(KINDS)('%s: momentum carries a rider a little way up the hill, and then it is gone', (kind) => {
    const snow = field();
    const r = moving(kind, -1, 90);
    const from = { ...r.pos };
    const speeds: number[] = [];
    let seconds = 0;
    while (seconds < 12) {
      stepRide(r, line(r, -1), snow, DT);
      speeds.push(r.speed);
      seconds += DT;
    }
    // Speed only ever falls: holding the key adds nothing on a climb.
    for (let i = 1; i < speeds.length; i++) expect(speeds[i]).toBeLessThanOrEqual(speeds[i - 1] + 1e-9);
    // It was carried uphill, by tens of metres and not by hundreds.
    const climbed = from.y - r.pos.y;
    expect(climbed).toBeGreaterThan(20);
    expect(climbed).toBeLessThan(110);
    // And there the rider stands, however long the key is held, and the ride says so.
    expect(r.speed).toBe(0);
    expect(r.stalled).toBeGreaterThan(5);
    const stood = { ...r.pos };
    run(r, line(r, -1), 5, snow);
    expect(dist(stood, r.pos)).toBeLessThan(0.01);
  });

  test.each(KINDS)('%s: the faster the rider arrives, the further up it carries them: speed is spent, not capped', (kind) => {
    const snow = field();
    const carry = (speed: number): number => {
      const r = moving(kind, -1, speed);
      const from = { ...r.pos };
      run(r, hold({ x: Math.cos(r.heading), y: Math.sin(r.heading) }), 8, snow);
      return dist(from, r.pos);
    };
    const slow = carry(40);
    const quick = carry(80);
    const fast = carry(120);
    expect(quick).toBeGreaterThan(slow * 1.8);
    expect(fast).toBeGreaterThan(quick * 1.25);
    // A steeper climb takes the same speed sooner.
    const steep = moving(kind, -1, 80, { x: 1000, y: 700 });
    const from = { ...steep.pos };
    run(steep, hold({ x: Math.cos(steep.heading), y: Math.sin(steep.heading) }), 8, snow);
    expect(slopeAt(from).pitch).toBeGreaterThan(slopeAt(HOMEWARD).pitch + 0.3);
    expect(dist(from, steep.pos)).toBeLessThan(quick * 0.75);
  });

  test.each(KINDS)('%s: the pull of the hill is its gradient along the heading, whichever way the screen points', (kind) => {
    for (const grade of [0.6, 0.3, 0.1]) {
      // Same heading turned to face down the hill and up it: equal and opposite pull, the same resistance.
      const down = rideAccel(kind, 50, grade, 'tracked', 0, false);
      const up = rideAccel(kind, 50, -grade, 'tracked', 0, false);
      expect(down - up).toBeCloseTo(2 * RIDE[kind].gravity * grade, 6);
      expect(up).toBeLessThan(0);
    }
    // Across the hill and on the flat there is no pull at all, only what the snow takes.
    expect(rideAccel(kind, 50, 0, 'tracked', 0, false)).toBeLessThan(0);
    expect(rideAccel(kind, 50, 0, 'deep', 0, false)).toBeLessThan(rideAccel(kind, 50, 0, 'tracked', 0, false) - 2);
    // Drag grows with speed, and a hard carve scrubs a little more.
    expect(rideAccel(kind, 100, 0.45, 'tracked', 0, false)).toBeLessThan(rideAccel(kind, 50, 0.45, 'tracked', 0, false));
    expect(rideAccel(kind, 100, 0.45, 'tracked', 1, false)).toBeLessThan(rideAccel(kind, 100, 0.45, 'tracked', 0, false) - 4);
    // The balance on the reference pitch is the quoted top speed.
    expect(Math.abs(rideAccel(kind, RIDE[kind].down, 0.45, 'tracked', 0, false))).toBeLessThan(1.2);
    // The fall line here leans off the screen's vertical, and the ride follows the fall line.
    const leaning = { x: 2300, y: 650 };
    const fall = fallAt(leaning);
    expect(Math.abs(fall.x)).toBeGreaterThan(0.4);
    const snow = field();
    const r = newRide(kind, leaning, fall);
    run(r, hold(fall), 1, snow);
    const straightDownTheScreen = newRide(kind, leaning, { x: 0, y: 1 });
    run(straightDownTheScreen, hold({ x: 0, y: 1 }), 1, snow);
    expect(r.speed).toBeGreaterThan(straightDownTheScreen.speed);
  });

  test.each(KINDS)('%s: a traverse loses speed, and deep snow takes it sooner', (kind) => {
    const after = (seed: string, at: Vec): { speed: number; surface: Surface } => {
      const snow = field(seed);
      const r = moving(kind, 0, 100, at);
      for (let i = 0; i < Math.round(3 / DT); i++) stepRide(r, line(r, 0), snow, DT);
      return { speed: r.speed, surface: r.surface };
    };
    const groomed = after(TOUR_SEED, HOMEWARD);
    expect(['groomed', 'tracked']).toContain(groomed.surface);
    expect(groomed.speed).toBeLessThan(70);
    expect(groomed.speed).toBeGreaterThan(20);
    const deep = after(TOUR_SEED, { x: 900, y: 3000 });
    expect(deep.surface).toBe('deep');
    expect(deep.speed).toBeLessThan(groomed.speed - 6);
  });

  test.each(KINDS)('%s: on the flat a rider coasts, slows, and is down to their own push', (kind) => {
    const snow = field();
    const flat = { x: 1100, y: 4390 };
    expect(slopeAt(flat).pitch).toBeLessThan(0.05);
    const r = newRide(kind, flat, { x: 1, y: -0.18 });
    r.speed = 90;
    const steer = hold({ x: 1, y: -0.18 });
    const speeds: number[] = [];
    run(r, steer, 6, snow, (now) => speeds.push(now.speed));
    // Coasting: still well under way after a second, and slower every moment until the push is all that is left.
    expect(speeds[Math.round(1 / DT)]).toBeGreaterThan(55);
    // (The ground is not quite level, so the steady skate at the end wanders by a hair.)
    for (let i = 1; i < speeds.length; i++) expect(speeds[i]).toBeLessThanOrEqual(speeds[i - 1] + 0.05);
    expect(r.speed).toBeLessThan(RIDE[kind].pushTo);
  });

  test('skis skate the flat and hold a gentle climb; a board does neither', () => {
    // On the flat a skier's push is worth a steady skate. A board scoots, far slower.
    const steady = (kind: RiderKind, grade: number): number => {
      let v = 0;
      for (let i = 0; i < 4000; i++) v = Math.max(0, v + rideAccel(kind, v, grade, 'groomed') / 100);
      return v;
    };
    expect(steady('ski', 0)).toBeGreaterThan(25);
    expect(steady('ski', 0)).toBeLessThan(RIDE.ski.pushTo);
    expect(steady('board', 0)).toBeLessThan(steady('ski', 0) * 0.55);
    // A gentle uphill grade: skis shuffle up it slowly, a board stands still.
    expect(steady('ski', -0.04)).toBeGreaterThan(8);
    expect(steady('ski', -0.04)).toBeLessThan(steady('ski', 0) * 0.8);
    expect(steady('board', -0.04)).toBe(0);
    // A real climb: nobody. That is what walking is for.
    for (const kind of KINDS) {
      expect(steady(kind, -0.2)).toBe(0);
      expect(steady(kind, -0.45)).toBe(0);
      expect(pushOf(kind, 0, -RIDE[kind].climbGrade)).toBe(0);
      expect(pushOf(kind, RIDE[kind].pushTo, 0)).toBe(0);
    }
    expect(climbLimit('ski')).toBeGreaterThan(0.05);
    expect(climbLimit('ski')).toBeLessThan(0.15);
    expect(climbLimit('board')).toBeLessThan(0.02);
    // Skis hold a traverse better than a board: more left after the same glide across the hill.
    const snow = field();
    const across = (kind: RiderKind): number => {
      const r = moving(kind, 0, 100);
      for (let i = 0; i < Math.round(6 / DT); i++) stepRide(r, line(r, 0), snow, DT);
      return r.speed;
    };
    expect(across('ski')).toBeGreaterThan(across('board') + 8);
    // Pointed down the hill a board keeps what it has at least as well as skis.
    expect(RIDE.board.down).toBeGreaterThanOrEqual(RIDE.ski.down);
  });

  test.each(KINDS)('%s: a climb ridden in coarse frames and in fine ones stops in the same place', (kind) => {
    const climb = (dt: number): RideState => {
      const snow = field();
      const r = moving(kind, -0.8, 100);
      const steer = hold({ x: Math.cos(r.heading), y: Math.sin(r.heading) });
      for (let i = 0; i < Math.round(5 / dt); i++) stepRide(r, steer, snow, dt);
      return r;
    };
    const coarse = climb(1 / 20);
    const fine = climb(1 / 144);
    expect(coarse.speed).toBe(0);
    expect(fine.speed).toBe(0);
    expect(dist(coarse.pos, fine.pos)).toBeLessThan(2);
  });

  test('walking is slow on the flat, a crawl on a steep climb, and never quick', () => {
    expect(hikeSpeed(0, 'groomed')).toBe(HIKE.flat);
    expect(HIKE.flat).toBeLessThan(RIDE.ski.down * 0.4);
    expect(hikeSpeed(-0.45, 'groomed')).toBeLessThan(HIKE.flat * 0.5);
    expect(hikeSpeed(-1, 'groomed')).toBeLessThan(hikeSpeed(-0.45, 'groomed') * 0.7);
    expect(hikeSpeed(-1, 'groomed')).toBeGreaterThan(5);
    expect(hikeSpeed(-0.45, 'deep')).toBeLessThan(hikeSpeed(-0.45, 'groomed'));
    // Downhill on foot is no faster than the flat.
    expect(hikeSpeed(0.45, 'groomed')).toBeLessThanOrEqual(HIKE.flat);
    expect(hikeEffort(-0.6, 'groomed')).toBe(1);
    expect(hikeEffort(0, 'groomed')).toBe(0);
    expect(hikeEffort(-0.2, 'deep')).toBeGreaterThan(hikeEffort(-0.2, 'groomed'));
  });
});

describe('turning', () => {
  test.each(KINDS)('%s: a turn takes room, and more of it the faster the rider is going', (kind) => {
    expect(RIDE[kind].down / turnLimit(kind, RIDE[kind].down)).toBeGreaterThan((RIDE[kind].down * 0.55) / turnLimit(kind, RIDE[kind].down * 0.55));
    // At walking pace the rider steps round on the spot.
    expect(5 / turnLimit(kind, 5)).toBeLessThan(2);
  });

  test('a snowboard takes a wider, slower, deeper turn than skis', () => {
    const snow = field();
    const turn = (kind: RiderKind): { drop: number; rollTime: number; lean: number } => {
      const r = atSpeed(kind, snow);
      const from = { ...r.pos };
      const heading = r.heading;
      let rollTime = -1;
      let lean = 0;
      let drop = 0;
      let seconds = 0;
      // Hard right, held until the rider is riding across the hill.
      while (seconds < 4) {
        stepRide(r, hold({ x: -1, y: 0 }), snow, DT);
        seconds += DT;
        lean = Math.max(lean, Math.abs(r.lean));
        if (rollTime < 0 && Math.abs(r.lean) > 0.5) rollTime = seconds;
        if (Math.abs(r.heading - heading) > 1.3) {
          drop = r.pos.y - from.y;
          break;
        }
      }
      return { drop, rollTime, lean };
    };
    const ski = turn('ski');
    const board = turn('board');
    expect(board.drop).toBeGreaterThan(ski.drop * 1.25);
    expect(board.rollTime).toBeGreaterThan(ski.rollTime * 1.2);
    expect(RIDE.board.radius).toBeGreaterThan(RIDE.ski.radius);
    expect(RIDE.board.response).toBeLessThan(RIDE.ski.response);
    // Deep lean: at the same sideways pull a board is further over.
    expect(RIDE.board.leanAt).toBeLessThan(RIDE.ski.leanAt);
    expect(board.lean).toBeGreaterThan(0.7);
  });

  test.each(KINDS)('%s: linked turns go through the whole cycle, in order, edge after edge', (kind) => {
    const snow = field();
    const r = atSpeed(kind, snow);
    const phases: TurnPhase[] = [];
    const sides: number[] = [];
    const period = kind === 'ski' ? 0.9 : 1.3;
    const steps = Math.round((period * 8) / DT);
    for (let i = 0; i < steps; i++) {
      const side = Math.floor((i * DT) / period) % 2 === 0 ? -1 : 1;
      stepRide(r, hold({ x: side * 0.85, y: 1 }), snow, DT);
      if (phases[phases.length - 1] !== r.phase) phases.push(r.phase);
      if (r.side !== 0 && sides[sides.length - 1] !== r.side) sides.push(r.side);
    }
    const story = phases.join('>');
    expect(story).toContain('initiate>engage>carve>release>transition>initiate>engage>carve>release>transition');
    expect(story).not.toContain('brake');
    // Left, right, left, right: one new edge each turn.
    expect(sides.length).toBeGreaterThanOrEqual(7);
    for (let i = 1; i < sides.length; i++) expect(sides[i]).toBe(-sides[i - 1]);
    expect(r.edge).toBeGreaterThanOrEqual(7);
    expect(r.edge).toBeLessThanOrEqual(9);
    expect(r.tumbles).toBe(0);
  });

  test.each(KINDS)('%s: a straight line is flat on the snow: no lean, no edge, nothing to throw', (kind) => {
    const snow = field();
    const r = atSpeed(kind, snow);
    const edges = r.edge;
    let intensity = 0;
    run(r, hold({ x: Math.cos(r.heading), y: Math.sin(r.heading) }), 1.5, snow, (now) => {
      intensity = Math.max(intensity, now.intensity);
      expect(now.phase).toBe('glide');
    });
    expect(intensity).toBeLessThan(0.05);
    expect(r.edge).toBe(edges);
  });

  test.each(KINDS)('%s: a hard turn is more intense than a gentle one', (kind) => {
    const snow = field();
    const peak = (x: number): number => {
      const r = atSpeed(kind, snow);
      let most = 0;
      run(r, hold({ x, y: 1 }), 1.2, snow, (now) => (most = Math.max(most, now.intensity)));
      return most;
    };
    expect(peak(-1.6)).toBeGreaterThan(peak(-0.25) + 0.2);
  });

  test.each(KINDS)('%s: asked to turn right round at speed, the rider skids, sheds the speed, and comes round', (kind) => {
    const snow = field();
    const r = atSpeed(kind, snow);
    const from = { ...r.pos };
    let braked = false;
    let lowest = Infinity;
    run(r, hold({ x: 0, y: -1 }), 3, snow, (now) => {
      braked ||= now.phase === 'brake';
      lowest = Math.min(lowest, now.speed);
    });
    expect(braked).toBe(true);
    expect(lowest).toBeLessThan(RIDE[kind].down * 0.4);
    expect(Math.sin(r.heading)).toBeLessThan(-0.9);
    // Round and climbing, not carried off down the hill.
    expect(r.pos.y - from.y).toBeLessThan(90);
  });

  test.each(KINDS)('%s: a point held under the nose is reached, not orbited', (kind) => {
    const snow = field();
    const r = atSpeed(kind, snow);
    // Close beside the rider: inside the circle they would carve at this speed.
    const target = { x: r.pos.x - 30, y: r.pos.y + 4 };
    let reached = false;
    let turned = 0;
    for (let i = 0; i < 240 && !reached; i++) {
      const before = r.heading;
      stepRide(r, hold({ x: target.x - r.pos.x, y: target.y - r.pos.y }), snow, DT);
      turned += Math.abs(Math.atan2(Math.sin(r.heading - before), Math.cos(r.heading - before)));
      reached = dist(r.pos, target) < 14;
    }
    // Skis come round and step back up to it. A board that overshoots has no way back up the hill: it pulls up
    // just below the point, out of momentum, and the rest is on foot. Neither circles it.
    if (kind === 'ski') expect(reached).toBe(true);
    else expect(reached || (r.speed < 1 && r.stalled > 0.5 && dist(r.pos, target) < 60)).toBe(true);
    expect(turned).toBeLessThan(Math.PI * 1.5);
  });

  test.each(KINDS)('%s: a light touch on an analog stick is a gentler turn at part speed', (kind) => {
    const snow = field();
    const ride = (push: number): RideState => {
      const r = newRide(kind, HOMEWARD);
      run(r, hold({ x: 0, y: push }), 3, snow);
      return r;
    };
    expect(ride(0.3).speed).toBeLessThan(ride(1).speed * 0.8);
    expect(ride(0.3).speed).toBeGreaterThan(20);
  });
});

describe('riding to a spot', () => {
  test.each(KINDS)('%s: stops on a place it is sent to, and rides through one that is only on the way', (kind) => {
    const snow = field();
    const target = { x: HOMEWARD.x + 40, y: HOMEWARD.y + 420 };
    const to = (through: boolean): { r: RideState; arrived: boolean } => {
      const r = newRide(kind, HOMEWARD);
      let arrived = false;
      for (let i = 0; i < 600 && !arrived; i++) arrived = stepRide(r, { steer: { x: 0, y: 0 }, brake: false, target, through, pace: 1 }, snow, DT).arrived;
      return { r, arrived };
    };
    const stop = to(false);
    expect(stop.arrived).toBe(true);
    expect(dist(stop.r.pos, target)).toBeLessThan(RIDE_RULES.arriveAt + 2);
    expect(stop.r.speed).toBeLessThan(45);
    const pass = to(true);
    expect(pass.arrived).toBe(true);
    expect(pass.r.speed).toBeGreaterThan(70);
  });

  test.each(KINDS)('%s: links turns down a line when there is room, and holds the pace down when asked', (kind) => {
    const snow = field();
    const target = { x: HOMEWARD.x + 60, y: HOMEWARD.y + 900 };
    const r = newRide(kind, HOMEWARD);
    let edges = 0;
    for (let i = 0; i < 180; i++) stepRide(r, { steer: { x: 0, y: 0 }, brake: false, target, through: true, pace: 1 }, snow, DT);
    edges = r.edge;
    expect(edges).toBeGreaterThanOrEqual(kind === 'ski' ? 3 : 2);
    const slow = newRide(kind, HOMEWARD);
    for (let i = 0; i < 180; i++) stepRide(slow, { steer: { x: 0, y: 0 }, brake: false, target, through: true, pace: 0.68 }, snow, DT);
    expect(slow.pos.y).toBeLessThan(r.pos.y - 60);
  });

  test.each(KINDS)('%s: holding the pace down slows a rider on a gentle run as on a steep one, where the hill gives less than a cruise', (kind) => {
    const snow = field();
    // Five seconds straight down the fall line from all over the mountain, at full pace and held down, sorted by how steep it is there.
    const byPitch = new Map<number, number[]>();
    for (let y = 300; y <= 4400; y += 110) {
      for (let x = 300; x <= 4200; x += 110) {
        const ridden = (pace: number): RideState => {
          const r = newRide(kind, { x, y });
          for (let i = 0; i < 150; i++) stepRide(r, { steer: slopeAt(r.pos).fall, brake: false, target: null, through: false, pace }, snow, DT);
          return r;
        };
        const full = ridden(1);
        const eased = ridden(0.68);
        if (full.bumps > 0 || eased.bumps > 0 || full.speed < 20) continue;
        const band = Math.round(slopeAt(full.pos).pitch * 10) / 10;
        if (band < 0.1) continue;
        byPitch.set(band, [...(byPitch.get(band) ?? []), eased.speed / full.speed]);
      }
    }
    expect([...byPitch.keys()].filter((band) => band <= 0.3).length).toBeGreaterThanOrEqual(3);
    for (const [band, shares] of byPitch) {
      const mean = shares.reduce((sum, v) => sum + v, 0) / shares.length;
      expect(mean, `pitch ${band}`).toBeLessThan(0.8);
      expect(mean, `pitch ${band}`).toBeGreaterThan(0.55);
      expect(Math.max(...shares), `pitch ${band}`).toBeLessThan(0.92);
    }
  });
});

describe('determinism', () => {
  test.each(KINDS)('%s: the same inputs give the same run, to the last digit', (kind) => {
    const script = (): RideState => {
      const snow = field();
      const r = newRide(kind, HOMEWARD);
      for (let i = 0; i < 400; i++) {
        const side = Math.floor(i / 31) % 2 === 0 ? -1 : 1;
        stepRide(r, hold({ x: side * 0.9, y: 1 }, i > 360), snow, DT);
      }
      return r;
    };
    expect(script()).toEqual(script());
  });

  test.each(KINDS)('%s: a long frame and a short one ride the same line', (kind) => {
    const ride = (dt: number): RideState => {
      const snow = field();
      const r = newRide(kind, HOMEWARD);
      const steps = Math.round(6 / dt);
      for (let i = 0; i < steps; i++) {
        const side = Math.floor((i * dt) / 1.1) % 2 === 0 ? -1 : 1;
        stepRide(r, hold({ x: side * 0.9, y: 1 }), snow, dt);
      }
      return r;
    };
    const coarse = ride(1 / 30);
    const fine = ride(1 / 120);
    // Six seconds and some six hundred metres of linked turns, and the two end within a few ski lengths.
    expect(dist(coarse.pos, fine.pos)).toBeLessThan(14);
    expect(Math.abs(coarse.speed - fine.speed)).toBeLessThan(3);
  });
});

/** A tree with a clear run down on to it from straight above. */
function openTree(): Obstacle {
  const found = allObstacles().find((o) => {
    if (o.kind !== 'tree' || o.pos.y < 2400 || o.pos.y > 4000) return false;
    for (let d = 16; d <= 150; d += 8) {
      const p = { x: o.pos.x, y: o.pos.y - d };
      if (!clearAt(p, OBSTACLE.rider + 1) || nearestObstacle(p, 9)) return false;
    }
    for (let d = 14; d <= 60; d += 8) if (!clearAt({ x: o.pos.x - 16, y: o.pos.y + d }, OBSTACLE.rider) || !clearAt({ x: o.pos.x + 16, y: o.pos.y + d }, OBSTACLE.rider)) return false;
    return true;
  });
  if (!found) throw new Error('no tree with a clear approach');
  return found;
}

describe('trees, rocks and walls', () => {
  test('the trunks a rider hits are the trees the painter draws', () => {
    const props = buildScenery();
    const obstacles = allObstacles();
    expect(obstacles.length).toBe(props.length);
    obstacles.forEach((o, i) => {
      expect(o.prop).toBe(i);
      expect(dist(o.pos, props[i].pos)).toBeLessThan(8);
      expect(o.kind).toBe(props[i].kind === 'rock' ? 'boulder' : props[i].kind === 'krummholz' ? 'bush' : 'tree');
      expect(o.r).toBeGreaterThan(3);
      expect(o.r).toBeLessThan(20);
    });
    expect(obstacles.filter((o) => o.kind === 'boulder').length).toBeGreaterThan(10);
  });

  test.each(KINDS)('%s: straight into a trunk at speed is a tumble, then back on the snow; nobody ends up inside it', (kind) => {
    const snow = field();
    const tree = openTree();
    // Arriving at speed: deep snow on an easy pitch would not get anyone this fast from a standing start.
    const r = newRide(kind, { x: tree.pos.x, y: tree.pos.y - 80 });
    r.speed = RIDE[kind].down;
    let tumbled = false;
    let hit = false;
    for (let i = 0; i < 150; i++) {
      const out = stepRide(r, DOWN, snow, DT);
      tumbled ||= out.tumbled;
      hit ||= out.hit !== null;
      expect(dist(r.pos, tree.pos)).toBeGreaterThanOrEqual(tree.r + OBSTACLE.rider - 0.01);
    }
    expect(hit).toBe(true);
    expect(tumbled).toBe(true);
    expect(r.tumbles).toBe(1);
    expect(r.lastHit?.kind).toBe('tree');
    expect(r.lastHit?.prop).toBe(tree.prop);
    // Down for a moment, then riding again.
    expect(r.down).toBe(0);
    expect(r.pos.y).toBeGreaterThan(tree.pos.y);
  });

  test.each(KINDS)('%s: a slow touch or a glancing one is a bump, not a crash', (kind) => {
    const snow = field();
    const tree = openTree();
    // Slow and square.
    const slow = newRide(kind, { x: tree.pos.x, y: tree.pos.y - 22 });
    run(slow, hold({ x: 0, y: 0.25 }), 3, snow);
    expect(slow.tumbles).toBe(0);
    expect(slow.pos.y).toBeGreaterThan(tree.pos.y);
    // Fast, and off to one side: the shoulder catches it.
    const glance = newRide(kind, { x: tree.pos.x + tree.r + OBSTACLE.rider - 1.5, y: tree.pos.y - 150 });
    for (let i = 0; i < 200 && glance.pos.y < tree.pos.y + 40; i++) stepRide(glance, DOWN, snow, DT);
    expect(glance.bumps).toBeGreaterThanOrEqual(1);
    expect(glance.tumbles).toBe(0);
    expect(glance.pos.y).toBeGreaterThanOrEqual(tree.pos.y + 40);
    expect(glance.speed).toBeGreaterThan(30);
  });

  test('a boulder is solid from every side', () => {
    const boulder = allObstacles().find((o) => o.kind === 'boulder') as Obstacle;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
      const from = { x: boulder.pos.x + Math.cos(a) * 60, y: boulder.pos.y + Math.sin(a) * 60 };
      let pos = from;
      for (let i = 0; i < 60; i++) pos = moveThrough(pos, { x: pos.x - Math.cos(a) * 3, y: pos.y - Math.sin(a) * 3 }).pos;
      expect(dist(pos, boulder.pos)).toBeGreaterThanOrEqual(boulder.r + OBSTACLE.rider - 0.01);
    }
  });

  test.each(KINDS)('%s: nobody rides through a Kestrel rib, a cliff band or the Hourglass Wall', (kind) => {
    const snow = field();
    // Across the upper chutes, east to west, through every rib on the way.
    const r = newRide(kind, { x: 2700, y: 960 }, { x: -1, y: 0 });
    for (let i = 0; i < 600; i++) {
      stepRide(r, hold({ x: -1, y: 0.05 }), snow, DT);
      expect(inWall(r.pos, OBSTACLE.rider - 0.5)).toBe(false);
      expect(walkable(r.pos)).toBe(true);
    }
    // Into the wall of the gully.
    const wall = ROCKS[0].polygon;
    const cx = wall.reduce((sum, p) => sum + p.x, 0) / wall.length;
    const cy = wall.reduce((sum, p) => sum + p.y, 0) / wall.length;
    const g = newRide(kind, { x: cx + 160, y: cy - 40 }, { x: -1, y: 0 });
    for (let i = 0; i < 300; i++) {
      stepRide(g, hold({ x: cx - g.pos.x, y: cy - g.pos.y }), snow, DT);
      expect(pointInPolygon(g.pos, wall)).toBe(false);
    }
  });

  test('the way round a rib is round its end, never through it', () => {
    const rib = KESTREL_RIBS[0];
    const mid = rib[1];
    const from = { x: mid.x + 70, y: mid.y };
    const to = { x: mid.x - 70, y: mid.y };
    let pos = from;
    let steps = 0;
    while (dist(pos, to) > 10 && steps++ < 400) {
      const aim = wayAround(pos, to);
      const d = dist(pos, aim) || 1;
      pos = moveThrough(pos, { x: pos.x + ((aim.x - pos.x) / d) * 4, y: pos.y + ((aim.y - pos.y) / d) * 4 }).pos;
      expect(inWall(pos, OBSTACLE.rider - 0.5)).toBe(false);
    }
    expect(dist(pos, to)).toBeLessThanOrEqual(10);
    // With nothing in the way, the way round is the way there.
    expect(wayAround(HOMEWARD, { x: HOMEWARD.x, y: HOMEWARD.y + 200 })).toEqual({ x: HOMEWARD.x, y: HOMEWARD.y + 200 });
  });

  test('ground is rideable, technical, a cliff edge or impassable', () => {
    expect(terrainAt({ x: 2000, y: 1300 })).toBe('rideable');
    expect(terrainAt(NODES.plaza)).toBe('rideable');
    expect(terrainAt(ZONES['kestrel-chutes'].anchor)).toBe('technical');
    expect(terrainAt({ x: 1000, y: 620 })).toBe('technical');
    const rib = KESTREL_RIBS[0][1];
    expect(terrainAt(rib)).toBe('impassable');
    expect(terrainAt({ x: rib.x + 30, y: rib.y })).toBe('cliff-edge');
    const wall = ROCKS[0].polygon;
    expect(terrainAt({ x: wall.reduce((s, p) => s + p.x, 0) / wall.length, y: wall.reduce((s, p) => s + p.y, 0) / wall.length })).toBe('impassable');
    expect(terrainAt({ x: -50, y: 2000 })).toBe('impassable');
  });

  test('a rider put somewhere they cannot be is set down on the nearest clear snow', () => {
    const tree = openTree();
    const rib = KESTREL_RIBS[1][1];
    const wall = ROCKS[0].polygon[0];
    for (const bad of [tree.pos, rib, wall, { x: -400, y: 900 }, { x: 5000, y: 9000 }, { x: 1600, y: 100 }]) {
      const spot = nearestClear(bad);
      expect(clearAt(spot)).toBe(true);
      expect(spot).toEqual(nearestClear(bad));
    }
    expect(dist(nearestClear(tree.pos), tree.pos)).toBeLessThan(30);
    // Somewhere already clear is left alone.
    expect(nearestClear(HOMEWARD)).toEqual(HOMEWARD);
  });
});

/** Send a rider from one spot to another and report what they passed on the way. */
function weave(kind: RiderKind, start: Vec, end: Vec): { r: RideState; arrived: boolean; passed: number; closest: number } {
  const snow = field();
  const from = nearestClear(start);
  const to = nearestClear(end);
  const r = newRide(kind, from);
  let arrived = false;
  let closest = Infinity;
  const seen = new Set<number>();
  for (let i = 0; i < 1800 && !arrived; i++) {
    arrived = stepRide(r, { steer: { x: 0, y: 0 }, brake: false, target: to, through: false, pace: 1 }, snow, DT).arrived;
    const near = nearestObstacle(r.pos, 30);
    if (near) {
      closest = Math.min(closest, near.gap);
      seen.add(near.obstacle.prop);
    }
    expect(clearAt(r.pos, OBSTACLE.rider - 0.05)).toBe(true);
  }
  return { r, arrived, passed: seen.size, closest };
}

describe('weaving through the trees', () => {
  test.each(KINDS)('%s: a rider sent through the stands of Spruce Glades gets through them, round every trunk', (kind) => {
    const glades = ZONES['spruce-glades'].polygon;
    // Down the timbered west side, not the cut lane.
    const start = { x: 2270, y: 2660 };
    const end = { x: 2420, y: 3180 };
    expect(pointInPolygon(nearestClear(start), glades)).toBe(true);
    expect(pointInPolygon(nearestClear(end), glades)).toBe(true);
    const out = weave(kind, start, end);
    expect(out.arrived).toBe(true);
    expect(out.passed).toBeGreaterThanOrEqual(3);
    expect(out.closest).toBeGreaterThanOrEqual(OBSTACLE.rider - 0.05);
    expect(out.r.tumbles).toBe(0);
  });

  test.each(KINDS)('%s: and through thick timber well off any run, brushing branches on the way', (kind) => {
    const out = weave(kind, { x: 900, y: 2900 }, { x: 960, y: 3700 });
    expect(out.arrived).toBe(true);
    expect(out.passed).toBeGreaterThanOrEqual(5);
    expect(out.r.tumbles).toBe(0);
    // Close enough to the branches to shake them.
    expect(out.r.brushes).toBeGreaterThan(0);
  });
});
