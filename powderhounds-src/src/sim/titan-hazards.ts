// Titan Mountain's cliffs, in its own coordinates (titan-mountain.ts), on the same three scales the Wild Mountain's
// are (wild-hazards.ts):
//
// - The big ones nobody survives: whole walls between the spines, 140 to 170 high. Every line stands off them.
// - The medium bands, 12 to 20 high, that the Lead and Tomas air: each falls onto a face so steep it is landed as it
//   comes, so unlike the Wild Mountain's Rim Cliffs none needs a trick (`trick: false`).
// - The small drops in the timber, 4 to 7: pillows and rock steps on or beside the lines.
//
// Pure data. Only types come from wild-hazards.ts, which reads these tables for the rules, so there is no cycle.

import type { Vec } from './geometry';
import type { HuckBand, LethalCliff, WildDrop } from './wild-hazards';

const line = (...pts: [number, number][]): Vec[] => pts.map(([x, y]) => ({ x, y }));

/** A lip across the slope from `x0` to `x1`, at `y(x)`: every 30 units. */
function across(x0: number, x1: number, y: (x: number) => number): Vec[] {
  const out: Vec[] = [];
  const n = Math.max(2, Math.ceil(Math.abs(x1 - x0) / 30));
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    out.push({ x, y: y(x) });
  }
  return out;
}

/** A lip down the slope at `x(y)`, from `y0` to `y1`: the mountain's flanks falling away to either side. */
function down(y0: number, y1: number, x: (y: number) => number): Vec[] {
  const out: Vec[] = [];
  const n = Math.max(2, Math.ceil(Math.abs(y1 - y0) / 40));
  for (let i = 0; i <= n; i++) {
    const y = y0 + ((y1 - y0) * i) / n;
    out.push({ x: x(y), y });
  }
  return out;
}

/** The Titan's Teeth: one band of cliff across the east face, broken only by the Keyhole. */
export const TEETH_Y = (x: number): number => 3380 + 30 * Math.sin(x / 120);
/** The Keyhole, the one way through the Teeth: between these. */
export const KEYHOLE = { west: 5085, east: 5285 } as const;

export const TITAN_CLIFFS: readonly LethalCliff[] = [
  {
    id: 'titan-ramparts', name: 'The Ramparts', where: 'under the West Face, west of the flutes',
    edge: across(330, 1050, (x) => 2640 + 26 * Math.sin(x / 140)), toward: { x: 0, y: 1 }, height: 150, depth: 70, runout: 560, taper: 0.1,
  },
  {
    id: 'titan-west-abyss', name: 'The West Abyss', where: 'the mountain’s west edge',
    edge: down(1400, 4300, (y) => 250 + 30 * Math.sin(y / 300)), toward: { x: -1, y: 0 }, height: 160, depth: 70, runout: 500, taper: 0.08,
  },
  {
    id: 'titan-headwall', name: 'Summit Headwall', where: 'below the summit, west of the spines',
    edge: line([2380, 1770], [2600, 1705], [2800, 1735], [2960, 1835]), toward: { x: 0, y: 1 }, height: 170, depth: 76, runout: 600, taper: 0.1,
  },
  {
    id: 'titan-teeth-west', name: 'Titan’s Teeth', where: 'across the east face, west of the Keyhole',
    edge: across(4380, KEYHOLE.west, TEETH_Y), toward: { x: 0, y: 1 }, height: 140, depth: 66, runout: 520, taper: 0.08,
  },
  {
    id: 'titan-teeth-east', name: 'Titan’s Teeth', where: 'across the east face, east of the Keyhole',
    edge: across(KEYHOLE.east, 5960, TEETH_Y), toward: { x: 0, y: 1 }, height: 150, depth: 66, runout: 520, taper: 0.08,
  },
  {
    id: 'titan-black-wall', name: 'The Black Wall', where: 'the mountain’s east edge',
    edge: down(1200, 4400, (y) => 6230 + 40 * Math.sin(y / 360)), toward: { x: 1, y: 0 }, height: 165, depth: 76, runout: 560, taper: 0.08,
  },
];

/**
 * The medium bands: a shelf, a face and a long, steep landing below it on the steep top third of the mountain. Each
 * lies across one of the lines, and the line crosses it where it stands full height.
 */
export const TITAN_BANDS: readonly HuckBand[] = [
  {
    id: 'titan-flute-band', name: 'The Flute Band', where: 'across the West Face Flutes',
    edge: across(1080, 1680, (x) => 2160 + 18 * Math.sin(x / 90)), toward: { x: 0, y: 1 }, height: 14, face: 7, landing: 64, runup: 70, taper: 0.14, round: 'nearer', trick: false,
  },
  {
    id: 'titan-spine-steps', name: 'Spine Steps', where: 'across the Summit Spines',
    edge: across(2900, 3520, (x) => 2260 + 20 * Math.sin(x / 110)), toward: { x: 0, y: 1 }, height: 16, face: 8, landing: 70, runup: 76, taper: 0.14, round: 'nearer', trick: false,
  },
  {
    id: 'titan-keyhole-ledge', name: 'Keyhole Ledge', where: 'just below the Keyhole',
    edge: across(5040, 5330, () => 3660), toward: { x: 0, y: 1 }, height: 12, face: 6, landing: 60, runup: 64, taper: 0.16, round: 'nearer', trick: false,
  },
  {
    id: 'titan-shelf-ledges', name: 'Shelf Ledges', where: 'below the Hanging Shelf',
    edge: across(1840, 2400, (x) => 3800 + 20 * Math.sin(x / 100)), toward: { x: 0, y: 1 }, height: 18, face: 9, landing: 76, runup: 80, taper: 0.14, round: 'nearer', trick: false,
  },
  {
    id: 'titan-big-step', name: 'The Big Step', where: 'above the tree line on the Summit Spines',
    edge: across(2760, 3360, (x) => 4540 + 25 * Math.sin(x / 130)), toward: { x: 0, y: 1 }, height: 20, face: 10, landing: 84, runup: 84, taper: 0.14, round: 'nearer', trick: false,
  },
  {
    id: 'titan-treeline-ledges', name: 'Treeline Ledges', where: 'at the foot of the West Face',
    edge: across(1620, 2060, () => 4620), toward: { x: 0, y: 1 }, height: 12, face: 6, landing: 58, runup: 64, taper: 0.16, round: 'nearer', trick: false,
  },
];

const DROP = (id: string, name: string, x: number, y: number, heading: number, width: number, drop: number, minSpeed: number): WildDrop => ({
  id, name, lip: { x, y }, forward: { x: Math.sin(heading), y: Math.cos(heading) }, width, runup: 46, tail: 30, rise: 0, minSpeed, dog: true, rock: true, drop, face: 6,
});

/** The small drops: pillows and rock steps in the timber, each on one of the lines or just beside it. */
export const TITAN_DROPS: readonly WildDrop[] = [
  DROP('titan-lodge-pillow', 'Lodge Pillow', 3523, 6800, -0.12, 22, 5, 30),
  DROP('titan-cathedral-step', 'Cathedral Step', 4412, 7300, 0.02, 22, 6, 32),
  DROP('titan-ghost-pillow', 'Ghost Pine Pillow', 2170, 7400, -0.05, 20, 4.5, 30),
  DROP('titan-spruce-step', 'Old Spruce Step', 3860, 9300, -0.12, 22, 6.5, 34),
  DROP('titan-shelf-pillow', 'Shelf Pillow', 2456, 7800, -0.05, 20, 5, 30),
  // Out of the lodge, down the Cathedral Glades: a pillow, a step, a drop and a last pillow before the flats.
  DROP('titan-nave-pillow', 'Nave Pillow', 4208, 7068, 0.12, 22, 5, 30),
  DROP('titan-choir-step', 'Choir Step', 4093, 8655, -0.12, 22, 6, 32),
  DROP('titan-organ-drop', 'Organ Pipe Drop', 4205, 10243, 0.12, 22, 6.5, 34),
  DROP('titan-vestry-pillow', 'Vestry Pillow', 4453, 12227, 0.12, 20, 4.5, 30),
  // And down the creek's east bank, well back from the brush.
  DROP('titan-bank-pillow', 'Bank Pillow', 3133, 7097, -0.11, 20, 4.5, 30),
  DROP('titan-creek-ledge', 'Creekside Ledge', 3493, 9442, -0.05, 20, 5.5, 32),
  DROP('titan-old-growth-step', 'Old Growth Step', 3806, 11798, -0.09, 22, 6, 32),
  // On the second lines from the top: the far west timber, the creek's west bank, inside the cat road's bends, and
  // the mountain's east edge.
  DROP('titan-hermit-pillow', 'Hermit Pillow', 720, 8200, -0.1, 20, 5, 30),
  DROP('titan-sentinel-step', 'Sentinel Step', 735, 9800, 0.11, 22, 6, 32),
  DROP('titan-willow-pillow', 'Willow Pillow', 2695, 9475, 0.12, 20, 4.5, 30),
  DROP('titan-beaver-step', 'Beaver Step', 2905, 12350, 0.08, 22, 5.5, 32),
  DROP('titan-transept-pillow', 'Transept Pillow', 4715, 7900, -0.025, 22, 5, 30),
  DROP('titan-apse-step', 'Apse Step', 4720, 10500, 0, 22, 6, 32),
  DROP('titan-lookout-pillow', 'Lookout Pillow', 6325, 8400, 0.0125, 20, 5, 30),
  DROP('titan-edge-step', 'East Edge Step', 6325, 10800, -0.0125, 22, 5.5, 32),
];
