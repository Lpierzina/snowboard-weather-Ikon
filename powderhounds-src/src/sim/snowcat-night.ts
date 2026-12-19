// THE SNOWCAT NIGHT. A slide off the East Col has buried the lift crew who were closing the top station for the
// storm. Nothing can fly and no sled will climb what is falling, so the Lead takes the snowcat, with Tomas and Moxie
// in the back, from the valley road at the foot of the Wild Mountain up the old East Road in the dark. On the snow
// Moxie takes point exactly as she does from the helicopter; whoever is dug out goes into the warm of the machine.
// The storm, the wind and the cold only get worse for fifteen minutes. Then, or once everyone is aboard, nothing can
// move on the mountain: they sit the night out in the snowcat, and in the early morning drive it down the other
// side, over the summit ridge and down the Glacier Bowl.
//
// What makes the machine its own to drive is here, on top of the tracked-vehicle rules in snowcat-drive.ts:
//
// - the blade. Down, it grooms the road behind the machine and cuts through the drifts the wind has laid across it,
//   and the machine is slower for the load. Up, the machine is quick, and wallows to a crawl in the first drift.
// - the hill. Pointed down a steep pitch the machine's weight takes it: it gathers pace past what its drive gives,
//   steers less the faster it slides, and on the steepest ground locked belts only slide. The blade, dropped, is
//   the anchor that holds it.
// - the sidehill. Across a steep slope the belts lose their grip and the machine slips sideways down it while it
//   moves; the blade, dropped, digs in and holds most of that.
// - the windfalls. The storm brings trees down across the way: one across the East Road with the blowdown either
//   side of it, which Tomas has to get out and cut with the chainsaw. In the morning the night's wind has stripped
//   the crest down to a band of rock across the ridge track: no saw cuts that, so it is driven round its open end,
//   on the sidehill over the Black Fang couloir. Lower down, in the timber, two small cliff bands cross the fall
//   line: a rider would air them, the machine has to slow right down and go round through the trees, and round the
//   second one a pine is down across the gap, so Tomas is out with the saw again. Cut through, a trunk lies in
//   rounds on the way, and the blade shoves them off it.
//
// Nothing here can hurt anyone. The machine cannot roll, cannot go over an edge and is never stuck for good.

import { CAT_ROAD, CAT_ROAD_LINE, catRoadGap } from './cat-road';
import { CAT_HULL } from './snowcat-ground';
import { clamp, closestPointOnPolyline, dist, pointAlong, pointInPolygon, polylineLength } from './geometry';
import type { Vec } from './geometry';
import type { SlideSite, Storm } from './point-rescue';
import { stream } from './rng';
import { SNOWCAT_DRIVE, stepSnowcatDrive } from './snowcat-drive';
import type { SnowcatDriveEvent, SnowcatDriveInput, SnowcatMotion, SnowcatWorld } from './snowcat-drive';
import { LANDING_ZONES, WILD_ROUTES, WILD_TERRAIN } from './wild-mountain';
import { cliffMargin, huckMargin } from './wild-hazards';
import { wayAround } from './obstacles';
import { inCouloir } from './wild-mountain';

export const CAT_NIGHT = {
  /** The storm's clock, from the foot of the mountain: when it runs out nothing moves until morning. */
  seconds: 900,
  /** The hour they leave the valley road, and the hour they start down in the morning. */
  hour: 18.75,
  dawn: 6.6,
  hoursPerSecond: 1 / 1200,
  /** Who was at the top station. Their signals are the four the rescue rules know, in the same order. */
  crew: ['Anders', 'Bram', 'Sunniva', 'Odile'] as readonly string[],
  /** Where the slide stopped, low and high under the East Col: a play of the seed takes one, the next the other. */
  toes: [{ x: 4000, up: 200 }, { x: 4000, up: 400 }] as readonly { x: number; up: number }[],
  /** How near the parking place counts as there, and how slow the machine has to be. */
  park: { reach: 60, short: 150 },
  blade: {
    /** The share of its pace the machine keeps with the blade on the snow. */
    pace: 0.74,
    /** How far from the middle of the road the blade still grooms it. */
    reach: 80,
    /** Corduroy is remembered a point every so far, and no more points than this. */
    every: 36,
    most: 700,
  },
  drift: {
    /** The first is this far up the road; then one every so far, each so long, and none in the last stretch. */
    first: 1500,
    every: [430, 700] as readonly [number, number],
    long: [70, 120] as readonly [number, number],
    clearOfTop: 260,
    /** Through one with the blade down, and wallowing in one with it up, in world units a second. */
    cut: 46,
    wallow: 13,
    /** How hard a drift takes the pace off a machine that drives into it. */
    grab: 240,
  },
  hill: {
    /** Pointed downhill steeper than this, the weight starts to take it. */
    from: 0.3,
    /** World units a second, each second, for each unit of grade past that. */
    pull: 150,
    /** As fast as it can ever slide, and the pace past which it is running away and steers less. */
    top: 150,
    runaway: 112,
    steer: 0.5,
    /** Steeper than this, locked belts slide: the brake alone will not bring it under `slide` plus `slidePer` a unit of grade. */
    hold: 0.56,
    slide: 26,
    slidePer: 70,
    /** With the blade dropped it is held to this, and brought down to it this fast. */
    anchor: 44,
    bite: 130,
  },
  turbo: {
    /** Seconds the turbo is in for, pulling away from a stand and on driving into a drift. */
    seconds: 2,
    /** The share over its pace it gives while it is in, easing off over the last `fade` seconds, and how hard it picks up. */
    gain: 0.3,
    drift: 0.7,
    fade: 0.5,
    kick: 60,
    /** Pulling away: slower than `still` with the throttle let up to `idle` arms it, and `open` on the throttle fires it. */
    still: 4,
    idle: 0.2,
    open: 0.5,
  },
  windfall: {
    /** How far up the East Road the blowdown lies, as a share of it, and the point on the ridge the morning's rock band is across. */
    up: [0.42, 0.5] as readonly [number, number],
    ridge: { x: 2177, y: 913 },
    /** The trunk's radius, and where the saw goes in, across the way from its middle: two rounds come out between. */
    r: 10,
    cuts: [-108, 0, 108] as readonly number[],
    /**
     * The pine across the gap round a cliff band is cut a little nearer its middle: the band's lip begins just past
     * the gap, and he stands clear of its cornice at the mark nearest it. The gap between is still wide enough to drive.
     */
    laneCuts: [-84, 0, 84] as readonly number[],
    /**
     * The ridge's rock band ends this far off the middle of the track toward the couloir, and runs up onto the crest
     * the other way. It is `rocks` thick either side of its line: boulders, not a trunk.
     */
    open: 62,
    rocks: 30,
    far: 700,
    /** The East Road's blowdown runs into the timber either side as far as the lamps reach, and further. */
    wide: 900,
    /** No drift this near it on the road. */
    clear: 260,
    /** Stopped this near the trunk the machine can send Tomas out; this near a mark he can cut it, this near the door get in. */
    reach: 150,
    mark: 30,
    door: 44,
    /** He never goes further than this from the machine, and he stands this far off the trunk to cut. */
    leash: 260,
    stand: 14,
    /** Seconds the saw takes through the trunk. */
    cut: 2.6,
    /**
     * The cliff bands in the timber on the way down: this far short of the foot of the way, each `ledge` thick either
     * side of its line, its open end one of `lips` off the middle of the way (whichever leaves the clearest gap through
     * the trees off it), running `wall` the other way into the trees.
     * Round its end through the trees the machine goes no faster than `tight` of its top pace.
     */
    cliffs: [2950, 1750] as readonly number[],
    ledge: 18,
    lips: [64, 44, 90, 120] as readonly number[],
    wall: 520,
    tight: 0.42,
    /** The rounds of a cut trunk: how thick, and how hard the blade shoves one aside as it carries it. */
    round: 9,
    shove: 0.75,
  },
  /** Moving off in the morning the night's snow slides off the machine, down to `to` of it, at `rate` a second. */
  shake: { to: 0.3, rate: 0.5, moving: 6 },
  /** The snow the blade throws: in a drift twice as much, with the turbo in three times. */
  spray: { drift: 2, turbo: 3, moving: 3 },
  sidehill: {
    /** Across a slope steeper than this, the belts let go downhill while the machine moves: so fast for each unit past it. */
    from: 0.42,
    pull: 170,
    /** The share of the slip that is left with the blade dug in. */
    blade: 0.3,
  },
  /** Soft snow off the road, on the groomed road, and on the open snow above the trees. */
  depth: { timber: 0.45, road: 0.08, alpine: 0.2 },
  /** The machine as the rules take it: a circle about its middle. */
  hull: 44,
  /** The air outside at the foot of the mountain and at the end of the storm, in Celsius, wind and all. */
  cold: { from: -14, to: -36 },
  /** How light it is outside by the end of the morning scene in the back: grey at the windows. */
  wakeLight: 0.4,
  /** Seconds each scene runs when it is not skipped. */
  scenes: { depart: 9, aboard: 9, arrive: 6, hunker: 13, wake: 10, dawn: 13, home: 9 },
  /** Squirrels in the timber under the slide: in the way while anyone is under the snow. */
  squirrels: 10,
  /**
   * Squirrels in the timber along the way up at night and the way down in the morning: so many, and the machine this
   * near and coming at them sends one up its tree; once it has gone by this far they come down again.
   */
  critters: { population: 26, reach: 260, side: 150, down: 520 },
} as const;

export type CatSceneId = keyof typeof CAT_NIGHT.scenes;

export interface CatScene {
  id: CatSceneId;
  t: number;
  of: number;
  title: string;
  lines: string[];
}

export const CAT_SCENES: Record<CatSceneId, { title: string; lines: readonly string[] }> = {
  depart: {
    title: 'The Snowcat Night',
    lines: [
      'Dark, and a blizzard on the valley road at the foot of the Wild Mountain.',
      'The lift crew were closing the East Col top station for the storm when the slope above it let go. Four of them are under it.',
      'Nothing can fly. Tomas and Moxie are in the back. The East Road goes up the far side: blade down, and groom it as you climb.',
    ],
  },
  aboard: {
    title: 'In the back of the snowcat',
    lines: [
      'Tomas is geared up for the storm: helmet, goggles, lamp lit, radio on his chest, his shovel and probe on the bench beside him.',
      'Moxie lies at his boots, booties on, chin up and ears up, watching the Lead through the window to the cab.',
      'Up front the Lead takes the sticks. The wipers go, the diesel pulls, and the lamps light up the snow coming at the glass.',
    ],
  },
  arrive: {
    title: 'The East Col slide',
    lines: [
      'Out of the trees, and the lamps find the debris: a big one, right across the shoulder.',
      'Engine running, heater on. Moxie is out of the back before the door is all the way open.',
    ],
  },
  hunker: {
    title: 'Nothing moves tonight',
    lines: [
      'The storm has the mountain. The road they groomed is drifted shut behind them and nobody could find it now.',
      'So they stay. Everyone who came out of the snow, the Lead, Tomas and Moxie, shoulder to shoulder in the back of the snowcat with the heater ticking.',
      'Moxie lies across as many laps as she can reach. Outside, the wind goes on all night.',
    ],
  },
  wake: {
    title: 'First light, in the back of the snowcat',
    lines: [
      'Grey light at the windows, and the heater still ticking.',
      'Everyone who came out of the snow is asleep under the blankets along the benches.',
      'Tomas is asleep sitting up, his helmet in his lap. Moxie is curled at his boots, nose under her tail, sound asleep.',
      'Up front the Lead is awake first: wiping the glass, checking the gauges, getting the snowcat ready to go down.',
    ],
  },
  dawn: {
    title: 'Early morning, high on the Wild Mountain',
    lines: [
      'First light. The wind has stopped.',
      'The snowcat sits where it stopped, buried to its windows and white from blade to beacon, its engine still turning over.',
      'The East Road is under a night of drifts. The way home is over the summit ridge and down the Glacier Bowl.',
    ],
  },
  home: {
    title: 'The valley road',
    lines: [
      'Down off the apron, through the meadows, and the valley road is under the belts again.',
      'Ines has the ambulances waiting and the kettle on. Moxie is asleep before the engine stops.',
    ],
  },
};

export function newCatScene(id: CatSceneId): CatScene {
  return { id, t: 0, of: CAT_NIGHT.scenes[id], title: CAT_SCENES[id].title, lines: [...CAT_SCENES[id].lines] };
}

/** A drift the wind has laid across the East Road. */
export interface CatDrift {
  id: number;
  /** How far up the road its middle is, and where that is. */
  s: number;
  pos: Vec;
  /** Half its length along the road, and the way the road runs there. */
  half: number;
  dir: Vec;
  /** The blade has been through it. */
  cut: boolean;
  /** How far through it the blade has carved, from its near end, 0..1: what is carved is a cut, the rest still lies. */
  carved: number;
  /** The machine has driven into it with the blade up. */
  hit: boolean;
}

/** A length of trunk cut out of a fallen tree, lying where it fell until the blade shoves it off the way. */
export interface CatRound {
  pos: Vec;
  /** The way it lies, and how long and thick it is. */
  yaw: number;
  len: number;
  r: number;
  /** The blade has met it. */
  hit: boolean;
  /** Where it lay, and which way, as the last cut went through, and seconds since: it snaps off the stump and shifts as it settles. */
  from?: { x: number; y: number; yaw: number };
  settle?: number;
}

/** A tree the storm has brought down across the way. */
export interface CatWindfall {
  id: number;
  leg: 'up' | 'down';
  /**
   * A tree down across the way, which the saw cuts out; a band of bare rock, which nothing cuts, only driven round;
   * or a small cliff band in the timber, which a rider would jump and the machine goes round through the trees.
   */
  kind: 'tree' | 'rocks' | 'cliff';
  /** Where it lies across the middle of the way, and how far along the way that is. */
  pos: Vec;
  s: number;
  /** Along the way, and across it toward the end that runs into the blowdown or up onto the crest. */
  along: Vec;
  across: Vec;
  /** How far the trunk runs across the way from `pos`: the open tip one way, the far end the other. */
  open: number;
  far: number;
  /** Where the saw goes in, across from `pos`, and whether each cut is through. */
  cuts: number[];
  done: boolean[];
  /** Cut through: the way is open, with the rounds lying on it for the blade to shove off. */
  cleared: boolean;
  rounds: CatRound[];
  /** A tree down across the way round a cliff band's end: which band. */
  lane?: number;
  /** A cliff band's timber: trees standing at its closed end, along it past the way, and beyond the gap round it. */
  trees?: Vec[];
  /** Driven round its tip instead, and which side of it the machine was last on. */
  round: boolean;
  side: number;
  seen: boolean;
}

/** Tomas out of the snowcat with the chainsaw, the Lead at the sticks and Moxie in the back. */
export interface CatSaw {
  windfall: number;
  /** Where he got out, and which side of the trunk the machine is on. */
  door: Vec;
  side: number;
  /** The cut he has the saw in, and how far through it he is. */
  at: number | null;
  t: number;
  out: number;
  /** Where the machine stands while he is out, and the way it points: he walks round it, not through it. */
  cat: Vec;
  heading: number;
  /** The side of the trunk he is on (he may climb over it), and which side he is cutting from. */
  from?: number;
  /** Climbing over the trunk: from where to where, and how far through the climb. */
  hop?: { from: Vec; to: Vec; t: number } | null;
  /** How long he has leaned into the trunk, and pushed the stick while the saw is in it. */
  lean?: number;
  pull?: number;
  /** The mark he is walking to, to cut when he gets there. */
  goto?: number | null;
}

/**
 * Tomas on foot at a fallen trunk. He keeps `pad` off its wood; leaning into it for `lean` seconds he climbs over,
 * taking `hop` seconds and going `height` up, and lands `land` beyond its far side. Pushing the stick for `pull`
 * seconds takes the saw out of a cut. At a mark the saw goes in where he stands.
 */
export const SAW_FOOT = { pad: 6, lean: 0.3, hop: 0.7, height: 24, land: 8, pull: 0.35, arrive: 9 } as const;

export interface CatNightResult {
  /** Seconds from the valley road to the slide, and from the high camp down to the valley road. Null if never driven. */
  up: number | null;
  down: number | null;
  /** The share of the East Road the blade groomed, 0..1. */
  groomed: number;
  driftsCut: number;
  drifts: number;
  wallowed: number;
  runaways: number;
  topSpeed: number;
  /** Fallen trees cut out of the way, driven round, and the times the sidehill put the machine against the couloir or a cliff. */
  windfallsCut: number;
  windfallsRound: number;
  /** The cliff bands in the timber driven round. */
  cliffsRound: number;
  brinks: number;
}

export interface CatNightState {
  /**
   * - `up`: driving the East Road in the dark.
   * - `rescue`: on the debris; the machine is parked with its engine running.
   * - `night`: the two scenes: the night in the machine, and the morning.
   * - `down`: driving home over the ridge and down the Glacier Bowl.
   * - `done`: on the valley road.
   */
  leg: 'up' | 'rescue' | 'night' | 'down' | 'done';
  scene: CatScene | null;
  /** The blade is on the snow. */
  blade: boolean;
  drifts: CatDrift[];
  /** World units of the East Road groomed, and of it driven at all. */
  groomed: number;
  /** The corduroy laid so far, for the views. */
  corduroy: Vec[];
  driftsCut: number;
  wallowed: number;
  /** In a drift right now, and whether the blade is in it. */
  inDrift: number | null;
  /** 0..1: how hard the hill has hold of the machine this moment, and how many times it has run away. */
  slide: number;
  runaways: number;
  running: boolean;
  /** The trees down across the way, Tomas out with the saw, and the sidehill: how hard it is slipping, and the brinks. */
  windfalls: CatWindfall[];
  saw: CatSaw | null;
  slip: number;
  /** In the trees round a cliff band's end, held to a crawl. */
  tight: boolean;
  brinks: number;
  brinkAt: number;
  /** Seconds of turbo left, whether a stand has armed it for pulling away, and how many times it has come in. */
  turbo: number;
  turboArmed: boolean;
  boosts: number;
  topSpeed: number;
  up: number;
  down: number;
  /** The way the machine is to go on this leg, for the pointer, the map and anybody driving it for the player. */
  road: Vec[];
  /** Where it is parked on the snow beside the slide, and the way it points. */
  park: Vec;
  parkHeading: number;
  /** 0..1: how dark it is, and how far into the morning. */
  dark: number;
  morning: number;
  /** Celsius, with the wind. */
  cold: number;
  /** 0..1: the snow lying on the machine, and 0..1 how hard it is sliding off it this moment, moving off in the morning. */
  snowed: number;
  shed: number;
  /** Who is in the back, out of the snow. */
  aboard: number[];
  loading: number;
  /** The machine got to the slide before the storm shut the mountain. */
  reached: boolean;
  result: CatNightResult | null;
}

// --- the roads ----------------------------------------------------------------------

const ROAD_LENGTH = polylineLength(CAT_ROAD_LINE);

/** The East Road and the last of the way over open snow to the parking place beside the slide. */
export function catRoadUp(park: Vec): Vec[] {
  return [...CAT_ROAD_LINE.map((p) => ({ ...p })), { ...park }];
}

/**
 * The way home in the morning: up to the East Col, along under the summit ridge, down the Glacier Bowl and its
 * apron, through the meadows to the Valley Pickup and out onto the valley road. A different mountain from the one
 * they climbed in the dark.
 */
export function catRoadDown(park: Vec): Vec[] {
  const col = LANDING_ZONES['east-col-lz'].pos;
  const bowl = WILD_ROUTES['glacier-bowl'].line;
  const ridge = [...WILD_ROUTES['timber-ghost'].line.slice(0, 3)].reverse();
  return [{ ...park }, { x: col.x + 10, y: col.y + 420 }, { ...col }, ...ridge.map((p) => ({ ...p })), ...bowl.slice(1).map((p) => ({ ...p })), { ...CAT_ROAD.base }];
}

/** How far up the East Road the nearest point of it to `p` is. */
export function alongCatRoad(p: Vec): number {
  return closestPointOnPolyline(p, CAT_ROAD_LINE).along;
}

function roadPoint(s: number): Vec {
  let left = Math.max(0, Math.min(ROAD_LENGTH, s));
  for (let i = 0; i < CAT_ROAD_LINE.length - 1; i++) {
    const a = CAT_ROAD_LINE[i];
    const b = CAT_ROAD_LINE[i + 1];
    const d = dist(a, b);
    if (left <= d) return { x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d };
    left -= d;
  }
  return { ...CAT_ROAD_LINE[CAT_ROAD_LINE.length - 1] };
}

/** The drifts on the road for this play of the seed: the same every time it is played. */
export function plantDrifts(seed: string, attempt: number): CatDrift[] {
  const rng = stream(seed.trim().toUpperCase(), `cat-drifts-${attempt}`);
  const D = CAT_NIGHT.drift;
  const out: CatDrift[] = [];
  for (let s = D.first; s < ROAD_LENGTH - D.clearOfTop; s += rng.range(D.every[0], D.every[1])) {
    const a = roadPoint(s - 20);
    const b = roadPoint(s + 20);
    const far = dist(a, b) || 1;
    out.push({ id: out.length, s, pos: roadPoint(s), dir: { x: (b.x - a.x) / far, y: (b.y - a.y) / far }, half: rng.range(D.long[0], D.long[1]) / 2, cut: false, hit: false, carved: 0 });
  }
  return out;
}

/** A tree down across `road` at `at`, its far end `far` across the way, its tip toward the open side `open`. */
function fallen(id: number, leg: 'up' | 'down', road: readonly Vec[], at: Vec, open: number, far: number, toward: number): CatWindfall {
  const hit = closestPointOnPolyline(at, road);
  const length = polylineLength(road);
  const a = pointAlong(road, Math.max(0, hit.along - 30));
  const b = pointAlong(road, Math.min(length, hit.along + 30));
  const gap = dist(a, b) || 1;
  const along = { x: (b.x - a.x) / gap, y: (b.y - a.y) / gap };
  // Across the way: to its left (`toward` 1) or its right (-1).
  const across = { x: along.y * toward, y: -along.x * toward };
  const W = CAT_NIGHT.windfall;
  return {
    id, leg, kind: 'tree', pos: { ...hit.point }, s: hit.along, along, across, open, far, cuts: [...W.cuts], done: W.cuts.map(() => false),
    cleared: false, rounds: [], round: false, side: -1, seen: false,
  };
}

/** The blowdown across the East Road for this play of the seed: the same every time it is played. */
export function plantRoadWindfall(seed: string, attempt: number): CatWindfall {
  const rng = stream(seed.trim().toUpperCase(), `cat-windfall-${attempt}`);
  const W = CAT_NIGHT.windfall;
  return fallen(0, 'up', CAT_ROAD_LINE, roadPoint(ROAD_LENGTH * rng.range(W.up[0], W.up[1])), W.wide, W.wide, 1);
}

/**
 * The rock band across the ridge track in the morning, the night's wind having stripped the snow off it: its open end
 * toward the Black Fang, the other up on the crest. It cannot be cut, so it is driven round, close by the couloir.
 */
export function plantRidgeWindfall(road: readonly Vec[]): CatWindfall {
  const W = CAT_NIGHT.windfall;
  // Away from the couloir, which is downhill of the track to the south.
  const w = fallen(1, 'down', road, W.ridge, W.open, W.far, 1);
  if (w.across.y > 0) w.across = { x: -w.across.x, y: -w.across.y };
  return { ...w, kind: 'rocks', cuts: [], done: [] };
}

/** Where the machine goes round a band's open end: this far across the way from its middle (negative, the open side). */
/** A band's trees: how far off the way and off the gap they keep, how far apart they stand, and how thick a trunk is. */
export const BAND_TREES = { road: 130, lane: 150, apart: 56, r: 9 } as const;

/**
 * The trees round a cliff band, the same every time: in rows at its closed end and along it on the far side of the
 * way, and beyond the gap off its open end. None on the way itself, in the gap, on rock, or on top of a tree that
 * already stands there.
 */
export function bandTrees(w: CatWindfall, road: readonly Vec[]): Vec[] {
  const T = BAND_TREES;
  const out: Vec[] = [];
  const lane = windfallLane(w);
  const B = WILD_TERRAIN.playBounds;
  const take = (c: number, u: number, i: number): void => {
    const h = Math.sin(i * 12.9898 + w.id * 78.233) * 43758.5453;
    const f = h - Math.floor(h);
    const g = Math.sin(i * 4.1414 + w.id * 9.17) * 43758.5453;
    const e = g - Math.floor(g);
    const at = windfallPoint(w, c + (f - 0.5) * 22);
    const p = { x: at.x + w.along.x * (u + (e - 0.5) * 22), y: at.y + w.along.y * (u + (e - 0.5) * 22) };
    if (p.x < B.minX + 40 || p.x > B.maxX - 40 || p.y < B.minY + 40 || p.y > B.maxY - 40) return;
    if (WILD_TERRAIN.inRock(p) || closestPointOnPolyline(p, road).distance < T.road) return;
    if (standingAt(p, 14)) return;
    out.push(p);
  };
  let i = 0;
  // Along the band past the way, and at its closed end: the timber the band runs into.
  for (let c = 150; c <= w.far + 140; c += T.apart) for (const u of [-150, -95, 95, 150]) take(c, u, i++);
  for (let c = w.far + 30; c <= w.far + 140; c += T.apart) for (const u of [-40, 30]) take(c, u, i++);
  // Beyond the gap: the far side of the way round, thick enough that nobody tries it.
  for (let c = lane - T.lane; c >= lane - T.lane - 3 * T.apart; c -= T.apart) for (let u = -280; u <= 280; u += T.apart) if (Math.abs(u) > 30) take(c, u, i++);
  return out;
}

/**
 * The way the machine is driven, as its line is drawn for the driver: the road, bent off it round each band across it
 * on the way down, out to the gap off the band's open end and back.
 */
export function guideLine(c: CatNightState): Vec[] {
  const road = c.road;
  if (c.leg !== 'down') return [...road];
  const bands = c.windfalls.filter((w) => w.leg === 'down' && (w.kind === 'cliff' || w.kind === 'rocks')).sort((a, b) => a.s - b.s);
  if (!bands.length) return [...road];
  const length = polylineLength(road);
  const out: Vec[] = [];
  let s = 0;
  const along = (from: number, to: number): void => {
    // The road's own bends between `from` and `to`, then its point at `to`.
    let run = 0;
    for (let i = 1; i < road.length; i++) {
      const seg = dist(road[i - 1], road[i]);
      if (run + seg > from && run + seg < to) out.push(road[i]);
      run += seg;
    }
    out.push(pointAlong(road, to));
  };
  out.push(pointAlong(road, 0));
  for (const w of bands) {
    const before = Math.max(s, w.s - 200);
    const after = Math.min(length, w.s + 200);
    along(s, before);
    const round = w.kind === 'cliff' ? windfallLane(w) : -(w.open + windfallThick(w) + CAT_HULL.width / 2 + 40);
    const side = Math.sign(windfallFrame(w, pointAlong(road, before)).u) || -1;
    for (const u of [side * 130, 0, -side * 130]) {
      const p = windfallPoint(w, round);
      out.push({ x: p.x + w.along.x * u, y: p.y + w.along.y * u });
    }
    s = after;
  }
  along(s, length);
  return out;
}

export function windfallLane(w: CatWindfall): number {
  return -(w.open + windfallThick(w) + CAT_HULL.width / 2 + 46);
}

/**
 * The two small cliff bands across the fall line in the timber on the way down, and the pine down across the way round
 * the second one. Each band's open end is to whichever side has the clearer way through the trees past it.
 */
export function plantCliffBands(road: readonly Vec[], firstId: number): CatWindfall[] {
  const W = CAT_NIGHT.windfall;
  const length = polylineLength(road);
  const out: CatWindfall[] = [];
  for (const before of W.cliffs) {
    const at = pointAlong(road, Math.max(0, length - before));
    let best: CatWindfall | null = null;
    let worst = Infinity;
    // Which side it runs out to, and how far short of the road its end stops: wherever the gap off its end, the
    // way round, has the fewest trunks in it. Off the map or in rock it is no way round at all.
    const B = WILD_TERRAIN.playBounds;
    for (const lip of W.lips) {
      for (const toward of [1, -1]) {
        const w: CatWindfall = { ...fallen(firstId + out.length, 'down', road, at, lip, W.wall, toward), kind: 'cliff', cuts: [], done: [] };
        const lane = windfallLane(w);
        let blocked = 0;
        // Along the whole stretch the machine drives beside the band, and as wide as a pilot wanders in it.
        for (let u = -340; u <= 340; u += 20) {
          for (const off of [-40, -20, 0, 20, 40]) {
            const p = windfallPoint(w, lane + off);
            const q = { x: p.x + w.along.x * u, y: p.y + w.along.y * u };
            if (q.x < B.minX + 60 || q.x > B.maxX - 60 || q.y < B.minY + 60 || q.y > B.maxY - 60 || WILD_TERRAIN.inRock(q)) blocked += 10;
            else if (standingAt(q, CAT_NIGHT.hull + 4)) blocked++;
          }
        }
        if (blocked < worst) { worst = blocked; best = w; }
      }
    }
    out.push(best as CatWindfall);
  }
  // Timber round each band, so the gap off its open end reads as the only way round it, as it is.
  for (const w of out) w.trees = bandTrees(w, road);
  // A pine down across the way round the second band, roots in the trees and its top on the band.
  const band = out[out.length - 1];
  const pos = windfallPoint(band, windfallLane(band));
  out.push({
    id: firstId + out.length, leg: 'down', kind: 'tree', pos, s: band.s, along: { ...band.along }, across: { ...band.across }, open: 260, far: 260,
    cuts: [...W.laneCuts], done: W.laneCuts.map(() => false), cleared: false, rounds: [], round: false, side: -1, seen: false, lane: band.id,
  });
  return out;
}

/** How thick what lies across the way is either side of its line: a trunk's radius, the rock band's half-width, a cliff's lip. */
export function windfallThick(w: CatWindfall): number {
  return w.kind === 'rocks' ? CAT_NIGHT.windfall.rocks : w.kind === 'cliff' ? CAT_NIGHT.windfall.ledge : CAT_NIGHT.windfall.r;
}

/** Whether `p` is beside a band's open end, in the trees the machine has to go round through. */
export function inLane(w: CatWindfall, p: Vec): boolean {
  const { u, c } = windfallFrame(w, p);
  return Math.abs(u) < 240 && c < -w.open + 10 && c > windfallLane(w) - 140;
}

/** The rounds a trunk is in once every cut is through: the lengths between the cuts, lying where they were cut. */
export function cutRounds(w: CatWindfall, side = -1): CatRound[] {
  const yaw = Math.atan2(w.across.y, w.across.x);
  const out: CatRound[] = [];
  for (let i = 0; i + 1 < w.cuts.length; i++) {
    const mid = windfallPoint(w, (w.cuts[i] + w.cuts[i + 1]) / 2);
    // As the last cut goes through the trunk snaps: each round drops off its stumps and shifts a little, away
    // from the machine's side, one end swinging more than the other.
    const shift = ROUND_SNAP.shift[i % ROUND_SNAP.shift.length] * -(side || -1);
    const turn = ROUND_SNAP.turn * (i % 2 === 0 ? 1 : -1);
    const pos = { x: mid.x + w.along.x * shift, y: mid.y + w.along.y * shift };
    out.push({ pos, yaw: yaw + turn, len: w.cuts[i + 1] - w.cuts[i], r: CAT_NIGHT.windfall.round, hit: false, from: { ...mid, yaw }, settle: 0 });
  }
  return out;
}

/** How far each round shifts off the line as the trunk snaps, how far it turns, and how long it takes to settle. */
export const ROUND_SNAP = { shift: [6, 9, 5] as readonly number[], turn: 0.14, settle: 0.55 } as const;

/** Where a round lies `t` seconds after the trunk snapped: dropping off the stumps, then rolling to where it settles. */
export function roundAt(r: CatRound): { x: number; y: number; yaw: number; drop: number } {
  const from = r.from;
  const t = r.settle ?? Infinity;
  if (!from || t >= ROUND_SNAP.settle) return { x: r.pos.x, y: r.pos.y, yaw: r.yaw, drop: 0 };
  const k = t / ROUND_SNAP.settle;
  // Eased out, with a little rock back at the end, and a short drop off the stumps first.
  const e = 1 - (1 - k) * (1 - k) + Math.sin(k * Math.PI) * 0.08;
  return { x: from.x + (r.pos.x - from.x) * e, y: from.y + (r.pos.y - from.y) * e, yaw: from.yaw + (r.yaw - from.yaw) * e, drop: Math.max(0, 1 - k * 3) * 2.5 };
}

/** The rounds of the trunks cut out of the way settling, `dt` seconds on. */
export function settleRounds(windfalls: readonly CatWindfall[], dt: number): void {
  for (const w of windfalls) for (const r of w.rounds) if (r.settle !== undefined && r.settle < ROUND_SNAP.settle) r.settle += dt;
}

/**
 * Where a man on foot at `p`, having come from `from`, ends up against a fallen trunk: kept `pad` off its wood, on the
 * side he came from. `pushing` is whether his step was into the wood.
 */
export function offTheTrunk(w: CatWindfall, p: Vec, from: Vec): { pos: Vec; blocked: boolean; pushing: boolean; side: number } {
  const keep = windfallThick(w) + SAW_FOOT.pad;
  const was = windfallFrame(w, from);
  const now = windfallFrame(w, p);
  const side = Math.sign(was.u) || Math.sign(now.u) || -1;
  for (const [a, b] of windfallPieces(w)) {
    if (now.c >= a && now.c <= b) {
      if (Math.abs(now.u) >= keep && Math.sign(now.u) === side) continue;
      const pos = { x: p.x + w.along.x * (side * keep - now.u), y: p.y + w.along.y * (side * keep - now.u) };
      return { pos, blocked: true, pushing: Math.abs(now.u) < Math.abs(was.u) || Math.sign(now.u) !== side, side };
    }
    // Round the cut end of a piece: kept off it as off a post.
    const end = now.c < a ? a : b;
    const e = windfallPoint(w, end);
    const d = dist(p, e);
    if (d < keep) {
      const away = d > 1e-6 ? { x: (p.x - e.x) / d, y: (p.y - e.y) / d } : { x: w.along.x * side, y: w.along.y * side };
      return { pos: { x: e.x + away.x * keep, y: e.y + away.y * keep }, blocked: true, pushing: dist(from, e) > d, side };
    }
  }
  return { pos: p, blocked: false, pushing: false, side: Math.sign(now.u) || side };
}

/** Where a climb over the trunk from `p` on `side` lands: straight across it, clear of its far side. */
export function overTheTrunk(w: CatWindfall, p: Vec, side: number): Vec {
  const u = windfallFrame(w, p).u;
  const to = -side * (windfallThick(w) + SAW_FOOT.pad + SAW_FOOT.land);
  return { x: p.x + w.along.x * (to - u), y: p.y + w.along.y * (to - u) };
}

/**
 * The blade meeting the rounds lying on the way: any the machine stood at `at` and pointed along `heading` has run
 * into is put back out of it, ahead of the blade if it is there, carried along and rolled off to its own side along
 * the blade, swinging round to lie along it. They never stop the machine. How many it met for the first time.
 */
export function pushRounds(rounds: CatRound[], at: Vec, heading: number, speed: number, dt: number): number {
  const l = CAT_HULL.length / 2;
  const half = CAT_HULL.width / 2;
  let met = 0;
  rounds.forEach((q, i) => {
    const ex = (Math.cos(q.yaw) * q.len) / 2;
    const ey = (Math.sin(q.yaw) * q.len) / 2;
    let deepest = 0;
    let out = { u: 0, v: 0 };
    for (const k of [-1, -0.5, 0, 0.5, 1]) {
      const f = hullFrame({ x: q.pos.x + ex * k, y: q.pos.y + ey * k }, at, heading);
      const du = l + q.r - Math.abs(f.u);
      const dv = half + q.r - Math.abs(f.v);
      if (du <= 0 || dv <= 0) continue;
      const d = Math.min(du, dv);
      if (d > deepest) {
        deepest = d;
        out = du < dv ? { u: Math.sign(f.u || 1) * du, v: 0 } : { u: 0, v: Math.sign(f.v || 1) * dv };
      }
    }
    if (deepest <= 0) return;
    if (!q.hit) {
      q.hit = true;
      met++;
    }
    const centre = hullFrame(q.pos, at, heading);
    if (out.u > 0) {
      // On the blade: carried ahead and rolled off along it to its own side.
      out.v = (Math.sign(centre.v) || (i % 2 ? 1 : -1)) * Math.max(20, Math.abs(speed)) * CAT_NIGHT.windfall.shove * dt;
      let turn = heading + Math.PI / 2 - q.yaw;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      if (Math.abs(turn) > Math.PI / 2) turn -= Math.sign(turn) * Math.PI;
      q.yaw += turn * Math.min(1, 3 * dt);
    }
    const fx = Math.cos(heading);
    const fy = Math.sin(heading);
    q.pos = { x: q.pos.x + fx * out.u - fy * out.v, y: q.pos.y + fy * out.u + fx * out.v };
  });
  return met;
}

/** How much snow the blade is throwing this moment: none, off a moving blade, twice as much in a drift, three times with the turbo in. */
export function bladeSpray(c: Pick<CatNightState, 'blade' | 'inDrift' | 'turbo'>, speed: number): number {
  if (!c.blade || Math.abs(speed) < CAT_NIGHT.spray.moving) return 0;
  if (c.turbo > 0) return CAT_NIGHT.spray.turbo;
  return c.inDrift !== null ? CAT_NIGHT.spray.drift : 1;
}

/** Where `p` is to a windfall: along the way from it, and across the way from its middle. */
export function windfallFrame(w: CatWindfall, p: Vec): { u: number; c: number } {
  const dx = p.x - w.pos.x;
  const dy = p.y - w.pos.y;
  return { u: dx * w.along.x + dy * w.along.y, c: dx * w.across.x + dy * w.across.y };
}

/** The lengths of trunk still lying across the way, as spans across it: all of it, or what is left either side of the cuts. */
export function windfallPieces(w: CatWindfall): [number, number][] {
  if (!w.cleared) return [[-w.open, w.far]];
  // A tip shorter than the outermost cut is all off the way with the rounds.
  const left: [number, number][] = [[-w.open, w.cuts[0]], [w.cuts[w.cuts.length - 1], w.far]];
  return left.filter(([a, b]) => b > a);
}

/** How far `p` is from the trunk's surface: negative inside it. */
export function windfallGap(w: CatWindfall, p: Vec): number {
  const { u, c } = windfallFrame(w, p);
  let best = Infinity;
  for (const [a, b] of windfallPieces(w)) best = Math.min(best, Math.hypot(u, c - clamp(c, a, b)));
  return best - windfallThick(w);
}

/**
 * The logs the road's fallen tree brought down with it where the stand beside the road was flattened: each across the
 * trunk at `c`, `u` along the road from it, turned `turn` off the trunk's own line, `length` long. Solid to the
 * machine like the trunk; off the road, so never the way through.
 */
export const WINDFALL_BLOWDOWN: readonly (readonly [number, number, number, number])[] = [
  [-470, 40, 0.3, 300], [-640, -70, -0.45, 280], [-300, 120, 1.15, 210], [470, -50, -0.25, 320], [650, 80, 0.5, 260], [300, -130, -1.1, 220],
];
/** How thick a log of the blowdown is. */
export const BLOWDOWN_R = 9;

/** The blowdown's logs of a windfall, as their two ends: only the road's tree, whose whole stand came down. */
export function blowdownLogs(w: CatWindfall): { a: Vec; b: Vec }[] {
  if (w.far < CAT_NIGHT.windfall.wide) return [];
  const yaw = Math.atan2(w.across.y, w.across.x);
  return WINDFALL_BLOWDOWN.map(([c, u, turn, length]) => {
    const mid = windfallPoint(w, c);
    const at = { x: mid.x + w.along.x * u, y: mid.y + w.along.y * u };
    const d = { x: Math.cos(yaw + turn) * length * 0.5, y: Math.sin(yaw + turn) * length * 0.5 };
    return { a: { x: at.x - d.x, y: at.y - d.y }, b: { x: at.x + d.x, y: at.y + d.y } };
  });
}

/** Distance from a box of half-length `l` and half-width `w` about the origin to a segment, in the box's frame. */
function boxToSegment(a: { u: number; v: number }, b: { u: number; v: number }, l: number, w: number): number {
  // Through it: clip the segment to the box.
  let t0 = 0;
  let t1 = 1;
  const du = b.u - a.u;
  const dv = b.v - a.v;
  let hits = true;
  for (const [p, q] of [[-du, a.u + l], [du, l - a.u], [-dv, a.v + w], [dv, w - a.v]] as const) {
    if (p === 0) { if (q < 0) hits = false; continue; }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
  }
  if (hits && t0 <= t1) return 0;
  const toBox = (p: { u: number; v: number }): number => Math.hypot(Math.max(0, Math.abs(p.u) - l), Math.max(0, Math.abs(p.v) - w));
  const toSeg = (pu: number, pv: number): number => {
    const len = du * du + dv * dv || 1;
    const t = clamp(((pu - a.u) * du + (pv - a.v) * dv) / len, 0, 1);
    return Math.hypot(pu - (a.u + du * t), pv - (a.v + dv * t));
  };
  return Math.min(toBox(a), toBox(b), toSeg(l, w), toSeg(l, -w), toSeg(-l, w), toSeg(-l, -w));
}

/**
 * How near any part of the machine, stood at `p` and pointed along `heading` (blade to hitch, belt to belt), comes
 * to the wood of a windfall: its trunk as it still lies and the blowdown round it. 0 or less is the wood touching it.
 */
export function windfallHullGap(w: CatWindfall, p: Vec, heading: number): number {
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  const local = (q: Vec): { u: number; v: number } => ({ u: (q.x - p.x) * fx + (q.y - p.y) * fy, v: -(q.x - p.x) * fy + (q.y - p.y) * fx });
  const l = CAT_HULL.length / 2;
  const half = CAT_HULL.width / 2;
  let best = Infinity;
  for (const [a, b] of windfallPieces(w)) best = Math.min(best, boxToSegment(local(windfallPoint(w, a)), local(windfallPoint(w, b)), l, half) - windfallThick(w));
  for (const log of blowdownLogs(w)) best = Math.min(best, boxToSegment(local(log.a), local(log.b), l, half) - BLOWDOWN_R);
  return best;
}

/** A point on the trunk, `c` across the way from its middle. */
export function windfallPoint(w: CatWindfall, c: number): Vec {
  return { x: w.pos.x + w.across.x * c, y: w.pos.y + w.across.y * c };
}

/** The windfall the machine at `p` is up against, near enough to send Tomas out to, if any. */
export function windfallNear(fallen: readonly CatWindfall[], p: Vec, reach: number = CAT_NIGHT.windfall.reach): CatWindfall | null {
  let best: CatWindfall | null = null;
  let gap = reach;
  for (const w of fallen) {
    if (w.cleared) continue;
    const { c } = windfallFrame(w, p);
    // Only the stretch of it that is across the way, where cutting it opens the way.
    if (w.kind === 'tree' && (c < w.cuts[0] - 60 || c > w.cuts[w.cuts.length - 1] + 60)) continue;
    const g = windfallGap(w, p);
    if (g < gap) { gap = g; best = w; }
  }
  return best;
}

/** The drift the machine is in at `p`, if any. */
export function driftAt(drifts: readonly CatDrift[], p: Vec): CatDrift | null {
  if (catRoadGap(p) > CAT_ROAD.half + 30) return null;
  let s: number | null = null;
  for (const d of drifts) {
    if (Math.abs(d.pos.x - p.x) > 400 || Math.abs(d.pos.y - p.y) > 400) continue;
    s ??= alongCatRoad(p);
    if (Math.abs(s - d.s) <= d.half) return d;
  }
  return null;
}

// --- the storm -----------------------------------------------------------------------

/** The weather `seconds` after leaving the valley road: it only ever gets worse. */
export function catStorm(seconds: number): Storm {
  const k = Math.max(0, Math.min(1, seconds / CAT_NIGHT.seconds));
  return { k, snow: 0.62 + 0.38 * k ** 1.1, sense: 1.5 - 0.5 * k ** 1.25, sight: 0.78 - 0.4 * k, windKmh: 34 + 44 * k };
}

export function catCold(seconds: number): number {
  const k = Math.max(0, Math.min(1, seconds / CAT_NIGHT.seconds));
  return Math.round(CAT_NIGHT.cold.from + (CAT_NIGHT.cold.to - CAT_NIGHT.cold.from) * k);
}

export function newCatNight(seed: string, attempt: number, site: SlideSite): CatNightState {
  // Short of where the rescued are brought to, so there is room to work between the machine and the debris.
  const gap = dist(CAT_ROAD.top, site.lz) || 1;
  const park = { x: site.lz.x - ((site.lz.x - CAT_ROAD.top.x) / gap) * CAT_NIGHT.park.short, y: site.lz.y - ((site.lz.y - CAT_ROAD.top.y) / gap) * CAT_NIGHT.park.short };
  const road = catRoadUp(park);
  const last = road[road.length - 2];
  const blowdown = plantRoadWindfall(seed, attempt);
  // The wind has had no run at the road under the blowdown: no drift right at it.
  const drifts = plantDrifts(seed, attempt).filter((d) => Math.abs(d.s - blowdown.s) > CAT_NIGHT.windfall.clear).map((d, id) => ({ ...d, id }));
  return {
    leg: 'up', scene: newCatScene('depart'), blade: true, drifts, groomed: 0, corduroy: [], driftsCut: 0, wallowed: 0, inDrift: null,
    slide: 0, runaways: 0, running: false, windfalls: [blowdown], saw: null, slip: 0, tight: false, brinks: 0, brinkAt: -Infinity, turbo: 0, turboArmed: true, boosts: 0, topSpeed: 0, up: 0, down: 0, road, park, parkHeading: Math.atan2(park.y - last.y, park.x - last.x),
    dark: 1, morning: 0, cold: CAT_NIGHT.cold.from, snowed: 0.15, shed: 0, aboard: [], loading: 0, reached: false, result: null,
  };
}

export function catNightResult(c: CatNightState): CatNightResult {
  return {
    up: c.reached ? c.up : null, down: c.leg === 'done' ? c.down : null, groomed: Math.max(0, Math.min(1, c.groomed / ROAD_LENGTH)),
    driftsCut: c.driftsCut, drifts: c.drifts.length, wallowed: c.wallowed, runaways: c.runaways, topSpeed: c.topSpeed,
    windfallsCut: c.windfalls.filter((w) => w.cleared).length, windfallsRound: c.windfalls.filter((w) => w.round && w.kind !== 'cliff').length,
    cliffsRound: c.windfalls.filter((w) => w.round && w.kind === 'cliff').length, brinks: c.brinks,
  };
}

// --- the ground under the machine ------------------------------------------------------

interface Standing { x: number; y: number; r: number; kind: string }
const CELL = 160;
let standing: Map<number, Standing[]> | null = null;

function trunks(): Map<number, Standing[]> {
  if (standing) return standing;
  standing = new Map();
  for (const q of WILD_TERRAIN.scenery()) {
    const item: Standing = { x: q.pos.x, y: q.pos.y, r: (q.kind === 'rock' ? 15 : q.kind === 'krummholz' ? 6 : 8) * q.scale, kind: q.kind === 'rock' ? 'a boulder' : 'a tree' };
    const key = Math.floor(item.x / CELL) * 4096 + Math.floor(item.y / CELL);
    const list = standing.get(key);
    if (list) list.push(item);
    else standing.set(key, [item]);
  }
  return standing;
}

function standingAt(p: Vec, reach: number): Standing | null {
  const grid = trunks();
  const cx = Math.floor(p.x / CELL);
  const cy = Math.floor(p.y / CELL);
  let best: Standing | null = null;
  let gap = Infinity;
  for (let ix = cx - 1; ix <= cx + 1; ix++) {
    for (let iy = cy - 1; iy <= cy + 1; iy++) {
      for (const q of grid.get(ix * 4096 + iy) ?? []) {
        const d = Math.hypot(q.x - p.x, q.y - p.y) - q.r - reach;
        if (d < gap) { gap = d; best = q; }
      }
    }
  }
  return gap < 0 ? best : null;
}

/** Ground the machine cannot be on: rock, the couloir, the lip of any cliff or band. In a guide's words, or null. */
export function catGroundShut(p: Vec): string | null {
  if (WILD_TERRAIN.inRock(p)) return 'rock';
  if (inCouloir(p)) return 'the couloir';
  if ((cliffMargin(p)?.gap ?? Infinity) < 60) return 'a cliff edge';
  if ((huckMargin(p)?.gap ?? Infinity) < 50) return 'the rim cliffs';
  return null;
}

/**
 * The Wild Mountain as the snowcat's rules ask about it. `deposit` is the debris nobody drives onto while people are
 * under it; `groomed` says whether the blade has been along here.
 */
export function catNightWorld(deposit: () => readonly Vec[] | null, drift: (p: Vec) => boolean, fallen: () => readonly CatWindfall[] = () => []): SnowcatWorld {
  const b = WILD_TERRAIN.playBounds;
  const D = CAT_NIGHT.depth;
  return {
    heightAt: (x, y) => WILD_TERRAIN.elevation(x, y),
    depthAt: (x, y) => {
      const p = { x, y };
      if (drift(p)) return 1;
      if (catRoadGap(p) <= CAT_ROAD.half) return D.road;
      return y > WILD_TERRAIN.treelineY(x) ? D.timber : D.alpine;
    },
    confine: (_from, to) => {
      const x = Math.max(b.minX + 30, Math.min(b.maxX - 30, to.x));
      const y = Math.max(b.minY + 30, Math.min(b.maxY - 30, to.y));
      return x === to.x && y === to.y ? null : { pos: { x, y }, reason: 'The edge of the mountain' };
    },
    solid: (from, to, headings) => {
      // The wood is met by the machine's own outline, the blade first, not by a ring round its middle: it stops with
      // the blade against the trunk, not buried in it, and turning on the spot swings its corners into it too.
      const moved = from.x !== to.x || from.y !== to.y;
      const along = moved ? Math.atan2(to.y - from.y, to.x - from.x) : 0;
      const hFrom = headings?.from ?? along;
      const hTo = headings?.to ?? hFrom;
      for (const w of fallen()) {
        const into = windfallHullGap(w, to, hTo);
        if (into >= 1) continue;
        const was = windfallHullGap(w, from, hFrom);
        // Already against it, it can always back off or turn away; only closer is a wall.
        if (was > 0 ? into < was : windfallGap(w, to) < windfallGap(w, from)) {
          const { u } = windfallFrame(w, from);
          return { kind: w.kind === 'rocks' ? 'the rock band' : w.kind === 'cliff' ? 'the cliff band' : 'a fallen tree', normal: { x: w.along.x * Math.sign(u || -1), y: w.along.y * Math.sign(u || -1) } };
        }
      }
      if (!moved) return null;
      for (const w of fallen()) {
        for (const t of w.trees ?? []) {
          const into = Math.hypot(to.x - t.x, to.y - t.y) - BAND_TREES.r - CAT_NIGHT.hull;
          if (into < 0 && into < Math.hypot(from.x - t.x, from.y - t.y) - BAND_TREES.r - CAT_NIGHT.hull) return { kind: 'a tree', normal: { x: to.x - t.x, y: to.y - t.y } };
        }
      }
      const tree = standingAt(to, CAT_NIGHT.hull);
      if (tree) return { kind: tree.kind, normal: { x: to.x - tree.x, y: to.y - tree.y } };
      const shut = catGroundShut(to);
      // Ground it is already on is never a wall: it can always drive off it again.
      if (shut && !catGroundShut(from)) return { kind: shut, normal: { x: from.x - to.x, y: from.y - to.y } };
      const debris = deposit();
      if (debris && pointInPolygon(to, debris) && !pointInPolygon(from, debris)) return { kind: 'the debris: people are under it', normal: { x: from.x - to.x, y: from.y - to.y } };
      return null;
    },
  };
}

// --- driving it ------------------------------------------------------------------------

export type CatNote = { kind: 'wallow' | 'cut' | 'runaway' | 'held' | 'turbo' | 'windfall' | 'round' | 'slip' | 'brink' | 'tight' | 'rounds'; at: Vec; why?: 'away' | 'drift'; what?: string; id?: number };

const approach = (v: number, to: number, by: number): number => (v < to ? Math.min(to, v + by) : Math.max(to, v - by));

/**
 * One step of the machine under whoever has the sticks: the tracked-vehicle rules, and on top of them the blade,
 * the drifts and the hill. `onRoad` legs groom; the morning's does not.
 */
export function stepCatNight(c: CatNightState, m: SnowcatMotion, input: SnowcatDriveInput, world: SnowcatWorld, dt: number): { events: SnowcatDriveEvent[]; moved: number; notes: CatNote[] } {
  const H = CAT_NIGHT.hill;
  const D = CAT_NIGHT.drift;
  const B = CAT_NIGHT.blade;
  const top = SNOWCAT_DRIVE.topSpeed;
  const notes: CatNote[] = [];
  const at = { x: m.x, y: m.y };
  const drift = c.leg === 'up' ? driftAt(c.drifts, at) : null;
  const open = drift && !drift.cut ? drift : null;
  let cap = c.blade ? top * B.pace : top;
  if (open) cap = c.blade ? D.cut : D.wallow;
  // Round a cliff band's end through the trees it goes slowly, or the trees have it.
  const tight = c.windfalls.find((w) => w.kind === 'cliff' && !w.round && inLane(w, at));
  if (tight) {
    cap = Math.min(cap, top * CAT_NIGHT.windfall.tight);
    if (!tight.seen) tight.seen = true;
  }
  if (tight && !c.tight) notes.push({ kind: 'tight', at, id: tight.id });
  c.tight = !!tight;
  // The turbo: in for two seconds as it pulls away from a stand, and again as it drives into a drift.
  const T = CAT_NIGHT.turbo;
  const forward = !m.reverse && m.status !== 'blocked';
  if (Math.abs(m.speed) < T.still && input.throttle < T.idle) c.turboArmed = true;
  const away = c.turboArmed && forward && input.throttle >= T.open && Math.abs(m.speed) < T.still + 6;
  const into = !!open && c.inDrift !== open.id && forward && m.speed > 1;
  if (away || into) {
    c.turbo = T.seconds;
    c.turboArmed = false;
    c.boosts++;
    notes.push({ kind: 'turbo', at, why: into ? 'drift' : 'away' });
  }
  const lift = c.turbo > 0 ? 1 + (open ? T.drift : T.gain) * Math.min(1, c.turbo / T.fade) : 1;
  const boosted = c.turbo > 0 && forward && input.throttle > 0.3;
  c.turbo = Math.max(0, c.turbo - dt);
  const hand: SnowcatDriveInput = { steer: input.steer, throttle: Math.min(input.throttle, (cap * lift) / top), brake: input.brake };
  // Sliding fast down a hill the belts have less to say about where it goes.
  if (m.speed > H.runaway) hand.steer *= H.steer;
  const step = stepSnowcatDrive(m, hand, world, dt);

  if (boosted && m.status !== 'blocked' && m.speed > 0 && m.speed < cap * lift) m.speed = Math.min(cap * lift, m.speed + T.kick * dt);
  if (open) {
    if (m.speed > cap * lift) m.speed = approach(m.speed, cap * lift, D.grab * dt);
    if (c.blade) {
      // The blade is in it: by the time the machine is through, the drift is a cut with a wall either side.
      if (c.inDrift !== open.id) notes.push({ kind: 'cut', at });
      // The blade's edge is the front of the machine, half its length ahead of the middle.
      open.carved = Math.max(open.carved, clamp((alongCatRoad(at) + CAT_HULL.length / 2 - (open.s - open.half)) / (2 * open.half), 0, 1));
    } else if (!open.hit) {
      open.hit = true;
      c.wallowed++;
      notes.push({ kind: 'wallow', at });
    }
    c.inDrift = open.id;
  } else {
    const was = c.inDrift === null ? null : c.drifts[c.inDrift];
    if (was && !was.cut && c.blade && Math.abs(alongCatRoad(at) - was.s) > was.half) {
      was.cut = true;
      was.carved = 1;
      c.driftsCut++;
    }
    c.inDrift = null;
  }
  // A drift driven half through with the blade up and then cut the rest of the way is cut.
  // (Its far end, that is: at the near end the blade has only just met it.)
  if (open && c.blade && alongCatRoad(at) - open.s > open.half - 6) {
    open.cut = true;
    open.carved = 1;
    c.driftsCut++;
    c.inDrift = null;
  }

  // The hill: forward and pointed down it, the weight of the machine is in the picture.
  const steep = m.speed > 1 && !m.reverse ? m.grade - H.from : 0;
  if (steep > 0) {
    if (c.blade) {
      if (m.speed > H.anchor) m.speed = approach(m.speed, H.anchor, H.bite * dt);
      c.slide = Math.max(0, c.slide - dt * 2);
    } else {
      m.speed = Math.min(H.top, m.speed + H.pull * steep * dt);
      // On the steepest of it locked belts slide: the brake slows it and does not stop it.
      const floor = m.grade > H.hold ? H.slide + H.slidePer * (m.grade - H.hold) : 0;
      if (hand.brake > 0.3 && floor > 0 && m.speed < floor) m.speed = Math.min(floor, m.speed + (SNOWCAT_DRIVE.brake + 60) * dt);
      c.slide = Math.min(1, Math.max(0, (m.speed - top) / (H.top - top)));
    }
  } else c.slide = Math.max(0, c.slide - dt * 2);
  const running = m.speed > H.runaway;
  if (running && !c.running) {
    c.runaways++;
    notes.push({ kind: 'runaway', at });
  } else if (!running && c.running && c.blade) notes.push({ kind: 'held', at });
  c.running = running;
  c.topSpeed = Math.max(c.topSpeed, Math.abs(m.speed));

  // The sidehill: across a steep slope the belts let go downhill while they turn. The blade dug in holds most of it.
  const SH = CAT_NIGHT.sidehill;
  const lean = Math.abs(m.sideGrade) - SH.from;
  c.slip = 0;
  if (lean > 0 && Math.abs(m.speed) > 2 && m.status !== 'blocked') {
    const rate = SH.pull * lean * (c.blade ? SH.blade : 1);
    const fall = Math.sign(m.sideGrade);
    const from = { x: m.x, y: m.y };
    const to = { x: m.x - Math.sin(m.heading) * fall * rate * dt, y: m.y + Math.cos(m.heading) * fall * rate * dt };
    const wall = world.confine?.(from, to) ? { kind: 'the edge of the mountain' } : world.solid?.(from, to);
    if (wall) {
      const brink = wall.kind === 'the couloir' || wall.kind === 'a cliff edge' || wall.kind === 'the rim cliffs' || wall.kind === 'rock';
      if (brink && c.up + c.down - c.brinkAt > 3) {
        c.brinks++;
        c.brinkAt = c.up + c.down;
        notes.push({ kind: 'brink', at: from, what: wall.kind });
      }
    } else {
      if (rate > 8 && c.slip === 0) notes.push({ kind: 'slip', at: from });
      m.x = to.x;
      m.y = to.y;
      c.slip = Math.min(1, rate / 40);
    }
  }
  // The windfalls: seen in the lamps, and driven round the tip of one rather than cut out.
  for (const w of c.windfalls) {
    if (w.cleared || w.round) continue;
    const { u, c: across } = windfallFrame(w, { x: m.x, y: m.y });
    if (Math.abs(u) > 500 || Math.abs(across) > 600) continue;
    if (!w.seen && u < 0 && u > -260 && Math.abs(across) < 140) {
      w.seen = true;
      notes.push({ kind: 'windfall', at: { ...w.pos }, id: w.id });
    }
    const side = Math.sign(u) || w.side;
    if (side > 0 && w.side < 0) {
      w.round = true;
      notes.push({ kind: 'round', at: { x: m.x, y: m.y }, id: w.id });
    }
    w.side = side;
  }

  // The rounds of a trunk cut out of the way: the blade shoves them off it.
  for (const w of c.windfalls) {
    if (!w.rounds.length) continue;
    if (pushRounds(w.rounds, { x: m.x, y: m.y }, m.heading, m.speed, dt) > 0) notes.push({ kind: 'rounds', at: { x: m.x, y: m.y }, id: w.id });
  }

  // The blade down on the East Road lays corduroy.
  if (c.leg === 'up' && c.blade && m.speed > 2 && step.moved > 0 && catRoadGap(at) <= B.reach) {
    c.groomed += step.moved;
    const last = c.corduroy[c.corduroy.length - 1];
    if (!last || dist(last, at) >= B.every) {
      c.corduroy.push({ x: m.x, y: m.y });
      if (c.corduroy.length > B.most) c.corduroy.splice(0, c.corduroy.length - B.most);
    }
  }
  return { events: step.events, moved: step.moved, notes };
}

/**
 * What a driver who knows the way does with the sticks: for the scenes, for a hand that asks to be driven, and for
 * the tests. It follows `road`, takes the blade down for a drift or a steep pitch and up for clear going, and
 * never lets the hill have the machine.
 */
export function catPilot(c: CatNightState, m: SnowcatMotion, world: SnowcatWorld, how: { round?: boolean } = {}): { input: SnowcatDriveInput; blade: boolean; stop: boolean } {
  const at = { x: m.x, y: m.y };
  const hit = closestPointOnPolyline(at, c.road);
  const length = polylineLength(c.road);
  const aimAt = Math.min(length, hit.along + 110 + Math.abs(m.speed) * 0.4);
  let aim = pointAlong(c.road, aimAt);
  // A tree down across the way ahead: stop short of it for the saw, or, asked to and where there is a tip to get
  // round, go round it on the open side, uphill of the line it is pulled down to.
  const W = CAT_NIGHT.windfall;
  let ahead: CatWindfall | null = null;
  for (const w of c.windfalls) {
    // A tree down across the way round a band is met on the way round the band.
    if (w.cleared || w.round || w.lane !== undefined) continue;
    const f = windfallFrame(w, at);
    if (f.u > -420 && f.u < 40 && Math.abs(f.c) < 320) ahead = w;
  }
  // Rock and cliff are always driven round: there is nothing else to do with them.
  const round = !!ahead && (!!how.round || ahead.kind === 'rocks' || ahead.kind === 'cliff') && ahead.open < W.wide;
  const band = ahead;
  const lane = band && round ? c.windfalls.find((w) => w.lane === band.id && !w.cleared && !w.round) ?? null : null;
  if (ahead && round) {
    const f = windfallFrame(ahead, at);
    const wide = -(ahead.open + windfallThick(ahead) + CAT_HULL.width / 2 + 46);
    const by = f.u < -200 ? windfallPoint(ahead, wide * Math.min(1, (420 + f.u) / 220)) : windfallPoint(ahead, wide);
    aim = { x: by.x + ahead.along.x * Math.max(f.u + 130, -60), y: by.y + ahead.along.y * Math.max(f.u + 130, -60) };
  }
  const want = Math.atan2(aim.y - m.y, aim.x - m.x);
  let turn = want - m.heading;
  while (turn > Math.PI) turn -= 2 * Math.PI;
  while (turn < -Math.PI) turn += 2 * Math.PI;
  const steer = Math.max(-1, Math.min(1, turn * 2.2));
  // What lies ahead: a drift on the road, or ground falling away.
  const fx = Math.cos(m.heading);
  const fy = Math.sin(m.heading);
  const look = { x: m.x + fx * 150, y: m.y + fy * 150 };
  const fall = (world.heightAt(m.x, m.y) - world.heightAt(look.x, look.y)) / 150;
  const blade = c.leg === 'up' ? true : fall > 0.5 || m.grade > 0.5 || m.speed > 105;
  const end = dist(at, c.road[c.road.length - 1]);
  let throttle = Math.abs(turn) > 1.1 ? 0.25 : end < 160 ? 0.35 : 1;
  const stopAt = ahead && !round ? ahead : lane;
  if (stopAt) {
    // Short of it by the blade, not by the middle of the machine.
    const gap = windfallHullGap(stopAt, at, m.heading);
    if (gap < 30) return { input: { steer, throttle: 0, brake: 1 }, blade, stop: true };
    throttle = Math.min(throttle, 0.25 + gap / 300);
  }
  // Round the tip on the sidehill it goes slowly, the blade dug in; round a cliff band through the trees, slower.
  if (round) return { input: { steer, throttle: Math.min(throttle, ahead?.kind === 'cliff' ? 0.4 : 0.55), brake: 0 }, blade: true, stop: false };
  return { input: { steer, throttle, brake: 0 }, blade, stop: false };
}

/** Where Tomas stands to make cut `i`: on the machine's side of the trunk, just off it. */
export function sawStand(w: CatWindfall, i: number, side: number): Vec {
  const on = windfallPoint(w, w.cuts[i]);
  const off = (CAT_NIGHT.windfall.r + CAT_NIGHT.windfall.stand) * (side || -1);
  return { x: on.x + w.along.x * off, y: on.y + w.along.y * off };
}

/** The first cut Tomas is near enough to make from where he is, if any. */
export function sawMarkNear(w: CatWindfall, side: number, at: Vec): number | null {
  // From whichever side of the trunk he is on: he may have climbed over.
  const mine = Math.sign(windfallFrame(w, at).u) || side;
  for (let i = 0; i < w.cuts.length; i++) if (!w.done[i] && dist(sawStand(w, i, mine), at) <= CAT_NIGHT.windfall.mark) return i;
  return null;
}

/** The uncut mark nearest him on his side of the trunk, to walk to and cut. */
export function nextSawMark(w: CatWindfall, at: Vec): number | null {
  const mine = Math.sign(windfallFrame(w, at).u) || -1;
  let best: number | null = null;
  let near = Infinity;
  for (let i = 0; i < w.cuts.length; i++) {
    if (w.done[i]) continue;
    const d = dist(sawStand(w, i, mine), at);
    if (d < near) {
      near = d;
      best = i;
    }
  }
  return best;
}

/** How far round the machine's box a man on foot keeps: his own width, and a hand off the paint. */
export const CAT_FOOT_PAD = 9;

/** A point in the machine's own frame: `u` forward from the middle of the hull, `v` across it. */
function hullFrame(p: Vec, at: Vec, heading: number): { u: number; v: number } {
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  const dx = p.x - at.x;
  const dy = p.y - at.y;
  return { u: dx * fx + dy * fy, v: -dx * fy + dy * fx };
}

function fromHullFrame(u: number, v: number, at: Vec, heading: number): Vec {
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  return { x: at.x + fx * u - fy * v, y: at.y + fy * u + fx * v };
}

/** Whether a point is inside the machine stood at `at`, blade to hitch and belt to belt, with `pad` round it. */
export function inCatHull(p: Vec, at: Vec, heading: number, pad = CAT_FOOT_PAD): boolean {
  const { u, v } = hullFrame(p, at, heading);
  return Math.abs(u) < CAT_HULL.length / 2 + pad && Math.abs(v) < CAT_HULL.width / 2 + pad;
}

/** The machine is solid to a man on foot: a point inside its box is put back out at the nearest side of it. */
export function outOfCatHull(p: Vec, at: Vec, heading: number, pad = CAT_FOOT_PAD): Vec {
  const { u, v } = hullFrame(p, at, heading);
  const l = CAT_HULL.length / 2 + pad;
  const w = CAT_HULL.width / 2 + pad;
  if (Math.abs(u) >= l || Math.abs(v) >= w) return p;
  // A hair past the side, so that it reads as out however the sum rounds.
  return l - Math.abs(u) < w - Math.abs(v) ? fromHullFrame(Math.sign(u || 1) * (l + 0.01), v, at, heading) : fromHullFrame(u, Math.sign(v || 1) * (w + 0.01), at, heading);
}

/** Where to walk next to get from one side of the machine to the other: straight there, or round the nearest corner of it. */
export function roundCatHull(from: Vec, to: Vec, at: Vec, heading: number): Vec {
  const clear = (a: Vec, b: Vec): boolean => {
    for (let i = 1; i < 24; i++) if (inCatHull({ x: a.x + ((b.x - a.x) * i) / 24, y: a.y + ((b.y - a.y) * i) / 24 }, at, heading, CAT_FOOT_PAD + 2)) return false;
    return true;
  };
  if (clear(from, to)) return to;
  const a = hullFrame(from, at, heading);
  const b = hullFrame(to, at, heading);
  const l = CAT_HULL.length / 2 + CAT_FOOT_PAD + 14;
  const w = CAT_HULL.width / 2 + CAT_FOOT_PAD + 14;
  // Beside the machine and going to its front or back: along the side to the corner. In front or behind and going to
  // a side: across the end to the corner on that side.
  // Stood off a corner he is past the end as well as beside it: then it is across the end, or he would aim at the
  // corner he is already on.
  const beside = Math.abs(a.v) >= CAT_HULL.width / 2 + CAT_FOOT_PAD && Math.abs(a.u) < CAT_HULL.length / 2 + CAT_FOOT_PAD;
  const corner = beside ? fromHullFrame(Math.sign(b.u || 1) * l, Math.sign(a.v || 1) * w, at, heading) : fromHullFrame(Math.sign(a.u || 1) * l, Math.sign(b.v || 1) * w, at, heading);
  if (clear(from, corner)) return corner;
  // Round the other way: along the end he is at first.
  return fromHullFrame(Math.sign(a.u || 1) * l, Math.sign(a.v || 1) * w, at, heading);
}

/** What Tomas does with the saw, for the tests and for a hand that asks: to each cut in turn, then back to the door. */
export function catSawPilot(c: CatNightState, at: Vec): { move: Vec; act: boolean } {
  const saw = c.saw;
  const still = { x: 0, y: 0 };
  if (!saw || saw.at !== null) return { move: still, act: false };
  const w = c.windfalls[saw.windfall];
  const next = w.done.findIndex((d) => !d);
  const target = next >= 0 ? sawStand(w, next, saw.side) : saw.door;
  const reach = (next >= 0 ? CAT_NIGHT.windfall.mark : CAT_NIGHT.windfall.door) * 0.5;
  const gap = dist(at, target);
  if (gap <= reach) return { move: still, act: true };
  // Round the machine's corner, and round any trunk standing between him and it: in the trees off a cliff band they
  // crowd the machine.
  const next2 = wayAround(at, roundCatHull(at, target, saw.cat, saw.heading));
  const to = dist(at, next2) || 1;
  return { move: { x: (next2.x - at.x) / to, y: (next2.y - at.y) / to }, act: false };
}

/** In words, for the panel: what the hill and the snow are doing to the machine. */
export function catWords(c: CatNightState, m: SnowcatMotion | null): string {
  if (!m) return 'Parked, engine running';
  if (c.saw) return c.saw.at !== null ? 'Tomas has the saw in the trunk' : 'Stopped: Tomas is out with the saw';
  // As far off as the saw is offered: the pilot stops with the blade, not the middle of the machine, at the trunk.
  const near = windfallNear(c.windfalls, { x: m.x, y: m.y });
  if (near?.kind === 'tree') return Math.abs(m.speed) < 4 ? 'A tree across the way: send Tomas out (E)' : 'A tree across the way: stop';
  if (near?.kind === 'rocks') return 'Rock across the track: round its end on the Fang side, blade down, nose uphill';
  if (near?.kind === 'cliff') return 'A cliff band across the fall line: round its end through the trees, slowly';
  if (c.tight) return 'Tight in the trees round the cliff band: slow';
  // A runaway first: it is the faster danger, and dropping the blade is the answer to a slip as well.
  if (c.running) return 'Running away! Drop the blade';
  if (c.slip > 0.15) return c.blade ? 'Slipping off the sidehill: steer up it' : 'Slipping off the sidehill: blade down, steer up it';
  if (c.inDrift !== null) return c.blade ? 'Cutting through a drift' : 'Wallowing in a drift: drop the blade';
  if (c.slide > 0.05) return 'The hill has it: blade or brake';
  if (m.grade > CAT_NIGHT.hill.hold && !c.blade && m.speed > 1) return 'Steep: belts will slide, use the blade';
  return c.blade ? (c.leg === 'up' ? 'Blade down, grooming' : 'Blade down, holding the hill') : 'Blade up';
}
