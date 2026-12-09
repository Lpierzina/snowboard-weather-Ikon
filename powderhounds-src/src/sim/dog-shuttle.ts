import type { Vec } from './geometry';
import { LIFTS } from './lifts';
import type { LiftId } from './lifts';
import { findRoute } from './routes';

/** The patrol tracked shuttle already used for guided lift transfers. */
export const DOG_SHUTTLE_SPEED = 238;

export function dogShuttleRoute(id: LiftId): Vec[] {
  const lift = LIFTS[id];
  return id === 'summit-express'
    ? findRoute('plaza', 'summit', 'snowmobile')?.points ?? []
    : lift.path.map((p, i) => i === lift.path.length - 1 ? p : { x: p.x, y: p.y + 22 });
}
