import { describe, expect, it } from 'vitest';
import { daySlideCarry, daySlideContact } from '../src/sim/day-off-slide';
import { dist, normalize, pointAlong, polylineLength, sub } from '../src/sim/geometry';
import { ZONES } from '../src/sim/resort';
import type { SlideState } from '../src/sim/types';
import { chair, Day, until, wait } from './day-off-play';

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

describe('Day Off uses the patrol snowpack, flow, dog search and patient handoff', () => {
  it('only closes and releases after the modeled snowpack builds during sustained loading', () => {
    const sim = new Day();
    chair(sim);
    sim.holdWeather({ windKmh: 10, snowRate: 0.02 });
    wait(sim, 100);
    expect(sim.state.zones['north-bowl'].status).toBe('open');
    expect(sim.state.slides).toHaveLength(0);
    sim.holdWeather({ windKmh: 41, snowRate: 0.9 });
    until(sim, () => sim.state.slides.some((slide) => slide.zoneId === 'north-bowl'), 180);
    expect(sim.state.zones['north-bowl'].status).toBe('closed');
    expect(sim.state.slides[0].kind).toBe('natural');
    expect(sim.day.rescue).toBeNull();
    expect(sim.selectLine('north-bowl').ok).toBe(false);
    expect(sim.selectLine('homeward').ok).toBe(true);
  });

  it('carries and buries the Lead, then uses Moxie’s alert, excavation and a real delivery', () => {
    class LoadedDay extends Day {
      triggerModel(): void {
        this.loadSnowpack('north-bowl', 0.65);
        this.naturalReleases();
      }
    }
    const sim = new LoadedDay();
    sim.holdWeather();
    chair(sim);
    expect(sim.selectLine('north-bowl').ok).toBe(true);
    const flow = ZONES['north-bowl'].flowPath;
    const from = pointAlong(flow, 440);
    sim.state.player.pos = from;
    sim.triggerModel();

    until(sim, () => sim.day.rescue?.stage === 'caught', 5);
    expect(sim.day.rescue?.cause).toBe('avalanche');
    expect(sim.state.control.owner).toBe('moxie');
    expect(sim.day.current).toBeNull();
    expect(sim.state.patient).toBeNull();
    until(sim, () => sim.day.rescue?.stage === 'buried', 6);
    const { buried, alertPoint } = sim.debugReveal();
    expect(buried!.y).toBeGreaterThan(from.y + 65);
    expect(sim.state.people[0]).toMatchObject({ status: 'unlocated', pos: null });
    sim.state.moxie.pos = { x: alertPoint!.x + 38, y: alertPoint!.y };
    until(sim, () => {
      const direction = normalize(sub(alertPoint!, sim.state.moxie.pos));
      sim.setDogInput({ ...direction, focus: true });
      return dist(alertPoint!, sim.state.moxie.pos) < 14;
    }, 15);
    sim.setDogInput({ x: 0, y: 0, focus: true, investigate: true });
    until(sim, () => sim.day.rescue?.located === true, 6);
    expect(sim.day.rescue?.alarm?.by).toBe('moxie');
    expect(sim.state.patient).toBeNull();
    sim.setDogInput({ x: 0, y: 0 });
    until(sim, () => sim.day.rescue?.stage === 'handed-off', 650);
    expect(sim.state.patient).toMatchObject({ carrier: 'delivered', stabilized: true });
    expect(sim.day.rescue?.times.dugOutAt).not.toBeNull();
    expect(sim.day.rescue?.times.packagedAt).not.toBeNull();
    expect(sim.day.results).toHaveLength(0);
  }, 20_000);
});
