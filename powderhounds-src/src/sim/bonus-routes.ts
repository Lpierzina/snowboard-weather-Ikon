import { dist } from './geometry';
import { LIFT_EXITS } from './lifts';
import type { LiftId } from './lifts';
import { NODES, NODE_NAMES } from './resort';
import type { NodeId } from './resort';
import { placeName } from './tour-terrain';
import type { TourRoutePoint } from './types';

export const BONUS_ROUTES: Record<LiftId, { name: string; description: string }> = {
  'summit-express': { name: 'Summit Descent', description: 'Groomed Homeward · no rope tow' },
  'kestrel-tow': { name: 'Kestrel Notch', description: 'Kestrel Tow · Kestrel Chutes and Homeward' },
  'boulder-tow': { name: 'Boulder Shoulder', description: 'Boulder Tow · North Bowl and Homeward' },
};

const REGROUPS: readonly NodeId[] = ['kestrel-exit', 'bowl-gate', 'cache', 'junction', 'homeward-low'];

/** Reuse the authorized lift exit, replacing the lift queue at the bottom with the lodge headcount. */
export function bonusLine(id: LiftId): TourRoutePoint[] {
  // The last three lift-exit points swing around the plaza into the queue.
  // A tour takes the original groomed Homeward edge straight into the plaza instead.
  const points = [...LIFT_EXITS[id].slice(0, -3), NODES.plaza];
  return points.map((pos, i) => {
    const first = i === 0;
    const last = i === points.length - 1;
    const regroup = REGROUPS.find((node) => dist(NODES[node], pos) < 1);
    return {
      id: i + 1,
      pos: { ...pos },
      name: first ? id === 'summit-express' ? 'Summit Station' : BONUS_ROUTES[id].name : last ? 'Base Lodge' : regroup ? NODE_NAMES[regroup] : placeName(pos),
      regroup: last || i === 1 || !!regroup,
      fixed: first || last,
      reached: first,
    };
  });
}
