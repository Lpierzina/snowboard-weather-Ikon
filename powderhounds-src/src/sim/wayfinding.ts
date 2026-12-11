// Wayfinding: the trail signs posted at the junctions of the route network, and the navigation a driver reads off
// the Operations Map and the minimap. Everything here is derived from the route network in resort.ts. A sign is
// a thing to look at: it moves no road, blocks nothing, and changes nowhere anything can go.

import type { Vec } from './geometry';
import { AID_UNLOAD } from './evacuation';
import { closestPointOnPolyline, closestPointOnSegment, dist, distanceToPolygonEdge, normalize, pointAlong, pointInPolygon, sub } from './geometry';
import type { EdgeKind, LandmarkId, ManagedZoneId, NodeId, RouteEdge, TrailRating, TravelMode, ZoneId } from './resort';
import { EDGES, LIFT, LIFT_HALF_WIDTH, MANAGED_ZONE_IDS, NODES, NODE_NAMES, PLAY_BOUNDS, RUN_HALF_WIDTH, ZONES, edgeAllows, inBuilding, inRock, zoneAt } from './resort';
import { findRoute } from './routes';
import type { Prop } from './scenery';
import { buildScenery } from './scenery';
import type { TimberlineState, TimberlineStatus } from './timberline';
import { TIMBERLINE, TIMBERLINE_ID, timberlineNotice, timberlineShut } from './timberline';
import type { DebrisField, MissionState, ZoneState } from './types';
import { toMetres } from './units';

// ---------------------------------------------------------------------------
// Compass
// ---------------------------------------------------------------------------

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;
export type Cardinal = (typeof POINTS)[number];

/** Degrees clockwise from north for a direction on the map, where north is up and +y is downhill. 0..360. */
export function bearingOf(v: Vec): number {
  if (Math.abs(v.x) < 1e-9 && Math.abs(v.y) < 1e-9) return 0;
  const deg = (Math.atan2(v.x, -v.y) * 180) / Math.PI;
  return (deg + 360) % 360;
}

export function cardinal(bearing: number): Cardinal {
  return POINTS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];
}

/** How far to turn from one bearing to another: -180..180, positive to the right. */
export function relativeBearing(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

/** A world-unit distance as a sign or a readout gives it: metres to the nearest ten, then kilometres to one place. */
export function distanceText(units: number): string {
  const m = toMetres(units);
  if (m < 995) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return `${(Math.round(m / 100) / 10).toFixed(1)} km`;
}

// ---------------------------------------------------------------------------
// Posted signs
// ---------------------------------------------------------------------------

/** The places a sign names when a road leads to them, however many junctions away. */
export const SIGN_DESTINATIONS: readonly NodeId[] = ['plaza', 'aid', 'hut', 'cache', 'summit', 'bowl-bench'];

export interface SignDestination {
  node: NodeId;
  name: string;
  /** Metres by the roads this blade's vehicle can use. */
  distance: number;
}

/** One finger of a signpost: a board that points down the trail it names. */
export interface SignBlade {
  edgeId: string;
  /** The trail's own name: Cache Road, Homeward. */
  trail: string;
  kind: EdgeKind;
  /** Set on a rated ski run: its board is the run's own colour and says who it is for. */
  rating: TrailRating | null;
  /** Unit vector along the trail as it leaves the junction, and the same as a compass bearing. */
  dir: Vec;
  bearing: number;
  /** The next named point along the trail. */
  next: SignDestination;
  /** What the board reads: the nearest principal places this way, nearest first. Never empty. */
  to: SignDestination[];
  /** Wide enough for the snowcat. A patrol traverse and a ski trail are not. */
  snowcat: boolean;
  /** The managed zone the trail crosses, when a closure there closes the trail. */
  zoneId: ManagedZoneId | null;
  /** Place on the post: 0 is the top board. */
  tier: number;
}

export interface Signpost {
  id: string;
  node: NodeId;
  /** What the junction is called. */
  name: string;
  /** Where the post stands: off every road, clear of the timber. */
  pos: Vec;
  blades: SignBlade[];
}

/** A signpost as built, in world units. The mesh, the painted boards and the field sprite all read this. */
export const SIGN = {
  /** Post thickness, and how far it stands above the top board. */
  post: 5,
  finial: 7,
  /** Bottom of the lowest board above the snow. */
  clearance: 36,
  blade: { length: 82, height: 17, gap: 3, thick: 2, tip: 12, tail: 7 },
} as const;

/** How far a post is kept outside every route corridor, so no vehicle's lane and no rider's line reaches it. */
export const SIGN_SETBACK = 16;
/**
 * No part of a sign, post or board, comes nearer than this to the middle of a road a snowcat drives: the lane the
 * machine keeps to, half its width, and room to spare. A board is not hung over a road the cab would pass under.
 */
export const SIGN_MACHINE_ROOM = 108;
const TRUNK_ROOM = 30;
/** How near a tree or boulder a board may pass before the spot counts against the post. */
const CROWN_ROOM = 24;

/** Height of a board's lower edge above the snow at the post. */
export function bladeBase(tier: number, count: number): number {
  return SIGN.clearance + (count - 1 - tier) * (SIGN.blade.height + SIGN.blade.gap);
}

/** Height of the top of the post above the snow. */
export function postHeight(count: number): number {
  return bladeBase(0, count) + SIGN.blade.height + SIGN.finial;
}

const KIND_RANK: Record<EdgeKind, number> = { groomed: 0, 'cat-track': 1, traverse: 2, trail: 3 };

function edgesAt(node: NodeId): RouteEdge[] {
  return EDGES.filter((e) => e.a === node || e.b === node);
}

/** An edge's polyline as travelled away from one of its ends. */
function leaving(edge: RouteEdge, node: NodeId): Vec[] {
  return edge.a === node ? [...edge.points] : [...edge.points].reverse();
}

function leavingDir(edge: RouteEdge, node: NodeId): Vec {
  const pts = leaving(edge, node);
  return normalize(sub(pointAlong(pts, Math.min(70, edge.length)), pts[0]));
}

function destination(node: NodeId, distance: number): SignDestination {
  return { node, name: NODE_NAMES[node], distance };
}

function bladeFor(node: NodeId, edge: RouteEdge): SignBlade {
  const far = edge.a === node ? edge.b : edge.a;
  const next = destination(far, edge.length);
  const snowcat = edgeAllows(edge, 'snowcat');
  const mode: TravelMode = snowcat ? 'snowcat' : 'snowmobile';
  const to: SignDestination[] = [];
  if (edge.kind !== 'trail') {
    for (const place of SIGN_DESTINATIONS) {
      if (place === node) continue;
      const route = findRoute(node, place, mode);
      if (route && route.edges[0] === edge.id) to.push(destination(place, route.length));
    }
    to.sort((a, b) => a.distance - b.distance);
  }
  if (to.length === 0) to.push(next);
  const dir = leavingDir(edge, node);
  return { edgeId: edge.id, trail: edge.name, kind: edge.kind, rating: edge.rating ?? null, dir, bearing: bearingOf(dir), next, to: to.slice(0, 3), snowcat, zoneId: edge.zoneId ?? null, tier: 0 };
}

/** A junction is signed where a driver has a choice to make, or where the road changes its name. */
function signed(node: NodeId): boolean {
  const here = edgesAt(node);
  return here.length >= 3 || (here.length === 2 && here[0].name !== here[1].name);
}

function corridorGap(p: Vec): number {
  let gap = dist(p, closestPointOnSegment(p, LIFT.base, LIFT.top)) - LIFT_HALF_WIDTH;
  for (const e of EDGES) gap = Math.min(gap, closestPointOnPolyline(p, e.points).distance - RUN_HALF_WIDTH[e.kind]);
  return gap;
}

const boardTip = (post: Vec, dir: Vec): Vec => ({ x: post.x + dir.x * SIGN.blade.length, y: post.y + dir.y * SIGN.blade.length });

/** How near the middle of a road a snowcat drives a point is. */
function machineGap(p: Vec): number {
  let gap = Infinity;
  for (const e of EDGES) if (edgeAllows(e, 'snowcat')) gap = Math.min(gap, closestPointOnPolyline(p, e.points).distance);
  return gap;
}

/** True when a post at `p`, with a board down each of these directions, keeps all of itself clear of the snowcat's roads. */
function clearOfMachines(p: Vec, dirs: readonly Vec[]): boolean {
  if (machineGap(p) < SIGN_MACHINE_ROOM) return false;
  for (const d of dirs) {
    for (let along = SIGN.blade.length; along > 0; along -= 20) {
      if (machineGap({ x: p.x + d.x * along, y: p.y + d.y * along }) < SIGN_MACHINE_ROOM) return false;
    }
  }
  return true;
}

/**
 * Where a junction's post stands: the nearest spot to the junction that is outside every corridor by the setback,
 * off rock and buildings, and with room from every trunk and boulder. Open ground is preferred to a managed zone.
 */
function standFor(node: NodeId, props: readonly Prop[]): Vec | null {
  const at = NODES[node];
  const near = props.filter((p) => dist(p.pos, at) < 420);
  const dirs = edgesAt(node).map((edge) => leavingDir(edge, node));
  let best: Vec | null = null;
  let bestCost = Infinity;
  for (let r = 48; r <= 320; r += 8) {
    if (best && r > bestCost) break;
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2;
      const p = { x: Math.round(at.x + Math.cos(a) * r), y: Math.round(at.y + Math.sin(a) * r) };
      if (p.x < PLAY_BOUNDS.minX + 20 || p.x > PLAY_BOUNDS.maxX - 20 || p.y < PLAY_BOUNDS.minY + 20 || p.y > PLAY_BOUNDS.maxY - 20) continue;
      if (corridorGap(p) < SIGN_SETBACK || inRock(p) || inBuilding(p, 34)) continue;
      if (near.some((prop) => dist(prop.pos, p) < TRUNK_ROOM)) continue;
      if (!clearOfMachines(p, dirs)) continue;
      // Better a little further from the junction than a board run through the crown of a tree.
      const crowded = dirs.filter((d) => near.some((prop) => dist(prop.pos, closestPointOnSegment(prop.pos, p, boardTip(p, d))) < CROWN_ROOM)).length;
      const cost = r + (zoneAt(p) ? 90 : 0) + crowded * 45;
      if (cost < bestCost) {
        bestCost = cost;
        best = p;
      }
    }
  }
  return best;
}

function buildSignposts(props: readonly Prop[]): Signpost[] {
  const out: Signpost[] = [];
  for (const node of Object.keys(NODES) as NodeId[]) {
    if (!signed(node)) continue;
    const blades = edgesAt(node)
      .map((edge) => bladeFor(node, edge))
      .sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.bearing - b.bearing);
    blades.forEach((blade, i) => (blade.tier = i));
    // A junction with nowhere safe to stand a post goes unsigned: a sign is never stood in a lane.
    const pos = standFor(node, props);
    if (pos) out.push({ id: `sign-${node}`, node, name: NODE_NAMES[node], pos, blades });
  }
  return out;
}

let posted: Signpost[] | null = null;

/** Every signpost on the mountain. Fixed for the resort, like the trees: the same on every seed and every replay. */
export function signposts(): readonly Signpost[] {
  posted ??= buildSignposts(buildScenery());
  return posted;
}

/** How much room a sign's boards are given in standing timber, and how wide the gap that is kept open between a sign and its junction. */
export const SIGN_CLEARING = { boards: 46, sight: 30 } as const;

/**
 * True where timber would hide a sign: round its boards, and along the line from the post to the junction it
 * stands for. The forest that is only there to be looked at leaves these gaps; nothing the rules place is moved.
 */
export function signClearing(p: Vec): boolean {
  for (const post of signposts()) {
    if (Math.abs(p.x - post.pos.x) > 400 || Math.abs(p.y - post.pos.y) > 400) continue;
    if (dist(p, closestPointOnSegment(p, post.pos, NODES[post.node])) < SIGN_CLEARING.sight) return true;
    for (const blade of post.blades) {
      if (dist(p, closestPointOnSegment(p, post.pos, boardTip(post.pos, blade.dir))) < SIGN_CLEARING.boards) return true;
    }
  }
  return false;
}

export function signpostAt(node: NodeId): Signpost | null {
  return signposts().find((s) => s.node === node) ?? null;
}

// ---------------------------------------------------------------------------
// Closures
// ---------------------------------------------------------------------------

export interface RouteClosure {
  edgeId: string;
  trail: string;
  /** `run` is a rated run shut at its own gate: no zone's status has anything to do with it. */
  reason: 'zone' | 'debris' | 'run';
  /** The zone whose closure shut the trail, or whose debris lies on it. Null for a run shut at its own gate. */
  zoneId: ZoneId | null;
  /** For a run shut at its own gate: which of the ways it can be shut this is. A hold and a recheck are not a closure. */
  status?: TimberlineStatus;
  /** A few words for a readout: "Bowl Traverse closed: North Bowl". */
  text: string;
  /** Where on the trail to mark it. */
  at: Vec;
}

/** The slice of the shift a closure is read from. */
export interface ClosureSource {
  zones: Record<ZoneId, Pick<ZoneState, 'status'>>;
  debris: readonly Pick<DebrisField, 'zoneId' | 'polygon' | 'coverage'>[];
  /** The gate on Hourglass Timberline. Absent or null where the day does not operate the run. */
  timberline?: TimberlineState | null;
}

const shut = (status: ZoneState['status']): boolean => status === 'closed' || status === 'needs-recheck';

/**
 * The trails that are shut right now: a trail that crosses a managed zone while that zone is closed or waiting on
 * a recheck, and any trail with dense debris lying on it. `restricted` is the mission's own rule when it is to hand.
 */
export function routeClosures(source: ClosureSource, restricted?: (id: ZoneId) => boolean): RouteClosure[] {
  const closed = restricted ?? ((id: ZoneId): boolean => shut(source.zones[id].status));
  const out: RouteClosure[] = [];
  for (const edge of EDGES) {
    const buried = source.debris.find((d) => d.coverage > 0.5 && edge.points.some((p) => pointInPolygon(p, d.polygon)));
    if (buried) {
      const at = edge.points.find((p) => pointInPolygon(p, buried.polygon)) as Vec;
      out.push({ edgeId: edge.id, trail: edge.name, reason: 'debris', zoneId: buried.zoneId, text: `${edge.name} buried: ${ZONES[buried.zoneId].name} debris`, at: { ...at } });
    } else if (edge.zoneId && closed(edge.zoneId)) {
      out.push({ edgeId: edge.id, trail: edge.name, reason: 'zone', zoneId: edge.zoneId, text: `${edge.name} closed: ${ZONES[edge.zoneId].name}`, at: pointAlong(edge.points, edge.length / 2) });
    } else if (edge.id === TIMBERLINE_ID && source.timberline && timberlineShut(source.timberline)) {
      out.push({ edgeId: edge.id, trail: edge.name, reason: 'run', zoneId: null, text: timberlineNotice(source.timberline), status: source.timberline.status, at: { ...TIMBERLINE.gate } });
    }
  }
  return out;
}

/** The managed zones that are closed or waiting on a recheck. */
export function closedZones(source: ClosureSource, restricted?: (id: ZoneId) => boolean): ManagedZoneId[] {
  return MANAGED_ZONE_IDS.filter((id) => (restricted ? restricted(id) : shut(source.zones[id].status)));
}

/** What a board shows: open, shut by a closure, or simply not a road the snowcat fits down. */
export type BladeStatus = 'open' | 'closed' | 'no-snowcat';

export function bladeStatus(blade: SignBlade, closures: readonly RouteClosure[], mode: TravelMode = 'snowcat'): BladeStatus {
  if (closures.some((c) => c.edgeId === blade.edgeId)) return 'closed';
  if (blade.kind === 'trail' || (mode === 'snowcat' && !blade.snowcat)) return 'no-snowcat';
  return 'open';
}

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

export type Turn = 'straight' | 'bear-left' | 'bear-right' | 'left' | 'right' | 'sharp-left' | 'sharp-right' | 'u-turn' | 'arrive';

export interface NavTarget {
  name: string;
  pos: Vec;
  /** The route node the target is, when it is one. */
  node?: NodeId | null;
}

export interface NavStep {
  /** The junction, or null when the step is arriving at a point between junctions. */
  node: NodeId | null;
  name: string;
  pos: Vec;
  /** Metres by road from the vehicle. */
  distance: number;
  turn: Turn;
  /** Signed turn in degrees, positive to the right. 0 on arrival. */
  angle: number;
  /** The trail taken out of the junction, and its edge. Null on arrival. */
  onto: string | null;
  ontoEdge: string | null;
  /** The posted sign that stands at this junction, if one does. */
  signpost: string | null;
  /** One line a readout can show as it is. */
  text: string;
}

export interface Compass {
  degrees: number;
  cardinal: Cardinal;
}

export interface NavReadout {
  mode: TravelMode;
  target: NavTarget;
  /** False when no open road for this vehicle leads there: `reason` says why, and the rest is empty. */
  reachable: boolean;
  reason: string | null;
  /** The road ahead as a line on the map, from where the vehicle stands on the network to the target. */
  path: Vec[];
  nodes: NodeId[];
  edges: string[];
  /** Metres left by road, and how far the target itself lies beyond the end of the last road. */
  remaining: number;
  beyond: number;
  /** Metres between the vehicle and the centre of the nearest road it may use. */
  offRoute: number;
  /** The trail the vehicle is on. */
  on: { edgeId: string; trail: string } | null;
  /** The next junction where the driver chooses, or the arrival. */
  next: NavStep | null;
  /** Which way the vehicle points, which way the road ahead runs, and the turn between them (positive right). */
  heading: Compass;
  bearing: Compass;
  relative: number;
  /** The road ahead runs behind the vehicle: turn round. */
  reversed: boolean;
  /** Every trail shut to this vehicle right now. `detour` marks the ones the shortest way would have used. */
  closures: (RouteClosure & { detour: boolean })[];
  detour: boolean;
  /** Closed terrain the road ahead runs alongside. */
  skirting: ManagedZoneId[];
}

export interface NavRequest {
  pos: Vec;
  facing: Vec;
  mode: TravelMode;
  target: NavTarget;
  closures?: readonly RouteClosure[];
  closedZones?: readonly ManagedZoneId[];
}

interface Anchor {
  edge: RouteEdge;
  point: Vec;
  along: number;
  distance: number;
}

function anchors(p: Vec, mode: TravelMode, blocked: ReadonlySet<string>): Anchor[] {
  const all: Anchor[] = [];
  for (const edge of EDGES) {
    if (!edgeAllows(edge, mode) || blocked.has(edge.id)) continue;
    const hit = closestPointOnPolyline(p, edge.points);
    all.push({ edge, point: hit.point, along: hit.along, distance: hit.distance });
  }
  const nearest = all.reduce((d, a) => Math.min(d, a.distance), Infinity);
  // An exact centerline remains the current road, even if a nearby branch
  // would yield a shorter graph route without actually going through its junction.
  const tolerance = mode === 'snowcat' && nearest < 2 ? 2 : 30;
  return all.filter((a) => a.distance <= nearest + tolerance);
}

/** The part of an edge's polyline between two distances along it, in the order asked for. */
function span(edge: RouteEdge, from: number, to: number): Vec[] {
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  const out: Vec[] = [pointAlong(edge.points, lo)];
  let travelled = 0;
  for (let i = 1; i < edge.points.length - 1; i++) {
    travelled += dist(edge.points[i - 1], edge.points[i]);
    if (travelled > lo + 0.01 && travelled < hi - 0.01) out.push({ ...edge.points[i] });
  }
  out.push(pointAlong(edge.points, hi));
  return from <= to ? out : out.reverse();
}

interface Plan {
  length: number;
  path: Vec[];
  /** Nodes passed, in order, with the road distance to each and the edge that leaves it (null at the end of the road). */
  via: { node: NodeId; at: number; into: RouteEdge; out: RouteEdge | null }[];
  edges: RouteEdge[];
  start: Anchor;
  /** How far the target lies from the end of the planned road. */
  beyond: number;
}

function push(path: Vec[], pts: readonly Vec[]): void {
  for (const p of pts) {
    const last = path[path.length - 1];
    if (!last || dist(last, p) > 0.01) path.push({ ...p });
  }
}

const edgeById = (id: string): RouteEdge => EDGES.find((e) => e.id === id) as RouteEdge;

function plan(pos: Vec, target: NavTarget, mode: TravelMode, blocked: ReadonlySet<string>): Plan | null {
  const starts = anchors(pos, mode, blocked);
  if (starts.length === 0) return null;
  const usable = (node: NodeId): boolean => edgesAt(node).some((e) => edgeAllows(e, mode) && !blocked.has(e.id));
  // A target on a junction this vehicle can reach is that junction. Anything else is the nearest point of a road it can use.
  const node = target.node && usable(target.node) ? target.node : null;
  const near = node ? [] : anchors(target.pos, mode, blocked);
  // A target that is itself on a road is reached along that road, not left at a junction a few metres off it.
  const onRoad = near.filter((a) => a.distance < 1);
  const goals = onRoad.length > 0 ? onRoad : near;
  if (!node && goals.length === 0) return null;

  const pick: { best: Plan | null } = { best: null };
  const consider = (candidate: Plan): void => {
    if (!pick.best || candidate.length < pick.best.length - 0.01) pick.best = candidate;
  };

  for (const start of starts) {
    // Both on one road: straight along it.
    for (const goal of goals) {
      if (goal.edge !== start.edge) continue;
      const path: Vec[] = [];
      push(path, span(start.edge, start.along, goal.along));
      consider({ length: Math.abs(goal.along - start.along), path, via: [], edges: [start.edge], start, beyond: goal.distance });
    }
    for (const first of [start.edge.a, start.edge.b]) {
      const lead = first === start.edge.a ? start.along : start.edge.length - start.along;
      const leadPath = span(start.edge, start.along, first === start.edge.a ? 0 : start.edge.length);
      const finish = (last: NodeId, tail: Anchor | null): void => {
        const route = findRoute(first, last, mode, blocked);
        if (!route) return;
        const tailLength = tail ? (last === tail.edge.a ? tail.along : tail.edge.length - tail.along) : 0;
        const edges = [start.edge, ...route.edges.map(edgeById), ...(tail ? [tail.edge] : [])];
        const path: Vec[] = [];
        push(path, leadPath);
        push(path, route.points);
        if (tail) push(path, span(tail.edge, last === tail.edge.a ? 0 : tail.edge.length, tail.along));
        const via: Plan['via'] = [];
        let at = lead;
        route.nodes.forEach((n, i) => {
          if (i > 0) at += edgeById(route.edges[i - 1]).length;
          via.push({ node: n, at, into: edges[i], out: edges[i + 1] ?? null });
        });
        consider({ length: lead + route.length + tailLength, path, via, edges, start, beyond: tail ? tail.distance : dist(NODES[last], target.pos) });
      };
      if (node) finish(node, null);
      for (const goal of goals) {
        if (goal.edge === start.edge) continue;
        finish(goal.edge.a, goal);
        finish(goal.edge.b, goal);
      }
    }
  }
  return pick.best;
}

function turnOf(angle: number): Turn {
  const a = Math.abs(angle);
  const side = angle < 0 ? 'left' : 'right';
  if (a <= 22) return 'straight';
  if (a <= 55) return `bear-${side}`;
  if (a <= 125) return side;
  if (a <= 160) return `sharp-${side}`;
  return 'u-turn';
}

const TURN_TEXT: Record<Turn, string> = {
  straight: 'Continue',
  'bear-left': 'Bear left',
  'bear-right': 'Bear right',
  left: 'Turn left',
  right: 'Turn right',
  'sharp-left': 'Sharp left',
  'sharp-right': 'Sharp right',
  'u-turn': 'Turn back',
  arrive: 'Arrive',
};

export function turnLabel(turn: Turn): string {
  return TURN_TEXT[turn];
}

function stepAt(planned: Plan, target: NavTarget, mode: TravelMode, blocked: ReadonlySet<string>): NavStep {
  for (const stop of planned.via) {
    if (!stop.out) break;
    const choices = edgesAt(stop.node).filter((e) => edgeAllows(e, mode) && !blocked.has(e.id)).length;
    // Riding back down the road just driven is a turn too: a sign names it rather than leaving the driver guessing.
    const back = stop.out === stop.into;
    if (choices < 3 && stop.out.name === stop.into.name && !back) continue;
    const inward = [...leaving(stop.into, stop.node)].reverse();
    const arriving = normalize(sub(inward[inward.length - 1], pointAlong(inward, Math.max(0, stop.into.length - Math.min(70, stop.into.length)))));
    const angle = back ? 180 : relativeBearing(bearingOf(arriving), bearingOf(leavingDir(stop.out, stop.node)));
    const turn = turnOf(angle);
    const onto = stop.out.name;
    const text = turn === 'straight' ? `Continue on ${onto}` : `${TURN_TEXT[turn]} onto ${onto}`;
    return { node: stop.node, name: NODE_NAMES[stop.node], pos: { ...NODES[stop.node] }, distance: stop.at, turn, angle, onto, ontoEdge: stop.out.id, signpost: signed(stop.node) ? `sign-${stop.node}` : null, text };
  }
  const end = planned.path[planned.path.length - 1];
  const last = planned.via[planned.via.length - 1];
  const atNode = last && !last.out ? last.node : null;
  return { node: atNode, name: target.name, pos: { ...end }, distance: planned.length, turn: 'arrive', angle: 0, onto: null, ontoEdge: null, signpost: atNode && signed(atNode) ? `sign-${atNode}` : null, text: planned.beyond > OFF_ROAD ? `Road ends ${distanceText(planned.beyond)} short of ${target.name}` : `Arrive at ${target.name}` };
}

function compass(degrees: number): Compass {
  return { degrees: Math.round(degrees) % 360, cardinal: cardinal(degrees) };
}

/** A target further than this from the end of the last road is not arrived at by driving: the readout says how far short the road stops. */
export const OFF_ROAD = 40;
/** A road this near closed terrain is said to run beside it. */
const SKIRT = 130;
const MODE_ROAD: Record<TravelMode, string> = { snowcat: 'cat road', snowmobile: 'patrol route' };

/**
 * The way from where a vehicle is to where it is going, by the roads it may use and round whatever is shut: the
 * line to draw on the map, the next junction and what to do there, how far is left, and which way to point.
 */
export function navigate(request: NavRequest): NavReadout {
  const { pos, mode, target } = request;
  const closures = request.closures ?? [];
  const blocked = new Set(closures.map((c) => c.edgeId));
  const heading = bearingOf(request.facing);
  const shut = closures.filter((c) => edgeAllows(edgeById(c.edgeId), mode));
  const planned = plan(pos, target, mode, blocked);
  const direct = blocked.size > 0 ? plan(pos, target, mode, new Set()) : planned;
  const used = new Set(direct?.edges.map((e) => e.id) ?? []);
  const flagged = shut.map((c) => ({ ...c, detour: used.has(c.edgeId) }));
  const detour = flagged.some((c) => c.detour);

  if (!planned) {
    const anchor = anchors(pos, mode, blocked)[0] ?? null;
    return {
      mode, target, reachable: false,
      reason: detour ? `No open ${MODE_ROAD[mode]} to ${target.name}: ${flagged.filter((c) => c.detour).map((c) => c.text).join('; ')}` : `No ${MODE_ROAD[mode]} leads to ${target.name}`,
      path: [], nodes: [], edges: [], remaining: 0, beyond: 0, offRoute: anchor?.distance ?? 0,
      on: anchor ? { edgeId: anchor.edge.id, trail: anchor.edge.name } : null,
      next: null, heading: compass(heading), bearing: compass(heading), relative: 0, reversed: false,
      closures: flagged, detour, skirting: [],
    };
  }

  // Which way the road runs from here: a point a little way down it, so a kink under the tracks does not swing the needle.
  const ahead = planned.length > 1 ? pointAlong(planned.path, Math.min(90, planned.length)) : target.pos;
  const from = dist(ahead, pos) > 1 ? pos : planned.path[0];
  const bearing = dist(ahead, from) > 0.5 ? bearingOf(sub(ahead, from)) : heading;
  const relative = relativeBearing(heading, bearing);
  const zones = request.closedZones ?? [];
  const skirting = zones.filter((id) => {
    const polygon = ZONES[id].polygon;
    for (let d = 0; d <= planned.length; d += 40) {
      const p = pointAlong(planned.path, d);
      if (pointInPolygon(p, polygon) || distanceToPolygonEdge(p, polygon) < SKIRT) return true;
    }
    return false;
  });

  return {
    mode, target, reachable: true, reason: null,
    path: planned.path,
    nodes: planned.via.map((v) => v.node),
    edges: planned.edges.map((e) => e.id),
    remaining: planned.length,
    beyond: planned.beyond,
    offRoute: planned.start.distance,
    on: { edgeId: planned.start.edge.id, trail: planned.start.edge.name },
    next: stepAt(planned, target, mode, blocked),
    heading: compass(heading),
    bearing: compass(bearing),
    relative,
    reversed: Math.abs(relative) > 125 && planned.length > 30,
    closures: flagged,
    detour,
    skirting,
  };
}

// ---------------------------------------------------------------------------
// The shift's own target
// ---------------------------------------------------------------------------

const LANDMARK_NODE: Partial<Record<LandmarkId, NodeId>> = {
  'base-lodge': 'plaza',
  'patrol-hut': 'hut',
  'aid-station': 'aid',
  'tower-three': 'tower-three',
  'timberline-cache': 'cache',
  'summit-station': 'summit',
  'bowl-shoulder': 'bowl-shoulder',
  'kestrel-notch': 'kestrel-notch',
  'glades-gate': 'glades-gate',
  'bowl-gate': 'bowl-gate',
  'bowl-bench': 'bowl-bench',
  'bench-lz': 'lz',
  'rope-gate': 'rope-gate',
  'hourglass-toe': 'hourglass-toe',
};

export function nodeTarget(node: NodeId): NavTarget {
  return { name: NODE_NAMES[node], pos: { ...NODES[node] }, node };
}

/**
 * Where a snowcat with a patient aboard is driven to: the marked unloading bay on the approach to the Base Aid
 * Station, which is short of the `aid` node. It is a point on that road, not a junction, so the road ends there.
 */
export function aidBayTarget(): NavTarget {
  return { name: NODE_NAMES.aid, pos: { ...AID_UNLOAD.center }, node: null };
}

export function landmarkNode(id: LandmarkId | null): NodeId | null {
  return (id && LANDMARK_NODE[id]) || null;
}

/** The slice of the shift the driver's target is read from. */
export type NavSource = Pick<MissionState, 'player' | 'cat' | 'patient' | 'waypoint' | 'phase'> & ClosureSource;

/**
 * Where the player at the snowcat's controls is going. A patient aboard goes to the Base Aid Station's unloading
 * bay and nowhere else. Otherwise it is the waypoint the player set, and failing that the pickup while there is somebody to fetch.
 * Null when the player is not driving, or has nowhere to go yet.
 */
export function driverTarget(s: NavSource, pickup: NodeId = 'bowl-bench'): NavTarget | null {
  if (s.player.mode !== 'snowcat') return null;
  if (s.patient?.carrier === 'snowcat') return aidBayTarget();
  if (s.waypoint) return { name: s.waypoint.label, pos: { ...s.waypoint.pos }, node: landmarkNode(s.waypoint.landmarkId) };
  if ((s.phase === 'incident' || s.phase === 'evacuation') && s.patient && s.patient.carrier !== 'delivered') return nodeTarget(pickup);
  return null;
}

/** The whole readout for the player driving the snowcat, or null when they are not, or have no target. */
export function driverNav(s: NavSource, restricted?: (id: ZoneId) => boolean, target: NavTarget | null = driverTarget(s)): NavReadout | null {
  if (!target || s.player.mode !== 'snowcat') return null;
  return navigate({
    pos: s.cat.pos,
    facing: s.cat.facing,
    mode: 'snowcat',
    target,
    closures: routeClosures(s, restricted),
    closedZones: closedZones(s, restricted),
  });
}
