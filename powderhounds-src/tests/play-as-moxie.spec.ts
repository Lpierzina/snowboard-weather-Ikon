// Play as Moxie, on the whole mountain and on a patrol shift: who holds the controls, what changes hands at a switch
// and what does not, how the dog moves under a stick, and a search that she starts and the Lead has to finish.
//
// Every test plays through the public surface: switchCharacter, characterSwitchBlock, setDogInput, and the Lead's
// own commands. Where a test places Moxie on a spot or reads the hidden truth, it is the test choosing where to
// stand, and it says so.

import { describe, expect, it } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import type { DogInput } from '../src/sim/control';
import type { Vec } from '../src/sim/geometry';
import { dist, pointInPolygon } from '../src/sim/geometry';
import { LIFTS } from '../src/sim/lifts';
import { MissionSim } from '../src/sim/mission';
import type { Obstacle } from '../src/sim/obstacles';
import { allObstacles, clearAt } from '../src/sim/obstacles';
import { slopeAt } from '../src/sim/relief';
import type { ZoneId } from '../src/sim/resort';
import { PLAY_BOUNDS, ZONES, zoneAt } from '../src/sim/resort';
import { ALTERNATE_SEED, DEFAULT_SEED, HOURGLASS_SEED, TOUR_SEED } from '../src/sim/scenario';
import { MOXIE } from '../src/sim/search';
import { snowFeatureHeight } from '../src/sim/snow-features';
import { TourSim } from '../src/sim/tour';
import type { Result, SimEvent } from '../src/sim/types';
import { DOG_GAITS, DT, STILL, controlOf, dogHold, dogOf, dogSettle, dogTap, dogTo, playLead, playMoxie } from './dog';
import { evacuate, rescue, respond } from './shift';
import { startTour } from './tour';

const PATROL_SEEDS = [DEFAULT_SEED, ALTERNATE_SEED] as const;
const TOUR_SEEDS = [TOUR_SEED, HOURGLASS_SEED] as const;
const SEEDS = [...PATROL_SEEDS, ...TOUR_SEEDS] as const;

/** The fastest Moxie can be asked to go: a sprint, downhill, on firm snow. */
const DOG_TOP = 208 * 1.14;
const SWITCH_TO_LEAD = /switch to (the )?lead/i;

interface Run {
  sim: MissionSim;
  pilot: Autopilot;
}

const isTour = (seed: string): boolean => (TOUR_SEEDS as readonly string[]).includes(seed);
const fresh = (seed: string): MissionSim => (isTour(seed) ? new TourSim(seed) : new MissionSim(seed));
const snap = (sim: MissionSim): string => JSON.stringify(sim.state);
/** Everything but the control block: the mountain, the people, the dog, the clock. */
const world = (sim: MissionSim): string => JSON.stringify({ ...sim.state, control: null });

/** Out of the briefing and onto the snow: a patrol shift at its opening, or a tour just led out from the top. */
function afield(seed: string): Run {
  if (isTour(seed)) return startTour(seed);
  const sim = new MissionSim(seed);
  expect(sim.decideSnowcat(false).ok).toBe(true);
  expect(sim.headOut().ok).toBe(true);
  return { sim, pilot: new Autopilot(sim) };
}

/** A patrol shift with the Lead standing at the edge of the debris and nobody yet found. */
function onTheDebris(seed: string): Run & { approach: 'rope-gate' | 'toe' } {
  const run = afield(seed);
  const { sim, pilot } = run;
  sim.reportTerrainSet();
  expect(pilot.runUntil(() => sim.state.phase === 'incident', 30)).toBe(true);
  const approach = respond(run, { stageCat: false, evac: 'snowcat' });
  return { ...run, approach };
}

const open = (sim: MissionSim, p: Vec): boolean => {
  const z = zoneAt(p);
  return !z || !sim.isRestricted(z.id);
};

const inBounds = (p: Vec): boolean => p.x >= PLAY_BOUNDS.minX && p.x <= PLAY_BOUNDS.maxX && p.y >= PLAY_BOUNDS.minY && p.y <= PLAY_BOUNDS.maxY;

/** Whether a dog can run a straight line: no trunk or wall near it, no rope across it, no bank to stop her. */
function laneClear(sim: MissionSim, from: Vec, dir: Vec, length: number, margin = 4): boolean {
  for (let r = 0; r <= length; r += 3) {
    const p = { x: from.x + dir.x * r, y: from.y + dir.y * r };
    if (!inBounds(p) || !clearAt(p, MOXIE.girth + margin) || !open(sim, p)) return false;
    const q = { x: p.x + dir.x * 3, y: p.y + dir.y * 3 };
    if (Math.abs(snowFeatureHeight(q.x, q.y) - snowFeatureHeight(p.x, p.y)) / 3 > 0.25) return false;
  }
  return true;
}

/** A direction Moxie can run in from here for a way, the first one clear going round the compass. */
function openLane(sim: MissionSim, from: Vec, length: number): Vec {
  for (let k = 0; k < 24; k++) {
    const a = (k * Math.PI) / 12;
    const dir = { x: Math.cos(a), y: Math.sin(a) };
    if (laneClear(sim, from, dir, length)) return dir;
  }
  throw new Error(`no open lane from ${JSON.stringify(from)}`);
}

/**
 * Put Moxie on a spot, standing, and looking the way she is about to be sent so that she sets off in a straight
 * line and not round a turn. The test's own hand, for terrain that is a long walk from the lodge.
 */
function place(sim: MissionSim, at: Vec, facing?: Vec): void {
  expect(dogSettle(sim)).toBe(true);
  sim.state.moxie.pos = { ...at };
  if (facing) {
    dogHold(sim, { x: facing.x * 0.1, y: facing.y * 0.1 }, 0.6);
    expect(dogSettle(sim)).toBe(true);
    sim.state.moxie.pos = { ...at };
    expect(sim.state.moxie.facing.x * facing.x + sim.state.moxie.facing.y * facing.y).toBeGreaterThan(0.99);
  }
  dogHold(sim, STILL, 0.2);
  expect(dist(sim.state.moxie.pos, at)).toBeLessThan(0.5);
}

/** A small seeded generator, so a random walk is the same walk every run. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

/** A stick and buttons waggled at random, changed every `every` frames. */
function waggle(rnd: () => number, every = 18): (frame: number) => DogInput {
  let held: DogInput = STILL;
  return (frame) => {
    if (frame % every === 0) {
      const a = rnd() * Math.PI * 2;
      const push = rnd() * 1.2;
      held = {
        x: Math.cos(a) * push, y: Math.sin(a) * push,
        sprint: rnd() < 0.35, focus: rnd() < 0.2, jump: rnd() < 0.25,
        investigate: rnd() < 0.15, bark: rnd() < 0.15, cancel: rnd() < 0.1,
      };
    } else if (frame % every === 2) held = { ...held, jump: false, investigate: false, bark: false, cancel: false };
    return held;
  };
}

/** Every command that is the Lead's alone, and so is refused while Moxie is the one being played. */
function leadCommands(sim: MissionSim): [string, () => Result][] {
  const here = { ...sim.state.player.pos };
  const list: [string, () => Result][] = [
    ['ping', () => sim.ping()],
    ['sendMoxieTo', () => sim.sendMoxieTo(here)],
    ['recallMoxie', () => sim.recallMoxie()],
    ['interact', () => sim.interact()],
    ['callSnowcat', () => sim.callSnowcat()],
    ['callHelicopter', () => sim.callHelicopter()],
    ['launchDrone', () => sim.launchDrone(null)],
    ['fireCannon', () => sim.fireCannon('north-bowl')],
    ['useCharge', () => sim.useCharge()],
    ['closeZone', () => sim.closeZone('kestrel-chutes')],
    ['reopenZone', () => sim.reopenZone('north-bowl')],
    ['sendTomas', () => sim.sendTomas('north-bowl')],
    ['reportTerrainSet', () => sim.reportTerrainSet()],
    ['setMoveTarget', () => sim.setMoveTarget({ x: here.x + 80, y: here.y + 80 })],
    ['setHiking', () => sim.setHiking(true)],
    ['toggleHiking', () => sim.toggleHiking()],
    ['setGear', () => sim.setGear(sim.state.player.gear === 'ski' ? 'board' : 'ski')],
  ];
  if (sim instanceof TourSim) {
    list.push(['hold', () => sim.hold()], ['follow', () => sim.follow()], ['slow', () => sim.slow()], ['takeAlternate', () => sim.takeAlternate()]);
  }
  return list;
}

describe('who holds the controls', () => {
  it.each(SEEDS)('starts with the Lead and will not hand over in the briefing (%s)', (seed) => {
    const sim = fresh(seed);
    const c = controlOf(sim);
    expect(c.owner).toBe('lead');
    expect(c.moxie).toMatchObject({ speed: 0, jumpHeight: 0, clue: 0, digProgress: 0 });
    expect(DOG_GAITS).toContain(c.moxie.gait);
    expect(sim.state.moxie).toBeDefined();

    const before = snap(sim);
    const reason = sim.characterSwitchBlock();
    expect(reason).toEqual(expect.any(String));
    expect(reason).not.toBe('');
    expect(sim.switchCharacter()).toEqual({ ok: false, reason });
    expect(c.owner).toBe('lead');
    // Asking, and being told no, changes nothing.
    sim.setDogInput({ x: 1, y: 0, sprint: true, jump: true, investigate: true, bark: true });
    expect(snap(sim)).toBe(before);
  });

  it.each(SEEDS)('swaps the controls and nothing else, both ways, without a frame passing (%s)', { timeout: 30000 }, (seed) => {
    const { sim, pilot } = afield(seed);
    pilot.run(1.5);
    const s = sim.state;
    const dog = s.moxie;
    const lead = s.player;
    const guests = [...s.guests];
    const mountain = world(sim);

    expect(sim.characterSwitchBlock()).toBeNull();
    expect(sim.switchCharacter()).toEqual({ ok: true });
    expect(s.control.owner).toBe('moxie');
    expect(s.control.notice).toMatch(/MOXIE/i);
    expect(s.control.noticeUntil).toBeGreaterThan(s.clock.shift);
    // The same dog, the same Lead and the same guests, where they were, in the same shift.
    expect(s.moxie).toBe(dog);
    expect(s.player).toBe(lead);
    expect(s.guests).toHaveLength(guests.length);
    s.guests.forEach((g, i) => expect(g).toBe(guests[i]));
    expect(world(sim)).toBe(mountain);

    expect(sim.characterSwitchBlock()).toBeNull();
    expect(sim.switchCharacter()).toEqual({ ok: true });
    expect(s.control.owner).toBe('lead');
    expect(s.control.notice).toMatch(/LEAD/i);
    expect(s.moxie).toBe(dog);
    expect(s.player).toBe(lead);
    expect(world(sim)).toBe(mountain);
  });

  it.each(SEEDS)('carries both of them through a handover with no jump in position or speed (%s)', { timeout: 30000 }, (seed) => {
    const { sim, pilot } = afield(seed);
    const s = sim.state;
    const c = dogOf(sim);
    pilot.run(1);

    let dogWas = { ...s.moxie.pos };
    let leadWas = { ...s.player.pos };
    let dogStep = 0;
    let leadStep = 0;
    const watch = (): void => {
      dogStep = Math.max(dogStep, dist(s.moxie.pos, dogWas));
      leadStep = Math.max(leadStep, dist(s.player.pos, leadWas));
      dogWas = { ...s.moxie.pos };
      leadWas = { ...s.player.pos };
    };
    const frame = (input?: DogInput): void => {
      if (input) sim.setDogInput(input);
      sim.step(DT);
      watch();
    };

    for (let i = 0; i < 30; i++) frame();
    playMoxie(sim);
    // She was at heel a moment ago: whatever she was doing, she is not flung anywhere by the switch.
    const dir = openLane(sim, s.moxie.pos, 200);
    for (let i = 0; i < 36; i++) {
      const before = { ...s.moxie.pos };
      frame({ x: dir.x, y: dir.y, sprint: true });
      // Her reported speed is the ground she actually covered.
      expect(c.speed).toBeCloseTo(dist(s.moxie.pos, before) / DT, 3);
      expect(c.speed).toBeCloseTo(Math.hypot(c.velocity.x, c.velocity.y), 6);
    }
    const sprinting = c.speed;
    expect(sprinting).toBeGreaterThan(100);

    playLead(sim);
    const after: number[] = [];
    for (let i = 0; i < 60; i++) {
      frame();
      after.push(c.speed);
    }
    // Handed back at a sprint she runs on, easing into whatever the companion does next, never stopped dead.
    expect(after[0]).toBeGreaterThan(sprinting * 0.4);
    expect(after[0]).toBeLessThanOrEqual(sprinting + 1);
    for (let i = 1; i < after.length; i++) expect(Math.abs(after[i] - after[i - 1])).toBeLessThanOrEqual(MOXIE.speedHeelVehicle);

    expect(dogStep).toBeLessThanOrEqual(Math.max(DOG_TOP, MOXIE.speedHeelVehicle) * DT + 0.5);
    expect(leadStep).toBeLessThan(450 * DT);
  });

  it.each(SEEDS)('ignores the dog stick while the Lead is played, and holds nothing over to the switch (%s)', { timeout: 30000 }, (seed) => {
    const a = afield(seed);
    const b = afield(seed);
    const rnd = lcg(7);
    const stick = waggle(rnd, 6);
    for (let i = 0; i < 90; i++) {
      b.sim.setDogInput({ ...stick(i), x: 1, y: -1 });
      a.sim.step(DT);
      b.sim.step(DT);
    }
    expect(b.sim.state.control.owner).toBe('lead');
    expect(snap(b.sim)).toBe(snap(a.sim));

    // A stick held before the switch is not a stick held after it.
    playMoxie(a.sim);
    playMoxie(b.sim);
    for (let i = 0; i < 45; i++) {
      a.sim.step(DT);
      b.sim.step(DT);
    }
    expect(snap(b.sim)).toBe(snap(a.sim));
  });

  it.each(SEEDS)('ignores the Lead’s stick and refuses the Lead’s commands while Moxie is played (%s)', { timeout: 30000 }, (seed) => {
    const a = afield(seed);
    const b = afield(seed);
    a.pilot.run(1);
    b.pilot.run(1);
    playMoxie(a.sim);
    playMoxie(b.sim);
    const dir = openLane(a.sim, a.sim.state.moxie.pos, 200);
    const commands = leadCommands(b.sim);

    for (const [name, call] of commands) {
      expect(call(), name).toEqual({ ok: false, reason: expect.stringMatching(SWITCH_TO_LEAD) });
    }
    expect(b.sim.currentInteraction()).toBeNull();
    for (const ability of b.sim.abilities()) {
      expect(ability.ok, ability.id).toBe(false);
      expect(ability.reason, ability.id).toMatch(SWITCH_TO_LEAD);
    }
    expect(b.sim.checkGear()).toMatch(SWITCH_TO_LEAD);
    expect(b.sim.canHike()).toBe(false);
    expect(b.sim.cancelLiftQueue()).toBe(false);

    for (let i = 0; i < 90; i++) {
      const input = { x: dir.x * 0.7, y: dir.y * 0.7 };
      a.sim.setDogInput(input);
      b.sim.setDogInput(input);
      b.sim.setMoveInput({ x: i % 2 ? 1 : -1, y: 1 }, { carve: 1, tuck: 1 });
      b.sim.setBrake(i % 3 === 0);
      b.sim.strideToward({ x: 0, y: 0 });
      if (i % 15 === 0) for (const [, call] of commands) call();
      a.sim.step(DT);
      b.sim.step(DT);
    }
    expect(b.sim.state.control.owner).toBe('moxie');
    expect(snap(b.sim)).toBe(snap(a.sim));
    for (const lift of Object.values(b.sim.state.lifts)) expect(lift.queue).not.toContain('lead');

    // The map is shared: a mark or a waypoint is not the Lead's body.
    expect(b.sim.setWaypoint({ x: 1200, y: 3000 }, 'Dog mark').ok).toBe(true);
    expect(b.sim.markZone('north-bowl').ok).toBe(true);
    expect(b.sim.clearWaypoint().ok).toBe(true);
  });

  it.each(SEEDS)('stops with the game: a pause blocks the switch, freezes Moxie and lets go of her stick (%s)', { timeout: 30000 }, (seed) => {
    const { sim, pilot } = afield(seed);
    const s = sim.state;
    pilot.run(1);
    playMoxie(sim);
    const dir = openLane(sim, s.moxie.pos, 260);
    dogHold(sim, { x: dir.x, y: dir.y }, 0.8);
    expect(dogOf(sim).speed).toBeGreaterThan(60);

    const pauses = s.facts.pausedCount;
    sim.setPaused(true);
    expect(s.facts.pausedCount).toBe(pauses + 1);
    const frozen = snap(sim);
    const reason = sim.characterSwitchBlock();
    expect(reason).toMatch(/resume|pause/i);
    expect(sim.switchCharacter()).toEqual({ ok: false, reason });
    expect(s.control.owner).toBe('moxie');
    for (let i = 0; i < 30; i++) {
      sim.setDogInput({ x: -dir.x, y: -dir.y, sprint: true, jump: i % 5 === 0, bark: i % 7 === 0, investigate: i % 3 === 0 });
      sim.step(DT);
    }
    expect(snap(sim)).toBe(frozen);

    // Neither the stick held going in nor the one waggled during the pause is still held coming out.
    sim.setPaused(false);
    const at = { ...s.moxie.pos };
    for (let i = 0; i < 60; i++) sim.step(DT);
    expect(dogOf(sim).speed).toBeLessThan(1);
    expect(dogOf(sim).jumpHeight).toBe(0);
    expect(dist(s.moxie.pos, at)).toBeLessThan(30);
    expect((s.moxie.pos.x - at.x) * dir.x + (s.moxie.pos.y - at.y) * dir.y).toBeGreaterThanOrEqual(0);
    expect(sim.characterSwitchBlock()).toBeNull();
    playLead(sim);
  });

  it.each(SEEDS)('plays the same shift twice from the same seed and the same inputs (%s)', { timeout: 60000 }, (seed) => {
    const play = (): string => {
      const { sim, pilot } = afield(seed);
      pilot.run(0.5);
      playMoxie(sim);
      const stick = waggle(lcg(20260601));
      for (let i = 0; i < 30 * 15; i++) {
        sim.setDogInput(stick(i));
        sim.step(DT);
      }
      sim.setDogInput(STILL);
      // A random press may have started her digging or left her in the air: wait that out before switching back.
      for (let i = 0; i < 90 && sim.characterSwitchBlock(); i++) {
        if (dogOf(sim).digProgress > 0) dogTap(sim, 'cancel');
        else sim.step(DT);
      }
      playLead(sim);
      pilot.run(4);
      return snap(sim);
    };
    expect(play()).toBe(play());
  });
});

describe('Moxie under the stick', () => {
  it('jumps over the authored bank and lands on the far side', () => {
    const { sim } = afield(HOURGLASS_SEED);
    playMoxie(sim);
    const c = dogOf(sim);
    const dog = sim.state.moxie;
    const bank = { x: 1300, y: 560 };
    const start = { x: bank.x, y: bank.y - 11 };
    const forward = { x: 0, y: 0.65 };
    expect(snowFeatureHeight(bank.x, bank.y)).toBeGreaterThan(4);
    expect(clearAt(start, MOXIE.girth)).toBe(true);
    expect(open(sim, start)).toBe(true);
    place(sim, start, { x: 0, y: 1 });
    dogTap(sim, 'jump', forward);
    let clearedInAir = false;
    dogHold(sim, forward, 0.7, () => {
      if (snowFeatureHeight(dog.pos.x, dog.pos.y) > 3 && c.jumpHeight > 0.5) clearedInAir = true;
      expect(clearAt(dog.pos, MOXIE.girth - 0.04)).toBe(true);
    });
    expect(clearedInAir).toBe(true);
    expect(dog.pos.y).toBeGreaterThan(bank.y + 7);
    expect(c.jumpHeight).toBe(0);
  });

  it.each(PATROL_SEEDS)('walks, trots, runs, sprints, sniffs and stops (%s)', (seed) => {
    const { sim } = afield(seed);
    const s = sim.state;
    const c = dogOf(sim);
    playMoxie(sim);
    const home = { ...s.moxie.pos };
    const dir = openLane(sim, home, 300);
    const full = { x: dir.x, y: dir.y };
    place(sim, home, dir);

    const running: number[] = [];
    dogHold(sim, full, 1.4, () => running.push(c.speed));
    const run = c.speed;
    // She gathers speed over a few strides and holds it.
    expect(running[0]).toBeLessThan(run * 0.4);
    for (let i = 1; i < running.length; i++) expect(running[i]).toBeGreaterThanOrEqual(running[i - 1] - 0.5);
    expect(run).toBeGreaterThan(90);
    expect(run).toBeLessThanOrEqual(135 * 1.14 + 0.5);
    expect(['run', 'bound']).toContain(c.gait);
    expect(s.moxie.moving).toBe(true);
    expect(s.moxie.facing.x * dir.x + s.moxie.facing.y * dir.y).toBeGreaterThan(0.99);
    expect(Math.cos(c.heading) * dir.x + Math.sin(c.heading) * dir.y).toBeGreaterThan(0.99);
    expect((s.moxie.pos.x - home.x) * dir.x + (s.moxie.pos.y - home.y) * dir.y).toBeGreaterThan(100);

    // Stick let go: she stops in a couple of strides and stays stopped.
    expect(dogSettle(sim, {}, 2)).toBe(true);
    const stood = { ...s.moxie.pos };
    dogHold(sim, STILL, 1);
    expect(dist(s.moxie.pos, stood)).toBeLessThan(1);
    expect(c.gait).toBe('idle');
    expect(s.moxie.moving).toBe(false);

    place(sim, home, dir);
    const rested = s.moxie.stamina;
    dogHold(sim, { ...full, sprint: true }, 1.1);
    const sprint = c.speed;
    expect(sprint).toBeGreaterThan(run * 1.3);
    expect(sprint).toBeLessThanOrEqual(DOG_TOP + 0.5);
    expect(['sprint', 'bound']).toContain(c.gait);
    // A sprint costs her, and what it costs comes back.
    expect(s.moxie.stamina).toBeLessThan(rested);
    const spent = s.moxie.stamina;
    expect(dogSettle(sim, {}, 2)).toBe(true);
    dogHold(sim, STILL, 2);
    expect(s.moxie.stamina).toBeGreaterThan(spent);
    expect(s.moxie.stamina).toBeLessThanOrEqual(100);

    place(sim, home, dir);
    dogHold(sim, { ...full, focus: true }, 1.5);
    expect(c.gait).toBe('sniff');
    expect(c.speed).toBeGreaterThan(20);
    expect(c.speed).toBeLessThanOrEqual(45 * 1.14 + 0.5);
    expect(c.speed).toBeLessThan(run * 0.45);
    // Nose down with a sprint asked for is still nose down.
    dogHold(sim, { ...full, focus: true, sprint: true }, 0.5);
    expect(c.gait).toBe('sniff');
    expect(c.speed).toBeLessThanOrEqual(45 * 1.14 + 0.5);

    place(sim, home, dir);
    dogHold(sim, { x: dir.x * 0.3, y: dir.y * 0.3 }, 1.5);
    expect(c.speed).toBeGreaterThan(15);
    expect(c.speed).toBeLessThan(run * 0.5);
    expect(['walk', 'trot']).toContain(c.gait);
  });

  it.each(PATROL_SEEDS)('jumps once for a held button, lands, and cannot jump nose-down (%s)', (seed) => {
    const { sim } = afield(seed);
    const s = sim.state;
    const c = dogOf(sim);
    playMoxie(sim);
    dogHold(sim, STILL, 0.3);
    sim.drainEvents();
    const at = { ...s.moxie.pos };

    const heights: number[] = [];
    dogHold(sim, { ...STILL, jump: true }, 1.5, () => {
      heights.push(c.jumpHeight);
      if (c.jumpHeight > 0) expect(c.gait).toBe('jump');
    });
    const lands = (events: SimEvent[]): number => events.filter((e) => e.kind === 'moxie-motion' && e.cue === 'land').length;
    const arcs = (h: number[]): number => h.filter((v, i) => v > 0 && (i === 0 || h[i - 1] === 0)).length;
    const peak = Math.max(...heights);
    expect(peak).toBeGreaterThan(1.5);
    expect(peak).toBeLessThan(5);
    expect(arcs(heights)).toBe(1);
    const airborne = heights.filter((h) => h > 0).length;
    expect(airborne).toBeGreaterThanOrEqual(6);
    expect(airborne).toBeLessThanOrEqual(24);
    // Up, then down: one arc with one top.
    const top = heights.indexOf(peak);
    for (let i = 1; i <= top; i++) expect(heights[i]).toBeGreaterThanOrEqual(heights[i - 1]);
    expect(c.jumpHeight).toBe(0);
    expect(lands(sim.drainEvents())).toBe(1);
    // A standing jump comes down where it went up.
    expect(dist(s.moxie.pos, at)).toBeLessThan(1);

    // Let go and press again, and she jumps again.
    const again: number[] = [];
    dogTap(sim, 'jump');
    dogHold(sim, STILL, 1, () => again.push(c.jumpHeight));
    expect(Math.max(c.jumpHeight, ...again)).toBeGreaterThan(1.5);
    expect(c.jumpHeight).toBe(0);
    expect(lands(sim.drainEvents())).toBe(1);

    // Nose down she keeps her feet on the snow.
    const sniffing: number[] = [];
    dogTap(sim, 'jump', { ...STILL, focus: true });
    dogHold(sim, { ...STILL, focus: true }, 0.6, () => sniffing.push(c.jumpHeight));
    expect(Math.max(...sniffing)).toBe(0);
  });

  it.each(PATROL_SEEDS)('goes round a tree and never through one, on the ground or in the air (%s)', (seed) => {
    const { sim } = afield(seed);
    const s = sim.state;
    playMoxie(sim);
    const reach = (o: Obstacle): number => o.r + MOXIE.girth;
    const approaches: { o: Obstacle; from: Vec }[] = [];
    const near = [...allObstacles()].sort((a, b) => dist(a.pos, s.moxie.pos) - dist(b.pos, s.moxie.pos));
    for (const o of near) {
      if (approaches.length >= 6) break;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4;
        const out = { x: Math.cos(a), y: Math.sin(a) };
        const from = { x: o.pos.x + out.x * (reach(o) + 45), y: o.pos.y + out.y * (reach(o) + 45) };
        // A clear run-up to the trunk and nothing else to hit on the way.
        if (!laneClear(sim, from, { x: -out.x, y: -out.y }, 40, 2)) continue;
        if (allObstacles().some((p) => p !== o && dist(p.pos, o.pos) < 30)) continue;
        approaches.push({ o, from });
        break;
      }
    }
    expect(approaches.length).toBe(6);

    for (const [n, { o, from }] of approaches.entries()) {
      const d = dist(o.pos, from);
      const at = { x: (o.pos.x - from.x) / d, y: (o.pos.y - from.y) / d };
      place(sim, from, at);
      let closest = Infinity;
      let frame = 0;
      dogHold(sim, { x: at.x, y: at.y, sprint: n % 2 === 0 }, 1.2, () => {
        // Every third approach she is thrown at it in the air as well.
        if (n % 3 === 0 && frame++ % 8 === 0) sim.setDogInput({ x: at.x, y: at.y, jump: frame % 16 === 1 });
        closest = Math.min(closest, dist(s.moxie.pos, o.pos));
        expect(dist(s.moxie.pos, o.pos), `inside ${o.kind} at ${JSON.stringify(o.pos)}`).toBeGreaterThanOrEqual(reach(o) - 0.25);
        expect(clearAt(s.moxie.pos, MOXIE.girth - 0.5)).toBe(true);
      });
      // She really did run into it, and it turned her.
      expect(closest, `never reached ${o.kind} at ${JSON.stringify(o.pos)}`).toBeLessThan(reach(o) + 4);
    }
  });

  it.each(PATROL_SEEDS)('climbs slower than she descends on the same pitch (%s)', (seed) => {
    const { sim } = afield(seed);
    const c = dogOf(sim);
    playMoxie(sim);

    // An open pitch of ordinary steepness with a clear fall line through it, the first one on a fixed grid.
    let spot: Vec | null = null;
    for (let y = 700; y <= 3800 && !spot; y += 40) {
      for (let x = 1200; x <= 2600 && !spot; x += 40) {
        const here = { x, y };
        const { pitch, fall } = slopeAt(here);
        if (pitch < 0.3 || pitch > 0.6 || zoneAt(here)) continue;
        const even = [-90, -45, 45, 90].every((r) => {
          const p = { x: x + fall.x * r, y: y + fall.y * r };
          const slope = slopeAt(p);
          return !zoneAt(p) && slope.pitch > 0.25 && slope.pitch < 0.7 && slope.fall.x * fall.x + slope.fall.y * fall.y > 0.9
            && sim.snow.surfaceAt(p) === sim.snow.surfaceAt(here);
        });
        if (even && laneClear(sim, here, fall, 110) && laneClear(sim, here, { x: -fall.x, y: -fall.y }, 110)) spot = here;
      }
    }
    expect(spot).not.toBeNull();
    const fall = slopeAt(spot!).fall;

    place(sim, spot!, fall);
    dogHold(sim, { x: fall.x, y: fall.y }, 0.8);
    const down = c.speed;
    place(sim, spot!, { x: -fall.x, y: -fall.y });
    dogHold(sim, { x: -fall.x, y: -fall.y }, 0.8);
    const up = c.speed;
    place(sim, spot!, { x: -fall.y, y: fall.x });
    dogHold(sim, { x: -fall.y, y: fall.x }, 0.8);
    const across = c.speed;

    expect(up).toBeGreaterThan(30);
    expect(up).toBeLessThan(down * 0.9);
    expect(across).toBeGreaterThan(up);
    expect(across).toBeLessThanOrEqual(down + 1);
  });

  it.each(PATROL_SEEDS)('is turned back by the rope of closed and out-of-bounds terrain (%s)', (seed) => {
    const shut = new MissionSim(seed);
    expect(shut.decideSnowcat(false).ok).toBe(true);
    expect(shut.closeZone('north-bowl').ok).toBe(true);
    expect(shut.headOut().ok).toBe(true);
    playMoxie(shut);
    expect(shut.isRestricted('north-bowl')).toBe(true);
    expect(shut.isRestricted('hourglass')).toBe(true);

    for (const id of ['north-bowl', 'hourglass'] as ZoneId[]) {
      const polygon = ZONES[id].polygon;
      // Somewhere along the rope with open snow outside it and a straight run in.
      let gate: { from: Vec; into: Vec } | null = null;
      for (let i = 0; i < polygon.length && !gate; i++) {
        const a = polygon[i];
        const b = polygon[(i + 1) % polygon.length];
        const edge = dist(a, b) || 1;
        for (const t of [0.5, 0.3, 0.7]) {
          const mid = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
          for (const side of [1, -1]) {
            const n = { x: (-(b.y - a.y) / edge) * side, y: ((b.x - a.x) / edge) * side };
            const from = { x: mid.x + n.x * 40, y: mid.y + n.y * 40 };
            const into = { x: mid.x - n.x * 60, y: mid.y - n.y * 60 };
            if (zoneAt(from) || !pointInPolygon(into, polygon) || zoneAt(into)?.id !== id) continue;
            if (!laneClear(shut, from, { x: -n.x, y: -n.y }, 30)) continue;
            let clear = true;
            for (let r = 30; r <= 100 && clear; r += 3) clear = clearAt({ x: from.x - n.x * r, y: from.y - n.y * r }, MOXIE.girth + 4);
            if (clear) gate = { from, into };
          }
          if (gate) break;
        }
      }
      expect(gate, `no way up to the ${id} rope`).not.toBeNull();
      const { from, into } = gate!;

      const to = { x: (into.x - from.x) / dist(into, from), y: (into.y - from.y) / dist(into, from) };
      place(shut, from, to);
      let inside = 0;
      let frame = 0;
      dogHold(shut, { x: to.x, y: to.y, sprint: true }, 2.5, () => {
        if (frame++ % 10 === 0) shut.setDogInput({ x: to.x, y: to.y, sprint: true, jump: frame % 20 === 1 });
        if (zoneAt(shut.state.moxie.pos)?.id === id) inside++;
      });
      expect(inside, id).toBe(0);
      // She ran straight at it and was stopped at it: the rope is 40 m from where she set off.
      const ran = (shut.state.moxie.pos.x - from.x) * to.x + (shut.state.moxie.pos.y - from.y) * to.y;
      expect(ran, id).toBeGreaterThan(25);
      expect(ran, id).toBeLessThanOrEqual(40.5);

      if (id !== 'north-bowl') continue;
      // The same run with the bowl open goes straight in.
      const openSim = new MissionSim(seed);
      expect(openSim.decideSnowcat(false).ok).toBe(true);
      expect(openSim.headOut().ok).toBe(true);
      openSim.state.zones['north-bowl'].status = 'open';
      playMoxie(openSim);
      place(openSim, from, to);
      dogHold(openSim, { x: to.x, y: to.y, sprint: true }, 2.5);
      expect(zoneAt(openSim.state.moxie.pos)?.id).toBe('north-bowl');
    }
  });

  it.each(SEEDS)('stays on the mountain, out of the trees and inside her limits under a random stick (%s)', { timeout: 60000 }, (seed) => {
    const { sim, pilot } = afield(seed);
    const s = sim.state;
    const c = dogOf(sim);
    pilot.run(0.5);
    playMoxie(sim);
    const leadAt = { ...s.player.pos };
    const patrol = !isTour(seed);
    // On patrol she is also set down in the middle of the mountain, beside the bowl's rope and in the trees.
    const starts: (Vec | null)[] = patrol ? [null, { x: 1760, y: 880 }, { x: 2300, y: 2200 }, { x: 1100, y: 3000 }] : [null];
    const rnd = lcg(412);

    for (const start of starts) {
      if (start) {
        const at = [0, 20, -20, 40, -40].map((dx) => ({ x: start.x + dx, y: start.y })).find((p) => clearAt(p, MOXIE.girth + 2) && open(sim, p));
        expect(at).toBeDefined();
        dogHold(sim, STILL, 1.5);
        if (c.digProgress > 0) dogTap(sim, 'cancel');
        place(sim, at!);
      }
      const stick = waggle(rnd);
      for (let i = 0; i < 30 * 25; i++) {
        const before = { ...s.moxie.pos };
        const surface = sim.snow.surfaceAt(before);
        sim.setDogInput(stick(i));
        sim.step(DT);
        const p = s.moxie.pos;
        expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
        expect(inBounds(p), JSON.stringify(p)).toBe(true);
        expect(clearAt(p, MOXIE.girth - 0.5), JSON.stringify(p)).toBe(true);
        if (patrol) expect(open(sim, p), JSON.stringify(p)).toBe(true);
        expect(dist(p, before)).toBeLessThanOrEqual(DOG_TOP * DT + 0.01);
        expect(c.speed).toBeCloseTo(dist(p, before) / DT, 3);
        expect(c.jumpHeight).toBeGreaterThanOrEqual(0);
        expect(c.jumpHeight).toBeLessThan(5);
        expect(c.clue).toBeGreaterThanOrEqual(0);
        expect(c.clue).toBeLessThanOrEqual(1);
        expect(c.digProgress).toBeGreaterThanOrEqual(0);
        expect(c.digProgress).toBeLessThanOrEqual(1);
        expect(s.moxie.stamina).toBeGreaterThanOrEqual(0);
        expect(s.moxie.stamina).toBeLessThanOrEqual(100);
        expect(DOG_GAITS).toContain(c.gait);
        expect(c.surface).toBe(surface);
        if (c.gait === 'bound') expect(['powder', 'deep']).toContain(surface);
      }
    }
    // Nobody is buried and nobody is lost: nothing she does out here marks a find.
    expect(s.search.markers.filter((m) => m.kind === 'alert')).toEqual([]);
    expect(s.people).toEqual([]);
    // On patrol the Lead stands where they were left for the whole of it.
    if (patrol) {
      expect(dist(s.player.pos, leadAt)).toBeLessThan(2);
      expect(s.control.leadStatus).toMatch(/holding|standing/i);
    }
  });
});

describe('Moxie and the Lead take turns on patrol', () => {
  it.each(PATROL_SEEDS)('comes back to heel when the controls go back to the Lead (%s)', (seed) => {
    const { sim, pilot } = afield(seed);
    const s = sim.state;
    playMoxie(sim);
    const dir = openLane(sim, s.moxie.pos, 300);
    dogHold(sim, { x: dir.x, y: dir.y, sprint: true }, 1.4);
    expect(dogSettle(sim)).toBe(true);
    const away = dist(s.moxie.pos, s.player.pos);
    expect(away).toBeGreaterThan(150);
    expect(s.moxie.state).toBe('heel');

    playLead(sim);
    expect(pilot.runUntil(() => dist(s.moxie.pos, s.player.pos) < 90 && !s.moxie.moving, 20)).toBe(true);
    expect(s.moxie.cue).toMatch(/heel/i);
    expect(s.moxie.state).toBe('heel');
    expect(s.moxie.sends).toBe(0);
    // And she takes orders again.
    expect(sim.checkMoxieRecall()).not.toMatch(SWITCH_TO_LEAD);
  });

  it.each(PATROL_SEEDS)('picks her search up where it was when a handover interrupts it (%s)', { timeout: 60000 }, (seed) => {
    const { sim, pilot } = onTheDebris(seed);
    const s = sim.state;
    expect(sim.sendMoxieTo(s.incident!.searchArea.center).ok).toBe(true);
    pilot.run(1);
    const working = s.moxie.state;
    expect(['ranging', 'clue']).toContain(working);
    const target = s.moxie.target && { ...s.moxie.target };
    const running = dogOf(sim).speed;
    expect(running).toBeGreaterThan(50);

    let was = { ...s.moxie.pos };
    let step = 0;
    const watch = (): void => {
      step = Math.max(step, dist(s.moxie.pos, was));
      was = { ...s.moxie.pos };
    };
    playMoxie(sim);
    expect(s.moxie.state).toBe(working);
    expect(s.moxie.target).toEqual(target);
    // The stick is centred: she eases down from the AI's run, she does not stop dead.
    const eased: number[] = [];
    dogHold(sim, STILL, 0.4, () => {
      watch();
      eased.push(dogOf(sim).speed);
    });
    expect(eased[0]).toBeGreaterThan(running * 0.4);
    expect(eased[0]).toBeLessThanOrEqual(running + 1);
    for (let i = 1; i < eased.length; i++) expect(eased[i]).toBeLessThanOrEqual(eased[i - 1] + 0.5);
    expect(s.search.markers.filter((m) => m.kind === 'alert')).toEqual([]);

    playLead(sim);
    expect(s.moxie.state).toBe(working);
    let alerted = false;
    for (let i = 0; i < 30 * 120 && !alerted; i++) {
      sim.step(DT);
      watch();
      alerted = s.moxie.state === 'alert';
    }
    expect(alerted).toBe(true);
    expect(step).toBeLessThanOrEqual(MOXIE.speedHeelVehicle * DT + 0.5);
    expect(s.facts.moxieSends).toBe(1);
    expect(s.people[0]).toMatchObject({ status: 'located', locatedBy: 'moxie' });
  });

  it.each(PATROL_SEEDS)('lets Moxie dig out an alert that the Lead then probes, digs and carries out (%s)', { timeout: 120000 }, (seed) => {
    const run = onTheDebris(seed);
    const { sim, pilot } = run;
    const s = sim.state;
    const c = dogOf(sim);
    const hidden = sim.debugReveal();
    const buried = hidden.buried!;
    const alertPoint = hidden.alertPoint!;
    /** The buried person's place is never in the shared state, whoever is being played. */
    const sealed = (): void => {
      const text = snap(sim);
      expect(text).not.toContain(String(buried.x));
      expect(text).not.toContain(String(buried.y));
      for (const m of s.search.markers) if (m.kind !== 'strike') expect(dist(m.center, buried)).toBeGreaterThan(30);
    };
    sealed();
    expect(s.people).toHaveLength(1);
    expect(s.people[0].status).toBe('unlocated');

    playMoxie(sim);
    const leadAt = { ...s.player.pos };
    expect(sim.ping()).toEqual({ ok: false, reason: expect.stringMatching(SWITCH_TO_LEAD) });

    // Out across the debris with her nose down for the last of it. The test knows where to walk her; she only
    // knows how strong the scent is.
    let scent = 0;
    let frame = 0;
    expect(dogTo(sim, alertPoint, {
      tolerance: 20, focusWithin: 170, maxSeconds: 120,
      each: () => {
        scent = Math.max(scent, c.clue);
        if (frame++ % 15 === 0) sealed();
      },
    })).toBe(true);
    expect(scent).toBeGreaterThan(0.5);
    expect(c.interaction).toMatch(/investigate/i);
    // Getting there is not finding: nothing is marked and nobody is located until she digs.
    expect(s.search.markers.filter((m) => m.kind === 'alert')).toEqual([]);
    expect(s.people[0].status).toBe('unlocated');
    expect(s.moxie.state).not.toBe('alert');
    // The Lead has stayed where the player left them, with the probe untouched.
    expect(dist(s.player.pos, leadAt)).toBeLessThan(2);
    expect(s.control.leadStatus).toMatch(/holding/i);

    expect(dogSettle(sim, { focus: true })).toBe(true);
    sim.drainEvents();
    dogTap(sim, 'investigate', { ...STILL, focus: true });
    const progress: number[] = [];
    for (let i = 0; i < 30 * 4 && s.moxie.state !== 'alert'; i++) {
      expect(c.digProgress).toBeGreaterThan(0);
      expect(c.digProgress).toBeLessThanOrEqual(1);
      expect(c.gait).toBe('dig');
      progress.push(c.digProgress);
      // Mid-dig is not a moment to change characters.
      const reason = sim.characterSwitchBlock();
      expect(reason).toMatch(/investigat/i);
      if (i === 5) expect(sim.switchCharacter()).toEqual({ ok: false, reason });
      sim.setDogInput({ ...STILL, focus: true });
      sim.step(DT);
    }
    expect(progress.length).toBeGreaterThan(20);
    for (let i = 1; i < progress.length; i++) expect(progress[i]).toBeGreaterThan(progress[i - 1]);
    expect(s.control.owner).toBe('moxie');

    // Her alert is an area for the Lead to check: it contains the person without pointing at them.
    expect(s.moxie.state).toBe('alert');
    expect(s.moxie.cue).toMatch(/alert/i);
    expect(c.digProgress).toBe(0);
    expect(c.interaction).toMatch(/lead/i);
    const alerts = s.search.markers.filter((m) => m.kind === 'alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ radius: MOXIE.alertRadius, personId: 0 });
    expect(dist(alerts[0].center, buried)).toBeLessThanOrEqual(MOXIE.alertRadius);
    expect(dist(alerts[0].center, buried)).toBeGreaterThan(30);
    expect(s.people[0]).toMatchObject({ status: 'located', locatedBy: 'moxie', excavated: false });
    expect(s.facts.moxieAlertAt).not.toBeNull();
    expect(s.facts.moxieSends).toBe(0);
    const events = sim.drainEvents();
    expect(events.some((e) => e.kind === 'moxie' && e.cue === 'dig')).toBe(true);
    expect(events.some((e) => e.kind === 'moxie' && e.cue === 'alert')).toBe(true);
    sealed();
    // A dog's paws are not a probe or a shovel.
    expect(s.search.strike).toBeNull();
    expect(s.facts.pings).toBe(0);
    expect(s.patient).toBeNull();
    expect(sim.characterSwitchBlock()).toBeNull();

    // Pressing again marks nothing new.
    dogTap(sim, 'investigate', { ...STILL, focus: true });
    dogHold(sim, STILL, 0.5);
    dogTap(sim, 'bark');
    expect(s.search.markers.filter((m) => m.kind === 'alert')).toHaveLength(1);

    // The Lead sees the alert and walks to it, and that is all they do without a player.
    const far = dist(s.player.pos, alerts[0].center);
    let leadStep = 0;
    let leadWas = { ...s.player.pos };
    for (let i = 0; i < 30 * 150 && !SWITCH_TO_LEAD.test(s.control.leadStatus); i++) {
      sim.setDogInput(STILL);
      sim.step(DT);
      leadStep = Math.max(leadStep, dist(s.player.pos, leadWas));
      leadWas = { ...s.player.pos };
      expect(open(sim, s.player.pos)).toBe(true);
    }
    expect(s.control.leadStatus).toMatch(SWITCH_TO_LEAD);
    expect(s.player.mode).toBe('foot');
    expect(leadStep).toBeLessThan(5);
    expect(dist(s.player.pos, alerts[0].center)).toBeLessThanOrEqual(Math.max(far, 60));
    const waiting = { ...s.player.pos };
    dogHold(sim, STILL, 5);
    expect(dist(s.player.pos, waiting)).toBeLessThan(2);
    expect(s.facts.pings).toBe(0);
    expect(s.search.strike).toBeNull();
    expect(s.patient).toBeNull();
    expect(s.people[0]).toMatchObject({ status: 'located', excavated: false });
    expect(s.phase).toBe('incident');
    sealed();

    // Back in the Lead's boots: the probe confirms inside her area, and the rest is the Lead's rescue.
    playLead(sim);
    expect(s.moxie.state).toBe('alert');
    expect(sim.checkPing()).toBeNull();
    expect(pilot.homeIn()).toBe(true);
    expect(s.facts.strikeInsideAlert).toBe(true);
    expect(s.facts.pings).toBeGreaterThan(0);
    expect(dist(s.search.strike!, buried)).toBeLessThan(dist(alerts[0].center, buried));

    // From here every frame of the carry-out is watched for the moments a switch is not allowed.
    const blocks: Record<string, Set<string | null>> = {};
    const step = sim.step.bind(sim);
    sim.step = (dt: number): void => {
      step(dt);
      const key = s.player.channel ? `channel:${s.player.channel.kind}` : s.player.mode;
      (blocks[key] ??= new Set()).add(s.phase === 'debrief' ? 'debrief' : sim.characterSwitchBlock());
    };
    rescue(run, { stageCat: false, evac: 'snowcat' });
    expect(s.people[0].status).toBe('rescued');
    expect(s.phase).toBe('evacuation');
    expect(s.moxie.state).toBe('heel');
    evacuate(run, { stageCat: false, evac: 'snowcat' }, run.approach);

    expect([...blocks['channel:stabilize']]).toEqual([expect.stringMatching(/interaction/i)]);
    for (const mode of ['towing', 'snowcat']) {
      expect(blocks[mode], mode).toBeDefined();
      for (const reason of blocks[mode]) if (reason !== 'debrief') expect(reason, mode).toEqual(expect.any(String));
    }
    expect([...blocks.towing].some((r) => /transport/i.test(r ?? ''))).toBe(true);

    expect(s.phase).toBe('debrief');
    expect(s.control.owner).toBe('lead');
    expect(sim.switchCharacter().ok).toBe(false);
    expect(s.control.owner).toBe('lead');
    // The debrief credits the team: her alert, the Lead's probe inside it, and no send, because she was played.
    expect(JSON.stringify(s.debrief)).toMatch(/Moxie alerted; the Echo Probe confirmed inside her area/);
    expect(s.debrief!.suggestion.title).not.toMatch(/Let Moxie narrow the search/);
  });

  it('lets a dig be called off, and marks nothing for a press in the wrong place', { timeout: 60000 }, () => {
    const { sim } = onTheDebris(DEFAULT_SEED);
    const s = sim.state;
    const c = dogOf(sim);
    const alertPoint = sim.debugReveal().alertPoint!;
    const nose = { ...STILL, focus: true };
    const marks = (): number => s.search.markers.length;
    playMoxie(sim);

    // Where she stands at the start there is nothing under the snow: a press and a bark are just that.
    dogTap(sim, 'investigate', nose);
    dogHold(sim, nose, 0.5);
    expect(c.digProgress).toBe(0);
    dogTap(sim, 'bark');
    dogHold(sim, STILL, 0.5);
    expect(marks()).toBe(0);
    expect(s.people[0].status).toBe('unlocated');
    expect(s.moxie.state).not.toBe('alert');

    expect(dogTo(sim, alertPoint, { tolerance: 20, focusWithin: 170, maxSeconds: 120 })).toBe(true);
    expect(dogSettle(sim, { focus: true })).toBe(true);
    const digging = (): void => {
      dogTap(sim, 'investigate', nose);
      dogHold(sim, nose, 0.4);
      expect(c.digProgress).toBeGreaterThan(0);
      expect(c.gait).toBe('dig');
      expect(sim.characterSwitchBlock()).toMatch(/investigat/i);
    };
    const calledOff = (): void => {
      expect(c.digProgress).toBe(0);
      expect(marks()).toBe(0);
      expect(s.people[0].status).toBe('unlocated');
      expect(s.moxie.state).not.toBe('alert');
      expect(sim.characterSwitchBlock()).toBeNull();
    };

    // She barks beside a burial without it counting as the find: that takes the dig.
    dogTap(sim, 'bark', nose);
    calledOff();

    digging();
    dogTap(sim, 'cancel', nose);
    calledOff();
    // Cancel with nothing to cancel sits her down; the stick gets her up again.
    dogHold(sim, nose, 0.3);

    digging();
    dogTap(sim, 'jump', nose);
    calledOff();
    expect(c.jumpHeight).toBe(0);

    digging();
    const from = { ...s.moxie.pos };
    dogHold(sim, { x: 0.6, y: 0, focus: true }, 0.3);
    calledOff();
    dogTo(sim, from, { tolerance: 6, maxSeconds: 10, focusWithin: 100 });
    expect(dogSettle(sim, { focus: true })).toBe(true);

    // A switch away and back in between leaves the find still to make.
    playLead(sim);
    playMoxie(sim);
    calledOff();

    digging();
    for (let i = 0; i < 90 && s.moxie.state !== 'alert'; i++) {
      sim.setDogInput(nose);
      sim.step(DT);
    }
    expect(s.moxie.state).toBe('alert');
    expect(s.search.markers.filter((m) => m.kind === 'alert')).toHaveLength(1);
    expect(s.people[0]).toMatchObject({ status: 'located', locatedBy: 'moxie' });
  });
});

describe('the moments a switch has to wait', () => {
  it('waits for the Lead to come off the lift', () => {
    const sim = new MissionSim(ALTERNATE_SEED);
    const s = sim.state;
    const lift = LIFTS['summit-express'];
    s.briefing.catDecision = 'base';
    expect(sim.headOut().ok).toBe(true);
    s.player.pos = { x: lift.base.x - 42, y: lift.base.y + 32 };
    expect(sim.currentInteraction()).toMatchObject({ id: 'board-lift', ok: true });

    // Played as Moxie, the Lead does not get in the queue.
    playMoxie(sim);
    expect(sim.interact().ok).toBe(false);
    expect(s.lifts[lift.id].queue).not.toContain('lead');
    playLead(sim);

    expect(sim.interact().ok).toBe(true);
    const queued = sim.characterSwitchBlock();
    expect(queued).toMatch(/transport|unload|lift/i);
    expect(sim.switchCharacter()).toEqual({ ok: false, reason: queued });
    for (let i = 0; i < 10; i++) sim.step(0.1);
    expect(s.lifts[lift.id].passengers[0]?.rider).toBe('lead');
    for (let i = 0; i < 68 && s.lifts[lift.id].passengers.some((p) => p.rider === 'lead'); i++) {
      expect(sim.characterSwitchBlock()).toMatch(/transport|unload|lift/i);
      sim.setDogInput({ x: 1, y: 0, sprint: true });
      sim.step(0.25);
    }
    expect(s.control.owner).toBe('lead');
    expect(s.lifts[lift.id].passengers.map((p) => p.rider)).not.toContain('lead');
    expect(dist(s.player.pos, lift.top)).toBeLessThan(75);

    // Off the chair at the top it is allowed again.
    for (let i = 0; i < 300 && sim.characterSwitchBlock(); i++) sim.step(DT);
    expect(sim.characterSwitchBlock()).toBeNull();
    playMoxie(sim);
    expect(s.moxie.aboard).toBe(false);
    playLead(sim);
  });

  it.each(PATROL_SEEDS)('leaves the snowmobile parked under the Lead while Moxie is played (%s)', (seed) => {
    const { sim, pilot } = afield(seed);
    const s = sim.state;
    expect(pilot.mount()).toBe(true);
    pilot.run(1);
    expect(s.player.mode).toBe('snowmobile');
    expect(sim.characterSwitchBlock()).toBeNull();
    playMoxie(sim);
    const parked = { ...s.player.pos };
    const dir = openLane(sim, s.moxie.pos, 260);
    dogHold(sim, { x: dir.x, y: dir.y }, 1.5);
    dogHold(sim, STILL, 3);
    expect(dist(s.player.pos, parked)).toBeLessThan(2);
    expect(s.player.mode).toBe('snowmobile');
    expect(s.moxie.aboard).toBe(false);
    expect(dist(s.moxie.pos, parked)).toBeGreaterThan(100);

    playLead(sim);
    expect(pilot.dismount()).toBe(true);
    expect(s.player.mode).toBe('foot');
    expect(pilot.runUntil(() => dist(s.moxie.pos, s.player.pos) < 90 && !s.moxie.moving, 20)).toBe(true);
    expect(s.moxie.cue).toMatch(/heel/i);
  });
});
