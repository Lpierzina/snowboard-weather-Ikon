import { describe, expect, it } from 'vitest';
import { HELI_SOUND, rotorHeard, rotorReach, rotorVoice } from '../src/app/heli-sound';
import { AIRCRAFT } from '../src/game/chase/aircraft';

const out = (rotor: number, far: number, agl = 300) => rotorVoice({ rotor, agl, far, cabin: false });

describe('the helicopter: what it sounds like', () => {
  it('is silent with its rotor stopped, and nothing is heard of it on the pad until it turns', () => {
    expect(rotorHeard({ x: 0, y: 0, z: 0, agl: 0, rotor: 0 }, { x: 10, y: 0, z: 0 }, false)).toBeNull();
    expect(rotorHeard(null, { x: 10, y: 0, z: 0 }, false)).toBeNull();
    const v = out(0, 50, 0);
    expect(v.slapGain).toBe(0);
    expect(v.whineGain).toBe(0);
    expect(v.tailGain).toBe(0);
    expect(v.washGain).toBe(0);
  });

  it('beats once for each blade that comes round: faster and louder as the rotor comes up to speed', () => {
    const full = out(1, 0);
    expect(full.slapRate).toBeCloseTo(HELI_SOUND.blades * AIRCRAFT.spin, 6);
    // A real light helicopter's blade-pass is somewhere around 15 to 30 beats a second.
    expect(full.slapRate).toBeGreaterThanOrEqual(12);
    expect(full.slapRate).toBeLessThanOrEqual(32);
    let was = out(0.05, 0);
    for (const r of [0.2, 0.4, 0.6, 0.8, 1]) {
      const v = out(r, 0);
      expect(v.slapRate).toBeGreaterThan(was.slapRate);
      expect(v.slapGain).toBeGreaterThan(was.slapGain);
      expect(v.tail).toBeGreaterThan(was.tail);
      was = v;
    }
  });

  it('the turbine spools ahead of the blades: its whine is well up while the rotor is still slow', () => {
    const H = HELI_SOUND;
    const early = out(0.3, 0);
    const whineShare = (early.whine - H.whine[0]) / (H.whine[1] - H.whine[0]);
    expect(whineShare).toBeGreaterThan(0.3 * 1.4);
    // ... and has reached its full note by the time the blades are at speed.
    expect(out(0.7, 0).whine).toBeCloseTo(H.whine[1], 6);
    expect(out(1, 0).whine).toBeCloseTo(H.whine[1], 6);
  });

  it('is as loud as it is near: all of it close to, falling away with distance, and nothing at all far off', () => {
    expect(rotorReach(0)).toBe(1);
    expect(rotorReach(HELI_SOUND.near)).toBe(1);
    let was = out(1, 0).slapGain;
    for (const far of [300, 600, 1200, 2000, 3000]) {
      const g = out(1, far).slapGain;
      expect(g).toBeLessThan(was);
      expect(g).toBeGreaterThan(0);
      was = g;
    }
    const gone = out(1, HELI_SOUND.far + 10);
    expect(gone.slapGain).toBe(0);
    expect(gone.whineGain).toBe(0);
    expect(gone.tailGain).toBe(0);
    expect(gone.washGain).toBe(0);
  });

  it('across a valley the beat carries when the whine and the tail rotor are already lost, and it is duller', () => {
    const far = out(1, HELI_SOUND.far * 0.4);
    expect(far.slapGain).toBeGreaterThan(0.05 * out(1, 0).slapGain);
    expect(far.whineGain).toBe(0);
    expect(far.tailGain).toBe(0);
    expect(far.muffle).toBeLessThan(out(1, 0).muffle);
  });

  it('low over the snow the wash beats it up: louder on the pad than in the air', () => {
    const pad = out(1, 80, 0);
    const air = out(1, 80, 400);
    expect(pad.washGain).toBeGreaterThan(air.washGain * 2);
    expect(out(1, 80, HELI_SOUND.ground).washGain).toBeCloseTo(air.washGain, 9);
  });

  it('from the cabin it is all through the shell and the headsets: duller, the whine down, the beat still there', () => {
    const cabin = rotorVoice({ rotor: 1, agl: 300, far: 0, cabin: true });
    const close = out(1, 0);
    expect(cabin.muffle).toBeLessThanOrEqual(HELI_SOUND.cabin.cutoff);
    expect(cabin.muffle).toBeLessThan(close.muffle / 10);
    expect(cabin.slapGain).toBeLessThan(close.slapGain);
    expect(cabin.slapGain).toBeGreaterThan(close.slapGain * 0.4);
    expect(cabin.whineGain).toBeLessThan(close.whineGain * 0.5);
    // Wherever the aircraft is, from its cabin it is the same: distance does not come into it.
    expect(rotorHeard({ x: 900, y: 900, z: 400, agl: 300, rotor: 1 }, { x: 0, y: 0, z: 0 }, true)!.far).toBe(0);
  });

  it('is heard over the distance through the air, height and all', () => {
    const h = rotorHeard({ x: 300, y: 0, z: 400, agl: 400, rotor: 1 }, { x: 0, y: 0, z: 0 }, false)!;
    expect(h.far).toBeCloseTo(500, 6);
    expect(h.agl).toBe(400);
    // A sensible voice whatever it is given: never a number the audio graph could not take.
    for (const v of [rotorVoice({ rotor: NaN, agl: -5, far: Infinity, cabin: false }), rotorVoice({ rotor: 4, agl: 0, far: -1, cabin: false })]) {
      for (const n of Object.values(v)) expect(Number.isFinite(n)).toBe(true);
    }
  });
});
