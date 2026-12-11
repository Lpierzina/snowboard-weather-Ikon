// Tomas coming out to a stuck snowmobile and towing it a short way back to a groomed trail.
//
// It only ever happens because the Lead asked for it: nothing in this file sends him on its own. Asked, he rides
// his own machine over the open patrol roads to the nearest groomed trail the sled can be pulled to, comes down the
// line the tow will take, stops a strap's length short, turns round, makes fast, and pulls the Lead's sled up that
// same line until it stands in the middle of the trail. Then he lets go and the sled is the Lead's again.
//
// Two machines, always. `tug` is Tomas's and `sled` is the Lead's: they are never the same object, never in the
// same place, and while the strap is on their centres are a strap apart: `TOW.spacing`, less only where he has
// come round a corner ahead of the sled, and never as little as nose to tail.
//
// The line is planned once, before he sets off, and checked every few metres against what is closed right now (a
// closed zone, a road shut by one, dense debris), the edge of the map, and everything solid (rock, buildings, lift
// towers, trees, boulders, cliff bands). The towed sled is a point on that line and nowhere else, so it cannot be
// pulled through something the plan did not allow. Closures can move while he is on his way: the line ahead is
// looked at again as the tow goes, and he drops the strap rather than pull the sled into one.
//
// Like the rest of the rules there is no clock and no dice. The state is plain data; it is stepped in slices of
// `TOW.step` with the remainder carried, so a long frame and a short one give the same tow.
//
// Coordinates and angles are the snowmobile's: world units, +y down the map, headings in radians with 0 east.

import type { Vec } from './geometry';
import { closestPointOnPolyline, dist, roundCorners } from './geometry';
import { inWall, nearestObstacle } from './obstacles';
import type { LandmarkId, NodeId, RouteEdge, ZoneId } from './resort';
import { BUILDINGS, EDGES, LANDMARKS, LIFT_TOWERS, NODES, NODE_NAMES, PLAY_BOUNDS, RUN_HALF_WIDTH, edgeAllows, inBuilding, nearestNode, walkable, zoneAt } from './resort';
import { findRoute } from './routes';
import type { SnowmobileStatus } from './snowmobile';
import { sledGroundHeight, sledSolid } from './snowmobile-ground';
import type { Phase, PlayerMode, TomasState } from './types';
import { metresText } from './units';

/** Tunable. Lengths are world units, speeds world units a second. */
export const TOW = {
  /**
   * The strap, and where it is made fast: the tow pin behind the middle of Tomas's machine and the front bumper
   * ahead of the middle of the Lead's. Both are the drawn machine's own measurements. `spacing` is their sum: how
   * far apart the two middles are held, in a straight line, while the strap is on.
   */
  pin: 57.5,
  bumper: 50,
  strap: 22.5,
  spacing: 130,
  /** Tomas on a patrol road, coming down the tow line off it, and pulling. */
  roadSpeed: 230,
  lineSpeed: 96,
  towSpeed: 64,
  /**
   * The towed sled is never whipped along faster than this. Where the line turns on to the trail it has further to
   * go than he does, and he eases off until it has come round behind him.
   */
  sledSpeed: 96,
  /** How far past its length the strap may be asked to reach, for a moment, where the sled's own line has a corner in it. */
  give: 3,
  accel: 90,
  brake: 150,
  /** Speed is never held under this while there is still ground to cover, so a stop is reached and not crept up on. */
  creep: 8,
  /** Turning round and making fast, and letting go. He turns in the first `turnShare` of the hitch. */
  hitchSeconds: 3,
  turnShare: 0.6,
  releaseSeconds: 1.5,
  /** How fast the towed sled's nose comes round to the strap, in radians a second. */
  swing: 2.4,
  /** The furthest a sled is towed. Further than this from every open groomed trail, he will not come. */
  maxTow: 520,
  /** The Lead has to be on the sled or this near it to ask. */
  callRange: 78,
  /** A sled going faster than this is not stuck yet. */
  stillSpeed: 1,
  /** A sled that has moved this far from where it was when he set off has got itself going: he stands down. */
  strayed: 14,
  /** Planning: the grid the line is searched on, how often a line is checked along its length, and corner rounding. */
  cell: 12,
  sample: 4,
  corner: 26,
  /** Room kept between the line and anything solid, and round a lift tower. */
  clearance: 16,
  tower: 24,
  /**
   * A stuck sled may be against what stopped it. Nothing solid counts within `freeCore` of where it stands, and out
   * to `freeStart` it is eased past with only `tight` room: the first few metres of getting it out of the trees.
   */
  freeCore: 9,
  freeStart: 30,
  tight: 6,
  /** Snow that rises more than `stepUp` between two checks, steeper than `wallGrade`, is a wall: the sled's own rule. */
  stepUp: 7,
  wallGrade: 3,
  /**
   * How far ahead of Tomas's machine, and of the towed sled, the way is looked at again every slice; and how far
   * ahead of him it is looked at for whoever moves him afterwards a frame at a time, at road speed.
   */
  look: 20,
  returnLook: 80,
  /** The room he leaves riding round a building that a road's centre line runs through. */
  shed: 22,
  /**
   * The line may turn on to the trail by this much and no more, as the cosine of the turn: sharper, and Tomas
   * would be pulling back toward the sled he is towing. He pulls out the way he came in unless the other way
   * along the trail is `straighter` by this much. And the nearest the two middles may ever come.
   */
  hairpin: -0.34,
  straighter: 0.3,
  closest: 112,
  /**
   * A sled standing this near the line a machine is riding along a road is in its way: he rides round it, on
   * the side the road is on, `passRoom` wider than that.
   */
  pass: 44,
  passRoom: 6,
  /** The largest slice the tow is stepped in, and the longest frame it will make up for, in seconds. */
  step: 1 / 60,
  maxFrame: 0.25,
} as const;

/**
 * What is closed right now. The caller owns all of it; the mountain itself (rock, buildings, towers, timber, the
 * roads and which of them the cat grooms) is read from the resort.
 */
export interface TowGround {
  /** A zone crew may not travel through: closed, unverified, or out of bounds. */
  restricted(zone: ZoneId): boolean;
  /** Dense avalanche debris at a point. */
  debris(p: Vec): boolean;
  /** Road ids a snowmobile cannot be routed over: shut by a closed zone, or with debris lying on them. */
  blockedEdges: ReadonlySet<string>;
  /** Anything solid a short straight move runs into. Defaults to the snowmobile's own. */
  solid?(from: Vec, to: Vec): { kind: string } | null;
  /** Height of the snow. Defaults to the snowmobile's own. */
  heightAt?(x: number, y: number): number;
}

/**
 * Why Tomas is not coming.
 *
 * - `in-progress`: he is already on a tow.
 * - `phase`: not a patrol shift on the mountain (briefing, debrief, a tour, practice).
 * - `patient`: the Lead is moving a patient.
 * - `away`: the Lead is not on the snowmobile or beside it.
 * - `moving`: the sled is still moving or in the air.
 * - `not-stuck`: there is nothing wrong with the sled.
 * - `tomas-busy`: he is mid-inspection, or committed to a rescue.
 * - `closure`: the sled is inside closed terrain or dense debris. He does not go in after it.
 * - `no-trail`: no open groomed trail can be reached from the sled within `TOW.maxTow`.
 * - `no-route`: there is one, but no open patrol road takes him to it.
 */
export type TowBlock = 'in-progress' | 'phase' | 'patient' | 'away' | 'moving' | 'not-stuck' | 'tomas-busy' | 'closure' | 'no-trail' | 'no-route';

export interface TowRefusal {
  block: TowBlock;
  /** A few words for the HUD. */
  reason: string;
}

/** Tomas's states, with the one he is in while he is on a tow. */
export type TowTomasState = TomasState['state'] | 'vehicle-recovery';

/** Everything the decision to come needs, as plain values. */
export interface TowRequest {
  sledPos: Vec;
  /** Radians. Where the stuck sled is pointed, so its nose can be brought round from there. */
  sledHeading: number;
  /** The sled's own status, or `parked` when nobody has ridden it. */
  sledStatus: SnowmobileStatus | 'parked';
  sledSpeed: number;
  /** Set to say outright whether the sled needs a tow, whatever its status: stranded with a dead engine, say. */
  stuck?: boolean;
  tomasPos: Vec;
  tomasState: TowTomasState;
  tomasPost: LandmarkId | NodeId;
  tomasZone: TomasState['zoneId'];
  tomasStatus: string;
  leadMode: PlayerMode;
  leadPos: Vec;
  phase: Phase;
  /** A guided tour or the practice ground: Tomas has other work there. */
  special: boolean;
  /** The tow already under way, if any. */
  active: TowRecovery | null;
}

export interface TowPlan {
  /** The Lead's sled: from where it is stuck to where it is left, in the middle of the trail. */
  path: Vec[];
  length: number;
  drop: {
    pos: Vec;
    /** Along the trail, the way Tomas pulls out. */
    heading: number;
    edgeId: string;
    /** The trail's name, for the radio. */
    trail: string;
    /** How far along the trail from its first node. */
    along: number;
  };
  /** `path` and then the stretch of trail Tomas's machine runs out along, a strap's length ahead of the sled. */
  line: Vec[];
  /** How far along `line` Tomas's machine is when he makes fast, and when the sled reaches the drop. */
  hitchAt: number;
  endAt: number;
  /** How far along the trail, from its first node, `line` ends: where Tomas joins it and leaves it. */
  exitAt: number;
  /** Tomas: from where he is, over the open roads to the trail, and down `line` to `hitchAt`. */
  approach: Vec[];
  approachLength: number;
  /** How far along `approach` he leaves the road for the line. */
  offRoadAt: number;
  /** The road node he comes in by, and seconds until the strap is on and until the sled is on the trail, near enough. */
  via: NodeId;
  eta: number;
  towSeconds: number;
}

export type TowPhase = 'approach' | 'hitching' | 'towing' | 'releasing' | 'done';

/**
 * A tow, start to finish, as plain data.
 *
 * - `approach`: Tomas is riding to the sled. The sled is the Lead's and is left alone.
 * - `hitching`: he has stopped a strap's length from it and is turning round and making fast. Still the Lead's.
 * - `towing`: the strap is on and he is pulling. The sled is his until he lets go.
 * - `releasing`: both stopped, the sled in the middle of the trail, the strap coming off.
 * - `done`: over. `outcome` says how.
 */
export interface TowRecovery {
  phase: TowPhase;
  /** Whose the Lead's sled is. `tomas` only between the `hitched` cue and `released` or `aborted`. */
  control: 'lead' | 'tomas';
  /**
   * - `towed`: the sled is on the trail.
   * - `stood-down`: called off before the strap went on: the Lead got the sled going, or cancelled.
   * - `aborted`: the strap was dropped part way: a rescue call, a closure across the line, or the Lead's word.
   */
  outcome: null | 'towed' | 'stood-down' | 'aborted';
  /**
   * Why it was called off, when it was: the Lead's word, a rescue call, ground that shut across his way, something
   * solid in it, or the Lead getting the sled going before the strap was on.
   */
  cancelled: null | 'lead' | 'rescue' | 'closure' | 'blocked' | 'freed';
  /** Tomas's own machine: its middle, the way it points, and its speed. */
  tug: { pos: Vec; facing: Vec; heading: number; speed: number };
  /** The Lead's sled: its middle and the way it points. Where it was stuck until the strap is on. */
  sled: { pos: Vec; facing: Vec; heading: number };
  rope: { hitched: boolean; spacing: number };
  plan: TowPlan;
  /** Distance along `plan.approach` (Tomas, before the hitch) and along `plan.line` (his machine, and the sled, after). */
  along: number;
  tugAt: number;
  sledAt: number;
  /** How far the sled has been pulled, and has left to go. */
  towed: number;
  remaining: number;
  /** Seconds left of the hitch or the release. */
  timer: number;
  /** Seconds since he was asked, and the part of a slice not yet stepped. */
  elapsed: number;
  carry: number;
  /** Which way he was pointed when he stopped at the sled. */
  arrivedHeading: number;
  /** Set once the sled has started to move, so `underway` is said once. */
  moving: boolean;
  /** Tomas's line for the HUD. */
  status: string;
  /** What he was doing when he was asked: he goes back to it. */
  resume: { state: 'posted' | 'traveling'; post: LandmarkId | NodeId; zoneId: TomasState['zoneId']; status: string };
}

/**
 * What happened, in order, each once.
 *
 * `dispatched` he is on his way. `arrived` he has stopped at the sled. `hitched` the strap is on and the sled is
 * his. `underway` the sled has started to move. `released` the sled is on the trail and the Lead's again.
 * `stood-down` called off before the strap went on. `aborted` the strap was dropped part way.
 */
export interface TowEvent {
  kind: 'tow';
  cue: 'dispatched' | 'arrived' | 'hitched' | 'underway' | 'released' | 'stood-down' | 'aborted';
  /** Where Tomas's machine was. */
  at: Vec;
}

// ---------------------------------------------------------------------------
// Small things
// ---------------------------------------------------------------------------

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const copy = (p: Vec): Vec => ({ x: p.x, y: p.y });
const unit = (heading: number): Vec => ({ x: Math.cos(heading), y: Math.sin(heading) });
const mix = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const smooth = (t: number): number => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};

/** A polyline measured along its length. */
interface Line {
  pts: Vec[];
  cum: number[];
  length: number;
}

function lineOf(points: readonly Vec[]): Line {
  const pts: Vec[] = [];
  for (const p of points) {
    const last = pts[pts.length - 1];
    if (!last || dist(last, p) > 1e-6) pts.push(copy(p));
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  return { pts, cum, length: cum[cum.length - 1] };
}

/** Index of the piece of the line that `s` is on. */
function pieceAt(line: Line, s: number): number {
  let i = 0;
  while (i < line.pts.length - 2 && line.cum[i + 1] <= s) i++;
  return i;
}

function posAt(line: Line, s: number): Vec {
  if (line.pts.length < 2 || s <= 0) return copy(line.pts[0]);
  if (s >= line.length) return copy(line.pts[line.pts.length - 1]);
  const i = pieceAt(line, s);
  return mix(line.pts[i], line.pts[i + 1], (s - line.cum[i]) / (line.cum[i + 1] - line.cum[i]));
}

/** The way the line runs at `s`, in radians: `fallback` on a line with no length. */
function headingAt(line: Line, s: number, fallback: number): number {
  if (line.pts.length < 2) return fallback;
  const i = pieceAt(line, clamp(s, 0, line.length));
  return Math.atan2(line.pts[i + 1].y - line.pts[i].y, line.pts[i + 1].x - line.pts[i].x);
}

/** The part of a line between two distances along it, in the order given: backwards when `from` is the further. */
function slice(line: Line, from: number, to: number): Vec[] {
  const a = clamp(Math.min(from, to), 0, line.length);
  const b = clamp(Math.max(from, to), 0, line.length);
  const out: Vec[] = [posAt(line, a)];
  for (let i = 1; i < line.pts.length - 1; i++) if (line.cum[i] > a + 1e-6 && line.cum[i] < b - 1e-6) out.push(copy(line.pts[i]));
  if (b - a > 1e-6) out.push(posAt(line, b));
  return from <= to ? out : out.reverse();
}

function join(...parts: (readonly Vec[])[]): Vec[] {
  const out: Vec[] = [];
  for (const part of parts) {
    for (const p of part) {
      const last = out[out.length - 1];
      if (!last || dist(last, p) > 1e-6) out.push(copy(p));
    }
  }
  return out;
}

/** The first place at or beyond `from` on the line that is `gap` from `anchor` in a straight line, or null when the line ends first. */
function reachAhead(line: Line, from: number, anchor: Vec, gap: number): number | null {
  if (dist(posAt(line, from), anchor) >= gap) return from;
  let s = from;
  while (s < line.length) {
    const next = Math.min(line.length, s + 1);
    if (dist(posAt(line, next), anchor) >= gap) {
      let lo = s;
      let hi = next;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if (dist(posAt(line, mid), anchor) >= gap) hi = mid;
        else lo = mid;
      }
      return hi;
    }
    s = next;
  }
  return null;
}

/** Where a sled on the strap is: the first place at or beyond `from` that is no more than `gap` behind the tug. */
function trailBehind(line: Line, from: number, tug: Vec, gap: number, limit: number): number {
  let s = Math.min(from, limit);
  if (dist(posAt(line, s), tug) <= gap) return s;
  while (s < limit) {
    const next = Math.min(limit, s + 1);
    if (dist(posAt(line, next), tug) <= gap) {
      let lo = s;
      let hi = next;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if (dist(posAt(line, mid), tug) <= gap) hi = mid;
        else lo = mid;
      }
      return hi;
    }
    s = next;
  }
  return limit;
}

// ---------------------------------------------------------------------------
// The ground
// ---------------------------------------------------------------------------

interface Rules {
  restricted(zone: ZoneId): boolean;
  debris(p: Vec): boolean;
  /** Every road a snowmobile cannot use right now. */
  shut: ReadonlySet<string>;
  solid(from: Vec, to: Vec): { kind: string } | null;
  heightAt(x: number, y: number): number;
}

interface Lane {
  edge: RouteEdge;
  line: Line;
  half: number;
  /** The cat grooms it: corduroy or a packed road. A traverse is only packed by whoever rides it. */
  groomed: boolean;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const LANES: readonly Lane[] = EDGES.filter((edge) => edgeAllows(edge, 'snowmobile')).map((edge) => {
  const half = RUN_HALF_WIDTH[edge.kind];
  const xs = edge.points.map((p) => p.x);
  const ys = edge.points.map((p) => p.y);
  return {
    edge, half, line: lineOf(edge.points), groomed: edge.kind === 'groomed' || edge.kind === 'cat-track',
    minX: Math.min(...xs) - half, maxX: Math.max(...xs) + half, minY: Math.min(...ys) - half, maxY: Math.max(...ys) + half,
  };
});

function rulesOf(ground: TowGround): Rules {
  const shut = new Set(ground.blockedEdges);
  for (const lane of LANES) if (lane.edge.zoneId && ground.restricted(lane.edge.zoneId)) shut.add(lane.edge.id);
  return {
    restricted: (zone) => ground.restricted(zone),
    debris: (p) => ground.debris(p),
    shut,
    solid: ground.solid ? (from, to) => ground.solid!(from, to) : sledSolid,
    heightAt: ground.heightAt ? (x, y) => ground.heightAt!(x, y) : sledGroundHeight,
  };
}

function onLane(lane: Lane, p: Vec): boolean {
  if (p.x < lane.minX || p.x > lane.maxX || p.y < lane.minY || p.y > lane.maxY) return false;
  return closestPointOnPolyline(p, lane.line.pts).distance <= lane.half;
}

/**
 * Why a sled may not be pulled across this point, or null. The open roads are the marked way past a closed zone,
 * as they are for a sled under its own power: their packed width is open, and nothing else inside the zone is.
 */
function closedAt(p: Vec, R: Rules): 'debris' | 'closure' | null {
  if (R.debris(p)) return 'debris';
  let open = false;
  let shut = false;
  for (const lane of LANES) {
    if (!onLane(lane, p)) continue;
    if (R.shut.has(lane.edge.id)) shut = true;
    else open = true;
  }
  if (open) return null;
  const zone = zoneAt(p);
  return shut || (zone && R.restricted(zone.id)) ? 'closure' : null;
}

/** Whether there is `m` of room here for a machine: on the map, off rock, and clear of every building, tower, trunk, boulder and cliff band. */
function roomAt(p: Vec, m: number): boolean {
  if (p.x < PLAY_BOUNDS.minX + m || p.x > PLAY_BOUNDS.maxX - m || p.y < PLAY_BOUNDS.minY + m || p.y > PLAY_BOUNDS.maxY - m) return false;
  if (!walkable(p) || inBuilding(p, m) || inWall(p, m)) return false;
  for (const tower of LIFT_TOWERS) if (dist(tower.pos, p) < TOW.tower - TOW.clearance + m) return false;
  return nearestObstacle(p, m) === null;
}

/** Room for the tow at a point of its line: all of it, except in the first few metres from where the sled is stuck. */
function standable(p: Vec, stuck: Vec | null = null): boolean {
  const near = stuck ? dist(p, stuck) : Infinity;
  if (near < TOW.freeCore) return true;
  return roomAt(p, near < TOW.freeStart ? TOW.tight : TOW.clearance);
}

/**
 * Whether a straight pull from `a` to `b` is allowed, looked at every `TOW.sample`. Closures always count. What is
 * solid counts less close to `stuck`, the stuck sled's own spot. `solids` asks the caller's own collision as well.
 */
function clearBetween(a: Vec, b: Vec, R: Rules, stuck: Vec | null = null, solids = true): boolean {
  const span = dist(a, b);
  const steps = Math.max(1, Math.ceil(span / TOW.sample));
  let prev = a;
  let prevHeight = R.heightAt(a.x, a.y);
  for (let i = 1; i <= steps; i++) {
    const p = mix(a, b, i / steps);
    if (closedAt(p, R)) return false;
    const height = R.heightAt(p.x, p.y);
    const run = dist(prev, p);
    if (Math.abs(height - prevHeight) > TOW.stepUp && Math.abs(height - prevHeight) > TOW.wallGrade * run) return false;
    if (!standable(p, stuck)) return false;
    // Tomas comes down the line and the sled goes up it: nothing may be in the way in either direction.
    if (solids && !(stuck && dist(p, stuck) < TOW.freeStart) && (R.solid(prev, p) || R.solid(p, prev))) return false;
    prev = p;
    prevHeight = height;
  }
  return true;
}

function clearAlong(points: readonly Vec[], R: Rules, stuck: Vec | null = null): boolean {
  for (let i = 1; i < points.length; i++) if (!clearBetween(points[i - 1], points[i], R, stuck)) return false;
  return true;
}

interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const SHEDS: readonly Box[] = BUILDINGS.map((b) => {
  const c = LANDMARKS[b.id].pos;
  return { minX: c.x - b.width / 2 - TOW.shed, maxX: c.x + b.width / 2 + TOW.shed, minY: c.y - b.height / 2 - TOW.shed, maxY: c.y + b.height / 2 + TOW.shed };
});

/** Whether a straight move passes through the inside of a box. Running along its edge does not count. */
function crosses(box: Box, a: Vec, b: Vec): boolean {
  let first = 0;
  let last = 1;
  for (const [pos, delta, low, high] of [[a.x, b.x - a.x, box.minX + 0.5, box.maxX - 0.5], [a.y, b.y - a.y, box.minY + 0.5, box.maxY - 0.5]]) {
    if (Math.abs(delta) < 1e-9) {
      if (pos <= low || pos >= high) return false;
      continue;
    }
    const near = (low - pos) / delta;
    const far = (high - pos) / delta;
    first = Math.max(first, Math.min(near, far));
    last = Math.min(last, Math.max(near, far));
    if (first >= last) return false;
  }
  return true;
}

/**
 * A road as Tomas rides it. Three of the roads are drawn straight through a building at one end; he goes round
 * its corners, the shorter way, as the Lead's own route guidance does.
 */
function roundSheds(points: readonly Vec[]): Vec[] {
  const out: Vec[] = [];
  for (const b of points) {
    const a = out[out.length - 1];
    const box = a && SHEDS.find((shed) => crosses(shed, a, b));
    if (a && box) {
      const corners = [{ x: box.minX, y: box.minY }, { x: box.maxX, y: box.minY }, { x: box.maxX, y: box.maxY }, { x: box.minX, y: box.maxY }];
      let best: { round: Vec[]; length: number } | null = null;
      for (const first of corners) {
        if (crosses(box, a, first)) continue;
        for (const second of corners) {
          const round = first === second ? [first] : [first, second];
          if (crosses(box, first, second) || crosses(box, second, b)) continue;
          const length = dist(a, first) + dist(first, second) + dist(second, b);
          if (!best || length < best.length) best = { round, length };
        }
      }
      if (best) out.push(...best.round);
    }
    out.push(copy(b));
  }
  return join(out);
}

/**
 * Whether Tomas can ride a stretch of patrol road: nothing on it closed, and nothing solid in the way going the
 * way he goes. A road is as wide as it is cut, so it is asked for less room than a line across open snow.
 */
function roadClear(points: readonly Vec[], R: Rules): boolean {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const steps = Math.max(1, Math.ceil(dist(a, b) / TOW.sample));
    let prev = a;
    for (let k = 1; k <= steps; k++) {
      const p = mix(a, b, k / steps);
      if (closedAt(p, R) || !roomAt(p, TOW.tight) || R.solid(prev, p)) return false;
      prev = p;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------

/** Where on the open patrol roads a machine is: the road, how far along it, and the ways off either end of it. */
interface OnRoad {
  lane: Lane;
  along: number;
  ends: { node: NodeId; lead: Vec[]; cost: number }[];
}

/** The open road a point is on, if it is on one: the nearest centre line whose packed width it is inside. */
function roadAt(p: Vec, shut: ReadonlySet<string>): OnRoad | null {
  let best: { lane: Lane; distance: number; along: number } | null = null;
  for (const lane of LANES) {
    if (shut.has(lane.edge.id) || p.x < lane.minX || p.x > lane.maxX || p.y < lane.minY || p.y > lane.maxY) continue;
    const hit = closestPointOnPolyline(p, lane.line.pts);
    if (hit.distance <= lane.half && (!best || hit.distance < best.distance)) best = { lane, distance: hit.distance, along: hit.along };
  }
  if (!best) return null;
  const { lane, along, distance } = best;
  return {
    lane,
    along,
    ends: [
      { node: lane.edge.a, lead: join([p], slice(lane.line, along, 0)), cost: distance + along },
      { node: lane.edge.b, lead: join([p], slice(lane.line, along, lane.line.length)), cost: distance + lane.line.length - along },
    ],
  };
}

/**
 * A way along a road that runs over, or brushes, a sled standing in it: swung out round the sled on the side away
 * from it. Every road a sled can be left on is wide enough for that.
 */
function passSled(way: Vec[], sled: Vec): Vec[] {
  let out = way;
  // Once for each time the road comes by it, and again if the swing itself cuts a corner too close.
  for (let pass = 0; pass < 4; pass++) {
    const next = swingRound(out, sled);
    if (next === out) break;
    out = next;
  }
  return out;
}

function swingRound(way: Vec[], sled: Vec): Vec[] {
  if (way.length < 2) return way;
  const hit = closestPointOnPolyline(sled, way);
  // Setting off from beside it he is already clear of it and riding away.
  if (hit.distance >= TOW.pass || hit.along < 1e-6) return way;
  const line = lineOf(way);
  const wide = TOW.pass + TOW.passRoom;
  const near = (at: number): boolean => dist(posAt(line, at), sled) < wide;
  let from = hit.along;
  while (from > 0 && near(from)) from = Math.max(0, from - 2);
  let to = hit.along;
  while (to < line.length && near(to)) to = Math.min(line.length, to + 2);
  // He leaves the road where it comes within `wide` of the sled, rides the arc of that circle on the side the road
  // is on, and rejoins where the road leaves it. With the sled dead on the line the two sides are the same.
  const angle = (p: Vec): number => Math.atan2(p.y - sled.y, p.x - sled.x);
  const start = angle(posAt(line, from));
  let sweep = wrap(angle(posAt(line, to)) - start);
  const toRoad = hit.distance > 1e-6 ? wrap(angle(hit.point) - start) : sweep / 2;
  if (toRoad * sweep < 0 || Math.abs(toRoad) > Math.abs(sweep)) sweep -= Math.sign(sweep || 1) * 2 * Math.PI;
  const steps = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 9)));
  const arc: Vec[] = [];
  for (let k = 1; k < steps; k++) {
    const at = start + (sweep * k) / steps;
    arc.push({ x: sled.x + Math.cos(at) * wide, y: sled.y + Math.sin(at) * wide });
  }
  return join(slice(line, 0, from), arc, slice(line, to, line.length));
}

/** The way over the open roads from a place on one to a node, as a line to follow, or null when there is none. */
function roadTo(from: OnRoad, target: NodeId, shut: ReadonlySet<string>): Vec[] | null {
  let best: { way: Vec[]; cost: number } | null = null;
  for (const end of from.ends) {
    const route = findRoute(end.node, target, 'snowmobile', shut);
    if (!route) continue;
    const cost = end.cost + route.length;
    if (!best || cost < best.cost) best = { way: roundSheds(join(end.lead, route.points)), cost };
  }
  return best ? best.way : null;
}

/** How far Tomas rides over the open roads from where he is to every node he can get to. */
function roadReach(from: OnRoad, shut: ReadonlySet<string>): Map<NodeId, number> {
  const best = new Map<NodeId, number>();
  const open = new Set<NodeId>();
  for (const end of from.ends) {
    if (end.cost < (best.get(end.node) ?? Infinity)) best.set(end.node, end.cost);
    open.add(end.node);
  }
  while (open.size > 0) {
    let at: NodeId | null = null;
    for (const id of open) if (at === null || (best.get(id) as number) < (best.get(at) as number)) at = id;
    if (at === null) break;
    open.delete(at);
    for (const lane of LANES) {
      if (shut.has(lane.edge.id)) continue;
      const next = lane.edge.a === at ? lane.edge.b : lane.edge.b === at ? lane.edge.a : null;
      if (next === null) continue;
      const cost = (best.get(at) as number) + lane.edge.length;
      if (cost < (best.get(next) ?? Infinity)) {
        best.set(next, cost);
        open.add(next);
      }
    }
  }
  return best;
}

/** The stretch of trail either side of a drop that Tomas's machine needs to pull out along. */
const RUN_OUT = TOW.spacing + 12;

interface Drop {
  lane: Lane;
  /** Distance along the trail from its first node. */
  along: number;
  pos: Vec;
}

interface Found {
  path: Vec[];
  drop: Drop;
  /** Which end of the trail Tomas comes in by, and the ends he has a clear stretch of trail to pull out toward. */
  arrive: 'a' | 'b';
  outs: ('a' | 'b')[];
}

interface Heap<T> {
  items: { cost: number; value: T }[];
}

function push<T>(heap: Heap<T>, cost: number, value: T): void {
  const a = heap.items;
  a.push({ cost, value });
  let i = a.length - 1;
  while (i > 0) {
    const up = (i - 1) >> 1;
    if (a[up].cost <= a[i].cost) break;
    [a[up], a[i]] = [a[i], a[up]];
    i = up;
  }
}

function pop<T>(heap: Heap<T>): { cost: number; value: T } | undefined {
  const a = heap.items;
  const top = a[0];
  const last = a.pop();
  if (a.length > 0 && last) {
    a[0] = last;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let least = i;
      if (l < a.length && a[l].cost < a[least].cost) least = l;
      if (r < a.length && a[r].cost < a[least].cost) least = r;
      if (least === i) break;
      [a[least], a[i]] = [a[i], a[least]];
      i = least;
    }
  }
  return top;
}

type Step = { key: number; pos: Vec; from: number } | { drop: Drop; toward: 'a' | 'b'; from: number };

const START = -1;
const cellKey = (cx: number, cy: number): number => cy * 4096 + cx;

/**
 * The shortest pull from `start` to the middle of one of `trails`, over ground a sled may be pulled across. Looks
 * outward from the sled a grid cell at a time, so the first trail it reaches is the nearest by the line actually
 * taken, not as the crow flies. `side` says which end of a trail Tomas can come in by, or null when he cannot.
 */
function search(start: Vec, trails: readonly Lane[], R: Rules, side: (lane: Lane, along: number) => 'a' | 'b' | null): Found | null {
  const c = TOW.cell;
  const cost = new Map<number, number>([[START, 0]]);
  const from = new Map<number, number>();
  const where = new Map<number, Vec>([[START, start]]);
  const settled = new Set<number>();
  const usable = new Map<number, boolean>();
  const heap: Heap<Step> = { items: [] };
  const cellOk = (key: number, p: Vec): boolean => {
    let ok = usable.get(key);
    if (ok === undefined) {
      ok = standable(p, start) && !closedAt(p, R);
      usable.set(key, ok);
    }
    return ok;
  };
  const offer = (at: number, p: Vec, soFar: number): void => {
    for (const lane of trails) {
      if (p.x < lane.minX || p.x > lane.maxX || p.y < lane.minY || p.y > lane.maxY) continue;
      const hit = closestPointOnPolyline(p, lane.line.pts);
      if (hit.distance > lane.half) continue;
      const along = clamp(hit.along, RUN_OUT, lane.line.length - RUN_OUT);
      const toward = side(lane, along);
      if (!toward) continue;
      const pos = posAt(lane.line, along);
      const total = soFar + dist(p, pos);
      if (total > TOW.maxTow) continue;
      push(heap, total, { drop: { lane, along, pos }, toward, from: at });
    }
  };
  const trace = (at: number): Vec[] => {
    const path: Vec[] = [];
    for (let k: number | undefined = at; k !== undefined; k = from.get(k)) path.unshift(copy(where.get(k) as Vec));
    return path;
  };

  offer(START, start, 0);
  const sx = Math.floor(start.x / c);
  const sy = Math.floor(start.y / c);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const key = cellKey(sx + dx, sy + dy);
      const p = { x: (sx + dx + 0.5) * c, y: (sy + dy + 0.5) * c };
      if (!cellOk(key, p) || !clearBetween(start, p, R, start, false)) continue;
      push(heap, dist(start, p), { key, pos: p, from: START });
    }
  }

  for (let next = pop(heap); next; next = pop(heap)) {
    const step = next.value;
    if ('drop' in step) {
      // The last leg in to the middle of the trail, and the stretch Tomas pulls out along, have to be clear too.
      const origin = where.get(step.from) as Vec;
      const { lane, along, pos } = step.drop;
      if (!standable(pos, start) || closedAt(pos, R) || !clearBetween(origin, pos, R, start)) continue;
      const far = step.toward === 'a' ? 'b' : 'a';
      const outs = ([step.toward, far] as const).filter((end) => clearAlong(slice(lane.line, along, end === 'a' ? along - RUN_OUT : along + RUN_OUT), R));
      if (outs.length === 0) continue;
      return { path: join(trace(step.from), [pos]), drop: step.drop, arrive: step.toward, outs };
    }
    if (settled.has(step.key)) continue;
    settled.add(step.key);
    cost.set(step.key, next.cost);
    from.set(step.key, step.from);
    where.set(step.key, step.pos);
    offer(step.key, step.pos, next.cost);
    const cx = Math.floor(step.pos.x / c);
    const cy = Math.floor(step.pos.y / c);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const key = cellKey(cx + dx, cy + dy);
        if (settled.has(key)) continue;
        const p = { x: (cx + dx + 0.5) * c, y: (cy + dy + 0.5) * c };
        const total = next.cost + Math.hypot(dx, dy) * c;
        if (total > TOW.maxTow || total >= (cost.get(key) ?? Infinity)) continue;
        if (!cellOk(key, p) || !clearBetween(step.pos, p, R, start, false)) continue;
        cost.set(key, total);
        push(heap, total, { key, pos: p, from: step.key });
      }
    }
  }
  return null;
}

/** Take the corners the grid put in back out: each point is joined to the furthest later one it can be pulled straight to. */
function straighten(path: Vec[], R: Rules): Vec[] {
  if (path.length < 3) return path;
  const out: Vec[] = [path[0]];
  let i = 0;
  while (i < path.length - 1) {
    let j = path.length - 1;
    while (j > i + 1 && !clearBetween(path[i], path[j], R, path[0])) j--;
    out.push(path[j]);
    i = j;
  }
  return out;
}

/**
 * One slice of the pull. Tomas's machine goes `reach` further along the line and the sled comes on behind it at
 * the strap's length: the first place ahead of where it is that is no further than that from him. The sled is
 * never moved faster than `TOW.sledSpeed`: where it has further to go than he does, he eases off for it, and where
 * that would not bring it on at all it comes on at its best pace and catches the strap up.
 */
function haul(line: Line, plan: { endAt: number; length: number }, tugAt: number, sledAt: number, reach: number, h: number): { tugAt: number; sledAt: number } {
  const follows = (at: number): number => (at >= plan.endAt - 1e-6 ? plan.length : trailBehind(line, sledAt, posAt(line, at), TOW.spacing, plan.length));
  const most = sledAt + TOW.sledSpeed * h;
  let to = Math.min(plan.endAt, tugAt + Math.max(0, reach));
  if (follows(to) > most) {
    let lo = tugAt;
    let hi = to;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      if (follows(mid) > most) hi = mid;
      else lo = mid;
    }
    if (follows(lo) - sledAt >= (most - sledAt) / 4) to = lo;
  }
  return { tugAt: to, sledAt: Math.min(plan.length, most, Math.max(sledAt, follows(to))) };
}

/**
 * The whole line of a tow: the sled's own path and then the trail, toward one end of it, for Tomas's machine to run
 * out along. Null when the pull cannot be made that way: the two machines would come nearer than nose to tail, he
 * would have to come down the line past the sled to reach it, or the strap would go slack before the sled is on
 * the trail.
 */
function lay(sledLine: Line, drop: Drop, out: 'a' | 'b'): { line: Line; hitchAt: number; endAt: number; exitAt: number } | null {
  const exitAt = out === 'a' ? drop.along - RUN_OUT : drop.along + RUN_OUT;
  const line = lineOf(join(sledLine.pts, slice(drop.lane.line, drop.along, exitAt)));
  const stuck = line.pts[0];
  const hitchAt = reachAhead(line, 0, stuck, TOW.spacing);
  if (hitchAt === null) return null;
  const endAt = reachAhead(line, Math.max(hitchAt, sledLine.length), drop.pos, TOW.spacing);
  if (endAt === null) return null;
  for (let s = hitchAt; s < line.length; s += 1) if (dist(posAt(line, s), stuck) < TOW.closest) return null;
  // The pull itself, a slice at a time as it will be made: never nose to tail, and the strap never asked to stretch.
  let tug = hitchAt;
  let sled = 0;
  for (let slices = 0; slices < 60 * 240; slices++) {
    ({ tugAt: tug, sledAt: sled } = haul(line, { endAt, length: sledLine.length }, tug, sled, TOW.towSpeed * TOW.step, TOW.step));
    const chord = dist(posAt(line, tug), posAt(line, sled));
    if (chord < TOW.closest || chord > TOW.spacing + TOW.give) return null;
    if (tug >= endAt - 1e-6 && sled >= sledLine.length - 1e-6) break;
  }
  if (sled < sledLine.length - 1e-6) return null;
  return { line, hitchAt, endAt, exitAt };
}

/**
 * Plan a tow: the line the Lead's sled is pulled along from `sledPos` to the middle of the nearest open groomed
 * trail it can reach, and the way Tomas rides to it from `tomasPos`. Nothing is changed and nobody is sent.
 */
export function planTow(sledPos: Vec, tomasPos: Vec, ground: TowGround): { ok: true; plan: TowPlan } | ({ ok: false } & TowRefusal) {
  const R = rulesOf(ground);
  const inside = closedAt(sledPos, R);
  if (inside === 'debris') return { ok: false, block: 'closure', reason: 'The snowmobile is in dense debris: Tomas cannot tow it out' };
  if (inside) return { ok: false, block: 'closure', reason: 'The snowmobile is in closed terrain: Tomas will not ride in after it' };

  const trails = LANES.filter((lane) => lane.groomed && !R.shut.has(lane.edge.id) && lane.line.length >= RUN_OUT * 2);
  const tomas = roadAt(tomasPos, R.shut);
  const reach = tomas ? roadReach(tomas, R.shut) : new Map<NodeId, number>();
  const side = (lane: Lane, along: number): 'a' | 'b' | null => {
    // Already on this trail, he comes along it from the side he is on.
    if (tomas && tomas.lane === lane) return tomas.along <= along ? 'a' : 'b';
    const a = reach.get(lane.edge.a);
    const b = reach.get(lane.edge.b);
    if (a === undefined && b === undefined) return null;
    return (a ?? Infinity) + along <= (b ?? Infinity) + lane.line.length - along ? 'a' : 'b';
  };
  const found = search(sledPos, trails, R, side);
  if (!found) {
    const anyone = search(sledPos, trails, R, () => 'a');
    if (!anyone) return { ok: false, block: 'no-trail', reason: 'No open groomed trail is close enough for a tow' };
    return { ok: false, block: 'no-route', reason: tomas ? `No open patrol road takes Tomas to ${anyone.drop.lane.edge.name}` : 'Tomas is off the open patrol roads' };
  }
  const noLine = { ok: false as const, block: 'no-trail' as const, reason: 'No clear line to a groomed trail from here' };
  const noRoad = { ok: false as const, block: 'no-route' as const, reason: `No open patrol road takes Tomas to ${found.drop.lane.edge.name}` };

  let path = straighten(found.path, R);
  const rounded = roundCorners(path, TOW.corner);
  if (clearAlong(rounded, R, sledPos)) path = rounded;
  if (!clearAlong(path, R, sledPos)) return noLine;

  const { lane, along, pos } = found.drop;
  const sledLine = lineOf(path);
  // He pulls out the way he came in, unless the other way is much the straighter pull, and never back on himself.
  const last = sledLine.pts.length > 1 ? headingAt(sledLine, sledLine.length, 0) : null;
  const turn = (end: 'a' | 'b'): number => (last === null ? 1 : Math.cos(headingAt(lane.line, along, 0) - last) * (end === 'b' ? 1 : -1));
  const liking = (end: 'a' | 'b'): number => turn(end) + (end === found.arrive ? TOW.straighter : 0);
  let laid: ReturnType<typeof lay> = null;
  for (const out of found.outs.filter((end) => turn(end) >= TOW.hairpin).sort((p, q) => liking(q) - liking(p))) laid ??= lay(sledLine, found.drop, out);
  if (!laid) return noLine;
  const { line, hitchAt, endAt, exitAt } = laid;

  // Tomas: along this trail if he is on it, or over the open roads to the end of it he comes in by.
  const via = found.arrive === 'a' ? lane.edge.a : lane.edge.b;
  let ride: Vec[] | null = null;
  if (tomas && tomas.lane === lane) ride = join([tomasPos], slice(lane.line, tomas.along, exitAt));
  else if (tomas) {
    const way = roadTo(tomas, via, R.shut);
    if (way) ride = join(way, slice(lane.line, found.arrive === 'a' ? 0 : lane.line.length, exitAt));
  }
  // Round a building the road is drawn through, and round the stuck sled if it is standing in the road he comes by.
  if (ride) ride = passSled(roundSheds(ride), sledPos);
  if (!ride || !roadClear(ride, R)) return noRoad;
  const road = lineOf(ride);
  const approach = lineOf(join(road.pts, slice(line, line.length, hitchAt)));
  return {
    ok: true,
    plan: {
      path: sledLine.pts,
      length: sledLine.length,
      drop: { pos: copy(pos), heading: headingAt(line, sledLine.length + 1e-3, 0), edgeId: lane.edge.id, trail: lane.edge.name, along },
      line: line.pts,
      hitchAt,
      endAt,
      exitAt,
      approach: approach.pts,
      approachLength: approach.length,
      offRoadAt: road.length,
      via,
      eta: road.length / TOW.roadSpeed + (approach.length - road.length) / TOW.lineSpeed + TOW.hitchSeconds,
      towSeconds: (endAt - hitchAt) / TOW.towSpeed + TOW.releaseSeconds,
    },
  };
}

// ---------------------------------------------------------------------------
// Asking
// ---------------------------------------------------------------------------

/** Whether the sled is one that needs pulling out: dug in, crashed or on its side, or whatever the caller says. */
export function sledNeedsTow(req: Pick<TowRequest, 'sledStatus' | 'stuck'>): boolean {
  return req.stuck ?? (req.sledStatus === 'bogged' || req.sledStatus === 'crashed' || req.sledStatus === 'tipped');
}

/**
 * Why Tomas cannot be spared for a tow, or null when he can: he comes from his post or off the road between
 * posts, during the opening work, and never from an inspection he is in the middle of or from a rescue.
 */
export function tomasTowBlock(state: TowTomasState, phase: Phase): string | null {
  if (state === 'vehicle-recovery') return 'Tomas is already on a tow';
  if (state === 'rechecking') return 'Tomas is mid-inspection';
  if (state === 'responding' || state === 'on-scene' || state === 'transport') return 'Tomas is committed to the rescue';
  if (phase === 'incident' || phase === 'evacuation') return 'Tomas is committed to the rescue';
  return null;
}

/**
 * Whether the Lead can ask for a tow right now. With no `ground` it answers from the request alone, which costs
 * nothing and is what a prompt wants every frame. Given `ground` it also plans the tow, so that null means Tomas
 * will come: do that when the Lead actually asks, not every frame.
 */
export function checkTow(req: TowRequest, ground?: TowGround): TowRefusal | null {
  const no = (block: TowBlock, reason: string): TowRefusal => ({ block, reason });
  if (req.active && req.active.phase !== 'done') return no('in-progress', 'Tomas is already on his way');
  if (req.special || req.phase === 'muster' || req.phase === 'tour' || req.phase === 'practice') return no('phase', 'Tomas is not on patrol with you here');
  if (req.phase === 'briefing') return no('phase', 'Tomas rides up on first chair. Call him once you head out');
  if (req.phase === 'debrief') return no('phase', 'The shift is over');
  if (req.leadMode === 'towing' || req.leadMode === 'snowcat') return no('patient', 'Not while moving a patient');
  if (req.leadMode === 'ski') return no('away', 'Walk up to the snowmobile first');
  if (req.leadMode === 'foot' && dist(req.leadPos, req.sledPos) >= TOW.callRange) return no('away', 'Walk up to the snowmobile first');
  if (req.sledStatus === 'airborne' || Math.abs(req.sledSpeed) > TOW.stillSpeed) return no('moving', 'The snowmobile is still moving');
  if (!sledNeedsTow(req)) return no('not-stuck', 'The snowmobile does not need a tow');
  const busy = tomasTowBlock(req.tomasState, req.phase);
  if (busy) return no('tomas-busy', busy);
  if (!ground) return null;
  const planned = planTow(req.sledPos, req.tomasPos, ground);
  return planned.ok ? null : no(planned.block, planned.reason);
}

function describe(r: TowRecovery): string {
  const trail = r.plan.drop.trail;
  switch (r.phase) {
    case 'approach':
      return `Riding to your snowmobile: ${metresText(Math.max(0, r.plan.approachLength - r.along))}`;
    case 'hitching':
      return 'Hitching your snowmobile';
    case 'towing':
      return `Towing you to ${trail}: ${metresText(r.remaining)}`;
    case 'releasing':
      return `Unhitching on ${trail}`;
    default:
      return r.outcome === 'towed' ? `Your snowmobile is on ${trail}` : r.outcome === 'aborted' ? 'Tow dropped' : 'Standing down';
  }
}

/**
 * The Lead asks Tomas for a tow. If he can come, the tow is planned and returned with him already on his way: keep
 * it, step it with `stepTow`, and draw his machine from `tug`. Nothing the caller passed is kept or changed.
 */
export function dispatchTow(req: TowRequest, ground: TowGround): { ok: true; recovery: TowRecovery; events: TowEvent[] } | ({ ok: false } & TowRefusal) {
  const refused = checkTow(req);
  if (refused) return { ok: false, ...refused };
  const planned = planTow(req.sledPos, req.tomasPos, ground);
  if (!planned.ok) return planned;
  const plan = planned.plan;
  const approach = lineOf(plan.approach);
  const heading = headingAt(approach, 0, 0);
  const sledHeading = Number.isFinite(req.sledHeading) ? wrap(req.sledHeading) : 0;
  const recovery: TowRecovery = {
    phase: 'approach',
    control: 'lead',
    outcome: null,
    cancelled: null,
    tug: { pos: copy(req.tomasPos), facing: unit(heading), heading, speed: 0 },
    sled: { pos: copy(req.sledPos), facing: unit(sledHeading), heading: sledHeading },
    rope: { hitched: false, spacing: TOW.spacing },
    plan,
    along: 0,
    tugAt: plan.hitchAt,
    sledAt: 0,
    towed: 0,
    remaining: plan.length,
    timer: 0,
    elapsed: 0,
    carry: 0,
    arrivedHeading: heading,
    moving: false,
    status: '',
    resume: {
      state: req.tomasState === 'traveling' ? 'traveling' : 'posted',
      post: req.tomasPost,
      zoneId: req.tomasZone,
      status: req.tomasStatus,
    },
  };
  recovery.status = describe(recovery);
  return { ok: true, recovery, events: [{ kind: 'tow', cue: 'dispatched', at: copy(recovery.tug.pos) }] };
}

/** True from the moment the strap is on until it is off: the Lead's sled is Tomas's to move, and the Lead's own controls are not used. */
export function towHoldsControl(r: TowRecovery | null | undefined): boolean {
  return !!r && r.control === 'tomas';
}

/** The strap as it is drawn: from the tow pin behind Tomas's machine to the front bumper of the Lead's. Null when it is not on. */
export function towStrap(r: TowRecovery | null | undefined): { from: Vec; to: Vec } | null {
  if (!r || !r.rope.hitched) return null;
  return {
    from: { x: r.tug.pos.x - r.tug.facing.x * TOW.pin, y: r.tug.pos.y - r.tug.facing.y * TOW.pin },
    to: { x: r.sled.pos.x + r.sled.facing.x * TOW.bumper, y: r.sled.pos.y + r.sled.facing.y * TOW.bumper },
  };
}

// ---------------------------------------------------------------------------
// Stepping
// ---------------------------------------------------------------------------

function point(r: TowRecovery, heading: number): void {
  r.tug.heading = wrap(heading);
  r.tug.facing = unit(r.tug.heading);
}

function finish(r: TowRecovery, outcome: 'towed' | 'stood-down' | 'aborted', out: TowEvent[]): void {
  r.phase = 'done';
  r.outcome = outcome;
  r.control = 'lead';
  r.rope.hitched = false;
  r.tug.speed = 0;
  r.timer = 0;
  r.carry = 0;
  r.status = describe(r);
  out.push({ kind: 'tow', cue: outcome === 'towed' ? 'released' : outcome, at: copy(r.tug.pos) });
}

/**
 * Call the tow off. Before the strap is on Tomas simply stands down. After it, he stops and drops it where he is:
 * the Lead's sled is left on the line it was being pulled along, which was clear when it was planned and has been
 * looked at again just ahead of it ever since. Either way the sled is the Lead's at once and the tow is `done`.
 * `rescue` is for a call that takes him; `closure` for ground that shut across the line.
 */
export function cancelTow(r: TowRecovery, why: 'lead' | 'rescue' | 'closure'): TowEvent[] {
  const out: TowEvent[] = [];
  if (r.phase === 'done') return out;
  r.cancelled = why;
  finish(r, r.rope.hitched ? 'aborted' : 'stood-down', out);
  return out;
}

const over = (r: TowRecovery): boolean => r.phase === 'done';

/** Speed after one slice: up toward `want`, and never more than can still be stopped in the `left` there is. */
function pace(speed: number, want: number, left: number, h: number): number {
  const most = Math.max(TOW.creep, Math.sqrt(2 * TOW.brake * Math.max(0, left)));
  const target = Math.min(want, most);
  return speed < target ? Math.min(target, speed + TOW.accel * h) : Math.max(target, speed - TOW.brake * h);
}

/**
 * What is in the next `TOW.look` of a line from `s` toward `to`, going that way: ground that is closed, something
 * solid, or nothing. Asked every slice of everything that is about to be ridden or pulled over, because what was
 * open when the tow was planned can shut before he gets there.
 */
function inTheWay(line: Line, s: number, to: number, R: Rules, stuck: Vec | null = null, look: number = TOW.look): 'closure' | 'blocked' | null {
  const far = to >= s ? Math.min(to, s + look) : Math.max(to, s - look);
  const steps = Math.max(1, Math.ceil(Math.abs(far - s) / TOW.sample));
  let prev = posAt(line, s);
  for (let k = 1; k <= steps; k++) {
    const p = posAt(line, s + ((far - s) * k) / steps);
    if (closedAt(p, R)) return 'closure';
    if (!(stuck && dist(p, stuck) < TOW.freeStart) && R.solid(prev, p)) return 'blocked';
    prev = p;
  }
  return null;
}

function slicing(r: TowRecovery, approach: Line, line: Line, R: Rules, h: number, out: TowEvent[]): void {
  r.elapsed += h;
  const stuck = r.plan.path[0];
  if (r.phase === 'approach' || r.phase === 'hitching') {
    // His own way in, and then the first of the line he is about to pull along: he stops short of what has shut.
    const shut = r.phase === 'approach'
      ? inTheWay(approach, r.along, approach.length, R)
      : inTheWay(line, r.plan.hitchAt, r.plan.endAt, R) ?? inTheWay(line, 0, r.plan.length, R, stuck);
    if (shut) {
      r.cancelled = shut;
      finish(r, 'stood-down', out);
      return;
    }
  }
  if (r.phase === 'approach') {
    const end = approach.length;
    const road = r.along < r.plan.offRoadAt;
    let speed = pace(r.tug.speed, road ? TOW.roadSpeed : TOW.lineSpeed, end - r.along, h);
    // Off the road he is already down to the pace he takes the line at.
    if (road) speed = Math.min(speed, Math.sqrt(TOW.lineSpeed ** 2 + 2 * TOW.brake * (r.plan.offRoadAt - r.along)));
    r.tug.speed = speed;
    r.along = Math.min(end, r.along + speed * h);
    r.tug.pos = posAt(approach, r.along);
    point(r, headingAt(approach, r.along, r.tug.heading));
    if (r.along >= end - 1e-6) {
      r.along = end;
      r.tug.pos = posAt(line, r.plan.hitchAt);
      r.tug.speed = 0;
      r.arrivedHeading = r.tug.heading;
      r.phase = 'hitching';
      r.timer = TOW.hitchSeconds;
      out.push({ kind: 'tow', cue: 'arrived', at: copy(r.tug.pos) });
    }
    return;
  }
  if (r.phase === 'hitching') {
    r.timer -= h;
    const turned = smooth((TOW.hitchSeconds - r.timer) / (TOW.hitchSeconds * TOW.turnShare));
    const outbound = headingAt(line, r.plan.hitchAt, r.arrivedHeading);
    let swing = wrap(outbound - r.arrivedHeading);
    // Straight back the way he came is half a turn either way: always the same way.
    if (Math.abs(Math.abs(swing) - Math.PI) < 1e-6) swing = Math.PI;
    point(r, r.arrivedHeading + swing * turned);
    if (r.timer <= 1e-9) {
      point(r, outbound);
      r.timer = 0;
      r.phase = 'towing';
      r.control = 'tomas';
      r.rope.hitched = true;
      r.tugAt = r.plan.hitchAt;
      r.sledAt = 0;
      r.sled.pos = posAt(line, 0);
      out.push({ kind: 'tow', cue: 'hitched', at: copy(r.tug.pos) });
    }
    return;
  }
  if (r.phase === 'towing') {
    // Ground that has shut since the line was planned: he does not ride, or pull the sled, into it.
    const shut = inTheWay(line, r.tugAt, r.plan.endAt, R) ?? inTheWay(line, r.sledAt, r.plan.length, R, stuck);
    if (shut) {
      r.cancelled = shut;
      finish(r, 'aborted', out);
      return;
    }
    r.tug.speed = pace(r.tug.speed, TOW.towSpeed, r.plan.endAt - r.tugAt, h);
    const { tugAt, sledAt } = haul(line, r.plan, r.tugAt, r.sledAt, r.tug.speed * h, h);
    r.tug.speed = (tugAt - r.tugAt) / h;
    r.tugAt = tugAt;
    r.tug.pos = posAt(line, r.tugAt);
    point(r, headingAt(line, r.tugAt, r.tug.heading));
    const arrived = r.tugAt >= r.plan.endAt - 1e-6 && sledAt >= r.plan.length - 1e-6;
    if (sledAt > r.sledAt + 1e-9 && !r.moving) {
      r.moving = true;
      out.push({ kind: 'tow', cue: 'underway', at: copy(r.tug.pos) });
    }
    r.sledAt = Math.max(r.sledAt, sledAt);
    r.sled.pos = posAt(line, r.sledAt);
    r.towed = r.sledAt;
    r.remaining = Math.max(0, r.plan.length - r.sledAt);
    // The nose comes round to the strap as the sled is pulled.
    const pin = { x: r.tug.pos.x - r.tug.facing.x * TOW.pin, y: r.tug.pos.y - r.tug.facing.y * TOW.pin };
    const off = wrap(Math.atan2(pin.y - r.sled.pos.y, pin.x - r.sled.pos.x) - r.sled.heading);
    r.sled.heading = wrap(r.sled.heading + clamp(off, -TOW.swing * h, TOW.swing * h));
    r.sled.facing = unit(r.sled.heading);
    if (arrived) {
      r.tugAt = r.plan.endAt;
      r.tug.speed = 0;
      r.phase = 'releasing';
      r.timer = TOW.releaseSeconds;
    }
    return;
  }
  if (r.phase === 'releasing') {
    r.timer -= h;
    // Stopped, he squares the sled up along the trail before he lets it go.
    const off = wrap(r.plan.drop.heading - r.sled.heading);
    r.sled.heading = wrap(r.sled.heading + clamp(off, -TOW.swing * h, TOW.swing * h));
    r.sled.facing = unit(r.sled.heading);
    if (r.timer <= 1e-9) finish(r, 'towed', out);
  }
}

/**
 * Advance the tow by `dt` seconds. `sledPos` and `sledStuck` are the Lead's sled as it is now: until the strap is
 * on it is still theirs, and if they get it going or it is moved, Tomas stands down. From the `hitched` cue to
 * `released` the sled is where `r.sled` says and the caller copies it from there. Returns what happened, in order.
 * A tow that is `done` is not stepped.
 */
export function stepTow(r: TowRecovery, input: { dt: number; sledPos: Vec; sledStuck: boolean }, ground: TowGround): TowEvent[] {
  const out: TowEvent[] = [];
  if (r.phase === 'done' || !(input.dt > 0)) return out;
  if (!r.rope.hitched && (!input.sledStuck || dist(input.sledPos, r.plan.path[0]) > TOW.strayed)) {
    r.cancelled = 'freed';
    finish(r, 'stood-down', out);
    return out;
  }
  const R = rulesOf(ground);
  const approach = lineOf(r.plan.approach);
  const line = lineOf(r.plan.line);
  r.carry += Math.min(input.dt, TOW.maxFrame);
  while (r.carry >= TOW.step - 1e-9 && !over(r)) {
    r.carry -= TOW.step;
    slicing(r, approach, line, R, TOW.step, out);
  }
  if (!over(r)) {
    if (r.carry < 0) r.carry = 0;
    r.status = describe(r);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Afterwards
// ---------------------------------------------------------------------------

type TomasOrders = Pick<TomasState, 'state' | 'post' | 'zoneId' | 'path' | 'pathIndex' | 'timer' | 'status'>;

/** Where Tomas goes when a tow is over. */
export interface TowReturn {
  /** To write over his own state. */
  tomas: TomasOrders;
  /** False when no permitted way back to his post is left: he holds on the nearest open trail instead. */
  resumes: boolean;
  /** What he says about it on the radio when he cannot resume. Null when he can. */
  notice: string | null;
}

const isNode = (id: LandmarkId | NodeId): id is NodeId => id in NODES;
const postName = (post: LandmarkId | NodeId): string => (isNode(post) ? NODE_NAMES[post] : LANDMARKS[post].name);

/** The road, open or shut, that a point is on, by name. */
function whereabouts(p: Vec): string {
  const on = roadAt(p, new Set());
  return on ? on.lane.edge.name : 'open snow';
}

/** Holding where it is safe: on the road at the end of `retreat`, or where he stands when there is no way even to that. */
function holding(from: Vec, retreat: Vec[], post: LandmarkId | NodeId): TowReturn {
  const foot = retreat.length > 0 ? retreat[retreat.length - 1] : from;
  const where = whereabouts(foot);
  return {
    tomas: {
      state: retreat.length > 0 ? 'traveling' : 'posted',
      post: nearestNode(foot, 'snowmobile'),
      zoneId: null,
      path: retreat,
      pathIndex: 0,
      timer: 0,
      status: retreat.length > 0 ? `Pulling back to ${where}` : `Holding on ${where}`,
    },
    resumes: false,
    notice: `No open road back to ${postName(post)}. Holding on ${where}.`,
  };
}

/**
 * Tomas after a tow, however it ended: back to the post he had, or on to the one he was riding to. He leaves by
 * the tow line and then the open patrol roads, every metre of which is looked at first; he is never sent across
 * country, through the Lead's sled where it stands in the road, or over ground that has shut. When that leaves no
 * way back he pulls up on to the nearest open trail and holds there, and `notice` says so.
 */
export function planTomasReturn(r: TowRecovery, ground: TowGround): TowReturn {
  const R = rulesOf(ground);
  const post = r.resume.post;
  const goal = isNode(post) ? NODES[post] : LANDMARKS[post].pos;
  const target = isNode(post) ? post : nearestNode(goal, 'snowmobile');
  const here = copy(r.tug.pos);
  const trim = (path: Vec[]): Vec[] => (path.length > 0 && dist(path[0], here) < 1e-6 ? path.slice(1) : path);

  // Off the trail, on the sled's part of the tow line: up it to the middle of the trail first.
  const line = lineOf(r.plan.line);
  const at = r.along >= r.plan.approachLength - 1e-6 ? r.tugAt : r.along > r.plan.offRoadAt ? line.length - (r.along - r.plan.offRoadAt) : null;
  let retreat: Vec[] = [];
  if (at !== null && at < r.plan.length - 1e-6) {
    retreat = slice(line, at, r.plan.length);
    if (!roadClear(retreat, R)) return holding(here, [], post);
  }
  const foot = retreat.length > 0 ? retreat[retreat.length - 1] : here;
  const on = roadAt(foot, R.shut);
  const direct = on ? roadTo(on, target, R.shut) : null;
  // Round the Lead's sled, if the way back is past where it stands in the road.
  const way = direct ? passSled(direct, r.sled.pos) : null;
  if (!way || !roadClear(way, R)) return holding(here, trim(retreat), post);

  // A post that is not itself a road node is a few steps off one: only as far as its own apron.
  const last = dist(NODES[target], goal) > 0.01 && dist(NODES[target], goal) < TOW.callRange && roadClear([NODES[target], goal], R) ? [goal] : [];
  const path = trim(join(retreat, way, last));
  return {
    tomas: {
      state: path.length > 0 ? 'traveling' : 'posted',
      post,
      zoneId: r.resume.zoneId,
      path,
      pathIndex: 0,
      timer: 0,
      status: path.length > 0 ? `Riding back to ${postName(post)}` : r.resume.status,
    },
    resumes: true,
    notice: null,
  };
}

/** `planTomasReturn`, as just what to write over Tomas's state. After a rescue call it is not wanted: the rescue sends him. */
export function tomasAfterTow(r: TowRecovery, ground: TowGround): TomasOrders {
  return planTomasReturn(r, ground).tomas;
}

/**
 * For whoever moves Tomas along the path `planTomasReturn` gave him, a frame at a time: is the next
 * `TOW.returnLook` of it still open? That is further than he rides in the longest frame, and no more: the whole
 * way was looked at once when it was planned. Null while it is open. When ground has shut across it, or something
 * solid is in it, this is where he holds instead and what he says, as `planTomasReturn` gives them when there is
 * no way back at all.
 */
export function tomasWayShut(tomas: Pick<TomasState, 'pos' | 'path' | 'pathIndex' | 'post'>, ground: TowGround): TowReturn | null {
  const rest = lineOf([tomas.pos, ...tomas.path.slice(tomas.pathIndex)]);
  if (rest.length < 1e-6 || !inTheWay(rest, 0, rest.length, rulesOf(ground), null, TOW.returnLook)) return null;
  return holding(copy(tomas.pos), [], tomas.post);
}
