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
  packed: 72,
  shoulder: 98,
  timber: 112,
  /** The plowed edge: how far out it stands, how high and how wide. */
  berm: { at: 83, high: 4, wide: 7 },
  /** Further from the road than this a sled is turned back. */
  leash: 290,
  /** The valley's sides: flat to `from`, risen by `high` at `to`. */
  wall: { from: 170, to: 540, high: 95 },
  /** A crest across the middle of the road: how high, how long, how far either side of the middle, and how far apart they come. */
  crest: { high: [7, 10], long: 44, half: 30, every: [1500, 2300] },
  /**
   * The big jumps: banks of plowed snow against one side of the road or the other, out of the way of anyone who
   * holds the middle. Each is a ramp up to a short level top from either way along the road, so the snow stops
   * rising all at once and a fast sled keeps going up. How high, how long the ramp and the top, where across the
   * road it stands, how far either side of that it is full height and how far its sides take to fall away, and how
   * far apart they come.
   */
  bank: { high: [16, 21], ramp: 80, top: 28, at: 50, half: 10, edge: 13, every: [620, 980] },
  /**
   * The short cuts: tight tracks through the deep timber across the inside of each hairpin. Where on the legs each
   * leaves and rejoins the road, how far past them it swings, how it wanders, half its packed width, where its soft
   * edge ends and the trees start, and how far from it a sled may stray.
   */
  cut: {
    ends: [{ leave: 9150, join: 9150, swing: 620 }, { leave: 2550, join: 2550, swing: -620 }],
    arm: 760,
    wander: { wide: 16, every: 560 },
    packed: 25,
    soft: 34,
    timber: 42,
    leash: 110,
    /**
     * Each end of a short cut opens out where it meets the road: `wide` times its width at the road, back to its own
     * by `long` along it. That is where a sled comes down off the jump in.
     */
    apron: { long: 520, wide: 2 },
    /**
     * The jump in: a bank of snow across each end of a short cut, at the edge of the road. A ramp up from either way
     * to a short level top, `at` along the cut, so a sled turned into it at speed is thrown over the road's ploughed
     * edge and comes down on the short cut's apron, up among the trees. How high, how long the ramp and the top, and
     * how far either side of the cut's middle it is full height.
     */
    jump: { at: 150, high: 13, ramp: 70, top: 22, half: 34, edge: 14, bench: 6 },
  },
  /**
   * The big hill in the middle of the valley, and the way over the top of it. The middle leg swings `swing` out to
   * the west round its foot between `from` and `to` up the map, with its small bends eased out over `ease` either
   * side so the whole sweep can be taken flat out. The way over leaves the road at `leave`, peels off it over `peel`
   * to run straight up the hill's `axis`, and comes back to the road at `join`. `profile` is how high the hill stands
   * along that line, as [height up the map, rise]: a steep climb from the south, a short level top, the launch rock
   * at its far edge (`rock`), a steep face to land on, the field of pillows, and the run out to the road. Across the
   * line it is level for `flat` (`fieldFlat` through the pillows) and falls away to nothing by `wide`, or sooner
   * where the road is nearer than that: it never comes within `clear` of the road's middle.
   */
  hill: {
    from: 7250,
    to: 3850,
    swing: 850,
    ease: 500,
    leave: 7080,
    join: 4020,
    peel: 420,
    axis: 3230,
    profile: [[6650, 0], [6400, 60], [5800, 300], [5560, 340], [5460, 340], [5230, 245], [4700, 65], [4450, 0]],
    flat: 70,
    fieldFlat: 250,
    wide: 680,
    clear: 130,
    /** The way up: half its packed width, where its soft edge ends, and how far past that the trees start and a sled is turned back. */
    packed: 58,
    soft: 76,
    timber: 12,
    leash: 90,
    /** The pillow field: between which heights up the map, and how far either side of the line it is open powder. */
    field: { from: 5400, to: 4560, ease: 150, half: 250 },
    /** The launch rock: where its lip is, how high, how long the ramp up it, how short its back, and how wide. */
    rock: { at: 5460, high: 12, ramp: 64, back: 12, half: 34, edge: 14 },
    /**
     * The pillows: rows this far apart down the field, this far apart across it, how far each is moved, and how big
     * they come. Each runs out level from the hill behind it, `run` times its roundness long, and drops off its
     * downhill edge in `drop` times that: a sled is carried out onto it and falls off the end onto the next.
     */
    pillows: { rows: [5190, 4630], every: 92, across: 100, jitter: 24, skip: 0.18, round: [26, 33], high: [13, 19], run: 1.5, drop: 0.5 },
  },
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

/** Where a point is against whatever a sled can drive on: the road, or a short cut through the timber. */
export interface WayFix {
  /** Which it is nearest, and for a short cut which one. */
  on: 'road' | 'cut';
  cut: number;
  /** How far from the middle of it. */
  d: number;
  /** How far along the road this counts as: on a short cut, between where it leaves the road and where it rejoins. */
  s: number;
  /** The nearest point on it, and the way it runs there, toward the far end of the road. */
  pos: Vec;
  tangent: Vec;
  /** On a short cut: how far along it from where it leaves the road, how long it is, and how many times its own width it is here. */
  t: number;
  of: number;
  wide: number;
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

/** The middle leg's own place across the valley at a height up the map: its bends, and the long sweep west round the foot of the hill. */
function legTwoX(y: number): number {
  const H = ROAD.hill;
  const sweep = y > H.to && y < H.from ? H.swing * 0.5 * (1 - Math.cos((TAU * (y - H.to)) / (H.from - H.to))) : 0;
  const straight = smoothstep(H.to - H.ease, H.to, y) * (1 - smoothstep(H.from, H.from + H.ease, y));
  return ROAD.legs[1] + bend(y, ROAD.high, ROAD.low, 2.1) * (1 - straight) - sweep;
}

function layRoad(): RoadPoint[] {
  const raw: Vec[] = [];
  const [a, b, c] = ROAD.legs;
  const r = ROAD.hairpin;
  void b;
  for (let y = ROAD.top; y < ROAD.low; y += 6) raw.push({ x: a + bend(y, ROAD.top, ROAD.low, 0.4), y });
  // Round the bottom of the valley to the second leg.
  for (let k = 0; k <= 160; k++) {
    const t = Math.PI * (1 - k / 160);
    raw.push({ x: a + r + r * Math.cos(t), y: ROAD.low + r * Math.sin(t) * 0.92 });
  }
  for (let y = ROAD.low - 6; y > ROAD.high; y -= 6) raw.push({ x: legTwoX(y), y });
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

// --- the short cuts ------------------------------------------------------------------

interface CutPoint {
  x: number;
  y: number;
  /** Distance along the short cut from where it leaves the road. */
  t: number;
  tx: number;
  ty: number;
}

export interface ShortCut {
  /** Where along the road it leaves and rejoins, and its own length. */
  from: number;
  to: number;
  length: number;
  points: readonly CutPoint[];
}

/** How far along the road a leg is at a height up the map: `leg` 0, 1 or 2. */
function legAt(leg: number, y: number): number {
  let best = 0;
  let bestD = Infinity;
  for (const p of POINTS) {
    if (Math.abs(p.x - ROAD.legs[leg]) > 400) continue;
    const d = Math.abs(p.y - y);
    if (d < bestD) {
      bestD = d;
      best = p.s;
    }
  }
  return best;
}

function layCut(index: number): ShortCut {
  const C = ROAD.cut;
  const e = C.ends[index];
  const from = legAt(index, e.leave);
  const to = legAt(index + 1, e.join);
  const a = roadPoint(from);
  const b = roadPoint(to);
  // It leaves the road forward and to the inside of the hairpin, and comes back to it the same way.
  const lean = (t: Vec, inward: number): Vec => {
    const x = t.x * 0.62 + inward * 0.78;
    const y = t.y * 0.62;
    const len = Math.hypot(x, y) || 1;
    return { x: x / len, y: y / len };
  };
  const ta = lean(a.tangent, 1);
  const tb = lean(b.tangent, 1);
  const mid = { x: (a.pos.x + b.pos.x) / 2, y: (a.pos.y + b.pos.y) / 2 + e.swing };
  // Two curves through the far point of the swing, with its wander laid across them.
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
  let total = 0;
  const along: number[] = [0];
  for (let i = 1; i < raw.length; i++) along.push((total += Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y)));
  const bent = raw.map((p, i) => {
    const q = raw[Math.min(raw.length - 1, i + 1)];
    const o = raw[Math.max(0, i - 1)];
    const len = Math.hypot(q.x - o.x, q.y - o.y) || 1;
    const ease = smoothstep(0, 320, along[i]) * (1 - smoothstep(total - 320, total, along[i]));
    const w = C.wander.wide * Math.sin((TAU * along[i]) / C.wander.every + index * 1.7) * ease;
    return { x: p.x - ((q.y - o.y) / len) * w, y: p.y + ((q.x - o.x) / len) * w };
  });
  // The same track at even spacing.
  const points: CutPoint[] = [{ x: bent[0].x, y: bent[0].y, t: 0, tx: 0, ty: 1 }];
  let carried = 0;
  let t = 0;
  for (let i = 1; i < bent.length; i++) {
    const p = bent[i - 1];
    const q = bent[i];
    const span = Math.hypot(q.x - p.x, q.y - p.y);
    let at = ROAD.spacing - carried;
    while (at <= span) {
      t += ROAD.spacing;
      points.push({ x: p.x + ((q.x - p.x) * at) / span, y: p.y + ((q.y - p.y) * at) / span, t, tx: 0, ty: 1 });
      at += ROAD.spacing;
    }
    carried = span - (at - ROAD.spacing);
  }
  for (let i = 0; i < points.length; i++) {
    const p = points[Math.max(0, i - 1)];
    const q = points[Math.min(points.length - 1, i + 1)];
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    points[i].tx = (q.x - p.x) / len;
    points[i].ty = (q.y - p.y) / len;
  }
  return { from, to, length: t, points };
}

/** The short cuts, in order down the road. */
export const SHORT_CUTS: readonly ShortCut[] = ROAD.cut.ends.map((_, i) => layCut(i));

// --- the big hill, and the way over it ---------------------------------------------------

/** The line over the hill at a height up the map: on the road at both ends, straight up the hill's axis between. */
function hillLineX(y: number): number {
  const H = ROAD.hill;
  const e = 1 - smoothstep(0, H.peel, Math.min(H.leave - y, y - H.join));
  return H.axis + (legTwoX(y) - H.axis) * e;
}

/** A curve through the profile's points that never overshoots them: how high the hill stands on its line at `y`. */
const hillProfile: (y: number) => number = (() => {
  const P = [...ROAD.hill.profile].sort((a, b) => a[0] - b[0]);
  const n = P.length;
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(P[i + 1][0] - P[i][0]);
    m.push((P[i + 1][1] - P[i][1]) / dx[i]);
  }
  const t: number[] = [0];
  for (let i = 1; i < n - 1; i++) t.push(m[i - 1] * m[i] <= 0 ? 0 : (3 * (dx[i - 1] + dx[i])) / ((2 * dx[i] + dx[i - 1]) / m[i - 1] + (dx[i] + 2 * dx[i - 1]) / m[i]));
  t.push(0);
  return (y: number): number => {
    if (y <= P[0][0] || y >= P[n - 1][0]) return 0;
    let i = 0;
    while (y > P[i + 1][0]) i++;
    const u = (y - P[i][0]) / dx[i];
    const u2 = u * u;
    const u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * P[i][1] + (u3 - 2 * u2 + u) * dx[i] * t[i] + (-2 * u3 + 3 * u2) * P[i + 1][1] + (u3 - u2) * dx[i] * t[i + 1];
  };
})();

/** 0..1: how much of the pillow field a height up the map is in. */
function fieldShare(y: number): number {
  const F = ROAD.hill.field;
  return smoothstep(F.to - F.ease, F.to, y) * (1 - smoothstep(F.from, F.from + F.ease, y));
}

/** How far either side of the hill's line its snow can be driven at a height up the map. */
const hillSoft = (y: number): number => ROAD.hill.soft + (ROAD.hill.field.half - ROAD.hill.soft) * fieldShare(y);

export interface Pillow {
  x: number;
  y: number;
  /** How far out it is a third of its height, and how high it stands. */
  round: number;
  high: number;
}

/** The pillows: boulders under a winter of powder, in rows down the open field below the launch rock. */
export const PILLOWS: readonly Pillow[] = (() => {
  const H = ROAD.hill;
  const P = H.pillows;
  const rng = stream('valley-road', 'pillows');
  const out: Pillow[] = [];
  let row = 0;
  for (let y = P.rows[0]; y >= P.rows[1]; y -= P.every, row++) {
    const reach = H.field.half - 44;
    for (let a = -reach + (row % 2 ? P.across / 2 : 0); a <= reach; a += P.across) {
      const jx = rng.range(-P.jitter, P.jitter);
      const jy = rng.range(-P.jitter, P.jitter);
      const round = rng.range(P.round[0], P.round[1]);
      const high = rng.range(P.high[0], P.high[1]);
      if (rng.next() < P.skip) continue;
      out.push({ x: H.axis + a + jx, y: y + jy, round, high });
    }
  }
  return out;
})();

function pillowRise(x: number, y: number): number {
  const P = ROAD.hill.pillows;
  if (y > P.rows[0] + 150 || y < P.rows[1] - 150 || Math.abs(x - ROAD.hill.axis) > ROAD.hill.field.half + 120) return 0;
  let h = 0;
  for (const p of PILLOWS) {
    const along = (y - p.y) / (p.round * (y > p.y ? P.run : P.drop));
    const across = (x - p.x) / p.round;
    const q = along * along + across * across;
    if (q < 9) h = Math.max(h, p.high * Math.exp(-q));
  }
  return h;
}

/** How much the hill, its launch rock and its pillows add to the ground at a point: nothing away from it. */
export function hillRise(x: number, y: number): number {
  const H = ROAD.hill;
  const top = hillProfile(y);
  if (top <= 0) return 0;
  const a = x - H.axis;
  const west = a < 0;
  const wide = west ? Math.max(40, Math.min(H.wide, H.axis - legTwoX(y) - H.clear)) : H.wide;
  const flat = Math.min(H.flat + (H.fieldFlat - H.flat) * fieldShare(y), wide * 0.4);
  const across = 1 - smoothstep(flat, wide, Math.abs(a));
  if (across <= 0) return 0;
  let h = top * across;
  const R = H.rock;
  const u = y - R.at;
  if (u > -R.back && u < R.ramp) h += R.high * (u >= 0 ? (1 - u / R.ramp) ** 2 : 1 + u / R.back) * (1 - smoothstep(R.half, R.half + R.edge, Math.abs(a)));
  return h + pillowRise(x, y);
}

/**
 * 0..1: how much of a point is the hill's own ground. The valley's sides are not piled on top of the hill: where it
 * stands, it is the only thing that rises.
 */
function hillShare(x: number, y: number): number {
  const H = ROAD.hill;
  const P = H.profile;
  const along = smoothstep(P[P.length - 1][0] - 200, P[P.length - 1][0], y) * (1 - smoothstep(P[0][0], P[0][0] + 200, y));
  if (along <= 0) return 0;
  const a = x - H.axis;
  const wide = a < 0 ? Math.max(40, Math.min(H.wide, H.axis - legTwoX(y) - H.clear)) : H.wide;
  return along * (1 - smoothstep(Math.min(H.flat, wide * 0.4), wide, Math.abs(a)));
}

/** Where a point is against the way over the hill, or null when it is not beside it. */
export function hillAt(x: number, y: number): WayFix | null {
  const H = ROAD.hill;
  if (y > H.leave || y < H.join) return null;
  const px = hillLineX(y);
  const lean = (hillLineX(y + 5) - hillLineX(y - 5)) / 10;
  const len = Math.hypot(lean, 1);
  const d = Math.abs(x - px) / len;
  if (d >= 460) return null;
  const k = (H.leave - y) / (H.leave - H.join);
  return {
    on: 'cut', cut: SHORT_CUTS.length, d, s: HILL_WAY.from + (HILL_WAY.to - HILL_WAY.from) * k, pos: { x: px, y }, tangent: { x: -lean / len, y: -1 / len },
    t: k * (H.leave - H.join), of: H.leave - H.join, wide: hillSoft(y) / ROAD.cut.soft,
  };
}

/** Where along the road the way over the hill leaves and rejoins it. */
export const HILL_WAY: { from: number; to: number } = (() => {
  const H = ROAD.hill;
  return { from: roadAt(hillLineX(H.leave), H.leave).s, to: roadAt(hillLineX(H.join), H.join).s };
})();

/** The way over the hill from end to end, with how wide its packed and its driveable snow are, for whoever draws or drives it. */
export function hillLine(step = 20): { x: number; y: number; packed: number; soft: number }[] {
  const H = ROAD.hill;
  const out: { x: number; y: number; packed: number; soft: number }[] = [];
  for (let y = H.leave; y >= H.join; y -= step) out.push({ x: hillLineX(y), y, packed: H.packed * (1 - fieldShare(y)), soft: hillSoft(y) });
  return out;
}

/** Where the launch rock's lip is, and the way a sled leaves it. */
export const HILL_ROCK: { pos: Vec; tangent: Vec } = { pos: { x: ROAD.hill.axis, y: ROAD.hill.rock.at }, tangent: { x: 0, y: -1 } };

/** Where along the road a short cut, or the way over the hill, leaves or rejoins it. */
const JUNCTIONS: readonly number[] = [...SHORT_CUTS.flatMap((c) => [c.from, c.to]), HILL_WAY.from, HILL_WAY.to];

const CUT_CELL = 160;
const CUT_REACH = 240;
const cutBuckets = new Map<number, [number, number][]>();
{
  const n = Math.ceil(CUT_REACH / CUT_CELL);
  SHORT_CUTS.forEach((c, ci) => c.points.forEach((p, pi) => {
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
export function cutAt(x: number, y: number): WayFix | null {
  const list = cutBuckets.get(Math.floor(y / CUT_CELL) * 4096 + Math.floor(x / CUT_CELL));
  if (!list) return null;
  let ci = -1;
  let pi = -1;
  let bestD = Infinity;
  for (const [c, i] of list) {
    const p = SHORT_CUTS[c].points[i];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) {
      bestD = d;
      ci = c;
      pi = i;
    }
  }
  const cut = SHORT_CUTS[ci];
  for (let i = Math.max(0, pi - 1); i <= Math.min(cut.points.length - 1, pi + 1); i++) {
    const p = cut.points[i];
    const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
    if (d < bestD) {
      bestD = d;
      pi = i;
    }
  }
  const p = cut.points[pi];
  const along = Math.max(-ROAD.spacing, Math.min(ROAD.spacing, (x - p.x) * p.tx + (y - p.y) * p.ty));
  const px = p.x + p.tx * along;
  const py = p.y + p.ty * along;
  const d = Math.hypot(x - px, y - py);
  if (d >= CUT_REACH) return null;
  const k = Math.max(0, Math.min(1, (p.t + along) / cut.length));
  const t = k * cut.length;
  const wide = apronWide(ci, t, cut.length);
  return { on: 'cut', cut: ci, d, s: cut.from + (cut.to - cut.from) * k, pos: { x: px, y: py }, tangent: { x: p.tx, y: p.ty }, t, of: cut.length, wide };
}

/** How many times its middle's width a short cut is, `t` along one `length` long: opened out at both ends, where a sled comes in off the jump. */
function apronWide(ci: number, t: number, length: number): number {
  const A = ROAD.cut.apron;
  const end = t > length / 2 ? 1 : 0;
  // Measured from the jump, so the wide part is past it wherever along the short cut it stands.
  const past = Math.min(t, length - t) - (jumpAt(ci, end) - ROAD.cut.jump.at);
  return 1 + (A.wide - 1) * (1 - smoothstep(A.long * 0.5, A.long, past));
}

/** Each short cut end to end with how wide it is there, for whoever draws it. */
export function cutShapes(): { x: number; y: number; wide: number }[][] {
  return SHORT_CUTS.map((c, ci) => c.points.filter((_, i) => i % 2 === 0 || i === c.points.length - 1).map((p) => ({ x: p.x, y: p.y, wide: apronWide(ci, p.t, c.length) })));
}

/** The middle of each short cut, end to end, for whoever draws it. */
export function cutLines(): Vec[][] {
  return SHORT_CUTS.map((c) => c.points.filter((_, i) => i % 2 === 0 || i === c.points.length - 1).map((p) => ({ x: p.x, y: p.y })));
}

/**
 * Where a sled is against what it can drive on: the road when it is on or beside it, else a short cut when one is
 * nearer, else the road again however far off it is.
 */
export function wayAt(x: number, y: number): WayFix {
  const road = roadAt(x, y);
  if (road.d > ROAD.shoulder) {
    const cut = cutAt(x, y);
    if (cut && cut.d < road.d) return cut;
    const hill = hillAt(x, y);
    if (hill && hill.d < road.d && hill.d <= ROAD.cut.soft * hill.wide + ROAD.hill.leash) return hill;
  }
  return { on: 'road', cut: -1, d: road.d, s: road.s, pos: road.pos, tangent: road.tangent, t: 0, of: 0, wide: 1 };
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

/** The banks of plowed snow along the road's sides: `side` is 1 to the right of the way the road runs. */
export const BANKS: readonly { s: number; side: 1 | -1; high: number }[] = (() => {
  const rng = stream('valley-road', 'banks');
  const out: { s: number; side: 1 | -1; high: number }[] = [];
  let s = 700;
  let side: 1 | -1 = 1;
  while (s < ROAD_LENGTH - 800) {
    const clear = CREEK_CROSSINGS.every((c) => Math.abs(c - s) > 300) && CRESTS.every((c) => Math.abs(c.s - s) > 200) && Math.abs(roadCurve(s)) < 0.0012
      && JUNCTIONS.every((j) => Math.abs(j - s) > 260);
    if (clear) {
      out.push({ s, side, high: rng.range(ROAD.bank.high[0], ROAD.bank.high[1]) });
      side = side === 1 ? -1 : 1;
    }
    s += clear ? rng.range(ROAD.bank.every[0], ROAD.bank.every[1]) : 140;
  }
  return out;
})();

function bankAt(s: number, across: number): number {
  let h = 0;
  for (const b of BANKS) {
    const B = ROAD.bank;
    const u = Math.abs(s - b.s) - B.top / 2;
    if (u >= B.ramp) continue;
    const a = Math.abs(across - b.side * B.at);
    if (a >= B.half + B.edge) continue;
    const up = u <= 0 ? 1 : (1 - u / B.ramp) ** 2;
    h += b.high * up * (1 - smoothstep(B.half, B.half + B.edge, a));
  }
  return h;
}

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

/** The jump in at each end of a short cut: how high the bank stands at a place on it. */
let jumpsAt: [number, number][] | null = null;

/**
 * How far along from each of its ends a short cut's jump in stands: `ROAD.cut.jump.at` at least, and further where
 * the short cut leaves the road at a slant, so that the jump and what a sled lands on are clear of the road's edge.
 */
function jumpAt(ci: number, end: 0 | 1): number {
  if (!jumpsAt) {
    const J = ROAD.cut.jump;
    jumpsAt = SHORT_CUTS.map((c) => [0, 1].map((e) => {
      for (let t = J.at; t < ROAD.cut.apron.long; t += ROAD.spacing) {
        const p = c.points[Math.round((e ? c.length - t : t) / ROAD.spacing)];
        if (roadAt(p.x, p.y).d >= ROAD.timber + 40 - J.top) return t;
      }
      return J.at;
    }) as [number, number]);
  }
  return jumpsAt[ci][end];
}

function jumpIn(cut: WayFix, road: number): number {
  const J = ROAD.cut.jump;
  const A = ROAD.cut.apron;
  const tt = Math.min(cut.t, cut.of - cut.t);
  const at = jumpAt(cut.cut, cut.t > cut.of / 2 ? 1 : 0);
  const u = Math.abs(tt - at) - J.top / 2;
  const bump = u >= J.ramp || cut.d >= J.half + J.edge ? 0 : J.high * (u <= 0 ? 1 : (1 - u / J.ramp) ** 2) * (1 - smoothstep(J.half, J.half + J.edge, cut.d));
  // Past the jump the short cut is a bench built up above the forest floor: what a sled lands on is higher than
  // what it left. It runs the length of the opened-out end and eases back down to the cut's own level.
  const bench = tt <= at ? 0 : J.bench * smoothstep(0, J.top / 2 + 20, tt - at) * (1 - smoothstep(A.long * 0.55, A.long, tt - (at - J.at)))
    * (1 - smoothstep(ROAD.cut.soft * cut.wide, 70 * cut.wide, cut.d)) * smoothstep(ROAD.shoulder, ROAD.timber + 40, road);
  return Math.max(bump, bench);
}

/** How much the jump in and the bench past it add to the ground at a point: nothing anywhere else. */
export function cutLift(x: number, y: number): number {
  const cut = cutAt(x, y);
  return cut ? jumpIn(cut, roadAt(x, y).d) : 0;
}

/** Where the top of each jump in stands, and the way a sled crosses it going in. */
export function jumpIns(): { pos: Vec; tangent: Vec }[] {
  const out: { pos: Vec; tangent: Vec }[] = [];
  for (const [ci, c] of SHORT_CUTS.entries()) {
    for (const end of [0, 1] as const) {
      const t = end ? c.length - jumpAt(ci, end) : jumpAt(ci, end);
      const p = c.points[Math.round(t / ROAD.spacing)];
      out.push({ pos: { x: p.x, y: p.y }, tangent: end ? { x: -p.tx, y: -p.ty } : { x: p.tx, y: p.ty } });
    }
  }
  return out;
}

/** The bumps of the forest floor, which the road and the way over the hill do not have. */
function roughAt(x: number, y: number, d: number): number {
  const hill = hillAt(x, y);
  const graded = hill ? smoothstep(ROAD.cut.soft * hill.wide, ROAD.cut.soft * hill.wide + 60, hill.d) : 1;
  return 9 * (valueNoise(x / 90, y / 90) - 0.5) * smoothstep(ROAD.timber, ROAD.timber + 164, d) * graded;
}

/** The country with no short cut through it: what a short cut takes its own height from. */
function wild(x: number, y: number): number {
  const fix = roadAt(x, y);
  const d = fix.d;
  const off = smoothstep(ROAD.shoulder, 200, d);
  const own = d < 200 ? hills(fix.pos.x, fix.pos.y) : 0;
  return (d < 200 ? own + (hills(x, y) - own) * off : hills(x, y)) + ROAD.wall.high * smoothstep(ROAD.wall.from, ROAD.wall.to, d) * (1 - hillShare(x, y)) + roughAt(x, y, d) + hillRise(x, y);
}

/** The height of the snow at a point of the valley. */
export function valleyHeight(x: number, y: number): number {
  const fix = roadAt(x, y);
  const d = fix.d;
  // The road is level across and takes its height from the country under its own middle.
  const off = smoothstep(ROAD.shoulder, 200, d);
  const own = d < 200 ? hills(fix.pos.x, fix.pos.y) : 0;
  let h = d < 200 ? own + (hills(x, y) - own) * off : hills(x, y);
  h += ROAD.wall.high * smoothstep(ROAD.wall.from, ROAD.wall.to, d) * (1 - hillShare(x, y));
  h += roughAt(x, y, d) + hillRise(x, y);
  const onRoad = 1 - smoothstep(ROAD.packed + 8, ROAD.shoulder + 22, d);
  if (onRoad > 0) {
    h += crestAt(fix.s) * (1 - smoothstep(ROAD.crest.half, ROAD.crest.half + 26, d));
    h += bankAt(fix.s, d * fix.side);
  }
  const cut = cutAt(x, y);
  // A short cut is cut level across, like the road, and the bumps of the forest floor are graded out of it.
  if (cut && cut.d < 70 * cut.wide) {
    const own = wild(cut.pos.x, cut.pos.y);
    h += (own - wild(x, y)) * (1 - smoothstep(ROAD.cut.soft * cut.wide, 70 * cut.wide, cut.d)) * smoothstep(ROAD.shoulder, ROAD.timber + 40, d);
  }
  if (cut) h += jumpIn(cut, d);
  // The plowed edge, with a gap in it where a short cut leaves the road.
  const b = (d - ROAD.berm.at) / ROAD.berm.wide;
  if (b > -3 && b < 3) {
    const hill = hillAt(x, y);
    h += ROAD.berm.high * Math.exp(-b * b) * (cut ? smoothstep(ROAD.cut.soft * cut.wide, 60 * cut.wide, cut.d) : 1) * (hill ? smoothstep(ROAD.hill.soft, ROAD.hill.soft * 1.8, hill.d) : 1);
  }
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
  const cut = cutAt(x, y);
  if (cut && cut.d < ROAD.cut.timber * cut.wide) return 0;
  const hill = hillAt(x, y);
  if (hill && hill.d < ROAD.cut.soft * hill.wide + ROAD.hill.timber) return 0;
  // Beside a short cut the trees stand as close as they grow.
  if (cut && cut.d < 160 && d > ROAD.timber + 40) return 0.92 * (1 - 0.3 * smoothstep(60, 160, cut.d));
  const clump = valueNoise(x / 260 + 7, y / 260 - 3);
  // Meadows open here and there along the way; elsewhere the trees stand close.
  const meadow = smoothstep(0.62, 0.8, valueNoise(x / 700 - 11, y / 700 + 5));
  return Math.max(0, (0.3 + 0.5 * smoothstep(ROAD.timber, 170, d)) * (0.55 + 0.6 * clump) * (1 - 0.85 * meadow));
}

function hillOpen(p: Vec, margin: number): boolean {
  const hill = hillAt(p.x, p.y);
  return !!hill && hill.d < ROAD.cut.soft * hill.wide + ROAD.hill.timber - margin;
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
      const beside = d > 420 ? cutAt(p.x, p.y) : null;
      if (roll >= density * (d > 420 && !(beside && beside.d < 160) ? 0.45 : 1)) {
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
  const cut = cutAt(x, y);
  // Where a short cut leaves the road its packed snow runs right across the shoulder: the jump in stands on it.
  if (d <= ROAD.shoulder) return cut && cut.d <= ROAD.cut.packed * cut.wide ? 'packed' : 'soft';
  // The way over the hill is packed up the climb and over the top, and powder through the pillows.
  const hill = hillAt(x, y);
  if (hill && hill.d <= ROAD.cut.soft * hill.wide) return hill.d < ROAD.hill.packed * (1 - fieldShare(y)) ? 'packed' : 'soft';
  return cut && cut.d <= ROAD.cut.packed * cut.wide ? 'packed' : cut && cut.d <= ROAD.cut.soft * cut.wide ? 'soft' : 'deep';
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
  openSnow: (p, margin) => roadAt(p.x, p.y).d < ROAD.timber - margin * 0.5 || inYard(p.x, p.y) || (cutAt(p.x, p.y)?.d ?? Infinity) < ROAD.cut.timber - margin * 0.5 || hillOpen(p, margin * 0.5),
  routeClearance: (p) => Math.max(ROAD.shoulder - roadAt(p.x, p.y).d, ROAD.cut.soft - (cutAt(p.x, p.y)?.d ?? Infinity), hillOpen(p, 0) ? 1 : -Infinity),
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
      if (roadAt(to.x, to.y).d <= ROAD.leash) return null;
      const cut = cutAt(to.x, to.y);
      if (cut && cut.d <= ROAD.cut.leash) return null;
      const hill = hillAt(to.x, to.y);
      return hill && hill.d <= ROAD.cut.soft * hill.wide + ROAD.hill.leash ? null : 'Too far into the timber. Back to the road.';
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
