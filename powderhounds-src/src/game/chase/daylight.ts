// The time of day in the follow camera, as numbers: a low golden morning sun with blue in the shade, or the bright
// white sun of a clear midday. The sun stays where the mountain's baked shadows have it; only the colour and strength
// of the light, the sky and the clarity of the air change. A storm takes both away.
// Pure numbers: no Phaser, no DOM, no WebGL.

export interface Daylight {
  /** 0..1: early light. */
  morning: number;
  /** 0..1: a clear midday. */
  noon: number;
}

export interface LightTerms {
  /** Multiplies every lit colour before the air is laid over it. */
  grade: [number, number, number];
  /** Multiplies the sun's own light on the snow. */
  sun: [number, number, number];
  /** Multiplies the sky's fill light on the snow: what the shade is lit by. */
  fill: [number, number, number];
  /** Added to the air's colour. */
  fog: [number, number, number];
  /** How much further the eye carries, as a multiple. */
  clarity: number;
  /** The sky's own morning colour, 0..1. */
  dawn: number;
  /** The deep blue overhead at midday, 0..1. */
  noon: number;
}

const MORNING = { grade: [1.0, 0.95, 0.88], sun: [1.1, 0.88, 0.66], fill: [0.86, 0.91, 1.05], fog: [0.05, -0.005, -0.07], dawn: 0.38 } as const;
const NOON = { grade: [1.05, 1.05, 1.04], sun: [1.12, 1.19, 1.28], fill: [1.05, 1.05, 1.04], fog: [0.03, 0.025, 0.02], clarity: 1.3 } as const;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const blend = (m: readonly number[], n: readonly number[], a: number, b: number): [number, number, number] =>
  [1 + (m[0] - 1) * a + (n[0] - 1) * b, 1 + (m[1] - 1) * a + (n[1] - 1) * b, 1 + (m[2] - 1) * a + (n[2] - 1) * b];

/** The light for a time of day under `storm` (0 clear, 1 whiteout). With neither morning nor noon, nothing changes. */
export function lightTerms(light: Daylight | undefined, storm: number): LightTerms {
  const clear = 1 - clamp01(storm);
  const a = clamp01(light?.morning ?? 0) * clear;
  const b = clamp01(light?.noon ?? 0) * clear;
  return {
    grade: blend(MORNING.grade, NOON.grade, a, b),
    sun: blend(MORNING.sun, NOON.sun, a, b),
    fill: blend(MORNING.fill, NOON.fill, a, b),
    fog: [MORNING.fog[0] * a + NOON.fog[0] * b, MORNING.fog[1] * a + NOON.fog[1] * b, MORNING.fog[2] * a + NOON.fog[2] * b],
    clarity: 1 + (NOON.clarity - 1) * b,
    dawn: MORNING.dawn * a,
    noon: b,
  };
}

/**
 * A Keep Up with Tomas day: morning light for the first run, and a bright clear midday for every run after it. The
 * light turns once the first run is finished, so it changes on the flight back up, not under the rider.
 */
export function tomasDaylight(drops: number, firstRunDone: boolean): Daylight {
  const later = drops >= 2 || (drops >= 1 && firstRunDone);
  return later ? { morning: 0, noon: 1 } : { morning: 1, noon: 0 };
}
