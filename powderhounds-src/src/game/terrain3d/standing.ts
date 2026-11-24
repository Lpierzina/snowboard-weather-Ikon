// Everything that stands on the Dimensional Map's terrain: the trees and rocks the riding rules
// collide with, the buildings, the lift, and the filler timber that makes the forest a forest when the
// whole mountain is on screen. Positions are world coordinates; the renderer adds the height.
// Pure numbers: no Phaser, no DOM, no WebGL.

import { dist } from '../../sim/geometry';
import type { Vec } from '../../sim/geometry';
import { fbm, forestDensity, hash2 } from '../../sim/relief';
import { BUILDINGS, DRONE_PAD, LANDMARKS, LIFT, LIFT_TOWERS, NODES, PLAY_BOUNDS, WORLD, inBuilding, openSnow, routeClearance } from '../../sim/resort';
import type { Prop } from '../../sim/scenery';
import { treeFrame } from '../art/species';
import { SKIRT } from './heightfield';

export interface Standing {
  /** Sprite name on the terrain sheet. */
  name: string;
  x: number;
  y: number;
  scale: number;
  /** How much it may grow when the whole mountain is on screen, so landmarks can be picked out. 1 never grows. */
  boost: number;
  /**
   * 0 for what the game itself places: every tree a rider can hit, every building. 1 and 2 are filler
   * timber, drawn only while the map is zoomed out; 2 is left out at low detail.
   */
  fill: 0 | 1 | 2;
}

/** How far the filler trees are spaced, inside the resort and out in the foothills, and how close one may stand to a tree the game placed. */
const FILL = { inside: 40, outside: 50, clear: 26 } as const;

/**
 * How thick the timber stands at a point, 0..1: the relief's own forest, broken into stands and
 * meadows out in the foothills, where the relief only says "forest".
 */
export function timber(x: number, y: number): number {
  const density = forestDensity(x, y);
  if (density <= 0) return 0;
  const inside = x > 0 && x < WORLD.width && y < WORLD.height - 100;
  const patch = Math.max(0, Math.min(1, fbm(x / 430, y / 380) * 2.3 + 0.62));
  return density * (inside ? 0.72 + 0.28 * patch : patch);
}

const PLACES: readonly Vec[] = (['bench-lz', 'bowl-bench', 'glades-gate', 'hourglass-toe', 'summit-station', 'ridge-cannon'] as const).map((id) => LANDMARKS[id].pos);

function nearPlace(p: Vec): boolean {
  if (inBuilding(p, 90)) return true;
  for (const place of PLACES) if (dist(p, place) < 100) return true;
  if (Math.abs(p.x - DRONE_PAD.pos.x) < 70 && p.y > DRONE_PAD.pos.y - 50 && p.y < DRONE_PAD.pos.y + 150) return true;
  return dist(p, NODES.plaza) < 220 || dist(p, LIFT.base) < 140;
}

export function buildStanding(props: readonly Prop[]): Standing[] {
  const out: Standing[] = [];

  // The game's own scenery, tree for tree.
  const cell = 64;
  const taken = new Map<number, Vec[]>();
  const key = (x: number, y: number): number => Math.floor(x / cell) * 4096 + Math.floor(y / cell);
  for (const p of props) {
    const name = p.kind === 'old-spruce' ? 'old-spruce' : p.kind === 'spruce' ? treeFrame(p.pos, p.variant) : `${p.kind}-${p.variant}`;
    out.push({ name, x: p.pos.x, y: p.pos.y, scale: p.scale, boost: p.kind === 'rock' || p.kind === 'krummholz' ? 1.2 : 1.55, fill: 0 });
    if (p.kind === 'rock' || p.kind === 'krummholz') continue;
    const k = key(p.pos.x, p.pos.y);
    const list = taken.get(k);
    if (list) list.push(p.pos);
    else taken.set(k, [p.pos]);
  }
  const crowded = (p: Vec): boolean => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const list = taken.get(key(p.x + dx * cell, p.y + dy * cell));
        if (list) for (const q of list) if (dist(p, q) < FILL.clear) return true;
      }
    }
    return false;
  };

  // Buildings and the lift, where the field view stands them.
  const boost: Partial<Record<string, number>> = { 'base-lodge': 1.15, 'patrol-hut': 1.7, 'aid-station': 1.6, 'timberline-cache': 1.9, 'ridge-cannon': 1.8 };
  for (const b of BUILDINGS) {
    const at = LANDMARKS[b.id].pos;
    out.push({ name: b.id, x: at.x, y: at.y + b.height / 2, scale: 1, boost: boost[b.id] ?? 1.5, fill: 0 });
  }
  for (const t of LIFT_TOWERS) out.push({ name: `tower-${t.number}`, x: t.pos.x, y: t.pos.y, scale: 1, boost: t.number === 3 ? 1.75 : 1.35, fill: 0 });
  out.push({ name: 'terminal', x: LIFT.base.x, y: LIFT.base.y, scale: 1, boost: 1.25, fill: 0 });
  out.push({ name: 'terminal', x: LIFT.top.x, y: LIFT.top.y, scale: 1, boost: 1.25, fill: 0 });

  // Filler timber: the stands between the game's trees, and the foothills around the resort.
  const x0 = -SKIRT.left + 60;
  const x1 = WORLD.width + SKIRT.right - 60;
  const y1 = WORLD.height + SKIRT.bottom - 40;
  let row = 0;
  for (let gy = 1780; gy < y1; row++) {
    const inResortRow = gy < 4700;
    for (let gx = x0; gx < x1; ) {
      const inside = inResortRow && gx > PLAY_BOUNDS.minX - 20 && gx < WORLD.width - 40;
      const step = inside ? FILL.inside : FILL.outside;
      const ix = Math.round(gx);
      const iy = Math.round(gy);
      const p = { x: gx + (hash2(ix, iy) - 0.5) * step * 0.8 + (row % 2) * step * 0.5, y: gy + (hash2(iy, ix + 91) - 0.5) * step * 0.7 };
      gx += step;
      const density = timber(p.x, p.y);
      const roll = hash2(ix + 17, iy + 53);
      if (roll > density * 0.96) continue;
      if (inside) {
        if (routeClearance(p) > -18 || openSnow(p, 0) || nearPlace(p) || crowded(p)) continue;
        if (p.y > 4250 && roll > 0.4) continue;
      }
      const size = hash2(ix + 5, iy + 29);
      const variant = Math.floor(hash2(ix + 3, iy + 7) * 2);
      // Drawn larger than life, as a trail map draws its trees: they only show while the map is zoomed out.
      out.push({ name: size > 0.93 ? 'old-spruce' : treeFrame(p, variant), x: p.x, y: p.y, scale: 1.05 + 0.45 * density + 0.55 * size * size, boost: 1, fill: (row + Math.round(gx / step)) % 2 === 0 ? 1 : 2 });
    }
    gy += gy < 4700 ? FILL.inside * 0.8 : FILL.outside * 0.8;
  }

  // Far to near: with the camera south of the mountain looking north, that is north to south.
  out.sort((a, b) => a.y - b.y);
  return out;
}
