import { closestPointOnPolyline, dist, lerp, pointAlong, pointInPolygon, polylineLength, type Vec } from './geometry';
import { ZONES, type ZoneId } from './resort';
import type { SlideState } from './types';

/**
 * Where the moving front of an existing release physically reaches the Lead.
 * The same flow path, progress and runout polygon drive the field effects.
 * Debris left by a finished release, or a controlled release, is not a new
 * accident. Sample the rider's step as well as the front's swept distance.
 */
export interface DaySlideContact {
  id: number;
  zoneId: ZoneId;
  at: Vec;
  progress: number;
}

export function daySlideContact(slides: readonly SlideState[], from: Vec, to: Vec, dt: number): DaySlideContact | null {
  for (const slide of slides) {
    if (slide.kind === 'controlled' || slide.progress >= 1 || slide.duration <= 0) continue;
    const def = ZONES[slide.zoneId];
    const size = polylineLength(def.flowPath);
    const before = size * slide.progress;
    const after = size * Math.min(1, slide.progress + dt / slide.duration);
    const steps = Math.max(1, Math.ceil(Math.max(dist(from, to), after - before) / 5));
    for (let i = 0; i <= steps; i++) {
      const share = i / steps;
      const at = lerp(from, to, share);
      if (!pointInPolygon(at, def.debrisPolygon) && !pointInPolygon(at, def.polygon)) continue;
      const hit = closestPointOnPolyline(at, def.flowPath);
      const front = before + (after - before) * share;
      // The dense moving front is narrower than its visible powder cloud.
      if (hit.distance <= 50 && Math.abs(hit.along - front) <= 62) {
        return { id: slide.id, zoneId: slide.zoneId, at, progress: size > 0 ? front / size : 1 };
      }
    }
  }
  return null;
}

/** Advection within the moving debris, not a jump to the bottom of the zone. */
export function daySlideCarry(contact: DaySlideContact, progress: number): Vec {
  const path = ZONES[contact.zoneId].flowPath;
  const measured = closestPointOnPolyline(contact.at, path);
  const swept = Math.max(0, progress - contact.progress) * polylineLength(path);
  const carried = Math.min(185, swept * 0.72);
  return lerp(contact.at, pointAlong(path, measured.along + carried), Math.min(1, carried / 45));
}
