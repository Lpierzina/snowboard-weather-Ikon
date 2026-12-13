// Moxie's Day Off as a player plays it, for the tests that need her down in the timber: onto the aircraft, up to the
// summit, and hunting squirrels down the Timber Ghost line with her stick, sprint and nose.
import { expect } from 'vitest';
import type { Vec } from '../src/sim/geometry';
import { closestPointOnPolyline, dist, normalize, pointAlong, sub } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { wayAround } from '../src/sim/obstacles';
import { withRegion } from '../src/sim/region';
import { HELI_MOXIE_SEED } from '../src/sim/scenario';
import { known } from '../src/sim/squirrels';
import { WILD_ROUTES, WILD_TERRAIN } from '../src/sim/wild-mountain';
import { stepFor } from './heli-drive';

export const FRAME = 1 / 60;
const LINE = WILD_ROUTES['timber-ghost'].line;

/** Moxie runs to the aircraft, which loads them both. */
export function loadUp(sim: HeliDropSim): void {
  const s = sim.state;
  for (let t = 0; t < 40 && sim.hd.stage === 'helipad'; t += FRAME) {
    sim.setDogInput({ ...normalize(sub(sim.hd.heli.pos, s.moxie.pos)) });
    sim.step(FRAME);
  }
  sim.setDogInput({ x: 0, y: 0 });
}

/** From the board to the bench at the summit, with the clock about to start. */
export function toDescent(seed = HELI_MOXIE_SEED): HeliDropSim {
  const sim = new HeliDropSim(seed);
  loadUp(sim);
  expect(sim.hd.stage).toBe('flight-out');
  expect(stepFor(sim, 500, () => sim.hd.stage === 'descent')).toBe(true);
  return sim;
}

/**
 * Moxie as a player plays her: at the nearest squirrel she knows of, round the trees, sprinting when she is close,
 * nose down over one that has gone under the snow; by scent when she can see none, and down the Lead's line when
 * there is nothing on the air. A squirrel she cannot get to is left for another. Returns when the run is over.
 */
export function huntAsMoxie(sim: HeliDropSim, opts: { until?: () => boolean; seconds?: number; each?: () => void } = {}): void {
  const s = sim.state;
  const hd = sim.hd;
  const hunt = hd.hunt!;
  let target: number | null = null;
  let mark = { ...s.moxie.pos };
  let markAt = hunt.seconds;
  let detour = 0;
  let backOut = 0;
  let heading: Vec = { x: 0, y: 1 };
  const skip = new Map<number, number>();
  for (let t = 0; t < (opts.seconds ?? 420) && (hd.stage === 'descent' || hd.stage === 'pickup') && s.control.owner === 'moxie'; t += FRAME) {
    if (opts.until?.()) break;
    const m = s.moxie;
    const now = hunt.seconds;
    if (now - markAt > 1.5) {
      if (dist(mark, m.pos) < 12 && detour <= now) {
        // Wedged against a trunk or a fallen log: back out the way she came before going round.
        backOut = now + 1.2;
        detour = now + 6;
        if (target !== null) skip.set(target, now + 25);
        if (hunt.scent.id !== null) skip.set(hunt.scent.id, now + 25);
        target = null;
      }
      mark = { ...m.pos };
      markAt = now;
    }
    const cur = target !== null ? hunt.squirrels[target] : null;
    if (cur && (cur.mode === 'treed' || (!known(cur) && cur.mode !== 'tunnel'))) target = null;
    if (target === null && detour <= now) {
      let best = Infinity;
      for (const q of hunt.squirrels) {
        if (q.mode === 'treed' || q.mode === 'climb' || q.seenByMoxie > 1 || (skip.get(q.id) ?? 0) > now) continue;
        const d = dist(q.pos, m.pos);
        if (d < best) {
          best = d;
          target = q.id;
        }
      }
    }
    const q = target !== null ? hunt.squirrels[target] : null;
    let to: Vec | null = q ? (q.mode === 'tunnel' ? (hunt.scent.under && hunt.scent.id === q.id ? q.pos : q.lastSeen ?? q.pos) : q.pos) : null;
    const focus = !!q && q.mode === 'tunnel' && dist(m.pos, q.lastSeen ?? q.pos) < 120;
    if (!to && detour <= now && hunt.scent.toward && (skip.get(hunt.scent.id ?? -1) ?? 0) <= now) to = { x: m.pos.x + hunt.scent.toward.x * 100, y: m.pos.y + hunt.scent.toward.y * 100 };
    if (!to && detour > now) to = { x: m.pos.x + (Math.floor(detour) % 2 ? 30 : -30), y: m.pos.y + 100 };
    if (!to) to = pointAlong(LINE, closestPointOnPolyline(m.pos, LINE).along + 200);
    const goal = to;
    const around = withRegion(WILD_TERRAIN, () => wayAround(m.pos, goal, 3.5));
    const dir = backOut > now ? { x: -heading.x, y: -heading.y } : normalize(sub(around, m.pos));
    if (backOut <= now && Math.hypot(dir.x, dir.y) > 0.5) heading = dir;
    sim.setDogInput({ x: dir.x, y: dir.y, sprint: !focus && !!q && dist(m.pos, q.pos) < 160, focus: focus && backOut <= now });
    sim.step(FRAME);
    opts.each?.();
  }
  sim.setDogInput({ x: 0, y: 0 });
}
