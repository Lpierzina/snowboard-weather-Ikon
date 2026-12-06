import { describe, expect, it } from 'vitest';
import { dist } from '../src/sim/geometry';
import { GUEST_COUNT } from '../src/sim/guests';
import type { LiftId } from '../src/sim/lifts';
import { LIFT_IDS, liftPosition, LIFTS } from '../src/sim/lifts';
import { MissionSim } from '../src/sim/mission';

const dt = 1 / 30;

describe('shared resort lift traffic', () => {
  it.each(['STORMLINE-0412', 'CLEARING-0907'])('runs chair and tow laps with the original bounded roster (%s)', (seed) => {
    const sim = new MissionSim(seed);
    sim.decideSnowcat(false);
    sim.headOut();
    const boarded = new Map<LiftId, Set<string>>(LIFT_IDS.map((id) => [id, new Set<string>()]));
    for (let frame = 0; frame < 60 * 30; frame++) {
      sim.step(dt);
      const active: string[] = [];
      for (const id of LIFT_IDS) {
        const { passengers, queue } = sim.state.lifts[id];
        active.push(...queue, ...passengers.map((p) => p.rider));
        for (const p of passengers) {
          expect(p.rider).toMatch(/^patrol:/);
          boarded.get(id)!.add(p.rider);
          const guest = sim.state.guests[Number(p.rider.slice(7))];
          expect(guest.state).toBe('lift');
          expect(guest.pos).toEqual(liftPosition(LIFTS[id], p.elapsed, p.slot));
        }
      }
      expect(new Set(active).size).toBe(active.length);
      expect(sim.state.guests.length).toBe(GUEST_COUNT);
    }
    expect(boarded.get('summit-express')!.size).toBe(GUEST_COUNT);
    expect(boarded.get('kestrel-tow')!.size).toBeGreaterThan(0);
    expect(boarded.get('boulder-tow')!.size).toBeGreaterThan(0);
  });

  it('clears a closed tow, returns the occupied grip down the line and keeps Summit Express operating', () => {
    const sim = new MissionSim('CLEARING-0907');
    sim.decideSnowcat(false);
    sim.headOut();
    const tow = sim.state.lifts['kestrel-tow'];
    for (let i = 0; i < 40 * 30 && !(tow.passengers[0]?.elapsed >= 1); i++) sim.step(dt);
    const passenger = tow.passengers[0];
    expect(passenger?.elapsed).toBeGreaterThanOrEqual(1);
    const guest = sim.state.guests[Number(passenger.rider.slice(7))];
    expect(sim.closeZone('kestrel-chutes').ok).toBe(true);
    sim.step(dt);
    expect(tow.status).toBe('closing');
    expect(tow.queue).toHaveLength(0);
    expect(passenger.returning).toBe(true);
    expect(['ready', 'running']).toContain(sim.state.lifts['summit-express'].status);
    for (let i = 0; i < 180 && tow.passengers.length; i++) {
      const before = guest.pos;
      sim.step(dt);
      expect(dist(before, guest.pos)).toBeLessThanOrEqual(LIFTS['kestrel-tow'].speed * dt + 0.001);
    }
    expect(tow.status).toBe('closed');
    expect(guest.state).toBe('skiing');
    for (let i = 0; i < 30 * 25; i++) {
      sim.step(dt);
      expect(tow.queue).toHaveLength(0);
      expect(tow.passengers).toHaveLength(0);
    }
  });
});
