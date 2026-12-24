import { describe, expect, it } from 'vitest';
import { dist, normalize, sub, type Vec } from '../src/sim/geometry';
import { MissionSim } from '../src/sim/mission';
import { DOG_HOP, DOG_TURN } from '../src/sim/moxie-player';
import { allObstacles, clearAt } from '../src/sim/obstacles';
import { withRegion } from '../src/sim/region';
import { DEFAULT_SEED } from '../src/sim/scenario';
import { WILD_TERRAIN } from '../src/sim/wild-mountain';
import { DT, dogHold, dogOf, dogSettle, playMoxie } from './dog';
import { FRAME, toDescent } from './moxie-hunt';

describe("Moxie's turn under the player's hand", () => {
  it('takes a turn up and settles onto the new line: no snap at the start, no swing past, done in a moment', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    expect(sim.decideSnowcat(false).ok).toBe(true);
    expect(sim.headOut().ok).toBe(true);
    playMoxie(sim);
    const c = dogOf(sim);
    // A light stick, so she turns where she stands rather than running anywhere.
    dogHold(sim, { x: 0.15, y: 0 }, 1);
    expect(dogSettle(sim)).toBe(true);
    dogHold(sim, { x: 0.15, y: 0 }, 0.4);
    expect(Math.abs(c.heading)).toBeLessThan(0.01);
    const headings: number[] = [];
    dogHold(sim, { x: 0, y: -0.15 }, 1, () => headings.push(c.heading));
    const north = -Math.PI / 2;
    const steps = headings.map((h, i) => Math.abs(h - (i ? headings[i - 1] : 0)));
    // The first step is well short of the old flat-out rate.
    expect(steps[0]).toBeLessThan(DOG_TURN.most * DT * 0.6);
    // Always on the way round, never past the line.
    for (let i = 1; i < headings.length; i++) expect(headings[i]).toBeLessThanOrEqual(headings[i - 1] + 1e-9);
    expect(Math.min(...headings)).toBeGreaterThanOrEqual(north - 1e-6);
    // Round and settled in under half a second, and the last of it is slower than the middle.
    const settled = headings.findIndex((h) => Math.abs(h - north) < 0.01);
    expect(settled).toBeGreaterThan(0);
    expect(settled * DT).toBeLessThan(0.5);
    expect(steps[settled]).toBeLessThan(Math.max(...steps) * 0.5);
  });
});

describe('Moxie hops a fallen log she is pushed against', () => {
  /**
   * A fallen trunk on the Wild Mountain, standing between 2.2 and the most she hops, with open snow square to it on
   * one side to come from and on the other to land in: where to start, which way to push, and how high it stands.
   */
  const aLog = (): { from: Vec; dir: Vec; height: number; mid: Vec } => withRegion(WILD_TERRAIN, () => {
    for (const o of allObstacles()) {
      if (!o.log || o.height === undefined || o.height < 2.2 || o.height > DOG_HOP.most || dist(o.log.a, o.log.b) < 24) continue;
      const mid = { x: (o.log.a.x + o.log.b.x) / 2, y: (o.log.a.y + o.log.b.y) / 2 };
      const along = normalize(sub(o.log.b, o.log.a));
      for (const side of [1, -1]) {
        const dir = { x: -along.y * side, y: along.x * side };
        const at = (k: number): Vec => ({ x: mid.x + dir.x * k, y: mid.y + dir.y * k });
        const open = [-26, -20, -14, -10].every((k) => clearAt(at(k), 4)) && [12, 18, 26, 34].every((k) => clearAt(at(k), 4));
        if (open) return { from: at(-22), dir, height: o.height, mid };
      }
    }
    throw new Error('no fallen trunk to hop on the Wild Mountain');
  });

  const run = (strength: number, seconds = 2.5): { top: number; end: Vec; log: ReturnType<typeof aLog> } => {
    const sim = toDescent();
    const s = sim.state;
    expect(s.control.owner).toBe('moxie');
    const log = aLog();
    s.moxie.pos = { ...log.from };
    s.moxie.facing = { ...log.dir };
    s.control.moxie.heading = Math.atan2(log.dir.y, log.dir.x);
    let top = 0;
    for (let t = 0; t < seconds; t += FRAME) {
      sim.setDogInput({ x: log.dir.x * strength, y: log.dir.y * strength });
      sim.step(FRAME);
      top = Math.max(top, s.control.moxie.jumpHeight);
    }
    sim.setDogInput({ x: 0, y: 0 });
    return { top, end: { ...s.moxie.pos }, log };
  };
  const past = (r: ReturnType<typeof run>): number => (r.end.x - r.log.mid.x) * r.log.dir.x + (r.end.y - r.log.mid.y) * r.log.dir.y;

  it('pushed hard into it and getting nowhere, after a moment she hops it, higher than it stands, and goes on', () => {
    const r = run(1);
    expect(r.top).toBeGreaterThan(r.log.height);
    // Over it and on, square past the trunk.
    expect(past(r)).toBeGreaterThan(20);
  });

  it('a light hand on the stick never hops it: she works along it and round, the way she goes round anything', () => {
    const r = run(0.4);
    expect(r.top).toBe(0);
  });
});
