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
  /** 0..1: night. No sun at all, a little blue from the sky, and whatever lamp there is. A storm does not take it away either. */
  night?: number;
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
  /** How far into the night it is, 0..1: the sky goes black and lamps show. */
  night: number;
}

const MORNING = { grade: [1.0, 0.95, 0.88], sun: [1.1, 0.88, 0.66], fill: [0.86, 0.91, 1.05], fog: [0.05, -0.005, -0.07], dawn: 0.38 } as const;
const NOON = { grade: [1.05, 1.05, 1.04], sun: [1.12, 1.19, 1.28], fill: [1.05, 1.05, 1.04], fog: [0.03, 0.025, 0.02], clarity: 1.3 } as const;

const DUSK = { grade: [0.74, 0.8, 0.94], sun: [0.62, 0.6, 0.68], fill: [0.8, 0.86, 1.02], fog: [-0.2, -0.165, -0.085] } as const;

/** Night: what is left is a dim blue, and the air beyond the lamp is nearly black. */
const NIGHT = { grade: [0.2, 0.25, 0.4], sun: [0.22, 0.25, 0.36], fill: [0.5, 0.56, 0.76], fog: [-0.7, -0.74, -0.71] } as const;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const blend = (m: readonly number[], n: readonly number[], d: readonly number[], x: readonly number[], a: number, b: number, c: number, e: number): [number, number, number] =>
  [0, 1, 2].map((i) => Math.max(0.02, 1 + (m[i] - 1) * a + (n[i] - 1) * b + (d[i] - 1) * c + (x[i] - 1) * e)) as [number, number, number];

/** The light for a time of day under `storm` (0 clear, 1 whiteout). With neither morning nor noon, nothing changes. */
export function lightTerms(light: Daylight | undefined, storm: number): LightTerms {
  const clear = 1 - clamp01(storm);
  const a = clamp01(light?.morning ?? 0) * clear;
  const b = clamp01(light?.noon ?? 0) * clear;
  const c = clamp01(light?.dusk ?? 0);
  const e = clamp01(light?.night ?? 0);
  return {
    grade: blend(MORNING.grade, NOON.grade, DUSK.grade, NIGHT.grade, a, b, c, e),
    sun: blend(MORNING.sun, NOON.sun, DUSK.sun, NIGHT.sun, a, b, c, e),
    fill: blend(MORNING.fill, NOON.fill, DUSK.fill, NIGHT.fill, a, b, c, e),
    fog: [MORNING.fog[0] * a + NOON.fog[0] * b + DUSK.fog[0] * c + NIGHT.fog[0] * e, MORNING.fog[1] * a + NOON.fog[1] * b + DUSK.fog[1] * c + NIGHT.fog[1] * e, MORNING.fog[2] * a + NOON.fog[2] * b + DUSK.fog[2] * c + NIGHT.fog[2] * e],
    clarity: 1 + (NOON.clarity - 1) * b,
    dawn: MORNING.dawn * a,
    noon: b,
    night: e,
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
 * The Night Avalanche: the last of the dusk when the sled leaves, and `dark` (0..1) of the way to night. The dusk
 * goes as the night comes, so the picture darkens steadily and does not dip twice.
 */
export function nightDaylight(dark: number): Daylight {
  const k = clamp01(dark);
  return { morning: 0, noon: 0, dusk: 0.62 * (1 - k), night: k };
}

/**
 * A lamp in the dark, for the follow camera: how bright (0 by day, so nothing is lit twice), how wide its pool is
 * on the snow in world units, and how far from the eye it still lights anything. A sled's headlight throws a long
 * way down the road; a head-torch is a pool round whoever wears it.
 */
export function lampFor(kind: 'headlight' | 'torch', dark: number): { strength: number; radius: number; reach: number; ahead: number } {
  const k = clamp01(dark);
  const strength = 0.25 + 1.75 * k;
  return kind === 'headlight' ? { strength, radius: 210, reach: 1500, ahead: 260 } : { strength: strength * 0.85, radius: 150, reach: 620, ahead: 46 };
}

/**
 * How far the snowcat's lamps light anything for a camera in the driver's seat, in world units. From the seat the
 * pool is the whole windscreen, so it is this that leaves the timber behind the road dark.
 */
export const CAB_LAMP_REACH = 640;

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

/**
 * The Snowcat Night: it is snowing hard from the valley road on and only gets worse. How many more flakes than the
 * weather's own figure draws and how much bigger, `k` (0..1) of the way into the storm.
 */
export function catSnow(k: number): { count: number; size: number } {
  const t = Math.min(1, Math.max(0, k));
  return { count: 2.8 + 1.8 * t, size: 1.3 + 0.55 * t };
}

/**
 * The snow the wind carries across the picture on the Snowcat Night (as rescueVeil counts it): streaming past from
 * the first minute for anyone outside, and less of it through the windscreen from the driver's seat.
 */
export function catVeil(k: number, seated: boolean): number {
  const t = Math.min(1, Math.max(0, k));
  return seated ? 0.12 + 0.2 * t : 0.22 + 0.22 * t;
}

/** How fast the flakes go sideways on the Snowcat Night, against a wind in km/h: it is blowing, not falling. */
export function catBlow(windKmh: number): number {
  return 60 + Math.max(0, windKmh) * 7.5;
}

/**
 * How bright the light is for a photochromic goggle lens, 0 the dark to 1 full sun (characters/appearance.ts): a
 * clear midday the brightest, a morning a little less, an ordinary day less again, and the dusk, the night and a
 * storm (the scene's figure for its cloud and snow, 0..1) taking it away.
 */
export function lensGlare(light: Daylight | undefined, storm: number): number {
  const day = light ? 0.82 + 0.18 * clamp01(light.noon) - 0.04 * clamp01(light.morning) : 0.9;
  const k = day * (1 - 0.8 * clamp01(light?.dusk ?? 0)) * (1 - clamp01(light?.night ?? 0)) * (1 - 0.6 * clamp01(storm));
  return clamp01(k);
}
