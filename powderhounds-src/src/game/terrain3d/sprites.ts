// Crown cutouts share one small mipmapped texture, separate from the Classic and field sprite atlas.

import { GIANT, crown, crownFamily, tallName } from './crowns';

export interface SheetFrame {
  /** Texture rectangle, 0..1. */
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  /** Size in world units at scale 1, and the ground contact point as a fraction of it. */
  w: number;
  h: number;
  oy: number;
}

export interface SpriteSheet {
  canvas: HTMLCanvasElement;
  frames: Map<string, SheetFrame>;
}

const PLAIN = ['spruce-0', 'spruce-1', 'fir-0', 'fir-1', 'pine-0', 'pine-1', 'old-spruce', 'young-0', 'young-1', 'alpine-0', 'alpine-1'];
/** Every tree, and the giants of the kinds that grow them. */
const TREES = [...PLAIN, ...PLAIN.filter((name) => GIANT.families.includes(crownFamily(name))).map(tallName)];

const GUTTER = 12;
const WIDTH = 1024;

export function buildSpriteSheet(): SpriteSheet {
  const defs = TREES.map((name) => {
    const tree = crown(name);
    if (!tree) throw new Error(`Missing crown ${name}`);
    return { name, ...tree };
  }).sort((a, b) => b.canvas.height - a.canvas.height);
  const spots: (typeof defs[number] & { x: number; y: number })[] = [];
  let x = GUTTER;
  let y = GUTTER;
  let shelf = 0;
  for (const d of defs) {
    if (x + d.canvas.width + GUTTER > WIDTH) {
      x = GUTTER;
      y += shelf + GUTTER;
      shelf = 0;
    }
    spots.push({ ...d, x, y });
    x += d.canvas.width + GUTTER;
    shelf = Math.max(shelf, d.canvas.height);
  }
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  // A power of two, so every mip level is well defined on any driver.
  canvas.height = 2 ** Math.ceil(Math.log2(y + shelf + GUTTER));
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const frames = new Map<string, SheetFrame>();
  for (const s of spots) {
    ctx.drawImage(s.canvas, s.x, s.y);
    frames.set(s.name, {
      u0: s.x / canvas.width,
      v0: s.y / canvas.height,
      u1: (s.x + s.canvas.width) / canvas.width,
      v1: (s.y + s.canvas.height) / canvas.height,
      w: s.w,
      h: s.h,
      oy: s.oy,
    });
  }
  return { canvas, frames };
}
