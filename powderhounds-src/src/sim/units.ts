// How the rules' world units read as metres and kilometres an hour.
//
// The rules measure everything in world units: where things are, how far apart, how fast a rider is going. None of
// that changes here. This is only how a number is shown to the player, and every distance and every speed the
// game shows goes through it, so a run's length, its vertical, a waypoint, a rescue search area and the
// speedometer all agree with each other: a run that reads 350 m in 20 s averaged 63 km/h.
//
// One world unit reads as 0.2 m. That puts a groomed cruise at about 80 km/h and a tucked top speed near 100,
// Homeward at about 350 m with some 90 m of vertical, and Summit Express at about 670 m.

/** Metres in one world unit. */
export const METRES_PER_UNIT = 0.2;
/** Kilometres an hour in one world unit a second. */
export const KMH_PER_UNIT = METRES_PER_UNIT * 3.6;

/** A world-unit distance in metres, unrounded. */
export function toMetres(units: number): number {
  return units * METRES_PER_UNIT;
}

/** A world-unit distance in whole metres, or to the nearest `step` of them. */
export function metres(units: number, step = 1): number {
  return Math.round(toMetres(units) / step) * step;
}

/** A world-unit speed in whole kilometres an hour. */
export function kmh(speed: number): number {
  return Math.round(speed * KMH_PER_UNIT);
}

/**
 * The fast sled's speedometer. The valley is drawn at a larger scale than the mountain, so the mountain's own
 * conversion read a real sled's speed nearly twice over. This one is set so the sled's top speed reads 161 km/h
 * (100 mph) and its overboost 193 km/h (120 mph): the top of what a real snowmobile does.
 */
export const SLED_KMH_PER_UNIT = 193 / 446.4;

/** The fast sled's world-unit speed in whole kilometres an hour, as its speedometer reads it. */
export function sledKmh(speed: number): number {
  return Math.round(speed * SLED_KMH_PER_UNIT);
}

/** A world-unit distance in metres, written for a reader, to the nearest `step`: "350 m". */
export function metresText(units: number, step = 1): string {
  return `${metres(units, step)} m`;
}
