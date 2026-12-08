import { describe, expect, it, vi } from 'vitest';
import { GameHaptics } from '../src/app/haptic-events';
import { GamepadRumble, HapticsEngine } from '../src/app/haptics';
import type { GamepadLike, HapticLevels } from '../src/app/haptics';
import { HAPTIC_PATTERNS, installHapticPatterns } from '../src/app/haptic-patterns';
import { MissionSim } from '../src/sim/mission';
import { DEFAULT_SEED, TOUR_SEED } from '../src/sim/scenario';
import { rideLine, startTour, tourOf } from './tour';

function controller() {
  const playEffect = vi.fn(async () => 'complete' as const);
  const reset = vi.fn(async () => 'complete' as const);
  let pad: GamepadLike | null = {
    index: 0, id: 'Xbox simulated', connected: true,
    vibrationActuator: { type: 'dual-rumble', effects: ['dual-rumble'], playEffect, reset },
  };
  const output = new GamepadRumble({ getGamepads: () => [pad] });
  return { output, playEffect, reset, disconnect: () => { pad = null; } };
}

describe('gameplay haptic routing', () => {
  it('routes every recovery cue through the sled channel, below an avalanche', () => {
    const { state } = new MissionSim(DEFAULT_SEED);
    for (const cue of ['bounce', 'pivot', 'deep-stuck', 'shovel', 'tomas-arrived', 'tow-attached', 'tow-complete'] as const) {
      const { output } = controller();
      const haptic = new GameHaptics({ output });
      haptic.prepare(true);
      haptic.event({ kind: 'snowmobile', cue, at: state.player.pos, strength: 1 }, state);
      expect(haptic.frame(state, .03)).toMatchObject([{ pattern: `sled-${cue}`, source: 'event' }]);
      expect(haptic.engine.play('avalanche-active')).toMatchObject({ ok: true });
      expect(haptic.engine.isPlaying(`sled-${cue}`)).toBe(false);
      expect(haptic.engine.play(`sled-${cue}`)).toMatchObject({ ok: false });
    }
  });

  it('warns once for a named guest actually drifting on the Kestrel tour', { timeout: 30_000 }, () => {
    const run = startTour(TOUR_SEED, { mark: ['chute-rib', 'glade-wells'] });
    const { sim, pilot } = run;
    const { output } = controller();
    const haptic = new GameHaptics({ output });
    const observe = sim.step.bind(sim);
    const warnings: number[] = [];
    haptic.prepare(true);
    sim.step = (dt) => {
      observe(dt);
      for (const event of sim.drainEvents()) haptic.event(event, sim.state);
      for (const cue of haptic.frame(sim.state, dt)) {
        if (cue.pattern === 'guest-boundary-margin' && cue.guestId !== undefined) warnings.push(cue.guestId);
      }
    };
    const t = tourOf(sim);
    rideLine(run, {}, () => t.warnings.some((w) => w.kind === 'drifting'));
    pilot.run(.5);
    const guest = t.warnings.find((w) => w.kind === 'drifting');
    expect(guest).toBeDefined();
    expect(warnings.filter((id) => id === guest!.guestId)).toHaveLength(1);
    pilot.run(1);
    expect(warnings.filter((id) => id === guest!.guestId)).toHaveLength(1);
  });

  it('lets a Moxie alert displace carving and blocks riding during an active avalanche', () => {
    const { output, playEffect } = controller();
    const haptic = new GameHaptics({ output });
    const { state } = new MissionSim(DEFAULT_SEED);
    haptic.prepare(true);
    haptic.engine.play('carve-aggressive');
    expect(haptic.engine.isPlaying('carve-aggressive')).toBe(true);
    haptic.event({ kind: 'moxie', cue: 'alert' }, state);
    haptic.frame(state, .03);
    expect(haptic.engine.isPlaying('carve-aggressive')).toBe(false);
    expect(haptic.engine.isPlaying('moxie-alert')).toBe(true);
    expect(playEffect).toHaveBeenCalled();
    expect(haptic.engine.play('avalanche-active')).toMatchObject({ ok: true });
    expect(haptic.engine.isPlaying('moxie-alert')).toBe(false);
    expect(haptic.engine.play('carve-aggressive')).toMatchObject({ ok: false });
    expect(haptic.engine.play('moxie-find')).toMatchObject({ ok: false, reason: 'outranked' });
  });

  it('lets a playable dog find interrupt pawing, and an avalanche interrupt both', () => {
    const { output, playEffect } = controller();
    const haptic = new GameHaptics({ output });
    const { state } = new MissionSim(DEFAULT_SEED);
    state.control.owner = 'moxie';
    haptic.prepare(true);
    haptic.event({ kind: 'moxie', cue: 'dig' }, state);
    expect(haptic.frame(state, .03)).toMatchObject([{ pattern: 'dog-dig', source: 'event' }]);
    expect(haptic.engine.isPlaying('dog-dig')).toBe(true);
    expect(playEffect).toHaveBeenCalled();

    haptic.event({ kind: 'moxie-motion', cue: 'guest' }, state);
    expect(haptic.frame(state, .03)).toMatchObject([{ pattern: 'moxie-find', source: 'event' }]);
    expect(haptic.engine.isPlaying('dog-dig')).toBe(false);
    expect(haptic.engine.isPlaying('moxie-find')).toBe(true);

    expect(haptic.engine.play('avalanche-active')).toMatchObject({ ok: true });
    expect(haptic.engine.isPlaying('moxie-find')).toBe(false);
    for (const id of ['dog-bound', 'dog-land', 'moxie-scent', 'dog-bark'] as const) {
      expect(haptic.engine.play(id)).toMatchObject({ ok: false, reason: 'outranked' });
    }
    expect(haptic.engine.play('dog-dig')).toMatchObject({ ok: false });
  });

  it('cancels output for pause and disconnect; does not deliver new disabled effects', () => {
    const pad = controller();
    const haptic = new GameHaptics({ output: pad.output });
    const { state } = new MissionSim(DEFAULT_SEED);
    haptic.prepare(true);
    haptic.event({ kind: 'moxie', cue: 'alert' }, state);
    haptic.frame(state, .03);
    expect(pad.playEffect).toHaveBeenCalledTimes(1);
    haptic.prepare(false);
    expect(pad.reset).toHaveBeenCalledTimes(1);
    haptic.engine.cancelAll();
    pad.disconnect();
    haptic.setEnabled(false);
    haptic.event({ kind: 'moxie', cue: 'alert' }, state);
    haptic.frame(state, .2);
    expect(pad.playEffect).toHaveBeenCalledTimes(1);
    expect(haptic.diagnostics().connected).toBe(0);
  });

  it('does not present a storm transition as an avalanche prediction or replay search barks', () => {
    const { output, playEffect } = controller();
    const haptic = new GameHaptics({ output });
    const { state } = new MissionSim(DEFAULT_SEED);
    haptic.prepare(true);
    haptic.event({ kind: 'phase', phase: 'storm' }, state);
    haptic.event({ kind: 'moxie', cue: 'bark' }, state);
    expect(haptic.frame(state, .12)).toEqual([]);
    expect(playEffect).not.toHaveBeenCalled();
  });

  it('uses the same three-pulse Moxie signature at different frame rates', () => {
    const trace = (frames: number): HapticLevels[] => {
      const { output } = controller();
      const levels: HapticLevels[] = [];
      const engine = new HapticsEngine({ output, onFrame: ({ levels: motors }) => levels.push(motors) });
      installHapticPatterns(engine);
      engine.play('moxie-alert');
      for (let i = 0; i < frames; i++) engine.update(.5 / frames);
      return levels;
    };
    const fast = trace(60);
    expect(trace(14)).toEqual(fast);
    expect(fast.filter((level, i) => level.weak > 0 && !fast[i - 1]?.weak)).toHaveLength(3);
    expect(HAPTIC_PATTERNS['avalanche-active'].priority).toBeGreaterThan(HAPTIC_PATTERNS['moxie-alert'].priority);
  });

  it('continues to report actual events without a vibration actuator', () => {
    const output = new GamepadRumble({ getGamepads: () => [{ index: 0, id: 'No motors', connected: true }] });
    const haptic = new GameHaptics({ output });
    const { state } = new MissionSim(DEFAULT_SEED);
    haptic.prepare(true);
    haptic.event({ kind: 'moxie', cue: 'alert' }, state);
    expect(haptic.frame(state, .05)).toMatchObject([{ pattern: 'moxie-alert', source: 'event' }]);
    expect(output.diagnostics()).toMatchObject({ acceptance: 'untested', calls: { sent: 0 }, support: { api: 'none' } });
  });
});
