// For the Titan tests: where someone on the snow beside the helicopter would be in its way, as the picture draws it.
// In the aircraft's own axes and units (x to the nose, y to its left, the door's side), as AIRCRAFT_CABIN has them.
import { AIRCRAFT_CABIN, cabinSection } from '../src/game/chase/aircraft';
import { BOARD_STEP, craftLocal } from '../src/game/chase/titan-shot';
import type { HeliDropSim } from '../src/sim/heli-drop';
import type { Vec } from '../src/sim/geometry';

const C = AIRCRAFT_CABIN;
const K = C.basket;
/** The basket's frame, and the skis and the board in it with their tips out past its front (chase/aircraft.ts). */
const BOXES = [
  { x0: K.x0, x1: K.x1, y0: K.y - K.half, y1: K.y + K.half },
  { x0: K.gear.x0, x1: K.gear.x1, y0: K.y - K.gear.wide, y1: K.y + K.gear.wide },
];
/** The skid tubes either side, from their back ends to where they turn up at the front (AircraftMesh.skids). */
const SKID = { y: 17, x0: -28, x1: 46 };
/** Along the left skid, where the step up into the door is: a skid crossed anywhere else is walked through. */
export const DOOR_REACH = [BOARD_STEP.door[0] - BOARD_STEP.reach, BOARD_STEP.door[1] + BOARD_STEP.reach] as const;

/** In the way of the aircraft at `p`: in the basket or the skis in it (within `r`), or under the hull outside the door's gap. */
export function inTheWay(p: Vec, r = 3.5): 'basket' | 'hull' | null {
  if (BOXES.some((b) => Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1)) < r)) return 'basket';
  const inGap = p.x >= C.door.x0 && p.x <= C.door.x1 && p.y > 0;
  if (!inGap && p.x > -34 && p.x < 50 && Math.abs(p.y) < cabinSection(p.x)[0]) return 'hull';
  return null;
}

/** Where a step from `a` to `b` goes over a skid, if it does: which side (1 the left) and how far along. */
export function skidCrossing(a: Vec, b: Vec): { side: 1 | -1; x: number } | null {
  for (const side of [1, -1] as const) {
    const y = side * SKID.y;
    if ((a.y - y) * (b.y - y) >= 0) continue;
    const x = a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y);
    if (x > SKID.x0 && x < SKID.x1) return { side, x };
  }
  return null;
}

/** What is wrong with a step from `a` to `b` beside the aircraft: in its way, or over a skid away from the door's step. */
export function stepProblem(a: Vec, b: Vec): string | null {
  const way = inTheWay(b);
  if (way) return `${way} at ${b.x.toFixed(1)}, ${b.y.toFixed(1)}`;
  const over = skidCrossing(a, b);
  if (over && (over.side < 0 || over.x < DOOR_REACH[0] || over.x > DOOR_REACH[1])) return `over the ${over.side > 0 ? 'left' : 'right'} skid at ${over.x.toFixed(1)}`;
  return null;
}

/**
 * Watches Tomas, the Lead and Moxie on the snow beside the aircraft while it stands on it: call once a frame, after
 * the sim steps. Each problem found (see stepProblem) is kept, once per walker and kind.
 */
export function walkWatcher(sim: HeliDropSim): { look: () => void; problems: string[]; seen: number } {
  const last = new Map<string, Vec>();
  const out = { problems: [] as string[], seen: 0, look: () => {} };
  const kinds = new Set<string>();
  out.look = () => {
    const hd = sim.hd;
    const h = hd.heli;
    if (h.region !== hd.region || h.agl > 1) {
      last.clear();
      return;
    }
    const c = { x: h.pos.x, y: h.pos.y, heading: h.heading };
    const g = hd.guests[0];
    const walkers: [string, Vec, boolean][] = [
      ['Tomas', g.pos, g.mode === 'seated' || (g.mode === 'unloading' && g.seat !== null)],
      ['the Lead', sim.state.player.pos, hd.leadAboard],
      ['Moxie', sim.state.moxie.pos, hd.moxieAboard],
    ];
    for (const [who, pos, aboard] of walkers) {
      const at = craftLocal(c, pos.x, pos.y);
      // A step this long is someone put somewhere (in their seat, at the top of the line), not walking there.
      const from = last.get(who);
      const walked = from && Math.hypot(at.x - from.x, at.y - from.y) < 8 ? from : at;
      if (aboard || Math.hypot(at.x, at.y) > 160) {
        last.delete(who);
        continue;
      }
      out.seen++;
      const problem = stepProblem(walked, at);
      const kind = `${who}: ${problem?.split(' at ')[0]}`;
      if (problem && !kinds.has(kind)) {
        kinds.add(kind);
        out.problems.push(`${who}: ${problem}`);
      }
      last.set(who, at);
    }
  };
  return out;
}
