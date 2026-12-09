// A serious fall on a day off, and the rescue that follows it.
//
// The hazards are the ones the mountain already has: the trunks, boulders, rock, ribs and cliff bands a rider can hit,
// and whatever drop the riding physics reports a landing from. A hit hard enough to be more than a tumble leaves the
// Lead where they fell. Moxie is never hurt: she is the one the player has from then on.
//
// Nothing here moves anybody by setting a position. Tomas rides the patrol route graph the Operations Map and the
// signs use, round whatever is shut, to the nearest point of it; walks the rest across ground checked the way the
// Lead's own answer to Moxie is checked; does the stabilising and the packaging himself; pulls the sled back to the
// snowmobile by hand over the track he walked in on; and rides the graph to the Base Aid Station. With no road he
// walks. With no checked way he stops, says so, and follows Moxie's bark one leg at a time.

import type { LeadResponseBlock } from './control';
import { EVAC, VITALITY, conditionOf, drainPatient } from './evacuation';
import type { Vec } from './geometry';
import { add, clamp, dist, length, normalize, scale, sub } from './geometry';
import { LEAD_WALK, leadGroundBlock, leadSegmentBlock, lookBlock, planLeadRoute } from './lead-response';
import type { GroundOpen } from './lead-response';
import { STABILIZE_STEPS, TUNING } from './mission';
import { OBSTACLE, moveThrough, wayAround } from './obstacles';
import type { HitKind } from './obstacles';
import { EDGES, NODES, NODE_NAMES, edgeAllows } from './resort';
import type { NodeId } from './resort';
import { RIDE_RULES } from './riding';
import type { RideResult } from './riding';
import { followPath, remainingPath } from './routes';
import type { Surface } from './snow';
import { TOUR } from './tour';
import { placeName } from './tour-terrain';
import type { Condition, MissionState, RadioMessage, Result, SimEvent, TimelineEntry } from './types';
import { OK, no } from './types';
import { navigate, nodeTarget, routeClosures } from './wayfinding';
import type { NavReadout, RouteClosure } from './wayfinding';

export const RESCUE = {
  /** Closing speed into something solid at and above which a fall is not one the Lead gets up from. A tumble starts lower. */
  seriousImpact: RIDE_RULES.tumbleAt * 1.25,
  /** A landing the physics calls a fall is serious from this height, or at `seriousImpact`. */
  seriousDrop: 30,
  /** Moxie's bark is an indication this close to the Lead. Further off it is a dog barking somewhere. */
  indicateRange: 70,
  /** With no indication, the Lead's missed radio check sends Tomas this many seconds after the fall. */
  overdueSeconds: 45,
  /** How near the Lead Tomas has to be to work on them. */
  reach: 26,
  /** How far Tomas hears Moxie when he is stopped with no way on, and how near her bark point he comes. */
  earshot: 320,
  guideRange: 14,
  /** Seconds between tries at a way that was blocked. */
  retry: 3,
  /** Tomas on the snowmobile, on foot, pulling a loaded sled by hand, and riding with it: the patrol's own figures. */
  rideSpeed: TUNING.tomasSpeed,
  footSpeed: TUNING.tomasFootSpeed,
  haulSpeed: TOUR.haulSpeed,
  sledSpeed: TOUR.sledSpeed,
  /** Further than this from a patrol route, he has no snowmobile to get on. */
  mountReach: 60,
  packageSeconds: 3,
  hitchSeconds: 1.5,
  /** The sled rides this far behind whoever pulls it. */
  rope: 40,
  /** His walked track is kept a point every this many metres, close enough to be the steps he took, to pull the sled back out along. */
  crumb: 2,
  wrapSeconds: 2.5,
} as const;

/** What a rider can hit, or come down off. `edge` and `bush` are never serious. */
export type HazardKind = HitKind | 'drop';
export type RescueCause = 'tree' | 'tree-well' | 'rock' | 'cliff' | 'drop' | 'structure';

export interface HazardReport {
  kind: HazardKind;
  /** Closing speed into it, or the landing's. */
  impact: number;
  /** How far the rider fell to get there, when they came off something. */
  height?: number;
}

/**
 * What the riding physics may add to a step's result. Absent, the closing speed is worked out from the hit.
 * `drop` is the net descent from takeoff to impact; `height` is the peak clearance, and stands in for it when it is all there is.
 */
export type RideOutcome = RideResult & {
  impact?: number;
  landing?: { quality: 'clean' | 'rough' | 'fall'; height: number; impact: number; drop?: number };
};

const CAUSE: Record<RescueCause, string> = {
  tree: 'hit a tree at speed',
  'tree-well': 'went into a tree well at speed',
  rock: 'hit rock at speed',
  cliff: 'went into a cliff band at speed',
  drop: 'came down hard off a drop',
  structure: 'hit a wall at speed',
};

/**
 * The hazard a ride step ran into, if it ran into one worth reporting. Something solid actually hit comes first: a
 * rider who comes off a drop into a cliff band, a trunk or rock is reported as having hit that, with the harder of
 * the two closing speeds and the height they fell. A landing that was a fall with nothing hit is a drop.
 */
export function hazardOf(out: RideOutcome, before: { speed: number; heading: number }): HazardReport | null {
  const landing = out.landing && out.landing.quality === 'fall' ? out.landing : null;
  const fell = landing ? landing.drop ?? landing.height : undefined;
  const hit = out.hit && (out.tumbled || out.impact !== undefined) ? out.hit : null;
  if (hit) {
    const n = hit.normal;
    const square = Math.max(0, -(Math.cos(before.heading) * n.x + Math.sin(before.heading) * n.y));
    const closing = out.impact ?? before.speed * square;
    const solid = hit.kind !== 'edge' && hit.kind !== 'bush';
    if (solid || !landing) return { kind: hit.kind, impact: landing ? Math.max(closing, landing.impact) : closing, ...(fell === undefined ? {} : { height: fell }) };
  }
  return landing ? { kind: 'drop', impact: landing.impact, height: fell } : null;
}

/** Whether a reported hazard is a serious incident, and which. Null for anything the Lead gets up from. */
export function seriousCause(report: HazardReport, surface: Surface): RescueCause | null {
  if (report.kind === 'edge' || report.kind === 'bush') return null;
  if (!(report.impact >= RESCUE.seriousImpact) && !((report.height ?? 0) >= RESCUE.seriousDrop)) return null;
  if (report.kind === 'drop') return 'drop';
  if (report.kind === 'tree') return surface === 'deep' || surface === 'powder' ? 'tree-well' : 'tree';
  if (report.kind === 'cliff') return 'cliff';
  if (report.kind === 'building') return 'structure';
  return 'rock';
}

export type RescueStage = 'down' | 'responding' | 'approach' | 'stabilizing' | 'packaging' | 'hauling' | 'transport' | 'handed-off';
export type RescueBlock = LeadResponseBlock | 'no-route';

export interface DayOffRescueState {
  stage: RescueStage;
  cause: RescueCause;
  /** What happened, as the radio and the debrief say it. */
  summary: string;
  /** Where the Lead fell, and what that place is called. They stay there until they are in the sled. */
  at: Vec;
  place: string;
  impact: number;
  /** Shift-clock second of the fall. */
  downAt: number;
  /** Who raised the alarm and when: Moxie's indication, or the missed radio check. Null until somebody has. */
  alarm: { by: 'moxie' | 'overdue'; at: number } | null;
  /** How Tomas is moving. `holding` is stopped with no way on: `block` says why. */
  travel: 'posted' | 'snowmobile' | 'foot' | 'holding' | 'working';
  block: RescueBlock | null;
  /** Where he left the snowmobile. Null while he is on it, and when he never had a road to ride. */
  parked: { pos: Vec; name: string } | null;
  /** Moxie's bark point he is walking to, while he has no way of his own. */
  guide: Vec | null;
  /** He is pulling the sled by hand. */
  hauling: boolean;
  /** Stabilising steps done, of `TUNING.stabilizeSteps`, and how far through the current piece of work he is, 0..1. */
  stabilizeStep: number;
  progress: number;
  /** Metres left of the leg he is on, by road or on foot. */
  remaining: number;
  status: string;
  /** What the player can do about it, as Moxie. Empty when there is nothing. */
  prompt: string;
  times: { rolledAt: number | null; parkedAt: number | null; arrivedAt: number | null; stabilizedAt: number | null; packagedAt: number | null; hitchedAt: number | null; deliveredAt: number | null };
  /** Metres Tomas covered each way: riding in, on foot, pulling the sled by hand, and riding out with it. */
  distance: { ridden: number; walked: number; hauled: number; sledded: number };
  /** Times he followed Moxie's bark because he had no way of his own. */
  guided: number;
  condition: Condition;
}

/** What the rescue needs of the day it happens in. */
export interface RescueHost {
  readonly state: MissionState;
  surfaceAt(p: Vec): Surface;
  /** The crew's own rule for ground they may stand on. Not the dog's. */
  crewGroundOpen(p: Vec): boolean;
  say(from: string, text: string, tone?: RadioMessage['tone']): void;
  log(tag: TimelineEntry['tag'], text: string): void;
  toast(text: string, tone?: 'info' | 'warn' | 'good'): void;
  emit(event: SimEvent): void;
  /** The Lead cannot be played: the player has Moxie. */
  handToMoxie(): void;
  /** The Lead is on a lift or between stations, where a fall is not this file's. */
  leadInTransit(): boolean;
  endDay(reason: string): void;
}

const WHY: Record<RescueBlock, string> = {
  closure: 'closed terrain is in the way',
  bounds: 'it is past the edge of the patrol area',
  obstacle: 'rock is in the way',
  'no-progress': 'the timber is too thick to get the sled through',
  transport: 'he is not on foot',
  patient: 'he is with the patient',
  'no-route': 'every patrol route out of here is shut',
};

interface Walk {
  goal: Vec;
  range: number;
  via: Vec | null;
  block: LeadResponseBlock | null;
  checked: number | null;
  progress: { gap: number; since: number } | null;
}

export class DayOffRescue {
  private walk: Walk | null = null;
  /** Where he has walked since leaving the snowmobile, oldest first. */
  private track: Vec[] = [];
  /** The closures the road he is on was planned round. */
  private plannedRound = '';
  private retryAt = 0;
  private timer = 0;
  /** Pulling out along the road by hand, with no snowmobile: the road's line. */
  private roadOnFoot = false;
  /** Where he is pulling the sled to, to get on a road: the nearest point of one that leads to the Base Aid Station. */
  private roadStart: Vec | null = null;
  private readonly said = new Set<string>();

  constructor(private readonly host: RescueHost) {}

  private get rescue(): DayOffRescueState | null {
    return this.host.state.dayOff?.rescue ?? null;
  }

  private readonly open: GroundOpen = (p) => this.host.crewGroundOpen(p);

  // -------------------------------------------------------------------------
  // The fall
  // -------------------------------------------------------------------------

  /** One ride step of the Lead's, with their speed and heading from before it. True when it was a serious fall. */
  observeRide(before: { speed: number; heading: number }, out: RideOutcome): boolean {
    const hazard = hazardOf(out, before);
    return hazard !== null && this.report(hazard).ok;
  }

  checkReport(report: HazardReport): string | null {
    const s = this.host.state;
    if (s.phase !== 'day-off' || !s.dayOff) return 'Not on a day off';
    if (s.dayOff.rescue) return 'The Lead is already down';
    if (s.control.owner !== 'lead' || this.host.leadInTransit()) return 'The Lead is not riding';
    return seriousCause(report, this.host.surfaceAt(s.player.pos)) ? null : 'Not a serious fall';
  }

  /** The only way a serious incident starts: something the Lead hit, or came down off, and how hard. */
  report(report: HazardReport): Result {
    const reason = this.checkReport(report);
    if (reason) return no(reason);
    const { host } = this;
    const s = host.state;
    const p = s.player;
    const cause = seriousCause(report, host.surfaceAt(p.pos)) as RescueCause;
    const place = placeName(p.pos);
    // Harder than the least that counts leaves less in reserve. Never below a fall somebody is carried down from.
    const vitality = clamp(VITALITY.start * 0.86 - (report.impact - RESCUE.seriousImpact) * 0.5, 55, VITALITY.start * 0.86);
    p.moving = false;
    p.moveTarget = null;
    p.channel = null;
    s.patient = {
      personId: -1, name: 'The Lead', pos: { ...p.pos }, vitality, condition: conditionOf(vitality),
      stabilizeStep: 0, stabilized: false, carrier: 'snow',
    };
    s.dayOff!.rescue = {
      stage: 'down', cause, summary: `The Lead ${CAUSE[cause]} at ${place}`, at: { ...p.pos }, place, impact: report.impact,
      downAt: s.clock.shift, alarm: null, travel: 'posted', block: null, parked: null, guide: null, hauling: false,
      stabilizeStep: 0, progress: 0, remaining: 0, status: '', prompt: '',
      times: { rolledAt: null, parkedAt: null, arrivedAt: null, stabilizedAt: null, packagedAt: null, hitchedAt: null, deliveredAt: null },
      distance: { ridden: 0, walked: 0, hauled: 0, sledded: 0 },
      guided: 0, condition: conditionOf(vitality),
    };
    this.walk = null;
    this.track = [];
    this.roadOnFoot = false;
    this.roadStart = null;
    this.said.clear();
    s.waypoint = null;
    host.handToMoxie();
    host.emit({ kind: 'day-off-rescue', cue: 'incident' });
    host.log('rescue', `${s.dayOff!.rescue.summary} and did not get up.`);
    host.toast('The Lead is down and not getting up. You have Moxie.', 'warn');
    host.say('Dispatch', 'Lead, radio check. … Lead, radio check.', 'warn');
    this.words();
    return OK;
  }

  // -------------------------------------------------------------------------
  // Moxie
  // -------------------------------------------------------------------------

  /** Moxie barked, under the player's hands. Beside the Lead it raises the alarm; in Tomas's hearing, with him stopped, it shows him a way. */
  onBark(): void {
    const r = this.rescue;
    if (!r) return;
    const s = this.host.state;
    const m = s.moxie.pos;
    if (r.stage === 'down') {
      if (dist(m, r.at) <= RESCUE.indicateRange) this.raise('moxie');
      else this.host.toast('Nobody can tell what Moxie is barking at from here. Get to the Lead.', 'info');
      return;
    }
    if (r.travel !== 'holding' || (r.stage !== 'approach' && r.stage !== 'hauling') || r.block === 'no-route') return;
    const t = s.tomas;
    if (dist(m, t.pos) > RESCUE.earshot) {
      this.host.toast('Tomas cannot hear Moxie from here. Get closer to him.', 'info');
      return;
    }
    if (leadGroundBlock(m, this.open)) {
      this.host.toast('Tomas cannot follow Moxie onto that ground.', 'info');
      return;
    }
    r.guide = { ...m };
    r.guided++;
    this.walk = null;
    this.host.say('Tomas', 'I hear you, Moxie. Coming to you.', 'info');
  }

  private raise(by: 'moxie' | 'overdue'): void {
    const r = this.rescue as DayOffRescueState;
    const { host } = this;
    const s = host.state;
    r.alarm = { by, at: s.clock.shift };
    s.facts.dispatchAt = s.clock.shift;
    if (by === 'moxie') {
      host.emit({ kind: 'moxie', cue: 'alert' });
      host.log('rescue', `Moxie indicated on the Lead at ${r.place}, ${Math.round(s.clock.shift - r.downAt)} s after the fall.`);
      host.say('Dispatch', `That is Moxie on the Lead's open radio, barking and not stopping. Lead is down at ${r.place}. Tomas, go.`, 'warn');
    } else {
      host.log('rescue', `The Lead missed the radio check. Dispatch sent Tomas to the radio's position at ${r.place}.`);
      host.say('Dispatch', `No answer from the Lead in ${RESCUE.overdueSeconds} seconds and the radio has not moved. Tomas, go to ${r.place}.`, 'warn');
    }
    this.dispatch();
  }

  // -------------------------------------------------------------------------
  // The roads
  // -------------------------------------------------------------------------

  private closures(): RouteClosure[] {
    const zones = this.host.state.zones;
    return routeClosures(this.host.state, (id) => zones[id].status !== 'open' || !!zones[id].released);
  }

  private road(to: Vec, node: NodeId | null, closures: readonly RouteClosure[]): NavReadout {
    const t = this.host.state.tomas;
    return navigate({ pos: t.pos, facing: t.facing, mode: 'snowmobile', target: node ? nodeTarget(node) : { name: 'the Lead', pos: to, node: null }, closures });
  }

  /**
   * The road in: to the point of the patrol routes nearest the Lead when the rest can be walked from there, else
   * to the nearest junction it can be walked from, else to that nearest point all the same. Null with no road.
   */
  private roadIn(closures: readonly RouteClosure[]): NavReadout | null {
    const r = this.rescue as DayOffRescueState;
    const nearest = this.road(r.at, null, closures);
    if (!nearest.reachable || nearest.offRoute > RESCUE.mountReach) return null;
    const blocked = new Set(closures.map((c) => c.edgeId));
    const junctions = (Object.keys(NODES) as NodeId[])
      .filter((id) => EDGES.some((e) => edgeAllows(e, 'snowmobile') && !blocked.has(e.id) && (e.a === id || e.b === id)))
      .sort((a, b) => dist(NODES[a], r.at) - dist(NODES[b], r.at))
      .slice(0, 4);
    for (const option of [nearest, ...junctions.map((id) => this.road(NODES[id], id, closures))]) {
      if (!option.reachable) continue;
      const end = option.path[option.path.length - 1] ?? this.host.state.tomas.pos;
      if (leadGroundBlock(end, this.open)) continue;
      if (dist(end, r.at) <= RESCUE.reach || !planLeadRoute(end, r.at, RESCUE.reach, this.open).block) return option;
    }
    return nearest;
  }

  private takeRoad(nav: NavReadout, closures: readonly RouteClosure[]): void {
    const t = this.host.state.tomas;
    t.path = nav.path.map((p) => ({ ...p }));
    t.pathIndex = 0;
    t.zoneId = null;
    this.plannedRound = closures.map((c) => c.edgeId).join();
  }

  private dispatch(): void {
    const r = this.rescue as DayOffRescueState;
    const { host } = this;
    const s = host.state;
    const t = s.tomas;
    const closures = this.closures();
    const from = placeName(t.pos);
    s.facts.tomasFrom = from;
    r.times.rolledAt = s.clock.shift;
    r.stage = 'responding';
    const nav = this.roadIn(closures);
    if (nav) {
      this.takeRoad(nav, closures);
      t.state = 'responding';
      r.travel = 'snowmobile';
      const end = nav.path[nav.path.length - 1] ?? t.pos;
      host.say('Tomas', `Responding from ${from} with the sled. I can ride as far as ${placeName(end)}${dist(end, r.at) > RESCUE.reach ? ' and I am on foot from there' : ''}.`, 'info');
      return;
    }
    // No road from where he is: the snowmobile stays, and he pulls the sled in by hand.
    host.say('Tomas', `No open patrol route from ${from}. I am leaving the snowmobile and coming on foot with the sled.`, 'warn');
    this.park(null);
  }

  /** Off the snowmobile, or never on it, and walking in from here. */
  private park(at: { pos: Vec; name: string } | null): void {
    const r = this.rescue as DayOffRescueState;
    const s = this.host.state;
    const t = s.tomas;
    r.parked = at;
    r.times.parkedAt = s.clock.shift;
    r.stage = 'approach';
    r.travel = 'foot';
    r.hauling = true;
    t.state = 'on-scene';
    t.path = [];
    t.pathIndex = 0;
    this.walk = null;
    this.track = [{ ...t.pos }];
  }

  /** The road he is on has been shut since he planned it. */
  private roadChanged(closures: readonly RouteClosure[]): boolean {
    return closures.map((c) => c.edgeId).join() !== this.plannedRound;
  }

  // -------------------------------------------------------------------------
  // On foot
  // -------------------------------------------------------------------------

  /**
   * One step toward `goal` across checked ground, the way the Lead answers Moxie: plan it, look ahead, step, and take
   * the step back if it ended somewhere he may not stand. Returns what stopped him, or how it is going.
   */
  private stepWalk(goal: Vec, range: number, speed: number, dt: number): 'arrived' | 'walking' | LeadResponseBlock {
    const s = this.host.state;
    const t = s.tomas;
    const now = s.clock.shift;
    if (dist(t.pos, goal) <= range) return 'arrived';
    let w = this.walk;
    if (!w || dist(w.goal, goal) > 1 || w.range !== range) w = this.walk = { goal: { ...goal }, range, via: null, block: null, checked: null, progress: null };
    if (w.via && dist(t.pos, w.via) <= LEAD_WALK.viaReach) {
      w.via = null;
      w.checked = null;
    }
    if (w.checked === null || (w.block && now - w.checked >= RESCUE.retry)) {
      const plan = planLeadRoute(t.pos, goal, range, this.open);
      w.checked = now;
      w.via = plan.via;
      w.block = plan.block;
      w.progress = null;
    }
    if (w.block) return w.block;
    const leg = w.via ?? goal;
    const gap = dist(t.pos, leg);
    if (!w.progress || gap < w.progress.gap - 8) w.progress = { gap, since: now };
    else if (now - w.progress.since > 4) return this.stopWalk(w, 'no-progress');
    const dir = normalize(sub(wayAround(t.pos, leg), t.pos));
    const ahead = length(dir) < 0.01 ? 'no-progress' : lookBlock(t.pos, dir, this.open);
    if (ahead) return this.stopWalk(w, ahead);
    const stride = Math.min(speed * dt, w.via ? gap : Math.max(0, gap - range) + 0.5);
    const next = moveThrough(t.pos, add(t.pos, scale(dir, stride)), OBSTACLE.rider, false).pos;
    const landed = leadSegmentBlock(t.pos, next, this.open);
    if (landed) return this.stopWalk(w, landed);
    this.walked(next, dir);
    return dist(t.pos, goal) <= range ? 'arrived' : 'walking';
  }

  private stopWalk(w: Walk, block: LeadResponseBlock): LeadResponseBlock {
    w.block = block;
    w.via = null;
    w.checked = this.host.state.clock.shift;
    return block;
  }

  private walked(next: Vec, facing: Vec): void {
    const r = this.rescue as DayOffRescueState;
    const t = this.host.state.tomas;
    const moved = dist(t.pos, next);
    if (moved > 0.001) t.facing = { ...facing };
    t.pos = next;
    if (r.stage === 'approach') {
      r.distance.walked += moved;
      if (dist(this.track[this.track.length - 1], next) >= RESCUE.crumb) this.track.push({ ...next });
    } else r.distance.hauled += moved;
  }

  /** Walk to `goal`, or to Moxie's bark first when he has no way of his own. Sets the hold and says so when he is stopped. */
  private foot(goal: Vec, range: number, speed: number, dt: number): boolean {
    const r = this.rescue as DayOffRescueState;
    if (r.guide) {
      const led = this.stepWalk(r.guide, RESCUE.guideRange, speed, dt);
      if (led === 'walking') {
        r.travel = 'foot';
        r.block = null;
        return false;
      }
      // At her, or stopped short of her: either way he looks for his own way again from where he now stands.
      r.guide = null;
      this.walk = null;
    }
    const out = this.stepWalk(goal, range, speed, dt);
    if (out === 'arrived') {
      r.travel = 'foot';
      r.block = null;
      return true;
    }
    if (out === 'walking') {
      r.travel = 'foot';
      r.block = null;
      return false;
    }
    if (r.travel !== 'holding' || r.block !== out) {
      r.travel = 'holding';
      r.block = out;
      this.sayOnce(`hold:${r.stage}:${out}`, 'Tomas', `No safe way on foot from ${placeName(this.host.state.tomas.pos)}: ${WHY[out]}. Moxie, show me a way round.`, 'warn');
    }
    return false;
  }

  private sayOnce(key: string, from: string, text: string, tone: RadioMessage['tone'] = 'info'): void {
    if (this.said.has(key)) return;
    this.said.add(key);
    this.host.say(from, text, tone);
  }

  // -------------------------------------------------------------------------
  // The steps
  // -------------------------------------------------------------------------

  step(dt: number): void {
    const r = this.rescue;
    if (!r) return;
    const s = this.host.state;
    const patient = s.patient;
    if (patient && patient.carrier !== 'delivered') {
      drainPatient(patient, s.weather, dt);
      r.condition = patient.condition;
    }
    switch (r.stage) {
      case 'down':
        if (s.clock.shift - r.downAt >= RESCUE.overdueSeconds) this.raise('overdue');
        break;
      case 'responding':
        this.stepRideIn(dt);
        break;
      case 'approach':
        this.stepApproach(dt);
        break;
      case 'stabilizing':
        this.stepStabilize(dt);
        break;
      case 'packaging':
        this.stepPackage(dt);
        break;
      case 'hauling':
        this.stepHaul(dt);
        break;
      case 'transport':
        this.stepTransport(dt);
        break;
      case 'handed-off':
        this.timer -= dt;
        if (this.timer <= 0) this.host.endDay(`${r.summary}. Tomas brought them down on the sled to the Base Aid Station.`);
        break;
    }
    this.carry();
    this.words();
  }

  private stepRideIn(dt: number): void {
    const r = this.rescue as DayOffRescueState;
    const s = this.host.state;
    const t = s.tomas;
    const closures = this.closures();
    if (this.roadChanged(closures)) {
      const nav = this.roadIn(closures);
      if (nav) this.takeRoad(nav, closures);
      else {
        this.host.say('Tomas', `The route ahead has been shut. Leaving the snowmobile at ${placeName(t.pos)} and coming on foot.`, 'warn');
        this.park({ pos: { ...t.pos }, name: placeName(t.pos) });
        return;
      }
    }
    const from = t.pos;
    const arrived = followPath(t, RESCUE.rideSpeed, dt);
    r.distance.ridden += dist(from, t.pos);
    r.remaining = remainingPath(t);
    if (!arrived) return;
    this.park({ pos: { ...t.pos }, name: placeName(t.pos) });
    if (dist(t.pos, r.at) > RESCUE.reach) this.host.say('Tomas', `Off the snowmobile at ${r.parked?.name}. On foot to the Lead with the sled.`, 'info');
  }

  private stepApproach(dt: number): void {
    const r = this.rescue as DayOffRescueState;
    const s = this.host.state;
    const t = s.tomas;
    r.remaining = Math.max(0, dist(t.pos, r.at) - RESCUE.reach);
    if (!this.foot(r.at, RESCUE.reach, RESCUE.footSpeed, dt)) return;
    r.stage = 'stabilizing';
    r.travel = 'working';
    r.hauling = false;
    r.times.arrivedAt = s.clock.shift;
    r.remaining = 0;
    this.timer = TUNING.stabilizeStepSeconds;
    s.facts.tomasArrivedAt = s.clock.shift;
    this.host.emit({ kind: 'day-off-rescue', cue: 'responding' });
    if (dist(this.track[this.track.length - 1], t.pos) > 0.5) this.track.push({ ...t.pos });
    this.host.log('crew', `Tomas reached the Lead ${Math.round(s.clock.shift - (r.alarm?.at ?? r.downAt))} s after the alarm, from ${s.facts.tomasFrom}.`);
    this.host.say('Tomas', 'With the Lead. Breathing, and talking to me. Stabilising before we move.', 'good');
  }

  private stepStabilize(dt: number): void {
    const r = this.rescue as DayOffRescueState;
    const s = this.host.state;
    const patient = s.patient;
    if (!patient) return;
    this.timer -= dt;
    r.progress = clamp(1 - this.timer / TUNING.stabilizeStepSeconds, 0, 1);
    if (this.timer > 0) return;
    this.host.emit({ kind: 'stabilize-step', step: patient.stabilizeStep });
    this.host.toast(`Tomas: ${STABILIZE_STEPS[patient.stabilizeStep]}`, 'good');
    patient.stabilizeStep++;
    r.stabilizeStep = patient.stabilizeStep;
    r.progress = 0;
    this.timer = TUNING.stabilizeStepSeconds;
    if (patient.stabilizeStep < TUNING.stabilizeSteps) return;
    patient.stabilized = true;
    r.stage = 'packaging';
    r.times.stabilizedAt = s.clock.shift;
    this.timer = RESCUE.packageSeconds;
    s.facts.stabilizedAt = s.clock.shift;
    s.facts.vitalityAtStabilized = patient.vitality;
    this.host.log('rescue', `Tomas stabilised the Lead. Condition: ${patient.condition.toLowerCase()}.`);
  }

  private stepPackage(dt: number): void {
    const r = this.rescue as DayOffRescueState;
    const s = this.host.state;
    const patient = s.patient;
    if (!patient) return;
    this.timer -= dt;
    r.progress = clamp(1 - this.timer / RESCUE.packageSeconds, 0, 1);
    if (this.timer > 0) return;
    patient.carrier = 'sled';
    r.progress = 0;
    r.times.packagedAt = s.clock.shift;
    r.stage = 'hauling';
    r.hauling = true;
    r.travel = 'foot';
    this.walk = null;
    this.roadOnFoot = false;
    this.retryAt = 0;
    s.tomas.state = 'transport';
    this.host.log('rescue', 'Tomas packaged the Lead in the rescue sled.');
    this.host.say('Tomas', r.parked && dist(r.parked.pos, s.tomas.pos) > RESCUE.reach
      ? `Lead is packaged. Pulling the sled out by hand to the snowmobile at ${r.parked.name}.`
      : 'Lead is packaged in the sled.', 'good');
  }

  /** Back along his own track to the snowmobile; or, with none, by hand to the nearest open road and down it. */
  private stepHaul(dt: number): void {
    const r = this.rescue as DayOffRescueState;
    const s = this.host.state;
    const t = s.tomas;
    if (r.parked) {
      r.remaining = dist(t.pos, r.parked.pos);
      if (!this.haulTo(r.parked.pos, dt)) return;
      this.timer = RESCUE.hitchSeconds;
      r.stage = 'transport';
      r.travel = 'working';
      r.remaining = 0;
      return;
    }
    if (this.roadOnFoot) {
      const from = t.pos;
      const closures = this.closures();
      if (this.roadChanged(closures)) {
        this.roadOnFoot = false;
        return;
      }
      const arrived = followPath(t, RESCUE.haulSpeed, dt);
      r.distance.hauled += dist(from, t.pos);
      r.remaining = remainingPath(t);
      if (arrived) this.deliver();
      return;
    }
    if (s.clock.shift < this.retryAt) return;
    const closures = this.closures();
    if (!this.roadStart || this.roadChanged(closures)) {
      const nav = this.road(NODES.aid, 'aid', closures);
      this.plannedRound = closures.map((c) => c.edgeId).join();
      this.roadStart = nav.reachable ? { ...(nav.path[0] ?? t.pos) } : null;
      if (!this.roadStart) {
        this.holdForRoad();
        return;
      }
    }
    r.remaining = dist(t.pos, this.roadStart);
    if (!this.foot(this.roadStart, RESCUE.guideRange, RESCUE.haulSpeed, dt)) return;
    // On the road: its own line the rest of the way, by hand.
    const again = this.road(NODES.aid, 'aid', closures);
    this.roadStart = null;
    if (!again.reachable) {
      this.holdForRoad();
      return;
    }
    this.takeRoad(again, closures);
    this.roadOnFoot = true;
    this.sayOnce('road-by-hand', 'Tomas', 'On the patrol route with the sled. No snowmobile: I am pulling the Lead down to the Base Aid Station by hand.', 'info');
  }

  /** Pull the sled to where the snowmobile is: the reverse of the track he walked in on, and a fresh checked way if that is shut. */
  private haulTo(goal: Vec, dt: number): boolean {
    const r = this.rescue as DayOffRescueState;
    const t = this.host.state.tomas;
    if (dist(t.pos, goal) <= 1) return true;
    if (this.track.length === 0) return this.foot(goal, RESCUE.guideRange, RESCUE.haulSpeed, dt);
    let budget = RESCUE.haulSpeed * dt;
    while (budget > 1e-6 && this.track.length > 0) {
      const to = this.track[this.track.length - 1];
      const gap = dist(t.pos, to);
      if (gap < 0.001) {
        this.track.pop();
        continue;
      }
      const stride = Math.min(gap, budget);
      const dir = normalize(sub(to, t.pos));
      const next = stride >= gap ? { ...to } : add(t.pos, scale(dir, stride));
      if (leadSegmentBlock(t.pos, next, this.open)) {
        // Shut since he walked it: the track is no use, and the way is found again from here.
        this.track = [];
        return false;
      }
      this.walked(next, dir);
      budget -= stride;
      if (stride >= gap) this.track.pop();
    }
    r.travel = 'foot';
    r.block = null;
    return dist(t.pos, goal) <= 1;
  }

  private holdForRoad(): void {
    const r = this.rescue as DayOffRescueState;
    r.travel = 'holding';
    r.block = 'no-route';
    this.retryAt = this.host.state.clock.shift + RESCUE.retry;
    this.sayOnce(`no-route:${r.stage}`, 'Tomas', 'Every patrol route to the Base Aid Station is shut. Holding here with the Lead, sheltered, until one opens.', 'warn');
  }

  private stepTransport(dt: number): void {
    const r = this.rescue as DayOffRescueState;
    const s = this.host.state;
    const t = s.tomas;
    const closures = this.closures();
    if (r.times.hitchedAt === null) {
      this.timer -= dt;
      r.progress = clamp(1 - this.timer / RESCUE.hitchSeconds, 0, 1);
      if (this.timer > 0) return;
      r.progress = 0;
      r.times.hitchedAt = s.clock.shift;
      r.parked = null;
      r.hauling = false;
      this.walk = null;
      this.plannedRound = '\u0000';
      this.retryAt = 0;
      this.host.say('Tomas', 'Sled is hitched. Riding the Lead down to the Base Aid Station.', 'info');
    }
    if (this.roadChanged(closures) || r.travel === 'holding') {
      if (s.clock.shift < this.retryAt) return;
      const nav = this.road(NODES.aid, 'aid', closures);
      if (!nav.reachable || nav.offRoute > RESCUE.mountReach) {
        this.holdForRoad();
        return;
      }
      this.takeRoad(nav, closures);
      r.travel = 'snowmobile';
      r.block = null;
    }
    const from = t.pos;
    const arrived = followPath(t, RESCUE.sledSpeed, dt);
    r.distance.sledded += dist(from, t.pos);
    r.remaining = remainingPath(t);
    if (arrived) this.deliver();
  }

  /** At the receiving door, and nowhere else: the same place a sled towed by hand has always been handed over. */
  private deliver(): void {
    const r = this.rescue as DayOffRescueState;
    const { host } = this;
    const s = host.state;
    const t = s.tomas;
    const patient = s.patient;
    if (!patient || dist(t.pos, NODES.aid) > EVAC.deliverRange) {
      this.holdForRoad();
      return;
    }
    patient.carrier = 'delivered';
    r.stage = 'handed-off';
    r.travel = 'posted';
    r.block = null;
    r.hauling = false;
    r.remaining = 0;
    r.times.deliveredAt = s.clock.shift;
    r.condition = patient.condition;
    this.timer = RESCUE.wrapSeconds;
    this.roadOnFoot = false;
    s.facts.evacMode = 'sled';
    s.facts.deliveredAt = s.clock.shift;
    s.facts.vitalityAtDelivery = patient.vitality;
    t.state = 'posted';
    t.post = 'aid';
    t.path = [];
    t.pathIndex = 0;
    t.status = `Standing by at the ${NODE_NAMES.aid}`;
    host.emit({ kind: 'day-off-rescue', cue: 'handoff' });
    host.emit({ kind: 'delivered', mode: 'sled' });
    host.log('evac', `The Lead handed off at the ${NODE_NAMES.aid} by Tomas and the sled. Condition: ${patient.condition}.`);
    host.say('Tomas', `The Lead is with the ${NODE_NAMES.aid}. Condition ${patient.condition.toLowerCase()}. Handed off.`, 'good');
  }

  /** The sled follows whoever pulls it on a rope; the Lead is wherever the sled is. */
  private carry(): void {
    const s = this.host.state;
    const patient = s.patient;
    if (!patient) return;
    if (patient.carrier === 'sled') {
      const t = s.tomas;
      const gap = dist(patient.pos, t.pos);
      if (gap > RESCUE.rope) patient.pos = add(t.pos, scale(sub(patient.pos, t.pos), RESCUE.rope / gap));
    }
    const p = s.player;
    if (dist(p.pos, patient.pos) > 0.001) {
      p.facing = normalize(sub(patient.pos, p.pos));
      p.pos = { ...patient.pos };
      if (p.ride) p.ride.pos = { ...patient.pos };
    }
    p.moving = false;
  }

  // -------------------------------------------------------------------------
  // The words
  // -------------------------------------------------------------------------

  private words(): void {
    const r = this.rescue;
    if (!r) return;
    const s = this.host.state;
    const t = s.tomas;
    const m = Math.round(r.remaining);
    const holding = r.travel === 'holding' && r.block;
    let status = '';
    let prompt = '';
    switch (r.stage) {
      case 'down': {
        const near = dist(s.moxie.pos, r.at) <= RESCUE.indicateRange;
        const left = Math.max(0, Math.ceil(RESCUE.overdueSeconds - (s.clock.shift - r.downAt)));
        status = `The Lead is down at ${r.place} and not answering. Radio check overdue in ${left} s`;
        prompt = near ? 'The Lead is hurt • Bark to raise the alarm' : 'Get to the Lead and bark to raise the alarm';
        break;
      }
      case 'responding':
        status = `Tomas is riding in with the sled: ${m} m by patrol route`;
        prompt = 'Stay with the Lead';
        break;
      case 'approach':
        if (r.guide) status = 'Tomas is following Moxie on foot with the sled';
        else if (holding) {
          status = `Tomas is stopped at ${placeName(t.pos)}: ${WHY[holding]}`;
          prompt = dist(s.moxie.pos, t.pos) <= RESCUE.earshot ? 'Tomas has no way on • Bark where he can walk to' : 'Tomas has no way on • Run to him and bark to lead him in';
        } else {
          status = `Tomas is on foot with the sled: ${m} m to the Lead`;
          prompt = 'Stay with the Lead';
        }
        break;
      case 'stabilizing':
        status = `Tomas is stabilising the Lead: step ${Math.min(r.stabilizeStep + 1, TUNING.stabilizeSteps)} of ${TUNING.stabilizeSteps}`;
        break;
      case 'packaging':
        status = 'Tomas is packaging the Lead in the rescue sled';
        break;
      case 'hauling':
        if (r.guide) status = 'Tomas is following Moxie with the loaded sled';
        else if (holding === 'no-route') status = 'Tomas is holding with the Lead: every patrol route to the Base Aid Station is shut';
        else if (holding) {
          status = `Tomas is stopped with the sled at ${placeName(t.pos)}: ${WHY[holding]}`;
          prompt = dist(s.moxie.pos, t.pos) <= RESCUE.earshot ? 'Tomas has no way on • Bark where he can walk to' : 'Tomas has no way on • Run to him and bark to lead him out';
        } else status = r.parked ? `Tomas is pulling the sled by hand to the snowmobile at ${r.parked.name}: ${m} m` : `Tomas is pulling the sled by hand to the Base Aid Station: ${m} m`;
        break;
      case 'transport':
        status = r.times.hitchedAt === null ? 'Tomas is hitching the sled to the snowmobile'
          : holding ? 'Tomas is holding with the Lead: every patrol route to the Base Aid Station is shut'
            : `Tomas is sledding the Lead to the Base Aid Station: ${m} m`;
        break;
      case 'handed-off':
        status = `The Lead is with the Base Aid Station. Condition: ${r.condition.toLowerCase()}`;
        break;
    }
    r.status = status;
    r.prompt = prompt;
    if (r.stage !== 'down' && r.stage !== 'handed-off') t.status = status.replace(/^Tomas is /, '').replace(/^./, (c) => c.toUpperCase());
    s.control.leadStatus = r.stage === 'handed-off' ? 'The Lead is with the Base Aid Station' : s.patient?.carrier === 'sled' ? 'The Lead is in the rescue sled' : 'The Lead is down and cannot move';
  }
}
