// Search: Moxie's behaviour and the Echo Probe.
//
// Moxie narrows the search by what she visibly does. She works toward where
// scent pools on the surface and settles a few metres off the guest, so her
// alert is an area to check, never a pin. The Echo Probe is the only thing that
// confirms a location, and it only gives signal strength and whether the last
// step helped.
//
// When more than one person is buried she keeps going: an alert marks a find and
// she holds it, and once that person is out and stable she ranges out again on
// her own, pocket by pocket, until she catches the next scent or runs out of debris.

import type { Vec } from './geometry';
import { add, dist, normalize, pointInPolygon, scale, sub } from './geometry';
import type { SurfaceClue } from './dispatch';
import { moveThrough, wayAround } from './obstacles';
import { ZONES, flowLineX } from './resort';
import type { MoxieView, PlayerMode, ProbeBand, ProbeReading, SearchMarker, SearchMarkerKind, SimEvent } from './types';

export const MOXIE = {
  sendCost: 34,
  /** What ranging out again on her own takes out of her. Less than a send: she is already on the debris. */
  resumeCost: 16,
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
  /** Spacing of the pockets she works down the gully, and how far a worked patch counts as covering. */
  pocketSpacing: 190,
  pocketWorked: 110,
  maxSendDistance: 650,
  speedHeel: 195,
  /** Upper bound for discarding invalid inherited velocity when switching to Moxie. */
  speedHeelVehicle: 345,
  /** At heel she eases in: a trot at `heelTrot` when she is nearly there, faster by `heelGain` for each metre further off than `heelNear`. */
  heelTrot: 30,
  heelNear: 20,
  heelGain: 5,
  /** Coming to heel she goes round trunks and boulders the way a rider does. Her width, in metres. */
  girth: 3.5,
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
  /** Whose scent she is working in, and whose find she is holding. Indexes into the public list of people. */
  targetId: number | null;
  alertId: number | null;
  alertStand: Vec | null;
  alertInSnow: boolean;
  /** Pockets still to work on a search she started herself. */
  pockets: Vec[];
  /** True while she is ranging on her own after a rescue rather than on a send. */
  auto: boolean;
}

export function newMoxieBrain(): MoxieBrain {
  return {
    path: [],
    pathIndex: 0,
    trail: [],
    timer: 0,
    cluePhase: 'pause',
    backTarget: null,
    indicated: [],
    barkTimer: 0,
    digBeat: false,
    targetId: null,
    alertId: null,
    alertStand: null,
    alertInSnow: true,
    pockets: [],
    auto: false,
  };
}

/** What a still-unlocated person leaves for her to find. Located and rescued people are never in this list. */
export interface ScentTarget {
  id: number;
  scent: Vec;
  alertPoint: Vec;
}

export interface MoxieTruth {
  targets: ScentTarget[];
  clues: SurfaceClue[];
}

export interface MoxieContext {
  playerPos: Vec;
  playerFacing: Vec;
  playerMode: PlayerMode;
  catPos: Vec;
  /** Rear passenger pad and whether a nearby dog can safely hop aboard this tick. */
  snowmobile?: { seat: Vec; boarding: boolean };
  /** Null until there is something to find, and again once everyone has been located. */
  truth: MoxieTruth | null;
  emit: (event: SimEvent) => void;
  say: (text: string) => void;
  mark: (kind: SearchMarkerKind, center: Vec, radius: number, label: string, personId?: number) => void;
  onAlert: (personId: number) => void;
  onInterest: () => void;
  /** Visible trouble on a guided tour, never a hidden rescue target. */
  guestConcern?: (pos: Vec) => { name: string; signal: () => void } | null;
  /** A plain bark can ask the guide to release a safe, completed regroup. */
  onBark?: () => void;
}

/**
 * The pockets of debris still worth working, nearest first, from what the crew can
 * already see: the search area, the debris outline and the patches marked as worked.
 * Nothing here knows where anyone is buried. The pocket she has just come out of
 * goes last, so she starts on a new line rather than re-running the old one.
 */
export function searchPockets(area: { center: Vec; radius: number }, from: Vec, markers: readonly SearchMarker[]): Vec[] {
  const debris = ZONES.hourglass.debrisPolygon;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of debris) {
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const worked = markers.filter((m) => m.kind === 'cleared').map((m) => m.center);
  const pockets: Vec[] = [];
  for (let y = minY + 100; y <= maxY - 60; y += MOXIE.pocketSpacing) {
    const p = { x: flowLineX('hourglass', y), y };
    if (!pointInPolygon(p, debris) || dist(p, area.center) > area.radius + 30) continue;
    if (worked.some((w) => dist(w, p) < MOXIE.pocketWorked)) continue;
    pockets.push(p);
  }
  const rank = (p: Vec): number => dist(p, from) + (dist(p, from) < 140 ? 10000 : 0);
  return pockets.sort((a, b) => rank(a) - rank(b));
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

/**
 * A step on the ground everyone else is on. Wedged, with the way ahead shut (a trunk and the end of a fallen log
 * either side of it, say), she works round rather than pressing on into it: round the end of whatever is across the
 * way, else to one side, else back and to one side, whichever gets her somewhere; the way she was going otherwise.
 */
function stepSolid(m: MoxieView, next: Vec, target: Vec, stepLength: number): Vec {
  const ahead = moveThrough(m.pos, next, MOXIE.girth, false).pos;
  if (stepLength < 0.2 || dist(ahead, m.pos) >= stepLength * 0.3) return ahead;
  const want = m.facing;
  const turn = (a: number): Vec => ({ x: want.x * Math.cos(a) - want.y * Math.sin(a), y: want.x * Math.sin(a) + want.y * Math.cos(a) });
  const tries = [normalize(sub(wayAround(m.pos, target, MOXIE.girth), m.pos)), turn(Math.PI / 2), turn(-Math.PI / 2), turn((Math.PI * 3) / 4), turn((-Math.PI * 3) / 4)];
  for (const way of tries) {
    if (!Number.isFinite(way.x) || !Number.isFinite(way.y)) continue;
    const p = moveThrough(m.pos, add(m.pos, scale(way, stepLength)), MOXIE.girth, false).pos;
    if (dist(p, m.pos) >= stepLength * 0.6) {
      m.facing = way;
      return p;
    }
  }
  return ahead;
}

function stepToward(m: MoxieView, target: Vec, speed: number, dt: number, solid = false): boolean {
  const d = dist(m.pos, target);
  if (d < 0.5) return true;
  const stepLength = Math.min(d, speed * dt);
  m.facing = normalize(sub(target, m.pos));
  const next = add(m.pos, scale(m.facing, stepLength));
  // Working a search she goes where her nose takes her. Coming to heel she keeps to the ground everyone else is on.
  m.pos = solid ? stepSolid(m, next, target, stepLength) : next;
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
  brain.pockets = [];
  brain.auto = false;
  brain.targetId = null;
  brain.alertId = null;
}

/**
 * Range out again without being sent: a short cast across the fall line away from
 * the last find, then the nearest unworked pocket, then the next. Returns false
 * when there is nowhere left to look.
 */
export function resumeMoxie(m: MoxieView, brain: MoxieBrain, pockets: readonly Vec[]): boolean {
  if (pockets.length === 0) return false;
  const first = pockets[0];
  const down = first.y >= m.pos.y ? 1 : -1;
  const side = first.x >= m.pos.x ? 1 : -1;
  const cast = [
    { x: m.pos.x - side * 100, y: m.pos.y + down * 40 },
    { x: m.pos.x + side * 100, y: m.pos.y + down * 88 },
  ];
  m.state = 'ranging';
  m.target = { ...first };
  m.stamina = Math.max(0, m.stamina - MOXIE.resumeCost);
  m.cue = 'Ranging out again: casting for a new line';
  brain.path = [...cast, ...quarteringPattern(cast[1], first)];
  brain.pathIndex = 0;
  brain.trail = [{ ...m.pos }];
  brain.pockets = pockets.slice(1).map((p) => ({ ...p }));
  brain.auto = true;
  brain.targetId = null;
  brain.alertId = null;
  return true;
}

/** Out of scent and out of pattern: move to the next pocket if she is working on her own, otherwise come back. */
function moveOn(m: MoxieView, brain: MoxieBrain, ctx: MoxieContext, said: string): void {
  brain.targetId = null;
  const next = brain.auto ? brain.pockets.shift() : undefined;
  if (next) {
    m.state = 'ranging';
    m.target = { ...next };
    m.cue = 'Nothing there. Checking the next pocket';
    brain.path = quarteringPattern(m.pos, next);
    brain.pathIndex = 0;
    ctx.emit({ kind: 'moxie', cue: 'no-scent' });
    ctx.say(`${said} She moves on to the next pocket.`);
    return;
  }
  const hadPockets = brain.auto;
  brain.auto = false;
  m.state = 'returning';
  m.cue = 'No scent there. Coming back';
  m.target = null;
  ctx.emit({ kind: 'moxie', cue: 'no-scent' });
  ctx.say(hadPockets ? `${said} She has worked every pocket she can reach from here. Send her somewhere new, or use the Echo Probe.` : `${said} That patch is marked as worked.`);
}

export function recallMoxie(m: MoxieView): void {
  m.state = 'returning';
  m.target = null;
  m.cue = 'Coming back to you';
}

/** A find belongs to the mission, regardless of who drove Moxie to it. */
export function holdMoxieAlert(m: MoxieView, brain: MoxieBrain, ctx: MoxieContext, target: ScentTarget, text: string, inSnow = true): void {
  m.state = 'alert';
  m.cue = inSnow ? 'ALERT: barking and digging' : 'ALERT: barking beside the guest';
  m.barkAge = 0;
  brain.barkTimer = 1.5;
  brain.alertId = target.id;
  brain.alertStand = { ...m.pos };
  brain.alertInSnow = inSnow;
  brain.targetId = null;
  brain.auto = false;
  brain.pockets = [];
  ctx.mark('alert', target.alertPoint, MOXIE.alertRadius, "Moxie's alert", target.id);
  ctx.emit({ kind: 'moxie', cue: 'alert' });
  ctx.say(text);
  ctx.onAlert(target.id);
}

export function stepMoxie(m: MoxieView, brain: MoxieBrain, ctx: MoxieContext, dt: number): void {
  const before = { ...m.pos };
  const rodeSnowmobile = !!ctx.snowmobile && m.aboard;
  const working = m.state === 'ranging' || m.state === 'clue' || m.state === 'interest';
  m.moving = false;
  m.barkAge += dt;
  m.aboard = false;

  if (m.state !== 'ranging' && m.state !== 'clue') {
    m.stamina = Math.min(100, m.stamina + MOXIE.regenPerSecond * dt);
  }
  stepMoxieState(m, brain, ctx, dt, rodeSnowmobile);
  if (working) m.searchDistance += dist(before, m.pos);
  m.recoverIn = m.state === 'recovering' ? Math.max(0, (MOXIE.recoverTo - m.stamina) / MOXIE.regenPerSecond) : 0;
}

function stepMoxieState(m: MoxieView, brain: MoxieBrain, ctx: MoxieContext, dt: number, rodeSnowmobile: boolean): void {
  switch (m.state) {
    case 'heel':
    case 'recovering': {
      if (ctx.playerMode === 'snowcat') {
        m.pos = { ...ctx.catPos };
        m.aboard = true;
      } else if (ctx.snowmobile) {
        const { seat, boarding } = ctx.snowmobile;
        if (rodeSnowmobile || (boarding && dist(m.pos, seat) <= 45)) {
          m.pos = { ...seat };
          m.aboard = true;
          m.facing = { ...ctx.playerFacing };
          if (!rodeSnowmobile) ctx.say('Moxie hops onto the rear pad of the snowmobile.');
        } else if (boarding) {
          stepToward(m, seat, 100, dt, true);
        }
      } else {
        const side = { x: -ctx.playerFacing.y, y: ctx.playerFacing.x };
        const slot = add(sub(ctx.playerPos, scale(ctx.playerFacing, 44)), scale(side, 26));
        const gap = dist(m.pos, slot);
        if (gap > 26) {
          stepToward(m, slot, Math.min(MOXIE.speedHeel, Math.max(MOXIE.heelTrot, (gap - MOXIE.heelNear) * MOXIE.heelGain)), dt, true);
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
        m.cue = ctx.snowmobile ? m.aboard ? 'Riding on the rear pad' : ctx.snowmobile.boarding ? 'Coming to the snowmobile' : 'Waiting for the snowmobile to stop'
          : m.aboard ? 'Riding in the snowcat' : 'At heel';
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

      const scented = ctx.truth?.targets.find((t) => dist(m.pos, t.scent) < MOXIE.scentRadius);
      if (scented) {
        brain.targetId = scented.id;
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
        if (m.target) ctx.mark('cleared', m.target, brain.auto ? 130 : 150, 'No scent here');
        moveOn(m, brain, ctx, 'Moxie finishes her pattern with no scent.');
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
      const target = ctx.truth?.targets.find((t) => t.id === brain.targetId);
      if (!target) {
        // Whoever she was working toward has been found another way.
        if (brain.auto && brain.pockets.length > 0) moveOn(m, brain, ctx, 'Moxie breaks off: that one is already found.');
        else {
          brain.auto = false;
          brain.targetId = null;
          m.state = 'returning';
          m.target = null;
          m.cue = 'Coming back to you';
        }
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
          const goal = target.alertPoint;
          const toGoal = sub(goal, m.pos);
          const bend = scale(normalize({ x: -toGoal.y, y: toGoal.x }), 28);
          brain.path = [add(add(m.pos, scale(toGoal, 0.5)), bend), goal];
          brain.pathIndex = 0;
          m.cue = 'Working the scent in tight circles';
        }
      } else {
        if (stepToward(m, brain.path[brain.pathIndex], MOXIE.speedWorking, dt)) brain.pathIndex++;
        if (brain.pathIndex >= brain.path.length) {
          holdMoxieAlert(m, brain, ctx, target, 'Moxie is barking and digging. Her alert area is marked. Check it with the Echo Probe.');
        }
      }
      break;
    }

    case 'alert': {
      if (brain.alertStand && dist(m.pos, brain.alertStand) > 40) {
        stepToward(m, wayAround(m.pos, brain.alertStand, MOXIE.girth), MOXIE.speedWorking, dt, true);
        m.cue = 'Returning to hold the marked alert';
        break;
      }
      m.cue = brain.alertInSnow ? 'ALERT: barking and digging' : 'ALERT: barking beside the guest';
      brain.barkTimer -= dt;
      if (brain.barkTimer <= 0) {
        brain.barkTimer = 1.5;
        brain.digBeat = !brain.digBeat;
        if (brain.digBeat || !brain.alertInSnow) {
          m.barkAge = 0;
          ctx.emit({ kind: 'moxie', cue: 'bark' });
        } else {
          ctx.emit({ kind: 'moxie', cue: 'dig' });
        }
      }
      break;
    }

    case 'returning': {
      if (ctx.snowmobile && !ctx.snowmobile.boarding) {
        m.cue = 'Waiting for the snowmobile to stop';
        break;
      }
      if (ctx.playerMode === 'snowcat' || stepToward(m, ctx.playerPos, MOXIE.speedReturning, dt, true) || dist(m.pos, ctx.playerPos) < 60) {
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
