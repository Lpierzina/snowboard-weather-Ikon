// The scripted incident: guests who ducked the west rope line are caught by a
// natural slide in Hourglass Gully. It is never caused by the player's control
// work. Dispatch gets a head count, a last-known point and a search area, never
// a position.
//
// Most calls are for one person. A seeded draw makes some of them two or three,
// each buried in their own pocket of the debris. That draw and everything it
// adds use their own random streams, so a seed's terrain, weather, landmarks
// and first burial are the same whether or not anyone else was caught.

import type { Vec } from './geometry';
import { add, dist, distanceToPolygonEdge, lerp, normalize, pointInPolygon, polygonBounds, polygonCentroid, rotate, scale, sub } from './geometry';
import { LANDMARKS, NODES, ZONES, walkable } from './resort';
import type { Rng } from './rng';
import { stream } from './rng';
import { ALTERNATE_SEED, DEFAULT_SEED } from './scenario';
import { metresText } from './units';

/** Search radius with and without a morning terrain photo of the gully. */
export const SEARCH_RADIUS_BLIND = 300;
export const SEARCH_RADIUS_INTEL = 210;

export interface SurfaceClue {
  id: number;
  kind: 'ski pole' | 'glove' | 'goggles';
  pos: Vec;
  /** Unit vector: roughly where the debris carried things from here. */
  flow: Vec;
}

/** One buried person. Nothing in here may reach a view. */
export interface BuriedTruth {
  id: number;
  name: string;
  buried: Vec;
  /** Where the scent pools on the surface. Moxie works toward this, not the person. */
  scent: Vec;
  /** Where Moxie settles and digs. Always offset from the person. */
  alertPoint: Vec;
}

/** Everything about the burial that the views must never see. */
export interface IncidentTruth {
  people: BuriedTruth[];
  clues: SurfaceClue[];
}

export interface IncidentPlan {
  truth: IncidentTruth;
  lastKnown: Vec;
  searchCenter: Vec;
  searchRadius: number;
}

export type EncounterCount = 1 | 2 | 3;

export const ENCOUNTER = {
  /** Chance of one, two and three people on a new mission. */
  odds: [0.75, 0.22, 0.03],
  /**
   * Nearest two people may lie. More than two alert areas across, so no two share an
   * interaction radius and a find always means following a new search line to the next.
   */
  minSeparation: 190,
  /** Everyone fits in a circle this size, so the party stays one incident inside the first search area. */
  maxSpread: 150,
  /** Nobody is buried this close to the edge of the debris. */
  edgeMargin: 28,
  /** Nothing dispatch or the drone can put on the map sits this close to a buried person. */
  publicStandoff: 60,
} as const;

/** The two documented seeds are authored missions: one person, always. */
const AUTHORED_COUNTS: Readonly<Record<string, EncounterCount>> = { [DEFAULT_SEED]: 1, [ALTERNATE_SEED]: 1 };

/** How many people the slide caught on this seed. */
export function encounterCount(seed: string): EncounterCount {
  const authored = AUTHORED_COUNTS[seed];
  if (authored) return authored;
  const roll = stream(seed, 'encounter').next();
  if (roll < ENCOUNTER.odds[0]) return 1;
  return roll < ENCOUNTER.odds[0] + ENCOUNTER.odds[1] ? 2 : 3;
}

export const GUEST_NAMES = ['Dana Okafor', 'Jules Maret', 'Sam Lindqvist', 'Rowan Achterberg', 'Priya Venn'];

// --- Reachability -----------------------------------------------------------
// The same rule the patroller moves by: anywhere `walkable`, starting from the
// two ways onto the debris. A burial behind the Hourglass Wall, or anywhere a
// person on foot cannot stand, is never used.

const CELL = 16;
const REACH = { minX: 80, maxX: 1040, minY: 980, maxY: 2420 } as const;
const COLUMNS = Math.ceil((REACH.maxX - REACH.minX) / CELL);
let reached: Set<number> | null = null;

function cellOf(p: Vec): number | null {
  if (p.x < REACH.minX || p.x >= REACH.maxX || p.y < REACH.minY || p.y >= REACH.maxY) return null;
  return Math.floor((p.y - REACH.minY) / CELL) * COLUMNS + Math.floor((p.x - REACH.minX) / CELL);
}

function cellCentre(cell: number): Vec {
  return { x: REACH.minX + ((cell % COLUMNS) + 0.5) * CELL, y: REACH.minY + (Math.floor(cell / COLUMNS) + 0.5) * CELL };
}

/** Whether a patroller on foot can walk here from Rope Gate or Hourglass Toe. */
export function reachableOnFoot(p: Vec): boolean {
  if (!reached) {
    reached = new Set<number>();
    const queue: number[] = [];
    for (const entry of [NODES['rope-gate'], NODES['hourglass-toe']]) {
      const cell = cellOf(entry);
      if (cell !== null && !reached.has(cell)) {
        reached.add(cell);
        queue.push(cell);
      }
    }
    while (queue.length > 0) {
      const centre = cellCentre(queue.pop() as number);
      for (const [dx, dy] of [
        [CELL, 0],
        [-CELL, 0],
        [0, CELL],
        [0, -CELL],
      ]) {
        const next = { x: centre.x + dx, y: centre.y + dy };
        const cell = cellOf(next);
        if (cell === null || reached.has(cell) || !walkable(next)) continue;
        reached.add(cell);
        queue.push(cell);
      }
    }
  }
  const cell = cellOf(p);
  return cell !== null && reached.has(cell) && walkable(p);
}

/** Smallest circle around one, two or three points. */
export function enclosingCircle(points: readonly Vec[]): { center: Vec; radius: number } {
  if (points.length === 1) return { center: { ...points[0] }, radius: 0 };
  let best: { center: Vec; radius: number } | null = null;
  const holds = (c: { center: Vec; radius: number }): boolean => points.every((p) => dist(p, c.center) <= c.radius + 1e-6);
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const c = { center: lerp(points[i], points[j], 0.5), radius: dist(points[i], points[j]) / 2 };
      if (holds(c) && (!best || c.radius < best.radius)) best = c;
    }
  }
  if (best) return best;
  const [a, b, c] = points;
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const center = { x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d, y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d };
  return { center, radius: dist(center, a) };
}

/**
 * Whether a person can be buried at `spot` given who is already placed: a reachable
 * pocket of the debris, clear of everyone else's interaction radius, still part of
 * the same incident, and away from anything dispatch will put on the map.
 */
export function validBurial(spot: Vec, others: readonly Vec[], publicPoints: readonly Vec[]): boolean {
  const debris = ZONES.hourglass.debrisPolygon;
  if (!pointInPolygon(spot, debris) || distanceToPolygonEdge(spot, debris) < ENCOUNTER.edgeMargin) return false;
  if (!reachableOnFoot(spot)) return false;
  if (others.some((o) => dist(o, spot) < ENCOUNTER.minSeparation)) return false;
  if (publicPoints.some((p) => dist(p, spot) < ENCOUNTER.publicStandoff)) return false;
  return enclosingCircle([...others, spot]).radius <= ENCOUNTER.maxSpread;
}

export function planIncident(seed: string, intel: boolean): IncidentPlan {
  const debris = ZONES.hourglass.debrisPolygon;
  const rng = stream(seed, 'incident');

  let buried: Vec = { x: 430, y: 1560 };
  for (let i = 0; i < 40; i++) {
    const candidate = { x: rng.range(330, 520), y: rng.range(1420, 1720) };
    if (pointInPolygon(candidate, debris)) {
      buried = candidate;
      break;
    }
  }

  const scent = { x: buried.x + rng.range(-15, 15), y: buried.y + rng.range(15, 35) };

  let alertPoint: Vec = { x: buried.x + 44, y: buried.y + 18 };
  for (let i = 0; i < 40; i++) {
    const candidate = add(buried, rotate({ x: rng.range(38, 56), y: 0 }, rng.range(0, Math.PI * 2)));
    if (pointInPolygon(candidate, debris)) {
      alertPoint = candidate;
      break;
    }
  }

  const lastKnown = { x: 410 + rng.range(-20, 20), y: 1130 + rng.range(-10, 10) };

  const clueRng = stream(seed, 'clues');
  const kinds: SurfaceClue['kind'][] = ['ski pole', 'glove', 'goggles'];
  const clues: SurfaceClue[] = [0.34, 0.7].map((fraction, index) => {
    const along = add(lastKnown, scale(sub(buried, lastKnown), fraction));
    const side = clueRng.chance(0.5) ? 1 : -1;
    const lateral = rotate(normalize(sub(buried, lastKnown)), Math.PI / 2);
    let pos = add(along, scale(lateral, side * clueRng.range(34, 62)));
    if (!pointInPolygon(pos, debris)) pos = along;
    const flow = rotate(normalize(sub(buried, pos)), clueRng.range(-0.2, 0.2));
    return { id: index + 1, kind: kinds[(index + clueRng.int(0, 2)) % kinds.length], pos, flow };
  });

  const people: BuriedTruth[] = [{ id: 0, name: stream(seed, 'guest').pick(GUEST_NAMES), buried, scent, alertPoint }];
  const radius = intel ? SEARCH_RADIUS_INTEL : SEARCH_RADIUS_BLIND;
  const count = encounterCount(seed);

  if (count === 1) {
    // The search area is keyed separately so a morning photo only tightens it.
    const areaRng = stream(seed, 'search-area');
    // Off-centre on purpose: the circle holds the guest without pointing at them.
    const centroid = polygonCentroid(debris);
    let searchCenter = add(buried, scale(normalize(sub(centroid, buried)), radius * 0.3));
    for (let i = 0; i < 30; i++) {
      const candidate = add(buried, rotate({ x: radius * areaRng.range(0.25, 0.55), y: 0 }, areaRng.range(0, Math.PI * 2)));
      if (pointInPolygon(candidate, debris)) {
        searchCenter = candidate;
        break;
      }
    }
    return { truth: { people, clues }, lastKnown, searchCenter, searchRadius: radius };
  }

  addCompanions(seed, count, people, clues, lastKnown);
  return { truth: { people, clues }, lastKnown, searchCenter: partySearchCenter(seed, people, radius), searchRadius: radius };
}

/**
 * Bury the rest of the party, each in a pocket of their own, and leave one surface clue toward each.
 * Two people can be placed so that no pocket is left for a third, so the party is drawn as a whole
 * and redrawn from the same stream until everyone has somewhere valid to be.
 */
function addCompanions(seed: string, count: number, people: BuriedTruth[], clues: SurfaceClue[], lastKnown: Vec): void {
  const rng = stream(seed, 'encounter-people');
  const clueRng = stream(seed, 'encounter-clues');
  let party: BuriedTruth[] = [];
  let partyClues: SurfaceClue[] = [];
  for (let round = 0; round < 40; round++) {
    const drawn = drawCompanions(rng, clueRng, count, people[0], clues, lastKnown);
    if (drawn.people.length >= party.length) {
      party = drawn.people;
      partyClues = drawn.clues;
    }
    if (party.length === count - 1) break;
  }
  people.push(...party);
  clues.push(...partyClues);
}

function drawCompanions(rng: Rng, clueRng: Rng, count: number, first: BuriedTruth, firstClues: readonly SurfaceClue[], lastKnown: Vec): { people: BuriedTruth[]; clues: SurfaceClue[] } {
  const debris = ZONES.hourglass.debrisPolygon;
  const bounds = polygonBounds(debris);
  const centroid = polygonCentroid(debris);
  const names = GUEST_NAMES.filter((n) => n !== first.name);
  const kinds: SurfaceClue['kind'][] = ['goggles', 'ski pole', 'glove'];
  const people: BuriedTruth[] = [];
  const clues: SurfaceClue[] = [];

  while (people.length < count - 1) {
    const placed = [first.buried, ...people.map((p) => p.buried)];
    const publicPoints = [lastKnown, ...firstClues.map((c) => c.pos), ...clues.map((c) => c.pos)];
    let spot: Vec | null = null;
    for (let i = 0; i < 300 && !spot; i++) {
      const candidate = { x: rng.range(bounds.minX, bounds.maxX), y: rng.range(bounds.minY, bounds.maxY) };
      if (validBurial(candidate, placed, publicPoints)) spot = candidate;
    }
    if (!spot) break;

    const inward = normalize(sub(centroid, spot));
    let scent = { x: spot.x + rng.range(-15, 15), y: spot.y + rng.range(15, 35) };
    if (!pointInPolygon(scent, debris)) scent = add(spot, scale(inward, 22));

    let alertPoint: Vec | null = null;
    for (let i = 0; i < 60 && !alertPoint; i++) {
      const candidate = add(spot, rotate({ x: rng.range(38, 56), y: 0 }, rng.range(0, Math.PI * 2)));
      if (pointInPolygon(candidate, debris) && reachableOnFoot(candidate)) alertPoint = candidate;
    }
    alertPoint ??= add(spot, scale(inward, 46));

    const id = people.length + 1;
    people.push({ id, name: names.splice(rng.int(0, names.length - 1), 1)[0], buried: spot, scent, alertPoint });

    // Something of theirs on the surface, short of where they stopped and never on top of anyone.
    const along = lerp(lastKnown, spot, 0.62);
    const lateral = rotate(normalize(sub(spot, lastKnown)), Math.PI / 2);
    const everyone = [first.buried, ...people.map((p) => p.buried)];
    const clear = (p: Vec): boolean => pointInPolygon(p, debris) && everyone.every((b) => dist(b, p) >= ENCOUNTER.publicStandoff);
    let pos: Vec | null = null;
    for (let i = 0; i < 24 && !pos; i++) {
      const candidate = add(along, scale(lateral, (clueRng.chance(0.5) ? 1 : -1) * clueRng.range(34, 62)));
      if (clear(candidate)) pos = candidate;
    }
    for (let back = 0.5; back > 0.05 && !pos; back -= 0.08) {
      const candidate = lerp(lastKnown, spot, back);
      if (clear(candidate)) pos = candidate;
    }
    if (!pos) continue;
    const flow = rotate(normalize(sub(spot, pos)), clueRng.range(-0.2, 0.2));
    clues.push({ id: firstClues.length + clues.length + 1, kind: kinds[(id + clueRng.int(0, 2)) % kinds.length], pos, flow });
  }
  return { people, clues };
}

/** A first search area that holds the whole party without being centred on any of them. */
function partySearchCenter(seed: string, people: readonly BuriedTruth[], radius: number): Vec {
  const debris = ZONES.hourglass.debrisPolygon;
  const spots = people.map((p) => p.buried);
  const around = enclosingCircle(spots);
  const slack = Math.max(0, radius - around.radius - 25);
  const areaRng = stream(seed, 'encounter-area');
  for (let i = 0; i < 30; i++) {
    const candidate = add(around.center, rotate({ x: slack * areaRng.range(0.35, 1), y: 0 }, areaRng.range(0, Math.PI * 2)));
    if (!pointInPolygon(candidate, debris)) continue;
    if (spots.every((s) => dist(s, candidate) >= 45 && dist(s, candidate) <= radius - 20)) return candidate;
  }
  return around.center;
}

const PARTY = ['', 'their partner', 'two riders', 'a party of three'];

export function dispatchCall(intel: boolean, radius: number, count: number = 1): string {
  const area = intel
    ? `Your morning photo of the gully is on file, so the first search area is ${metresText(radius)} across the lower waist.`
    : `No recent look at that gully, so the first search area is wide: ${metresText(radius)} around the waist.`;
  if (count <= 1) return `Witness at the west rope line: their partner ducked into Hourglass and a natural slide took them. Last seen dropping through the waist. ${area}`;
  const took = count === 2 ? 'took them both. Two people are missing' : 'took all three. Three people are missing';
  return `Witness at the west rope line: ${PARTY[Math.min(count, 3)]} ducked into Hourglass and a natural slide ${took}. Last seen dropping through the waist. ${area}`;
}

export type DebrisEntry = 'rope-gate' | 'toe' | 'other';

/** Which way into the gully a responder used, judged from where they crossed onto the debris. */
export function classifyEntry(pos: Vec): DebrisEntry {
  const toGate = dist(pos, NODES['rope-gate']);
  const toToe = dist(pos, NODES['hourglass-toe']);
  if (toGate < 240 && toGate <= toToe) return 'rope-gate';
  if (toToe < 320) return 'toe';
  return 'other';
}

export function entryName(entry: DebrisEntry): string {
  if (entry === 'rope-gate') return `${LANDMARKS['rope-gate'].name} via Bowl Traverse`;
  if (entry === 'toe') return `${LANDMARKS['hourglass-toe'].name} via Toe Trail`;
  return 'off-route, around the walls';
}
