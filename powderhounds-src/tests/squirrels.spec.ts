// MOXIE'S DAY OFF: the squirrels' own rules, on a made-up stand of timber so nothing here depends on a mountain.
import { describe, expect, it } from 'vitest';
import type { Vec } from '../src/sim/geometry';
import { dist, normalize, sub } from '../src/sim/geometry';
import {
  HUNT, SQUIRRELS, SQUIRREL_KINDS, callOff, huntClock, huntResult, inTheOpen, known, plantSquirrels, scentOf, scentWords, squirrelForLead, squirrelInSight,
  stepSquirrels, treedCount, watchSquirrels,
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

  it('the run asks for twenty treed in five minutes, and five rocks flagged', () => {
    expect(HUNT.goal).toBe(20);
    expect(HUNT.seconds).toBe(300);
    expect(HUNT.flags).toBe(5);
    expect(HUNT.population).toBeGreaterThanOrEqual(HUNT.goal * 2);
    expect(huntClock(300)).toBe('5:00');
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
