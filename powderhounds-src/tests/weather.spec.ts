import { describe, expect, it } from 'vitest';
import { createScenario } from '../src/sim/scenario';
import { startTour } from './tour';
import { TourWeather, patrolWeather, snowParticleCount } from '../src/sim/weather';

describe('mountain weather', () => {
  it('uses the tour clock: pause freezes weather and a new outing starts at the same seeded state', () => {
    const seed = 'KESTREL-TOUR-0601';
    const { sim, pilot } = startTour(seed);
    const first = sim.state.weather;
    pilot.run(45);
    expect(sim.state.weather).not.toEqual(first);
    const current = sim.state.weather;
    const clock = sim.state.clock.shift;
    sim.setPaused(true);
    sim.step(0.5);
    expect(sim.state.clock.shift).toBe(clock);
    expect(sim.state.weather).toBe(current);
    const restarted = startTour(seed);
    restarted.pilot.run(45);
    expect(restarted.sim.state.weather).toEqual(current);
  });

  it.each(['KESTREL-TOUR-0601', 'HOURGLASS-TOUR-0801'])('gradually changes and repeats for a fixed seed (%s)', (seed) => {
    const scenario = createScenario(seed);
    const a = new TourWeather(scenario);
    const b = new TourWeather(createScenario(seed));
    const samples = Array.from({ length: 460 }, (_, at) => a.sample(at));
    expect(samples).toEqual(samples.map((_, at) => b.sample(at)));
    expect(samples[0]).toMatchObject(scenario.weatherOpening);
    expect(new Set(samples.map((wx) => wx.label)).size).toBeGreaterThanOrEqual(7);
    expect(samples.some((wx) => wx.label === 'Visibility deteriorating')).toBe(true);
    expect(samples.some((wx) => wx.snowRate > 0.6 && wx.cloudCover > 0.7)).toBe(true);
    expect(samples.some((wx) => wx.gustKmh > 7)).toBe(true);
    for (let i = 1; i < samples.length; i++) {
      expect(Math.abs(samples[i].visibility - samples[i - 1].visibility)).toBeLessThan(0.03);
      expect(Math.abs(samples[i].snowRate - samples[i - 1].snowRate)).toBeLessThan(0.04);
    }
  });

  it.each(['STORMLINE-0412', 'CLEARING-0907'])('eases through the original patrol forecast without changing flight authority (%s)', (seed) => {
    const sc = createScenario(seed);
    const weather = (elapsed: number) => patrolWeather(sc, elapsed, 200, elapsed < 200 ? sc.weatherOpening : sc.weatherStorm);
    expect(weather(0)).toMatchObject(sc.weatherOpening);
    expect(weather(200)).toMatchObject(sc.weatherStorm);
    expect(weather(94).windKmh).not.toBe(weather(0).windKmh);
    expect(weather(199).ceiling).toBe(sc.weatherOpening.ceiling);
    expect(Math.abs(weather(199).visibility - weather(200).visibility)).toBeLessThan(0.01);
  });

  it('uses the same bounded particle pool and reduces snow with adaptive, low or reduced-motion settings', () => {
    const sc = createScenario('STORMLINE-0412');
    const storm = sc.weatherStorm;
    const high = snowParticleCount(240, storm, 1, false, false, 0);
    expect(high).toBeLessThanOrEqual(240);
    expect(snowParticleCount(240, sc.weatherOpening, 1, false, false, 0)).toBeLessThan(high);
    expect(snowParticleCount(240, storm, 0.35, false, false, 0)).toBeLessThan(high);
    expect(snowParticleCount(240, storm, 1, true, false, 0)).toBeLessThan(high);
    expect(snowParticleCount(240, storm, 1, false, true, 0)).toBeLessThan(high);
    expect(snowParticleCount(240, storm, 1, false, false, 1)).toBeLessThan(high);
  });
});
