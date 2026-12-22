// THE REPLAY: the last few seconds of the Lead, kept as the picture drew them, and played back from a hero angle.
// A tape of samples, one a frame, holds where the Lead was and how their figure was posed; a clip cut from it is played
// over about three seconds, slowest at the peak of a jump or the worst of a crash, through a camera placed for the
// shot: from the side, from below the landing, or swinging round them. Decoration only: the sim holds still while
// the picture plays the clip (see `replay` on the heli-drop state), and nothing here decides anything in the game.

export interface ReplaySample<P = unknown> {
  /** Seconds, on the picture's own clock. */
  t: number;
  x: number;
  y: number;
  /** Height above the snow under them. */
  h: number;
  heading: number;
  speed: number;
  /** How the figure was posed that frame, exactly as the picture drew it: played back as it was. */
  pose: P;
}

import { REPLAY_RULES, replayLength, type ReplayShotId } from '../sim/replay-rules';

export { replayLength };
export type HeroShot = ReplayShotId | 'high';

export const REPLAY = {
  /** How much tape is kept, in seconds. */
  keep: 5,
  /** How much slower than life the middle of the clip plays: 0 is as it was, 0.6 is well under half speed there. */
  slow: REPLAY_RULES.length.slow,
  /** The side shot stands off by this share of the clip's length across the snow, never nearer than `near`, nor further than `far`. */
  side: { share: 0.55, near: 120, far: 300, up: 34 },
  /** The shot from below stands this far on past where they come down, off to one side, low on the snow. */
  below: { past: 110, off: 46, up: 12 },
  /** The swing round them: how far out, how high above them, and how far round it goes over the clip, in radians. */
  orbit: { radius: 104, up: 26, sweep: 2.4 },
  /** Above and behind, looking down the way they went: for when nothing else has a clear view. */
  high: { back: 150, up: 120 },
  /** The lens: a long one from the side, a wide one from below and round them. */
  fov: { side: 0.62, below: 0.95, orbit: 0.85, high: 0.8 },
} as const;

/** The last few seconds of the Lead, a sample a frame. */
export class ReplayTape<P = unknown> {
  private readonly samples: ReplaySample<P>[] = [];

  constructor(private readonly keep = REPLAY.keep) {}

  push(sample: ReplaySample<P>): void {
    const last = this.samples[this.samples.length - 1];
    // A clock that has gone back (a new day, a reload) starts a new tape.
    if (last && sample.t < last.t) this.samples.length = 0;
    this.samples.push(sample);
    const from = sample.t - this.keep;
    let drop = 0;
    while (drop < this.samples.length - 1 && this.samples[drop].t < from) drop++;
    if (drop) this.samples.splice(0, drop);
  }

  clear(): void {
    this.samples.length = 0;
  }

  get length(): number {
    return this.samples.length;
  }

  /** When the tape starts and ends, or null with nothing on it. */
  span(): { from: number; to: number } | null {
    return this.samples.length ? { from: this.samples[0].t, to: this.samples[this.samples.length - 1].t } : null;
  }

  /** The samples from `from` to `to`, as a clip of its own. */
  clip(from: number, to: number): ReplaySample<P>[] {
    return this.samples.filter((s) => s.t >= from - 1e-6 && s.t <= to + 1e-6);
  }
}

/**
 * Where in the clip, 0..1, the picture is at `u`, 0..1 of the way through the replay: through the ends at more than
 * life's pace and the middle well under it, so the peak of a jump or the worst of a crash hangs.
 */
export function clipAt(u: number): number {
  const v = Math.min(1, Math.max(0, u));
  return v + (REPLAY.slow * Math.sin(2 * Math.PI * v)) / (2 * Math.PI);
}

/** The clip at `k`, 0..1 along it: the place between samples, the pose of the nearer one. */
export function sampleAt<P>(clip: readonly ReplaySample<P>[], k: number): ReplaySample<P> {
  if (clip.length === 1) return clip[0];
  const t = clip[0].t + (clip[clip.length - 1].t - clip[0].t) * Math.min(1, Math.max(0, k));
  let i = 0;
  while (i < clip.length - 2 && clip[i + 1].t < t) i++;
  const a = clip[i];
  const b = clip[i + 1];
  const f = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
  let turn = b.heading - a.heading;
  while (turn > Math.PI) turn -= Math.PI * 2;
  while (turn < -Math.PI) turn += Math.PI * 2;
  return {
    t,
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    h: a.h + (b.h - a.h) * f,
    heading: a.heading + turn * f,
    speed: a.speed + (b.speed - a.speed) * f,
    pose: f < 0.5 ? a.pose : b.pose,
  };
}

export interface ShotFrame {
  eye: [number, number, number];
  focus: [number, number, number];
  fov: number;
}

export interface ShotWorld {
  /** The snow under a point. */
  ground: (x: number, y: number) => number;
  /** Whether a straight look from one point to another is clear of the ground, the trees and the rocks. */
  clear: (from: readonly [number, number, number], to: readonly [number, number, number]) => boolean;
}

/** How high the middle of the figure stands above its feet: the point the hero camera holds. */
const CHEST = 22;

const focusOf = (s: ReplaySample, world: ShotWorld): [number, number, number] => [s.x, s.y, world.ground(s.x, s.y) + s.h + CHEST];

/** The way across the snow the clip goes, on the whole, and how far. */
function travel(clip: readonly ReplaySample[]): { dx: number; dy: number; length: number } {
  const a = clip[0];
  const b = clip[clip.length - 1];
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (length > 1) return { dx: (b.x - a.x) / length, dy: (b.y - a.y) / length, length };
  return { dx: Math.cos(a.heading), dy: Math.sin(a.heading), length };
}

/** The sample highest above the snow: the peak of a jump. */
function peakOf(clip: readonly ReplaySample[]): ReplaySample {
  return clip.reduce((best, s) => (s.h > best.h ? s : best), clip[0]);
}

/**
 * The camera for `shot` at `k`, 0..1 along the clip. `side` is +1 or -1: which side of the line of travel it stands.
 * The side and below shots stand still and turn to follow; the swing round them moves with them; the high shot
 * hangs above and behind.
 */
export function shotFrame(shot: HeroShot, clip: readonly ReplaySample[], k: number, side: 1 | -1, world: ShotWorld): ShotFrame {
  const now = sampleAt(clip, k);
  const focus = focusOf(now, world);
  const way = travel(clip);
  const across = { x: -way.dy * side, y: way.dx * side };
  if (shot === 'side') {
    const mid = peakOf(clip);
    const off = Math.min(REPLAY.side.far, Math.max(REPLAY.side.near, way.length * REPLAY.side.share));
    const x = mid.x + across.x * off;
    const y = mid.y + across.y * off;
    const z = Math.max(world.ground(x, y), world.ground(mid.x, mid.y)) + REPLAY.side.up + mid.h * 0.35;
    return { eye: [x, y, z], focus, fov: REPLAY.fov.side };
  }
  if (shot === 'below') {
    const end = clip[clip.length - 1];
    const x = end.x + way.dx * REPLAY.below.past + across.x * REPLAY.below.off;
    const y = end.y + way.dy * REPLAY.below.past + across.y * REPLAY.below.off;
    return { eye: [x, y, world.ground(x, y) + REPLAY.below.up], focus, fov: REPLAY.fov.below };
  }
  if (shot === 'orbit') {
    const start = Math.atan2(across.y, across.x) - (REPLAY.orbit.sweep / 2) * side;
    const a = start + REPLAY.orbit.sweep * Math.min(1, Math.max(0, k)) * side;
    const x = now.x + Math.cos(a) * REPLAY.orbit.radius;
    const y = now.y + Math.sin(a) * REPLAY.orbit.radius;
    const z = Math.max(world.ground(x, y) + 10, focus[2] + REPLAY.orbit.up - CHEST);
    return { eye: [x, y, z], focus, fov: REPLAY.fov.orbit };
  }
  const x = now.x - way.dx * REPLAY.high.back;
  const y = now.y - way.dy * REPLAY.high.back;
  return { eye: [x, y, Math.max(world.ground(x, y), focus[2]) + REPLAY.high.up], focus, fov: REPLAY.fov.high };
}

/**
 * The shot to play the clip through: `wanted` first, then the rest in turn, each from either side, the first that sees
 * the Lead at the start, the peak and the end of the clip without a tree, a rock or the slope in the way. The high
 * shot, last, is taken whatever it sees.
 */
export function pickShot(clip: readonly ReplaySample[], wanted: HeroShot, world: ShotWorld): { shot: HeroShot; side: 1 | -1 } {
  const order: HeroShot[] = [wanted, ...(['side', 'below', 'orbit'] as HeroShot[]).filter((s) => s !== wanted)];
  const peak = clip.indexOf(peakOf(clip)) / Math.max(1, clip.length - 1);
  for (const shot of order) {
    if (shot === 'high') continue;
    for (const side of [1, -1] as const) {
      const seen = [0, 0.25, peak, 0.75, 1].every((k) => {
        const f = shotFrame(shot, clip, k, side, world);
        return world.clear(f.eye, f.focus);
      });
      if (seen) return { shot, side };
    }
  }
  return { shot: 'high', side: 1 };
}
