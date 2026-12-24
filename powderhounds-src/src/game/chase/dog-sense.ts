// What Moxie knows from her own eyes in First-Person, with almost no human HUD: her nose picks out the squirrels from
// a long way off, several at once, and anyone under the snow who is not quite all the way under; and she always
// knows which way the Lead is, which way Tomas is, and which way the bottom is. Pure numbers: the scene hands in who
// and what is on the mountain, and the overlay draws what comes back.

import type { Vec } from '../../sim/geometry';

export type SenseKind = 'squirrel' | 'victim' | 'lead' | 'tomas' | 'bottom' | 'sound' | 'scent';

export interface SenseMark {
  kind: SenseKind;
  key: string;
  x: number;
  y: number;
  /** Height over the snow to draw it at: a squirrel up a tree is up the tree. */
  over: number;
  far: number;
  label: string;
  /** For a squirrel: it is up a tree already (done), or on the move. */
  treed?: boolean;
  /** The squirrel to go after: the nearest still on the snow, ahead of her counting for more. Pointed at however far. */
  best?: boolean;
  /** Where a running squirrel is making for: the end of its dash, or the foot of the tree it wants. */
  run?: Vec | null;
  /** For a sound or a scent: 0..1, how loud or how strong. */
  strength?: number;
  /** For a scent: growing stronger (+) or fainter (-) as she goes. */
  trend?: number;
  /** For a scent: she is right over them. */
  dig?: boolean;
}

export const DOG_SENSE = {
  /** How far her nose reaches for squirrels and for someone under the snow, world units (5 to a metre). */
  reach: { squirrel: 760, victim: 1000 },
  /** The most she tracks at once. */
  most: { squirrel: 6, victim: 4 },
  /** Her own people and the bottom are always known, at any distance; nearer than this they need no pointer. */
  close: 26,
  /** The squirrel to go after: one behind her counts as this much further off as one ahead. */
  behind: 1.6,
  /** How far out along a sound's or a scent's bearing to draw it: only the bearing is known, never the place. */
  bearing: { sound: 240, scent: 170 },
  /** Below this a scent is not worth a mark; a trend smaller than this is neither warmer nor colder. */
  faint: 0.04,
  steady: 0.004,
} as const;

/** What the rules say she can hear: the bearing of it and how loud, and what it is, in a word. */
export interface Heard {
  toward: Vec;
  loud: number;
  word: string;
}

/** What the rules say her nose has of someone under the snow: how strong, and a bearing once it is strong enough. */
export interface Scented {
  strength: number;
  toward: Vec | null;
  under: boolean;
  /** Stronger (+) or fainter (-) than a moment ago. */
  trend: number;
}

export interface SenseInput {
  at: Vec;
  squirrels: readonly { id: number; pos: Vec; treed: boolean; height: number; goal?: Vec | null; running?: boolean }[];
  /** People under the snow; `showing` is something of them above it, a mitt or a ski tail: not all the way under. */
  victims: readonly { id: number; pos: Vec; showing: boolean; name: string }[];
  lead: Vec | null;
  tomas: Vec | null;
  bottom: Vec | null;
  /** Which way she is facing: the squirrel ahead of her is the one to go after. */
  facing?: Vec;
  heard?: Heard | null;
  scent?: Scented | null;
}

/** Everything Moxie senses, nearest first within each kind; her people and the bottom last. */
export function dogSense(input: SenseInput): SenseMark[] {
  const { at } = input;
  const out: SenseMark[] = [];
  const far = (p: Vec): number => Math.hypot(p.x - at.x, p.y - at.y);

  const squirrels = input.squirrels
    .map((q) => ({ q, d: far(q.pos) }))
    // Squirrels still on the snow come first: one up a tree is one she has had.
    .filter(({ d }) => d <= DOG_SENSE.reach.squirrel)
    .sort((a, b) => Number(a.q.treed) - Number(b.q.treed) || a.d - b.d)
    .slice(0, DOG_SENSE.most.squirrel);
  // The one to go after: the nearest still on the snow, however far, one behind her counting as further off.
  const facing = input.facing;
  let best: (typeof input.squirrels)[number] | null = null;
  let bestScore = Infinity;
  for (const q of input.squirrels) {
    if (q.treed) continue;
    const d = far(q.pos);
    const along = facing && d > 1 ? ((q.pos.x - at.x) * facing.x + (q.pos.y - at.y) * facing.y) / d : 1;
    const score = d * (1 + (DOG_SENSE.behind - 1) * (1 - along) / 2);
    if (score < bestScore) { bestScore = score; best = q; }
  }
  const mark = (q: (typeof input.squirrels)[number], d: number): SenseMark => ({
    kind: 'squirrel', key: `sq:${q.id}`, x: q.pos.x, y: q.pos.y, over: Math.max(0, q.height), far: d, label: q.treed ? 'Treed' : 'Squirrel', treed: q.treed,
    best: q === best, run: q === best && q.running && q.goal ? { ...q.goal } : null,
  });
  for (const { q, d } of squirrels) out.push(mark(q, d));
  if (best && !squirrels.some(({ q }) => q === best)) out.unshift(mark(best, far(best.pos)));
  // The best first in the list, so its label is placed before the others' and the overlay can find it at once.
  const top = out.findIndex((m) => m.best);
  if (top > 0) out.unshift(...out.splice(top, 1));

  const victims = input.victims
    .filter((v) => v.showing)
    .map((v) => ({ v, d: far(v.pos) }))
    .filter(({ d }) => d <= DOG_SENSE.reach.victim)
    .sort((a, b) => a.d - b.d)
    .slice(0, DOG_SENSE.most.victim);
  for (const { v, d } of victims) out.push({ kind: 'victim', key: `v:${v.id}`, x: v.pos.x, y: v.pos.y, over: 0, far: d, label: 'Someone under the snow' });

  // A sound and a scent are only a bearing: drawn out along it at a set distance, never where the person or the
  // squirrel is. Right over someone, the scent is at her feet.
  const heard = input.heard;
  if (heard && heard.loud > 0) {
    const r = DOG_SENSE.bearing.sound;
    out.push({ kind: 'sound', key: 'sound', x: at.x + heard.toward.x * r, y: at.y + heard.toward.y * r, over: 10, far: r, label: heard.word, strength: Math.min(1, heard.loud) });
  }
  const scent = input.scent;
  if (scent && (scent.under || scent.strength >= DOG_SENSE.faint)) {
    const r = scent.under || !scent.toward ? 0 : DOG_SENSE.bearing.scent;
    const toward = scent.toward ?? { x: 0, y: 0 };
    const trend = Math.abs(scent.trend) < DOG_SENSE.steady ? 0 : scent.trend;
    out.push({
      kind: 'scent', key: 'scent', x: at.x + toward.x * r, y: at.y + toward.y * r, over: 0, far: r,
      label: scent.under ? 'Right over them: dig!' : trend > 0 ? 'Scent · warmer' : trend < 0 ? 'Scent · colder' : 'Scent',
      strength: Math.min(1, scent.under ? 1 : scent.strength), trend, dig: scent.under, run: scent.toward && !scent.under ? { ...scent.toward } : null,
    });
  }

  const own: [SenseKind, Vec | null, string][] = [['lead', input.lead, 'The Lead'], ['tomas', input.tomas, 'Tomas'], ['bottom', input.bottom, 'The bottom']];
  for (const [kind, p, label] of own) {
    if (!p) continue;
    const d = far(p);
    if (d < DOG_SENSE.close && kind !== 'bottom') continue;
    out.push({ kind, key: kind, x: p.x, y: p.y, over: kind === 'bottom' ? 0 : 14, far: d, label });
  }
  return out;
}

/** Metres, as the marks say them: to the nearest five past a hundred. */
export function senseMetres(units: number): string {
  const m = units * 0.2;
  return m >= 100 ? `${Math.round(m / 5) * 5} m` : `${Math.max(1, Math.round(m))} m`;
}
