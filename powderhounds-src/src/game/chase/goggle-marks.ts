// What the Lead's goggles pick out in First-Person: tree wells, downfall and the cliffs too big to ride, marked where
// they are on the snow ahead; whatever stands in the line they are riding, a trunk, a boulder or rock, that they would
// hit if they held it; and the jumps, each with its call: a green light when the speed and the line suit a clean
// landing, or what is wrong (too slow, too hot, not square, a trick to land), the powder pillows coming up too, and on
// a Tomas day which of them he hit. Pure numbers: the scene hands in what the mountain has near the Lead, and a
// forecast of the landing; the overlay draws what comes back.

import type { Vec } from '../../sim/geometry';
import type { ObstacleKind } from '../../sim/obstacles';
import type { NaturalFeature } from '../../sim/natural-features';
import type { RegionDebris } from '../../sim/region';
import type { LethalCliff } from '../../sim/wild-hazards';

export type GoggleMarkKind = 'well' | 'downfall' | 'cliff' | 'line' | 'jump' | 'pillow';
/** A jump's call: go, too slow to leave the lip, too hot to land clean, not square to it, or a trick to land. */
export type JumpCall = 'go' | 'slow' | 'hot' | 'square' | 'trick';

export interface GoggleMark {
  kind: GoggleMarkKind;
  /** Steady from frame to frame, for easing a mark in and out. */
  key: string;
  x: number;
  y: number;
  /** Height over the snow to draw it at: a trunk's top, the lip of a jump. */
  over: number;
  /** World units from the Lead. */
  far: number;
  /** The words in the lens. */
  label: string;
  call?: JumpCall;
}

export const GOGGLE_SCAN = {
  /** How far ahead each is picked out, world units (5 to a metre). */
  reach: { well: 170, downfall: 220, cliff: 460, jump: 300, pillow: 160 },
  /** The most of each in the lens at once. */
  most: { well: 4, downfall: 3, cliff: 2, line: 1, jump: 2, pillow: 1 },
  /**
   * In the line: what the Lead would hit holding the way they are going, this many seconds ahead at their speed, no
   * nearer than `near` and no further than `far`, a rider's half-width either side and `slack` more. Not at a crawl.
   */
  line: { seconds: 1.8, near: 60, far: 260, slack: 2, moving: 20, step: 8 },
  /** Only what is ahead: within this angle of the way the eyes look, either side. */
  cone: 1.05,
  /** A jump is called only when the Lead is coming at it from its run-in and this near square to it. */
  jumpCone: 0.75,
  /** Lips nearer each other than this are one jump to a rider, called once. */
  together: 40,
  /** Downfall a rider could not ride over without leaving the snow. */
  standsOver: 1.2,
} as const;

export interface GoggleScanInput {
  at: Vec;
  /** The way the eyes look, as a map angle. */
  look: number;
  /** The way the Lead is travelling, as a map angle, and how fast, in world units a second. */
  heading: number;
  speed: number;
  /** Trees with a well round them near the Lead, and how far out each well runs. */
  wells: readonly { pos: Vec; r: number }[];
  debris: readonly RegionDebris[];
  cliffs: readonly LethalCliff[];
  features: readonly NaturalFeature[];
  /** Whether a flight off `f` at `speed` lands clean, by the rules' own forecast. */
  lands: (f: NaturalFeature, speed: number) => boolean;
  /** Trunks, boulders, stumps, logs and bushes near the Lead, as the rules have them; and whether a point is rock. */
  obstacles?: readonly { kind: ObstacleKind; pos: Vec; r: number; height?: number }[];
  rockAt?: (p: Vec) => boolean;
  /** The jumps Tomas hit on this lap, by id: the ones to match. */
  tomasHit?: ReadonlySet<string>;
  /** World units a second to km/h, for the words. */
  kmh: (speed: number) => number;
}

const wrapAngle = (a: number): number => {
  let d = a % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** Whether a point is ahead of the eyes, within `cone` of the way they look. */
export function inCone(at: Vec, look: number, p: Vec, cone: number = GOGGLE_SCAN.cone): boolean {
  return Math.abs(wrapAngle(Math.atan2(p.y - at.y, p.x - at.x) - look)) <= cone;
}

/** The nearest point of a polyline to `p`. */
function nearestOn(line: readonly Vec[], p: Vec): { point: Vec; distance: number } {
  let best = { point: line[0], distance: Infinity };
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const L = dx * dx + dy * dy;
    const t = L > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
    const q = { x: a.x + dx * t, y: a.y + dy * t };
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < best.distance) best = { point: q, distance: d };
  }
  return best;
}

/**
 * The call on a jump at this speed and heading: square to its lip, fast enough to leave it, and slow enough to land
 * clean. A lip that needs a trick brought round to land is called as such, however it is come at.
 */
export function callJump(f: NaturalFeature, speed: number, heading: number, lands: (f: NaturalFeature, speed: number) => boolean): JumpCall {
  const square = Math.cos(heading) * f.forward.x + Math.sin(heading) * f.forward.y;
  if (square < (f.square ?? 0.89)) return 'square';
  if (speed < f.minSpeed) return 'slow';
  if (!lands(f, speed)) return 'hot';
  return f.trickToLand ? 'trick' : 'go';
}

/** What stands in the line, in the lens's words. */
export const LINE_WORDS: Record<ObstacleKind | 'rock', string> = {
  tree: 'Tree', bush: 'Krummholz', boulder: 'Boulder', log: 'Log', stump: 'Stump', rock: 'Rocks',
};

/**
 * What the Lead would hit holding their line: the nearest trunk, boulder or bush whose edge their path at this
 * heading passes inside a rider's width of, within a reach that grows with their speed; or the first rock it runs
 * into. Something low enough to ride over is not in the way. Null with nothing there, or barely moving.
 */
export function inTheLine(input: GoggleScanInput): GoggleMark | null {
  const L = GOGGLE_SCAN.line;
  if (input.speed < L.moving) return null;
  const reach = Math.max(L.near, Math.min(L.far, input.speed * L.seconds));
  const dx = Math.cos(input.heading);
  const dy = Math.sin(input.heading);
  let best: GoggleMark | null = null;
  for (const o of input.obstacles ?? []) {
    if (o.height !== undefined && o.height < GOGGLE_SCAN.standsOver) continue;
    const rx = o.pos.x - input.at.x;
    const ry = o.pos.y - input.at.y;
    const along = rx * dx + ry * dy;
    if (along <= o.r || along - o.r > reach) continue;
    const across = Math.abs(rx * dy - ry * dx);
    if (across > o.r + 5 + L.slack) continue;
    const far = Math.max(0, along - o.r);
    if (best && best.far <= far) continue;
    const over = o.kind === 'tree' ? 10 : o.height !== undefined ? Math.min(8, o.height) : o.kind === 'boulder' ? Math.min(10, o.r * 0.7) : 3;
    best = { kind: 'line', key: `line:${Math.round(o.pos.x)},${Math.round(o.pos.y)}`, x: o.pos.x, y: o.pos.y, over, far, label: `${LINE_WORDS[o.kind]} · in your line` };
  }
  if (input.rockAt) {
    const until = best ? best.far : reach;
    for (let d = L.step; d <= until; d += L.step) {
      const p = { x: input.at.x + dx * d, y: input.at.y + dy * d };
      if (!input.rockAt(p)) continue;
      return { kind: 'line', key: `line:rock:${Math.round(p.x / 20)},${Math.round(p.y / 20)}`, x: p.x, y: p.y, over: 2, far: d, label: `${LINE_WORDS.rock} · in your line` };
    }
  }
  return best;
}

export const JUMP_WORDS: Record<JumpCall, string> = {
  go: 'Green light',
  slow: 'Too slow',
  hot: 'Too hot · check speed',
  square: 'Square up',
  trick: 'Trick to land',
};

/** What the goggles pick out ahead of the Lead, nearest first within each kind. */
export function goggleMarks(input: GoggleScanInput): GoggleMark[] {
  const { at, look } = input;
  const R = GOGGLE_SCAN.reach;
  const out: GoggleMark[] = [];
  const take = (list: GoggleMark[], most: number): void => {
    list.sort((a, b) => a.far - b.far);
    out.push(...list.slice(0, most));
  };

  const wells: GoggleMark[] = [];
  for (const w of input.wells) {
    const far = Math.hypot(w.pos.x - at.x, w.pos.y - at.y);
    if (far > R.well || far < 4 || !inCone(at, look, w.pos)) continue;
    wells.push({ kind: 'well', key: `well:${Math.round(w.pos.x)},${Math.round(w.pos.y)}`, x: w.pos.x, y: w.pos.y, over: 0, far, label: 'Tree well' });
  }
  take(wells, GOGGLE_SCAN.most.well);

  const fallen: GoggleMark[] = [];
  for (const d of input.debris) {
    if (d.kind !== 'log' && d.kind !== 'leaning' && d.kind !== 'buried-log' && d.kind !== 'branches') continue;
    if (d.kind === 'buried-log' && d.height < GOGGLE_SCAN.standsOver) continue;
    const near = d.a.x === d.b.x && d.a.y === d.b.y ? { point: d.a, distance: Math.hypot(d.a.x - at.x, d.a.y - at.y) } : nearestOn([d.a, d.b], at);
    if (near.distance > R.downfall || !inCone(at, look, near.point)) continue;
    const words = d.kind === 'leaning' ? 'Leaning tree' : d.kind === 'branches' ? 'Branches' : d.kind === 'buried-log' ? 'Buried log' : 'Downfall';
    fallen.push({ kind: 'downfall', key: `down:${d.id}`, x: near.point.x, y: near.point.y, over: Math.min(d.height, 8), far: near.distance, label: words });
  }
  take(fallen, GOGGLE_SCAN.most.downfall);

  const cliffs: GoggleMark[] = [];
  for (const c of input.cliffs) {
    const near = nearestOn(c.edge, at);
    if (near.distance > R.cliff || !inCone(at, look, near.point, GOGGLE_SCAN.cone + 0.25)) continue;
    const metres = Math.round(c.height * 0.2);
    cliffs.push({ kind: 'cliff', key: `cliff:${c.id}`, x: near.point.x, y: near.point.y, over: 0, far: near.distance, label: `Cliff · ${metres} m · too big` });
  }
  take(cliffs, GOGGLE_SCAN.most.cliff);

  const line = inTheLine(input);
  if (line) out.push(line);

  const jumps: GoggleMark[] = [];
  const pillows: GoggleMark[] = [];
  for (const f of input.features) {
    const far = Math.hypot(f.lip.x - at.x, f.lip.y - at.y);
    if (far > (f.mogul ? R.pillow : R.jump) || !inCone(at, look, f.lip)) continue;
    // Coming at it from its run-in: behind its lip, and travelling its way.
    const along = (at.x - f.lip.x) * f.forward.x + (at.y - f.lip.y) * f.forward.y;
    if (along > 0) continue;
    const toward = Math.cos(input.heading) * f.forward.x + Math.sin(input.heading) * f.forward.y;
    if (toward < Math.cos(GOGGLE_SCAN.jumpCone)) continue;
    const call = callJump(f, input.speed, input.heading, input.lands);
    const his = input.tomasHit?.has(f.id) ? " · Tomas's jump" : '';
    // A powder pillow is a small thing, one of many: the next one up, called, and Tomas's if it was his.
    if (f.mogul) {
      pillows.push({ kind: 'pillow', key: `pillow:${f.id}`, x: f.lip.x, y: f.lip.y, over: f.rise, far, label: `Pillow · ${JUMP_WORDS[call]}${his}`, call });
      continue;
    }
    const need = call === 'slow' ? ` · ${Math.ceil(input.kmh(f.minSpeed))} km/h` : '';
    // A run of lips that is one feature to a rider (a berm, a band) is called once, at its nearest.
    const key = `jump:${f.group ?? f.id}`;
    const same = jumps.findIndex((j) => j.key === key || Math.hypot(j.x - f.lip.x, j.y - f.lip.y) < GOGGLE_SCAN.together);
    if (same >= 0 && jumps[same].far <= far) continue;
    if (same >= 0) jumps.splice(same, 1);
    jumps.push({ kind: 'jump', key, x: f.lip.x, y: f.lip.y, over: f.rise, far, label: `${JUMP_WORDS[call]}${need}${his}`, call });
  }
  take(jumps, GOGGLE_SCAN.most.jump);
  take(pillows, GOGGLE_SCAN.most.pillow);
  return out;
}
