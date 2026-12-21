import type { Vec } from './geometry';
import { activeTerrain } from './region';

export interface NaturalFeature {
  id: string;
  name: string;
  lip: Vec;
  forward: Vec;
  width: number;
  runup: number;
  tail: number;
  rise: number;
  minSpeed: number;
  dog: boolean;
  rock: boolean;
  /** How square to the lip a rider must be for it to launch them, as a cosine; 0.89 when left out. */
  square?: number;
  /** A landing off it needs a trick done and brought round: without one the rider goes down. */
  trickToLand?: boolean;
  /**
   * One of a field of small natural powder moguls: anyone may pop off it whether or not the Lead has shown it, and
   * nobody's record makes a call of it.
   */
  mogul?: boolean;
  /**
   * One of a run of lips that is one feature to anyone riding it, such as the plow berm along the low side of Titan
   * Mountain's snowcat road: recorded, matched and shown by this name and not by its own id.
   */
  group?: string;
  /**
   * Its lee is snow to land on, falling away as far as the leap carries: a dog's arc off it is looked at as far as one
   * off a powder mogul (see `leapClear`), not cut short as an edge. The road's berm, over its fill.
   */
  lee?: boolean;
}

function lip(id: string, name: string, x: number, y: number, heading: number, width: number, runup: number, tail: number,
  rise: number, minSpeed: number, dog: boolean, rock = false): NaturalFeature {
  return { id, name, lip: { x, y }, forward: { x: Math.sin(heading), y: Math.cos(heading) },
    width, runup, tail, rise, minSpeed, dog, rock };
}

/** Optional side hits. The width is the half-width of the snow shape, not the size of the usable takeoff. */
export const NATURAL_FEATURES: readonly NaturalFeature[] = [
  lip('bowl-roll', 'Bowl shoulder roll', 1338, 1185, -0.10, 23, 25, 32, 4.3, 37, true),
  lip('kestrel-lip', 'Kestrel snow lip', 2495, 1358, -0.17, 18, 24, 35, 3.8, 45, false, true),
  lip('glades-pillow', 'Spruce powder pillow', 2640, 2858, -0.10, 17, 26, 42, 2.6, 33, true),
  lip('spruce-gap-roll', 'Spruce Gap shoulder', 2172, 2390, -0.23, 20, 24, 24, 4.3, 38, true),
  lip('timberline-boulder', 'Timberline boulder', 764, 2880, -0.055, 13, 24, 34, 3.8, 41, false, true),
  lip('timberline-pillow', 'Timberline powder pillow', 766, 3095, 0.12, 12, 23, 29, 2.4, 35, false),
  lip('timberline-roll', 'Timberline exit roll', 835, 3950, 0.05, 12, 24, 30, 2.8, 35, true),
  lip('homeward-roll', 'Lower Homeward roll', 1803, 3808, -0.15, 24, 28, 29, 4.0, 32, true),
];

export function featureCoordinates(f: NaturalFeature, at: Vec): { along: number; side: number } {
  const x = at.x - f.lip.x;
  const y = at.y - f.lip.y;
  return { along: x * f.forward.x + y * f.forward.y, side: x * f.forward.y - y * f.forward.x };
}

export function featureRelief(x: number, y: number, features: readonly NaturalFeature[] = NATURAL_FEATURES): number {
  let height = 0;
  for (const f of features) {
    const reach = f.width + Math.max(f.runup, f.tail);
    if (Math.abs(x - f.lip.x) > reach || Math.abs(y - f.lip.y) > reach) continue;
    const { along, side } = featureCoordinates(f, { x, y });
    const u = Math.abs(along) / (along < 0 ? f.runup : f.tail);
    const v = side / f.width;
    if (u >= 1 || Math.abs(v) >= 1) continue;
    height += f.rise * (0.5 + 0.5 * Math.cos(Math.PI * u)) * (1 - v * v) ** 2;
  }
  return height;
}

/** Exposed flanks of rock-backed lips; the rideable crown remains snow-covered. */
export function featureRock(x: number, y: number): number {
  for (const f of NATURAL_FEATURES) {
    if (!f.rock || Math.abs(x - f.lip.x) > f.width * 2 || Math.abs(y - f.lip.y) > f.runup * 2) continue;
    const { along, side } = featureCoordinates(f, { x, y });
    const flank = (Math.abs(side) / f.width - 0.69) / 0.24;
    const patch = ((along + 0.19 * f.runup) / (0.42 * f.runup)) ** 2 + flank ** 2;
    if (patch < 1) return 0.7 * (1 - patch) ** 2;
  }
  return 0;
}

/** Swept lip crossing, not a global zone trigger. A rider alongside a feature can carve past it. */
export function crossedFeature(from: Vec, to: Vec, facing: Vec, speed: number, dog = false): NaturalFeature | null {
  // Each mountain has its own lips: the resort's are nowhere on another one.
  for (const f of activeTerrain()?.features ?? NATURAL_FEATURES) {
    if (Math.abs(from.x - f.lip.x) > f.width + 12 || Math.abs(from.y - f.lip.y) > f.width + 12) continue;
    if (dog && !f.dog || speed < (dog ? f.minSpeed * 1.15 : f.minSpeed)) continue;
    if (facing.x * f.forward.x + facing.y * f.forward.y < (f.square ?? 0.89)) continue;
    const a = featureCoordinates(f, from);
    const b = featureCoordinates(f, to);
    if (a.along >= -2.5 || b.along < -2.5) continue;
    const t = (-2.5 - a.along) / (b.along - a.along);
    if (Math.abs(a.side + (b.side - a.side) * t) <= f.width * (dog ? 0.46 : 0.52)) return f;
  }
  return null;
}

/** What a jump off a lip counts as: the lip itself, or the one feature its run of lips makes (`group`). */
export function jumpKey(f: NaturalFeature): string {
  return f.group ?? f.id;
}

/** A lip on the mountain the rider is on, by its id. */
export function featureById(id: string | null): NaturalFeature | null {
  if (!id) return null;
  return (activeTerrain()?.features ?? NATURAL_FEATURES).find((f) => f.id === id) ?? null;
}

/**
 * The lip straight ahead of a rider heading `facing`, within `range`: in line with the feature, near enough its middle
 * to be taken, and squared up to it. What the HUD names as the jump A will take.
 */
export function featureAhead(at: Vec, facing: Vec, range: number): NaturalFeature | null {
  let best: { f: NaturalFeature; along: number } | null = null;
  for (const f of activeTerrain()?.features ?? NATURAL_FEATURES) {
    if (Math.abs(at.x - f.lip.x) > range + f.width || Math.abs(at.y - f.lip.y) > range + f.width) continue;
    if (facing.x * f.forward.x + facing.y * f.forward.y < 0.85) continue;
    const c = featureCoordinates(f, at);
    if (c.along > -2 || c.along < -range) continue;
    // Where the rider will cross the lip on the line they are on.
    const t = -c.along;
    const side = c.side + (facing.x * f.forward.y - facing.y * f.forward.x) * t;
    if (Math.abs(side) > f.width * 0.52) continue;
    if (!best || c.along > best.along) best = { f, along: c.along };
  }
  return best?.f ?? null;
}
