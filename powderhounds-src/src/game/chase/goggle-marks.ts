// What the Lead's goggles pick out in First-Person: tree wells, downfall and the cliffs too big to ride, marked where
// they are on the snow ahead; and the jumps, each with its call: a green light when the speed and the line suit a
// clean landing, or what is wrong (too slow, too hot, not square, a trick to land). Pure numbers: the scene hands in
// what the mountain has near the Lead, and a forecast of the landing; the overlay draws what comes back.

import type { Vec } from '../../sim/geometry';
import type { NaturalFeature } from '../../sim/natural-features';
import type { RegionDebris } from '../../sim/region';
import type { LethalCliff } from '../../sim/wild-hazards';

export type GoggleMarkKind = 'well' | 'downfall' | 'cliff' | 'jump';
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
  reach: { well: 170, downfall: 220, cliff: 460, jump: 300 },
  /** The most of each in the lens at once. */
  most: { well: 4, downfall: 3, cliff: 2, jump: 2 },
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

  const jumps: GoggleMark[] = [];
  for (const f of input.features) {
    if (f.mogul) continue;
    const far = Math.hypot(f.lip.x - at.x, f.lip.y - at.y);
    if (far > R.jump || !inCone(at, look, f.lip)) continue;
    // Coming at it from its run-in: behind its lip, and travelling its way.
    const along = (at.x - f.lip.x) * f.forward.x + (at.y - f.lip.y) * f.forward.y;
    if (along > 0) continue;
    const toward = Math.cos(input.heading) * f.forward.x + Math.sin(input.heading) * f.forward.y;
    if (toward < Math.cos(GOGGLE_SCAN.jumpCone)) continue;
    const call = callJump(f, input.speed, input.heading, input.lands);
    const need = call === 'slow' ? ` · ${Math.ceil(input.kmh(f.minSpeed))} km/h` : '';
    // A run of lips that is one feature to a rider (a berm, a band) is called once, at its nearest.
    const key = `jump:${f.group ?? f.id}`;
    const same = jumps.findIndex((j) => j.key === key || Math.hypot(j.x - f.lip.x, j.y - f.lip.y) < GOGGLE_SCAN.together);
    if (same >= 0 && jumps[same].far <= far) continue;
    if (same >= 0) jumps.splice(same, 1);
    jumps.push({ kind: 'jump', key, x: f.lip.x, y: f.lip.y, over: f.rise, far, label: `${JUMP_WORDS[call]}${need}`, call });
  }
  take(jumps, GOGGLE_SCAN.most.jump);
  return out;
}
