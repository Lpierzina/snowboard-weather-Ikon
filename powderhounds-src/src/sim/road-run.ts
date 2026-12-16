// THE VALLEY ROAD RUN: a call-out by road.
//
// Four riders are down in tree wells in the timber round the Wild Mountain's valley landing site, with no avalanche
// gear. One has a radio and all four have whistles. The helicopter cannot fly, so the Lead and Moxie go on the
// resort's new high-speed snowmobile: about two minutes flat out along the half-plowed valley road. The snowcat
// left when they did and is ten minutes behind, clock running from the moment the sled leaves the resort.
//
// At the landing site it is Moxie's rescue. The timber is full of squirrels, her nose has both, and only the people
// count: a squirrel put up a tree before the fourth person is out of the snow is time thrown away. With all four out
// and the snowcat still on the road, the squirrels are hers. Then the snowcat takes the four, and the two of them
// ride the road home.
//
// Pure rules: no Phaser, no DOM. The road itself is in valley-road.ts; the finding and digging are point-rescue's.

import type { Vec } from './geometry';
import { add, dist, normalize, scale, sub } from './geometry';
import { NO_SENSE, RIDERS, newRescuer, stormAt, type PointState, type PointWorld, type SignalKind, type SlideSite, type Victim, type VictimTell } from './point-rescue';
import { stream } from './rng';

export const ROAD_RUN = {
  /** From the sled leaving the resort to the snowcat pulling in at the landing site. */
  seconds: 600,
  /** Seconds each scene runs when it is not skipped. */
  scenes: { depart: 8, arrive: 7, snowcat: 10, home: 8 },
  /** A sled that has crashed, tipped or bogged is back on the road, stopped, after this long. */
  reset: 2.4,
  /**
   * Moxie on the back: a crash at `speed` or more throws her off. She is `off` seconds getting back on (the sled is
   * stood up by then), thrown `far` from it, and after `falls` of them she will not ride it again: the day is over,
   * `sulk` seconds after the last.
   */
  toss: { speed: 150, falls: 3, off: 3.2, far: 52, chase: 3 },
  /**
   * The squirrels that live along the road: how many, how far ahead of the sled one is frightened (and how much
   * further for each unit of speed), how far to the side, how far behind the sled one comes down out of its tree,
   * and the ones that sit out on the road: seconds between them, and how far ahead of the sled they are put.
   */
  critters: { population: 170, reach: 130, perSpeed: 0.85, side: 190, down: 700, dart: { every: [2.2, 5.5] as const, ahead: [520, 940] as const, least: 60 } },
  /** How near each end of the road counts as there. */
  arrive: 340,
  /** Pulling in: the sled is stopped this far short of the road's end, slowing no harder than this. */
  stop: 60,
  slowing: 190,
  wells: {
    /** How far from the landing site the four are, from and to, and no two nearer each other than `apart`. */
    from: 240,
    to: 620,
    apart: 170,
    /** How far apart the rows Moxie quarters on her own are, and the points along each. */
    rows: 125,
    /** How far from its trunk a well's rider lies. */
    off: 19,
    /** A tree well is loose snow, not set debris: against an ordinary burial, a short dig. */
    depth: [0.78, 1],
    /**
     * How many of the four have something showing above the snow, and from how far off it is seen for what it is, in
     * clear air: less as the snow comes in. Whoever sees it, the Lead or Moxie, the place is marked.
     */
    tells: 2,
    see: 95,
  },
  /** How much of a ten-minute storm's worth of weather there is by the end: it snows, and no worse. */
  weather: 0.3,
  /** Squirrels in the timber round the wells. */
  squirrels: 16,
  /** A squirrel's scent has to beat a person's by this much before it is the one her nose reports. */
  mask: 1.1,
  /** With less than this left when the fourth is out, there is no bonus: the snowcat is in sight. */
  bonusLeast: 20,
} as const;

export type RoadSceneId = keyof typeof ROAD_RUN.scenes;

export interface RoadScene {
  id: RoadSceneId;
  /** Seconds in, and how long it runs. */
  t: number;
  of: number;
  title: string;
  lines: string[];
}

export const SCENE_WORDS: Record<RoadSceneId, { title: string; lines: string[] }> = {
  depart: {
    title: 'The Valley Road',
    lines: ['Four riders down in tree wells at the foot of the Wild Mountain. The helicopter is grounded.', 'The snowcat is ten minutes out. The new sled is two.'],
  },
  arrive: {
    title: 'Wild Mountain · Valley Pickup',
    lines: ['No transceivers under that snow. One radio, four whistles, and a timber full of squirrels.', 'Moxie takes point.'],
  },
  snowcat: {
    title: 'Ten Minutes',
    lines: ['The snowcat is in. Everyone who is out of the snow goes down the road in the warm.'],
  },
  home: {
    title: 'The Resort',
    lines: ['Home.'],
  },
};

export interface RoadCat {
  pos: Vec;
  facing: Vec;
  /** 0..1 of its drive up to the landing site. */
  k: number;
}

export interface RoadResult {
  /** Seconds on the road out and back. */
  out: number;
  back: number | null;
  /** Times the sled left the ground on the way out, and times it had to be put back on the road, both ways. */
  flights: number;
  resets: number;
  topSpeed: number;
  /** Squirrels Moxie put up trees while there were still people under the snow, and after. */
  distracted: number;
  bonus: number;
  /** Times Moxie was thrown off the sled, and the squirrel breaks she took for it. */
  falls: number;
  breaks: number;
}

export interface RoadState {
  /** Which way the sled is going, when it is going. */
  leg: 'out' | 'rescue' | 'back' | 'done';
  scene: RoadScene | null;
  /** How far along the road the sled is, and the road's length. */
  s: number;
  of: number;
  speed: number;
  /** How hard the sled is gaining speed (or losing it, below zero), smoothed: world units a second each second. */
  accel: number;
  airborne: boolean;
  /** Seconds the sled has been down (crashed, tipped, bogged) this time. */
  down: number;
  out: number;
  back: number;
  flights: number;
  resets: number;
  topSpeed: number;
  distracted: number;
  /** The snowcat at the landing site, once it is on the mountain. */
  cat: RoadCat | null;
  /** Where the sled is left at the landing site. */
  parked: Vec;
  result: RoadResult | null;
  /** Times a crash has thrown Moxie off the back of the sled. */
  falls: number;
  /** She is off the sled now: seconds since she was thrown, where from and where she came down. */
  thrown: { t: number; from: Vec; to: Vec } | null;
  /** Every time she has been thrown today; `falls` goes back to none after a squirrel break. */
  tossed: number;
  /**
   * After the last fall she will not get back on until she has had her squirrels: how many she has put up a tree,
   * how many she wants, and the seconds it has cost. Null while she is riding or on her way back.
   */
  chase: { treed: number; need: number; t: number } | null;
  breaks: number;
  /** Through a hole in the trestle: seconds since, which short cut, and where it went through. Null on its runners. */
  fell: { t: number; cut: number; at: Vec } | null;
  /** Times it has gone through one. */
  plunges: number;
  /** The throttle the sled is being given, 0..1: for its sound. */
  throttle: number;
  /** 0..1: how much of the sled's overboost is in, after the throttle has been held wide open. */
  over: number;
}

export function newScene(id: RoadSceneId): RoadScene {
  return { id, t: 0, of: ROAD_RUN.scenes[id], title: SCENE_WORDS[id].title, lines: [...SCENE_WORDS[id].lines] };
}

export function newRoadState(length: number, start: number, parked: Vec): RoadState {
  return {
    leg: 'out', scene: newScene('depart'), s: start, of: length, speed: 0, accel: 0, airborne: false, down: 0, out: 0, back: 0, flights: 0, resets: 0, topSpeed: 0, distracted: 0,
    cat: null, parked: { ...parked }, result: null, falls: 0, thrown: null, tossed: 0, chase: null, breaks: 0, fell: null, plunges: 0, throttle: 0, over: 0,
  };
}

/** The weather a road run has `seconds` in: snowing, a little harder by the end, never the storm of a slide day. */
export function roadWeather(seconds: number): ReturnType<typeof stormAt> {
  return stormAt(seconds * ROAD_RUN.weather);
}

/** Today all four have whistles, and Rafe has the radio as well. */
const SIGNALS_TODAY: readonly SignalKind[] = ['radio', 'whistle', 'whistle', 'whistle'];

/**
 * The trees the four went into: `trees` are the trunks round the landing site, and four of them are drawn, none
 * near another, each with open snow on one side of it for someone to lie under.
 */
export function plantWells(seed: string, attempt: number, lz: Vec, trees: readonly Vec[], world: PointWorld): Victim[] {
  const rng = stream(seed.trim().toUpperCase(), `road-wells-${attempt}`);
  const W = ROAD_RUN.wells;
  const spots: { tree: Vec; at: Vec }[] = [];
  const pool = trees.filter((t) => dist(t, lz) >= W.from && dist(t, lz) <= W.to).map((t) => ({ t, roll: rng.next() })).sort((a, b) => a.roll - b.roll);
  for (let apart: number = W.apart; spots.length < RIDERS.length && apart >= 60; apart -= 40) {
    for (const { t } of pool) {
      if (spots.length >= RIDERS.length) break;
      if (spots.some((q) => dist(q.tree, t) < apart)) continue;
      // Downhill of the trunk first: that is the side a rider comes at it from.
      const fall = world.slope(t).fall;
      const sides = [fall, { x: fall.y, y: -fall.x }, { x: -fall.y, y: fall.x }, { x: -fall.x, y: -fall.y }];
      const at = sides.map((d) => add(t, scale(normalize(d.x || d.y ? d : { x: 0, y: 1 }), W.off))).find((p) => world.open(p));
      if (at) spots.push({ tree: t, at });
    }
  }
  // A mountain with no timber by its landing site has them in the open snow round it instead.
  for (let i = spots.length; i < RIDERS.length; i++) {
    const a = (i / RIDERS.length) * Math.PI * 2 + 0.6;
    const at = add(lz, { x: Math.cos(a) * W.from, y: Math.sin(a) * W.from });
    spots.push({ tree: at, at });
  }
  const who = RIDERS.map((_, i) => i);
  for (let i = who.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [who[i], who[j]] = [who[j], who[i]];
  }
  // Who left something showing, and what: drawn after everything else, so where the four lie is as it was.
  const tells = stream(seed.trim().toUpperCase(), `road-tells-${attempt}`);
  const order = RIDERS.map((_, i) => ({ i, roll: tells.next() })).sort((a, b) => a.roll - b.roll).slice(0, W.tells).map((o) => o.i);
  const kinds: VictimTell[] = ['skis', 'hand', 'board'];
  const first = Math.floor(tells.next() * kinds.length);
  const tellOf = (id: number): VictimTell | null => (order.includes(id) ? kinds[(first + order.indexOf(id)) % kinds.length] : null);
  return RIDERS.map((r, id) => {
    const at = spots[who[id]].at;
    return {
      tell: tellOf(id),
      id, name: r.name, signal: SIGNALS_TODAY[id], outfit: r.outfit, pos: { ...at }, hole: { ...at }, depth: rng.range(W.depth[0], W.depth[1]), status: 'buried', foundBy: null,
      foundAt: null, outAt: null, savedAt: null, dig: 0, pack: 0, dug: { people: 0, moxie: false }, by: null, helper: null, nextSignal: rng.range(1.5, 6), signals: 0, heardHer: false,
    };
  });
}

/** The ground the search is over, in the shape a slide's is given in: no debris, a landing site, rows to quarter. */
export function wellSite(lz: Vec, victims: readonly Victim[], world: PointWorld): SlideSite {
  const xs = victims.map((v) => v.hole.x);
  const ys = victims.map((v) => v.hole.y);
  const x0 = Math.min(lz.x, ...xs) - 40, x1 = Math.max(lz.x, ...xs) + 40;
  const y0 = Math.min(lz.y, ...ys) - 40, y1 = Math.max(lz.y, ...ys) + 40;
  const centre = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  const casts: Vec[] = [];
  // Rows close enough that a nose-down dog on one has whatever lies between it and the next.
  const rows = Math.max(3, Math.round((y1 - y0) / ROAD_RUN.wells.rows));
  const cols = Math.max(2, Math.round((x1 - x0) / ROAD_RUN.wells.rows));
  for (let i = 0; i <= rows; i++) {
    const y = y1 - ((y1 - y0) * i) / rows;
    const row = Array.from({ length: cols + 1 }, (_, j) => ({ x: x0 + ((x1 - x0) * j) / cols, y }));
    for (const p of i % 2 ? row.reverse() : row) {
      // A point in a trunk is moved to the nearest open snow beside it, not dropped: the wells are where the trees are.
      const at = world.open(p) ? p : [35, 70].flatMap((r) => Array.from({ length: 8 }, (_, k) => ({ x: p.x + Math.cos((k * Math.PI) / 4) * r, y: p.y + Math.sin((k * Math.PI) / 4) * r }))).find((q) => world.open(q));
      if (at) casts.push(at);
    }
  }
  if (!casts.length) casts.push({ ...centre });
  return {
    index: 0, sector: 'centre', where: 'the timber round the Valley Pickup', crown: { ...lz }, toe: { ...lz }, line: [{ ...lz }, { ...lz }], half: [0, 0], outline: [], deposit: [], crownLine: [],
    centre, lz: { ...lz }, casts,
  };
}

/** The rescue at the foot of the mountain, before anyone is there: the clock starts with the sled, not here. */
export function newWellsState(seed: string, attempt: number, world: PointWorld, lz: Vec, trees: readonly Vec[]): PointState {
  const victims = plantWells(seed, attempt, lz, trees, world);
  return {
    attempt, site: wellSite(lz, victims, world), phase: 'standby', seconds: 0, left: ROAD_RUN.seconds, allOutAt: null, bonus: null, calledOff: false, wrapping: 0, storm: roadWeather(0),
    spotted: true, inSight: false, spottedBy: null, spottedAt: null, victims,
    rescuers: { lead: newRescuer('lead', lz), tomas: newRescuer('tomas', lz) },
    sense: { ...NO_SENSE }, leadHears: null, lift: { phase: 'pad', carrying: null, timer: 0, flown: 0 }, saved: 0, result: null, wells: true,
  };
}

/** The line the squirrels live along: from tree to tree round the wells, so they are wherever the search is. */
export function wellsLine(state: PointState): Vec[] {
  const lz = state.site.lz;
  const pts = state.victims.map((v) => v.hole).sort((a, b) => Math.atan2(a.y - lz.y, a.x - lz.x) - Math.atan2(b.y - lz.y, b.x - lz.x));
  return pts.length > 1 ? [...pts, pts[0]] : [lz, add(lz, { x: 200, y: 0 })];
}

/** The snowcat's drive in: up from the foot of the map to beside the landing site. */
export function catPath(lz: Vec, bottom: number): { from: Vec; to: Vec } {
  const to = add(lz, { x: 78, y: 46 });
  return { from: { x: to.x + 60, y: Math.min(bottom, to.y + 420) }, to };
}

export function catAt(path: { from: Vec; to: Vec }, k: number): RoadCat {
  const e = 1 - (1 - Math.min(1, Math.max(0, k))) ** 2;
  const pos = add(path.from, scale(sub(path.to, path.from), e));
  return { pos, facing: normalize(sub(path.to, path.from)), k: Math.min(1, Math.max(0, k)) };
}
