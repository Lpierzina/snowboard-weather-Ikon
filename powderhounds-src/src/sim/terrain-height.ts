// The height of Stormline Ridge at every world coordinate: `terrainHeight(x, y)`.
//
// `elevation` in relief.ts is the relief the riding rules read, and it stays the authority for slope
// and fall line. This module stands the same mountain up: it takes that relief and sculpts the
// features a top-down painting could only shade. The Hourglass Wall becomes a wall, the Kestrel ribs
// become fins of rock, North Bowl gets a rim, and the skyline gets its peaks. It reads the zones,
// rocks and routes in resort.ts and never moves them: nothing here changes where anyone can go.

import type { Vec } from './geometry';
import { closestPointOnPolyline, distanceToPolygonEdge, pointInPolygon, polygonBounds } from './geometry';
import { crestY, elevation, fbm, smoothstep } from './relief';
import { HOURGLASS_CLIFFS, KESTREL_RIBS, ROCKS, WORLD, gullyFloor } from './resort';

/** Tunable: how tall each sculpted feature stands over the riding relief, in metres. */
export const SCULPT = {
  /** The Hourglass Wall: how high the rock stands, how far in from its edge it reaches full height, and how broken its top is. */
  wall: { height: 140, shoulder: 52, crag: 95 },
  /**
   * The West Horn spur that closes the far side of the gully, beyond the playable edge: a fin of rock
   * that rises from `from` to `to`, holds, and falls away again by `back`.
   */
  buttress: { height: 235, from: 70, to: -170, hold: -330, back: -980, top: 560, bottom: 2380, fade: 420, wander: 85 },
  /** Cliff bands on the gully banks. */
  cliff: { height: 58, width: 20 },
  /** How much deeper the gully floor is cut. */
  gully: 46,
  /** Rock fins between the Kestrel chutes, and how much the snow between them is cut down. */
  rib: { height: 62, width: 38, chute: 34 },
  /** North Bowl: the relief already holds a basin here; this deepens its floor a little and lifts its rim. */
  bowl: { depth: 26, rim: 22 },
  /** The summit ridge: a sharper crest, and the named peaks along it. */
  crest: { height: 70, width: 95 },
} as const;

const WALLS = ROCKS.map((rock) => ({ polygon: rock.polygon, bounds: polygonBounds(rock.polygon) }));

const boundsOf = (lines: readonly (readonly Vec[])[], pad: number): { minX: number; maxX: number; minY: number; maxY: number } => {
  const b = polygonBounds(lines.flat());
  return { minX: b.minX - pad, maxX: b.maxX + pad, minY: b.minY - pad, maxY: b.maxY + pad };
};
const RIB_BOUNDS = boundsOf(KESTREL_RIBS, 110);
const CLIFF_BOUNDS = boundsOf(HOURGLASS_CLIFFS, 80);

/** Peaks on the skyline, west to east: West Horn, Stormline Peak above the summit station, and the Kestrel crags. */
const PEAKS: readonly { x: number; rise: number; half: number }[] = [
  { x: -1900, rise: 210, half: 420 },
  { x: -660, rise: 340, half: 360 },
  { x: 150, rise: 210, half: 240 },
  { x: 1010, rise: 150, half: 230 },
  { x: 1790, rise: 290, half: 310 },
  { x: 2560, rise: 190, half: 120 },
  { x: 2740, rise: 230, half: 120 },
  { x: 2930, rise: 180, half: 130 },
  { x: 3420, rise: 150, half: 260 },
  { x: 4500, rise: 260, half: 420 },
];

/** How far inside the Hourglass Wall a point is, 0 outside to 1 at its full height. */
function wallAt(x: number, y: number): number {
  let best = 0;
  for (const wall of WALLS) {
    const b = wall.bounds;
    if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) continue;
    const p = { x, y };
    if (!pointInPolygon(p, wall.polygon)) continue;
    best = Math.max(best, smoothstep(0, SCULPT.wall.shoulder, distanceToPolygonEdge(p, wall.polygon)));
  }
  return best;
}

/** The spur west of Hourglass Gully, 0..1: it rises outside the playable edge and fades out at each end. */
function buttressAt(x: number, y: number): number {
  const b = SCULPT.buttress;
  if (x > b.from || x < b.back || y < b.top - b.fade || y > b.bottom + b.fade) return 0;
  const along = Math.min(smoothstep(b.top - b.fade, b.top, y), 1 - smoothstep(b.bottom, b.bottom + b.fade, y));
  // Its foot wanders, away from the gully only, so the rock does not meet the snow along a ruled line.
  const foot = x + b.wander * (fbm(y / 230, 3.1) + 0.5) + b.wander * 0.35 * (fbm(y / 61, 9.4) + 0.5);
  const across = Math.min(smoothstep(b.from, b.to, foot), 1 - smoothstep(b.hold, b.back, x));
  return across * along;
}

function ribAt(x: number, y: number): number {
  if (x < RIB_BOUNDS.minX || x > RIB_BOUNDS.maxX || y < RIB_BOUNDS.minY || y > RIB_BOUNDS.maxY) return 0;
  let best = 0;
  const p = { x, y };
  for (const rib of KESTREL_RIBS) {
    const d = closestPointOnPolyline(p, rib).distance;
    best = Math.max(best, Math.exp(-((d / SCULPT.rib.width) ** 2)));
  }
  return best;
}

function cliffAt(x: number, y: number): number {
  if (x < CLIFF_BOUNDS.minX || x > CLIFF_BOUNDS.maxX || y < CLIFF_BOUNDS.minY || y > CLIFF_BOUNDS.maxY) return 0;
  let best = 0;
  const p = { x, y };
  for (const band of HOURGLASS_CLIFFS) {
    const d = closestPointOnPolyline(p, band).distance;
    best = Math.max(best, Math.exp(-((d / SCULPT.cliff.width) ** 2)));
  }
  return best;
}

/**
 * How much bare rock shows at a point, 0..1, from the features that are rock by definition: the Hourglass
 * Wall, its buttress, the cliff bands and the Kestrel ribs. Steep ground elsewhere is turned to rock by
 * the renderer from the slope itself.
 */
export function rockAt(x: number, y: number): number {
  return Math.max(wallAt(x, y), buttressAt(x, y) * 0.9, ribAt(x, y), cliffAt(x, y));
}

/**
 * Height of the mountain at a world coordinate, in metres above the valley datum. The same answer every
 * time for the same point. World coordinates stay the authority: this adds a third number to them.
 */
export function terrainHeight(x: number, y: number): number {
  let h = elevation(x, y);

  // The summit ridge: the skyline the painter drew as a line becomes a crest with peaks on it.
  const skyline = crestY(x);
  const below = y - skyline;
  if (below > -420 && below < 520) {
    let peaks = 0;
    for (const peak of PEAKS) {
      const u = (x - peak.x) / peak.half;
      if (u > -2.4 && u < 2.4) peaks += peak.rise * Math.exp(-u * u);
    }
    // A peak is broader at its foot than the crest it stands on, and its outline is broken.
    const ridge = Math.exp(-(((below - 70) / SCULPT.crest.width) ** 2));
    const massif = Math.exp(-(((below - 60) / (SCULPT.crest.width * 1.5)) ** 2));
    h += ridge * SCULPT.crest.height * (0.55 + 0.9 * (fbm(x / 210, 7.7) + 0.5)) + massif * peaks * (0.86 + 0.5 * fbm(x / 70, y / 70));
  }

  // North Bowl: a deeper basin under a rim that runs round the headwall and both shoulders, open downhill.
  const bx = (x - 1185) / 520;
  const by = (y - 1130) / 560;
  const r = Math.hypot(bx, by);
  if (r < 1.6) {
    const floor = 1 - smoothstep(0.6, 1.08, r);
    const open = smoothstep(-0.1, 0.8, by);
    h -= SCULPT.bowl.depth * floor * (1 - 0.72 * open);
    h += SCULPT.bowl.rim * Math.exp(-(((r - 1.13) / 0.15) ** 2)) * (1 - smoothstep(0.15, 0.8, by));
  }

  // Kestrel Chutes: fins of rock with the snow between them cut down into chutes.
  const rib = ribAt(x, y);
  if (x > 2080 && x < 3020 && y > 480 && y < 1560) {
    const face = Math.exp(-(((x - 2550) / 430) ** 2) - ((y - 960) / 430) ** 2);
    h -= SCULPT.rib.chute * face * (1 - rib);
  }
  // A fin is not a wall: its crest rises and breaks along its length.
  if (rib > 0) h += SCULPT.rib.height * rib * (0.75 + 1.1 * fbm(x / 60, y / 52) + 0.5 * fbm(x / 19, y / 23));

  // Hourglass Gully: the floor cut deeper, cliff bands on its banks, the Hourglass Wall on its resort
  // side and the West Horn buttress beyond the playable edge on the other.
  if (x < 900 && y > 600 && y < 2380) {
    const fade = Math.min(1, (y - 600) / 160, (2380 - y) / 200);
    const at = gullyFloor(y);
    h -= SCULPT.gully * fade * Math.exp(-(((x - at.x) / (at.half * 1.3)) ** 2));
  }
  const cliff = cliffAt(x, y);
  if (cliff > 0) h += SCULPT.cliff.height * cliff;
  const wall = wallAt(x, y);
  if (wall > 0) h += wall * (SCULPT.wall.height + SCULPT.wall.crag * fbm(x / 58, y / 84));
  const buttress = buttressAt(x, y);
  if (buttress > 0) h += buttress * (SCULPT.buttress.height + 150 * fbm(x / 150, y / 170) + 50 * fbm(x / 41, y / 47));

  return h;
}

/** The world rectangle the height model is asked about most: the resort itself. */
export const HEIGHT_BOUNDS = { minX: 0, maxX: WORLD.width, minY: 0, maxY: WORLD.height } as const;
