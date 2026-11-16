// Pathfinding over the resort's route network. Used by the snowcat, the crew,
// the debrief's route comparisons and the vehicle movement constraint.

import type { Vec } from './geometry';
import { dist } from './geometry';
import type { NodeId, RouteEdge, TravelMode } from './resort';
import { EDGES, NODES, edgeAllows, nearestOnNetwork } from './resort';

export interface Route {
  nodes: NodeId[];
  edges: string[];
  /** Polyline to follow, start node first. */
  points: Vec[];
  length: number;
}

export function findRoute(from: NodeId, to: NodeId, mode: TravelMode, avoidEdges?: ReadonlySet<string>): Route | null {
  if (from === to) return { nodes: [from], edges: [], points: [{ ...NODES[from] }], length: 0 };
  const best = new Map<NodeId, number>([[from, 0]]);
  const via = new Map<NodeId, { edge: RouteEdge; prev: NodeId }>();
  const open = new Set<NodeId>([from]);
  const closed = new Set<NodeId>();

  while (open.size > 0) {
    let current: NodeId | null = null;
    for (const id of open) {
      if (current === null || (best.get(id) as number) < (best.get(current) as number)) current = id;
    }
    if (current === null) break;
    if (current === to) break;
    open.delete(current);
    closed.add(current);
    for (const e of EDGES) {
      if (!edgeAllows(e, mode) || avoidEdges?.has(e.id)) continue;
      const next = e.a === current ? e.b : e.b === current ? e.a : null;
      if (next === null || closed.has(next)) continue;
      const cost = (best.get(current) as number) + e.length;
      if (cost < (best.get(next) ?? Infinity)) {
        best.set(next, cost);
        via.set(next, { edge: e, prev: current });
        open.add(next);
      }
    }
  }

  if (!via.has(to)) return null;
  const nodes: NodeId[] = [to];
  const edges: string[] = [];
  const segments: Vec[][] = [];
  let cursor: NodeId = to;
  while (cursor !== from) {
    const step = via.get(cursor) as { edge: RouteEdge; prev: NodeId };
    const forward = step.edge.a === step.prev;
    segments.unshift(forward ? [...step.edge.points] : [...step.edge.points].reverse());
    edges.unshift(step.edge.id);
    nodes.unshift(step.prev);
    cursor = step.prev;
  }
  const points: Vec[] = [];
  for (const seg of segments) {
    for (const p of seg) {
      const last = points[points.length - 1];
      if (!last || dist(last, p) > 0.01) points.push({ ...p });
    }
  }
  return { nodes, edges, points, length: best.get(to) as number };
}

/**
 * Keep a vehicle inside the corridor of routes it may use. Returns the nearest
 * legal position to `wanted`, which lets vehicles slide along a road edge
 * instead of stopping dead.
 */
export function constrainToNetwork(wanted: Vec, mode: TravelMode, halfWidth: number, blockedEdges?: ReadonlySet<string>): Vec {
  const hit = nearestOnNetwork(wanted, mode, blockedEdges);
  if (!hit) return wanted;
  if (hit.distance <= halfWidth) return wanted;
  const k = halfWidth / hit.distance;
  return { x: hit.point.x + (wanted.x - hit.point.x) * k, y: hit.point.y + (wanted.y - hit.point.y) * k };
}

/** Advance along a polyline path. Returns true when the end is reached. */
export function followPath(mover: { pos: Vec; facing: Vec; path: Vec[]; pathIndex: number }, speed: number, dt: number): boolean {
  let budget = speed * dt;
  while (budget > 0 && mover.pathIndex < mover.path.length) {
    const target = mover.path[mover.pathIndex];
    const d = dist(mover.pos, target);
    if (d <= budget) {
      if (d > 0.001) mover.facing = { x: (target.x - mover.pos.x) / d, y: (target.y - mover.pos.y) / d };
      mover.pos = { ...target };
      mover.pathIndex++;
      budget -= d;
    } else {
      mover.facing = { x: (target.x - mover.pos.x) / d, y: (target.y - mover.pos.y) / d };
      mover.pos = { x: mover.pos.x + mover.facing.x * budget, y: mover.pos.y + mover.facing.y * budget };
      budget = 0;
    }
  }
  return mover.pathIndex >= mover.path.length;
}

export function remainingPath(mover: { pos: Vec; path: Vec[]; pathIndex: number }): number {
  let total = 0;
  let from = mover.pos;
  for (let i = mover.pathIndex; i < mover.path.length; i++) {
    total += dist(from, mover.path[i]);
    from = mover.path[i];
  }
  return total;
}
