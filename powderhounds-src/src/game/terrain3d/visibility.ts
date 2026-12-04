// What the Dimensional Map's camera cannot see.
//
// The camera never moves, so which ground lies behind nearer ground is a fact about the mountain, not
// about a frame. It is worked out once, here, with a floating horizon: the grid is walked from the row
// nearest the camera to the row furthest from it, and each column of the map remembers the highest
// place any nearer ground has reached. A grid point drawn below that mark is behind the ground that
// set it, and by how much is how far below the mark it lies.
//
// A line of sight only ever travels north, so ground can only be hidden by ground south of it: one
// pass in that order is exact for a height grid. The same order is the one the renderer's depth test
// resolves to, so what is called hidden here is what the terrain canvas does not show.
//
// Pure numbers: no Phaser, no DOM, no WebGL.

import type { Heightfield } from './heightfield';
import type { MapProjection } from './projection';

/** Tunable: how the hidden ground is measured and when something on it counts as out of sight. */
export const OCCLUSION = {
  /** Width of one horizon column, in map units. Finer than the grid's finest cell on the map. */
  column: 4,
  /** Ground sunk less than this behind a crest is treated as seen: the crest's own rounding, not a slope facing away. Map units. */
  seen: 3,
} as const;

export interface Visibility {
  /** For every grid point, how far below the skyline of the nearer ground it is drawn, in map units. 0 where the camera sees it. */
  readonly cover: Float32Array;
  /** The same under any world point, bilinear between the four grid points around it. */
  coverAt(x: number, y: number): number;
  /** True where the ground itself is out of the camera's sight. */
  hidden(x: number, y: number): boolean;
}

export function buildVisibility(field: Heightfield, projection: MapProjection): Visibility {
  const { nx, ny, xs, ys, heights } = field;
  const ax = new Float32Array(nx);
  const ay = new Float32Array(nx);
  const at = { x: 0, y: 0 };

  // The map columns the whole grid falls in. The ends of every row are enough to bound them.
  let minX = Infinity;
  let maxX = -Infinity;
  for (let j = 0; j < ny; j++) {
    for (const i of [0, nx - 1]) {
      projection.project(xs.coords[i], ys.coords[j], heights[j * nx + i], at);
      if (at.x < minX) minX = at.x;
      if (at.x > maxX) maxX = at.x;
    }
  }
  minX -= OCCLUSION.column * 4;
  maxX += OCCLUSION.column * 4;
  const columns = Math.ceil((maxX - minX) / OCCLUSION.column) + 2;
  // The highest place on the map (the smallest y) that ground nearer the camera reaches, per column.
  const horizon = new Float32Array(columns).fill(Infinity);
  const cover = new Float32Array(nx * ny);

  for (let j = ny - 1; j >= 0; j--) {
    const y = ys.coords[j];
    for (let i = 0; i < nx; i++) {
      projection.project(xs.coords[i], y, heights[j * nx + i], at);
      ax[i] = at.x;
      ay[i] = at.y;
      const u = (at.x - minX) / OCCLUSION.column;
      const c = Math.max(0, Math.min(columns - 2, Math.floor(u)));
      const f = Math.max(0, Math.min(1, u - c));
      const a = horizon[c];
      const b = horizon[c + 1];
      // Beside a column no nearer ground has reached, the one that has been reached speaks for both.
      const mark = a === Infinity ? b : b === Infinity ? a : a + (b - a) * f;
      cover[j * nx + i] = mark === Infinity ? 0 : Math.max(0, at.y - mark);
    }
    // This row is nearer than every row still to come: it raises the horizon wherever it stands above it.
    for (let i = 0; i < nx - 1; i++) {
      const x0 = ax[i];
      const x1 = ax[i + 1];
      const lo = Math.min(x0, x1);
      const hi = Math.max(x0, x1);
      const from = Math.max(0, Math.ceil((lo - minX) / OCCLUSION.column));
      const to = Math.min(columns - 1, Math.floor((hi - minX) / OCCLUSION.column));
      const span = x1 - x0;
      for (let c = from; c <= to; c++) {
        const k = Math.abs(span) < 1e-6 ? 0 : (minX + c * OCCLUSION.column - x0) / span;
        const v = ay[i] + (ay[i + 1] - ay[i]) * k;
        if (v < horizon[c]) horizon[c] = v;
      }
    }
  }

  const coverAt = (x: number, y: number): number => {
    const u = xs.index(x);
    const v = ys.index(y);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fx = u - i;
    const fy = v - j;
    const o = j * nx + i;
    const top = cover[o] + (cover[o + 1] - cover[o]) * fx;
    const bottom = cover[o + nx] + (cover[o + nx + 1] - cover[o + nx]) * fx;
    return top + (bottom - top) * fy;
  };
  return { cover, coverAt, hidden: (x, y) => coverAt(x, y) > OCCLUSION.seen };
}
