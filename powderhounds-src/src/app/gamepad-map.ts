import type { Vec } from '../sim/geometry';
import { LANDMARKS, NODES, NODE_NAMES, ZONES } from '../sim/resort';
import type { MissionState } from '../sim/types';
import type { MapHit } from './app';
import { XB } from './gamepad';

export interface MapTarget {
  key: string;
  pos: Vec;
  name: string;
  hit: MapHit;
}

const EMPTY: MapHit = { zone: null, landmark: null, exact: true };
const ZONE_TARGETS = Object.values(ZONES).map((z): MapTarget => ({
  key: `zone:${z.id}`, pos: z.anchor, name: z.name, hit: { zone: z.id, landmark: null, exact: true },
}));
const LANDMARK_TARGETS = Object.values(LANDMARKS).filter((l) => l.kind !== 'zone').map((l): MapTarget => ({
  key: `place:${l.id}`, pos: l.pos, name: l.name, hit: { zone: null, landmark: l.id, exact: true },
}));
const NODE_TARGETS = (Object.keys(NODES) as (keyof typeof NODES)[]).flatMap((id): MapTarget[] => {
  const pos = NODES[id];
  if ([...LANDMARK_TARGETS, ...ZONE_TARGETS].some((t) => Math.hypot(t.pos.x - pos.x, t.pos.y - pos.y) < 32)) return [];
  return [{ key: `node:${id}`, pos, name: NODE_NAMES[id], hit: { ...EMPTY, targetLabel: NODE_NAMES[id] } }];
});

export function mapTargets(s: MissionState, placement: boolean, cannon: boolean): readonly MapTarget[] {
  if (cannon) return ZONE_TARGETS.filter((t) => t.hit.zone && ZONES[t.hit.zone].cannonPreset);
  const markers: MapTarget[] = [];
  if (!placement && s.tour) {
    for (const m of s.tour.route) markers.push({ key: `route:${m.id}`, pos: m.pos, name: m.name, hit: { ...EMPTY, marker: m.id } });
    for (const m of s.tour.hazards) markers.push({ key: `hazard:${m.id}`, pos: m.pos, name: m.name, hit: { ...EMPTY, marker: m.id } });
  }
  if (s.waypoint && !placement) markers.push({ key: 'waypoint', pos: s.waypoint.pos, name: s.waypoint.label, hit: { ...EMPTY, targetLabel: s.waypoint.label } });
  return [...markers, ...ZONE_TARGETS, ...LANDMARK_TARGETS, ...NODE_TARGETS];
}

/** Search in screen space, so D-pad directions make sense with either projection. */
export function mapTarget(
  targets: readonly MapTarget[], project: (pos: Vec) => Vec, from: Vec, direction: number,
  skip: string | null, accepts: (at: Vec) => boolean, radius = 30,
): MapTarget | null {
  let best: MapTarget | null = null;
  let score = Infinity;
  const x = direction === XB.left ? -1 : direction === XB.right ? 1 : 0;
  const y = direction === XB.up ? -1 : direction === XB.down ? 1 : 0;
  for (const t of targets) {
    if (t.key === skip) continue;
    const at = project(t.pos);
    if (!accepts(at)) continue;
    const dx = at.x - from.x;
    const dy = at.y - from.y;
    const d = Math.hypot(dx, dy);
    let value = d;
    if (x || y) {
      const forward = dx * x + dy * y;
      if (forward < Math.max(2, 0.25 * d)) continue;
      value = d + 2.2 * Math.abs(dx * y - dy * x);
    } else if (d > radius) continue;
    if (value >= score) continue;
    best = t;
    score = value;
  }
  return best;
}
