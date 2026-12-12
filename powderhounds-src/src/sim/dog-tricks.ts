// Moxie's tricks in the air: what her jump button does once she has left the snow. Like the riders' (tricks.ts),
// a trick is a short show on top of a flight that is already hers: nothing here moves her, and nothing here can
// hurt her. One not finished when the snow comes up is simply not counted; she lands on her feet either way.
//
// Pure numbers: no Phaser, no DOM.

export type DogTrickId = 'superdog' | 'helicopter' | 'backflip' | 'roll';

export interface DogTrickDef {
  id: DogTrickId;
  name: string;
  /** Seconds from start to finish. */
  time: number;
  points: number;
}

export const DOG_TRICKS: Record<DogTrickId, DogTrickDef> = {
  // All four legs thrown out straight, nose to tail in a line.
  superdog: { id: 'superdog', name: 'Superdog', time: 0.26, points: 60 },
  // A full turn flat, nose round to where it started.
  helicopter: { id: 'helicopter', name: 'Helicopter 360', time: 0.36, points: 120 },
  // Nose over tail, backwards.
  backflip: { id: 'backflip', name: 'Backflip', time: 0.42, points: 180 },
  // A full roll about her own spine.
  roll: { id: 'roll', name: 'Barrel Roll', time: 0.38, points: 150 },
};

export interface DogTrick {
  id: DogTrickId;
  /** Seconds in. */
  t: number;
  /** Which way a turn or a roll goes. */
  dir: -1 | 1;
}

/** How far through, 0..1. */
export function dogTrickProgress(trick: DogTrick): number {
  return Math.min(1, Math.max(0, trick.t / DOG_TRICKS[trick.id].time));
}

/**
 * Which trick her jump button asks for in the air, by the stick against the way she is facing: let go or pushed on
 * ahead, the Superdog; to either side, a Helicopter that way; pulled back, a Backflip. Her other button in the air
 * (`other`: B, or Q on the keys) is the Barrel Roll, rolled to the side the stick is on.
 */
export function pickDogTrick(stick: { x: number; y: number }, facing: { x: number; y: number }, other = false): { id: DogTrickId; dir: -1 | 1 } {
  const m = Math.hypot(stick.x, stick.y);
  const along = m > 0 ? (stick.x * facing.x + stick.y * facing.y) / m : 0;
  // On the map y runs down the screen: with the cross this way round, positive is to her right.
  const across = m > 0 ? (facing.x * stick.y - facing.y * stick.x) / m : 0;
  const dir = across < 0 ? -1 : 1;
  if (other) return { id: 'roll', dir };
  if (m < 0.45) return { id: 'superdog', dir: 1 };
  if (Math.abs(across) > Math.abs(along)) return { id: 'helicopter', dir };
  return { id: along < 0 ? 'backflip' : 'superdog', dir: 1 };
}

/** Seconds of air left from `height` up with `vertical` speed, under `gravity`. */
export function dogAirLeft(height: number, vertical: number, gravity: number): number {
  return (vertical + Math.sqrt(Math.max(0, vertical * vertical + 2 * gravity * Math.max(0, height)))) / gravity;
}

/** The trick that fits `left` seconds of air: the one asked for, else the Superdog, else none. */
export function dogTrickThatFits(want: { id: DogTrickId; dir: -1 | 1 }, left: number): { id: DogTrickId; dir: -1 | 1 } | null {
  if (DOG_TRICKS[want.id].time + 0.03 <= left) return want;
  return DOG_TRICKS.superdog.time + 0.03 <= left ? { id: 'superdog', dir: 1 } : null;
}

/**
 * The upward speed a hop on the spot needs for `time` more seconds of air from `height`: the kick she gives to get
 * a trick round. Never less than she already has, and capped, so a trick hop is a bigger hop and no more.
 */
export function dogTrickKick(height: number, vertical: number, gravity: number, time: number, cap = 34): number {
  const need = (gravity * time) / 2 - height / time;
  return Math.max(vertical, Math.min(cap, need));
}
