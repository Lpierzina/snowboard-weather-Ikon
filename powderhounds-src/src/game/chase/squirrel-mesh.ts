// The squirrels of Moxie's day off as solid figures for the follow camera: a body, a head with ears and eyes, four
// legs and the brush of a tail that is most of a squirrel, in the coats their painted figures have (art/atlas.ts).
// Like Moxie and the riders they are lit triangles, seen from wherever the camera stands, so one sat on a bough is
// a squirrel on a bough from under it, behind it or beside it.
//
// A squirrel is built in its own space: nose along +x, left along +y, up +z, the snow under its feet at z 0, in the
// same units its painted figure is drawn in (about thirty from nose to the tip of a streaming tail). Each pose is
// built once and kept; the scene turns it to face the way the squirrel faces and sets it down where it is.
// Pure numbers: no Phaser, no DOM, no WebGL.

import type { SquirrelKind } from '../../sim/squirrels';

/** The three coats: the fur of the back, the paler front, and the brush. */
export const SQUIRREL_COATS: Record<SquirrelKind, { coat: string; belly: string; tail: string }> = {
  white: { coat: '#f7f9fc', belly: '#ffffff', tail: '#ffffff' },
  gray: { coat: '#8b929d', belly: '#dfe3e9', tail: '#a9b0bb' },
  brown: { coat: '#9a5a2a', belly: '#ecca9c', tail: '#bd7436' },
};

/**
 * - `sit`: up on its haunches, forepaws at its chest, the tail curled up its back. Watching, or scolding.
 * - `run`: a bound, gathered at `phase` 0 and stretched out at 0.5.
 * - `nose`: on all fours with its nose in the snow, the tail arched over it.
 * - `climb`: the same bound stood on end, belly to the trunk, head up.
 */
export type SquirrelStance = 'sit' | 'run' | 'nose' | 'climb';

export interface SquirrelPose {
  stance: SquirrelStance;
  /** 0..1 through a bound. */
  phase: number;
  /** The tail: 0.5 at rest, swung either way of it as it flicks. */
  flick: number;
}

/** Position, normal and colour: nine floats a vertex, the same layout as the dog's and the riders'. */
export const SQUIRREL_VERTEX = 9;

export interface SquirrelMesh {
  data: Float32Array;
  /** Vertices. */
  count: number;
}

type RGB = readonly [number, number, number];
const rgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const EYE = rgb('#14121a');
const NOSE = rgb('#2a2530');
const EAR_INNER = rgb('#c9958a');

/** How many poses of each stance are kept: a bound in this many steps, a flick of the tail in this many. */
const STEPS = { run: 8, climb: 8, sit: 5, nose: 1 } as const;

type Paint = (nx: number, ny: number, nz: number) => RGB;

class Build {
  readonly out: number[] = [];
  /** Stood on end for a climb: what was forward is up, and what was down is toward the trunk. */
  upright = false;

  private vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: RGB): void {
    if (this.upright) this.out.push(-z, y, x + CLIMB_LIFT, -nz, ny, nx, c[0], c[1], c[2]);
    else this.out.push(x, y, z, nx, ny, nz, c[0], c[1], c[2]);
  }

  /**
   * A rounded lump: `rx` along its own length, `ry` across, `rz` deep, its length tipped up by `tilt` radians from
   * level (so 0 lies along the squirrel and π/2 stands on end). `paint` is asked for a colour by which way a face
   * looks in the lump's own space, so a belly can be paler than a back.
   */
  blob(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, tilt: number, paint: Paint, segs = 7, lats = 5): void {
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    // Rings from the tail end to the nose end of it.
    const ring = (i: number, j: number): number[] => {
      const phi = -Math.PI / 2 + (Math.PI * i) / lats;
      const theta = (Math.PI * 2 * j) / segs;
      const ux = Math.sin(phi);
      const uy = Math.cos(phi) * Math.cos(theta);
      const uz = Math.cos(phi) * Math.sin(theta);
      const px = ux * rx;
      const pz = uz * rz;
      let nx = ux / rx;
      let ny = uy / ry;
      let nz = uz / rz;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      return [cx + px * ct - pz * st, cy + uy * ry, cz + px * st + pz * ct, nx * ct - nz * st, ny, nx * st + nz * ct, nx, ny, nz];
    };
    for (let i = 0; i < lats; i++) {
      for (let j = 0; j < segs; j++) {
        const a = ring(i, j);
        const b = ring(i, j + 1);
        const c = ring(i + 1, j + 1);
        const d = ring(i + 1, j);
        const face = (p: number[], q: number[], r: number[]): void => {
          const colour = paint((p[6] + q[6] + r[6]) / 3, (p[7] + q[7] + r[7]) / 3, (p[8] + q[8] + r[8]) / 3);
          for (const v of [p, q, r]) this.vertex(v[0], v[1], v[2], v[3], v[4], v[5], colour);
        };
        // At either end the ring is a point, and the quad a triangle.
        if (i > 0) face(a, b, c);
        if (i < lats - 1) face(a, c, d);
      }
    }
  }

  /** An ear: a small cone standing on the head, leaning back. */
  cone(bx: number, by: number, bz: number, r: number, tall: number, lean: number, side: number, outer: RGB, inner: RGB): void {
    const tip = [bx - lean, by + side * 0.25, bz + tall];
    const n = 4;
    for (let k = 0; k < n; k++) {
      const a0 = (Math.PI * 2 * k) / n;
      const a1 = (Math.PI * 2 * (k + 1)) / n;
      const p = [bx + Math.cos(a0) * r, by + Math.sin(a0) * r * 0.6, bz];
      const q = [bx + Math.cos(a1) * r, by + Math.sin(a1) * r * 0.6, bz];
      const mid = (a0 + a1) / 2;
      const nx = Math.cos(mid) * 0.85;
      const ny = Math.sin(mid) * 0.85;
      const nz = 0.5;
      // The side of the ear that faces outward from the head is its hollow.
      const colour = Math.sin(mid) * side > 0.5 ? inner : outer;
      this.vertex(p[0], p[1], p[2], nx, ny, nz, colour);
      this.vertex(q[0], q[1], q[2], nx, ny, nz, colour);
      this.vertex(tip[0], tip[1], tip[2], nx, ny, nz, colour);
    }
  }
}

/** A climbing squirrel is the bound stood on end and lifted so that its hind feet are where it is put. */
const CLIMB_LIFT = 8;

const cache = new Map<string, SquirrelMesh>();

/** A point `(ox, oz)` out from `c` in a frame tipped up by `tilt`. */
const off = (cx: number, cz: number, tilt: number, ox: number, oz: number): [number, number] => [cx + ox * Math.cos(tilt) - oz * Math.sin(tilt), cz + ox * Math.sin(tilt) + oz * Math.cos(tilt)];

function shape(b: Build, kind: SquirrelKind, stance: Exclude<SquirrelStance, 'climb'>, stretch: number, flick: number): void {
  const k = SQUIRREL_COATS[kind];
  const coat = rgb(k.coat);
  const belly = rgb(k.belly);
  const brush = rgb(k.tail);
  // The front of it paler than its back; on a white one, a little shade so that it has a shape at all on the snow.
  const under = kind === 'white' ? mix(belly, rgb('#d9e2ee'), 0.5) : belly;
  const two: Paint = (_nx, _ny, nz) => (nz < -0.32 ? under : coat);
  const plain: Paint = () => coat;
  const s = stretch;

  let bodyX = 0, bodyZ = 0, bodyTilt = 0, bodyLen = 0, bodyDeep = 0;
  let headX = 0, headZ = 0, headTilt = 0;
  let tailX = 0, tailZ = 0;
  let angles: number[];
  if (stance === 'sit') {
    bodyX = -0.6; bodyZ = 6.2; bodyTilt = 1.05; bodyLen = 5.4; bodyDeep = 3.9;
    headX = 2.6; headZ = 12.3; headTilt = -0.05;
    tailX = -4.0; tailZ = 2.6;
    // Up its back, over, and the tip curled away again: the shape a squirrel is known by.
    angles = [1.25, 1.55, 1.75, 1.6, 1.05, 0.45];
    b.blob(-1.6, 2.7, 2.7, 3.3, 1.9, 2.7, 0.3, plain, 6, 4);
    b.blob(-1.6, -2.7, 2.7, 3.3, 1.9, 2.7, 0.3, plain, 6, 4);
    b.blob(1.9, 2.8, 0.6, 2.5, 1.0, 0.6, 0, plain, 5, 3);
    b.blob(1.9, -2.8, 0.6, 2.5, 1.0, 0.6, 0, plain, 5, 3);
    // Forepaws held at its chest.
    b.blob(2.9, 1.5, 7.4, 1.9, 0.75, 0.75, -0.9, plain, 5, 3);
    b.blob(2.9, -1.5, 7.4, 1.9, 0.75, 0.75, -0.9, plain, 5, 3);
  } else {
    const nose = stance === 'nose';
    bodyZ = 4.6 + 0.5 * s;
    bodyTilt = nose ? -0.16 : 0.08 * (1 - 2 * s);
    bodyLen = 6.2 + 1.3 * s;
    bodyDeep = 3.6 - 0.4 * s;
    headTilt = nose ? -0.75 : -0.15;
    headX = nose ? bodyLen + 1.3 : bodyLen + 2.2;
    headZ = nose ? 3.1 : bodyZ + 1.4 + 0.5 * s;
    tailX = -bodyLen + 0.8;
    tailZ = bodyZ + 0.6;
    const gathered = [1.15, 1.25, 1.1, 0.85, 0.55, 0.3];
    const streaming = [0.35, 0.22, 0.12, 0.1, 0.18, 0.3];
    const arched = [1.25, 1.45, 1.3, 0.95, 0.6, 0.35];
    angles = nose ? arched : gathered.map((g, i) => g + (streaming[i] - g) * s);
    for (const side of [1, -1]) {
      // Hind leg: the thigh, the leg from the hip to the foot, and the long hind foot.
      b.blob(-3.6 - 0.6 * s, side * 2.5, bodyZ - 1.2, 3.0, 1.7, 2.9, 0.5 - 0.9 * s, plain, 6, 4);
      const hip = [-3.8, bodyZ - 2.6];
      const foot = nose ? [-2.2, 0.5] : [-0.5 - 9.0 * s, 0.5 + 1.9 * s];
      const hl = Math.hypot(foot[0] - hip[0], foot[1] - hip[1]);
      b.blob((hip[0] + foot[0]) / 2, side * 2.6, (hip[1] + foot[1]) / 2, hl / 2 + 0.5, 0.9, 0.9, Math.atan2(foot[1] - hip[1], foot[0] - hip[0]), plain, 5, 3);
      b.blob(foot[0] + 0.9, side * 2.7, foot[1], 1.9, 0.9, 0.55, nose ? 0 : -0.5 * s, plain, 5, 3);
      // Foreleg: shoulder to paw.
      const shoulder = [4.0, bodyZ - 2.2];
      const paw = nose ? [5.0, 0.5] : [2.6 + 7.0 * s, 0.5 + 2.1 * s];
      const fl = Math.hypot(paw[0] - shoulder[0], paw[1] - shoulder[1]);
      b.blob((shoulder[0] + paw[0]) / 2, side * 2.0, (shoulder[1] + paw[1]) / 2, fl / 2 + 0.4, 0.75, 0.75, Math.atan2(paw[1] - shoulder[1], paw[0] - shoulder[0]), plain, 5, 3);
    }
  }
  b.blob(bodyX, 0, bodyZ, bodyLen, 3.4, bodyDeep, bodyTilt, stance === 'sit' ? (nx, _ny, nz) => (nz < -0.25 && nx > -0.5 ? under : coat) : two, 8, 6);

  // The head, and what makes it a face: muzzle, nose, eyes, ears.
  b.blob(headX, 0, headZ, 3.5, 3.0, 3.0, headTilt, two, 7, 5);
  const [mx, mz] = off(headX, headZ, headTilt, 2.9, -0.55);
  b.blob(mx, 0, mz, 1.7, 1.45, 1.3, headTilt, two, 6, 4);
  const [nx0, nz0] = off(headX, headZ, headTilt, 4.45, -0.4);
  b.blob(nx0, 0, nz0, 0.6, 0.6, 0.5, headTilt, () => NOSE, 4, 3);
  const [ex, ez] = off(headX, headZ, headTilt, 1.35, 0.85);
  const [rx0, rz0] = off(headX, headZ, headTilt, -1.0, 2.35);
  for (const side of [1, -1]) {
    b.blob(ex, side * 2.5, ez, 0.8, 0.5, 0.8, headTilt, () => EYE, 5, 3);
    b.cone(rx0, side * 1.7, rz0, 1.15, 2.6, 0.5, side, coat, kind === 'white' ? EAR_INNER : mix(coat, EAR_INNER, 0.6));
  }

  // The brush: lumps strung along its curve, fat in the middle, each over the last so that it is one tail.
  const radii = [1.6, 2.3, 2.75, 2.75, 2.3, 1.55];
  let px = tailX;
  let pz = tailZ;
  const swing = (flick - 0.5) * 0.9;
  for (let i = 0; i < angles.length; i++) {
    const theta = angles[i] + swing * (i / (angles.length - 1));
    const nxp = px - Math.cos(theta) * 2.5;
    const nzp = pz + Math.sin(theta) * 2.5;
    const tip = i === angles.length - 1;
    const paint: Paint = tip && kind !== 'white' ? () => mix(brush, belly, 0.55) : (_a, _b, nz) => (nz < -0.55 ? mix(brush, belly, 0.35) : brush);
    b.blob((px + nxp) / 2, 0, (pz + nzp) / 2, 2.15, radii[i], radii[i], Math.PI - theta, paint, 6, 4);
    px = nxp;
    pz = nzp;
  }
}

/** The mesh for a pose: built the first time that pose is asked for, and the same one handed back after. */
export function squirrelMesh(kind: SquirrelKind, pose: SquirrelPose): SquirrelMesh {
  const steps = STEPS[pose.stance];
  const bound = pose.stance === 'run' || pose.stance === 'climb';
  const phase = bound ? Math.floor((((pose.phase % 1) + 1) % 1) * steps) % steps : 0;
  const flick = bound ? 0 : Math.round(Math.min(1, Math.max(0, pose.flick)) * (STEPS.sit - 1));
  const key = `${kind}|${pose.stance}|${phase}|${flick}`;
  let mesh = cache.get(key);
  if (mesh) return mesh;
  const b = new Build();
  b.upright = pose.stance === 'climb';
  // A bound: gathered, stretched, gathered. On a trunk it never gathers right up, or it would let go.
  const stretch = 0.5 - 0.5 * Math.cos((Math.PI * 2 * (phase + 0.5)) / steps);
  if (pose.stance === 'sit') shape(b, kind, 'sit', 0, flick / (STEPS.sit - 1));
  else if (pose.stance === 'nose') shape(b, kind, 'nose', 0.15, 0.5);
  else shape(b, kind, 'run', pose.stance === 'climb' ? 0.35 + 0.65 * stretch : stretch, 0.5);
  mesh = { data: new Float32Array(b.out), count: b.out.length / SQUIRREL_VERTEX };
  cache.set(key, mesh);
  return mesh;
}

/** The size of a pose's mesh: the box it fills in its own space. For the tests. */
export function squirrelBounds(mesh: SquirrelMesh): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.count; i++) {
    for (let a = 0; a < 3; a++) {
      const v = mesh.data[i * SQUIRREL_VERTEX + a];
      if (v < min[a]) min[a] = v;
      if (v > max[a]) max[a] = v;
    }
  }
  return { min, max };
}
