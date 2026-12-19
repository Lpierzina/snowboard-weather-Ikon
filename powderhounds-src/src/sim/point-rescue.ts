// MOXIE TAKES POINT: an avalanche rescue on the Wild Mountain, with Moxie out in front.
//
// Late afternoon, and the snow is coming in hard. Four snowboarders went up the Wild Mountain with no guide and no
// avalanche gear, and a slide just above the tree line has buried all four. One has a radio, two have whistles and
// one can only shout. With no transceivers to listen for, nobody on two legs can find a person under the snow.
// Moxie can: she smells them, and she hears a whistle or a voice from several times as far off as the Lead or
// Tomas does. So she takes point. She finds; the Lead and Tomas dig where she marks, pack each one onto a rescue
// sled (they have one each) and tow them to the landing site beside the debris, and the helicopter lifts them out
// one at a time.
//
// There are ten minutes from the moment the aircraft comes over the mountain, and the first thing to find is the
// slide itself, from the air. The snow falls harder all the way through: scent and sound carry less and less far,
// and when the ten minutes are gone the weather shuts the mountain and the search is called off.
//
// Where the slide ran and where the four lie under it is different every time the rescue is played.
//
// Pure rules: no Phaser, no DOM. The mountain is asked through `PointWorld`, so the rules never know which one it is.

import type { Vec } from './geometry';
import { add, clamp, dist, normalize, pointInPolygon, scale, smoothstep, sub } from './geometry';
import { stream } from './rng';

export type SignalKind = 'radio' | 'whistle' | 'voice';
export const SIGNALS: Record<SignalKind, { name: string; has: string; heard: string }> = {
  radio: { name: 'Radio', has: 'has the radio', heard: 'Radio crackle' },
  whistle: { name: 'Whistle', has: 'has a whistle', heard: 'Whistle' },
  voice: { name: 'Voice', has: 'can only shout', heard: 'Shouting' },
};

export const POINT = {
  /** The time there is, from the aircraft coming over the mountain to the weather shutting it. */
  seconds: 600,
  /** After the call, a dig already under way may be finished: this long and no longer. */
  overtime: 60,
  /** The hour the aircraft comes over the mountain, and how many hours of the day a game second is. */
  hour: 16.25,
  hoursPerSecond: 1 / 1200,
  slide: {
    /** How far above the trees the debris stopped, and how long the path above it is. */
    toeAbove: 110,
    length: [1000, 1300],
    /** Half the deposit's width at its widest. */
    wide: [190, 240],
    /** The share of the path, from the crown down, where nothing was left: below it is the deposit. */
    track: 0.38,
    /** No two of them lie nearer each other than this. */
    apart: 150,
    /** How far apart the rows are when the deposit is quartered. */
    row: 80,
  },
  scent: {
    /** How far a buried person carries on the air to a dog with her head up, and with her nose down. */
    air: 60,
    nose: 165,
    /** A scent this strong has a direction to it; fainter, it is only there. */
    point: 0.45,
    /** Right over them: this close, nose down, she can dig. */
    pin: 30,
    /** The air drains downhill and takes a far scent with it: how far below its source it seems to lie. */
    drift: 40,
  },
  hear: {
    /** How far each carries to Moxie in still air. */
    whistle: 300,
    voice: 150,
    radio: 110,
    /** Head up, ears pricked, she hears this much further than with her nose in the snow. */
    up: 1.45,
    /** The share of that a person's ears are good for. */
    people: 0.2,
    /** Seconds between one and the next, from and to. */
    every: { whistle: [4.5, 7.5], voice: [7, 11], radio: [6, 9] },
      /** How long a sound she heard still points the way. */
    hold: 5,
  },
  /**
   * In the tree wells, whoever is out of the snow says where they last saw a friend riding: a circle this wide with
   * the friend somewhere in it, no further from its middle than `off` of its radius.
   */
  hint: { radius: 110, off: [0.25, 0.65] },
  /** From the air: how far off Moxie can pick the debris out, and how near the crew have to be to see it for themselves. */
  spot: { bark: 620, crew: 240, behind: 1.7 },
  /** The air search: how far along the tree line from the slide the aircraft comes in, from and to, and how high above the trees it flies. */
  sweep: { lead: [1700, 2900], above: 330 },
  dig: {
    /** Seconds for one pair of hands to reach someone at an ordinary depth. */
    solo: 100,
    /** What a second pair of hands adds to the first, and what Moxie's paws do: on her own, or beside a digger. */
    second: 0.7,
    paws: 0.5,
    /** Under the player's own hands the Lead digs this much harder than when left to it. */
    played: 1.25,
    /** How near the hole a digger has to stand. */
    reach: 40,
    beat: 0.4,
  },
  /** Seconds to wrap someone and strap them into a sled. */
  pack: 6,
  /** On foot on the debris, free and hauling a loaded sled, in world units a second. */
  walk: 88,
  tow: 36,
  /** Near enough to the landing site to hand over. */
  site: 62,
  /** Seconds at the aircraft's door, and at the aid tent in the valley. */
  load: 4,
  unload: 3.5,
  moxie: {
    /** Working on her own: how near she noses in before she digs, and how long she digs before it is a find. */
    pin: 15,
    dig: 3,
    /** Played, stood still at a place already marked: this long and she starts digging it without being asked. */
    settle: 0.7,
    /** How far ahead of herself she is sent while she searches: it sets her pace. */
    reach: 38,
  },
  /**
   * With all four aboard and weather still to spare, the aircraft runs the last of them down on its own and Moxie
   * has the squirrels in the timber under the slide until the storm shuts the mountain. With less of the clock
   * than `least` left there is no time for it and everyone goes out together. `population` squirrels live there,
   * their trees along a line that starts `below` the toe, runs `wide` either side of it and dips `deep` into the
   * timber. Whoever is played ends it early by going further than `away` from the landing site and coming back
   * within `back` of it with the aircraft down. The last `warn` seconds are called on the radio.
   */
  bonus: { least: 40, population: 26, below: 300, wide: 440, deep: 300, away: 230, back: 95, warn: 60 },
} as const;

/** The four of them. Rafe got through on the radio; who lies where under the debris changes every time. */
export const RIDERS: readonly { name: string; signal: SignalKind; outfit: number }[] = [
  { name: 'Rafe', signal: 'radio', outfit: 3 },
  { name: 'Juno', signal: 'whistle', outfit: 6 },
  { name: 'Milo', signal: 'whistle', outfit: 0 },
  { name: 'Tess', signal: 'voice', outfit: 4 },
];

// --- the mountain -------------------------------------------------------------------

/** What the rules ask of the mountain. */
export interface PointWorld {
  readonly bounds: { minX: number; maxX: number; minY: number; maxY: number };
  /** Trees grow below this. */
  treeline(x: number): number;
  /** Which way is downhill, and how steep. */
  slope(p: Vec): { fall: Vec; pitch: number };
  /** Snow a person can stand and dig on: off rock, away from a cliff's edge, clear of trunks. */
  open(p: Vec): boolean;
  /** Open snow with nothing standing within `margin`: somewhere a helicopter's disc fits. */
  clear(p: Vec, margin: number): boolean;
  /** One step on foot from `from` toward `to`, no further than `far`, round whatever is in the way. */
  walk(from: Vec, to: Vec, far: number): Vec;
  /** The place in a guide's words. */
  where(p: Vec): string;
}

export type Sector = 'west' | 'centre' | 'east';

export interface SlideSite {
  /** Its place among the mountain's slide paths. */
  index: number;
  sector: Sector;
  where: string;
  crown: Vec;
  toe: Vec;
  /** The path's middle, crown to toe, and half its width at each point. */
  line: Vec[];
  half: number[];
  outline: Vec[];
  /** Where the snow stopped and piled up: the only ground anyone can be under. */
  deposit: Vec[];
  /** The fracture across the top. */
  crownLine: Vec[];
  /** The middle of the deposit: what is looked for from the air. */
  centre: Vec;
  /** Open ground beside the toe where the aircraft can put its skids down. */
  lz: Vec;
  /** Rows across the deposit, from the toe up: how a dog with nothing on the air quarters it. */
  casts: Vec[];
}

const SECTOR_WORDS: Record<Sector, string> = { west: 'the west side', centre: 'the middle of the mountain', east: 'the east side' };

export function sectorOf(x: number, world: PointWorld): Sector {
  const k = (x - world.bounds.minX) / (world.bounds.maxX - world.bounds.minX);
  return k < 0.34 ? 'west' : k < 0.67 ? 'centre' : 'east';
}

export function sectorWords(sector: Sector): string {
  return SECTOR_WORDS[sector];
}

const inside = (world: PointWorld, p: Vec, margin: number): boolean => {
  const b = world.bounds;
  return p.x > b.minX + margin && p.x < b.maxX - margin && p.y > b.minY + margin && p.y < b.maxY - margin;
};

/** Up the fall line from the toe, as the slide came down it: crown first. Null where the ground will not have it. */
function tracePath(world: PointWorld, toe: Vec, far: number): Vec[] | null {
  const step = 30;
  const pts: Vec[] = [toe];
  let p = toe;
  for (let gone = 0; gone < far; gone += step) {
    const f = world.slope(p).fall;
    // Against the fall line, and always up the mountain, whatever a roll in the ground says.
    const up = normalize({ x: -f.x, y: Math.min(-0.4, -f.y) });
    p = add(p, scale(up, step));
    if (!inside(world, p, 150) || !world.open(p)) return null;
    pts.push(p);
  }
  return pts.reverse();
}

/** Half the slide's width a share `t` of the way from the crown to the toe: the slab, the track, the fan, the rounded toe. */
function halfAt(t: number, wide: number): number {
  const slab = 80 - 32 * smoothstep(0, 0.22, t);
  const fan = (wide - 48) * smoothstep(0.3, 0.78, t);
  const lobe = t > 0.86 ? Math.sqrt(Math.max(0, 1 - ((t - 0.86) / 0.14) ** 2)) : 1;
  return (slab + fan) * (0.22 + 0.78 * lobe);
}

function across(line: readonly Vec[], i: number): Vec {
  const a = line[Math.max(0, i - 1)];
  const b = line[Math.min(line.length - 1, i + 1)];
  const along = normalize(sub(b, a));
  return { x: -along.y, y: along.x };
}

/** A point of the slide: a share `t` down its length and `u` (-1..1) across its width. */
export function slidePoint(site: SlideSite, t: number, u: number): Vec {
  const f = clamp(t, 0, 1) * (site.line.length - 1);
  const i = Math.min(site.line.length - 2, Math.floor(f));
  const k = f - i;
  const mid = { x: site.line[i].x + (site.line[i + 1].x - site.line[i].x) * k, y: site.line[i].y + (site.line[i + 1].y - site.line[i].y) * k };
  const half = site.half[i] + (site.half[i + 1] - site.half[i]) * k;
  return add(mid, scale(across(site.line, k < 0.5 ? i : i + 1), u * half));
}

function buildSite(world: PointWorld, index: number, x: number): SlideSite | null {
  return slideSiteAt(world, index, { x, y: world.treeline(x) - POINT.slide.toeAbove });
}

/** The slide path that stops at `toe`, if the ground above it can carry one: the same rules as every path on the mountain. */
export function slideSiteAt(world: PointWorld, index: number, toe: Vec): SlideSite | null {
  const rng = stream('wild-slide-paths', `path-${index}`);
  const x = toe.x;
  if (!inside(world, toe, 220) || !world.open(toe)) return null;
  const line = tracePath(world, toe, rng.range(POINT.slide.length[0], POINT.slide.length[1]));
  if (!line) return null;
  const wide = rng.range(POINT.slide.wide[0], POINT.slide.wide[1]);
  const n = line.length;
  const half = line.map((_, i) => halfAt(i / (n - 1), wide));
  const left = line.map((p, i) => add(p, scale(across(line, i), half[i])));
  const right = line.map((p, i) => add(p, scale(across(line, i), -half[i])));
  const from = Math.round(POINT.slide.track * (n - 1));
  const deposit = [...left.slice(from), ...right.slice(from).reverse()];
  // The deposit has to be ground people can lie under and be dug from: on the map, and all but a little of it open.
  if (deposit.some((p) => !inside(world, p, 40))) return null;
  if (deposit.filter((p) => !world.open(p)).length > deposit.length * 0.2) return null;
  if (deposit.some((p) => p.y > world.treeline(p.x) - 30)) return null;
  // Somewhere beside the toe to land: the flattest open ground on either side, still above the trees.
  const down = normalize(sub(line[n - 1], line[n - 3]));
  const side = { x: -down.y, y: down.x };
  let lz: Vec | null = null;
  let flattest = Infinity;
  for (const s of [-1, 1]) {
    for (const out of [wide + 95, wide + 150, wide + 210]) {
      for (const up of [150, 70, 0]) {
        const p = add(add(toe, scale(side, s * out)), scale(down, -up));
        if (!inside(world, p, 160) || !world.clear(p, 75) || !world.open(p) || p.y > world.treeline(p.x) - 90) continue;
        const pitch = world.slope(p).pitch + out * 0.0004;
        if (pitch < flattest) {
          flattest = pitch;
          lz = p;
        }
      }
    }
  }
  if (!lz) return null;
  const crownLine: Vec[] = [];
  for (let k = -1; k <= 1.001; k += 0.25) {
    // A fracture is never a ruled line: it steps across the slope.
    const jag = (Math.round((k + 1) * 4) % 2 ? 9 : -6) + rng.range(-5, 5);
    crownLine.push(add(add(line[0], scale(across(line, 0), k * half[0] * 1.08)), scale(down, jag)));
  }
  const site: SlideSite = {
    index, sector: sectorOf(x, world), where: world.where(toe), crown: line[0], toe, line, half, outline: [...left, ...right.reverse()], deposit, crownLine,
    centre: { x: 0, y: 0 }, lz, casts: [],
  };
  site.centre = slidePoint(site, 0.7, 0);
  // Rows across the deposit from the toe up, each walked the other way from the last.
  const top = POINT.slide.track + 0.05;
  const far = (n - 1) * 30;
  const rows = Math.max(4, Math.round(((0.97 - top) * far) / POINT.slide.row));
  for (let i = 0; i <= rows; i++) {
    const t = 0.97 - ((0.97 - top) * i) / rows;
    const side = i % 2 ? 1 : -1;
    site.casts.push(slidePoint(site, t, -side * 0.72), slidePoint(site, t, 0), slidePoint(site, t, side * 0.72));
  }
  return site;
}

const SITE_CACHE = new WeakMap<PointWorld, SlideSite[]>();

/** Every slide path the mountain has: every stretch of open snow just above the trees that could run and bury someone. */
export function slideSites(world: PointWorld): SlideSite[] {
  const had = SITE_CACHE.get(world);
  if (had) return had;
  const out: SlideSite[] = [];
  const b = world.bounds;
  for (let x = b.minX + 300, i = 0; x <= b.maxX - 300; x += 120, i++) {
    const site = buildSite(world, i, x);
    if (site) out.push(site);
  }
  SITE_CACHE.set(world, out);
  return out;
}

/**
 * The order a seed plays the slide paths in: never the same place twice running, and never the one next door either
 * while there is anywhere else to go.
 */
export function siteOrder(seed: string, world: PointWorld): SlideSite[] {
  const all = [...slideSites(world)];
  const rng = stream(seed.trim().toUpperCase(), 'point-sites');
  const order: SlideSite[] = [];
  let last: SlideSite | null = null;
  while (all.length) {
    const lastX: number | null = last ? last.toe.x : null;
    const far: SlideSite[] = lastX === null ? all : all.filter((s) => Math.abs(s.toe.x - lastX) >= 600);
    const from: SlideSite[] = far.length ? far : all;
    const next: SlideSite = from[Math.floor(rng.next() * from.length)];
    all.splice(all.indexOf(next), 1);
    order.push(next);
    last = next;
  }
  return order;
}

/** Where the slide ran on play number `attempt` of a seed. */
export function pointSite(seed: string, attempt: number, world: PointWorld): SlideSite {
  const order = siteOrder(seed, world);
  if (!order.length) throw new Error('No slide path on this mountain');
  return order[((Math.floor(attempt) % order.length) + order.length) % order.length];
}

// --- the four -----------------------------------------------------------------------

/**
 * - `buried`: under the debris, and nobody knows where.
 * - `found`: Moxie has marked the place. Nobody is digging yet.
 * - `digging`: someone is.
 * - `out`: out of the snow, being wrapped and strapped into a sled.
 * - `sled`: on a sled, on the way to the landing site.
 * - `staged`: at the landing site, waiting for the aircraft.
 * - `saved`: aboard the aircraft.
 * - `lost`: still under the snow when the search was called off.
 */
export type VictimStatus = 'buried' | 'found' | 'digging' | 'out' | 'sled' | 'staged' | 'saved' | 'lost';
export type RescuerId = 'lead' | 'tomas';
/** What is left showing of someone head down in a tree well: a mitt, the tails of their skis, the end of a board. */
export type VictimTell = 'hand' | 'skis' | 'board' | 'lights';
export const TELL_WORDS: Record<VictimTell, string> = { hand: 'A mitt showing above the snow', skis: 'Ski tails sticking out of the snow', board: 'The end of a snowboard sticking out of the snow', lights: 'Hazard lights blinking up through the snow' };

export interface Victim {
  id: number;
  name: string;
  signal: SignalKind;
  outfit: number;
  /** Where they are: under the snow until dug out, then wherever they have been taken. */
  pos: Vec;
  /** Where they were buried: the mark stays there. */
  hole: Vec;
  /** How deep, against an ordinary burial: what a dig takes is in proportion. */
  depth: number;
  status: VictimStatus;
  /** Who found them: Moxie's nose, or somebody's eyes on what was left sticking out of the snow. */
  foundBy: 'moxie' | 'sight' | null;
  /** A tree well is not a slide: some of whoever went in one leave something showing above the snow. */
  tell?: VictimTell | null;
  /** A car under the snow (night-road.ts), not a person: which one, and who is in it. Dug down to, they are all out at once. */
  car?: { kind: number; people: string[] };
  foundAt: number | null;
  outAt: number | null;
  savedAt: number | null;
  /** 0..1 of the dig, and of the packing. */
  dig: number;
  pack: number;
  /** Who was at the hole on the last tick anyone dug. */
  dug: { people: number; moxie: boolean };
  /** Whose they are to dig out and sled, and who is helping. */
  by: RescuerId | null;
  helper: RescuerId | null;
  /** The rescue clock at their next whistle, shout or crackle, and how many there have been. */
  nextSignal: number;
  signals: number;
  /** The one with the radio has said he can hear her. */
  heardHer: boolean;
}

/** Where the four lie on play `attempt`: spread down the deposit, never side by side, in an order nobody can guess. */
export function plantVictims(seed: string, attempt: number, site: SlideSite, world: PointWorld): Victim[] {
  const rng = stream(seed.trim().toUpperCase(), `point-victims-${attempt}`);
  const spots: Vec[] = [];
  const from = POINT.slide.track + 0.08;
  const band = (0.95 - from) / RIDERS.length;
  for (let i = 0; i < RIDERS.length; i++) {
    let best: Vec | null = null;
    for (let tries = 0; tries < 40 && !best; tries++) {
      const p = slidePoint(site, from + (i + rng.next()) * band, rng.range(-0.7, 0.7));
      if (world.open(p) && pointInPolygon(p, site.deposit) && spots.every((q) => dist(p, q) >= POINT.slide.apart)) best = p;
    }
    spots.push(best ?? slidePoint(site, from + (i + 0.5) * band, 0));
  }
  // Who is under which is drawn separately from where the places are.
  const who = RIDERS.map((_, i) => i);
  for (let i = who.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [who[i], who[j]] = [who[j], who[i]];
  }
  return RIDERS.map((r, id) => {
    const at = spots[who[id]];
    return {
      id, name: r.name, signal: r.signal, outfit: r.outfit, pos: { ...at }, hole: { ...at }, depth: rng.range(0.85, 1.25), status: 'buried', foundBy: null,
      foundAt: null, outAt: null, savedAt: null, dig: 0, pack: 0, dug: { people: 0, moxie: false }, by: null, helper: null, nextSignal: rng.range(1.5, 6), signals: 0, heardHer: false,
    };
  });
}

// --- the storm ----------------------------------------------------------------------

export interface Storm {
  /** 0 as the aircraft comes over the mountain, 1 when the weather shuts it. */
  k: number;
  /** 0..1: how hard it is snowing. */
  snow: number;
  /** The share of a scent's or a sound's still-air reach that is left. */
  sense: number;
  /** 0..1: how far the eye carries. */
  sight: number;
  windKmh: number;
}

/** The weather `seconds` into the rescue: it only ever gets worse. */
export function stormAt(seconds: number): Storm {
  const k = clamp(seconds / POINT.seconds, 0, 1);
  return { k, snow: 0.5 + 0.5 * k ** 1.15, sense: 1 - 0.72 * k ** 1.25, sight: 0.84 - 0.37 * k, windKmh: 22 + 26 * k };
}

/** In words, for the panel and the radio. */
export function stormWords(storm: Storm): string {
  return storm.k >= 1 ? 'Whiteout' : storm.k > 0.8 ? 'Near whiteout' : storm.k > 0.55 ? 'Very heavy snow' : storm.k > 0.25 ? 'Heavy snow' : 'Snowing hard';
}

// --- what Moxie has ----------------------------------------------------------------

export interface PointSense {
  /** 0..1: the scent of whoever is nearest under the snow. */
  scent: number;
  /** Whose it is. */
  id: number | null;
  /** Which way it lies, once it is strong enough to tell. */
  toward: Vec | null;
  distance: number | null;
  /** Right over them. */
  under: boolean;
  /** The last whistle, shout or crackle she heard, while it still points anywhere. */
  heard: { kind: SignalKind; id: number; toward: Vec; loud: number; age: number } | null;
}

export const NO_SENSE: PointSense = { scent: 0, id: null, toward: null, distance: null, under: false, heard: null };

/** How much of their signal a buried person still has in them: a voice goes first, a whistle lasts. */
export function signalLeft(signal: SignalKind, seconds: number): number {
  const k = clamp(seconds / POINT.seconds, 0, 1);
  return signal === 'voice' ? 1 - 0.6 * k : signal === 'whistle' ? 1 - 0.3 * smoothstep(0.6, 1, k) : 1 - 0.2 * k;
}

/** The scent of whoever is still unfound under the snow, at Moxie's nose. */
export function scentOf(victims: readonly Victim[], moxie: Vec, noseDown: boolean, storm: Storm, world: PointWorld): Omit<PointSense, 'heard'> {
  const reach = (noseDown ? POINT.scent.nose : POINT.scent.air) * storm.sense;
  let best: Victim | null = null;
  let strength = 0;
  let gap = Infinity;
  for (const v of victims) {
    if (v.status !== 'buried') continue;
    const d = dist(moxie, v.pos);
    if (d > reach) continue;
    const k = (1 - d / reach) ** 0.85;
    if (k > strength) {
      strength = k;
      best = v;
      gap = d;
    }
  }
  if (!best) return { scent: 0, id: null, toward: null, distance: null, under: false };
  const under = gap <= POINT.scent.pin;
  let toward: Vec | null = null;
  if (strength >= POINT.scent.point && gap > 1) {
    // From far off the scent seems to lie a little below where it rises: cold air drains downhill and takes it along.
    const seems = add(best.pos, scale(world.slope(best.pos).fall, POINT.scent.drift * clamp((gap - POINT.scent.pin) / reach, 0, 1)));
    toward = normalize(sub(seems, moxie));
  }
  return { scent: clamp(strength, 0, 1), id: best.id, toward, distance: gap, under };
}

export type PointEvent =
  | { kind: 'signal'; signal: SignalKind; victim: number; at: Vec; moxie: number; people: number }
  | { kind: 'dig'; victim: number; at: Vec }
  | { kind: 'claimed'; victim: number; by: RescuerId }
  | { kind: 'out'; victim: number; by: RescuerId | null }
  | { kind: 'packed'; victim: number; by: RescuerId }
  | { kind: 'staged'; victim: number; by: RescuerId };

const jitter = (a: number, b: number): number => {
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * The buried call for help, each in the way they have: a whistle carries furthest, a voice least, and all of it less
 * far as the storm builds, and further to Moxie with her head up than with her nose down. What Moxie hears gives her a direction for a few seconds; a person hears only what is close.
 */
export function stepSignals(victims: Victim[], sense: PointSense, seconds: number, dt: number, storm: Storm, moxie: Vec | null, people: readonly Vec[], headUp = false): PointEvent[] {
  const out: PointEvent[] = [];
  if (sense.heard) {
    sense.heard.age += dt;
    const from = victims[sense.heard.id];
    if (sense.heard.age > POINT.hear.hold || !from || from.status !== 'buried') sense.heard = null;
  }
  for (const v of victims) {
    if (v.status !== 'buried' || seconds < v.nextSignal) continue;
    const every = POINT.hear.every[v.signal];
    v.signals++;
    v.nextSignal = seconds + every[0] + (every[1] - every[0]) * jitter(v.id + 1, v.signals);
    const reach = POINT.hear[v.signal] * storm.sense * signalLeft(v.signal, seconds);
    const far = moxie ? dist(moxie, v.pos) : Infinity;
    const ears = reach * (headUp ? POINT.hear.up : 1);
    const loud = far < ears ? 1 - far / ears : 0;
    const near = people.reduce((best, p) => Math.min(best, dist(p, v.pos)), Infinity);
    const reachPeople = reach * POINT.hear.people;
    if (moxie && loud > 0 && far > 1 && (!sense.heard || sense.heard.id === v.id || loud >= sense.heard.loud * (1 - sense.heard.age / POINT.hear.hold))) {
      sense.heard = { kind: v.signal, id: v.id, toward: normalize(sub(v.pos, moxie)), loud, age: 0 };
    }
    out.push({ kind: 'signal', signal: v.signal, victim: v.id, at: { ...v.pos }, moxie: loud, people: near < reachPeople ? 1 - near / reachPeople : 0 });
  }
  return out;
}

/** The one thing to follow: a scent with a direction, else the last sound, else whatever scent there is. */
export function pointer(sense: PointSense): { what: 'scent' | SignalKind | null; strength: number; toward: Vec | null; distance: number | null; under: boolean } {
  if (sense.under || (sense.toward && sense.scent > 0)) return { what: 'scent', strength: sense.scent, toward: sense.toward, distance: sense.distance, under: sense.under };
  if (sense.heard) {
    const fresh = 1 - sense.heard.age / POINT.hear.hold;
    return { what: sense.heard.kind, strength: clamp(Math.max(sense.scent, sense.heard.loud * (0.45 + 0.55 * fresh)), 0.08, 1), toward: sense.heard.toward, distance: null, under: false };
  }
  return { what: sense.scent > 0 ? 'scent' : null, strength: sense.scent, toward: null, distance: sense.distance, under: false };
}

function bearing(toward: Vec, facing: Vec): string {
  const along = toward.x * facing.x + toward.y * facing.y;
  const cross = facing.x * toward.y - facing.y * toward.x;
  return along > 0.75 ? 'ahead' : along < -0.6 ? 'behind' : cross > 0 ? (along > 0.2 ? 'ahead, right' : 'to the right') : along > 0.2 ? 'ahead, left' : 'to the left';
}

/** What she has, in the words a dog would use if she had any. */
export function senseWords(sense: PointSense, facing: Vec, sounds: Record<SignalKind, { heard: string }> = SIGNALS): string {
  const p = pointer(sense);
  if (p.under) return 'Right under you!';
  if (p.what === 'scent' && p.toward) return `${p.strength > 0.75 ? 'Very strong' : p.strength > 0.5 ? 'Strong' : 'Human'} scent, ${bearing(p.toward, facing)}`;
  if (p.what && p.what !== 'scent' && p.toward) return `${sounds[p.what].heard}, ${bearing(p.toward, facing)}${sense.scent > 0 ? ' · faint scent' : ''}`;
  if (p.what === 'scent') return 'Faint scent: cast about, nose down';
  return 'Nothing yet: work across the debris';
}

// --- the Lead and Tomas ---------------------------------------------------------------

export type RescuerTask = 'follow' | 'go' | 'dig' | 'pack' | 'tow' | 'board' | 'wait';

export interface Rescuer {
  id: RescuerId;
  pos: Vec;
  facing: Vec;
  moving: boolean;
  task: RescuerTask;
  /** Who they are working on, and who is on their sled. */
  victim: number | null;
  carrying: number | null;
  /** In a sentence, for the panel. */
  status: string;
}

export function newRescuer(id: RescuerId, pos: Vec): Rescuer {
  return { id, pos: { ...pos }, facing: { x: 0, y: -1 }, moving: false, task: 'wait', victim: null, carrying: null, status: '' };
}

/** Squirrels put up trees in the time left over after the rescue, and how long that was. */
export interface PointBonus {
  treed: number;
  white: number;
  gray: number;
  brown: number;
  seconds: number;
  /** The storm ended it; or whoever was played came back to the aircraft before then; or there was nothing left to chase. */
  ended: 'storm' | 'early' | 'all';
}

/** On the snow at the slide: the rescue itself, the bonus after it, and the walk back to the aircraft. */
export function atTheSlide(state: PointState): boolean {
  return state.phase === 'rescue' || state.phase === 'bonus' || state.phase === 'wrap-up';
}

/**
 * The line the bonus round's squirrels live along: through the timber under the slide's toe, across the hill, kept
 * inside the mountain's edges.
 */
export function bonusLine(site: SlideSite, world: PointWorld): Vec[] {
  const b = world.bounds;
  const y = Math.min(b.maxY - 120, Math.max(site.toe.y + POINT.bonus.below, world.treeline(site.toe.x) + POINT.bonus.below - POINT.slide.toeAbove));
  const x0 = clamp(site.toe.x - POINT.bonus.wide, b.minX + 120, b.maxX - 120);
  const x1 = clamp(site.toe.x + POINT.bonus.wide, b.minX + 120, b.maxX - 120);
  // Down into the timber and back up to its edge, twice: a line with trees all the way along it.
  const deep = Math.min(b.maxY - 120, y + POINT.bonus.deep);
  return [0, 0.25, 0.5, 0.75, 1].map((k, i) => ({ x: x0 + (x1 - x0) * k, y: i % 2 ? deep : y }));
}

export interface PointResult {
  saved: number;
  of: number;
  /** Aboard the aircraft before the ten minutes were gone. */
  inTime: number;
  found: number;
  dugOut: number;
  /** The rescue clock when the last of them was aboard, or when the search was called off. */
  seconds: number;
  calledOff: boolean;
  allSaved: boolean;
  spottedBy: 'moxie' | 'crew' | null;
  spottedAt: number | null;
  where: string;
  victims: { name: string; signal: SignalKind; status: VictimStatus; foundAt: number | null; outAt: number | null; savedAt: number | null }[];
  /** The squirrels, when there was time left over for them. */
  bonus: PointBonus | null;
}

export interface PointState {
  attempt: number;
  site: SlideSite;
  /**
   * - `standby`: not over the mountain yet.
   * - `air-search`: looking for the slide from the aircraft. The clock is running.
   * - `landing`: seen: the aircraft is putting the party down beside it.
   * - `rescue`: on the debris.
   * - `bonus`: all four are aboard with weather to spare: the last is flown down, and Moxie has the squirrels in
   *   the timber under the slide until the storm shuts the mountain.
   * - `wrap-up`: all four are aboard, or the search is called off: everyone to the aircraft.
   * - `over`: aboard.
   */
  phase: 'standby' | 'air-search' | 'landing' | 'rescue' | 'bonus' | 'wrap-up' | 'over';
  seconds: number;
  left: number;
  /** The clock when the fourth of them was aboard. */
  allOutAt: number | null;
  /** What Moxie did with the time that was left over, once that is done. */
  bonus: PointBonus | null;
  calledOff: boolean;
  /** Seconds since the search was called off or the last of them was aboard. */
  wrapping: number;
  storm: Storm;
  spotted: boolean;
  /** Near enough to the aircraft to be picked out on the snow: from then on it is drawn. */
  inSight: boolean;
  spottedBy: 'moxie' | 'crew' | null;
  spottedAt: number | null;
  victims: Victim[];
  rescuers: Record<RescuerId, Rescuer>;
  sense: PointSense;
  /** What the Lead's own ears have: only what is close. */
  leadHears: { kind: SignalKind; loud: number; age: number } | null;
  /** The aircraft's shuttle: on the pad, loading, away to the valley, at the aid tent, on its way back. */
  lift: { phase: 'pad' | 'loading' | 'outbound' | 'aid' | 'inbound'; carrying: number | null; timer: number; flown: number };
  saved: number;
  result: PointResult | null;
  /**
   * A tree-well rescue by road (see road-run.ts): the Lead alone digs, nobody is sledded anywhere, and whoever is out of
   * the snow waits at their tree, wrapped up, for the snowcat.
   */
  wells?: boolean;
  /** The night avalanche: what is under the snow is three cars, below a road, in the dark. Set together with `wells`. */
  cars?: boolean;
  /** In the tree wells: who is out of the snow and pointing the way to which friend (see `friendHints`). */
  hints?: FriendHint[];
}

export interface FriendHint {
  /** Who is pointing, and at whom. */
  from: number;
  about: number;
  /** Roughly where they last saw them riding: the friend is somewhere inside it. */
  area: Vec;
  radius: number;
}

/**
 * Whoever is out of the snow helps find the rest: each points at one friend nobody has found yet, a different one each
 * while there are enough to go round, and says roughly where they last saw them riding. It is an area, not a spot:
 * the friend is inside it, off its middle. The same pair always gives the same area, so it does not wander.
 */
export function friendHints(victims: readonly Victim[]): FriendHint[] {
  const helpers = victims.filter((v) => v.outAt !== null && v.status !== 'lost').sort((a, b) => (a.outAt as number) - (b.outAt as number) || a.id - b.id);
  const under = victims.filter((v) => v.status === 'buried');
  if (!helpers.length || !under.length) return [];
  const taken = new Set<number>();
  const out: FriendHint[] = [];
  const n = victims.length;
  for (const h of helpers) {
    // The one they were riding nearest behind in the line, if still missing and nobody else has them.
    const order = under.slice().sort((a, b) => ((a.id - h.id + n) % n) - ((b.id - h.id + n) % n));
    const about = order.find((v) => !taken.has(v.id)) ?? order[0];
    taken.add(about.id);
    const H = POINT.hint;
    const angle = jitter(h.id * 7 + 3, about.id * 5 + 1) * Math.PI * 2;
    const off = H.radius * (H.off[0] + (H.off[1] - H.off[0]) * jitter(about.id * 3 + 2, h.id * 11 + 5));
    out.push({ from: h.id, about: about.id, area: { x: about.pos.x + Math.cos(angle) * off, y: about.pos.y + Math.sin(angle) * off }, radius: H.radius });
  }
  return out;
}

/** North, north-east and so on, for a direction on the map (north is up the screen). */
export function compassWords(toward: Vec): string {
  const names = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
  return names[((Math.round(Math.atan2(toward.y, toward.x) / (Math.PI / 4)) % 8) + 8) % 8];
}

export function newPointState(seed: string, attempt: number, world: PointWorld, start: Vec): PointState {
  const site = pointSite(seed, attempt, world);
  return {
    attempt, site, phase: 'standby', seconds: 0, left: POINT.seconds, allOutAt: null, bonus: null, calledOff: false, wrapping: 0, storm: stormAt(0), spotted: false, inSight: false, spottedBy: null, spottedAt: null,
    victims: plantVictims(seed, attempt, site, world),
    rescuers: { lead: newRescuer('lead', start), tomas: newRescuer('tomas', start) },
    sense: { ...NO_SENSE }, leadHears: null, lift: { phase: 'pad', carrying: null, timer: 0, flown: 0 }, saved: 0, result: null,
  };
}

/** Moxie has marked the place. */
export function markFound(state: PointState, id: number): boolean {
  const v = state.victims[id];
  if (!v || v.status !== 'buried') return false;
  v.status = 'found';
  v.foundBy = 'moxie';
  v.foundAt = state.seconds;
  if (state.sense.heard?.id === id) state.sense.heard = null;
  return true;
}

/** Somebody has seen what is sticking out of the snow: the place is marked, the same as when she marks it. */
export function markSeen(state: PointState, id: number): boolean {
  const v = state.victims[id];
  if (!v || v.status !== 'buried' || !v.tell) return false;
  v.status = 'found';
  v.foundBy = 'sight';
  v.foundAt = state.seconds;
  if (state.sense.heard?.id === id) state.sense.heard = null;
  return true;
}

/** Where someone waits at the landing site for the aircraft. */
export function stageSpot(site: SlideSite, i: number): Vec {
  return add(site.lz, { x: -40 - 17 * i, y: 34 });
}

/** Where a rescuer stands at a hole: the owner one side, whoever is helping the other. */
function holeSpot(v: Victim, helper: boolean): Vec {
  return add(v.hole, { x: helper ? 15 : -15, y: 8 });
}

const DIGGABLE = (v: Victim): boolean => v.status === 'found' || v.status === 'digging';
const IN_HAND = (v: Victim): boolean => DIGGABLE(v) || v.status === 'out';

function workOf(state: PointState, r: Rescuer): Victim | null {
  return state.victims.find((v) => IN_HAND(v) && (v.by === r.id || v.helper === r.id)) ?? null;
}

/**
 * How fast a hole goes down, against one pair of hands left to it: the strongest digger in full, a second for what
 * there is room for beside the first, and Moxie's paws on top; on her own she only makes a start.
 */
export function digPace(hands: readonly number[], moxie: boolean): number {
  const sorted = [...hands].sort((a, b) => b - a);
  const people = sorted.reduce((sum, h, i) => sum + (i === 0 ? h : h * POINT.dig.second), 0);
  return people + (moxie ? POINT.dig.paws : 0);
}

/** Seconds to dig someone out from nothing, at that pace. */
export function digSeconds(depth: number, hands: readonly number[], moxie: boolean): number {
  const pace = digPace(hands, moxie);
  return pace > 0 ? (POINT.dig.solo * depth) / pace : Infinity;
}

/**
 * The Lead and Tomas, each tick. Whoever is not under the player's hands goes to the nearest place Moxie has marked
 * that nobody has, digs, packs, tows to the landing site and comes back; with nothing marked they keep up with
 * her. Whoever is played does the same things by being there: standing at a marked place is digging it.
 */
export function stepRescuers(state: PointState, world: PointWorld, dt: number,
  crew: { played: RescuerId | null; moxie: Vec; moxieDigs?: number | null; digBeat: (v: Victim) => boolean }): PointEvent[] {
  const out: PointEvent[] = [];
  const { victims, rescuers, site } = state;
  const list = state.wells ? [rescuers.lead] : [rescuers.lead, rescuers.tomas];
  const ending = state.phase === 'bonus' || state.phase === 'wrap-up' || state.phase === 'over';
  const near = (r: Rescuer, v: Victim): boolean => dist(r.pos, v.hole) <= POINT.dig.reach;

  // Whoever is played has what they are standing at, and lets go of what they have walked away from.
  for (const v of victims) {
    if (!IN_HAND(v)) continue;
    for (const slot of ['by', 'helper'] as const) {
      const id = v[slot];
      if (id && id === crew.played && dist(rescuers[id].pos, v.hole) > POINT.dig.reach * 2.4) v[slot] = null;
    }
    if (!v.by && v.helper) {
      v.by = v.helper;
      v.helper = null;
    }
  }
  const played = crew.played ? rescuers[crew.played] : null;
  if (played && played.carrying === null && !workOf(state, played)) {
    let best: Victim | null = null;
    for (const v of victims) if (IN_HAND(v) && near(played, v) && (!v.by || (!v.helper && DIGGABLE(v))) && (!best || dist(played.pos, v.hole) < dist(played.pos, best.hole))) best = v;
    if (best) {
      if (!best.by) {
        best.by = played.id;
        out.push({ kind: 'claimed', victim: best.id, by: played.id });
      } else best.helper = played.id;
    }
  }

  // The others take what is marked and unclaimed, nearest first; with nothing of their own they help the other dig.
  for (const r of list) {
    if (r.id === crew.played || r.carrying !== null) continue;
    const mine = workOf(state, r);
    if (mine && mine.by === r.id) continue;
    let best: Victim | null = null;
    for (const v of victims) {
      if (!IN_HAND(v) || v.by) continue;
      // Once the search is called off nothing new is started: only what is already being dug is finished.
      if (ending && v.dig <= 0 && v.status !== 'out') continue;
      if (!best || dist(r.pos, v.hole) < dist(r.pos, best.hole)) best = v;
    }
    if (best) {
      if (mine) mine.helper = null;
      best.by = r.id;
      out.push({ kind: 'claimed', victim: best.id, by: r.id });
      continue;
    }
    if (mine) continue;
    let help: Victim | null = null;
    for (const v of victims) {
      if (!DIGGABLE(v) || !v.by || v.by === r.id || v.helper) continue;
      if (ending && v.dig <= 0) continue;
      if (!help || dist(r.pos, v.hole) < dist(r.pos, help.hole)) help = v;
    }
    if (help) help.helper = r.id;
  }

  // Each of them, on their feet.
  for (const r of list) {
    const ai = r.id !== crew.played;
    const before = r.pos;
    const mine = workOf(state, r);
    r.victim = mine?.id ?? null;
    const go = (to: Vec, speed: number, stopAt: number): boolean => {
      const gap = dist(r.pos, to);
      if (gap <= stopAt) return true;
      if (ai) r.pos = world.walk(r.pos, to, Math.min(gap, speed * dt));
      return false;
    };
    if (r.carrying !== null) {
      const v = victims[r.carrying];
      r.task = 'tow';
      r.status = `Towing ${v.name} to the landing site`;
      if (go(site.lz, POINT.tow, POINT.site)) {
        v.status = 'staged';
        v.pos = stageSpot(site, victims.filter((q) => q.status === 'staged' || q.status === 'saved').length - 1);
        v.by = null;
        r.carrying = null;
        out.push({ kind: 'staged', victim: v.id, by: r.id });
      }
    } else if (mine) {
      const helper = mine.helper === r.id;
      const there = ai ? go(holeSpot(mine, helper), POINT.walk, 5) : near(r, mine);
      if (!there) {
        r.task = 'go';
        r.status = `Going to ${helper ? 'help dig' : 'dig'} where Moxie marked`;
      } else if (mine.status === 'out') {
        r.task = 'pack';
        r.status = `Packing ${mine.name} into the sled`;
      } else {
        r.task = 'dig';
        r.status = `Digging${helper ? ' with ' + (mine.by === 'lead' ? 'the Lead' : 'Tomas') : ''}: ${Math.round(mine.dig * 100)}%`;
      }
    } else if (ending) {
      r.task = 'board';
      r.status = state.phase === 'bonus' ? 'At the landing site, watching Moxie go' : state.wells ? 'At the sled, waiting for the snowcat' : 'Back to the helicopter';
      go(add(site.lz, { x: r.id === 'lead' ? -22 : 24, y: 30 }), POINT.walk, 6);
    } else if (state.phase === 'rescue') {
      r.task = 'follow';
      // Left to it they keep up with her. Under the player's hands they are free, and are told what there is to do.
      r.status = ai ? 'Keeping up with Moxie'
        : victims.some((v) => IN_HAND(v) && (!v.by || (!v.helper && DIGGABLE(v)))) ? 'Free: stand at one of Moxie’s marks to dig' : 'Free: nothing she has marked needs you yet';
      if (ai) {
        // Behind her and to one side, and never drawn far off the debris after her.
        let at = add(crew.moxie, { x: r.id === 'lead' ? -58 : 58, y: -46 });
        const home = site.centre;
        const stray = dist(at, home);
        if (stray > 430) at = add(home, scale(sub(at, home), 430 / stray));
        if (dist(r.pos, at) > 85) go(at, POINT.walk, 30);
      }
    } else {
      r.task = 'wait';
      r.status = '';
    }
    if (ai) {
      const moved = dist(before, r.pos);
      r.moving = moved > 0.01;
      if (r.moving) r.facing = normalize(sub(r.pos, before));
      else if (mine && dist(r.pos, mine.hole) > 1) r.facing = normalize(sub(mine.hole, r.pos));
    }
  }

  // The digging and the packing: done by whoever is standing there with nothing else in their hands.
  for (const v of victims) {
    if (DIGGABLE(v)) {
      const hands: number[] = [];
      for (const id of [v.by, v.helper]) {
        if (!id) continue;
        const r = rescuers[id];
        if (r.carrying === null && near(r, v) && !r.moving) hands.push(id === crew.played ? POINT.dig.played : 1);
      }
      const pace = digPace(hands, crew.moxieDigs === v.id);
      if (pace <= 0) continue;
      v.status = 'digging';
      v.dug = { people: hands.length, moxie: crew.moxieDigs === v.id };
      v.dig = Math.min(1, v.dig + (dt * pace) / (POINT.dig.solo * v.depth));
      if (crew.digBeat(v)) out.push({ kind: 'dig', victim: v.id, at: { ...v.hole } });
      if (v.dig >= 1) {
        v.status = 'out';
        v.outAt = state.seconds;
        v.helper = null;
        out.push({ kind: 'out', victim: v.id, by: v.by });
        if (state.wells) {
          // Out of a tree well there is nowhere to tow anyone: wrapped up where they are, and on to the next.
          v.status = 'staged';
          v.pos = add(v.hole, { x: 0, y: 14 });
          v.by = null;
        }
      }
    } else if (v.status === 'out' && v.by) {
      const r = rescuers[v.by];
      if (!near(r, v) || r.moving || r.carrying !== null) continue;
      v.pack = Math.min(1, v.pack + dt / POINT.pack);
      if (v.pack >= 1) {
        v.status = 'sled';
        r.carrying = v.id;
        out.push({ kind: 'packed', victim: v.id, by: r.id });
      }
    }
  }
  // Whoever is on a sled goes where it goes.
  for (const r of list) {
    if (r.carrying === null) continue;
    const v = victims[r.carrying];
    v.pos = add(r.pos, scale(r.facing, -24));
  }
  return out;
}

/** The next one for the aircraft: whoever has waited longest at the landing site. */
export function nextForLift(state: PointState): Victim | null {
  let best: Victim | null = null;
  for (const v of state.victims) if (v.status === 'staged' && (!best || (v.outAt ?? 0) < (best.outAt ?? 0))) best = v;
  return best;
}

/** In through the door: saved. */
export function takeAboard(state: PointState, id: number): void {
  const v = state.victims[id];
  if (!v || v.status === 'saved') return;
  v.status = 'saved';
  v.savedAt = state.seconds;
  state.saved = state.victims.filter((q) => q.status === 'saved').length;
}

/** Anyone the rescuers still have in hand: being dug, being packed, on a sled. */
export function inHand(state: PointState): Victim[] {
  return state.victims.filter((v) => v.status === 'digging' || v.status === 'out' || v.status === 'sled');
}

export function stillUnder(state: PointState): Victim[] {
  return state.victims.filter((v) => v.status === 'buried' || v.status === 'found' || v.status === 'digging');
}

/** The verdict, once everyone who is coming is aboard. Whoever is still under the snow is left to the storm. */
export function pointResult(state: PointState): PointResult {
  for (const v of state.victims) if (v.status !== 'saved') v.status = v.status === 'staged' || v.status === 'sled' || v.status === 'out' ? v.status : 'lost';
  const saved = state.victims.filter((v) => v.status === 'saved');
  const last = saved.reduce((t, v) => Math.max(t, v.savedAt ?? 0), 0);
  return {
    saved: saved.length, of: state.victims.length,
    inTime: saved.filter((v) => (v.savedAt ?? Infinity) <= POINT.seconds).length,
    found: state.victims.filter((v) => v.foundAt !== null).length,
    dugOut: state.victims.filter((v) => v.outAt !== null).length,
    seconds: saved.length === state.victims.length ? last : Math.min(state.seconds, POINT.seconds),
    calledOff: state.calledOff,
    allSaved: saved.length === state.victims.length,
    spottedBy: state.spottedBy, spottedAt: state.spottedAt, where: state.site.where,
    victims: state.victims.map((v) => ({ name: v.name, signal: v.signal, status: v.status, foundAt: v.foundAt, outAt: v.outAt, savedAt: v.savedAt })),
    bonus: state.bonus ? { ...state.bonus } : null,
  };
}

/**
 * What the one with the radio can tell base: where he was among the four when the slope went. It is the only
 * thing anyone knows about where they lie, and it is only about him.
 */
export function radioHint(state: PointState): { name: string; rank: number; words: string } | null {
  const r = state.victims.find((v) => v.signal === 'radio');
  if (!r) return null;
  // Higher on the mountain is a smaller y.
  const rank = state.victims.filter((v) => v.hole.y < r.hole.y).length;
  const last = state.victims.length - 1;
  const words = rank === 0 ? 'I was the highest when it broke. The others were all below me.'
    : rank === last ? 'I was out in front, the lowest. The others were all above me.'
      : rank === 1 ? 'One of us was above me when it broke. The rest were below.'
        : 'Only one of us was below me when it broke. The rest were above.';
  return { name: r.name, rank, words };
}

/** Where each of them is in the rescue, in a few words. `to` is where they are taken out to: the aircraft or the snowcat. */
export function victimWords(v: Victim, rescuers: Record<RescuerId, Rescuer>, to: 'aircraft' | 'snowcat' = 'aircraft'): string {
  const who = (id: RescuerId | null): string => (id === 'lead' ? 'the Lead' : id === 'tomas' ? 'Tomas' : 'nobody yet');
  switch (v.status) {
    case 'buried': return 'Not found';
    case 'found': return v.by ? `Found · ${who(v.by)} on the way` : 'Found · waiting for a digger';
    case 'digging': {
      const hands = [v.by ? who(v.by) : null, v.helper ? who(v.helper) : null, v.dug.moxie ? 'Moxie' : null].filter((n): n is string => !!n);
      return `Digging ${Math.round(v.dig * 100)}% · ${hands.length ? hands.join(' + ') : 'nobody at the hole'}`;
    }
    case 'out': return `Out of the snow · ${who(v.by)} packing the sled`;
    case 'sled': return `On ${rescuers.lead.carrying === v.id ? 'the Lead’s' : 'Tomas’s'} sled`;
    case 'staged': return to === 'snowcat' ? 'At the snowcat' : 'At the landing site';
    case 'saved': return to === 'snowcat' ? 'In the snowcat' : 'Flown out';
    case 'lost': return 'Not reached';
  }
}

/**
 * The line the aircraft flies to find the slide: along the top of the trees from some way off, past it, on to the
 * end of the mountain and back. Nobody knows where on the tree line it is, and it comes in from a different
 * distance and a different side each time it is played.
 */
export function sweepPath(site: SlideSite, world: PointWorld, attempt = 0): Vec[] {
  const b = world.bounds;
  const lo = b.minX + 200;
  const hi = b.maxX - 200;
  const at = site.toe.x;
  const n = site.index * 7 + Math.floor(attempt) * 3;
  const lead = POINT.sweep.lead[0] + ((POINT.sweep.lead[1] - POINT.sweep.lead[0]) * (((n % 7) + 7) % 7)) / 6;
  // From the west or from the east; from whichever side has the room, when only one has.
  let fromWest = ((site.index + Math.floor(attempt)) % 2 + 2) % 2 === 0;
  const room = (west: boolean): number => (west ? at - lo : hi - at);
  if (room(fromWest) < POINT.sweep.lead[0] && room(!fromWest) > room(fromWest)) fromWest = !fromWest;
  const start = fromWest ? Math.max(lo, at - lead) : Math.min(hi, at + lead);
  const line = (from: number, to: number): Vec[] => {
    const out: Vec[] = [];
    const steps = Math.max(1, Math.ceil(Math.abs(to - from) / 220));
    for (let i = 0; i <= steps; i++) {
      const x = from + ((to - from) * i) / steps;
      out.push({ x, y: world.treeline(x) - POINT.sweep.above });
    }
    return out;
  };
  const end = fromWest ? hi : lo;
  return [...line(start, end), ...line(end, fromWest ? lo : hi).slice(1)];
}

/** The rescue clock as it is read: 9:59 down to 0:00. */
export function pointClock(left: number): string {
  const t = Math.max(0, Math.ceil(left));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}
