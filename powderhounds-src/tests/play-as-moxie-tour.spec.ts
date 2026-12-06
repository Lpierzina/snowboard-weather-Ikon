// Play as Moxie on a guided tour: what the Lead does with the group while nobody is holding the Lead's controls,
// where the Lead stops and waits for a person to decide, and how a guest Moxie finds gets back to the group by the
// same route as before.
//
// The Lead is never scripted here while Moxie is the one being played. Everything the Lead does in that time is the
// simulation's own, and the tests hold it to the plan the player made at the map.

import { describe, expect, it, test } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import type { Vec } from '../src/sim/geometry';
import { closestPointOnPolyline, dist, pointInPolygon } from '../src/sim/geometry';
import { ZONES } from '../src/sim/resort';
import { HOURGLASS_SEED, TOUR_SEED } from '../src/sim/scenario';
import { TOUR, TourSim } from '../src/sim/tour';
import type { SimEvent } from '../src/sim/types';
import { DT, STILL, dogHold, dogOf, dogSettle, dogTap, dogTo, playLead, playMoxie } from './dog';
import type { TourPlan, TourRun } from './tour';
import { finishTour, guideDown, musterTour, planTour, rejoinGroup, respondToAlert, rideLine, startTour, tourOf, walkBackTo } from './tour';

const TOUR_SEEDS = [TOUR_SEED, HOURGLASS_SEED] as const;
const SWITCH_TO_LEAD = /switch to (the )?lead/i;
const GULLY = ZONES.hourglass.polygon;

const snap = (sim: TourSim): string => JSON.stringify(sim.state);
const statuses = (sim: TourSim): string[] => tourOf(sim).guests.map((g) => g.status);

/** The stick a player holds to keep Moxie trailing the Lead: toward them when they get ahead, still when close. */
function trail(sim: TourSim): void {
  const s = sim.state;
  const gap = dist(s.moxie.pos, s.player.pos);
  const push = gap > 80 ? 1 : 0;
  sim.setDogInput({ x: ((s.player.pos.x - s.moxie.pos.x) / (gap || 1)) * push, y: ((s.player.pos.y - s.moxie.pos.y) / (gap || 1)) * push, sprint: gap > 200 });
}

/** Play Moxie along behind the Lead until `done`, a frame at a time. `each` runs after every frame. */
function trailUntil(sim: TourSim, done: () => boolean, maxSeconds: number, each?: () => void): boolean {
  const frames = Math.ceil(maxSeconds / DT);
  for (let i = 0; i < frames; i++) {
    if (done()) return true;
    trail(sim);
    sim.step(DT);
    each?.();
  }
  return done();
}

/** The Kestrel tour planned so that nobody stops the group at the Cache Road turn, ridden until a guest misses it. */
function toTheTurn(): TourRun {
  const sim = new TourSim(TOUR_SEED);
  const run: TourRun = { sim, pilot: new Autopilot(sim) };
  const t = tourOf(sim);
  planTour(run, {});
  expect(sim.toggleRegroup(t.route.find((p) => p.name === 'Cache Road turn')!.id).ok).toBe(true);
  musterTour(run);
  expect(sim.leadOut().ok).toBe(true);
  rideLine(run, {}, () => t.warnings.some((w) => w.kind === 'missed-turn'));
  expect(t.warnings.some((w) => w.kind === 'missed-turn')).toBe(true);
  return run;
}

describe('the Lead guiding the group while Moxie is played', () => {
  it.each(TOUR_SEEDS)('barks a fully gathered group onto its next approved leg (%s)', (seed) => {
    const { sim, pilot } = startTour(seed);
    const s = sim.state;
    const t = tourOf(sim);
    expect(t.order).toBe('follow');
    expect(sim.hold().ok).toBe(true);
    const next = t.route.find((point) => !point.reached)!;
    const route = t.route.map(({ id, pos }) => ({ id, pos }));
    const follows = t.stats.follows;
    playMoxie(sim);
    expect(t.hold!.gathered).toBeLessThan(t.hold!.of);
    expect(sim.moxieContinueWaypoint()).toBeNull();
    dogTap(sim, 'bark');
    expect(pilot.runUntil(() => sim.moxieContinueWaypoint() !== null, 30), s.control.leadStatus).toBe(true);
    dogHold(sim, STILL, 0.5);
    expect(t.order).toBe('hold'); // The early bark did not queue a release.
    expect(sim.moxieContinueWaypoint()).toBe(next.name);
    expect(s.control.leadStatus).toMatch(/bark to continue/i);
    expect(sim.follow()).toEqual({ ok: false, reason: expect.stringMatching(SWITCH_TO_LEAD) });

    const start = { ...s.player.pos };
    const guestsAtHold = s.guests.map((g) => ({ ...g.pos }));
    dogTap(sim, 'bark');
    dogHold(sim, STILL, 1);
    expect(t.order).toBe('follow');
    expect(t.stats.follows).toBe(follows + 1);
    expect(s.control.owner).toBe('moxie');
    expect(dist(s.player.pos, start)).toBeGreaterThan(5);
    expect(dist(s.player.pos, next.pos)).toBeLessThan(dist(start, next.pos));
    expect(t.route.map(({ id, pos }) => ({ id, pos }))).toEqual(route);
    expect(t.headcount.withGroup).toBe(t.headcount.total);
    expect(sim.moxieContinueWaypoint()).toBeNull();
    expect(s.radio.some((msg) => msg.from === 'Lead' && msg.text.includes(`Continuing toward ${next.name}`))).toBe(true);
    expect(s.search.markers.filter((mark) => mark.kind === 'alert')).toEqual([]);
    dogHold(sim, STILL, 2);
    expect(s.guests.some((g, i) => dist(g.pos, guestsAtHold[i]) > 5)).toBe(true);
  });

  it.each(TOUR_SEEDS)('waits at muster for a person to say go (%s)', (seed) => {
    const sim = new TourSim(seed);
    const run: TourRun = { sim, pilot: new Autopilot(sim) };
    const s = sim.state;
    planTour(run, {});
    expect(sim.meetGroup().ok).toBe(true);
    expect(s.phase).toBe('muster');

    playMoxie(sim);
    const leadAt = { ...s.player.pos };
    dogHold(sim, STILL, 20);
    expect(s.phase).toBe('muster');
    expect(s.control.leadStatus).toMatch(SWITCH_TO_LEAD);
    expect(dist(s.player.pos, leadAt)).toBeLessThan(2);
    expect(sim.confirmBeacons()).toEqual({ ok: false, reason: expect.stringMatching(SWITCH_TO_LEAD) });
    expect(sim.leadOut()).toEqual({ ok: false, reason: expect.stringMatching(SWITCH_TO_LEAD) });
    expect(s.phase).toBe('muster');

    playLead(sim);
    expect(sim.confirmBeacons().ok).toBe(true);
    expect(sim.leadOut().ok).toBe(true);
    expect(s.phase).toBe('tour');
  });

  it('takes the Kestrel group down the approved line, regroup by regroup, to the lodge', { timeout: 120000 }, () => {
    const { sim } = startTour(TOUR_SEED);
    const s = sim.state;
    const t = tourOf(sim);
    const line = t.route.map((p) => p.pos);
    const regroups = t.route.filter((p) => p.regroup && !p.fixed).map((p) => p.name);
    expect(regroups.length).toBeGreaterThan(3);
    const dog = s.moxie;
    const lead = s.player;

    playMoxie(sim);
    let widest = 0;
    let fastest = 0;
    let dogStep = 0;
    let dogWas = { ...s.moxie.pos };
    let frame = 0;
    const reached: string[] = [];
    const home = trailUntil(sim, () => s.phase === 'debrief', 500, () => {
      if (s.phase !== 'tour') return;
      widest = Math.max(widest, closestPointOnPolyline(s.player.pos, line).distance);
      fastest = Math.max(fastest, s.player.ride?.speed ?? 0);
      dogStep = Math.max(dogStep, dist(s.moxie.pos, dogWas));
      dogWas = { ...s.moxie.pos };
      expect(t.offRoute).toBe(false);
      for (const p of t.route) if (p.reached && !reached.includes(p.name)) reached.push(p.name);
      // Asked every so often, the Lead's own commands are still not Moxie's to give.
      if (frame++ % 300 === 0) {
        expect(sim.follow()).toEqual({ ok: false, reason: expect.stringMatching(SWITCH_TO_LEAD) });
        expect(sim.hold()).toEqual({ ok: false, reason: expect.stringMatching(SWITCH_TO_LEAD) });
        expect(sim.currentInteraction()).toBeNull();
      }
    });
    expect(home, s.control.leadStatus).toBe(true);

    // On the line the player drew, at a guide's pace, with nobody led anywhere they were not cleared to go.
    expect(widest).toBeLessThan(TOUR.corridor * 0.5);
    expect(fastest).toBeGreaterThan(30);
    expect(fastest).toBeLessThan(130);
    expect(dogStep).toBeLessThanOrEqual(208 * 1.14 * DT + 0.5);
    expect(t.stats.closedSeconds).toBe(0);
    // Every marker in the order it was planned, and every regroup taken: none skipped, none invented.
    expect(reached).toEqual(t.route.map((p) => p.name));
    expect(t.stats.regroupsGathered).toEqual(regroups);
    expect(t.stats.regroupsSkipped).toEqual([]);
    expect(t.incidents).toEqual([]);
    expect(statuses(sim).every((status) => status === 'at-lodge')).toBe(true);
    expect(t.headcount.atLodge).toBe(s.guests.length);

    // The same two bodies all the way down, and at the lodge the controls are the Lead's again.
    expect(s.moxie).toBe(dog);
    expect(s.player).toBe(lead);
    expect(s.control.owner).toBe('lead');
    expect(sim.switchCharacter().ok).toBe(false);
    expect(s.debrief?.tour).toBeDefined();
  });

  it.each(['rope-gate', 'upper-entry'])('stops the Hourglass group at the access gate and leaves the decision to a person (%s)', { timeout: 120000 }, (preset) => {
    const plan: TourPlan = { preset };
    const run = startTour(HOURGLASS_SEED, plan);
    const { sim } = run;
    const s = sim.state;
    const t = tourOf(sim);
    const line = t.route.map((p) => p.pos);
    const inGully = (p: Vec): boolean => pointInPolygon(p, GULLY);
    const nobodyIn = (): void => {
      expect(inGully(s.player.pos)).toBe(false);
      expect(inGully(s.moxie.pos)).toBe(false);
      expect(s.guests.filter((g) => inGully(g.pos))).toEqual([]);
      expect(t.committed).toBe(false);
    };

    playMoxie(sim);
    let widest = 0;
    const atGate = trailUntil(sim, () => /gate/i.test(s.control.leadStatus) && SWITCH_TO_LEAD.test(s.control.leadStatus), 240, () => {
      widest = Math.max(widest, closestPointOnPolyline(s.player.pos, line).distance);
      nobodyIn();
    });
    expect(atGate, s.control.leadStatus).toBe(true);
    expect(s.phase).toBe('tour');
    expect(widest).toBeLessThan(TOUR.corridor * 0.5);
    expect(t.order).toBe('hold');
    expect(t.stats.regroupsSkipped).toEqual([]);
    expect(t.incidents).toEqual([]);
    // The next marker on the line is inside the rope: that is the decision the Lead has stopped short of.
    const next = t.route.find((p) => !p.reached)!;
    expect(inGully(next.pos)).toBe(true);

    // However long the player takes, and wherever Moxie is sent, the Lead and the group stay outside.
    const leadAt = { ...s.player.pos };
    const guestsAt = s.guests.map((g) => ({ ...g.pos }));
    let inside = 0;
    const reachedIt = dogTo(sim, next.pos, { tolerance: 15, maxSeconds: 25, sprint: true, each: () => { if (inGully(s.moxie.pos)) inside++; } });
    expect(reachedIt).toBe(false);
    expect(inside).toBe(0);
    dogHold(sim, STILL, 10, nobodyIn);
    const follows = t.stats.follows;
    expect(sim.moxieContinueWaypoint()).toBeNull();
    dogTap(sim, 'bark');
    dogHold(sim, STILL, 1, nobodyIn);
    expect(t.order).toBe('hold');
    expect(t.stats.follows).toBe(follows);
    expect(dist(s.player.pos, leadAt)).toBeLessThan(15);
    // The group closes up on the Lead and stands: nobody goes on down.
    s.guests.forEach((g, i) => expect(dist(g.pos, s.player.pos)).toBeLessThanOrEqual(Math.max(dist(guestsAt[i], leadAt), 120)));
    expect(s.control.leadStatus).toMatch(SWITCH_TO_LEAD);
    expect(next.reached).toBe(false);
    expect(t.stats.entry).toBeNull();

    // The player takes the Lead back, goes in, and the tour finishes the way it always has.
    playLead(sim);
    guideDown(run, plan);
    expect(finishTour(run)).toBe(true);
    expect(t.stats.entry).toMatchObject({ open: true });
    expect(t.stats.regroupsSkipped).toEqual([]);
    expect(statuses(sim).every((status) => status === 'at-lodge')).toBe(true);
    expect(s.control.owner).toBe('lead');
  });

  test('keeps the Lead’s speed through the switch and puts Moxie back on sweep after it', { timeout: 60000 }, () => {
    const run = startTour(TOUR_SEED);
    const { sim, pilot } = run;
    const s = sim.state;
    const t = tourOf(sim);
    const line = t.route.map((p) => p.pos);
    rideLine(run, {}, () => (s.player.ride?.speed ?? 0) > 60);
    const riding = s.player.ride!.speed;
    expect(riding).toBeGreaterThan(60);
    const leadAt = { ...s.player.pos };

    playMoxie(sim);
    expect(s.player.pos).toEqual(leadAt);
    expect(s.player.ride!.speed).toBe(riding);
    let was = { ...s.player.pos };
    const speeds: number[] = [];
    dogHold(sim, STILL, 2, () => {
      speeds.push(s.player.ride?.speed ?? 0);
      // The Lead rides on from where they were at the speed they had.
      expect(dist(s.player.pos, was)).toBeLessThan(riding * 2 * DT);
      was = { ...s.player.pos };
    });
    expect(Math.abs(speeds[0] - riding)).toBeLessThan(8);
    for (let i = 1; i < speeds.length; i++) expect(Math.abs(speeds[i] - speeds[i - 1])).toBeLessThan(8);
    expect(closestPointOnPolyline(s.player.pos, line).distance).toBeLessThan(TOUR.corridor * 0.5);

    // Moxie is run off to the side and handed back mid-stride.
    dogHold(sim, { x: 1, y: 0, sprint: true }, 1.2);
    const before = s.player.ride?.speed ?? 0;
    playLead(sim);
    expect(s.player.ride?.speed ?? 0).toBe(before);
    expect(s.moxie.state).toBe('heel');
    sim.step(DT);
    expect(Math.abs((s.player.ride?.speed ?? 0) - before)).toBeLessThan(8);
    // She goes back to her place behind the last guest without being told.
    expect(pilot.runUntil(() => /behind the last guest/i.test(s.moxie.cue), 10)).toBe(true);
    expect(s.moxie.state).toBe('heel');
    expect(t.order).not.toBe('hold');
    guideDown(run);
    expect(finishTour(run)).toBe(true);
    expect(statuses(sim).every((status) => status === 'at-lodge')).toBe(true);
    expect(t.incidents).toEqual([]);
  });
});

describe('a guest off the line, with Moxie played', () => {
  test('barking beside a guest who is drifting off stops the Lead and the group before anyone is lost', { timeout: 60000 }, () => {
    const run = toTheTurn();
    const { sim } = run;
    const s = sim.state;
    const t = tourOf(sim);
    const guest = t.guests[t.warnings.find((w) => w.kind === 'missed-turn')!.guestId];
    expect(guest.status).toBe('with-group');

    playMoxie(sim);
    sim.drainEvents();
    // She can see the guest: run to them. Nothing hidden is read here.
    let beside = false;
    for (let i = 0; i < 30 * 20 && !beside && s.phase === 'tour'; i++) {
      const g = s.guests[guest.id].pos;
      const gap = dist(s.moxie.pos, g) || 1;
      sim.setDogInput({ x: (g.x - s.moxie.pos.x) / gap, y: (g.y - s.moxie.pos.y) / gap, sprint: true });
      sim.step(DT);
      beside = /bark/i.test(dogOf(sim).interaction) && dogOf(sim).interaction.includes(guest.name);
    }
    expect(beside, dogOf(sim).interaction).toBe(true);
    expect(s.phase).toBe('tour');
    expect(guest.status).toBe('with-group');
    const holds = t.stats.holds;

    dogTap(sim, 'bark');
    const events: SimEvent[] = sim.drainEvents();
    expect(events.some((e) => e.kind === 'moxie' && e.cue === 'bark')).toBe(true);
    expect(events.some((e) => e.kind === 'moxie-motion' && e.cue === 'guest')).toBe(true);
    expect(s.radio.some((m) => m.from === 'Moxie' && m.text.includes(guest.name))).toBe(true);
    dogHold(sim, STILL, 0.5);
    // The Lead answers her by holding the group: the one call that brings a wanderer back.
    expect(t.order).toBe('hold');
    expect(t.stats.holds).toBe(holds + 1);
    expect(t.warnings.filter((w) => w.guestId === guest.id)).toEqual([]);
    expect(s.radio.some((m) => m.from === 'Lead' && m.text.includes(guest.name))).toBe(true);

    dogHold(sim, STILL, 15);
    expect(s.phase).toBe('tour');
    expect(guest.status).toBe('with-group');
    expect(t.incidents).toEqual([]);
    expect(t.order).toBe('hold');
    // Holding is as far as the Lead goes until the player calls them on.
    expect(s.control.leadStatus).toMatch(sim.moxieContinueWaypoint() ? /bark to continue/i : SWITCH_TO_LEAD);
    // A bark is not a search alert: nothing is marked and nobody is being looked for.
    expect(s.search.markers.filter((m) => m.kind === 'alert')).toEqual([]);
    expect(s.people).toEqual([]);

    playLead(sim);
    rejoinGroup(run);
    guideDown(run);
    expect(finishTour(run)).toBe(true);
    expect(statuses(sim).every((status) => status === 'at-lodge')).toBe(true);
    expect(t.incidents).toEqual([]);
  });

  test('Moxie works the scent to a separated guest and barks; the Lead holds the group and a person brings them back', { timeout: 120000 }, () => {
    const run = toTheTurn();
    const { sim } = run;
    const s = sim.state;
    const t = tourOf(sim);
    const c = dogOf(sim);
    const guest = t.guests[t.warnings.find((w) => w.kind === 'missed-turn')!.guestId];
    rideLine(run);
    expect(s.phase).toBe('incident');
    expect(guest.status).toBe('separated');
    expect(t.alert!.guestIds).toEqual([guest.id]);
    expect(s.guests[guest.id].state).toBe('away');
    const hidden = sim.debugReveal().people[0];
    /** Where the guest really is stays out of the shared state until they are found. */
    const sealed = (): void => {
      const text = snap(sim);
      expect(text).not.toContain(String(hidden.buried.x));
      expect(text).not.toContain(String(hidden.buried.y));
    };
    sealed();
    expect(s.people).toHaveLength(1);
    expect(s.people[0].status).toBe('unlocated');

    playMoxie(sim);
    sim.drainEvents();
    // With nobody on the Lead's controls, the Lead does the one thing a guide always does first: holds the group.
    dogHold(sim, STILL, 1);
    expect(t.order).toBe('hold');
    expect(s.control.leadStatus).toMatch(/group|holding|gathering/i);
    expect(s.radio.some((m) => m.from === 'Lead' && /hold/i.test(m.text))).toBe(true);

    // Nose down across the hill. The test knows where to take her; all she is given is how strong the scent is.
    let scent = 0;
    let frame = 0;
    const sniffed: number[] = [];
    expect(dogTo(sim, hidden.buried, {
      tolerance: 22, focusWithin: 160, sprint: true, maxSeconds: 120,
      each: () => {
        scent = Math.max(scent, c.clue);
        if (c.gait === 'sniff') sniffed.push(c.clue);
        if (frame++ % 15 === 0) sealed();
      },
    })).toBe(true);
    expect(sniffed.length).toBeGreaterThan(10);
    expect(scent).toBeGreaterThan(0.5);
    // Stronger where she ends up than where she first put her nose down.
    expect(sniffed.at(-1)!).toBeGreaterThan(sniffed[0]);
    expect(c.interaction).toMatch(/bark/i);
    expect(s.search.markers.filter((m) => m.kind === 'alert')).toEqual([]);
    expect(s.people[0].status).toBe('unlocated');
    expect(guest.status).toBe('separated');
    expect(sim.moxieContinueWaypoint()).toBeNull();

    // Someone standing on the snow is barked at, not dug for.
    expect(dogSettle(sim)).toBe(true);
    dogTap(sim, 'investigate');
    dogHold(sim, STILL, 0.5);
    expect(c.digProgress).toBe(0);
    expect(s.search.markers.filter((m) => m.kind === 'alert')).toEqual([]);
    expect(sim.characterSwitchBlock()).toBeNull();

    sim.drainEvents();
    dogTap(sim, 'bark');
    const events = sim.drainEvents();
    expect(events.some((e) => e.kind === 'moxie' && e.cue === 'alert')).toBe(true);
    expect(events.some((e) => e.kind === 'moxie-motion' && e.cue === 'guest')).toBe(true);
    expect(s.moxie.state).toBe('alert');
    expect(s.moxie.cue).toMatch(/bark/i);
    expect(c.interaction).toMatch(/lead/i);
    const alerts = s.search.markers.filter((m) => m.kind === 'alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0].personId).toBe(s.people[0].id);
    expect(alerts[0].center).toEqual(hidden.buried);
    expect(s.people[0]).toMatchObject({ status: 'located', locatedBy: 'moxie' });
    // Found, and still not back: that part is not hers to do, or the Lead's without a player.
    expect(s.phase).toBe('incident');

    const groupAt = { ...t.hold!.pos };
    dogHold(sim, STILL, 20);
    expect(s.moxie.state).toBe('alert');
    expect(s.phase).toBe('incident');
    expect(['separated', 'located']).toContain(guest.status);
    expect(t.order).toBe('hold');
    expect(s.control.leadStatus).toMatch(SWITCH_TO_LEAD);
    // The Lead has not left the group to go and fetch them, or taken the group anywhere.
    expect(dist(s.player.pos, groupAt)).toBeLessThan(TOUR.reach * 2);
    expect(dist(t.hold!.pos, groupAt)).toBeLessThan(1);
    for (const g of t.guests) if (g.id !== guest.id) expect(dist(s.guests[g.id].pos, groupAt)).toBeLessThan(TOUR.earshot);
    expect(s.facts.pings).toBe(0);
    expect(s.patient).toBeNull();

    // The existing response, unchanged, from the Lead's own controls.
    playLead(sim);
    respondToAlert(run);
    expect(s.phase).toBe('tour');
    expect(guest.status).toBe('with-group');
    expect(t.incidents).toHaveLength(1);
    expect(t.incidents[0]).toMatchObject({ kind: 'lost' });
    expect(t.incidents[0].foundBy).toContain('moxie');
    expect(t.order).toBe('hold');
    expect(walkBackTo(run, t.hold!.pos, 30)).toBe(true);
    playMoxie(sim);
    const regrouped = trailUntil(sim, () => sim.moxieContinueWaypoint() !== null, 30);
    expect(regrouped, JSON.stringify({
      status: s.control.leadStatus, follow: sim.checkFollow(), hold: t.hold,
      lead: dist(s.player.pos, t.hold!.pos), escort: dist(s.guests[guest.id].pos, t.hold!.pos),
    })).toBe(true);
    dogTap(sim, 'bark');
    dogHold(sim, STILL, 0.6);
    expect(t.order).toBe('follow');
    expect(s.control.owner).toBe('moxie');
    playLead(sim);
    expect(rideLine(run)).toBe(true);
    expect(finishTour(run)).toBe(true);
    expect(statuses(sim).every((status) => status === 'at-lodge')).toBe(true);
    expect(s.control.owner).toBe('lead');
  });

  test('a handover in the middle of her own search for a lost guest costs her nothing', { timeout: 120000 }, () => {
    const run = toTheTurn();
    const { sim, pilot } = run;
    const s = sim.state;
    const t = tourOf(sim);
    const guest = t.guests[t.warnings.find((w) => w.kind === 'missed-turn')!.guestId];
    rideLine(run);
    expect(s.phase).toBe('incident');
    pilot.run(1);
    const working = s.moxie.state;
    expect(working).not.toBe('heel');

    playMoxie(sim);
    expect(s.moxie.state).toBe(working);
    dogHold(sim, STILL, 1.5);
    expect(s.search.markers.filter((m) => m.kind === 'alert')).toEqual([]);
    playLead(sim);

    // Left to herself again she finishes the search she had started, and the rest is the existing response.
    respondToAlert(run);
    expect(s.phase).toBe('tour');
    expect(guest.status).toBe('with-group');
    expect(t.incidents[0].foundBy).toContain('moxie');
    rejoinGroup(run);
    expect(rideLine(run)).toBe(true);
    expect(finishTour(run)).toBe(true);
    expect(statuses(sim).every((status) => status === 'at-lodge')).toBe(true);
  });
});
