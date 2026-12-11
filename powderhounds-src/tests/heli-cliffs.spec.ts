// HELI-DROP: the Wild Mountain's two sizes of cliff. The lethal walls stand three times what they did, so they read
// as what they are from anywhere; the Rim Cliffs under the traverse to the bowl rim are small enough to huck and
// ride away from, but only with a trick done and brought round. Guests never huck them: they take the way round.
import { describe, expect, it } from 'vitest';
import { pointAlong, polylineLength } from '../src/sim/geometry';
import type { Vec } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { withRegion } from '../src/sim/region';
import { terrainHeight } from '../src/sim/terrain-height';
import { HELI_DROP_SEED } from '../src/sim/scenario';
import { HUCK_BANDS, HUCK_LIPS, LETHAL_CLIFFS, WILD_DROPS, cliffRelief, crossedHuck, huckRelief, lethalCliffAt, wentOver } from '../src/sim/wild-hazards';
import { WILD_TERRAIN } from '../src/sim/wild-mountain';
import { doChecklist, flyToRouteBoard, waitForDescent } from './heli-drive';

const STEP = 1 / 60;
const RIM = HUCK_BANDS[0];

function onTheMountain(): HeliDropSim {
  const sim = new HeliDropSim(HELI_DROP_SEED);
  doChecklist(sim);
  flyToRouteBoard(sim, false);
  expect(sim.chooseRoute('glacier-bowl').ok).toBe(true);
  waitForDescent(sim);
  return sim;
}

/** A point square to the Rim Cliffs' lip, `t` of the way along it, `k` out over the face (negative: above it). */
const rimAt = (t: number, k: number): Vec => {
  const lip = pointAlong(RIM.edge, polylineLength(RIM.edge) * t);
  return { x: lip.x + RIM.toward.x * k, y: lip.y + RIM.toward.y * k };
};

describe('the lethal cliffs', () => {
  it('stand three times what they did: every one 126 or more, and the ground really falls that far over the face', () => {
    // What they were before: 42 to 58.
    const was: Record<string, number> = { 'fang-band-east': 46, 'bowl-sidewall': 52, 'spine-east-face': 58, 'ghost-dropoff': 44, 'confluence-gorge': 42 };
    for (const c of LETHAL_CLIFFS) {
      expect(c.height, c.id).toBe(was[c.id] * 3);
      const mid = c.edge[Math.floor(c.edge.length / 2)];
      const foot = { x: mid.x + c.toward.x * c.depth, y: mid.y + c.toward.y * c.depth };
      expect(cliffRelief(foot.x, foot.y), c.id).toBeGreaterThan(c.height * 0.95);
      // Many times the tallest drop anyone airs.
      expect(c.height).toBeGreaterThan(15 * Math.max(...WILD_DROPS.map((d) => d.drop)));
    }
  });
});

describe('the Rim Cliffs: a huck that needs a trick to land', () => {
  it('are no lethal cliff: the face and the landing below are snow to ride away from', () => {
    for (const t of [0.2, 0.5, 0.8]) {
      expect(lethalCliffAt(rimAt(t, 4))).toBeNull();
      expect(wentOver(rimAt(t, -4), rimAt(t, 4))).toBeNull();
      expect(crossedHuck(rimAt(t, -4), rimAt(t, 4))?.id).toBe(RIM.id);
    }
    expect(LETHAL_CLIFFS.some((c) => c.id === 'fang-band-west')).toBe(false);
  });

  it('are a real drop, smaller than any lethal cliff and bigger than any small drop, with a steep landing below the face', () => {
    expect(RIM.height).toBeGreaterThan(Math.max(...WILD_DROPS.map((d) => d.drop)) * 2);
    expect(RIM.height * 5).toBeLessThan(Math.min(...LETHAL_CLIFFS.map((c) => c.height)));
    withRegion(WILD_TERRAIN, () => {
      const lip = rimAt(0.5, 0);
      const below = rimAt(0.5, RIM.face + 2);
      const foot = rimAt(0.5, RIM.face + RIM.landing);
      // The face falls most of it at once; the landing below falls the rest, steeper than the slope it ends on.
      expect(huckRelief(lip.x, lip.y) - huckRelief(below.x, below.y)).toBeGreaterThan(RIM.height * 0.5);
      expect(terrainHeight(lip.x, lip.y) - terrainHeight(foot.x, foot.y)).toBeGreaterThan(RIM.height);
    });
    // Its lips tile the whole full-height lip, so wherever the Lead rides over it at pace they are launched.
    const along = HUCK_LIPS.map((f) => f.lip.x).sort((a, b) => a - b);
    for (let i = 1; i < along.length; i++) expect(along[i] - along[i - 1]).toBeLessThan(HUCK_LIPS[i].width);
    expect(HUCK_LIPS.every((f) => f.trickToLand)).toBe(true);
  });

  /** The Lead riding square off the lip at `t` of the way along it at `speed`, a trick thrown in the air if `trick`. */
  function huck(t: number, speed: number, trick: boolean) {
    const sim = onTheMountain();
    const ride = sim.state.player.ride!;
    sim.state.player.pos = rimAt(t, -40);
    ride.pos = rimAt(t, -40);
    ride.heading = Math.atan2(RIM.toward.y, RIM.toward.x);
    ride.speed = speed;
    let launched = false;
    let landing: { quality: string; noTrick: boolean } | null = null;
    for (let i = 0; i < 300 && !landing; i++) {
      sim.setMoveInput(RIM.toward);
      if (trick && sim.state.player.ride!.air) sim.requestRideTrick({ x: 0, y: 0 });
      const wasAir = !!sim.state.player.ride!.air;
      sim.step(STEP);
      const r = sim.state.player.ride!;
      launched ||= !!r.air;
      if (wasAir && !r.air) landing = { quality: r.lastLanding!, noTrick: r.down > 0 && !sim.hd.freeride.lastTrick };
    }
    return { sim, launched, landing };
  }

  it('flown off with no trick, the landing puts the Lead down, every time; hurt nobody, end nothing', () => {
    for (const t of [0.3, 0.6]) {
      for (const speed of [24, 36]) {
        const { sim, launched, landing } = huck(t, speed, false);
        expect(launched).toBe(true);
        expect(landing?.quality).toBe('fall');
        expect(landing?.noTrick).toBe(true);
        expect(sim.hd.freeride.fatal).toBeNull();
        expect(sim.hd.incidents).toEqual([]);
      }
    }
  });

  it('flown off with a trick brought round, the Lead lands it and rides away', () => {
    for (const t of [0.3, 0.6]) {
      for (const speed of [24, 34]) {
        const { sim, launched, landing } = huck(t, speed, true);
        expect(launched).toBe(true);
        expect(landing?.quality, `at ${t}, ${speed}`).not.toBe('fall');
        expect(sim.hd.freeride.lastTrick).not.toBeNull();
        expect(sim.hd.freeride.fatal).toBeNull();
      }
    }
  });

  it('guests on the Lead’s line never huck it: they ride round its west end and come down to the Lead', () => {
    const sim = onTheMountain();
    const S = sim as unknown as {
      trail: Vec[]; trailArc: number[]; leadArc: number; leadPrev: Vec | null;
      riders: { arc: number; ride: { air: unknown; tumbles: number } | null }[];
      activeGuests(): { id: number; pos: Vec; facing: Vec }[];
    };
    // The Lead's track so far, straight at the middle of the lip, and the guests strung out on it.
    S.trail = [];
    S.trailArc = [];
    for (let k = -200; k <= -40; k += 6) {
      S.trail.push(rimAt(0.5, k));
      S.trailArc.push(k + 200);
    }
    S.leadArc = S.trailArc[S.trailArc.length - 1];
    S.leadPrev = rimAt(0.5, -40);
    const ride = sim.state.player.ride!;
    sim.state.player.pos = rimAt(0.5, -40);
    ride.pos = rimAt(0.5, -40);
    ride.heading = Math.atan2(RIM.toward.y, RIM.toward.x);
    ride.speed = 30;
    const guests = S.activeGuests();
    guests.forEach((g, i) => {
      g.pos = rimAt(0.5, -60 - i * 20);
      g.facing = RIM.toward;
      S.riders[g.id].arc = 140 - i * 20;
      S.riders[g.id].ride = null;
    });
    const aired = guests.map(() => false);
    for (let t = 0; t < 30; t += STEP) {
      const r = sim.state.player.ride!;
      if (r.air) sim.requestRideTrick({ x: 0, y: 0 });
      // Down on the landing, the Lead waits there for the group.
      const below = t > 3 && !r.air;
      sim.setMoveInput(below ? { x: 0, y: 0 } : RIM.toward);
      sim.setBrake(below);
      sim.step(STEP);
      guests.forEach((g, i) => {
        if (S.riders[g.id].ride?.air) aired[i] = true;
      });
    }
    expect(sim.state.player.ride!.lastLanding).not.toBe('fall');
    const lipY = (x: number): number => rimAt(Math.min(1, Math.max(0, (x - RIM.edge[0].x) / (RIM.edge[RIM.edge.length - 1].x - RIM.edge[0].x))), 0).y;
    guests.forEach((g, i) => {
      expect(aired[i], `guest ${g.id}`).toBe(false);
      expect(S.riders[g.id].ride?.tumbles ?? 0).toBe(0);
      // Below the band, having come round it.
      expect(g.pos.y, `guest ${g.id}`).toBeGreaterThan(lipY(g.pos.x));
    });
    expect(sim.hd.incidents).toEqual([]);
    expect(sim.hd.freeride.assist).toEqual([]);
  });
});
