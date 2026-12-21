// The Valley Road as the follow camera draws it: its own heightfield from its own height function, its own trees
// from its own scenery stream stood up solid, its boulders, and the road and the creek painted on its snow. None of
// it is built unless a road run is played.

import { VALLEY, VALLEY_SKIRT, VALLEY_TERRAIN, valleyHeight, valleyScenery } from '../../sim/valley-road';
import { buildHeightfield, type FieldFrame, type Heightfield, type Sun } from '../terrain3d/heightfield';
import { paintStructureGround, type Drape } from '../terrain3d/masks';
import { SolidMesh } from '../terrain3d/mesh';
import type { StructureShadow } from '../terrain3d/shadows';
import type { Standing } from '../terrain3d/standing';
import { raiseBoulder, type Structures } from '../terrain3d/structures';
import { paintValleyRoad } from '../valley-view';
import { wildStandingOf } from './wild-site';

/** Fine cells over the play area, where the road's crests and the creek's banks are; coarse out in the skirt. */
export const VALLEY_FRAME: FieldFrame = {
  width: VALLEY.width,
  height: VALLEY.height,
  skirt: VALLEY_SKIRT,
  pad: { x: 120, top: 120, bottom: 120 },
  cell: { fine: 14, coarse: 44 },
};

export const VALLEY_DRAPE: Drape = { x: -200, y: -200, w: VALLEY.width + 400, h: VALLEY.height + 400 };

export function buildValleyField(): Heightfield {
  return buildHeightfield(valleyHeight, VALLEY_TERRAIN.rockAt, VALLEY_FRAME);
}

/** The valley's own trees, tree for tree, as the rules stand them. */
export function buildValleyStanding(): Standing[] {
  const out: Standing[] = [];
  for (const p of valleyScenery()) {
    if (p.kind === 'rock') continue;
    out.push({ ...wildStandingOf(p, 'valley'), x: p.pos.x, y: p.pos.y, fill: 0 });
  }
  out.sort((a, b) => a.y - b.y);
  return out;
}

/** The odd boulder in the timber: drawn solid, and kept out of by the camera. No lift, no buildings. */
export function buildValleyStructures(field: Heightfield): Structures {
  const mesh = new SolidMesh();
  const shadows: StructureShadow[] = [];
  for (const p of valleyScenery()) if (p.kind === 'rock') raiseBoulder(mesh, field, p, shadows);
  return { ...mesh.finish(), shadows, lights: [], cameraSolids: mesh.cameraSolids, lift: null };
}

/** The painted snow: the road, its ruts and the creek's ice, and the shadows the boulders throw. */
export function paintValleySurface(texel: number, structures: Structures, sun: Sun): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(VALLEY_DRAPE.w / texel);
  canvas.height = Math.round(VALLEY_DRAPE.h / texel);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.save();
  ctx.scale(1 / texel, 1 / texel);
  ctx.translate(-VALLEY_DRAPE.x, -VALLEY_DRAPE.y);
  paintValleyRoad(ctx);
  ctx.restore();
  paintStructureGround(canvas, structures.shadows, structures.lights, sun, texel, true, VALLEY_DRAPE);
  return canvas;
}
