// Freeriding the Wild Mountain with a group: the call each guest makes at a jump, the way their own line sits beside
// the Lead's track, and the measures the trip keeps of how well the Lead led it.
//
// A guest's call at a lip is worked out from what is in front of them, not drawn from a hat. The flight they would
// take is flown ahead with the riding model's own launch and gravity over the real ground; the impact it would land
// with is compared with what this rider lands as a matter of course, less what tiredness and a knock have taken off
// it. Whether the Lead has shown them the feature, whether the landing is clear of other riders, the snow it lands
// on, anything in the flight path and the room to stop below all count. The only variation is a small one drawn
// once per rider, per feature, per drop from the seed: the same day rides the same way every time.
//
// Pure numbers: no Phaser, no DOM.

import type { Vec } from './geometry';
import { clamp } from './geometry';
import type { NaturalFeature } from './natural-features';
import { featureCoordinates } from './natural-features';
import { OBSTACLE, nearestObstacle } from './obstacles';
import { AIR_GRAVITY, groundAt, groundGrade, launchKick, mogulPopKick } from './ride-air';
import type { RiderStyle } from './heli-drop-plan';
import type { Surface } from './snow';
import { cliffMargin, lethalCliffAt, type WildDrop } from './wild-hazards';

export interface FlightForecast {
  /** Where the rider would come down, how long they would be in the air, and how high they would get. */
  land: Vec;
  airtime: number;
  peak: number;
  /** The impact the riding model would measure on that landing, before air control. */
  impact: number;
  /** Something solid in the way between the lip and the landing. */
  blocked: boolean;
}

/**
 * Fly a launch off a lip ahead of time, with the riding model's own numbers: the kick a feature gives at this speed,
 * gravity, and the ground under every step. Nothing here moves anyone. `takeoff` is a takeoff of another kind: this
 * far short of the lip, with this kick (the Lead popping a ledge, see HeliDropSim.armedPop).
 */
export function forecastFlight(feature: NaturalFeature, speed: number, takeoff?: { back: number; kick: number }): FlightForecast {
  const f = feature.forward;
  const back = takeoff?.back ?? 1.5;
  const at = { x: feature.lip.x - f.x * back, y: feature.lip.y - f.y * back };
  const grade = groundGrade(at, f, 5, 0.5);
  // A guest going for a powder mogul pops it at the lip (see stepGuests): the forecast is of the pop.
  const kick = takeoff?.kick ?? (feature.mogul ? mogulPopKick(speed, feature) : launchKick(speed, feature));
  let z = groundAt(at) + 0.025;
  let vertical = speed * grade + kick;
  let peak = 0;
  let t = 0;
  let pos = { ...at };
  let blocked = false;
  const dt = 1 / 60;
  for (let i = 0; i < 400; i++) {
    pos = { x: pos.x + f.x * speed * dt, y: pos.y + f.y * speed * dt };
    z += (vertical - (AIR_GRAVITY * dt) / 2) * dt;
    vertical -= AIR_GRAVITY * dt;
    t += dt;
    const height = z - groundAt(pos);
    peak = Math.max(peak, height);
    const near = nearestObstacle(pos, 0);
    if (near && (near.obstacle.height === undefined || near.obstacle.height >= height)) blocked = true;
    if (height <= 0) break;
  }
  const landGrade = groundGrade(pos, f);
  const impact = Math.max(0, landGrade * speed - vertical) / Math.hypot(1, landGrade);
  return { land: pos, airtime: t, peak, impact, blocked };
}

export interface JumpCallInput {
  style: RiderStyle;
  feature: NaturalFeature;
  /** How far the ground falls off the lip, for a drop; 0 for a roll. */
  drop: number;
  speed: number;
  /** The Lead has shown it: jumped it this drop, or stopped above it to look. */
  shown: boolean;
  /** The pace is held down. */
  slow: boolean;
  /** Someone is in the landing. */
  landingBusy: boolean;
  /** The snow it lands on. */
  surface: Surface;
  /** 0..1: how tired the rider is. */
  fatigue: number;
  /** A knock from an earlier landing: no more air today. */
  tweaked: boolean;
  /** 0..1, 1 clear: how well the landing can be read. Flat light takes the depth out of the snow. Defaults to clear. */
  visibility?: number;
  /** -1..1, drawn once from the seed for this rider, this feature and this drop. */
  wobble: number;
}

export interface JumpCall {
  take: boolean;
  /** Why not, in the guide's words; empty when they go. */
  reasons: string[];
  forecast: FlightForecast;
  /** The impact this rider lands cleanly as a matter of course, and how far under it this one is. */
  limit: number;
  margin: number;
}

/** The impact above which the riding model calls a landing rough. A rider aims to be well under it. */
export const CLEAN_IMPACT = 35;

/**
 * Whether a guest airs a feature or rides round it. Every reason that says no is given; the rider takes the feature
 * only when none does.
 */
export function judgeJump(input: JumpCallInput): JumpCall {
  const { style, feature } = input;
  const reasons: string[] = [];
  const forecast = forecastFlight(feature, input.speed);
  // What this rider lands without thinking about it: their consistency and their air control, less tiredness.
  let limit = CLEAN_IMPACT * (0.62 + 0.24 * style.consistency + 0.14 * style.airControl) - 8 * input.fatigue + 2 * input.wobble;
  if (input.surface === 'wind-packed' || input.surface === 'groomed') limit -= 5;
  if (input.surface === 'icy') limit -= 9;
  if (input.surface === 'deep') limit += 3;
  // In flat light the landing cannot be read: every rider leaves more room under their limit, and in the worst of
  // it nobody airs what they cannot see.
  const vis = clamp(input.visibility ?? 1, 0, 1);
  limit -= 10 * (1 - vis);
  // The bolder the rider, the less room they want to leave under their limit.
  const want = (1 - style.confidence) * 9;
  const margin = limit - forecast.impact;
  if (input.tweaked) reasons.push('Still feeling the last landing');
  if (!input.shown) reasons.push('Waiting for the Lead to show it');
  if (input.slow) reasons.push('Pace is down: taking the way round');
  if (input.landingBusy) reasons.push('Landing not clear');
  if (vis < 0.35) reasons.push('Flat light: cannot read the landing');
  if (input.speed < feature.minSpeed) reasons.push('Not enough speed to clear it');
  if (input.drop > style.maxDrop * (1 - 0.3 * input.fatigue)) reasons.push('Bigger than they want today');
  if (forecast.blocked) reasons.push('Something in the flight path');
  if (margin < want) reasons.push(forecast.impact > limit ? 'Landing too flat for this speed' : 'Not confident at this speed');
  // Room to stop below: the landing and a comfortable stop beyond it, clear of a lethal cliff.
  const stop = (input.speed * input.speed) / (2 * 60) + 20;
  const beyond = { x: forecast.land.x + feature.forward.x * stop, y: forecast.land.y + feature.forward.y * stop };
  const edge = cliffMargin(forecast.land);
  if (lethalCliffAt(forecast.land) || lethalCliffAt(beyond) || (edge && edge.gap < stop)) reasons.push('No room to stop below');
  return { take: reasons.length === 0, reasons, forecast, limit, margin };
}

/**
 * Where on the far side of a feature a rider rides round it: beyond its end on whichever side they are already on,
 * far enough out to stay off its face.
 */
export function bypassPoint(feature: NaturalFeature, from: Vec): Vec {
  const c = featureCoordinates(feature, from);
  const side = c.side >= 0 ? 1 : -1;
  const out = feature.width + 16;
  // `side` in featureCoordinates is measured along (forward.y, -forward.x).
  const sx = feature.forward.y * side;
  const sy = -feature.forward.x * side;
  return { x: feature.lip.x + sx * out + feature.forward.x * 10, y: feature.lip.y + sy * out + feature.forward.y * 10 };
}

export function isDrop(f: NaturalFeature): f is WildDrop {
  return typeof (f as WildDrop).drop === 'number';
}

// --- an expert's riding ------------------------------------------------------------------

/** How the Lead and the guests ride on the Wild Mountain: experts, a little more than the standard rider. */
export const EXPERT = {
  /** How much more of the air's drag a tuck sheds (see `RideInput.tuckBoost`). */
  tuck: 1.6,
  /** The tallest log anyone hops; anything taller is ridden round. */
  logUnder: 4.5,
  /** A skate-hop on open snow: its kick, the speed it springs the rider on by, and the speed it does that up to. */
  skate: { kick: 10, boost: 5, cooldown: 0.3, to: { ski: 58, board: 46 } },
  /** Height to spare over a hopped log, the smallest hop, and how far ahead of the log, in seconds of riding, it is sprung. */
  hopSpare: 0.5,
  hopMin: 8,
  hopLead: 0.08,
  /** Seconds an A pressed for a log ahead stays armed, waiting for the trunk. */
  hopArmed: 1.2,
  /** How long A, pressed coming up to a powder mogul, stays armed for its lip: as far off as the HUD names it. */
  mogulArmed: 2.5,
  /**
   * A, pressed for a trick off a jump, has the Lead check their speed into it: down to what forecasts a landing this
   * share of a clean one's limit, with room for the step-to-step spread of a real flight.
   */
  trickLanding: 0.9,
  /**
   * How far short of the lip the check is let off, so the takeoff is not braked: a step at the longest the sim takes
   * (MissionSim.step), and this much more.
   */
  trickCheckOff: 2.5,
  /**
   * The share of a full brake the check plans on: it is left as late as stopping at that share allows, and the
   * brake goes on as hard as it must to hold that, so the Lead carries their speed until the jump is close.
   */
  trickBrake: 0.4,
  /**
   * Into a jump with a trick asked for, a line crossing the lip wider than this share of its width is steered back
   * in to it, so that an A at a mogul pops it rather than the snow beside it.
   */
  lipAim: 0.25,
  /** A line this much wider of the lip than it can be popped from, or turned away from it, lets the trick go. */
  lipLetGo: 10,
} as const;

/**
 * The upward speed for a hop over a log `height` high whose near side is `gap` ahead of `from` along `dir` and which
 * takes `span` to cross, at `speed`: high enough above the snow under the rider from the moment they reach the trunk
 * to the moment they are past it, under the riding model's own gravity, with a little to spare. The snow is read
 * where the rider will be, so downhill, where it falls away, a smaller spring does it and the landing is softer.
 */
export function hopKick(height: number, gap: number, span: number, speed: number, from: Vec, dir: Vec): number {
  const v = Math.max(speed, 1);
  const h = height + EXPERT.hopSpare;
  // The hop leaves along the snow's own slope (see launchRide), so the kick is measured from that line: only where the
  // snow curves away below it, or up toward it, does it give or take height.
  const start = groundAt(from);
  const grade = groundGrade(from, dir, 5, 0.5);
  let kick: number = EXPERT.hopMin;
  for (let d = Math.max(gap, 0.5); d <= gap + span + 1; d += 1) {
    const t = d / v;
    const drop = start + grade * d - groundAt({ x: from.x + dir.x * d, y: from.y + dir.y * d });
    kick = Math.max(kick, (h - drop + (AIR_GRAVITY * t * t) / 2) / t);
  }
  return kick;
}

/**
 * Whether a rider at `speed` is at the moment to hop a log `height` high, `gap` ahead (to where the skis would meet
 * it), `span` across: the top of the hop over the middle of the trunk, or, slower, the last moment before the
 * rider's own footprint on the snow would strike it.
 */
export function hopNow(gap: number, span: number, height: number, speed: number): boolean {
  const toTop = Math.sqrt((2 * (height + EXPERT.hopSpare)) / AIR_GRAVITY);
  const last = OBSTACLE.rider * (1 - OBSTACLE.overLog) + 0.5 + speed / 60;
  return gap <= Math.max(last, speed * toTop - span / 2);
}

// --- leadership -----------------------------------------------------------------------

/** What the trip keeps of how the Lead led. Every count is a thing that happened, recorded where it happened. */
export interface Leadership {
  /** Seconds the group spent spread wider than the spacing called for, and seconds with a guest out of contact. */
  spreadSeconds: number;
  separatedSeconds: number;
  /** Seconds the Lead rode faster than the slowest guest could hold, well out ahead. */
  outrunSeconds: number;
  /** The Lead's time on a line unsuited to the group: off the route corridor. */
  offRouteSeconds: number;
  /** Seconds within a lethal cliff's warning band, and the closest the Lead came to a lip. */
  cliffSeconds: number;
  closestLip: number;
  /** Jumps the Lead showed the group, and each guest's call at a feature and how it went. */
  shown: number;
  calls: JumpRecord[];
  /** Regroups made, and the seconds from the Lead stopping at a regroup to everyone being there. */
  regroupWaits: number[];
  /** The Lead's own tricks. */
  tricks: TrickRecord[];
  /** Hits on downed timber and trees by anyone in the group. */
  collisions: number;
  /** Team bonuses earned: every guest who took a feature landed it clean. */
  cleanLines: string[];
}

export interface JumpRecord {
  /** Which drop of the day it was on. */
  run: number;
  guestId: number;
  feature: string;
  took: boolean;
  reasons: string[];
  /** For a jump, how it went. */
  landing: 'clean' | 'rough' | 'fall' | null;
  impact: number | null;
  drop: number;
}

export interface TrickRecord {
  name: string;
  feature: string | null;
  landing: 'clean' | 'rough' | 'fall';
  points: number;
  peak: number;
}

export function newLeadership(): Leadership {
  return { spreadSeconds: 0, separatedSeconds: 0, outrunSeconds: 0, offRouteSeconds: 0, cliffSeconds: 0, closestLip: Infinity, shown: 0, calls: [], regroupWaits: [], tricks: [], collisions: 0, cleanLines: [] };
}

export interface LeadershipScore {
  /** 0..100 for each measure, and the weighted total: safety counts for more than speed. */
  safety: number;
  group: number;
  jumps: number;
  regroups: number;
  style: number;
  total: number;
  lines: { label: string; value: string }[];
}

/**
 * The run's leadership score. Safety is worth most: cliffs kept well away, nobody separated, nobody hurt. Group
 * management next: spacing and pace held to the slowest. Jumps the guests could land, regroups made quickly, and
 * last and least, the Lead's own tricks. A run with a serious injury or a fatality scores nothing for style.
 */
export function scoreLeadership(l: Leadership, run: { seconds: number; guestsStarted: number; guestsDown: number; incidents: number; regroups: number; regroupsMissed: number; fatal: boolean }): LeadershipScore {
  const T = Math.max(60, run.seconds);
  const safety = run.fatal ? 0 : clamp(100 - run.incidents * 40 - (l.cliffSeconds / T) * 400 - (Number.isFinite(l.closestLip) && l.closestLip < 30 ? 15 : 0) - l.collisions * 3, 0, 100);
  const group = run.fatal ? 0 : clamp(100 - (l.separatedSeconds / T) * 300 - (l.spreadSeconds / T) * 120 - (l.outrunSeconds / T) * 120 - (l.offRouteSeconds / T) * 150 - (run.guestsStarted - run.guestsDown) * 25, 0, 100);
  const jumps = l.calls.filter((c) => c.took);
  const landed = jumps.filter((c) => c.landing === 'clean').length;
  const fallen = jumps.filter((c) => c.landing === 'fall').length;
  const jumpScore = jumps.length === 0 ? 70 : clamp((landed / jumps.length) * 100 - fallen * 20, 0, 100);
  const waits = l.regroupWaits.length ? l.regroupWaits.reduce((a, b) => a + b, 0) / l.regroupWaits.length : 0;
  const regroups = clamp(100 - run.regroupsMissed * 30 - Math.max(0, waits - 20) * 1.5, 0, 100);
  const clean = l.tricks.filter((t) => t.landing === 'clean').length;
  const style = run.fatal || run.incidents > 0 ? 0 : clamp(l.tricks.reduce((a, t) => a + t.points, 0) / 8, 0, 100) * (l.tricks.length ? clean / l.tricks.length : 1);
  const total = Math.round(safety * 0.4 + group * 0.25 + jumpScore * 0.15 + regroups * 0.12 + style * 0.08);
  return {
    safety: Math.round(safety),
    group: Math.round(group),
    jumps: Math.round(jumpScore),
    regroups: Math.round(regroups),
    style: Math.round(style),
    total,
    lines: [
      { label: 'Safety', value: `${Math.round(safety)}` },
      { label: 'Group management', value: `${Math.round(group)}` },
      { label: 'Guest jumps', value: jumps.length ? `${landed} of ${jumps.length} landed clean` : 'None taken' },
      { label: 'Regroups', value: `${run.regroups} made${run.regroupsMissed ? `, ${run.regroupsMissed} missed` : ''}${waits ? ` · ${Math.round(waits)} s average wait` : ''}` },
      { label: 'Lead tricks', value: l.tricks.length ? `${clean} of ${l.tricks.length} clean · ${l.tricks.reduce((a, t) => a + t.points, 0)} pts` : 'None' },
      { label: 'Team bonuses', value: l.cleanLines.length ? l.cleanLines.join(', ') : 'None' },
      { label: 'Leadership score', value: `${total} / 100` },
    ],
  };
}
