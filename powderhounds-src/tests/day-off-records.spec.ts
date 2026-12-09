import { describe, expect, it } from 'vitest';
import { DAY_OFF_STORAGE_KEY, DayOffStore } from '../src/app/day-off-store';
import type { KeyValueStorage } from '../src/app/day-off-store';
import type { DayOffState } from '../src/sim/day-off';
import { DAY_OFF_SAVE_VERSION, emptyRecords, readRecords, recordRun, recordedRuns, validDayRun, writeRecords } from '../src/sim/day-off-records';
import type { DayOffRecords, LineRecord } from '../src/sim/day-off-records';
import { DAY_OFF_LIMIT, measureClock, measureClosed, measureRide, newRun, sealRun, validRun } from '../src/sim/day-off-scoring';
import type { DayOffLine, DayOffResult, RunContext, RunMeasure } from '../src/sim/day-off-scoring';

const DT = 1 / 20;

interface Shape {
  line?: DayOffLine;
  /** Metres a second. A faster run of the same length is a quicker descent. */
  speed?: number;
  falls?: number;
  carves?: number;
  feature?: number;
  closed?: boolean;
  ctx?: Partial<RunContext>;
}

/** A finished run built the only way the game builds one: measured step by step, then sealed. */
function makeRun(shape: Shape = {}): DayOffResult {
  const m: RunMeasure = newRun('powder');
  const speed = shape.speed ?? 80;
  const steps = Math.ceil(1200 / (speed * DT));
  for (let i = 0; i < steps; i++) {
    measureClock(m, DT);
    const from = 2000 - m.drop;
    measureRide(m, {
      dt: DT, moved: speed * DT, speed, phase: i < (shape.carves ?? 0) * 2 && i % 2 === 0 ? 'carve' : 'glide', turnRate: 0.5, down: 0,
      from, to: from - speed * DT * 0.5, tumbled: i < (shape.falls ?? 0) * 2 && i % 2 === 0,
      landing: i === 5 && shape.feature ? { quality: 'clean', height: shape.feature, feature: 'cornice' } : null, onLine: true, closed: false,
    });
  }
  if (shape.closed) measureClosed(m);
  const run = sealRun(m, {
    line: shape.line ?? 'homeward', gear: 'board', weather: 'Clear and cold', hour: 9, lineVertical: 500, fromSummit: true, firstToday: true, moxieJumps: 1,
    ...shape.ctx,
  });
  expect(run).not.toBeNull();
  return run!;
}

class MemoryStorage implements KeyValueStorage {
  readonly items = new Map<string, string>();
  reads = 0;
  writes = 0;
  failRead = false;
  failWrite = false;
  getItem(key: string): string | null {
    this.reads++;
    if (this.failRead) throw new Error('blocked');
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.writes++;
    if (this.failWrite) throw new Error('quota');
    this.items.set(key, value);
  }
  get saved(): string | null {
    return this.items.get(DAY_OFF_STORAGE_KEY) ?? null;
  }
}

/** The part of a day the store reads, with everything else a day carries. */
function day(results: DayOffResult[], over: Partial<DayOffState> = {}): DayOffState {
  return { stage: 'run-complete', intro: false, firstSummit: true, line: null, lineReached: false, hour: 9, current: null, results, replay: null, unfinished: 0, endReason: '', rescue: null, ...over };
}

describe('Day Off records', () => {
  it('starts empty and sets every best on a line’s first run', () => {
    const run = makeRun({ carves: 3, feature: 4 });
    const added = recordRun(emptyRecords(), run)!;
    expect(added.first).toBe(true);
    expect(added.bests).toEqual([]);
    expect(added.records.lines.homeward).toEqual({
      runs: 1, cleanRuns: 1, score: run.score, cleanScore: run.score, fastest: 15, topSpeed: 80, carves: 3, tightestCarve: 160, air: 4,
    });
    expect(added.records.totals).toEqual({ distance: 1200, drop: 600, jumps: 1, moxieJumps: 1 });
    expect(Object.keys(added.records.lines)).toEqual(['homeward']);
  });

  it('keeps the fastest full descent by its clock, not by top speed', () => {
    let records = recordRun(emptyRecords(), makeRun({ speed: 80 }))!.records;
    expect(records.lines.homeward!.fastest).toBe(15);
    // Quicker down the same line: a new fastest descent.
    const quick = recordRun(records, makeRun({ speed: 100, ctx: { firstToday: false } }))!;
    expect(quick.bests).toContain('fastest');
    expect(quick.bests).toContain('topSpeed');
    expect(quick.records.lines.homeward!.fastest).toBe(12);
    records = quick.records;
    // A higher top speed on a run that was not a whole descent from the summit is a top speed and nothing else.
    const partial = recordRun(records, makeRun({ speed: 150, ctx: { fromSummit: false, firstToday: false } }))!;
    expect(partial.bests).toContain('topSpeed');
    expect(partial.bests).not.toContain('fastest');
    expect(partial.records.lines.homeward).toMatchObject({ fastest: 12, topSpeed: 150 });
    // Nor is a quick run that did not ride the line.
    const off = recordRun(records, makeRun({ speed: 150, ctx: { lineVertical: 5000, firstToday: false } }))!;
    expect(off.records.lines.homeward!.fastest).toBe(12);
    // A slower full descent changes nothing.
    const slow = recordRun(records, makeRun({ speed: 60, ctx: { firstToday: false } }))!;
    expect(slow.bests).toEqual([]);
    expect(slow.records.lines.homeward).toMatchObject({ runs: 3, fastest: 12 });
    // A line whose only runs were not full descents has no fastest at all.
    expect(recordRun(emptyRecords(), makeRun({ line: 'north-bowl', ctx: { fromSummit: false } }))!.records.lines['north-bowl']!.fastest).toBeNull();
  });

  it('keeps the best clean run as a score, apart from the best score and the count of clean runs', () => {
    const fallen = makeRun({ speed: 120, falls: 1, carves: 20 });
    let records = recordRun(emptyRecords(), fallen)!.records;
    expect(records.lines.homeward).toMatchObject({ runs: 1, cleanRuns: 0, score: fallen.score, cleanScore: null });
    // A clean run that scores less than the best run is still the best clean run.
    const clean = makeRun({ speed: 60, ctx: { firstToday: false } });
    expect(clean.score).toBeLessThan(fallen.score);
    const first = recordRun(records, clean)!;
    expect(first.bests).toEqual(['cleanScore']);
    expect(first.records.lines.homeward).toMatchObject({ runs: 2, cleanRuns: 1, score: fallen.score, cleanScore: clean.score });
    records = first.records;
    // A lower clean score adds to the count and leaves the best alone; a fall never touches it.
    const lower = recordRun(records, makeRun({ speed: 50, ctx: { firstToday: false } }))!;
    expect(lower.bests).not.toContain('cleanScore');
    expect(lower.records.lines.homeward).toMatchObject({ cleanRuns: 2, cleanScore: clean.score });
    const better = makeRun({ speed: 70, carves: 5, ctx: { firstToday: false } });
    const next = recordRun(lower.records, better)!;
    expect(next.bests).toContain('cleanScore');
    expect(next.records.lines.homeward).toMatchObject({ cleanRuns: 3, cleanScore: better.score, score: fallen.score });
    const crash = recordRun(next.records, makeRun({ speed: 140, falls: 2, carves: 40, ctx: { firstToday: false } }))!;
    expect(crash.records.lines.homeward!.cleanScore).toBe(better.score);
  });

  it('reports only the bests a run really beat, and never changes the records it was given', () => {
    const base = recordRun(emptyRecords(), makeRun({ carves: 2, feature: 2 }))!.records;
    const frozen = JSON.stringify(base);
    expect(recordRun(base, makeRun({ carves: 2, feature: 2, ctx: { firstToday: false } }))!.bests).toEqual([]);
    const better = recordRun(base, makeRun({ speed: 90, carves: 4, feature: 5 }))!;
    expect(better.first).toBe(false);
    expect(better.bests).toEqual(['score', 'cleanScore', 'fastest', 'topSpeed', 'carves', 'air']);
    expect(better.records.lines.homeward).toMatchObject({ runs: 2, cleanRuns: 2, carves: 4, air: 5 });
    expect(JSON.stringify(base)).toBe(frozen);
    // Each line has its own bests.
    const other = recordRun(better.records, makeRun({ line: 'kestrel-chutes' }))!;
    expect(other.first).toBe(true);
    expect(other.records.lines.homeward).toEqual(better.records.lines.homeward);
    expect(recordedRuns(other.records)).toEqual({ runs: 3, cleanRuns: 3 });
  });

  it('records nothing for a run that is malformed, unfinished or crossed closed ground', () => {
    const base = recordRun(emptyRecords(), makeRun())!.records;
    const good = makeRun({ speed: 120, carves: 10 });
    const refused: unknown[] = [
      null, undefined, 'run', 42, [], {},
      { ...good, score: good.score + 5000 },
      { ...good, distance: NaN },
      { ...good, distance: 12 },
      { ...good, topSpeed: Infinity },
      { ...good, elapsed: 0.5 },
      { ...good, line: 'backcountry' },
      { ...good, falls: -1 },
      { ...good, full: 'yes' },
      // A run still being measured, however far it has got.
      (() => {
        const m = newRun('powder');
        for (let i = 0; i < 400; i++) measureRide(m, { dt: DT, moved: 4, speed: 80, phase: 'glide', turnRate: 0, down: 0, from: 2000 - i * 2, to: 1998 - i * 2, tumbled: false, landing: null, onLine: true, closed: false });
        return m;
      })(),
    ];
    for (const run of refused) expect(recordRun(base, run), JSON.stringify(run) ?? 'undefined').toBeNull();
    // Closed ground: a valid result that scores nothing and sets nothing, whatever it measured.
    const closed = makeRun({ speed: 150, carves: 30, feature: 9, closed: true });
    expect(validRun(closed)).toBe(true);
    expect(closed).toMatchObject({ closed: true, score: 0, full: false, newLine: false });
    expect(recordRun(base, closed)).toBeNull();
    expect(recordRun(emptyRecords(), closed)).toBeNull();
  });

  it('checks a result against the rest of its day', () => {
    const first = makeRun();
    const again = makeRun({ ctx: { firstToday: false } });
    const other = makeRun({ line: 'north-bowl' });
    expect(validDayRun([first, again, other], 0)).toBe(true);
    expect(validDayRun([first, again, other], 1)).toBe(true);
    expect(validDayRun([first, again, other], 2)).toBe(true);
    // The same line credited twice in one day: the second claim is not a result.
    expect(validDayRun([first, makeRun()], 1)).toBe(false);
    expect(validDayRun([first, { ...again, score: again.score + 1 }], 1)).toBe(false);
    expect(validDayRun([first], 1)).toBe(false);
    expect(validDayRun([first], -1)).toBe(false);
    expect(validDayRun([first], 0.5)).toBe(false);
    const full = Array.from({ length: DAY_OFF_LIMIT + 1 }, () => again);
    expect(validDayRun(full, DAY_OFF_LIMIT - 1)).toBe(true);
    expect(validDayRun(full, DAY_OFF_LIMIT)).toBe(false);
  });
});

describe('Day Off saved records', () => {
  const sample = (): DayOffRecords => recordRun(recordRun(emptyRecords(), makeRun({ line: 'spruce-glades', carves: 2 }))!.records, makeRun({ carves: 3, feature: 4 }))!.records;

  it('writes a versioned document that reads back exactly, in one order', () => {
    const records = sample();
    const raw = writeRecords(records)!;
    const doc = JSON.parse(raw);
    expect(doc.version).toBe(DAY_OFF_SAVE_VERSION);
    expect(Object.keys(doc)).toEqual(['version', 'lines', 'totals']);
    expect(Object.keys(doc.lines)).toEqual(['homeward', 'spruce-glades']);
    expect(readRecords(raw)).toEqual({ records, status: 'ok' });
    expect(writeRecords(readRecords(raw).records)).toBe(raw);
  });

  it('refuses to write records that would not read back', () => {
    const line = sample().lines.homeward!;
    const broken: Partial<LineRecord>[] = [
      { score: NaN }, { runs: 0 }, { runs: 1.5 }, { cleanRuns: 99 }, { topSpeed: -1 }, { topSpeed: Infinity }, { carves: -1 },
      { tightestCarve: null }, { tightestCarve: 0 }, { air: NaN }, { cleanScore: null }, { cleanScore: line.score + 1 }, { cleanScore: 1.5 },
      { fastest: 0 }, { fastest: -3 }, { fastest: NaN }, { fastest: 1e9 },
    ];
    for (const patch of broken) {
      const records = sample();
      records.lines.homeward = { ...line, ...patch };
      expect(writeRecords(records), JSON.stringify(patch)).toBeNull();
    }
    expect(writeRecords({ ...sample(), version: 2 as never })).toBeNull();
    expect(writeRecords({ ...sample(), totals: { distance: -1, drop: 0, jumps: 0, moxieJumps: 0 } })).toBeNull();
    expect(writeRecords({ ...sample(), totals: { distance: 1, drop: 0, jumps: 0.5, moxieJumps: 0 } })).toBeNull();
    expect(writeRecords({ ...sample(), lines: { hourglass: line } as never })).toBeNull();
    expect(writeRecords({ ...sample(), lines: { homeward: undefined } })).toBeNull();
    expect(writeRecords(null as never)).toBeNull();
    const loop = sample() as unknown as Record<string, unknown>;
    loop.lines = loop;
    expect(writeRecords(loop as never)).toBeNull();
  });

  it('reads nothing, garbage and other versions without throwing', () => {
    for (const raw of [null, undefined, '']) expect(readRecords(raw)).toEqual({ records: emptyRecords(), status: 'empty' });
    for (const raw of ['{', 'null', '[]', '"records"', '42', '{}', '{"version":"1"}', '{"version":0}', '{"version":1.5}', '{"version":-1}', '{"lines":{}}']) {
      expect(readRecords(raw), raw).toEqual({ records: emptyRecords(), status: 'corrupt' });
    }
    // A later version is recognised and not interpreted.
    const newer = JSON.stringify({ version: DAY_OFF_SAVE_VERSION + 1, lines: sample().lines, totals: sample().totals, seasons: [] });
    expect(readRecords(newer)).toEqual({ records: emptyRecords(), status: 'newer' });
  });

  it('keeps the valid lines of a damaged save and drops the rest', () => {
    const records = sample();
    const doc = JSON.parse(writeRecords(records)!);
    doc.lines.homeward.score = 'lots';
    doc.lines['kestrel-chutes'] = { runs: 3 };
    doc.lines.hourglass = records.lines.homeward;
    Object.defineProperty(doc.lines, '__proto__', { value: { runs: 1 }, enumerable: true });
    doc.extra = true;
    const read = readRecords(JSON.stringify(doc));
    expect(read.status).toBe('repaired');
    expect(read.records.lines).toEqual({ 'spruce-glades': records.lines['spruce-glades'] });
    expect(read.records.totals).toEqual(records.totals);
    expect(writeRecords(read.records)).not.toBeNull();
    // Totals that do not hold up are zeroed without losing the lines.
    const totals = JSON.parse(writeRecords(records)!);
    totals.totals.distance = -5;
    const zeroed = readRecords(JSON.stringify(totals));
    expect(zeroed.status).toBe('repaired');
    expect(zeroed.records.lines).toEqual(records.lines);
    expect(zeroed.records.totals).toEqual(emptyRecords().totals);
    expect(readRecords(JSON.stringify({ version: 1, lines: [], totals: records.totals })).status).toBe('repaired');
    // Unknown fields alone are ignored, not a repair.
    expect(readRecords(JSON.stringify({ ...JSON.parse(writeRecords(records)!), extra: 1 }))).toEqual({ records, status: 'ok' });
  });
});

describe('Day Off store', () => {
  it('saves a finished run under one key and reads it back after a reload', () => {
    const storage = new MemoryStorage();
    const store = new DayOffStore(storage);
    expect(store.status).toBe('empty');
    expect(storage.saved).toBeNull();
    const run = makeRun({ carves: 3 });
    const results = [run];
    const notes = store.sync(day(results));
    expect(notes).toEqual([{ index: 0, run, counted: true, first: true, bests: [], saved: true }]);
    expect([...storage.items.keys()]).toEqual(['powderhounds.dayOff.records']);
    expect(JSON.parse(storage.saved!)).toMatchObject({ version: 1, lines: { homeward: { runs: 1, score: run.score, cleanScore: run.score, fastest: 15 } } });
    // Looking again at the same day writes nothing more.
    const writes = storage.writes;
    expect(store.sync(day(results))).toEqual([]);
    expect(store.sync(day(results, { stage: 'finished' }))).toEqual([]);
    expect(storage.writes).toBe(writes);
    expect(store.note(0)?.run).toBe(run);
    expect(store.note(1)).toBeNull();

    // A new page: a new store over the same storage, and a new day.
    const reloaded = new DayOffStore(storage);
    expect(reloaded.status).toBe('ok');
    expect(reloaded.records).toEqual(store.records);
    expect(reloaded.note(0)).toBeNull();
    const better = makeRun({ speed: 100, carves: 5 });
    const [note] = reloaded.sync(day([better]));
    expect(note).toMatchObject({ counted: true, first: false, saved: true });
    expect(note.bests).toEqual(['score', 'cleanScore', 'fastest', 'topSpeed', 'carves']);
    expect(JSON.parse(storage.saved!).lines.homeward).toMatchObject({ runs: 2, cleanRuns: 2, score: better.score, fastest: 12 });
  });

  it('never writes a run in progress, a dropped run or a day closed part-way down', () => {
    const storage = new MemoryStorage();
    const store = new DayOffStore(storage);
    const reads = storage.reads;
    const current = newRun('powder');
    for (let i = 0; i < 400; i++) measureRide(current, { dt: DT, moved: 4, speed: 80, phase: 'carve', turnRate: 0.5, down: 0, from: 2000 - i * 2, to: 1998 - i * 2, tumbled: false, landing: null, onLine: true, closed: false });
    const results: DayOffResult[] = [];
    const riding = day(results, { stage: 'riding', line: 'homeward', lineReached: true, current });
    for (let i = 0; i < 50; i++) expect(store.sync(riding)).toEqual([]);
    expect(store.sync(day(results, { stage: 'ascending', unfinished: 1 }))).toEqual([]);
    expect(store.sync(day(results, { stage: 'finished', unfinished: 1, endReason: 'You called it a day at Base Lodge.' }))).toEqual([]);
    expect(storage.writes).toBe(0);
    expect(storage.reads).toBe(reads);
    expect(storage.saved).toBeNull();
    expect(store.records).toEqual(emptyRecords());
  });

  it('refuses malformed and closed-ground results without touching storage', () => {
    const storage = new MemoryStorage();
    const store = new DayOffStore(storage);
    const good = makeRun();
    const bad = [
      { ...good, score: 999_999 },
      { ...good, distance: NaN },
      { ...good, topSpeed: 0 },
      makeRun({ speed: 150, carves: 30, closed: true }),
      // A second claim on a line already credited today.
      makeRun({ speed: 150 }),
    ] as DayOffResult[];
    const results = [good];
    store.sync(day(results));
    const saved = storage.saved;
    const reads = storage.reads;
    const writes = storage.writes;
    results.push(...bad);
    const notes = store.sync(day(results));
    expect(notes.map((n) => n.index)).toEqual([1, 2, 3, 4, 5]);
    expect(notes.every((n) => !n.counted && !n.saved && !n.first && n.bests.length === 0)).toBe(true);
    expect(storage.reads).toBe(reads);
    expect(storage.writes).toBe(writes);
    expect(storage.saved).toBe(saved);
    expect(store.records.lines.homeward).toMatchObject({ runs: 1, score: good.score, topSpeed: 80 });
    expect(store.commit({ ...good, drop: -4 } as DayOffResult).counted).toBe(false);
    expect(storage.saved).toBe(saved);
  });

  it('leaves a save from a newer version exactly as it found it', () => {
    const storage = new MemoryStorage();
    const newer = JSON.stringify({ version: 2, lines: {}, seasons: [{ year: 2027 }] });
    storage.items.set(DAY_OFF_STORAGE_KEY, newer);
    const store = new DayOffStore(storage);
    expect(store.status).toBe('newer');
    const [note] = store.sync(day([makeRun()]));
    expect(note).toMatchObject({ counted: true, saved: false });
    expect(storage.saved).toBe(newer);
    expect(storage.writes).toBe(0);
    // The session still has its bests.
    expect(store.records.lines.homeward?.runs).toBe(1);
  });

  it('replaces a save that is not one, and repairs a damaged one, on the next finished run', () => {
    const storage = new MemoryStorage();
    storage.items.set(DAY_OFF_STORAGE_KEY, '{"version":1,"lines":{"homeward":{"runs":"NaN"');
    const store = new DayOffStore(storage);
    expect(store.status).toBe('corrupt');
    expect(store.records).toEqual(emptyRecords());
    expect(storage.saved).toContain('NaN');
    const run = makeRun();
    expect(store.sync(day([run]))[0]).toMatchObject({ counted: true, first: true, saved: true });
    expect(readRecords(storage.saved)).toMatchObject({ status: 'ok', records: { lines: { homeward: { runs: 1, score: run.score } } } });

    const damaged = JSON.parse(storage.saved!);
    damaged.lines['north-bowl'] = { runs: -2 };
    storage.items.set(DAY_OFF_STORAGE_KEY, JSON.stringify(damaged));
    const next = new DayOffStore(storage);
    expect(next.status).toBe('repaired');
    expect(Object.keys(next.records.lines)).toEqual(['homeward']);
    next.sync(day([makeRun({ line: 'north-bowl' })]));
    expect(readRecords(storage.saved).status).toBe('ok');
    expect(Object.keys(JSON.parse(storage.saved!).lines)).toEqual(['homeward', 'north-bowl']);
  });

  it('keeps the session’s bests when storage is missing, blocked or full, and saves them when it can', () => {
    const none = new DayOffStore(null);
    expect(none.available).toBe(false);
    expect(none.sync(day([makeRun()]))[0]).toMatchObject({ counted: true, saved: false });
    expect(none.records.lines.homeward?.runs).toBe(1);

    const blocked = new MemoryStorage();
    blocked.failRead = true;
    const store = new DayOffStore(blocked);
    expect(store.available).toBe(false);
    expect(store.sync(day([makeRun()]))[0]).toMatchObject({ counted: true, saved: false });
    expect(blocked.writes).toBe(0);

    const full = new MemoryStorage();
    const quota = new DayOffStore(full);
    full.failWrite = true;
    const first = makeRun();
    const results = [first];
    expect(quota.sync(day(results))[0]).toMatchObject({ counted: true, saved: false });
    expect(full.saved).toBeNull();
    // The next run goes in with the one that could not be saved, not instead of it.
    full.failWrite = false;
    const second = makeRun({ line: 'north-bowl' });
    results.push(second);
    expect(quota.sync(day(results))[0]).toMatchObject({ index: 1, counted: true, saved: true });
    expect(Object.keys(JSON.parse(full.saved!).lines)).toEqual(['homeward', 'north-bowl']);
  });

  it('adds to what another tab saved since', () => {
    const storage = new MemoryStorage();
    const here = new DayOffStore(storage);
    const there = new DayOffStore(storage);
    there.sync(day([makeRun({ line: 'kestrel-chutes', speed: 100 })]));
    here.sync(day([makeRun()]));
    const lines = JSON.parse(storage.saved!).lines;
    expect(Object.keys(lines)).toEqual(['homeward', 'kestrel-chutes']);
    expect(lines['kestrel-chutes'].fastest).toBe(12);
  });
});
