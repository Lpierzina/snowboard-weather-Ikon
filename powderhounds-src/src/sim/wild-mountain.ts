// The Wild Mountain: the heli-drop's own peak, in its own coordinate frame.
//
// Nothing here is the resort scaled up. The resort's authoritative ground, `terrainHeight` over its play area,
// runs about 219 to 2,348: some 2,130 units of relief over 4,800 units of fall line. This mountain is modelled
// on its own at the same riding grade over twice the fall line, so its relief is about twice the resort's and
// a rider feels the same pitch per metre and simply has twice as much of it. The test measures both and holds
// the ratio between 1.85 and 2.15.
//
// Coordinates are this mountain's: x across, +y downhill, from 0,0 at the top-left corner of its own
// rectangle. A point here is never a point on the resort. `enterRegion(WILD_TERRAIN)` points every terrain
// query at this file while a party is on it.

import { CAT_ROAD, catRoadGap, inCatYard } from './cat-road';
import type { Vec } from './geometry';
import { closestPointOnPolyline, dist, distanceToPolygonEdge, lerp, pointAlong, pointInPolygon, polygonBounds, polylineLength } from './geometry';
import type { NaturalFeature } from './natural-features';
import type { RegionDebris, RegionProp, RegionSurface, RegionTerrain, RegionWall } from './region';
import { HUCK_LIPS, WILD_DROPS, cliffMargin, cliffRelief, cliffRock, dropRelief, dropRock, huckRelief, huckRock, lethalCliffAt } from './wild-hazards';
import { SLOPE, fbm, smoothstep } from './relief';
import { stream } from './rng';

export const WILD = { width: 4400, height: 10000 } as const;
export const WILD_PLAY = { minX: 90, maxX: WILD.width - 90, minY: 640, maxY: WILD.height - 200 } as const;
export const WILD_SKIRT = { left: 2400, right: 2400, top: 1200, bottom: 1400 } as const;

/** Height lost per unit of fall line before the features shape it: the resort's own riding grade. */
const GRADE = 0.42;
/** Where the valley floor flattens into the pickup meadow. */
const VALLEY = { from: 9120, to: 9330, height: 238 } as const;

// --- places ------------------------------------------------------------------

export type LandingZoneId = 'summit-lz' | 'bowl-bench-lz' | 'east-col-lz' | 'eagle-perch-lz' | 'confluence-lz' | 'creek-meadow-lz' | 'valley-lz';

export interface LandingZone {
  id: LandingZoneId;
  name: string;
  pos: Vec;
  /** Flat, clear ground a skid sits on, and the cleared rotor circle around it. */
  pad: number;
  clear: number;
  /** 0..1: how much of the ridge wind reaches the pad. The summit takes it all; the valley almost none. */
  exposure: number;
}

/**
 * Where the helicopter may set down. Each is a bench the relief is flattened into and the forest is kept off,
 * checked by the tests: flat enough, clear of rock, wall and trunk, and inside the play area. Nothing lands in
 * the couloir, in the timber or on the spine's crest.
 */
export const LANDING_ZONES: Record<LandingZoneId, LandingZone> = {
  'summit-lz': { id: 'summit-lz', name: 'Summit Landing', pos: { x: 2200, y: 905 }, pad: 46, clear: 120, exposure: 1 },
  'bowl-bench-lz': { id: 'bowl-bench-lz', name: 'Glacier Bowl Bench', pos: { x: 1160, y: 2700 }, pad: 46, clear: 120, exposure: 0.45 },
  'east-col-lz': { id: 'east-col-lz', name: 'East Col', pos: { x: 3690, y: 1520 }, pad: 46, clear: 120, exposure: 0.8 },
  'eagle-perch-lz': { id: 'eagle-perch-lz', name: 'Eagle Perch', pos: { x: 2790, y: 3260 }, pad: 44, clear: 110, exposure: 0.7 },
  'confluence-lz': { id: 'confluence-lz', name: 'Confluence Bench', pos: { x: 2260, y: 6300 }, pad: 46, clear: 130, exposure: 0.3 },
  'creek-meadow-lz': { id: 'creek-meadow-lz', name: 'Creek Meadow', pos: { x: 2200, y: 8380 }, pad: 46, clear: 130, exposure: 0.15 },
  'valley-lz': { id: 'valley-lz', name: 'Valley Pickup', pos: { x: 2200, y: 9420 }, pad: 60, clear: 200, exposure: 0.05 },
};
export const LANDING_ZONE_IDS = Object.keys(LANDING_ZONES) as LandingZoneId[];

export type WildRouteId = 'glacier-bowl' | 'eagle-spine' | 'timber-ghost' | 'black-fang';
export const WILD_ROUTE_IDS: readonly WildRouteId[] = ['glacier-bowl', 'eagle-spine', 'timber-ghost', 'black-fang'];
export type WildDifficulty = 'advanced' | 'expert' | 'advanced-expert' | 'extreme';

export interface WildStop {
  id: string;
  name: string;
  pos: Vec;
  /** A regroup is where the Lead stops the whole group; a decision stop asks the player for a call. */
  kind: 'regroup' | 'decision';
  /** The landing zone this stop sits on or beside, if any. */
  lz: LandingZoneId | null;
}

export interface WildRoute {
  id: WildRouteId;
  name: string;
  difficulty: WildDifficulty;
  rating: string;
  summary: string;
  hazards: readonly string[];
  /** The way down, summit landing to valley pickup, through every stop. Never a teleport: one line. */
  line: readonly Vec[];
  stops: readonly WildStop[];
  /** How far either side of the line counts as on route. */
  corridor: number;
  /** Lowest guest ability the route is fit for. */
  minAbility: 'advanced' | 'expert';
}

const SUMMIT = LANDING_ZONES['summit-lz'].pos;
const VALLEY_LZ = LANDING_ZONES['valley-lz'].pos;

/** The lower mountain every route comes down: Confluence Bench, the creek meadow, the valley pickup. */
const LOWER: readonly Vec[] = [
  { x: 2260, y: 6300 },
  { x: 2310, y: 6900 },
  { x: 2240, y: 7600 },
  { x: 2200, y: 8380 },
  { x: 2210, y: 8900 },
  VALLEY_LZ,
];
const LOWER_STOPS: readonly WildStop[] = [
  { id: 'confluence', name: 'Confluence Bench', pos: { x: 2260, y: 6300 }, kind: 'regroup', lz: 'confluence-lz' },
  { id: 'creek-meadow', name: 'Creek Meadow', pos: { x: 2200, y: 8380 }, kind: 'regroup', lz: 'creek-meadow-lz' },
];

/**
 * The couloir's centre line and its half width. A wide funnel of an entrance under the summit, straight through the
 * one gap in the Fang Band, then an S: out to the right, back across to the left through the pinch, and out onto
 * the apron where it fans wide.
 */
export const FANG = {
  top: 1180,
  /** Just under the Fang Band: where the couloir is through the gap and the S begins. */
  gate: 1440,
  pinch: 1850,
  bottom: 2950,
  apron: 3900,
} as const;

/** How far the S swings either side of the fall line. */
const FANG_S = 90;

export function fangCentre(y: number): number {
  const t = Math.min(1, Math.max(0, (y - FANG.gate) / (FANG.bottom - FANG.gate)));
  return 2200 - 78 * smoothstep(FANG.top, FANG.bottom, y) + FANG_S * Math.sin(Math.PI * 2 * t);
}

export function fangHalf(y: number): number {
  // 80 either side at the entrance, 58 through the band's gap, 32 at the pinch, opening to 64 at the apron.
  if (y < FANG.gate) return 80 - 22 * smoothstep(FANG.top, FANG.gate, y);
  if (y < FANG.pinch) return 58 - 26 * smoothstep(FANG.gate, FANG.pinch, y);
  return 32 + 32 * Math.min(1, (y - FANG.pinch) / 700);
}

/** The guide's line down the couloir: the centre of the S, every 150 units. */
const FANG_LINE: Vec[] = Array.from({ length: Math.round((FANG.bottom - 1350) / 150) + 1 }, (_, i) => {
  const y = 1350 + i * 150;
  return { x: fangCentre(y), y };
});

/** The spine's crest line. */
export function spineX(y: number): number {
  const pts: readonly [number, number][] = [
    [900, 2760],
    [1300, 2800],
    [2200, 2860],
    [3200, 2950],
    [4300, 2910],
    [5300, 2700],
    [5800, 2560],
  ];
  if (y <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    if (y <= pts[i + 1][0]) return pts[i][1] + ((pts[i + 1][1] - pts[i][1]) * (y - pts[i][0])) / (pts[i + 1][0] - pts[i][0]);
  }
  return pts[pts.length - 1][1];
}

export const WILD_ROUTES: Record<WildRouteId, WildRoute> = {
  'glacier-bowl': {
    id: 'glacier-bowl',
    name: 'Glacier Bowl',
    difficulty: 'advanced',
    rating: 'Advanced',
    summary: 'A wide open bowl off the west shoulder, a long apron, then the lower forest meadows.',
    hazards: ['Wind slab on the rim', 'Flat light on the bowl floor'],
    line: [SUMMIT, { x: 1900, y: 1010 }, { x: 1540, y: 1260 }, { x: 1290, y: 1820 }, { x: 1160, y: 2700 }, { x: 1300, y: 3650 }, { x: 1620, y: 4650 }, { x: 2000, y: 5500 }, ...LOWER],
    stops: [
      { id: 'bowl-rim', name: 'Bowl Rim', pos: { x: 1540, y: 1260 }, kind: 'decision', lz: null },
      { id: 'bowl-floor', name: 'Glacier Bowl Bench', pos: { x: 1160, y: 2700 }, kind: 'regroup', lz: 'bowl-bench-lz' },
      { id: 'glacier-toe', name: 'Glacier Toe', pos: { x: 1620, y: 4650 }, kind: 'regroup', lz: null },
      ...LOWER_STOPS,
    ],
    corridor: 150,
    minAbility: 'advanced',
  },
  'eagle-spine': {
    id: 'eagle-spine',
    name: 'Eagle Spine',
    difficulty: 'expert',
    rating: 'Expert',
    summary: 'The narrow ridge east of the summit: exposed, wind-touched, a cliffed east flank the whole way.',
    hazards: ['Cliffs on the east flank', 'Wind-packed crust on the crest'],
    line: [SUMMIT, { x: 2540, y: 1000 }, { x: 2770, y: 1260 }, { x: 2860, y: 2200 }, { x: 2880, y: 3240 }, { x: 2900, y: 4300 }, { x: 2700, y: 5300 }, { x: 2420, y: 5900 }, ...LOWER],
    stops: [
      { id: 'spine-head', name: 'Spine Head', pos: { x: 2770, y: 1260 }, kind: 'decision', lz: null },
      { id: 'eagle-perch', name: 'Eagle Perch', pos: { x: 2880, y: 3240 }, kind: 'regroup', lz: 'eagle-perch-lz' },
      { id: 'spine-foot', name: 'Spine Foot', pos: { x: 2700, y: 5300 }, kind: 'regroup', lz: null },
      ...LOWER_STOPS,
    ],
    corridor: 90,
    minAbility: 'expert',
  },
  'timber-ghost': {
    id: 'timber-ghost',
    name: 'Timber Ghost Glades',
    difficulty: 'advanced-expert',
    rating: 'Advanced / Expert',
    summary: 'Across the east col and into old-growth glades: soft snow, tight trees, tree wells.',
    hazards: ['Tree wells', 'Separation in the trees'],
    line: [SUMMIT, { x: 2700, y: 960 }, { x: 3300, y: 1160 }, { x: 3690, y: 1520 }, { x: 3760, y: 2600 }, { x: 3660, y: 3700 }, { x: 3520, y: 4800 }, { x: 3300, y: 5900 }, { x: 2760, y: 6200 }, ...LOWER],
    stops: [
      { id: 'east-col', name: 'East Col', pos: { x: 3690, y: 1520 }, kind: 'regroup', lz: 'east-col-lz' },
      { id: 'ghost-gate', name: 'Ghost Gate', pos: { x: 3660, y: 3700 }, kind: 'decision', lz: null },
      { id: 'hollow', name: 'The Hollow', pos: { x: 3300, y: 5900 }, kind: 'regroup', lz: null },
      ...LOWER_STOPS,
    ],
    corridor: 120,
    minAbility: 'advanced',
  },
  'black-fang': {
    id: 'black-fang',
    name: 'Black Fang Couloir',
    difficulty: 'extreme',
    rating: 'Extreme',
    summary: 'A rock-walled couloir straight under the summit, through the only gap in the Fang Band.',
    hazards: ['Rock walls both sides', 'Sluff in the narrows', 'No landing zone until the apron'],
    line: [SUMMIT, { x: 2200, y: 1120 }, ...FANG_LINE, { x: fangCentre(FANG.bottom), y: 3100 }, { x: 2160, y: 3900 }, { x: 2120, y: 5000 }, { x: 2200, y: 5800 }, ...LOWER],
    stops: [
      { id: 'fang-entrance', name: 'Fang Entrance', pos: { x: 2200, y: 1120 }, kind: 'decision', lz: null },
      // Below the narrows, on the apron: a rider waiting here is out of the line of anything coming down.
      { id: 'fang-apron', name: 'Fang Apron', pos: { x: fangCentre(FANG.bottom), y: 3100 }, kind: 'regroup', lz: null },
      { id: 'fang-foot', name: 'Fang Foot', pos: { x: 2120, y: 5000 }, kind: 'regroup', lz: null },
      ...LOWER_STOPS,
    ],
    corridor: 70,
    minAbility: 'expert',
  },
};

/** The couloir itself, top to apron: the ground the AI Lead never takes a group into on its own. */
export function inCouloir(p: Vec): boolean {
  if (p.y < FANG.top - 20 || p.y > FANG.bottom) return false;
  return Math.abs(p.x - fangCentre(p.y)) <= fangHalf(p.y) + 14;
}

/**
 * The bottom of the couloir is ice: everything that slides down the Fang ends up scouring it. Where it begins, and
 * how far past the couloir's foot it runs out onto the apron before the powder takes over again.
 */
export const FANG_ICE = { from: 2380, runout: 150 } as const;

/** Whether a point is on the ice at the bottom of the couloir, or its tongue running out onto the apron. */
export function onCouloirIce(p: Vec): boolean {
  if (p.y < FANG_ICE.from || p.y > FANG.bottom + FANG_ICE.runout) return false;
  const half = fangHalf(Math.min(p.y, FANG.bottom)) + 14;
  // The tongue narrows to nothing as the powder of the apron closes over it.
  const tongue = p.y > FANG.bottom ? 1 - (p.y - FANG.bottom) / FANG_ICE.runout : 1;
  return Math.abs(p.x - fangCentre(p.y)) <= half * (0.5 + 0.5 * tongue);
}

/** The ice's outline, for a view to paint: down the couloir's left side to the tongue's tip, and back up its right. */
export function couloirIceOutline(step = 20): Vec[] {
  const left: Vec[] = [];
  const right: Vec[] = [];
  const end = FANG.bottom + FANG_ICE.runout;
  for (let y: number = FANG_ICE.from; y <= end; y = Math.min(end, y + step)) {
    const half = fangHalf(Math.min(y, FANG.bottom)) + 14;
    const tongue = y > FANG.bottom ? 1 - (y - FANG.bottom) / FANG_ICE.runout : 1;
    const w = half * (0.5 + 0.5 * tongue);
    left.push({ x: fangCentre(y) - w, y });
    right.push({ x: fangCentre(y) + w, y });
    if (y === end) break;
  }
  return [...left, ...right.reverse()];
}

// --- relief ------------------------------------------------------------------

function crestY(x: number): number {
  return 560 + 70 * Math.sin(x / 640) + 44 * fbm(x / 310, 5.1) + 0.00004 * (x - 2200) ** 2;
}

/** The ridge, the bowl, the spine, the couloir and the valley, before the landing benches are cut. */
function rawElevation(x: number, y: number): number {
  let h = (WILD.height - y) * GRADE;

  // The summit massif and the drop behind the skyline.
  h += 400 * Math.exp(-(((x - 2200) / 1300) ** 2) - ((y - 760) / 1250) ** 2);
  const sky = crestY(x);
  h += 120 * Math.exp(-(((y - sky - 60) / 120) ** 2));
  if (y < sky + 60) h -= (sky + 60 - y) * 1.2;

  // Glacier Bowl: a broad basin west of the summit, opening downhill onto a long apron.
  const bx = (x - 1150) / 760;
  const by = (y - 2350) / 1150;
  const floor = 1 - smoothstep(0.35, 1.15, Math.hypot(bx, by));
  if (floor > 0) h -= 200 * floor * (1 - 0.8 * smoothstep(-0.35, 0.85, by));

  // Eagle Spine: a crest with a steep west flank and a cliffed east flank.
  const reach = smoothstep(900, 1350, y) * (1 - smoothstep(4900, 5800, y));
  if (reach > 0) {
    const off = x - spineX(y);
    const width = off > 0 ? 130 : 210;
    h += 175 * reach * Math.exp(-((off / width) ** 2));
  }

  // Black Fang Couloir: a trench that deepens through the Fang Band and fans out over a long apron.
  if (y > FANG.top - 80 && y < FANG.apron + 200) {
    const cut = 380 * Math.min(smoothstep(FANG.top - 80, 2300, y), 1 - smoothstep(2300, FANG.apron + 200, y));
    const half = fangHalf(Math.min(y, FANG.bottom)) * (1 + 1.6 * smoothstep(FANG.bottom - 200, FANG.apron, y));
    h -= cut * Math.exp(-(((x - fangCentre(Math.min(y, FANG.bottom))) / (half * 1.45)) ** 2));
  }

  // Timber Ghost: rolling benches in the old growth below the east col.
  const gx = (x - 3600) / 650;
  const gy = (y - 4300) / 1500;
  const ghost = Math.max(0, 1 - gx * gx - gy * gy);
  h += ghost * 26 * Math.sin(x / 140) * Math.cos(y / 180);

  // The lower drainage: a broad creek trough the routes come together in.
  const creek = Math.exp(-(((x - 2230) / 700) ** 2)) * smoothstep(5600, 6600, y);
  h -= 70 * creek;

  h += 70 * fbm(x / 600 + 13, y / 600 + 3) + 22 * fbm(x / 160 + 2, y / 160 + 9) + 5 * fbm(x / 40 + 7, y / 40 + 1);

  // The valley floor.
  const t = smoothstep(VALLEY.from, VALLEY.to, y);
  if (t > 0) h = h * (1 - t) + (VALLEY.height + 24 * fbm(x / 420 + 4, y / 420 + 8)) * t;

  // Beyond the rectangle the flanks fall away into neighbouring ridges, which are scenery.
  const out = Math.max(0, -x, x - WILD.width);
  if (out > 0) h += (-0.12 * out + 260 * fbm(x / 520 + 19, y / 640 + 14)) * smoothstep(0, 900, out);
  return h;
}

const benchHeight = new Map<LandingZoneId, number>();

function bench(lz: LandingZone): number {
  let h = benchHeight.get(lz.id);
  if (h === undefined) {
    h = rawElevation(lz.pos.x, lz.pos.y);
    benchHeight.set(lz.id, h);
  }
  return h;
}

/** The relief with every landing bench cut level into it: a skid pad, then a ramp back to the slope. */
export function wildElevation(x: number, y: number): number {
  let h = rawElevation(x, y);
  for (const lz of LANDING_ZONE_IDS.map((id) => LANDING_ZONES[id])) {
    const d = Math.hypot(x - lz.pos.x, y - lz.pos.y);
    const outer = lz.clear + 160;
    if (d >= outer) continue;
    // Level across, with a gentle tilt down the fall line so the bench still drains and still rides.
    const level = bench(lz) - (y - lz.pos.y) * 0.18;
    const w = 1 - smoothstep(lz.pad, outer, d);
    h = h * (1 - w) + level * w;
  }
  // The lethal cliffs: a face cut down from the lip, and the ground below coming back to the slope.
  return h - cliffRelief(x, y);
}

// --- rock ----------------------------------------------------------------------

/** The Fang Band: a cliff band across the face under the summit, broken only by the couloir. */
const BAND_Y = (x: number): number => 1380 + 40 * Math.sin(x / 170);
const BAND_WEST = { from: 1780, to: 0 };
const BAND_EAST = { from: 0, to: 2640 };

function bandLine(x0: number, x1: number): Vec[] {
  const out: Vec[] = [];
  const n = Math.max(2, Math.ceil(Math.abs(x1 - x0) / 40));
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    out.push({ x, y: BAND_Y(x) });
  }
  return out;
}

function thick(line: readonly Vec[], half: number): Vec[] {
  const top = line.map((p) => ({ x: p.x, y: p.y - half }));
  const bottom = line.map((p) => ({ x: p.x, y: p.y + half })).reverse();
  return [...top, ...bottom];
}

function wallLine(side: -1 | 1, y0: number, y1: number): Vec[] {
  const out: Vec[] = [];
  for (let y = y0; y <= y1; y += 40) out.push({ x: fangCentre(y) + side * (fangHalf(y) + 16), y });
  return out;
}

function spineCliff(y0: number, y1: number): Vec[] {
  const out: Vec[] = [];
  for (let y = y0; y <= y1; y += 50) out.push({ x: spineX(y) + 170 + 20 * Math.sin(y / 260), y });
  return out;
}

const westGap = (): number => fangCentre(BAND_Y(2200)) - fangHalf(BAND_Y(2200)) - 18;
const eastGap = (): number => fangCentre(BAND_Y(2200)) + fangHalf(BAND_Y(2200)) + 18;

const BAND_LINES: readonly Vec[][] = [bandLine(BAND_WEST.from, westGap()), bandLine(eastGap(), BAND_EAST.to)];

/** Solid rock nobody stands on. */
// The band west of the couloir is the Rim Cliffs (wild-hazards.ts): rock to look at, a face to huck, never a wall.
export const WILD_ROCKS: readonly { id: string; name: string; polygon: readonly Vec[] }[] = [
  { id: 'fang-band-east', name: 'Fang Band', polygon: thick(BAND_LINES[1], 16) },
  {
    id: 'the-fang',
    name: 'The Fang',
    polygon: [
      { x: 2040, y: 1210 },
      { x: 2090, y: 1190 },
      { x: 2120, y: 1250 },
      { x: 2105, y: 1340 },
      { x: 2050, y: 1330 },
    ],
  },
  {
    id: 'spine-buttress',
    name: 'Eagle Buttress',
    polygon: [
      { x: 3160, y: 2350 },
      { x: 3260, y: 2330 },
      { x: 3300, y: 2600 },
      { x: 3190, y: 2640 },
    ],
  },
];

const WALLS: readonly RegionWall[] = [
  { line: wallLine(-1, FANG.top + 40, FANG.bottom - 80), half: () => 10 },
  { line: wallLine(1, FANG.top + 40, FANG.bottom - 80), half: () => 10 },
  { line: spineCliff(1500, 4500), half: () => 12 },
];

/** Bare rock at a point, 0..1: the band, the couloir walls, the spine's east cliffs and the steep summit faces. */
/** The mountain's own rock: bands, the Fang, the spine, outcrops and the summit block. */
function mountainRock(x: number, y: number, crags = false): number {
  const p = { x, y };
  let rock = 0;
  // The Rim Cliffs' rock shows, but stands no crags up: their shelf, face and landing are the huck's own shape.
  for (const line of crags ? BAND_LINES.slice(1) : BAND_LINES) {
    const b = polygonBounds(line);
    if (x < b.minX - 60 || x > b.maxX + 60 || Math.abs(y - BAND_Y(x)) > 80) continue;
    rock = Math.max(rock, 1 - smoothstep(10, 60, closestPointOnPolyline(p, line).distance));
  }
  if (y > FANG.top - 40 && y < FANG.bottom) {
    const off = Math.abs(x - fangCentre(y)) - fangHalf(y);
    if (off > 0) rock = Math.max(rock, (1 - smoothstep(16, 110, off)) * (1 - smoothstep(FANG.bottom - 300, FANG.bottom, y)));
  }
  if (y > 1400 && y < 4600) {
    const off = x - spineX(y) - 170;
    if (off > -10) rock = Math.max(rock, (1 - smoothstep(0, 130, off)) * 0.9);
  }
  for (const r of WILD_ROCKS) if (pointInPolygon(p, r.polygon)) rock = 1;
  // The summit block is rock above the landing.
  const sky = crestY(x);
  if (y < sky + 140) rock = Math.max(rock, 0.55 * (1 - smoothstep(sky - 20, sky + 140, y)) * (0.7 + 0.5 * fbm(x / 90, y / 90)));
  return Math.min(1, rock);
}

/** Rock showing anywhere: the mountain's own, and the faces of the cliffs and drops. */
function wildRock(x: number, y: number): number {
  return Math.max(mountainRock(x, y), cliffRock(x, y), dropRock(x, y), huckRock(x, y));
}

/** Visible height: the relief, raised where the rock stands proud, and crags on the band. */
export function wildTerrainHeight(x: number, y: number): number {
  let h = wildElevation(x, y);
  // Rough rock relief on the mountain's own rock; a cliff's or drop's face keeps the shape its relief gives it.
  const rock = mountainRock(x, y, true);
  if (rock > 0) h += rock * (14 + 18 * fbm(x / 60 + 3, y / 70 + 1));
  for (const f of featuresNear(x, y)) {
    const reach = f.width + Math.max(f.runup, f.tail);
    if (Math.abs(x - f.lip.x) > reach || Math.abs(y - f.lip.y) > reach) continue;
    const ax = x - f.lip.x;
    const ay = y - f.lip.y;
    const along = ax * f.forward.x + ay * f.forward.y;
    const side = ax * f.forward.y - ay * f.forward.x;
    const u = Math.abs(along) / (along < 0 ? f.runup : f.tail);
    const v = side / f.width;
    if (u >= 1 || Math.abs(v) >= 1) continue;
    h += f.rise * (0.5 + 0.5 * Math.cos(Math.PI * u)) * (1 - v * v) ** 2;
  }
  return h + dropRelief(x, y) + huckRelief(x, y);
}

// --- slope ---------------------------------------------------------------------

const COLS = Math.ceil(WILD.width / SLOPE.cell) + 1;
const ROWS = Math.ceil(WILD.height / SLOPE.cell) + 1;
let slopeCache: Float32Array | null = null;

function rawSlope(x: number, y: number): { fx: number; fy: number; pitch: number } {
  const h = SLOPE.stencil;
  const gx = (wildElevation(x + h, y) - wildElevation(x - h, y)) / (2 * h);
  const gy = (wildElevation(x, y + h) - wildElevation(x, y - h)) / (2 * h);
  const down = Math.max(SLOPE.minGradient, -gy);
  const cross = Math.max(-SLOPE.maxCross * down, Math.min(SLOPE.maxCross * down, -gx));
  const mag = Math.hypot(cross, down);
  const flat = 1 - smoothstep(VALLEY.from, VALLEY.to + 60, y);
  return { fx: cross / mag, fy: down / mag, pitch: Math.min(1, mag / SLOPE.fullGradient) * flat };
}

function corner(ix: number, iy: number): number {
  slopeCache ??= new Float32Array(COLS * ROWS * 3).fill(Number.NaN);
  const at = (iy * COLS + ix) * 3;
  if (Number.isNaN(slopeCache[at])) {
    const s = rawSlope(ix * SLOPE.cell, iy * SLOPE.cell);
    slopeCache[at] = s.fx;
    slopeCache[at + 1] = s.fy;
    slopeCache[at + 2] = s.pitch;
  }
  return at;
}

export function wildSlope(p: Vec): { fall: Vec; pitch: number } {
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
  const cache = slopeCache as Float32Array;
  const mix = (k: number): number => (cache[a + k] * (1 - fx) + cache[b + k] * fx) * (1 - fy) + (cache[c + k] * (1 - fx) + cache[d + k] * fx) * fy;
  const x = mix(0);
  const y = mix(1);
  const len = Math.hypot(x, y) || 1;
  return { fall: { x: x / len, y: y / len }, pitch: mix(2) };
}

// --- forest --------------------------------------------------------------------

/** The glades' own ground: old growth with room between the trunks. */
export const GHOST_GLADES: readonly Vec[] = [
  { x: 3220, y: 3150 },
  { x: 4180, y: 3000 },
  { x: 4250, y: 6250 },
  { x: 3050, y: 6300 },
  { x: 3150, y: 4500 },
];

/** Trees grow below this. Lower on the exposed west, much higher in the sheltered east where the glades are. */
export function wildTreeline(x: number): number {
  return 5150 - 2000 * smoothstep(3050, 3500, x) + 160 * Math.sin(x / 700) + 60 * fbm(x / 300, 2.2);
}

/** The cleared ground near a route line low on the mountain: a natural meadow, a slide path, a creek bank. */
function meadowClearance(p: Vec): number {
  let best = -Infinity;
  for (const id of WILD_ROUTE_IDS) {
    const r = WILD_ROUTES[id];
    // The glades are ridden through the trees, not down a cut lane: only the open lower meadows count there.
    const lower = id === 'timber-ghost' ? r.line.slice(r.line.findIndex((q) => q.y >= 5900)) : r.line;
    const half = id === 'timber-ghost' ? 110 : Math.max(110, r.corridor);
    best = Math.max(best, half - closestPointOnPolyline(p, lower).distance);
  }
  for (const id of LANDING_ZONE_IDS) {
    const lz = LANDING_ZONES[id];
    best = Math.max(best, lz.clear - dist(p, lz.pos));
  }
  return best;
}

export function wildForest(x: number, y: number): number {
  const below = y - wildTreeline(x);
  if (below < 40) return 0;
  const p = { x, y };
  const broad = fbm(x / 420 + 31, y / 420 + 17);
  const fine = fbm(x / 150 + 5, y / 150 + 23);
  let d: number;
  if (pointInPolygon(p, GHOST_GLADES)) d = 0.32 + 0.22 * smoothstep(-0.2, 0.3, fine);
  else d = smoothstep(-0.2, -0.08, broad * 0.95 + fine * 0.34) * smoothstep(40, 260, below);
  // The spine's crest stays bare where the wind strips it.
  if (y < 5600) d *= smoothstep(60, 220, Math.abs(x - spineX(y)));
  // The valley meadow.
  if (y > VALLEY.from + 60 && Math.abs(x - VALLEY_LZ.x) < 700) d *= 0.15;
  // The meadows and landing benches are open ground, and the forest thins toward their edges.
  if (d > 0) d *= smoothstep(0, 50, -meadowClearance(p));
  return d;
}

/** Open snow with nothing planted within `margin`: above the trees, or in a meadow or on a landing bench. */
function wildOpenSnow(p: Vec, margin: number): boolean {
  if (meadowClearance(p) >= margin) return true;
  if (pointInPolygon(p, GHOST_GLADES)) return false;
  return p.y < wildTreeline(p.x) - margin;
}

const FEATURE = (id: string, name: string, x: number, y: number, heading: number, width: number, rise: number, minSpeed: number, dog: boolean): NaturalFeature => ({
  id,
  name,
  lip: { x, y },
  forward: { x: Math.sin(heading), y: Math.cos(heading) },
  width,
  runup: 26,
  tail: 34,
  rise,
  minSpeed,
  dog,
  rock: false,
});

/** A few natural lips on the open faces, on or beside each route's line. */
export const WILD_FEATURES: readonly NaturalFeature[] = [
  FEATURE('bowl-apron-roll', 'Glacier apron roll', 1250, 3300, 0.1, 24, 4.2, 34, true),
  FEATURE('spine-cornice-roll', 'Spine roll', 2900, 2700, 0.05, 16, 3.6, 40, false),
  FEATURE('ghost-pillow', 'Ghost pillow', 3700, 3100, -0.05, 16, 2.6, 30, true),
  FEATURE('fang-apron-roll', 'Fang apron roll', 2165, 3500, 0, 20, 3.8, 38, true),
  FEATURE('meadow-roll', 'Creek meadow roll', 2280, 7200, 0.05, 22, 3.2, 30, true),
];

/** Trees and boulders, planted once from a fixed stream: the same mountain every visit. */
let planted: RegionProp[] | null = null;

export function wildScenery(): readonly RegionProp[] {
  if (planted) return planted;
  const rng = stream('wild-mountain', 'scenery');
  const out: RegionProp[] = [];
  const stepX = 70;
  const stepY = 56;
  for (let y = WILD_PLAY.minY + 20; y < WILD.height - 60; y += stepY) {
    for (let x = 40; x < WILD.width - 40; x += stepX) {
      const p = { x: x + rng.range(-24, 24), y: y + rng.range(-20, 20) };
      const density = wildForest(p.x, p.y);
      const roll = rng.next();
      if (density > 0 && roll < density) {
        if (wildOpenSnow(p, 18) || wildRock(p.x, p.y) > 0.2 || insideRock(p, 24) || inGuideLane(p) || nearDrop(p, 20)) continue;
        const near = p.y - wildTreeline(p.x);
        const kind: RegionProp['kind'] = near < 160 ? (rng.chance(0.5) ? 'krummholz' : 'spruce') : rng.chance(0.18) ? 'old-spruce' : 'spruce';
        out.push({ kind, variant: rng.int(0, 3), pos: p, scale: kind === 'old-spruce' ? rng.range(1.15, 1.4) : rng.range(0.85, 1.15) });
        continue;
      }
      // Boulders on the open alpine faces, never on a route's line or a landing bench.
      if (density === 0 && roll > 0.985 && p.y > crestY(p.x) + 200 && !wildOpenSnowStrict(p) && !inCouloir(p) && !insideRock(p, 30) && !nearDrop(p, 40)) {
        out.push({ kind: 'rock', variant: rng.int(0, 1), pos: p, scale: rng.range(0.7, 1.2) });
      }
    }
  }
  // The East Road is a cut through the timber: what stood in it was felled when it was made.
  planted = out.filter((q) => catRoadGap(q.pos) > CAT_ROAD.half && !inCatYard(q.pos));
  return planted;
}

/** On or close round a small drop: its shelf, lip and landing stay open snow. */
function nearDrop(p: Vec, margin: number): boolean {
  return WILD_DROPS.some((d) => dist(p, d.lip) < d.width + d.runup + margin);
}

// --- downed timber ------------------------------------------------------------------

/** The easy way off the lower mountain: kept clear of downed timber, as a guide keeps their exit. */
const EASY_EXIT = LOWER;

let debris: RegionDebris[] | null = null;

/**
 * What the old forest has dropped: fallen trunks, trunks buried under the snow, trees leaning on their neighbours,
 * piles of branches, rocks between the trees and stumps. Placed once from a fixed stream, in the thick timber off the
 * easy exit, more of it off the lines and some on the expert glades. Never across a route's own line: within a
 * lane each side of every line nothing lies, so the line itself is always ridable.
 */
export function wildDebris(): readonly RegionDebris[] {
  if (debris) return debris;
  const rng = stream('wild-mountain', 'debris');
  const trees = wildScenery().filter((p) => p.kind !== 'rock');
  const cell = 80;
  const grid = new Map<number, Vec[]>();
  const key = (x: number, y: number): number => Math.floor(y / cell) * 4096 + Math.floor(x / cell);
  for (const t of trees) {
    const k = key(t.pos.x, t.pos.y);
    const list = grid.get(k);
    if (list) list.push(t.pos);
    else grid.set(k, [t.pos]);
  }
  const trunkGap = (a: Vec, b: Vec): number => {
    let best = Infinity;
    const minX = Math.min(a.x, b.x) - cell;
    const maxX = Math.max(a.x, b.x) + cell;
    const minY = Math.min(a.y, b.y) - cell;
    const maxY = Math.max(a.y, b.y) + cell;
    for (let gy = Math.floor(minY / cell); gy <= Math.floor(maxY / cell); gy++) {
      for (let gx = Math.floor(minX / cell); gx <= Math.floor(maxX / cell); gx++) {
        for (const t of grid.get(gy * 4096 + gx) ?? []) best = Math.min(best, closestPointOnPolyline(t, [a, b]).distance);
      }
    }
    return best;
  };
  const out: RegionDebris[] = [];
  const placed: Vec[] = [];
  const LANE = 34;
  for (let y = 2400; y < VALLEY.from - 40; y += 64) {
    for (let x = 120; x < WILD.width - 120; x += 64) {
      const p = { x: x + rng.range(-26, 26), y: y + rng.range(-26, 26) };
      const forest = wildForest(p.x, p.y);
      const roll = rng.next();
      const kindRoll = rng.next();
      const angle = rng.range(0, Math.PI);
      const size = rng.next();
      if (forest < 0.3) continue;
      // Thicker timber drops more, and the glades' old growth most of all.
      const glades = pointInPolygon(p, GHOST_GLADES);
      if (roll > (glades ? 0.2 : 0.11) * forest) continue;
      let line = Infinity;
      for (const id of WILD_ROUTE_IDS) line = Math.min(line, closestPointOnPolyline(p, WILD_ROUTES[id].line).distance);
      if (line < LANE + 30) continue;
      if (closestPointOnPolyline(p, EASY_EXIT).distance < 190) continue;
      if (meadowClearance(p) > -30 || insideRock(p, 30) || nearDrop(p, 40) || wildRock(p.x, p.y) > 0.1) continue;
      if (placed.some((q) => dist(p, q) < 46)) continue;
      const kind: RegionDebris['kind'] = kindRoll < 0.42 ? 'log' : kindRoll < 0.58 ? 'buried-log' : kindRoll < 0.68 ? 'leaning' : kindRoll < 0.8 ? 'branches' : kindRoll < 0.92 ? 'rock' : 'stump';
      const round = kind === 'rock' || kind === 'stump' || kind === 'branches';
      const half = round ? 0 : kind === 'leaning' ? 24 + size * 12 : 20 + size * 22;
      const a = { x: p.x - Math.cos(angle) * half, y: p.y - Math.sin(angle) * half };
      const b = { x: p.x + Math.cos(angle) * half, y: p.y + Math.sin(angle) * half };
      const r = kind === 'rock' ? 5 + size * 4 : kind === 'stump' ? 3.2 : kind === 'branches' ? 6 + size * 3 : kind === 'buried-log' ? 2.4 : 2.8 + size * 1.2;
      // Fallen between the trunks, not through them.
      if (trunkGap(a, b) < r + 7) continue;
      let lineGap = Infinity;
      for (const id of WILD_ROUTE_IDS) lineGap = Math.min(lineGap, closestPointOnPolyline(a, WILD_ROUTES[id].line).distance, closestPointOnPolyline(b, WILD_ROUTES[id].line).distance);
      if (lineGap < LANE + r) continue;
      const height = kind === 'log' ? 2.2 + size * 1.6 : kind === 'buried-log' ? 1.1 : kind === 'leaning' ? 14 : kind === 'branches' ? 2.2 : kind === 'rock' ? 4 + size * 4 : 2.4;
      placed.push(p);
      out.push({ id: out.length, kind, a, b, r, height });
    }
  }
  debris = out.filter((q) => Math.min(catRoadGap(q.a), catRoadGap(q.b), catRoadGap({ x: (q.a.x + q.b.x) / 2, y: (q.a.y + q.b.y) / 2 })) > CAT_ROAD.timber);
  return debris;
}

/** The guide's own lane through the glades: the line they have skied for years, where no trunk stands in it. */
function inGuideLane(p: Vec): boolean {
  return closestPointOnPolyline(p, WILD_ROUTES['timber-ghost'].line).distance < 26;
}

/** Near a route line or a landing bench: where no boulder is ever placed. */
function wildOpenSnowStrict(p: Vec): boolean {
  if (meadowClearance(p) >= -30) return true;
  for (const id of WILD_ROUTE_IDS) if (closestPointOnPolyline(p, WILD_ROUTES[id].line).distance < WILD_ROUTES[id].corridor + 30) return true;
  return false;
}

function insideRock(p: Vec, margin: number): boolean {
  return WILD_ROCKS.some((r) => pointInPolygon(p, r.polygon) || distanceToPolygonEdge(p, r.polygon) < margin);
}

// --- wind and snow -------------------------------------------------------------

export function wildWindExposure(p: Vec): number {
  const below = p.y - crestY(p.x);
  if (below < 0) return 1;
  const crest = Math.exp(-(((below - 200) / 260) ** 2));
  const spine = p.y < 5200 ? 0.85 * Math.exp(-(((p.x - spineX(p.y)) / 160) ** 2)) * smoothstep(900, 1300, p.y) : 0;
  const col = 0.7 * Math.exp(-((dist(p, LANDING_ZONES['east-col-lz'].pos) / 300) ** 2));
  const rim = 0.6 * Math.exp(-((dist(p, { x: 1540, y: 1260 }) / 260) ** 2));
  const shelter = p.y > wildTreeline(p.x) ? 0.15 : 1;
  return Math.min(1, Math.max(crest, spine, col, rim) * shelter);
}

function wildSurface(p: Vec, windKmh: number): RegionSurface {
  if (p.y > VALLEY.from + 80) return 'powder';
  for (const id of LANDING_ZONE_IDS) if (dist(p, LANDING_ZONES[id].pos) < LANDING_ZONES[id].pad) return 'wind-packed';
  if (onCouloirIce(p)) return 'icy';
  if (p.y > wildTreeline(p.x) || pointInPolygon(p, GHOST_GLADES)) return 'deep';
  if (windKmh >= 30 && wildWindExposure(p) >= 0.55) return 'wind-packed';
  const bowl = Math.hypot((p.x - 1150) / 760, (p.y - 2350) / 1150) < 0.9;
  return bowl ? 'deep' : 'powder';
}

// --- powder moguls ----------------------------------------------------------------

/**
 * Fields of natural powder moguls along the routes' lines, a few at a time: a small hump of wind-drifted snow that
 * anyone can pop off with A, and throw a trick off, whether the Lead is near or not. Only on open snow, never in the
 * couloir or on its ice, and well clear of the bigger lips, the drops, the cliffs, the stops and the landing benches.
 */
export const MOGUL = {
  /** How far apart the fields are along a line, and how many moguls each one has. */
  spacing: 460,
  perField: 3,
  /** The size of one: half width, run-up, tail, rise. And the least speed it launches from. */
  width: 13,
  runup: 22,
  tail: 26,
  rise: 4,
  minSpeed: 24,
  /** Clearances. */
  apart: 46,
  fromFeature: 150,
  fromStop: 130,
  fromCliff: 220,
} as const;

function placeMoguls(): NaturalFeature[] {
  const out: NaturalFeature[] = [];
  const big = [...WILD_FEATURES, ...WILD_DROPS, ...HUCK_LIPS];
  const stops = WILD_ROUTE_IDS.flatMap((id) => WILD_ROUTES[id].stops.map((s) => s.pos));
  const pads = LANDING_ZONE_IDS.map((id) => LANDING_ZONES[id].pos);
  const fits = (p: Vec): boolean => wildOpenSnow(p, 36) && !inCouloir(p) && !onCouloirIce(p)
    && !insideRock(p, 40) && !nearDrop(p, 90) && !lethalCliffAt(p) && (cliffMargin(p)?.gap ?? Infinity) > MOGUL.fromCliff
    && big.every((f) => dist(p, f.lip) > MOGUL.fromFeature) && stops.every((s) => dist(p, s) > MOGUL.fromStop)
    && pads.every((s) => dist(p, s) > MOGUL.fromStop) && out.every((m) => dist(p, m.lip) > MOGUL.apart);
  for (const id of WILD_ROUTE_IDS) {
    const line = WILD_ROUTES[id].line;
    const rng = stream('wild-mountain', `moguls-${id}`);
    const length = polylineLength(line);
    for (let at = 320; at < length - 200; at += MOGUL.spacing) {
      for (let k = 0; k < MOGUL.perField; k++) {
        // The first on the line itself, the others to either side of it and a little further down.
        const along = at + k * rng.range(40, 70);
        const side = k === 0 ? rng.range(-10, 10) : (k % 2 ? 1 : -1) * rng.range(36, 64);
        const a = pointAlong(line, along - 12);
        const b = pointAlong(line, along + 12);
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const t = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
        const mid = pointAlong(line, along);
        const p = { x: mid.x - t.y * side, y: mid.y + t.x * side };
        if (!fits(p)) continue;
        out.push({
          id: `mogul-${id}-${out.length}`, name: 'Powder mogul', lip: p, forward: t,
          width: MOGUL.width, runup: MOGUL.runup, tail: MOGUL.tail, rise: MOGUL.rise * rng.range(0.85, 1.15),
          minSpeed: MOGUL.minSpeed, dog: true, rock: false, mogul: true,
        });
      }
    }
  }
  return out;
}

export const WILD_MOGULS: readonly NaturalFeature[] = placeMoguls();

/** The lips that shape the snow, bucketed so a height sample looks only at the ones near it. */
const FEATURE_CELL = 200;
let featureBuckets: Map<number, NaturalFeature[]> | null = null;
const NONE: readonly NaturalFeature[] = [];

function featuresNear(x: number, y: number): readonly NaturalFeature[] {
  if (!featureBuckets) {
    featureBuckets = new Map();
    for (const f of [...WILD_FEATURES, ...WILD_MOGULS]) {
      const reach = f.width + Math.max(f.runup, f.tail);
      for (let cx = Math.floor((f.lip.x - reach) / FEATURE_CELL); cx <= Math.floor((f.lip.x + reach) / FEATURE_CELL); cx++) {
        for (let cy = Math.floor((f.lip.y - reach) / FEATURE_CELL); cy <= Math.floor((f.lip.y + reach) / FEATURE_CELL); cy++) {
          const key = cy * 4096 + cx;
          const list = featureBuckets.get(key);
          if (list) list.push(f);
          else featureBuckets.set(key, [f]);
        }
      }
    }
  }
  return featureBuckets.get(Math.floor(y / FEATURE_CELL) * 4096 + Math.floor(x / FEATURE_CELL)) ?? NONE;
}

// --- the region ----------------------------------------------------------------

export const WILD_TERRAIN: RegionTerrain = {
  id: 'wild',
  name: 'The Wild Mountain',
  width: WILD.width,
  height: WILD.height,
  playBounds: WILD_PLAY,
  skirt: WILD_SKIRT,
  elevation: wildElevation,
  terrainHeight: wildTerrainHeight,
  rockAt: wildRock,
  forestDensity: wildForest,
  slopeAt: wildSlope,
  windExposure: wildWindExposure,
  treelineY: wildTreeline,
  inRock: (p) => WILD_ROCKS.some((r) => pointInPolygon(p, r.polygon)),
  rocks: WILD_ROCKS,
  walls: () => WALLS,
  scenery: wildScenery,
  openSnow: wildOpenSnow,
  routeClearance: () => -1000,
  baseSurface: wildSurface,
  features: [...WILD_FEATURES, ...WILD_DROPS, ...HUCK_LIPS, ...WILD_MOGULS],
  steepAt: inCouloir,
  debris: wildDebris,
};

// --- measuring -----------------------------------------------------------------

/** Lowest and highest ground over a rectangle, sampled on a grid. For the tests and the route board. */
export function measureRange(height: (x: number, y: number) => number, b: { minX: number; maxX: number; minY: number; maxY: number }, step = 20): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (let y = b.minY; y <= b.maxY; y += step) {
    for (let x = b.minX; x <= b.maxX; x += step) {
      const h = height(x, y);
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  return { min, max };
}

/** Vertical a route loses, summit landing to valley pickup, and its length along the line, in world units. */
export function routeProfile(id: WildRouteId): { drop: number; length: number; steepest: number } {
  const line = WILD_ROUTES[id].line;
  let steepest = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const n = Math.max(1, Math.ceil(dist(line[i], line[i + 1]) / 30));
    for (let k = 0; k < n; k++) steepest = Math.max(steepest, wildSlope(lerp(line[i], line[i + 1], k / n)).pitch);
  }
  return { drop: wildElevation(line[0].x, line[0].y) - wildElevation(line[line.length - 1].x, line[line.length - 1].y), length: polylineLength(line), steepest };
}

/** Where a point on the Wild Mountain is, in the guide's words: the nearest stop, landing zone or named rock, else
 *  above or below the timber. The resort's place names never apply here. */
export function wildWhere(p: Vec): string {
  let best: { name: string; d: number } | null = null;
  const consider = (name: string, at: Vec): void => {
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    if (d < 320 && (!best || d < best.d)) best = { name, d };
  };
  for (const id of LANDING_ZONE_IDS) consider(LANDING_ZONES[id].name, LANDING_ZONES[id].pos);
  for (const id of WILD_ROUTE_IDS) for (const s of WILD_ROUTES[id].stops) consider(s.name, s.pos);
  const found = best as { name: string; d: number } | null;
  if (found) return found.d < 90 ? `At ${found.name}` : `Near ${found.name}`;
  if (inCouloir(p)) return 'In the Black Fang Couloir';
  return p.y > wildTreeline(p.x) ? 'In the Wild Mountain timber' : 'Alpine, the Wild Mountain';
}
