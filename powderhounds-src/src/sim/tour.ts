// The guided tours: "Kestrel to the Cache" and "The Hourglass Traverse".
//
// The same mountain, crew and rules as a patrol shift, with a different job.
// The Lead plans a line on the operations map, meets five to ten guests at
// the top, and rides it at the front with the guests following and Moxie
// sweeping behind the last of them. The run ends on a headcount.
//
// Which tour it is comes from a definition (sim/tour-terrain.ts,
// sim/tour-hourglass.ts): where it starts, the lines on offer, the hazards in
// the guide's notes, the ways out of bounds. Everything below plays that
// definition; nothing below knows one tour from the other.
//
// TourSim is a MissionSim: the zones, the Ridge Cannon, Tomas, Moxie's search,
// the Echo Probe, the dig and the stabilise steps are the base game's, run
// unchanged. What this file adds is the plan, the group and what can go wrong
// with it.
//
// Guests follow the Lead's own track, each a little behind the one in front,
// linking turns either side of it. Where a guest really is once nobody can see
// them is kept with the rest of the hidden truth in MissionSim; the public
// guest list only ever carries where they were last seen.

import type { Vec } from './geometry';
import { add, clamp, closestPointOnPolyline, dist, length, lerp, normalize, pointInPolygon, scale, sub } from './geometry';
import type { LeadResponse, LeadSupervision } from './control';
import { LEAD_RESPONSE } from './control';
import { GUEST_NAMES } from './dispatch';
import { BONUS_ROUTES, bonusLine } from './bonus-routes';
import { DOG_SHUTTLE_SPEED, dogShuttleRoute } from './dog-shuttle';
import { AID_UNLOAD, EVAC, VITALITY, conditionOf, drainPatient, endAtAidBay } from './evacuation';
import { CARVE, countGuestsIn, turnToward } from './guests';
import { BOARD_RANGE, LIFTS, LIFT_IDS, liftPosition, liftTerrainIssue } from './lifts';
import type { LiftEvent, LiftId, LiftPermission, LiftRider } from './lifts';
import { leadGroundBlock, leadSegmentBlock, lookBlock, planLeadRoute, LEAD_WALK, type LeadTarget } from './lead-response';
import { MissionSim, TUNING } from './mission';
import { OBSTACLE, inWall, moveThrough, nearestObstacle, wayAround } from './obstacles';
import type { ManagedZoneId, NodeId, ZoneId } from './resort';
import { EDGES, MANAGED_ZONE_IDS, NODES, NODE_NAMES, ZONES, edgeAllows, flowLineX, nearestNode, walkable, zoneAt } from './resort';
import type { Rng } from './rng';
import { stream } from './rng';
import type { RideState } from './riding';
import { RIDE_RULES, haltRide, hikeSpeed, paceFactor, rideAccel, steadySpeed, walkShare } from './riding';
import { elevation, slopeAt } from './relief';
import { findRoute, followPath, remainingPath } from './routes';
import { HOURGLASS_EXPERT_SEED, tourGroupSize } from './scenario';
import { MOXIE, resumeMoxie } from './search';
import { RELEASE_THRESHOLD, bandLabel, describeSurface } from './snowpack';
import { TIMBERLINE, onTimberline, timberlineConditions, timberlineGroupIssue, timberlineLine, timberlineNotice, timberlineShut } from './timberline';
import { buildTourDebrief } from './tour-scoring';
import type { GateState, RouteSeed, TourDef, TourExposure, TourFeature, TourPreset } from './tour-terrain';
import { checkRoute, featureCovered, gateAt, inBounds, placeName, rideableSpot } from './tour-terrain';
import { tourFor } from './tours';
import { TourWeather } from './weather';
import type {
  AbilityStatus,
  DebrisField,
  GuestState,
  Interaction,
  PatientState,
  Phase,
  Result,
  RiderKind,
  TourGuest,
  TourGuestStatus,
  TourHazardKind,
  TourIncidentKind,
  TourIncidentRecord,
  TourMarkerKind,
  TourNav,
  TourState,
  TourTrouble,
  Waypoint,
  ZoneStatus,
} from './types';
import { OK, TOUR_TRANSITIONS, no } from './types';
import { metresText } from './units';

const LEAD_ACCESS_DECISION = 'At the access gate. Switch to Lead to decide whether to enter.';

export const TOUR = {
  /** The Lead on skis: straight down the fall line, across it, and climbing back up it. */
  leadDown: 110,
  leadAcross: 90,
  leadUp: 56,
  /** The Lead on foot during a rescue. */
  leadFoot: 104,
  /** How near the hold Tomas stands when he has the group for the Lead. */
  watchReach: 60,
  /** A guest's top speed is this plus `guestPerAbility` times their ability. */
  guestBase: 88,
  guestPerAbility: 62,
  /**
   * How each guest rides the same line differently. Every pair is the value for a guest with nothing of the trait
   * and the value for one with all of it; all of it tunable.
   */
  style: {
    /** By ability: how quickly they pick the pace up, in metres a second squared. */
    accel: [118, 182],
    /** By ability: beginners make longer, slower turns; strong riders shorter, harder ones. */
    wavelength: [1.2, 0.9],
    /** By ability: how far over they tip at the bottom of a turn. */
    depth: [0.58, 1.08],
    /** By ability and confidence together: how much of soft snow's drag they shrug off. A board adds `boardFloat`. */
    comfort: [0.15, 0.95],
    boardFloat: 0.12,
    /** By ability: how wide a berth they give trunks and boulders, in metres. Unsure riders add up to `shy` more. */
    margin: [15, 4],
    shy: 7,
    /** By confidence: how far further back than their place in the line they like to ride. */
    spacing: [12, 0],
    /** By confidence: how much of their swing they give up on a steep pitch. */
    steepHold: [0.45, 0],
    /** The ground changes a guest's pace by no more than this either way. */
    ground: [0.9, 1.05],
  },
  /** How far behind the Lead the first guest rides, and each guest behind the one in front. */
  firstGap: 44,
  gap: 24,
  /** Metres between samples of the Lead's track. */
  trailStep: 8,
  /** The Lead has reached a marker when this close to it. */
  reach: 60,
  endReach: 110,
  /**
   * Nobody has to touch a marker. Riding past one counts: beside or beyond it along the marked line, within
   * `passWidth` of the line for a plain marker and `passRegroup` for a place the group gathers.
   */
  /** How far past the top of a climb a line followed for the Lead walks on, so the group gathers on the way down and not on the bootpack. */
  crestRoom: 96,
  /** With a regroup point this close ahead, the group is gathered there and not at the top of the climb as well. */
  crestSkip: 220,
  /** Seconds the group has to be strung out before it starts to count. */
  strungGrace: 3,
  passWidth: 120,
  passRegroup: 90,
  passBeyond: 12,
  /** Off the line by this much is worth a word to the Lead: well inside `corridor`, where a cautious guest stops. */
  offWarn: 95,
  /** A guest is at the lodge when this close to it. */
  lodgeRange: 170,
  /** How far a shout carries. */
  earshot: 450,
  /** A guest riding flat out and still this far behind the rider in front is falling behind. */
  lagWarn: 130,
  lagClear: 70,
  /** Seconds the gap has to keep growing before anyone says so. */
  lagNotice: 1.2,
  /** Seconds a guest can stay that far behind in the chutes or the glades before they come unstuck. */
  lagFall: 5,
  /** A fall this close to an unmarked rock is an injury, not a tumble. */
  rockRange: 320,
  /** How close a confident guest has to pass an untracked pocket to be tempted by it. */
  lureRange: 210,
  driftSpeed: 50,
  /** A guest who misses the turn keeps going at this speed, and comes back up on foot at no more than `climbSpeed`. */
  strayedSpeed: 45,
  climbSpeed: 62,
  /**
   * Guests on foot, where the track climbs or runs too level to slide: a share of a walk's pace by ability, how
   * quickly they get into stride, and the pull of the hill at which they have all of their own acceleration back.
   * Off the track, anyone heading up a grade steeper than `slideGrade` walks, at `recover` times a walk's pace:
   * boots, a broken trail, and somebody waiting.
   */
  hike: { pace: [0.92, 1.12], accel: 60, fullPull: 26, recover: 1.5, slideGrade: 0.03 },
  /** How far down the lane a guest gets before they are out of sight. */
  strayedDistance: 300,
  /** Seconds before Moxie notices the group is one short. */
  noticeSeconds: 2.2,
  /** Seconds the guests wait for a word from the Lead before they stop on their own. */
  holdGrace: 6,
  /** The Lead can see a guest on the surface from this far, or from `sightAfterAlert` once Moxie has marked them. */
  sight: 75,
  sightAfterAlert: 100,
  rejoinRange: 70,
  handoverRange: 130,
  /** Tomas with a loaded sled. */
  sledSpeed: 76,
  /** Tomas pulling the rescue sled by hand over ground the snowmobile cannot ride. */
  haulSpeed: 44,
  /** Further than this from where the snowmobile stopped, Tomas is on foot. */
  parkedReach: 150,
  /** Ines driving up on a clear morning. */
  catSpeed: 60,
  /** How far off the marked line the Lead can ride before a cautious guest stops. */
  corridor: 150,
  wrapSeconds: 2.5,
  /** Riders on the move keep at least this much room between them. */
  elbowRoom: 9,
  /** How far behind a rider who has stopped above something steep the next careful rider pulls up, in metres. */
  queueGap: 34,
  /** Narrower than this either side of the track, a waiting group stands in single file, in metres. */
  abreast: 16,
  /** Between people waiting in single file, and how far each stands off the track to one side or the other, in metres. */
  fileGap: 15,
  fileStagger: 4,
  /** A line chosen at the top that leaves more nearly backward than this (a cosine) turns the waiting group round. */
  aboutFace: 0.7,
  /** Slow the Pace: the Lead rides at this share of full speed. */
  slowPace: 0.68,
  /** A guide's note belongs to the line when the line passes this close to what it describes. */
  noteRange: 300,
  /** A careful rider who has just been gathered this close to an exposed pitch rides it without stopping. */
  briefedRange: 260,
} as const;

const STATUS_WORDS: Record<ZoneStatus, string> = { open: 'open', closed: 'closed', 'needs-recheck': 'waiting on a recheck', rechecked: 'rechecked and not yet reopened' };

/** Places the debrief names the way down by, and how near the Lead has to pass to have used them. */
const PASSED: readonly (readonly [NodeId, number])[] = [
  ['tower-three', 130],
  ['homeward-low', 150],
  ['glades-exit', 140],
];

const NEW_NAMES = ['Mika Brandt', 'Teo Halloran', 'Noor Castellan', 'Wren Ishikawa', 'Beck Sorensen'];

interface Trait {
  ability: number;
  confidence: number;
  follow: number;
}

/** The first five are in every group, so every tour has someone to watch for each reason. */
const ARCHETYPES: readonly Trait[] = [
  { ability: 0.84, confidence: 0.88, follow: 0.34 },
  { ability: 0.16, confidence: 0.36, follow: 0.86 },
  { ability: 0.62, confidence: 0.55, follow: 0.82 },
  { ability: 0.56, confidence: 0.66, follow: 0.24 },
  { ability: 0.5, confidence: 0.2, follow: 0.92 },
];

/**
 * The booking Hourglass Timberline is offered to: five strong riders who stay on the Lead's track. Named, as the
 * other authored mornings are, because a drawn group always has somebody in it a double black is not for.
 */
const EXPERT_ARCHETYPES: readonly Trait[] = [
  { ability: 0.9, confidence: 0.84, follow: 0.82 },
  { ability: 0.82, confidence: 0.72, follow: 0.88 },
  { ability: 0.86, confidence: 0.78, follow: 0.74 },
  { ability: 0.8, confidence: 0.66, follow: 0.9 },
  { ability: 0.88, confidence: 0.8, follow: 0.78 },
];

function describe(t: Trait, kind: RiderKind): string {
  const rides = kind === 'ski' ? 'skier' : 'snowboarder';
  const level = t.ability > 0.72 ? `Strong ${rides}` : t.ability > 0.4 ? `Steady ${rides}` : `Careful ${rides}, slower than the rest`;
  const habit =
    t.follow < 0.4 && t.confidence > 0.7
      ? 'Hunts for untracked snow off the line.'
      : t.follow < 0.4
        ? 'Loses the line when it turns.'
        : t.confidence < 0.4
          ? 'Stops when the way on is not clear.'
          : t.ability < 0.4
            ? 'Needs time to catch up.'
            : 'Stays on your track.';
  return `${level}. ${habit}`;
}

type RiderMode = 'trail' | 'free' | 'escort' | 'down' | 'gone' | 'out' | 'lodge';
type FreeEnd = 'cliff' | 'strayed' | 'rejoin';

/** What only the rules know about a guest. */
interface Rider {
  mode: RiderMode;
  /** Metres along the Lead's track. */
  arc: number;
  speed: number;
  topSpeed: number;
  /** How this guest rides: see `TOUR.style`. `cap` is the pace the ground allows them right now. */
  accel: number;
  depth: number;
  comfort: number;
  margin: number;
  spacing: number;
  steepHold: number;
  cap: number;
  phase: number;
  wavelength: number;
  amplitude: number;
  bias: number;
  /** 0 standing, 1 carving. */
  blend: number;
  lateral: number;
  /** Where they stand in the muster rows, across the line. */
  restSide: number;
  halt: boolean;
  path: Vec[];
  pathIndex: number;
  pathSpeed: number;
  pathEnd: FreeEnd;
  /** Where they rejoin the track after coming back. */
  rejoinArc: number;
  timer: number;
  lagTimer: number;
  lagGrowing: number;
  lastLag: number;
  /** Index into the people being looked for, while they are one of them. */
  personId: number | null;
  truth: TourIncidentKind | null;
  /** The untracked pocket they have left the line for. */
  lure: TourFeature | null;
  drifted: boolean;
  turnChecked: boolean;
  edgeSeen: number;
  /** In their place where the group has been told to wait. */
  settled: boolean;
  /** On foot with their gear carried, where the Lead's track climbs or runs too level to slide. */
  hiking: boolean;
  /** Metres of gap that opened while they were on foot, and are theirs to close without being called slow. */
  allow: number;
}

interface Pending {
  guestId: number;
  kind: TourIncidentKind;
  at: Vec;
  lastSeen: Vec;
  heading: Vec;
  timer: number;
  cause: string;
}

interface GuidedTransfer {
  id: LiftId;
  boarding: boolean;
  departed: boolean;
  leadArrived: boolean;
  arrived: Set<number>;
  recovering: boolean;
  shuttle: { pos: Vec; facing: Vec; path: Vec[]; pathIndex: number } | null;
  dogArrived: boolean;
  returners: Map<LiftRider, { pos: Vec; facing: Vec; path: Vec[]; pathIndex: number }>;
  waypoint: Waypoint | null;
}

/** Standing at the top the group has more elbow room than it keeps on the move. */
const MUSTER = { first: 52, row: 36, spread: 1.4 };
const TRANSFER_ARRIVAL = 2;

/** Two abreast, or three when the group is big, so the back row still stands on the summit flat. */
function musterSpot(place: number, count: number): { row: number; side: number } {
  const perRow = count > 6 ? 3 : 2;
  const col = place % perRow;
  return { row: Math.floor(place / perRow), side: perRow === 3 ? (col - 1) * 22 : (col === 0 ? -1 : 1) * 17 };
}
const musterRows = (count: number): number => Math.ceil(count / (count > 6 ? 3 : 2));

export class TourSim extends MissionSim {
  /** Bumps the Lead's ride has already been heard for. */
  private riders: Rider[] = [];
  private trail: Vec[] = [];
  private arcs: number[] = [];
  private holdArc = 0;
  private gateId: number | null = null;
  private autoRegroupGate: number | null = null;
  private dogGuestSignal: { id: number; at: number } | null = null;
  private dogContinue = false;
  private leadAccessDecision: { waypoint: TourState['route'][number]; stop: Vec } | null = null;
  private stalledLeadAt: number | null = null;
  private gates = new Map<number, number>();
  private markerId = 1;
  private pending: Pending[] = [];
  private headings = new Map<number, Vec>();
  private checkAge = 0;
  private alertOrigin: Vec | null = null;
  private laneArc: number | null = null;
  private laneDist = Infinity;
  private tookTurn = false;
  private usedGates = new Set<number>();
  /** The Lead has moved on from a regroup point before the group was in, and nobody has gathered since. */
  private pushed = false;
  private turnsSeen = 0;
  private turnGathered = false;
  private offRouteFor = 0;
  private crestFrom: number | null = null;
  private strungFor = 0;
  private navAge = 0;
  private navRejoin: { pos: Vec; name: string } | null = null;
  private tourRng: Rng;
  private carried: PatientState | null = null;
  private catCarrying = false;
  private tomasQueued: Vec | null = null;
  /**
   * Tomas asked to stand with the held group so the Lead can go to a point Moxie is holding out of its earshot.
   * `with` once he has walked there. He is where the map shows him the whole time.
   */
  private groupWatch: { askedAt: number; with: boolean; via: Vec | null; retryAt: number; blocked: boolean } | null = null;
  private shortToastAt = -100;
  private farToastAt = -100;
  private open: TourIncidentRecord | null = null;
  private visited = new Set<NodeId>();
  private slideDone = false;
  /** Which tour this is: the data everything below plays. */
  private readonly def: TourDef;
  /** The group is inside out-of-bounds terrain, and whether it came in by an open gate. */
  private entered: { zone: ZoneId; ok: boolean } | null = null;
  /** Exposed pitches the careful riders have already stopped at, by rider. */
  private balked = new Set<string>();
  /** Which exposed pitch a rider is standing above, for whoever pulls up behind them. */
  private stoppedAbove = new Map<number, TourExposure>();
  /** Which way the group is lined up at the top. */
  private musterDir: Vec = { x: 1, y: 0 };
  private gateSaid = new Set<string>();
  private gatheredAt: Vec | null = null;
  /** What had been done to the control sector when the Lead reached the group. */
  private musterWork: { work: number; status: ZoneStatus } | null = null;
  private everEntered = false;
  private tracked = new Set<string>();
  private debrisToast = false;
  private exitFlagged = false;
  private exitSaid = false;
  private refusedToast = false;
  private inClosed = false;
  /** Timberline: the Lead has taken the expert exit, has been told it is barred, and has ridden the run. */
  private expertTaken = false;
  /** The marked line as it stood before the expert exit was taken: what the group goes back to if the run shuts before they are on it. */
  private expertFallback: TourState['route'] | null = null;
  private timberlineStopAt = -Infinity;
  private shutBehind = false;
  private ropeToast = false;
  /** Where each guest last stood, and whether that was on Hourglass Timberline: the rope holds them where they were. */
  private ropeSide: { on: boolean; pos: Vec }[] = [];
  private rodeTimberline = false;
  private places: number[] = [];
  private tail = 0;
  private lastAlertAt = -1000;
  private bonusReturnOnly = false;
  private readonly bonusTerrain: ReadonlySet<ManagedZoneId>;
  private transfer: GuidedTransfer | null = null;
  private readonly changingWeather: TourWeather;

  constructor(seed: string) {
    super(seed);
    this.changingWeather = new TourWeather(this.scenario);
    this.tourRng = stream(seed, 'tour');
    const def = tourFor(seed);
    this.def = def;
    this.bonusTerrain = new Set(MANAGED_ZONE_IDS.filter((id) => !def.offTour.includes(id)));
    const s = this.state;
    for (const id of def.closedAtStart) s.zones[id].status = 'closed';
    // The run's gate is posted from a draw of its own: not from the sectors above, and not from the gully's gates.
    if (def.expertExit) s.timberline = timberlineConditions(seed);
    s.liftRunning = false;
    s.guests.length = 0;

    const made = this.makeGroup(seed);
    for (const g of made) {
      s.guests.push({ id: g.id, pos: { ...def.start }, state: 'away', variant: g.outfit, outfit: g.outfit, facing: { x: 0, y: 1 }, kind: g.kind, lean: 0, carve: 0, edge: 0 });
    }

    s.tour = {
      tourId: def.id,
      stage: 'plan',
      bonus: null,
      conditions: s.timberline ? [...this.scenario.stormBoard, timberlineLine(s.timberline)] : [...this.scenario.stormBoard],
      guideNotes: [],
      route: [],
      hazards: [],
      check: { connected: false, ok: false, length: 0, issues: [], zones: [], backcountry: [], entries: [] },
      guests: made,
      beaconsChecked: false,
      access: [],
      order: 'hold',
      pace: 'normal',
      committed: false,
      parkedSled: null,
      moment: null,
      hold: null,
      clock: 0,
      warnings: [],
      alert: null,
      incidents: [],
      transport: null,
      headcount: { total: made.length, withGroup: made.length, separated: 0, awaitingRescue: 0, atLodge: 0, handedOff: 0 },
      spread: 0,
      offRoute: false,
      nav: null,
      climbing: 0,
      closingUp: 0,
      crest: false,
      stats: {
        distance: 0,
        regroupsGathered: [],
        regroupsSkipped: [],
        holds: 0,
        follows: 0,
        strungOutSeconds: 0,
        flowSeconds: 0,
        powderTurns: 0,
        closedSeconds: 0,
        warnings: 0,
        callBacks: 0,
        falls: 0,
        waitSeconds: 0,
        exit: null,
        slows: 0,
        hesitations: 0,
        decisions: [],
        entry: null,
        cancelled: null,
        conditions: null,
        preset: '',
        edited: false,
        plan: null,
      },
    };
    this.loadPreset(def.starter);
    this.t.stats.edited = false;
    if (def.tomasPost !== 'summit') {
      s.tomas.pos = { ...NODES[def.tomasPost] };
      s.tomas.post = def.tomasPost;
    }
    s.tomas.status = def.tomasStatus;
    this.say('Dispatch', `${made.length} guests ${def.booked}`, 'info');
  }

  /** The tour this simulation is playing. Views read its names and lists; the rules stay in here. */
  get tourDef(): TourDef {
    return this.def;
  }

  private get t(): TourState {
    return this.state.tour as TourState;
  }

  private makeGroup(seed: string): TourGuest[] {
    const count = tourGroupSize(seed);
    const rng = stream(seed, 'tour-roster');
    const shuffle = <T>(items: T[]): T[] => {
      for (let i = items.length - 1; i > 0; i--) {
        const j = rng.int(0, i);
        [items[i], items[j]] = [items[j], items[i]];
      }
      return items;
    };
    const names = shuffle([...GUEST_NAMES, ...NEW_NAMES]).slice(0, count);
    const outfits = shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, count);
    const traits: Trait[] = [];
    const archetypes = seed.trim().toUpperCase() === HOURGLASS_EXPERT_SEED ? EXPERT_ARCHETYPES : ARCHETYPES;
    for (let i = 0; i < count; i++) {
      const base = archetypes[i] ?? { ability: rng.range(0.4, 0.9), confidence: rng.range(0.42, 0.74), follow: rng.range(0.55, 0.9) };
      const wobble = (): number => rng.range(-0.04, 0.04);
      traits.push({ ability: clamp(base.ability + wobble(), 0.05, 0.98), confidence: clamp(base.confidence + wobble(), 0.05, 0.98), follow: clamp(base.follow + wobble(), 0.05, 0.98) });
    }
    shuffle(traits);
    const firstBoard = rng.int(0, 1);
    const style = TOUR.style;
    const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
    this.riders = [];
    return names.map((name, i) => {
      const kind: RiderKind = (i + firstBoard) % 2 === 0 ? 'ski' : 'board';
      const trait = traits[i];
      const turn = CARVE[kind];
      this.riders.push({
        mode: 'out',
        arc: 0,
        speed: 0,
        topSpeed: TOUR.guestBase + TOUR.guestPerAbility * trait.ability,
        accel: mix(style.accel[0], style.accel[1], trait.ability),
        depth: mix(style.depth[0], style.depth[1], trait.ability),
        comfort: clamp(mix(style.comfort[0], style.comfort[1], trait.ability * (0.55 + 0.45 * trait.confidence)) + (kind === 'board' ? style.boardFloat : 0), 0, 1),
        margin: mix(style.margin[0], style.margin[1], trait.ability) + style.shy * (1 - trait.confidence),
        spacing: mix(style.spacing[0], style.spacing[1], trait.confidence),
        steepHold: mix(style.steepHold[0], style.steepHold[1], trait.confidence),
        cap: TOUR.guestBase + TOUR.guestPerAbility * trait.ability,
        phase: rng.range(0, Math.PI * 2),
        wavelength: rng.range(turn.wavelength[0], turn.wavelength[1]) * 0.8 * mix(style.wavelength[0], style.wavelength[1], trait.ability),
        amplitude: rng.range(turn.amplitude[0], turn.amplitude[1]) * 0.62,
        bias: rng.range(-9, 9),
        blend: 0,
        lateral: 0,
        restSide: 0,
        halt: false,
        path: [],
        pathIndex: 0,
        pathSpeed: 0,
        pathEnd: 'rejoin',
        rejoinArc: 0,
        timer: 0,
        lagTimer: 0,
        lagGrowing: 0,
        lastLag: 0,
        personId: null,
        truth: null,
        lure: null,
        drifted: false,
        turnChecked: false,
        edgeSeen: 0,
        settled: false,
        hiking: false,
        allow: 0,
      });
      return {
        id: i,
        name,
        kind,
        outfit: outfits[i],
        ability: trait.ability,
        confidence: trait.confidence,
        follow: trait.follow,
        note: describe(trait, kind),
        beacon: false,
        status: 'with-group' as TourGuestStatus,
        trouble: null,
        lastSeen: null,
        incident: null,
        mood: 0.6,
        line: 'Booked on the tour',
      };
    });
  }

  // -------------------------------------------------------------------------
  // The plan: markers and the check on them
  // -------------------------------------------------------------------------

  checkEdit(): string | null {
    if (this.state.phase === 'debrief') return 'The tour is over';
    return null;
  }

  private loadPreset(id: string): void {
    const preset = this.def.presets.find((p) => p.id === id) as TourPreset;
    const t = this.t;
    const last = preset.points.length - 1;
    t.route = preset.points.map((p: RouteSeed, i) => ({
      id: this.markerId++,
      pos: { ...p.pos },
      regroup: !!p.regroup || i === last,
      name: p.name ?? '',
      fixed: i === 0 || i === last,
      reached: false,
    }));
    t.hazards = preset.hazards.map((h) => ({ id: this.markerId++, kind: h.kind, pos: { ...h.pos }, name: h.name }));
    t.stats.preset = preset.name;
    t.stats.edited = false;
    this.gates.clear();
    this.rename();
    this.refreshCheck();
  }

  applyPreset(id: string): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    if (this.state.phase !== 'briefing' && this.state.phase !== 'muster') return no('The group is already on the line. Move markers instead');
    const preset = this.def.presets.find((p) => p.id === id);
    if (!preset) return no('No such line');
    const before = this.t.stats.preset;
    this.loadPreset(preset.id);
    if (this.state.phase === 'muster') {
      this.t.route[0].reached = true;
      this.faceLine();
      // Changing the line with the group standing there is a call worth remembering.
      if (before !== preset.name) this.decide('reroute', `Changed the line at ${this.def.startName} from ${before} to ${preset.name}.`);
    }
    return OK;
  }

  private edited(line = true): void {
    if (line) this.t.stats.edited = true;
    this.rename();
    this.refreshCheck();
  }

  /**
   * Regroup points are named for the place they stand, each name used once, because the
   * group is told to wait "at" them. Plain waypoints are numbered along the line.
   */
  private rename(): void {
    const route = this.t.route;
    const named = (p: (typeof route)[number]): boolean => p.fixed || p.regroup;
    const taken = new Set<string>();
    for (const p of route) {
      if (named(p) && !/^Waypoint \d+$/.test(p.name) && !taken.has(p.name)) taken.add(p.name);
      else if (named(p)) p.name = '';
    }
    route.forEach((p, i) => {
      if (!named(p)) {
        p.name = `Waypoint ${i}`;
        return;
      }
      if (p.name) return;
      const base = placeName(p.pos);
      let name = base;
      for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
      taken.add(name);
      p.name = name;
    });
  }

  /** Add a point to the line, where it lengthens the line least. */
  addRoutePoint(pos: Vec, regroup: boolean): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkEdit();
    if (reason) return no(reason);
    if (!rideableSpot(pos)) return no('Route markers go on open snow: not on rock, in timber or off the map');
    const route = this.t.route;
    let at = 1;
    let best = Infinity;
    for (let i = 0; i < route.length - 1; i++) {
      const added = dist(route[i].pos, pos) + dist(pos, route[i + 1].pos) - dist(route[i].pos, route[i + 1].pos);
      if (added < best) {
        best = added;
        at = i + 1;
      }
    }
    route.splice(at, 0, { id: this.markerId++, pos: { ...pos }, regroup, name: '', fixed: false, reached: false });
    this.edited();
    return OK;
  }

  addHazard(kind: TourHazardKind, pos: Vec): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkEdit();
    if (reason) return no(reason);
    if (!inBounds(pos)) return no('Off the map');
    const words: Record<TourHazardKind, string> = { cliff: 'Cliff', rock: 'Rock', 'no-entry': 'No entry' };
    this.t.hazards.push({ id: this.markerId++, kind, pos: { ...pos }, name: `${words[kind]}: ${placeName(pos)}` });
    this.edited(false);
    return OK;
  }

  placeMarker(kind: TourMarkerKind, pos: Vec): Result {
    return kind === 'waypoint' || kind === 'regroup' ? this.addRoutePoint(pos, kind === 'regroup') : this.addHazard(kind, pos);
  }

  /** The marker nearest a spot, if one is within reach of it. */
  markerAt(pos: Vec, radius: number): { id: number; type: 'route' | 'hazard' } | null {
    let best: { id: number; type: 'route' | 'hazard'; d: number } | null = null;
    for (const p of this.t.route) {
      const d = dist(p.pos, pos);
      if (d <= radius && (!best || d < best.d)) best = { id: p.id, type: 'route', d };
    }
    for (const h of this.t.hazards) {
      const d = dist(h.pos, pos);
      if (d <= radius && (!best || d < best.d)) best = { id: h.id, type: 'hazard', d };
    }
    return best ? { id: best.id, type: best.type } : null;
  }

  checkMoveMarker(id: number): string | null {
    const reason = this.checkEdit();
    if (reason) return reason;
    const point = this.t.route.find((p) => p.id === id);
    if (point?.fixed) return `${point.name} is where the tour ${point === this.t.route[0] ? 'starts' : 'ends'}`;
    if (!point && !this.t.hazards.some((h) => h.id === id)) return 'No such marker';
    return null;
  }

  moveMarker(id: number, pos: Vec): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkMoveMarker(id);
    if (reason) return no(reason);
    const point = this.t.route.find((p) => p.id === id);
    if (point) {
      if (!rideableSpot(pos)) return no('Route markers go on open snow: not on rock, in timber or off the map');
      point.pos = { ...pos };
      point.name = '';
      point.reached = false;
      this.gates.delete(id);
    } else {
      const hazard = this.t.hazards.find((h) => h.id === id);
      if (!hazard) return no('No such marker');
      if (!inBounds(pos)) return no('Off the map');
      hazard.pos = { ...pos };
      hazard.name = `${hazard.name.split(':')[0]}: ${placeName(pos)}`;
    }
    this.edited(!!point);
    return OK;
  }

  removeMarker(id: number): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkMoveMarker(id);
    if (reason) return no(reason);
    const t = this.t;
    const onLine = t.route.some((p) => p.id === id);
    t.route = t.route.filter((p) => p.id !== id);
    t.hazards = t.hazards.filter((h) => h.id !== id);
    this.gates.delete(id);
    this.edited(onLine);
    return OK;
  }

  toggleRegroup(id: number): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkEdit();
    if (reason) return no(reason);
    const point = this.t.route.find((p) => p.id === id);
    if (!point) return no('Pick a route marker');
    if (point.fixed) return no(point === this.t.route[0] ? 'The group gathers here before you lead out' : 'The tour always gathers at the lodge');
    point.regroup = !point.regroup;
    this.edited();
    return OK;
  }

  private refreshCheck(): void {
    const s = this.state;
    const t = this.t;
    const def = this.def;
    if (t.bonus?.stage === 'descent' && t.bonus.route) {
      t.check = checkRoute({ points: t.route, zones: s.zones, debris: s.debris, start: LIFTS[t.bonus.route].top, end: def.end });
      this.checkAge = 0;
      return;
    }
    const gates = this.gateStates();
    t.access = gates.map((g) => ({ id: g.id, name: g.name[0].toUpperCase() + g.name.slice(1), open: g.open, note: g.open ? `Open. Beyond it is ${ZONES[g.zone].name}: no control work, no patrol sweep.` : `Closed: ${g.why}.` }));
    t.check = checkRoute({ points: t.route, zones: s.zones, debris: s.debris, exitZones: this.slideDone ? def.slab.exitZones : undefined, start: def.start, end: def.end, backcountry: def.backcountry, gates, timberline: this.timberlineRouteBar() });
    const line = t.route.map((p) => p.pos);
    t.guideNotes = def.features
      .filter((f) => !def.notesByLine || line.length < 2 || closestPointOnPolyline(f.lure ?? f.pos, line).distance < TOUR.noteRange)
      .map((f) => ({ id: f.id, kind: f.kind, text: f.note, covered: featureCovered(f, t.hazards) }));
    this.checkAge = 0;
  }

  /** The ways out of bounds, as they stand now: the morning's posting, and whether the sector in front of each is open. */
  private gateStates(): GateState[] {
    const s = this.state;
    const posted = this.scenario.access ?? { ropeGate: true, upperEntry: true };
    return this.def.gates.map((g) => {
      const up = posted[g.posted];
      const need: ZoneStatus = g.needs ? s.zones[g.needs].status : 'open';
      const why = !up ? 'posted closed today' : g.needs ? `shut while ${ZONES[g.needs].name} is ${STATUS_WORDS[need]}` : 'closed';
      return { id: g.id, name: g.name, zone: g.zone, pos: g.pos, radius: g.radius, open: up && need === 'open', why };
    });
  }

  private decide(kind: TourState['stats']['decisions'][number]['kind'], text: string): void {
    const s = this.state;
    this.t.stats.decisions.push({ kind, text, at: s.phase === 'briefing' || s.phase === 'muster' ? -1 : this.t.clock });
    this.log('tour', text);
  }

  // -------------------------------------------------------------------------
  // Control work before the group drops in
  // -------------------------------------------------------------------------

  private bonusLiftIssue(id: LiftId): string | null {
    const s = this.state;
    return liftTerrainIssue(id, s.zones, this.bonusTerrain, s.debris) ?? this.bonusWeatherHold(id);
  }

  private bonusWeatherHold(id: LiftId): string | null {
    if (id === 'summit-express') return null;
    const wx = this.state.weather;
    return wx.windKmh >= 43 || wx.visibility < 0.44 ? 'Surface lift on wind and visibility hold' : null;
  }

  private startBonusTransfer(id: LiftId): void {
    const s = this.state;
    const t = this.t;
    const bonus = t.bonus!;
    const lift = LIFTS[id];
    const waypoint: Waypoint = { pos: { ...lift.base }, label: `${lift.name} loading`, landmarkId: null };
    this.transfer = { id, boarding: false, departed: false, leadArrived: false, arrived: new Set(), recovering: false, shuttle: null, dogArrived: false, returners: new Map(), waypoint };
    bonus.stage = 'transfer';
    bonus.liftId = id;
    bonus.gathered = 0;
    bonus.note = `Lead the group to ${lift.name}. Assemble everyone before boarding.`;
    t.order = 'follow';
    t.pace = 'normal';
    t.hold = null;
    t.nav = null;
    t.crest = false;
    t.warnings = [];
    t.alert = null;
    s.player.mode = 'foot';
    s.player.hike = null;
    this.dismount();
    s.player.moving = false;
    s.player.moveTarget = null;
    s.waypoint = waypoint;
    t.guests.forEach((g, i) => {
      g.status = 'with-group';
      g.trouble = null;
      g.line = `Following to ${lift.name}`;
      this.riders[i].mode = 'escort';
    });
    this.refreshCounts();
    this.stepLifts(0);
    this.syncBonusWaypoint(this.transfer);
  }

  private endBonusTransfer(): void {
    if (!this.transfer) return;
    for (const guest of this.t.guests) this.liftNetwork.cancel(`tour:${guest.id}`);
    this.liftNetwork.cancel('lead');
    this.transfer = null;
    this.state.moxie.aboard = false;
    this.state.moxie.shuttle = false;
    this.state.waypoint = null;
  }

  private transferSpot(origin: Vec, facing: Vec, i: number, close: boolean): Vec {
    const side = { x: -facing.y, y: facing.x };
    const slot = musterSpot(i, this.t.guests.length);
    const back = close ? 20 + slot.row * 9 : 26 + slot.row * 18;
    for (const [b, w] of [[back, slot.side], [back, -slot.side], [back * 0.6, slot.side], [back * 0.5, 0]]) {
      const p = add(sub(origin, scale(facing, b)), scale(side, w));
      if (walkable(p) && this.bonusGroundOpen(p) && !nearestObstacle(p, 8)) return p;
    }
    return origin;
  }

  private queueSpot(id: LiftId, guest: number): Vec {
    const lift = LIFTS[id];
    return this.transferSpot(lift.base, normalize(sub(lift.path[1], lift.base)), guest % lift.capacity, true);
  }

  private walkTransferGuest(gs: GuestState, target: Vec, speed: number, dt: number): void {
    const gap = dist(gs.pos, target);
    gs.lean = 0;
    gs.carve = 0;
    if (gap < TRANSFER_ARRIVAL) {
      gs.state = 'waiting';
      gs.hiking = false;
      return;
    }
    const aim = wayAround(gs.pos, target);
    const facing = normalize(sub(aim, gs.pos));
    const next = moveThrough(gs.pos, add(gs.pos, scale(facing, Math.min(gap, speed * dt))), OBSTACLE.rider, false).pos;
    if (this.bonusGroundOpen(next)) gs.pos = next;
    gs.facing = turnToward(gs.facing, facing, CARVE.turnRate * dt);
    gs.state = 'skiing';
    gs.hiking = true;
  }

  private dispatchShuttle(tr: GuidedTransfer): void {
    const m = this.state.moxie;
    const lift = LIFTS[tr.id];
    const service = dogShuttleRoute(tr.id);
    tr.shuttle = { pos: { ...m.pos }, facing: { ...m.facing }, path: [...service, lift.top], pathIndex: 0 };
    m.aboard = true;
    m.shuttle = true;
    m.cue = 'Secured in the patrol tracked shuttle';
    this.say('Dispatch', `Moxie is secured in the patrol tracked shuttle. She will meet you at ${tr.id === 'summit-express' ? 'Summit Station' : BONUS_ROUTES[tr.id].name}.`, 'info');
  }

  protected override liftRiderReady(id: LiftId, rider: LiftRider): boolean {
    if (rider === 'lead') return super.liftRiderReady(id, rider);
    if (!rider.startsWith('tour:') || this.transfer?.id !== id) return false;
    // Keep cancellation meaningful until the Lead's first chair/grip departs.
    if (!this.transfer.departed && !super.liftRiderReady(id, 'lead')) return false;
    const guest = this.state.guests[Number(rider.slice(5))];
    // A guest has also arrived if settled at their assigned spot on the outside of a wide queue.
    return !!guest && (dist(guest.pos, LIFTS[id].base) < 38 || dist(guest.pos, this.queueSpot(id, guest.id)) < TRANSFER_ARRIVAL);
  }

  protected override onLiftEvent(event: LiftEvent): void {
    super.onLiftEvent(event);
    const tr = this.transfer;
    if (tr?.id !== event.liftId) return;
    const lift = LIFTS[tr.id];
    if (event.cue === 'queue-cleared' && tr.boarding) {
      tr.recovering = true;
      return;
    }
    if (event.cue === 'boarded') tr.departed = true;
    if (event.cue === 'unloaded' && dist(event.pos, lift.base) < BOARD_RANGE) tr.recovering = true;
    if (event.rider === 'lead') {
      if (event.cue === 'unloaded') tr.leadArrived = !tr.recovering;
      return;
    }
    if (!event.rider.startsWith('tour:')) return;
    const i = Number(event.rider.slice(5));
    const gs = this.state.guests[i];
    const guest = this.t.guests[i];
    if (!gs || !guest) return;
    if (event.cue === 'boarded' || event.cue === 'unloaded') {
      gs.pos = { ...event.pos };
      gs.state = event.cue === 'boarded' ? 'lift' : 'waiting';
      gs.hiking = false;
      guest.line = event.cue === 'boarded' ? `Aboard ${lift.name}` : `Off ${lift.name}, regrouping`;
      if (event.cue === 'unloaded' && !tr.recovering) tr.arrived.add(i);
    }
  }

  private stepBonusTransfer(dt: number): void {
    const s = this.state;
    const t = this.t;
    const tr = this.transfer!;
    const bonus = t.bonus!;
    const lift = LIFTS[tr.id];
    const uphill = normalize(sub(lift.path[1], lift.base));
    this.syncBonusWaypoint(tr);
    if (!tr.boarding && !tr.leadArrived && !tr.recovering) {
      const before = s.player.pos;
      this.movePlayer(t.pace === 'slow' ? dt * 0.62 : dt);
      if (this.bonusGroundOpen(before) && !this.bonusGroundOpen(s.player.pos)) {
        s.player.pos = before;
        s.player.moveTarget = null;
        s.player.moving = false;
      }
    }
    const atBase = dist(s.player.pos, lift.base) < BOARD_RANGE;
    const isHolding = t.order === 'hold' && t.hold !== null;
    const nearStation = atBase && (!isHolding || dist(t.hold!.pos, lift.base) < BOARD_RANGE);
    for (const gs of s.guests) {
      const tx = this.liftNetwork.locate(`tour:${gs.id}`);
      if (tx?.passenger) continue;
      const landed = tr.arrived.has(gs.id);
      if (landed && tr.recovering) continue;
      const target = landed ? this.transferSpot(lift.top, { x: 0, y: 1 }, gs.id, true)
        : tx && !tr.recovering ? this.queueSpot(tr.id, gs.id)
          : nearStation || tr.recovering ? this.transferSpot(lift.base, uphill, gs.id, true)
            : this.transferSpot(isHolding ? t.hold!.pos : s.player.pos, s.player.facing, gs.id, false);
      this.walkTransferGuest(gs, target, 56 + t.guests[gs.id].ability * 16, dt);
      if (!landed) t.guests[gs.id].line = tx ? `Queued for ${lift.name}` : nearStation ? 'Gathering in the loading area' : 'Following the Lead';
    }
    this.stepLifts(dt);
    for (const { rider, slot, elapsed } of s.lifts[tr.id].passengers) {
      if (!rider.startsWith('tour:')) continue;
      const gs = s.guests[Number(rider.slice(5))];
      const pos = liftPosition(lift, elapsed, slot);
      if (dist(pos, gs.pos) > 0.01) gs.facing = normalize(sub(pos, gs.pos));
      gs.pos = pos;
    }
    if (tr.departed && !tr.shuttle && !tr.dogArrived && !tr.recovering) this.dispatchShuttle(tr);
    if (tr.recovering && (tr.arrived.size || tr.leadArrived || tr.dogArrived)) this.stepTransferRecovery(tr, dt);
    if (tr.shuttle) {
      const m = s.moxie;
      if (tr.recovering && tr.arrived.size === 0 && tr.shuttle.path.at(-1) !== lift.base) {
        tr.shuttle.path = [...tr.shuttle.path.slice(0, tr.shuttle.pathIndex).reverse(), lift.base];
        tr.shuttle.pathIndex = 0;
      }
      const done = followPath(tr.shuttle, DOG_SHUTTLE_SPEED, dt);
      m.pos = { ...tr.shuttle.pos };
      m.facing = { ...tr.shuttle.facing };
      if (done) {
        tr.shuttle = null;
        m.aboard = false;
        m.shuttle = false;
        m.cue = tr.recovering ? 'Back at the loading area' : 'Waiting at the regroup';
        tr.dogArrived = !tr.recovering;
      }
    } else if (!tr.dogArrived && !tr.boarding) this.stepSweep(dt);
    if (t.hold) t.hold.gathered = s.guests.filter((g) => dist(g.pos, t.hold!.pos) < 80).length;
    if (tr.recovering && !s.lifts[tr.id].passengers.length && !tr.shuttle && tr.arrived.size === 0 && !tr.leadArrived) {
      tr.recovering = false;
      tr.boarding = false;
      tr.departed = false;
      tr.dogArrived = false;
      bonus.note = `${lift.name} service stopped. Wait for reopening or return to ${tr.id === 'summit-express' ? 'Base Lodge' : 'Summit Station'}.`;
      this.say('Dispatch', bonus.note, 'warn');
      this.syncBonusWaypoint(tr);
    }
    bonus.gathered = tr.boarding
      ? [...tr.arrived].filter((i) => s.guests[i].state === 'waiting').length
      : nearStation ? s.guests.filter((g) => dist(g.pos, lift.base) < BOARD_RANGE).length : 0;
    if (!tr.leadArrived || bonus.gathered !== bonus.total || !tr.dogArrived || tr.recovering) return;
    bonus.stage = tr.id === 'summit-express' ? 'summit' : 'tow-top';
    bonus.note = `All ${bonus.total} guests accounted for. Moxie is back with the group.`;
    s.waypoint = null;
    this.say('Lead', bonus.note, 'good');
    if (bonus.stage === 'summit') {
      const report = this.bonusOptions().filter((o) => o.id !== 'summit-express')
        .map((o) => `${LIFTS[o.id].name}: ${o.reason ?? 'available'}`).join(' · ');
      this.say('Dispatch', report, 'info');
    }
    this.emit({ kind: 'tour', cue: 'gathered' });
  }

  /** Clear both terminals if the lift stops while the party is split across them. */
  private stepTransferRecovery(tr: GuidedTransfer, dt: number): void {
    const s = this.state;
    const path = (): Vec[] => [...dogShuttleRoute(tr.id).reverse(), LIFTS[tr.id].base];
    const riders: LiftRider[] = [...tr.arrived].map((id) => `tour:${id}` as const);
    if (tr.leadArrived) riders.push('lead');
    let dispatched = false;
    for (const rider of riders) {
      const actor = rider === 'lead' ? s.player : s.guests[Number(rider.slice(5))];
      let mover = tr.returners.get(rider);
      if (!mover) {
        mover = { pos: actor.pos, facing: actor.facing, path: path(), pathIndex: 0 };
        tr.returners.set(rider, mover);
        dispatched = true;
      }
      const done = followPath(mover, 220, dt);
      actor.pos = { ...mover.pos };
      actor.facing = { ...mover.facing };
      if (done) {
        tr.returners.delete(rider);
        if (rider === 'lead') tr.leadArrived = false;
        else tr.arrived.delete(Number(rider.slice(5)));
      }
    }
    if (tr.dogArrived) {
      const m = s.moxie;
      tr.dogArrived = false;
      m.aboard = m.shuttle = true;
      m.cue = 'Returning in the patrol tracked shuttle';
      tr.shuttle = { pos: m.pos, facing: m.facing, path: path(), pathIndex: 0 };
      dispatched = true;
    }
    if (dispatched) this.say('Dispatch', 'Lift service stopped. The patrol shuttle is bringing riders from the upper terminal back to the group.', 'warn');
  }

  protected override liftPermission(id: LiftId): LiftPermission | null {
    const stage = this.t.bonus?.stage;
    if (stage !== 'offered' && stage !== 'transfer' && stage !== 'summit' && stage !== 'tow-top' && stage !== 'descent') {
      return { status: 'closed', reason: 'Guided group lift service is not called' };
    }
    const wind = this.bonusWeatherHold(id);
    if (wind) return { status: 'suspended', reason: wind, returnToBase: true };
    const issue = this.bonusLiftIssue(id);
    return issue ? { status: 'closed', reason: issue, returnToBase: true } : null;
  }

  bonusOptions(): { id: LiftId; name: string; description: string; reason: string | null }[] {
    const s = this.state;
    return LIFT_IDS.map((id) => {
      const terrain = this.bonusLiftIssue(id);
      if (terrain) return { id, ...BONUS_ROUTES[id], reason: terrain };
      const op = s.lifts[id];
      if (id !== 'summit-express' && op.status === 'closing') return { id, ...BONUS_ROUTES[id], reason: op.reason || 'Lift is finishing its recovery cycle' };
      const check = checkRoute({ points: bonusLine(id), zones: s.zones, debris: s.debris, start: LIFTS[id].top, end: this.def.end });
      return { id, ...BONUS_ROUTES[id], reason: check.ok ? null : check.issues[0]?.text ?? 'No authorized line to Base Lodge' };
    });
  }

  bonusTarget(): Vec | null {
    const bonus = this.t.bonus;
    if (bonus?.stage !== 'transfer' || !bonus.liftId || this.transfer?.boarding) return null;
    if (this.bonusLiftIssue(bonus.liftId)) return bonus.liftId === 'summit-express' ? this.def.end : LIFTS['summit-express'].top;
    return LIFTS[bonus.liftId].base;
  }

  private syncBonusWaypoint(tr: GuidedTransfer): void {
    const s = this.state;
    const target = this.bonusTarget();
    const previous = tr.waypoint;
    if (previous && target && dist(previous.pos, target) < 1) return;
    if (!previous && !target) return;
    // Drop an old guided movement order before the Lead can walk farther toward a closed terminal.
    if (previous && s.player.moveTarget && dist(s.player.moveTarget, previous.pos) < 1) {
      this.setMoveTarget(null);
    }
    // A manually placed map pin takes precedence, including a deliberate clear.
    if (s.waypoint !== previous) return;
    const lift = LIFTS[tr.id];
    const label = target === lift.base ? `${lift.name} loading` : tr.id === 'summit-express' ? 'Base Lodge' : 'Summit Station';
    s.waypoint = tr.waypoint = target ? { pos: { ...target }, label, landmarkId: null } : null;
  }

  acceptBonus(): Result {
    const s = this.state;
    const bonus = this.t.bonus;
    if (s.phase !== 'debrief' || bonus?.stage !== 'offered') return no('No bonus run available');
    const reason = this.bonusOptions()[0].reason;
    if (reason) return no(reason);
    this.transition('tour');
    s.liftRunning = true;
    this.t.clock = 0;
    this.bonusReturnOnly = false;
    this.startBonusTransfer('summit-express');
    this.say('Lead', 'One more run. Everyone follow me to Summit Express.', 'good');
    return OK;
  }

  declineBonus(): Result {
    const bonus = this.t.bonus;
    if (this.state.phase !== 'debrief' || bonus?.stage !== 'offered') return no('No bonus invitation to decline');
    bonus.stage = 'declined';
    bonus.note = 'Original tour complete. The group is staying at Base Lodge.';
    this.stepLifts(0);
    return OK;
  }

  chooseBonusRoute(id: LiftId): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const bonus = this.t.bonus;
    if (bonus?.stage !== 'summit' || bonus.gathered !== bonus.total) return no('Regroup with everyone at Summit Station first');
    const choice = this.bonusOptions().find((route) => route.id === id);
    if (!choice || choice.reason) return no(choice?.reason ?? 'No such bonus route');
    bonus.route = id;
    if (id === 'summit-express') this.startBonusDescent(id);
    else {
      this.startBonusTransfer(id);
      this.say('Lead', `Follow me to ${LIFTS[id].name}. We will regroup at the upper terminal.`, 'info');
    }
    return OK;
  }

  checkLeadBonusOut(): string | null {
    const bonus = this.t.bonus;
    if (bonus?.stage !== 'tow-top' || !bonus.route || bonus.gathered !== bonus.total) return 'Regroup with everyone before dropping in';
    // At the upper terminal, a rope-tow wind hold does not close an otherwise open ski-out.
    return liftTerrainIssue(bonus.route, this.state.zones, this.bonusTerrain, this.state.debris);
  }

  leadBonusOut(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkLeadBonusOut();
    if (reason) return no(reason);
    this.startBonusDescent(this.t.bonus!.route!);
    return OK;
  }

  checkCancelBonus(): string | null {
    const bonus = this.t.bonus;
    if (!bonus || this.liftNetwork.locate('lead')) return 'Wait until everyone is off the lift';
    const s = this.state;
    if (bonus.stage === 'summit') {
      return bonus.gathered !== bonus.total ? 'Regroup with everyone at Summit Station first' : this.bonusOptions()[0].reason;
    }
    if (bonus.stage !== 'transfer' || !this.transfer || this.transfer.boarding) return 'Use the marked descent to return to Base Lodge';
    if (bonus.liftId !== 'summit-express') {
      const summit = LIFTS['summit-express'].top;
      if (dist(s.player.pos, summit) > BOARD_RANGE || s.guests.some((g) => dist(g.pos, summit) > BOARD_RANGE + 45)) return 'Regroup with everyone at Summit Station first';
      return this.bonusOptions()[0].reason;
    }
    if (dist(s.player.pos, this.def.end) > TOUR.lodgeRange || s.guests.some((g) => g.state === 'lift' || dist(g.pos, this.def.end) > TOUR.lodgeRange * 1.25)) {
      return 'Return to the Base Lodge plaza with the group before finishing';
    }
    return null;
  }

  cancelBonus(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkCancelBonus();
    if (reason) return no(reason);
    const s = this.state;
    const bonus = this.t.bonus!;
    if (bonus.stage === 'summit' || bonus.liftId !== 'summit-express') {
      this.bonusReturnOnly = true;
      bonus.route = 'summit-express';
      this.startBonusDescent('summit-express');
      return OK;
    }
    this.endBonusTransfer();
    for (const [i, guest] of this.t.guests.entries()) {
      guest.status = 'at-lodge';
      guest.line = 'At Base Lodge';
      this.riders[i].mode = 'lodge';
    }
    bonus.stage = 'returned';
    bonus.note = 'Bonus cancelled. Everyone is back at Base Lodge.';
    s.liftRunning = false;
    this.refreshCounts();
    this.transition('debrief');
    this.stepLifts(0);
    return OK;
  }

  private startBonusDescent(id: LiftId): void {
    const s = this.state;
    const t = this.t;
    const p = s.player;
    const bonus = t.bonus!;
    const route = bonusLine(id);
    this.endBonusTransfer();
    bonus.stage = 'descent';
    bonus.liftId = null;
    bonus.note = `${BONUS_ROUTES[id].name}: lead everyone to Base Lodge.`;
    t.route = route;
    // The resort's marked bonus routes include signs for the known hazards beside that run.
    // An original plan may have bypassed this sector entirely; its unrelated markers are not a briefing for this line.
    const marked = route.map((p) => p.pos);
    for (const feature of this.def.features) {
      if (featureCovered(feature, t.hazards)) continue;
      const range = feature.lure ? TOUR.lureRange + 50 : TOUR.rockRange + 70;
      if (closestPointOnPolyline(feature.lure ?? feature.pos, marked).distance > range) continue;
      t.hazards.push({ id: this.markerId++, kind: feature.kind, pos: { ...feature.pos }, name: `Patrol marker: ${feature.name}` });
    }
    t.stage = 'descent';
    t.order = 'follow';
    t.pace = 'normal';
    t.hold = null;
    t.nav = null;
    t.offRoute = false;
    t.committed = false;
    t.crest = false;
    t.warnings = [];
    t.alert = null;
    this.gateId = null;
    this.gates.clear();
    this.usedGates.clear();
    this.visited.clear();
    this.entered = null;
    this.gatheredAt = null;
    this.laneArc = null;
    this.laneDist = Infinity;
    this.tookTurn = false;
    this.pushed = false;
    this.strungFor = 0;
    this.offRouteFor = 0;
    this.crestFrom = null;
    this.wrapTimer = -1;
    p.mode = 'ski';
    p.facing = normalize(sub(route[1].pos, p.pos));
    p.moveTarget = null;
    this.mount();
    this.trail = [];
    this.arcs = [];
    const back = 240;
    for (let d = back; d > 0; d -= TOUR.trailStep) this.pushTrail(sub(p.pos, scale(p.facing, d)));
    this.pushTrail(p.pos);
    const along = (i: number): number => closestPointOnPolyline(s.guests[i].pos, this.trail).along;
    const ids = s.guests.map((g) => g.id).sort((a, b) => along(b) - along(a) || a - b);
    ids.forEach((i, k) => {
      const r = this.riders[i];
      const gs = s.guests[i];
      const arc = Math.max(0, Math.min(along(i), back - 24 - k * 15));
      const at = this.trailAt(arc);
      const offset = sub(gs.pos, at.point);
      Object.assign(r, { mode: 'trail', arc, speed: 0, hiking: false, halt: false, settled: false, allow: 0, blend: 0, lateral: offset.x * -at.tangent.y + offset.y * at.tangent.x });
      gs.state = 'waiting';
      t.guests[i].line = 'With the group on the bonus run';
    });
    this.refreshCheck();
    s.waypoint = null;
    this.log('tour', `The group led out on ${BONUS_ROUTES[id].name}.`);
    this.say('Dispatch', 'Group accounted for. Moxie has the sweep again. See you at Base Lodge.', 'good');
    this.emit({ kind: 'tour', cue: 'lead-out' });
  }

  protected override transitions(): Record<Phase, readonly Phase[]> {
    return TOUR_TRANSITIONS;
  }

  /** Control work can go on until the Lead leads out: the group can be held at the summit for it. */
  protected override controlWindow(): boolean {
    return this.state.phase === 'briefing' || this.state.phase === 'muster';
  }

  private controlOver(): string | null {
    return this.controlWindow() ? null : 'Control work is finished before the group drops in';
  }

  override checkHeadOut(): string | null {
    return `Meet the group at ${this.def.startName} instead`;
  }

  override checkCannon(zoneId: ZoneId): string | null {
    const over = this.controlOver();
    if (over) return over;
    if (ZONES[zoneId].kind === 'managed' && this.def.offTour.includes(zoneId as ManagedZoneId)) return `${ZONES[zoneId].name} is not on today's tour`;
    if (ZONES[zoneId].kind === 'boundary' && this.def.backcountry.includes(zoneId)) return `${ZONES[zoneId].name} is outside the resort: the cannon is not fired out there, and nothing else controls it`;
    return super.checkCannon(zoneId);
  }

  override checkCharge(): string | null {
    return 'Patrol Charges stay in the hut on a guided tour';
  }

  override checkSendTomas(zoneId: ZoneId): string | null {
    const over = this.controlOver();
    if (over) return 'Tomas stays on call for the group once you lead out';
    return super.checkSendTomas(zoneId);
  }

  override checkClose(zoneId: ZoneId): string | null {
    const over = this.controlOver();
    if (over) return 'Terrain is set before the group drops in';
    return super.checkClose(zoneId);
  }

  override checkReopen(zoneId: ZoneId): string | null {
    const base = super.checkReopen(zoneId);
    if (base) return base;
    if (!this.controlWindow()) return 'Terrain is set before the group drops in';
    if (this.def.offTour.includes(zoneId as ManagedZoneId)) return `${ZONES[zoneId].name} stays closed: it is not on today's tour`;
    if (this.state.zones[zoneId].status === 'closed') return 'Needs a recheck before it can open to guests';
    return null;
  }

  override checkDrone(zoneId: ZoneId | null): string | null {
    if (this.state.phase !== 'briefing') return 'The drone stays on its pad while guests are on the hill';
    return super.checkDrone(zoneId);
  }

  override checkCallHelicopter(): string | null {
    return 'Not on a tour: Tomas takes patients down by sled';
  }

  override checkMoxieSearch(target: Vec | null): string | null {
    const phase = this.state.phase;
    if (phase === 'briefing') return 'Moxie works once the group is on the hill';
    if (phase === 'muster' || phase === 'tour') return 'Moxie is sweeping behind the group';
    return super.checkMoxieSearch(target);
  }

  override checkReport(): string | null {
    return 'Nothing to report on a tour';
  }

  // -------------------------------------------------------------------------
  // The top
  // -------------------------------------------------------------------------

  checkMeetGroup(): string | null {
    const s = this.state;
    if (s.phase !== 'briefing') return 'The group is already with you';
    if (!this.t.check.connected) return 'The marked line has a break in it. Fix it first';
    return null;
  }

  /** End the plan: ride up and meet the guests at the top of the lift. */
  meetGroup(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkMeetGroup();
    if (reason) return no(reason);
    const s = this.state;
    const t = this.t;
    if (s.briefing.catDecision === null) this.decideSnowcat(false);
    this.log('tour', `Planned line: ${t.stats.preset}${t.stats.edited ? ', adjusted' : ''}. ${metresText(t.check.length)}, ${t.route.filter((p) => p.regroup && !p.fixed).length} regroup points, ${t.hazards.length} hazard marker${t.hazards.length === 1 ? '' : 's'}.`);
    this.transition('muster');
    t.stage = 'muster';
    const control = s.zones[this.def.controlZone];
    this.musterWork = { work: control.mitigations.length + s.facts.rechecks.filter((r) => r.zoneId === this.def.controlZone).length, status: control.status };

    const def = this.def;
    s.player.pos = { ...def.start };
    s.player.mode = 'ski';
    this.mount();
    s.player.moveTarget = null;
    s.player.moving = false;
    s.waypoint = null;
    t.route[0].reached = true;

    // Stronger riders stand nearer the front, so the slowest is the one Moxie has her eye on.
    this.places = t.guests.map((g) => g.id).sort((a, b) => this.riders[b].topSpeed - this.riders[a].topSpeed);
    this.formUp(normalize(def.musterFacing));
    this.faceLine(false);

    this.emit({ kind: 'tour', cue: 'muster' });
    this.say('Dispatch', `${def.musterArrive}: ${t.guests.length} guests. ${def.musterCall}`, 'info');
    this.say('Tomas', def.tomasMuster, 'info');
    for (const zone of def.backcountry) this.ropeLook(zone);
    return OK;
  }

  /** Where each guest and Moxie stand behind a Lead facing `facing` at the start. */
  private musterSpots(facing: Vec): { guests: Vec[]; moxie: Vec } {
    const t = this.t;
    const start = this.def.start;
    const side = { x: -facing.y, y: facing.x };
    const guests = t.guests.map((_, i) => {
      const spot = musterSpot(this.places.indexOf(i), t.guests.length);
      return add(sub(start, scale(facing, MUSTER.first + spot.row * MUSTER.row)), scale(side, spot.side * MUSTER.spread));
    });
    return { guests, moxie: sub(start, scale(facing, MUSTER.first + musterRows(t.guests.length) * MUSTER.row + 6)) };
  }

  /** The group lined up behind the Lead, who faces the way the line leaves. */
  private formUp(facing: Vec): void {
    const s = this.state;
    const t = this.t;
    const spots = this.musterSpots(facing);
    this.musterDir = facing;
    s.player.facing = { ...facing };
    t.guests.forEach((g, i) => {
      const r = this.riders[i];
      r.restSide = musterSpot(this.places.indexOf(i), t.guests.length).side;
      r.mode = 'trail';
      r.lateral = r.restSide * MUSTER.spread;
      const gs = s.guests[i];
      gs.pos = spots.guests[i];
      gs.facing = { ...facing };
      gs.state = 'waiting';
      g.line = `At ${this.def.startName}`;
    });
    s.moxie.pos = spots.moxie;
    s.moxie.facing = { ...facing };
    s.moxie.state = 'heel';
    s.moxie.cue = 'Sitting behind the last guest';
  }

  /**
   * A new line chosen at the top may leave the other way. The group turns to face it, so nobody has to
   * ride back through the people standing behind them. Only where there is snow to stand on that side.
   */
  private faceLine(say = true): void {
    const next = this.t.route[1];
    if (!next || dist(next.pos, this.def.start) < 1) return;
    const leg = normalize(sub(next.pos, this.def.start));
    // Only when the line leaves straight back through the group: a line that sets off across the slope is ridden round to.
    if (leg.x * this.musterDir.x + leg.y * this.musterDir.y > -TOUR.aboutFace) return;
    const facing = scale(this.musterDir, -1);
    const spots = this.musterSpots(facing);
    if (![...spots.guests, spots.moxie].every((p) => rideableSpot(p))) return;
    this.formUp(facing);
    if (say) this.toast('The group turns to face the new line', 'info');
  }

  /**
   * What Tomas can see of out-of-bounds terrain from the rope: the surface, and nothing under it. It is one
   * look, it goes on the sector's record, and it never says the slope is safe.
   */
  private ropeLook(zone: ZoneId): void {
    const s = this.state;
    if (this.slideDone) return;
    const truth = this.scenario.zones[zone].truth;
    const seen = describeSurface(truth.load, truth.weakLayer);
    s.zones[zone].observations.unshift({ source: 'field', text: `Tomas, along the rope at first light: ${seen}. A look at the surface only.`, takenAt: s.clock.shift, stale: false });
    this.say('Tomas', `I rode the rope line above ${ZONES[zone].name} at first light: ${seen}. That is the surface, seen from outside. Nobody has tested it and nobody will. Your call.`, truth.load >= 0.6 || truth.weakLayer >= 0.65 ? 'warn' : 'info');
  }

  checkBeacons(): string | null {
    if (this.state.phase !== 'muster') return this.state.phase === 'briefing' ? 'Meet the group first' : `Already checked at ${this.def.startShort}`;
    if (this.t.beaconsChecked) return 'Every guest already has a working beacon';
    return null;
  }

  confirmBeacons(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkBeacons();
    if (reason) return no(reason);
    const t = this.t;
    for (const g of t.guests) g.beacon = true;
    t.beaconsChecked = true;
    this.emit({ kind: 'tour', cue: 'beacons' });
    this.log('tour', `Beacon check at ${this.def.startName}: ${t.guests.length} of ${t.guests.length} guests carrying one.`);
    this.toast(`Beacon check: ${t.guests.length} of ${t.guests.length} carrying`, 'good');
    return OK;
  }

  checkLeadOut(): string | null {
    const s = this.state;
    const t = this.t;
    if (s.phase === 'briefing') return `Meet the group at ${this.def.startName} first`;
    if (s.phase !== 'muster') return 'Already on the line';
    if (!t.beaconsChecked) return 'Check every guest has a beacon first';
    if (!t.check.connected) return 'The marked line has a break in it';
    if (!t.check.ok) return `${t.check.issues[0].text}. Reroute, or hold here until it opens`;
    return null;
  }

  leadOut(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkLeadOut();
    if (reason) return no(reason);
    const s = this.state;
    const t = this.t;
    const def = this.def;
    const control = s.zones[def.controlZone];
    const cannon = control.mitigations.find((m) => m.tool === 'ridge-cannon');
    t.stats.plan = {
      length: t.check.length,
      regroupPoints: t.route.filter((p) => p.regroup && !p.fixed).map((p) => p.name),
      notesMarked: t.guideNotes.filter((n) => n.covered).length,
      notesTotal: t.guideNotes.length,
      zones: [...t.check.zones],
      backcountry: [...t.check.backcountry],
      entries: [...t.check.entries],
      controlZone: def.controlZone,
      controlOpen: control.status === 'open',
      control: cannon ? (cannon.released ? 'cannon-release' : 'cannon-no-result') : s.facts.rechecks.some((r) => r.zoneId === def.controlZone) ? 'recheck' : 'none',
    };
    if (def.canCancel) {
      this.noteHold();
      const out = t.check.backcountry.map((id) => ZONES[id].name);
      this.decide('proceed', out.length > 0 ? `Proceeded: led the group out on ${t.stats.preset}, into ${out.join(' and ')} by the ${t.check.entries.join(' and ')}.` : `Proceeded on ${t.stats.preset}, a line that stays inside the resort.`);
    }

    // The line of people waiting behind the Lead becomes the first stretch of track.
    const facing = this.musterDir;
    const rows = musterRows(t.guests.length);
    const back = MUSTER.first + rows * MUSTER.row + 30;
    this.trail = [];
    this.arcs = [];
    for (let d = back; d > 0; d -= TOUR.trailStep) this.pushTrail(sub(s.player.pos, scale(facing, d)));
    this.pushTrail(s.player.pos);
    t.guests.forEach((_, i) => {
      this.riders[i].arc = back - (MUSTER.first + musterSpot(this.places.indexOf(i), t.guests.length).row * MUSTER.row);
    });

    this.transition('tour');
    t.stage = 'descent';
    t.order = 'follow';
    t.hold = null;
    this.emit({ kind: 'tour', cue: 'lead-out' });
    this.log('tour', `Led out from ${def.startName} with ${t.guests.length} guests. Moxie sweeping.`);
    this.say('Dispatch', 'Copy, tour is leading out. Moxie has the back of the group.', 'info');
    return OK;
  }

  /** Control work done with the group standing at the top is a decision to hold, and goes on the record as one. */
  private noteHold(): void {
    const def = this.def;
    const control = this.state.zones[def.controlZone];
    if (this.musterWork === null || this.t.stats.decisions.some((d) => d.kind === 'hold')) return;
    const work = control.mitigations.length + this.state.facts.rechecks.filter((r) => r.zoneId === def.controlZone).length;
    if (work === this.musterWork.work && control.status === this.musterWork.status) return;
    this.decide('hold', `Held the group at ${def.startName} for control work on ${ZONES[def.controlZone].name}. It is now ${STATUS_WORDS[control.status]}.`);
  }

  // -------------------------------------------------------------------------
  // Hold / Regroup and Follow Me
  // -------------------------------------------------------------------------

  private withGroup(): number[] {
    const ids: number[] = [];
    this.t.guests.forEach((g, i) => {
      if (g.status === 'with-group' && this.riders[i].mode !== 'lodge') ids.push(i);
    });
    return ids;
  }

  /** Guests on the Lead's track, front first. */
  private line(): number[] {
    return this.withGroup()
      .filter((i) => this.riders[i].mode === 'trail')
      .sort((a, b) => this.riders[b].arc - this.riders[a].arc);
  }

  private get leadArc(): number {
    const n = this.trail.length;
    if (n === 0) return 0;
    return this.arcs[n - 1] + dist(this.trail[n - 1], this.state.player.pos);
  }

  /** Where Hold / Regroup would gather the group right now. */
  private holdTarget(): { name: string; arc: number; gate: number | null } {
    const line = this.line();
    const front = line.length > 0 ? this.riders[line[0]].arc : this.leadArc;
    let best: { name: string; arc: number; gate: number } | null = null;
    for (const p of this.t.route) {
      const arc = this.gates.get(p.id);
      if (!p.regroup || arc === undefined || arc < front - 6) continue;
      if (!best || arc < best.arc) best = { name: p.name, arc, gate: p.id };
    }
    if (best) return best;
    const lead = this.leadArc;
    // Nothing marked ahead of them: they close up on the Lead if the Lead is near, or stop where they are.
    if (lead - front < 160) return { name: 'on your position', arc: lead, gate: null };
    return { name: 'where they stand', arc: front + 28, gate: null };
  }

  checkHold(): string | null {
    const s = this.state;
    const t = this.t;
    if (t.bonus?.stage === 'transfer') return this.transfer?.boarding ? 'The lift crew is moving your group' : t.order === 'hold' ? 'The group is already holding' : null;
    if (s.phase !== 'tour' && s.phase !== 'incident') return s.phase === 'muster' ? 'The group is already gathered here' : 'No group on the hill yet';
    if (this.withGroup().length === 0) return 'Nobody left on the line to hold';
    if (t.order === 'hold' && !this.calling()) return `Already holding ${this.holdWords()}`;
    return null;
  }

  /** True when a shout would bring someone back who is in the middle of going wrong. */
  private calling(): boolean {
    return this.t.guests.some((g) => g.trouble === 'drifting' || g.trouble === 'missed-turn' || g.trouble === 'stopped' || g.trouble === 'refusing' || g.trouble === 'hesitating');
  }

  hold(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkHold();
    if (reason) return no(reason);
    const t = this.t;
    const s = this.state;
    if (t.bonus?.stage === 'transfer') {
      t.order = 'hold';
      t.hold = { name: 'on your position', pos: { ...s.player.pos }, gathered: 0, of: t.guests.length };
      this.emit({ kind: 'tour', cue: 'hold' });
      return OK;
    }
    this.callBack();
    if (t.order !== 'hold') {
      const target = this.holdTarget();
      this.setHold(target.name, target.arc, target.gate);
      t.stats.holds++;
      this.emit({ kind: 'tour', cue: 'hold' });
      this.toast(`Hold: the group gathers ${this.holdWords()}`, 'info');
    }
    if (t.alert && !t.alert.held) {
      t.alert.held = true;
      if (this.open) {
        this.open.heldAt = t.hold?.name ?? null;
        this.open.holdDelay = s.clock.shift - t.alert.at;
      }
      this.log('tour', `Group told to hold ${this.holdWords()} while you go back.`);
    }
    return OK;
  }

  private holdWords(): string {
    const name = this.t.hold?.name ?? '';
    return name.startsWith('where') || name.startsWith('on ') ? name : `at ${name}`;
  }

  private setHold(name: string, arc: number, gate: number | null): void {
    const t = this.t;
    this.autoRegroupGate = null;
    t.crest = false;
    t.order = 'hold';
    this.holdArc = arc;
    this.gateId = gate;
    const at = this.trailAt(arc).point;
    t.hold = { name, pos: at, gathered: 0, of: this.line().length };
  }

  checkFollow(): string | null {
    const s = this.state;
    const t = this.t;
    if (t.bonus?.stage === 'transfer') return this.transfer?.boarding ? 'The lift crew is moving your group' : t.order === 'follow' && t.pace === 'normal' ? 'The group is already following you' : null;
    if (s.phase === 'muster') return 'Lead out to start the descent';
    if (s.phase === 'incident') return 'Finish here first: the group is waiting for you';
    if (s.phase !== 'tour') return 'No group on the hill yet';
    const ids = this.withGroup();
    if (ids.length === 0) return 'Nobody left on the line to call';
    if (t.order === 'follow' && t.pace === 'normal' && !this.calling()) return 'The group is already following you';
    // Calling them from the debris would bring them down across it.
    if (this.slideDone && t.order === 'hold' && !this.offDebris(s.player.pos) && !(t.hold && dist(s.player.pos, t.hold.pos) < TOUR.rejoinRange)) return `Not from the debris: go back up to the group${t.hold ? ` ${this.holdWords()}` : ''} first`;
    let nearest = Infinity;
    for (const i of ids) nearest = Math.min(nearest, dist(s.guests[i].pos, s.player.pos));
    if (nearest > TOUR.earshot) return `Too far: the group cannot hear you (${metresText(nearest)})`;
    return null;
  }

  follow(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkFollow();
    if (reason) return no(reason);
    const t = this.t;
    if (t.bonus?.stage === 'transfer') {
      t.order = 'follow';
      t.pace = 'normal';
      t.hold = null;
      this.emit({ kind: 'tour', cue: 'follow' });
      return OK;
    }
    this.callBack();
    if (t.order === 'follow' && t.pace === 'slow') {
      t.pace = 'normal';
      this.emit({ kind: 'tour', cue: 'follow' });
      this.toast('Follow Me: back to full pace', 'info');
    }
    t.crest = false;
    if (t.order === 'hold') {
      const hold = t.hold;
      if (hold && this.gateId !== null) {
        const gathered = hold.gathered >= hold.of;
        const list = gathered ? t.stats.regroupsGathered : t.stats.regroupsSkipped;
        if (!t.stats.regroupsGathered.includes(hold.name) && !t.stats.regroupsSkipped.includes(hold.name)) list.push(hold.name);
        if (!gathered) {
          this.pushed = true;
          this.log('tour', `Moved on from ${hold.name} with ${hold.of - hold.gathered} of the group still coming in.`);
        }
      }
      if (this.gateId !== null) this.usedGates.add(this.gateId);
      const from = this.holdArc;
      this.reconnect();
      // Anyone the Lead walked back joins the line right behind them.
      let k = 0;
      for (const i of this.withGroup()) {
        const r = this.riders[i];
        if (r.mode !== 'escort') continue;
        r.mode = 'trail';
        r.arc = Math.max(0, this.leadArc - 26 - 20 * k++);
        r.speed = 0;
        r.lateral = 0;
      }
      t.stats.follows++;
      this.emit({ kind: 'tour', cue: 'follow' });
      // If the Lead has already ridden past the next regroup point, that is as far as they come.
      let next: { name: string; arc: number; id: number } | null = null;
      for (const p of t.route) {
        const arc = this.gates.get(p.id);
        if (!p.regroup || arc === undefined || this.usedGates.has(p.id) || arc < from + 20) continue;
        if (!next || arc < next.arc) next = { name: p.name, arc, id: p.id };
      }
      if (next) {
        this.setHold(next.name, next.arc, next.id);
        this.toast(`Follow Me: the group rides down to ${next.name}`, 'info');
      } else {
        t.order = 'follow';
        t.hold = null;
        this.gateId = null;
      }
    }
    return OK;
  }

  get paceControl(): boolean {
    const bonus = this.t.bonus?.stage;
    return this.def.pace || bonus === 'transfer' || bonus === 'summit' || bonus === 'tow-top' || bonus === 'descent';
  }

  checkSlow(): string | null {
    const s = this.state;
    const t = this.t;
    if (t.bonus?.stage === 'transfer') return this.transfer?.boarding ? 'The lift crew is moving your group' : t.pace === 'slow' ? 'Already at a slow pace' : null;
    if (!this.paceControl) return 'This tour is ridden at one pace';
    if (s.phase === 'muster') return 'Lead out to start the descent';
    if (s.phase === 'incident') return 'Finish here first: the group is waiting for you';
    if (s.phase !== 'tour') return 'No group on the hill yet';
    if (this.withGroup().length === 0) return 'Nobody left on the line to pace';
    if (t.pace === 'slow' && !this.calling()) return 'Already at a slow pace. Follow Me picks it back up';
    return null;
  }

  /**
   * Slow the Pace: the Lead eases off, nobody is pushed past what they can ride, and whoever is
   * behind closes up. It also steadies a rider who has stopped above something steep.
   */
  slow(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkSlow();
    if (reason) return no(reason);
    if (this.t.bonus?.stage === 'transfer') {
      this.t.pace = 'slow';
      this.emit({ kind: 'tour', cue: 'slow' });
      return OK;
    }
    const t = this.t;
    this.callBack();
    if (t.pace !== 'slow') {
      t.pace = 'slow';
      t.stats.slows++;
      this.emit({ kind: 'tour', cue: 'slow' });
      this.log('tour', `Slowed the pace near ${placeName(this.state.player.pos)}.`);
      this.toast('Slow the Pace: you ease off and the back of the group closes up', 'info');
      for (const g of t.guests) if (g.trouble === 'lagging') g.mood = clamp(g.mood + 0.03, 0, 1);
    }
    return OK;
  }

  /** A shout from the Lead: anyone drifting, stopped or heading the wrong way within earshot comes back. */
  private callBack(): void {
    const s = this.state;
    const t = this.t;
    for (const g of t.guests) {
      const r = this.riders[g.id];
      if (g.trouble !== 'drifting' && g.trouble !== 'missed-turn' && g.trouble !== 'stopped' && g.trouble !== 'refusing' && g.trouble !== 'hesitating') continue;
      if (dist(s.guests[g.id].pos, s.player.pos) > TOUR.earshot) {
        this.toast(`${g.name} is too far away to hear you`, 'warn');
        continue;
      }
      if (g.trouble === 'refusing') {
        // They will come to the Lead, but only over open ground.
        const zone = zoneAt(s.player.pos);
        const underRope = onTimberline(s.player.pos) && !onTimberline(s.guests[g.id].pos) && this.timberlineBar() !== null;
        if ((zone && this.shut(zone.id, s.player.pos)) || underRope || !this.rideableLine(s.guests[g.id].pos, s.player.pos)) {
          this.toast(`${g.name} will not cross closed terrain to reach you`, 'warn');
          continue;
        }
        r.halt = false;
        r.mode = 'free';
        r.path = [{ ...s.player.pos }];
        r.pathIndex = 0;
        r.pathSpeed = r.topSpeed;
        r.pathEnd = 'rejoin';
        r.rejoinArc = this.leadArc;
      } else if (g.trouble === 'stopped' || g.trouble === 'hesitating') r.halt = false;
      else {
        const back = this.trailNear(s.guests[g.id].pos, r.rejoinArc);
        r.path = [back.point];
        r.pathIndex = 0;
        r.pathSpeed = g.trouble === 'missed-turn' ? TOUR.climbSpeed : 90;
        r.pathEnd = 'rejoin';
        r.rejoinArc = back.arc;
      }
      this.clearTrouble(g, `${g.name} hears you and ${g.trouble === 'stopped' ? 'gets moving again' : g.trouble === 'hesitating' ? 'takes a breath and drops in' : g.trouble === 'refusing' ? 'comes round to you' : 'comes back to the line'}`);
      t.stats.callBacks++;
      g.mood = clamp(g.mood + 0.04, 0, 1);
      this.emit({ kind: 'tour', cue: 'called-back', guestId: g.id });
    }
  }

  // -------------------------------------------------------------------------
  // The Lead's track
  // -------------------------------------------------------------------------

  private pushTrail(p: Vec): void {
    const n = this.trail.length;
    this.arcs.push(n === 0 ? 0 : this.arcs[n - 1] + dist(this.trail[n - 1], p));
    this.trail.push({ ...p });
  }

  private trailAt(arc: number): { point: Vec; tangent: Vec } {
    const pts = this.trail;
    const arcs = this.arcs;
    const n = pts.length;
    if (n === 0) return { point: { ...this.state.player.pos }, tangent: { ...this.state.player.facing } };
    if (arc >= arcs[n - 1]) {
      const lead = this.state.player.pos;
      const span = dist(pts[n - 1], lead);
      if (span < 0.5) return { point: { ...pts[n - 1] }, tangent: n > 1 ? normalize(sub(pts[n - 1], pts[n - 2])) : { ...this.state.player.facing } };
      const k = clamp((arc - arcs[n - 1]) / span, 0, 1);
      return { point: lerp(pts[n - 1], lead, k), tangent: normalize(sub(lead, pts[n - 1])) };
    }
    if (arc <= 0) return { point: { ...pts[0] }, tangent: n > 1 ? normalize(sub(pts[1], pts[0])) : { x: 0, y: 1 } };
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (arcs[mid] <= arc) lo = mid;
      else hi = mid;
    }
    const span = arcs[hi] - arcs[lo];
    return { point: lerp(pts[lo], pts[hi], span > 0 ? (arc - arcs[lo]) / span : 0), tangent: normalize(sub(pts[hi], pts[lo])) };
  }

  /** The point on the track nearest a position, at or after `fromArc`. */
  private trailNear(pos: Vec, fromArc: number): { point: Vec; arc: number } {
    let best = { point: this.trailAt(fromArc).point, arc: fromArc };
    let bestD = dist(best.point, pos);
    for (let i = 0; i < this.trail.length; i++) {
      if (this.arcs[i] < fromArc) continue;
      const d = dist(this.trail[i], pos);
      if (d < bestD) {
        bestD = d;
        best = { point: { ...this.trail[i] }, arc: this.arcs[i] };
      }
    }
    return best;
  }

  /** The debris a slide under the group leaves. */
  private get slabDebris(): readonly Vec[] {
    return ZONES[this.def.slab.zone].debrisPolygon;
  }

  /** Standing clear of the slide's debris, with room below. */
  private offDebris(p: Vec): boolean {
    const debris = this.slabDebris;
    return [p, { x: p.x, y: p.y + 50 }, { x: p.x - 40, y: p.y + 30 }, { x: p.x + 40, y: p.y + 30 }].every((q) => !pointInPolygon(q, debris));
  }

  /**
   * Closed to the group. A sector that has slid under them is not: patrol flags the way out of it.
   * Out-of-bounds terrain the tour may enter is shut except by an open gate: `at` is where it is being
   * entered, and once the group is inside, how it came in is what counts.
   */
  private shut(id: ZoneId, at?: Vec): boolean {
    if (this.slideDone && this.def.slab.exitZones.includes(id)) return false;
    if (this.def.backcountry.includes(id) && this.state.phase === 'tour') {
      if (this.entered?.zone === id) return !this.entered.ok;
      const gate = at ? gateAt(at, id, this.gateStates()) : null;
      return !gate?.open;
    }
    return this.isRestricted(id);
  }

  /** A straight line someone could ride: on snow all the way, and not into closed terrain they are not already standing in. */
  private rideableLine(a: Vec, b: Vec, onApprovedLeg = false): boolean {
    const here = zoneAt(a)?.id;
    const steps = Math.max(1, Math.ceil(dist(a, b) / 18));
    for (let k = 0; k <= steps; k++) {
      const p = lerp(a, b, k / steps);
      // On an approved leg, the coarse timber planning polygon is not a second collision wall:
      // the actual trunks and boulders are handled by the existing steering and ride physics.
      if (onApprovedLeg ? !walkable(p) || inWall(p) : !rideableSpot(p)) return false;
      const zone = zoneAt(p);
      if (zone && zone.id !== here && this.shut(zone.id, p)) return false;
    }
    return true;
  }

  /**
   * The group is about to move off from where it has been waiting. If the Lead has
   * wandered since (up to a rescue and back, say), pull the track taut so the guests
   * come to the Lead by the straightest rideable way rather than retracing every step.
   */
  private reconnect(): void {
    const s = this.state;
    const t = this.t;
    const line = this.line();
    const from = Math.max(this.holdArc, line.length > 0 ? this.riders[line[0]].arc : 0);
    let cut = -1;
    for (let i = this.trail.length - 1; i >= 0; i--) {
      if (this.arcs[i] <= from) {
        cut = i;
        break;
      }
    }
    if (cut < 0 || cut >= this.trail.length - 2) return;
    const cutArc = this.arcs[cut];
    const wandered = this.leadArc - cutArc;
    if (wandered < dist(this.trail[cut], s.player.pos) * 1.2 + 30) return;

    // Every third sample is plenty to steer by.
    const tail: Vec[] = [this.trail[cut]];
    for (let i = cut + 3; i < this.trail.length; i += 3) tail.push(this.trail[i]);
    tail.push({ ...s.player.pos });
    const kept: Vec[] = [];
    let i = 0;
    while (i < tail.length - 1) {
      let j = tail.length - 1;
      while (j > i + 1 && !this.rideableLine(tail[i], tail[j])) j--;
      kept.push(tail[j]);
      i = j;
    }
    this.trail.length = cut + 1;
    this.arcs.length = cut + 1;
    for (const p of kept.slice(0, -1)) this.pushTrail(p);

    // Anyone already past the cut closes up behind the Lead.
    const lead = this.leadArc;
    let k = 0;
    for (const id of this.withGroup()) {
      const r = this.riders[id];
      if (r.mode === 'trail' && r.arc > cutArc) r.arc = Math.max(cutArc, lead - 30 - 22 * k++);
    }
    // Regroup points the Lead passed while wandering sit where the new track passes them, if it does.
    const pulled = [this.trail[cut], ...kept];
    for (const p of t.route) {
      const arc = this.gates.get(p.id);
      if (arc === undefined || arc <= cutArc) continue;
      const hit = closestPointOnPolyline(p.pos, pulled);
      if (hit.distance <= TOUR.reach) this.gates.set(p.id, Math.min(lead, cutArc + hit.along));
      else {
        this.gates.delete(p.id);
        p.reached = false;
      }
    }
    if (this.laneArc !== null && this.laneArc > cutArc) {
      const hit = closestPointOnPolyline(this.def.turn.at, pulled);
      if (hit.distance < 100) this.laneArc = Math.min(lead, cutArc + hit.along);
      else {
        this.laneArc = null;
        this.laneDist = Infinity;
        this.tookTurn = false;
      }
    }
  }

  /**
   * A line followed on the Lead's behalf walks the climbs and rides the rest. Coming off a climb with guests still
   * walking up it, the Lead gathers them at the top before dropping in: nobody leaves their group on a bootpack.
   */
  override strideToward(toward: Vec, gather = true): boolean {
    if (!this.leadAcceptsInput() || this.t.bonus?.stage === 'transfer') return false;
    const walking = this.state.player.hike !== null;
    const t = this.t;
    // Over the top with guests still on the climb: walk on far enough for the whole group to stand on the way down.
    // Only on the marked line: off it, or under a rope, the careful ones are not called on.
    const zone = zoneAt(this.state.player.pos);
    const fair = !t.offRoute && !(zone && this.shut(zone.id, this.state.player.pos));
    const leading = gather && fair && walking && this.state.phase === 'tour' && t.order === 'follow' && t.climbing > 0;
    if (leading && this.wouldRide(toward)) {
      this.crestFrom ??= this.leadArc;
      if (this.leadArc - this.crestFrom < TOUR.crestRoom) return false;
    } else this.crestFrom = null;
    const changed = super.strideToward(toward);
    if (changed && leading && t.order === 'follow' && t.climbing > 0 && !this.regroupAhead() && this.checkHold() === null && this.hold().ok) t.crest = true;
    return changed;
  }

  /** True when the next marker is a regroup point a short ride ahead: the group gathers there anyway. */
  private regroupAhead(): boolean {
    const next = this.t.route.find((p) => !p.reached);
    return !!next && next.regroup && dist(this.state.player.pos, next.pos) < TOUR.crestSkip;
  }

  /** The group gathered at the top of a climb is called on as soon as everyone is up. Returns true while the Lead should wait. */
  crestWait(): boolean {
    if (!this.leadAcceptsInput()) return false;
    const t = this.t;
    if (!t.crest) return false;
    if (this.state.phase !== 'tour' || t.order !== 'hold' || !t.hold) {
      t.crest = false;
      return false;
    }
    if (t.hold.gathered < t.hold.of) return true;
    if (this.checkFollow() === null) this.follow();
    t.crest = false;
    return false;
  }

  protected override dogGroundOpen(p: Vec): boolean {
    const s = this.state;
    const bonus = this.t.bonus;
    if (bonus?.stage === 'descent') return this.bonusGroundOpen(p);
    if ((bonus?.stage === 'summit' || bonus?.stage === 'tow-top') && bonus.liftId) {
      return dist(p, LIFTS[bonus.liftId].top) < 110 && this.bonusGroundOpen(p);
    }
    // Moxie does not go under the run's rope either, unless someone from the tour is already down there.
    if (s.timberline && timberlineShut(s.timberline) && onTimberline(p) && s.phase !== 'incident'
      && !onTimberline(s.moxie.pos) && !onTimberline(s.player.pos) && !this.guestsOnTimberline()) return false;
    const zone = zoneAt(p);
    if (!zone) return true;
    if (s.phase === 'incident' && s.incident && dist(p, s.incident.searchArea.center) <= s.incident.searchArea.radius + 135) {
      if (zone.id === 'hourglass' || this.t.alert?.kind === 'avalanche' && zone.id === this.def.slab.zone) return true;
    }
    if (s.phase === 'tour' && this.def.backcountry.includes(zone.id) && !this.entered) return false;
    return !this.shut(zone.id, p);
  }

  /** The bark prompt and the AI use the same release checks. It is not a general Follow Me command. */
  moxieContinueWaypoint(): string | null {
    const s = this.state;
    const t = this.t;
    if (s.control.owner !== 'moxie' || s.paused || s.phase !== 'tour' || t.order !== 'hold'
      || (t.bonus && t.bonus.stage !== 'descent') || s.control.moxie.digProgress > 0) return null;
    const leg = this.inactiveLeadLeg();
    return leg && !this.regroupReleaseBlock(leg.block) ? leg.waypoint.name || 'the next waypoint' : null;
  }

  private regroupReleaseBlock(legBlock: string | null): string | null {
    const s = this.state;
    const t = this.t;
    const hold = t.hold;
    if (t.alert || s.patient || this.pending.length || t.warnings.length || t.guests.some((g) =>
      g.trouble || (g.status !== 'with-group' && g.status !== 'at-lodge' && g.status !== 'handed-off'))) {
      return 'A guest needs attention. Switch to Lead at the regroup.';
    }
    if (legBlock) return legBlock;
    if (!hold || hold.gathered < hold.of) return `Lead is gathering the group ${this.holdWords()}`;
    if (dist(s.player.pos, hold.pos) > TOUR.rejoinRange || this.checkFollow()) return 'Switch to Lead to get back together at the regroup.';
    // Escorts follow the Lead rather than the trail's hold marker and are not in its gathered count.
    if (this.withGroup().some((i) => this.riders[i].mode === 'escort' && dist(s.guests[i].pos, s.player.pos) > TOUR.rejoinRange))
      return 'Lead is waiting for the returning guest to catch up';
    return null;
  }

  protected override stepInactiveLead(_dt: number): void {
    const s = this.state;
    const t = this.t;
    const bark = this.dogContinue;
    this.dogContinue = false;
    if (t.bonus?.stage === 'summit' || t.bonus?.stage === 'tow-top') {
      this.leadStatus('Everyone is gathered. Switch to Lead to authorize the next step.', true);
      return;
    }
    if (s.phase === 'incident') {
      if (t.alert && !t.alert.held && this.hold().ok) this.say('Lead', 'Group, hold together here while Moxie searches.', 'info');
      const target = this.moxieTarget();
      const members = this.withGroup();
      const held = (i: number): boolean => {
        const g = s.guests[i];
        return !!t.hold && (g.state === 'waiting' || g.state === 'held') && dist(g.pos, t.hold.pos) <= TOUR.earshot;
      };
      const count = members.length ? { gathered: members.filter(held).length, of: members.length } : null;
      const group = (supervision: LeadSupervision): LeadResponse['group'] => count && { ...count, supervision };
      if (count && (!t.hold || t.order !== 'hold' || t.hold.gathered < t.hold.of || count.gathered < count.of)) {
        // An open headcount comes first, whatever Moxie has.
        this.resetLeadNavigation();
        this.setBrake(true);
        if (target) this.reportLeadResponse('securing-group', target, null, group('not-needed'));
        this.leadStatus('Lead is gathering the group before responding');
      } else if (target && count && t.hold && !this.responseHoldSafe(t.hold.pos, members)) {
        this.resetLeadNavigation();
        this.setBrake(true);
        this.reportLeadResponse('blocked', target, 'closure', group('not-needed'));
        this.leadStatus('Not everyone at the hold is on open ground. Switch to Lead to move the group to a safe hold.', true);
      } else if (target && !s.patient) {
        const cover = this.groupCover(target);
        if (cover === 'requested') {
          this.resetLeadNavigation();
          this.setBrake(true);
          this.reportLeadResponse('awaiting-supervision', target, null, group(cover));
          this.leadStatus(target.basis === 'alert' ? 'The find is beyond the group. Dispatch, I need supervision. Switch to Lead to coordinate the response.'
            : 'Moxie’s clue is beyond the group’s earshot. Support requested; staying with the guests.', target.basis === 'alert');
        } else this.respondToMoxie(target, group(cover));
      } else {
        this.groupWatch = null;
        this.setBrake(true);
        if (target) this.reportLeadResponse('blocked', target, 'patient', group('not-needed'));
        this.leadStatus(s.patient || t.guests.some((g) => g.incident === 'lost' && g.status === 'located')
          ? 'Switch to Lead to help the guest and decide what to do.' : 'Lead is holding with the group while Moxie searches', !!s.patient);
      }
      return;
    }
    if (s.phase !== 'tour') {
      this.leadStatus('At muster. Switch to Lead to make the departure decision.', true);
      return;
    }
    if (this.dogGuestSignal) {
      const { id, at } = this.dogGuestSignal;
      this.dogGuestSignal = null;
      if (s.clock.shift - at < 1 && t.guests[id].trouble && this.hold().ok) {
        this.setBrake(true);
        this.leadStatus(`Moxie signalled ${t.guests[id].name}. Holding the group here for you.`, true);
        return;
      }
    }
    const leg = this.inactiveLeadLeg();
    if (t.order === 'hold' && leg) {
      this.resetLeadNavigation();
      const block = this.regroupReleaseBlock(leg.block);
      const routine = t.crest || (this.autoRegroupGate !== null && this.autoRegroupGate === this.gateId);
      const name = leg.waypoint.name || 'the next waypoint';
      if (!block && (routine || bark) && this.follow().ok) {
        this.autoRegroupGate = null;
        this.say('Lead', bark ? `Copy, Moxie. Everyone is accounted for. Continuing toward ${name}.`
          : 'Headcount complete. Continuing on the approved line.', 'info');
      }
      if (t.order === 'hold') {
        this.setBrake(true);
        const status = block ?? `All guests accounted for. Bark to continue toward ${name}.`;
        this.leadStatus(status, !block || status.includes('Switch to Lead'));
        return;
      }
    }
    if (!leg) {
      this.setBrake(true);
      this.leadStatus('Lead is checking the headcount');
      return;
    }
    const { next, steerTo, block } = leg;
    if (this.calling() && t.warnings.some((w) => w.kind === 'refusing' || w.kind === 'hesitating' || w.kind === 'stopped')) {
      this.hold();
      this.setBrake(true);
      this.leadStatus('A guest needs attention. Switch to Lead at the regroup.', true);
      return;
    }
    if (block) {
      if (block === LEAD_ACCESS_DECISION) this.leadAccessDecision = { waypoint: leg.waypoint, stop: { ...s.player.pos } };
      if (this.checkHold() === null) this.hold();
      this.setBrake(true);
      this.leadStatus(block, true);
      return;
    }
    const expected = TOUR.firstGap + Math.max(0, this.withGroup().length - 1) * TOUR.gap;
    if (t.spread > expected + 130) {
      this.resetLeadNavigation();
      this.setBrake(true);
      this.leadStatus('Lead is slowing for guests to close the gap');
      return;
    }
    if (this.leadNavigationStalled(next.pos)) {
      this.stalledLeadAt = next.id;
      if (this.checkHold() === null) this.hold();
      this.setBrake(true);
      this.leadStatus('Lead cannot make progress on this line. Switch to Lead to choose the next move.', true);
      return;
    }
    this.strideToward(steerTo);
    this.setMoveTarget(steerTo, steerTo !== next.pos || !next.regroup);
    this.leadStatus(`Lead is guiding toward ${next.name || 'the next marker'}`);
  }

  /** A marked alert, or a guest Moxie found standing on the snow: the Lead goes to the guest when there is one to see. */
  protected override alertTarget(): LeadTarget | null {
    const s = this.state;
    const marker = this.latestMoxieAlert();
    const visible = this.t.guests.find((guest) => guest.status === 'located' && guest.incident === 'lost' && s.guests[guest.id].state !== 'away');
    if (!marker && !visible) return null;
    const guest = marker?.personId === undefined ? null : this.guestOf(marker.personId);
    const surface = visible ?? (guest && marker?.personId !== undefined && this.isSurfaceGuest(marker.personId) && s.guests[guest.id].state !== 'away' ? guest : null);
    return { basis: 'alert', at: surface ? s.guests[surface.id].pos : marker!.center, range: surface ? 42 : 55, confidence: null };
  }

  protected override standDownLead(): void {
    super.standDownLead();
    // Taking the controls cancels Lead movement, not an actual handoff to Tomas.
    if (!this.groupWatch?.with) this.groupWatch = null;
  }

  private withinHeldGroup(p: Vec): boolean {
    const hold = this.t.hold;
    return !!hold && dist(hold.pos, p) <= TOUR.earshot &&
      this.withGroup().every((i) => dist(this.state.guests[i].pos, p) <= TOUR.earshot);
  }

  private responseHoldSafe(at: Vec, members: readonly number[]): boolean {
    const open = (p: Vec) => this.responseGroundOpen(p);
    const safe = (p: Vec) => !this.inDenseDebris(p) && !leadGroundBlock(p, open);
    return safe(at) && members.every((i) => safe(this.state.guests[i].pos));
  }

  protected override responseGroundOpen(p: Vec, group: LeadResponse['group'] = null): boolean {
    return super.responseGroundOpen(p) && (group?.supervision !== 'in-earshot' ||
      this.withinHeldGroup(p));
  }

  /**
   * Who has the held guests if the Lead goes to this. Within a shout of the hold, the Lead still does. Farther,
   * somebody has to be standing with them, and the only somebody is Tomas, on his own feet.
   */
  private groupCover(target: LeadTarget): LeadSupervision {
    const s = this.state;
    const hold = this.t.hold;
    if (!hold || this.withGroup().length === 0) {
      this.groupWatch = null;
      return 'not-needed';
    }
    if (this.withinHeldGroup(s.player.pos) && this.withinHeldGroup(target.at)) {
      this.groupWatch = null;
      return 'in-earshot';
    }
    const tm = s.tomas;
    if (this.groupWatch?.with && tm.state === 'on-scene' && dist(tm.pos, hold.pos) <= TOUR.watchReach) return 'tomas';
    // A marked find is where Tomas is needed with the sled. He is not called off it to mind the group: the Lead
    // stays with the guests and leaving them for it is the player's call, as it has always been.
    if (this.groupWatch || target.basis === 'alert') return 'requested';
    this.groupWatch = { askedAt: s.clock.shift, with: false, via: null, retryAt: 0, blocked: false };
    this.say('Lead', `Tomas, the response is out of earshot of my group. I need you with the guests ${this.holdWords()} before I go to Moxie.`, 'info');
    this.say('Tomas', tm.state === 'on-scene' ? 'Copy. Coming to your group on foot.'
      : tm.state === 'responding' ? 'Copy. I will walk to your group as soon as I am off the snowmobile.'
      : 'Copy. I will come to your group as soon as I am clear here.', 'info');
    this.log('tour', `Lead asked Tomas to stand with the group ${this.holdWords()} before leaving it for Moxie’s point.`);
    return 'requested';
  }

  /** Tomas walking to the held group, or standing with it, because the Lead asked. False when he is not doing that. */
  private stepGroupWatch(dt: number): boolean {
    const watch = this.groupWatch;
    if (!watch) return false;
    const s = this.state;
    const hold = this.t.hold;
    const tm = s.tomas;
    // A confirmed human probe or patient puts Tomas back on rescue support.
    // A control switch alone does not leave the group unsupervised.
    const returned = s.control.owner === 'lead' && (!watch.with || this.withinHeldGroup(s.player.pos));
    if (returned || s.phase !== 'incident' || !hold || s.patient || s.search.strike || this.awaiting().length > 0) {
      this.groupWatch = null;
      return false;
    }
    if (tm.state !== 'on-scene') return false;
    const gap = dist(tm.pos, hold.pos);
    const open = (p: Vec) => this.responseGroundOpen(p);
    if (gap > TOUR.watchReach || leadGroundBlock(tm.pos, open)) {
      watch.with = false;
      if (watch.via && dist(tm.pos, watch.via) <= LEAD_WALK.viaReach) {
        watch.via = null;
        watch.retryAt = 0;
      }
      if (!watch.retryAt || (watch.blocked && s.clock.shift >= watch.retryAt)) {
        const plan = planLeadRoute(tm.pos, hold.pos, TOUR.watchReach, open);
        watch.via = plan.via;
        watch.blocked = !!plan.block;
        watch.retryAt = s.clock.shift + LEAD_RESPONSE.retry;
      }
      const aim = wayAround(tm.pos, watch.via ?? hold.pos);
      const dir = normalize(sub(aim, tm.pos));
      const next = moveThrough(tm.pos, add(tm.pos, scale(dir, TUNING.tomasFootSpeed * dt)), OBSTACLE.rider, false).pos;
      if (watch.blocked || leadGroundBlock(tm.pos, open) || lookBlock(tm.pos, dir, open) || leadSegmentBlock(tm.pos, next, open) || dist(next, tm.pos) < .01) {
        watch.blocked = true;
        tm.status = 'Waiting for an open approach to the group';
        return true;
      }
      tm.facing = dir;
      tm.pos = next;
      tm.status = 'On foot, going to your group';
      return true;
    }
    if (!watch.with) {
      watch.with = true;
      this.say('Tomas', `With your group ${this.holdWords()}. I have them. Go to her.`, 'good');
      this.log('tour', `Tomas took the group ${this.holdWords()} ${this.clockText(s.clock.shift - watch.askedAt)} after the Lead asked.`);
    }
    tm.status = `With the group ${this.holdWords()}`;
    return true;
  }

  private inactiveLeadLeg() {
    const t = this.t;
    const p = this.state.player;
    const index = t.route.findIndex((point) => !point.reached);
    if (index < 0 || t.stage === 'complete') return null;
    const waypoint = t.route[index];
    let next = waypoint;
    const prev = t.route[index - 1];
    const from = t.route[index - 2];
    // The guest-facing marker can count a pass from sixty metres away. The pilot still follows
    // the actual bend so it does not cut across timber or the inside of a posted boundary.
    const bendReach = RIDE_RULES.passAt + 2;
    if (prev && from && !prev.regroup && dist(p.pos, prev.pos) > bendReach) {
      const leg = sub(prev.pos, from.pos);
      const progress = sub(p.pos, from.pos);
      const axis = normalize(leg);
      if (progress.x * axis.x + progress.y * axis.y < length(leg) - bendReach) next = prev;
    }
    let steerTo = next.pos;
    if (prev && next !== prev) {
      const span = dist(prev.pos, next.pos);
      if (span > 58) {
        const progress = closestPointOnPolyline(p.pos, [prev.pos, next.pos]).along;
        const ahead = Math.min(1, (progress + 58) / span);
        if (ahead < 1) steerTo = lerp(prev.pos, next.pos, ahead);
      }
    }
    const aim = wayAround(p.pos, steerTo);
    const look = lerp(p.pos, aim, Math.min(1, (20 + (p.ride?.speed ?? 0) * 0.26) / Math.max(1, dist(p.pos, aim))));
    // Letting go of the brake changes the lookahead distance, not the need to authorize an entry.
    const waitingAtGate = this.leadAccessDecision?.waypoint === waypoint && dist(p.pos, this.leadAccessDecision.stop) < TOUR.rejoinRange;
    const entering = !this.entered && (waitingAtGate || this.def.backcountry.some((id) => zoneAt(look)?.id === id));
    const block = entering ? LEAD_ACCESS_DECISION
      : t.offRoute || !this.rideableLine(p.pos, look, true) || !this.dogGroundOpen(look) || this.inDenseDebris(look)
        ? 'The approved line is blocked or off-route. Switch to Lead to choose the next move.'
        : this.stalledLeadAt === next.id ? 'Lead cannot make progress on this line. Switch to Lead to choose the next move.' : null;
    return { waypoint, next, steerTo, block };
  }

  private moveLead(dt: number): void {
    const s = this.state;
    const p = s.player;
    const before = p.pos;
    if (p.mode !== 'ski') {
      this.walkLead(dt);
      return;
    }
    if (!p.ride) this.mount();
    const ride = p.ride as RideState;
    // Anything that put the Lead somewhere else did it by moving `pos`; the ride follows.
    ride.pos = { ...p.pos };
    const steering = this.rideSteered();
    if (s.phase === 'muster') {
      p.moving = false;
      haltRide(ride);
      return;
    }
    if ((steering || p.moveTarget) && p.channel) {
      p.channel = null;
      this.toast('Interrupted', 'warn');
    }
    const out = this.ridePlayer(dt, s.phase === 'tour' && (this.t.pace === 'slow' || s.control.owner === 'moxie') ? TOUR.slowPace : 1);
    if (this.stopInactiveLeadAtBoundary(before) || this.stopAtTimberlineRope(before)) return;
    if (this.stopAtBonusBoundary(before)) return;
    this.t.stats.distance += out.moved;
    if (dist(this.trail[this.trail.length - 1], p.pos) >= TOUR.trailStep) this.pushTrail(p.pos);
  }

  /**
   * The Lead on foot. During a rescue it is the same walk as on a patrol shift, round the trees and the boulders.
   * By choice, with the skis or the board carried, it is a hike: slow, and slower the steeper it climbs.
   */
  private walkLead(dt: number): void {
    const s = this.state;
    const p = s.player;
    if (p.hike) {
      if (s.phase === 'muster') {
        p.moving = false;
        return;
      }
      const before = p.pos;
      const moved = this.hikePlayer(dt);
      if (this.keepLeadOnOpenGround(before) || this.stopInactiveLeadAtBoundary(before) || this.stopAtTimberlineRope(before)) return;
      if (this.stopAtBonusBoundary(before)) return;
      this.t.stats.distance += moved;
      if (dist(this.trail[this.trail.length - 1], p.pos) >= TOUR.trailStep) this.pushTrail(p.pos);
      return;
    }
    let dir = normalize(this.input);
    if (length(dir) < 0.01 && p.moveTarget) {
      const gap = dist(p.pos, p.moveTarget);
      if (gap < 8) p.moveTarget = null;
      else dir = normalize(sub(p.moveTarget, p.pos));
    }
    p.moving = false;
    if (s.phase === 'muster' || length(dir) < 0.01) return;
    if (p.channel) {
      p.channel = null;
      this.toast('Interrupted', 'warn');
    }
    p.facing = dir;
    const from = p.pos;
    // A controller's stick pushed part of the way is that much of the pace. Keys are all of it.
    const next = moveThrough(from, add(from, scale(dir, TOUR.leadFoot * walkShare(length(this.input)) * dt)), OBSTACLE.rider, false).pos;
    const moved = dist(from, next);
    p.moving = moved > 0.01;
    p.pos = next;
    if (this.keepLeadOnOpenGround(from) || this.stopInactiveLeadAtBoundary(from) || this.stopAtTimberlineRope(from)) return;
    if (this.stopAtBonusBoundary(from)) return;
    this.t.stats.distance += moved;
    if (dist(this.trail[this.trail.length - 1], p.pos) >= TOUR.trailStep) this.pushTrail(p.pos);
  }

  private stopInactiveLeadAtBoundary(before: Vec): boolean {
    const s = this.state;
    if (s.control.owner !== 'moxie' || !this.dogGroundOpen(before) || this.dogGroundOpen(s.player.pos)) return false;
    const p = s.player;
    p.pos = before;
    if (p.ride) {
      p.ride.pos = { ...before };
      haltRide(p.ride);
    }
    p.moving = false;
    return true;
  }

  /**
   * The rope on Hourglass Timberline. The Lead of a guided group is not let on to the run while its gate is on hold,
   * waiting on a recheck or closed, or while anyone in the group is not a strong rider: the step that would cross
   * into its corridor is not taken, from the gate or from the timber beside it. A Lead already on the run when it
   * shuts rides on out, and so does one going in after a guest who is on it.
   */
  private stopAtTimberlineRope(before: Vec): boolean {
    const s = this.state;
    const p = s.player;
    if (p.pos === before || onTimberline(before)) return false;
    const steps = Math.max(1, Math.ceil(dist(before, p.pos) / 6));
    let crosses = false;
    for (let i = 1; i <= steps && !crosses; i++) crosses = onTimberline(lerp(before, p.pos, i / steps));
    if (!crosses) return false;
    const bar = this.timberlineBar();
    if (bar === null || this.guestsOnTimberline()) return false;
    p.pos = before;
    if (p.ride) {
      p.ride.pos = { ...before };
      haltRide(p.ride);
    }
    p.moveTarget = null;
    p.moving = false;
    if (s.clock.shift >= this.timberlineStopAt) {
      this.timberlineStopAt = s.clock.shift + 4;
      const fallback = this.def.expertExit ? `. ${this.def.expertExit.fallback} is the way down` : '';
      this.toast(`${TIMBERLINE.name} ${bar.replace(/^which /, '')}${fallback}`, 'warn');
      this.log('tour', `Stopped at the rope of ${TIMBERLINE.name}, ${bar}.`);
    }
    return true;
  }

  /** Anyone booked on the tour and still on the hill who is on the run, however they came to be there. */
  private guestsOnTimberline(): boolean {
    const s = this.state;
    return this.t.guests.some((g) => g.status !== 'at-lodge' && g.status !== 'handed-off' && onTimberline(s.guests[g.id].pos));
  }

  /**
   * The rope, for the guests. Whatever moved them this tick — the Lead's track, a place in the huddle round the
   * Lead, a slide — nobody who was off the run ends the tick on it while it is barred to the group. Anyone who was
   * already on it stays free to ride on out.
   */
  private holdGuestsAtTimberlineRope(): void {
    const s = this.state;
    let bar: string | null | undefined;
    for (const gs of s.guests) {
      const was = this.ropeSide[gs.id];
      const on = onTimberline(gs.pos);
      if (on && was && !was.on) {
        bar ??= this.timberlineBar();
        if (bar !== null) {
          gs.pos = { ...was.pos };
          continue;
        }
      }
      this.ropeSide[gs.id] = { on, pos: { ...gs.pos } };
    }
  }

  private stopAtBonusBoundary(before: Vec): boolean {
    const p = this.state.player;
    if (this.t.bonus?.stage !== 'descent' || this.bonusGroundOpen(p.pos) || !this.bonusGroundOpen(before)) return false;
    p.pos = before;
    if (p.ride) {
      p.ride.pos = { ...before };
      haltRide(p.ride);
    }
    if (p.moveTarget) this.toast('Terrain is not open ahead. Stay on the authorized descent.', 'warn');
    p.moveTarget = null;
    p.moving = false;
    return true;
  }

  /** Markers the Lead has just reached. A regroup point is where the guests behind will stop. */
  private stepMarkers(): void {
    const s = this.state;
    const t = this.t;
    const last = t.route.length - 1;
    const pts = t.route.map((p) => p.pos);
    const here = closestPointOnPolyline(s.player.pos, pts);
    // The stretch being ridden: from the last marker reached as far as the place the group next gathers, and the leg after it.
    let alongAt = 0;
    const along = pts.map((p, i) => (i === 0 ? 0 : (alongAt += dist(pts[i - 1], p))));
    const gather = t.route.findIndex((p) => !p.reached && p.regroup);
    const after = gather < 0 ? last : t.route.findIndex((p, i) => i > gather && p.regroup);
    const leg = along[after < 0 ? last : after] + TOUR.passBeyond;
    const further = t.route.reduce((best, p, i) => (p.reached ? i : best), 0);
    t.route.forEach((p, i) => {
      if (p.reached) return;
      const piloting = s.control.owner === 'moxie' && s.phase === 'tour' && t.order === 'follow';
      const reach = i === last ? TOUR.endReach : piloting ? (p.regroup ? 23 : RIDE_RULES.passAt + 2) : TOUR.reach;
      const touched = dist(s.player.pos, p.pos) <= reach;
      // Ridden past, not over: beside or beyond it along the line. A plain marker with a later one already reached is behind the Lead too.
      const beyond = here.along >= along[i] + (p.regroup ? TOUR.passBeyond : 0) && here.along <= leg;
      const passed = !piloting && i !== last && s.phase === 'tour' && (gather < 0 || i <= gather) && ((beyond && here.distance <= (p.regroup ? TOUR.passRegroup : TOUR.passWidth)) || (!p.regroup && i < further));
      if (!touched && !passed) return;
      p.reached = true;
      if (!p.regroup) return;
      this.gates.set(p.id, this.leadArc);
      // A group already gathering at the top of a climb on the Lead's behalf gathers here instead: it is the marked place for it.
      if (s.phase !== 'tour' || (t.order !== 'follow' && !t.crest)) return;
      this.setHold(p.name, this.leadArc, p.id);
      if (s.control.owner === 'moxie' && i !== last) this.autoRegroupGate = p.id;
      this.emit({ kind: 'tour', cue: 'hold' });
      this.toast(i === last ? 'Base Lodge: the group comes in behind you' : `Regroup point: ${p.name}. The group gathers here`, 'info');
    });

    if (t.bonus?.stage !== 'descent') {
      const turn = this.def.turn;
      const toTurn = dist(s.player.pos, turn.at);
      if (s.phase === 'tour' && !this.tookTurn && toTurn < 100 && toTurn < this.laneDist) {
        this.laneDist = toTurn;
        this.laneArc = this.leadArc;
      }
      // Leaving the turn the way the tour goes, rather than carrying on down the fall line.
      if (this.laneArc !== null && !this.tookTurn && turn.taken(s.player.pos)) this.tookTurn = true;
    }
    for (const [id, range] of PASSED) if (dist(s.player.pos, NODES[id]) < range) this.visited.add(id);
    if (!this.rodeTimberline && s.phase === 'tour' && onTimberline(s.player.pos) && closestPointOnPolyline(s.player.pos, TIMBERLINE.line).along > (TIMBERLINE.gateAlong + TIMBERLINE.footAlong) / 2) this.rodeTimberline = true;

    t.offRoute = here.distance > TOUR.corridor && s.phase === 'tour';
    this.stepNav(here.distance);
  }

  /**
   * Where the line goes from here. When the next marker is above the Lead, nothing rides back up to it: either there
   * is a place further down the same line they can ride to, on open snow and through nothing closed, or it is a walk.
   */
  private stepNav(off: number): void {
    const s = this.state;
    const t = this.t;
    const next = s.phase === 'tour' ? t.route.find((p) => !p.reached) : undefined;
    if (!next) {
      t.nav = null;
      return;
    }
    const p = s.player;
    const gap = dist(p.pos, next.pos);
    const dir = gap > 1 ? scale(sub(next.pos, p.pos), 1 / gap) : p.facing;
    const grade = this.gradeAlong(p.pos, dir);
    const reach = next === t.route[t.route.length - 1] ? TOUR.endReach : TOUR.reach;
    // Uphill is measured over the whole way there, not just the snow under the Lead's feet.
    const climb = gap > reach && grade < -0.02 && this.gradeAlong(lerp(p.pos, next.pos, 0.5), dir) < 0 && elevation(next.pos.x, next.pos.y) > elevation(p.pos.x, p.pos.y) + 6;
    const behind = gap > reach && dir.x * p.facing.x + dir.y * p.facing.y < -0.2;
    const nav: TourNav = {
      nextId: next.id,
      name: next.name || (next.regroup ? 'Regroup point' : 'Next marker'),
      regroup: next.regroup,
      pos: { ...next.pos },
      distance: gap,
      grade,
      uphill: climb,
      behind,
      off,
      warn: off > TOUR.offWarn,
      rejoin: null,
    };
    // Looked for a few times a second, and only while there is something to recover from.
    this.navAge = climb ? this.navAge + 1 : 0;
    if (climb && !next.regroup) {
      if (this.navAge % 12 === 1 || !this.navRejoin) this.navRejoin = this.rejoinBelow(t.route.indexOf(next));
      nav.rejoin = this.navRejoin ? { ...this.navRejoin, distance: dist(p.pos, this.navRejoin.pos) } : null;
    } else this.navRejoin = null;
    t.nav = nav;
  }

  /** The first place on the marked line, past marker `from` and no further than the next regroup point, that the Lead could ride down to from here. */
  private rejoinBelow(from: number): { pos: Vec; name: string } | null {
    const t = this.t;
    const at = this.state.player.pos;
    const up = elevation(at.x, at.y);
    for (let i = from; i < t.route.length - 1; i++) {
      const a = t.route[i].pos;
      const b = t.route[i + 1].pos;
      const steps = Math.max(1, Math.ceil(dist(a, b) / 40));
      for (let k = i === from ? 1 : 0; k <= steps; k++) {
        const spot = lerp(a, b, k / steps);
        const gap = dist(at, spot);
        if (gap < 30 || gap > 700) continue;
        // Far enough below to slide to, all the way.
        if ((up - elevation(spot.x, spot.y)) / gap < 0.06) continue;
        if (!this.rideableLine(at, spot)) continue;
        const to = t.route[i + 1];
        return { pos: spot, name: to.name || (to.regroup ? 'the next regroup point' : 'the marked line') };
      }
      if (t.route[i + 1].regroup) break;
    }
    return null;
  }

  // -------------------------------------------------------------------------
  // The guests
  // -------------------------------------------------------------------------

  private clearTrouble(g: TourGuest, text?: string): void {
    g.trouble = null;
    this.t.warnings = this.t.warnings.filter((w) => w.guestId !== g.id);
    if (text) this.toast(text, 'good');
  }

  private warn(g: TourGuest, kind: TourTrouble, text: string, announce = true): void {
    const t = this.t;
    if (g.trouble === kind) return;
    g.trouble = kind;
    t.warnings = t.warnings.filter((w) => w.guestId !== g.id);
    t.warnings.push({ id: this.markerId++, guestId: g.id, kind, text, since: this.state.clock.shift });
    t.stats.warnings++;
    this.emit({ kind: 'tour', cue: 'warning', guestId: g.id });
    if (announce) this.toast(text, 'warn');
  }

  private stepRiders(dt: number): void {
    const s = this.state;
    const t = this.t;
    const line = this.line();
    const lead = this.leadArc;
    const holding = t.order === 'hold';
    let gathered = 0;
    // Where the riders in front have got to this step: nobody rides through somebody else.
    const taken: Vec[] = [];

    // Where the terrain is no wider than a carve, a waiting group stands in single file up the fall line, not two abreast.
    const room = holding && this.def.confine ? this.def.confine(this.trailAt(this.holdArc - 30).point) : null;
    const file = room !== null && room < TOUR.abreast;

    line.forEach((i, k) => {
      const r = this.riders[i];
      const g = t.guests[i];
      const gs = s.guests[i];
      const slot = lead - (TOUR.firstGap + TOUR.gap * k + r.spacing);
      const rest = this.holdArc - (file ? 30 + TOUR.fileGap * k : 30 + 18 * Math.floor(k / 2));
      const desired = holding ? rest : slot;
      // Nobody rides over the person in front, but they do go round someone who has stopped.
      // Waiting, they stand two abreast.
      let ahead = Infinity;
      for (let j = k - 1; j >= 0; j--) {
        if (this.riders[line[j]].halt) continue;
        ahead = this.riders[line[j]].arc - (holding && !file && Math.floor(j / 2) === Math.floor(k / 2) ? 0 : 14);
        break;
      }
      const want = Math.min(desired, ahead);
      const room = Math.max(0, want - r.arc);
      // A steady rider takes an exposed pitch slower than open snow. A strong one does not.
      const careful = g.ability < 0.72 && this.exposureAt(gs.pos) !== null ? 0.74 : 1;
      // The ground does the rest: deep snow slows a rider who is not at home in it, a steep pitch runs faster.
      const slope = slopeAt(gs.pos);
      const surface = this.snow.surfaceAt(gs.pos);
      // The hill is read along the track they are about to ride, not along the way they happen to be facing.
      const way = this.trailAt(r.arc + 6).tangent;
      const downhill = way.x * slope.fall.x + way.y * slope.fall.y;
      const grade = slope.pitch * downhill;
      const ground = clamp(paceFactor(g.kind, Math.max(0, downhill), slope.pitch, surface, r.comfort), TOUR.style.ground[0], TOUR.style.ground[1]);
      const visibilityPace = t.bonus?.stage === 'descent' ? 0.85 + 0.15 * s.weather.visibility : 1;
      r.cap = r.topSpeed * careful * ground * visibilityPace;
      const target = r.halt ? 0 : clamp(room * 5, 0, r.cap);
      // The same forces as the Lead's ride. Where the track runs level or climbs, the hill gives a guest nothing: what
      // they carried in is spent, and after that they walk it with their gear, at a walk's pace. Nobody slides uphill.
      const walk = hikeSpeed(grade, surface) * (TOUR.hike.pace[0] + (TOUR.hike.pace[1] - TOUR.hike.pace[0]) * g.ability);
      // Ground that would carry them slower than they walk is walked; once walking, they stay on foot until it is worth clipping in.
      const carries = steadySpeed(g.kind, grade, surface, r.topSpeed);
      const onFoot = carries < walk * (r.hiking ? RIDE_RULES.rideAbove : RIDE_RULES.walkBelow);
      const pull = rideAccel(g.kind, r.speed, grade, surface, 0, true, r.topSpeed);
      if (onFoot && r.speed <= walk + 0.5) {
        r.speed += clamp(Math.min(target, walk) - r.speed, -260 * dt, TOUR.hike.accel * dt);
        r.hiking = true;
      } else {
        // Losing speed to the hill is not a choice; gaining it needs the hill's help.
        if (pull < 0) r.speed = Math.max(onFoot ? Math.min(walk, r.speed) : 0, r.speed + pull * dt);
        const gain = pull > 0 ? r.accel * clamp(pull / TOUR.hike.fullPull, 0, 1) : 0;
        r.speed += clamp(target - r.speed, -260 * dt, gain * dt);
        r.hiking = false;
      }
      const ds = Math.min(r.speed * dt, room);
      if (ds < r.speed * dt) r.speed = Math.max(0, ds / dt);
      r.arc += ds;
      // Where the terrain is tighter than a carve, the turns come shorter and quicker.
      const width = this.def.confine ? this.def.confine(this.trailAt(r.arc).point) : null;
      const tight = width !== null && width < r.amplitude ? Math.max(0.55, width / r.amplitude) : 1;
      r.phase += (Math.PI * 2 * ds) / (r.wavelength * tight);
      r.blend = clamp(r.blend + (r.speed > 25 && !r.hiking ? 1.3 : -1.3) * dt, 0, 1);
      const restSide = (k % 2 === 0 ? -1 : 1) * (file ? TOUR.fileStagger : 15);
      // Start forming the waiting line on approach, but do not count somebody in while they can
      // still be almost ten metres short of their slot or crossing through another guest laterally.
      if (holding && rest - r.arc < 10) r.restSide = restSide;

      const at = this.trailAt(r.arc);
      const across = { x: -at.tangent.y, y: at.tangent.x };
      const wave = Math.sin(r.phase);
      // An unsure rider reins their turns in where it gets steep; a confident one keeps swinging.
      const steep = 1 - r.steepHold * clamp((slope.pitch - 0.55) / 0.35, 0, 1);
      let wanted = (r.bias + r.amplitude * steep * wave) * r.blend + r.restSide * (1 - r.blend);
      if (width !== null) wanted = clamp(wanted, -width, width);
      // Turns stay on rideable snow, and off the debris of a slide: a guest's own line never takes them where the Lead's did not go.
      const fair = (offset: number): boolean => {
        const spot = add(at.point, scale(across, offset));
        if (t.bonus?.stage === 'descent' && !this.bonusGroundOpen(spot)) return false;
        return rideableSpot(spot) && !(this.slideDone && pointInPolygon(spot, this.slabDebris)) && nearestObstacle(spot, r.margin) === null;
      };
      if (!fair(wanted)) wanted = fair(wanted * 0.4) ? wanted * 0.4 : 0;
      r.lateral += clamp(wanted - r.lateral, -70 * dt, 70 * dt);
      // Coming across to a new line takes a moment: where the Lead's track bends past timber or rock, stay on the snow meanwhile.
      if (!fair(r.lateral)) r.lateral = fair(r.lateral * 0.5) ? r.lateral * 0.5 : 0;
      // Count the feasible waiting position, after terrain/obstacle constraints have adjusted it.
      // Comparing with the nominal side can deadlock a regroup where that exact offset is not rideable.
      r.settled = holding && rest - r.arc < 1 && Math.abs(r.lateral - wanted) < 1.5;
      if (r.settled) gathered++;
      const before = gs.pos;
      gs.pos = add(at.point, scale(across, r.lateral));
      // Where the track doubles back or the group bunches coming in, give the rider in front room: move across, not through.
      if (r.speed > 6) {
        for (const other of taken) {
          const gap = dist(gs.pos, other);
          if (gap >= TOUR.elbowRoom) continue;
          const side = (gs.pos.x - other.x) * across.x + (gs.pos.y - other.y) * across.y >= 0 ? 1 : -1;
          const moved = r.lateral + side * (TOUR.elbowRoom - gap);
          if (!fair(moved)) continue;
          r.lateral = moved;
          gs.pos = add(at.point, scale(across, r.lateral));
        }
      }
      taken.push(gs.pos);
      const delta = sub(gs.pos, before);
      if (length(delta) > 0.02) gs.facing = turnToward(gs.facing, delta, CARVE.turnRate * dt);
      else if (r.speed < 2 && dist(s.player.pos, gs.pos) > 20) gs.facing = turnToward(gs.facing, sub(s.player.pos, gs.pos), 2 * dt);

      const wasEngaged = Math.abs(Math.sin(r.phase - (Math.PI * 2 * ds) / (r.wavelength * tight))) >= CARVE.biteAt;
      gs.carve = r.blend * clamp(Math.abs(wanted - r.bias * r.blend) / (r.amplitude * 0.6 + 0.01), 0.45, 1);
      gs.lean = clamp(-wave * gs.carve * r.depth * steep, -1, 1);
      if (!wasEngaged && Math.abs(wave) >= CARVE.biteAt && gs.carve > 0.35 && ds > 0) gs.edge++;
      gs.state = r.speed > 6 ? 'skiing' : 'waiting';
      gs.hiking = r.hiking;
      if (gs.hiking) {
        gs.lean = 0;
        gs.carve = 0;
      }

      // Falling behind is measured against the rider in front: the Lead, for whoever is first.
      // Once the pace has been pushed past a regroup point it is measured against the Lead.
      const front = k === 0 || this.pushed ? slot : this.riders[line[k - 1]].arc - TOUR.gap;
      this.stepLag(g, r, gs, holding ? 0 : front - r.arc, dt);
      if (!r.halt && g.trouble === null) g.line = holding ? (rest - r.arc < 10 ? `Waiting ${this.holdWords()}` : `Coming in ${this.holdWords()}`) : gs.hiking && r.speed > 1 ? 'Walking up your track' : 'Riding your line';
    });

    if (t.hold) {
      const was = t.hold.gathered;
      t.hold.gathered = gathered;
      t.hold.of = line.length;
      if (gathered >= line.length && was < line.length && line.length > 0 && s.phase === 'tour') this.allIn();
    }

    t.spread = line.length > 0 ? Math.max(0, lead - this.riders[line[line.length - 1]].arc) : 0;
    // Strung out is about the group itself: first guest to last, however far ahead the Lead is.
    const tail = line.length > 1 ? this.riders[line[0]].arc - this.riders[line[line.length - 1]].arc : 0;
    this.tail = tail;
    // Who is on foot, and who is still closing the gap a climb opened: neither is a group strung out by the pace.
    t.climbing = line.filter((i) => this.riders[i].hiking && this.riders[i].speed > 1).length;
    t.closingUp = line.filter((i) => !this.riders[i].hiking && this.riders[i].allow > TOUR.gap).length;
    // A gap that opens where gentle ground tips over into a pitch closes again by itself: it counts once it has lasted.
    const strung = s.phase === 'tour' && !holding && t.climbing === 0 && t.closingUp === 0 && tail > TOUR.gap * line.length + 170;
    this.strungFor = strung ? this.strungFor + dt : 0;
    if (this.strungFor > TOUR.strungGrace) t.stats.strungOutSeconds += dt;
  }

  /** Everyone has come in at a regroup point. */
  private allIn(): void {
    const t = this.t;
    const s = this.state;
    const hold = t.hold;
    if (!hold) return;
    this.pushed = false;
    this.gatheredAt = { ...hold.pos };
    if (dist(hold.pos, this.def.turn.at) < 140) this.turnGathered = true;
    if (s.phase === 'tour' && hold.name !== 'Base Lodge') t.moment = { kind: 'regroup', at: s.clock.shift, text: `Regrouped at ${hold.name}: ${hold.of} of ${hold.of} in` };
    if (this.gateId === null) return;
    const happiest = this.withGroup().sort((a, b) => t.guests[b].mood - t.guests[a].mood)[0];
    for (const i of this.withGroup()) t.guests[i].mood = clamp(t.guests[i].mood + 0.03, 0, 1);
    // A good pitch of powder behind them shows, quietly.
    const fresh = t.stats.powderTurns - this.turnsSeen;
    this.turnsSeen = t.stats.powderTurns;
    const cheerful = fresh >= 6 && t.guests[happiest].mood > 0.6 && s.clock.shift - this.lastAlertAt > 60;
    if (cheerful) this.emit({ kind: 'tour', cue: 'gathered', guestId: happiest });
    if (s.phase !== 'tour' || hold.name === 'Base Lodge') return;
    const said = cheerful ? ` ${t.guests[happiest].name.split(' ')[0]} is grinning.` : '';
    this.toast(`Everyone is in at ${hold.name}.${said}`, 'good');
  }

  private stepLag(g: TourGuest, r: Rider, gs: GuestState, lag: number, dt: number): void {
    const t = this.t;
    const s = this.state;
    if (s.phase !== 'tour' || r.halt) return;
    // Someone closing a gap is catching up. Someone flat out with the gap still opening is not. Someone walking a
    // climb with their skis on their shoulder is not being pushed past what they can ride.
    // What opened up while they were on foot is not held against them: only what opens up after it.
    r.allow = r.hiking ? Math.max(r.allow, lag) : Math.min(r.allow, Math.max(0, lag));
    lag -= r.allow;
    const growing = lag > r.lastLag - 0.02 && r.speed > r.cap * 0.85 && !r.hiking;
    r.lastLag = lag;
    // On the cat road nobody is in trouble for taking their time; in the chutes and the trees they are.
    const zone = zoneAt(gs.pos);
    const behind = lag > TOUR.lagWarn && zone !== null;
    r.lagGrowing = behind && growing ? r.lagGrowing + dt : behind ? r.lagGrowing : 0;
    if (behind && r.lagGrowing > TOUR.lagNotice) {
      g.mood = clamp(g.mood - 0.012 * dt, 0, 1);
      if (g.trouble === null) {
        this.warn(g, 'lagging', `${g.name} is falling behind`);
        g.line = 'Falling behind';
        r.lagTimer = 0;
      }
    }
    if (g.trouble !== 'lagging') return;
    if (lag < TOUR.lagClear) {
      this.clearTrouble(g);
      return;
    }
    if (!zone || (zone.kind !== 'managed' && !this.def.backcountry.includes(zone.id)) || !growing) return;
    // At a slow pace nobody is being pushed: they are behind, and closing.
    if (t.pace === 'slow') return;
    r.lagTimer += dt;
    if (r.lagTimer < TOUR.lagFall) return;
    // Pushed past what they can ride.
    const rock = this.def.features.find((f) => f.kind === 'rock' && !featureCovered(f, t.hazards) && dist(f.pos, gs.pos) < TOUR.rockRange);
    this.clearTrouble(g);
    t.stats.falls++;
    g.mood = clamp(g.mood - 0.2, 0, 1);
    this.emit({ kind: 'tour', cue: 'fall', guestId: g.id });
    if (rock) {
      const back = this.trailAt(Math.max(0, r.arc - 60));
      this.separate(g.id, 'injury', gs.pos, back.point, back.tangent, `${g.name} was rushing to catch up and hit ${rock.name}, which was not marked`);
      return;
    }
    r.mode = 'down';
    r.timer = 3.5;
    r.speed = 0;
    gs.state = 'shaken';
    gs.lean = 0;
    gs.carve = 0;
    g.line = 'Picking themselves up';
    this.log('tour', `${g.name} fell trying to catch up in ${zone.name}. Unhurt.`);
    this.toast(`${g.name} takes a tumble trying to catch up. Unhurt`, 'warn');
  }

  /** Guests who are not on the Lead's track this tick. */
  private stepOffLine(dt: number): void {
    const s = this.state;
    const t = this.t;
    t.guests.forEach((g, i) => {
      const r = this.riders[i];
      const gs = s.guests[i];
      if (r.mode === 'down') {
        r.timer -= dt;
        gs.hiking = false;
        if (r.timer <= 0) r.mode = 'trail';
        return;
      }
      // Off the track a guest slides where the ground falls away in front of them and walks where it does not:
      // back up to the line, or up to the Lead, in their boots and at a walk's pace.
      const afoot = (toward: Vec, speed: number): number => {
        const gap = dist(gs.pos, toward);
        const grade = gap > 1 ? this.gradeAlong(gs.pos, scale(sub(toward, gs.pos), 1 / gap)) : 0;
        const climbing = grade < -TOUR.hike.slideGrade;
        gs.hiking = climbing;
        return climbing ? Math.min(speed, hikeSpeed(grade, this.snow.surfaceAt(gs.pos)) * TOUR.hike.recover) : speed;
      };
      if (r.mode === 'escort') {
        const spot = sub(s.player.pos, scale(s.player.facing, 34));
        const gap = dist(gs.pos, spot);
        if (gap > 10) {
          const dir = normalize(sub(spot, gs.pos));
          gs.pos = add(gs.pos, scale(dir, Math.min(gap - 8, afoot(spot, r.topSpeed) * dt)));
          gs.facing = turnToward(gs.facing, dir, CARVE.turnRate * dt);
          gs.state = 'skiing';
        } else {
          gs.state = 'waiting';
          gs.hiking = false;
        }
        gs.lean = 0;
        gs.carve = 0;
        return;
      }
      if (r.mode !== 'free') return;
      const mover = { pos: gs.pos, facing: gs.facing, path: r.path, pathIndex: r.pathIndex };
      const done = followPath(mover, afoot(r.path[Math.min(r.pathIndex, r.path.length - 1)] ?? gs.pos, r.pathSpeed), dt);
      gs.pos = mover.pos;
      gs.facing = mover.facing;
      r.pathIndex = mover.pathIndex;
      gs.state = 'skiing';
      gs.carve = gs.hiking ? 0 : 0.5;
      gs.lean = gs.hiking ? 0 : 0.5 * Math.sin(s.clock.shift * 3 + i);
      if (gs.hiking && g.trouble === null) g.line = 'Walking back up to the line';
      if (!done) return;
      gs.hiking = false;
      if (r.pathEnd === 'rejoin') {
        r.mode = 'trail';
        r.arc = r.rejoinArc;
        r.speed = 0;
        r.lateral = 0;
        g.line = 'Back on the line';
        return;
      }
      const heading = this.headings.get(g.id) ?? { x: 0, y: 1 };
      const lure = r.lure;
      r.lure = null;
      const outcome = lure?.outcome ?? 'injury';
      const drops = r.pathEnd === 'cliff' && outcome === 'injury';
      const seen = sub(gs.pos, scale(heading, drops ? 0 : 150));
      if (drops) {
        const drop = add(gs.pos, { x: this.tourRng.range(4, 18), y: this.tourRng.range(72, 92) });
        this.separate(g.id, 'injury', drop, seen, heading, `${g.name} ${lure?.cause ?? 'left the line for untracked snow and went over a drop that was not marked'}`);
      } else if (r.pathEnd === 'cliff') {
        // Not a drop: the pocket led somewhere they could not get back from.
        const at = add(gs.pos, { x: this.tourRng.range(-14, 14), y: this.tourRng.range(6, 22) });
        this.separate(g.id, outcome, at, seen, heading, `${g.name} ${lure?.cause ?? 'left the line for untracked snow and did not come back'}`);
      } else {
        const turn = this.def.turn;
        const marked = featureCovered(this.def.features.find((f) => f.id === turn.wells) as TourFeature, t.hazards);
        const end = marked ? turn.lost : turn.well;
        this.separate(g.id, marked ? 'lost' : 'tree-well', add(gs.pos, { x: this.tourRng.range(end.dx[0], end.dx[1]), y: this.tourRng.range(end.dy[0], end.dy[1]) }), seen, heading, `${g.name} ${end.cause}`);
      }
    });
  }

  /** What tempts, confuses or stops a guest, checked while they are still riding with the group. */
  private stepTroubles(dt: number): void {
    const s = this.state;
    const t = this.t;
    if (s.phase !== 'tour' || t.order !== 'follow') {
      this.offRouteFor = 0;
      return;
    }
    const line = this.line();

    // A confident guest and an untracked pocket.
    for (const f of this.def.features) {
      if (!f.lure || featureCovered(f, t.hazards) || this.tracked.has(f.id)) continue;
      const pick = line.filter((i) => !this.riders[i].drifted && t.guests[i].confidence > 0.6 && t.guests[i].follow < 0.5 && t.guests[i].trouble === null).sort((a, b) => t.guests[b].confidence - t.guests[b].follow - (t.guests[a].confidence - t.guests[a].follow))[0];
      if (pick === undefined) continue;
      const gs = s.guests[pick];
      if (dist(gs.pos, f.lure) > TOUR.lureRange || gs.pos.y > f.lure.y - 20 || gs.pos.y < f.lure.y - 280) continue;
      if (!this.rideableLine(gs.pos, f.lure)) continue;
      const r = this.riders[pick];
      const g = t.guests[pick];
      r.drifted = true;
      r.mode = 'free';
      r.path = [f.lure, f.pos];
      r.pathIndex = 0;
      r.pathSpeed = TOUR.driftSpeed;
      r.pathEnd = 'cliff';
      r.lure = f;
      if (this.def.oneTrackPerLure) this.tracked.add(f.id);
      r.rejoinArc = r.arc;
      this.headings.set(g.id, normalize(sub(f.pos, f.lure)));
      this.warn(g, 'drifting', `${g.name} is drifting off the line toward untracked snow`);
      g.line = 'Drifting off the line';
    }

    // The turn: the fall line keeps going downhill, the tour does not.
    const turn = this.def.turn;
    if (this.laneArc !== null && this.tookTurn) {
      const candidates = line.filter((i) => !this.riders[i].turnChecked && this.riders[i].arc >= this.laneArc! - 4);
      const loosest = this.withGroup().sort((a, b) => t.guests[a].follow - t.guests[b].follow)[0];
      for (const i of candidates) {
        const r = this.riders[i];
        const g = t.guests[i];
        r.turnChecked = true;
        // Stopped and shown the turn, everybody makes it. Ridden through, the one who follows least well does not.
        if (i !== loosest || this.turnGathered || g.trouble !== null || r.arc > this.laneArc! + 30) continue;
        const gs = s.guests[i];
        const down = closestPointOnPolyline(gs.pos, turn.stray);
        const path: Vec[] = [];
        let travelled = 0;
        let from = gs.pos;
        for (let d = down.along + 40; travelled < TOUR.strayedDistance && path.length < 40; d += 40) {
          const p = this.lanePoint(d);
          travelled += dist(from, p);
          path.push(p);
          from = p;
        }
        r.mode = 'free';
        r.path = path;
        r.pathIndex = 0;
        r.pathSpeed = TOUR.strayedSpeed;
        r.pathEnd = 'strayed';
        r.rejoinArc = this.laneArc!;
        this.headings.set(g.id, normalize(sub(path[path.length - 1], path[Math.max(0, path.length - 3)])));
        this.warn(g, 'missed-turn', `${g.name} ${turn.warn}`);
        g.line = turn.line;
      }
    }

    // Off the marked line: someone careful stops rather than guess.
    this.offRouteFor = t.offRoute ? this.offRouteFor + dt : 0;
    const zone = zoneAt(s.player.pos);
    const closed = !!zone && this.shut(zone.id, s.player.pos);
    if (this.offRouteFor > 1.5 && !closed) {
      const careful = line.filter((i) => t.guests[i].confidence < 0.4 && t.guests[i].trouble === null && !this.riders[i].halt).sort((a, b) => t.guests[a].confidence - t.guests[b].confidence)[0];
      if (careful !== undefined) {
        const g = t.guests[careful];
        this.riders[careful].halt = true;
        this.warn(g, 'stopped', `${g.name} has stopped: this is not the line you marked`);
        g.line = 'Stopped: unsure of the way';
      }
    } else if (!t.offRoute) {
      for (const g of t.guests) {
        if (g.trouble !== 'stopped') continue;
        this.riders[g.id].halt = false;
        this.clearTrouble(g);
      }
    }

    // Closed terrain: the careful half will not follow the Lead under a rope.
    for (const i of line) {
      const r = this.riders[i];
      const g = t.guests[i];
      const ahead = this.trailAt(r.arc + 26).point;
      const into = zoneAt(ahead);
      const barred = !!into && this.shut(into.id, ahead) && !pointInPolygon(s.guests[i].pos, into.polygon);
      if (barred && g.confidence < 0.5 && g.trouble === null) {
        r.halt = true;
        g.trouble = 'refusing';
        g.line = `Stopped at the rope: ${into.name} is closed`;
        if (!this.refusedToast) {
          this.refusedToast = true;
          this.toast(`Some of the group have stopped at the rope: ${into.name} is closed and they will not follow you in`, 'warn');
          this.log('tour', `The careful guests stopped at the rope of ${into.name} rather than follow.`);
        }
      }
    }

    // The rope on Hourglass Timberline: nobody still above it follows a track that goes under it once the run is
    // shut, or while it is not a run for this group. Whoever is already on it rides on out.
    const bar = line.some((i) => onTimberline(this.trailAt(this.riders[i].arc + 26).point) && !onTimberline(s.guests[i].pos)) ? this.timberlineBar() : null;
    if (bar !== null) {
      for (const i of line) {
        const r = this.riders[i];
        const g = t.guests[i];
        if (g.trouble !== null || onTimberline(s.guests[i].pos) || !onTimberline(this.trailAt(r.arc + 26).point)) continue;
        r.halt = true;
        g.trouble = 'refusing';
        g.line = `Stopped at the rope: ${TIMBERLINE.name} ${bar.replace(/^which /, '')}`;
        if (!this.ropeToast) {
          this.ropeToast = true;
          this.toast(`The group has stopped at the rope: ${TIMBERLINE.name} ${bar.replace(/^which /, '')}`, 'warn');
          this.log('tour', `Guests stopped at the rope of ${TIMBERLINE.name}, ${bar}, rather than follow.`);
        }
      }
    }

    // An exposed pitch: someone careful stops above it unless the pace is slow or the group has just been gathered and shown it.
    for (const i of line) {
      const g = t.guests[i];
      const r = this.riders[i];
      if (g.confidence >= 0.4 || g.trouble !== null || r.halt) continue;
      let e = this.exposureAt(s.guests[i].pos);
      let first = true;
      // Someone has already stopped above it: the next careful rider pulls up behind them, not beside them on the lip.
      for (const j of line) {
        const above = this.stoppedAbove.get(j);
        const gap = this.riders[j].arc - r.arc;
        if (j === i || !above || !this.riders[j].halt || t.guests[j].trouble !== 'hesitating') continue;
        if (e?.id === above.id) first = false;
        if (!e && gap > 0 && gap < TOUR.queueGap && !this.balked.has(`${i}:${above.id}`)) {
          e = above;
          first = false;
        }
      }
      if (!e || this.balked.has(`${i}:${e.id}`)) continue;
      this.balked.add(`${i}:${e.id}`);
      if (t.pace === 'slow' || (this.gatheredAt && dist(this.gatheredAt, e.pos) < TOUR.briefedRange)) continue;
      r.halt = true;
      this.stoppedAbove.set(i, e);
      t.stats.hesitations++;
      // One announcement for the place: the riders who pull up behind the first are on the roster and in the warning strip.
      this.warn(g, 'hesitating', `${g.name} has stopped above ${e.name} and wants a word before going on`, first);
      g.line = `Stopped above ${e.name}`;
    }
    this.stepSlab();
  }

  private exposureAt(p: Vec): TourExposure | null {
    for (const e of this.def.exposures) if (dist(p, e.pos) < e.radius) return e;
    return null;
  }

  /**
   * Going out of bounds, and coming back. Which gate the Lead went in by decides whether the group was
   * entitled to be there; nothing decides whether it was safe.
   */
  private stepAccess(): void {
    const s = this.state;
    const t = this.t;
    const def = this.def;
    if (def.backcountry.length === 0 || s.phase !== 'tour') return;
    const gates = this.gateStates();
    const at = s.player.pos;
    const zone = zoneAt(at);
    const wild = zone && def.backcountry.includes(zone.id) ? zone : null;

    // Coming up to a gate: what the Lead can see from the rope, and whether it is open.
    for (const g of gates) {
      if (this.gateSaid.has(g.id) || wild || dist(at, g.pos) > g.radius + 70) continue;
      this.gateSaid.add(g.id);
      const name = g.name[0].toUpperCase() + g.name.slice(1);
      if (!g.open) {
        this.say('Dispatch', `${name} is ${g.why}. A closed gate stays closed: take the group another way.`, 'warn');
        this.toast(`${name} is closed`, 'warn');
        continue;
      }
      if (this.slideDone) continue;
      const truth = this.scenario.zones[g.zone].truth;
      const seen = describeSurface(truth.load, truth.weakLayer);
      s.zones[g.zone].observations.unshift({ source: 'field', text: `From the rope at the ${g.name}: ${seen}. Surface only.`, takenAt: s.clock.shift, stale: false });
      this.say('Dispatch', `${name} is open. Past the rope is ${ZONES[g.zone].name}: no control work, no sweep. From here you can see ${seen}. Going on is your call, and so is turning round.`, truth.load >= 0.6 || truth.weakLayer >= 0.65 ? 'warn' : 'info');
    }

    if (wild && !this.entered) {
      const gate = gateAt(at, wild.id, gates);
      const ok = !!gate && gate.open;
      this.entered = { zone: wild.id, ok };
      t.moment = { kind: 'drop-in', at: s.clock.shift, text: gate ? `Dropping into ${wild.name} by the ${gate.name}` : `Dropping into ${wild.name}` };
      if (!this.everEntered) {
        this.everEntered = true;
        t.stats.entry = { name: gate ? gate.name : 'the rope, away from a gate', open: ok };
        this.log('tour', ok ? `Left the operating area into ${wild.name} by the ${gate!.name}.` : gate ? `Took the group into ${wild.name} past the ${gate.name}, which was closed.` : `Took the group under the rope into ${wild.name}, away from any gate.`);
      }
    } else if (!wild && this.entered) {
      const zoneId = this.entered.zone;
      const polygon = ZONES[zoneId].polygon;
      if (!this.line().some((i) => pointInPolygon(s.guests[i].pos, polygon))) {
        this.entered = null;
        this.log('tour', `The group is out of ${ZONES[zoneId].name} and back inside the resort.`);
      }
    }
    t.committed = this.entered !== null;
  }

  /**
   * Time anyone on the tour spends in closed terrain. A slope that has just slid under them is not counted
   * against them twice, but its debris is: the flagged exit goes round it and so does a guided group.
   */
  private stepClosed(dt: number): void {
    const s = this.state;
    const t = this.t;
    if (s.phase !== 'tour') return;
    const closedAt = (p: Vec): ZoneId | null => {
      const z = zoneAt(p);
      return z && this.shut(z.id, p) ? z.id : null;
    };
    const leadIn = closedAt(s.player.pos);
    const guestsIn = this.line().some((i) => closedAt(s.guests[i].pos) !== null);
    const onDebris = this.slideDone && this.line().some((i) => pointInPolygon(s.guests[i].pos, this.slabDebris));
    // Hourglass Timberline with its gate shut, or with a group it is not for, is ground a guided group is kept off too.
    if (onDebris && !this.debrisToast) {
      this.debrisToast = true;
      this.log('tour', 'Led the group across the avalanche debris.');
      this.toast('Keep the group off the debris: the flagged exit goes round it', 'warn');
    }
    if (leadIn === null && !guestsIn && !onDebris) {
      this.inClosed = false;
      return;
    }
    t.stats.closedSeconds += dt;
    if (leadIn !== null && !this.inClosed) {
      this.inClosed = true;
      this.log('tour', `Led into ${ZONES[leadIn].name} while it was closed.`);
      this.toast(`${ZONES[leadIn].name} is closed. A guided group does not go in`, 'warn');
    }
  }

  /** A point on the way a rider who misses the turn carries on, this far along it. */
  private lanePoint(along: number): Vec {
    const way = this.def.turn.stray;
    let left = along;
    for (let i = 0; i < way.length - 1; i++) {
      const span = dist(way[i], way[i + 1]);
      if (left <= span) return lerp(way[i], way[i + 1], left / span);
      left -= span;
    }
    return { ...way[way.length - 1] };
  }

  /**
   * A loaded slope with people on it. Only ever the one slope the tour names, and only when the snow
   * on it really is unstable: nothing was done about it, or nothing could be.
   */
  private stepSlab(): void {
    const s = this.state;
    const t = this.t;
    // The booked tour's authored slab trigger is not replayed on an extra resort lap.
    if (t.bonus?.stage === 'descent') return;
    const slab = this.def.slab;
    const id = slab.zone;
    const name = ZONES[id].name;
    if (this.slideDone || s.zones[id].released || this.instabilityOf(id) < RELEASE_THRESHOLD) return;
    const inside = this.line().filter((i) => slab.inStart(s.guests[i].pos));
    const leadIn = slab.leadIn(s.player.pos);
    if (inside.length < 2 && !(inside.length === 1 && leadIn)) return;
    this.slideDone = true;
    const wasOpen = ZONES[id].kind === 'managed' ? s.zones[id].status === 'open' : !!this.entered?.ok;
    this.release(id, 'natural');
    s.zones[id].status = 'closed';
    s.zones[id].closedAt = s.clock.shift;
    this.emit({ kind: 'zone-status', zoneId: id, status: 'closed' });
    s.zones[id].observations.unshift({ source: 'result', text: 'Released under the group.', takenAt: s.clock.shift, stale: false });

    const caught = inside.sort((a, b) => Math.abs(s.guests[a].pos.x - flowLineX(id, s.guests[a].pos.y)) - Math.abs(s.guests[b].pos.x - flowLineX(id, s.guests[b].pos.y))).slice(0, slab.maxCaught);
    const free = [...slab.burials];
    const rest = (i: number): Vec => {
      let k = slab.carriedDown ? free.findIndex((spot) => spot.y > s.guests[i].pos.y + 40) : 0;
      if (k < 0) k = free.length - 1;
      return free.splice(k, 1)[0] ?? slab.burials[slab.burials.length - 1];
    };
    const cause = wasOpen ? slab.causeOpen : slab.causeClosed;
    this.log('release', `${name} released with the group on it. ${caught.length} guest${caught.length === 1 ? '' : 's'} caught.`);
    const found: Pending[] = caught.map((i) => ({
      guestId: i,
      kind: 'avalanche' as const,
      at: add(rest(i), { x: this.tourRng.range(-8, 8), y: this.tourRng.range(-6, 6) }),
      lastSeen: { ...s.guests[i].pos },
      heading: { x: 0, y: 1 },
      timer: 0,
      cause,
    }));
    for (const item of found) this.vanish(item);
    this.layExit();
    for (const i of inside) {
      if (caught.includes(i)) continue;
      const r = this.riders[i];
      r.mode = 'down';
      r.timer = 4;
      r.speed = 0;
      s.guests[i].state = 'shaken';
      t.guests[i].mood = clamp(t.guests[i].mood - 0.3, 0, 1);
      t.guests[i].line = 'Knocked down at the edge of the slide';
    }
    this.raiseAlert(found, 'avalanche');
  }

  /**
   * The slope has slid and what is left of the group is above the debris. Nobody is asked to ride through it:
   * the group gets somewhere to stand, and the part of the line that ran into the debris is moved to the
   * exit patrol flags round it.
   */
  private layExit(): void {
    const s = this.state;
    const t = this.t;
    const slab = this.def.slab;
    const zone = ZONES[slab.zone];
    const debris = zone.debrisPolygon;
    const clear = (p: Vec): boolean => this.offDebris(p);

    // Somewhere to stand: where the Lead is, or as far back up their track as it takes to be clear of the debris.
    const line = this.line();
    const front = line.length > 0 ? this.riders[line[0]].arc : 0;
    let stopArc = this.leadArc;
    let stop = { ...s.player.pos };
    for (let i = this.trail.length - 1; i >= 0 && !clear(stop) && this.arcs[i] >= front; i--) {
      stopArc = this.arcs[i];
      stop = { ...this.trail[i] };
    }

    // Keep what was ridden to get here. Everything marked below that, inside the sector, is under review.
    let head = 0;
    t.route.forEach((p, i) => {
      if (p.reached && !(pointInPolygon(p.pos, zone.polygon) && p.pos.y > stop.y - 10)) head = i;
    });
    const end = t.route.length - 1;
    const out = Math.min(end, Math.max(head + 1, t.route.findIndex((p, i) => i > head && !pointInPolygon(p.pos, zone.polygon))));
    const below = slab.rejoinBelowY;
    const low = below === null ? end : Math.min(end, Math.max(out, t.route.findIndex((p, i) => i > head && p.pos.y > below)));
    const stand = { id: this.markerId++, pos: stop, regroup: true, name: '', fixed: false, reached: true };
    const make = (seed: RouteSeed): TourState['route'][number] => ({ id: this.markerId++, pos: { ...seed.pos }, regroup: !!seed.regroup, name: seed.name ?? '', fixed: false, reached: false });
    const zones = { ...s.zones, [zone.id]: { status: 'closed' as const } };
    const settled: DebrisField[] = [...s.debris.filter((d) => d.zoneId !== zone.id), { zoneId: zone.id, kind: 'natural', polygon: debris, coverage: 1 }];
    const sound = (route: TourState['route']): boolean =>
      checkRoute({ points: route, zones, debris: settled, exitZones: slab.exitZones, start: this.def.start, end: this.def.end, backcountry: this.def.backcountry, gates: this.gateStates() }).issues.every((issue) => issue.leg < head + 1);

    // First choice is the line as marked, if it already stays off the debris. Then the shortest piece of the exit that does.
    const options: TourState['route'][] = [[...t.route.slice(0, head + 1), stand, ...t.route.slice(head + 1)]];
    for (const rejoin of below === null ? [low] : [low, out]) {
      for (let k = Math.min(slab.exitFrom, slab.exit.length - 1); k >= 0; k--) {
        const exit = slab.exit.slice(k).filter((seed) => dist(seed.pos, t.route[rejoin].pos) > 40);
        options.push([...t.route.slice(0, head + 1), stand, ...exit.map(make), ...t.route.slice(rejoin)]);
      }
    }
    const chosen = options.find(sound);
    const moved = !!chosen && chosen !== options[0];
    const next = chosen ?? options[0];
    for (const p of t.route) if (!next.includes(p)) this.gates.delete(p.id);
    t.route = next;
    this.gates.set(stand.id, stopArc);
    this.rename();
    this.refreshCheck();
    this.exitFlagged = moved;
  }

  // -------------------------------------------------------------------------
  // Someone is missing
  // -------------------------------------------------------------------------

  /** A guest drops out of sight. Nobody has noticed yet. */
  private separate(guestId: number, kind: TourIncidentKind, at: Vec, lastSeen: Vec, heading: Vec, cause: string): void {
    const item: Pending = { guestId, kind, at: { ...at }, lastSeen: { ...lastSeen }, heading: normalize(heading), timer: TOUR.noticeSeconds, cause };
    this.vanish(item);
    this.pending.push(item);
  }

  private vanish(item: Pending): void {
    const s = this.state;
    const g = this.t.guests[item.guestId];
    const r = this.riders[item.guestId];
    const gs = s.guests[item.guestId];
    this.clearTrouble(g);
    g.status = 'separated';
    g.lastSeen = { ...item.lastSeen };
    g.line = `Not with the group. Last seen: ${placeName(item.lastSeen)}`;
    r.mode = 'gone';
    r.truth = item.kind;
    r.speed = 0;
    r.halt = false;
    gs.state = 'away';
    gs.pos = { ...item.lastSeen };
    gs.lean = 0;
    gs.carve = 0;
  }

  private stepPending(dt: number): void {
    if (this.pending.length === 0) return;
    const due: Pending[] = [];
    this.pending = this.pending.filter((item) => {
      item.timer -= dt;
      if (item.timer > 0) return true;
      due.push(item);
      return false;
    });
    if (due.length > 0) this.raiseAlert(due, 'missing');
  }

  /** Moxie breaks from the back of the group, or the slide is seen: the search is on. */
  private raiseAlert(items: Pending[], kind: 'missing' | 'avalanche'): void {
    const s = this.state;
    const t = this.t;
    const wobble = (): Vec => ({ x: this.tourRng.range(-16, 16), y: this.tourRng.range(-16, 16) });
    const ids = this.addMissing(
      items.map((item) => {
        const off = this.tourRng.range(0, Math.PI * 2);
        return {
          name: t.guests[item.guestId].name,
          buried: item.at,
          scent: add(item.at, wobble()),
          alertPoint: add(item.at, { x: Math.cos(off) * 38, y: Math.sin(off) * 38 }),
        };
      }),
    );
    items.forEach((item, k) => {
      this.riders[item.guestId].personId = ids[k];
      this.headings.set(item.guestId, item.heading);
    });
    const names = items.map((item) => t.guests[item.guestId].name);
    const first = items[0];
    const slab = this.def.slab;
    const slabName = ZONES[slab.zone].name;
    const centre = kind === 'avalanche' ? { ...slab.search.centre } : add(first.lastSeen, scale(first.heading, 150));
    const radius = kind === 'avalanche' ? slab.search.radius : 250;
    if (!s.incident) s.incident = { dispatchedAt: s.clock.shift, lastKnown: { ...first.lastSeen }, searchArea: { center: centre, radius }, intel: false, reachedSearchArea: false };
    s.facts.dispatchAt = s.clock.shift;
    s.facts.tomasArrivedAt = null;
    s.clock.incident = 0;
    s.clock.incidentRunning = true;
    this.alertOrigin = { ...s.player.pos };
    this.lastAlertAt = s.clock.shift;

    const record: TourIncidentRecord = {
      kind: first.kind,
      guestIds: items.map((item) => item.guestId),
      names,
      at: s.clock.shift,
      resolvedAt: null,
      cause: first.cause,
      foundBy: [],
      heldAt: null,
      holdDelay: null,
    };
    if (this.open) {
      this.open.guestIds.push(...record.guestIds);
      this.open.names.push(...names);
    } else {
      this.open = record;
      t.incidents.push(record);
    }

    const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    const direct = s.control.owner === 'moxie';
    const text = kind === 'avalanche' ? `${slabName} has released. ${who} ${names.length === 1 ? 'is' : 'are'} under the debris.`
      : direct ? `${who} is missing from the group.` : `Moxie has broken from the back of the group. ${who} is not with it.`;
    const already = t.order === 'hold';
    if (t.alert) {
      t.alert.guestIds.push(...record.guestIds);
      t.alert.text = text;
    } else {
      t.alert = { at: s.clock.shift, guestIds: [...record.guestIds], kind, text, held: already, holdName: '' };
      if (already && this.open) {
        this.open.heldAt = t.hold?.name ?? null;
        this.open.holdDelay = 0;
      }
    }

    for (const i of this.withGroup()) t.guests[i].mood = clamp(t.guests[i].mood - (kind === 'avalanche' ? 0.3 : 0.1), 0, 1);
    if (s.phase === 'tour') this.transition('incident');
    s.player.mode = 'foot';
    s.player.hike = null;
    this.dismount();
    this.emit({ kind: 'tour', cue: 'missing', guestId: first.guestId });
    this.log('dispatch', kind === 'avalanche' ? `${slabName} released under the group: ${who} buried.` : `Moxie broke formation: ${who} missing, last seen ${placeName(first.lastSeen)}.`);
    if (direct) {
      this.say('Dispatch', kind === 'avalanche'
        ? `Slide in ${slabName}. ${who} ${names.length === 1 ? 'is' : 'are'} missing in the debris. Lead, hold the group clear. Work the search area, Moxie.`
        : `${who} is missing, last seen ${placeName(first.lastSeen)}. Lead, regroup. Moxie, sweep from the last-known area and bark at a find.`, 'warn');
    } else if (kind === 'avalanche') {
      this.say('Moxie', `Moxie has left the back of the group and is already on the debris, nose down. ${who} ${names.length === 1 ? 'is' : 'are'} not with it.`, 'dog');
      this.say('Dispatch', `Slide in ${slabName} with your group on it. ${who} ${names.length === 1 ? 'is' : 'are'} missing in the debris. Hold the rest of the group clear and search. Every guest is carrying a beacon: use the Echo Probe.`, 'warn');
    } else {
      this.say('Moxie', `Moxie has stopped sweeping and turned back uphill, nose down. The group is one short: ${who}, last seen ${placeName(first.lastSeen)}.`, 'dog');
      this.say('Dispatch', `Copy, one guest unaccounted for. Hold the rest of the group somewhere they can wait, then go back. Moxie is already working.`, 'warn');
    }
    this.moxieResume = true;
    this.stepSearchParty();
    this.dispatchTomas(first.lastSeen);
  }

  /** Where Moxie should look next, from what everybody already knows: where someone was last seen and which way they were going. */
  private pockets(): Vec[] {
    const s = this.state;
    const t = this.t;
    const out: Vec[] = [];
    const worked = s.search.markers.filter((m) => m.kind === 'cleared').map((m) => m.center);
    const fresh = (p: Vec): boolean => !worked.some((w) => dist(w, p) < MOXIE.pocketWorked);
    for (const g of t.guests) {
      const r = this.riders[g.id];
      if (r.personId === null || s.people[r.personId]?.status !== 'unlocated' || !g.lastSeen) continue;
      if (r.truth === 'avalanche') {
        const debris = this.slabDebris;
        for (const y of this.def.slab.moxieYs) {
          const p = { x: flowLineX(this.def.slab.zone, y) - 6, y };
          if (pointInPolygon(p, debris) && fresh(p) && !out.some((o) => dist(o, p) < 40)) out.push(p);
        }
        continue;
      }
      const heading = this.headings.get(g.id) ?? { x: 0, y: 1 };
      for (const d of [120, 300, 480]) {
        const p = add(g.lastSeen, scale(heading, d));
        if (fresh(p)) out.push(p);
      }
    }
    const from = s.moxie.pos;
    return out.sort((a, b) => dist(a, from) - dist(b, from));
  }

  /** Moxie ranges out on her own whenever there is still somebody to find and she is free to look. */
  private stepSearchParty(): void {
    if (!this.moxieResume || this.state.control.owner === 'moxie') return;
    const s = this.state;
    const m = s.moxie;
    const missing = s.people.filter((p) => p.status === 'unlocated').length;
    if (s.phase !== 'incident' || missing === 0) {
      this.moxieResume = false;
      return;
    }
    if (s.patient && !s.patient.stabilized) return;
    if (m.state === 'ranging' || m.state === 'clue' || m.state === 'interest' || m.state === 'alert') {
      this.moxieResume = false;
      return;
    }
    if (m.state === 'recovering' || m.stamina < MOXIE.minToSend) {
      if (m.state === 'heel') m.cue = 'Catching her breath before she ranges again';
      return;
    }
    this.moxieResume = false;
    if (!resumeMoxie(m, this.moxieBrain, this.pockets())) {
      this.say('Moxie', 'Moxie has worked everywhere she can think of. Send her somewhere new, or work it with the Echo Probe.', 'dog');
      return;
    }
    m.cue = 'Off the back of the group, nose down';
    s.facts.moxieResumes++;
    this.emit({ kind: 'moxie', cue: 'resume' });
  }

  private guestOf(personId: number): TourGuest | null {
    const i = this.riders.findIndex((r) => r.personId === personId);
    return i >= 0 ? this.t.guests[i] : null;
  }

  private isSurfaceGuest(personId: number): boolean {
    const rider = this.riders.find((r) => r.personId === personId);
    return rider?.truth === 'lost' || rider?.truth === 'injury';
  }

  private stepIncident(dt: number): void {
    const s = this.state;
    const t = this.t;
    if (s.phase !== 'incident') return;
    this.stepBuried(dt);

    // The guests wait for a word. If none comes, they stop where they are and wonder.
    const alert = t.alert;
    if (alert) {
      alert.holdName = this.holdTarget().name;
      if (!alert.held && t.order === 'hold') alert.held = true;
      const left = this.alertOrigin ? dist(this.alertOrigin, s.player.pos) : 0;
      if (!alert.held && (s.clock.shift - alert.at > TOUR.holdGrace || left > 90)) {
        const target = this.holdTarget();
        this.setHold(target.name, target.arc, target.gate);
        alert.held = true;
        for (const i of this.withGroup()) t.guests[i].mood = clamp(t.guests[i].mood - 0.08, 0, 1);
        this.log('tour', 'Nobody told the group where to wait. They stopped on their own.');
        this.toast('The group has stopped on its own: nobody told them where to wait', 'warn');
      }
    }
    for (const i of this.withGroup()) {
      t.stats.waitSeconds += dt / Math.max(1, this.withGroup().length);
      t.guests[i].mood = clamp(t.guests[i].mood - 0.0015 * dt, 0, 1);
    }

    // What the Lead can now see or has in hand.
    for (const g of t.guests) {
      const r = this.riders[g.id];
      if (r.personId === null) continue;
      const person = s.people[r.personId];
      if (!person) continue;
      if (g.status === 'separated' && person.status === 'located') {
        g.status = 'located';
        g.line = person.locatedBy === 'moxie' ? "Located: inside Moxie's alert area" : 'Located: Echo Probe strike';
        if (this.open) this.open.foundBy.push(person.locatedBy ?? 'probe');
      }
      if (person.excavated && g.incident === null) {
        g.incident = r.truth;
        g.line = 'Out of the snow: needs stabilising';
        this.emit({ kind: 'tour', cue: 'found', guestId: g.id });
        continue;
      }
      if (person.excavated || (r.truth !== 'lost' && r.truth !== 'injury')) continue;
      if (s.control.owner === 'moxie' && person.status === 'unlocated') continue;
      const at = this.missingAt(r.personId);
      if (!at) continue;
      const range = person.status === 'located' ? TOUR.sightAfterAlert : TOUR.sight;
      if (dist(at, s.player.pos) > range) continue;
      if (r.truth === 'lost') {
        if (r.mode !== 'gone') continue;
        if (g.status === 'separated' && this.open) this.open.foundBy.push('lead');
        g.status = 'located';
        g.incident = 'lost';
        g.line = 'Found: cold, embarrassed, unhurt';
        // On their feet in plain sight: nothing left for the probe or the dog to find.
        person.excavated = true;
        this.forgetStrike(r.personId);
        r.mode = 'out';
        const gs = s.guests[g.id];
        gs.pos = { ...at };
        gs.state = 'waiting';
        gs.facing = normalize(sub(s.player.pos, at));
        this.emit({ kind: 'tour', cue: 'found', guestId: g.id });
        this.say('Dispatch', `You have eyes on ${g.name}: on their feet and waving. Bring them back to the group.`, 'good');
      } else {
        if (s.patient) continue;
        if (g.status === 'separated' && this.open) this.open.foundBy.push('lead');
        const patient = this.raisePatient(r.personId, at);
        if (!patient) continue;
        g.status = 'located';
        g.incident = 'injury';
        g.line = 'Hurt: needs stabilising';
        this.forgetStrike(r.personId);
        this.emit({ kind: 'tour', cue: 'found', guestId: g.id });
        this.log('rescue', `Found ${g.name} hurt. Condition: ${patient.condition}.`);
        this.say('Dispatch', `You have ${g.name}: down and hurt, condition ${patient.condition.toLowerCase()}. Stabilise before anyone moves them. Tomas is bringing the sled.`, 'warn');
      }
    }

    this.stepSearchParty();
    this.tryClose();
  }

  /** The search is over when everyone reported missing is back with the group or on Tomas's sled. */
  private tryClose(): void {
    const s = this.state;
    const t = this.t;
    if (s.phase !== 'incident' || s.people.length === 0) return;
    if (s.people.some((p) => p.status !== 'rescued') || s.patient) return;
    if (t.guests.some((g) => g.status === 'awaiting-rescue' && !t.transport?.guestIds.includes(g.id))) return;
    if (this.open) this.open.resolvedAt = s.clock.shift;
    this.open = null;
    this.clearMissing();
    for (const r of this.riders) r.personId = null;
    t.alert = null;
    this.alertOrigin = null;
    s.clock.incidentRunning = false;
    s.moxie.state = 'heel';
    s.moxie.target = null;
    this.moxieBrain.auto = false;
    this.moxieBrain.alertId = null;
    this.transition('tour');
    s.player.mode = 'ski';
    this.mount();
    if (s.tomas.state === 'responding' || s.tomas.state === 'on-scene') {
      s.tomas.state = 'posted';
      s.tomas.path = [];
      s.tomas.status = `Standing by near ${placeName(s.tomas.pos)}`;
    }
    this.toast(this.withGroup().length > 0 ? 'Back to the group. Call Follow Me when you are ready to go on' : 'Everyone on the hill is accounted for', 'good');
    if (this.slideDone && !this.exitSaid && this.withGroup().length > 0) {
      this.exitSaid = true;
      const slab = this.def.slab;
      const slabName = ZONES[slab.zone].name;
      const way = this.exitFlagged ? slab.exitSay : 'Your marked line stays clear of it: carry on down that';
      this.say('Tomas', `${slabName} stays closed behind the slide, and nobody crosses the debris. ${way}.`, 'info');
      this.log('tour', this.exitFlagged ? slab.exitLog : `The marked line out of ${slabName} was already clear of the debris.`);
    }
  }

  protected override afterStabilized(patient: PatientState, rescued: number, total: number): void {
    const s = this.state;
    const g = this.guestOf(patient.personId);
    if (g) {
      g.status = 'awaiting-rescue';
      g.line = 'Stable: waiting for Tomas and the sled';
    }
    const others = s.people.filter((p) => p.status !== 'rescued');
    if (others.length > 0) {
      s.patient = null;
      this.forgetStrike(patient.personId);
      this.log('rescue', `${patient.name} stabilised and sheltered. ${rescued} of ${total} accounted for.`);
      this.say('Dispatch', `${patient.name} is stable and sheltered. ${others.length === 1 ? 'One more is' : `${others.length} more are`} still out there: keep going.`, 'good');
      this.toast(`${rescued} of ${total} found`, 'good');
      this.moxieResume = s.people.some((p) => p.status === 'unlocated');
      return;
    }
    const near = s.tomas.state === 'on-scene' && dist(s.tomas.pos, s.player.pos) < TOUR.handoverRange;
    this.log('rescue', `${patient.name} stabilised. Waiting on Tomas for the sled.`);
    this.say('Dispatch', `${patient.name} is stable.${total > 1 ? ' All accounted for.' : ''} ${near ? 'Tomas is with you: hand over and he will take the sled to the Base Aid Station.' : 'Tomas is on his way with the sled. Hand over when he reaches you.'}`, 'good');
  }

  // -------------------------------------------------------------------------
  // Tomas, the sled and the snowcat
  // -------------------------------------------------------------------------

  private dispatchTomas(to: Vec): void {
    const s = this.state;
    const tm = s.tomas;
    if (tm.state === 'transport') {
      this.tomasQueued = { ...to };
      return;
    }
    if (tm.state === 'responding' || tm.state === 'on-scene') return;
    const parked = this.t.parkedSled;
    if (parked && dist(tm.pos, parked.pos) > TOUR.parkedReach) {
      // Already off the snowmobile and out on the hill: he walks.
      s.facts.tomasFrom = placeName(tm.pos);
      tm.path = [];
      tm.state = 'on-scene';
      tm.zoneId = null;
      tm.status = 'On foot, coming to you';
      this.say('Tomas', `On foot from ${placeName(tm.pos)}, coming to you. The snowmobile is still at ${parked.name}.`, 'info');
      return;
    }
    this.t.parkedSled = null;
    const from = nearestNode(tm.pos, 'snowmobile');
    const ride = this.sledRoute(from, to);
    s.facts.tomasFrom = NODE_NAMES[from];
    tm.path = ride.points;
    tm.pathIndex = 0;
    tm.state = 'responding';
    tm.zoneId = null;
    tm.post = ride.goal;
    tm.status = `Responding from ${NODE_NAMES[from]} with the sled`;
    const onFoot = dist(NODES[ride.goal], to) > 220 ? ` The sled goes as far as ${NODE_NAMES[ride.goal]}. I am on foot from there.` : '';
    this.say('Tomas', `Responding from ${NODE_NAMES[from]} with the sled.${onFoot}`, 'info');
  }

  /**
   * The sled's way toward a spot: along tracks a snowmobile can ride, to the nearest place on them it can
   * actually get to. The traverse across a sector is not ridden while that sector is closed or has slid.
   */
  private sledRoute(from: NodeId, to: Vec): { goal: NodeId; points: Vec[] } {
    const s = this.state;
    const avoid = new Set<string>();
    for (const e of EDGES) {
      if (!e.zoneId) continue;
      const z = s.zones[e.zoneId];
      if (z.status !== 'open' || z.released) avoid.add(e.id);
    }
    const nodes = (Object.keys(NODES) as NodeId[]).filter((id) => EDGES.some((e) => edgeAllows(e, 'snowmobile') && (e.a === id || e.b === id))).sort((a, b) => dist(NODES[a], to) - dist(NODES[b], to));
    for (const goal of nodes) {
      const route = findRoute(from, goal, 'snowmobile', avoid);
      if (route) return { goal, points: route.points };
    }
    return { goal: from, points: [{ ...NODES[from] }] };
  }

  private awaiting(): TourGuest[] {
    const t = this.t;
    return t.guests.filter((g) => g.status === 'awaiting-rescue' && !(t.transport && t.transport.carrier !== 'delivered' && t.transport.guestIds.includes(g.id)));
  }

  private handover(): Result {
    const s = this.state;
    const t = this.t;
    const patient = s.patient;
    const waiting = this.awaiting();
    if (waiting.length === 0) return no('Nobody to hand over');
    const lead = patient ? this.guestOf(patient.personId) : waiting[0];
    const vitality = patient?.vitality ?? VITALITY.start * 0.7;
    this.carried = { personId: -1, name: lead?.name ?? waiting[0].name, pos: { ...s.tomas.pos }, vitality, condition: conditionOf(vitality), stabilizeStep: TUNING.stabilizeSteps, stabilized: true, carrier: 'sled' };
    const names = waiting.map((g) => g.name);
    t.transport = {
      guestIds: waiting.map((g) => g.id),
      names,
      carrier: 'sled',
      to: 'aid',
      pos: { ...(patient?.pos ?? s.tomas.pos) },
      facing: { x: 0, y: 1 },
      condition: this.carried.condition,
      outfit: lead?.outfit ?? 0,
      hauling: false,
      startedAt: s.clock.shift,
      deliveredAt: null,
    };
    for (const g of waiting) g.line = 'On the sled with Tomas';
    s.patient = null;
    this.catCarrying = false;
    this.planTransport();
    this.emit({ kind: 'tour', cue: 'handover' });
    const rest = names.length > 1 ? ` The follow-up team brings ${names.slice(1).join(' and ')} behind him.` : '';
    this.log('evac', `${names[0]} handed over to Tomas for the Base Aid Station.${rest}`);
    const way = t.transport.hauling && t.parkedSled ? `The snowmobile cannot get in here: I pull the sled out by hand to ${t.parkedSled.name}, then ride down to the Base Aid Station.` : 'Taking the sled to the Base Aid Station.';
    this.say('Tomas', `I have ${names[0].split(' ')[0]}. ${way} Go and look after your group.`, 'good');
    this.tryClose();
    return OK;
  }

  /** Tomas heads for the snowcat if Ines is bringing it, or all the way to the aid station if not. */
  private planTransport(): void {
    const s = this.state;
    const t = this.t;
    const tm = s.tomas;
    if (!t.transport || t.transport.carrier !== 'sled') return;
    const parked = t.parkedSled;
    if (parked && dist(tm.pos, parked.pos) > TOUR.parkedReach) {
      t.transport.hauling = true;
      tm.path = [{ ...parked.pos }];
      tm.pathIndex = 0;
      tm.state = 'transport';
      tm.zoneId = null;
      tm.status = `Pulling the sled out by hand to the snowmobile at ${parked.name}`;
      return;
    }
    t.transport.hauling = false;
    t.parkedSled = null;
    const cat = s.cat;
    const toCat = (cat.state === 'enroute' || cat.state === 'waiting') && !this.catCarrying;
    const goal: NodeId = toCat ? cat.at : 'aid';
    const from = nearestNode(tm.pos, 'snowmobile');
    const route = findRoute(from, goal, 'snowmobile');
    t.transport.to = toCat ? 'cat' : 'aid';
    tm.path = route ? route.points : [{ ...NODES[goal] }];
    tm.pathIndex = 0;
    tm.state = 'transport';
    tm.zoneId = null;
    tm.post = goal;
    tm.status = toCat ? `Sledding the patient to the snowcat at ${NODE_NAMES[goal]}` : 'Sledding the patient to the Base Aid Station';
  }

  private stepTransport(dt: number): void {
    const s = this.state;
    const t = this.t;
    const tr = t.transport;
    const tm = s.tomas;
    const cat = s.cat;

    // Ines driving up to the pickup, or down with a patient aboard.
    if (cat.state === 'enroute') {
      const arrived = followPath(cat, this.catCarrying ? EVAC.catDriveSpeed : TOUR.catSpeed, dt);
      cat.remaining = remainingPath(cat);
      if (this.catCarrying) {
        cat.status = `Driving the patient down: ${metresText(cat.remaining)} to the Base Aid Station`;
        if (arrived) {
          cat.state = 'parked';
          cat.at = 'aid';
          cat.status = 'Snowcat at the Base Aid Station';
          this.catCarrying = false;
          this.delivered('snowcat');
        }
      } else {
        cat.status = `Rolling: ${metresText(cat.remaining)} to ${NODE_NAMES[cat.at]}`;
        if (arrived) {
          cat.state = 'waiting';
          cat.status = `Waiting at ${NODE_NAMES[cat.at]}`;
          s.facts.cat.arrivedAt = s.clock.shift;
          this.emit({ kind: 'vehicle', what: 'cat-arrived' });
          this.say('Ines', `At ${NODE_NAMES[cat.at]}. Bring the sled to me.`, 'good');
        }
      }
    }

    if (!tr || tr.carrier === 'delivered' || !this.carried) return;
    drainPatient(this.carried, s.weather, dt);
    tr.condition = this.carried.condition;

    if (tr.carrier === 'snowcat') {
      tr.pos = { ...cat.pos };
      tr.facing = { ...cat.facing };
      return;
    }
    if (tm.state !== 'transport') return;
    const arrived = followPath(tm, tr.hauling ? TOUR.haulSpeed : TOUR.sledSpeed, dt);
    tr.pos = sub(tm.pos, scale(tm.facing, 40));
    tr.facing = { ...tm.facing };
    if (!arrived) return;
    if (tr.hauling) {
      // Back at the snowmobile: hitch the sled and ride.
      t.parkedSled = null;
      this.planTransport();
      return;
    }
    if (tr.to === 'aid') {
      this.delivered('sled');
      return;
    }
    if (cat.state !== 'waiting') {
      tm.status = `At ${NODE_NAMES[cat.at]} with the sled, waiting for the snowcat`;
      return;
    }
    // Into the cat: Ines drives, Tomas is free again.
    const route = findRoute(cat.at, 'aid', 'snowcat');
    tr.carrier = 'snowcat';
    this.carried.carrier = 'snowcat';
    this.catCarrying = true;
    // Ines pulls up in the marked bay on the approach, as the machine always does: the patient is handed over at the door from there.
    cat.path = endAtAidBay(route ? route.points.slice(1) : []);
    cat.pathIndex = 0;
    cat.state = 'enroute';
    cat.remaining = route ? Math.max(0, route.length - AID_UNLOAD.setback) : 0;
    s.facts.cat.loadedAt = s.clock.shift;
    s.facts.cat.loadedWhere = NODE_NAMES[cat.at];
    cat.at = 'aid';
    for (const id of tr.guestIds) t.guests[id].line = 'In the snowcat with Ines';
    this.emit({ kind: 'vehicle', what: 'cat-loaded' });
    this.log('evac', `Tomas loaded the patient into the snowcat at ${s.facts.cat.loadedWhere}.`);
    this.say('Ines', 'Patient is aboard and warm. I am driving them down to the Base Aid Station.', 'good');
    this.freeTomas(`Standing by at ${s.facts.cat.loadedWhere}`);
  }

  private freeTomas(status: string): void {
    const tm = this.state.tomas;
    tm.state = 'posted';
    tm.path = [];
    tm.status = status;
    if (this.tomasQueued) {
      const to = this.tomasQueued;
      this.tomasQueued = null;
      this.dispatchTomas(to);
    }
  }

  private delivered(mode: 'sled' | 'snowcat'): void {
    const s = this.state;
    const t = this.t;
    const tr = t.transport;
    if (!tr || tr.carrier === 'delivered') return;
    tr.carrier = 'delivered';
    tr.deliveredAt = s.clock.shift;
    tr.pos = { ...NODES.aid };
    for (const id of tr.guestIds) {
      t.guests[id].status = 'handed-off';
      t.guests[id].line = 'Handed off at the Base Aid Station';
      this.riders[id].mode = 'out';
    }
    s.facts.evacMode = mode;
    s.facts.deliveredAt = s.clock.shift;
    this.emit({ kind: 'delivered', mode });
    this.emit({ kind: 'tour', cue: 'handoff' });
    const who = tr.names.join(' and ');
    this.log('evac', `${who} handed off at the Base Aid Station by ${mode === 'sled' ? 'Tomas and the sled' : 'snowcat'}. Condition: ${tr.condition}.`);
    this.say(mode === 'sled' ? 'Tomas' : 'Ines', `${who} ${tr.names.length === 1 ? 'is' : 'are'} with the Base Aid Station. Condition ${tr.condition.toLowerCase()}. Handed off.`, 'good');
    this.carried = null;
    if (mode === 'sled') this.freeTomas('Standing by at the Base Aid Station');
  }

  override checkCallSnowcat(): string | null {
    const s = this.state;
    const t = this.t;
    if (s.phase === 'briefing' || s.phase === 'muster') return 'Ines holds the cat until there is a patient';
    const cat = s.cat;
    if (this.catCarrying) return 'Already driving a patient down';
    if (cat.state === 'enroute') return `Already rolling: ${metresText(cat.remaining)} to go`;
    if (cat.state === 'waiting') return `Already waiting at ${NODE_NAMES[cat.at]}`;
    const moving = t.transport && t.transport.carrier === 'sled';
    if (!s.patient && !s.search.strike && this.awaiting().length === 0 && !moving) {
      return s.phase === 'incident' ? 'The snowcat rolls once a location is confirmed' : 'Ines holds the cat until there is a patient';
    }
    return null;
  }

  override callSnowcat(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkCallSnowcat();
    if (reason) return no(reason);
    const s = this.state;
    const t = this.t;
    const cat = s.cat;
    const where = t.transport && t.transport.carrier === 'sled' ? s.tomas.pos : (s.patient?.pos ?? s.player.pos);
    const pickup = nearestNode(where, 'snowcat');
    const from = cat.at;
    const route = findRoute(from, pickup, 'snowcat');
    s.facts.cat.calledAt = s.clock.shift;
    s.facts.cat.from = from;
    s.facts.cat.routeLength = route?.length ?? 0;
    cat.at = pickup;
    this.emit({ kind: 'vehicle', what: 'cat-called' });
    if (!route || route.length < 30) {
      cat.state = 'waiting';
      cat.status = `Waiting at ${NODE_NAMES[pickup]}`;
      this.say('Ines', `Already at ${NODE_NAMES[pickup]}. Bring the sled to me.`, 'good');
    } else {
      cat.state = 'enroute';
      cat.path = [...route.points.slice(1)];
      cat.pathIndex = 0;
      cat.remaining = route.length;
      cat.status = `Rolling to ${NODE_NAMES[pickup]}`;
      this.say('Ines', `Rolling from ${NODE_NAMES[from]}. ${metresText(route.length)} to ${NODE_NAMES[pickup]}.`, 'info');
    }
    this.log('evac', `Snowcat called to ${NODE_NAMES[pickup]} from ${NODE_NAMES[from]}.`);
    this.planTransport();
    return OK;
  }

  // -------------------------------------------------------------------------
  // The interact key
  // -------------------------------------------------------------------------

  private lostNear(): TourGuest | null {
    const s = this.state;
    for (const g of this.t.guests) {
      if (g.status === 'located' && g.incident === 'lost' && dist(s.guests[g.id].pos, s.player.pos) < TOUR.rejoinRange) return g;
    }
    return null;
  }

  override currentInteraction(): Interaction | null {
    const s = this.state;
    if (!this.leadAcceptsInput() || s.phase === 'briefing' || s.phase === 'debrief' || s.phase === 'muster') return null;
    const bonus = this.t.bonus;
    if (bonus?.stage === 'transfer') {
      if (!bonus.liftId || this.nearbyLift() !== bonus.liftId || this.transfer?.boarding) return null;
      const action = this.liftInteraction();
      if (action?.ok && bonus.gathered < bonus.total) return { ...action, ok: false, reason: `Headcount: ${bonus.gathered} of ${bonus.total} in the loading area` };
      return action;
    }
    if (s.phase === 'incident') {
      const lost = this.lostNear();
      if (lost) return { id: 'rejoin', label: `Bring ${lost.name} back to the group`, ok: true, reason: '' };
      const waiting = this.awaiting();
      const stable = !s.patient || s.patient.stabilized;
      if (waiting.length > 0 && stable && !s.people.some((p) => p.status !== 'rescued')) {
        const who = s.patient?.name ?? waiting[0].name;
        const tm = s.tomas;
        const label = `Hand ${who} over to Tomas`;
        if (tm.state !== 'on-scene' || dist(tm.pos, s.player.pos) > TOUR.handoverRange) return { id: 'handover', label, ok: false, reason: tm.state === 'transport' ? 'Tomas is still on his last run' : 'Tomas is still on his way with the sled' };
        if (s.patient && dist(s.patient.pos, s.player.pos) > TOUR.handoverRange) return { id: 'handover', label, ok: false, reason: `Stay with ${who}` };
        return { id: 'handover', label, ok: true, reason: '' };
      }
    }
    const base = super.currentInteraction();
    return base && (base.id === 'mount' || base.id === 'dismount' || base.id === 'board-lift') ? null : base;
  }

  override interact(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const action = this.currentInteraction();
    if (action?.ok && action.id === 'rejoin') return this.rejoin();
    if (action?.ok && action.id === 'handover') return this.handover();
    if (action?.ok && action.id === 'board-lift' && this.transfer) {
      const result = super.interact();
      if (!result.ok) return result;
      const transfer = this.transfer;
      transfer.boarding = true;
      for (const guest of this.t.guests) {
        this.liftNetwork.join(transfer.id, `tour:${guest.id}`);
        guest.line = `Waiting to board ${LIFTS[transfer.id].name}`;
      }
      this.t.bonus!.note = `Headcount complete. Boarding ${LIFTS[transfer.id].name}.`;
      this.say('Lead', this.t.bonus!.note, 'good');
      return result;
    }
    return super.interact();
  }

  override cancelLiftQueue(): boolean {
    if (this.transfer?.departed) return false;
    const left = super.cancelLiftQueue();
    if (left && this.transfer) {
      this.transfer.boarding = false;
      for (const guest of this.t.guests) this.liftNetwork.cancel(`tour:${guest.id}`);
    }
    return left;
  }

  private rejoin(): Result {
    const s = this.state;
    const g = this.lostNear();
    if (!g) return no('Nobody here to bring back');
    const r = this.riders[g.id];
    g.status = 'with-group';
    g.line = 'With you, heading back to the group';
    g.mood = clamp(g.mood - 0.1, 0, 1);
    r.mode = 'escort';
    if (r.personId !== null) {
      const person = s.people[r.personId];
      person.status = 'rescued';
      person.excavated = true;
      this.forgetStrike(r.personId);
    }
    const stillOut = s.people.some((p) => p.status === 'unlocated');
    if (s.moxie.state === 'alert' || (!stillOut && s.moxie.state !== 'recovering')) {
      s.moxie.state = 'heel';
      s.moxie.target = null;
      this.moxieBrain.alertId = null;
      this.moxieBrain.auto = false;
    }
    this.emit({ kind: 'tour', cue: 'rejoined', guestId: g.id });
    this.log('rescue', `${g.name} found unhurt and brought back to the group.`);
    this.say('Dispatch', `Copy, ${g.name} is back with you and unhurt.`, 'good');
    this.moxieResume = stillOut;
    this.tryClose();
    return OK;
  }

  // -------------------------------------------------------------------------
  // HUD queries
  // -------------------------------------------------------------------------

  override abilities(droneTarget: ZoneId | null = null): AbilityStatus[] {
    const list = super.abilities(droneTarget);
    if (!this.leadAcceptsInput()) return list;
    const cannon = list.find((a) => a.id === 'ridge-cannon');
    if (cannon) {
      const reason = this.checkCannon(this.def.controlZone);
      cannon.ok = reason === null && !this.state.paused;
      cannon.reason = this.state.paused ? 'Paused' : (reason ?? '');
    }
    return list;
  }

  // -------------------------------------------------------------------------
  // Time
  // -------------------------------------------------------------------------

  override step(dt: number): void {
    const s = this.state;
    if (s.paused || s.phase === 'debrief') return;
    let remaining = Math.min(dt, 0.5);
    while (remaining > 1e-6) {
      const slice = Math.min(remaining, TUNING.maxStep);
      if (s.phase === 'briefing') this.plan(slice);
      else this.tick(slice);
      remaining -= slice;
      if (this.state.phase === 'debrief') break;
    }
  }

  /** The plan: no clock runs, but the cannon crew resets, Tomas travels and rechecks, and a slide runs out. */
  private plan(dt: number): void {
    const s = this.state;
    s.cannonCooldown = Math.max(0, s.cannonCooldown - dt);
    this.stepTomas(dt);
    this.stepDrone(dt);
    this.stepSlides(dt);
    this.checkAge += dt;
    if (this.checkAge > 0.4) this.refreshCheck();
  }

  protected override stepTomas(dt: number): void {
    const tm = this.state.tomas;
    if (tm.state === 'transport') return;
    if (this.stepGroupWatch(dt)) return;
    const was = tm.state;
    super.stepTomas(dt);
    if (was === 'responding' && tm.state === 'on-scene') this.t.parkedSled = { pos: { ...tm.pos }, name: placeName(tm.pos) };
    tm.status = tm.status.replace('On the debris, coming to you', 'On foot, coming to you with the sled').replace('With you on the debris', 'With you').replace('Sweeping the debris', 'With you');
  }

  protected override tick(dt: number): void {
    const s = this.state;
    const t = this.t;
    s.clock.shift += dt;
    s.clock.phaseElapsed += dt;
    const priorWeather = s.weather.label;
    s.weather = this.changingWeather.sample(s.clock.shift);
    if (priorWeather !== s.weather.label && t.bonus && (t.bonus.stage === 'transfer' || t.bonus.stage === 'descent')) {
      this.emit({ kind: 'weather', weather: s.weather });
      this.say('Dispatch', `${s.weather.label} on the mountain. Visibility ${Math.round(s.weather.visibility * 100)}%. Check the lift board before committing to a route.`, 'info');
    }
    if (s.clock.incidentRunning && s.clock.incident !== null) s.clock.incident += dt;
    s.cannonCooldown = Math.max(0, s.cannonCooldown - dt);
    s.search.pingCooldown = Math.max(0, s.search.pingCooldown - dt);
    s.search.digCooldown = Math.max(0, s.search.digCooldown - dt);

    if (t.bonus?.stage === 'transfer' && this.transfer) {
      this.stepBonusTransfer(dt);
      this.stepTomas(dt);
      this.stepSlides(dt);
      return;
    }
    if (t.bonus?.stage === 'tow-top' && this.transfer) {
      const tr = this.transfer;
      const issue = liftTerrainIssue(tr.id, s.zones, this.bonusTerrain, s.debris);
      if (issue) {
        this.reclaimLeadForTransition(true);
        t.bonus.stage = 'transfer';
        t.bonus.note = `${issue}. Patrol is bringing everyone back to the lower terminal.`;
        tr.recovering = true;
        this.say('Dispatch', t.bonus.note, 'warn');
        this.stepBonusTransfer(dt);
        return;
      }
    }
    if (t.bonus?.stage === 'summit' || t.bonus?.stage === 'tow-top') {
      this.stepLifts(dt);
      this.driveInactiveLead(dt);
      this.stepSweep(dt);
      return;
    }
    if (t.bonus?.stage === 'descent') this.stepLifts(dt);

    const descending = s.phase === 'tour' || s.phase === 'incident';
    if (descending) {
      t.clock += dt;
      if (s.control.owner === 'lead') {
        this.dogContinue = false;
        this.stalledLeadAt = null;
      }
      this.driveInactiveLead(dt);
      this.moveLead(dt);
      this.stepChannel(dt);
      this.stepMarkers();
      this.stepRiders(dt);
      this.stepOffLine(dt);
      this.stepAccess();
      this.stepTroubles(dt);
      this.stepPending(dt);
      this.stepIncident(dt);
      this.stepClosed(dt);
      this.stepTimberlineRope();
      this.stepFlow(dt);
    } else this.driveInactiveLead(dt);
    this.holdGuestsAtTimberlineRope();
    this.stepTomas(dt);
    this.stepTransport(dt);
    this.stepDrone(dt);
    this.stepSlides(dt);
    this.stepSweep(dt);
    this.stepPatient(dt);
    if (descending) this.stepArrivals();
    for (const id of Object.keys(ZONES) as ZoneId[]) s.zones[id].guestsInside = countGuestsIn(s.guests, id);
    this.checkAge += dt;
    if (this.checkAge > 0.4) this.refreshCheck();
    this.refreshCounts();

    if (this.wrapTimer >= 0) {
      this.wrapTimer -= dt;
      if (this.wrapTimer < 0) this.finishTour();
    }
  }

  /** Moxie: behind the last guest when all is well, stopped and watching when someone is in trouble, searching when someone is gone. */
  private stepSweep(dt: number): void {
    const s = this.state;
    const t = this.t;
    const m = s.moxie;
    let anchor = s.player.pos;
    let facing = s.player.facing;
    let cue: string | null = null;
    if (s.phase !== 'incident' && s.control.owner === 'lead') {
      const line = this.line();
      const rear = line.length > 0 ? line[line.length - 1] : -1;
      const watched = t.warnings.length > 0 ? t.guests[t.warnings[0].guestId] : null;
      if (t.bonus?.stage === 'summit' || t.bonus?.stage === 'tow-top') {
        cue = 'Waiting with the group at the lift';
      } else if (s.phase === 'muster') {
        const rows = musterRows(t.guests.length);
        facing = this.musterDir;
        anchor = sub(s.player.pos, scale(facing, MUSTER.first + rows * MUSTER.row - 38));
        cue = 'Sitting behind the last guest';
      } else if (watched && m.state === 'heel') {
        // Hold her where she is, looking at whoever worries her.
        const look = normalize(sub(s.guests[watched.id].pos, m.pos));
        const side = { x: -look.y, y: look.x };
        anchor = sub(add(m.pos, scale(look, 44)), scale(side, 26));
        facing = look;
        m.facing = look;
        cue = `Stopped at the rear, watching ${watched.name.split(' ')[0]}`;
      } else if (rear >= 0) {
        anchor = s.guests[rear].pos;
        facing = s.guests[rear].facing;
        cue = 'Sweeping behind the last guest';
      } else {
        cue = 'With you';
      }
    }
    this.stepMoxieControl(dt, {
        playerPos: anchor,
        playerFacing: facing,
        playerMode: 'foot',
        catPos: s.cat.pos,
        truth: this.moxieTruth(),
        emit: (e) => this.emit(e),
        say: (text) => this.say('Moxie', s.control.owner === 'lead' ? text.replace('Check it with the Echo Probe.', 'Go to her: someone is in there.') : text, 'dog'),
        mark: (kind, center, radius, label, personId) => this.addMarker(kind, center, radius, label, undefined, personId),
        onAlert: (personId) => {
          this.locate(personId, 'moxie');
          s.facts.moxieAlertAt ??= s.clock.shift;
          const g = this.guestOf(personId);
          if (g && s.control.owner === 'moxie' && this.isSurfaceGuest(personId)) {
            const at = this.missingAt(personId);
            if (at) {
              const gs = s.guests[g.id];
              gs.pos = { ...at };
              gs.facing = normalize(sub(m.pos, at));
              gs.state = 'waiting';
            }
          }
          this.log('search', `Moxie alerted ${this.clockText(s.clock.incident ?? 0)} after she broke formation${g ? `: ${g.name}` : ''}.`);
        },
        onInterest: () => {
          s.facts.moxieInterests++;
        },
        onBark: () => {
          this.dogContinue = this.moxieContinueWaypoint() !== null;
        },
        guestConcern: (pos) => {
          if (s.phase !== 'tour') return null;
          const warning = t.warnings.find((w) => w.kind !== 'lagging' && s.guests[w.guestId].state !== 'away' && dist(s.guests[w.guestId].pos, pos) < 52);
          if (!warning) return null;
          const guest = t.guests[warning.guestId];
          return {
            name: guest.name,
            signal: () => {
              this.dogGuestSignal = { id: guest.id, at: s.clock.shift };
              this.say('Moxie', `Moxie is barking beside ${guest.name}, who has fallen out of the line.`, 'dog');
            },
          };
        },
    }, (id) => this.isSurfaceGuest(id) ? this.missingAt(id) : null);
    if (cue && m.state === 'heel') m.cue = cue;
  }

  /** What a good run feels like: the group together, in the powder, linking turns. */
  private stepFlow(dt: number): void {
    const s = this.state;
    const t = this.t;
    if (s.phase !== 'tour') return;
    const line = this.line();
    let turns = 0;
    let inPowder = 0;
    for (const i of line) {
      const gs = s.guests[i];
      const r = this.riders[i];
      const zone = zoneAt(gs.pos);
      const powder = !!zone && (zone.kind === 'managed' ? s.zones[zone.id].status === 'open' : this.entered?.zone === zone.id && this.entered.ok);
      if (gs.edge !== r.edgeSeen) {
        if (powder) turns += gs.edge - r.edgeSeen;
        r.edgeSeen = gs.edge;
      }
      if (powder && gs.state === 'skiing') inPowder++;
    }
    t.stats.powderTurns += turns;
    const together = this.tail < TOUR.gap * line.length + 110;
    if (inPowder > 0 && together && t.order === 'follow' && t.warnings.length === 0) {
      t.stats.flowSeconds += dt;
      for (const i of line) t.guests[i].mood = clamp(t.guests[i].mood + 0.02 * dt, 0, 1);
    }
    if (t.order === 'hold' && t.hold && dist(s.player.pos, t.hold.pos) > 320 && s.player.moving && s.clock.shift - this.farToastAt > 14) {
      this.farToastAt = s.clock.shift;
      this.toast(`The group is waiting ${this.holdWords()}. Call Follow Me when you want them`, 'info');
    }
  }

  private stepArrivals(): void {
    const s = this.state;
    const t = this.t;
    const endId = t.route[t.route.length - 1].id;
    for (const i of this.withGroup()) {
      const r = this.riders[i];
      const gs = s.guests[i];
      if (r.mode !== 'trail' && r.mode !== 'escort') continue;
      if (s.phase !== 'tour') continue;
      const d = dist(gs.pos, this.def.end);
      const inAtLodge = this.gateId === endId && r.settled && d < TOUR.lodgeRange * 2;
      if (!inAtLodge && (d > TOUR.lodgeRange || (r.speed > 12 && d > 110))) continue;
      r.mode = 'lodge';
      gs.state = 'waiting';
      gs.lean = 0;
      gs.carve = 0;
      t.guests[i].status = 'at-lodge';
      t.guests[i].line = 'At Base Lodge';
      this.emit({ kind: 'tour', cue: 'lodge', guestId: i });
      const home = t.guests.filter((g) => g.status === 'at-lodge').length;
      t.moment = { kind: 'lodge', at: s.clock.shift, text: `${home} of ${t.guests.length} at Base Lodge` };
    }
    const accounted = t.guests.every((g) => g.status === 'at-lodge' || g.status === 'handed-off');
    if (accounted && this.wrapTimer < 0 && t.stage !== 'complete') {
      if (t.bonus?.stage === 'descent' && dist(s.player.pos, this.def.end) > TOUR.lodgeRange) return;
      t.stage = 'complete';
      t.stats.exit = this.rodeTimberline ? 'timberline' : this.def.exit(this.visited);
      this.wrapTimer = TOUR.wrapSeconds;
      this.log('tour', `Headcount complete: ${t.guests.filter((g) => g.status === 'at-lodge').length} at Base Lodge, ${t.guests.filter((g) => g.status === 'handed-off').length} handed off at the Base Aid Station.`);
      this.say('Dispatch', `Headcount is complete: all ${t.guests.length} accounted for. Good work, Lead.`, 'good');
      return;
    }
    if (!accounted && s.phase === 'tour' && dist(s.player.pos, this.def.end) < 150 && !s.player.moving && s.clock.shift - this.shortToastAt > 12) {
      const out = t.guests.filter((g) => g.status !== 'at-lodge' && g.status !== 'handed-off');
      const coming = out.filter((g) => g.status === 'with-group' && this.riders[g.id].speed > 12);
      if (coming.length === out.length) return;
      this.shortToastAt = s.clock.shift;
      this.toast(`Headcount is short: ${out.length} of ${t.guests.length} not accounted for yet`, 'warn');
    }
  }

  private refreshCounts(): void {
    const t = this.t;
    const h = t.headcount;
    h.total = t.guests.length;
    h.withGroup = t.guests.filter((g) => g.status === 'with-group').length;
    h.separated = t.guests.filter((g) => g.status === 'separated' || g.status === 'located').length;
    h.awaitingRescue = t.guests.filter((g) => g.status === 'awaiting-rescue').length;
    h.atLodge = t.guests.filter((g) => g.status === 'at-lodge').length;
    h.handedOff = t.guests.filter((g) => g.status === 'handed-off').length;
  }

  private finishTour(): void {
    const s = this.state;
    const t = this.t;
    if (s.phase !== 'tour') {
      this.wrapTimer = 0.5;
      return;
    }
    if (t.bonus?.stage === 'descent') {
      const bonus = t.bonus;
      bonus.stage = this.bonusReturnOnly ? 'returned' : 'complete';
      bonus.gathered = t.headcount.atLodge;
      bonus.note = `${this.bonusReturnOnly ? 'Safe return' : 'Bonus run complete'}: ${t.headcount.atLodge} of ${bonus.total} at Base Lodge${t.headcount.handedOff ? `, ${t.headcount.handedOff} in patrol care` : ''}.`;
      this.say('Dispatch', bonus.note, 'good');
      this.log('tour', bonus.note);
      s.liftRunning = false;
    } else {
      this.weigh();
      s.debrief = buildTourDebrief(s, this.def);
      const allHome = t.beaconsChecked && !t.stats.cancelled
        && t.guests.every((g) => g.status === 'at-lodge') && dist(s.player.pos, this.def.end) <= TOUR.lodgeRange
        && !s.patient && !t.transport && !t.alert && s.people.every((p) => p.status === 'rescued');
      if (allHome) {
        const reason = this.bonusOptions()[0].reason;
        t.bonus = { stage: reason ? 'unavailable' : 'offered', route: null, liftId: null, gathered: t.guests.length, total: t.guests.length,
          note: reason ?? `All ${t.guests.length} guests are back at Base Lodge. Summit Express is available for one more run.` };
        if (!reason) {
          this.emit({ kind: 'tour', cue: 'bonus-unlocked' });
          this.say('Dispatch', t.bonus.note, 'good');
        } else this.say('Dispatch', `Tour complete. Another run is unavailable: ${reason}.`, 'info');
      }
    }
    this.transition('debrief');
    this.stepLifts(0);
  }

  private bonusGroundOpen(p: Vec): boolean {
    const z = zoneAt(p);
    return !z || (z.kind === 'managed' && this.bonusTerrain.has(z.id as ManagedZoneId) && this.state.zones[z.id].status === 'open');
  }

  /**
   * What the day's fictional conditions were, for the debrief to set the Lead's calls against. It reads
   * the authored snowpack once the tour is over: nothing the Lead could see on the hill.
   */
  private weigh(): void {
    const t = this.t;
    const def = this.def;
    if (def.backcountry.length === 0) return;
    const truth = this.scenario.zones[def.slab.zone].truth;
    const loaded = this.slideDone || this.instabilityOf(def.slab.zone) >= RELEASE_THRESHOLD;
    const gates = this.gateStates();
    const posted = this.scenario.access ?? { ropeGate: true, upperEntry: true };
    const anyPosted = def.gates.some((g) => posted[g.posted]);
    const name = ZONES[def.slab.zone].name;
    const why = loaded
      ? `${name} held a wind slab this morning (${describeSurface(truth.load, truth.weakLayer)}), and the board and the rope both showed it`
      : !anyPosted
        ? `every way into ${name} was posted closed`
        : !gates.some((g) => g.open)
          ? `no gate into ${name} was open when the group stood at ${def.startShort}`
          : `the signs at ${name} were quiet and a gate was open. That is not the same as safe: nothing out there is tested`;
    t.stats.conditions = { supported: !loaded && anyPosted, why };
  }

  // -------------------------------------------------------------------------
  // Calling it off, and the other way down
  // -------------------------------------------------------------------------

  checkCancel(): string | null {
    const s = this.state;
    if (!this.def.canCancel) return 'This tour runs as booked';
    if (s.phase !== 'briefing' && s.phase !== 'muster') return s.phase === 'debrief' ? 'The tour is over' : 'The group is on the hill: take the alternate exit, or lead them down';
    return null;
  }

  /**
   * Cancel the Traverse. Before the group drops in, the Lead can call the whole thing off. Every guest is
   * accounted for at Base Lodge and the tour ends there: a result, not a failure.
   */
  cancelTour(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkCancel();
    if (reason) return no(reason);
    const s = this.state;
    const t = this.t;
    const def = this.def;
    const at = s.phase === 'briefing' ? 'plan' : 'muster';
    if (at === 'muster') this.noteHold();
    t.stats.cancelled = at;
    this.decide('cancel', at === 'plan' ? `Cancelled the traverse from the Patrol Hut, before the group went up.` : `Cancelled the traverse at ${def.startName} with the group gathered, and sent them down by the chair.`);
    for (const g of t.guests) {
      g.status = 'at-lodge';
      g.trouble = null;
      g.line = at === 'plan' ? 'At Base Lodge: the traverse was called off' : 'Down by the chair to Base Lodge: the traverse was called off';
      this.riders[g.id].mode = 'lodge';
      s.guests[g.id].state = 'away';
    }
    t.warnings = [];
    t.stage = 'complete';
    t.order = 'hold';
    t.hold = null;
    this.refreshCounts();
    this.weigh();
    this.say('Dispatch', `Copy, the traverse is cancelled. All ${t.guests.length} guests are accounted for at Base Lodge. That is a call, Lead, and it is yours to make.`, 'good');
    this.transition('debrief');
    s.debrief = buildTourDebrief(s, def);
    return OK;
  }

  private alternate(): { name: string; route: TourState['route'] } | null {
    const s = this.state;
    const t = this.t;
    const def = this.def;
    let head = 0;
    t.route.forEach((p, i) => {
      if (p.reached) head = i;
    });
    const stand = { id: -1, pos: { ...s.player.pos }, regroup: true, name: '', fixed: false, reached: true };
    const end = t.route[t.route.length - 1];
    const gates = this.gateStates();
    for (const alt of def.alternates) {
      for (let k = alt.points.length - 2; k >= 0; k--) {
        const tail = alt.points.slice(k, -1).map((seed) => ({ id: -1, pos: { ...seed.pos }, regroup: !!seed.regroup, name: seed.name ?? '', fixed: false, reached: false }));
        const route = [...t.route.slice(0, head + 1), stand, ...tail, end];
        const check = checkRoute({ points: route, zones: s.zones, debris: s.debris, start: def.start, end: def.end, backcountry: def.backcountry, gates, timberline: this.timberlineRouteBar() });
        if (check.issues.every((issue) => issue.leg < head + 1) && !tail.some((p) => this.def.backcountry.some((id) => pointInPolygon(p.pos, ZONES[id].polygon)))) return { name: alt.name, route };
      }
    }
    return null;
  }

  checkAlternate(): string | null {
    const s = this.state;
    const t = this.t;
    if (this.def.alternates.length === 0) return 'This tour has one way down';
    if (s.phase === 'incident') return 'Finish here first: the group is waiting for you';
    if (s.phase !== 'tour') return s.phase === 'muster' || s.phase === 'briefing' ? 'Pick another line from the plan instead' : 'The tour is over';
    if (this.everEntered) return 'The group has been through the gate: the way out now is the line you marked';
    if (t.route.every((p) => p.reached || !this.def.backcountry.some((id) => pointInPolygon(p.pos, ZONES[id].polygon)))) return 'Your line already stays inside the resort';
    if (!this.alternate()) return 'No in-bounds line from here: go back toward the ridge or the gate';
    return null;
  }

  /**
   * The alternate exit: on the hill and still inside the resort, the Lead gives up the gully and the
   * unridden part of the line is moved to an in-bounds way down. Nothing is ridden for anybody.
   */
  takeAlternate(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkAlternate();
    if (reason) return no(reason);
    const found = this.alternate() as { name: string; route: TourState['route'] };
    const t = this.t;
    for (const p of found.route) if (p.id < 0) p.id = this.markerId++;
    for (const p of t.route) if (!found.route.includes(p)) this.gates.delete(p.id);
    const stand = found.route.find((p) => p.reached && !t.route.includes(p));
    t.route = found.route;
    if (stand) this.gates.set(stand.id, this.leadArc);
    this.rename();
    this.refreshCheck();
    this.decide('alternate', `Turned the group round at ${placeName(this.state.player.pos)} and took the alternate exit: ${found.name}.`);
    this.emit({ kind: 'tour', cue: 'hold' });
    this.say('Dispatch', `Copy, alternate exit: ${found.name}. Your line is on it now.`, 'good');
    this.toast(`Alternate exit: ${found.name}`, 'good');
    return OK;
  }

  // -------------------------------------------------------------------------
  // The expert exit: Hourglass Timberline
  // -------------------------------------------------------------------------

  /**
   * Why a guided line may not go down Hourglass Timberline right now, in words that follow its name, or null
   * when it may: the run's own gate is open and every guest still with the group is a strong rider. It reads the
   * run's gate and the roster and nothing else: not a sector, not a gate into the gully.
   */
  private timberlineBar(): string | null {
    const gate = this.state.timberline;
    if (!gate || !this.def.expertExit) return 'which is not part of this tour';
    if (timberlineShut(gate)) return `which ${gate.status === 'needs-recheck' ? 'needs a recheck' : gate.status === 'hold' ? 'is on hold' : 'is closed'}: ${gate.reason}`;
    const issue = timberlineGroupIssue(this.t.guests.filter((g) => g.status !== 'at-lodge' && g.status !== 'handed-off'));
    return issue ? `which is a double black: ${issue}` : null;
  }

  /** The same, for a marked line. A group already on the run when it shut is on its way out, and its line is not a closure broken. */
  private timberlineRouteBar(): string | null {
    const bar = this.timberlineBar();
    return bar !== null && this.def.expertExit && (this.rodeTimberline || onTimberline(this.state.player.pos) || this.guestsOnTimberline()) ? null : bar;
  }

  /**
   * The run shutting on a group that has taken the expert exit. Before anyone is on it, the marked line goes back
   * to what it was, the fallback down from the Toe. With the group on it, they ride on out: it is said once, and
   * it is not time in closed terrain.
   */
  private stepTimberlineRope(): void {
    const s = this.state;
    const exit = this.def.expertExit;
    const gate = s.timberline;
    if (!exit || !gate || s.phase !== 'tour') return;
    const bar = this.expertTaken || this.shutBehind ? this.timberlineBar() : null;
    if (bar === null) {
      this.shutBehind = false;
      return;
    }
    const inside = onTimberline(s.player.pos) || this.guestsOnTimberline();
    if (inside) {
      if (this.shutBehind) return;
      this.shutBehind = true;
      this.log('tour', `${TIMBERLINE.name} shut with the group on it, ${bar}. They rode on out.`);
      this.say('Dispatch', `${timberlineNotice(gate)}. You are below the rope: keep them moving and ride on out to the Patrol Hut.`, 'warn');
      this.toast(`${TIMBERLINE.name} has shut behind you: ride on out to the Patrol Hut`, 'warn');
      return;
    }
    if (!this.expertTaken || !this.expertFallback || this.rodeTimberline) return;
    const t = this.t;
    const back = this.expertFallback;
    for (const p of t.route) if (!back.includes(p)) this.gates.delete(p.id);
    t.route = back;
    this.expertFallback = null;
    this.expertTaken = false;
    this.rename();
    this.refreshCheck();
    this.decide('expert-exit', `${timberlineNotice(gate)} before the group was on it: back to the marked line down the ${exit.fallback}.`);
    this.say('Dispatch', `${timberlineNotice(gate)}. Your line is back on the ${exit.fallback}.`, 'warn');
    this.toast(`${TIMBERLINE.name} ${bar.replace(/^which /, '')}. ${exit.fallback} is the way down`, 'warn');
  }

  /** The marked line with everything below where the Lead stands replaced by the expert exit, or null when that cannot be ridden. */
  private expertRoute(): TourState['route'] | null {
    const exit = this.def.expertExit;
    if (!exit) return null;
    const s = this.state;
    const t = this.t;
    let head = 0;
    t.route.forEach((p, i) => {
      if (p.reached) head = i;
    });
    const stand = { id: -1, pos: { ...s.player.pos }, regroup: false, name: '', fixed: false, reached: true };
    const tail = exit.points.map((seed) => ({ id: -1, pos: { ...seed.pos }, regroup: !!seed.regroup, name: seed.name ?? '', fixed: false, reached: false }));
    const route = [...t.route.slice(0, head + 1), stand, ...tail, t.route[t.route.length - 1]];
    const check = checkRoute({ points: route, zones: s.zones, debris: s.debris, start: this.def.start, end: this.def.end, backcountry: this.def.backcountry, gates: this.gateStates(), timberline: this.timberlineBar() });
    return check.issues.every((issue) => issue.leg < head + 1) ? route : null;
  }

  /** The expert exit as it stands, for the roster panel: what it is, and why it is not on offer if it is not. */
  expertExitOffer(): { name: string; at: string; fallback: string; status: string; reason: string | null } | null {
    const exit = this.def.expertExit;
    const gate = this.state.timberline;
    if (!exit || !gate) return null;
    return { name: exit.name, at: exit.atName, fallback: exit.fallback, status: timberlineLine(gate), reason: this.checkExpertExit() };
  }

  checkExpertExit(): string | null {
    const s = this.state;
    const t = this.t;
    const exit = this.def.expertExit;
    const gate = s.timberline;
    if (!exit || !gate) return 'This tour has no expert exit';
    if (s.phase === 'debrief') return 'The tour is over';
    if (t.bonus?.stage === 'descent') return 'Not on the extra run';
    if (this.expertTaken) return `Your line is already on ${exit.name}`;
    // The run's own gate first, then who is in the group: either one leaves the marked line as the way down.
    if (timberlineShut(gate)) return `${timberlineNotice(gate)}. ${exit.fallback} is the way down`;
    const issue = timberlineGroupIssue(t.guests.filter((g) => g.status === 'with-group'));
    if (issue) return `${issue[0].toUpperCase()}${issue.slice(1)}. ${exit.fallback} is the way down`;
    const away = t.guests.filter((g) => g.status !== 'with-group').length;
    if (away > 0) return `Not with the group short: ${away} of ${t.guests.length} ${away === 1 ? 'is' : 'are'} not with you`;
    if (s.phase === 'incident') return 'Finish here first: the group is waiting for you';
    if (s.phase !== 'tour') return `Offered at ${exit.atName}, once the whole group has gathered there`;
    const gathered = t.order === 'hold' && !!t.hold && dist(t.hold.pos, exit.at) < 140 && t.hold.gathered >= t.hold.of;
    if (dist(s.player.pos, exit.at) > exit.range || !gathered) return `Gather the whole group at ${exit.atName} first`;
    if (!this.expertRoute()) return `${exit.name} cannot be ridden from here`;
    return null;
  }

  /**
   * The expert exit: with every guest a strong rider, all of them gathered at the Toe and the run's gate open, the
   * Lead moves the rest of the line on to Hourglass Timberline. It is never required. Left alone, the marked line
   * by the Tower Trail is the way down, and that is as good a result.
   */
  takeExpertExit(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkExpertExit();
    if (reason) return no(reason);
    const exit = this.def.expertExit as NonNullable<TourDef['expertExit']>;
    const route = this.expertRoute() as TourState['route'];
    const t = this.t;
    for (const p of route) if (p.id < 0) p.id = this.markerId++;
    for (const p of t.route) if (!route.includes(p)) this.gates.delete(p.id);
    const stand = route.find((p) => p.reached && !t.route.includes(p));
    this.expertFallback = t.route;
    t.route = route;
    if (stand) this.gates.set(stand.id, this.leadArc);
    this.expertTaken = true;
    this.rename();
    this.refreshCheck();
    this.decide('expert-exit', `Took the expert exit at ${exit.atName}: ${exit.name} to the Patrol Hut, with all ${t.guests.length} guests strong riders, gathered, and the run's gate open.`);
    this.emit({ kind: 'tour', cue: 'hold' });
    this.say('Dispatch', `Copy, ${exit.name}. Double black, single file on your track. Your line is on it now, out at the Patrol Hut and along Base Flats.`, 'good');
    this.toast(`Expert exit: ${exit.name}`, 'good');
    return OK;
  }

  /** One line on a zone's status for the conditions board. */
  conditionLine(zoneId: ZoneId): string {
    const z = this.state.zones[zoneId];
    if (ZONES[zoneId].kind === 'boundary') return `${ZONES[zoneId].name}: outside the resort. Never controlled, never swept. Estimate ${bandLabel(z.estimate)}, from the surface only.`;
    const words = z.status === 'open' ? 'Open' : z.status === 'closed' ? 'Closed' : z.status === 'needs-recheck' ? 'Needs recheck' : 'Rechecked, not yet open';
    return `${ZONES[zoneId].name}: ${words}. Estimate ${bandLabel(z.estimate)}.`;
  }
}

/** The scenario a seed asks for. */
export function isTour(sim: MissionSim): sim is TourSim {
  return sim instanceof TourSim;
}
