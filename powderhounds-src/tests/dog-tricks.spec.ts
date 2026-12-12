// Tricks with a second input: Moxie's own in the air (her jump button with the stick, her cancel button for a roll),
// and the Lead's style button, which picks a second set by the same stick as A. Moxie's are a show and nothing
// else: nothing here can put her down, cost her anything or move where she lands.
import { describe, expect, it } from 'vitest';
import { trickPose } from '../src/game/characters/ride-motion';
import { DogMesh, DOG_VERTEX, type DogPose } from '../src/game/chase/dog';
import { DOG_TRICKS, dogAirLeft, dogTrickKick, dogTrickThatFits, pickDogTrick } from '../src/sim/dog-tricks';
import { MissionSim } from '../src/sim/mission';
import { DEFAULT_SEED } from '../src/sim/scenario';
import { STYLE_SET, TRICKS, TRICK_SET, pickTrick, startTrick, trickName, type TrickState } from '../src/sim/tricks';
import type { SimEvent } from '../src/sim/types';
import { DT, STILL, dogHold, dogOf, dogTap, playMoxie } from './dog';

function afield(): MissionSim {
  const sim = new MissionSim(DEFAULT_SEED);
  expect(sim.decideSnowcat(false).ok).toBe(true);
  expect(sim.headOut().ok).toBe(true);
  playMoxie(sim);
  dogHold(sim, STILL, 0.3);
  sim.drainEvents();
  return sim;
}

/** Hop, then press `button` in the air with `stick` held, and ride it out. Returns what was seen on the way. */
function hopTrick(sim: MissionSim, stick: { x: number; y: number }, button: 'jump' | 'cancel' = 'jump') {
  const c = dogOf(sim);
  const before = { pos: { ...sim.state.moxie.pos }, stamina: sim.state.moxie.stamina };
  dogTap(sim, 'jump');
  dogHold(sim, STILL, DT * 2);
  expect(c.jumpHeight).toBeGreaterThan(0);
  dogTap(sim, button, { ...STILL, ...stick });
  const thrown = c.trick ? { ...c.trick } : null;
  let peak = 0;
  let frames = 0;
  while (c.jumpHeight > 0 && frames++ < 90) {
    sim.setDogInput(STILL);
    sim.step(DT);
    peak = Math.max(peak, c.jumpHeight);
  }
  dogHold(sim, STILL, 0.2);
  return { thrown, peak, before, events: sim.drainEvents() as SimEvent[] };
}

describe('Moxie in the air: a trick by the stick, and a roll on her other button', () => {
  it('the stick against the way she faces picks it: let go or ahead the Superdog, a side the Helicopter, back the Backflip', () => {
    const east = { x: 1, y: 0 };
    expect(pickDogTrick({ x: 0, y: 0 }, east)).toEqual({ id: 'superdog', dir: 1 });
    expect(pickDogTrick({ x: 1, y: 0 }, east).id).toBe('superdog');
    expect(pickDogTrick({ x: -1, y: 0 }, east).id).toBe('backflip');
    expect(pickDogTrick({ x: 0, y: 1 }, east)).toEqual({ id: 'helicopter', dir: 1 });
    expect(pickDogTrick({ x: 0, y: -1 }, east)).toEqual({ id: 'helicopter', dir: -1 });
    // The same stick means the same thing whichever way she is running.
    const south = { x: 0, y: 1 };
    expect(pickDogTrick({ x: 0, y: -1 }, south).id).toBe('backflip');
    expect(pickDogTrick({ x: -1, y: 0 }, south)).toEqual({ id: 'helicopter', dir: 1 });
    // Her other button is always the roll, to the side the stick is on.
    expect(pickDogTrick({ x: 0, y: 0 }, east, true).id).toBe('roll');
    expect(pickDogTrick({ x: 0, y: -1 }, east, true)).toEqual({ id: 'roll', dir: -1 });
  });

  it('only a trick there is air for is thrown: the one asked for, else the Superdog, else none', () => {
    expect(dogTrickThatFits({ id: 'backflip', dir: 1 }, 1)).toEqual({ id: 'backflip', dir: 1 });
    expect(dogTrickThatFits({ id: 'backflip', dir: 1 }, 0.33)).toEqual({ id: 'superdog', dir: 1 });
    expect(dogTrickThatFits({ id: 'backflip', dir: 1 }, 0.1)).toBeNull();
    // A hop on the spot is kicked just high enough, and never past the cap.
    const g = 125;
    for (const def of Object.values(DOG_TRICKS)) {
      const v = dogTrickKick(1, 10, g, def.time + 0.06);
      expect(dogAirLeft(1, v, g)).toBeGreaterThanOrEqual(def.time + 0.03);
      expect(v).toBeLessThanOrEqual(34);
    }
    expect(dogTrickKick(1, 30, g, 0.2)).toBe(30);
  });

  it.each([
    ['superdog', { x: 0, y: 0 }, 'jump'],
    ['helicopter', 'side', 'jump'],
    ['backflip', 'back', 'jump'],
    ['roll', { x: 0, y: 0 }, 'cancel'],
  ] as const)('played: a hop, then the button again with the stick, is a %s she lands on her feet, and it counts', (id, stick, button) => {
    const sim = afield();
    const f = sim.state.moxie.facing;
    const held = stick === 'side' ? { x: -f.y, y: f.x } : stick === 'back' ? { x: -f.x, y: -f.y } : stick;
    const c = dogOf(sim);
    const out = hopTrick(sim, held, button);
    expect(out.thrown?.id).toBe(id);
    expect(c.trick ?? null).toBeNull();
    expect(c.jumpHeight).toBe(0);
    expect(c.tricksLanded).toBe(1);
    expect(c.trickPoints).toBe(DOG_TRICKS[id].points);
    expect(out.events.some((e) => e.kind === 'toast' && e.text.includes(DOG_TRICKS[id].name))).toBe(true);
    // A bigger hop and no more: she comes down where a hop would put her, none the worse.
    expect(out.peak).toBeLessThan(6);
    expect(sim.state.moxie.stamina).toBeGreaterThanOrEqual(out.before.stamina - 1);
    expect(Math.hypot(sim.state.moxie.pos.x - out.before.pos.x, sim.state.moxie.pos.y - out.before.pos.y)).toBeLessThan(12);
    // On the snow the same buttons are what they always were: B sits her down, and there is no trick.
    dogTap(sim, 'cancel');
    expect(c.trick ?? null).toBeNull();
    dogHold(sim, STILL, 0.3);
    expect(c.gait).toBe('sit');
  });

  it('one trick a jump, and none from a held button', () => {
    const sim = afield();
    const c = dogOf(sim);
    dogHold(sim, { ...STILL, jump: true }, 1.2);
    expect(c.tricksLanded ?? 0).toBe(0);
    dogTap(sim, 'jump');
    dogHold(sim, STILL, DT * 2);
    dogTap(sim, 'jump');
    const first = c.trick!.id;
    dogTap(sim, 'cancel');
    expect(c.trick!.id).toBe(first);
    dogHold(sim, STILL, 1);
    expect(c.tricksLanded).toBe(1);
  });

  it('the solid dog shows it: turned flat for the Helicopter, over for the Backflip and the roll, legs out for the Superdog, and herself again at the end', () => {
    const pose = (trick: DogPose['trick']): DogPose => ({ gait: 'jump', phase: 0, speed: 0, jump: 3, rise: 1, time: 1, heading: 0.4, reduced: false, ground: () => 0, trick });
    const build = (trick: DogPose['trick']): { data: Float32Array; count: number } => {
      const mesh = new DogMesh();
      mesh.build(pose(trick));
      return { data: mesh.data.slice(0, mesh.count * DOG_VERTEX), count: mesh.count };
    };
    const plain = build(null);
    const spread = (m: { data: Float32Array; count: number }): { top: number; bottom: number; span: number } => {
      let top = -Infinity, bottom = Infinity, span = 0;
      for (let i = 0; i < m.data.length; i += DOG_VERTEX) {
        top = Math.max(top, m.data[i + 2]);
        bottom = Math.min(bottom, m.data[i + 2]);
        span = Math.max(span, Math.hypot(m.data[i], m.data[i + 1]));
      }
      return { top, bottom, span };
    };
    for (const id of ['superdog', 'helicopter', 'backflip', 'roll'] as const) {
      const mid = build({ id, k: 0.5, dir: 1 });
      expect(mid.count).toBe(plain.count);
      expect(mid.data.every(Number.isFinite)).toBe(true);
      let moved = 0;
      for (let i = 0; i < mid.data.length; i += DOG_VERTEX) moved = Math.max(moved, Math.abs(mid.data[i] - plain.data[i]) + Math.abs(mid.data[i + 2] - plain.data[i + 2]));
      expect(moved).toBeGreaterThan(4);
      // Normals stay unit length through a turn.
      for (let i = 0; i < mid.data.length; i += DOG_VERTEX * 37) expect(Math.hypot(mid.data[i + 3], mid.data[i + 4], mid.data[i + 5])).toBeCloseTo(1, 1);
      // Done, she is exactly the dog she was.
      expect(build({ id, k: 1, dir: 1 }).data).toEqual(plain.data);
      // She turns about her own middle: never thrown far from where she is.
      expect(spread(mid).span).toBeLessThan(spread(plain).span + 14);
    }
    // Half way round a backflip she is upside down: her paws are the highest of her.
    const flipped = spread(build({ id: 'backflip', k: 0.5, dir: 1 }));
    expect(flipped.top - flipped.bottom).toBeGreaterThan(10);
  });
});

describe("the Lead's style button: a second set by the same stick", () => {
  it('picks the twisted pose, or a grabbed 360 to either side, and leaves A what it was', () => {
    for (const kind of ['ski', 'board'] as const) {
      expect(pickTrick(kind, { x: 0, y: 0 }).id).toBe(TRICK_SET[kind].neutral);
      expect(pickTrick(kind, { x: 0, y: 0 }, true).id).toBe(STYLE_SET[kind].neutral);
      expect(pickTrick(kind, { x: 1, y: 0 }, true)).toEqual({ id: 'spingrab', dir: 1 });
      expect(pickTrick(kind, { x: -1, y: 0 }, true)).toEqual({ id: 'spingrab', dir: -1 });
      expect(pickTrick(kind, { x: 0, y: 1 }, true)).toEqual({ id: 'twister', dir: 1 });
      expect(pickTrick(kind, { x: 0, y: -1 }, true)).toEqual({ id: 'twister', dir: -1 });
    }
    expect(trickName('twister', 'ski')).toBe('Twister Spread');
    expect(trickName('twister', 'board')).toBe('Stalefish');
    expect(trickName('spingrab', 'board')).toBe('360 Indy');
    // Harder than the plain ones, and worth more.
    expect(TRICKS.spingrab.points).toBeGreaterThan(TRICKS.spin.points);
    expect(TRICKS.twister.points).toBeGreaterThan(TRICKS.tweak.points);
  });

  it('shows on the figure with the poses it already has', () => {
    const at = (id: TrickState['id'], phase: TrickState['phase'], yaw = 0): TrickState => ({ ...startTrick(id, 1, 3), phase, t: 0.05, yaw });
    expect(trickPose(at('twister', 'execution'), 'ski')).toEqual({ grab: 0, spread: 0.7, tweak: 0.7, spin: 0 });
    expect(trickPose(at('twister', 'execution'), 'board')).toEqual({ grab: 1, spread: 0, tweak: -1, spin: 0 });
    expect(trickPose(at('spingrab', 'execution', 2), 'ski')).toEqual({ grab: 1, spread: 0, tweak: 0, spin: 2 });
  });
});
