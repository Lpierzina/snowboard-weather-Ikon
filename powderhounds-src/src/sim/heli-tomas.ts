// KEEP UP WITH TOMAS: a day off on the Wild Mountain. The Lead, Moxie and Tomas fly out from the resort helipad,
// and Tomas leads: fast, sure of himself, a different way down each lap, airing whatever he finds on it. The Lead's
// job is to keep up. Hit a jump he hit and he cheers it, but he does not wait: he slows only for what the hero camera
// shows (a landing it replays) and pulls up only for an epic crash it replays, until the Lead is riding again. At
// the valley pickup the Lead has to be at the aircraft no more than ten seconds after him.
//
// Pure rules: his lines, his pace, how far behind the Lead is, and the verdict. The riding itself is the game's own
// (`stepRide`), in heli-drop.ts, as every other rider's is.

import type { Vec } from './geometry';
import { closestPointOnPolyline, polylineLength } from './geometry';
import { CLEAN_IMPACT, forecastFlight } from './heli-freeride';
import type { NaturalFeature } from './natural-features';
import { stream } from './rng';
import type { WildRoute, WildRouteId } from './wild-mountain';
import { LANDING_ZONES, WILD_ROUTES } from './wild-mountain';

/** Tunable. Speeds are the game's world units a second (× 0.72 is km/h on the speedometer). */
export const TOMAS = {
  /**
   * His pace: open snow, light trees, thick timber or technical ground, and the couloir. Twice the AI Lead's
   * (52, 40, 28) in the open: the Lead tucks to stay with him.
   */
  pace: { open: 115, light: 77, tight: 53, couloir: 64 },
  /**
   * The AI Lead (while the player is Moxie) chases at this share of his pace, off his jumps. It was 0.85 while he
   * eased off for every jump matched; he keeps moving fast now, and at 0.95 the AI Lead comes in close behind him,
   * inside the keep-up window, without passing him.
   */
  aiShare: 0.95,
  /** How much more speed than a standard rider he holds on any pitch: he lets it run. */
  hold: 1.25,
  /** On the ice at the couloir's foot he lets it run this much more, as everyone does. */
  iceRun: 24,
  /** Seconds he gives the Lead at the top before he drops in. */
  dropIn: 3,
  /** How far ahead along his line he looks for where to go. */
  lookahead: 70,
  /** How far off his line a jump can be and still be one he goes for, and how far ahead he sees one. */
  jumpReach: 30,
  jumpLook: 90,
  /** He takes a jump only at a speed it forecasts landing at this share of a clean landing's impact, or softer. */
  landMargin: 0.7,
  /** The most speed he counts on picking up between seeing a jump and its lip: he aims no faster than this over. */
  jumpGain: 10,
  /** A pop this far short of one of his lips counts as hitting that jump. */
  popReach: 30,
  /**
   * A landing the hero camera replays: he saw it, and eases to this share of his pace for this long. A jump of his
   * matched is cheered (a powder mogul with a nod rather than a call on the radio) but never slows him: he keeps
   * moving fast, on every mountain.
   */
  ease: { share: 0.55, seconds: 7 },
  /**
   * An epic crash the camera replays, with him ahead: he pulls up and waits until the Lead is riding again at
   * `moving` or faster, `max` seconds at most.
   */
  crashWait: { max: 30, moving: 6 },
  /** Within this of the valley pickup's pad is "at the copter": beside the aircraft, off its rotor disc. */
  copter: 110,
  /**
   * Keep Up with Tomas: the Lead has to be at the copter no more than this many seconds after him. It was five while
   * he eased off for every jump matched; he keeps moving fast now, and a Lead on his tail who hits his jumps comes in
   * about two to eight seconds behind him, so the window is ten. Titan Mountain keeps its own (`TITAN_DAY.keepUp`).
   */
  keepUp: 10,
  /** Laps in the day: each a different way down. */
  laps: 3,
} as const;

/**
 * Moxie's job at the foot of every lap: fifteen squirrels up trees before Kai flies anyone anywhere, the next lap or
 * home, as many as ten of them treed on the way down. Most live in the timber round the valley pickup, not down the
 * line, so the riding goes as fast as Tomas rides it; and there are plenty of them close in, so the last few are not
 * a long hunt. No clock: the copter waits.
 */
export const TOMAS_HUNT = {
  goal: 15,
  /**
   * Planted off a ring this far round the pad (squirrels.ts finds homes 40 to 430 either side of it): the pad stands
   * in open snow, with the timber from about 400 out.
   */
  ring: 440,
  /** Asked for round the ring; the room each home needs plants 38 or 39 of them, the fifteenth within about 625. */
  population: 56,
  /** White ones out on the open snow round the pad. */
  onFields: 4,
  /** A played Lead is handed Moxie once stopped below this. */
  handSpeed: 12,
  /** Seconds the briefing card stays up at the top of the screen; then the job is a line in the panel. */
  brief: 12,
  /**
   * On the run down: more in the timber close by his line (asked for down it, kept only within `lineReach` of it:
   * about forty a lap), for Moxie to tree on the way if one is close. Any she trees count toward her fifteen at the
   * foot.
   */
  line: 260,
  lineReach: 300,
  /**
   * Following on her own, Moxie trees no more than this on the way down: then she stays at the Lead's heel, and the
   * rest of her fifteen are for the pickup. Played, the squirrels by the line are the player's own to chase.
   */
  onTheWay: 10,
  /**
   * On the run down Moxie sticks close to the Lead: following on her own, she goes for a squirrel no further than this
   * from the Lead and lets it go a quarter past that, back at the Lead's heel; the riding never waits for her.
   */
  leash: 200,
} as const;

/** The ring round the valley pickup that Moxie's squirrels are planted off, closed. */
export function footRing(center: Vec, radius: number = TOMAS_HUNT.ring): Vec[] {
  const out: Vec[] = [];
  for (let a = 0; a <= 18; a++) out.push({ x: center.x + Math.cos((a / 18) * Math.PI * 2) * radius, y: center.y + Math.sin((a / 18) * Math.PI * 2) * radius });
  return out;
}

/**
 * The fastest he takes a jump at, up to `pace`, and still lands it clean; null for one he never lands clean, which
 * he rides around. He checks his speed into a big one rather than skip it.
 */
export function jumpSpeed(f: NaturalFeature, pace: number, absorb = 1): number | null {
  const least = f.minSpeed + 4;
  // With room to spare: the flight he forecasts is straight off the lip at that speed, and his own is near it. On
  // Titan Mountain he absorbs harder landings than anyone (`RideInput.absorb`), and counts on it.
  const clean = CLEAN_IMPACT * TOMAS.landMargin * absorb;
  // Clean a little either side of it as well: he comes in at it or a touch under, and some lips land soft only in a
  // narrow band of speed with a hard landing either side of it. Too slow to leave the lip at all is no landing.
  const lands = (v: number): boolean => [v - 6, v - 3, v, v + 2].every((u) => u < f.minSpeed || forecastFlight(f, u).impact <= clean);
  for (let v = Math.max(pace, least); v >= least; v -= 2) if (lands(v)) return v;
  return null;
}

/** One of Tomas's ways down. Every one is checked off the lethal cliffs, the rock and any climb (heli-tomas.spec.ts). */
export interface TomasLine {
  id: string;
  name: string;
  /** The route the line starts on, for the trip's record. None on Titan Mountain, which has no routes but his lines. */
  via?: WildRouteId;
  line: readonly Vec[];
  /** What he says at the top, before he drops in. It never gives the line away. */
  says: string;
}

const R = WILD_ROUTES;
/** The first `n` points of a route's line. */
const head = (id: WildRouteId, n: number): Vec[] => R[id].line.slice(0, n).map((p) => ({ ...p }));
/** The lower mountain every route comes down: from Confluence Bench to the valley pickup. */
const LOWER: Vec[] = (() => {
  const line = R['glacier-bowl'].line;
  const at = line.findIndex((p) => p.x === 2260 && p.y === 6300);
  return line.slice(at).map((p) => ({ ...p }));
})();
const fangApron = R['black-fang'].line.findIndex((p) => p.y === 3900);

export const TOMAS_LINES: readonly TomasLine[] = [
  { id: 'bowl', name: 'Glacier Bowl', via: 'glacier-bowl', line: R['glacier-bowl'].line.map((p) => ({ ...p })), says: 'Wide open and fast today. Don’t lose me in the bowl.' },
  { id: 'spine', name: 'Eagle Spine', via: 'eagle-spine', line: R['eagle-spine'].line.map((p) => ({ ...p })), says: 'Stay on the crest behind me. Nothing off the east side.' },
  { id: 'ghost', name: 'Timber Ghost Glades', via: 'timber-ghost', line: R['timber-ghost'].line.map((p) => ({ ...p })), says: 'Trees! Follow my track and look for the gaps, not the trunks.' },
  { id: 'fang', name: 'Black Fang Couloir', via: 'black-fang', line: R['black-fang'].line.map((p) => ({ ...p })), says: 'Straight down the middle. Mind the ice at the bottom!' },
  {
    id: 'bowl-fang', name: 'Glacier Bowl, over to the Fang Foot', via: 'glacier-bowl',
    line: [...head('glacier-bowl', 6), { x: 1700, y: 3900 }, { x: 2120, y: 4500 }, { x: 2120, y: 5000 }, { x: 2200, y: 5800 }, ...LOWER],
    says: 'Bowl first. After that, you’ll see. Keep me in sight.',
  },
  {
    id: 'fang-toe', name: 'The Fang, out to Glacier Toe', via: 'black-fang',
    line: [...head('black-fang', fangApron + 1), { x: 1800, y: 4300 }, { x: 1620, y: 4650 }, { x: 2000, y: 5500 }, ...LOWER],
    says: 'The Fang, and then somewhere you won’t expect. Ready?',
  },
  {
    id: 'spine-fang', name: 'The Spine, down to the Fang Foot', via: 'eagle-spine',
    line: [...head('eagle-spine', 6), { x: 2600, y: 4700 }, { x: 2120, y: 5000 }, { x: 2200, y: 5800 }, ...LOWER],
    says: 'Crest first, then I’m cutting across. Watch where I go.',
  },
];

/**
 * The line Tomas takes on lap `lap` (from 1): a seeded order through all of them, so no two laps of a day share one,
 * and a different seed is a different day.
 */
export function tomasLineFor(seed: string, lap: number): TomasLine {
  const order = TOMAS_LINES.map((l) => l.id);
  const rng = stream(seed, 'tomas-lines');
  for (let i = order.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const id = order[(lap - 1) % order.length];
  return TOMAS_LINES.find((l) => l.id === id) as TomasLine;
}

/** His line as the route the trip runs on: no stops, no regroups. Nobody waits for anybody today. */
export function tomasRoute(line: TomasLine): WildRoute {
  const base = WILD_ROUTES[line.via ?? 'glacier-bowl'];
  return { ...base, name: line.name, line: line.line, stops: [], summary: line.says, corridor: 140 };
}

/** Where a rider is along Tomas's line. */
export function alongLine(line: readonly Vec[], p: Vec): number {
  return closestPointOnPolyline(p, line).along;
}

export function lineLength(line: readonly Vec[]): number {
  return polylineLength(line);
}

/** One lap's chase: where Tomas has been and when, the jumps he hit, the ones matched, and the arrivals. */
export interface TomasRun {
  lap: number;
  line: string;
  name: string;
  /** Seconds on the shift clock he dropped in, and how far he has got along his line. */
  startedAt: number | null;
  along: number;
  /** When he first reached each stretch of his line: the clock, every few units of progress. */
  history: { t: number; along: number }[];
  /** The jumps he aired this lap, in order. */
  jumps: { id: string; name: string; at: number }[];
  /** His jumps the Lead or Moxie hit after him: each one once. */
  matched: { id: string; name: string; by: 'lead' | 'moxie'; at: number }[];
  /** Seconds left of easing off, after a landing the hero camera replays. */
  easeLeft: number;
  /** After an epic crash the camera replays: seconds he will still wait, pulled up, for the Lead. */
  waitLeft: number;
  /** Seconds after him at the finish that still keep up: `TOMAS.keepUp`, or Titan Mountain's own. */
  keepUp: number;
  /** How far behind him the Lead is: seconds (negative ahead of him) and metres along his line. */
  gap: number | null;
  gapUnits: number;
  /** The clock when each reached the copter. */
  tomasAt: number | null;
  leadAt: number | null;
  /** The verdict, once both are there. */
  result: TomasResult | null;
}

export interface TomasResult {
  /** Seconds the Lead was behind Tomas at the copter; negative is ahead of him. */
  gap: number;
  keptUp: boolean;
  /** The window it was judged by, in seconds. */
  keepUp: number;
  matched: number;
  jumps: number;
  line: string;
}

export function newTomasRun(lap: number, line: TomasLine, keepUp: number = TOMAS.keepUp): TomasRun {
  return { lap, line: line.id, name: line.name, startedAt: null, along: 0, history: [], jumps: [], matched: [], easeLeft: 0, waitLeft: 0, keepUp, gap: null, gapUnits: 0, tomasAt: null, leadAt: null, result: null };
}

/** Note how far he has got, when. Only progress is kept: the time he first got to each stretch. */
export function recordProgress(run: TomasRun, t: number, along: number): void {
  if (along <= run.along) return;
  run.along = along;
  const last = run.history[run.history.length - 1];
  if (!last || along - last.along >= 4) run.history.push({ t, along });
}

/**
 * Seconds behind Tomas a rider `along` his line is, now: how long ago he was there. A rider ahead of him is ahead by
 * the time he will take to get there at his pace, as a negative number.
 */
export function secondsBehind(run: TomasRun, along: number, now: number): number {
  const h = run.history;
  if (!h.length || run.startedAt === null) return 0;
  if (along >= run.along) return -(along - run.along) / TOMAS.pace.open;
  if (along <= h[0].along) return now - h[0].t + (h[0].along - along) / TOMAS.pace.open;
  let lo = 0;
  let hi = h.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (h[mid].along <= along) lo = mid;
    else hi = mid;
  }
  const a = h[lo];
  const b = h[hi];
  const k = b.along > a.along ? (along - a.along) / (b.along - a.along) : 0;
  return now - (a.t + (b.t - a.t) * k);
}

/** At the valley pickup's aircraft, or at `finish` and within `reach` of it (the snowcat at Titan Mountain's foot). */
export function atCopter(p: Vec, finish: Vec = LANDING_ZONES['valley-lz'].pos, reach: number = TOMAS.copter): boolean {
  return Math.hypot(p.x - finish.x, p.y - finish.y) < reach;
}

/** The verdict at the copter: kept up when the Lead got there no more than the run's `keepUp` seconds after him. */
export function tomasVerdict(run: TomasRun): TomasResult | null {
  if (run.tomasAt === null || run.leadAt === null) return null;
  const gap = run.leadAt - run.tomasAt;
  return { gap, keptUp: gap <= run.keepUp, keepUp: run.keepUp, matched: run.matched.length, jumps: run.jumps.length, line: run.name };
}

/** The gap as the HUD says it. */
export function gapText(gap: number): string {
  if (Math.abs(gap) < 0.05) return 'level with Tomas';
  return gap > 0 ? `${gap.toFixed(1)} s behind Tomas` : `${(-gap).toFixed(1)} s ahead of Tomas`;
}

/** What Tomas says when the Lead or Moxie hits a jump he hit: a few lines, in turn. */
export const TOMAS_CHEERS: readonly ((name: string, by: 'lead' | 'moxie') => string)[] = [
  (name, by) => by === 'moxie' ? `Ha! Moxie took ${name} too! Keep coming!` : `Yes! You hit ${name}! Don’t stop now!`,
  (name, by) => by === 'moxie' ? `Go, Moxie! ${name}! Now catch me!` : `Nice air off ${name}! Stay on me!`,
  (name, by) => by === 'moxie' ? `Moxie off ${name}! That dog sends it.` : `That’s how you ride ${name}! Keep it rolling!`,
  (name, by) => by === 'moxie' ? `Look at Moxie fly off ${name}!` : `${name}, right in my track! Love it.`,
];
