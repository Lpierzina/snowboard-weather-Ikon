import { describe, expect, test } from 'vitest';
import { closestPointOnPolyline, dist, pointAlong } from '../src/sim/geometry';
import { OBSTACLE, clearAt, nearestObstacle } from '../src/sim/obstacles';
import { elevation, slopeAt } from '../src/sim/relief';
import { AID_BAY, AID_BAY_CENTER, EDGES, LANDMARKS, LIFT, LIFT_HALF_WIDTH, NODES, PLAY_BOUNDS, RUN_HALF_WIDTH, TIMBERLINE_FOOT, TIMBERLINE_GATE, ZONES, clearedHalfWidth, edgeAllows, edgeClearance, inBuilding, inRock, openSnow, routeClearance, zoneAt } from '../src/sim/resort';
import type { RouteEdge } from '../src/sim/resort';
import { buildScenery } from '../src/sim/scenery';
import { conditionsOf, baseSurface } from '../src/sim/snow';
import { createScenario, DEFAULT_SEED } from '../src/sim/scenario';
import { HOURGLASS_TOUR } from '../src/sim/tour-hourglass';
import { rideableSpot } from '../src/sim/tour-terrain';

// Hourglass Timberline as it lies on the mountain: where it goes, what it keeps clear of, how much timber was
// cut for it and what the snow on it is. The gate, the signs and who rides it are in tests/timberline.spec.ts.

const RUN = EDGES.find((e) => e.id === 'hourglass-timberline') as RouteEdge;
const OTHERS = EDGES.filter((e) => e !== RUN);
const every = (step: number): { along: number; p: { x: number; y: number } }[] => {
  const out = [];
  for (let along = 0; along <= RUN.length; along += step) out.push({ along, p: pointAlong(RUN.points, along) });
  return out;
};
const gateAlong = closestPointOnPolyline(TIMBERLINE_GATE, RUN.points).along;
const footAlong = closestPointOnPolyline(TIMBERLINE_FOOT, RUN.points).along;

describe('Hourglass Timberline on the mountain', () => {
  test('the hillshade clearance broad phase retains the exact signed clearance', () => {
    for (let x = -405; x <= 3600; x += 87) for (let y = -180; y <= 5100; y += 81) {
      const p = { x, y };
      const unpruned = Math.max(LIFT_HALF_WIDTH - closestPointOnPolyline(p, [LIFT.base, LIFT.top]).distance,
        AID_BAY.clearing - dist(p, AID_BAY_CENTER), ...EDGES.map((edge) => edgeClearance(edge, p)));
      expect(routeClearance(p)).toBeCloseTo(unpruned, 8);
    }
  });

  test('is one rated run from the fixed Hourglass Toe to the Patrol Hut, and not Tower Trail or Toe Trail', () => {
    expect(RUN).toMatchObject({ name: 'Hourglass Timberline', kind: 'trail', a: 'hourglass-toe', b: 'hut', rating: 'double-black' });
    expect(RUN.points[0]).toEqual({ x: 640, y: 2250 });
    expect(RUN.points[0]).toEqual(LANDMARKS['hourglass-toe'].pos);
    expect(RUN.points[RUN.points.length - 1]).toEqual(NODES.hut);
    expect(LANDMARKS['patrol-hut'].pos).toEqual({ x: 960, y: 4330 });
    // It ends at the hut's door, round the gable from the landmark, and passes the landmark within its yard.
    expect(closestPointOnPolyline(LANDMARKS['patrol-hut'].pos, RUN.points).distance).toBeLessThan(110);
    expect(EDGES.filter((e) => e.rating).map((e) => e.id)).toEqual([RUN.id]);
    expect(RUN.length).toBeGreaterThan(2300);
    expect(RUN.zoneId).toBeUndefined();
    // No machine is sent down it.
    expect(edgeAllows(RUN, 'snowcat')).toBe(false);
    expect(edgeAllows(RUN, 'snowmobile')).toBe(false);
    // Between the gate and the foot it is a line of its own: clear of every other trail's corridor.
    for (const { along, p } of every(10)) {
      if (along < gateAlong + 60 || along > footAlong - 60) continue;
      for (const other of OTHERS) expect(closestPointOnPolyline(p, other.points).distance, `${other.id} at ${Math.round(along)} m`).toBeGreaterThan(RUN_HALF_WIDTH[other.kind] + 40);
    }
  });

  test('every metre of it is rideable snow inside the resort: no rock, building, gully, sector or map edge', () => {
    for (const { along, p } of every(4)) {
      const at = `${Math.round(along)} m (${Math.round(p.x)}, ${Math.round(p.y)})`;
      expect(rideableSpot(p), at).toBe(true);
      expect(clearAt(p), at).toBe(true);
      expect(inRock(p), at).toBe(false);
      expect(inBuilding(p, 20), at).toBe(false);
      expect(zoneAt(p), at).toBeNull();
      expect(openSnow(p), at).toBe(true);
      expect(p.x > PLAY_BOUNDS.minX + 100 && p.x < PLAY_BOUNDS.maxX - 100 && p.y > PLAY_BOUNDS.minY + 100 && p.y < PLAY_BOUNDS.maxY - 100, at).toBe(true);
      // The gully and its boundary rope stay well to the north-west of the whole line.
      if (along > 100) expect(dist(p, closestPointOnPolyline(p, ZONES.hourglass.polygon).point), at).toBeGreaterThan(100);
    }
  });

  test('it runs downhill from the gate to the foot, on the relief as it was surveyed', () => {
    const top = elevation(RUN.points[0].x, RUN.points[0].y);
    let prev = Infinity;
    let lowest = Infinity;
    let steepest = 0;
    let sum = 0;
    let n = 0;
    for (const { along, p } of every(20)) {
      const h = elevation(p.x, p.y);
      const at = `${Math.round(along)} m`;
      // Above the gate it crosses the bench the Toe stands on, which is level to within a few metres: Tower
      // Trail climbs twelve out of the same clearing. Below the foot it is the valley floor round the hut.
      if (along < gateAlong) expect(Math.abs(h - top) < 4 || h < top, at).toBe(true);
      else if (along <= footAlong) expect(h, at).toBeLessThan(prev);
      else expect(h, at).toBeLessThan(lowest + 8);
      prev = h;
      lowest = Math.min(lowest, h);
      if (along < gateAlong || along > footAlong) continue;
      const pitch = slopeAt(p).pitch;
      steepest = Math.max(steepest, pitch);
      sum += pitch;
      n++;
      // Sustained: nowhere between the gate and the foot does it flatten out, and nowhere is it a cliff.
      expect(pitch, `${Math.round(along)} m`).toBeGreaterThan(0.36);
      expect(pitch, `${Math.round(along)} m`).toBeLessThan(OBSTACLE.technicalPitch);
    }
    expect(elevation(RUN.points[0].x, RUN.points[0].y) - elevation(NODES.hut.x, NODES.hut.y)).toBeGreaterThan(750);
    expect(sum / n).toBeGreaterThan(0.44);
    expect(steepest).toBeGreaterThan(0.55);
  });

  test('the timber is cut 15 to 24 metres either side, not to a piste, and trees are left inside the mapped corridor', () => {
    expect(RUN.cut).toHaveLength(RUN.points.length);
    for (const { along } of every(10)) {
      const half = clearedHalfWidth(RUN, along);
      expect(half).toBeGreaterThanOrEqual(15);
      expect(half).toBeLessThanOrEqual(24);
      expect(half).toBeLessThan(RUN_HALF_WIDTH.trail);
    }
    // Narrowest where it runs straight, widest at the dogleg and where it comes out.
    expect(Math.min(...(RUN.cut as number[]))).toBe(15);
    expect(clearedHalfWidth(RUN, closestPointOnPolyline({ x: 684, y: 3330 }, RUN.points).along)).toBe(24);
    for (const other of OTHERS) expect(other.cut, other.id).toBeUndefined();

    const trees = buildScenery().filter((p) => p.kind !== 'rock');
    const beside = trees
      .map((tree) => ({ tree, hit: closestPointOnPolyline(tree.pos, RUN.points) }))
      .filter(({ hit }) => hit.along > gateAlong && hit.along < footAlong && hit.distance < RUN_HALF_WIDTH.trail);
    // Standing timber inside the corridor the map draws: the run is a line through trees, not a road.
    expect(beside.length).toBeGreaterThanOrEqual(20);
    for (const { tree, hit } of beside) {
      expect(hit.distance, `tree at ${Math.round(tree.pos.x)}, ${Math.round(tree.pos.y)}`).toBeGreaterThanOrEqual(clearedHalfWidth(RUN, hit.along));
      expect(edgeClearance(RUN, tree.pos)).toBeLessThanOrEqual(0);
      expect(openSnow(tree.pos)).toBe(false);
    }
  });

  test('nothing a rider collides with stands in the cut, the whole way down', () => {
    let tightest = Infinity;
    for (const { along, p } of every(3)) {
      const near = nearestObstacle(p, 120);
      if (near) tightest = Math.min(tightest, near.gap);
      const half = clearedHalfWidth(RUN, along);
      // The line itself and both edges of what was cut: a rider's width clear of every trunk and boulder.
      const dir = pointAlong(RUN.points, Math.min(RUN.length, along + 2));
      const back = pointAlong(RUN.points, Math.max(0, along - 2));
      const len = dist(dir, back) || 1;
      const across = { x: -(dir.y - back.y) / len, y: (dir.x - back.x) / len };
      for (const k of [-1, -0.5, 0, 0.5, 1]) {
        const q = { x: p.x + across.x * (half - OBSTACLE.rider - OBSTACLE.oldTrunk) * k, y: p.y + across.y * (half - OBSTACLE.rider - OBSTACLE.oldTrunk) * k };
        if (routeClearance(q) < OBSTACLE.rider + OBSTACLE.oldTrunk) continue;
        expect(clearAt(q), `${Math.round(along)} m, ${k} across`).toBe(true);
      }
    }
    // On the line there are at least fourteen metres to the nearest bark.
    expect(tightest).toBeGreaterThan(14);
  });

  test('it leaves the missed-turn line below the Toe as it was: timber, tree wells and all', () => {
    const stray = HOURGLASS_TOUR.turn.stray;
    const wells = HOURGLASS_TOUR.features.find((f) => f.id === 'toe-wells')!;
    for (const { along, p } of every(10)) {
      if (along < 160) continue;
      expect(closestPointOnPolyline(p, stray).distance, `${Math.round(along)} m`).toBeGreaterThan(80);
    }
    expect(closestPointOnPolyline(wells.pos, RUN.points).distance).toBeGreaterThan(110);
    expect(edgeClearance(RUN, wells.pos)).toBeLessThan(-80);
    // The fall line under the Toe is still standing timber: nothing was cut there.
    for (const p of stray.slice(2)) expect(openSnow(p), JSON.stringify(p)).toBe(false);
  });

  test('nobody packs it: under the trees it is the deep snow that fell, and the trails beside it are as they were', () => {
    const cond = conditionsOf(createScenario(DEFAULT_SEED), 20);
    for (const { along, p } of every(25)) {
      if (along < gateAlong + 40 || along > footAlong - 60) continue;
      expect(baseSurface(p, cond), `${Math.round(along)} m`).toBe('deep');
    }
    const tower = EDGES.find((e) => e.id === 'tower-trail') as RouteEdge;
    expect(baseSurface(pointAlong(tower.points, tower.length / 2), cond)).toBe('tracked');
  });
});
