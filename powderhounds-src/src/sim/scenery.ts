// Where the trees and rocks stand. Fixed for the resort, independent of the
// mission seed, so the mountain looks the same on every replay. The painter
// draws these and the riding rules collide with them: one list, so a trunk on
// the map, a trunk in the field view and a trunk a ski hits are the same trunk.

import type { Vec } from './geometry';
import type { RouteEdge } from './resort';
import { closestPointOnPolyline, closestPointOnSegment, dist, offsetPath, pointInPolygon, samplePath } from './geometry';
import {
  AID_BAY,
  AID_BAY_CENTER,
  EDGES,
  DRONE_PAD,
  GLADE_GATE_CLEARING,
  GLADE_GATE_HALF_WIDTH,
  GLADE_LANE,
  GLADE_LANE_HALF_WIDTH,
  LANDMARKS,
  LIFT,
  LIFT_HALF_WIDTH,
  NODES,
  PLAY_BOUNDS,
  ROCKS,
  SPRUCE_LINE,
  TREELINE_BAND,
  WORLD,
  ZONES,
  edgeClearance,
  inBuilding,
  treelineY,
} from './resort';
import { stream } from './rng';
import { SURROUND, forestDensity } from './relief';

export interface Prop {
  kind: 'spruce' | 'old-spruce' | 'krummholz' | 'rock';
  variant: number;
  pos: Vec;
  scale: number;
}

function nearRoute(p: Vec, extra: number, edges: readonly RouteEdge[]): boolean {
  for (const e of edges) {
    if (edgeClearance(e, p) > -extra) return true;
  }
  if (dist(p, AID_BAY_CENTER) < AID_BAY.clearing + extra) return true;
  return dist(p, closestPointOnSegment(p, LIFT.base, LIFT.top)) < LIFT_HALF_WIDTH + extra;
}

function nearPlace(p: Vec): boolean {
  if (inBuilding(p, 70)) return true;
  for (const id of ['bench-lz', 'bowl-bench', 'glades-gate', 'hourglass-toe', 'summit-station', 'ridge-cannon'] as const) {
    if (dist(p, LANDMARKS[id].pos) < 95) return true;
  }
  return dist(p, NODES.plaza) < 210 || dist(p, LIFT.base) < 130;
}

const STEP_X = 74;
const STEP_Y = 58;

/**
 * `edges` is the route network the timber is cut for: the resort's own, always, in the game. A test passes the
 * network without one run to show that cutting it felled the trees on its line and moved nothing else.
 */
export function buildScenery(edges: readonly RouteEdge[] = EDGES): Prop[] {
  const rng = stream('stormline-ridge-art', 'scenery');
  const props: Prop[] = [];

  // The Spruce Line: two ruler-straight rows.
  for (const run of SPRUCE_LINE) {
    for (const [row, offset] of [-17, 17].entries()) {
      for (const s of samplePath(offsetPath(run, offset), 36, row * 18)) {
        if (nearRoute(s.pos, -8, edges)) continue;
        // The rows open at Glades Gate, where guests ski through the line.
        if (closestPointOnPolyline(s.pos, GLADE_LANE).distance < GLADE_GATE_HALF_WIDTH) continue;
        if (dist(s.pos, GLADE_LANE[0]) < GLADE_GATE_CLEARING) continue;
        props.push({ kind: 'old-spruce', variant: 0, pos: s.pos, scale: 1 });
      }
    }
  }

  // Forest below the line: stands and clearings rather than an even carpet.
  for (let gy = 2200; gy < 4660; gy += STEP_Y) {
    for (let gx = 90; gx < WORLD.width - 60; gx += STEP_X) {
      const p = { x: gx + rng.range(-26, 26) + ((gy / STEP_Y) % 2) * 30, y: gy + rng.range(-20, 20) };
      const roll = rng.next();
      const variant = rng.int(0, 2);
      const size = rng.next();
      if (p.x < PLAY_BOUNDS.minX - 20 || p.x > WORLD.width - 40) continue;
      const density = forestDensity(p.x, p.y);
      if (roll > density * 0.97) continue;
      if (nearRoute(p, 0, edges) || nearPlace(p)) continue;
      if (closestPointOnPolyline(p, GLADE_LANE).distance < GLADE_LANE_HALF_WIDTH) continue;
      // The drone pad sits in a clearing, open on the downhill side so no tree stands in front of it.
      if (Math.abs(p.x - DRONE_PAD.pos.x) < 64 && p.y > DRONE_PAD.pos.y - 44 && p.y < DRONE_PAD.pos.y + 140) continue;
      if (pointInPolygon(p, ZONES['spruce-glades'].polygon) && pointInPolygon(p, ZONES['spruce-glades'].debrisPolygon)) continue;
      if (pointInPolygon(p, ZONES.hourglass.polygon)) continue;
      if (p.y > 4250 && roll > 0.35) continue;
      // Taller timber in the heart of a stand, smaller trees at its edge.
      props.push({ kind: 'spruce', variant, pos: p, scale: 0.78 + 0.26 * density + 0.2 * size });
    }
  }

  // Stunted trees and rock just above the line; bare rock higher up.
  for (let i = 0; i < 520; i++) {
    const p = { x: rng.range(120, WORLD.width - 120), y: rng.range(500, 2200) };
    const roll = rng.next();
    const scale = rng.range(0.8, 1.25);
    const variant = rng.int(0, 1);
    if (nearRoute(p, 30, edges) || nearPlace(p)) continue;
    if (ROCKS.some((r) => pointInPolygon(p, r.polygon))) continue;
    const above = treelineY(p.x) - p.y;
    if (above < TREELINE_BAND.above) continue;
    const zone = (Object.keys(ZONES) as (keyof typeof ZONES)[]).find((id) => pointInPolygon(p, ZONES[id].polygon));
    if (above < 230) {
      if (roll < 0.5 && !zone) props.push({ kind: 'krummholz', variant, pos: p, scale });
      continue;
    }
    if (zone) continue;
    if (roll < 0.2) props.push({ kind: 'rock', variant, pos: p, scale });
  }

  return props;
}

/**
 * Trees for the decorative foothills around the resort. They are painted into
 * the backdrop, never placed as objects, so nothing out there can be clicked or collided with.
 */
export function buildBackdropTrees(): { pos: Vec; scale: number }[] {
  const rng = stream('stormline-ridge-art', 'backdrop');
  const trees: { pos: Vec; scale: number }[] = [];
  for (let gy = 1900; gy < WORLD.height + SURROUND.bottom; gy += STEP_Y) {
    for (let gx = -SURROUND.left; gx < WORLD.width + SURROUND.right; gx += STEP_X) {
      const p = { x: gx + rng.range(-26, 26) + ((gy / STEP_Y) % 2) * 30, y: gy + rng.range(-20, 20) };
      const roll = rng.next();
      const size = rng.next();
      const inside = p.x > PLAY_BOUNDS.minX - 20 && p.x < WORLD.width - 40 && p.y < 4660;
      if (inside) continue;
      const density = forestDensity(p.x, p.y);
      if (roll > density * 0.97) continue;
      trees.push({ pos: p, scale: 0.78 + 0.26 * density + 0.2 * size });
    }
  }
  return trees;
}
