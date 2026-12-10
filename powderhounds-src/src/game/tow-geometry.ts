// The surface tows' geometry, from the lift network's own definitions: where the rope, the supports and the wheels
// stand, which way a rider is pulled, where each tow loads and unloads, and which tow a point on a map is on. Plain
// numbers, no drawing: `tow-lifts.ts` draws from these, and the tests read them without a renderer.

import type { Vec } from '../sim/geometry';
import { closestPointOnPolyline, normalize, pointAlong, polylineLength, sub } from '../sim/geometry';
import type { LiftDefinition, LiftId } from '../sim/lifts';
import { LIFTS, LIFT_IDS } from '../sim/lifts';
import { LIFT } from '../sim/resort';

/** The tow's own measurements, in world units. */
export const TOW = {
  /** Height of the haul rope above the snow: a rider passes under it. */
  rope: 58,
  /** Height of a support. */
  mast: 66,
  /** Half the gap between the rope going up and the rope coming back. The supports stand in the middle of it. */
  arm: 12,
  /** How far the rope runs past each end of the tow line to its wheel. */
  tail: 10,
  /** Height a rider holds a handle at, and how far up the line from their feet. */
  grip: 24,
  reach: 5,
  /** Longest piece of rope laid over the terrain on the Dimensional Map. */
  piece: 26,
} as const;

/** One place the rope is carried: a wheel at either end, a support in between. */
export interface TowHanger {
  /** Distance up the rope from the drive wheel. */
  at: number;
  /** On the snow under the rope going up, under the rope coming back, and where the mast stands between them. */
  up: Vec;
  down: Vec;
  foot: Vec;
  wheel: boolean;
}

export interface TowLine {
  id: LiftId;
  def: LiftDefinition;
  /** Which side of the tow line, looking up it, the supports and the returning rope are on. */
  side: 1 | -1;
  /** The rope going up, from the drive wheel along the tow line to the return wheel; and coming back, top to bottom. */
  up: Vec[];
  upLength: number;
  down: Vec[];
  downLength: number;
  hangers: TowHanger[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

const perp = (v: Vec): Vec => ({ x: -v.y, y: v.x });

/** The Summit Express top terminal is a big open-sided shed: a tow's drive wheel must not stand underneath it. */
const underTerminal = (p: Vec): boolean => Math.abs(p.x - LIFT.top.x) < 107 && p.y > LIFT.top.y - 140 && p.y < LIFT.top.y + 30;

/** Where the rope, the supports and the wheels of a tow stand, from its definition alone. */
export function towLine(def: LiftDefinition): TowLine {
  const path = def.path;
  const last = path.length - 1;
  const first = normalize(sub(path[1], path[0]));
  const final = normalize(sub(path[last], path[last - 1]));
  const up: Vec[] = [
    { x: path[0].x - first.x * TOW.tail, y: path[0].y - first.y * TOW.tail },
    ...path.map((p) => ({ x: p.x, y: p.y })),
    { x: path[last].x + final.x * TOW.tail, y: path[last].y + final.y * TOW.tail },
  ];
  // To the right of travel at each corner of the rope, lengthened at a bend so the two ropes stay the same distance apart.
  const normals = up.map((p, i) => {
    const before = perp(normalize(sub(p, up[Math.max(0, i - 1)])));
    const after = perp(normalize(sub(up[Math.min(up.length - 1, i + 1)], p)));
    const a = i === 0 ? after : before;
    const b = i === up.length - 1 ? before : after;
    const mid = normalize({ x: a.x + b.x, y: a.y + b.y });
    const stretch = 1 / Math.max(0.5, mid.x * a.x + mid.y * a.y);
    return { x: mid.x * stretch, y: mid.y * stretch };
  });

  // The supports stand up the screen from the tow line, so nobody rides up behind one.
  let lean = 0;
  for (let i = 0; i < last; i++) lean += perp(sub(path[i + 1], path[i])).y;
  let side: 1 | -1 = lean > 0 ? -1 : 1;
  if (underTerminal({ x: up[0].x + normals[0].x * side * TOW.arm, y: up[0].y + normals[0].y * side * TOW.arm })) side = side === 1 ? -1 : 1;

  const marks: number[] = [0];
  for (let i = 1; i < up.length; i++) marks.push(marks[i - 1] + Math.hypot(up[i].x - up[i - 1].x, up[i].y - up[i - 1].y));
  const upLength = marks[marks.length - 1];
  const normalAt = (d: number): Vec => {
    for (let i = 0; i < marks.length; i++) if (Math.abs(marks[i] - d) < 0.5) return normals[i];
    let i = 1;
    while (i < marks.length - 1 && marks[i] < d) i++;
    return perp(normalize(sub(up[i], up[i - 1])));
  };
  const hanger = (at: number, wheel: boolean): TowHanger => {
    const on = pointAlong(up, at);
    const n = normalAt(at);
    return {
      at,
      up: on,
      down: { x: on.x + n.x * side * TOW.arm * 2, y: on.y + n.y * side * TOW.arm * 2 },
      foot: { x: on.x + n.x * side * TOW.arm, y: on.y + n.y * side * TOW.arm },
      wheel,
    };
  };
  const hangers = [
    hanger(0, true),
    ...def.supports.map((p) => TOW.tail + closestPointOnPolyline(p, path).along).sort((a, b) => a - b).map((at) => hanger(at, false)),
    hanger(upLength, true),
  ];
  const down = up.map((p, i) => ({ x: p.x + normals[i].x * side * TOW.arm * 2, y: p.y + normals[i].y * side * TOW.arm * 2 })).reverse();

  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of [...up, ...down]) {
    bounds.minX = Math.min(bounds.minX, p.x - 40);
    bounds.maxX = Math.max(bounds.maxX, p.x + 40);
    bounds.minY = Math.min(bounds.minY, p.y - TOW.mast - 30);
    bounds.maxY = Math.max(bounds.maxY, p.y + 30);
  }
  return { id: def.id, def, side, up, upLength, down, downLength: polylineLength(down), hangers, bounds };
}

export const TOW_IDS: readonly LiftId[] = LIFT_IDS.filter((id) => LIFTS[id].kind === 'tow');
export const TOW_LINES: readonly TowLine[] = TOW_IDS.map((id) => towLine(LIFTS[id]));

/** Where a tow loads and where it lets riders go: the two ends of its line, as the lift network defines them. */
export function towEnds(def: LiftDefinition): { load: Vec; unload: Vec } {
  return { load: def.path[0], unload: def.path[def.path.length - 1] };
}

/**
 * The tow whose line passes within `reach` of a point, nearest first, or null. `toScreen` measures it where it is
 * seen: on the tilted Dimensional Map a line close on the screen can be far apart on the ground.
 */
export function towNear(point: Vec, reach: number, toScreen: (p: Vec) => Vec = (p) => p): LiftId | null {
  let best: LiftId | null = null;
  let bestDistance = reach;
  for (const line of TOW_LINES) {
    const pts = line.def.path.map(toScreen);
    const d = closestPointOnPolyline(point, pts).distance;
    if (d <= bestDistance) {
      best = line.id;
      bestDistance = d;
    }
  }
  return best;
}

/** Which way a rider on a tow is being pulled, `elapsed` seconds up it. */
export function towHeading(def: LiftDefinition, elapsed: number): Vec {
  const path = def.path;
  let left = Math.max(0, Math.min(def.length, elapsed * def.speed));
  for (let i = 0; i < path.length - 1; i++) {
    const length = Math.hypot(path[i + 1].x - path[i].x, path[i + 1].y - path[i].y);
    if (left <= length || i === path.length - 2) return normalize(sub(path[i + 1], path[i]));
    left -= length;
  }
  return { x: 0, y: -1 };
}
