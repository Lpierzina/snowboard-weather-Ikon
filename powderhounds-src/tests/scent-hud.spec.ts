// Moxie's nose as the HUD draws it on the snow: what the ring says for a squirrel on the air, what it remembers of
// a search, and that it reads which way a buried scent grows from her own samples and from nothing else.

import { describe, expect, it } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import type { Vec } from '../src/sim/geometry';
import { dist } from '../src/sim/geometry';
import { MissionSim } from '../src/sim/mission';
import { clearAt } from '../src/sim/obstacles';
import { ALTERNATE_SEED, DEFAULT_SEED } from '../src/sim/scenario';
import { MOXIE } from '../src/sim/search';
import {
  SCENT_HUD, ScentMemory, bearingWords, drawScentHud, scentBarsOf, scentColour, scentHudModel, scentRingRadius,
  type ScentHudInput, type ScentHudModel, type ScentHudView,
} from '../src/ui/scent-hud';
import { DT, dogOf, dogTo, playMoxie } from './dog';
import { respond } from './shift';

const EAST: Vec = { x: 1, y: 0 };
const input = (over: Partial<ScentHudInput> = {}): ScentHudInput => ({
  now: 100, pos: { x: 0, y: 0 }, facing: EAST, noseDown: false, clue: 0, dig: 0, investigate: false, hunt: null, memory: new ScentMemory(), ...over,
});
const angleBetween = (a: Vec, b: Vec): number => Math.acos(Math.min(1, Math.max(-1, (a.x * b.x + a.y * b.y) / (Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y)))));
/** A scent like the rules': strongest at its source, gone by `reach`, read in twelfths. */
const field = (source: Vec, reach = 160) => (p: Vec): number => Math.round(Math.max(0, 1 - dist(p, source) / reach) * 12) / 12;

describe('the ground she has sampled', () => {
  it('keeps one sample to a patch, brought up to date while she stands on it', () => {
    const m = new ScentMemory();
    m.note({ x: 0, y: 0 }, 0.25, 10);
    m.note({ x: 4, y: 3 }, 0.5, 11);
    expect(m.samples).toHaveLength(1);
    expect(m.samples[0]).toMatchObject({ x: 0, y: 0, strength: 0.5, at: 11 });
    m.note({ x: SCENT_HUD.memory.spacing + 1, y: 0 }, 0.75, 12);
    expect(m.samples).toHaveLength(2);
    // Cold ground is kept too: where there was nothing is worth knowing.
    m.note({ x: 60, y: 0 }, 0, 13);
    expect(m.samples).toHaveLength(3);
    expect(m.samples[2].strength).toBe(0);
    m.note({ x: 90, y: 0 }, Number.NaN, 14);
    m.note({ x: 120, y: 0 }, 9, 15);
    expect(m.samples.slice(-2).map((s) => s.strength)).toEqual([0, 1]);
  });

  it('forgets what is old, what is far, the oldest past its limit, and everything on a new shift', () => {
    const M = SCENT_HUD.memory;
    const m = new ScentMemory();
    // Quartering a patch of ground, a row at a time: more of it than she keeps.
    for (let i = 0; i < M.keep + 20; i++) m.note({ x: (i % 8) * (M.spacing + 1), y: Math.floor(i / 8) * (M.spacing + 1) }, 0.5, 100 + i * 0.1);
    expect(m.samples).toHaveLength(M.keep);
    expect(m.samples[0].at).toBeCloseTo(100 + 20 * 0.1, 6);

    const old = new ScentMemory();
    old.note({ x: 0, y: 0 }, 0.5, 10);
    old.note({ x: 40, y: 0 }, 0.5, 10 + M.age - 1);
    old.prune({ x: 40, y: 0 }, 10 + M.age + 0.5);
    expect(old.samples.map((s) => s.x)).toEqual([40]);

    const far = new ScentMemory();
    far.note({ x: 0, y: 0 }, 0.5, 10);
    far.note({ x: 40, y: 0 }, 0.5, 11);
    // Carried to the other mountain: none of it is under her any more.
    far.prune({ x: 40 + M.reach + 5, y: 0 }, 12);
    expect(far.samples).toEqual([]);

    const again = new ScentMemory();
    again.note({ x: 0, y: 0 }, 0.5, 500);
    again.note({ x: 30, y: 0 }, 0.5, 20);
    expect(again.samples.map((s) => s.at)).toEqual([20]);
  });

  it('knows the strongest patch, and nothing of the kind on cold ground', () => {
    const m = new ScentMemory();
    expect(m.best()).toBeNull();
    m.note({ x: 0, y: 0 }, 0, 1);
    expect(m.best()).toBeNull();
    m.note({ x: 20, y: 0 }, 0.5, 2);
    m.note({ x: 40, y: 0 }, 0.75, 3);
    m.note({ x: 60, y: 0 }, 0.25, 4);
    expect(m.best()).toMatchObject({ x: 40, strength: 0.75 });
  });
});

describe('reading which way the scent grows', () => {
  const walk = (m: ScentMemory, path: Vec[], scent: (p: Vec) => number, from = 0): number => {
    let now = from;
    for (const p of path) m.note(p, scent(p), (now += 0.6));
    return now;
  };

  it('says nothing from too little: too few patches, one spot, or no change between them', () => {
    const scent = field({ x: 100, y: 0 });
    const few = new ScentMemory();
    let now = walk(few, [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 40, y: 0 }], scent);
    expect(few.lead({ x: 40, y: 0 }, now)).toBeNull();

    const flat = new ScentMemory();
    now = walk(flat, Array.from({ length: 8 }, (_, i) => ({ x: i * 20, y: 0 })), () => 0.5);
    expect(flat.lead({ x: 140, y: 0 }, now)).toBeNull();

    const cold = new ScentMemory();
    now = walk(cold, Array.from({ length: 8 }, (_, i) => ({ x: i * 20, y: (i % 2) * 30 })), () => 0);
    expect(cold.lead({ x: 140, y: 0 }, now)).toBeNull();
  });

  it('points up the scent from a cast across it, and is surer the more the samples differ', () => {
    for (const source of [{ x: 120, y: 40 }, { x: -90, y: 110 }, { x: 30, y: -140 }, { x: -130, y: -60 }]) {
      const scent = field(source);
      const m = new ScentMemory();
      // A cast: out one way, back across, the way a dog quarters ground. None of it goes to the source.
      const path = [{ x: -40, y: -30 }, { x: -20, y: -30 }, { x: 0, y: -30 }, { x: 20, y: -30 }, { x: 40, y: -30 }, { x: 40, y: -10 }, { x: 40, y: 10 }, { x: 40, y: 30 }, { x: 20, y: 30 }, { x: 0, y: 30 }, { x: -20, y: 30 }];
      const now = walk(m, path, scent);
      const at = path[path.length - 1];
      const read = m.lead(at, now);
      expect(read, JSON.stringify(source)).not.toBeNull();
      expect(angleBetween(read!.toward, { x: source.x - 5, y: source.y - 5 }), JSON.stringify(source)).toBeLessThan(0.5);
      expect(Math.hypot(read!.toward.x, read!.toward.y)).toBeCloseTo(1, 6);
      expect(read!.sure).toBeGreaterThan(0.3);
      expect(read!.sure).toBeLessThanOrEqual(1);
    }
    // Two patches' worth of change is less sure than a whole slope of it.
    const slight = new ScentMemory();
    const steep = new ScentMemory();
    const line = Array.from({ length: 7 }, (_, i) => ({ x: i * 16, y: (i % 2) * 14 }));
    const a = walk(slight, line, (p) => Math.round((0.3 + p.x * 0.001) * 12) / 12);
    const b = walk(steep, line, (p) => Math.round((0.1 + p.x * 0.006) * 12) / 12);
    const weak = slight.lead(line[6], a);
    const strong = steep.lead(line[6], b);
    expect(strong).not.toBeNull();
    expect(strong!.toward.x).toBeGreaterThan(0.9);
    expect(weak === null || weak.sure < strong!.sure).toBe(true);
  });

  it('along a straight run says only what the run can: stronger ahead, or stronger behind', () => {
    const m = new ScentMemory();
    const now = walk(m, Array.from({ length: 8 }, (_, i) => ({ x: i * 18, y: 0 })), field({ x: 300, y: 0 }, 400));
    const read = m.lead({ x: 126, y: 0 }, now);
    expect(read).not.toBeNull();
    expect(read!.toward.x).toBeGreaterThan(0.99);
    expect(Math.abs(read!.toward.y)).toBeLessThan(0.05);
  });

  it('goes by the fresher ground, and leaves out what is stale or a long way off', () => {
    const F = SCENT_HUD.fit;
    const m = new ScentMemory();
    // Long ago and far off the scent grew to the west. Round her, now, it grows to the east.
    let now = walk(m, Array.from({ length: 8 }, (_, i) => ({ x: -F.within - 40 - i * 18, y: (i % 2) * 20 })), (p) => Math.round(Math.min(1, -p.x / 500) * 12) / 12);
    now = walk(m, Array.from({ length: 8 }, (_, i) => ({ x: i * 18, y: (i % 2) * 20 })), field({ x: 200, y: 0 }, 260), now + 5);
    const read = m.lead({ x: 126, y: 0 }, now);
    expect(read).not.toBeNull();
    expect(read!.toward.x).toBeGreaterThan(0.9);
  });

  it('says warmer, colder or steady against the last patch a few strides back', () => {
    const m = new ScentMemory();
    expect(m.trend({ x: 0, y: 0 }, 0.5)).toBeNull();
    m.note({ x: 0, y: 0 }, 0.5, 1);
    // Still on that patch: nothing to compare with yet.
    expect(m.trend({ x: 5, y: 0 }, 0.75)).toBeNull();
    expect(m.trend({ x: 30, y: 0 }, 0.75)).toBe('warmer');
    expect(m.trend({ x: 30, y: 0 }, 0.25)).toBe('colder');
    expect(m.trend({ x: 30, y: 0 }, 0.5)).toBe('steady');
    expect(m.trend({ x: 30, y: 0 }, 0.5 + 1 / 12)).toBe('warmer');
  });
});

describe('the ring on her day off: a squirrel on the air', () => {
  const hunt = (over: Partial<NonNullable<ScentHudInput['hunt']>> = {}): NonNullable<ScentHudInput['hunt']> => ({ strength: 0.6, toward: { x: 0, y: 1 }, distance: 180, under: false, over: false, ...over });

  it('points where the rules say it is, with how far and how strong', () => {
    const m = scentHudModel(input({ hunt: hunt() }));
    expect(m).toMatchObject({ mode: 'hunt', toward: { x: 0, y: 1 }, sure: 1, inferred: false, distance: 180, under: false, spot: null, here: false, bars: 3 });
    expect(m.title).toBe('Strong scent');
    // Facing east with it to the south: on her right.
    expect(m.detail).toMatch(/^right · \d+ m$/);
    expect(m.presence).toBeGreaterThan(0.8);
    expect(m.trail).toEqual([]);
    expect(scentHudModel(input({ hunt: hunt({ strength: 0.9 }) })).title).toBe('Very close');
    expect(scentHudModel(input({ hunt: hunt({ strength: 0.4 }) })).title).toBe('Squirrel');
    expect(scentHudModel(input({ hunt: hunt({ strength: 0.1 }) })).title).toBe('Faint scent');
  });

  it('is faint with nothing on the air and gone when the run is over', () => {
    const none = scentHudModel(input({ hunt: hunt({ strength: 0, toward: null, distance: null }) }));
    expect(none).toMatchObject({ toward: null, bars: 0, title: 'Nothing on the air', detail: 'Head for the trees' });
    expect(none.presence).toBeGreaterThan(0);
    expect(none.presence).toBeLessThan(0.4);
    const over = scentHudModel(input({ hunt: hunt({ over: true }) }));
    expect(over.presence).toBe(0);
    expect(over.toward).toBeNull();
  });

  it('marks the snow over one that is under it and close, and only then', () => {
    const near = scentHudModel(input({ pos: { x: 10, y: 20 }, hunt: hunt({ under: true, distance: 60, toward: { x: 1, y: 0 } }) }));
    expect(near.under).toBe(true);
    expect(near.spot).toEqual({ x: 70, y: 20 });
    expect(near.title).toBe('Under the snow');
    expect(near.detail).toMatch(/dive in beside it/);
    const far = scentHudModel(input({ hunt: hunt({ under: true, distance: SCENT_HUD.under + 40 }) }));
    expect(far.spot).toBeNull();
    expect(scentHudModel(input({ hunt: hunt({ under: false, distance: 60 }) })).spot).toBeNull();
    // Right on top of it the rules give no direction: the ring says so.
    expect(scentHudModel(input({ hunt: hunt({ toward: null, distance: 0.2, strength: 1 }) }))).toMatchObject({ here: true, title: 'Right here!' });
  });

  it('never keeps a memory of squirrels: they move, and the rules say where the one she has is', () => {
    const memory = new ScentMemory();
    memory.note({ x: 0, y: 0 }, 0.5, 90);
    memory.note({ x: 30, y: 0 }, 0.75, 95);
    const m = scentHudModel(input({ hunt: hunt(), memory }));
    expect(m.trail).toEqual([]);
    expect(m.best).toBeNull();
  });
});

describe('the ring in a search: a strength and nothing else', () => {
  it('is not there with her nose up and nothing remembered, and comes up when her nose goes down', () => {
    expect(scentHudModel(input()).presence).toBe(0);
    const down = scentHudModel(input({ noseDown: true }));
    expect(down).toMatchObject({ mode: 'search', strength: 0, bars: 0, title: 'No scent here', toward: null, inferred: false, distance: null });
    expect(down.presence).toBeGreaterThan(0.5);
    const strong = scentHudModel(input({ noseDown: true, clue: 0.9 }));
    expect(strong).toMatchObject({ bars: 5, title: 'Strong scent' });
    expect(strong.presence).toBeGreaterThan(down.presence);
    expect(scentHudModel(input({ noseDown: true, clue: 0.25 })).title).toBe('Trace scent');
    expect(scentHudModel(input({ noseDown: true, clue: 0.6 })).title).toBe('Scent');
  });

  it('nose up shows only what she remembers, fainter, and no reading of her own', () => {
    const memory = new ScentMemory();
    memory.note({ x: 0, y: 0 }, 0.5, 96);
    memory.note({ x: 30, y: 10 }, 0.75, 99);
    // The rules publish no strength with her nose up. Whatever is handed in, none is shown.
    const m = scentHudModel(input({ memory, clue: 0.8 }));
    expect(m).toMatchObject({ strength: 0, bars: 0, title: 'Nose up', toward: null, trend: null });
    expect(m.trail).toHaveLength(2);
    expect(m.presence).toBeGreaterThan(0);
    expect(m.presence).toBeLessThan(0.4);
    expect(m.best).toMatchObject({ x: 30, y: 10 });
    // And once it has all gone stale there is nothing to show.
    expect(scentHudModel(input({ memory, now: 99 + SCENT_HUD.memory.age + 1 })).presence).toBe(0);
  });

  it('draws the trail with its age, and pins the strongest patch only when she is not on it', () => {
    const memory = new ScentMemory();
    memory.note({ x: 0, y: 0 }, 0.25, 60);
    memory.note({ x: 40, y: 0 }, 0.75, 80);
    memory.note({ x: 80, y: 0 }, 0.5, 100);
    const away = scentHudModel(input({ memory, pos: { x: 80, y: 0 }, noseDown: true, clue: 0.5 }));
    expect(away.trail.map((t) => t.strength)).toEqual([0.25, 0.75, 0.5]);
    expect(away.trail[0].fade).toBeLessThan(away.trail[1].fade);
    expect(away.trail[2].fade).toBeCloseTo(1, 6);
    expect(away.best).toEqual({ x: 40, y: 0, strength: 0.75 });
    expect(away.trend).toBe('colder');
    const on = scentHudModel(input({ memory, pos: { x: 42, y: 0 }, noseDown: true, clue: 0.75, now: 101 }));
    expect(on.best).toBeNull();
  });

  it('says Investigate when the rules offer it, and shows the pawing', () => {
    const here = scentHudModel(input({ noseDown: true, clue: 0.9, investigate: true }));
    expect(here).toMatchObject({ here: true, title: 'Investigate here', detail: '' });
    const dig = scentHudModel(input({ clue: 0.9, dig: 0.4 }));
    expect(dig).toMatchObject({ noseDown: true, dig: 0.4, detail: 'Pawing at the snow' });
    expect(dig.presence).toBeGreaterThan(0.6);
  });

  it('carries nothing but what it was given: the same samples give the same ring wherever anyone is buried', () => {
    const build = (): ScentHudModel => {
      const memory = new ScentMemory();
      const scent = field({ x: 140, y: 30 });
      let now = 0;
      for (let i = 0; i < 9; i++) {
        const p = { x: i * 15, y: (i % 3) * 18 };
        memory.note(p, scent(p), (now += 0.7));
      }
      return scentHudModel(input({ memory, now, pos: { x: 120, y: 36 }, noseDown: true, clue: scent({ x: 120, y: 36 }) }));
    };
    const a = build();
    expect(a).toEqual(build());
    expect(a.inferred).toBe(true);
    expect(a.toward!.x).toBeGreaterThan(0.7);
    expect(a.detail).toMatch(/stronger ahead/);
    expect(a.distance).toBeNull();
    expect(a.spot).toBeNull();
  });
});

describe('a real search, played as Moxie', () => {
  it.each([DEFAULT_SEED, ALTERNATE_SEED])('reads the way to the scent from her own samples, and never holds where anyone lies (%s)', { timeout: 120000 }, (seed) => {
    const sim = new MissionSim(seed);
    expect(sim.decideSnowcat(false).ok).toBe(true);
    expect(sim.headOut().ok).toBe(true);
    const pilot = new Autopilot(sim);
    sim.reportTerrainSet();
    expect(pilot.runUntil(() => sim.state.phase === 'incident', 30)).toBe(true);
    respond({ sim, pilot }, { stageCat: false, evac: 'snowcat' });
    // The test's own knowledge, for choosing where to walk her and for marking the HUD's answer. The HUD has none of it.
    const hidden = sim.debugReveal();
    const source = hidden.scent!;
    const buried = hidden.buried!;
    playMoxie(sim);
    const s = sim.state;
    const c = dogOf(sim);
    const memory = new ScentMemory();
    // Start her out at the edge of the scent, off to one side, on ground a dog can stand on.
    let start: Vec | null = null;
    for (let k = 0; k < 24 && !start; k++) {
      const a = (k * Math.PI) / 12;
      const p = { x: source.x + Math.cos(a) * 150, y: source.y + Math.sin(a) * 150 };
      if (clearAt(p, MOXIE.girth + 6)) start = p;
    }
    expect(start).not.toBeNull();
    s.moxie.pos = { ...start! };
    const side = { x: -(source.y - start!.y) / 150, y: (source.x - start!.x) / 150 };
    // A cast across the slope and in, the way a handler works a dog: never straight at it.
    const legs = [
      { x: start!.x + (source.x - start!.x) * 0.3 + side.x * 55, y: start!.y + (source.y - start!.y) * 0.3 + side.y * 55 },
      { x: start!.x + (source.x - start!.x) * 0.55 - side.x * 45, y: start!.y + (source.y - start!.y) * 0.55 - side.y * 45 },
      { x: start!.x + (source.x - start!.x) * 0.8 + side.x * 30, y: start!.y + (source.y - start!.y) * 0.8 + side.y * 30 },
    ];
    let reads = 0;
    let good = 0;
    let shown = 0;
    let warmest = 0;
    for (const leg of legs) {
      dogTo(sim, leg, {
        tolerance: 12, focusWithin: 1e6, maxSeconds: 60,
        each: () => {
          const noseDown = c.gait === 'sniff' || c.gait === 'dig' || c.clue > 0;
          if (noseDown) memory.note(s.moxie.pos, c.clue, s.clock.shift);
          const model = scentHudModel({
            now: s.clock.shift, pos: s.moxie.pos, facing: s.moxie.facing, noseDown, clue: c.clue, dig: c.digProgress,
            investigate: /Investigate/.test(c.interaction), hunt: null, memory,
          });
          if (model.presence > 0) shown++;
          warmest = Math.max(warmest, model.strength);
          expect(model.mode).toBe('search');
          expect(model.distance).toBeNull();
          expect(model.spot).toBeNull();
          if (!model.toward) return;
          expect(model.inferred).toBe(true);
          if (model.sure < 0.5) return;
          reads++;
          if (angleBetween(model.toward, { x: source.x - s.moxie.pos.x, y: source.y - s.moxie.pos.y }) < Math.PI / 3) good++;
        },
      });
    }
    expect(shown).toBeGreaterThan(60);
    expect(warmest).toBeGreaterThan(0.4);
    // Once it is sure of itself it is right most of the time: the scent is patchy, and the ring says how sure it is.
    expect(reads).toBeGreaterThan(40);
    expect(good / reads).toBeGreaterThan(0.75);
    // Nothing she remembers is where they lie, and none of it was read from there.
    expect(memory.samples.length).toBeGreaterThan(6);
    const text = JSON.stringify(memory.samples);
    expect(text).not.toContain(String(buried.x));
    expect(text).not.toContain(String(buried.y));
    expect(text).not.toContain(String(source.x));
    expect(DT).toBeGreaterThan(0);
  });
});

describe('what it says about a direction', () => {
  it('names it from the way she faces', () => {
    expect(bearingWords({ x: 1, y: 0 }, EAST)).toBe('ahead');
    expect(bearingWords({ x: -1, y: 0 }, EAST)).toBe('behind');
    // South is down the map, which is on the right of a dog facing east.
    expect(bearingWords({ x: 0, y: 1 }, EAST)).toBe('right');
    expect(bearingWords({ x: 0, y: -1 }, EAST)).toBe('left');
    expect(bearingWords({ x: Math.SQRT1_2, y: Math.SQRT1_2 }, EAST)).toBe('ahead right');
    expect(bearingWords({ x: -Math.SQRT1_2, y: -Math.SQRT1_2 }, EAST)).toBe('behind left');
  });

  it('has a bar for any trace and all of them only for a strong one', () => {
    expect(scentBarsOf(0)).toBe(0);
    expect(scentBarsOf(Number.NaN)).toBe(0);
    expect(scentBarsOf(0.01)).toBe(1);
    expect(scentBarsOf(0.5)).toBe(3);
    expect(scentBarsOf(1)).toBe(SCENT_HUD.bars);
    expect(scentBarsOf(4)).toBe(SCENT_HUD.bars);
  });

  it('goes from cold blue to hot ember', () => {
    const cold = scentColour(0);
    const hot = scentColour(1);
    expect(cold[2]).toBeGreaterThan(cold[0]);
    expect(hot[0]).toBeGreaterThan(hot[2] * 2);
    let last = scentColour(0);
    for (let i = 1; i <= 20; i++) {
      const c = scentColour(i / 20);
      expect(c[2]).toBeLessThanOrEqual(last[2]);
      expect(c[0]).toBeGreaterThanOrEqual(last[0]);
      for (const v of c) expect(Number.isInteger(v) && v >= 0 && v <= 255).toBe(true);
      last = c;
    }
    expect(scentColour(-3)).toEqual(cold);
    expect(scentColour(7)).toEqual(hot);
  });
});

describe('painting it', () => {
  /** Enough of a 2-D context to be drawn on, keeping count of what was. */
  function fake(): { ctx: CanvasRenderingContext2D; calls: Record<string, number>; text: { text: string; x: number; y: number }[]; rejects: number } {
    const calls: Record<string, number> = {};
    const text: { text: string; x: number; y: number }[] = [];
    const out = { ctx: null as unknown as CanvasRenderingContext2D, calls, text, rejects: 0 };
    const count = (name: string) => (...args: unknown[]): void => {
      calls[name] = (calls[name] ?? 0) + 1;
      for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) out.rejects++;
    };
    const target: Record<string, unknown> = {
      measureText: (t: string) => ({ width: t.length * 6.5 }),
      createLinearGradient: (...args: number[]) => {
        for (const a of args) if (!Number.isFinite(a)) out.rejects++;
        return { addColorStop: count('addColorStop') };
      },
      fillText: (t: string, x: number, y: number) => {
        calls.fillText = (calls.fillText ?? 0) + 1;
        text.push({ text: t, x, y });
      },
    };
    out.ctx = new Proxy(target, {
      get: (t, key: string) => (key in t ? t[key] : (t[key] = count(key))),
      set: (t, key: string, value) => { t[`=${key}`] = value; return true; },
    }) as unknown as CanvasRenderingContext2D;
    return out;
  }
  /** Straight down on the snow, `scale` pixels to the unit, with the screen's middle over (0, 0). */
  const top = (scale: number, over: Partial<ScentHudView> = {}): ScentHudView => ({
    width: 1200, height: 760, time: 3.2, still: false, clear: { l: 220, t: 80, r: 1000, b: 700 },
    project: (w) => ({ x: 600 + w.x * scale, y: 380 + w.y * scale }), ...over,
  });

  it('sizes the ring for the screen, between its least and its most on the snow', () => {
    const R = SCENT_HUD.ring;
    expect(scentRingRadius(top(2), { x: 0, y: 0 })).toBeCloseTo(R.px / 2, 6);
    expect(scentRingRadius(top(12), { x: 0, y: 0 })).toBe(R.min);
    expect(scentRingRadius(top(0.5), { x: 0, y: 0 })).toBe(R.max);
    expect(scentRingRadius({ project: () => null }, { x: 0, y: 0 })).toBe(R.min);
  });

  it('draws nothing but a clean canvas when there is nothing to show', () => {
    const f = fake();
    drawScentHud(f.ctx, top(2), scentHudModel(input()), { x: 0, y: 0 });
    expect(f.calls.clearRect).toBe(1);
    expect(f.calls.stroke ?? 0).toBe(0);
    expect(f.calls.fill ?? 0).toBe(0);
    expect(f.text).toEqual([]);
  });

  it('draws the ring, the pointer and the words for a squirrel, with the words inside what the HUD leaves clear', () => {
    const f = fake();
    const model = scentHudModel(input({ hunt: { strength: 0.7, toward: { x: 0.6, y: -0.8 }, distance: 120, under: false, over: false } }));
    const view = top(2);
    drawScentHud(f.ctx, view, model, { x: 0, y: 0 });
    expect(f.calls.stroke).toBeGreaterThan(5);
    expect(f.calls.fill).toBeGreaterThan(3);
    expect(f.calls.createLinearGradient).toBeUndefined();
    expect(f.calls.addColorStop).toBe(3);
    expect(f.text).toHaveLength(1);
    expect(f.text[0].text).toMatch(/^STRONG SCENT {2}· {2}ahead left · \d+ m$/);
    expect(f.text[0].x).toBeGreaterThan(view.clear.l);
    expect(f.text[0].x).toBeLessThan(view.clear.r);
    expect(f.text[0].y).toBeGreaterThan(380);
    expect(f.text[0].y).toBeLessThan(view.clear.b);
    expect(f.rejects).toBe(0);
  });

  it('keeps the words on the screen with her at its very edge', () => {
    for (const at of [{ x: -700, y: 0 }, { x: 700, y: 0 }, { x: 0, y: 500 }, { x: 0, y: -500 }]) {
      const f = fake();
      const view = top(1, { project: (w) => ({ x: 600 + (w.x - at.x) * 1 + at.x, y: 380 + (w.y - at.y) * 1 + at.y }) });
      drawScentHud(f.ctx, view, scentHudModel(input({ pos: at, noseDown: true, clue: 0.5 })), at);
      expect(f.text).toHaveLength(1);
      expect(f.text[0].x).toBeGreaterThanOrEqual(view.clear.l);
      expect(f.text[0].x).toBeLessThanOrEqual(view.clear.r);
      expect(f.text[0].y).toBeGreaterThanOrEqual(view.clear.t);
      expect(f.text[0].y).toBeLessThanOrEqual(view.clear.b);
    }
  });

  it('draws what is in front of the lens and stops at what is behind it', () => {
    const f = fake();
    const memory = new ScentMemory();
    for (let i = 0; i < 8; i++) memory.note({ x: i * 15 - 60, y: (i % 2) * 20 - 40 }, i / 8, 90 + i);
    const model = scentHudModel(input({ memory, noseDown: true, clue: 0.75, pos: { x: 0, y: 0 } }));
    // The follow camera low behind her: everything south of her feet is behind the lens.
    const view = top(4, { project: (w) => (w.y > 10 ? null : { x: 600 + w.x * 4, y: 380 + w.y * 1.6 }) });
    expect(() => drawScentHud(f.ctx, view, model, { x: 0, y: 0 })).not.toThrow();
    expect(f.calls.stroke).toBeGreaterThan(3);
    expect(f.rejects).toBe(0);
    // With her own feet behind the lens there is nowhere to draw it.
    const none = fake();
    drawScentHud(none.ctx, top(4, { project: () => null }), model, { x: 0, y: 0 });
    expect(none.calls.stroke ?? 0).toBe(0);
    expect(none.text).toEqual([]);
  });

  it('holds still under reduced motion: the same picture whatever the clock says', () => {
    const model = scentHudModel(input({ hunt: { strength: 0.5, toward: { x: 1, y: 0 }, distance: 90, under: true, over: false } }));
    const record = (time: number): string => {
      const log: string[] = [];
      const target: Record<string, unknown> = {
        measureText: (t: string) => ({ width: t.length * 6.5 }),
        createLinearGradient: (...a: number[]) => { log.push(`grad ${a.join(',')}`); return { addColorStop: (o: number, c: string) => log.push(`stop ${o} ${c}`) }; },
      };
      const ctx = new Proxy(target, {
        get: (t, key: string) => (key in t ? t[key] : (...a: unknown[]) => { log.push(`${key} ${a.join(',')}`); }),
        set: (_t, key: string, value) => { log.push(`${key}=${String(value)}`); return true; },
      }) as unknown as CanvasRenderingContext2D;
      drawScentHud(ctx, top(2, { time, still: true }), model, { x: 0, y: 0 });
      return log.join('\n');
    };
    expect(record(1.3)).toBe(record(977.1));
  });
});
