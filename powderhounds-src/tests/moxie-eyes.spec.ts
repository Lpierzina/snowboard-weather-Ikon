import { describe, expect, it } from 'vitest';
import { EYES, STEADY, SteadyEyes, easeLook, eyeShot, type EyeInput } from '../src/game/chase/eyes';

const FRAME = 1 / 60;
const flat = (): number => 100;

describe("Moxie's eyes, steadied", () => {
  const input = (over: Partial<EyeInput> = {}): EyeInput => ({
    who: 'moxie', x: 0, y: 0, ground: flat, yaw: 0, tilt: 0, air: 0, tuck: 0, lean: 0, speed: 0, time: 0, reduced: false, ...over,
  });

  it('carries the bob on as her speed changes: no jolt, however long she has been running', () => {
    // Twenty minutes in, her speed wavering about a run as it does over the snow.
    const eyes = new SteadyEyes();
    let worst = 0;
    let worstRaw = 0;
    let last: number | null = null;
    let lastRaw: number | null = null;
    for (let i = 0; i < 600; i++) {
      const time = 1200 + i * FRAME;
      const speed = 110 + 25 * Math.sin(i * 0.37) + (i % 7 === 0 ? 18 : 0);
      const z = eyes.shot(input({ time, speed, x: i * 2 }), FRAME).eye[2];
      // The bob read off the clock, as it used to be.
      const raw = eyeShot(input({ time, speed, x: i * 2 })).eye[2];
      if (last !== null) worst = Math.max(worst, Math.abs(z - last));
      if (lastRaw !== null) worstRaw = Math.max(worstRaw, Math.abs(raw - lastRaw));
      last = z;
      lastRaw = raw;
    }
    expect(worst).toBeLessThan(0.08);
    // The old way jumped by most of the bob from one frame to the next.
    expect(worstRaw).toBeGreaterThan(0.4);
    expect(worstRaw).toBeGreaterThan(worst * 8);
  });

  it('takes a bump in the snow with her neck: up over it in a few frames, never under the snow', () => {
    const eyes = new SteadyEyes();
    const bump = (x: number): number => (x > 200 && x < 260 ? 106 : 100);
    let worst = 0;
    let last: number | null = null;
    for (let i = 0; i < 240; i++) {
      const x = i * 2;
      const shot = eyes.shot(input({ x, ground: (gx) => bump(gx), speed: 120, time: i * FRAME }), FRAME);
      expect(shot.eye[2]).toBeGreaterThanOrEqual(bump(shot.eye[0]) + EYES.clear - 1e-9);
      if (last !== null) worst = Math.max(worst, Math.abs(shot.eye[2] - last));
      last = shot.eye[2];
    }
    // Six units of snow, taken over several frames rather than in one.
    expect(worst).toBeLessThan(STEADY.lag);
    expect(worst).toBeLessThan(6 * 0.7);
  });

  it('starts a turn gently and settles on it without swinging past', () => {
    const eyes = new SteadyEyes();
    eyes.shot(input({ yaw: 0 }), FRAME);
    const first = Math.atan2(eyes.shot(input({ yaw: 1.2 }), FRAME).forward[1], 1);
    // The old ease jumped a tenth of the way at once.
    expect(Math.abs(first)).toBeLessThan(easeLook(0, 1.2, FRAME) * 0.6);
    let most = 0;
    let yaw = 0;
    for (let i = 0; i < 90; i++) {
      const f = eyes.shot(input({ yaw: 1.2 }), FRAME).forward;
      yaw = Math.atan2(f[1], f[0]);
      most = Math.max(most, yaw);
    }
    expect(yaw).toBeCloseTo(1.2, 2);
    expect(most).toBeLessThan(1.2 + 1e-3);
  });

  it('with reduced motion it is where she is at once, as before', () => {
    const eyes = new SteadyEyes();
    eyes.shot(input({ reduced: true, yaw: 0 }), FRAME);
    const shot = eyes.shot(input({ reduced: true, yaw: 1 }), FRAME);
    expect(Math.atan2(shot.forward[1], shot.forward[0])).toBeCloseTo(1, 6);
    expect(eyes.look).toBeCloseTo(1, 6);
  });
});
