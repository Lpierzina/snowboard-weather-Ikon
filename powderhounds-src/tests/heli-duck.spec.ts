import { describe, expect, it } from 'vitest';
import { AIRCRAFT, DUCK, underRotor, type TurningRotor } from '../src/game/chase/aircraft';
import { CHARACTERS, RIDER_CLIPS } from '../src/game/characters/manifest';
import { riderJoints, type RiderLook } from '../src/game/characters/rider-art';
import { CRAFT } from '../src/sim/craft';

const LOOKS: RiderLook[] = ['lead', 'tomas', 'ines', 0, 4, 9];
const span = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

describe('ducking under the turning rotor: how they go', () => {
  it('walked under the blades bent low, head down, a hand flat on top of the helmet', () => {
    for (const look of LOOKS) {
      for (const angle of [0, 1.3, 3.9]) {
        for (const phase of [0, 0.25, 0.5, 0.75]) {
          const walk = riderJoints(look, 'foot', angle, 'walk', phase, 0);
          const duck = riderJoints(look, 'foot', angle, 'duck', phase, 0);
          const tag = `${look} ${angle} ${phase}`;
          // Lower all through: the hips and the head well down on an ordinary walk.
          expect(duck.hips.z, tag).toBeLessThan(walk.hips.z - 3);
          expect(duck.head.z, tag).toBeLessThan(walk.head.z - 5);
          // Bent forward at the waist: the head out ahead of the hips.
          const fx = Math.cos(angle);
          const fy = Math.sin(angle);
          expect((duck.head.x - duck.hips.x) * fx + (duck.head.y - duck.hips.y) * fy, tag).toBeGreaterThan(4);
          // One hand up on the helmet: over the head and close to it, wherever the walk has the other.
          const [held] = duck.hands;
          expect(held.z, tag).toBeGreaterThan(duck.head.z + 2);
          expect(Math.hypot(held.x - duck.head.x, held.y - duck.head.y, held.z - duck.head.z), tag).toBeLessThan(7);
          expect(duck.hands[1].z, tag).toBeLessThan(duck.head.z);
        }
      }
    }
  });

  it('a duck is a walk: the feet step through it; a crouch stands still with the same hand on the helmet', () => {
    const steps = [0, 0.25, 0.5, 0.75].map((phase) => riderJoints('lead', 'foot', 0, 'duck', phase, 0).soles[0]);
    expect(Math.max(...steps.map((s) => s.x)) - Math.min(...steps.map((s) => s.x))).toBeGreaterThan(6);
    const held = [0, 0.25, 0.5, 0.75].map((phase) => riderJoints('lead', 'foot', 0, 'crouch', phase, 0));
    for (const j of held) expect(span(j.soles[0], held[0].soles[0])).toBeLessThan(0.5);
    const stand = riderJoints('lead', 'foot', 0, 'stand', 0, 0);
    expect(held[0].head.z).toBeLessThan(stand.head.z - 5);
    expect(held[0].hands[0].z).toBeGreaterThan(held[0].head.z + 2);
    // Waiting on skis or a board by the aircraft, the same crouch, standing on the gear: on a board the hand on the
    // helmet; on skis both hands stay on the poles, planted on the snow, a pole's length from the hand.
    for (const gear of ['ski', 'board'] as const) {
      const ready = riderJoints('ines', gear, 0.6, 'ready', 0, 0);
      const low = riderJoints('ines', gear, 0.6, 'crouch', 0, 0);
      expect(low.head.z, gear).toBeLessThan(ready.head.z - 2);
      for (const sole of low.soles) expect(sole.z, gear).toBeGreaterThanOrEqual(-0.01);
      if (gear === 'board') expect(low.hands[0].z, gear).toBeGreaterThan(low.head.z + 2);
      else {
        for (let k = 0; k < 2; k++) {
          const hand = low.hands[k];
          const tip = low.tips[k]!;
          expect(hand.z, gear).toBeLessThan(low.head.z);
          expect(tip.z, gear).toBeLessThan(1);
          expect(Math.hypot(hand.x - tip.x, hand.y - tip.y, hand.z - tip.z), gear).toBeLessThan(24);
        }
      }
    }
  });

  it('is in the atlas for everyone who goes on foot near the aircraft: the Lead, Tomas and the guests', () => {
    expect(RIDER_CLIPS.duck[2]).toBeGreaterThan(0);
    expect(RIDER_CLIPS.duck[2]).toBe(RIDER_CLIPS.walk[2]);
    for (const who of [CHARACTERS.lead, CHARACTERS.tomas, CHARACTERS.guest]) {
      expect(who.clips as readonly string[]).toContain('duck');
      expect(who.clips as readonly string[]).toContain('crouch');
    }
  });
});

describe('ducking under the turning rotor: when', () => {
  const disc = AIRCRAFT.rotor * CRAFT.size;
  const hub = AIRCRAFT.hub.x * CRAFT.size;
  const craft = (over: Partial<TurningRotor> = {}): TurningRotor[] => [{ x: 1000, y: 500, heading: 0.7, agl: 0, rotor: 1, ...over }];
  const at = (heading: number, d: number, from = 0.7): [number, number] => [1000 + Math.cos(from) * hub + Math.cos(heading) * d, 500 + Math.sin(from) * hub + Math.sin(heading) * d];

  it('under the disc of a turning rotor, on the pad or hovering low, all the way round', () => {
    for (const heading of [0, 1, 2, 3, 4, 5, 6]) {
      for (const d of [0, disc * 0.5, disc * 0.95, disc * DUCK.reach * 0.98]) {
        expect(underRotor(...at(heading, d), craft()), `${heading} ${d}`).toBe(true);
        expect(underRotor(...at(heading, d), craft({ agl: DUCK.agl - 1 })), `${heading} ${d}`).toBe(true);
      }
    }
  });

  it('not out past it, not with the rotor stopped or barely turning, and not once it is up and away', () => {
    for (const heading of [0, 2, 4]) {
      expect(underRotor(...at(heading, disc * DUCK.reach * 1.02), craft())).toBe(false);
      expect(underRotor(...at(heading, disc * 3), craft())).toBe(false);
      expect(underRotor(...at(heading, disc * 0.5), craft({ rotor: 0 }))).toBe(false);
      expect(underRotor(...at(heading, disc * 0.5), craft({ rotor: DUCK.rotor }))).toBe(false);
      expect(underRotor(...at(heading, disc * 0.5), craft({ agl: DUCK.agl + 1 }))).toBe(false);
      expect(underRotor(...at(heading, disc * 0.5), craft({ agl: 400 }))).toBe(false);
    }
    expect(underRotor(1000, 500, [])).toBe(false);
  });

  it('ticking over on the pad at first light is turning enough to duck under; the disc is drawn as big as it is', () => {
    // Titan Mountain's first light: the rotor ticking over while they load up (see sim/heli-drop.ts).
    expect(underRotor(...at(1, disc * 0.6), craft({ rotor: 0.35 }))).toBe(true);
    // A grown-up's head under the disc's edge: the disc is a good way over it on the pad, so the reach is wide enough.
    expect(disc * DUCK.reach).toBeGreaterThan(disc);
    expect(DUCK.reach).toBeLessThan(1.4);
  });
});
