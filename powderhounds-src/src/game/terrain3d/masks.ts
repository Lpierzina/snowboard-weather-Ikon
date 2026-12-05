// The shadows of everything that stands on the snow, painted once into a texture the terrain shader
// reads by world position. Each tree, rock, tower and building throws one soft blade away from the sun,
// as long as the sun is low. The mountain's own shadow is not here: that is cast on the height grid.

import { WORLD } from '../../sim/resort';
import type { Sun } from './heightfield';
import type { Standing } from './standing';
import type { SpriteSheet } from './sprites';
import type { StructureShadow } from './structures';

/** The world rectangle the draped textures cover. */
export const DRAPE = { x: -1000, y: -300, w: WORLD.width + 2000, h: WORLD.height + 700 } as const;

export function paintShade(standing: readonly Standing[], sheet: SpriteSheet, structures: readonly StructureShadow[], sun: Sun, texel: number, exaggeration: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(DRAPE.w / texel);
  canvas.height = Math.round(DRAPE.h / texel);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Independent channels let zoom and Low detail remove the corresponding filler shadow along
  // with the tree. Additive paint keeps another group from wiping out the channel beneath it.
  ctx.globalCompositeOperation = 'lighter';
  ctx.scale(1 / texel, 1 / texel);
  ctx.translate(-DRAPE.x, -DRAPE.y);

  const flat = Math.hypot(sun.x, sun.y);
  const tx = flat ? -sun.x / flat : 1;
  const ty = flat ? -sun.y / flat : 0;
  const reachPer = Math.min(4, flat / sun.up * exaggeration);
  const blade = (x: number, y: number, half: number, tall: number, strength: number, channel: 0 | 1 | 2): void => {
    const reach = tall * reachPer;
    const ex = x + tx * reach;
    const ey = y + ty * reach;
    const nx = -ty * half;
    const ny = tx * half;
    ctx.fillStyle = `rgba(${channel === 0 ? 255 : 0},${channel === 1 ? 255 : 0},${channel === 2 ? 255 : 0},${strength})`;
    ctx.beginPath();
    ctx.moveTo(x - nx, y - ny);
    ctx.lineTo(x + nx, y + ny);
    ctx.quadraticCurveTo(x + tx * reach * 0.72 + nx * 0.70, y + ty * reach * 0.72 + ny * 0.70, ex, ey);
    ctx.quadraticCurveTo(x + tx * reach * 0.72 - nx * 0.70, y + ty * reach * 0.72 - ny * 0.70, x - nx, y - ny);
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
      if (s.x > DRAPE.x && s.x < DRAPE.x + DRAPE.w && s.y > DRAPE.y && s.y < DRAPE.y + DRAPE.h) blade(s.x, s.y, f.w * 0.33 * s.scale, f.h * 0.78 * s.scale, 0.25, s.fill);
    } else {
      blade(s.x, s.y, f.w * 0.32 * s.scale, f.h * 0.9 * s.scale, 0.37, 0);
    }
  }
  for (const s of structures) blade(s.x, s.y, s.half, s.height, 0.48, 0);
  return canvas;
}
