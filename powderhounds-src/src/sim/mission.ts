// The shift itself: "First Chair After the Storm".
//
// MissionSim owns every rule and every timer. It is plain TypeScript with no
// Phaser, DOM or browser dependency, so the same object runs under the game,
// under the tests and under a headless bot. Views read `state`, send commands,
// and drain `events` for sound and animation cues.
//
// Time only moves inside `step`, and `step` does nothing while paused. That is
// the whole pause implementation: weather, cooldowns, Moxie, the snowcat and
// the incident clock all advance from the same `dt`.

import type { Vec } from './geometry';
import { add, clamp, dist, length, normalize, pointInPolygon, scale, sub } from './geometry';
import { LEAD_RESPONSE, characterSwitchBlock, idleLeadResponse, newControlOwnership } from './control';
import type { Character, DogInput, LeadResponse, LeadResponseBlock, LeadResponsePhase } from './control';
import type { BuriedTruth, IncidentTruth } from './dispatch';
import { classifyEntry, dispatchCall, planIncident } from './dispatch';
import { droneAirborne, newDrone, planFlight, stepDroneFlight } from './drone';
import {
  AID_UNLOAD,
  CAT_BASE_NODE,
  EVAC,
  VITALITY,
  callSnowcat,
  conditionOf,
  distanceToPad,
  drainPatient,
  newHelicopter,
  newSnowcat,
  placeSnowcat,
  stepHelicopter,
  stepSnowcat,
} from './evacuation';
import type { GuestBrain } from './guests';
import { PointTracker, leadGroundBlock, leadResponseWords, leadSegmentBlock, lookBlock, planLeadRoute, LEAD_WALK } from './lead-response';
import type { GroundOpen, LeadTarget } from './lead-response';
import { countGuestsIn, createGuests, guestsNear, patrolLiftEvent, shakeGuestsIn, stepGuests } from './guests';
import { BOARD_RANGE, LIFTS, LIFT_IDS, LiftNetwork, liftAccepting, liftPosition, liftTerrainIssue } from './lifts';
import type { LiftEvent, LiftId, LiftPermission, LiftRider } from './lifts';
import type { LandmarkId, ManagedZoneId, NodeId, ZoneId } from './resort';
import {
  EDGES,
  LANDMARKS,
  MANAGED_ZONE_IDS,
  NODES,
  NODE_NAMES,
  ZONES,
  controlPointOf,
  edgeAllows,
  nearestNode,
  nearestOnNetwork,
  treelineY,
  walkable,
  zoneAt,
} from './resort';
import type { Rng } from './rng';
import { stream } from './rng';
import type { HitKind } from './obstacles';
import { OBSTACLE, moveThrough, wayAround } from './obstacles';
import { MoxiePlayer } from './moxie-player';
import type { RideInput, RideResult, RideState } from './riding';
import { slopeAt } from './relief';
import { RIDE_RULES, canPushRide, headingVec, hikeEffort, hikeSpeed, newRide, steadySpeed, stepRide, walkShare } from './riding';
import { canStartTrick, pickTrick, startTrick, trickName } from './tricks';
import { featureAhead } from './natural-features';
import { POP_SPEED } from './ride-air';
import { constrainToNetwork, findRoute, followPath } from './routes';
import type { Scenario } from './scenario';
import { createScenario } from './scenario';
import { SnowField, conditionsOf } from './snow';
import { canRockSnowmobile, haltSnowmobile, isSnowmobileDeepStuck, newSnowmobile, recoverSnowmobile, shovelSnowmobile, snowmobileSnow, stepSnowmobile, towSnowmobile } from './snowmobile';
import type { SnowmobileEvent, SnowmobileInput, SnowmobileMode } from './snowmobile';
import { sledAssist } from './snowmobile-assist';
import { sledAccess, sledAim, sledBlocksEdge, sledGroundHeight, sledSolid } from './snowmobile-ground';
import { cancelTow, checkTow, dispatchTow, planTomasReturn, stepTow, tomasWayShut, towHoldsControl } from './snowmobile-recovery';
import type { TowEvent, TowGround, TowRequest } from './snowmobile-recovery';
import { haltSnowcat, newSnowcatMotion, recoverSnowcatMotion, seatSnowcat, snowcatAssist, snowcatEngaged, snowcatHeading, stepSnowcatDrive } from './snowcat-drive';
import type { SnowcatDriveEvent, SnowcatDriveInput, SnowcatWorld } from './snowcat-drive';
import { CAT_BAY_END, catAim, catConfine, catDepth, catReach, catRecoverySpot, catSolid, shutCatRoads } from './snowcat-ground';
import type { CatRules } from './snowcat-ground';
import { holdTimberline, recordTimberlineInspection, requireTimberlineRecheck } from './timberline';
import { aidBayTarget, navigate, routeClosures } from './wayfinding';
import { patrolWeather } from './weather';
import type { MoxieBrain, MoxieContext, MoxieTruth } from './search';
import { DIG, MOXIE, PROBE, newMoxieBrain, probeReading, recallMoxie, resumeMoxie, searchPockets, sendMoxie, stepMoxie } from './search';
import type { Knowledge, SnowpackTruth } from './snowpack';
import {
  NATURAL_THRESHOLD,
  RELEASE_THRESHOLD,
  afterRelease,
  bandLabel,
  categoryOf,
  describeSurface,
  describeWeakLayer,
  estimateBand,
  instability,
} from './snowpack';
import { buildDebrief } from './scoring';
import type {
  AbilityId,
  AbilityStatus,
  DroneFlight,
  EvacMode,
  Facts,
  Interaction,
  MissionState,
  MitigationRecord,
  MotionAnalog,
  Observation,
  PatientState,
  Phase,
  RiderKind,
  RadioMessage,
  Result,
  SearchMarkerKind,
  SimEvent,
  TimelineEntry,
  ZoneState,
} from './types';
import { OK, PHASE_TRANSITIONS, no } from './types';
import { metresText } from './units';

export const TUNING = {
  budgetMinutes: 40,
  fieldMinutes: 20,
  droneMinutes: 10,
  stageMinutes: 20,
  /** Seconds between heading out and the storm pulse. */
  openingSeconds: 200,
  stormSeconds: 8,
  naturalReleaseAt: 1.2,
  incidentSlideAt: 3,
  charges: 2,
  cannonCooldown: 75,
  droneBatteries: 2,
  droneWindLimitKmh: 45,
  recheckSeconds: 5,
  tomasRecheckSeconds: 6,
  tomasSpeed: 230,
  tomasFootSpeed: 72,
  stabilizeStepSeconds: 1.2,
  stabilizeSteps: 3,
  speedFoot: 95,
  speedFootPacked: 118,
  speedFootDebris: 62,
  mountRange: 78,
  dismountSpeed: 14,
  recoveryShovelReach: 20,
  recoveryShovelSeconds: 2.4,
  recoveryShovelStroke: 0.4,
  /** The driven snowcat: how near a point of its route counts as passed, how near a destination as reached (and the middle of the unloading bay, which is small), and how long it rolls on between two points. */
  catPassAt: 34,
  catArriveAt: 12,
  catBayAt: 5,
  /** Stood in the bay by the rules, it is square to the approach within this, in radians. */
  catBaySquare: 0.05,
  catCoastSeconds: 0.3,
  /** The patrol route clearance used to audit historic route geometry. */
  snowmobileCorridor: 60,
  controlPointRange: 100,
  cannonArc: 150,
  slideSeconds: 5,
  wrapSeconds: 2.5,
  maxStep: 1 / 30,
} as const;

export const STABILIZE_STEPS = ['Sheltered from the wind', 'Wrapped warm', 'Settled and ready to move'] as const;

interface Hidden {
  zones: Record<ZoneId, SnowpackTruth>;
  knowledge: Record<ZoneId, Knowledge>;
  incident: IncidentTruth | null;
  /** Each person's reserve while still under the snow, by person id. */
  vitality: number[];
  lastProbeDistance: number | null;
  /** Whose position the current probe strike confirmed. */
  strikeId: number | null;
  /** When each person was first located, by person id. */
  locatedAt: (number | null)[];
  /** The drone has already flown the debris on this call. */
  debrisScanned: boolean;
}

/** For tests and the debrief only. Never read from a view. */
/** What a scenario changes about how the Lead rides, over the player's own input: see `leadRideStyle`. */
export type LeadRideStyle = Partial<Pick<RideInput, 'tuckBoost' | 'tuck' | 'brake' | 'brakeAmount' | 'steer' | 'carve' | 'absorb' | 'landsTricks'>>;

export interface Reveal {
  buried: Vec | null;
  scent: Vec | null;
  alertPoint: Vec | null;
  clues: Vec[];
  /** Everyone caught, in the same order as the public `people` list. The fields above describe the first of them. */
  people: { buried: Vec; scent: Vec; alertPoint: Vec }[];
  instability: Record<ZoneId, number>;
}

const COUNT_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five'];

/** How far the rescue has got, in the words dispatch uses. Empty before anyone is reported missing. */
export function rescueProgress(state: MissionState): string {
  const total = state.people.length;
  if (total === 0) return '';
  const rescued = state.people.filter((p) => p.status === 'rescued').length;
  return rescued === total ? 'All accounted for' : `${rescued} of ${total} rescued`;
}

const START = {
  player: { x: 1010, y: 4444 },
  snowmobile: { x: 1078, y: 4430 },
  moxie: { x: 978, y: 4470 },
};

const HIT_WORDS: Record<HitKind, string> = { tree: 'a tree', bush: 'a stunted spruce', boulder: 'a boulder', log: 'a fallen tree', stump: 'a stump', rock: 'the rock', cliff: 'the rock', building: 'a wall', edge: 'the boundary' };

export class MissionSim {
  readonly state: MissionState;
  protected readonly liftNetwork = new LiftNetwork();
  readonly scenario: Scenario;

  #hidden: Hidden;
  protected events: SimEvent[] = [];
  protected input: Vec = { x: 0, y: 0 };
  /** What a controller sent with the movement input: its carve axis, null when there is none, and how far down in a tuck it asks for. */
  protected carve: number | null = null;
  protected tuck = 0;
  private ridePush = false;
  private ridePop = false;
  /** A hop asked for this frame: its kick, and for a skate-hop the speed it springs the rider on by. */
  protected rideHop: { kick: number; boost: number; to: number } | null = null;
  /** Held brake, how hard it is held from 0 to 1, and whether the click-to-move destination is one to ride through or to stop on. */
  protected brake = false;
  protected brakeAmount = 0;
  protected through = false;
  private bumpsSeen = 0;
  /** The snow for this shift: the surface under any point, and where it has been ridden. */
  readonly snow: SnowField;
  protected moxieBrain: MoxieBrain = newMoxieBrain();
  private readonly dogDriver = new MoxiePlayer();
  private leadAutonomy = false;
  private leadAttempt: { target: Vec; gap: number; since: number } | null = null;
  /** Where Moxie has stood on strong scent while she is played. Her own position and reading, nothing else. */
  private readonly moxiePoint = new PointTracker();
  /** The Lead's checked way to what Moxie has found: the turn to walk to first, or what is wrong with it. */
  private leadRoute: { goal: Vec; range: number; via: Vec | null; block: LeadResponseBlock | null; stuck: boolean; checked: number | null } | null = null;
  private leadTook: { basis: LeadTarget['basis']; at: Vec; since: number } | null = null;
  private readonly leadCalls = new Set<string>();
  private leadReported = false;
  protected guestBrains: GuestBrain[];
  protected guestRng: Rng;
  protected nextId = 1;
  protected stormStage = 0;
  protected buildingAnnounced = false;
  protected wrapTimer = -1;
  protected wasRestricted: Partial<Record<ZoneId, boolean>> = {};
  protected landmarkSeen: Partial<Record<LandmarkId, number>> = {};
  protected briefingOrder = 0;
  protected inDebrisBefore = false;
  protected sledInput: SnowmobileInput | null = null;
  private sledRockTap = false;
  private sledPreset: SnowmobileMode = 'arcade';
  private sledNextLimitAt = 0;
  private sledNextPivotAt = 0;
  private towReturn: 'resume' | 'hold' | null = null;
  private readonly sledRestricted = (id: ZoneId): boolean => this.isRestricted(id);
  protected catInput: SnowcatDriveInput | null = null;
  private catNextToastAt = 0;
  /** Seconds the snowcat is let roll on after the last point of a route it was passing through, for the next to arrive. */
  private catCoast = 0;
  private catBayCourse: { click: Vec; path: Vec[]; edges: string[]; next: number } | null = null;
  private catInBay = false;
  /** Set when a rescue leaves people still unlocated: Moxie goes back out as soon as she is able. */
  protected moxieResume = false;

  constructor(seed: string) {
    this.scenario = createScenario(seed);
    const sc = this.scenario;
    this.guestRng = stream(seed, 'guests');
    const made = createGuests(stream(seed, 'guest-setup'), stream(seed, 'riders'));
    this.guestBrains = made.brains;

    const zoneIds = Object.keys(ZONES) as ZoneId[];
    const hiddenZones = {} as Record<ZoneId, SnowpackTruth>;
    const knowledge = {} as Record<ZoneId, Knowledge>;
    const zones = {} as Record<ZoneId, ZoneState>;
    for (const id of zoneIds) {
      hiddenZones[id] = { ...sc.zones[id].truth };
      knowledge[id] = { loadSeen: false, weakLayer: 'none' };
      zones[id] = {
        id,
        status: ZONES[id].kind === 'boundary' ? 'closed' : 'open',
        readings: { ...sc.zones[id].readings },
        observations: sc.zones[id].archive.map((o) => ({ ...o })),
        estimate: estimateBand(sc.zones[id].readings, hiddenZones[id], knowledge[id]),
        initialBand: estimateBand(sc.zones[id].readings, hiddenZones[id], knowledge[id]),
        inspected: false,
        mitigations: [],
        released: null,
        guestsInside: 0,
        closedAt: null,
      };
    }
    this.#hidden = { zones: hiddenZones, knowledge, incident: null, vitality: [], lastProbeDistance: null, strikeId: null, locatedAt: [], debrisScanned: false };

    const facts: Facts = {
      recon: [],
      budgetUsed: 0,
      catStaged: null,
      closures: [],
      reopenings: [],
      mitigations: [],
      blockedAttempts: [],
      rechecks: [],
      naturalReleases: [],
      zoneOutcome: {},
      heliGroundedAt: null,
      heliFlyable: false,
      dispatchAt: null,
      northBowlStatusAtDispatch: null,
      intel: false,
      searchRadius: 0,
      response: { arrivedAt: null, entry: null, distance: 0 },
      restricted: [],
      restrictedSeconds: 0,
      crewInRelease: [],
      moxieSends: 0,
      moxieAlertAt: null,
      moxieInterests: 0,
      cluesInvestigated: 0,
      pings: 0,
      pingsBeforeAlert: 0,
      strikeAt: null,
      strikeInsideAlert: false,
      excavatedAt: null,
      tomasArrivedAt: null,
      tomasFrom: null,
      stabilizedAt: null,
      vitalityAtExcavation: null,
      vitalityAtStabilized: null,
      vitalityAtDelivery: null,
      peopleCount: 0,
      rescues: [],
      moxieResumes: 0,
      cat: { calledAt: null, arrivedAt: null, from: null, routeLength: 0, loadedAt: null, loadedWhere: null, patientAtPickupAt: null, driveDistance: 0 },
      heli: { calledAt: null, landedAt: null, handoffAt: null },
      towDistance: 0,
      evacMode: null,
      deliveredAt: null,
      pausedCount: 0,
    };

    this.snow = new SnowField(conditionsOf(sc, sc.weatherOpening.windKmh));
    this.state = {
      seed,
      scenarioName: sc.name,
      tour: null,
      playground: null,
      dayOff: null,
      heliDrop: null,
      timberline: null,
      phase: 'briefing',
      paused: false,
      clock: { shift: 0, incident: null, incidentRunning: false, openingRemaining: TUNING.openingSeconds, phaseElapsed: 0 },
      weather: { ...sc.weatherOpening },
      briefing: { budgetTotal: TUNING.budgetMinutes, budgetUsed: 0, catDecision: null },
      zones,
      mark: null,
      waypoint: null,
      control: newControlOwnership(),
      player: { pos: { ...START.player }, facing: { x: 0, y: -1 }, mode: 'foot', moving: false, channel: null, moveTarget: null, gear: 'ski', ride: null, hike: null },
      // Park facing along Base Flats toward the plaza, away from the hut entrance.
      snowmobile: { pos: { ...START.snowmobile }, facing: normalize(sub({ x: 1290, y: 4352 }, START.snowmobile)) },
      moxie: {
        pos: { ...START.moxie },
        facing: { x: 0, y: -1 },
        state: 'heel',
        stamina: 100,
        recoverIn: 0,
        cue: 'At heel',
        target: null,
        moving: false,
        barkAge: 99,
        aboard: false,
        sends: 0,
        searchDistance: 0,
      },
      tomas: {
        pos: { ...NODES.summit },
        facing: { x: 0, y: 1 },
        state: 'posted',
        post: 'summit',
        path: [],
        pathIndex: 0,
        timer: 0,
        zoneId: null,
        status: 'Posted at Summit Station',
      },
      cat: newSnowcat(),
      heli: newHelicopter(),
      drone: newDrone(TUNING.droneBatteries),
      guests: made.guests,
      lifts: this.liftNetwork.operations,
      liftRunning: false,
      slides: [],
      debris: [],
      incident: null,
      search: { markers: [], lastReading: null, pings: 0, pingCooldown: 0, strike: null, digProgress: 0, digCooldown: 0, spottedClues: [] },
      people: [],
      patient: null,
      charges: TUNING.charges,
      cannonCooldown: 0,
      radio: [],
      timeline: [],
      facts,
      debrief: null,
    };

    stepHelicopter(this.state.heli, this.state.weather, 0);
    this.say('Dispatch', `Morning, Lead. ${sc.stormBoard[0]}`, 'info');
  }

  // -------------------------------------------------------------------------
  // Plumbing
  // -------------------------------------------------------------------------

  drainEvents(): SimEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /** Test and debrief access to the hidden truth. Views must not call this. */
  debugReveal(): Reveal {
    const h = this.#hidden;
    const inst = {} as Record<ZoneId, number>;
    for (const id of Object.keys(ZONES) as ZoneId[]) inst[id] = this.instabilityOf(id);
    const first = h.incident?.people[0] ?? null;
    return {
      buried: first ? { ...first.buried } : null,
      scent: first ? { ...first.scent } : null,
      alertPoint: first ? { ...first.alertPoint } : null,
      clues: h.incident ? h.incident.clues.map((c) => ({ ...c.pos })) : [],
      people: h.incident ? h.incident.people.map((p) => ({ buried: { ...p.buried }, scent: { ...p.scent }, alertPoint: { ...p.alertPoint } })) : [],
      instability: inst,
    };
  }

  /**
   * People a subclass reports missing. They join whoever is already being looked for, so
   * Moxie, the Echo Probe and the dig all work on them exactly as they do on a dispatch call.
   */
  protected addMissing(list: readonly Omit<BuriedTruth, 'id'>[]): number[] {
    const h = this.#hidden;
    h.incident ??= { people: [], clues: [] };
    const ids: number[] = [];
    for (const item of list) {
      const id = h.incident.people.length;
      h.incident.people.push({ id, name: item.name, buried: { ...item.buried }, scent: { ...item.scent }, alertPoint: { ...item.alertPoint } });
      h.vitality[id] = VITALITY.start;
      h.locatedAt[id] = null;
      this.state.people.push({ id, name: null, status: 'unlocated', locatedBy: null, pos: null, condition: null, excavated: false });
      ids.push(id);
    }
    this.state.facts.peopleCount = this.state.people.length;
    return ids;
  }

  /** Where someone reported missing really is. For the rules only: nothing a view reads may be built from it. */
  protected missingAt(personId: number): Vec | null {
    return this.#hidden.incident?.people[personId]?.buried ?? null;
  }

  /** Close the search: nobody is being looked for any more. */
  protected clearMissing(): void {
    const h = this.#hidden;
    const s = this.state;
    h.incident = null;
    h.vitality = [];
    h.locatedAt = [];
    h.strikeId = null;
    h.lastProbeDistance = null;
    s.people = [];
    s.patient = null;
    s.incident = null;
    s.search.markers = [];
    s.search.strike = null;
    s.search.digProgress = 0;
    s.search.lastReading = null;
    s.search.spottedClues = [];
    this.moxieResume = false;
  }

  /** Stop pointing the probe at the last strike, so the next ping starts fresh on whoever is nearest. */
  protected forgetStrike(personId: number): void {
    const s = this.state;
    s.search.strike = null;
    s.search.digProgress = 0;
    s.search.lastReading = null;
    s.search.markers = s.search.markers.filter((m) => !((m.kind === 'alert' || m.kind === 'strike') && m.personId === personId));
    this.#hidden.strikeId = null;
    this.#hidden.lastProbeDistance = null;
  }

  /** True while control work can be done. On a shift that is the opening window. */
  protected controlWindow(): boolean {
    return this.state.phase === 'opening';
  }

  protected emit(event: SimEvent): void {
    this.events.push(event);
  }

  protected say(from: string, text: string, tone: RadioMessage['tone'] = 'info'): void {
    const message: RadioMessage = { id: this.nextId++, at: this.state?.clock.shift ?? 0, from, text, tone };
    if (this.state) {
      this.state.radio.push(message);
      if (this.state.radio.length > 40) this.state.radio.shift();
    }
    this.emit({ kind: 'radio', message });
  }

  protected toast(text: string, tone: 'info' | 'warn' | 'good' = 'info'): void {
    this.emit({ kind: 'toast', text, tone });
  }

  protected log(tag: TimelineEntry['tag'], text: string): void {
    const s = this.state;
    const at = s.phase === 'briefing' ? -1000 + this.briefingOrder++ : s.clock.shift;
    s.timeline.push({ at, phase: s.phase, text, tag });
  }

  protected transitions(): Record<Phase, readonly Phase[]> {
    return PHASE_TRANSITIONS;
  }

  protected transition(to: Phase): void {
    const s = this.state;
    if (!this.transitions()[s.phase].includes(to)) throw new Error(`Illegal phase transition ${s.phase} -> ${to}`);
    s.phase = to;
    if (to === 'debrief') this.reclaimLeadForTransition();
    s.clock.phaseElapsed = 0;
    this.emit({ kind: 'phase', phase: to });
  }

  protected instabilityOf(id: ZoneId): number {
    const t = this.#hidden.zones[id];
    const r = this.state.zones[id].readings;
    return instability(t.load, t.weakLayer, r.slope, r.tempTrend);
  }

  /** Accumulate fresh loading without throwing away what the crew has learned of the buried layer. */
  protected loadSnowpack(id: ZoneId, load: number): void {
    const pack = this.#hidden.zones[id];
    pack.load = Math.min(1, pack.load + load);
    this.state.zones[id].readings.loadEstimate = Math.round(pack.load * 20) / 20;
    this.refreshEstimate(id);
  }

  protected refreshEstimate(id: ZoneId): void {
    const z = this.state.zones[id];
    z.estimate = estimateBand(z.readings, this.#hidden.zones[id], this.#hidden.knowledge[id]);
  }

  protected guard(shared = false): Result | null {
    if (this.state.paused) return no('Paused');
    if (this.state.phase === 'debrief') return no('The shift is over');
    if (!shared && !this.leadAcceptsInput()) return no('Switch to the Lead to do that');
    return null;
  }

  // -------------------------------------------------------------------------
  // Pause and input
  // -------------------------------------------------------------------------

  setPaused(paused: boolean): void {
    if (this.state.phase === 'debrief' || this.state.paused === paused) return;
    this.state.paused = paused;
    if (paused) {
      this.state.facts.pausedCount++;
      this.sledRockTap = false;
      this.dogDriver.release();
    }
  }

  togglePause(): void {
    this.setPaused(!this.state.paused);
  }

  characterSwitchBlock(): string | null {
    if (this.wrapTimer >= 0) return 'Wait for the mission handover to finish';
    if (this.state.player.mode === 'snowmobile' && towHoldsControl(this.state.snowmobile.recovery)) return 'Wait for Tomas to unhitch the snowmobile';
    if (this.state.player.mode === 'snowmobile' && !this.snowmobileCanDismount()) return 'Stop the snowmobile before switching characters';
    if (this.patientAboardSnowcat()) return 'Finish transporting the patient first';
    if (this.state.player.ride?.air) return 'Land before switching characters';
    return this.liftNetwork.locate('lead') ? 'Wait for everyone to unload from transport' : characterSwitchBlock(this.state);
  }

  /** Swap only the controllers. The existing physical entities, search brain and mission remain in place. */
  switchCharacter(): Result {
    const s = this.state;
    const reason = this.characterSwitchBlock();
    if (reason) {
      this.toast(reason, 'warn');
      return no(reason);
    }
    this.clearLeadInput();
    const c = s.control;
    c.owner = c.owner === 'lead' ? 'moxie' : 'lead';
    if (c.owner === 'moxie' && s.player.mode === 'snowmobile') {
      if (s.snowmobile.motion && s.snowmobile.motion.status !== 'bogged') haltSnowmobile(s.snowmobile.motion);
      this.unloadSnowmobileDog();
    }
    c.leadStatus = '';
    this.standDownLead();
    this.dogDriver.transfer(s);
    c.notice = `NOW PLAYING: ${c.owner === 'lead' ? 'LEAD' : 'MOXIE'}`;
    c.noticeUntil = s.clock.shift + 2.4;
    return OK;
  }

  setDogInput(input: DogInput): void {
    if (!this.state.paused && this.state.control.owner === 'moxie') this.dogDriver.setInput(input);
  }

  protected reclaimLeadForTransition(notice = false): void {
    const s = this.state;
    if (s.control.owner !== 'moxie') return;
    s.control.owner = 'lead';
    this.clearLeadInput();
    this.standDownLead();
    this.dogDriver.settleForTransition(s);
    s.control.notice = notice ? 'NOW PLAYING: LEAD' : '';
    s.control.noticeUntil = notice ? s.clock.shift + 2.4 : 0;
  }

  protected leadAcceptsInput(): boolean {
    return this.state.control.owner === 'lead' || this.leadAutonomy;
  }

  /** A scenario that opens with one of the two under the player's hands: no notice, nothing to stand down. */
  protected startAs(owner: Character): void {
    const s = this.state;
    s.control.owner = owner;
    this.clearLeadInput();
    this.dogDriver.transfer(s);
  }

  /** The mission is moving Moxie itself for a while (to a door, into a seat): her own driver starts clean after. */
  protected settleDog(): void {
    this.dogDriver.settleForTransition(this.state);
  }

  private clearLeadInput(): void {
    this.input = { x: 0, y: 0 };
    this.sledInput = null;
    this.sledRockTap = false;
    this.catInput = null;
    this.carve = null;
    this.tuck = 0;
    this.ridePush = false;
    this.ridePop = false;
    this.rideHop = null;
    this.brake = false;
    this.brakeAmount = 0;
    this.through = false;
    this.state.player.moveTarget = null;
  }

  /** Whoever is at the Lead's controls now starts clean: nothing of Moxie's is being answered. */
  protected standDownLead(): void {
    this.leadAttempt = null;
    this.leadRoute = null;
    this.leadTook = null;
    this.leadCalls.clear();
    this.moxiePoint.clear();
    Object.assign(this.state.control.leadResponse, idleLeadResponse());
  }

  protected driveInactiveLead(dt: number): void {
    if (this.state.control.owner !== 'moxie') return;
    this.leadAutonomy = true;
    this.leadReported = false;
    try {
      this.clearLeadInput();
      this.stepInactiveLead(dt);
      if (!this.leadReported) this.reportLeadResponse('idle', null);
    } finally {
      this.leadAutonomy = false;
    }
  }

  protected leadStatus(text: string, radio = false): void {
    if (this.state.control.leadStatus === text) return;
    this.state.control.leadStatus = text;
    if (radio) this.say('Lead', text, 'info');
  }

  /** Stops a repeating detour that isn't making progress, without affecting manual movement. */
  protected leadNavigationStalled(target: Vec): boolean {
    const s = this.state;
    const gap = dist(s.player.pos, target);
    const attempt = this.leadAttempt;
    if (!attempt || dist(attempt.target, target) > 1 || gap < attempt.gap - 8) {
      this.leadAttempt = { target, gap, since: s.clock.shift };
      return false;
    }
    return s.clock.shift - attempt.since > 4;
  }

  protected resetLeadNavigation(): void {
    this.leadAttempt = null;
    this.leadRoute = null;
  }

  protected stepInactiveLead(_dt: number): void {
    const s = this.state;
    const target = this.moxieTarget();
    if (target && !s.patient) {
      this.respondToMoxie(target);
      return;
    }
    this.setBrake(true);
    // With a patient in hand the Lead does not walk away from them, whatever Moxie has.
    if (target) this.reportLeadResponse('blocked', target, 'patient');
    this.leadStatus(s.phase === 'practice' ? 'Lead is standing by' : 'Lead is holding for your next patrol decision');
  }

  /**
   * What of Moxie's there is for the Lead to answer: her marked alert first, and failing that the point she is
   * holding on scent. Both are places every view already has. A marked alert is the newer word, so it ends the point.
   */
  protected moxieTarget(): LeadTarget | null {
    if (this.state.phase !== 'incident') return null;
    const found = this.alertTarget();
    if (found) {
      this.moxiePoint.clear();
      return found;
    }
    const point = this.moxiePoint.current;
    return point ? { basis: 'clue', at: point.at, range: LEAD_RESPONSE.standoff, confidence: point.strength } : null;
  }

  protected alertTarget(): LeadTarget | null {
    const found = this.latestMoxieAlert();
    return found ? { basis: 'alert', at: found.center, range: 55, confidence: null } : null;
  }

  /** What the Lead is doing about Moxie, for the HUD and the input layer. The words are `leadStatus`. */
  protected reportLeadResponse(phase: LeadResponsePhase, target: LeadTarget | null, block: LeadResponseBlock | null = null, group: LeadResponse['group'] = null): void {
    const s = this.state;
    const r = s.control.leadResponse;
    this.leadReported = true;
    if (!target) {
      this.leadRoute = null;
      this.leadTook = null;
      if (r.phase !== 'idle' || r.basis !== null) Object.assign(r, idleLeadResponse());
      return;
    }
    let took = this.leadTook;
    if (!took || took.basis !== target.basis || dist(took.at, target.at) > 1) {
      took = this.leadTook = { basis: target.basis, at: { ...target.at }, since: s.clock.shift };
      if (target.basis === 'clue') this.say('Lead', 'Copy, Moxie. Strong scent received; checking access.', 'info');
    }
    r.phase = phase;
    r.basis = target.basis;
    r.confidence = target.confidence;
    r.destination = took.at;
    r.distance = dist(s.player.pos, target.at);
    r.standoff = target.range;
    r.block = block;
    r.since = took.since;
    r.group = group;
  }

  /** The Lead's line, and the same line on the radio the first time each stage of one response is reached. */
  private leadSays(target: LeadTarget, phase: LeadResponsePhase, block: LeadResponseBlock | null): void {
    const text = leadResponseWords(target.basis, phase, block);
    const key = `${target.basis}:${Math.round(target.at.x)}:${Math.round(target.at.y)}:${phase}`;
    const first = !this.leadCalls.has(key);
    this.leadCalls.add(key);
    if (this.state.control.leadStatus === text) return;
    this.state.control.leadStatus = text;
    if (first && phase !== 'preparing') this.say('Lead', text, 'info');
  }

  /** Responders do not inherit the dog's incident access exceptions or reopen a rechecked sector. */
  protected responseGroundOpen(q: Vec, _group: LeadResponse['group'] = null): boolean {
    const z = zoneAt(q);
    return !z || (z.kind !== 'boundary' && this.state.zones[z.id].status === 'open');
  }

  /**
   * Go to what Moxie has found, on foot, and stop short of it. Only across ground that has been checked the whole
   * way: on the map, off rock, and open to crew. Everything after arriving is the player's: the probe, the shovel,
   * treatment and the way out are never automated.
   */
  protected respondToMoxie(target: LeadTarget, group: LeadResponse['group'] = null): void {
    const { player: p, control } = this.state;
    const was = control.leadResponse;
    const open: GroundOpen = (q) => this.responseGroundOpen(q, group);
    let phase: LeadResponsePhase = 'approaching';
    let block = p.mode === 'foot' ? leadGroundBlock(p.pos, open) : 'transport' as const;
    if (!block) {
      if (dist(p.pos, target.at) <= target.range) phase = 'staged';
      else {
        block = this.walkToMoxie(target, open);
        const same = was.basis === target.basis && was.destination && dist(was.destination, target.at) <= 1;
        if (!p.moving || !same) phase = 'preparing';
      }
    }
    if (block) phase = 'blocked';
    if (phase !== 'approaching' && phase !== 'preparing') this.setBrake(true);
    this.reportLeadResponse(phase, target, block, group);
    this.leadSays(target, phase, block);
  }

  /** Take the next step of a checked way. Returns what is wrong with it when there is none. */
  private walkToMoxie(target: LeadTarget, open: GroundOpen): LeadResponseBlock | null {
    const s = this.state;
    const p = s.player;
    const now = s.clock.shift;
    let route = this.leadRoute;
    if (!route || dist(route.goal, target.at) > 1 || route.range !== target.range) {
      route = this.leadRoute = { goal: { ...target.at }, range: target.range, via: null, block: null, stuck: false, checked: null };
      this.leadAttempt = null;
    }
    // A thicket that stopped the Lead once is not walked into again and again.
    if (route.stuck) return 'no-progress';
    if (route.via && dist(p.pos, route.via) <= LEAD_WALK.viaReach) {
      route.via = null;
      route.checked = null;
    }
    if (route.checked === null || (route.block && now - route.checked >= LEAD_RESPONSE.retry)) {
      const plan = planLeadRoute(p.pos, route.goal, route.range, open);
      route.checked = now;
      route.via = plan.via;
      route.block = plan.block;
    }
    if (route.block) return route.block;
    const leg = route.via ?? route.goal;
    if (this.leadNavigationStalled(leg)) {
      route.stuck = true;
      return 'no-progress';
    }
    const dir = normalize(sub(wayAround(p.pos, leg), p.pos));
    const stop = length(dir) < 0.01 ? 'no-progress' : lookBlock(p.pos, dir, open);
    if (stop) {
      route.block = stop;
      route.via = null;
      route.checked = now;
      return stop;
    }
    this.setMoveInput(scale(dir, LEAD_RESPONSE.pace));
    return null;
  }

  /** The Lead under their own direction never ends a step on ground they would not have started across. */
  protected keepLeadOnOpenGround(before: Vec): boolean {
    const s = this.state;
    const p = s.player;
    const response = s.control.leadResponse;
    if (s.control.owner !== 'moxie' || p.mode !== 'foot' || p.pos === before
      || (response.phase !== 'preparing' && response.phase !== 'approaching')) return false;
    const open: GroundOpen = (q) => this.responseGroundOpen(q, response.group);
    const block = leadSegmentBlock(before, p.pos, open);
    if (!block) return false;
    p.pos = before;
    p.moving = false;
    if (this.leadRoute) {
      this.leadRoute.block = block;
      this.leadRoute.via = null;
      this.leadRoute.checked = s.clock.shift;
    }
    return true;
  }

  protected latestMoxieAlert() {
    const s = this.state;
    for (let i = s.search.markers.length - 1; i >= 0; i--) {
      const marker = s.search.markers[i];
      const person = s.people[marker.personId ?? -1];
      if (marker.kind === 'alert' && person && !person.excavated) return marker;
    }
    return null;
  }

  /**
   * Movement intent from WASD, arrows, a thumbstick or a controller's stick. Any vector: its direction is where to
   * go, in world axes, and a length under 1 is a lighter touch, which is a gentler turn at part speed on skis or a
   * board and a slower pace on foot or driving. Keys hold a unit or more, which is all of it.
   *
   * `analog` is what a controller adds, and it lasts only until the next call: left out, there is none. With a carve
   * axis in it, the ride is steered on that axis alone and `v` moves the player only off their skis or board.
   */
  setMoveInput(v: Vec, analog?: MotionAnalog | null): void {
    if (!this.leadAcceptsInput()) return;
    this.input = { x: v.x, y: v.y };
    const carve = analog?.carve;
    const tuck = analog?.tuck;
    this.carve = typeof carve === 'number' && Number.isFinite(carve) ? clamp(carve, -1, 1) : null;
    this.tuck = typeof tuck === 'number' && Number.isFinite(tuck) ? clamp(tuck, 0, 1) : 0;
    const p = this.state.player;
    const byHand = p.mode === 'ski' && this.carve !== null ? Math.abs(this.carve) >= RIDE_RULES.carveDead : length(v) > 0.01;
    if (byHand) p.moveTarget = null;
  }

  /** Direct pedals and handlebar; null hands control back to the compass/route assist. */
  setSnowmobileControls(input: SnowmobileInput | null): void {
    const active = !this.state.paused && this.state.player.mode === 'snowmobile' && this.leadAcceptsInput();
    this.sledInput = active ? input : null;
    if (active && input && (input.pivot || Math.max(input.throttle, input.brake, Math.abs(input.steer)) > .01)) {
      this.state.player.moveTarget = null;
      this.through = false;
    }
  }

  /** Queue a button edge until the next physics step; a slow frame must not turn it into repeated taps. */
  requestSnowmobileRock(): boolean {
    const s = this.state;
    const motion = s.snowmobile.motion;
    if (s.paused || s.player.mode !== 'snowmobile' || !this.leadAcceptsInput() || !motion || towHoldsControl(s.snowmobile.recovery)) return false;
    // Keep an early tap in the recovery context instead of treating it as Back and opening the HUD.
    if (!canRockSnowmobile(motion)) return motion.status === 'bogged' && !isSnowmobileDeepStuck(motion);
    this.sledRockTap = true;
    s.player.moveTarget = null;
    this.through = false;
    return true;
  }

  /** Route planning is advisory; the vehicle also checks each actual step as conditions change. */
  blockedSnowmobileEdges(): Set<string> {
    const blocked = new Set(edgesUnderDebris(this.state));
    for (const edge of EDGES) if (sledBlocksEdge(edge, this.sledRestricted)) blocked.add(edge.id);
    return blocked;
  }

  /**
   * The driven snowcat's own controls: the sticks, the pedals, or a pad's stick and triggers. `steer` is -1 hard
   * left to 1 hard right, `throttle` and `brake` 0..1; the brake held at a standstill backs it up. Null hands the
   * machine back to whatever direction is held (`setMoveInput`) or place it was sent (`setMoveTarget`). It is kept
   * until it is set again, and means nothing unless the Lead is at the snowcat's sticks.
   */
  setSnowcatInput(input: SnowcatDriveInput | null): void {
    const active = !this.state.paused && this.state.player.mode === 'snowcat' && this.leadAcceptsInput();
    const num = (v: number, lo: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, 1) : 0);
    this.catInput = active && input ? { steer: num(input.steer, -1), throttle: num(input.throttle, 0), brake: num(input.brake, 0) } : null;
    if (this.catInput && snowcatEngaged(this.catInput)) {
      this.state.player.moveTarget = null;
      this.through = false;
    }
  }

  /**
   * The roads the snowcat cannot be routed over right now: shut by a closed zone, or with dense debris lying on
   * them. The same roads `routeClosures` marks shut on the signposts. Advisory, like the snowmobile's: the machine
   * also checks every move it actually makes.
   */
  blockedSnowcatEdges(): Set<string> {
    const blocked = shutCatRoads(this.sledRestricted);
    for (const id of edgesUnderDebris(this.state)) {
      const edge = EDGES.find((e) => e.id === id);
      if (edge && edgeAllows(edge, 'snowcat')) blocked.add(id);
    }
    return blocked;
  }

  setSnowmobilePreset(preset: SnowmobileMode): void {
    this.sledPreset = preset;
    if (this.state.snowmobile.motion) this.state.snowmobile.motion.mode = preset;
  }

  /** Inspecting from the road is enough; the sled need not climb to the top of an amber marker. */
  snowmobileTargetRange(target: Vec): number {
    return MANAGED_ZONE_IDS.some((id) => dist(target, controlPointOf(id).pos) < 10) ? TUNING.controlPointRange - 8 : 10;
  }

  /** Whether the ride is being steered by hand: a direction held, or a controller's carve axis off centre. */
  protected rideSteered(): boolean {
    return this.carve !== null ? Math.abs(this.carve) >= RIDE_RULES.carveDead : length(this.input) >= 0.01;
  }

  /**
   * Click-to-move destination, or null to stop. `through` says more of the route follows: someone riding
   * carries their speed past this point and does not pull up on it.
   */
  setMoveTarget(target: Vec | null, through = false): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    if (this.liftNetwork.locate('lead')) return no('Finish using the lift first');
    if (this.state.phase === 'briefing') return no('Finish the briefing to head out');
    this.state.player.moveTarget = target ? { ...target } : null;
    this.catBayCourse = null;
    this.through = target !== null && through;
    return OK;
  }

  /**
   * The brake, held or let go. It only means anything on skis or a board. `amount` is how hard it is held, 0..1,
   * for a trigger: left out, held is all of it, as the key and the on-screen button are.
   */
  setBrake(on: boolean, amount?: number): void {
    if (!this.leadAcceptsInput()) return;
    this.brake = on;
    this.brakeAmount = !on ? 0 : typeof amount === 'number' && Number.isFinite(amount) ? clamp(amount, 0, 1) : 1;
  }

  /** Why the player cannot change what they ride right now, or null. */
  checkGear(): string | null {
    if (!this.leadAcceptsInput()) return 'Switch to the Lead to change gear';
    if (this.liftNetwork.locate('lead')) return 'Finish using the lift first';
    const ride = this.state.player.ride;
    if (ride && ride.speed > 6) return 'Stop before you change over';
    if (ride && ride.down > 0) return 'Get up first';
    return null;
  }

  /** Skis or a snowboard. Changes how the player rides from the next turn on. */
  setGear(kind: RiderKind): Result {
    const why = this.checkGear();
    if (why) return no(why);
    const p = this.state.player;
    p.gear = kind;
    if (p.ride) p.ride.kind = kind;
    return OK;
  }

  /** Put the player on what they ride, standing still where they are. */
  protected mount(): void {
    const p = this.state.player;
    p.ride = newRide(p.gear, p.pos, p.facing);
    p.ride.surface = this.snow.surfaceAt(p.pos);
    p.hike = null;
  }

  protected dismount(): void {
    this.state.player.ride = null;
  }

  // -------------------------------------------------------------------------
  // Walk / Hike: skis or board off and carried
  // -------------------------------------------------------------------------

  /** Whether stepping out of the skis or off the board is something this player can do at all right now. */
  canHike(): boolean {
    if (!this.leadAcceptsInput()) return false;
    if (this.liftNetwork.locate('lead')) return false;
    const p = this.state.player;
    return p.hike !== null || (p.mode === 'ski' && p.ride !== null);
  }

  /** Why the player cannot change between riding and walking right now, or null. Clipping back in is always allowed. */
  checkHike(): string | null {
    if (this.liftNetwork.locate('lead')) return 'Finish using the lift first';
    const p = this.state.player;
    if (p.hike) return null;
    if (p.mode !== 'ski' || !p.ride) return 'You are not on skis or a board';
    if (p.ride.down > 0) return 'Get up first';
    if (p.ride.air) return 'Land before taking your gear off';
    if (p.ride.speed > RIDE_RULES.hikeBelow) return 'Stop before you step out';
    return null;
  }

  /**
   * Walk / Hike on, or off. On: skis or board come off and are carried, and the player walks, slowly, wherever they
   * point, uphill included. Off: back on the snow where they stand, at a standstill.
   */
  setHiking(on: boolean): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const p = this.state.player;
    if (on === (p.hike !== null)) return OK;
    const why = this.checkHike();
    if (why) return no(why);
    if (on) {
      const grade = this.gradeAlong(p.pos, p.facing);
      const surface = this.snow.surfaceAt(p.pos);
      this.dismount();
      p.mode = 'foot';
      p.hike = { speed: 0, pace: hikeSpeed(grade, surface), grade, effort: hikeEffort(grade, surface), surface };
      p.moving = false;
      this.emit({ kind: 'ride', cue: 'hike', at: { ...p.pos } });
    } else {
      p.mode = 'ski';
      this.mount();
      p.moving = false;
      this.emit({ kind: 'ride', cue: 'clip-in', at: { ...p.pos } });
    }
    return OK;
  }

  toggleHiking(): Result {
    return this.setHiking(this.state.player.hike === null);
  }

  /** The grade along a heading at a place: the pitch times how far the heading points down the fall line. Negative is uphill. */
  protected gradeAlong(pos: Vec, dir: Vec): number {
    const slope = slopeAt(pos);
    return slope.pitch * (dir.x * slope.fall.x + dir.y * slope.fall.y);
  }

  /**
   * For a line being followed on the player's behalf (Ride the Line, or a place picked on the snow): walk the legs
   * that will not ride and ride the ones that will. `toward` is where the line goes next. Returns true if it changed over.
   */
  strideToward(toward: Vec, _gather = true): boolean {
    if (!this.leadAcceptsInput()) return false;
    const p = this.state.player;
    // The way there is the way round whatever stands between: a rib of rock is walked round, not through.
    const aim = wayAround(p.pos, toward);
    const gap = dist(p.pos, aim);
    if (gap < 1) return false;
    const dir = scale(sub(aim, p.pos), 1 / gap);
    const grade = this.gradeAlong(p.pos, dir);
    const surface = this.snow.surfaceAt(p.pos);
    const walk = hikeSpeed(grade, surface);
    if (p.hike) return this.wouldRide(toward) && this.setHiking(false).ok;
    const ride = p.ride;
    if (!ride || p.mode !== 'ski' || ride.down > 0) return false;
    // Out of momentum; or down to less than a walk on ground that is quicker walked.
    const spent = ride.stalled >= RIDE_RULES.stallFor;
    const slower = ride.speed < walk * RIDE_RULES.walkBelow && steadySpeed(p.gear, grade, surface) < walk * RIDE_RULES.walkBelow;
    if (!spent && !slower) return false;
    return this.setHiking(true).ok;
  }

  /** Walking toward `toward`: true once the way on would carry a rider about as fast as they walk, and keeps doing so. */
  protected wouldRide(toward: Vec): boolean {
    const p = this.state.player;
    const aim = wayAround(p.pos, toward);
    const gap = dist(p.pos, aim);
    if (gap < 1) return false;
    const dir = scale(sub(aim, p.pos), 1 / gap);
    const grade = this.gradeAlong(p.pos, dir);
    const surface = this.snow.surfaceAt(p.pos);
    const ahead = this.gradeAlong(add(p.pos, scale(dir, Math.min(gap, 60))), dir);
    return steadySpeed(p.gear, Math.min(grade, ahead), surface) >= hikeSpeed(grade, surface) * RIDE_RULES.rideAbove;
  }

  /** One step on foot with the gear carried. Returns the metres made. */
  protected hikePlayer(dt: number): number {
    const p = this.state.player;
    const hike = p.hike;
    if (!hike) return 0;
    let dir = normalize(this.input);
    if (length(dir) < 0.01 && p.moveTarget) {
      const gap = dist(p.pos, p.moveTarget);
      if (gap < (this.through ? RIDE_RULES.passAt : RIDE_RULES.arriveAt)) p.moveTarget = null;
      else dir = normalize(sub(wayAround(p.pos, p.moveTarget), p.pos));
    }
    hike.surface = this.snow.surfaceAt(p.pos);
    p.moving = false;
    if (length(dir) < 0.01) {
      hike.speed = 0;
      hike.grade = this.gradeAlong(p.pos, p.facing);
      hike.pace = hikeSpeed(hike.grade, hike.surface);
      hike.effort = 0;
      return 0;
    }
    if (p.channel) {
      p.channel = null;
      this.toast('Interrupted', 'warn');
    }
    p.facing = dir;
    hike.grade = this.gradeAlong(p.pos, dir);
    hike.pace = hikeSpeed(hike.grade, hike.surface);
    hike.effort = hikeEffort(hike.grade, hike.surface);
    // A light touch on a stick is a slower walk. Nothing makes it a faster one.
    const touch = walkShare(length(this.input));
    const from = p.pos;
    // The rock that stops a rider stops someone carrying their skis: a hike goes round a cliff band, not up it.
    const next = moveThrough(from, add(from, scale(dir, hike.pace * touch * dt)), OBSTACLE.rider, true).pos;
    const moved = dist(from, next);
    hike.speed = dt > 0 ? moved / dt : 0;
    p.moving = moved > 0.01;
    p.pos = next;
    return moved;
  }

  /**
   * One step of the player's ride: what is being steered, the brake, a spot to ride to, and whatever is in the way.
   * `pace` is a share of cruising speed, for a Lead holding the group's pace down.
   */
  canPropelRide(): boolean {
    const { player: p, paused, phase, control } = this.state;
    return !paused && phase !== 'debrief' && control.owner === 'lead' && p.mode === 'ski' && !p.hike
      && !p.channel && !!p.ride && p.ride.down <= 0 && !this.liftNetwork.locate('lead')
      && canPushRide(p.gear, p.ride.speed, this.gradeAlong(p.pos, headingVec(p.ride)));
  }

  setRidePush(held: boolean): void {
    this.ridePush = held && this.state.control.owner === 'lead';
  }

  canPopRide(): boolean {
    const { player: p, paused, phase, control } = this.state;
    return !paused && phase !== 'debrief' && control.owner === 'lead' && p.mode === 'ski' && !p.hike && !p.channel
      && !!p.ride && p.ride.speed >= POP_SPEED && !p.ride.air && p.ride.down <= 0 && !this.liftNetwork.locate('lead');
  }

  requestRidePop(): boolean {
    if (!this.canPopRide()) return false;
    this.ridePop = true;
    this.ridePush = false;
    return true;
  }

  /** How the Lead rides beyond the standard rider: none of it at the resort. A scenario of experts adds its own. */
  protected leadRideStyle(): LeadRideStyle {
    return {};
  }

  /** A pop a scenario armed earlier and springs now, at the lip it was armed for, in a step `dt` long; none at the resort. */
  protected armedPop(_dt: number): boolean {
    return false;
  }

  /** A hop a scenario armed earlier and springs now, timed to what is ahead; none at the resort. */
  protected armedHop(): { kick: number; boost: number; to: number } | null {
    return null;
  }

  /** The label for A when requestRideA would act; null where it would not. */
  rideAHint(): string | null {
    return null;
  }

  /**
   * A, pressed on the snow where a scenario gives it more than a push or a pop: a hop over a log, a skate-hop. The
   * resort gives it nothing more, so this is false there and A does what it always has.
   */
  requestRideA(_stick?: Vec): boolean {
    return false;
  }

  /** Whether A, pressed now, starts a trick: the Lead in the air, high enough, and not already in one. */
  canTrickRide(): boolean {
    const { player: p, paused, phase, control } = this.state;
    const ride = p.ride;
    return !paused && phase !== 'debrief' && control.owner === 'lead' && p.mode === 'ski' && !!ride && !!ride.air
      && canStartTrick(ride.air.height, ride.air.vertical, ride.trick !== null);
  }

  /** The trick the stick would pick now, for the prompt. */
  trickOffered(stick: Vec, style = false): string | null {
    if (!this.canTrickRide()) return null;
    const pick = pickTrick(this.state.player.gear, stick, style);
    return trickName(pick.id, this.state.player.gear);
  }

  /** The natural takeoff straight ahead of the Lead, within a few seconds' ride, by name: what A jumps. */
  takeoffAhead(): string | null {
    const p = this.state.player;
    const ride = p.ride;
    if (!ride || ride.air) return null;
    const f = featureAhead(ride.pos, headingVec(ride), Math.max(40, ride.speed * 1.6));
    return f ? f.name : null;
  }

  /**
   * A in the air: a trick, picked by the stick. The style button (`style`) picks from a second set by the same
   * stick. The flight is the ride's own; the trick only changes how it lands.
   */
  requestRideTrick(stick: Vec, style = false): boolean {
    if (!this.canTrickRide()) return false;
    const ride = this.state.player.ride as RideState;
    const pick = pickTrick(this.state.player.gear, stick, style);
    ride.trick = startTrick(pick.id, pick.dir, ride.air!.height);
    this.emit({ kind: 'ride', cue: 'trick', at: { ...ride.pos } });
    return true;
  }

  protected allowsRideFlight(_at: Vec): boolean { return true; }

  protected ridePlayer(dt: number, pace = 1): RideResult {
    const p = this.state.player;
    if (!p.ride) this.mount();
    const ride = p.ride as RideState;
    // Anything that put the player somewhere else did it by moving `pos`; the ride follows.
    ride.pos = { ...p.pos };
    // With a carve axis the ride is steered on it alone: the direction held is for walking and driving.
    const steer = this.carve !== null ? { x: 0, y: 0 } : { x: this.input.x, y: this.input.y };
    const steering = this.rideSteered();
    // Hands on a patient or a control point: only a deliberate turn of the stick moves the rider, as with the keys.
    const busy = p.channel !== null;
    const pop = this.ridePop || this.armedPop(dt);
    this.ridePop = false;
    const hop = this.rideHop ?? this.armedHop();
    this.rideHop = null;
    const out = stepRide(
      ride,
      {
        steer,
        carve: busy && !steering ? null : this.carve,
        brake: this.brake,
        brakeAmount: this.brakeAmount,
        tuck: busy ? 0 : this.tuck,
        push: !busy && pace === 1 && this.ridePush,
        pop: !busy && pop,
        hop: !busy && hop ? hop.kick : undefined,
        hopBoost: hop?.boost,
        hopTo: hop?.to,
        ...this.leadRideStyle(),
        naturalJumps: !busy && pace === 1 && this.state.control.owner === 'lead' && (this.state.phase === 'day-off' || this.state.phase === 'practice' || this.state.phase === 'heli-drop'),
        allowed: (at) => this.allowsRideFlight(at),
        target: steering ? null : p.moveTarget,
        through: this.through,
        pace,
      },
      this.snow,
      dt,
    );
    if (out.arrived) p.moveTarget = null;
    if (out.pushed) this.emit({ kind: 'ride', cue: 'push', at: { ...ride.pos } });
    if (out.launched) this.emit({ kind: 'ride', cue: 'takeoff', at: { ...ride.pos } });
    if (out.landing && !out.tumbled) this.emit({ kind: 'ride', cue: out.landing.quality === 'clean' ? 'land' : 'hard-land', at: { ...ride.pos } });
    if (out.tumbled) {
      this.emit({ kind: 'ride', cue: 'tumble', at: { ...ride.pos } });
      this.toast(out.landing && !out.hit ? 'Hard landing. Take a moment to recover, then ride on.'
        : `You hit ${HIT_WORDS[ride.lastHit?.kind ?? 'rock']} and went down. Take it slower through here`, 'warn');
    } else if (out.hit && ride.bumps !== this.bumpsSeen && out.hit.kind !== 'edge') {
      this.emit({ kind: 'ride', cue: 'bump', at: { ...ride.pos } });
    }
    this.bumpsSeen = ride.bumps;
    p.pos = { ...ride.pos };
    p.facing = headingVec(ride);
    p.moving = ride.speed > 1.5;
    return out;
  }

  // -------------------------------------------------------------------------
  // Hourglass Timberline's gate
  // -------------------------------------------------------------------------

  /**
   * Record patrol's look at Hourglass Timberline: the first inspection of the day, or a recheck. A pass opens the
   * gate, or leaves it on the hold that is still on; a fail closes it. It touches no sector and no gate into the
   * gully, and none of those touch it.
   */
  inspectTimberline(passed: boolean, finding = ''): Result {
    const gate = this.state.timberline;
    if (!gate) return no('Hourglass Timberline is not operated today');
    recordTimberlineInspection(gate, passed, finding);
    return OK;
  }

  /** The recheck a run posted `needs-recheck` is waiting for. Refused when it is not waiting for one. */
  recheckTimberline(passed: boolean, finding = ''): Result {
    const gate = this.state.timberline;
    if (!gate) return no('Hourglass Timberline is not operated today');
    if (gate.status !== 'needs-recheck') return no('Hourglass Timberline is not waiting on a recheck');
    recordTimberlineInspection(gate, passed, finding);
    return OK;
  }

  /** Put a hold on the Timberline gate, or lift it with null. Lifting one leaves the run needing a recheck. */
  holdTimberline(reason: string | null): Result {
    const gate = this.state.timberline;
    if (!gate) return no('Hourglass Timberline is not operated today');
    holdTimberline(gate, reason);
    return OK;
  }

  /** Something has changed on an open or held run: shut it until patrol has rechecked it. */
  requireTimberlineRecheck(why: string): Result {
    const gate = this.state.timberline;
    if (!gate) return no('Hourglass Timberline is not operated today');
    if (gate.status === 'closed' || gate.status === 'pending-inspection') return no('Hourglass Timberline has not passed an inspection today');
    requireTimberlineRecheck(gate, why);
    return OK;
  }

  // -------------------------------------------------------------------------
  // Map marks
  // -------------------------------------------------------------------------

  markZone(zoneId: ZoneId | null): Result {
    const blocked = this.guard(true);
    if (blocked) return blocked;
    this.state.mark = zoneId;
    return OK;
  }

  setWaypoint(pos: Vec, label: string, landmarkId: LandmarkId | null = null): Result {
    const blocked = this.guard(true);
    if (blocked) return blocked;
    this.state.waypoint = { pos: { ...pos }, label, landmarkId };
    return OK;
  }

  setWaypointToLandmark(id: LandmarkId): Result {
    return this.setWaypoint(LANDMARKS[id].pos, LANDMARKS[id].name, id);
  }

  clearWaypoint(): Result {
    const blocked = this.guard(true);
    if (blocked) return blocked;
    this.state.waypoint = null;
    return OK;
  }

  // -------------------------------------------------------------------------
  // Briefing
  // -------------------------------------------------------------------------

  protected budgetLeft(): number {
    return this.state.briefing.budgetTotal - this.state.briefing.budgetUsed;
  }

  droneWindOver(zoneId: ZoneId): number {
    return Math.round(this.state.weather.windKmh * ZONES[zoneId].exposure);
  }

  checkRecon(kind: 'field' | 'drone', zoneId: ZoneId): string | null {
    const s = this.state;
    if (s.phase !== 'briefing') return 'Briefing recon is over. Use the drone or a control point in the field';
    const k = this.#hidden.knowledge[zoneId];
    if (kind === 'field') {
      if (ZONES[zoneId].kind === 'boundary') return 'Out of bounds: no field site in Hourglass';
      if (k.weakLayer === 'tested') return 'Field site already visited';
      if (this.budgetLeft() < TUNING.fieldMinutes) return `Needs ${TUNING.fieldMinutes} min, ${this.budgetLeft()} min left`;
      return null;
    }
    if (k.weakLayer !== 'none' || k.loadSeen) return 'Already looked at this zone';
    if (s.drone.batteries <= 0) return 'Drone batteries are flat';
    const busy = this.droneBusy();
    if (busy) return busy;
    const wind = this.droneWindOver(zoneId);
    if (wind > TUNING.droneWindLimitKmh) return `Wind over ${ZONES[zoneId].name} is ${wind} km/h, above the drone's ${TUNING.droneWindLimitKmh} km/h limit`;
    if (this.budgetLeft() < TUNING.droneMinutes) return `Needs ${TUNING.droneMinutes} min, ${this.budgetLeft()} min left`;
    return null;
  }

  recon(kind: 'field' | 'drone', zoneId: ZoneId): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkRecon(kind, zoneId);
    if (reason) return no(reason);
    const s = this.state;
    const minutes = kind === 'field' ? TUNING.fieldMinutes : TUNING.droneMinutes;
    s.briefing.budgetUsed += minutes;
    s.facts.budgetUsed = s.briefing.budgetUsed;
    s.facts.recon.push({ kind, zoneId, minutes });
    if (kind === 'drone') {
      // The time and the battery are spent at launch. What the camera sees is filed when it has flown the zone.
      s.drone.batteries--;
      this.startFlight(zoneId, 'briefing');
      this.log('recon', `Drone flight at ${ZONES[zoneId].name} (${minutes} min of recon time).`);
      return OK;
    }
    this.observe(zoneId, kind);
    this.log('recon', `Field site visit at ${ZONES[zoneId].name} (${minutes} min of recon time).`);
    return OK;
  }

  /** Apply what a look at a zone teaches the crew. */
  protected observe(zoneId: ZoneId, source: 'field' | 'drone' | 'recheck'): void {
    const s = this.state;
    const z = s.zones[zoneId];
    const truth = this.#hidden.zones[zoneId];
    const k = this.#hidden.knowledge[zoneId];
    k.loadSeen = true;
    let text: string;
    if (source === 'drone') {
      if (k.weakLayer === 'none') k.weakLayer = 'hint';
      text = `Drone pass: ${describeSurface(truth.load, truth.weakLayer)}.`;
      // A photo only helps dispatch if it is on file before the call comes in.
      if (zoneId === 'hourglass' && !s.incident) {
        s.facts.intel = true;
        text += ' Terrain photo of the gully filed with dispatch.';
      }
    } else {
      k.weakLayer = 'tested';
      const where = ZONES[zoneId].controlPoint ? LANDMARKS[ZONES[zoneId].controlPoint as LandmarkId].name : ZONES[zoneId].name;
      text = `${source === 'recheck' ? 'Recheck' : 'Field site'} at ${where}: ${describeWeakLayer(truth.weakLayer)}; ${describeSurface(truth.load, truth.weakLayer)}.`;
    }
    z.inspected = true;
    const observation: Observation = { source, text, takenAt: s.phase === 'briefing' ? null : s.clock.shift, stale: false };
    z.observations.unshift(observation);
    this.refreshEstimate(zoneId);
  }

  checkSnowcatDecision(staged: boolean): string | null {
    const s = this.state;
    if (s.phase !== 'briefing') return 'The snowcat stays where the briefing left it';
    if (staged && s.briefing.catDecision !== 'staged' && this.budgetLeft() < TUNING.stageMinutes) {
      return `Staging takes ${TUNING.stageMinutes} min, ${this.budgetLeft()} min left`;
    }
    return null;
  }

  decideSnowcat(staged: boolean): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkSnowcatDecision(staged);
    if (reason) return no(reason);
    const s = this.state;
    const was = s.briefing.catDecision;
    if (staged && was !== 'staged') s.briefing.budgetUsed += TUNING.stageMinutes;
    if (!staged && was === 'staged') s.briefing.budgetUsed -= TUNING.stageMinutes;
    s.briefing.catDecision = staged ? 'staged' : 'base';
    s.facts.budgetUsed = s.briefing.budgetUsed;
    s.facts.catStaged = staged;
    placeSnowcat(s.cat, staged);
    return OK;
  }

  checkHeadOut(): string | null {
    if (this.state.phase !== 'briefing') return 'Already on the hill';
    if (this.state.briefing.catDecision === null) return 'Decide where the snowcat waits first';
    return null;
  }

  headOut(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkHeadOut();
    if (reason) return no(reason);
    const s = this.state;
    const staged = s.briefing.catDecision === 'staged';
    this.log(
      'staging',
      staged
        ? `Snowcat staged at Timberline Cache (${TUNING.stageMinutes} min of recon time).`
        : 'Snowcat left at Base Lodge. Recon time kept for observations.',
    );
    this.transition('opening');
    s.liftRunning = true;
    this.stepLifts(0);
    this.say('Dispatch', 'First chair is loading. Set your terrain before the storm pulse.', 'info');
    this.say('Ines', staged ? 'Cat is parked at Timberline Cache. Call when you need me.' : 'Cat is at Base Lodge. Call when you need me.', 'info');
    return OK;
  }

  // -------------------------------------------------------------------------
  // Closures and mitigation
  // -------------------------------------------------------------------------

  checkClose(zoneId: ZoneId): string | null {
    const z = this.state.zones[zoneId];
    if (ZONES[zoneId].kind === 'boundary') return 'Permanently closed: outside the operating area';
    if (z.status !== 'open') return 'Already closed';
    return null;
  }

  closeZone(zoneId: ZoneId): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkClose(zoneId);
    if (reason) return no(reason);
    const s = this.state;
    const z = s.zones[zoneId];
    z.status = 'closed';
    z.closedAt = s.clock.shift;
    s.facts.closures.push({ zoneId, at: s.clock.shift, phase: s.phase });
    this.log('closure', `${ZONES[zoneId].name} closed.`);
    this.emit({ kind: 'zone-status', zoneId, status: 'closed' });
    this.say('Dispatch', `${ZONES[zoneId].name} is closed. Ropes and signs are up at the gates.`, 'info');
    return OK;
  }

  checkReopen(zoneId: ZoneId): string | null {
    const z = this.state.zones[zoneId];
    if (ZONES[zoneId].kind === 'boundary') return 'Permanently closed: outside the operating area';
    if (z.status === 'open') return 'Already open';
    if (z.status === 'needs-recheck') return 'Needs recheck before it can reopen';
    if (this.state.phase === 'storm' || this.state.phase === 'incident' || this.state.phase === 'evacuation') return 'Lifts are on wind hold';
    return null;
  }

  reopenZone(zoneId: ZoneId): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkReopen(zoneId);
    if (reason) return no(reason);
    const s = this.state;
    s.zones[zoneId].status = 'open';
    s.zones[zoneId].closedAt = null;
    s.facts.reopenings.push({ zoneId, at: s.clock.shift });
    this.log('closure', `${ZONES[zoneId].name} reopened.`);
    this.emit({ kind: 'zone-status', zoneId, status: 'open' });
    this.say('Dispatch', `${ZONES[zoneId].name} is open.`, 'info');
    return OK;
  }

  protected crewInArc(zoneId: ManagedZoneId): string | null {
    const s = this.state;
    const cp = controlPointOf(zoneId);
    const polygon = ZONES[zoneId].polygon;
    if (pointInPolygon(s.player.pos, polygon)) return `You are inside ${ZONES[zoneId].name}`;
    if (dist(s.player.pos, cp.pos) < TUNING.cannonArc) return `You are inside the cannon arc at ${cp.name}`;
    if (pointInPolygon(s.tomas.pos, polygon) || dist(s.tomas.pos, cp.pos) < TUNING.cannonArc) return `Tomas is inside the cannon arc at ${cp.name}`;
    return null;
  }

  protected checkMitigationCommon(zoneId: ZoneId): string | null {
    const s = this.state;
    if (!this.controlWindow()) return s.phase === 'briefing' ? 'Control work starts once you head out' : 'Control work is suspended during the rescue';
    if (ZONES[zoneId].kind === 'boundary') return 'Outside the operating area: never controlled';
    const z = s.zones[zoneId];
    if (z.status === 'open') return `Close ${ZONES[zoneId].name} first`;
    if (z.status === 'needs-recheck') return 'Recheck the last result first';
    const guests = countGuestsIn(s.guests, zoneId);
    if (guests > 0) return `${guests} guest${guests === 1 ? '' : 's'} still inside ${ZONES[zoneId].name}`;
    return null;
  }

  checkCannon(zoneId: ZoneId): string | null {
    const common = this.checkMitigationCommon(zoneId);
    if (!ZONES[zoneId].cannonPreset) return `No cannon preset for ${ZONES[zoneId].name}`;
    if (common) return common;
    if (this.state.cannonCooldown > 0) return `Cannon crew resetting: ${Math.ceil(this.state.cannonCooldown)} s`;
    return this.crewInArc(zoneId as ManagedZoneId);
  }

  fireCannon(zoneId: ZoneId): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkCannon(zoneId);
    if (reason) {
      this.noteBlocked(zoneId, 'ridge-cannon', reason);
      return no(reason);
    }
    this.state.cannonCooldown = TUNING.cannonCooldown;
    this.mitigate(zoneId as ManagedZoneId, 'ridge-cannon');
    return OK;
  }

  /** The zone whose marked control point the player is standing at, if any. */
  controlPointZoneNear(pos: Vec): ManagedZoneId | null {
    for (const id of MANAGED_ZONE_IDS) {
      if (dist(pos, controlPointOf(id).pos) < TUNING.controlPointRange) return id;
    }
    return null;
  }

  checkCharge(): string | null {
    const s = this.state;
    if (!this.controlWindow()) return s.phase === 'briefing' ? 'Control work starts once you head out' : 'Control work is suspended during the rescue';
    if (s.charges <= 0) return 'No Patrol Charges left';
    if (s.player.mode === 'snowcat' || s.player.mode === 'towing') return 'Not while moving a patient';
    const zoneId = this.controlPointZoneNear(s.player.pos);
    if (!zoneId) return 'Stand at a marked control point (amber pole)';
    return this.checkMitigationCommon(zoneId);
  }

  useCharge(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const zoneId = this.controlPointZoneNear(this.state.player.pos);
    const reason = this.checkCharge();
    if (reason) {
      if (zoneId) this.noteBlocked(zoneId, 'patrol-charge', reason);
      return no(reason);
    }
    this.state.charges--;
    this.mitigate(zoneId as ManagedZoneId, 'patrol-charge');
    return OK;
  }

  protected noteBlocked(zoneId: ZoneId, tool: MitigationRecord['tool'], reason: string): void {
    if (ZONES[zoneId].kind !== 'managed') return;
    if (!/guest|inside|Tomas/.test(reason)) return;
    this.state.facts.blockedAttempts.push({ zoneId: zoneId as ManagedZoneId, tool, at: this.state.clock.shift, reason });
    this.log('mitigation', `${tool === 'ridge-cannon' ? 'Ridge Cannon' : 'Patrol Charge'} held at ${ZONES[zoneId].name}: ${reason.toLowerCase()}.`);
  }

  protected mitigate(zoneId: ManagedZoneId, tool: MitigationRecord['tool']): void {
    const s = this.state;
    const z = s.zones[zoneId];
    const toolName = tool === 'ridge-cannon' ? 'Ridge Cannon' : 'Patrol Charge';
    const released = this.instabilityOf(zoneId) >= RELEASE_THRESHOLD;
    const bandAtAction = { ...z.estimate };
    z.mitigations.push({ tool, at: s.clock.shift, released });
    s.facts.mitigations.push({ zoneId, tool, at: s.clock.shift, released, informed: z.inspected, bandAtAction });
    this.emit({ kind: 'blast', zoneId, tool });

    if (released) {
      this.release(zoneId, 'controlled');
      z.observations.unshift({ source: 'result', text: `${toolName}: slab released and ran onto the bench.`, takenAt: s.clock.shift, stale: false });
      this.say('Dispatch', `${toolName} on ${ZONES[zoneId].name}: release. Debris is on the bench. It needs a recheck before anyone calls it done.`, 'warn');
    } else {
      z.observations.unshift({ source: 'result', text: `${toolName}: no result. The slope did not react.`, takenAt: s.clock.shift, stale: false });
      this.say('Dispatch', `${toolName} on ${ZONES[zoneId].name}: no result. It still needs a recheck.`, 'info');
    }
    z.status = 'needs-recheck';
    this.emit({ kind: 'zone-status', zoneId, status: 'needs-recheck' });
    this.log('mitigation', `${toolName} on ${ZONES[zoneId].name}: ${released ? 'release' : 'no result'}. Status: needs recheck.`);
  }

  /** A slide runs in a zone. Updates the hidden snowpack and leaves debris. */
  protected release(zoneId: ZoneId, kind: 'controlled' | 'natural' | 'incident'): void {
    const s = this.state;
    s.slides.push({ id: this.nextId++, zoneId, kind, progress: 0, duration: TUNING.slideSeconds });
    if (!s.debris.some((d) => d.zoneId === zoneId)) {
      s.debris.push({ zoneId, kind, polygon: ZONES[zoneId].debrisPolygon, coverage: 0 });
    }
    this.emit({ kind: 'slide', zoneId, slideKind: kind });
    if (kind === 'incident') return;
    const z = s.zones[zoneId];
    this.#hidden.zones[zoneId] = afterRelease(this.#hidden.zones[zoneId]);
    z.released = kind;
    // What everyone can see changed; what is under the surface has to be looked at again.
    z.readings.loadEstimate = Math.round(this.#hidden.zones[zoneId].load * 20) / 20;
    this.#hidden.knowledge[zoneId] = { loadSeen: false, weakLayer: 'none' };
    this.refreshEstimate(zoneId);
  }

  checkRecheckHere(): { zoneId: ManagedZoneId | null; reason: string | null } {
    const s = this.state;
    const zoneId = this.controlPointZoneNear(s.player.pos);
    if (!zoneId) return { zoneId: null, reason: 'Stand at a marked control point' };
    if (s.phase === 'briefing') return { zoneId, reason: 'Finish the briefing first' };
    if (this.#hidden.knowledge[zoneId].weakLayer === 'tested') return { zoneId, reason: 'Already inspected since the last change' };
    if (s.player.channel) return { zoneId, reason: 'Busy' };
    return { zoneId, reason: null };
  }

  protected completeRecheck(zoneId: ManagedZoneId, by: 'lead' | 'tomas'): void {
    const s = this.state;
    const z = s.zones[zoneId];
    this.observe(zoneId, 'recheck');
    s.facts.rechecks.push({ zoneId, at: s.clock.shift, by });
    if (z.status === 'needs-recheck' || z.status === 'closed') {
      z.status = 'rechecked';
      this.emit({ kind: 'zone-status', zoneId, status: 'rechecked' });
    }
    const who = by === 'lead' ? 'You' : 'Tomas';
    this.log('mitigation', `${who} rechecked ${ZONES[zoneId].name}: estimate now ${bandLabel(z.estimate)}.`);
    this.say(by === 'lead' ? 'Dispatch' : 'Tomas', `${ZONES[zoneId].name} rechecked. Estimate: ${bandLabel(z.estimate)}. Your call whether it opens.`, 'good');
  }

  checkSendTomas(zoneId: ZoneId): string | null {
    const s = this.state;
    if (ZONES[zoneId].kind === 'boundary') return 'Nobody gets posted out of bounds';
    if (!this.controlWindow()) return s.phase === 'briefing' ? 'Tomas rides up on first chair. Post him once you head out' : 'Tomas is committed to the rescue';
    if (s.snowmobile.recovery) return 'Tomas is completing vehicle recovery';
    if (s.tomas.state === 'rechecking') return 'Tomas is mid-inspection';
    const cp = controlPointOf(zoneId as ManagedZoneId);
    if (s.tomas.state === 'posted' && dist(s.tomas.pos, cp.pos) < 40) return `Tomas is already at ${cp.name}`;
    if (s.tomas.state === 'traveling' && s.tomas.zoneId === zoneId) return `Tomas is already heading to ${cp.name}`;
    return null;
  }

  sendTomas(zoneId: ZoneId): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkSendTomas(zoneId);
    if (reason) return no(reason);
    const s = this.state;
    const id = zoneId as ManagedZoneId;
    const cp = controlPointOf(id);
    const from = nearestNode(s.tomas.pos, 'snowmobile');
    const route = findRoute(from, ZONES[id].controlPoint as NodeId, 'snowmobile', new Set(['bowl-traverse']));
    s.tomas.path = route ? route.points : [{ ...cp.pos }];
    this.towReturn = null;
    s.tomas.pathIndex = 0;
    s.tomas.state = 'traveling';
    s.tomas.zoneId = id;
    s.tomas.post = cp.id;
    s.tomas.status = `Riding to ${cp.name}`;
    this.log('crew', `Tomas sent to ${cp.name}.`);
    this.say('Tomas', `Copy. Heading for ${cp.name}.`, 'info');
    return OK;
  }

  checkReport(): string | null {
    return this.state.phase === 'opening' ? null : 'Nothing to report yet';
  }

  /** End the opening window early: the terrain is as set as it is going to be. */
  reportTerrainSet(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkReport();
    if (reason) return no(reason);
    this.state.clock.openingRemaining = 0;
    this.beginStorm();
    return OK;
  }

  // -------------------------------------------------------------------------
  // Drone
  // -------------------------------------------------------------------------

  protected droneBusy(): string | null {
    const flight = this.state.drone.flight;
    if (!flight) return null;
    return flight.stage === 'landed' ? 'Drone just landed: swapping the battery' : 'Drone is already in the air';
  }

  checkDrone(zoneId: ZoneId | null): string | null {
    const s = this.state;
    if (s.drone.batteries <= 0) return 'Drone batteries are flat';
    const busy = this.droneBusy();
    if (busy) return busy;
    if (s.phase === 'evacuation') return 'Nothing left to scout';
    if (s.phase === 'storm') return 'Hold: storm pulse coming through';
    if (!zoneId) return 'Select or mark a zone on the map first';
    if (s.phase === 'briefing') return this.checkRecon('drone', zoneId);
    const wind = this.droneWindOver(zoneId);
    if (wind > TUNING.droneWindLimitKmh) return `Wind over ${ZONES[zoneId].name} is ${wind} km/h, above the drone's ${TUNING.droneWindLimitKmh} km/h limit`;
    if (s.phase === 'incident') {
      if (zoneId !== 'hourglass') return 'The drone is needed over the debris';
      if (s.people.every((p) => p.excavated)) return s.people.length > 1 ? 'Everyone is already found' : 'The guest is already found';
      if (this.#hidden.debrisScanned) return 'Debris already photographed';
      return null;
    }
    const k = this.#hidden.knowledge[zoneId];
    if (k.loadSeen) return 'Nothing new for the drone to see here';
    return null;
  }

  launchDrone(zoneId: ZoneId | null): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkDrone(zoneId);
    if (reason) return no(reason);
    const s = this.state;
    const id = zoneId as ZoneId;
    if (s.phase === 'briefing') return this.recon('drone', id);
    s.drone.batteries--;
    this.startFlight(id, s.phase === 'incident' ? 'debris' : 'opening');
    return OK;
  }

  /** Put the drone in the air from its pad. Every launch, in every phase, comes through here. */
  protected startFlight(zoneId: ZoneId, purpose: DroneFlight['purpose']): void {
    const s = this.state;
    s.drone.flight = planFlight(zoneId, purpose, purpose === 'debris' ? this.debrisSector() : null);
    s.drone.pos = { ...s.drone.flight.base };
    s.drone.altitude = 0;
    this.emit({ kind: 'vehicle', what: 'drone-launch' });
    this.toast(`Drone away to ${ZONES[zoneId].name}`, 'info');
  }

  /**
   * What a debris flight covers: the slide path from where the party was last seen
   * down through the search area. All of it is on the dispatch call already.
   */
  protected debrisSector(): { center: Vec; radius: number } | null {
    const incident = this.state.incident;
    if (!incident) return null;
    const area = incident.searchArea;
    const top = Math.min(incident.lastKnown.y - 40, area.center.y - area.radius);
    const bottom = area.center.y + area.radius;
    return { center: { x: area.center.x, y: (top + bottom) / 2 }, radius: (bottom - top) / 2 };
  }

  protected stepDrone(dt: number): void {
    const s = this.state;
    const flight = s.drone.flight;
    if (!flight) return;
    const wasScanning = flight.stage === 'scanning';
    const entered = stepDroneFlight(s.drone, dt);
    if (wasScanning || flight.stage === 'scanning') this.droneLook(flight);
    for (const stage of entered) {
      if (stage === 'scanning') this.emit({ kind: 'vehicle', what: 'drone-scan' });
      else if (stage === 'returning') this.droneScanned(flight);
      else if (stage === 'landed') this.emit({ kind: 'vehicle', what: 'drone-back' });
    }
  }

  /**
   * What the camera picks up as it passes: things lying on the surface, and only
   * while they are under it. It never sees a buried person and never marks one.
   */
  protected droneLook(flight: DroneFlight): void {
    const s = this.state;
    const truth = this.#hidden.incident;
    if (flight.purpose !== 'debris' || s.phase !== 'incident' || !truth || s.people.every((p) => p.excavated)) return;
    for (const clue of truth.clues) {
      if (s.search.spottedClues.some((c) => c.id === clue.id) || dist(s.drone.pos, clue.pos) > flight.footprint) continue;
      const investigated = s.search.markers.some((m) => m.kind === 'clue-found' && dist(m.center, clue.pos) < 5);
      s.search.spottedClues.push({ id: clue.id, pos: { ...clue.pos }, investigated });
      this.toast('Drone camera: object on the surface marked', 'info');
    }
  }

  /** The sweep is complete: file what it showed. The drone still has to fly home. */
  protected droneScanned(flight: DroneFlight): void {
    const s = this.state;
    if (flight.purpose === 'debris') {
      if (s.phase !== 'incident') return;
      this.#hidden.debrisScanned = true;
      const seen = s.search.spottedClues.length;
      const what = seen === 0 ? 'Nothing is lying on the surface in that sector.' : `${COUNT_WORDS[seen] ?? seen} object${seen === 1 ? '' : 's'} on the surface ${seen === 1 ? 'is' : 'are'} marked.`;
      this.say('Drone', `Debris photographed. ${what} The camera cannot see under the snow.`, 'info');
      this.log('search', seen === 0 ? 'Drone pass over the debris found nothing on the surface.' : 'Drone pass over the debris marked surface objects.');
      return;
    }
    this.observe(flight.zoneId, 'drone');
    if (flight.purpose === 'opening') this.log('recon', `Drone flight over ${ZONES[flight.zoneId].name} during opening.`);
    this.say('Drone', `${ZONES[flight.zoneId].name}: ${s.zones[flight.zoneId].observations[0].text}`, 'info');
  }

  // -------------------------------------------------------------------------
  // Search
  // -------------------------------------------------------------------------

  /** What Moxie can find right now: only people nobody has located yet. */
  protected moxieTruth(): MoxieTruth | null {
    const s = this.state;
    const truth = this.#hidden.incident;
    if (s.phase !== 'incident' || !truth) return null;
    const targets = truth.people.filter((p) => s.people[p.id].status === 'unlocated').map((p) => ({ id: p.id, scent: p.scent, alertPoint: p.alertPoint }));
    return targets.length > 0 ? { targets, clues: truth.clues } : null;
  }

  protected stillBuried(): BuriedTruth[] {
    const truth = this.#hidden.incident;
    return truth ? truth.people.filter((p) => !this.state.people[p.id].excavated) : [];
  }

  protected locate(personId: number, by: 'moxie' | 'probe'): void {
    const person = this.state.people[personId];
    if (!person || person.status !== 'unlocated') return;
    person.status = 'located';
    person.locatedBy = by;
    this.#hidden.locatedAt[personId] = this.state.clock.shift;
  }

  checkMoxieSearch(target: Vec | null): string | null {
    const s = this.state;
    if (s.phase === 'briefing' || s.phase === 'opening' || s.phase === 'storm') return 'Moxie searches once dispatch gives a search area';
    if (s.phase === 'evacuation' || s.people.every((p) => p.excavated)) return s.people.length > 1 ? 'Her work is done: everyone is out' : 'Her work is done: the guest is out';
    if (s.patient) return `Moxie stays close until ${s.patient.name} is stable`;
    if (s.player.mode === 'snowcat') return 'Not from inside the snowcat';
    if (s.player.mode === 'snowmobile' && s.moxie.aboard && !this.snowmobileCanDismount()) return 'Stop the snowmobile before sending Moxie';
    const m = s.moxie;
    if (m.state === 'recovering') return `Moxie is recovering: ${Math.ceil(m.recoverIn)} s`;
    if (m.state === 'ranging' || m.state === 'clue' || m.state === 'interest') return 'Moxie is working. Recall her first';
    if (m.stamina < MOXIE.minToSend) return 'Moxie is too tired to range';
    if (target && dist(target, s.player.pos) > MOXIE.maxSendDistance) return `Too far: send her within ${metresText(MOXIE.maxSendDistance)} of you`;
    return null;
  }

  sendMoxieTo(target: Vec): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkMoxieSearch(target);
    if (reason) return no(reason);
    const s = this.state;
    sendMoxie(s.moxie, this.moxieBrain, target);
    this.moxieResume = false;
    s.facts.moxieSends = s.moxie.sends;
    this.emit({ kind: 'moxie', cue: 'send' });
    this.log('search', `Moxie sent to search (send ${s.moxie.sends}).`);
    return OK;
  }

  checkMoxieRecall(): string | null {
    const st = this.state.moxie.state;
    if (st === 'heel' || st === 'recovering') return 'Moxie is already with you';
    if (st === 'returning') return 'Moxie is already coming back';
    return null;
  }

  recallMoxie(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkMoxieRecall();
    if (reason) return no(reason);
    recallMoxie(this.state.moxie);
    this.emit({ kind: 'moxie', cue: 'recall' });
    return OK;
  }

  checkPing(): string | null {
    const s = this.state;
    if (s.phase !== 'incident') return s.phase === 'evacuation' ? 'The guest is already out' : 'Nothing to search for yet';
    if (s.patient && s.people.some((p) => !p.excavated)) return `Stabilise ${s.patient.name} first`;
    if (s.search.strike) return 'Location confirmed. Dig';
    if (s.player.mode !== 'foot') return 'Use the Echo Probe on foot';
    if (s.search.pingCooldown > 0) return 'Probe settling';
    return null;
  }

  ping(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkPing();
    if (reason) return no(reason);
    const s = this.state;
    // The probe hears whoever is closest and still under the snow.
    let nearest: BuriedTruth | null = null;
    for (const person of this.stillBuried()) {
      if (!nearest || dist(s.player.pos, person.buried) < dist(s.player.pos, nearest.buried)) nearest = person;
    }
    if (!nearest) return no('Nobody left to find');
    const d = dist(s.player.pos, nearest.buried);
    const reading = probeReading(d, this.#hidden.lastProbeDistance, s.clock.shift, s.player.pos);
    this.#hidden.lastProbeDistance = d;
    s.search.lastReading = reading;
    s.search.pings++;
    s.search.pingCooldown = PROBE.cooldown;
    s.facts.pings = s.search.pings;
    if (s.facts.moxieAlertAt === null) s.facts.pingsBeforeAlert++;
    this.emit({ kind: 'probe', reading });

    if (reading.band === 'strike') {
      const alert = s.search.markers.find((m) => m.kind === 'alert' && m.personId === nearest.id);
      s.search.strike = { ...s.player.pos };
      this.#hidden.strikeId = nearest.id;
      this.locate(nearest.id, 'probe');
      s.facts.strikeAt = s.clock.shift;
      s.facts.strikeInsideAlert = !!alert && dist(s.player.pos, alert.center) <= alert.radius;
      this.addMarker('strike', s.player.pos, 22, 'Confirmed strike', undefined, nearest.id);
      this.log('search', `Echo Probe strike after ${s.search.pings} ping${s.search.pings === 1 ? '' : 's'}${s.facts.strikeInsideAlert ? ", inside Moxie's alert area" : ''}.`);
      this.say('Dispatch', 'Strike confirmed. Dig. Snowcat and helicopter can be called now.', 'good');
    }
    return OK;
  }

  protected addMarker(kind: SearchMarkerKind, center: Vec, radius: number, label: string, flow?: Vec, personId?: number): void {
    this.state.search.markers.push({ id: this.nextId++, kind, center: { ...center }, radius, label, flow, personId, at: this.state.clock.shift });
  }

  protected clueNear(pos: Vec): { id: number; pos: Vec } | null {
    const s = this.state;
    const truth = this.#hidden.incident;
    if (!truth) return null;
    const flagged = [
      ...s.search.markers.filter((m) => m.kind === 'interest').map((m) => m.center),
      ...s.search.spottedClues.filter((c) => !c.investigated).map((c) => c.pos),
    ];
    if (!flagged.some((f) => dist(f, pos) < 62)) return null;
    const found = truth.clues.find((c) => dist(c.pos, pos) < 80 && !s.search.markers.some((m) => m.kind === 'clue-found' && dist(m.center, c.pos) < 5));
    return found ? { id: found.id, pos: found.pos } : null;
  }

  protected investigate(): Result {
    const s = this.state;
    const truth = this.#hidden.incident as IncidentTruth;
    const near = this.clueNear(s.player.pos);
    if (!near) return no('Nothing to investigate here');
    const clue = truth.clues.find((c) => c.id === near.id) as IncidentTruth['clues'][number];
    s.search.markers = s.search.markers.filter((m) => !(m.kind === 'interest' && dist(m.center, clue.pos) < 62));
    for (const c of s.search.spottedClues) if (c.id === clue.id) c.investigated = true;
    this.addMarker('clue-found', clue.pos, 18, `Surface clue: ${clue.kind}`, clue.flow);
    s.facts.cluesInvestigated++;
    const downhill = clue.flow.y > 0.25 ? 'downhill' : clue.flow.y < -0.25 ? 'uphill' : 'across the slope';
    const side = clue.flow.x > 0.35 ? ' and east' : clue.flow.x < -0.35 ? ' and west' : '';
    this.log('search', `Investigated a surface clue (${clue.kind}).`);
    this.say('Dispatch', `A ${clue.kind} on the surface, not a burial. The slide carried things ${downhill}${side} from here. The arrow shows the flow.`, 'info');
    return OK;
  }

  protected dig(): Result {
    const s = this.state;
    if (s.search.digCooldown > 0) return OK;
    s.search.digCooldown = DIG.strokeCooldown;
    s.search.digProgress = Math.min(1, s.search.digProgress + DIG.perStroke);
    this.emit({ kind: 'dig' });
    if (s.search.digProgress >= 1) this.completeExcavation();
    return OK;
  }

  protected completeExcavation(): void {
    const s = this.state;
    const id = this.#hidden.strikeId;
    if (id === null || !s.search.strike) return;
    const patient = this.raisePatient(id, s.search.strike);
    if (!patient) return;
    this.log('rescue', `${patient.name} excavated ${this.clockText(s.clock.incident ?? 0)} after dispatch. Condition: ${patient.condition}.`);
    this.say('Dispatch', `${patient.name} is out of the snow. Condition ${patient.condition.toLowerCase()}. Stabilise before you move them.`, 'good');
  }

  /** Someone who was missing is now in the Lead's hands at `pos`: they become the patient. */
  protected raisePatient(id: number, pos: Vec): PatientState | null {
    const s = this.state;
    const truth = this.#hidden.incident;
    if (s.patient || !truth || !truth.people[id]) return null;
    const buried = truth.people[id];
    const person = s.people[id];
    if (person.excavated) return null;
    const vitality = this.#hidden.vitality[id];
    s.patient = {
      personId: id,
      name: buried.name,
      pos: { ...pos },
      vitality,
      condition: conditionOf(vitality),
      stabilizeStep: 0,
      stabilized: false,
      carrier: 'snow',
    };
    person.excavated = true;
    person.name = buried.name;
    person.pos = { ...s.patient.pos };
    person.condition = s.patient.condition;
    s.facts.excavatedAt = s.clock.shift;
    s.facts.vitalityAtExcavation = vitality;
    s.facts.rescues.push({
      personId: id,
      name: buried.name,
      locatedBy: person.locatedBy ?? 'probe',
      locatedAt: this.#hidden.locatedAt[id] ?? s.clock.shift,
      excavatedAt: s.clock.shift,
      stabilizedAt: null,
      vitalityAtExcavation: vitality,
    });
    // Moxie comes in off this find. If she is already working toward, or holding, someone else, she stays on that.
    const m = s.moxie;
    const busyElsewhere = (m.state === 'ranging' || m.state === 'clue' || m.state === 'interest' || (m.state === 'alert' && this.moxieBrain.alertId !== id)) && s.people.some((p) => !p.excavated);
    if (m.state !== 'recovering' && !busyElsewhere) {
      m.state = 'heel';
      m.target = null;
      this.moxieBrain.auto = false;
      this.moxieBrain.alertId = null;
    }
    this.emit({ kind: 'found' });
    return s.patient;
  }

  /**
   * After a rescue that leaves people unlocated, Moxie ranges out again by herself.
   * She works from what the crew can already see, pocket by pocket, so she finds the
   * next scent the way she found the first: by crossing it.
   */
  protected stepMoxieResume(): void {
    if (!this.moxieResume || this.state.control.owner === 'moxie') return;
    const s = this.state;
    const m = s.moxie;
    const missing = s.people.filter((p) => p.status === 'unlocated').length;
    if (s.phase !== 'incident' || !s.incident || missing === 0) {
      this.moxieResume = false;
      return;
    }
    if (s.patient || s.player.mode === 'snowcat') return;
    if (m.state === 'ranging' || m.state === 'clue' || m.state === 'interest' || m.state === 'alert') {
      this.moxieResume = false;
      return;
    }
    if (m.state === 'recovering' || m.stamina < MOXIE.minToSend) {
      if (m.state === 'heel') m.cue = 'Catching her breath before she ranges again';
      return;
    }
    this.moxieResume = false;
    if (!resumeMoxie(m, this.moxieBrain, this.resumePockets(s.incident.searchArea))) {
      this.say('Moxie', 'Moxie has worked every pocket in the search area. Send her somewhere new, or finish with the Echo Probe.', 'dog');
      return;
    }
    s.facts.moxieResumes++;
    this.emit({ kind: 'moxie', cue: 'resume' });
    this.log('search', `Moxie ranged out again on her own with ${missing} still missing.`);
    this.say('Moxie', 'Moxie is off again without being asked: nose down, casting across the debris for a new line.', 'dog');
  }

  /** Where Moxie works next when she ranges out on her own: the pockets of the search area nobody has cleared. */
  protected resumePockets(area: { center: Vec; radius: number }): Vec[] {
    return searchPockets(area, this.state.moxie.pos, this.state.search.markers);
  }

    protected dogGroundOpen(p: Vec): boolean {
    const z = zoneAt(p);
    return !z || !this.isRestricted(z.id);
  }

  protected stepMoxieControl(dt: number, ctx: MoxieContext, surfaceGuestAt: (id: number) => Vec | null = () => null): void {
    const s = this.state;
    const allowed = (p: Vec) => this.dogGroundOpen(p);
    if (s.control.owner === 'moxie') {
      this.dogDriver.step(s, this.snow, this.moxieBrain, ctx, dt, allowed, surfaceGuestAt);
      const c = s.control.moxie;
      if (s.phase === 'incident') this.moxiePoint.note(s.moxie.pos, c.clue, c.speed <= 1 && c.jumpHeight === 0, s.clock.shift, dt);
      else this.moxiePoint.clear();
    } else if (!this.dogDriver.coastToAI(s, this.snow, dt, allowed)) {
      const from = s.moxie.pos;
      stepMoxie(s.moxie, this.moxieBrain, ctx, dt);
      this.dogDriver.sampleAI(s, from, dt);
    }
  }

  protected clockText(seconds: number): string {
    const total = Math.max(0, Math.round(seconds));
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
  }

  // -------------------------------------------------------------------------
  // Evacuation
  // -------------------------------------------------------------------------

  checkCallSnowcat(): string | null {
    const s = this.state;
    if (s.phase !== 'incident' && s.phase !== 'evacuation') return 'Ines holds the cat until there is a patient';
    if (s.facts.strikeAt === null) return 'The snowcat rolls once a location is confirmed';
    if (s.patient?.carrier === 'delivered' || s.patient?.carrier === 'helicopter') return 'Patient already handed off';
    if (s.cat.state === 'enroute') return `Already climbing: ${metresText(s.cat.remaining)} to go`;
    if (s.cat.state === 'waiting') return 'Already waiting at Bowl Bench';
    if (s.cat.state === 'driven') return 'You are driving it';
    if (s.patient?.carrier === 'snowcat') return 'Patient is already aboard the snowcat';
    return null;
  }

  /** On a patrol shift, the patient is secured in the snowcat and has not been handed over yet. */
  protected patientAboardSnowcat(): boolean {
    const s = this.state;
    return !s.tour && !s.playground && s.patient?.carrier === 'snowcat' && s.facts.deliveredAt === null;
  }

  callSnowcat(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkCallSnowcat();
    if (reason) return no(reason);
    const s = this.state;
    const from = s.cat.at;
    const routeLength = callSnowcat(s.cat);
    s.facts.cat.calledAt = s.clock.shift;
    s.facts.cat.from = from;
    s.facts.cat.routeLength = routeLength;
    this.emit({ kind: 'vehicle', what: 'cat-called' });
    this.log('evac', `Snowcat called from ${NODE_NAMES[from]}: ${metresText(routeLength)} to Bowl Bench.`);
    this.say('Ines', `Rolling from ${NODE_NAMES[from]}. ${metresText(routeLength)} to Bowl Bench.`, 'info');
    return OK;
  }

  checkCallHelicopter(): string | null {
    const s = this.state;
    if (s.heli.state === 'inbound') return 'Already inbound';
    if (s.heli.state === 'landed') return 'Already on the pad';
    if (s.heli.state === 'departing' || s.heli.state === 'gone') return 'Already away with the patient';
    if (s.weather.ceiling === 'grounded') return 'Grounded: ceiling below minimums';
    if (s.phase !== 'incident' && s.phase !== 'evacuation') return 'The helicopter launches for a confirmed patient';
    if (s.weather.ceiling !== 'flyable') return 'Ceiling marginal: not cleared to launch';
    if (s.facts.strikeAt === null) return 'The helicopter launches once a location is confirmed';
    if (s.patient?.carrier === 'snowcat') return 'Patient is already in the snowcat';
    const pad = LANDMARKS['bench-lz'].pos;
    if (guestsNear(s.guests, pad, EVAC.lzRadius) > 0) return 'Landing zone not clear: guests on the pad';
    if (dist(s.cat.pos, pad) < EVAC.lzRadius) return 'Landing zone not clear: snowcat on the pad';
    return null;
  }

  callHelicopter(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkCallHelicopter();
    if (reason) return no(reason);
    const s = this.state;
    s.heli.state = 'inbound';
    s.heli.timer = 0;
    s.facts.heli.calledAt = s.clock.shift;
    this.emit({ kind: 'vehicle', what: 'heli-called' });
    this.log('evac', 'Helicopter called to Bench Landing Zone.');
    this.say('Flight', `Lifting from the valley. ${EVAC.heliEta} seconds to Bench Landing Zone.`, 'info');
    return OK;
  }

  /**
   * The machine stays in its bay, short of the building. The medical team meets it there and takes the patient
   * the rest of the way, to where every patient is handed over: the receiving door's own anchor.
   */
  private handOffAtAid(): void {
    const patient = this.state.patient;
    if (!patient) return;
    patient.pos = { ...AID_UNLOAD.handoff };
    this.log('evac', `The Aid Station's medical team met the snowcat in the unloading bay and took ${patient.name} in through the receiving door.`);
  }

  protected deliver(mode: EvacMode): void {
    const s = this.state;
    const patient = s.patient;
    if (!patient || s.facts.deliveredAt !== null) return;
    s.facts.deliveredAt = s.clock.shift;
    s.facts.evacMode = mode;
    s.facts.vitalityAtDelivery = patient.vitality;
    s.clock.incidentRunning = false;
    this.wrapTimer = mode === 'helicopter' ? EVAC.heliDepart + 1 : TUNING.wrapSeconds;
    this.emit({ kind: 'delivered', mode });
    const how = mode === 'helicopter' ? 'handed to the flight crew at Bench Landing Zone' : mode === 'snowcat' ? 'delivered to the Base Aid Station by snowcat' : 'towed by hand to the Base Aid Station';
    this.log('evac', `${patient.name} ${how}. Condition: ${patient.condition}. Incident clock ${this.clockText(s.clock.incident ?? 0)}.`);
    const others = s.people.length - 1;
    const rest = others > 0 ? ` The follow-up team has the other${others === 1 ? '' : 's'} on ${others === 1 ? 'a sled' : 'sleds'} behind you. All accounted for.` : '';
    this.say('Dispatch', `${patient.name} ${how}.${rest} Good work, Lead.`, 'good');
  }

  // -------------------------------------------------------------------------
  // Context interaction (E)
  // -------------------------------------------------------------------------

  protected liftPermission(id: LiftId): LiftPermission | null {
    const s = this.state;
    if (!s.liftRunning) return s.phase === 'storm'
      ? { status: 'suspended', reason: 'Patrol wind hold' }
      : { status: 'closed', reason: 'Outside operating hours' };
    const issue = liftTerrainIssue(id, s.zones, undefined, s.debris);
    return issue ? { status: 'closed', reason: issue, returnToBase: true } : null;
  }

  protected nearbyLift(): LiftId | null {
    const p = this.state.player;
    if (p.mode !== 'foot' && p.mode !== 'ski') return null;
    return LIFT_IDS.filter((id) => dist(p.pos, LIFTS[id].base) < BOARD_RANGE)
      .sort((a, b) => dist(p.pos, LIFTS[a].base) - dist(p.pos, LIFTS[b].base))[0] ?? null;
  }

  protected liftInteraction(): Interaction | null {
    if (this.liftNetwork.locate('lead')) return null;
    const id = this.nearbyLift();
    if (!id) return null;
    const p = this.state.player;
    const reason = this.liftPermission(id)?.reason
      ?? (!liftAccepting(this.state.lifts[id]) ? 'The lift is finishing its recovery cycle' : null)
      ?? (p.channel || (p.ride?.down ?? 0) > 0 ? 'Finish what you are doing first' : null)
      ?? ((p.ride?.speed ?? p.hike?.speed ?? (p.moving ? 20 : 0)) > 8 ? 'Slow or stop in the loading area' : '');
    return { id: 'board-lift', label: `Board ${LIFTS[id].name}`, ok: !reason, reason };
  }

  cancelLiftQueue(): boolean {
    if (!this.leadAcceptsInput() || this.state.paused || !this.liftNetwork.cancel('lead')) return false;
    this.toast('Left the lift queue', 'info');
    return true;
  }

  protected onLiftEvent(event: LiftEvent): void {
    if (event.rider.startsWith('patrol:')) {
      const id = Number(event.rider.slice(7));
      const guest = this.state.guests[id];
      const brain = this.guestBrains[id];
      if (guest?.id === id && brain) patrolLiftEvent(guest, brain, event);
      return;
    }
    if (event.rider !== 'lead') return;
    const p = this.state.player;
    const lift = LIFTS[event.liftId];
    if (event.cue === 'boarded') {
      p.pos = { ...event.pos };
      p.moving = false;
      this.toast(`Aboard ${lift.name}`, 'good');
    } else if (event.cue === 'unloaded') {
      p.pos = { ...event.pos };
      p.facing = { x: 0, y: 1 };
      p.moving = false;
      if (p.mode === 'ski') this.mount();
      this.toast(`Unloaded from ${lift.name}`, 'good');
    } else if (event.cue === 'approaching') {
      this.toast(`${lift.name}: prepare to unload`, 'info');
    } else if (event.cue === 'queue-cleared') {
      this.say('Dispatch', `${lift.name} stopped accepting riders: ${this.state.lifts[event.liftId].reason}.`, 'warn');
    }
    this.emit(event);
  }

  protected liftRiderReady(id: LiftId, rider: LiftRider): boolean {
    if (rider === 'lead') return dist(this.state.player.pos, LIFTS[id].base) < 14;
    if (!rider.startsWith('patrol:')) return false;
    const guest = this.state.guests[Number(rider.slice(7))];
    return !!guest && guest.state === 'waiting' && dist(guest.pos, LIFTS[id].base) < 12;
  }

  protected stepGuestTraffic(dt: number): void {
    const s = this.state;
    stepGuests(s.guests, this.guestBrains, s.zones, this.guestRng, s.clock.shift, s.liftRunning, this.liftNetwork, dt);
  }

  /** Position the Lead before ordinary movement and leave transport authoritative while aboard. */
  protected stepLifts(dt: number): boolean {
    const p = this.state.player;
    const queued = this.liftNetwork.locate('lead');
    if (queued && !queued.passenger) {
      const base = LIFTS[queued.id].base;
      const d = dist(p.pos, base);
      if (d >= 1) {
        p.facing = normalize(sub(base, p.pos));
        p.pos = moveThrough(p.pos, add(p.pos, scale(p.facing, Math.min(d, 54 * dt))), OBSTACLE.rider, false).pos;
      }
    }
    this.liftNetwork.step(dt, (id) => this.liftPermission(id), (e) => this.onLiftEvent(e), (id, rider) => this.liftRiderReady(id, rider));
    const aboard = this.liftNetwork.locate('lead');
    if (aboard?.passenger) {
      const lift = LIFTS[aboard.id];
      const g = aboard.passenger;
      const pos = liftPosition(lift, g.elapsed, g.slot);
      if (dist(pos, p.pos) > 0.001) p.facing = normalize(sub(pos, p.pos));
      p.pos = pos;
      p.moving = false;
    }
    return !!(queued || aboard);
  }

  currentInteraction(): Interaction | null {
    const s = this.state;
    if (!this.leadAcceptsInput() || s.phase === 'briefing' || s.phase === 'debrief') return null;
    if (this.liftNetwork.locate('lead')) return null;
    const p = s.player;
    const good = (id: Interaction['id'], label: string): Interaction => ({ id, label, ok: true, reason: '' });
    const bad = (id: Interaction['id'], label: string, reason: string): Interaction => ({ id, label, ok: false, reason });

    if (p.mode === 'snowcat') {
      const motion = s.cat.motion;
      const aboard = this.patientAboardSnowcat();
      if (aboard && dist(p.pos, AID_UNLOAD.center) <= AID_UNLOAD.radius) {
        if (Math.abs(motion?.speed ?? 0) > EVAC.unloadSpeed) return bad('deliver-snowcat', 'Unload at the Base Aid Station', 'Stop the snowcat before unloading');
        return good('deliver-snowcat', 'Unload at the Base Aid Station');
      }
      if (motion?.status === 'blocked') return good('recover-snowcat', 'Recover Snowcat');
      // Told by how far the bay is, not the building: the machine never comes nearer the door than its bay.
      if (aboard && dist(p.pos, AID_UNLOAD.center) < EVAC.deliverRange) return bad('deliver-snowcat', 'Unload at the Base Aid Station', 'Pull into the marked unloading bay first');
      return null;
    }

    if (p.mode === 'towing') {
      if (s.heli.state === 'landed' && distanceToPad(p.pos) < EVAC.handoffRange) return good('handoff-helicopter', 'Hand off to the flight crew');
      if (dist(p.pos, s.cat.pos) < EVAC.loadRange) {
        if (s.cat.state === 'enroute') return bad('load-snowcat', 'Load the snowcat', 'The snowcat is still rolling');
        return good('load-snowcat', 'Load the patient into the snowcat');
      }
      if (dist(p.pos, NODES.aid) < EVAC.deliverRange) return good('deliver-sled', 'Deliver to the Base Aid Station');
      if (dist(p.pos, s.snowmobile.pos) < TUNING.mountRange) return bad('mount', 'Mount snowmobile', 'The snowmobile cannot carry a patient');
      return null;
    }

    if (p.mode === 'foot') {
      if (this.patientAboardSnowcat() && dist(p.pos, s.cat.pos) < EVAC.loadRange) return good('drive-snowcat', 'Drive Evacuation Snowcat');
      if (s.patient && !s.patient.stabilized && dist(p.pos, s.patient.pos) < 60) {
        if (p.channel) return bad('stabilize', `Stabilising: ${STABILIZE_STEPS[s.patient.stabilizeStep]}`, 'Hold still');
        return good('stabilize', `Stabilise (${s.patient.stabilizeStep + 1} of ${TUNING.stabilizeSteps})`);
      }
      if (s.search.strike && !s.patient && dist(p.pos, s.search.strike) < DIG.reach) return good('dig', 'Dig');
      if (s.phase === 'incident' && !s.patient && this.clueNear(p.pos)) return good('investigate', "Investigate what Moxie found");
    }

    const nearSled = p.mode === 'snowmobile' || (p.mode === 'foot' && !s.tour && !s.playground && dist(p.pos, s.snowmobile.pos) < TUNING.mountRange);
    const status = s.snowmobile.motion?.status;
    if (nearSled && towHoldsControl(s.snowmobile.recovery)) {
      return bad(p.mode === 'snowmobile' ? 'dismount' : 'mount', 'Tow in progress', 'Wait for Tomas to unhitch the snowmobile');
    }
    if (nearSled && status === 'tipped') return good('recover-snowmobile', 'Right Snowmobile');
    if (nearSled && s.snowmobile.motion && isSnowmobileDeepStuck(s.snowmobile.motion)) {
      if (p.mode === 'snowmobile') return good('dismount', 'Dismount for Recovery Shovel');
      if (p.channel?.kind === 'shovel-snowmobile') return bad('shovel-snowmobile', 'Digging Out Track', 'Hold still');
      const target = s.snowmobile.shovelTarget;
      if (target && this.canShovelAt(target)) {
        return dist(p.pos, target) <= TUNING.recoveryShovelReach
          ? good('shovel-snowmobile', 'Dig Out Track')
          : bad('shovel-snowmobile', 'Dig Out Track', 'Walk to the highlighted track');
      }
      return good('take-recovery-shovel', 'Take Recovery Shovel');
    }
    if (nearSled && status === 'bogged') return p.mode === 'snowmobile'
      ? good('dismount', 'Dismount to Push')
      : good('recover-snowmobile', 'Push Snowmobile Free');
    if (p.mode === 'snowmobile' && !this.snowmobileCanDismount()) return bad('dismount', 'Dismount', 'Slow to a stop before dismounting');

    const recheck = this.checkRecheckHere();
    if (recheck.zoneId && !recheck.reason && (p.mode === 'foot' || p.mode === 'snowmobile') && s.phase === 'opening') {
      return good('recheck', `Inspect ${ZONES[recheck.zoneId].name} from ${controlPointOf(recheck.zoneId).name}`);
    }

    const lift = this.liftInteraction();
    if (lift?.ok) return lift;
    if (p.mode === 'snowmobile') return good('dismount', 'Dismount');
    if (nearSled) return good('mount', 'Mount snowmobile');
    return lift;
  }

  interact(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const s = this.state;
    const action = this.currentInteraction();
    if (!action) return no('Nothing to do here');
    if (!action.ok) return no(action.reason);

    switch (action.id) {
      case 'board-lift': {
        const id = this.nearbyLift();
        if (!id || !this.liftNetwork.join(id, 'lead')) return no('Lift is unavailable');
        s.player.moveTarget = null;
        s.player.channel = null;
        s.player.moving = false;
        this.toast(`In line for ${LIFTS[id].name}`, 'info');
        return OK;
      }
      case 'mount':
        s.player.mode = 'snowmobile';
        s.player.pos = { ...s.snowmobile.pos };
        s.player.facing = normalize(s.snowmobile.facing);
        s.player.moveTarget = null;
        this.sledInput = null;
        this.sledNextLimitAt = s.clock.shift;
        this.emit({ kind: 'vehicle', what: 'mount' });
        return OK;
      case 'dismount':
        this.leaveSnowmobile(s.snowmobile.motion?.status === 'bogged');
        return OK;
      case 'recover-snowmobile':
        return this.recoverSnowmobile();
      case 'take-recovery-shovel':
        return this.takeRecoveryShovel();
      case 'shovel-snowmobile': {
        s.player.channel = { kind: 'shovel-snowmobile', elapsed: 0, duration: TUNING.recoveryShovelSeconds, origin: { ...s.player.pos } };
        s.player.moveTarget = null;
        s.player.moving = false;
        s.player.facing = normalize(sub(s.snowmobile.pos, s.player.pos));
        this.shovelStroke();
        return OK;
      }
      case 'recheck': {
        const zoneId = this.controlPointZoneNear(s.player.pos) as ManagedZoneId;
        s.player.channel = { kind: 'recheck', zoneId, elapsed: 0, duration: TUNING.recheckSeconds, origin: { ...s.player.pos } };
        s.player.moveTarget = null;
        return OK;
      }
      case 'investigate':
        return this.investigate();
      case 'dig':
        return this.dig();
      case 'stabilize':
        s.player.channel = { kind: 'stabilize', elapsed: 0, duration: TUNING.stabilizeStepSeconds, origin: { ...s.player.pos } };
        s.player.moveTarget = null;
        return OK;
      case 'load-snowcat': {
        const patient = s.patient;
        if (!patient) return no('No patient');
        // Loading only secures the patient. The Lead stays on the snow until they take the sticks themselves.
        patient.carrier = 'snowcat';
        patient.pos = { ...s.cat.pos };
        s.player.mode = 'foot';
        s.player.moving = false;
        s.player.moveTarget = null;
        s.facts.cat.loadedAt = s.clock.shift;
        s.facts.cat.loadedWhere = NODE_NAMES[s.cat.at];
        s.cat.status = 'Patient secured aboard. Ines is with them';
        this.emit({ kind: 'vehicle', what: 'cat-loaded' });
        this.emit({ kind: 'snowcat', cue: 'secured', at: { ...s.cat.pos }, strength: 1 });
        this.log('evac', `Patient loaded into the snowcat at ${NODE_NAMES[s.cat.at]}.`);
        this.say('Ines', 'Patient is secured aboard and warm. You drive, I will ride with them. Homeward to the Aid Station.', 'good');
        return OK;
      }
      case 'drive-snowcat': {
        const p = s.player;
        p.mode = 'snowcat';
        p.pos = { ...s.cat.pos };
        p.facing = normalize(s.cat.facing);
        p.moving = false;
        p.moveTarget = null;
        p.channel = null;
        this.through = false;
        this.catInput = null;
        this.catCoast = 0;
        this.catInBay = false;
        this.catNextToastAt = s.clock.shift;
        s.cat.state = 'driven';
        s.cat.status = 'You are driving. Ines is with the patient';
        s.cat.motion = newSnowcatMotion(s.cat.pos, snowcatHeading(s.cat.facing));
        this.emit({ kind: 'snowcat', cue: 'engine', at: { ...s.cat.pos }, strength: 1 });
        return OK;
      }
      case 'recover-snowcat':
        return this.recoverSnowcat();
      case 'handoff-helicopter': {
        const patient = s.patient;
        if (!patient) return no('No patient');
        patient.carrier = 'helicopter';
        s.player.mode = 'foot';
        s.heli.state = 'departing';
        s.heli.timer = 0;
        s.facts.heli.handoffAt = s.clock.shift;
        this.emit({ kind: 'vehicle', what: 'heli-departed' });
        this.deliver('helicopter');
        return OK;
      }
      case 'deliver-snowcat':
        if (s.cat.motion) haltSnowcat(s.cat.motion);
        this.catInput = null;
        this.through = false;
        s.player.moveTarget = null;
        s.player.moving = false;
        s.cat.status = 'Unloaded in the bay at the Base Aid Station';
        this.deliver('snowcat');
        this.handOffAtAid();
        return OK;
      case 'deliver-sled':
        this.deliver('sled');
        return OK;
      default:
        return no('Nothing to do here');
    }
  }

  /** Put the rider beside the machine rather than on top of it. */
  protected stepOffVehicle(): void {
    const p = this.state.player;
    const side = { x: -p.facing.y, y: p.facing.x };
    for (const k of [34, -34]) {
      const spot = add(p.pos, scale(side, k));
      if (walkable(spot) && !moveThrough(p.pos, spot, OBSTACLE.rider, false).hit) {
        p.pos = spot;
        return;
      }
    }
  }

  private leaveSnowmobile(parkIncident: boolean): void {
    const s = this.state;
    s.player.mode = 'foot';
    s.player.moving = false;
    s.player.moveTarget = null;
    this.sledInput = null;
    this.sledRockTap = false;
    if (!parkIncident) s.snowmobile.motion = undefined;
    this.stepOffVehicle();
    this.unloadSnowmobileDog();
    this.emit({ kind: 'vehicle', what: 'dismount' });
  }

  private canShovelAt(at: Vec): boolean {
    const zone = zoneAt(at);
    return walkable(at) && !this.inDenseDebris(at) && (!zone || !this.isRestricted(zone.id));
  }

  private takeRecoveryShovel(): Result {
    const { snowmobile: sled, player } = this.state;
    const rear = sub(sled.pos, scale(sled.facing, 28));
    const side = { x: -sled.facing.y, y: sled.facing.x };
    const spots = [33, -33, 22, -22].map((n) => add(rear, scale(side, n)))
      .sort((a, b) => dist(player.pos, a) - dist(player.pos, b));
    const spot = spots.find((at) => this.canShovelAt(at) && !moveThrough(player.pos, at, OBSTACLE.rider, false).hit);
    if (!spot) return no('No safe place to dig beside the track. Use the radio or continue on foot.');
    sled.shovelTarget = spot;
    return OK;
  }

  private shovelStroke(): void {
    const at = this.state.snowmobile.shovelTarget;
    if (at) this.emit({ kind: 'snowmobile', cue: 'shovel', at, strength: 1 });
  }

  private unloadSnowmobileDog(): void {
    const s = this.state;
    if (s.moxie.aboard) {
      s.moxie.aboard = false;
      s.moxie.cue = 'Hopped off the snowmobile';
    }
  }

  // -------------------------------------------------------------------------
  // HUD queries
  // -------------------------------------------------------------------------

  abilities(droneTarget: ZoneId | null = null): AbilityStatus[] {
    const s = this.state;
    const make = (id: AbilityId, reason: string | null, extra: Partial<AbilityStatus> = {}): AbilityStatus => ({
      id,
      ok: reason === null && !s.paused,
      reason: s.paused ? 'Paused' : (reason ?? ''),
      cooldown: 0,
      cooldownTotal: 0,
      uses: null,
      active: false,
      ...extra,
    });

    if (!this.leadAcceptsInput()) {
      const tools: AbilityId[] = ['moxie-search', 'moxie-recall', 'probe', 'patrol-charge', 'ridge-cannon', 'drone', 'snowcat', 'helicopter'];
      return tools.map((id) => make(id, 'Switch to the Lead to do that'));
    }

    const m = s.moxie;
    const cannonReason = ((): string | null => {
      const presets = MANAGED_ZONE_IDS.filter((id) => ZONES[id].cannonPreset);
      const reasons = presets.map((id) => this.checkCannon(id));
      if (reasons.some((r) => r === null)) return null;
      if (!this.controlWindow()) return reasons[0];
      if (s.cannonCooldown > 0) return `Cannon crew resetting: ${Math.ceil(s.cannonCooldown)} s`;
      const closed = presets.filter((id) => s.zones[id].status !== 'open');
      if (closed.length === 0) return 'Close a preset zone first: North Bowl or Kestrel Chutes';
      return this.checkCannon(closed[0]);
    })();

    const droneZone = s.phase === 'incident' ? 'hourglass' : droneTarget;

    return [
      make('moxie-search', this.checkMoxieSearch(null), { active: m.state === 'ranging' || m.state === 'clue' || m.state === 'interest', cooldown: m.recoverIn, cooldownTotal: 20 }),
      make('moxie-recall', this.checkMoxieRecall()),
      make('probe', this.checkPing(), { cooldown: s.search.pingCooldown, cooldownTotal: PROBE.cooldown }),
      make('patrol-charge', this.checkCharge(), { uses: s.charges }),
      make('ridge-cannon', cannonReason, { cooldown: s.cannonCooldown, cooldownTotal: TUNING.cannonCooldown }),
      make('drone', this.checkDrone(droneZone), { uses: s.drone.batteries, active: droneAirborne(s.drone) }),
      make('snowcat', this.checkCallSnowcat(), { active: s.cat.state === 'enroute' }),
      make('helicopter', this.checkCallHelicopter(), { active: s.heli.state === 'inbound' || s.heli.state === 'landed' }),
    ];
  }

  /** Whether patrol crew may travel through a zone without logging exposure. */
  isRestricted(zoneId: ZoneId): boolean {
    const s = this.state;
    if (ZONES[zoneId].kind === 'boundary') return s.phase !== 'incident' && s.phase !== 'evacuation' && s.phase !== 'debrief';
    const status = s.zones[zoneId].status;
    return status === 'closed' || status === 'needs-recheck';
  }

  // -------------------------------------------------------------------------
  // Time
  // -------------------------------------------------------------------------

  step(dt: number): void {
    const s = this.state;
    if (s.paused || s.phase === 'debrief') return;
    let remaining = Math.min(dt, 0.5);
    while (remaining > 1e-6) {
      const slice = Math.min(remaining, TUNING.maxStep);
      // The shift clock has not started in the briefing, but a drone sent from the hut still has to fly.
      if (s.phase === 'briefing') this.stepDrone(slice);
      else this.tick(slice);
      remaining -= slice;
      if (this.state.phase === 'debrief') break;
    }
  }

  protected tick(dt: number): void {
    const s = this.state;
    s.clock.shift += dt;
    s.clock.phaseElapsed += dt;
    if (s.clock.incidentRunning && s.clock.incident !== null) s.clock.incident += dt;

    s.cannonCooldown = Math.max(0, s.cannonCooldown - dt);
    s.search.pingCooldown = Math.max(0, s.search.pingCooldown - dt);
    s.search.digCooldown = Math.max(0, s.search.digCooldown - dt);

    this.stepPhase(dt);
    s.weather = patrolWeather(this.scenario, s.clock.shift, TUNING.openingSeconds, s.weather);
    if (!this.stepLifts(dt)) {
      const before = s.player.pos;
      this.driveInactiveLead(dt);
      this.movePlayer(dt);
      this.keepLeadOnOpenGround(before);
    }
    this.stepChannel(dt);
    this.stepGuestTraffic(dt);
    for (const id of Object.keys(ZONES) as ZoneId[]) s.zones[id].guestsInside = countGuestsIn(s.guests, id);
    this.stepTomas(dt);
    this.stepDrone(dt);
    this.stepSlides(dt);

    this.stepMoxieControl(dt, {
      playerPos: s.player.pos,
      playerFacing: s.player.facing,
      playerMode: s.player.mode,
      catPos: s.cat.pos,
      snowmobile: s.player.mode === 'snowmobile' ? {
        seat: sub(s.snowmobile.pos, scale(s.snowmobile.facing, 11)),
        boarding: this.snowmobileCanDismount() && s.snowmobile.motion?.status !== 'tipped'
          && s.snowmobile.motion?.status !== 'crashed',
      } : undefined,
      truth: this.moxieTruth(),
      emit: (e) => this.emit(e),
      say: (text) => this.say('Moxie', text, 'dog'),
      mark: (kind, center, radius, label, personId) => this.addMarker(kind, center, radius, label, undefined, personId),
      onAlert: (personId) => {
        this.locate(personId, 'moxie');
        s.facts.moxieAlertAt ??= s.clock.shift;
        this.log('search', `Moxie alerted ${this.clockText(s.clock.incident ?? 0)} after dispatch.`);
      },
      onInterest: () => {
        s.facts.moxieInterests++;
      },
    });
    this.stepMoxieResume();

    if (stepSnowcat(s.cat, dt)) {
      s.facts.cat.arrivedAt = s.clock.shift;
      this.emit({ kind: 'vehicle', what: 'cat-arrived' });
      const took = s.clock.shift - (s.facts.cat.calledAt ?? s.clock.shift);
      this.log('evac', `Snowcat reached Bowl Bench ${this.clockText(took)} after the call.`);
      this.say('Ines', 'At Bowl Bench. Bring the sled to me.', 'good');
    }

    const heliTick = stepHelicopter(s.heli, s.weather, dt);
    if (heliTick === 'landed') {
      s.facts.heli.landedAt = s.clock.shift;
      this.emit({ kind: 'vehicle', what: 'heli-landed' });
      this.say('Flight', 'On the pad at Bench Landing Zone. Bring the patient to us.', 'good');
    }

    this.stepPatient(dt);
    this.trackRestricted(dt);
    this.trackLandmarks();

    if (this.wrapTimer >= 0) {
      this.wrapTimer -= dt;
      if (this.wrapTimer < 0) this.finish();
    }
  }

  protected stepPhase(dt: number): void {
    const s = this.state;
    const sc = this.scenario;

    if (s.phase === 'opening') {
      s.clock.openingRemaining = Math.max(0, s.clock.openingRemaining - dt);
      if (!this.buildingAnnounced && s.clock.openingRemaining < TUNING.openingSeconds * 0.45) {
        this.buildingAnnounced = true;
        s.weather = { ...sc.weatherBuilding };
        this.snow.setWind(s.weather.windKmh);
        this.emit({ kind: 'weather', weather: s.weather });
        this.say('Dispatch', sc.pattern === 'closing' ? 'Wind is building and the ceiling is coming down. Storm pulse is close.' : 'Breaks in the cloud to the north. One more pulse to come through.', 'warn');
      }
      if (s.clock.openingRemaining <= 0) this.beginStorm();
      return;
    }

    if (s.phase === 'storm') {
      const t = s.clock.phaseElapsed;
      if (this.stormStage === 0 && t >= TUNING.naturalReleaseAt) {
        this.stormStage = 1;
        this.naturalReleases();
      }
      if (this.stormStage === 1 && t >= TUNING.incidentSlideAt) {
        this.stormStage = 2;
        this.release('hourglass', 'incident');
      }
      if (t >= TUNING.stormSeconds) this.beginIncident();
      return;
    }

    if (s.phase === 'incident') this.stepBuried(dt);
  }

  /** The clock on whoever is still under the snow, and the help the crew gives with the digging. */
  protected stepBuried(dt: number): void {
    const s = this.state;
    for (const person of this.stillBuried()) {
      this.#hidden.vitality[person.id] = Math.max(VITALITY.floor, this.#hidden.vitality[person.id] - VITALITY.buriedPerSecond * dt);
    }
    // Helpers keep digging between the player's own strokes.
    if (!s.patient && s.search.strike && s.search.digProgress > 0 && s.search.digProgress < 1) {
      let help = 0;
      if (s.tomas.state === 'on-scene' && dist(s.tomas.pos, s.search.strike) < DIG.helperRange) help += DIG.tomasPerSecond;
      if ((s.moxie.state === 'alert' || s.moxie.state === 'heel') && dist(s.moxie.pos, s.search.strike) < DIG.helperRange) help += DIG.moxiePerSecond;
      s.search.digProgress = Math.min(1, s.search.digProgress + help * dt);
      if (s.search.digProgress >= 1) this.completeExcavation();
    }
  }

  protected beginStorm(): void {
    const s = this.state;
    if (s.phase !== 'opening') return;
    this.transition('storm');
    this.stormStage = 0;
    s.weather = { ...this.scenario.weatherStorm };
    this.snow.setWind(s.weather.windKmh);
    s.liftRunning = false;
    this.emit({ kind: 'weather', weather: s.weather });
    stepHelicopter(s.heli, s.weather, 0);
    s.facts.heliFlyable = s.weather.ceiling === 'flyable';
    if (s.weather.ceiling === 'grounded') {
      s.facts.heliGroundedAt = s.clock.shift;
      this.log('weather', 'Weather closed in. Helicopter grounded: ceiling below minimums. Lifts on wind hold.');
      this.say('Dispatch', 'Storm pulse is on us. Ceiling is gone: the helicopter is grounded. Lifts are on wind hold.', 'warn');
    } else {
      this.log('weather', 'Storm broke. Ceiling lifting: helicopter is flyable. Lifts on hold for the last pulse.');
      this.say('Dispatch', 'Last pulse coming through, then it breaks. Ceiling is lifting: the helicopter is flyable.', 'good');
    }
  }

  protected naturalReleases(): void {
    const s = this.state;
    for (const id of MANAGED_ZONE_IDS) {
      const z = s.zones[id];
      const value = this.instabilityOf(id);
      const startTruth = this.scenario.zones[id].truth;
      s.facts.zoneOutcome[id] = {
        categoryAtPulse: categoryOf(value),
        categoryAtStart: categoryOf(instability(startTruth.load, startTruth.weakLayer, z.readings.slope, z.readings.tempTrend)),
        statusAtPulse: z.status,
      };
      if (value < NATURAL_THRESHOLD) continue;
      const wasOpen = z.status === 'open';
      if (pointInPolygon(s.player.pos, ZONES[id].polygon)) s.facts.crewInRelease.push({ zoneId: id, who: 'lead' });
      if (pointInPolygon(s.tomas.pos, ZONES[id].polygon)) s.facts.crewInRelease.push({ zoneId: id, who: 'tomas' });
      const caught = wasOpen ? shakeGuestsIn(s.guests, this.guestBrains, id) : 0;
      s.facts.naturalReleases.push({ zoneId: id, status: z.status, guestsCaught: caught });
      this.release(id, 'natural');
      z.observations.unshift({ source: 'result', text: 'Released on its own in the storm pulse.', takenAt: s.clock.shift, stale: false });
      if (wasOpen) {
        z.status = 'closed';
        z.closedAt = s.clock.shift;
        this.emit({ kind: 'zone-status', zoneId: id, status: 'closed' });
        const who = caught > 0 ? `${caught} guest${caught === 1 ? ' was' : 's were'} caught on the surface and walked out shaken` : 'nobody happened to be in the path';
        this.log('release', `${ZONES[id].name} released naturally while OPEN: ${who}.`);
        this.say('Dispatch', `${ZONES[id].name} just released on its own while it was open. ${caught > 0 ? `${caught} guest${caught === 1 ? '' : 's'} caught on the surface, shaken, walking out.` : 'Nobody was in the path. That was luck.'} It is closed now.`, 'warn');
      } else {
        this.log('release', `${ZONES[id].name} released naturally while closed. Nobody was in it.`);
        this.say('Dispatch', `${ZONES[id].name} released on its own. It was closed and empty. The closure held.`, 'good');
      }
    }
  }

  protected beginIncident(): void {
    const s = this.state;
    const plan = planIncident(s.seed, s.facts.intel);
    const count = plan.truth.people.length;
    this.#hidden.incident = plan.truth;
    this.#hidden.vitality = plan.truth.people.map(() => VITALITY.start);
    this.#hidden.locatedAt = plan.truth.people.map(() => null);
    this.#hidden.strikeId = null;
    s.people = plan.truth.people.map((p) => ({ id: p.id, name: null, status: 'unlocated', locatedBy: null, pos: null, condition: null, excavated: false }));
    s.facts.peopleCount = count;
    this.transition('incident');
    s.incident = {
      dispatchedAt: s.clock.shift,
      lastKnown: plan.lastKnown,
      searchArea: { center: plan.searchCenter, radius: plan.searchRadius },
      intel: s.facts.intel,
      reachedSearchArea: false,
    };
    s.clock.incident = 0;
    s.clock.incidentRunning = true;
    s.facts.dispatchAt = s.clock.shift;
    s.facts.searchRadius = plan.searchRadius;
    s.facts.northBowlStatusAtDispatch = s.zones['north-bowl'].status;
    s.facts.response.distance = 0;
    this.inDebrisBefore = false;
    this.log('dispatch', `Dispatch: ${count === 1 ? 'burial' : `${COUNT_WORDS[count].toLowerCase()} people buried`} reported in Hourglass Gully. First search area ${metresText(plan.searchRadius)}${s.facts.intel ? ' (tightened by the morning drone photo)' : ''}.`);
    this.say('Dispatch', dispatchCall(s.facts.intel, plan.searchRadius, count), 'warn');
    const nb = s.zones['north-bowl'].status;
    if (nb === 'closed' || nb === 'needs-recheck') {
      this.say('Dispatch', 'North Bowl is unverified, so Bowl Traverse is restricted. The crew-safe way in is Toe Trail from Bowl Bench.', 'warn');
    } else {
      this.say('Dispatch', 'North Bowl is cleared for crew. Bowl Traverse to Rope Gate is the direct way in.', 'info');
    }
    this.tomasRespond();
  }

  protected finish(): void {
    const s = this.state;
    if (s.phase !== 'evacuation') return;
    this.transition('debrief');
    s.debrief = buildDebrief(s);
  }

  // -------------------------------------------------------------------------
  // Movement
  // -------------------------------------------------------------------------

  protected inDenseDebris(p: Vec): boolean {
    return this.state.debris.some((d) => d.coverage > 0.5 && pointInPolygon(p, d.polygon));
  }

  /** A known debris edge immediately ahead of the sled's current approach. */
  snowmobileDebrisAhead(target: Vec): boolean {
    const pos = this.state.snowmobile.pos;
    return this.inDenseDebris(add(pos, scale(normalize(sub(target, pos)), Math.min(12, dist(pos, target)))));
  }

  private snowmobileCanDismount(): boolean {
    const motion = this.state.snowmobile.motion;
    return !motion || (motion.speed <= TUNING.dismountSpeed && motion.clearance < 1);
  }

  /** The radio option belongs to the Lead and to the patrol snowmobile, never to a guided-tour rescue. */
  vehicleRecoveryOffered(): boolean {
    const s = this.state;
    const p = s.player;
    return !s.tour && !s.playground && s.control.owner === 'lead' && s.snowmobile.motion?.status === 'bogged'
      && (p.mode === 'snowmobile' || (p.mode === 'foot' && dist(p.pos, s.snowmobile.pos) < TUNING.mountRange));
  }

  checkCallTomasRecovery(): string | null {
    const s = this.state;
    if (!this.vehicleRecoveryOffered()) return 'Stop by the bogged snowmobile first';
    if (s.snowmobile.recovery) return 'Tomas already has a recovery assignment';
    if (s.phase === 'incident' || s.phase === 'evacuation' || s.tomas.state === 'responding' ||
        s.tomas.state === 'on-scene' || s.tomas.state === 'transport') return 'Tomas Unavailable — Rescue in Progress';
    if (s.phase !== 'opening' || s.tomas.state === 'rechecking' || s.tomas.state === 'traveling') return 'Tomas Unavailable — Patrol Duty';
    const zone = s.tomas.zoneId;
    if (zone && (s.zones[zone].status === 'needs-recheck' ||
        (s.zones[zone].status === 'closed' && this.#hidden.knowledge[zone].weakLayer !== 'tested'))) return 'Tomas Unavailable — Patrol Duty';
    return checkTow(this.towRequest())?.reason ?? null;
  }

  private towRequest(): TowRequest {
    const s = this.state;
    const { snowmobile: sled, tomas, player } = s;
    return {
      sledPos: sled.pos, sledHeading: Math.atan2(sled.facing.y, sled.facing.x),
      sledStatus: sled.motion?.status ?? 'parked', sledSpeed: sled.motion?.speed ?? 0,
      tomasPos: tomas.pos, tomasState: tomas.state, tomasPost: tomas.post, tomasZone: tomas.zoneId, tomasStatus: tomas.status,
      leadMode: player.mode, leadPos: player.pos, phase: s.phase, special: !!s.tour || !!s.playground, active: sled.recovery ?? null,
    };
  }

  private recoveryGround(): TowGround {
    return { restricted: this.sledRestricted, debris: (p) => this.inDenseDebris(p), blockedEdges: this.blockedSnowmobileEdges() };
  }

  callTomasRecovery(): Result {
    const guard = this.guard();
    if (guard) return guard;
    const reason = this.checkCallTomasRecovery();
    if (reason) return no(reason);
    const request = dispatchTow(this.towRequest(), this.recoveryGround());
    if (!request.ok) return no(`${request.reason} Use the shovel where safe, or continue on foot.`);
    const s = this.state;
    s.snowmobile.recovery = request.recovery;
    s.tomas.state = 'vehicle-recovery';
    s.tomas.status = request.recovery.status;
    s.player.moveTarget = null;
    this.through = false;
    this.say('Tomas', `Copy. I'm coming for the snowmobile. I'll get you back onto ${request.recovery.plan.drop.trail}.`, 'info');
    return OK;
  }

  recoverSnowmobile(): Result {
    const guard = this.guard();
    if (guard) return guard;
    const s = this.state;
    const p = s.player;
    const motion = s.snowmobile.motion;
    if (!motion || (motion.status !== 'tipped' && motion.status !== 'bogged' && motion.status !== 'crashed')) return no('The snowmobile does not need recovery');
    if (towHoldsControl(s.snowmobile.recovery)) return no('Wait for Tomas to unhitch the snowmobile');
    if (isSnowmobileDeepStuck(motion)) return no('Snowmobile Stuck — Shovel or Call Tomas');
    if (p.mode !== 'snowmobile' && (p.mode !== 'foot' || dist(p.pos, s.snowmobile.pos) >= TUNING.mountRange)) return no('Walk up to the snowmobile first');
    const event = recoverSnowmobile(motion);
    if (!event) return no('The snowmobile does not need recovery');
    this.sledInput = null;
    p.moveTarget = null;
    this.onSnowmobileEvent(event);
    return OK;
  }

  private readonly sledGround = {
    heightAt: sledGroundHeight,
    snowAt: (x: number, y: number) => snowmobileSnow(this.snow.surfaceAt({ x, y })),
    solid: sledSolid,
    blocked: (_from: Vec, to: Vec) => this.sledLimit(to),
  };

  private sledLimit(pos: Vec): string | null {
    if (this.inDenseDebris(pos)) return 'Dense debris: the snowmobile cannot cross. Dismount and continue on foot.';
    const status = sledAccess(pos, this.sledRestricted);
    return status === 'open' ? null : status === 'closed'
      ? 'This route is closed to the snowmobile.'
      : 'Stay on an authorized patrol route.';
  }

  private moveSnowmobile(dt: number): void {
    const s = this.state;
    const p = s.player;
    const sled = s.snowmobile;
    if (towHoldsControl(sled.recovery)) {
      this.sledRockTap = false;
      p.moveTarget = null;
      return;
    }
    const motion = sled.motion ??= newSnowmobile(p.pos, Math.atan2(sled.facing.y, sled.facing.x), this.sledPreset);
    const pedal = this.sledInput;
    const driven = pedal && (pedal.pivot || Math.max(pedal.throttle, pedal.brake, Math.abs(pedal.steer)) > .01);
    if (p.moveTarget && dist(p.pos, p.moveTarget) < (this.through ? 19 : this.snowmobileTargetRange(p.moveTarget))) p.moveTarget = null;
    const target = p.moveTarget;
    const aim = target ? wayAround(p.pos, sledAim(p.pos, target), 8) : null;
    const input = (driven || !target ? pedal : null) ?? sledAssist(p.pos, sled.facing, motion.speed, this.input, aim, this.through);
    if (p.channel) {
      if (!input.pivot && !this.sledRockTap && input.throttle <= .01 && input.brake <= .01) {
        p.moving = false;
        if (motion.status !== 'bogged') haltSnowmobile(motion);
        return;
      }
      p.channel = null;
      this.toast('Interrupted', 'warn');
    }
    const from = p.pos;
    const bounce = this.sledRockTap;
    this.sledRockTap = false;
    const { events, moved } = stepSnowmobile(motion, bounce ? { ...input, bounce } : input, this.sledGround, dt);
    sled.pos = p.pos = { x: motion.x, y: motion.y };
    sled.facing = p.facing = { x: Math.cos(motion.heading), y: Math.sin(motion.heading) };
    p.moving = moved > .01;
    if (p.moving && motion.clearance < .5) this.snow.ride(from, p.pos);
    for (const event of events) this.onSnowmobileEvent(event);
    if (motion.pivot > .1 && Math.abs(motion.yawRate) > .12 && s.clock.shift >= this.sledNextPivotAt) {
      this.sledNextPivotAt = s.clock.shift + .42;
      this.emit({ kind: 'snowmobile', cue: 'pivot', at: { ...p.pos }, strength: motion.pivot });
    }
  }

  private syncRecoverySled(to: Vec, facing: Vec, dt: number): void {
    const { snowmobile: sled, player } = this.state;
    const from = sled.pos;
    const motion = sled.motion;
    if (!motion) return;
    const rolled = dist(from, to);
    sled.pos = { ...to };
    sled.facing = facing;
    motion.x = to.x;
    motion.y = to.y;
    motion.heading = Math.atan2(facing.y, facing.x);
    motion.z = motion.ground = sledGroundHeight(to.x, to.y);
    motion.pitch = Math.atan2(sledGroundHeight(to.x + 12 * facing.x, to.y + 12 * facing.y) -
      sledGroundHeight(to.x - 12 * facing.x, to.y - 12 * facing.y), 24);
    motion.roll = Math.atan2(sledGroundHeight(to.x + 12 * facing.y, to.y - 12 * facing.x) -
      sledGroundHeight(to.x - 12 * facing.y, to.y + 12 * facing.x), 24);
    motion.forward = motion.speed = rolled / dt;
    motion.vx = (to.x - from.x) / dt;
    motion.vy = (to.y - from.y) / dt;
    motion.steer = motion.spin = motion.throttle = motion.brake = motion.vz = motion.clearance = 0;
    if (rolled > .01) this.snow.ride(from, to);
    if (player.mode === 'snowmobile') {
      player.pos = { ...to };
      player.facing = { ...facing };
      player.moving = rolled > .01;
    }
  }

  private onSnowmobileEvent(event: SnowmobileEvent): void {
    const s = this.state;
    if (event.kind === 'blocked') {
      if (s.clock.shift < this.sledNextLimitAt) return;
      this.toast(event.reason, 'warn');
      this.sledNextLimitAt = s.clock.shift + 3;
      return;
    }
    const kind = event.kind;
    if (kind === 'rock' || kind === 'launch') return;
    if (kind === 'tip' || (kind === 'impact' && event.crash)) this.unloadSnowmobileDog();
    if (kind === 'tip') this.toast('Snowmobile tipped. Right it to continue.', 'warn');
    if (kind === 'bog') this.toast(event.deep ? 'Snowmobile Stuck — Shovel or Call Tomas' : 'Bogged down. Rock the sled or dismount to push.', 'warn');
    if (kind === 'impact' && event.strength > .28) this.toast(`Snowmobile hit ${event.what === 'terrain' ? 'a steep bank' : `a ${event.what}`}.${event.crash ? ' Stop and recover.' : ''}`, 'warn');
    if (kind === 'recovered') this.toast(event.by === 'shovel' ? 'Track cleared. Remount and drive out gently.' : 'Snowmobile free', 'good');
    const cue = kind === 'bog' && event.deep ? 'deep-stuck' : kind;
    this.emit({ kind: 'snowmobile', cue, at: event.at, strength: event.strength });
  }

  private catShut: ReadonlySet<string> = new Set();

  private readonly catRules: CatRules = {
    shut: new Set<string>(),
    debris: (p: Vec) => this.inDenseDebris(p),
  };

  /** What is closed to the snowcat right now: the roads a closed zone shuts, and dense debris. */
  private catRulesNow(): CatRules {
    this.catShut = shutCatRoads(this.sledRestricted);
    this.catRules.shut = this.catShut;
    return this.catRules;
  }

  private readonly catGround: SnowcatWorld = {
    heightAt: sledGroundHeight,
    depthAt: (x: number, y: number) => catDepth({ x, y }, this.snow.surfaceAt({ x, y }), this.state.weather.snowRate, this.catShut),
    confine: (from: Vec, to: Vec) => catConfine(from, to, this.catRules),
    solid: catSolid,
  };

  private syncSnowcat(): void {
    const s = this.state;
    const motion = s.cat.motion;
    if (!motion) return;
    s.cat.pos = { x: motion.x, y: motion.y };
    s.player.pos = { x: motion.x, y: motion.y };
    s.cat.facing = { x: Math.cos(motion.heading), y: Math.sin(motion.heading) };
    s.player.facing = { ...s.cat.facing };
    if (s.patient && this.patientAboardSnowcat()) s.patient.pos = { ...s.cat.pos };
  }

  /**
   * Put a blocked snowcat back on the middle of the nearest open road, standing, pointed the way it was going.
   * It costs nothing and the patient stays aboard: it is a way out, not a penalty.
   */
  recoverSnowcat(): Result {
    const guard = this.guard();
    if (guard) return guard;
    const s = this.state;
    const p = s.player;
    const motion = s.cat.motion;
    if (p.mode !== 'snowcat' || !motion) return no('You are not driving the snowcat');
    if (motion.status !== 'blocked') return no('The snowcat does not need recovery');
    const spot = catRecoverySpot({ x: motion.x, y: motion.y }, motion.heading, this.catRulesNow());
    if (!spot) return no('No road is open to the snowcat');
    const event = recoverSnowcatMotion(motion, spot.pos, spot.heading);
    this.catInput = null;
    this.through = false;
    this.catCoast = 0;
    p.moveTarget = null;
    p.moving = false;
    this.syncSnowcat();
    this.onSnowcatEvent(event);
    return OK;
  }

  private moveSnowcat(dt: number): void {
    const s = this.state;
    const p = s.player;
    const cat = s.cat;
    let motion = cat.motion;
    // The Lead's position is the authority, as it always was: a machine that was placed by hand starts from there, standing.
    if (!motion) motion = cat.motion = newSnowcatMotion(p.pos, snowcatHeading(cat.facing));
    else if (dist(p.pos, motion) > 0.5) seatSnowcat(motion, p.pos, snowcatHeading(cat.facing));
    else if (dist(cat.pos, motion) > 0.5) seatSnowcat(motion, cat.pos, snowcatHeading(cat.facing));
    p.channel = null;
    if (s.facts.deliveredAt !== null) {
      haltSnowcat(motion);
      p.moving = false;
      return;
    }
    const pedals = this.catInput;
    const push = length(this.input);
    const byDirection = push > 0.01;
    // Somewhere it was sent that a building stands on is reached beside the building.
    let target = p.moveTarget ? catReach(p.moveTarget, this.catRules) : null;
    // The bay is small: it is pulled up in the middle of it, not on its edge.
    let passing = this.through;
    let toBay = !passing && !!target && dist(target, AID_UNLOAD.center) < 1;
    if (toBay && p.moveTarget) {
      if (this.catBayCourse?.click !== p.moveTarget || this.catBayCourse.edges.some((id) => this.catShut.has(id))) {
        const nav = navigate({ pos: p.pos, facing: p.facing, mode: 'snowcat', target: aidBayTarget(), closures: routeClosures(s, this.sledRestricted) });
        if (!nav.reachable || nav.beyond > 0.5) {
          this.toast(nav.reason ?? 'The Base Aid Station road is closed', 'warn');
          p.moveTarget = target = null;
          this.catBayCourse = null;
          toBay = false;
        } else {
          this.catBayCourse = { click: p.moveTarget, path: nav.path, edges: nav.edges, next: 0 };
        }
      }
      const course = this.catBayCourse;
      if (course) {
        while (course.next < course.path.length - 1 && dist(p.pos, course.path[course.next]) < TUNING.catPassAt) course.next++;
        if (course.next < course.path.length - 1) {
          target = course.path[course.next];
          passing = true;
          toBay = false;
        }
      }
    } else this.catBayCourse = null;
    const arriveAt = passing ? TUNING.catPassAt : toBay ? TUNING.catBayAt : TUNING.catArriveAt;
    // Pulled up there it is turned on the spot to lie along the approach, the way the bay is marked: there is room to.
    let square = 0;
    if (target && dist(p.pos, target) < arriveAt) {
      if (toBay) square = Math.atan2(Math.sin(AID_UNLOAD.heading - motion.heading), Math.cos(AID_UNLOAD.heading - motion.heading));
      if (Math.abs(square) <= TUNING.catBaySquare) {
        square = 0;
        p.moveTarget = target = null;
        if (this.through) this.catCoast = TUNING.catCoastSeconds;
      }
    }
    // A building between it and there is gone round, slowly, by the corner that is on its road.
    const aim = target ? catAim(p.pos, target, this.catRules) : null;
    let input: SnowcatDriveInput;
    if (pedals && (snowcatEngaged(pedals) || (!byDirection && !target))) input = pedals;
    // Between two points of a route it is passing through, it keeps its pace until the next one is handed over.
    else if (!byDirection && !target && this.catCoast > 0) input = { steer: 0, throttle: motion.throttle, brake: 0 };
    else if (!byDirection && square !== 0) input = { steer: Math.sign(square) * clamp(Math.abs(square) * 2.4, 0.35, 1), throttle: 0, brake: motion.speed > 3 ? 0.4 : 0 };
    else {
      // For a destination behind the machine near the Lodge, leave the tight terminal approach in reverse
      // before swinging the blade around. This does not change manual steering or the medical approach.
      const backOut = !toBay && dist(p.pos, NODES.plaza) < 110;
      input = snowcatAssist(p.pos, motion.heading, motion.speed, byDirection ? scale(normalize(this.input), walkShare(push)) : { x: 0, y: 0 }, aim, passing && aim === target, backOut);
    }
    if (byDirection || target || pedals) this.catCoast = 0;
    else this.catCoast = Math.max(0, this.catCoast - dt);

    const { events, moved } = stepSnowcatDrive(motion, input, this.catGround, dt);
    this.syncSnowcat();
    p.moving = moved > 0.01 || Math.abs(motion.yawRate) > 0.05;
    s.facts.cat.driveDistance += moved;
    for (const event of events) this.onSnowcatEvent(event);

    const inBay = this.patientAboardSnowcat() && dist(p.pos, AID_UNLOAD.center) <= AID_UNLOAD.radius && Math.abs(motion.speed) <= EVAC.unloadSpeed;
    if (inBay && !this.catInBay) {
      cat.status = 'Stopped in the unloading bay';
      this.emit({ kind: 'snowcat', cue: 'parked', at: { ...cat.pos }, strength: 1 });
    } else if (!inBay && this.catInBay && motion.status === 'driving') cat.status = 'You are driving. Ines is with the patient';
    this.catInBay = inBay;
  }

  private onSnowcatEvent(event: SnowcatDriveEvent): void {
    const s = this.state;
    const at = { ...event.at };
    switch (event.kind) {
      case 'tracks':
        this.emit({ kind: 'snowcat', cue: 'tracks', at, strength: event.strength });
        return;
      case 'brake':
        this.emit({ kind: 'snowcat', cue: 'brake', at, strength: event.strength });
        return;
      case 'impact':
        // A blow to the machine is only that: nobody aboard is hurt by it.
        if (event.strength > 0.25 && s.clock.shift >= this.catNextToastAt) {
          if (event.what === CAT_BAY_END) this.toast('This is as near the Base Aid Station as the snowcat goes. Stop in the marked bay to unload.', 'info');
          else this.toast(`The snowcat is against ${event.what}. Back off and steer round.`, 'warn');
          this.catNextToastAt = s.clock.shift + 3;
        }
        this.emit({ kind: 'snowcat', cue: 'impact', at, strength: event.strength });
        return;
      case 'blocked': {
        s.cat.status = `Stopped: ${event.reason}`;
        // Pressed on against the end of its bay it is where it should be, not stuck.
        if (event.reason === `Against ${CAT_BAY_END}`) this.toast('That is the end of the unloading bay. Ease off and stop in the bay to unload.', 'info');
        else this.toast(`${event.reason}. Back out, or recover the snowcat.`, 'warn');
        this.catNextToastAt = s.clock.shift + 3;
        this.emit({ kind: 'snowcat', cue: 'blocked', at, strength: event.strength });
        return;
      }
      case 'freed':
        s.cat.status = 'You are driving. Ines is with the patient';
        return;
      case 'recovered':
        s.cat.status = 'You are driving. Ines is with the patient';
        this.toast(this.patientAboardSnowcat() ? 'Snowcat back on the road. The patient is secure.' : 'Snowcat back on the road', 'good');
        this.emit({ kind: 'snowcat', cue: 'recovered', at, strength: event.strength });
        return;
    }
  }

  protected movePlayer(dt: number): void {
    const s = this.state;
    const p = s.player;
    const from = p.pos;
    if (p.mode === 'snowmobile') {
      this.moveSnowmobile(dt);
      this.trackResponseMovement(dist(from, p.pos));
      return;
    }
    if (p.mode === 'snowcat' && !s.tour && !s.playground) {
      this.catRulesNow();
      this.moveSnowcat(dt);
      this.trackResponseMovement(dist(from, p.pos));
      return;
    }
    let dir = normalize(this.input);
    if (length(dir) < 0.01 && p.moveTarget) {
      const gap = dist(p.pos, p.moveTarget);
      if (gap < 8) p.moveTarget = null;
      else dir = normalize(sub(p.moveTarget, p.pos));
    }
    p.moving = false;
    if (length(dir) < 0.01) return;

    if (p.channel) {
      p.channel = null;
      this.toast('Interrupted', 'warn');
    }
    p.facing = dir;
    let next = from;
    // A controller's stick pushed part of the way is that much of the pace, on foot or driving. Keys are all of it.
    const share = walkShare(length(this.input));

    if (p.mode === 'snowcat') {
      const wanted = add(from, scale(dir, EVAC.catDriveSpeed * share * dt));
      next = constrainToNetwork(wanted, 'snowcat', EVAC.catCorridor);
      const moved = dist(from, next);
      if (moved > 0.01) s.cat.facing = normalize(sub(next, from));
      s.cat.pos = { ...next };
      s.facts.cat.driveDistance += moved;
    } else {
      const packed = (nearestOnNetwork(from, 'snowmobile')?.distance ?? 999) < 55;
      const debris = this.inDenseDebris(from);
      let speed: number;
      if (p.mode === 'towing') speed = packed && !debris ? EVAC.towSpeedPacked : EVAC.towSpeedDeep;
      else speed = debris ? TUNING.speedFootDebris : packed ? TUNING.speedFootPacked : TUNING.speedFoot;
      // On foot a patroller walks round a trunk or a boulder, and climbs over the low rock a rider has to go round.
      next = moveThrough(from, add(from, scale(dir, speed * share * dt)), OBSTACLE.rider, false).pos;
      if (p.mode === 'towing') s.facts.towDistance += dist(from, next);
    }

    const moved = dist(from, next);
    p.moving = moved > 0.01;
    p.pos = next;
    this.trackResponseMovement(moved);
  }

  private trackResponseMovement(moved: number): void {
    const s = this.state;
    const p = s.player;
    if (s.phase === 'incident' && s.facts.response.arrivedAt === null) {
      s.facts.response.distance += moved;
      const inDebris = pointInPolygon(p.pos, ZONES.hourglass.debrisPolygon);
      if (inDebris && !this.inDebrisBefore) {
        s.facts.response.arrivedAt = s.clock.shift;
        s.facts.response.entry = classifyEntry(p.pos);
        if (s.incident) s.incident.reachedSearchArea = true;
        const took = s.clock.shift - (s.facts.dispatchAt ?? s.clock.shift);
        this.log('response', `Reached the debris ${this.clockText(took)} after dispatch, by ${s.facts.response.entry === 'rope-gate' ? 'Rope Gate (Bowl Traverse)' : s.facts.response.entry === 'toe' ? 'Hourglass Toe (Toe Trail)' : 'an off-route line'}: ${metresText(s.facts.response.distance)} travelled.`);
      }
      this.inDebrisBefore = inDebris;
    }
  }

  protected stepChannel(dt: number): void {
    const s = this.state;
    const c = s.player.channel;
    if (!c) return;
    if (c.kind === 'shovel-snowmobile') {
      const { motion, shovelTarget } = s.snowmobile;
      const interrupted = !this.leadAcceptsInput() || s.player.mode !== 'foot' || !motion || !isSnowmobileDeepStuck(motion)
        || !shovelTarget || !this.canShovelAt(shovelTarget) || dist(s.player.pos, shovelTarget) > TUNING.recoveryShovelReach;
      if (interrupted) {
        s.player.channel = null;
        return;
      }
      const previous = c.elapsed;
      c.elapsed += dt;
      if (c.elapsed >= c.duration) {
        s.player.channel = null;
        delete s.snowmobile.shovelTarget;
        const event = shovelSnowmobile(motion);
        if (event) this.onSnowmobileEvent(event);
      } else if (Math.floor(c.elapsed / TUNING.recoveryShovelStroke) > Math.floor(previous / TUNING.recoveryShovelStroke)) {
        this.shovelStroke();
      }
      return;
    }
    c.elapsed += dt;
    if (c.elapsed < c.duration) return;
    s.player.channel = null;
    if (c.kind === 'recheck' && c.zoneId) {
      this.completeRecheck(c.zoneId, 'lead');
      return;
    }
    const patient = s.patient;
    if (c.kind !== 'stabilize' || !patient) return;
    this.emit({ kind: 'stabilize-step', step: patient.stabilizeStep });
    this.toast(STABILIZE_STEPS[patient.stabilizeStep], 'good');
    patient.stabilizeStep++;
    if (patient.stabilizeStep < TUNING.stabilizeSteps) return;
    patient.stabilized = true;
    s.facts.stabilizedAt = s.clock.shift;
    s.facts.vitalityAtStabilized = patient.vitality;
    const person = s.people[patient.personId];
    person.status = 'rescued';
    person.condition = patient.condition;
    const record = s.facts.rescues.find((r) => r.personId === patient.personId);
    if (record) record.stabilizedAt = s.clock.shift;
    const total = s.people.length;
    const rescued = s.people.filter((p) => p.status === 'rescued').length;
    if (total > 1) this.emit({ kind: 'rescued', rescued, total });
    this.afterStabilized(patient, rescued, total);
  }

  /** What happens to a patient once they are stable: sheltered while the search goes on, or packaged to move. */
  protected afterStabilized(patient: PatientState, rescued: number, total: number): void {
    const s = this.state;
    const person = s.people[patient.personId];
    if (rescued < total) {
      // Not the last: they stay sheltered where they were dug out, and the search goes on.
      const left = total - rescued;
      s.patient = null;
      this.forgetStrike(person.id);
      this.log('rescue', `${patient.name} stabilised and sheltered at the dig site. ${rescued} of ${total} rescued.`);
      this.say('Dispatch', `${patient.name} is stable and sheltered${s.tomas.state === 'on-scene' ? ', and Tomas has eyes on them' : ''}. ${rescued} of ${total} rescued. ${left === 1 ? 'One person is' : `${COUNT_WORDS[left]} people are`} still under the snow: keep searching.`, 'good');
      this.toast(`${rescued} of ${total} rescued`, 'good');
      this.moxieResume = s.people.some((p) => p.status === 'unlocated');
      return;
    }

    patient.carrier = 'sled';
    s.player.mode = 'towing';
    this.transition('evacuation');
    this.log('rescue', `${patient.name} stabilised and packaged in the rescue sled.${total > 1 ? ` All accounted for: ${total} of ${total} rescued.` : ''}`);
    if (total > 1) this.toast('All accounted for', 'good');
    const air = s.weather.ceiling === 'flyable';
    const all = total > 1 ? 'All accounted for. ' : '';
    this.say(
      'Dispatch',
      air
        ? `${all}Patient is packaged. Helicopter is flyable: tow to Bench Landing Zone, or use the snowcat or the sled down Homeward.`
        : `${all}Patient is packaged. No helicopter today. Tow to the snowcat at Bowl Bench, or take the sled all the way down Homeward.`,
      'info',
    );
  }

  protected stepPatient(dt: number): void {
    const s = this.state;
    const patient = s.patient;
    if (!patient || patient.carrier === 'delivered') return;
    if (s.facts.deliveredAt !== null) return;
    drainPatient(patient, s.weather, dt);
    if (patient.carrier === 'sled') {
      patient.pos = sub(s.player.pos, scale(s.player.facing, 40));
      if (s.facts.cat.patientAtPickupAt === null && dist(s.player.pos, NODES[EVAC.pickupNode]) < EVAC.loadRange) {
        s.facts.cat.patientAtPickupAt = s.clock.shift;
      }
    }
    else if (patient.carrier === 'snowcat') patient.pos = { ...s.cat.pos };
  }

  // -------------------------------------------------------------------------
  // Crew
  // -------------------------------------------------------------------------

  protected stepTomas(dt: number): void {
    const s = this.state;
    const t = s.tomas;
    const tow = s.snowmobile.recovery;
    if (tow) {
      const ground = this.recoveryGround();
      const pulled = towHoldsControl(tow);
      const events = stepTow(tow, {
        dt, sledPos: s.snowmobile.pos, sledStuck: s.snowmobile.motion?.status === 'bogged',
      }, ground);
      t.pos = { ...tow.tug.pos };
      t.facing = { ...tow.tug.facing };
      t.status = tow.status;
      if (pulled || towHoldsControl(tow)) {
        if (s.player.channel?.kind === 'shovel-snowmobile') s.player.channel = null;
        delete s.snowmobile.shovelTarget;
        this.syncRecoverySled(tow.sled.pos, tow.sled.facing, dt);
      }
      for (const event of events) this.onTowEvent(event);
      if (tow.phase === 'done') {
        const order = planTomasReturn(tow, ground);
        Object.assign(t, order.tomas);
        this.towReturn = t.state === 'traveling' ? (order.resumes ? 'resume' : 'hold') : null;
        if (order.notice) this.say('Tomas', order.notice, 'warn');
        delete s.snowmobile.recovery;
      }
      return;
    }
    if (t.state === 'traveling') {
      const halt = this.towReturn ? tomasWayShut(t, this.recoveryGround()) : null;
      if (halt) {
        Object.assign(t, halt.tomas);
        if (halt.notice) this.say('Tomas', halt.notice, 'warn');
        this.towReturn = null;
        return;
      }
      if (followPath(t, TUNING.tomasSpeed, dt)) {
        const cp = t.zoneId ? controlPointOf(t.zoneId) : null;
        t.state = 'posted';
        t.status = this.towReturn === 'hold' ? t.status.replace('Pulling back to ', 'Holding on ')
          : cp ? `Posted at ${cp.name}` : 'Posted';
        this.towReturn = null;
      }
    }
    if (t.state === 'posted' && t.zoneId && this.controlWindow()) {
      const z = s.zones[t.zoneId];
      const needs = z.status === 'needs-recheck' || (z.status === 'closed' && this.#hidden.knowledge[t.zoneId].weakLayer !== 'tested');
      if (needs && dist(t.pos, controlPointOf(t.zoneId).pos) < 40) {
        t.state = 'rechecking';
        t.timer = TUNING.tomasRecheckSeconds;
        t.status = `Inspecting ${ZONES[t.zoneId].name}`;
      }
    }
    if (t.state === 'rechecking') {
      t.timer -= dt;
      t.status = `Inspecting ${t.zoneId ? ZONES[t.zoneId].name : ''}: ${Math.ceil(Math.max(0, t.timer))} s`;
      if (t.timer <= 0 && t.zoneId) {
        this.completeRecheck(t.zoneId, 'tomas');
        t.state = 'posted';
        t.status = `Posted at ${controlPointOf(t.zoneId).name}`;
      }
    }
    if (t.state === 'responding') {
      if (followPath(t, TUNING.tomasSpeed, dt)) {
        t.state = 'on-scene';
        t.status = 'On the debris, coming to you';
      }
    }
    if (t.state === 'on-scene') {
      const goal = s.search.strike ?? s.player.pos;
      const gap = dist(t.pos, goal);
      if (gap > 62) {
        t.facing = normalize(sub(goal, t.pos));
        t.pos = add(t.pos, scale(t.facing, Math.min(gap - 60, TUNING.tomasFootSpeed * dt)));
        t.status = 'On the debris, coming to you';
      } else {
        if (s.facts.tomasArrivedAt === null && (s.phase === 'incident' || s.phase === 'evacuation')) {
          s.facts.tomasArrivedAt = s.clock.shift;
          this.log('crew', `Tomas reached you ${this.clockText(s.clock.shift - (s.facts.dispatchAt ?? 0))} after dispatch, from ${s.facts.tomasFrom}.`);
          this.say('Tomas', 'With you. I have a shovel.', 'good');
        }
        t.status = s.patient ? 'With you on the debris' : s.search.strike ? 'Digging with you' : 'With you, ready to dig';
      }
      if (s.phase === 'evacuation' && s.player.mode === 'snowcat') t.status = 'Sweeping the debris';
    }
  }

  protected tomasRespond(): void {
    const s = this.state;
    const t = s.tomas;
    this.towReturn = null;
    if (s.snowmobile.recovery) {
      for (const event of cancelTow(s.snowmobile.recovery, 'rescue')) this.onTowEvent(event);
      delete s.snowmobile.recovery;
    }
    const nb = s.zones['north-bowl'];
    const direct = !(nb.status === 'closed' || nb.status === 'needs-recheck') && !nb.released;
    const goal: NodeId = direct ? 'rope-gate' : 'hourglass-toe';
    const from = nearestNode(t.pos, 'snowmobile');
    const route = findRoute(from, goal, 'snowmobile', direct ? undefined : new Set(['bowl-traverse']));
    s.facts.tomasFrom = NODE_NAMES[from];
    t.path = route ? route.points : [{ ...NODES[goal] }];
    t.pathIndex = 0;
    t.state = 'responding';
    t.zoneId = null;
    t.post = goal;
    t.status = `Responding from ${NODE_NAMES[from]}`;
    this.say('Tomas', `Responding from ${NODE_NAMES[from]} by ${direct ? 'Bowl Traverse' : 'Toe Trail'}.`, 'info');
  }

  private onTowEvent(event: TowEvent): void {
    const { player, snowmobile: sled } = this.state;
    const cue = event.cue === 'arrived' ? 'tomas-arrived' : event.cue === 'hitched' ? 'tow-attached' : event.cue === 'released' ? 'tow-complete' : null;
    if (cue) this.emit({ kind: 'snowmobile', cue, at: event.at, strength: 1 });
    switch (event.cue) {
      case 'arrived':
        this.say('Tomas', 'I have eyes on you. Hold still while I rig the tow strap.', 'info');
        break;
      case 'hitched':
        this.say('Tomas', 'Strap is on. Let me pull you onto the trail.', 'info');
        break;
      case 'released':
        if (sled.motion) towSnowmobile(sled.motion);
        this.say('Tomas', "You're back on the groomed trail. Take it easy in the deep stuff.", 'good');
        break;
      case 'aborted':
      case 'stood-down':
        if (sled.motion && event.cue === 'aborted') {
          const m = sled.motion;
          m.vx = m.vy = m.speed = m.forward = 0;
          player.moving = false;
        }
        this.say('Tomas', sled.recovery?.cancelled === 'rescue' ? 'Dispatch needs me on the rescue. Where it is safe, try the shovel or continue on foot.'
          : sled.recovery?.cancelled === 'freed' ? 'Looks like you got it loose. I’m heading back to my post.'
            : 'The recovery line is no longer clear. I have stopped the tow. Try the shovel where safe, or continue on foot.', 'warn');
        break;
    }
  }

  // -------------------------------------------------------------------------
  // Slides
  // -------------------------------------------------------------------------

  protected stepSlides(dt: number): void {
    const s = this.state;
    for (const slide of s.slides) {
      slide.progress = Math.min(1, slide.progress + dt / slide.duration);
      const debris = s.debris.find((d) => d.zoneId === slide.zoneId);
      if (debris) debris.coverage = Math.max(debris.coverage, slide.progress);
    }
    s.slides = s.slides.filter((slide) => slide.progress < 1);
  }

  // -------------------------------------------------------------------------
  // Tracking
  // -------------------------------------------------------------------------

  protected trackRestricted(dt: number): void {
    const s = this.state;
    for (const id of Object.keys(ZONES) as ZoneId[]) {
      const inside = this.isRestricted(id) && pointInPolygon(s.player.pos, ZONES[id].polygon);
      if (inside) {
        s.facts.restrictedSeconds += dt;
        if (!this.wasRestricted[id]) {
          s.facts.restricted.push({ zoneId: id, at: s.clock.shift, phase: s.phase });
          this.emit({ kind: 'restricted', zoneId: id });
          this.log('crew', `Entered restricted terrain: ${ZONES[id].name} (${ZONES[id].kind === 'boundary' ? 'out of bounds' : 'closed and unverified'}).`);
          this.toast(`Restricted terrain: ${ZONES[id].name} is ${ZONES[id].kind === 'boundary' ? 'out of bounds' : 'closed and unverified'}. Crew exposure logged`, 'warn');
        }
      }
      this.wasRestricted[id] = inside;
    }
  }

  protected trackLandmarks(): void {
    const s = this.state;
    const now = s.clock.shift;
    for (const id of Object.keys(LANDMARKS) as LandmarkId[]) {
      const l = LANDMARKS[id];
      if (l.kind === 'tower' && !l.memorable) continue;
      let near: boolean;
      if (l.kind === 'zone') near = pointInPolygon(s.player.pos, ZONES[id as ZoneId].polygon);
      else if (l.kind === 'treeline') near = Math.abs(s.player.pos.y - treelineY(s.player.pos.x)) < 60 && s.player.pos.x > 780;
      else near = dist(s.player.pos, l.pos) < (l.kind === 'building' ? 230 : 150);
      if (!near) continue;
      const last = this.landmarkSeen[id];
      this.landmarkSeen[id] = now;
      if (last === undefined || now - last > 30) this.emit({ kind: 'landmark', id, name: l.name });
    }
  }
}

/** Route edges a snowmobile cannot currently use because dense debris sits on them. */
export function edgesUnderDebris(state: MissionState): string[] {
  const blocked: string[] = [];
  for (const e of EDGES) {
    if (e.points.some((p) => state.debris.some((d) => d.coverage > 0.5 && pointInPolygon(p, d.polygon)))) blocked.push(e.id);
  }
  return blocked;
}

export { CAT_BASE_NODE };
