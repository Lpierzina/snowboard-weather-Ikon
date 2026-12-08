// Getting stuck and getting out, bouncing and pivoting: the parts of the sled that are about a crawl. As in
// snowmobile.spec.ts the world is a few lines the test can read, every drive is a fixed list of inputs at a fixed
// frame length, and the last tests put the sled on the real mountain's snow.

import { describe, expect, test } from 'vitest';
import type { Vec } from '../src/sim/geometry';
import { baseSurface } from '../src/sim/snow';
import type { SnowConditions } from '../src/sim/snow';
import type { SnowmobileEvent, SnowmobileInput, SnowmobileMode, SnowmobileSnow, SnowmobileState, SnowmobileWorld } from '../src/sim/snowmobile';
import {
  SNOWMOBILE, SNOWMOBILE_MODE, canPivotSnowmobile, canRockSnowmobile, haltSnowmobile, isSnowmobileDeepStuck, newSnowmobile,
  recoverSnowmobile, seatSnowmobile, shovelSnowmobile, snowmobileRecovery, snowmobileSnow, stepSnowmobile, towSnowmobile,
} from '../src/sim/snowmobile';
import { sledAccess, sledGroundHeight, sledSolid } from '../src/sim/snowmobile-ground';

const DT = 1 / 30;
const MODES: readonly SnowmobileMode[] = ['arcade', 'sim-lite'];
const EAST = 0;

const pedals = (throttle = 0, brake = 0, steer = 0, extra: Partial<SnowmobileInput> = {}): SnowmobileInput => ({ throttle, brake, steer, ...extra });
const GO = pedals(1);
const IDLE = pedals();
const BRAKE = pedals(0, 1);
const BOUNCE = pedals(0, 0, 0, { bounce: true });

/** A tilted plane: `east` and `south` are the rise for each unit travelled east and down the map. */
function plane(snow: SnowmobileSnow = 'packed', east = 0, south = 0): SnowmobileWorld {
  return { heightAt: (x, y) => east * x + south * y, snowAt: () => snow };
}

function sled(world: SnowmobileWorld, mode: SnowmobileMode = 'arcade', heading = EAST, at: Vec = { x: 0, y: 0 }): SnowmobileState {
  const s = newSnowmobile(at, heading, mode);
  seatSnowmobile(s, world);
  return s;
}

/** Hold an input for a time, collecting what happened. `each` sees the sled after every frame. */
function drive(s: SnowmobileState, input: SnowmobileInput, seconds: number, world: SnowmobileWorld, each?: (s: SnowmobileState, events: SnowmobileEvent[]) => void, dt = DT): SnowmobileEvent[] {
  const events: SnowmobileEvent[] = [];
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i++) {
    const step = stepSnowmobile(s, input, world, dt);
    events.push(...step.events);
    each?.(s, step.events);
  }
  return events;
}

const of = <K extends SnowmobileEvent['kind']>(events: SnowmobileEvent[], kind: K): Extract<SnowmobileEvent, { kind: K }>[] =>
  events.filter((e): e is Extract<SnowmobileEvent, { kind: K }> => e.kind === kind);

/** Deep snow up an ordinary pitch: the climb snowmobile.spec.ts bogs its sleds on. Under both modes' `buryGrade`. */
const climb = plane('deep', 0.42);
/** Deep snow up a pitch past both modes' `buryGrade`. */
const steep = plane('deep', 0.62);

/** Hold the throttle open until the sled is stuck, and say what happened on the way. */
function stall(s: SnowmobileState, world: SnowmobileWorld, input: SnowmobileInput = GO, seconds = 8): SnowmobileEvent[] {
  const events: SnowmobileEvent[] = [];
  for (let t = 0; t < seconds && s.status !== 'bogged'; t += DT) events.push(...stepSnowmobile(s, input, world, DT).events);
  expect(s.status).toBe('bogged');
  return events;
}

/** Brake, throttle, brake... each held `beat` seconds, until free or out of time. The last shove is whichever frees it. */
function rockOut(s: SnowmobileState, world: SnowmobileWorld, beat = 0.4, seconds = 12): SnowmobileEvent[] {
  const events: SnowmobileEvent[] = [];
  for (let i = 0; i * DT < seconds && s.status === 'bogged'; i++) {
    events.push(...stepSnowmobile(s, Math.floor((i * DT) / beat) % 2 === 0 ? BRAKE : GO, world, DT).events);
  }
  return events;
}

/** Press and let go of the bounce, `gap` seconds apart, with `held` on the pedals, until free or out of time. */
function bounceOut(s: SnowmobileState, world: SnowmobileWorld, held: SnowmobileInput = IDLE, gap = 0.5, seconds = 12): SnowmobileEvent[] {
  const events: SnowmobileEvent[] = [];
  for (let i = 0; i * DT < seconds && s.status === 'bogged'; i++) {
    const press = (i * DT) % gap < DT;
    events.push(...stepSnowmobile(s, { ...held, bounce: press }, world, DT).events);
  }
  return events;
}

/** A sled buried on the steep pitch by the real step: full throttle from a standstill. */
function buried(mode: SnowmobileMode): SnowmobileState {
  const s = sled(steep, mode);
  stall(s, steep);
  expect(isSnowmobileDeepStuck(s)).toBe(true);
  return s;
}

/** A sled in a first, ordinary bog on the climb. */
function bogged(mode: SnowmobileMode): SnowmobileState {
  const s = sled(climb, mode);
  stall(s, climb);
  expect(isSnowmobileDeepStuck(s)).toBe(false);
  return s;
}

/** Everything about the sled but the one latch that only remembers the button. */
const but = (s: SnowmobileState, ...keys: (keyof SnowmobileState)[]): Partial<SnowmobileState> => {
  const copy: Partial<SnowmobileState> = { ...s };
  for (const key of keys) delete copy[key];
  return copy;
};

describe('traction that says where it stands', () => {
  test('the readout is the share of packed flat grip the track has: less in softer snow, on a slope, and dug in', () => {
    const read = (world: SnowmobileWorld): number => {
      const s = sled(world);
      drive(s, pedals(0.2), 0.5, world);
      return s.traction;
    };
    expect(read(plane('packed'))).toBe(1);
    expect(read(plane('soft'))).toBeCloseTo(0.78);
    expect(read(plane('deep'))).toBeCloseTo(0.5);
    expect(read(plane('packed', 0.5))).toBeCloseTo(1 / Math.sqrt(1.25));
    // Digging in takes it away, and it never comes back up on the way down.
    const s = sled(climb);
    let last = 1;
    drive(s, GO, 1.5, climb, () => {
      expect(s.traction).toBeLessThanOrEqual(last + 1e-12);
      last = s.traction;
    });
    expect(s.bog).toBeGreaterThan(0.5);
    expect(s.traction).toBeLessThan(0.5 * (1 - SNOWMOBILE.bogGrip * 0.5));
    // Stuck, or off the snow, there is none.
    stall(s, climb);
    expect(s.traction).toBe(0);
    const ramp: SnowmobileWorld = { heightAt: (x) => (x < 300 ? 0 : x < 360 ? (x - 300) * 0.6 : 36 - (x - 360) * 2), snowAt: () => 'packed' };
    const jumper = sled(ramp);
    let flew = false;
    drive(jumper, GO, 4, ramp, () => {
      if (jumper.status !== 'airborne') return;
      flew = true;
      expect(jumper.traction).toBe(0);
    });
    expect(flew).toBe(true);
  });

  test.each(MODES)('%s: a track half way to stuck says so once, in time to do something about it', (mode) => {
    const s = sled(climb, mode);
    let warnedAt = -1;
    let stuckAt = -1;
    let t = 0;
    const events = drive(s, GO, 5, climb, (_, now) => {
      t += DT;
      if (warnedAt < 0 && of(now, 'traction').some((e) => e.what === 'dig')) {
        warnedAt = t;
        expect(s.status).toBe('riding');
        expect(s.bog).toBeGreaterThanOrEqual(SNOWMOBILE.digCue);
        expect(s.bog).toBeLessThan(SNOWMOBILE.digCue + 0.05);
        expect(snowmobileRecovery(s).risk).toBe('bog');
      }
      if (stuckAt < 0 && of(now, 'bog').length > 0) stuckAt = t;
    });
    const digs = of(events, 'traction').filter((e) => e.what === 'dig');
    expect(digs).toHaveLength(1);
    expect(digs[0]).toMatchObject({ deep: false, strength: expect.closeTo(SNOWMOBILE.digCue, 1) });
    // The warning comes about half way between pinning the throttle and being stuck.
    expect(stuckAt - warnedAt).toBeGreaterThan(0.45 / SNOWMOBILE_MODE[mode].bogRate);
    expect(snowmobileRecovery(s)).toMatchObject({ stuck: 'bogged', risk: 'none' });
  });

  test.each(MODES)('%s: backing off at the warning saves it, and the track comes up sooner for a shut throttle', (mode) => {
    const s = sled(climb, mode);
    for (let i = 0; i < 300 && !s.sinking; i++) stepSnowmobile(s, GO, climb, DT);
    expect(s.sinking).toBe(true);
    const from = s.bog;
    // Let go: on top again in well under the time it took to get there.
    let clear = 0;
    const events = drive(s, IDLE, 3, climb, () => {
      if (s.bog > 0) clear += DT;
    });
    expect(of(events, 'bog')).toEqual([]);
    expect(s.bog).toBe(0);
    expect(s.sinking).toBe(false);
    expect(clear).toBeLessThan((0.8 * from) / SNOWMOBILE.bogEase);
    expect(clear).toBeGreaterThan(from / (SNOWMOBILE.bogEase + SNOWMOBILE.bogLift) - 3 * DT);
    // Easing along on too little throttle to dig lets it up as well, at the old pace.
    const eased = sled(climb, mode);
    for (let i = 0; i < 300 && !eased.sinking; i++) stepSnowmobile(eased, GO, climb, DT);
    let easedFor = 0;
    drive(eased, pedals(SNOWMOBILE.bogFrom), 6, climb, () => {
      if (eased.bog > 0) easedFor += DT;
    });
    expect(eased.bog).toBe(0);
    expect(easedFor).toBeGreaterThan(clear);
    // And once it is back up, it can be warned again.
    const again = drive(s, GO, 1.5, climb);
    expect(of(again, 'traction').filter((e) => e.what === 'dig')).toHaveLength(1);
  });

  test.each(MODES)('%s: stuck takes snow to sink in, a working throttle, a crawl and nothing holding the sled up: lacking any one, never', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    const never = (world: SnowmobileWorld, input: SnowmobileInput, seconds = 15, prepare?: (s: SnowmobileState) => void): SnowmobileState => {
      const s = sled(world, mode);
      prepare?.(s);
      expect(of(drive(s, input, seconds, world), 'bog')).toEqual([]);
      expect(s.status).toBe('riding');
      return s;
    };
    // The same climb, the same open throttle: this one sticks.
    stall(sled(climb, mode), climb);
    // Packed snow, however steep.
    expect(never(plane('packed', 0.9), GO).bog).toBe(0);
    // A throttle that is not working.
    expect(never(climb, pedals(SNOWMOBILE.bogFrom)).bog).toBe(0);
    // Speed: flat out across the flat.
    expect(never(plane('deep'), GO).forward).toBeGreaterThan(T.bogSpeed);
    // A line it is held at.
    never({ ...plane('deep'), blocked: (_, to) => (to.x >= 30 ? 'closed' : null) }, GO);
    // The moment after a recovery.
    const fresh = never(climb, GO, T.firm - 0.1, (s) => {
      stall(s, climb);
      recoverSnowmobile(s);
    });
    expect(fresh.bog).toBe(0);
    // A pivot: it has the drive.
    expect(never(climb, pedals(1, 0, 0.4, { pivot: true })).bog).toBe(0);
  });
});

describe('bogged and buried', () => {
  test('the first time it digs in on an ordinary climb is the bog it always was, with a trench started', () => {
    for (const mode of MODES) {
      const T = SNOWMOBILE_MODE[mode];
      const s = sled(climb, mode);
      const events = stall(s, climb);
      expect(of(events, 'bog')).toEqual([expect.objectContaining({ deep: false })]);
      expect(s.buried).toBe(false);
      expect(s.trench).toBeCloseTo(T.trenchGain);
      expect(isSnowmobileDeepStuck(s)).toBe(false);
      expect(snowmobileRecovery(s)).toMatchObject({ stuck: 'bogged', canPush: true, needsDig: false, canRock: true, trench: expect.closeTo(T.trenchGain) });
    }
  });

  test('digging in again and again without getting back up to speed buries it: the third time in arcade, the second in simulation lite', () => {
    const counts = MODES.map((mode) => {
      const s = sled(climb, mode);
      const deep: boolean[] = [];
      for (let n = 0; n < 6 && !isSnowmobileDeepStuck(s); n++) {
        const events = stall(s, climb);
        const bog = of(events, 'bog');
        expect(bog).toHaveLength(1);
        deep.push(bog[0].deep);
        // The warning on the way down already said which it would be.
        const warned = of(events, 'traction').filter((e) => e.what === 'dig');
        expect(warned.map((e) => e.deep)).toEqual([bog[0].deep]);
        if (!bog[0].deep) {
          // Out the front, and straight back at the hill.
          const out = rockOut(s, climb);
          expect(of(out, 'recovered')).toEqual([expect.objectContaining({ from: 'bogged', by: 'rock' })]);
          if (s.reverse) drive(s, GO, 0.4, climb);
          expect(s.speed).toBeLessThan(SNOWMOBILE.trenchSpeed);
        }
      }
      expect(s.trench).toBe(1);
      expect(deep.slice(0, -1).every((d) => !d)).toBe(true);
      expect(deep[deep.length - 1]).toBe(true);
      return deep.length;
    });
    expect(counts).toEqual([3, 2]);
  });

  test.each(MODES)('%s: backing out and getting up to speed fills the hole in, and the count starts again', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    const s = sled(climb, mode);
    stall(s, climb);
    recoverSnowmobile(s);
    expect(s.trench).toBeCloseTo(T.trenchGain);
    // Another go at the hill does not fill it in: the sled never gets going.
    drive(s, GO, T.firm - 0.2, climb, () => expect(s.speed).toBeLessThan(SNOWMOBILE.trenchSpeed));
    expect(s.status).toBe('riding');
    expect(s.trench).toBeCloseTo(T.trenchGain);
    // Back down the hill at a run does.
    let fast = 0;
    drive(s, BRAKE, 4, climb, () => {
      if (s.speed >= SNOWMOBILE.trenchSpeed) fast += DT;
    });
    expect(fast).toBeGreaterThan(T.trenchGain / SNOWMOBILE.trenchEase);
    expect(s.trench).toBe(0);
    drive(s, GO, 3, climb);
    if (s.status !== 'bogged') stall(s, climb);
    expect(s.buried).toBe(false);
    expect(s.trench).toBeCloseTo(T.trenchGain);
  });

  test('a climb past the bury grade buries it the first time, and arcade forgives a steeper one than simulation lite', () => {
    expect(SNOWMOBILE_MODE.arcade.buryGrade).toBeGreaterThan(SNOWMOBILE_MODE['sim-lite'].buryGrade);
    for (const mode of MODES) {
      const T = SNOWMOBILE_MODE[mode];
      const s = sled(steep, mode);
      const events = stall(s, steep);
      expect(of(events, 'traction').filter((e) => e.what === 'dig')).toEqual([expect.objectContaining({ deep: true })]);
      expect(of(events, 'bog')).toEqual([expect.objectContaining({ deep: true })]);
      expect(s.buried).toBe(true);
      expect(s.trench).toBe(1);
      expect(Math.hypot(s.x, s.y)).toBeLessThan(2);
      // Just under the grade it is an ordinary bog.
      const under = plane('deep', T.buryGrade - 0.03);
      const light = sled(under, mode);
      expect(of(stall(light, under), 'bog')).toEqual([expect.objectContaining({ deep: false })]);
      const over = plane('deep', T.buryGrade + 0.03);
      const heavy = sled(over, mode);
      expect(of(stall(heavy, over), 'bog')).toEqual([expect.objectContaining({ deep: true })]);
    }
    // Between the two grades, the same hill is a bog for one and a burial for the other.
    const between = plane('deep', 0.51);
    const [arcade, sim] = MODES.map((mode) => {
      const s = sled(between, mode);
      stall(s, between);
      return s;
    });
    expect(arcade.buried).toBe(false);
    expect(sim.buried).toBe(true);
  });

  test.each(MODES)('%s: backing up a steep deep hill counts the same as driving up it', (mode) => {
    // Pointed down the hill, in reverse: the track is climbing.
    const world = plane('deep', -0.62);
    const s = sled(world, mode);
    const events = stall(s, world, BRAKE);
    expect(s.reverse).toBe(true);
    expect(of(events, 'bog')).toEqual([expect.objectContaining({ deep: true })]);
    // Pointed down an ordinary one and driving down it is no climb at all.
    const down = plane('deep', -0.42);
    const easy = sled(down, mode);
    expect(of(drive(easy, GO, 4, down), 'bog')).toEqual([]);
  });

  test.each(MODES)('%s: a buried sled is not got out from the seat: not by rocking, holding, bouncing or steering', (mode) => {
    const s = buried(mode);
    const where = { x: s.x, y: s.y, z: s.z, heading: s.heading };
    const still = (): void => expect({ x: s.x, y: s.y, z: s.z, heading: s.heading }).toEqual(where);
    const rocked = rockOut(s, steep, 0.4, 20);
    expect(of(rocked, 'rock')).toEqual([]);
    expect(of(rocked, 'recovered')).toEqual([]);
    expect(s.rock).toBe(0);
    still();
    const held = drive(s, GO, 2 / SNOWMOBILE_MODE[mode].rockHold, steep, still);
    expect(held).toEqual([]);
    // The track still spins and the engine still works: it is trying.
    expect(s.spin).toBeGreaterThan(0.5);
    expect(s.engine).toBeGreaterThan(0.8);
    const bounced = bounceOut(s, steep, GO, 0.5, 10);
    const tries = of(bounced, 'bounce');
    expect(tries.length).toBeGreaterThan(10);
    expect(tries.every((e) => e.what === 'buried' && e.strength === 0)).toBe(true);
    expect(bounced.filter((e) => e.kind !== 'bounce')).toEqual([]);
    drive(s, pedals(0, 0, 1, { pivot: true }), 5, steep, still);
    expect(s.pivot).toBe(0);
    expect(isSnowmobileDeepStuck(s)).toBe(true);
    expect(canRockSnowmobile(s)).toBe(false);
    expect(canPivotSnowmobile(s)).toBe(false);
    drive(s, IDLE, 1, steep);
    expect(snowmobileRecovery(s)).toEqual({
      stuck: 'buried', risk: 'none', rock: 0, trench: 1, canRock: false, bounceReady: true, canPivot: false, canPush: false, needsDig: true,
    });
  });

  test.each(MODES)('%s: halting does not dig a buried sled out, and setting it down somewhere else does', (mode) => {
    const s = buried(mode);
    const where = { x: s.x, y: s.y, heading: s.heading };
    drive(s, GO, 1, steep);
    haltSnowmobile(s);
    expect({ x: s.x, y: s.y, heading: s.heading }).toEqual(where);
    expect(isSnowmobileDeepStuck(s)).toBe(true);
    expect(s).toMatchObject({ status: 'bogged', bog: 1, trench: 1, speed: 0, throttle: 0, spin: 0, rock: 0 });
    drive(s, GO, 3, steep);
    expect(isSnowmobileDeepStuck(s)).toBe(true);
    // A light bog is still parked out of, as it always was.
    const light = bogged(mode);
    haltSnowmobile(light);
    expect(light).toMatchObject({ status: 'riding', bog: 0, buried: false });
    seatSnowmobile(s, steep, { x: 500, y: 40 });
    expect(s).toMatchObject({ status: 'riding', bog: 0, trench: 0, buried: false, x: 500, y: 40 });
  });
});

describe('shovel, tow and push', () => {
  test.each(MODES)('%s: shovelling frees a bog of either depth where it sits, fills the hole in and leaves the track on firm snow', (mode) => {
    for (const make of [bogged, buried]) {
      const s = make(mode);
      const world = make === buried ? steep : climb;
      const where = { x: s.x, y: s.y, heading: s.heading };
      const event = shovelSnowmobile(s);
      expect(event).toEqual({ kind: 'recovered', from: 'bogged', by: 'shovel', at: { x: where.x, y: where.y }, strength: 1 });
      expect({ x: s.x, y: s.y, heading: s.heading }).toEqual(where);
      expect(s).toMatchObject({ status: 'riding', bog: 0, trench: 0, buried: false, speed: 0, reverse: false, rock: 0, firm: SNOWMOBILE.shovelFirm });
      expect(isSnowmobileDeepStuck(s)).toBe(false);
      expect(snowmobileRecovery(s)).toMatchObject({ stuck: 'none', needsDig: false, canPush: false });
      expect(shovelSnowmobile(s)).toBeNull();
      // The margin: flat out at the same hill, the track does not dig at all until it runs out.
      const margin = drive(s, GO, SNOWMOBILE.shovelFirm - 0.2, world, () => expect(s.bog).toBe(0));
      expect(of(margin, 'bog')).toEqual([]);
      expect(of(margin, 'traction').filter((e) => e.what === 'dig')).toEqual([]);
      // After it, the hill is the hill it was.
      const after = stall(s, world);
      expect(of(after, 'bog')).toEqual([expect.objectContaining({ deep: make === buried })]);
    }
    expect(SNOWMOBILE.shovelFirm).toBeGreaterThan(2 * SNOWMOBILE_MODE[mode].firm);
  });

  test('a shovel is for a bogged sled only', () => {
    const riding = sled(climb);
    drive(riding, GO, 0.5, climb);
    const before = { ...riding };
    expect(shovelSnowmobile(riding)).toBeNull();
    expect(riding).toEqual(before);
    const wall: SnowmobileWorld = { ...plane(), solid: (from, to) => (to.x >= 200 && to.x > from.x ? { normal: { x: -1, y: 0 }, kind: 'wall' } : null) };
    const crashed = sled(wall, 'sim-lite');
    drive(crashed, GO, 3, wall, () => {
      if (crashed.status === 'crashed' && crashed.down > 1) expect(shovelSnowmobile(crashed)).toBeNull();
    });
    expect(crashed.crashes).toBe(1);
  });

  test.each(MODES)('%s: a tow pulls it out of anything, points it the way it was pulled and leaves the longest margin', (mode) => {
    const s = buried(mode);
    const where = { x: s.x, y: s.y };
    const event = towSnowmobile(s, Math.PI);
    expect(event).toEqual({ kind: 'recovered', from: 'bogged', by: 'tow', at: where, strength: 1 });
    expect(s).toMatchObject({ status: 'riding', x: where.x, y: where.y, heading: Math.PI, bog: 0, trench: 0, buried: false, speed: 0, firm: SNOWMOBILE.towFirm });
    expect(SNOWMOBILE.towFirm).toBeGreaterThan(SNOWMOBILE.shovelFirm);
    expect(towSnowmobile(s)).toBeNull();
    // It drives away down the hill it was pulled back onto.
    drive(s, GO, 2, steep);
    expect(s.x).toBeLessThan(where.x - 60);
    expect(s.status).toBe('riding');
    // With no heading given it keeps its own, and a heading that is not a number is no heading.
    const kept = bogged(mode);
    const heading = kept.heading;
    expect(towSnowmobile(kept)).toMatchObject({ by: 'tow', from: 'bogged' });
    expect(kept.heading).toBe(heading);
    const odd = bogged(mode);
    towSnowmobile(odd, Number.NaN);
    expect(odd.heading).toBe(heading);
  });

  test('a tow also rights a rolled sled and gets a crashed one going', () => {
    const sidehill = plane('packed', 0, -1.15);
    const rolled = sled(sidehill, 'sim-lite');
    for (let i = 0; i < 200 && rolled.status !== 'tipped'; i++) stepSnowmobile(rolled, pedals(0.3), sidehill, DT);
    expect(rolled.status).toBe('tipped');
    expect(towSnowmobile(rolled)).toMatchObject({ kind: 'recovered', from: 'tipped', by: 'tow' });
    expect(rolled).toMatchObject({ status: 'riding', tipped: 0, tilt: 0, down: 0 });
    const wall: SnowmobileWorld = { ...plane(), solid: (from, to) => (to.x >= 200 && to.x > from.x ? { normal: { x: -1, y: 0 }, kind: 'wall' } : null) };
    const crashed = sled(wall, 'sim-lite');
    for (let i = 0; i < 200 && crashed.status !== 'crashed'; i++) stepSnowmobile(crashed, GO, wall, DT);
    expect(towSnowmobile(crashed, Math.PI)).toMatchObject({ from: 'crashed', by: 'tow' });
    expect(crashed.status).toBe('riding');
    drive(crashed, GO, 1, wall);
    expect(crashed.x).toBeLessThan(195);
  });

  test.each(MODES)('%s: a push is still a push: it frees the sled at once, says so, and leaves the hole', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    const s = bogged(mode);
    expect(recoverSnowmobile(s)).toMatchObject({ kind: 'recovered', from: 'bogged', by: 'hand' });
    expect(s.trench).toBeCloseTo(T.trenchGain);
    expect(s.firm).toBe(T.firm);
    // It asks no questions of a buried one either, but the hole is still full: the next bog there is buried too,
    // on a hill that would not have buried it.
    const deep = buried(mode);
    expect(recoverSnowmobile(deep)).toMatchObject({ by: 'hand' });
    expect(deep).toMatchObject({ status: 'riding', buried: false, trench: 1 });
    seatSnowmobileKeepingTrench(deep, climb);
    expect(of(stall(deep, climb), 'bog')).toEqual([expect.objectContaining({ deep: true })]);
  });

  test('what freed it is in the event', () => {
    const rocked = bogged('arcade');
    expect(of(rockOut(rocked, climb), 'recovered').map((e) => e.by)).toEqual(['rock']);
    const bounced = bogged('arcade');
    expect(of(bounceOut(bounced, climb), 'recovered').map((e) => e.by)).toEqual(['rock']);
    const wall: SnowmobileWorld = { ...plane(), solid: (from, to) => (to.x >= 200 && to.x > from.x ? { normal: { x: -1, y: 0 }, kind: 'wall' } : null) };
    const crashed = sled(wall, 'sim-lite');
    expect(of(drive(crashed, GO, 6, wall), 'recovered').map((e) => [e.from, e.by])).toContainEqual(['crashed', 'wait']);
  });
});

/** Put the sled on another world's snow where it is, as a step would, without filling its trench in. */
function seatSnowmobileKeepingTrench(s: SnowmobileState, world: SnowmobileWorld): void {
  const trench = s.trench;
  seatSnowmobile(s, world);
  s.trench = trench;
}

describe('bouncing', () => {
  test.each(MODES)('%s: on a sled that is riding normally a bounce is nothing, tapped or held, and never lifts it off the snow', (mode) => {
    // Rollers, so there is a crest to be thrown off if a bounce could do it, on snow a moving track stays on top of.
    const world: SnowmobileWorld = {
      heightAt: (x, y) => 14 * Math.sin(x / 60) + 9 * Math.cos(y / 45) + 0.05 * x,
      snowAt: (x) => (Math.abs(Math.floor(x / 180)) % 2 === 0 ? 'packed' : 'soft'),
    };
    const script = (i: number): SnowmobileInput => pedals(i % 240 < 200 ? 0.85 : 0, i % 240 >= 200 ? 0.6 : 0, Math.sin(i / 50) * 0.5);
    for (const press of [(i: number) => i % 2 === 0, (i: number) => i % 7 < 3, () => true]) {
      const plain = sled(world, mode);
      const tapped = sled(world, mode);
      const events: SnowmobileEvent[] = [];
      const expected: SnowmobileEvent[] = [];
      for (let i = 0; i < 1500; i++) {
        expected.push(...stepSnowmobile(plain, script(i), world, DT).events);
        events.push(...stepSnowmobile(tapped, { ...script(i), bounce: press(i) }, world, DT).events);
        // Not a thing about the sled is different for all that bouncing, in the air or out of it.
        expect(but(tapped, 'bounceHeld')).toEqual(but(plain, 'bounceHeld'));
      }
      expect(events).toEqual(expected);
      expect(of(events, 'bounce')).toEqual([]);
      expect(tapped.bounces).toBe(0);
      expect(tapped.jumps).toBe(plain.jumps);
      expect(tapped.odometer).toBeGreaterThan(2000);
    }
  });

  test.each(MODES)('%s: at a standstill and at speed on the flat it never leaves the snow or says it can', (mode) => {
    const world = plane('packed');
    const s = sled(world, mode);
    for (const input of [IDLE, GO, GO, GO, BRAKE]) {
      for (let i = 0; i < 60; i++) {
        const { events } = stepSnowmobile(s, { ...input, bounce: i % 2 === 0 }, world, DT);
        expect(s.status).toBe('riding');
        expect(s.clearance).toBe(0);
        expect(s.z).toBe(s.ground);
        expect(s.vz).toBe(0);
        expect(canRockSnowmobile(s)).toBe(false);
        expect(events.filter((e) => e.kind === 'bounce' || e.kind === 'launch' || e.kind === 'landing')).toEqual([]);
      }
    }
    expect(s.bounces).toBe(0);
    expect(s.jumps).toBe(0);
    expect(s.bounce).toBe(0);
    expect(s.bounceWait).toBe(0);
  });

  test('bouncing rocks a bogged sled free on its own: three in arcade, five in simulation lite, out in the gear it is in', () => {
    const counts = MODES.map((mode) => {
      const s = bogged(mode);
      const events = bounceOut(s, climb);
      const bounces = of(events, 'bounce');
      expect(bounces.every((e) => e.what === 'rock')).toBe(true);
      for (let i = 1; i < bounces.length; i++) expect(bounces[i].strength).toBeGreaterThan(bounces[i - 1].strength);
      expect(of(events, 'rock')).toEqual([]);
      expect(events[events.length - 1]).toMatchObject({ kind: 'recovered', from: 'bogged', by: 'rock' });
      expect(s.status).toBe('riding');
      expect(s.reverse).toBe(false);
      expect(s.forward).toBeGreaterThan(SNOWMOBILE_MODE[mode].rockKick * 0.8);
      expect(s.bounces).toBe(bounces.length);
      expect(s.clearance).toBe(0);
      return bounces.length;
    });
    expect(counts).toEqual([3, 5]);
  });

  test.each(MODES)('%s: with a pedal down it comes out that way, and sooner than the pedal alone', (mode) => {
    const back = bogged(mode);
    let backFor = 0;
    for (let i = 0; back.status === 'bogged' && i < 900; i++, backFor += DT) stepSnowmobile(back, { ...BRAKE, bounce: (i * DT) % 0.5 < DT }, climb, DT);
    expect(back.status).toBe('riding');
    expect(back.reverse).toBe(true);
    expect(back.forward).toBeLessThan(0);
    const held = bogged(mode);
    let heldFor = 0;
    for (; held.status === 'bogged' && heldFor < 30; heldFor += DT) stepSnowmobile(held, GO, climb, DT);
    const both = bogged(mode);
    let bothFor = 0;
    for (let i = 0; both.status === 'bogged' && i < 900; i++, bothFor += DT) stepSnowmobile(both, { ...GO, bounce: (i * DT) % 0.5 < DT }, climb, DT);
    expect(both.forward).toBeGreaterThan(0);
    expect(bothFor).toBeLessThan(heldFor / 3);
  });

  test.each(MODES)('%s: one bounce a press, and mashing it faster than the wait does not count for more', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    // Held down for good: one.
    const held = bogged(mode);
    const once = drive(held, BOUNCE, 3, climb);
    expect(of(once, 'bounce')).toHaveLength(1);
    expect(held.rock).toBeCloseTo(T.rockGain - (3 - DT) * SNOWMOBILE.rockEase, 1);
    // Tapped every other frame at sixty frames a second.
    const mashed = bogged(mode);
    const events: SnowmobileEvent[] = [];
    let frames = 0;
    for (; frames < 60 && mashed.status === 'bogged'; frames++) events.push(...stepSnowmobile(mashed, { ...IDLE, bounce: frames % 2 === 0 }, climb, 1 / 60).events);
    expect(of(events, 'bounce').length).toBeLessThanOrEqual(Math.ceil(frames / 60 / SNOWMOBILE.bounceRock) + 1);
    expect(of(events, 'bounce').length).toBeGreaterThanOrEqual(2);
    // The wait is there to be read, and counts down.
    const s = bogged(mode);
    expect(canRockSnowmobile(s)).toBe(true);
    expect(snowmobileRecovery(s).bounceReady).toBe(true);
    stepSnowmobile(s, BOUNCE, climb, DT);
    expect(s.bounceWait).toBeCloseTo(SNOWMOBILE.bounceRock - DT + SNOWMOBILE.step, 2);
    expect(canRockSnowmobile(s)).toBe(false);
    expect(snowmobileRecovery(s)).toMatchObject({ bounceReady: false, canRock: false });
    // A press made during it is not saved up.
    stepSnowmobile(s, IDLE, climb, DT);
    stepSnowmobile(s, BOUNCE, climb, DT);
    drive(s, IDLE, SNOWMOBILE.bounceRock, climb);
    expect(s.bounces).toBe(1);
    expect(s.bounceWait).toBe(0);
    expect(canRockSnowmobile(s)).toBe(true);
  });

  test.each(MODES)('%s: a bounce shows: a pulse that fades and a kick through the suspension, and that is all', (mode) => {
    const s = bogged(mode);
    drive(s, IDLE, 1, climb);
    const rest = s.suspension;
    const where = { x: s.x, y: s.y, z: s.z };
    stepSnowmobile(s, BOUNCE, climb, DT);
    expect(s.bounce).toBeGreaterThan(0.75);
    let last = s.bounce;
    let deepest = s.suspension;
    drive(s, IDLE, 1.5, climb, () => {
      expect(s.bounce).toBeLessThanOrEqual(last);
      last = s.bounce;
      deepest = Math.max(deepest, s.suspension);
      expect({ x: s.x, y: s.y, z: s.z }).toEqual(where);
      expect(s.clearance).toBe(0);
    });
    expect(s.bounce).toBeLessThan(0.001);
    expect(deepest).toBeGreaterThan(rest + 0.1);
    expect(s.suspension).toBeCloseTo(rest, 2);
  });

  test.each(MODES)('%s: on a track that is digging in, a bounce lifts it back on top and buys a moment', (mode) => {
    const s = sled(climb, mode);
    for (let i = 0; i < 300 && !s.sinking; i++) stepSnowmobile(s, GO, climb, DT);
    expect(canRockSnowmobile(s)).toBe(true);
    const before = s.bog;
    const { events } = stepSnowmobile(s, { ...GO, bounce: true }, climb, DT);
    expect(of(events, 'bounce')).toEqual([expect.objectContaining({ what: 'unload', strength: expect.closeTo(before, 1) })]);
    expect(s.bog).toBeLessThan(before - SNOWMOBILE.bounceUnload + 0.05);
    expect(s.status).toBe('riding');
    expect(s.clearance).toBe(0);
    expect(s.bounces).toBe(1);
    expect(s.firm).toBeGreaterThan(SNOWMOBILE.bounceFirm - DT);
    // The wait after it is the long one, and the track holds for the moment it bought.
    expect(s.bounceWait).toBeGreaterThan(SNOWMOBILE.bounceRock);
    expect(canRockSnowmobile(s)).toBe(false);
    const low = s.bog;
    drive(s, GO, SNOWMOBILE.bounceFirm - 2 * DT, climb, () => expect(s.bog).toBeLessThanOrEqual(low));
    // Under way, with the track on top, there is nothing for it to do.
    const flat = plane('deep');
    const moving = sled(flat, mode);
    drive(moving, GO, 3, flat);
    expect(moving.bog).toBeLessThan(SNOWMOBILE.bounceFrom);
    expect(canRockSnowmobile(moving)).toBe(false);
  });

  test('bouncing in time keeps an arcade sled on top of a climb it cannot make, and only puts off the bog in simulation lite', () => {
    const outcome = MODES.map((mode) => {
      const plain = sled(climb, mode);
      let plainFor = 0;
      for (; plain.status !== 'bogged' && plainFor < 30; plainFor += DT) stepSnowmobile(plain, GO, climb, DT);
      const s = sled(climb, mode);
      let t = 0;
      let peak = 0;
      const events: SnowmobileEvent[] = [];
      for (let i = 0; s.status !== 'bogged' && t < 30; i++, t += DT) {
        // Press whenever it would count, let go the frame after.
        events.push(...stepSnowmobile(s, { ...GO, bounce: i % 2 === 0 && canRockSnowmobile(s) && s.bog >= SNOWMOBILE.digCue }, climb, DT).events);
        peak = Math.max(peak, s.clearance);
      }
      expect(peak).toBe(0);
      expect(of(events, 'bounce').every((e) => e.what === 'unload')).toBe(true);
      return { mode, stuck: s.status === 'bogged', t, plainFor, bounces: s.bounces };
    });
    expect(outcome[0].stuck).toBe(false);
    expect(outcome[0].bounces).toBeGreaterThan(15);
    expect(outcome[1].stuck).toBe(true);
    expect(outcome[1].t).toBeGreaterThan(outcome[1].plainFor * 1.5);
  });

  test.each(MODES)('%s: in the air, crashed or on its side a bounce is nothing', (mode) => {
    const ramp: SnowmobileWorld = { heightAt: (x) => (x < 300 ? 0 : x < 360 ? (x - 300) * 0.6 : 36 - (x - 360) * 2), snowAt: () => 'packed' };
    const plain = sled(ramp, mode);
    const tapped = sled(ramp, mode);
    const statuses = new Set<string>();
    for (let i = 0; i < 240; i++) {
      stepSnowmobile(plain, GO, ramp, DT);
      const { events } = stepSnowmobile(tapped, { ...GO, bounce: i % 2 === 0 }, ramp, DT);
      statuses.add(tapped.status);
      expect(of(events, 'bounce')).toEqual([]);
      expect(but(tapped, 'bounceHeld')).toEqual(but(plain, 'bounceHeld'));
    }
    expect(statuses).toContain('airborne');
    expect(tapped.bounces).toBe(0);
  });

  test.each(MODES)('%s: the same bounces at the same times end the same way every time, at any frame rate', (mode) => {
    const once = (dt: number): { s: SnowmobileState; bounces: number } => {
      const s = sled(climb, mode);
      const events: SnowmobileEvent[] = [];
      for (let t = 0; t < 9; t += dt) {
        const beat = t % 0.6;
        events.push(...stepSnowmobile(s, { ...(t < 6 ? GO : IDLE), bounce: beat < 0.2 }, climb, dt).events);
      }
      return { s, bounces: of(events, 'bounce').length };
    };
    expect(once(DT)).toEqual(once(DT));
    const [slow, fast] = [once(1 / 30), once(1 / 120)];
    expect(slow.bounces).toBe(fast.bounces);
    expect(slow.s.status).toBe(fast.s.status);
    expect(slow.s.x).toBeCloseTo(fast.s.x, -1);
  });
});

describe('pivoting', () => {
  test.each(MODES)('%s: held at a standstill with the bars turned, the sled swings round where it sits', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    const world = plane();
    const s = sled(world, mode);
    expect(canPivotSnowmobile(s)).toBe(true);
    drive(s, pedals(0, 0, 1, { pivot: true }), 1, world);
    // Right is toward the map's down from east: the heading grows.
    expect(s.heading).toBeGreaterThan(T.pivotRate * 0.6);
    expect(s.heading).toBeLessThan(T.pivotRate);
    expect(s.yawRate).toBeCloseTo(T.pivotRate, 1);
    expect(s.pivot).toBeCloseTo(1, 3);
    expect(Math.hypot(s.x, s.y)).toBe(0);
    expect(s.speed).toBe(0);
    const left = sled(world, mode);
    drive(left, pedals(0, 0, -1, { pivot: true }), 1, world);
    expect(left.heading).toBeCloseTo(-s.heading, 6);
    // Half the bars is half the swing, and with the bars straight nothing turns.
    const half = sled(world, mode);
    drive(half, pedals(0, 0, 0.5, { pivot: true }), 1, world);
    expect(half.heading).toBeCloseTo(s.heading / 2, 1);
    const straight = sled(world, mode);
    drive(straight, pedals(0, 0, 0, { pivot: true }), 2, world);
    expect(straight.heading).toBe(0);
    // Let go, and it stops turning and the pivot lets go.
    drive(s, pedals(0, 0, 1), 0.5, world);
    expect(s.pivot).toBeLessThan(0.01);
    expect(Math.abs(s.yawRate)).toBeLessThan(T.pivotRate * 0.01);
    drive(s, pedals(0, 0, 1), 1.5, world);
    const settled = s.heading;
    drive(s, pedals(0, 0, 1), 1, world);
    expect(s.heading).toBe(settled);
    expect(s.pivot).toBe(0);
    expect(s.yawRate).toBe(0);
  });

  test('arcade swings round faster than simulation lite, and both slower in deeper snow', () => {
    const turned = (mode: SnowmobileMode, snow: SnowmobileSnow): number => {
      const world = plane(snow);
      const s = sled(world, mode);
      drive(s, pedals(0, 0, 1, { pivot: true }), 0.8, world);
      return s.heading;
    };
    expect(turned('arcade', 'packed')).toBeGreaterThan(turned('sim-lite', 'packed') * 1.4);
    for (const mode of MODES) {
      expect(turned(mode, 'packed')).toBeGreaterThan(turned(mode, 'soft'));
      expect(turned(mode, 'soft')).toBeGreaterThan(turned(mode, 'deep'));
      expect(turned(mode, 'deep')).toBeGreaterThan(0.4);
    }
    // About face in arcade takes a second and a half.
    const world = plane();
    const s = sled(world, 'arcade');
    let t = 0;
    for (; Math.abs(s.heading) < Math.PI - 0.1 && t < 5; t += DT) stepSnowmobile(s, pedals(0, 0, 1, { pivot: true }), world, DT);
    expect(t).toBeGreaterThan(1);
    expect(t).toBeLessThan(1.6);
  });

  test.each(MODES)('%s: the nose goes the way the bars are turned in either gear', (mode) => {
    const world = plane();
    const s = sled(world, mode);
    drive(s, BRAKE, 0.5, world);
    expect(s.reverse).toBe(true);
    drive(s, IDLE, 2, world);
    const from = s.heading;
    drive(s, pedals(0, 0, 1, { pivot: true }), 0.6, world);
    expect(s.reverse).toBe(true);
    expect(s.heading).toBeGreaterThan(from + 0.4);
  });

  test.each(MODES)('%s: it has the drive while it is held: an open throttle goes nowhere until the pivot is let go', (mode) => {
    const world = plane();
    const s = sled(world, mode);
    const events = drive(s, pedals(1, 0, 0, { pivot: true }), 3, world);
    expect(s.x).toBe(0);
    expect(s.throttle).toBeLessThan(0.001);
    expect(of(events, 'engine')).toEqual([]);
    drive(s, pedals(1, 0, 1, { pivot: true }), 2, world);
    expect(Math.hypot(s.x, s.y)).toBe(0);
    expect(s.speed).toBe(0);
    drive(s, GO, 1.5, world);
    expect(s.speed).toBeGreaterThan(100);
  });

  test.each(MODES)('%s: above a walking pace it does nothing at all: no swing, no cut throttle', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    const world = plane();
    const plain = sled(world, mode);
    const held = sled(world, mode);
    // Up to speed first, then the pivot is held through a slalom and a stop that ends above the gate.
    drive(plain, GO, 2, world);
    drive(held, GO, 2, world);
    expect(held.speed).toBeGreaterThan(T.pivotSpeed * SNOWMOBILE.pivotOut * 2);
    expect(canPivotSnowmobile(held)).toBe(false);
    for (let i = 0; i < 240; i++) {
      const input = pedals(i < 200 ? 1 : 0.5, 0, Math.sin(i / 20));
      stepSnowmobile(plain, input, world, DT);
      stepSnowmobile(held, { ...input, pivot: true }, world, DT);
      expect(held.speed).toBeGreaterThan(T.pivotSpeed * SNOWMOBILE.pivotOut);
      expect(held).toEqual(plain);
    }
    expect(held.pivot).toBe(0);
  });

  test.each(MODES)('%s: taken up while still rolling, it comes on as the sled slows and never throws it sideways', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    const world = plane();
    const s = sled(world, mode);
    drive(s, GO, 0.6, world);
    drive(s, IDLE, 0.3, world);
    expect(s.speed).toBeGreaterThan(T.pivotSpeed * SNOWMOBILE.pivotOut);
    let last = 0;
    let worstSlip = 0;
    let worstYaw = 0;
    // Coasting down with the bars over and the pivot held: ordinary steering first, the pivot as it slows.
    const events = drive(s, pedals(0, 0, 1, { pivot: true }), 6, world, () => {
      // Once it has started to take hold it only takes hold more.
      if (last > 0.05) expect(s.pivot).toBeGreaterThanOrEqual(last - 0.02);
      last = s.pivot;
      worstSlip = Math.max(worstSlip, Math.abs(s.slip));
      worstYaw = Math.max(worstYaw, Math.abs(s.yawRate));
      expect(s.status).toBe('riding');
    });
    expect(s.pivot).toBeCloseTo(1, 2);
    expect(s.speed).toBeLessThan(1);
    expect(of(events, 'traction')).toEqual([]);
    expect(worstSlip).toBeLessThan(SNOWMOBILE.slideCue / 2);
    expect(worstYaw).toBeLessThanOrEqual(T.pivotRate + 1e-9);
  });

  test.each(MODES)('%s: it will not swing the sled further across a slope than the snow can hold it, and always lets it turn back', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    // Deep snow, pointed straight up a hill too steep to sit across.
    const safe = SNOWMOBILE.pivotSide * Math.min(T.tipAt, (T.sideGrip * 0.5) / SNOWMOBILE.gravity);
    const hill = plane('deep', safe + 0.15);
    const s = sled(hill, mode);
    let limited = false;
    drive(s, pedals(0, 0, 1, { pivot: true }), 6, hill, () => {
      expect(Math.abs(s.sideGrade)).toBeLessThanOrEqual(safe + 1e-6);
      expect(s.status).toBe('riding');
      limited ||= s.pivotLimit;
    });
    expect(limited).toBe(true);
    expect(s.pivotLimit).toBe(true);
    // Stopped short of broadside, and it has not slid off down the hill while it was held there.
    expect(Math.abs(s.sideGrade)).toBeGreaterThan(safe * 0.8);
    expect(s.heading).toBeGreaterThan(0.2);
    expect(s.heading).toBeLessThan(Math.PI / 2 - 0.1);
    expect(Math.abs(s.slip)).toBeLessThan(1);
    const stopped = s.heading;
    // Back toward the fall line is open at once.
    drive(s, pedals(0, 0, -1, { pivot: true }), 1, hill);
    expect(s.heading).toBeLessThan(stopped - 0.2);
    expect(s.pivotLimit).toBe(false);
    // On a hill it can sit across, it goes all the way round.
    const gentle = plane('deep', 0.2);
    const round = sled(gentle, mode);
    let total = 0;
    let before = round.heading;
    drive(round, pedals(0, 0, 1, { pivot: true }), 8, gentle, () => {
      total += Math.abs(Math.atan2(Math.sin(round.heading - before), Math.cos(round.heading - before)));
      before = round.heading;
      expect(round.pivotLimit).toBe(false);
    });
    expect(total).toBeGreaterThan(2 * Math.PI);
  });

  test('arcade holds a packed sidehill, so it pivots right across one it is stopped on in deep snow', () => {
    // Pointed down the hill to start with: west is downhill.
    const [packed, deep] = (['packed', 'deep'] as const).map((snow) => {
      const hill = plane(snow, 0.8);
      const s = sled(hill, 'arcade', Math.PI);
      drive(s, pedals(0, 0, 1, { pivot: true }), 1.1, hill);
      return s;
    });
    const turned = (s: SnowmobileState): number => Math.abs(Math.atan2(Math.sin(s.heading - Math.PI), Math.cos(s.heading - Math.PI)));
    expect(turned(packed)).toBeGreaterThan(Math.PI / 2 + 0.3);
    expect(packed.pivotLimit).toBe(false);
    expect(turned(deep)).toBeLessThan(Math.PI / 2 - 0.2);
    expect(deep.pivotLimit).toBe(true);
    expect(deep.status).toBe('riding');
    expect(deep.speed).toBeLessThan(1);
  });

  test.each(MODES)('%s: it will not swing its nose or its tail into something solid, and swings away from it freely', (mode) => {
    // A post ahead and to the right of the nose, and the same again behind and to the left of the tail.
    const post = (at: Vec): SnowmobileWorld => ({
      ...plane(),
      solid: (from, to) => {
        const d = Math.hypot(to.x - at.x, to.y - at.y);
        return d < 4 && d < Math.hypot(from.x - at.x, from.y - at.y) ? { normal: { x: (to.x - at.x) / d, y: (to.y - at.y) / d }, kind: 'post' } : null;
      },
    });
    const reach = SNOWMOBILE.pivotReach;
    for (const [name, at] of [['nose', { x: reach * Math.cos(1), y: reach * Math.sin(1) }], ['tail', { x: -reach * Math.cos(1), y: -reach * Math.sin(1) }]] as const) {
      const world = post(at);
      const s = sled(world, mode);
      let limited = false;
      const end = name === 'nose' ? reach : -reach;
      const events = drive(s, pedals(0, 0, 1, { pivot: true }), 4, world, () => {
        limited ||= s.pivotLimit;
        // That end is never inside the post, at full swing or stopped against it.
        expect(Math.hypot(Math.cos(s.heading) * end - at.x, Math.sin(s.heading) * end - at.y), name).toBeGreaterThanOrEqual(4 - 1e-9);
      });
      // It stops as that end reaches the post, which is one radian round and 4 across.
      expect(s.heading, name).toBeGreaterThan(0.5);
      expect(s.heading, name).toBeLessThan(1 - 2 * Math.asin(2 / reach) + 1e-6);
      expect(s.yawRate, name).toBe(0);
      expect(limited, name).toBe(true);
      expect(s.pivotLimit, name).toBe(true);
      expect(of(events, 'impact'), name).toEqual([]);
      expect({ x: s.x, y: s.y }).toEqual({ x: 0, y: 0 });
      // The other way is clear, all the way round to the post's other side.
      const stopped = s.heading;
      drive(s, pedals(0, 0, -1, { pivot: true }), 1, world);
      expect(s.heading, name).toBeLessThan(stopped - 0.5);
      expect(s.pivotLimit, name).toBe(false);
    }
  });

  /** A round post: solid to anything coming closer to it inside its radius. */
  const postAt = (at: Vec, radius: number): SnowmobileWorld['solid'] => (from, to) => {
    const d = Math.hypot(to.x - at.x, to.y - at.y);
    return d < radius && d < Math.hypot(from.x - at.x, from.y - at.y) ? { normal: { x: (to.x - at.x) / d, y: (to.y - at.y) / d }, kind: 'post' } : null;
  };
  const noseOf = (s: SnowmobileState): Vec => ({ x: s.x + Math.cos(s.heading) * SNOWMOBILE.pivotReach, y: s.y + Math.sin(s.heading) * SNOWMOBILE.pivotReach });

  test.each(MODES)('%s: at full swing it stops dead at a narrow post in the arc: the turn already under way does not carry it through', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    const reach = SNOWMOBILE.pivotReach;
    const radius = 0.5;
    // Far enough round that the sled is turning as fast as it ever does when the nose gets there.
    const at = { x: reach * Math.cos(2.4), y: reach * Math.sin(2.4) };
    const world: SnowmobileWorld = { ...plane(), solid: postAt(at, radius) };
    const s = sled(world, mode);
    let fastest = 0;
    let before = s.heading;
    let stoppedAt = -1;
    // A slice at a time, so nothing happens between looks.
    for (let i = 0; i < 6 / SNOWMOBILE.step; i++) {
      stepSnowmobile(s, pedals(0, 0, 1, { pivot: true }), world, SNOWMOBILE.step);
      const turned = s.heading - before;
      before = s.heading;
      // No slice ever turns it further than the pivot's rate allows: nothing this wide can be passed over.
      expect(turned).toBeLessThanOrEqual(T.pivotRate * SNOWMOBILE.step + 1e-12);
      expect(turned * reach).toBeLessThan(radius);
      const nose = noseOf(s);
      expect(Math.hypot(nose.x - at.x, nose.y - at.y)).toBeGreaterThanOrEqual(radius - 1e-9);
      fastest = Math.max(fastest, s.yawRate);
      if (stoppedAt < 0 && s.pivotLimit) {
        stoppedAt = s.heading;
        // The slice it met the post is the slice it stopped: none of the swing it had is left.
        expect(s.yawRate).toBe(0);
        expect(turned).toBe(0);
      }
      // Held against the post it only closes the last of the gap, less than one slice of full swing.
      if (stoppedAt >= 0) expect(s.heading - stoppedAt).toBeLessThan(T.pivotRate * SNOWMOBILE.step);
    }
    expect(fastest).toBeGreaterThan(T.pivotRate * 0.99);
    expect(stoppedAt).toBeGreaterThan(2.4 - 2 * Math.asin(radius / 2 / reach) - 0.03);
    expect(stoppedAt).toBeLessThan(2.4);
    expect(s.pivotLimit).toBe(true);
  });

  test.each(MODES)('%s: a post right beside the nose when the pivot starts is met, not stepped over', (mode) => {
    const reach = SNOWMOBILE.pivotReach;
    const radius = 0.4;
    // A hand's breadth round from the nose.
    const at = { x: reach * Math.cos(0.08), y: reach * Math.sin(0.08) };
    const world: SnowmobileWorld = { ...plane(), solid: postAt(at, radius) };
    const s = sled(world, mode);
    for (let i = 0; i < 3 / SNOWMOBILE.step; i++) {
      stepSnowmobile(s, pedals(0, 0, 1, { pivot: true }), world, SNOWMOBILE.step);
      const nose = noseOf(s);
      expect(Math.hypot(nose.x - at.x, nose.y - at.y)).toBeGreaterThanOrEqual(radius - 1e-9);
    }
    expect(s.heading).toBeGreaterThan(0.02);
    expect(s.heading).toBeLessThan(0.08);
    expect(s.pivotLimit).toBe(true);
  });

  test.each(MODES)('%s: let go just short of a post, what is left of the swing does not carry the nose into it', (mode) => {
    const reach = SNOWMOBILE.pivotReach;
    const radius = 0.5;
    const at = { x: reach * Math.cos(2.4), y: reach * Math.sin(2.4) };
    const world: SnowmobileWorld = { ...plane(), solid: postAt(at, radius) };
    const s = sled(world, mode);
    let released = false;
    for (let i = 0; i < 6 / SNOWMOBILE.step; i++) {
      // Let go a tenth of a radian before the post, with the bars still over.
      released ||= s.heading > 2.4 - radius / reach - 0.1;
      stepSnowmobile(s, pedals(0, 0, 1, { pivot: !released }), world, SNOWMOBILE.step);
      const nose = noseOf(s);
      expect(Math.hypot(nose.x - at.x, nose.y - at.y)).toBeGreaterThanOrEqual(radius - 1e-9);
    }
    expect(released).toBe(true);
    expect(s.pivot).toBe(0);
    expect(s.yawRate).toBe(0);
    expect(s.heading).toBeLessThan(2.4);
  });

  test.each(MODES)('%s: still rolling along a wall when the pivot takes hold, it does not swing the nose into it', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    // A wall close along the sled's right. The sled itself never touches it.
    const wall = 0.04 * SNOWMOBILE.pivotReach;
    const world: SnowmobileWorld = { ...plane(), solid: (from, to) => (to.y >= wall && to.y > from.y ? { normal: { x: 0, y: -1 }, kind: 'wall' } : null) };
    const s = sled(world, mode);
    // Up to a trot, then coasting down with the throttle shut until the pivot will take.
    drive(s, GO, 0.5, world);
    for (let i = 0; i < 2000 && s.speed >= T.pivotSpeed * 1.4; i++) stepSnowmobile(s, IDLE, world, SNOWMOBILE.step);
    expect(s.speed).toBeGreaterThan(T.pivotSpeed * 1.3);
    expect(canPivotSnowmobile(s)).toBe(true);
    const start = s.x;
    let rolling = false;
    let limited = false;
    const events: SnowmobileEvent[] = [];
    for (let i = 0; i < 5 / SNOWMOBILE.step; i++) {
      const speed = s.speed;
      events.push(...stepSnowmobile(s, pedals(0, 0, 1, { pivot: true }), world, SNOWMOBILE.step).events);
      expect(noseOf(s).y).toBeLessThan(wall);
      if (s.pivotLimit && !limited) rolling = speed > 1;
      limited ||= s.pivotLimit;
    }
    expect(s.x).toBeGreaterThan(start + 2);
    expect(limited).toBe(true);
    expect(rolling).toBe(true);
    expect(of(events, 'impact')).toEqual([]);
    expect(s.heading).toBeGreaterThan(0.01);
    expect(s.heading).toBeLessThan(Math.asin(0.04));
    expect(s.pivotLimit).toBe(true);
    expect(s.y).toBeLessThan(wall);
  });

  test.each(MODES)('%s: it never takes the sled across a line it may not cross', (mode) => {
    const world: SnowmobileWorld = { ...plane(), blocked: (_, to) => (to.x >= 60 ? 'closed' : null) };
    const s = sled(world, mode, EAST, { x: 40, y: 0 });
    drive(s, GO, 3, world);
    drive(s, IDLE, 1, world);
    expect(s.x).toBeGreaterThan(55);
    const where = { x: s.x, y: s.y };
    let turned = 0;
    let before = s.heading;
    drive(s, pedals(1, 0, 1, { pivot: true }), 5, world, () => {
      turned += Math.abs(Math.atan2(Math.sin(s.heading - before), Math.cos(s.heading - before)));
      before = s.heading;
      expect(s.x).toBeLessThan(60);
      expect(Math.hypot(s.x - where.x, s.y - where.y)).toBeLessThan(0.5);
    });
    // Nose against the line, it still comes right round to drive away.
    expect(turned).toBeGreaterThan(Math.PI);
  });

  test.each(MODES)('%s: a lightly bogged sled can be heaved round, slowly, and comes out the way it now points', (mode) => {
    const T = SNOWMOBILE_MODE[mode];
    // An ordinary deep climb the sled can sit across in either mode.
    const hill = plane('deep', 0.36);
    const s = sled(hill, mode);
    stall(s, hill);
    expect(s.buried).toBe(false);
    expect(canPivotSnowmobile(s)).toBe(true);
    const where = { x: s.x, y: s.y, z: s.z };
    const events = drive(s, pedals(0, 0, 1, { pivot: true }), 1, hill, () => expect({ x: s.x, y: s.y, z: s.z }).toEqual(where));
    expect(events).toEqual([]);
    expect(s.status).toBe('bogged');
    // A good deal slower than on top of the snow.
    const deep = 0.66;
    expect(s.heading).toBeGreaterThan(T.pivotRate * SNOWMOBILE.pivotBogged * deep * 0.75);
    expect(s.heading).toBeLessThan(T.pivotRate * SNOWMOBILE.pivotBogged * deep);
    // All the way round to point back down the hill, the nose coming down with it.
    expect(s.pitch).toBeGreaterThan(0);
    let t = 1;
    for (; Math.abs(s.heading) < Math.PI - 0.15 && t < 20; t += DT) stepSnowmobile(s, pedals(0, 0, 1, { pivot: true }), hill, DT);
    expect(t).toBeLessThan(20);
    expect(s.status).toBe('bogged');
    expect({ x: s.x, y: s.y }).toEqual({ x: where.x, y: where.y });
    expect(s.grade).toBeGreaterThan(0.3);
    expect(s.pitch).toBeLessThan(-0.2);
    // Rocked free on the throttle it drives off down the hill, and that fills the hole in behind it.
    const out = bounceOut(s, hill, GO);
    expect(of(out, 'recovered')).toEqual([expect.objectContaining({ by: 'rock' })]);
    drive(s, GO, 3, hill);
    expect(s.x).toBeLessThan(where.x - 150);
    expect(s.trench).toBe(0);
    expect(s.status).toBe('riding');
  });

  test('bogged on a hill too steep to sit across, simulation lite is held to what it could sit on once free', () => {
    // Under its bury grade, over what its skis hold in deep snow.
    const T = SNOWMOBILE_MODE['sim-lite'];
    const safe = SNOWMOBILE.pivotSide * Math.min(T.tipAt, (T.sideGrip * 0.5) / SNOWMOBILE.gravity);
    const hill = plane('deep', T.buryGrade - 0.02);
    expect(T.buryGrade - 0.02).toBeGreaterThan(safe);
    const s = sled(hill, 'sim-lite');
    stall(s, hill);
    expect(s.buried).toBe(false);
    drive(s, pedals(0, 0, 1, { pivot: true }), 20, hill, () => expect(Math.abs(s.sideGrade)).toBeLessThanOrEqual(safe + 1e-6));
    expect(s.pivotLimit).toBe(true);
    expect(s.heading).toBeGreaterThan(0.5);
    expect(s.heading).toBeLessThan(Math.PI / 2);
    expect(s.status).toBe('bogged');
  });

  test.each(MODES)('%s: compass and route steering takes no notice of it, and neither does a sled in the air', (mode) => {
    const world = plane();
    const plain = sled(world, mode);
    const held = sled(world, mode);
    for (let i = 0; i < 90; i++) {
      const input = { ...pedals(0.4, 0, 0.3), assistHeading: 1.2 };
      stepSnowmobile(plain, input, world, DT);
      stepSnowmobile(held, { ...input, pivot: true }, world, DT);
      expect(held).toEqual(plain);
    }
    const ramp: SnowmobileWorld = { heightAt: (x) => (x < 300 ? 0 : x < 360 ? (x - 300) * 0.6 : 36 - (x - 360) * 2), snowAt: () => 'packed' };
    const flying = sled(ramp, mode);
    drive(flying, GO, 4, ramp, () => {
      if (flying.status !== 'airborne') return;
      expect(canPivotSnowmobile(flying)).toBe(false);
    });
    const twin = sled(ramp, mode);
    const other = sled(ramp, mode);
    for (let i = 0; i < 150; i++) {
      stepSnowmobile(twin, pedals(1, 0, 0.3), ramp, DT);
      stepSnowmobile(other, pedals(1, 0, 0.3, { pivot: i > 40 }), ramp, DT);
      expect(other).toEqual(twin);
    }
  });

  test.each(MODES)('%s: the same pivot at any frame rate turns the sled the same', (mode) => {
    const hill = plane('soft', 0.2, 0.1);
    const turn = (dt: number): SnowmobileState => {
      const s = sled(hill, mode);
      for (let t = 0; t < 2 - 1e-9; t += dt) stepSnowmobile(s, pedals(0.6, 0, 0.8, { pivot: true }), hill, dt);
      return s;
    };
    const [slow, fast] = [turn(1 / 20), turn(1 / 120)];
    expect(slow.heading).toBeCloseTo(fast.heading, 2);
    expect(Math.hypot(slow.x - fast.x, slow.y - fast.y)).toBeLessThan(0.5);
    expect(turn(DT)).toEqual(turn(DT));
  });
});

describe('hand-overs and old sleds', () => {
  test('a sled kept from before any of this is picked up as one that has never bounced, pivoted or been buried', () => {
    const world = plane('deep', 0.42);
    const fresh = sled(world);
    const old = sled(world) as Partial<SnowmobileState> as SnowmobileState;
    for (const key of ['traction', 'trench', 'buried', 'bounce', 'bounceWait', 'bounces', 'pivot', 'pivotLimit', 'sinking', 'bounceHeld'] as const) delete (old as Partial<SnowmobileState>)[key];
    expect(isSnowmobileDeepStuck(old)).toBe(false);
    expect(canRockSnowmobile(old)).toBe(false);
    for (let i = 0; i < 200; i++) {
      const input = pedals(1, 0, 0, { bounce: i % 30 === 0, pivot: i > 150 });
      stepSnowmobile(fresh, input, world, DT);
      stepSnowmobile(old, input, world, DT);
    }
    expect(old).toEqual(fresh);
    expect(Object.values(old).filter((v) => typeof v === 'number').every(Number.isFinite)).toBe(true);
  });

  test.each(MODES)('%s: the report reads the same sled the same way at every stage', (mode) => {
    const s = sled(climb, mode);
    expect(snowmobileRecovery(s)).toEqual({ stuck: 'none', risk: 'none', rock: 0, trench: 0, canRock: false, bounceReady: true, canPivot: true, canPush: false, needsDig: false });
    for (let i = 0; i < 300 && !s.sinking; i++) stepSnowmobile(s, GO, climb, DT);
    expect(snowmobileRecovery(s)).toMatchObject({ stuck: 'none', risk: 'bog', canRock: true, canPivot: true });
    stall(s, climb);
    drive(s, BRAKE, 0.3, climb);
    const report = snowmobileRecovery(s);
    expect(report).toMatchObject({ stuck: 'bogged', risk: 'none', canRock: true, canPivot: true, canPush: true, needsDig: false });
    expect(report.rock).toBeCloseTo(SNOWMOBILE_MODE[mode].rockGain, 1);
    // On the steep pitch the warning says what is coming.
    const deep = sled(steep, mode);
    for (let i = 0; i < 300 && !deep.sinking; i++) stepSnowmobile(deep, GO, steep, DT);
    expect(snowmobileRecovery(deep).risk).toBe('bury');
    // It is a read: nothing about the sled changes for being asked.
    const before = { ...deep };
    snowmobileRecovery(deep);
    canRockSnowmobile(deep);
    canPivotSnowmobile(deep);
    isSnowmobileDeepStuck(deep);
    expect(deep).toEqual(before);
  });
});

describe('on the real mountain', () => {
  // The patrol's own ground: the relief, the solid scenery and the roads a sled may use, with nothing closed.
  const mountain = (snow: SnowmobileSnow): SnowmobileWorld => ({
    heightAt: sledGroundHeight,
    snowAt: () => snow,
    solid: sledSolid,
    blocked: (_, to) => (sledAccess(to, () => false) === 'open' ? null : 'off the road'),
  });
  // Neither spot is inside an avalanche sector, so the storm's numbers do not come into what lies there.
  const calm = { windKmh: 0, zones: {} } as SnowConditions;
  /** The timbered shoulder of Homeward Base, pointed straight up the fall line: steeper than either bury grade. */
  const STEEP_SHOULDER = { at: { x: 1754, y: 3614 }, heading: -1.43 };
  /** The shoulder of Homeward Mid further up, on an ordinary pitch. */
  const EASY_SHOULDER = { at: { x: 1798, y: 3465 }, heading: -1.38 };

  test('both shoulders are open to the sled and lie in untouched deep snow', () => {
    for (const spot of [STEEP_SHOULDER, EASY_SHOULDER]) {
      expect(sledAccess(spot.at, () => false)).toBe('open');
      expect(snowmobileSnow(baseSurface(spot.at, calm))).toBe('deep');
    }
  });

  test.each(MODES)('%s: full throttle up the steep shoulder buries the sled where it stands, however it is nudged', (mode) => {
    for (const [dx, dy, dh] of [[0, 0, 0], [3, 0, 0], [-3, 0, 0], [0, 3, 0], [0, -3, 0], [0, 0, 0.15], [0, 0, -0.15], [2, 2, 0.1], [-2, -2, -0.1]]) {
      const world = mountain('deep');
      const at = { x: STEEP_SHOULDER.at.x + dx, y: STEEP_SHOULDER.at.y + dy };
      const s = sled(world, mode, STEEP_SHOULDER.heading + dh, at);
      expect(-s.grade).toBeGreaterThan(SNOWMOBILE_MODE.arcade.buryGrade + 0.03);
      const events: SnowmobileEvent[] = [];
      let t = 0;
      for (; t < 6 && s.status !== 'bogged'; t += DT) events.push(...stepSnowmobile(s, GO, world, DT).events);
      expect(of(events, 'traction').filter((e) => e.what === 'dig')).toEqual([expect.objectContaining({ deep: true })]);
      expect(of(events, 'bog')).toEqual([expect.objectContaining({ deep: true })]);
      expect(isSnowmobileDeepStuck(s)).toBe(true);
      expect(t).toBeGreaterThan(1);
      expect(t).toBeLessThan(3);
      expect(Math.hypot(s.x - at.x, s.y - at.y)).toBeLessThan(3);
      // Dug out, there is a way back down onto the run.
      expect(shovelSnowmobile(s)).toMatchObject({ by: 'shovel' });
      const down = STEEP_SHOULDER.heading + Math.PI;
      let swung = 0;
      for (; swung < 6 && Math.abs(Math.atan2(Math.sin(s.heading - down), Math.cos(s.heading - down))) > 0.2; swung += DT) {
        stepSnowmobile(s, pedals(0, 0, 1, { pivot: true }), world, DT);
      }
      expect(Math.hypot(s.x - at.x, s.y - at.y)).toBeLessThan(3);
      if (mode === 'arcade') {
        // Arcade can sit across this pitch, so it pivots right round and drives down.
        expect(swung).toBeLessThan(4);
        drive(s, GO, 2, world);
      } else {
        // Simulation lite cannot, so the pivot stops short of broadside and it is backed down instead.
        expect(s.pivotLimit).toBe(true);
        expect(Math.abs(s.sideGrade)).toBeLessThan(0.45);
        drive(s, BRAKE, 3, world);
      }
      expect(s.status).toBe('riding');
      expect(s.y).toBeGreaterThan(at.y + 40);
    }
  });

  test.each(MODES)('%s: the same on the easy shoulder is a bog that bouncing gets out of', (mode) => {
    const world = mountain('deep');
    const s = sled(world, mode, EASY_SHOULDER.heading, EASY_SHOULDER.at);
    expect(-s.grade).toBeLessThan(SNOWMOBILE_MODE['sim-lite'].buryGrade - 0.02);
    const events = stall(s, world);
    expect(of(events, 'bog')).toEqual([expect.objectContaining({ deep: false })]);
    expect(Math.hypot(s.x - EASY_SHOULDER.at.x, s.y - EASY_SHOULDER.at.y)).toBeLessThan(3);
    const out = bounceOut(s, world, BRAKE);
    expect(of(out, 'recovered')).toEqual([expect.objectContaining({ by: 'rock' })]);
    expect(s.reverse).toBe(true);
    expect(s.status).toBe('riding');
  });

  test('on the packed run beside them the same throttle just drives away', () => {
    const world = mountain('packed');
    const s = sled(world, 'arcade', STEEP_SHOULDER.heading, STEEP_SHOULDER.at);
    const events = drive(s, GO, 2, world);
    expect(of(events, 'bog')).toEqual([]);
    expect(s.bog).toBe(0);
    expect(s.status).toBe('riding');
  });
});
