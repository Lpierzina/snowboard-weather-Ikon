import { describe, expect, it } from 'vitest';
import { daySlideCarry, daySlideContact } from '../src/sim/day-off-slide';
import { dist, pointAlong, polylineLength } from '../src/sim/geometry';
import { ZONES } from '../src/sim/resort';
import type { SlideState } from '../src/sim/types';

describe('contact with the existing avalanche flow', () => {
  const path = ZONES['north-bowl'].flowPath;
  const at = pointAlong(path, polylineLength(path) * 0.6);
  const slide: SlideState = { id: 1, zoneId: 'north-bowl', kind: 'natural', progress: 0.2, duration: 5 };

  it('only catches someone reached by the moving front', () => {
    expect(daySlideContact([slide], at, at, 0.1)).toBeNull();
    expect(daySlideContact([slide], at, at, 3)).toMatchObject({ id: 1, zoneId: 'north-bowl', at });
    expect(daySlideContact([slide], { x: 0, y: 0 }, { x: 0, y: 0 }, 3)).toBeNull();
  });

  it('does not turn a closed control release or old debris into a new injury', () => {
    expect(daySlideContact([{ ...slide, kind: 'controlled' }], at, at, 3)).toBeNull();
    expect(daySlideContact([{ ...slide, progress: 1 }], at, at, 3)).toBeNull();
  });

  it('carries the Lead progressively with the slide without jumping to the runout', () => {
    const contact = daySlideContact([slide], at, at, 3)!;
    expect(daySlideCarry(contact, contact.progress)).toEqual(at);
    const early = daySlideCarry(contact, contact.progress + 0.06);
    const end = daySlideCarry(contact, 1);
    expect(early.y).toBeGreaterThan(at.y);
    expect(end.y).toBeGreaterThan(early.y);
    expect(dist(at, end)).toBeLessThan(186);
  });
});
