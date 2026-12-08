import { beforeAll, describe, expect, test } from 'vitest';
import { CAMERA_SOLID_PAD } from '../src/game/chase/collision';
import { raiseBuildings, raiseTerminal } from '../src/game/terrain3d/buildings';
import { buildHeightfield, type Heightfield } from '../src/game/terrain3d/heightfield';
import { DAYLIGHT, lightDirection } from '../src/game/terrain3d/light';
import { liftModel } from '../src/game/terrain3d/lift-model';
import { SolidMesh, VERTEX_FLOATS, type CameraSolid } from '../src/game/terrain3d/mesh';
import { convexHull, shadowOutline, type StructureLight, type StructureShadow } from '../src/game/terrain3d/shadows';
import { buildStructures, type Structures } from '../src/game/terrain3d/structures';
import {
  APRON, BUILDING_PLANS, FIGURE, PATH_CLEARANCE, ROUTE_CLEARANCE, SIDE_NORMAL, SILL, STRUCTURE_PLANS, TERMINAL_LANE, TERMINAL_PLANS,
  aidReceiving, buildingPlan, doorCentre, entranceApron, entranceGrade, floorLevel, massRect, sillLevel,
  type BuildingPlan, type Entrance, type Rect,
} from '../src/sim/buildings';
import { EVAC } from '../src/sim/evacuation';
import { dist, pointInPolygon, samplePath, type Vec } from '../src/sim/geometry';
import { LIFTS, LIFT_ACCESS, LIFT_EXITS } from '../src/sim/lifts';
import { OBSTACLE, clearAt } from '../src/sim/obstacles';
import { BUILDINGS, EDGES, LANDMARKS, LIFT, NODES, edgeAllows, inBuilding, walkable } from '../src/sim/resort';
import { findRoute } from '../src/sim/routes';
import { buildScenery } from '../src/sim/scenery';
import { sledSolid } from '../src/sim/snowmobile-ground';
import { terrainHeight } from '../src/sim/terrain-height';

interface Raised {
  vertices: Float32Array;
  shellVertices: number;
  solids: CameraSolid[];
  shadows: StructureShadow[];
  lights: StructureLight[];
}

let field: Heightfield;
let ground: (x: number, y: number) => number;
let built: Structures;
/** The five buildings alone, and each terminal alone, so a test reads one structure's triangles and nothing else's. */
let buildings: Raised;
const terminals: Raised[] = [];
let supports: { h: number; head: number }[];

const raised = (build: (mesh: SolidMesh, shadows: StructureShadow[], lights: StructureLight[]) => void): Raised => {
  const mesh = new SolidMesh();
  const shadows: StructureShadow[] = [];
  const lights: StructureLight[] = [];
  build(mesh, shadows, lights);
  const { vertices, shellVertices } = mesh.finish();
  return { vertices, shellVertices, solids: mesh.cameraSolids, shadows, lights };
};

beforeAll(() => {
  field = buildHeightfield();
  ground = (x, y) => field.sample(x, y);
  built = buildStructures(field, buildScenery());
  buildings = raised((mesh, shadows, lights) => raiseBuildings(mesh, ground, shadows, lights));
  const lift = liftModel(field);
  supports = [lift.supports[0], lift.supports[lift.supports.length - 1]];
  TERMINAL_PLANS.forEach((plan, i) => terminals.push(raised((mesh, shadows, lights) => raiseTerminal(mesh, ground, plan, supports[i], shadows, lights))));
});

const inside = (r: Rect, x: number, y: number, pad = 0): boolean => x >= r.minX - pad && x <= r.maxX + pad && y >= r.minY - pad && y <= r.maxY + pad;
const toRect = (r: Rect, p: Vec): number => Math.hypot(Math.max(r.minX - p.x, 0, p.x - r.maxX), Math.max(r.minY - p.y, 0, p.y - r.maxY));
const inSolid = (solids: readonly CameraSolid[], x: number, y: number, h: number, pad = 0): boolean =>
  solids.some((s) => x > s.x0 - pad && x < s.x1 + pad && y > s.y0 - pad && y < s.y1 + pad && h > s.lo - pad && h < s.hi + pad);
const eachVertex = (vertices: Float32Array, visit: (x: number, y: number, h: number, i: number) => void, count = vertices.length / VERTEX_FLOATS): void => {
  for (let i = 0; i < count; i++) visit(vertices[i * VERTEX_FLOATS], vertices[i * VERTEX_FLOATS + 1], vertices[i * VERTEX_FLOATS + 2], i);
};
const entrances = (): { plan: BuildingPlan; entrance: Entrance }[] => STRUCTURE_PLANS.flatMap((plan) => plan.entrances.map((entrance) => ({ plan, entrance })));
const label = (plan: BuildingPlan, entrance: Entrance): string => `${plan.id} ${entrance.kind} door (${entrance.side})`;
/** Walks a straight line in short steps, as someone on foot would cross it. */
const walk = (from: Vec, to: Vec, visit: (p: Vec) => void): void => {
  const steps = Math.max(1, Math.ceil(dist(from, to) / 4));
  for (let i = 0; i <= steps; i++) visit({ x: from.x + (to.x - from.x) * i / steps, y: from.y + (to.y - from.y) * i / steps });
};

describe('plans stand on the resort the rules already have', () => {
  test('every building is measured from its own landmark and fills the footprint the rules block with', () => {
    expect(BUILDING_PLANS.map((p) => p.id)).toEqual(BUILDINGS.map((b) => b.id));
    for (const plan of BUILDING_PLANS) {
      const id = plan.id as keyof typeof LANDMARKS;
      const box = BUILDINGS.find((b) => b.id === id)!;
      // The very object, not a copy: a plan cannot drift from the landmark.
      expect(plan.anchor, plan.id).toBe(LANDMARKS[id].pos);
      expect(plan.name).toBe(LANDMARKS[id].name);
      const f = plan.footprint as Rect;
      expect(f).toEqual({ minX: plan.anchor.x - box.width / 2, maxX: plan.anchor.x + box.width / 2, minY: plan.anchor.y - box.height / 2, maxY: plan.anchor.y + box.height / 2 });
      let covered = 0;
      for (const mass of plan.masses) {
        const r = massRect(plan, mass);
        // Walls stand inside the footprint with room for the footing that is proud of them.
        expect(r.minX - f.minX, `${plan.id} west`).toBeGreaterThanOrEqual(1.2);
        expect(f.maxX - r.maxX, `${plan.id} east`).toBeGreaterThanOrEqual(1.2);
        expect(r.minY - f.minY, `${plan.id} north`).toBeGreaterThanOrEqual(1.2);
        expect(f.maxY - r.maxY, `${plan.id} south`).toBeGreaterThanOrEqual(1.2);
        covered = Math.max(covered, (r.maxX - r.minX) * (r.maxY - r.minY));
      }
      // And it is a building of that size, not a token in the corner of its lot. The cannon shares its pad with the tube.
      if (plan.id !== 'ridge-cannon') expect(covered / (box.width * box.height), plan.id).toBeGreaterThan(0.3);
      expect(inBuilding(plan.anchor), plan.id).toBe(true);
    }
  });

  test('the lift terminals stand on the ends of the lift itself', () => {
    expect(TERMINAL_PLANS.map((t) => t.id)).toEqual(['lift-base', 'lift-summit']);
    expect(TERMINAL_PLANS[0].anchor).toBe(LIFT.base);
    expect(TERMINAL_PLANS[1].anchor).toBe(LIFT.top);
    for (const t of TERMINAL_PLANS) {
      expect(t.booth.anchor).toBe(t.anchor);
      expect(buildingPlan(t.id)).toBe(t.booth);
    }
  });

  test('every door takes a person standing, with room to spare, and sits within its own wall', () => {
    for (const { plan, entrance } of entrances()) {
      expect(entrance.height, label(plan, entrance)).toBeGreaterThanOrEqual(FIGURE.height + 2);
      expect(entrance.width, label(plan, entrance)).toBeGreaterThanOrEqual(FIGURE.width);
      const mass = plan.masses[entrance.mass];
      expect(entrance.height + 4, label(plan, entrance)).toBeLessThanOrEqual(mass.wall);
      const r = massRect(plan, mass);
      const c = doorCentre(plan, entrance);
      const n = SIDE_NORMAL[entrance.side];
      const [at, lo, hi] = n.x === 0 ? [c.x, r.minX, r.maxX] : [c.y, r.minY, r.maxY];
      expect(at - entrance.width / 2 - lo, label(plan, entrance)).toBeGreaterThanOrEqual(4);
      expect(hi - at - entrance.width / 2, label(plan, entrance)).toBeGreaterThanOrEqual(4);
    }
    // A main or a receiving door is a double door.
    for (const { plan, entrance } of entrances()) {
      if (plan.id === 'base-lodge' || entrance.kind === 'medical') expect(entrance.width, label(plan, entrance)).toBeGreaterThanOrEqual(FIGURE.width * 1.8);
    }
  });
});

describe('what is seen is what blocks', () => {
  test('nothing a person could walk into stands outside a building\'s collision footprint', () => {
    for (const plan of BUILDING_PLANS) {
      const f = plan.footprint as Rect;
      eachVertex(buildings.vertices, (x, y, h) => {
        if (!inside(f, x, y, 40) || inside(f, x, y, 1)) return;
        const over = h - ground(x, y);
        // Outside the footprint there is only the packed apron at snow level, and eaves and canopies overhead.
        expect(over <= 6 || over >= FIGURE.height, `${plan.id} at ${x.toFixed(1)},${y.toFixed(1)} stands ${over.toFixed(1)} over the snow`).toBe(true);
      });
    }
  });

  test('the rules still block exactly the five footprints: no new collision was added for booths or terminals', () => {
    for (const t of TERMINAL_PLANS) {
      const r = massRect(t.booth, t.booth.masses[0]);
      expect(inBuilding({ x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 }), t.id).toBe(false);
      expect(inBuilding(t.anchor), t.id).toBe(false);
    }
    expect(BUILDINGS).toHaveLength(5);
  });

  test('the follow camera is kept out of every mass, and is free to stand at every door', () => {
    for (const plan of STRUCTURE_PLANS) {
      const solids = plan.footprint ? buildings.solids : terminals[TERMINAL_PLANS.findIndex((t) => t.booth === plan)].solids;
      const floor = floorLevel(plan, ground);
      for (const mass of plan.masses) {
        const r = massRect(plan, mass);
        const cx = (r.minX + r.maxX) / 2, cy = (r.minY + r.maxY) / 2;
        for (const h of [floor + 4, floor + mass.wall / 2, floor + mass.wall - 2, floor + mass.wall + mass.rise * 0.4]) {
          expect(inSolid(solids, cx, cy, h), `${plan.id} centre at ${h.toFixed(0)}`).toBe(true);
        }
        for (const [x, y] of [[r.minX + 3, r.minY + 3], [r.maxX - 3, r.minY + 3], [r.minX + 3, r.maxY - 3], [r.maxX - 3, r.maxY - 3]]) {
          expect(inSolid(solids, x, y, floor + mass.wall / 2), `${plan.id} corner`).toBe(true);
        }
      }
      for (const entrance of plan.entrances) {
        const a = entranceApron(plan, entrance);
        for (const h of [2, FIGURE.height / 2, FIGURE.height]) expect(inSolid(solids, a.x, a.y, ground(a.x, a.y) + h), label(plan, entrance)).toBe(false);
      }
    }
  });
});

describe('accessible entrances', () => {
  test('every threshold is level with the snow outside it: a ramp of packed snow, never a step', () => {
    for (const { plan, entrance } of entrances()) {
      const sill = sillLevel(plan, entrance, ground);
      const grade = entranceGrade(plan, entrance, ground);
      expect(sill - grade, label(plan, entrance)).toBeCloseTo(SILL, 6);
      const c = doorCentre(plan, entrance);
      // The rules stand a person on their own height for the mountain. At a door it agrees with what is drawn.
      expect(Math.abs(terrainHeight(c.x, c.y) - grade), label(plan, entrance)).toBeLessThan(4);
    }
    for (const plan of STRUCTURE_PLANS) expect(floorLevel(plan, ground)).toBeCloseTo(sillLevel(plan, plan.entrances[0], ground), 6);
  });

  test('the apron in front of every door is open snow someone can stand on', () => {
    for (const { plan, entrance } of entrances()) {
      const a = entranceApron(plan, entrance);
      expect(walkable(a), label(plan, entrance)).toBe(true);
      expect(inBuilding(a, 4), label(plan, entrance)).toBe(false);
      expect(clearAt(a, OBSTACLE.rider), label(plan, entrance)).toBe(true);
      // The apron as drawn lies on the snow: its foot is within a hand of the ground the rules walk on.
      expect(Math.abs(ground(a.x, a.y) - terrainHeight(a.x, a.y)), label(plan, entrance)).toBeLessThan(2);
    }
  });

  test('each door that answers to a route node is a short, clear walk from it', () => {
    const served = entrances().filter(({ entrance }) => entrance.node);
    expect(served.map(({ plan, entrance }) => `${plan.id}:${entrance.node}`).sort()).toEqual(['aid-station:aid', 'base-lodge:plaza', 'patrol-hut:hut', 'timberline-cache:cache']);
    for (const { plan, entrance } of served) {
      const node = NODES[entrance.node as keyof typeof NODES];
      const apron = entranceApron(plan, entrance);
      expect(dist(node, apron), label(plan, entrance)).toBeLessThan(170);
      // The door faces the side its node is on.
      const n = SIDE_NORMAL[entrance.side];
      const c = doorCentre(plan, entrance);
      expect((node.x - c.x) * n.x + (node.y - c.y) * n.y, label(plan, entrance)).toBeGreaterThan(0);
      walk(node, apron, (p) => {
        expect(walkable(p), `${label(plan, entrance)} at ${p.x.toFixed(0)},${p.y.toFixed(0)}`).toBe(true);
        expect(clearAt(p, OBSTACLE.rider), `${label(plan, entrance)} at ${p.x.toFixed(0)},${p.y.toFixed(0)}`).toBe(true);
      });
    }
  });

  test('every entrance is lit warm in the shell, so it is found from any distance and at any detail', () => {
    for (const { plan, entrance } of entrances()) {
      const source = plan.footprint ? buildings : terminals[TERMINAL_PLANS.findIndex((t) => t.booth === plan)];
      const c = doorCentre(plan, entrance);
      const n = SIDE_NORMAL[entrance.side];
      const sill = sillLevel(plan, entrance, ground);
      let lit = 0;
      eachVertex(source.vertices, (x, y, h, i) => {
        const along = Math.abs(n.x === 0 ? x - c.x : y - c.y);
        const out = (x - c.x) * n.x + (y - c.y) * n.y;
        if (along > entrance.width / 2 + 12 || out < 0 || out > 6 || h < sill - 0.1 || h > sill + entrance.height + 0.1) return;
        const at = i * VERTEX_FLOATS;
        const [r, g, b, glow] = [source.vertices[at + 6], source.vertices[at + 7], source.vertices[at + 8], source.vertices[at + 9]];
        if (glow >= 0.8 && r > 0.9 && r > g && g > b) lit++;
      }, source.shellVertices);
      expect(lit, label(plan, entrance)).toBeGreaterThanOrEqual(6);
    }
  });

  test('every door spills a pool of light on its apron, brightest at the main and the receiving doors', () => {
    const lights = [...buildings.lights, ...terminals.flatMap((t) => t.lights)];
    expect(lights).toHaveLength(entrances().length);
    expect(built.lights).toHaveLength(entrances().length);
    for (const { plan, entrance } of entrances()) {
      const a = entranceApron(plan, entrance);
      const light = lights.find((l) => Math.hypot(l.x - a.x, l.y - a.y) < 0.01);
      expect(light, label(plan, entrance)).toBeDefined();
      expect(light!.radius).toBeGreaterThan(APRON);
      expect(light!.radius).toBeLessThan(90);
      expect(light!.strength).toBe(entrance.kind === 'main' || entrance.kind === 'medical' ? 1 : 0.6);
    }
  });
});

describe('the medical handoff at the Base Aid Station', () => {
  test('patients are unloaded at the aid node, exactly where the evacuation rules have it', () => {
    const { unload, plan } = aidReceiving();
    expect(unload).toBe(NODES.aid);
    expect(NODES.aid).toEqual({ x: 1880, y: 4392 });
    expect(plan.anchor).toBe(LANDMARKS['aid-station'].pos);
    expect(LANDMARKS['aid-station'].pos).toEqual({ x: 1930, y: 4460 });
    expect(EVAC.deliverRange).toBe(120);
  });

  test('the receiving door squarely faces the unloading point and is a few steps from it', () => {
    const { plan, entrance, unload, door } = aidReceiving();
    expect(entrance.kind).toBe('medical');
    expect(entrance.node).toBe('aid');
    expect(plan.entrances[0]).toBe(entrance);
    expect(entrance.side).toBe('north');
    // The node lies straight out from the doorway, not off to one side of it.
    expect(Math.abs(unload.x - door.x)).toBeLessThan(entrance.width / 2);
    expect(unload.y).toBeLessThan(door.y);
    expect(dist(unload, door)).toBeLessThan(40);
    expect(dist(unload, entranceApron(plan, entrance))).toBeLessThan(APRON);
    // It is the widest door of the station, wide enough for a rescue sled and the two people carrying it.
    expect(entrance.width).toBeGreaterThanOrEqual(Math.max(...plan.entrances.map((e) => e.width)));
    expect(entrance.width).toBeGreaterThanOrEqual(40);
  });

  test('the unloading point and the whole delivery circle\'s approach stay open', () => {
    const { plan, entrance, unload, door } = aidReceiving();
    expect(walkable(unload)).toBe(true);
    expect(clearAt(unload, OBSTACLE.rider)).toBe(true);
    expect(inBuilding(unload, 12)).toBe(false);
    // Nothing of the building reaches the unloading point: not a wall, not the door canopy, not a camera solid.
    const here = ground(unload.x, unload.y);
    for (const h of [1, FIGURE.height / 2, FIGURE.height, FIGURE.height + 30]) expect(inSolid(buildings.solids, unload.x, unload.y, here + h)).toBe(false);
    eachVertex(buildings.vertices, (x, y, h) => {
      if (Math.hypot(x - unload.x, y - unload.y) > 14) return;
      expect(h - ground(x, y), `at ${x.toFixed(1)},${y.toFixed(1)}`).toBeLessThanOrEqual(6);
    });
    // Level ground between the two: the sill is within a step's height of the snow at the node.
    expect(Math.abs(sillLevel(plan, entrance, ground) - here)).toBeLessThan(10);
    // On foot, straight to the doorway: open all the way to the edge of the station's own footprint.
    walk(unload, { x: door.x, y: (plan.footprint as Rect).minY - 1 }, (p) => expect(walkable(p)).toBe(true));
    expect(door.y - (plan.footprint as Rect).minY).toBeLessThan(6);
  });

  test('the snowcat still drives the same route to the aid node, clear of every building', () => {
    for (const from of ['plaza', 'bowl-bench', 'cache'] as const) {
      const route = findRoute(from, 'aid', 'snowcat');
      expect(route, from).not.toBeNull();
      const points = route!.points;
      expect(points[points.length - 1]).toEqual(NODES.aid);
      let last = points[0];
      for (const { pos } of samplePath(points, 6)) {
        expect(inBuilding(pos, 8), `${from} at ${pos.x.toFixed(0)},${pos.y.toFixed(0)}`).toBe(false);
        expect(sledSolid(last, pos)?.kind, `${from} at ${pos.x.toFixed(0)},${pos.y.toFixed(0)}`).not.toBe('building');
        for (const h of [4, 30, 60]) expect(inSolid(buildings.solids, pos.x, pos.y, ground(pos.x, pos.y) + h), `${from} at ${pos.x.toFixed(0)},${pos.y.toFixed(0)}`).toBe(false);
        last = pos;
      }
    }
    // The last leg ends inside the delivery circle with the door in front of it.
    expect(dist(NODES.aid, aidReceiving().door)).toBeLessThan(EVAC.deliverRange);
  });

  test('the station is marked: teal on white, a lit plus on both gables and at eye level by the receiving door', () => {
    const { plan, door } = aidReceiving();
    const r = massRect(plan, plan.masses[0]);
    const floor = floorLevel(plan, ground);
    const eave = floor + plan.masses[0].wall;
    const teal = { north: { gable: 0, eye: 0 }, south: { gable: 0, eye: 0 } };
    eachVertex(buildings.vertices, (x, y, h, i) => {
      if (!inside(r, x, y, 4)) return;
      const at = i * VERTEX_FLOATS;
      const [red, green, blue, glow] = [buildings.vertices[at + 6], buildings.vertices[at + 7], buildings.vertices[at + 8], buildings.vertices[at + 9]];
      if (!(green > red * 1.5 && blue > red * 1.2 && glow > 0.2)) return;
      const side = y < r.minY ? 'north' : y > r.maxY ? 'south' : null;
      if (!side) return;
      if (h > eave) teal[side].gable++;
      else if (h > floor + 30 && h < floor + FIGURE.height + 4 && Math.abs(x - door.x) > 20) teal[side].eye++;
    }, buildings.shellVertices);
    expect(teal.north.gable).toBeGreaterThanOrEqual(12);
    expect(teal.south.gable).toBeGreaterThanOrEqual(12);
    expect(teal.north.eye).toBeGreaterThanOrEqual(12);
  });
});

describe('terrain anchoring', () => {
  test('every wall is footed below the snow all the way round, on a slope as on the flat', () => {
    for (const plan of STRUCTURE_PLANS) {
      const source = plan.footprint ? buildings : terminals[TERMINAL_PLANS.findIndex((t) => t.booth === plan)];
      for (const mass of plan.masses) {
        const r = massRect(plan, mass);
        let foot = Infinity;
        eachVertex(source.vertices, (x, y, h) => { if (inside(r, x, y, 2)) foot = Math.min(foot, h); });
        for (let t = 0; t <= 1; t += 0.05) {
          const x = r.minX + (r.maxX - r.minX) * t, y = r.minY + (r.maxY - r.minY) * t;
          for (const [px, py] of [[x, r.minY], [x, r.maxY], [r.minX, y], [r.maxX, y]]) {
            expect(ground(px, py) - foot, `${plan.id} at ${px.toFixed(0)},${py.toFixed(0)}`).toBeGreaterThan(6);
          }
        }
      }
    }
  });

  test('a building on a slope is dug in on its uphill side, never floated on its downhill one', () => {
    for (const plan of STRUCTURE_PLANS) {
      const floor = floorLevel(plan, ground);
      for (const mass of plan.masses) {
        const r = massRect(plan, mass);
        let low = Infinity;
        for (const x of [r.minX, r.maxX]) for (const y of [r.minY, r.maxY]) low = Math.min(low, ground(x, y));
        // The floor is never more than a low wall above the lowest corner: the footing covers that.
        expect(floor - low, plan.id).toBeLessThan(24);
        // And the eave clears the snow on every side by more than half a person, even where the hill stands highest.
        let high = -Infinity;
        for (const x of [r.minX, r.maxX]) for (const y of [r.minY, r.maxY]) high = Math.max(high, ground(x, y));
        expect(floor + mass.wall - high, plan.id).toBeGreaterThan(FIGURE.height * 0.5);
      }
    }
  });

  test('each terminal leg goes into the snow it stands on, and the canopy clears the cable', () => {
    TERMINAL_PLANS.forEach((plan, i) => {
      const cable = supports[i].h + supports[i].head;
      for (const leg of plan.legs) {
        const lx = plan.anchor.x + leg.x, ly = plan.anchor.y + leg.y;
        let foot = Infinity, top = -Infinity;
        eachVertex(terminals[i].vertices, (x, y, h) => {
          if (Math.abs(x - lx) > 5.01 || Math.abs(y - ly) > 5.01) return;
          foot = Math.min(foot, h);
          top = Math.max(top, h);
        });
        expect(ground(lx, ly) - foot, `${plan.id} leg`).toBeGreaterThan(8);
        expect(top, `${plan.id} leg`).toBeGreaterThanOrEqual(cable + 7 - 0.01);
      }
      const canopy = terminals[i].solids.find((s) => Math.abs(s.x1 - s.x0 - plan.w) < 0.01 && Math.abs(s.y1 - s.y0 - plan.d) < 0.01);
      expect(canopy, plan.id).toBeDefined();
      expect(canopy!.lo).toBeCloseTo(cable + 7, 6);
      expect(canopy!.hi).toBeCloseTo(cable + 26, 6);
      expect((canopy!.x0 + canopy!.x1) / 2).toBeCloseTo(plan.anchor.x, 6);
      expect((canopy!.y0 + canopy!.y1) / 2).toBeCloseTo(plan.anchor.y, 6);
    });
  });
});

describe('lift terminals leave the mountain\'s routes open', () => {
  /** Every way something travels near a terminal: the route network, the tows, and the walks to and from them. */
  const ways = (): { id: string; points: readonly Vec[]; clearance: number }[] => [
    ...EDGES.map((e) => ({ id: e.id, points: e.points, clearance: edgeAllows(e, 'snowcat') ? ROUTE_CLEARANCE : PATH_CLEARANCE })),
    ...Object.values(LIFTS).filter((l) => l.kind === 'tow').map((l) => ({ id: `${l.id} line`, points: l.path, clearance: PATH_CLEARANCE })),
    ...Object.entries(LIFT_EXITS).map(([id, points]) => ({ id: `${id} exit`, points, clearance: PATH_CLEARANCE })),
    ...Object.entries(LIFT_ACCESS).filter(([, points]) => points.length > 1).map(([id, points]) => ({ id: `${id} access`, points, clearance: PATH_CLEARANCE })),
  ];

  test('no leg and no booth wall stands in the lanes under the cable', () => {
    for (const t of TERMINAL_PLANS) {
      for (const leg of t.legs) {
        expect(Math.abs(leg.x) - 8.5, t.id).toBeGreaterThanOrEqual(TERMINAL_LANE);
        expect(Math.abs(leg.x), t.id).toBeLessThanOrEqual(t.w / 2);
        expect(Math.abs(leg.y), t.id).toBeLessThanOrEqual(t.d / 2);
      }
      const r = massRect(t.booth, t.booth.masses[0]);
      expect(Math.min(Math.abs(r.minX - t.anchor.x), Math.abs(r.maxX - t.anchor.x)), t.id).toBeGreaterThanOrEqual(TERMINAL_LANE + 10);
    }
  });

  test('no leg and no booth stands on a route, a tow line, or the walk between the chair and a tow', () => {
    for (const t of TERMINAL_PLANS) {
      const r = massRect(t.booth, t.booth.masses[0]);
      for (const way of ways()) {
        for (const { pos } of samplePath(way.points, 3)) {
          if (dist(pos, t.anchor) > 220) continue;
          expect(toRect(r, pos), `${t.id} booth on ${way.id}`).toBeGreaterThanOrEqual(way.clearance);
          for (const leg of t.legs) {
            expect(Math.hypot(t.anchor.x + leg.x - pos.x, t.anchor.y + leg.y - pos.y) - 8.5, `${t.id} leg on ${way.id}`).toBeGreaterThanOrEqual(way.clearance - 8.5);
          }
        }
      }
      for (const node of ['lift-base', 'summit', 'plaza'] as const) expect(toRect(r, NODES[node]), `${t.id} booth at ${node}`).toBeGreaterThan(40);
    }
  });

  test('under each canopy the ground is clear from the snow to above a rider\'s head, out to the legs', () => {
    TERMINAL_PLANS.forEach((plan, i) => {
      const booth = massRect(plan.booth, plan.booth.masses[0]);
      eachVertex(terminals[i].vertices, (x, y, h) => {
        if (Math.abs(x - plan.anchor.x) > plan.w / 2 || Math.abs(y - plan.anchor.y) > plan.d / 2) return;
        if (inside(booth, x, y, 12)) return;
        if (plan.legs.some((leg) => Math.abs(x - plan.anchor.x - leg.x) < 9 && Math.abs(y - plan.anchor.y - leg.y) < 9)) return;
        // Above the support's own ground: where the hill stands higher under the uphill edge, that is the hill's doing.
        expect(h - supports[i].h, `${plan.id} at ${x.toFixed(0)},${y.toFixed(0)}`).toBeGreaterThan(FIGURE.height - 22);
      });
      // Where a rider stands to load and to get off, no camera solid from the snow to head height.
      const g = ground(plan.anchor.x, plan.anchor.y);
      for (const h of [2, FIGURE.height / 2, FIGURE.height]) expect(inSolid(terminals[i].solids, plan.anchor.x, plan.anchor.y, g + h), plan.id).toBe(false);
    });
    for (const node of ['lift-base', 'summit'] as const) {
      const p = NODES[node];
      const solids = [...buildings.solids, ...terminals.flatMap((t) => t.solids)];
      for (const h of [2, FIGURE.height / 2, FIGURE.height]) expect(inSolid(solids, p.x, p.y, ground(p.x, p.y) + h), node).toBe(false);
    }
  });

  test('Summit Station keeps the canopy the follow camera has always been held under', () => {
    const [, summit] = TERMINAL_PLANS;
    expect([summit.w, summit.d]).toEqual([140, 122]);
    const cable = supports[1].h + supports[1].head;
    // Just under the roof, inside the camera's padding, the canopy stops it.
    expect(inSolid(built.cameraSolids, LIFT.top.x, LIFT.top.y, cable + 7 - CAMERA_SOLID_PAD / 2, CAMERA_SOLID_PAD)).toBe(true);
  });
});

describe('the batched mesh', () => {
  test('is finite, flat-shaded with unit normals, and inside the triangle budget', () => {
    const { vertices } = built;
    expect(vertices.length % (VERTEX_FLOATS * 3)).toBe(0);
    expect(vertices.every(Number.isFinite)).toBe(true);
    const triangles = vertices.length / (VERTEX_FLOATS * 3);
    expect(triangles).toBeLessThan(6000);
    for (let i = 0; i < vertices.length; i += VERTEX_FLOATS) {
      expect(Math.hypot(vertices[i + 3], vertices[i + 4], vertices[i + 5])).toBeCloseTo(1, 4);
      for (const c of [6, 7, 8, 9]) {
        expect(vertices[i + c]).toBeGreaterThanOrEqual(0);
        expect(vertices[i + c]).toBeLessThanOrEqual(1);
      }
    }
    // The five buildings, two terminals and two booths together are a small share of the frame.
    const own = (buildings.vertices.length + terminals.reduce((n, t) => n + t.vertices.length, 0)) / (VERTEX_FLOATS * 3);
    expect(own).toBeLessThan(2600);
    expect(own).toBeGreaterThan(900);
  });

  test('walls face outward: the sunlit side of a building is the side toward the sun', () => {
    for (const plan of BUILDING_PLANS) {
      const r = massRect(plan, plan.masses[0]);
      const floor = floorLevel(plan, ground);
      const facing = { north: 0, south: 0, east: 0, west: 0 };
      const v = buildings.vertices;
      for (let i = 0; i < v.length; i += VERTEX_FLOATS * 3) {
        const corner = (k: number): [number, number, number] => [v[i + k * VERTEX_FLOATS], v[i + k * VERTEX_FLOATS + 1], v[i + k * VERTEX_FLOATS + 2]];
        const [p, q, t] = [corner(0), corner(1), corner(2)];
        const [east, up, south] = [v[i + 3], v[i + 4], v[i + 5]];
        if (Math.abs(up) > 0.01 || [p, q, t].some((c) => c[2] < floor - 0.01 || c[2] > floor + plan.masses[0].wall + 0.01)) continue;
        const on = (axis: 0 | 1, plane: number): boolean => [p, q, t].every((c) => Math.abs(c[axis] - plane) < 0.01);
        const area = Math.hypot(
          (q[1] - p[1]) * (t[2] - p[2]) - (q[2] - p[2]) * (t[1] - p[1]),
          (q[2] - p[2]) * (t[0] - p[0]) - (q[0] - p[0]) * (t[2] - p[2]),
          (q[0] - p[0]) * (t[1] - p[1]) - (q[1] - p[1]) * (t[0] - p[0]),
        ) / 2;
        if (on(1, r.maxY)) facing.south += south * area;
        if (on(1, r.minY)) facing.north -= south * area;
        if (on(0, r.maxX)) facing.east += east * area;
        if (on(0, r.minX)) facing.west -= east * area;
      }
      // Each wall is drawn once, facing out. Something standing against it may add or hide a sliver, nothing more.
      const wall = plan.masses[0].wall;
      const want = { south: (r.maxX - r.minX) * wall, north: (r.maxX - r.minX) * wall, east: (r.maxY - r.minY) * wall, west: (r.maxY - r.minY) * wall };
      for (const side of ['north', 'south', 'east', 'west'] as const) {
        expect(facing[side] / want[side], `${plan.id} ${side}`).toBeGreaterThan(0.99);
        expect(facing[side] / want[side], `${plan.id} ${side}`).toBeLessThan(1.02);
      }
    }
  });

  test('is split into shells that are always drawn and fine work filed per structure for near views', () => {
    const { vertices, shellVertices, details } = built;
    const total = vertices.length / VERTEX_FLOATS;
    expect(shellVertices % 3).toBe(0);
    expect(shellVertices).toBeLessThan(total);
    expect(details.map((d) => d.id)).toEqual([...BUILDING_PLANS.map((p) => p.id), 'lift-base', 'lift-summit']);
    let next = shellVertices;
    for (const d of details) {
      expect(d.first, d.id).toBe(next);
      expect(d.count % 3, d.id).toBe(0);
      expect(d.count, d.id).toBeGreaterThan(0);
      expect(d.reach, d.id).toBeGreaterThan(400);
      const anchor = d.id === 'lift-base' ? LIFT.base : d.id === 'lift-summit' ? LIFT.top : LANDMARKS[d.id as keyof typeof LANDMARKS].pos;
      expect({ x: d.x, y: d.y }, d.id).toEqual(anchor);
      // A structure's fine work is on that structure.
      for (let i = d.first; i < d.first + d.count; i++) {
        expect(Math.hypot(vertices[i * VERTEX_FLOATS] - d.x, vertices[i * VERTEX_FLOATS + 1] - d.y), d.id).toBeLessThan(330);
      }
      next += d.count;
    }
    expect(next).toBe(total);
    // Leaving the fine work out saves a real share of the buildings' triangles, and none of their walls, roofs or lit doors.
    const fine = total - shellVertices;
    const own = (buildings.vertices.length + terminals.reduce((n, t) => n + t.vertices.length, 0)) / VERTEX_FLOATS;
    expect(fine / own).toBeGreaterThan(0.25);
    expect(fine / own).toBeLessThan(0.7);
  });

  test('every solid the follow camera is kept out of is a real box', () => {
    expect(built.cameraSolids.length).toBeGreaterThan(40);
    for (const s of built.cameraSolids) {
      expect(s.x1).toBeGreaterThan(s.x0);
      expect(s.y1).toBeGreaterThan(s.y0);
      expect(s.hi).toBeGreaterThan(s.lo);
    }
  });
});

describe('shadows', () => {
  const sun = lightDirection(DAYLIGHT);
  const flat = Math.hypot(sun.x, sun.y);
  const away = { x: -sun.x / flat, y: -sun.y / flat };
  const reachPer = flat / sun.up;

  test('the hull of a set of points holds every one of them', () => {
    const points = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 5, y: 5 }, { x: 2, y: 7 }];
    const hull = convexHull(points);
    expect(hull).toHaveLength(4);
    for (const p of points) expect(pointInPolygon({ x: p.x * 0.999 + 0.005, y: p.y * 0.999 + 0.005 }, hull)).toBe(true);
    expect(pointInPolygon({ x: 11, y: 5 }, hull)).toBe(false);
  });

  test('every mass and every canopy throws its plan away from the sun, as far as it is tall', () => {
    const plans = built.shadows.filter((s) => s.rect);
    const masses = STRUCTURE_PLANS.reduce((n, p) => n + p.masses.length, 0);
    expect(plans).toHaveLength(masses + TERMINAL_PLANS.length);
    for (const s of built.shadows) {
      expect(s.half).toBeGreaterThan(0);
      expect(s.height).toBeGreaterThan(0);
      const outline = shadowOutline(s, away, reachPer);
      if (!s.rect) {
        expect(outline).toBeNull();
        continue;
      }
      expect(outline!.length).toBeGreaterThanOrEqual(4);
      expect(s.height).toBeGreaterThan(s.rect.lift);
      const tip = { x: s.x + away.x * s.height * reachPer, y: s.y + away.y * s.height * reachPer };
      const root = { x: s.x + away.x * s.rect.lift * reachPer, y: s.y + away.y * s.rect.lift * reachPer };
      expect(pointInPolygon(tip, outline!)).toBe(true);
      expect(pointInPolygon(root, outline!)).toBe(true);
      // Nothing is shaded on the sunward side.
      const sunward = { x: s.x - away.x * (Math.max(s.rect.w, s.rect.d) + 4), y: s.y - away.y * (Math.max(s.rect.w, s.rect.d) + 4) };
      expect(pointInPolygon(sunward, outline!)).toBe(false);
    }
  });

  test('a building shades the snow against its own walls; a canopy\'s shadow starts clear of its legs', () => {
    const lodge = built.shadows.find((s) => s.rect && s.x === LANDMARKS['base-lodge'].pos.x && s.y === LANDMARKS['base-lodge'].pos.y);
    expect(lodge).toBeDefined();
    expect(lodge!.rect!.lift).toBe(0);
    expect(pointInPolygon({ x: lodge!.x, y: lodge!.y }, shadowOutline(lodge!, away, reachPer)!)).toBe(true);
    for (const t of TERMINAL_PLANS) {
      const canopy = built.shadows.find((s) => s.rect && s.rect.lift > 0 && s.x === t.anchor.x && s.y === t.anchor.y);
      expect(canopy, t.id).toBeDefined();
      expect(canopy!.rect!.lift).toBeGreaterThan(FIGURE.height);
      expect(pointInPolygon({ x: canopy!.x, y: canopy!.y }, shadowOutline(canopy!, away, reachPer)!)).toBe(false);
    }
  });
});
