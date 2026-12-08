// The Echo Probe on a controller: when A is the probe's, what its card says, what each answer feels like, and the
// tutorial that is shown once. The search itself is the real rules, played through their public commands.

import { describe, expect, it } from 'vitest';
import { XB } from '../src/app/gamepad';
import type { HapticSink } from '../src/app/haptic-events';
import { SimHaptics } from '../src/app/haptic-events';
import { HAPTIC_PATTERNS } from '../src/app/haptic-patterns';
import type { PlayOptions, PlayResult } from '../src/app/haptics';
import type { ProbeHost } from '../src/app/probe-pad';
import { PROBE_HAPTICS, PROBE_PAD, ProbePad, probeGain, probeGuide, probeInReach, probeSignal, probeStage, probeTakesA, probeTutorialShown } from '../src/app/probe-pad';
import { Autopilot } from '../src/sim/autopilot';
import { MissionSim } from '../src/sim/mission';
import { DEFAULT_SEED, TOUR_SEED } from '../src/sim/scenario';
import { PROBE, probeReading } from '../src/sim/search';
import { TourSim } from '../src/sim/tour';
import type { AbilityId, MissionState, ProbeReading, SimEvent } from '../src/sim/types';
import { probePadCard, probePadTutorial } from '../src/ui/probe-panels';
import type { ShiftRun } from './shift';
import { briefing, opening, respond } from './shift';

const LONG = { timeout: 120000 };
const PLAN = { stageCat: true, evac: 'snowcat' as const, useMoxie: true };

interface Hands extends ProbeHost {
  controllerActive: boolean;
  view: string;
  modal: boolean;
  padHud: boolean;
  padTool: AbilityId | null;
  now: number;
  settings: { probePadHintSeen: boolean };
  saved: { probePadHintSeen: boolean }[];
}

/** A controller in hand, out on the snow as the Lead, with the tutorial already put away unless a test says otherwise. */
function hands(sim: MissionSim, patch: Partial<Hands> = {}): Hands {
  const h: Hands = {
    controllerActive: true,
    view: 'field',
    modal: false,
    padHud: false,
    padTool: null,
    now: 100,
    settings: { probePadHintSeen: true },
    sim,
    saved: [],
    saveSettings(p) {
      h.saved.push(p);
      h.settings = { ...h.settings, ...p };
    },
    ...patch,
  };
  return h;
}

/** A shift played to the dispatch: the slide has run, somebody is under it, and the Lead is still on the snowmobile. */
function dispatched(): ShiftRun {
  const sim = new MissionSim(DEFAULT_SEED);
  const run = { sim, pilot: new Autopilot(sim) };
  briefing(sim, PLAN);
  opening(run, PLAN);
  return run;
}

/** On from there: ridden in, stepped off and walked onto the debris. */
function onDebris(): ShiftRun {
  const run = dispatched();
  respond(run, PLAN);
  return run;
}

/** What App does with a controller's ping: the rules' own command, and the refusal kept for the card. */
function press(h: Hands, pad: ProbePad): boolean {
  const result = (h.sim as MissionSim).ping();
  if (!result.ok) pad.refuse(h, result.reason);
  return result.ok;
}

const reading = (distance: number, previous: number | null): ProbeReading => probeReading(distance, previous, 0, { x: 0, y: 0 });

class Sink implements HapticSink {
  plays: { id: string; options?: PlayOptions }[] = [];
  play(id: string, options?: PlayOptions): PlayResult {
    this.plays.push({ id, options });
    return { ok: true, voice: this.plays.length };
  }
  cancelPattern(): number {
    return 0;
  }
}

describe('what a reading amounts to', () => {
  it('is confirmed on a strike, improving when closer, weak with nothing to follow, steady otherwise', () => {
    expect(probeSignal(reading(PROBE.strike - 1, null))).toBe('confirmed');
    expect(probeSignal(reading(PROBE.strike - 1, PROBE.strike - 2))).toBe('confirmed');
    expect(probeSignal(reading(100, 130))).toBe('improving');
    expect(probeSignal(reading(PROBE.faint - 5, PROBE.faint + 30))).toBe('improving');
    // No signal, and a faint one that is no better.
    expect(probeSignal(reading(PROBE.faint + 50, null))).toBe('weak');
    expect(probeSignal(reading(PROBE.faint + 50, PROBE.faint + 90))).toBe('weak');
    expect(probeSignal(reading(PROBE.faint - 5, null))).toBe('weak');
    expect(probeSignal(reading(PROBE.faint - 5, PROBE.faint - 5))).toBe('weak');
    // A good signal that is falling away is nothing to walk toward either.
    expect(probeSignal(reading(60, 30))).toBe('weak');
    // There, and no better than the last: the first ping on a signal, or one that has not moved.
    expect(probeSignal(reading(60, null))).toBe('steady');
    expect(probeSignal(reading(60, 61))).toBe('steady');
  });

  it('is felt fuller the stronger the signal, and never louder than a strike', () => {
    const gains = [PROBE.faint + 50, PROBE.faint - 5, PROBE.fair - 5, PROBE.strong - 5, PROBE.veryStrong - 5].map((d) => probeGain(reading(d, null)));
    for (let i = 1; i < gains.length; i++) expect(gains[i]).toBeGreaterThanOrEqual(gains[i - 1]);
    expect(gains[0]).toBeGreaterThan(0);
    expect(gains[gains.length - 1]).toBeLessThanOrEqual(1);
    expect(probeGain(reading(PROBE.strike - 1, null))).toBe(1);
  });
});

describe('what a reading feels like', () => {
  const ids = Object.values(PROBE_HAPTICS);
  const pulses = (id: keyof typeof HAPTIC_PATTERNS): number => HAPTIC_PATTERNS[id].segments.filter((s) => (s.weak ?? 0) + (s.strong ?? 0) > 0).length;
  const heavy = (id: keyof typeof HAPTIC_PATTERNS): number => Math.max(...HAPTIC_PATTERNS[id].segments.map((s) => s.strong ?? 0));

  it('has a pattern of its own for weak, steady, improving and confirmed', () => {
    expect(new Set(ids).size).toBe(4);
    for (const id of ids) expect(HAPTIC_PATTERNS[id]).toBeDefined();
    // One tick or two beats, and only a strike lands on the heavy motor.
    expect(pulses('probe-weak')).toBe(1);
    expect(heavy('probe-weak')).toBe(0);
    expect(pulses('probe-improving')).toBe(2);
    expect(heavy('probe-confirmed')).toBeGreaterThan(2 * heavy('probe-improving'));
    expect(heavy('probe-steady')).toBeGreaterThan(0);
    const length = (id: keyof typeof HAPTIC_PATTERNS): number => HAPTIC_PATTERNS[id].segments.reduce((sum, s) => sum + s.ms, 0);
    expect(length('probe-weak')).toBeLessThan(length('probe-steady'));
    expect(length('probe-steady')).toBeLessThan(length('probe-improving'));
    expect(length('probe-improving')).toBeLessThan(length('probe-confirmed'));
  });

  it('never gets in the way of an alert about a person or a slide', () => {
    for (const id of ids) {
      for (const alert of ['guest-boundary-margin', 'guest-separated', 'guest-fallen', 'moxie-alert', 'moxie-find', 'avalanche-active'] as const) {
        expect(HAPTIC_PATTERNS[id].priority).toBeLessThan(HAPTIC_PATTERNS[alert].priority);
      }
    }
    expect(HAPTIC_PATTERNS['probe-confirmed'].priority).toBeGreaterThan(HAPTIC_PATTERNS['probe-improving'].priority);
  });

  it.each([
    [reading(PROBE.faint - 5, null), 'probe-weak'],
    [reading(60, null), 'probe-steady'],
    [reading(100, 130), 'probe-improving'],
    [reading(PROBE.strike - 1, 30), 'probe-confirmed'],
  ])('plays one cue for the rules\' own probe event (%#)', (r, pattern) => {
    const sink = new Sink();
    const haptics = new SimHaptics(sink);
    const state = new MissionSim(DEFAULT_SEED).state;
    haptics.handleEvent({ kind: 'probe', reading: r } as SimEvent, state);
    expect(sink.plays.map((p) => p.id)).toEqual([pattern]);
    expect(sink.plays[0].options?.gain).toBeCloseTo(probeGain(r));
    expect(haptics.observe(state)).toEqual([expect.objectContaining({ pattern, source: 'event', from: `probe:${probeSignal(r)}`, played: true })]);
  });

  it('does not pulse on a reading without a signal', () => {
    const sink = new Sink();
    const state = new MissionSim(DEFAULT_SEED).state;
    new SimHaptics(sink).handleEvent({ kind: 'probe', reading: reading(PROBE.faint + 50, null) } as SimEvent, state);
    expect(sink.plays).toEqual([]);
  });

  it('is not felt by the hands that are on Moxie when the Lead pings by themselves', () => {
    const sink = new Sink();
    const state = new MissionSim(DEFAULT_SEED).state;
    state.control.owner = 'moxie';
    new SimHaptics(sink).handleEvent({ kind: 'probe', reading: reading(60, null) } as SimEvent, state);
    expect(sink.plays).toEqual([]);
  });
});

describe('where the search stands for the probe', () => {
  it('offers the probe on a tour for a slide, and leaves it a tool to pick for a guest who wandered off', () => {
    const state = new TourSim(TOUR_SEED).state;
    const person = { name: 'Guest', status: 'unlocated', locatedBy: null, excavated: false };
    const missing = (kind: 'missing' | 'avalanche', patch: Record<string, unknown> = {}): MissionState =>
      ({ ...state, phase: 'incident', people: [person], tour: { ...state.tour!, alert: { ...state.tour!.alert, kind } }, ...patch }) as unknown as MissionState;
    expect(probeStage(state)).toBe('idle');
    expect(probeStage(missing('avalanche'))).toBe('search');
    expect(probeStage(missing('missing'))).toBe('idle');
    // A strike is a strike, however the probe came to be used.
    expect(probeStage(missing('missing', { search: { ...state.search, strike: { x: 0, y: 0 } } }))).toBe('dig');
    expect(probeStage(missing('avalanche', { patient: { name: 'Guest' } }))).toBe('idle');
    expect(probeStage(missing('avalanche', { people: [{ ...person, excavated: true }] }))).toBe('idle');
  });
});

describe('the probe on a controller, through a real search', () => {
  it('stays out of the way until there is someone to search for', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    const h = hands(sim, { settings: { probePadHintSeen: false } });
    const pad = new ProbePad();
    expect(probeStage(sim.state)).toBe('idle');
    expect(probeTakesA(h)).toBe(false);
    expect(probeGuide(h, pad)).toBeNull();
    expect(probeTutorialShown(h)).toBe(false);
    expect(probePadCard(h, pad)).toBe('');
    expect(probePadTutorial(h, true)).toBe('');
    // Picked by hand outside a search, it has the line every picked tool has, not the card.
    expect(probeGuide(hands(sim, { padTool: 'probe' }), pad)).toBeNull();
  });

  it('waits for the Lead to be in reach of the search, and leaves the ride in alone', LONG, () => {
    const run = dispatched();
    const { sim } = run;
    const s = sim.state;
    const pad = new ProbePad();
    const h = hands(sim, { settings: { probePadHintSeen: false } });
    expect(s.phase).toBe('incident');
    expect(probeStage(s)).toBe('search');
    expect(s.player.mode).toBe('snowmobile');
    // A search is on, a long way off: nothing on screen, nothing new on A.
    const area = s.incident!.searchArea;
    expect(Math.hypot(s.player.pos.x - area.center.x, s.player.pos.y - area.center.y)).toBeGreaterThan(area.radius + PROBE.faint);
    expect(probeInReach(s)).toBe(false);
    expect(probeTakesA(h)).toBe(false);
    expect(probeGuide(h, pad)).toBeNull();
    expect(probeTutorialShown(h)).toBe(false);
    // Picked by hand it is in hand wherever the Lead is, and says what it needs.
    const picked = probeGuide(hands(sim, { padTool: 'probe' }), pad)!;
    expect(picked).toMatchObject({ stage: 'search', by: 'player', cue: 'ready', headline: 'On foot only', prompt: null });
    expect(picked.next).toMatch(/snowmobile/);

    // In reach is the area dispatch gave plus as far as the probe hears, and no further.
    const from = { ...s.player.pos };
    s.player.pos = { x: area.center.x + area.radius + PROBE.faint - 1, y: area.center.y };
    expect(probeInReach(s)).toBe(true);
    // Still on the sled: the card names the probe and how to get onto foot, and A is still the sled's.
    const riding = probeGuide(h, pad)!;
    expect(riding).toMatchObject({ stage: 'search', by: 'context', cue: 'ready', headline: 'On foot only', prompt: null });
    expect(riding.next).toMatch(/snowmobile/);
    expect(probeTakesA(h)).toBe(false);
    expect(probeTutorialShown(h)).toBe(true);
    s.player.pos = { x: area.center.x + area.radius + PROBE.faint + 1, y: area.center.y };
    expect(probeInReach(s)).toBe(false);
    // An area Moxie has alerted on is in reach too, wherever it is.
    s.search.markers.push({ id: 999, kind: 'alert', center: { x: s.player.pos.x + 60, y: s.player.pos.y }, radius: 40, label: 'Alert', at: 0 });
    expect(probeInReach(s)).toBe(true);
    s.search.markers.pop();
    s.player.pos = from;

    // Ridden in and walked onto the debris, it is in hand.
    respond(run, PLAN);
    expect(probeInReach(s)).toBe(true);
    expect(probeTakesA(h)).toBe(true);
    expect(probeGuide(h, pad)).toMatchObject({ stage: 'search', by: 'context', cue: 'ready', prompt: { label: 'Ping', locked: false } });
  });

  it('gives A to the probe on foot with nothing else to press it for, and reads every answer back', LONG, () => {
    const { sim, pilot } = onDebris();
    const s = sim.state;
    const pad = new ProbePad();
    const h = hands(sim);
    expect(s.player.mode).toBe('foot');
    expect(sim.currentInteraction()).toBeNull();
    expect(probeTakesA(h)).toBe(true);

    const before = JSON.stringify(s);
    const ready = probeGuide(h, pad)!;
    expect(ready).toMatchObject({ stage: 'search', by: 'context', cue: 'ready', prompt: { label: 'Ping', locked: false }, settling: 0 });
    expect(ready.next).toMatch(/\[A\].*first reading/);
    // Reading the card is only reading.
    expect(JSON.stringify(s)).toBe(before);

    // Only where the controller is driving the Lead on the snow.
    for (const patch of [{ controllerActive: false }, { view: 'ops' }, { modal: true }, { padHud: true }] as Partial<Hands>[]) {
      expect(probeTakesA(hands(sim, patch))).toBe(false);
      expect(probeGuide(hands(sim, patch), pad)).toBeNull();
    }
    sim.setPaused(true);
    expect(probeTakesA(h)).toBe(false);
    expect(probeGuide(h, pad)).toBeNull();
    sim.setPaused(false);

    // A tool picked with a bumper comes first, as it always has. Picking the probe keeps the card and adds the way out.
    expect(probeTakesA(hands(sim, { padTool: 'snowcat' }))).toBe(false);
    expect(probeGuide(hands(sim, { padTool: 'snowcat' }), pad)).toBeNull();
    expect(probeTakesA(hands(sim, { padTool: 'probe' }))).toBe(false);
    expect(probeGuide(hands(sim, { padTool: 'probe' }), pad)).toMatchObject({ by: 'player', prompt: { label: 'Ping', locked: false } });
    expect(probePadCard(hands(sim, { padTool: 'probe' }), pad)).toMatch(/xbox-key--b[^>]*>B<\/kbd> Cancel/);

    // The first ping. The card says what the rules' reading says, and the probe settles before the next.
    expect(press(h, pad)).toBe(true);
    const first = s.search.lastReading!;
    const after = probeGuide(h, pad)!;
    expect(after.cue).toBe(probeSignal(first));
    expect(after.prompt).toEqual({ label: 'Settling', locked: true });
    expect(after.settling).toBeCloseTo(1);
    expect(after.serial).not.toBe(ready.serial);
    // A is still the probe's while it settles, so the press is answered by the rules and not by "nothing to do here".
    expect(probeTakesA(h)).toBe(true);

    // Pressed too soon: refused by the rules, in their words, and nothing about the search has moved.
    const pings = s.search.pings;
    expect(press(h, pad)).toBe(false);
    expect(s.search.pings).toBe(pings);
    const refused = probeGuide(h, pad)!;
    expect(refused).toMatchObject({ cue: 'invalid', headline: 'Probe settling', stage: 'search' });
    expect(refused.next).toBe(after.next);
    expect(probePadCard(h, pad)).toContain('probe-pad--invalid');
    // It goes by itself after a moment...
    h.now += PROBE_PAD.refusalShown + 0.1;
    expect(probeGuide(h, pad)!.cue).toBe(probeSignal(first));
    // ...or as soon as there is a reading to show instead.
    pilot.runUntil(() => s.search.pingCooldown <= 0, 5);
    expect(probeGuide(h, pad)!.prompt).toEqual({ label: 'Ping', locked: false });
    h.now += 10;
    pilot.run(0.2);
    expect(press(h, pad)).toBe(true);
    expect(press(h, pad)).toBe(false);
    expect(probeGuide(h, pad)!.cue).toBe('invalid');
    pilot.runUntil(() => s.search.pingCooldown <= 0, 5);
    expect(press(h, pad)).toBe(true);
    expect(probeGuide(h, pad)!.cue).toBe(probeSignal(s.search.lastReading!));
  });

  it('leaves A to whatever else is on offer, and says so', LONG, () => {
    const { sim } = onDebris();
    const s = sim.state;
    const h = hands(sim);
    // The sled is parked beside the Lead, in the search.
    s.snowmobile.pos = { ...s.player.pos };
    const action = sim.currentInteraction()!;
    expect(action).toMatchObject({ id: 'mount', ok: true });
    expect(probeTakesA(h)).toBe(false);
    const guide = probeGuide(h, new ProbePad())!;
    expect(guide.prompt).toBeNull();
    expect(guide.next).toContain(action.label);
    expect(guide.next).toContain('[LB/RB]');
    // Picked by hand it is the probe's again, interaction or not: the rule the bumpers have always had.
    expect(probeGuide(hands(sim, { padTool: 'probe' }), new ProbePad())!.prompt).toEqual({ label: 'Ping', locked: false });
  });

  it('follows the search to a strike, hands A to the shovel, and goes when the guest is out', LONG, () => {
    const { sim, pilot } = onDebris();
    const s = sim.state;
    const pad = new ProbePad();
    const h = hands(sim);
    const cues = new Set<string>();
    const note = (): void => {
      const guide = probeGuide(h, pad);
      if (guide) cues.add(guide.cue);
    };
    const step = sim.step.bind(sim);
    sim.step = (dt: number): void => {
      step(dt);
      note();
    };
    pilot.sweepForSignal();
    expect(pilot.homeIn()).toBe(true);
    note();
    // Homing in by the trend alone goes through every answer there is.
    expect([...cues].sort()).toEqual(['confirmed', 'improving', 'ready', 'steady', 'weak']);

    expect(probeStage(s)).toBe('dig');
    expect(probeTakesA(h)).toBe(false);
    expect(sim.currentInteraction()?.id).toBe('dig');
    const struck = probeGuide(h, pad)!;
    expect(struck).toMatchObject({ stage: 'dig', cue: 'confirmed', headline: 'Strike confirmed', next: 'Hold [A] to dig', prompt: { label: 'Dig (hold)', locked: false } });
    expect(probePadCard(h, pad)).toContain('probe-pad--confirmed');

    // Pinging a confirmed spot is refused by the rules, and the next step is still the shovel.
    expect(press(hands(sim, { padTool: 'probe' }), pad)).toBe(false);
    expect(probeGuide(h, pad)).toMatchObject({ cue: 'invalid', headline: 'Location confirmed. Dig', next: 'Hold [A] to dig' });

    // Walked off the spot: back to it.
    const spot = { ...s.player.pos };
    s.player.pos = { x: spot.x + 200, y: spot.y };
    h.now += 10;
    expect(probeGuide(h, pad)).toMatchObject({ cue: 'confirmed', next: 'Go back to the strike marker to dig', prompt: null });
    s.player.pos = spot;

    expect(pilot.dig()).toBe(true);
    expect(s.patient).not.toBeNull();
    expect(probeStage(s)).toBe('idle');
    expect(probeGuide(h, pad)).toBeNull();
    expect(probeTakesA(h)).toBe(false);
    // Refused out of a search, the reason is still shown for its moment, with nothing to add.
    expect(press(h, pad)).toBe(false);
    expect(probeGuide(h, pad)).toMatchObject({ stage: 'idle', cue: 'invalid', next: '', prompt: null });
    expect(probeGuide(h, pad)!.headline).toBe(sim.checkPing());
  });

  it('changes nothing the rules decide: the bindings, the settle time and how close a strike has to be', () => {
    expect(XB).toEqual({ a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, view: 8, menu: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15 });
    expect(PROBE).toEqual({ cooldown: 1.4, strike: 20, veryStrong: 45, strong: 90, fair: 140, faint: 190 });
  });
});

describe('the card', () => {
  it('shows the tool, the button, the answer and the next step, and flashes once for each new answer', LONG, () => {
    const { sim, pilot } = onDebris();
    const pad = new ProbePad();
    const h = hands(sim);
    const ready = probePadCard(h, pad);
    expect(ready).toContain('class="pad-status probe-pad probe-pad--ready"');
    expect(ready).toContain('<b>Echo Probe</b>');
    expect(ready).toMatch(/xbox-key--a[^>]*>A<\/kbd> Ping/);
    expect(ready).toMatch(/<b>Next<\/b> Press <kbd class="xbox-key xbox-key--a">A<\/kbd> for a first reading/);

    const flash = (html: string): string => /data-key="(flash-[^"]*)"/.exec(html)![1];
    press(h, pad);
    const one = probePadCard(h, pad);
    expect(one).toContain(`probe-pad--${probeSignal(sim.state.search.lastReading!)}`);
    expect(one).toContain('Settling');
    expect(flash(one)).not.toBe(flash(ready));
    // The same answer a moment later is the same flash: it is not played again every frame.
    pilot.run(0.3);
    expect(flash(probePadCard(h, pad))).toBe(flash(one));
    press(h, pad);
    expect(flash(probePadCard(h, pad))).not.toBe(flash(one));
  });

  it('writes a reason from the rules as text, never as markup', LONG, () => {
    const { sim } = onDebris();
    const pad = new ProbePad();
    const h = hands(sim);
    pad.refuse(h, 'Stabilise <b>Ada</b> & wait');
    const html = probePadCard(h, pad);
    expect(html).toContain('Stabilise &lt;b&gt;Ada&lt;/b&gt; &amp; wait');
    expect(html).not.toContain('<b>Ada</b>');
  });
});

describe('the tutorial', () => {
  it('comes up with the first search, stays until B, and is remembered', LONG, () => {
    const { sim } = onDebris();
    const pad = new ProbePad();
    const h = hands(sim, { settings: { probePadHintSeen: false } });
    expect(probeTutorialShown(h)).toBe(true);
    const card = probePadTutorial(h, true);
    for (const text of ['Echo Probe', 'Weak', 'Improving', 'Confirmed', 'Refused', 'one light tick', 'a rising double pulse', 'a solid thump', 'a double knock', 'Got it']) {
      expect(card).toContain(text);
    }
    expect(card).toMatch(/xbox-key--b[^>]*>B<\/kbd> Got it/);
    // With vibration off it does not promise anything that will not be felt.
    const quiet = probePadTutorial(h, false);
    expect(quiet).toContain('Improving');
    expect(quiet).not.toMatch(/pulse|tick|thump|knock/);

    // It is over the game, not in front of it: A still pings while it is up.
    expect(probeTakesA(h)).toBe(true);
    // Not while the controller is on a menu, so B there still means Back.
    expect(pad.dismissTutorial(hands(sim, { settings: { probePadHintSeen: false }, modal: true }))).toBe(false);

    expect(pad.dismissTutorial(h)).toBe(true);
    expect(h.saved).toEqual([{ probePadHintSeen: true }]);
    expect(probeTutorialShown(h)).toBe(false);
    expect(probePadTutorial(h, true)).toBe('');
    // B goes back to what it meant, and nothing is saved twice.
    expect(pad.dismissTutorial(h)).toBe(false);
    expect(h.saved).toHaveLength(1);
    // The card it explained is still there.
    expect(probePadCard(h, pad)).toContain('Echo Probe');
  });
});
