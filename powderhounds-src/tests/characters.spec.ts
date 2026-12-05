import { describe, expect, it } from 'vitest';
import { CHARACTERS, CHARACTER_ATLAS, DOG_CLIPS, RIDER_CLIPS } from '../src/game/characters/manifest';
import { directionAngle, directionIndex, dogPose, guestLean, guestRidingPose, ridingPose, useMapActors } from '../src/game/characters/pose';
import type { RideState } from '../src/sim/riding';

const glide: Pick<RideState, 'down' | 'speed' | 'braking' | 'phase' | 'intensity'> = { down: 0, speed: 40, braking: 0, phase: 'glide', intensity: 0 };

describe('character presentation contracts', () => {
  it('wraps headings and provides different slots for all eight compass directions', () => {
    const directions = Array.from({ length: 8 }, (_, i) => directionIndex(i * Math.PI / 4));
    expect(new Set(directions).size).toBe(8);
    expect(directionIndex(-Math.PI / 2)).toBe(directionIndex(1.5 * Math.PI));
    for (let i = 0; i < CHARACTER_ATLAS.directions; ++i) expect(directionIndex(directionAngle(i))).toBe(i);
  });

  it('distinguishes a speed check, a stop, a turn, a carve and recovery from actual RideState', () => {
    expect(ridingPose(glide, false, false)).toBe('ride');
    expect(ridingPose({ ...glide, phase: 'engage', intensity: 0.3 }, false, false)).toBe('turn');
    expect(ridingPose({ ...glide, phase: 'carve', intensity: 0.8 }, false, false)).toBe('carve');
    expect(ridingPose({ ...glide, braking: 0.5 }, false, false)).toBe('brake');
    expect(ridingPose({ ...glide, braking: 0.5, speed: 8 }, false, false)).toBe('stop');
    expect(ridingPose({ ...glide, speed: 0 }, false, true)).toBe('ready');
    expect(ridingPose({ ...glide, speed: 0 }, true, false)).toBe('regroup');
    expect(ridingPose({ ...glide, down: 0.8, braking: 1 }, true, false)).toBe('fall');
    expect(ridingPose({ ...glide, down: 0.15 }, false, false)).toBe('recover');
  });

  it('changes guest posture by ability without reversing turn direction', () => {
    expect(guestRidingPose(true, false, 28, -0.55, 1)).toBe('carve');
    expect(guestRidingPose(true, false, 28, -0.55, 0.1)).toBe('turn');
    expect(guestRidingPose(true, false, 18, 0.33, 0.26)).toBe('brake');
    expect(guestRidingPose(true, true, 0, 0, 0.65)).toBe('regroup');
    expect(guestLean(-0.75, 0.3, 0.2)).toBeLessThan(0);
    expect(Math.abs(guestLean(-0.75, 0.3, 0.2))).toBeLessThan(Math.abs(guestLean(-0.75, 0.9, 0.8)));
  });

  it('uses the dog’s public cue and gait without changing the state machine', () => {
    expect(dogPose('heel', true, 22, 'groomed', false, false)).toBe('walk');
    expect(dogPose('heel', true, 50, 'groomed', false, false)).toBe('trot');
    expect(dogPose('heel', true, 92, 'groomed', false, false)).toBe('run');
    expect(dogPose('heel', true, 100, 'deep', false, false)).toBe('bound');
    expect(dogPose('ranging', true, 35, 'powder', false, false)).toBe('search');
    expect(dogPose('ranging', false, 0, 'powder', false, false)).toBe('scan');
    expect(dogPose('interest', false, 0, 'deep', false, false)).toBe('investigate');
    expect(dogPose('alert', false, 0, 'deep', true, false)).toBe('alert');
    expect(dogPose('alert', false, 0, 'deep', false, false)).toBe('dig');
    expect(dogPose('returning', true, 60, 'powder', false, false)).toBe('return');
    expect(dogPose('recovering', false, 0, 'powder', false, false)).toBe('rest');
  });

  it('keeps icon LOD outside the field and has complete inclusive frame contracts', () => {
    expect(useMapActors(false, 0.2, 0.16)).toBe(false);
    expect(useMapActors(false, 1, 0.16)).toBe(true);
    expect(useMapActors(true, 1, 0.29)).toBe(true);
    expect(useMapActors(false, 1, 0.29)).toBe(false);
    expect(useMapActors(true, 1, 0.4)).toBe(false);
    for (const [first, last, fps] of [...Object.values(RIDER_CLIPS), ...Object.values(DOG_CLIPS)]) {
      expect(first).toBe(0);
      expect(last).toBeGreaterThanOrEqual(first);
      expect(fps).toBeGreaterThanOrEqual(0);
    }
    expect(CHARACTERS.ines.equipment).toEqual(['foot', 'snowcat']);
  });
});
