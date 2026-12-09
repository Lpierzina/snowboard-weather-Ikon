// Seeds for testing by hand. Missions with two or three people are rare on a
// random seed, so these are ordinary seeds that are known to draw each count.
// Nothing is forced: the count comes from the same seeded draw as any other
// mission, and tests/encounter.spec.ts fails if one of them ever stops drawing it.

import { HOURGLASS_CLOSED_SEED, HOURGLASS_EXPERT_SEED, HOURGLASS_FIVE_SEED, HOURGLASS_LOADED_SEED, HOURGLASS_TEN_SEED, TOUR_FIVE_SEED, TOUR_LOADED_SEED, TOUR_TEN_SEED } from './scenario';

export const ENCOUNTER_FIXTURES = {
  one: 'RESCUE-ONE-01',
  two: 'RESCUE-TWO-07',
  three: 'RESCUE-THREE-31',
} as const;

export type FixtureName = keyof typeof ENCOUNTER_FIXTURES;

const ALIASES: Record<string, FixtureName> = { one: 'one', two: 'two', three: 'three', '1': 'one', '2': 'two', '3': 'three' };

/**
 * Guided-tour seeds for testing by hand: the smallest group, the biggest, and a morning when Kestrel Chutes is
 * loaded. As with the encounters nothing is forced, and tests/tour.spec.ts fails if one stops drawing what it says.
 */
export const TOUR_FIXTURES = {
  'tour-five': TOUR_FIVE_SEED,
  'tour-ten': TOUR_TEN_SEED,
  'tour-loaded': TOUR_LOADED_SEED,
  'hourglass-five': HOURGLASS_FIVE_SEED,
  'hourglass-ten': HOURGLASS_TEN_SEED,
  'hourglass-loaded': HOURGLASS_LOADED_SEED,
  'hourglass-closed': HOURGLASS_CLOSED_SEED,
  'hourglass-expert': HOURGLASS_EXPERT_SEED,
} as const;

/** The seed for `?fixture=two`, `?fixture=tour-ten` and friends, or null when the name is not a fixture. */
export function fixtureSeed(name: string | null | undefined): string | null {
  const raw = (name ?? '').trim().toLowerCase();
  if (raw in TOUR_FIXTURES) return TOUR_FIXTURES[raw as keyof typeof TOUR_FIXTURES];
  const key = ALIASES[raw];
  return key ? ENCOUNTER_FIXTURES[key] : null;
}
