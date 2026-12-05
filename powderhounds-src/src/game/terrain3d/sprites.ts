// Crown cutouts share one small mipmapped texture, separate from the Classic and field sprite atlas.

import { SUPERSAMPLE, spriteCanvas, type Frame } from "../art/atlas";
import { crown } from './crowns';

export interface SheetFrame {
  /** Texture rectangle, 0..1. */
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  /** Size in world units at scale 1, and the ground contact point as a fraction of it. */
  w: number;
  h: number;
  ox: number;
  oy: number;
}

export interface SpriteSheet {
  canvas: HTMLCanvasElement;
  frames: Map<string, SheetFrame>;
}

const TREES = ['spruce-0', 'spruce-1', 'fir-0', 'fir-1', 'pine-0', 'pine-1', 'old-spruce', 'young-0', 'young-1', 'alpine-0', 'alpine-1'];

const PLACES = ['base-lodge', 'patrol-hut', 'aid-station', 'timberline-cache', 'ridge-cannon', 'terminal', 'tower-1', 'tower-2', 'tower-3', 'tower-4', 'tower-5'];
export const SHEET_SPRITES: readonly string[] = [...TREES, ...PLACES];

const GUTTER = 12;
const WIDTH = 2048;

export function buildSpriteSheet(atlasFrames: readonly Frame[]): SpriteSheet {
  const defs = [...SHEET_SPRITES, "rock-0", "rock-1"].map((name) => {
    const tree = crown(name);
    if (tree) return { name, ...tree };
    const f = atlasFrames.find((frame) => frame.name === name);
    if (!f) throw new Error(`Missing sprite ${name}`);
    return { name, canvas: spriteCanvas(name, SUPERSAMPLE), w: f.w / SUPERSAMPLE, h: f.h / SUPERSAMPLE, ox: f.ox, oy: f.oy };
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
      ox: s.ox,
      oy: s.oy,
    });
  }
  return { canvas, frames };
}
