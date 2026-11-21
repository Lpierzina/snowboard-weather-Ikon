// The guided tours, by the seed that asks for them. One simulation plays them all.

import type { TourId } from './scenario';
import { tourIdOf } from './scenario';
import { HOURGLASS_TOUR } from './tour-hourglass';
import type { TourDef } from './tour-terrain';
import { KESTREL_TOUR } from './tour-terrain';

export const TOURS: Record<TourId, TourDef> = { kestrel: KESTREL_TOUR, hourglass: HOURGLASS_TOUR };

/** The tour a seed plays. Anything that is not a tour seed gets the Kestrel definition, which is never asked for it. */
export function tourFor(seed: string): TourDef {
  return TOURS[tourIdOf(seed) ?? 'kestrel'];
}
