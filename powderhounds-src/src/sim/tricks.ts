// Tricks in the air: what A does once a rider has left the snow. A trick is a short sequence on top of the
// riding model's own flight: an entry, the trick itself, a recovery, then the rider spotting the landing. Nothing
// here moves the rider or changes how long they are in the air; the flight is the riding model's. What a trick
// changes is how the rider meets the snow: a rotation not brought round, or a grab still held, lands badly.
//
// Every trick here is one the game's figures can show honestly. The follow camera turns a figure on the spot
// for a rotation, and holds a still pose for a grab, a spread or a tweak: a pose, not a frame-by-frame animation,
// and the HUD and the docs call it that.
//
// Pure numbers: no Phaser, no DOM.

import type { RiderKind } from './types';

export type TrickId = 'grab' | 'spread' | 'spin' | 'tweak' | 'indy' | 'method' | 'shifty' | 'twister' | 'spingrab';
export type TrickPhase = 'entry' | 'execution' | 'recovery' | 'prep';

export interface TrickDef {
  id: TrickId;
  name: string;
  /** Who can do it: a skier, a snowboarder, or either. */
  kind: RiderKind | 'both';
  /** Seconds in each of the first three phases. The rest of the flight is spotting the landing. */
  entry: number;
  execution: number;
  recovery: number;
  /** A full turn of the body for a spin, radians; 0 for a pose. */
  rotation: number;
  /** Points for one landed clean, before height, terrain and the carve into it are counted. */
  points: number;
  /** What the figure shows: honest about a still pose. */
  shows: string;
}

const SPIN = Math.PI * 2;

// A grab or a tweak is quick: started as the Lead leaves the lip, it is done in the half second a small drop gives.
// A 360 takes most of a second: it wants the bigger air of a pop off a drop.
export const TRICKS: Record<TrickId, TrickDef> = {
  grab: { id: 'grab', name: 'Mute Grab', kind: 'ski', entry: 0.06, execution: 0.2, recovery: 0.1, rotation: 0, points: 100, shows: 'Grab pose (still)' },
  spread: { id: 'spread', name: 'Spread Eagle', kind: 'ski', entry: 0.06, execution: 0.2, recovery: 0.1, rotation: 0, points: 110, shows: 'Spread pose (still)' },
  tweak: { id: 'tweak', name: 'Tweak', kind: 'ski', entry: 0.08, execution: 0.24, recovery: 0.1, rotation: 0, points: 140, shows: 'Tweaked pose (still)' },
  spin: { id: 'spin', name: '360', kind: 'ski', entry: 0.08, execution: 0.62, recovery: 0.12, rotation: SPIN, points: 240, shows: 'Full turn of the figure' },
  indy: { id: 'indy', name: 'Indy Grab', kind: 'board', entry: 0.06, execution: 0.2, recovery: 0.1, rotation: 0, points: 110, shows: 'Grab pose (still)' },
  method: { id: 'method', name: 'Method', kind: 'board', entry: 0.08, execution: 0.24, recovery: 0.1, rotation: 0, points: 160, shows: 'Method pose (still)' },
  // The quickest there is, for the short air off a powder mogul or a roll: the skis or the board swung across the
  // flight and back. Not on the stick: it is what a trick asked for coming into a jump becomes when the air is too
  // short for the one picked (see trickThatFits in heli-drop.ts).
  // The style button's two (X on a controller, C on the keys): the same honest poses, put together.
  twister: { id: 'twister', name: 'Twister Spread', kind: 'both', entry: 0.08, execution: 0.26, recovery: 0.1, rotation: 0, points: 180, shows: 'Spread and twisted pose (still)' },
  spingrab: { id: 'spingrab', name: '360 Mute', kind: 'both', entry: 0.08, execution: 0.66, recovery: 0.12, rotation: SPIN, points: 310, shows: 'Full turn of the figure, grab held' },
  shifty: { id: 'shifty', name: 'Shifty', kind: 'both', entry: 0.03, execution: 0.12, recovery: 0.07, rotation: 0, points: 70, shows: 'Shifty pose (still)' },
};

/** The four a skier picks from and the four a snowboarder picks from, by stick: neutral, up, either side, down. */
export const TRICK_SET: Record<RiderKind, { neutral: TrickId; up: TrickId; side: TrickId; down: TrickId }> = {
  ski: { neutral: 'grab', up: 'spread', side: 'spin', down: 'tweak' },
  board: { neutral: 'indy', up: 'method', side: 'spin', down: 'tweak' },
};

/**
 * The style button's picks, by the same stick: a grabbed 360 to either side, the twisted pose otherwise. Up and down
 * throw it to one side and the other.
 */
export const STYLE_SET: Record<RiderKind, { neutral: TrickId; up: TrickId; side: TrickId; down: TrickId }> = {
  ski: { neutral: 'twister', up: 'twister', side: 'spingrab', down: 'twister' },
  board: { neutral: 'twister', up: 'twister', side: 'spingrab', down: 'twister' },
};

/** A board's spin and tweak are the same moves under the same names. */
export function trickName(id: TrickId, kind: RiderKind): string {
  if (kind === 'board' && id === 'spin') return 'Frontside 360';
  if (kind === 'board' && id === 'tweak') return 'Tweaked Air';
  if (kind === 'board' && id === 'twister') return 'Stalefish';
  if (kind === 'board' && id === 'spingrab') return '360 Indy';
  return TRICKS[id].name;
}

export interface TrickState {
  id: TrickId;
  phase: TrickPhase;
  /** Seconds in the current phase, and in the trick as a whole. */
  t: number;
  total: number;
  /** The figure's turn away from the direction of travel, radians, and which way it goes. */
  yaw: number;
  dir: -1 | 1;
  /** Height above the snow when it started. */
  startHeight: number;
}

/** Which trick a stick asks for, with A or (`style`) the style button. The stick is screen-free: x across, y up positive. */
export function pickTrick(kind: RiderKind, stick: { x: number; y: number }, style = false): { id: TrickId; dir: -1 | 1 } {
  const set = (style ? STYLE_SET : TRICK_SET)[kind];
  const m = Math.hypot(stick.x, stick.y);
  if (m < 0.45) return { id: set.neutral, dir: 1 };
  if (Math.abs(stick.x) > Math.abs(stick.y)) return { id: set.side, dir: stick.x >= 0 ? 1 : -1 };
  // The style button's twisted pose goes to one side with the stick up and the other with it down.
  return { id: stick.y > 0 ? set.up : set.down, dir: style && stick.y < 0 ? -1 : 1 };
}

/**
 * Whether there is room in the air for a trick: high enough off the snow, and not already doing one. A trick asked
 * for too low is refused, so A pressed just before landing does nothing it would be unfair to punish.
 */
export function canStartTrick(height: number, vertical: number, busy: boolean): boolean {
  if (busy) return false;
  return height >= 0.9 || (height >= 0.3 && vertical > 4);
}

export function startTrick(id: TrickId, dir: -1 | 1, height: number): TrickState {
  return { id, phase: 'entry', t: 0, total: 0, yaw: 0, dir, startHeight: height };
}

/** Move a trick on by `dt` seconds of flight. */
export function advanceTrick(trick: TrickState, dt: number): void {
  const def = TRICKS[trick.id];
  trick.t += dt;
  trick.total += dt;
  if (def.rotation > 0) {
    // The body turns through the execution at an even rate, after a short wind-up in the entry.
    const turning = trick.phase === 'entry' ? 0.25 : trick.phase === 'execution' ? 1 : 0;
    const rate = def.rotation / def.execution;
    trick.yaw = Math.min(def.rotation, trick.yaw + rate * turning * dt);
  }
  for (;;) {
    const limit = trick.phase === 'entry' ? def.entry : trick.phase === 'execution' ? def.execution : trick.phase === 'recovery' ? def.recovery : Infinity;
    if (trick.t < limit) break;
    trick.t -= limit;
    trick.phase = trick.phase === 'entry' ? 'execution' : trick.phase === 'execution' ? 'recovery' : 'prep';
    if (trick.phase === 'recovery' && def.rotation > 0) trick.yaw = def.rotation;
  }
}

/** How far the figure is turned from straight ahead, radians, -pi..pi: what is left of a rotation not brought round. */
export function trickTwist(trick: TrickState): number {
  const def = TRICKS[trick.id];
  if (def.rotation <= 0) return 0;
  const left = (trick.yaw % SPIN + SPIN) % SPIN;
  return left > Math.PI ? left - SPIN : left;
}

export interface TrickLanding {
  id: TrickId;
  name: string;
  /** Whether the trick itself was done: the rotation brought round, the grab let go. */
  completed: boolean;
  /** Where the trick was when the snow came up. */
  phase: TrickPhase;
  /** Radians the figure was still turned from its travel at touchdown. */
  twist: number;
  /**
   * What the trick does to the landing: 0 nothing, 1 makes a clean landing rough, 2 makes any landing a fall.
   * A rotation short by more than about 35 degrees, or a grab still held, is a fall.
   */
  penalty: 0 | 1 | 2;
  why: string;
}

/** What the trick was doing when the rider met the snow. */
export function trickAtTouchdown(trick: TrickState, kind: RiderKind): TrickLanding {
  const def = TRICKS[trick.id];
  const name = trickName(trick.id, kind);
  const twist = Math.abs(trickTwist(trick));
  let penalty: 0 | 1 | 2 = 0;
  let why = '';
  if (def.rotation > 0) {
    if (trick.phase === 'entry' || trick.phase === 'execution') {
      if (twist > 0.62) {
        penalty = 2;
        why = `${name} not brought round: landed ${Math.round((twist * 180) / Math.PI)}° off`;
      } else if (twist > 0.26) {
        penalty = 1;
        why = `${name} landed a little short of round`;
      }
    }
  } else if (trick.phase === 'execution' || trick.phase === 'entry') {
    penalty = 2;
    why = `Still in the ${name.toLowerCase()} when the snow came up`;
  } else if (trick.phase === 'recovery') {
    penalty = 1;
    why = `${name} let go late: no time to spot the landing`;
  }
  const completed = trick.phase === 'prep' || (trick.phase === 'recovery') || (def.rotation > 0 && twist <= 0.26 && trick.yaw >= def.rotation - 0.26);
  return { id: trick.id, name, completed, phase: trick.phase, twist, penalty, why };
}

export interface TrickScoreInput {
  landing: TrickLanding;
  quality: 'clean' | 'rough' | 'fall';
  /** Peak height above the snow, height units. */
  peak: number;
  /** How hard the snow came up, as the riding model measures it. */
  impact: number;
  /** A drop or a natural feature, and how far it falls. */
  feature: { drop: number } | null;
  /** Edges set in the few seconds before take-off: linked turns into the air. */
  carves: number;
}

export interface TrickScore {
  points: number;
  lines: string[];
}

/**
 * Points for a trick. Only a completed trick on a landing the rider rode away from scores at all; a clean landing
 * scores in full, a rough one a third. Height scores up to a controlled height and then counts against: big and out
 * of control is not the point. Nothing is ever given for a fall, and a hard impact gives nothing extra.
 */
export function scoreTrick(input: TrickScoreInput): TrickScore {
  const { landing, quality } = input;
  const def = TRICKS[landing.id];
  if (!landing.completed || quality === 'fall') return { points: 0, lines: [quality === 'fall' ? 'Fall: no score' : 'Trick not completed'] };
  const lines: string[] = [`${landing.name} ${def.points}`];
  let points = def.points;
  const controlled = input.peak <= 0 ? 0.6 : input.peak < 2 ? 0.75 : input.peak <= 9 ? 1 + (input.peak - 2) * 0.05 : Math.max(0.7, 1.35 - (input.peak - 9) * 0.06);
  points *= controlled;
  lines.push(`Height ×${controlled.toFixed(2)}`);
  if (input.feature) {
    const terrain = 1.15 + Math.min(0.35, input.feature.drop * 0.05);
    points *= terrain;
    lines.push(`Terrain ×${terrain.toFixed(2)}`);
  }
  if (input.carves >= 2) {
    points *= 1.2;
    lines.push('Carved in ×1.20');
  }
  if (quality === 'clean') lines.push('Clean landing');
  else {
    points /= 3;
    lines.push('Rough landing ÷3');
  }
  return { points: Math.round(points), lines };
}
