// What the helicopter sounds like, as numbers: the beat of the main rotor's blades as they come round (the whop-whop
// that carries across a valley), the turbine's whine over it, the buzz of the tail rotor, and the roar of the rotor's
// wash beating the snow when it is low over it. The turbine spools up first and the blades come up after it; on the
// pad with the rotor stopped there is nothing. The whine is a breathy, middling note, not a whistle: it sings out
// while the engine is spooling up or down and sinks back under the blades once it holds steady, wavering a little and
// beating with them, so a long flight is the blades' sound and not one held note. Heard from outside it is as loud as it is near, the whine and the
// hiss lost first with distance and the beat last; from the cabin it is all of it through the shell, the beat felt
// more than heard. Pure: audio.ts turns these into oscillators and filtered noise, and the tests read them here.

import { AIRCRAFT } from '../game/chase/aircraft';

export const HELI_SOUND = {
  /** Blades on the main rotor: each one that comes round is a beat, AIRCRAFT.spin turns a second at flying speed. */
  blades: 4,
  /** The beat: a band of noise, its middle as it turns slowly and at flying speed, how sharp each beat is, and how loud. */
  slapTone: [120, 210] as const,
  slapDepth: [0.55, 0.92] as const,
  slap: 0.3,
  /** The turbine: its whine as it lights and at full, how loud, and how far ahead of the blades it spools. */
  whine: [380, 1900] as const,
  whineGain: 0.018,
  lead: 1.7,
  /**
   * Its loudness held steady, as a share of its loudness spooling; how fast the rotor's speed must change to be
   * spooling at all (a share a second); and how quickly it sings out, and settles back after, in seconds.
   */
  steady: 0.4,
  spoolRate: 0.12,
  spoolUp: 0.3,
  settle: 2.6,
  /** In the audio: how much the blades' beat swings the whine, the breath of noise under the note, and its waver. */
  pulse: 0.35,
  breath: 0.6,
  wobble: { rate: [0.31, 0.13], cents: [14, 9] } as const,
  /** The tail rotor's buzz at flying speed, the band it is heard in, and how loud. */
  tail: 96,
  tailTone: 520,
  tailGain: 0.045,
  /** The wash: broad noise, its low-pass, how loud in the air, and how much louder low over the snow (under `ground`). */
  wash: 0.06,
  washTone: [260, 900] as const,
  washGround: 0.16,
  ground: 70,
  /** Outside: all of it this near, and nothing this far; past `near` it falls away as (near / distance) to `fall`. */
  near: 160,
  far: 3800,
  fall: 0.8,
  /** How far off the whine and the wash's hiss are gone, as a share of `far`: they go first. */
  thin: 0.35,
  /** The low-pass of the air at `far` (wide open close to). */
  distant: 900,
  /** From the cabin: the low-pass the shell and the headsets are, and the share of each part that gets in. */
  cabin: { cutoff: 640, slap: 0.62, whine: 0.25, tail: 0.3, wash: 0.5, depth: 0.6 },
} as const;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : Number.isFinite(v) ? v : 0);
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

export interface RotorState {
  /** 0 the rotor stopped to 1 at flying speed. */
  rotor: number;
  /** Its skids over the snow. */
  agl: number;
  /** How far whoever is listening is from it, in world units, through the air. 0 in the cabin. */
  far: number;
  /** Listening from its cabin. */
  cabin: boolean;
  /** How much the turbine is spooling, 0 holding steady to 1 (see `easeSpool`). Left out, steady. */
  spool?: number;
}

export interface RotorVoice {
  /** Beats a second, the band of noise each is, how deep each cuts, and how loud. */
  slapRate: number;
  slapTone: number;
  slapDepth: number;
  slapGain: number;
  /** The turbine's whine and its loudness. */
  whine: number;
  whineGain: number;
  /** The tail rotor's buzz and its loudness. */
  tail: number;
  tailGain: number;
  /** The wash's loudness and its low-pass. */
  washGain: number;
  washTone: number;
  /** The low-pass over the whole of it: the air between, or the cabin. */
  muffle: number;
}

/** How loud it is outside `far` world units off: 1 near, falling away with distance, and nothing out past `HELI_SOUND.far`. */
export function rotorReach(far: number): number {
  const H = HELI_SOUND;
  const d = Math.max(0, Number.isFinite(far) ? far : H.far);
  const fall = Math.pow(H.near / Math.max(H.near, d), H.fall);
  const edge = 1 - clamp01((d - H.far * 0.6) / (H.far * 0.4));
  return fall * edge;
}

/** The helicopter as heard, from its rotor's speed, its height over the snow, and where whoever is listening is. */
export function rotorVoice(state: RotorState): RotorVoice {
  const H = HELI_SOUND;
  const C = H.cabin;
  const rotor = clamp01(state.rotor);
  const turbine = rotor > 0 ? clamp01(rotor * H.lead) : 0;
  const cabin = !!state.cabin;
  const far = cabin ? 0 : Math.max(0, state.far);
  const reach = cabin ? 1 : rotorReach(far);
  // The whine and the hiss are thin sounds: gone well before the beat is.
  const thin = cabin ? 1 : reach * (1 - clamp01(far / (H.far * H.thin)));
  // Low over the snow the wash beats it up: loudest on the snow, none of it from `ground` up.
  const low = clamp01(1 - Math.max(0, state.agl) / H.ground);
  const turning = rotor * rotor;
  return {
    slapRate: H.blades * AIRCRAFT.spin * rotor,
    slapTone: mix(H.slapTone[0], H.slapTone[1], rotor),
    slapDepth: mix(H.slapDepth[0], H.slapDepth[1], rotor) * (cabin ? C.depth : 1),
    slapGain: H.slap * turning * reach * (cabin ? C.slap : 1),
    whine: mix(H.whine[0], H.whine[1], turbine),
    whineGain: H.whineGain * turbine * thin * (cabin ? C.whine : 1) * mix(H.steady, 1, clamp01(state.spool ?? 0)),
    tail: H.tail * rotor,
    tailGain: H.tailGain * turning * thin * (cabin ? C.tail : 1),
    washGain: (H.wash + H.washGround * low) * turning * (cabin ? C.wash : mix(thin, reach, 0.5)),
    washTone: mix(H.washTone[0], H.washTone[1], rotor),
    muffle: cabin ? C.cutoff : mix(18000, H.distant, clamp01(far / H.far)),
  };
}

/**
 * What an ear at `ear` hears of an aircraft whose rotor turns at `craft.rotor`, its skids `craft.agl` over the snow
 * and the middle of it at `craft.z`: `null` with the rotor stopped. From its cabin it is all through the shell.
 */
export function rotorHeard(
  craft: { x: number; y: number; z: number; agl: number; rotor: number } | null | undefined,
  ear: { x: number; y: number; z: number },
  cabin: boolean,
): RotorState | null {
  if (!craft || !(craft.rotor > 0)) return null;
  const far = cabin ? 0 : Math.hypot(craft.x - ear.x, craft.y - ear.y, craft.z - ear.z);
  return { rotor: Math.min(1, craft.rotor), agl: Math.max(0, craft.agl), far: Number.isFinite(far) ? far : HELI_SOUND.far, cabin };
}

/**
 * How much the turbine is spooling, from how much it was and how fast the rotor's speed is changing (a share a
 * second): up quickly while it changes, and settling slowly back to nothing once it holds.
 */
export function easeSpool(spool: number, rate: number, dt: number): number {
  const H = HELI_SOUND;
  const want = clamp01(Math.abs(Number.isFinite(rate) ? rate : 0) / H.spoolRate);
  const now = clamp01(spool);
  if (!(dt > 0)) return now;
  const tau = want > now ? H.spoolUp : H.settle;
  return now + (want - now) * (1 - Math.exp(-dt / tau));
}
