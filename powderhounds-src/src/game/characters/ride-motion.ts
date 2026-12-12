/**
 * What the ride says about momentum and air, read for the picture: the rider art, the scene and the follow camera.
 *
 * The rules own these fields. Every one is optional here, so a `RideState` from before they existed and one from
 * after are both assignable without a cast, and a ride that reports none of them draws exactly as it always has.
 * Nothing in this file touches Phaser, the DOM or a clock.
 */

import { TRICKS, type TrickState } from '../../sim/tricks';

/** How long one pole plant or one kick lasts: `pushPose` counts down from this to 0. */
export const PUSH_SECONDS = 0.44;

/** The fields of the ride this reads. `air` is null (or absent) on the snow. */
export interface RideMotionSource {
  /** 0..1, how far down in a tuck the rider is. */
  tuck?: number;
  /** Seconds left of the push under way, counting down from `PUSH_SECONDS`; 0 when there is none. */
  pushPose?: number;
  /** Which side the push is on: 1 the rider's right, -1 their left. */
  pushSide?: number;
  air?: {
    /** World units above the snow under the rider. */
    height: number;
    /** World units a second, up positive. */
    vertical: number;
    /** The slope of the flight as it is seen, in radians: tips up positive. */
    pitch: number;
  } | null;
  /** 0..1, how hard the legs are folded by a landing. */
  compression?: number;
}

export interface RideAir {
  height: number;
  vertical: number;
  pitch: number;
}

export interface RideMotion {
  tuck: number;
  pushing: boolean;
  /** 0 as the push starts, 1 as it ends. */
  push: number;
  pushSide: -1 | 1;
  air: RideAir | null;
  compression: number;
}

export const AIR = {
  /** The steepest a rider, ski or board is drawn pitched in the air. */
  pitch: 0.62,
  /** Heights below this level the gear back to the slope, so nothing is drawn through the snow at touchdown. */
  level: 7,
  /** How high the knees are fully drawn up. */
  gather: 12,
  /** Fall speed at which the legs are all the way out again, reaching for the landing. */
  reach: 70,
} as const;

/** The tuck has to be this deep before the body is drawn in it: below, the ride pose is the picture. */
export const TUCK_SHOWN = 0.18;

const REST: RideMotion = { tuck: 0, pushing: false, push: 0, pushSide: 1, air: null, compression: 0 };

const num = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? n : 0);
const unit = (n: unknown): number => Math.min(1, Math.max(0, num(n)));
const ease = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** Read the ride for the picture. Anything missing, null or not a number reads as the rider simply riding. */
export function rideMotion(ride: RideMotionSource | null | undefined): RideMotion {
  if (!ride) return REST;
  const left = Math.min(PUSH_SECONDS, Math.max(0, num(ride.pushPose)));
  const a = ride.air;
  const air = a && typeof a === 'object' && Number.isFinite(a.height)
    ? { height: Math.max(0, a.height), vertical: num(a.vertical), pitch: Math.min(AIR.pitch, Math.max(-AIR.pitch, num(a.pitch))) }
    : null;
  return {
    tuck: unit(ride.tuck),
    pushing: left > 0 && !air,
    push: left > 0 ? 1 - left / PUSH_SECONDS : 0,
    pushSide: num(ride.pushSide) < 0 ? -1 : 1,
    air,
    compression: unit(ride.compression),
  };
}

/** What a trick in the air shows on the figure (see `trickPose`). Every field is 0 for none. */
export interface TrickFit {
  /** 0..1: a hand to the skis or board, knees up and the body folded over them. */
  grab: number;
  /** 0..1: legs and arms thrown wide (a skier's spread eagle). */
  spread: number;
  /** -1..1: the skis or board kicked round across the flight, the body turned against them; the sign is the side. */
  tweak: number;
  /** Radians the whole figure is turned on the spot, for a spin. */
  spin: number;
}

/** How far a tweak turns the gear from the line of flight, radians, at its fullest. */
export const TWEAK_TURN = 0.75;

/**
 * A trick under way, as the figure shows it: eased into the pose through the entry, held through the trick itself,
 * eased out of it through the recovery, and gone while the landing is spotted. A spin turns the figure by as far as
 * the trick has turned the rider; a grab or a tweak is a held pose, as tricks.ts says of them. None reads as null.
 */
export function trickPose(trick: TrickState | null | undefined, kind: 'ski' | 'board' = 'ski'): TrickFit | null {
  const p = trick ? TRICKS[trick.id] : undefined;
  if (!trick || !p) return null;
  const held = trick.phase === 'entry' ? ease(num(trick.t) / p.entry)
    : trick.phase === 'execution' ? 1
    : trick.phase === 'recovery' ? 1 - ease(num(trick.t) / p.recovery)
    : 0;
  const side = trick.dir < 0 ? -1 : 1;
  const fit: TrickFit = { grab: 0, spread: 0, tweak: 0, spin: 0 };
  if (trick.id === 'grab' || trick.id === 'indy') fit.grab = held;
  else if (trick.id === 'spread') fit.spread = held;
  else if (trick.id === 'tweak') fit.tweak = held * side;
  // A shifty is a tweak swung less far, across and straight back.
  else if (trick.id === 'shifty') fit.tweak = 0.8 * held * side;
  else if (trick.id === 'method') {
    fit.grab = held;
    fit.tweak = held * side;
  } else if (trick.id === 'twister') {
    // A skier's legs thrown wide and swung across; a snowboarder's stalefish, grabbed and turned the other way.
    if (kind === 'board') {
      fit.grab = held;
      fit.tweak = -held * side;
    } else {
      fit.spread = 0.7 * held;
      fit.tweak = 0.7 * held * side;
    }
  } else if (trick.id === 'spingrab') {
    fit.spin = num(trick.yaw) * side;
    fit.grab = held;
  } else if (trick.id === 'spin') {
    fit.spin = num(trick.yaw) * side;
    // Wound up and carried round compact: the knees come up a little through the turn.
    fit.grab = 0.25 * held;
  }
  return fit.grab || fit.spread || fit.tweak || fit.spin ? fit : null;
}

/** The pitch the body and gear are drawn at: the flight's, eased level as the snow comes up. */
export function airPitch(air: RideAir): number {
  return air.pitch * ease(air.height / AIR.level);
}

/** 0..1, how far the knees are drawn up: none leaving the lip, most at the top, out again dropping to the landing. */
export function airGather(air: RideAir): number {
  const up = ease(air.height / AIR.gather);
  const reaching = air.vertical < 0 ? ease(-air.vertical / AIR.reach) : 0;
  return up * (1 - 0.6 * reaching);
}

export interface PushStroke {
  /** 0..1, how much of the pole tip or boot sole is on the snow. */
  contact: number;
  /** 0 reaching ahead, 1 at the end of the stroke behind. */
  sweep: number;
  /** How far ahead of the boots the tip or sole is, in rider units. */
  along: number;
  /** How far out to the side it is, before the stance is added. */
  out: number;
  /** How far off the snow it is. */
  lift: number;
  /** 0 until it comes off the snow, 1 when it is back where it started. */
  recover: number;
}

/** When, as a share of the push, the pole or the foot goes down and when it comes off again. */
export const STROKE = {
  ski: { down: 0.2, up: 0.74, from: 6, to: -15, out: 5.2, lift: 5.5 },
  board: { down: 0.16, up: 0.7, from: 2.5, to: -9.5, out: 7.2, lift: 2.8 },
} as const;

/**
 * Where the planted pole tip (ski) or the kicking boot (board) is through one push. The rider art puts the tip or
 * the sole exactly here and the scene throws the snow from here, so the puff comes off the thing that touches.
 */
export function pushStroke(kind: 'ski' | 'board', progress: number): PushStroke {
  const s = STROKE[kind];
  const u = Math.min(1, Math.max(0, num(progress)));
  const reach = ease(u / s.down);
  const off = ease((u - s.up) / (1 - s.up));
  const contact = u < s.down ? 0 : u > s.up ? 0 : 1;
  const sweep = ease((u - s.down) / (s.up - s.down));
  // Reaching: forward to the plant. Sweeping: back under load. Recovering: lifted and carried forward again.
  const along = u <= s.up ? s.from * (0.35 + 0.65 * reach) + (s.to - s.from) * sweep : s.to + (s.from * 0.35 - s.to) * off;
  const lift = u < s.down ? s.lift * (1 - reach) : u > s.up ? s.lift * Math.sin(Math.PI * off) : 0;
  return { contact, sweep, along, out: s.out, lift: Math.max(0, lift), recover: off };
}

/** True on the step the pole or the boot first reaches the snow: when the scene owes the plant its puff. */
export function pushLands(kind: 'ski' | 'board', before: number, now: number): boolean {
  const down = STROKE[kind].down;
  return before < down && now >= down && now <= STROKE[kind].up;
}

/**
 * Where the pole or the boot first touches the snow: rider units ahead of the boots and out to the rider's right.
 * `side` is the pole's side on skis and the toe side on a board; `half` is half the ski stance, in the same units.
 */
export function pushContact(kind: 'ski' | 'board', side: number, half = 0): { along: number; across: number } {
  const s = STROKE[kind];
  return { along: s.from, across: (side < 0 ? -1 : 1) * (kind === 'ski' ? half + s.out : s.out) };
}
