// The fast sled's voice: quiet at idle with a rumble in it, louder, higher and brighter under the throttle with the
// turbo coming in, and bangs on the overrun when the throttle is let right off at speed.
import { describe, expect, it } from 'vitest';
import { SLED_SOUND, backfires, nextCrackle, sledVoice, stepBoost } from '../src/app/sled-sound';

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
    expect(sledVoice(0.9, 1, boost).whistleGain).toBeGreaterThan(0.02);
    expect(sledVoice(0.9, 1, boost).whistle).toBeGreaterThan(sledVoice(0.9, 1, 0.3).whistle);
    for (let t = 0; t < 0.3; t += 1 / 60) boost = stepBoost(boost, 0.9, 0, 1 / 60);
    expect(boost).toBeLessThan(0.3);
    // No boost off the line, whatever the throttle.
    expect(stepBoost(0, 0, 1, 1)).toBe(0);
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
