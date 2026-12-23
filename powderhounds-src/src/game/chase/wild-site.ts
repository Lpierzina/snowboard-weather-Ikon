// The Wild Mountain as the follow camera draws it: its own heightfield from its own height function, its own trees
// from its own scenery stream, its boulders and downed timber as solid meshes the camera keeps out of, and its own
// painted ground. Nothing here is the resort's moved or stretched, and none of it is built until the party is
// flying to the Wild Mountain.

import { hash2 } from '../../sim/relief';
import type { RegionDebris } from '../../sim/region';
import { couloirIceOutline, LANDING_ZONES, LANDING_ZONE_IDS, WILD, WILD_MOGULS, WILD_SKIRT, WILD_TERRAIN, wildDebris } from '../../sim/wild-mountain';
import { treeFrame } from '../art/species';
import { buildHeightfield, type FieldFrame, type Heightfield, type Sun } from '../terrain3d/heightfield';
import { paintStructureGround, type Drape } from '../terrain3d/masks';
import { SolidMesh, type Point, type RGB } from '../terrain3d/mesh';
import type { StructureShadow } from '../terrain3d/shadows';
import { trunkRadius } from '../../sim/obstacles';
import { giantOf, type Standing, type TreeRegion } from '../terrain3d/standing';
import { STAND, standSeed, standSize } from '../../sim/canopy';
import { raiseBoulder, type Structures } from '../terrain3d/structures';

/** Finer cells than the resort's at its edges, coarser over the play area: the mountain is twice the size. */
export const WILD_FRAME: FieldFrame = {
  width: WILD.width,
  height: WILD.height,
  skirt: { left: 1600, right: 1600, top: Math.min(900, WILD_SKIRT.top), bottom: Math.min(900, WILD_SKIRT.bottom) },
  pad: { x: 160, top: 120, bottom: 120 },
  cell: { fine: 14, coarse: 44 },
};

/** The painted ground covers the play area and a little round it. */
export const WILD_DRAPE: Drape = { x: -200, y: -200, w: WILD.width + 400, h: WILD.height + 400 };

export function buildWildField(): Heightfield {
  return buildHeightfield(WILD_TERRAIN.terrainHeight, WILD_TERRAIN.rockAt, WILD_FRAME);
}

/** A tree of the Wild Mountain's scenery as the follow camera stands it: which kind it is drawn as, and how big. */
export function wildStandingOf(p: { kind: string; variant: number; pos: { x: number; y: number }; scale: number }, region: TreeRegion = 'wild'): { name: string; scale: number; rise: number } {
  const seed = standSeed(p.pos);
  const name = p.kind === 'old-spruce' ? 'old-spruce' : p.kind === 'krummholz' ? `alpine-${p.variant}` : seed < STAND.young ? `young-${p.variant}` : treeFrame(p.pos, p.variant);
  return giantOf({ name, x: p.pos.x, y: p.pos.y, scale: p.scale * standSize(seed) }, region, false, trunkRadius(p));
}

/** The Wild Mountain's own trees, tree for tree, as the rules stand them. */
export function buildWildStanding(): Standing[] {
  const out: Standing[] = [];
  for (const p of WILD_TERRAIN.scenery()) {
    if (p.kind === 'rock') continue;
    out.push({ ...wildStandingOf(p), x: p.pos.x, y: p.pos.y, fill: 0 });
  }
  out.sort((a, b) => a.y - b.y);
  return out;
}

const BARK: RGB = [0.27, 0.2, 0.15];
const BARK_DARK: RGB = [0.19, 0.14, 0.11];
const WOOD: RGB = [0.62, 0.5, 0.36];
const SNOW: RGB = [0.88, 0.93, 0.97];

/** A round-ish trunk between two points, eight-sided, with cut ends and a line of snow along its top. */
function trunk(mesh: SolidMesh, a: Point, b: Point, r: number, seed: number): void {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const along = Math.hypot(dx, dy, dz);
  if (!along) return;
  const flat = Math.hypot(dx, dy);
  const u: Point = flat > 1e-5 ? [-dy / flat, dx / flat, 0] : [1, 0, 0];
  const v: Point = [(dy * u[2] - dz * u[1]) / along, (dz * u[0] - dx * u[2]) / along, (dx * u[1] - dy * u[0]) / along];
  // `v` points up for a trunk lying down: the side the snow sits on.
  const up = v[2] < 0 ? -1 : 1;
  const sides = 8;
  const ring = (p: Point, k: number): Point[] => Array.from({ length: sides }, (_, i) => {
    const t = (i / sides) * Math.PI * 2;
    const c = Math.cos(t) * r * k, s = Math.sin(t) * r * k * up;
    return [p[0] + c * u[0] + s * v[0], p[1] + c * u[1] + s * v[1], p[2] + c * u[2] + s * v[2]];
  });
  const lo = ring(a, 1);
  const hi = ring(b, 0.82);
  const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    // The top two faces of a trunk lying down carry snow; the rest is bark, one face darker for the grain.
    const top = Math.sin(((i + 0.5) / sides) * Math.PI * 2) > 0.55 && Math.abs(dz) < along * 0.5;
    const tone = top ? SNOW : (i + Math.floor(seed * 8)) % 4 === 0 ? BARK_DARK : BARK;
    mesh.face([lo[i], lo[j], hi[j], hi[i]], tone, 0, [(lo[i][0] + hi[i][0]) / 2 - mid[0], (lo[i][1] + hi[i][1]) / 2 - mid[1], (lo[i][2] + hi[i][2]) / 2 - mid[2]]);
  }
  mesh.face(hi, WOOD, 0, [dx, dy, dz]);
  mesh.face([...lo].reverse(), WOOD, 0, [-dx, -dy, -dz]);
}

/**
 * The wood itself to the follow camera: a run of small boxes along a fallen or leaning trunk. One box round the whole
 * length of it is as wide as the trunk is long, and as tall as the slope it lies down: a camera following anyone
 * beside it, or under a leaning one, was inside that box with nowhere to stand.
 */
function woodSolids(mesh: SolidMesh, a: Point, b: Point, r: number): void {
  const along = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const pieces = Math.max(1, Math.ceil(along / Math.max(8, r * 2.5)));
  for (let k = 0; k < pieces; k++) {
    const t0 = k / pieces, t1 = (k + 1) / pieces;
    const p = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0, a[2] + (b[2] - a[2]) * t0];
    const q = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1, a[2] + (b[2] - a[2]) * t1];
    mesh.solid(Math.min(p[0], q[0]) - r, Math.max(p[0], q[0]) + r, Math.min(p[1], q[1]) - r, Math.max(p[1], q[1]) + r, Math.min(p[2], q[2]) - r, Math.max(p[2], q[2]) + r);
  }
}

/** One piece of downed timber or a loose boulder, drawn where the rules put it and as large as they say it is. */
export function raiseDebris(mesh: SolidMesh, field: Heightfield, d: RegionDebris, shadows: StructureShadow[]): void {
  const g = (x: number, y: number): number => field.sample(x, y);
  const seed = hash2(Math.round(d.a.x * 7), Math.round(d.a.y * 11));
  const start = mesh.mark;
  const shade = (): void => {
    const mx = (d.a.x + d.b.x) / 2, my = (d.a.y + d.b.y) / 2;
    shadows.push({ x: mx, y: my, half: Math.max(d.r, Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) / 2) * 0.6, height: Math.max(3, d.height) });
  };
  switch (d.kind) {
    case 'rock':
      raiseBoulder(mesh, field, { pos: d.a, scale: d.r / 24, variant: Math.floor(seed * 3) }, shadows);
      return;
    case 'stump': {
      trunk(mesh, [d.a.x, d.a.y, g(d.a.x, d.a.y) - 2], [d.a.x, d.a.y, g(d.a.x, d.a.y) + d.height], d.r, seed);
      break;
    }
    case 'branches': {
      // A tangle of limbs: thin bars criss-crossed over the footprint, no higher than the rules say.
      for (let k = 0; k < 5; k++) {
        const t = hash2(Math.round(seed * 1000), k) * Math.PI * 2;
        const l = d.r * (0.7 + hash2(k, Math.round(seed * 977)) * 0.5);
        const ax = d.a.x + Math.cos(t) * l, ay = d.a.y + Math.sin(t) * l;
        const bx = d.a.x - Math.cos(t) * l, by = d.a.y - Math.sin(t) * l;
        mesh.beam([ax, ay, g(ax, ay) + 0.6], [bx, by, g(bx, by) + d.height * (0.5 + 0.5 * hash2(k, 5))], 1.6, k % 2 ? BARK : BARK_DARK);
      }
      break;
    }
    case 'leaning': {
      // The root end on the ground, the crown caught high: the low part is what anyone runs into.
      const r = d.r;
      const z0 = g(d.a.x, d.a.y) + r * 0.6;
      const foot: Point = [d.a.x, d.a.y, z0];
      const top: Point = [d.b.x, d.b.y, g(d.b.x, d.b.y) + 22 + seed * 10];
      trunk(mesh, foot, top, r, seed);
      woodSolids(mesh, foot, top, r);
      return shade();
    }
    case 'buried-log':
    case 'log': {
      // Laid along the ground, the log follows the slope between its ends; a buried one shows only its upper half.
      const sink = d.kind === 'buried-log' ? d.r * 0.55 : -d.r * 0.85;
      const steps = Math.max(1, Math.ceil(Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y) / 40));
      let prev: Point = [d.a.x, d.a.y, g(d.a.x, d.a.y) - sink];
      for (let k = 1; k <= steps; k++) {
        const x = d.a.x + ((d.b.x - d.a.x) * k) / steps;
        const y = d.a.y + ((d.b.y - d.a.y) * k) / steps;
        const next: Point = [x, y, g(x, y) - sink];
        trunk(mesh, prev, next, d.r * (1 - (0.25 * k) / steps), seed + k);
        woodSolids(mesh, prev, next, d.r);
        prev = next;
      }
      return shade();
    }
  }
  shade();
  // A stump or a tangle of limbs is as wide as it is long: one box round it is the thing itself.
  mesh.solidSince(start);
}

/** The Wild Mountain's boulders and downed timber, as one mesh the follow camera draws and keeps out of. No lift. */
export function buildWildStructures(field: Heightfield): Structures {
  const mesh = new SolidMesh();
  const shadows: StructureShadow[] = [];
  for (const p of WILD_TERRAIN.scenery()) if (p.kind === 'rock') raiseBoulder(mesh, field, p, shadows);
  for (const d of wildDebris()) raiseDebris(mesh, field, d, shadows);
  return { ...mesh.finish(), shadows, lights: [], cameraSolids: mesh.cameraSolids, lift: null };
}

/**
 * The painted ground over the Wild Mountain: untracked snow, so nothing but the landing pads trodden by the
 * aircraft, and the shadows the boulders and timber throw.
 */
export function paintWildSurface(texel: number, structures: Structures, sun: Sun): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(WILD_DRAPE.w / texel);
  canvas.height = Math.round(WILD_DRAPE.h / texel);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.save();
  ctx.scale(1 / texel, 1 / texel);
  ctx.translate(-WILD_DRAPE.x, -WILD_DRAPE.y);
  for (const id of LANDING_ZONE_IDS) {
    const z = LANDING_ZONES[id];
    // Rotor-wash and boot-packed snow on the pad, and the orange corner marks guides set out.
    ctx.fillStyle = 'rgba(214,226,240,0.5)';
    ctx.beginPath();
    ctx.ellipse(z.pos.x, z.pos.y, z.pad, z.pad * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(240,112,40,0.95)';
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ctx.fillRect(z.pos.x + sx * z.pad * 0.7 - 3, z.pos.y + sy * z.pad * 0.56 - 3, 6, 6);
  }
  // The ice at the foot of the couloir, polished blue-grey.
  const ice = couloirIceOutline();
  ctx.fillStyle = 'rgba(150,184,218,0.42)';
  ctx.beginPath();
  ice.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fill();
  // The powder moguls: a wind-polished face up to each lip and a soft blue lee below it, so a field reads from the
  // saddle before its humps do.
  for (const m of WILD_MOGULS) {
    ctx.save();
    ctx.translate(m.lip.x, m.lip.y);
    ctx.rotate(Math.atan2(m.forward.y, m.forward.x));
    ctx.scale(1, m.width / m.runup);
    const face = ctx.createRadialGradient(-m.runup * 0.35, 0, 0, -m.runup * 0.35, 0, m.runup * 0.75);
    face.addColorStop(0, 'rgba(250,252,255,0.55)');
    face.addColorStop(1, 'rgba(250,252,255,0)');
    ctx.fillStyle = face;
    ctx.fillRect(-m.runup * 1.2, -m.runup, m.runup * 1.2, m.runup * 2);
    ctx.restore();
    ctx.save();
    ctx.translate(m.lip.x, m.lip.y);
    ctx.rotate(Math.atan2(m.forward.y, m.forward.x));
    ctx.scale(1, m.width / m.tail);
    const lee = ctx.createRadialGradient(m.tail * 0.3, 0, 0, m.tail * 0.3, 0, m.tail * 0.7);
    lee.addColorStop(0, 'rgba(120,146,184,0.34)');
    lee.addColorStop(1, 'rgba(120,146,184,0)');
    ctx.fillStyle = lee;
    ctx.fillRect(0, -m.tail, m.tail * 1.1, m.tail * 2);
    ctx.restore();
  }
  ctx.restore();
  paintStructureGround(canvas, structures.shadows, structures.lights, sun, texel, true, WILD_DRAPE);
  return canvas;
}
