import { describe, expect, it } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import { dist } from '../src/sim/geometry';
import { MissionSim } from '../src/sim/mission';
import { EDGES, NODES } from '../src/sim/resort';
import { sledAccess, sledSolid } from '../src/sim/snowmobile-ground';

function openShift(seed = 'STORMLINE-0412') {
  const sim = new MissionSim(seed);
  sim.markZone('north-bowl');
  sim.setWaypointToLandmark('north-bowl');
  sim.decideSnowcat(false);
  sim.closeZone('north-bowl');
  expect(sim.headOut().ok).toBe(true);
  const pilot = new Autopilot(sim);
  expect(pilot.mount()).toBe(true);
  return { sim, pilot };
}

describe('patrol snowmobile', () => {
  it('respects route closures, packed bypasses, and non-vehicle geography', () => {
    const traverse = EDGES.find((edge) => edge.id === 'bowl-traverse')!;
    const restrict = (id: string) => id === 'north-bowl';
    const slope = traverse.points[2];
    expect(sledAccess(slope, restrict)).toBe('closed');
    expect(sledAccess(slope, () => false)).toBe('open');
    expect(sledAccess(NODES['bowl-gate'], restrict)).toBe('open');
    expect(sledAccess({ x: 100, y: 4300 }, restrict)).toBe('off-route');
    expect(sledSolid({ x: 920, y: 4400 }, { x: 0, y: 0 })).not.toBeNull();
  });

  it.each(['STORMLINE-0412', 'CLEARING-0907'])('takes Cache Road into and back out of the lower mountain on %s', (seed) => {
    const { sim, pilot } = openShift(seed);
    expect(pilot.runUntil(() => sim.state.moxie.aboard, 4), JSON.stringify(sim.state.moxie)).toBe(true);
    expect(sim.state.moxie.cue).toContain('rear pad');
    expect(pilot.rideTo('tower-three'), JSON.stringify(sim.state.snowmobile)).toBe(true);
    expect(dist(sim.state.player.pos, NODES['tower-three'])).toBeLessThan(80);
    expect(dist(sim.state.player.pos, sim.state.moxie.pos)).toBeLessThan(35);
    expect(pilot.rideTo('hut'), JSON.stringify(sim.state.snowmobile)).toBe(true);
    expect(pilot.dismount()).toBe(true);
    expect(sim.state.player.mode).toBe('foot');
    expect(sim.state.moxie.aboard).toBe(false);
  });

  it('protects against dismount at speed and does not teleport the dog to the rear pad', () => {
    const { sim, pilot } = openShift();
    const s = sim.state;
    s.moxie.pos = { x: 920, y: 4490 };
    const initial = { ...s.moxie.pos };
    s.player.facing = s.snowmobile.facing = { x: 1, y: 0 };
    sim.setSnowmobileControls({ throttle: 1, brake: 0, steer: 0 });
    pilot.run(.45);
    expect(s.snowmobile.motion?.speed ?? 0).toBeGreaterThan(14);
    expect(sim.interact().ok).toBe(false);
    expect(s.player.mode).toBe('snowmobile');
    expect(s.moxie.aboard).toBe(false);
    expect(dist(initial, s.moxie.pos)).toBeLessThan(40);
    expect(pilot.dismount()).toBe(true);
  });

  it('can right a tipped sled without moving past the obstacle or advancing the shift', () => {
    const { sim, pilot } = openShift();
    pilot.run(.1);
    const s = sim.state;
    const before = { ...s.snowmobile.pos };
    const at = s.clock.shift;
    s.snowmobile.motion!.status = 'tipped';
    expect(sim.currentInteraction()?.label).toBe('Right Snowmobile');
    expect(sim.interact().ok).toBe(true);
    expect(s.snowmobile.motion!.status).not.toBe('tipped');
    expect(s.snowmobile.pos).toEqual(before);
    expect(s.clock.shift).toBe(at);
    expect(sim.drainEvents()).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'snowmobile', cue: 'recovered' })]));
    expect(pilot.dismount()).toBe(true);
  });
});
