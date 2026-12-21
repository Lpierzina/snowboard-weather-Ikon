// Dimensional-only foliage atlas. These are small, mipmapped cutouts for vertical tree cards,
// painted in broad shaded branch volumes so they keep a recognizable crown at overview scale.
import { hash2 } from '../../sim/relief';

export type Crown = { width: number; height: number; tiers: number; spread: number; snow: number; green: number };
/** Each kind of tree at scale 1, in world units: the cutouts here and the solid trees near the camera (chase/tree-mesh.ts) are both built from these. */
export const CROWN_FORMS: Readonly<Record<string, Crown>> = {
  spruce: { width: 43, height: 82, tiers: 9, spread: 0.84, snow: 0.46, green: 0 },
  fir: { width: 53, height: 72, tiers: 7, spread: 1, snow: 0.64, green: 1 },
  pine: { width: 49, height: 65, tiers: 7, spread: 0.88, snow: 0.29, green: 2 },
  old: { width: 54, height: 108, tiers: 11, spread: 0.88, snow: 0.44, green: 0 },
  young: { width: 36, height: 54, tiers: 6, spread: 0.91, snow: 0.33, green: 1 },
  alpine: { width: 48, height: 43, tiers: 6, spread: 0.91, snow: 0.47, green: 2 },
};

/**
 * A giant: the same kind of tree grown old and tall. Its lower trunk is bare, the boughs there long since dead to
 * stubs, and its crown is lifted clear of the snow (`lift` of its height), so a rider skis and a machine drives under
 * the boughs. Its crown is `narrow` as wide for its kind and its boughs are shortened by `bough` of the lift, as its
 * tiers stand closer. Its trunk is `trunk` as thick for its height, with a root flare `flare` wider at the snow (the
 * stand sees that a giant's trunk is never drawn wider than the trunk a rider hits: standing.ts). Named with
 * `prefix` before the tree it is a giant of: 'tall-spruce-1'. Only these families grow giants.
 */
export const GIANT = { prefix: 'tall-', lift: 0.45, narrow: 0.92, bough: 0.5, trunk: 0.85, flare: 1.3, families: ['spruce', 'fir', 'pine', 'old'] as readonly string[] } as const;

/** A tree's name as its plain kind, and how far its crown is lifted (0 for any tree but a giant). */
export function canopyOf(name: string): { base: string; lift: number; narrow: number } {
  return name.startsWith(GIANT.prefix) ? { base: name.slice(GIANT.prefix.length), lift: GIANT.lift, narrow: GIANT.narrow } : { base: name, lift: 0, narrow: 1 };
}

export const tallName = (name: string): string => (name.startsWith(GIANT.prefix) ? name : GIANT.prefix + name);

/** The family a tree's name is of: 'old-spruce' is the old growth, 'tall-fir-1' a fir. */
export function crownFamily(name: string): string {
  const { base } = canopyOf(name);
  return base === 'old-spruce' ? 'old' : base.split('-')[0];
}

export const CROWN_GREENS: readonly (readonly string[])[] = [
  ['#172a2b', '#27423c', '#426052', '#63806b'],
  ['#192e29', '#324b39', '#4b634c', '#74866c'],
  ['#1d302d', '#374c42', '#577063', '#829483'],
];

export function crown(name: string): { canvas: HTMLCanvasElement; w: number; h: number; ox: number; oy: number } | null {
  const { base, lift, narrow } = canopyOf(name);
  const [family, variant] = base === 'old-spruce' ? ['old', '0'] : base.split('-');
  const form = CROWN_FORMS[family];
  if (!form) return null;
  const w = Math.round(form.width * narrow);
  const h = form.height;
  // A giant's crown is drawn in the top of the picture over a bare trunk.
  const crownSpan = 1 - lift;
  const seed = form.width * 31 + (Number(variant) || 0) * 167;
  const rand = (i: number, j: number): number => hash2(i + seed, j + 37);
  const canvas = document.createElement('canvas');
  canvas.width = w * 2;
  canvas.height = h * 2;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.scale(2, 2);
  const cx = w / 2;
  const foot = h - 1;
  const lean = (rand(4, 17) - 0.5) * w * (family === 'alpine' ? 0.45 : 0.14);
  const color = CROWN_GREENS[form.green];
  const top = 2;
  const thick = lift > 0 ? GIANT.trunk : 1;
  ctx.fillStyle = '#463b34';
  ctx.beginPath();
  ctx.moveTo(cx - h * 0.018 * thick, foot);
  ctx.lineTo(cx + lean, top);
  ctx.lineTo(cx + h * 0.022 * thick, foot);
  ctx.fill();
  if (lift > 0) {
    // The root flare.
    ctx.beginPath();
    ctx.moveTo(cx - h * 0.018 * thick * GIANT.flare, foot);
    ctx.lineTo(cx - h * 0.018 * thick, foot - h * 0.05);
    ctx.lineTo(cx + h * 0.022 * thick, foot - h * 0.05);
    ctx.lineTo(cx + h * 0.022 * thick * GIANT.flare, foot);
    ctx.fill();
  }
  if (lift > 0) {
    // Old bark: a darker side, and the stubs of the boughs that died as the crown climbed.
    ctx.fillStyle = '#302823';
    ctx.beginPath();
    ctx.moveTo(cx + h * 0.003, foot);
    ctx.lineTo(cx + lean * 0.5, top + (foot - top) * 0.5);
    ctx.lineTo(cx + h * 0.022 * thick, foot);
    ctx.fill();
    ctx.strokeStyle = '#3a312b';
    ctx.lineWidth = 0.6;
    for (let k = 0; k < 5; k++) {
      const y = top + (foot - top) * (0.93 - crownSpan * 0.9 + 0.08 + k * 0.08);
      const x = cx + lean * (1 - (y - top) / (foot - top));
      const side = k % 2 ? 1 : -1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + side * w * 0.09, y + 1.4);
      ctx.stroke();
    }
  }

  // Back lobes and front branches overlap. Broken tips are big enough to survive a mip level.
  for (let tier = form.tiers - 1; tier >= 0; tier--) {
    const t = (tier + 0.7) / form.tiers;
    const y = top + (foot - top) * t * (family === 'pine' ? 0.79 : 0.90) * crownSpan;
    const x = cx + lean * (1 - (y - top) / (foot - top));
    const radius = w * 0.50 * form.spread * (0.18 + 0.8 * Math.pow(t, family === 'pine' ? 0.43 : 0.83));
    const length = h * (0.105 + 0.052 * rand(tier, 44)) * (1 - lift * GIANT.bough);
    for (let branch = 0; branch < 5; branch++) {
      const s = branch - 2;
      const spread = (s / 2) * (0.71 + rand(tier, branch) * 0.26) + (rand(tier + 22, branch) - 0.5) * 0.21;
      const tip = x + radius * spread;
      const end = y + length * (0.18 + 0.42 * Math.abs(spread) + 0.26 * rand(tier + 66, branch));
      const thick = length * (0.37 + 0.52 * rand(tier + 90, branch));
      ctx.fillStyle = color[branch < 2 ? branch : (tier + branch) % 2 + 1];
      ctx.beginPath();
      ctx.moveTo(x - radius * 0.10, y - length * 0.87);
      ctx.quadraticCurveTo(x + radius * spread * 0.43, y - thick * 0.43, tip, end);
      ctx.lineTo(tip - radius * spread * 0.19, end - thick * 0.10);
      ctx.lineTo(tip - radius * spread * 0.14, end + thick * 0.35);
      ctx.quadraticCurveTo(x + radius * spread * 0.35, end + thick * 0.09, x + radius * 0.08, y + thick * 0.45);
      ctx.closePath();
      ctx.fill();
      if (rand(tier + 9, branch) > form.snow * (0.7 + 0.22 * t)) continue;
      ctx.fillStyle = branch < 2 ? '#829d9b' : branch === 4 ? '#c1d0c8' : '#9eb6af';
      ctx.beginPath();
      ctx.moveTo(x, y - length * 0.70);
      ctx.quadraticCurveTo(x + radius * spread * 0.36, y - thick * 0.58, tip - radius * spread * 0.14, end - thick * 0.25);
      ctx.quadraticCurveTo(x + radius * spread * 0.46, y - thick * 0.05, x + radius * spread * 0.16, y + thick * 0.04);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.fillStyle = color[2];
  ctx.beginPath();
  ctx.moveTo(cx + lean, top);
  ctx.lineTo(cx + lean + w * 0.10, top + h * 0.18);
  ctx.lineTo(cx + lean - w * 0.07, top + h * 0.16);
  ctx.closePath();
  ctx.fill();
  return { canvas, w, h, ox: 0.5, oy: foot / h };
}
