import type { SpriteSheet } from '../terrain3d/sprites';
import type { Standing } from '../terrain3d/standing';
import type { CameraSolid } from '../terrain3d/structures';
import type { HeightAt, SolidAt } from './rig';
import { crownRadiusAt, treeForm } from './tree-mesh';
import { GIANT, canopyOf, crownFamily } from '../terrain3d/crowns';

const CELL = 64;
export const CAMERA_SOLID_PAD = 24;
/** How far a set camera stands off a crown's boughs. */
export const CROWN_PAD = 16;
const key = (x: number, y: number): number => x * 4096 + y;

/** A tree's trunk to the camera: the wood, not the crown, which thins in the foliage shader as the lens passes. */
const TRUNK = { spruce: 2.5, old: 4.5, pad: 6 } as const;

type Box = CameraSolid & { tree?: boolean };

/**
 * Where the standing trees' crowns are, boughs and all, for a camera set somewhere to look from rather than one
 * following on a boom (which passes through foliage, thinned by the shader): whether a point is inside one, with a
 * margin. A crown is as wide as its boughs reach at that height up the tree (`crownRadiusAt`).
 */
export function crownBlocker(trees: readonly Standing[], ground: HeightAt): (x: number, y: number, h: number, margin: number) => boolean {
  const cells = new Map<number, { x: number; y: number; base: number; height: number; scale: number; name: string; reach: number }[]>();
  for (const tree of trees) {
    const form = treeForm(tree.name);
    if (!form) continue;
    const reach = form.width * 0.5 * form.spread * tree.scale;
    const entry = { x: tree.x, y: tree.y, base: ground(tree.x, tree.y), height: form.height * tree.scale * (tree.rise ?? 1), scale: tree.scale, name: tree.name, reach };
    for (let x = Math.floor((tree.x - reach - CROWN_PAD) / CELL); x <= Math.floor((tree.x + reach + CROWN_PAD) / CELL); x++) {
      for (let y = Math.floor((tree.y - reach - CROWN_PAD) / CELL); y <= Math.floor((tree.y + reach + CROWN_PAD) / CELL); y++) {
        const k = key(x, y);
        const cell = cells.get(k);
        if (cell) cell.push(entry);
        else cells.set(k, [entry]);
      }
    }
  }
  return (x, y, h, margin) => {
    const cell = cells.get(key(Math.floor(x / CELL), Math.floor(y / CELL)));
    if (!cell) return false;
    for (const t of cell) {
      const d = Math.hypot(x - t.x, y - t.y);
      if (d > t.reach + margin) continue;
      // Over the tip by a margin, or under the lowest boughs by one, is clear of it.
      const u = (h - t.base) / t.height;
      const r = Math.max(crownRadiusAt(t.name, u), crownRadiusAt(t.name, u - margin / t.height), crownRadiusAt(t.name, u + margin / t.height)) * t.scale;
      if (r > 0 && d < r + margin) return true;
    }
    return false;
  };
}

/**
 * Spatial index of rendered solids. Of a tree only the trunk is solid here, with a small pad: in close timber a
 * box the width of the crown left the camera no room behind a rider and sent the picture up to the view from above
 * and back, tree after tree. Structures and rock keep their full pad. Asked with `wood` false, standing trees are
 * left out altogether: Moxie's camera looks through timber (see the rig).
 */
export function cameraBlocker(solids: readonly CameraSolid[], trees: readonly Standing[], sheet: SpriteSheet, ground: HeightAt): SolidAt {
  const cells = new Map<number, Box[]>();
  const insert = (solid: Box): void => {
    for (let x = Math.floor((solid.x0 - CAMERA_SOLID_PAD) / CELL); x <= Math.floor((solid.x1 + CAMERA_SOLID_PAD) / CELL); x++) {
      for (let y = Math.floor((solid.y0 - CAMERA_SOLID_PAD) / CELL); y <= Math.floor((solid.y1 + CAMERA_SOLID_PAD) / CELL); y++) {
        const k = key(x, y);
        const cell = cells.get(k);
        if (cell) cell.push(solid);
        else cells.set(k, [solid]);
      }
    }
  };
  for (const solid of solids) insert(solid);
  for (const tree of trees) {
    if (tree.name.startsWith('alpine-')) continue;
    const frame = sheet.frames.get(tree.name);
    if (!frame) continue;
    const giant = canopyOf(tree.name).lift > 0;
    const r = (crownFamily(tree.name) === 'old' ? TRUNK.old : TRUNK.spruce) * Math.min(giant ? 3 : 1.7, tree.scale) * (giant ? GIANT.trunk : 1);
    const base = ground(tree.x, tree.y);
    insert({ x0: tree.x - r, x1: tree.x + r, y0: tree.y - r, y1: tree.y + r, lo: base - 4, hi: base + tree.scale * (tree.rise ?? 1) * frame.h * frame.oy * 0.88, tree: true });
  }
  return (x, y, h, margin, wood = true) => {
    const cell = cells.get(key(Math.floor(x / CELL), Math.floor(y / CELL)));
    if (!cell) return false;
    for (const b of cell) {
      if (b.tree && !wood) continue;
      const pad = b.tree ? Math.min(margin, TRUNK.pad) : margin;
      if (x >= b.x0 - pad && x <= b.x1 + pad && y >= b.y0 - pad && y <= b.y1 + pad && h >= b.lo - pad && h <= b.hi + pad) return true;
    }
    return false;
  };
}
