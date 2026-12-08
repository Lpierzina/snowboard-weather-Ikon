// The Echo Probe in a controller player's hands.
//
// In a search the probe is the tool for the job, so once the Lead is in reach of the search it is in hand without
// being picked: A pings where the Lead stands whenever nothing else is asking for A. LB / RB and the commands sheet
// still pick it, or any other tool, as they always have, and a tool picked that way still comes first. No button
// means anything it did not mean before.
//
// Nothing here changes what a ping hears, how close a strike has to be, that the Lead must be on foot or how long the
// probe takes to settle. A press goes to the same `ping()` the keyboard's 3 does. What is read is the public state,
// the rules' own answer to "may I ping", and the reason they gave when they refused.

import type { Vec } from '../sim/geometry';
import { dist } from '../sim/geometry';
import { PROBE, bandWords } from '../sim/search';
import type { AbilityId, Interaction, MissionState, ProbeReading } from '../sim/types';
import type { HapticPatternId } from './haptic-patterns';

/** What a reading amounts to for someone homing in: nothing to follow yet, holding, getting warmer, or there. */
export type ProbeSignal = 'weak' | 'steady' | 'improving' | 'confirmed';

/** `ready`: no reading yet. `invalid`: the last press was refused. Otherwise the last reading. */
export type ProbeCue = ProbeSignal | 'ready' | 'invalid';

/** `search`: someone is under the snow and nothing is confirmed. `dig`: a strike is confirmed and nobody is out yet. */
export type ProbeStage = 'idle' | 'search' | 'dig';

/** Tunable. Seconds a refused press stays on the card. */
export const PROBE_PAD = {
  refusalShown: 2.4,
} as const;

/** One pattern per reading. A refused press is `control-denied`, the knock every other refused press has. */
export const PROBE_HAPTICS: Record<ProbeSignal, HapticPatternId> = {
  weak: 'probe-weak',
  steady: 'probe-steady',
  improving: 'probe-improving',
  confirmed: 'probe-confirmed',
};

/**
 * A reading in one word, from what the rules put in it and nothing else. Weak is no signal, a faint one, or one that
 * is falling away: nothing to walk toward. Steady is a signal that is there and no better than the last.
 */
export function probeSignal(reading: ProbeReading): ProbeSignal {
  if (reading.band === 'strike') return 'confirmed';
  if (reading.bars > 0 && reading.trend === 'closer') return 'improving';
  if (reading.bars <= 1 || reading.trend === 'farther') return 'weak';
  return 'steady';
}

/** How full the pulse is: a strike is whole, anything else grows with the bars. */
export function probeGain(reading: ProbeReading): number {
  if (reading.band === 'strike') return 1;
  return 0.55 + 0.15 * Math.min(3, Math.max(0, reading.bars - 1));
}

/**
 * Where the search stands for the probe. On a guided tour the probe is offered for a slide, as the tour's own
 * objectives offer it; for a guest who has only wandered off it stays a tool to pick.
 */
export function probeStage(s: MissionState): ProbeStage {
  if (s.phase !== 'incident' || s.patient) return 'idle';
  if (s.search.strike) return 'dig';
  if (!s.people.some((p) => !p.excavated)) return 'idle';
  if (s.tour && s.tour.alert?.kind !== 'avalanche') return 'idle';
  return 'search';
}

/**
 * Whether the Lead is where a ping could be about the search: within the probe's range of the search area dispatch
 * gave, or of an area Moxie has alerted on. Both are on the map already. Further off the probe has nothing to say.
 */
export function probeInReach(s: MissionState): boolean {
  const at = s.player.pos;
  const near = (center: Vec, radius: number): boolean => dist(at, center) <= radius + PROBE.faint;
  if (s.incident && near(s.incident.searchArea.center, s.incident.searchArea.radius)) return true;
  return s.search.markers.some((m) => m.kind === 'alert' && near(m.center, m.radius));
}

/**
 * The stage as far as the hand is concerned. The search puts the probe in hand only once the Lead is in reach of it:
 * on the ride in A stays what it was and nothing is added to the screen. Picked by the player it is in hand anywhere.
 */
function probeOffer(s: MissionState, picked: boolean): ProbeStage {
  const stage = probeStage(s);
  return stage === 'search' && !picked && !probeInReach(s) ? 'idle' : stage;
}

/** The part of App this reads. App fits; so does a plain object in a test. */
export interface ProbeHost {
  readonly controllerActive: boolean;
  readonly view: string;
  readonly modal: boolean;
  readonly padHud: boolean;
  readonly padTool: AbilityId | null;
  /** Real seconds. */
  readonly now: number;
  readonly settings: { readonly probePadHintSeen: boolean };
  readonly sim: {
    readonly state: MissionState;
    checkPing(): string | null;
    currentInteraction(): Interaction | null;
  };
  saveSettings(patch: { probePadHintSeen: boolean }): void;
}

/** The Lead is in the player's hands, out on the snow, with nothing over it. */
function afield(host: ProbeHost): boolean {
  if (!host.controllerActive || host.view !== 'field' || host.modal || host.padHud) return false;
  const s = host.sim.state;
  return !s.paused && s.control.owner === 'lead';
}

/**
 * Whether A pings: a search is on and the Lead is in reach of it on foot, no tool has been picked and nothing is
 * offering itself to A.
 * A press while the probe is still settling is the probe's too, and is refused by the rules like any other.
 */
export function probeTakesA(host: ProbeHost): boolean {
  if (!afield(host) || host.padTool !== null) return false;
  const s = host.sim.state;
  return probeOffer(s, false) === 'search' && s.player.mode === 'foot' && host.sim.currentInteraction() === null;
}

/** The first time the probe is in hand for a search with a controller, until it is dismissed. */
export function probeTutorialShown(host: ProbeHost): boolean {
  if (host.settings.probePadHintSeen || !afield(host)) return false;
  if (host.padTool !== null && host.padTool !== 'probe') return false;
  return probeOffer(host.sim.state, host.padTool === 'probe') === 'search';
}

export interface ProbeGuide {
  stage: ProbeStage;
  /** How the probe came to be in hand: the search put it there, or the player picked it. */
  by: 'context' | 'player';
  cue: ProbeCue;
  /** The reading or the refusal, in a few words. */
  headline: string;
  /** What to do next. A controller button is written `[A]`. Empty when the headline has said it. */
  next: string;
  /** What A does here when it is the probe's or the shovel's. `locked` while the probe settles. */
  prompt: { label: string; locked: boolean } | null;
  /** 0..1: how much of the settle time is left. */
  settling: number;
  /** Changes with every new reading and every refusal, so a flash can be played once for each. */
  serial: string;
}

interface Refusal {
  reason: string;
  at: number;
  pings: number;
}

/** What App keeps for the probe: the last press the rules refused, for as long as it is shown. */
export class ProbePad {
  private refused: Refusal | null = null;

  /** The rules turned a ping down. Shown on the card until a reading replaces it or `PROBE_PAD.refusalShown` passes. */
  refuse(host: ProbeHost, reason: string): void {
    this.refused = { reason, at: host.now, pings: host.sim.state.search.pings };
  }

  refusal(host: ProbeHost): Refusal | null {
    const r = this.refused;
    if (!r) return null;
    const age = host.now - r.at;
    return age >= 0 && age < PROBE_PAD.refusalShown && host.sim.state.search.pings === r.pings ? r : null;
  }

  /** B on the tutorial: put it away for good. False when it is not up, so B goes on to mean what it meant. */
  dismissTutorial(host: ProbeHost): boolean {
    if (!probeTutorialShown(host)) return false;
    host.saveSettings({ probePadHintSeen: true });
    return true;
  }
}

function readingHeadline(reading: ProbeReading, signal: ProbeSignal): string {
  switch (signal) {
    case 'confirmed':
      return 'Strike confirmed';
    case 'improving':
      return 'Signal improving';
    case 'steady':
      return `${bandWords(reading.band)} signal`;
    default:
      return reading.bars === 0 ? 'No signal' : reading.trend === 'farther' ? 'Signal fading' : 'Weak signal';
  }
}

function searchStep(s: MissionState, reading: ProbeReading | null, signal: ProbeSignal | null): string {
  if (!reading || !signal) return 'Press [A] for a first reading';
  if (signal === 'improving') return reading.band === 'very-strong' ? 'Almost there: keep going and ping again' : 'Keep going this way and ping again';
  if (signal === 'steady') return reading.trend === 'first' ? 'Walk a few steps and ping again to see the trend' : 'No change: try another direction and ping again';
  if (reading.bars === 0) {
    const alerted = s.search.markers.some((m) => m.kind === 'alert' && (m.personId === undefined || !s.people[m.personId]?.excavated));
    return alerted ? "Walk to Moxie's alert area and ping again" : 'Walk further into the search area and ping again';
  }
  if (reading.trend === 'farther') return 'Turn back toward the stronger reading and ping again';
  return 'Try a few steps in a new direction and ping again';
}

/** Off the snow on something: how to get onto it on foot. */
function footStep(s: MissionState, action: Interaction | null): string {
  const p = s.player;
  if (p.mode === 'snowmobile') return action?.id === 'dismount' && action.ok ? 'Step off the snowmobile with [A], then ping' : 'Stop the snowmobile and step off, then ping';
  if (p.mode === 'ski') return `${p.gear === 'board' ? 'Step off your board' : 'Step out of your skis'} with [L3], then ping`;
  return 'Get out on foot to use the probe';
}

/**
 * The probe's card: the tool in hand, what A does, what the last press said and what to do next. Null when the probe
 * is not the tool in hand: out of a search or out of reach of it, with another tool picked, or with the controller on
 * a menu or on Moxie.
 */
export function probeGuide(host: ProbeHost, pad: ProbePad): ProbeGuide | null {
  if (!afield(host)) return null;
  const picked = host.padTool === 'probe';
  if (host.padTool !== null && !picked) return null;
  const s = host.sim.state;
  const stage = probeOffer(s, picked);
  const refusal = pad.refusal(host);
  // Out of a search, or not yet in reach of one, the probe is one tool among eight with the line every picked tool has.
  if (stage === 'idle' && !refusal) return null;

  const by = picked ? 'player' : 'context';
  const action = host.sim.currentInteraction();
  const last = stage === 'search' && s.search.lastReading?.band !== 'strike' ? s.search.lastReading : null;
  const signal = last ? probeSignal(last) : null;
  const settling = Math.min(1, Math.max(0, s.search.pingCooldown / PROBE.cooldown));
  const serial = refusal ? `x${refusal.at}` : last ? `r${last.at}` : stage;
  const guide = (cue: ProbeCue, headline: string, next: string, prompt: ProbeGuide['prompt']): ProbeGuide =>
    refusal ? { stage, by, cue: 'invalid', headline: refusal.reason, next, prompt, settling, serial } : { stage, by, cue, headline, next, prompt, settling, serial };

  if (stage === 'idle') return guide('invalid', '', '', null);

  if (stage === 'dig') {
    const dig = action?.id === 'dig' && action.ok;
    return guide('confirmed', 'Strike confirmed', dig ? 'Hold [A] to dig' : 'Go back to the strike marker to dig', dig ? { label: 'Dig (hold)', locked: false } : null);
  }

  const cue: ProbeCue = signal ?? 'ready';
  const headline = last && signal ? readingHeadline(last, signal) : 'Ready';
  if (s.player.mode !== 'foot') return guide(cue, 'On foot only', footStep(s, action), null);
  if (action && !picked) {
    return guide(cue, headline, `Here [A] is “${action.label}”. Step clear to ping, or pick the probe with [LB/RB]`, null);
  }
  return guide(cue, headline, searchStep(s, last, signal), settling > 0 ? { label: 'Settling', locked: true } : { label: 'Ping', locked: false });
}
