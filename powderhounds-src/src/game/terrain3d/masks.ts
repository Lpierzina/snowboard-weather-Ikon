// The shadows of everything that stands on the snow, painted once into a texture the terrain shader
// reads by world position. Each tree, rock, tower and building throws one soft blade away from the sun,
// as long as the sun is low. The mountain's own shadow is not here: that is cast on the height grid.

import { BUILDINGS, WORLD } from '../../sim/resort';
import type { Sun } from './heightfield';
import type { Standing } from './standing';
import type { SpriteSheet } from './sprites';

/** The world rectangle the draped textures cover. */
export const DRAPE = { x: -1000, y: -300, w: WORLD.width + 2000, h: WORLD.height + 700 } as const;

export function paintShade(standing: readonly Standing[], sheet: SpriteSheet, sun: Sun, texel: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(DRAPE.w / texel);
  canvas.height = Math.round(DRAPE.h / texel);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(1 / texel, 1 / texel);
  ctx.translate(-DRAPE.x, -DRAPE.y);

  const flat = Math.hypot(sun.x, sun.y);
  const tx = -sun.x / flat;
  const ty = -sun.y / flat;
  const reachPer = Math.min(2.4, flat / sun.up);
  const blade = (x: number, y: number, half: number, tall: number, strength: number): void => {
    const reach = tall * reachPer;
    const ex = x + tx * reach;
    const ey = y + ty * reach;
    const nx = -ty * half;
    const ny = tx * half;
    ctx.fillStyle = `rgba(255,255,255,${strength})`;
    ctx.beginPath();
    ctx.moveTo(x - nx, y - ny);
    ctx.lineTo(x + nx, y + ny);
    ctx.lineTo(ex + nx * 0.3, ey + ny * 0.3);
    ctx.lineTo(ex - nx * 0.3, ey - ny * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(x, y, half * 1.25, half * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const s of standing) {
    const f = sheet.frames.get(s.name);
    if (!f) continue;
    if (s.fill !== 0) {
      // Filler timber: a short smudge is enough, the stand is a mass from where it is seen.
      if (s.x > DRAPE.x && s.x < DRAPE.x + DRAPE.w && s.y > DRAPE.y && s.y < DRAPE.y + DRAPE.h) blade(s.x, s.y, f.w * 0.24 * s.scale, f.h * 0.5 * s.scale, 0.22);
    } else if (BUILDINGS.some((b) => b.id === s.name) || s.name === 'terminal') {
      blade(s.x, s.y - 14, f.w * 0.36, f.h * 0.42, 0.55);
    } else if (s.name.startsWith('tower')) {
      blade(s.x, s.y, 5, f.h * 0.8, 0.45);
    } else if (s.name.startsWith('rock') || s.name.startsWith('krummholz')) {
      blade(s.x, s.y, f.w * 0.3 * s.scale, f.h * 0.45 * s.scale, 0.42);
    } else {
      blade(s.x, s.y, f.w * 0.26 * s.scale, f.h * 0.74 * s.scale, 0.36);
    }
  }
  return canvas;
}
