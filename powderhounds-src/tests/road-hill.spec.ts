// The big hill in the middle of the Valley Road: the road swept round its foot, flat out; the way straight over the
// top of it, up a steep climb to a launch rock and down through a field of pillows; and the fast sled's overboost.
import { describe, expect, it } from 'vitest';
import { FIGURE, roadDogScale } from '../src/game/figure-scale';
import { kmh, sledKmh } from '../src/sim/units';
import { SNOWMOBILE_MODE, newSnowmobile, seatSnowmobile, stepSnowmobile } from '../src/sim/snowmobile';
import type { SnowmobileInput, SnowmobileState, SnowmobileWorld } from '../src/sim/snowmobile';
import {
  HILL_ROCK, HILL_WAY, PILLOWS, ROAD, SHORT_CUTS, hillAt, hillLine, hillRise, roadAt, roadCurve, roadPilot, roadPoint, roadSnow, valleyForest, valleyHeight, valleySledWorld, wayAt,
} from '../src/sim/valley-road';

const H = ROAD.hill;
const T = SNOWMOBILE_MODE.sport;
const world = valleySledWorld(() => null);
const flat: SnowmobileWorld = { heightAt: () => 0, snowAt: () => 'packed', solid: () => null, blocked: () => null };

interface Drive { seconds: number; top: number; boosted: number; fast: number; crashed: boolean; launches: { x: number; y: number }[]; landings: { x: number; y: number }[]; highest: number; slowest: number; sled: SnowmobileState }

/** Drive from `from` along the road until `until`: by the road, or over the hill `off` to the side of its line. */
function drive(from: number, until: number, way: 1 | -1, over: boolean, pace = 1, off = 0): Drive {
  const a = roadPoint(from);
  const sled = newSnowmobile(a.pos, Math.atan2(a.tangent.y * way, a.tangent.x * way), 'sport');
  seatSnowmobile(sled, world);
  const line = hillLine(10);
  const out: Drive = { seconds: 0, top: 0, boosted: 0, fast: 0, crashed: false, launches: [], landings: [], highest: 0, slowest: Infinity, sled };
  const dt = 1 / 60;
  for (; out.seconds < 120; out.seconds += dt) {
    let input: SnowmobileInput = roadPilot({ x: sled.x, y: sled.y }, sled.heading, sled.speed, way, pace);
    if (over && sled.y < H.leave + 300 && sled.y > H.join - 300 && Math.abs(sled.x - H.axis) < 500) {
      const ty = sled.y - way * (60 + 0.3 * sled.speed);
      const k = Math.max(0, Math.min(line.length - 1, Math.round((H.leave - ty) / 10)));
      const aim = ty > H.leave || ty < H.join ? roadPoint(roadAt(sled.x, sled.y).s + way * 120).pos : { x: line[k].x + off, y: ty };
      let turn = Math.atan2(aim.y - sled.y, aim.x - sled.x) - sled.heading;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      input = { throttle: pace, brake: 0, steer: Math.max(-1, Math.min(1, turn * 2.6)) };
      if (sled.y < 6400 && sled.y > 5700) out.slowest = Math.min(out.slowest, sled.speed);
    }
    const was = sled.status;
    stepSnowmobile(sled, input, world, dt);
    if (sled.status === 'airborne' && was !== 'airborne') out.launches.push({ x: sled.x, y: sled.y });
    if (sled.status !== 'airborne' && was === 'airborne') out.landings.push({ x: sled.x, y: sled.y });
    if (sled.status === 'airborne') out.highest = Math.max(out.highest, sled.clearance);
    if (sled.status === 'crashed' || sled.status === 'tipped' || sled.status === 'bogged') out.crashed = true;
    out.top = Math.max(out.top, sled.speed);
    if (sled.overboost > 0.9) out.boosted += dt;
    if (sled.speed > T.topSpeed * 1.1) out.fast += dt;
    const s = wayAt(sled.x, sled.y).s;
    if (way === 1 ? s >= until : s <= until) break;
  }
  return out;
}

describe('the fast sled’s overboost', () => {
  const run = (throttle: number, seconds: number, sled = newSnowmobile({ x: 0, y: 0 }, 0, 'sport')): SnowmobileState => {
    for (let t = 0; t < seconds; t += 1 / 120) stepSnowmobile(sled, { throttle, brake: 0, steer: 0 }, flat, 1 / 120);
    return sled;
  };

  it('comes in after two seconds flat out, and takes the sled gradually to a fifth over its top speed', () => {
    expect(T.overboost).toMatchObject({ after: 2, gain: 0.2 });
    const sled = run(1, 1.9);
    expect(sled.overboost).toBe(0);
    run(1, 0.6, sled);
    expect(sled.overboost).toBeGreaterThan(0);
    expect(sled.overboost).toBeLessThan(0.3);
    // Gradually: more than a second in, it is not half way there.
    run(1, 0.7, sled);
    expect(sled.overboost).toBeLessThan(0.5);
    run(1, 14, sled);
    expect(sled.overboost).toBe(1);
    expect(sled.speed).toBeGreaterThan(T.topSpeed * 1.17);
    expect(sled.speed).toBeLessThanOrEqual(T.topSpeed * 1.2 + 0.5);
  });

  it('is lost within a second of coming off the throttle, and is not had at all on less than all of it', () => {
    const sled = run(1, 16);
    expect(sled.overboost).toBe(1);
    run(0.5, 0.9, sled);
    expect(sled.overboost).toBe(0);
    expect(sled.full).toBe(0);
    run(0.5, 12, sled);
    expect(sled.speed).toBeLessThan(T.topSpeed);
    const easy = run(0.9, 20);
    expect(easy.overboost).toBe(0);
    expect(easy.speed).toBeLessThanOrEqual(T.topSpeed + 0.5);
    // The other sleds have none.
    expect(SNOWMOBILE_MODE.arcade.overboost).toBeUndefined();
    expect(run(1, 20, newSnowmobile({ x: 0, y: 0 }, 0, 'arcade')).speed).toBeLessThanOrEqual(SNOWMOBILE_MODE.arcade.topSpeed + 0.5);
  });
});

describe('the road round the big hill', () => {
  it('swings out to the west round its foot in one long gentle sweep, and never climbs it', () => {
    let west = Infinity;
    let sharpest = 0;
    for (let s = HILL_WAY.from; s <= HILL_WAY.to; s += 20) {
      const p = roadPoint(s).pos;
      west = Math.min(west, p.x);
      sharpest = Math.max(sharpest, Math.abs(roadCurve(s)));
      // The road and its shoulders are clear of the hill.
      for (const side of [-ROAD.shoulder, 0, ROAD.shoulder]) expect(hillRise(p.x + side, p.y)).toBe(0);
    }
    expect(ROAD.legs[1] - west).toBeGreaterThan(800);
    // Gentle enough to hold a fifth over top speed all the way round.
    expect(Math.sqrt(380 / sharpest)).toBeGreaterThan(T.topSpeed * 1.2);
    expect(HILL_WAY.to - HILL_WAY.from).toBeGreaterThan(3300);
  });

  it('can be taken on the overboost: reached on the way in and held round the hill', () => {
    const round = drive(HILL_WAY.from - 1400, HILL_WAY.to + 200, 1, false);
    expect(round.crashed).toBe(false);
    expect(round.boosted).toBeGreaterThan(4);
    expect(round.fast).toBeGreaterThan(4.5);
    expect(round.top).toBeGreaterThan(T.topSpeed * 1.17);
    const back = drive(HILL_WAY.to + 1400, HILL_WAY.from - 200, -1, false);
    expect(back.crashed).toBe(false);
    expect(back.fast).toBeGreaterThan(3.5);
  });
});

describe('the way over the top of the big hill', () => {
  it('leaves the road and comes back to it, straight over a hill that stands high above the valley', () => {
    const line = hillLine(20);
    const a = line[0];
    const z = line[line.length - 1];
    expect(roadAt(a.x, a.y).d).toBeLessThan(3);
    expect(roadAt(z.x, z.y).d).toBeLessThan(3);
    expect(HILL_WAY.to).toBeGreaterThan(HILL_WAY.from);
    // Shorter than the road round, and it counts as the same stretch of road for whoever is on it.
    expect(H.leave - H.join).toBeLessThan(HILL_WAY.to - HILL_WAY.from - 300);
    let last = -Infinity;
    for (const p of line) {
      const fix = hillAt(p.x, p.y);
      expect(fix).not.toBeNull();
      expect(fix!.d).toBeLessThan(1);
      expect(fix!.s).toBeGreaterThanOrEqual(last);
      last = fix!.s;
    }
    const top = { x: H.axis, y: H.rock.at + 60 };
    const way = wayAt(top.x, top.y);
    expect(way.on).toBe('cut');
    expect(way.cut).toBe(SHORT_CUTS.length);
    expect(way.s).toBeGreaterThan(HILL_WAY.from);
    expect(way.s).toBeLessThan(HILL_WAY.to);
    const foot = roadPoint(HILL_WAY.from).pos;
    expect(valleyHeight(top.x, top.y) - valleyHeight(foot.x, foot.y)).toBeGreaterThan(300);
    // Nothing else in the valley is anything like as high.
    expect(valleyHeight(top.x, top.y)).toBeGreaterThan(valleyHeight(ROAD.legs[0] + 500, 5600) + 200);
  });

  it('is a steep climb from the south, but never one that buries a sled', () => {
    let steepest = 0;
    let steep = 0;
    for (let y = 6600; y > 5600; y -= 20) {
      const grade = (valleyHeight(H.axis, y - 10) - valleyHeight(H.axis, y + 10)) / 20;
      steepest = Math.max(steepest, grade);
      if (grade > 0.3) steep += 20;
      expect(roadSnow(H.axis, y)).toBe('packed');
      expect(valleyForest(H.axis, y)).toBe(0);
    }
    expect(steepest).toBeGreaterThan(0.4);
    expect(steepest).toBeLessThan(T.buryGrade);
    expect(steep).toBeGreaterThan(500);
    // Timber stands either side of it.
    expect(valleyForest(H.axis + 140, 6200)).toBeGreaterThan(0.2);
  });

  it('has a launch rock at the far edge of the top, with a drop behind it', () => {
    const R = H.rock;
    const { pos } = HILL_ROCK;
    const lip = hillRise(pos.x, pos.y + 1);
    expect(lip - hillRise(pos.x, pos.y + R.ramp + 10)).toBeGreaterThan(R.high * 0.9);
    expect(lip - hillRise(pos.x, pos.y - R.back - 4)).toBeGreaterThan(R.high);
    // It can be driven round.
    expect(hillRise(pos.x + R.half + R.edge + 6, pos.y + 1)).toBeLessThan(lip - R.high * 0.9);
    // Beyond it the hill falls away to land on.
    expect(valleyHeight(pos.x, pos.y - 40) - valleyHeight(pos.x, pos.y - 240)).toBeGreaterThan(60);
  });

  it('comes down through an open field of pillows in powder', () => {
    const F = H.field;
    expect(PILLOWS.length).toBeGreaterThanOrEqual(20);
    for (const p of PILLOWS) {
      expect(p.y).toBeLessThan(F.from);
      expect(p.y).toBeGreaterThan(F.to);
      expect(Math.abs(p.x - H.axis)).toBeLessThan(F.half);
      // Each stands proud of the snow round it, and is powder, not timber.
      const round = [0, 1, 2, 3].map((k) => valleyHeight(p.x + Math.cos(k * 1.57 + 0.6) * p.round * 2.6, p.y + Math.sin(k * 1.57 + 0.6) * p.round * 2.6));
      expect(valleyHeight(p.x, p.y)).toBeGreaterThan(Math.min(...round) + p.high * 0.5);
      expect(roadSnow(p.x, p.y)).toBe('soft');
      expect(valleyForest(p.x, p.y)).toBe(0);
      expect(world.blocked!({ x: p.x, y: p.y }, { x: p.x + 1, y: p.y })).toBeNull();
    }
    // The whole field is open and can be driven; well out beyond it the sled is turned back.
    for (let y = F.from - 40; y > F.to + 40; y -= 60) {
      for (const a of [-F.half + 20, 0, F.half - 20]) {
        expect(valleyForest(H.axis + a, y)).toBe(0);
        expect(roadSnow(H.axis + a, y)).toBe('soft');
        expect(world.blocked!({ x: H.axis + a, y }, { x: H.axis + a, y: y - 1 })).toBeNull();
      }
    }
    expect(world.blocked!({ x: H.axis + 430, y: 5000 }, { x: H.axis + 431, y: 5000 })).not.toBeNull();
  });

  it('is driven flat out: up the climb on the overboost, off the rock, down into the pillows and back to the road', () => {
    const over = drive(HILL_WAY.from - 800, HILL_WAY.to + 300, 1, true);
    expect(over.crashed).toBe(false);
    expect(over.sled.status === 'riding' || over.sled.status === 'airborne').toBe(true);
    expect(wayAt(over.sled.x, over.sled.y).on).toBe('road');
    // It holds its speed up the climb, with the overboost in.
    expect(over.slowest).toBeGreaterThan(T.topSpeed * 0.7);
    expect(over.boosted).toBeGreaterThan(3);
    // Off the rock and a long way down the hill before it lands, in the field.
    const off = over.launches.find((p) => Math.abs(p.y - H.rock.at) < 90 && Math.abs(p.x - H.axis) < H.rock.half + H.rock.edge);
    expect(off).toBeDefined();
    expect(over.highest).toBeGreaterThan(40);
    const down = over.landings.find((p) => p.y < H.rock.at - 100);
    expect(down).toBeDefined();
    expect(down!.y).toBeGreaterThan(H.field.to - 100);
    expect(Math.abs(down!.x - H.axis)).toBeLessThan(H.field.half);
  });

  it('can be taken on any line and at any pace without a crash, and bounces a sled down through the pillows', () => {
    let bounces = 0;
    for (const pace of [1, 0.8, 0.6]) {
      for (const off of [0, 30, -30, 60, -60]) {
        const run = drive(HILL_WAY.from - 800, HILL_WAY.to + 300, 1, true, pace, off);
        expect(run.crashed, `pace ${pace} off ${off}`).toBe(false);
        expect(wayAt(run.sled.x, run.sled.y).s, `pace ${pace} off ${off}`).toBeGreaterThanOrEqual(HILL_WAY.to);
        bounces += run.launches.filter((p) => p.y < H.pillows.rows[0] + 60 && p.y > H.pillows.rows[1] - 60).length;
      }
    }
    // Two or three times a run at the least, taken over all of them.
    expect(bounces).toBeGreaterThanOrEqual(36);
  });

  it('can be driven the other way on the road home: up through the pillows and down the climb', () => {
    const back = drive(HILL_WAY.to + 800, HILL_WAY.from - 300, -1, true);
    expect(back.crashed).toBe(false);
    expect(wayAt(back.sled.x, back.sled.y).s).toBeLessThanOrEqual(HILL_WAY.from);
  });
});

describe('Moxie, thrown off the fast sled', () => {
  it('is drawn the size she was on it, not the smaller size she hunts at', () => {
    const usual = FIGURE.follow * FIGURE.dog;
    expect(usual).toBeLessThan(0.7);
    expect(roadDogScale(null)).toBe(usual);
    expect(roadDogScale({ thrown: null, chase: null })).toBe(usual);
    expect(roadDogScale({ thrown: { t: 0.2 }, chase: null })).toBe(1);
    expect(roadDogScale({ thrown: { t: 3 }, chase: null })).toBe(1);
    // When she will not ride and goes after squirrels, she eases to her hunting size rather than jumping to it.
    expect(roadDogScale({ thrown: null, chase: { t: 0 } })).toBe(1);
    const mid = roadDogScale({ thrown: null, chase: { t: 0.75 } });
    expect(mid).toBeLessThan(1);
    expect(mid).toBeGreaterThan(usual);
    expect(roadDogScale({ thrown: null, chase: { t: 4 } })).toBeCloseTo(usual, 6);
  });
});

describe('the fast sled’s speedometer', () => {
  it('reads what a real snowmobile does: 100 mph at its top speed and 120 mph in the overboost', () => {
    expect(sledKmh(0)).toBe(0);
    expect(sledKmh(T.topSpeed)).toBe(161);
    expect(sledKmh(T.topSpeed * (1 + (T.overboost?.gain ?? 0)))).toBe(193);
    // The mountain's own scale read the same speeds far too high, and is left as it was for everything else.
    expect(kmh(T.topSpeed)).toBeGreaterThan(250);
  });
});
