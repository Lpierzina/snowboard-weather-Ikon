import { LIFT, LIFT_TOWERS } from '../../sim/resort';
import type { Heightfield } from './heightfield';

const SUPPORTS = [LIFT.base, ...LIFT_TOWERS.map((tower) => tower.pos), LIFT.top];
export const CABLE_OFFSET = 23;
export const TERMINAL_HEAD = 63;
export const TOWER_HEAD = 77;

/** Feet remain on the existing lift line. Cables and chairs both sample the same spans. */
export function liftModel(field: Heightfield) {
  const supports = SUPPORTS.map((pos, i) => ({
    ...pos,
    h: field.sample(pos.x, pos.y),
    head: i === 0 || i === SUPPORTS.length - 1 ? TERMINAL_HEAD : TOWER_HEAD,
  }));
  const spans = supports.slice(1).map((b, i) => {
    const a = supports[i];
    // Keep a small clearance from any convex terrain along the chord. The terminal and
    // tower geometry use these same support heights; sag never reroutes the lift.
    let sag = 13;
    for (let k = 1; k < 16; k++) {
      const t = k / 16;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      const chord = (a.h + a.head) * (1 - t) + (b.h + b.head) * t;
      for (const side of [-1, 1]) sag = Math.min(sag, (chord - field.sample(x + side * CABLE_OFFSET, y) - 16) / (4 * t * (1 - t)));
    }
    return { a, b, sag: Math.max(0, sag) };
  });
  const cable = (y: number, side: number): [number, number, number] => {
    const span = spans.find(({ b }) => y >= b.y) ?? spans[spans.length - 1];
    const { a, b, sag } = span;
    const t = Math.max(0, Math.min(1, (a.y - y) / (a.y - b.y)));
    return [
      a.x + (b.x - a.x) * t + side * CABLE_OFFSET,
      a.y + (b.y - a.y) * t,
      (a.h + a.head) * (1 - t) + (b.h + b.head) * t - sag * 4 * t * (1 - t),
    ];
  };
  return { supports, cable };
}
