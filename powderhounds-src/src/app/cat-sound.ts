// What the Snowcat Night sounds like, as numbers: a big diesel that idles low and slow, comes up under load and revs
// hard when the machine is digging through a drift; the turbo's whistle for the two seconds it is in; the same engine
// heard from the driver's seat, with the cab in the way; the radio on the dash; the storm outside; and Tomas's
// chainsaw at a fallen tree. Pure:
// audio.ts turns these into oscillators and filtered noise, and the tests read them here.

export const CAT_SOUND = {
  /** The engine's note in hertz at idle and flat out: far under the fast sled's two-stroke. */
  idle: 29,
  top: 71,
  /** How much of the way up a drift or the turbo alone takes the revs with the machine hardly moving. */
  drift: 0.62,
  turbo: 0.2,
  /** Loudness at idle and working flat out. */
  quiet: 0.085,
  loud: 0.27,
  /** The clatter: how many times a second it knocks at idle and flat out, and how deep the knock is at each. */
  knock: [7.5, 23] as const,
  knockDepth: [0.7, 0.3] as const,
  /** The low-pass over it, idling and working. */
  dark: 240,
  bright: 1350,
  /** The exhaust: noise under the note, its loudness and its low-pass, idling and working. */
  rumble: [0.05, 0.13] as const,
  rumbleTone: [95, 260] as const,
  /** The turbo's whistle: its note as it comes in and at full, and how loud. */
  whistle: [1700, 5400] as const,
  whistleGain: 0.045,
  /** From the driver's seat: the low-pass the cab is, and the share of the loudness and of the whistle that gets in. */
  cab: { cutoff: 330, gain: 0.72, whistle: 0.4 },
  /** Outside, it is quieter the further off: all of it this near, none of it this far. */
  near: 120,
  far: 1500,
} as const;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : Number.isFinite(v) ? v : 0);
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

export interface CatEngineState {
  /** Pace as a share of its top speed on a packed road, the throttle 0..1, and whether it is in a drift. */
  pace: number;
  throttle: number;
  inDrift: boolean;
  /** 0..1 of the turbo's two seconds left. */
  turbo: number;
}

/** How hard the engine is turning, 0 at idle to 1 flat out, and how hard it is working. */
export function catRev(state: CatEngineState): { rev: number; load: number } {
  const pace = clamp01(Math.abs(state.pace));
  const throttle = clamp01(state.throttle);
  const turbo = clamp01(state.turbo);
  // Moving, the revs are the pace with a little for the throttle; in a drift they are up however slowly it crawls.
  let rev = pace * 0.8 + throttle * 0.2;
  if (state.inDrift) rev = Math.max(rev, CAT_SOUND.drift + (1 - CAT_SOUND.drift) * throttle * 0.8);
  rev = clamp01(rev + CAT_SOUND.turbo * turbo * (0.4 + 0.6 * throttle));
  const load = clamp01(throttle * 0.75 + (state.inDrift ? 0.25 : 0) + turbo * 0.25);
  return { rev, load };
}

export interface CatVoice {
  /** Hertz of the engine's note, its loudness 0..1 of the master, and the low-pass over it. */
  note: number;
  gain: number;
  cutoff: number;
  /** Knocks a second and how deep each is. */
  knock: number;
  knockDepth: number;
  /** The exhaust's loudness and its low-pass. */
  rumble: number;
  rumbleTone: number;
  /** The turbo's whistle. */
  whistle: number;
  whistleGain: number;
  /** The low-pass over the whole of it: the cab, from the seat; wide open from outside. */
  muffle: number;
}

/**
 * The engine at `rev` and `load` (see catRev) with `turbo` of its two seconds left (0..1), heard from the driver's
 * seat (`cab`) or from `far` world units off outside.
 */
export function catVoice(rev: number, load: number, turbo: number, cab: boolean, far = 0): CatVoice {
  const C = CAT_SOUND;
  const r = clamp01(rev);
  const l = clamp01(load);
  const t = clamp01(turbo);
  const near = cab ? C.cab.gain : 1 - clamp01((far - C.near) / (C.far - C.near)) * 0.9;
  const work = clamp01(r * 0.6 + l * 0.4);
  return {
    note: mix(C.idle, C.top, r) * (1 + 0.06 * l),
    gain: mix(C.quiet, C.loud, work) * near,
    cutoff: mix(C.dark, C.bright, work),
    knock: mix(C.knock[0], C.knock[1], r),
    knockDepth: mix(C.knockDepth[0], C.knockDepth[1], r),
    rumble: mix(C.rumble[0], C.rumble[1], work) * near,
    rumbleTone: mix(C.rumbleTone[0], C.rumbleTone[1], work),
    // It spools up over the first of it and sings for the rest.
    whistle: mix(C.whistle[0], C.whistle[1], t > 0 ? clamp01((1 - t) * 3) : 0),
    whistleGain: t > 0 ? C.whistleGain * Math.min(1, t * 4) * (cab ? C.cab.whistle : near) : 0,
    muffle: cab ? C.cab.cutoff : 18000,
  };
}

/**
 * The storm: a low roar of wind with a howl in it that rises and falls, and gusts. Outside it is the loudest thing
 * on the mountain by the end of the night; in the cab it is a moan through the door seals.
 */
export const STORM_SOUND = {
  /** Wind in km/h that is nothing to hear, and all of it. */
  calm: 8,
  full: 80,
  /** The roar's loudness and low-pass, at nothing and at all of it. */
  roar: [0.02, 0.3] as const,
  roarTone: [380, 1150] as const,
  /** The howl: a narrow band of the same noise, its middle, how far a slow sweep takes it either way, and its loudness. */
  howl: [430, 780] as const,
  sweep: [60, 260] as const,
  howlGain: [0, 0.5] as const,
  q: 11,
  /** How many times a second the howl sweeps and the gusts come, and how deep a gust cuts. */
  sweepRate: 0.13,
  gustRate: 0.31,
  gust: 0.4,
  /** In the cab: the share of it that gets in, and the low-pass the cab is. */
  cab: { gain: 0.3, cutoff: 420 },
  /** In the timber, at full shelter: the share of the roar and of the howl the trees take, and the low-pass they are. */
  trees: { roar: 0.6, howl: 0.9, cutoff: 650 },
} as const;

export interface StormVoice {
  roar: number;
  roarTone: number;
  howl: number;
  sweep: number;
  howlGain: number;
  gust: number;
  muffle: number;
}

/** The wind at `windKmh`, outside or from the driver's seat. */
export function stormVoice(windKmh: number, cab: boolean, shelter = 0): StormVoice {
  const S = STORM_SOUND;
  const k = clamp01((windKmh - S.calm) / (S.full - S.calm));
  const share = cab ? S.cab.gain : 1;
  // In the timber (Titan Mountain, `titanShelter`): the trees take the howl out of it first, then some of the roar,
  // and what is left comes through the boughs dulled.
  const trees = cab ? 0 : clamp01(shelter);
  return {
    roar: mix(S.roar[0], S.roar[1], k ** 1.3) * share * (1 - S.trees.roar * trees),
    roarTone: mix(S.roarTone[0], S.roarTone[1], k),
    howl: mix(S.howl[0], S.howl[1], k),
    sweep: mix(S.sweep[0], S.sweep[1], k),
    howlGain: mix(S.howlGain[0], S.howlGain[1], k ** 1.6) * share * (1 - S.trees.howl * trees),
    gust: S.gust * k,
    muffle: cab ? S.cab.cutoff : trees > 0 ? 18000 * (S.trees.cutoff / 18000) ** trees : 18000,
  };
}

/**
 * The radio on the dash: a small slow tune of its own on a loop, a bass note under each bar, through a speaker
 * the size of a saucer. Notes are semitones from A3; null is a rest.
 */
export const CAT_RADIO = {
  /** Seconds a step, and the tune: sixteen steps to a bar, four bars. */
  step: 0.29,
  tune: [
    0, null, 7, null, 10, 7, null, 3, 5, null, 7, null, 3, null, 0, null,
    5, null, 8, null, 12, 8, null, 5, 7, null, 8, null, 5, null, 3, null,
    3, null, 7, null, 10, null, 12, 10, 7, null, 5, null, 7, null, 3, null,
    -2, null, 5, null, 7, 5, null, 2, 3, null, 0, null, null, null, 0, null,
  ] as readonly (number | null)[],
  bass: [-12, -7, -9, -14] as readonly number[],
  root: 220,
  /** The speaker: a band-pass, and how loud the tune and the bass are through it. */
  speaker: 1500,
  q: 0.9,
  gain: 0.07,
  bassGain: 0.05,
  /** How long a note rings, as a share of a step. */
  ring: 1.7,
} as const;

/** What sounds on step `i` of the radio's loop: the tune's note and the bar's bass, in hertz. Null is silence. */
export function radioStep(i: number): { tune: number | null; bass: number | null } {
  const R = CAT_RADIO;
  const n = R.tune.length;
  const at = ((Math.floor(i) % n) + n) % n;
  const note = R.tune[at];
  const hz = (semi: number): number => R.root * 2 ** (semi / 12);
  return { tune: note === null ? null : hz(note), bass: at % 16 === 0 ? hz(R.bass[at / 16]) : at % 16 === 8 ? hz(R.bass[(at - 8) / 16] + 7) : null };
}

/**
 * Tomas's chainsaw: a small two-stroke that idles with an uneven burble, screams when the trigger is in, bogs down and
 * wobbles under the load once the chain is in the wood, and runs up again as it breaks out the far side, with the
 * chain's rasp and the lower chatter of the wood over all of it.
 */
export const SAW_SOUND = {
  /** The engine's note at idle, flat out in the air, and pulled down at the bottom of the bog in the cut, in hertz. */
  idle: 48,
  scream: 196,
  cut: 150,
  /** Loudness idling and with the trigger in. */
  quiet: 0.05,
  loud: 0.17,
  /** The chain on the wood: a band of noise, its middle and loudness, only while it is in the trunk. */
  rasp: 2600,
  raspGain: 0.11,
  q: 1.6,
  /** The wood itself under the chain: a lower band, loudest where the saw labours most. */
  chatter: 820,
  chatterGain: 0.07,
  /** The low-pass over the engine, idling and working. */
  dark: 700,
  bright: 3400,
  /**
   * The two-stroke's unevenness: at idle it misses and catches (`burble`, a share of the loudness, at `burbleRate`);
   * under load the note hunts up and down by up to `wobble` hertz at `wobbleRate`.
   */
  burble: 0.55,
  burbleRate: 9,
  wobble: 14,
  wobbleRate: 6.5,
  /** The last share of a cut, where the chain breaks out of the wood and the engine runs up again. */
  through: 0.86,
  /** Quieter the further off: all of it this near, none of it this far. */
  near: 60,
  far: 900,
} as const;

export interface SawVoice {
  note: number;
  gain: number;
  cutoff: number;
  rasp: number;
  raspGain: number;
  chatter: number;
  chatterGain: number;
  /** How far the loudness swings with the engine's beat, as a share of `gain`, and how fast. */
  burble: number;
  burbleRate: number;
  /** How far the note hunts, in hertz, and how fast. */
  wobble: number;
  wobbleRate: number;
}

/**
 * The saw idling (`cutting` 0) or in the trunk (1), `far` world units from the ear. `through` is how far through the
 * cut the chain is, 0..1: it bogs deepest in the middle of the trunk and runs up again as it breaks out.
 */
export function sawVoice(cutting: number, far = 0, through = 0.5): SawVoice {
  const S = SAW_SOUND;
  const k = clamp01(cutting);
  const t = clamp01(through);
  const near = 1 - clamp01((far - S.near) / (S.far - S.near));
  // The load on the chain: in, deepest through the heart of the trunk, and off again as it breaks out.
  const out = t > S.through ? (t - S.through) / (1 - S.through) : 0;
  const bog = k > 0 ? Math.sin(Math.PI * (0.15 + 0.7 * Math.min(1, t / S.through))) * (1 - out) * k : 0;
  return {
    note: k > 0 ? mix(S.scream, S.cut, bog) : S.idle,
    gain: mix(S.quiet, S.loud, k > 0 ? 1 : 0) * near,
    cutoff: mix(S.dark, S.bright, k > 0 ? 1 - bog * 0.3 : 0),
    rasp: S.rasp,
    raspGain: k > 0 ? S.raspGain * Math.min(1, k * 3) * near : 0,
    chatter: S.chatter,
    chatterGain: k > 0 ? S.chatterGain * bog * near : 0,
    burble: k > 0 ? 0.12 + 0.2 * bog : S.burble,
    burbleRate: k > 0 ? S.burbleRate * 3 : S.burbleRate,
    wobble: k > 0 ? S.wobble * bog : 2,
    wobbleRate: k > 0 ? S.wobbleRate : 3,
  };
}
