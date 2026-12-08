// What a structure does to the snow round it: the shadow it throws, and the light its doors spill.
// Shapes only. masks.ts paints them into the textures the ground is drawn with.
//
// Pure numbers: no Phaser, no DOM, no WebGL.

import type { Vec } from '../../sim/geometry';

export interface StructureShadow {
  x: number;
  y: number;
  /** Half the width of what casts it, and how tall it stands over the snow. */
  half: number;
  height: number;
  /**
   * A building mass or a canopy: its plan, casting from `lift` above the snow up to `height`. The shadow is the
   * plan swept along the light. Without it the shadow is a single blade, which is enough for a tower or a boulder.
   */
  rect?: { w: number; d: number; lift: number };
}

/** Door light on the snow: where someone stands to go in, and how far the pool reaches. */
export interface StructureLight {
  x: number;
  y: number;
  radius: number;
  /** 0..1. A main or a receiving door is 1; a service door is dimmer. */
  strength: number;
}

const cross = (o: Vec, a: Vec, b: Vec): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** Convex hull, by the monotone chain. */
export function convexHull(points: readonly Vec[]): Vec[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) return sorted;
  const half = (list: readonly Vec[]): Vec[] => {
    const out: Vec[] = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/**
 * The outline of a plan shadow on flat snow. `away` is the unit direction shadows fall in on the map, and
 * `reachPer` is how far a shadow runs for each unit of height. Null for a blade shadow.
 */
export function shadowOutline(shadow: StructureShadow, away: Vec, reachPer: number): Vec[] | null {
  const rect = shadow.rect;
  if (!rect) return null;
  const points: Vec[] = [];
  for (const tall of [rect.lift, shadow.height]) {
    const ox = away.x * tall * reachPer;
    const oy = away.y * tall * reachPer;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) points.push({ x: shadow.x + sx * rect.w / 2 + ox, y: shadow.y + sy * rect.d / 2 + oy });
  }
  return convexHull(points);
}
