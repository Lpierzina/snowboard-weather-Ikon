// The River Road: the mountain road up the gorge to the resort, where the slide came down.
//
// A fourth piece of country with its own coordinate frame, like the Valley Road's (see region.ts). One road cut into
// the side of a mountain: going out, the mountain stands over its right-hand side the whole way and the ground falls
// away on its left, down a steep grade and in places a cliff, to a river that is half ice and half open water. The
// road runs three long legs joined by two hairpins. The river bends inside the first hairpin, and an old trestle
// crosses the bend: narrow, planked and rickety. A spur of the mountain stands inside the second, and a tunnel goes
// through it. Past the far end of the road the slide lies across it and down the grade to the river.
//
// Everything here is a pure function of position. The road is laid once, the trees are planted once from a fixed
// stream, and nothing changes between visits.

import type { Vec } from './geometry';
import { smoothstep, valueNoise } from './relief';
import type { RegionProp, RegionSurface, RegionTerrain } from './region';
import { stream } from './rng';
import type { SnowmobileInput, SnowmobileSnow, SnowmobileSolid, SnowmobileWorld } from './snowmobile';
import type { WayFix } from './valley-road';

export const RIVER = { width: 6400, height: 11600 } as const;
export const RIVER_PLAY = { minX: 80, maxX: RIVER.width - 80, minY: 80, maxY: RIVER.height - 80 } as const;
export const RIVER_SKIRT = { left: 900, right: 900, top: 700, bottom: 700 } as const;

/** Tunable. The road's shape, the mountain over it, the grade under it, the river, and the two short cuts. */
export const RIVER_ROAD = {
  /** The three legs' own x, where the road starts and ends, and where each hairpin turns: its radius is half the gap between its legs. */
  legs: [1500, 2900, 5000],
  top: 700,
  low: 10300,
  high: 1500,
  end: 10200,
  /** The same bench carries on past both ends of the road, so the country does not stop where the road does. */
  beyond: 1500,
  bends: [{ wide: 150, every: 1600 }, { wide: 34, every: 780 }],
  ease: 900,
  spacing: 14,
  /** Half the packed width, where the soft shoulder ends, and where the timber starts. */
  packed: 72,
  shoulder: 98,
  timber: 112,
  berm: { at: 83, high: 4, wide: 7 },
  /** How far up the mountain's side a sled may go before it is turned back. */
  leash: 250,
  /** How high the road itself stands, and how it rolls along its length. */
  level: 50,
  roll: [{ high: 24, every: 2600 }, { high: 9, every: 740 }],
  /** The mountain over the road: level to `from`, risen by `high` at `to`, rough with rock above that. */
  wall: { from: 118, to: 640, high: 330, rough: 26 },
  /**
   * The grade under the road: it starts at `from` and is down by `drop` at `to`. Where the road runs along a cliff
   * the whole drop is taken by `cliff` instead. Cliffs come and go along the road, `every` apart.
   */
  grade: { from: 104, to: 300, cliff: 172, drop: 110, every: 2300 },
  /** The river: how far out from the road its middle runs, half its width, where its banks end, and how far below them its ice lies. */
  river: { at: 345, half: 58, bank: 86, deep: 9 },
  /** The far bank: a low bench beyond the river, risen to the far hills between `from` and `to`. */
  far: { from: 470, to: 1250 },
  /** A crest across the middle of the road, as on the valley road. */
  crest: { high: [6, 9], long: 44, half: 30, every: [1700, 2500] },
  /**
   * The short cuts. Each leaves one leg at `leave` up the map and rejoins the next at `join`, swinging `swing` past
   * them. `packed` is half its driven width, `soft` where its edge is, and `wall` where the ground beside it is its
   * own again: a rock wall for the tunnel, the drop off the side for the bridge. `leash` is how far from it a sled
   * may stray.
   */
  cuts: [
    { kind: 'bridge', name: 'The old trestle', leave: 9250, join: 9250, swing: 220, arm: 520, packed: 21, soft: 27, wall: 36, leash: 150 },
    { kind: 'tunnel', name: 'The spur tunnel', leave: 2700, join: 2700, swing: -520, arm: 700, packed: 36, soft: 46, wall: 66, leash: 70 },
  ],
  /**
   * The trestle's deck: it is not level. How far it rises and falls, and over what length. And where planks are
   * gone: `at` is how far along the short cut, `side` which half of the deck (1 the left going out). A gap is
   * `long` along the deck and runs from that side's edge to `past` beyond the middle, so the other half is always
   * whole. `drop` is how far below the deck the hole is drawn open, and `fall` the seconds a sled that went
   * through one is gone for before it is stood back at the end of the trestle it came on by.
   */
  planks: {
    high: 0.4, every: 34, long: 44, past: 2, drop: 70, fall: 2.4,
    gaps: [{ at: 400, side: 1 }, { at: 700, side: -1 }, { at: 1150, side: 1 }, { at: 1450, side: -1 }],
  },
  /** The tunnel's roof: how high over the floor its underside is, and how much higher than that the rock either side has to stand for the roof to be on. */
  roof: { high: 86, over: 24 },
  /** The cleared ground at the resort end. */
  yard: 150,
  /**
   * The slide: it came off the mountain across the road just past its end and went on down the grade to the river.
   * How far short of the road's end the snow starts, how far past it the path's middle lies, half its width on the
   * mountain and at the river, how high it is heaped on the road, and how much gentler it left the grade under it.
   */
  slide: { from: 90, middle: 230, half: [190, 330], heap: 26, lumps: 7, gentle: 0.6, ease: 620 },
} as const;

const R = RIVER_ROAD;
const TAU = Math.PI * 2;

interface RoadPoint {
  x: number;
  y: number;
  /** Distance along the road from its start: below zero before it, past its length beyond its end. */
  s: number;
  tx: number;
  ty: number;
}

export interface RiverFix {
  /** How far from the road's middle, and which side: 1 the mountain, -1 the river. */
  d: number;
  side: number;
  /** Distance along the road, kept to its length, and the same not kept to it. */
  s: number;
  raw: number;
  pos: Vec;
  tangent: Vec;
}

function bend(y: number, from: number, to: number, phase: number): number {
  const ease = smoothstep(from, from + R.ease, y) * (1 - smoothstep(to - R.ease, to, y));
  let x = 0;
  R.bends.forEach((b, i) => (x += b.wide * Math.sin((TAU * y) / b.every + phase * (i + 1))));
  return x * ease;
}

function layRoad(): { points: RoadPoint[]; length: number } {
  const raw: Vec[] = [];
  const [a, b, c] = R.legs;
  const r1 = (b - a) / 2;
  const r2 = (c - b) / 2;
  for (let y = R.top - R.beyond; y < R.low; y += 6) raw.push({ x: a + bend(y, R.top, R.low, 0.4), y });
  for (let k = 0; k <= 160; k++) {
    const t = Math.PI * (1 - k / 160);
    raw.push({ x: a + r1 + r1 * Math.cos(t), y: R.low + r1 * Math.sin(t) * 0.92 });
  }
  for (let y = R.low - 6; y > R.high; y -= 6) raw.push({ x: b + bend(y, R.high, R.low, 2.1), y });
  for (let k = 0; k <= 160; k++) {
    const t = Math.PI * (1 - k / 160);
    raw.push({ x: b + r2 + r2 * Math.cos(t), y: R.high - r2 * Math.sin(t) * 0.92 });
  }
  for (let y = R.high + 6; y <= R.end + R.beyond; y += 6) raw.push({ x: c + bend(y, R.high, R.end, 3.7), y });
  const out: RoadPoint[] = [{ x: raw[0].x, y: raw[0].y, s: 0, tx: 0, ty: 1 }];
  let carried = 0;
  let s = 0;
  for (let i = 1; i < raw.length; i++) {
    const p = raw[i - 1];
    const q = raw[i];
    const span = Math.hypot(q.x - p.x, q.y - p.y);
    let at = R.spacing - carried;
    while (at <= span) {
      s += R.spacing;
      out.push({ x: p.x + ((q.x - p.x) * at) / span, y: p.y + ((q.y - p.y) * at) / span, s, tx: 0, ty: 1 });
      at += R.spacing;
    }
    carried = span - (at - R.spacing);
  }
  for (let i = 0; i < out.length; i++) {
    const p = out[Math.max(0, i - 1)];
    const q = out[Math.min(out.length - 1, i + 1)];
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    out[i].tx = (q.x - p.x) / len;
    out[i].ty = (q.y - p.y) / len;
  }
  // The road proper starts where the first leg reaches `top` and ends where the third reaches `end`.
  const lead = Math.round(R.beyond / R.spacing);
  const first = out[lead].s;
  for (const p of out) p.s -= first;
  return { points: out, length: out[out.length - 1 - lead].s };
}

const LAID = layRoad();
const POINTS = LAID.points;
const LEAD = Math.round(R.beyond / R.spacing);
/** The road's whole length, in world units. */
export const RIVER_LENGTH = LAID.length;

const CELL = 200;
const REACH = 1300;
const PAD = 1600;
const COLS = Math.ceil((RIVER.width + 2 * PAD) / CELL);
const bucket = (x: number, y: number): number => Math.floor((y + PAD) / CELL) * COLS + Math.floor((x + PAD) / CELL);
const buckets = new Map<number, number[]>();
{
  const n = Math.ceil(REACH / CELL);
  for (let i = 0; i < POINTS.length; i += 4) {
    const p = POINTS[i];
    const cx = Math.floor((p.x + PAD) / CELL);
    const cy = Math.floor((p.y + PAD) / CELL);
    for (let dy = -n; dy <= n; dy++) {
      for (let dx = -n; dx <= n; dx++) {
        if (cx + dx < 0 || cx + dx >= COLS) continue;
        const key = (cy + dy) * COLS + cx + dx;
        const list = buckets.get(key);
        if (!list) buckets.set(key, [i]);
        else if (list[list.length - 1] !== i) list.push(i);
      }
    }
  }
}

const FAR: RiverFix = { d: REACH, side: 1, s: 0, raw: 0, pos: { x: 0, y: 0 }, tangent: { x: 0, y: 1 } };

/** Where a point is against the road. Further than `REACH` from it the answer is only "far". */
export function riverRoadAt(x: number, y: number): RiverFix {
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
  let at = best;
  for (let i = Math.max(0, best - 3); i <= Math.min(POINTS.length - 1, best + 3); i++) {
    const p = POINTS[i];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) {
      bestD = d;
      at = i;
    }
  }
  const p = POINTS[at];
  const along = Math.max(-R.spacing, Math.min(R.spacing, (x - p.x) * p.tx + (y - p.y) * p.ty));
  const px = p.x + p.tx * along;
  const py = p.y + p.ty * along;
  const cross = (x - px) * -p.ty + (y - py) * p.tx;
  const d = Math.hypot(x - px, y - py);
  if (d >= REACH) return FAR;
  const raw = p.s + along;
  return { d, side: cross >= 0 ? 1 : -1, s: Math.max(0, Math.min(RIVER_LENGTH, raw)), raw, pos: { x: px, y: py }, tangent: { x: p.tx, y: p.ty } };
}

/** The road's middle at a distance along it, and the way it runs there. It carries on straight past both ends. */
export function riverRoadPoint(s: number): { pos: Vec; tangent: Vec } {
  const u = Math.max(-R.beyond + R.spacing, Math.min(RIVER_LENGTH + R.beyond - R.spacing, s)) / R.spacing + LEAD;
  const i = Math.max(0, Math.min(POINTS.length - 2, Math.floor(u)));
  const f = u - i;
  const p = POINTS[i];
  const q = POINTS[i + 1];
  const tx = p.tx + (q.tx - p.tx) * f;
  const ty = p.ty + (q.ty - p.ty) * f;
  const len = Math.hypot(tx, ty) || 1;
  return { pos: { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f }, tangent: { x: tx / len, y: ty / len } };
}

/** A point `across` from the road's middle at `s` along it: positive toward the mountain, negative toward the river. */
export function riverSpot(s: number, across: number): Vec {
  const at = riverRoadPoint(s);
  return { x: at.pos.x - at.tangent.y * across, y: at.pos.y + at.tangent.x * across };
}

export function riverRoadCurve(s: number): number {
  const a = riverRoadPoint(s - 30).tangent;
  const b = riverRoadPoint(s + 30).tangent;
  return Math.asin(Math.max(-1, Math.min(1, a.x * b.y - a.y * b.x))) / 60;
}

// --- the short cuts ------------------------------------------------------------------

interface CutPoint {
  x: number;
  y: number;
  t: number;
  tx: number;
  ty: number;
}

export interface RiverCut {
  kind: 'bridge' | 'tunnel';
  name: string;
  from: number;
  to: number;
  length: number;
  points: readonly CutPoint[];
}

function legAt(leg: number, y: number): number {
  let best = 0;
  let bestD = Infinity;
  for (const p of POINTS) {
    if (p.s < 0 || p.s > RIVER_LENGTH || Math.abs(p.x - R.legs[leg]) > 300) continue;
    const d = Math.abs(p.y - y);
    if (d < bestD) {
      bestD = d;
      best = p.s;
    }
  }
  return best;
}

function layCut(index: number): RiverCut {
  const C = R.cuts[index];
  const from = legAt(index, C.leave);
  const to = legAt(index + 1, C.join);
  const a = riverRoadPoint(from);
  const b = riverRoadPoint(to);
  // Both short cuts leave to the east of the leg they start on, and come in to the next from its west.
  const lean = (t: Vec): Vec => {
    const x = t.x * 0.55 + 0.84;
    const y = t.y * 0.55;
    const len = Math.hypot(x, y) || 1;
    return { x: x / len, y: y / len };
  };
  const ta = lean(a.tangent);
  const tb = lean(b.tangent);
  const mid = { x: (a.pos.x + b.pos.x) / 2, y: (a.pos.y + b.pos.y) / 2 + C.swing };
  const raw: Vec[] = [];
  const bez = (p0: Vec, c0: Vec, c1: Vec, p1: Vec, n: number): void => {
    for (let k = raw.length ? 1 : 0; k <= n; k++) {
      const u = k / n;
      const w = 1 - u;
      raw.push({
        x: w * w * w * p0.x + 3 * w * w * u * c0.x + 3 * w * u * u * c1.x + u * u * u * p1.x,
        y: w * w * w * p0.y + 3 * w * w * u * c0.y + 3 * w * u * u * c1.y + u * u * u * p1.y,
      });
    }
  };
  bez(a.pos, { x: a.pos.x + ta.x * C.arm, y: a.pos.y + ta.y * C.arm }, { x: mid.x - C.arm * 0.6, y: mid.y }, mid, 120);
  bez(mid, { x: mid.x + C.arm * 0.6, y: mid.y }, { x: b.pos.x - tb.x * C.arm, y: b.pos.y - tb.y * C.arm }, b.pos, 120);
  const points: CutPoint[] = [{ x: raw[0].x, y: raw[0].y, t: 0, tx: 0, ty: 1 }];
  let carried = 0;
  let t = 0;
  for (let i = 1; i < raw.length; i++) {
    const p = raw[i - 1];
    const q = raw[i];
    const span = Math.hypot(q.x - p.x, q.y - p.y);
    let at = R.spacing - carried;
    while (at <= span) {
      t += R.spacing;
      points.push({ x: p.x + ((q.x - p.x) * at) / span, y: p.y + ((q.y - p.y) * at) / span, t, tx: 0, ty: 1 });
      at += R.spacing;
    }
    carried = span - (at - R.spacing);
  }
  for (let i = 0; i < points.length; i++) {
    const p = points[Math.max(0, i - 1)];
    const q = points[Math.min(points.length - 1, i + 1)];
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    points[i].tx = (q.x - p.x) / len;
    points[i].ty = (q.y - p.y) / len;
  }
  return { kind: C.kind, name: C.name, from, to, length: t, points };
}

/** The short cuts, in order down the road: the trestle, then the tunnel. */
export const RIVER_CUTS: readonly RiverCut[] = R.cuts.map((_, i) => layCut(i));

const CUT_CELL = 120;
const CUT_REACH = 200;
const cutBuckets = new Map<number, [number, number][]>();
{
  const n = Math.ceil(CUT_REACH / CUT_CELL);
  RIVER_CUTS.forEach((c, ci) => c.points.forEach((p, pi) => {
    if (pi % 2) return;
    const cx = Math.floor(p.x / CUT_CELL);
    const cy = Math.floor(p.y / CUT_CELL);
    for (let dy = -n; dy <= n; dy++) {
      for (let dx = -n; dx <= n; dx++) {
        const key = (cy + dy) * 4096 + cx + dx;
        const list = cutBuckets.get(key);
        if (!list) cutBuckets.set(key, [[ci, pi]]);
        else list.push([ci, pi]);
      }
    }
  }));
}

/** Where a point is against the nearest short cut, or null when none is within a couple of hundred units. */
export function riverCutAt(x: number, y: number): WayFix | null {
  const list = cutBuckets.get(Math.floor(y / CUT_CELL) * 4096 + Math.floor(x / CUT_CELL));
  if (!list) return null;
  let ci = -1;
  let pi = -1;
  let bestD = Infinity;
  for (const [c, i] of list) {
    const p = RIVER_CUTS[c].points[i];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) {
      bestD = d;
      ci = c;
      pi = i;
    }
  }
  const cut = RIVER_CUTS[ci];
  for (let i = Math.max(0, pi - 1); i <= Math.min(cut.points.length - 1, pi + 1); i++) {
    const p = cut.points[i];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) {
      bestD = d;
      pi = i;
    }
  }
  const p = cut.points[pi];
  const along = Math.max(-R.spacing, Math.min(R.spacing, (x - p.x) * p.tx + (y - p.y) * p.ty));
  const px = p.x + p.tx * along;
  const py = p.y + p.ty * along;
  const d = Math.hypot(x - px, y - py);
  if (d >= CUT_REACH) return null;
  const k = Math.max(0, Math.min(1, (p.t + along) / cut.length));
  return { on: 'cut', cut: ci, d, s: cut.from + (cut.to - cut.from) * k, pos: { x: px, y: py }, tangent: { x: p.tx, y: p.ty }, t: k * cut.length, of: cut.length, wide: 1 };
}

/** The middle of each short cut, end to end, for whoever draws it. */
export function riverCutLines(): Vec[][] {
  return RIVER_CUTS.map((c) => c.points.filter((_, i) => i % 2 === 0 || i === c.points.length - 1).map((p) => ({ x: p.x, y: p.y })));
}

/**
 * Where a sled is against what it can drive on: the road when it is on or beside it, else a short cut when one is
 * nearer, else the road again however far off it is.
 */
export function riverWayAt(x: number, y: number): WayFix {
  const road = riverRoadAt(x, y);
  if (road.d > R.shoulder) {
    const cut = riverCutAt(x, y);
    if (cut && cut.d < road.d) return cut;
  }
  return { on: 'road', cut: -1, d: road.d, s: road.s, pos: road.pos, tangent: road.tangent, t: 0, of: 0, wide: 1 };
}

/** The middle of the road, end to end, for whoever draws it. */
export function riverRoadLine(step = 28): Vec[] {
  const line: Vec[] = [];
  for (let s = 0; s < RIVER_LENGTH; s += step) line.push(riverRoadPoint(s).pos);
  line.push(riverRoadPoint(RIVER_LENGTH).pos);
  return line;
}

/** The middle of the river beside the road, from before its start to past its end, for whoever draws it. */
export function riverLine(step = 40): Vec[] {
  const line: Vec[] = [];
  for (let s = -R.beyond + 60; s <= RIVER_LENGTH + R.beyond - 60; s += step) line.push(riverSpot(s, -R.river.at));
  return line;
}

// --- the ground --------------------------------------------------------------------

/** How high the road stands at a distance along it. */
export function riverRoadLevel(s: number): number {
  let h = R.level;
  R.roll.forEach((w, i) => (h += w.high * Math.sin((TAU * s) / w.every + 1.3 * i)));
  return h;
}

/** Where along the road each crest stands: clear of the hairpins, the short cuts' ends and both ends. */
export const RIVER_CRESTS: readonly { s: number; high: number }[] = (() => {
  const rng = stream('river-road', 'crests');
  const out: { s: number; high: number }[] = [];
  const ends = RIVER_CUTS.flatMap((c) => [c.from, c.to]);
  let s = 1100;
  while (s < RIVER_LENGTH - 1400) {
    const clear = Math.abs(riverRoadCurve(s)) < 0.0016 && ends.every((e) => Math.abs(e - s) > 500);
    if (clear) out.push({ s, high: rng.range(R.crest.high[0], R.crest.high[1]) });
    s += clear ? rng.range(R.crest.every[0], R.crest.every[1]) : 160;
  }
  return out;
})();

function crestAt(s: number): number {
  let h = 0;
  for (const c of RIVER_CRESTS) {
    const k = (s - c.s) / R.crest.long;
    if (k > -3 && k < 3) h += c.high * Math.exp(-k * k);
  }
  return h;
}

/** 0..1: how much of a cliff the grade under the road is at a distance along it. None near either end. */
export function cliffShare(s: number): number {
  const wave = 0.5 + 0.5 * Math.sin((TAU * s) / R.grade.every + 0.9);
  return smoothstep(0.55, 0.85, wave) * smoothstep(600, 1500, s) * (1 - smoothstep(RIVER_LENGTH - 2200, RIVER_LENGTH - 1200, s));
}

/** 0..1: how far into the slide a place along the road is, where the snow it brought down eased the grade. */
function slideEase(raw: number): number {
  const S = R.slide;
  return smoothstep(RIVER_LENGTH - S.from - S.ease, RIVER_LENGTH - S.from, raw);
}

/** 0..1: inside the path the slide ran, given how far along the road and how far across (positive up the mountain). */
export function slideShare(raw: number, across: number): number {
  const S = R.slide;
  const k = Math.max(0, Math.min(1, (R.wall.to - across) / (R.wall.to + R.river.at)));
  const half = S.half[0] + (S.half[1] - S.half[0]) * k;
  const off = Math.abs(raw - (RIVER_LENGTH + S.middle));
  return (1 - smoothstep(half * 0.82, half, off)) * (1 - smoothstep(R.wall.to - 60, R.wall.to + 40, across)) * (1 - smoothstep(R.river.at - R.river.half - 10, R.river.at - R.river.half + 30, -across));
}

/** How far a point is from the middle of the river, or Infinity on the mountain's side or far from the road. */
export function riverGap(x: number, y: number): number {
  const fix = riverRoadAt(x, y);
  return fix.side < 0 && fix.d < REACH ? Math.abs(fix.d - R.river.at) : Infinity;
}

/** The country with no short cut through it. */
function country(x: number, y: number, fix: RiverFix): number {
  const d = fix.d;
  if (d >= REACH) return R.level + R.wall.high + R.wall.rough * (valueNoise(x / 130, y / 130) - 0.5);
  // The road's own height, forgotten far from it so that both sides meet the same far hills.
  const own = R.level + (riverRoadLevel(fix.raw) - R.level) * (1 - smoothstep(520, 1200, d));
  let h = own;
  if (fix.side > 0) {
    h += R.wall.high * smoothstep(R.wall.from, R.wall.to, d);
    h += R.wall.rough * (valueNoise(x / 130, y / 130) - 0.5) * smoothstep(R.wall.from, R.wall.from + 220, d);
  } else {
    const G = R.grade;
    const ease = slideEase(fix.raw);
    const cliff = cliffShare(fix.s) * (1 - ease);
    const drop = G.drop * (1 - (1 - R.slide.gentle) * ease);
    h -= drop * smoothstep(G.from, G.to + (G.cliff - G.to) * cliff, d);
    h -= R.river.deep * (1 - smoothstep(R.river.half, R.river.bank, Math.abs(d - R.river.at)));
    h += (drop + R.wall.high) * smoothstep(R.far.from, R.far.to, d);
    h += 7 * (valueNoise(x / 90, y / 90) - 0.5) * smoothstep(G.from, G.from + 60, d) * smoothstep(R.river.bank, R.river.bank + 40, Math.abs(d - R.river.at));
    h += R.wall.rough * (valueNoise(x / 130, y / 130) - 0.5) * smoothstep(R.far.from + 200, R.far.to, d);
  }
  // What the slide left: heaped on the road where it crossed, lumped all the way down.
  const share = fix.raw > RIVER_LENGTH - R.slide.from - 200 ? slideShare(fix.raw, d * fix.side) : 0;
  if (share > 0) {
    h += R.slide.heap * share * (1 - smoothstep(60, 190, d)) * smoothstep(RIVER_LENGTH - R.slide.from, RIVER_LENGTH + 40, fix.raw);
    h += R.slide.lumps * share * (valueNoise(x / 38, y / 38) - 0.35);
  }
  return h;
}

function cutLevel(cut: WayFix): number {
  const c = RIVER_CUTS[cut.cut];
  const k = cut.t / cut.of;
  return riverRoadLevel(c.from) + (riverRoadLevel(c.to) - riverRoadLevel(c.from)) * k;
}

/** How far to the left of a short cut's middle a point is, going out along it (below zero: to the right). */
function leftOf(cut: WayFix, x: number, y: number): number {
  return (x - cut.pos.x) * cut.tangent.y - (y - cut.pos.y) * cut.tangent.x;
}

function gapIn(cut: WayFix, x: number, y: number): boolean {
  const P = R.planks;
  for (const g of P.gaps) {
    if (Math.abs(cut.t - g.at) > P.long / 2) continue;
    const across = leftOf(cut, x, y) * g.side;
    if (across > -P.past && across <= R.cuts[cut.cut].soft + 2) return true;
  }
  return false;
}

/** Over a hole in the trestle's deck, where the planks are gone. */
export function riverPlankGap(x: number, y: number): boolean {
  const cut = riverCutAt(x, y);
  return !!cut && R.cuts[cut.cut].kind === 'bridge' && gapIn(cut, x, y);
}

/** A place on a short cut: `t` along it from where it leaves the road, `left` of its middle going out. */
export function riverCutSpot(index: number, t: number, left: number): Vec {
  const cut = RIVER_CUTS[index];
  const p = cut.points[Math.max(0, Math.min(cut.points.length - 1, Math.round(t / R.spacing)))];
  const along = t - p.t;
  return { x: p.x + p.tx * along + p.ty * left, y: p.y + p.ty * along - p.tx * left };
}

/** The holes in the trestle's deck, for whoever draws them: each one's four corners. */
export function riverPlankGaps(): { at: number; side: number; corners: Vec[] }[] {
  const index = R.cuts.findIndex((c) => c.kind === 'bridge');
  const P = R.planks;
  const edge = R.cuts[index].soft + 2;
  const spot = (t: number, left: number): Vec => riverCutSpot(index, t, left);
  return P.gaps.map((g) => ({
    at: g.at, side: g.side,
    corners: [spot(g.at - P.long / 2, -P.past * g.side), spot(g.at + P.long / 2, -P.past * g.side), spot(g.at + P.long / 2, edge * g.side), spot(g.at - P.long / 2, edge * g.side)],
  }));
}

/**
 * How far left of the trestle's middle to be at a place along it to keep planks under the sled: the whole half,
 * well before each gap and until it is passed. Nothing on the rest of it.
 */
export function trestleLine(t: number): number {
  const P = R.planks;
  let best = 0;
  let near = Infinity;
  for (const g of P.gaps) {
    const off = Math.abs(t - g.at);
    if (off < near) {
      near = off;
      best = -g.side * 10 * (1 - smoothstep(P.long / 2 + 20, P.long / 2 + 130, off));
    }
  }
  return best;
}

let roofed: { cut: number; from: number; to: number } | null = null;
/** The stretch of the tunnel the mountain stands over: which short cut, and from which of its points to which. */
export function riverRoof(): { cut: number; from: number; to: number } {
  if (roofed) return roofed;
  const index = R.cuts.findIndex((c) => c.kind === 'tunnel');
  const cut = RIVER_CUTS[index];
  const C = R.cuts[index];
  let from = -1;
  let to = -1;
  for (let i = 0; i < cut.points.length; i++) {
    const p = cut.points[i];
    const floor = riverHeight(p.x, p.y);
    const side = (k: number): number => riverHeight(p.x - p.ty * k * (C.wall + 30), p.y + p.tx * k * (C.wall + 30)) - floor;
    if (side(1) < R.roof.high + R.roof.over || side(-1) < R.roof.high + R.roof.over) continue;
    if (from < 0) from = i;
    to = i;
  }
  roofed = { cut: index, from: Math.max(0, from), to: Math.max(0, to) };
  return roofed;
}

/** 0..1: under the tunnel's roof, easing in over the first and last few lengths of it. */
export function underRoof(x: number, y: number): number {
  const cut = riverCutAt(x, y);
  if (!cut) return 0;
  const roof = riverRoof();
  if (cut.cut !== roof.cut || cut.d > R.cuts[cut.cut].wall) return 0;
  const a = RIVER_CUTS[roof.cut].points[roof.from].t;
  const b = RIVER_CUTS[roof.cut].points[roof.to].t;
  return smoothstep(a - 20, a + 60, cut.t) * (1 - smoothstep(b - 60, b + 20, cut.t));
}

/**
 * 0..1: under the roof or coming up to it, from either end. A camera that has to be down inside the tunnel with
 * the sled has this much warning: `lead` before the mouth it starts down, and it is down `set` before it.
 * The same on the way out: a camera a boom's length behind the sled is still under the roof when the sled is not.
 */
export const ROOF_NEAR = { lead: 540, set: 270 } as const;
export function nearRoof(x: number, y: number): number {
  const cut = riverCutAt(x, y);
  if (!cut) return 0;
  const roof = riverRoof();
  if (cut.cut !== roof.cut || cut.d > R.cuts[cut.cut].wall + 30) return 0;
  const a = RIVER_CUTS[roof.cut].points[roof.from].t;
  const b = RIVER_CUTS[roof.cut].points[roof.to].t;
  return smoothstep(a - ROOF_NEAR.lead, a - ROOF_NEAR.set, cut.t) * (1 - smoothstep(b + ROOF_NEAR.set, b + ROOF_NEAR.lead, cut.t));
}

/** Where a sled that left a short cut the hard way is stood again: the end of it that it came on by. */
export function riverCutMouth(index: number, way: 1 | -1): { pos: Vec; tangent: Vec } {
  const pts = RIVER_CUTS[index].points;
  const p = pts[way === 1 ? 12 : pts.length - 13];
  return { pos: { x: p.x, y: p.y }, tangent: { x: p.tx, y: p.ty } };
}

/** The height of the snow at a point of the gorge. With `holes` false the trestle's deck is whole: what a sled's runners are on until it is through one. */
export function riverHeight(x: number, y: number, holes = true): number {
  const fix = riverRoadAt(x, y);
  const d = fix.d;
  let h = country(x, y, fix);
  const onRoad = fix.raw >= 0 && fix.raw <= RIVER_LENGTH ? 1 - smoothstep(R.packed + 8, R.shoulder + 22, d) : 0;
  if (onRoad > 0) h += crestAt(fix.s) * (1 - smoothstep(R.crest.half, R.crest.half + 26, d));
  const cut = riverCutAt(x, y);
  let open = 1;
  if (cut) {
    const C = R.cuts[cut.cut];
    if (cut.d < C.wall) {
      // Level from end to end: a slot through the spur, a deck over the river. Where it leaves the road it is the road's.
      const k = (1 - smoothstep(C.soft, C.wall, cut.d)) * smoothstep(R.shoulder - 6, R.timber + 30, d);
      let level = cutLevel(cut);
      if (C.kind === 'bridge') level += R.planks.high * Math.sin((TAU * cut.t) / R.planks.every) * smoothstep(120, 200, Math.min(cut.t, cut.of - cut.t));
      // Where the planks are gone there is no deck: the drop under it, as far as the gorge is open there.
      if (holes && C.kind === 'bridge' && gapIn(cut, x, y)) level = Math.min(level, Math.max(h, level - R.planks.drop));
      h += (level - h) * k;
    }
    open = smoothstep(C.soft, C.wall + 20, cut.d);
  }
  // The ploughed edge, with a gap in it where a short cut leaves the road.
  const b = (d - R.berm.at) / R.berm.wide;
  if (b > -3 && b < 3 && fix.raw >= 0 && fix.raw <= RIVER_LENGTH - R.slide.from) h += R.berm.high * Math.exp(-b * b) * open;
  return h;
}

function inYard(x: number, y: number): boolean {
  const a = riverRoadPoint(0).pos;
  return Math.hypot(x - a.x, y - a.y) < R.yard;
}

/** 0..1: how thick the timber is. Thick on the mountain, thin on the grade, none on the road, the river, the short cuts or where the slide ran. */
export function riverForest(x: number, y: number): number {
  const fix = riverRoadAt(x, y);
  const d = fix.d;
  if (d < R.timber || inYard(x, y)) return 0;
  const cut = riverCutAt(x, y);
  if (cut && cut.d < R.cuts[cut.cut].wall + 16) return 0;
  if (fix.raw > RIVER_LENGTH - R.slide.from - 260 && slideShare(fix.raw, d * fix.side) > 0.05) return 0;
  const clump = valueNoise(x / 260 + 3, y / 260 - 8);
  if (d >= REACH) return 0.35 * (0.5 + clump);
  if (fix.side > 0) return (0.42 + 0.4 * smoothstep(R.timber, 190, d)) * (0.55 + 0.6 * clump) * (1 - 0.45 * smoothstep(R.wall.to - 120, R.wall.to + 200, d));
  if (Math.abs(d - R.river.at) < R.river.bank + 12) return 0;
  // A cliff grows nothing; the grade grows a few, and the bench across the river more.
  const grade = d < R.river.at ? 0.34 * (1 - cliffShare(fix.s)) : 0.5;
  return grade * (0.5 + 0.7 * clump);
}

let planted: RegionProp[] | null = null;

/** The gorge's trees and boulders, planted once from a fixed stream. */
export function riverScenery(): readonly RegionProp[] {
  if (planted) return planted;
  const rng = stream('river-road', 'scenery');
  const out: RegionProp[] = [];
  for (let y = 40; y < RIVER.height - 40; y += 54) {
    for (let x = 40; x < RIVER.width - 40; x += 62) {
      const p = { x: x + rng.range(-22, 22), y: y + rng.range(-19, 19) };
      const roll = rng.next();
      const kind = rng.next();
      const variant = rng.int(0, 3);
      const size = rng.next();
      const density = riverForest(p.x, p.y);
      const fix = riverRoadAt(p.x, p.y);
      if (density <= 0) continue;
      if (roll >= density * (fix.d > 460 ? 0.4 : 1)) {
        // Rock shows through on the grade and along the river's banks.
        const rocky = fix.side < 0 && fix.d < R.far.from ? 0.972 : 0.992;
        if (roll > rocky && fix.d > 110) out.push({ kind: 'rock', variant: variant % 2, pos: p, scale: 0.7 + 0.6 * size });
        continue;
      }
      const old = kind < 0.16;
      out.push({ kind: old ? 'old-spruce' : 'spruce', variant, pos: p, scale: old ? 1.15 + 0.25 * size : 0.85 + 0.3 * size });
    }
  }
  planted = out;
  return out;
}

/** In the river: on its ice and open water, between its banks. Nobody stands here and no sled comes out of it running. */
export function inRiver(x: number, y: number): boolean {
  if (riverGap(x, y) > R.river.half) return false;
  const cut = riverCutAt(x, y);
  return !(cut && cut.d <= R.cuts[cut.cut].soft);
}

/** The snow a sled has under it: packed on the road and the short cuts, soft on the shoulder, deep beyond, and the river is the river. */
export function riverSnow(x: number, y: number): SnowmobileSnow {
  const fix = riverRoadAt(x, y);
  const road = fix.raw >= -40 && fix.raw <= RIVER_LENGTH + 40;
  if ((road && fix.d <= R.packed) || inYard(x, y)) return 'packed';
  const cut = riverCutAt(x, y);
  if (cut) {
    const C = R.cuts[cut.cut];
    if (cut.d <= C.packed) return 'packed';
    if (cut.d <= C.soft) return 'soft';
  }
  return road && fix.d <= R.shoulder ? 'soft' : 'deep';
}

function riverSurface(p: Vec): RegionSurface {
  if (riverGap(p.x, p.y) <= R.river.half) return 'icy';
  const snow = riverSnow(p.x, p.y);
  return snow === 'packed' ? 'groomed' : snow === 'soft' ? 'tracked' : 'deep';
}

function riverSlope(p: Vec): { fall: Vec; pitch: number } {
  const gx = (riverHeight(p.x + 10, p.y) - riverHeight(p.x - 10, p.y)) / 20;
  const gy = (riverHeight(p.x, p.y + 10) - riverHeight(p.x, p.y - 10)) / 20;
  const pitch = Math.hypot(gx, gy);
  return pitch < 1e-4 ? { fall: { x: 0, y: 1 }, pitch: 0 } : { fall: { x: -gx / pitch, y: -gy / pitch }, pitch };
}

/** Ground somebody on foot can be on: the road and its shoulders, the grade down to the river's bank, the slide. Not the river, not a cliff, not the mountain's wall. */
export function riverWalkable(p: Vec): boolean {
  const fix = riverRoadAt(p.x, p.y);
  if (fix.d >= REACH) return false;
  if (fix.side > 0) return fix.d < R.wall.from + 190;
  if (fix.d > R.river.at - R.river.half - 4) return false;
  return cliffShare(fix.s) * (1 - slideEase(fix.raw)) < 0.5 || fix.d < R.grade.from;
}

export const RIVER_TERRAIN: RegionTerrain = {
  id: 'river',
  name: 'The River Road',
  width: RIVER.width,
  height: RIVER.height,
  playBounds: RIVER_PLAY,
  skirt: RIVER_SKIRT,
  elevation: riverHeight,
  terrainHeight: riverHeight,
  rockAt: () => 0,
  forestDensity: riverForest,
  slopeAt: riverSlope,
  windExposure: () => 0.3,
  treelineY: () => 0,
  inRock: () => false,
  rocks: [],
  walls: () => [],
  scenery: riverScenery,
  openSnow: (p, margin) => riverRoadAt(p.x, p.y).d < R.timber - margin * 0.5 || inYard(p.x, p.y) || riverForest(p.x, p.y) <= 0,
  routeClearance: (p) => Math.max(R.shoulder - riverRoadAt(p.x, p.y).d, ...R.cuts.map((c, i) => { const cut = riverCutAt(p.x, p.y); return cut && cut.cut === i ? c.soft - cut.d : -Infinity; })),
  baseSurface: riverSurface,
  features: [],
  steepAt: () => false,
};

// --- the sled's world, and a hand to drive it --------------------------------------------

export function riverSledWorld(solid: (from: Vec, to: Vec) => SnowmobileSolid | null): SnowmobileWorld {
  return {
    heightAt: (x, y) => riverHeight(x, y, false),
    snowAt: riverSnow,
    solid,
    blocked: (_from, to) => {
      const b = RIVER_PLAY;
      if (to.x < b.minX || to.x > b.maxX || to.y < b.minY || to.y > b.maxY) return 'The gorge closes in here. Back to the road.';
      const fix = riverRoadAt(to.x, to.y);
      // Nothing stops a sled going over the edge on the river's side: the river does that.
      if (fix.side < 0 ? fix.d <= R.river.at + R.river.half + 30 : fix.d <= R.leash) return fix.raw > RIVER_LENGTH + 30 && fix.d < R.shoulder ? 'The slide is across the road. This is as far as the sled goes.' : null;
      const cut = riverCutAt(to.x, to.y);
      return cut && cut.d <= R.cuts[cut.cut].leash ? null : fix.side > 0 ? 'The mountain is too steep. Back to the road.' : 'Too far from the road. Back to it.';
    },
  };
}

export const RIVER_PILOT = { ahead: 46, aheadPerSpeed: 0.34, steer: 2.6, grip: 330, brakeOver: 1.08 } as const;

/** A driver for the road: toward the slide with `way` 1, back to the resort with -1. It keeps to the road and takes neither short cut. */
export function riverPilot(pos: Vec, heading: number, speed: number, way: 1 | -1, pace = 1): SnowmobileInput {
  const fix = riverRoadAt(pos.x, pos.y);
  const reach = RIVER_PILOT.ahead + RIVER_PILOT.aheadPerSpeed * speed;
  const aim = riverRoadPoint(fix.s + way * reach).pos;
  let turn = Math.atan2(aim.y - pos.y, aim.x - pos.x) - heading;
  while (turn > Math.PI) turn -= TAU;
  while (turn < -Math.PI) turn += TAU;
  let curve = 0;
  for (let k = 0; k <= 4; k++) curve = Math.max(curve, Math.abs(riverRoadCurve(fix.s + way * (reach * 0.5 + k * speed * 0.22))));
  const limit = curve > 1e-5 ? Math.sqrt(RIVER_PILOT.grip / curve) : Infinity;
  const fast = speed > limit;
  return {
    throttle: fast || Math.abs(turn) > 1.1 ? 0 : pace,
    brake: speed > limit * RIVER_PILOT.brakeOver ? Math.min(1, (speed - limit) / 60) : 0,
    steer: Math.max(-1, Math.min(1, turn * RIVER_PILOT.steer)),
  };
}

export const RIVER_START = { s: 70, ...riverRoadPoint(70) };
export const RIVER_END = { s: RIVER_LENGTH - 80, ...riverRoadPoint(RIVER_LENGTH - 80) };
