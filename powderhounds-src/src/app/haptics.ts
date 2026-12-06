// Controller rumble. One engine owns every motor on the controller: the game asks for a named pattern or
// feeds a continuous level, and the engine decides what the motors do, by priority.
//
// The Gamepad API plays one effect at a time per controller, and a new effect replaces the last. So nothing
// here hands a pattern to the browser. The engine mixes everything that is sounding into one level per motor
// on a fixed clock, and sends the browser short effects of that level, renewed while it lasts. Each effect is
// short enough that a page which stops running stops rumbling by itself.
//
// Nothing here reads a wall clock or a random number: time is what `update` is given, cut into samples of a
// fixed length, so the same calls give the same motor levels at any frame rate.
//
// Every cue this drives also has a sound and something on the screen. Rumble adds to them and replaces
// neither, so a controller with no motors, or a browser with no way to drive them, loses nothing.

/** The four motors of an Xbox controller. `strong` is the heavy low motor in the left grip, `weak` the light high one in the right. */
export interface HapticLevels {
  strong: number;
  weak: number;
  leftTrigger: number;
  rightTrigger: number;
}

export type HapticMotor = keyof HapticLevels;

export const MOTORS: readonly HapticMotor[] = ['strong', 'weak', 'leftTrigger', 'rightTrigger'];

export const silent = (): HapticLevels => ({ strong: 0, weak: 0, leftTrigger: 0, rightTrigger: 0 });

/** One stretch of a pattern: levels held for `ms`, or run in a straight line to `to` by the end of it. Motors left out are still. */
export interface HapticSegment extends Partial<HapticLevels> {
  ms: number;
  to?: Partial<HapticLevels>;
}

export interface HapticPattern {
  id: string;
  /** Higher wins. It decides who is ducked, who is interrupted and who is dropped when there are too many. */
  priority: number;
  segments: readonly HapticSegment[];
  /** How many times it plays in all, and the rest between. `Infinity` plays until cancelled, or until `HAPTICS.maxVoiceMs`. */
  repeat?: { count: number; gapMs: number };
  /** What starting it does to patterns already playing: nothing, or stop the ones of lower (or lower and equal) priority. */
  interrupt?: 'none' | 'lower' | 'lower-and-equal';
  /**
   * 0..1: while it plays, everything of lower priority is scaled by this. 1 mixes freely; 0 silences the rest, and
   * turns away any lower pattern asked for meanwhile.
   */
  duck?: number;
  /** Asked for again while it is still playing: start over, leave the one playing alone, or play both. */
  retrigger?: 'restart' | 'ignore' | 'overlap';
  /** Shortest time between two starts. A request inside it is dropped. */
  cooldownMs?: number;
}

/** A level the game sets and keeps setting: the feel of a carve, the roar of a slide. It falls silent when it stops being fed. */
export interface HapticChannel {
  id: string;
  priority: number;
  duck?: number;
  /** Without a new level for this long, the channel is taken to be over. */
  holdMs?: number;
  /** How quickly the motors follow a level going up, and coming down. 0 follows at once. */
  attackMs?: number;
  releaseMs?: number;
}

export interface PlayOptions {
  /** One gain for every motor, or one for each. Motors left out are 1. */
  gain?: number | Partial<HapticLevels>;
  /** A label of the caller's own, for `cancelTag`. */
  tag?: string;
}

export type PlayRefusal = 'unknown-pattern' | 'disabled' | 'cooldown' | 'already-playing' | 'outranked' | 'capacity';

export type PlayResult = { ok: true; voice: number } | { ok: false; reason: PlayRefusal };

/** Tunable. Times are milliseconds. */
export const HAPTICS = {
  /** The engine's clock: one mixed level per motor every this long. */
  sampleMs: 25,
  /** Never more than one effect sent to the controller in this long. */
  minCommandMs: 25,
  /** How long each effect sent is asked to last. A page that stops running is silent this long after. */
  effectMs: 150,
  /** A level that has not changed is sent again after this long, so it carries on past the end of the last effect. */
  refreshMs: 75,
  /** A motor has to move this far for the change to be worth an effect of its own. */
  epsilon: 0.03,
  /** Patterns playing at once. One more drops the least important of them. */
  maxVoices: 8,
  /** A pattern that repeats for ever is stopped after this long all the same. */
  maxVoiceMs: 30000,
  /** A frame longer than this is a page that was not running: whatever was playing is dropped. */
  stallMs: 500,
  /** A channel with no `holdMs` of its own. */
  holdMs: 250,
  /** Refusals in a row after which the controller is left alone for `backoffMs`. */
  rejectLimit: 3,
  backoffMs: 5000,
  /** Without trigger motors, this share of what the triggers would have played goes to the light motor. */
  triggerFold: 0.6,
  /** The pulse `test()` plays. */
  testMs: 180,
  testLevel: 0.5,
} as const;

// ---------------------------------------------------------------------------
// The controller
// ---------------------------------------------------------------------------

/** What is read off a `Gamepad`. Declared here because browsers differ on which of the last two exist. */
export interface GamepadLike {
  readonly index: number;
  readonly id: string;
  readonly connected: boolean;
  readonly vibrationActuator?: unknown;
  readonly hapticActuators?: unknown;
}

/** Where controllers come from. In a browser, `navigator.getGamepads`. */
export interface GamepadHost {
  getGamepads(): ArrayLike<GamepadLike | null> | null;
}

export interface ActuatorSupport {
  /** Which call drives it: the standard `vibrationActuator.playEffect`, the older `hapticActuators[0].pulse`, or nothing. */
  api: 'playEffect' | 'pulse' | 'none';
  dualRumble: boolean;
  triggerRumble: boolean;
  /** The effect types the browser lists for this controller, where it lists them. */
  effects: readonly string[];
  /** Which test decided it. `playEffect` means the method exists and nothing says what it can play. */
  via: 'effects' | 'type' | 'playEffect' | 'pulse' | 'none';
  /** Why there is no rumble, or what was assumed. Empty when the browser said outright. */
  note: string;
}

const NO_SUPPORT = (note: string): ActuatorSupport => ({ api: 'none', dualRumble: false, triggerRumble: false, effects: [], via: 'none', note });

const isObject = (v: unknown): v is Record<string, unknown> => (typeof v === 'object' || typeof v === 'function') && v !== null;

/**
 * What a controller's motors can be asked to do, by testing for the features themselves and never by the name of the
 * browser or the controller. `effects` is the current way a browser says so, `type` the one before it.
 */
export function detectActuator(pad: GamepadLike | null | undefined): ActuatorSupport {
  if (!pad) return NO_SUPPORT('No controller');
  let note = 'This controller reports no vibration actuator';
  const actuator = pad.vibrationActuator;
  if (isObject(actuator) && typeof actuator.playEffect === 'function') {
    if (Array.isArray(actuator.effects)) {
      const effects = (actuator.effects as unknown[]).filter((e): e is string => typeof e === 'string');
      const dualRumble = effects.includes('dual-rumble');
      const triggerRumble = effects.includes('trigger-rumble');
      if (dualRumble || triggerRumble) return { api: 'playEffect', dualRumble, triggerRumble, effects, via: 'effects', note: '' };
      note = 'Its vibration actuator lists no rumble effect';
    } else if (typeof actuator.type === 'string') {
      if (actuator.type === 'dual-rumble') return { api: 'playEffect', dualRumble: true, triggerRumble: false, effects: ['dual-rumble'], via: 'type', note: '' };
      note = `Its vibration actuator is of type "${actuator.type}", which is not rumble`;
    } else {
      return { api: 'playEffect', dualRumble: true, triggerRumble: false, effects: [], via: 'playEffect', note: 'The browser does not list effects: dual-rumble is assumed until a call is refused' };
    }
  }
  if (Array.isArray(pad.hapticActuators) && (pad.hapticActuators as unknown[]).some((a) => isObject(a) && typeof a.pulse === 'function')) {
    return { api: 'pulse', dualRumble: false, triggerRumble: false, effects: [], via: 'pulse', note: 'One motor, one strength: the older pulse call' };
  }
  return NO_SUPPORT(note);
}

/** The browser's controllers, or null where there is no Gamepad API to ask. */
export function browserGamepads(): GamepadHost | null {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
  return { getGamepads: () => navigator.getGamepads() };
}

export interface HapticCommand {
  effect: 'dual-rumble' | 'trigger-rumble' | 'pulse' | 'reset';
  durationMs: number;
  levels: HapticLevels;
}

/** Whether the browser has ever taken an effect for this controller. Taking it is not the same as a motor turning. */
export type Acceptance = 'untested' | 'accepted' | 'refused';

export interface OutputDiagnostics {
  /** False where the page has no Gamepad API at all. */
  gamepadApi: boolean;
  /** Controllers connected, with or without motors. */
  connected: number;
  target: { index: number; id: string } | null;
  support: ActuatorSupport;
  acceptance: Acceptance;
  /** Effects sent, and what became of them. `pending` are sent and not yet answered. */
  calls: { sent: number; completed: number; preempted: number; refused: number; resets: number; pending: number };
  /** Effects that were never sent, and why. */
  skipped: { noController: number; noActuator: number; backoff: number };
  /** The trigger motors were listed and then refused: their share now goes to the light motor. */
  triggersDemoted: boolean;
  lastError: string | null;
  lastCommand: HapticCommand | null;
}

export interface TestResult {
  ok: boolean;
  support: ActuatorSupport;
  /** What the browser answered: `complete`, `preempted`, or the error. */
  detail: string;
}

/** Where mixed levels go. The engine only ever calls these three. */
export interface HapticOutput {
  /** Hold these levels for `durationMs`, replacing whatever was playing. `nowMs` is the engine's clock. */
  submit(levels: HapticLevels, durationMs: number, nowMs: number): void;
  stop(): void;
  diagnostics(): OutputDiagnostics;
  /** Pin the output to one controller by its `Gamepad.index`, or null for the first that can rumble. */
  setTarget?(index: number | null): void;
  test?(): Promise<TestResult>;
}

interface TargetRecord {
  key: string;
  support: ActuatorSupport;
  acceptance: Acceptance;
  refusals: number;
  backoffUntil: number;
  triggersDemoted: boolean;
}

const round = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;

/** Rumble through the Gamepad API, on whichever of its forms the controller has. */
export class GamepadRumble implements HapticOutput {
  private readonly host: GamepadHost | null;
  private preferred: number | null = null;
  private readonly records = new Map<string, TargetRecord>();
  private current: TargetRecord | null = null;
  private target: { index: number; id: string } | null = null;
  private connected = 0;
  private rumbling = false;
  private calls = { sent: 0, completed: 0, preempted: 0, refused: 0, resets: 0, pending: 0 };
  private skipped = { noController: 0, noActuator: 0, backoff: 0 };
  private lastError: string | null = null;
  private lastCommand: HapticCommand | null = null;

  constructor(host: GamepadHost | null = browserGamepads()) {
    this.host = host;
  }

  setTarget(index: number | null): void {
    if (index === this.preferred) return;
    this.stop();
    this.preferred = index;
  }

  /** The controller to drive right now. Read again every time: a `Gamepad` is a snapshot, and controllers come and go. */
  private resolve(): { pad: GamepadLike; record: TargetRecord } | null {
    this.connected = 0;
    this.target = null;
    this.current = null;
    if (!this.host) return null;
    let pads: ArrayLike<GamepadLike | null> | null = null;
    try {
      pads = this.host.getGamepads();
    } catch (error) {
      this.lastError = describeError(error);
    }
    if (!pads) return null;
    let found: { pad: GamepadLike; record: TargetRecord } | null = null;
    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      if (!pad || !pad.connected) continue;
      this.connected++;
      if (found || (this.preferred !== null && pad.index !== this.preferred)) continue;
      const key = `${pad.index}:${pad.id}`;
      let record = this.records.get(key);
      if (!record) {
        record = { key, support: detectActuator(pad), acceptance: 'untested', refusals: 0, backoffUntil: -Infinity, triggersDemoted: false };
        this.records.set(key, record);
      }
      // With no controller asked for by index, one without motors is passed over for one that has them.
      if (this.preferred === null && record.support.api === 'none') {
        this.current ??= record;
        this.target ??= { index: pad.index, id: pad.id };
        continue;
      }
      found = { pad, record };
    }
    if (found) {
      this.current = found.record;
      this.target = { index: found.pad.index, id: found.pad.id };
    }
    return found;
  }

  submit(levels: HapticLevels, durationMs: number, nowMs: number): void {
    const found = this.resolve();
    if (!found) {
      if (this.connected === 0) this.skipped.noController++;
      else this.skipped.noActuator++;
      this.rumbling = false;
      return;
    }
    const { pad, record } = found;
    if (record.support.api === 'none') {
      this.skipped.noActuator++;
      this.rumbling = false;
      return;
    }
    if (record.refusals >= HAPTICS.rejectLimit) {
      // Refused over and over: leave it alone for a while. One more refusal after that and it is left alone again.
      record.backoffUntil = nowMs + HAPTICS.backoffMs;
      record.refusals = HAPTICS.rejectLimit - 1;
    }
    if (nowMs < record.backoffUntil) {
      this.skipped.backoff++;
      this.rumbling = false;
      return;
    }
    const command = commandFor(levels, durationMs, record);
    this.lastCommand = command;
    this.rumbling = true;
    void this.send(pad, record, command);
  }

  private send(pad: GamepadLike, record: TargetRecord, command: HapticCommand): Promise<string> {
    const l = command.levels;
    this.calls.sent++;
    this.calls.pending++;
    let answer: unknown;
    try {
      if (command.effect === 'pulse') {
        const actuator = (pad.hapticActuators as unknown[]).find((a) => isObject(a) && typeof a.pulse === 'function') as { pulse(value: number, ms: number): unknown };
        answer = actuator.pulse(l.strong, command.durationMs);
      } else {
        const actuator = pad.vibrationActuator as { playEffect(type: string, params: Record<string, number>): unknown };
        const params: Record<string, number> = { startDelay: 0, duration: command.durationMs, strongMagnitude: l.strong, weakMagnitude: l.weak };
        if (command.effect === 'trigger-rumble') {
          params.leftTrigger = l.leftTrigger;
          params.rightTrigger = l.rightTrigger;
        }
        answer = actuator.playEffect(command.effect, params);
      }
    } catch (error) {
      answer = Promise.reject(error);
    }
    return Promise.resolve(answer).then(
      (result) => {
        this.calls.pending--;
        if (result === 'preempted') this.calls.preempted++;
        else this.calls.completed++;
        record.acceptance = 'accepted';
        record.refusals = 0;
        return typeof result === 'string' ? result : 'complete';
      },
      (error: unknown) => {
        const said = describeError(error);
        this.calls.pending--;
        this.calls.refused++;
        this.lastError = said;
        record.acceptance = 'refused';
        record.refusals++;
        // A controller that lists its trigger motors and then refuses them still has the two in the grips.
        if (command.effect === 'trigger-rumble' && record.support.dualRumble) record.triggersDemoted = true;
        return said;
      },
    );
  }

  stop(): void {
    if (!this.rumbling) return;
    this.rumbling = false;
    const found = this.resolve();
    if (!found || found.record.support.api === 'none') return;
    const { pad, record } = found;
    this.calls.resets++;
    this.lastCommand = { effect: 'reset', durationMs: 0, levels: silent() };
    try {
      let answer: unknown;
      if (record.support.api === 'pulse') {
        const actuator = (pad.hapticActuators as unknown[]).find((a) => isObject(a) && typeof a.pulse === 'function') as { pulse(value: number, ms: number): unknown };
        answer = actuator.pulse(0, 1);
      } else {
        const actuator = pad.vibrationActuator as { reset?: () => unknown; playEffect(type: string, params: Record<string, number>): unknown };
        answer = typeof actuator.reset === 'function' ? actuator.reset() : actuator.playEffect(record.support.dualRumble ? 'dual-rumble' : 'trigger-rumble', { startDelay: 0, duration: 1, strongMagnitude: 0, weakMagnitude: 0 });
      }
      // A stop that is refused changes nothing: the last effect ends on its own within `effectMs`.
      Promise.resolve(answer).catch((error: unknown) => {
        this.lastError = describeError(error);
      });
    } catch (error) {
      this.lastError = describeError(error);
    }
  }

  /** One short pulse, sent whatever the engine is doing, to find out whether the browser takes it. */
  test(): Promise<TestResult> {
    const found = this.resolve();
    if (!found || found.record.support.api === 'none') {
      const support = found?.record.support ?? this.current?.support ?? NO_SUPPORT(this.host ? (this.connected > 0 ? 'No connected controller has a vibration actuator' : 'No controller connected. Press a button on it: a browser shows a controller only once it has been used') : 'This browser has no Gamepad API');
      return Promise.resolve({ ok: false, support, detail: support.note });
    }
    const { pad, record } = found;
    const level = HAPTICS.testLevel;
    const command = commandFor({ strong: level, weak: level, leftTrigger: 0, rightTrigger: 0 }, HAPTICS.testMs, record);
    this.lastCommand = command;
    return this.send(pad, record, command).then((detail) => ({ ok: record.acceptance === 'accepted', support: record.support, detail }));
  }

  diagnostics(): OutputDiagnostics {
    this.resolve();
    const record = this.current;
    const none = this.host ? (this.connected > 0 ? 'No connected controller has a vibration actuator' : 'No controller connected') : 'This browser has no Gamepad API';
    return {
      gamepadApi: this.host !== null,
      connected: this.connected,
      target: this.target ? { ...this.target } : null,
      support: record ? record.support : NO_SUPPORT(none),
      acceptance: record ? record.acceptance : 'untested',
      calls: { ...this.calls },
      skipped: { ...this.skipped },
      triggersDemoted: record ? record.triggersDemoted : false,
      lastError: this.lastError,
      lastCommand: this.lastCommand ? { ...this.lastCommand, levels: { ...this.lastCommand.levels } } : null,
    };
  }
}

function describeError(error: unknown): string {
  if (isObject(error) && typeof error.name === 'string') return typeof error.message === 'string' && error.message ? `${error.name}: ${error.message}` : error.name;
  return String(error);
}

/** The one effect that carries these levels on this controller. Motors it does not have are folded into ones it does. */
function commandFor(levels: HapticLevels, durationMs: number, record: TargetRecord): HapticCommand {
  const duration = Math.max(1, Math.round(durationMs));
  const support = record.support;
  const triggers = Math.max(levels.leftTrigger, levels.rightTrigger);
  if (support.api === 'pulse') {
    const one = round(Math.max(levels.strong, levels.weak, triggers * HAPTICS.triggerFold));
    return { effect: 'pulse', durationMs: duration, levels: { strong: one, weak: 0, leftTrigger: 0, rightTrigger: 0 } };
  }
  const canTrigger = support.triggerRumble && !record.triggersDemoted;
  if (canTrigger && (triggers > 0 || !support.dualRumble)) {
    return { effect: 'trigger-rumble', durationMs: duration, levels: { strong: round(levels.strong), weak: round(levels.weak), leftTrigger: round(levels.leftTrigger), rightTrigger: round(levels.rightTrigger) } };
  }
  return { effect: 'dual-rumble', durationMs: duration, levels: { strong: round(levels.strong), weak: round(Math.max(levels.weak, triggers * HAPTICS.triggerFold)), leftTrigger: 0, rightTrigger: 0 } };
}

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

interface Compiled {
  def: HapticPattern;
  /** Where each segment starts, and where the last one ends. */
  starts: number[];
  totalMs: number;
  count: number;
  gapMs: number;
  /** One whole play and the rest after it. */
  cycleMs: number;
  /** Start of the first play to the end of the last. */
  endMs: number;
}

interface Voice {
  id: number;
  pattern: Compiled;
  startTick: number;
  gain: HapticLevels;
  tag: string | null;
}

interface ChannelState {
  def: HapticChannel;
  target: HapticLevels;
  current: HapticLevels;
  fedTick: number;
}

interface Sounding {
  priority: number;
  duck: number;
  levels: HapticLevels;
  /** Counts for ducking what is below it. A pattern resting between two repeats does not. */
  holding: boolean;
}

export interface HapticFrame {
  tick: number;
  /** After the master level, and silent while switched off or suspended: what the controller is asked for. */
  levels: HapticLevels;
}

export type HapticsStatus = 'off' | 'suspended' | 'no-gamepad-api' | 'no-controller' | 'no-actuator' | 'refused' | 'ready';

export interface HapticsDiagnostics extends OutputDiagnostics {
  enabled: boolean;
  suspended: boolean;
  intensity: number;
  status: HapticsStatus;
  /** One line a settings panel can show as it is. */
  summary: string;
  timeMs: number;
  levels: HapticLevels;
  voices: { voice: number; pattern: string; priority: number; tag: string | null }[];
  channels: { id: string; levels: HapticLevels }[];
  plays: { started: number; interrupted: number; evicted: number; expired: number; stalls: number; refused: Record<PlayRefusal, number> };
}

export interface HapticsOptions {
  /** Where levels go. Default: the Gamepad API. */
  output?: HapticOutput;
  /** Called with every sample, for tests and for a meter in a debug panel. */
  onFrame?: (frame: HapticFrame) => void;
}

function compile(def: HapticPattern): Compiled {
  if (def.segments.length === 0) throw new Error(`Haptic pattern ${def.id} has no segments`);
  const starts: number[] = [];
  let at = 0;
  for (const seg of def.segments) {
    if (!(seg.ms > 0)) throw new Error(`Haptic pattern ${def.id} has a segment with no length`);
    starts.push(at);
    at += seg.ms;
  }
  const count = Math.max(1, def.repeat?.count ?? 1);
  const gapMs = Math.max(0, def.repeat?.gapMs ?? 0);
  const endMs = count === Infinity ? HAPTICS.maxVoiceMs : Math.min(HAPTICS.maxVoiceMs, at * count + gapMs * (count - 1));
  return { def, starts, totalMs: at, count, gapMs, cycleMs: at + gapMs, endMs };
}

/** The most each motor does between `from` and `to` milliseconds into one play of a pattern. */
function peakOver(p: Compiled, from: number, to: number, into: HapticLevels): void {
  const segments = p.def.segments;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const lo = Math.max(from, p.starts[i]);
    const hi = Math.min(to, p.starts[i] + seg.ms);
    if (hi <= lo) continue;
    const a = (lo - p.starts[i]) / seg.ms;
    const b = (hi - p.starts[i]) / seg.ms;
    for (const m of MOTORS) {
      const start = seg[m] ?? 0;
      const end = seg.to?.[m] ?? start;
      // A straight line is at its highest at one end or the other.
      into[m] = Math.max(into[m], start + (end - start) * a, start + (end - start) * b);
    }
  }
}

const gainOf = (gain: PlayOptions['gain']): HapticLevels => {
  if (gain === undefined) return { strong: 1, weak: 1, leftTrigger: 1, rightTrigger: 1 };
  if (typeof gain === 'number') return { strong: gain, weak: gain, leftTrigger: gain, rightTrigger: gain };
  return { strong: gain.strong ?? 1, weak: gain.weak ?? 1, leftTrigger: gain.leftTrigger ?? 1, rightTrigger: gain.rightTrigger ?? 1 };
};

const clamp01 = (v: number): number => (v > 1 ? 1 : v > 0 ? v : 0);
const isSilent = (l: HapticLevels): boolean => l.strong <= 0 && l.weak <= 0 && l.leftTrigger <= 0 && l.rightTrigger <= 0;

export class HapticsEngine {
  private readonly output: HapticOutput;
  private readonly onFrame: ((frame: HapticFrame) => void) | null;
  private readonly patterns = new Map<string, Compiled>();
  private readonly channels = new Map<string, ChannelState>();
  private voices: Voice[] = [];
  private nextVoice = 1;
  private readonly lastStart = new Map<string, number>();
  /** Samples taken so far, and the part of a sample `update` has been given since the last one. */
  private tick = 0;
  private carry = 0;
  private enabled = true;
  private suspended = false;
  private intensity = 1;
  private levels = silent();
  /** The most each motor has been asked for since an effect was last sent, so a short pulse on a slow frame is still sent. */
  private peak = silent();
  private sent = silent();
  private sentTick = -Infinity;
  private plays = { started: 0, interrupted: 0, evicted: 0, expired: 0, stalls: 0, refused: { 'unknown-pattern': 0, disabled: 0, cooldown: 0, 'already-playing': 0, outranked: 0, capacity: 0 } as Record<PlayRefusal, number> };

  constructor(options: HapticsOptions = {}) {
    this.output = options.output ?? new GamepadRumble();
    this.onFrame = options.onFrame ?? null;
  }

  // --- what can be played ----------------------------------------------------

  definePattern(def: HapticPattern): void {
    this.patterns.set(def.id, compile(def));
  }

  defineChannel(def: HapticChannel): void {
    this.channels.set(def.id, { def, target: silent(), current: silent(), fedTick: -Infinity });
  }

  hasPattern(id: string): boolean {
    return this.patterns.has(id);
  }

  // --- playing ---------------------------------------------------------------

  private refuse(reason: PlayRefusal): PlayResult {
    this.plays.refused[reason]++;
    return { ok: false, reason };
  }

  /** Whether a voice is inside one of its plays at this sample, and not finished or resting between two. */
  private holding(v: Voice): boolean {
    const local = (this.tick - v.startTick) * HAPTICS.sampleMs;
    return local < v.pattern.endMs && local % v.pattern.cycleMs < v.pattern.totalMs;
  }

  /** Start a pattern. It begins on the next sample. */
  play(id: string, options: PlayOptions = {}): PlayResult {
    const pattern = this.patterns.get(id);
    if (!pattern) return this.refuse('unknown-pattern');
    if (!this.enabled) return this.refuse('disabled');
    const def = pattern.def;
    const last = this.lastStart.get(id);
    if (last !== undefined && def.cooldownMs !== undefined && (this.tick - last) * HAPTICS.sampleMs < def.cooldownMs) return this.refuse('cooldown');
    if (this.voices.some((v) => v.pattern.def.priority > def.priority && (v.pattern.def.duck ?? 1) <= 0 && this.holding(v))) return this.refuse('outranked');
    const retrigger = def.retrigger ?? 'restart';
    if (this.voices.some((v) => v.pattern === pattern)) {
      if (retrigger === 'ignore') return this.refuse('already-playing');
      if (retrigger === 'restart') this.voices = this.voices.filter((v) => v.pattern !== pattern);
    }
    if (def.interrupt === 'lower' || def.interrupt === 'lower-and-equal') {
      const before = this.voices.length;
      this.voices = this.voices.filter((v) => (def.interrupt === 'lower' ? v.pattern.def.priority >= def.priority : v.pattern.def.priority > def.priority));
      this.plays.interrupted += before - this.voices.length;
      if (before !== this.voices.length) this.peak = silent();
    }
    if (this.voices.length >= HAPTICS.maxVoices) {
      // The least important goes, the oldest of them first, unless that is the one being asked for.
      let weakest = this.voices[0];
      for (const v of this.voices) if (v.pattern.def.priority < weakest.pattern.def.priority) weakest = v;
      if (weakest.pattern.def.priority > def.priority) return this.refuse('capacity');
      this.voices = this.voices.filter((v) => v !== weakest);
      this.plays.evicted++;
    }
    const voice: Voice = { id: this.nextVoice++, pattern, startTick: this.tick, gain: gainOf(options.gain), tag: options.tag ?? null };
    this.voices.push(voice);
    this.lastStart.set(id, this.tick);
    this.plays.started++;
    return { ok: true, voice: voice.id };
  }

  /** Set a channel's level. It holds until it is set again, or for the channel's `holdMs` if it never is. */
  feed(id: string, levels: Partial<HapticLevels>): void {
    const channel = this.channels.get(id);
    if (!channel || !this.enabled) return;
    for (const m of MOTORS) channel.target[m] = clamp01(levels[m] ?? 0);
    channel.fedTick = this.tick;
  }

  isPlaying(id: string): boolean {
    return this.voices.some((v) => v.pattern.def.id === id);
  }

  // --- stopping --------------------------------------------------------------

  private drop(keep: (v: Voice) => boolean): number {
    const before = this.voices.length;
    this.voices = this.voices.filter(keep);
    return before - this.voices.length;
  }

  cancel(voice: number): boolean {
    return this.drop((v) => v.id !== voice) > 0;
  }

  cancelPattern(id: string): number {
    return this.drop((v) => v.pattern.def.id !== id);
  }

  cancelTag(tag: string): number {
    return this.drop((v) => v.tag !== tag);
  }

  /** Stop a channel now, without waiting for it to go unfed. */
  quiet(id: string): void {
    const channel = this.channels.get(id);
    if (!channel) return;
    channel.target = silent();
    channel.fedTick = -Infinity;
  }

  /** Everything stops, and the controller is told so at once: for a restart, or leaving the game. */
  cancelAll(): void {
    this.voices = [];
    for (const channel of this.channels.values()) {
      channel.target = silent();
      channel.current = silent();
      channel.fedTick = -Infinity;
    }
    this.lastStart.clear();
    this.hush();
  }

  private hush(): void {
    this.levels = silent();
    this.peak = silent();
    if (!isSilent(this.sent)) {
      this.output.stop();
      this.sent = silent();
      this.sentTick = this.tick;
    }
  }

  // --- switches --------------------------------------------------------------

  /** Off drops everything and turns every request away until it is on again. */
  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    if (!on) this.cancelAll();
  }

  /** Silent, with patterns still running out underneath: a pause, a panel over the game, the page out of sight. */
  setSuspended(on: boolean): void {
    if (on === this.suspended) return;
    this.suspended = on;
    if (on) this.hush();
  }

  /** The master level, 0..1. */
  setIntensity(level: number): void {
    this.intensity = clamp01(level);
  }

  setTarget(index: number | null): void {
    this.output.setTarget?.(index);
  }

  /** A short pulse that goes round the mixer, for a "test rumble" button. It answers with what the browser said. */
  test(): Promise<TestResult> {
    if (this.output.test) return this.output.test();
    const d = this.output.diagnostics();
    return Promise.resolve({ ok: false, support: d.support, detail: 'This output cannot be tested' });
  }

  // --- time ------------------------------------------------------------------

  /** Advance by `seconds` of real time. Call once a frame, after anything that plays or feeds. */
  update(seconds: number): void {
    if (!(seconds > 0)) return;
    let ms = seconds * 1000;
    if (ms > HAPTICS.stallMs) {
      // The page was not running. What was playing belonged to a moment that has gone.
      this.plays.stalls++;
      this.plays.expired += this.voices.length;
      this.voices = [];
      ms = HAPTICS.sampleMs;
      this.carry = 0;
    }
    this.carry += ms;
    if (!this.voices.length && !this.channels.size && !this.onFrame && isSilent(this.sent) && isSilent(this.peak) && isSilent(this.levels)) {
      const ticks = Math.floor((this.carry + 1e-6) / HAPTICS.sampleMs);
      this.carry = Math.max(0, this.carry - ticks * HAPTICS.sampleMs);
      this.tick += ticks;
      return;
    }
    let sampled = false;
    while (this.carry >= HAPTICS.sampleMs - 1e-6) {
      this.carry = Math.max(0, this.carry - HAPTICS.sampleMs);
      this.sample();
      sampled = true;
    }
    if (sampled) this.flush();
  }

  /** One sample: every voice and channel at this tick, mixed down to one level per motor. */
  private sample(): void {
    const P = HAPTICS.sampleMs;
    const sounding: Sounding[] = [];
    const alive: Voice[] = [];
    for (const v of this.voices) {
      const p = v.pattern;
      const local = (this.tick - v.startTick) * P;
      if (local >= p.endMs) {
        this.plays.expired++;
        continue;
      }
      alive.push(v);
      const offset = local % p.cycleMs;
      const levels = silent();
      peakOver(p, offset, offset + P, levels);
      // A sample that runs over the end of the rest takes in the start of the next play.
      if (offset + P > p.cycleMs && local + P < p.endMs) peakOver(p, 0, offset + P - p.cycleMs, levels);
      for (const m of MOTORS) levels[m] *= v.gain[m];
      sounding.push({ priority: p.def.priority, duck: p.def.duck ?? 1, levels, holding: offset < p.totalMs });
    }
    this.voices = alive;

    for (const channel of this.channels.values()) {
      const def = channel.def;
      if ((this.tick - channel.fedTick) * P > (def.holdMs ?? HAPTICS.holdMs)) channel.target = silent();
      let live = false;
      for (const m of MOTORS) {
        const gap = channel.target[m] - channel.current[m];
        const follow = gap > 0 ? (def.attackMs ?? 0) : (def.releaseMs ?? 0);
        let next = follow > 0 ? channel.current[m] + gap * (1 - Math.exp(-P / follow)) : channel.target[m];
        if (Math.abs(channel.target[m] - next) < 0.004) next = channel.target[m];
        channel.current[m] = next;
        if (next > 0) live = true;
      }
      if (live) sounding.push({ priority: def.priority, duck: def.duck ?? 1, levels: channel.current, holding: true });
    }

    const mixed = silent();
    for (const s of sounding) {
      let duck = 1;
      for (const above of sounding) if (above.holding && above.priority > s.priority && above.duck < duck) duck = above.duck;
      if (duck <= 0) continue;
      for (const m of MOTORS) mixed[m] = Math.max(mixed[m], s.levels[m] * duck);
    }
    const master = this.enabled && !this.suspended ? this.intensity : 0;
    for (const m of MOTORS) {
      mixed[m] = clamp01(mixed[m] * master);
      this.peak[m] = Math.max(this.peak[m], mixed[m]);
    }
    this.levels = mixed;
    this.onFrame?.({ tick: this.tick, levels: { ...mixed } });
    this.tick++;
  }

  /** Send the controller what has changed, no more often than it should be sent. */
  private flush(): void {
    const P = HAPTICS.sampleMs;
    const since = (this.tick - this.sentTick) * P;
    if (since < HAPTICS.minCommandMs) return;
    const frame = this.peak;
    this.peak = silent();
    if (isSilent(frame)) {
      if (!isSilent(this.sent)) {
        this.output.stop();
        this.sent = silent();
        this.sentTick = this.tick;
      }
      return;
    }
    let changed = false;
    for (const m of MOTORS) if (Math.abs(frame[m] - this.sent[m]) >= HAPTICS.epsilon || (frame[m] > 0) !== (this.sent[m] > 0)) changed = true;
    if (!changed && since < HAPTICS.refreshMs) return;
    this.output.submit(frame, HAPTICS.effectMs, this.tick * P);
    this.sent = frame;
    this.sentTick = this.tick;
  }

  // --- reading ---------------------------------------------------------------

  /** Milliseconds of engine time so far: whole samples only. */
  get timeMs(): number {
    return this.tick * HAPTICS.sampleMs;
  }

  /** The mixed level of the last sample. */
  get current(): HapticLevels {
    return { ...this.levels };
  }

  get active(): boolean {
    return this.enabled;
  }

  diagnostics(): HapticsDiagnostics {
    const out = this.output.diagnostics();
    const status: HapticsStatus = !this.enabled
      ? 'off'
      : this.suspended
        ? 'suspended'
        : !out.gamepadApi
          ? 'no-gamepad-api'
          : out.connected === 0
            ? 'no-controller'
            : out.support.api === 'none'
              ? 'no-actuator'
              : out.acceptance === 'refused'
                ? 'refused'
                : 'ready';
    return {
      ...out,
      enabled: this.enabled,
      suspended: this.suspended,
      intensity: this.intensity,
      status,
      summary: summarise(status, out),
      timeMs: this.timeMs,
      levels: { ...this.levels },
      voices: this.voices.map((v) => ({ voice: v.id, pattern: v.pattern.def.id, priority: v.pattern.def.priority, tag: v.tag })),
      channels: [...this.channels.values()].map((c) => ({ id: c.def.id, levels: { ...c.current } })),
      plays: { ...this.plays, refused: { ...this.plays.refused } },
    };
  }

  /** Stop, and leave the controller still. */
  dispose(): void {
    this.cancelAll();
  }
}

function summarise(status: HapticsStatus, out: OutputDiagnostics): string {
  const name = out.target ? out.target.id || `Controller ${out.target.index + 1}` : 'Controller';
  switch (status) {
    case 'off':
      return 'Rumble is off';
    case 'suspended':
      return 'Rumble is paused';
    case 'no-gamepad-api':
      return 'This browser cannot reach a controller, so there is no rumble. Sound and screen cues are unchanged';
    case 'no-controller':
      return 'No controller connected. Press a button on it: a browser shows a controller only once it has been used';
    case 'no-actuator':
      return `${name}: no rumble. ${out.support.note}. Sound and screen cues are unchanged`;
    case 'refused':
      return `${name}: the browser refused the last rumble${out.lastError ? ` (${out.lastError})` : ''}`;
    case 'ready': {
      const motors = out.support.api === 'pulse' ? 'one motor' : out.support.triggerRumble && !out.triggersDemoted ? 'grips and triggers' : 'grips';
      const proof = out.acceptance === 'accepted' ? 'the browser is taking effects' : 'not tried yet';
      return `${name}: rumble on the ${motors}, ${proof}`;
    }
  }
}
