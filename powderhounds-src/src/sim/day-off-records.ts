// Personal bests for Day Off: what is kept between sessions, and the only way
// in and out of its saved form.
//
// The saved document carries a version. Reading it trusts nothing: a document
// from a newer build is left alone, one that is not this shape at all reads as
// empty, and inside a good one each line's record stands or falls on its own.
// Writing goes through the same check, so what is written can always be read.
//
// Only a finished run that `validRun` accepts can change a record. There is no
// way to add a run in progress, and nothing here looks at one. A run that
// crossed closed ground is a valid result and still changes nothing.

import { DAY_OFF_BOUNDS, DAY_OFF_LIMIT, DAY_OFF_LINE_IDS, DAY_OFF_RULES, validRun } from './day-off-scoring';
import type { DayOffLine } from './day-off-scoring';

export const DAY_OFF_SAVE_VERSION = 1;

/** The most runs, and the furthest, a save can plausibly hold. */
const MOST_RUNS = 1_000_000;
const MOST_TOTAL = 1e12;

export interface LineRecord {
  runs: number;
  /** Runs with no falls. */
  cleanRuns: number;
  /** The highest score of any run. */
  score: number;
  /** The best clean run: the highest score of a run with no falls. Null until there is one. */
  cleanScore: number | null;
  /** The fastest full descent from Summit Station, in seconds on the run's clock. Null until there is one. */
  fastest: number | null;
  topSpeed: number;
  /** The most clean carves in one run, and the tightest of any of them: null until there is one. */
  carves: number;
  tightestCarve: number | null;
  /** The biggest air off a natural feature that was ridden away from, in metres. */
  air: number;
}

export interface DayOffTotals {
  distance: number;
  drop: number;
  jumps: number;
  moxieJumps: number;
}

export interface DayOffRecords {
  version: typeof DAY_OFF_SAVE_VERSION;
  lines: Partial<Record<DayOffLine, LineRecord>>;
  totals: DayOffTotals;
}

export type BestKind = 'score' | 'cleanScore' | 'fastest' | 'topSpeed' | 'carves' | 'tightestCarve' | 'air';
export const BEST_KINDS: readonly BestKind[] = ['score', 'cleanScore', 'fastest', 'topSpeed', 'carves', 'tightestCarve', 'air'];

/** No descent is shorter than the least a run can ride at the most a rider can go. */
const QUICKEST = DAY_OFF_RULES.minRide / DAY_OFF_BOUNDS.speed;

/**
 * How a saved document read.
 *
 * - `empty`: nothing saved yet.
 * - `ok`: read as written.
 * - `repaired`: this version, but part of it was not valid and has been left out.
 * - `corrupt`: not a Day Off save at all. It reads as empty and the next run replaces it.
 * - `newer`: written by a later version. It is never read into, and never written over.
 */
export type RecordsStatus = 'empty' | 'ok' | 'repaired' | 'corrupt' | 'newer';

export function emptyRecords(): DayOffRecords {
  return { version: DAY_OFF_SAVE_VERSION, lines: {}, totals: { distance: 0, drop: 0, jumps: 0, moxieJumps: 0 } };
}

const round2 = (v: number): number => Math.round(v * 100) / 100;
const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const count = (v: unknown, most: number): v is number => real(v) && Number.isInteger(v) && v >= 0 && v <= most;
const within = (v: unknown, least: number, most: number): v is number => real(v) && v >= least && v <= most;
const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function readLine(value: unknown): LineRecord | null {
  if (!plain(value)) return null;
  const { runs, cleanRuns, score, cleanScore, fastest, topSpeed, carves, tightestCarve, air } = value;
  const B = DAY_OFF_BOUNDS;
  if (!count(runs, MOST_RUNS) || runs < 1 || !count(cleanRuns, runs)) return null;
  if (!count(score, Number.MAX_SAFE_INTEGER) || !within(topSpeed, 0, B.speed) || topSpeed <= 0) return null;
  // The best clean run is one of the runs: there is one exactly when a run was clean, and it beats no run's score.
  let clean: number | null = null;
  if (cleanScore !== null) {
    if (!count(cleanScore, score)) return null;
    clean = cleanScore;
  }
  if ((clean === null) !== (cleanRuns === 0)) return null;
  let quickest: number | null = null;
  if (fastest !== null) {
    if (!within(fastest, QUICKEST, B.elapsed)) return null;
    quickest = fastest;
  }
  if (!count(carves, B.carves) || !within(air, 0, B.air)) return null;
  let tightest: number | null = null;
  if (tightestCarve !== null) {
    if (!within(tightestCarve, 0, B.radius) || tightestCarve <= 0) return null;
    tightest = tightestCarve;
  }
  // A line with a clean carve on it has a tightest one, and a line without has none.
  if ((tightest === null) !== (carves === 0)) return null;
  return { runs, cleanRuns, score, cleanScore: clean, fastest: quickest, topSpeed, carves, tightestCarve: tightest, air };
}

function readTotals(value: unknown): DayOffTotals | null {
  if (!plain(value)) return null;
  const { distance, drop, jumps, moxieJumps } = value;
  if (!within(distance, 0, MOST_TOTAL) || !within(drop, 0, MOST_TOTAL) || !count(jumps, MOST_TOTAL) || !count(moxieJumps, MOST_TOTAL)) return null;
  return { distance, drop, jumps, moxieJumps };
}

/** Read a saved document. Never throws, and never returns anything that was not checked. */
export function readRecords(raw: string | null | undefined): { records: DayOffRecords; status: RecordsStatus } {
  const records = emptyRecords();
  if (raw === null || raw === undefined || raw === '') return { records, status: 'empty' };
  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch {
    return { records, status: 'corrupt' };
  }
  if (!plain(doc) || !count(doc.version, Number.MAX_SAFE_INTEGER) || doc.version < DAY_OFF_SAVE_VERSION) return { records, status: 'corrupt' };
  if (doc.version > DAY_OFF_SAVE_VERSION) return { records, status: 'newer' };
  let status: RecordsStatus = 'ok';
  if (plain(doc.lines)) {
    for (const id of DAY_OFF_LINE_IDS) {
      if (!Object.hasOwn(doc.lines, id)) continue;
      const line = readLine(doc.lines[id]);
      if (line) records.lines[id] = line;
      else status = 'repaired';
    }
  } else {
    status = 'repaired';
  }
  const totals = readTotals(doc.totals);
  if (totals) records.totals = totals;
  else status = 'repaired';
  return { records, status };
}

/** The saved form of some records, or null when they would not read back exactly as they are. */
export function writeRecords(records: DayOffRecords): string | null {
  let raw: string;
  let doc: unknown;
  try {
    if (!plain(records) || !plain(records.lines) || !plain(records.totals)) return null;
    if (Object.keys(records.lines).some((id) => !DAY_OFF_LINE_IDS.includes(id as DayOffLine))) return null;
    // One order for the lines and the fields, whatever order the runs came in.
    const lines: DayOffRecords['lines'] = {};
    for (const id of DAY_OFF_LINE_IDS) {
      if (!Object.hasOwn(records.lines, id)) continue;
      const l = records.lines[id];
      if (!l) return null;
      lines[id] = {
        runs: l.runs, cleanRuns: l.cleanRuns, score: l.score, cleanScore: l.cleanScore, fastest: l.fastest,
        topSpeed: l.topSpeed, carves: l.carves, tightestCarve: l.tightestCarve, air: l.air,
      };
    }
    const t = records.totals;
    doc = { version: records.version, lines, totals: { distance: t.distance, drop: t.drop, jumps: t.jumps, moxieJumps: t.moxieJumps } };
    raw = JSON.stringify(doc);
  } catch {
    return null;
  }
  // Value for value, not text for text: a number that is not one is saved as null, and would read back as no record.
  const back = readRecords(raw);
  return back.status === 'ok' && same(doc, back.records) ? raw : null;
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!plain(a) || !plain(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && same(a[key], b[key]));
}

export interface RunRecord {
  records: DayOffRecords;
  /** The line had no record before this run. */
  first: boolean;
  /** Which of the line's bests this run beat. Empty on a first run: there was nothing to beat. */
  bests: BestKind[];
}

/**
 * The records with one finished run added, and what it beat. Null, and nothing changed, for anything that is not a
 * valid finished run, and for a run that crossed closed ground. The records passed in are not modified.
 */
export function recordRun(records: DayOffRecords, run: unknown): RunRecord | null {
  if (!validRun(run) || run.closed) return null;
  const was = records.lines[run.line];
  const clean = run.falls === 0 ? 1 : 0;
  const topSpeed = round2(run.topSpeed);
  const carve = run.bestCarve === null ? null : Math.max(0.01, round2(run.bestCarve));
  const air = round2(run.featureAir);
  // Only a run with no falls can be the best clean run, and only a full descent from the summit the fastest.
  const cleanScore = clean ? run.score : null;
  const elapsed = run.full ? Math.max(QUICKEST, round2(run.elapsed)) : null;
  const bests: BestKind[] = [];
  let line: LineRecord;
  if (!was) {
    line = { runs: 1, cleanRuns: clean, score: run.score, cleanScore, fastest: elapsed, topSpeed, carves: run.cleanCarves, tightestCarve: carve, air };
  } else {
    if (run.score > was.score) bests.push('score');
    if (cleanScore !== null && (was.cleanScore === null || cleanScore > was.cleanScore)) bests.push('cleanScore');
    if (elapsed !== null && (was.fastest === null || elapsed < was.fastest)) bests.push('fastest');
    if (topSpeed > was.topSpeed) bests.push('topSpeed');
    if (run.cleanCarves > was.carves) bests.push('carves');
    if (carve !== null && (was.tightestCarve === null || carve < was.tightestCarve)) bests.push('tightestCarve');
    if (air > was.air) bests.push('air');
    line = {
      runs: was.runs + 1,
      cleanRuns: was.cleanRuns + clean,
      score: Math.max(was.score, run.score),
      cleanScore: cleanScore === null ? was.cleanScore : Math.max(was.cleanScore ?? 0, cleanScore),
      fastest: elapsed === null ? was.fastest : Math.min(was.fastest ?? elapsed, elapsed),
      topSpeed: Math.max(was.topSpeed, topSpeed),
      carves: Math.max(was.carves, run.cleanCarves),
      tightestCarve: carve === null ? was.tightestCarve : was.tightestCarve === null ? carve : Math.min(was.tightestCarve, carve),
      air: Math.max(was.air, air),
    };
  }
  const t = records.totals;
  const next: DayOffRecords = {
    version: DAY_OFF_SAVE_VERSION,
    lines: { ...records.lines, [run.line]: line },
    totals: {
      distance: round2(t.distance + run.distance),
      drop: round2(t.drop + run.drop),
      jumps: t.jumps + run.jumps,
      moxieJumps: t.moxieJumps + run.moxieJumps,
    },
  };
  // A record that could not be saved and read back is not one to keep in memory either.
  return writeRecords(next) === null ? null : { records: next, first: !was, bests };
}

/**
 * Whether the result at `index` holds up as part of its day: one of the day's ten runs, valid on its own, and
 * credited with its line only if no earlier run that day already was. A day's results are checked as they stand
 * when the run finishes, so a line cannot be credited twice by any route.
 */
export function validDayRun(results: readonly unknown[], index: number): boolean {
  if (!Number.isInteger(index) || index < 0 || index >= results.length || index >= DAY_OFF_LIMIT) return false;
  const run = results[index];
  if (!validRun(run)) return false;
  if (!run.newLine) return true;
  return !results.slice(0, index).some((earlier) => validRun(earlier) && earlier.line === run.line && earlier.newLine);
}

/** Runs recorded on every line, and how many of them had no falls. */
export function recordedRuns(records: DayOffRecords): { runs: number; cleanRuns: number } {
  let runs = 0;
  let cleanRuns = 0;
  for (const id of DAY_OFF_LINE_IDS) {
    runs += records.lines[id]?.runs ?? 0;
    cleanRuns += records.lines[id]?.cleanRuns ?? 0;
  }
  return { runs, cleanRuns };
}
