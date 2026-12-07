// The Lead answering Moxie while Moxie is the one being played: when she is holding a point worth walking to, and
// whether there is a safe way to walk there.
//
// Everything in this file works from what every view already shows: where Moxie is standing, what her own scent
// meter reads, and the ground between the Lead and her. Nothing here is handed a search target, a person's id or a
// place under the snow, so there is nothing hidden it could take the Lead to.

import type { LeadResponseBasis, LeadResponseBlock, LeadResponsePhase } from './control';
import { LEAD_RESPONSE } from './control';
import type { Vec } from './geometry';
import { add, dist, length, lerp, normalize, scale, sub } from './geometry';
import { OBSTACLE, inWall, moveThrough, wayAround } from './obstacles';
import { PLAY_BOUNDS, walkable } from './resort';

/** Somewhere Moxie stood still on strong scent: her own position and her own reading, and when. */
export interface MoxiePoint {
  at: Vec;
  strength: number;
  since: number;
}

/** What the Lead is walking to, and how near to it they stop. */
export interface LeadTarget {
  basis: LeadResponseBasis;
  at: Vec;
  range: number;
  confidence: number | null;
}

/**
 * Turns Moxie's scent meter into a place for the Lead to go. Scent at or above the strength her scent cue fires at
 * counts once she has stood on it for a moment: running through it does not. The place is where she was standing,
 * and it stays put while she works the ground around it, so the Lead is not pulled about by every step she takes.
 * A surface trace is not told apart from anything else: it counts when it reads strongly enough, as it reads.
 */
export class PointTracker {
  private held = 0;
  private point: MoxiePoint | null = null;

  get current(): MoxiePoint | null {
    return this.point;
  }

  note(pos: Vec, strength: number, standing: boolean, now: number, dt: number): void {
    if (strength < LEAD_RESPONSE.clue || !standing) {
      this.held = 0;
      return;
    }
    this.held += dt;
    if (this.held < LEAD_RESPONSE.hold) return;
    const point = this.point;
    if (!point || (now - point.since >= LEAD_RESPONSE.retargetAfter && dist(pos, point.at) > LEAD_RESPONSE.reanchor)) {
      this.point = { at: { ...pos }, strength, since: now };
    } else if (strength > point.strength) point.strength = strength;
  }

  clear(): void {
    this.held = 0;
    this.point = null;
  }
}

/** Whether patrol crew may stand here right now: the closures and the gates, as the simulation that asks sees them. */
export type GroundOpen = (p: Vec) => boolean;

/** Why the Lead will not put a foot here on their own, or null: the edge of the map, rock or a cliff band, a closure. */
export function leadGroundBlock(p: Vec, open: GroundOpen): LeadResponseBlock | null {
  if (p.x < PLAY_BOUNDS.minX || p.x > PLAY_BOUNDS.maxX || p.y < PLAY_BOUNDS.minY || p.y > PLAY_BOUNDS.maxY) return 'bounds';
  if (!walkable(p) || inWall(p, OBSTACLE.rider)) return 'obstacle';
  return open(p) ? null : 'closure';
}

/** The walk is tried a stride at a time, looking this far ahead: the same look the Lead takes on the real one. */
export const LEAD_WALK = { stride: 6, look: 9, viaReach: 14 } as const;

/** Also check between endpoints so a short step cannot cut across the tip of a closure. */
export function leadSegmentBlock(from: Vec, to: Vec, open: GroundOpen): LeadResponseBlock | null {
  const steps = Math.max(1, Math.ceil(dist(from, to) / 3));
  for (let i = 1; i <= steps; i++) {
    const block = leadGroundBlock(lerp(from, to, i / steps), open);
    if (block) return block;
  }
  return null;
}

/** What is wrong with the ground a few metres on in the direction the Lead is about to walk, or null. */
export function lookBlock(pos: Vec, dir: Vec, open: GroundOpen): LeadResponseBlock | null {
  return leadSegmentBlock(pos, add(pos, scale(dir, LEAD_WALK.look)), open);
}

/**
 * Walk from `from` to within `range` of `goal` ahead of time, steering exactly as the Lead will: round the end of a
 * rib, to one side of a trunk, sliding past what is brushed. Returns why it cannot be done, or null when it can.
 * Every place stepped on and every place looked at has to be on the map, off rock and open to crew.
 */
export function scoutLeg(from: Vec, goal: Vec, range: number, open: GroundOpen): LeadResponseBlock | null {
  let pos = from;
  let stuck = 0;
  const limit = Math.ceil(dist(from, goal) / LEAD_WALK.stride) * 3 + 30;
  for (let i = 0; i < limit; i++) {
    const gap = dist(pos, goal);
    if (gap <= range) return null;
    const dir = normalize(sub(wayAround(pos, goal), pos));
    if (length(dir) < 0.01) return 'no-progress';
    const ahead = lookBlock(pos, dir, open);
    if (ahead) return ahead;
    const next = moveThrough(pos, add(pos, scale(dir, Math.min(LEAD_WALK.stride, gap))), OBSTACLE.rider, false).pos;
    const landed = leadSegmentBlock(pos, next, open);
    if (landed) return landed;
    stuck = dist(next, pos) < 0.5 ? stuck + 1 : 0;
    if (stuck >= 3) return 'no-progress';
    pos = next;
  }
  return 'no-progress';
}

/**
 * A safe way on foot: straight there if that walks, or by one turn to either side when it does not. `via` is the
 * turn to walk to first, null when the way is direct. With no way found, `block` is what stopped the direct one.
 */
export function planLeadRoute(from: Vec, goal: Vec, range: number, open: GroundOpen): { via: Vec | null; block: null } | { via: null; block: LeadResponseBlock } {
  const direct = scoutLeg(from, goal, range, open);
  if (!direct) return { via: null, block: null };
  const span = dist(from, goal);
  if (span > 40) {
    const along = scale(sub(goal, from), 1 / span);
    const side = { x: -along.y, y: along.x };
    for (const off of [90, 180, 300]) {
      for (const t of [0.5, 0.25, 0.75]) {
        for (const sign of [1, -1]) {
          const via = add(lerp(from, goal, t), scale(side, off * sign));
          if (leadGroundBlock(via, open)) continue;
          if (!scoutLeg(from, via, LEAD_WALK.viaReach - 2, open) && !scoutLeg(via, goal, range, open)) return { via, block: null };
        }
      }
    }
  }
  return { via: null, block: direct };
}

const WHY: Record<LeadResponseBlock, string> = {
  closure: 'closed terrain is in the way',
  bounds: 'it is past the edge of the patrol area',
  obstacle: 'rock is in the way',
  'no-progress': 'the Lead cannot get through on foot',
  transport: 'the Lead is not on foot',
  patient: 'the Lead is with a patient',
};

/**
 * The Lead's line for where the response has got to. A marked alert keeps the words it has always had. What the
 * player has to do themselves is always asked for the same way, so an input layer can offer the switch.
 */
export function leadResponseWords(basis: LeadResponseBasis, phase: LeadResponsePhase, block: LeadResponseBlock | null): string {
  if (phase === 'preparing') return 'Approach checked. Preparing to respond on foot.';
  if (basis === 'alert') {
    if (phase === 'staged') return 'At the response point. Switch to Lead to check the find and decide what to do.';
    if (phase === 'approaching') return 'I see Moxie’s alert. Approaching to check it.';
    return block === 'transport' ? 'The Lead is not on foot. Switch to Lead to get to the find.' : 'The approach is blocked. Switch to Lead to choose a safe way to the find.';
  }
  if (phase === 'staged') return 'Staged by Moxie’s point, ready to check whatever she marks.';
  if (phase === 'approaching') return 'Moxie is holding a point on scent. Moving up to stage near it.';
  return `No safe way to Moxie’s point: ${WHY[block ?? 'no-progress']}. Switch to Lead to choose the approach.`;
}
