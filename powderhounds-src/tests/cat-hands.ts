// Hands for the Snowcat Night in the tests: the scenario's own pilot at the sticks, and when a tree is down across the
// way, Tomas out with the chainsaw to each cut in turn and back in at the door. Not a spec: the specs share it.
import type { HeliDropSim } from '../src/sim/heli-drop';
import { catPilot, catSawPilot } from '../src/sim/snowcat-night';
import type { SnowcatWorld } from '../src/sim/snowcat-drive';

/** One step of hands. `pace` is the share of the pilot's throttle; `round` drives round a tree with a tip to get round. */
export function catHands(sim: HeliDropSim, world: SnowcatWorld, how: { pace?: number; round?: boolean } = {}): { blocked: boolean; sawing: boolean } {
  const c = sim.hd.cat;
  const s = sim.state;
  if (!c || c.scene) return { blocked: false, sawing: false };
  if (c.saw) {
    const p = catSawPilot(c, s.player.pos);
    sim.setMoveInput(p.move);
    if (p.act) sim.interact();
    return { blocked: false, sawing: true };
  }
  const m = s.cat.motion;
  if (s.player.mode !== 'snowcat' || !m || (c.leg !== 'up' && c.leg !== 'down')) return { blocked: false, sawing: false };
  const p = catPilot(c, m, world, { round: how.round });
  if (c.blade !== p.blade) sim.toggleCatBlade();
  sim.setSnowcatInput({ ...p.input, throttle: p.input.throttle * (how.pace ?? 1) });
  if (m.status === 'blocked') {
    sim.interact();
    return { blocked: true, sawing: false };
  }
  if (p.stop && Math.abs(m.speed) < 4) sim.interact();
  return { blocked: false, sawing: false };
}
