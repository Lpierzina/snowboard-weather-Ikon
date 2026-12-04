// Which place a tap on the Dimensional Map is for.
//
// A tap is for the ground that is seen under it: the first ground the camera's line of sight meets.
// There is one exception, and it is about what is drawn, not about the ground. A route is drawn along
// its whole length, including the stretches that run behind a ridge, where it shows as a broken line
// over the slope in front. A tap on that broken line is a tap on the route, so it goes to the route.
// Nothing is nudged: the place returned is either where the line of sight lands or a point of a route
// that is drawn under the tap.
//
// Pure numbers: no Phaser, no DOM, no WebGL.

import type { Vec } from '../../sim/geometry';
import type { MapProjection } from './projection';

/** Tunable. */
export const PICK = {
  /** A point of a route counts as out of reach when a click on where it is drawn lands this far from it, in metres. */
  miss: 6,
  /** How finely the routes are walked when looking for those points, in metres. */
  step: 6,
} as const;

export interface RouteLine {
  id: string;
  name: string;
  points: readonly Vec[];
}

/** A point of a route that the camera cannot see: where it is on the mountain and where it is drawn on the map. */
export interface HiddenRoutePoint {
  edge: string;
  name: string;
  x: number;
  y: number;
  ax: number;
  ay: number;
}

export interface HiddenRoutes {
  points: HiddenRoutePoint[];
  /** Metres of each route that are out of sight, by route id. Routes that are seen end to end are not listed. */
  length: Map<string, number>;
}

/** How far a click on the place where a world point is drawn lands from that point. Infinite on the sky. */
export function clickMiss(projection: MapProjection, x: number, y: number): number {
  const on = projection.ground(x, y);
  const back = projection.unproject(on.x, on.y);
  return back ? Math.hypot(back.x - x, back.y - y) : Infinity;
}

/** Walks every route and keeps the points a click cannot reach, because nearer ground is drawn over them. */
export function findHiddenRoutes(projection: MapProjection, routes: readonly RouteLine[]): HiddenRoutes {
  const points: HiddenRoutePoint[] = [];
  const length = new Map<string, number>();
  for (const route of routes) {
    for (let i = 0; i < route.points.length - 1; i++) {
      const a = route.points[i];
      const b = route.points[i + 1];
      const span = Math.hypot(b.x - a.x, b.y - a.y);
      const n = Math.max(1, Math.ceil(span / PICK.step));
      for (let k = 0; k < n; k++) {
        const x = a.x + ((b.x - a.x) * (k + 0.5)) / n;
        const y = a.y + ((b.y - a.y) * (k + 0.5)) / n;
        if (clickMiss(projection, x, y) <= PICK.miss) continue;
        const on = projection.ground(x, y);
        points.push({ edge: route.id, name: route.name, x, y, ax: on.x, ay: on.y });
        length.set(route.id, (length.get(route.id) ?? 0) + span / n);
      }
    }
  }
  return { points, length };
}

export interface TapTarget {
  /** The world point the tap is for. Null on the sky. */
  pos: Vec | null;
  /** The name of the route, when the tap was on a stretch of it that is drawn behind nearer ground. */
  behind: string | null;
  /** True when the line of sight goes on to ground behind what was tapped that `matters` and cannot be reached from this camera. */
  shadows: boolean;
}

/**
 * The place a tap at a point of the Dimensional Map is for. `reach` is how near the drawn line the tap has to
 * be, in map units. `onRoute` says whether a place is on a route already; `matters` whether hidden ground is
 * somewhere a player would want to reach.
 */
export function resolveTap(projection: MapProjection, hidden: HiddenRoutes, ax: number, ay: number, reach: number, onRoute: (p: Vec) => boolean, matters: (p: Vec) => boolean): TapTarget {
  const hits = projection.sightline(ax, ay);
  const first = hits.length > 0 ? { x: hits[0].x, y: hits[0].y } : null;
  const shadows = hits.slice(1).some((h) => matters(h));
  // A route that is seen under the tap is what the tap is for, whatever lies behind it.
  if (first && onRoute(first)) return { pos: first, behind: null, shadows: false };
  let best: HiddenRoutePoint | null = null;
  let bestD = reach;
  for (const p of hidden.points) {
    const d = Math.hypot(p.ax - ax, p.ay - ay);
    if (d <= bestD) {
      bestD = d;
      best = p;
    }
  }
  if (best) return { pos: { x: best.x, y: best.y }, behind: best.name, shadows: false };
  return { pos: first, behind: null, shadows };
}
