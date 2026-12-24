// Moxie's cliff guard. While she follows on her own and the Lead rides, she reads the Lead's line: the way the
// turns have been carrying them, not the way the skis point this instant. If it runs over the lip of a lethal cliff
// she barks it, and if she can be there first she runs to stand across it on the safe side of the lip, where riding
// into her the Lead checks hard. The rules for when she does it, and what the check does, are heli-drop's; this is
// the reading of the line and where she would stand.

import { add, dist, length, scale, sub } from './geometry';
import type { Vec } from './geometry';
import { readCliff, wentOver, type LethalCliff } from './wild-hazards';

export const CLIFF_GUARD = {
  /** How far ahead she reads the Lead's line, in seconds, and the step she reads it in. */
  look: 4.5,
  step: 0.2,
  /** Slower than this the Lead is not heading anywhere. */
  least: 14,
  /** Seconds for the line to come round to a new heading: through a run of turns it is the way the Lead is going. */
  drift: 0.7,
  /** She stands this far on the safe side of the lip, square to it. */
  stand: 44,
  /** And plants once she is this close to where she means to stand. */
  planted: 14,
  /** She keeps to where she stands unless the line moves this far along the lip. */
  shift: 40,
  /** The Lead checks on coming this close to her planted. */
  check: 24,
  /** Within `reach` of her, no further from the lip than she stands plus `check`, skis pointed at it (`facing`, the
   *  share of the heading toward the lip): the Lead is held to `slowTo`. */
  reach: 48,
  facing: 0.15,
  slowTo: 6,
  /** The check is a hockey stop once at a cliff: at the same one again inside this many seconds, only the crawl. */
  again: 30,
  /** Seconds between barks. */
  bark: 1.1,
  /** The line clear of the lip this long, and she stands down. */
  clear: 1.4,
  /** She goes to cut the Lead off only if she can be there this many seconds sooner. */
  margin: 0.25,
} as const;

export interface CliffThreat {
  cliff: LethalCliff;
  /** Where the line goes over the lip, and in how many seconds at the Lead's speed. */
  lip: Vec;
  seconds: number;
  /** Where she would stand across the line, and how far along it from the Lead that is. */
  stand: Vec;
  along: number;
}

/** The Lead's line, eased toward the way the skis point at the Lead's speed: a velocity, in units a second. */
export function driftLine(drift: Vec | null, heading: number, speed: number, dt: number): Vec {
  const want = { x: Math.cos(heading) * speed, y: Math.sin(heading) * speed };
  if (!drift) return want;
  const k = 1 - Math.exp(-Math.max(0, dt) / CLIFF_GUARD.drift);
  return { x: drift.x + (want.x - drift.x) * k, y: drift.y + (want.y - drift.y) * k };
}

/**
 * Whether the line from `pos` at `velocity` goes over the lip of a lethal cliff within the look-ahead: where, how
 * soon, and where she would stand across it, on his line, `CLIFF_GUARD.stand` short of the lip measured square to it
 * (never behind the Lead). Null when it does not.
 */
export function lineOverCliff(pos: Vec, velocity: Vec): CliffThreat | null {
  const speed = length(velocity);
  if (speed < CLIFF_GUARD.least) return null;
  const dir = scale(velocity, 1 / speed);
  let prev = pos;
  for (let t = CLIFF_GUARD.step; t <= CLIFF_GUARD.look + 1e-6; t += CLIFF_GUARD.step) {
    const at = add(pos, scale(velocity, t));
    const cliff = wentOver(prev, at);
    if (cliff) {
      const a = readCliff(cliff, prev);
      const b = readCliff(cliff, at);
      const f = a && b && b.beyond > a.beyond ? Math.min(1, Math.max(0, -a.beyond / (b.beyond - a.beyond))) : 1;
      const lip = add(prev, scale(sub(at, prev), f));
      const toLip = dist(pos, lip);
      // Coming at the lip on a slant, the same gap square to it is further back along his line.
      const square = Math.max(0.35, dir.x * cliff.toward.x + dir.y * cliff.toward.y);
      const back = Math.min(toLip, CLIFF_GUARD.stand / square);
      return { cliff, lip, seconds: toLip / speed, stand: sub(lip, scale(dir, back)), along: toLip - back };
    }
    prev = at;
  }
  return null;
}

/** Whether she can be where she would stand before the Lead is, at her speed. */
export function canCutOff(threat: CliffThreat, from: Vec, herSpeed: number, hisSpeed: number): boolean {
  const hers = dist(from, threat.stand) / Math.max(1, herSpeed);
  const his = threat.along / Math.max(1, hisSpeed);
  return hers + CLIFF_GUARD.margin < his;
}
