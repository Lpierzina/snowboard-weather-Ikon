// The Heli-Drop explanations a player has read, kept on this device so a second trip goes straight to the checks.
// Only which explanations were read is kept: never whether a check was done. Every trip does every check again.

import { EXPLANATIONS } from '../sim/heli-drop-plan';
import type { ExplanationId } from '../sim/heli-drop-plan';
import type { KeyValueStorage } from './day-off-store';

export const HELI_LEARNED_KEY = 'powderhounds.heliDrop.learned';

const IDS = Object.keys(EXPLANATIONS) as ExplanationId[];

/** What was read before. Anything unreadable, or not an explanation this build has, is ignored. */
export function loadLearned(storage: KeyValueStorage | null): ExplanationId[] {
  if (!storage) return [];
  try {
    const raw = JSON.parse(storage.getItem(HELI_LEARNED_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? IDS.filter((id) => raw.includes(id)) : [];
  } catch {
    return [];
  }
}

/** Keep what has been read. Storage that refuses leaves the trip as it is: the explanations come up again next time. */
export function saveLearned(storage: KeyValueStorage | null, learned: readonly ExplanationId[]): boolean {
  if (!storage) return false;
  try {
    storage.setItem(HELI_LEARNED_KEY, JSON.stringify(IDS.filter((id) => learned.includes(id))));
    return true;
  } catch {
    return false;
  }
}

/** Forget them all: every explanation comes up again on the next trip. */
export function resetLearned(storage: KeyValueStorage | null): boolean {
  return saveLearned(storage, []);
}
