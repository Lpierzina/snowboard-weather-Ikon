// The Lead answering Moxie while Moxie is the one being played, on the four seeds the game ships.
//
// Nothing here scripts the Lead. The tests hold Moxie's stick, read `control.leadResponse`, and check what the
// simulation did on its own against a short list of things that have to be true whichever way a response goes:
//
//   - it starts from Moxie standing on scent her own meter reads as strong, never from a place under the snow;
//   - the place the Lead takes up is where she stood, and it stays put while she works round it;
//   - the Lead only ever steps on ground that is on the map, off rock and open, and stops rather than cross any other;
//   - a tour's guests are counted in and somebody real is with them before the Lead goes out of their earshot;
//   - the probe, the shovel, treatment and bringing a guest back are still the player's, and still work afterwards.
//
// Whether a given response ends staged or blocked is the access rules' business. These tests accept either and
// check that whichever it was is safe. The wording of the Lead's lines is not asserted anywhere.

import { describe, expect, it, test } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import type { LeadResponse, LeadResponsePhase } from '../src/sim/control';
import { LEAD_RESPONSE, idleLeadResponse } from '../src/sim/control';
import type { Vec } from '../src/sim/geometry';
import { dist } from '../src/sim/geometry';
import { leadGroundBlock, planLeadRoute, scoutLeg } from '../src/sim/lead-response';
import { MissionSim, TUNING } from '../src/sim/mission';
import { OBSTACLE, inWall } from '../src/sim/obstacles';
import { PLAY_BOUNDS, ZONES, inRock, walkable, zoneAt } from '../src/sim/resort';
import { ALTERNATE_SEED, DEFAULT_SEED, HOURGLASS_SEED, TOUR_SEED } from '../src/sim/scenario';
import { TOUR, TourSim } from '../src/sim/tour';
import type { RadioMessage } from '../src/sim/types';
import { DT, STILL, dogHold, dogOf, dogSettle, dogTap, dogTo, playLead, playMoxie } from './dog';
import type { ShiftRun } from './shift';
import { rescue, respond } from './shift';
import type { TourRun } from './tour';
import { finishTour, guideDown, musterTour, planTour, rejoinGroup, respondToAlert, rideLine, startTour, tourOf } from './tour';

type Stick = Parameters<MissionSim['setDogInput']>[0];

const NOSE_DOWN: Stick = { ...STILL, focus: true };
const GOING: readonly LeadResponsePhase[] = ['preparing', 'approaching'];
const SETTLED: readonly LeadResponsePhase[] = ['staged', 'blocked'];

/** Everything a response did, a frame at a time, checked as it goes. */
interface Trace {
  phases: LeadResponsePhase[];
  /** The farthest the Lead moved in one frame: a walk, never a jump. */
  leadStep: number;
  tomasStep: number;
  radio: Map<number, RadioMessage>;
}

const newTrace = (): Trace => ({ phases: [], leadStep: 0, tomasStep: 0, radio: new Map() });

/** Ground the Lead may be on without a player: on the map, off rock and cliff, and in no closed or unverified sector. */
function leadGround(sim: MissionSim, p: Vec): string | null {
  if (p.x < PLAY_BOUNDS.minX || p.x > PLAY_BOUNDS.maxX || p.y < PLAY_BOUNDS.minY || p.y > PLAY_BOUNDS.maxY) return 'off the map';
  if (!walkable(p)) return 'on rock or in a building';
  if (inWall(p, OBSTACLE.rider)) return 'on a cliff band';
  const z = zoneAt(p);
  if (!z) return null;
  if (z.kind === 'boundary') return `beyond the boundary in ${z.name}`;
  if (sim.isRestricted(z.id)) return `in ${z.name}, which is closed to crew`;
  if (sim.state.zones[z.id].status !== 'open') return `in ${z.name}, which has not been reopened`;
  return null;
}

/**
 * One frame with Moxie's stick held, and the rules that hold on every frame of every response: the Lead walks, on
 * ground they are allowed, and touches none of the tools; the response block says what it is doing and why.
 */
function frame(sim: MissionSim, input: Stick, trace: Trace): void {
  const s = sim.state;
  const r = s.control.leadResponse;
  const lead = { ...s.player.pos };
  const tomas = { ...s.tomas.pos };
  const tomasWas = s.tomas.state;
  sim.setDogInput(input);
  sim.step(DT);

  const moved = dist(lead, s.player.pos);
  trace.leadStep = Math.max(trace.leadStep, moved);
  if (moved > 0.01) {
    expect(s.player.mode).toBe('foot');
    expect(leadGround(sim, s.player.pos), JSON.stringify(s.player.pos)).toBeNull();
    // The Lead moves only inside a response that says it is on its way.
    expect(GOING, r.phase).toContain(r.phase);
  }
  // Tomas rides and walks at his own speeds. Nobody is put anywhere.
  const tomasMoved = dist(tomas, s.tomas.pos);
  trace.tomasStep = Math.max(trace.tomasStep, tomasMoved);
  expect(tomasMoved).toBeLessThanOrEqual((tomasWas === 'on-scene' && s.tomas.state === 'on-scene' ? TUNING.tomasFootSpeed : TUNING.tomasSpeed) * DT + 0.5);

  // The tools stay the player's.
  expect(s.facts.pings).toBe(0);
  expect(s.search.strike).toBeNull();
  expect(s.patient).toBeNull();

  expect(s.control.owner).toBe('moxie');
  if (r.phase === 'idle') expect(r).toEqual(idleLeadResponse());
  else {
    expect(r.basis).not.toBeNull();
    expect(r.destination).not.toBeNull();
    expect(r.since).not.toBeNull();
    expect(Math.abs(r.distance! - dist(s.player.pos, r.destination!))).toBeLessThan(5);
    expect(r.block === null).toBe(r.phase !== 'blocked');
    if (r.basis === 'clue') {
      expect(r.confidence).toBeGreaterThanOrEqual(LEAD_RESPONSE.clue);
      expect(r.confidence).toBeLessThanOrEqual(1);
    } else expect(r.confidence).toBeNull();
    if (r.phase === 'staged') expect(r.distance!).toBeLessThanOrEqual(r.standoff + 1);
    if (!s.tour) expect(r.group).toBeNull();
  }
  if (trace.phases.at(-1) !== r.phase) trace.phases.push(r.phase);
  for (const m of s.radio) trace.radio.set(m.id, m);
}

/** Hold an input until the response says `done`, or the time runs out. Returns whether it did. */
function until(sim: MissionSim, input: Stick, trace: Trace, done: (r: LeadResponse) => boolean, maxSeconds: number, each?: () => void): boolean {
  const r = sim.state.control.leadResponse;
  for (let i = 0; i < Math.ceil(maxSeconds / DT) && !done(r); i++) {
    frame(sim, input, trace);
    each?.();
  }
  return done(r);
}

/** What the Lead said over the radio during a trace, and that no line was said twice. */
function leadLines(trace: Trace, since: number): string[] {
  const lines = [...trace.radio.values()].filter((m) => m.from === 'Lead' && m.at >= since).map((m) => m.text);
  expect(new Set(lines).size, lines.join(' | ')).toBe(lines.length);
  return lines;
}

/** A settled response stays settled, with the Lead standing where they are. */
function staysPut(sim: MissionSim, trace: Trace, seconds = 5): void {
  const s = sim.state;
  const r = s.control.leadResponse;
  const phase = r.phase;
  const at = { ...s.player.pos };
  const destination = { ...r.destination! };
  // A blocked way is looked at again every few seconds. Looking is not walking.
  for (let i = 0; i < Math.ceil(seconds / DT); i++) {
    frame(sim, STILL, trace);
    expect(dist(s.player.pos, at)).toBeLessThan(phase === 'staged' ? 2 : 0.01);
  }
  expect(r.phase).toBe(phase);
  expect(r.destination).toEqual(destination);
}

/** A patrol shift with the Lead standing at the edge of the debris and nobody yet found. */
function onTheDebris(seed: string): ShiftRun & { approach: 'rope-gate' | 'toe' } {
  const sim = new MissionSim(seed);
  expect(sim.decideSnowcat(false).ok).toBe(true);
  expect(sim.headOut().ok).toBe(true);
  const run: ShiftRun = { sim, pilot: new Autopilot(sim) };
  sim.reportTerrainSet();
  expect(run.pilot.runUntil(() => sim.state.phase === 'incident', 30)).toBe(true);
  const approach = respond(run, { stageCat: false, evac: 'snowcat' });
  return { ...run, approach };
}

/** The Kestrel tour planned so that nobody stops the group at the Cache Road turn, ridden until a guest is gone. */
function kestrelLostGuest(): TourRun {
  const sim = new TourSim(TOUR_SEED);
  const run: TourRun = { sim, pilot: new Autopilot(sim) };
  const t = tourOf(sim);
  planTour(run, {});
  expect(sim.toggleRegroup(t.route.find((p) => p.name === 'Cache Road turn')!.id).ok).toBe(true);
  musterTour(run);
  expect(sim.leadOut().ok).toBe(true);
  rideLine(run, {}, () => t.warnings.some((w) => w.kind === 'missed-turn'));
  rideLine(run);
  expect(sim.state.phase).toBe('incident');
  return run;
}

/** The guests on the hold, as the tour itself counts them, and that none of them has been moved or lost. */
function groupHeld(sim: TourSim, at: Map<number, Vec>, holdAt: Vec): void {
  const s = sim.state;
  const t = tourOf(sim);
  expect(t.order).toBe('hold');
  expect(dist(t.hold!.pos, holdAt)).toBeLessThan(1);
  for (const [id, pos] of at) {
    expect(t.guests[id].status).toBe('with-group');
    expect(dist(s.guests[id].pos, pos), t.guests[id].name).toBeLessThan(TOUR.reach);
  }
}

// ---------------------------------------------------------------------------
// The way there, on the real mountain
// ---------------------------------------------------------------------------

describe('the way the Lead is allowed to walk', () => {
  // Open snow on the lodge side of the map, where nothing but the rule under test is in the way.
  const from = { x: 1500, y: 4300 };
  const goal = { x: 1500, y: 3900 };
  const everywhere = (): boolean => true;

  it('walks straight where nothing is closed, and names what stops it where something is', () => {
    expect(planLeadRoute(from, goal, LEAD_RESPONSE.standoff, everywhere)).toEqual({ via: null, block: null });

    // A closed sector across the whole way: no turn gets round it.
    const band = (p: Vec): boolean => p.y > 4100 || p.y < 4050;
    expect(scoutLeg(from, goal, LEAD_RESPONSE.standoff, band)).toBe('closure');
    expect(planLeadRoute(from, goal, LEAD_RESPONSE.standoff, band)).toEqual({ via: null, block: 'closure' });

    // The edge of the map is not walked off, however near the point is to it.
    const off = { x: from.x, y: PLAY_BOUNDS.maxY + 200 };
    expect(leadGroundBlock(off, everywhere)).toBe('bounds');
    expect(planLeadRoute({ x: from.x, y: PLAY_BOUNDS.maxY - 60 }, off, LEAD_RESPONSE.standoff, everywhere).block).toBe('bounds');
  });

  it('goes round a closed patch by a turn it has walked ahead of time, never through it', () => {
    const centre = { x: 1500, y: 4100 };
    const patch = (p: Vec): boolean => dist(p, centre) > 70;
    expect(scoutLeg(from, goal, LEAD_RESPONSE.standoff, patch)).toBe('closure');
    const plan = planLeadRoute(from, goal, LEAD_RESPONSE.standoff, patch);
    expect(plan.block).toBeNull();
    expect(plan.via).not.toBeNull();
    const via = plan.via!;
    expect(patch(via)).toBe(true);
    expect(scoutLeg(from, via, 12, patch)).toBeNull();
    expect(scoutLeg(via, goal, LEAD_RESPONSE.standoff, patch)).toBeNull();
  });

  it('does not walk onto rock', () => {
    // The first rock on the map with open snow to the south of it.
    let rock: Vec | null = null;
    for (let y = PLAY_BOUNDS.minY + 40; y < PLAY_BOUNDS.maxY - 200 && !rock; y += 20) {
      for (let x = PLAY_BOUNDS.minX + 40; x < PLAY_BOUNDS.maxX - 40 && !rock; x += 20) {
        const p = { x, y };
        if (inRock(p) && inRock({ x, y: y + 20 }) && !leadGroundBlock({ x, y: y + 160 }, everywhere) && !leadGroundBlock({ x, y: y + 120 }, everywhere)) rock = p;
      }
    }
    expect(rock).not.toBeNull();
    expect(leadGroundBlock(rock!, everywhere)).toBe('obstacle');
    // Asked to stand on it, the answer is rock.
    expect(planLeadRoute({ x: rock!.x, y: rock!.y + 160 }, rock!, 4, everywhere).block).toBe('obstacle');
  });

  it('counts a sector as closed to the Lead until it has been reopened', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    const anchor = ZONES['north-bowl'].anchor;
    for (const status of ['closed', 'needs-recheck', 'rechecked'] as const) {
      sim.state.zones['north-bowl'].status = status;
      expect(leadGround(sim, anchor), status).not.toBeNull();
    }
    sim.state.zones['north-bowl'].status = 'open';
    expect(leadGround(sim, anchor)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Patrol
// ---------------------------------------------------------------------------

describe('a patrol search', () => {
  test(`a point Moxie holds on strong scent is answered from where she stood, and the rescue is still the Lead's (${DEFAULT_SEED})`, { timeout: 180000 }, () => {
    const run = onTheDebris(DEFAULT_SEED);
    const { sim, pilot } = run;
    const s = sim.state;
    const c = dogOf(sim);
    const r = s.control.leadResponse;
    const hidden = sim.debugReveal();
    const buried = hidden.buried!;
    /** Where the person is never reaches the shared state, whatever the Lead is doing. */
    const sealed = (): void => {
      const text = JSON.stringify(s);
      expect(text).not.toContain(String(buried.x));
      expect(text).not.toContain(String(buried.y));
      // Where her alert would go is not public either, until she gives it.
      if (!s.search.markers.some((m) => m.kind === 'alert')) expect(text).not.toContain(String(hidden.alertPoint!.x));
    };

    playMoxie(sim);
    const leadAt = { ...s.player.pos };
    const trace = newTrace();

    // Nose down across the debris. Strong scent she is running through is not a point: the Lead waits.
    let strongest = 0;
    expect(dogTo(sim, hidden.alertPoint!, {
      tolerance: 20, focusWithin: 170, maxSeconds: 120,
      each: () => {
        strongest = Math.max(strongest, c.clue);
        expect(r).toEqual(idleLeadResponse());
      },
    })).toBe(true);
    expect(strongest).toBeGreaterThanOrEqual(LEAD_RESPONSE.clue);
    expect(dist(s.player.pos, leadAt)).toBeLessThan(2);

    // She stops on it and keeps her nose down. Half a second of that is a point.
    expect(dogSettle(sim, { focus: true })).toBe(true);
    const began = s.clock.shift;
    expect(until(sim, NOSE_DOWN, trace, (x) => x.basis === 'clue', 2)).toBe(true);
    expect(s.clock.shift - began).toBeGreaterThanOrEqual(LEAD_RESPONSE.hold - DT);
    const point = { ...r.destination! };
    const since = r.since!;
    // It is her own position and her own reading. Nothing has been marked and nobody is located.
    expect(dist(point, s.moxie.pos)).toBeLessThan(1);
    expect(r.confidence).toBe(c.clue);
    expect(r.standoff).toBe(LEAD_RESPONSE.standoff);
    expect(dist(point, buried)).toBeGreaterThan(5);
    expect(dist(point, hidden.alertPoint!)).toBeGreaterThan(1);
    expect(s.search.markers.filter((m) => m.kind === 'alert')).toEqual([]);
    expect(s.people[0].status).toBe('unlocated');
    sealed();

    // She works the ground round it, nose up and nose down. The Lead's destination does not follow her about.
    const each = (): void => {
      expect(r.destination).toEqual(point);
      expect(r.since).toBe(since);
    };
    for (const [dx, dy] of [[30, 0], [0, -30], [-30, 20]] as const) {
      const spot = { x: point.x + dx, y: point.y + dy };
      for (let i = 0; i < 45 && dist(s.moxie.pos, spot) > 8; i++) {
        const gap = dist(s.moxie.pos, spot);
        frame(sim, { x: (spot.x - s.moxie.pos.x) / gap, y: (spot.y - s.moxie.pos.y) / gap, focus: true }, trace);
        each();
      }
      until(sim, NOSE_DOWN, trace, () => false, 1, each);
    }

    // Left to it, the Lead either comes up and stands off, or says why not. Either way it ends, and stays ended.
    expect(until(sim, STILL, trace, (x) => SETTLED.includes(x.phase), 150, each), trace.phases.join(' > ')).toBe(true);
    expect(trace.leadStep).toBeLessThan(5);
    expect(s.search.markers.filter((m) => m.kind === 'alert')).toEqual([]);
    expect(s.people[0].status).toBe('unlocated');
    if (r.phase === 'staged') expect(dist(s.player.pos, point)).toBeLessThanOrEqual(LEAD_RESPONSE.standoff + 1);
    else expect(['closure', 'bounds', 'obstacle', 'no-progress']).toContain(r.block);
    staysPut(sim, trace);
    // Said once each, not every frame.
    expect(leadLines(trace, since).length).toBeLessThanOrEqual(4);
    sealed();

    // Back on the scent and digging: her alert is the newer word, and a marked area is what the Lead answers now.
    expect(dogTo(sim, hidden.alertPoint!, { tolerance: 20, focusWithin: 170, maxSeconds: 60 })).toBe(true);
    expect(dogSettle(sim, { focus: true })).toBe(true);
    dogTap(sim, 'investigate', NOSE_DOWN);
    expect(until(sim, NOSE_DOWN, trace, () => s.moxie.state === 'alert', 4)).toBe(true);
    const alert = s.search.markers.find((m) => m.kind === 'alert')!;
    expect(until(sim, STILL, trace, (x) => x.basis === 'alert', 1)).toBe(true);
    expect(r.destination).toEqual(alert.center);
    expect(r.since!).toBeGreaterThan(since);
    expect(until(sim, STILL, trace, (x) => SETTLED.includes(x.phase), 150), trace.phases.join(' > ')).toBe(true);
    staysPut(sim, trace);
    expect(s.people[0]).toMatchObject({ status: 'located', locatedBy: 'moxie', excavated: false });
    sealed();

    // The handover leaves the Lead where they are and the response over. The probe, the shovel and the sled follow.
    const handed = { ...s.player.pos };
    playLead(sim);
    expect(s.control.leadResponse).toEqual(idleLeadResponse());
    expect(s.player.pos).toEqual(handed);
    expect(sim.checkPing()).toBeNull();
    expect(pilot.homeIn()).toBe(true);
    expect(s.facts.strikeInsideAlert).toBe(true);
    rescue(run, { stageCat: false, evac: 'snowcat' });
    expect(s.people[0].status).toBe('rescued');
    expect(s.phase).toBe('evacuation');
    expect(s.control.leadResponse).toEqual(idleLeadResponse());
  });

  test(`a surface trace counts for exactly what it reads, and a new point far enough off replaces the old one (${ALTERNATE_SEED})`, { timeout: 180000 }, () => {
    const { sim } = onTheDebris(ALTERNATE_SEED);
    const s = sim.state;
    const c = dogOf(sim);
    const r = s.control.leadResponse;
    const hidden = sim.debugReveal();
    expect(hidden.clues.length).toBeGreaterThan(0);
    playMoxie(sim);
    const leadAt = { ...s.player.pos };
    const trace = newTrace();

    // Every trace the slide left on the surface, nose down on each for longer than a point takes.
    const reads: { read: number; answered: boolean; confidence: number | null }[] = [];
    for (const clue of hidden.clues) {
      dogTo(sim, clue, { tolerance: 6, focusWithin: 100, maxSeconds: 60 });
      expect(dogSettle(sim, { focus: true })).toBe(true);
      const before = r.destination && { ...r.destination };
      let read = 0;
      until(sim, NOSE_DOWN, trace, () => false, 1.5, () => (read = Math.max(read, c.clue)));
      const fresh = !!r.destination && (!before || dist(before, r.destination) > 1);
      reads.push({ read, answered: fresh, confidence: fresh ? r.confidence : null });
    }
    // A trace is weaker than a burial at its best, and is never rounded up to one.
    for (const x of reads) expect(x.read).toBeLessThanOrEqual(8 / 12 + 1e-9);
    // The ones that read under the mark are not answered at all.
    const faint = reads.filter((x) => x.read < LEAD_RESPONSE.clue);
    expect(faint.length).toBeGreaterThan(0);
    for (const x of faint) expect(x.answered).toBe(false);
    // The one that reads over it is, at that strength and where she stood.
    const strong = reads.find((x) => x.read >= LEAD_RESPONSE.clue);
    expect(strong, JSON.stringify(reads)).toBeDefined();
    expect(strong!.answered).toBe(true);
    expect(strong!.confidence).toBe(strong!.read);
    expect(s.search.markers.filter((m) => m.kind === 'alert')).toEqual([]);
    expect(s.people[0].status).toBe('unlocated');
    if (trace.phases.every((p) => !GOING.includes(p))) expect(dist(s.player.pos, leadAt)).toBeLessThan(0.01);

    // On to the burial scent, well over a hundred metres off: a new point, stronger, and a new start.
    const first = { ...r.destination! };
    const firstSince = r.since!;
    expect(dist(first, hidden.alertPoint!)).toBeGreaterThan(LEAD_RESPONSE.reanchor + 20);
    expect(dogTo(sim, hidden.alertPoint!, { tolerance: 20, focusWithin: 170, maxSeconds: 60, each: () => expect(r.destination).toEqual(first) })).toBe(true);
    expect(dogSettle(sim, { focus: true })).toBe(true);
    expect(until(sim, NOSE_DOWN, trace, (x) => !!x.destination && dist(x.destination, first) > 1, 10)).toBe(true);
    expect(dist(r.destination!, s.moxie.pos)).toBeLessThan(1);
    expect(r.since!).toBeGreaterThan(firstSince);
    expect(r.confidence!).toBeGreaterThan(strong!.confidence!);
    const second = { ...r.destination! };

    // A step to one side and nose down again is the same point.
    const aside = { x: second.x + 25, y: second.y };
    for (let i = 0; i < 45 && dist(s.moxie.pos, aside) > 8; i++) frame(sim, { x: 1, y: 0, focus: true }, trace);
    until(sim, NOSE_DOWN, trace, () => false, 6, () => expect(r.destination).toEqual(second));

    expect(until(sim, STILL, trace, (x) => SETTLED.includes(x.phase), 150), trace.phases.join(' > ')).toBe(true);
    staysPut(sim, trace);
    expect(trace.leadStep).toBeLessThan(5);

    // Taking the Lead back ends it, and Moxie's point is forgotten with it.
    playLead(sim);
    expect(s.control.leadResponse).toEqual(idleLeadResponse());
    playMoxie(sim);
    dogHold(sim, STILL, 1);
    expect(s.control.leadResponse).toEqual(idleLeadResponse());
  });
});

// ---------------------------------------------------------------------------
// Guided tours
// ---------------------------------------------------------------------------

describe('a guided tour', () => {
  test(`out of the group's earshot the Lead asks for Tomas once, waits for him to walk in, and only then goes (${TOUR_SEED})`, { timeout: 240000 }, () => {
    const run = kestrelLostGuest();
    const { sim } = run;
    const s = sim.state;
    const t = tourOf(sim);
    const c = dogOf(sim);
    const r = s.control.leadResponse;
    const guest = t.guests[t.alert!.guestIds[0]];
    const hidden = sim.debugReveal().people[0];
    const sealed = (): void => {
      const text = JSON.stringify(s);
      expect(text).not.toContain(String(hidden.buried.x));
      expect(text).not.toContain(String(hidden.buried.y));
    };

    playMoxie(sim);
    const trace = newTrace();
    // First things first, with or without a player: the group is told to hold.
    until(sim, STILL, trace, () => false, 1);
    expect(t.order).toBe('hold');
    const holdAt = { ...t.hold!.pos };
    const total = t.headcount.withGroup;
    expect(r).toEqual(idleLeadResponse());

    // The test knows where to take her: past the guest, on the far side from the group, so that where she stops
    // is farther from the hold than a shout carries. All she has is how strong the scent is.
    const gap = dist(holdAt, hidden.buried);
    const beyond = { x: hidden.buried.x + ((hidden.buried.x - holdAt.x) / gap) * 30, y: hidden.buried.y + ((hidden.buried.y - holdAt.y) / gap) * 30 };
    expect(dogTo(sim, beyond, { tolerance: 8, focusWithin: 160, sprint: true, maxSeconds: 120, each: () => expect(r).toEqual(idleLeadResponse()) })).toBe(true);
    expect(dist(s.moxie.pos, holdAt)).toBeGreaterThan(TOUR.earshot);
    expect(dogSettle(sim, { focus: true })).toBe(true);
    expect(until(sim, NOSE_DOWN, trace, (x) => x.basis === 'clue', 2)).toBe(true);
    const point = { ...r.destination! };
    const since = r.since!;
    expect(dist(point, s.moxie.pos)).toBeLessThan(1);
    expect(r.confidence).toBe(c.clue);
    expect(dist(point, holdAt)).toBeGreaterThan(TOUR.earshot);
    expect(s.search.markers.filter((m) => m.kind === 'alert')).toEqual([]);
    expect(s.people[0].status).toBe('unlocated');
    sealed();

    // The headcount is the tour's own. Until it is closed the Lead does nothing else.
    const leadAt = { ...s.player.pos };
    const fixed = (): void => expect(r.destination).toEqual(point);
    expect(until(sim, NOSE_DOWN, trace, (x) => x.phase !== 'securing-group', 60, () => {
      fixed();
      expect(dist(s.player.pos, leadAt)).toBeLessThan(0.01);
    })).toBe(true);
    expect(r.group).toMatchObject({ gathered: total, of: total });
    expect(t.hold!.gathered).toBe(t.hold!.of);
    const stood = new Map<number, Vec>();
    for (const g of t.guests) if (g.status === 'with-group') stood.set(g.id, { ...s.guests[g.id].pos });
    expect(stood.size).toBe(total);
    expect(stood.has(guest.id)).toBe(false);

    // Nobody is with the guests but the Lead, so the Lead stays, having asked for somebody. Tomas is still riding in.
    expect(r.phase).toBe('awaiting-supervision');
    expect(r.group!.supervision).toBe('requested');
    expect(s.tomas.state).toBe('responding');
    const asked = s.clock.shift;
    let waited = 0;
    expect(until(sim, NOSE_DOWN, trace, (x) => x.phase !== 'awaiting-supervision', 120, () => {
      waited++;
      fixed();
      expect(dist(s.player.pos, leadAt)).toBeLessThan(r.phase === 'awaiting-supervision' ? 0.01 : 5);
      expect(r.group!.supervision).toBe(r.phase === 'awaiting-supervision' ? 'requested' : 'tomas');
      groupHeld(sim, stood, holdAt);
    })).toBe(true);
    // A real wait for a real person: seconds of it, and he arrived on his own feet, at the group.
    expect(waited * DT).toBeGreaterThan(3);
    expect(s.tomas.state).toBe('on-scene');
    expect(dist(s.tomas.pos, holdAt)).toBeLessThanOrEqual(TOUR.handoverRange);
    expect(trace.tomasStep).toBeLessThanOrEqual(TUNING.tomasSpeed * DT + 0.5);
    // Asked once, by name, and answered.
    const waiting = leadLines(trace, asked - 2);
    expect(waiting.filter((line) => /Tomas/.test(line))).toHaveLength(1);
    expect([...trace.radio.values()].filter((m) => m.from === 'Tomas' && m.at >= asked - 2).length).toBeGreaterThanOrEqual(2);
    expect(r.group).toMatchObject({ gathered: total, of: total, supervision: 'tomas' });

    // Now the Lead goes, on foot, and stands off the point. Tomas stays where he is; so do the guests.
    expect(until(sim, NOSE_DOWN, trace, (x) => SETTLED.includes(x.phase), 150, () => {
      fixed();
      expect(r.since).toBe(since);
      expect(r.group!.supervision).toBe('tomas');
      expect(dist(s.tomas.pos, holdAt)).toBeLessThanOrEqual(TOUR.handoverRange);
      groupHeld(sim, stood, holdAt);
    }), trace.phases.join(' > ')).toBe(true);
    expect(r.phase).toBe('staged');
    expect(trace.phases).toContain('approaching');
    expect(trace.leadStep).toBeLessThan(5);
    expect(dist(s.player.pos, point)).toBeLessThanOrEqual(LEAD_RESPONSE.standoff + 1);
    expect(dist(s.player.pos, holdAt)).toBeGreaterThan(TOUR.reach * 2);
    // Standing off a point is not finding anyone: that is still hers to say and the Lead's to check.
    expect(guest.status).toBe('separated');
    expect(s.people[0].status).toBe('unlocated');
    expect(leadLines(trace, asked - 2).filter((line) => /Tomas/.test(line))).toHaveLength(1);
    staysPut(sim, trace);
    groupHeld(sim, stood, holdAt);
    expect(t.headcount.withGroup).toBe(total);
    sealed();

    // The existing response from here, unchanged: she barks, the player takes the Lead and walks the guest back.
    expect(c.interaction).toMatch(/bark/i);
    dogTap(sim, 'bark');
    expect(s.moxie.state).toBe('alert');
    expect(s.people[0]).toMatchObject({ status: 'located', locatedBy: 'moxie' });
    dogHold(sim, STILL, 3);
    expect(s.phase).toBe('incident');
    expect(guest.status).not.toBe('with-group');
    playLead(sim);
    expect(s.control.leadResponse).toEqual(idleLeadResponse());
    respondToAlert(run);
    expect(s.phase).toBe('tour');
    expect(guest.status).toBe('with-group');
    expect(t.incidents).toHaveLength(1);
    expect(t.incidents[0].foundBy).toContain('moxie');
    rejoinGroup(run);
    guideDown(run);
    expect(finishTour(run)).toBe(true);
    expect(t.guests.every((g) => g.status === 'at-lodge')).toBe(true);
  });

  test(`a marked find out of earshot keeps the Lead with the guests, as it always has (${TOUR_SEED})`, { timeout: 180000 }, () => {
    const { sim } = kestrelLostGuest();
    const s = sim.state;
    const t = tourOf(sim);
    const r = s.control.leadResponse;
    const hidden = sim.debugReveal().people[0];
    playMoxie(sim);
    const trace = newTrace();
    until(sim, STILL, trace, () => false, 1);
    const holdAt = { ...t.hold!.pos };
    expect(dist(holdAt, hidden.buried)).toBeGreaterThan(TOUR.earshot);
    // Straight to the guest without stopping on the scent, and a bark.
    expect(dogTo(sim, hidden.buried, { tolerance: 22, focusWithin: 160, sprint: true, maxSeconds: 120 })).toBe(true);
    expect(dogSettle(sim)).toBe(true);
    expect(r).toEqual(idleLeadResponse());
    dogTap(sim, 'bark');
    expect(s.moxie.state).toBe('alert');
    until(sim, STILL, trace, () => false, 25);
    expect(r.basis).toBe('alert');
    expect(r.confidence).toBeNull();
    expect(r.phase).toBe('awaiting-supervision');
    expect(r.group!.supervision).toBe('requested');
    expect(trace.phases.some((p) => GOING.includes(p))).toBe(false);
    expect(dist(s.player.pos, holdAt)).toBeLessThan(TOUR.reach * 2);
    // Tomas has come to the Lead with the sled, as he does for a find. He has not been turned into a minder.
    expect(leadLines(trace, 0).filter((line) => /^Tomas,/.test(line))).toEqual([]);
  });

  test(`inside the group's earshot the Lead answers without leaving the guests, and the tour still finishes (${HOURGLASS_SEED})`, { timeout: 240000 }, () => {
    const run = startTour(HOURGLASS_SEED, { preset: 'rope-gate', mark: [] });
    const { sim } = run;
    const s = sim.state;
    const t = tourOf(sim);
    const c = dogOf(sim);
    const r = s.control.leadResponse;

    // The ordinary tour first: Moxie played, nose down or not, is nothing for the Lead to answer.
    playMoxie(sim);
    const guided = { ...s.player.pos };
    for (let i = 0; i < 30 * 6 && s.phase === 'tour'; i++) {
      const gap = dist(s.moxie.pos, s.player.pos) || 1;
      const push = gap > 80 ? 1 : 0;
      sim.setDogInput({ x: ((s.player.pos.x - s.moxie.pos.x) / gap) * push, y: ((s.player.pos.y - s.moxie.pos.y) / gap) * push, focus: push === 0 });
      sim.step(DT);
      expect(r).toEqual(idleLeadResponse());
    }
    expect(s.phase).toBe('tour');
    // The Lead has been guiding the group down its approved line the whole time.
    expect(dist(s.player.pos, guided)).toBeGreaterThan(50);
    expect(t.headcount.withGroup).toBe(t.headcount.total);
    playLead(sim);

    rideLine(run, {}, () => s.phase === 'incident');
    expect(s.phase).toBe('incident');
    const guest = t.guests[t.alert!.guestIds[0]];
    const hidden = sim.debugReveal().people[0];
    playMoxie(sim);
    const trace = newTrace();
    until(sim, STILL, trace, () => false, 1);
    expect(t.order).toBe('hold');
    const holdAt = { ...t.hold!.pos };
    const total = t.headcount.withGroup;

    // Nose down toward the scent, stopping well short of the guest: a point inside a shout of the hold.
    expect(dogTo(sim, hidden.buried, { tolerance: 55, focusWithin: 160, sprint: true, maxSeconds: 120 })).toBe(true);
    expect(dogSettle(sim, { focus: true })).toBe(true);
    expect(until(sim, NOSE_DOWN, trace, (x) => x.basis === 'clue', 2)).toBe(true);
    const point = { ...r.destination! };
    expect(dist(point, s.moxie.pos)).toBeLessThan(1);
    expect(dist(point, holdAt)).toBeLessThan(TOUR.earshot);
    expect(r.confidence).toBe(c.clue);
    expect(JSON.stringify(s)).not.toContain(String(hidden.buried.x));

    // The count closes first. Then the Lead answers as far as the ground allows, and never out of the group's hearing.
    const fixed = (): void => expect(r.destination).toEqual(point);
    expect(until(sim, NOSE_DOWN, trace, (x) => x.phase !== 'securing-group', 90, fixed)).toBe(true);
    expect(r.group).toMatchObject({ gathered: total, of: total });
    const stood = new Map<number, Vec>();
    for (const g of t.guests) if (g.status === 'with-group') stood.set(g.id, { ...s.guests[g.id].pos });
    expect(until(sim, NOSE_DOWN, trace, (x) => SETTLED.includes(x.phase), 150, () => {
      fixed();
      expect(['not-needed', 'in-earshot']).toContain(r.group!.supervision);
      expect(dist(s.player.pos, holdAt)).toBeLessThanOrEqual(TOUR.earshot);
      groupHeld(sim, stood, holdAt);
    }), trace.phases.join(' > ')).toBe(true);
    expect(trace.phases).not.toContain('awaiting-supervision');
    expect(trace.leadStep).toBeLessThan(5);
    // Nobody was sent for: the guests could hear the Lead throughout.
    expect(leadLines(trace, 0).filter((line) => /^Tomas,/.test(line))).toEqual([]);
    staysPut(sim, trace);
    groupHeld(sim, stood, holdAt);
    expect(t.headcount.withGroup).toBe(total);
    expect(guest.status).toBe('separated');
    expect(s.people[0].status).toBe('unlocated');

    // The player's rescue from here is the one the tour has always had.
    playLead(sim);
    expect(s.control.leadResponse).toEqual(idleLeadResponse());
    respondToAlert(run);
    expect(s.phase).toBe('tour');
    rejoinGroup(run);
    guideDown(run);
    expect(finishTour(run)).toBe(true);
    expect(t.guests.every((g) => g.status === 'at-lodge' || g.status === 'handed-off')).toBe(true);
  });
});

it('keeps the response idle under the player\'s own hands on every seed', () => {
  for (const seed of [DEFAULT_SEED, ALTERNATE_SEED]) expect(new MissionSim(seed).state.control.leadResponse).toEqual(idleLeadResponse());
  for (const seed of [TOUR_SEED, HOURGLASS_SEED]) expect(new TourSim(seed).state.control.leadResponse).toEqual(idleLeadResponse());
});
