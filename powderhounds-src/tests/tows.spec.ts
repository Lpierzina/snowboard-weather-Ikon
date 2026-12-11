// Kestrel Tow and Boulder Tow as the maps and the field view show them: drawn from the lift network's own definitions,
// found under the pointer, and named with a state the same rules decide as decide boarding.

import { describe, expect, it } from 'vitest';
import { TOW, TOW_IDS, TOW_LINES, towEnds, towHeading, towNear } from '../src/game/tow-geometry';
import { closestPointOnPolyline, dist, pointAlong } from '../src/sim/geometry';
import type { LiftOperation } from '../src/sim/lifts';
import { LIFTS, liftAccepting, liftStatusWord } from '../src/sim/lifts';
import { LANDMARKS } from '../src/sim/resort';
import { TOUR_SEED } from '../src/sim/scenario';
import { DayOffSim } from '../src/sim/day-off';
import { MissionSim } from '../src/sim/mission';

describe('the tows’ geometry', () => {
  it('is exactly the two surface lifts the network defines, at the coordinates it defines', () => {
    expect(TOW_IDS).toEqual(['kestrel-tow', 'boulder-tow']);
    for (const line of TOW_LINES) {
      const def = LIFTS[line.id];
      expect(def.kind).toBe('tow');
      expect(line.def).toBe(def);
      // The rope going up runs over every point of the tow line, with a wheel just past each end.
      for (const p of def.path) expect(closestPointOnPolyline(p, line.up).distance).toBeLessThan(1e-6);
      expect(dist(line.up[0], def.path[0])).toBeCloseTo(TOW.tail, 6);
      expect(dist(line.up[line.up.length - 1], def.path[def.path.length - 1])).toBeCloseTo(TOW.tail, 6);
      // The returning rope stays the same distance from it, on one side, the whole way.
      for (let d = 0; d <= line.upLength; d += 10) {
        expect(closestPointOnPolyline(pointAlong(line.up, d), line.down).distance).toBeGreaterThan(TOW.arm * 2 - 1);
      }
      expect(line.hangers[0].wheel).toBe(true);
      expect(line.hangers[line.hangers.length - 1].wheel).toBe(true);
    }
  });

  it('loads where the network boards riders and unloads at the named place at the top', () => {
    expect(towEnds(LIFTS['kestrel-tow'])).toEqual({ load: LIFTS['kestrel-tow'].base, unload: LANDMARKS['kestrel-notch'].pos });
    expect(towEnds(LIFTS['boulder-tow'])).toEqual({ load: LIFTS['boulder-tow'].base, unload: LANDMARKS['bowl-shoulder'].pos });
    for (const id of TOW_IDS) {
      const def = LIFTS[id];
      // Pulled up the line from the bottom: the heading at the start points from the load toward the next corner.
      const h = towHeading(def, 0);
      const toward = { x: def.path[1].x - def.path[0].x, y: def.path[1].y - def.path[0].y };
      expect(h.x * toward.x + h.y * toward.y).toBeGreaterThan(0);
    }
  });
});

describe('finding a tow under the pointer', () => {
  it('finds each tow along its own line and nothing away from both', () => {
    for (const id of TOW_IDS) {
      const def = LIFTS[id];
      for (const share of [0.05, 0.5, 0.95]) expect(towNear(pointAlong(def.path, def.length * share), 12)).toBe(id);
    }
    expect(towNear(LANDMARKS['base-lodge'].pos, 12)).toBeNull();
    expect(towNear(LIFTS['summit-express'].top, 12)).toBeNull();
  });

  it('measures where the line is seen, so a squeezed map still finds it at its own scale', () => {
    const mid = pointAlong(LIFTS['kestrel-tow'].path, LIFTS['kestrel-tow'].length / 2);
    const squeeze = (p: { x: number; y: number }) => ({ x: p.x * 0.25, y: p.y * 0.25 });
    expect(towNear(squeeze(mid), 6, squeeze)).toBe('kestrel-tow');
    expect(towNear(squeeze({ x: mid.x + 200, y: mid.y }), 6, squeeze)).toBeNull();
  });
});

describe('a tow’s state, in words', () => {
  const op = (status: LiftOperation['status']): LiftOperation => ({ ...new MissionSim(TOUR_SEED).state.lifts['kestrel-tow'], status });

  it('says Operating exactly when the tow takes riders, and what has stopped it otherwise', () => {
    expect(liftStatusWord(op('ready'))).toBe('Operating');
    expect(liftStatusWord(op('running'))).toBe('Operating');
    expect(liftStatusWord(op('closing'))).toBe('Closing');
    expect(liftStatusWord(op('suspended'))).toBe('On hold');
    expect(liftStatusWord(op('closed'))).toBe('Closed');
    expect(liftStatusWord(op('out-of-service'))).toBe('Out of service');
    for (const status of ['ready', 'running', 'closing', 'suspended', 'closed', 'out-of-service'] as const) {
      expect(liftStatusWord(op(status)) === 'Operating').toBe(liftAccepting(op(status)));
    }
  });

  it('reads the live First Tracks day: both tows are named with a state from the first frame', () => {
    const sim = new DayOffSim();
    for (const id of TOW_IDS) expect(['Operating', 'Closing', 'On hold', 'Closed', 'Out of service']).toContain(liftStatusWord(sim.state.lifts[id]));
  });
});
