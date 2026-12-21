// The Wild Mountain's two kinds of drop: small rock steps a rider can air off and land, and big cliffs nobody
// survives. Both are pure geometry in the mountain's own coordinates. The relief in wild-mountain.ts cuts them into
// the ground, so every view draws what the rules measure: the same lip, the same face, the same run-out.
//
// A lethal cliff is never on a route's line. Every one stands off the authorised lines by more than the line's own
// corridor, the ends of each roll out into rideable ground, and the test checks both. Getting to one means leaving
// the route and riding at it.
//
// Pure numbers: imports only geometry, so the relief can use it without a cycle.
//
// Titan Mountain (titan-mountain.ts) has cliffs and bands of its own, in its own coordinates, made of the same
// pieces. The relief and the rock take the list they are for; what a rider meets (`lethalCliffAt`, `wentOver`,
// `cliffMargin`, `crossedHuck`, `huckMargin`) answers for whichever mountain the terrain queries are on, so the
// rules that ride the Wild Mountain ride Titan's cliffs without knowing which they are on.

import type { Vec } from './geometry';
import { closestPointOnPolyline, pointAlong, polylineLength, smoothstep } from './geometry';
import type { NaturalFeature } from './natural-features';
import { activeTerrain } from './region';
import { TITAN_CLIFFS } from './titan-hazards';

export interface LethalCliff {
  id: string;
  name: string;
  /** The lip, as a line. */
  edge: readonly Vec[];
  /** Unit vector from the lip out over the void. */
  toward: Vec;
  /** How far the ground falls, in height units, and over how much ground the face runs. */
  height: number;
  depth: number;
  /** How far beyond the face the ground below comes back to the mountain's own slope. */
  runout: number;
  /** The share of the lip, at each end, that rolls out instead of dropping: the way round. */
  taper: number;
  /** Where it is, in the guide's words. */
  where: string;
}

const line = (...pts: [number, number][]): Vec[] => pts.map(([x, y]) => ({ x, y }));

/** The Fang Band's own line: kept in step with wild-mountain.ts, which cuts the rock along it. */
export const BAND_Y = (x: number): number => 1380 + 40 * Math.sin(x / 170);
function bandEdge(x0: number, x1: number): Vec[] {
  const out: Vec[] = [];
  const n = Math.max(2, Math.ceil(Math.abs(x1 - x0) / 30));
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    out.push({ x, y: BAND_Y(x) - 22 });
  }
  return out;
}

/**
 * The big cliffs. Heights are the mountain's own units, as the relief is: 126 to 174, a wall several times the
 * resort's tallest building stood on its end and twenty or thirty times anything anyone lands.
 */
export const LETHAL_CLIFFS: readonly LethalCliff[] = [
  {
    id: 'fang-band-east', name: 'Fang Band cliffs', where: 'east of the couloir entrance',
    edge: bandEdge(2285, 2630), toward: { x: 0, y: 1 }, height: 138, depth: 66, runout: 520, taper: 0.12,
  },
  {
    id: 'bowl-sidewall', name: 'Glacier Bowl sidewall', where: 'the bowl’s west wall',
    edge: line([430, 1760], [400, 2200], [380, 2620], [400, 2980]), toward: { x: -1, y: 0 }, height: 156, depth: 72, runout: 600, taper: 0.1,
  },
  {
    id: 'spine-east-face', name: 'Eagle Spine east face', where: 'the spine’s east flank',
    edge: line([2980, 1700], [3010, 2300], [3070, 2900], [3080, 3500], [3060, 4100]), toward: { x: 1, y: 0 }, height: 174, depth: 78, runout: 600, taper: 0.08,
  },
  {
    id: 'ghost-dropoff', name: 'Ghost Drop-off', where: 'beyond the glades to the east',
    edge: line([4120, 4200], [4140, 4750], [4110, 5300]), toward: { x: 1, y: 0 }, height: 132, depth: 60, runout: 480, taper: 0.12,
  },
  {
    id: 'confluence-gorge', name: 'Confluence Gorge', where: 'the creek gorge west of the lower meadows',
    edge: line([1760, 6500], [1720, 7000], [1700, 7500]), toward: { x: -1, y: 0 }, height: 126, depth: 60, runout: 480, taper: 0.12,
  },
];

interface EdgeShape { length: number; box: { minX: number; maxX: number; minY: number; maxY: number } }
const shapes = new WeakMap<object, EdgeShape>();

/** An edge's length and the box round it that anything it does is inside: worked out once for each cliff or band. */
function shapeOf(edge: readonly Vec[], pad: number, key: object): EdgeShape {
  let shape = shapes.get(key);
  if (!shape) {
    const xs = edge.map((p) => p.x);
    const ys = edge.map((p) => p.y);
    shape = { length: polylineLength(edge), box: { minX: Math.min(...xs) - pad, maxX: Math.max(...xs) + pad, minY: Math.min(...ys) - pad, maxY: Math.max(...ys) + pad } };
    shapes.set(key, shape);
  }
  return shape;
}

/** The lethal cliffs of the mountain the terrain queries are on: Titan's there, the Wild Mountain's anywhere else. */
export function cliffsHere(): readonly LethalCliff[] {
  return activeTerrain()?.id === 'titan' ? TITAN_CLIFFS : LETHAL_CLIFFS;
}

export interface CliffReading {
  cliff: LethalCliff;
  /** Beyond the lip, along `toward`: negative on the safe side, positive over the void. */
  beyond: number;
  /** 0 at the ends of the lip, 1 where the cliff is full height. */
  full: number;
}

/** Where a point stands against one cliff: before or beyond its lip, and how much of the cliff is there. */
export function readCliff(c: LethalCliff, p: Vec): CliffReading | null {
  const { box: b, length } = shapeOf(c.edge, c.depth + c.runout + 80, c);
  if (p.x < b.minX || p.x > b.maxX || p.y < b.minY || p.y > b.maxY) return null;
  const hit = closestPointOnPolyline(p, c.edge);
  const t = length > 0 ? hit.along / length : 0;
  // Past either end of the lip the cliff is not there at all.
  const dx = p.x - hit.point.x;
  const dy = p.y - hit.point.y;
  const beyond = dx * c.toward.x + dy * c.toward.y;
  const sideways = Math.abs(dx * c.toward.y - dy * c.toward.x);
  if (sideways > 6 && (t <= 0.001 || t >= 0.999)) return null;
  const full = smoothstep(0, c.taper, t) * smoothstep(0, c.taper, 1 - t);
  return { cliff: c, beyond, full };
}

/** How far the ground is lowered at a point by the cliffs: the face, then the run-out back to the slope. */
export function cliffRelief(x: number, y: number, cliffs: readonly LethalCliff[] = LETHAL_CLIFFS): number {
  const p = { x, y };
  let cut = 0;
  for (const c of cliffs) {
    const r = readCliff(c, p);
    if (!r || r.beyond <= 0 || r.full <= 0) continue;
    cut += c.height * r.full * smoothstep(0, c.depth, r.beyond) * (1 - smoothstep(c.depth, c.depth + c.runout, r.beyond));
  }
  return cut;
}

/** Bare rock on the cliff faces, 0..1. */
export function cliffRock(x: number, y: number, cliffs: readonly LethalCliff[] = LETHAL_CLIFFS): number {
  const p = { x, y };
  let rock = 0;
  for (const c of cliffs) {
    const r = readCliff(c, p);
    if (!r || r.full <= 0.05) continue;
    if (r.beyond > -6 && r.beyond < c.depth + 8) rock = Math.max(rock, r.full * (1 - smoothstep(c.depth - 6, c.depth + 8, r.beyond)));
  }
  return rock;
}

/** Over the void of a lethal cliff: beyond the lip where the cliff is a cliff. Anyone on skis or a board here falls. */
export function lethalCliffAt(p: Vec): LethalCliff | null {
  for (const c of cliffsHere()) {
    const r = readCliff(c, p);
    // Only the face itself: anyone there went over the lip. The ground at the foot of the face and on the run-out
    // below is ordinary snow, reached from below or round the ends without any fall.
    if (r && r.full >= 0.5 && r.beyond > 0 && r.beyond < c.depth) return c;
  }
  return null;
}

/** How far from a lethal lip the Lead is warned: 70 units in clear air, out to 130 in the thickest cloud. */
export function cliffWarnBand(visibility: number): number {
  return 70 + 60 * (1 - Math.max(0, Math.min(1, visibility)));
}

/**
 * The cliff whose lip a move from `from` to `to` went over, on the snow or in the air: from the top side of the lip
 * to past it, where the cliff stands full height. Airing off the lip is going over it too. Coming to the foot of a
 * face from below crosses no lip.
 */
export function wentOver(from: Vec, to: Vec): LethalCliff | null {
  for (const c of cliffsHere()) {
    const a = readCliff(c, from);
    const b = readCliff(c, to);
    if (a && b && a.beyond <= 0 && b.beyond > 0 && b.beyond < c.depth && Math.min(a.full, b.full) >= 0.5) return c;
  }
  return null;
}

/**
 * How near the lip of a lethal cliff a point is, on the safe side: Infinity when none is close. Negative means
 * already over the void.
 */
export function cliffMargin(p: Vec): { cliff: LethalCliff; gap: number } | null {
  let best: { cliff: LethalCliff; gap: number } | null = null;
  for (const c of cliffsHere()) {
    const r = readCliff(c, p);
    if (!r || r.full < 0.3) continue;
    const gap = -r.beyond;
    // Below the face there is nothing to fall from: no warning there.
    if (gap > 260 || r.beyond >= c.depth) continue;
    if (!best || gap < best.gap) best = { cliff: c, gap };
  }
  return best;
}

// --- small drops ---------------------------------------------------------------

/** A rock step a rider can air off and land below: the lip, how far the ground falls, and the face it falls over. */
export interface WildDrop extends NaturalFeature {
  drop: number;
  face: number;
}

const DROP = (id: string, name: string, x: number, y: number, heading: number, width: number, drop: number, minSpeed: number): WildDrop => ({
  id,
  name,
  lip: { x, y },
  forward: { x: Math.sin(heading), y: Math.cos(heading) },
  width,
  runup: 46,
  tail: 30,
  rise: 0,
  minSpeed,
  dog: true,
  rock: true,
  drop,
  face: 6,
});

/**
 * The small drops: on or beside the advanced and expert lines, none on the lower mountain's easy exit. Each is
 * narrower than its route's corridor, so the way round it is on the route as well.
 */
export const WILD_DROPS: readonly WildDrop[] = [
  DROP('glacier-step', 'Glacier Step', 1262, 2040, 0.12, 22, 4.5, 30),
  DROP('apron-ledge', 'Apron Ledge', 1222, 3040, -0.05, 24, 6, 32),
  DROP('perch-ledge', 'Perch Ledge', 2893, 3820, -0.02, 18, 5.5, 34),
  DROP('ghost-ledge', 'Ghost Ledge', 3605, 4250, 0.12, 20, 5, 30),
  DROP('fang-apron-drop', 'Fang Apron Drop', 2152, 3320, -0.03, 20, 6.5, 34),
];

/** The ground the drops raise and cut, in height units: a shelf above each lip and its face below it. */
/** How far below the face the landing runs, steeper than the run-in, before the slope takes over again. */
export const DROP_LANDING = 26;
/** The share of a drop's height the face itself carries; the landing below it falls the rest. */
const FACE_SHARE = 0.55;

export function dropRelief(x: number, y: number, drops: readonly WildDrop[] = WILD_DROPS): number {
  let h = 0;
  for (const d of drops) {
    const reach = d.width + d.runup + DROP_LANDING + 4;
    if (Math.abs(x - d.lip.x) > reach || Math.abs(y - d.lip.y) > reach) continue;
    const ax = x - d.lip.x;
    const ay = y - d.lip.y;
    const along = ax * d.forward.x + ay * d.forward.y;
    const side = Math.abs(ax * d.forward.y - ay * d.forward.x) / d.width;
    if (side >= 1 || along < -d.runup || along > d.face + DROP_LANDING) continue;
    const across = 1 - smoothstep(0.62, 1, side);
    // A shelf up to the lip; the face falls most of the drop; the landing below falls the rest, steep, as a cliff
    // drop's landing is: the rider meets snow falling away under them rather than flat ground.
    const shelf = along <= -1 ? smoothstep(-d.runup, -1, along)
      : along <= d.face ? 1 - FACE_SHARE * smoothstep(-1, d.face, along)
        : (1 - FACE_SHARE) * (1 - smoothstep(d.face, d.face + DROP_LANDING, along));
    h += d.drop * shelf * across;
  }
  return h;
}

/** Rock showing on the face of each drop. */
export function dropRock(x: number, y: number, drops: readonly WildDrop[] = WILD_DROPS): number {
  for (const d of drops) {
    if (Math.abs(x - d.lip.x) > d.width + 8 || Math.abs(y - d.lip.y) > d.width + 8) continue;
    const ax = x - d.lip.x;
    const ay = y - d.lip.y;
    const along = ax * d.forward.x + ay * d.forward.y;
    const side = Math.abs(ax * d.forward.y - ay * d.forward.x) / d.width;
    if (side < 0.9 && along > -1.5 && along < d.face + 2) return 0.85 * (1 - smoothstep(0.6, 0.9, side));
  }
  return 0;
}

// --- cliffs to huck --------------------------------------------------------------

/**
 * A band of small cliffs an expert can air off and ride away from: a shelf up to the lip, a face, and a steep landing
 * below it. Not lethal: the landing is the hard part. Flown off with a trick done and brought round, it lands; flown
 * off with none, the rider has nothing to set them up for it and goes down.
 */
export interface HuckBand {
  id: string;
  name: string;
  where: string;
  edge: readonly Vec[];
  toward: Vec;
  /** The whole fall, lip to the foot of the landing; the face carries `FACE_SHARE` of it over `face`. */
  height: number;
  face: number;
  /** How long the steep landing below the face runs, and how far above the lip the shelf builds up. */
  landing: number;
  runup: number;
  taper: number;
  /** Which end of the lip is the way round: its first point, its last, or whichever is nearer. */
  round: 'start' | 'end' | 'nearer';
  /**
   * Whether a landing off it needs a trick done (see `NaturalFeature.trickToLand`). Left out, it does: the Wild
   * Mountain's Rim Cliffs. Titan Mountain's bands fall onto faces steep enough to land on as they are: false.
   */
  trick?: boolean;
}

/** The Rim Cliffs: the western Fang Band under the traverse to the bowl rim, the one band on the mountain to huck. */
export const HUCK_BANDS: readonly HuckBand[] = [
  {
    id: 'rim-cliffs', name: 'Rim Cliffs', where: 'under the traverse to the bowl rim, west of the couloir',
    edge: bandEdge(1800, 2110), toward: { x: 0, y: 1 }, height: 16, face: 8, landing: 44, runup: 90, taper: 0.12,
    // The east end runs into the Fang and the couloir's walls: the way round is west, toward the bowl.
    round: 'start',
  },
];

/** The share of a huck's fall the face itself carries; the landing falls the rest. */
const HUCK_FACE_SHARE = 0.6;

const hucksOf = (b: HuckBand): EdgeShape => shapeOf(b.edge, b.runup + b.face + b.landing + 20, b);

/**
 * The bands that want a trick to land, on the mountain the terrain queries are on: the ones the guides and Tomas ride
 * round. Titan Mountain's are landed as they come, so there it is none.
 */
export function hucksHere(): readonly HuckBand[] {
  return activeTerrain()?.id === 'titan' ? [] : HUCK_BANDS;
}

/** Where a point stands against a huck band: before or beyond its lip, and how much of the band is there. */
export function readHuck(b: HuckBand, p: Vec): { beyond: number; full: number; t: number } | null {
  const { box, length } = hucksOf(b);
  if (p.x < box.minX || p.x > box.maxX || p.y < box.minY || p.y > box.maxY) return null;
  const hit = closestPointOnPolyline(p, b.edge);
  const t = length > 0 ? hit.along / length : 0;
  const dx = p.x - hit.point.x;
  const dy = p.y - hit.point.y;
  const sideways = Math.abs(dx * b.toward.y - dy * b.toward.x);
  if (sideways > 6 && (t <= 0.001 || t >= 0.999)) return null;
  return { beyond: dx * b.toward.x + dy * b.toward.y, full: smoothstep(0, b.taper, t) * smoothstep(0, b.taper, 1 - t), t };
}

/** How far the huck bands raise the ground: the shelf up to the lip, the face, the steep landing, then the slope. */
export function huckRelief(x: number, y: number, bands: readonly HuckBand[] = HUCK_BANDS): number {
  let h = 0;
  for (const b of bands) {
    const r = readHuck(b, { x, y });
    if (!r || r.full <= 0 || r.beyond <= -b.runup || r.beyond >= b.face + b.landing) continue;
    const shape = r.beyond <= 0 ? smoothstep(-b.runup, 0, r.beyond)
      : r.beyond <= b.face ? 1 - HUCK_FACE_SHARE * smoothstep(0, b.face, r.beyond)
        : (1 - HUCK_FACE_SHARE) * (1 - smoothstep(b.face, b.face + b.landing, r.beyond));
    h += b.height * r.full * shape;
  }
  return h;
}

/** Rock on the huck faces. */
export function huckRock(x: number, y: number, bands: readonly HuckBand[] = HUCK_BANDS): number {
  let rock = 0;
  for (const b of bands) {
    const r = readHuck(b, { x, y });
    if (!r || r.full <= 0.05) continue;
    if (r.beyond > -3 && r.beyond < b.face + 4) rock = Math.max(rock, 0.9 * r.full);
  }
  return rock;
}

/** The huck band whose lip a move went over, where the band stands full height. */
export function crossedHuck(from: Vec, to: Vec): HuckBand | null {
  for (const b of hucksHere()) {
    const a = readHuck(b, from);
    const c = readHuck(b, to);
    if (a && c && a.beyond <= 0 && c.beyond > 0 && c.beyond < b.face + b.landing && Math.min(a.full, c.full) >= 0.5) return b;
  }
  return null;
}

/** How far ahead, on the safe side, a huck lip is from a point; null when none is near. */
export function huckMargin(p: Vec): { band: HuckBand; gap: number } | null {
  let best: { band: HuckBand; gap: number } | null = null;
  for (const b of hucksHere()) {
    const r = readHuck(b, p);
    if (!r || r.full < 0.3 || r.beyond > 0 || r.beyond < -120) continue;
    if (!best || -r.beyond < best.gap) best = { band: b, gap: -r.beyond };
  }
  return best;
}

/** The way round a huck band from `p`: past the nearer end of its lip, out where it has rolled away to snow. */
export function huckBypass(b: HuckBand, p: Vec): Vec {
  const hit = closestPointOnPolyline(p, b.edge);
  const { length } = hucksOf(b);
  const west = b.round === 'start' || (b.round === 'nearer' && hit.along < length / 2);
  const end = west ? b.edge[0] : b.edge[b.edge.length - 1];
  const next = west ? b.edge[1] : b.edge[b.edge.length - 2];
  const ex = end.x - next.x;
  const ey = end.y - next.y;
  const n = Math.hypot(ex, ey) || 1;
  return { x: end.x + (ex / n) * 50 + b.toward.x * 30, y: end.y + (ey / n) * 50 + b.toward.y * 30 };
}

/**
 * The lips a rider airs the huck bands from: short pieces of each band's lip, side by side, so the riding model's
 * own feature takeoff launches anyone who rides over it at pace, square or at an angle. A landing off one needs a
 * trick (see `NaturalFeature.trickToLand`).
 */
export function huckLips(bands: readonly HuckBand[]): WildDrop[] {
  return bands.flatMap((b) => bandLips(b));
}

function bandLips(b: HuckBand): WildDrop[] {
  const { length } = hucksOf(b);
  const out: WildDrop[] = [];
  const step = 20;
  for (let along = length * b.taper * 0.6; along <= length * (1 - b.taper * 0.6); along += step) {
    const p = pointAlong(b.edge, along);
    const q = pointAlong(b.edge, Math.min(length, along + 1));
    const back = pointAlong(b.edge, Math.max(0, along - 1));
    const tx = q.x - back.x;
    const ty = q.y - back.y;
    const tn = Math.hypot(tx, ty) || 1;
    // Square to the lip, on the side the band falls away to.
    let fx = ty / tn;
    let fy = -tx / tn;
    if (fx * b.toward.x + fy * b.toward.y < 0) {
      fx = -fx;
      fy = -fy;
    }
    out.push({
      id: `${b.id}-${out.length}`, name: b.name, lip: p, forward: { x: fx, y: fy }, width: step * 1.05, runup: 30, tail: 20, rise: 0,
      minSpeed: 14, dog: false, rock: true, drop: b.height, face: b.face, square: 0.45, trickToLand: b.trick !== false,
    });
  }
  return out;
}

export const HUCK_LIPS: readonly WildDrop[] = huckLips(HUCK_BANDS);
