// The mountain as a grid of heights: `terrainHeight` sampled once, so the renderer can build a mesh
// from it and the map projection can ask for the height under any point without paying for the
// relief again. Fine cells over the resort, coarse cells over the foothills around it.
// Pure numbers: no Phaser, no DOM, no WebGL.

import { rockAt, terrainHeight } from '../../sim/terrain-height';
import { WORLD } from '../../sim/resort';

/** How far the modelled mountain runs past the world rectangle, in world units. The foothills are scenery. */
export const SKIRT = { left: 2800, right: 2800, top: 900, bottom: 1500 } as const;
/** Fine cells cover the resort and this much around it. */
const FINE_PAD = { x: 400, top: 300, bottom: 200 } as const;
export const CELL = { fine: 12, coarse: 30 } as const;

/** One axis of the grid: coarse cells, then fine cells, then coarse cells again. */
export class Axis {
  readonly coords: Float32Array;
  private readonly nA: number;
  private readonly nB: number;
  private readonly nC: number;

  constructor(
    readonly lo: number,
    private readonly fineLo: number,
    private readonly fineHi: number,
    readonly hi: number,
    fine: number,
    coarse: number,
  ) {
    // Each stretch is cut into whole cells, so the cell sizes asked for are approximate.
    this.nA = Math.max(1, Math.round((fineLo - lo) / coarse));
    this.nB = Math.max(1, Math.round((fineHi - fineLo) / fine));
    this.nC = Math.max(1, Math.round((hi - fineHi) / coarse));
    const n = this.nA + this.nB + this.nC + 1;
    this.coords = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.coords[i] =
        i <= this.nA ? lo + ((fineLo - lo) * i) / this.nA : i <= this.nA + this.nB ? fineLo + ((fineHi - fineLo) * (i - this.nA)) / this.nB : fineHi + ((hi - fineHi) * (i - this.nA - this.nB)) / this.nC;
    }
  }

  get count(): number {
    return this.coords.length;
  }

  /** Where `v` falls along the axis, as a fractional index, clamped to its ends. */
  index(v: number): number {
    const at =
      v <= this.fineLo
        ? ((v - this.lo) / (this.fineLo - this.lo)) * this.nA
        : v <= this.fineHi
          ? this.nA + ((v - this.fineLo) / (this.fineHi - this.fineLo)) * this.nB
          : this.nA + this.nB + ((v - this.fineHi) / (this.hi - this.fineHi)) * this.nC;
    return Math.max(0, Math.min(this.coords.length - 1.0001, at));
  }
}

export interface Heightfield {
  xs: Axis;
  ys: Axis;
  nx: number;
  ny: number;
  /** Height at each grid vertex, row by row, in metres. */
  heights: Float32Array;
  /** Bare rock at each vertex, 0..255. */
  rock: Uint8Array;
  minHeight: number;
  maxHeight: number;
  /** Height under any world point, bilinear between the four vertices around it. */
  sample(x: number, y: number): number;
}

/**
 * The rectangle a grid is laid over: a mountain's own world, the scenery skirt round it, the band of fine cells
 * and the two cell sizes. The resort's is the default; another region brings its own, in its own coordinates.
 */
export interface FieldFrame {
  width: number;
  height: number;
  skirt: { left: number; right: number; top: number; bottom: number };
  pad: { x: number; top: number; bottom: number };
  cell: { fine: number; coarse: number };
}

export const RESORT_FRAME: FieldFrame = { width: WORLD.width, height: WORLD.height, skirt: SKIRT, pad: FINE_PAD, cell: CELL };

export function buildHeightfield(height: (x: number, y: number) => number = terrainHeight, rock: (x: number, y: number) => number = rockAt, frame: FieldFrame = RESORT_FRAME): Heightfield {
  const { width, skirt, pad, cell } = frame;
  const xs = new Axis(-skirt.left, -pad.x, width + pad.x, width + skirt.right, cell.fine, cell.coarse);
  const ys = new Axis(-skirt.top, -pad.top, frame.height + pad.bottom, frame.height + skirt.bottom, cell.fine, cell.coarse);
  const nx = xs.count;
  const ny = ys.count;
  const heights = new Float32Array(nx * ny);
  const rocks = new Uint8Array(nx * ny);
  let minHeight = Infinity;
  let maxHeight = -Infinity;
  for (let j = 0; j < ny; j++) {
    const y = ys.coords[j];
    for (let i = 0; i < nx; i++) {
      const x = xs.coords[i];
      const h = height(x, y);
      heights[j * nx + i] = h;
      rocks[j * nx + i] = Math.round(Math.max(0, Math.min(1, rock(x, y))) * 255);
      if (h < minHeight) minHeight = h;
      if (h > maxHeight) maxHeight = h;
    }
  }
  const sample = (x: number, y: number): number => {
    const u = xs.index(x);
    const v = ys.index(y);
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fx = u - i;
    const fy = v - j;
    const at = j * nx + i;
    const top = heights[at] + (heights[at + 1] - heights[at]) * fx;
    const bottom = heights[at + nx] + (heights[at + nx + 1] - heights[at + nx]) * fx;
    return top + (bottom - top) * fy;
  };
  return { xs, ys, nx, ny, heights, rock: rocks, minHeight, maxHeight, sample };
}

export interface Shading {
  /** Unit normals as signed bytes, three per vertex: east, up, south. Taken on the exaggerated relief. */
  normals: Int8Array;
  /** 255 on open ground, lower in hollows and at the foot of walls. */
  occlusion: Uint8Array;
  /** 255 where the sun reaches the ground, 0 in the shadow the mountain throws on itself, soft between. */
  sunlight: Uint8Array;
}

/** Where the sun is: a unit vector pointing at it, as east, up and south. */
export interface Sun {
  x: number;
  up: number;
  y: number;
}

/** Normals and a cheap ambient occlusion for every vertex. `exaggeration` is the vertical scale the map is drawn at. */
export function shadeHeightfield(field: Heightfield, exaggeration: number, sun: Sun): Shading {
  const { nx, ny, heights, xs, ys } = field;
  const normals = new Int8Array(nx * ny * 3);
  for (let j = 0; j < ny; j++) {
    const j0 = Math.max(0, j - 1);
    const j1 = Math.min(ny - 1, j + 1);
    const dy = ys.coords[j1] - ys.coords[j0];
    for (let i = 0; i < nx; i++) {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(nx - 1, i + 1);
      const dx = xs.coords[i1] - xs.coords[i0];
      const gx = ((heights[j * nx + i1] - heights[j * nx + i0]) / dx) * exaggeration;
      const gy = ((heights[j1 * nx + i] - heights[j0 * nx + i]) / dy) * exaggeration;
      const len = Math.hypot(gx, 1, gy);
      const at = (j * nx + i) * 3;
      normals[at] = Math.round((-gx / len) * 127);
      normals[at + 1] = Math.round((1 / len) * 127);
      normals[at + 2] = Math.round((-gy / len) * 127);
    }
  }

  // Occlusion: how far a vertex sits below the average of the ground around it. Two box blurs, by index,
  // so the reach is about 60 m over the resort and wider over the foothills, where nobody looks closely.
  const blur = (src: Float32Array, r: number): Float32Array => {
    const tmp = new Float32Array(nx * ny);
    const out = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) {
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += src[j * nx + Math.max(0, Math.min(nx - 1, i))];
      for (let i = 0; i < nx; i++) {
        tmp[j * nx + i] = sum / (2 * r + 1);
        sum += src[j * nx + Math.min(nx - 1, i + r + 1)] - src[j * nx + Math.max(0, i - r)];
      }
    }
    for (let i = 0; i < nx; i++) {
      let sum = 0;
      for (let j = -r; j <= r; j++) sum += tmp[Math.max(0, Math.min(ny - 1, j)) * nx + i];
      for (let j = 0; j < ny; j++) {
        out[j * nx + i] = sum / (2 * r + 1);
        sum += tmp[Math.min(ny - 1, j + r + 1) * nx + i] - tmp[Math.max(0, j - r) * nx + i];
      }
    }
    return out;
  };
  const near = blur(heights, 3);
  const wide = blur(heights, 9);
  const occlusion = new Uint8Array(nx * ny);
  for (let k = 0; k < nx * ny; k++) {
    const hollow = Math.max(0, near[k] - heights[k]) / 26 + Math.max(0, wide[k] - heights[k]) / 90;
    occlusion[k] = Math.round(255 * Math.max(0.25, 1 - Math.min(0.75, hollow * 0.55)));
  }
  return { normals, occlusion, sunlight: castShadows(field, exaggeration, sun) };
}

/**
 * The shadow the relief throws on itself. From every vertex a line is walked toward the sun; how far
 * the ground rises above that line, against how far away it does so, gives a shadow with a soft edge
 * that widens with distance from whatever casts it.
 */
function castShadows(field: Heightfield, exaggeration: number, sun: Sun): Uint8Array {
  const { nx, ny, heights, xs, ys } = field;
  const out = new Uint8Array(nx * ny);
  const flat = Math.hypot(sun.x, sun.y);
  const dx = sun.x / flat;
  const dy = sun.y / flat;
  // Metres the sun's ray climbs per metre travelled over the ground, on the relief as it is drawn.
  const climb = sun.up / flat / exaggeration;
  const top = field.maxHeight;
  const softness = 0.3;
  for (let j = 0; j < ny; j++) {
    const y = ys.coords[j];
    for (let i = 0; i < nx; i++) {
      const x = xs.coords[i];
      const h = heights[j * nx + i];
      let lit = 1;
      let step = 10;
      for (let d = 14; d < 2600; d += step) {
        const ray = h + 3 + d * climb;
        if (ray > top) break;
        const px = x + dx * d;
        const py = y + dy * d;
        if (px < xs.lo || px > xs.hi || py < ys.lo || py > ys.hi) break;
        const over = (field.sample(px, py) - ray) / d;
        const here = 0.5 - over / softness;
        if (here < lit) {
          lit = here;
          if (lit <= 0) break;
        }
        step *= 1.07;
      }
      out[j * nx + i] = Math.round(255 * Math.max(0, Math.min(1, lit)));
    }
  }
  return out;
}
