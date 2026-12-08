// The Stormline Chair in section: how high its haul rope hangs over the snow at every point up the lift line. The
// terminals and the towers stand where resort.ts has them, and nothing here moves them. The built mountain strings
// its rope and hangs its chairs from this profile, and the snowcat's rules read the same one, so the rope a machine
// is drawn passing under is the rope its road was measured against.
//
// Pure numbers: no Phaser, no DOM, no WebGL.

import type { Vec } from './geometry';
import { LIFT, LIFT_TOWERS } from './resort';

/** World units. Heights are above the snow at the foot of whatever carries the rope. */
export const LIFT_ROPE = {
  /** The rope going up and the rope coming back run this far either side of the lift line. */
  offset: 23,
  /** At a terminal the rope is at boarding height: a chair's seat is level with the snow. */
  terminalHead: 63,
  /**
   * At each tower, from the bottom up. Towers One to Four are tall enough that a loaded chair clears the roof of the
   * snowcat where its roads pass under the line: Homeward's arm to the Base Lodge below Tower One, Cache Road at
   * Tower Three (under the span from Tower Two) and the High Traverse at Tower Four. Tower One is the tallest
   * because the rope has to be that high so soon after it leaves the base terminal, and Tower Four is a little
   * taller than its neighbours so that Tower Five can stay as it was: no road of the machine's passes under the
   * rope above the High Traverse, and it comes down to the summit terminal at boarding height.
   * `tests/snowcat-clearance.spec.ts` holds every one of those crossings to it.
   */
  towerHeads: [284, 200, 200, 234, 77],
  /** The most a span sags at its middle, and the least the rope keeps above the snow under it. */
  sag: 13,
  ground: 16,
  /** What hangs under the rope: an empty chair, and a chair with riders on it and their skis under them. */
  chair: 50,
  carrier: 70,
} as const;

export type GroundAt = (x: number, y: number) => number;

export interface LiftSupport extends Vec {
  /** The snow at its foot, and how far above that it carries the rope. */
  h: number;
  head: number;
}

export interface LiftSpan {
  a: LiftSupport;
  b: LiftSupport;
  sag: number;
}

export interface LiftProfile {
  /** The base terminal, the towers from the bottom up, and the summit terminal. */
  supports: LiftSupport[];
  spans: LiftSpan[];
  /** A rope at a height up the lift line: `side` -1 is the rope going up, 1 the one coming back. Map x, map y, height. */
  cable(y: number, side: number): [number, number, number];
}

const SUPPORTS: readonly Vec[] = [LIFT.base, ...LIFT_TOWERS.map((tower) => tower.pos), LIFT.top];

/** Feet stay on the lift line resort.ts draws. The rope and the chairs both sample the same spans. */
export function liftProfile(ground: GroundAt, towerHeads: readonly number[] = LIFT_ROPE.towerHeads): LiftProfile {
  const supports: LiftSupport[] = SUPPORTS.map((pos, i) => ({
    ...pos,
    h: ground(pos.x, pos.y),
    head: i === 0 || i === SUPPORTS.length - 1 ? LIFT_ROPE.terminalHead : towerHeads[i - 1],
  }));
  const spans: LiftSpan[] = supports.slice(1).map((b, i) => {
    const a = supports[i];
    // Keep a small clearance from any convex terrain along the chord. The terminal and
    // tower geometry use these same support heights; sag never reroutes the lift.
    let sag: number = LIFT_ROPE.sag;
    for (let k = 1; k < 16; k++) {
      const t = k / 16;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const chord = (a.h + a.head) * (1 - t) + (b.h + b.head) * t;
      for (const side of [-1, 1]) sag = Math.min(sag, (chord - ground(x + side * LIFT_ROPE.offset, y) - LIFT_ROPE.ground) / (4 * t * (1 - t)));
    }
    return { a, b, sag: Math.max(0, sag) };
  });
  const cable = (y: number, side: number): [number, number, number] => {
    const span = spans.find(({ b }) => y >= b.y) ?? spans[spans.length - 1];
    const { a, b, sag } = span;
    const t = Math.max(0, Math.min(1, (a.y - y) / (a.y - b.y)));
    return [
      a.x + (b.x - a.x) * t + side * LIFT_ROPE.offset,
      a.y + (b.y - a.y) * t,
      (a.h + a.head) * (1 - t) + (b.h + b.head) * t - sag * 4 * t * (1 - t),
    ];
  };
  return { supports, spans, cable };
}
