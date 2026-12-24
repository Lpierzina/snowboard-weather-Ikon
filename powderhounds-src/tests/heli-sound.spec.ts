import { describe, expect, it } from 'vitest';
import { HELI_SOUND, easeSpool, rotorHeard, rotorReach, rotorVoice } from '../src/app/heli-sound';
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

  it('the whine is a middling note, not a whistle: well under two kilohertz at full, and quieter than the blades', () => {
    const full = out(1, 0);
    expect(full.whine).toBeLessThanOrEqual(2000);
    expect(out(0.05, 0).whine).toBeGreaterThan(300);
    // Spooling or not, the blades' beat is the loudest of it close to.
    const spooling = rotorVoice({ rotor: 1, agl: 300, far: 0, cabin: false, spool: 1 });
    expect(spooling.whineGain).toBeLessThan(full.slapGain * 0.2);
  });

  it('sings out while the turbine spools and settles back under the blades once it holds steady', () => {
    const steady = rotorVoice({ rotor: 1, agl: 300, far: 0, cabin: false, spool: 0 });
    const spooling = rotorVoice({ rotor: 1, agl: 300, far: 0, cabin: false, spool: 1 });
    expect(steady.whineGain).toBeCloseTo(spooling.whineGain * HELI_SOUND.steady, 9);
    // Left out, it is steady: the same.
    expect(out(1, 0).whineGain).toBeCloseTo(steady.whineGain, 9);
    // The rest of it is the same either way.
    expect(steady.slapGain).toBe(spooling.slapGain);
    expect(steady.whine).toBe(spooling.whine);
    // Coming up to speed (a share of its speed a second), it is up in well under a second...
    let spool = 0;
    for (let t = 0; t < 0.6; t += 1 / 60) spool = easeSpool(spool, 0.3, 1 / 60);
    expect(spool).toBeGreaterThan(0.8);
    // ... and held steady, it settles back over a few seconds, not at once, until it is all but gone.
    let held = spool;
    for (let t = 0; t < 1; t += 1 / 60) held = easeSpool(held, 0, 1 / 60);
    expect(held).toBeGreaterThan(0.4);
    expect(held).toBeLessThan(spool);
    for (let t = 0; t < 12; t += 1 / 60) held = easeSpool(held, 0, 1 / 60);
    expect(held).toBeLessThan(0.02);
    // A slow drift of the rotor's speed is not spooling much; and nonsense in gives a sensible number out.
    expect(easeSpool(0, HELI_SOUND.spoolRate * 0.25, 10)).toBeCloseTo(0.25, 2);
    for (const v of [easeSpool(NaN, NaN, 1 / 60), easeSpool(2, Infinity, -1), easeSpool(0.5, 1, 0)]) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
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
