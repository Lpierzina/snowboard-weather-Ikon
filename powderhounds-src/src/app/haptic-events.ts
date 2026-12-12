// What the simulation says, turned into what the controller plays.
//
// Two things come out of the rules and nothing else is read: the events they emit, in order, and the public state
// after each step. Every cue here is one of those events, or a change in that state the rules made themselves, with
// one exception that says so on the cue: a guest's place against the marked line is read off positions (see
// haptic-boundary.ts), because the rules have no event for it. Nothing here writes to the state, calls a command or
// reads the hidden truth, so a run with a controller in the hand is the same run as one without.
//
// What is deliberately not here: a warning before a slide on a guided tour. The rules give none, because whether a
// slope will go is hidden until it does, and a rumble that knew would be telling.
//
import { clamp, smoothstep } from '../sim/geometry';
import { findLiftRider, LIFTS } from '../sim/lifts';
import type { RideState } from '../sim/riding';
import { RIDE, RIDE_RULES } from '../sim/riding';
import { SNOW } from '../sim/snow';
import type { FreerideCue, HeliCue, MissionState, SimEvent, TourCue } from '../sim/types';
import type { BoundaryZone } from './haptic-boundary';
import { GUEST_BOUNDARY, GuestBoundary } from './haptic-boundary';
import type { HapticPatternId } from './haptic-patterns';
import { installHapticPatterns } from './haptic-patterns';
import type { HapticLevels, HapticOutput, HapticsDiagnostics, PlayOptions, PlayRefusal, PlayResult, TestResult } from './haptics';
import { HapticsEngine, silent } from './haptics';
import { PROBE_HAPTICS, probeGain, probeSignal } from './probe-pad';

/** The part of the engine the adapter uses. */
export interface HapticSink {
  play(id: string, options?: PlayOptions): PlayResult;
  cancelPattern(id: string): number;
}

export interface HapticCue {
  pattern: HapticPatternId;
  /**
   * `event`: a SimEvent. `state`: a change the rules made to the public state. `derived`: read off positions against
   * the marked line, which the rules do not announce. Only the guest boundary is ever `derived`. `input`: the
   * player's own press, refused before it reached the rules: the knock that goes with the refusal on screen.
   */
  source: 'event' | 'state' | 'derived' | 'input';
  /** The event or the field it came from. */
  from: string;
  guestId?: number;
  /** Shift-clock second. */
  at: number;
  /** Whether the engine took it, and why not if it did not. */
  played: boolean;
  refused?: PlayRefusal;
}

type MoxieCue = Extract<SimEvent, { kind: 'moxie' }>['cue'];
type DogMotion = Extract<SimEvent, { kind: 'moxie-motion' }>['cue'];

/**
 * Moxie's cues that are felt. `alert` is her alert on a buried person; the following reminder barks are audio only.
 * `clue` is scent picked up and `interest` a thing on the surface: both are her finding something. Sending,
 * recalling and resting are the player's own doing or have nothing urgent in them, and are sound only.
 */
export const MOXIE_HAPTICS: Partial<Record<MoxieCue, HapticPatternId>> = {
  alert: 'moxie-alert',
  clue: 'moxie-find',
  interest: 'moxie-find',
};

/**
 * Played as Moxie, her own body is felt as well: the bark and the pawing the player asked for, which are sound only
 * when she does them by herself. Her alert and her finds are the same cues whoever is playing her.
 */
export const DOG_HAPTICS: Partial<Record<MoxieCue, HapticPatternId>> = {
  bark: 'dog-bark',
  dig: 'dog-dig',
};

/**
 * How she is moving, while she is played. `guest` is someone she has signalled to the Lead: a find, like any other.
 * Leaving the snow has no event: it is read off `control.moxie.jumpHeight`.
 */
export const DOG_MOTION_HAPTICS: Record<DogMotion, HapticPatternId> = {
  bound: 'dog-bound',
  land: 'dog-land',
  scent: 'moxie-scent',
  guest: 'moxie-find',
  dive: 'dog-land',
  surface: 'dog-bound',
};

/**
 * Tour cues that are felt as they stand. `missing` is felt as a separation; a slide itself has a distinct cue.
 * `warning` is not here: the two troubles that are about leaving the line are felt through the
 * guest boundary, and the rest are sound and screen only. Orders the Lead gives are the player's own doing.
 */
/** What the aircraft's moments feel like. Cruise and the door are left out: felt for minutes, they would mask the cues that matter. */
export const HELI_HAPTICS: Partial<Record<HeliCue, HapticPatternId>> = {
  spool: 'heli-spool',
  liftoff: 'heli-liftoff',
  touchdown: 'heli-touchdown',
  skid: 'heli-skid',
  shutdown: 'heli-shutdown',
  hold: 'heli-hold',
  downwash: 'heli-downwash',
};

/** The descent's own alerts. A cliff and a separated guest are felt as alerts; the end of an expedition, once and briefly. */
export const FREERIDE_HAPTICS: Record<FreerideCue, HapticPatternId> = {
  cliff: 'cliff-warning',
  separated: 'guest-separated',
  'clean-line': 'clean-line',
  fatal: 'expedition-ended',
};

export const TOUR_HAPTICS: Partial<Record<TourCue, HapticPatternId>> = {
  fall: 'guest-fallen',
  found: 'rescue-found',
  rejoined: 'rescue-complete',
  handover: 'rescue-complete',
  'bonus-unlocked': 'bonus-unlocked',
};

/** Tunable. How a ride is felt. Speeds are metres a second, as the ride model has them. */
export const RIDE_FEEL = {
  /** Slower than this nothing is felt: the speed under which an edge cannot bite. */
  minSpeed: 12,
  /** A turn harder than this is an aggressive carve, and stays one until it eases to `aggressiveBelow`. */
  aggressiveFrom: 0.5,
  aggressiveBelow: 0.4,
  /** A turn this light is not felt at all. */
  gentleFrom: 0.08,
  /** The light motor through a gentle carve, the heavy one through an aggressive one, and the trigger under the edge. */
  gentleWeak: [0.05, 0.2],
  aggressiveStrong: [0.14, 0.46],
  aggressiveWeak: [0.2, 0.36],
  trigger: [0.1, 0.55],
  /** A turn being let go is felt at this share. */
  release: 0.55,
  /** Metres of snow per grain of chatter, and the light and heavy motor on full chop at full speed. */
  chatterGrain: 5,
  chatterWeak: [0.16, 0.56],
  chatterStrong: 0.2,
  /** A skidded stop from speed. */
  scrapeGrain: 3,
  scrapeWeak: 0.34,
  scrapeStrong: 0.36,
  /** How hard a bump is felt, by the speed going into it: this at a crawl, all of it at the speed that would have been a fall. */
  impactFloor: 0.45,
} as const;

/** 0..1 from two whole numbers, the same every time: the grain of the snow, with no random number in it. */
export function grain(cell: number, salt = 0): number {
  let h = (Math.imul(cell | 0, 0x9e3779b1) ^ Math.imul((salt | 0) + 1, 0x85ebca6b)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return (h >>> 0) / 4294967295;
}

const mix = (range: readonly [number, number] | readonly number[], t: number): number => range[0] + (range[1] - range[0]) * t;

export interface RideFeel {
  carve: HapticLevels;
  rough: HapticLevels;
  grade: 'none' | 'gentle' | 'aggressive';
}

/**
 * What a ride feels like at one moment, from the ride's own numbers: how hard the turn is, which edge is in, the
 * snow underfoot and how far it has gone. `wasAggressive` is the grade it had a moment ago, so the change from a
 * gentle carve to an aggressive one does not flicker.
 */
export function rideFeel(ride: RideState, wasAggressive = false): RideFeel {
  const F = RIDE_FEEL;
  const carve = silent();
  const rough = silent();
  if (ride.air || ride.down > 0 || ride.speed < F.minSpeed) return { carve, rough, grade: 'none' };
  const pace = clamp(ride.speed / RIDE[ride.kind].down, 0, 1);
  const i = ride.intensity;
  const aggressive = ride.side !== 0 && ride.phase !== 'brake' && i >= (wasAggressive ? F.aggressiveBelow : F.aggressiveFrom);
  let grade: RideFeel['grade'] = 'none';
  if (ride.side !== 0 && ride.phase !== 'brake' && i >= F.gentleFrom) {
    grade = aggressive ? 'aggressive' : 'gentle';
    const share = ride.phase === 'release' ? F.release : 1;
    const soft = smoothstep(F.gentleFrom, F.aggressiveFrom, i);
    const hard = aggressive ? smoothstep(F.aggressiveBelow, 0.95, i) : 0;
    carve.weak = (aggressive ? mix(F.aggressiveWeak, hard) : mix(F.gentleWeak, soft)) * share;
    carve.strong = aggressive ? mix(F.aggressiveStrong, hard) * share : 0;
    const edge = mix(F.trigger, clamp(i, 0, 1)) * share;
    if (ride.side > 0) carve.rightTrigger = edge;
    else carve.leftTrigger = edge;
  }
  const chop = SNOW[ride.surface].chop * pace;
  if (chop > 0) {
    const g = grain(Math.floor(ride.odometer / F.chatterGrain));
    rough.weak = chop * mix(F.chatterWeak, g);
    rough.strong = chop * F.chatterStrong * (g > 0.6 ? 1 : 0.3);
  }
  if (ride.braking > 0.02) {
    const g = grain(Math.floor(ride.odometer / F.scrapeGrain), 7);
    rough.weak = Math.max(rough.weak, ride.braking * F.scrapeWeak * (0.6 + 0.4 * g));
    rough.strong = Math.max(rough.strong, ride.braking * F.scrapeStrong);
  }
  return { carve, rough, grade };
}

const RANK: Record<BoundaryZone, number> = { inside: 0, margin: 1, outside: 2 };

interface RideMemory {
  ride: RideState;
  edge: number;
  brushes: number;
  speed: number;
  aggressive: boolean;
  nextCarve: number;
  nextRough: number;
  /** Down in a tuck, past `TUCK_FELT`, and not yet back up past `TUCK_RISEN`. */
  tucked: boolean;
}

/** How far down a tuck is felt settling in, and how far back up it has to come before the next one is. */
const TUCK_FELT = 0.6;
const TUCK_RISEN = 0.25;

/** Reads the simulation and plays the controller. One per App; it follows whichever simulation it is shown. */
export class SimHaptics {
  readonly boundary = new GuestBoundary();
  private readonly sink: HapticSink;
  private cues: HapticCue[] = [];
  private state: MissionState | null = null;
  private ride: RideMemory | null = null;
  private slideId: number | null = null;
  private nextBoundary = -Infinity;
  private readonly boundaryWarnings = new Map<number, [number, number]>();
  private live = true;
  private rideIntensity = 1;
  private alertIntensity = 1;
  private sledIntensity = 1;
  private moment = '';
  private stage = '';
  private completed = false;
  private worst: BoundaryZone = 'inside';
  private alerted = false;
  private owner: MissionState['control']['owner'] = 'lead';
  private airborne = false;
  private responsePhase: MissionState['control']['leadResponse']['phase'] = 'idle';
  private responseBasis: MissionState['control']['leadResponse']['basis'] = null;
  private responseSince: number | null = null;

  constructor(sink: HapticSink) {
    this.sink = sink;
  }

  setLive(live: boolean): void { this.live = live; }

  setIntensity(riding: number, alerts: number, snowmobile = 1): void {
    this.rideIntensity = riding;
    this.alertIntensity = alerts;
    this.sledIntensity = snowmobile;
  }

  /** Forget the run. The next state shown is taken as it stands, and nothing already in it is played. */
  reset(): void {
    this.state = null;
    this.cues = [];
    this.ride = null;
    this.boundary.reset();
    this.slideId = null;
    this.nextBoundary = -Infinity;
    this.boundaryWarnings.clear();
  }

  /** A simulation not seen before: where it stands now is the start, so nothing that has already happened in it is felt late. */
  private attach(state: MissionState): void {
    if (state === this.state) return;
    this.reset();
    this.state = state;
    this.moment = momentKey(state);
    this.stage = state.tour?.stage ?? '';
    this.completed = state.phase === 'debrief';
    this.worst = 'inside';
    this.alerted = false;
    this.owner = state.control.owner;
    this.airborne = state.control.moxie.jumpHeight > 0;
    this.responsePhase = state.control.leadResponse.phase;
    this.responseBasis = state.control.leadResponse.basis;
    this.responseSince = state.control.leadResponse.since;
  }

  private cue(pattern: HapticPatternId, source: HapticCue['source'], from: string, options?: PlayOptions, guestId?: number): void {
    const level = pattern.startsWith('sled-') || pattern.startsWith('cat-') ? this.rideIntensity * this.sledIntensity
      : pattern.startsWith('ride-') || pattern.startsWith('carve-') || pattern.startsWith('dog-') ? this.rideIntensity : this.alertIntensity;
    const gain = options?.gain;
    const scaled = typeof gain === 'object'
      ? { strong: (gain.strong ?? 1) * level, weak: (gain.weak ?? 1) * level, leftTrigger: (gain.leftTrigger ?? 1) * level, rightTrigger: (gain.rightTrigger ?? 1) * level }
      : (gain ?? 1) * level;
    const result = this.live && level > 0 ? this.sink.play(pattern, { ...options, gain: scaled }) : null;
    const cue: HapticCue = { pattern, source, from, at: this.state?.clock.shift ?? 0, played: !!result?.ok };
    if (guestId !== undefined) cue.guestId = guestId;
    if (!result?.ok) cue.refused = result?.reason ?? 'disabled';
    this.cues.push(cue);
  }

  private boundaryCue(guestId: number, outside: boolean, source: HapticCue['source'], from: string): void {
    const now = this.state?.clock.shift ?? 0;
    const index = outside ? 1 : 0;
    const times = this.boundaryWarnings.get(guestId) ?? [-Infinity, -Infinity];
    if (now - times[index] < GUEST_BOUNDARY.warningCooldown) return;
    times[index] = now;
    this.boundaryWarnings.set(guestId, times);
    this.cue(outside ? 'guest-boundary-outside' : 'guest-boundary-margin', source, from, undefined, guestId);
    this.alerted = true;
  }

  // --- events ----------------------------------------------------------------

  /** One event from the rules, in the order they emitted it. `state` is the state after the step that emitted it. */
  handleEvent(event: SimEvent, state: MissionState): void {
    this.attach(state);
    const dog = state.control.owner === 'moxie';
    switch (event.kind) {
      case 'snowmobile':
        if (!dog) this.cue(`sled-${event.cue}`, 'event', `snowmobile:${event.cue}`, { gain: clamp(event.strength, 0, 1) });
        break;
      case 'snowcat':
        // The machine under the Lead's hands. A blow or a hard brake is never so light that it goes unfelt.
        if (!dog) this.cue(`cat-${event.cue}`, 'event', `snowcat:${event.cue}`, { gain: clamp(event.strength, event.cue === 'impact' ? .35 : event.cue === 'brake' ? .5 : 0, 1) });
        break;
      case 'ride':
        // The Lead riding by themselves is theirs to feel, not the hands that are on Moxie.
        if (dog) break;
        // A board's push is a one-foot kick, not a pole plant, and it is felt as one.
        if (event.cue === 'push') this.cue(state.player.gear === 'board' ? 'ride-kick' : 'ride-push', 'event', 'ride:push');
        else if (event.cue === 'takeoff' || event.cue === 'land' || event.cue === 'hard-land')
          this.cue(`ride-${event.cue}`, 'event', `ride:${event.cue}`);
        else if (event.cue === 'tumble') this.cue('ride-tumble', 'event', 'ride:tumble');
        else if (event.cue === 'trick') this.cue('ride-trick', 'event', 'ride:trick');
        else if (event.cue === 'bump') {
          // How hard it was is the speed the rider had before the hit took it.
          const before = this.ride?.speed ?? state.player.ride?.speed ?? 0;
          this.cue('ride-impact', 'event', 'ride:bump', { gain: clamp(before / RIDE_RULES.tumbleAt, RIDE_FEEL.impactFloor, 1) });
        }
        break;
      case 'day-off-rescue':
        this.cue(`day-${event.cue}`, 'event', `day-off-rescue:${event.cue}`);
        break;
      case 'heli': {
        // The aircraft the Lead is in, or standing at the door of. Cruise is felt as nothing: hours of it would mask everything else.
        const pattern = HELI_HAPTICS[event.cue];
        if (pattern && !dog) this.cue(pattern, 'event', `heli:${event.cue}`, { gain: clamp(event.strength, 0.3, 1) });
        break;
      }
      case 'freeride':
        // The cliff warning is the Lead's own: not felt in the hands that are on Moxie. The rest are the group's.
        if (event.cue === 'cliff' && dog) break;
        this.cue(FREERIDE_HAPTICS[event.cue], 'event', `freeride:${event.cue}`, { gain: clamp(event.strength, 0.3, 1) });
        break;
      case 'tour': {
        const bonusStage = state.tour?.bonus?.stage;
        if (event.cue === 'gathered' && (bonusStage === 'summit' || bonusStage === 'tow-top')) {
          this.cue('regroup', 'event', 'tour:lift-regroup');
          break;
        }
        if (event.cue === 'warning' && event.guestId !== undefined) {
          const trouble = state.tour?.guests.find((guest) => guest.id === event.guestId)?.trouble;
          if (trouble === 'drifting' || trouble === 'missed-turn') {
            this.boundaryCue(event.guestId, this.boundary.zoneOf(event.guestId) === 'outside', 'event', `tour:${trouble}`);
          }
          break;
        }
        if (event.cue === 'missing') {
          this.cue('guest-separated', 'event', 'tour:missing', undefined, event.guestId);
          break;
        }
        const pattern = TOUR_HAPTICS[event.cue];
        if (pattern) this.cue(pattern, 'event', `tour:${event.cue}`, undefined, event.guestId);
        break;
      }
      case 'lift': {
        if (event.rider !== 'lead') break;
        if (event.cue === 'boarded') this.cue(LIFTS[event.liftId].kind === 'tow' ? 'lift-grip' : 'lift-board', 'event', `lift:${event.cue}`);
        else if (event.cue === 'approaching') this.cue('lift-approach', 'event', `lift:${event.cue}`);
        else if (event.cue === 'unloaded') this.cue('lift-unload', 'event', `lift:${event.cue}`);
        break;
      }
      case 'moxie': {
        const pattern = MOXIE_HAPTICS[event.cue] ?? (dog ? DOG_HAPTICS[event.cue] : undefined);
        if (pattern) this.cue(pattern, 'event', `moxie:${event.cue}`);
        break;
      }
      case 'moxie-motion':
        if (!dog) break;
        // Scent is felt by how much of it there is: a trace is barely there, a strong one is unmistakable.
        if (event.cue === 'scent') this.cue('moxie-scent', 'event', 'moxie-motion:scent', { gain: clamp(0.45 + 0.55 * state.control.moxie.clue, 0, 1) });
        else this.cue(DOG_MOTION_HAPTICS[event.cue], 'event', `moxie-motion:${event.cue}`);
        break;
      case 'phase':
        if (event.phase === 'evacuation') this.cue('rescue-complete', 'event', 'phase:evacuation');
        else if (event.phase === 'debrief') this.complete(state, 'event', 'phase:debrief');
        break;
      case 'probe': {
        // What the probe heard is the answer to the press, in the reading's own terms: how strong, and whether it
        // improved. The Lead pinging by themselves is theirs, not the hands that are on Moxie.
        if (dog || event.reading.bars <= 0) break;
        const signal = probeSignal(event.reading);
        this.cue(PROBE_HAPTICS[signal], 'event', `probe:${signal}`, { gain: probeGain(event.reading) });
        break;
      }
      case 'found':
        this.cue('rescue-found', 'event', 'found');
        break;
      case 'stabilize-step':
        this.cue('rescue-step', 'event', 'stabilize-step');
        break;
      case 'rescued':
        this.cue('rescue-complete', 'event', 'rescued');
        break;
      case 'delivered':
        this.cue('rescue-complete', 'event', 'delivered');
        break;
      default:
        break;
    }
  }

  private complete(state: MissionState, source: HapticCue['source'], from: string): void {
    if (this.completed) return;
    this.completed = true;
    // A traverse called off from the plan or the summit ends on a button the player has just pressed.
    if (state.tour?.stats.cancelled) return;
    this.cue('completion', source, from);
  }

  // --- state -----------------------------------------------------------------

  /**
   * The public state after a step, once that step's events have been handled. Returns the cues since the last call,
   * played or not, so a caller can show them or log them.
   */
  observe(state: MissionState): HapticCue[] {
    this.attach(state);
    this.observeControl(state);
    this.observeRide(state);
    this.observeSlides(state);
    this.observeTour(state, state.clock.shift >= this.nextBoundary);
    const out = this.cues;
    this.cues = [];
    return out;
  }

  /**
   * A camera change or refused input is visible feedback from App, not a simulation event.
   */
  input(pattern: Extract<HapticPatternId, 'control-denied' | 'camera-change'>): void {
    this.cue(pattern, 'input', pattern === 'camera-change' ? 'camera mode' : 'refused');
  }

  /** Who is being played, and whether Moxie has left the snow: both written by the rules, neither announced. */
  private observeControl(state: MissionState): void {
    const c = state.control;
    if (c.owner !== this.owner) {
      this.owner = c.owner;
      this.cue(c.owner === 'moxie' ? 'switch-to-moxie' : 'switch-to-lead', 'state', 'control.owner');
    }
    const airborne = c.moxie.jumpHeight > 0;
    if (airborne && !this.airborne && c.owner === 'moxie' && !state.paused) this.cue('dog-jump', 'state', 'control.moxie.jumpHeight');
    this.airborne = airborne;
    const r = c.leadResponse;
    if (c.owner === 'moxie' && !state.paused) {
      if (r.basis === 'clue' && r.since !== null && r.since !== this.responseSince)
        this.cue('lead-copy', 'state', 'control.leadResponse.clue');
      if (r.basis === 'clue' && r.phase === 'staged' && this.responsePhase !== 'staged')
        this.cue('lead-staged', 'state', 'control.leadResponse.staged');
      if (r.basis === 'alert' && (r.phase === 'approaching' || r.phase === 'staged')
        && (this.responseBasis !== 'alert' || (this.responsePhase !== 'approaching' && this.responsePhase !== 'staged')))
        this.cue('lead-response', 'state', 'control.leadResponse.alert');
    }
    this.responsePhase = r.phase;
    this.responseBasis = r.basis;
    this.responseSince = r.since;
  }

  private observeRide(state: MissionState): void {
    const p = state.player;
    const ride = p.mode === 'ski' && state.control.owner === 'lead' && !state.paused && state.phase !== 'debrief' && !findLiftRider(state.lifts, 'lead') ? p.ride : null;
    if (!ride || !this.live || this.rideIntensity <= 0) {
      this.ride = null;
      return;
    }
    let was = this.ride;
    // A new ride (clipping back in, a restart of the station) counts its edges from nothing again.
    if (!was || was.ride !== ride || ride.edge < was.edge || ride.brushes < was.brushes) {
      was = this.ride = { ride, edge: ride.edge, brushes: ride.brushes, speed: ride.speed, aggressive: false, nextCarve: -Infinity, nextRough: -Infinity, tucked: ride.tuck > TUCK_FELT };
    }
    const feel = rideFeel(ride, was.aggressive);
    const side: Partial<HapticLevels> = { leftTrigger: ride.side < 0 ? 1 : 0, rightTrigger: ride.side > 0 ? 1 : 0 };
    const pace = clamp(ride.speed / RIDE[ride.kind].down, 0, 1);
    const aggressive = feel.grade === 'aggressive';
    const now = state.clock.shift;
    if (aggressive && (!was.aggressive || now >= was.nextCarve)) {
      this.cue('carve-aggressive', 'state', 'ride.intensity', { gain: { strong: 1, weak: 1, ...side } });
      was.nextCarve = now + .55;
    } else if (feel.grade === 'gentle' && ride.edge !== was.edge) {
      this.cue('carve-gentle', 'state', 'ride.edge', { gain: { strong: 1, weak: 0.6 + 0.4 * pace, ...side } });
    }
    // Folding into a tuck at speed: felt once as it settles, faintly, and not again until the rider has stood up.
    if (!was.tucked && ride.tuck > TUCK_FELT && ride.speed > 20 && !ride.air) this.cue('ride-tuck', 'state', 'ride.tuck');
    if (ride.tuck > TUCK_FELT) was.tucked = true;
    else if (ride.tuck < TUCK_RISEN) was.tucked = false;
    if (ride.brushes !== was.brushes) this.cue('ride-brush', 'state', 'ride.brushes');
    if (feel.rough.weak > .12 && now >= was.nextRough) {
      this.cue('ride-rough', 'state', 'ride.surface', { gain: Math.min(1, feel.rough.weak * 2.5) });
      was.nextRough = now + .8;
    }
    was.edge = ride.edge;
    was.brushes = ride.brushes;
    was.speed = ride.speed;
    was.aggressive = aggressive;
  }

  private observeSlides(state: MissionState): void {
    const slide = state.slides.find((entry) => entry.kind !== 'controlled');
    if (!slide) {
      if (this.slideId !== null) this.sink.cancelPattern('avalanche-active');
      this.slideId = null;
    } else if (this.slideId !== slide.id) {
      this.slideId = slide.id;
      this.cue('avalanche-active', 'state', 'slides');
    }
  }

  private observeTour(state: MissionState, sampleBoundary: boolean): void {
    const tour = state.tour;
    if (!tour) return;

    // Everyone in at a regroup point: the rules write it down as the group's last moment.
    const moment = momentKey(state);
    if (moment !== this.moment) {
      this.moment = moment;
      if (tour.moment?.kind === 'regroup') this.cue('regroup', 'state', 'tour.moment');
    }

    // The headcount is complete a moment before the debrief opens.
    if (tour.stage !== this.stage) {
      this.stage = tour.stage;
      if (tour.stage === 'complete') this.complete(state, 'state', 'tour.stage');
    }

    if (!sampleBoundary) return;
    this.nextBoundary = state.clock.shift + .12;
    const report = this.boundary.update(state);
    let back = false;
    for (const c of report.changes) {
      const derived = c.cause === 'position';
      if (RANK[c.to] > RANK[c.from]) {
        this.boundaryCue(c.guestId, c.to === 'outside', derived ? 'derived' : 'state',
          derived ? 'guest position against tour.route' : 'tour.guests[].trouble');
      } else if (c.to === 'inside' && c.cause !== 'untracked') back = true;
    }
    // Drop any unfinished warning if everyone came back or the guest is no longer visible.
    if (report.worst !== 'outside' && this.worst === 'outside') this.sink.cancelPattern('guest-boundary-outside');
    if (report.worst === 'inside' && this.worst !== 'inside') {
      this.sink.cancelPattern('guest-boundary-margin');
      if (back && this.alerted) this.cue('guest-boundary-clear', 'derived', 'guest position against tour.route');
      this.alerted = false;
    }
    this.worst = report.worst;
  }
}

function momentKey(state: MissionState): string {
  const m = state.tour?.moment;
  return m ? `${m.kind}@${m.at}` : '';
}

// ---------------------------------------------------------------------------
// The one object App holds
// ---------------------------------------------------------------------------

export interface GameHapticsOptions {
  /** Where the motor levels go. Default: the Gamepad API, with whatever the controller supports. */
  output?: HapticOutput;
}

export interface HapticsView {
  /** False while something is in front of the game: the opening screen, a dialog, an overlay. Rumble is silent meanwhile. */
  live: boolean;
  /** The `Gamepad.index` of the controller in the player's hands, when App knows it. Left out, the first that can rumble. */
  pad?: number | null;
}

/** The engine, the pattern table and the adapter, as one thing with the handful of calls App needs. */
export class GameHaptics {
  readonly engine: HapticsEngine;
  readonly sim: SimHaptics;
  private audible = false;
  /** The last cues, newest last, played or not: for a debug panel and the browser checks. */
  readonly recent: HapticCue[] = [];

  constructor(options: GameHapticsOptions = {}) {
    this.engine = new HapticsEngine({ output: options.output });
    installHapticPatterns(this.engine);
    this.sim = new SimHaptics(this.engine);
  }

  prepare(live: boolean, preview = false): void {
    const audible = live || preview;
    if (this.audible && !audible) this.engine.cancelAll();
    this.audible = audible;
    this.engine.setSuspended(!audible);
    this.sim.setLive(live && !preview && this.engine.active);
  }

  /** Every event the simulation emits, in order. */
  event(event: SimEvent, state: MissionState): void {
    this.sim.handleEvent(event, state);
  }

  /** Once a frame, after the simulation has stepped and its events have been handled. `seconds` is real time. */
  frame(state: MissionState, seconds: number, view?: HapticsView): HapticCue[] {
    if (view) {
      this.prepare(view.live && !state.paused);
      if (view.pad !== undefined) this.engine.setTarget(view.pad);
    }
    const cues = this.sim.observe(state);
    this.engine.update(seconds);
    for (const cue of cues) {
      this.recent.push(cue);
      if (this.recent.length > 32) this.recent.shift();
    }
    return cues;
  }

  /** A new simulation: everything stops, and nothing of the old run is remembered. */
  restart(): void {
    this.sim.reset();
    this.engine.cancelAll();
    this.recent.length = 0;
  }

  setEnabled(on: boolean): void {
    this.engine.setEnabled(on);
  }

  /** 0..1: how hard everything plays. */
  setIntensity(level: number): void {
    this.engine.setIntensity(level);
  }

  diagnostics(): HapticsDiagnostics {
    return this.engine.diagnostics();
  }

  /** One short pulse, and what the browser said to it. */
  test(): Promise<TestResult> {
    return this.engine.test();
  }

  /** Leaving the page or the game: the controller is left still. */
  dispose(): void {
    this.engine.dispose();
  }
}
