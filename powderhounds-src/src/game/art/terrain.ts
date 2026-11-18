// The invented shape of Stormline Ridge: skyline, relief and forest cover.
// Everything here is for drawing only. Zones, routes and hit tests stay in
// sim/resort.ts; this module reads them and never moves them.

import type { Vec } from '../../sim/geometry';
import { pointInPolygon } from '../../sim/geometry';
import { LIFT, TREELINE_BAND, WORLD, ZONES, treelineY } from '../../sim/resort';
import { fbm, smoothstep } from './noise';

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

function gullyX(y: number): number {
  const path = ZONES.hourglass.flowPath;
  if (y <= path[0].y) return path[0].x;
  for (let i = 0; i < path.length - 1; i++) {
    if (y <= path[i + 1].y) {
      const t = (y - path[i].y) / (path[i + 1].y - path[i].y);
      return path[i].x + (path[i + 1].x - path[i].x) * t;
    }
  }
  return path[path.length - 1].x;
}

/** The gully floor: centre line and half width, pinched where the Hourglass Wall closes in. */
export function gullyFloor(y: number): { x: number; half: number } {
  const neck = Math.min(1, Math.abs(y - 1330) / 430);
  return { x: gullyX(y), half: 46 + 82 * neck ** 1.15 };
}

/** Rock ribs between the Kestrel chutes, drawn down the fall line. Art only. */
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

/** Invented relief, for shading and contour accents only. Nothing in the rules reads this. */
export function elevation(x: number, y: number): number {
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
