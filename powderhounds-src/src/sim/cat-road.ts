// The East Road: the old snowcat road up the far east side of the Wild Mountain, from the valley road at its foot
// to the open snow under the East Col. It is a cut through the timber wide enough for the machine and nothing
// else: no tree stands in it and nothing has fallen across it, so the mountain (wild-mountain.ts) plants round it.
// It is ground like any other to a rider; only the snowcat needs it. See snowcat-night.ts.

import { closestPointOnPolyline } from './geometry';
import type { Vec } from './geometry';

export const CAT_ROAD = {
  /** How far either side of its middle is kept clear of trunks, and of downed timber. */
  half: 96,
  timber: 124,
  /** The yard at its foot, where the machine is fuelled and turned: a clearing on the valley side of the first of the road. */
  yard: { x: 2520, y: 9750, r: 175 },
  /** On the valley road at the foot of the mountain, east of the Valley Pickup. */
  base: { x: 2330, y: 9600 } as Vec,
  /** Where it comes out of the trees onto the open snow. */
  top: { x: 3640, y: 2950 } as Vec,
} as const;

/** The bends it was surveyed with. */
const BENDS: readonly Vec[] = [
  CAT_ROAD.base,
  { x: 2900, y: 9630 },
  { x: 3500, y: 9600 },
  { x: 3880, y: 9500 },
  { x: 4050, y: 9250 },
  { x: 4060, y: 8900 },
  { x: 3990, y: 8300 },
  { x: 4090, y: 7600 },
  { x: 4000, y: 6900 },
  { x: 4085, y: 6200 },
  { x: 3950, y: 5500 },
  { x: 3900, y: 4800 },
  { x: 3940, y: 4200 },
  { x: 3900, y: 3700 },
  { x: 3800, y: 3280 },
  CAT_ROAD.top,
];

/** A smooth line through the bends: a machine that turns by its belts wants no corners. */
function smooth(points: readonly Vec[], per = 8): Vec[] {
  const out: Vec[] = [];
  const at = (i: number): Vec => points[Math.max(0, Math.min(points.length - 1, i))];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * b.x + (c.x - a.x) * t + (2 * a.x - 5 * b.x + 4 * c.x - d.x) * t2 + (3 * b.x - a.x - 3 * c.x + d.x) * t3),
        y: 0.5 * (2 * b.y + (c.y - a.y) * t + (2 * a.y - 5 * b.y + 4 * c.y - d.y) * t2 + (3 * b.y - a.y - 3 * c.y + d.y) * t3),
      });
    }
  }
  out.push({ ...points[points.length - 1] });
  return out;
}

/** The road's middle, foot to top. */
export const CAT_ROAD_LINE: readonly Vec[] = smooth(BENDS);

/** In the yard at the foot of the road. */
export const inCatYard = (p: Vec): boolean => Math.hypot(p.x - CAT_ROAD.yard.x, p.y - CAT_ROAD.yard.y) < CAT_ROAD.yard.r;

/** How far `p` is from the middle of the road. */
export function catRoadGap(p: Vec): number {
  // Nothing east of the valley meadow's edge or north of the top is near it: most of the mountain is answered at once.
  if (p.x < CAT_ROAD.base.x - 200 || p.y < CAT_ROAD.top.y - 200 || (p.x < 3400 && p.y < 9300)) return Infinity;
  return closestPointOnPolyline(p, CAT_ROAD_LINE).distance;
}
