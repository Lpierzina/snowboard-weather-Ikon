// Moxie acting: the small things a working dog does between her strides, picked from what is going on round her and
// eased in and out so she moves like a body and not a dial. Low and creeping on a squirrel that has not seen her; nose
// up into the wind when there is nothing on the snow; head cocked and ears up to a sound; digging a different way at
// each hole and every few seconds at the same one; and the whole of her shaken off once everyone is out of the snow,
// or when she stops after coming up out of the powder. The rules do not change: this is how she is drawn, in the
// follow camera's solid figure (chase/dog.ts) and on the field view (dog-art.ts) alike.
// Pure numbers: no Phaser, no DOM, no WebGL.

import type { DogGait } from '../../sim/control';
import type { Vec } from '../../sim/geometry';
import type { DogPose as DrawnPose } from './dog-art';

/** How she digs: both forepaws in turn, both together, from the side of the hole, or shoving in with her nose. */
export type DigStyle = 'paws' | 'both' | 'side' | 'nose';
export const DIG_STYLES: readonly DigStyle[] = ['paws', 'both', 'side', 'nose'];

export const ACTING = {
  /** A squirrel she is creeping up on: nearer than this, in front of her, and she slower than `creep`. */
  stalk: { near: 170, cone: 0.95, creep: 58 },
  /** Standing with her nose up into the wind, once she has stood this long with nothing to go on. */
  wind: { after: 0.7 },
  /** Her head tipped to a sound, and over to the other side every `flip` seconds while she listens. */
  listen: { below: 42, flip: 1.7, cock: 0.36 },
  /** At one hole she changes how she is digging every `every` seconds. */
  dig: { every: 3.1 },
  /** The shake-off: how long, how often (a dog's is about four and a half times a second), and how far she twists. */
  shake: { seconds: 1.45, hz: 4.6, twist: 0.62, wait: 8, still: 22 },
  /** The prevailing wind on the mountains: from the north-west, the map angle it comes from. */
  windFrom: Math.atan2(-1, -1),
  /** How much of a turn her head leads her body by, and the most it turns to look at anything. */
  lead: 0.11,
  turn: 0.95,
} as const;

export interface ActInput {
  time: number;
  dt: number;
  reduced: boolean;
  gait: DogGait;
  speed: number;
  /** Which way she faces, as a map angle. */
  heading: number;
  at: Vec;
  /** The squirrel nearest her still on the snow, and whether it has seen her and is running. */
  quarry: { pos: Vec; alarmed: boolean } | null;
  /** A sound she has heard, the way it lies on the map (a unit), or none. */
  heard: Vec | null;
  /** A search or a hunt is on: her nose has work to do. */
  working: boolean;
  /** The hole she is digging at, by any number that tells one hole from another. */
  hole: number | null;
  /** Everyone who was under the snow is out of it: the job is done. */
  allOut: boolean;
  /** Under the powder in a dive this frame. */
  under: boolean;
  /** The way the wind comes from, as a map angle. Left out, the prevailing wind. */
  windFrom?: number;
}

export interface DogAct {
  /** 0..1: down low on her elbows and hocks, creeping. */
  crouch: number;
  /** 0..1: head up, nose up into the wind. */
  wind: number;
  /** 0..1: head cocked to a sound; `cock` is which way and how far, radians (positive tips the top of her head left). */
  listen: number;
  cock: number;
  /** Her head turned from her body, radians, positive to her left (as her ears are, see `earTurn`). */
  look: number;
  /** Through the shake-off, 0..1, or null when she is not shaking. */
  shake: number | null;
  /** How she is digging, and to which side of the hole she has come round. */
  dig: { style: DigStyle; side: number };
  /** The pose the field view draws, where one of these is showing; null for her gait's own. */
  drawn: DrawnPose | null;
  /** The snow comes off her: this frame, in the middle of a shake-off. */
  fling: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** A number from 0 to 1 that only changes when its inputs do. */
const hash = (a: number, b: number): number => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
/** The turn of something lying `toward` on the map from the way she faces: positive to her left, as `earTurn` has it. */
const turnTo = (toward: Vec, heading: number): number => {
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  return -Math.atan2(fx * toward.y - fy * toward.x, fx * toward.x + fy * toward.y);
};

/** How she digs at `hole` at `time`: a new way every few seconds, and a different one at the next hole. */
export function digStyle(hole: number | null, time: number): { style: DigStyle; side: number } {
  const bout = Math.floor(time / ACTING.dig.every);
  const key = (hole ?? 0) + 1;
  const style = DIG_STYLES[Math.floor(hash(key, bout) * DIG_STYLES.length) % DIG_STYLES.length];
  return { style, side: hash(bout, key * 3.7) < 0.5 ? -1 : 1 };
}

/** The pose of the field view for what is showing: the strongest of them, or none. */
export function drawnAct(act: Omit<DogAct, 'drawn' | 'fling'>, gait: DogGait, moving: boolean): DrawnPose | null {
  if (act.shake !== null) return 'shake';
  if (gait === 'dig') return act.dig.style === 'paws' ? 'dig' : act.dig.style === 'both' ? 'dig-both' : act.dig.style === 'side' ? 'dig-side' : 'dig-nose';
  if (act.crouch > 0.5) return moving ? 'stalk' : 'crouch';
  if (act.listen > 0.5) return 'listen';
  if (act.wind > 0.5) return 'wind';
  return null;
}

/** Moxie's acting, frame to frame. */
export class DogActing {
  private crouch = 0;
  private wind = 0;
  private listen = 0;
  private cock = 0;
  private look = 0;
  private lookV = 0;
  private stood = 0;
  private lastHeading: number | null = null;
  private turnRate = 0;
  private wasOut = false;
  private wasUnder = false;
  /** A shake-off wanted, to start once she stands still, until this time; and one under way, from when. */
  private shakeDue = -1;
  private shakeFrom = -1;
  private flung = 0;

  reset(): void {
    this.crouch = this.wind = this.listen = this.cock = this.look = this.lookV = this.stood = this.turnRate = 0;
    this.lastHeading = null;
    this.shakeDue = this.shakeFrom = -1;
    this.flung = 0;
  }

  step(input: ActInput): DogAct {
    const A = ACTING;
    const dt = clamp(input.dt, 0, 0.1);
    const t = input.time;
    const ease = (rate: number): number => (input.reduced ? 1 : 1 - Math.exp(-dt * rate));
    const moving = input.speed > 2;
    const digging = input.gait === 'dig';
    const busy = digging || input.gait === 'bark' || input.gait === 'jump' || input.gait === 'sit' || input.gait === 'down' || input.gait === 'sleep';
    this.stood = moving || busy ? 0 : this.stood + dt;
    // How fast she is turning: her head leads her body round.
    if (this.lastHeading !== null && dt > 0) this.turnRate += (wrap(input.heading - this.lastHeading) / dt - this.turnRate) * (1 - Math.exp(-dt * 10));
    this.lastHeading = input.heading;

    // Creeping on a squirrel that has not seen her: down low, in front of her, while she is slow.
    let stalk = 0;
    let lookAt: number | null = null;
    if (input.quarry) {
      const dx = input.quarry.pos.x - input.at.x;
      const dy = input.quarry.pos.y - input.at.y;
      const far = Math.hypot(dx, dy);
      const toward = far > 1 ? turnTo({ x: dx / far, y: dy / far }, input.heading) : 0;
      if (far < 320) lookAt = toward;
      if (!input.quarry.alarmed && far < A.stalk.near && Math.abs(toward) < A.stalk.cone && input.speed < A.stalk.creep && !busy && !input.under) stalk = 1;
    }
    this.crouch += (stalk - this.crouch) * ease(stalk > this.crouch ? 5 : 3.5);

    // A sound: she stops on it and listens, head over to one side and then the other.
    const hears = !!input.heard && input.speed < A.listen.below && !busy && stalk === 0;
    this.listen += ((hears ? 1 : 0) - this.listen) * ease(hears ? 6 : 3);
    const side = Math.floor(t / A.listen.flip) % 2 === 0 ? 1 : -1;
    this.cock += (side * A.listen.cock - this.cock) * ease(4);
    if (input.heard && lookAt === null) lookAt = turnTo(input.heard, input.heading) * 0.7;

    // Nothing on the snow and nothing to hear: nose up into the wind and read the air.
    const airScent = input.working && this.stood > A.wind.after && !input.heard && stalk === 0;
    this.wind += ((airScent ? 1 : 0) - this.wind) * ease(airScent ? 2.6 : 4);
    if (airScent && lookAt === null) lookAt = turnTo({ x: Math.cos(input.windFrom ?? A.windFrom), y: Math.sin(input.windFrom ?? A.windFrom) }, input.heading) * 0.8;

    // Her head: to whatever she is on, and leading her round a turn. Not while she digs: it is down the hole.
    const want = digging ? 0 : clamp((lookAt ?? 0) + clamp(-this.turnRate * A.lead, -0.35, 0.35), -A.turn, A.turn);
    if (input.reduced) {
      this.look = want;
      this.lookV = 0;
    } else {
      // A spring with no bounce: the head starts round gently and settles without overshooting.
      const rate = 7;
      const d = this.look - want;
      const e = Math.exp(-rate * dt);
      const k = (this.lookV + rate * d) * dt;
      this.look = want + (d + k) * e;
      this.lookV = (this.lookV - rate * k) * e;
    }

    // The shake-off: when the last of them is out of the snow, and when she stops after coming up out of the powder.
    if (input.allOut && !this.wasOut) this.shakeDue = t + A.shake.wait;
    if (!input.under && this.wasUnder) this.shakeDue = Math.max(this.shakeDue, t + 1.6);
    this.wasOut = input.allOut;
    this.wasUnder = input.under;
    let fling = false;
    if (this.shakeFrom < 0 && this.shakeDue >= t && input.speed < A.shake.still && !digging && !input.under && input.gait !== 'jump') {
      this.shakeFrom = t;
      this.shakeDue = -1;
      this.flung = 0;
    }
    if (this.shakeDue >= 0 && this.shakeDue < t) this.shakeDue = -1;
    let shake: number | null = null;
    if (this.shakeFrom >= 0) {
      const k = (t - this.shakeFrom) / A.shake.seconds;
      if (k >= 1 || k < 0 || moving && input.speed > A.shake.still * 2) this.shakeFrom = -1;
      else {
        shake = k;
        // Snow comes off her three times: as it starts, at its height, and at the flick of her tail at the end.
        const beats = [0.12, 0.45, 0.8];
        if (this.flung < beats.length && k >= beats[this.flung]) {
          this.flung++;
          fling = true;
        }
      }
    }
    if (shake !== null) this.crouch = 0;

    const dig = digStyle(input.hole, t);
    const act = { crouch: this.crouch, wind: this.wind, listen: this.listen, cock: this.cock * this.listen, look: this.look, shake, dig };
    return { ...act, drawn: drawnAct(act, input.gait, moving), fling };
  }
}

/**
 * The twist of her coat along her, at `x` from her middle (nose forward), `k` through a shake-off and `time` seconds
 * in: a wave that starts at her head and runs down to the tip of her tail, building and dying away.
 */
export function shakeTwist(x: number, k: number, time: number, reduced: boolean): number {
  const swell = Math.sin(Math.PI * clamp(k, 0, 1));
  const lag = (16 - x) * 0.11;
  return Math.sin((time * ACTING.shake.hz) * Math.PI * 2 - lag) * ACTING.shake.twist * swell * (reduced ? 0.35 : 1);
}
