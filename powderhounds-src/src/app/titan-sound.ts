// Titan Mountain's own sounds, as the numbers the audio is built from: the hiss and swish of the Lead's edges in the
// snow, louder the faster they go and the closer the follow camera has come in on them; the creek in its ditch, as
// near as it is; and the wind, which the timber muffles (see `stormVoice` in cat-sound.ts and `titanAir`).
//
// Pure: `src/app/audio.ts` plays what these say, and the tests read them.

export const TITAN_SOUND = {
  carve: {
    /** Speeds, in world units a second, under which the edges are not heard, and at which they are all there is. */
    from: 60,
    full: 210,
    /** The loudest it gets: flat out, on an edge, with the camera right in. */
    gain: 0.16,
    /** With the camera well back (or no follow camera at all), the share of it still heard. */
    far: 0.3,
    /** The hiss's middle at a crawl and flat out, in Hz, and how much higher a hard edge bites. */
    hiss: [1300, 3400] as const,
    bite: 900,
    /** A turn this fast, in radians a second, is a full edge: the swish of a carve. */
    turn: 1.4,
    /** Soft snow is a duller, quieter sound than a hard edge on firm snow. */
    soft: 0.72,
  },
  creek: {
    /** From its bank to here it is heard, louder the nearer; and how loud, the trickle up top and the stream below. */
    near: 18,
    far: 560,
    gain: [0.35, 1] as const,
  },
} as const;

export interface CarveInput {
  /** The Lead's speed over the snow. */
  speed: number;
  /** How fast they are turning, in radians a second, either way. */
  turn: number;
  /** 0..1: how far the follow camera has come in on them at speed (0 with it well back or not shown). */
  close: number;
  /** In the air: no snow under the edges, no sound from them. */
  air: boolean;
  /** Powder or crud under them rather than firm snow. */
  soft: boolean;
}

export interface CarveVoice {
  /** Loudness, 0 for silence. */
  gain: number;
  /** The middle of the hiss, in Hz, and how narrow it is. */
  hiss: number;
  q: number;
}

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** The edges in the snow: a hiss that rises with speed, a swish with each turn, and louder with the camera in close. */
export function carveVoice(input: CarveInput): CarveVoice {
  const C = TITAN_SOUND.carve;
  const speed = Number.isFinite(input.speed) ? input.speed : 0;
  const fast = smooth(C.from, C.full, speed);
  const edge = clamp01(Math.abs(Number.isFinite(input.turn) ? input.turn : 0) / C.turn);
  const near = mix(C.far, 1, clamp01(Number.isFinite(input.close) ? input.close : 0));
  const soft = input.soft ? C.soft : 1;
  const gain = input.air ? 0 : C.gain * fast * (0.5 + 0.5 * edge) * near * soft;
  return { gain, hiss: (mix(C.hiss[0], C.hiss[1], fast) + C.bite * edge) * soft, q: mix(0.7, 1.7, edge) };
}

/**
 * The creek in its ditch, as loud as it is near: nothing beyond `far` from its bank, all of it at `near`, and the
 * stream at the foot louder than the trickle at the top of the forest. 0..1, for `Sound.setRiver`.
 */
export function creekLevel(distance: number, half: number): number {
  const C = TITAN_SOUND.creek;
  if (!Number.isFinite(distance)) return 0;
  const gap = Math.max(0, distance - half);
  const k = clamp01((C.far - gap) / (C.far - C.near));
  return k * k * mix(C.gain[0], C.gain[1], clamp01((half - 3) / 15));
}
