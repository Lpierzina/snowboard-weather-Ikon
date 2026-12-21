// The Valley Road, wider: twice the packed width, banks of plowed snow along its sides to jump from, and two tight
// short cuts through the deep timber across the inside of the hairpins. And the fast sled as it sets off and lands.
import { describe, expect, it } from 'vitest';
import { SnowmobileActor } from '../src/game/chase/snowmobile-visuals';
import { SnowmobileEffects } from '../src/game/chase/snowmobile-effects';
import { HeliDropSim } from '../src/sim/heli-drop';
import type { RoadState } from '../src/sim/road-run';
import { SNOWMOBILE_ROAD_SEED } from '../src/sim/scenario';
import { SNOWMOBILE, SNOWMOBILE_MODE, newSnowmobile, seatSnowmobile, stepSnowmobile, type SnowmobileEvent, type SnowmobileInput, type SnowmobileWorld } from '../src/sim/snowmobile';
import {
  BANKS, CREEK_CROSSINGS, CRESTS, ROAD, ROAD_LENGTH, SHORT_CUTS, cutAt, roadAt, roadPilot, roadPoint, roadSnow, valleyForest, valleyHeight, valleyScenery, valleySledWorld, wayAt,
} from '../src/sim/valley-road';

const FRAME = 1 / 60;
const open: SnowmobileWorld = valleySledWorld(() => null);
const flat: SnowmobileWorld = { heightAt: () => 0, snowAt: () => 'packed' };

describe('the wider valley road', () => {
  it('is twice as wide as it was, packed from edge to edge, with the timber stood back from it', () => {
    expect(ROAD.packed).toBe(72);
    expect(ROAD.shoulder).toBeGreaterThan(ROAD.packed);
    expect(ROAD.timber).toBeGreaterThan(ROAD.shoulder);
    for (let s = 400; s < ROAD_LENGTH - 400; s += 977) {
      const at = roadPoint(s);
      const n = { x: -at.tangent.y, y: at.tangent.x };
      for (const across of [-70, -40, 0, 40, 70]) {
        const x = at.pos.x + n.x * across;
        const y = at.pos.y + n.y * across;
        expect(roadSnow(x, y)).toBe('packed');
        expect(valleyForest(x, y)).toBe(0);
      }
    }
    for (const tree of valleyScenery()) expect(roadAt(tree.pos.x, tree.pos.y).d).toBeGreaterThanOrEqual(ROAD.timber);
  });

  it('has its big jumps on the sides: banks of snow higher than anything in the middle, on alternate sides', () => {
    expect(BANKS.length).toBeGreaterThanOrEqual(20);
    const tallestCrest = Math.max(...CRESTS.map((c) => c.high));
    for (let i = 0; i < BANKS.length; i++) {
      const b = BANKS[i];
      expect(b.high).toBeGreaterThan(tallestCrest * 1.5);
      if (i) expect(b.side).toBe(-BANKS[i - 1].side);
      const at = roadPoint(b.s);
      const n = { x: -at.tangent.y * b.side, y: at.tangent.x * b.side };
      const middle = valleyHeight(at.pos.x, at.pos.y);
      const top = valleyHeight(at.pos.x + n.x * ROAD.bank.at, at.pos.y + n.y * ROAD.bank.at);
      const other = valleyHeight(at.pos.x - n.x * ROAD.bank.at, at.pos.y - n.y * ROAD.bank.at);
      // It stands on its own side of the road and leaves the middle and the other side alone.
      expect(top - middle).toBeGreaterThan(b.high * 0.9);
      expect(Math.abs(other - middle)).toBeLessThan(1.5);
      expect(ROAD.bank.at + ROAD.bank.half + ROAD.bank.edge).toBeLessThanOrEqual(ROAD.packed + 6);
      // Clear of the creek's own jumps.
      for (const c of CREEK_CROSSINGS) expect(Math.abs(c - b.s)).toBeGreaterThan(250);
    }
  });

  it('puts a fast sled well into the air off a bank, and it rides away from the landing', () => {
    let flew = 0;
    for (const b of BANKS.slice(0, 12)) {
      const from = roadPoint(b.s - 420);
      const n = { x: -from.tangent.y * b.side, y: from.tangent.x * b.side };
      const start = { x: from.pos.x + n.x * ROAD.bank.at, y: from.pos.y + n.y * ROAD.bank.at };
      const sled = newSnowmobile(start, Math.atan2(from.tangent.y, from.tangent.x), 'sport');
      seatSnowmobile(sled, open);
      const events: SnowmobileEvent[] = [];
      let high = 0;
      for (let t = 0; t < 6; t += FRAME) {
        // Hold the line the bank is on.
        const fix = roadAt(sled.x, sled.y);
        const ahead = roadPoint(fix.s + 46 + 0.34 * sled.speed);
        const m = { x: -ahead.tangent.y * b.side, y: ahead.tangent.x * b.side };
        const aim = { x: ahead.pos.x + m.x * ROAD.bank.at, y: ahead.pos.y + m.y * ROAD.bank.at };
        let turn = Math.atan2(aim.y - sled.y, aim.x - sled.x) - sled.heading;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        events.push(...stepSnowmobile(sled, { throttle: 1, brake: 0, steer: Math.max(-1, Math.min(1, turn * 2.6)) }, open, FRAME).events);
        high = Math.max(high, sled.clearance);
      }
      const landing = events.find((e) => e.kind === 'landing');
      if (events.some((e) => e.kind === 'launch')) flew++;
      expect(high).toBeGreaterThan(6);
      expect(landing && landing.kind === 'landing' && landing.crash).toBeFalsy();
      expect(sled.status).toBe('riding');
    }
    expect(flew).toBeGreaterThanOrEqual(10);
  });
});

describe('the short cuts through the timber', () => {
  it('cuts across the inside of each hairpin, a good deal shorter than the road round it', () => {
    expect(SHORT_CUTS.length).toBe(2);
    for (const c of SHORT_CUTS) {
      expect(c.to).toBeGreaterThan(c.from);
      expect(c.length).toBeLessThan((c.to - c.from) * 0.6);
      // It starts and ends on the road.
      const a = c.points[0];
      const z = c.points[c.points.length - 1];
      expect(roadAt(a.x, a.y).d).toBeLessThan(3);
      expect(roadAt(z.x, z.y).d).toBeLessThan(ROAD.spacing + 3);
      expect(Math.abs(roadAt(a.x, a.y).s - c.from)).toBeLessThan(30);
      expect(Math.abs(roadAt(z.x, z.y).s - c.to)).toBeLessThan(30);
    }
  });

  it('is narrow beside the road but wide enough to drive: under half the road of packed snow, deep snow either side, and trees close by', () => {
    expect(ROAD.cut.packed * 2).toBeLessThan(ROAD.packed);
    expect(ROAD.cut.packed).toBeGreaterThanOrEqual(24);
    const trees = valleyScenery();
    for (let ci = 0; ci < SHORT_CUTS.length; ci++) {
      const c = SHORT_CUTS[ci];
      let close = 0;
      for (const t of trees) {
        const fix = cutAt(t.pos.x, t.pos.y);
        if (!fix || fix.cut !== ci || roadAt(t.pos.x, t.pos.y).d < ROAD.timber + 30) continue;
        expect(fix.d).toBeGreaterThanOrEqual(ROAD.cut.timber);
        if (fix.d < ROAD.cut.timber + 60) close++;
      }
      // Deep forest: dozens of trunks within a couple of sled's lengths of its edge.
      expect(close).toBeGreaterThan(50);
      let deepest = 0;
      for (let i = 0; i < c.points.length; i += 5) {
        const p = c.points[i];
        const off = roadAt(p.x, p.y).d;
        deepest = Math.max(deepest, off);
        if (off < ROAD.timber + 10) continue;
        expect(roadSnow(p.x, p.y)).toBe('packed');
        // Past the apron at each end, where it is its own width.
        if (cutAt(p.x, p.y)?.wide !== 1) continue;
        expect(roadSnow(p.x - p.ty * 40, p.y + p.tx * 40)).toBe('deep');
        expect(valleyForest(p.x, p.y)).toBe(0);
      }
      expect(deepest).toBeGreaterThan(400);
      // No step in it that a sled could not take, and nowhere that turns tighter than a sled can at a working pace.
      for (let i = 1; i < c.points.length; i++) {
        const p = c.points[i];
        const q = c.points[i - 1];
        expect(Math.abs(valleyHeight(p.x, p.y) - valleyHeight(q.x, q.y)) / ROAD.spacing).toBeLessThan(0.65);
        const turn = Math.abs(Math.asin(Math.max(-1, Math.min(1, q.tx * p.ty - q.ty * p.tx)))) / ROAD.spacing;
        expect(1 / Math.max(turn, 1e-9)).toBeGreaterThan(90);
      }
    }
  });

  it('lets a sled stay on it where the same distance from the road anywhere else turns it back', () => {
    const c = SHORT_CUTS[0];
    const mid = c.points[c.points.length >> 1];
    expect(roadAt(mid.x, mid.y).d).toBeGreaterThan(ROAD.leash);
    expect(open.blocked?.(mid, mid)).toBeNull();
    const off = { x: mid.x - mid.ty * (ROAD.cut.leash + 40), y: mid.y + mid.tx * (ROAD.cut.leash + 40) };
    expect(open.blocked?.(off, off)).toMatch(/timber/i);
  });

  it('counts as progress down the road all the way along it', () => {
    for (const c of SHORT_CUTS) {
      let last = -Infinity;
      for (let i = 0; i < c.points.length; i += 3) {
        const p = c.points[i];
        const fix = wayAt(p.x, p.y);
        expect(fix.s).toBeGreaterThanOrEqual(last - 40);
        expect(fix.s).toBeGreaterThanOrEqual(c.from - 40);
        expect(fix.s).toBeLessThanOrEqual(c.to + 40);
        last = fix.s;
      }
      const mid = c.points[c.points.length >> 1];
      const fix = wayAt(mid.x, mid.y);
      expect(fix.on).toBe('cut');
      expect(fix.d).toBeLessThan(2);
    }
  });

  it('is quicker than the road when both are driven: out by the short cuts, and still to the wells', () => {
    const run = (cuts: boolean): { out: number; resets: number; stage: string; deepest: number } => {
      const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
      const r = sim.hd.road as RoadState;
      let deepest = 0;
      for (let t = 0; t < 400 && sim.hd.stage === 'road-out'; t += 1 / 30) {
        const m = sim.state.snowmobile.motion;
        if (m && !r.scene) {
          const cut = cuts ? SHORT_CUTS.find((c) => r.s > c.from - 260 && r.s < c.to - 20) : undefined;
          let input: SnowmobileInput = roadPilot(sim.state.player.pos, m.heading, m.speed, 1, 1);
          if (cut) {
            // Down to a pace for the turn-off, then along the short cut's own middle.
            const fix = cutAt(m.x, m.y);
            const on = fix && fix.cut === SHORT_CUTS.indexOf(cut) ? Math.round(((fix.s - cut.from) / (cut.to - cut.from)) * (cut.points.length - 1)) : 0;
            const aim = cut.points[Math.min(cut.points.length - 1, on + 7)];
            let turn = Math.atan2(aim.y - m.y, aim.x - m.x) - m.heading;
            while (turn > Math.PI) turn -= Math.PI * 2;
            while (turn < -Math.PI) turn += Math.PI * 2;
            const pace = 225;
            input = { throttle: m.speed < pace ? 0.8 : 0, brake: m.speed > pace + 25 ? 0.8 : 0, steer: Math.max(-1, Math.min(1, turn * 3)) };
            if (wayAt(m.x, m.y).on === 'cut') deepest = Math.max(deepest, roadAt(m.x, m.y).d);
          }
          sim.setSnowmobileControls(input);
        }
        sim.step(1 / 30);
      }
      return { out: r.out, resets: r.resets, stage: sim.hd.stage, deepest };
    };
    const round = run(false);
    const through = run(true);
    expect(round.stage).toBe('descent');
    expect(through.stage).toBe('descent');
    expect(through.deepest).toBeGreaterThan(400);
    expect(through.resets).toBeLessThanOrEqual(2);
    expect(through.out).toBeLessThan(round.out - 4);
  });
});

describe('the fast sled setting off and landing', () => {
  const launch = (mode: 'sport' | 'arcade', steer = 0): { nose: number; up: number; turned: number; clear: number } => {
    const sled = newSnowmobile({ x: 0, y: 0 }, 0, mode);
    seatSnowmobile(sled, flat);
    let nose = 0;
    let up = 0;
    let clear = Infinity;
    for (let t = 0; t < 5; t += FRAME) {
      stepSnowmobile(sled, { throttle: 1, brake: 0, steer }, flat, FRAME);
      nose = Math.max(nose, sled.pitch);
      up = Math.max(up, sled.wheelie);
      if (t > 0.4 && sled.wheelie < 0.05 && clear === Infinity) clear = sled.speed;
      if (t < 0.6) continue;
    }
    return { nose, up, turned: Math.abs(sled.heading), clear };
  };

  it('lifts its nose flat out from a standstill and puts it down again once it is at speed', () => {
    const fast = launch('sport');
    expect(fast.up).toBeGreaterThan(0.65);
    expect(fast.nose).toBeGreaterThan(0.15);
    expect(fast.nose).toBeLessThan(0.3);
    expect(fast.clear).toBeGreaterThan(150);
    expect(fast.clear).toBeLessThan(SNOWMOBILE_MODE.sport.topSpeed);
    // It is the new sled's: the patrol sleds set off as they always did.
    const patrol = launch('arcade');
    expect(patrol.up).toBe(0);
    expect(patrol.nose).toBeLessThan(0.01);
  });

  it('does not lift for a gentle start, backing up, or opening up when already moving fast', () => {
    const sled = newSnowmobile({ x: 0, y: 0 }, 0, 'sport');
    seatSnowmobile(sled, flat);
    let up = 0;
    for (let t = 0; t < 3; t += FRAME) {
      stepSnowmobile(sled, { throttle: 0.6, brake: 0, steer: 0 }, flat, FRAME);
      up = Math.max(up, sled.wheelie);
    }
    expect(up).toBeLessThan(0.02);
    // Already at a good pace, flat out adds nothing to speak of.
    for (let t = 0; t < 4; t += FRAME) stepSnowmobile(sled, { throttle: 0.6, brake: 0, steer: 0 }, flat, FRAME);
    expect(sled.speed).toBeGreaterThan(SNOWMOBILE_MODE.sport.wheelieBelow);
    up = 0;
    for (let t = 0; t < 1; t += FRAME) {
      stepSnowmobile(sled, { throttle: 1, brake: 0, steer: 0 }, flat, FRAME);
      up = Math.max(up, sled.wheelie);
    }
    expect(up).toBeLessThan(0.05);
  });

  it('answers the bars far less while the nose is up', () => {
    const turn = (throttle: number): number => {
      const sled = newSnowmobile({ x: 0, y: 0 }, 0, 'sport');
      seatSnowmobile(sled, flat);
      // The heading swung by the time it has covered the same ground.
      for (let t = 0; t < 4 && sled.odometer < 60; t += FRAME) stepSnowmobile(sled, { throttle, brake: 0, steer: 1 }, flat, FRAME);
      return Math.abs(sled.heading);
    };
    const flatOut = turn(1);
    const eased = turn(0.6);
    expect(eased).toBeGreaterThan(0.5);
    expect(flatOut).toBeLessThan(eased * 0.65);
    expect(flatOut).toBeGreaterThan(0);
  });

  it('takes a landing up in its springs: down, back up, and settled, harder for a bigger drop', () => {
    const drop = (from: number): { deep: number; settled: number; crashed: boolean; rebound: number } => {
      // A step down in the snow, met at speed.
      const world: SnowmobileWorld = { heightAt: (x) => (x < 300 ? from : 0), snowAt: () => 'packed' };
      const sled = newSnowmobile({ x: 0, y: 0 }, 0, 'sport');
      seatSnowmobile(sled, world);
      let deep = 0;
      let landed = false;
      let crashed = false;
      let rebound: number = SNOWMOBILE.suspensionRest;
      for (let t = 0; t < 6; t += FRAME) {
        for (const e of stepSnowmobile(sled, { throttle: 1, brake: 0, steer: 0 }, world, FRAME).events) {
          if (e.kind === 'landing') {
            landed = true;
            crashed = e.crash;
          }
        }
        if (landed) {
          deep = Math.max(deep, sled.suspension);
          if (sled.suspension >= deep) rebound = SNOWMOBILE.suspensionRest;
          else rebound = Math.min(rebound, sled.suspension);
        }
      }
      expect(landed).toBe(true);
      return { deep, settled: sled.suspension, crashed, rebound };
    };
    const small = drop(8);
    const big = drop(30);
    expect(small.crashed).toBe(false);
    expect(big.crashed).toBe(false);
    expect(small.deep).toBeGreaterThan(SNOWMOBILE.suspensionRest + 0.1);
    expect(big.deep).toBeLessThanOrEqual(1);
    expect(big.deep).toBeGreaterThan(small.deep + 0.05);
    expect(small.settled).toBeCloseTo(SNOWMOBILE.suspensionRest, 1);
    expect(big.settled).toBeCloseTo(SNOWMOBILE.suspensionRest, 1);
    // It comes back up to where it rides and stops there: no bounce past it.
    expect(small.rebound).toBeGreaterThan(SNOWMOBILE.suspensionRest - 0.04);
    expect(big.rebound).toBeGreaterThan(SNOWMOBILE.suspensionRest - 0.04);
  });

  it('is drawn sat down at the back with far more snow off its track while the nose is up', () => {
    const snow = (wheelie: number): { thrown: number; compression: number } => {
      const actor = new SnowmobileActor();
      const effects = new SnowmobileEffects();
      actor.take('lead');
      let time = 0;
      let thrown = 0;
      for (let i = 0; i < 18; i++) {
        time += FRAME;
        actor.step({ id: 'lead', x: i * 0.5, y: 0, heading: 0, speed: 30, rider: 'lead', suspension: 0, spin: 0, bog: 0, throttle: 1, powder: 0, wheelie, pitch: 0, roll: 0 }, FRAME, time, false, () => 0, effects);
        effects.step(FRAME);
        thrown = Math.max(thrown, effects.stats.particles);
      }
      return { thrown, compression: actor.compression };
    };
    const calm = snow(0);
    const off = snow(1);
    expect(off.thrown).toBeGreaterThan(calm.thrown * 1.6);
    expect(off.compression).toBeGreaterThan(calm.compression + 0.3);
  });
});
