// The River Road as the follow camera draws it: its own heightfield, its own trees stood up solid, its boulders,
// the rails of the old trestle and the timber frames that hold up the cut through the spur, each with a lamp
// hung in it, and the road, the river and the slide painted on its snow. None of it is built unless the Night
// Avalanche is played.

import { RIVER, RIVER_CUTS, RIVER_ROAD, RIVER_SKIRT, RIVER_TERRAIN, riverHeight, riverScenery } from '../../sim/river-road';
import { buildHeightfield, type FieldFrame, type Heightfield, type Sun } from '../terrain3d/heightfield';
import { paintStructureGround, type Drape } from '../terrain3d/masks';
import { SolidMesh, type RGB } from '../terrain3d/mesh';
import type { StructureShadow } from '../terrain3d/shadows';
import type { Standing } from '../terrain3d/standing';
import { raiseBoulder, type Structures } from '../terrain3d/structures';
import { cutSpans, paintRiverRoad } from '../river-view';
import { wildStandingOf } from './wild-site';

export const RIVER_FRAME: FieldFrame = {
  width: RIVER.width,
  height: RIVER.height,
  skirt: RIVER_SKIRT,
  pad: { x: 120, top: 120, bottom: 120 },
  cell: { fine: 14, coarse: 44 },
};

export const RIVER_DRAPE: Drape = { x: -200, y: -200, w: RIVER.width + 400, h: RIVER.height + 400 };

export function buildRiverField(): Heightfield {
  return buildHeightfield(riverHeight, RIVER_TERRAIN.rockAt, RIVER_FRAME);
}

export function buildRiverStanding(): Standing[] {
  const out: Standing[] = [];
  for (const p of riverScenery()) {
    if (p.kind === 'rock') continue;
    out.push({ ...wildStandingOf(p), x: p.pos.x, y: p.pos.y, fill: 0 });
  }
  out.sort((a, b) => a.y - b.y);
  return out;
}

const TIMBER: RGB = [0.36, 0.26, 0.18];
const TIMBER_DARK: RGB = [0.2, 0.15, 0.11];
const LAMP: RGB = [1, 0.74, 0.32];

/** How high a tunnel frame's beam is over the snow, and how far apart the frames and the trestle's posts stand. */
export const RIVER_FRAMES = { high: 64, every: 4, rail: 15, posts: 2 } as const;

/** The boulders, the trestle's rails and the tunnel's frames: drawn solid. Only the boulders stop the camera. */
export function buildRiverStructures(field: Heightfield): Structures {
  const mesh = new SolidMesh();
  const shadows: StructureShadow[] = [];
  for (const p of riverScenery()) if (p.kind === 'rock') raiseBoulder(mesh, field, p, shadows);
  RIVER_CUTS.forEach((cut, index) => {
    const C = RIVER_ROAD.cuts[index];
    const span = cutSpans(index);
    const pts = cut.points;
    if (cut.kind === 'bridge') {
      // A post each side every couple of points, a rail between them, and here and there a post leaning or a rail gone.
      for (const side of [-1, 1]) {
        let last: [number, number, number] | null = null;
        for (let i = span.from; i <= span.to; i += RIVER_FRAMES.posts) {
          const p = pts[i];
          const x = p.x - p.ty * side * (C.soft + 2);
          const y = p.y + p.tx * side * (C.soft + 2);
          const h = field.sample(p.x, p.y);
          const lean = ((i * 7 + (side > 0 ? 3 : 0)) % 5 === 0 ? 5 : 0) * side;
          const top: [number, number, number] = [x - p.ty * lean, y + p.tx * lean, h + RIVER_FRAMES.rail];
          mesh.beam([x, y, h - 6], top, 2.6, TIMBER);
          if (last && (i * 3 + (side > 0 ? 1 : 0)) % 11 !== 0) mesh.beam(last, top, 1.8, TIMBER_DARK);
          last = top;
        }
      }
    } else {
      for (let i = span.from; i <= span.to; i += RIVER_FRAMES.every) {
        const p = pts[i];
        const h = field.sample(p.x, p.y);
        const reach = C.soft + 8;
        const a: [number, number, number] = [p.x - p.ty * reach, p.y + p.tx * reach, h - 4];
        const b: [number, number, number] = [p.x + p.ty * reach, p.y - p.tx * reach, h - 4];
        const at: [number, number, number] = [a[0], a[1], h + RIVER_FRAMES.high];
        const bt: [number, number, number] = [b[0], b[1], h + RIVER_FRAMES.high];
        mesh.beam(a, at, 5, TIMBER);
        mesh.beam(b, bt, 5, TIMBER);
        mesh.beam(at, bt, 6, TIMBER_DARK);
        // A lamp hung from every other beam.
        if (((i - span.from) / RIVER_FRAMES.every) % 2 === 0) mesh.box(p.x, p.y, 6, 6, h + RIVER_FRAMES.high - 12, h + RIVER_FRAMES.high - 5, LAMP, 1, false);
      }
    }
  });
  return { ...mesh.finish(), shadows, lights: [], cameraSolids: mesh.cameraSolids, lift: null };
}

export function paintRiverSurface(texel: number, structures: Structures, sun: Sun): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(RIVER_DRAPE.w / texel);
  canvas.height = Math.round(RIVER_DRAPE.h / texel);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.save();
  ctx.scale(1 / texel, 1 / texel);
  ctx.translate(-RIVER_DRAPE.x, -RIVER_DRAPE.y);
  paintRiverRoad(ctx);
  ctx.restore();
  paintStructureGround(canvas, structures.shadows, structures.lights, sun, texel, true, RIVER_DRAPE);
  return canvas;
}
