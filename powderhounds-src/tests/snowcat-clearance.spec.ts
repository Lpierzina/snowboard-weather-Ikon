// The snowcat and the Stormline Chair, measured: the machine as it is drawn (188 long, 96 across, 102 to its roof)
// swept down the middle of every road it has, and stood everywhere those roads let it stand, against the lift as
// it is built: towers, terminal legs, operator's booths, canopies and the haul rope.
//
// Set SNOWCAT_CLEARANCE_REPORT to a file name to have the measured minima written there.

import { writeFileSync } from 'node:fs';
import { afterAll, describe, expect, test } from 'vitest';
import { SNOWCAT } from '../src/game/chase/snowcat';
import { liftModel } from '../src/game/terrain3d/lift-model';
import { TERMINAL_PLANS, massRect } from '../src/sim/buildings';
import type { Vec } from '../src/sim/geometry';
import { dist, pointAlong } from '../src/sim/geometry';
import { LIFT_ROPE, liftProfile } from '../src/sim/lift-profile';
import type { RouteEdge } from '../src/sim/resort';
import { EDGES, LIFT, LIFT_TOWERS, NODES, edgeAllows } from '../src/sim/resort';
import { findRoute } from '../src/sim/routes';
import { DEFAULT_SEED } from '../src/sim/scenario';
import { Autopilot } from '../src/sim/autopilot';
import { AID_UNLOAD } from '../src/sim/evacuation';
import { MissionSim } from '../src/sim/mission';
import { newSnowcatMotion, stepSnowcatDrive } from '../src/sim/snowcat-drive';
import { CAT_HULL, CAT_LOW_ROPE, CAT_ROAD, CAT_ROPE_CLEAR, catAllowed, catInSolid, catOverhead, catReach, catRoads, catSolid } from '../src/sim/snowcat-ground';
import { terrainHeight } from '../src/sim/terrain-height';
import { briefing, opening, rescueEveryone, respond, towToBench } from './shift';
import type { ShiftPlan, ShiftRun } from './shift';

const OPEN = { shut: new Set<string>(), debris: () => false };
const lift = liftProfile(terrainHeight);
const half = { l: CAT_HULL.length / 2, w: CAT_HULL.width / 2 };

const measured: Record<string, number | string> = {};
const note = (name: string, value: number | string): void => {
  measured[name] = typeof value === 'number' ? Math.round(value * 10) / 10 : value;
};
afterAll(() => {
  const file = process.env.SNOWCAT_CLEARANCE_REPORT;
  if (file) writeFileSync(file, JSON.stringify(measured, null, 2));
});

/** How far a point is from the machine's outline, stood at `at` and pointed along `heading`. Nothing inside it. */
function offHull(at: Vec, heading: number, p: Vec): number {
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  const along = (p.x - at.x) * fx + (p.y - at.y) * fy;
  const across = -(p.x - at.x) * fy + (p.y - at.y) * fx;
  return Math.hypot(Math.max(Math.abs(along) - half.l, 0), Math.max(Math.abs(across) - half.w, 0));
}

interface Pose {
  edge: RouteEdge;
  along: number;
  at: Vec;
  heading: number;
}

/**
 * The machine following the middle of a road: every few units along it, pointed the way the road runs, and swung
 * through the turn at each bend. Only where it may stand: a road ends, for the machine, where something stops it.
 */
function drivingLine(edge: RouteEdge, step = 3): Pose[] {
  const poses: Pose[] = [];
  let run = 0;
  for (let i = 1; i < edge.points.length; i++) {
    const a = edge.points[i - 1];
    const b = edge.points[i];
    const length = dist(a, b);
    const heading = Math.atan2(b.y - a.y, b.x - a.x);
    for (let d = 0; d <= length; d += step) poses.push({ edge, along: run + d, at: { x: a.x + ((b.x - a.x) * d) / length, y: a.y + ((b.y - a.y) * d) / length }, heading });
    poses.push({ edge, along: run + length, at: b, heading });
    const c = edge.points[i + 1];
    if (c) {
      const next = Math.atan2(c.y - b.y, c.x - b.x);
      const turn = Math.atan2(Math.sin(next - heading), Math.cos(next - heading));
      for (let k = 1; k < 12; k++) poses.push({ edge, along: run + length, at: b, heading: heading + (turn * k) / 12 });
    }
    run += length;
  }
  return poses.filter((pose) => !catInSolid(pose.at));
}

/** Every pose of the machine at a junction: arriving by one of its roads and leaving by another, swung through the turn between. */
function junctionTurns(): Pose[] {
  const poses: Pose[] = [];
  const roads = catRoads();
  for (const node of new Set(roads.flatMap((e) => [e.a, e.b]))) {
    const at = NODES[node];
    if (catInSolid(at)) continue;
    const ways = roads
      .filter((e) => e.a === node || e.b === node)
      .map((e) => {
        const next = e.a === node ? e.points[1] : e.points[e.points.length - 2];
        return { edge: e, out: Math.atan2(next.y - at.y, next.x - at.x) };
      });
    for (const from of ways) {
      for (const to of ways) {
        if (from === to) continue;
        const arriving = from.out + Math.PI;
        const turn = Math.atan2(Math.sin(to.out - arriving), Math.cos(to.out - arriving));
        for (let k = 0; k <= 12; k++) poses.push({ edge: to.edge, along: to.edge.a === node ? 0 : to.edge.length, at, heading: arriving + (turn * k) / 12 });
      }
    }
  }
  return poses;
}

const LINES = catRoads().flatMap((edge) => drivingLine(edge));
const TURNS = junctionTurns();
const SWEPT = [...LINES, ...TURNS];

/** The rope over the snow at a height up the line, each side: where it is on the map and how far above the snow. */
function ropes(y: number): { at: Vec; clear: number }[] {
  return [-1, 1].map((side) => {
    const [x, , height] = lift.cable(y, side);
    return { at: { x, y }, clear: height - terrainHeight(x, y) };
  });
}

/** Both ropes, every few units up the whole line. */
const ROPE: { at: Vec; clear: number }[] = [];
for (let y = LIFT.base.y; y >= LIFT.top.y; y -= 3) ROPE.push(...ropes(y));

describe('the lift the machine is measured against is the lift that is built', () => {
  test('the terminals have not moved and are still at boarding height; only the towers that carry the rope over a road are taller', () => {
    expect(LIFT.base).toEqual({ x: 1640, y: 4150 });
    expect(LIFT.top).toEqual({ x: 1780, y: 820 });
    expect(TERMINAL_PLANS.map((t) => [t.id, t.anchor, t.w, t.d])).toEqual([
      ['lift-base', LIFT.base, 120, 103],
      ['lift-summit', LIFT.top, 140, 122],
    ]);
    expect(LIFT_TOWERS).toHaveLength(5);
    LIFT_TOWERS.forEach((tower, i) => {
      const t = (i + 1) / 6;
      expect(tower.pos.x).toBeCloseTo(LIFT.base.x + (LIFT.top.x - LIFT.base.x) * t, 6);
      expect(tower.pos.y).toBeCloseTo(LIFT.base.y + (LIFT.top.y - LIFT.base.y) * t, 6);
    });
    expect(lift.supports.map((s) => s.head)).toEqual([63, ...LIFT_ROPE.towerHeads, 63]);
    expect(LIFT_ROPE.terminalHead).toBe(63);
    // Tower Five carries the rope over no road of the machine's, and is as it was.
    expect(LIFT_ROPE.towerHeads[4]).toBe(77);
    for (const head of LIFT_ROPE.towerHeads.slice(0, 4)) expect(head).toBeGreaterThanOrEqual(200);
    // A chair is level with the snow at each terminal, and the rope never comes nearer the snow than it did.
    for (const end of [lift.supports[0], lift.supports[6]]) expect(lift.cable(end.y, 1)[2] - end.h).toBeCloseTo(LIFT_ROPE.terminalHead, 6);
    expect(Math.min(...ROPE.map((r) => r.clear))).toBeGreaterThanOrEqual(LIFT_ROPE.ground);
  });

  test('the view strings its rope and hangs its chairs from the same section', () => {
    const field = { sample: (x: number, y: number): number => terrainHeight(x, y) } as Parameters<typeof liftModel>[0];
    const model = liftModel(field);
    expect(model.supports).toEqual(lift.supports);
    for (let y = LIFT.base.y; y >= LIFT.top.y; y -= 37) for (const side of [-1, 1]) expect(model.cable(y, side)).toEqual(lift.cable(y, side));
  });

  test('the hull the rules keep clear is the machine that is drawn, roof included', () => {
    expect([CAT_HULL.length, CAT_HULL.width, CAT_HULL.height]).toEqual([SNOWCAT.length, SNOWCAT.width, SNOWCAT.height]);
    expect(CAT_ROAD.hull).toBe(CAT_HULL.width / 2);
    expect(CAT_ROPE_CLEAR.anywhere).toBe(SNOWCAT.height + LIFT_ROPE.chair + CAT_ROAD.headroom);
    expect(CAT_ROPE_CLEAR.road).toBe(SNOWCAT.height + LIFT_ROPE.carrier + CAT_ROAD.headroom);
    expect(CAT_ROAD.headroom).toBeGreaterThanOrEqual(8);
  });
});

describe('the haul rope clears the roof', () => {
  /** The lowest the rope hangs over any part of the machine in these poses, and where. */
  const lowestOver = (poses: readonly Pose[]): { clear: number; pose: Pose | null } => {
    let clear = Infinity;
    let pose: Pose | null = null;
    for (const p of poses) {
      // Only the ropes near enough to be over it are looked at.
      for (const rope of ROPE) {
        if (Math.abs(rope.at.y - p.at.y) > CAT_HULL.swing || Math.abs(rope.at.x - p.at.x) > CAT_HULL.swing) continue;
        if (offHull(p.at, p.heading, rope.at) > 0 || rope.clear >= clear) continue;
        clear = rope.clear;
        pose = p;
      }
    }
    return { clear, pose };
  };

  test('following the middle of a road, a loaded chair passes over the roof with room to spare, at every crossing there is', () => {
    const crossings: string[] = [];
    for (const edge of catRoads()) {
      const low = lowestOver(SWEPT.filter((p) => p.edge === edge));
      if (!low.pose) continue;
      crossings.push(edge.id);
      note(`rope over the driving line: ${edge.id}`, low.clear);
      note(`rope over the driving line: ${edge.id} at`, `${Math.round(low.pose.at.x)},${Math.round(low.pose.at.y)}`);
      expect(low.clear, edge.id).toBeGreaterThanOrEqual(CAT_ROPE_CLEAR.road);
    }
    // Cache Road at Tower Three, the High Traverse at Tower Four and Homeward's Lodge arm below Tower One. The top of
    // Homeward ends, for the machine, before the rope is over any of it, and the evacuation road down the Aid
    // Station Y to the bay is never under the rope at all.
    expect(crossings.sort()).toEqual(['cache-road-lower', 'cache-road-upper', 'high-traverse-east', 'homeward-base']);
  });

  test('wherever the machine may stand, the rope over the width of it clears the roof and an empty chair', () => {
    let lowest = Infinity;
    let endOn = Infinity;
    let stood = 0;
    // Whether the middle of a machine may be at a place: looked up once for each, on a grid.
    const GRID = 6;
    const may = new Map<number, boolean>();
    const standable = (gx: number, gy: number): boolean => {
      const key = gx * 4096 + gy;
      let ok = may.get(key);
      if (ok === undefined) {
        const at = { x: gx * GRID, y: gy * GRID };
        ok = !catInSolid(at) && catAllowed(at, OPEN);
        may.set(key, ok);
      }
      return ok;
    };
    const cells = Math.ceil(CAT_HULL.swing / GRID);
    for (const rope of ROPE) {
      if (rope.clear >= CAT_ROPE_CLEAR.road + 60) continue;
      // Everywhere the middle of a machine could be with this piece of rope over some part of it.
      const cx = Math.round(rope.at.x / GRID);
      const cy = Math.round(rope.at.y / GRID);
      for (let gx = cx - cells; gx <= cx + cells; gx++) {
        for (let gy = cy - cells; gy <= cy + cells; gy++) {
          const reach = Math.hypot(gx * GRID - rope.at.x, gy * GRID - rope.at.y);
          if (reach > CAT_HULL.swing || !standable(gx, gy)) continue;
          stood++;
          // Half its width is under the rope whichever way it is turned.
          if (reach <= half.w) {
            expect(rope.clear, `rope at ${Math.round(rope.at.x)},${Math.round(rope.at.y)} over a machine at ${gx * GRID},${gy * GRID}`).toBeGreaterThanOrEqual(CAT_ROPE_CLEAR.anywhere);
            lowest = Math.min(lowest, rope.clear);
          } else endOn = Math.min(endOn, rope.clear);
        }
      }
    }
    expect(stood).toBeGreaterThan(200);
    note('lowest rope within half the machine’s width of anywhere its middle may stand', lowest);
    // Its length reaches further than its width. Turned end on to the line where the rope is low, off the middle of
    // its road, its blade can still be drawn under the rope: it is held by its middle, as it is at a wall.
    note('lowest rope within the machine’s swing of anywhere its middle may stand (turned end on to the line)', endOn);
  });
});

describe('the swept hull clears what stands', () => {
  const towers = LIFT_TOWERS.map((t) => ({ name: `Tower ${t.number}`, pos: t.pos }));
  const legs = TERMINAL_PLANS.flatMap((t) => t.legs.map((leg, i) => ({ name: `${t.name} leg ${i + 1}`, pos: { x: t.anchor.x + leg.x, y: t.anchor.y + leg.y } })));
  const rim = (r: { minX: number; maxX: number; minY: number; maxY: number }): Vec[] => {
    const out: Vec[] = [];
    for (let x = r.minX; x <= r.maxX; x += 3) out.push({ x, y: r.minY }, { x, y: r.maxY });
    for (let y = r.minY; y <= r.maxY; y += 3) out.push({ x: r.minX, y }, { x: r.maxX, y });
    out.push({ x: r.maxX, y: r.maxY }, { x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 });
    return out;
  };
  const canopies = TERMINAL_PLANS.map((t) => ({ name: `${t.name} canopy`, at: t.anchor, rim: rim({ minX: t.anchor.x - t.w / 2, maxX: t.anchor.x + t.w / 2, minY: t.anchor.y - t.d / 2, maxY: t.anchor.y + t.d / 2 }) }));
  const booths = TERMINAL_PLANS.map((t) => ({ name: t.booth.name, rim: rim(massRect(t.booth, t.booth.masses[0])) }));
  const least = (poses: readonly Pose[], points: readonly Vec[], thickness = 0): number => {
    let low = Infinity;
    for (const p of poses) {
      for (const q of points) {
        if (Math.abs(q.x - p.at.x) > 260 || Math.abs(q.y - p.at.y) > 260) continue;
        low = Math.min(low, offHull(p.at, p.heading, q) - thickness);
      }
    }
    return low;
  };

  test('following the middle of every road, and turning at every junction, no part of it comes within reach of a tower or a terminal leg', () => {
    expect(SWEPT.length).toBeGreaterThan(3000);
    for (const post of [...towers, ...legs]) {
      const gap = least(SWEPT, [post.pos], CAT_ROAD.post);
      note(`swept hull to ${post.name}`, gap);
      expect(gap, post.name).toBeGreaterThanOrEqual(5);
    }
    // The Cache Road junction is still beside Tower Three, but beyond the blade's swing on the driven turn.
    expect(least(SWEPT, [LIFT_TOWERS[2].pos], CAT_ROAD.post)).toBeGreaterThanOrEqual(25);
    expect(dist(NODES['tower-three'], LIFT_TOWERS[2].pos)).toBeLessThan(110);
  });

  test('the lift guard rejects unsafe pivot headings even where there is room to drive beside the terminal', () => {
    let restricted = 0;
    for (const thing of canopies) {
      for (const pose of SWEPT) {
        if (dist(pose.at, thing.at) > 200) continue;
        const clearance = (heading: number): number => Math.min(...thing.rim.map((q) => offHull(pose.at, heading, q)));
        if (clearance(pose.heading) >= CAT_ROAD.headroom) continue;
        const clear = Array.from({ length: 16 }, (_, i) => i * Math.PI / 8).find((heading) => clearance(heading) > CAT_ROAD.headroom + 4);
        expect(clear, `${thing.name} has an unobstructed approach`).toBeDefined();
        expect(catSolid(pose.at, pose.at, { from: clear!, to: pose.heading })?.kind).toContain('canopy');
        restricted++;
      }
    }
    expect(restricted).toBeGreaterThan(0);
    for (const thing of booths) {
      const gap = least(SWEPT, thing.rim);
      note(`swept hull to ${thing.name}`, gap);
      expect(gap, thing.name).toBeGreaterThanOrEqual(CAT_ROAD.headroom);
    }
  });

  test('the manual tracks stop a pivot before the blade swings under the Lodge-side canopy', () => {
    const at = { x: 1552, y: 4285 };
    const machine = newSnowcatMotion(at, 0);
    const world = { heightAt: terrainHeight, depthAt: () => 0, solid: catSolid };
    const canopy = canopies[0];
    for (let i = 0; i < 80; i++) {
      stepSnowcatDrive(machine, { steer: 1, brake: 0, throttle: 0 }, world, 1 / 30);
      expect(Math.min(...canopy.rim.map((q) => offHull(machine, machine.heading, q)))).toBeGreaterThanOrEqual(CAT_ROAD.headroom);
    }
    expect(machine.heading).toBeGreaterThan(0.2);
    expect(machine.heading).toBeLessThan(1.25);
    expect(machine.x).toBe(at.x);
    expect(machine.y).toBe(at.y);
    for (let i = 0; i < 12; i++) stepSnowcatDrive(machine, { steer: -1, brake: 0, throttle: 0 }, world, 1 / 30);
    expect(machine.yawRate).toBeLessThan(0);
  });

  test('driven by hand, its middle is held half its width and more from every tower and leg, and out from under every canopy', () => {
    for (const post of [...towers, ...legs]) {
      const keep = CAT_ROAD.post + CAT_ROAD.hull;
      for (let turn = 0; turn < 24; turn++) {
        const angle = (turn / 24) * Math.PI * 2;
        const inside = { x: post.pos.x + Math.cos(angle) * (keep - 0.5), y: post.pos.y + Math.sin(angle) * (keep - 0.5) };
        expect(catInSolid(inside), post.name).not.toBeNull();
      }
    }
    for (const terminal of TERMINAL_PLANS) {
      const kind = `the canopy of the ${terminal.name}`;
      for (const dx of [-1, 0, 1]) {
        for (const dy of [-1, 0, 1]) {
          const under = { x: terminal.anchor.x + (dx * terminal.w) / 2, y: terminal.anchor.y + (dy * terminal.d) / 2 };
          expect(catOverhead(under)).toBe(kind);
          // Beside each side of it, by anything less than half the machine's width.
          if (Math.abs(dx) + Math.abs(dy) !== 1) continue;
          const beside = { x: under.x + dx * (CAT_ROAD.hull - 1), y: under.y + dy * (CAT_ROAD.hull - 1) };
          expect(catInSolid(beside)).not.toBeNull();
        }
      }
    }
  });
});

describe('where the lift hangs lower than the roof the machine does not go', () => {
  test('the only road of its that runs on under the lift is the top of Homeward, and it ends there', () => {
    const under = new Map<string, { from: number; to: number; what: Set<string> }>();
    for (const edge of catRoads()) {
      for (let along = 0; along <= edge.length; along += 2) {
        const what = catOverhead(pointAlong(edge.points, along));
        if (!what) continue;
        const run = under.get(edge.id) ?? { from: along, to: along, what: new Set<string>() };
        run.to = along;
        run.what.add(what);
        under.set(edge.id, run);
      }
    }
    expect([...under.keys()]).toEqual(['homeward-summit']);
    const top = under.get('homeward-summit')!;
    const road = EDGES.find((e) => e.id === 'homeward-summit')!;
    expect(road.a).toBe('summit');
    expect(top.from).toBe(0);
    note('homeward-summit: the machine’s road ends this far short of Summit Station', top.to);
    // Half its length and more: its blade is short of the rope, not only its middle.
    expect(top.to).toBeGreaterThan(140 + CAT_HULL.length / 2 - CAT_ROAD.hull);
    expect(top.to).toBeLessThan(260);
    for (const what of top.what) expect([CAT_LOW_ROPE, 'the canopy of the Summit Station']).toContain(what);
    // The rest of that road is the machine's, as it always was.
    for (let along = top.to + 2; along <= road.length; along += 6) expect(catInSolid(pointAlong(road.points, along))).toBeNull();
  });

  test('driven up Homeward at the Summit Station it is stopped short, with the rope still clear of it, and sent there it is sent that far', () => {
    const road = EDGES.find((e) => e.id === 'homeward-summit')!;
    let at = pointAlong(road.points, 420);
    let stopped: string | null = null;
    for (let along = 420; along >= 0 && !stopped; along -= 2) {
      const to = pointAlong(road.points, along);
      const hit = catSolid(at, to);
      if (hit) stopped = hit.kind;
      else at = to;
    }
    expect([CAT_LOW_ROPE, 'the canopy of the Summit Station']).toContain(stopped);
    expect(catInSolid(at)).toBeNull();
    expect(dist(at, NODES.summit)).toBeGreaterThan(100);
    // Backing out of it is always allowed.
    expect(catSolid(at, pointAlong(road.points, 300))).toBeNull();
    const reach = catReach(NODES.summit, OPEN);
    expect(catInSolid(reach)).toBeNull();
    expect(catAllowed(reach, OPEN)).toBe(true);
    expect(dist(reach, at)).toBeLessThan(CAT_ROAD.ropeStep + 2);
    expect(catReach(LIFT.top, OPEN)).toEqual(reach);
  });

  test('the base terminal is on no road of its: the piste to the chair, the lift apron and the flat approach to the door are not its roads', () => {
    for (const id of ['homeward-chair', 'base-flats-lift', 'base-flats-aid']) {
      const edge = EDGES.find((e) => e.id === id)!;
      expect(edgeAllows(edge, 'snowcat'), id).toBe(false);
      expect(edgeAllows(edge, 'snowmobile'), id).toBe(true);
    }
    // The piste is where it always was, for skiers.
    expect(EDGES.find((e) => e.id === 'homeward-chair')!.points).toEqual([NODES['homeward-low'], { x: 1650, y: 4000 }, NODES.plaza]);
    expect(catOverhead(LIFT.base)).toBe('the canopy of the Stormline Chair base');
    expect(catOverhead(NODES['lift-base'])).not.toBeNull();
    // The Base Lodge is still driven to, by Homeward's own arm: under the rope high up, then well clear of it.
    const down = findRoute('homeward-low', 'plaza', 'snowcat')!;
    expect(down.edges).toEqual(['homeward-base']);
    const arm = EDGES.find((e) => e.id === 'homeward-base')!;
    const line = (y: number): number => LIFT.base.x + ((LIFT.top.x - LIFT.base.x) * (LIFT.base.y - y)) / (LIFT.base.y - LIFT.top.y);
    let crossedAt = NaN;
    let beside = Infinity;
    for (let along = 0; along < arm.length; along += 2) {
      const p = pointAlong(arm.points, along);
      const q = pointAlong(arm.points, along + 2);
      if (p.x - line(p.y) > 0 !== q.x - line(q.y) > 0) crossedAt = p.y;
      if (p.y > 3800 && p.y <= LIFT.base.y + 52) beside = Math.min(beside, line(p.y) - p.x);
    }
    note('homeward-base crosses the lift line at y', crossedAt);
    note('homeward-base below the crossing: least distance west of the lift line', beside);
    expect(crossedAt).toBeGreaterThan(LIFT_TOWERS[0].pos.y + 100);
    expect(crossedAt).toBeLessThan(3720);
    // West of the line by the rope, half the machine, the whole of its corridor, and room.
    expect(beside).toBeGreaterThanOrEqual(LIFT_ROPE.offset + CAT_ROAD.hull + CAT_ROAD.corridor + CAT_ROAD.lane);
    // And the same clear of the canopy.
    const canopy = { minX: LIFT.base.x - 60, maxX: LIFT.base.x + 60, minY: LIFT.base.y - 51.5, maxY: LIFT.base.y + 51.5 };
    let off = Infinity;
    for (let along = 0; along <= arm.length; along += 2) {
      const p = pointAlong(arm.points, along);
      off = Math.min(off, Math.hypot(Math.max(canopy.minX - p.x, 0, p.x - canopy.maxX), Math.max(canopy.minY - p.y, 0, p.y - canopy.maxY)));
    }
    note('homeward-base: least distance from its middle to the base canopy', off);
    expect(off).toBeGreaterThanOrEqual(CAT_ROAD.hull + CAT_ROAD.lane);
  });
});

describe('driven by the real controls, as a click on the map drives it', () => {
  const DT = 1 / 30;
  const STORM: ShiftPlan = { stageCat: true, evac: 'snowcat' };
  const towers = LIFT_TOWERS.map((t) => t.pos);
  const legs = TERMINAL_PLANS.flatMap((t) => t.legs.map((leg) => ({ x: t.anchor.x + leg.x, y: t.anchor.y + leg.y })));
  const rim = (r: { minX: number; maxX: number; minY: number; maxY: number }): Vec[] => {
    const out: Vec[] = [];
    for (let x = r.minX; x <= r.maxX; x += 3) out.push({ x, y: r.minY }, { x, y: r.maxY });
    for (let y = r.minY; y <= r.maxY; y += 3) out.push({ x: r.minX, y }, { x: r.maxX, y });
    out.push({ x: r.maxX, y: r.maxY }, { x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 });
    return out;
  };
  const roofs = TERMINAL_PLANS.flatMap((t) => [...rim({ minX: t.anchor.x - t.w / 2, maxX: t.anchor.x + t.w / 2, minY: t.anchor.y - t.d / 2, maxY: t.anchor.y + t.d / 2 }), ...rim(massRect(t.booth, t.booth.masses[0]))]);

  /** The patient secured in the snowcat at Bowl Bench and the Lead at the sticks: the evacuation as it is played. */
  function driving(): ShiftRun {
    const sim = new MissionSim(DEFAULT_SEED);
    const run: ShiftRun = { sim, pilot: new Autopilot(sim) };
    briefing(sim, STORM);
    opening(run, STORM);
    const approach = respond(run, STORM);
    rescueEveryone(run, STORM);
    towToBench(run, approach);
    if (!run.pilot.runUntil(() => sim.state.cat.state === 'waiting', 240)) throw new Error('the snowcat never arrived');
    run.pilot.moveTo(sim.state.cat.pos, 60, 60);
    expect(sim.interact()).toEqual({ ok: true });
    expect(sim.interact()).toEqual({ ok: true });
    expect(sim.state.player.mode).toBe('snowcat');
    return run;
  }

  function place(sim: MissionSim, at: Vec, toward: Vec): void {
    const s = sim.state;
    const d = dist(at, toward);
    s.player.pos = { ...at };
    s.cat.pos = { ...at };
    s.cat.facing = { x: (toward.x - at.x) / d, y: (toward.y - at.y) / d };
    sim.setSnowcatInput(null);
    sim.setMoveInput({ x: 0, y: 0 });
    sim.step(DT);
  }

  interface Trip {
    poses: { at: Vec; heading: number }[];
    /** The nearest any part of the machine came to a tower or a terminal leg, and to a canopy or a booth. */
    post: number;
    roof: number;
    roofAt?: string;
    /** The lowest the rope hung over any part of it, and whether it was ever stood where something hangs too low. */
    rope: number;
    under: string | null;
  }

  /** Everything the machine did on a drive: where it was and which way it pointed, every step of the rules. */
  function watch(sim: MissionSim, drive: () => void): Trip {
    const s = sim.state;
    const trip: Trip = { poses: [], post: Infinity, roof: Infinity, rope: Infinity, under: null };
    const step = sim.step.bind(sim);
    sim.step = (dt: number): void => {
      step(dt);
      const at = { ...s.cat.pos };
      const heading = s.cat.motion!.heading;
      trip.poses.push({ at, heading });
      trip.under ??= catOverhead(at);
      for (const post of [...towers, ...legs]) if (Math.abs(post.x - at.x) < 200 && Math.abs(post.y - at.y) < 200) trip.post = Math.min(trip.post, offHull(at, heading, post) - CAT_ROAD.post);
      for (const q of roofs) {
        if (Math.abs(q.x - at.x) >= 200 || Math.abs(q.y - at.y) >= 200) continue;
        const gap = offHull(at, heading, q);
        if (gap >= trip.roof) continue;
        trip.roof = gap;
        trip.roofAt = `${at.x.toFixed(1)},${at.y.toFixed(1)} @ ${heading.toFixed(3)}`;
      }
      for (const rope of ROPE) {
        if (Math.abs(rope.at.y - at.y) > CAT_HULL.swing || Math.abs(rope.at.x - at.x) > CAT_HULL.swing) continue;
        if (offHull(at, heading, rope.at) <= 0) trip.rope = Math.min(trip.rope, rope.clear);
      }
    };
    drive();
    sim.step = step;
    return trip;
  }

  const run = driving();

  test('the evacuation: Bowl Bench, under the rope at Tower Four, down Homeward and the Aid Station Y into the bay', () => {
    const { sim, pilot } = run;
    const s = sim.state;
    let arrived = false;
    const trip = watch(sim, () => {
      arrived = pilot.driveToBay();
    });
    expect(arrived, `${s.cat.status} at ${s.cat.pos.x.toFixed(1)},${s.cat.pos.y.toFixed(1)}`).toBe(true);
    expect(dist(s.cat.pos, AID_UNLOAD.center)).toBeLessThanOrEqual(AID_UNLOAD.radius);
    expect(sim.currentInteraction()).toMatchObject({ id: 'deliver-snowcat', ok: true });
    note('evacuation drive: steps', trip.poses.length);
    note('evacuation drive: nearest any part of the machine came to a tower or leg', trip.post);
    note('evacuation drive: nearest any part of the machine came to a canopy or booth', trip.roof);
    note('evacuation drive: lowest rope over any part of the machine', trip.rope);
    expect(trip.under).toBeNull();
    // It passes under the rope once, at Tower Four, with a loaded chair's room.
    expect(trip.rope).toBeGreaterThanOrEqual(CAT_ROPE_CLEAR.road);
    expect(trip.rope).toBeLessThan(260);
    expect(trip.post).toBeGreaterThanOrEqual(20);
    // From Lower Homeward on it is never within reach of the lift again: the Y and the bay are east of all of it.
    const fork = trip.poses.findIndex((p) => dist(p.at, NODES['homeward-low']) < 60);
    expect(fork).toBeGreaterThan(0);
    const line = (y: number): number => LIFT.base.x + ((LIFT.top.x - LIFT.base.x) * (LIFT.base.y - y)) / (LIFT.base.y - LIFT.top.y);
    let nearest = Infinity;
    for (const p of trip.poses.slice(fork)) nearest = Math.min(nearest, p.at.x - line(p.at.y));
    note('evacuation drive: nearest its middle came to the lift line from Lower Homeward down', nearest);
    expect(nearest).toBeGreaterThan(150);
    expect(trip.roof).toBeGreaterThan(100);
    // And it never comes near the receiving door: the bay is as near as it goes.
    expect(Math.min(...trip.poses.map((p) => dist(p.at, NODES.aid)))).toBeGreaterThan(300);
  });

  test('on to the Base Lodge by Homeward’s own arm: under the rope below Tower One, down the west side, and round to the Patrol Hut', () => {
    const { sim, pilot } = run;
    place(sim, pointAlong(EDGES.find((e) => e.id === 'homeward-mid')!.points, 1100), NODES['homeward-low']);
    let arrived = false;
    const trip = watch(sim, () => { arrived = pilot.driveTo('plaza'); });
    expect(arrived).toBe(true);
    note('Lodge arm drive: nearest any part of the machine came to a tower or leg', trip.post);
    note('Lodge arm drive: nearest any part of the machine came to a canopy or booth', trip.roof);
    note('Lodge arm drive: closest pose at a canopy or booth', trip.roofAt ?? 'none');
    note('Lodge arm drive: lowest rope over any part of the machine', trip.rope);
    expect(trip.under).toBeNull();
    expect(trip.rope).toBeGreaterThanOrEqual(CAT_ROPE_CLEAR.road);
    expect(trip.post).toBeGreaterThanOrEqual(20);
    expect(trip.roof).toBeGreaterThanOrEqual(CAT_ROAD.headroom);
    const departure = watch(sim, () => { arrived = pilot.driveTo('hut'); });
    expect(arrived).toBe(true);
    note('Lodge arm departure: nearest any part of the machine came to a canopy or booth', departure.roof);
    note('Lodge arm departure: closest pose at a canopy or booth', departure.roofAt ?? 'none');
    expect(departure.under).toBeNull();
    expect(departure.roof).toBeGreaterThanOrEqual(CAT_ROAD.headroom);
  });

  test('and back up the mountain by Cache Road: round the foot of Tower Three, not at it', () => {
    const { sim, pilot } = run;
    const road = EDGES.find((e) => e.id === 'cache-road-lower')!;
    place(sim, pointAlong(road.points, road.length - 700), pointAlong(road.points, road.length - 600));
    let arrived = false;
    const trip = watch(sim, () => {
      arrived = pilot.driveTo('junction');
    });
    expect(arrived).toBe(true);
    note('Cache Road drive: nearest any part of the machine came to a tower or leg', trip.post);
    note('Cache Road drive: lowest rope over any part of the machine', trip.rope);
    expect(trip.under).toBeNull();
    expect(trip.rope).toBeGreaterThanOrEqual(CAT_ROPE_CLEAR.road);
    expect(trip.post).toBeGreaterThanOrEqual(5);
  });
});
