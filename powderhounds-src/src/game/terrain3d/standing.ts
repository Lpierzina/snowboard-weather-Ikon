// The gameplay trees and the visual-only timber between them. The world coordinates of the
// gameplay scenery are never moved. Buildings, the lift and boulders are handled by structures.ts.
// Pure numbers: no Phaser, no DOM, no WebGL.

import { closestPointOnPolyline, dist } from '../../sim/geometry';
import type { Vec } from '../../sim/geometry';
import { fbm, forestDensity, hash2, smoothstep } from '../../sim/relief';
import { DRONE_PAD, LANDMARKS, LIFT, NODES, WORLD, inBuilding, openSnow, routeClearance, treelineY } from '../../sim/resort';
import { signClearing } from '../../sim/wayfinding';
import type { Prop } from '../../sim/scenery';
import { treeFrame } from '../art/species';
import { TIMBERLINE } from '../../sim/timberline';
import { OBSTACLE, trunkRadius } from '../../sim/obstacles';
import { FIGURE } from '../figure-scale';
import { CROWN_FORMS, GIANT, crownFamily, tallName } from './crowns';
import { SKIRT, type Heightfield } from './heightfield';

export interface Standing {
  /** Sprite name on the terrain sheet. */
  name: string;
  x: number;
  y: number;
  /** How big the tree is across. */
  scale: number;
  /** A giant's height over and above `scale` (1, or left out, for any other tree): see `giantOf`. */
  rise?: number;
  /**
   * 0 for what the game itself places. 1 and 2 are filler
   * timber, drawn only while the map is zoomed out; 2 is left out at low detail.
   */
  fill: 0 | 1 | 2;
}

/** Which map a tree stands on, for how many of its trees are giants and how tall they grow. */
export type TreeRegion = 'resort' | 'wild' | 'valley' | 'river' | 'titan';

/**
 * The giants in each map's timber: about `share` of its trees (of the kinds that grow giants, GIANT.families in
 * crowns.ts), `grow` times as tall as the tree they stand in place of. A giant grows `spread` of that in girth and
 * crown, the rest straight up: it stands as tall as `grow` says and stays slender, its trunk no thicker than the
 * trunk a rider hits there (the rules' own, sim/obstacles.ts, which a giant does not change). Every tree on the
 * Spruce Line is one, and the timber either side of the Hourglass Timberline, the double black, holds `hourglass`
 * of them within `near` of its line.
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
 * Whether the tree a map stands at a point is a giant, and if it is, the giant: the same everywhere it is asked
 * (the follow camera, the Dimensional Map, the squirrels' perches), by where it stands. `line` marks a Spruce Line
 * tree. The rules' trees are where they were; only how one is drawn changes.
 */
export function giantOf(tree: { name: string; x: number; y: number; scale: number }, region: TreeRegion, line = false, hit = OBSTACLE.trunk * 0.85): { name: string; scale: number; rise: number } {
  const plain = { name: tree.name, scale: tree.scale, rise: 1 };
  const family = crownFamily(tree.name);
  if (!GIANT.families.includes(family)) return plain;
  const ix = Math.round(tree.x * 7 + 11);
  const iy = Math.round(tree.y * 5 + 3);
  const roll = hash2(ix, iy + 401);
  const share = line ? 1 : region === 'resort' && closestPointOnPolyline(tree, TIMBERLINE.line).distance < GIANTS.near ? GIANTS.hourglass : GIANTS.share[region];
  if (roll >= share) return plain;
  const [lo, hi] = line ? GIANTS.spruceLine : GIANTS.grow[region];
  const grow = lo + (hi - lo) * hash2(iy + 77, ix + 5);
  // No wider at the roots, in the follow camera, than the trunk the rules have a rider hit (`hit`): what growth
  // that leaves out of its girth goes into its height.
  const roots = Math.max(1.1, CROWN_FORMS[family].height * 0.022) * GIANT.trunk * GIANT.flare * FIGURE.trees;
  const across = Math.max(1, Math.min(1 + (grow - 1) * GIANTS.spread, hit / (roots * tree.scale)));
  return { name: tallName(tree.name), scale: tree.scale * across, rise: grow / across };
}

/** How far the filler trees are spaced, inside the resort and out in the foothills, and how close one may stand to a tree the game placed. */
const FILL = { inside: 43, outside: 62, clear: 24 } as const;

/**
 * How thick the timber stands at a point, 0..1: the relief's own forest, broken into stands and
 * meadows out in the foothills, where the relief only says "forest".
 */
export function timber(x: number, y: number): number {
  const density = forestDensity(x, y);
  if (density <= 0) return 0;
  const inside = x > 0 && x < WORLD.width && y < WORLD.height - 100;
  const stand = smoothstep(-0.25, 0.12, fbm(x / 470 + 9.3, y / 530 + 3.2));
  const lower = smoothstep(25, 410, y - treelineY(x));
  return density * lower * (inside ? 0.48 + 0.48 * stand : 0.22 + 0.73 * stand);
}

const PLACES: readonly Vec[] = (['bench-lz', 'bowl-bench', 'glades-gate', 'hourglass-toe', 'summit-station', 'ridge-cannon'] as const).map((id) => LANDMARKS[id].pos);

function nearPlace(p: Vec): boolean {
  if (inBuilding(p, 90)) return true;
  for (const place of PLACES) if (dist(p, place) < 100) return true;
  if (Math.abs(p.x - DRONE_PAD.pos.x) < 70 && p.y > DRONE_PAD.pos.y - 50 && p.y < DRONE_PAD.pos.y + 150) return true;
  return dist(p, NODES.plaza) < 220 || dist(p, LIFT.base) < 140;
}

export function buildStanding(props: readonly Prop[], field: Heightfield): Standing[] {
  const out: Standing[] = [];

  // The game's own scenery, tree for tree.
  const cell = 64;
  const taken = new Map<number, Vec[]>();
  const key = (x: number, y: number): number => Math.floor(x / cell) * 4096 + Math.floor(y / cell);
  for (const p of props) {
    if (p.kind === 'rock') continue;
    const seed = hash2(Math.round(p.pos.x * 17), Math.round(p.pos.y * 13));
    const name = p.kind === 'old-spruce' ? 'old-spruce'
      : p.kind === 'krummholz' ? `alpine-${p.variant}`
      : seed < 0.14 ? `young-${p.variant}` : treeFrame(p.pos, p.variant);
    const tree = { name, x: p.pos.x, y: p.pos.y, scale: p.scale * (0.87 + 0.46 * seed) };
    out.push({ ...tree, ...giantOf(tree, 'resort', p.kind === 'old-spruce', trunkRadius(p)), fill: 0 });
    if (p.kind === 'krummholz') continue;
    const k = key(p.pos.x, p.pos.y);
    const list = taken.get(k);
    if (list) list.push(p.pos);
    else taken.set(k, [p.pos]);
  }
  const crowded = (p: Vec): boolean => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = taken.get(key(p.x + dx * cell, p.y + dy * cell));
        if (list) for (const q of list) if (dist(p, q) < FILL.clear) return true;
      }
    }
    return false;
  };

  // Filler timber: the stands between the game's trees, and the foothills around the resort.
  const x0 = -SKIRT.left + 60;
  const x1 = WORLD.width + SKIRT.right - 60;
  const y1 = WORLD.height + SKIRT.bottom - 40;
  let row = 0;
  for (let gy = 1780; gy < y1; row++) {
    const inResortRow = gy < 4700;
    for (let gx = x0; gx < x1; ) {
      const inside = inResortRow && gx > -44 && gx < WORLD.width + 44;
      const step = inside ? FILL.inside : FILL.outside;
      const ix = Math.round(gx);
      const iy = Math.round(gy);
      const p = { x: gx + (hash2(ix, iy) - 0.5) * step * 1.1 + (row % 2) * step * 0.46, y: gy + (hash2(iy, ix + 91) - 0.5) * step * 0.96 };
      gx += step;
      const density = timber(p.x, p.y);
      const roll = hash2(ix + 17, iy + 53);
      if (roll > density * 0.96) continue;
      if (p.x > 0 && p.x < WORLD.width && p.y < WORLD.height) {
        if (routeClearance(p) > -18 || openSnow(p, 0) || nearPlace(p) || crowded(p) || signClearing(p)) continue;
        if (p.y > 4250 && roll > 0.23) continue;
      }
      const h = field.sample(p.x, p.y);
      if (Math.max(Math.abs(h - field.sample(p.x + 19, p.y)), Math.abs(h - field.sample(p.x, p.y + 19))) > 26) continue;
      const size = hash2(ix + 5, iy + 29);
      const variant = Math.floor(hash2(ix + 3, iy + 7) * 2);
      const treeline = p.y < treelineY(p.x) + 145;
      const name = treeline ? `alpine-${variant}` : size > 0.94 ? 'old-spruce' : size < 0.16 ? `young-${variant}` : treeFrame(p, variant);
      const tree = { name, x: p.x, y: p.y, scale: 0.92 + 0.36 * density + 0.76 * size * size };
      out.push({ ...tree, ...giantOf(tree, 'resort'), fill: roll < density * 0.59 ? 1 : 2 });
    }
    gy += gy < 4700 ? FILL.inside * 0.8 : FILL.outside * 0.8;
  }

  // Far to near: with the camera south of the mountain looking north, that is north to south.
  out.sort((a, b) => a.y - b.y);
  return out;
}
