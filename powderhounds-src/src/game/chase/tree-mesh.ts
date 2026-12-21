// The trees near the follow camera, as solid things: a trunk and tiers of drooping boughs, each bough a ridge with
// snow lying along it. Built once per kind of tree, in world units at scale 1, from the same forms the far cutouts
// are painted from (terrain3d/crowns.ts), so a tree is the same size and the same greens whichever way it is drawn.
//
// East, south, up, with the foot of the trunk at the origin. Nine floats a vertex: position, normal, colour, as the
// dog's and the riders' meshes are. No WebGL and no DOM here: the renderer uploads what this returns.

import { hash2 } from '../../sim/relief';
import { CROWN_FORMS, CROWN_GREENS, GIANT, canopyOf, crownFamily, type Crown } from '../terrain3d/crowns';

export const TREE_VERTEX = 9;
/** Boughs round a tier. */
const BOUGHS = 8;
const TRUNK = [0x46 / 255, 0x3b / 255, 0x34 / 255] as const;
/** A giant's older bark: grey-brown ridges between the furrows. */
const BARK_LIGHT = [0x5e / 255, 0x52 / 255, 0x49 / 255] as const;
/** Dead bough stubs up a giant's bare trunk. */
const GIANT_STUBS = 9;

/** How thick a tree's trunk is at the snow, roots and all, at scale 1. */
export function trunkFoot(name: string): number {
  const form = treeForm(name);
  if (!form) return 0;
  const foot = Math.max(1.1, form.height * 0.022);
  return form.lift ? foot * GIANT.trunk : foot;
}
/** Snow on a bough, and the same snow at the edge of the load, where it thins and the bough's shade shows through. */
const SNOW = [0.93, 0.96, 0.98] as const;
const SNOW_EDGE = [0.76, 0.83, 0.91] as const;

export interface TreeMesh {
  name: string;
  data: Float32Array;
  /** Vertices. */
  count: number;
  width: number;
  height: number;
}

const hex = (c: string): [number, number, number] => [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255];
const mix = (a: readonly number[], b: readonly number[], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** 'old-spruce' is the old growth; 'spruce-1' is a spruce; 'tall-spruce-1' a giant spruce. */
export function treeFamily(name: string): string {
  return crownFamily(name);
}

/** A kind of tree at scale 1. A giant is as tall as its kind and narrower, its crown lifted up its trunk (`lift`). */
export function treeForm(name: string): Form | null {
  const form = CROWN_FORMS[treeFamily(name)];
  if (!form) return null;
  const { lift, narrow } = canopyOf(name);
  return lift > 0 ? { ...form, width: Math.round(form.width * narrow), lift } : form;
}

/** A kind of tree's form, and for a giant how far up its trunk the crown is lifted. */
type Form = Crown & { lift?: number };

/** How far up the tree a tier's boughs leave the trunk, 0 at the foot and 1 at the tip, and how far out they reach. */
function tierAt(form: Form, pine: boolean, tier: number): { u: number; radius: number } {
  const t = (tier + 0.7) / form.tiers;
  return { u: 1 - t * (pine ? 0.79 : 0.9) * (1 - (form.lift ?? 0)), radius: form.width * 0.5 * form.spread * (0.18 + 0.8 * Math.pow(t, pine ? 0.43 : 0.83)) };
}

/**
 * How far out the crown reaches at a height up the tree, `u` from 0 at the foot to 1 at the tip, in world units at
 * scale 1: nothing below the lowest boughs, widest there, and tapering to the tip. For standing something on a bough.
 */
export function crownRadiusAt(name: string, u: number): number {
  const form = treeForm(name);
  if (!form) return 0;
  const pine = treeFamily(name) === 'pine';
  const lowest = tierAt(form, pine, form.tiers - 1);
  const droop = 0.16 * (1 - (form.lift ?? 0));
  if (u < lowest.u - droop || u >= 1) return 0;
  if (u <= lowest.u) return lowest.radius;
  // Between tiers the outline runs from one tier's reach to the next.
  for (let tier = form.tiers - 1; tier > 0; tier--) {
    const below = tierAt(form, pine, tier);
    const above = tierAt(form, pine, tier - 1);
    if (u <= above.u) return below.radius + (above.radius - below.radius) * ((u - below.u) / Math.max(1e-6, above.u - below.u));
  }
  const top = tierAt(form, pine, 0);
  return top.radius * (1 - (u - top.u) / Math.max(1e-6, 1 - top.u));
}

/** The lowest boughs' height up the tree, 0..1: a squirrel that has been treed sits on one of these. */
export function lowestBough(name: string): number {
  const form = treeForm(name);
  if (!form) return 0.2;
  return tierAt(form, treeFamily(name) === 'pine', form.tiers - 1).u;
}

/** Which way round a tree stands, radians, from where it stands: the same for the renderer and for anything put in it. */
export function treeTurn(x: number, y: number): number {
  return hash2(Math.round(x * 4) + 911, Math.round(y * 4) + 173) * Math.PI * 2;
}

type P3 = [number, number, number];
/**
 * A bough: the ridge runs from `apex` on the trunk out over `mid` and down to `tip`, bowed the way a loaded branch
 * hangs, with a valley at `left` and `right`.
 */
interface Bough {
  tier: number;
  index: number;
  apex: P3;
  mid: P3;
  tip: P3;
  left: P3;
  right: P3;
}
interface Frame {
  form: Form;
  family: string;
  rand: (i: number, j: number) => number;
  /** How far the trunk has leaned east at a height. */
  axis: (z: number) => number;
  boughs: Bough[];
}
const frames = new Map<string, Frame | null>();

/** A tree's frame: its trunk's lean and every bough, at scale 1. The mesh is built on it and a perch is found in it. */
function frameOf(name: string): Frame | null {
  const had = frames.get(name);
  if (had !== undefined) return had;
  const form = treeForm(name);
  if (!form) {
    frames.set(name, null);
    return null;
  }
  const family = treeFamily(name);
  const pine = family === 'pine';
  const variant = Number(canopyOf(name).base.split('-')[1]) || 0;
  const seed = form.width * 31 + variant * 167;
  const rand = (i: number, j: number): number => hash2(i + seed, j + 37);
  const h = form.height;
  const lean = (rand(4, 17) - 0.5) * form.width * (family === 'alpine' ? 0.45 : 0.14);
  // The trunk leans a little toward its tip, as the cutout's does.
  const axis = (z: number): number => lean * Math.pow(Math.max(0, z / h), 1.5);
  const boughs: Bough[] = [];
  // Tip downward, so the lower tiers' boughs lie over nothing: each tier a ring of boughs round the trunk.
  for (let tier = 0; tier < form.tiers; tier++) {
    const { u, radius } = tierAt(form, pine, tier);
    const length = h * (0.105 + 0.052 * rand(tier, 44)) * (1 - (form.lift ?? 0) * GIANT.bough);
    const zTop = Math.min(h, u * h + length * 0.87);
    const cx = axis(zTop);
    const turn = rand(tier, 5) * Math.PI * 2;
    for (let b = 0; b < BOUGHS; b++) {
      const a = turn + (b / BOUGHS) * Math.PI * 2 + (rand(tier + 22, b) - 0.5) * 0.3;
      const half = Math.PI / BOUGHS;
      const reach = radius * (0.82 + 0.26 * rand(tier, b));
      const drop = length * (0.55 + 0.5 * rand(tier + 66, b));
      const inner = reach * 0.56;
      const sag = zTop - length * 0.87 - drop * 0.95;
      const zTip = zTop - length * 0.87 - drop * 0.6;
      boughs.push({
        tier,
        index: b,
        apex: [cx, 0, zTop],
        // Out before it is down: the ridge stands proud of the straight line to the tip.
        mid: [cx + Math.cos(a) * reach * 0.58, Math.sin(a) * reach * 0.58, zTop + (zTip - zTop) * 0.4],
        tip: [cx + Math.cos(a) * reach, Math.sin(a) * reach, zTip],
        left: [cx + Math.cos(a - half) * inner, Math.sin(a - half) * inner, sag],
        right: [cx + Math.cos(a + half) * inner, Math.sin(a + half) * inner, sag],
      });
    }
  }
  const frame = { form, family, rand, axis, boughs };
  frames.set(name, frame);
  return frame;
}

/**
 * Somewhere to sit in a tree: a point on the ridge of the bough nearest to a side of the tree (`side`, radians about
 * the trunk, in the tree's own frame) and a height up it (`up`, 0..1 of the tree). East, south and up from the foot of
 * the trunk at scale 1; turn it by the tree's turn and scale it by the tree's scale to put it on the mountain.
 */
export function treePerch(name: string, side: number, up: number): { x: number; y: number; z: number } | null {
  const frame = frameOf(name);
  if (!frame) return null;
  const want = up * frame.form.height;
  let best: { x: number; y: number; z: number } | null = null;
  let least = Infinity;
  for (const b of frame.boughs) {
    // A little way out past the middle of the ridge: clear of the boughs above, and short of the drooping tip.
    const x = b.mid[0] + (b.tip[0] - b.mid[0]) * 0.25;
    const y = b.mid[1] + (b.tip[1] - b.mid[1]) * 0.25;
    const z = b.mid[2] + (b.tip[2] - b.mid[2]) * 0.25;
    const a = Math.atan2(b.tip[1] - b.apex[1], b.tip[0] - b.apex[0]);
    const turn = Math.abs(Math.atan2(Math.sin(a - side), Math.cos(a - side)));
    const cost = turn * frame.form.width * 0.5 + Math.abs(z - want) * 1.6;
    if (cost < least) {
      least = cost;
      best = { x, y, z };
    }
  }
  return best;
}

export function buildTreeMesh(name: string): TreeMesh | null {
  const frame = frameOf(name);
  if (!frame) return null;
  const { form, family, rand, axis } = frame;
  const pine = family === 'pine';
  const h = form.height;
  const greens = CROWN_GREENS[form.green].map(hex);
  const out: number[] = [];
  const tri = (a: number[], b: number[], c: number[], ca: readonly number[], cb: readonly number[], cc: readonly number[], up: boolean): void => {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    // A bough's own side is the upper one; a trunk's is the outer one.
    const flip = up ? nz < 0 : nx * (a[0] + b[0] + c[0]) + ny * (a[1] + b[1] + c[1]) < 0;
    if (flip) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    out.push(a[0], a[1], a[2], nx, ny, nz, ca[0], ca[1], ca[2]);
    out.push(b[0], b[1], b[2], nx, ny, nz, cb[0], cb[1], cb[2]);
    out.push(c[0], c[1], c[2], nx, ny, nz, cc[0], cc[1], cc[2]);
  };

  // Trunk: a tapered five-sided post from the snow to among the upper boughs. A giant's is seven-sided, flared at
  // the roots, its bark furrowed light and dark, and stubs of dead boughs stand out of it below the crown.
  const giant = (form.lift ?? 0) > 0;
  const sides = giant ? 7 : 5;
  const foot = trunkFoot(name);
  const trunkTop = h * 0.82;
  const dark = mix(TRUNK, [0, 0, 0], 0.25);
  const rings: [number, number][] = giant ? [[-1.5, foot * GIANT.flare], [h * 0.05, foot], [trunkTop, 0.35]] : [[-1.5, foot], [trunkTop, 0.35]];
  for (let k = 0; k + 1 < rings.length; k++) {
    const [z0, r0] = rings[k];
    const [z1, r1] = rings[k + 1];
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      const bark = giant && i % 2 ? BARK_LIGHT : TRUNK;
      const p0 = [axis(z0) + Math.cos(a0) * r0, Math.sin(a0) * r0, z0];
      const p1 = [axis(z0) + Math.cos(a1) * r0, Math.sin(a1) * r0, z0];
      const q0 = [axis(z1) + Math.cos(a0) * r1, Math.sin(a0) * r1, z1];
      const q1 = [axis(z1) + Math.cos(a1) * r1, Math.sin(a1) * r1, z1];
      tri(p0, p1, q1, bark, bark, dark, false);
      tri(p0, q1, q0, bark, dark, dark, false);
    }
  }
  if (giant) {
    const crownFoot = tierAt(form, pine, form.tiers - 1).u * h;
    for (let k = 0; k < GIANT_STUBS; k++) {
      const z = h * 0.14 + (crownFoot - h * 0.2) * (k / (GIANT_STUBS - 1)) + (rand(k + 301, 3) - 0.5) * h * 0.03;
      const a = rand(k + 307, 9) * Math.PI * 2;
      const r = foot + (0.35 - foot) * (z / trunkTop);
      const out = h * (0.035 + 0.04 * rand(k + 311, 1));
      const c = [axis(z) + Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6, z];
      const tip = [axis(z) + Math.cos(a) * (r + out), Math.sin(a) * (r + out), z - out * 0.35];
      const side = 0.32 + 0.0015 * h;
      const l = [c[0] - Math.sin(a) * side, c[1] + Math.cos(a) * side, z + side];
      const rr = [c[0] + Math.sin(a) * side, c[1] - Math.cos(a) * side, z + side];
      const under = [c[0], c[1], z - side];
      tri(l, rr, tip, BARK_LIGHT, BARK_LIGHT, dark, true);
      tri(l, under, tip, TRUNK, dark, dark, false);
      tri(rr, under, tip, TRUNK, dark, dark, false);
    }
  }

  // The crown: each bough a ridge running out and down from the trunk to its tip, with a valley either side of it.
  for (const { tier, index: b, apex, mid, tip, left, right } of frame.boughs) {
    const body = greens[(tier + b) % 2 + 1];
    const shade = mix(greens[0], body, 0.35 * rand(tier + 51, b));
    // Green all over: lighter along the ridge and at the tip, dark down in the valleys between boughs.
    tri(apex, left, mid, body, shade, greens[2], true);
    tri(left, tip, mid, shade, greens[3], greens[2], true);
    tri(apex, mid, right, body, greens[2], shade, true);
    tri(mid, tip, right, greens[2], greens[3], shade, true);
    // A loaded bough carries its snow as a pad along the top of the ridge, out to the tip: white on green, as the
    // far cutouts are painted, so a tree does not change colour as it comes near.
    if (rand(tier + 9, b) >= form.snow * (1.25 + 0.3 * (tier / form.tiers))) continue;
    const lift = 0.5 + h * 0.004;
    const along = (p: readonly number[], q: readonly number[], t: number): P3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t + lift];
    const start = along(apex, mid, 0.3 + 0.3 * rand(tier + 71, b));
    const wide = 0.42 + 0.3 * rand(tier + 83, b);
    const crest = along(mid, mid, 0);
    const end = along(mid, tip, 0.93);
    const l = along(mid, left, wide);
    const r = along(mid, right, wide);
    tri(start, l, crest, SNOW, SNOW_EDGE, SNOW, true);
    tri(l, end, crest, SNOW_EDGE, SNOW, SNOW, true);
    tri(start, crest, r, SNOW, SNOW, SNOW_EDGE, true);
    tri(crest, end, r, SNOW, SNOW, SNOW_EDGE, true);
  }
  // The leader: a small spire over the top tier.
  const top = tierAt(form, pine, 0);
  const spire = [axis(h), 0, h];
  const base = top.u * h + h * 0.02;
  const r = Math.max(1.2, form.width * 0.06);
  for (let i = 0; i < 4; i++) {
    const a0 = (i / 4) * Math.PI * 2 + 0.4;
    const a1 = ((i + 1) / 4) * Math.PI * 2 + 0.4;
    tri(spire, [axis(base) + Math.cos(a0) * r, Math.sin(a0) * r, base], [axis(base) + Math.cos(a1) * r, Math.sin(a1) * r, base], greens[2], greens[1], greens[1], false);
  }
  const data = new Float32Array(out);
  return { name, data, count: data.length / TREE_VERTEX, width: form.width, height: h };
}
