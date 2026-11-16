// Shared simulation state. Plain data only: this is what the Phaser view and
// the HTML HUD read. Nothing in here may hold the buried guest's position.

import type { Vec } from './geometry';
import type { LandmarkId, ManagedZoneId, NodeId, ZoneId } from './resort';
import type { HazardBand, PublicReadings } from './snowpack';

export type Phase = 'briefing' | 'opening' | 'storm' | 'incident' | 'evacuation' | 'debrief';

/** Every legal phase change. Anything else is a bug. */
export const PHASE_TRANSITIONS: Record<Phase, readonly Phase[]> = {
  briefing: ['opening'],
  opening: ['storm'],
  storm: ['incident'],
  incident: ['evacuation'],
  evacuation: ['debrief'],
  debrief: [],
};

export type Result = { ok: true } | { ok: false; reason: string };
export const OK: Result = { ok: true };
export const no = (reason: string): Result => ({ ok: false, reason });

export type Ceiling = 'flyable' | 'marginal' | 'grounded';

export interface Weather {
  label: string;
  windKmh: number;
  ceiling: Ceiling;
  /** 0..1, drives how hard it is snowing on screen. */
  snowRate: number;
  /** 0..1, 1 is clear. */
  visibility: number;
}

export type ZoneStatus = 'open' | 'closed' | 'needs-recheck' | 'rechecked';

export type ObservationSource = 'archive' | 'field' | 'drone' | 'recheck' | 'result';

export interface Observation {
  source: ObservationSource;
  text: string;
  /** Minutes old when the shift briefing starts. Archive entries only. */
  ageMinutesAtBriefing?: number;
  /** Shift-clock second it was taken, or null when taken during the briefing. */
  takenAt: number | null;
  /** True when the note predates the storm and says little about today. */
  stale: boolean;
}

export interface MitigationRecord {
  tool: 'patrol-charge' | 'ridge-cannon';
  at: number;
  released: boolean;
}

export interface ZoneState {
  id: ZoneId;
  status: ZoneStatus;
  readings: PublicReadings;
  observations: Observation[];
  estimate: HazardBand;
  /** What the storm board alone allowed, before anyone looked. */
  initialBand: HazardBand;
  /** Player-gathered looks at this zone (field, drone, recheck). */
  inspected: boolean;
  mitigations: MitigationRecord[];
  /** A slide ran here this shift, controlled or natural. */
  released: 'controlled' | 'natural' | null;
  guestsInside: number;
  closedAt: number | null;
}

export type PlayerMode = 'foot' | 'snowmobile' | 'towing' | 'snowcat';

export interface Channel {
  kind: 'recheck' | 'stabilize';
  zoneId?: ManagedZoneId;
  elapsed: number;
  duration: number;
  origin: Vec;
}

export interface PlayerState {
  pos: Vec;
  facing: Vec;
  mode: PlayerMode;
  moving: boolean;
  channel: Channel | null;
  /** Click-to-move destination. */
  moveTarget: Vec | null;
}

export type MoxieState = 'heel' | 'ranging' | 'clue' | 'alert' | 'interest' | 'returning' | 'recovering';

export interface MoxieView {
  pos: Vec;
  facing: Vec;
  state: MoxieState;
  /** 0..100 */
  stamina: number;
  /** Seconds until she can be sent again, when recovering. */
  recoverIn: number;
  /** Short readable description of what she is doing right now. */
  cue: string;
  /** Where the player sent her. */
  target: Vec | null;
  moving: boolean;
  /** Seconds since the last bark, for the bark icon. */
  barkAge: number;
  aboard: boolean;
  sends: number;
}

export type SearchMarkerKind = 'alert' | 'interest' | 'cleared' | 'clue-found' | 'strike';

export interface SearchMarker {
  id: number;
  kind: SearchMarkerKind;
  center: Vec;
  radius: number;
  label: string;
  /** For found clues: which way the debris carried things from here. */
  flow?: Vec;
  at: number;
}

export type ProbeBand = 'none' | 'faint' | 'fair' | 'strong' | 'very-strong' | 'strike';

export interface ProbeReading {
  band: ProbeBand;
  bars: number;
  trend: 'closer' | 'farther' | 'same' | 'first';
  at: number;
  pos: Vec;
}

export interface SearchState {
  markers: SearchMarker[];
  lastReading: ProbeReading | null;
  pings: number;
  pingCooldown: number;
  strike: Vec | null;
  /** 0..1 */
  digProgress: number;
  digCooldown: number;
  /** Surface clues the drone has put on the map. Not burial positions. */
  spottedClues: { id: number; pos: Vec; investigated: boolean }[];
}

export type Condition = 'Stable' | 'Guarded' | 'Serious' | 'Critical';

export interface PatientState {
  name: string;
  pos: Vec;
  /** 0..100 abstract reserve. */
  vitality: number;
  condition: Condition;
  stabilizeStep: number;
  stabilized: boolean;
  carrier: 'snow' | 'sled' | 'snowcat' | 'helicopter' | 'delivered';
}

export interface TomasState {
  pos: Vec;
  facing: Vec;
  state: 'posted' | 'traveling' | 'rechecking' | 'responding' | 'on-scene';
  /** Landmark he is posted at or heading for. */
  post: LandmarkId | NodeId;
  path: Vec[];
  pathIndex: number;
  timer: number;
  zoneId: ManagedZoneId | null;
  status: string;
}

export interface SnowcatState {
  pos: Vec;
  facing: Vec;
  /** parked: at its morning spot. enroute: Ines is driving to the pickup. waiting: at the pickup. driven: the player has it. */
  state: 'parked' | 'enroute' | 'waiting' | 'driven';
  staged: boolean;
  at: NodeId;
  path: Vec[];
  pathIndex: number;
  status: string;
  /** Metres left to the pickup while en route. */
  remaining: number;
}

export interface HelicopterState {
  state: 'standby' | 'grounded' | 'inbound' | 'landed' | 'departing' | 'gone';
  pos: Vec;
  /** 0..1 height above the pad, for drawing. */
  altitude: number;
  timer: number;
  status: string;
}

export interface DroneState {
  batteries: number;
  flight: { zoneId: ZoneId; elapsed: number; duration: number; from: Vec; to: Vec } | null;
  pos: Vec | null;
}

export interface GuestState {
  id: number;
  pos: Vec;
  state: 'waiting' | 'lift' | 'skiing' | 'shaken' | 'held';
  variant: number;
  facing: Vec;
}

export interface SlideState {
  id: number;
  zoneId: ZoneId;
  kind: 'controlled' | 'natural' | 'incident';
  /** 0..1 */
  progress: number;
  duration: number;
}

export interface DebrisField {
  zoneId: ZoneId;
  kind: SlideState['kind'];
  polygon: readonly Vec[];
  /** 0..1, grows as the slide runs out. Dense once it passes 0.5. */
  coverage: number;
}

export interface IncidentBrief {
  dispatchedAt: number;
  lastKnown: Vec;
  searchArea: { center: Vec; radius: number };
  /** True when a morning drone photo of Hourglass tightened the first search area. */
  intel: boolean;
  reachedSearchArea: boolean;
}

export interface Waypoint {
  pos: Vec;
  label: string;
  landmarkId: LandmarkId | null;
}

export interface RadioMessage {
  id: number;
  at: number;
  from: string;
  text: string;
  tone: 'info' | 'warn' | 'good' | 'dog';
}

export type AbilityId = 'moxie-search' | 'moxie-recall' | 'probe' | 'patrol-charge' | 'ridge-cannon' | 'drone' | 'snowcat' | 'helicopter';

export interface AbilityStatus {
  id: AbilityId;
  ok: boolean;
  /** Why it is unavailable, in a few words. Empty when ok. */
  reason: string;
  /** Seconds of cooldown left, if any. */
  cooldown: number;
  cooldownTotal: number;
  /** Uses or batteries left, when limited. */
  uses: number | null;
  active: boolean;
}

export interface Interaction {
  id:
    | 'mount'
    | 'dismount'
    | 'recheck'
    | 'investigate'
    | 'dig'
    | 'stabilize'
    | 'load-snowcat'
    | 'handoff-helicopter'
    | 'deliver-snowcat'
    | 'deliver-sled';
  label: string;
  ok: boolean;
  reason: string;
}

export type SimEvent =
  | { kind: 'phase'; phase: Phase }
  | { kind: 'radio'; message: RadioMessage }
  | { kind: 'toast'; text: string; tone: 'info' | 'warn' | 'good' }
  | { kind: 'landmark'; id: LandmarkId; name: string }
  | { kind: 'zone-status'; zoneId: ZoneId; status: ZoneStatus }
  | { kind: 'slide'; zoneId: ZoneId; slideKind: SlideState['kind'] }
  | { kind: 'blast'; zoneId: ZoneId; tool: MitigationRecord['tool'] }
  | { kind: 'moxie'; cue: 'send' | 'clue' | 'alert' | 'interest' | 'no-scent' | 'recall' | 'tired' | 'ready' | 'bark' | 'dig' }
  | { kind: 'probe'; reading: ProbeReading }
  | { kind: 'dig' }
  | { kind: 'found' }
  | { kind: 'stabilize-step'; step: number }
  | { kind: 'vehicle'; what: 'mount' | 'dismount' | 'cat-called' | 'cat-arrived' | 'cat-loaded' | 'heli-called' | 'heli-landed' | 'heli-departed' | 'drone-launch' | 'drone-back' }
  | { kind: 'weather'; weather: Weather }
  | { kind: 'delivered'; mode: EvacMode }
  | { kind: 'restricted'; zoneId: ZoneId };

export type EvacMode = 'snowcat' | 'sled' | 'helicopter';

export interface TimelineEntry {
  /** Shift-clock seconds. Briefing entries are negative, in order. */
  at: number;
  phase: Phase;
  text: string;
  tag: 'recon' | 'staging' | 'closure' | 'mitigation' | 'weather' | 'release' | 'dispatch' | 'response' | 'search' | 'rescue' | 'evac' | 'crew';
}

/** Structured record of what actually happened. The debrief is built from this alone. */
export interface Facts {
  recon: { kind: 'field' | 'drone'; zoneId: ZoneId; minutes: number }[];
  budgetUsed: number;
  catStaged: boolean | null;
  closures: { zoneId: ZoneId; at: number; phase: Phase }[];
  reopenings: { zoneId: ZoneId; at: number }[];
  mitigations: { zoneId: ManagedZoneId; tool: MitigationRecord['tool']; at: number; released: boolean; informed: boolean; bandAtAction: HazardBand }[];
  blockedAttempts: { zoneId: ManagedZoneId; tool: MitigationRecord['tool']; at: number; reason: string }[];
  rechecks: { zoneId: ManagedZoneId; at: number; by: 'lead' | 'tomas' }[];
  naturalReleases: { zoneId: ManagedZoneId; status: ZoneStatus; guestsCaught: number }[];
  zoneOutcome: Partial<Record<ManagedZoneId, ZoneOutcome>>;
  heliGroundedAt: number | null;
  heliFlyable: boolean;
  dispatchAt: number | null;
  northBowlStatusAtDispatch: ZoneStatus | null;
  intel: boolean;
  searchRadius: number;
  response: {
    arrivedAt: number | null;
    entry: 'rope-gate' | 'toe' | 'other' | null;
    distance: number;
  };
  restricted: { zoneId: ZoneId; at: number; phase: Phase }[];
  restrictedSeconds: number;
  /** Crew standing in a zone at the moment it released on its own. */
  crewInRelease: { zoneId: ManagedZoneId; who: 'lead' | 'tomas' }[];
  moxieSends: number;
  moxieAlertAt: number | null;
  moxieInterests: number;
  cluesInvestigated: number;
  pings: number;
  pingsBeforeAlert: number;
  strikeAt: number | null;
  strikeInsideAlert: boolean;
  excavatedAt: number | null;
  tomasArrivedAt: number | null;
  tomasFrom: string | null;
  stabilizedAt: number | null;
  vitalityAtExcavation: number | null;
  vitalityAtStabilized: number | null;
  vitalityAtDelivery: number | null;
  cat: {
    calledAt: number | null;
    arrivedAt: number | null;
    from: NodeId | null;
    routeLength: number;
    loadedAt: number | null;
    loadedWhere: string | null;
    /** When the towed sled first came within loading range of the pickup. */
    patientAtPickupAt: number | null;
    driveDistance: number;
  };
  heli: { calledAt: number | null; landedAt: number | null; handoffAt: number | null };
  towDistance: number;
  evacMode: EvacMode | null;
  deliveredAt: number | null;
  pausedCount: number;
}

export interface ZoneOutcome {
  /** Hazard category at the storm pulse, after anything the player did. */
  categoryAtPulse: number;
  /** Hazard category before any mitigation. */
  categoryAtStart: number;
  statusAtPulse: ZoneStatus;
}

export interface ScoreLine {
  text: string;
  points: number;
  max: number;
}

export interface ScoreCard {
  key: 'preparedness' | 'decisions' | 'crew' | 'rescue' | 'delivery';
  label: string;
  score: number;
  lines: ScoreLine[];
}

export interface Debrief {
  seed: string;
  scores: ScoreCard[];
  total: number;
  rank: string;
  headline: string;
  timeline: TimelineEntry[];
  /** Morning decision on the left, what it did to the rescue on the right. */
  connections: { cause: string; effect: string }[];
  suggestion: { title: string; text: string };
  stats: { label: string; value: string }[];
}

export interface MissionState {
  seed: string;
  scenarioName: string;
  phase: Phase;
  paused: boolean;
  clock: {
    /** Seconds since heading out. Stays 0 during the briefing. */
    shift: number;
    /** Seconds since dispatch, or null before it. Stops at delivery. */
    incident: number | null;
    incidentRunning: boolean;
    /** Seconds left in the opening window. */
    openingRemaining: number;
    phaseElapsed: number;
  };
  weather: Weather;
  briefing: { budgetTotal: number; budgetUsed: number; catDecision: 'staged' | 'base' | null };
  zones: Record<ZoneId, ZoneState>;
  mark: ZoneId | null;
  waypoint: Waypoint | null;
  player: PlayerState;
  snowmobile: { pos: Vec; facing: Vec };
  moxie: MoxieView;
  tomas: TomasState;
  cat: SnowcatState;
  heli: HelicopterState;
  drone: DroneState;
  guests: GuestState[];
  liftRunning: boolean;
  slides: SlideState[];
  debris: DebrisField[];
  incident: IncidentBrief | null;
  search: SearchState;
  patient: PatientState | null;
  charges: number;
  cannonCooldown: number;
  radio: RadioMessage[];
  timeline: TimelineEntry[];
  facts: Facts;
  debrief: Debrief | null;
}
