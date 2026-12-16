// What the Night Avalanche sounds like, as numbers: a car horn under the snow, a phone ringing in a buried car,
// fists on a roof, the trestle's planks under the sled and the crack when they are not there, the river in its
// gorge, and the engine coming back off the tunnel's walls. Pure: audio.ts turns these into oscillators and
// filtered noise, and the tests read them here.

/**
 * A car's horn is two horns sounded together, a low one and a high one about a major third apart: that pair is
 * what makes it a car and not a whistle. `saw` and `square` are how much of each wave is in a note. Somebody
 * leaning on it for help: two shorter blasts and a long one. `muffle` is the low-pass the snow over the car is.
 */
export const CAR_HORN = {
  notes: [404, 508],
  saw: 0.6,
  square: 0.4,
  blasts: [{ at: 0, long: 0.42 }, { at: 0.6, long: 0.42 }, { at: 1.2, long: 0.95 }],
  attack: 0.018,
  release: 0.07,
  gain: 0.2,
  muffle: 1250,
  /** Dug out, with the door open, the snow is not in the way any more. */
  open: 3600,
} as const;

/**
 * A phone ringing in somebody's pocket: a bright three-note figure run twice to a ring, two rings, the way a
 * handset rings and stops. Through the snow and a car's glass it has lost its top.
 */
export const CAR_PHONE = {
  notes: [1318.5, 1568, 2093],
  note: 0.085,
  runs: 2,
  rings: [0, 1.15],
  gain: 0.12,
  muffle: 2600,
} as const;

/** When each note of the phone's ring starts, and its pitch: both rings. */
export function phoneNotes(): { at: number; freq: number }[] {
  const out: { at: number; freq: number }[] = [];
  for (const ring of CAR_PHONE.rings) {
    for (let run = 0; run < CAR_PHONE.runs; run++) {
      CAR_PHONE.notes.forEach((freq, i) => out.push({ at: ring + (run * CAR_PHONE.notes.length + i) * CAR_PHONE.note * 1.15, freq }));
    }
  }
  return out;
}

/** Fists and boots on the inside of a roof: a dull low thump each, three and then two. */
export const ROOF_BANG = { at: [0.55, 0.78, 1.01, 1.5, 1.73], from: 128, to: 54, long: 0.11, gain: 0.2, rattle: 620 } as const;

/** A hazard-light relay: a click as the lamps come on and a lower one as they go off. */
export const HAZARD_TICK = { on: 2100, off: 1500, long: 0.014, gain: 0.05, earshot: 240 } as const;

/**
 * The trestle's deck under the track: one knock for each plank the sled crosses, never more than `most` a second
 * however fast it is going. `pitch` is the range a plank's note is drawn from, by which plank it is.
 */
export const PLANKS = { every: 17, most: 16, pitch: [150, 250], long: 0.045, gain: 0.16 } as const;

/** How many planks the sled crossed between two places along the trestle. */
export function planksCrossed(from: number, to: number): number {
  return Math.abs(Math.floor(to / PLANKS.every) - Math.floor(from / PLANKS.every));
}

/** The note of the plank at a place along the trestle: the same plank always knocks the same. */
export function plankNote(t: number): number {
  const i = Math.floor(t / PLANKS.every);
  const k = (((i * 7919) % 13) + 13) % 13 / 12;
  return PLANKS.pitch[0] + (PLANKS.pitch[1] - PLANKS.pitch[0]) * k;
}

/** Through the trestle: timber letting go, and the river a moment later. */
export const PLUNGE = { crack: { from: 3400, to: 600, long: 0.1, gain: 0.5 }, thump: { from: 300, to: 60, long: 0.16, gain: 0.3 }, splash: { at: 0.42, from: 2200, to: 380, long: 0.8, gain: 0.34 } } as const;

/**
 * The river, by how far whoever is played is from its middle: all of it on the bank, most of it from the road
 * above, gone a few hundred units into the timber. 0..1.
 */
export const RIVER_SOUND = { near: 70, far: 760, gain: 0.085, roar: 420, hiss: 1700 } as const;
export function riverLevel(gap: number): number {
  if (!Number.isFinite(gap)) return 0;
  const k = Math.max(0, Math.min(1, (RIVER_SOUND.far - gap) / (RIVER_SOUND.far - RIVER_SOUND.near)));
  return k * k;
}

/**
 * The engine under the tunnel's roof, `under` 0..1 of the way in: how much of it comes back off the rock, how
 * long after, and how much of each return comes back again. And the river is shut out.
 */
export const TUNNEL_SOUND = { delay: 0.092, feedback: 0.5, wet: 0.7, tone: 1500, river: 0.15 } as const;
export function tunnelEcho(under: number): { wet: number; river: number } {
  const k = Math.max(0, Math.min(1, under));
  return { wet: TUNNEL_SOUND.wet * k, river: 1 - (1 - TUNNEL_SOUND.river) * k };
}
