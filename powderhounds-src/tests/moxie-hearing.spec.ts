import { describe, expect, it } from 'vitest';
import { MOXIE_HEARING, assistMove, moxieHears } from '../src/sim/moxie-hearing';
import { ScentMemory, scentHudModel } from '../src/ui/scent-hud';

const at = { x: 0, y: 0 };
const squirrel = (x: number, y: number, mode = 'flee', chirp = 0) => ({ pos: { x, y }, mode, chirp });

describe("Moxie's hearing on the 2-D map", () => {
  it('hears a squirrel on the move or chirping far off, one foraging quietly only nearer in', () => {
    const far = MOXIE_HEARING.squirrel.moving - 20;
    expect(moxieHears(at, [squirrel(far, 0)], null)).toHaveLength(1);
    expect(moxieHears(at, [squirrel(far, 0, 'forage', 0.4)], null)).toHaveLength(1);
    expect(moxieHears(at, [squirrel(far, 0, 'forage')], null)).toHaveLength(0);
    expect(moxieHears(at, [squirrel(MOXIE_HEARING.squirrel.quiet - 20, 0, 'forage')], null)).toHaveLength(1);
    // Far better than the rules' own earshot, at which her ears turn.
    expect(MOXIE_HEARING.squirrel.moving).toBeGreaterThan(340 * 2);
  });

  it('never hears one up a tree or in a tunnel, keeps the nearest few, nearest first, and loudest the nearest', () => {
    const heard = moxieHears(at, [squirrel(0, 300), squirrel(100, 0), squirrel(0, -50, 'treed'), squirrel(60, 0, 'tunnel'), squirrel(-200, 0), squirrel(0, 400), squirrel(500, 0)], null);
    expect(heard).toHaveLength(MOXIE_HEARING.most);
    expect(heard.map((h) => h.far)).toEqual([100, 200, 300, 400]);
    expect(heard[0].toward).toEqual({ x: 1, y: 0 });
    expect(heard[0].loud).toBeGreaterThan(heard[3].loud);
  });

  it('hears a call from under the snow first, as a bearing only', () => {
    const heard = moxieHears(at, [squirrel(100, 0)], { toward: { x: 0, y: -3 }, loud: 0.5 });
    expect(heard[0]).toEqual({ toward: { x: 0, y: -1 }, far: null, on: 'human', loud: 0.5 });
    expect(heard[1].on).toBe('squirrel');
  });
});

describe('The 2-D stick, helped toward what she is after', () => {
  const angle = (v: { x: number; y: number }): number => Math.atan2(v.y, v.x);

  it('bends a stick held near the bearing most of the way to it, at the speed the player asked', () => {
    const move = { x: Math.cos(0.15), y: Math.sin(0.15) };
    const bent = assistMove(move, [{ x: 1, y: 0 }]);
    expect(Math.abs(angle(bent))).toBeLessThan(0.15 * (1 - MOXIE_HEARING.assist.pull) + 1e-9);
    expect(Math.hypot(bent.x, bent.y)).toBeCloseTo(1, 9);
    const half = assistMove({ x: move.x * 0.5, y: move.y * 0.5 }, [{ x: 1, y: 0 }]);
    expect(Math.hypot(half.x, half.y)).toBeCloseTo(0.5, 9);
  });

  it('leaves the stick alone away from anything, barely touched, or with nothing to go to', () => {
    const off = { x: Math.cos(1.2), y: Math.sin(1.2) };
    expect(assistMove(off, [{ x: 1, y: 0 }])).toEqual(off);
    const light = { x: 0.1, y: 0.02 };
    expect(assistMove(light, [{ x: 1, y: 0 }])).toEqual(light);
    expect(assistMove({ x: 0, y: 1 }, [])).toEqual({ x: 0, y: 1 });
    expect(assistMove({ x: 0, y: 1 }, [null, undefined, { x: 0, y: 0 }])).toEqual({ x: 0, y: 1 });
  });

  it('goes to the bearing nearest the stick, and eases off toward the edge of the cone rather than snapping', () => {
    const move = { x: Math.cos(0.2), y: Math.sin(0.2) };
    expect(angle(assistMove(move, [{ x: Math.cos(-0.25), y: Math.sin(-0.25) }, { x: Math.cos(0.3), y: Math.sin(0.3) }]))).toBeGreaterThan(0.2);
    const cone = MOXIE_HEARING.assist.cone;
    let last = 0;
    for (let off = 0.01; off < cone + 0.1; off += 0.01) {
      const bend = Math.abs(angle(assistMove({ x: Math.cos(off), y: Math.sin(off) }, [{ x: 1, y: 0 }])) - off);
      // Never jumps between neighbouring angles.
      expect(Math.abs(bend - last)).toBeLessThan(0.03);
      last = bend;
    }
    expect(last).toBe(0);
  });
});

describe('The ring on the 2-D map says what she hears', () => {
  const base = {
    now: 10, pos: at, facing: { x: 0, y: -1 }, noseDown: false, clue: 0, dig: 0, investigate: false, memory: new ScentMemory(),
  };
  const nothing = { strength: 0, toward: null, distance: null, under: false, over: false };

  it('with nothing on the air, says which way and how far the nearest squirrel she can hear is', () => {
    const heard = moxieHears(at, [squirrel(150, 0)], null);
    const ring = scentHudModel({ ...base, hunt: nothing, heard });
    expect(ring.heard).toHaveLength(1);
    expect(ring.detail).toBe('Hears one right · 30 m');
    expect(ring.presence).toBeGreaterThan(scentHudModel({ ...base, hunt: nothing }).presence);
    expect(scentHudModel({ ...base, hunt: nothing }).detail).toBe('Head for the trees');
  });

  it('keeps quiet once the hunt is over, and on a search with everyone found', () => {
    const heard = moxieHears(at, [squirrel(150, 0)], null);
    expect(scentHudModel({ ...base, hunt: { ...nothing, over: true }, heard }).heard).toEqual([]);
    const rescue = { what: null, strength: 0, toward: null, distance: null, under: false, left: 0, over: false, helping: false };
    expect(scentHudModel({ ...base, hunt: null, rescue, heard }).heard).toEqual([]);
    expect(scentHudModel({ ...base, hunt: null, rescue: { ...rescue, left: 2 }, heard }).heard).toHaveLength(1);
  });
});
