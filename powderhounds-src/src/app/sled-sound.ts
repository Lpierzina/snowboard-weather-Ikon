// The fast sled's voice, as numbers: a turbocharged two-stroke that idles quietly with a little rumble, climbs and
// opens up under the throttle with the turbo's whistle on top, and pops and bangs on the overrun when the throttle
// is let right off at speed, the way a rally car does. audio.ts turns these into sound; a test can read them here.

export const SLED_SOUND = {
  /** The engine's note in hertz at idle and flat out, and how much the throttle alone lifts it. */
  idle: 44,
  top: 196,
  load: 0.08,
  /** Loudness at idle and flat out with the throttle open; shut, it falls to this share of that. */
  quiet: 0.045,
  loud: 0.2,
  coast: 0.45,
  /** The idle's lope: how many times a second it rumbles, and how deep, fading as the revs rise. */
  lope: 9,
  lopeDepth: 0.55,
  /** How bright it is: the low-pass over it, shut and wide open. */
  dark: 420,
  bright: 3200,
  /** The turbo's whistle: its note with no boost and full, how loud at full boost, and how fast boost builds and bleeds. */
  whistle: [2400, 7200] as const,
  whistleGain: 0.028,
  spool: 1.6,
  bleed: 5,
  /** A lift counts as letting right off when the throttle falls from above `open` to below `shut` with this much rev. */
  open: 0.6,
  shut: 0.12,
  rev: 0.3,
  /** Boost it takes for the blow-off valve to be heard on a lift. */
  blowOff: 0.35,
  /** Bangs on a lift: how many at least and at most, and over how many seconds; then crackle while it coasts above `rev`. */
  bangs: [2, 5] as const,
  over: 0.7,
  crackle: [0.25, 0.7] as const,
} as const;

export interface SledVoice {
  /** Hertz of the engine's note, its loudness 0..1 of the master, the low-pass over it and how deep the idle lopes. */
  note: number;
  gain: number;
  cutoff: number;
  lope: number;
  /** The whistle's note and loudness. */
  whistle: number;
  whistleGain: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : Number.isFinite(v) ? v : 0);

/** What the engine sounds like at `rev` (speed as a share of top speed) with the throttle at `throttle` and `boost` in the turbo. */
export function sledVoice(rev: number, throttle: number, boost: number): SledVoice {
  const S = SLED_SOUND;
  const r = clamp01(rev);
  const t = clamp01(throttle);
  const b = clamp01(boost);
  // Revs follow the speed, but an open throttle at a standstill still revs it.
  const turn = Math.max(r, t * 0.22);
  const note = (S.idle + (S.top - S.idle) * turn ** 0.85) * (1 + S.load * t);
  const full = S.quiet + (S.loud - S.quiet) * turn;
  return {
    note,
    gain: full * (S.coast + (1 - S.coast) * t),
    cutoff: S.dark + (S.bright - S.dark) * Math.max(t * (0.35 + 0.65 * turn), turn * 0.25),
    lope: S.lopeDepth * (1 - clamp01(turn * 3)),
    whistle: S.whistle[0] + (S.whistle[1] - S.whistle[0]) * b,
    whistleGain: S.whistleGain * b * b,
  };
}

/** Boost after `dt` seconds: it builds with throttle and revs together and bleeds off fast when either goes. */
export function stepBoost(boost: number, rev: number, throttle: number, dt: number): number {
  const want = clamp01(throttle) * clamp01(rev * 1.6);
  const rate = want > boost ? SLED_SOUND.spool : SLED_SOUND.bleed;
  return boost + (want - boost) * (1 - Math.exp(-Math.max(0, dt) * rate));
}

export interface Backfire {
  /** Seconds after the lift, and how hard, 0..1. */
  at: number;
  hard: number;
}

/**
 * The throttle has just gone from `was` to `now` at `rev`: the bangs that follow, none unless it was let right off
 * with revs on. More and harder the faster it was going. `roll` is a run of chance, 0..1 each call.
 */
export function backfires(was: number, now: number, rev: number, roll: () => number): Backfire[] {
  const S = SLED_SOUND;
  if (was < S.open || now > S.shut || rev < S.rev) return [];
  const heat = clamp01((rev - S.rev) / (1 - S.rev));
  const n = Math.round(S.bangs[0] + (S.bangs[1] - S.bangs[0]) * heat * (0.6 + 0.4 * roll()));
  const out: Backfire[] = [];
  let at = 0.05 + roll() * 0.06;
  for (let i = 0; i < n; i++) {
    out.push({ at, hard: clamp01(0.55 + 0.45 * heat - i * 0.08 + (roll() - 0.5) * 0.2) });
    at += (S.over / n) * (0.5 + roll());
  }
  return out;
}

/** Seconds until the next crackle while it coasts with the throttle shut at `rev`; Infinity when it is too slow to. */
export function nextCrackle(rev: number, throttle: number, roll: () => number): number {
  const S = SLED_SOUND;
  if (throttle > S.shut || rev < S.rev) return Infinity;
  return S.crackle[0] + (S.crackle[1] - S.crackle[0]) * roll();
}
