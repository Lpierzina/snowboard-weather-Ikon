// Which kind of evergreen stands at a point. The map painting and the field sprites both ask here, so a tree is
// the same tree at every zoom. Purely a picture: the riding rules collide with the trunk whatever its kind.

import type { Vec } from '../../sim/geometry';
import { pointInPolygon } from '../../sim/geometry';
import { ZONES } from '../../sim/resort';
import { hash2 } from './noise';

export type Species = 'spruce' | 'fir' | 'pine';

export function speciesAt(p: Vec): Species {
  const roll = hash2(Math.round(p.x * 7.3), Math.round(p.y * 3.1));
  // The glades are open fir and pine parkland; the dark timber is mostly spruce.
  if (pointInPolygon(p, ZONES['spruce-glades'].polygon)) return roll < 0.45 ? 'fir' : roll < 0.75 ? 'pine' : 'spruce';
  return roll < 0.62 ? 'spruce' : roll < 0.9 ? 'fir' : 'pine';
}

/** The atlas frame for a timber tree at `p`. Two shapes of each kind, so neighbours of one kind still differ. */
export function treeFrame(p: Vec, variant: number): string {
  return `${speciesAt(p)}-${variant % 2}`;
}
