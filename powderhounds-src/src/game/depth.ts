// The order things are drawn in on the map, back to front.
//
// What stands on the snow is drawn at its own `y`, so the nearer thing is over the further one: a tree, a rock, a
// person, a flag. Under all of that are the bands below zero (the ground and what lies flat on it), and over all of
// it are the bands from the cable up (lift cables, markers, labels, weather). The Wild Mountain runs to 10,000 down
// the map, so the overlay bands start well above that: the follow camera takes "at the cable or above" to mean a
// marker drawn over everything with no regard for what is in front of it, and a tree low on a tall mountain must
// never be taken for one.

export const DEPTH = {
  backdrop: -1100, ground: -1000, overview: -900, decal: -500, tracks: -480, trail: -450, rope: -400,
  cable: 25200, ops: 26000, marker: 26400, leader: 26990, label: 27000, fog: 28990, weather: 29000,
} as const;

/** Drawn over everything, whatever stands in front of it: a marker or a label, not something on the snow. */
export function drawnOnTop(depth: number): boolean {
  return depth >= DEPTH.cable;
}
