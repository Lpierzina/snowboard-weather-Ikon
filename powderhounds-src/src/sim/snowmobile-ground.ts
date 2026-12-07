import type { Vec } from './geometry';
import { closestPointOnSegment, dist, normalize, sub } from './geometry';
import { moveThrough } from './obstacles';
import type { RouteEdge, ZoneId } from './resort';
import { BUILDINGS, EDGES, LANDMARKS, LIFT_TOWERS, RUN_HALF_WIDTH, edgeAllows, zoneAt } from './resort';
export { terrainHeight as sledGroundHeight } from './terrain-height';

const RADIUS = 8;
const SHOULDER = 12;
const buildings = BUILDINGS.map((b) => {
  const c = LANDMARKS[b.id].pos;
  return { left: c.x - b.width / 2 - RADIUS, right: c.x + b.width / 2 + RADIUS,
    top: c.y - b.height / 2 - RADIUS, bottom: c.y + b.height / 2 + RADIUS };
});

type Box = typeof buildings[number];

function boxBlocks(box: Box, a: Vec, b: Vec): boolean {
  let first = 0;
  let last = 1;
  for (const [pos, delta, low, high] of [[a.x, b.x - a.x, box.left, box.right], [a.y, b.y - a.y, box.top, box.bottom]]) {
    if (Math.abs(delta) < .001) {
      if (pos <= low || pos >= high) return false;
      continue;
    }
    const near = (low - pos) / delta;
    const far = (high - pos) / delta;
    first = Math.max(first, Math.min(near, far));
    last = Math.min(last, Math.max(near, far));
    if (first >= last) return false;
  }
  return true;
}

/** Route guidance rounds the same prop footprints that manual steering must avoid. */
export function sledAim(from: Vec, goal: Vec): Vec {
  const box = buildings.find((b) => boxBlocks(b, from, goal));
  if (!box) return goal;
  const space = 14;
  const corners = [
    { x: box.left - space, y: box.top - space }, { x: box.right + space, y: box.top - space },
    { x: box.left - space, y: box.bottom + space }, { x: box.right + space, y: box.bottom + space },
  ];
  let distance = Infinity;
  let aim = goal;
  for (const first of corners) {
    if (boxBlocks(box, from, first)) continue;
    for (const second of corners) {
      if (boxBlocks(box, first, second) || boxBlocks(box, second, goal)) continue;
      const length = dist(from, first) + dist(first, second) + dist(second, goal);
      if (length < distance) {
        distance = length;
        aim = dist(from, first) > 12 ? first : second;
      }
    }
  }
  return aim;
}

const lanes = EDGES.filter((edge) => edgeAllows(edge, 'snowmobile')).flatMap((edge) =>
  edge.points.slice(1).map((b, i) => {
    const a = edge.points[i];
    const width = RUN_HALF_WIDTH[edge.kind] + SHOULDER;
    return { a, b, edge, width, left: Math.min(a.x, b.x) - width, right: Math.max(a.x, b.x) + width,
      top: Math.min(a.y, b.y) - width, bottom: Math.max(a.y, b.y) + width };
  }),
);

/** Search only existing patrol roads and their immediate shoulders, never a new shortcut across the resort. */
export function sledAccess(p: Vec, restricted: (id: ZoneId) => boolean): 'open' | 'closed' | 'off-route' {
  let closed = false;
  for (const lane of lanes) {
    if (p.x < lane.left || p.x > lane.right || p.y < lane.top || p.y > lane.bottom) continue;
    const q = closestPointOnSegment(p, lane.a, lane.b);
    if (dist(p, q) > lane.width) continue;
    if (lane.edge.zoneId && restricted(lane.edge.zoneId)) {
      closed = true;
      continue;
    }
    // The existing roads themselves are the marked crew bypass around closure boundaries. A vehicle
    // may use their packed width, but may not leave it to cut through a closed sector.
    const zone = zoneAt(p);
    if (zone && restricted(zone.id) && dist(p, q) > RUN_HALF_WIDTH[lane.edge.kind]) {
      closed = true;
      continue;
    }
    return 'open';
  }
  return closed ? 'closed' : 'off-route';
}

export function sledBlocksEdge(edge: RouteEdge, restricted: (id: ZoneId) => boolean): boolean {
  return !!edge.zoneId && restricted(edge.zoneId);
}

/** Called for bounded physics substeps. A short bumper radius keeps the sled outside solid scenery. */
export function sledSolid(from: Vec, to: Vec): { normal: Vec; kind: string } | null {
  const tower = LIFT_TOWERS.find((item) => dist(item.pos, to) < 14 && dist(item.pos, to) < dist(item.pos, from));
  if (tower) return { normal: normalize(sub(from, tower.pos)), kind: 'lift tower' };
  for (const box of buildings) {
    if (to.x < box.left || to.x > box.right || to.y < box.top || to.y > box.bottom) continue;
    if (from.x < box.left) return { normal: { x: -1, y: 0 }, kind: 'building' };
    if (from.x > box.right) return { normal: { x: 1, y: 0 }, kind: 'building' };
    if (from.y < box.top) return { normal: { x: 0, y: -1 }, kind: 'building' };
    if (from.y > box.bottom) return { normal: { x: 0, y: 1 }, kind: 'building' };
  }
  const hit = moveThrough(from, to, RADIUS, true).hit;
  if (!hit) return null;
  // Allow the player to steer or reverse away from an overlap, without driving farther into it.
  const step = sub(to, from);
  if (step.x * hit.normal.x + step.y * hit.normal.y > 0) return null;
  return { normal: hit.normal, kind: hit.kind === 'boulder' ? 'rock' : hit.kind };
}
