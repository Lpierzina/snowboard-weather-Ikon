// The ground a guided tour is planned on: starter lines, the hazards the guide's
// notes describe, and the check that says whether a marked line can be ridden.
//
// Everything here is read from the resort itself. A line is tested against the
// same rock, buildings, timber, closures and debris the rest of the game uses,
// so a route that passes can be followed without anyone leaving the snow.

import type { Vec } from './geometry';
import { closestPointOnPolyline, dist, lerp, pointInPolygon } from './geometry';
import type { ManagedZoneId, ZoneId } from './resort';
import { KESTREL_RIBS, LANDMARKS, NODES, NODE_NAMES, PLAY_BOUNDS, TREELINE_BAND, inBuilding, inRock, openSnow, treelineY, zoneAt } from './resort';
import type { DebrisField, TourHazardKind, TourRouteCheck, TourRouteIssue, ZoneStatus } from './types';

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
  id: 'main-chute' | 'west-chute' | 'homeward';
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

export const STARTER_PRESET: TourPreset['id'] = 'main-chute';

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
  id: 'east-pocket' | 'chute-rib' | 'glade-wells';
  kind: TourHazardKind;
  name: string;
  note: string;
  pos: Vec;
  lure: Vec | null;
}

export const TOUR_FEATURES: readonly TourFeature[] = [
  {
    id: 'east-pocket',
    kind: 'cliff',
    name: 'the drop below the east pocket',
    note: 'Kestrel: untracked pocket skier\'s left of the main chute ends in a drop. Mark the cliff.',
    pos: { x: 2720, y: 1120 },
    lure: { x: 2700, y: 1000 },
  },
  {
    id: 'chute-rib',
    kind: 'rock',
    name: 'the rock rib beside the main chute',
    note: 'Kestrel: thin cover over the rib on the west side of the main chute. Mark the rock.',
    pos: { x: 2414, y: 1090 },
    lure: null,
  },
  {
    id: 'glade-wells',
    kind: 'no-entry',
    name: 'the tree wells below the Cache Road turn',
    note: 'Spruce Glades: the lane keeps going below the Cache Road turn into deep tree wells. Mark it no entry.',
    pos: { x: 2600, y: 2700 },
    lure: null,
  },
];

export const MARKER_COVER = 150;

export function featureCovered(feature: TourFeature, hazards: readonly { pos: Vec }[]): boolean {
  return hazards.some((h) => dist(h.pos, feature.pos) <= MARKER_COVER);
}

export function nearRib(p: Vec, clearance = RIB_CLEARANCE): boolean {
  return KESTREL_RIBS.some((rib) => closestPointOnPolyline(p, rib).distance < clearance);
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

export interface RouteCheckInput {
  points: readonly { pos: Vec; name: string }[];
  zones: Readonly<Record<ZoneId, { status: ZoneStatus }>>;
  debris: readonly DebrisField[];
  /** A sector that has slid with the group in it. Leaving it by a line clear of the debris is the way out, not a closure broken. */
  exitZone?: ZoneId | null;
}

function issueAt(p: Vec, input: RouteCheckInput): { kind: TourRouteIssue['kind']; what: string } | null {
  if (!inBounds(p)) return { kind: 'bounds', what: 'runs off the edge of the resort' };
  if (inRock(p) || nearRib(p)) return { kind: 'rock', what: 'runs onto rock' };
  if (inBuilding(p)) return { kind: 'rock', what: 'runs into a building' };
  if (inTimber(p)) return { kind: 'timber', what: 'leaves the cut runs into standing timber' };
  const zone = zoneAt(p);
  if (zone) {
    if (zone.kind === 'boundary') return { kind: 'boundary', what: `leaves the operating area into ${zone.name}` };
    const status = input.zones[zone.id].status;
    if (status !== 'open' && zone.id !== input.exitZone) return { kind: 'closed', what: `enters ${zone.name}, which is ${STATUS_WORDS[status]}` };
  }
  if (input.debris.some((d) => d.coverage > 0.5 && pointInPolygon(p, d.polygon))) return { kind: 'debris', what: 'crosses avalanche debris' };
  return null;
}

const BLOCKING: readonly TourRouteIssue['kind'][] = ['bounds', 'rock', 'timber'];

/**
 * Walk the marked line and report what is wrong with it. `connected` means every
 * leg is rideable ground from the summit to the lodge; `ok` means it also stays
 * out of closed terrain and off debris.
 */
export function checkRoute(input: RouteCheckInput): TourRouteCheck {
  const pts = input.points;
  const issues: TourRouteIssue[] = [];
  const zones: ManagedZoneId[] = [];
  let length = 0;
  const anchored = pts.length >= 2 && dist(pts[0].pos, TOUR_START) < 1 && dist(pts[pts.length - 1].pos, TOUR_END) < 1;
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
      const found = issueAt(p, input);
      if (!found) continue;
      // The first thing that makes the leg unrideable outranks a closure further along it.
      if (!worst || (BLOCKING.includes(found.kind) && !BLOCKING.includes(worst.kind))) worst = { ...found, at: p };
    }
    if (worst) issues.push({ leg: i, kind: worst.kind, at: worst.at, text: `${pts[i].name} to ${pts[i + 1].name} ${worst.what}`, what: `The line ${worst.what}` });
  }
  const connected = anchored && !issues.some((issue) => BLOCKING.includes(issue.kind));
  return { connected, ok: connected && issues.length === 0, length, issues, zones };
}
