import { describe, expect, it } from 'vitest';
import { dist } from '../src/sim/geometry';
import { LIFTS } from '../src/sim/lifts';
import { KMH_PER_UNIT, METRES_PER_UNIT, kmh, metres, metresText, toMetres } from '../src/sim/units';
import { distanceText } from '../src/sim/wayfinding';
import { KMH, kmh as readout } from '../src/ui/playground-panels';

describe('one scale for every number the game shows', () => {
  it('reads speeds and distances from the same metres per world unit', () => {
    expect(KMH_PER_UNIT).toBeCloseTo(METRES_PER_UNIT * 3.6, 12);
    // The riding readout is the same conversion, not a convention of its own.
    expect(KMH).toBe(KMH_PER_UNIT);
    for (const speed of [0, 24, 112, 137, 190]) expect(readout(speed)).toBe(kmh(speed));
  });

  it('makes a run’s length, its time and its speed agree: distance over time is the speed the readout showed', () => {
    // A run that covered `units` in `seconds` at a steady speed.
    for (const [units, seconds] of [[1770, 23], [1338, 22.7], [4200, 61]] as const) {
      const shownMetres = metres(units);
      const shownKmh = kmh(units / seconds);
      expect(Math.abs((shownMetres / seconds) * 3.6 - shownKmh)).toBeLessThan(1);
    }
  });

  it('puts the resort at a size that reads like one', () => {
    const lift = LIFTS['summit-express'];
    const length = toMetres(dist(lift.base, lift.top));
    expect(length).toBeGreaterThan(550);
    expect(length).toBeLessThan(850);
    // A groomed cruise and a tuck read as fast skiing, not as a car on a motorway or a stroll.
    expect(kmh(112)).toBeGreaterThan(60);
    expect(kmh(137)).toBeLessThan(110);
  });

  it('writes metres the same way on a sign, a readout and a report', () => {
    expect(metresText(1720)).toBe('344 m');
    expect(metresText(1720, 10)).toBe('340 m');
    expect(distanceText(1720)).toBe('340 m');
    expect(distanceText(10000)).toBe('2.0 km');
  });
});
