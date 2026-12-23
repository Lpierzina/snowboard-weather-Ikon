// How tall the timber stands, for whatever flies over it.
//
// Each of the rules' trees is reckoned at the height the follow camera draws it, or a little over: the camera stands
// every tree of the scenery as one of its kinds, a little bigger or smaller than the scenery says, and about a third
// of them as giants. Which trees are giants, and how tall a giant grows, is decided here, by where the tree stands:
// the camera's stands (game/terrain3d/standing.ts) take it from here, so the two never disagree. How tall each kind
// is drawn is the camera's own business; the numbers here are kept to it by tests/heli-canopy.spec.ts. At the resort
// the camera also stands filler timber round its world that the rules know nothing of: all of that is reckoned as
// tall as the tallest of it.
//
// Pure numbers: no Phaser, no DOM, no WebGL.

import { closestPointOnPolyline, type Vec } from './geometry';
import { withRegion, type RegionTerrain } from './region';
import { hash2 } from './relief';
import { WORLD } from './resort';
import { buildScenery } from './scenery';
import { terrainHeight } from './terrain-height';
import { TIMBERLINE } from './timberline';

/** Which map a tree stands on, for how many of its trees are giants and how tall they grow. */
export type TreeRegion = 'resort' | 'wild' | 'valley' | 'river' | 'titan';

/**
 * The giants in each map's timber: about `share` of its trees (of the kinds that grow giants), `grow` times as tall
 * as the tree they stand in place of. Every tree on the Spruce Line is one, `spruceLine` times as tall, and the
 * timber either side of the Hourglass Timberline, the double black, holds `hourglass` of them within `near` of its
 * line. How much of that growth goes into a giant's girth (`spread`) is the camera's: the rest goes straight up.
 */
export const GIANTS = {
  share: { resort: 0.31, wild: 0.29, valley: 0.33, river: 0.33, titan: 0.33 },
  grow: { resort: [1.5, 2], wild: [1.5, 3], valley: [1.5, 2], river: [1.5, 2], titan: [1.6, 3] },
  spread: 0.35,
  spruceLine: [1.7, 2],
  hourglass: 0.55,
  near: 300,
} as const satisfies { share: Record<TreeRegion, number>; grow: Record<TreeRegion, readonly [number, number]> } & Record<string, unknown>;

/**
 * Whether a tree of a kind that grows giants, standing at `at`, is one, and if it is, how many times as tall as its
 * kind it grows: the same every time it is asked. Null for a tree that is not. `line` marks a Spruce Line tree.
 */
export function giantGrowth(at: Vec, region: TreeRegion, line = false): number | null {
  const ix = Math.round(at.x * 7 + 11);
  const iy = Math.round(at.y * 5 + 3);
  const roll = hash2(ix, iy + 401);
  const share = line ? 1 : region === 'resort' && closestPointOnPolyline(at, TIMBERLINE.line).distance < GIANTS.near ? GIANTS.hourglass : GIANTS.share[region];
  if (roll >= share) return null;
  const [lo, hi] = line ? GIANTS.spruceLine : GIANTS.grow[region];
  return lo + (hi - lo) * hash2(iy + 77, ix + 5);
}

/**
 * How a tree of the scenery is stood: its seed, by where it stands, makes it a young tree under `young`, and draws it
 * `size[0] + size[1] * seed` times as big as the scenery says.
 */
export const STAND = { young: 0.14, size: [0.87, 0.46] } as const;
export const standSeed = (at: Vec): number => hash2(Math.round(at.x * 17), Math.round(at.y * 13));
export const standSize = (seed: number): number => STAND.size[0] + STAND.size[1] * seed;

export const CANOPY = {
  /**
   * Each kind of tree at scale 1, in world units, as the camera draws it before its size: a conifer as the tallest of
   * the spruce, fir and pine it may be drawn as; the old growth; a young tree; the krummholz at the treeline.
   */
  form: { conifer: 82, old: 108, young: 54, alpine: 43 },
  /** The follow camera draws its trees this much taller than the field view does. */
  drawn: 1.15,
  /** The resort's filler timber past its world: the box it stands in, and the tallest of it. */
  skirt: { x0: -3000, x1: 6200, y0: 1780, y1: 6500, tallest: 510 },
  /** The squares the tops are kept in, world units on a side. */
  cell: 40,
} as const;

/** How tall a tree of the scenery stands in the follow camera, a giant at the height it grows to: 0 for a rock. */
export function treeTop(p: { kind: string; pos: Vec; scale: number }, region: TreeRegion): number {
  if (p.kind === 'rock') return 0;
  const seed = standSeed(p.pos);
  const size = p.scale * standSize(seed) * CANOPY.drawn;
  if (p.kind === 'krummholz') return CANOPY.form.alpine * size;
  if (p.kind === 'old-spruce') return CANOPY.form.old * size * (giantGrowth(p.pos, region, region === 'resort') ?? 1);
  if (seed < STAND.young) return CANOPY.form.young * size;
  return CANOPY.form.conifer * size * (giantGrowth(p.pos, region) ?? 1);
}

interface Grid {
  x0: number;
  y0: number;
  cols: number;
  rows: number;
  /** The highest tree top in each square, over the datum: ground plus tree. -Infinity where none stands. */
  tops: Float32Array;
}

const grids = new Map<TreeRegion, Grid>();

function gridOf(region: TreeRegion, terrain: RegionTerrain | null): Grid {
  const known = grids.get(region);
  if (known) return known;
  const props = terrain ? terrain.scenery() : buildScenery();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of props) {
    x0 = Math.min(x0, p.pos.x); y0 = Math.min(y0, p.pos.y);
    x1 = Math.max(x1, p.pos.x); y1 = Math.max(y1, p.pos.y);
  }
  const C = CANOPY.cell;
  if (!props.length) x0 = y0 = x1 = y1 = 0;
  const cols = Math.max(1, Math.floor((x1 - x0) / C) + 1);
  const rows = Math.max(1, Math.floor((y1 - y0) / C) + 1);
  const tops = new Float32Array(cols * rows).fill(-Infinity);
  withRegion(terrain, () => {
    for (const p of props) {
      const tall = treeTop(p, region);
      if (tall <= 0) continue;
      const i = Math.floor((p.pos.x - x0) / C) + Math.floor((p.pos.y - y0) / C) * cols;
      tops[i] = Math.max(tops[i], terrainHeight(p.pos.x, p.pos.y) + tall);
    }
  });
  const grid = { x0, y0, cols, rows, tops };
  grids.set(region, grid);
  return grid;
}

/**
 * The highest tree top over the datum of any tree standing within `reach` of `at`, or a little further: the squares
 * the tops are kept in are counted whole. -Infinity where no tree stands that near. `terrain` is the map's own (null
 * for the resort), the same one its ground is read from.
 */
export function canopyTop(region: TreeRegion, terrain: RegionTerrain | null, at: Vec, reach: number): number {
  const g = gridOf(region, terrain);
  const C = CANOPY.cell;
  let top = -Infinity;
  const c0 = Math.max(0, Math.floor((at.x - reach - g.x0) / C));
  const c1 = Math.min(g.cols - 1, Math.floor((at.x + reach - g.x0) / C));
  const r0 = Math.max(0, Math.floor((at.y - reach - g.y0) / C));
  const r1 = Math.min(g.rows - 1, Math.floor((at.y + reach - g.y0) / C));
  for (let r = r0; r <= r1; r++) {
    // The nearest the square comes to `at`, across and down.
    const sy = g.y0 + r * C;
    const dy = at.y < sy ? sy - at.y : at.y > sy + C ? at.y - sy - C : 0;
    if (dy > reach) continue;
    for (let c = c0; c <= c1; c++) {
      const t = g.tops[c + r * g.cols];
      if (t <= top) continue;
      const sx = g.x0 + c * C;
      const dx = at.x < sx ? sx - at.x : at.x > sx + C ? at.x - sx - C : 0;
      if (dx * dx + dy * dy <= reach * reach) top = t;
    }
  }
  if (region === 'resort') top = Math.max(top, withRegion(null, () => skirtTop(at, reach)));
  return top;
}

/** The resort's filler timber past its world, within `reach` of `at`: as tall as the tallest of it, on the highest snow there. */
function skirtTop(at: Vec, reach: number): number {
  const S = CANOPY.skirt;
  const inside = at.x - reach >= 0 && at.x + reach <= WORLD.width && at.y - reach >= 0 && at.y + reach <= WORLD.height;
  const clear = at.x + reach < S.x0 || at.x - reach > S.x1 || at.y + reach < S.y0 || at.y - reach > S.y1;
  if (inside || clear) return -Infinity;
  let ground = -Infinity;
  for (let k = 0; k <= 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const d = k === 8 ? 0 : reach;
    ground = Math.max(ground, terrainHeight(at.x + Math.cos(a) * d, at.y + Math.sin(a) * d));
  }
  return ground + S.tallest;
}
