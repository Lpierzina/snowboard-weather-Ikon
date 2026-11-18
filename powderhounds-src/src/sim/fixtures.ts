// Seeds for testing by hand. Missions with two or three people are rare on a
// random seed, so these are ordinary seeds that are known to draw each count.
// Nothing is forced: the count comes from the same seeded draw as any other
// mission, and tests/encounter.spec.ts fails if one of them ever stops drawing it.

export const ENCOUNTER_FIXTURES = {
  one: 'RESCUE-ONE-01',
  two: 'RESCUE-TWO-07',
  three: 'RESCUE-THREE-31',
} as const;

export type FixtureName = keyof typeof ENCOUNTER_FIXTURES;

const ALIASES: Record<string, FixtureName> = { one: 'one', two: 'two', three: 'three', '1': 'one', '2': 'two', '3': 'three' };

/** The seed for `?fixture=two` and friends, or null when the name is not a fixture. */
export function fixtureSeed(name: string | null | undefined): string | null {
  const key = ALIASES[(name ?? '').trim().toLowerCase()];
  return key ? ENCOUNTER_FIXTURES[key] : null;
}
