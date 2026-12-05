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

export interface MapCamera {
  /** Degrees below the horizon. Higher shows more of the slopes behind a ridge. */
  pitch: number;
  /** Display-only vertical scale, never read by the riding rules. */
  exaggeration: number;
  /** Shorter means stronger perspective; fit supplies the viewport-dependent magnification. */
  distance: number;
  focus: Readonly<Vec>;
  /** Space above the playable skyline when fitted, in panorama units. */
  headroom: number;
}

export const CAMERA_PRESETS = {
  legacy: { pitch: 30, exaggeration: 1.8, distance: 21000, focus: { x: WORLD.width / 2, y: 2500 }, headroom: 520 },
  cinematic: { pitch: 24, exaggeration: 1.16, distance: 13800, focus: { x: 1600, y: 2180 }, headroom: 440 },
  survey: { pitch: 36, exaggeration: 1.08, distance: 17000, focus: { x: 1560, y: 2280 }, headroom: 420 },
  alpine: { pitch: 28, exaggeration: 1.28, distance: 15600, focus: { x: 1600, y: 2210 }, headroom: 435 },
} as const satisfies Record<string, MapCamera>;

export const VIEW: MapCamera = CAMERA_PRESETS.cinematic;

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
  readonly z0: number;
  readonly exaggeration: number;
  readonly focusX: number;
  readonly focusY: number;
  /** Exaggerated height of the ground at the focus. */
  readonly focusH: number;
  /** The world rectangle and the resort, as they sit on the Dimensional Map. */
  readonly worldBox: Box;
  readonly resortBox: Box;
  private readonly visibility = new Map<number, boolean>();

  constructor(readonly field: Heightfield, camera: MapCamera = VIEW) {
    const pitch = (camera.pitch * Math.PI) / 180;
    this.sin = Math.sin(pitch);
    this.cos = Math.cos(pitch);
    this.z0 = camera.distance;
    this.exaggeration = camera.exaggeration;
    this.focusX = camera.focus.x;
    this.focusY = camera.focus.y;
    this.focusH = field.sample(this.focusX, this.focusY) * this.exaggeration;
    this.worldBox = this.boxOf(0, WORLD.width, 0, WORLD.height);
    const resort = this.boxOf(RESORT_BOUNDS.minX, RESORT_BOUNDS.maxX, RESORT_BOUNDS.minY, RESORT_BOUNDS.maxY);
    this.resortBox = { ...resort, minY: resort.minY - camera.headroom };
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
    return this.trace(ax, ay, true)[0] ?? null;
  }

  /**
   * Every surface entered by a sight line, nearest first. Most pixels have one answer. A pixel where
   * a ridge folds over ground behind it has two or more; input code uses that fact instead of silently
   * placing a waypoint on the nearer slope when the intended ground is ambiguous.
   */
  intersections(ax: number, ay: number): Vec[] {
    return this.trace(ax, ay, false);
  }

  private trace(ax: number, ay: number, firstOnly: boolean): Vec[] {
    const sx = (ax - this.focusX) / this.z0;
    const sy = -(ay - this.focusY) / this.z0;
    const fall = this.sin - sy * this.cos;
    if (fall <= 1e-4) return [];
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
    const hits: Vec[] = [];
    const add = (s: number): void => {
      above(s, at);
      if (!this.inside(at)) return;
      if (!hits.some((hit) => Math.hypot(hit.x - at.x, hit.y - at.y) < 3)) hits.push({ ...at });
    };
    // Fine enough not to step over the narrowest sculpted cliff face in the 12 m resort grid.
    const step = 6;
    let prev = from;
    let prevAbove = above(prev, at);
    if (prevAbove <= 0) add(prev);
    for (let s = from + step; s <= to + step; s += step) {
      const nowAbove = above(s, at);
      if ((prevAbove > 0) !== (nowAbove > 0)) {
        let lo = prev;
        let hi = s;
        for (let i = 0; i < 12; i++) {
          const mid = (lo + hi) / 2;
          if ((above(mid, at) > 0) === (prevAbove > 0)) lo = mid;
          else hi = mid;
        }
        add((lo + hi) / 2);
        if (firstOnly && hits.length) return hits;
      } else if (Math.min(Math.abs(prevAbove), Math.abs(nowAbove)) < 12) {
        // A folded surface can only touch the sight line and turn back instead of changing sign.
        // Minimise the absolute clearance around this sample to retain that farther selectable surface.
        let lo = Math.max(from, prev - step);
        let hi = Math.min(to, s + step);
        for (let i = 0; i < 16; i++) {
          const a = lo + (hi - lo) / 3;
          const b = hi - (hi - lo) / 3;
          if (Math.abs(above(a, at)) < Math.abs(above(b, at))) hi = b;
          else lo = a;
        }
        const root = (lo + hi) / 2;
        if (Math.abs(above(root, at)) < 0.1) {
          add(root);
          if (firstOnly && hits.length) return hits;
        }
      }
      prev = s;
      prevAbove = nowAbove;
    }
    return hits;
  }

  /** Whether this ground point is the surface the camera can actually see at its projected pixel. */
  visible(x: number, y: number, tolerance = 8): boolean {
    // Terrain is static. Overlay paths are rebuilt often at the same points, so retain a fine world-space
    // visibility mask instead of walking the same sight line hundreds of times per second.
    const cell = 6;
    const ix = Math.round((x - this.field.xs.lo) / cell);
    const iy = Math.round((y - this.field.ys.lo) / cell);
    const key = iy * 100000 + ix;
    const saved = this.visibility.get(key);
    if (saved !== undefined) return saved;
    const on = this.ground(x, y);
    const first = this.unproject(on.x, on.y);
    const answer = first !== null && Math.hypot(first.x - x, first.y - y) <= tolerance;
    this.visibility.set(key, answer);
    return answer;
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
