// The fast sled on a phone, and Moxie's paws. With Auto on the gas holds itself, the sled leans into the road's
// bends and a slow thumb gets it to the rescue; with Auto off it is the stick and the pedals as they were. And at
// a place already marked, Moxie digs by standing there: on the valley road and at the night avalanche both.
import { describe, expect, it } from 'vitest';
import { SLED_ASSIST, assistedSled, touchSledInput } from '../src/app/touch';
import { HeliDropSim } from '../src/sim/heli-drop';
import { POINT, digPace, type PointState } from '../src/sim/point-rescue';
import { courseOf } from '../src/sim/road-course';
import type { RoadState } from '../src/sim/road-run';
import { SNOWMOBILE_NIGHT_SEED, SNOWMOBILE_ROAD_SEED } from '../src/sim/scenario';

const FRAME = 1 / 30;
const road = (sim: HeliDropSim): RoadState => sim.hd.road as RoadState;
const skip = (sim: HeliDropSim): void => {
  for (let i = 0; i < 40 && road(sim).scene; i++) {
    sim.skipScene();
    sim.step(FRAME);
  }
};

describe('Auto on the fast sled', () => {
  const still = { throttle: 0, brake: 0, steer: 0 };

  it('holds the gas open with nothing pressed, and the Brake pedal still wins', () => {
    expect(assistedSled(still, null, true)).toEqual({ throttle: 1, brake: 0, steer: 0 });
    expect(assistedSled({ ...still, brake: 1 }, null, true)).toEqual({ throttle: 0, brake: 1, steer: 0 });
    expect(assistedSled({ ...still, brake: 1 }, { throttle: 1, steer: 0 }, true).throttle).toBe(0);
  });

  it('lifts and brakes for a bend where the road’s own driver would', () => {
    expect(assistedSled(still, { throttle: 0, brake: 0, steer: 0.2 }, true).throttle).toBe(0);
    const hot = assistedSled(still, { throttle: 0, brake: 0.6, steer: 0.2 }, true);
    expect(hot.brake).toBe(0.6);
    expect(hot.throttle).toBe(0);
    expect(assistedSled(still, { throttle: 1, brake: 0, steer: 0.2 }, true).throttle).toBe(1);
  });

  it('leans into the bend by itself, never past its limit, and gives way to the thumb', () => {
    const gentle = assistedSled(still, { throttle: 1, steer: 0.3 }, true).steer;
    expect(gentle).toBeCloseTo(0.3 * SLED_ASSIST.steer, 9);
    expect(assistedSled(still, { throttle: 1, steer: 1 }, true).steer).toBe(SLED_ASSIST.most);
    expect(assistedSled(still, { throttle: 1, steer: -1 }, true).steer).toBe(-SLED_ASSIST.most);
    expect(SLED_ASSIST.most).toBeLessThan(1);
    // A thumb hard over is all the player's, whichever way the road goes; half over, the road still has a say.
    expect(assistedSled({ ...still, steer: -1 }, { throttle: 1, steer: 1 }, true).steer).toBe(-1);
    expect(assistedSled({ ...still, steer: 1 }, { throttle: 1, steer: -1 }, true).steer).toBe(1);
    const half = assistedSled({ ...still, steer: 0.5 }, { throttle: 1, steer: -1 }, true).steer;
    expect(half).toBeLessThan(0.5);
    expect(half).toBeGreaterThan(-0.5);
    for (const hand of [-1, -0.4, 0, 0.4, 1]) for (const p of [-1, 0, 1]) expect(Math.abs(assistedSled({ ...still, steer: hand }, { throttle: 1, steer: p }, true).steer)).toBeLessThanOrEqual(1);
  });

  it('does nothing on a short cut but hold the gas, and nothing at all when it is off', () => {
    expect(assistedSled({ ...still, steer: 0.3 }, null, true)).toEqual({ throttle: 1, brake: 0, steer: 0.3 });
    const hand = touchSledInput(0.5, true, false);
    expect(assistedSled(hand, null, false)).toEqual(hand);
    const off = assistedSled(touchSledInput(0, false, false), null, false);
    expect(off).toEqual({ throttle: 0, brake: 0, steer: 0 });
  });

  // A thumb that only looks six times a second and has three places to be: middle, or most of the way over.
  const thumbDrive = (seed: string): { seconds: number; resets: number; tossed: number; stage: string } => {
    const sim = new HeliDropSim(seed, { attempt: 2 });
    const hd = sim.hd;
    skip(sim);
    const course = courseOf(hd.region)!;
    let held = 0;
    let t = 0;
    for (; t < 260 && hd.stage === 'road-out'; t += FRAME) {
      const m = sim.state.snowmobile.motion;
      if (m && !road(sim).scene) {
        const pilot = course.pilot({ x: m.x, y: m.y }, m.heading, m.speed, 1, 1);
        if (Math.floor(t * 6) !== Math.floor((t - FRAME) * 6)) held = Math.abs(pilot.steer) > 0.6 ? Math.sign(pilot.steer) * 0.6 : 0;
        const onRoad = course.wayAt(m.x, m.y).on === 'road';
        sim.setSnowmobileControls(assistedSled(touchSledInput(held, false, false), onRoad ? pilot : null, true));
      }
      sim.step(FRAME);
    }
    return { seconds: t, resets: road(sim).resets, tossed: road(sim).tossed, stage: hd.stage };
  };

  it('gets a slow thumb up the valley road with the Gas never pressed', () => {
    const run = thumbDrive(SNOWMOBILE_ROAD_SEED);
    expect(run.stage).not.toBe('road-out');
    expect(run.resets).toBeLessThanOrEqual(1);
    expect(run.tossed).toBe(0);
    expect(run.seconds).toBeLessThan(150);
  }, 120_000);

  it('and up the River Road at night', () => {
    const run = thumbDrive(SNOWMOBILE_NIGHT_SEED);
    expect(run.stage).not.toBe('road-out');
    expect(run.resets).toBeLessThanOrEqual(1);
    expect(run.tossed).toBe(0);
    expect(run.seconds).toBeLessThan(150);
  }, 120_000);
});

describe('Moxie’s paws at a place already marked', () => {
  /** At the rescue, the player as Moxie, with one victim marked and Moxie stood beside the hole. */
  const atMark = (seed: string): { sim: HeliDropSim; p: PointState; id: number } => {
    const sim = new HeliDropSim(seed, { attempt: 2 });
    const hd = sim.hd;
    skip(sim);
    const course = courseOf(hd.region)!;
    for (let t = 0; t < 400 && hd.stage === 'road-out'; t += FRAME) {
      const m = sim.state.snowmobile.motion;
      if (m && !road(sim).scene) sim.setSnowmobileControls(course.pilot(sim.state.player.pos, m.heading, m.speed, 1, 1));
      sim.step(FRAME);
    }
    skip(sim);
    expect(hd.stage).toBe('descent');
    expect(sim.state.control.owner).toBe('moxie');
    const p = hd.point as PointState;
    // The one furthest from the Lead, so that for a while she is the only one there.
    const v = [...p.victims].sort((a, b) => Math.hypot(b.hole.x - sim.state.player.pos.x, b.hole.y - sim.state.player.pos.y) - Math.hypot(a.hole.x - sim.state.player.pos.x, a.hole.y - sim.state.player.pos.y))[0];
    v.status = 'found';
    v.foundAt = p.seconds;
    sim.state.moxie.pos = { x: v.hole.x + 8, y: v.hole.y };
    return { sim, p, id: v.id };
  };
  const idle = { x: 0, y: 0, sprint: false, focus: false, investigate: false, bark: false, jump: false, cancel: false };

  for (const [name, seed] of [['on the valley road', SNOWMOBILE_ROAD_SEED], ['at the night avalanche', SNOWMOBILE_NIGHT_SEED]] as const) {
    it(`start by themselves when she stands there, ${name}, and stop when she moves off`, () => {
      const { sim, p, id } = atMark(seed);
      const v = p.victims[id];
      sim.setDogInput({ ...idle } as never);
      // Not at once: a moment stood still first.
      for (let t = 0; t < POINT.moxie.settle * 0.5; t += FRAME) sim.step(FRAME);
      expect(v.dug.moxie).toBe(false);
      for (let t = 0; t < 3; t += FRAME) sim.step(FRAME);
      expect(v.status).toBe('digging');
      expect(v.dug.moxie).toBe(true);
      expect(sim.state.control.moxie.interaction).toMatch(/^Digging for .*Move to stop/);
      const before = v.dig;
      expect(before).toBeGreaterThan(0);
      for (let t = 0; t < 2; t += FRAME) sim.step(FRAME);
      expect(v.dig).toBeGreaterThan(before);
      // The stick over: she is off, and her paws are out of it.
      sim.setDogInput({ ...idle, x: 1 } as never);
      for (let t = 0; t < 2.5; t += FRAME) sim.step(FRAME);
      sim.setDogInput({ ...idle } as never);
      sim.step(FRAME);
      expect(sim.state.control.moxie.interaction.startsWith('Digging for')).toBe(false);
      const left = v.dug.moxie ? v.dig : null;
      for (let t = 0; t < 1; t += FRAME) sim.step(FRAME);
      if (left !== null && v.dug.people === 0) expect(v.dig).toBe(left);
    }, 120_000);
  }

  it('make the dig faster beside the Lead than the Lead alone, and are worth half a pair of hands alone', () => {
    expect(digPace([1], true)).toBeGreaterThan(digPace([1], false));
    expect(digPace([], true)).toBe(POINT.dig.paws);
    expect(digPace([], false)).toBe(0);
  });

  it('are offered by name on the way in: the prompt says to stay', () => {
    const { sim, p, id } = atMark(SNOWMOBILE_NIGHT_SEED);
    sim.setDogInput({ ...idle } as never);
    sim.step(FRAME);
    expect(sim.state.control.moxie.interaction).toMatch(new RegExp(`${p.victims[id].name} is marked here • Stay to dig`));
  }, 120_000);
});
