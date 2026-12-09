import { describe, expect, it } from 'vitest';
import { CHARACTERS, RIDER_CLIPS } from '../src/game/characters/manifest';
import { ridingPose } from '../src/game/characters/pose';
import {
  AIR, PUSH_SECONDS, STROKE, TUCK_SHOWN, airGather, airPitch, pushContact, pushLands, pushStroke, rideMotion,
  type RideMotionSource,
} from '../src/game/characters/ride-motion';
import { newRide, type RideState } from '../src/sim/riding';

const glide = { down: 0, speed: 40, braking: 0, phase: 'glide', intensity: 0 } as const;

describe('reading momentum and air off the ride', () => {
  it('reads a ride that reports none of it as a rider simply riding', () => {
    for (const ride of [null, undefined, {}, { tuck: 0 }]) {
      expect(rideMotion(ride)).toEqual({ tuck: 0, pushing: false, push: 0, pushSide: 1, air: null, compression: 0 });
    }
    // The ride as the rules have it today is accepted as it stands, with no cast.
    const today: RideState = newRide('ski', { x: 0, y: 0 });
    const read = rideMotion(today);
    expect(read.air).toBeNull();
    expect(read.pushing).toBe(false);
    expect(read.tuck).toBe(today.tuck);
  });

  it('reads the fields the rules add, in the shape they were promised', () => {
    const ride: RideMotionSource = { tuck: 0.7, pushPose: PUSH_SECONDS / 4, pushSide: -1, air: null, compression: 0.4 };
    const read = rideMotion(ride);
    expect(read.tuck).toBe(0.7);
    expect(read.pushing).toBe(true);
    expect(read.push).toBeCloseTo(0.75, 9);
    expect(read.pushSide).toBe(-1);
    expect(read.compression).toBe(0.4);
    expect(rideMotion({ pushPose: PUSH_SECONDS }).push).toBe(0);
    expect(rideMotion({ pushPose: 0 }).pushing).toBe(false);

    const flying = rideMotion({ pushPose: 0.2, air: { height: 18, vertical: -30, pitch: -0.2 } });
    expect(flying.air).toEqual({ height: 18, vertical: -30, pitch: -0.2 });
    // Nobody poles or kicks off the snow.
    expect(flying.pushing).toBe(false);
  });

  it('never passes on a value the picture cannot draw', () => {
    const wild = rideMotion({ tuck: 7, pushPose: 99, pushSide: 0, compression: -3, air: { height: -4, vertical: Number.NaN, pitch: 9 } });
    expect(wild.tuck).toBe(1);
    expect(wild.push).toBe(0);
    expect(wild.pushSide).toBe(1);
    expect(wild.compression).toBe(0);
    expect(wild.air).toEqual({ height: 0, vertical: 0, pitch: AIR.pitch });
    const broken = rideMotion({ tuck: Number.NaN, pushPose: Number.NaN, compression: Number.POSITIVE_INFINITY, air: { height: Number.NaN, vertical: 0, pitch: 0 } });
    expect(broken).toEqual({ tuck: 0, pushing: false, push: 0, pushSide: 1, air: null, compression: 0 });
  });

  it('levels the gear as the snow comes up and gathers the legs only while there is air to do it in', () => {
    expect(airPitch({ height: 0, vertical: -40, pitch: -0.5 })).toBeCloseTo(0, 12);
    expect(airPitch({ height: AIR.level * 3, vertical: 0, pitch: 0.4 })).toBe(0.4);
    const low = Math.abs(airPitch({ height: AIR.level / 2, vertical: 0, pitch: -0.4 }));
    expect(low).toBeGreaterThan(0);
    expect(low).toBeLessThan(0.4);

    expect(airGather({ height: 0, vertical: 60, pitch: 0.3 })).toBe(0);
    const top = airGather({ height: 40, vertical: 0, pitch: 0 });
    expect(top).toBe(1);
    const dropping = airGather({ height: 40, vertical: -AIR.reach, pitch: -0.3 });
    expect(dropping).toBeLessThan(top);
    expect(dropping).toBeGreaterThan(0);
  });
});

describe('one push, from reach to recovery', () => {
  it.each(['ski', 'board'] as const)('puts the %s contact down once, sweeps it back on the snow and lifts it clear', (kind) => {
    const s = STROKE[kind];
    let wasDown = false;
    let lifts = 0;
    let last = Number.POSITIVE_INFINITY;
    for (let i = 0; i <= 200; i++) {
      const u = i / 200;
      const stroke = pushStroke(kind, u);
      expect(Number.isFinite(stroke.along + stroke.lift + stroke.sweep + stroke.recover)).toBe(true);
      expect(stroke.lift).toBeGreaterThanOrEqual(0);
      const down = stroke.contact === 1;
      expect(down).toBe(u >= s.down && u <= s.up);
      if (down) {
        expect(stroke.lift).toBe(0);
        expect(stroke.recover).toBe(0);
        // Under load it only ever goes back.
        expect(stroke.along).toBeLessThanOrEqual(last + 1e-9);
        last = stroke.along;
      } else if (wasDown) lifts++;
      wasDown = down;
    }
    expect(lifts).toBe(1);
    expect(pushStroke(kind, s.down).along).toBeCloseTo(s.from, 9);
    expect(pushStroke(kind, s.up).along).toBeCloseTo(s.to, 9);
    expect(pushStroke(kind, (s.down + 1) / 2 + 0.2).lift).toBeGreaterThan(0);
    expect(pushStroke(kind, 0.02).lift).toBeGreaterThan(0);
  });

  it('owes the snow exactly one puff a push, whatever the frame rate', () => {
    for (const kind of ['ski', 'board'] as const) {
      for (const hz of [144, 60, 30, 20]) {
        let puffs = 0;
        let before = 0;
        for (let t = PUSH_SECONDS; t > 0; t -= 1 / hz) {
          const now = rideMotion({ pushPose: t }).push;
          if (pushLands(kind, before, now)) puffs++;
          before = now;
        }
        expect(puffs, `${kind} at ${hz} Hz`).toBe(1);
      }
      expect(pushLands(kind, 0.5, 0.6)).toBe(false);
      expect(pushLands(kind, 0, 0.05)).toBe(false);
    }
  });

  it('throws it from the side the pole is on, and from the toe side of a board', () => {
    const right = pushContact('ski', 1, 5);
    const left = pushContact('ski', -1, 5);
    expect(right.across).toBe(5 + STROKE.ski.out);
    expect(left.across).toBe(-right.across);
    expect(right.along).toBe(STROKE.ski.from);
    expect(pushContact('board', 1).across).toBe(STROKE.board.out);
    expect(pushContact('board', -1).across).toBe(-STROKE.board.out);
  });
});

describe('which pose the ride is drawn in', () => {
  it('shows the air before anything but a fall', () => {
    const air = { height: 12, vertical: 20, pitch: 0.2 };
    expect(ridingPose({ ...glide, air }, false, false)).toBe('air');
    expect(ridingPose({ ...glide, air, braking: 0.9 }, false, false)).toBe('air');
    expect(ridingPose({ ...glide, air, tuck: 1, pushPose: 0.3 }, true, true)).toBe('air');
    expect(ridingPose({ ...glide, air, speed: 0 }, true, false)).toBe('air');
    expect(ridingPose({ ...glide, air, down: 0.8 }, false, false)).toBe('fall');
    expect(ridingPose({ ...glide, air: null }, false, false)).toBe('ride');
  });

  it('plants a pole on skis and kicks on a board, from a standstill too', () => {
    const push = { ...glide, speed: 0, pushPose: 0.3, pushSide: 1 };
    expect(ridingPose({ ...push, kind: 'ski' }, false, false)).toBe('push');
    expect(ridingPose(push, false, false)).toBe('push');
    expect(ridingPose({ ...push, kind: 'board' }, false, false)).toBe('kick');
    expect(ridingPose({ ...push, kind: 'board' }, true, false)).toBe('kick');
    expect(ridingPose({ ...push, kind: 'ski', speed: 30 }, false, true)).toBe('push');
    // Stopping wins: nobody is drawn poling against their own edges.
    expect(ridingPose({ ...push, kind: 'ski', speed: 20, braking: 0.6 }, false, false)).toBe('brake');
    expect(ridingPose({ ...push, pushPose: 0 }, true, false)).toBe('regroup');
  });

  it('holds a tuck through an easy turn and stands up out of it for a carve, a stop or the muster', () => {
    expect(ridingPose({ ...glide, tuck: 1 }, false, false)).toBe('tuck');
    expect(ridingPose({ ...glide, tuck: TUCK_SHOWN + 0.01 }, false, false)).toBe('tuck');
    expect(ridingPose({ ...glide, tuck: TUCK_SHOWN }, false, false)).toBe('ride');
    expect(ridingPose({ ...glide, tuck: 1, phase: 'engage', intensity: 0.3 }, false, false)).toBe('tuck');
    expect(ridingPose({ ...glide, tuck: 1, phase: 'carve', intensity: 0.8 }, false, false)).toBe('carve');
    expect(ridingPose({ ...glide, tuck: 1, braking: 0.5 }, false, false)).toBe('brake');
    expect(ridingPose({ ...glide, tuck: 1 }, false, true)).toBe('ready');
    expect(ridingPose({ ...glide, tuck: 1, speed: 1 }, false, false)).toBe('ready');
  });

  it('has a clip for every pose the Lead can be drawn in', () => {
    for (const clip of CHARACTERS.lead.clips) expect(RIDER_CLIPS[clip], clip).toBeDefined();
    for (const pose of ['tuck', 'push', 'kick', 'air'] as const) expect(CHARACTERS.lead.clips).toContain(pose);
    // A push is played through once from the ride's own countdown: it has no rate of its own to drift from it.
    expect(RIDER_CLIPS.push[2]).toBe(0);
    expect(RIDER_CLIPS.kick[2]).toBe(0);
  });
});
