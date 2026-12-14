// The Valley Road: the semi-plowed snow road from the resort to the foot of the Wild Mountain.
//
// A third piece of country with its own coordinate frame, like the Wild Mountain's (see region.ts). It is one road
// and what stands beside it: three long legs up and down a wooded valley joined by two wide hairpins, with bends on
// every leg, crests that put a fast sled in the air, and a frozen creek that the road crosses six times with a lip
// either side of it to jump from. Off the packed middle the snow is soft, then deep, then timber.
//
// Everything here is a pure function of position. The road is laid once, the trees are planted once from a fixed
// stream, and nothing changes between visits.

import type { Vec } from './geometry';
import { smoothstep, valueNoise } from './relief';
import type { RegionProp, RegionSurface, RegionTerrain } from './region';
import { stream } from './rng';
import type { SnowmobileInput, SnowmobileSnow, SnowmobileSolid, SnowmobileWorld } from './snowmobile';

export const VALLEY = { width: 6400, height: 11600 } as const;
export const VALLEY_PLAY = { minX: 80, maxX: VALLEY.width - 80, minY: 80, maxY: VALLEY.height - 80 } as const;
export const VALLEY_SKIRT = { left: 900, right: 900, top: 700, bottom: 700 } as const;

/** Tunable. The road's shape, what lies on it, and the snow beside it. */
export const ROAD = {
  /** The three legs' own x, where each starts and ends, and the hairpins' radius. */
  legs: [1100, 3200, 5300],
  top: 700,
  low: 10300,
  high: 1400,
  end: 10900,
  hairpin: 1050,
  /** The bends on a leg: two waves laid over each other, as half-width and length, eased in over `ease` at each end. */
  bends: [{ wide: 180, every: 1700 }, { wide: 36, every: 820 }],
  ease: 900,
  /** How far apart the road's own points are. */
  spacing: 14,
  /** Half the packed width, where the soft shoulder ends, and where the timber starts. */
  packed: 36,
  shoulder: 62,
  timber: 76,
  /** The plowed edge: how far out it stands, how high and how wide. */
  berm: { at: 47, high: 4, wide: 7 },
  /** Further from the road than this a sled is turned back. */
  leash: 250,
  /** The valley's sides: flat to `from`, risen by `high` at `to`. */
  wall: { from: 130, to: 520, high: 95 },
  /** A crest: how high, how long, and how far apart they come. */
  crest: { high: [9, 13], long: 44, every: [1500, 2300] },
  /** The creek: where its two reaches run, how far they wander, its bed and the lips the road has either side of it. */
  creek: { at: [3600, 7700], wander: 260, every: 900, half: 22, bank: 42, deep: 10, lip: { at: 64, high: 7.5, wide: 21 } },
  /** The cleared ground at each end. */
  yard: 150,
} as const;

interface RoadPoint {
  x: number;
  y: number;
  /** Distance along the road from its start. */
  s: number;
  tx: number;
  ty: number;
}

export interface RoadFix {
  /** How far from the road's middle, and which side: positive to the right of the way the road runs. */
  d: number;
  side: number;
  /** Distance along the road, the nearest point on it, and the way it runs there. */
  s: number;
  pos: Vec;
  tangent: Vec;
}

const TAU = Math.PI * 2;

function bend(y: number, from: number, to: number, phase: number): number {
  const ease = smoothstep(from, from + ROAD.ease, y) * (1 - smoothstep(to - ROAD.ease, to, y));
  let x = 0;
  ROAD.bends.forEach((b, i) => (x += b.wide * Math.sin((TAU * y) / b.every + phase * (i + 1))));
  return x * ease;
}

function layRoad(): RoadPoint[] {
  const raw: Vec[] = [];
  const [a, b, c] = ROAD.legs;
  const r = ROAD.hairpin;
  for (let y = ROAD.top; y < ROAD.low; y += 6) raw.push({ x: a + bend(y, ROAD.top, ROAD.low, 0.4), y });
  // Round the bottom of the valley to the second leg.
  for (let k = 0; k <= 160; k++) {
    const t = Math.PI * (1 - k / 160);
    raw.push({ x: a + r + r * Math.cos(t), y: ROAD.low + r * Math.sin(t) * 0.92 });
  }
  for (let y = ROAD.low - 6; y > ROAD.high; y -= 6) raw.push({ x: b + bend(y, ROAD.high, ROAD.low, 2.1), y });
  // Round the top of it to the third.
  for (let k = 0; k <= 160; k++) {
    const t = Math.PI * (1 - k / 160);
    raw.push({ x: b + r + r * Math.cos(t), y: ROAD.high - r * Math.sin(t) * 0.92 });
  }
  for (let y = ROAD.high + 6; y <= ROAD.end; y += 6) raw.push({ x: c + bend(y, ROAD.high, ROAD.end, 3.7), y });
  // The same road at even spacing.
  const out: RoadPoint[] = [];
  let carried = 0;
  let s = 0;
  out.push({ x: raw[0].x, y: raw[0].y, s: 0, tx: 0, ty: 1 });
  for (let i = 1; i < raw.length; i++) {
    const p = raw[i - 1];
    const q = raw[i];
    const span = Math.hypot(q.x - p.x, q.y - p.y);
    let at = ROAD.spacing - carried;
    while (at <= span) {
      s += ROAD.spacing;
      out.push({ x: p.x + ((q.x - p.x) * at) / span, y: p.y + ((q.y - p.y) * at) / span, s, tx: 0, ty: 1 });
      at += ROAD.spacing;
    }
    carried = span - (at - ROAD.spacing);
  }
  for (let i = 0; i < out.length; i++) {
    const p = out[Math.max(0, i - 1)];
    const q = out[Math.min(out.length - 1, i + 1)];
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    out[i].tx = (q.x - p.x) / len;
    out[i].ty = (q.y - p.y) / len;
  }
  return out;
}

const POINTS = layRoad();
/** The road's whole length, in world units. */
export const ROAD_LENGTH = POINTS[POINTS.length - 1].s;

const CELL = 180;
const REACH = 560;
const COLS = Math.ceil((VALLEY.width + 2 * 1200) / CELL);
const bucket = (x: number, y: number): number => Math.floor((y + 1200) / CELL) * COLS + Math.floor((x + 1200) / CELL);
const buckets = new Map<number, number[]>();
{
  const n = Math.ceil(REACH / CELL);
  for (let i = 0; i < POINTS.length; i += 3) {
    const p = POINTS[i];
    const cx = Math.floor((p.x + 1200) / CELL);
    const cy = Math.floor((p.y + 1200) / CELL);
    for (let dy = -n; dy <= n; dy++) {
      for (let dx = -n; dx <= n; dx++) {
        const key = (cy + dy) * COLS + cx + dx;
        const list = buckets.get(key);
        if (!list) buckets.set(key, [i]);
        else if (list[list.length - 1] !== i) list.push(i);
      }
    }
  }
}

const FAR: RoadFix = { d: REACH, side: 0, s: 0, pos: { x: 0, y: 0 }, tangent: { x: 0, y: 1 } };

/** Where a point is against the road. Further than a few hundred units from it the answer is only "far". */
export function roadAt(x: number, y: number): RoadFix {
  const list = buckets.get(bucket(x, y));
  if (!list) return FAR;
  let best = -1;
  let bestD = Infinity;
  for (const i of list) {
    const p = POINTS[i];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  // The filed points are every third: look at their neighbours for the nearest of all.
  let at = best;
  for (let i = Math.max(0, best - 2); i <= Math.min(POINTS.length - 1, best + 2); i++) {
    const p = POINTS[i];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) {
      bestD = d;
      at = i;
    }
  }
  const p = POINTS[at];
  // Along the road from that point, so the answer moves smoothly between two of them.
  const along = Math.max(-ROAD.spacing, Math.min(ROAD.spacing, (x - p.x) * p.tx + (y - p.y) * p.ty));
  const px = p.x + p.tx * along;
  const py = p.y + p.ty * along;
  const cross = (x - px) * -p.ty + (y - py) * p.tx;
  const d = Math.hypot(x - px, y - py);
  if (d >= REACH) return FAR;
  return { d, side: cross >= 0 ? 1 : -1, s: Math.max(0, Math.min(ROAD_LENGTH, p.s + along)), pos: { x: px, y: py }, tangent: { x: p.tx, y: p.ty } };
}

/** The road's middle at a distance along it, and the way it runs there. */
export function roadPoint(s: number): { pos: Vec; tangent: Vec } {
  const u = Math.max(0, Math.min(ROAD_LENGTH, s)) / ROAD.spacing;
  const i = Math.min(POINTS.length - 2, Math.floor(u));
  const f = u - i;
  const p = POINTS[i];
  const q = POINTS[i + 1];
  const tx = p.tx + (q.tx - p.tx) * f;
  const ty = p.ty + (q.ty - p.ty) * f;
  const len = Math.hypot(tx, ty) || 1;
  return { pos: { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f }, tangent: { x: tx / len, y: ty / len } };
}

/** How sharply the road turns at a distance along it, in radians a unit: positive to the right. */
export function roadCurve(s: number): number {
  const a = roadPoint(s - 30).tangent;
  const b = roadPoint(s + 30).tangent;
  return Math.asin(Math.max(-1, Math.min(1, a.x * b.y - a.y * b.x))) / 60;
}

// --- the creek ---------------------------------------------------------------------

function creekY(reach: number, x: number): number {
  return ROAD.creek.at[reach] + ROAD.creek.wander * Math.sin(x / ROAD.creek.every + reach * 1.9);
}

/** The middle of each reach of the creek, from one side of the valley to the other, for whoever draws it. */
export function creekLines(step = 40): Vec[][] {
  return ROAD.creek.at.map((_, reach) => {
    const line: Vec[] = [];
    for (let x = -VALLEY_SKIRT.left; x <= VALLEY.width + VALLEY_SKIRT.right; x += step) line.push({ x, y: creekY(reach, x) });
    return line;
  });
}

/** The middle of the road, end to end, for whoever draws it. */
export function roadLine(step = 28): Vec[] {
  const line: Vec[] = [];
  for (let s = 0; s < ROAD_LENGTH; s += step) line.push(roadPoint(s).pos);
  line.push(roadPoint(ROAD_LENGTH).pos);
  return line;
}

/** How far a point is from the middle of the creek's ice. */
export function creekGap(x: number, y: number): number {
  let best = Infinity;
  for (let reach = 0; reach < ROAD.creek.at.length; reach++) {
    const slope = (ROAD.creek.wander / ROAD.creek.every) * Math.cos(x / ROAD.creek.every + reach * 1.9);
    best = Math.min(best, Math.abs(y - creekY(reach, x)) / Math.hypot(1, slope));
  }
  return best;
}

/** Where along the road each creek crossing is, in order. */
export const CREEK_CROSSINGS: readonly number[] = (() => {
  const out: number[] = [];
  let was = creekGap(POINTS[0].x, POINTS[0].y);
  let falling = false;
  for (const p of POINTS) {
    const gap = creekGap(p.x, p.y);
    if (gap < was) falling = true;
    else if (falling && was < ROAD.creek.half) {
      out.push(p.s - ROAD.spacing);
      falling = false;
    } else if (gap > was) falling = false;
    was = gap;
  }
  return out;
})();

/** Where along the road each crest stands: clear of the creek, the hairpins and both ends. */
export const CRESTS: readonly { s: number; high: number }[] = (() => {
  const rng = stream('valley-road', 'crests');
  const out: { s: number; high: number }[] = [];
  let s = 900;
  while (s < ROAD_LENGTH - 900) {
    const clear = CREEK_CROSSINGS.every((c) => Math.abs(c - s) > 420) && Math.abs(roadCurve(s)) < 0.0022;
    if (clear) out.push({ s, high: rng.range(ROAD.crest.high[0], ROAD.crest.high[1]) });
    s += clear ? rng.range(ROAD.crest.every[0], ROAD.crest.every[1]) : 160;
  }
  return out;
})();

function crestAt(s: number): number {
  let h = 0;
  for (const c of CRESTS) {
    const k = (s - c.s) / ROAD.crest.long;
    if (k > -3 && k < 3) h += c.high * Math.exp(-k * k);
  }
  return h;
}

// --- the ground --------------------------------------------------------------------

function hills(x: number, y: number): number {
  return 300 + 70 * Math.sin(x / 1000 + 0.6) * Math.cos(y / 1500 - 0.3) + 34 * Math.sin(x / 520 + y / 700) + 16 * Math.sin(y / 330 - x / 610);
}

/** The height of the snow at a point of the valley. */
export function valleyHeight(x: number, y: number): number {
  const fix = roadAt(x, y);
  const d = fix.d;
  // The road is level across and takes its height from the country under its own middle.
  const off = smoothstep(ROAD.shoulder, 200, d);
  const own = d < 200 ? hills(fix.pos.x, fix.pos.y) : 0;
  let h = d < 200 ? own + (hills(x, y) - own) * off : hills(x, y);
  h += ROAD.wall.high * smoothstep(ROAD.wall.from, ROAD.wall.to, d);
  h += 9 * (valueNoise(x / 90, y / 90) - 0.5) * smoothstep(ROAD.timber, 240, d);
  const onRoad = 1 - smoothstep(ROAD.packed + 8, ROAD.shoulder + 22, d);
  if (onRoad > 0) h += crestAt(fix.s) * onRoad;
  const b = (d - ROAD.berm.at) / ROAD.berm.wide;
  if (b > -3 && b < 3) h += ROAD.berm.high * Math.exp(-b * b);
  const gap = creekGap(x, y);
  if (gap < 140) {
    h -= ROAD.creek.deep * (1 - smoothstep(ROAD.creek.half, ROAD.creek.bank, gap));
    const k = (gap - ROAD.creek.lip.at) / ROAD.creek.lip.wide;
    if (onRoad > 0 && k > -3 && k < 3) h += ROAD.creek.lip.high * Math.exp(-k * k) * onRoad;
  }
  return h;
}

/** The cleared ground at the two ends of the road. */
function inYard(x: number, y: number): boolean {
  const a = POINTS[0];
  const z = POINTS[POINTS.length - 1];
  return Math.hypot(x - a.x, y - a.y) < ROAD.yard || Math.hypot(x - z.x, y - z.y) < ROAD.yard;
}

/** 0..1: how thick the timber is. None on the road, its shoulders, the creek's ice or the yards. */
export function valleyForest(x: number, y: number): number {
  const d = roadAt(x, y).d;
  if (d < ROAD.timber || creekGap(x, y) < ROAD.creek.bank - 6 || inYard(x, y)) return 0;
  const clump = valueNoise(x / 260 + 7, y / 260 - 3);
  // Meadows open here and there along the way; elsewhere the trees stand close.
  const meadow = smoothstep(0.62, 0.8, valueNoise(x / 700 - 11, y / 700 + 5));
  return Math.max(0, (0.3 + 0.5 * smoothstep(ROAD.timber, 170, d)) * (0.55 + 0.6 * clump) * (1 - 0.85 * meadow));
}

let planted: RegionProp[] | null = null;

/** The valley's trees and the odd boulder, planted once from a fixed stream. */
export function valleyScenery(): readonly RegionProp[] {
  if (planted) return planted;
  const rng = stream('valley-road', 'scenery');
  const out: RegionProp[] = [];
  for (let y = 40; y < VALLEY.height - 40; y += 54) {
    for (let x = 40; x < VALLEY.width - 40; x += 62) {
      const p = { x: x + rng.range(-22, 22), y: y + rng.range(-19, 19) };
      const roll = rng.next();
      const kind = rng.next();
      const variant = rng.int(0, 3);
      const size = rng.next();
      const density = valleyForest(p.x, p.y);
      if (density <= 0) continue;
      const d = roadAt(p.x, p.y).d;
      // Far up the valley's sides the timber is only there to be seen: thin it, so there is no more of it than is looked at.
      if (roll >= density * (d > 420 ? 0.45 : 1)) {
        if (roll > 0.992 && d > 100) out.push({ kind: 'rock', variant: variant % 2, pos: p, scale: 0.7 + 0.5 * size });
        continue;
      }
      const old = kind < 0.14;
      out.push({ kind: old ? 'old-spruce' : 'spruce', variant, pos: p, scale: old ? 1.15 + 0.25 * size : 0.85 + 0.3 * size });
    }
  }
  planted = out;
  return out;
}

/** The snow a sled has under it: packed on the road and the creek's ice, soft on the shoulder, deep beyond. */
export function roadSnow(x: number, y: number): SnowmobileSnow {
  const d = roadAt(x, y).d;
  if (d <= ROAD.packed || inYard(x, y)) return 'packed';
  if (creekGap(x, y) <= ROAD.creek.half && d < ROAD.leash) return 'packed';
  return d <= ROAD.shoulder ? 'soft' : 'deep';
}

function valleySurface(p: Vec): RegionSurface {
  const snow = roadSnow(p.x, p.y);
  if (creekGap(p.x, p.y) <= ROAD.creek.half) return 'icy';
  return snow === 'packed' ? 'groomed' : snow === 'soft' ? 'tracked' : 'deep';
}

function valleySlope(p: Vec): { fall: Vec; pitch: number } {
  const gx = (valleyHeight(p.x + 10, p.y) - valleyHeight(p.x - 10, p.y)) / 20;
  const gy = (valleyHeight(p.x, p.y + 10) - valleyHeight(p.x, p.y - 10)) / 20;
  const pitch = Math.hypot(gx, gy);
  return pitch < 1e-4 ? { fall: { x: 0, y: 1 }, pitch: 0 } : { fall: { x: -gx / pitch, y: -gy / pitch }, pitch };
}

export const VALLEY_TERRAIN: RegionTerrain = {
  id: 'valley',
  name: 'The Valley Road',
  width: VALLEY.width,
  height: VALLEY.height,
  playBounds: VALLEY_PLAY,
  skirt: VALLEY_SKIRT,
  elevation: valleyHeight,
  terrainHeight: valleyHeight,
  rockAt: () => 0,
  forestDensity: valleyForest,
  slopeAt: valleySlope,
  windExposure: () => 0.15,
  treelineY: () => 0,
  inRock: () => false,
  rocks: [],
  walls: () => [],
  scenery: valleyScenery,
  openSnow: (p, margin) => roadAt(p.x, p.y).d < ROAD.timber - margin * 0.5 || inYard(p.x, p.y),
  routeClearance: (p) => ROAD.shoulder - roadAt(p.x, p.y).d,
  baseSurface: valleySurface,
  features: [],
  steepAt: () => false,
};

// --- the sled's world, and a hand to drive it --------------------------------------------

/**
 * What a sled is told about the valley. `solid` is whatever stands in the timber; the caller hands it in, since the
 * obstacle grid belongs to the region that is entered when it is asked.
 */
export function valleySledWorld(solid: (from: Vec, to: Vec) => SnowmobileSolid | null): SnowmobileWorld {
  return {
    heightAt: valleyHeight,
    snowAt: roadSnow,
    solid,
    blocked: (_from, to) => {
      const b = VALLEY_PLAY;
      if (to.x < b.minX || to.x > b.maxX || to.y < b.minY || to.y > b.maxY) return 'The valley closes in here. Back to the road.';
      return roadAt(to.x, to.y).d > ROAD.leash ? 'Too far into the timber. Back to the road.' : null;
    },
  };
}

/** Tunable. How the road's own driver takes it: for the cut-scenes, the measurements and the checks. */
export const PILOT = { ahead: 46, aheadPerSpeed: 0.34, steer: 2.6, grip: 330, brakeOver: 1.08 } as const;

/**
 * A driver for the road: toward the far end with `way` 1, back to the start with -1. It looks up the road, steers at
 * the middle of it, and comes off the throttle for a bend it is too fast for. `pace` is the share of the throttle it
 * will use at most.
 */
export function roadPilot(pos: Vec, heading: number, speed: number, way: 1 | -1, pace = 1): SnowmobileInput {
  const fix = roadAt(pos.x, pos.y);
  const reach = PILOT.ahead + PILOT.aheadPerSpeed * speed;
  const aim = roadPoint(fix.s + way * reach).pos;
  let turn = Math.atan2(aim.y - pos.y, aim.x - pos.x) - heading;
  while (turn > Math.PI) turn -= TAU;
  while (turn < -Math.PI) turn += TAU;
  // The sharpest of the road between here and as far ahead as the sled needs to slow for it.
  let curve = 0;
  for (let k = 0; k <= 4; k++) curve = Math.max(curve, Math.abs(roadCurve(fix.s + way * (reach * 0.5 + k * speed * 0.22))));
  const limit = curve > 1e-5 ? Math.sqrt(PILOT.grip / curve) : Infinity;
  const fast = speed > limit;
  return {
    throttle: fast || Math.abs(turn) > 1.1 ? 0 : pace,
    brake: speed > limit * PILOT.brakeOver ? Math.min(1, (speed - limit) / 60) : 0,
    steer: Math.max(-1, Math.min(1, turn * PILOT.steer)),
  };
}

/** Where the sled stands at the start of the road, and at its far end, and the way it faces at each. */
export const ROAD_START = { s: 70, ...roadPoint(70) };
export const ROAD_END = { s: ROAD_LENGTH - 80, ...roadPoint(ROAD_LENGTH - 80) };
