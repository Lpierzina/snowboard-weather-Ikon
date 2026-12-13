// MOXIE'S DAY OFF: the squirrels' own rules, on a made-up stand of timber so nothing here depends on a mountain.
import { describe, expect, it } from 'vitest';
import type { Vec } from '../src/sim/geometry';
import { dist, normalize, sub } from '../src/sim/geometry';
import {
  HUNT, SQUIRRELS, SQUIRREL_KINDS, callOff, huntClock, huntResult, inTheOpen, known, onSnowfield, plantSquirrels, scentOf, scentWords, sightOf, squirrelForLead,
  squirrelInSight, stepSquirrels, treedCount, watchSquirrels,
} from '../src/sim/squirrels';
import type { HuntDog, HuntTree, HuntWorld, Squirrel, SquirrelEvent, SquirrelKind } from '../src/sim/squirrels';

const DT = 1 / 30;
const SIDE = 2400;
const LENGTH = 6000;

/** A long strip of open, soft snow with a tree every hundred and ten units, and a line straight down the middle of it. */
function stand(): { world: HuntWorld; trees: HuntTree[]; line: Vec[] } {
  const trees: HuntTree[] = [];
  for (let y = 60; y < LENGTH; y += 110) for (let x = 60; x < SIDE; x += 110) trees.push({ prop: trees.length, pos: { x, y }, r: 4, scale: 1 });
  const world: HuntWorld = {
    treesNear: (p, reach) => trees.filter((t) => dist(t.pos, p) <= reach),
    open: (p) => p.x > 0 && p.x < SIDE && p.y > 0 && p.y < LENGTH,
    soft: () => true,
  };
  return { world, trees, line: [{ x: SIDE / 2, y: 0 }, { x: SIDE / 2, y: LENGTH }] };
}

/**
 * The same strip with a snowfield down the middle of it: no tree for three hundred and thirty units either side of
 * the line, and timber beyond.
 */
const MEADOW = 330;
function meadow(): { world: HuntWorld; trees: HuntTree[]; line: Vec[] } {
  const base = stand();
  const trees = base.trees.filter((t) => Math.abs(t.pos.x - SIDE / 2) > MEADOW).map((t, i) => ({ ...t, prop: i }));
  return { world: { ...base.world, treesNear: (p, reach) => trees.filter((t) => dist(t.pos, p) <= reach) }, trees, line: base.line };
}
const nearestTree = (p: Vec, trees: readonly HuntTree[]): number => Math.min(...trees.map((t) => dist(t.pos, p)));

const plant = (lap = 0): { list: Squirrel[]; world: HuntWorld; line: Vec[] } => {
  const { world, line } = stand();
  return { list: plantSquirrels('SQUIRREL-TEST', lap, line, world), world, line };
};

/** One squirrel of a kind, on its own, well inside the stand. */
function one(kind: SquirrelKind): { q: Squirrel; world: HuntWorld } {
  const { list, world } = plant();
  const q = list.find((s) => s.kind === kind && s.pos.y > 500 && s.pos.y < LENGTH - 500);
  if (!q) throw new Error(`no ${kind} squirrel planted`);
  return { q, world };
}

/**
 * A dog that runs at the squirrel at Moxie's sprint, nose down over one that has gone under the snow, and dives in
 * beside it when she is close enough to flush it. Returns everything that happened.
 */
function chase(q: Squirrel, world: HuntWorld, from: Vec, seconds: number, opts: { speed?: number; dive?: boolean; stopAt?: number } = {}): { events: SquirrelEvent[]; dog: Vec; t: number } {
  const dog = { ...from };
  const events: SquirrelEvent[] = [];
  let t = 0;
  for (; t < seconds && q.mode !== 'treed'; t += DT) {
    const gap = dist(dog, q.pos);
    const stride = Math.min((opts.speed ?? 205) * DT, Math.max(0, gap - Math.max(4, opts.stopAt ?? 0)));
    const dir = normalize(sub(q.pos, dog));
    dog.x += dir.x * stride;
    dog.y += dir.y * stride;
    const under = (opts.dive ?? true) && q.mode === 'tunnel' && dist(dog, q.pos) < HUNT.flush;
    const state: HuntDog = { pos: dog, under, nose: q.mode === 'tunnel' };
    events.push(...stepSquirrels([q], state, world, DT, t, [dog]));
  }
  return { events, dog, t };
}

describe('the three kinds of squirrel', () => {
  it('are fast white ones, bigger gray ones and jumpy brown ones', () => {
    expect([...SQUIRREL_KINDS].sort()).toEqual(['brown', 'gray', 'white']);
    const { white, gray, brown } = SQUIRRELS;
    // White: the fastest, the smallest, and the hardest to pick out on the snow.
    expect(white.speed).toBeGreaterThan(brown.speed);
    expect(brown.speed).toBeGreaterThan(gray.speed);
    expect(white.size).toBeLessThan(brown.size);
    expect(white.sight).toBeLessThan(brown.sight);
    // Gray: the biggest, seen from furthest off, and the soonest up a tree.
    expect(gray.size).toBeGreaterThan(brown.size);
    expect(gray.sight).toBeGreaterThan(brown.sight);
    expect(gray.nerve).toBeLessThan(brown.nerve);
    // Brown: hops highest and jinks hardest.
    expect(brown.hop).toBeGreaterThan(gray.hop * 2);
    expect(brown.hop).toBeGreaterThan(white.hop * 2);
    expect(brown.jink).toBeGreaterThan(gray.jink * 2);
    expect(brown.jink).toBeGreaterThan(white.jink * 2);
    // Every one of them is slower than Moxie at a sprint, or none could be treed.
    for (const kind of SQUIRREL_KINDS) expect(SQUIRRELS[kind].speed).toBeLessThan(208);
  });

  it('the run asks for twenty treed in six minutes, and five rocks flagged', () => {
    expect(HUNT.goal).toBe(20);
    expect(HUNT.seconds).toBe(360);
    expect(HUNT.flags).toBe(5);
    expect(HUNT.population).toBeGreaterThanOrEqual(HUNT.goal * 2);
    // The last minute of it is the one they are all out in.
    expect(HUNT.frenzy.last).toBe(60);
    expect(huntClock(360)).toBe('6:00');
    expect(huntClock(59.2)).toBe('1:00');
    expect(huntClock(0.4)).toBe('0:01');
    expect(huntClock(-3)).toBe('0:00');
  });
});

describe('where they live', () => {
  it('in the timber either side of the Lead’s line, all three kinds, spread down it, the same every time', () => {
    const { list, world, line } = plant();
    expect(list.length).toBeGreaterThanOrEqual(HUNT.population - 4);
    expect(list.length).toBeLessThanOrEqual(HUNT.population);
    const kinds = { white: 0, gray: 0, brown: 0 };
    for (const [i, s] of list.entries()) {
      expect(s.id).toBe(i);
      kinds[s.kind]++;
      expect(s.mode).toBe('forage');
      // By a tree, on open ground, off the line itself.
      expect(world.treesNear(s.home, 6).length).toBeGreaterThan(0);
      expect(world.open(s.pos)).toBe(true);
      const off = Math.abs(s.home.x - line[0].x);
      expect(off).toBeGreaterThanOrEqual(HUNT.home.near - 1);
      expect(off).toBeLessThanOrEqual(HUNT.home.far + 1);
    }
    for (const kind of SQUIRREL_KINDS) expect(kinds[kind]).toBeGreaterThanOrEqual(8);
    // Down the whole line, not bunched at one end of it; and no two at home on the same tree.
    const ys = list.map((s) => s.home.y);
    expect(Math.min(...ys)).toBeLessThan(LENGTH * 0.2);
    expect(Math.max(...ys)).toBeGreaterThan(LENGTH * 0.8);
    for (const a of list) for (const b of list) if (a.id < b.id) expect(dist(a.home, b.home)).toBeGreaterThan(20);
    // The same seed and run plant the same squirrels; another run plants others.
    const again = plant().list;
    expect(again.map((s) => [s.kind, s.home.x, s.home.y])).toEqual(list.map((s) => [s.kind, s.home.x, s.home.y]));
    const next = plant(1).list;
    expect(next.map((s) => [s.kind, s.home.x, s.home.y])).not.toEqual(list.map((s) => [s.kind, s.home.x, s.home.y]));
  });

  it('left alone they look for food on the snow round their own tree, and now and then go under it after something', () => {
    const { list, world } = plant();
    const events: SquirrelEvent[] = [];
    let moved = 0;
    const start = list.map((s) => ({ ...s.pos }));
    for (let t = 0; t < 90; t += DT) events.push(...stepSquirrels(list, null, world, DT, t));
    for (const [i, s] of list.entries()) {
      // Never far from home, never up a tree with nobody after it.
      expect(dist(s.pos, s.home)).toBeLessThan(HUNT.forage.range + HUNT.forage.digReach[1] + 30);
      expect(['forage', 'alert', 'tunnel']).toContain(s.mode);
      if (dist(s.pos, start[i]) > 3) moved++;
    }
    expect(moved).toBeGreaterThan(list.length * 0.8);
    expect(events.some((e) => e.kind === 'dive')).toBe(true);
    expect(events.some((e) => e.kind === 'surface')).toBe(true);
    expect(events.some((e) => e.kind === 'treed')).toBe(false);
  });
});

describe('all squirrels run from Moxie', () => {
  for (const kind of SQUIRREL_KINDS) {
    it(`a ${kind} one sits up as she comes near, runs when she comes on, and never runs toward her`, () => {
      const { q, world } = one(kind);
      const def = SQUIRRELS[kind];
      const dog = { x: q.pos.x, y: q.pos.y - 400 };
      let noticed = false;
      let ran = false;
      for (let t = 0; t < 12 && !ran; t += DT) {
        dog.y += 70 * DT;
        const before = dist(dog, q.pos);
        const was = { ...q.pos };
        stepSquirrels([q], { pos: dog, under: false, nose: false }, world, DT, t, [dog]);
        if (q.mode === 'alert') noticed = true;
        if (q.mode === 'flee' || q.mode === 'to-tree') {
          ran = true;
          // It sat up or ran no later than its own nerve allows, and what it did was open the gap.
          expect(before).toBeLessThanOrEqual(def.notice + 12);
          for (let k = 0; k < 10; k++) stepSquirrels([q], { pos: dog, under: false, nose: false }, world, DT, t, [dog]);
          expect(dist(dog, q.pos)).toBeGreaterThan(dist(dog, was));
        }
      }
      expect(ran).toBe(true);
      expect(noticed || dist(dog, q.pos) < def.notice + 60).toBe(true);
    });

    it(`a ${kind} one stayed on is treed, and once up it does not come down`, () => {
      const { q, world } = one(kind);
      const run = chase(q, world, { x: q.pos.x + 30, y: q.pos.y - 260 }, 90);
      expect(q.mode).toBe('treed');
      expect(q.tree).not.toBeNull();
      expect(q.treedAt).not.toBeNull();
      const treed = run.events.filter((e) => e.kind === 'treed');
      expect(treed).toHaveLength(1);
      expect(treed[0]).toMatchObject({ id: q.id, squirrel: kind });
      // Up the trunk of a real tree, between the low boughs and the middle of it.
      expect(dist(q.pos, q.tree!.pos)).toBeLessThanOrEqual(q.tree!.r + 3);
      expect(q.up).toBeGreaterThanOrEqual(HUNT.perch.up[0]);
      expect(q.up).toBeLessThanOrEqual(HUNT.perch.up[1]);
      expect(q.climbed).toBe(1);
      // She goes away, she comes back, she sits under it for two minutes: it stays where it is.
      const perch = { ...q.pos };
      for (let t = 0; t < 120; t += DT) stepSquirrels([q], t < 60 ? null : { pos: { x: perch.x + 8, y: perch.y }, under: t > 90, nose: true }, world, DT, run.t + t);
      expect(q.mode).toBe('treed');
      expect(q.pos).toEqual(perch);
      expect(treedCount([q])).toMatchObject({ all: 1, [kind]: 1 });
    });
  }

  it('one she does not stay on is not treed: it dashes, looks back, and goes back to looking for food', () => {
    const { q, world } = one('brown');
    // She comes close enough to start it running, then stands where she is.
    const dog = { x: q.pos.x, y: q.pos.y - (SQUIRRELS.brown.bolt - 10) };
    const events: SquirrelEvent[] = [];
    let fled = false;
    for (let t = 0; t < 40; t += DT) {
      events.push(...stepSquirrels([q], { pos: dog, under: false, nose: false }, world, DT, t, [dog]));
      if (q.mode === 'flee') fled = true;
    }
    expect(fled).toBe(true);
    expect(events.some((e) => e.kind === 'treed')).toBe(false);
    expect(q.mode).not.toBe('treed');
    expect(q.mode).not.toBe('climb');
    expect(dist(dog, q.pos)).toBeGreaterThan(SQUIRRELS.brown.notice);
  });

  it('the gray ones give in soonest and the white ones hold out longest', () => {
    const time = (kind: SquirrelKind): number => {
      const { q, world } = one(kind);
      return chase(q, world, { x: q.pos.x + 30, y: q.pos.y - 260 }, 120).t;
    };
    const gray = time('gray');
    const white = time('white');
    expect(gray).toBeLessThan(25);
    expect(white).toBeGreaterThan(gray);
  });
});

describe('under the snow', () => {
  /** A white squirrel chased until it dives, with the dog left where she was when it went under. */
  function dived(): { q: Squirrel; world: HuntWorld; dog: Vec; t: number } {
    for (let lap = 0; lap < 6; lap++) {
      const { list, world } = plant(lap);
      for (const q of list.filter((s) => s.kind === 'white' && s.pos.y > 500 && s.pos.y < LENGTH - 500)) {
        const dog = { x: q.pos.x + 20, y: q.pos.y - 240 };
        for (let t = 0; t < 40 && q.mode !== 'treed' && q.mode !== 'climb'; t += DT) {
          const gap = dist(dog, q.pos);
          const dir = normalize(sub(q.pos, dog));
          // Close enough to keep it running, never so close that it gives in and trees.
          const stride = Math.min(190 * DT, Math.max(0, gap - 70));
          dog.x += dir.x * stride;
          dog.y += dir.y * stride;
          const events = stepSquirrels([q], { pos: dog, under: false, nose: false }, world, DT, t, [dog]);
          if (events.some((e) => e.kind === 'dive')) return { q, world, dog, t };
        }
      }
    }
    throw new Error('no white squirrel dived');
  }

  it('a squirrel dives into the snow and tunnels out somewhere else', () => {
    const { q, world, dog } = dived();
    expect(q.mode).toBe('tunnel');
    const down = { ...q.pos };
    expect(inTheOpen(q)).toBe(false);
    let deepest = 0;
    const events: SquirrelEvent[] = [];
    for (let t = 0; t < 12 && q.mode === 'tunnel'; t += DT) {
      // She stands where she was, nose up: nothing brings it out early.
      events.push(...stepSquirrels([q], { pos: dog, under: false, nose: false }, world, DT, t, [dog]));
      deepest = Math.min(deepest, q.height);
    }
    expect(deepest).toBeLessThan(-1);
    expect(events.filter((e) => e.kind === 'surface')).toHaveLength(1);
    expect(events.some((e) => e.kind === 'flushed')).toBe(false);
    expect(q.mode).toBe('alert');
    expect(q.height).toBe(0);
    expect(dist(down, q.pos)).toBeGreaterThan(HUNT.tunnel[0] * 0.6);
    expect(dist(down, q.pos)).toBeLessThan(HUNT.tunnel[1] + 20);
    // It comes up in the timber, not out on open snow with nowhere to go.
    expect(world.treesNear(q.pos, HUNT.cover).length).toBeGreaterThan(0);
  });

  it('under the snow it is out of sight, and in reach of her nose only close to and only with her nose down', () => {
    const { q } = dived();
    const far = { x: q.pos.x + HUNT.nose + 60, y: q.pos.y };
    const near = { x: q.pos.x + HUNT.nose - 40, y: q.pos.y };
    q.seenByMoxie = Infinity;
    q.seenByLead = Infinity;
    watchSquirrels([q], near, near, DT);
    expect(q.seenByMoxie).toBe(Infinity);
    expect(q.seenByLead).toBe(Infinity);
    expect(squirrelInSight([q], near, near, HUNT.leash)).toBeNull();
    expect(squirrelForLead([q], near)).toBeNull();
    // Nose up, nothing; nose down but too far, nothing; nose down and close, she has it, and stronger the nearer.
    expect(scentOf([q], near, false).strength).toBe(0);
    expect(scentOf([q], far, true).strength).toBe(0);
    const has = scentOf([q], near, true);
    expect(has).toMatchObject({ id: q.id, under: true });
    expect(has.strength).toBeGreaterThan(0.4);
    const closer = scentOf([q], { x: q.pos.x + 20, y: q.pos.y }, true);
    expect(closer.strength).toBeGreaterThan(has.strength);
    expect(scentWords(has, { x: -1, y: 0 })).toBe('Under the snow, ahead');
  });

  it('a dive into the snow beside it flushes it out and it runs for a tree', () => {
    const { q, world, t } = dived();
    const beside = { x: q.pos.x + HUNT.flush - 12, y: q.pos.y };
    // Stood beside it with her nose up, nothing; into the snow, and out it comes.
    expect(stepSquirrels([q], { pos: beside, under: false, nose: false }, world, DT, t, [beside]).some((e) => e.kind === 'flushed')).toBe(false);
    expect(q.mode).toBe('tunnel');
    const now = { x: q.pos.x + HUNT.flush - 12, y: q.pos.y };
    const events = stepSquirrels([q], { pos: now, under: true, nose: false }, world, DT, t, [now]);
    expect(events.filter((e) => e.kind === 'flushed')).toHaveLength(1);
    expect(q.mode).toBe('to-tree');
    expect(q.tree).not.toBeNull();
    // And from there it is treed without another dash.
    const run = chase(q, world, now, 20);
    expect(q.mode).toBe('treed');
    expect(run.events.some((e) => e.kind === 'dive')).toBe(false);
  });

  it('a dive beside one on the snow scares it straight for a tree', () => {
    const { q, world } = one('gray');
    const beside = { x: q.pos.x + HUNT.scare - 14, y: q.pos.y };
    const events = stepSquirrels([q], { pos: beside, under: true, nose: false }, world, DT, 0, [beside]);
    expect(events.filter((e) => e.kind === 'bolt')).toHaveLength(1);
    expect(q.mode).toBe('to-tree');
    // Too far off, the same dive does nothing of the kind.
    const other = one('gray');
    const off = { x: other.q.pos.x + HUNT.scare + 60, y: other.q.pos.y };
    expect(stepSquirrels([other.q], { pos: off, under: true, nose: false }, other.world, DT, 0, [off]).some((e) => e.kind === 'bolt')).toBe(false);
    expect(other.q.mode).not.toBe('to-tree');
  });
});

describe('her nose and their eyes', () => {
  it('Moxie smells a squirrel long before she sees it', () => {
    const { q } = one('white');
    const sight = SQUIRRELS.white.sight;
    expect(HUNT.scent).toBeGreaterThan(SQUIRRELS.gray.sight);
    const from = { x: q.pos.x - (sight + 150), y: q.pos.y };
    // Out of sight, but in the air: faint, and she knows which way.
    expect(squirrelInSight([q], from, from, HUNT.sendLeash)).toBeNull();
    const faint = scentOf([q], from, false);
    expect(faint.id).toBe(q.id);
    expect(faint.strength).toBeGreaterThan(0);
    expect(faint.toward!.x).toBeGreaterThan(0.99);
    expect(scentWords(faint, { x: 1, y: 0 })).toMatch(/scent, ahead$/);
    expect(scentWords(faint, { x: -1, y: 0 })).toMatch(/scent, behind$/);
    expect(scentWords(faint, { x: 0, y: -1 })).toMatch(/to the right$/);
    expect(scentWords(faint, { x: 0, y: 1 })).toMatch(/to the left$/);
    // Stronger as she closes, and nothing at all past the reach of her nose.
    const close = scentOf([q], { x: q.pos.x - 60, y: q.pos.y }, false);
    expect(close.strength).toBeGreaterThan(faint.strength);
    expect(scentWords(close, { x: 1, y: 0 })).toMatch(/^(Very close|Strong) scent/);
    expect(scentOf([q], { x: q.pos.x - (HUNT.scent + 30), y: q.pos.y }, false).strength).toBe(0);
    expect(scentWords(scentOf([], from, false), { x: 1, y: 0 })).toBe('Nothing on the air');
  });

  it('a squirrel on the snow is seen inside a watcher’s sight, the Lead’s reaching further, and remembered a few seconds', () => {
    const { q } = one('brown');
    const sight = SQUIRRELS.brown.sight;
    const outside = { x: q.pos.x + sight + 20, y: q.pos.y };
    expect(known(q)).toBe(false);
    // Past a dog's sight, inside a person's.
    watchSquirrels([q], outside, null, DT);
    expect(known(q)).toBe(false);
    watchSquirrels([q], null, outside, DT);
    expect(q.seenByLead).toBe(0);
    expect(q.seenByMoxie).toBeGreaterThan(0);
    expect(known(q)).toBe(true);
    expect(q.lastSeen).toEqual(q.pos);
    expect(squirrelForLead([q], outside)).toBe(q);
    // Lost to sight, it stays on the map for a few seconds and then is gone from it.
    for (let t = 0; t < HUNT.remember - 0.5; t += DT) watchSquirrels([q], null, null, DT);
    expect(known(q)).toBe(true);
    for (let t = 0; t < 1.5; t += DT) watchSquirrels([q], null, null, DT);
    expect(known(q)).toBe(false);
    expect(squirrelForLead([q], outside)).toBeNull();
    // Treed, it is known for good, wherever anybody is.
    q.mode = 'treed';
    watchSquirrels([q], null, null, 60);
    expect(known(q)).toBe(true);
  });

  it('choosing for herself Moxie goes for the nearest one she can see near the Lead; sent, she will go further', () => {
    const { list } = plant();
    const a = list.find((s) => s.kind === 'gray')!;
    const moxie = { x: a.pos.x + 120, y: a.pos.y };
    const leadNear = { x: a.pos.x + 200, y: a.pos.y };
    const leadFar = { x: a.pos.x + HUNT.leash + 200, y: a.pos.y };
    expect(squirrelInSight([a], moxie, leadNear, HUNT.leash)).toBe(a);
    expect(squirrelInSight([a], moxie, leadFar, HUNT.leash)).toBeNull();
    expect(squirrelInSight([a], moxie, leadFar, HUNT.sendLeash)).toBe(a);
    // One already up a tree, or going up, is nothing to chase.
    a.mode = 'climb';
    expect(squirrelInSight([a], moxie, leadNear, HUNT.leash)).toBeNull();
    expect(scentOf([a], moxie, false).strength).toBe(0);
    a.mode = 'treed';
    expect(squirrelInSight([a], moxie, leadNear, HUNT.leash)).toBeNull();
    expect(squirrelForLead([a], leadNear)).toBeNull();
  });
});

describe('the white ones of the snowfields', () => {
  it('live out on open snow beside the timber, as well as in it: white, each on its own patch, the same every time', () => {
    const { world, trees, line } = meadow();
    const list = plantSquirrels('SQUIRREL-TEST', 0, line, world);
    const onFields = list.filter((s) => s.field);
    const inTimber = list.filter((s) => !s.field);
    expect(onFields.length).toBe(HUNT.field.population);
    // The timber has its own, all three kinds, white among them; and they come first.
    expect(inTimber.length).toBeGreaterThan(HUNT.population * 0.6);
    for (const kind of SQUIRREL_KINDS) expect(inTimber.some((s) => s.kind === kind)).toBe(true);
    expect(list.findIndex((s) => s.field)).toBe(inTimber.length);
    for (const [i, s] of list.entries()) expect(s.id).toBe(i);
    for (const s of onFields) {
      expect(s.kind).toBe('white');
      expect(s.mode).toBe('forage');
      // Open snow: no tree near, and the timber in reach to run back to.
      const gap = nearestTree(s.home, trees);
      expect(gap).toBeGreaterThan(HUNT.field.clear);
      expect(gap).toBeLessThanOrEqual(HUNT.field.far);
      expect(world.open(s.pos)).toBe(true);
      expect(onSnowfield(s, world)).toBe(true);
    }
    for (const a of onFields) for (const b of onFields) if (a.id < b.id) expect(dist(a.home, b.home)).toBeGreaterThanOrEqual(HUNT.field.apart);
    // Down the line, not all at one end.
    const ys = onFields.map((s) => s.home.y);
    expect(Math.min(...ys)).toBeLessThan(LENGTH * 0.3);
    expect(Math.max(...ys)).toBeGreaterThan(LENGTH * 0.7);
    const again = plantSquirrels('SQUIRREL-TEST', 0, line, world);
    expect(again.map((s) => [s.kind, s.field, s.home.x, s.home.y])).toEqual(list.map((s) => [s.kind, s.field, s.home.x, s.home.y]));
    // With no snowfield there are none, and the timber is planted just as it is with one.
    expect(plant().list.some((s) => s.field)).toBe(false);
    expect(plantSquirrels('SQUIRREL-TEST', 0, line, world, HUNT.population, 0).map((s) => [s.kind, s.home.x, s.home.y])).toEqual(inTimber.map((s) => [s.kind, s.home.x, s.home.y]));
  });

  it('left alone one stays out on its snowfield', () => {
    const { world, trees, line } = meadow();
    const list = plantSquirrels('SQUIRREL-TEST', 0, line, world).filter((s) => s.field);
    for (let t = 0; t < 60; t += DT) stepSquirrels(list, null, world, DT, t);
    for (const s of list) {
      expect(dist(s.pos, s.home)).toBeLessThan(HUNT.forage.range + HUNT.forage.digReach[1] + 30);
      expect(nearestTree(s.pos, trees)).toBeGreaterThan(HUNT.field.clear - HUNT.forage.range - HUNT.forage.digReach[1] - 30);
      expect(['forage', 'alert', 'tunnel']).toContain(s.mode);
    }
  });

  it('chased, it runs back to the trees with her behind it, and is treed there', () => {
    const { world, trees, line } = meadow();
    const all = plantSquirrels('SQUIRREL-TEST', 0, line, world).filter((s) => s.field);
    let treed = 0;
    for (const q of all.slice(0, 6)) {
      const out = nearestTree(q.pos, trees);
      expect(out).toBeGreaterThan(HUNT.field.clear - 70);
      // She comes at it from further out on the snowfield, so the trees are behind it.
      const side = q.pos.x < SIDE / 2 ? 1 : -1;
      const from = { x: q.pos.x + side * 230, y: q.pos.y - 40 };
      const dog = { ...from };
      let dashes = 0;
      let was = q.mode;
      let leftSnowAt: number | null = null;
      let t = 0;
      for (; t < 50 && q.mode !== 'treed'; t += DT) {
        const gap = dist(dog, q.pos);
        const dir = normalize(sub(q.pos, dog));
        const stride = Math.min(205 * DT, Math.max(0, gap - 4));
        dog.x += dir.x * stride;
        dog.y += dir.y * stride;
        const before = nearestTree(q.pos, trees);
        stepSquirrels([q], { pos: dog, under: q.mode === 'tunnel' && gap < HUNT.flush, nose: q.mode === 'tunnel' }, world, DT, t, [dog]);
        if (q.mode === 'flee' && was !== 'flee') dashes++;
        // A dash begun out in the open is a dash toward the timber.
        if (q.mode === 'flee' && before > HUNT.cover + 20 && q.moving) expect(nearestTree(q.pos, trees)).toBeLessThan(before + 0.01);
        if (leftSnowAt === null && nearestTree(q.pos, trees) <= HUNT.cover) leftSnowAt = t;
        // It is never treed out on the snow: only at a trunk.
        const now: string = q.mode;
        if (now === 'climb' || now === 'treed') expect(dist(q.pos, q.tree!.pos)).toBeLessThan(q.tree!.r + 3);
        was = q.mode;
      }
      const ended: string = q.mode;
      if (ended === 'treed') treed++;
      expect(leftSnowAt, `squirrel ${q.id} reached the timber`).not.toBeNull();
      expect(dashes + (ended === 'treed' ? 1 : 0)).toBeGreaterThan(0);
    }
    expect(treed).toBeGreaterThanOrEqual(5);
  });

  it('shaken off in the timber, it goes back out to its own snowfield', () => {
    const { world, trees, line } = meadow();
    const q = plantSquirrels('SQUIRREL-TEST', 0, line, world).find((s) => s.field)!;
    const home = { ...q.home };
    // Into the timber on its own side, and nobody after it.
    const side = q.pos.x < SIDE / 2 ? -1 : 1;
    q.pos = { x: SIDE / 2 + side * (MEADOW + 70), y: q.pos.y };
    q.mode = 'alert';
    q.left = 0.2;
    q.nerve = 1;
    expect(nearestTree(q.pos, trees)).toBeLessThan(HUNT.cover);
    for (let t = 0; t < 120; t += DT) stepSquirrels([q], null, world, DT, t);
    expect(q.home).toEqual(home);
    expect(dist(q.pos, home)).toBeLessThan(HUNT.forage.range + HUNT.forage.digReach[1] + 30);
  });
});

describe('a spooked squirrel chirps', () => {
  /** Squirrels put down by hand round a spot well inside the stand, all looking for food. */
  function group(spots: readonly Vec[]): { list: Squirrel[]; world: HuntWorld } {
    const { list, world } = plant();
    const picked = list.slice(0, spots.length);
    for (const [i, q] of picked.entries()) {
      q.pos = { ...spots[i] };
      q.home = { ...spots[i] };
      q.goal = null;
      q.left = 5;
      q.kind = 'gray';
    }
    return { list: picked, world };
  }
  const at: Vec = { x: 1200, y: 3000 };

  it('when she comes on it, and the ones on the snow near it dart; the ones out of earshot do not', () => {
    const near = { x: at.x + 120, y: at.y + 60 };
    const far = { x: at.x + HUNT.chirp.hear + 160, y: at.y + 120 };
    const { list, world } = group([at, near, far]);
    const [q, a, b] = list;
    // She is right on the first one, and too far from the other two for either to have noticed her.
    const dog = { x: at.x - SQUIRRELS.gray.bolt + 6, y: at.y };
    expect(dist(dog, a.pos)).toBeGreaterThan(SQUIRRELS.gray.notice);
    const events = stepSquirrels(list, { pos: dog, under: false, nose: false }, world, DT, 0, [dog]);
    const chirp = events.find((e) => e.kind === 'chirp');
    expect(chirp).toMatchObject({ kind: 'chirp', id: q.id, squirrel: 'gray', heard: 1 });
    expect(q.mode).toBe('flee');
    expect(q.chirp).toBeCloseTo(HUNT.chirp.shown, 5);
    // The near one darts, away from her; the far one goes on looking for food.
    expect(a.mode).toBe('flee');
    expect(a.darting).toBe(true);
    expect(a.facing.x).toBeGreaterThan(0);
    expect(b.mode).toBe('forage');
    expect(b.darting).toBe(false);
    // A dart is a short one, and costs it none of its nerve.
    expect(a.left).toBeLessThan(SQUIRRELS.gray.dash * 1.15 * HUNT.chirp.dash + 1e-6);
    const start = { ...a.pos };
    for (let t = DT; t < 3 && a.mode === 'flee'; t += DT) stepSquirrels([a], { pos: dog, under: false, nose: false }, world, DT, t, [dog]);
    expect(dist(a.pos, start)).toBeGreaterThan(30);
    expect(dist(a.pos, start)).toBeLessThan(SQUIRRELS.gray.speed * SQUIRRELS.gray.dash * 1.15 * HUNT.chirp.dash + 8);
    expect(a.mode).toBe('alert');
    expect(a.nerve).toBe(0);
    expect(a.darting).toBe(false);
  });

  it('a little, not all the time: one chirp, then not again until it has had time to draw breath; and a dart is not a chirp', () => {
    const { q, world } = one('brown');
    const dog = { x: q.pos.x - 60, y: q.pos.y };
    const { events } = chase(q, world, dog, 20);
    const chirps = events.filter((e) => e.kind === 'chirp');
    expect(chirps.length).toBeGreaterThanOrEqual(1);
    // However long she is on it, no more of them than its breath allows.
    expect(chirps.length).toBeLessThanOrEqual(Math.ceil(20 / HUNT.chirp.every) + 1);
    // The ones that dart at a chirp say nothing themselves: one chirp, however many hear it.
    const spots = [at, { x: at.x + 90, y: at.y }, { x: at.x + 60, y: at.y + 90 }, { x: at.x + 110, y: at.y - 80 }];
    const g = group(spots);
    const d = { x: at.x - SQUIRRELS.gray.bolt + 6, y: at.y };
    const first = stepSquirrels(g.list, { pos: d, under: false, nose: false }, g.world, DT, 0, [d]);
    expect(first.filter((e) => e.kind === 'chirp').length).toBe(1);
    expect(first.find((e) => e.kind === 'chirp')).toMatchObject({ heard: 3 });
    // And having darted, they are not set off again by the next chirp straight away.
    for (const s of g.list.slice(1)) {
      s.mode = 'forage';
      s.darting = false;
      s.left = 5;
    }
    g.list[0].mode = 'forage';
    g.list[0].chirpAge = Infinity;
    const second = stepSquirrels(g.list, { pos: d, under: false, nose: false }, g.world, DT, DT, [d]);
    expect(second.find((e) => e.kind === 'chirp')).toMatchObject({ heard: 0 });
  });

  it('flushed out of the snow, or scared by a dive beside it, it chirps as it goes', () => {
    const { q, world } = one('gray');
    const dog = { x: q.pos.x + 30, y: q.pos.y };
    const events = stepSquirrels([q], { pos: dog, under: true, nose: false }, world, DT, 0, [dog]);
    expect(events.map((e) => e.kind)).toEqual(expect.arrayContaining(['bolt', 'chirp']));
    expect(q.mode).toBe('to-tree');
  });

  it('one up a tree, or under the snow, does not dart at a chirp', () => {
    const spots = [at, { x: at.x + 80, y: at.y }, { x: at.x + 60, y: at.y + 70 }];
    const { list, world } = group(spots);
    list[1].mode = 'treed';
    list[2].mode = 'tunnel';
    list[2].goal = { x: at.x + 160, y: at.y + 160 };
    list[2].span = list[2].left = 3;
    list[2].t = 1;
    const dog = { x: at.x - SQUIRRELS.gray.bolt + 6, y: at.y };
    const events = stepSquirrels(list, { pos: dog, under: false, nose: false }, world, DT, 0, [dog]);
    expect(events.find((e) => e.kind === 'chirp')).toMatchObject({ heard: 0 });
    expect(list[1].mode).toBe('treed');
    expect(list[2].mode).toBe('tunnel');
  });
});

describe('the last minute', () => {
  const ground = (list: Squirrel[], world: HuntWorld, frenzy: boolean, seconds: number): { travelled: number; events: SquirrelEvent[]; moving: number } => {
    const events: SquirrelEvent[] = [];
    let travelled = 0;
    let moving = 0;
    let steps = 0;
    for (let t = 0; t < seconds; t += DT) {
      const was = list.map((s) => ({ ...s.pos }));
      events.push(...stepSquirrels(list, null, world, DT, t, [], frenzy));
      for (const [i, s] of list.entries()) {
        if (s.mode !== 'tunnel') travelled += dist(s.pos, was[i]);
        if (s.moving) moving++;
      }
      steps++;
    }
    return { travelled, events, moving: moving / (steps * list.length) };
  };

  it('they are all out and on the move: more of them hopping about, over far more ground, and none under the snow', () => {
    const calm = plant();
    const wild = plant();
    const before = ground(calm.list, calm.world, false, 45);
    const after = ground(wild.list, wild.world, true, 45);
    expect(after.travelled).toBeGreaterThan(before.travelled * 3);
    expect(after.moving).toBeGreaterThan(before.moving * 1.25);
    expect(after.moving).toBeGreaterThan(0.55);
    // Nothing goes under the snow to dig once it has started, and nothing trees itself.
    expect(before.events.some((e) => e.kind === 'dive')).toBe(true);
    expect(after.events.filter((e) => e.kind === 'dive').length).toBe(0);
    expect(after.events.some((e) => e.kind === 'treed')).toBe(false);
    for (const s of wild.list) {
      expect(['forage', 'alert', 'flee']).toContain(s.mode);
      expect(dist(s.pos, s.home)).toBeLessThan(HUNT.forage.range * HUNT.frenzy.range + SQUIRRELS[s.kind].speed * SQUIRRELS[s.kind].dash * 1.15 * HUNT.chirp.dash * 3 + 40);
    }
  });

  it('they chatter at each other and set each other darting, with no dog near', () => {
    const calm = plant();
    const wild = plant();
    const before = ground(calm.list, calm.world, false, 30);
    const after = ground(wild.list, wild.world, true, 30);
    expect(before.events.some((e) => e.kind === 'chirp')).toBe(false);
    const chirps = after.events.filter((e) => e.kind === 'chirp');
    expect(chirps.length).toBeGreaterThan(wild.list.length * 0.5);
    // Not a din: no squirrel more often than its breath allows.
    expect(chirps.length).toBeLessThanOrEqual(wild.list.length * (30 / HUNT.chirp.every + 1));
  });

  it('one that is moving is picked out from further off than one sat still', () => {
    const { q } = one('white');
    q.moving = false;
    expect(sightOf(q)).toBe(SQUIRRELS.white.sight);
    q.moving = true;
    expect(sightOf(q)).toBeCloseTo(SQUIRRELS.white.sight * HUNT.movingSight, 6);
    const eyes = { x: q.pos.x + SQUIRRELS.white.sight * 1.15, y: q.pos.y };
    watchSquirrels([q], eyes, null, DT);
    expect(known(q)).toBe(true);
    expect(squirrelInSight([q], eyes, eyes, HUNT.leash)).toBe(q);
    const still = one('white').q;
    still.moving = false;
    watchSquirrels([still], { x: still.pos.x + SQUIRRELS.white.sight * 1.15, y: still.pos.y }, null, DT);
    expect(known(still)).toBe(false);
  });
});

describe('time', () => {
  it('called off, one already going up a trunk counts and one still running is let go', () => {
    const { list } = plant();
    const [up, running, bolting, feeding] = list;
    up.mode = 'climb';
    up.climbed = 0.3;
    running.mode = 'flee';
    bolting.mode = 'to-tree';
    expect(callOff(list, 300)).toBe(1);
    expect(up.mode).toBe('treed');
    expect(up.climbed).toBe(1);
    expect(up.treedAt).toBe(300);
    expect(running.mode).toBe('alert');
    expect(bolting.mode).toBe('alert');
    expect(bolting.tree).toBeNull();
    expect(feeding.mode).toBe('forage');
    expect(treedCount(list).all).toBe(1);
  });

  it('the verdict: twenty up a tree is Moxie’s job, five flags the Lead’s, and the run is done with both', () => {
    const { list } = plant();
    const tree = (n: number): void => {
      for (const s of list.slice(0, n)) s.mode = 'treed';
    };
    tree(19);
    expect(huntResult(0, list, 5, 280)).toMatchObject({ lap: 0, treed: 19, flags: 5, seconds: 280, moxieDone: false, leadDone: true, done: false });
    tree(20);
    expect(huntResult(0, list, 4, 280)).toMatchObject({ treed: 20, moxieDone: true, leadDone: false, done: false });
    const done = huntResult(1, list, 6, 999);
    expect(done).toMatchObject({ lap: 1, treed: 20, flags: 6, seconds: HUNT.seconds, moxieDone: true, leadDone: true, done: true });
    expect(done.white + done.gray + done.brown).toBe(20);
  });
});
