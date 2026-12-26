// Titan Mountain: in and out of the helicopter's door without walking through it. The way round to the door and out
// of it (past the front of the ski basket, over the skid at the step), everyone in the cabin and at the door standing
// where the hull is drawn standing on a pad that is not level, and the way out at every pad in the sim.
import { describe, expect, it } from 'vitest';
import { AIRCRAFT_CABIN, AircraftMesh, type AircraftBuild } from '../src/game/chase/aircraft';
import { BOARD_STEP, boardStepHeight, craftFrame, craftPoint } from '../src/game/chase/titan-shot';
import { CRAFT } from '../src/sim/craft';
import { dist, normalize, sub, type Vec } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { HELI_TITAN_SEED } from '../src/sim/scenario';
import { TITAN_DOORWAY, titanDoorOut, titanDoorStep, titanQueueStep } from '../src/sim/titan-day';
import { stepFor } from './heli-drive';
import { inTheWay, stepProblem, walkWatcher } from './titan-walks';

/**
 * Walks from `from` by `next`'s points, a little at a time, to `to`: each step's problem, and whether it got there.
 * With `wobble`, each step ends a hair off where it was aimed, either way, as the sim's walkers do in the aircraft's
 * axes (turned into them from the map and back): a corner of the way reached a hair short must not hold anyone there.
 */
function follow(from: Vec, to: Vec, next: (p: Vec) => Vec, wobble = 0): { arrived: boolean; problems: string[] } {
  let p = { ...from };
  const problems: string[] = [];
  for (let i = 0; i < 6000; i++) {
    if (dist(p, to) < 0.5) return { arrived: true, problems };
    const aim = next(p);
    const step = Math.min(0.5, dist(p, aim));
    const off = { x: wobble * Math.sin(i * 12.9898), y: wobble * Math.cos(i * 78.233) };
    const q = step < 1e-6 ? { x: aim.x + off.x, y: aim.y + off.y } : { x: p.x + normalize(sub(aim, p)).x * step + off.x, y: p.y + normalize(sub(aim, p)).y * step + off.y };
    const problem = stepProblem(p, q);
    if (problem && !problems.includes(problem)) problems.push(problem);
    p = q;
  }
  return { arrived: false, problems };
}

/** All round the aircraft, near and far: ahead, behind, both sides, behind the basket and off the nose. */
const AROUND: Vec[] = [
  ...[60, 110, 200].flatMap((r) => Array.from({ length: 24 }, (_, i) => ({ x: Math.cos((i / 24) * Math.PI * 2) * r, y: Math.sin((i / 24) * Math.PI * 2) * r }))),
  { x: -50, y: 20 }, { x: -45, y: 5 }, { x: 0, y: -30 }, { x: 30, y: -24 }, { x: 70, y: 0 }, { x: 56, y: 10 }, { x: 30, y: 25 }, { x: 0, y: 34 }, { x: -20, y: 32 },
].filter((p) => !inTheWay(p));

describe('Titan Mountain: the way to the helicopter’s door and out of it', () => {
  it('reaches the door from all round the aircraft, never through the basket, the skis in it or the hull, and over the skid only at the step', () => {
    expect(AROUND.length).toBeGreaterThan(70);
    for (const wobble of [0, 1e-6, 0.05]) {
      for (const from of AROUND) {
        const walk = follow(from, TITAN_DOORWAY.door, titanDoorStep, wobble);
        expect(walk.arrived, `from ${from.x.toFixed(0)}, ${from.y.toFixed(0)}, wobble ${wobble}`).toBe(true);
        expect(walk.problems, `from ${from.x.toFixed(0)}, ${from.y.toFixed(0)}, wobble ${wobble}`).toEqual([]);
      }
    }
  });

  it('lets no one stand at a corner of the way a hair short of it: on from there, every time', () => {
    const W = TITAN_DOORWAY;
    const corners: Vec[] = [W.skid, W.past, { x: W.front, y: -W.clear }, { x: W.front, y: 0 }, { x: W.front, y: 10 }, { x: W.aft, y: 0 }, { x: 20, y: -W.clear }, { x: 0, y: W.clear }];
    for (const c of corners) {
      for (const dx of [-1e-9, 0, 1e-9]) {
        for (const dy of [-1e-9, 0, 1e-9]) {
          const p = { x: c.x + dx, y: c.y + dy };
          // Somewhere else to go: not the very spot it stands on.
          expect(dist(titanDoorStep(p), p), `at ${c.x}, ${c.y}`).toBeGreaterThan(0.25);
          expect(follow(p, W.door, titanDoorStep).arrived, `at ${c.x}, ${c.y}`).toBe(true);
        }
      }
    }
  });

  it('waits a turn out in front of the door from all round, clear of the basket and the hull, and goes in from there', () => {
    for (const spot of [TITAN_DOORWAY.queue.lead, TITAN_DOORWAY.queue.moxie]) {
      expect(inTheWay(spot)).toBeNull();
      for (const wobble of [0, 1e-6, 0.05]) {
        for (const from of AROUND) {
          const walk = follow(from, spot, (p) => titanQueueStep(p, spot), wobble);
          expect(walk.arrived, `from ${from.x.toFixed(0)}, ${from.y.toFixed(0)}, wobble ${wobble}`).toBe(true);
          expect(walk.problems, `from ${from.x.toFixed(0)}, ${from.y.toFixed(0)}, wobble ${wobble}`).toEqual([]);
        }
        const inside = follow(spot, TITAN_DOORWAY.door, titanDoorStep, wobble);
        expect(inside.arrived).toBe(true);
        expect(inside.problems).toEqual([]);
      }
    }
  });

  it('gets out over the skid at the step and round the front of the basket to a place clear of it', () => {
    const O = TITAN_DOORWAY.out;
    for (const spot of [O.lead, O.moxie, O.guest, { x: O.guest.x + O.apart, y: O.guest.y + 6 }]) {
      expect(inTheWay(spot)).toBeNull();
      for (const wobble of [0, 1e-6, 0.05]) {
        const walk = follow(TITAN_DOORWAY.door, spot, (p) => titanDoorOut(p, spot), wobble);
        expect(walk.arrived).toBe(true);
        expect(walk.problems).toEqual([]);
      }
    }
  });
});

describe('Titan Mountain: on the helicopter as it is drawn, on a pad that is not level', () => {
  // The snow falling away under it: the hull stands on the highest snow under its skids, well over the snow under its middle.
  const ground = (x: number, y: number): number => 400 + x * 0.12 - y * 0.07;
  const built = (heading: number, at: { x: number; y: number }): AircraftMesh => {
    const mesh = new AircraftMesh();
    const b: AircraftBuild = { heading, pitch: 0, roll: 0, agl: 0, blades: 0, tail: 0, rotor: 0, door: true, low: false, ground: (dx, dy) => ground(at.x + dx, at.y + dy) - ground(at.x, at.y) };
    mesh.build(b);
    return mesh;
  };

  it('seats the cast on the bench, Moxie on the floor and the cabin camera where the hull stands, not on the snow under its middle', () => {
    for (const heading of [0, 0.9, -2.2, 2.8]) {
      const at = { x: 2200, y: 4380 };
      const mesh = built(heading, at);
      expect(mesh.lift).toBeGreaterThan(2);
      const frame = craftFrame({ ...at, heading, agl: 0 }, ground);
      // The skids' footing in the picture is the frame's.
      expect(frame.base).toBeCloseTo(ground(at.x, at.y) + mesh.lift, 6);
      // So Moxie lying on the floor is on the cabin's floor as drawn, not sunk through the belly by the lift.
      const C = AIRCRAFT_CABIN;
      const [, , z] = craftPoint(frame, C.dog.x, C.dog.y, C.floor);
      expect(z).toBeCloseTo(ground(at.x, at.y) + mesh.lift + C.floor * CRAFT.size, 6);
      // In the air, its height over the snow on top.
      expect(craftFrame({ ...at, heading, agl: 30 }, ground).base).toBeCloseTo(frame.base + 30, 6);
    }
  });

  it('stands someone at the door on the snow, then on the skid, then on the cabin floor, as the hull is drawn standing', () => {
    const heading = 0.9;
    const at = { x: 2200, y: 4380 };
    const craft = { ...at, heading, agl: 0 };
    const frame = craftFrame(craft, ground);
    const D = BOARD_STEP;
    const z = (lx: number, ly: number): number => {
      const [x, y] = craftPoint(frame, lx, ly, 0);
      return ground(x, y) + boardStepHeight(craft, x, y, ground);
    };
    const snow = (lx: number, ly: number): number => {
      const [x, y] = craftPoint(frame, lx, ly, 0);
      return ground(x, y);
    };
    expect(z(4, 40)).toBeCloseTo(snow(4, 40), 6);
    expect(z(4, D.skid)).toBeCloseTo(frame.base + D.skidTop * CRAFT.size, 6);
    expect(z(4, D.in)).toBeCloseTo(frame.base + D.floor * CRAFT.size, 6);
    // Up smoothly, a little at a time, from the snow to the floor.
    let was = z(4, 40);
    for (let ly = 40; ly >= D.in; ly -= 0.25) {
      const now = z(4, ly);
      expect(Math.abs(now - was)).toBeLessThan(2.5);
      was = now;
    }
    // Nothing of it in the air.
    const [x, y] = craftPoint(frame, 4, D.in, 0);
    expect(boardStepHeight({ ...craft, agl: 20 }, x, y, ground)).toBe(0);
  });
});

describe('Titan Mountain: out of the helicopter at the pad', () => {
  for (const pad of ['west-shoulder-lz', 'glacier-col-lz', 'hanging-shelf-lz', 'lodge-lz'] as const) {
    it(`at ${pad}: each out over the skid and round the front of the basket, never through it or the hull, and nobody on the snow under the cabin waiting a turn`, () => {
      const sim = new HeliDropSim(HELI_TITAN_SEED);
      const hd = sim.hd;
      expect(stepFor(sim, 300, () => !!hd.titan?.board)).toBe(true);
      expect(sim.chooseTitanPad(pad).ok).toBe(true);
      expect(stepFor(sim, 300, () => hd.heli.phase === 'landed' && hd.stage === 'drop')).toBe(true);
      const watch = walkWatcher(sim);
      let out = { tomas: false, lead: false, moxie: false };
      for (let i = 0; i < 60 * 20 && hd.stage === 'drop'; i++) {
        sim.step(1 / 60);
        watch.look();
        const g = hd.guests[0];
        // Still in a seat, waiting a turn at the door, is still aboard: not drawn on the snow under the cabin.
        if (g.mode === 'unloading' && g.seat !== null) expect(sim.state.guests[0].state).toBe('away');
        out = { tomas: out.tomas || g.mode === 'walking', lead: out.lead || !hd.leadAboard, moxie: out.moxie || !hd.moxieAboard };
      }
      expect(hd.stage).toBe('descent');
      expect(out).toEqual({ tomas: true, lead: true, moxie: true });
      expect(watch.seen).toBeGreaterThan(30);
      expect(watch.problems).toEqual([]);
    });
  }
});
