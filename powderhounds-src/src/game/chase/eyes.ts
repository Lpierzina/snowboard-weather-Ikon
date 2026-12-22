// First-Person: the follow camera's lens put at the eyes of whoever is played, the Lead behind their goggles or
// Moxie with her nose in front of her. Pure numbers: no Phaser, no DOM, no WebGL, so where the eyes are and which way
// they look is tested without a browser. The scene hands the result to `ChaseRig.seat`, the same lens the snowcat's
// driver looks through.
//
// World points are (x east, y south, h up), in the world units the rules use; map angles are atan2 of y over x, as
// everywhere in the follow camera. People and the dog are drawn at `FIGURE.follow` of their old size in it, so their
// eyes are where the drawn figure's are, not where a full-size one's would be.

import { FIGURE } from '../figure-scale';

export type EyesOf = 'lead' | 'moxie';

export const EYES = {
  lead: {
    /** Eye height standing and riding upright, and folded into a full tuck, in world units at the follow size. */
    stand: 31 * FIGURE.follow,
    tuck: 21 * FIGURE.follow,
    /** How far ahead of the hips the eyes are, riding: over the boots, a little forward. */
    ahead: 2.2,
    /**
     * The eyes are tipped below level by `rest`, and further down a slope by `slope` of its angle, so a rider sees the
     * snow they are about to ride and not the sky over it. A tuck looks a little lower again.
     */
    rest: -0.13,
    slope: 0.7,
    tuckDown: -0.05,
    /** The lens: the angle from top to bottom, opening by `rush` at top speed (`fast`, world units a second). */
    fov: 1.12,
    rush: 0.22,
    fast: 210,
    /** How much of the rider's lean the head takes as roll, and the most it ever rolls. */
    lean: 0.22,
    roll: 0.2,
    /** Riding, the head looks this much of the way from where the skis point to where the camera behind would look. */
    toFall: 0.35,
    /** How far the ground is sampled ahead and behind for the slope, in world units. */
    reach: 46,
  },
  moxie: {
    /** Her eyes, low over the snow, and how far ahead of the middle of her: a nose-length short of the tip of it. */
    eye: 14 * FIGURE.follow * FIGURE.dog,
    ahead: 19 * FIGURE.follow * FIGURE.dog,
    rest: -0.06,
    slope: 0.55,
    /** A dog's wide eyes, and at a sprint wider again. */
    fov: 1.2,
    rush: 0.16,
    fast: 140,
    /** The bob of her head at a trot and at a run, world units, and how often a stride. */
    bob: 0.7,
    reach: 30,
  },
  /** Never nearer the snow than this, wherever the drawn snow dips under the eyes. */
  clear: 2.5,
  /** How fast the look comes round to where it is wanted, a second: the head is quicker than the camera behind. */
  turn: 7,
  /** How far the picture sees. */
  far: 9000,
} as const;

export interface EyeInput {
  who: EyesOf;
  /** Where the Lead's hips or the middle of Moxie are on the map. */
  x: number;
  y: number;
  /** The drawn snow's height under a point. */
  ground: (x: number, y: number) => number;
  /** Which way the eyes look, as a map angle, before the slope tips them. */
  yaw: number;
  /** What the player adds to that by tipping the view: negative looks up. */
  tilt: number;
  /** Height off the snow in the air (a hop, a drop, a leap), world units. */
  air: number;
  /** 0..1, how far down in a tuck (the Lead); 0 for Moxie. */
  tuck: number;
  /** -1..1, the rider's lean into a turn. */
  lean: number;
  speed: number;
  /** Seconds, for the stride's bob. */
  time: number;
  reduced: boolean;
}

export interface EyeShot {
  eye: [number, number, number];
  forward: [number, number, number];
  up: [number, number, number];
  /** The lens's angle from top to bottom. */
  fov: number;
  far: number;
  /** The angle the eyes are tipped by, negative down, and how much they are rolled, for a check from outside. */
  pitch: number;
  roll: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** The grade of the drawn snow along `yaw` at a point: rise over run, negative downhill. */
export function gradeAlong(ground: (x: number, y: number) => number, x: number, y: number, yaw: number, reach: number): number {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const ahead = ground(x + c * reach, y + s * reach);
  const behind = ground(x - c * reach * 0.5, y - s * reach * 0.5);
  return (ahead - behind) / (reach * 1.5);
}

/**
 * Where the eyes are and which way they look this frame. Riding down a slope the eyes tip down it; up in the air they
 * rise with the rider; folded in a tuck they come down; in a carve the head rolls with the lean, a little.
 */
export function eyeShot(input: EyeInput): EyeShot {
  const lead = input.who === 'lead';
  const E = lead ? EYES.lead : EYES.moxie;
  const c = Math.cos(input.yaw);
  const s = Math.sin(input.yaw);
  const tuck = clamp(input.tuck, 0, 1);
  let height: number;
  let x = input.x;
  let y = input.y;
  if (lead) {
    height = EYES.lead.stand + (EYES.lead.tuck - EYES.lead.stand) * tuck;
    x += c * EYES.lead.ahead;
    y += s * EYES.lead.ahead;
  } else {
    x += c * EYES.moxie.ahead;
    y += s * EYES.moxie.ahead;
    const stride = input.reduced ? 0 : clamp(input.speed / EYES.moxie.fast, 0, 1);
    height = EYES.moxie.eye + EYES.moxie.bob * stride * Math.sin(input.time * (6 + 6 * stride));
  }
  const under = input.ground(x, y);
  const z = Math.max(under + EYES.clear, under + height + Math.max(0, input.air));
  const grade = gradeAlong(input.ground, x, y, input.yaw, E.reach);
  // In the air the snow under the eyes is no guide: the look stays as it was tipped when they left it.
  const slope = input.air > 1 ? 0 : Math.atan(grade);
  const pitch = clamp(E.rest + E.slope * Math.min(0, slope) + 0.3 * Math.max(0, slope) + (lead ? EYES.lead.tuckDown * tuck : 0) - input.tilt, -1.1, 0.9);
  const roll = lead && !input.reduced ? clamp(input.lean * EYES.lead.lean, -EYES.lead.roll, EYES.lead.roll) : 0;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const forward: [number, number, number] = [c * cp, s * cp, sp];
  // Up, square to the look, rolled about it: a lean to the right (positive) tips the top of the picture right.
  const upLevel: [number, number, number] = [-c * sp, -s * sp, cp];
  const right: [number, number, number] = [-s, c, 0];
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const up: [number, number, number] = [upLevel[0] * cr + right[0] * sr, upLevel[1] * cr + right[1] * sr, upLevel[2] * cr + right[2] * sr];
  const fov = E.fov + E.rush * clamp(input.speed / E.fast, 0, 1) * (input.reduced ? 0.3 : 1);
  return { eye: [x, y, z], forward, up, fov, far: EYES.far, pitch, roll };
}

/** Eases a look from where it was to where it is wanted, the short way round. */
export function easeLook(from: number, to: number, dt: number, rate: number = EYES.turn): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return from + d * (1 - Math.exp(-dt * rate));
}

/** Blends two map angles the short way round: `k` of the way from `a` to `b`. */
export function blendAngle(a: number, b: number, k: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}
