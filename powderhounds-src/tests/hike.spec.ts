// Walk / Hike: skis or board carried, the slow way back up; and how the group and the route treat a climb.
import { describe, expect, it } from 'vitest';
import { dist } from '../src/sim/geometry';
import { PlaygroundSim } from '../src/sim/playground';
import { elevation, slopeAt } from '../src/sim/relief';
import { HIKE, RIDE, RIDE_RULES, hikeSpeed } from '../src/sim/riding';
import { HOURGLASS_SEED, PLAYGROUND_SEED, TOUR_SEED } from '../src/sim/scenario';
import { TOUR } from '../src/sim/tour';
import type { SimEvent } from '../src/sim/types';
import { gatherAndGo, moveUntil, rideLine, startTour, tourOf } from './tour';

const DT = 1 / 30;
const height = (p: { x: number; y: number }): number => elevation(p.x, p.y);

function playground(kind: 'ski' | 'board'): PlaygroundSim {
  const sim = new PlaygroundSim(PLAYGROUND_SEED);
  sim.goStation('groomed');
  sim.setGear(kind);
  return sim;
}

/** Hold the stick straight up the hill from wherever the rider is, for some seconds. */
function pushUphill(sim: PlaygroundSim, seconds: number, each?: () => void): void {
  for (let i = 0; i < seconds / DT; i++) {
    const fall = slopeAt(sim.state.player.pos).fall;
    sim.setMoveInput({ x: -fall.x, y: -fall.y });
    sim.step(DT);
    each?.();
  }
}

function pushDownhill(sim: PlaygroundSim, seconds: number): void {
  for (let i = 0; i < seconds / DT; i++) {
    sim.setMoveInput(slopeAt(sim.state.player.pos).fall);
    sim.step(DT);
  }
}

describe.each(['ski', 'board'] as const)('Walk / Hike on %s', (kind) => {
  it('holding uphill spends the momentum and then goes nowhere', () => {
    const sim = playground(kind);
    pushDownhill(sim, 2.5);
    const carried = sim.state.player.ride!.speed;
    expect(carried).toBeGreaterThan(60);
    const turned = height(sim.state.player.pos);
    let top = turned;
    pushUphill(sim, 8, () => (top = Math.max(top, height(sim.state.player.pos))));
    const ride = sim.state.player.ride!;
    // A little way back up on what was carried, then a stop: no amount of holding the key climbs the hill.
    expect(ride.speed).toBeLessThan(1);
    expect(ride.stalled).toBeGreaterThan(RIDE_RULES.stallFor);
    const stopped = { ...sim.state.player.pos };
    pushUphill(sim, 6);
    expect(dist(sim.state.player.pos, stopped)).toBeLessThan(2);
    expect(top - turned).toBeLessThan(40);
  });

  it('stepping out is a choice, made from a standstill, and walking climbs slowly', () => {
    const sim = playground(kind);
    pushDownhill(sim, 2);
    // Not at speed.
    expect(sim.checkHike()).toMatch(/Stop/);
    expect(sim.toggleHiking().ok).toBe(false);
    pushUphill(sim, 8);
    expect(sim.checkHike()).toBeNull();
    const events: SimEvent[] = [];
    expect(sim.toggleHiking().ok).toBe(true);
    events.push(...sim.drainEvents());
    expect(events.some((e) => e.kind === 'ride' && e.cue === 'hike')).toBe(true);
    const p = sim.state.player;
    expect(p.hike).not.toBeNull();
    expect(p.mode).toBe('foot');
    expect(p.ride).toBeNull();

    const from = { ...p.pos };
    const low = height(from);
    pushUphill(sim, 6);
    const climbed = dist(p.pos, from);
    expect(height(p.pos)).toBeGreaterThan(low + 4);
    // Much slower than riding, and slower than walking on the flat.
    expect(p.hike!.speed).toBeGreaterThan(4);
    expect(p.hike!.speed).toBeLessThan(HIKE.flat * 0.75);
    expect(p.hike!.speed).toBeLessThan(RIDE[kind].down * 0.3);
    expect(p.hike!.grade).toBeLessThan(-0.1);
    expect(p.hike!.effort).toBeGreaterThan(0.2);
    expect(climbed).toBeGreaterThan(30);

    // Clipping back in is always allowed, and the hill takes over again.
    expect(sim.toggleHiking().ok).toBe(true);
    expect(sim.drainEvents().some((e) => e.kind === 'ride' && e.cue === 'clip-in')).toBe(true);
    expect(p.hike).toBeNull();
    expect(p.mode).toBe('ski');
    expect(p.ride!.speed).toBe(0);
    pushDownhill(sim, 2);
    expect(p.ride!.speed).toBeGreaterThan(50);
  });

  it('a new station puts the rider back on their gear', () => {
    const sim = playground(kind);
    expect(sim.toggleHiking().ok).toBe(true);
    expect(sim.goStation('powder').ok).toBe(true);
    expect(sim.state.player.hike).toBeNull();
    expect(sim.state.player.mode).toBe('ski');
    expect(sim.state.player.ride).not.toBeNull();
  });
});

describe('walking speeds', () => {
  it('the steeper the climb and the deeper the snow, the slower the walk', () => {
    expect(hikeSpeed(0, 'groomed')).toBe(HIKE.flat);
    expect(hikeSpeed(-0.2, 'groomed')).toBeLessThan(hikeSpeed(-0.05, 'groomed'));
    expect(hikeSpeed(-0.5, 'groomed')).toBeLessThan(hikeSpeed(-0.2, 'groomed') * 0.75);
    expect(hikeSpeed(-0.3, 'deep')).toBeLessThan(hikeSpeed(-0.3, 'powder'));
    expect(hikeSpeed(-0.3, 'powder')).toBeLessThan(hikeSpeed(-0.3, 'groomed'));
    // Walking down is no faster than walking on the flat: it is not a way to ride.
    expect(hikeSpeed(0.4, 'groomed')).toBeLessThan(HIKE.flat);
  });
});

describe('the group on a climb', () => {
  it('guests walk the climb to the Kestrel entrance and gain height no faster than a walk', { timeout: 30000 }, () => {
    const run = startTour(TOUR_SEED);
    const { sim } = run;
    const t = tourOf(sim);
    const entrance = t.route.find((p) => p.name === 'Kestrel entrance')!;
    const last = sim.state.guests.map((g) => ({ ...g.pos }));
    const walkedFor = sim.state.guests.map(() => 0);
    const walkedOver = sim.state.guests.map(() => 0);
    const gained = sim.state.guests.map(() => 0);
    let climbing = 0;
    rideLine(run, {}, () => {
      sim.state.guests.forEach((g, i) => {
        const rise = height(g.pos) - height(last[i]);
        const moved = dist(g.pos, last[i]);
        last[i] = { ...g.pos };
        if (!g.hiking || moved < 0.01) return;
        walkedFor[i] += run.pilot.dt;
        walkedOver[i] += moved;
        gained[i] += rise;
      });
      climbing = Math.max(climbing, t.climbing);
      return entrance.reached;
    });
    expect(entrance.reached).toBe(true);
    expect(climbing).toBeGreaterThan(3);
    // Most of the file walked it, uphill, and at a walk: nobody is carried up the hill behind the Lead.
    expect(walkedFor.filter((s) => s > 4).length).toBeGreaterThan(3);
    expect(gained.reduce((a, b) => a + b, 0)).toBeGreaterThan(10);
    sim.state.guests.forEach((g, i) => {
      if (walkedFor[i] > 0.5) expect(walkedOver[i] / walkedFor[i], t.guests[i].name).toBeLessThan(HIKE.flat * TOUR.hike.pace[1]);
      expect(g.state).not.toBe('away');
    });
    // Walking a climb is not falling behind.
    expect(t.warnings.filter((w) => w.kind === 'lagging')).toEqual([]);
  });

  it('a line followed for the Lead gathers the group over the top before dropping in', { timeout: 30000 }, () => {
    const run = startTour(TOUR_SEED);
    const { sim } = run;
    const t = tourOf(sim);
    const runout = t.route.find((p) => p.name === 'Kestrel runout')!;
    let crested = false;
    let worst = 0;
    rideLine(run, {}, () => {
      crested ||= t.crest;
      if (t.order === 'follow' && !sim.state.player.hike && t.climbing === 0) worst = Math.max(worst, t.spread);
      return runout.reached;
    });
    expect(crested).toBe(true);
    expect(t.crest).toBe(false);
    expect(worst).toBeLessThan(TOUR.firstGap + TOUR.gap * t.guests.length + 420);
    expect(t.stats.strungOutSeconds).toBeLessThan(1);
  });
});

describe('a climb that tops out by a regroup point', () => {
  it('gathers the group once, at the regroup point, and the point is counted', { timeout: 60000 }, () => {
    // Cache Road rises to Tower Three: the Lead walks up to it with the group still on the climb behind.
    const run = startTour(TOUR_SEED);
    const { sim } = run;
    const t = tourOf(sim);
    const tower = t.route.find((p) => p.name === 'Tower Three')!;
    const after = t.route.find((p) => p.name === 'Lower Cache Road')!;
    const crestHolds: { near: number }[] = [];
    let was = false;
    rideLine(run, {}, () => {
      if (t.crest && !was) {
        const next = t.route.find((p) => !p.reached);
        crestHolds.push({ near: next && next.regroup ? dist(sim.state.player.pos, next.pos) : Infinity });
      }
      was = t.crest;
      return after.reached;
    });
    expect(tower.reached).toBe(true);
    expect(t.stats.regroupsGathered).toContain('Tower Three');
    expect(t.stats.regroupsSkipped).not.toContain('Tower Three');
    // No gathering at the top of a climb with the marked place for it a short ride on.
    for (const h of crestHolds) expect(h.near).toBeGreaterThanOrEqual(TOUR.crestSkip);
  });

  it('a group already gathering for the Lead at the top of a climb gathers at a regroup point reached meanwhile', () => {
    const run = startTour(TOUR_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    const entrance = t.route.findIndex((p) => p.name === 'Kestrel entrance');
    // A hold made on the Lead's behalf, as at the top of a climb, with the Lead walking on up the marked line.
    expect(sim.hold().ok).toBe(true);
    expect(t.hold?.name).not.toBe('Kestrel entrance');
    let named = '';
    for (let i = 1; i <= entrance && named === ''; i++) {
      const point = t.route[i];
      for (let n = 0; n < 120 / pilot.dt && !point.reached; n++) {
        const pos = sim.state.player.pos;
        sim.strideToward(point.pos, false);
        t.crest = true;
        sim.setMoveInput({ x: point.pos.x - pos.x, y: point.pos.y - pos.y });
        pilot.run(pilot.dt);
        if (t.route[entrance].reached) {
          named = t.hold?.name ?? '';
          break;
        }
      }
    }
    sim.setMoveInput({ x: 0, y: 0 });
    expect(t.route[entrance].reached).toBe(true);
    expect(t.order).toBe('hold');
    expect(named).toBe('Kestrel entrance');
    expect(t.crest).toBe(false);
  });
});

describe('route guidance', () => {
  it('names the next marker, and says when it is uphill or behind', { timeout: 30000 }, () => {
    const run = startTour(TOUR_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    pilot.run(0.2);
    const nav = t.nav!;
    expect(nav).not.toBeNull();
    expect(nav.name).toBe(t.route.find((p) => !p.reached)!.name);
    // The first leg of this tour climbs from the lift to the entrance.
    expect(nav.uphill).toBe(true);
    expect(nav.grade).toBeLessThan(0);
    expect(nav.behind).toBe(false);
  });

  it('a marker is reached by riding past it, not only by touching it', { timeout: 30000 }, () => {
    const run = startTour(HOURGLASS_SEED, { preset: 'rope-gate' });
    const { sim, pilot } = run;
    const t = tourOf(sim);
    rideLine(run, {}, () => t.route[2].reached);
    gatherIfHeld();
    // Ride a line well to one side of the next plain marker, toward the one after it.
    const next = t.route.findIndex((p) => !p.reached && !p.regroup);
    expect(next).toBeGreaterThan(0);
    const beyond = t.route[next + 1];
    const marker = t.route[next];
    let closest = Infinity;
    moveUntil(run, beyond.pos, 40, () => {
      closest = Math.min(closest, dist(sim.state.player.pos, marker.pos));
      return marker.reached || sim.state.phase !== 'tour';
    });
    pilot.run(0.1);
    expect(marker.reached).toBe(true);
    expect(t.offRoute).toBe(false);

    function gatherIfHeld(): void {
      if (t.order === 'hold') gatherAndGo(run);
    }
  });

  it('riding past a regroup point is warned about, and hiking back up to it puts the tour right', { timeout: 30000 }, () => {
    const run = startTour(TOUR_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    const runout = t.route.find((p) => p.name === 'Kestrel runout')!;
    const cache = t.route.find((p) => p.name === 'Timberline Cache')!;
    rideLine(run, {}, () => runout.reached);
    if (t.order === 'hold') gatherAndGo(run);
    // Straight down the fall line from here, whatever the marked line does.
    let warned = false;
    for (let i = 0; i < 7 / pilot.dt && sim.state.phase === 'tour'; i++) {
      sim.setMoveInput(slopeAt(sim.state.player.pos).fall);
      pilot.run(pilot.dt);
      warned ||= !!t.nav?.warn;
    }
    sim.setMoveInput({ x: 0, y: 0 });
    pilot.run(1.5);
    expect(warned).toBe(true);
    expect(cache.reached).toBe(false);
    const nav = t.nav!;
    expect(nav.name).toBe('Timberline Cache');
    expect(nav.uphill).toBe(true);
    // A regroup point is not skipped: there is no riding round it, only the walk back up.
    expect(nav.rejoin).toBeNull();

    const low = height(sim.state.player.pos);
    let hiked = false;
    let jump = 0;
    let last = { ...sim.state.player.pos };
    moveUntil(run, cache.pos, 30, () => {
      hiked ||= sim.state.player.hike !== null;
      jump = Math.max(jump, dist(last, sim.state.player.pos));
      last = { ...sim.state.player.pos };
      return cache.reached;
    });
    expect(hiked).toBe(true);
    expect(cache.reached).toBe(true);
    expect(height(sim.state.player.pos)).toBeGreaterThan(low + 10);
    // Walked every step of it: nobody is moved.
    expect(jump).toBeLessThan(6);
    expect(sim.state.phase).toBe('tour');
  });

  it('a plain marker left above can be rejoined further down the line, over open snow', { timeout: 30000 }, () => {
    const run = startTour(TOUR_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    rideLine(run, {}, () => t.route[7].reached);
    if (t.order === 'hold') gatherAndGo(run);
    let rejoin: { pos: { x: number; y: number }; name: string } | null = null;
    // Down the fall line, edging a touch east of it, away from where the line bends back west: the next marker is
    // left above the Lead rather than grazed at the edge of its reach, whatever the exact speed down the pitch.
    for (let i = 0; i < 10 / pilot.dt && sim.state.phase === 'tour' && !rejoin; i++) {
      const fall = slopeAt(sim.state.player.pos).fall;
      const steer = { x: fall.x + fall.y * 0.08, y: fall.y - fall.x * 0.08 };
      sim.setMoveInput({ x: steer.x / Math.hypot(steer.x, steer.y), y: steer.y / Math.hypot(steer.x, steer.y) });
      pilot.run(pilot.dt);
      if (t.nav?.rejoin) rejoin = t.nav.rejoin;
    }
    expect(rejoin).not.toBeNull();
    // Downhill of the Lead: somewhere to ride to, not to climb to.
    expect(height(rejoin!.pos)).toBeLessThan(height(sim.state.player.pos));
    const at = t.route.find((p) => p.name === rejoin!.name)!;
    let hiked = false;
    const watch = (): boolean => {
      hiked ||= sim.state.player.hike !== null;
      return at.reached || sim.state.phase !== 'tour';
    };
    moveUntil(run, rejoin!.pos, 30, watch);
    // Back on the marked line below the marker that was missed, and the line rides on from there.
    expect(t.offRoute).toBe(false);
    rideLine(run, {}, watch);
    expect(at.reached).toBe(true);
    expect(hiked).toBe(false);
    expect(sim.state.phase).toBe('tour');
  });
});
