// A photochromic goggle lens takes the light the patrol are out in: dark in a clear midday, a little less in the
// morning and on an ordinary day, clearing with the dusk and a storm, and clear in the dark.
import { describe, expect, it } from 'vitest';
import { lensGlare, nightDaylight, rescueDaylight, tomasDaylight } from '../src/game/chase/daylight';

describe('the light for a photochromic lens', () => {
  it('is brightest at a clear midday, a little less in the morning or on an ordinary day', () => {
    const noon = lensGlare(tomasDaylight(2, true), 0);
    const morning = lensGlare(tomasDaylight(0, false), 0);
    const day = lensGlare(undefined, 0);
    expect(noon).toBe(1);
    expect(morning).toBeLessThan(noon);
    expect(day).toBeLessThan(noon);
    expect(Math.min(morning, day)).toBeGreaterThan(0.75);
  });

  it('goes with the dusk, the night and a storm, and stays between 0 and 1', () => {
    expect(lensGlare(rescueDaylight(0), 0)).toBeLessThan(lensGlare(undefined, 0));
    expect(lensGlare(rescueDaylight(1), 0)).toBeLessThan(lensGlare(rescueDaylight(0), 0));
    expect(lensGlare(nightDaylight(1), 0)).toBe(0);
    expect(lensGlare(nightDaylight(0.5), 0)).toBeLessThan(0.35);
    expect(lensGlare(undefined, 1)).toBeLessThan(0.4);
    expect(lensGlare(undefined, 0.5)).toBeLessThan(lensGlare(undefined, 0));
    for (const storm of [-1, 0, 0.3, 1, 3]) {
      for (const light of [undefined, tomasDaylight(2, true), rescueDaylight(0.4), nightDaylight(0.2)]) {
        const k = lensGlare(light, storm);
        expect(k).toBeGreaterThanOrEqual(0);
        expect(k).toBeLessThanOrEqual(1);
      }
    }
  });
});
