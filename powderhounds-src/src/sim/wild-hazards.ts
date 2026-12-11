// The Wild Mountain's two kinds of drop: small rock steps a rider can air off and land, and big cliffs nobody
// survives. Both are pure geometry in the mountain's own coordinates. The relief in wild-mountain.ts cuts them into
// the ground, so every view draws what the rules measure: the same lip, the same face, the same run-out.
//
// A lethal cliff is never on a route's line. Every one stands off the authorised lines by more than the line's own
// corridor, the ends of each roll out into rideable ground, and the test checks both. Getting to one means leaving
// the route and riding at it.
//
// Pure numbers: imports only geometry, so the relief can use it without a cycle.

import type { Vec } from './geometry';
import { closestPointOnPolyline, polylineLength, smoothstep } from './geometry';
import type { NaturalFeature } from './natural-features';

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
 * The big cliffs. Heights are the mountain's own units, as the relief is: 40 to 60 is a cliff of the order of the
 * resort's tallest building stood on its end, several times what anyone lands.
 */
export const LETHAL_CLIFFS: readonly LethalCliff[] = [
  {
    id: 'fang-band-west', name: 'Fang Band cliffs', where: 'west of the couloir entrance',
    edge: bandEdge(1800, 2110), toward: { x: 0, y: 1 }, height: 46, depth: 44, runout: 520, taper: 0.12,
  },
  {
    id: 'fang-band-east', name: 'Fang Band cliffs', where: 'east of the couloir entrance',
    edge: bandEdge(2285, 2630), toward: { x: 0, y: 1 }, height: 46, depth: 44, runout: 520, taper: 0.12,
  },
  {
    id: 'bowl-sidewall', name: 'Glacier Bowl sidewall', where: 'the bowl’s west wall',
    edge: line([430, 1760], [400, 2200], [380, 2620], [400, 2980]), toward: { x: -1, y: 0 }, height: 52, depth: 48, runout: 600, taper: 0.1,
  },
  {
    id: 'spine-east-face', name: 'Eagle Spine east face', where: 'the spine’s east flank',
    edge: line([2980, 1700], [3010, 2300], [3070, 2900], [3080, 3500], [3060, 4100]), toward: { x: 1, y: 0 }, height: 58, depth: 52, runout: 600, taper: 0.08,
  },
  {
    id: 'ghost-dropoff', name: 'Ghost Drop-off', where: 'beyond the glades to the east',
    edge: line([4120, 4200], [4140, 4750], [4110, 5300]), toward: { x: 1, y: 0 }, height: 44, depth: 40, runout: 480, taper: 0.12,
  },
  {
    id: 'confluence-gorge', name: 'Confluence Gorge', where: 'the creek gorge west of the lower meadows',
    edge: line([1760, 6500], [1720, 7000], [1700, 7500]), toward: { x: -1, y: 0 }, height: 42, depth: 40, runout: 480, taper: 0.12,
  },
];

const LENGTHS = new Map(LETHAL_CLIFFS.map((c) => [c.id, polylineLength(c.edge)]));
const BOUNDS = new Map(LETHAL_CLIFFS.map((c) => {
  const xs = c.edge.map((p) => p.x);
  const ys = c.edge.map((p) => p.y);
  const pad = c.depth + c.runout + 80;
  return [c.id, { minX: Math.min(...xs) - pad, maxX: Math.max(...xs) + pad, minY: Math.min(...ys) - pad, maxY: Math.max(...ys) + pad }];
}));

export interface CliffReading {
  cliff: LethalCliff;
  /** Beyond the lip, along `toward`: negative on the safe side, positive over the void. */
  beyond: number;
  /** 0 at the ends of the lip, 1 where the cliff is full height. */
  full: number;
}

/** Where a point stands against one cliff: before or beyond its lip, and how much of the cliff is there. */
export function readCliff(c: LethalCliff, p: Vec): CliffReading | null {
  const b = BOUNDS.get(c.id)!;
  if (p.x < b.minX || p.x > b.maxX || p.y < b.minY || p.y > b.maxY) return null;
  const hit = closestPointOnPolyline(p, c.edge);
  const length = LENGTHS.get(c.id)!;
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
export function cliffRelief(x: number, y: number): number {
  const p = { x, y };
  let cut = 0;
  for (const c of LETHAL_CLIFFS) {
    const r = readCliff(c, p);
    if (!r || r.beyond <= 0 || r.full <= 0) continue;
    cut += c.height * r.full * smoothstep(0, c.depth, r.beyond) * (1 - smoothstep(c.depth, c.depth + c.runout, r.beyond));
  }
  return cut;
}

/** Bare rock on the cliff faces, 0..1. */
export function cliffRock(x: number, y: number): number {
  const p = { x, y };
  let rock = 0;
  for (const c of LETHAL_CLIFFS) {
    const r = readCliff(c, p);
    if (!r || r.full <= 0.05) continue;
    if (r.beyond > -6 && r.beyond < c.depth + 8) rock = Math.max(rock, r.full * (1 - smoothstep(c.depth - 6, c.depth + 8, r.beyond)));
  }
  return rock;
}

/** Over the void of a lethal cliff: beyond the lip where the cliff is a cliff. Anyone on skis or a board here falls. */
export function lethalCliffAt(p: Vec): LethalCliff | null {
  for (const c of LETHAL_CLIFFS) {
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
  for (const c of LETHAL_CLIFFS) {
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
  for (const c of LETHAL_CLIFFS) {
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

export function dropRelief(x: number, y: number): number {
  let h = 0;
  for (const d of WILD_DROPS) {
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
export function dropRock(x: number, y: number): number {
  for (const d of WILD_DROPS) {
    if (Math.abs(x - d.lip.x) > d.width + 8 || Math.abs(y - d.lip.y) > d.width + 8) continue;
    const ax = x - d.lip.x;
    const ay = y - d.lip.y;
    const along = ax * d.forward.x + ay * d.forward.y;
    const side = Math.abs(ax * d.forward.y - ay * d.forward.x) / d.width;
    if (side < 0.9 && along > -1.5 && along < d.face + 2) return 0.85 * (1 - smoothstep(0.6, 0.9, side));
  }
  return 0;
}
