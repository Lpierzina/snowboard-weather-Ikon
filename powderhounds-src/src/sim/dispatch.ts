// The scripted incident: a guest who ducked the west rope line is caught by a
// natural slide in Hourglass Gully. It is never caused by the player's control
// work. Dispatch gets a last-known point and a search area, never a position.

import type { Vec } from './geometry';
import { add, dist, normalize, pointInPolygon, polygonCentroid, rotate, scale, sub } from './geometry';
import { LANDMARKS, NODES, ZONES } from './resort';
import { stream } from './rng';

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

/** Everything about the burial that the views must never see. */
export interface IncidentTruth {
  buried: Vec;
  /** Where the scent pools on the surface. Moxie works toward this, not the guest. */
  scent: Vec;
  /** Where Moxie settles and digs. Always offset from the guest. */
  alertPoint: Vec;
  clues: SurfaceClue[];
  guestName: string;
}

export interface IncidentPlan {
  truth: IncidentTruth;
  lastKnown: Vec;
  searchCenter: Vec;
  searchRadius: number;
}

const GUEST_NAMES = ['Dana Okafor', 'Jules Maret', 'Sam Lindqvist', 'Rowan Achterberg', 'Priya Venn'];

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

  // The search area is keyed separately so a morning photo only tightens it.
  const areaRng = stream(seed, 'search-area');
  const radius = intel ? SEARCH_RADIUS_INTEL : SEARCH_RADIUS_BLIND;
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

  return {
    truth: { buried, scent, alertPoint, clues, guestName: stream(seed, 'guest').pick(GUEST_NAMES) },
    lastKnown,
    searchCenter,
    searchRadius: radius,
  };
}

export function dispatchCall(intel: boolean, radius: number): string {
  const area = intel
    ? `Your morning photo of the gully is on file, so the first search area is ${radius} m across the lower waist.`
    : `No recent look at that gully, so the first search area is wide: ${radius} m around the waist.`;
  return `Witness at the west rope line: their partner ducked into Hourglass and a natural slide took them. Last seen dropping through the waist. ${area}`;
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
