// What Moxie knows from her own eyes in First-Person, with almost no human HUD: her nose picks out the squirrels from
// a long way off, several at once, and anyone under the snow who is not quite all the way under; and she always
// knows which way the Lead is, which way Tomas is, and which way the bottom is. Pure numbers: the scene hands in who
// and what is on the mountain, and the overlay draws what comes back.

import type { Vec } from '../../sim/geometry';

export type SenseKind = 'squirrel' | 'victim' | 'lead' | 'tomas' | 'bottom';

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
}

export const DOG_SENSE = {
  /** How far her nose reaches for squirrels and for someone under the snow, world units (5 to a metre). */
  reach: { squirrel: 760, victim: 1000 },
  /** The most she tracks at once. */
  most: { squirrel: 6, victim: 4 },
  /** Her own people and the bottom are always known, at any distance; nearer than this they need no pointer. */
  close: 26,
} as const;

export interface SenseInput {
  at: Vec;
  squirrels: readonly { id: number; pos: Vec; treed: boolean; height: number }[];
  /** People under the snow; `showing` is something of them above it, a mitt or a ski tail: not all the way under. */
  victims: readonly { id: number; pos: Vec; showing: boolean; name: string }[];
  lead: Vec | null;
  tomas: Vec | null;
  bottom: Vec | null;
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
  for (const { q, d } of squirrels) {
    out.push({ kind: 'squirrel', key: `sq:${q.id}`, x: q.pos.x, y: q.pos.y, over: Math.max(0, q.height), far: d, label: q.treed ? 'Treed' : 'Squirrel', treed: q.treed });
  }

  const victims = input.victims
    .filter((v) => v.showing)
    .map((v) => ({ v, d: far(v.pos) }))
    .filter(({ d }) => d <= DOG_SENSE.reach.victim)
    .sort((a, b) => a.d - b.d)
    .slice(0, DOG_SENSE.most.victim);
  for (const { v, d } of victims) out.push({ kind: 'victim', key: `v:${v.id}`, x: v.pos.x, y: v.pos.y, over: 0, far: d, label: 'Someone under the snow' });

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
