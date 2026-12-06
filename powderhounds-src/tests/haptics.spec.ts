// The rumble engine and the Gamepad API output, with no browser and no controller: time is what the test gives
// `update`, and a controller is an object with the methods a browser's would have.

import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GamepadLike, HapticChannel, HapticFrame, HapticLevels, HapticOutput, HapticPattern, OutputDiagnostics } from '../src/app/haptics';
import { GamepadRumble, HAPTICS, HapticsEngine, MOTORS, browserGamepads, detectActuator, silent } from '../src/app/haptics';

const P = HAPTICS.sampleMs;

// ---------------------------------------------------------------------------
// A place for levels to go
// ---------------------------------------------------------------------------

class Recorder implements HapticOutput {
  submits: { levels: HapticLevels; durationMs: number; nowMs: number }[] = [];
  stops = 0;
  target: number | null | undefined = undefined;
  report: Partial<OutputDiagnostics> = {};

  submit(levels: HapticLevels, durationMs: number, nowMs: number): void {
    this.submits.push({ levels: { ...levels }, durationMs, nowMs });
  }

  stop(): void {
    this.stops++;
  }

  setTarget(index: number | null): void {
    this.target = index;
  }

  diagnostics(): OutputDiagnostics {
    return {
      gamepadApi: true,
      connected: 1,
      target: { index: 0, id: 'Test pad' },
      support: { api: 'playEffect', dualRumble: true, triggerRumble: true, effects: ['dual-rumble', 'trigger-rumble'], via: 'effects', note: '' },
      acceptance: 'untested',
      calls: { sent: 0, completed: 0, preempted: 0, refused: 0, resets: 0, pending: 0 },
      skipped: { noController: 0, noActuator: 0, backoff: 0 },
      triggersDemoted: false,
      lastError: null,
      lastCommand: null,
      ...this.report,
    };
  }
}

interface Rig {
  engine: HapticsEngine;
  out: Recorder;
  frames: HapticFrame[];
  /** Advance by whole samples, one `update` each. */
  ticks(n: number): void;
  /** One motor's level at every sample so far. */
  trace(motor?: keyof HapticLevels): number[];
}

function rig(patterns: HapticPattern[] = [], channels: HapticChannel[] = []): Rig {
  const out = new Recorder();
  const frames: HapticFrame[] = [];
  const engine = new HapticsEngine({ output: out, onFrame: (f) => frames.push(f) });
  for (const p of patterns) engine.definePattern(p);
  for (const c of channels) engine.defineChannel(c);
  return {
    engine,
    out,
    frames,
    ticks: (n) => {
      for (let i = 0; i < n; i++) engine.update(P / 1000);
    },
    trace: (motor = 'strong') => frames.map((f) => +f.levels[motor].toFixed(4)),
  };
}

const pat = (id: string, priority: number, rest: Partial<HapticPattern> = {}): HapticPattern => ({ id, priority, segments: [{ ms: 100, strong: 0.5 }], ...rest });

/** Let promise callbacks run. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

describe('deterministic sampling', () => {
  const ramp: HapticPattern = {
    id: 'ramp',
    priority: 10,
    segments: [
      { ms: 60, strong: 0.2, weak: 0.9, to: { strong: 1, weak: 0.1 } },
      { ms: 35 },
      { ms: 130, strong: 0.7, leftTrigger: 0.4, to: { strong: 0, leftTrigger: 0.4 } },
    ],
    repeat: { count: 2, gapMs: 90 },
  };
  const tap: HapticPattern = { id: 'tap', priority: 20, segments: [{ ms: 40, weak: 1, rightTrigger: 0.5 }], duck: 0.5 };

  /** The same second of play, cut into frames of `dt` seconds, with a second pattern asked for half-way. */
  function run(dts: (i: number) => number): HapticFrame[] {
    const r = rig([ramp, tap], [{ id: 'hum', priority: 5, attackMs: 50, releaseMs: 80, holdMs: 100 }]);
    r.engine.play('ramp');
    let t = 0;
    let tapped = false;
    for (let i = 0; t < 0.999999; i++) {
      const dt = Math.min(dts(i), 1 - t);
      if (!tapped && t >= 0.5 - 1e-9) {
        r.engine.play('tap');
        tapped = true;
      }
      // A level set again every frame, as a caller sets it: the same level whatever the frame rate.
      r.engine.feed('hum', { weak: 0.3 });
      r.engine.update(dt);
      t += dt;
    }
    return r.frames;
  }

  const print = (frames: HapticFrame[]): string => frames.slice(0, 39).map((f) => MOTORS.map((m) => f.levels[m].toFixed(9)).join('/')).join(' ');

  it('gives the same motor levels at 30, 60 and 120 frames a second', () => {
    const at30 = run(() => 1 / 30);
    const at60 = run(() => 1 / 60);
    const at120 = run(() => 1 / 120);
    expect(at30.length).toBeGreaterThanOrEqual(39);
    expect(print(at60)).toBe(print(at30));
    expect(print(at120)).toBe(print(at30));
    // And the run has something in it: both plays of the pattern, the tap over it, and the channel under them.
    expect(at30.some((f) => f.levels.strong > 0.9)).toBe(true);
    expect(at30.some((f) => f.levels.rightTrigger > 0)).toBe(true);
    expect(at30.some((f) => f.levels.leftTrigger > 0)).toBe(true);
    expect(at30[38].levels.weak).toBeCloseTo(0.3, 2);
  });

  it('gives the same levels in frames of one, two or four samples', () => {
    const a = run(() => 0.025);
    const b = run(() => 0.05);
    const c = run(() => 0.1);
    expect(a.length).toBe(40);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(JSON.stringify(c)).toBe(JSON.stringify(a));
  });

  it('is the same run twice over, and reads no clock and no random number', () => {
    const random = vi.spyOn(Math, 'random');
    const now = vi.spyOn(Date, 'now');
    const perf = vi.spyOn(performance, 'now');
    const jitter = (i: number): number => [0.016, 0.021, 0.009, 0.034, 0.0167][i % 5];
    const first = run(jitter);
    const second = run(jitter);
    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
    expect(random).not.toHaveBeenCalled();
    expect(now).not.toHaveBeenCalled();
    expect(perf).not.toHaveBeenCalled();
  });

  it('counts time in whole samples and carries the rest', () => {
    const r = rig([pat('a', 1)]);
    r.engine.update(0.01);
    expect(r.engine.timeMs).toBe(0);
    r.engine.update(0.01);
    expect(r.engine.timeMs).toBe(0);
    r.engine.update(0.01);
    expect(r.engine.timeMs).toBe(25);
    r.engine.update(0.07);
    expect(r.engine.timeMs).toBe(100);
    r.engine.update(0);
    r.engine.update(-1);
    r.engine.update(Number.NaN);
    expect(r.engine.timeMs).toBe(100);
  });

  it('keeps the same clock whether or not anything is listening', () => {
    const quiet = new HapticsEngine({ output: new Recorder() });
    const heard = rig();
    for (const dt of [0.016, 0.016, 0.03, 0.2, 0.011]) {
      quiet.update(dt);
      heard.engine.update(dt);
    }
    expect(quiet.timeMs).toBe(heard.engine.timeMs);
  });
});

describe('patterns', () => {
  it('follows a straight line between a segment\'s two ends', () => {
    const r = rig([{ id: 'fall', priority: 1, segments: [{ ms: 100, strong: 1, to: { strong: 0 } }] }]);
    r.engine.play('fall');
    r.ticks(6);
    // Each sample is the most the motor does inside it: the start of each 25 ms.
    expect(r.trace()).toEqual([1, 0.75, 0.5, 0.25, 0, 0]);
  });

  it('does not lose a pulse shorter than a sample', () => {
    const r = rig([{ id: 'tick', priority: 1, segments: [{ ms: 30 }, { ms: 8, strong: 1 }, { ms: 60 }] }]);
    r.engine.play('tick');
    r.ticks(5);
    expect(r.trace()).toEqual([0, 1, 0, 0, 0]);
  });

  it('leaves out motors a segment does not name, and scales each motor by its own gain', () => {
    const r = rig([{ id: 'p', priority: 1, segments: [{ ms: 50, strong: 0.8, weak: 0.6, leftTrigger: 0.5, rightTrigger: 0.5 }] }]);
    r.engine.play('p', { gain: { strong: 0.5, rightTrigger: 0 } });
    r.ticks(1);
    expect(r.frames[0].levels).toEqual({ strong: 0.4, weak: 0.6, leftTrigger: 0.5, rightTrigger: 0 });
    const one = rig([{ id: 'p', priority: 1, segments: [{ ms: 50, strong: 0.8, weak: 0.6 }] }]);
    one.engine.play('p', { gain: 0.5 });
    one.ticks(1);
    expect(one.frames[0].levels).toEqual({ strong: 0.4, weak: 0.3, leftTrigger: 0, rightTrigger: 0 });
  });

  it('never asks a motor for more than all of it', () => {
    const r = rig([{ id: 'p', priority: 1, segments: [{ ms: 50, strong: 0.9 }] }]);
    r.engine.play('p', { gain: 4 });
    r.ticks(1);
    expect(r.frames[0].levels.strong).toBe(1);
  });

  it('refuses a pattern it has not been given, and one with nothing in it', () => {
    const r = rig();
    expect(r.engine.play('nope')).toEqual({ ok: false, reason: 'unknown-pattern' });
    expect(r.engine.hasPattern('nope')).toBe(false);
    expect(() => r.engine.definePattern({ id: 'empty', priority: 1, segments: [] })).toThrow();
    expect(() => r.engine.definePattern({ id: 'flat', priority: 1, segments: [{ ms: 0, strong: 1 }] })).toThrow();
    expect(r.engine.diagnostics().plays.refused['unknown-pattern']).toBe(1);
  });

  it('plays a repeat the number of times it says, with the rest between', () => {
    const r = rig([{ id: 'beat', priority: 1, segments: [{ ms: 50, strong: 1 }], repeat: { count: 3, gapMs: 50 } }]);
    r.engine.play('beat');
    r.ticks(12);
    expect(r.trace()).toEqual([1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0]);
    expect(r.engine.isPlaying('beat')).toBe(false);
    expect(r.engine.diagnostics().plays.expired).toBe(1);
  });

  it('stops a pattern that repeats for ever after the longest a voice may last', () => {
    const r = rig([{ id: 'forever', priority: 1, segments: [{ ms: 50, strong: 1 }], repeat: { count: Infinity, gapMs: 50 } }]);
    r.engine.play('forever');
    for (let t = 0; t < HAPTICS.maxVoiceMs - 400; t += 400) r.engine.update(0.4);
    expect(r.engine.isPlaying('forever')).toBe(true);
    r.engine.update(0.4);
    r.engine.update(0.4);
    expect(r.engine.isPlaying('forever')).toBe(false);
    expect(r.frames[r.frames.length - 1].levels).toEqual(silent());
  });
});

// ---------------------------------------------------------------------------
// Who is heard
// ---------------------------------------------------------------------------

describe('priority', () => {
  it('mixes by the most any pattern asks of each motor', () => {
    const r = rig([
      { id: 'low', priority: 1, segments: [{ ms: 100, strong: 0.3, weak: 0.6 }] },
      { id: 'high', priority: 5, segments: [{ ms: 100, strong: 0.8, weak: 0.2 }] },
    ]);
    r.engine.play('low');
    r.engine.play('high');
    r.ticks(1);
    expect(r.frames[0].levels).toEqual({ strong: 0.8, weak: 0.6, leftTrigger: 0, rightTrigger: 0 });
  });

  it('ducks everything of lower priority while a ducking pattern plays, and not what is above it', () => {
    const r = rig([
      { id: 'low', priority: 1, segments: [{ ms: 200, weak: 0.8 }] },
      { id: 'mid', priority: 5, segments: [{ ms: 50, strong: 0.5 }], duck: 0.25 },
      { id: 'top', priority: 9, segments: [{ ms: 200, leftTrigger: 0.6 }] },
    ]);
    r.engine.play('low');
    r.engine.play('top');
    r.engine.play('mid');
    r.ticks(4);
    expect(r.trace('weak')).toEqual([0.2, 0.2, 0.8, 0.8]);
    expect(r.trace('strong')).toEqual([0.5, 0.5, 0, 0]);
    expect(r.trace('leftTrigger')).toEqual([0.6, 0.6, 0.6, 0.6]);
  });

  it('does not duck during the rest between two repeats', () => {
    const r = rig([
      { id: 'low', priority: 1, segments: [{ ms: 400, weak: 0.8 }] },
      { id: 'alert', priority: 5, segments: [{ ms: 50, strong: 1 }], repeat: { count: 2, gapMs: 100 }, duck: 0 },
    ]);
    r.engine.play('low');
    r.engine.play('alert');
    r.ticks(8);
    expect(r.trace('weak')).toEqual([0, 0, 0.8, 0.8, 0.8, 0.8, 0, 0]);
    expect(r.trace('strong')).toEqual([1, 1, 0, 0, 0, 0, 1, 1]);
  });

  it('turns a lower pattern away while one that silences the rest is playing', () => {
    const r = rig([pat('low', 1), { id: 'alert', priority: 5, segments: [{ ms: 100, strong: 1 }], duck: 0 }, pat('higher', 9)]);
    expect(r.engine.play('alert').ok).toBe(true);
    expect(r.engine.play('low')).toEqual({ ok: false, reason: 'outranked' });
    // One of higher priority is not turned away.
    expect(r.engine.play('higher').ok).toBe(true);
    r.ticks(4);
    expect(r.engine.play('low').ok).toBe(true);
  });

  it('interrupts lower patterns, or lower and equal ones, as the pattern says', () => {
    const r = rig([
      pat('low', 1, { segments: [{ ms: 400, weak: 0.5 }] }),
      pat('peer', 5, { segments: [{ ms: 400, weak: 0.5 }] }),
      pat('above', 9, { segments: [{ ms: 400, weak: 0.5 }] }),
      pat('cut-lower', 5, { interrupt: 'lower' }),
      pat('cut-equal', 5, { interrupt: 'lower-and-equal' }),
      pat('polite', 5, { interrupt: 'none' }),
    ]);
    for (const id of ['low', 'peer', 'above']) r.engine.play(id);
    r.engine.play('polite');
    expect(['low', 'peer', 'above'].map((id) => r.engine.isPlaying(id))).toEqual([true, true, true]);
    r.engine.play('cut-lower');
    expect(['low', 'peer', 'above'].map((id) => r.engine.isPlaying(id))).toEqual([false, true, true]);
    r.engine.play('cut-equal');
    expect(['low', 'peer', 'above', 'polite', 'cut-lower'].map((id) => r.engine.isPlaying(id))).toEqual([false, false, true, false, false]);
    expect(r.engine.isPlaying('cut-equal')).toBe(true);
    expect(r.engine.diagnostics().plays.interrupted).toBe(4);
  });

  it('cuts an interrupted pattern off at once, with none of it left in the next effect', () => {
    const r = rig([pat('ride', 1, { segments: [{ ms: 400, weak: 0.9 }] }), pat('alert', 9, { segments: [{ ms: 50 }, { ms: 50, strong: 1 }], interrupt: 'lower' })]);
    r.engine.play('ride');
    r.ticks(2);
    r.engine.play('alert');
    r.ticks(4);
    expect(r.trace('weak')).toEqual([0.9, 0.9, 0, 0, 0, 0]);
    expect(r.trace('strong')).toEqual([0, 0, 0, 0, 1, 1]);
    // The silent start of the alert reaches the controller as a stop, not as the tail of the ride.
    expect(r.out.stops).toBe(1);
    expect(r.out.submits.every((s) => s.levels.weak === 0 || s.levels.strong === 0)).toBe(true);
  });

  it('starts over, leaves alone or doubles up when a pattern is asked for again', () => {
    const fall = [{ ms: 100, strong: 1, to: { strong: 0 } }];
    const r = rig([
      { id: 'restart', priority: 1, segments: fall, retrigger: 'restart' },
      { id: 'ignore', priority: 1, segments: fall, retrigger: 'ignore' },
      { id: 'overlap', priority: 1, segments: fall, retrigger: 'overlap' },
      { id: 'default', priority: 1, segments: fall },
    ]);
    const voices = (id: string): number => r.engine.diagnostics().voices.filter((v) => v.pattern === id).length;

    r.engine.play('restart');
    r.ticks(2);
    expect(r.engine.play('restart').ok).toBe(true);
    r.ticks(1);
    expect(voices('restart')).toBe(1);
    expect(r.trace()).toEqual([1, 0.75, 1]);
    r.engine.cancelAll();

    r.engine.play('ignore');
    r.ticks(2);
    expect(r.engine.play('ignore')).toEqual({ ok: false, reason: 'already-playing' });
    r.ticks(1);
    expect(r.trace().slice(3)).toEqual([1, 0.75, 0.5]);
    r.engine.cancelAll();

    r.engine.play('overlap');
    r.ticks(2);
    expect(r.engine.play('overlap').ok).toBe(true);
    expect(voices('overlap')).toBe(2);
    r.engine.cancelAll();

    r.engine.play('default');
    r.engine.play('default');
    expect(voices('default')).toBe(1);
  });

  it('drops a request inside a pattern\'s cooldown, on the engine\'s own clock', () => {
    const r = rig([pat('p', 1, { segments: [{ ms: 25, strong: 1 }], cooldownMs: 200 })]);
    expect(r.engine.play('p').ok).toBe(true);
    r.ticks(7);
    expect(r.engine.play('p')).toEqual({ ok: false, reason: 'cooldown' });
    r.ticks(1);
    expect(r.engine.play('p').ok).toBe(true);
    const plays = r.engine.diagnostics().plays;
    expect(plays.started).toBe(2);
    expect(plays.refused.cooldown).toBe(1);
  });

  it('drops the least important pattern when there are too many, and turns away one less important than all of them', () => {
    const r = rig([pat('crowd', 5, { retrigger: 'overlap', segments: [{ ms: 1000, weak: 0.2 }] }), pat('low', 1), pat('high', 9)]);
    for (let i = 0; i < HAPTICS.maxVoices; i++) expect(r.engine.play('crowd').ok).toBe(true);
    expect(r.engine.play('low')).toEqual({ ok: false, reason: 'capacity' });
    const first = r.engine.diagnostics().voices[0].voice;
    expect(r.engine.play('high').ok).toBe(true);
    const d = r.engine.diagnostics();
    expect(d.voices.length).toBe(HAPTICS.maxVoices);
    // The oldest of the least important is the one that went.
    expect(d.voices.some((v) => v.voice === first)).toBe(false);
    expect(d.plays.evicted).toBe(1);
  });
});

describe('cancelling', () => {
  const long = (id: string, priority = 1): HapticPattern => ({ id, priority, segments: [{ ms: 1000, strong: 0.5 }], retrigger: 'overlap' });

  it('stops one voice, every voice of a pattern, or every voice with a tag', () => {
    const r = rig([long('a'), long('b')]);
    const first = r.engine.play('a', { tag: 'guest-3' });
    r.engine.play('a');
    r.engine.play('b', { tag: 'guest-3' });
    r.engine.play('b', { tag: 'guest-4' });
    expect(first.ok && r.engine.cancel(first.voice)).toBe(true);
    expect(first.ok && r.engine.cancel(first.voice)).toBe(false);
    expect(r.engine.diagnostics().voices.length).toBe(3);
    expect(r.engine.cancelTag('guest-3')).toBe(1);
    expect(r.engine.cancelPattern('b')).toBe(1);
    expect(r.engine.cancelPattern('b')).toBe(0);
    expect(r.engine.diagnostics().voices.map((v) => v.pattern)).toEqual(['a']);
  });

  it('falls silent on the next sample after a cancel, and tells the controller to stop', () => {
    const r = rig([long('a')]);
    r.engine.play('a');
    r.ticks(3);
    expect(r.out.submits.length).toBeGreaterThan(0);
    r.engine.cancelPattern('a');
    r.ticks(1);
    expect(r.frames[3].levels).toEqual(silent());
    expect(r.out.stops).toBe(1);
  });

  it('stops everything at once with cancelAll, channels and cooldowns included', () => {
    const r = rig([{ ...long('a'), cooldownMs: 5000, retrigger: 'restart' }], [{ id: 'hum', priority: 1 }]);
    r.engine.play('a');
    r.engine.feed('hum', { weak: 0.5 });
    r.ticks(2);
    r.engine.cancelAll();
    // Told now, not on the next sample.
    expect(r.out.stops).toBe(1);
    expect(r.engine.current).toEqual(silent());
    expect(r.engine.diagnostics().voices).toEqual([]);
    r.ticks(1);
    expect(r.frames[2].levels).toEqual(silent());
    // A restart is a new run: the cooldown of the old one does not hold it back.
    expect(r.engine.play('a').ok).toBe(true);
    // Nothing was sounding, so nothing more is sent.
    r.engine.cancelAll();
    r.engine.cancelAll();
    expect(r.out.stops).toBe(1);
  });
});

describe('channels', () => {
  it('holds a fed level and falls silent when it stops being fed', () => {
    const r = rig([], [{ id: 'hum', priority: 1, holdMs: 100 }]);
    r.engine.feed('hum', { weak: 0.5 });
    r.ticks(8);
    // The sample it was fed on and the hold after it, then nothing.
    expect(r.trace('weak')).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0, 0, 0]);
  });

  it('follows a level up and down no faster than its attack and release', () => {
    const r = rig([], [{ id: 'hum', priority: 1, attackMs: 50, releaseMs: 100, holdMs: 1000 }]);
    r.engine.feed('hum', { strong: 1 });
    r.ticks(4);
    const up = r.trace();
    expect(up[0]).toBeCloseTo(1 - Math.exp(-0.5), 4);
    expect(up[1]).toBeGreaterThan(up[0]);
    expect(up[3]).toBeLessThan(1);
    r.engine.feed('hum', { strong: 0 });
    r.ticks(40);
    const down = r.trace().slice(4);
    expect(down[0]).toBeCloseTo(up[3] * Math.exp(-0.25), 4);
    for (let i = 1; i < down.length; i++) expect(down[i]).toBeLessThanOrEqual(down[i - 1]);
    // It gets all the way there, not just close.
    expect(down[down.length - 1]).toBe(0);
  });

  it('is stopped at once by quiet, short of its release', () => {
    const r = rig([], [{ id: 'hum', priority: 1, holdMs: 1000 }]);
    r.engine.feed('hum', { weak: 0.5 });
    r.ticks(2);
    r.engine.quiet('hum');
    r.ticks(1);
    expect(r.trace('weak')).toEqual([0.5, 0.5, 0]);
    r.engine.quiet('no-such-channel');
    r.engine.feed('no-such-channel', { weak: 1 });
    r.ticks(1);
    expect(r.frames[3].levels).toEqual(silent());
  });

  it('is ducked by a pattern above it and ducks what is below it', () => {
    const r = rig(
      [pat('tick', 1, { segments: [{ ms: 200, weak: 0.8 }] }), pat('alert', 9, { segments: [{ ms: 50, strong: 1 }], duck: 0 })],
      [{ id: 'roar', priority: 5, duck: 0.5, holdMs: 1000 }],
    );
    r.engine.play('tick');
    r.ticks(1);
    r.engine.feed('roar', { strong: 0.6 });
    r.ticks(1);
    r.engine.play('alert');
    r.ticks(3);
    expect(r.trace('weak')).toEqual([0.8, 0.4, 0, 0, 0.4]);
    expect(r.trace('strong')).toEqual([0, 0.6, 1, 1, 0.6]);
  });

  it('keeps a fed level between 0 and 1', () => {
    const r = rig([], [{ id: 'hum', priority: 1 }]);
    r.engine.feed('hum', { strong: 7, weak: -3 });
    r.ticks(1);
    expect(r.frames[0].levels).toEqual({ strong: 1, weak: 0, leftTrigger: 0, rightTrigger: 0 });
  });
});

describe('switches', () => {
  it('drops everything when switched off, and turns every request away until it is on again', () => {
    const r = rig([pat('p', 1, { segments: [{ ms: 500, strong: 0.5 }] })], [{ id: 'hum', priority: 1 }]);
    r.engine.play('p');
    r.ticks(2);
    r.engine.setEnabled(false);
    expect(r.out.stops).toBe(1);
    expect(r.engine.active).toBe(false);
    expect(r.engine.play('p')).toEqual({ ok: false, reason: 'disabled' });
    r.engine.feed('hum', { weak: 1 });
    r.ticks(2);
    expect(r.frames.slice(2).every((f) => MOTORS.every((m) => f.levels[m] === 0))).toBe(true);
    expect(r.out.submits.length).toBe(1);
    expect(r.engine.diagnostics().status).toBe('off');
    r.engine.setEnabled(true);
    // What was playing does not come back.
    r.ticks(1);
    expect(r.frames[4].levels).toEqual(silent());
    expect(r.engine.play('p').ok).toBe(true);
  });

  it('is silent while suspended, with patterns running out underneath', () => {
    const r = rig([{ id: 'fall', priority: 1, segments: [{ ms: 200, strong: 1, to: { strong: 0 } }] }]);
    r.engine.play('fall');
    r.ticks(2);
    r.engine.setSuspended(true);
    expect(r.out.stops).toBe(1);
    expect(r.engine.diagnostics().status).toBe('suspended');
    r.ticks(2);
    r.engine.setSuspended(false);
    r.ticks(2);
    // It picks up where the pattern has got to, not where it left off.
    expect(r.trace()).toEqual([1, 0.875, 0, 0, 0.5, 0.375]);
    expect(r.out.submits.every((s) => s.nowMs <= 50 || s.nowMs > 100)).toBe(true);
  });

  it('scales everything by the master level', () => {
    const r = rig([pat('p', 1, { segments: [{ ms: 100, strong: 0.8, weak: 0.4 }] })]);
    r.engine.setIntensity(0.5);
    r.engine.play('p');
    r.ticks(1);
    r.engine.setIntensity(9);
    r.ticks(1);
    r.engine.setIntensity(0);
    r.ticks(1);
    expect(r.trace('strong')).toEqual([0.4, 0.8, 0]);
    expect(r.engine.diagnostics().intensity).toBe(0);
  });

  it('drops what was playing after a frame so long the page cannot have been running', () => {
    const r = rig([pat('p', 1, { segments: [{ ms: 5000, strong: 0.5 }] })]);
    r.engine.play('p');
    r.ticks(2);
    r.engine.update(HAPTICS.stallMs / 1000 + 0.1);
    expect(r.engine.isPlaying('p')).toBe(false);
    expect(r.frames.length).toBe(3);
    expect(r.frames[2].levels).toEqual(silent());
    expect(r.out.stops).toBe(1);
    expect(r.engine.diagnostics().plays.stalls).toBe(1);
  });

  it('passes the controller to use on to the output', () => {
    const r = rig();
    r.engine.setTarget(2);
    expect(r.out.target).toBe(2);
    r.engine.setTarget(null);
    expect(r.out.target).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// What is sent
// ---------------------------------------------------------------------------

describe('what the controller is sent', () => {
  it('sends a steady level once and then renews it before the last effect runs out', () => {
    const r = rig([pat('p', 1, { segments: [{ ms: 400, strong: 0.5 }] })]);
    r.engine.play('p');
    r.ticks(16);
    const times = r.out.submits.map((s) => s.nowMs);
    expect(times).toEqual([25, 100, 175, 250, 325, 400]);
    expect(r.out.submits.every((s) => s.durationMs === HAPTICS.effectMs && s.levels.strong === 0.5)).toBe(true);
    // Every effect outlasts the wait for the next one.
    expect(HAPTICS.effectMs).toBeGreaterThan(HAPTICS.refreshMs + P);
  });

  it('sends a change at once, and not one too small to feel', () => {
    const r = rig([], [{ id: 'hum', priority: 1, holdMs: 10000 }]);
    r.engine.feed('hum', { strong: 0.5 });
    r.ticks(1);
    r.engine.feed('hum', { strong: 0.5 + HAPTICS.epsilon / 2 });
    r.ticks(1);
    expect(r.out.submits.length).toBe(1);
    r.engine.feed('hum', { strong: 0.7 });
    r.ticks(1);
    expect(r.out.submits.length).toBe(2);
    expect(r.out.submits[1].levels.strong).toBeCloseTo(0.7, 6);
  });

  it('stops the controller once when everything has gone quiet, and sends nothing while it stays quiet', () => {
    const r = rig([pat('p', 1, { segments: [{ ms: 50, strong: 0.5 }] })]);
    r.ticks(4);
    expect(r.out.submits.length + r.out.stops).toBe(0);
    r.engine.play('p');
    r.ticks(10);
    expect(r.out.submits.length).toBe(1);
    expect(r.out.stops).toBe(1);
  });

  it('still sends a short pulse that began and ended inside one slow frame', () => {
    const r = rig([pat('tap', 1, { segments: [{ ms: 25, weak: 0.9 }] })]);
    r.engine.play('tap');
    r.engine.update(0.1);
    expect(r.frames.length).toBe(4);
    expect(r.out.submits.length).toBe(1);
    expect(r.out.submits[0].levels.weak).toBe(0.9);
    r.engine.update(0.1);
    expect(r.out.stops).toBe(1);
  });

  it('sends at most one effect a frame, however long the frame', () => {
    const r = rig([{ id: 'busy', priority: 1, segments: [{ ms: 25, strong: 1 }, { ms: 25, strong: 0.2 }, { ms: 25, strong: 0.8 }, { ms: 25, strong: 0.4 }], repeat: { count: 4, gapMs: 0 } }]);
    r.engine.play('busy');
    for (let i = 0; i < 4; i++) r.engine.update(0.1);
    expect(r.out.submits.length).toBe(4);
    expect(r.out.submits.every((s) => s.levels.strong === 1)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// The Gamepad API
// ---------------------------------------------------------------------------

type Answer = 'complete' | 'preempted' | Error | 'throw';

interface FakePad extends GamepadLike {
  calls: { type: string; params: Record<string, number> }[];
  resets: number;
  pulses: [number, number][];
  /** What the next calls answer, by effect type. */
  answer: Partial<Record<string, Answer>>;
}

function fakePad(options: { index?: number; id?: string; effects?: unknown; type?: unknown; reset?: boolean; actuator?: boolean; pulse?: boolean; connected?: boolean } = {}): FakePad {
  const pad: FakePad = {
    index: options.index ?? 0,
    id: options.id ?? 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',
    connected: options.connected ?? true,
    calls: [],
    resets: 0,
    pulses: [],
    answer: {},
  };
  const respond = (type: string): Promise<string> => {
    const a = pad.answer[type] ?? 'complete';
    if (a === 'throw') throw new TypeError('Illegal invocation');
    return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
  };
  if (options.actuator ?? true) {
    const actuator: Record<string, unknown> = {
      playEffect: (type: string, params: Record<string, number>) => {
        pad.calls.push({ type, params: { ...params } });
        return respond(type);
      },
    };
    if (options.reset ?? true) {
      actuator.reset = () => {
        pad.resets++;
        return Promise.resolve('complete');
      };
    }
    if (options.effects !== undefined) actuator.effects = options.effects;
    if (options.type !== undefined) actuator.type = options.type;
    (pad as { vibrationActuator?: unknown }).vibrationActuator = actuator;
  }
  if (options.pulse) {
    (pad as { hapticActuators?: unknown }).hapticActuators = [
      {
        pulse: (value: number, ms: number) => {
          pad.pulses.push([value, ms]);
          return respond('pulse');
        },
      },
    ];
  }
  return pad;
}

const XBOX = { effects: ['dual-rumble', 'trigger-rumble'] };
const notSupported = (): Error => Object.assign(new Error('The effect is not supported'), { name: 'NotSupportedError' });
const host = (...pads: (GamepadLike | null)[]): { getGamepads(): (GamepadLike | null)[] } => ({ getGamepads: () => pads });
const levels = (l: Partial<HapticLevels>): HapticLevels => ({ ...silent(), ...l });

describe('finding what a controller can do', () => {
  it('goes by the effects the browser lists', () => {
    const s = detectActuator(fakePad(XBOX));
    expect(s).toMatchObject({ api: 'playEffect', dualRumble: true, triggerRumble: true, via: 'effects', note: '' });
    expect(s.effects).toEqual(['dual-rumble', 'trigger-rumble']);
    expect(detectActuator(fakePad({ effects: ['dual-rumble'] }))).toMatchObject({ api: 'playEffect', dualRumble: true, triggerRumble: false, via: 'effects' });
    expect(detectActuator(fakePad({ effects: ['trigger-rumble'] }))).toMatchObject({ api: 'playEffect', dualRumble: false, triggerRumble: true });
  });

  it('takes a controller that lists no rumble effect at its word', () => {
    const s = detectActuator(fakePad({ effects: [] }));
    expect(s.api).toBe('none');
    expect(s.note).toMatch(/lists no rumble effect/);
    expect(detectActuator(fakePad({ effects: ['something-new', 7] })).api).toBe('none');
  });

  it('falls back to the older type field, and then to the method alone', () => {
    expect(detectActuator(fakePad({ type: 'dual-rumble' }))).toMatchObject({ api: 'playEffect', dualRumble: true, triggerRumble: false, via: 'type' });
    const other = detectActuator(fakePad({ type: 'vibration' }));
    expect(other.api).toBe('none');
    expect(other.note).toMatch(/vibration/);
    const bare = detectActuator(fakePad());
    expect(bare).toMatchObject({ api: 'playEffect', dualRumble: true, triggerRumble: false, via: 'playEffect' });
    expect(bare.note).toMatch(/assumed/);
  });

  it('uses the pulse call where that is all there is', () => {
    expect(detectActuator(fakePad({ actuator: false, pulse: true }))).toMatchObject({ api: 'pulse', dualRumble: false, triggerRumble: false, via: 'pulse' });
    // The standard call is preferred when a controller has both.
    expect(detectActuator(fakePad({ ...XBOX, pulse: true })).api).toBe('playEffect');
    // An actuator that lists nothing playable still leaves the pulse call.
    expect(detectActuator(fakePad({ effects: [], pulse: true })).api).toBe('pulse');
  });

  it('reports nothing where there is nothing, and never throws', () => {
    expect(detectActuator(null).api).toBe('none');
    expect(detectActuator(undefined).api).toBe('none');
    expect(detectActuator(fakePad({ actuator: false }))).toMatchObject({ api: 'none', via: 'none' });
    const odd: GamepadLike[] = [
      { index: 0, id: 'a', connected: true, vibrationActuator: null },
      { index: 0, id: 'b', connected: true, vibrationActuator: {} },
      { index: 0, id: 'c', connected: true, vibrationActuator: { playEffect: 'yes' } },
      { index: 0, id: 'd', connected: true, hapticActuators: [] },
      { index: 0, id: 'e', connected: true, hapticActuators: [null, {}] },
      { index: 0, id: 'f', connected: true, hapticActuators: 'no' },
    ];
    for (const pad of odd) expect(detectActuator(pad).api).toBe('none');
  });

  it('does not go by the name of the controller', () => {
    const named = detectActuator(fakePad({ id: 'Xbox Wireless Controller', actuator: false }));
    const unnamed = detectActuator(fakePad({ id: 'Some pad nobody has heard of', ...XBOX }));
    expect(named.api).toBe('none');
    expect(unnamed.triggerRumble).toBe(true);
  });

  it('finds no Gamepad API where the page has none', () => {
    vi.stubGlobal('navigator', {});
    expect(browserGamepads()).toBeNull();
    const pad = fakePad(XBOX);
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });
    expect(browserGamepads()?.getGamepads()?.[0]).toBe(pad);
  });
});

describe('GamepadRumble', () => {
  it('plays the grips alone as dual-rumble, and the triggers with them as trigger-rumble', async () => {
    const pad = fakePad(XBOX);
    const out = new GamepadRumble(host(pad));
    out.submit(levels({ strong: 0.5, weak: 0.25 }), 150, 0);
    out.submit(levels({ strong: 0.5, weak: 0.25, rightTrigger: 0.4 }), 150, 25);
    expect(pad.calls).toEqual([
      { type: 'dual-rumble', params: { startDelay: 0, duration: 150, strongMagnitude: 0.5, weakMagnitude: 0.25 } },
      { type: 'trigger-rumble', params: { startDelay: 0, duration: 150, strongMagnitude: 0.5, weakMagnitude: 0.25, leftTrigger: 0, rightTrigger: 0.4 } },
    ]);
    await settle();
    const d = out.diagnostics();
    expect(d.acceptance).toBe('accepted');
    expect(d.calls).toMatchObject({ sent: 2, completed: 2, refused: 0, pending: 0 });
    expect(d.lastCommand).toMatchObject({ effect: 'trigger-rumble', durationMs: 150 });
    expect(d.target).toEqual({ index: 0, id: pad.id });
  });

  it('folds the triggers into the light motor on a controller without trigger motors', () => {
    const pad = fakePad({ effects: ['dual-rumble'] });
    const out = new GamepadRumble(host(pad));
    out.submit(levels({ strong: 0.2, weak: 0.1, leftTrigger: 0.5 }), 150, 0);
    out.submit(levels({ weak: 0.9, leftTrigger: 0.5 }), 150, 25);
    expect(pad.calls.map((c) => c.type)).toEqual(['dual-rumble', 'dual-rumble']);
    expect(pad.calls[0].params.weakMagnitude).toBeCloseTo(0.5 * HAPTICS.triggerFold, 6);
    expect(pad.calls[0].params.strongMagnitude).toBe(0.2);
    expect(pad.calls[0].params).not.toHaveProperty('leftTrigger');
    // Never quieter than what the light motor was asked for itself.
    expect(pad.calls[1].params.weakMagnitude).toBe(0.9);
  });

  it('plays the most any motor is asked for through the one-motor pulse call', async () => {
    const pad = fakePad({ actuator: false, pulse: true });
    const out = new GamepadRumble(host(pad));
    out.submit(levels({ strong: 0.3, weak: 0.7 }), 150, 0);
    expect(pad.pulses).toEqual([[0.7, 150]]);
    await settle();
    expect(out.diagnostics()).toMatchObject({ acceptance: 'accepted', support: { api: 'pulse' } });
    out.stop();
    expect(pad.pulses[1]).toEqual([0, 1]);
  });

  it('keeps magnitudes and durations inside what the browser accepts', () => {
    const pad = fakePad(XBOX);
    const out = new GamepadRumble(host(pad));
    out.submit(levels({ strong: 3, weak: -1, leftTrigger: 0.123456 }), 0.2, 0);
    const p = pad.calls[0].params;
    expect(p).toEqual({ startDelay: 0, duration: 1, strongMagnitude: 1, weakMagnitude: 0, leftTrigger: 0.12, rightTrigger: 0 });
  });

  it('counts what the browser answered: played out, replaced by the next, or refused', async () => {
    const pad = fakePad(XBOX);
    const out = new GamepadRumble(host(pad));
    pad.answer['dual-rumble'] = 'preempted';
    out.submit(levels({ strong: 0.5 }), 150, 0);
    expect(out.diagnostics().calls.pending).toBe(1);
    expect(out.diagnostics().acceptance).toBe('untested');
    await settle();
    pad.answer['dual-rumble'] = 'complete';
    out.submit(levels({ strong: 0.5 }), 150, 25);
    await settle();
    pad.answer['dual-rumble'] = notSupported();
    out.submit(levels({ strong: 0.5 }), 150, 50);
    await settle();
    const d = out.diagnostics();
    expect(d.calls).toEqual({ sent: 3, completed: 1, preempted: 1, refused: 1, resets: 0, pending: 0 });
    expect(d.acceptance).toBe('refused');
    expect(d.lastError).toBe('NotSupportedError: The effect is not supported');
    // And taken again the next time it works.
    pad.answer['dual-rumble'] = 'complete';
    out.submit(levels({ strong: 0.5 }), 150, 75);
    await settle();
    expect(out.diagnostics().acceptance).toBe('accepted');
  });

  it('treats a call that throws as a refusal, and lets nothing escape', async () => {
    const pad = fakePad(XBOX);
    pad.answer['dual-rumble'] = 'throw';
    const out = new GamepadRumble(host(pad));
    expect(() => out.submit(levels({ strong: 0.5 }), 150, 0)).not.toThrow();
    await settle();
    expect(out.diagnostics()).toMatchObject({ acceptance: 'refused', lastError: 'TypeError: Illegal invocation', calls: { refused: 1, pending: 0 } });
  });

  it('gives up on trigger motors that are listed and then refused, and carries on with the grips', async () => {
    const pad = fakePad(XBOX);
    pad.answer['trigger-rumble'] = notSupported();
    const out = new GamepadRumble(host(pad));
    out.submit(levels({ strong: 0.4, rightTrigger: 0.5 }), 150, 0);
    await settle();
    expect(out.diagnostics().triggersDemoted).toBe(true);
    out.submit(levels({ strong: 0.4, rightTrigger: 0.5 }), 150, 25);
    await settle();
    expect(pad.calls.map((c) => c.type)).toEqual(['trigger-rumble', 'dual-rumble']);
    expect(pad.calls[1].params.weakMagnitude).toBeCloseTo(0.5 * HAPTICS.triggerFold, 6);
    expect(out.diagnostics()).toMatchObject({ acceptance: 'accepted', triggersDemoted: true });
  });

  it('leaves a controller alone for a while after it has refused over and over', async () => {
    const pad = fakePad({ effects: ['dual-rumble'] });
    pad.answer['dual-rumble'] = notSupported();
    const out = new GamepadRumble(host(pad));
    for (let i = 0; i < HAPTICS.rejectLimit; i++) {
      out.submit(levels({ strong: 0.5 }), 150, i * 25);
      await settle();
    }
    expect(pad.calls.length).toBe(HAPTICS.rejectLimit);
    const from = HAPTICS.rejectLimit * 25;
    out.submit(levels({ strong: 0.5 }), 150, from);
    out.submit(levels({ strong: 0.5 }), 150, from + HAPTICS.backoffMs - 25);
    expect(pad.calls.length).toBe(HAPTICS.rejectLimit);
    expect(out.diagnostics().skipped.backoff).toBe(2);
    // One more try once the wait is over, and straight back to waiting when that is refused too.
    out.submit(levels({ strong: 0.5 }), 150, from + HAPTICS.backoffMs);
    await settle();
    expect(pad.calls.length).toBe(HAPTICS.rejectLimit + 1);
    out.submit(levels({ strong: 0.5 }), 150, from + HAPTICS.backoffMs + 25);
    expect(pad.calls.length).toBe(HAPTICS.rejectLimit + 1);
    // A controller that starts taking effects is driven normally again.
    pad.answer['dual-rumble'] = 'complete';
    out.submit(levels({ strong: 0.5 }), 150, from + 3 * HAPTICS.backoffMs);
    await settle();
    out.submit(levels({ strong: 0.5 }), 150, from + 3 * HAPTICS.backoffMs + 25);
    expect(pad.calls.length).toBe(HAPTICS.rejectLimit + 3);
    expect(out.diagnostics().acceptance).toBe('accepted');
  });

  it('stops with reset, once, and only if something was playing', () => {
    const pad = fakePad(XBOX);
    const out = new GamepadRumble(host(pad));
    out.stop();
    expect(pad.resets).toBe(0);
    out.submit(levels({ strong: 0.5 }), 150, 0);
    out.stop();
    out.stop();
    expect(pad.resets).toBe(1);
    expect(out.diagnostics().calls.resets).toBe(1);
    expect(out.diagnostics().lastCommand?.effect).toBe('reset');
  });

  it('stops with a silent effect where there is no reset', () => {
    const pad = fakePad({ type: 'dual-rumble', reset: false });
    const out = new GamepadRumble(host(pad));
    out.submit(levels({ strong: 0.5 }), 150, 0);
    out.stop();
    expect(pad.calls[1]).toEqual({ type: 'dual-rumble', params: { startDelay: 0, duration: 1, strongMagnitude: 0, weakMagnitude: 0 } });
  });

  it('does nothing, and says why, where there is no Gamepad API', async () => {
    const out = new GamepadRumble(null);
    expect(() => {
      out.submit(levels({ strong: 1 }), 150, 0);
      out.stop();
    }).not.toThrow();
    const d = out.diagnostics();
    expect(d).toMatchObject({ gamepadApi: false, connected: 0, target: null, acceptance: 'untested', support: { api: 'none' } });
    expect(d.support.note).toMatch(/no Gamepad API/);
    expect(d.skipped.noController).toBe(1);
    const t = await out.test();
    expect(t.ok).toBe(false);
    expect(t.detail).toMatch(/no Gamepad API/);
  });

  it('does nothing with no controller connected, and tells the player to press a button', async () => {
    const out = new GamepadRumble(host(null, null, null, null));
    out.submit(levels({ strong: 1 }), 150, 0);
    expect(out.diagnostics()).toMatchObject({ gamepadApi: true, connected: 0, skipped: { noController: 1 } });
    const t = await out.test();
    expect(t.ok).toBe(false);
    expect(t.detail).toMatch(/Press a button/);
  });

  it('does nothing with a controller that has no motors', async () => {
    const pad = fakePad({ actuator: false, id: 'Flight stick' });
    const out = new GamepadRumble(host(pad));
    out.submit(levels({ strong: 1 }), 150, 0);
    const d = out.diagnostics();
    expect(d).toMatchObject({ connected: 1, support: { api: 'none' }, skipped: { noActuator: 1 }, target: { index: 0, id: 'Flight stick' } });
    expect((await out.test()).ok).toBe(false);
  });

  it('ignores a controller that has been unplugged, and survives the browser refusing to list them', () => {
    const gone = fakePad({ ...XBOX, connected: false });
    const out = new GamepadRumble(host(gone));
    out.submit(levels({ strong: 1 }), 150, 0);
    expect(gone.calls.length).toBe(0);
    expect(out.diagnostics().connected).toBe(0);

    const blocked = new GamepadRumble({
      getGamepads: () => {
        throw Object.assign(new Error('Access to the feature "gamepad" is disallowed by permissions policy'), { name: 'SecurityError' });
      },
    });
    expect(() => blocked.submit(levels({ strong: 1 }), 150, 0)).not.toThrow();
    expect(blocked.diagnostics().lastError).toMatch(/^SecurityError/);
    const empty = new GamepadRumble({ getGamepads: () => null });
    expect(() => empty.submit(levels({ strong: 1 }), 150, 0)).not.toThrow();
  });

  it('passes over a controller without motors for one that has them, unless told which to use', () => {
    const stick = fakePad({ index: 0, actuator: false, id: 'Flight stick' });
    const xbox = fakePad({ index: 1, ...XBOX });
    const second = fakePad({ index: 2, ...XBOX, id: 'Second pad' });
    const out = new GamepadRumble(host(stick, xbox, second));
    out.submit(levels({ strong: 0.5 }), 150, 0);
    expect(xbox.calls.length).toBe(1);
    expect(out.diagnostics()).toMatchObject({ connected: 3, target: { index: 1 } });

    out.setTarget(2);
    // The one that was rumbling is stopped before the other is driven.
    expect(xbox.resets).toBe(1);
    out.submit(levels({ strong: 0.5 }), 150, 25);
    expect(second.calls.length).toBe(1);
    expect(xbox.calls.length).toBe(1);

    out.setTarget(0);
    out.submit(levels({ strong: 0.5 }), 150, 50);
    expect(out.diagnostics()).toMatchObject({ target: { index: 0 }, support: { api: 'none' }, skipped: { noActuator: 1 } });
    expect(xbox.calls.length + second.calls.length).toBe(2);
  });

  it('reads the controller again every time, as a browser hands out a new snapshot each frame', () => {
    const first = fakePad(XBOX);
    const later = fakePad(XBOX);
    let current: FakePad | null = null;
    const out = new GamepadRumble({ getGamepads: () => [current] });
    out.submit(levels({ strong: 0.5 }), 150, 0);
    expect(out.diagnostics().skipped.noController).toBe(1);
    current = first;
    out.submit(levels({ strong: 0.5 }), 150, 25);
    current = later;
    out.submit(levels({ strong: 0.5 }), 150, 50);
    expect(first.calls.length).toBe(1);
    expect(later.calls.length).toBe(1);
    current = null;
    out.stop();
    expect(first.resets + later.resets).toBe(0);
  });

  it('plays one short test pulse and answers with what the browser said', async () => {
    const pad = fakePad(XBOX);
    const out = new GamepadRumble(host(pad));
    const ok = await out.test();
    expect(ok).toMatchObject({ ok: true, detail: 'complete', support: { triggerRumble: true } });
    expect(pad.calls[0]).toEqual({ type: 'dual-rumble', params: { startDelay: 0, duration: HAPTICS.testMs, strongMagnitude: HAPTICS.testLevel, weakMagnitude: HAPTICS.testLevel } });
    pad.answer['dual-rumble'] = notSupported();
    const refused = await out.test();
    expect(refused.ok).toBe(false);
    expect(refused.detail).toMatch(/NotSupportedError/);
  });
});

describe('the engine on a controller', () => {
  const alert: HapticPattern = { id: 'alert', priority: 9, segments: [{ ms: 100, strong: 0.8 }, { ms: 50 }, { ms: 100, strong: 0.8, rightTrigger: 0.5 }] };

  it('plays a pattern as a run of short effects and resets when it is over', async () => {
    const pad = fakePad(XBOX);
    const engine = new HapticsEngine({ output: new GamepadRumble(host(pad)) });
    engine.definePattern(alert);
    engine.play('alert');
    for (let i = 0; i < 24; i++) engine.update(1 / 60);
    await settle();
    expect(pad.calls.length).toBeGreaterThanOrEqual(2);
    expect(pad.calls.every((c) => c.params.duration === HAPTICS.effectMs)).toBe(true);
    expect(pad.calls[0]).toMatchObject({ type: 'dual-rumble', params: { strongMagnitude: 0.8 } });
    expect(pad.calls.some((c) => c.type === 'trigger-rumble' && c.params.rightTrigger === 0.5)).toBe(true);
    // Once for the rest in the middle and once at the end.
    expect(pad.resets).toBe(2);
    const d = engine.diagnostics();
    expect(d.status).toBe('ready');
    expect(d.acceptance).toBe('accepted');
    expect(d.summary).toMatch(/grips and triggers/);
    expect(d.calls.sent).toBe(pad.calls.length);
  });

  it('says in one line why there is no rumble', async () => {
    const line = (output: HapticOutput): { status: string; summary: string } => {
      const engine = new HapticsEngine({ output });
      engine.definePattern(alert);
      engine.play('alert');
      engine.update(0.05);
      const d = engine.diagnostics();
      return { status: d.status, summary: d.summary };
    };
    expect(line(new GamepadRumble(null)).status).toBe('no-gamepad-api');
    expect(line(new GamepadRumble(null)).summary).toMatch(/Sound and screen cues are unchanged/);
    expect(line(new GamepadRumble(host(null))).status).toBe('no-controller');
    expect(line(new GamepadRumble(host(fakePad({ actuator: false })))).status).toBe('no-actuator');
    expect(line(new GamepadRumble(host(fakePad({ actuator: false })))).summary).toMatch(/no rumble/);
    expect(line(new GamepadRumble(host(fakePad({ effects: ['dual-rumble'] })))).summary).toMatch(/rumble on the grips, not tried yet/);
    expect(line(new GamepadRumble(host(fakePad({ actuator: false, pulse: true })))).summary).toMatch(/one motor/);

    const pad = fakePad(XBOX);
    pad.answer['dual-rumble'] = notSupported();
    const engine = new HapticsEngine({ output: new GamepadRumble(host(pad)) });
    engine.definePattern(alert);
    engine.play('alert');
    engine.update(0.05);
    await settle();
    expect(engine.diagnostics().status).toBe('refused');
    expect(engine.diagnostics().summary).toMatch(/refused.*NotSupportedError/);
  });

  it('plays the same patterns with nowhere to send them: no controller is not an error', () => {
    const engine = new HapticsEngine({ output: new GamepadRumble(null) });
    engine.definePattern(alert);
    expect(engine.play('alert').ok).toBe(true);
    expect(() => {
      for (let i = 0; i < 30; i++) engine.update(1 / 60);
      engine.cancelAll();
      engine.dispose();
    }).not.toThrow();
    expect(engine.isPlaying('alert')).toBe(false);
  });

  it('defaults to the page\'s own Gamepad API, and to nothing where there is none', async () => {
    vi.stubGlobal('navigator', {});
    const none = new HapticsEngine();
    expect(none.diagnostics().status).toBe('no-gamepad-api');
    expect((await none.test()).ok).toBe(false);

    const pad = fakePad(XBOX);
    vi.stubGlobal('navigator', { getGamepads: () => [pad] });
    const engine = new HapticsEngine();
    engine.definePattern(alert);
    engine.play('alert');
    engine.update(0.05);
    expect(pad.calls.length).toBe(1);
    expect((await engine.test()).ok).toBe(true);
  });

  it('answers a test with a reason when the output cannot be tested', async () => {
    const out: HapticOutput = { submit: () => {}, stop: () => {}, diagnostics: () => new Recorder().diagnostics() };
    const t = await new HapticsEngine({ output: out }).test();
    expect(t.ok).toBe(false);
    expect(t.detail).toMatch(/cannot be tested/);
  });
});
