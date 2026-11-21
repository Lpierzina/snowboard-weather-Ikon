// The words the group roster uses for each guest, with no DOM in them. The HUD draws these; the specs test them.

import type { TourGuest, TourGuestStatus } from '../sim/types';

export type RosterTone = 'ok' | 'warn' | 'out' | 'care' | 'home';
export type RosterStyle = 'full' | 'compact';

const FULL: Record<TourGuestStatus, string> = {
  'with-group': 'With the group',
  separated: 'Separated',
  located: 'Located',
  'awaiting-rescue': 'Awaiting rescue',
  'at-lodge': 'At Base Lodge',
  'handed-off': 'Handed off · Aid Station',
};

/** The compact roster has six states and no others, in the order a Lead would read them. */
export const COMPACT_WORDS = ['With group', 'Falling behind', 'Separated', 'Needs assistance', 'At lodge', 'At aid station'] as const;
export type CompactWord = (typeof COMPACT_WORDS)[number];

type Standing = Pick<TourGuest, 'status' | 'trouble'>;

export function compactWord(g: Standing): CompactWord {
  switch (g.status) {
    case 'with-group':
      // Anyone not keeping their place in the line, whichever way they are losing it.
      return g.trouble ? 'Falling behind' : 'With group';
    case 'separated':
      return 'Separated';
    case 'located':
    case 'awaiting-rescue':
      return 'Needs assistance';
    case 'at-lodge':
      return 'At lodge';
    case 'handed-off':
      return 'At aid station';
  }
}

export function rosterWord(g: Standing, style: RosterStyle): string {
  return style === 'compact' ? compactWord(g) : FULL[g.status];
}

export function rosterTone(g: Standing): RosterTone {
  if (g.status === 'separated') return 'out';
  if (g.status === 'located' || g.status === 'awaiting-rescue') return 'care';
  if (g.status === 'with-group') return g.trouble ? 'warn' : 'ok';
  return 'home';
}

const TONE: Record<CompactWord, RosterTone> = {
  'With group': 'ok',
  'Falling behind': 'warn',
  Separated: 'out',
  'Needs assistance': 'care',
  'At lodge': 'home',
  'At aid station': 'home',
};

/** How many guests stand in each of the six states. States nobody is in are left out. */
export function rosterSummary(guests: readonly Standing[]): { word: CompactWord; count: number; tone: RosterTone }[] {
  return COMPACT_WORDS.map((word) => ({ word, count: guests.filter((g) => compactWord(g) === word).length, tone: TONE[word] })).filter((x) => x.count > 0);
}
