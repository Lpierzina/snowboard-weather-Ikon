// The ground a guided tour is planned on: starter lines, the hazards the guide's
// notes describe, and the check that says whether a marked line can be ridden.
//
// Everything here is read from the resort itself. A line is tested against the
// same rock, buildings, timber, closures and debris the rest of the game uses,
// so a route that passes can be followed without anyone leaving the snow.

import type { Vec } from './geometry';
import { closestPointOnPolyline, dist, lerp, pointInPolygon } from './geometry';
import type { ManagedZoneId, NodeId, ZoneId } from './resort';
import { GLADE_LANE, HOURGLASS_CLIFFS, KESTREL_RIBS, LANDMARKS, NODES, NODE_NAMES, PLAY_BOUNDS, TREELINE_BAND, ZONES, inBuilding, inRock, openSnow, treelineY, zoneAt } from './resort';
import type { TourId } from './scenario';
import { TIMBERLINE, onTimberline } from './timberline';
import type { DebrisField, TourHazardKind, TourIncidentKind, TourRouteCheck, TourRouteIssue, TourStats, ZoneStatus } from './types';

/** The flat beside the top of the Stormline Chair, clear of the station roof and the lift line, where the group gathers. */
export const TOUR_START: Vec = { x: 1985, y: 830 };
export const TOUR_END = NODES.plaza;

/** Riders give a rock rib this much room. */
export const RIB_CLEARANCE = 22;
/** How far outside a cut run a marked line may wander before it counts as being in the timber. */
const TIMBER_SLACK = 25;
const SAMPLE = 20;

export interface RouteSeed {
  pos: Vec;
  regroup?: boolean;
  name?: string;
}

export interface TourPreset {
  id: string;
  name: string;
  blurb: string;
  points: readonly RouteSeed[];
  hazards: readonly { kind: TourHazardKind; pos: Vec; name: string }[];
}

const APPROACH: RouteSeed[] = [
  { pos: TOUR_START, name: 'Summit Station' },
  { pos: { x: 2010, y: 760 } },
  { pos: { x: 2086, y: 676 } },
  { pos: { x: 2118, y: 628 }, regroup: true, name: 'Kestrel entrance' },
];

/** From above Timberline Cache through the glades gate, out along the Cache Cutoff and down Cache Road to the lodge. */
const CACHE_TO_LODGE: RouteSeed[] = [
  { pos: { x: 2236, y: 1880 }, regroup: true, name: 'Timberline Cache' },
  { pos: { x: 2290, y: 2030 } },
  { pos: NODES['glades-gate'], regroup: true, name: 'Glades Gate' },
  { pos: { x: 2520, y: 2420 } },
  { pos: NODES['cache-turn'], regroup: true, name: 'Cache Road turn' },
  { pos: { x: 2300, y: 2490 } },
  { pos: NODES.junction, name: 'Cache Road junction' },
  { pos: NODES['tower-three'], regroup: true, name: 'Tower Three' },
  { pos: { x: 1500, y: 2900 } },
  { pos: { x: 1280, y: 3400 }, regroup: true, name: 'Lower Cache Road' },
  { pos: { x: 1080, y: 3950 } },
  { pos: { x: 1037, y: 4160 } },
  { pos: { x: 1085, y: 4390 } },
  { pos: { x: 1290, y: 4352 } },
  { pos: TOUR_END, name: 'Base Lodge' },
];

/** Every starter line comes with one hazard already marked, to show what a marker looks like. The rest are in the guide's notes. */
const CHUTE_RIB = { kind: 'rock' as const, pos: { x: 2420, y: 1075 }, name: 'Main chute rib' };

export const TOUR_PRESETS: readonly TourPreset[] = [
  {
    id: 'main-chute',
    name: 'Main Chute',
    blurb: 'The wide middle chute, then the glades gate and Cache Road.',
    points: [
      ...APPROACH,
      { pos: { x: 2300, y: 645 } },
      { pos: { x: 2450, y: 790 } },
      { pos: { x: 2600, y: 1050 } },
      { pos: { x: 2500, y: 1350 } },
      { pos: NODES['kestrel-exit'], regroup: true, name: 'Kestrel runout' },
      { pos: { x: 2420, y: 1780 } },
      ...CACHE_TO_LODGE,
    ],
    hazards: [CHUTE_RIB],
  },
  {
    id: 'west-chute',
    name: 'West Chute',
    blurb: 'The narrow chute between the west ribs. Stays clear of the main runout.',
    points: [
      ...APPROACH,
      { pos: { x: 2300, y: 650 } },
      { pos: { x: 2345, y: 800 } },
      { pos: { x: 2355, y: 1000 } },
      { pos: { x: 2332, y: 1185 } },
      { pos: { x: 2298, y: 1335 } },
      { pos: { x: 2330, y: 1500 }, regroup: true, name: 'Below the west chute' },
      { pos: { x: 2420, y: 1780 } },
      ...CACHE_TO_LODGE,
    ],
    hazards: [CHUTE_RIB],
  },
  {
    id: 'homeward',
    name: 'Homeward bypass',
    blurb: 'Skips the chutes: groomed Homeward to the cache, then the glades and Cache Road.',
    points: [
      { pos: TOUR_START, name: 'Summit Station' },
      { pos: { x: 1960, y: 1150 }, regroup: true, name: 'Upper Homeward' },
      { pos: { x: 2080, y: 1600 } },
      ...CACHE_TO_LODGE,
    ],
    hazards: [],
  },
];

export const STARTER_PRESET = 'main-chute';

/**
 * The way out of Kestrel Chutes once its main runout has slid: over the top of the middle
 * rib and down the west chute, which the debris does not reach. Patrol flags it after a slide
 * so that nobody still on the slope has to cross the debris to get down.
 */
export const KESTREL_EXIT: readonly RouteSeed[] = [
  { pos: { x: 2410, y: 860 } },
  { pos: { x: 2350, y: 940 } },
  { pos: { x: 2332, y: 1185 } },
  { pos: { x: 2298, y: 1335 } },
  { pos: { x: 2330, y: 1500 }, regroup: true, name: 'Below the west chute' },
];

/**
 * The places the guide's notes call out. `lure` is untracked snow that pulls a
 * confident rider off the line toward the hazard; `pos` is the hazard itself.
 * A hazard marker within `MARKER_COVER` metres of `pos` tells the group about it.
 */
export interface TourFeature {
  id: string;
  kind: TourHazardKind;
  name: string;
  note: string;
  pos: Vec;
  lure: Vec | null;
  /** What becomes of a rider who follows the lure all the way. A drop hurts them unless the tour says otherwise. */
  outcome?: Exclude<TourIncidentKind, 'avalanche'>;
  /** How the debrief words it, after the rider's name. */
  cause?: string;
  /** The debrief's name for it in a sentence about the plan, and the word in an incident's cause that points back at it. */
  plan?: { what: string; clue: string };
}

export const TOUR_FEATURES: readonly TourFeature[] = [
  {
    id: 'east-pocket',
    kind: 'cliff',
    name: 'the drop below the east pocket',
    note: 'Kestrel: untracked pocket skier\'s left of the main chute ends in a drop. Mark the cliff.',
    pos: { x: 2720, y: 1120 },
    lure: { x: 2700, y: 1000 },
    plan: { what: 'the drop below the east pocket', clue: 'drop' },
  },
  {
    id: 'chute-rib',
    kind: 'rock',
    name: 'the rock rib beside the main chute',
    note: 'Kestrel: thin cover over the rib on the west side of the main chute. Mark the rock.',
    pos: { x: 2414, y: 1090 },
    lure: null,
    plan: { what: 'the rock rib in the main chute', clue: 'rib' },
  },
  {
    id: 'glade-wells',
    kind: 'no-entry',
    name: 'the tree wells below the Cache Road turn',
    note: 'Spruce Glades: the lane keeps going below the Cache Road turn into deep tree wells. Mark it no entry.',
    pos: { x: 2600, y: 2700 },
    lure: null,
    plan: { what: 'the tree wells below the Cache Road turn', clue: 'tree well' },
  },
];

export const MARKER_COVER = 150;

export function featureCovered(feature: TourFeature, hazards: readonly { pos: Vec }[]): boolean {
  return hazards.some((h) => dist(h.pos, feature.pos) <= MARKER_COVER);
}

/** Close to a rock rib in the chutes or a cliff band in the gully. */
export function nearRib(p: Vec, clearance = RIB_CLEARANCE): boolean {
  return KESTREL_RIBS.some((rib) => closestPointOnPolyline(p, rib).distance < clearance) || HOURGLASS_CLIFFS.some((band) => closestPointOnPolyline(p, band).distance < clearance);
}

/** Below the treeline and off every cut run and lane: standing timber. */
export function inTimber(p: Vec, slack = TIMBER_SLACK): boolean {
  if (p.y < treelineY(p.x) - TREELINE_BAND.above) return false;
  return !openSnow(p, -slack);
}

export function inBounds(p: Vec): boolean {
  return p.x >= PLAY_BOUNDS.minX && p.x <= PLAY_BOUNDS.maxX && p.y >= PLAY_BOUNDS.minY && p.y <= PLAY_BOUNDS.maxY;
}

/** Somewhere a guest can stand or carve: on the map, off rock and walls, clear of the ribs and out of the trees. */
export function rideableSpot(p: Vec): boolean {
  return inBounds(p) && !inRock(p) && !inBuilding(p, 10) && !nearRib(p, 14) && !inTimber(p, 0);
}

const STATUS_WORDS: Record<ZoneStatus, string> = {
  open: 'open',
  closed: 'closed',
  'needs-recheck': 'waiting on a recheck',
  rechecked: 'rechecked but not reopened',
};

const NAMED_PLACES: readonly { name: string; pos: Vec }[] = [
  ...(Object.keys(NODE_NAMES) as (keyof typeof NODE_NAMES)[]).map((id) => ({ name: NODE_NAMES[id], pos: NODES[id] })),
  { name: 'Ridge Cannon', pos: LANDMARKS['ridge-cannon'].pos },
  { name: 'Kestrel entrance', pos: { x: 2118, y: 628 } },
  { name: 'Upper Hourglass entry', pos: { x: 600, y: 652 } },
];

/** A short name for a spot on the map, from the nearest thing a guest could be told to look for. */
export function placeName(p: Vec): string {
  let best: { name: string; d: number } | null = null;
  for (const place of NAMED_PLACES) {
    const d = dist(p, place.pos);
    if (d < 130 && (!best || d < best.d)) best = { name: place.name, d };
  }
  if (best) return best.name;
  const zone = zoneAt(p);
  if (zone) {
    const span = zone.polygon.reduce((acc, v) => ({ min: Math.min(acc.min, v.y), max: Math.max(acc.max, v.y) }), { min: Infinity, max: -Infinity });
    const t = (p.y - span.min) / Math.max(1, span.max - span.min);
    return `${t < 0.34 ? 'Upper' : t < 0.67 ? 'Mid' : 'Lower'} ${zone.name}`;
  }
  if (p.y > 2560 && p.x < 2000) return 'Cache Road';
  if (p.y < treelineY(p.x)) return 'Above the Spruce Line';
  return 'Below the Spruce Line';
}

/** A way out of bounds as the check sees it right now. */
export interface GateState {
  id: string;
  name: string;
  zone: ZoneId;
  pos: Vec;
  radius: number;
  open: boolean;
  /** Why it is shut, in words that follow "which is". */
  why: string;
}

export interface RouteCheckInput {
  points: readonly { pos: Vec; name: string }[];
  zones: Readonly<Record<ZoneId, { status: ZoneStatus }>>;
  debris: readonly DebrisField[];
  /** A sector that has slid with the group in it. Leaving it by a line clear of the debris is the way out, not a closure broken. */
  exitZone?: ZoneId | null;
  /** The same, for a slide whose flagged way out crosses more than one sector. */
  exitZones?: readonly ZoneId[];
  /** Where the line has to start and end. Summit Station and Base Lodge unless the tour says otherwise. */
  start?: Vec;
  end?: Vec;
  /** Out-of-bounds zones this tour may enter, and the gates it may enter them by. */
  backcountry?: readonly ZoneId[];
  gates?: readonly GateState[];
  /**
   * Why a guided line may not go down Hourglass Timberline, in words that follow its name: its gate is not open,
   * or the group is not one for a double black. Null or absent when it may.
   */
  timberline?: string | null;
}

type Found = { kind: TourRouteIssue['kind']; what: string };

function exits(input: RouteCheckInput, id: ZoneId): boolean {
  return id === input.exitZone || !!input.exitZones?.includes(id);
}

/** The gate a line is using when it crosses into out-of-bounds terrain at `p`, if it is at one. */
export function gateAt(p: Vec, zone: ZoneId, gates: readonly GateState[]): GateState | null {
  let best: GateState | null = null;
  for (const g of gates) {
    if (g.zone !== zone) continue;
    const d = dist(p, g.pos);
    if (d <= g.radius && (!best || d < dist(p, best.pos))) best = g;
  }
  return best;
}

/**
 * `entry` is how the line got into the out-of-bounds zone it is in, decided where it crossed the boundary: null
 * when it came in by an open gate, otherwise what is wrong with the way it came in.
 */
function issueAt(p: Vec, input: RouteCheckInput, entry: Found | null): Found | null {
  if (!inBounds(p)) return { kind: 'bounds', what: 'runs off the edge of the resort' };
  if (inRock(p) || nearRib(p)) return { kind: 'rock', what: 'runs onto rock' };
  if (inBuilding(p)) return { kind: 'rock', what: 'runs into a building' };
  if (inTimber(p)) return { kind: 'timber', what: 'leaves the cut runs into standing timber' };
  if (input.timberline && onTimberline(p)) return { kind: 'closed', what: `goes down ${TIMBERLINE.name}, ${input.timberline}` };
  const zone = zoneAt(p);
  if (zone) {
    if (zone.kind === 'boundary') {
      if (!input.backcountry?.includes(zone.id)) return { kind: 'boundary', what: `leaves the operating area into ${zone.name}` };
      if (entry && !exits(input, zone.id)) return entry;
    } else {
      const status = input.zones[zone.id].status;
      if (status !== 'open' && !exits(input, zone.id)) return { kind: 'closed', what: `enters ${zone.name}, which is ${STATUS_WORDS[status]}` };
    }
  }
  if (input.debris.some((d) => d.coverage > 0.5 && pointInPolygon(p, d.polygon))) return { kind: 'debris', what: 'crosses avalanche debris' };
  return null;
}

const BLOCKING: readonly TourRouteIssue['kind'][] = ['bounds', 'rock', 'timber'];

/**
 * Walk the marked line and report what is wrong with it. `connected` means every
 * leg is rideable ground from the start to the lodge; `ok` means it also stays
 * out of closed terrain and off debris, and goes out of bounds only by an open gate.
 */
export function checkRoute(input: RouteCheckInput): TourRouteCheck {
  const pts = input.points;
  const issues: TourRouteIssue[] = [];
  const zones: ManagedZoneId[] = [];
  const backcountry: ZoneId[] = [];
  const entries: string[] = [];
  const gates = input.gates ?? [];
  let length = 0;
  const anchored = pts.length >= 2 && dist(pts[0].pos, input.start ?? TOUR_START) < 1 && dist(pts[pts.length - 1].pos, input.end ?? TOUR_END) < 1;
  let within: ZoneId | null = null;
  let entry: Found | null = null;
  let first = true;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i].pos;
    const b = pts[i + 1].pos;
    const d = dist(a, b);
    length += d;
    const steps = Math.max(1, Math.ceil(d / SAMPLE));
    let worst: { kind: TourRouteIssue['kind']; what: string; at: Vec } | null = null;
    for (let k = 0; k <= steps; k++) {
      const p = lerp(a, b, k / steps);
      const zone = zoneAt(p);
      if (zone && zone.kind === 'managed' && zones[zones.length - 1] !== zone.id) zones.push(zone.id as ManagedZoneId);
      const wild = zone && zone.kind === 'boundary' && input.backcountry?.includes(zone.id) ? zone : null;
      if (wild && within !== wild.id) {
        if (!backcountry.includes(wild.id)) backcountry.push(wild.id);
        const gate = gateAt(p, wild.id, gates);
        // A line that starts inside is already in: how it got there is behind it.
        if (first) entry = null;
        else if (!gate) entry = { kind: 'boundary', what: `leaves the operating area into ${wild.name} away from an access gate` };
        else {
          if (!entries.includes(gate.name)) entries.push(gate.name);
          entry = gate.open ? null : { kind: 'closed', what: `enters ${wild.name} by the ${gate.name}, which is ${gate.why}` };
        }
      }
      within = wild ? wild.id : null;
      first = false;
      const found = issueAt(p, input, entry);
      if (!found) continue;
      // The first thing that makes the leg unrideable outranks a closure further along it.
      if (!worst || (BLOCKING.includes(found.kind) && !BLOCKING.includes(worst.kind))) worst = { ...found, at: p };
    }
    if (worst) issues.push({ leg: i, kind: worst.kind, at: worst.at, text: `${pts[i].name} to ${pts[i + 1].name} ${worst.what}`, what: `The line ${worst.what}` });
  }
  const connected = anchored && !issues.some((issue) => BLOCKING.includes(issue.kind));
  return { connected, ok: connected && issues.length === 0, length, issues, zones, backcountry, entries };
}

// ---------------------------------------------------------------------------
// A tour, as data
// ---------------------------------------------------------------------------

/**
 * An optional way down for strong riders only, offered where the whole group has gathered. It replaces the rest
 * of the marked line when the Lead takes it. Left alone, the marked line is the way down: that is the fallback.
 */
export interface TourExpertExit {
  name: string;
  /** Where it is offered, and how near the Lead has to be. */
  at: Vec;
  atName: string;
  range: number;
  /** The line from there to the lodge, without either end. */
  points: readonly RouteSeed[];
  /** What the marked line does instead, for the words that turn the offer down. */
  fallback: string;
}

/** A way out of bounds: where it is, what it leads into and what has to be true for it to be open. */
export interface TourGate {
  id: string;
  name: string;
  zone: ZoneId;
  pos: Vec;
  radius: number;
  /** A managed sector the group has to cross to reach it. Shut while that sector is. */
  needs: ManagedZoneId | null;
  /** Which of the morning's postings decides it. */
  posted: 'ropeGate' | 'upperEntry';
}

/** The one turn on the line where the fall line keeps going and the tour does not. */
export interface TourTurn {
  name: string;
  at: Vec;
  /** The Lead has left the turn the way the tour goes. */
  taken: (p: Vec) => boolean;
  /** The way a rider who misses it carries on. */
  stray: readonly Vec[];
  /** The guide's note about what lies that way. */
  wells: string;
  warn: string;
  line: string;
  /** Found by a marker: lost and unhurt. Otherwise in a tree well. Offsets are from where they stop. */
  lost: { cause: string; dx: readonly [number, number]; dy: readonly [number, number] };
  well: { cause: string; dx: readonly [number, number]; dy: readonly [number, number] };
  /** The debrief's advice when someone rides past it. */
  advice: string;
}

/** The one slope on the tour that can release under the group, and what follows if it does. */
export interface TourSlab {
  zone: ZoneId;
  /** A guest this far into the start zone counts toward the load, and the Lead likewise. */
  inStart: (p: Vec) => boolean;
  leadIn: (p: Vec) => boolean;
  maxCaught: number;
  burials: readonly Vec[];
  /** Each rider comes to rest at the first burial spot below where they were caught, rather than in listed order. */
  carriedDown: boolean;
  search: { centre: Vec; radius: number };
  /** Heights on the fall line Moxie works first. */
  moxieYs: readonly number[];
  /** The way out patrol flags afterwards, and the sectors it may cross without that counting as closed terrain. */
  exit: readonly RouteSeed[];
  /** The furthest point along the flagged exit at which the group may be put on to it. */
  exitFrom: number;
  exitZones: readonly ZoneId[];
  /** The flagged exit rejoins the marked line at the first marker below this height, or at the lodge when null. */
  rejoinBelowY: number | null;
  causeOpen: string;
  causeClosed: string;
  exitSay: string;
  exitLog: string;
}

/** A pitch where a careful rider stops for a word before going on. */
export interface TourExposure {
  id: string;
  name: string;
  pos: Vec;
  radius: number;
}

/**
 * Everything that makes one guided tour different from another. TourSim plays any of these by the same rules:
 * the group, the commands, Moxie's sweep, the incidents and the rescue are shared.
 */
export interface TourDef {
  id: TourId;
  name: string;
  start: Vec;
  startName: string;
  /** "the summit", "the shoulder": where the group gathers, in a short phrase. */
  startShort: string;
  /** The group lines up behind the Lead facing this way. */
  musterFacing: Vec;
  end: Vec;
  presets: readonly TourPreset[];
  starter: string;
  features: readonly TourFeature[];
  /** Guide's notes count toward the plan only when the marked line passes within reach of them. */
  notesByLine: boolean;
  /** An untracked pocket tempts one rider: once somebody has put a track in it, it is not untracked. */
  oneTrackPerLure: boolean;
  closedAtStart: readonly ManagedZoneId[];
  /** The sectors the plan lists, in the order the line meets them. */
  sectors: readonly ZoneId[];
  /** The sector today's control work is for. */
  controlZone: ManagedZoneId;
  /** Managed sectors that stay shut whatever is done. */
  offTour: readonly ManagedZoneId[];
  /** Out-of-bounds zones the tour may enter by a gate. */
  backcountry: readonly ZoneId[];
  gates: readonly TourGate[];
  turn: TourTurn;
  slab: TourSlab;
  exposures: readonly TourExposure[];
  /** The room a rider has either side of the Lead's track here, when the terrain is tighter than a carve. */
  confine: ((p: Vec) => number | null) | null;
  /** In-bounds ways down the Lead can switch to on the hill, each ending at the lodge. */
  alternates: readonly { id: string; name: string; points: readonly RouteSeed[] }[];
  /** A harder way down offered to a group that is up to it, or null. Never the marked line: it is taken on the hill. */
  expertExit: TourExpertExit | null;
  /** Where Tomas waits with the sled. Summit Station unless the tour moves him. */
  tomasPost: NodeId;
  tomasStatus: string;
  /** The tour can be called off before the group drops in, and that is a result, not a failure. */
  canCancel: boolean;
  /** The Lead has a third command, Slow the Pace, beside Hold / Regroup and Follow Me. */
  pace: boolean;
  /** The Patrol Camera cuts to the group when it drops in, regroups and reaches the lodge. */
  setPieces: boolean;
  /** How the roster words a guest's state. */
  roster: 'full' | 'compact';
  exit: (visited: ReadonlySet<NodeId>) => TourStats['exit'];
  /** One line about the plan for the first radio call, after the guest count. */
  booked: string;
  /** Dispatch when the group has gathered: where they are, then what to do next. */
  musterArrive: string;
  musterCall: string;
  tomasMuster: string;
}

const KESTREL_POLYGON = ZONES['kestrel-chutes'].polygon;

export const KESTREL_TOUR: TourDef = {
  id: 'kestrel',
  name: 'Kestrel to the Cache',
  start: TOUR_START,
  startName: 'Summit Station',
  startShort: 'the summit',
  musterFacing: { x: 1, y: -0.3 },
  end: TOUR_END,
  presets: TOUR_PRESETS,
  starter: STARTER_PRESET,
  features: TOUR_FEATURES,
  notesByLine: false,
  oneTrackPerLure: false,
  closedAtStart: ['kestrel-chutes', 'north-bowl'],
  sectors: ['kestrel-chutes', 'spruce-glades'],
  controlZone: 'kestrel-chutes',
  offTour: ['north-bowl'],
  backcountry: [],
  gates: [],
  turn: {
    name: 'Cache Road turn',
    at: NODES['cache-turn'],
    taken: (p) => p.x < NODES['cache-turn'].x - 45 && Math.abs(p.y - 2482) < 95,
    stray: GLADE_LANE,
    wells: 'glade-wells',
    warn: 'has missed the Cache Road turn and is still heading down the glade lane',
    line: 'Missed the Cache Road turn',
    lost: { cause: 'missed the Cache Road turn and kept going down the glade lane', dx: [-34, -18], dy: [-8, 8] },
    well: { cause: 'missed the Cache Road turn, went into the trees below it and fell into a tree well. Nothing marked that ground as no entry', dx: [74, 90], dy: [-22, -8] },
    advice: 'The glade lane keeps running downhill past the turn. Let the whole group gather at the turn before you call Follow Me, and nobody rides past it.',
  },
  slab: {
    zone: 'kestrel-chutes',
    inStart: (p) => pointInPolygon(p, KESTREL_POLYGON) && p.y > 880,
    leadIn: (p) => pointInPolygon(p, KESTREL_POLYGON) && p.y > 1080,
    maxCaught: 3,
    burials: [
      { x: 2470, y: 1215 },
      { x: 2610, y: 1310 },
      { x: 2442, y: 1368 },
    ],
    search: { centre: { x: 2530, y: 1300 }, radius: 210 },
    carriedDown: false,
    exitFrom: KESTREL_EXIT.length - 1,
    moxieYs: [1215, 1345],
    exit: KESTREL_EXIT,
    exitZones: ['kestrel-chutes'],
    rejoinBelowY: 1700,
    causeOpen: 'Kestrel Chutes was opened to guests without control work and released under the group',
    causeClosed: 'The group was led into Kestrel Chutes while it was closed and it released under them',
    exitSay: 'I have flagged the way out: over the top of the rib and down the west chute. Your line is on it now',
    exitLog: 'Patrol flagged the exit from Kestrel Chutes down the west chute, clear of the debris.',
  },
  exposures: [],
  confine: null,
  alternates: [],
  expertExit: null,
  tomasPost: 'summit',
  tomasStatus: 'At Summit Station with the sled',
  canCancel: false,
  pace: false,
  setPieces: false,
  roster: 'full',
  exit: (visited) => (visited.has('tower-three') ? 'cache-road' : visited.has('homeward-low') ? 'homeward' : 'other'),
  booked: 'are booked on Kestrel to the Cache. Lay out your line, then meet them at Summit Station.',
  musterArrive: 'Your group is off the chair at Summit Station',
  musterCall: 'Check their beacons, then lead out when you are ready.',
  tomasMuster: 'I have the sled. I will stay on call for you all the way down.',
};
