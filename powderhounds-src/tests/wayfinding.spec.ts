import { describe, expect, test } from 'vitest';
import { AID_UNLOAD } from '../src/sim/evacuation';
import { closestPointOnPolyline, closestPointOnSegment, dist, pointAlong, pointInPolygon } from '../src/sim/geometry';
import { MissionSim } from '../src/sim/mission';
import { EDGES, LIFT, LIFT_HALF_WIDTH, NODES, PLAY_BOUNDS, ROCKS, RUN_HALF_WIDTH, ZONES, edgeAllows, inBuilding } from '../src/sim/resort';
import { findRoute } from '../src/sim/routes';
import { DEFAULT_SEED } from '../src/sim/scenario';
import { buildScenery } from '../src/sim/scenery';
import type { RouteClosure } from '../src/sim/wayfinding';
import {
  SIGN,
  SIGN_CLEARING,
  SIGN_DESTINATIONS,
  SIGN_MACHINE_ROOM,
  SIGN_SETBACK,
  aidBayTarget,
  bearingOf,
  bladeBase,
  bladeStatus,
  cardinal,
  closedZones,
  distanceText,
  driverNav,
  driverTarget,
  navigate,
  nodeTarget,
  postHeight,
  relativeBearing,
  routeClosures,
  signClearing,
  signpostAt,
  signposts,
} from '../src/sim/wayfinding';
import { METRES_PER_UNIT } from '../src/sim/units';

const edge = (id: string) => EDGES.find((e) => e.id === id)!;
const shut = (id: string): RouteClosure => {
  const e = edge(id);
  return { edgeId: id, trail: e.name, reason: 'debris', zoneId: 'north-bowl', text: `${e.name} buried`, at: e.points[0] };
};

describe('compass', () => {
  test('bearings run clockwise from north, with north up the map', () => {
    expect(bearingOf({ x: 0, y: -1 })).toBeCloseTo(0);
    expect(bearingOf({ x: 1, y: 0 })).toBeCloseTo(90);
    expect(bearingOf({ x: 0, y: 1 })).toBeCloseTo(180);
    expect(bearingOf({ x: -1, y: 0 })).toBeCloseTo(270);
    expect(bearingOf({ x: 0, y: 0 })).toBe(0);
    expect(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].map((_, i) => cardinal(i * 45))).toEqual(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']);
    expect(cardinal(359)).toBe('N');
    expect(cardinal(-45)).toBe('NW');
  });

  test('a relative bearing is the shorter turn, positive to the right', () => {
    expect(relativeBearing(350, 10)).toBeCloseTo(20);
    expect(relativeBearing(10, 350)).toBeCloseTo(-20);
    expect(relativeBearing(0, 90)).toBeCloseTo(90);
    expect(Math.abs(relativeBearing(0, 180))).toBeCloseTo(180);
  });

  test('distances read as a sign gives them', () => {
    // Given in world units, read in metres (see units.ts).
    const u = (m: number): number => m / METRES_PER_UNIT;
    expect(distanceText(u(4))).toBe('10 m');
    expect(distanceText(u(344))).toBe('340 m');
    expect(distanceText(u(994))).toBe('990 m');
    expect(distanceText(u(1040))).toBe('1.0 km');
    expect(distanceText(u(3841))).toBe('3.8 km');
    expect(distanceText(1720)).toBe('340 m');
  });
});

describe('posted signs', () => {
  const posts = signposts();

  test('there is a sign at every junction where a driver chooses, and at none of the bends', () => {
    expect(posts.length).toBeGreaterThanOrEqual(8);
    for (const node of Object.keys(NODES) as (keyof typeof NODES)[]) {
      const here = EDGES.filter((e) => e.a === node || e.b === node);
      const chooses = here.length >= 3 || (here.length === 2 && here[0].name !== here[1].name);
      expect(!!signpostAt(node), node).toBe(chooses);
    }
    expect(new Set(posts.map((p) => p.id)).size).toBe(posts.length);
    expect(signposts()).toBe(posts);
  });

  test('every post stands on open ground, off every lane, clear of everything already there', () => {
    const props = buildScenery();
    for (const post of posts) {
      const p = post.pos;
      expect(Number.isInteger(p.x) && Number.isInteger(p.y), post.id).toBe(true);
      expect(p.x > PLAY_BOUNDS.minX && p.x < PLAY_BOUNDS.maxX && p.y > PLAY_BOUNDS.minY && p.y < PLAY_BOUNDS.maxY, post.id).toBe(true);
      for (const e of EDGES) expect(closestPointOnPolyline(p, e.points).distance - RUN_HALF_WIDTH[e.kind], `${post.id} / ${e.id}`).toBeGreaterThanOrEqual(SIGN_SETBACK);
      expect(dist(p, closestPointOnSegment(p, LIFT.base, LIFT.top)) - LIFT_HALF_WIDTH, post.id).toBeGreaterThanOrEqual(SIGN_SETBACK);
      expect(ROCKS.some((rock) => pointInPolygon(p, rock.polygon)), post.id).toBe(false);
      expect(inBuilding(p, 30), post.id).toBe(false);
      for (const prop of props) expect(dist(prop.pos, p), post.id).toBeGreaterThanOrEqual(30);
      // Near enough its junction to be read as that junction's sign.
      expect(dist(p, NODES[post.node]), post.id).toBeLessThan(330);
    }
  });

  test('no post or board reaches over a road the snowcat drives', () => {
    const roads = EDGES.filter((e) => edgeAllows(e, 'snowcat'));
    const gap = (p: { x: number; y: number }) => Math.min(...roads.map((e) => closestPointOnPolyline(p, e.points).distance));
    for (const post of posts) {
      expect(gap(post.pos), post.id).toBeGreaterThanOrEqual(SIGN_MACHINE_ROOM);
      for (const blade of post.blades) {
        const tip = { x: post.pos.x + blade.dir.x * SIGN.blade.length, y: post.pos.y + blade.dir.y * SIGN.blade.length };
        const mid = { x: (post.pos.x + tip.x) / 2, y: (post.pos.y + tip.y) / 2 };
        expect(gap(tip), `${post.id} / ${blade.edgeId}`).toBeGreaterThanOrEqual(SIGN_MACHINE_ROOM);
        expect(gap(mid), `${post.id} / ${blade.edgeId}`).toBeGreaterThan(SIGN_MACHINE_ROOM - 12);
      }
    }
  });

  test('a board for every trail that leaves the junction, pointing the way the trail runs', () => {
    for (const post of posts) {
      const here = EDGES.filter((e) => e.a === post.node || e.b === post.node);
      expect(post.blades.map((b) => b.edgeId).sort()).toEqual(here.map((e) => e.id).sort());
      expect(post.blades.map((b) => b.tier)).toEqual(post.blades.map((_, i) => i));
      for (const blade of post.blades) {
        const e = edge(blade.edgeId);
        const pts = e.a === post.node ? e.points : [...e.points].reverse();
        // The board points into the half-plane the trail leaves by, and its bearing is that direction's.
        const out = { x: pts[1].x - pts[0].x, y: pts[1].y - pts[0].y };
        expect(Math.hypot(blade.dir.x, blade.dir.y)).toBeCloseTo(1, 6);
        expect(blade.dir.x * out.x + blade.dir.y * out.y, `${post.id} / ${blade.edgeId}`).toBeGreaterThan(0);
        expect(blade.bearing).toBeCloseTo(bearingOf(blade.dir), 6);
        expect(blade.trail).toBe(e.name);
        expect(blade.kind).toBe(e.kind);
        expect(blade.snowcat).toBe(edgeAllows(e, 'snowcat'));
        expect(blade.zoneId).toBe(e.zoneId ?? null);
        expect(blade.next.node).toBe(e.a === post.node ? e.b : e.a);
        expect(blade.next.distance).toBeCloseTo(e.length, 3);
      }
    }
  });

  test('a board names the places its trail is the way to, nearest first, with the distance by road', () => {
    for (const post of posts) {
      for (const blade of post.blades) {
        expect(blade.to.length).toBeGreaterThan(0);
        expect(blade.to.length).toBeLessThanOrEqual(3);
        expect(blade.to.map((d) => d.distance)).toEqual([...blade.to.map((d) => d.distance)].sort((a, b) => a - b));
        for (const place of blade.to) {
          // A trail no machine uses, or one that leads nowhere on the list, names the junction at its far end.
          if (blade.kind === 'trail' || (place.node === blade.next.node && !SIGN_DESTINATIONS.includes(place.node))) {
            expect(place).toEqual(blade.next);
            continue;
          }
          expect(SIGN_DESTINATIONS, `${post.id} / ${blade.edgeId}`).toContain(place.node);
          const mode = blade.snowcat ? 'snowcat' : 'snowmobile';
          const route = findRoute(post.node, place.node, mode)!;
          expect(route.edges[0]).toBe(blade.edgeId);
          expect(place.distance).toBeCloseTo(route.length, 3);
        }
      }
    }
    // From Base Lodge the snowcat's way up to the Bowl Bench is Homeward, and the board says so.
    const plaza = signpostAt('plaza')!;
    const up = plaza.blades.find((b) => b.edgeId === findRoute('plaza', 'bowl-bench', 'snowcat')!.edges[0])!;
    expect(up.trail).toBe('Homeward');
    expect(up.snowcat).toBe(true);
    const fork = signpostAt('homeward-low')!;
    expect(fork.blades.find((b) => b.to.some((d) => d.node === 'aid' && b.snowcat))!.edgeId).toBe(AID_UNLOAD.road);
  });

  test('the timber that is only scenery leaves a gap round each sign and between it and its junction', () => {
    for (const post of posts) {
      expect(signClearing(post.pos), post.id).toBe(true);
      const node = NODES[post.node];
      expect(signClearing({ x: (post.pos.x + node.x) / 2, y: (post.pos.y + node.y) / 2 }), post.id).toBe(true);
      for (const blade of post.blades) {
        const tip = { x: post.pos.x + blade.dir.x * SIGN.blade.length, y: post.pos.y + blade.dir.y * SIGN.blade.length };
        expect(signClearing(tip), `${post.id} / ${blade.edgeId}`).toBe(true);
        expect(signClearing({ x: tip.x - blade.dir.y * (SIGN_CLEARING.boards - 2), y: tip.y + blade.dir.x * (SIGN_CLEARING.boards - 2) })).toBe(true);
      }
    }
    // Nowhere near a sign nothing is cleared.
    expect(signClearing({ x: 2900, y: 3000 })).toBe(false);
    expect(signClearing({ x: 300, y: 4300 })).toBe(false);
  });

  test('boards stack clear of the snow and of each other', () => {
    expect(bladeBase(3, 4)).toBe(SIGN.clearance);
    expect(bladeBase(0, 4)).toBe(SIGN.clearance + 3 * (SIGN.blade.height + SIGN.blade.gap));
    expect(postHeight(1)).toBe(SIGN.clearance + SIGN.blade.height + SIGN.finial);
    expect(postHeight(5)).toBeGreaterThan(bladeBase(0, 5) + SIGN.blade.height);
  });
});

describe('closures', () => {
  test('a trail through a managed zone is shut while the zone is closed or waiting on a recheck', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    const s = sim.state;
    for (const id of Object.keys(s.zones) as (keyof typeof s.zones)[]) s.zones[id].status = 'open';
    s.debris = [];
    expect(routeClosures(s)).toEqual([]);
    expect(closedZones(s)).toEqual([]);

    s.zones['north-bowl'].status = 'closed';
    const closures = routeClosures(s);
    expect(closures.map((c) => c.edgeId)).toEqual(['bowl-traverse']);
    expect(closures[0]).toMatchObject({ trail: 'Bowl Traverse', reason: 'zone', zoneId: 'north-bowl', text: `Bowl Traverse closed: ${ZONES['north-bowl'].name}` });
    expect(closestPointOnPolyline(closures[0].at, edge('bowl-traverse').points).distance).toBeLessThan(1);
    expect(closedZones(s)).toEqual(['north-bowl']);

    s.zones['north-bowl'].status = 'open';
    s.zones['spruce-glades'].status = 'needs-recheck';
    expect(routeClosures(s).map((c) => c.edgeId)).toEqual(['cache-cutoff']);
    expect(closedZones(s)).toEqual(['spruce-glades']);

    // The mission's own rule decides when it is to hand.
    expect(routeClosures(s, () => false)).toEqual([]);
    expect(routeClosures(s, (id) => sim.isRestricted(id)).map((c) => c.edgeId)).toContain('cache-cutoff');
  });

  test('dense debris across a road buries it; a thin runout does not', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    const s = sim.state;
    for (const id of Object.keys(s.zones) as (keyof typeof s.zones)[]) s.zones[id].status = 'open';
    const road = edge('high-traverse-west');
    const at = road.points[Math.floor(road.points.length / 2)];
    const polygon = [{ x: at.x - 60, y: at.y - 60 }, { x: at.x + 60, y: at.y - 60 }, { x: at.x + 60, y: at.y + 60 }, { x: at.x - 60, y: at.y + 60 }];
    s.debris = [{ zoneId: 'north-bowl', kind: 'natural', polygon, coverage: 0.3 }] as unknown as typeof s.debris;
    expect(routeClosures(s)).toEqual([]);
    s.debris = [{ zoneId: 'north-bowl', kind: 'natural', polygon, coverage: 0.8 }] as unknown as typeof s.debris;
    const closures = routeClosures(s);
    expect(closures.map((c) => c.edgeId)).toContain('high-traverse-west');
    const buried = closures.find((c) => c.edgeId === 'high-traverse-west')!;
    expect(buried.reason).toBe('debris');
    expect(buried.text).toContain('buried');
    expect(pointInPolygon(buried.at, polygon)).toBe(true);
  });

  test('a board reads closed, not for the snowcat, or open', () => {
    const gate = signpostAt('bowl-gate')!;
    const traverse = gate.blades.find((b) => b.edgeId === 'bowl-traverse')!;
    const road = gate.blades.find((b) => b.edgeId === 'high-traverse-west')!;
    expect(bladeStatus(road, [])).toBe('open');
    expect(bladeStatus(traverse, [])).toBe('no-snowcat');
    expect(bladeStatus(traverse, [], 'snowmobile')).toBe('open');
    expect(bladeStatus(traverse, [shut('bowl-traverse')])).toBe('closed');
    expect(bladeStatus(road, [shut('high-traverse-west')])).toBe('closed');
  });
});

describe('navigation', () => {
  const lodge = pointAlong(edge('base-flats-hut').points, 60);

  test('from the lodge to the Bowl Bench: the road, the next junction, the distance and the heading', () => {
    const nav = navigate({ pos: lodge, facing: { x: 0, y: -1 }, mode: 'snowcat', target: nodeTarget('bowl-bench') });
    expect(nav.reachable).toBe(true);
    expect(nav.reason).toBeNull();
    expect(nav.nodes).toEqual(['plaza', 'homeward-low', 'junction', 'spruce-gap', 'cache', 'bowl-gate', 'bowl-bench']);
    expect(nav.edges.every((id) => edgeAllows(edge(id), 'snowcat'))).toBe(true);
    expect(nav.on).toEqual({ edgeId: 'base-flats-hut', trail: 'Base Flats' });
    // The line on the map starts under the machine and ends at the target, and its length is the distance left.
    expect(dist(nav.path[0], lodge)).toBeLessThan(nav.offRoute + 1);
    expect(dist(nav.path[nav.path.length - 1], NODES['bowl-bench'])).toBeLessThan(1);
    let length = 0;
    for (let i = 1; i < nav.path.length; i++) length += dist(nav.path[i - 1], nav.path[i]);
    expect(length).toBeCloseTo(nav.remaining, 3);
    expect(nav.remaining).toBeGreaterThan(3500);
    expect(nav.remaining).toBeLessThan(4200);
    expect(nav.beyond).toBeCloseTo(0, 3);

    expect(nav.next).toMatchObject({ node: 'plaza', name: 'Base Lodge', turn: 'sharp-left', onto: 'Homeward', ontoEdge: 'homeward-base', signpost: 'sign-plaza', text: 'Sharp left onto Homeward' });
    expect(nav.next!.distance).toBeCloseTo(dist(nav.path[0], NODES.plaza), 0);
    expect(nav.next!.angle).toBeLessThan(-60);

    expect(nav.heading).toEqual({ degrees: 0, cardinal: 'N' });
    expect(nav.bearing.cardinal).toBe('NE');
    expect(nav.relative).toBeCloseTo(relativeBearing(nav.heading.degrees, nav.bearing.degrees), 0);
    expect(nav.reversed).toBe(false);
    expect(nav.detour).toBe(false);
    expect(nav.closures).toEqual([]);
  });

  test('the readout follows the machine: nearer, the next junction changes, and facing away says turn round', () => {
    const target = nodeTarget('bowl-bench');
    const first = navigate({ pos: lodge, facing: { x: -1, y: 0 }, mode: 'snowcat', target });
    const road = edge('homeward-mid');
    const along = road.points[Math.floor(road.points.length / 2)];
    const later = navigate({ pos: along, facing: { x: 0, y: -1 }, mode: 'snowcat', target });
    expect(later.remaining).toBeLessThan(first.remaining);
    expect(later.on?.edgeId).toBe('homeward-mid');
    expect(later.nodes[0]).not.toBe('plaza');
    expect(later.next!.node).not.toBe('plaza');
    expect(later.next!.distance).toBeLessThanOrEqual(later.remaining + 1e-6);

    const away = navigate({ pos: along, facing: { x: 0, y: 1 }, mode: 'snowcat', target });
    expect(Math.abs(away.relative)).toBeGreaterThan(120);
    expect(away.reversed).toBe(true);
    expect(later.reversed).toBe(false);
  });

  test('arriving: the last call is the destination itself', () => {
    const road = edge('high-traverse-west');
    const near = road.points[road.points.length - 2];
    const nav = navigate({ pos: near, facing: { x: -1, y: 0 }, mode: 'snowcat', target: nodeTarget('bowl-bench') });
    expect(nav.reachable).toBe(true);
    expect(nav.next).toMatchObject({ turn: 'arrive', onto: null, ontoEdge: null, text: 'Arrive at Bowl Bench' });
    expect(nav.next!.distance).toBeCloseTo(nav.remaining, 3);
  });

  test('a target off the road is driven to the nearest point of the road, and the rest is given as beyond', () => {
    const road = edge('homeward-mid');
    const on = road.points[Math.floor(road.points.length / 2)];
    const target = { name: 'Marked point', pos: { x: on.x + 200, y: on.y } };
    const nav = navigate({ pos: lodge, facing: { x: 0, y: -1 }, mode: 'snowcat', target });
    expect(nav.reachable).toBe(true);
    expect(nav.beyond).toBeGreaterThan(60);
    expect(nav.beyond).toBeLessThanOrEqual(201);
    expect(dist(nav.path[nav.path.length - 1], target.pos)).toBeCloseTo(nav.beyond, 3);
  });

  test('a shut road is driven round, and the readout says which closure forced it', () => {
    const target = nodeTarget('bowl-bench');
    const open = navigate({ pos: lodge, facing: { x: 0, y: -1 }, mode: 'snowcat', target });
    const nav = navigate({ pos: lodge, facing: { x: 0, y: -1 }, mode: 'snowcat', target, closures: [shut('homeward-mid'), shut('bowl-traverse')] });
    expect(nav.reachable).toBe(true);
    expect(nav.edges).not.toContain('homeward-mid');
    expect(nav.remaining).toBeGreaterThan(open.remaining);
    expect(nav.detour).toBe(true);
    expect(nav.closures.find((c) => c.edgeId === 'homeward-mid')!.detour).toBe(true);
    // The readout lists what is shut to this vehicle: a trail the snowcat could never have driven is not its concern.
    expect(nav.closures.map((c) => c.edgeId)).toEqual(['homeward-mid']);
    // A road that is shut but was never on the way is listed without being blamed for anything.
    const aside = navigate({ pos: lodge, facing: { x: 0, y: -1 }, mode: 'snowcat', target, closures: [shut('cache-road-lower')] });
    expect(aside.edges).toEqual(open.edges);
    expect(aside.detour).toBe(false);
    expect(aside.closures.map((c) => [c.edgeId, c.detour])).toEqual([['cache-road-lower', false]]);
  });

  test('with the only road shut there is no way, and the reason names the closure', () => {
    const nav = navigate({ pos: lodge, facing: { x: 0, y: -1 }, mode: 'snowcat', target: nodeTarget('bowl-bench'), closures: [shut('high-traverse-east')] });
    expect(nav.reachable).toBe(false);
    expect(nav.reason).toContain('Bowl Bench');
    expect(nav.reason).toContain('High Traverse');
    expect(nav.path).toEqual([]);
    expect(nav.next).toBeNull();
    expect(nav.heading.cardinal).toBe('N');
  });

  test('the snowcat is never sent down a trail it cannot drive', () => {
    for (const node of ['hut', 'aid', 'cache', 'summit', 'bowl-bench'] as const) {
      const nav = navigate({ pos: lodge, facing: { x: 1, y: 0 }, mode: 'snowcat', target: nodeTarget(node) });
      expect(nav.reachable, node).toBe(true);
      for (const id of nav.edges) expect(edgeAllows(edge(id), 'snowcat'), `${node} / ${id}`).toBe(true);
    }
    // A snowmobile may take the cutoff the snowcat may not.
    const sled = navigate({ pos: NODES.junction, facing: { x: 1, y: 0 }, mode: 'snowmobile', target: nodeTarget('cache') });
    const cat = navigate({ pos: NODES.junction, facing: { x: 1, y: 0 }, mode: 'snowcat', target: nodeTarget('cache') });
    expect(sled.remaining).toBeLessThanOrEqual(cat.remaining + 1e-6);
  });

  test('closed terrain beside the road is named', () => {
    const nav = navigate({ pos: NODES.cache, facing: { x: -1, y: 0 }, mode: 'snowcat', target: nodeTarget('bowl-bench'), closedZones: ['north-bowl', 'spruce-glades', 'kestrel-chutes'] });
    expect(nav.reachable).toBe(true);
    for (const id of nav.skirting) expect(['north-bowl', 'spruce-glades', 'kestrel-chutes']).toContain(id);
    expect(navigate({ pos: NODES.cache, facing: { x: -1, y: 0 }, mode: 'snowcat', target: nodeTarget('bowl-bench') }).skirting).toEqual([]);
  });
});

describe('the driver', () => {
  const driving = () => {
    const sim = new MissionSim(DEFAULT_SEED);
    const s = sim.state;
    s.player.mode = 'snowcat';
    s.cat.pos = { x: 1620, y: 4290 };
    s.cat.facing = { x: 0, y: -1 };
    s.player.pos = { ...s.cat.pos };
    s.waypoint = null;
    return { sim, s };
  };

  test('nobody at the controls: no target and no readout', () => {
    const { s } = driving();
    s.player.mode = 'foot';
    expect(driverTarget(s)).toBeNull();
    expect(driverNav(s)).toBeNull();
  });

  test('the target is the patient’s delivery, else the waypoint, else the pickup while someone waits', () => {
    const { s } = driving();
    s.patient = null;
    expect(driverTarget(s)).toBeNull();
    expect(driverNav(s)).toBeNull();

    s.waypoint = { pos: { ...NODES.cache }, label: 'Timberline Cache', landmarkId: 'timberline-cache' } as unknown as typeof s.waypoint;
    expect(driverTarget(s)).toMatchObject({ name: 'Timberline Cache', node: 'cache' });
    expect(driverNav(s)!.target.name).toBe('Timberline Cache');

    s.phase = 'evacuation';
    s.patient = { carrier: 'sled', pos: { ...NODES['bowl-bench'] } } as unknown as typeof s.patient;
    s.waypoint = null;
    expect(driverTarget(s)).toMatchObject({ node: 'bowl-bench' });
    expect(driverTarget(s, 'cache')).toMatchObject({ node: 'cache' });

    s.patient = { carrier: 'snowcat', pos: { ...s.cat.pos } } as unknown as typeof s.patient;
    s.waypoint = { pos: { ...NODES.summit }, label: 'Summit Station', landmarkId: null } as unknown as typeof s.waypoint;
    // The patient goes to the Aid Station's unloading bay: a point on the approach road, short of the `aid` node.
    s.cat.pos = pointAlong(edge(AID_UNLOAD.road).points, AID_UNLOAD.along + 60);
    expect(driverTarget(s)).toEqual({ name: 'Base Aid Station', pos: AID_UNLOAD.center, node: null });
    expect(driverTarget(s)).toEqual(aidBayTarget());
    const nav = driverNav(s)!;
    expect(nav.mode).toBe('snowcat');
    expect(nav.target.node).toBeNull();
    expect(nav.reachable).toBe(true);
    // The marked road ends in the bay, on the road: nothing is left to drive beyond the end of it.
    expect(dist(nav.path[nav.path.length - 1], AID_UNLOAD.center)).toBeLessThan(1e-6);
    expect(nav.beyond).toBeLessThan(1e-6);
    expect(nav.edges[nav.edges.length - 1]).toBe(AID_UNLOAD.road);
    expect(nav.nodes).not.toContain('aid');
    expect(dist(nav.path[nav.path.length - 1], NODES.aid)).toBeGreaterThan(300);
    // It stands a little way down the approach here, beyond the bay: the road turns back up it, never on towards the door.
    const start = Math.min(dist(nav.path[0], NODES.aid), dist(nav.path[1], NODES.aid));
    expect(nav.path.every((p) => dist(p, NODES.aid) >= start - 1e-6)).toBe(true);
    const whole = navigate({ pos: s.cat.pos, facing: s.cat.facing, mode: 'snowcat', target: nodeTarget('aid'), closures: [], closedZones: [] });
    expect(nav.remaining).toBeCloseTo(AID_UNLOAD.setback - whole.remaining, 3);
    // Coming down Homeward, the bay is that much short of the door.
    s.cat.pos = pointAlong(edge('homeward-mid').points, edge('homeward-mid').length - 120);
    const above = driverNav(s)!;
    const toDoor = navigate({ pos: s.cat.pos, facing: s.cat.facing, mode: 'snowcat', target: nodeTarget('aid'), closures: [], closedZones: [] });
    expect(dist(above.path[above.path.length - 1], AID_UNLOAD.center)).toBeLessThan(1e-6);
    expect(above.remaining).toBeCloseTo(toDoor.remaining - AID_UNLOAD.setback, 3);
    expect(above.path.every((p) => dist(p, NODES.aid) > 300)).toBe(true);
    // Both arms guide all the way to the bay through the signed fork.
    expect(above.beyond).toBeLessThan(1e-6);
    expect(above.edges[above.edges.length - 1]).toBe(AID_UNLOAD.road);
    expect(above.path).toContainEqual(NODES['homeward-low']);
    s.cat.pos = { x: 1290, y: 4352 };
    const fromHut = driverNav(s)!;
    expect(dist(fromHut.path[fromHut.path.length - 1], AID_UNLOAD.center)).toBeLessThan(1e-6);
    expect(fromHut.beyond).toBeLessThan(1e-6);
    expect(fromHut.edges[fromHut.edges.length - 1]).toBe(AID_UNLOAD.road);
    expect(fromHut.path).toContainEqual(NODES['homeward-low']);
    // Standing in the bay the readout says it has arrived there, not that the Aid Station is still ahead.
    s.cat.pos = { ...AID_UNLOAD.center };
    const there = driverNav(s)!;
    expect(there.reachable).toBe(true);
    expect(there.remaining).toBeLessThan(1);
    expect(there.next).toMatchObject({ node: null, name: 'Base Aid Station' });

    s.patient = { carrier: 'delivered', pos: { ...NODES.aid } } as unknown as typeof s.patient;
    s.waypoint = null;
    expect(driverTarget(s)).toBeNull();
  });

  test('the readout carries the shift’s closures', () => {
    const { sim, s } = driving();
    for (const id of Object.keys(s.zones) as (keyof typeof s.zones)[]) s.zones[id].status = 'open';
    s.debris = [];
    s.zones['north-bowl'].status = 'closed';
    // A closed bowl shuts the Bowl Traverse, which is no road of the snowcat's: the drive is unchanged, and the bowl is named beside it.
    const nav = driverNav(s, undefined, nodeTarget('bowl-bench'))!;
    expect(nav.reachable).toBe(true);
    expect(nav.closures).toEqual([]);
    expect(nav.detour).toBe(false);
    expect(nav.skirting).toContain('north-bowl');
    expect(driverNav(s, (id) => sim.isRestricted(id), nodeTarget('bowl-bench'))!.skirting).toContain('north-bowl');

    // Debris across the High Traverse shuts the last of the road: the snowcat is taken as far as the road is open.
    const road = edge('high-traverse-west');
    const at = road.points[Math.floor(road.points.length / 2)];
    s.debris = [{ zoneId: 'north-bowl', kind: 'natural', coverage: 0.9, polygon: [{ x: at.x - 60, y: at.y - 60 }, { x: at.x + 60, y: at.y - 60 }, { x: at.x + 60, y: at.y + 60 }, { x: at.x - 60, y: at.y + 60 }] }] as unknown as typeof s.debris;
    const blocked = driverNav(s, undefined, nodeTarget('bowl-bench'))!;
    expect(blocked.reachable).toBe(true);
    expect(blocked.edges).not.toContain('high-traverse-west');
    expect(blocked.closures.map((c) => [c.edgeId, c.detour])).toContainEqual(['high-traverse-west', true]);
    expect(blocked.closures[0].text).toContain('High Traverse buried');
    expect(blocked.detour).toBe(true);
    expect(blocked.beyond).toBeGreaterThan(250);
    expect(dist(blocked.path[blocked.path.length - 1], NODES['bowl-gate'])).toBeLessThan(1);
  });
});
