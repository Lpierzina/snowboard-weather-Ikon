// The posted trail signs as solid things: a post at each signed junction and a pointed board for every trail that
// leaves it, turned to run down that trail. They go into the same batch as the buildings and the lift, so the
// Dimensional Map and the follow cameras stand them on the mountain from one description. Pure numbers.

import type { EdgeKind } from '../../sim/resort';
import type { SignBlade, Signpost } from '../../sim/wayfinding';
import { SIGN, bladeBase, postHeight, signposts } from '../../sim/wayfinding';
import type { StructureShadow } from './structures';

type Point = [number, number, number]; // x, y, height
type RGB = [number, number, number];

/** Floats to a vertex, as structures.ts lays them out: position, face normal (east, up, south), albedo, emissive. */
export const SIGN_VERTEX = 10;

/** Board colours by the kind of trail, matching the line each kind is drawn with on the Operations Map. */
export const BLADE_RGB: Record<EdgeKind, RGB> = {
  groomed: [0.93, 0.95, 0.98],
  'cat-track': [0.96, 0.65, 0.20],
  traverse: [0.16, 0.30, 0.56],
  trail: [0.14, 0.48, 0.31],
};
/** A double black's board: black, as its diamonds are. */
export const RATED_RGB: RGB = [0.08, 0.10, 0.15];
/** The colour one board is: a rated run's own, or its kind of trail's. */
export const bladeRgb = (blade: Pick<SignBlade, 'kind' | 'rating'>): RGB => (blade.rating ? RATED_RGB : BLADE_RGB[blade.kind]);
const POST: RGB = [0.24, 0.19, 0.16];
const RIM: RGB = [0.10, 0.12, 0.17];
const SNOW: RGB = [0.88, 0.93, 0.97];
/** How far the post goes into the snow, so it stays planted where the coarse mesh and the rules' height differ. */
const FOOTING = 8;

export interface BladeFrame {
  post: Signpost;
  blade: SignBlade;
  /** Height of the board's lower and upper edge. */
  lo: number;
  hi: number;
  /** Tail and tip of the board in the world, and the unit vector across its thickness. */
  tail: [number, number];
  tip: [number, number];
  across: [number, number];
}

/** Where one board hangs: shared by the mesh and by the painted faces laid over it. */
export function bladeFrame(post: Signpost, blade: SignBlade, ground: number): BladeFrame {
  const lo = ground + bladeBase(blade.tier, post.blades.length);
  const { x, y } = post.pos;
  const d = blade.dir;
  return {
    post, blade, lo, hi: lo + SIGN.blade.height,
    tail: [x - d.x * SIGN.blade.tail, y - d.y * SIGN.blade.tail],
    tip: [x + d.x * SIGN.blade.length, y + d.y * SIGN.blade.length],
    across: [-d.y, d.x],
  };
}

export interface SignpostMesh {
  vertices: number[];
  shadows: StructureShadow[];
  triangles: number;
}

/** Every signpost as triangles, standing on the ground `sample` gives. */
export function signpostMesh(sample: (x: number, y: number) => number, posts: readonly Signpost[] = signposts()): SignpostMesh {
  const vertices: number[] = [];
  const shadows: StructureShadow[] = [];
  /** A flat face, lit from the side `out` points to. */
  const face = (points: readonly Point[], out: Point, color: RGB, glow = 0): void => {
    const [a, b, c] = points;
    const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
    const cx = c[0] - a[0], cy = c[1] - a[1], cz = c[2] - a[2];
    let east = by * cz - bz * cy, up = bx * cy - by * cx, south = bz * cx - bx * cz;
    const length = Math.hypot(east, up, south);
    if (length < 1e-6) return;
    const flip = east * out[0] + south * out[1] + up * out[2] < 0 ? -1 : 1;
    east *= flip / length; up *= flip / length; south *= flip / length;
    for (let i = 1; i < points.length - 1; i++) {
      for (const p of [a, points[i], points[i + 1]]) vertices.push(p[0], p[1], p[2], east, up, south, color[0], color[1], color[2], glow);
    }
  };

  for (const post of posts) {
    const { x, y } = post.pos;
    const ground = sample(x, y);
    const top = ground + postHeight(post.blades.length);
    const h = SIGN.post / 2;
    const foot = ground - FOOTING;
    face([[x - h, y + h, foot], [x + h, y + h, foot], [x + h, y + h, top], [x - h, y + h, top]], [0, 1, 0], POST);
    face([[x - h, y - h, foot], [x + h, y - h, foot], [x + h, y - h, top], [x - h, y - h, top]], [0, -1, 0], POST);
    face([[x + h, y - h, foot], [x + h, y + h, foot], [x + h, y + h, top], [x + h, y - h, top]], [1, 0, 0], POST);
    face([[x - h, y - h, foot], [x - h, y + h, foot], [x - h, y + h, top], [x - h, y - h, top]], [-1, 0, 0], POST);
    face([[x - h, y - h, top], [x + h, y - h, top], [x + h, y + h, top], [x - h, y + h, top]], [0, 0, 1], SNOW);

    for (const blade of post.blades) {
      const f = bladeFrame(post, blade, ground);
      const mid = (f.lo + f.hi) / 2;
      const d = blade.dir;
      const shoulder: [number, number] = [f.tip[0] - d.x * SIGN.blade.tip, f.tip[1] - d.y * SIGN.blade.tip];
      const t = SIGN.blade.thick / 2;
      // The board's outline, tail to tip and back: a rectangle that comes to a point at the far end.
      const outline: [number, number, number][] = [
        [f.tail[0], f.tail[1], f.lo], [shoulder[0], shoulder[1], f.lo], [f.tip[0], f.tip[1], mid], [shoulder[0], shoulder[1], f.hi], [f.tail[0], f.tail[1], f.hi],
      ];
      const side = (k: number): Point[] => outline.map(([px, py, pz], i) => {
        const depth = i === 2 ? 0 : t * k;
        return [px + f.across[0] * depth, py + f.across[1] * depth, pz];
      });
      const near = side(1);
      const far = side(-1);
      const color = bladeRgb(blade);
      face(near, [f.across[0], f.across[1], 0], color, 0.12);
      face(far, [-f.across[0], -f.across[1], 0], color, 0.12);
      const centre: Point = [(f.tail[0] + f.tip[0]) / 2, (f.tail[1] + f.tip[1]) / 2, mid];
      for (let i = 0; i < outline.length; i++) {
        const j = (i + 1) % outline.length;
        const out: Point = [(near[i][0] + near[j][0]) / 2 - centre[0], (near[i][1] + near[j][1]) / 2 - centre[1], (near[i][2] + near[j][2]) / 2 - centre[2]];
        // The top edge carries a line of snow; the rest is the board's dark rim.
        // The two bevels taper to a shared point; there is no fourth corner to tessellate.
        const rim = i === 1 ? [near[i], near[j], far[i]]
          : i === 2 ? [near[i], near[j], far[j]] : [near[i], near[j], far[j], far[i]];
        face(rim, out, i === 3 ? SNOW : RIM);
      }
    }
    shadows.push({ x, y, half: SIGN.post, height: postHeight(post.blades.length) });
  }
  return { vertices, shadows, triangles: vertices.length / (SIGN_VERTEX * 3) };
}
