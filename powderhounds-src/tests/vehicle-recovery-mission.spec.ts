import { describe, expect, it } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import { dist } from '../src/sim/geometry';
import { MissionSim, TUNING } from '../src/sim/mission';
import { isSnowmobileDeepStuck } from '../src/sim/snowmobile';

function parkedInPowder() {
  const sim = new MissionSim('STORMLINE-0412');
  sim.markZone('north-bowl');
  sim.decideSnowcat(false);
  expect(sim.headOut().ok).toBe(true);
  const pilot = new Autopilot(sim);
  const { snowmobile: sled, player } = sim.state;
  const shoulder = { x: 1039.659021350315, y: 3891.219542581199 };
  const heading = -1.2220253232109735;
  sled.pos = player.pos = shoulder;
  sled.facing = player.facing = { x: Math.cos(heading), y: Math.sin(heading) };
  expect(sim.snow.surfaceAt(shoulder)).toBe('deep');
  expect(pilot.mount()).toBe(true);
  sim.setSnowmobileControls({ throttle: 1, brake: 0, steer: 0 });
  expect(pilot.runUntil(() => sled.motion?.status === 'bogged', 9)).toBe(true);
  sim.setSnowmobileControls(null);
  const motion = sled.motion!;
  expect(isSnowmobileDeepStuck(motion)).toBe(true);
  return { sim, pilot, sled, motion, player };
}

describe('patrol vehicle recovery', () => {
  it('dispatches the existing Tomas and puts the actual stuck sled back on Cache Road', () => {
    const { sim, pilot, sled, player, motion } = parkedInPowder();
    const { tomas } = sim.state;
    const origin = { ...sled.pos };
    const post = tomas.post;
    expect(sim.callTomasRecovery()).toEqual({ ok: true });
    expect(sim.callTomasRecovery().ok).toBe(false);
    const tow = sled.recovery!;
    expect(tow.plan.drop.trail).toBe('Cache Road');
    expect(tow.tug).not.toBe(tow.sled);
    expect(tomas.state).toBe('vehicle-recovery');
    expect(pilot.runUntil(() => tow.rope.hitched, 60)).toBe(true);
    expect(dist(tomas.pos, sled.pos)).toBeGreaterThan(100);
    expect(sim.interact().ok).toBe(false); // The Lead can't dismount from under a tensioned strap.
    sim.setSnowmobileControls({ throttle: 1, brake: 0, steer: -1 });
    let previous = sled.pos;
    for (let i = 0; i < 300 && sled.recovery; i++) {
      sim.step(1 / 30);
      expect(dist(previous, sled.pos)).toBeLessThan(12);
      expect(player.pos).toEqual(sled.pos);
      previous = sled.pos;
    }
    expect(sled.recovery).toBeUndefined();
    expect(tow.rope.hitched).toBe(false);
    expect(sled.pos).toEqual(tow.plan.drop.pos);
    expect(sled.motion).toBe(motion);
    expect(motion?.status).toBe('riding');
    expect(dist(sled.pos, origin)).toBeGreaterThan(20);
    expect(sim.snow.surfaceAt(sled.pos)).toBe('groomed');
    expect(tomas.post).toBe(post);
    expect(tomas.state).toBe('traveling');
    expect(sim.state.facts.deliveredAt).toBeNull();
    sim.setSnowmobileControls({ throttle: .7, brake: 0, steer: 0 });
    expect(pilot.runUntil(() => (sled.motion?.speed ?? 0) > 10, 4)).toBe(true);
    sim.setSnowmobileControls(null);
    expect(pilot.runUntil(() => tomas.state === 'posted', 60)).toBe(true);
    expect(tomas.post).toBe(post);
  });

  it('uses the dedicated shovel beside the track without moving the snowmobile or touching a rescue dig', () => {
    const { sim, pilot, sled, motion, player } = parkedInPowder();
    const before = { ...sled.pos };
    const dig = sim.state.search.digProgress;
    expect(sim.recoverSnowmobile().ok).toBe(false);
    expect(sim.currentInteraction()?.id).toBe('dismount');
    expect(sim.interact().ok).toBe(true);
    expect(player.mode).toBe('foot');
    expect(sled.motion).toBe(motion);
    expect(sim.currentInteraction()?.id).toBe('take-recovery-shovel');
    expect(sim.interact().ok).toBe(true);
    const work = sled.shovelTarget!;
    expect(dist(work, before)).toBeLessThan(TUNING.mountRange);
    expect(sim.interact().ok).toBe(false); // The shovel is selected; the Lead isn't yet at the track.
    sim.setMoveTarget(work);
    expect(pilot.runUntil(() => dist(player.pos, work) < 10, 4)).toBe(true);
    expect(sim.currentInteraction()?.id).toBe('shovel-snowmobile');
    expect(sim.interact().ok).toBe(true);
    pilot.run(.55);
    expect(player.channel?.elapsed).toBeGreaterThan(.4);
    expect(isSnowmobileDeepStuck(motion)).toBe(true);
    sim.setMoveInput({ x: 1, y: 0 });
    pilot.run(.03);
    sim.setMoveInput({ x: 0, y: 0 });
    expect(player.channel).toBeNull();
    expect(isSnowmobileDeepStuck(motion)).toBe(true);
    expect(sim.interact().ok).toBe(true);
    pilot.run(TUNING.recoveryShovelSeconds + .12);
    expect(motion.status).toBe('riding');
    expect(motion.firm).toBeGreaterThan(1);
    expect(sled.shovelTarget).toBeUndefined();
    expect(sled.pos).toEqual(before);
    expect(sled.motion).toBe(motion);
    expect(sim.state.search.digProgress).toBe(dig);
    expect(sim.drainEvents().filter((event) => event.kind === 'snowmobile' && event.cue === 'shovel').length).toBeGreaterThan(5);
    expect(sim.currentInteraction()?.id).toBe('mount');
    expect(sim.interact().ok).toBe(true);
    expect(player.mode).toBe('snowmobile');
  });

  it('does not reassign Tomas from victim assistance to the vehicle', () => {
    const { sim, motion } = parkedInPowder();
    sim.state.tomas.state = 'on-scene';
    const assignment = structuredClone(sim.state.tomas);
    expect(sim.checkCallTomasRecovery()).toBe('Tomas Unavailable — Rescue in Progress');
    expect(sim.callTomasRecovery().ok).toBe(false);
    expect(sim.state.tomas).toEqual(assignment);
    expect(isSnowmobileDeepStuck(motion)).toBe(true);
  });

  it('lets a new rescue dispatch take priority over an outstanding tow request', () => {
    const { sim, pilot, sled, motion, player } = parkedInPowder();
    const origin = { ...sled.pos };
    expect(sim.callTomasRecovery().ok).toBe(true);
    expect(sim.state.tomas.state).toBe('vehicle-recovery');
    expect(sim.reportTerrainSet().ok).toBe(true);
    expect(pilot.runUntil(() => sim.state.phase === 'incident', TUNING.stormSeconds + 1)).toBe(true);
    expect(sled.recovery).toBeUndefined();
    expect(sled.pos).toEqual(origin);
    expect(sled.motion).toBe(motion);
    expect(player.mode).toBe('snowmobile');
    expect(sim.state.tomas.state).toBe('responding');
    expect(sim.state.incident).not.toBeNull();
    expect(sim.state.radio.some((message) => message.text.includes('Dispatch needs me on the rescue'))).toBe(true);
  });
});
