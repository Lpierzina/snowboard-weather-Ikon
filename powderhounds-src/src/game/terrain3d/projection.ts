// The Dimensional Map's camera, as plain arithmetic.
//
// The mountain is looked at from one fixed place: south of the base, up in the air, looking north at
// the summit. Projecting a world point (x, y, height) through that camera gives a point on a flat
// "panorama": the picture a trail-map painter would have made. The operations map then pans and zooms
// over that picture exactly as it pans and zooms over the top-down one, so world coordinates stay the
// authority and only the last step, where they land on screen, changes.
//
// `t` blends the two pictures: 0 is the classic top-down map (panorama = world), 1 is the Dimensional
// Map. Everything on the map goes through `warp`, and a click comes back through `unwarp`, so a zone,
// a waypoint or a marker is in the same place in both.
//
// Pure numbers: no Phaser, no DOM, no WebGL.

import type { Vec } from '../../sim/geometry';
import { RESORT_BOUNDS } from '../../sim/relief';
import { WORLD } from '../../sim/resort';
import type { Heightfield } from './heightfield';

/** Tunable: where the Dimensional Map is seen from. */
export const VIEW = {
  /** How far below the horizon the camera looks, in degrees. Lower shows more relief and hides more ground. */
  pitch: 30,
  /** Vertical scale of the relief. The riding rules never see this number. */
  exaggeration: 1.8,
  /** Distance from the camera to the middle of the mountain. Shorter is a stronger perspective. */
  distance: 21000,
  /** The world point that stays where it is on the map when the view changes. */
  focus: { x: WORLD.width / 2, y: 2500 },
  /** Sky kept above the highest peak when the whole resort is fitted, in world units. */
  headroom: 520,
} as const;

export interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const mixBox = (a: Box, b: Box, t: number): Box => ({
  minX: a.minX + (b.minX - a.minX) * t,
  maxX: a.maxX + (b.maxX - a.maxX) * t,
  minY: a.minY + (b.minY - a.minY) * t,
  maxY: a.maxY + (b.maxY - a.maxY) * t,
});

export class MapProjection {
  readonly sin: number;
  readonly cos: number;
  readonly z0: number = VIEW.distance;
  readonly exaggeration: number = VIEW.exaggeration;
  readonly focusX: number = VIEW.focus.x;
  readonly focusY: number = VIEW.focus.y;
  /** Exaggerated height of the ground at the focus. */
  readonly focusH: number;
  /** The world rectangle and the resort, as they sit on the Dimensional Map. */
  readonly worldBox: Box;
  readonly resortBox: Box;

  constructor(readonly field: Heightfield) {
    const pitch = (VIEW.pitch * Math.PI) / 180;
    this.sin = Math.sin(pitch);
    this.cos = Math.cos(pitch);
    this.focusH = field.sample(this.focusX, this.focusY) * this.exaggeration;
    this.worldBox = this.boxOf(0, WORLD.width, 0, WORLD.height);
    const resort = this.boxOf(RESORT_BOUNDS.minX, RESORT_BOUNDS.maxX, RESORT_BOUNDS.minY, RESORT_BOUNDS.maxY);
    this.resortBox = { ...resort, minY: resort.minY - VIEW.headroom };
  }

  private boxOf(x0: number, x1: number, y0: number, y1: number): Box {
    const box: Box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    const out = { x: 0, y: 0 };
    const step = 40;
    for (let y = y0; y <= y1 + 0.01; y += step) {
      for (let x = x0; x <= x1 + 0.01; x += step) {
        this.ground(Math.min(x, x1), Math.min(y, y1), out);
        if (out.x < box.minX) box.minX = out.x;
        if (out.x > box.maxX) box.maxX = out.x;
        if (out.y < box.minY) box.minY = out.y;
        if (out.y > box.maxY) box.maxY = out.y;
      }
    }
    return box;
  }

  /** A world point at a given height above the valley datum (not exaggerated), on the Dimensional Map. */
  project(x: number, y: number, height: number, out: Vec = { x: 0, y: 0 }): Vec {
    const dy = y - this.focusY;
    const dh = height * this.exaggeration - this.focusH;
    const depth = this.z0 - dy * this.cos - dh * this.sin;
    const k = this.z0 / depth;
    out.x = this.focusX + (x - this.focusX) * k;
    out.y = this.focusY - (dh * this.cos - dy * this.sin) * k;
    return out;
  }

  /** How much nearer things are drawn larger at this point: 1 at the focus, more toward the base, less toward the summit. */
  scaleAt(x: number, y: number): number {
    const dy = y - this.focusY;
    const dh = this.field.sample(x, y) * this.exaggeration - this.focusH;
    return this.z0 / (this.z0 - dy * this.cos - dh * this.sin);
  }

  /** A point on the snow, on the Dimensional Map. `lift` raises it above the ground, in world units. */
  ground(x: number, y: number, out: Vec = { x: 0, y: 0 }, lift = 0): Vec {
    return this.project(x, y, this.field.sample(x, y) + lift, out);
  }

  /** A world point on the map at blend `t`: top-down at 0, dimensional at 1. */
  warp(x: number, y: number, t: number, out: Vec = { x: 0, y: 0 }, lift = 0): Vec {
    if (t <= 0) {
      out.x = x;
      out.y = y - lift;
      return out;
    }
    this.ground(x, y, out, lift);
    if (t < 1) {
      out.x = x + (out.x - x) * t;
      out.y = y - lift + (out.y - (y - lift)) * t;
    }
    return out;
  }

  /**
   * The world point under a point of the Dimensional Map: the first snow or rock the camera's line of
   * sight meets. Null where it meets none, which is the sky above the ridge.
   */
  unproject(ax: number, ay: number): Vec | null {
    const sx = (ax - this.focusX) / this.z0;
    const sy = -(ay - this.focusY) / this.z0;
    const fall = this.sin - sy * this.cos;
    if (fall <= 1e-4) return null;
    const field = this.field;
    const ex = this.exaggeration;
    // The ray is only worth following between the highest and the lowest ground on the mountain.
    const from = Math.max(1, (this.z0 * this.sin - (field.maxHeight * ex - this.focusH)) / fall);
    const to = (this.z0 * this.sin - (field.minHeight * ex - this.focusH)) / fall;
    const above = (s: number, at: Vec): number => {
      at.x = this.focusX + sx * s;
      at.y = this.focusY + (this.z0 - s) * this.cos - sy * s * this.sin;
      const h = this.focusH + (this.z0 - s) * this.sin + sy * s * this.cos;
      return h - field.sample(at.x, at.y) * ex;
    };
    const at = { x: 0, y: 0 };
    const step = 9;
    let prev = from;
    if (above(prev, at) <= 0) return this.inside(at) ? { ...at } : null;
    for (let s = from + step; s <= to + step; s += step) {
      if (above(s, at) <= 0) {
        let lo = prev;
        let hi = s;
        for (let i = 0; i < 12; i++) {
          const mid = (lo + hi) / 2;
          if (above(mid, at) <= 0) hi = mid;
          else lo = mid;
        }
        above(hi, at);
        return this.inside(at) ? { ...at } : null;
      }
      prev = s;
    }
    return null;
  }

  private inside(p: Vec): boolean {
    const f = this.field;
    return p.x >= f.xs.lo && p.x <= f.xs.hi && p.y >= f.ys.lo && p.y <= f.ys.hi;
  }

  /** The world point under a point of the map at blend `t`. Null only on the Dimensional Map, above the skyline. */
  unwarp(ax: number, ay: number, t: number): Vec | null {
    if (t <= 0) return { x: ax, y: ay };
    if (t >= 1) return this.unproject(ax, ay);
    // Part-way through the change of view there is no line of sight to follow, so the answer is walked
    // in from a guess. Steep rock can fold the half-turned map over itself and strand one walk, so it
    // sets out from each end of the change and from between them, and the nearest arrival wins.
    const far = this.unproject(ax, ay);
    const starts: Vec[] = [];
    if (far) starts.push(far, { x: (far.x + ax) / 2, y: (far.y + ay) / 2 });
    starts.push({ x: ax, y: ay });
    if (t < 0.5) starts.reverse();
    let best = starts[0];
    let miss = Infinity;
    for (const start of starts) {
      const left = this.walkIn(ax, ay, t, start);
      if (left < miss) {
        miss = left;
        best = start;
      }
      if (miss < 0.05) break;
    }
    return best;
  }

  /**
   * Newton's method on `warp(p, t) = (ax, ay)`, moving `p`. The slope of the map is measured over a few
   * metres of ground, and a step that does not bring the point nearer is halved until it does. Returns how
   * far from the target the point is still drawn.
   */
  private walkIn(ax: number, ay: number, t: number, p: Vec): number {
    const at = { x: 0, y: 0 };
    const east = { x: 0, y: 0 };
    const south = { x: 0, y: 0 };
    const span = 6;
    this.warp(p.x, p.y, t, at);
    let miss = Math.hypot(ax - at.x, ay - at.y);
    for (let i = 0; i < 24 && miss > 0.01; i++) {
      const fx = ax - at.x;
      const fy = ay - at.y;
      this.warp(p.x + span, p.y, t, east);
      this.warp(p.x, p.y + span, t, south);
      const a = (east.x - at.x) / span;
      const c = (east.y - at.y) / span;
      const b = (south.x - at.x) / span;
      const d = (south.y - at.y) / span;
      const det = a * d - b * c;
      let dx = fx;
      let dy = fy;
      if (Math.abs(det) > 1e-3) {
        dx = (d * fx - b * fy) / det;
        dy = (a * fy - c * fx) / det;
      }
      // A cliff can send one step a long way. No step is longer than a few hundred metres.
      const reach = Math.hypot(dx, dy);
      let k = reach > 300 ? 300 / reach : 1;
      let moved = false;
      for (let cut = 0; cut < 6; cut++, k /= 2) {
        this.warp(p.x + dx * k, p.y + dy * k, t, east);
        const next = Math.hypot(ax - east.x, ay - east.y);
        if (next < miss) {
          p.x += dx * k;
          p.y += dy * k;
          at.x = east.x;
          at.y = east.y;
          miss = next;
          moved = true;
          break;
        }
      }
      if (!moved) break;
    }
    return miss;
  }

  /** The world rectangle on the map at blend `t`: what the map may be dragged across. */
  worldBoxAt(t: number): Box {
    return mixBox({ minX: 0, maxX: WORLD.width, minY: 0, maxY: WORLD.height }, this.worldBox, t);
  }

  /** The resort on the map at blend `t`: what Fit Resort has to show. */
  resortBoxAt(t: number): Box {
    return mixBox(RESORT_BOUNDS, this.resortBox, t);
  }
}
