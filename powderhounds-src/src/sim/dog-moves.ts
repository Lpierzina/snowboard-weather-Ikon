// Moxie off her feet: a leap off a lip or a mogul, and a dive into the powder. Both are the same physics whoever is
// driving her, the player or her own following: a spring off the snow, the same gravity as her hop, and the ground
// the rules already have. Nothing here moves her across the snow; it says how high she is over it (or how deep in
// it) while she goes. Pure rules: no Phaser, no DOM.

import type { Vec } from './geometry';
import { add, scale } from './geometry';
import { featureCoordinates, type NaturalFeature } from './natural-features';
import { clearAt, terrainAt } from './obstacles';
import { groundAt, groundGrade } from './ride-air';
import type { Surface } from './snow';

/** Tunable. */
export const DOG_MOVES = {
  /** Her own gravity: the same as her hop's, on the game's accelerated clock. */
  gravity: 125,
  leap: {
    /** The spring she leaves a lip with, on top of what the lip's slope gives her. */
    spring: 22,
    /** The arc is checked this far ahead, in seconds, before she commits to it. */
    look: 0.84,
    /** Off a powder mogul, where the slope falls away under a long arc, it is checked this far. */
    mogulLook: 1.5,
  },
  dive: {
    /** The spring into the dive: a bound up and over, nose first into the snow. */
    spring: 26,
    /** How deep she goes, in world units: all of her under the surface. */
    depth: 16,
    /** How fast she sinks to that depth once her nose is in. */
    sink: 150,
    /** How far she goes under the snow before she comes up: a metre or so (see units.ts), about a body length drawn. */
    under: 7,
    /** Under the snow it holds her back to this, so the dive reads, and she catches the group up after it. */
    underSpeed: 48,
    /** How fast she comes back up through the snow, and the spring she comes out of it with. */
    rise: 160,
    out: 24,
    /** The least speed she dives from, and the surfaces soft enough to dive into. */
    minSpeed: 55,
    /** How long the dive takes at most, a safety stop on any arc the ground does something odd under. */
    limit: 2.2,
  },
} as const;

const SOFT: ReadonlySet<Surface> = new Set<Surface>(['powder', 'deep']);

/** Whether this snow takes a dive: soft and deep enough to go into head first. */
export function diveSnow(surface: Surface): boolean {
  return SOFT.has(surface);
}

/** A leap in flight: her height over the datum, how fast it is changing, and how far she has gone. */
export interface DogLeap {
  kind: 'leap';
  z: number;
  vertical: number;
  distance: number;
  /** The lip she left, if she left one. */
  feature: string | null;
}

/** A dive: up and over, under the snow for a metre or so, and out again. `height` is over the snow, negative under it. */
export interface DogDive {
  kind: 'dive';
  phase: 'in' | 'under' | 'out';
  height: number;
  vertical: number;
  /** How far she has gone under the snow so far. */
  under: number;
  /** Seconds since she sprang. */
  t: number;
  /** Has she come back up through the surface yet, on the way out. */
  surfaced: boolean;
}

export type DogMove = DogLeap | DogDive;

/** Her height over the snow for a view: above it in a leap or the arcs of a dive, below it (negative) under the snow. */
export function moveHeight(move: DogMove | null, at: Vec): number {
  if (!move) return 0;
  return move.kind === 'leap' ? Math.max(0, move.z - groundAt(at)) : move.height;
}

/**
 * Whether the whole likely arc off a lip is clear for her: the ground's real slope, anything solid, and ground she may
 * not go on. A line that is not clear all the way to a landing is not leapt; she runs over the lip instead.
 */
export function leapClear(from: Vec, direction: Vec, speed: number, allowed: (p: Vec) => boolean, girth: number,
  feature: NaturalFeature | null = null): { vertical: number } | null {
  const grade = groundGrade(from, direction, 5, 0.5);
  if (!Number.isFinite(grade) || Math.abs(grade) > 0.72) return null;
  const z = groundAt(from) + 0.04;
  const vertical = speed * grade + DOG_MOVES.leap.spring;
  // A mogul's own lee face is what she leaps; it is no edge, and the arc off it is looked at to where it lands.
  const mogul = feature?.mogul ? feature : null;
  const own = (at: Vec): boolean => {
    if (!mogul) return false;
    const c = featureCoordinates(mogul, at);
    return c.along > -mogul.runup && c.along < mogul.tail + 4 && Math.abs(c.side) <= mogul.width;
  };
  const look = mogul || feature?.lee ? DOG_MOVES.leap.mogulLook : DOG_MOVES.leap.look;
  for (let t = 0.035; t <= look; t += 0.035) {
    const at = add(from, scale(direction, speed * t));
    if (!allowed(at) || !clearAt(at, girth + 1) || (!own(at) && Math.abs(groundGrade(at, direction)) >= 0.84)) return null;
    if (z + vertical * t - (DOG_MOVES.gravity * t * t) / 2 <= groundAt(at)) return t >= 0.105 ? { vertical } : null;
  }
  return null;
}

export function startLeap(from: Vec, vertical: number, feature: string | null): DogLeap {
  return { kind: 'leap', z: groundAt(from) + 0.04, vertical, distance: 0, feature };
}

/**
 * Whether she can dive here: soft snow under her and along the way, nothing solid, nothing she may not go on, and no
 * edge, for as far as the dive will carry her.
 */
export function diveClear(from: Vec, direction: Vec, speed: number, surfaceAt: (p: Vec) => Surface, allowed: (p: Vec) => boolean, girth: number): boolean {
  if (speed < DOG_MOVES.dive.minSpeed || !diveSnow(surfaceAt(from))) return false;
  const reach = Math.max(24, speed * 0.55);
  for (let d = 4; d <= reach; d += 4) {
    const at = add(from, scale(direction, d));
    if (!allowed(at) || !clearAt(at, girth + 1) || terrainAt(at) === 'cliff-edge' || !diveSnow(surfaceAt(at))) return false;
    if (Math.abs(groundGrade(at, direction)) >= 0.84) return false;
  }
  return true;
}

export function startDive(): DogDive {
  return { kind: 'dive', phase: 'in', height: 0.04, vertical: DOG_MOVES.dive.spring, under: 0, t: 0, surfaced: false };
}

/** What a step of a move did: where it is now, and the moments a view marks with snow or a sound. */
export interface MoveStep {
  done: boolean;
  /** Her nose went into the snow this step. */
  entered?: boolean;
  /** She came up out of it this step. */
  surfaced?: boolean;
  /** Back on her feet on the snow. */
  landed?: boolean;
}

/**
 * Move a leap or a dive on by `dt`, after she has gone `moved` across the snow to `at`. `blocked` ends a leap where
 * the way ahead closed under her: she is put down on the snow, never through it.
 */
export function stepMove(move: DogMove, at: Vec, moved: number, dt: number, blocked = false): MoveStep {
  const g = DOG_MOVES.gravity;
  if (move.kind === 'leap') {
    move.z += (move.vertical - (g * dt) / 2) * dt;
    move.vertical -= g * dt;
    move.distance += moved;
    const height = move.z - groundAt(at);
    if (blocked || height <= 0) return { done: true, landed: true };
    return { done: false };
  }
  const D = DOG_MOVES.dive;
  move.t += dt;
  if (move.t > D.limit) return { done: true, landed: true };
  if (move.phase === 'in') {
    move.height += (move.vertical - (g * dt) / 2) * dt;
    move.vertical -= g * dt;
    if (move.height <= 0) {
      move.phase = 'under';
      move.height = 0;
      return { done: false, entered: true };
    }
    return { done: false };
  }
  if (move.phase === 'under') {
    move.height = Math.max(-D.depth, move.height - D.sink * dt);
    move.under += moved;
    if (move.under >= D.under && move.height <= -D.depth + 0.5) move.phase = 'out';
    return { done: false };
  }
  // Up through the snow to the surface, then out of it in a bound and down onto her feet.
  if (!move.surfaced) {
    move.height = Math.min(0, move.height + D.rise * dt);
    if (move.height < 0) return { done: false };
    move.surfaced = true;
    move.vertical = D.out;
    return { done: false, surfaced: true };
  }
  move.height += (move.vertical - (g * dt) / 2) * dt;
  move.vertical -= g * dt;
  if (move.height <= 0) {
    move.height = 0;
    return { done: true, landed: true };
  }
  return { done: false };
}

/** How much of her speed she keeps this step: under the snow it holds her back, everywhere else nothing does. */
export function moveSpeedCap(move: DogMove | null): number {
  return move?.kind === 'dive' && move.phase === 'under' ? DOG_MOVES.dive.underSpeed : Infinity;
}
