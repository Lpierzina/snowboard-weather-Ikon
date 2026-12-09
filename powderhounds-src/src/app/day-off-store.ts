// Day Off personal bests on this device.
//
// The simulation measures and validates a run; this only keeps what it is
// handed. It reads finished results off `DayOffState.results` and nothing else,
// so a run in progress, a run dropped at a lift and a day closed part-way down
// have no path into storage. Every write is a whole validated document.

import type { DayOffState } from '../sim/day-off';
import { emptyRecords, readRecords, recordRun, validDayRun, writeRecords } from '../sim/day-off-records';
import type { BestKind, DayOffRecords, RecordsStatus } from '../sim/day-off-records';
import type { DayOffResult } from '../sim/day-off-scoring';

export const DAY_OFF_STORAGE_KEY = 'powderhounds.dayOff.records';

/** The part of `Storage` this uses, so a test can stand in for the browser's. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** What became of one finished run. */
export interface RunNote {
  /** Its place in the day's results. */
  index: number;
  run: DayOffResult;
  /** It was added to the records. False for a result that did not validate or crossed closed ground: those are added to nothing. */
  counted: boolean;
  /** The first recorded run on its line. */
  first: boolean;
  /** The line's bests it beat. */
  bests: BestKind[];
  /** The records holding it reached storage. False when storage is missing, full, blocked or from a newer build. */
  saved: boolean;
}

/** The browser's storage, or null where there is none or it may not be touched. */
export function browserStorage(): KeyValueStorage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export class DayOffStore {
  records: DayOffRecords = emptyRecords();
  status: RecordsStatus = 'empty';
  /** Whether the last attempt to reach storage worked. Records still count for the session when it did not. */
  available: boolean;
  /** Records in memory that storage does not hold yet: a failed write is retried with the next run, not read over. */
  private unsaved = false;
  private results: readonly DayOffResult[] | null = null;
  private notes: RunNote[] = [];

  constructor(private readonly storage: KeyValueStorage | null) {
    this.available = storage !== null;
    this.load();
  }

  /** Read what is saved. Storage that throws, or holds something else, leaves the records as they are in memory. */
  private load(): void {
    if (!this.storage) return;
    let raw: string | null;
    try {
      raw = this.storage.getItem(DAY_OFF_STORAGE_KEY);
    } catch {
      this.available = false;
      return;
    }
    this.available = true;
    const read = readRecords(raw);
    this.status = read.status;
    // Another tab may have ridden since: what is saved is the newer truth, unless it cannot be read.
    if (!this.unsaved && (read.status === 'ok' || read.status === 'repaired')) this.records = read.records;
  }

  /**
   * Add one finished run. Anything that is not a valid finished run on open ground changes nothing, in memory or
   * in storage.
   */
  commit(run: DayOffResult, index = 0): RunNote {
    const refused: RunNote = { index, run, counted: false, first: false, bests: [], saved: false };
    // Checked before storage is touched at all: a refused run does not even cause a read.
    if (!recordRun(emptyRecords(), run)) return refused;
    this.load();
    const added = recordRun(this.records, run);
    if (!added) return refused;
    this.records = added.records;
    this.unsaved = !this.save();
    return { index, run, counted: true, first: added.first, bests: added.bests, saved: !this.unsaved };
  }

  private save(): boolean {
    // A save from a later build is not this build's to rewrite.
    if (!this.storage || !this.available || this.status === 'newer') return false;
    const raw = writeRecords(this.records);
    if (raw === null) return false;
    try {
      this.storage.setItem(DAY_OFF_STORAGE_KEY, raw);
    } catch {
      return false;
    }
    this.status = 'ok';
    return true;
  }

  /** Take in any runs a day has finished since the last look. Returns the new ones. */
  sync(day: DayOffState): RunNote[] {
    if (day.results !== this.results) {
      this.results = day.results;
      this.notes = [];
    }
    if (day.results.length <= this.notes.length) return [];
    const fresh: RunNote[] = [];
    for (let i = this.notes.length; i < day.results.length; i++) {
      const run = day.results[i];
      const note: RunNote = validDayRun(day.results, i) ? this.commit(run, i) : { index: i, run, counted: false, first: false, bests: [], saved: false };
      this.notes.push(note);
      fresh.push(note);
    }
    return fresh;
  }

  /** What became of the run at this place in the current day's results. */
  note(index: number): RunNote | null {
    return this.notes[index] ?? null;
  }
}
