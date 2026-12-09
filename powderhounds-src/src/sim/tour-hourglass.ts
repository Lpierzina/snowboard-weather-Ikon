// The Hourglass Traverse, as data: where it starts, the lines it offers, the two
// ways out of bounds, what the guide's notes describe and what can go wrong.
//
// Nothing here is a rule. TourSim plays this definition by the same rules as
// Kestrel to the Cache, on the same mountain: every point below is a place that
// already exists in sim/resort.ts, or a spot on its snow.
//
// Hourglass Gully is outside the operating area. No preset here is the safe
// one: each is a way to ride, and the conditions and the gates decide whether
// it is open to a guided group today.

import type { Vec } from './geometry';
import { dist, pointInPolygon } from './geometry';
import { NODES, ZONES, gullyFloor } from './resort';
import { TIMBERLINE, onTimberline } from './timberline';
import type { RouteSeed, TourDef, TourFeature, TourPreset } from './tour-terrain';

/**
 * On Ridge Road just east of the Bowl Shoulder control pole: near enough to look into North Bowl and along the
 * ridge to the gully, far enough back that the group is outside the Ridge Cannon's arc while control work goes on.
 */
export const HOURGLASS_START: Vec = { x: 1375, y: 585 };
const END = NODES.plaza;

const GULLY = ZONES.hourglass.polygon;
const inGully = (p: Vec): boolean => pointInPolygon(p, GULLY);

const SHOULDER: RouteSeed[] = [{ pos: HOURGLASS_START, name: 'Bowl Shoulder' }, { pos: { x: 1215, y: 562 } }];

/** The apron below the pinch, out of the bottom of the gully to the Toe. */
const APRON: RouteSeed[] = [{ pos: { x: 438, y: 1850 } }, { pos: { x: 485, y: 2040 } }, { pos: { x: 592, y: 2174 } }, { pos: NODES['hourglass-toe'], regroup: true, name: 'Hourglass Toe' }];

/** Down the cleared lane through Spruce Glades, out along the runout and down the bottom of Homeward. */
const GLADES_TO_LODGE: RouteSeed[] = [
  { pos: { x: 2620, y: 2800 } },
  { pos: { x: 2570, y: 3200 } },
  { pos: NODES['glades-exit'], regroup: true, name: 'Glades runout' },
  { pos: { x: 2150, y: 3625 } },
  { pos: NODES['homeward-low'], regroup: true, name: 'Lower Homeward' },
  { pos: { x: 1650, y: 4000 } },
  { pos: END, name: 'Base Lodge' },
];

/** From the Toe: the Tower Trail through the timber, Cache Road, the Cache Cutoff, then the glades. */
const TOE_TO_LODGE: RouteSeed[] = [
  { pos: { x: 800, y: 2338 } },
  { pos: { x: 1060, y: 2402 } },
  { pos: { x: 1360, y: 2462 } },
  { pos: NODES['tower-three'], regroup: true, name: 'Tower Three' },
  { pos: NODES.junction, name: 'Cache Road junction' },
  { pos: { x: 2300, y: 2490 } },
  { pos: NODES['cache-turn'], regroup: true, name: 'Top of the glade lane' },
  ...GLADES_TO_LODGE,
];

/**
 * The expert exit from the Toe: Hourglass Timberline to the Patrol Hut, then Base Flats to the lodge. The run's
 * own line, point for point, with a stop where it doglegs and another where it comes out of the trees.
 */
const TIMBERLINE_STOPS: Record<number, string> = { 7: 'Timberline dogleg', 13: 'Foot of Timberline' };
const TIMBERLINE_TO_LODGE: RouteSeed[] = [
  ...TIMBERLINE.line.slice(1, -1).map((pos, i): RouteSeed => (TIMBERLINE_STOPS[i + 1] ? { pos, regroup: true, name: TIMBERLINE_STOPS[i + 1] } : i === 0 ? { pos, name: 'Timberline gate' } : { pos })),
  { pos: NODES.hut, regroup: true, name: 'Patrol Hut' },
  { pos: { x: 1290, y: 4352 } },
];

/** Round the west side of North Bowl, clear of where its debris runs, to Bowl Gate and along the High Traverse. */
const BOWL_SKIRT: RouteSeed[] = [
  { pos: { x: 760, y: 1350 } },
  { pos: { x: 840, y: 1440 } },
  { pos: { x: 880, y: 1560 } },
  { pos: { x: 1010, y: 1640 } },
  { pos: { x: 1160, y: 1672 } },
  { pos: NODES['bowl-gate'], regroup: true, name: 'Bowl Gate' },
  { pos: { x: 1560, y: 1800 } },
  { pos: { x: 1900, y: 1880 } },
  { pos: { x: 2236, y: 1880 }, regroup: true, name: 'Timberline Cache' },
  { pos: { x: 2290, y: 2030 } },
  { pos: NODES['glades-gate'], regroup: true, name: 'Glades Gate' },
  { pos: { x: 2520, y: 2420 } },
];

/** Back along Ridge Road and down groomed Homeward. */
const RIDGE_HOME: RouteSeed[] = [
  { pos: { x: 1560, y: 620 } },
  { pos: NODES.summit, name: 'Summit Station' },
  { pos: { x: 1960, y: 1150 }, regroup: true, name: 'Upper Homeward' },
  { pos: { x: 2080, y: 1600 } },
  { pos: { x: 2236, y: 1880 }, regroup: true, name: 'Timberline Cache' },
  { pos: NODES.cache },
  { pos: NODES['spruce-gap'] },
  { pos: NODES.junction, regroup: true, name: 'Cache Road junction' },
  { pos: { x: 2120, y: 2900 } },
  { pos: { x: 1950, y: 3300 } },
  { pos: NODES['homeward-low'], regroup: true, name: 'Lower Homeward' },
  { pos: { x: 1650, y: 4000 } },
  { pos: END, name: 'Base Lodge' },
];

/** Each gully line comes with one hazard already marked, to show what a marker looks like. The rest are in the guide's notes. */
const PINCH_ROCK = { kind: 'rock' as const, pos: { x: 352, y: 1338 }, name: 'Pinch shoulder' };

export const HOURGLASS_PRESETS: readonly TourPreset[] = [
  {
    id: 'rope-gate',
    name: 'Rope Gate',
    blurb: 'Entry A. The west side of North Bowl to the Rope Gate, into the gully at the pinch. More stops, more ways back.',
    points: [
      ...SHOULDER,
      { pos: { x: 1060, y: 700 } },
      { pos: { x: 930, y: 880 }, regroup: true, name: 'North Bowl, west side' },
      { pos: { x: 850, y: 1080 } },
      { pos: { x: 805, y: 1240 } },
      { pos: { x: 770, y: 1338 } },
      { pos: NODES['rope-gate'], regroup: true, name: 'Rope Gate' },
      { pos: { x: 585, y: 1345 } },
      { pos: { x: 520, y: 1372 } },
      { pos: { x: 455, y: 1460 } },
      { pos: { x: 432, y: 1600 }, regroup: true, name: 'Below the pinch' },
      ...APRON,
      ...TOE_TO_LODGE,
    ],
    hazards: [PINCH_ROCK],
  },
  {
    id: 'upper-entry',
    name: 'Upper Hourglass',
    blurb: 'Entry B. Along the ridge and in at the top. The whole gully, steeper and more exposed, with one stop before the Toe.',
    points: [
      ...SHOULDER,
      { pos: { x: 1040, y: 585 } },
      { pos: { x: 840, y: 612 } },
      { pos: { x: 640, y: 640 }, regroup: true, name: 'Upper Hourglass entry' },
      { pos: { x: 480, y: 790 } },
      { pos: { x: 425, y: 960 } },
      { pos: { x: 412, y: 1160 } },
      { pos: { x: 414, y: 1330 } },
      { pos: { x: 422, y: 1520 } },
      ...APRON,
      ...TOE_TO_LODGE,
    ],
    hazards: [PINCH_ROCK],
  },
  {
    id: 'bowl-exit',
    name: 'North Bowl and the glades',
    blurb: 'Reroute. Stays in bounds: North Bowl to Bowl Gate, the High Traverse, then Spruce Glades.',
    points: [...SHOULDER, { pos: { x: 1060, y: 700 } }, { pos: { x: 930, y: 880 }, regroup: true, name: 'North Bowl, west side' }, { pos: { x: 880, y: 1100 } }, { pos: { x: 870, y: 1300 } }, ...BOWL_SKIRT.slice(2), ...GLADES_TO_LODGE],
    hazards: [],
  },
  {
    id: 'ridge-homeward',
    name: 'Homeward',
    blurb: 'Reroute. Back along Ridge Road and down groomed Homeward. No powder, and nobody leaves the resort.',
    points: [{ pos: HOURGLASS_START, name: 'Bowl Shoulder' }, ...RIDGE_HOME],
    hazards: [],
  },
];

export const HOURGLASS_FEATURES: readonly TourFeature[] = [
  {
    id: 'west-pocket',
    kind: 'cliff',
    name: 'the cliff band under the west pocket',
    note: "Upper Hourglass: the untracked pocket skier's right of the fall line ends on a cliff band. Mark the cliff.",
    pos: { x: 268, y: 1150 },
    lure: { x: 300, y: 1000 },
    outcome: 'injury',
    cause: 'left the line for the untracked west pocket and went over the cliff band below it, which was not marked',
    plan: { what: 'the cliff band under the west pocket', clue: 'cliff band' },
  },
  {
    id: 'pinch-shoulder',
    kind: 'rock',
    name: 'the rock shoulder at the pinch',
    note: "The pinch: thin cover over the rock shoulder on the skier's right, where the gully is narrowest. Mark the rock.",
    pos: { x: 347, y: 1345 },
    lure: null,
    plan: { what: 'the rock shoulder at the pinch', clue: 'rock shoulder' },
  },
  {
    id: 'apron-trap',
    kind: 'no-entry',
    name: 'the bench that dead-ends above the apron',
    note: "Lower Hourglass: the untracked bench skier's right of the apron funnels into a dead-end hollow. Mark it no entry.",
    pos: { x: 285, y: 1925 },
    lure: { x: 330, y: 1750 },
    outcome: 'lost',
    cause: 'peeled off for the untracked bench and ended up in the hollow below it, out of sight of the group. Nothing marked it as no entry',
    plan: { what: 'the dead-end bench above the apron', clue: 'untracked bench' },
  },
  {
    id: 'toe-wells',
    kind: 'no-entry',
    name: 'the tree wells below Hourglass Toe',
    note: 'Hourglass Toe: the fall line carries on below the Toe into old spruce with deep tree wells. The tour turns east. Mark it no entry.',
    pos: { x: 606, y: 2470 },
    lure: null,
    plan: { what: 'the tree wells below Hourglass Toe', clue: 'tree well' },
  },
  {
    id: 'lane-wells',
    kind: 'no-entry',
    name: 'the stands beside the glade lane',
    note: 'Spruce Glades: the untracked snow in the stands east of the lane hides deep wells under the big spruce. Mark it no entry.',
    pos: { x: 2748, y: 3032 },
    lure: { x: 2656, y: 2950 },
    outcome: 'tree-well',
    cause: 'left the lane for untracked snow in the stands and went into a well under a big spruce. Nothing marked those trees as no entry',
    plan: { what: 'the stands beside the glade lane', clue: 'stands' },
  },
];

const TOE = NODES['hourglass-toe'];

export const HOURGLASS_TOUR: TourDef = {
  id: 'hourglass',
  name: 'The Hourglass Traverse',
  start: HOURGLASS_START,
  startName: 'Bowl Shoulder',
  startShort: 'the shoulder',
  musterFacing: { x: -1, y: -0.2 },
  end: END,
  presets: HOURGLASS_PRESETS,
  starter: 'rope-gate',
  features: HOURGLASS_FEATURES,
  notesByLine: true,
  oneTrackPerLure: true,
  closedAtStart: ['north-bowl', 'kestrel-chutes'],
  sectors: ['north-bowl', 'hourglass', 'spruce-glades'],
  controlZone: 'north-bowl',
  offTour: ['kestrel-chutes'],
  backcountry: ['hourglass'],
  gates: [
    { id: 'rope-gate', name: 'Rope Gate', zone: 'hourglass', pos: { x: 622, y: 1338 }, radius: 85, needs: 'north-bowl', posted: 'ropeGate' },
    { id: 'upper-entry', name: 'upper entry', zone: 'hourglass', pos: { x: 552, y: 716 }, radius: 115, needs: null, posted: 'upperEntry' },
  ],
  turn: {
    name: 'Hourglass Toe',
    at: TOE,
    taken: (p) => p.x > TOE.x + 45 && Math.abs(p.y - 2290) < 110,
    stray: [TOE, { x: 628, y: 2380 }, { x: 606, y: 2520 }, { x: 590, y: 2700 }],
    wells: 'toe-wells',
    warn: 'has missed the turn at Hourglass Toe and is still heading down into the trees',
    line: 'Missed the turn at Hourglass Toe',
    lost: { cause: 'missed the turn at Hourglass Toe and kept going down into the trees below it', dx: [-30, -16], dy: [-8, 8] },
    well: { cause: 'missed the turn at Hourglass Toe, carried on into the old spruce below it and fell into a tree well. Nothing marked that ground as no entry', dx: [20, 34], dy: [-20, -8] },
    advice: 'The fall line carries on below the Toe into the trees, and the tour turns east. Let the whole group gather at Hourglass Toe before you call Follow Me, and nobody rides past it.',
  },
  slab: {
    zone: 'hourglass',
    // The start zone under the ridge, and the pinch it runs through: a slab up there does not need
    // anyone standing on it to come down on whoever is below.
    inStart: (p) => inGully(p) && p.y > 900 && p.y < 1500,
    leadIn: (p) => inGully(p) && p.y > 1000 && p.y < 1580,
    maxCaught: 2,
    burials: [
      { x: 418, y: 1296 },
      { x: 462, y: 1440 },
      { x: 436, y: 1575 },
    ],
    carriedDown: true,
    // Onto the flagged exit no later than the Rope Gate: it is the only other way out of the gully.
    exitFrom: 2,
    search: { centre: { x: 432, y: 1420 }, radius: 250 },
    moxieYs: [1300, 1445, 1570],
    exit: [{ pos: { x: 560, y: 1130 } }, { pos: { x: 578, y: 1262 } }, { pos: NODES['rope-gate'], regroup: true, name: 'Rope Gate' }, ...BOWL_SKIRT, ...GLADES_TO_LODGE.slice(0, -1)],
    exitZones: ['hourglass', 'north-bowl'],
    rejoinBelowY: null,
    causeOpen: 'The upper Hourglass held a wind slab that nothing had tested, and it released under the group',
    causeClosed: 'The group was led into Hourglass Gully past a closed gate, and the upper gully released under them',
    exitSay: 'I have flagged the way out: along the foot of the Hourglass Wall to the Rope Gate, then round the west side of North Bowl to Bowl Gate. Your line is on it now',
    exitLog: 'Patrol flagged the exit from Hourglass Gully along the foot of the wall to the Rope Gate, clear of the debris.',
  },
  exposures: [
    { id: 'entry-roll', name: 'the roll-over at the top of the gully', pos: { x: 490, y: 790 }, radius: 90 },
    { id: 'pinch', name: 'the pinch', pos: { x: 414, y: 1300 }, radius: 90 },
    { id: 'gate-step', name: 'the step down from the Rope Gate', pos: { x: 552, y: 1358 }, radius: 70 },
  ],
  // A third of the floor at most: at the pinch that is barely a ski length either side of the Lead's track.
  // On Timberline the cut is a few metres wider than a rider and a trunk: single file on the Lead's track.
  confine: (p) => (dist(p, NODES['hourglass-toe']) < 140 ? 16 : inGully(p) ? gullyFloor(p.y).half * 0.3 : onTimberline(p, 12) ? 7 : null),
  alternates: [
    { id: 'bowl-exit', name: 'North Bowl and the High Traverse', points: [...BOWL_SKIRT, ...GLADES_TO_LODGE] },
    { id: 'ridge-homeward', name: 'Ridge Road and Homeward', points: RIDGE_HOME },
  ],
  expertExit: { name: TIMBERLINE.name, at: TOE, atName: 'Hourglass Toe', range: 150, points: TIMBERLINE_TO_LODGE, fallback: 'Tower Trail' },
  tomasPost: 'bowl-bench',
  tomasStatus: 'At Bowl Bench with the sled',
  canCancel: true,
  pace: true,
  setPieces: true,
  roster: 'compact',
  exit: (visited) => (visited.has('glades-exit') ? 'glades-runout' : visited.has('homeward-low') ? 'homeward' : 'other'),
  booked: 'are booked on the Hourglass Traverse. Read the board, pick an entry or call it off, then meet them at Bowl Shoulder.',
  musterArrive: 'Your group is at Bowl Shoulder',
  musterCall: 'Check their beacons and their kit. Then it is yours to call: proceed, reroute, hold here for control work, or cancel the traverse.',
  tomasMuster: 'I have the sled. I can ride it as far as the Rope Gate and Hourglass Toe. Inside the gully and in the timber I am on foot.',
};
