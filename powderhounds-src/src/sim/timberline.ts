// Hourglass Timberline: the double black from Hourglass Toe to the Patrol Hut.
//
// The run itself is one edge of the route network in resort.ts, so the painted mountain, both maps, the scenery
// and the posted signs get it from the same place as every other trail. This module adds what only this run
// has: a gate with its own inspection and access state, the part of the corridor that gate closes, who a
// guided group has to be to go down it, and the ways to and from it on an off-duty day.
//
// Its state is its own. No sector's status opens or closes it, and it opens or closes no sector and no gate
// into Hourglass Gully. A scenario that does not operate the run leaves the state null: nothing is posted at
// the gate and nothing is restricted, which is the mountain as it was before the run was cut.

import type { Vec } from './geometry';
import { closestPointOnPolyline, dist } from './geometry';
import type { LandmarkId, RouteEdge } from './resort';
import { EDGES, LANDMARKS, NODES, RUN_HALF_WIDTH, TIMBERLINE_FOOT, TIMBERLINE_GATE } from './resort';
import { stream } from './rng';
import { HOURGLASS_CLOSED_SEED, HOURGLASS_EXPERT_SEED, HOURGLASS_FIVE_SEED, HOURGLASS_LOADED_SEED, HOURGLASS_SEED, HOURGLASS_TEN_SEED } from './scenario';

export const TIMBERLINE_ID = 'hourglass-timberline';

const EDGE = EDGES.find((e) => e.id === TIMBERLINE_ID) as RouteEdge;
const LINE = EDGE.points;
const HALF = RUN_HALF_WIDTH[EDGE.kind];
/** Every other trail's corridor: snow a road or another trail already runs on is never closed by this gate. */
const SHARED = EDGES.filter((e) => e !== EDGE).map((e) => ({ points: e.points, half: RUN_HALF_WIDTH[e.kind] }));

export const TIMBERLINE = {
  id: TIMBERLINE_ID,
  name: EDGE.name,
  rating: 'Double black',
  /** Toe first, Patrol Hut door last. */
  line: LINE,
  length: EDGE.length,
  halfWidth: HALF,
  /** The rope: the first marker below the Toe, clear of the Toe clearing and of the Tower Trail. */
  gate: TIMBERLINE_GATE,
  gateAlong: closestPointOnPolyline(TIMBERLINE_GATE, LINE).along,
  /** Where the run comes out of the timber on to the Cache Road apron above the hut. */
  foot: TIMBERLINE_FOOT,
  footAlong: closestPointOnPolyline(TIMBERLINE_FOOT, LINE).along,
  /** A descent is finished within this of the Patrol Hut. */
  finish: LANDMARKS['patrol-hut'].pos,
  finishRange: 125,
  /** The roster calls a guest above this a strong rider. A guided group goes down only if every guest is one. */
  minAbility: 0.72,
} as const;

/** The run's bounds on the map: nearly every rider on the mountain is nowhere near them. */
const BOX = {
  x0: Math.min(...LINE.map((q) => q.x)),
  x1: Math.max(...LINE.map((q) => q.x)),
  y0: Math.min(...LINE.map((q) => q.y)),
  y1: Math.max(...LINE.map((q) => q.y)),
};

/**
 * On the part of the run the gate controls: inside its corridor, between the gate and the foot, and not on
 * snow another trail shares. The Toe clearing, the Tower Trail and the Cache Road apron are never part of it.
 */
export function onTimberline(p: Vec, margin = 0): boolean {
  const reach = HALF + margin;
  if (p.x < BOX.x0 - reach || p.x > BOX.x1 + reach || p.y < BOX.y0 - reach || p.y > BOX.y1 + reach) return false;
  const hit = closestPointOnPolyline(p, LINE);
  if (hit.distance > HALF + margin || hit.along < TIMBERLINE.gateAlong || hit.along > TIMBERLINE.footAlong) return false;
  return !SHARED.some((other) => closestPointOnPolyline(p, other.points).distance <= other.half);
}

/** Arrived at the bottom: in the Patrol Hut's yard. */
export function atTimberlineFinish(p: Vec): boolean {
  return dist(p, TIMBERLINE.finish) <= TIMBERLINE.finishRange;
}

// ---------------------------------------------------------------------------
// The gate
// ---------------------------------------------------------------------------

/**
 * How the gate is posted. Only `open` lets anybody through, and the other four are different things:
 *
 * - `pending-inspection`: patrol has not looked at the run yet today.
 * - `hold`: it passed, and something that will pass has stopped it for now, such as the weather in the timber.
 * - `needs-recheck`: whatever held it is over, or something has changed on it, and patrol has to look again
 *   before the rope comes down. Lifting a hold never opens the run by itself.
 * - `closed`: patrol looked and it failed. It stays shut until an inspection passes it.
 */
export type TimberlineStatus = 'pending-inspection' | 'open' | 'hold' | 'needs-recheck' | 'closed';

export interface TimberlineState {
  status: TimberlineStatus;
  /** The rope at the gate, for whoever only needs to know that: open when the status is `open` and never otherwise. */
  access: 'open' | 'closed';
  /** Why the gate is not open, in words that follow the status. Empty while it is open. */
  reason: string;
  /** The hold that is on the gate, if one is, whatever else is posted. */
  hold: string | null;
  /** What the last failed inspection found. */
  finding: string;
}

/** The status in a word or two, for a board or a readout. */
export const TIMBERLINE_STATUS_WORDS: Record<TimberlineStatus, string> = {
  'pending-inspection': 'Awaiting inspection',
  open: 'Open',
  hold: 'On hold',
  'needs-recheck': 'Needs recheck',
  closed: 'Closed',
};

const FAILED = 'failed the patrol inspection';

function post(state: TimberlineState, status: TimberlineStatus, reason: string): void {
  state.status = status;
  state.access = status === 'open' ? 'open' : 'closed';
  state.reason = status === 'open' ? '' : reason;
}

/** The gate at the start of a day the run is operated: roped, and waiting for patrol. */
export function timberlineStart(): TimberlineState {
  const state: TimberlineState = { status: 'open', access: 'open', reason: '', hold: null, finding: '' };
  post(state, 'pending-inspection', 'patrol has not inspected it yet today');
  return state;
}

/**
 * Record patrol's look at the run: the day's first inspection, or a recheck. A pass opens it, or puts it on the
 * hold that is still on; a fail closes it, whatever else is true.
 */
export function recordTimberlineInspection(state: TimberlineState, passed: boolean, finding = ''): void {
  state.finding = passed ? '' : finding || FAILED;
  if (!passed) post(state, 'closed', state.finding);
  else if (state.hold !== null) post(state, 'hold', state.hold);
  else post(state, 'open', '');
}

/**
 * Put a hold on the gate, or with null lift it. A hold stops an open run. Lifting one does not open it: the run
 * then needs a recheck. A run that is closed or not yet inspected stays as it is posted either way.
 */
export function holdTimberline(state: TimberlineState, why: string | null): void {
  const was = state.hold;
  state.hold = why;
  if (why !== null) {
    if (state.status === 'open' || state.status === 'hold' || state.status === 'needs-recheck') post(state, 'hold', why);
  } else if (state.status === 'hold') post(state, 'needs-recheck', `patrol rechecks it now the hold is off${was ? ` (${was})` : ''}`);
}

/** Something has changed on a run that was open or held: it is shut until patrol has looked again. */
export function requireTimberlineRecheck(state: TimberlineState, why: string): void {
  if (state.status === 'open' || state.status === 'hold' || state.status === 'needs-recheck') post(state, 'needs-recheck', why);
}

/** Whether a scenario that operates the run has its gate shut. Null means the run is not operated: nothing is shut. */
export function timberlineShut(state: TimberlineState | null | undefined): boolean {
  return !!state && state.status !== 'open';
}

/** What is posted, in a few words: "Hourglass Timberline needs recheck: ...". Empty while the gate is open. */
export function timberlineNotice(state: TimberlineState): string {
  if (state.status === 'open') return '';
  const words = state.status === 'pending-inspection' ? 'closed' : state.status === 'hold' ? 'on hold' : state.status === 'needs-recheck' ? 'needs recheck' : 'closed';
  return `${TIMBERLINE.name} ${words}: ${state.reason}`;
}

/** One line for a conditions board. */
export function timberlineLine(state: TimberlineState): string {
  if (state.status === 'open') return `${TIMBERLINE.name}: Open. ${TIMBERLINE.rating}, strong riders only.`;
  return `${TIMBERLINE.name}: ${TIMBERLINE_STATUS_WORDS[state.status]}. ${state.reason[0].toUpperCase()}${state.reason.slice(1)}.`;
}

/**
 * What a guided tour's seed says about the gate this morning. Authored for the named mornings and drawn for the
 * rest, from a stream of its own: it does not read how the gully's gates are posted and does not move them. It is
 * a fictional game condition, not a forecast.
 */
export function timberlineConditions(seed: string): TimberlineState {
  const key = seed.trim().toUpperCase();
  const state = timberlineStart();
  const authored = [HOURGLASS_SEED, HOURGLASS_FIVE_SEED, HOURGLASS_TEN_SEED, HOURGLASS_LOADED_SEED, HOURGLASS_CLOSED_SEED, HOURGLASS_EXPERT_SEED];
  const roll = authored.includes(key) ? 0 : stream(key, 'timberline').next();
  if (roll < 0.7) recordTimberlineInspection(state, true);
  else if (roll < 0.8) {
    recordTimberlineInspection(state, true);
    holdTimberline(state, 'patrol is clearing a fallen spruce off the line');
  } else if (roll < 0.9) {
    recordTimberlineInspection(state, true);
    requireTimberlineRecheck(state, 'patrol rechecks it after the overnight snow');
  } else recordTimberlineInspection(state, false, 'patrol found open tree wells on the lower pitches');
  return state;
}

// ---------------------------------------------------------------------------
// Who goes down it
// ---------------------------------------------------------------------------

/** Why a guided group is not taken down the run, or null when every one of them is a strong rider. */
export function timberlineGroupIssue(guests: readonly { name: string; ability: number }[]): string | null {
  const short = guests.filter((g) => g.ability <= TIMBERLINE.minAbility);
  if (short.length === 0) return null;
  if (short.length === 1) return `${short[0].name} is not a strong enough rider for a double black`;
  return `${short.length} of the group are not strong enough riders for a double black`;
}

// ---------------------------------------------------------------------------
// To it and from it
// ---------------------------------------------------------------------------

export interface TimberlineStop {
  pos: Vec;
  label: string;
  landmarkId: LandmarkId | null;
}

/**
 * The places the way to the gate is given by, on the way down from Summit Station: each is a landmark with a
 * signpost or a gate sign, and each is below the one before. North Bowl leads to the first when it is open.
 */
export const TIMBERLINE_CONNECTORS: readonly TimberlineStop[] = [
  { pos: LANDMARKS['bowl-gate'].pos, label: 'Bowl Gate · on to Bowl Bench', landmarkId: 'bowl-gate' },
  { pos: LANDMARKS['bowl-bench'].pos, label: 'Bowl Bench · take Toe Trail', landmarkId: 'bowl-bench' },
  { pos: LANDMARKS['hourglass-toe'].pos, label: 'Hourglass Toe · the gate is below', landmarkId: 'hourglass-toe' },
  { pos: TIMBERLINE.gate, label: `${TIMBERLINE.name} · gate`, landmarkId: null },
];

/**
 * A way from Summit Station to the gate that needs no sector open: down the spur the chair climbs, round the
 * foot of North Bowl outside its rope to Bowl Gate, along the High Traverse to Bowl Bench and down Toe Trail.
 * Every point is below the one before it.
 */
export const TIMBERLINE_APPROACH: readonly Vec[] = [
  NODES.summit,
  { x: 1700, y: 1000 },
  { x: 1690, y: 1200 },
  { x: 1600, y: 1480 },
  { x: 1440, y: 1600 },
  NODES['bowl-gate'],
  NODES['bowl-bench'],
  { x: 905, y: 2080 },
  { x: 770, y: 2232 },
  NODES['hourglass-toe'],
  TIMBERLINE.gate,
];

/** From the Patrol Hut along Base Flats to Base Lodge: how a rider gets back to the chair. */
export const TIMBERLINE_RETURN: readonly Vec[] = [NODES.hut, { x: 1290, y: 4352 }, NODES.plaza];
