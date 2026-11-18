import { describe, expect, test } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import { pointInPolygon } from '../src/sim/geometry';
import { MissionSim, TUNING } from '../src/sim/mission';
import { ZONES } from '../src/sim/resort';
import { ALTERNATE_SEED, DEFAULT_SEED } from '../src/sim/scenario';
import { flyDrone } from './shift';
import { HAZARD_LABELS, NATURAL_THRESHOLD, RELEASE_THRESHOLD, bandLabel, categoryOf, estimateBand, instability } from '../src/sim/snowpack';

function headOut(seed = DEFAULT_SEED, staged = false): { sim: MissionSim; pilot: Autopilot } {
  const sim = new MissionSim(seed);
  sim.decideSnowcat(staged);
  sim.headOut();
  return { sim, pilot: new Autopilot(sim) };
}

describe('fictional snowpack model', () => {
  test('factors interact: load and the buried layer together are worse than the sum of each alone', () => {
    const both = instability(0.8, 0.8, 'steep', 'steady');
    const loadOnly = instability(0.8, 0, 'steep', 'steady');
    const layerOnly = instability(0, 0.8, 'steep', 'steady');
    expect(both).toBeGreaterThan(loadOnly + layerOnly);
    expect(instability(0.8, 0.8, 'low-angle', 'steady')).toBeLessThan(both * 0.5);
    expect(instability(0.8, 0.8, 'steep', 'warming')).toBeGreaterThan(both);
  });

  test('uninspected terrain shows a range, never a single score', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    const nb = sim.state.zones['north-bowl'];
    expect(nb.estimate.confidence).toBe('uncertain');
    expect(nb.estimate.max - nb.estimate.min).toBeGreaterThanOrEqual(2);
    expect(bandLabel(nb.estimate)).toContain(' to ');
    // Nothing numeric about the hidden instability is in the shared state.
    const text = JSON.stringify(sim.state);
    const truth = sim.debugReveal().instability['north-bowl'];
    expect(text).not.toContain(String(truth));
    expect(text).not.toContain(truth.toFixed(3));
  });

  test('a field site narrows the estimate and costs recon time; the archive note is marked stale', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    const before = sim.state.zones['north-bowl'].estimate;
    expect(sim.state.zones['north-bowl'].observations.some((o) => o.stale && (o.ageMinutesAtBriefing ?? 0) > 600)).toBe(true);
    expect(sim.recon('field', 'north-bowl').ok).toBe(true);
    const after = sim.state.zones['north-bowl'].estimate;
    expect(after.max - after.min).toBeLessThan(before.max - before.min);
    expect(HAZARD_LABELS[after.max]).toBe('High');
    expect(sim.state.briefing.budgetUsed).toBe(TUNING.fieldMinutes);
    expect(sim.state.zones['north-bowl'].observations[0].source).toBe('field');
  });

  test('the recon budget forces a choice between staging and a second observation', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    expect(sim.decideSnowcat(true).ok).toBe(true);
    expect(sim.recon('field', 'north-bowl').ok).toBe(true);
    const second = sim.recon('field', 'kestrel-chutes');
    expect(second.ok).toBe(false);
    expect(second.ok ? '' : second.reason).toMatch(/min left/);
    // Un-staging gives the time back.
    expect(sim.decideSnowcat(false).ok).toBe(true);
    expect(sim.recon('field', 'kestrel-chutes').ok).toBe(true);
    expect(sim.checkSnowcatDecision(true)).toMatch(/min left/);
  });

  test('wind limits the drone on the default seed and battery limits it everywhere', () => {
    const stormy = new MissionSim(DEFAULT_SEED);
    expect(stormy.checkRecon('drone', 'north-bowl')).toMatch(/above the drone's/);
    expect(stormy.recon('drone', 'spruce-glades').ok).toBe(true);
    // One drone: the second look waits for the first to land, and nothing is filed until the camera has flown the zone.
    expect(stormy.checkRecon('drone', 'hourglass')).toBe('Drone is already in the air');
    expect(stormy.state.zones['spruce-glades'].inspected).toBe(false);
    flyDrone(stormy);
    expect(stormy.state.zones['spruce-glades'].inspected).toBe(true);
    expect(stormy.recon('drone', 'hourglass').ok).toBe(true);
    expect(stormy.state.drone.batteries).toBe(0);
    expect(stormy.state.facts.intel).toBe(false);
    flyDrone(stormy);
    expect(stormy.checkDrone('kestrel-chutes')).toMatch(/flat/);
    expect(stormy.state.facts.intel).toBe(true);

    const calm = new MissionSim(ALTERNATE_SEED);
    expect(calm.recon('drone', 'north-bowl').ok).toBe(true);
    flyDrone(calm);
    // A camera narrows the range but cannot settle the buried layer.
    const truth = calm.debugReveal().instability['north-bowl'];
    const band = calm.state.zones['north-bowl'].estimate;
    expect(band.min).toBeLessThanOrEqual(categoryOf(truth));
    expect(band.max).toBeGreaterThanOrEqual(categoryOf(truth));
  });

  test('the estimate always contains the truth', () => {
    for (const seed of [DEFAULT_SEED, ALTERNATE_SEED, 'ANY-OTHER-SEED', 'x']) {
      const sim = new MissionSim(seed);
      for (const id of Object.keys(ZONES) as (keyof typeof ZONES)[]) {
        const truth = categoryOf(sim.debugReveal().instability[id]);
        const band = sim.state.zones[id].estimate;
        expect(band.min).toBeLessThanOrEqual(truth);
        expect(band.max).toBeGreaterThanOrEqual(truth);
        const sc = sim.scenario.zones[id];
        expect(estimateBand(sc.readings, sc.truth, { loadSeen: true, weakLayer: 'tested' }).confidence).not.toBe('uncertain');
      }
    }
  });
});

describe('closures', () => {
  test('a closure keeps guests out and shows in the shared state both views draw from', () => {
    const { sim } = headOut();
    sim.closeZone('north-bowl');
    expect(sim.state.zones['north-bowl'].status).toBe('closed');
    let seenInside = 0;
    for (let i = 0; i < 90 * 30; i++) {
      sim.step(1 / 30);
      seenInside = Math.max(seenInside, sim.state.zones['north-bowl'].guestsInside);
    }
    expect(seenInside).toBe(0);
    // Other terrain still gets skied.
    const skiing = sim.state.guests.filter((g) => g.state === 'skiing' || g.state === 'lift').length;
    expect(skiing).toBeGreaterThan(0);
  });

  test('open terrain gets guests, and closing it lets the ones inside ski out', () => {
    const { sim, pilot } = headOut();
    expect(pilot.runUntil(() => sim.state.zones['north-bowl'].guestsInside > 0, 120)).toBe(true);
    const guest = sim.state.guests.find((g) => pointInPolygon(g.pos, ZONES['north-bowl'].polygon));
    expect(guest).toBeDefined();
    sim.closeZone('north-bowl');
    expect(pilot.runUntil(() => sim.state.zones['north-bowl'].guestsInside === 0, 60)).toBe(true);
    pilot.run(40);
    expect(sim.state.zones['north-bowl'].guestsInside).toBe(0);
  });

  test('the boundary zone can never be opened or controlled', () => {
    const { sim } = headOut();
    expect(sim.checkClose('hourglass')).toMatch(/Permanently closed/);
    expect(sim.checkReopen('hourglass')).toMatch(/Permanently closed/);
    expect(sim.checkCannon('hourglass')).toMatch(/No cannon preset/);
    expect(sim.checkSendTomas('hourglass')).toBeTruthy();
  });
});

describe('mitigation', () => {
  test('control work is blocked while guests are in the zone, with the count in the reason', () => {
    const { sim, pilot } = headOut();
    expect(sim.checkCannon('north-bowl')).toBe('Close North Bowl first');
    pilot.runUntil(() => sim.state.zones['north-bowl'].guestsInside > 0, 120);
    sim.closeZone('north-bowl');
    const blocked = sim.fireCannon('north-bowl');
    expect(blocked.ok).toBe(false);
    expect(blocked.ok ? '' : blocked.reason).toMatch(/guests? still inside North Bowl/);
    expect(sim.state.zones['north-bowl'].status).toBe('closed');
    expect(sim.state.slides.length).toBe(0);
    expect(sim.state.facts.blockedAttempts.length).toBe(1);

    pilot.runUntil(() => sim.state.zones['north-bowl'].guestsInside === 0, 60);
    expect(sim.fireCannon('north-bowl').ok).toBe(true);
  });

  test('control work is blocked while crew are inside the arc', () => {
    const { sim, pilot } = headOut();
    sim.closeZone('north-bowl');
    sim.sendTomas('north-bowl');
    pilot.runUntil(() => sim.state.tomas.state !== 'traveling', 60);
    expect(sim.checkCannon('north-bowl')).toMatch(/Tomas is inside the cannon arc at Bowl Shoulder/);
    // Tomas inspects when posted at a closed zone; then send him away and the shot clears.
    pilot.runUntil(() => sim.state.tomas.state === 'posted', 30);
    sim.sendTomas('kestrel-chutes');
    pilot.runUntil(() => sim.checkCannon('north-bowl') === null, 60);
    expect(sim.fireCannon('north-bowl').ok).toBe(true);
  });

  test('a completed action is "needs recheck", never safe, and the zone cannot reopen until inspected', () => {
    const { sim, pilot } = headOut();
    sim.closeZone('north-bowl');
    expect(sim.fireCannon('north-bowl').ok).toBe(true);
    expect(sim.state.zones['north-bowl'].status).toBe('needs-recheck');
    expect(sim.checkReopen('north-bowl')).toBe('Needs recheck before it can reopen');
    expect(sim.checkCannon('north-bowl')).toBe('Recheck the last result first');
    // The estimate goes back to a range after a release.
    expect(sim.state.zones['north-bowl'].estimate.confidence).not.toBe('confident');

    // Snow visibly runs downhill and leaves debris.
    expect(sim.state.slides.length).toBe(1);
    pilot.run(TUNING.slideSeconds + 0.5);
    expect(sim.state.slides.length).toBe(0);
    const debris = sim.state.debris.find((d) => d.zoneId === 'north-bowl')!;
    expect(debris.coverage).toBe(1);
    expect(debris.polygon).toBe(ZONES['north-bowl'].debrisPolygon);

    expect(pilot.rideTo('bowl-shoulder')).toBe(true);
    expect(pilot.recheckHere()).toBe(true);
    expect(sim.state.zones['north-bowl'].status).toBe('rechecked');
    expect(sim.checkReopen('north-bowl')).toBeNull();
    // Keeping it closed stays a legal end state: nothing forces a reopen.
    expect(sim.reportTerrainSet().ok).toBe(true);
  });

  test('a no-result action still needs a recheck', () => {
    const { sim } = headOut();
    sim.closeZone('kestrel-chutes');
    expect(sim.fireCannon('kestrel-chutes').ok).toBe(true);
    expect(sim.state.facts.mitigations[0].released).toBe(false);
    expect(sim.state.zones['kestrel-chutes'].status).toBe('needs-recheck');
    expect(sim.state.debris.length).toBe(0);
    expect(sim.state.cannonCooldown).toBe(TUNING.cannonCooldown);
    expect(sim.checkCannon('north-bowl')).toBe('Close North Bowl first');
    sim.closeZone('north-bowl');
    expect(sim.checkCannon('north-bowl')).toMatch(/Cannon crew resetting/);
  });

  test('the Patrol Charge needs a marked control point and has limited uses', () => {
    const { sim, pilot } = headOut();
    expect(sim.checkCharge()).toBe('Stand at a marked control point (amber pole)');
    sim.closeZone('spruce-glades');
    expect(pilot.rideTo('glades-gate')).toBe(true);
    expect(sim.checkCharge()).toBeNull();
    expect(sim.useCharge().ok).toBe(true);
    expect(sim.state.charges).toBe(TUNING.charges - 1);
    expect(sim.state.zones['spruce-glades'].status).toBe('needs-recheck');
    expect(sim.checkCharge()).toBe('Recheck the last result first');
    expect(sim.checkCannon('spruce-glades')).toBe('No cannon preset for Spruce Glades');
  });

  test('thresholds: control work releases what the storm would, plus the borderline', () => {
    expect(RELEASE_THRESHOLD).toBeLessThan(NATURAL_THRESHOLD);
    const sim = new MissionSim(DEFAULT_SEED);
    const inst = sim.debugReveal().instability;
    expect(inst['north-bowl']).toBeGreaterThan(NATURAL_THRESHOLD);
    expect(inst['kestrel-chutes']).toBeLessThan(RELEASE_THRESHOLD);
    const alt = new MissionSim(ALTERNATE_SEED).debugReveal().instability;
    expect(alt['kestrel-chutes']).toBeGreaterThan(NATURAL_THRESHOLD);
    expect(alt['north-bowl']).toBeLessThan(RELEASE_THRESHOLD);
  });

  test('a closed zone that releases in the storm pulse is recorded as a closure that held', () => {
    const { sim, pilot } = headOut();
    sim.closeZone('north-bowl');
    sim.reportTerrainSet();
    pilot.runUntil(() => sim.state.phase === 'incident', 30);
    expect(sim.state.facts.naturalReleases).toEqual([{ zoneId: 'north-bowl', status: 'closed', guestsCaught: 0 }]);
    expect(sim.state.debris.some((d) => d.zoneId === 'north-bowl' && d.kind === 'natural')).toBe(true);
    expect(sim.state.zones['north-bowl'].status).toBe('closed');
  });

  test('an open zone that releases is a near miss, not a burial', () => {
    const { sim, pilot } = headOut();
    pilot.runUntil(() => sim.state.zones['north-bowl'].guestsInside > 0, 120);
    sim.reportTerrainSet();
    pilot.runUntil(() => sim.state.phase === 'incident', 30);
    const release = sim.state.facts.naturalReleases[0];
    expect(release.zoneId).toBe('north-bowl');
    expect(release.status).toBe('open');
    expect(release.guestsCaught).toBeGreaterThan(0);
    expect(sim.state.zones['north-bowl'].status).toBe('closed');
  });

  test('the scripted incident is in the boundary gully and is never the product of control work', () => {
    const { sim, pilot } = headOut();
    sim.closeZone('north-bowl');
    sim.fireCannon('north-bowl');
    sim.reportTerrainSet();
    pilot.runUntil(() => sim.state.phase === 'incident', 30);
    const incidentDebris = sim.state.debris.find((d) => d.kind === 'incident')!;
    expect(incidentDebris.zoneId).toBe('hourglass');
    expect(sim.state.zones.hourglass.mitigations.length).toBe(0);
    expect(pointInPolygon(sim.debugReveal().buried!, ZONES.hourglass.debrisPolygon)).toBe(true);
    expect(sim.state.incident!.searchArea.radius).toBe(300);
    expect(sim.state.clock.incident).not.toBeNull();
  });
});
