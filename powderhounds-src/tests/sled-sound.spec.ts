// The fast sled's voice: quiet at idle with a rumble in it, louder, higher and brighter under the throttle with the
// turbo coming in, and bangs on the overrun when the throttle is let right off at speed.
import { describe, expect, it } from 'vitest';
import { SLED_SOUND, backfires, nextCrackle, sledVoice, stepBoost, stepChirp } from '../src/app/sled-sound';

const rolls = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]; };

describe('the fast sled’s engine note', () => {
  it('idles low and quiet with a lope in it, and no whistle', () => {
    const idle = sledVoice(0, 0, 0);
    const flat = sledVoice(1, 1, 1);
    expect(idle.note).toBeCloseTo(SLED_SOUND.idle, 5);
    expect(idle.gain).toBeLessThan(flat.gain * 0.15);
    expect(idle.lope).toBeGreaterThan(0.4);
    expect(idle.whistleGain).toBe(0);
    expect(idle.cutoff).toBeLessThan(600);
  });

  it('rises, opens up and loses the lope as it revs; the throttle makes it louder and brighter at the same speed', () => {
    let last = sledVoice(0, 1, 0);
    for (let r = 0.1; r <= 1.0001; r += 0.1) {
      const v = sledVoice(r, 1, 0);
      expect(v.note).toBeGreaterThanOrEqual(last.note);
      expect(v.gain).toBeGreaterThanOrEqual(last.gain);
      expect(v.cutoff).toBeGreaterThanOrEqual(last.cutoff);
      last = v;
    }
    expect(last.note).toBeGreaterThan(SLED_SOUND.top);
    expect(sledVoice(0.6, 1, 0).lope).toBe(0);
    const on = sledVoice(0.6, 1, 0);
    const off = sledVoice(0.6, 0, 0);
    expect(on.gain).toBeGreaterThan(off.gain * 1.8);
    expect(on.cutoff).toBeGreaterThan(off.cutoff * 2);
    // Blipped at a standstill it still revs.
    expect(sledVoice(0, 1, 0).note).toBeGreaterThan(sledVoice(0, 0, 0).note * 1.3);
  });

  it('spools the turbo with throttle and revs together, slowly, and dumps it fast on a lift', () => {
    let boost = 0;
    for (let t = 0; t < 0.3; t += 1 / 60) boost = stepBoost(boost, 0.9, 1, 1 / 60);
    expect(boost).toBeGreaterThan(0.2);
    expect(boost).toBeLessThan(0.6);
    for (let t = 0; t < 3; t += 1 / 60) boost = stepBoost(boost, 0.9, 1, 1 / 60);
    expect(boost).toBeGreaterThan(0.95);
    expect(sledVoice(0.9, 1, boost).whistle).toBeGreaterThan(sledVoice(0.9, 1, 0.3).whistle);
    for (let t = 0; t < 0.3; t += 1 / 60) boost = stepBoost(boost, 0.9, 0, 1 / 60);
    expect(boost).toBeLessThan(0.3);
    // No boost off the line, whatever the throttle.
    expect(stepBoost(0, 0, 1, 1)).toBe(0);
  });
});

describe('the turbo’s whistle, the rumble at top speed and the overboost’s whine', () => {
  it('whistles only while the turbo spools: a short chirp, not a drone', () => {
    let boost = 0;
    let chirp = 0;
    let heard = 0;
    let loudest = 0;
    const dt = 1 / 60;
    for (let t = 0; t < 8; t += dt) {
      const was = boost;
      boost = stepBoost(boost, 0.9, 1, dt);
      chirp = stepChirp(chirp, was, boost, dt);
      const g = sledVoice(0.9, 1, boost, chirp).whistleGain;
      loudest = Math.max(loudest, g);
      if (g > SLED_SOUND.whistleGain * 0.15) heard += dt;
    }
    expect(loudest).toBeGreaterThan(0.02);
    // Heard for about a second as it comes on boost, and then not again for as long as the throttle is held.
    expect(heard).toBeGreaterThan(0.4);
    expect(heard).toBeLessThan(1.8);
    expect(sledVoice(0.9, 1, boost, chirp).whistleGain).toBeLessThan(SLED_SOUND.whistleGain * 0.01);
    // A lift and back on it: it chirps again.
    for (let t = 0; t < 0.5; t += dt) { const was = boost; boost = stepBoost(boost, 0.9, 0, dt); chirp = stepChirp(chirp, was, boost, dt); }
    expect(chirp).toBeLessThan(0.15);
    const was = boost;
    boost = stepBoost(boost, 0.9, 1, dt);
    expect(stepChirp(chirp, was, boost, dt)).toBeGreaterThan(0.8);
    // With no boost given it, the voice has no whistle at all.
    expect(sledVoice(0.9, 1, 1).whistleGain).toBe(0);
  });

  it('rumbles low at top speed: more of the octave under the note, and a beat that is not the idle’s lope', () => {
    const idle = sledVoice(0, 0, 0);
    const mid = sledVoice(0.5, 1, 0);
    const top = sledVoice(1, 1, 1);
    expect(top.sub).toBeGreaterThan(idle.sub * 1.8);
    expect(top.sub).toBeGreaterThan(mid.sub);
    expect(mid.lope).toBe(0);
    expect(top.lope).toBeGreaterThan(0.2);
    expect(top.lopeRate).toBeGreaterThan(idle.lopeRate * 2);
    expect(idle.lopeRate).toBe(SLED_SOUND.lope);
  });

  it('whines its way up through the overboost, to its highest and loudest at a fifth over top speed', () => {
    const top = sledVoice(1, 1, 1);
    expect(top.whineGain).toBe(0);
    let last = top;
    for (let r = 1.02; r <= 1.2001; r += 0.02) {
      const v = sledVoice(r, 1, 1, 0, (r - 1) / SLED_SOUND.overBy);
      expect(v.note).toBeGreaterThan(last.note);
      expect(v.whineGain).toBeGreaterThanOrEqual(last.whineGain);
      expect(v.whine).toBeGreaterThan(v.note * 3);
      last = v;
    }
    expect(last.note).toBeGreaterThan(top.note * 1.25);
    expect(last.whineGain).toBeCloseTo(SLED_SOUND.whine.gain, 5);
    // Past that there is no more of it.
    expect(sledVoice(1.5, 1, 1, 0, 1).note).toBeCloseTo(last.note, 5);
    // On a climb that holds the speed down the overboost alone brings the whine on, and the note up with it.
    const climb = sledVoice(0.8, 1, 1, 0, 1);
    expect(climb.whineGain).toBeGreaterThan(SLED_SOUND.whine.gain * 0.4);
    expect(climb.note).toBeGreaterThan(sledVoice(0.8, 1, 1, 0, 0).note * 1.1);
    // Off the throttle it does not whine.
    expect(sledVoice(1.2, 0, 0, 0, 0).whineGain).toBe(0);
  });
});

describe('the overrun', () => {
  it('bangs when the throttle is let right off at speed: more and harder the faster it was going', () => {
    const fast = backfires(1, 0, 1, rolls(0.5));
    const mid = backfires(1, 0, 0.45, rolls(0.5));
    expect(fast.length).toBeGreaterThanOrEqual(4);
    expect(mid.length).toBeGreaterThanOrEqual(SLED_SOUND.bangs[0]);
    expect(mid.length).toBeLessThan(fast.length);
    expect(fast[0].hard).toBeGreaterThan(mid[0].hard);
    // One after another over well under a second and a half, each no louder than a full one.
    for (let i = 1; i < fast.length; i++) expect(fast[i].at).toBeGreaterThan(fast[i - 1].at);
    expect(fast[fast.length - 1].at).toBeLessThan(1.5);
    expect(fast.every((b) => b.hard > 0 && b.hard <= 1)).toBe(true);
  });

  it('does not bang for easing off, for a lift at low revs, or with the throttle held', () => {
    expect(backfires(1, 0.5, 1, rolls(0.5))).toEqual([]);
    expect(backfires(0.4, 0, 1, rolls(0.5))).toEqual([]);
    expect(backfires(1, 0, 0.1, rolls(0.5))).toEqual([]);
    expect(backfires(1, 1, 1, rolls(0.5))).toEqual([]);
    expect(backfires(0, 0, 1, rolls(0.5))).toEqual([]);
  });

  it('crackles on while it coasts with the revs up, and stops when it slows or the throttle comes back', () => {
    const next = nextCrackle(0.8, 0, rolls(0.5));
    expect(next).toBeGreaterThanOrEqual(SLED_SOUND.crackle[0]);
    expect(next).toBeLessThanOrEqual(SLED_SOUND.crackle[1]);
    expect(nextCrackle(0.1, 0, rolls(0.5))).toBe(Infinity);
    expect(nextCrackle(0.8, 0.5, rolls(0.5))).toBe(Infinity);
  });
});
