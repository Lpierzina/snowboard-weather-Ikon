// Shared simulation state. Plain data only: this is what the Phaser view and
// the HTML HUD read. Nothing in here may hold the buried guest's position.

import type { RideState } from './riding';
import type { TrickState } from './tricks';
import type { Vec } from './geometry';
import type { LiftEvent, LiftId, LiftOperations } from './lifts';
import type { LandmarkId, ManagedZoneId, NodeId, ZoneId } from './resort';
import type { HazardBand, PublicReadings } from './snowpack';
import type { Surface } from './snow';
import type { ControlOwnership } from './control';
import type { SnowmobileState } from './snowmobile';
import type { TowRecovery } from './snowmobile-recovery';
import type { SnowcatMotion } from './snowcat-drive';
import type { DayOffState } from './day-off';
import type { HeliDropState } from './heli-drop';
import type { TimberlineState } from './timberline';

/**
 * A patrol shift runs briefing, opening, storm, incident, evacuation, debrief.
 * A guided tour runs briefing (the plan), muster, tour, and drops into incident
 * and back out of it as often as the run needs, then debrief.
 */
export type Phase = 'briefing' | 'opening' | 'storm' | 'incident' | 'evacuation' | 'debrief' | 'muster' | 'tour' | 'practice' | 'day-off' | 'heli-drop';

/** Every legal phase change on a patrol shift. Anything else is a bug. */
export const PHASE_TRANSITIONS: Record<Phase, readonly Phase[]> = {
  briefing: ['opening'],
  opening: ['storm'],
  storm: ['incident'],
  incident: ['evacuation'],
  evacuation: ['debrief'],
  debrief: [],
  muster: [],
  tour: [],
  practice: [],
  'day-off': ['debrief'],
  'heli-drop': [],
};

/** Every legal phase change on a guided tour. An incident can open and close more than once. */
export const TOUR_TRANSITIONS: Record<Phase, readonly Phase[]> = {
  // Straight to the debrief from the plan or the top is a tour called off before anyone dropped in.
  briefing: ['muster', 'debrief'],
  muster: ['tour', 'debrief'],
  tour: ['incident', 'debrief'],
  incident: ['tour'],
  opening: [],
  storm: [],
  evacuation: [],
  debrief: ['tour'],
  practice: [],
  'day-off': [],
  'heli-drop': [],
};

/** Every legal phase change on a heli-drop. An incident opens, its patient is evacuated, and the trip goes on. */
export const HELI_DROP_TRANSITIONS: Record<Phase, readonly Phase[]> = {
  'heli-drop': ['incident', 'debrief'],
  incident: ['evacuation', 'heli-drop'],
  evacuation: ['heli-drop'],
  debrief: [],
  briefing: [],
  opening: [],
  storm: [],
  muster: [],
  tour: [],
  practice: [],
  'day-off': [],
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
  /** 0..1, from clear sunshine to an overcast sky. */
  cloudCover?: number;
  /** A brief wind increment, independent of the sustained wind used for operations. */
  gustKmh?: number;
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

/** `ski` is the Lead on a guided tour, riding at the front of the group. */
export type PlayerMode = 'foot' | 'snowmobile' | 'towing' | 'snowcat' | 'ski';

export interface Channel {
  kind: 'recheck' | 'stabilize' | 'shovel-snowmobile';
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
  /** What the player rides when they ride: skis or a snowboard. */
  gear: RiderKind;
  /** The ride itself while the player is on skis or a board: speed, lean, edge, the snow underfoot. Null on foot or in a vehicle. */
  ride: RideState | null;
  /**
   * Walking with the skis or the board carried, by choice: the way back up to a missed marker or a guest above.
   * `mode` is `foot` while this is set. Null when riding, in a vehicle, or on foot for any other reason.
   */
  hike: HikeState | null;
}

/**
 * What a controller sends along with a movement input. Both are optional, both are used as they are sent, and
 * neither outlasts the input it came with: a movement input without them is the keys, and rides as it always has.
 * Nothing here is smoothed, so whatever reads the controller smooths it, once.
 */
export interface MotionAnalog {
  /**
   * The carve axis for skis and a board: -1 hard over to the left of the map, 1 hard over to the right, 0 straight
   * down it. Given at all, it is what steers the ride, and the movement input's own direction is left for walking,
   * hiking and driving. Null or left out, there is no axis and the direction steers everything.
   */
  carve?: number | null;
  /** 0..1: how far down in a tuck to get. It takes drag off a rider at speed and does nothing else. */
  tuck?: number;
}

/** What a walk is like right now, for the readout and the figure. */
export interface HikeState {
  /** Metres a second being made, and the most this ground allows. */
  speed: number;
  pace: number;
  /** The grade along the heading: negative is uphill. */
  grade: number;
  /** 0..1: how hard going it is. */
  effort: number;
  surface: Surface;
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
  /** Secured with a handler in the resort's tracked shuttle, not with a patient. */
  shuttle?: boolean;
  sends: number;
  /** Metres covered while actively searching; deterministic test and debrief instrumentation. */
  searchDistance: number;
  /**
   * Off her feet (see dog-moves.ts): how high over the snow she is in a leap or a dive's arcs, and how deep in it,
   * negative, while she is under it. Absent or 0: on her feet.
   */
  height?: number;
}

export type SearchMarkerKind = 'alert' | 'interest' | 'cleared' | 'clue-found' | 'strike';

export interface SearchMarker {
  id: number;
  kind: SearchMarkerKind;
  center: Vec;
  radius: number;
  label: string;
  /** Which entry in `people` an alert or a strike belongs to. An index into the public list, never a position. */
  personId?: number;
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

/**
 * One person caught in the slide, as the crew knows them. Unlocated until Moxie
 * alerts or the probe strikes, located until they are dug out and stabilised.
 */
export type PersonStatus = 'unlocated' | 'located' | 'rescued';

export interface PersonState {
  id: number;
  /** Known once they are out of the snow. */
  name: string | null;
  status: PersonStatus;
  locatedBy: 'moxie' | 'probe' | null;
  /** Where they were dug out. Null while they are still under the snow. */
  pos: Vec | null;
  condition: Condition | null;
  /** Out of the snow, whether or not they are stabilised yet. */
  excavated: boolean;
}

export interface PatientState {
  /** Index into `people`. */
  personId: number;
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
  /** `transport` is a tour state: he is towing a guest on the sled to the Base Aid Station or to the snowcat. */
  state: 'posted' | 'traveling' | 'rechecking' | 'responding' | 'on-scene' | 'transport' | 'vehicle-recovery';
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
  /**
   * The machine under the Lead's hands: signed speed, turn, belts, brake and the last blow, for drawing and sound.
   * Absent until the Lead first takes the sticks. Ines driving to a pickup never has one.
   */
  motion?: SnowcatMotion;
}

export interface HelicopterState {
  state: 'standby' | 'grounded' | 'inbound' | 'landed' | 'departing' | 'gone';
  pos: Vec;
  /** 0..1 height above the pad, for drawing. */
  altitude: number;
  timer: number;
  status: string;
}

/** One flight, start to finish. Every view reads the same stage from here. */
export type DroneStage = 'launching' | 'en-route' | 'scanning' | 'returning' | 'landed';

export interface DroneFlight {
  zoneId: ZoneId;
  /** Why it went up, fixed at launch: a briefing look, a look during opening, or the debris search. */
  purpose: 'briefing' | 'opening' | 'debris';
  stage: DroneStage;
  stageElapsed: number;
  /** Seconds since launch and the planned length of the whole flight. */
  elapsed: number;
  duration: number;
  /** The pad it left and will land on. */
  base: Vec;
  /** Centre of the sector it is sent to look at. */
  target: Vec;
  /** The line the camera flies over the sector. */
  sweep: Vec[];
  sweepLength: number;
  /** Metres of the sweep flown so far. */
  swept: number;
  /** 0..1 of the sector the camera has covered. */
  coverage: number;
  /** Radius of ground the camera sees at once. */
  footprint: number;
}

export interface DroneState {
  batteries: number;
  flight: DroneFlight | null;
  /** Ground position under the drone. On the pad when it is not flying. */
  pos: Vec;
  /** 0 on the pad, 1 at cruising height. */
  altitude: number;
}

export type RiderKind = 'ski' | 'board';

export interface GuestState {
  id: number;
  pos: Vec;
  /** `away` is a tour state: nobody in the group can see this guest, so no view draws them. */
  state: 'waiting' | 'lift' | 'skiing' | 'shaken' | 'held' | 'away';
  variant: number;
  /** Which outfit to draw, when the guest has one of their own. Tour guests do. */
  outfit?: number;
  facing: Vec;
  kind: RiderKind;
  /** -1..1: how hard the rider is leaning into the turn, positive toward their right. Zero at the edge change. */
  lean: number;
  /** 0..1: how much of a full carve the run leaves room for here. */
  carve: number;
  /** Counts up each time a new edge bites, so a view can throw snow exactly once per turn. */
  edge: number;
  /** On foot with their skis or board carried: the track ahead climbs, and nobody slides uphill. */
  hiking?: boolean;
  /**
   * In the air off a lip, a mogul or a hop, as their own ride has them: how high, rising or falling, tipped how far,
   * and the trick under way, if they threw one.
   */
  air?: { height: number; vertical: number; pitch: number; trick?: TrickState };
  /** Drawn as one of the crew rather than in a guest's outfit: Tomas, riding on his day off. */
  look?: 'tomas';
  /** On a rescue, on foot with nothing carried: digging, packing a sled, hauling one, or with their hands free. */
  work?: 'dig' | 'pack' | 'tow' | 'free';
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
    | 'board-lift'
    | 'mount'
    | 'dismount'
    | 'recover-snowmobile'
    | 'take-recovery-shovel'
    | 'shovel-snowmobile'
    | 'recheck'
    | 'investigate'
    | 'dig'
    | 'stabilize'
    | 'load-snowcat'
    | 'drive-snowcat'
    | 'recover-snowcat'
    | 'handoff-helicopter'
    | 'deliver-snowcat'
    | 'deliver-sled'
    | 'rejoin'
    | 'handover'
    | 'heli-meet'
    | 'heli-check'
    | 'heli-fix'
    | 'heli-moxie'
    | 'heli-briefing'
    | 'heli-board'
    | 'heli-handoff'
    | 'heli-board-pickup'
    | 'heli-flag'
    | 'cat-saw'
    | 'cat-cut'
    | 'cat-board';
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
  | { kind: 'moxie'; cue: 'send' | 'resume' | 'clue' | 'alert' | 'interest' | 'no-scent' | 'recall' | 'tired' | 'ready' | 'bark' | 'dig' }
  | { kind: 'moxie-motion'; cue: 'bound' | 'land' | 'scent' | 'guest' | 'dive' | 'surface' }
  | { kind: 'probe'; reading: ProbeReading }
  | { kind: 'dig' }
  | { kind: 'found' }
  | { kind: 'stabilize-step'; step: number }
  | { kind: 'rescued'; rescued: number; total: number }
  | { kind: 'vehicle'; what: 'mount' | 'dismount' | 'cat-called' | 'cat-arrived' | 'cat-loaded' | 'heli-called' | 'heli-landed' | 'heli-departed' | 'drone-launch' | 'drone-scan' | 'drone-back' }
  | { kind: 'snowcat'; cue: 'secured' | 'engine' | 'tracks' | 'brake' | 'impact' | 'blocked' | 'recovered' | 'parked' | 'turbo'; at: Vec; strength: number }
  | { kind: 'snowmobile'; cue: 'engine' | 'rough' | 'traction' | 'landing' | 'impact' | 'tip' | 'bog' | 'recovered'
    | 'bounce' | 'pivot' | 'deep-stuck' | 'plunge' | 'shovel' | 'tomas-arrived' | 'tow-attached' | 'tow-complete'; at: Vec; strength: number }
  | LiftEvent
  | { kind: 'weather'; weather: Weather }
  /** The player's own ride: a brush with something solid, or a hit hard enough to put them on the snow. */
  | { kind: 'ride'; cue: 'bump' | 'tumble' | 'tumble-bounce' | 'hike' | 'clip-in' | 'push' | 'takeoff' | 'land' | 'hard-land' | 'trick'; at: Vec }
  | { kind: 'day-off-rescue'; cue: 'incident' | 'responding' | 'handoff' }
  | { kind: 'delivered'; mode: EvacMode }
  | { kind: 'restricted'; zoneId: ZoneId }
  | { kind: 'tour'; cue: TourCue; guestId?: number }
  /** The helicopter, for sound and the controller: the rotor spooling, lifting, flying, touching down, shutting down. */
  | { kind: 'heli'; cue: HeliCue; at?: Vec; strength: number }
  | { kind: 'freeride'; cue: FreerideCue; strength: number }
  /**
   * Moxie's day off: a squirrel went under the snow, came up, was flushed out, bolted for a tree, was treed or
   * chirped; a rock was flagged; the last minute began; time was called.
   */
  | { kind: 'hunt'; cue: 'dive' | 'surface' | 'flushed' | 'bolt' | 'treed' | 'chirp' | 'flag' | 'frenzy' | 'time'; at: Vec }
  /** Moxie Takes Point. `strength` is how loud a whistle, shout or crackle is to whoever is played, 0..1; 1 for the rest. */
  | { kind: 'point'; cue: 'whistle' | 'voice' | 'radio' | 'spotted' | 'found' | 'dig' | 'out' | 'staged' | 'lift' | 'saved' | 'minute' | 'time' | 'all-out'; at: Vec; strength: number }
  /** Titan Mountain's scenes: a line over the aircraft's intercom, a belt clicked shut, a glass set down on the patio table. */
  | { kind: 'titan'; cue: 'intercom' | 'buckle' | 'cheers' };

export type HeliCue = 'spool' | 'liftoff' | 'cruise' | 'touchdown' | 'shutdown' | 'door' | 'hold' | 'skid' | 'downwash';
/**
 * The heli descent's own cues: `cliff` is the Lead close above the lip of a lethal cliff, `separated` a guest too far
 * off the group, `clean-line` every guest landing the same feature clean, `fatal` the one short cue of an expedition
 * ended by a fall. Never a long vibration.
 */
export type FreerideCue = 'cliff' | 'separated' | 'clean-line' | 'fatal';

export type TourCue = 'muster' | 'beacons' | 'lead-out' | 'hold' | 'follow' | 'slow' | 'gathered' | 'warning' | 'called-back' | 'missing' | 'found' | 'rejoined' | 'handover' | 'handoff' | 'lodge' | 'fall' | 'bonus-unlocked';

export type EvacMode = 'snowcat' | 'sled' | 'helicopter';

export interface TimelineEntry {
  /** Shift-clock seconds. Briefing entries are negative, in order. */
  at: number;
  phase: Phase;
  text: string;
  tag: 'recon' | 'staging' | 'closure' | 'mitigation' | 'weather' | 'release' | 'dispatch' | 'response' | 'search' | 'rescue' | 'evac' | 'crew' | 'tour';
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
  /** How many people dispatch reported caught. */
  peopleCount: number;
  /** One entry per person, in the order they were dug out. The single-value fields above follow the last of them. */
  rescues: RescueRecord[];
  /** Times Moxie ranged out again on her own after a rescue. */
  moxieResumes: number;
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

export interface RescueRecord {
  personId: number;
  name: string;
  locatedBy: 'moxie' | 'probe';
  locatedAt: number;
  excavatedAt: number;
  stabilizedAt: number | null;
  vitalityAtExcavation: number;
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
  key: 'preparedness' | 'decisions' | 'crew' | 'rescue' | 'delivery' | 'plan' | 'pace' | 'group' | 'response' | 'headcount';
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
  /** Present on a guided tour only. */
  tour?: TourDebrief;
}

// ---------------------------------------------------------------------------
// Guided tour
// ---------------------------------------------------------------------------

export type TourHazardKind = 'cliff' | 'rock' | 'no-entry';
export type TourMarkerKind = 'waypoint' | 'regroup' | TourHazardKind;

/** One point of the line the guests follow. A regroup point is also where they stop and wait. */
export interface TourRoutePoint {
  id: number;
  pos: Vec;
  regroup: boolean;
  name: string;
  /** The first and last points are the top of the lift and the lodge. They cannot be moved or removed. */
  fixed: boolean;
  /** The Lead has been here on this run. */
  reached: boolean;
}

export interface TourHazard {
  id: number;
  kind: TourHazardKind;
  pos: Vec;
  name: string;
}

export interface TourRouteIssue {
  /** Index of the route point this leg starts from. */
  leg: number;
  kind: 'closed' | 'boundary' | 'debris' | 'rock' | 'timber' | 'bounds';
  at: Vec;
  text: string;
  /** The same problem without the leg it is on, so several legs with one cause read as one line. */
  what: string;
}

export interface TourRouteCheck {
  /** Every leg can be ridden: no rock, building, timber or edge of the map in the way. */
  connected: boolean;
  /** Connected, and nothing on it is closed or under debris. */
  ok: boolean;
  length: number;
  issues: TourRouteIssue[];
  /** The managed zones the line passes through, in order. */
  zones: ManagedZoneId[];
  /** Out-of-bounds zones the line enters, and the access gates it goes in by. Empty on an in-bounds line. */
  backcountry: ZoneId[];
  entries: string[];
}

export type TourGuestStatus = 'with-group' | 'separated' | 'located' | 'awaiting-rescue' | 'at-lodge' | 'handed-off';
/** `hesitating` is a careful rider stopped above an exposed pitch, waiting for a word from the Lead. */
export type TourTrouble = 'drifting' | 'lagging' | 'stopped' | 'missed-turn' | 'refusing' | 'hesitating';
export type TourIncidentKind = 'lost' | 'injury' | 'tree-well' | 'avalanche';

/** One guest on the tour, by roster order. `id` is also their index in `MissionState.guests`. */
export interface TourGuest {
  id: number;
  name: string;
  kind: RiderKind;
  outfit: number;
  /** 0..1 each. Ability sets their pace, confidence how far they trust themselves off the line, follow how closely they stick to it. */
  ability: number;
  confidence: number;
  follow: number;
  /** One line the roster shows about how they ride. */
  note: string;
  /** Carried equipment, confirmed at the summit. Not a live position: nothing on any screen tracks a guest by it. */
  beacon: boolean;
  status: TourGuestStatus;
  /** What is going wrong right now, while there is still time to do something about it. */
  trouble: TourTrouble | null;
  /** Where the group last had eyes on them, once they are separated. */
  lastSeen: Vec | null;
  /** What happened to them, once something has. */
  incident: TourIncidentKind | null;
  /** 0..1 */
  mood: number;
  /** One short line for the roster. */
  line: string;
}

export interface TourWarning {
  id: number;
  guestId: number;
  kind: TourTrouble;
  text: string;
  /** Tour-clock second it started. */
  since: number;
}

export interface TourAlert {
  at: number;
  guestIds: number[];
  /** What the Lead knows when the alert goes up: somebody is not there, or a slide took them. */
  kind: 'missing' | 'avalanche';
  text: string;
  /** The Lead has told the rest of the group where to wait. */
  held: boolean;
  /** Where Hold / Regroup would gather them right now. */
  holdName: string;
}

export interface TourIncidentRecord {
  kind: TourIncidentKind;
  guestIds: number[];
  names: string[];
  at: number;
  /** Tour-clock second everyone in it was back with the group or handed over. Null while it is open. */
  resolvedAt: number | null;
  cause: string;
  /** How each person was found. */
  foundBy: ('moxie' | 'lead' | 'probe')[];
  heldAt: string | null;
  /** Seconds between Moxie's break and the group being told to hold. */
  holdDelay: number | null;
}

export interface TourTransport {
  guestIds: number[];
  names: string[];
  /** On the sled behind Tomas, in the snowcat with Ines, or done. */
  carrier: 'sled' | 'snowcat' | 'delivered';
  /** Tomas is pulling the rescue sled by hand, out to where he left the snowmobile. */
  hauling: boolean;
  to: 'aid' | 'cat';
  pos: Vec;
  facing: Vec;
  condition: Condition;
  /** Outfit of the guest on the sled, for drawing. */
  outfit: number;
  startedAt: number;
  deliveredAt: number | null;
}

export interface TourStats {
  /** Metres the Lead has travelled since leading out. */
  distance: number;
  /** Regroup points where the whole group gathered before moving on. */
  regroupsGathered: string[];
  /** Regroup points the Lead rode past without the group gathering. */
  regroupsSkipped: string[];
  holds: number;
  follows: number;
  /** Seconds with somebody strung out well behind their place in the line. */
  strungOutSeconds: number;
  /** Seconds the group spent riding together in the chutes and the glades. */
  flowSeconds: number;
  /** Linked turns made in the chutes and the glades. */
  powderTurns: number;
  /** Seconds any of the group spent in closed terrain. */
  closedSeconds: number;
  warnings: number;
  callBacks: number;
  falls: number;
  /** Seconds guests stood waiting during incidents. */
  waitSeconds: number;
  /** `timberline`: the expert exit, down Hourglass Timberline to the Patrol Hut and along Base Flats. */
  exit: 'cache-road' | 'homeward' | 'glades-runout' | 'timberline' | 'other' | null;
  /** Times the Lead called Slow the Pace. */
  slows: number;
  /** Times a careful rider stopped above an exposed pitch and had to be talked down it. */
  hesitations: number;
  /** The calls the Lead made that shaped the day, in order: proceed, reroute, hold, alternate exit, cancel. */
  decisions: TourDecision[];
  /** The access gate the group went out of bounds by, and whether it was posted open. Null on an in-bounds day. */
  entry: { name: string; open: boolean } | null;
  /** Where the traverse was called off, when it was. */
  cancelled: 'plan' | 'muster' | null;
  /** What the fictional conditions were, for the debrief to weigh the calls against. Filled when the tour ends. */
  conditions: { supported: boolean; why: string } | null;
  /** The route preset the plan started from, and whether it was changed. */
  preset: string;
  edited: boolean;
  /** The plan as it stood when the Lead led out. Null until then. */
  plan: {
    length: number;
    regroupPoints: string[];
    notesMarked: number;
    notesTotal: number;
    zones: ManagedZoneId[];
    /** Out-of-bounds zones on the line, and the gates it went in by. */
    backcountry: ZoneId[];
    entries: string[];
    /** The sector today's control work is for: Kestrel Chutes on Kestrel to the Cache, North Bowl on the Hourglass Traverse. */
    controlZone: ManagedZoneId;
    /** Whether it had been rechecked and reopened. */
    controlOpen: boolean;
    control: 'none' | 'recheck' | 'cannon-no-result' | 'cannon-release';
  } | null;
}

export interface TourDecision {
  kind: 'proceed' | 'reroute' | 'hold' | 'alternate' | 'expert-exit' | 'cancel';
  text: string;
  /** Tour-clock second, or -1 before leading out. */
  at: number;
}

/** A way out of bounds, and how it stands right now. */
export interface TourAccess {
  id: string;
  name: string;
  open: boolean;
  /** Why it is closed, or what it leads to. */
  note: string;
}

export interface BonusRunState {
  stage: 'offered' | 'unavailable' | 'declined' | 'transfer' | 'summit' | 'tow-top' | 'descent' | 'complete' | 'returned';
  liftId: LiftId | null;
  route: LiftId | null;
  gathered: number;
  total: number;
  note: string;
}

export interface TourState {
  /** Which tour this is. The definition it names lives in sim/tours.ts. */
  tourId: 'kestrel' | 'hourglass';
  stage: 'plan' | 'muster' | 'descent' | 'complete';
  /** The original result is recorded in MissionState.debrief before an optional run begins. */
  bonus: BonusRunState | null;
  /** The fictional conditions board for the tour terrain. */
  conditions: string[];
  /** What the guide's notes say needs a marker, and whether a hazard marker is on it yet. */
  guideNotes: { id: string; kind: TourHazardKind; text: string; covered: boolean }[];
  route: TourRoutePoint[];
  hazards: TourHazard[];
  check: TourRouteCheck;
  guests: TourGuest[];
  beaconsChecked: boolean;
  /** The access gates on this tour and whether each is open. Empty when the tour stays in bounds. */
  access: TourAccess[];
  order: 'follow' | 'hold';
  /** `slow` after Slow the Pace: the Lead rides slower and nobody is pushed. Follow Me puts it back. */
  pace: 'normal' | 'slow';
  /** The group is inside out-of-bounds terrain: no alternate exit from here. */
  committed: boolean;
  /** Where Tomas left the snowmobile when the tracks ran out and he went on foot. Null while he is on it. */
  parkedSled: { pos: Vec; name: string } | null;
  /** The last thing the group did together, and when on the shift clock: for the Patrol Camera, which reads nothing else about it. */
  moment: { kind: 'drop-in' | 'regroup' | 'lodge'; at: number; text: string } | null;
  /** Where the group is gathering or gathered, when it has been told to. */
  hold: { name: string; pos: Vec; gathered: number; of: number } | null;
  /** Seconds since leading out. */
  clock: number;
  warnings: TourWarning[];
  alert: TourAlert | null;
  incidents: TourIncidentRecord[];
  transport: TourTransport | null;
  headcount: { total: number; withGroup: number; separated: number; awaitingRescue: number; atLodge: number; handedOff: number };
  /** Metres from the Lead back to the last guest still with the group. */
  spread: number;
  /** True while the Lead is somewhere the group has been told not to go. */
  offRoute: boolean;
  /** Where the marked line goes from here, for the markers on the snow and the navigation readout. Null off the descent. */
  nav: TourNav | null;
  /** Guests with the group who are walking with their gear carried right now, and who are riding again but still closing the gap the walk opened. */
  climbing: number;
  closingUp: number;
  /**
   * True while the group is being gathered at the top of a climb by a line followed on the Lead's behalf: the Lead
   * waits there for everyone to walk up, and goes on as soon as they have.
   */
  crest: boolean;
  stats: TourStats;
}

/** The Lead and the marked line: the next marker, how to get to it, and what to do when it has been ridden past. */
export interface TourNav {
  /** The next marker on the line: its id in `route`, its name, and how far it is. */
  nextId: number;
  name: string;
  regroup: boolean;
  pos: Vec;
  distance: number;
  /** The grade from the Lead straight to it: negative means it is uphill of them. */
  grade: number;
  /** The marker is above the Lead: nothing rides back up to it. */
  uphill: boolean;
  /** It is behind the way the Lead is pointed. */
  behind: boolean;
  /** Metres off the marked line: 0 on it. `warn` from where it is worth saying, well before a cautious guest stops. */
  off: number;
  warn: boolean;
  /**
   * With the marker uphill: the nearest place further down the marked line the Lead can ride to from here, on open
   * snow all the way and through no closed terrain. Null when there is none, and walking back up is the way.
   */
  rejoin: { pos: Vec; name: string; distance: number } | null;
}

export interface TourDebrief {
  title: string;
  outcome: string;
  headcount: { name: string; status: TourGuestStatus; how: string }[];
  route: string[];
  regroups: string[];
  incidents: string[];
  experience: string;
  /** The Hourglass Traverse adds these two sections. */
  rescues?: string[];
  decisions?: string[];
}

/** The places the Riding Playground sets the rider down. */
export type StationId = 'groomed' | 'turns' | 'stop' | 'powder' | 'deep' | 'wind' | 'trees' | 'rocks';

/** One gate of the linked-turns course: two poles the rider goes between. */
export interface PracticeGate {
  left: Vec;
  right: Vec;
  state: 'ahead' | 'cleared' | 'missed';
}

/** The Riding Playground: where the rider was set down, the course, and what the last few seconds measured. */
export interface PlaygroundState {
  station: StationId;
  gates: PracticeGate[];
  course: {
    state: 'ready' | 'running' | 'done';
    /** Seconds on the course so far, or for the finished run. */
    time: number;
    cleared: number;
    missed: number;
    best: number | null;
  };
  /** The stopping area below the course: the line across the run, and how far past it the rider came to rest. */
  stop: { a: Vec; b: Vec; length: number; state: 'ready' | 'stopping' | 'stopped'; from: number; distance: number | null };
  /** Whether guests are riding the lift and the runs, for traffic to ride among. */
  traffic: boolean;
  readout: {
    topSpeed: number;
    /** The tightest turn held since the rider was set down, in metres, and the one being made now. */
    tightest: number | null;
    radius: number | null;
    /** The last hard stop: the speed it started from and the distance it took. */
    brakeFrom: number | null;
    brakeDistance: number | null;
    /** Seconds from standing to nine tenths of cruising speed, the last time the rider set off. */
    toSpeed: number | null;
  };
}

export interface MissionState {
  seed: string;
  scenarioName: string;
  /** Null on a patrol shift. */
  tour: TourState | null;
  /** Null everywhere but the Riding Playground. */
  playground: PlaygroundState | null;
  /** Null everywhere but Day Off & First Tracks. */
  dayOff: DayOffState | null;
  /** Null everywhere but HELI-DROP. */
  heliDrop: HeliDropState | null;
  /**
   * The gate on Hourglass Timberline, where the day operates the run. Null where it does not: nothing is posted
   * there and nothing is restricted. No sector's status moves it and it moves no sector's.
   */
  timberline: TimberlineState | null;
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
  control: ControlOwnership;
  player: PlayerState;
  snowmobile: { pos: Vec; facing: Vec; motion?: SnowmobileState; shovelTarget?: Vec; recovery?: TowRecovery };
  moxie: MoxieView;
  tomas: TomasState;
  cat: SnowcatState;
  heli: HelicopterState;
  drone: DroneState;
  guests: GuestState[];
  lifts: LiftOperations;
  liftRunning: boolean;
  slides: SlideState[];
  debris: DebrisField[];
  incident: IncidentBrief | null;
  search: SearchState;
  /** Everyone dispatch reported caught, in no meaningful order. Empty until dispatch calls. */
  people: PersonState[];
  /** The person the lead is working on or moving right now. */
  patient: PatientState | null;
  charges: number;
  cannonCooldown: number;
  radio: RadioMessage[];
  timeline: TimelineEntry[];
  facts: Facts;
  debrief: Debrief | null;
}
