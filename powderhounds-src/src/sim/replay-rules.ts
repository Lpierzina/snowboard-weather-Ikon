// REPLAYS AND TUMBLES: a big clean landing now and then, and a crash at speed half the time, are played back from a
// hero angle while the day holds still; and a crash at speed half the time is a tumble, a cartwheel or worse, the
// snow going up at every bounce, before the Lead gets up. The rules here say when, how long and which way; the picture
// plays the replay from its own record of the last few seconds (src/game/replay.ts).
import type { Vec } from './geometry';
import { stream } from './rng';

export const REPLAY_RULES = {
  /**
   * A landing worth a replay: clean, and off `peak` or more above the snow, or with a trick done and brought round off
   * a jump `trick` or more up (a powder pillow `pillow` or more: they are small, and come every few seconds). The Wild
   * Mountain's jumps are smaller than Titan's, and a trick off one of them is as good as a big air. One in `chance` is
   * replayed, and never more than `dry` in a row go by without one, `wait` seconds after the landing so they are seen
   * riding away, with `before` seconds of the run-in to the lip.
   */
  hero: { chance: 0.25, peak: 10, trick: 2.5, pillow: 6, dry: 3, wait: 0.7, before: 0.5 },
  /**
   * A crash at `speed` or faster: one in `chance` is a tumble, of `seconds`, and every tumble is replayed with `before`
   * seconds of the ride into it and `after` of the heap at the end. Below `speed` it is a fall as it always was.
   */
  crash: { chance: 0.5, speed: 120, seconds: 1.5, before: 1.0, after: 0.3 },
  /** How far the tumble carries them on, as seconds at the speed they went down at, and how fast it bleeds away. */
  tumble: { carry: 0.42, bleed: 2.4 },
  /**
   * How long a replay runs on screen, at the least and the most (a jump's is short, to get back to the riding quickly),
   * and how much slower than life its middle plays.
   */
  length: { shortest: 2.2, longest: { jump: 2.8, crash: 3.2 }, slow: 0.55 },
} as const;

/** The ways a tumble goes: wheeling sideways, head over heels, rolling like a log, or head over heels and the skis off. */
export const TUMBLES = ['cartwheel', 'tomahawk', 'barrel', 'yard-sale'] as const;
export type TumbleKind = (typeof TUMBLES)[number];

/** The Lead tumbling down the snow after a crash at speed. */
export interface LeadTumble {
  kind: TumbleKind;
  /** Seconds in, and how long it lasts. */
  t: number;
  seconds: number;
  /** Which way it carries them, and how fast they went down. */
  dir: Vec;
  speed: number;
  /** Which way round they go: +1 or -1. */
  spin: 1 | -1;
  /** Where the skis came off, in a yard sale: left lying where they went down. */
  gear: Vec | null;
}

export type ReplayShotId = 'side' | 'below' | 'orbit';

/** A replay asked for: it plays once `wait` has run out, and holds the day for `length` seconds. */
export interface ReplayCue {
  /** Counts up through the day: a new one is a new replay. */
  id: number;
  kind: 'jump' | 'crash';
  /** What the caption says. */
  what: string;
  /** Seconds left until it plays: the day goes on till then. */
  wait: number;
  /** Playing: the day holds still. */
  on: boolean;
  /** How long it plays on screen, and how much of that is left. */
  length: number;
  left: number;
  /** How much of the last of the day it shows, in seconds, ending as it starts to play. */
  clip: number;
  /** The angle asked for, and which side of the line. The picture takes the next one that sees them, if this one does not. */
  shot: ReplayShotId;
  side: 1 | -1;
}

/** How long a replay of `clip` seconds of the day runs on screen: slower than life in the middle, never too long. */
export function replayLength(clip: number, kind: 'jump' | 'crash' = 'crash'): number {
  const L = REPLAY_RULES.length;
  return Math.min(L.longest[kind], Math.max(L.shortest, clip * (1 + L.slow * 0.9)));
}

/** The shot for the `n`th replay of the day, from a roll in 0..1: from the side, from below, or round them. */
export function replayShot(roll: number, kind: 'jump' | 'crash'): { shot: ReplayShotId; side: 1 | -1 } {
  const shots: readonly ReplayShotId[] = kind === 'jump' ? ['side', 'below', 'orbit'] : ['side', 'orbit', 'below'];
  const pick = Math.min(shots.length * 2 - 1, Math.floor(roll * shots.length * 2));
  return { shot: shots[pick >> 1], side: pick % 2 ? -1 : 1 };
}

/** The tumble for a roll in 0..1. */
export function tumbleKind(roll: number): TumbleKind {
  return TUMBLES[Math.min(TUMBLES.length - 1, Math.floor(roll * TUMBLES.length))];
}

/**
 * How the figure goes over, `t` seconds into a tumble: how far round, in radians, about which way (`axis`: 'across'
 * is head over heels, 'along' a cartwheel or a roll), and how high it bounces off the snow. Each bounce is lower and
 * slower than the last, and it ends lying still.
 */
export function tumblePose(kind: TumbleKind, t: number, seconds: number, spin: 1 | -1): { turn: number; axis: 'across' | 'along'; lift: number; flat: number } {
  const k = Math.min(1, Math.max(0, t / Math.max(0.01, seconds)));
  // Fast at first, slowing to a stop: the turns so far, eased out.
  const ease = 1 - (1 - k) * (1 - k);
  const turns = kind === 'cartwheel' ? 2 : kind === 'barrel' ? 2.5 : 1.75;
  const turn = spin * ease * turns * Math.PI * 2;
  // Bounces: three, each lower than the last, the first the biggest.
  const bounces = 3;
  const phase = ease * bounces;
  const hop = Math.abs(Math.sin(phase * Math.PI));
  const lift = hop * (kind === 'barrel' ? 5 : 14) * (1 - ease) ** 1.2;
  // A roll is lying down the whole way; the others end lying down.
  const flat = kind === 'barrel' ? 1 : Math.min(1, Math.max(0, (k - 0.8) / 0.2));
  return { turn, axis: kind === 'tomahawk' || kind === 'yard-sale' ? 'across' : 'along', lift, flat };
}

/**
 * The dice for the `n`th landing of the day worth a replay: whether it is replayed (one in four), and the shot.
 * The same seed rolls the same replays. See `heroDue` for the ones that go by.
 */
export function heroRoll(seed: string, n: number): { replay: boolean; shot: ReturnType<typeof replayShot> } {
  return {
    replay: stream(seed, `hero-${n}`).range(0, 1) < REPLAY_RULES.hero.chance,
    shot: replayShot(stream(seed, `hero-shot-${n}`).range(0, 1), 'jump'),
  };
}

/**
 * Whether a landing worth a replay is replayed: when the dice say so, or when `dry` of them in a row have gone by
 * without one, so a run of good landings is never all missed.
 */
export function heroDue(roll: { replay: boolean }, dry: number): boolean {
  return roll.replay || dry >= REPLAY_RULES.hero.dry;
}

/**
 * A landing worth a replay: clean, and a big air, or a trick brought round off a jump of some size (a pillow's needs
 * more: see REPLAY_RULES.hero).
 */
export function heroWorthy(landing: { quality: string; height: number }, trickBrought: boolean, mogul: boolean): boolean {
  const H = REPLAY_RULES.hero;
  if (landing.quality !== 'clean') return false;
  if (landing.height >= H.peak) return true;
  return trickBrought && landing.height >= (mogul ? H.pillow : H.trick);
}

/** The dice for the `n`th crash at speed of the day: whether it is a tumble (one in two), which, which way round, and the shot. */
export function tumbleRoll(seed: string, n: number): { tumble: boolean; kind: TumbleKind; spin: 1 | -1; shot: ReturnType<typeof replayShot> } {
  const r = stream(seed, `tumble-${n}`);
  const tumble = r.range(0, 1) < REPLAY_RULES.crash.chance;
  const kind = tumbleKind(stream(seed, `tumble-kind-${n}`).range(0, 1));
  const spin = stream(seed, `tumble-spin-${n}`).range(0, 1) < 0.5 ? 1 : -1;
  return { tumble, kind, spin, shot: replayShot(stream(seed, `tumble-shot-${n}`).range(0, 1), 'crash') };
}
