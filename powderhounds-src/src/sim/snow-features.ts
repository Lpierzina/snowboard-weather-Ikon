import { activeTerrain } from './region';

/** Authored, open-topped snow features on clear ground. No subsurface geometry or excavated tunnels. */
const DRIFTS = [
  // Bank below the Hourglass muster, and another near the fresh-powder practice station.
  { x: 1300, y: 560, halfX: 24, halfY: 7, rise: 4.1 },
  { x: 2610, y: 1530, halfX: 24, halfY: 7, rise: 4.1 },
  // An open snow hollow on the edge of Spruce Glades.
  { x: 2570, y: 2780, halfX: 20, halfY: 18, rise: -3.4 },
] as const;

/** Vertical relief in world units. The same compact profile is used for dog movement and the visible snow. */
export function snowFeatureHeight(x: number, y: number): number {
  // The drifts are the resort's. Another mountain's snow shape is in its own height.
  if (activeTerrain()) return 0;
  let height = 0;
  for (const drift of DRIFTS) {
    const r2 = ((x - drift.x) / drift.halfX) ** 2 + ((y - drift.y) / drift.halfY) ** 2;
    if (r2 < 1) height += drift.rise * (1 - r2) ** 2;
  }
  return height;
}
