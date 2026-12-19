import { TWEAK_TURN, pushStroke } from './ride-motion';

export type RiderPose = 'stand' | 'walk' | 'ready' | 'ride' | 'tuck' | 'push' | 'kick' | 'air' | 'turn' | 'carve' | 'brake' | 'stop' | 'regroup' | 'assist' | 'probe' | 'shovel' | 'fall' | 'recover' | 'radio' | 'sled' | 'inspect' | 'seated' | 'drive' | 'doze' | 'saw';
export type RiderLook = 'lead' | 'tomas' | 'ines' | number;

/** Momentum and air, as the scene reads them off the ride (`ride-motion.ts`). Each only shapes the pose it belongs to. */
export interface RiderMotionFit {
  /** 0..1, how deep the `tuck` pose is: 0 is the ride pose. */
  tuck: number;
  /** The side a `push` plants its pole on: 1 the rider's right, -1 their left. */
  side: number;
  /** Radians the `air` pose is pitched along the line of travel, tips up positive. */
  pitch: number;
  /** 0..1, how far the knees are drawn up in the `air` pose. */
  gather: number;
  /** 0..1, how far a landing has folded the legs, in any riding pose. */
  press: number;
  /** A trick held in the `air` pose (see trickPose): a grab 0..1, a spread 0..1, a tweak -1..1. Left out, none. */
  grab?: number;
  spread?: number;
  tweak?: number;
}

/** Scene-owned fit for the boots, relative to the common equipment origin. */
export interface RiderFit {
  scale: number;
  skiHalf: number;
  skiLead: number;
  skiFan: number;
  stance: number;
  pace: number;
  motion?: RiderMotionFit;
}

type Equipment = 'foot' | 'ski' | 'board';
type Cut = 'shell' | 'yoke' | 'anorak' | 'bib' | 'parka' | 'quilt' | 'vest';
type Pack = 'patrol' | 'support' | 'utility' | 'day' | 'slim';

interface Outfit {
  shell: string;
  dark: string;
  pants: string;
  helmet: string;
  lens: string;
  trim: string;
  skin: string;
  cut: Cut;
  pack?: Pack;
  height: number;
  width: number;
  flex: number;
  brim?: boolean;
  goofy?: boolean;
}

const LEAD: Outfit = { shell: '#e94539', dark: '#8f252b', pants: '#212b3c', helmet: '#e9eef3', lens: '#eca148', trim: '#fff3de', skin: '#bd856a', cut: 'shell', pack: 'patrol', height: 1.02, width: 1.02, flex: 1.03, brim: true };
const TOMAS: Outfit = { shell: '#347cbe', dark: '#1e4476', pants: '#202e42', helmet: '#e5a84b', lens: '#eac06d', trim: '#89c9e6', skin: '#a8694d', cut: 'yoke', pack: 'support', height: 1.055, width: 1.12, flex: 0.91, brim: true };
const INES: Outfit = { shell: '#efa833', dark: '#a35b22', pants: '#26303c', helmet: '#273f51', lens: '#dc8a47', trim: '#ffe2a1', skin: '#d29578', cut: 'bib', pack: 'utility', height: 0.975, width: 0.96, flex: 0.91, brim: true };

// Keep these in atlas/HUD outfit order. Cuts, pack shapes and fit also identify
// the guests from the uphill side, where their chest colours aren't as visible.
const GUESTS: readonly Outfit[] = [
  { shell: '#8d5bd6', dark: '#623a9e', pants: '#2c3a55', helmet: '#f2c14e', lens: '#f08cbd', trim: '#dfb9f1', skin: '#bc785b', cut: 'anorak', pack: 'slim', height: 0.98, width: 1.09, flex: 1.19, goofy: true },
  { shell: '#3fae7a', dark: '#2a7a55', pants: '#3a2f4a', helmet: '#e8eef6', lens: '#e6b461', trim: '#d8ed9c', skin: '#d1a183', cut: 'shell', pack: 'day', height: 1.04, width: 0.94, flex: 1.1, brim: true },
  { shell: '#e58fb1', dark: '#b45f82', pants: '#27405c', helmet: '#5b6f96', lens: '#83d7ea', trim: '#ffe0e4', skin: '#966248', cut: 'quilt', height: 0.965, width: 1.05, flex: 0.91 },
  { shell: '#e8c547', dark: '#b3922a', pants: '#3b3b46', helmet: '#3f6ea8', lens: '#b6dff0', trim: '#ffeb91', skin: '#d9a084', cut: 'bib', height: 0.95, width: 0.94, flex: 0.72, brim: true },
  { shell: '#ff9a3c', dark: '#c96a14', pants: '#22324e', helmet: '#22324e', lens: '#eca962', trim: '#fff1be', skin: '#96583d', cut: 'yoke', pack: 'day', height: 1.035, width: 1.06, flex: 1.0, brim: true },
  { shell: '#7fd4f5', dark: '#4a9fc4', pants: '#4a3a2c', helmet: '#e58fb1', lens: '#eac2ea', trim: '#f3e8ec', skin: '#d2a183', cut: 'parka', height: 1.005, width: 1.01, flex: 0.94, goofy: true },
  { shell: '#f2f4f8', dark: '#b9c4d6', pants: '#8d3b4f', helmet: '#e5484d', lens: '#9de3f1', trim: '#ffdad3', skin: '#ae7358', cut: 'vest', pack: 'slim', height: 0.98, width: 0.96, flex: 0.84 },
  { shell: '#2f8f8a', dark: '#1c5f5c', pants: '#2b2b38', helmet: '#ff9ec2', lens: '#e9b46b', trim: '#88e2cf', skin: '#c18967', cut: 'anorak', height: 1.035, width: 1.09, flex: 1.15 },
  { shell: '#b6d94c', dark: '#7f9e2a', pants: '#2c3a55', helmet: '#2a3550', lens: '#a4d5fb', trim: '#eaf3b3', skin: '#8d624d', cut: 'vest', pack: 'day', height: 1.035, width: 0.95, flex: 1.17, goofy: true, brim: true },
  { shell: '#7a5a3c', dark: '#553c26', pants: '#39506e', helmet: '#49d6c4', lens: '#f5bf75', trim: '#e3b989', skin: '#d2997c', cut: 'parka', pack: 'utility', height: 1.055, width: 1.07, flex: 0.92 },
];

type V = { x: number; y: number; z: number };
type Point = { x: number; y: number };
type Frame = { front: V; side: V; up: V };
type Job = { depth: number; draw: () => void };
type Ring = { at: V; half: number; front: number; back?: number };
type UV = readonly [u: number, v: number];
type Surface = {
  tone: (color: string, exposure?: number) => string;
  line: (uv: readonly UV[], color: string, width: number) => void;
  panel: (uv: readonly UV[], color: string) => void;
};
type Material = (tier: number, panel: number) => string;
type Trim = (face: Surface, tier: number, panel: number) => void;

const TAU = 2 * Math.PI;
const SIDES = [-1, 1] as const;
const UP: V = { x: 0, y: 0, z: 1 };
const INK = '#172535';
const BOOT = '#243245';
const HEM = '#283647';
const HARDWARE = '#657a8b';
const EMPTY: V = { x: 0, y: 0, z: 0 };
// Ground coordinates already match the world gear's screen-space coordinates.
const RISE = 0.87;
const LIGHT = unit(v(-0.49, -0.5, 0.94));
const N = 8;
const RING = Array.from({ length: N }, (_, i) => {
  const a = TAU * (i + 0.5) / N;
  return { f: Math.cos(a), s: Math.sin(a) };
});

function v(x: number, y: number, z = 0): V { return { x, y, z }; }
function add(a: V, b: V): V { return v(a.x + b.x, a.y + b.y, a.z + b.z); }
function sub(a: V, b: V): V { return v(a.x - b.x, a.y - b.y, a.z - b.z); }
function mul(a: V, s: number): V { return v(a.x * s, a.y * s, a.z * s); }
function dot(a: V, b: V): number { return a.x * b.x + a.y * b.y + a.z * b.z; }
function cross(a: V, b: V): V { return v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
function unit(a: V): V { return mul(a, 1 / (Math.hypot(a.x, a.y, a.z) || 1)); }
function mix(a: V, b: V, t: number): V { return add(a, mul(sub(b, a), t)); }
function ground(a: number): V { return v(Math.cos(a), Math.sin(a)); }
function put(at: V, f: V, x: number, s: V, y: number, z: number): V {
  return v(at.x + f.x * x + s.x * y, at.y + f.y * x + s.y * y, at.z + f.z * x + s.z * y + z);
}
function project(p: V): Point { return { x: p.x, y: p.y - p.z * RISE }; }
function depth(p: V): number { return p.y * RISE + p.z; }
function clamp(n: number, lo: number, hi: number): number { return Math.min(hi, Math.max(lo, n)); }
function ease(t: number): number {
  const k = clamp(t, 0, 1);
  return k * k * (3 - 2 * k);
}
/** `b`, or the nearest point to it that an arm of this length rooted at `a` can reach. */
function within(a: V, b: V, length: number): V {
  const d = sub(b, a);
  const far = Math.hypot(d.x, d.y, d.z);
  return far > length ? add(a, mul(d, length / far)) : b;
}

function frame(up: V, forward: V): Frame {
  const side = unit(cross(up, forward));
  return { up, side, front: cross(side, up) };
}

function limbFrame(a: V, b: V, f: V): Frame {
  const up = unit(sub(b, a));
  const forward = Math.abs(dot(up, f)) > 0.96 ? cross(UP, f) : f;
  return frame(up, forward);
}

function path(c: CanvasRenderingContext2D, points: readonly Point[], closed: boolean): void {
  c.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) c.lineTo(points[i].x, points[i].y);
  if (closed) c.closePath();
}

function line(c: CanvasRenderingContext2D, points: readonly Point[], color: string, width: number): void {
  c.beginPath();
  path(c, points, false);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}

function panel(c: CanvasRenderingContext2D, points: readonly Point[], color: string): void {
  c.beginPath();
  path(c, points, true);
  c.fillStyle = color;
  c.fill();
}

const toned = new Map<string, string>();
function tone(color: string, exposure: number): string {
  const step = Math.round(exposure * 20);
  const key = `${color}:${step}`;
  const cached = toned.get(key);
  if (cached) return cached;
  const rgb = Number.parseInt(color.slice(1), 16);
  const t = step / 20;
  // Reserve the brightest highlights for hard gear. Bring a cool blue bounce
  // into the shadows so the dark gear doesn't become a black outline blob.
  const r = clamp((rgb >> 16) * t + (t < 1 ? 2 : 12 * (t - 1)), 0, 255);
  const g = clamp(((rgb >> 8) & 255) * t + 5, 0, 255);
  const b = clamp((rgb & 255) * t + 10, 0, 255);
  const value = `rgb(${r | 0},${g | 0},${b | 0})`;
  toned.set(key, value);
  return value;
}

/** A point of a rider, in art units: x east and y south of the ground anchor, z above the snow. */
export type RiderPoint = Readonly<V>;

/**
 * Where a solid rider's faces go (see `solidRider`): the same garments the painter draws, as triangles with a normal
 * at each corner and one colour, for a camera that can stand anywhere round them.
 */
export interface SolidSink {
  tri(a: RiderPoint, b: RiderPoint, c: RiderPoint, na: RiderPoint, nb: RiderPoint, nc: RiderPoint, color: string): void;
}

/** Set while a rider is being built solid: every garment goes to it instead of to the canvas. */
let sink: SolidSink | null = null;
/** Whether the solid being built carries its stitching, patches and straps: left off a figure too far away to show them. */
let sinkTrim = true;
/** How far stitching, patches and lenses stand off the cloth they are on, so they are never fought over by the depth test. */
const PATCH = 0.1;
const STITCH = 0.16;

/** A garment as a solid: its rings joined into a skin with rounded shading, capped at both ends, its trim laid on it. */
function solidMesh(out: SolidSink, axes: Frame, rings: readonly Ring[], material: Material, trim?: Trim): void {
  const R = rings.length;
  const world = rings.flatMap(({ at, half, front, back = front }) => RING.map(({ s, f }) =>
    put(at, axes.front, f * (f > 0 ? front : back), axes.side, s * half, 0)));
  const normals = world.map((p, at) => {
    const i = Math.floor(at / N);
    const j = at % N;
    const along = sub(world[Math.min(R - 1, i + 1) * N + j], world[Math.max(0, i - 1) * N + j]);
    const around = sub(world[i * N + ((j + 1) % N)], world[i * N + ((j + N - 1) % N)]);
    const out3 = sub(p, rings[i].at);
    const n = cross(around, along);
    if (Math.hypot(n.x, n.y, n.z) < 1e-6) return unit(out3);
    return dot(n, out3) < 0 ? unit(mul(n, -1)) : unit(n);
  });
  for (let i = 0; i + 1 < R; i++) {
    for (let j = 0; j < N; j++) {
      const k = (j + 1) % N;
      const ids = [i * N + j, i * N + k, (i + 1) * N + k, (i + 1) * N + j];
      const [a, b, c2, d] = ids.map((id) => world[id]);
      const [na, nb, nc, nd] = ids.map((id) => normals[id]);
      const color = material(i, j);
      out.tri(a, b, c2, na, nb, nc, color);
      out.tri(a, c2, d, na, nc, nd, color);
      if (!trim || !sinkTrim) continue;
      const fn = unit(add(add(na, nb), add(nc, nd)));
      const on = (u: number, w: number, off: number): V => add(mix(mix(a, b, u), mix(d, c2, u), w), mul(fn, off));
      trim({
        tone: (shade, exposure = 1) => tone(shade, exposure),
        panel: (list, shade) => {
          const pts = list.map(([u, w]) => on(u, w, PATCH));
          const mid = mul(pts.reduce(add, EMPTY), 1 / pts.length);
          for (let q = 0; q < pts.length; q++) out.tri(mid, pts[q], pts[(q + 1) % pts.length], fn, fn, fn, shade);
        },
        line: (list, shade, width) => {
          for (let q = 0; q + 1 < list.length; q++) {
            const from = on(list[q][0], list[q][1], STITCH);
            const to = on(list[q + 1][0], list[q + 1][1], STITCH);
            const wide = mul(unit(cross(fn, sub(to, from))), width / 2);
            out.tri(sub(from, wide), sub(to, wide), add(to, wide), fn, fn, fn, shade);
            out.tri(sub(from, wide), add(to, wide), add(from, wide), fn, fn, fn, shade);
          }
        },
      }, i, j);
    }
  }
  const cap = (ring: number, toward: number, color: string): void => {
    const n = unit(sub(rings[ring].at, rings[toward].at));
    const mid = mul(world.slice(ring * N, ring * N + N).reduce(add, EMPTY), 1 / N);
    for (let j = 0; j < N; j++) out.tri(mid, world[ring * N + j], world[ring * N + ((j + 1) % N)], n, n, n, color);
  };
  cap(0, 1, material(0, -1));
  cap(R - 1, R - 2, material(R - 2, N));
}

/** A straight round bar between two points: a pole, a shaft, an aerial. */
function rod(c: CanvasRenderingContext2D, jobs: Job[], a: V, b: V, radius: number, color: string): void {
  mesh(c, jobs, limbFrame(a, b, v(1, 0, 0)), [{ at: a, half: radius, front: radius }, { at: b, half: radius, front: radius }], () => color);
}

/**
 * Draw an extruded, beveled garment, not a screen-facing symbol. Panels and
 * their stitching share coordinates on the same faces and naturally foreshorten
 * or disappear around the side. Only the outside edges get an outline.
 */
function mesh(c: CanvasRenderingContext2D, jobs: Job[], axes: Frame, rings: readonly Ring[],
  material: Material, trim?: Trim, edging = 0.76, order?: number): void {
  if (sink) {
    solidMesh(sink, axes, rings, material, trim);
    return;
  }
  const world = rings.flatMap(({ at, half, front, back = front }) => RING.map(({ s, f }) =>
    put(at, axes.front, f * (f > 0 ? front : back), axes.side, s * half, 0)));
  const points = world.map(project);
  const faceList: { ids: number[]; tier: number; side: number }[] = [];
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < N; j++) {
      const k = (j + 1) % N;
      faceList.push({ ids: [i * N + j, i * N + k, (i + 1) * N + k, (i + 1) * N + j], tier: i, side: j });
    }
  }
  faceList.push({ ids: RING.map((_, i) => N - 1 - i), tier: 0, side: -1 });
  faceList.push({ ids: RING.map((_, i) => (rings.length - 1) * N + i), tier: rings.length - 2, side: N });
  const visible = faceList.flatMap(({ ids, tier, side }) => {
    const p = ids.map((i) => points[i]);
    // The camera is above and down-screen. Cull faces turned away from it.
    const n = cross(sub(world[ids[1]], world[ids[0]]), sub(world[ids[2]], world[ids[0]]));
    if (depth(n) <= 1e-5) return [];
    const light = 0.86 + 0.22 * dot(unit(n), LIGHT);
    return [{ ids, p, tier, side, light, fill: tone(material(tier, side), light) }];
  });
  const outer = new Map<number, [number, number]>();
  for (const { ids } of visible) {
    for (let i = 0; i < ids.length; i++) {
      const a = ids[i];
      const b = ids[(i + 1) % ids.length];
      const key = Math.min(a, b) * world.length + Math.max(a, b);
      if (!outer.delete(key)) outer.set(key, [a, b]);
    }
  }
  if (!visible.length) return;
  jobs.push({ depth: order ?? depth(mix(rings[0].at, rings[rings.length - 1].at, 0.5)), draw: () => {
    c.beginPath();
    for (const { p } of visible) path(c, p, true);
    c.fillStyle = visible[0].fill;
    c.fill();
    for (const { p, tier, side, light, fill } of visible) {
      panel(c, p, fill);
      if (!trim || side < 0 || side >= N) continue;
      const uv = (list: readonly UV[]): Point[] => list.map(([u, w]) => ({
        x: (p[0].x * (1 - u) + p[1].x * u) * (1 - w) + (p[3].x * (1 - u) + p[2].x * u) * w,
        y: (p[0].y * (1 - u) + p[1].y * u) * (1 - w) + (p[3].y * (1 - u) + p[2].y * u) * w,
      }));
      trim({
        tone: (color, exposure = 1) => tone(color, light * exposure),
        line: (list, color, width) => line(c, uv(list), color, width),
        panel: (list, color) => panel(c, uv(list), color),
      }, tier, side);
    }
    c.beginPath();
    for (const [a, b] of outer.values()) path(c, [points[a], points[b]], false);
    c.lineWidth = edging;
    c.strokeStyle = INK;
    c.stroke();
  } });
}

function bar(face: Surface, u: number, w: number, height: number, width: number, color: string): void {
  face.panel([[u, w], [u + width, w], [u + width, w + height], [u, w + height]], color);
}

function crossPatch(face: Surface, u: number, w: number, width: number, height: number): void {
  const a = width / 3;
  const b = height / 3;
  face.panel([[u + a, w], [u + 2 * a, w], [u + 2 * a, w + b], [u + width, w + b],
    [u + width, w + 2 * b], [u + 2 * a, w + 2 * b], [u + 2 * a, w + height],
    [u + a, w + height], [u + a, w + 2 * b], [u, w + 2 * b], [u, w + b], [u + a, w + b]], face.tone('#fff5e3', 1.3));
}

/** Place the middle joint in the plane selected by the knee/elbow bend vector. */
function hinge(a: V, b: V, near: number, far: number, bend: V): V {
  const direction = sub(b, a);
  const actual = Math.max(0.01, Math.hypot(direction.x, direction.y, direction.z));
  const axis = unit(direction);
  const d = clamp(actual, Math.abs(near - far) + 0.01, near + far - 0.01);
  const t = (near * near - far * far + d * d) / (2 * d);
  const n = unit(sub(bend, mul(axis, dot(bend, axis))));
  return add(mix(a, b, t / d), mul(n, Math.sqrt(Math.max(0, near * near - t * t))));
}

type Posture = readonly [crouch: number, pitch: number, bank: number, reach: number, spread: number, drop: number];
const POSTURES: Record<RiderPose, Posture> = {
  stand:   [0.1, 0.025, 0.07, 2, 1.9, 15],
  walk:    [1.8, 0.09, 0.10, 1, 1.8, 15],
  ready:   [3.7, 0.20, 0.14, 8, 2.8, 10],
  ride:    [4.6, 0.32, 0.32, 9.5, 3.3, 10],
  // Chest down on the thighs, hands together ahead of the chin: blended in from `ride` by how deep the tuck is.
  tuck:    [10.4, 1.12, 0.3, 6.6, -3.5, 6.2],
  push:    [3.9, 0.38, 0.16, 9, 3.1, 9.5],
  kick:    [3.4, 0.24, 0.1, 5, 4.4, 10],
  air:     [3.2, 0.2, 0.26, 6, 7.4, 5.5],
  turn:    [5.4, 0.35, 0.51, 9, 4.2, 10],
  carve:   [6.8, 0.43, 0.87, 8, 4.7, 11],
  brake:   [6.3, 0.09, 0.52, 9, 5.3, 8],
  stop:    [1.3, 0.05, 0.18, 5, 3.4, 12],
  regroup: [0.4, 0.02, 0.07, 3, 2.2, 15],
  assist:  [14, 0.65, 0.13, 9, 1, 14],
  probe:   [5.1, 0.40, 0.10, 12, 0, 10],
  shovel:  [5.9, 0.39, 0.08, 12, 0, 10],
  fall:    [19.9, 1.31, 0.18, 5, 5.2, 3],
  recover: [12.5, 0.62, 0.27, 8, 3.2, 13],
  radio:   [0.6, 0.09, 0.10, 4, 2.2, 14],
  sled:    [3.8, 0.25, 0.12, -6.5, 2.3, 13],
  inspect: [5.8, 0.53, 0.13, 8, 0.4, 13],
  seated:  [13.7, 0.09, 0.06, 3.5, 0.7, 11],
  drive:   [14.2, 0.43, 0.06, 12, 0.7, 7.5],
  // Sitting asleep: back against the wall, hands in the lap, the head dropped forward on the chest.
  doze:    [13.9, -0.1, 0.06, 2.6, 0.9, 11.5],
  // Working a chainsaw into a trunk at his feet: knees bent, bent over it, both hands low on its two handles.
  saw:     [8.6, 0.62, 0.05, 10, 1.2, 15.5],
};

interface Leg {
  hip: V;
  knee: V;
  ankle: V;
  foot: V;
  sole: V;
}

interface Arm {
  shoulder: V;
  elbow: V;
  hand: V;
  tip?: V;
}

interface Rig {
  hips: V;
  body: Frame;
  chest: V;
  head: V;
  face: Frame;
  legs: Leg[];
  arms: Arm[];
  probe?: [V, V];
  shovel?: [V, V];
  /** How much snow is on the shovel's blade, 0..1. */
  load?: number;
}

const POLE = 21.5;

/**
 * One shovelful, `phase` 0..1 through it: the blade is driven into the snow, levered up with its load, swung out to
 * the side and tipped, and brought back for the next. Where the blade's neck and the grip are (ahead of the digger,
 * to their side, above the snow), how much further the back bends over it, how far the shoulders have turned with
 * the throw, and how much snow is on the blade.
 */
export interface ShovelStroke {
  blade: readonly [number, number, number];
  grip: readonly [number, number, number];
  bend: number;
  turn: number;
  load: number;
}
const SHOVEL_KEYS: readonly (readonly [number, readonly [number, number, number], readonly [number, number, number], number, number])[] = [
  [0, [19, 3, 9], [5, -3, 27], 0, 0],
  [0.24, [25, 2, -1.5], [11, -2, 22], 0.26, -0.05],
  [0.46, [18, 4, 9.5], [4, -3, 24.5], 0.02, 0],
  [0.68, [8, 20, 19], [0, 4, 26], -0.24, 0.5],
  [0.82, [6, 22, 15], [0, 5, 25], -0.2, 0.55],
  [1, [19, 3, 9], [5, -3, 27], 0, 0],
];
export function shovelStroke(phase: number): ShovelStroke {
  const t = phase - Math.floor(phase);
  let i = 0;
  while (i < SHOVEL_KEYS.length - 2 && SHOVEL_KEYS[i + 1][0] <= t) i++;
  const a = SHOVEL_KEYS[i];
  const b = SHOVEL_KEYS[i + 1];
  const k = ease((t - a[0]) / (b[0] - a[0]));
  const at = (p: readonly [number, number, number], q: readonly [number, number, number]): [number, number, number] => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
  // The blade comes out of the snow full, and is empty again once it has been tipped.
  const load = clamp((t - 0.26) / 0.08, 0, 1) * clamp((0.76 - t) / 0.06, 0, 1);
  return { blade: at(a[1], b[1]), grip: at(a[2], b[2]), bend: a[3] + (b[3] - a[3]) * k, turn: a[4] + (b[4] - a[4]) * k, load };
}

function buildRig(o: Outfit, equipment: Equipment, angle: number, pose: RiderPose, phase: number, lean: number, fit?: RiderFit): Rig {
  const flex = o.flex;
  const h = o.height;
  const w = o.width;
  const ski = equipment === 'ski';
  const board = equipment === 'board';
  const motion = fit?.motion;
  const tucked = pose === 'tuck';
  const airborne = pose === 'air';
  // A push is one stroke played through, not a cycle: `phase` is how far through it is.
  const stroke = pose === 'push' && ski ? pushStroke('ski', phase) : pose === 'kick' && board ? pushStroke('board', phase) : null;
  const poling = !!stroke && ski;
  const kicking = !!stroke && board;
  // 0 at either end of the stroke, where the ride pose takes over again, and 1 all the while the snow is touched.
  const engaged = stroke ? ease(phase / 0.16) * (1 - stroke.recover) : 0;
  const drive = stroke ? stroke.sweep * (1 - stroke.recover) : 0;
  const pushSide = (motion?.side ?? 1) < 0 ? -1 : 1;
  const blend = tucked ? ease(motion?.tuck ?? 1) : stroke ? engaged : 1;
  const [crouch, pitch, bank, reach, spread, drop] = tucked || stroke
    ? POSTURES[pose].map((to, i) => POSTURES.ride[i] + (to - POSTURES.ride[i]) * blend)
    : POSTURES[pose];
  const stowed = tucked ? blend : 0;
  const stride = stroke ? 0 : Math.sin(TAU * phase);
  const roll = stroke ? 0 : Math.cos(TAU * phase);
  const carving = pose === 'ride' || pose === 'turn' || pose === 'carve' || pose === 'brake' || pose === 'tuck' || pose === 'push' || pose === 'kick' || airborne;
  const press = carving ? clamp(motion?.press ?? 0, 0, 1) : 0;
  // A trick held in the air: a grab folds the rider over the gear and reaches a hand to it, a spread throws legs
  // and arms wide, and a tweak kicks the gear round across the flight with the body turned against it.
  const grab = airborne ? clamp(motion?.grab ?? 0, 0, 1) : 0;
  const wide = airborne && ski ? clamp(motion?.spread ?? 0, 0, 1) : 0;
  const tweak = airborne ? clamp(motion?.tweak ?? 0, -1, 1) : 0;
  const gather = airborne ? clamp(Math.max(motion?.gather ?? 0.6, grab, 0.6 * Math.abs(tweak)) - 0.5 * wide, 0, 1) : 0;
  const fly = airborne ? clamp(motion?.pitch ?? 0, -0.7, 0.7) : 0;
  const walking = pose === 'walk';
  const recovering = pose === 'recover';
  const fall = pose === 'fall';
  const driving = pose === 'drive';
  const dozing = pose === 'doze';
  const seated = pose === 'seated' || driving || dozing;
  const kneeling = pose === 'assist';
  const shoveling = pose === 'shovel';
  const dig = shoveling ? shovelStroke(phase) : null;
  const stance = fit?.stance ?? (o.goofy ? -1 : 1);
  const fallingSide = lean < 0 ? -1 : 1;
  // The legs and the gear go where a tweak kicks them; the body turns a little the other way against it.
  const legAngle = angle + TWEAK_TURN * tweak;
  const travel = ground(legAngle);
  const across = ground(legAngle + Math.PI / 2);
  // Kicking along, a snowboarder opens the chest toward where the board is going.
  const bodyAngle = angle - 0.35 * TWEAK_TURN * tweak
    + (board ? stance * (Math.PI / 2 - (carving ? 0.16 : 0.04) - (kicking ? 0.6 * engaged : 0)) : (carving ? -lean * 0.16 : 0))
    + (dig ? dig.turn : 0);
  const front = ground(bodyAngle);
  const side = ground(bodyAngle + Math.PI / 2);
  const sway = carving ? stride * 0.45 : walking ? roll * 0.85 : stride * 0.25;
  const pace = fit?.pace ?? 0.5;
  // Legs fold under a landing, draw up in the air and load through a push; never further than the fall's own heap.
  const sink = Math.min(20.5, (carving ? flex * crouch + 0.8 * Math.abs(lean) + 0.48 * roll + 1.65 * pace + 7.4 * press + 7.2 * gather + 1.5 * drive + 4 * grab
    : crouch * (recovering ? 1 - 0.65 * phase : 1)) + (recovering ? 1.25 * (1 - phase) : 0)
    // The knees give as the blade is driven in, and straighten to lift it.
    + (dig ? 12 * Math.max(0, dig.bend) : 0));
  const hipForward = fall ? -3.2 : seated ? -4 : kneeling ? -2.6 : carving ? -(board ? 0.1 : pitch * 4.8) : 0;
  // The weight goes over the planted pole, and over the front foot while the back one kicks.
  const hips = put(put(EMPTY, front, hipForward, across, lean * bank * 4.8 + sway + (poling ? pushSide * 1.1 * drive : 0), (27.8 - sink) * h),
    travel, kicking ? 3.3 * engaged : 0, across, kicking ? stance * 1.2 * engaged : 0, 0);
  const recovery = recovering ? 1 - phase : 1;
  const lay = put(EMPTY, front, (pitch + 0.2 * drive + 0.1 * press + (dig ? dig.bend : 0)) * recovery * (board && carving ? 0.54 + 0.3 * stowed : 1), across, lean * bank * flex, 1);
  // In the air the body stays square to the skis or board: tips up, it lies back along the line of flight.
  const flown = fly ? put(lay, travel, -Math.sin(fly) * 0.72, across, 0, 0) : lay;
  // Reaching for a grab, the rider folds forward over the gear.
  const tilt = fall ? put(EMPTY, travel, 0.46, across, fallingSide * 0.83, 0.29) : grab ? put(flown, front, 1.05 * grab, side, 0.35 * grab, 0) : flown;
  const body = frame(unit(tilt), front);
  const chest = add(hips, mul(body.up, 16.4 * h));
  const head = put(add(chest, mul(body.up, 6.05 * h)), body.front, 1, body.side, 0, 0);
  const glance = pose === 'regroup' ? stride * 0.43 : pose === 'radio' ? -0.24 : carving ? lean * 0.17 : 0;
  const faceDirection = ground(bodyAngle + glance - (board ? stance * (carving ? 0.96 - (kicking ? 0.5 * engaged : 0) : 0.72) : 0));
  const headDip = dozing ? 0.78 : pose === 'inspect' || pose === 'probe' || pose === 'saw' || shoveling || kneeling ? 0.43 : carving ? 0.08 : -0.07;
  const face = frame(unit(put(EMPTY, faceDirection, fall ? 0.63 : headDip, across, lean * bank * 0.23, fall ? 0.75 : 1)), faceDirection);
  const legs: Leg[] = [];
  const arms: Arm[] = [];
  let probe: [V, V] | undefined;
  const search = pose === 'probe' && !board;
  const probePoint = put(EMPTY, front, 12.2, side, 1.75, 0);
  const probeGrip = add(probePoint, v(-front.x * 2.8, -front.y * 2.8, 18.5 + 2 * stride));
  if (search) probe = [probeGrip, probePoint];
  const shovel: Rig['shovel'] = dig
    ? [put(EMPTY, front, dig.grip[0], side, dig.grip[1], dig.grip[2]), put(EMPTY, front, dig.blade[0], side, dig.blade[1], dig.blade[2])]
    : undefined;
  for (const s of SIDES) {
    const step = s * stride;
    const skiLead = ski ? s * (fit?.skiLead ?? (carving ? lean * 3.4 : 0)) : 0;
    const bootOffset = walking ? step * 6.7 : kneeling ? (s > 0 ? 6.6 : -5) :
      seated ? (driving ? 3.8 : 9) : recovering ? s * 3.3 : fall ? s * -4.5 : skiLead;
    const stanceHalf = board ? 8 * (fit?.scale ?? 1) : ski ? (fit?.skiHalf ?? 4.6) : 4.05 * w;
    // Rotate the hips and the feet as a pair: body-right points toward the
    // tail in regular stance, and toward the nose in goofy stance.
    const boardSide = -s * stance;
    let foot = board
      ? put(EMPTY, travel, boardSide * stanceHalf * Math.cos(fly), across, fall ? bootOffset : 0, 0)
      : put(EMPTY, travel, bootOffset, across, s * (stanceHalf + 7.5 * wide), 0);
    // A board pitched in the air carries its boots with it: the nose foot up, the tail foot down.
    foot.z = (walking ? Math.max(0, step) * 2.6 : fall && s > 0 ? 2.3 : board ? boardSide * stanceHalf * Math.sin(fly) : 0);
    if (fall && !board) {
      foot.x += across.x * s * 4.4;
      foot.y += across.y * s * 4.4;
    }
    // The back foot comes out of its binding to the toe side, goes down on the snow and pushes the board along.
    const kick = kicking && boardSide < 0 && stroke ? engaged : 0;
    if (kick && stroke) foot = mix(foot, put(EMPTY, travel, stroke.along, across, stance * stroke.out, stroke.lift), kick);
    const ankle = add(foot, v(0, 0, 3.65 * h));
    const pelvis = put(hips, body.front, -0.45, body.side, s * 3.65 * w, -0.55);
    const footForward = ground(board ? legAngle + stance * Math.PI / 2 * (1 - 0.72 * kick) + s * 0.23 :
      legAngle + s * (fit?.skiFan ?? (pose === 'brake' ? 0.22 : 0.065)) + s * 0.35 * wide);
    const kneeBend = board ? add(footForward, mul(travel, boardSide * 0.42)) :
      put(EMPTY, footForward, kneeling && s < 0 ? 0.9 : 1, across, s * (carving ? 0.22 : 0.1), seated ? 0.8 : -0.16);
    const knee = hinge(pelvis, ankle, 12.05 * h, 12.15 * h, kneeBend);
    legs.push({ hip: pelvis, knee, ankle, foot: footForward, sole: foot });

    const shoulder = put(add(chest, mul(body.up, -1.65)), body.front, -0.3, body.side, s * 6.3 * w, 0);
    // A board stance balances with the arms along the board rather than reaching
    // ahead like a skier. Edge load drops the inside hand and opens the other.
    const armReach = board && carving ? 2.2 + s * 1.7 + stowed * (1.6 - s * 0.9) + (kicking ? -s * stance * 3 * (drive - 0.5) * engaged : 0) : reach;
    const armSpread = board && carving ? 5.6 + Math.abs(lean) * 2.7 - 3.6 * stowed + 2.6 * gather : spread;
    let hand = put(shoulder, front, armReach + (walking ? -step * 5.8 : stride * (carving ? s * 1.25 : 0.45)),
      side, s * armSpread, -drop + (carving ? -s * lean * 2.6 : 0) - 2.2 * press);
    if (search && probe) hand = add(probeGrip, s > 0 ? EMPTY : v(front.x * 0.4, front.y * 0.4, -3.0));
    if (shovel) hand = mix(shovel[0], shovel[1], s > 0 ? 0.42 : 0.04);
    if (pose === 'radio' && s > 0) hand = put(head, front, 3.15, side, 3.6 * w, -4.6);
    if (pose === 'regroup' && s > 0) hand = put(shoulder, front, ski ? 5.7 : 6.8, side, 2.5, ski ? -10.6 : -8.0);
    if (pose === 'inspect') hand = put(shoulder, front, s > 0 ? 8.1 : 9.2, side, -s * 2.15, s > 0 ? -9.5 : -11.2);
    if (kneeling && s < 0) hand = put(shoulder, front, 5.9, side, -3, -13.1);
    // The saw: the right hand on the rear handle by the trigger, the left round the front handle bar ahead of it.
    if (pose === 'saw') hand = put(shoulder, front, s > 0 ? 7.2 : 11.4, side, s > 0 ? -s * 4.4 : -s * 3.4, s > 0 ? -15.2 : -14.2);
    if (recovering && s > 0) hand = put(hips, front, 8.4, side, 8.2, -11.8);
    if (fall) hand = put(shoulder, travel, s * 5.3, across, s * 5.8, -3.25 + s);
    // The grabbing hand goes down the outside to the gear, where the follow camera behind sees it: a skier's to the
    // outside edge of their own ski beside the boot, a snowboarder's to the toe edge between the feet. The other arm
    // goes up and out for balance. A spread throws both arms wide.
    const grabbing = grab > 0 && s === 1;
    if (grab > 0) {
      const at = grabbing ? (board ? put(EMPTY, front, 3.6, travel, 0, 2.2) : put(foot, travel, 1.2, across, s * 3.1, 2.6))
        : put(shoulder, side, s * 9.8 * w, front, -0.5, 9.5);
      hand = mix(hand, within(shoulder, at, 16 * h), grabbing ? grab : 0.85 * grab);
    }
    if (wide) hand = mix(hand, put(shoulder, side, s * 13.5 * w, front, 0.5, 2.5), wide);
    // The pole goes in beside the boot nearly upright and is driven back past the hip, tip fixed where it went in.
    const plant = poling && stroke && s === pushSide
      ? put(EMPTY, travel, stroke.along + skiLead, across, s * (stanceHalf + stroke.out), stroke.lift) : null;
    if (plant && stroke) {
      const rake = 0.16 + 0.8 * stroke.sweep;
      hand = mix(hand, within(shoulder, put(plant, travel, Math.sin(rake) * POLE, across, -s * 2.4, Math.cos(rake) * POLE), 16 * h), engaged);
    }
    const elbow = hinge(shoulder, hand, 8.5 * h, 7.9 * h,
      put(EMPTY, front, -0.64, side, s * 0.61, pose === 'radio' && s > 0 ? -0.94 : -0.55));
    let tip: V | undefined;
    if (ski && !search) {
      if (fall) tip = put(hand, travel, -7, across, -s * 13, -hand.z + 0.5);
      else if (seated) tip = put(hand, front, -8, side, s * 2.2, -18.4);
      else if (carving || pose === 'sled' || walking) {
        const trailing = pose === 'sled' ? -9.2 : pose === 'brake' ? -2.5 : pose === 'carve' ? -7.5 : -6.2;
        const planted = pose === 'turn' ? Math.max(0, -s * lean) : 0;
        tip = put(hand, travel, trailing + s * stride * 1.9 + 7.8 * planted,
          across, s * (1.3 + Math.abs(lean) * 2), -hand.z + (recovering ? 0 : (1 - planted) * (pose === 'brake' ? 0.7 : 3.4)));
        // Tucked, the poles lie back under the arms; in the air they are carried clear of the snow.
        if (stowed) tip = mix(tip, put(hand, travel, -19.2, across, s * 2.6, 1.8), stowed);
        if (airborne) tip = put(hand, travel, -10.5 - 3 * Math.sin(fly), across, s * 5.5, -15);
        // A hand at the gear carries its pole trailing back level; arms thrown wide carry theirs out with them.
        if (grabbing) tip = mix(tip, put(hand, travel, -16, across, s * 3, 1.5), grab);
        if (wide) tip = mix(tip, put(hand, side, s * 7, travel, -12, -6), wide);
        if (plant) tip = mix(tip, plant, engaged);
      } else {
        tip = put(hand, front, pose === 'radio' && s > 0 ? -10 : -1.2, side, s * 1.1, -hand.z);
      }
    }
    arms.push({ shoulder, elbow, hand, tip });
  }
  return { hips, body, chest, head, face, legs, arms, probe, shovel, load: dig?.load };
}

function drawLeg(c: CanvasRenderingContext2D, jobs: Job[], leg: Leg, o: Outfit, equipment: Equipment): void {
  const { hip, knee, ankle, foot, sole } = leg;
  const w = o.width * (o.cut === 'anorak' || o.cut === 'parka' ? 1.07 : 1);
  const upper = (at: V, half: number, f: number): Ring => ({ at, half: half * w, front: f });
  const thigh = limbFrame(knee, hip, foot);
  const calf = limbFrame(ankle, knee, foot);
  const pants: Material = (tier, side) => tier === 0 && side === 7 ? HEM : o.pants;
  mesh(c, jobs, thigh, [
    upper(mix(knee, hip, -0.1), 2.1, 2.1),
    upper(mix(knee, hip, 0.27), 2.46, 2.38),
    upper(mix(knee, hip, 0.85), 2.97, 2.85),
    upper(mix(knee, hip, 1.13), 2.55, 2.55),
  ], pants, (p, t, s) => {
    if (t === 1 && (s === 1 || s === 5)) {
      p.line([[0.52, 0], [0.43, 1]], p.tone(o.pants, 1.3), 0.32);
      if (o.cut === 'bib' || o.cut === 'parka') {
        p.line([[0.15, 0.66], [0.77, 0.58]], p.tone(INK), 0.52);
        p.line([[0.72, 0.58], [0.71, 0.42]], p.tone(HARDWARE), 0.43);
      }
    }
  });
  mesh(c, jobs, calf, [
    upper(mix(ankle, knee, -0.07), 1.81, 1.7),
    upper(mix(ankle, knee, 0.23), 2.01, 1.96),
    upper(mix(ankle, knee, 0.83), 2.28, 2.19),
    upper(mix(ankle, knee, 1.07), 2.24, 2.1),
  ], (t, s) => t === 0 ? HEM : pants(t, s), (p, t, s) => {
    if (t === 1 && (s === 7 || s === 0 || s === 6)) {
      p.line([[0.02, 0.11], [0.58, 0.25], [0.92, 0.22]], p.tone(HARDWARE, 0.75), 0.43);
    }
  });

  const shoe = frame(UP, foot);
  const bootWidth = equipment === 'board' ? 2.48 : equipment === 'foot' ? 2.27 : 2.04;
  const bootAt = (f: number, z: number): V => put(sole, shoe.front, f, shoe.side, 0, z * o.height);
  mesh(c, jobs, shoe, [
    { at: bootAt(0.85, 0.25), half: bootWidth, front: 3.82, back: 3.15 },
    { at: bootAt(0.85, 1.25), half: bootWidth + 0.12, front: 3.94, back: 3.03 },
    { at: bootAt(0.41, 2.43), half: bootWidth - 0.1, front: 3.59, back: 2.55 },
    { at: bootAt(-0.15, 4.65), half: bootWidth - 0.3, front: 1.9, back: 2.05 },
  ], (t) => t === 0 ? '#131e2a' : t === 1 ? '#344257' : BOOT, (p, t, s) => {
    if (t === 1 && (s === 0 || s === 6 || s === 7)) p.line([[0.04, 0.35], [0.96, 0.35]], p.tone(HARDWARE), 0.38);
    if (t === 2 && (s === 0 || s === 6 || s === 7)) {
      p.line([[0.09, 0.33], [0.88, 0.41]], p.tone(HARDWARE, 1.4), 0.55);
      p.line([[0.19, 0.66], [0.83, 0.72]], p.tone(equipment === 'ski' ? '#9eaeb7' : o.trim), 0.47);
    }
  }, 0.72, depth(ankle) + 0.6);
}

function drawJacket(c: CanvasRenderingContext2D, jobs: Job[], rig: Rig, o: Outfit, look: RiderLook): void {
  const { body, hips, chest } = rig;
  const w = o.width;
  const long = o.cut === 'parka' ? 2.3 : o.cut === 'anorak' ? 1.1 : 0;
  const puff = o.cut === 'quilt' ? 0.65 : o.cut === 'anorak' ? 0.35 : 0;
  const shape = (t: number, half: number, f: number, b: number, offset = 0): Ring =>
    ({ at: put(mix(hips, chest, t), body.front, offset, body.side, 0, 0),
      half: (half + puff) * w, front: (f + puff) * w, back: (b + puff) * w });
  const bottom = -(1.6 + long) / (16.4 * o.height);
  mesh(c, jobs, body, [
    shape(bottom, 5.54, 3.27, 3.32, -0.18),
    shape(bottom + 0.14, 5.63, 3.54, 3.59, -0.1),
    shape(0.37, o.cut === 'parka' ? 5.04 : 5.38, 3.53, 3.31),
    shape(0.73, 6.08, 4.1, 3.6, 0.24),
    shape(0.92, 6.18, 3.87, 3.45),
    shape(1.02, 3.04, 2.7, 2.71, 0.2),
    shape(1.145, 2.74, 2.39, 2.48, 0.56),
  ], (t, s) => {
    if (t === 5) return o.cut === 'parka' ? o.shell : HEM;
    if (t === 0 || s === 1 || s === 5) return o.dark;
    if ((o.cut === 'yoke' && t >= 3) || (o.cut === 'bib' && t < 2)) return o.dark;
    return o.shell;
  }, (p, t, s) => {
    if (t === 5) {
      p.line([[0, 0.82], [1, 0.82]], p.tone(o.trim, 0.95), 0.5);
      return;
    }
    if (s === 7 && (o.cut !== 'anorak' || t >= 3)) {
      p.line([[0.49, 0.02], [0.51, 0.96]], p.tone(INK, 1.12), 0.72);
      p.line([[0.6, 0.05], [0.61, 0.94]], p.tone(o.trim, 0.83), 0.29);
      if (t === 4) p.line([[0.51, 0.65], [0.51, 0.21]], p.tone(o.trim, 1.16), 0.62);
    }
    if ((s === 0 || s === 6) && (t === 2 || t === 3)) {
      const flip = s === 6;
      const start = flip ? 0.18 : 0.82;
      const end = flip ? 0.74 : 0.26;
      if (t === 2) {
        p.line([[start, 0.21], [end, 0.70]], p.tone(o.dark, 0.64), 0.68);
        p.line([[end, 0.7], [end, 0.56]], p.tone(o.trim, 1.04), 0.58);
      }
      if (t === 3 && look === 'lead') crossPatch(p, 0.24, 0.09, 0.62, 0.81);
      if (t === 3 && look === 'ines') {
        bar(p, 0.2, 0.29, 0.42, 0.64, p.tone(INK));
        p.line([[0.34, 0.51], [0.70, 0.51]], p.tone(o.trim, 1.25), 0.62);
      }
    }
    if (o.cut === 'anorak' && t === 2 && s === 7) {
      p.panel([[0.04, 0.12], [0.96, 0.12], [0.98, 0.53], [0.78, 0.76], [0.22, 0.76], [0.02, 0.53]], p.tone(o.dark, 1.09));
      p.line([[0.16, 0.54], [0.84, 0.54]], p.tone(o.trim, 0.84), 0.47);
    }
    if (o.cut === 'quilt' && t > 0 && t <= 3) {
      p.line([[0, 0.1], [1, 0.1]], p.tone(o.dark, 0.93), 0.44);
      if (t === 2) p.line([[0, 0.52], [1, 0.55]], p.tone(o.dark, 1.02), 0.36);
    } else if (t === 3 || (t === 1 && (s === 1 || s === 5))) {
      p.line([[0.02, 0.08], [0.98, 0.08]], p.tone(o.trim, 0.73), 0.39);
    }
    if (o.pack && o.pack !== 'utility' && (s === 0 || s === 6) && t >= 2 && t <= 4) {
      const u = s === 0 ? 0.88 - (t - 2) * 0.10 : 0.12 + (t - 2) * 0.10;
      p.line([[u, 0.01], [u + (s === 0 ? -0.10 : 0.10), 0.99]], p.tone(BOOT, 1.13), o.pack === 'slim' ? 0.75 : 1.02);
    }
  }, 0.83, depth(mix(hips, chest, 0.49)));
}

function drawPack(c: CanvasRenderingContext2D, jobs: Job[], rig: Rig, o: Outfit): void {
  const { body, hips, chest } = rig;
  const style = o.pack;
  if (!style) return;
  const rescue = style === 'patrol' || style === 'support';
  const utility = style === 'utility';
  const heavy = style === 'support';
  const width = heavy ? 5.35 : rescue ? 4.9 : utility ? 4.45 : style === 'slim' ? 3.35 : 4.15;
  const main = heavy ? '#31465f' : rescue ? '#25374d' : utility ? '#3d443e' : style === 'slim' ? o.dark : '#344858';
  const attachment = heavy ? '#c4904e' : rescue ? '#d44a3a' : o.trim;
  const packAt = (t: number, back: number, half: number, f: number, rear: number): Ring => ({
    at: put(mix(hips, chest, t), body.front, -back, body.side, 0, 0),
    half: half * width, front: f, back: rear,
  });
  mesh(c, jobs, body, [
    packAt(utility ? 0.03 : 0.09, 3.65, 0.70, 1.45, 1.6),
    packAt(utility ? 0.16 : 0.25, 4.24, 0.97, 1.6, heavy ? 3.05 : 2.61),
    packAt(utility ? 0.36 : 0.67, 4.65, 1, 1.8, heavy ? 3.50 : 2.79),
    packAt(utility ? 0.49 : 0.94, 4.01, 0.71, 1.55, 1.97),
  ], (t, s) => (t === 2 && (s === 3 || s === N)) ? '#445770' : main, (p, t, s) => {
    if (t === 1 && s === 3 && style === 'patrol') {
      p.panel([[0.12, 0.2], [0.87, 0.2], [0.9, 0.75], [0.79, 0.89], [0.2, 0.89], [0.11, 0.74]], p.tone(attachment, 1.1));
      crossPatch(p, 0.29, 0.31, 0.42, 0.48);
    }
    if (t === 1 && s === 3 && heavy) {
      p.panel([[0.24, 0.75], [0.76, 0.75], [0.7, 0.41], [0.5, 0.22], [0.3, 0.41]], p.tone(attachment, 1.22));
      p.line([[0.36, 0.51], [0.49, 0.4], [0.66, 0.59]], p.tone(INK), 0.64);
    }
    if (t === 1 && (s === 2 || s === 4 || (s === 3 && !rescue))) {
      p.line([[0.02, 0.8], [0.75, 0.75], [0.93, 0.68]], p.tone(INK, 0.97), 0.78);
      p.line([[0.78, 0.72], [0.79, 0.49]], p.tone(attachment, 1.08), 0.65);
      p.line([[0.07, 0.24], [0.93, 0.24]], p.tone(attachment, 0.91), style === 'slim' ? 0.45 : 0.64);
    }
    if (t === 2 && (s === 3 || s === 2 || s === 4)) p.line([[0.05, 0.54], [0.97, 0.58]], p.tone(HARDWARE, 1.18), 0.44);
  });

  if (heavy) {
    const root = put(mix(hips, chest, 0.24), body.front, -5.9, body.side, 4.3, 0);
    const tip = put(add(chest, mul(body.up, 2.8)), body.front, -4.7, body.side, 4.8, 0);
    if (sink) {
      rod(c, jobs, root, tip, 0.42, '#7b8d9a');
      rod(c, jobs, put(tip, body.front, 0, body.side, -1.4, 0), put(tip, body.front, 0, body.side, 1.3, 0), 0.5, '#e5aa5e');
    } else jobs.push({ depth: depth(mix(root, tip, 0.51)) - 0.8, draw: () => {
      line(c, [project(root), project(tip)], INK, 1.18);
      line(c, [project(root), project(tip)], '#7b8d9a', 0.56);
      line(c, [project(put(tip, body.front, 0, body.side, -1.4, 0)), project(put(tip, body.front, 0, body.side, 1.3, 0))], '#e5aa5e', 1.06);
    } });
  }
}

function drawArm(c: CanvasRenderingContext2D, jobs: Job[], arm: Arm, rig: Rig, o: Outfit, look: RiderLook, side: number, pose: RiderPose): void {
  const { shoulder, elbow, hand } = arm;
  const front = rig.body.front;
  const w = o.width * (o.cut === 'quilt' ? 1.09 : 1);
  const a = (at: V, half: number, f: number): Ring => ({ at, half: half * w, front: f * w });
  const upper = limbFrame(elbow, shoulder, front);
  const lower = limbFrame(hand, elbow, front);
  const shell = o.cut === 'vest' ? o.dark : o.shell;
  // Shoulder yokes sit inside the jacket at the root before puffing up over the biceps.
  mesh(c, jobs, upper, [
    a(mix(elbow, shoulder, -0.09), 1.83, 1.73),
    a(mix(elbow, shoulder, 0.38), 2.35, 2.05),
    a(mix(elbow, shoulder, 0.76), 2.58, 2.26),
    a(mix(elbow, shoulder, 1.02), 2.21, 2.04),
    a(mix(elbow, shoulder, 1.21), 1.11, 1.36),
  ], (t, s) => t >= 2 && o.cut === 'yoke' ? o.dark : t === 0 && (s === 2 || s === 4) ? o.dark : shell, (p, t, s) => {
    if (t === 1 && look === 'lead' && (s === 7 || s === (side > 0 ? 1 : 5))) crossPatch(p, 0.08, 0.02, 0.84, 0.94);
    if (t === 1 && look === 'tomas' && (s === 1 || s === 5)) {
      p.panel([[0.17, 0.83], [0.82, 0.83], [0.74, 0.4], [0.48, 0.16], [0.25, 0.38]], p.tone(INK));
      p.line([[0.29, 0.61], [0.49, 0.42], [0.69, 0.61]], p.tone(o.trim, 1.2), 0.53);
    }
    if (t === 1 && look === 'ines' && (s === 1 || s === 5 || s === 7)) {
      bar(p, 0.13, 0.27, 0.48, 0.75, p.tone(INK));
      p.line([[0.23, 0.46], [0.7, 0.46]], p.tone(o.trim, 1.22), 0.65);
    }
    if (t === 2) p.line([[0.04, 0.5], [0.96, 0.5]], p.tone(o.trim, 0.85), 0.42);
  });
  mesh(c, jobs, lower, [
    a(mix(hand, elbow, 0.14), 1.39, 1.44),
    a(mix(hand, elbow, 0.30), 1.56, 1.57),
    a(mix(hand, elbow, 0.75), 2.04, 1.87),
    a(mix(hand, elbow, 1.08), 1.84, 1.75),
  ], (t, s) => t === 0 ? HEM : (s === 2 || s === 4 ? o.dark : shell), (p, t, s) => {
    if (t === 1 && (s === 0 || s === 6 || s === 7)) {
      p.line([[0.02, 0.28], [0.94, 0.22]], p.tone(o.trim, 0.95), 0.43);
    }
    if (t === 2) p.line([[0.05, 0.76], [0.90, 0.55]], p.tone(o.dark, 0.81), 0.45);
  });

  const finger = unit(sub(hand, elbow));
  mesh(c, jobs, lower, [
    a(add(hand, mul(finger, 1.65)), 0.89, 0.84),
    a(add(hand, mul(finger, 0.66)), 1.36, 1.25),
    a(add(hand, mul(finger, -0.83)), 1.37, 1.18),
    a(add(hand, mul(finger, -1.29)), 0.98, 0.96),
  ], (t) => t === 1 ? '#334256' : BOOT, (p, t, s) => {
    if (t === 1 && (s === 0 || s === 7 || s === 6)) p.line([[0.14, 0.53], [0.82, 0.48]], p.tone(HARDWARE), 0.35);
  }, 0.62, depth(hand) + 0.52);

  if (sink && side > 0 && (pose === 'radio' || pose === 'inspect')) {
    const top = add(hand, mul(UP, pose === 'radio' ? 3.8 : 2.4));
    rod(c, jobs, add(hand, mul(UP, 0.12)), top, 0.62, '#597587');
    rod(c, jobs, top, add(top, v(-0.13, 0, 1.4)), 0.2, '#e7aa55');
  } else if (side > 0 && (pose === 'radio' || pose === 'inspect')) {
    const a = project(add(hand, mul(UP, 0.12)));
    const b = project(add(hand, mul(UP, pose === 'radio' ? 3.8 : 2.4)));
    jobs.push({ depth: depth(hand) + 1.35, draw: () => {
      line(c, [a, b], INK, 2.05);
      line(c, [a, b], '#597587', 1.15);
      line(c, [{ x: b.x, y: b.y - 0.2 }, { x: b.x - 0.13, y: b.y - 1.5 }], '#e7aa55', 0.63);
    } });
  }
}

function drawHead(c: CanvasRenderingContext2D, jobs: Job[], rig: Rig, o: Outfit, look: RiderLook): void {
  const { face, head } = rig;
  const w = 0.89 + 0.11 * o.width;
  const h = 0.9 + 0.1 * o.height;
  const shell = o.helmet;
  const scarf = o.cut === 'anorak' ? o.dark : '#2c3846';
  const headAt = (z: number, half: number, f: number, b: number, shift = 0): Ring => ({
    at: put(add(head, mul(face.up, z * h)), face.front, shift, face.side, 0, 0),
    half: half * w, front: f, back: b,
  });
  if (look === 'ines') {
    const root = put(head, face.front, -3.4, face.side, 1.65, -1.9);
    const end = put(root, face.front, -0.6, face.side, 1.35, -6.2);
    const hair = limbFrame(end, root, face.front);
    mesh(c, jobs, hair, [
      { at: end, half: 0.47, front: 0.45 },
      { at: mix(end, root, 0.48), half: 1.24, front: 0.88 },
      { at: root, half: 1.23, front: 0.94 },
    ], (t) => t ? '#4e382f' : '#6f4a36', undefined, 0.59);
  }
  mesh(c, jobs, face, [
    headAt(-4.3, 2.08, 2.66, 1.9, 0.41),
    headAt(-3.33, 3.05, 3.28, 2.72, 0.32),
    headAt(-1.78, 3.88, 3.63, 3.18, 0.14),
    headAt(-0.55, 4.39, 4.00, 3.85),
    headAt(1.82, 4.53, o.brim ? 4.67 : 4.28, 4.29),
    headAt(3.92, 4.27, 3.89, 3.95, -0.09),
    headAt(5.33, 3.14, 2.88, 3.06, -0.05),
    headAt(5.88, 1.72, 1.66, 1.81),
  ], (t, s) => {
    const cheek = s === 7 || s === 0 || s === 6;
    if (t === 0) return look === 'tomas' && cheek ? '#48352e' : scarf;
    if (t === 1) return cheek ? o.skin : scarf;
    if (t === 2) return cheek ? (look === 'tomas' ? '#8b6555' : o.skin) : BOOT;
    if (t === 3) return '#2b3544';
    return shell;
  }, (p, t, s) => {
    const front = s === 7;
    const cheek = s === 0 || s === 6;
    if (t === 1 && (front || cheek)) {
      if (look === 'tomas') p.panel([[0, 0.03], [1, 0.03], [0.87, 0.59], [0.49, 0.25], [0.1, 0.59]], p.tone('#513831'));
      else if (front) p.line([[0.32, 0.38], [0.69, 0.41]], p.tone('#745347'), 0.42);
    }
    if (t === 2 && front) {
      p.panel([[0.37, 0.8], [0.6, 0.8], [0.72, 0.29], [0.49, 0.15], [0.36, 0.32]], p.tone(o.skin, 1.07));
      p.line([[0.49, 0.16], [0.68, 0.29]], p.tone('#845d50'), 0.38);
    }
    if (t === 2 && cheek) p.line([[s === 0 ? 0.83 : 0.17, 0.18], [s === 0 ? 0.49 : 0.51, 0.91]], p.tone('#483f41'), 0.51);
    if (t === 3) {
      if (front || cheek) {
        const lo = s === 6 ? 0.36 : 0.04;
        const hi = s === 0 ? 0.64 : 0.96;
        p.panel([[lo, 0.25], [lo + 0.08, 0.10], [hi - 0.08, 0.10], [hi, 0.34], [hi - 0.01, 0.87], [lo + 0.02, 0.90]], p.tone(o.lens, 1.32));
        p.panel([[lo + 0.02, 0.2], [hi - 0.03, 0.33], [hi - 0.02, 0.55], [lo + 0.02, 0.43]], p.tone(o.lens, 0.92));
        p.line([[lo + 0.075, 0.7], [hi - 0.1, 0.78]], p.tone('#ffede0', 1.25), 0.35);
      } else {
        p.line([[0, 0.45], [1, 0.54]], p.tone(o.trim, 0.84), 0.57);
        if (s === 2 || s === 4) bar(p, 0.37, 0.25, 0.51, 0.25, p.tone('#9aadb8'));
      }
    }
    if (t === 4) {
      p.line([[0.02, 0.14], [0.98, 0.16]], p.tone(shell, 1.22), 0.42);
      if (s === 1 || s === 5) p.line([[0.34, 0.62], [0.78, 0.74]], p.tone('#253647', 0.91), 0.58);
    }
    if (t === 5 && (front || cheek || s === 3)) p.line([[0.38, 0.48], [0.7, 0.64]], p.tone('#34475a'), 0.51);
  }, 0.75, depth(head) + 0.35);
}

function drawShaft(c: CanvasRenderingContext2D, jobs: Job[], hand: V, tip: V, color: string, isProbe: boolean): void {
  const direction = unit(sub(hand, tip));
  const grip = add(hand, mul(direction, isProbe ? 3.15 : 1.65));
  if (sink) {
    rod(c, jobs, tip, grip, isProbe ? 0.36 : 0.26, isProbe ? '#e2a74e' : '#a2b3c0');
    rod(c, jobs, mix(hand, tip, isProbe ? 0.18 : 0.12), grip, 0.5, INK);
    rod(c, jobs, add(grip, mul(direction, -0.78)), grip, 0.56, color);
    // The basket: a flat disc a little way up from the tip.
    const at = mix(tip, hand, 0.07);
    if (!isProbe) mesh(c, jobs, limbFrame(tip, grip, v(1, 0, 0)), [{ at, half: 1.25, front: 1.25 }, { at: add(at, mul(direction, 0.22)), half: 1.25, front: 1.25 }], () => INK);
    return;
  }
  const end = project(tip);
  const top = project(grip);
  const basket = project(mix(tip, hand, isProbe ? 0.025 : 0.07));
  const gripEnd = project(mix(hand, tip, isProbe ? 0.18 : 0.12));
  // The hand and pole share world-space coordinates, but the fist covers the grip.
  jobs.push({ depth: depth(hand) - 0.36, draw: () => {
    line(c, [top, end], '#29394a', isProbe ? 1.25 : 1.02);
    line(c, [top, end], isProbe ? '#e2a74e' : '#a2b3c0', isProbe ? 0.68 : 0.43);
    line(c, [top, gripEnd], INK, 1.52);
    line(c, [top, project(add(grip, mul(direction, -0.78)))], color, 0.85);
    if (isProbe) {
      for (const t of [0.2, 0.39, 0.59, 0.79]) {
        line(c, [project(mix(tip, hand, t)), project(mix(tip, hand, t + 0.055))], '#7a503c', 0.66);
      }
    } else {
      const dx = end.x - top.x;
      const dy = end.y - top.y;
      const length = Math.hypot(dx, dy) || 1;
      line(c, [{ x: basket.x - 1.21 * dy / length, y: basket.y + 1.21 * dx / length },
        { x: basket.x + 1.21 * dy / length, y: basket.y - 1.21 * dx / length }], INK, 0.82);
    }
  } });
}

function outfit(look: RiderLook): Outfit {
  return look === 'lead' ? LEAD : look === 'tomas' ? TOMAS : look === 'ines' ? INES :
    GUESTS[((Math.trunc(look) % GUESTS.length) + GUESTS.length) % GUESTS.length] ?? GUESTS[0];
}

/**
 * Paint only the rider and their hand-held gear at the supplied ground anchor.
 * The scene owns terrain shadows, ski/board edges, bindings' underlying
 * equipment and motion effects. No atlas, DOM or shared animation state.
 */
export function drawRider(c: CanvasRenderingContext2D, look: RiderLook, equipment: Equipment,
  angle: number, pose: RiderPose, phase: number, lean: number, fit?: RiderFit): void {
  const o = outfit(look);
  const rig = buildRig(o, equipment, angle, pose, phase, clamp(lean, -1, 1), fit);
  const jobs: Job[] = [];
  for (const leg of rig.legs) drawLeg(c, jobs, leg, o, equipment);
  drawJacket(c, jobs, rig, o, look);
  drawPack(c, jobs, rig, o);
  rig.arms.forEach((arm, i) => {
    if (arm.tip) drawShaft(c, jobs, arm.hand, arm.tip, o.trim, false);
    drawArm(c, jobs, arm, rig, o, look, SIDES[i], pose);
  });
  if (rig.probe) drawShaft(c, jobs, rig.probe[0], rig.probe[1], o.trim, true);
  if (rig.shovel) {
    // An avalanche shovel: a shaft with a T grip, and a scoop of a blade wider than a hand, dished to hold its load.
    const [grip, blade] = rig.shovel;
    const along = unit(sub(blade, grip));
    const wide = unit(sub(rig.body.side, mul(along, along.x * rig.body.side.x + along.y * rig.body.side.y + along.z * rig.body.side.z)));
    const raw = unit(cross(along, wide));
    // The face of the blade that holds the snow is the one that looks up.
    const up = raw.z < 0 ? mul(raw, -1) : raw;
    const at = (l: number, w: number, h = 0): V => add(add(add(blade, mul(along, l)), mul(wide, w)), mul(up, h));
    const scoop = [at(0, 0), at(1.7, 4.5, 0.9), at(9.6, 4.1, 0.9), at(10.6, 0), at(9.6, -4.1, 0.9), at(1.7, -4.5, 0.9)];
    const load = rig.load ?? 0;
    const heap = [at(2.2, 3.4, 1.1), at(8.6, 3.2, 1.1), at(8.6, -3.2, 1.1), at(2.2, -3.4, 1.1)];
    const crest = at(5.4, 0, 1.1 + 3.6 * load);
    if (sink) {
      const out = sink;
      rod(c, jobs, grip, blade, 0.62, '#adbdca');
      rod(c, jobs, add(grip, mul(wide, 2.1)), sub(grip, mul(wide, 2.1)), 0.7, '#2c3440');
      // Two faces a hair apart, each lit from its own side: the blade is a blade from above it and from under it.
      const face = (a: V, b: V, d: V, color: string, under: string): void => {
        const n = unit(cross(sub(b, a), sub(d, a)));
        const top = n.x * up.x + n.y * up.y + n.z * up.z < 0 ? mul(n, -1) : n;
        const lift = mul(top, 0.22);
        const down = mul(top, -1);
        out.tri(add(a, lift), add(b, lift), add(d, lift), top, top, top, color);
        out.tri(sub(a, lift), sub(d, lift), sub(b, lift), down, down, down, under);
      };
      for (let i = 1; i < scoop.length - 1; i++) face(scoop[0], scoop[i], scoop[i + 1], '#f09a2a', '#b86a1c');
      if (load > 0.02) for (let i = 0; i < heap.length; i++) face(crest, heap[i], heap[(i + 1) % heap.length], '#f4f8ff', '#c3d0e6');
    } else jobs.push({ depth: depth(blade), draw: () => {
      line(c, [project(grip), project(blade)], '#adbdca', 1.9);
      line(c, [project(add(grip, mul(wide, 2.1))), project(sub(grip, mul(wide, 2.1)))], '#2c3440', 2.1);
      panel(c, scoop.map(project), '#f09a2a');
      if (load > 0.02) panel(c, [project(heap[0]), project(crest), project(heap[1]), project(heap[2]), project(heap[3])], '#f4f8ff');
    } });
  }
  drawHead(c, jobs, rig, o, look);
  // Built solid, every garment has already gone to the sink: there is nothing to paint.
  if (sink) return;
  jobs.sort((a, b) => a.depth - b.depth);
  c.save();
  c.lineJoin = 'round';
  c.lineCap = 'round';
  for (const job of jobs) job.draw();
  c.restore();
}

/**
 * The same rider, built solid: every garment, the pack, the helmet and goggles, the poles and whatever is in the hands
 * goes to `out` as lit triangles in place of paint. The follow camera draws its people from this, the way it draws
 * Moxie, so they turn in the light and are seen from wherever it stands. The skis or the board stay the scene's.
 * `trim` off leaves out the stitching, patches and lenses: the plain garments, for a figure too far off to show them.
 */
export function solidRider(out: SolidSink, look: RiderLook, equipment: Equipment,
  angle: number, pose: RiderPose, phase: number, lean: number, fit?: RiderFit, trim = true): void {
  const none = null as unknown as CanvasRenderingContext2D;
  sink = out;
  sinkTrim = trim;
  try {
    drawRider(none, look, equipment, angle, pose, phase, lean, fit);
  } finally {
    sink = null;
  }
}

type Joint = Readonly<{ x: number; y: number; z: number }>;

/** Where the rig puts a rider's joints: x east and y south of the ground anchor, z above the snow, in art units. */
export interface RiderJoints {
  hips: Joint;
  chest: Joint;
  head: Joint;
  /** Left then right: the boot soles, the knees, the hands, and the pole tips of a skier. */
  soles: readonly [Joint, Joint];
  knees: readonly [Joint, Joint];
  hands: readonly [Joint, Joint];
  tips: readonly [Joint | null, Joint | null];
}

/** The same skeleton `drawRider` paints, as numbers: for the scene to find a contact, and for the tests. */
export function riderJoints(look: RiderLook, equipment: Equipment, angle: number, pose: RiderPose, phase: number, lean: number, fit?: RiderFit): RiderJoints {
  const rig = buildRig(outfit(look), equipment, angle, pose, phase, clamp(lean, -1, 1), fit);
  const [l, r] = rig.legs;
  const [la, ra] = rig.arms;
  return {
    hips: rig.hips, chest: rig.chest, head: rig.head,
    soles: [l.sole, r.sole], knees: [l.knee, r.knee], hands: [la.hand, ra.hand], tips: [la.tip ?? null, ra.tip ?? null],
  };
}
