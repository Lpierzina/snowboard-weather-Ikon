import { LIFT_ROPE, liftProfile } from '../../sim/lift-profile';
import type { Heightfield } from './heightfield';

export const CABLE_OFFSET = LIFT_ROPE.offset;
export const TERMINAL_HEAD = LIFT_ROPE.terminalHead;
/** The shortest tower: every one of them stands at least this far over the snow. */
export const TOWER_HEAD = Math.min(...LIFT_ROPE.towerHeads);

/** The rules' own section of the lift, standing on the height grid the views draw: one rope for both. */
export function liftModel(field: Heightfield) {
  const { supports, cable } = liftProfile((x, y) => field.sample(x, y));
  return { supports, cable };
}
