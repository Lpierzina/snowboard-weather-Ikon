// The handful of sprites the Dimensional Map stands on the terrain: trees, rocks, buildings and lift
// towers. They are the same drawings the field view uses, repacked on their own sheet with wide
// gutters so the sheet can be mipmapped without one sprite bleeding into the next.

import type { Frame } from '../art/atlas';
import { SUPERSAMPLE, spriteCanvas } from '../art/atlas';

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

const TREES = ['spruce-0', 'spruce-1', 'fir-0', 'fir-1', 'pine-0', 'pine-1', 'old-spruce', 'krummholz-0', 'krummholz-1', 'rock-0', 'rock-1'];
const PLACES = ['base-lodge', 'patrol-hut', 'aid-station', 'timberline-cache', 'ridge-cannon', 'terminal', 'tower-1', 'tower-2', 'tower-3', 'tower-4', 'tower-5'];
export const SHEET_SPRITES: readonly string[] = [...TREES, ...PLACES];

const GUTTER = 12;
const WIDTH = 2048;

export function buildSpriteSheet(atlasFrames: readonly Frame[]): SpriteSheet {
  const defs = SHEET_SPRITES.map((name) => {
    const f = atlasFrames.find((frame) => frame.name === name);
    if (!f) throw new Error(`Missing sprite ${name}`);
    return { name, f, w: f.w, h: f.h };
  }).sort((a, b) => b.h - a.h);
  const spots: { name: string; x: number; y: number; f: Frame }[] = [];
  let x = GUTTER;
  let y = GUTTER;
  let shelf = 0;
  for (const d of defs) {
    if (x + d.w + GUTTER > WIDTH) {
      x = GUTTER;
      y += shelf + GUTTER;
      shelf = 0;
    }
    spots.push({ name: d.name, x, y, f: d.f });
    x += d.w + GUTTER;
    shelf = Math.max(shelf, d.h);
  }
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  // A power of two, so every mip level is well defined on any driver.
  canvas.height = 2 ** Math.ceil(Math.log2(y + shelf + GUTTER));
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const frames = new Map<string, SheetFrame>();
  for (const s of spots) {
    ctx.drawImage(spriteCanvas(s.name, SUPERSAMPLE), s.x, s.y);
    frames.set(s.name, {
      u0: s.x / canvas.width,
      v0: s.y / canvas.height,
      u1: (s.x + s.f.w) / canvas.width,
      v1: (s.y + s.f.h) / canvas.height,
      w: s.f.w / SUPERSAMPLE,
      h: s.f.h / SUPERSAMPLE,
      ox: s.f.ox,
      oy: s.f.oy,
    });
  }
  return { canvas, frames };
}
