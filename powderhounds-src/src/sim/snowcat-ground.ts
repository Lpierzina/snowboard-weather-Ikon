// The resort as the driven snowcat meets it: which roads it may use, what stands beside them, how soft the snow
// on them is, and where it is put back when it is stuck. `snowcat-drive.ts` is the machine; this is the ground.
//
// The snowcat keeps to the roads wide enough for it (`edgeAllows(edge, 'snowcat')`) and to a corridor either side
// of their middles, exactly as it always has. A road shut by a closed zone is not part of that network, and dense
// debris is not driven into. Both are the same rules the signposts and the route planner read in `wayfinding.ts`,
// so a sign that says a road is shut and a machine that will not take it never disagree.
//
// What is built is solid wherever it stands, the middle of a road included: the walls are the masses of
// `buildings.ts`, the ones that are drawn, with the legs of the lift terminals and the lift towers. Where a road
// was drawn straight through a building (Cache Road through the Patrol Hut) the road is still the route, and the
// machine goes round the building on a shoulder that is part of that road: open when it is, shut when it is.
//
// The machine is held off a wall by its middle, not by its blade: each wall keeps the middle of the machine half
// its width away where the roads leave that room, and less where a road passes nearer than that. Nose on to such a
// wall, the blade is still drawn into it. The roads of this mountain run nearer their buildings than the machine is
// long (it is 188 from blade to hitch and 96 across), so a hull that kept its whole length out of every wall could
// not pass the Base Lodge or reach the Patrol Hut's door.
//
// The lift is the other thing it is kept clear of, and that one is overhead. The machine is 102 from the snow to
// its roof. The canopy of a lift terminal and the haul rope near one hang lower than that, so the ground under
// them is no more the machine's than a wall is (`catOverhead`): it is stopped beside them, and a road that runs on
// under one, the top of Homeward into the Summit Station, ends for the machine where the rope comes down. Out on
// the line the towers carry the rope over its roads with room for a loaded chair (`lift-profile.ts`).
//
// Where it is parked and looked at is the exception. The road to the Base Aid Station ends 24 from the receiving
// wall, and the machine does not go there: it is unloaded in the marked bay partway down that
// approach (`AID_UNLOAD`), where it can be turned right round with nothing in reach, and the approach beyond the
// end of the bay is not its road. A machine driven in until it stops is standing in the bay. Somewhere it is sent
// further down that road, the Aid Station and its door included, is the bay.

import type { Rect } from './buildings';
import { STRUCTURE_PLANS, TERMINAL_PLANS, massRect } from './buildings';
import type { Vec } from './geometry';
import { closestPointOnPolyline, closestPointOnSegment, dist, pointAlong, polylineLength } from './geometry';
import { AID_UNLOAD, EVAC } from './evacuation';
import { LIFT_ROPE, liftProfile } from './lift-profile';
import type { RouteEdge, ZoneId } from './resort';
import { EDGES, LIFT, LIFT_TOWERS, edgeAllows, nearestOnNetwork } from './resort';
import type { Surface } from './snow';
import type { SnowcatSolid } from './snowcat-drive';
import { terrainHeight } from './terrain-height';

/** Tunable. World units. */
export const CAT_ROAD = {
  /** How far either side of a road's middle the machine may be. */
  corridor: EVAC.catCorridor,
  /** Past the corridor by more than this it counts as off its road, rather than on its edge. */
  slack: 0.5,
  /**
   * Nothing that stands beside a road reaches nearer than this to its middle: a wall or a tower gives up its
   * clearance, never the road. Only a building the road itself runs into stands on the middle of one.
   */
  lane: 12,
  /** Half the machine's width: how far a wall keeps its middle off, wherever the roads leave that room. */
  hull: 48,
  /** The least a wall keeps it off, where a road ends at a door. */
  body: 12,
  /** Half the thickness of a lift tower or a terminal leg. */
  post: 5,
  /** How far past the middle of its unloading bay, along the approach, the machine's road ends. */
  bayEnd: 10,
  /**
   * The way round a building a road runs into: how far out from the corners its line is, how far clear of the
   * building a line steered along is kept, how far either side of the way round the machine may be, and how far
   * before and after the building it leaves the road and rejoins it.
   */
  bypassSpace: 20,
  sight: 16,
  shoulder: 30,
  bypassLead: 60,
  /** Out toward the edge of the corridor the snow is unpacked: where that starts, as a share of it, and how soft it gets. */
  shoulderFrom: 0.6,
  shoulderDepth: 0.45,
  /** What a full storm lays over a packed road. */
  snowfallDepth: 0.25,
  /** How finely a road is searched for somewhere to put a stuck machine back. */
  recoveryStep: 24,
  /** The least there is between the roof of the machine and whatever hangs over it, anywhere it may stand. */
  headroom: 8,
  /** How finely the haul rope is read along the lift line for where it hangs too low. */
  ropeStep: 6,
} as const;

/**
 * The machine as it is drawn, from above. `swing` is how far the farthest part of it is from its middle, the blade
 * carried as it always is and the doors either way: its room to turn on the spot.
 */
export const CAT_HULL = { length: 188, width: 96, swing: 110, height: 102 } as const;

/**
 * How high over the snow a haul rope has to be for the machine to stand under it: its roof, an empty chair hanging
 * from the rope, and room to spare. Where the middle of one of its roads passes under, the towers give it a loaded
 * chair's worth (`CAT_ROPE_CLEAR.road`).
 */
export const CAT_ROPE_CLEAR = {
  anywhere: CAT_HULL.height + LIFT_ROPE.chair + CAT_ROAD.headroom,
  road: CAT_HULL.height + LIFT_ROPE.carrier + CAT_ROAD.headroom,
} as const;

/** What the machine is against where the haul rope hangs too low to pass under. */
export const CAT_LOW_ROPE = 'the low haul rope of the Stormline Chair';

/** What the machine is against where its road ends at the far side of the unloading bay. */
export const CAT_BAY_END = 'the end of the unloading bay';

/** How soft each surface is under the belts: 0 packed hard to 1 deep and loose. */
export const CAT_SURFACE_DEPTH: Record<Surface, number> = { groomed: 0.08, 'wind-packed': 0.18, tracked: 0.28, powder: 0.62, deep: 1, icy: 0.04 };

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

const ROADS: readonly RouteEdge[] = EDGES.filter((edge) => edgeAllows(edge, 'snowcat'));

/** The roads a snowcat fits on. */
export function catRoads(): readonly RouteEdge[] {
  return ROADS;
}

/** A road the snowcat may not take because the zone it crosses is shut: the same rule `routeClosures` reads. */
export function catRoadShut(edge: RouteEdge, restricted: (id: ZoneId) => boolean): boolean {
  return !!edge.zoneId && restricted(edge.zoneId);
}

/** Every snowcat road shut by a closed zone right now. */
export function shutCatRoads(restricted: (id: ZoneId) => boolean): Set<string> {
  const shut = new Set<string>();
  for (const edge of ROADS) if (catRoadShut(edge, restricted)) shut.add(edge.id);
  return shut;
}

/** What is closed to the machine at this moment. The mission owns both. */
export interface CatRules {
  /** Ids of the roads shut by a closed zone. */
  shut: ReadonlySet<string>;
  /** Dense avalanche debris lies at this point. */
  debris(p: Vec): boolean;
}

/** How far a point is from the middle of the nearest road that is open to the snowcat. Infinity when none is. */
export function catRoadDistance(p: Vec, shut?: ReadonlySet<string>): number {
  return nearestOnNetwork(p, 'snowcat', shut)?.distance ?? Infinity;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A building's wall with the room the machine keeps from it: `mass` is the wall, the box is how far that room reaches. */
interface Wall extends Box {
  mass: Box;
  clearance: number;
  kind: string;
}

interface Post {
  pos: Vec;
  r: number;
  kind: string;
}

/** A way round a building that stands on a road: part of that road, on its shoulder. */
export interface CatBypass {
  /** The road it belongs to. It is open when the road is, and shut when the road is. */
  edge: RouteEdge;
  /** What it goes round. */
  round: string;
  /** From the road, round the corners, and back to the road. */
  points: readonly Vec[];
}

const boxOf = (r: Rect): Box => ({ left: r.minX, right: r.maxX, top: r.minY, bottom: r.maxY });

const grown = (box: Box, by: number): Box => ({ left: box.left - by, right: box.right + by, top: box.top - by, bottom: box.bottom + by });

const within = (box: Box, p: Vec): boolean => p.x > box.left && p.x < box.right && p.y > box.top && p.y < box.bottom;

/** The part of the way from `a` to `b` that is inside a box, as shares of it. Null when none of it is. */
function span(box: Box, a: Vec, b: Vec): [number, number] | null {
  let first = 0;
  let last = 1;
  const axes = [
    [a.x, b.x - a.x, box.left, box.right],
    [a.y, b.y - a.y, box.top, box.bottom],
  ];
  for (const [pos, delta, low, high] of axes) {
    if (Math.abs(delta) < 1e-9) {
      if (pos <= low || pos >= high) return null;
      continue;
    }
    const near = (low - pos) / delta;
    const far = (high - pos) / delta;
    first = Math.max(first, Math.min(near, far));
    last = Math.min(last, Math.max(near, far));
    if (first >= last) return null;
  }
  return [first, last];
}

const cornersOf = (box: Box, out = 0): Vec[] => [
  { x: box.left - out, y: box.top - out },
  { x: box.right + out, y: box.top - out },
  { x: box.right + out, y: box.bottom + out },
  { x: box.left - out, y: box.bottom + out },
];

/** How far a stretch of road is from a wall. Nothing when it runs into it. */
function gapTo(box: Box, a: Vec, b: Vec): number {
  if (span(box, a, b)) return 0;
  const off = (p: Vec): number => Math.hypot(Math.max(box.left - p.x, 0, p.x - box.right), Math.max(box.top - p.y, 0, p.y - box.bottom));
  let gap = Math.min(off(a), off(b));
  for (const c of cornersOf(box)) gap = Math.min(gap, dist(c, closestPointOnSegment(c, a, b)));
  return gap;
}

/** The way round a box for a road that runs into it: off the road before it, round the nearer pair of corners, and back on. */
function wayRound(edge: RouteEdge, box: Box): Vec[] | null {
  let enter = Infinity;
  let leave = -Infinity;
  let run = 0;
  for (let i = 1; i < edge.points.length; i++) {
    const a = edge.points[i - 1];
    const b = edge.points[i];
    const seg = dist(a, b);
    const inside = span(box, a, b);
    if (inside) {
      enter = Math.min(enter, run + inside[0] * seg);
      leave = Math.max(leave, run + inside[1] * seg);
    }
    run += seg;
  }
  if (enter > leave) return null;
  const from = pointAlong(edge.points, enter);
  const to = pointAlong(edge.points, leave);
  const cx = to.x - from.x;
  const cy = to.y - from.y;
  const start = pointAlong(edge.points, Math.max(0, enter - CAT_ROAD.bypassLead));
  const end = pointAlong(edge.points, Math.min(run, leave + CAT_ROAD.bypassLead));
  let best: Vec[] | null = null;
  let bestLength = Infinity;
  for (const side of [1, -1]) {
    const round = cornersOf(box, CAT_ROAD.bypassSpace)
      .filter((c) => side * (cx * (c.y - from.y) - cy * (c.x - from.x)) > 0)
      .sort((p, q) => (p.x - q.x) * cx + (p.y - q.y) * cy);
    if (round.length === 0) continue;
    const points = [start, ...round, end];
    const length = polylineLength(points);
    if (length < bestLength) {
      bestLength = length;
      best = points;
    }
  }
  return best;
}

const clearanceFor = (gap: number, least: number, most: number): number => clamp(gap - CAT_ROAD.lane, least, most);

function survey(): { walls: Wall[]; canopies: Wall[]; posts: Post[]; bypasses: CatBypass[] } {
  const walls: Wall[] = [];
  const canopies: Wall[] = [];
  const posts: Post[] = [];
  const bypasses: CatBypass[] = [];
  for (const plan of STRUCTURE_PLANS) {
    const masses = plan.masses.map((mass) => boxOf(massRect(plan, mass)));
    const into: RouteEdge[] = [];
    let gap = Infinity;
    for (const edge of ROADS) {
      let nearest = Infinity;
      for (let i = 1; i < edge.points.length; i++) for (const mass of masses) nearest = Math.min(nearest, gapTo(mass, edge.points[i - 1], edge.points[i]));
      if (nearest === 0) into.push(edge);
      else gap = Math.min(gap, nearest);
    }
    const clearance = clearanceFor(gap, CAT_ROAD.body, CAT_ROAD.hull);
    const kind = `the ${plan.name}`;
    for (const mass of masses) {
      const wall = { ...grown(mass, clearance), mass, clearance, kind };
      walls.push(wall);
      for (const edge of into) {
        const points = wayRound(edge, wall);
        if (points) bypasses.push({ edge, round: plan.name, points });
      }
    }
  }
  // The canopy of a lift terminal is lower than the machine's roof: nothing of it goes under one. A road that runs
  // on under one has no way round. It ends there, for the machine.
  for (const terminal of TERMINAL_PLANS) {
    const mass: Box = { left: terminal.anchor.x - terminal.w / 2, right: terminal.anchor.x + terminal.w / 2, top: terminal.anchor.y - terminal.d / 2, bottom: terminal.anchor.y + terminal.d / 2 };
    let gap = Infinity;
    for (const edge of ROADS) {
      let nearest = Infinity;
      for (let i = 1; i < edge.points.length; i++) nearest = Math.min(nearest, gapTo(mass, edge.points[i - 1], edge.points[i]));
      if (nearest > 0) gap = Math.min(gap, nearest);
    }
    const clearance = clearanceFor(gap, CAT_ROAD.body, CAT_ROAD.hull);
    canopies.push({ ...grown(mass, clearance), mass, clearance, kind: `the canopy of the ${terminal.name}` });
  }
  const post = (pos: Vec, kind: string): void => {
    posts.push({ pos, kind, r: clearanceFor(catRoadDistance(pos), CAT_ROAD.post + CAT_ROAD.body, CAT_ROAD.post + CAT_ROAD.hull) });
  };
  for (const terminal of TERMINAL_PLANS) for (const leg of terminal.legs) post({ x: terminal.anchor.x + leg.x, y: terminal.anchor.y + leg.y }, `a leg of the ${terminal.name}`);
  for (const tower of LIFT_TOWERS) post(tower.pos, 'a lift tower');
  return { walls, canopies, posts, bypasses };
}

const BUILT = survey();
const WALLS: readonly Wall[] = BUILT.walls;
const CANOPIES: readonly Wall[] = BUILT.canopies;
const POSTS: readonly Post[] = BUILT.posts;

/** The lift line from the base terminal to the summit one: how long it is, which way it runs, and which way is across it. */
const LINE = (() => {
  const length = dist(LIFT.base, LIFT.top);
  const along = { x: (LIFT.top.x - LIFT.base.x) / length, y: (LIFT.top.y - LIFT.base.y) / length };
  return { length, along, across: { x: -along.y, y: along.x } };
})();

/** A stretch of the lift line where the haul rope hangs too low for the machine: from and to, as distances up the line from the base terminal. */
interface LowRope {
  from: number;
  to: number;
}

/**
 * Where the rope is too low, read off the lift's own section standing on the mountain's own snow: at each terminal,
 * where it comes down to boarding height, and wherever else a tower does not carry it high enough.
 */
function lowRope(clearance: number): LowRope[] {
  const lift = liftProfile(terrainHeight);
  const runs: LowRope[] = [];
  let open: LowRope | null = null;
  const steps = Math.ceil(LINE.length / CAT_ROAD.ropeStep);
  for (let i = 0; i <= steps; i++) {
    const up = (i / steps) * LINE.length;
    const y = LIFT.base.y + LINE.along.y * up;
    let clear = Infinity;
    for (const side of [-1, 1]) {
      const [x, , height] = lift.cable(y, side);
      clear = Math.min(clear, height - terrainHeight(x, y));
    }
    if (clear < clearance) {
      if (open) open.to = up;
      else runs.push((open = { from: up, to: up }));
    } else open = null;
  }
  // Read a step coarse, so a step is given away at each end; the ends at the terminals run on under their canopies.
  return runs.map((run) => ({ from: run.from <= 0 ? -Infinity : run.from - CAT_ROAD.ropeStep, to: run.to >= LINE.length ? Infinity : run.to + CAT_ROAD.ropeStep }));
}

const LOW_ROPE: readonly LowRope[] = lowRope(CAT_ROPE_CLEAR.anywhere);
const LOADED_LOW_ROPE: readonly LowRope[] = lowRope(CAT_ROPE_CLEAR.road);
/** How far either side of the lift line the middle of the machine is kept where the rope is low: the rope, and half its width. */
const ROPE_REACH = LIFT_ROPE.offset + CAT_ROAD.hull;

/**
 * How far inside the ground under a low rope a point is, and the way out of it. Nothing outside it. The machine
 * is kept half its width from the rope either side, and half its width short of where the rope gets low.
 */
function underRope(p: Vec): { depth: number; out: Vec } | null {
  const dx = p.x - LIFT.base.x;
  const dy = p.y - LIFT.base.y;
  const up = dx * LINE.along.x + dy * LINE.along.y;
  const off = dx * LINE.across.x + dy * LINE.across.y;
  const side = ROPE_REACH - Math.abs(off);
  if (side <= 0) return null;
  for (const run of LOW_ROPE) {
    const below = up - (run.from - CAT_ROAD.hull);
    const above = run.to + CAT_ROAD.hull - up;
    if (below <= 0 || above <= 0) continue;
    const sign = off < 0 ? -1 : 1;
    if (side <= below && side <= above) return { depth: side, out: { x: LINE.across.x * sign, y: LINE.across.y * sign } };
    return below < above ? { depth: below, out: { x: -LINE.along.x, y: -LINE.along.y } } : { depth: above, out: { ...LINE.along } };
  }
  return null;
}
const BYPASSES: readonly CatBypass[] = BUILT.bypasses;
/** Beyond this from every point of a bypass, it is not the lane a machine is nearest. */
const BYPASS_REACH = 240;
const BYPASS_BOUNDS: readonly Box[] = BYPASSES.map((way) => ({
  left: Math.min(...way.points.map((p) => p.x)) - BYPASS_REACH,
  right: Math.max(...way.points.map((p) => p.x)) + BYPASS_REACH,
  top: Math.min(...way.points.map((p) => p.y)) - BYPASS_REACH,
  bottom: Math.max(...way.points.map((p) => p.y)) + BYPASS_REACH,
}));

/**
 * Where a road stops being the machine's short of the end of it. The approach to the Base Aid Station is its road
 * as far as the end of its unloading bay; a road that runs on under the lift is its road as far as its blade can
 * go with the roof clear.
 */
interface RoadEnd {
  edge: RouteEdge;
  /** How far along the road, from its `a` end, the machine's part of it stops. */
  limit: number;
  /** Which part is not its: beyond `limit`, toward the `b` end, or short of it, toward the `a` end. */
  beyond: 1 | -1;
  kind: string;
}

const BAY_ROAD = ROADS.find((edge) => edge.id === AID_UNLOAD.road) as RouteEdge;
const BAY_END = AID_UNLOAD.along + CAT_ROAD.bayEnd;
const BAY_STOP: RoadEnd = { edge: BAY_ROAD, limit: BAY_END, beyond: 1, kind: CAT_BAY_END };

/** What hangs too low over a point, with no room kept from it: only what is straight overhead. */
function hanging(p: Vec, room: number): string | null {
  for (const canopy of CANOPIES) if (offWall(canopy.mass, p) < room) return canopy.kind;
  const dx = p.x - LIFT.base.x;
  const dy = p.y - LIFT.base.y;
  const up = dx * LINE.along.x + dy * LINE.along.y;
  const off = Math.abs(dx * LINE.across.x + dy * LINE.across.y);
  if (off >= LIFT_ROPE.offset + room) return null;
  return LOW_ROPE.some((run) => up > run.from - room && up < run.to + room) ? CAT_LOW_ROPE : null;
}

/** What hangs too low over any part of the machine, stood at a point and pointed along a heading. */
function overHull(at: Vec, heading: number): string | null {
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  const l = CAT_HULL.length / 2;
  const w = CAT_HULL.width / 2;
  for (let i = -8; i <= 8; i++) {
    for (let j = -4; j <= 4; j++) {
      const along = (i / 8) * l;
      const across = (j / 4) * w;
      const what = hanging({ x: at.x + fx * along - fy * across, y: at.y + fy * along + fx * across }, CAT_ROAD.headroom);
      if (what) return what;
    }
  }
  return null;
}

/**
 * The roads that run on under the lift, and how far up each the machine goes: followed down its middle, as far as
 * the whole of it, blade to hitch, is out from under whatever hangs lower than its roof.
 */
function underLift(): RoadEnd[] {
  const ends: RoadEnd[] = [];
  for (const edge of ROADS) {
    for (const beyond of [-1, 1] as const) {
      const end = beyond < 0 ? 0 : edge.length;
      if (!hanging(pointAlong(edge.points, end), 0)) continue;
      let kind: string = CAT_LOW_ROPE;
      let limit = end;
      for (let run = 0; run <= edge.length; run += 2) {
        const along = end - beyond * run;
        const at = pointAlong(edge.points, along);
        const ahead = pointAlong(edge.points, clamp(along + beyond * 2, 0, edge.length));
        const behind = pointAlong(edge.points, clamp(along - beyond * 2, 0, edge.length));
        const what = overHull(at, Math.atan2(ahead.y - behind.y, ahead.x - behind.x));
        limit = along;
        if (!what) break;
        kind = what;
      }
      ends.push({ edge, limit, beyond, kind });
    }
  }
  return ends;
}

const LIFT_STOPS: readonly RoadEnd[] = underLift();

/**
 * How far past the end of the machine's part of a road a point is. Nothing short of it, and nothing for a point
 * that is nearer some other road the machine uses: only what that road itself leads to is beyond it.
 */
function pastEnd(stop: RoadEnd, p: Vec): number {
  const { along, distance } = closestPointOnPolyline(p, stop.edge.points);
  const past = (along - stop.limit) * stop.beyond;
  // The receiving door and nearby landmarks can resolve to the stop; a distant parallel road cannot.
  if (past <= 0 || distance > EVAC.deliverRange) return 0;
  return nearestOnNetwork(p, 'snowcat')?.edge === stop.edge ? past : 0;
}

/** How far down the approach past the end of the unloading bay a point is. */
const pastBay = (p: Vec): number => pastEnd(BAY_STOP, p);

/** What the machine would be under at a point that is past where its road ends under the lift. Null anywhere else. */
function pastLift(p: Vec): RoadEnd | null {
  for (const stop of LIFT_STOPS) if (pastEnd(stop, p) > 0) return stop;
  return null;
}

/** The ways round the buildings that stand on a snowcat road. */
export function catBypasses(): readonly CatBypass[] {
  return BYPASSES;
}

interface LaneHit {
  point: Vec;
  distance: number;
  /** How far either side of its middle this lane reaches. */
  half: number;
}

/** The lane a point is in, or is nearest the edge of: an open road, or the way round a building on one. */
function nearestLane(p: Vec, shut?: ReadonlySet<string>): LaneHit | null {
  const road = nearestOnNetwork(p, 'snowcat', shut);
  let best: LaneHit | null = road ? { point: road.point, distance: road.distance, half: CAT_ROAD.corridor } : null;
  for (let i = 0; i < BYPASSES.length; i++) {
    if (shut?.has(BYPASSES[i].edge.id) || !within(BYPASS_BOUNDS[i], p)) continue;
    const hit = closestPointOnPolyline(p, BYPASSES[i].points);
    if (!best || hit.distance - CAT_ROAD.shoulder < best.distance - best.half) best = { point: hit.point, distance: hit.distance, half: CAT_ROAD.shoulder };
  }
  return best;
}

/** How far outside every lane open to the snowcat a point is. Nothing, or less, on one. Infinity when none is open. */
export function catOffRoad(p: Vec, shut?: ReadonlySet<string>): number {
  const hit = nearestLane(p, shut);
  return hit ? hit.distance - hit.half : Infinity;
}

/** Whether the machine may stand here: on a road open to it or the way round a building on one, and out of dense debris. */
export function catAllowed(p: Vec, rules: CatRules): boolean {
  return catOffRoad(p, rules.shut) <= CAT_ROAD.slack && !rules.debris(p);
}

const OFF_ROAD = 'Off the snowcat road';
const DEBRIS = 'Dense debris across the road';

function offReason(p: Vec, shut: ReadonlySet<string>): string {
  if (shut.size === 0) return OFF_ROAD;
  const any = nearestOnNetwork(p, 'snowcat');
  return any && shut.has(any.edge.id) && any.distance <= CAT_ROAD.corridor + CAT_ROAD.slack ? `${any.edge.name} is closed` : OFF_ROAD;
}

/**
 * Authorization for one move of the machine. Null when it may end at `to`. Otherwise where it may end instead:
 * along the edge of its road when it is pushed against one, or where it started when the way is shut. A machine
 * that is already off its road (a closure came down on it) may only make moves that bring it back.
 */
export function catConfine(from: Vec, to: Vec, rules: CatRules): { pos: Vec; reason: string } | null {
  const hit = nearestLane(to, rules.shut);
  if (!hit) return { pos: { ...from }, reason: 'No road is open to the snowcat' };
  let end = to;
  let reason: string | null = null;
  const over = hit.distance - hit.half;
  if (over > 1e-9) {
    const was = catOffRoad(from, rules.shut);
    if (was > CAT_ROAD.slack) {
      if (over >= was - 1e-6) return { pos: { ...from }, reason: offReason(to, rules.shut) };
    } else {
      const k = hit.half / hit.distance;
      end = { x: hit.point.x + (to.x - hit.point.x) * k, y: hit.point.y + (to.y - hit.point.y) * k };
      reason = offReason(to, rules.shut);
    }
  }
  if (rules.debris(end)) {
    const inside = rules.debris(from);
    // Standing in it is refused; driving on through it is not, so that it can always get out.
    if (!inside || (from.x === to.x && from.y === to.y)) return { pos: { ...from }, reason: DEBRIS };
  }
  return reason ? { pos: end, reason } : null;
}

/** The way out of a wall for a point inside it: through its nearest side. */
function wayOut(box: Box, p: Vec): Vec {
  const sides: [number, Vec][] = [
    [p.x - box.left, { x: -1, y: 0 }],
    [box.right - p.x, { x: 1, y: 0 }],
    [p.y - box.top, { x: 0, y: -1 }],
    [box.bottom - p.y, { x: 0, y: 1 }],
  ];
  let best = sides[0];
  for (const side of sides) if (side[0] < best[0]) best = side;
  return best[1];
}

/** How far a point is from a wall: less than nothing inside it, by how far it is in. */
function offWall(mass: Box, p: Vec): number {
  const dx = Math.max(mass.left - p.x, 0, p.x - mass.right);
  const dy = Math.max(mass.top - p.y, 0, p.y - mass.bottom);
  if (dx > 0 || dy > 0) return Math.hypot(dx, dy);
  return -Math.min(p.x - mass.left, mass.right - p.x, p.y - mass.top, mass.bottom - p.y);
}

const against = (wall: Wall, p: Vec): boolean => offWall(wall.mass, p) < wall.clearance;

/**
 * Penetration of the machine's oriented footprint into a rectangular exclusion zone.
 * The four separating axes are the zone's axes and the two axes of the hull.
 */
function liftBoxOverlap(x: number, y: number, a: number, b: number, cos: number, sin: number): number {
  const l = CAT_HULL.length / 2;
  const w = CAT_HULL.width / 2;
  const c = Math.abs(cos);
  const s = Math.abs(sin);
  return Math.min(a + l * c + w * s - Math.abs(x), b + l * s + w * c - Math.abs(y),
    l + a * c + b * s - Math.abs(x * cos + y * sin), w + a * s + b * c - Math.abs(y * cos - x * sin));
}

/** Lift collisions use the blade-to-hitch envelope, including when a driver pivots without translating. */
function catLiftOverlap(p: Vec, heading: number): { depth: number; kind: string } {
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  const l = CAT_HULL.length / 2;
  const w = CAT_HULL.width / 2;
  const room = CAT_ROAD.headroom;
  let depth = 0;
  let kind = CAT_LOW_ROPE;
  for (const post of POSTS) {
    const x = post.pos.x - p.x;
    const y = post.pos.y - p.y;
    if (Math.abs(x) > CAT_HULL.swing + CAT_ROAD.post || Math.abs(y) > CAT_HULL.swing + CAT_ROAD.post) continue;
    const a = Math.abs(x * fx + y * fy) - l;
    const b = Math.abs(y * fx - x * fy) - w;
    const signedDistance = Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0);
    const overlap = CAT_ROAD.post - signedDistance;
    if (overlap > depth) ({ depth, kind } = { depth: overlap, kind: post.kind });
  }
  for (const canopy of CANOPIES) {
    const m = canopy.mass;
    if (offWall(m, p) > CAT_HULL.swing + room * Math.SQRT2) continue;
    const overlap = liftBoxOverlap(p.x - (m.left + m.right) / 2, p.y - (m.top + m.bottom) / 2,
      (m.right - m.left) / 2 + room, (m.bottom - m.top) / 2 + room, fx, fy);
    if (overlap > depth) ({ depth, kind } = { depth: overlap, kind: canopy.kind });
  }
  const x = p.x - LIFT.base.x;
  const y = p.y - LIFT.base.y;
  const across = x * LINE.across.x + y * LINE.across.y;
  const reach = CAT_HULL.swing + room;
  if (Math.abs(across) <= reach + LIFT_ROPE.offset) {
    const along = x * LINE.along.x + y * LINE.along.y;
    for (const r of LOADED_LOW_ROPE) {
      // The rope turns at the fixed terminal, not down the mountain past it.
      const start = Math.max(0, r.from);
      const end = Math.min(LINE.length, r.to);
      if (along < start - reach || along > end + reach) continue;
      const overlap = liftBoxOverlap(along - (start + end) / 2, across, (end - start) / 2 + room, LIFT_ROPE.offset + room,
        fx * LINE.along.x + fy * LINE.along.y, fx * LINE.across.x + fy * LINE.across.y);
      if (overlap > depth) ({ depth, kind } = { depth: overlap, kind: CAT_LOW_ROPE });
    }
  }
  return { depth, kind };
}

/**
 * What the machine runs into on this move: a building's wall, a leg of a lift terminal or a lift tower, wherever
 * it stands, and the canopy of a terminal or the haul rope where they hang lower than its roof. A move that takes it out of something it is already against, or along it, is always allowed.
 */
export function catSolid(from: Vec, to: Vec, headings?: { from: number; to: number }): SnowcatSolid | null {
  const centerHit = from.x === to.x && from.y === to.y ? null : catCenterSolid(from, to);
  if (centerHit || !headings) return centerHit;
  const hit = catLiftOverlap(to, headings.to);
  if (hit.depth <= 0 || hit.depth <= catLiftOverlap(from, headings.from).depth + 1e-8) return null;
  return { normal: { x: from.x - to.x, y: from.y - to.y }, kind: hit.kind };
}

function catCenterSolid(from: Vec, to: Vec): SnowcatSolid | null {
  for (const post of POSTS) {
    const d = dist(post.pos, to);
    if (d < post.r && d < dist(post.pos, from)) return { normal: { x: from.x - post.pos.x, y: from.y - post.pos.y }, kind: post.kind };
  }
  for (const wall of WALLS) {
    const d = offWall(wall.mass, to);
    if (d >= wall.clearance || d >= offWall(wall.mass, from) - 1e-9) continue;
    if (d <= 0) return { normal: wayOut(wall.mass, to), kind: wall.kind };
    const m = wall.mass;
    return { normal: { x: (to.x - clamp(to.x, m.left, m.right)) / d, y: (to.y - clamp(to.y, m.top, m.bottom)) / d }, kind: wall.kind };
  }
  for (const canopy of CANOPIES) {
    const d = offWall(canopy.mass, to);
    if (d >= canopy.clearance || d >= offWall(canopy.mass, from) - 1e-9) continue;
    if (d <= 0) return { normal: wayOut(canopy.mass, to), kind: canopy.kind };
    const m = canopy.mass;
    return { normal: { x: (to.x - clamp(to.x, m.left, m.right)) / d, y: (to.y - clamp(to.y, m.top, m.bottom)) / d }, kind: canopy.kind };
  }
  const rope = underRope(to);
  if (rope && rope.depth > (underRope(from)?.depth ?? 0) + 1e-9) return { normal: rope.out, kind: CAT_LOW_ROPE };
  for (const stop of [BAY_STOP, ...LIFT_STOPS]) {
    const past = pastEnd(stop, to);
    if (past <= 0 || past <= pastEnd(stop, from) + 1e-9) continue;
    // The end of its road is a stop, not a wall to slide along: it faces whatever is driven into it, so the machine
    // stands where it met it, in the bay or short of the lift, instead of being carried across the road and out of it.
    const run = dist(from, to);
    if (run > 1e-9) return { normal: { x: (from.x - to.x) / run, y: (from.y - to.y) / run }, kind: stop.kind };
    const here = pointAlong(stop.edge.points, stop.limit);
    const on = pointAlong(stop.edge.points, clamp(stop.limit + stop.beyond, 0, stop.edge.length));
    return { normal: { x: here.x - on.x, y: here.y - on.y }, kind: stop.kind };
  }
  return null;
}

/**
 * Whether a point is somewhere the machine cannot stand whatever road is open: nearer something built than it
 * fits, or down the approach to the Base Aid Station beyond the end of its bay. What keeps it out, or null.
 */
export function catInSolid(p: Vec): string | null {
  for (const post of POSTS) if (dist(post.pos, p) < post.r) return post.kind;
  for (const wall of WALLS) if (against(wall, p)) return wall.kind;
  return catOverhead(p) ?? (pastBay(p) > 0 ? CAT_BAY_END : null);
}

/**
 * What hangs too low for the machine to stand at a point: the canopy of a lift terminal or the haul rope where it
 * comes down to one, beside it or ahead of its blade on a road that runs on under them. Null where there is headroom.
 */
export function catOverhead(p: Vec): string | null {
  for (const canopy of CANOPIES) if (against(canopy, p)) return canopy.kind;
  return underRope(p) ? CAT_LOW_ROPE : (pastLift(p)?.kind ?? null);
}

/** The nearest place on the middle of a road open to the machine where it can stand, to somewhere it cannot. */
function nearestStand(target: Vec, rules: CatRules): Vec | null {
  let best: Vec | null = null;
  let bestD = Infinity;
  for (const edge of ROADS) {
    if (rules.shut.has(edge.id)) continue;
    for (let along = 0; along <= edge.length; along += CAT_ROAD.ropeStep) {
      const p = pointAlong(edge.points, along);
      const d = dist(p, target);
      if (d >= bestD || catInSolid(p) || rules.debris(p)) continue;
      bestD = d;
      best = p;
    }
  }
  return best;
}

/**
 * The marked bay the machine stops in for somewhere it was sent that is down the approach beyond it: the Base Aid
 * Station, its door, the end of its road. Null for anywhere else.
 */
export function catBayFor(target: Vec): Vec | null {
  return pastBay(target) > 0 ? { ...AID_UNLOAD.center } : null;
}

/**
 * Where the machine can stand for somewhere it was sent. That place itself, unless something is built there (a
 * point on Cache Road under the Patrol Hut): then the nearest place beside it that is on its road. Somewhere
 * beyond its unloading bay is the bay, and somewhere under the lift is as near as its road comes with headroom.
 */
export function catReach(target: Vec, rules: CatRules): Vec {
  const bay = catBayFor(target);
  if (bay) return bay;
  if (!catInSolid(target)) return target;
  // Under the lift there is no standing beside it: the place is as far up its road as the machine goes.
  if (catOverhead(target)) return nearestStand(target, rules) ?? target;
  const out = 1;
  const beside: Vec[] = [];
  for (const wall of WALLS) {
    if (!against(wall, target)) continue;
    beside.push({ x: wall.left - out, y: target.y }, { x: wall.right + out, y: target.y }, { x: target.x, y: wall.top - out }, { x: target.x, y: wall.bottom + out });
  }
  for (const post of POSTS) {
    const d = dist(post.pos, target);
    if (d >= post.r) continue;
    const road = nearestOnNetwork(post.pos, 'snowcat', rules.shut)?.point ?? target;
    const toward = d > 1e-6 ? target : road;
    const reach = Math.max(dist(post.pos, toward), 1e-6);
    beside.push({ x: post.pos.x + ((toward.x - post.pos.x) / reach) * (post.r + out), y: post.pos.y + ((toward.y - post.pos.y) / reach) * (post.r + out) });
  }
  let best = target;
  let bestD = Infinity;
  for (const allowed of [true, false]) {
    for (const p of beside) {
      if (catInSolid(p) || (allowed && !catAllowed(p, rules))) continue;
      const d = dist(p, target);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (bestD < Infinity) break;
  }
  return best;
}

/**
 * Where to steer for somewhere the machine was sent: straight at it, or at the corner of a building that stands
 * between, taking the way round that is on its road. Only for a machine that is following a route or a place it
 * was sent: one driven by hand is steered by its driver, who meets the wall.
 */
export function catAim(from: Vec, goal: Vec, rules: CatRules): Vec {
  for (const wall of WALLS) {
    if (against(wall, from)) continue;
    // The line is held wide of the wall where there is room to, and only clear of it where there is not.
    for (const wide of [CAT_ROAD.sight, 0]) {
      const box = grown(wall, wide);
      if (wide > 0 && (within(box, from) || within(box, goal))) continue;
      if (!span(box, from, goal)) break;
      const corners = cornersOf(wall, CAT_ROAD.bypassSpace).filter((c) => catAllowed(c, rules));
      let shortest = Infinity;
      let aim: Vec | null = null;
      for (const first of corners) {
        if (span(box, from, first)) continue;
        for (const second of corners) {
          if (span(box, first, second) || span(box, second, goal)) continue;
          const length = dist(from, first) + dist(first, second) + dist(second, goal);
          if (length < shortest) {
            shortest = length;
            aim = dist(from, first) > CAT_ROAD.lane ? first : second;
          }
        }
      }
      if (aim) return aim;
    }
  }
  return goal;
}

/**
 * How soft the snow under the belts is, 0 packed hard to 1 deep and loose: what the surface is, what is falling
 * on it, and how far out on the unpacked shoulder of its road the machine is.
 */
export function catDepth(p: Vec, surface: Surface, snowRate: number, shut?: ReadonlySet<string>): number {
  const off = Math.min(catRoadDistance(p, shut), CAT_ROAD.corridor);
  const from = CAT_ROAD.shoulderFrom * CAT_ROAD.corridor;
  const t = clamp((off - from) / (CAT_ROAD.corridor - from), 0, 1);
  const shoulder = t * t * (3 - 2 * t) * CAT_ROAD.shoulderDepth;
  const falling = Number.isFinite(snowRate) ? clamp(snowRate, 0, 1) : 0;
  return clamp(CAT_SURFACE_DEPTH[surface] + CAT_ROAD.snowfallDepth * falling + shoulder, 0, 1);
}

/**
 * Where a stuck machine is put back: the nearest point on the middle of a road that is open to it, clear of
 * debris and of anything built, pointed along that road the way it was already most nearly facing. Null when no
 * road is open at all.
 */
export function catRecoverySpot(p: Vec, heading: number, rules: CatRules): { pos: Vec; heading: number } | null {
  let best: { pos: Vec; heading: number } | null = null;
  let bestD = Infinity;
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  for (const edge of ROADS) {
    if (rules.shut.has(edge.id)) continue;
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1];
      const b = edge.points[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length < 1e-6) continue;
      const nearest = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (length * length), 0, 1);
      const steps = Math.max(1, Math.ceil(length / CAT_ROAD.recoveryStep));
      const tries = [nearest];
      for (let k = 0; k <= steps; k++) tries.push(k / steps);
      for (const t of tries) {
        const pos = { x: a.x + dx * t, y: a.y + dy * t };
        const d = dist(p, pos);
        if (d >= bestD || rules.debris(pos) || catInSolid(pos)) continue;
        const along = (fx * dx + fy * dy) / length >= 0 ? 1 : -1;
        const facing = Math.atan2(dy * along, dx * along);
        if (catLiftOverlap(pos, facing).depth > 0) continue;
        bestD = d;
        best = { pos, heading: facing };
      }
    }
  }
  return best;
}
