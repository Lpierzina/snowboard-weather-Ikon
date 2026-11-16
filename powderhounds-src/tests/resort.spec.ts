import { describe, expect, test } from 'vitest';
import { closestPointOnPolyline, dist, pointInPolygon } from '../src/sim/geometry';
import { CAT_BASE_NODE, CAT_STAGED_NODE, catRouteLength } from '../src/sim/evacuation';
import { MissionSim, TUNING } from '../src/sim/mission';
import {
  EDGES,
  ITINERARIES,
  LANDMARKS,
  LIFT,
  LIFT_TOWERS,
  MANAGED_ZONE_IDS,
  MEMORABLE_LANDMARKS,
  NODES,
  ROCKS,
  SPRUCE_LINE,
  WORLD,
  ZONES,
  controlPointOf,
  inBuilding,
  inRock,
  treelineY,
  walkable,
} from '../src/sim/resort';
import type { NodeId } from '../src/sim/resort';
import { findRoute } from '../src/sim/routes';
import { DEFAULT_SEED } from '../src/sim/scenario';

describe('one resort, one set of coordinates', () => {
  test('the five memorable landmarks exist and sit inside the world', () => {
    expect(MEMORABLE_LANDMARKS).toEqual(['base-lodge', 'tower-three', 'spruce-line', 'timberline-cache', 'north-bowl']);
    for (const id of MEMORABLE_LANDMARKS) {
      const l = LANDMARKS[id];
      expect(l.memorable).toBe(true);
      expect(l.pos.x).toBeGreaterThan(0);
      expect(l.pos.x).toBeLessThan(WORLD.width);
      expect(l.pos.y).toBeGreaterThan(0);
      expect(l.pos.y).toBeLessThan(WORLD.height);
    }
  });

  test('Tower Three is the middle tower on the lift line, and the route passes under it', () => {
    const t3 = LIFT_TOWERS.find((t) => t.id === 'tower-three')!;
    expect(t3.number).toBe(3);
    expect(t3.pos).toEqual(LANDMARKS['tower-three'].pos);
    expect(t3.pos.x).toBeCloseTo((LIFT.base.x + LIFT.top.x) / 2, 5);
    expect(t3.pos.y).toBeCloseTo((LIFT.base.y + LIFT.top.y) / 2, 5);
    expect(dist(NODES['tower-three'], t3.pos)).toBeLessThan(90);
  });

  test('Spruce Line is the treeline: its label sits on it and Timberline Cache sits just above it', () => {
    const label = LANDMARKS['spruce-line'].pos;
    expect(Math.abs(label.y - treelineY(label.x))).toBeLessThan(10);
    const cache = LANDMARKS['timberline-cache'].pos;
    expect(cache.y).toBeLessThan(treelineY(cache.x));
    expect(treelineY(cache.x) - cache.y).toBeLessThan(400);
    // The gap in the line is where Homeward passes through.
    const gapStart = SPRUCE_LINE[0][SPRUCE_LINE[0].length - 1].x;
    const gapEnd = SPRUCE_LINE[1][0].x;
    expect(NODES['spruce-gap'].x).toBeGreaterThan(gapStart);
    expect(NODES['spruce-gap'].x).toBeLessThan(gapEnd);
  });

  test('the ride from the hut to North Bowl passes Tower Three, then Spruce Line, then Timberline Cache', () => {
    const route = findRoute('hut', 'bowl-gate', 'snowmobile')!;
    const order = ['tower-three', 'spruce-gap', 'cache', 'bowl-gate'] as NodeId[];
    const indexes = order.map((n) => route.nodes.indexOf(n));
    expect(indexes.every((i) => i >= 0)).toBe(true);
    expect([...indexes].sort((a, b) => a - b)).toEqual(indexes);
  });

  test('zone marks and labels sit inside their own zone', () => {
    for (const id of Object.keys(ZONES) as (keyof typeof ZONES)[]) {
      expect(pointInPolygon(ZONES[id].anchor, ZONES[id].polygon)).toBe(true);
      expect(ZONES[id].anchor).toEqual(LANDMARKS[id].pos);
      for (const p of ZONES[id].debrisPolygon) expect(pointInPolygon(p, ZONES[id].polygon)).toBe(true);
    }
  });

  test('control points are outside the terrain they control', () => {
    for (const id of MANAGED_ZONE_IDS) {
      const cp = controlPointOf(id);
      expect(pointInPolygon(cp.pos, ZONES[id].polygon)).toBe(false);
      expect(walkable(cp.pos)).toBe(true);
    }
  });

  test('route nodes are reachable and never inside rock or a building', () => {
    for (const id of Object.keys(NODES) as NodeId[]) {
      expect(inRock(NODES[id])).toBe(false);
      expect(inBuilding(NODES[id])).toBe(false);
      expect(findRoute('hut', id, 'snowmobile')).not.toBeNull();
    }
    for (const e of EDGES) for (const p of e.points) expect(inRock(p)).toBe(false);
  });

  test('the rock wall leaves exactly two ways onto the debris from the east', () => {
    // A straight walk from Bowl Bench to the middle of the gully hits rock.
    const from = NODES['bowl-bench'];
    const to = { x: 430, y: 1700 };
    let blocked = false;
    for (let t = 0; t <= 1; t += 0.01) {
      if (inRock({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t })) blocked = true;
    }
    expect(blocked).toBe(true);
    expect(ROCKS.length).toBe(2);
    // Rope Gate is reached through North Bowl; Hourglass Toe is not.
    expect(EDGES.find((e) => e.id === 'bowl-traverse')!.zoneId).toBe('north-bowl');
    expect(EDGES.find((e) => e.id === 'toe-trail')!.zoneId).toBeUndefined();
    expect(EDGES.find((e) => e.id === 'bowl-traverse')!.points.some((p) => pointInPolygon(p, ZONES['north-bowl'].polygon))).toBe(true);
    expect(EDGES.find((e) => e.id === 'toe-trail')!.points.some((p) => pointInPolygon(p, ZONES['north-bowl'].polygon))).toBe(false);
  });

  test('roads that do not cross a zone stay a full riding corridor clear of it', () => {
    // A rider may drift this far off a road. Riding a road past closed terrain must never count as entering it.
    for (const edge of EDGES) {
      for (const id of MANAGED_ZONE_IDS) {
        if (edge.zoneId === id) continue;
        const outline = [...ZONES[id].polygon, ZONES[id].polygon[0]];
        let nearest = Infinity;
        for (let i = 1; i < edge.points.length; i++) {
          const a = edge.points[i - 1];
          const b = edge.points[i];
          for (let t = 0; t <= 1; t += 0.02) {
            const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
            expect(pointInPolygon(p, ZONES[id].polygon), `${edge.id} enters ${id}`).toBe(false);
            nearest = Math.min(nearest, closestPointOnPolyline(p, outline).distance);
          }
        }
        expect(nearest, `${edge.id} runs ${Math.round(nearest)} m from ${id}`).toBeGreaterThan(TUNING.snowmobileCorridor + 10);
      }
    }
  });

  test('the snowcat can reach the pickup from both morning spots and the staged one is much closer', () => {
    const fromBase = catRouteLength(CAT_BASE_NODE);
    const fromCache = catRouteLength(CAT_STAGED_NODE);
    expect(fromCache).toBeGreaterThan(500);
    expect(fromBase).toBeGreaterThan(fromCache * 2);
    expect(findRoute('bowl-bench', 'aid', 'snowcat')).not.toBeNull();
    // The snowcat cannot use patrol traverses.
    expect(findRoute('bowl-bench', 'rope-gate', 'snowcat')).toBeNull();
    expect(findRoute('bowl-bench', 'rope-gate', 'snowmobile')).not.toBeNull();
  });

  test('guest itineraries start at the summit and gate decisions happen outside the zone', () => {
    for (const it of ITINERARIES) {
      expect(it.approach[0]).toEqual(NODES.summit);
      if (!it.zoneId) continue;
      const gate = it.approach[it.approach.length - 1];
      expect(pointInPolygon(gate, ZONES[it.zoneId].polygon)).toBe(false);
      expect(it.descent.some((p) => pointInPolygon(p, ZONES[it.zoneId!].polygon))).toBe(true);
      expect(it.bypass.some((p) => pointInPolygon(p, ZONES[it.zoneId!].polygon))).toBe(false);
    }
  });
});

describe('marks and waypoints live in the shared state', () => {
  test('marking North Bowl from the hut survives heading out and points at the same landmark', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    expect(sim.state.phase).toBe('briefing');
    expect(dist(sim.state.player.pos, LANDMARKS['patrol-hut'].pos)).toBeLessThan(160);
    sim.markZone('north-bowl');
    sim.setWaypointToLandmark('north-bowl');
    sim.decideSnowcat(false);
    sim.headOut();
    sim.step(1);
    expect(sim.state.mark).toBe('north-bowl');
    expect(sim.state.waypoint?.landmarkId).toBe('north-bowl');
    expect(sim.state.waypoint?.pos).toEqual(LANDMARKS['north-bowl'].pos);
    expect(pointInPolygon(sim.state.waypoint!.pos, ZONES['north-bowl'].polygon)).toBe(true);
  });
});
