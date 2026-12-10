// What the simulation says, turned into what the controller plays: first one event at a time against a sink that
// only writes down what it is asked for, then whole tours and a whole shift played by the real rules.

import { describe, expect, it } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import { MissionSim } from '../src/sim/mission';
import { PlaygroundSim } from '../src/sim/playground';
import { RIDE_RULES, newRide } from '../src/sim/riding';
import type { RideState } from '../src/sim/riding';
import { DEFAULT_SEED, PLAYGROUND_SEED, TOUR_LOADED_SEED, TOUR_SEED } from '../src/sim/scenario';
import { TourSim } from '../src/sim/tour';
import type { MissionState, SimEvent } from '../src/sim/types';
import type { HapticCue, HapticSink } from '../src/app/haptic-events';
import { GameHaptics, MOXIE_HAPTICS, RIDE_FEEL, SimHaptics, TOUR_HAPTICS, grain, rideFeel } from '../src/app/haptic-events';
import { HAPTIC_PATTERNS, installHapticPatterns } from '../src/app/haptic-patterns';
import type { HapticOutput, PlayOptions, PlayResult } from '../src/app/haptics';
import { HapticsEngine, detectActuator } from '../src/app/haptics';
import { briefing, evacuate, opening, rescueEveryone, respond } from './shift';
import type { TourRun } from './tour';
import { finishTour, guideDown, musterTour, planTour, rideLine, tourOf } from './tour';

// ---------------------------------------------------------------------------
// Rigs
// ---------------------------------------------------------------------------

/** Somewhere for levels to go that keeps none of them. */
const nowhere = (): HapticOutput => ({
  submit: () => {},
  stop: () => {},
  diagnostics: () => ({
    gamepadApi: true,
    connected: 0,
    target: null,
    support: detectActuator(null),
    acceptance: 'untested',
    calls: { sent: 0, completed: 0, preempted: 0, refused: 0, resets: 0, pending: 0 },
    skipped: { noController: 0, noActuator: 0, backoff: 0 },
    triggersDemoted: false,
    lastError: null,
    lastCommand: null,
  }),
});

class Sink implements HapticSink {
  plays: { id: string; options?: PlayOptions }[] = [];
  cancels: string[] = [];

  play(id: string, options?: PlayOptions): PlayResult {
    this.plays.push({ id, options });
    return { ok: true, voice: this.plays.length };
  }

  cancelPattern(id: string): number {
    this.cancels.push(id);
    return 0;
  }

  get ids(): string[] {
    return this.plays.map((p) => p.id);
  }
}

const event = (e: Record<string, unknown>): SimEvent => e as unknown as SimEvent;

/** A real state of each kind, for the adapter to read while it is handed events one at a time. */
const shiftState = (): MissionState => new MissionSim(DEFAULT_SEED).state;
const tourState = (): MissionState => new TourSim(TOUR_SEED).state;

/**
 * Play a simulation the way App does: step, hand over that step's events in order, then show the state. With
 * `haptics` left out the simulation is driven the same way with nothing watching it.
 */
function watch(sim: MissionSim, haptics: GameHaptics | null = new GameHaptics({ output: nowhere() })): { cues: HapticCue[]; events: SimEvent[]; haptics: GameHaptics | null } {
  const cues: HapticCue[] = [];
  const events: SimEvent[] = [];
  const step = sim.step.bind(sim);
  sim.step = (dt: number): void => {
    step(dt);
    for (const e of sim.drainEvents()) {
      events.push(e);
      haptics?.event(e, sim.state);
    }
    if (haptics) cues.push(...haptics.frame(sim.state, dt, { live: true }));
  };
  return { cues, events, haptics };
}

const freshTour = (seed: string): TourRun => {
  const sim = new TourSim(seed);
  return { sim, pilot: new Autopilot(sim) };
};

const named = (cues: HapticCue[], ...prefixes: string[]): HapticCue[] => cues.filter((c) => prefixes.some((p) => c.pattern.startsWith(p)));
const count = (cues: HapticCue[], pattern: string): number => cues.filter((c) => c.pattern === pattern).length;

/** A guest rides past a turn the Lead did not stop the group at, and is lost: the fullest tour there is. */
function missedTurn(watched: boolean): { sim: TourSim; cues: HapticCue[]; events: SimEvent[] } {
  const run = freshTour(TOUR_SEED);
  const seen = watch(run.sim, watched ? undefined : null);
  planTour(run, {});
  const turn = tourOf(run.sim).route.find((p) => p.name === 'Cache Road turn')!;
  run.sim.toggleRegroup(turn.id);
  musterTour(run);
  run.sim.leadOut();
  guideDown(run, {}, { slow: false });
  finishTour(run, 600);
  return { sim: run.sim, cues: seen.cues, events: seen.events };
}

let missed: ReturnType<typeof missedTurn> | null = null;
const missedOnce = (): ReturnType<typeof missedTurn> => (missed ??= missedTurn(true));

const LONG = { timeout: 120000 };

describe('snowmobile haptics', () => {
  it('scales vehicle cues independently and keeps the alert priorities', () => {
    const state = shiftState();
    const sink = new Sink();
    const adapter = new SimHaptics(sink);
    adapter.setIntensity(.6, 1, .5);
    adapter.handleEvent({ kind: 'snowmobile', cue: 'impact', strength: .8, at: state.player.pos }, state);
    adapter.handleEvent({ kind: 'moxie', cue: 'alert' }, state);
    expect(sink.ids).toEqual(['sled-impact', 'moxie-alert']);
    expect(sink.plays[0].options?.gain).toBeCloseTo(.24);
    expect(sink.plays[1].options?.gain).toBe(1);
    expect(HAPTIC_PATTERNS['sled-tip'].priority).toBeLessThan(HAPTIC_PATTERNS['guest-separated'].priority);
    expect(HAPTIC_PATTERNS['sled-impact'].priority).toBeLessThan(HAPTIC_PATTERNS['avalanche-active'].priority);
    adapter.setIntensity(.6, 1, 0);
    adapter.handleEvent({ kind: 'snowmobile', cue: 'recovered', strength: 1, at: state.player.pos }, state);
    expect(sink.ids).toHaveLength(2);
  });
});

describe('snowcat haptics', () => {
  const CUES = ['secured', 'engine', 'tracks', 'brake', 'impact', 'blocked', 'recovered', 'parked'] as const;

  it('plays one cue of its own for each thing the driven snowcat reports, scaled with the vehicle level', () => {
    const state = shiftState();
    const sink = new Sink();
    const adapter = new SimHaptics(sink);
    adapter.setIntensity(.6, 1, .5);
    for (const cue of CUES) adapter.handleEvent({ kind: 'snowcat', cue, strength: .8, at: state.player.pos }, state);
    expect(sink.ids).toEqual(CUES.map((cue) => `cat-${cue}`));
    for (const play of sink.plays) expect(play.options?.gain).toBeCloseTo(.24);
    expect(new Set(sink.ids).size).toBe(CUES.length);
    // An alert is still at its own level, and nothing of the machine's plays with the vehicle level at zero.
    adapter.handleEvent({ kind: 'moxie', cue: 'alert' }, state);
    expect(sink.plays[sink.plays.length - 1].options?.gain).toBe(1);
    adapter.setIntensity(.6, 1, 0);
    adapter.handleEvent({ kind: 'snowcat', cue: 'impact', strength: 1, at: state.player.pos }, state);
    expect(sink.ids).toHaveLength(CUES.length + 1);
  });

  it('a light blow is still felt, and none of it reaches the hands that are on Moxie', () => {
    const state = shiftState();
    const sink = new Sink();
    const adapter = new SimHaptics(sink);
    adapter.handleEvent({ kind: 'snowcat', cue: 'impact', strength: .12, at: state.player.pos }, state);
    adapter.handleEvent({ kind: 'snowcat', cue: 'tracks', strength: .25, at: state.player.pos }, state);
    expect(sink.plays.map((p) => p.options?.gain)).toEqual([.35, .25]);
    const dog = { ...state, control: { ...state.control, owner: 'moxie' as const } };
    adapter.handleEvent({ kind: 'snowcat', cue: 'impact', strength: 1, at: state.player.pos }, dog);
    expect(sink.ids).toHaveLength(2);
  });

  it('keeps every snowcat cue under the operational alerts, and each one distinct from the snowmobile', () => {
    for (const cue of CUES) {
      const pattern = HAPTIC_PATTERNS[`cat-${cue}`];
      expect(pattern.priority, cue).toBeLessThan(HAPTIC_PATTERNS['guest-boundary-margin'].priority);
      expect(pattern.priority, cue).toBeLessThan(HAPTIC_PATTERNS['guest-separated'].priority);
      expect(pattern.priority, cue).toBeLessThan(HAPTIC_PATTERNS['avalanche-warning'].priority);
      expect(pattern.priority, cue).toBeLessThan(HAPTIC_PATTERNS['rescue-complete'].priority);
    }
    expect(HAPTIC_PATTERNS['cat-impact'].segments).not.toEqual(HAPTIC_PATTERNS['sled-impact'].segments);
    expect(HAPTIC_PATTERNS['cat-blocked'].priority).toBeGreaterThan(HAPTIC_PATTERNS['cat-tracks'].priority);
  });

  it('hard braking is a strong cue under the brake finger, felt however light, and under every rescue alert', () => {
    const state = shiftState();
    const sink = new Sink();
    const adapter = new SimHaptics(sink);
    adapter.handleEvent({ kind: 'snowcat', cue: 'brake', strength: .2, at: state.player.pos }, state);
    adapter.handleEvent({ kind: 'snowcat', cue: 'brake', strength: .9, at: state.player.pos }, state);
    expect(sink.ids).toEqual(['cat-brake', 'cat-brake']);
    expect(sink.plays.map((p) => p.options?.gain)).toEqual([.5, .9]);
    const brake = HAPTIC_PATTERNS['cat-brake'];
    const peak = Math.max(...brake.segments.map((s) => s.strong ?? 0));
    expect(peak).toBeGreaterThanOrEqual(.7);
    expect(peak).toBeGreaterThan(Math.max(...HAPTIC_PATTERNS['cat-tracks'].segments.map((s) => s.strong ?? 0)) * 2);
    expect(brake.segments[0].leftTrigger).toBeGreaterThan(0);
    expect(brake.segments.every((s) => !s.rightTrigger)).toBe(true);
    // Over the belts and the engine, and under a blow and everything a rescue says.
    expect(brake.priority).toBeGreaterThan(HAPTIC_PATTERNS['cat-tracks'].priority);
    expect(brake.priority).toBeGreaterThan(HAPTIC_PATTERNS['cat-engine'].priority);
    expect(brake.priority).toBeLessThan(HAPTIC_PATTERNS['cat-impact'].priority);
    for (const alert of ['probe-weak', 'probe-steady', 'probe-improving', 'probe-confirmed', 'rescue-step', 'rescue-found', 'rescue-complete', 'moxie-scent', 'moxie-find', 'moxie-alert', 'guest-fallen', 'guest-separated', 'avalanche-warning', 'avalanche-active', 'avalanche-impact'] as const) {
      expect(brake.priority, alert).toBeLessThan(HAPTIC_PATTERNS[alert].priority);
    }
    expect(brake.segments).not.toEqual(HAPTIC_PATTERNS['cat-impact'].segments);
  });
});

describe('lift haptics', () => {
  it('distinguishes chair boarding, rope attachment, approaching, unloading, and the bonus invitation', () => {
    const state = shiftState();
    const sink = new Sink();
    const adapter = new SimHaptics(sink);
    const pos = state.player.pos;
    adapter.handleEvent({ kind: 'lift', cue: 'boarded', liftId: 'summit-express', rider: 'patrol:0', pos }, state);
    adapter.handleEvent({ kind: 'lift', cue: 'boarded', liftId: 'summit-express', rider: 'lead', pos }, state);
    adapter.handleEvent({ kind: 'lift', cue: 'boarded', liftId: 'kestrel-tow', rider: 'lead', pos }, state);
    adapter.handleEvent({ kind: 'lift', cue: 'approaching', liftId: 'kestrel-tow', rider: 'lead', pos }, state);
    adapter.handleEvent({ kind: 'lift', cue: 'unloaded', liftId: 'kestrel-tow', rider: 'lead', pos }, state);
    adapter.handleEvent({ kind: 'tour', cue: 'bonus-unlocked' }, state);
    expect(sink.ids).toEqual(['lift-board', 'lift-grip', 'lift-approach', 'lift-unload', 'bonus-unlocked']);
  });

  it('interrupts lift transport feedback with an avalanche impact', () => {
    const engine = new HapticsEngine({ output: nowhere() });
    installHapticPatterns(engine);
    engine.play('lift-grip');
    expect(engine.diagnostics().voices.map((v) => v.pattern)).toEqual(['lift-grip']);
    engine.play('avalanche-impact');
    expect(engine.diagnostics().voices.map((v) => v.pattern)).toEqual(['avalanche-impact']);
  });
});

describe('Lead search teamwork haptics', () => {
  it('pulses at discrete milestones, without buzzing as the Lead advances', () => {
    const state = shiftState();
    const sink = new Sink();
    const adapter = new SimHaptics(sink);
    state.control.owner = 'moxie';
    adapter.observe(state);
    const r = state.control.leadResponse;
    Object.assign(r, { basis: 'clue', phase: 'securing-group', since: state.clock.shift });
    expect(adapter.observe(state).map((c) => c.pattern)).toEqual(['lead-copy']);
    r.phase = 'approaching';
    expect(adapter.observe(state)).toEqual([]);
    r.distance = 100;
    expect(adapter.observe(state)).toEqual([]);
    r.phase = 'staged';
    expect(adapter.observe(state).map((c) => c.pattern)).toEqual(['lead-staged']);
    expect(adapter.observe(state)).toEqual([]);
    r.basis = 'alert';
    r.phase = 'approaching';
    expect(adapter.observe(state).map((c) => c.pattern)).toEqual(['lead-response']);
    r.phase = 'staged';
    expect(adapter.observe(state)).toEqual([]);
    for (const id of ['camera-change', 'lead-copy', 'lead-staged', 'lead-response'] as const) {
      expect(HAPTIC_PATTERNS[id].priority).toBeLessThan(HAPTIC_PATTERNS['guest-boundary-outside'].priority);
      expect(HAPTIC_PATTERNS[id].priority).toBeLessThan(HAPTIC_PATTERNS['avalanche-active'].priority);
    }
  });
});

// ---------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------

describe('the patterns', () => {
  const ids = Object.keys(HAPTIC_PATTERNS) as (keyof typeof HAPTIC_PATTERNS)[];
  const priority = (id: keyof typeof HAPTIC_PATTERNS): number => HAPTIC_PATTERNS[id].priority;

  it('has one for everything the player was promised', () => {
    for (const id of [
      'carve-gentle',
      'carve-aggressive',
      'ride-rough',
      'ride-impact',
      'guest-boundary-margin',
      'guest-boundary-outside',
      'guest-separated',
      'guest-fallen',
      'moxie-alert',
      'moxie-find',
      'avalanche-warning',
      'avalanche-active',
      'avalanche-impact',
      'regroup',
      'rescue-found',
      'rescue-complete',
      'completion',
    ]) {
      expect(ids).toContain(id);
    }
  });

  it('are all well formed, and every one of them plays', () => {
    const engine = new HapticsEngine({ output: nowhere() });
    installHapticPatterns(engine);
    for (const id of ids) {
      const p = HAPTIC_PATTERNS[id];
      expect(p.id).toBe(id);
      expect(p.segments.length).toBeGreaterThan(0);
      let peak = 0;
      for (const s of p.segments) {
        expect(s.ms).toBeGreaterThan(0);
        for (const v of [s.strong, s.weak, s.leftTrigger, s.rightTrigger, s.to?.strong, s.to?.weak, s.to?.leftTrigger, s.to?.rightTrigger]) {
          if (v === undefined) continue;
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
          peak = Math.max(peak, v);
        }
      }
      expect(peak).toBeGreaterThan(0);
      // Nothing is a drone: the longest of them is over in a few seconds.
      const once = p.segments.reduce((sum, s) => sum + s.ms, 0);
      const total = once * (p.repeat?.count ?? 1) + (p.repeat?.gapMs ?? 0) * ((p.repeat?.count ?? 1) - 1);
      expect(total).toBeLessThanOrEqual(8000);
      engine.cancelAll();
      expect(engine.play(id)).toMatchObject({ ok: true });
    }
  });

  it('put people before the feel of the snow, and a slide before everything', () => {
    const ride = ids.filter((id) => id.startsWith('carve-') || id.startsWith('ride-') && id !== 'ride-tumble');
    const people = ids.filter((id) => id.startsWith('guest-') || id.startsWith('avalanche-') || id === 'moxie-alert');
    for (const r of ride) for (const p of people) expect(priority(p)).toBeGreaterThan(priority(r));
    for (const id of ids) if (id !== 'avalanche-impact') expect(priority('avalanche-impact')).toBeGreaterThan(priority(id));
    expect(priority('guest-separated')).toBeGreaterThan(priority('guest-boundary-outside'));
    expect(priority('guest-boundary-outside')).toBeGreaterThan(priority('guest-boundary-margin'));
    expect(priority('ride-tumble')).toBeGreaterThan(priority('ride-impact'));
  });

  it('let an alert cut through a carve, and keep the carve from starting over it', () => {
    for (const alert of ['avalanche-impact', 'avalanche-active', 'guest-separated', 'day-incident'] as const) {
      const engine = new HapticsEngine({ output: nowhere() });
      installHapticPatterns(engine);
      engine.play('carve-aggressive');
      engine.play('ride-rough');
      engine.update(0.025);
      expect(engine.play(alert)).toMatchObject({ ok: true });
      expect(engine.isPlaying('carve-aggressive')).toBe(false);
      expect(engine.isPlaying('ride-rough')).toBe(false);
      engine.update(0.025);
      expect(engine.play('carve-gentle')).toEqual({ ok: false, reason: 'outranked' });
      expect(engine.isPlaying(alert)).toBe(true);
    }
  });

  it('name only patterns that exist in the tables of what is felt', () => {
    for (const id of [...Object.values(MOXIE_HAPTICS), ...Object.values(TOUR_HAPTICS)]) expect(ids).toContain(id);
    expect(MOXIE_HAPTICS.alert).toBe('moxie-alert');
    expect(MOXIE_HAPTICS.clue).toBe('moxie-find');
    expect(TOUR_HAPTICS.fall).toBe('guest-fallen');
  });
});

// ---------------------------------------------------------------------------
// One event at a time
// ---------------------------------------------------------------------------

describe('events', () => {
  it.each([
    [{ kind: 'ride', cue: 'tumble', at: { x: 0, y: 0 } }, 'ride-tumble'],
    [{ kind: 'ride', cue: 'bump', at: { x: 0, y: 0 } }, 'ride-impact'],
    [{ kind: 'ride', cue: 'push', at: { x: 0, y: 0 } }, 'ride-push'],
    [{ kind: 'ride', cue: 'takeoff', at: { x: 0, y: 0 } }, 'ride-takeoff'],
    [{ kind: 'ride', cue: 'land', at: { x: 0, y: 0 } }, 'ride-land'],
    [{ kind: 'ride', cue: 'hard-land', at: { x: 0, y: 0 } }, 'ride-hard-land'],
    [{ kind: 'day-off-rescue', cue: 'incident' }, 'day-incident'],
    [{ kind: 'day-off-rescue', cue: 'responding' }, 'day-responding'],
    [{ kind: 'day-off-rescue', cue: 'handoff' }, 'day-handoff'],
    [{ kind: 'moxie', cue: 'alert' }, 'moxie-alert'],
    [{ kind: 'moxie', cue: 'clue' }, 'moxie-find'],
    [{ kind: 'found' }, 'rescue-found'],
    [{ kind: 'stabilize-step', step: 1 }, 'rescue-step'],
    [{ kind: 'rescued', rescued: 1, total: 2 }, 'rescue-complete'],
    [{ kind: 'delivered', mode: 'snowcat' }, 'rescue-complete'],
    [{ kind: 'phase', phase: 'evacuation' }, 'rescue-complete'],
    [{ kind: 'phase', phase: 'debrief' }, 'completion'],
  ])('%j is felt as %s', (e, pattern) => {
    const sink = new Sink();
    const haptics = new SimHaptics(sink);
    const state = shiftState();
    haptics.handleEvent(event(e), state);
    expect(sink.ids).toEqual([pattern]);
    const cues = haptics.observe(state);
    expect(cues).toEqual([expect.objectContaining({ pattern, source: 'event', played: true, at: state.clock.shift })]);
    expect(cues[0].from).toContain(String(e.kind));
  });

  it.each([
    [{ kind: 'tour', cue: 'missing', guestId: 3 }, 'guest-separated'],
    [{ kind: 'tour', cue: 'fall', guestId: 3 }, 'guest-fallen'],
    [{ kind: 'tour', cue: 'found', guestId: 3 }, 'rescue-found'],
    [{ kind: 'tour', cue: 'rejoined', guestId: 3 }, 'rescue-complete'],
    [{ kind: 'tour', cue: 'handover', guestId: 3 }, 'rescue-complete'],
  ])('%j is felt as %s, and says which guest', (e, pattern) => {
    const sink = new Sink();
    const haptics = new SimHaptics(sink);
    const state = tourState();
    haptics.handleEvent(event(e), state);
    expect(sink.ids).toEqual([pattern]);
    expect(haptics.observe(state)).toEqual([expect.objectContaining({ pattern, source: 'event', guestId: 3, played: true })]);
  });

  it('feels nothing for what is the player\'s own doing, or is only news', () => {
    const quiet: Record<string, unknown>[] = [
      { kind: 'radio', message: { from: 'Dispatch', text: 'Copy.' } },
      { kind: 'toast', text: 'Marker placed', tone: 'info' },
      { kind: 'landmark', id: 'summit', name: 'Summit' },
      { kind: 'zone-status', zoneId: 'north-bowl', status: 'closed' },
      { kind: 'blast', zoneId: 'north-bowl', tool: 'cannon' },
      { kind: 'dig' },
      { kind: 'vehicle', what: 'mount' },
      { kind: 'vehicle', what: 'heli-landed' },
      { kind: 'weather', weather: 'storm' },
      { kind: 'restricted', zoneId: 'north-bowl' },
      { kind: 'ride', cue: 'hike', at: { x: 0, y: 0 } },
      { kind: 'ride', cue: 'clip-in', at: { x: 0, y: 0 } },
      { kind: 'phase', phase: 'opening' },
      { kind: 'phase', phase: 'incident' },
      ...['send', 'resume', 'no-scent', 'recall', 'tired', 'ready', 'dig'].map((cue) => ({ kind: 'moxie', cue })),
      ...['muster', 'beacons', 'lead-out', 'hold', 'follow', 'slow', 'gathered', 'called-back', 'handoff', 'lodge'].map((cue) => ({ kind: 'tour', cue })),
    ];
    const sink = new Sink();
    const haptics = new SimHaptics(sink);
    const state = tourState();
    for (const e of quiet) haptics.handleEvent(event(e), state);
    expect(sink.ids).toEqual([]);
    expect(haptics.observe(state)).toEqual([]);
  });

  it('feels a warning only when the trouble is a guest leaving the line', () => {
    const state = tourState();
    const guests = state.tour!.guests;
    const felt = (trouble: (typeof guests)[number]['trouble']): string[] => {
      const sink = new Sink();
      const haptics = new SimHaptics(sink);
      // The adapter reads the trouble off the state the rules wrote. A copy stands in for the rules having written it.
      const copy = { ...state, tour: { ...state.tour!, guests: guests.map((g) => (g.id === 2 ? { ...g, trouble } : g)) } } as MissionState;
      haptics.handleEvent(event({ kind: 'tour', cue: 'warning', guestId: 2 }), copy);
      return sink.ids;
    };
    for (const trouble of ['lagging', 'stopped', 'refusing', 'hesitating', null] as const) expect(felt(trouble)).toEqual([]);
    for (const trouble of ['drifting', 'missed-turn'] as const) expect(felt(trouble)).toEqual(['guest-boundary-margin']);
  });

  it('feels a bump by the speed going into it', () => {
    const gainAt = (speed: number): number => {
      const sink = new Sink();
      const haptics = new SimHaptics(sink);
      const state = new PlaygroundSim(PLAYGROUND_SEED).state;
      const copy = { ...state, player: { ...state.player, ride: { ...(state.player.ride as RideState), speed } } } as MissionState;
      haptics.handleEvent(event({ kind: 'ride', cue: 'bump', at: { x: 0, y: 0 } }), copy);
      return sink.plays[0].options?.gain as number;
    };
    expect(gainAt(0)).toBe(RIDE_FEEL.impactFloor);
    expect(gainAt(RIDE_RULES.tumbleAt * 0.8)).toBeCloseTo(0.8, 6);
    expect(gainAt(RIDE_RULES.tumbleAt * 3)).toBe(1);
  });

  it('marks the end of the day once', () => {
    const sink = new Sink();
    const haptics = new SimHaptics(sink);
    const state = shiftState();
    haptics.handleEvent(event({ kind: 'phase', phase: 'debrief' }), state);
    haptics.handleEvent(event({ kind: 'phase', phase: 'debrief' }), state);
    expect(sink.ids).toEqual(['completion']);
  });

  it('does not celebrate a tour that was called off', () => {
    const sink = new Sink();
    const haptics = new SimHaptics(sink);
    const state = tourState();
    const tour = state.tour!;
    const copy: MissionState = { ...state, tour: { ...tour, stats: { ...tour.stats, cancelled: 'plan' } } };
    haptics.handleEvent(event({ kind: 'phase', phase: 'debrief' }), copy);
    expect(sink.ids).toEqual([]);
  });

  it('writes down a cue the engine turned away, and why', () => {
    const refusing: HapticSink = { play: () => ({ ok: false, reason: 'cooldown' }), cancelPattern: () => 0 };
    const haptics = new SimHaptics(refusing);
    const state = shiftState();
    haptics.handleEvent(event({ kind: 'found' }), state);
    expect(haptics.observe(state)).toEqual([expect.objectContaining({ pattern: 'rescue-found', played: false, refused: 'cooldown' })]);
  });
});

// ---------------------------------------------------------------------------
// The ride
// ---------------------------------------------------------------------------

describe('the feel of a ride', () => {
  const riding = (patch: Partial<RideState>): RideState => ({ ...newRide('ski', { x: 0, y: 0 }), speed: 60, side: 1, phase: 'carve', intensity: 0.3, ...patch });

  it('grades a turn as nothing, gentle or aggressive from how hard the rules say it is', () => {
    expect(rideFeel(riding({ intensity: RIDE_FEEL.gentleFrom / 2 })).grade).toBe('none');
    expect(rideFeel(riding({ intensity: 0.3 })).grade).toBe('gentle');
    expect(rideFeel(riding({ intensity: RIDE_FEEL.aggressiveFrom + 0.1 })).grade).toBe('aggressive');
    // No edge in, braking, on the snow after a fall, or too slow for an edge to bite: no carve.
    expect(rideFeel(riding({ side: 0, intensity: 0.9 })).grade).toBe('none');
    expect(rideFeel(riding({ phase: 'brake', intensity: 0.9 })).grade).toBe('none');
    expect(rideFeel(riding({ down: 0.5, intensity: 0.9 })).grade).toBe('none');
    expect(rideFeel(riding({ speed: RIDE_FEEL.minSpeed - 1, intensity: 0.9 })).grade).toBe('none');
  });

  it('holds an aggressive carve until it has eased well off, so the grade does not flicker', () => {
    const between = (RIDE_FEEL.aggressiveFrom + RIDE_FEEL.aggressiveBelow) / 2;
    expect(rideFeel(riding({ intensity: between }), false).grade).toBe('gentle');
    expect(rideFeel(riding({ intensity: between }), true).grade).toBe('aggressive');
    expect(rideFeel(riding({ intensity: RIDE_FEEL.aggressiveBelow - 0.01 }), true).grade).toBe('gentle');
  });

  it('puts the edge under the finger on the side of the turn, and the heavy motor only behind a hard carve', () => {
    const right = rideFeel(riding({ side: 1, intensity: 0.3 })).carve;
    const left = rideFeel(riding({ side: -1, intensity: 0.3 })).carve;
    expect(right.rightTrigger).toBeGreaterThan(0);
    expect(right.leftTrigger).toBe(0);
    expect(left.leftTrigger).toBe(right.rightTrigger);
    expect(left.rightTrigger).toBe(0);
    expect(right.strong).toBe(0);
    const hard = rideFeel(riding({ intensity: 0.9 })).carve;
    expect(hard.strong).toBeGreaterThan(0);
    expect(hard.weak).toBeGreaterThan(right.weak);
    expect(hard.rightTrigger).toBeGreaterThan(right.rightTrigger);
  });

  it('feels rough snow by the snow the rules put under the rider, and a skidded stop by how hard it is', () => {
    const quiet = (r: RideState): boolean => rideFeel(r).rough.weak === 0 && rideFeel(r).rough.strong === 0;
    expect(quiet(riding({ surface: 'groomed' }))).toBe(true);
    expect(quiet(riding({ surface: 'powder' }))).toBe(true);
    expect(rideFeel(riding({ surface: 'wind-packed' })).rough.weak).toBeGreaterThan(rideFeel(riding({ surface: 'tracked' })).rough.weak);
    expect(rideFeel(riding({ surface: 'wind-packed', speed: 90 })).rough.weak).toBeGreaterThan(rideFeel(riding({ surface: 'wind-packed', speed: 30 })).rough.weak);
    const stop = rideFeel(riding({ phase: 'brake', braking: 0.9 })).rough;
    expect(stop.strong).toBeGreaterThan(0);
    expect(stop.strong).toBeGreaterThan(rideFeel(riding({ phase: 'brake', braking: 0.2 })).rough.strong);
  });

  it('takes its grain from how far the rider has gone, not from a random number or a clock', () => {
    for (let i = -5; i < 200; i++) {
      const g = grain(i, i % 7);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(1);
      expect(grain(i, i % 7)).toBe(g);
    }
    const spread = new Set(Array.from({ length: 64 }, (_, i) => Math.floor(grain(i) * 8)));
    expect(spread.size).toBeGreaterThanOrEqual(6);
    const at = (odometer: number): number => rideFeel(riding({ surface: 'wind-packed', odometer })).rough.weak;
    expect(at(1234)).toBe(at(1234));
    expect(new Set([0, 10, 20, 30, 40, 50, 60, 70].map(at)).size).toBeGreaterThan(3);
  });

  it('never asks for more than a motor has, whatever the ride', () => {
    for (const intensity of [0, 0.3, 0.7, 1, 4]) {
      for (const speed of [0, 20, 80, 400]) {
        for (const surface of ['groomed', 'wind-packed', 'deep'] as const) {
          const feel = rideFeel(riding({ intensity, speed, surface, braking: 1, odometer: speed * 7 }));
          for (const v of [...Object.values(feel.carve), ...Object.values(feel.rough)]) {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(1);
          }
        }
      }
    }
  });

  it('ticks on each new edge of a real run down the playground, and on nothing while a panel is up', () => {
    const sim = new PlaygroundSim(PLAYGROUND_SEED);
    const haptics = new GameHaptics({ output: nowhere() });
    const cues: HapticCue[] = [];
    const weave = (seconds: number, live: boolean): void => {
      for (let i = 0; i < seconds * 30; i++) {
        sim.setMoveInput({ x: Math.sin((i / 30 / 1.6) * Math.PI * 2) > 0 ? 1 : -1, y: 0.6 });
        sim.step(1 / 30);
        for (const e of sim.drainEvents()) haptics.event(e, sim.state);
        cues.push(...haptics.frame(sim.state, 1 / 30, { live }));
      }
    };
    weave(4, false);
    expect(cues).toEqual([]);
    expect(haptics.diagnostics().status).toBe('suspended');

    // Measure the live pass on the same groomed stretch; the first pass may
    // now carry far enough to end at a different pitch or next to a tree.
    expect(sim.goStation('groomed').ok).toBe(true);
    const edgesBefore = sim.state.player.ride!.edge;
    weave(8, true);
    const ticks = named(cues, 'carve-');
    expect(ticks.length).toBeGreaterThan(2);
    // Never more ticks than edges the rules counted.
    expect(count(cues, 'carve-gentle')).toBeLessThanOrEqual(sim.state.player.ride!.edge - edgesBefore);
    expect(ticks.every((c) => c.source === 'state')).toBe(true);
    expect(ticks.some((c) => c.played)).toBe(true);
    expect(haptics.diagnostics().status).not.toBe('suspended');
    expect(haptics.recent.length).toBeGreaterThan(0);
    expect(haptics.recent.length).toBeLessThanOrEqual(32);
  });
});

describe('pushing and tucking', () => {
  const ridingState = (gear: 'ski' | 'board', patch: Partial<RideState> = {}): MissionState => {
    const state = shiftState();
    state.player.gear = gear;
    state.player.mode = 'ski';
    state.player.ride = { ...newRide(gear, state.player.pos), speed: 60, ...patch };
    return state;
  };

  it('feels a board’s one-foot kick apart from a pole push, both under every alert', () => {
    for (const [gear, pattern] of [['ski', 'ride-push'], ['board', 'ride-kick']] as const) {
      const sink = new Sink();
      new SimHaptics(sink).handleEvent(event({ kind: 'ride', cue: 'push', at: { x: 0, y: 0 } }), ridingState(gear));
      expect(sink.ids).toEqual([pattern]);
    }
    const kick = HAPTIC_PATTERNS['ride-kick'];
    const pole = HAPTIC_PATTERNS['ride-push'];
    // The kick is on the heavy motor, the pole plant on the light one.
    expect(Math.max(...kick.segments.map((g) => g.strong ?? 0))).toBeGreaterThan(Math.max(...pole.segments.map((g) => g.strong ?? 0)));
    for (const alert of ['guest-separated', 'avalanche-warning', 'moxie-alert', 'day-incident'] as const) {
      expect(kick.priority).toBeLessThan(HAPTIC_PATTERNS[alert].priority);
      expect(HAPTIC_PATTERNS['ride-tuck'].priority).toBeLessThan(HAPTIC_PATTERNS[alert].priority);
    }
  });

  it('settles once into a tuck at speed, and not again until the rider has stood up', () => {
    const sink = new Sink();
    const haptics = new SimHaptics(sink);
    const state = ridingState('ski');
    const ride = state.player.ride!;
    const tucks = (): number => sink.ids.filter((id) => id === 'ride-tuck').length;
    const at = (tuck: number, speed = 60): void => {
      ride.tuck = tuck;
      ride.speed = speed;
      haptics.observe(state);
    };
    at(0);
    expect(tucks()).toBe(0);
    at(0.8);
    expect(tucks()).toBe(1);
    at(1);
    at(0.4);
    at(0.9);
    expect(tucks()).toBe(1);
    at(0.1);
    at(0.9);
    expect(tucks()).toBe(2);
    // Crouched standing still is nothing to feel.
    at(0.1, 5);
    at(0.9, 5);
    expect(tucks()).toBe(2);
    // With riding vibration off it is not felt at all.
    const quiet = new Sink();
    const off = new SimHaptics(quiet);
    off.setIntensity(0, 1);
    const still = ridingState('ski', { tuck: 0 });
    off.observe(still);
    still.player.ride!.tuck = 1;
    off.observe(still);
    expect(quiet.ids.filter((id) => id === 'ride-tuck')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Whole runs
// ---------------------------------------------------------------------------

describe('a guided tour with nothing going wrong', () => {
  it('feels each regroup and the finish, and no alarm of any kind', LONG, () => {
    const run = freshTour(TOUR_SEED);
    const { cues, events } = watch(run.sim);
    planTour(run, {});
    musterTour(run);
    run.sim.leadOut();
    rideLine(run, {});
    finishTour(run);
    expect(run.sim.state.phase).toBe('debrief');
    // Nothing went wrong, by the rules' own account.
    expect(events.some((e) => e.kind === 'tour' && (e.cue === 'missing' || e.cue === 'warning'))).toBe(false);
    expect(named(cues, 'guest-', 'avalanche-', 'moxie-', 'rescue-')).toEqual([]);
    expect(count(cues, 'regroup')).toBeGreaterThanOrEqual(3);
    expect(count(cues, 'completion')).toBe(1);
    expect(cues.every((c) => c.source !== 'derived')).toBe(true);
    // In the order they happened.
    for (let i = 1; i < cues.length; i++) expect(cues[i].at).toBeGreaterThanOrEqual(cues[i - 1].at);
    expect(cues.slice(-2).map((cue) => cue.pattern)).toEqual(['completion', 'bonus-unlocked']);
  });

  it('takes a run it joins part-way as it stands, and replays none of it', LONG, () => {
    const run = freshTour(TOUR_SEED);
    planTour(run, {});
    musterTour(run);
    run.sim.leadOut();
    const t = tourOf(run.sim);
    rideLine(run, {}, () => t.moment?.kind === 'regroup');
    expect(t.moment?.kind).toBe('regroup');

    const haptics = new GameHaptics({ output: nowhere() });
    expect(haptics.frame(run.sim.state, 1 / 60, { live: true })).toEqual([]);
    expect(haptics.frame(run.sim.state, 1 / 60, { live: true })).toEqual([]);
    // From here on it is heard as usual.
    const { cues } = watch(run.sim, haptics);
    rideLine(run, {}, () => cues.length > 0 && count(cues, 'regroup') > 0);
    expect(count(cues, 'regroup')).toBe(1);
    expect(cues.find((c) => c.pattern === 'regroup')).toMatchObject({ source: 'state', from: 'tour.moment', played: true });
  });
});

describe('a guest who misses a turn', () => {
  it('is felt at the boundary, then outside it, then as separated, in that order and for that guest', LONG, () => {
    const { cues, events, sim } = missedOnce();
    expect(sim.state.phase).toBe('debrief');
    const missing = events.find((e) => e.kind === 'tour' && e.cue === 'missing') as Extract<SimEvent, { kind: 'tour' }>;
    expect(missing).toBeDefined();
    const guest = missing.guestId;

    const margin = cues.findIndex((c) => c.pattern === 'guest-boundary-margin');
    const outside = cues.findIndex((c) => c.pattern === 'guest-boundary-outside');
    const separated = cues.findIndex((c) => c.pattern === 'guest-separated');
    expect(margin).toBeGreaterThanOrEqual(0);
    expect(outside).toBeGreaterThan(margin);
    expect(separated).toBeGreaterThan(outside);
    expect(cues[margin].guestId).toBe(guest);
    expect(cues[outside].guestId).toBe(guest);
    expect(cues[separated].guestId).toBe(guest);
    expect(cues[separated].source).toBe('event');

    // The first word is the rules' own: they named the trouble. Only the step beyond it is read off positions.
    expect(cues[margin].source).not.toBe('derived');
    expect(cues[outside].source).toBe('derived');
    expect(cues[outside].from).toMatch(/tour\.route/);
    expect(cues[margin].played && cues[outside].played && cues[separated].played).toBe(true);
  });

  it('raises no boundary alarm for anyone else, the search and the ride back to the line included', LONG, () => {
    const { cues, events } = missedOnce();
    const guest = (events.find((e) => e.kind === 'tour' && e.cue === 'missing') as Extract<SimEvent, { kind: 'tour' }>).guestId;
    const alarms = cues.filter((c) => c.pattern === 'guest-boundary-margin' || c.pattern === 'guest-boundary-outside');
    expect(alarms.map((c) => c.guestId)).toEqual([guest, guest]);
    // Everything derived is about the boundary, and nothing else ever is.
    for (const c of cues) if (c.source === 'derived') expect(c.pattern).toMatch(/^guest-boundary-/);
  });

  it('is felt the same way every time', LONG, () => {
    const again = missedTurn(true);
    expect(again.cues).toEqual(missedOnce().cues);
  });

  it('changes nothing about the run: the same tour with nothing watching ends in the same state', LONG, () => {
    const watched = missedOnce();
    const alone = missedTurn(false);
    expect(alone.events).toEqual(watched.events);
    expect(JSON.stringify(alone.sim.state)).toBe(JSON.stringify(watched.sim.state));
    expect(alone.sim.state.clock.shift).toBe(watched.sim.state.clock.shift);
  });
});

describe('a guest who drifts and is called back', () => {
  it('is felt at the boundary and then let go, with no separation', LONG, () => {
    const run = freshTour(TOUR_SEED);
    const { cues, events } = watch(run.sim);
    const t = tourOf(run.sim);
    planTour(run, { mark: ['chute-rib', 'glade-wells'] });
    musterTour(run);
    run.sim.leadOut();
    rideLine(run, {}, () => t.warnings.some((w) => w.kind === 'drifting'));
    expect(t.warnings.some((w) => w.kind === 'drifting')).toBe(true);
    run.pilot.run(1.5);
    run.sim.hold();
    run.pilot.run(12);
    run.sim.follow();
    rideLine(run);
    finishTour(run, 600);
    expect(run.sim.state.phase).toBe('debrief');
    expect(events.some((e) => e.kind === 'tour' && e.cue === 'missing')).toBe(false);

    const margin = cues.findIndex((c) => c.pattern === 'guest-boundary-margin');
    const clear = cues.findIndex((c) => c.pattern === 'guest-boundary-clear');
    expect(margin).toBeGreaterThanOrEqual(0);
    expect(clear).toBeGreaterThan(margin);
    expect(cues[margin].source).not.toBe('derived');
    expect(count(cues, 'guest-separated')).toBe(0);
    expect(count(cues, 'guest-boundary-outside')).toBe(0);
    expect(count(cues, 'guest-boundary-clear')).toBe(1);
  });
});

describe('a slide on a tour', () => {
  it('is felt when it runs and not a moment before: nothing warns of what the rules keep hidden', LONG, () => {
    const run = freshTour(TOUR_LOADED_SEED);
    const { cues, events } = watch(run.sim);
    let slideAt = Infinity;
    const step = run.sim.step.bind(run.sim);
    run.sim.step = (dt: number): void => {
      step(dt);
      if (run.sim.state.slides.length > 0) slideAt = Math.min(slideAt, run.sim.state.clock.shift);
    };
    planTour(run, { kestrel: 'recheck-only' });
    musterTour(run);
    run.sim.leadOut();
    guideDown(run, {}, {});
    finishTour(run, 600);
    expect(run.sim.state.phase).toBe('debrief');
    expect(tourOf(run.sim).incidents.some((i) => i.kind === 'avalanche')).toBe(true);
    expect(Number.isFinite(slideAt)).toBe(true);

    const avalanche = named(cues, 'avalanche-');
    expect(avalanche.length).toBeGreaterThanOrEqual(1);
    expect(avalanche.every((c) => c.at >= slideAt)).toBe(true);
    expect(avalanche.every((c) => c.source !== 'derived')).toBe(true);
    expect(avalanche[0].at).toBeCloseTo(slideAt, 1);
    expect(avalanche[0].played).toBe(true);
    expect(count(cues, 'avalanche-warning')).toBe(0);
    // Up to the slide, a loaded slope feels exactly like a sound one: regroups and the Lead's own riding.
    const before = cues.filter((c) => c.at < slideAt);
    expect(named(before, 'guest-', 'avalanche-', 'moxie-', 'rescue-')).toEqual([]);

    // The rescue that follows is the rules' events, one for one.
    const of = (kind: SimEvent['kind']): number => events.filter((e) => e.kind === kind).length;
    expect(count(cues, 'rescue-step')).toBe(of('stabilize-step'));
    expect(count(cues, 'moxie-alert')).toBe(events.filter((e) => e.kind === 'moxie' && e.cue === 'alert').length);
    expect(count(cues, 'moxie-alert')).toBeGreaterThanOrEqual(1);
    expect(count(cues, 'completion')).toBe(1);
  });
});

describe('a patrol shift', () => {
  it('feels the slide, the search, the rescue and the end of the day from the rules\' own events', LONG, () => {
    const sim = new MissionSim(DEFAULT_SEED);
    const { cues, events } = watch(sim);
    const plan = { stageCat: true, evac: 'snowcat' as const, useMoxie: true };
    const run = { sim, pilot: new Autopilot(sim) };
    briefing(sim, plan);
    opening(run, plan);
    const approach = respond(run, plan);
    rescueEveryone(run, plan);
    evacuate(run, plan, approach);
    run.pilot.runUntil(() => sim.state.phase === 'debrief', 600);
    expect(sim.state.phase).toBe('debrief');

    const first = (pattern: string): number => cues.findIndex((c) => c.pattern === pattern);
    expect(first('avalanche-active')).toBeGreaterThanOrEqual(0);
    expect(first('moxie-alert')).toBeGreaterThan(first('avalanche-active'));
    expect(first('rescue-found')).toBeGreaterThan(first('moxie-alert'));
    expect(first('rescue-step')).toBeGreaterThan(first('rescue-found'));
    expect(first('rescue-complete')).toBeGreaterThan(first('rescue-step'));
    expect(first('completion')).toBe(cues.length - 1);
    expect(count(cues, 'completion')).toBe(1);

    const of = (test: (e: SimEvent) => boolean): number => events.filter(test).length;
    expect(count(cues, 'rescue-found')).toBe(of((e) => e.kind === 'found'));
    expect(count(cues, 'rescue-step')).toBe(of((e) => e.kind === 'stabilize-step'));
    expect(count(cues, 'moxie-alert')).toBe(of((e) => e.kind === 'moxie' && e.cue === 'alert'));
    // No tour, no guests on a line: nothing is ever read off positions.
    expect(cues.every((c) => c.source !== 'derived')).toBe(true);
    expect(named(cues, 'guest-')).toEqual([]);
    // The slide that is felt is one the rules released, and it is felt as often as they released one.
    expect(count(cues, 'avalanche-active')).toBeLessThanOrEqual(of((e) => e.kind === 'slide' && e.slideKind !== 'controlled'));
    expect(cues[first('avalanche-active')]).toMatchObject({ source: 'state', from: 'slides' });
  });
});

describe('the one object App holds', () => {
  it('stops everything and forgets the run on a restart', () => {
    const haptics = new GameHaptics({ output: nowhere() });
    const state = shiftState();
    haptics.event(event({ kind: 'found' }), state);
    expect(haptics.frame(state, 1 / 60, { live: true }).map((c) => c.pattern)).toEqual(['rescue-found']);
    expect(haptics.engine.isPlaying('rescue-found')).toBe(true);
    expect(haptics.recent.length).toBe(1);
    haptics.restart();
    expect(haptics.engine.isPlaying('rescue-found')).toBe(false);
    expect(haptics.recent).toEqual([]);
    // The same pattern is free to play at once in the new run: no cooldown is carried over.
    haptics.event(event({ kind: 'found' }), shiftState());
    expect(haptics.engine.isPlaying('rescue-found')).toBe(true);
  });

  it('plays nothing while switched off, and still says what it would have played', () => {
    const haptics = new GameHaptics({ output: nowhere() });
    haptics.setEnabled(false);
    const state = shiftState();
    haptics.frame(state, 1 / 60, { live: true });
    haptics.event(event({ kind: 'found' }), state);
    const cues = haptics.frame(state, 1 / 60, { live: true });
    expect(cues).toEqual([expect.objectContaining({ pattern: 'rescue-found', played: false, refused: 'disabled' })]);
    expect(haptics.diagnostics().status).toBe('off');
    expect(haptics.engine.isPlaying('rescue-found')).toBe(false);
  });

  it('falls silent when something comes up in front of the game', () => {
    const haptics = new GameHaptics({ output: nowhere() });
    const state = shiftState();
    haptics.frame(state, 1 / 60, { live: true });
    haptics.event(event({ kind: 'found' }), state);
    haptics.frame(state, 1 / 60, { live: true });
    haptics.frame(state, 1 / 30, { live: true });
    expect(Math.max(...Object.values(haptics.engine.current))).toBeGreaterThan(0);
    haptics.frame(state, 1 / 30, { live: false });
    expect(Math.max(...Object.values(haptics.engine.current))).toBe(0);
    expect(haptics.diagnostics().status).toBe('suspended');
  });

  it('works with no controller and no Gamepad API at all', async () => {
    const haptics = new GameHaptics();
    const state = shiftState();
    haptics.event(event({ kind: 'found' }), state);
    expect(() => {
      for (let i = 0; i < 30; i++) haptics.frame(state, 1 / 60, { live: true, pad: 0 });
    }).not.toThrow();
    const d = haptics.diagnostics();
    expect(['no-gamepad-api', 'no-controller']).toContain(d.status);
    expect(d.summary.length).toBeGreaterThan(0);
    expect((await haptics.test()).ok).toBe(false);
    haptics.dispose();
  });
});
