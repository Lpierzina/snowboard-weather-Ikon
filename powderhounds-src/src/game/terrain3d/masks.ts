// The shadows of everything that stands on the snow, painted once into a texture the terrain shader
// reads by world position. Each tree, rock and tower throws one soft blade away from the sun, as long as the
// sun is low, and each building and lift canopy throws its plan. The mountain's own shadow is not here: that
// is cast on the height grid.

import { WORLD } from '../../sim/resort';
import type { Sun } from './heightfield';
import type { Standing } from './standing';
import type { SpriteSheet } from './sprites';
import { shadowOutline, type StructureLight, type StructureShadow } from './shadows';

/** The world rectangle the draped textures cover. */
export interface Drape {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const DRAPE = { x: -1000, y: -300, w: WORLD.width + 2000, h: WORLD.height + 700 } as const;

/** Which way shadows fall on the map, and how far they run for each unit of height. */
function castOf(sun: Sun, exaggeration: number): { away: { x: number; y: number }; reachPer: number } {
  const flat = Math.hypot(sun.x, sun.y);
  return { away: { x: flat ? -sun.x / flat : 1, y: flat ? -sun.y / flat : 0 }, reachPer: Math.min(4, flat / sun.up * exaggeration) };
}

/** Every plan shadow as one path, so where two masses' shadows overlap the snow is shaded once. */
function tracePlans(ctx: CanvasRenderingContext2D, structures: readonly StructureShadow[], away: { x: number; y: number }, reachPer: number): boolean {
  let any = false;
  ctx.beginPath();
  for (const s of structures) {
    const outline = shadowOutline(s, away, reachPer);
    if (!outline || outline.length < 3) continue;
    any = true;
    outline.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }
  return any;
}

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

  const { away, reachPer } = castOf(sun, exaggeration);
  const tx = away.x;
  const ty = away.y;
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
      if (s.x > DRAPE.x && s.x < DRAPE.x + DRAPE.w && s.y > DRAPE.y && s.y < DRAPE.y + DRAPE.h) blade(s.x, s.y, f.w * 0.33 * s.scale, f.h * 0.78 * s.scale * (s.rise ?? 1), 0.25, s.fill);
    } else {
      blade(s.x, s.y, f.w * 0.32 * s.scale, f.h * 0.9 * s.scale * (s.rise ?? 1), 0.37, 0);
    }
  }
  for (const s of structures) if (!s.rect) blade(s.x, s.y, s.half, s.height, 0.48, 0);
  if (tracePlans(ctx, structures, away, reachPer)) {
    ctx.fillStyle = 'rgba(255,0,0,0.48)';
    ctx.fill();
  }
  return canvas;
}

/**
 * What the built mountain does to the snow, painted onto the draped surface (the canvas paintSurface made, at
 * the same `texel`): the warm pool of light at each door, and with `cast` the shadows of the buildings, lift
 * canopies and towers. The Dimensional Map has a shade texture for its shadows and takes only the light; the
 * follow camera has none, so its shadows go here.
 */
export function paintStructureGround(canvas: HTMLCanvasElement, structures: readonly StructureShadow[], lights: readonly StructureLight[], sun: Sun, texel: number, cast: boolean, drape: Drape = DRAPE): void {
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.save();
  ctx.scale(1 / texel, 1 / texel);
  ctx.translate(-drape.x, -drape.y);
  if (cast) {
    const { away, reachPer } = castOf(sun, 1);
    if (tracePlans(ctx, structures, away, reachPer)) {
      ctx.fillStyle = 'rgba(46,70,112,0.36)';
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(46,70,112,0.26)';
    for (const s of structures) {
      if (s.rect) continue;
      const reach = s.height * reachPer;
      const nx = -away.y * s.half;
      const ny = away.x * s.half;
      ctx.beginPath();
      ctx.moveTo(s.x - nx, s.y - ny);
      ctx.lineTo(s.x + nx, s.y + ny);
      ctx.lineTo(s.x + away.x * reach + nx * 0.6, s.y + away.y * reach + ny * 0.6);
      ctx.lineTo(s.x + away.x * reach - nx * 0.6, s.y + away.y * reach - ny * 0.6);
      ctx.closePath();
      ctx.fill();
    }
  }
  for (const light of lights) {
    const pool = ctx.createRadialGradient(light.x, light.y, 0, light.x, light.y, light.radius);
    pool.addColorStop(0, `rgba(255,198,120,${(0.5 * light.strength).toFixed(3)})`);
    pool.addColorStop(0.55, `rgba(255,186,104,${(0.22 * light.strength).toFixed(3)})`);
    pool.addColorStop(1, 'rgba(255,180,96,0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.arc(light.x, light.y, light.radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
