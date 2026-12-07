import { describe, expect, it } from 'vitest';
import { LEAD_RESPONSE } from '../src/sim/control';
import { dist, type Vec } from '../src/sim/geometry';
import { leadGroundBlock, planLeadRoute, PointTracker, type LeadTarget } from '../src/sim/lead-response';
import { MissionSim } from '../src/sim/mission';
import { PLAY_BOUNDS, ZONES } from '../src/sim/resort';
import { DEFAULT_SEED } from '../src/sim/scenario';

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
});
