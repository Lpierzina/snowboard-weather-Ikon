// The River Road as the follow camera draws it: its own heightfield, its own trees stood up solid, its boulders,
// the rails of the old trestle and the timber frames that hold up the cut through the spur, each with a lamp
// hung in it, and the road, the river and the slide painted on its snow. None of it is built unless the Night
// Avalanche is played.

import { RIVER, RIVER_CUTS, RIVER_ROAD, RIVER_SKIRT, RIVER_TERRAIN, riverCutSpot, riverHeight, riverRoof, riverScenery } from '../../sim/river-road';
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
    out.push({ ...wildStandingOf(p, 'river'), x: p.pos.x, y: p.pos.y, fill: 0 });
  }
  out.sort((a, b) => a.y - b.y);
  return out;
}

const TIMBER: RGB = [0.36, 0.26, 0.18];
const TIMBER_DARK: RGB = [0.2, 0.15, 0.11];
const LAMP: RGB = [1, 0.74, 0.32];

/** How high a tunnel frame's beam is over the snow, and how far apart the frames and the trestle's posts stand. */
export const RIVER_FRAMES = { high: RIVER_ROAD.roof.high - 5, every: 4, rail: 15, posts: 2 } as const;
/** The tunnel's roof: how far each side of its middle the rock overhead reaches, and how far out the snow on top of it is tied to the mountain's. */
export const RIVER_ROOF = { reach: 10, lid: 34, every: 2 } as const;
const RAG: RGB = [1, 0.42, 0.1];
const HOLE: RGB = [0.015, 0.03, 0.055];
const ROCK_ROOF: RGB = [0.1, 0.1, 0.115];
const ROCK_FACE: RGB = [0.27, 0.28, 0.32];
const LID_SNOW: RGB = [0.84, 0.87, 0.93];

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
      // Where the planks are gone: the two stringers that carried them, bare across the hole, and a snapped plank hanging in it.
      for (const g of RIVER_ROAD.planks.gaps) {
        const half = RIVER_ROAD.planks.long / 2;
        const deck = riverHeight(riverCutSpot(index, g.at, -12 * g.side).x, riverCutSpot(index, g.at, -12 * g.side).y);
        const at = (t: number, left: number, z: number): [number, number, number] => {
          const q = riverCutSpot(index, g.at + t, left * g.side);
          return [q.x, q.y, deck + z];
        };
        // The dark under the deck, seen through the hole from wherever the camera is.
        const edge = C.soft + 2;
        mesh.face([at(-half, -RIVER_ROAD.planks.past, 0.9), at(half, -RIVER_ROAD.planks.past, 0.9), at(half, edge, 0.9), at(-half, edge, 0.9)], HOLE, 0, [0, 0, 1]);
        for (const left of [7, 21]) mesh.beam(at(-half - 4, left, 0.6), at(half + 4, left, 0.6), 3.2, TIMBER_DARK);
        // Somebody tied an orange rag to the rail a little before each one, from either end: it shows in a headlight.
        for (const t of [-half - 46, half + 46]) {
          const [rx, ry, rz] = at(t, edge, RIVER_FRAMES.rail - 3);
          mesh.box(rx, ry, 4.5, 4.5, rz - 7, rz + 1, RAG, 0.45, false);
        }
        // Splintered ends standing up at its edges.
        mesh.beam(at(-half - 1, 3, 0.5), at(-half + 6, 15, 7), 2.4, TIMBER);
        mesh.beam(at(half + 1, 24, 0.5), at(half - 7, 14, 6), 2.4, TIMBER);
        mesh.beam(at(-half - 1, 22, 0.5), at(-half + 4, 26, 5), 2, TIMBER);
      }
    } else {
      const roof = riverRoof();
      const wide = C.wall + RIVER_ROOF.reach;
      const lid = C.wall + RIVER_ROOF.lid;
      // The mountain over it: rock overhead from wall to wall, the snow on top carried across from one side to the
      // other, and a rock face over each mouth. Solid to the camera, which comes down inside with the sled.
      const ring = (i: number): { l: [number, number, number]; r: [number, number, number]; lt: [number, number, number]; rt: [number, number, number] } => {
        const p = pts[i];
        const under = field.sample(p.x, p.y) + RIVER_ROAD.roof.high;
        const side = (k: number, w: number): [number, number] => [p.x - p.ty * k * w, p.y + p.tx * k * w];
        const [lx, ly] = side(1, wide);
        const [rx, ry] = side(-1, wide);
        const [ax, ay] = side(1, lid);
        const [bx, by] = side(-1, lid);
        return { l: [lx, ly, under], r: [rx, ry, under], lt: [ax, ay, Math.max(under + 6, field.sample(ax, ay) + 2)], rt: [bx, by, Math.max(under + 6, field.sample(bx, by) + 2)] };
      };
      let before = ring(roof.from);
      for (const [end, toward] of [[roof.from, -1], [roof.to, 1]] as const) {
        const e = ring(end);
        const p = pts[end];
        mesh.face([e.l, e.r, e.rt, e.lt], ROCK_FACE, 0, [p.tx * toward, p.ty * toward, 0.2]);
      }
      for (let i = roof.from + RIVER_ROOF.every; i <= roof.to; i += RIVER_ROOF.every) {
        const here = ring(Math.min(i, roof.to));
        mesh.face([before.l, before.r, here.r, here.l], ROCK_ROOF, 0, [0, 0, -1]);
        mesh.face([before.lt, before.rt, here.rt, here.lt], LID_SNOW, 0, [0, 0, 1]);
        const xs = [before.l[0], before.r[0], here.l[0], here.r[0]];
        const ys = [before.l[1], before.r[1], here.l[1], here.r[1]];
        mesh.solid(Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys), Math.min(before.l[2], here.l[2]) - 2, Math.max(before.lt[2], before.rt[2], here.lt[2], here.rt[2]) + 12);
        before = here;
      }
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
