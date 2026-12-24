import type { DogInput } from './control';
import { DOG_CAMERA_TILT, LEAD_RESPONSE } from './control';
import type { Vec } from './geometry';
import { add, clamp, dist, length, scale, sub } from './geometry';
import { crossedFeature } from './natural-features';
import { DOG_TRICKS, dogAirLeft, dogTrickKick, dogTrickThatFits, pickDogTrick } from './dog-tricks';
import { type DogDive, diveClear, leapClear, moveSpeedCap, startDive, stepMove } from './dog-moves';
import { clearAt, logAcross, moveThrough, terrainAt } from './obstacles';
import { slopeAt } from './relief';
import { zoneAt } from './resort';
import { groundAt } from './ride-air';
import type { MoxieBrain, MoxieContext, ScentTarget } from './search';
import { MOXIE, holdMoxieAlert } from './search';
import type { SnowField } from './snow';
import { snowFeatureHeight } from './snow-features';
import type { MissionState, SimEvent } from './types';

type Action = 'jump' | 'investigate' | 'bark' | 'cancel';
const ACTIONS: readonly Action[] = ['jump', 'investigate', 'bark', 'cancel'];
const ZERO: DogInput = { x: 0, y: 0 };
const JUMP_GRAVITY = 125;
const DIG_SECONDS = 1.35;
const ALERT_REACH = 34;
const FOCUS_SPEED = 45;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/**
 * How she turns under the player's hand: no faster than `most` (less at speed, as before), eased onto the new line
 * over the last of the turn (`settle`, per second) rather than stopped dead on it, and her rate of turn itself taken up
 * and let go over a few hundredths of a second (`take`, per second), so a turn starts and ends in her shoulders.
 */
export const DOG_TURN = { most: 8.5, atSpeed: 4.5, settle: 16, take: 22 } as const;

/**
 * Pushed hard (`push` of the stick) against a fallen trunk she can clear (`most` high), and getting nowhere for
 * `pinned` seconds, she hops it, high enough to clear it by `over`. In the air she passes over anything lower than
 * she is.
 */
export const DOG_HOP = { push: 0.6, pinned: 0.25, most: 6, over: 0.9 } as const;
const axis = (n: number | undefined) => Number.isFinite(n) ? clamp(n!, -1, 1) : 0;

/** Direct-driving mechanics; the dog, weather, obstacles, and search all belong to MissionSim. */
export class MoxiePlayer {
  private input = ZERO;
  private pressed: Partial<Record<Action, boolean>> = {};
  private jumpSpeed = 0;
  private featureFlight: { z: number; vertical: number; distance: number } | null = null;
  /** A dive into the powder under way (see dog-moves.ts): A pressed while she sprints through soft snow. */
  private dive: DogDive | null = null;
  /** Whether she was sprinting when her hop left the snow: a sprint pulled after that, in the air, is a dive. */
  private hopSprint = false;
  private handoff = 0;
  private orbitGrace = 0;
  private nextPulse = 0;
  private nextClue = 0;
  private digTarget: ScentTarget | null = null;
  private digOrigin: Vec | null = null;
  private dug = 0;
  private nextDigBeat = 0;
  private sitting = false;
  /** Her rate of turn, radians a second: carried from step to step so a turn is taken up and let go smoothly. */
  private spin = 0;
  /** Seconds she has been pushed against a fallen trunk she could hop, getting nowhere. */
  private pinned = 0;

  setInput(input: DogInput): void {
    for (const action of ACTIONS) if (input[action] && !this.input[action]) this.pressed[action] = true;
    this.input = { ...input, x: axis(input.x), y: axis(input.y), orbit: axis(input.orbit), zoom: axis(input.zoom) };
  }

  release(): void {
    this.input = ZERO;
    this.pressed = {};
  }

  /** Clear direct locomotion when the mission itself takes over the party (not on an ordinary switch). */
  settleForTransition(s: MissionState): void {
    this.release();
    this.handoff = this.jumpSpeed = this.spin = this.pinned = 0;
    this.featureFlight = null;
    this.dive = null;
    s.moxie.height = 0;
    this.sitting = false;
    const c = s.control.moxie;
    c.trick = null;
    this.clearDig(c);
    c.jumpHeight = c.speed = c.clue = 0;
    c.velocity = { x: 0, y: 0 };
    c.gait = 'idle';
    c.interaction = '';
  }

  transfer(s: MissionState): void {
    this.release();
    this.sitting = false;
    // A dive is finished where it is: she comes up on her feet, whoever has her next.
    if (this.dive) {
      this.dive = null;
      s.moxie.height = 0;
    }
    const c = s.control.moxie;
    this.spin = this.pinned = 0;
    if (s.control.owner === 'moxie') {
      c.heading = Math.atan2(s.moxie.facing.y, s.moxie.facing.x);
      this.handoff = 0;
    } else {
      this.handoff = c.speed > 1 || c.jumpHeight > 0 ? 0.18 : 0;
      c.clue = 0;
      c.interaction = '';
    }
  }

  /** Track the actual companion motion so the first frame under player control has matching momentum. */
  sampleAI(s: MissionState, from: Vec, dt: number): void {
    const c = s.control.moxie;
    c.velocity = s.moxie.aboard ? { x: 0, y: 0 } : scale(sub(s.moxie.pos, from), 1 / dt);
    if (length(c.velocity) > MOXIE.speedHeelVehicle) c.velocity = { x: 0, y: 0 };
    c.speed = length(c.velocity);
    c.heading = Math.atan2(s.moxie.facing.y, s.moxie.facing.x);
    c.gait = c.speed > 100 ? 'run' : c.speed > 45 ? 'trot' : c.speed > 2 ? 'walk' : 'idle';
  }

  /** Briefly carry the old controller's momentum before the companion resumes its exact AI state. */
  coastToAI(s: MissionState, snow: SnowField, dt: number, allowed: (pos: Vec) => boolean): boolean {
    const c = s.control.moxie;
    if (this.handoff <= 0 && c.jumpHeight <= 0) return false;
    this.handoff -= dt;
    s.moxie.barkAge += dt;
    this.motion(s, snow, ZERO, false, false, dt, allowed, () => {});
    return true;
  }

  step(s: MissionState, snow: SnowField, brain: MoxieBrain, ctx: MoxieContext, dt: number,
    allowed: (pos: Vec) => boolean, surfaceGuestAt: (id: number) => Vec | null): void {
    const c = s.control.moxie;
    const m = s.moxie;
    const input = this.input;
    const pressed = this.pressed;
    this.pressed = {};
    m.barkAge += dt;
    // In the air her jump button is a trick, picked by the stick; her cancel button is the Barrel Roll.
    if ((pressed.jump || pressed.cancel) && c.jumpHeight > 0 && !this.dive) {
      this.startTrick(s, input, !pressed.jump, ctx.emit);
      pressed.jump = pressed.cancel = false;
    }
    if (pressed.cancel) {
      if (this.digTarget) this.clearDig(c);
      else this.sitting = !this.sitting;
    }
    if (length(input) > 0.12 || pressed.jump || pressed.investigate) this.sitting = false;

    const before = m.pos;
    let close: ScentTarget | null = null;
    let surfaceGuest = false;
    let nearest = ALERT_REACH;
    for (const target of ctx.truth?.targets ?? []) {
      // Above the snow the dog approaches the guest, not the offset we use to model a burial alert.
      const actual = surfaceGuestAt(target.id);
      const distance = dist(before, actual ?? target.alertPoint);
      if (distance > nearest) continue;
      nearest = distance;
      surfaceGuest = actual !== null;
      close = actual ? { ...target, alertPoint: actual } : target;
    }
    const concern = ctx.guestConcern?.(before);
    const surfaceClue = ctx.truth?.clues.find((p) => !brain.indicated.includes(p.id) && dist(before, p.pos) < 30);
    const existingAlert = brain.alertId !== null && s.people[brain.alertId]?.status === 'located';
    const focusing = !!input.focus || !!this.digTarget;
    c.clue = focusing ? this.scent(s, ctx, surfaceGuestAt) : 0;
    c.interaction = this.digTarget ? 'Pawing at loose surface snow • Cancel to stop'
      : close ? (surfaceGuest ? 'Someone is nearby • Bark to alert the Lead' : 'Strong scent here • Investigate')
      : concern ? `${concern.name} needs attention • Bark to signal the Lead`
      : surfaceClue && focusing ? 'A surface trace • Investigate'
      : existingAlert && !focusing ? (brain.alertInSnow ? 'Alert area marked • Lead must confirm' : 'Guest indicated • Wait for the Lead')
      : c.clue > 0.58 ? 'Strong scent • Sweep nearby'
      : c.clue > 0 ? 'Trace scent • Compare patches of snow'
      : focusing ? 'Nose down • No scent here' : 'Focus to sample for scent';
    if (c.clue >= LEAD_RESPONSE.clue && s.clock.shift >= this.nextClue) {
      this.nextClue = s.clock.shift + 2.4;
      ctx.emit({ kind: 'moxie-motion', cue: 'scent' });
    }

    if (pressed.bark && m.barkAge >= 0.45) {
      if (close && surfaceGuest) {
        holdMoxieAlert(m, brain, ctx, close, 'Moxie found someone above the snow. The Lead will check on them.', false);
        c.interaction = 'Guest indicated • Wait for the Lead';
        ctx.emit({ kind: 'moxie-motion', cue: 'guest' });
      } else {
        m.barkAge = 0;
        ctx.emit({ kind: 'moxie', cue: 'bark' });
        if (concern) {
          concern.signal();
          ctx.emit({ kind: 'moxie-motion', cue: 'guest' });
        } else if (existingAlert) ctx.say('Moxie is holding her alert. The Lead needs to check it.');
        else ctx.onBark?.();
      }
    }

    if (pressed.investigate && !this.digTarget && c.jumpHeight === 0 && c.speed < 38) {
      if (close && !surfaceGuest) {
        this.digTarget = close;
        this.digOrigin = { ...before };
        this.nextDigBeat = 0;
      } else if (surfaceClue) {
        brain.indicated.push(surfaceClue.id);
        ctx.mark('interest', before, 42, 'Moxie interested');
        ctx.emit({ kind: 'moxie', cue: 'interest' });
        ctx.say('Moxie caught a surface trace here. This is not a burial indication.');
        ctx.onInterest();
      }
    }

    if (this.digTarget) {
      if (!ctx.truth?.targets.some((t) => t.id === this.digTarget?.id) || length(input) > 0.25
        || dist(before, this.digOrigin!) > 12 || pressed.jump) this.clearDig(c);
      else {
        this.dug += dt;
        c.digProgress = clamp(this.dug / DIG_SECONDS, 0, 1);
        if (this.dug >= this.nextDigBeat) {
          this.nextDigBeat += 0.34;
          ctx.emit({ kind: 'moxie', cue: 'dig' });
        }
        if (this.dug >= DIG_SECONDS) {
          holdMoxieAlert(m, brain, ctx, this.digTarget,
            'Moxie is barking and pawing at the surface. The alert area is marked; check it with the Echo Probe.');
          c.interaction = 'Alert area marked • Lead must confirm';
          this.clearDig(c);
        }
      }
    }

    this.motion(s, snow, this.digTarget || this.sitting ? ZERO : input, focusing, !!pressed.jump, dt, allowed, ctx.emit);
    if (this.digTarget) c.gait = 'dig';
    else if (c.jumpHeight === 0 && m.barkAge < 0.25 && c.speed < 35) c.gait = 'bark';
    else if (this.sitting) c.gait = 'sit';

    if (focusing && ctx.truth) m.searchDistance += dist(before, m.pos);
    const exertion = c.gait === 'sprint' ? 5 : c.gait === 'bound' && input.sprint ? 3 : 0;
    m.stamina = clamp(m.stamina + (exertion ? -exertion : MOXIE.regenPerSecond) * dt, 0, 100);
    m.recoverIn = m.state === 'recovering' ? Math.max(0, (MOXIE.recoverTo - m.stamina) / MOXIE.regenPerSecond) : 0;
  }

  private clearDig(c: MissionState['control']['moxie']): void {
    this.digTarget = null;
    this.digOrigin = null;
    this.dug = 0;
    c.digProgress = 0;
  }

  /** A broad, sometimes ambiguous signal; only the strength reaches public state. */
  private scent(s: MissionState, ctx: MoxieContext, surfaceGuestAt: (id: number) => Vec | null): number {
    const p = s.moxie.pos;
    const radius = 150 + 28 * s.weather.visibility;
    let best = 0;
    for (const t of ctx.truth?.targets ?? []) {
      best = Math.max(best, 1 - dist(p, t.scent) / radius, 0.92 - dist(p, surfaceGuestAt(t.id) ?? t.alertPoint) / 135);
    }
    for (const clue of ctx.truth?.clues ?? []) best = Math.max(best, 0.51 - dist(p, clue.pos) / 210);
    const texture = Math.sin(p.x / 34 + p.y / 49) * 0.09 + Math.cos(p.y / 25) * 0.05;
    return Math.round(clamp(best + texture * Math.min(1, best * 4), 0, 1) * 12) / 12;
  }

  /**
   * A trick in the air. Off a lip the flight is what it is: she throws the one asked for if there is air for it,
   * the Superdog if not, and nothing if there is not air for that. In a hop on the spot she kicks for the height
   * the trick needs. Either way it is a show: it changes nothing about where she lands or how.
   */
  private startTrick(s: MissionState, stick: Vec, other: boolean, emit: (e: SimEvent) => void): void {
    const c = s.control.moxie;
    if (c.trick || c.jumpHeight <= 0 || this.dive) return;
    const want = pickDogTrick(stick, s.moxie.facing, other);
    let pick: typeof want | null = want;
    if (this.featureFlight) {
      pick = dogTrickThatFits(want, dogAirLeft(c.jumpHeight, this.featureFlight.vertical, JUMP_GRAVITY));
    } else {
      this.jumpSpeed = dogTrickKick(c.jumpHeight, this.jumpSpeed, JUMP_GRAVITY, DOG_TRICKS[want.id].time + 0.06);
      pick = dogTrickThatFits(want, dogAirLeft(c.jumpHeight, this.jumpSpeed, JUMP_GRAVITY));
    }
    if (!pick) return;
    c.trick = { id: pick.id, t: 0, dir: pick.dir };
    emit({ kind: 'moxie-motion', cue: 'bound' });
  }

  /** Move her trick on; on the snow again, count it if she got it round. */
  private stepTrick(s: MissionState, dt: number, emit: (e: SimEvent) => void): void {
    const c = s.control.moxie;
    const trick = c.trick;
    if (!trick) return;
    const def = DOG_TRICKS[trick.id];
    if (c.jumpHeight > 0 && !this.dive) {
      trick.t += dt;
      return;
    }
    c.trick = null;
    // Landed within a frame or two of done is done: the pose is already back under her.
    if (trick.t < def.time - 0.05) return;
    c.tricksLanded = (c.tricksLanded ?? 0) + 1;
    c.trickPoints = (c.trickPoints ?? 0) + def.points;
    emit({ kind: 'toast', text: `Moxie · ${def.name} +${def.points}`, tone: 'good' });
  }

  private motion(s: MissionState, snow: SnowField, input: DogInput, focus: boolean, jumpPressed: boolean, dt: number,
    allowed: (pos: Vec) => boolean, emit: (e: SimEvent) => void): void {
    const c = s.control.moxie;
    const m = s.moxie;
    let jump = jumpPressed;
    const strength = Math.min(1, length(input));
    const steering = strength > 0.08;
    const forward = steering ? scale(input, 1 / length(input)) : m.facing;
    const slope = slopeAt(m.pos);
    const grade = slope.pitch * (slope.fall.x * forward.x + slope.fall.y * forward.y);
    const surface = c.surface = snow.surfaceAt(m.pos);
    const sprint = !!input.sprint && !focus && m.stamina > 8;
    const powder = surface === 'deep' || (surface === 'powder' && s.weather.snowRate > 0.64);
    const top = (focus ? FOCUS_SPEED : sprint ? 208 : 135)
      * (powder ? 0.73 : surface === 'powder' ? 0.89 : 1)
      * clamp(1 + grade * (grade < 0 ? 0.72 : 0.2), 0.54, 1.14);
    {
      // The rate she wants: flat out until near the new line, then less and less onto it. Let go of the stick and
      // she stops turning, as quickly as she took the turn up.
      const turn = DOG_TURN.most - DOG_TURN.atSpeed * Math.min(1, c.speed / 190);
      const off = steering ? wrap(Math.atan2(forward.y, forward.x) - c.heading) : 0;
      const want = clamp(off * DOG_TURN.settle, -turn, turn);
      this.spin += (want - this.spin) * (1 - Math.exp(-dt * DOG_TURN.take));
      // Coming onto the line she turns no faster than what is left of it allows, so she slows onto it and never
      // swings past; and never past it in one step, however long the step.
      if (steering && Math.sign(this.spin) === Math.sign(off)) this.spin = Math.sign(off) * Math.min(Math.abs(this.spin), Math.abs(off) * DOG_TURN.settle);
      const step = this.spin * dt;
      c.heading = wrap(c.heading + (steering && Math.abs(step) > Math.abs(off) && Math.sign(step) === Math.sign(off) ? off : step));
    }
    m.facing = { x: Math.cos(c.heading), y: Math.sin(c.heading) };
    const v = scale(m.facing, steering ? strength * top : 0);
    const blend = 1 - Math.exp(-dt * (steering ? 5.2 : 8.5));
    c.velocity = add(c.velocity, scale(sub(v, c.velocity), blend));
    // Under the snow in a dive the powder holds her back.
    const cap = moveSpeedCap(this.dive);
    if (length(c.velocity) > cap) c.velocity = scale(c.velocity, cap / length(c.velocity));

    const speed = length(c.velocity);
    if (!focus && steering && !this.featureFlight && !this.dive && c.jumpHeight <= 0 && speed >= 34
      && (s.phase === 'day-off' || s.phase === 'practice' || s.phase === 'heli-drop')) {
      const direction = scale(c.velocity, 1 / speed);
      const feature = crossedFeature(m.pos, add(m.pos, scale(direction, speed * dt)), direction, speed, true);
      // The whole likely arc is checked first, against the actual ground slope and the existing solid geometry.
      // The player can still steer, but a newly closed or obstructed line below ends the jump safely.
      const leap = feature ? leapClear(m.pos, direction, speed, allowed, MOXIE.girth, feature) : null;
      if (leap) {
        this.featureFlight = { z: groundAt(m.pos) + 0.04, vertical: leap.vertical, distance: 0 };
        c.jumpHeight = 0.04;
        c.lastLeap = feature?.id ?? null;
      }
    }
    // A pressed at a sprint through soft snow is a dive: up, nose first into the powder, and out again a metre on.
    if (jump && sprint && speed > 0 && !this.dive && c.jumpHeight <= 0 && !this.featureFlight && !this.digTarget && !focus
      && diveClear(m.pos, scale(c.velocity, 1 / speed), speed, (p) => snow.surfaceAt(p), allowed, MOXIE.girth)) {
      this.dive = startDive();
      jump = false;
    }
    if (jump && c.jumpHeight <= 0 && !this.featureFlight && !this.dive && !this.digTarget && !focus) {
      this.jumpSpeed = 25;
      this.hopSprint = sprint;
    }
    // The other way round is the same dive: a running hop, and the sprint pulled while she is in the air.
    if (sprint && !this.hopSprint && !this.dive && !this.featureFlight && !c.trick && c.jumpHeight > 0 && this.jumpSpeed !== 0 && speed > 60
      && diveClear(m.pos, scale(c.velocity, 1 / speed), speed, (p) => snow.surfaceAt(p), allowed, MOXIE.girth)) {
      // From where the hop has her, so there is no step in her height: over the top and nose first into the snow.
      this.dive = startDive();
      this.dive.height = Math.max(this.dive.height, c.jumpHeight);
      this.dive.vertical = Math.min(this.dive.vertical, this.jumpSpeed);
      this.jumpSpeed = 0;
      this.hopSprint = true;
    }
    if (!this.featureFlight && !this.dive && (c.jumpHeight > 0 || this.jumpSpeed > 0)) {
      c.jumpHeight = Math.max(0, c.jumpHeight + this.jumpSpeed * dt);
      this.jumpSpeed -= JUMP_GRAVITY * dt;
      if (c.jumpHeight === 0) {
        this.jumpSpeed = 0;
        emit({ kind: 'moxie-motion', cue: 'land' });
      }
    }

    const from = m.pos;
    let bank = false;
    let flightBlocked = false;
    if (length(c.velocity) > 0.5) {
      // Substeps stay smaller than a trunk, including when taking over a fast AI companion.
      const steps = Math.max(1, Math.ceil(length(c.velocity) * dt / 2.5));
      for (let i = 0; i < steps; i++) {
        const at = m.pos;
        const want = add(at, scale(c.velocity, dt / steps));
        // Off the snow in a hop she passes over whatever is lower than she is (not in a leap or a dive, which keep
        // their own checks).
        const over = this.featureFlight || this.dive ? 0 : c.jumpHeight;
        const { pos: next, hit } = moveThrough(at, want, MOXIE.girth, true, over);
        if (this.featureFlight && (hit || !allowed(next) || terrainAt(next) === 'cliff-edge'
          || Math.abs(groundAt(next) - groundAt(at)) > Math.max(0.7, dist(next, at) * 0.84))) {
          flightBlocked = true;
          break;
        }
        if (!clearAt(next, MOXIE.girth - 0.02, true, over) && clearAt(at, MOXIE.girth - 0.02, true, over)) break;
        if (!allowed(next) && (allowed(at) || zoneAt(at)?.id !== zoneAt(next)?.id)) break;
        if (dist(at, next) > 0.001) {
          const bankGrade = (snowFeatureHeight(next.x, next.y) - snowFeatureHeight(at.x, at.y)) / dist(at, next);
          if (bankGrade > 0.84 && c.jumpHeight < 0.5 && c.speed > 68) break;
          bank ||= bankGrade > 0.38;
        }
        m.pos = next;
      }
    }
    // Pushed hard into a fallen trunk low enough to clear, and getting nowhere: after a moment she hops it.
    const stuck = steering && strength >= DOG_HOP.push && c.jumpHeight <= 0 && this.jumpSpeed <= 0 && !this.featureFlight
      && !this.dive && !this.digTarget && !focus && dist(from, m.pos) < strength * top * dt * 0.25;
    const log = stuck ? logAcross(m.pos, forward, MOXIE.girth + 3, DOG_HOP.most, MOXIE.girth) : null;
    this.pinned = log ? this.pinned + dt : 0;
    if (log && this.pinned >= DOG_HOP.pinned) {
      this.jumpSpeed = Math.sqrt(2 * JUMP_GRAVITY * (log.height + DOG_HOP.over));
      // A hop, not the start of a dive: the sprint held through it does not turn it into one.
      this.hopSprint = true;
      this.pinned = 0;
    }
    c.velocity = scale(sub(m.pos, from), 1 / dt);
    c.speed = length(c.velocity);
    if (this.featureFlight) {
      const f = this.featureFlight;
      f.z += (f.vertical - JUMP_GRAVITY * dt / 2) * dt;
      f.vertical -= JUMP_GRAVITY * dt;
      f.distance += dist(from, m.pos);
      c.jumpHeight = Math.max(0, f.z - groundAt(m.pos));
      if (flightBlocked || c.jumpHeight === 0) {
        this.featureFlight = null;
        c.jumpHeight = 0;
        if (!flightBlocked && f.distance > 5) c.featureJumps++;
        emit({ kind: 'moxie-motion', cue: 'land' });
      }
    }
    if (this.dive) {
      const step = stepMove(this.dive, m.pos, dist(from, m.pos), dt);
      if (step.entered) emit({ kind: 'moxie-motion', cue: 'dive' });
      if (step.surfaced) emit({ kind: 'moxie-motion', cue: 'surface' });
      c.jumpHeight = Math.max(0, this.dive.height);
      m.height = this.dive.height;
      if (step.done) {
        this.dive = null;
        c.jumpHeight = 0;
        emit({ kind: 'moxie-motion', cue: 'land' });
      }
    }
    if (!this.dive) m.height = c.jumpHeight;
    m.moving = c.speed > 1;
    c.gait = this.dive && this.dive.height <= 0 ? 'bound' : c.jumpHeight > 0 ? 'jump' : focus && c.speed <= FOCUS_SPEED * 1.14 ? 'sniff' : c.speed < 1 ? 'idle'
      : bank ? 'climb' : c.speed < 39 ? 'walk' : c.speed < 79 ? 'trot'
      : powder ? 'bound' : sprint ? 'sprint' : 'run';
    if (c.gait === 'bound' && s.clock.shift >= this.nextPulse) {
      this.nextPulse = s.clock.shift + 0.49;
      emit({ kind: 'moxie-motion', cue: 'bound' });
    }

    this.stepTrick(s, dt, emit);

    if (input.orbit) {
      this.orbitGrace = 1.5;
      c.cameraYaw = wrap(c.cameraYaw + input.orbit * 2.2 * dt);
    } else if (this.orbitGrace > 0) this.orbitGrace -= dt;
    else if (m.moving) c.cameraYaw *= Math.exp(-dt * 2.4);
    if (input.zoom) c.cameraDistance = clamp((c.cameraDistance ?? 34) + input.zoom * 21 * dt, 18, 60);
    // The tilt is left where it is put: a look up into the trees is held while she runs under them.
    if (input.tilt) c.cameraPitch = clamp((c.cameraPitch ?? 0) + clamp(input.tilt, -1, 1) * DOG_CAMERA_TILT.rate * dt, DOG_CAMERA_TILT.up, DOG_CAMERA_TILT.down);
  }
}
