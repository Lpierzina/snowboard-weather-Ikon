// A serious fall on a day off, and the rescue that follows it.
//
// The hazards are the ones the mountain already has: the trunks, boulders, rock, ribs and cliff bands a rider can hit,
// and whatever drop the riding physics reports a landing from. A hit hard enough to be more than a tumble leaves the
// Lead where they fell. Moxie is never hurt: she is the one the player has from then on.
//
// Nothing here moves anybody by setting a position. Tomas rides the patrol route graph the Operations Map and the
// signs use, round whatever is shut, to the nearest point of it; walks the rest across ground checked the way the
// Lead's own answer to Moxie is checked; does the stabilising and the packaging himself; pulls the sled back to the
// snowmobile by hand over the track he walked in on; and rides the graph to the Base Aid Station.
//
// There is always a next thing for him to do. With no road he walks, and with no road down he pulls the sled the
// whole way by hand. With no checked way on foot he stops, says so, and follows Moxie's bark one leg at a time; left
// to himself he works out a longer way round across open ground. Only when open ground does not join him to where
// he has to be does Dispatch clear him across a closure, and then by name: the one closed sector the way needs, for
// this rescue, on foot, said on the radio and logged. Never out of bounds, and never a slope that is still sliding.
// A closure is not otherwise crossed by anybody. He never waits for a road to open.
//
// A slide is somebody else's to model: the release, its flow and where it carries the Lead. It says when it has
// caught them (`caught`) and when it has let go of them (`buried`). From there the search is here. Where the Lead is
// goes into the mission's hidden truth with a scent of its own, so the played Moxie finds them the way she finds
// anybody: nose down, working the scent, digging where it is strongest. Her alert is where Tomas goes; with none he
// goes to where the Lead was last seen. He probes out to a strike, digs, and only then has a patient to stabilise.

import type { LeadResponseBlock } from './control';
import type { TrafficClearance } from './day-off-traffic';
import { EVAC, VITALITY, conditionOf, drainPatient } from './evacuation';
import { footRoute } from './foot-route';
import type { FootPoint } from './foot-route';
import type { Vec } from './geometry';
import { add, clamp, dist, length, normalize, pointInPolygon, scale, sub } from './geometry';
import { DIG, PROBE } from './search';
import type { MoxieTruth } from './search';
import { LEAD_WALK, leadGroundBlock, leadSegmentBlock, lookBlock, planLeadRoute } from './lead-response';
import type { GroundOpen } from './lead-response';
import { STABILIZE_STEPS, TUNING } from './mission';
import { OBSTACLE, moveThrough, wayAround } from './obstacles';
import type { HitKind } from './obstacles';
import { EDGES, NODES, NODE_NAMES, ZONES, edgeAllows, zoneAt } from './resort';
import type { NodeId, ZoneId } from './resort';
import { RIDE_RULES } from './riding';
import type { RideResult } from './riding';
import { followPath, remainingPath } from './routes';
import type { Surface } from './snow';
import { TOUR } from './tour';
import { placeName } from './tour-terrain';
import type { Condition, MissionState, PatientState, RadioMessage, Result, SimEvent, TimelineEntry } from './types';
import { OK, no } from './types';
import { navigate, nodeTarget, routeClosures } from './wayfinding';
import type { NavReadout, RouteClosure } from './wayfinding';
import { metres } from './units';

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
  /** Stopped with no way on, he gives Moxie this long to show him one before he works out a longer way round himself. */
  holdSeconds: 6,
  /** How near each turn of a longer way round he comes before making for the next. */
  wayReach: 6,
  /** Pulling the sled by hand to the Base Aid Station, he is there this far inside its receiving range. */
  doorMargin: 20,
  /** Probing out to a strike: a probe every `PROBE.cooldown`, a strike's width apart. */
  probeSpeed: PROBE.strike / PROBE.cooldown,
  /** How far from a buried rider their scent comes up through the debris, and how far off Moxie's alert point is. */
  scentOffset: 10,
  alertOffset: 24,
  /** Tomas on the snowmobile, on foot, pulling a loaded sled by hand, and riding with it: the patrol's own figures. */
  rideSpeed: TUNING.tomasSpeed,
  footSpeed: TUNING.tomasFootSpeed,
  haulSpeed: TOUR.haulSpeed,
  sledSpeed: TOUR.sledSpeed,
  /** Further than this from a patrol route, he has no snowmobile to get on. */
  mountReach: 60,
  packageSeconds: 3,
  hitchSeconds: 1.5,
  /** The sled rides this far behind whoever pulls it, along the line they took. */
  rope: 40,
  /** His walked track is kept a point every this many metres, close enough to be the steps he took, to pull the sled back out along. */
  crumb: 2,
  wrapSeconds: 2.5,
} as const;

/** What a rider can hit, or come down off. `edge` and `bush` are never serious. */
export type HazardKind = HitKind | 'drop';
export type RescueCause = 'tree' | 'tree-well' | 'rock' | 'cliff' | 'drop' | 'structure' | 'avalanche';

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
export type RideOutcome = Omit<RideResult, 'landing'> & {
  landing?: { quality: 'clean' | 'rough' | 'fall'; height: number; impact: number; drop?: number };
};

const CAUSE: Record<RescueCause, string> = {
  tree: 'hit a tree at speed',
  'tree-well': 'went into a tree well at speed',
  rock: 'hit rock at speed',
  cliff: 'went into a cliff band at speed',
  drop: 'came down hard off a drop',
  structure: 'hit a wall at speed',
  avalanche: 'was caught and buried in a slide',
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

export type RescueStage = 'caught' | 'buried' | 'down' | 'responding' | 'approach' | 'probing' | 'digging' | 'extricating' | 'stabilizing' | 'packaging' | 'hauling' | 'transport' | 'handed-off';
export type RescueBlock = LeadResponseBlock;

export interface DayOffRescueState {
  stage: RescueStage;
  cause: RescueCause;
  /** What happened, as the radio and the debrief say it. */
  summary: string;
  /**
   * Where the Lead fell, and what that place is called. They stay there until they are in the sled. For a burial it
   * is where the crew is working from: where the Lead was last seen, then Moxie's indication, then where they were dug out.
   */
  at: Vec;
  place: string;
  /** The slope that slid, for a burial. */
  slideZone: ZoneId | null;
  /** Moxie has alerted on the buried Lead. */
  located: boolean;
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
  times: { rolledAt: number | null; parkedAt: number | null; arrivedAt: number | null; dugOutAt: number | null; stabilizedAt: number | null; packagedAt: number | null; hitchedAt: number | null; deliveredAt: number | null };
  /** Metres Tomas covered each way: riding in, on foot, pulling the sled by hand, and riding out with it. */
  distance: { ridden: number; walked: number; hauled: number; sledded: number };
  /** Times he followed Moxie's bark because he had no way of his own. */
  guided: number;
  /**
   * The closed sectors Dispatch cleared him across on foot, for this rescue only, because open ground did not join
   * him to where he had to be. Empty on a rescue that crossed no closure.
   */
  authorized: ZoneId[];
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
  /**
   * The hidden side of a burial, kept with the rest of the mission's hidden truth: put someone under the snow, run
   * the clock on them, record Moxie's find, say where they are (for the rules only), and bring them out as the patient.
   */
  bury(truth: { name: string; buried: Vec; scent: Vec; alertPoint: Vec }): number;
  stepBuried(dt: number): void;
  located(id: number): void;
  buriedAt(id: number): Vec | null;
  unbury(id: number, pos: Vec): PatientState | null;
  mark(kind: 'strike', center: Vec, radius: number, label: string, personId: number): void;
  endDay(reason: string): void;
}

const SEARCH = 'Search the debris • Focus for scent, Investigate where it is strongest';

const WHY: Record<RescueBlock, string> = {
  closure: 'closed terrain is in the way',
  bounds: 'it is past the edge of the patrol area',
  obstacle: 'rock is in the way',
  'no-progress': 'the timber is too thick to get the sled through',
  transport: 'he is not on foot',
  patient: 'he is with the patient',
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
  private timer = 0;
  /** Pulling out along the road by hand, with no snowmobile: the road's line. */
  private roadOnFoot = false;
  /** No road leads down at all: he is pulling the sled across the snow to the Base Aid Station. */
  private byHand = false;
  /** The longer way round he is on, the places on it that turned out not to be walkable to, and when he was stopped. */
  private long: { goal: Vec; range: number; points: FootPoint[]; i: number } | null = null;
  private readonly banned = new Set<number>();
  private heldSince: number | null = null;
  /** The slide that took the Lead, and once it has let go of them, who they are in the hidden truth and what Moxie can find of them. */
  private burial: { zoneId: ZoneId; id: number | null; scent: Vec; alertPoint: Vec } | null = null;
  private parkedChecked = false;
  /** Places he left the snowmobile and found no way on from on foot at all. */
  private deadEnds: Vec[] = [];
  /** The line the sled is being pulled along: where it is now, then each place Tomas has been since, oldest first. */
  private wake: Vec[] = [];
  /** Where he is pulling the sled to, to get on a road: the nearest point of one that leads to the Base Aid Station. */
  private roadStart: Vec | null = null;
  private readonly said = new Set<string>();

  constructor(private readonly host: RescueHost) {}

  private get rescue(): DayOffRescueState | null {
    return this.host.state.dayOff?.rescue ?? null;
  }

  /** Reserve only the active response, not every road the crew could have considered. */
  trafficClearance(): TrafficClearance | null {
    const r = this.rescue;
    if (!r || r.stage === 'handed-off') return null;
    const { tomas, patient } = this.host.state;
    const routes: Vec[][] = [];
    if (tomas.pathIndex < tomas.path.length) routes.push([tomas.pos, ...tomas.path.slice(tomas.pathIndex)]);
    if (this.long) routes.push([tomas.pos, ...this.long.points.slice(this.long.i).map((p) => p.pos)]);
    else if (this.walk?.via) routes.push([tomas.pos, this.walk.via]);
    return {
      site: patient?.pos ?? r.at,
      responders: r.alarm ? [tomas.pos, ...(r.parked ? [r.parked.pos] : [])] : [],
      routes,
    };
  }

  /**
   * Ground Tomas may stand on: the crew's rule; a sector Dispatch has cleared him across for this rescue; and the
   * debris of the slope that took the Lead, once it has stopped sliding. Rock and the map edge are never his to cross.
   */
  private readonly open: GroundOpen = (p) => {
    if (this.host.crewGroundOpen(p)) return true;
    const id = zoneAt(p)?.id;
    if (!id) return false;
    return this.rescue?.authorized.includes(id) || (this.burial?.zoneId === id && !this.sliding(id));
  };

  private sliding(id: ZoneId): boolean {
    return this.host.state.slides.some((slide) => slide.zoneId === id);
  }

  /** The closed sectors Dispatch could clear him across if the way needed one: managed ground only, and nothing still sliding. */
  private clearable(): ZoneId[] {
    const zones = this.host.state.zones;
    const r = this.rescue;
    return (Object.keys(ZONES) as ZoneId[]).filter((id) => ZONES[id].kind === 'managed' && zones[id].status !== 'open' && !this.sliding(id) && !r?.authorized.includes(id));
  }

  // -------------------------------------------------------------------------
  // The fall
  // -------------------------------------------------------------------------

  /** One ride step of the Lead's, with their speed and heading from before it. True when it was a serious fall. */
  observeRide(before: { speed: number; heading: number }, out: RideOutcome): boolean {
    const hazard = hazardOf(out, before);
    return hazard !== null && this.report(hazard).ok;
  }

  /** Whether anything can happen to the Lead at all: once a day, and never on a lift. `riding` asks for them to be the one being played. */
  private checkLead(riding: boolean): string | null {
    const s = this.host.state;
    if (s.phase !== 'day-off' || !s.dayOff) return 'Not on a day off';
    if (s.dayOff.rescue) return 'The Lead is already down';
    if (this.host.leadInTransit()) return riding ? 'The Lead is not riding' : 'The Lead is on a lift';
    return riding && s.control.owner !== 'lead' ? 'The Lead is not riding' : null;
  }

  checkReport(report: HazardReport): string | null {
    return this.checkLead(true) ?? (seriousCause(report, this.host.surfaceAt(this.host.state.player.pos)) ? null : 'Not a serious fall');
  }

  /** The only way a serious fall starts: something the Lead hit, or came down off, and how hard. */
  report(report: HazardReport): Result {
    const reason = this.checkReport(report);
    if (reason) return no(reason);
    const { host } = this;
    const s = host.state;
    const p = s.player;
    const cause = seriousCause(report, host.surfaceAt(p.pos)) as RescueCause;
    // Harder than the least that counts leaves less in reserve. Never below a fall somebody is carried down from.
    const vitality = clamp(VITALITY.start * 0.86 - (report.impact - RESCUE.seriousImpact) * 0.5, 55, VITALITY.start * 0.86);
    s.patient = {
      personId: -1, name: 'The Lead', pos: { ...p.pos }, vitality, condition: conditionOf(vitality),
      stabilizeStep: 0, stabilized: false, carrier: 'snow',
    };
    const r = this.begin('down', cause, p.pos, report.impact, null, conditionOf(vitality));
    host.log('rescue', `${r.summary} and did not get up.`);
    host.toast('The Lead is down and not getting up. You have Moxie.', 'warn');
    host.say('Dispatch', 'Lead, radio check. … Lead, radio check.', 'warn');
    this.words();
    return OK;
  }

  checkCaught(zoneId: ZoneId): string | null {
    const s = this.host.state;
    return this.checkLead(false) ?? (s.slides.some((slide) => slide.zoneId === zoneId) || s.debris.some((d) => d.zoneId === zoneId) ? null : `Nothing has slid in ${ZONES[zoneId].name}`);
  }

  /**
   * A slide of `zoneId` has reached the Lead and taken them with it: riding, or standing waiting while the player
   * has Moxie. The day stops round them as it does for a fall, and the player has Moxie. Whoever models the slide
   * carries the Lead down it from here, by moving them: this does not.
   */
  caught(zoneId: ZoneId): Result {
    const reason = this.checkCaught(zoneId);
    if (reason) return no(reason);
    const { host } = this;
    const zone = ZONES[zoneId].name;
    host.state.patient = null;
    this.begin('caught', 'avalanche', host.state.player.pos, 0, zoneId, conditionOf(VITALITY.start));
    host.log('rescue', `${zone} released with the Lead on it. The Lead was caught and carried down.`);
    host.toast(`${zone} slid with the Lead on it. You have Moxie.`, 'warn');
    host.say('Dispatch', `Slide in ${zone}. Lead, radio check. … Lead, radio check.`, 'warn');
    this.words();
    return OK;
  }

  /**
   * The slide has stopped and the Lead is under it where it left them: where they are now. Nobody is on the snow to
   * see. Their scent comes up a little way off, on ground a dog can stand on, as it does for anyone buried.
   */
  buried(): Result {
    const r = this.rescue;
    const burial = this.burial;
    if (!r || !burial || r.stage !== 'caught') return no('The Lead is not in a slide');
    const { host } = this;
    const s = host.state;
    const under = { ...s.player.pos };
    const debris = ZONES[burial.zoneId].debrisPolygon;
    // Downhill first, then round the compass: the first way that stays on the debris, else the first that can be stood on.
    const ways = [0, 1, -1, 2, -2, 3, -3, 4].map((k) => ({ x: Math.sin((k * Math.PI) / 4), y: Math.cos((k * Math.PI) / 4) }));
    const stands = (way: Vec): boolean => !leadGroundBlock(add(under, scale(way, RESCUE.alertOffset)), this.open);
    const way = ways.find((w) => stands(w) && pointInPolygon(add(under, scale(w, RESCUE.alertOffset)), debris)) ?? ways.find(stands) ?? ways[0];
    burial.scent = add(under, scale(way, RESCUE.scentOffset));
    burial.alertPoint = add(under, scale(way, RESCUE.alertOffset));
    burial.id = host.bury({ name: 'The Lead', buried: under, scent: burial.scent, alertPoint: burial.alertPoint });
    r.stage = 'buried';
    r.downAt = s.clock.shift;
    host.log('rescue', `The ${ZONES[burial.zoneId].name} slide stopped. The Lead did not come out of it.`);
    host.toast('The slide has stopped and the Lead is under it. Find them: Focus for scent.', 'warn');
    this.words();
    return OK;
  }

  /** What the played Moxie can find: the buried Lead's scent, until she has alerted on it. Nothing once they are out. */
  scent(): MoxieTruth | null {
    const r = this.rescue;
    const burial = this.burial;
    if (!r || !burial || burial.id === null || r.located || this.host.state.patient) return null;
    return { targets: [{ id: burial.id, scent: burial.scent, alertPoint: burial.alertPoint }], clues: [] };
  }

  /**
   * Moxie has alerted on the buried Lead, and her mark is on the snow. It raises the alarm if nobody has, and it is
   * where Tomas goes: on his way, or already probing out from where the Lead was last seen, he turns for it.
   */
  onAlert(id: number): void {
    const r = this.rescue;
    const burial = this.burial;
    if (!r || !burial || burial.id !== id || r.located || this.host.state.patient) return;
    this.host.located(id);
    r.located = true;
    r.at = { ...burial.alertPoint };
    r.place = placeName(r.at);
    r.guide = null;
    this.walk = null;
    this.endLong();
    if (!r.alarm) {
      this.raise('moxie');
      return;
    }
    this.host.log('rescue', `Moxie alerted on the ${ZONES[burial.zoneId].name} debris at ${r.place}, ${Math.round(this.host.state.clock.shift - r.downAt)} s after the slide stopped.`);
    this.host.say('Tomas', `Copy Moxie’s alert at ${r.place}. Coming to her mark.`, 'info');
    if (r.stage === 'responding') this.plannedRound = '\u0000';
    else if (r.stage === 'probing') {
      r.stage = 'approach';
      r.travel = 'foot';
    }
  }

  private begin(stage: 'down' | 'caught', cause: RescueCause, at: Vec, impact: number, slideZone: ZoneId | null, condition: Condition): DayOffRescueState {
    const { host } = this;
    const s = host.state;
    const p = s.player;
    const place = placeName(at);
    p.moving = false;
    p.moveTarget = null;
    p.channel = null;
    const r: DayOffRescueState = {
      stage, cause, summary: `The Lead ${CAUSE[cause]} ${slideZone ? `in ${ZONES[slideZone].name}` : `at ${place}`}`, at: { ...at }, place, slideZone, located: false, impact,
      downAt: s.clock.shift, alarm: null, travel: 'posted', block: null, parked: null, guide: null, hauling: false,
      stabilizeStep: 0, progress: 0, remaining: 0, status: '', prompt: '',
      times: { rolledAt: null, parkedAt: null, arrivedAt: null, dugOutAt: null, stabilizedAt: null, packagedAt: null, hitchedAt: null, deliveredAt: null },
      distance: { ridden: 0, walked: 0, hauled: 0, sledded: 0 },
      guided: 0, authorized: [], condition,
    };
    s.dayOff!.rescue = r;
    this.burial = slideZone ? { zoneId: slideZone, id: null, scent: { ...at }, alertPoint: { ...at } } : null;
    this.walk = null;
    this.track = [];
    this.roadOnFoot = false;
    this.byHand = false;
    this.roadStart = null;
    this.deadEnds = [];
    this.wake = [];
    this.parkedChecked = false;
    this.endLong();
    this.said.clear();
    s.waypoint = null;
    host.handToMoxie();
    host.emit({ kind: 'day-off-rescue', cue: 'incident' });
    return r;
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
    if (r.travel !== 'holding' || (r.stage !== 'approach' && r.stage !== 'hauling')) return;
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
    this.long = null;
    this.heldSince = null;
    this.host.say('Tomas', 'I hear you, Moxie. Coming to you.', 'info');
  }

  private raise(by: 'moxie' | 'overdue'): void {
    const r = this.rescue as DayOffRescueState;
    const { host } = this;
    const s = host.state;
    r.alarm = { by, at: s.clock.shift };
    s.facts.dispatchAt = s.clock.shift;
    if (this.burial) {
      const zone = ZONES[this.burial.zoneId].name;
      if (by === 'moxie') {
        host.log('rescue', `Moxie alerted on the ${zone} debris at ${r.place}, ${Math.round(s.clock.shift - r.downAt)} s after the slide stopped.`);
        host.say('Dispatch', `Moxie has alerted on the ${zone} debris. Tomas, go to her mark with the sled and a shovel.`, 'warn');
      } else {
        host.log('rescue', `No answer from the Lead after ${zone} slid. Dispatch sent Tomas to where they were last seen, at ${r.place}.`);
        host.say('Dispatch', `No answer from the Lead since ${zone} slid. Tomas, go to where they were last seen, at ${r.place}.`, 'warn');
      }
    } else if (by === 'moxie') {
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

  private road(to: Vec, node: NodeId | null, closures: readonly RouteClosure[], from: Vec = this.host.state.tomas.pos): NavReadout {
    return navigate({ pos: from, facing: this.host.state.tomas.facing, mode: 'snowmobile', target: node ? nodeTarget(node) : { name: 'the Lead', pos: to, node: null }, closures });
  }

  /**
   * The road in: as near the Lead as the open roads go, to somewhere the rest can be walked from. First choice is the
   * nearest point of the patrol routes, then the junctions nearest the Lead; each is taken if the walk from it is
   * straight or one turn, then if there is a longer way round over open ground, then if there is one across a
   * closure. With none of those, and `anyway` set, he still rides as near as he can stand and waits there for the
   * ground to change. Null when he is off the roads himself, or no open road takes him anywhere of use.
   */
  private roadIn(closures: readonly RouteClosure[], anyway = true): NavReadout | null {
    const r = this.rescue as DayOffRescueState;
    const t = this.host.state.tomas;
    const nearest = this.road(r.at, null, closures);
    if (nearest.offRoute > RESCUE.mountReach) return null;
    const blocked = new Set(closures.map((c) => c.edgeId));
    const junctions = (Object.keys(NODES) as NodeId[])
      .filter((id) => EDGES.some((e) => edgeAllows(e, 'snowmobile') && !blocked.has(e.id) && (e.a === id || e.b === id)))
      .sort((a, b) => dist(NODES[a], r.at) - dist(NODES[b], r.at) || (a < b ? -1 : 1))
      .slice(0, 8);
    const endOf = (nav: NavReadout): Vec => nav.path[nav.path.length - 1] ?? t.pos;
    const options = [nearest, ...junctions.map((id) => this.road(NODES[id], id, closures))]
      .filter((nav) => nav.reachable && dist(endOf(nav), r.at) < dist(t.pos, r.at) - RESCUE.mountReach
        && !this.deadEnds.some((d) => dist(d, endOf(nav)) <= RESCUE.mountReach));
    for (const option of options.slice(0, 5)) {
      const end = endOf(option);
      if (leadGroundBlock(end, this.open)) continue;
      if (dist(end, r.at) <= RESCUE.reach || !planLeadRoute(end, r.at, RESCUE.reach, this.open).block) return option;
    }
    const clearable = this.clearable();
    const acrossClosure: GroundOpen = (p) => this.open(p) || clearable.includes(zoneAt(p)?.id as ZoneId);
    for (const open of clearable.length > 0 ? [this.open, acrossClosure] : [this.open]) {
      for (const option of options) if (footRoute(endOf(option), r.at, RESCUE.reach, open)) return option;
    }
    return (anyway && options.find((option) => !leadGroundBlock(endOf(option), this.open))) || null;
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
    // No road takes him nearer: the snowmobile stays where it is, and he pulls the sled in by hand.
    host.say('Tomas', `No open patrol route gets me nearer than ${from}. Leaving the snowmobile here and coming on foot with the sled.`, 'warn');
    this.park(this.road(r.at, null, closures).offRoute > RESCUE.mountReach ? null : { pos: { ...t.pos }, name: from });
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
    if (r.stage === 'hauling') r.distance.hauled += moved;
    else {
      r.distance.walked += moved;
      if (dist(this.track[this.track.length - 1], next) >= RESCUE.crumb) this.track.push({ ...next });
    }
  }

  /**
   * Walk to `goal`: to Moxie's bark first when she has shown him a way, along the longer way round when he is on one,
   * and straight otherwise. Stopped, he says so and holds for her; after `holdSeconds` he finds the longer way himself.
   */
  private foot(goal: Vec, range: number, speed: number, dt: number): boolean {
    const r = this.rescue as DayOffRescueState;
    const now = this.host.state.clock.shift;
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
    if (this.long && (dist(this.long.goal, goal) > 1 || this.long.range !== range)) this.endLong();
    const out = this.long ? this.stepLong(speed, dt) : this.stepWalk(goal, range, speed, dt);
    if (out === 'arrived' || out === 'walking') {
      r.travel = 'foot';
      r.block = null;
      this.heldSince = null;
      if (out === 'walking') return false;
      this.endLong();
      return true;
    }
    if (r.travel !== 'holding' || r.block !== out) {
      r.travel = 'holding';
      r.block = out;
      this.sayOnce(`hold:${r.stage}:${out}`, 'Tomas', `No safe way on foot from ${placeName(this.host.state.tomas.pos)}: ${WHY[out]}. Moxie, show me a way round.`, 'warn');
    }
    this.heldSince ??= now;
    if (now - this.heldSince >= RESCUE.holdSeconds) this.longWay(goal, range);
    return false;
  }

  /** One step along the longer way round. A turn of it he cannot walk to is struck off, and the way is worked out again from where he stands. */
  private stepLong(speed: number, dt: number): 'arrived' | 'walking' | LeadResponseBlock {
    const long = this.long as NonNullable<DayOffRescue['long']>;
    const point = long.points[long.i];
    const last = long.i === long.points.length - 1;
    const out = this.stepWalk(point.pos, last ? long.range : RESCUE.wayReach, speed, dt);
    if (out === 'walking') return out;
    if (out === 'arrived') {
      if (last) return out;
      long.i++;
      return 'walking';
    }
    if (point.cell !== null) this.banned.add(point.cell);
    const again = point.cell === null ? null : footRoute(this.host.state.tomas.pos, long.goal, long.range, this.open, this.banned);
    if (!again) {
      this.long = null;
      return out;
    }
    long.points = again;
    long.i = 0;
    this.walk = null;
    return 'walking';
  }

  /**
   * The longer way round, across ground open to crew. When there is none, open ground does not join him to where he
   * has to be, and Dispatch is asked for the least that would: see `clearance`.
   */
  private longWay(goal: Vec, range: number): void {
    const r = this.rescue as DayOffRescueState;
    const { host } = this;
    const t = host.state.tomas;
    let route = footRoute(t.pos, goal, range, this.open, this.banned);
    let crossing: ZoneId[] = [];
    if (!route) {
      this.banned.clear();
      const cleared = this.clearance(goal, range);
      if (cleared) {
        route = cleared.route;
        crossing = cleared.zones;
        const names = crossing.map((id) => ZONES[id].name).join(' and ');
        const what = host.state.patient?.carrier === 'sled' ? 'out with the sled' : host.state.patient ? 'to the Lead' : 'to the debris';
        r.authorized.push(...crossing);
        host.log('crew', `No open ground joined Tomas at ${placeName(t.pos)} to where he had to go. Dispatch cleared him across ${names} on foot, for this rescue only. Crew exposure logged.`);
        host.say('Dispatch', `Tomas, no open ground gets you ${what}. You are cleared across ${names} on foot, for this rescue and nothing else. ${names} ${crossing.length > 1 ? 'stay' : 'stays'} closed to everyone but you. Exposure logged.`, 'warn');
        host.say('Tomas', `Copy, cleared across ${names} on foot. Going in with the sled.`, 'info');
      }
    }
    this.heldSince = host.state.clock.shift;
    if (!route && this.remount()) return;
    if (!route && r.stage === 'hauling' && !r.parked && this.roadStart && !this.byHand) {
      // The road he was making for cannot be walked to at all: the aid station's own door can.
      this.roadStart = null;
      this.byHand = true;
      this.endLong();
      this.sayOnce('by-hand', 'Tomas', `No patrol route I can get the sled onto is open to the ${NODE_NAMES.aid}. I am not waiting on one: pulling the Lead down across the snow by hand.`, 'warn');
      return;
    }
    if (!route) {
      // Rock, the boundary or a slope still sliding all the way round. He looks again, and Moxie can still lead him.
      this.banned.clear();
      this.sayOnce(`no-way:${r.stage}`, 'Tomas', `I cannot find any way on foot from ${placeName(t.pos)} that I am allowed to take. Still looking. Moxie, show me one.`, 'warn');
      return;
    }
    this.long = { goal: { ...goal }, range, points: route, i: 0 };
    this.walk = null;
    if (crossing.length === 0) this.sayOnce(`long:${r.stage}`, 'Tomas', 'I have a longer way round on foot. Taking it.', 'info');
  }

  /**
   * The least Dispatch can clear him across to get him there: one closed sector, the one the goal is in first, then
   * the one he is standing by, then any other; and only if no single sector does it, the ones the way actually
   * crosses. Never the boundary, and never a slope that is still sliding.
   */
  private clearance(goal: Vec, range: number): { zones: ZoneId[]; route: FootPoint[] } | null {
    const t = this.host.state.tomas;
    const clearable = this.clearable();
    if (clearable.length === 0) return null;
    const first = [zoneAt(goal)?.id, zoneAt(t.pos)?.id];
    const order = [...clearable].sort((a, b) => (first.indexOf(a) + 1 || 9) - (first.indexOf(b) + 1 || 9));
    for (const id of order) {
      const route = footRoute(t.pos, goal, range, (p) => this.open(p) || zoneAt(p)?.id === id);
      if (route) return { zones: [id], route };
    }
    if (order.length < 2) return null;
    const route = footRoute(t.pos, goal, range, (p) => this.open(p) || order.includes(zoneAt(p)?.id as ZoneId));
    if (!route) return null;
    const crossed = new Set<ZoneId>();
    let from = t.pos;
    for (const point of route) {
      for (const f of [0.25, 0.5, 0.75, 1]) {
        const at = add(from, scale(sub(point.pos, from), f));
        const id = zoneAt(at)?.id;
        if (id && order.includes(id) && !this.open(at)) crossed.add(id);
      }
      from = point.pos;
    }
    return { zones: order.filter((id) => crossed.has(id)), route };
  }

  /**
   * No way on foot at all from where he left the snowmobile, which is still beside him: he gets back on it and rides
   * to the next nearest place the open roads go, and that place is not tried again.
   */
  private remount(): boolean {
    const r = this.rescue as DayOffRescueState;
    const { host } = this;
    const t = host.state.tomas;
    if (r.stage !== 'approach' || !r.parked || dist(t.pos, r.parked.pos) > RESCUE.reach) return false;
    this.deadEnds.push({ ...r.parked.pos });
    const closures = this.closures();
    const nav = this.roadIn(closures, false);
    if (!nav) {
      this.deadEnds.pop();
      return false;
    }
    host.say('Tomas', `No way on foot from ${r.parked.name} that I am allowed to take. Back on the snowmobile to come at it from ${placeName(nav.path[nav.path.length - 1] ?? t.pos)}.`, 'warn');
    this.takeRoad(nav, closures);
    this.endLong();
    r.stage = 'responding';
    r.travel = 'snowmobile';
    r.block = null;
    r.parked = null;
    r.hauling = false;
    t.state = 'responding';
    return true;
  }

  /** The leg he was finding a way for is over: the next one starts from the crew's own rule again. */
  private endLong(): void {
    this.long = null;
    this.banned.clear();
    this.heldSince = null;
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
    } else if (!patient && this.burial && this.burial.id !== null) this.host.stepBuried(dt);
    switch (r.stage) {
      case 'caught':
        // The slide has them, and whoever models it is moving them.
        break;
      case 'probing':
        this.stepProbe(dt);
        break;
      case 'buried':
      case 'down':
        if (s.clock.shift - r.downAt >= RESCUE.overdueSeconds) this.raise('overdue');
        break;
      case 'digging':
        this.stepDig(dt);
        break;
      case 'responding':
        this.stepRideIn(dt);
        break;
      case 'approach':
        this.stepApproach(dt);
        break;
      case 'extricating':
        this.stepTreeWell(dt);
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
    if (dist(t.pos, r.at) > RESCUE.reach) this.host.say('Tomas', `Off the snowmobile at ${r.parked?.name}. On foot ${s.patient ? 'to the Lead' : r.located ? 'to Moxie’s mark' : 'to where the Lead was last seen'} with the sled.`, 'info');
  }

  private stepApproach(dt: number): void {
    const r = this.rescue as DayOffRescueState;
    const s = this.host.state;
    const t = s.tomas;
    r.remaining = Math.max(0, dist(t.pos, r.at) - RESCUE.reach);
    if (!this.foot(r.at, RESCUE.reach, RESCUE.footSpeed, dt)) return;
    r.hauling = false;
    r.remaining = 0;
    r.travel = 'working';
    if (dist(this.track[this.track.length - 1], t.pos) > 0.5) this.track.push({ ...t.pos });
    if (r.times.arrivedAt === null) {
      r.times.arrivedAt = s.clock.shift;
      s.facts.tomasArrivedAt = s.clock.shift;
      this.host.emit({ kind: 'day-off-rescue', cue: 'responding' });
      this.host.log('crew', `Tomas reached ${s.patient ? 'the Lead' : r.place} ${Math.round(s.clock.shift - (r.alarm?.at ?? r.downAt))} s after the alarm, from ${s.facts.tomasFrom}.`);
    }
    if (!s.patient && this.burial) {
      r.stage = 'probing';
      r.progress = 0;
      this.timer = PROBE.cooldown;
      this.host.say('Tomas', r.located ? 'At Moxie’s mark. Probing out from it.' : `At ${r.place}, where the Lead was last seen. No mark to work from: probing down the debris.`, r.located ? 'info' : 'warn');
      return;
    }
    if (r.cause === 'tree-well' && r.times.dugOutAt === null) {
      r.stage = 'extricating';
      r.progress = 0;
      this.host.say('Tomas', 'At the tree well. The Lead is stuck. Clearing the snow before I move them.', 'info');
      return;
    }
    this.startStabilizing(r);
  }

  private startStabilizing(r: DayOffRescueState): void {
    r.stage = 'stabilizing';
    this.timer = TUNING.stabilizeStepSeconds;
    this.host.say('Tomas', 'With the Lead. Breathing, and talking to me. Stabilising before we move.', 'good');
  }

  private stepTreeWell(dt: number): void {
    const r = this.rescue as DayOffRescueState;
    r.progress = Math.min(1, r.progress + DIG.tomasPerSecond * dt);
    if (r.progress < 1) return;
    r.progress = 0;
    r.times.dugOutAt = this.host.state.clock.shift;
    this.host.log('rescue', `Tomas freed the Lead from the tree well at ${r.place}.`);
    this.startStabilizing(r);
  }

  /**
   * The probe, worked out from where he stands a strike's width at a time until it strikes. Each reading tells him
   * which way is nearer, as it tells anyone holding it; this walks the readings rather than playing each one out.
   */
  private stepProbe(dt: number): void {
    const r = this.rescue as DayOffRescueState;
    const { host } = this;
    const t = host.state.tomas;
    const burial = this.burial as NonNullable<DayOffRescue['burial']>;
    const under = burial.id === null ? null : host.buriedAt(burial.id);
    if (!under) return;
    this.timer = Math.max(0, this.timer - dt);
    r.remaining = Math.max(0, dist(t.pos, under) - PROBE.strike);
    if (!this.foot(under, PROBE.strike, RESCUE.probeSpeed, dt) || this.timer > 0) return;
    r.stage = 'digging';
    r.travel = 'working';
    r.progress = 0;
    r.remaining = 0;
    host.mark('strike', t.pos, PROBE.strike, 'Probe strike', burial.id as number);
    host.log('search', `Tomas got a probe strike at ${placeName(t.pos)}.`);
    host.say('Tomas', 'Strike. Digging.', 'good');
  }

  /** The shovel: his own rate, and Moxie's on top while she is close enough to be digging too. */
  private stepDig(dt: number): void {
    const r = this.rescue as DayOffRescueState;
    const { host } = this;
    const s = host.state;
    const t = s.tomas;
    const burial = this.burial as NonNullable<DayOffRescue['burial']>;
    const moxie = dist(s.moxie.pos, t.pos) <= DIG.helperRange;
    r.progress = Math.min(1, r.progress + (DIG.tomasPerSecond + (moxie ? DIG.moxiePerSecond : 0)) * dt);
    if (r.progress < 1) return;
    const under = host.buriedAt(burial.id as number);
    const patient = under && host.unbury(burial.id as number, under);
    if (!patient) return;
    r.progress = 0;
    r.at = { ...patient.pos };
    r.place = placeName(patient.pos);
    r.condition = patient.condition;
    r.times.dugOutAt = s.clock.shift;
    host.log('rescue', `Tomas dug the Lead out at ${r.place}, ${Math.round(s.clock.shift - r.downAt)} s after the slide stopped. Condition: ${patient.condition.toLowerCase()}.`);
    host.say('Tomas', 'I have the Lead. Airway is clear.', 'good');
    // The strike is within arm's reach of them; were it not, he would walk the gap before anything else.
    r.stage = 'approach';
    r.travel = 'foot';
    this.walk = null;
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
    this.byHand = false;
    this.roadStart = null;
    this.parkedChecked = false;
    s.tomas.state = 'transport';
    this.host.log('rescue', 'Tomas packaged the Lead in the rescue sled.');
    this.host.say('Tomas', r.parked && dist(r.parked.pos, s.tomas.pos) > RESCUE.reach
      ? `Lead is packaged. Pulling the sled out by hand to the snowmobile at ${r.parked.name}.`
      : 'Lead is packaged in the sled.', 'good');
  }

  /**
   * Back along his own track to the snowmobile. With no snowmobile, by hand to the nearest open road that leads to the
   * Base Aid Station and down it; and with no such road, by hand across the snow all the way to the receiving door.
   */
  private stepHaul(dt: number): void {
    const r = this.rescue as DayOffRescueState;
    const s = this.host.state;
    const t = s.tomas;
    const closures = this.closures();
    const changed = this.roadChanged(closures);
    if (r.parked && (changed || !this.parkedChecked)) {
      // Before he pulls a loaded sled back to it: can the snowmobile get anywhere from where it is?
      this.parkedChecked = true;
      this.plannedRound = closures.map((c) => c.edgeId).join();
      const out = this.road(NODES.aid, 'aid', closures, r.parked.pos);
      if (!out.reachable || out.offRoute > RESCUE.mountReach) {
        this.host.say('Tomas', `No patrol route is open from the snowmobile at ${r.parked.name} to the ${NODE_NAMES.aid}. I am leaving it.`, 'warn');
        r.parked = null;
        this.track = [];
        this.roadStart = null;
        this.byHand = false;
        this.endLong();
      }
    }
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
      if (changed) {
        this.roadOnFoot = false;
        return;
      }
      const from = t.pos;
      const arrived = followPath(t, RESCUE.haulSpeed, dt);
      r.distance.hauled += dist(from, t.pos);
      r.remaining = remainingPath(t);
      r.travel = 'foot';
      if (arrived) this.deliver();
      return;
    }
    if (changed || (!this.roadStart && !this.byHand)) {
      const nav = this.road(NODES.aid, 'aid', closures);
      this.plannedRound = closures.map((c) => c.edgeId).join();
      const start = nav.reachable ? nav.path[0] ?? t.pos : null;
      this.roadStart = start && !leadGroundBlock(start, this.open) ? { ...start } : null;
      this.byHand = !this.roadStart;
      this.endLong();
      if (this.byHand) this.sayOnce('by-hand', 'Tomas', `No patrol route I can get the sled onto is open to the ${NODE_NAMES.aid}. I am not waiting on one: pulling the Lead down across the snow by hand.`, 'warn');
    }
    if (this.byHand || !this.roadStart) {
      r.remaining = Math.max(0, dist(t.pos, NODES.aid) - EVAC.deliverRange);
      if (this.foot(NODES.aid, EVAC.deliverRange - RESCUE.doorMargin, RESCUE.haulSpeed, dt)) this.deliver();
      return;
    }
    r.remaining = dist(t.pos, this.roadStart);
    if (!this.foot(this.roadStart, RESCUE.guideRange, RESCUE.haulSpeed, dt)) return;
    // On the road: its own line the rest of the way, by hand.
    const again = this.road(NODES.aid, 'aid', closures);
    this.roadStart = null;
    if (!again.reachable) return;
    this.takeRoad(again, closures);
    this.roadOnFoot = true;
    this.sayOnce('road-by-hand', 'Tomas', `On the patrol route with the sled. No snowmobile: I am pulling the Lead down to the ${NODE_NAMES.aid} by hand.`, 'info');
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

  /** No road from here for the snowmobile: it stays where it is, and the sled goes on by hand. */
  private leaveSnowmobile(): void {
    const r = this.rescue as DayOffRescueState;
    const t = this.host.state.tomas;
    r.stage = 'hauling';
    r.parked = null;
    r.hauling = true;
    r.travel = 'foot';
    r.block = null;
    t.path = [];
    t.pathIndex = 0;
    this.walk = null;
    this.roadOnFoot = false;
    this.byHand = false;
    this.roadStart = null;
    this.endLong();
    this.host.log('crew', `The patrol route ahead of Tomas was shut at ${placeName(t.pos)}. He left the snowmobile and went on with the sled by hand.`);
    this.host.say('Tomas', `The route down is shut ahead of me at ${placeName(t.pos)}. Leaving the snowmobile and taking the sled on by hand.`, 'warn');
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
      this.host.say('Tomas', `Sled is hitched. Riding the Lead down to the ${NODE_NAMES.aid}.`, 'info');
    }
    if (this.roadChanged(closures)) {
      const nav = this.road(NODES.aid, 'aid', closures);
      if (!nav.reachable || nav.offRoute > RESCUE.mountReach) {
        this.leaveSnowmobile();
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
    if (!patient) return;
    if (dist(t.pos, NODES.aid) > EVAC.deliverRange) {
      // The road ended short of the door: the rest is by hand.
      this.leaveSnowmobile();
      this.byHand = true;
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

  /**
   * The sled follows whoever pulls it, a rope's length back along the line he actually took: it is never dragged
   * across a corner he walked round. The Lead is wherever the sled is.
   */
  private carry(): void {
    const s = this.host.state;
    const patient = s.patient;
    if (!patient) return;
    if (patient.carrier === 'sled') {
      const t = s.tomas;
      const wake = this.wake;
      if (wake.length === 0) wake.push({ ...patient.pos });
      if (dist(wake[wake.length - 1], t.pos) >= RESCUE.crumb) wake.push({ ...t.pos });
      let slack = dist(wake[wake.length - 1], t.pos) - RESCUE.rope;
      for (let i = 1; i < wake.length; i++) slack += dist(wake[i - 1], wake[i]);
      while (slack > 1e-9) {
        const next = wake.length > 1 ? wake[1] : t.pos;
        const gap = dist(wake[0], next);
        if (gap <= slack && wake.length > 1) {
          wake.shift();
          slack -= gap;
          continue;
        }
        wake[0] = gap < 1e-9 ? { ...next } : add(wake[0], scale(sub(next, wake[0]), Math.min(1, slack / gap)));
        break;
      }
      patient.pos = { ...wake[0] };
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
    const m = metres(r.remaining);
    const holding = r.travel === 'holding' && r.block;
    let status = '';
    let prompt = '';
    const zone = r.slideZone ? ZONES[r.slideZone].name : '';
    const seen = !!s.patient;
    switch (r.stage) {
      case 'caught':
        status = `${zone} has slid with the Lead on it`;
        break;
      case 'buried': {
        const left = Math.max(0, Math.ceil(RESCUE.overdueSeconds - (s.clock.shift - r.downAt)));
        status = `The Lead is under the ${zone} debris. Radio check overdue in ${left} s`;
        prompt = SEARCH;
        break;
      }
      case 'probing':
        status = r.located ? `Tomas is probing out from Moxie’s mark: ${m} m to a strike` : `Tomas is probing down the ${zone} debris with no mark to work from`;
        prompt = r.located ? 'Stay on the alert' : SEARCH;
        break;
      case 'digging': {
        const helping = dist(s.moxie.pos, t.pos) <= DIG.helperRange;
        status = `Tomas is digging at his strike: ${Math.round(r.progress * 100)}%`;
        prompt = helping ? 'Moxie is digging with Tomas' : 'Get to Tomas • Moxie digs too';
        break;
      }
      case 'down': {
        const near = dist(s.moxie.pos, r.at) <= RESCUE.indicateRange;
        const left = Math.max(0, Math.ceil(RESCUE.overdueSeconds - (s.clock.shift - r.downAt)));
        status = `The Lead is down at ${r.place} and not answering. Radio check overdue in ${left} s`;
        prompt = near ? 'The Lead is hurt • Bark to raise the alarm' : 'Get to the Lead and bark to raise the alarm';
        break;
      }
      case 'responding':
        status = `Tomas is riding in with the sled: ${m} m by patrol route`;
        prompt = seen ? 'Stay with the Lead' : r.located ? 'Hold the alert for Tomas' : SEARCH;
        break;
      case 'approach':
        if (r.guide) status = 'Tomas is following Moxie on foot with the sled';
        else if (holding) {
          status = `Tomas is stopped at ${placeName(t.pos)}: ${WHY[holding]}`;
          prompt = dist(s.moxie.pos, t.pos) <= RESCUE.earshot ? 'Tomas has no way on • Bark where he can walk to' : 'Tomas has no way on • Run to him and bark to lead him in';
        } else {
          status = `Tomas is on foot with the sled: ${m} m to ${seen ? 'the Lead' : r.located ? 'Moxie’s mark' : 'where the Lead was last seen'}`;
          prompt = seen ? 'Stay with the Lead' : r.located ? 'Hold the alert for Tomas' : SEARCH;
        }
        break;
      case 'stabilizing':
        status = `Tomas is stabilising the Lead: step ${Math.min(r.stabilizeStep + 1, TUNING.stabilizeSteps)} of ${TUNING.stabilizeSteps}`;
        break;
      case 'extricating':
        status = `Tomas is clearing snow from the tree well: ${Math.round(r.progress * 100)}%`;
        prompt = 'Keep a little space while Tomas works';
        break;
      case 'packaging':
        status = 'Tomas is packaging the Lead in the rescue sled';
        break;
      case 'hauling':
        if (r.guide) status = 'Tomas is following Moxie with the loaded sled';
        else if (holding) {
          status = `Tomas is stopped with the sled at ${placeName(t.pos)}: ${WHY[holding]}`;
          prompt = dist(s.moxie.pos, t.pos) <= RESCUE.earshot ? 'Tomas has no way on • Bark where he can walk to' : 'Tomas has no way on • Run to him and bark to lead him out';
        } else status = r.parked ? `Tomas is pulling the sled by hand to the snowmobile at ${r.parked.name}: ${m} m` : `Tomas is pulling the sled by hand to the Base Aid Station: ${m} m`;
        break;
      case 'transport':
        status = r.times.hitchedAt === null ? 'Tomas is hitching the sled to the snowmobile' : `Tomas is sledding the Lead to the Base Aid Station: ${m} m`;
        break;
      case 'handed-off':
        status = `The Lead is with the Base Aid Station. Condition: ${r.condition.toLowerCase()}`;
        break;
    }
    r.status = status;
    r.prompt = prompt;
    if (r.stage !== 'down' && r.stage !== 'buried' && r.stage !== 'caught' && r.stage !== 'handed-off') t.status = status.replace(/^Tomas is /, '').replace(/^./, (c) => c.toUpperCase());
    s.control.leadStatus = r.stage === 'handed-off' ? 'The Lead is with the Base Aid Station' : s.patient?.carrier === 'sled' ? 'The Lead is in the rescue sled' : seen ? 'The Lead is down and cannot move' : r.stage === 'caught' ? 'The Lead is in the slide' : 'The Lead is buried';
  }
}
