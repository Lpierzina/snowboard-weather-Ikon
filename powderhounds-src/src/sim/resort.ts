// Stormline Ridge: the single source of truth for the resort.
//
// The operations map and the field view both draw from this module. Every
// landmark, zone, trail, lift tower, building and debris path lives here once,
// in world coordinates (1 unit = 1 metre, +y is downhill). Nothing in this file
// knows about Phaser, the DOM or the browser.

import type { Vec } from './geometry';
import { closestPointOnPolyline, distanceToPolygonEdge, lerp, pointAlong, pointInPolygon, polylineLength } from './geometry';
import { activeTerrain } from './region';

export const WORLD = { width: 3200, height: 4800 } as const;

/** Walkable bounds: the ridge crest caps the top, the valley road caps the bottom. */
export const PLAY_BOUNDS = { minX: 70, maxX: WORLD.width - 70, minY: 440, maxY: WORLD.height - 130 } as const;

export type ZoneId = 'north-bowl' | 'kestrel-chutes' | 'spruce-glades' | 'hourglass';
export type ManagedZoneId = Exclude<ZoneId, 'hourglass'>;
export const MANAGED_ZONE_IDS: readonly ManagedZoneId[] = ['north-bowl', 'kestrel-chutes', 'spruce-glades'];

export type LandmarkId =
  | 'base-lodge'
  | 'patrol-hut'
  | 'aid-station'
  | 'tower-one'
  | 'tower-two'
  | 'tower-three'
  | 'tower-four'
  | 'tower-five'
  | 'spruce-line'
  | 'timberline-cache'
  | 'north-bowl'
  | 'kestrel-chutes'
  | 'spruce-glades'
  | 'hourglass'
  | 'summit-station'
  | 'ridge-cannon'
  | 'bowl-shoulder'
  | 'kestrel-notch'
  | 'glades-gate'
  | 'bowl-gate'
  | 'bowl-bench'
  | 'bench-lz'
  | 'rope-gate'
  | 'hourglass-toe';

export type LandmarkKind = 'building' | 'tower' | 'treeline' | 'zone' | 'control-point' | 'gate' | 'pickup' | 'lz' | 'station';

export interface Landmark {
  id: LandmarkId;
  name: string;
  kind: LandmarkKind;
  pos: Vec;
  /** The five places a player should be able to navigate by without a waypoint. */
  memorable: boolean;
  blurb: string;
}

const lm = (id: LandmarkId, name: string, kind: LandmarkKind, x: number, y: number, blurb: string, memorable = false): Landmark => ({
  id,
  name,
  kind,
  pos: { x, y },
  memorable,
  blurb,
});

export const LIFT = {
  id: 'stormline-chair',
  name: 'Stormline Chair',
  base: { x: 1640, y: 4150 },
  top: { x: 1780, y: 820 },
} as const;

const towerPos = (n: number): Vec => lerp(LIFT.base, LIFT.top, n / 6);
const T1 = towerPos(1);
const T2 = towerPos(2);
const T3 = towerPos(3);
const T4 = towerPos(4);
const T5 = towerPos(5);

export const LANDMARKS: Record<LandmarkId, Landmark> = {
  'base-lodge': lm('base-lodge', 'Base Lodge', 'building', 1450, 4500, 'Timber lodge at the foot of the Stormline Chair. Warm windows, visible from half the mountain.', true),
  'patrol-hut': lm('patrol-hut', 'Patrol Hut', 'building', 960, 4330, 'Where the shift starts. The storm board and the operations map live here.'),
  'aid-station': lm('aid-station', 'Base Aid Station', 'building', 1930, 4460, 'Where every patient on this mountain ends up. Teal plus on the gable.'),
  'tower-one': lm('tower-one', 'Tower One', 'tower', T1.x, T1.y, 'First tower above the base terminal.'),
  'tower-two': lm('tower-two', 'Tower Two', 'tower', T2.x, T2.y, 'Second tower, deep in the trees.'),
  'tower-three': lm('tower-three', 'Tower Three', 'tower', T3.x, T3.y, 'The amber-banded tower where Cache Road ducks under the chair. Halfway up.', true),
  'tower-four': lm('tower-four', 'Tower Four', 'tower', T4.x, T4.y, 'First tower above treeline.'),
  'tower-five': lm('tower-five', 'Tower Five', 'tower', T5.x, T5.y, 'Last tower before the summit station.'),
  'spruce-line': lm('spruce-line', 'Spruce Line', 'treeline', 1320, 2262, 'A ruler-straight double row of old dark spruce. Everything above it is alpine.', true),
  'timberline-cache': lm('timberline-cache', 'Timberline Cache', 'building', 2360, 1940, 'Stone gear cache just above Spruce Line. The snowcat can wait here.', true),
  'north-bowl': lm('north-bowl', 'North Bowl', 'zone', 1180, 1080, 'The big wind-loaded bowl west of the chair.', true),
  'kestrel-chutes': lm('kestrel-chutes', 'Kestrel Chutes', 'zone', 2520, 960, 'Steep ribbed chutes east of the summit.'),
  'spruce-glades': lm('spruce-glades', 'Spruce Glades', 'zone', 2590, 2800, 'Low-angle tree skiing below Timberline Cache.'),
  hourglass: lm('hourglass', 'Hourglass Gully', 'zone', 400, 1010, 'Out of bounds beyond the west rope line. Permanently closed, never controlled.'),
  'summit-station': lm('summit-station', 'Summit Station', 'station', 1790, 800, 'Top of the Stormline Chair.'),
  'ridge-cannon': lm('ridge-cannon', 'Ridge Cannon', 'building', 1960, 716, 'The cannon shed. It only reaches its two preset ridge zones.'),
  'bowl-shoulder': lm('bowl-shoulder', 'Bowl Shoulder', 'control-point', 1200, 540, 'Marked control point on Ridge Road above North Bowl.'),
  'kestrel-notch': lm('kestrel-notch', 'Kestrel Notch', 'control-point', 2400, 470, 'Marked control point on Ridge Road above Kestrel Chutes.'),
  'glades-gate': lm('glades-gate', 'Glades Gate', 'control-point', 2470, 2220, 'Marked control point at the top of Spruce Glades.'),
  'bowl-gate': lm('bowl-gate', 'Bowl Gate', 'gate', 1290, 1700, 'Where North Bowl empties onto the High Traverse.'),
  'bowl-bench': lm('bowl-bench', 'Bowl Bench', 'pickup', 990, 1790, 'End of the High Traverse. The snowcat picks up here.'),
  'bench-lz': lm('bench-lz', 'Bench Landing Zone', 'lz', 960, 1935, 'Designated helicopter pickup site below Bowl Bench.'),
  'rope-gate': lm('rope-gate', 'Rope Gate', 'gate', 660, 1335, 'The notch in the rock where the west boundary rope crosses into Hourglass.'),
  'hourglass-toe': lm('hourglass-toe', 'Hourglass Toe', 'gate', 640, 2250, 'Bottom of Hourglass Gully, reached by Toe Trail.'),
};

export const MEMORABLE_LANDMARKS: readonly LandmarkId[] = ['base-lodge', 'tower-three', 'spruce-line', 'timberline-cache', 'north-bowl'];

/** The patrol drone lives on a marked pad beside the Patrol Hut. Every flight starts and ends here. */
export const DRONE_PAD = { name: 'Patrol Hut', pos: { x: 866, y: 4404 } as Vec } as const;

export const LIFT_TOWERS: readonly { id: LandmarkId; number: number; pos: Vec }[] = [
  { id: 'tower-one', number: 1, pos: T1 },
  { id: 'tower-two', number: 2, pos: T2 },
  { id: 'tower-three', number: 3, pos: T3 },
  { id: 'tower-four', number: 4, pos: T4 },
  { id: 'tower-five', number: 5, pos: T5 },
];

/** The treeline landmark. Two runs with a gap where Homeward passes through. */
export const SPRUCE_LINE: readonly (readonly Vec[])[] = [
  [
    { x: 800, y: 2190 },
    { x: 1100, y: 2245 },
    { x: 1500, y: 2275 },
    { x: 1900, y: 2262 },
    { x: 2100, y: 2238 },
  ],
  [
    { x: 2245, y: 2205 },
    { x: 2480, y: 2262 },
    { x: 2800, y: 2250 },
    { x: 3100, y: 2215 },
  ],
];

/** Treeline height at a given x: trees grow below (greater y than) this line. */
export function treelineY(x: number): number {
  const region = activeTerrain();
  if (region) return region.treelineY(x);
  const pts = [...SPRUCE_LINE[0], ...SPRUCE_LINE[1]];
  if (x <= pts[0].x) return pts[0].y - (pts[0].x - x) * 0.1;
  for (let i = 0; i < pts.length - 1; i++) {
    if (x <= pts[i + 1].x) {
      const t = (x - pts[i].x) / (pts[i + 1].x - pts[i].x);
      return pts[i].y + (pts[i + 1].y - pts[i].y) * t;
    }
  }
  return pts[pts.length - 1].y;
}

export type SlopeCategory = 'low-angle' | 'moderate' | 'steep';

export interface Zone {
  id: ZoneId;
  name: string;
  /** Managed zones can be closed and mitigated. The boundary zone is permanently closed. */
  kind: 'managed' | 'boundary';
  polygon: readonly Vec[];
  /** Label position, and where a zone mark is planted. */
  anchor: Vec;
  slope: SlopeCategory;
  aspect: string;
  /** How exposed the zone is to ridge wind, 0..1. Limits the drone. */
  exposure: number;
  /** Marked interaction point for rechecks and Patrol Charges. Always outside the polygon. */
  controlPoint: LandmarkId | null;
  /** Whether the Ridge Cannon has a preset for this zone. */
  cannonPreset: boolean;
  /** Centre line a release follows, crown first. */
  flowPath: readonly Vec[];
  /** Where a release leaves dense debris. */
  debrisPolygon: readonly Vec[];
}

export const ZONES: Record<ZoneId, Zone> = {
  'north-bowl': {
    id: 'north-bowl',
    name: 'North Bowl',
    kind: 'managed',
    polygon: [
      { x: 760, y: 820 },
      { x: 1000, y: 640 },
      { x: 1380, y: 660 },
      { x: 1620, y: 800 },
      { x: 1640, y: 1150 },
      { x: 1500, y: 1480 },
      { x: 1200, y: 1620 },
      { x: 900, y: 1600 },
      { x: 700, y: 1440 },
      { x: 690, y: 1200 },
    ],
    anchor: LANDMARKS['north-bowl'].pos,
    slope: 'steep',
    aspect: 'North-east',
    exposure: 1,
    controlPoint: 'bowl-shoulder',
    cannonPreset: true,
    flowPath: [
      { x: 1200, y: 700 },
      { x: 1225, y: 1000 },
      { x: 1185, y: 1300 },
      { x: 1160, y: 1520 },
    ],
    debrisPolygon: [
      { x: 985, y: 1265 },
      { x: 1180, y: 1215 },
      { x: 1375, y: 1250 },
      { x: 1445, y: 1440 },
      { x: 1210, y: 1585 },
      { x: 940, y: 1535 },
    ],
  },
  'kestrel-chutes': {
    id: 'kestrel-chutes',
    name: 'Kestrel Chutes',
    kind: 'managed',
    polygon: [
      { x: 2200, y: 650 },
      { x: 2700, y: 540 },
      { x: 2960, y: 800 },
      { x: 2900, y: 1300 },
      { x: 2620, y: 1480 },
      { x: 2250, y: 1350 },
      { x: 2100, y: 950 },
    ],
    anchor: LANDMARKS['kestrel-chutes'].pos,
    slope: 'steep',
    aspect: 'South-east',
    exposure: 1,
    controlPoint: 'kestrel-notch',
    cannonPreset: true,
    flowPath: [
      { x: 2500, y: 640 },
      { x: 2565, y: 950 },
      { x: 2545, y: 1250 },
      { x: 2510, y: 1400 },
    ],
    debrisPolygon: [
      { x: 2380, y: 1180 },
      { x: 2540, y: 1130 },
      { x: 2705, y: 1165 },
      { x: 2760, y: 1370 },
      { x: 2600, y: 1455 },
      { x: 2335, y: 1335 },
    ],
  },
  'spruce-glades': {
    id: 'spruce-glades',
    name: 'Spruce Glades',
    kind: 'managed',
    polygon: [
      { x: 2300, y: 2300 },
      { x: 2850, y: 2280 },
      { x: 2980, y: 3050 },
      { x: 2650, y: 3440 },
      { x: 2250, y: 3200 },
      { x: 2180, y: 2700 },
    ],
    anchor: LANDMARKS['spruce-glades'].pos,
    slope: 'low-angle',
    aspect: 'East',
    exposure: 0.5,
    controlPoint: 'glades-gate',
    cannonPreset: false,
    flowPath: [
      { x: 2520, y: 2420 },
      { x: 2620, y: 2800 },
      { x: 2570, y: 3200 },
    ],
    debrisPolygon: [
      { x: 2450, y: 2950 },
      { x: 2610, y: 2890 },
      { x: 2760, y: 2930 },
      { x: 2800, y: 3240 },
      { x: 2625, y: 3390 },
      { x: 2425, y: 3215 },
    ],
  },
  hourglass: {
    id: 'hourglass',
    name: 'Hourglass Gully',
    kind: 'boundary',
    polygon: [
      { x: 200, y: 720 },
      { x: 520, y: 660 },
      { x: 640, y: 900 },
      { x: 600, y: 1225 },
      { x: 625, y: 1440 },
      { x: 665, y: 1850 },
      { x: 610, y: 2200 },
      { x: 330, y: 2262 },
      { x: 190, y: 1900 },
      { x: 255, y: 1500 },
      { x: 235, y: 1220 },
      { x: 140, y: 960 },
    ],
    anchor: LANDMARKS.hourglass.pos,
    slope: 'steep',
    aspect: 'North',
    exposure: 0.8,
    controlPoint: null,
    cannonPreset: false,
    flowPath: [
      { x: 380, y: 760 },
      { x: 420, y: 1100 },
      { x: 410, y: 1500 },
      { x: 440, y: 1900 },
      { x: 460, y: 2150 },
    ],
    debrisPolygon: [
      { x: 300, y: 1180 },
      { x: 430, y: 1150 },
      { x: 540, y: 1200 },
      { x: 575, y: 1480 },
      { x: 640, y: 1850 },
      { x: 588, y: 2160 },
      { x: 345, y: 2218 },
      { x: 215, y: 1890 },
      { x: 272, y: 1500 },
    ],
  },
};

/** Impassable rock. The Hourglass Wall is why there are only two ways into the gully. */
export const ROCKS: readonly { id: string; name: string; polygon: readonly Vec[] }[] = [
  {
    id: 'hourglass-wall-upper',
    name: 'Hourglass Wall',
    polygon: [
      { x: 640, y: 880 },
      { x: 720, y: 900 },
      { x: 735, y: 1180 },
      { x: 690, y: 1262 },
      { x: 612, y: 1250 },
      { x: 655, y: 1040 },
    ],
  },
  {
    id: 'hourglass-wall-lower',
    name: 'Hourglass Wall',
    polygon: [
      { x: 640, y: 1405 },
      { x: 780, y: 1430 },
      { x: 800, y: 1700 },
      { x: 770, y: 2100 },
      { x: 660, y: 2135 },
      { x: 690, y: 1800 },
    ],
  },
];

/**
 * Cliff bands and rock shoulders on the banks of Hourglass Gully: the drop under the west pocket, and the
 * two shoulders that squeeze the pinch. Like the Kestrel ribs they are too narrow to block a walker, and
 * riders give them room.
 */
export const HOURGLASS_CLIFFS: readonly (readonly Vec[])[] = [
  [
    { x: 226, y: 1118 },
    { x: 266, y: 1158 },
    { x: 310, y: 1176 },
  ],
  [
    { x: 338, y: 1288 },
    { x: 347, y: 1345 },
    { x: 336, y: 1402 },
  ],
  [
    { x: 502, y: 1176 },
    { x: 493, y: 1238 },
    { x: 499, y: 1292 },
  ],
];

/** Rock ribs between the Kestrel chutes, running down the fall line. Too narrow to block a walker; riders give them room. */
export const KESTREL_RIBS: readonly (readonly Vec[])[] = [
  [
    { x: 2262, y: 700 },
    { x: 2292, y: 840 },
    { x: 2312, y: 990 },
    { x: 2300, y: 1150 },
  ],
  [
    { x: 2405, y: 930 },
    { x: 2414, y: 1090 },
    { x: 2398, y: 1235 },
  ],
  [
    { x: 2640, y: 575 },
    { x: 2662, y: 760 },
    { x: 2650, y: 930 },
  ],
  [
    { x: 2742, y: 660 },
    { x: 2764, y: 900 },
    { x: 2748, y: 1110 },
  ],
  [
    { x: 2852, y: 840 },
    { x: 2868, y: 1080 },
    { x: 2846, y: 1255 },
  ],
];

export interface Building {
  id: LandmarkId;
  /** Collision footprint, centred on the landmark position. */
  width: number;
  height: number;
}

export const BUILDINGS: readonly Building[] = [
  { id: 'base-lodge', width: 430, height: 190 },
  { id: 'patrol-hut', width: 120, height: 84 },
  { id: 'aid-station', width: 150, height: 96 },
  { id: 'timberline-cache', width: 130, height: 86 },
  { id: 'ridge-cannon', width: 70, height: 46 },
];

// ---------------------------------------------------------------------------
// Route network
// ---------------------------------------------------------------------------

export type NodeId =
  | 'hut'
  | 'plaza'
  | 'aid'
  | 'lift-base'
  | 'tower-three'
  | 'junction'
  | 'spruce-gap'
  | 'homeward-low'
  | 'cache'
  | 'summit'
  | 'bowl-shoulder'
  | 'kestrel-notch'
  | 'glades-gate'
  | 'bowl-gate'
  | 'bowl-bench'
  | 'lz'
  | 'rope-gate'
  | 'hourglass-toe'
  | 'kestrel-exit'
  | 'glades-exit'
  | 'cache-turn';

export const NODES: Record<NodeId, Vec> = {
  hut: { x: 985, y: 4418 },
  plaza: { x: 1560, y: 4285 },
  aid: { x: 1880, y: 4392 },
  'lift-base': { x: 1640, y: 4170 },
  'tower-three': { x: 1700, y: 2563 },
  junction: { x: 2050, y: 2500 },
  'spruce-gap': { x: 2172, y: 2200 },
  'homeward-low': { x: 1850, y: 3650 },
  cache: { x: 2260, y: 1995 },
  summit: { x: 1800, y: 800 },
  'bowl-shoulder': LANDMARKS['bowl-shoulder'].pos,
  'kestrel-notch': LANDMARKS['kestrel-notch'].pos,
  'glades-gate': LANDMARKS['glades-gate'].pos,
  'bowl-gate': LANDMARKS['bowl-gate'].pos,
  'bowl-bench': LANDMARKS['bowl-bench'].pos,
  lz: LANDMARKS['bench-lz'].pos,
  'rope-gate': LANDMARKS['rope-gate'].pos,
  'hourglass-toe': LANDMARKS['hourglass-toe'].pos,
  'kestrel-exit': { x: 2560, y: 1545 },
  'glades-exit': { x: 2500, y: 3482 },
  'cache-turn': { x: 2533, y: 2470 },
};

/** Human names for route nodes, for radio calls and the debrief. */
export const NODE_NAMES: Record<NodeId, string> = {
  hut: 'Patrol Hut',
  plaza: 'Base Lodge',
  aid: 'Base Aid Station',
  'lift-base': 'Stormline Chair base',
  'tower-three': 'Tower Three',
  junction: 'Cache Road junction',
  'spruce-gap': 'Spruce Line',
  'homeward-low': 'Lower Homeward',
  cache: 'Timberline Cache',
  summit: 'Summit Station',
  'bowl-shoulder': 'Bowl Shoulder',
  'kestrel-notch': 'Kestrel Notch',
  'glades-gate': 'Glades Gate',
  'bowl-gate': 'Bowl Gate',
  'bowl-bench': 'Bowl Bench',
  lz: 'Bench Landing Zone',
  'rope-gate': 'Rope Gate',
  'hourglass-toe': 'Hourglass Toe',
  'kestrel-exit': 'Kestrel runout',
  'glades-exit': 'Glades runout',
  'cache-turn': 'Cache Road turn',
};

/**
 * groomed   – corduroy. Snowcat, snowmobile, guests.
 * cat-track – packed road. Snowcat and snowmobile.
 * traverse  – narrow patrol track. Snowmobile only; the snowcat does not fit.
 * trail     – a ski line through the timber. Riders only: no vehicle fits between the trees.
 */
export type EdgeKind = 'groomed' | 'cat-track' | 'traverse' | 'trail';

/** A run that is posted for expert riders only. Unrated routes are the patrol's roads, traverses and easy trails. */
export type TrailRating = 'double-black';

export interface RouteEdge {
  id: string;
  name: string;
  kind: EdgeKind;
  a: NodeId;
  b: NodeId;
  /** Full polyline from a to b, endpoints included. */
  points: readonly Vec[];
  length: number;
  /** Set when the edge crosses a managed zone, so closures can restrict it. */
  zoneId?: ManagedZoneId;
  /** Set on a rated ski run. Nobody packs or grooms one: it rides as the snow that fell on it. */
  rating?: TrailRating;
  /**
   * Set on a run that was cut by hand and not to its kind's full width: how far the timber stands back from the
   * line at each of `points`, in metres, and in between by the distance along. Trees are left standing inside the
   * corridor the map draws; only this much is open snow.
   */
  cut?: readonly number[];
}

const HOMEWARD_MID_VIA: Vec[] = [
  { x: 2120, y: 2900 },
  { x: 1950, y: 3300 },
];
/** The piste to the chair: the way skiers have always come down the last of Homeward, under the rope to the lift maze. */
const HOMEWARD_BASE_VIA: Vec[] = [{ x: 1650, y: 4000 }];
/**
 * The Lodge arm of the Aid Station Y: the last of Homeward as a machine drives it. It crosses the lift line square
 * on just below Tower One, where the rope is still high over the snow, and comes down the west side of the line,
 * a full machine's width and more clear of the rope and of the base terminal, to the junction at the Base Lodge.
 */
const HOMEWARD_LODGE_VIA: Vec[] = [
  { x: 1745, y: 3695 },
  { x: 1520, y: 3700 },
  { x: 1482, y: 3790 },
  { x: 1450, y: 4015 },
  { x: 1450, y: 4260 },
  { x: 1505, y: 4283 },
];

/**
 * Hourglass Timberline, the double black out of the bottom of Hourglass Gully. It leaves the Toe between the Tower
 * Trail, which turns east, and the fall line straight below the Toe, which stays uncut old spruce with tree wells
 * in it. The first marker is its gate, clear of the Toe clearing and of the Tower Trail. From there it staircases
 * down through the timber west of Cache Road, doglegs west and back, crosses Cache Road above the Patrol Hut and
 * comes round the hut's east gable to the door. It never touches the gully, rock or a building.
 */
export const TIMBERLINE_GATE: Vec = { x: 712, y: 2386 };
/** Where the run comes out of the timber above the Patrol Hut. Below it the snow is shared with Cache Road. */
export const TIMBERLINE_FOOT: Vec = { x: 940, y: 4180 };
/**
 * How far the timber stands back from the line at the Toe, at each point below and at the hut. A sawyer's line and
 * not a piste: a dozen metres more than a rider and a trunk take up where it runs straight, and a little more where
 * it turns, at the gate and where it comes out.
 */
const TIMBERLINE_CUT: readonly number[] = [24, 22, 20, 22, 18, 15, 20, 24, 20, 18, 22, 15, 18, 24, 24, 24, 24, 24];
const TIMBERLINE_VIA: Vec[] = [
  TIMBERLINE_GATE,
  { x: 752, y: 2520 },
  { x: 722, y: 2640 },
  { x: 760, y: 2790 },
  { x: 748, y: 3000 },
  { x: 770, y: 3190 },
  { x: 684, y: 3330 },
  { x: 700, y: 3450 },
  { x: 752, y: 3570 },
  { x: 838, y: 3680 },
  { x: 842, y: 3900 },
  { x: 850, y: 4060 },
  TIMBERLINE_FOOT,
  { x: 1040, y: 4262 },
  { x: 1068, y: 4320 },
  { x: 1066, y: 4385 },
];

function edge(id: string, name: string, kind: EdgeKind, a: NodeId, b: NodeId, via: Vec[] = [], zoneId?: ManagedZoneId): RouteEdge {
  const points = [NODES[a], ...via, NODES[b]];
  return { id, name, kind, a, b, points, length: polylineLength(points), zoneId };
}

export const EDGES: readonly RouteEdge[] = [
  edge('cache-road-lower', 'Cache Road', 'cat-track', 'hut', 'tower-three', [
    { x: 1080, y: 3950 },
    { x: 1280, y: 3400 },
    { x: 1500, y: 2900 },
    // Round the foot of Tower Three, not at it: the road comes to the junction square across the line from the tower,
    // so the blade of a machine following it passes the tower's side on, and goes on the same way beyond.
    { x: 1580, y: 2563 },
  ]),
  edge('cache-road-upper', 'Cache Road', 'cat-track', 'tower-three', 'junction', [{ x: 1770, y: 2563 }]),
  edge('homeward-summit', 'Homeward', 'groomed', 'summit', 'cache', [
    { x: 1960, y: 1150 },
    { x: 2080, y: 1600 },
  ]),
  edge('homeward-cache', 'Homeward', 'groomed', 'cache', 'spruce-gap'),
  edge('homeward-gap', 'Homeward', 'groomed', 'spruce-gap', 'junction'),
  edge('homeward-mid', 'Homeward', 'groomed', 'junction', 'homeward-low', HOMEWARD_MID_VIA),
  edge('homeward-base', 'Homeward', 'groomed', 'homeward-low', 'plaza', HOMEWARD_LODGE_VIA),
  edge('base-flats-hut', 'Base Flats', 'cat-track', 'plaza', 'hut', [{ x: 1290, y: 4352 }]),
  edge('base-flats-aid', 'Base Flats', 'cat-track', 'plaza', 'aid', [{ x: 1730, y: 4330 }]),
  edge('base-flats-lift', 'Base Flats', 'groomed', 'plaza', 'lift-base'),
  edge('high-traverse-east', 'High Traverse', 'cat-track', 'cache', 'bowl-gate', [
    { x: 1900, y: 1880 },
    { x: 1560, y: 1800 },
  ]),
  edge('high-traverse-west', 'High Traverse', 'cat-track', 'bowl-gate', 'bowl-bench'),
  edge('ridge-road-west', 'Ridge Road', 'traverse', 'summit', 'bowl-shoulder', [{ x: 1560, y: 620 }]),
  edge('ridge-road-east', 'Ridge Road', 'traverse', 'summit', 'kestrel-notch', [{ x: 2050, y: 640 }]),
  edge(
    'bowl-traverse',
    'Bowl Traverse',
    'traverse',
    'bowl-gate',
    'rope-gate',
    [
      { x: 1150, y: 1500 },
      { x: 900, y: 1400 },
      { x: 780, y: 1345 },
    ],
    'north-bowl',
  ),
  edge('toe-trail', 'Toe Trail', 'traverse', 'bowl-bench', 'hourglass-toe', [
    { x: 905, y: 2080 },
    { x: 770, y: 2232 },
  ]),
  edge('bench-spur', 'Bench Spur', 'traverse', 'bowl-bench', 'lz'),
  edge('glades-spur', 'Glades Spur', 'traverse', 'cache', 'glades-gate'),
  edge('kestrel-runout', 'Kestrel Runout', 'traverse', 'kestrel-exit', 'cache', [{ x: 2420, y: 1780 }]),
  edge('glades-runout', 'Glades Runout', 'traverse', 'glades-exit', 'homeward-low', [{ x: 2150, y: 3625 }]),
  // The way out of the upper glades to the road: leaves the glade lane just below the gate and contours west.
  edge('cache-cutoff', 'Cache Cutoff', 'traverse', 'cache-turn', 'junction', [{ x: 2300, y: 2490 }], 'spruce-glades'),
  // Out of the bottom of Hourglass Gully: contours east through the spruce below the Spruce Line to the road at Tower Three.
  edge('tower-trail', 'Tower Trail', 'trail', 'hourglass-toe', 'tower-three', [
    { x: 800, y: 2338 },
    { x: 1060, y: 2402 },
    { x: 1360, y: 2462 },
  ]),
  // The Aid Station Y. Where Homeward comes out of the trees at Lower Homeward the groomed run forks three ways.
  // The middle is the piste, straight on down to the chair, as it always was. The right arm is `homeward-base`,
  // the machine's way to the Base Lodge. The left arm is this one: it stays east of the lift line the whole way,
  // never under the rope or the base terminal, and comes down the fall line to the receiving door.
  edge('aid-station-y', 'Aid Station Y', 'groomed', 'homeward-low', 'aid', [
    { x: 1900, y: 3850 },
    { x: 1905, y: 4100 },
  ]),
  edge('homeward-chair', 'Homeward', 'groomed', 'homeward-low', 'plaza', HOMEWARD_BASE_VIA),
  { ...edge('hourglass-timberline', 'Hourglass Timberline', 'trail', 'hourglass-toe', 'hut', TIMBERLINE_VIA), rating: 'double-black', cut: TIMBERLINE_CUT },
];

const CUT_MARKS = new Map<string, number[]>();

/** How far the timber stands back from an edge's line, `along` metres down it: its kind's width, or its own cut. */
export function clearedHalfWidth(e: RouteEdge, along: number): number {
  const cut = e.cut;
  if (!cut) return RUN_HALF_WIDTH[e.kind];
  let marks = CUT_MARKS.get(e.id);
  if (!marks) {
    marks = [0];
    for (let i = 1; i < e.points.length; i++) marks.push(marks[i - 1] + Math.hypot(e.points[i].x - e.points[i - 1].x, e.points[i].y - e.points[i - 1].y));
    CUT_MARKS.set(e.id, marks);
  }
  let i = 1;
  while (i < marks.length - 1 && marks[i] < along) i++;
  const span = marks[i] - marks[i - 1];
  const t = span > 0 ? Math.max(0, Math.min(1, (along - marks[i - 1]) / span)) : 0;
  return cut[i - 1] + (cut[i] - cut[i - 1]) * t;
}

/** How far inside one edge's cleared snow a point is: positive inside, negative in the timber beside it. */
export function edgeClearance(e: RouteEdge, p: Vec): number {
  const hit = closestPointOnPolyline(p, e.points);
  return clearedHalfWidth(e, hit.along) - hit.distance;
}

/**
 * Roads wide enough for a snowcat that it is kept off all the same. The piste to the chair and the lift's own apron
 * run under the base terminal of the Stormline Chair, where the rope is at boarding height and the machine is taller
 * than that: it takes the Lodge arm or the Aid Station Y instead. The flat approach to the receiving door from the
 * Base Lodge is for sleds, snowmobiles and people on foot: the machine comes in from above and unloads in its bay.
 */
export const NO_SNOWCAT: ReadonlySet<string> = new Set(['homeward-chair', 'base-flats-lift', 'base-flats-aid']);

/**
 * The snowcat's unloading bay on the Aid Station Y: how far down that road from the fork it is, and the clearing
 * cut round it, so a machine turned right round in the bay has nothing in reach. No timber is planted in it.
 */
export const AID_BAY = { road: 'aid-station-y', along: 424, clearing: 215 } as const;
export const AID_BAY_CENTER: Vec = pointAlong((EDGES.find((e) => e.id === AID_BAY.road) as RouteEdge).points, AID_BAY.along);

/**
 * How far either side of its centre line each kind of route is cut through the timber.
 * The painted mountain plants nothing inside it and riders never carve outside it.
 * An edge with a `cut` of its own is narrower than this: `clearedHalfWidth` is what is open on it.
 */
export const RUN_HALF_WIDTH: Record<EdgeKind, number> = { groomed: 96, 'cat-track': 56, traverse: 34, trail: 40 };
const ROUTE_PAINT_BOUNDS = EDGES.map((edge) => ({
  edge,
  minX: Math.min(...edge.points.map((p) => p.x)),
  maxX: Math.max(...edge.points.map((p) => p.x)),
  minY: Math.min(...edge.points.map((p) => p.y)),
  maxY: Math.max(...edge.points.map((p) => p.y)),
  width: edge.cut ? Math.max(...edge.cut) : RUN_HALF_WIDTH[edge.kind],
}));
/** The cut under the chairlift cable. */
export const LIFT_HALF_WIDTH = 58;
/**
 * The cleared line through Spruce Glades: in at Glades Gate, down the fall line, out to the
 * runout. Timber stays `GLADE_LANE_HALF_WIDTH` back from it, and the Spruce Line rows open
 * `GLADE_GATE_HALF_WIDTH` either side of it at the gate.
 */
export const GLADE_LANE: readonly Vec[] = [NODES['glades-gate'], ...ZONES['spruce-glades'].flowPath, NODES['glades-exit']];
export const GLADE_LANE_HALF_WIDTH = 70;
export const GLADE_GATE_HALF_WIDTH = 46;
/** The clearing around the gate itself, where a guest turned back by the rope swings round. */
export const GLADE_GATE_CLEARING = 78;
/** The clearing where the bottom of Hourglass Gully opens on to the Toe and its two trails. No timber is planted in it. */
export const TOE_CLEARING = 90;
/** Timber starts this far below Spruce Line; stunted trees and rock begin this far above it. */
export const TREELINE_BAND = { below: 46, above: 30 } as const;

export type TravelMode = 'snowmobile' | 'snowcat';

export function edgeAllows(e: RouteEdge, mode: TravelMode): boolean {
  if (e.kind === 'trail') return false;
  return mode === 'snowmobile' ? true : e.kind !== 'traverse' && !NO_SNOWCAT.has(e.id);
}

/** Nearest point on the part of the network a vehicle may use. */
export function nearestOnNetwork(p: Vec, mode: TravelMode, blockedEdges?: ReadonlySet<string>): { point: Vec; distance: number; edge: RouteEdge } | null {
  // The resort's roads are the resort's: another mountain has none.
  if (activeTerrain()) return null;
  let best: { point: Vec; distance: number; edge: RouteEdge } | null = null;
  for (const e of EDGES) {
    if (!edgeAllows(e, mode) || blockedEdges?.has(e.id)) continue;
    const hit = closestPointOnPolyline(p, e.points);
    if (!best || hit.distance < best.distance) best = { point: hit.point, distance: hit.distance, edge: e };
  }
  return best;
}

export function nearestNode(p: Vec, mode: TravelMode): NodeId {
  let best: NodeId = 'plaza';
  let bestD = Infinity;
  const reachable = new Set<NodeId>();
  for (const e of EDGES) {
    if (!edgeAllows(e, mode)) continue;
    reachable.add(e.a);
    reachable.add(e.b);
  }
  for (const id of reachable) {
    const d = Math.hypot(NODES[id].x - p.x, NODES[id].y - p.y);
    if (d < bestD) {
      bestD = d;
      best = id;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Guests
// ---------------------------------------------------------------------------

export interface Itinerary {
  id: 'homeward' | ManagedZoneId;
  /** Zone this lap drops into, if any. */
  zoneId: ManagedZoneId | null;
  /** Summit to the zone gate (or the whole lap for Homeward). */
  approach: readonly Vec[];
  /** Gate, through the zone, back to the lift base. */
  descent: readonly Vec[];
  /** Taken from the gate instead of `descent` when the zone is closed. */
  bypass: readonly Vec[];
}

/**
 * The last of every run: off Homeward, round the skier's-right side of the chair's bottom station
 * and into the back of the lift line from below. One long arc, no doubling back uphill.
 */
const RUN_OUT: Vec[] = [...HOMEWARD_BASE_VIA, { x: 1566, y: 4150 }, { x: 1574, y: 4252 }, { x: 1636, y: 4296 }];
const HOMEWARD_FROM_CACHE: Vec[] = [NODES.cache, NODES['spruce-gap'], NODES.junction, ...HOMEWARD_MID_VIA, NODES['homeward-low'], ...RUN_OUT];
const HOMEWARD_FULL: Vec[] = [NODES.summit, { x: 1960, y: 1150 }, { x: 2080, y: 1600 }, ...HOMEWARD_FROM_CACHE];

/** Along Ridge Road toward Kestrel, swinging below the cannon shed rather than through it. */
const KESTREL_APPROACH: Vec[] = [NODES.summit, { x: 1900, y: 792 }, { x: 2010, y: 760 }, { x: 2086, y: 676 }, { x: 2118, y: 628 }];

export const ITINERARIES: readonly Itinerary[] = [
  { id: 'homeward', zoneId: null, approach: HOMEWARD_FULL, descent: [], bypass: [] },
  {
    id: 'north-bowl',
    zoneId: 'north-bowl',
    approach: [NODES.summit, { x: 1720, y: 770 }, { x: 1672, y: 782 }],
    descent: [
      { x: 1672, y: 782 },
      { x: 1450, y: 900 },
      { x: 1250, y: 1150 },
      { x: 1300, y: 1450 },
      NODES['bowl-gate'],
      { x: 1560, y: 1800 },
      { x: 1900, y: 1880 },
      ...HOMEWARD_FROM_CACHE,
    ],
    bypass: [{ x: 1672, y: 782 }, NODES.summit, { x: 1960, y: 1150 }, { x: 2080, y: 1600 }, ...HOMEWARD_FROM_CACHE],
  },
  {
    id: 'kestrel-chutes',
    zoneId: 'kestrel-chutes',
    approach: KESTREL_APPROACH,
    descent: [
      { x: 2118, y: 628 },
      { x: 2400, y: 750 },
      { x: 2600, y: 1050 },
      { x: 2500, y: 1350 },
      NODES['kestrel-exit'],
      { x: 2420, y: 1780 },
      // Onto Homeward above the Timberline Cache, not through its wall.
      { x: 2236, y: 1856 },
      ...HOMEWARD_FROM_CACHE,
    ],
    // Back along Ridge Road to the summit and down Homeward: a turned-back guest stays on a marked route.
    bypass: [...[...KESTREL_APPROACH].reverse(), { x: 1960, y: 1150 }, { x: 2080, y: 1600 }, ...HOMEWARD_FROM_CACHE],
  },
  {
    id: 'spruce-glades',
    zoneId: 'spruce-glades',
    approach: [NODES.summit, { x: 1960, y: 1150 }, { x: 2080, y: 1600 }, NODES.cache, NODES['glades-gate']],
    // Through the gate and down the cleared fall line, not through the stands either side of it.
    descent: [
      ...GLADE_LANE,
      { x: 2150, y: 3625 },
      NODES['homeward-low'],
      ...RUN_OUT,
    ],
    bypass: [NODES['glades-gate'], ...HOMEWARD_FROM_CACHE],
  },
];

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export function zoneAt(p: Vec): Zone | null {
  // The resort's sectors are the resort's: no other mountain has them.
  if (activeTerrain()) return null;
  for (const id of Object.keys(ZONES) as ZoneId[]) {
    if (pointInPolygon(p, ZONES[id].polygon)) return ZONES[id];
  }
  return null;
}

export function inRock(p: Vec): boolean {
  const region = activeTerrain();
  if (region) return region.inRock(p);
  return ROCKS.some((r) => pointInPolygon(p, r.polygon));
}

export function inBuilding(p: Vec, margin = 0): boolean {
  if (activeTerrain()) return false;
  return BUILDINGS.some((b) => {
    const c = LANDMARKS[b.id].pos;
    return Math.abs(p.x - c.x) < b.width / 2 + margin && Math.abs(p.y - c.y) < b.height / 2 + margin;
  });
}

/** Whether someone on foot can stand here. */
export function walkable(p: Vec): boolean {
  const region = activeTerrain();
  if (region) {
    const b = region.playBounds;
    return p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY && !region.inRock(p);
  }
  if (p.x < PLAY_BOUNDS.minX || p.x > PLAY_BOUNDS.maxX || p.y < PLAY_BOUNDS.minY || p.y > PLAY_BOUNDS.maxY) return false;
  return !inRock(p) && !inBuilding(p);
}

/** How far inside a route corridor a point sits: positive inside, negative outside. */
export function routeClearance(p: Vec): number {
  const region = activeTerrain();
  if (region) return region.routeClearance(p);
  let best = LIFT_HALF_WIDTH - closestPointOnPolyline(p, [LIFT.base, LIFT.top]).distance;
  best = Math.max(best, AID_BAY.clearing - Math.hypot(p.x - AID_BAY_CENTER.x, p.y - AID_BAY_CENTER.y));
  // Hillshade calls this for the whole mountain. If the enclosing box is already
  // too far away to improve the answer, there is no need to scan every bend.
  for (const b of ROUTE_PAINT_BOUNDS) {
    const reach = b.width - best;
    if (reach <= 0) continue;
    const dx = Math.max(b.minX - p.x, p.x - b.maxX, 0);
    const dy = Math.max(b.minY - p.y, p.y - b.maxY, 0);
    if (dx * dx + dy * dy >= reach * reach) continue;
    best = Math.max(best, edgeClearance(b.edge, p));
  }
  return best;
}

/**
 * Whether this is open snow, with nothing planted within `margin` metres: a route
 * corridor, alpine terrain inside a zone, the gully, or the cleared lanes through
 * Spruce Glades. It mirrors the rules the scenery is planted by, so a line that
 * stays on open snow never runs through a tree or a rock.
 */
export function openSnow(p: Vec, margin = 0): boolean {
  const region = activeTerrain();
  if (region) return region.openSnow(p, margin);
  if (routeClearance(p) >= margin) return true;
  // The glade lane is narrowest where it passes through the Spruce Line rows at the gate.
  if (Math.hypot(p.x - GLADE_LANE[0].x, p.y - GLADE_LANE[0].y) <= GLADE_GATE_CLEARING - margin) return true;
  if (Math.hypot(p.x - LANDMARKS['hourglass-toe'].pos.x, p.y - LANDMARKS['hourglass-toe'].pos.y) <= TOE_CLEARING - margin) return true;
  const atRows = Math.abs(p.y - treelineY(p.x)) < TREELINE_BAND.below + 20;
  if (closestPointOnPolyline(p, GLADE_LANE).distance <= (atRows ? GLADE_GATE_HALF_WIDTH : GLADE_LANE_HALF_WIDTH) - margin) return true;
  const zone = zoneAt(p);
  if (!zone) return false;
  if (distanceToPolygonEdge(p, zone.polygon) < margin) return false;
  if (zone.id === 'hourglass') return true;
  if (p.y < treelineY(p.x) - TREELINE_BAND.above - margin) return true;
  if (zone.id !== 'spruce-glades') return false;
  return pointInPolygon(p, zone.debrisPolygon) && distanceToPolygonEdge(p, zone.debrisPolygon) >= margin;
}

/** Centre of a zone's fall line at a given height, clamped to its ends. */
export function flowLineX(zoneId: ZoneId, y: number): number {
  const path = ZONES[zoneId].flowPath;
  if (y <= path[0].y) return path[0].x;
  for (let i = 0; i < path.length - 1; i++) {
    if (y <= path[i + 1].y) return path[i].x + ((path[i + 1].x - path[i].x) * (y - path[i].y)) / (path[i + 1].y - path[i].y);
  }
  return path[path.length - 1].x;
}

/** Where the floor of Hourglass Gully pinches tightest, under the Hourglass Wall. */
export const HOURGLASS_PINCH_Y = 1330;

/** The gully floor: centre line and half width, pinched where the Hourglass Wall closes in. */
export function gullyFloor(y: number): { x: number; half: number } {
  const neck = Math.min(1, Math.abs(y - HOURGLASS_PINCH_Y) / 430);
  return { x: flowLineX('hourglass', y), half: 46 + 82 * neck ** 1.15 };
}

export function controlPointOf(zoneId: ManagedZoneId): Landmark {
  return LANDMARKS[ZONES[zoneId].controlPoint as LandmarkId];
}
