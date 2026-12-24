// Moxie's ears, for the field view and for the player's hand on the 2-D map. A dog hears far better than anyone on
// the crew: a squirrel scrabbling across the snow or chirping in alarm a long way off, one picking quietly at a cone
// nearer in. Someone under the snow is heard only as the rules have it: the bearing of their last whistle, shout or
// radio crackle, and how loud it was, never where they are. Pure numbers, from the rules' own state.

import type { Vec } from './geometry';

export const MOXIE_HEARING = {
  /**
   * How far she hears a squirrel, world units (5 to a metre): one on the move or chirping, and one foraging quietly.
   * Both are well past the 340 at which her ears turn to one in the rules: in the field view the player is her ears.
   */
  squirrel: { moving: 820, quiet: 420 },
  /** The most she keeps track of at once. */
  most: 4,
  /**
   * The player's hand on the 2-D map: a stick held within `cone` radians of something she hears or smells is bent
   * toward it, by `pull` of the difference inside half the cone and less and less out to its edge. A stick barely
   * touched (under `least`) is left alone.
   */
  assist: { cone: 0.5, pull: 0.65, least: 0.2 },
} as const;

export interface Heard {
  /** Which way, a unit vector on the map. */
  toward: Vec;
  /** How far, where she can tell (a squirrel); null for a call from under the snow, which is only a bearing. */
  far: number | null;
  on: 'human' | 'squirrel';
  /** 0..1. */
  loud: number;
}

export interface HearingSquirrel {
  pos: Vec;
  mode: string;
  chirp: number;
}

/**
 * What she can hear from where she stands, the call from under the snow first, then squirrels nearest first. Treed
 * squirrels are done with, and one in a tunnel under the snow makes no sound she can place.
 */
export function moxieHears(at: Vec, squirrels: readonly HearingSquirrel[], call: { toward: Vec; loud: number } | null): Heard[] {
  const out: Heard[] = [];
  if (call && call.loud > 0) out.push({ toward: unit(call.toward), far: null, on: 'human', loud: Math.min(1, call.loud) });
  const near: Heard[] = [];
  for (const q of squirrels) {
    if (q.mode === 'treed' || q.mode === 'tunnel') continue;
    const loudly = q.mode !== 'forage' || q.chirp > 0;
    const reach = loudly ? MOXIE_HEARING.squirrel.moving : MOXIE_HEARING.squirrel.quiet;
    const dx = q.pos.x - at.x, dy = q.pos.y - at.y;
    const far = Math.hypot(dx, dy);
    if (far > reach || far < 1) continue;
    near.push({ toward: { x: dx / far, y: dy / far }, far, on: 'squirrel', loud: 1 - far / reach });
  }
  near.sort((a, b) => (a.far ?? 0) - (b.far ?? 0));
  for (const h of near) {
    if (out.length >= MOXIE_HEARING.most) break;
    out.push(h);
  }
  return out;
}

/**
 * The stick, bent toward what she is after: of the bearings given, the one nearest the way the stick points, if it is
 * within the cone. Its length is kept, so the speed is the player's own; outside the cone, or with no bearings, the
 * stick is as it was.
 */
export function assistMove(move: Vec, aims: readonly (Vec | null | undefined)[]): Vec {
  const A = MOXIE_HEARING.assist;
  const strength = Math.hypot(move.x, move.y);
  if (strength < A.least) return move;
  const heading = Math.atan2(move.y, move.x);
  let bend = 0;
  let closest: number = A.cone;
  for (const aim of aims) {
    if (!aim || (aim.x === 0 && aim.y === 0)) continue;
    const off = wrap(Math.atan2(aim.y, aim.x) - heading);
    if (Math.abs(off) >= closest) continue;
    closest = Math.abs(off);
    // Full pull inside half the cone, easing off to nothing at its edge, so the bend never snaps on or off.
    const t = clamp01((A.cone - Math.abs(off)) / (A.cone / 2));
    bend = off * A.pull * t * t * (3 - 2 * t);
  }
  if (bend === 0) return move;
  const a = heading + bend;
  return { x: Math.cos(a) * strength, y: Math.sin(a) * strength };
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const unit = (v: Vec): Vec => {
  const l = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / l, y: v.y / l };
};
