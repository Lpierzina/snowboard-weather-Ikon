// The height of Stormline Ridge at every world coordinate: `terrainHeight(x, y)`.
//
// `elevation` in relief.ts is the relief the riding rules read, and it stays the authority for slope
// and fall line. This module stands the same mountain up: it takes that relief and sculpts the
// features a top-down painting could only shade. Hourglass gets rock buttresses, Kestrel gets
// irregular ribs, North Bowl a headwall and outlet, and the skyline alpine summits. It reads the zones,
// rocks and routes in resort.ts and never moves them: nothing here changes where anyone can go.

import type { Vec } from './geometry';
import { closestPointOnPolyline, distanceToPolygonEdge, pointInPolygon, polygonBounds } from './geometry';
import { featureRelief, featureRock } from './natural-features';
import { crestY, elevation, fbm, smoothstep } from './relief';
import { HOURGLASS_CLIFFS, KESTREL_RIBS, ROCKS, WORLD, gullyFloor, routeClearance } from './resort';
import { activeTerrain } from './region';
import { snowFeatureHeight } from './snow-features';

/** Tunable: how tall each sculpted feature stands over the riding relief, in metres. */
export const SCULPT = {
  /** The Hourglass Wall: how high the rock stands, how far in from its edge it reaches full height, and how broken its top is. */
  wall: { height: 144, shoulder: 52, crag: 73, apron: 114 },
  /**
   * The West Horn spur that closes the far side of the gully, beyond the playable edge: a mass of rock
   * that rises from `from` to `to`, holds, and falls away again by `back`.
   */
  buttress: { height: 250, from: 92, to: -185, hold: -450, back: -1200, top: 530, bottom: 2280, fade: 460, wander: 115 },
  /** Cliff bands on the gully banks. */
  cliff: { height: 54, width: 30 },
  /** How much deeper the gully floor is cut. */
  gully: 53,
  /** Snow channels and stone ribs, tapering into the lower apron. */
  rib: { height: 76, width: 54, chute: 36 },
  /** North Bowl: the relief already holds a basin here; sculpt a deeper, asymmetric headwall and outlet. */
  bowl: { depth: 52, rim: 47 },
  /** The summit ridge: a sharper crest, and the named peaks along it. */
  crest: { height: 57, width: 126 },
} as const;

const WALLS = ROCKS.map((rock) => ({ polygon: rock.polygon, bounds: polygonBounds(rock.polygon) }));

const boundsOf = (lines: readonly (readonly Vec[])[], pad: number): { minX: number; maxX: number; minY: number; maxY: number } => {
  const b = polygonBounds(lines.flat());
  return { minX: b.minX - pad, maxX: b.maxX + pad, minY: b.minY - pad, maxY: b.maxY + pad };
};
const RIB_BOUNDS = boundsOf(KESTREL_RIBS, 180);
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

/** An irregular stone skirt under the tall wall, quiet near the gate and the lower traverse. */
function wallApron(x: number, y: number): number {
  const reach = SCULPT.wall.apron;
  if (x < 490 || x > 920 || y < 800 || y > 2200) return 0;
  const p = { x, y };
  let best = 0;
  for (const { polygon, bounds: b } of WALLS) {
    if (x < b.minX - reach || x > b.maxX + reach || y < b.minY - reach || y > b.maxY + reach) continue;
    const d = pointInPolygon(p, polygon) ? 0 : distanceToPolygonEdge(p, polygon);
    best = Math.max(best, 1 - smoothstep(0, reach, d));
  }
  if (best <= 0) return 0;
  const g = gullyFloor(y);
  const flank = smoothstep(g.x + g.half * 1.4, g.x + g.half * 2.4, x);
  const gate = Math.max(smoothstep(1270, 1150, y), smoothstep(1510, 1750, y));
  const clear = smoothstep(12, 81, -routeClearance(p));
  return best * flank * gate * clear;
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

function ribAt(x: number, y: number, shoulders = false): number {
  if (x < RIB_BOUNDS.minX || x > RIB_BOUNDS.maxX || y < RIB_BOUNDS.minY || y > RIB_BOUNDS.maxY) return 0;
  let best = 0;
  const p = { x, y };
  for (let i = 0; i < KESTREL_RIBS.length; i++) {
    const rib = KESTREL_RIBS[i];
    const { point, distance, along } = closestPointOnPolyline(p, rib);
    const side = smoothstep(-30, 30, x - point.x);
    const shoulder = SCULPT.rib.width * ((0.75 + (i % 3) * 0.13) * (1 - side) + (1.14 - (i % 3) * 0.15) * side);
    const flare = 1 + 0.30 * Math.sin(along / 145 + i * 1.43) + 0.12 * Math.cos(along / 69 - i);
    // Broad lower strata lean east; a sharp crest remains only where the relief already has one.
    const width = shoulder * flare * (shoulders ? 1.40 + 0.52 * side : 1);
    best = Math.max(best, Math.exp(-((distance / width) ** 2)));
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

/** An alpine spur outside the east edge of the resort. Fans out into the skirt above treeline. */
function eastSpur(x: number, y: number): number {
  if (x < WORLD.width || x > 4700 || y < 570 || y > 2220) return 0;
  const across = smoothstep(WORLD.width, 3510, x) * (1 - smoothstep(4020, 4700, x));
  const foot = (1 - smoothstep(1370, 2210, y - (x - 3550) * 0.26)) * (1 - smoothstep(1910, 2220, y));
  const top = smoothstep(570, 945, y);
  return across * foot * top;
}

/**
 * How much bare rock shows at a point, 0..1, from the features that are rock by definition: the Hourglass
 * Wall, its buttress, the cliff bands and the Kestrel ribs. Steep ground elsewhere is turned to rock by
 * the renderer from the slope itself.
 */
export function rockAt(x: number, y: number): number {
  const region = activeTerrain();
  if (region) return region.rockAt(x, y);
  const apron = wallApron(x, y);
  return Math.max(wallAt(x, y), apron * 0.54, buttressAt(x, y) * 0.88, ribAt(x, y), cliffAt(x, y), eastSpur(x, y) * 0.63, featureRock(x, y));
}

/**
 * Height of the mountain at a world coordinate, in metres above the valley datum. The same answer every
 * time for the same point. World coordinates stay the authority: this adds a third number to them.
 */
export function terrainHeight(x: number, y: number): number {
  const region = activeTerrain();
  if (region) return region.terrainHeight(x, y);
  let h = elevation(x, y) + snowFeatureHeight(x, y) + featureRelief(x, y);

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
    const taper = 1 - smoothstep(910, 1120, y);
    const ridge = Math.exp(-(((below - 58) / SCULPT.crest.width) ** 2));
    const shoulder = 170 + 72 * smoothstep(30, 240, below);
    const massif = Math.exp(-(((below - 37) / shoulder) ** 2));
    h += taper * (ridge * SCULPT.crest.height * (0.82 + 0.55 * fbm(x / 240, 7.7)) + massif * peaks * (0.86 + 0.25 * fbm(x / 153, y / 146)));
  }

  // North Bowl: a deeper basin under a rim that runs round the headwall and both shoulders, open downhill.
  const by = (y - 1130) / 560;
  if (Math.abs(by) < 1.55 && x > 390 && x < 2030) {
    const axis = 1185 + by * 78 + 48 * by * by;
    const width = (x < axis ? 566 : 510) * (1 - smoothstep(0.18, 1.08, by) * 0.27);
    const bx = (x - axis) / width;
    const rimWarp = 1 + 0.075 * Math.sin(bx * 3.2 + by * 2.1);
    const r = Math.hypot(bx, by * rimWarp);
    const trough = 1 - smoothstep(0.27, 1.07, r);
    const open = smoothstep(0.16, 1.02, by);
    const outlet = 58 * smoothstep(1150, 1450, y) * (1 - smoothstep(1745, 1940, y))
      * Math.exp(-(((x - axis) / 325) ** 2));
    h -= Math.max(SCULPT.bowl.depth * trough * (1 - open), outlet);
    const lip = Math.exp(-(((r - 1.03) / 0.26) ** 2));
    const westNotch = Math.max(smoothstep(1190, 1030, y), smoothstep(620, 900, x));
    h += SCULPT.bowl.rim * lip * (1 - smoothstep(-0.04, 0.95, by)) * (0.89 + 0.22 * bx) * westNotch;
  }

  // Kestrel Chutes: tilted ribs of rock with the snow cut down into channels between them.
  const rib = ribAt(x, y);
  if (x > 2080 && x < 3020 && y > 480 && y < 1560) {
    const face = Math.exp(-(((x - 2550) / 430) ** 2) - ((y - 960) / 430) ** 2);
    h -= SCULPT.rib.chute * face * (1 - rib);
  }
  // Redistribute some of the original narrow ridge into its shoulder, then fracture the face.
  if (rib > 0) {
    const taper = 1 - smoothstep(1190, 1440, y + 39 * Math.sin(x / 89));
    const slabs = 0.91 + 0.46 * fbm(x / 140, y / 116) + 0.31 * fbm(x / 82 + y / 145, y / 53);
    const foot = ribAt(x, y, true);
    const placement = smoothstep(0.11, 0.73, rib);
    h += SCULPT.rib.height * (0.66 * rib + 0.34 * foot) * taper * slabs;
    h += taper * (38 * foot - 18 * rib * rib + (foot - rib) * placement * (24 + 42 * fbm(x / 92, y / 123)));
  }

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
  if (wall > 0) {
    const passage = 1 - 0.27 * smoothstep(1405, 1440, y) * (1 - smoothstep(1485, 1595, y));
    h += wall * (SCULPT.wall.height + SCULPT.wall.crag * fbm(x / 81 + y / 200, y / 116)) * passage;
  }
  const apron = wallApron(x, y);
  if (apron > 0) {
    const shelves = 0.79 + 0.28 * Math.sin(y / 78 - x / 43) + 0.32 * fbm(x / 66, y / 97);
    h += 92 * apron * shelves;
  }
  const buttress = buttressAt(x, y);
  if (buttress > 0) {
    const ribs = 90 * Math.sin((x + y * 0.21) / 142 + 0.5 * Math.sin(y / 148));
    h += buttress * (SCULPT.buttress.height + ribs + 124 * fbm(x / 190, y / 225) + 35 * fbm(x / 67, y / 89));
  }

  const spur = eastSpur(x, y);
  if (spur > 0) {
    const ribs = 0.65 + 0.32 * Math.sin((x - y * 0.41) / 87 + fbm(x / 216, y / 311));
    h += spur * (63 + 154 * ribs + 90 * fbm(x / 220, y / 130));
  }
  // The valley and shoulders fall away into the mist, hiding the rectangular end of the grid.
  const outer = Math.max(smoothstep(-1850, -2800, x), smoothstep(WORLD.width + 1800, WORLD.width + 2800, x));
  if (outer > 0) h -= outer * (155 + 160 * (0.5 + fbm(x / 390, y / 430)));

  return h;
}

/** The world rectangle the height model is asked about most: the resort itself. */
export const HEIGHT_BOUNDS = { minX: 0, maxX: WORLD.width, minY: 0, maxY: WORLD.height } as const;
