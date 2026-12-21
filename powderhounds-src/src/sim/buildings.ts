// What is built on the resort's footprints: the masses that stand there, and the doors people go in by.
//
// resort.ts stays the authority for where a building is and how much ground it takes. Every plan here hangs
// off a landmark or a lift terminal and is measured from that anchor, never from a copied coordinate, so a
// building cannot drift away from the place the rules, the routes and the map already agree on. A plan adds
// the third dimension, sized against a person standing on the snow. The views raise their meshes, shadows
// and camera solids from it, and the tests hold it to the collision footprint: what is seen is what blocks.
//
// Pure numbers: no Phaser, no DOM, no WebGL.

import type { Vec } from './geometry';
import type { LandmarkId, NodeId } from './resort';
import { BUILDINGS, LANDMARKS, LIFT, NODES } from './resort';

/** A person as the follow camera stands them on the snow, in world units. Doors, sills and eaves are sized from it. */
export const FIGURE = { height: 56, width: 22 } as const;

export type Side = 'north' | 'south' | 'east' | 'west';
/** The way out of a wall, on the map: +y is south. */
export const SIDE_NORMAL: Record<Side, Vec> = { north: { x: 0, y: -1 }, south: { x: 0, y: 1 }, east: { x: 1, y: 0 }, west: { x: -1, y: 0 } };

export interface Rect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** One gabled volume of a building. */
export interface Mass {
  /** Centre, measured from the plan's anchor, and plan size: `w` east to west, `d` north to south. */
  dx: number;
  dy: number;
  w: number;
  d: number;
  /** Floor to eave, and eave to ridge. */
  wall: number;
  rise: number;
  /** The way the ridge runs. Along `y` puts the gables on the north and south walls. */
  ridge: 'x' | 'y';
}

/**
 * main     - the door guests and patrollers use.
 * medical  - the receiving door of the Base Aid Station: where a patient is handed over.
 * service  - gear and plant.
 * operator - a lift operator's booth.
 */
export type EntranceKind = 'main' | 'medical' | 'service' | 'operator';

export interface Entrance {
  kind: EntranceKind;
  /** Index of the mass whose wall the door is in, and which wall. */
  mass: number;
  side: Side;
  /** Centre of the door along its wall, measured from the anchor: eastward on a north or south wall, southward on an east or west one. */
  at: number;
  width: number;
  height: number;
  /** The route node people arrive at this door from, when it answers to one. */
  node: NodeId | null;
}

export type StructureId = LandmarkId | 'lift-base' | 'lift-summit';

/** Any building drawn from masses and doors: the resort's, or one on another map. */
export interface PlanShape {
  id: string;
  name: string;
  anchor: Vec;
  footprint: Rect | null;
  masses: readonly Mass[];
  entrances: readonly Entrance[];
}

export interface BuildingPlan extends PlanShape {
  id: StructureId;
  name: string;
  /** The landmark or lift terminal the plan is measured from: the very object resort.ts holds. */
  anchor: Vec;
  /** The collision footprint from resort.ts. Null for a lift operator's booth, which the rules do not block with. */
  footprint: Rect | null;
  masses: readonly Mass[];
  /** The first entrance sets the floor: its threshold is level with the snow outside it. */
  entrances: readonly Entrance[];
}

/** A lift terminal: an open canopy over the bullwheel on four legs, and the operator's booth beside it. */
export interface TerminalPlan {
  id: 'lift-base' | 'lift-summit';
  name: string;
  anchor: Vec;
  /** Plan size of the canopy. */
  w: number;
  d: number;
  /** Where the legs stand, measured from the anchor. */
  legs: readonly Vec[];
  booth: BuildingPlan;
}

/** Half the width of the ground kept clear of structure under a terminal, either side of the lift line: chairs, queue and sleds. */
export const TERMINAL_LANE = 44;
/** How far out from its wall a door's packed apron runs, and where someone stands to use the door. */
export const APRON = 18;
/** A threshold sits this far above the snow at the door. */
export const SILL = 1.5;

const footprintOf = (id: LandmarkId): Rect => {
  const b = BUILDINGS.find((item) => item.id === id);
  if (!b) throw new Error(`No footprint for ${id}`);
  const c = LANDMARKS[id].pos;
  return { minX: c.x - b.width / 2, maxX: c.x + b.width / 2, minY: c.y - b.height / 2, maxY: c.y + b.height / 2 };
};

const building = (id: LandmarkId, masses: readonly Mass[], entrances: readonly Entrance[]): BuildingPlan => ({
  id,
  name: LANDMARKS[id].name,
  anchor: LANDMARKS[id].pos,
  footprint: footprintOf(id),
  masses,
  entrances,
});

const door = (kind: EntranceKind, side: Side, at: number, width: number, height: number, node: NodeId | null = null, mass = 0): Entrance => ({ kind, mass, side, at, width, height, node });

/**
 * The five buildings, in the order resort.ts lists their footprints.
 *
 * Base Lodge: a great hall between two long wings. The slope-side door faces the plaza, where the snowcat
 * waits and the runs come in; the valley door is a half-level up, where the bank behind the lodge is.
 * Patrol Hut: one room, door to the south toward the hut node and the drone pad.
 * Base Aid Station: the receiving door is in the north gable, squarely in front of the `aid` route node where
 * every patient is unloaded. The walk-in door is on the valley side.
 * Timberline Cache: stone, dug into the slope, gear door on the downhill wall toward the cache node.
 * Ridge Cannon: a steel shed on a concrete pad, with the tube on a turntable beside it.
 */
export const BUILDING_PLANS: readonly BuildingPlan[] = [
  building(
    'base-lodge',
    [
      { dx: 0, dy: 0, w: 150, d: 180, wall: 98, rise: 58, ridge: 'y' },
      // The wings run ten into the hall and stay low, so their ridges die into its walls under its eaves.
      { dx: -138, dy: -6, w: 146, d: 150, wall: 70, rise: 17, ridge: 'x' },
      { dx: 138, dy: -6, w: 146, d: 150, wall: 70, rise: 17, ridge: 'x' },
    ],
    [door('main', 'north', 0, 48, 68, 'plaza'), door('main', 'south', 0, 48, 68)],
  ),
  building('patrol-hut', [{ dx: 0, dy: -1, w: 110, d: 74, wall: 72, rise: 36, ridge: 'y' }], [door('main', 'south', 0, 30, 66, 'hut')]),
  building(
    'aid-station',
    [{ dx: 0, dy: 0, w: 140, d: 88, wall: 88, rise: 32, ridge: 'y' }],
    [door('medical', 'north', -42, 40, 70, 'aid'), door('main', 'south', 0, 30, 66)],
  ),
  building('timberline-cache', [{ dx: 0, dy: -1, w: 122, d: 70, wall: 72, rise: 20, ridge: 'x' }], [door('service', 'south', -8, 44, 64, 'cache')]),
  building('ridge-cannon', [{ dx: 13, dy: -1, w: 40, d: 34, wall: 62, rise: 12, ridge: 'x' }], [door('service', 'south', 13, 24, 58)]),
];

const terminal = (id: TerminalPlan['id'], name: string, anchor: Vec, w: number, d: number, legs: readonly Vec[], booth: Vec): TerminalPlan => ({
  id,
  name,
  anchor,
  w,
  d,
  legs,
  booth: {
    id,
    name: `${name} operator's booth`,
    anchor,
    footprint: null,
    masses: [{ dx: booth.x, dy: booth.y, w: 32, d: 30, wall: 66, rise: 12, ridge: 'x' }],
    entrances: [door('operator', 'south', booth.x, 22, 62)],
  },
});

/**
 * The Stormline Chair's two terminals, standing on the lift's own ends. Runs, roads and the ways to and from the
 * tows pass under both canopies, so the legs stand only where nothing travels. The base station is carried from
 * its east side, because Homeward and the run-out both come in under the west of it. Summit Station stands on its
 * south-west corner and one leg on the east, between the ridge road and Homeward. The base booth is on the east
 * side, clear of the run-out; the summit booth is on the south-west, off Homeward, the ridge roads and both tows.
 */
export const TERMINAL_PLANS: readonly TerminalPlan[] = [
  terminal('lift-base', 'Stormline Chair base', LIFT.base, 120, 103, [{ x: 58, y: -43.5 }, { x: 58, y: 43.5 }], { x: 84, y: 24 }),
  terminal('lift-summit', 'Summit Station', LIFT.top, 140, 122, [{ x: -68, y: 25 }, { x: -68, y: 53 }, { x: 68, y: -22 }], { x: -96, y: 30 }),
];

/** How near the middle of a route a snowcat drives a terminal leg or a booth wall may stand: half a snowcat, and room to steer. */
export const ROUTE_CLEARANCE = 32;
/** The same for the narrower ways: a traverse, a tow line, the walk between the chair and a tow. */
export const PATH_CLEARANCE = 20;

/** Every plan with walls and a door: the buildings, then the two operator's booths. */
export const STRUCTURE_PLANS: readonly BuildingPlan[] = [...BUILDING_PLANS, ...TERMINAL_PLANS.map((t) => t.booth)];

export function buildingPlan(id: StructureId): BuildingPlan {
  const plan = STRUCTURE_PLANS.find((item) => item.id === id);
  if (!plan) throw new Error(`No building is planned at ${id}`);
  return plan;
}

/** A mass's walls on the map. */
export function massRect(plan: PlanShape, mass: Mass): Rect {
  const x = plan.anchor.x + mass.dx;
  const y = plan.anchor.y + mass.dy;
  return { minX: x - mass.w / 2, maxX: x + mass.w / 2, minY: y - mass.d / 2, maxY: y + mass.d / 2 };
}

/** The middle of a door's threshold, on its wall. */
export function doorCentre(plan: PlanShape, entrance: Entrance): Vec {
  const r = massRect(plan, plan.masses[entrance.mass]);
  switch (entrance.side) {
    case 'north':
      return { x: plan.anchor.x + entrance.at, y: r.minY };
    case 'south':
      return { x: plan.anchor.x + entrance.at, y: r.maxY };
    case 'east':
      return { x: r.maxX, y: plan.anchor.y + entrance.at };
    default:
      return { x: r.minX, y: plan.anchor.y + entrance.at };
  }
}

/** Where someone stands to use a door: `out` from its wall, on the snow. */
export function entranceApron(plan: PlanShape, entrance: Entrance, out: number = APRON): Vec {
  const c = doorCentre(plan, entrance);
  const n = SIDE_NORMAL[entrance.side];
  return { x: c.x + n.x * out, y: c.y + n.y * out };
}

export type GroundAt = (x: number, y: number) => number;

/** The highest snow along a door's threshold: a door is never dug in. */
export function entranceGrade(plan: PlanShape, entrance: Entrance, ground: GroundAt): number {
  const c = doorCentre(plan, entrance);
  const n = SIDE_NORMAL[entrance.side];
  const half = entrance.width / 2;
  let top = -Infinity;
  for (const t of [-1, 0, 1]) top = Math.max(top, ground(c.x - n.y * half * t, c.y + n.x * half * t));
  return top;
}

/** The floor: level with the snow at the first entrance, so the way in has no step. */
export function floorLevel(plan: PlanShape, ground: GroundAt): number {
  return entranceGrade(plan, plan.entrances[0], ground) + SILL;
}

/** The threshold of any door: the floor, or higher where the snow outside that door stands higher. */
export function sillLevel(plan: PlanShape, entrance: Entrance, ground: GroundAt, floor: number = floorLevel(plan, ground)): number {
  return Math.max(floor, entranceGrade(plan, entrance, ground) + SILL);
}

/**
 * Where a patient is handed over. The unloading point is the `aid` route node, exactly as the evacuation rules
 * have it; the receiving door is the one that faces it.
 */
export function aidReceiving(): { plan: BuildingPlan; entrance: Entrance; unload: Vec; door: Vec } {
  const plan = buildingPlan('aid-station');
  const entrance = plan.entrances.find((e) => e.kind === 'medical') as Entrance;
  return { plan, entrance, unload: NODES.aid, door: doorCentre(plan, entrance) };
}
