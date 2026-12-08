import { describe, expect, it } from 'vitest';
import { SNOWMOBILE } from '../src/game/chase/snowmobile';
import type { Vec } from '../src/sim/geometry';
import { closestPointOnPolyline, dist } from '../src/sim/geometry';
import { MissionSim, TUNING } from '../src/sim/mission';
import { nearestObstacle } from '../src/sim/obstacles';
import type { NodeId, RouteEdge, ZoneId } from '../src/sim/resort';
import { EDGES, LIFT_TOWERS, NODES, NODE_NAMES, RUN_HALF_WIDTH, ZONES, edgeAllows, inBuilding, nearestNode, walkable, zoneAt } from '../src/sim/resort';
import { findRoute, followPath } from '../src/sim/routes';
import { newSnowmobile, recoverSnowmobile, seatSnowmobile, stepSnowmobile, type SnowmobileWorld } from '../src/sim/snowmobile';
import { sledAccess, sledGroundHeight, sledSolid } from '../src/sim/snowmobile-ground';
import {
  TOW, cancelTow, checkTow, dispatchTow, planTomasReturn, planTow, sledNeedsTow, stepTow, tomasAfterTow, tomasTowBlock, tomasWayShut,
  towHoldsControl, towStrap,
  type TowEvent, type TowGround, type TowPlan, type TowRecovery, type TowRequest,
} from '../src/sim/snowmobile-recovery';

// ---------------------------------------------------------------------------
// The mountain as these tests see it, without asking the planner
// ---------------------------------------------------------------------------

/** A shift with every managed zone open: only the boundary gully is out of bounds. */
const OPEN: TowGround = { restricted: (zone) => zone === 'hourglass', debris: () => false, blockedEdges: new Set() };
const ground = (over: Partial<TowGround>): TowGround => ({ ...OPEN, ...over });

const ROADS = EDGES.filter((edge) => edgeAllows(edge, 'snowmobile'));
const TRAILS = ROADS.filter((edge) => edge.kind === 'groomed' || edge.kind === 'cat-track');
const edgeOf = (id: string): RouteEdge => EDGES.find((edge) => edge.id === id) as RouteEdge;
const POSTS: readonly NodeId[] = ['summit', 'bowl-shoulder', 'kestrel-notch', 'glades-gate', 'hut'];

/** How far outside the cut of the nearest groomed trail or cat-track a point is: negative on one. */
function trailGap(p: Vec): number {
  let best = Infinity;
  for (const edge of TRAILS) best = Math.min(best, closestPointOnPolyline(p, edge.points).distance - RUN_HALF_WIDTH[edge.kind]);
  return best;
}

/** How far outside the cut of the nearest road a snowmobile may use, of those in `open`. */
function roadGap(p: Vec, open: (edge: RouteEdge) => boolean = () => true): number {
  let best = Infinity;
  for (const edge of ROADS) if (open(edge)) best = Math.min(best, closestPointOnPolyline(p, edge.points).distance - RUN_HALF_WIDTH[edge.kind]);
  return best;
}

/** Places on the mountain, the same ones every run. */
function sample(count: number, keep: (p: Vec) => boolean, seed = 20261208): Vec[] {
  let state = seed >>> 0;
  const next = (): number => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const out: Vec[] = [];
  for (let tries = 0; out.length < count && tries < 400000; tries++) {
    const p = { x: 100 + next() * 3000, y: 480 + next() * 4150 };
    if (walkable(p) && keep(p)) out.push(p);
  }
  return out;
}

/** Somewhere a sled could have ended up stuck: off the managed zones, not inside anything, this far off a trail. */
const stuckSpot = (lo: number, hi: number) => (p: Vec): boolean => {
  if (zoneAt(p) || sledSolid(p, p)) return false;
  const gap = trailGap(p);
  return gap >= lo && gap <= hi;
};

function every(points: readonly Vec[], step = 2): Vec[] {
  const out: Vec[] = points.length > 0 ? [points[0]] : [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const n = Math.max(1, Math.ceil(dist(a, b) / step));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

const lengthOf = (points: readonly Vec[]): number => points.slice(1).reduce((sum, p, i) => sum + dist(points[i], p), 0);
const fmt = (p: Vec): string => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;

/**
 * The first thing wrong with a line a machine is to follow, by the mountain's own rules and not the planner's: off
 * the map, in rock or a building, in debris, in closed terrain, on a shut road, against a tower, a tree or a
 * boulder, or stopped by the sled's own collision. Null when there is nothing. `stuck` is where the sled is dug
 * in: it may be against whatever stopped it, so solids are not counted in its first few metres.
 */
function trouble(points: readonly Vec[], g: TowGround, stuck: Vec | null, room = 10): string | null {
  let prev: Vec | null = null;
  for (const p of every(points)) {
    if (!walkable(p)) return `off the map or on rock at ${fmt(p)}`;
    if (inBuilding(p)) return `inside a building at ${fmt(p)}`;
    if (g.debris(p)) return `in dense debris at ${fmt(p)}`;
    const zone = zoneAt(p);
    const access = sledAccess(p, g.restricted);
    if (access === 'closed' || (zone && g.restricted(zone.id) && access !== 'open')) return `in closed terrain at ${fmt(p)}`;
    const on = ROADS.filter((edge) => closestPointOnPolyline(p, edge.points).distance <= RUN_HALF_WIDTH[edge.kind]);
    if (on.length > 0 && on.every((edge) => g.blockedEdges.has(edge.id))) return `on shut ${on[0].name} at ${fmt(p)}`;
    if (!(stuck && dist(p, stuck) < TOW.freeStart)) {
      if (LIFT_TOWERS.some((tower) => dist(tower.pos, p) < 14)) return `against a lift tower at ${fmt(p)}`;
      const near = nearestObstacle(p, room);
      if (near) return `${near.gap.toFixed(1)} from a ${near.obstacle.kind} at ${fmt(p)}`;
      const hit = prev && (sledSolid(prev, p) ?? sledSolid(p, prev));
      if (hit) return `into a ${hit.kind} at ${fmt(p)}`;
    }
    prev = p;
  }
  return null;
}

function ask(sled: Vec, from: NodeId = 'summit', over: Partial<TowRequest> = {}): TowRequest {
  return {
    sledPos: { ...sled },
    sledHeading: 0.7,
    sledStatus: 'bogged',
    sledSpeed: 0,
    tomasPos: { ...NODES[from] },
    tomasState: 'posted',
    tomasPost: from,
    tomasZone: null,
    tomasStatus: `Posted at ${NODE_NAMES[from]}`,
    leadMode: 'snowmobile',
    leadPos: { ...sled },
    phase: 'opening',
    special: false,
    active: null,
    ...over,
  };
}

function dispatch(req: TowRequest, g: TowGround = OPEN): TowRecovery {
  const sent = dispatchTow(req, g);
  if (!sent.ok) throw new Error(`refused: ${sent.block}: ${sent.reason}`);
  return sent.recovery;
}

interface RunOptions {
  dt?: number | ((frame: number) => number);
  /** Stop early. */
  until?: (r: TowRecovery) => boolean;
  /** After every frame. */
  each?: (r: TowRecovery, events: TowEvent[]) => void;
  /** The Lead's sled as the caller sees it before the strap is on. */
  sled?: (r: TowRecovery) => { pos: Vec; stuck: boolean };
}

/** Step a tow a frame at a time until it is over, as the mission does. Returns every cue, in order. */
function run(r: TowRecovery, g: TowGround = OPEN, o: RunOptions = {}): TowEvent[] {
  const cues: TowEvent[] = [];
  for (let frame = 0; r.phase !== 'done' && frame < 60 * 60 * 20; frame++) {
    if (o.until?.(r)) break;
    const dt = typeof o.dt === 'function' ? o.dt(frame) : o.dt ?? 1 / 60;
    const sled = o.sled?.(r) ?? { pos: r.plan.path[0], stuck: true };
    const events = stepTow(r, { dt, sledPos: sled.pos, sledStuck: sled.stuck }, g);
    cues.push(...events);
    o.each?.(r, events);
  }
  return cues;
}

const cuesOf = (events: readonly TowEvent[]): string[] => events.map((event) => event.cue);

/** Stuck sleds across the mountain, each with the post Tomas is asked from, planned once on an open shift. */
const CASES = sample(40, stuckSpot(-60, 280)).map((sled, i) => ({ sled, from: POSTS[i % POSTS.length] }));
let planned: { sled: Vec; from: NodeId; plan: TowPlan }[] | null = null;
function plans(): { sled: Vec; from: NodeId; plan: TowPlan }[] {
  if (!planned) {
    planned = [];
    for (const { sled, from } of CASES) {
      const result = planTow(sled, NODES[from], OPEN);
      if (result.ok) planned.push({ sled, from, plan: result.plan });
    }
  }
  return planned;
}

/** A plain tow to run: well off the trail, with a long ride in for Tomas. */
function typical(): { sled: Vec; from: NodeId; plan: TowPlan } {
  const found = plans().find(({ plan }) => plan.length > 220 && plan.offRoadAt > 700);
  if (!found) throw new Error('no typical tow among the cases');
  return found;
}

/** A disc of dense debris that can be switched on after the tow is planned. */
function slide(at: Vec, radius: number): { ground: TowGround; on: boolean; at: Vec; radius: number } {
  const field = { on: false, at, radius, ground: OPEN };
  field.ground = ground({ debris: (p) => field.on && dist(p, field.at) < field.radius });
  return field;
}

/** The point `s` along a line. */
function pointAlong(points: readonly Vec[], s: number): Vec {
  let left = s;
  for (let i = 1; i < points.length; i++) {
    const span = dist(points[i - 1], points[i]);
    if (left <= span) return { x: points[i - 1].x + ((points[i].x - points[i - 1].x) * left) / span, y: points[i - 1].y + ((points[i].y - points[i - 1].y) * left) / span };
    left -= span;
  }
  return { ...points[points.length - 1] };
}

// ---------------------------------------------------------------------------

describe('tow geometry', () => {
  it('holds the two machines a strap apart by the drawn snowmobile\'s own measurements', () => {
    expect(TOW.pin).toBe(-SNOWMOBILE.hitch.x);
    expect(TOW.bumper).toBe(SNOWMOBILE.length / 2);
    expect(TOW.spacing).toBe(TOW.pin + TOW.strap + TOW.bumper);
    // Nose to tail with room to spare: the bumper never reaches the pin, at the hitch or at the tightest corner.
    expect(TOW.spacing).toBeGreaterThan(SNOWMOBILE.length);
    expect(TOW.closest).toBeGreaterThan(TOW.pin + TOW.bumper);
    expect(TOW.closest).toBeLessThanOrEqual(TOW.spacing);
  });

  it('rides the roads at Tomas\'s own speed and looks further ahead than he can ride in a frame', () => {
    expect(TOW.roadSpeed).toBe(TUNING.tomasSpeed);
    expect(TOW.returnLook).toBeGreaterThanOrEqual(75);
    expect(TOW.returnLook).toBeGreaterThan(TUNING.tomasSpeed * TOW.maxFrame);
    expect(TOW.look).toBeGreaterThan(TOW.roadSpeed * TOW.step);
    expect(TOW.callRange).toBe(TUNING.mountRange);
  });
});

describe('asking Tomas for a tow', () => {
  const spot = { x: 1500, y: 3000 };

  it('is open to a Lead on or beside a stuck sled during the shift', () => {
    expect(checkTow(ask(spot))).toBeNull();
    expect(checkTow(ask(spot, 'summit', { sledStatus: 'crashed' }))).toBeNull();
    expect(checkTow(ask(spot, 'summit', { sledStatus: 'tipped', phase: 'storm' }))).toBeNull();
    expect(checkTow(ask(spot, 'summit', { leadMode: 'foot', leadPos: { x: spot.x + TOW.callRange - 1, y: spot.y } }))).toBeNull();
    expect(checkTow(ask(spot, 'summit', { tomasState: 'traveling' }))).toBeNull();
    // Stranded without being dug in: the caller says so.
    expect(checkTow(ask(spot, 'summit', { sledStatus: 'riding', stuck: true }))).toBeNull();
    expect(checkTow(ask(spot, 'summit', { sledStatus: 'parked', stuck: true }))).toBeNull();
  });

  it.each([
    ['a sled that is fine', { sledStatus: 'riding' }, 'not-stuck'],
    ['a parked sled', { sledStatus: 'parked' }, 'not-stuck'],
    ['a bogged sled the caller says is free', { stuck: false }, 'not-stuck'],
    ['a sled still sliding', { sledSpeed: 3 }, 'moving'],
    ['a sled sliding backwards', { sledSpeed: -3 }, 'moving'],
    ['a sled in the air', { sledStatus: 'airborne' }, 'moving'],
    ['a Lead on skis', { leadMode: 'ski' }, 'away'],
    ['a Lead who has walked off', { leadMode: 'foot', leadPos: { x: spot.x + TOW.callRange + 1, y: spot.y } }, 'away'],
    ['a Lead towing a patient', { leadMode: 'towing' }, 'patient'],
    ['a Lead driving the snowcat', { leadMode: 'snowcat' }, 'patient'],
    ['the briefing', { phase: 'briefing' }, 'phase'],
    ['the debrief', { phase: 'debrief' }, 'phase'],
    ['a muster', { phase: 'muster' }, 'phase'],
    ['a tour', { phase: 'tour' }, 'phase'],
    ['the practice ground', { phase: 'practice' }, 'phase'],
    ['a guided shift', { special: true }, 'phase'],
    ['Tomas mid-inspection', { tomasState: 'rechecking' }, 'tomas-busy'],
    ['Tomas responding', { tomasState: 'responding' }, 'tomas-busy'],
    ['Tomas on scene', { tomasState: 'on-scene' }, 'tomas-busy'],
    ['Tomas moving a guest', { tomasState: 'transport' }, 'tomas-busy'],
    ['Tomas already towing', { tomasState: 'vehicle-recovery' }, 'tomas-busy'],
    ['an incident', { phase: 'incident' }, 'tomas-busy'],
    ['an evacuation', { phase: 'evacuation' }, 'tomas-busy'],
  ] as [string, Partial<TowRequest>, string][])('is refused for %s', (_what, over, block) => {
    const req = ask(spot, 'summit', over);
    const refused = checkTow(req);
    expect(refused?.block).toBe(block);
    expect(refused?.reason.length).toBeGreaterThan(8);
    // The same answer when he is actually asked, and nobody is sent.
    const sent = dispatchTow(req, OPEN);
    expect(sent.ok).toBe(false);
    expect(sent.ok ? null : sent.block).toBe(block);
  });

  it('says what the sled and Tomas are fit for', () => {
    expect(sledNeedsTow({ sledStatus: 'bogged' })).toBe(true);
    expect(sledNeedsTow({ sledStatus: 'crashed' })).toBe(true);
    expect(sledNeedsTow({ sledStatus: 'tipped' })).toBe(true);
    expect(sledNeedsTow({ sledStatus: 'riding' })).toBe(false);
    expect(sledNeedsTow({ sledStatus: 'airborne' })).toBe(false);
    expect(sledNeedsTow({ sledStatus: 'parked' })).toBe(false);
    expect(tomasTowBlock('posted', 'opening')).toBeNull();
    expect(tomasTowBlock('traveling', 'storm')).toBeNull();
    expect(tomasTowBlock('posted', 'incident')).toContain('rescue');
    expect(tomasTowBlock('rechecking', 'opening')).toContain('inspection');
    expect(tomasTowBlock('vehicle-recovery', 'opening')).toContain('tow');
  });

  it('is asked once: a tow under way refuses a second, and a finished one does not', () => {
    const { sled, from } = typical();
    const first = dispatch(ask(sled, from));
    expect(checkTow(ask(sled, from, { active: first }))?.block).toBe('in-progress');
    expect(dispatchTow(ask(sled, from, { active: first }), OPEN).ok).toBe(false);
    cancelTow(first, 'lead');
    expect(checkTow(ask(sled, from, { active: first }))).toBeNull();
  });

  it('only ever sends him when he is asked, and changes nothing it is given', () => {
    const { sled, from } = typical();
    const req = ask(sled, from);
    const before = JSON.stringify(req);
    expect(checkTow(req)).toBeNull();
    expect(checkTow(req, OPEN)).toBeNull();
    expect(planTow(req.sledPos, req.tomasPos, OPEN).ok).toBe(true);
    expect(JSON.stringify(req)).toBe(before);

    const sent = dispatchTow(req, OPEN);
    if (!sent.ok) throw new Error(sent.reason);
    expect(cuesOf(sent.events)).toEqual(['dispatched']);
    expect(sent.events[0].at).toEqual(NODES[from]);
    const r = sent.recovery;
    expect(r.phase).toBe('approach');
    expect(r.control).toBe('lead');
    expect(r.rope).toEqual({ hitched: false, spacing: TOW.spacing });
    expect(r.resume).toEqual({ state: 'posted', post: from, zoneId: null, status: req.tomasStatus });
    expect(r.status).toMatch(/^Riding to your snowmobile: \d+ m$/);
    run(r);
    expect(JSON.stringify(req)).toBe(before);

    // Plain data: nothing shared with the request, and it survives a copy.
    const again = dispatch(req);
    req.sledPos.x += 500;
    req.tomasPos.y += 500;
    expect(again.sled.pos).toEqual(sled);
    expect(again.tug.pos).toEqual(NODES[from]);
    expect(JSON.parse(JSON.stringify(again))).toEqual(again);
  });
});

describe('planning the tow', () => {
  it('finds a tow for a sled stuck near a trail almost anywhere on the mountain', () => {
    expect(CASES.length).toBe(40);
    expect(plans().length).toBeGreaterThanOrEqual(36);
  });

  it('leaves the sled in the middle of an open groomed trail or cat-track, a short tow away', () => {
    for (const { sled, plan } of plans()) {
      const edge = edgeOf(plan.drop.edgeId);
      const where = `${fmt(sled)} to ${edge.id}`;
      expect(['groomed', 'cat-track'], where).toContain(edge.kind);
      expect(edgeAllows(edge, 'snowmobile'), where).toBe(true);
      expect(plan.drop.trail, where).toBe(edge.name);
      const centre = closestPointOnPolyline(plan.drop.pos, edge.points);
      expect(centre.distance, where).toBeLessThan(1e-6);
      expect(centre.along, where).toBeCloseTo(plan.drop.along, 6);
      expect(sledAccess(plan.drop.pos, OPEN.restricted), where).toBe('open');
      expect(plan.path[0], where).toEqual(sled);
      expect(plan.path[plan.path.length - 1], where).toEqual(plan.drop.pos);
      expect(plan.length, where).toBeCloseTo(lengthOf(plan.path), 6);
      expect(plan.length, where).toBeLessThanOrEqual(TOW.maxTow + TOW.corner);
      // No shorter than the mountain allows: the nearest cut is at least this far.
      expect(plan.length, where).toBeGreaterThanOrEqual(Math.max(0, trailGap(sled)) - 1e-6);
    }
  });

  it('pulls the sled only over ground it may cross: nothing closed, nothing solid', () => {
    for (const { sled, plan } of plans()) {
      expect(trouble(plan.path, OPEN, sled), `sled from ${fmt(sled)}`).toBeNull();
      // The line Tomas's machine runs out along, a strap ahead of the sled, is the same line carried on up the trail.
      expect(plan.line.slice(0, plan.path.length), fmt(sled)).toEqual(plan.path);
      expect(trouble(plan.line, OPEN, sled), `line from ${fmt(sled)}`).toBeNull();
      expect(roadGap(plan.line[plan.line.length - 1]), fmt(sled)).toBeLessThan(-RUN_HALF_WIDTH['cat-track'] + 1);
    }
  });

  it('brings Tomas in by the open patrol roads and down the tow line, never across country', () => {
    let widest = -Infinity;
    for (const { sled, from, plan } of plans()) {
      const where = `${from} to ${fmt(sled)}`;
      expect(plan.approach[0], where).toEqual(NODES[from]);
      expect(plan.approachLength, where).toBeCloseTo(lengthOf(plan.approach), 6);
      expect(trouble(plan.approach, OPEN, sled, TOW.tight - 1), where).toBeNull();
      // He stops a strap's length from the sled, on the line, facing it.
      const stop = plan.approach[plan.approach.length - 1];
      expect(dist(stop, sled), where).toBeCloseTo(TOW.spacing, 3);
      expect(dist(stop, pointAlong(plan.line, plan.hitchAt)), where).toBeLessThan(1e-6);
      expect(dist(pointAlong(plan.line, plan.endAt), plan.drop.pos), where).toBeCloseTo(TOW.spacing, 3);
      // Road first: every metre of it on a patrol road, give or take the corner of a building he rides round.
      const road = every(plan.approach).filter((_, i) => i * 2 < plan.offRoadAt - 2);
      for (const p of road) widest = Math.max(widest, roadGap(p));
      // And then the line, backwards: the end of the road is the end of the line.
      expect(dist(pointAlong(plan.approach, plan.offRoadAt), plan.line[plan.line.length - 1]), where).toBeLessThan(1e-6);
      expect(plan.approachLength - plan.offRoadAt, where).toBeCloseTo(lengthOf(plan.line) - plan.hitchAt, 6);
      expect([edgeOf(plan.drop.edgeId).a, edgeOf(plan.drop.edgeId).b], where).toContain(plan.via);
      expect(plan.eta, where).toBeGreaterThan(TOW.hitchSeconds);
      expect(plan.endAt, where).toBeGreaterThanOrEqual(plan.hitchAt);
      expect(plan.towSeconds, where).toBeGreaterThanOrEqual(TOW.releaseSeconds);
    }
    expect(widest).toBeLessThan(TOW.shed + 30);
  });

  it('takes the nearest trail it can, and the next nearest when that one is shut', () => {
    let moved = 0;
    for (const { sled, from, plan } of plans().slice(0, 16)) {
      const shut = ground({ blockedEdges: new Set([plan.drop.edgeId]) });
      const next = planTow(sled, NODES[from], shut);
      if (!next.ok) {
        expect(['no-trail', 'no-route', 'closure'], fmt(sled)).toContain(next.block);
        continue;
      }
      moved++;
      expect(next.plan.drop.edgeId, fmt(sled)).not.toBe(plan.drop.edgeId);
      expect(shut.blockedEdges.has(next.plan.drop.edgeId), fmt(sled)).toBe(false);
      // The first choice was the nearer.
      expect(next.plan.length, fmt(sled)).toBeGreaterThan(plan.length - TOW.cell * 2);
      expect(trouble(next.plan.path, shut, sled), fmt(sled)).toBeNull();
      expect(trouble(next.plan.approach, shut, sled, TOW.tight - 1), fmt(sled)).toBeNull();
    }
    expect(moved).toBeGreaterThan(0);
  });

  it('goes round debris that lies across the straight way out', () => {
    let rounded = 0;
    for (const { sled, from, plan } of plans()) {
      if (plan.length < 200 || rounded >= 6) continue;
      const middle = pointAlong(plan.path, plan.length / 2);
      const debris = ground({ debris: (p) => dist(p, middle) < 34 });
      const next = planTow(sled, NODES[from], debris);
      if (!next.ok) continue;
      rounded++;
      expect(trouble(next.plan.path, debris, sled), fmt(sled)).toBeNull();
      expect(trouble(next.plan.approach, debris, sled, TOW.tight - 1), fmt(sled)).toBeNull();
      for (const p of every(next.plan.line)) expect(dist(p, middle), fmt(sled)).toBeGreaterThanOrEqual(34);
    }
    expect(rounded).toBeGreaterThan(2);
  });

  it('gets a sled out of the timber it is stuck against', () => {
    const tight = sample(400, stuckSpot(20, 200), 77).filter((p) => {
      const near = nearestObstacle(p, TOW.clearance);
      return near !== null && near.gap > 1 && near.gap < TOW.clearance - 4;
    });
    expect(tight.length).toBeGreaterThan(5);
    let freed = 0;
    for (const sled of tight.slice(0, 12)) {
      const result = planTow(sled, NODES.summit, OPEN);
      if (!result.ok) continue;
      freed++;
      expect(trouble(result.plan.path, OPEN, sled), fmt(sled)).toBeNull();
      // Even in the first few metres it is not pulled through a trunk.
      for (const p of every(result.plan.path)) {
        if (dist(p, sled) < TOW.freeCore || dist(p, sled) >= TOW.freeStart) continue;
        expect(nearestObstacle(p, TOW.tight - 1), fmt(sled)).toBeNull();
      }
    }
    expect(freed).toBeGreaterThan(3);
  });

  it('refuses a sled that is too far from any groomed trail', () => {
    const far = sample(6, (p) => !sledSolid(p, p) && zoneAt(p)?.id === 'north-bowl' && trailGap(p) > TOW.maxTow + 40 && roadGap(p) > 60);
    expect(far.length).toBe(6);
    for (const sled of far) {
      const result = planTow(sled, NODES.summit, OPEN);
      expect(result.ok, fmt(sled)).toBe(false);
      expect(result.ok ? null : result.block, fmt(sled)).toBe('no-trail');
      expect(checkTow(ask(sled), OPEN)?.block).toBe('no-trail');
    }
  });
});

describe('closures', () => {
  const bowlShut = ground({ restricted: (zone: ZoneId) => zone === 'hourglass' || zone === 'north-bowl', blockedEdges: new Set(['bowl-traverse']) });

  it('does not go into closed terrain after a sled', () => {
    const inside = sample(8, (p) => zoneAt(p)?.id === 'north-bowl' && roadGap(p) > 20 && !sledSolid(p, p));
    expect(inside.length).toBe(8);
    for (const sled of inside) {
      const result = planTow(sled, NODES.summit, bowlShut);
      expect(result.ok ? null : result.block, fmt(sled)).toBe('closure');
      expect(result.ok ? '' : result.reason, fmt(sled)).toContain('closed terrain');
      const sent = dispatchTow(ask(sled), bowlShut);
      expect(sent.ok, fmt(sled)).toBe(false);
    }
    // Out of bounds is always closed.
    const gully = sample(4, (p) => zoneAt(p)?.id === 'hourglass' && roadGap(p) > 20);
    expect(gully.length).toBe(4);
    for (const sled of gully) expect(checkTow(ask(sled), OPEN)?.block, fmt(sled)).toBe('closure');
  });

  it('does not go into dense debris after a sled', () => {
    const { sled, from } = typical();
    const buried = ground({ debris: (p) => dist(p, sled) < 30 });
    const result = planTow(sled, NODES[from], buried);
    expect(result.ok ? null : result.block).toBe('closure');
    expect(result.ok ? '' : result.reason).toContain('debris');
  });

  it('never routes the sled or Tomas through a closed zone or over a shut road', () => {
    const edge = sample(60, (p) => !zoneAt(p) && !sledSolid(p, p) && trailGap(p) > -40 && trailGap(p) < 300 && closestPointOnPolyline(p, ZONES['north-bowl'].polygon).distance < 260, 5);
    expect(edge.length).toBeGreaterThan(20);
    let towed = 0;
    for (const sled of edge.slice(0, 24)) {
      for (const from of ['bowl-shoulder', 'hut'] as const) {
        const result = planTow(sled, NODES[from], bowlShut);
        if (!result.ok) continue;
        towed++;
        expect(trouble(result.plan.line, bowlShut, sled), `${fmt(sled)} line`).toBeNull();
        expect(trouble(result.plan.approach, bowlShut, sled, TOW.tight - 1), `${fmt(sled)} approach from ${from}`).toBeNull();
        expect(result.plan.drop.edgeId).not.toBe('bowl-traverse');
      }
    }
    expect(towed).toBeGreaterThan(10);
  });

  it('will not use a trail Tomas cannot get to', () => {
    // Isolate the open Base Flats spur at both ends, including the new Aid Station Y way in.
    const spur = edgeOf('base-flats-aid');
    const ends = new Set([spur.a, spur.b]);
    const others = new Set(EDGES.filter((e) => e.id !== spur.id && (ends.has(e.a) || ends.has(e.b))).map((e) => e.id));
    const cut = ground({ blockedEdges: others });
    const near = sample(40, (p) => !sledSolid(p, p) && !zoneAt(p) && Math.abs(closestPointOnPolyline(p, spur.points).distance - 90) < 40 && closestPointOnPolyline(p, spur.points).along > 160, 11);
    let refused = 0;
    let elsewhere = 0;
    for (const sled of near) {
      if (trouble([sled], cut, sled)) continue; // This case starts on open snow, not on a newly shut lane.
      const free = planTow(sled, NODES.summit, OPEN);
      if (!free.ok || free.plan.drop.edgeId !== spur.id) continue;
      const result = planTow(sled, NODES.summit, cut);
      if (result.ok) {
        elsewhere++;
        expect(result.plan.drop.edgeId).not.toBe(spur.id);
        expect(others.has(result.plan.drop.edgeId)).toBe(false);
        continue;
      }
      refused++;
      expect(['no-route', 'no-trail']).toContain(result.block);
      // Standing on that spur himself, he can.
      const local = planTow(sled, NODES.aid, cut);
      expect(local.ok, fmt(sled)).toBe(true);
      if (local.ok) expect(local.plan.drop.edgeId).toBe(spur.id);
    }
    expect(refused + elsewhere).toBeGreaterThan(3);
    expect(refused).toBeGreaterThan(0);
  });

  it('will not send Tomas from somewhere off the open roads', () => {
    const { sled } = typical();
    const adrift = sample(1, (p) => !zoneAt(p) && roadGap(p) > 120, 3)[0];
    const result = planTow(sled, adrift, OPEN);
    expect(result.ok ? null : result.block).toBe('no-route');
    expect(result.ok ? '' : result.reason).toContain('off the open patrol roads');
    // Nor from a road that has shut under him.
    const under = planTow(sled, NODES['rope-gate'], bowlShut);
    expect(under.ok ? null : under.block).toBe('no-route');
  });

  it('reads the closures off a live mission', () => {
    const sim = new MissionSim('STORMLINE-0412');
    sim.markZone('north-bowl');
    sim.closeZone('north-bowl');
    const live: TowGround = {
      restricted: (zone) => sim.isRestricted(zone),
      debris: (p) => sim.state.debris.some((d) => d.coverage > 0.5 && dist(p, d.polygon[0]) < 1),
      blockedEdges: sim.blockedSnowmobileEdges(),
    };
    expect(live.restricted('north-bowl')).toBe(true);
    expect(live.blockedEdges.has('bowl-traverse')).toBe(true);
    const t = sim.state.tomas;
    const base = { tomasPos: t.pos, tomasState: t.state, tomasPost: t.post, tomasZone: t.zoneId, tomasStatus: t.status } as const;
    const inside = sample(1, (p) => zoneAt(p)?.id === 'north-bowl' && roadGap(p) > 20 && !sledSolid(p, p))[0];
    expect(dispatchTow(ask(inside, 'summit', base), live)).toMatchObject({ ok: false, block: 'closure' });
    const { sled } = typical();
    const r = dispatch(ask(sled, 'summit', base), live);
    expect(trouble(r.plan.line, live, sled)).toBeNull();
    expect(trouble(r.plan.approach, live, sled, TOW.tight - 1)).toBeNull();
    expect(cuesOf(run(r, live))).toEqual(['arrived', 'hitched', 'underway', 'released']);
    expect(r.resume).toEqual({ state: 'posted', post: 'summit', zoneId: null, status: t.status });
  });
});

describe('the tow', () => {
  it('runs from the call to the release, each cue once and in order', () => {
    const { sled, from, plan } = typical();
    const r = dispatch(ask(sled, from));
    const phases: string[] = [r.phase];
    const cues = run(r, OPEN, { each: (rec) => { if (phases[phases.length - 1] !== rec.phase) phases.push(rec.phase); } });
    expect(cuesOf(cues)).toEqual(['arrived', 'hitched', 'underway', 'released']);
    expect(phases).toEqual(['approach', 'hitching', 'towing', 'releasing', 'done']);
    expect(r.outcome).toBe('towed');
    expect(r.cancelled).toBeNull();
    expect(r.sled.pos.x).toBeCloseTo(plan.drop.pos.x, 6);
    expect(r.sled.pos.y).toBeCloseTo(plan.drop.pos.y, 6);
    expect(Math.cos(r.sled.heading - plan.drop.heading)).toBeGreaterThan(0.999);
    expect(r.towed).toBeCloseTo(plan.length, 6);
    expect(r.remaining).toBe(0);
    expect(r.status).toBe(`Your snowmobile is on ${plan.drop.trail}`);
    // About when he said he would be.
    expect(r.elapsed).toBeGreaterThan(plan.eta + plan.towSeconds - 2);
    expect(r.elapsed).toBeLessThan(plan.eta + plan.towSeconds + 12);
    // Over is over.
    const after = JSON.stringify(r);
    expect(stepTow(r, { dt: 1, sledPos: sled, sledStuck: true }, OPEN)).toEqual([]);
    expect(cancelTow(r, 'rescue')).toEqual([]);
    expect(JSON.stringify(r)).toBe(after);
  });

  it('keeps Tomas\'s machine and the Lead\'s sled two machines, a strap apart, from hitch to release', () => {
    let tows = 0;
    for (const { sled, from, plan } of plans().filter((_, i) => i % 3 === 0)) {
      const r = dispatch(ask(sled, from));
      const where = `${from} to ${fmt(sled)}`;
      expect(r.tug).not.toBe(r.sled);
      expect(r.tug.pos).not.toBe(r.sled.pos);
      let nearest = Infinity;
      let chordLo = Infinity;
      let chordHi = -Infinity;
      let strapLo = Infinity;
      let strapHi = -Infinity;
      let offLine = 0;
      let sledBefore = 0;
      let slack = 0;
      let wasMoving = false;
      let tugStride = 0;
      let sledStride = 0;
      let tugWas = { ...r.tug.pos };
      let sledWas = { ...r.sled.pos };
      const cues = run(r, OPEN, {
        each: (rec) => {
          const gap = dist(rec.tug.pos, rec.sled.pos);
          tugStride = Math.max(tugStride, dist(rec.tug.pos, tugWas));
          sledStride = Math.max(sledStride, dist(rec.sled.pos, sledWas));
          tugWas = { ...rec.tug.pos };
          sledWas = { ...rec.sled.pos };
          nearest = Math.min(nearest, gap);
          offLine = Math.max(offLine, closestPointOnPolyline(rec.sled.pos, plan.path).distance);
          if (!rec.rope.hitched) {
            if (rec.phase !== 'done') {
              expect(towStrap(rec)).toBeNull();
              sledBefore = Math.max(sledBefore, dist(rec.sled.pos, sled));
            }
            return;
          }
          chordLo = Math.min(chordLo, gap);
          chordHi = Math.max(chordHi, gap);
          // Pulling, the strap is taut: the sled is exactly its length behind, or closing on a corner.
          if (wasMoving && rec.phase === 'towing') slack = Math.max(slack, TOW.spacing - gap);
          wasMoving = rec.moving;
          const strap = towStrap(rec) as { from: Vec; to: Vec };
          expect(dist(strap.from, rec.tug.pos)).toBeCloseTo(TOW.pin, 6);
          expect(dist(strap.to, rec.sled.pos)).toBeCloseTo(TOW.bumper, 6);
          const reach = dist(strap.from, strap.to);
          strapLo = Math.min(strapLo, reach);
          strapHi = Math.max(strapHi, reach);
        },
      });
      expect(cuesOf(cues), where).toEqual(['arrived', 'hitched', 'underway', 'released']);
      tows++;
      // Never on top of one another, even as he rides past it in the road.
      expect(nearest, where).toBeGreaterThan(TOW.pass - 1e-6);
      // Neither machine is ever put somewhere: each gets where it is going a frame's travel at a time.
      expect(tugStride, where).toBeLessThanOrEqual(TOW.roadSpeed / 60 + 1e-6);
      expect(sledStride, where).toBeLessThanOrEqual(TOW.sledSpeed / 60 + 1e-6);
      // Until the strap is on the Lead's sled is not touched.
      expect(sledBefore, where).toBe(0);
      // The strap is never asked to reach past its length, bar the little it gives round a corner in the sled's line.
      expect(chordHi, where).toBeLessThanOrEqual(TOW.spacing + TOW.give);
      expect(chordLo, where).toBeGreaterThanOrEqual(TOW.closest);
      // The pin never reaches the bumper: the two ends of the strap do not cross.
      expect(strapLo, where).toBeGreaterThanOrEqual(TOW.closest - TOW.pin - TOW.bumper);
      expect(strapHi, where).toBeLessThanOrEqual(TOW.spacing + TOW.pin + TOW.bumper);
      // The towed sled is a point on the planned line and nowhere else.
      expect(offLine, where).toBeLessThan(1e-6);
      expect(slack, where).toBeLessThan(TOW.spacing - TOW.closest + 1e-6);
      // Left square on the trail, the strap coming off a taut, straight pull.
      expect(dist(r.tug.pos, r.sled.pos), where).toBeCloseTo(TOW.spacing, 3);
      expect(towStrap(r), where).toBeNull();
    }
    expect(tows).toBeGreaterThanOrEqual(10);
  });

  it('takes the sled from the Lead at the hitch and gives it back at the release, and not otherwise', () => {
    const { sled, from, plan } = typical();
    const world: SnowmobileWorld = { heightAt: sledGroundHeight, snowAt: () => 'packed', solid: sledSolid };
    const machine = newSnowmobile(sled, 0.7);
    seatSnowmobile(machine, world);
    machine.status = 'bogged';
    const r = dispatch(ask(sled, from, { sledPos: { x: machine.x, y: machine.y }, sledHeading: machine.heading, sledStatus: machine.status }));
    const hands: string[] = [r.control];
    const cues = run(r, OPEN, {
      sled: () => ({ pos: { x: machine.x, y: machine.y }, stuck: machine.status === 'bogged' }),
      each: (rec, events) => {
        if (hands[hands.length - 1] !== rec.control) hands.push(rec.control);
        expect(towHoldsControl(rec)).toBe(rec.control === 'tomas');
        expect(rec.rope.hitched).toBe(rec.control === 'tomas');
        expect(rec.control === 'tomas').toBe(rec.phase === 'towing' || rec.phase === 'releasing');
        if (cuesOf(events).includes('hitched')) expect(rec.control).toBe('tomas');
        if (cuesOf(events).includes('released')) expect(rec.control).toBe('lead');
        // While it is his, the mission puts the Lead's machine where the tow says, and nowhere else.
        if (towHoldsControl(rec)) seatSnowmobile(machine, world, rec.sled.pos, rec.sled.heading);
        else if (rec.phase !== 'done') expect({ x: machine.x, y: machine.y }).toEqual(sled);
      },
    });
    expect(cuesOf(cues)).toEqual(['arrived', 'hitched', 'underway', 'released']);
    expect(hands).toEqual(['lead', 'tomas', 'lead']);
    expect(towHoldsControl(r)).toBe(false);
    expect(towHoldsControl(null)).toBe(false);
    expect(towHoldsControl(undefined)).toBe(false);

    // The Lead's own machine, on the trail, and theirs to ride away.
    expect(dist({ x: machine.x, y: machine.y }, plan.drop.pos)).toBeLessThan(1e-6);
    expect(sledAccess({ x: machine.x, y: machine.y }, OPEN.restricted)).toBe('open');
    expect(dist({ x: machine.x, y: machine.y }, r.tug.pos)).toBeCloseTo(TOW.spacing, 3);
    // Seated on the trail by the tow it is on its track again; had it not been, the Lead's own recovery would do it.
    expect(recoverSnowmobile(machine)).toBeNull();
    expect(machine.status).toBe('riding');
    let moved = 0;
    for (let i = 0; i < 180; i++) moved += stepSnowmobile(machine, { throttle: 1, brake: 0, steer: 0 }, world, 1 / 60).moved;
    expect(moved).toBeGreaterThan(20);
    expect(machine.status).toBe('riding');
    // And the tow, being over, has no more say in where it is.
    const tug = { ...r.tug.pos };
    expect(stepTow(r, { dt: 1 / 60, sledPos: { x: machine.x, y: machine.y }, sledStuck: false }, OPEN)).toEqual([]);
    expect(r.tug.pos).toEqual(tug);
    expect(r.sled.pos.x).toBeCloseTo(plan.drop.pos.x, 6);
  });

  it('is the same tow every time, whatever the frame rate', () => {
    const { sled, from } = typical();
    const trace = (dt: RunOptions['dt']): { r: TowRecovery; cues: string[]; marks: string[] } => {
      const r = dispatch(ask(sled, from));
      const marks: string[] = [];
      const cues = run(r, OPEN, { dt, each: (_rec, events) => { for (const event of events) marks.push(`${event.cue} ${event.at.x} ${event.at.y}`); } });
      return { r, cues: cuesOf(cues), marks };
    };
    const a = trace(1 / 60);
    const b = trace(1 / 60);
    expect(JSON.stringify(b.r)).toBe(JSON.stringify(a.r));
    expect(b.marks).toEqual(a.marks);
    const ragged = (frame: number): number => [1 / 144, 1 / 24, 1 / 60, 0.11, 1 / 240, 1 / 30][frame % 6];
    for (const dt of [1 / 30, 1 / 144, 0.2, ragged]) {
      const c = trace(dt);
      expect(c.cues).toEqual(a.cues);
      expect(c.marks).toEqual(a.marks);
      expect(c.r.elapsed).toBeCloseTo(a.r.elapsed, 6);
      expect(c.r.tug).toEqual(a.r.tug);
      expect(c.r.sled).toEqual(a.r.sled);
      expect(c.r.outcome).toBe('towed');
    }
    // A stalled frame is made up only so far.
    const stalled = dispatch(ask(sled, from));
    stepTow(stalled, { dt: 30, sledPos: sled, sledStuck: true }, OPEN);
    expect(stalled.elapsed).toBeCloseTo(TOW.maxFrame, 6);
    expect(stepTow(stalled, { dt: 0, sledPos: sled, sledStuck: true }, OPEN)).toEqual([]);
    expect(stepTow(stalled, { dt: Number.NaN, sledPos: sled, sledStuck: true }, OPEN)).toEqual([]);
    expect(stalled.elapsed).toBeCloseTo(TOW.maxFrame, 6);
  });

  it('stands down if the Lead gets the sled going, moves it, or calls him off before the strap is on', () => {
    const { sled, from } = typical();
    const seconds = (n: number) => (rec: TowRecovery): boolean => rec.elapsed >= n;

    const freed = dispatch(ask(sled, from));
    run(freed, OPEN, { until: seconds(2) });
    expect(cuesOf(stepTow(freed, { dt: 1 / 60, sledPos: sled, sledStuck: false }, OPEN))).toEqual(['stood-down']);
    expect(freed).toMatchObject({ phase: 'done', outcome: 'stood-down', cancelled: 'freed', control: 'lead', rope: { hitched: false }, status: 'Standing down' });
    expect(freed.sled.pos).toEqual(sled);

    const moved = dispatch(ask(sled, from));
    run(moved, OPEN, { until: seconds(2) });
    expect(stepTow(moved, { dt: 1 / 60, sledPos: { x: sled.x + TOW.strayed - 1, y: sled.y }, sledStuck: true }, OPEN)).toEqual([]);
    expect(cuesOf(stepTow(moved, { dt: 1 / 60, sledPos: { x: sled.x + TOW.strayed + 1, y: sled.y }, sledStuck: true }, OPEN))).toEqual(['stood-down']);
    expect(moved).toMatchObject({ outcome: 'stood-down', cancelled: 'freed', control: 'lead' });

    const called = dispatch(ask(sled, from));
    run(called, OPEN, { until: (rec) => rec.phase === 'hitching' && rec.timer < TOW.hitchSeconds / 2 });
    expect(called.phase).toBe('hitching');
    expect(called.control).toBe('lead');
    expect(cuesOf(cancelTow(called, 'lead'))).toEqual(['stood-down']);
    expect(called).toMatchObject({ phase: 'done', outcome: 'stood-down', cancelled: 'lead', control: 'lead', rope: { hitched: false } });
    expect(called.sled.pos).toEqual(sled);
    expect(dist(called.tug.pos, sled)).toBeCloseTo(TOW.spacing, 3);
    expect(cancelTow(called, 'lead')).toEqual([]);
  });

  it('drops the strap for a rescue call and leaves the sled where it was being pulled', () => {
    const { sled, from, plan } = typical();
    const r = dispatch(ask(sled, from));
    const cues = run(r, OPEN, { until: (rec) => rec.phase === 'towing' && rec.towed > plan.length * 0.4 });
    expect(cuesOf(cues)).toEqual(['arrived', 'hitched', 'underway']);
    expect(r.control).toBe('tomas');
    const at = { ...r.sled.pos };
    expect(cuesOf(cancelTow(r, 'rescue'))).toEqual(['aborted']);
    expect(r).toMatchObject({ phase: 'done', outcome: 'aborted', cancelled: 'rescue', control: 'lead', rope: { hitched: false }, status: 'Tow dropped' });
    expect(r.tug.speed).toBe(0);
    expect(r.sled.pos).toEqual(at);
    expect(closestPointOnPolyline(at, plan.path).distance).toBeLessThan(1e-6);
    expect(trouble([at], OPEN, null)).toBeNull();
    expect(towStrap(r)).toBeNull();
    expect(stepTow(r, { dt: 1, sledPos: at, sledStuck: true }, OPEN)).toEqual([]);
  });

  it.each([['Tomas', 70], ['the towed sled', -70]] as [string, number][])('drops the strap rather than pull into debris that comes down ahead of %s', (_who, ahead) => {
    const { sled, from, plan } = typical();
    const field = slide({ x: 0, y: 0 }, 24);
    const r = dispatch(ask(sled, from), field.ground);
    const first = run(r, field.ground, { until: (rec) => rec.phase === 'towing' && rec.towed > 30 });
    expect(cuesOf(first)).toEqual(['arrived', 'hitched', 'underway']);
    // Across the line, clear of both machines for now.
    field.at = pointAlong(plan.line, ahead > 0 ? r.tugAt + ahead : r.tugAt + ahead);
    expect(dist(field.at, r.tug.pos)).toBeGreaterThan(field.radius + TOW.look);
    expect(dist(field.at, r.sled.pos)).toBeGreaterThan(field.radius + TOW.look);
    field.on = true;
    const then = run(r, field.ground);
    expect(cuesOf(then)).toEqual(['aborted']);
    expect(r).toMatchObject({ phase: 'done', outcome: 'aborted', cancelled: 'closure', control: 'lead', rope: { hitched: false } });
    expect(towHoldsControl(r)).toBe(false);
    // Both stopped short of it, the sled still on its line.
    expect(dist(r.tug.pos, field.at)).toBeGreaterThanOrEqual(field.radius);
    expect(dist(r.sled.pos, field.at)).toBeGreaterThanOrEqual(field.radius);
    const stopped = ahead > 0 ? r.tug.pos : r.sled.pos;
    expect(dist(stopped, field.at) - field.radius).toBeLessThanOrEqual(TOW.look + 1);
    expect(closestPointOnPolyline(r.sled.pos, plan.path).distance).toBeLessThan(1e-6);
    expect(r.towed).toBeGreaterThan(30);
    expect(r.towed).toBeLessThan(plan.length);
  });
});

describe('Tomas on his way in', () => {
  it('stops short of ground that shuts across his road, and stands down', () => {
    const { sled, from, plan } = typical();
    const field = slide(pointAlong(plan.approach, plan.offRoadAt * 0.6), 40);
    const r = dispatch(ask(sled, from), field.ground);
    run(r, field.ground, { until: (rec) => rec.along > plan.offRoadAt * 0.2 });
    expect(r.phase).toBe('approach');
    field.on = true;
    const cues = run(r, field.ground);
    expect(cuesOf(cues)).toEqual(['stood-down']);
    expect(r).toMatchObject({ phase: 'done', outcome: 'stood-down', cancelled: 'closure', control: 'lead', rope: { hitched: false } });
    expect(r.tug.speed).toBe(0);
    expect(dist(r.tug.pos, field.at)).toBeGreaterThanOrEqual(field.radius);
    expect(dist(r.tug.pos, field.at) - field.radius).toBeLessThanOrEqual(TOW.look + 1);
    expect(r.along).toBeLessThan(plan.offRoadAt * 0.6);
    expect(r.sled.pos).toEqual(sled);
  });

  it('stands down for a road that is shut under him, or a zone that closes round it', () => {
    const { sled, from, plan } = typical();
    const r = dispatch(ask(sled, from));
    run(r, OPEN, { until: (rec) => rec.along > plan.offRoadAt * 0.3 });
    const on = ROADS.filter((edge) => closestPointOnPolyline(r.tug.pos, edge.points).distance <= RUN_HALF_WIDTH[edge.kind]);
    expect(on.length).toBeGreaterThan(0);
    const shut = ground({ blockedEdges: new Set(ROADS.map((edge) => edge.id)) });
    expect(cuesOf(run(r, shut))).toEqual(['stood-down']);
    expect(r.cancelled).toBe('closure');
  });

  it('stands down for something solid that was not there when he set off', () => {
    const { sled, from, plan } = typical();
    const at = pointAlong(plan.approach, plan.offRoadAt * 0.5);
    let fallen = false;
    const blocked = ground({ solid: (a, b) => (fallen && dist(b, at) < 18 ? { kind: 'tree' } : sledSolid(a, b)) });
    const r = dispatch(ask(sled, from), blocked);
    run(r, blocked, { until: (rec) => rec.along > plan.offRoadAt * 0.2 });
    fallen = true;
    expect(cuesOf(run(r, blocked))).toEqual(['stood-down']);
    expect(r).toMatchObject({ outcome: 'stood-down', cancelled: 'blocked', control: 'lead' });
    expect(dist(r.tug.pos, at)).toBeGreaterThanOrEqual(18);
    expect(dist(r.tug.pos, at)).toBeLessThanOrEqual(18 + TOW.look + 1);
  });

  it('will not make fast if the line out has shut while he was riding in', () => {
    const { sled, from, plan } = typical();
    const field = slide(pointAlong(plan.path, plan.length * 0.5), 20);
    const r = dispatch(ask(sled, from), field.ground);
    run(r, field.ground, { until: (rec) => rec.phase === 'hitching' });
    expect(r.phase).toBe('hitching');
    field.on = true;
    expect(cuesOf(run(r, field.ground))).toEqual(['stood-down']);
    expect(r).toMatchObject({ outcome: 'stood-down', cancelled: 'closure', control: 'lead', rope: { hitched: false } });
    expect(r.sled.pos).toEqual(sled);
  });
});

describe('Tomas afterwards', () => {
  /** Ride the orders `planTomasReturn` gave, the way the mission moves him, and return every place he was. */
  function ride(orders: { path: Vec[]; pathIndex: number }, from: Vec): Vec[] {
    const mover = { pos: { ...from }, facing: { x: 1, y: 0 }, path: orders.path.map((p) => ({ ...p })), pathIndex: orders.pathIndex };
    const track: Vec[] = [{ ...mover.pos }];
    for (let i = 0; i < 60 * 600 && !followPath(mover, TUNING.tomasSpeed, 1 / 60); i++) track.push({ ...mover.pos });
    track.push({ ...mover.pos });
    return track;
  }

  it('rides back to his post up the tow line and over the open roads', () => {
    let back = 0;
    for (const { sled, from } of plans().filter((_, i) => i % 3 === 1)) {
      const r = dispatch(ask(sled, from));
      run(r);
      const home = planTomasReturn(r, OPEN);
      const where = `${fmt(sled)} back to ${from}`;
      expect(home.resumes, where).toBe(true);
      expect(home.notice, where).toBeNull();
      expect(home.tomas, where).toMatchObject({ state: 'traveling', post: from, zoneId: null, pathIndex: 0, timer: 0, status: `Riding back to ${NODE_NAMES[from]}` });
      expect(tomasAfterTow(r, OPEN), where).toEqual(home.tomas);
      const way = [r.tug.pos, ...home.tomas.path];
      expect(trouble(way, OPEN, null, TOW.tight - 1), where).toBeNull();
      // Never through the Lead's sled, standing in the trail where he left it.
      for (const p of every(way)) expect(dist(p, r.sled.pos), where).toBeGreaterThan(TOW.pass);
      for (const p of every(way)) expect(roadGap(p), where).toBeLessThan(TOW.shed + 30);
      const track = ride(home.tomas, r.tug.pos);
      expect(dist(track[track.length - 1], NODES[from]), where).toBeLessThan(1e-6);
      back++;
    }
    expect(back).toBeGreaterThanOrEqual(10);
  });

  it('goes on to where he was riding when he was asked', () => {
    const { sled, from } = typical();
    const r = dispatch(ask(sled, from, { tomasState: 'traveling', tomasPost: 'cache', tomasZone: 'spruce-glades', tomasStatus: 'Riding to Timberline Cache' }));
    expect(r.resume).toEqual({ state: 'traveling', post: 'cache', zoneId: 'spruce-glades', status: 'Riding to Timberline Cache' });
    run(r);
    const home = planTomasReturn(r, OPEN);
    expect(home.resumes).toBe(true);
    expect(home.tomas).toMatchObject({ state: 'traveling', post: 'cache', zoneId: 'spruce-glades' });
    const track = ride(home.tomas, r.tug.pos);
    expect(dist(track[track.length - 1], NODES.cache)).toBeLessThan(1e-6);
  });

  it('pulls back up the line and on to the road from wherever the tow was called off', () => {
    const { sled, from, plan } = typical();
    const stops: [string, (rec: TowRecovery) => boolean][] = [
      ['on the road in', (rec) => rec.along > plan.offRoadAt * 0.5],
      ['coming down the line', (rec) => rec.along > plan.offRoadAt + (plan.approachLength - plan.offRoadAt) * 0.5],
      ['making fast', (rec) => rec.phase === 'hitching'],
      ['part way through the pull', (rec) => rec.phase === 'towing' && rec.towed > plan.length * 0.5],
    ];
    for (const [what, until] of stops) {
      const r = dispatch(ask(sled, from));
      run(r, OPEN, { until });
      cancelTow(r, 'lead');
      const home = planTomasReturn(r, OPEN);
      expect(home.resumes, what).toBe(true);
      const way = [r.tug.pos, ...home.tomas.path];
      expect(trouble(way, OPEN, r.sled.pos, TOW.tight - 1), what).toBeNull();
      for (const p of every(way)) expect(dist(p, r.sled.pos), what).toBeGreaterThan(TOW.pass);
      // Off the road he is on the tow line, and stays on it until he is back on the trail.
      for (const p of every(way)) if (roadGap(p) > TOW.shed + 30) expect(closestPointOnPolyline(p, plan.line).distance, what).toBeLessThan(1e-6);
      const track = ride(home.tomas, r.tug.pos);
      expect(dist(track[track.length - 1], NODES[from]), what).toBeLessThan(1e-6);
    }
  });

  it('holds on the trail and says so when no open road leads back to his post', () => {
    const { sled, from, plan } = typical();
    const r = dispatch(ask(sled, from));
    run(r);
    // Everything shuts but the trail he is on.
    const cut = ground({ blockedEdges: new Set(ROADS.filter((edge) => edge.id !== plan.drop.edgeId).map((edge) => edge.id)) });
    const trailEnds = [edgeOf(plan.drop.edgeId).a, edgeOf(plan.drop.edgeId).b] as NodeId[];
    expect(trailEnds).not.toContain(from);
    const held = planTomasReturn(r, cut);
    expect(held.resumes).toBe(false);
    expect(held.notice).toBe(`No open road back to ${NODE_NAMES[from]}. Holding on ${plan.drop.trail}.`);
    expect(held.tomas).toMatchObject({ state: 'posted', path: [], pathIndex: 0, zoneId: null, status: `Holding on ${plan.drop.trail}` });
    expect(held.tomas.post).toBe(nearestNode(r.tug.pos, 'snowmobile'));
    expect(tomasAfterTow(r, cut)).toEqual(held.tomas);

    // Called off down the line with the roads shut: he still comes up to the trail, and no further.
    const low = dispatch(ask(sled, from));
    run(low, OPEN, { until: (rec) => rec.phase === 'hitching' });
    cancelTow(low, 'closure');
    const up = planTomasReturn(low, cut);
    expect(up.resumes).toBe(false);
    expect(up.tomas).toMatchObject({ state: 'traveling', zoneId: null, status: `Pulling back to ${plan.drop.trail}` });
    const way = [low.tug.pos, ...up.tomas.path];
    expect(trouble(way, cut, sled, TOW.tight - 1)).toBeNull();
    for (const p of every(way)) expect(closestPointOnPolyline(p, plan.path).distance).toBeLessThan(1e-6);
    expect(dist(way[way.length - 1], plan.drop.pos)).toBeLessThan(1e-6);

    // And where even the line has gone under debris, he stays exactly where he is.
    const buried = ground({ debris: (p) => dist(p, pointAlong(plan.line, plan.hitchAt + 60)) < 20 });
    const stay = planTomasReturn(low, buried);
    expect(stay.resumes).toBe(false);
    expect(stay.tomas).toMatchObject({ state: 'posted', path: [] });
    expect(stay.notice).toContain(`No open road back to ${NODE_NAMES[from]}`);
  });

  it('never sends him back by a straight line to a post the roads do not reach', () => {
    // Every case, with the roads shut one at a time: whatever he is told to ride is rideable, or he holds.
    let held = 0;
    let rode = 0;
    for (const { sled, from } of plans().filter((_, i) => i % 6 === 2)) {
      const r = dispatch(ask(sled, from));
      run(r);
      for (const edge of ROADS) {
        const cut = ground({ blockedEdges: new Set([edge.id]) });
        const home = planTomasReturn(r, cut);
        // Holding where he stands he goes nowhere, shut road or not. Anything he is told to ride is open.
        if (home.tomas.path.length > 0) expect(trouble([r.tug.pos, ...home.tomas.path], cut, null, TOW.tight - 1), `${fmt(sled)} with ${edge.id} shut`).toBeNull();
        else expect(home.tomas.state).toBe('posted');
        if (home.resumes) rode++;
        else {
          held++;
          expect(home.notice).toContain('No open road back to');
          expect(home.tomas.zoneId).toBeNull();
        }
      }
    }
    expect(rode).toBeGreaterThan(20);
    expect(held).toBeGreaterThan(0);
  });

  it('is watched a frame ahead on the way home, and holds short of ground that shuts across it', () => {
    const route = findRoute('summit', 'cache', 'snowmobile', new Set());
    if (!route) throw new Error('no road from the summit to the cache');
    const tomas = { pos: { ...NODES.summit }, facing: { x: 0, y: 1 }, path: route.points.map((p) => ({ ...p })), pathIndex: 0, post: 'cache' as const };
    expect(tomasWayShut(tomas, OPEN)).toBeNull();
    // Ground that shuts well down the road is not his concern yet: only the next stretch is looked at.
    const field = slide(pointAlong([tomas.pos, ...tomas.path], 420), 30);
    field.on = true;
    expect(tomasWayShut(tomas, field.ground)).toBeNull();
    let frames = 0;
    let shut = tomasWayShut(tomas, field.ground);
    while (!shut && frames++ < 600) {
      followPath(tomas, TUNING.tomasSpeed, 1 / 60);
      shut = tomasWayShut(tomas, field.ground);
    }
    if (!shut) throw new Error('rode into the debris');
    const gap = dist(tomas.pos, field.at) - field.radius;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThanOrEqual(TOW.returnLook + 1);
    expect(gap).toBeGreaterThan(TOW.returnLook - TUNING.tomasSpeed / 60 - TOW.sample - 1);
    // Far enough that even the longest frame the mission steps would not have carried him in.
    expect(gap).toBeGreaterThan(TUNING.tomasSpeed * TOW.maxFrame);
    expect(shut.resumes).toBe(false);
    expect(shut.notice).toBe('No open road back to Timberline Cache. Holding on Homeward.');
    expect(shut.tomas).toMatchObject({ state: 'posted', path: [], pathIndex: 0, zoneId: null, status: 'Holding on Homeward' });
    expect(shut.tomas.post).toBe(nearestNode(tomas.pos, 'snowmobile'));

    // A road shut under him, a solid thing fallen across it, and nothing left to ride.
    const fresh = { pos: { ...NODES.summit }, path: route.points.map((p) => ({ ...p })), pathIndex: 0, post: 'cache' as const };
    expect(tomasWayShut(fresh, ground({ blockedEdges: new Set(ROADS.map((edge) => edge.id)) }))?.resumes).toBe(false);
    const log = pointAlong([fresh.pos, ...fresh.path], 40);
    expect(tomasWayShut(fresh, ground({ solid: (_a, b) => (dist(b, log) < 10 ? { kind: 'tree' } : null) }))?.resumes).toBe(false);
    expect(tomasWayShut({ ...fresh, pathIndex: fresh.path.length }, field.ground)).toBeNull();
    expect(tomasWayShut({ ...fresh, path: [] }, field.ground)).toBeNull();
  });
});
