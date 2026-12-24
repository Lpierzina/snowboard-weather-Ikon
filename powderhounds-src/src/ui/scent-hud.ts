// Moxie's nose, drawn on the snow round her while she is the one being played: a see-through ring at her feet, a
// pointer along the air to what she smells, and the ground she has already had her nose on.
//
// What it shows is worked out in `scentHudModel`, plain numbers a test can read; `drawScentHud` only paints them.
//
// It never shows more than her nose has. A squirrel on the air comes with a direction and a distance, because the
// rules give her both. Someone under the snow comes with a strength and nothing else, exactly as the rules publish
// it: so the ring remembers. Every patch she puts her nose on is kept for a while, with what she smelled there, and
// drawn where it was: cold, warm or hot. Which way the scent grows is worked out from those samples alone, the way
// a handler would read them, and is drawn as a softer pointer that says how sure it is. Nothing here reads where
// anyone is buried.

import type { Vec } from '../sim/geometry';
import type { Heard } from '../sim/moxie-hearing';
import { toMetres } from '../sim/units';

export const SCENT_HUD = {
  /** The ring, on the snow: how wide it is asked to be on the screen in CSS pixels, and its least and most in world units. */
  ring: { px: 118, min: 27, max: 84 },
  /** The ground she has sampled: a new one every `spacing` she moves, the last `keep` of them, for `age` seconds. */
  memory: { spacing: 13, keep: 56, age: 75, reach: 520 },
  /**
   * Reading which way the scent grows: from samples no further off than `within` and no older than `fresh`, when
   * there are at least `samples` of them spread at least `spread` apart and the scent changes by `change` across them.
   */
  fit: { within: 210, fresh: 50, samples: 4, spread: 12, change: 1 / 12, sure: 0.36 },
  /** Warmer or colder: against the last patch at least this far back. */
  trend: { back: 15, change: 1 / 12 },
  /** A squirrel under the snow is marked where it is once it is this close: she has to dive in beside it. */
  under: 190,
  bars: 5,
} as const;

export interface ScentSample {
  x: number;
  y: number;
  /** What she smelled there, 0..1. */
  strength: number;
  /** When, on the shift clock. */
  at: number;
}

/** The ground Moxie has had her nose on, and what she smelled there. Hers alone: it is built from what the rules publish. */
export class ScentMemory {
  readonly samples: ScentSample[] = [];

  reset(): void {
    this.samples.length = 0;
  }

  /** Her nose is down at `pos` and has `strength`. A patch she is still standing on is the same sample, brought up to date. */
  note(pos: Vec, strength: number, now: number): void {
    const M = SCENT_HUD.memory;
    this.prune(pos, now);
    const k = Math.min(1, Math.max(0, Number.isFinite(strength) ? strength : 0));
    const last = this.samples[this.samples.length - 1];
    if (last && Math.hypot(last.x - pos.x, last.y - pos.y) < M.spacing) {
      last.strength = k;
      last.at = now;
      return;
    }
    this.samples.push({ x: pos.x, y: pos.y, strength: k, at: now });
    if (this.samples.length > M.keep) this.samples.splice(0, this.samples.length - M.keep);
  }

  /** Forget what is old, what is on another mountain, and everything if the clock has gone back to a new shift. */
  prune(pos: Vec, now: number): void {
    const M = SCENT_HUD.memory;
    const list = this.samples;
    if (list.length && now < list[list.length - 1].at - 1e-6) list.length = 0;
    let keep = 0;
    for (const s of list) {
      if (now - s.at > M.age || Math.hypot(s.x - pos.x, s.y - pos.y) > M.reach) continue;
      list[keep++] = s;
    }
    list.length = keep;
  }

  /** The strongest patch she remembers, if any had a scent. */
  best(): ScentSample | null {
    let best: ScentSample | null = null;
    for (const s of this.samples) if (s.strength > 0 && (!best || s.strength >= best.strength)) best = s;
    return best;
  }

  /**
   * Which way the scent grows across what she has sampled, and how sure that is, 0..1. A plane through the samples
   * by least squares, the newer ones counting for more. Null when there is too little to go on: too few patches,
   * all in one place, or no change between them.
   */
  lead(pos: Vec, now: number): { toward: Vec; sure: number } | null {
    const F = SCENT_HUD.fit;
    let w = 0, mx = 0, my = 0, ms = 0, n = 0;
    for (const s of this.samples) {
      if (now - s.at > F.fresh || Math.hypot(s.x - pos.x, s.y - pos.y) > F.within) continue;
      const k = 0.35 + 0.65 * (1 - (now - s.at) / F.fresh);
      w += k; mx += k * s.x; my += k * s.y; ms += k * s.strength; n++;
    }
    if (n < F.samples || w <= 0) return null;
    mx /= w; my /= w; ms /= w;
    let sxx = 0, sxy = 0, syy = 0, sxs = 0, sys = 0;
    for (const s of this.samples) {
      if (now - s.at > F.fresh || Math.hypot(s.x - pos.x, s.y - pos.y) > F.within) continue;
      const k = 0.35 + 0.65 * (1 - (now - s.at) / F.fresh);
      const dx = s.x - mx, dy = s.y - my, ds = s.strength - ms;
      sxx += k * dx * dx; sxy += k * dx * dy; syy += k * dy * dy; sxs += k * dx * ds; sys += k * dy * ds;
    }
    const spread = Math.sqrt((sxx + syy) / w);
    if (spread < F.spread) return null;
    // A straight run of samples says nothing about either side of it: the ridge keeps the answer along the run.
    const ridge = (sxx + syy) * 0.03 + 1e-6;
    const a = sxx + ridge, d = syy + ridge;
    const det = a * d - sxy * sxy;
    if (!(det > 0)) return null;
    const gx = (sxs * d - sys * sxy) / det;
    const gy = (sys * a - sxs * sxy) / det;
    const g = Math.hypot(gx, gy);
    const change = g * spread * 2;
    if (!(g > 0) || change < F.change) return null;
    return { toward: { x: gx / g, y: gy / g }, sure: Math.min(1, change / F.sure) };
  }

  /** Against the last patch a few strides back: is where she stands now stronger, weaker or the same? */
  trend(pos: Vec, strength: number): 'warmer' | 'colder' | 'steady' | null {
    const T = SCENT_HUD.trend;
    for (let i = this.samples.length - 1; i >= 0; i--) {
      const s = this.samples[i];
      if (Math.hypot(s.x - pos.x, s.y - pos.y) < T.back) continue;
      const d = strength - s.strength;
      return d >= T.change - 1e-9 ? 'warmer' : d <= -T.change + 1e-9 ? 'colder' : 'steady';
    }
    return null;
  }
}

export interface ScentHudInput {
  /** The shift clock, in seconds. */
  now: number;
  pos: Vec;
  /** The way she faces, a unit vector on the map. */
  facing: Vec;
  noseDown: boolean;
  /** `control.moxie.clue`: what her nose has, 0..1. */
  clue: number;
  /** `control.moxie.digProgress`. */
  dig: number;
  /** The rules have offered Investigate where she stands. */
  investigate: boolean;
  /** People and squirrels are both about (the tree wells): the words say which this is. */
  mixed?: boolean;
  /** Her day off: the squirrel her nose is on, as the rules give it. Null on any other day. */
  hunt: { strength: number; toward: Vec | null; distance: number | null; under: boolean; over: boolean } | null;
  /**
   * Taking point on a slide: what her nose and ears have of whoever is still under the snow. `what` is which of them
   * it is; a whistle or a shout gives a bearing and no distance. Left out on any other day.
   */
  rescue?: {
    cars?: boolean;
    what: 'scent' | 'whistle' | 'voice' | 'radio' | null; strength: number; toward: Vec | null; distance: number | null; under: boolean;
    /** How many are still to find, and whether the search is over. */
    left: number; over: boolean;
    /** She is pawing at a hole already marked, beside the ones digging. */
    helping: boolean;
  } | null;
  /** What her ears are turned to (HeliDropSim.moxieEars): someone calling from under the snow, or a squirrel. Left out, nothing. */
  ears?: { toward: Vec; on: 'human' | 'squirrel' } | null;
  /**
   * Everything she can hear, from moxie-hearing.ts: her hearing is far better than her crew's, so the ring carries
   * a compass of it, a ripple on the rim for each squirrel she hears and the last call from under the snow.
   */
  heard?: readonly Heard[];
  memory: ScentMemory;
}

export interface ScentHudModel {
  mode: 'hunt' | 'search' | 'rescue';
  /** Whose scent it is, where the rules say: it sets the colour. A person is warm orange, a squirrel green. */
  subject: 'human' | 'squirrel' | null;
  /** How much of itself it shows, 0..1: faint with nothing to say, full on a strong scent. 0 is not drawn at all. */
  presence: number;
  strength: number;
  bars: number;
  noseDown: boolean;
  /** Which way, a unit vector on the map; and how sure, 0..1. A squirrel on the air is sure. */
  toward: Vec | null;
  sure: number;
  /** True when `toward` is worked out from her own samples and not given by the rules. */
  inferred: boolean;
  /** How far, in world units, where the rules say. */
  distance: number | null;
  /** The scent is of something under the snow. */
  under: boolean;
  /** Where to mark the snow itself: a squirrel under it, close by. */
  spot: Vec | null;
  /** She is on it: Investigate, or dive in. */
  here: boolean;
  trend: 'warmer' | 'colder' | 'steady' | null;
  /** The ground she has sampled, oldest first. `fade` is 1 for now, falling to 0 as it is forgotten. */
  trail: { x: number; y: number; strength: number; fade: number }[];
  /** The strongest patch she remembers that she is not standing on. */
  best: { x: number; y: number; strength: number } | null;
  dig: number;
  /** Which way her ears are turned and to what: a pair of ears on the rim, on that side. Null with nothing to listen to. */
  ears: { toward: Vec; on: 'human' | 'squirrel' } | null;
  /** What she hears, a ripple on the rim each: the call from under the snow first, then squirrels nearest first. */
  heard: Heard[];
  title: string;
  detail: string;
}

const earsOf = (input: ScentHudInput): ScentHudModel['ears'] => (input.ears ? { toward: { x: input.ears.toward.x, y: input.ears.toward.y }, on: input.ears.on } : null);
const heardOf = (input: ScentHudInput): Heard[] => (input.heard ?? []).map((h) => ({ toward: { x: h.toward.x, y: h.toward.y }, far: h.far, on: h.on, loud: h.loud }));

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);

export function scentBarsOf(strength: number): number {
  if (!(strength > 0)) return 0;
  return Math.max(1, Math.min(SCENT_HUD.bars, Math.round(strength * SCENT_HUD.bars)));
}

/** Where a direction lies from the way she faces, in a word or two. */
export function bearingWords(toward: Vec, facing: Vec): string {
  const along = toward.x * facing.x + toward.y * facing.y;
  const across = facing.x * toward.y - facing.y * toward.x;
  if (along > 0.92) return 'ahead';
  if (along < -0.92) return 'behind';
  const side = across > 0 ? 'right' : 'left';
  return along > 0.38 ? `ahead ${side}` : along < -0.38 ? `behind ${side}` : side;
}

const metresWords = (units: number): string => `${Math.max(1, Math.round(toMetres(units)))} m`;

export function scentHudModel(input: ScentHudInput): ScentHudModel {
  const { pos, facing, memory, now } = input;
  const dig = clamp01(input.dig);
  if (input.hunt) {
    const h = input.hunt;
    const strength = h.over ? 0 : clamp01(h.strength);
    const toward = strength > 0 && h.toward ? { x: h.toward.x, y: h.toward.y } : null;
    const distance = strength > 0 && h.distance !== null && Number.isFinite(h.distance) ? h.distance : null;
    const under = strength > 0 && h.under;
    const spot = under && toward && distance !== null && distance <= SCENT_HUD.under ? { x: pos.x + toward.x * distance, y: pos.y + toward.y * distance } : null;
    const here = strength > 0 && !toward;
    const how = strength > 0.8 ? 'Very close' : strength > 0.55 ? 'Strong scent' : strength > 0.3 ? 'Squirrel' : 'Faint scent';
    const title = h.over ? 'Back to the copter' : strength <= 0 ? 'Nothing on the air' : input.mixed ? 'Squirrel, not a person' : here ? 'Right here!' : under ? 'Under the snow' : how;
    const where = [toward ? bearingWords(toward, facing) : '', distance !== null && toward ? metresWords(distance) : ''].filter(Boolean).join(' · ');
    // Nothing on the air, but her ears have one: which way, and how far.
    const heard = h.over ? [] : heardOf(input);
    const ear = heard.find((e) => e.on === 'squirrel' && e.far !== null);
    const hears = ear ? `Hears one ${bearingWords(ear.toward, facing)} · ${metresWords(ear.far!)}` : '';
    const detail = h.over ? '' : strength <= 0 ? hears || 'Head for the trees' : under ? [where, 'dive in beside it'].filter(Boolean).join(' · ') : where;
    return {
      mode: 'hunt', subject: 'squirrel', presence: h.over ? 0 : strength > 0 ? 0.6 + 0.4 * strength : ear ? 0.5 : 0.3, strength, bars: scentBarsOf(strength), noseDown: input.noseDown,
      toward, sure: toward ? 1 : 0, inferred: false, distance, under, spot, here, trend: null, trail: [], best: null, dig, ears: h.over ? null : earsOf(input), heard, title, detail,
    };
  }

  if (input.rescue) {
    const r = input.rescue;
    const quiet = r.over || r.left <= 0;
    const strength = quiet ? 0 : clamp01(r.strength);
    const under = !quiet && r.under;
    const toward = !quiet && !under && strength > 0 && r.toward ? { x: r.toward.x, y: r.toward.y } : null;
    const distance = toward && r.what === 'scent' && r.distance !== null && Number.isFinite(r.distance) ? r.distance : null;
    const heard = r.cars ? (r.what === 'whistle' ? 'A car horn' : r.what === 'voice' ? 'Shouting' : r.what === 'radio' ? 'A phone ringing' : '')
      : r.what === 'whistle' ? 'Whistle' : r.what === 'voice' ? 'A shout' : r.what === 'radio' ? 'Radio crackle' : '';
    const how = strength > 0.75 ? 'Very strong scent' : strength > 0.5 ? 'Strong scent' : 'Human scent';
    const title = r.helping ? 'Digging' : quiet ? (r.over ? 'Search over' : 'All found') : under ? 'Right under you!'
      : toward ? (heard || how) : strength > 0 ? 'Faint scent' : 'Nothing yet';
    const where = [toward ? bearingWords(toward, facing) : '', distance !== null ? metresWords(distance) : ''].filter(Boolean).join(' · ');
    const detail = r.helping ? 'move to stop' : quiet ? (r.over ? '' : 'stand at a mark to dig, or switch to the Lead') : dig > 0 ? 'someone is under here' : under ? 'dig: Investigate'
      : toward ? where : strength > 0 ? (input.noseDown ? 'cast about' : 'nose down to place it') : input.noseDown ? 'work across the debris' : 'nose down smells further';
    // The spot is marked only where her nose has it to the stride: a sound never says how far.
    const spot = toward && distance !== null && distance <= SCENT_HUD.under ? { x: pos.x + toward.x * distance, y: pos.y + toward.y * distance } : null;
    return {
      mode: 'rescue', subject: 'human', presence: r.over ? 0 : quiet ? 0.3 : strength > 0 ? 0.6 + 0.4 * strength : 0.34, strength, bars: scentBarsOf(strength), noseDown: input.noseDown,
      toward, sure: toward ? (r.what === 'scent' ? 1 : 0.55) : 0, inferred: toward !== null && r.what !== 'scent', distance, under, spot, here: under, trend: null,
      trail: [], best: null, dig, ears: r.over ? null : earsOf(input), heard: quiet ? [] : heardOf(input), title, detail,
    };
  }

  const noseDown = input.noseDown || dig > 0;
  const strength = noseDown ? clamp01(input.clue) : 0;
  memory.prune(pos, now);
  const M = SCENT_HUD.memory;
  const trail = memory.samples.map((s) => ({ x: s.x, y: s.y, strength: s.strength, fade: clamp01(1 - (now - s.at) / M.age) }));
  const strongest = memory.best();
  const best = strongest && Math.hypot(strongest.x - pos.x, strongest.y - pos.y) > M.spacing * 1.5 && strongest.strength > strength
    ? { x: strongest.x, y: strongest.y, strength: strongest.strength } : null;
  const read = noseDown ? memory.lead(pos, now) : null;
  const trend = noseDown ? memory.trend(pos, strength) : null;
  const here = noseDown && input.investigate;
  const bars = scentBarsOf(strength);
  const title = !noseDown ? 'Nose up' : here ? 'Investigate here' : bars === 0 ? 'No scent here' : bars <= 2 ? 'Trace scent' : bars === 3 ? 'Scent' : 'Strong scent';
  const detail = !noseDown ? (trail.length ? 'Nose down to pick it up again' : '')
    : dig > 0 ? 'Pawing at the snow'
    : here ? ''
    : [trend === 'warmer' ? 'Warmer' : trend === 'colder' ? 'Colder' : trend === 'steady' && strength > 0 ? 'Steady' : '',
      read ? `stronger ${bearingWords(read.toward, facing)}` : strength > 0 ? 'cast about to find which way' : trail.length > 2 ? 'try other ground' : ''].filter(Boolean).join(' · ');
  // Nose up there is only what she remembers, and that only while some of it is still fresh.
  const remembered = trail.reduce((most, t) => Math.max(most, t.fade), 0);
  return {
    mode: 'search', subject: null, presence: noseDown ? 0.62 + 0.38 * strength : remembered > 0 ? 0.34 * Math.min(1, remembered * 3) : 0,
    strength, bars, noseDown, toward: read ? read.toward : null, sure: read ? read.sure : 0, inferred: read !== null, distance: null, under: false,
    spot: null, here, trend, trail, best, dig, ears: earsOf(input), heard: heardOf(input), title, detail,
  };
}

// --- painting ----------------------------------------------------------------

export interface ScentHudView {
  /** The canvas, in CSS pixels. */
  width: number;
  height: number;
  /** A point of the snow on the canvas, in CSS pixels, or null when it is behind the lens. */
  project(world: Vec): { x: number; y: number } | null;
  /** Seconds, for what moves. */
  time: number;
  /** Reduced motion: nothing sweeps or pulses. */
  still: boolean;
  /** The part of the canvas the rest of the HUD leaves clear: the words are kept inside it. */
  clear: { l: number; t: number; r: number; b: number };
}

const HUMAN_STOPS: [number, [number, number, number]][] = [[0, [132, 214, 255]], [0.34, [255, 226, 150]], [0.68, [255, 164, 64]], [1, [255, 98, 58]]];
/** A squirrel: the same cold blue, warming to green and never to orange, so it cannot be taken for a person. */
const SQUIRREL_STOPS: [number, [number, number, number]][] = [[0, [132, 214, 255]], [0.34, [168, 236, 170]], [0.68, [84, 214, 108]], [1, [26, 178, 74]]];

/** Cold to hot: ice blue, pale gold, amber, ember. For a squirrel the warm end is green instead. */
export function scentColour(heat: number, subject: 'human' | 'squirrel' | null = null): [number, number, number] {
  const stops = subject === 'squirrel' ? SQUIRREL_STOPS : HUMAN_STOPS;
  const t = clamp01(heat);
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i];
    const [t0, c0] = stops[i - 1];
    if (t <= t1) {
      const k = (t - t0) / (t1 - t0);
      return [Math.round(c0[0] + (c1[0] - c0[0]) * k), Math.round(c0[1] + (c1[1] - c0[1]) * k), Math.round(c0[2] + (c1[2] - c0[2]) * k)];
    }
  }
  return stops[stops.length - 1][1];
}

const rgba = (c: readonly [number, number, number], a: number): string => `rgba(${c[0]},${c[1]},${c[2]},${clamp01(a).toFixed(3)})`;

/** How many CSS pixels a world unit of snow covers where she stands: the most of it, looking along the snow. 0 when she is not in the picture. */
export function scentScale(view: Pick<ScentHudView, 'project'>, pos: Vec): number {
  const at = view.project(pos);
  if (!at) return 0;
  let per = 0;
  for (const [dx, dy] of [[12, 0], [0, 12], [-12, 0], [0, -12]] as const) {
    const p = view.project({ x: pos.x + dx, y: pos.y + dy });
    if (p) per = Math.max(per, Math.hypot(p.x - at.x, p.y - at.y) / 12);
  }
  return per;
}

/** How big the ring is on the snow, in world units, for it to be about `SCENT_HUD.ring.px` across the screen. */
export function scentRingRadius(view: Pick<ScentHudView, 'project'>, pos: Vec): number {
  const R = SCENT_HUD.ring;
  const per = scentScale(view, pos);
  if (!(per > 0)) return R.min;
  return Math.min(R.max, Math.max(R.min, R.px / per));
}

export function drawScentHud(ctx: CanvasRenderingContext2D, view: ScentHudView, model: ScentHudModel, pos: Vec): void {
  ctx.clearRect(0, 0, view.width, view.height);
  if (!(model.presence > 0)) return;
  const centre = view.project(pos);
  if (!centre) return;
  const radius = scentRingRadius(view, pos);
  // From high above, a stride is a few pixels: the patches she has sampled are drawn smaller, so they stay apart.
  const dot = Math.min(1, Math.max(0.4, scentScale(view, pos) / 4.5));
  const show = model.presence;
  const colour = (h: number): [number, number, number] => scentColour(h, model.subject);
  const t = view.still ? 0 : view.time;
  const heat = model.mode !== 'search' ? 0.3 + 0.7 * model.strength : model.strength;
  const lit = colour(model.strength > 0 ? heat : 0);
  // On white snow a pale line is no line at all: the cold colour is a clear blue, and every line that matters has
  // a darker, softer one under it.
  const cool: [number, number, number] = [44, 148, 214];
  const ink: [number, number, number] = [10, 30, 52];
  const pale: [number, number, number] = [204, 234, 255];
  const breathe = view.still ? 1 : 0.86 + 0.14 * Math.sin(t * (model.here ? 7.5 : 2.4 + 2.2 * model.strength));
  const at = (angle: number, r: number): { x: number; y: number } | null => view.project({ x: pos.x + Math.cos(angle) * r, y: pos.y + Math.sin(angle) * r });
  /** A run of points on the snow as one path. A point behind the lens breaks the line and it starts again past it. */
  const trace = (points: ({ x: number; y: number } | null)[], close = false): boolean => {
    let pen = false;
    let drawn = false;
    let whole = true;
    ctx.beginPath();
    for (const p of points) {
      if (!p) { pen = false; whole = false; continue; }
      if (pen) ctx.lineTo(p.x, p.y);
      else ctx.moveTo(p.x, p.y);
      pen = drawn = true;
    }
    if (close && whole && drawn) ctx.closePath();
    return drawn;
  };
  const circle = (r: number, n = 56, cx = pos.x, cy = pos.y): ({ x: number; y: number } | null)[] => {
    const out: ({ x: number; y: number } | null)[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      out.push(view.project({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }));
    }
    return out;
  };

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // The ground she has had her nose on: cold patches as small pale rings, the rest filled, warmer and bigger.
  for (const s of model.trail) {
    const p = view.project(s);
    if (!p) continue;
    const a = show * (0.25 + 0.75 * s.fade);
    if (s.strength <= 0) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.6 * Math.max(0.7, dot), 0, Math.PI * 2);
      ctx.strokeStyle = rgba(cool, 0.7 * a);
      ctx.lineWidth = 1.5;
      ctx.stroke();
      continue;
    }
    const c = colour(s.strength);
    const r = (3 + 5.5 * s.strength) * dot;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 2.1, 0, Math.PI * 2);
    ctx.fillStyle = rgba(c, 0.13 * a);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = rgba(c, 0.62 * a);
    ctx.fill();
  }

  // The strongest patch she remembers: a small ring on the snow and a pin standing in it.
  if (model.best) {
    const c = colour(model.best.strength);
    if (trace(circle(9, 20, model.best.x, model.best.y), true)) {
      ctx.strokeStyle = rgba(ink, 0.3 * show);
      ctx.lineWidth = 3.8;
      ctx.stroke();
      ctx.strokeStyle = rgba(c, 0.9 * show);
      ctx.lineWidth = 1.9;
      ctx.stroke();
    }
    const p = view.project(model.best);
    if (p) {
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x, p.y - 20);
      ctx.strokeStyle = rgba(c, 0.85 * show);
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(p.x, p.y - 23, 3.4, 0, Math.PI * 2);
      ctx.fillStyle = rgba(c, 0.9 * show);
      ctx.fill();
    }
  }

  // The ring: a soft wide band under a fine bright line, with a dashed inner ring that turns slowly.
  const ring = circle(radius);
  if (trace(ring, true)) {
    ctx.strokeStyle = rgba(model.strength > 0 ? lit : cool, 0.2 * show * breathe);
    ctx.lineWidth = 11;
    ctx.stroke();
    ctx.strokeStyle = rgba(ink, 0.3 * show);
    ctx.lineWidth = 4.4;
    ctx.stroke();
    ctx.strokeStyle = rgba(model.strength > 0 ? lit : cool, (0.72 + 0.23 * model.strength) * show * breathe);
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
  if (trace(circle(radius * 1.3, 56), true)) {
    ctx.setLineDash([4, 9]);
    ctx.lineDashOffset = -t * 9;
    ctx.strokeStyle = rgba(cool, 0.62 * show);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // Marks round the rim, as on a compass: a longer one every quarter.
  ctx.beginPath();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const from = at(a, radius * 1.03);
    const to = at(a, radius * (i % 6 === 0 ? 1.16 : 1.09));
    if (!from || !to) continue;
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
  }
  ctx.strokeStyle = rgba(ink, 0.5 * show);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Her ears: a pair of pricked ears standing on the outer ring on the side the sound is, orange for a person calling
  // and green for a squirrel. The 2-D map cannot turn the ears on her head, so this is where it shows there.
  if (model.ears) {
    const angle = Math.atan2(model.ears.toward.y, model.ears.toward.x);
    const tint = scentColour(0.85, model.ears.on);
    const flick = view.still ? 0 : Math.sin(t * 6) * 0.02;
    for (const side of [-1, 1]) {
      const a = angle + side * (0.17 + flick);
      const ear = [at(a - 0.1, radius * 1.3), at(a + side * 0.03, radius * 1.74), at(a + 0.1, radius * 1.3)];
      if (!trace(ear, true)) continue;
      ctx.fillStyle = rgba(tint, 0.92 * show);
      ctx.fill();
      ctx.strokeStyle = rgba(ink, 0.75 * show);
      ctx.lineWidth = 1.6;
      ctx.stroke();
      const inner = [at(a - 0.045, radius * 1.36), at(a + side * 0.02, radius * 1.6), at(a + 0.045, radius * 1.36)];
      if (trace(inner, true)) {
        ctx.fillStyle = rgba([255, 236, 214], 0.85 * show);
        ctx.fill();
      }
    }
  }

  // Her hearing: a ripple coming in to the ring from each thing she hears, beyond her ears, louder the bolder. The
  // nearest squirrel says how far; a call from under the snow is a bearing only, so it says nothing of distance.
  let told = false;
  for (const h of model.heard) {
    const angle = Math.atan2(h.toward.y, h.toward.x);
    const tint = scentColour(0.8, h.on);
    for (let i = 0; i < 3; i++) {
      const k = view.still ? i / 3 : (t * 1.1 + i / 3) % 1;
      const r = radius * (2.55 - 0.7 * k);
      const half = 0.16 + 0.1 * (1 - k);
      const arc: ({ x: number; y: number } | null)[] = [];
      for (let n = 0; n <= 6; n++) arc.push(at(angle - half + (2 * half * n) / 6, r));
      if (!trace(arc)) continue;
      const a = show * (0.35 + 0.6 * h.loud) * Math.sin(Math.PI * (view.still ? 0.5 : k));
      ctx.strokeStyle = rgba(ink, 0.45 * a);
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = rgba(tint, a);
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
    if (!told && h.far !== null) {
      const p = at(angle, radius * 2.85);
      if (p) {
        told = true;
        ctx.font = '600 11px system-ui, -apple-system, "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const words = metresWords(h.far);
        ctx.lineWidth = 3;
        ctx.strokeStyle = rgba(ink, 0.7 * show);
        ctx.strokeText(words, p.x, p.y);
        ctx.fillStyle = rgba(tint, 0.95 * show);
        ctx.fillText(words, p.x, p.y);
      }
    }
  }

  // With a strength and no direction, the rim itself is the meter: lit round from the front as the scent grows.
  if (model.mode === 'search' && model.strength > 0) {
    const n = 12;
    const on = Math.max(1, Math.round(model.strength * n));
    for (let i = 0; i < on; i++) {
      const a0 = (i / n) * Math.PI * 2 + 0.05;
      const a1 = ((i + 1) / n) * Math.PI * 2 - 0.05;
      const arc: ({ x: number; y: number } | null)[] = [];
      for (let k = 0; k <= 5; k++) arc.push(at(a0 + ((a1 - a0) * k) / 5, radius * 0.86));
      if (!trace(arc)) continue;
      ctx.strokeStyle = rgba(colour((i + 1) / n), 0.8 * show * breathe);
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }
  // Pawing: how far through, round the rim.
  if (model.dig > 0) {
    const arc: ({ x: number; y: number } | null)[] = [];
    const end = model.dig * Math.PI * 2;
    for (let k = 0; k <= 48; k++) arc.push(at(-Math.PI / 2 + (end * k) / 48, radius * 1.0));
    if (trace(arc)) {
      ctx.strokeStyle = rgba([255, 214, 120], 0.9 * show);
      ctx.lineWidth = 4.5;
      ctx.stroke();
    }
  }

  // Which way: a fan from her out through the rim, narrower the surer it is, with chevrons running out along it.
  if (model.toward) {
    const angle = Math.atan2(model.toward.y, model.toward.x);
    const sure = clamp01(model.sure);
    const firm = model.inferred ? 0.45 + 0.55 * sure : 1;
    const half = model.inferred ? 0.62 - 0.3 * sure : 0.42 - 0.24 * model.strength;
    // It starts at the rim, clear of her, and runs out: further the stronger the scent or the surer the reading.
    const from = radius * 1.04;
    const reach = radius * (1.75 + 0.95 * (model.inferred ? sure : model.strength));
    const fan: ({ x: number; y: number } | null)[] = [];
    for (let k = 0; k <= 6; k++) fan.push(at(angle + half * 0.5 - (half * k) / 6, from));
    for (let k = 0; k <= 10; k++) fan.push(at(angle - half + (2 * half * k) / 10, reach));
    const tip = at(angle, reach);
    const root = at(angle, from);
    if (tip && root && trace(fan, true)) {
      const g = ctx.createLinearGradient(root.x, root.y, tip.x, tip.y);
      g.addColorStop(0, rgba(lit, 0.08 * show * firm));
      g.addColorStop(0.5, rgba(lit, 0.3 * show * firm));
      g.addColorStop(1, rgba(lit, 0.52 * show * firm * breathe));
      ctx.fillStyle = g;
      ctx.fill();
    }
    for (let i = 0; i < 3; i++) {
      const phase = view.still ? (i + 0.5) / 3 : (t * 0.85 + i / 3) % 1;
      const r = from + (reach - from) * (0.12 + 0.88 * phase);
      const wide = half * 0.62 * (from / r);
      const v = [at(angle - wide, r - radius * 0.13), at(angle, r), at(angle + wide, r - radius * 0.13)];
      if (!trace(v)) continue;
      const glow = Math.sin(Math.PI * phase) * show * firm;
      ctx.strokeStyle = rgba(ink, 0.34 * glow);
      ctx.lineWidth = model.inferred ? 4.6 : 5.4;
      ctx.stroke();
      ctx.strokeStyle = rgba([255, 250, 236], 0.95 * glow);
      ctx.lineWidth = model.inferred ? 2.2 : 2.8;
      ctx.stroke();
    }
    // The head of it, out past the rim.
    const head = [at(angle - 0.1, reach * 1.02), at(angle, reach * 1.02 + radius * 0.34), at(angle + 0.1, reach * 1.02)];
    if (trace(head, true)) {
      ctx.fillStyle = rgba(lit, 0.9 * show * firm);
      ctx.fill();
      ctx.strokeStyle = rgba(ink, 0.4 * show * firm);
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    // A marker standing up from the snow at the end of it: with the camera low, the fan lies nearly edge on, and
    // this is what says which way.
    const foot = at(angle, reach * 1.02 + radius * 0.17);
    if (foot) {
      const bob = view.still ? 0 : Math.sin(t * 3.2) * 2.5;
      const top = foot.y - 34 - bob;
      ctx.beginPath();
      ctx.moveTo(foot.x, foot.y);
      ctx.lineTo(foot.x, top + 9);
      ctx.strokeStyle = rgba(ink, 0.32 * show * firm);
      ctx.lineWidth = 3.6;
      ctx.stroke();
      ctx.strokeStyle = rgba(lit, 0.9 * show * firm);
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(foot.x, top - 9);
      ctx.lineTo(foot.x + 8, top);
      ctx.lineTo(foot.x, top + 9);
      ctx.lineTo(foot.x - 8, top);
      ctx.closePath();
      ctx.fillStyle = rgba(lit, (model.inferred ? 0.55 + 0.4 * sure : 0.95) * show);
      ctx.fill();
      ctx.strokeStyle = rgba(ink, 0.55 * show);
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  // Something under the snow close by: rings spreading on the snow over it.
  if (model.spot) {
    for (let i = 0; i < 2; i++) {
      const phase = view.still ? 0.35 + 0.4 * i : (t * 0.7 + i * 0.5) % 1;
      if (!trace(circle(6 + 20 * phase, 22, model.spot.x, model.spot.y), true)) continue;
      ctx.strokeStyle = rgba([255, 226, 150], (1 - phase) * 0.85 * show);
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  // On it: the whole ring answers.
  if (model.here) {
    const phase = view.still ? 0.5 : (t * 1.1) % 1;
    if (trace(circle(radius * (0.25 + 0.75 * phase), 40), true)) {
      ctx.strokeStyle = rgba(colour(1), (1 - phase) * 0.8 * show);
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  // The words, on a dark see-through plate under the ring, with the bars beside them.
  let low = centre.y;
  let top = centre.y;
  for (const p of ring) {
    if (p && p.y > low) low = p.y;
    if (p && p.y < top) top = p.y;
  }
  const text = model.detail ? `${model.title.toUpperCase()}  ·  ${model.detail}` : model.title.toUpperCase();
  ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", sans-serif';
  const pips = SCENT_HUD.bars;
  const pipsWide = pips * 9 + 6;
  const wide = Math.ceil(ctx.measureText(text).width) + pipsWide + 22;
  const high = 24;
  const c = view.clear;
  const x = Math.round(Math.min(Math.max(centre.x - wide / 2, c.l + 6), Math.max(c.l + 6, c.r - wide - 6)));
  // Under the ring, or as low as the HUD leaves room for. With no room under it, at the top of what the HUD leaves
  // clear: just over the ring would be across her, standing in it, in a view from behind her.
  const under = Math.min(low + 14, c.b - high - 6);
  const y = Math.round(Math.min(Math.max(under >= centre.y + 44 ? under : c.t + 6, c.t + 6), Math.max(c.t + 6, c.b - high - 6)));
  ctx.beginPath();
  const round = 12;
  ctx.moveTo(x + round, y);
  ctx.arcTo(x + wide, y, x + wide, y + high, round);
  ctx.arcTo(x + wide, y + high, x, y + high, round);
  ctx.arcTo(x, y + high, x, y, round);
  ctx.arcTo(x, y, x + wide, y, round);
  ctx.closePath();
  ctx.fillStyle = `rgba(9,18,28,${(0.58 * Math.min(1, show + 0.25)).toFixed(3)})`;
  ctx.fill();
  ctx.strokeStyle = rgba(model.strength > 0 ? lit : pale, 0.5 * show);
  ctx.lineWidth = 1;
  ctx.stroke();
  for (let i = 0; i < pips; i++) {
    ctx.beginPath();
    ctx.arc(x + 13 + i * 9, y + high / 2, 3, 0, Math.PI * 2);
    if (i < model.bars) {
      ctx.fillStyle = rgba(colour((i + 1) / pips), 0.95 * Math.min(1, show + 0.2));
      ctx.fill();
    } else {
      ctx.strokeStyle = rgba(pale, 0.55 * Math.min(1, show + 0.2));
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  ctx.fillStyle = `rgba(240,248,255,${Math.min(1, show + 0.3).toFixed(3)})`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, x + pipsWide + 12, y + high / 2 + 0.5);
  ctx.restore();
}
