import type { SpriteSheet } from '../terrain3d/sprites';
import type { Standing } from '../terrain3d/standing';
import type { CameraSolid } from '../terrain3d/structures';
import type { HeightAt, SolidAt } from './rig';

const CELL = 64;
export const CAMERA_SOLID_PAD = 24;
const key = (x: number, y: number): number => x * 4096 + y;

/** Spatial index of rendered solids. Only tree trunks are solid here; crowns may thin in the foliage shader. */
export function cameraBlocker(solids: readonly CameraSolid[], trees: readonly Standing[], sheet: SpriteSheet, ground: HeightAt): SolidAt {
  const cells = new Map<number, CameraSolid[]>();
  const insert = (solid: CameraSolid): void => {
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
    const r = (tree.name === 'old-spruce' ? 8 : 4) * Math.min(1.7, tree.scale);
    const base = ground(tree.x, tree.y);
    insert({ x0: tree.x - r, x1: tree.x + r, y0: tree.y - r, y1: tree.y + r, lo: base - 4, hi: base + tree.scale * frame.h * frame.oy * 0.88 });
  }
  return (x, y, h, margin) => {
    const cell = cells.get(key(Math.floor(x / CELL), Math.floor(y / CELL)));
    if (!cell) return false;
    for (const b of cell) {
      if (x >= b.x0 - margin && x <= b.x1 + margin && y >= b.y0 - margin && y <= b.y1 + margin && h >= b.lo - margin && h <= b.hi + margin) return true;
    }
    return false;
  };
}
