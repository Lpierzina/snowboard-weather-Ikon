import { describe, expect, it } from 'vitest';
import { nearestObstacle } from '../src/sim/obstacles';
import { HOURGLASS_SEED, TOUR_SEED } from '../src/sim/scenario';
import { TOUR } from '../src/sim/tour';
import { rideLine, startTour, tourOf } from './tour';

interface Sample {
  lean: number[];
  edges: number;
  metres: number;
  offLine: number;
  moving: number;
  trunk: number;
}

/** Ride a tour's line with the group behind, and note how each guest rode it. */
function watch(seed: string): { guests: ReturnType<typeof tourOf>['guests']; seen: Sample[]; worstSpread: number; phase: string } {
  const run = startTour(seed);
  const { sim } = run;
  const t = tourOf(sim);
  const seen: Sample[] = t.guests.map(() => ({ lean: [], edges: 0, metres: 0, offLine: 0, moving: 0, trunk: 0 }));
  const last = sim.state.guests.map((g) => ({ ...g.pos }));
  const trail: { x: number; y: number }[] = [];
  let worstSpread = 0;
  rideLine(run, {}, () => {
    const s = sim.state;
    if (s.phase !== 'tour') return false;
    trail.push({ ...s.player.pos });
    s.guests.forEach((g, i) => {
      const moved = Math.hypot(g.pos.x - last[i].x, g.pos.y - last[i].y);
      last[i] = { ...g.pos };
      if (g.state !== 'skiing' || t.guests[i].status !== 'with-group') return;
      const note = seen[i];
      note.metres += moved;
      note.moving++;
      note.lean.push(Math.abs(g.lean));
      note.edges = g.edge;
      if (nearestObstacle(g.pos, 0)) note.trunk++;
      // How far this guest is from anywhere the Lead has been.
      let off = Infinity;
      for (let k = Math.max(0, trail.length - 900); k < trail.length; k += 3) off = Math.min(off, Math.hypot(trail[k].x - g.pos.x, trail[k].y - g.pos.y));
      if (Number.isFinite(off)) note.offLine = Math.max(note.offLine, off);
    });
    // Guests walk where the ground will not carry them and close the distance once they are riding again: the
    // spread that counts is the one they ride at.
    if (t.order === 'follow' && t.climbing === 0 && t.closingUp === 0) worstSpread = Math.max(worstSpread, t.spread);
    return false;
  });
  return { guests: t.guests, seen, worstSpread, phase: sim.state.phase };
}

const top = (values: number[]): number => [...values].sort((a, b) => b - a)[Math.floor(values.length * 0.05)] ?? 0;

describe.each([
  ['Kestrel to the Cache', TOUR_SEED],
  ['The Hourglass Traverse', HOURGLASS_SEED],
])('group riding: %s', (_name, seed) => {
  const ride = watch(seed);

  it('every guest rides, and makes turns of their own', () => {
    for (const [i, note] of ride.seen.entries()) {
      expect(note.metres, ride.guests[i].name).toBeGreaterThan(800);
      expect(note.edges, ride.guests[i].name).toBeGreaterThan(8);
      // Their own line: off to one side of where the Lead went and then the other, not on the Lead's track.
      expect(note.offLine, ride.guests[i].name).toBeGreaterThan(6);
    }
  });

  it('no guest rides through a trunk or a boulder', () => {
    for (const [i, note] of ride.seen.entries()) expect(note.trunk, ride.guests[i].name).toBe(0);
  });

  it('strong riders tip further over than careful ones', () => {
    const strong = ride.guests.filter((g) => g.ability > 0.72);
    const careful = ride.guests.filter((g) => g.ability < 0.4);
    expect(strong.length).toBeGreaterThan(0);
    expect(careful.length).toBeGreaterThan(0);
    const deepest = (ids: typeof strong): number => Math.max(...ids.map((g) => top(ride.seen[g.id].lean)));
    expect(deepest(strong)).toBeGreaterThan(deepest(careful) + 0.15);
  });

  it('a snowboarder links fewer, longer turns than a skier over the same ground', () => {
    const rate = (kind: 'ski' | 'board'): number => {
      const of = ride.guests.filter((g) => g.kind === kind);
      return of.reduce((sum, g) => sum + ride.seen[g.id].edges / ride.seen[g.id].metres, 0) / of.length;
    };
    expect(rate('board')).toBeLessThan(rate('ski') * 0.85);
  });

  it('the group stays together behind the Lead', () => {
    expect(ride.worstSpread).toBeLessThan(TOUR.firstGap + TOUR.gap * ride.guests.length + 420);
  });
});
