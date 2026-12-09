// The public on a day off: nobody until the Lead has had first chair and first tracks, then a bounded, staggered
// crowd on the lifts and lines the resort has open.

import { describe, expect, it } from 'vitest';
import { PUBLIC_TRAFFIC, PublicTraffic, SPACING, lodgeDoor, trafficBound, weatherCrowd, weatherPace } from '../src/sim/day-off-traffic';
import type { Vec } from '../src/sim/geometry';
import { dist } from '../src/sim/geometry';
import { GUEST_COUNT, QUEUE_SPEED, createGuests } from '../src/sim/guests';
import { LIFT_IDS, LIFTS, liftAccepting } from '../src/sim/lifts';
import { ITINERARIES, NODES, ZONES, inBuilding, walkable, zoneAt } from '../src/sim/resort';
import type { ZoneId } from '../src/sim/resort';
import { stream } from '../src/sim/rng';
import type { GuestState } from '../src/sim/types';
import type { Day, Each } from './day-off-play';
import { DT, Day as DayOff, MAIN, busy, chair, descend, opened, parkOnHomeward, publicAboard, publicOnLifts, toChair, until, wait } from './day-off-play';

/** Whole mornings of a full mountain take a few seconds each to play. */
const LONG = 30_000;
const TOWS = LIFT_IDS.filter((id) => id !== MAIN.id);
const ALPINE: readonly ZoneId[] = [...new Set(TOWS.flatMap((id) => LIFTS[id].requiredZones))];

/** Nobody but the Lead and Moxie: no riders drawn, queued, aboard or counted anywhere. */
const alone: Each = (sim) => {
  expect(sim.state.guests).toHaveLength(0);
  expect(publicOnLifts(sim)).toEqual([]);
  for (const id of Object.keys(ZONES) as ZoneId[]) expect(sim.state.zones[id].guestsInside).toBe(0);
};

/** Each rider's line and stage, to see what they choose and where they turn. */
function choices(sim: Day): string[] {
  return sim.state.guests.map((g) => `${sim.brains[g.id].itinerary.id}/${sim.brains[g.id].stage}`);
}

/** Calls `then` with every rider whose line or stage has just changed. */
function onChoice(sim: Day, then: (line: string, stage: string, id: number, from: string) => void): Each {
  let last = choices(sim);
  return () => {
    const now = choices(sim);
    now.forEach((choice, id) => {
      if (choice !== last[id]) then(sim.brains[id].itinerary.id, sim.brains[id].stage, id, (last[id] ?? '/').split('/')[1]);
    });
    last = now;
  };
}

/** The nearest any rider on a run comes to the Lead and to Moxie. */
function nearestPass(sim: Day, seconds: number): { lead: number; moxie: number } {
  const nearest = { lead: Infinity, moxie: Infinity };
  wait(sim, seconds, () => {
    for (const g of sim.state.guests) {
      if (g.state !== 'skiing') continue;
      nearest.lead = Math.min(nearest.lead, dist(g.pos, sim.state.player.pos));
      nearest.moxie = Math.min(nearest.moxie, dist(g.pos, sim.state.moxie.pos));
    }
  });
  return nearest;
}

describe('Day Off public traffic', () => {
  it('keeps first chair, the wait at the top and the whole first descent to the Lead and Moxie', () => {
    const sim = new DayOff();
    alone(sim);
    wait(sim, 30, alone);
    chair(sim, alone);
    // However long the Lead looks at the view, the mountain stays empty.
    wait(sim, 90, alone);
    descend(sim, alone);
    expect(sim.day.results).toHaveLength(1);
    until(sim, () => sim.state.guests.length > 0, PUBLIC_TRAFFIC.opensAfter + 1);
  });

  it('ends first tracks when the Lead is back at the lodge, even with no counted run', () => {
    const sim = new DayOff();
    chair(sim, alone);
    // Down without choosing a line: nothing is recorded, but the first descent is over.
    sim.state.player.pos = { ...NODES.plaza };
    wait(sim, PUBLIC_TRAFFIC.opensAfter - 1, alone);
    expect(sim.day.results).toHaveLength(0);
    until(sim, () => sim.state.guests.length > 0, 2);
  });

  it('brings riders out of the lodge one at a time on a seeded, uneven schedule', () => {
    const sim = opened();
    const openedAt = sim.state.clock.shift;
    const out: number[] = [];
    wait(sim, 200, () => {
      if (sim.state.guests.length > out.length) {
        const g = sim.state.guests[out.length];
        expect(g.id).toBe(out.length);
        expect(g.state).toBe('waiting');
        expect(dist(g.pos, lodgeDoor(g.id))).toBeLessThan(5);
        expect(walkable(g.pos) && !inBuilding(g.pos, 6)).toBe(true);
        out.push(sim.state.clock.shift);
      }
      expect(sim.state.guests.length).toBeLessThanOrEqual(out.length);
    });
    expect(out).toHaveLength(trafficBound(1));
    expect(out[0] - openedAt).toBeGreaterThanOrEqual(PUBLIC_TRAFFIC.opensAfter - DT);
    expect(out[0] - openedAt).toBeLessThan(PUBLIC_TRAFFIC.opensAfter + 2 * DT);
    const gaps = out.slice(1).map((at, i) => at - out[i]);
    for (const gap of gaps) {
      expect(gap).toBeGreaterThanOrEqual(PUBLIC_TRAFFIC.gap[0]);
      expect(gap).toBeLessThanOrEqual(PUBLIC_TRAFFIC.gap[1] + DT);
    }
    expect(new Set(gaps.map((gap) => Math.round(gap))).size).toBeGreaterThan(1);
  });

  it('bounds the crowd by the Lead’s runs and never exceeds the roster', () => {
    expect(trafficBound(0)).toBe(PUBLIC_TRAFFIC.opening);
    expect(trafficBound(1)).toBe(PUBLIC_TRAFFIC.opening + PUBLIC_TRAFFIC.perRun);
    expect(trafficBound(40)).toBe(GUEST_COUNT);
    const sim = opened();
    const bounded: Each = () => expect(sim.state.guests.length).toBeLessThanOrEqual(trafficBound(sim.day.results.length));
    // Standing at the lodge all morning does not fill the mountain.
    wait(sim, 240, bounded);
    expect(sim.state.guests).toHaveLength(trafficBound(1));
    for (let run = 2; run <= 3; run++) {
      toChair(sim, bounded);
      chair(sim, bounded);
      descend(sim, bounded);
      wait(sim, 80, bounded);
      expect(sim.state.guests).toHaveLength(trafficBound(run));
    }
  });

  it('keeps the public lapping on its own clock while the Lead stands still', () => {
    const sim = opened();
    const boarded: number[] = [];
    let aboard = new Set<string>();
    const laps = (): number[] => sim.brains.map((b) => b.laps);
    wait(sim, 300, () => {
      const now = new Set(sim.state.lifts[MAIN.id].passengers.map((p) => p.rider));
      for (const rider of now) if (!aboard.has(rider)) boarded.push(sim.state.clock.shift);
      aboard = now;
    });
    expect(sim.day.results).toHaveLength(1);
    expect(laps().slice(0, trafficBound(1)).every((n) => n >= 2)).toBe(true);
    expect(new Set(laps().slice(0, trafficBound(1))).size).toBeGreaterThan(1);
    // Chairs leave when riders reach them, not on a shared beat.
    const chairs = [...new Set(boarded)];
    const beats = new Set(chairs.slice(1).map((at, i) => Math.round((at - chairs[i]) * 10)));
    expect(beats.size).toBeGreaterThan(chairs.length / 3);
  });

  it('replays the same traffic from the same play', () => {
    const play = (): unknown => {
      const sim = opened(true);
      wait(sim, 150);
      return JSON.parse(JSON.stringify(sim.state.guests));
    };
    const first = play();
    expect((first as unknown[]).length).toBe(trafficBound(1));
    expect(play()).toEqual(first);
  });

  it('rides the lifts and lines the resort has open, and nothing else', () => {
    const sim = busy(5);
    expect(sim.state.guests).toHaveLength(GUEST_COUNT);
    const lines = new Set<string>();
    const lifts = new Set<string>();
    wait(sim, 420, () => {
      expect(sim.state.guests.length).toBeLessThanOrEqual(GUEST_COUNT);
      for (const g of sim.onSnow) {
        expect(walkable(g.pos) && !inBuilding(g.pos), `rider ${g.id} at ${JSON.stringify(g.pos)}`).toBe(true);
        const zone = zoneAt(g.pos);
        expect(zone?.kind === 'boundary' || (zone && sim.state.zones[zone.id].status !== 'open'), `rider ${g.id} in ${zone?.id}`).toBeFalsy();
        if (g.state === 'skiing') lines.add(sim.brains[g.id].itinerary.id);
      }
      for (const id of LIFT_IDS) {
        const riders = sim.state.lifts[id].passengers.filter((p) => p.rider.startsWith('patrol:'));
        if (riders.length > 0) lifts.add(id);
        if (sim.state.lifts[id].queue.some((rider) => rider.startsWith('patrol:'))) expect(liftAccepting(sim.network.operations[id])).toBe(true);
      }
    });
    expect([...lines].sort()).toEqual(ITINERARIES.map((it) => it.id).sort());
    expect([...lifts].sort()).toEqual([...LIFT_IDS].sort());
  }, LONG);

  it('keeps the public off the surface lifts and the terrain they serve while they are on a weather hold', () => {
    const sim = busy(5);
    // The hold comes down with someone already on their way to an alpine gate.
    until(sim, () => ALPINE.some((zone) => choices(sim).includes(`${zone}/approach`)), 400);
    // Wind alone: the sky stays clear, so the whole crowd stays out.
    sim.holdWeather({ windKmh: 50 });
    sim.step(DT);
    for (const id of TOWS) expect(liftAccepting(sim.network.operations[id])).toBe(false);
    const laps = sim.brains.map((b) => b.laps);
    const watch = onChoice(sim, (line, stage, id, from) => {
      // Nobody sets off for a tow, and anyone at an alpine gate is sent round it. Riders already on a tow ride it out.
      expect(stage, `rider ${id}`).not.toBe('tow-access');
      if (stage === 'descent' && from === 'approach') expect(ALPINE.map(String), `rider ${id}`).not.toContain(line);
      if (stage === 'approach') expect(['homeward', 'spruce-glades'], `rider ${id}`).toContain(line);
    });
    let turnedBack = 0;
    const count = onChoice(sim, (_line, stage) => {
      if (stage === 'bypass') turnedBack++;
    });
    wait(sim, 300, () => {
      watch(sim);
      count(sim);
      for (const id of TOWS) expect(sim.state.lifts[id].queue.filter((rider) => rider.startsWith('patrol:'))).toEqual([]);
    });
    expect(turnedBack).toBeGreaterThan(0);
    for (const id of TOWS) expect(sim.state.lifts[id].passengers.filter((p) => p.rider.startsWith('patrol:'))).toEqual([]);
    for (const zone of ALPINE) expect(sim.state.zones[zone].guestsInside).toBe(0);
    // The chair still runs, and everyone keeps lapping on what is left.
    expect(sim.report.out).toBe(GUEST_COUNT);
    expect(sim.brains.every((b, id) => b.laps > laps[id])).toBe(true);

    sim.holdWeather({ windKmh: 12 });
    const back = new Set<string>();
    const again = onChoice(sim, (line, stage, _id, from) => {
      if (stage === 'tow-access') back.add('tow');
      else if (stage === 'descent' && from === 'approach') back.add(line);
    });
    wait(sim, 300, again);
    for (const choice of [...ALPINE, 'tow']) expect([...back]).toContain(choice);
  }, LONG);

  it('sends riders round a zone closed in the middle of the day and lets those inside ride out', () => {
    const sim = busy(5);
    const zone: ZoneId = 'spruce-glades';
    // Close it with someone inside and someone else already on their way to its gate.
    until(sim, () => sim.state.zones[zone].guestsInside > 0 && choices(sim).includes(`${zone}/approach`), 400);
    sim.state.zones[zone].status = 'closed';
    const inside = sim.state.guests.filter((g) => zoneAt(g.pos)?.id === zone).map((g) => g.id);
    let turnedBack = 0;
    const watch = onChoice(sim, (line, stage, id) => {
      if (line !== zone) return;
      expect(stage, `rider ${id}`).not.toBe('descent');
      expect(stage, `rider ${id}`).not.toBe('approach');
      if (stage === 'bypass') turnedBack++;
    });
    wait(sim, 240, () => {
      watch(sim);
      for (const g of sim.state.guests) if (zoneAt(g.pos)?.id === zone) expect(inside, `rider ${g.id}`).toContain(g.id);
    });
    expect(turnedBack).toBeGreaterThan(0);
    expect(sim.state.zones[zone].guestsInside).toBe(0);

    sim.state.zones[zone].status = 'open';
    until(sim, () => sim.state.zones[zone].guestsInside > 0, 300);
  }, LONG);

  it('thins the crowd in poor visibility, slows whoever stays out, and brings the rest back as it clears', () => {
    const clear = opened().state.weather;
    expect(weatherCrowd(clear)).toBe(GUEST_COUNT);
    expect(weatherPace(clear)).toBe(1);
    expect(weatherCrowd({ ...clear, visibility: PUBLIC_TRAFFIC.stormVisibility })).toBe(PUBLIC_TRAFFIC.stormCrowd);
    expect(weatherPace({ ...clear, visibility: 0.2 })).toBe(PUBLIC_TRAFFIC.stormPace);
    const half = { ...clear, visibility: (PUBLIC_TRAFFIC.stormVisibility + PUBLIC_TRAFFIC.clearVisibility) / 2 };
    expect(weatherCrowd(half)).toBe((GUEST_COUNT + PUBLIC_TRAFFIC.stormCrowd) / 2);

    const sim = busy(5);
    // Thick enough to send most people in, not enough to hold the surface lifts.
    sim.holdWeather({ visibility: 0.46, snowRate: 0.9 });
    let gone = 0;
    const leaving: Each = () => {
      const inside = sim.state.guests.filter((g) => g.state === 'away');
      for (const g of inside) expect(dist(g.pos, lodgeDoor(g.id))).toBeLessThan(1e-6);
      // They finish the run they are on and walk in: nobody vanishes off a lift or a line.
      expect(inside.length - gone).toBeLessThanOrEqual(1);
      gone = inside.length;
      expect(sim.state.guests).toHaveLength(GUEST_COUNT);
    };
    until(sim, () => sim.report.inside === GUEST_COUNT - PUBLIC_TRAFFIC.stormCrowd, 500, leaving);
    expect(sim.report).toMatchObject({ bound: PUBLIC_TRAFFIC.stormCrowd, out: PUBLIC_TRAFFIC.stormCrowd });
    expect(publicOnLifts(sim).length).toBeLessThanOrEqual(PUBLIC_TRAFFIC.stormCrowd);
    for (const id of Object.keys(ZONES) as ZoneId[]) expect(sim.state.zones[id].guestsInside).toBeLessThanOrEqual(PUBLIC_TRAFFIC.stormCrowd);
    // The four still out keep riding, more slowly than under a clear sky.
    const lapsIn = (seconds: number): number => {
      const before = sim.brains.reduce((n, b) => n + b.laps, 0);
      wait(sim, seconds);
      return sim.brains.reduce((n, b) => n + b.laps, 0) - before;
    };
    const stormLaps = lapsIn(400);
    expect(stormLaps).toBeGreaterThan(0);
    expect(sim.report.inside).toBe(GUEST_COUNT - PUBLIC_TRAFFIC.stormCrowd);

    sim.holdWeather({ visibility: 1, snowRate: 0 });
    const out: number[] = [];
    let inside = sim.report.inside;
    until(sim, () => sim.report.inside === 0, 400, () => {
      if (sim.report.inside < inside) out.push(sim.state.clock.shift);
      expect(inside - sim.report.inside).toBeLessThanOrEqual(1);
      inside = sim.report.inside;
    });
    expect(out).toHaveLength(GUEST_COUNT - PUBLIC_TRAFFIC.stormCrowd);
    for (let i = 1; i < out.length; i++) expect(out[i] - out[i - 1]).toBeGreaterThanOrEqual(PUBLIC_TRAFFIC.gap[0]);
    const same = sim.brains.slice(0, PUBLIC_TRAFFIC.stormCrowd).reduce((n, b) => n + b.laps, 0);
    wait(sim, 400);
    const clearLaps = sim.brains.slice(0, PUBLIC_TRAFFIC.stormCrowd).reduce((n, b) => n + b.laps, 0) - same;
    expect(clearLaps).toBeGreaterThan(stormLaps);
  }, LONG);

  it('waits for a clear place at the lodge door rather than step out onto the Lead, Moxie or another rider', () => {
    // The traffic on its own, on a mountain that is standing still, so everyone is exactly where the test puts them.
    const hill = new DayOff();
    const made = createGuests(stream('doorway', 'guest-setup'), stream('doorway', 'riders'));
    const traffic = new PublicTraffic('doorway', made.guests, made.brains);
    const guests: GuestState[] = [];
    const rng = stream('doorway', 'guests');
    let clock = 0;
    const step = (lead: Vec, moxie: Vec): void => {
      clock += DT;
      traffic.step({
        clock, firstTracksDone: true, runs: 4, guests, zones: hill.state.zones, weather: hill.state.weather,
        liftRunning: true, network: hill.network, rng, lead, moxie, clearance: null,
      }, DT);
    };
    const SPOTS = [0, 1, 2, 3, 4, 5].map(lodgeDoor);
    const far = { x: MAIN.base.x, y: MAIN.base.y - 400 };
    const between = (a: Vec, b: Vec): Vec => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

    // The Lead and Moxie stand in the doorway, between them covering every place a rider could step out to.
    const lead = between(SPOTS[0], SPOTS[4]);
    const moxie = between(SPOTS[2], SPOTS[5]);
    for (const spot of SPOTS) expect(Math.min(dist(spot, lead), dist(spot, moxie))).toBeLessThan(PUBLIC_TRAFFIC.doorRoom);
    for (let i = 0; i < 120 / DT; i++) {
      step(lead, moxie);
      expect(guests).toHaveLength(0);
    }

    // The Lead moves off: the first rider is out on the next step, on their own place.
    step(far, moxie);
    expect(guests.map((g) => g.id)).toEqual([0]);
    expect(dist(guests[0].pos, SPOTS[0])).toBeLessThan(QUEUE_SPEED * DT + 1e-6);

    // The next finds the Lead standing on theirs and Moxie on the one beside it, and takes the first clear one.
    const second = (): void => step(SPOTS[1], moxie);
    while (guests.length < 2) second();
    expect(dist(guests[1].pos, SPOTS[3])).toBeLessThan(QUEUE_SPEED * DT + 1e-6);

    // And the one after finds another rider standing on theirs.
    while (guests.length < 3) {
      guests[0].pos = { ...SPOTS[2] };
      step(far, far);
    }
    expect(dist(guests[2].pos, SPOTS[3])).toBeLessThan(QUEUE_SPEED * DT + 1e-6);

    // On a full mountain, in and out of the weather, everyone steps out with room round them.
    const sim = busy(5);
    sim.holdWeather({ visibility: 0.46 });
    until(sim, () => sim.report.inside > 4, 500);
    sim.holdWeather({ visibility: 1 });
    // A step's worth of everyone's movement between a rider stepping out and the test seeing it.
    const room = PUBLIC_TRAFFIC.doorRoom - 2 * QUEUE_SPEED * DT;
    let inside = sim.report.inside;
    let seen = 0;
    until(sim, () => sim.report.inside === 0, 400, () => {
      const came = sim.report.inside < inside;
      inside = sim.report.inside;
      if (!came) return;
      const out = sim.onSnow.filter((g) => SPOTS.some((spot) => dist(g.pos, spot) < QUEUE_SPEED * DT + 1e-6));
      expect(out).toHaveLength(1);
      seen++;
      for (const other of sim.onSnow) if (other !== out[0]) expect(dist(other.pos, out[0].pos)).toBeGreaterThanOrEqual(room);
      expect(dist(sim.state.player.pos, out[0].pos)).toBeGreaterThanOrEqual(room);
      expect(dist(sim.state.moxie.pos, out[0].pos)).toBeGreaterThanOrEqual(room);
    });
    expect(seen).toBeGreaterThan(4);
  }, LONG);

  it('rides round the Lead and Moxie wherever they are standing', () => {
    const sim = busy(5);
    // In the run-out by the chair, where every line comes home.
    const base = nearestPass(sim, 300);
    expect(base.lead).toBeGreaterThan(SPACING.close);
    expect(base.moxie).toBeGreaterThan(SPACING.close);

    // And stopped in the middle of the busiest run on the mountain.
    toChair(sim);
    chair(sim);
    parkOnHomeward(sim);
    const laps = sim.brains.map((b) => b.laps);
    const run = nearestPass(sim, 400);
    expect(run.lead).toBeGreaterThan(SPACING.close);
    expect(run.moxie).toBeGreaterThan(SPACING.close);
    // Nobody is stuck behind them: the whole crowd keeps lapping.
    expect(sim.brains.every((b, id) => b.laps > laps[id])).toBe(true);
    expect(publicAboard(sim).length).toBeGreaterThan(0);
  }, LONG);

  it('eases off behind a slower rider instead of riding through them', () => {
    const sim = busy(5);
    let close = 0;
    let frames = 0;
    wait(sim, 600, () => {
      const riding = sim.state.guests.filter((g) => g.state === 'skiing');
      frames++;
      for (let a = 0; a < riding.length; a++) {
        for (let b = a + 1; b < riding.length; b++) if (dist(riding[a].pos, riding[b].pos) < 6) close++;
      }
    });
    // Lines cross, so riders pass near each other; none sits on top of another.
    expect(close / frames).toBeLessThan(0.002);
  }, LONG);
});
