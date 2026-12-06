import { describe, expect, it } from 'vitest';
import { dist, pointAlong, polylineLength } from '../src/sim/geometry';
import { LIFTS, LIFT_EXITS, LIFT_IDS, LiftNetwork, liftPosition, liftTerrainIssue } from '../src/sim/lifts';
import type { LiftEvent, LiftId, LiftRider } from '../src/sim/lifts';
import { MissionSim } from '../src/sim/mission';
import { LANDMARKS, LIFT, MANAGED_ZONE_IDS, NODES, walkable, zoneAt } from '../src/sim/resort';
import { checkRoute } from '../src/sim/tour-terrain';

describe('resort lift network', () => {
  it('uses the original chair corridor and puts both uphill tows at the requested landmarks', () => {
    expect(LIFTS['summit-express'].path).toEqual([LIFT.base, LIFT.top]);
    expect(LIFTS['kestrel-tow'].top).toEqual(LANDMARKS['kestrel-notch'].pos);
    expect(LIFTS['boulder-tow'].top).toEqual(LANDMARKS['bowl-shoulder'].pos);
    for (const id of LIFT_IDS) {
      const { profile, duration, capacity } = LIFTS[id];
      expect(profile.at(-1)!.elevation - profile[0].elevation).toBeGreaterThan(100);
      // Allow sub-metre terrain undulations in a graded loading corridor.
      expect(Math.min(...profile.slice(1).map((p, i) => p.elevation - profile[i].elevation))).toBeGreaterThan(-0.75);
      expect(duration).toBeGreaterThan(4);
      expect(capacity).toBe(id === 'summit-express' ? 4 : 1);
    }
  });

  it.each(['STORMLINE-0412', 'CLEARING-0907', 'KESTREL-TOUR-0601', 'HOURGLASS-TOUR-0801'])('gates tow access independently of the chair (%s)', (seed) => {
    const zones = new MissionSim(seed).state.zones;
    zones['kestrel-chutes'].status = 'open';
    zones['north-bowl'].status = 'needs-recheck';
    expect(liftTerrainIssue('summit-express', zones)).toBeNull();
    expect(liftTerrainIssue('kestrel-tow', zones)).toBeNull();
    expect(liftTerrainIssue('kestrel-tow', zones, new Set())).toMatch(/not authorized/);
    expect(liftTerrainIssue('boulder-tow', zones)).toMatch(/needs recheck/);
    zones['north-bowl'].status = 'open';
    expect(liftTerrainIssue('boulder-tow', zones)).toBeNull();
  });

  it('uses exits that pass the existing route checker without any boundary exceptions', () => {
    const zones = new MissionSim('CLEARING-0907').state.zones;
    for (const zone of MANAGED_ZONE_IDS) zones[zone].status = 'open';
    for (const id of LIFT_IDS) {
      const points = [...LIFT_EXITS[id].slice(0, -1), NODES.plaza].map((pos, i) => ({ pos, name: String(i) }));
      const check = checkRoute({ points, zones, debris: [], start: LIFTS[id].top, end: NODES.plaza });
      expect(check.issues, id).toEqual([]);
      expect(check.ok, id).toBe(true);
    }
  });

  it('queues once, loads four distinct seats per chair and completes every passenger', () => {
    const network = new LiftNetwork();
    const emit = (event: LiftEvent) => events.push(event);
    const events: LiftEvent[] = [];
    const id = 'summit-express';
    network.step(0, () => null, emit);
    const riders: LiftRider[] = ['lead', 'tour:1', 'tour:2', 'tour:3', 'tour:4'];
    for (const rider of riders) expect(network.join(id, rider)).toBe(true);
    expect(network.join('kestrel-tow', 'lead')).toBe(false);
    network.step(0, () => null, emit);
    expect(network.operations[id].passengers.map((p) => p.rider)).toEqual(riders.slice(0, 4));
    expect(network.operations[id].queue).toEqual(['tour:4']);
    expect(new Set(events.map((e) => e.pos.x)).size).toBe(4);
    for (let i = 0; i < 700; i++) network.step(1 / 30, () => null, emit);
    expect(events.filter((e) => e.cue === 'unloaded').map((e) => e.rider).sort()).toEqual([...riders].sort());
    expect(network.operations[id].status).toBe('ready');
  });

  it('clears the queue and moves an occupied tow continuously back to its lower terminal when exit closes', () => {
    const network = new LiftNetwork();
    const id = 'kestrel-tow';
    const lift = LIFTS[id];
    const events: LiftEvent[] = [];
    const emit = (event: LiftEvent) => events.push(event);
    const open = () => null;
    const stopped = (key: LiftId) => key === id ? { status: 'closed' as const, reason: 'needs recheck', returnToBase: true } : null;
    network.step(0, open, emit);
    network.join(id, 'lead');
    network.join(id, 'patrol:5');
    network.step(0, open, emit);
    network.step(1, open, emit);
    const before = network.locate('lead')!.passenger!;
    const pos = liftPosition(lift, before.elapsed, before.slot);
    network.step(0.1, stopped, emit);
    expect(network.operations[id].status).toBe('closing');
    expect(network.locate('patrol:5')).toBeNull();
    expect(network.join(id, 'patrol:5')).toBe(false);
    expect(dist(liftPosition(lift, before.elapsed, before.slot), pos)).toBeCloseTo(lift.speed * 0.1);
    network.step(1, stopped, emit);
    expect(network.operations[id].status).toBe('closed');
    expect(events.at(-1)).toMatchObject({ cue: 'unloaded', rider: 'lead', pos: lift.base });
  });

  it('lets the Lead line up, cancel, board, pause and unload in a patrol shift', () => {
    const sim = new MissionSim('CLEARING-0907');
    const lift = LIFTS['summit-express'];
    sim.state.briefing.catDecision = 'base';
    expect(sim.headOut().ok).toBe(true);
    sim.state.player.pos = { x: lift.base.x - 42, y: lift.base.y + 32 };
    expect(sim.currentInteraction()).toMatchObject({ id: 'board-lift', ok: true });
    expect(sim.interact().ok).toBe(true);
    expect(sim.interact().ok).toBe(false);
    expect(sim.cancelLiftQueue()).toBe(true);
    expect(sim.interact().ok).toBe(true);
    for (let i = 0; i < 10; i++) sim.step(0.1);
    expect(sim.state.lifts[lift.id].passengers[0]?.rider).toBe('lead');
    expect(sim.cancelLiftQueue()).toBe(false);
    expect(sim.setMoveTarget({ x: 0, y: 0 }).ok).toBe(false);
    sim.setMoveInput({ x: 1, y: 1 });
    const boardingPosition = { ...sim.state.player.pos };
    sim.setPaused(true);
    sim.step(0.5);
    expect(sim.state.player.pos).toEqual(boardingPosition);
    sim.setPaused(false);
    for (let i = 0; i < 34; i++) sim.step(0.5);
    expect(sim.state.lifts[lift.id].passengers.map((p) => p.rider)).not.toContain('lead');
    expect(sim.state.lifts[lift.id].passengers.some((p) => p.rider.startsWith('patrol:'))).toBe(true);
    expect(dist(sim.state.player.pos, lift.top)).toBeLessThan(75);
    const atTop = { ...sim.state.player.pos };
    sim.step(0.5);
    expect(sim.state.player.pos).not.toEqual(atTop);
  });

  it.each(['kestrel-tow', 'boulder-tow'] as const)('rides %s only while its operating terrain is open', (id) => {
    const sim = new MissionSim('CLEARING-0907');
    const lift = LIFTS[id];
    const zone = lift.requiredZones[0];
    for (const path of [lift.path, LIFT_EXITS[id]]) {
      for (let d = 0; d < polylineLength(path); d += 10) {
        const p = pointAlong(path, d);
        expect(walkable(p), `solid terrain under ${id} at ${JSON.stringify(p)}`).toBe(true);
        expect(zoneAt(p)?.kind).not.toBe('boundary');
      }
    }

    sim.state.briefing.catDecision = 'base';
    sim.state.zones[zone].status = 'needs-recheck';
    sim.headOut();
    sim.state.player.pos = { ...lift.base };
    expect(sim.currentInteraction()).toMatchObject({ id: 'board-lift', ok: false, reason: expect.stringMatching(/recheck/) });
    expect(sim.state.lifts[id].status).toBe('closed');
    sim.state.zones[zone].status = 'open';
    sim.step(0.1);
    expect(sim.interact().ok).toBe(true);
    sim.step(0.1);
    expect(sim.state.lifts[id].status).toBe('running');
    for (let i = 0; i < lift.duration * 2 + 1; i++) sim.step(0.5);
    expect(sim.state.player.pos).toEqual(lift.top);
    expect(sim.state.lifts[id].status).toBe('ready');
    expect(sim.closeZone(zone).ok).toBe(true);
    sim.step(0.1);
    expect(sim.state.lifts[id].status).toBe('closed');
    expect(sim.state.lifts['summit-express']).toMatchObject({ status: 'running', reason: '' });
  });
});
