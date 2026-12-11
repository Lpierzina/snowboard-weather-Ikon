// The invented shape of Stormline Ridge: skyline, relief and forest cover, and the
// slope the riding rules read off it. Zones, routes and hit tests stay in
// resort.ts; this module reads them and never moves them. The painter draws from
// the same functions, so what the mountain looks like and how it rides agree.

import type { Vec } from './geometry';
import { pointInPolygon } from './geometry';
import { activeTerrain } from './region';
import { KESTREL_RIBS, LIFT, TREELINE_BAND, WORLD, ZONES, gullyFloor, treelineY } from './resort';

// --- deterministic value noise ----------------------------------------------

export function hash2(ix: number, iy: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Three octaves, centred on zero, roughly -0.5..0.5. */
export function fbm(x: number, y: number): number {
  return valueNoise(x, y) * 0.55 + valueNoise(x * 2.1 + 17, y * 2.1 + 5) * 0.3 + valueNoise(x * 4.3 + 3, y * 4.3 + 41) * 0.15 - 0.5;
}

export function smoothstep(a: number, b: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// --- relief -----------------------------------------------------------------

/** Decorative, unplayable terrain painted around the world rectangle, in world units. */
export const SURROUND = { left: 1400, right: 1400, top: 700, bottom: 600 } as const;

/** The part of the world a default map view has to show: summit crest to the valley road. */
export const RESORT_BOUNDS = { minX: 40, maxX: WORLD.width - 40, minY: 150, maxY: 4700 } as const;

const bell = (u: number, v: number): number => Math.exp(-(u * u + v * v));

// Skyline control points, west to east: West Horn, the Hourglass col, the North
// Bowl rim, Stormline Peak above the summit station, Kestrel Notch and the Kestrel crags.
const CREST: readonly (readonly [number, number])[] = [
  [-1500, 590],
  [-1180, 490],
  [-940, 520],
  [-660, 410],
  [-400, 445],
  [-150, 335],
  [60, 300],
  [150, 258],
  [250, 300],
  [390, 350],
  [520, 312],
  [640, 280],
  [760, 300],
  [900, 268],
  [1010, 250],
  [1200, 292],
  [1380, 264],
  [1520, 242],
  [1640, 214],
  [1735, 166],
  [1790, 136],
  [1850, 174],
  [1960, 232],
  [2100, 262],
  [2250, 296],
  [2400, 340],
  [2500, 292],
  [2560, 220],
  [2650, 288],
  [2740, 204],
  [2830, 278],
  [2930, 224],
  [3040, 282],
  [3200, 320],
  [3420, 300],
  [3650, 405],
  [3900, 385],
  [4200, 485],
  [4500, 530],
  [4700, 600],
];

function crestBase(x: number): number {
  if (x <= CREST[0][0]) return CREST[0][1];
  for (let i = 0; i < CREST.length - 1; i++) {
    if (x <= CREST[i + 1][0]) {
      const t = (x - CREST[i][0]) / (CREST[i + 1][0] - CREST[i][0]);
      return CREST[i][1] + (CREST[i + 1][1] - CREST[i][1]) * t;
    }
  }
  return CREST[CREST.length - 1][1];
}

/** Height of the summit ridge skyline at x: the snowfield lies below (greater y than) it. */
export function crestY(x: number): number {
  return crestBase(x) + 26 * fbm(x / 62, 2.3);
}

/** The skyline with its teeth filed off, so the relief below the ridge is shaped by its broad run and not by every notch. */
function crestSmooth(x: number): number {
  return (crestBase(x - 220) + crestBase(x - 110) + crestBase(x) + crestBase(x + 110) + crestBase(x + 220)) / 5;
}

function ribX(rib: readonly Vec[], y: number): number | null {
  if (y < rib[0].y - 60 || y > rib[rib.length - 1].y + 60) return null;
  if (y <= rib[0].y) return rib[0].x;
  for (let i = 0; i < rib.length - 1; i++) {
    if (y <= rib[i + 1].y) {
      const t = (y - rib[i].y) / (rib[i + 1].y - rib[i].y);
      return rib[i].x + (rib[i + 1].x - rib[i].x) * t;
    }
  }
  return rib[rib.length - 1].x;
}

/**
 * Invented relief. The painter shades and contours it; `slopeAt` below turns it into the pitch and fall line the
 * riding rules use. World coordinates stay the authority: +y is always downhill, and the relief only bends that.
 */
export function elevation(x: number, y: number): number {
  const region = activeTerrain();
  if (region) return region.elevation(x, y);
  let h = (WORLD.height - y) * 0.42;

  // The summit ridge: a swell under the skyline and a drop behind it.
  const yy = y - (crestSmooth(x) - 300);
  h += 230 * Math.exp(-(((yy - 420) / 170) ** 2));
  if (yy < 420) h -= (420 - yy) * 1.1;

  // North Bowl: a basin with a steep headwall that opens downhill toward Bowl Gate.
  const bx = (x - 1185) / 520;
  const by = (y - 1130) / 560;
  const floor = 1 - smoothstep(0.6, 1.08, Math.hypot(bx, by));
  if (floor > 0) h -= 215 * floor * (1 - 0.72 * smoothstep(-0.1, 0.8, by));

  // The spur the chairlift climbs, between the bowl and the chutes.
  const liftX = LIFT.base.x + ((LIFT.top.x - LIFT.base.x) * (LIFT.base.y - y)) / (LIFT.base.y - LIFT.top.y);
  h += 60 * Math.exp(-(((x - liftX - 60) / 240) ** 2)) * smoothstep(2500, 1800, y) * smoothstep(560, 860, y);

  // Kestrel Chutes: narrow ribs with chutes between them.
  const chutes = bell((x - 2540) / 520, (y - 960) / 520);
  if (chutes > 0.02) {
    let ribs = 0;
    for (const rib of KESTREL_RIBS) {
      const rx = ribX(rib, y);
      if (rx !== null) ribs += Math.exp(-(((x - rx) / 34) ** 2));
    }
    h += 62 * ribs + chutes * 5 * Math.sin(x / 34 + Math.sin(y / 210) * 1.6);
  }

  // Hourglass Gully: a trench that narrows and steepens at the pinch.
  if (y > 600 && y < 2380) {
    const fade = Math.min(1, (y - 600) / 160, (2380 - y) / 200);
    const floorAt = gullyFloor(y);
    const neck = 1 - (floorAt.half - 46) / 82;
    h -= (120 + 60 * neck) * fade * Math.exp(-(((x - floorAt.x) / (floorAt.half * 1.9)) ** 2));
  }

  // Spruce Glades: gentle rolls, so the stands sit on benches.
  h += bell((x - 2580) / 520, (y - 2850) / 700) * 24 * Math.sin(x / 120) * Math.cos(y / 160);

  h += 60 * fbm(x / 560, y / 560) + 20 * fbm(x / 150, y / 150) + 5 * fbm(x / 40, y / 40);

  // The valley floor.
  if (y > 4200) {
    const t = Math.min(1, (y - 4200) / 260);
    h = h * (1 - t) + (250 + 30 * fbm(x / 420, y / 420)) * t;
  }

  // Beyond the resort the flanks fall away into foothills.
  const out = Math.max(0, -x, x - WORLD.width);
  // Rolling ground rather than one long flank: a uniform fall-off shades as a straight wall along the edge.
  if (out > 0) h += (-0.06 * out + 210 * fbm(x / 520 + 9, y / 640 + 4)) * smoothstep(0, 760, out);
  return h;
}

/**
 * How much forest stands here, 0..1. Solid timber below Spruce Line with a few
 * meadows; broken stands and clearings in Spruce Glades; nothing above the line.
 */
export function forestDensity(x: number, y: number): number {
  const region = activeTerrain();
  if (region) return region.forestDensity(x, y);
  const below = y - treelineY(x);
  if (below < TREELINE_BAND.below) return 0;
  const broad = fbm(x / 420 + 3.1, y / 420 + 7.7);
  const fine = fbm(x / 150 + 11.3, y / 150 + 1.9);
  let d: number;
  if (pointInPolygon({ x, y }, ZONES['spruce-glades'].polygon)) d = smoothstep(-0.03, 0.04, fine * 1.05 + broad * 0.45 + 0.03);
  else d = smoothstep(-0.2, -0.11, broad * 0.95 + fine * 0.34);
  // The valley road and the snow beside it.
  if (y > 4640 && y < 4830) d = 0;
  return d;
}

// --- slope ------------------------------------------------------------------

/** Which way the snow falls away at a point, and how hard. */
export interface Slope {
  /** Unit vector down the fall line. Its y is always positive: world +y is downhill everywhere on the mountain. */
  fall: Vec;
  /** 0 on the flat, about 0.45 on an ordinary run, 1 on the steepest headwalls. A game number, not an angle. */
  pitch: number;
}

/** Tunable: how the painted relief becomes a rideable pitch. */
export const SLOPE = {
  /** Metres either side the relief is sampled over, so a rider feels the hill and not every ripple. */
  stencil: 44,
  /** The fall line never swings further across the hill than this share of its downhill run. */
  maxCross: 0.75,
  /** Relief gradient that counts as a pitch of 1. */
  fullGradient: 0.95,
  /** Every slope above the valley floor falls at least this much, so nowhere on the hill is a trap. */
  minGradient: 0.16,
  /** The valley floor flattens out between these heights: the run-out at Base Lodge. */
  flatFrom: 4180,
  flatTo: 4420,
  /** Grid the slope is cached on, in metres. */
  cell: 40,
} as const;

function rawSlope(x: number, y: number): { fx: number; fy: number; pitch: number } {
  const h = SLOPE.stencil;
  const gx = (elevation(x + h, y) - elevation(x - h, y)) / (2 * h);
  const gy = (elevation(x, y + h) - elevation(x, y - h)) / (2 * h);
  const down = Math.max(SLOPE.minGradient, -gy);
  const cross = Math.max(-SLOPE.maxCross * down, Math.min(SLOPE.maxCross * down, -gx));
  const mag = Math.hypot(cross, down);
  const flat = 1 - smoothstep(SLOPE.flatFrom, SLOPE.flatTo, y);
  return { fx: cross / mag, fy: down / mag, pitch: Math.min(1, mag / SLOPE.fullGradient) * flat };
}

const COLS = Math.ceil(WORLD.width / SLOPE.cell) + 1;
const ROWS = Math.ceil(WORLD.height / SLOPE.cell) + 1;
const cache = new Float32Array(COLS * ROWS * 3).fill(Number.NaN);

function corner(ix: number, iy: number): number {
  const at = (iy * COLS + ix) * 3;
  if (Number.isNaN(cache[at])) {
    const s = rawSlope(ix * SLOPE.cell, iy * SLOPE.cell);
    cache[at] = s.fx;
    cache[at + 1] = s.fy;
    cache[at + 2] = s.pitch;
  }
  return at;
}

/** The slope under a point: the same answer every time, for the same point. */
export function slopeAt(p: Vec): Slope {
  const region = activeTerrain();
  if (region) return region.slopeAt(p);
  const u = Math.max(0, Math.min(COLS - 1.001, p.x / SLOPE.cell));
  const v = Math.max(0, Math.min(ROWS - 1.001, p.y / SLOPE.cell));
  const ix = Math.floor(u);
  const iy = Math.floor(v);
  const fx = u - ix;
  const fy = v - iy;
  const a = corner(ix, iy);
  const b = corner(ix + 1, iy);
  const c = corner(ix, iy + 1);
  const d = corner(ix + 1, iy + 1);
  const mix = (k: number): number => (cache[a + k] * (1 - fx) + cache[b + k] * fx) * (1 - fy) + (cache[c + k] * (1 - fx) + cache[d + k] * fx) * fy;
  const x = mix(0);
  const y = mix(1);
  const len = Math.hypot(x, y) || 1;
  return { fall: { x: x / len, y: y / len }, pitch: mix(2) };
}

/** How exposed a spot is to the ridge wind, 0..1: the crest, the spur the chair climbs, and little else. */
export function windExposure(p: Vec): number {
  const region = activeTerrain();
  if (region) return region.windExposure(p);
  const below = p.y - crestY(p.x);
  if (below < 0 || p.y > treelineY(p.x) - 60) return 0;
  const liftX = LIFT.base.x + ((LIFT.top.x - LIFT.base.x) * (LIFT.base.y - p.y)) / (LIFT.base.y - LIFT.top.y);
  return Math.max(Math.exp(-(((below - 260) / 190) ** 2)), 0.8 * Math.exp(-(((p.x - liftX - 60) / 210) ** 2)));
}
