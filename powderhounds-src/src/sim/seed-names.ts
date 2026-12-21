// Seeds that have been renamed.
//
// The Valley Road Run and the Night Avalanche were first dealt as HELI-DROP-ROAD and HELI-DROP-NIGHT, but neither is
// a heli-drop: the helicopter is grounded and the Lead and Moxie go on the snowmobile. They are SNOWMOBILE-ROAD and
// SNOWMOBILE-NIGHT now. A link with the old name still opens the scenario, under its new name, and the new name draws
// exactly what the old one drew, so every play is the one the scenario was balanced and tested on.

/** Each renamed seed, as [its name now, the name it had]. */
export const RENAMED_SEEDS: readonly (readonly [now: string, was: string])[] = [
  ['SNOWMOBILE-ROAD', 'HELI-DROP-ROAD'],
  ['SNOWMOBILE-NIGHT', 'HELI-DROP-NIGHT'],
];

/** A seed with a renamed scenario's old name in front, given the new name instead; any other seed as it is. */
export function renamedSeed(seed: string): string {
  const key = seed.trim();
  const up = key.toUpperCase();
  for (const [now, was] of RENAMED_SEEDS) if (up.startsWith(was)) return now + key.slice(was.length);
  return seed;
}

/** The name a seed's random draws are keyed by: a renamed scenario's old name, so its plays do not change. */
export function drawnSeed(seed: string): string {
  for (const [now, was] of RENAMED_SEEDS) if (seed.startsWith(now)) return was + seed.slice(now.length);
  return seed;
}
