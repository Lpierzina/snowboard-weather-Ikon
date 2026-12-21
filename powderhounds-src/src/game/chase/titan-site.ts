// Titan Mountain as the follow camera draws it: its own heightfield from its own height function, its own trees from
// its own scenery stream (the Wild Mountain's kinds, drawn the Wild Mountain's way, with Titan's own share of
// giants), its boulders and downed timber as solids, Titan Lodge's three buildings, and its own painted ground: the
// snowcat road with the plow's berm along its low side, the creek and its snow bridges, the pads and the lodge's
// level ground. None of it is built until the party is flying to Titan Mountain.

import {
  creekHalf, LODGE, SNOW_BRIDGES, TITAN, TITAN_CAT, TITAN_CREEK, TITAN_MOGULS, TITAN_PAD_IDS, TITAN_PADS, TITAN_ROAD, TITAN_ROAD_BERM, TITAN_SKIRT, TITAN_SPINE_TOES, TITAN_TERRAIN,
  titanDebris,
} from '../../sim/titan-mountain';
import { raiseTitanBuildings } from '../terrain3d/buildings';
import { buildHeightfield, type FieldFrame, type Heightfield, type Sun } from '../terrain3d/heightfield';
import { paintStructureGround, type Drape } from '../terrain3d/masks';
import { SolidMesh } from '../terrain3d/mesh';
import type { StructureLight, StructureShadow } from '../terrain3d/shadows';
import type { Standing } from '../terrain3d/standing';
import { raiseBoulder, type Structures } from '../terrain3d/structures';
import { raiseDebris, wildStandingOf } from './wild-site';

/** A little coarser than the Wild Mountain's: Titan is half as wide again and half as long again. */
export const TITAN_FRAME: FieldFrame = {
  width: TITAN.width,
  height: TITAN.height,
  skirt: { left: 1800, right: 1800, top: Math.min(900, TITAN_SKIRT.top), bottom: Math.min(900, TITAN_SKIRT.bottom) },
  pad: { x: 160, top: 120, bottom: 120 },
  cell: { fine: 16, coarse: 52 },
};

/** The painted ground covers the play area and a little round it. */
export const TITAN_DRAPE: Drape = { x: -200, y: -200, w: TITAN.width + 400, h: TITAN.height + 400 };

export function buildTitanField(): Heightfield {
  return buildHeightfield(TITAN_TERRAIN.terrainHeight, TITAN_TERRAIN.rockAt, TITAN_FRAME);
}

/** Titan's own trees, tree for tree, as the rules stand them. */
export function buildTitanStanding(): Standing[] {
  const out: Standing[] = [];
  for (const p of TITAN_TERRAIN.scenery()) {
    if (p.kind === 'rock') continue;
    out.push({ ...wildStandingOf(p, 'titan'), x: p.pos.x, y: p.pos.y, fill: 0 });
  }
  out.sort((a, b) => a.y - b.y);
  return out;
}

/** The boulders, the downed timber and Titan Lodge's buildings, as one mesh the camera draws and keeps out of. No lift. */
export function buildTitanStructures(field: Heightfield): Structures {
  const mesh = new SolidMesh();
  const shadows: StructureShadow[] = [];
  const lights: StructureLight[] = [];
  for (const p of TITAN_TERRAIN.scenery()) if (p.kind === 'rock') raiseBoulder(mesh, field, p, shadows);
  for (const d of titanDebris()) raiseDebris(mesh, field, d, shadows);
  raiseTitanBuildings(mesh, (x, y) => field.sample(x, y), shadows, lights);
  return { ...mesh.finish(), shadows, lights, cameraSolids: mesh.cameraSolids, lift: null };
}

function trace(ctx: CanvasRenderingContext2D, points: readonly { x: number; y: number }[]): void {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
}

/**
 * The painted ground over Titan Mountain: the cat road's packed bed and its tread, the berm along its low side with
 * the blue of the fill below it, the creek's open water and the snow bridged over it, the lodge's trodden level
 * ground and the cat's parking place, the pads, the powder moguls, and the shadows the timber and buildings throw.
 */
export function paintTitanSurface(texel: number, structures: Structures, sun: Sun): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(TITAN_DRAPE.w / texel);
  canvas.height = Math.round(TITAN_DRAPE.h / texel);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.save();
  ctx.scale(1 / texel, 1 / texel);
  ctx.translate(-TITAN_DRAPE.x, -TITAN_DRAPE.y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // The lodge's level ground, trodden flat round the buildings.
  ctx.fillStyle = 'rgba(214,224,236,0.5)';
  ctx.beginPath();
  ctx.ellipse(LODGE.pos.x, LODGE.pos.y, LODGE.level.x, LODGE.level.y, 0, 0, Math.PI * 2);
  ctx.fill();

  // The road: the bed the cat packs, a little darker in its two tracks.
  ctx.strokeStyle = 'rgba(206,214,226,0.55)';
  ctx.lineWidth = TITAN_ROAD.half * 2;
  trace(ctx, TITAN_ROAD.line);
  ctx.stroke();
  for (const side of [-1, 1]) {
    ctx.strokeStyle = 'rgba(176,184,198,0.45)';
    ctx.lineWidth = 9;
    ctx.beginPath();
    const line = TITAN_ROAD.line;
    for (let i = 0; i < line.length; i++) {
      const a = line[Math.max(0, i - 1)];
      const b = line[Math.min(line.length - 1, i + 1)];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const x = line[i].x - ((b.y - a.y) / len) * 14 * side;
      const y = line[i].y + ((b.x - a.x) / len) * 14 * side;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // The berm: a bright ridge of plowed snow on the road's low edge, and the blue of the steep fill under it.
  for (const f of TITAN_ROAD_BERM) {
    const ax = -f.forward.y * f.width * 0.56;
    const ay = f.forward.x * f.width * 0.56;
    ctx.strokeStyle = 'rgba(118,144,186,0.34)';
    ctx.lineWidth = 26;
    trace(ctx, [{ x: f.lip.x + f.forward.x * 22 - ax, y: f.lip.y + f.forward.y * 22 - ay }, { x: f.lip.x + f.forward.x * 22 + ax, y: f.lip.y + f.forward.y * 22 + ay }]);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(252,253,255,0.7)';
    ctx.lineWidth = 10;
    trace(ctx, [{ x: f.lip.x - ax, y: f.lip.y - ay }, { x: f.lip.x + ax, y: f.lip.y + ay }]);
    ctx.stroke();
  }

  // The creek: the cut banks, the water widening down the forest, and the snow bridged over it at the crossings.
  const line = TITAN_CREEK.line;
  let along = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const step = Math.hypot(line[i + 1].x - line[i].x, line[i + 1].y - line[i].y);
    const half = creekHalf(along + step / 2);
    ctx.strokeStyle = 'rgba(92,100,110,0.5)';
    ctx.lineWidth = 2 * half + 10;
    trace(ctx, [line[i], line[i + 1]]);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(46,84,118,0.9)';
    ctx.lineWidth = 2 * half;
    trace(ctx, [line[i], line[i + 1]]);
    ctx.stroke();
    along += step;
  }
  for (const b of SNOW_BRIDGES) {
    ctx.fillStyle = 'rgba(240,245,252,0.97)';
    ctx.beginPath();
    ctx.ellipse(b.at.x, b.at.y, creekHalf(b.along) + 14, b.half * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // The pads: rotor-washed and boot-packed, with the orange corner marks; the cat's parking place by the barn.
  for (const id of TITAN_PAD_IDS) {
    const z = TITAN_PADS[id];
    ctx.fillStyle = 'rgba(214,226,240,0.5)';
    ctx.beginPath();
    ctx.ellipse(z.pos.x, z.pos.y, z.pad, z.pad * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(240,112,40,0.95)';
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ctx.fillRect(z.pos.x + sx * z.pad * 0.7 - 3, z.pos.y + sy * z.pad * 0.56 - 3, 6, 6);
  }
  ctx.strokeStyle = 'rgba(240,150,40,0.8)';
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 8]);
  ctx.strokeRect(TITAN_CAT.park.x - 34, TITAN_CAT.park.y - 22, 68, 44);
  ctx.setLineDash([]);

  // The powder moguls: a wind-polished face up to each lip and a soft blue lee below it.
  for (const m of TITAN_MOGULS) {
    ctx.save();
    ctx.translate(m.lip.x, m.lip.y);
    ctx.rotate(Math.atan2(m.forward.y, m.forward.x));
    const lee = ctx.createRadialGradient(m.tail * 0.3, 0, 0, m.tail * 0.3, 0, m.tail * 0.7);
    lee.addColorStop(0, 'rgba(120,146,184,0.3)');
    lee.addColorStop(1, 'rgba(120,146,184,0)');
    ctx.fillStyle = lee;
    ctx.fillRect(0, -m.width, m.tail * 1.1, m.width * 2);
    ctx.restore();
  }
  // The spines' toes: a sun-bright rim where each turn rides up onto one, and the blue of the air below it.
  for (const f of TITAN_SPINE_TOES) {
    ctx.save();
    ctx.translate(f.lip.x, f.lip.y);
    ctx.rotate(Math.atan2(f.forward.y, f.forward.x));
    const lee = ctx.createLinearGradient(0, 0, f.tail * 2.4, 0);
    lee.addColorStop(0, 'rgba(112,140,184,0.32)');
    lee.addColorStop(1, 'rgba(112,140,184,0)');
    ctx.fillStyle = lee;
    ctx.fillRect(0, -f.width * 0.7, f.tail * 2.4, f.width * 1.4);
    ctx.strokeStyle = 'rgba(252,253,255,0.75)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-2, -f.width * 0.66);
    ctx.quadraticCurveTo(-7, 0, -2, f.width * 0.66);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
  paintStructureGround(canvas, structures.shadows, structures.lights, sun, texel, true, TITAN_DRAPE);
  return canvas;
}
