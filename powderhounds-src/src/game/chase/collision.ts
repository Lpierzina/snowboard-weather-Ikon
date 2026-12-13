import type { SpriteSheet } from '../terrain3d/sprites';
import type { Standing } from '../terrain3d/standing';
import type { CameraSolid } from '../terrain3d/structures';
import type { HeightAt, SolidAt } from './rig';

const CELL = 64;
export const CAMERA_SOLID_PAD = 24;
const key = (x: number, y: number): number => x * 4096 + y;

/** A tree's trunk to the camera: the wood, not the crown, which thins in the foliage shader as the lens passes. */
const TRUNK = { spruce: 2.5, old: 4.5, pad: 6 } as const;

type Box = CameraSolid & { tree?: boolean };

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
    const r = (tree.name === 'old-spruce' ? TRUNK.old : TRUNK.spruce) * Math.min(1.7, tree.scale);
    const base = ground(tree.x, tree.y);
    insert({ x0: tree.x - r, x1: tree.x + r, y0: tree.y - r, y1: tree.y + r, lo: base - 4, hi: base + tree.scale * frame.h * frame.oy * 0.88, tree: true });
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
