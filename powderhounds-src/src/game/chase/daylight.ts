// The time of day in the follow camera, as numbers: a low golden morning sun with blue in the shade, or the bright
// white sun of a clear midday. The sun stays where the mountain's baked shadows have it; only the colour and strength
// of the light, the sky and the clarity of the air change. A storm takes both away. The last of an afternoon under a
// storm is the other way about: the light goes blue and thin, and the storm only makes it more so.
// Pure numbers: no Phaser, no DOM, no WebGL.

export interface Daylight {
  /** 0..1: early light. */
  morning: number;
  /** 0..1: a clear midday. */
  noon: number;
  /** 0..1: the end of the afternoon, the light going. Unlike the other two, a storm does not take it away. */
  dusk?: number;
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

const DUSK = { grade: [0.74, 0.8, 0.94], sun: [0.62, 0.6, 0.68], fill: [0.8, 0.86, 1.02], fog: [-0.2, -0.165, -0.085] } as const;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const blend = (m: readonly number[], n: readonly number[], d: readonly number[], a: number, b: number, c: number): [number, number, number] =>
  [1 + (m[0] - 1) * a + (n[0] - 1) * b + (d[0] - 1) * c, 1 + (m[1] - 1) * a + (n[1] - 1) * b + (d[1] - 1) * c, 1 + (m[2] - 1) * a + (n[2] - 1) * b + (d[2] - 1) * c];

/** The light for a time of day under `storm` (0 clear, 1 whiteout). With neither morning nor noon, nothing changes. */
export function lightTerms(light: Daylight | undefined, storm: number): LightTerms {
  const clear = 1 - clamp01(storm);
  const a = clamp01(light?.morning ?? 0) * clear;
  const b = clamp01(light?.noon ?? 0) * clear;
  const c = clamp01(light?.dusk ?? 0);
  return {
    grade: blend(MORNING.grade, NOON.grade, DUSK.grade, a, b, c),
    sun: blend(MORNING.sun, NOON.sun, DUSK.sun, a, b, c),
    fill: blend(MORNING.fill, NOON.fill, DUSK.fill, a, b, c),
    fog: [MORNING.fog[0] * a + NOON.fog[0] * b + DUSK.fog[0] * c, MORNING.fog[1] * a + NOON.fog[1] * b + DUSK.fog[1] * c, MORNING.fog[2] * a + NOON.fog[2] * b + DUSK.fog[2] * c],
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

/**
 * Moxie Takes Point: late afternoon with a storm coming in, and `k` (0..1) of the way to the weather shutting the
 * mountain. The light is thin and blue from the start and is all but gone by the end.
 */
export function rescueDaylight(k: number): Daylight {
  return { morning: 0, noon: 0, dusk: 0.3 + 0.62 * clamp01(k) };
}

/**
 * How much of the air's reach is left on that rescue, over what the weather itself gives: by the end the far side
 * of the debris is gone into the snow.
 */
export function rescueSight(k: number): number {
  return 1 - 0.62 * clamp01(k) ** 1.2;
}

/**
 * How much more snow is in the air on the rescue than the weather's own figure draws, and how much bigger each flake:
 * the same at the start, and by the end three times the flakes at well over half as big again.
 */
export function rescueSnow(k: number): { count: number; size: number } {
  const t = Math.min(1, Math.max(0, k));
  return { count: 1 + 2.2 * t, size: 1 + 0.7 * t };
}

/**
 * How thick the blown snow across the picture is on the rescue, as the flurry between the mountains counts it (0 none,
 * 1 white): streaks on the wind from the start, and by the end a veil over everything that is not close to.
 */
export function rescueVeil(k: number): number {
  const t = Math.min(1, Math.max(0, k));
  return 0.08 + 0.34 * t ** 1.5;
}
