// The snowcat in the Lead's hands: what each device asks of the machine, and what the dash says back.
//
// Nothing here moves the snowcat. The rules do that: this turns a stick, two triggers, four keys or a thumb into the
// three numbers the rules take (steer, throttle, brake), and reads the machine's speed and direction back off the
// shared state for the readout. No DOM and no scene, so the specs test it as it is.

import type { Vec } from '../sim/geometry';
import type { MissionState } from '../sim/types';

/**
 * What the hands ask of the machine. `steer` is -1 hard left to 1 hard right. `throttle` and `brake` are 0..1 on
 * each pedal: the brake slows it, and held at a standstill backs it up.
 */
export interface SnowcatInput {
  steer: number;
  throttle: number;
  brake: number;
}

/** How the machine is moving, where the rules keep it. Any of it may be missing. */
export interface SnowcatMotion {
  /** Along its heading, in world units a second. Negative backing up. */
  speed?: number;
  /** Radians a second, positive turning right. */
  yawRate?: number;
  throttle?: number;
  brake?: number;
  /** 0..1, a blow this frame. */
  impact?: number;
  /** Radians, world axes: the way it points, as the rules have it this step. */
  heading?: number;
  /** Each belt's own speed over the snow. */
  tracks?: { left: number; right: number };
  /** Reverse is selected, moving yet or not. */
  reverse?: boolean;
  /** Held against the edge of its road, a closure or something solid, and why. */
  blocked?: boolean;
  reason?: string;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Under this, nothing is being asked: a trigger resting on its spring, a stick inside its dead zone. */
export const CAT_INPUT_REST = 0.01;

/** The rules' own account of the machine's motion (`state.cat.motion`), or null where they do not keep one. */
export function catMotion(s: Pick<MissionState, 'cat'>): SnowcatMotion | null {
  const motion = (s.cat as { motion?: unknown }).motion;
  if (!motion || typeof motion !== 'object') return null;
  const m = motion as Record<string, unknown>;
  const out: SnowcatMotion = {};
  for (const key of ['speed', 'yawRate', 'throttle', 'brake', 'impact', 'heading'] as const) {
    const v = num(m[key]);
    if (v !== undefined) out[key] = v;
  }
  const belts = m.tracks as { left?: unknown; right?: unknown } | null | undefined;
  const left = num(belts?.left);
  const right = num(belts?.right);
  if (left !== undefined && right !== undefined) out.tracks = { left, right };
  if (typeof m.reverse === 'boolean') out.reverse = m.reverse;
  if (m.status === 'blocked') {
    out.blocked = true;
    if (typeof m.reason === 'string' && m.reason) out.reason = m.reason;
  }
  return out;
}

/** A controller: the left stick steers, the right trigger is the throttle, the left one the brake and reverse. */
export function padCatInput(pad: { left: Vec; rt: number; lt: number }): SnowcatInput {
  return { steer: clamp(pad.left.x || 0, -1, 1), throttle: clamp(pad.rt || 0, 0, 1), brake: clamp(pad.lt || 0, 0, 1) };
}

/**
 * The keys and a thumbstick, read as the machine's own controls: up is the throttle, down the brake and reverse,
 * left and right steer. `move` is in screen axes, y down. `brake` is a brake held by itself: the key, the button.
 */
export function compassCatInput(move: Vec, brake = false): SnowcatInput {
  const x = Number.isFinite(move.x) ? move.x : 0;
  const y = Number.isFinite(move.y) ? move.y : 0;
  return { steer: clamp(x, -1, 1), throttle: Math.min(1, Math.max(0, -y)), brake: brake ? 1 : Math.min(1, Math.max(0, y)) };
}

/** Something is being asked of the machine. With nothing asked, a route it is following is left to be followed. */
export function catEngaged(input: SnowcatInput | null): boolean {
  return !!input && Math.max(input.throttle, input.brake, Math.abs(input.steer)) > CAT_INPUT_REST;
}

/**
 * Hands the input to the rules. True when they took it. Rules that keep no direct controls for the snowcat are
 * left alone and the caller drives by direction instead (`catCompassMove`).
 */
export function sendCatInput(sim: object, input: SnowcatInput | null): boolean {
  const take = (sim as { setSnowcatInput?: (input: SnowcatInput | null) => void }).setSnowcatInput;
  if (typeof take !== 'function') return false;
  take.call(sim, input ? { steer: clamp(input.steer, -1, 1), throttle: clamp(input.throttle, 0, 1), brake: clamp(input.brake, 0, 1) } : null);
  return true;
}

/** How far ahead of the machine the direction is turned at full lock, where it is driven by direction: radians. */
const COMPASS_LOCK = 1.1;

/**
 * The same input as a direction on the mountain, for rules that take only that: the way the machine faces, turned
 * by the steering, as long as the throttle is down. There is no backing up in it: the brake only lets go.
 */
export function catCompassMove(input: SnowcatInput | null, facing: Vec): Vec {
  if (!input) return { x: 0, y: 0 };
  const go = clamp(input.throttle - input.brake, 0, 1);
  const far = Math.hypot(facing.x, facing.y);
  if (go <= CAT_INPUT_REST || !(far > 1e-6)) return { x: 0, y: 0 };
  const turn = clamp(input.steer, -1, 1) * COMPASS_LOCK;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const fx = facing.x / far;
  const fy = facing.y / far;
  // y runs down the map, so a turn to the right is a turn clockwise as the map is seen.
  return { x: (fx * c - fy * s) * go, y: (fx * s + fy * c) * go };
}

export type CatGear = 'F' | 'N' | 'R';

export const CAT_GEAR_WORD: Record<CatGear, string> = { F: 'Forward', N: 'Stopped', R: 'Reverse' };

/** Slower than this, in world units a second, the machine counts as standing. */
export const CAT_STANDING = 2;

/**
 * The dash: how fast the machine is going along its own heading, and which way. Read from the rules where they
 * say; where they do not, measured from where it was a moment ago on the shift's own clock. Call `step` once a frame.
 */
export class CatGauge {
  /** World units a second along its heading: negative backing up. */
  speed = 0;
  gear: CatGear = 'N';
  /** 0..1 on the brake, where the rules say. */
  brake = 0;
  /** Held against something, where the rules say, and their word for what. */
  blocked = false;
  reason = '';
  private last: Vec | null = null;
  private lastAt = NaN;

  reset(): void {
    this.speed = this.brake = 0;
    this.blocked = false;
    this.reason = '';
    this.gear = 'N';
    this.last = null;
    this.lastAt = NaN;
  }

  step(s: Pick<MissionState, 'cat' | 'clock'>): void {
    const at = s.clock.shift;
    const pos = s.cat.pos;
    const motion = catMotion(s);
    const dt = at - this.lastAt;
    if (motion?.speed !== undefined) this.speed = motion.speed;
    else if (!this.last || !(dt >= 0) || dt > 1 || Math.hypot(pos.x - this.last.x, pos.y - this.last.y) > 200) this.speed = 0;
    else if (dt > 0) {
      const far = Math.hypot(s.cat.facing.x, s.cat.facing.y) || 1;
      const along = ((pos.x - this.last.x) * s.cat.facing.x + (pos.y - this.last.y) * s.cat.facing.y) / far / dt;
      this.speed += (clamp(along, -400, 400) - this.speed) * (1 - Math.exp(-dt * 8));
      if (Math.abs(this.speed) < 0.05) this.speed = 0;
    }
    this.brake = clamp(motion?.brake ?? 0, 0, 1);
    this.last = { x: pos.x, y: pos.y };
    this.lastAt = at;
    this.blocked = motion?.blocked === true;
    this.reason = motion?.reason ?? '';
    // Reverse shows as soon as it is selected, before the belts have taken up.
    this.gear = this.speed < -CAT_STANDING || (motion?.reverse === true && this.speed <= CAT_STANDING) ? 'R' : this.speed > CAT_STANDING ? 'F' : 'N';
  }
}
