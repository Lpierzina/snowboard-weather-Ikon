import { describe, expect, it } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import { LEAD_RESPONSE, type LeadResponse } from '../src/sim/control';
import { dist, type Vec } from '../src/sim/geometry';
import { leadGroundBlock, planLeadRoute, PointTracker, type LeadTarget } from '../src/sim/lead-response';
import { MissionSim } from '../src/sim/mission';
import { PLAY_BOUNDS, ZONES, zoneAt } from '../src/sim/resort';
import { ALTERNATE_SEED, DEFAULT_SEED, TOUR_SEED } from '../src/sim/scenario';
import { TOUR, TourSim } from '../src/sim/tour';
import { dogHold, dogSettle, dogTo, playMoxie, STILL } from './dog';
import { respond } from './shift';
import { musterTour, planTour, rideLine, tourOf } from './tour';

class LeadRules extends MissionSim {
  target: LeadTarget | null = null;
  open = (p: Vec) => this.responseGroundOpen(p);

  protected override moxieTarget() {
    return this.target;
  }

  tickLead() {
    const before = this.state.player.pos;
    this.state.clock.shift += 1 / 30;
    this.driveInactiveLead(1 / 30);
    this.movePlayer(1 / 30);
    this.keepLeadOnOpenGround(before);
  }
}

class TourRules extends TourSim {
  reportedPoint: LeadTarget | null = null;
  closedPatch: Vec | null = null;
  canStage = (p: Vec) => this.responseGroundOpen(p);

  protected override moxieTarget() {
    return this.reportedPoint;
  }

  protected override responseGroundOpen(p: Vec, group: LeadResponse['group'] = null): boolean {
    return (!this.closedPatch || dist(p, this.closedPatch) > 5) && super.responseGroundOpen(p, group);
  }
}

describe('Lead response safeguards', () => {
  it('anchors only a held strong reading, and requires distance and time to retarget', () => {
    const tracker = new PointTracker();
    const origin = { x: 1500, y: 4300 };
    const other = { x: 1750, y: 4300 };
    tracker.note(origin, .95, false, 1, 1);
    tracker.note(origin, .51, true, 2, 1);
    tracker.note(origin, .75, true, 2.1, .1);
    expect(tracker.current).toBeNull();
    tracker.note(origin, .75, true, 2.6, .5);
    expect(tracker.current?.at).toEqual(origin);
    tracker.note(other, .95, true, 3.6, 1);
    tracker.note({ x: origin.x + 5, y: origin.y }, .87, true, 7, .5);
    expect(tracker.current?.at).toEqual(origin);
    tracker.note(other, .82, true, 8, .5);
    expect(tracker.current?.at).toEqual(other);
  });

  it('checks incident access separately from the dog and refuses unopened rechecks', () => {
    const sim = new LeadRules(DEFAULT_SEED);
    sim.state.phase = 'incident';
    const hourglass = ZONES.hourglass.anchor;
    const northBowl = ZONES['north-bowl'].anchor;
    expect(sim.isRestricted('hourglass')).toBe(false); // The player can still make this decision.
    expect(sim.open(hourglass)).toBe(false);
    sim.state.zones['north-bowl'].status = 'rechecked';
    expect(sim.open(northBowl)).toBe(false);
    sim.state.zones['north-bowl'].status = 'open';
    expect(sim.open(northBowl)).toBe(true);
    expect(leadGroundBlock({ x: PLAY_BOUNDS.minX - 1, y: 4300 }, sim.open)).toBe('bounds');
  });

  it('reports movement only after a real step and yields in place on handoff', () => {
    const sim = new LeadRules(DEFAULT_SEED);
    const s = sim.state;
    s.phase = 'incident';
    s.control.owner = 'moxie';
    const pairs = [4260, 4340, 4470].flatMap((y) => [1200, 1460, 1740, 1950].map((x) =>
      [{ x, y }, { x: x + 150, y }] as const));
    const pair = pairs.find(([from, to]) => !leadGroundBlock(from, sim.open) &&
      !planLeadRoute(from, to, LEAD_RESPONSE.standoff, sim.open).block);
    expect(pair).toBeDefined();
    const [from, to] = pair!;
    s.player.pos = from;
    s.player.mode = 'foot';
    sim.target = { basis: 'clue', at: to, range: LEAD_RESPONSE.standoff, confidence: .75 };
    sim.tickLead();
    expect(s.control.leadResponse.phase).toBe('preparing');
    expect(s.radio.some((r) => r.text.startsWith('Copy, Moxie.'))).toBe(true);
    expect(s.radio.some((r) => r.text.includes('Moving up to stage'))).toBe(false);
    expect(dist(from, s.player.pos)).toBeGreaterThan(0);
    sim.tickLead();
    expect(s.control.leadResponse.phase).toBe('approaching');
    expect(s.radio.some((r) => r.text.includes('Moving up to stage'))).toBe(true);
    const handoff = { ...s.player.pos };
    expect(sim.switchCharacter().ok).toBe(true);
    sim.tickLead();
    expect(s.player.pos).toEqual(handoff);
    expect(s.control.leadResponse.phase).toBe('idle');
  });

  it.each([DEFAULT_SEED, ALTERNATE_SEED])('uses the played dog’s reported scent before a find in %s', (seed) => {
    const sim = new MissionSim(seed);
    const pilot = new Autopilot(sim);
    const s = sim.state;
    expect(sim.decideSnowcat(false).ok).toBe(true);
    expect(sim.headOut().ok).toBe(true);
    sim.reportTerrainSet();
    expect(pilot.runUntil(() => s.phase === 'incident', 30)).toBe(true);
    respond({ sim, pilot }, { stageCat: false, evac: 'snowcat' });
    const { alertPoint, buried } = sim.debugReveal(); // Test route only, never provided to Lead.
    const lead = { ...s.player.pos };
    playMoxie(sim);
    expect(dogTo(sim, alertPoint!, { tolerance: 20, focusWithin: 170, maxSeconds: 120 })).toBe(true);
    expect(dogSettle(sim, { focus: true })).toBe(true);
    dogHold(sim, { ...STILL, focus: true }, 1.2);
    const { leadResponse: response } = s.control;
    expect(response.basis).toBe('clue');
    expect(response.destination).not.toEqual(buried);
    expect(dist(response.destination!, s.moxie.pos)).toBeLessThan(3);
    expect(s.people.every((p) => p.status === 'unlocated')).toBe(true);
    expect(s.search.strike).toBeNull();
    expect(s.patient).toBeNull();
    if (zoneAt(lead)?.kind === 'boundary') {
      expect(s.player.pos).toEqual(lead);
      expect(response.block).toBe('closure');
    } else {
      expect(zoneAt(s.player.pos)?.kind).not.toBe('boundary');
    }
    const reported = response.destination;
    dogHold(sim, STILL, 1);
    expect(s.control.leadResponse.destination).toEqual(reported);
  });

  it('keeps the Kestrel group covered until an available Tomas physically reaches the hold', () => {
    const sim = new TourRules(TOUR_SEED);
    const pilot = new Autopilot(sim);
    const run = { sim, pilot };
    const s = sim.state;
    const t = tourOf(sim);
    planTour(run, {});
    expect(sim.toggleRegroup(t.route.find((p) => p.name === 'Cache Road turn')!.id).ok).toBe(true);
    musterTour(run);
    expect(sim.leadOut().ok).toBe(true);
    rideLine(run, {}, () => t.warnings.some((w) => w.kind === 'missed-turn'));
    rideLine(run);
    expect(s.phase).toBe('incident');
    playMoxie(sim);
    expect(pilot.runUntil(() => !!t.hold && t.hold.gathered === t.hold.of, 40)).toBe(true);
    const hold = t.hold!.pos;
    const lead = { ...s.player.pos };
    const points = (r: number) => Array.from({ length: 16 }, (_, i) => ({
      x: hold.x + Math.cos(i * Math.PI / 8) * r,
      y: hold.y + Math.sin(i * Math.PI / 8) * r,
    }));
    // Test a report on a walkable leg, without using the missing person's truth.
    const point = points(TOUR.earshot + 90).find((p) => sim.canStage(p) &&
      !planLeadRoute(lead, p, LEAD_RESPONSE.standoff, sim.canStage).block);
    expect(point).toBeDefined();
    sim.reportedPoint = { basis: 'clue', at: point!, confidence: .75, range: LEAD_RESPONSE.standoff };
    s.tomas.state = 'transport';
    const edge = s.guests.find((g) => t.guests[g.id].status === 'with-group' && dist(g.pos, hold) > 15)!;
    sim.closedPatch = { ...edge.pos };
    expect(sim.canStage(hold)).toBe(true);
    dogHold(sim, STILL, 0.4);
    expect(s.control.leadResponse).toMatchObject({ phase: 'blocked', block: 'closure' });
    expect(s.player.pos).toEqual(lead);

    sim.closedPatch = null;
    dogHold(sim, STILL, 1);
    expect(s.player.pos).toEqual(lead);
    expect(s.control.leadResponse).toMatchObject({
      phase: 'awaiting-supervision',
      group: { gathered: 6, of: 6, supervision: 'requested' },
    });

    // Set up a real approach by an available on-foot Tomas. His watch must not
    // become active on the request or on his initial step.
    const staffStart = points(TOUR.watchReach + 50).find((p) => !leadGroundBlock(p, sim.canStage) &&
      !planLeadRoute(p, hold, TOUR.watchReach, sim.canStage).block);
    expect(staffStart).toBeDefined();
    s.tomas.pos = staffStart!;
    s.tomas.state = 'on-scene';
    dogHold(sim, STILL, .15);
    expect(dist(s.tomas.pos, hold)).toBeGreaterThan(TOUR.watchReach);
    expect(dist(s.tomas.pos, staffStart!)).toBeGreaterThan(0);
    expect(s.player.pos).toEqual(lead);
    expect(pilot.runUntil(() => s.control.leadResponse.group?.supervision === 'tomas' && dist(s.player.pos, lead) > 10, 20)).toBe(true);
    expect(dist(s.tomas.pos, hold)).toBeLessThanOrEqual(TOUR.watchReach);
    expect(t.headcount.withGroup).toBe(6);
    expect(s.control.owner).toBe('moxie');
    expect(s.patient).toBeNull();
  });
});
