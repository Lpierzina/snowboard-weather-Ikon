// The riding help a player is shown: the controller's First Tracks card (on the first run, until B puts it away),
// what it says for skis and for a board, and the ride readout naming a tuck for what it is.

import { describe, expect, it } from 'vitest';
import { dismissPadRideHelp, padRideHelpRows, padRideHelpShown } from '../src/app/pad-ride-help';
import type { PadRideHelpHost } from '../src/app/pad-ride-help';
import { rideState } from '../src/ui/playground-panels';
import type { App } from '../src/app/app';
import { newRide } from '../src/sim/riding';
import { Day, chair, descend } from './day-off-play';

/** A host made of a real First Tracks day, with a controller in hand and nothing over the field. */
function host(sim: Day, over: Partial<{ controllerActive: boolean; title: boolean; view: string; modal: boolean; padHud: boolean }> = {}): PadRideHelpHost & { saved: boolean[] } {
  const settings = { padRideHintSeen: false };
  const saved: boolean[] = [];
  return {
    controllerActive: true, title: false, view: 'field', modal: false, padHud: false, ...over,
    settings,
    sim,
    dayOff: sim,
    saved,
    saveSettings(patch) {
      settings.padRideHintSeen = patch.padRideHintSeen;
      saved.push(patch.padRideHintSeen);
    },
  };
}

describe('the controller’s First Tracks riding card', () => {
  it('is up from the first summit on the first run, and B puts it away for good', () => {
    const sim = new Day();
    sim.holdWeather();
    const h = host(sim);
    // Not at the base before the first chair: nothing to ride yet.
    expect(padRideHelpShown(h)).toBe(false);
    chair(sim);
    expect(sim.day.stage).toBe('choose-line');
    expect(padRideHelpShown(h)).toBe(true);
    // Not over a menu, the HUD browser, the title, another view, or without a controller.
    expect(padRideHelpShown({ ...h, modal: true })).toBe(false);
    expect(padRideHelpShown({ ...h, padHud: true })).toBe(false);
    expect(padRideHelpShown({ ...h, title: true })).toBe(false);
    expect(padRideHelpShown({ ...h, view: 'ops' })).toBe(false);
    expect(padRideHelpShown({ ...h, controllerActive: false })).toBe(false);
    expect(dismissPadRideHelp(h)).toBe(true);
    expect(h.saved).toEqual([true]);
    expect(padRideHelpShown(h)).toBe(false);
    // Put away, B goes back to meaning what it meant.
    expect(dismissPadRideHelp(h)).toBe(false);
    expect(h.saved).toEqual([true]);
  }, 60000);

  it('is not shown once a run has been finished, nor anywhere but First Tracks', () => {
    const sim = new Day();
    sim.holdWeather();
    chair(sim);
    descend(sim);
    expect(sim.day.results.length).toBe(1);
    expect(padRideHelpShown(host(sim))).toBe(false);
    expect(padRideHelpShown({ ...host(sim), dayOff: null })).toBe(false);
  }, 60000);

  it('names every riding control, and the push the gear in hand makes', () => {
    for (const gear of ['ski', 'board'] as const) {
      const rows = padRideHelpRows(gear);
      expect(rows.map(([b]) => b)).toEqual(['LS', 'RT', 'LT', 'A', 'RB', 'R3', 'L3']);
      const text = Object.fromEntries(rows);
      expect(text.RT).toMatch(/Tuck/);
      expect(text.RT).toMatch(/never pushes/);
      expect(text.LT).toMatch(/Brake/);
      expect(text.A).toMatch(gear === 'ski' ? /pole push/ : /one-foot kick/);
      expect(text.A).not.toMatch(gear === 'ski' ? /kick/ : /pole/);
      expect(text.A).toMatch(/jump/);
      expect(text.L3).toMatch(/Walk \/ Hike/);
    }
  });
});

describe('the ride readout', () => {
  const readout = (patch: Record<string, unknown>): { text: string; cls: string } => {
    const sim = new Day();
    sim.state.player.mode = 'ski';
    sim.state.player.ride = { ...newRide('ski', sim.state.player.pos), speed: 70, ...patch };
    return rideState({ sim, rideHud: { accel: 0 } } as unknown as App);
  };

  it('names a tuck for what it buys, and lets braking and air come first', () => {
    expect(readout({ tuck: 0.9 })).toEqual({ text: 'TUCK — Reduced Drag', cls: 'tuck' });
    expect(readout({ tuck: 0.2 }).cls).not.toBe('tuck');
    expect(readout({ tuck: 0.9, braking: 0.6 }).text).toBe('Braking');
    expect(readout({ tuck: 0.9, speed: 1 }).text).toBe('Stopped');
  });
});
