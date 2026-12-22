// THE POWDER A RIDER THROWS: off a working edge, off a skidded stop, and the wake a fast pair of skis ploughs up
// running straight through soft snow on a powder day.
import { describe, expect, it } from 'vitest';
import { KICKED, PLUME, plumeRates, type PlumeInput } from '../src/game/powder-plume';
import { SNOW } from '../src/sim/snow';

const at = (over: Partial<PlumeInput>): ReturnType<typeof plumeRates> =>
  plumeRates({ intensity: 0, speed: 0, braking: 0, spray: SNOW.powder.spray, kind: 'ski', ...over });

describe('the powder a rider throws', () => {
  it('a straight run through fresh powder at speed leaves a wake; slow, or on groomed, packed or icy snow, none', () => {
    expect(at({ speed: 150 }).wake).toBeGreaterThan(PLUME.wake.rate * 0.7);
    expect(at({ speed: 150, spray: SNOW.deep.spray }).wake).toBeGreaterThan(at({ speed: 150 }).wake);
    expect(at({ speed: 30 }).wake).toBe(0);
    for (const snow of [SNOW.groomed, SNOW['wind-packed'], SNOW.icy, SNOW.tracked]) expect(at({ speed: 150, spray: snow.spray }).wake).toBe(0);
    // Nothing off the edges running straight: the wake is all of it.
    expect(at({ speed: 150 }).carving).toBe(0);
  });

  it('a hard turn throws a cloud, deeper snow and a board more of it, and the wake gives way to the turn', () => {
    const turn = at({ speed: 150, intensity: 0.9 });
    expect(turn.carving).toBeGreaterThan(PLUME.rate.ski * 0.8);
    expect(at({ speed: 150, intensity: 0.9, spray: SNOW.deep.spray }).carving).toBeGreaterThan(turn.carving);
    expect(at({ speed: 150, intensity: 0.9, spray: SNOW.groomed.spray }).carving).toBeLessThan(turn.carving * 0.5);
    expect(at({ speed: 150, intensity: 0.9, kind: 'board' }).carving).toBeGreaterThan(turn.carving);
    expect(turn.wake).toBeLessThan(at({ speed: 150 }).wake * 0.5);
    // A turn throws more than a straight run's wake.
    expect(turn.carving).toBeGreaterThan(at({ speed: 150 }).wake * 2);
  });

  it('a skidded stop throws snow ahead, and nothing of the wake', () => {
    const stop = at({ speed: 120, braking: 1 });
    expect(stop.stopping).toBeGreaterThan(PLUME.brake * 0.9);
    expect(stop.wake).toBe(0);
  });

  it('a powder day: landings and crashes throw more than lips, and a crash most of all', () => {
    expect(KICKED.land.count).toBeGreaterThan(KICKED.takeoff.count);
    expect(KICKED.hard.count).toBeGreaterThan(KICKED.land.count);
    expect(KICKED.crash.count).toBeGreaterThan(KICKED.hard.count);
  });
});
