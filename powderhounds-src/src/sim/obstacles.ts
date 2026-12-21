// What a rider can hit, and what kind of ground they are on. Trees and boulders
// are the scenery list the painter draws; rock walls and buildings are the
// resort's own polygons; the Kestrel ribs and the Hourglass cliff bands are the
// lines the painter draws them along. Nothing here is a physics engine: every
// obstacle is a circle, a thick line or a polygon, found through a coarse grid.

import type { Vec } from './geometry';
import { closestPointOnPolyline, distanceToPolygonEdge, polygonBounds, polylineLength } from './geometry';
import { slopeAt } from './relief';
import { HOURGLASS_CLIFFS, KESTREL_RIBS, PLAY_BOUNDS, ROCKS, inBuilding, inRock, walkable, zoneAt } from './resort';
import type { RegionId } from './region';
import { activeRegion, activeTerrain } from './region';
import type { Prop } from './scenery';
import { buildScenery } from './scenery';

/** Tunable sizes, in metres. A rider is a small circle; a trunk is a smaller one. */
export const OBSTACLE = {
  /** Half the width of a rider on the snow. */
  rider: 5,
  /** Of that width, the share that has to clear a fallen trunk in the air: the skis or the board under the rider. */
  overLog: 0.4,
  trunk: 5.5,
  oldTrunk: 6.5,
  krummholz: 8,
  /** A boulder's radius at scale 1. Its lower third is under the snow, so the circle sits above its base. */
  boulder: 12,
  /** Half the thickness of a cliff band, and of a rib at its top and at its foot. */
  cliff: 10,
  ribTop: 15,
  ribFoot: 6,
  /** This close above or beside rock is a cliff edge: rideable, and somewhere to be careful. */
  edge: 28,
  /** Pitch at and above which a slope is technical ground. */
  technicalPitch: 0.78,
  /** A rider brushing past within this of a trunk shakes the branches. */
  brush: 20,
  cell: 80,
} as const;

export type ObstacleKind = 'tree' | 'bush' | 'boulder' | 'log' | 'stump';

export interface Obstacle {
  /** Index into the scenery list, so a view can find the sprite that was hit. */
  prop: number;
  kind: ObstacleKind;
  pos: Vec;
  r: number;
  /**
   * How far it stands above the snow, for what lies low: a rider in the air higher than this passes over it.
   * Left out for trees and boulders, which nobody clears.
   */
  height?: number;
  /** For a fallen trunk, the whole of it: a rider steering round goes past an end, not between two of its circles. */
  log?: { a: Vec; b: Vec; id: number };
}

export type HitKind = ObstacleKind | 'rock' | 'cliff' | 'building' | 'edge';

export interface Hit {
  kind: HitKind;
  /** Unit vector out of what was hit, toward the rider. */
  normal: Vec;
  /** The scenery prop, when it was one. */
  prop: number | null;
}

/** How a patch of ground rides. */
export type Terrain = 'rideable' | 'technical' | 'cliff-edge' | 'impassable';

interface Wall {
  line: readonly Vec[];
  length: number;
  half: (along: number) => number;
  kind: 'cliff';
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

interface ObstacleWorld {
  obstacles: Obstacle[];
  grid: Map<number, Obstacle[]>;
  walls: Wall[];
}

/** One grid per mountain, built the first time that mountain is asked about and kept. */
const worlds = new Map<RegionId, ObstacleWorld>();

const key = (cx: number, cy: number): number => cy * 4096 + cx;

function world(): ObstacleWorld {
  const id = activeRegion();
  let w = worlds.get(id);
  if (!w) {
    w = build();
    worlds.set(id, w);
  }
  return w;
}

/** How near a rider's middle may come to a tree of the scenery, less the rider's own width: its trunk. */
export function trunkRadius(p: { kind: string; scale: number }): number {
  return p.kind === 'old-spruce' ? OBSTACLE.oldTrunk : OBSTACLE.trunk * Math.min(1.15, p.scale);
}

function build(): ObstacleWorld {
  const region = activeTerrain();
  const props: readonly Prop[] = region ? region.scenery() : buildScenery();
  const obstacles: Obstacle[] = [];
  const grid = new Map<number, Obstacle[]>();
  const file = (o: Obstacle): void => {
    obstacles.push(o);
    const reach = o.r + OBSTACLE.rider + 2;
    for (let cy = Math.floor((o.pos.y - reach) / OBSTACLE.cell); cy <= Math.floor((o.pos.y + reach) / OBSTACLE.cell); cy++) {
      for (let cx = Math.floor((o.pos.x - reach) / OBSTACLE.cell); cx <= Math.floor((o.pos.x + reach) / OBSTACLE.cell); cx++) {
        const k = key(cx, cy);
        const cell = grid.get(k);
        if (cell) cell.push(o);
        else grid.set(k, [o]);
      }
    }
  };
  props.forEach((p, i) => {
    if (p.kind === 'rock') file({ prop: i, kind: 'boulder', pos: { x: p.pos.x, y: p.pos.y - 5 * p.scale }, r: OBSTACLE.boulder * p.scale });
    else if (p.kind === 'krummholz') file({ prop: i, kind: 'bush', pos: { x: p.pos.x, y: p.pos.y - 4 }, r: OBSTACLE.krummholz * p.scale });
    else file({ prop: i, kind: 'tree', pos: { x: p.pos.x, y: p.pos.y - 2 }, r: trunkRadius(p) });
  });
  // Downed timber: a trunk is a row of circles its own thickness, close enough that nothing slips between two of
  // them, and no wider than the trunk. Not scenery props, so `prop` is -1: there is no sprite to shake.
  for (const d of region?.debris?.() ?? []) {
    if (d.kind === 'rock') {
      file({ prop: -1, kind: 'boulder', pos: { ...d.a }, r: d.r, height: d.height });
      continue;
    }
    if (d.kind === 'stump' || d.kind === 'branches') {
      file({ prop: -1, kind: 'stump', pos: { ...d.a }, r: d.r, height: d.height });
      continue;
    }
    // A leaning tree is in the way only where it is low: its root end, up to a rider's head.
    const b = d.kind === 'leaning' ? { x: d.a.x + (d.b.x - d.a.x) * 0.4, y: d.a.y + (d.b.y - d.a.y) * 0.4 } : d.b;
    const span = Math.hypot(b.x - d.a.x, b.y - d.a.y);
    const n = Math.max(1, Math.ceil(span / (d.r * 0.9)));
    const log = { a: { ...d.a }, b, id: d.id };
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      file({ prop: -1, kind: 'log', pos: { x: d.a.x + (b.x - d.a.x) * t, y: d.a.y + (b.y - d.a.y) * t }, r: d.r, height: d.kind === 'leaning' ? 9 : d.height, log });
    }
  }
  const wall = (line: readonly Vec[], half: (t: number) => number): Wall => {
    const length = polylineLength(line);
    const b = polygonBounds(line);
    const pad = 40;
    return { line, length, half: (along) => half(length > 0 ? along / length : 0), kind: 'cliff', bounds: { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad } };
  };
  if (region) return { obstacles, grid, walls: region.walls().map((w) => wall(w.line, w.half)) };
  // The painter tapers a rib from its top to its foot and pinches both ends; the wall does the same.
  const pinch = (t: number): number => Math.min(1, 0.3 + Math.min(t, 1 - t) * 7);
  const walls = [
    ...KESTREL_RIBS.map((rib) => wall(rib, (t) => (OBSTACLE.ribTop + (OBSTACLE.ribFoot - OBSTACLE.ribTop) * t) * pinch(t))),
    ...HOURGLASS_CLIFFS.map((band) => wall(band, (t) => OBSTACLE.cliff * pinch(t))),
  ];
  return { obstacles, grid, walls };
}

/** The play rectangle of the mountain being asked about. */
function playBounds(): { minX: number; maxX: number; minY: number; maxY: number } {
  return activeTerrain()?.playBounds ?? PLAY_BOUNDS;
}

/** Every tree, bush and boulder a rider can hit, in scenery order. */
export function allObstacles(): readonly Obstacle[] {
  return world().obstacles;
}

function cellAt(p: Vec): readonly Obstacle[] {
  return world().grid.get(key(Math.floor(p.x / OBSTACLE.cell), Math.floor(p.y / OBSTACLE.cell))) ?? [];
}

/** Every trunk, bush and boulder standing inside a box, each once. For views: what is around a rider. */
export function obstaclesIn(minX: number, minY: number, maxX: number, maxY: number): Obstacle[] {
  const { grid } = world();
  const found: Obstacle[] = [];
  const c = OBSTACLE.cell;
  for (let cy = Math.floor(minY / c); cy <= Math.floor(maxY / c); cy++) {
    for (let cx = Math.floor(minX / c); cx <= Math.floor(maxX / c); cx++) {
      for (const o of grid.get(key(cx, cy)) ?? []) {
        if (o.pos.x < minX || o.pos.x > maxX || o.pos.y < minY || o.pos.y > maxY) continue;
        // An obstacle is filed under every cell it reaches into; count it in the one its centre is in.
        if (Math.floor(o.pos.x / c) === cx && Math.floor(o.pos.y / c) === cy) found.push(o);
      }
    }
  }
  return found;
}

/** The nearest trunk, bush or boulder within `reach` of a point, measured to its surface. */
export function nearestObstacle(p: Vec, reach: number): { obstacle: Obstacle; gap: number } | null {
  const { grid } = world();
  let best: { obstacle: Obstacle; gap: number } | null = null;
  const c = OBSTACLE.cell;
  for (let cy = Math.floor((p.y - reach - 20) / c); cy <= Math.floor((p.y + reach + 20) / c); cy++) {
    for (let cx = Math.floor((p.x - reach - 20) / c); cx <= Math.floor((p.x + reach + 20) / c); cx++) {
      for (const o of grid.get(key(cx, cy)) ?? []) {
        const gap = Math.hypot(p.x - o.pos.x, p.y - o.pos.y) - o.r;
        if (gap <= reach && (!best || gap < best.gap)) best = { obstacle: o, gap };
      }
    }
  }
  return best;
}

function wallHit(p: Vec, radius: number): { normal: Vec; depth: number } | null {
  for (const w of world().walls) {
    const b = w.bounds;
    if (p.x < b.minX || p.x > b.maxX || p.y < b.minY || p.y > b.maxY) continue;
    const hit = closestPointOnPolyline(p, w.line);
    const reach = w.half(hit.along) + radius;
    if (hit.distance >= reach) continue;
    const d = hit.distance;
    // Dead on the line there is no way out to prefer: uphill is always back the way a rider came.
    const normal = d > 1e-6 ? { x: (p.x - hit.point.x) / d, y: (p.y - hit.point.y) / d } : { x: 0, y: -1 };
    return { normal, depth: reach - d };
  }
  return null;
}

/** Inside a rib or a cliff band. */
export function inWall(p: Vec, radius = 0): boolean {
  return wallHit(p, radius) !== null;
}

/** Whether a rider of this radius fits here: on the map, off rock and walls, and clear of every trunk and boulder. */
export function clearAt(p: Vec, radius: number = OBSTACLE.rider, cliffs = true, clearance = 0): boolean {
  if (!walkable(p)) return false;
  for (const o of cellAt(p)) if (!(o.height !== undefined && clearance > o.height) && Math.hypot(p.x - o.pos.x, p.y - o.pos.y) < o.r + radius) return false;
  return !(cliffs && wallHit(p, radius));
}

/**
 * Take a step from `from` toward `to` and stop at whatever is in the way. Round things are slid around, walls are
 * slid along, and a step that would end in rock or off the map keeps whichever axis is still free. `cliffs` is
 * whether the ribs and cliff bands count: they do for anyone on skis or a board, and not for a patroller on foot,
 * who climbs them.
 */
export function moveThrough(from: Vec, to: Vec, radius: number = OBSTACLE.rider, cliffs = true, clearance = 0): { pos: Vec; hit: Hit | null } {
  let pos = { x: to.x, y: to.y };
  let hit: Hit | null = null;
  for (let pass = 0; pass < 2; pass++) {
    for (const o of cellAt(pos)) {
      // In the air above something low, a rider passes over it.
      if (o.height !== undefined && clearance > o.height) continue;
      const dx = pos.x - o.pos.x;
      const dy = pos.y - o.pos.y;
      const d = Math.hypot(dx, dy);
      // In the air over a fallen trunk only the skis or the board have to clear it, not the rider's whole footprint.
      const reach = o.r + (clearance > 0 && o.log ? radius * OBSTACLE.overLog : radius);
      if (d >= reach) continue;
      // Dead centre has no side to slide to; pick the one the step was already leaning toward, or the left.
      let nx = d > 1e-6 ? dx / d : 0;
      let ny = d > 1e-6 ? dy / d : -1;
      const mx = to.x - from.x;
      const my = to.y - from.y;
      const m = Math.hypot(mx, my);
      if (m > 1e-6) {
        const head = -(nx * mx + ny * my) / m;
        if (head > 0.985) {
          const side = nx * -my + ny * mx >= 0 ? 1 : -1;
          const tx = (-my / m) * side;
          const ty = (mx / m) * side;
          nx = nx * 0.9 + tx * 0.44;
          ny = ny * 0.9 + ty * 0.44;
          const n = Math.hypot(nx, ny);
          nx /= n;
          ny /= n;
        }
      }
      pos = { x: o.pos.x + nx * reach, y: o.pos.y + ny * reach };
      hit = { kind: o.kind, normal: { x: nx, y: ny }, prop: o.prop };
    }
    if (cliffs) {
      const w = wallHit(pos, radius);
      if (w) {
        pos = { x: pos.x + w.normal.x * w.depth, y: pos.y + w.normal.y * w.depth };
        hit = { kind: 'cliff', normal: w.normal, prop: null };
      }
    }
  }
  if (!walkable(pos)) {
    const bounds = playBounds();
    const outside = pos.x < bounds.minX || pos.x > bounds.maxX || pos.y < bounds.minY || pos.y > bounds.maxY;
    const kind: HitKind = outside ? 'edge' : inBuilding(pos) ? 'building' : 'rock';
    const tryX = { x: pos.x, y: from.y };
    const tryY = { x: from.x, y: pos.y };
    if (walkable(tryX)) {
      hit = { kind, normal: { x: 0, y: pos.y > from.y ? -1 : 1 }, prop: null };
      pos = tryX;
    } else if (walkable(tryY)) {
      hit = { kind, normal: { x: pos.x > from.x ? -1 : 1, y: 0 }, prop: null };
      pos = tryY;
    } else {
      const m = Math.hypot(pos.x - from.x, pos.y - from.y) || 1;
      hit = { kind, normal: { x: (from.x - pos.x) / m, y: (from.y - pos.y) / m }, prop: null };
      pos = { x: from.x, y: from.y };
    }
  }
  // The slide can only have pushed into a second obstacle in a thicket; if it did, stay put rather than pass through it.
  if (hit && !clearAt(pos, radius - 0.01, cliffs, clearance) && clearAt(from, radius - 0.01, cliffs, clearance)) pos = { x: from.x, y: from.y };
  return { pos, hit };
}

/**
 * The nearest place to `p` a rider can stand. Used when something puts a rider somewhere they cannot be:
 * a start point in a tree, a position off the map. Looks outward in rings, so the answer is close and is
 * the same every time.
 */
export function nearestClear(p: Vec, radius: number = OBSTACLE.rider, cliffs = true): Vec {
  const bounds = playBounds();
  const start = {
    x: Math.max(bounds.minX + 1, Math.min(bounds.maxX - 1, p.x)),
    y: Math.max(bounds.minY + 1, Math.min(bounds.maxY - 1, p.y)),
  };
  if (clearAt(start, radius, cliffs)) return start;
  for (let ring = 1; ring <= 60; ring++) {
    const r = ring * 8;
    const n = 8 + ring * 4;
    for (let i = 0; i < n; i++) {
      // Downhill first: a rider put back on the snow should be below what they were stuck in, not above it.
      const a = Math.PI / 2 + ((i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * Math.PI * 2) / n;
      const q = { x: start.x + Math.cos(a) * r, y: start.y + Math.sin(a) * r };
      if (clearAt(q, radius, cliffs)) return q;
    }
  }
  return start;
}

function wallBlocks(w: Wall, from: Vec, to: Vec, radius: number): boolean {
  const b = w.bounds;
  if (Math.max(from.x, to.x) < b.minX || Math.min(from.x, to.x) > b.maxX || Math.max(from.y, to.y) < b.minY || Math.min(from.y, to.y) > b.maxY) return false;
  const span = Math.hypot(to.x - from.x, to.y - from.y);
  const steps = Math.max(1, Math.ceil(span / 7));
  // The first few metres are left out: a rider already against a wall is not blocked by it for leaving along it.
  for (let k = 1; k <= steps; k++) {
    const t = k / steps;
    if (t * span < radius + 2) continue;
    const q = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    const hit = closestPointOnPolyline(q, w.line);
    if (hit.distance < w.half(hit.along) + radius) return true;
  }
  return false;
}

/** How far ahead a rider looks for a trunk in the way, and how much room they leave passing it, in metres. */
export const AVOID = { look: 78, room: 7, wallRoom: 20 } as const;

/** Points a rider can steer by to get round a wall: either side of each of its corners, and beyond both of its ends. */
function wallNodes(w: Wall, radius: number): Vec[] {
  const nodes: Vec[] = [];
  const n = w.line.length;
  let along = 0;
  for (let i = 0; i < n; i++) {
    const p = w.line[i];
    const a = w.line[Math.max(0, i - 1)];
    const b = w.line[Math.min(n - 1, i + 1)];
    if (i > 0) along += Math.hypot(p.x - a.x, p.y - a.y);
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const tx = (b.x - a.x) / len;
    const ty = (b.y - a.y) / len;
    const out = w.half(along) + radius + AVOID.wallRoom;
    // An end is stepped past as well as round.
    const past = i === 0 ? -out : i === n - 1 ? out : 0;
    for (const side of [-1, 1]) nodes.push({ x: p.x + tx * past - ty * side * out, y: p.y + ty * past + tx * side * out });
  }
  return nodes;
}

/** The first point to steer for on the shortest way round one wall. */
/**
 * A wall's corner points for one rider size, and which corner can be ridden straight to from which: both are fixed for
 * a wall, so they are worked out once (each pair the first time it is asked about), not every step a rider rounds it.
 */
const WALL_GRAPHS = new WeakMap<Wall, Map<number, { nodes: Vec[]; seen: Int8Array }>>();
function wallGraph(w: Wall, radius: number): { nodes: Vec[]; seen: Int8Array } {
  let byRadius = WALL_GRAPHS.get(w);
  if (!byRadius) WALL_GRAPHS.set(w, (byRadius = new Map()));
  let graph = byRadius.get(radius);
  if (!graph) {
    const nodes = wallNodes(w, radius);
    graph = { nodes, seen: new Int8Array(nodes.length * nodes.length) };
    byRadius.set(radius, graph);
  }
  return graph;
}

function roundWall(w: Wall, from: Vec, to: Vec, radius: number): Vec {
  // A target in the rock itself cannot be reached by any way round (every leg ends inside the wall): ride for it as it is.
  const end = closestPointOnPolyline(to, w.line);
  if (end.distance < w.half(end.along) + radius) return to;
  const graph = wallGraph(w, radius);
  const corners = graph.nodes.length;
  const nodes = [from, ...graph.nodes, to];
  // Corner to corner is looked up (0 not yet known, 1 blocked, 2 clear); anything from the rider or to the target is not.
  const blocked = (a: number, b: number): boolean => {
    if (a === 0 || b === nodes.length - 1) return wallBlocks(w, nodes[a], nodes[b], radius);
    const k = (a - 1) * corners + (b - 1);
    if (graph.seen[k] === 0) graph.seen[k] = wallBlocks(w, nodes[a], nodes[b], radius) ? 1 : 2;
    return graph.seen[k] === 1;
  };
  const last = nodes.length - 1;
  const cost = new Array<number>(nodes.length).fill(Infinity);
  const via = new Array<number>(nodes.length).fill(-1);
  const done = new Array<boolean>(nodes.length).fill(false);
  const bad = new Set<number>();
  const span = (a: number, b: number): number => Math.hypot(nodes[b].x - nodes[a].x, nodes[b].y - nodes[a].y);
  cost[0] = 0;
  // Shortest way round, checking a leg against the wall only when it would be settled on: most legs never need it.
  for (;;) {
    let at = -1;
    for (let i = 0; i < nodes.length; i++) if (!done[i] && cost[i] < Infinity && (at < 0 || cost[i] < cost[at])) at = i;
    if (at < 0) break;
    if (at !== 0 && blocked(via[at], at)) {
      // That leg runs into the rock: take the best other settled point this one can be reached from, and look again.
      bad.add(via[at] * nodes.length + at);
      cost[at] = Infinity;
      via[at] = -1;
      for (let d = 0; d < nodes.length; d++) {
        if (!done[d] || bad.has(d * nodes.length + at)) continue;
        const c = cost[d] + span(d, at);
        if (c < cost[at]) {
          cost[at] = c;
          via[at] = d;
        }
      }
      continue;
    }
    if (at === last) break;
    done[at] = true;
    for (let j = 1; j < nodes.length; j++) {
      if (done[j] || j === at) continue;
      const c = cost[at] + span(at, j);
      if (c >= cost[j]) continue;
      cost[j] = c;
      via[j] = at;
    }
  }
  if (cost[last] === Infinity) return to;
  const path: number[] = [];
  for (let i = last; i > 0; i = via[i]) path.unshift(i);
  // A corner already reached is not steered for again: the next one is.
  let k = 0;
  while (k < path.length - 1 && Math.hypot(nodes[path[k]].x - from.x, nodes[path[k]].y - from.y) < 14) k++;
  return nodes[path[k]];
}

/**
 * Where to steer to get from `from` to `to` without riding into something: round the end of a rib or a cliff band
 * that lies across the way, and to one side of a trunk or a boulder dead ahead. It looks, it does not plan: the
 * answer is a point to aim at now, and asking again a moment later gives the next one.
 */
export function wayAround(from: Vec, to: Vec, radius: number = OBSTACLE.rider): Vec {
  let aim = to;
  for (const w of world().walls) {
    if (!wallBlocks(w, from, to, radius)) continue;
    aim = roundWall(w, from, to, radius);
    break;
  }
  const dx = aim.x - from.x;
  const dy = aim.y - from.y;
  const span = Math.hypot(dx, dy);
  if (span < 1e-6) return aim;
  const ux = dx / span;
  const uy = dy / span;
  const look = Math.min(span, AVOID.look);
  let first: { o: Obstacle; along: number; across: number } | null = null;
  const seen = new Set<Obstacle>();
  for (let d = 0; d <= look + OBSTACLE.cell; d += OBSTACLE.cell * 0.5) {
    const reach = Math.min(d, look);
    for (const o of cellAt({ x: from.x + ux * reach, y: from.y + uy * reach })) {
      if (seen.has(o)) continue;
      seen.add(o);
      const along = (o.pos.x - from.x) * ux + (o.pos.y - from.y) * uy;
      if (along < 0 || along > look + o.r) continue;
      const across = (o.pos.x - from.x) * -uy + (o.pos.y - from.y) * ux;
      if (Math.abs(across) >= o.r + radius + 3) continue;
      if (!first || along < first.along) first = { o, along, across };
    }
    if (reach >= look) break;
  }
  if (!first) return aim;
  const log = first.o.log;
  if (log) {
    // A fallen trunk across the way: round whichever end is nearer the line, never between two of its circles.
    const out = first.o.r + radius + AVOID.room;
    const lx = log.b.x - log.a.x;
    const ly = log.b.y - log.a.y;
    const ll = Math.hypot(lx, ly) || 1;
    const ends = [{ p: log.a, s: -1 }, { p: log.b, s: 1 }].map(({ p, s }) => ({ x: p.x + (lx / ll) * s * out, y: p.y + (ly / ll) * s * out }));
    const cost = (q: Vec): number => Math.abs((q.x - from.x) * -uy + (q.y - from.y) * ux);
    return cost(ends[0]) <= cost(ends[1]) ? ends[0] : ends[1];
  }
  // Pass on the side the trunk is not: if it is dead centre, on the left.
  const side = first.across > 0 ? -1 : 1;
  const out = first.o.r + radius + AVOID.room;
  return { x: first.o.pos.x + -uy * side * out, y: first.o.pos.y + ux * side * out };
}

/**
 * The first fallen trunk lying across a line from `from` along the unit `dir`, within `reach`: which log, how high it
 * stands and how far ahead its near side is. Only a log low enough to hop (`under`) counts; anything else is ridden
 * round, not over.
 */
export function logAcross(from: Vec, dir: Vec, reach: number, under: number, radius: number = OBSTACLE.rider): { id: number; height: number; gap: number; span: number } | null {
  let best: { id: number; height: number; gap: number; span: number } | null = null;
  const seen = new Set<Obstacle>();
  for (let d = 0; d <= reach + OBSTACLE.cell; d += OBSTACLE.cell * 0.5) {
    const at = Math.min(d, reach);
    for (const o of cellAt({ x: from.x + dir.x * at, y: from.y + dir.y * at })) {
      if (seen.has(o) || !o.log || o.height === undefined || o.height > under) continue;
      seen.add(o);
      const along = (o.pos.x - from.x) * dir.x + (o.pos.y - from.y) * dir.y;
      const across = (o.pos.x - from.x) * -dir.y + (o.pos.y - from.y) * dir.x;
      if (along < 0 || along - o.r > reach || Math.abs(across) >= o.r + radius) continue;
      // Measured to where the skis or the board, in the air, would meet the trunk: on the snow the rider's full
      // footprint meets it sooner, `radius * (1 - OBSTACLE.overLog)` before the gap closes.
      const reachOver = o.r + radius * OBSTACLE.overLog;
      const gap = Math.max(0, along - reachOver);
      if (!best || gap < best.gap) best = { id: o.log.id, height: o.height, gap, span: 2 * reachOver };
    }
    if (at >= reach) break;
  }
  return best;
}

/** What kind of ground this is to ride. */
export function terrainAt(p: Vec): Terrain {
  if (!walkable(p) || inWall(p)) return 'impassable';
  if (inWall(p, OBSTACLE.edge)) return 'cliff-edge';
  const region = activeTerrain();
  for (const rock of region ? region.rocks : ROCKS) {
    const b = polygonBounds(rock.polygon);
    if (p.x < b.minX - OBSTACLE.edge || p.x > b.maxX + OBSTACLE.edge || p.y < b.minY - OBSTACLE.edge || p.y > b.maxY + OBSTACLE.edge) continue;
    if (!inRock(p) && distanceToPolygonEdge(p, rock.polygon) < OBSTACLE.edge) return 'cliff-edge';
  }
  if (slopeAt(p).pitch >= OBSTACLE.technicalPitch || zoneAt(p)?.slope === 'steep' || region?.steepAt(p)) return 'technical';
  return 'rideable';
}

export const TERRAIN_WORDS: Record<Terrain, string> = {
  rideable: 'Rideable slope',
  technical: 'Steep, technical',
  'cliff-edge': 'Cliff edge',
  impassable: 'Impassable',
};
