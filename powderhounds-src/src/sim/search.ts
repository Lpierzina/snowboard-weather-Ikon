// Search: Moxie's behaviour and the Echo Probe.
//
// Moxie narrows the search by what she visibly does. She works toward where
// scent pools on the surface and settles a few metres off the guest, so her
// alert is an area to check, never a pin. The Echo Probe is the only thing that
// confirms a location, and it only gives signal strength and whether the last
// step helped.

import type { Vec } from './geometry';
import { add, dist, normalize, scale, sub } from './geometry';
import type { IncidentTruth } from './dispatch';
import type { MoxieView, PlayerMode, ProbeBand, ProbeReading, SearchMarkerKind, SimEvent } from './types';

export const MOXIE = {
  sendCost: 34,
  minToSend: 30,
  recoverTo: 62,
  regenPerSecond: 3.2,
  /** She picks up scent within this distance of where it pools. */
  scentRadius: 90,
  /** She notices a surface clue within this distance. */
  clueRadius: 55,
  /** Radius of the area marked when she alerts. Always contains the guest. */
  alertRadius: 85,
  patternHalfWidth: 120,
  maxSendDistance: 650,
  speedHeel: 195,
  speedHeelVehicle: 345,
  speedRanging: 200,
  speedWorking: 135,
  speedReturning: 245,
} as const;

export const PROBE = {
  cooldown: 1.4,
  strike: 20,
  veryStrong: 45,
  strong: 90,
  fair: 140,
  faint: 190,
} as const;

export const DIG = {
  perStroke: 0.05,
  strokeCooldown: 0.22,
  reach: 46,
  tomasPerSecond: 0.06,
  moxiePerSecond: 0.025,
  helperRange: 130,
} as const;

/** Moxie's working memory. Kept out of the shared state because the views do not need it. */
export interface MoxieBrain {
  path: Vec[];
  pathIndex: number;
  trail: Vec[];
  timer: number;
  cluePhase: 'pause' | 'double-back' | 'work-in';
  backTarget: Vec | null;
  indicated: number[];
  barkTimer: number;
  digBeat: boolean;
}

export function newMoxieBrain(): MoxieBrain {
  return { path: [], pathIndex: 0, trail: [], timer: 0, cluePhase: 'pause', backTarget: null, indicated: [], barkTimer: 0, digBeat: false };
}

export interface MoxieContext {
  playerPos: Vec;
  playerFacing: Vec;
  playerMode: PlayerMode;
  catPos: Vec;
  /** Null until there is something to find, and again once the guest is out. */
  truth: IncidentTruth | null;
  emit: (event: SimEvent) => void;
  say: (text: string) => void;
  mark: (kind: SearchMarkerKind, center: Vec, radius: number, label: string) => void;
  onAlert: () => void;
  onInterest: () => void;
}

/** Zig-zag across the fall line around the spot the player picked. */
export function quarteringPattern(from: Vec, target: Vec): Vec[] {
  const w = MOXIE.patternHalfWidth;
  const rows = [-100, -58, -16, 26, 68, 110];
  const ordered = from.y <= target.y ? rows : [...rows].reverse();
  let side = from.x <= target.x ? -1 : 1;
  return ordered.map((dy) => {
    const p = { x: target.x + side * w, y: target.y + dy };
    side = -side;
    return p;
  });
}

function stepToward(m: MoxieView, target: Vec, speed: number, dt: number): boolean {
  const d = dist(m.pos, target);
  if (d < 0.5) return true;
  const stepLength = Math.min(d, speed * dt);
  m.facing = normalize(sub(target, m.pos));
  m.pos = add(m.pos, scale(m.facing, stepLength));
  m.moving = stepLength > 0.05;
  return d - stepLength < 0.5;
}

export function sendMoxie(m: MoxieView, brain: MoxieBrain, target: Vec): void {
  m.state = 'ranging';
  m.target = { ...target };
  m.stamina = Math.max(0, m.stamina - MOXIE.sendCost);
  m.sends++;
  m.cue = 'Ranging out, nose down';
  brain.path = quarteringPattern(m.pos, target);
  brain.pathIndex = 0;
  brain.trail = [{ ...m.pos }];
}

export function recallMoxie(m: MoxieView): void {
  m.state = 'returning';
  m.target = null;
  m.cue = 'Coming back to you';
}

export function stepMoxie(m: MoxieView, brain: MoxieBrain, ctx: MoxieContext, dt: number): void {
  m.moving = false;
  m.barkAge += dt;
  m.aboard = false;

  if (m.state !== 'ranging' && m.state !== 'clue') {
    m.stamina = Math.min(100, m.stamina + MOXIE.regenPerSecond * dt);
  }
  stepMoxieState(m, brain, ctx, dt);
  m.recoverIn = m.state === 'recovering' ? Math.max(0, (MOXIE.recoverTo - m.stamina) / MOXIE.regenPerSecond) : 0;
}

function stepMoxieState(m: MoxieView, brain: MoxieBrain, ctx: MoxieContext, dt: number): void {
  switch (m.state) {
    case 'heel':
    case 'recovering': {
      if (ctx.playerMode === 'snowcat') {
        m.pos = { ...ctx.catPos };
        m.aboard = true;
      } else {
        const side = { x: -ctx.playerFacing.y, y: ctx.playerFacing.x };
        const slot = add(sub(ctx.playerPos, scale(ctx.playerFacing, 44)), scale(side, 26));
        const gap = dist(m.pos, slot);
        if (gap > 26) {
          const top = ctx.playerMode === 'snowmobile' ? MOXIE.speedHeelVehicle : MOXIE.speedHeel;
          stepToward(m, slot, Math.min(top, Math.max(70, gap * 4)), dt);
        }
      }
      if (m.state === 'recovering') {
        m.cue = 'Recovering: lying down, catching her breath';
        if (m.stamina >= MOXIE.recoverTo) {
          m.state = 'heel';
          m.cue = 'At heel, ready';
          ctx.emit({ kind: 'moxie', cue: 'ready' });
          ctx.say('Moxie is back on her feet and ready to search.');
        }
      } else {
        m.cue = m.aboard ? 'Riding in the snowcat' : 'At heel';
      }
      break;
    }

    case 'ranging': {
      const arrived = brain.pathIndex >= brain.path.length || stepToward(m, brain.path[brain.pathIndex], MOXIE.speedRanging, dt);
      if (arrived) brain.pathIndex++;
      const lastTrail = brain.trail[brain.trail.length - 1];
      if (!lastTrail || dist(lastTrail, m.pos) > 14) {
        brain.trail.push({ ...m.pos });
        if (brain.trail.length > 10) brain.trail.shift();
      }

      if (ctx.truth && dist(m.pos, ctx.truth.scent) < MOXIE.scentRadius) {
        m.state = 'clue';
        m.cue = 'Head up: she has caught something';
        brain.cluePhase = 'pause';
        brain.timer = 0.7;
        ctx.emit({ kind: 'moxie', cue: 'clue' });
        ctx.say('Moxie stops, nose high. She has picked something up and is doubling back.');
        break;
      }

      if (ctx.truth) {
        const clue = ctx.truth.clues.find((c) => !brain.indicated.includes(c.id) && dist(m.pos, c.pos) < MOXIE.clueRadius);
        if (clue) {
          brain.indicated.push(clue.id);
          m.state = 'interest';
          m.cue = 'Interested: sniffing, one bark, not digging';
          brain.timer = 2.2;
          m.barkAge = 0;
          // The mark sits a little off the object so it reads as an area.
          const offset = { x: ((clue.id * 37) % 23) - 11, y: ((clue.id * 53) % 19) - 9 };
          ctx.mark('interest', add(clue.pos, offset), 42, 'Moxie interested');
          ctx.emit({ kind: 'moxie', cue: 'interest' });
          ctx.say('Moxie sniffs at something on the surface and gives one bark. Interested, not digging.');
          ctx.onInterest();
          break;
        }
      }

      if (brain.pathIndex >= brain.path.length) {
        if (m.target) ctx.mark('cleared', m.target, 150, 'No scent here');
        m.state = 'returning';
        m.cue = 'No scent there. Coming back';
        m.target = null;
        ctx.emit({ kind: 'moxie', cue: 'no-scent' });
        ctx.say('Moxie finishes her pattern with no scent. That patch is marked as worked.');
      }
      break;
    }

    case 'interest': {
      brain.timer -= dt;
      if (brain.timer <= 0) {
        m.state = 'ranging';
        m.cue = 'Ranging on, nose down';
      }
      break;
    }

    case 'clue': {
      if (!ctx.truth) {
        m.state = 'returning';
        break;
      }
      if (brain.cluePhase === 'pause') {
        brain.timer -= dt;
        if (brain.timer <= 0) {
          brain.cluePhase = 'double-back';
          brain.backTarget = brain.trail[Math.max(0, brain.trail.length - 6)] ?? { ...m.pos };
          brain.timer = 1.1;
          m.cue = 'Doubling back along her own track';
        }
      } else if (brain.cluePhase === 'double-back') {
        brain.timer -= dt;
        const there = stepToward(m, brain.backTarget as Vec, MOXIE.speedWorking + 25, dt);
        if (there || brain.timer <= 0) {
          brain.cluePhase = 'work-in';
          const goal = ctx.truth.alertPoint;
          const toGoal = sub(goal, m.pos);
          const bend = scale(normalize({ x: -toGoal.y, y: toGoal.x }), 28);
          brain.path = [add(add(m.pos, scale(toGoal, 0.5)), bend), goal];
          brain.pathIndex = 0;
          m.cue = 'Working the scent in tight circles';
        }
      } else {
        if (stepToward(m, brain.path[brain.pathIndex], MOXIE.speedWorking, dt)) brain.pathIndex++;
        if (brain.pathIndex >= brain.path.length) {
          m.state = 'alert';
          m.cue = 'ALERT: barking and digging';
          m.barkAge = 0;
          brain.barkTimer = 1.5;
          ctx.mark('alert', ctx.truth.alertPoint, MOXIE.alertRadius, "Moxie's alert");
          ctx.emit({ kind: 'moxie', cue: 'alert' });
          ctx.say('Moxie is barking and digging. Her alert area is marked. Check it with the Echo Probe.');
          ctx.onAlert();
        }
      }
      break;
    }

    case 'alert': {
      brain.barkTimer -= dt;
      if (brain.barkTimer <= 0) {
        brain.barkTimer = 1.5;
        brain.digBeat = !brain.digBeat;
        if (brain.digBeat) {
          m.barkAge = 0;
          ctx.emit({ kind: 'moxie', cue: 'bark' });
        } else {
          ctx.emit({ kind: 'moxie', cue: 'dig' });
        }
      }
      break;
    }

    case 'returning': {
      if (ctx.playerMode === 'snowcat' || stepToward(m, ctx.playerPos, MOXIE.speedReturning, dt) || dist(m.pos, ctx.playerPos) < 60) {
        if (m.stamina < MOXIE.minToSend) {
          m.state = 'recovering';
          m.cue = 'Recovering: lying down, catching her breath';
          ctx.emit({ kind: 'moxie', cue: 'tired' });
          ctx.say('Moxie is spent and needs a breather. You can keep searching with the Echo Probe.');
        } else {
          m.state = 'heel';
          m.cue = 'At heel';
        }
      }
      break;
    }
  }
}

const BAND_BARS: Record<ProbeBand, number> = { none: 0, faint: 1, fair: 2, strong: 3, 'very-strong': 4, strike: 5 };

export function probeBand(distance: number): ProbeBand {
  if (distance < PROBE.strike) return 'strike';
  if (distance < PROBE.veryStrong) return 'very-strong';
  if (distance < PROBE.strong) return 'strong';
  if (distance < PROBE.fair) return 'fair';
  if (distance < PROBE.faint) return 'faint';
  return 'none';
}

/**
 * One Echo Probe reading. `previousDistance` stays inside the simulation; the
 * reading that leaves here only says how strong and whether it improved.
 */
export function probeReading(distance: number, previousDistance: number | null, at: number, pos: Vec): ProbeReading {
  const band = probeBand(distance);
  let trend: ProbeReading['trend'] = 'first';
  if (previousDistance !== null) {
    if (band === 'none' && probeBand(previousDistance) === 'none') trend = 'same';
    else if (distance < previousDistance - 3) trend = 'closer';
    else if (distance > previousDistance + 3) trend = 'farther';
    else trend = 'same';
  }
  return { band, bars: BAND_BARS[band], trend, at, pos: { ...pos } };
}

export function bandWords(band: ProbeBand): string {
  switch (band) {
    case 'strike':
      return 'Strike';
    case 'very-strong':
      return 'Very strong';
    case 'strong':
      return 'Strong';
    case 'fair':
      return 'Fair';
    case 'faint':
      return 'Faint';
    default:
      return 'No signal';
  }
}
