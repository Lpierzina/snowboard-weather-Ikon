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
//
// Nothing here can hurt anyone. The machine cannot roll, cannot go over an edge and is never stuck for good.

import { CAT_ROAD, CAT_ROAD_LINE, catRoadGap } from './cat-road';
import { closestPointOnPolyline, dist, pointInPolygon, polylineLength } from './geometry';
import type { Vec } from './geometry';
import type { SlideSite, Storm } from './point-rescue';
import { stream } from './rng';
import { SNOWCAT_DRIVE, stepSnowcatDrive } from './snowcat-drive';
import type { SnowcatDriveEvent, SnowcatDriveInput, SnowcatMotion, SnowcatWorld } from './snowcat-drive';
import { LANDING_ZONES, WILD_ROUTES, WILD_TERRAIN } from './wild-mountain';
import { cliffMargin, huckMargin } from './wild-hazards';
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
  /** Soft snow off the road, on the groomed road, and on the open snow above the trees. */
  depth: { timber: 0.45, road: 0.08, alpine: 0.2 },
  /** The machine as the rules take it: a circle about its middle. */
  hull: 44,
  /** The air outside at the foot of the mountain and at the end of the storm, in Celsius, wind and all. */
  cold: { from: -14, to: -36 },
  /** Seconds each scene runs when it is not skipped. */
  scenes: { depart: 9, arrive: 6, hunker: 13, dawn: 13, home: 9 },
  /** Squirrels in the timber under the slide: in the way while anyone is under the snow. */
  squirrels: 10,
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
  /** The machine has driven into it with the blade up. */
  hit: boolean;
}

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
  /** 0..1: the snow lying on the machine. */
  snowed: number;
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
    out.push({ id: out.length, s, pos: roadPoint(s), dir: { x: (b.x - a.x) / far, y: (b.y - a.y) / far }, half: rng.range(D.long[0], D.long[1]) / 2, cut: false, hit: false });
  }
  return out;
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
  return {
    leg: 'up', scene: newCatScene('depart'), blade: true, drifts: plantDrifts(seed, attempt), groomed: 0, corduroy: [], driftsCut: 0, wallowed: 0, inDrift: null,
    slide: 0, runaways: 0, running: false, turbo: 0, turboArmed: true, boosts: 0, topSpeed: 0, up: 0, down: 0, road, park, parkHeading: Math.atan2(park.y - last.y, park.x - last.x),
    dark: 1, morning: 0, cold: CAT_NIGHT.cold.from, snowed: 0.15, aboard: [], loading: 0, reached: false, result: null,
  };
}

export function catNightResult(c: CatNightState): CatNightResult {
  return {
    up: c.reached ? c.up : null, down: c.leg === 'done' ? c.down : null, groomed: Math.max(0, Math.min(1, c.groomed / ROAD_LENGTH)),
    driftsCut: c.driftsCut, drifts: c.drifts.length, wallowed: c.wallowed, runaways: c.runaways, topSpeed: c.topSpeed,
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
export function catNightWorld(deposit: () => readonly Vec[] | null, drift: (p: Vec) => boolean): SnowcatWorld {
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
    solid: (from, to, _heading) => {
      if (from.x === to.x && from.y === to.y) return null;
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

export type CatNote = { kind: 'wallow' | 'cut' | 'runaway' | 'held' | 'turbo'; at: Vec; why?: 'away' | 'drift' };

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
      c.driftsCut++;
    }
    c.inDrift = null;
  }
  // A drift driven half through with the blade up and then cut the rest of the way is cut.
  // (Its far end, that is: at the near end the blade has only just met it.)
  if (open && c.blade && alongCatRoad(at) - open.s > open.half - 6) {
    open.cut = true;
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
export function catPilot(c: CatNightState, m: SnowcatMotion, world: SnowcatWorld): { input: SnowcatDriveInput; blade: boolean } {
  const at = { x: m.x, y: m.y };
  const hit = closestPointOnPolyline(at, c.road);
  const length = polylineLength(c.road);
  const aimAt = Math.min(length, hit.along + 110 + Math.abs(m.speed) * 0.4);
  let left = aimAt;
  let aim = c.road[c.road.length - 1];
  for (let i = 0; i < c.road.length - 1; i++) {
    const a = c.road[i];
    const b = c.road[i + 1];
    const d = dist(a, b);
    if (left <= d) { aim = { x: a.x + ((b.x - a.x) * left) / d, y: a.y + ((b.y - a.y) * left) / d }; break; }
    left -= d;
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
  const ahead = c.leg === 'up' && c.drifts.some((d) => !d.cut && dist(d.pos, look) < d.half + 110);
  const fall = (world.heightAt(m.x, m.y) - world.heightAt(look.x, look.y)) / 150;
  const blade = c.leg === 'up' ? true : fall > 0.5 || m.grade > 0.5 || m.speed > 105;
  void ahead;
  const end = dist(at, c.road[c.road.length - 1]);
  const throttle = Math.abs(turn) > 1.1 ? 0.25 : end < 160 ? 0.35 : 1;
  return { input: { steer, throttle, brake: 0 }, blade };
}

/** In words, for the panel: what the hill and the snow are doing to the machine. */
export function catWords(c: CatNightState, m: SnowcatMotion | null): string {
  if (!m) return 'Parked, engine running';
  if (c.inDrift !== null) return c.blade ? 'Cutting through a drift' : 'Wallowing in a drift: drop the blade';
  if (c.running) return 'Running away! Drop the blade';
  if (c.slide > 0.05) return 'The hill has it: blade or brake';
  if (m.grade > CAT_NIGHT.hill.hold && !c.blade && m.speed > 1) return 'Steep: belts will slide, use the blade';
  return c.blade ? (c.leg === 'up' ? 'Blade down, grooming' : 'Blade down, holding the hill') : 'Blade up';
}
