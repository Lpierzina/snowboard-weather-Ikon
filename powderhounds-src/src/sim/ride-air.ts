import { clamp, type Vec } from './geometry';
import type { NaturalFeature } from './natural-features';
import { terrainHeight } from './terrain-height';

/** Vertical simulation uses the same accelerated gameplay clock as horizontal travel. */
export const AIR_GRAVITY = 116;
export const POP_SPEED = 22;
/** The least speed a hop (over a log, or a skate-hop on open snow) leaves the snow from. */
export const HOP_SPEED = 8;

export interface AirborneRide {
  z: number;
  startZ: number;
  vertical: number;
  height: number;
  peak: number;
  pitch: number;
  duration: number;
  feature: string | null;
}

export interface RideLanding {
  quality: 'clean' | 'rough' | 'fall';
  /** Peak clearance above the terrain directly under the rider. */
  height: number;
  /** Net drop from takeoff to landing, independent of how high the rider popped. */
  drop: number;
  impact: number;
  feature: string | null;
  /** Down because the lip needed a trick to land and none was done (see `NaturalFeature.trickToLand`). */
  noTrick?: boolean;
}

export const groundAt = (p: Vec): number => terrainHeight(p.x, p.y);
const offset = (p: Vec, d: Vec, n: number): Vec => ({ x: p.x + d.x * n, y: p.y + d.y * n });

export function groundGrade(at: Vec, direction: Vec, back = 2, ahead = 2): number {
  return (groundAt(offset(at, direction, ahead)) - groundAt(offset(at, direction, -back))) / (back + ahead);
}

/**
 * How hard a takeoff throws the rider upward: a kicker's ramp more with speed, a pop off flat snow a set amount, and
 * a rock step with no ramp to it (a drop) hardly at all: the rider rolls off it and the ground falls away.
 */
export function launchKick(speed: number, feature: { rise: number } | null): number {
  if (!feature) return clamp(13 + speed * 0.06, 14, 21);
  if (feature.rise <= 0) return 3;
  return clamp(6 + speed * 0.11, 10, 17);
}

/**
 * A pop at a powder mogul's lip (see MOGUL in wild-mountain.ts): how far ahead of the lip it still counts as off the
 * mogul, and how much of the mogul's rise it adds to the pop's own spring.
 */
export const MOGUL_POP = { reach: 8, rise: 1 } as const;

export function mogulPopKick(speed: number, mogul: { rise: number }): number {
  return launchKick(speed, null) + MOGUL_POP.rise * mogul.rise;
}

export function launchRide(at: Vec, direction: Vec, speed: number, feature: NaturalFeature | null, kickOverride?: number): AirborneRide | null {
  const grade = groundGrade(at, direction, 5, 0.5);
  if (!Number.isFinite(grade) || Math.abs(grade) > (feature ? 0.95 : 0.73)) return null;
  // The actual approach supplies tangent velocity. Pop/roll adds only vertical separation, never forward speed.
  const kick = kickOverride ?? launchKick(speed, feature);
  const startZ = groundAt(at);
  return { z: startZ + 0.025, startZ, vertical: speed * grade + kick, height: 0.025, peak: 0, pitch: Math.atan(grade),
    duration: 0, feature: feature?.id ?? null };
}

export function judgeLanding(air: AirborneRide, speed: number, grade: number, sideImpact = 0, landedAt = air.z, absorb = 1): RideLanding {
  const verticalImpact = Math.max(0, grade * speed - air.vertical) / Math.hypot(1, grade);
  const impact = Math.hypot(verticalImpact, sideImpact);
  const off = Math.abs(Math.atan(grade) - air.pitch);
  // An expert who absorbs more takes a harder hit as rough, not a fall, and a rough one clean; how square they are to
  // the slope matters exactly as much as it does to anyone.
  const k = Math.max(1, absorb);
  const quality = impact > 45 * k || off > 1.01 ? 'fall' : impact > 35 * k || off > 0.63 || sideImpact > 9 ? 'rough' : 'clean';
  return { quality, impact, height: air.peak, drop: Math.max(0, air.startZ - landedAt), feature: air.feature };
}
