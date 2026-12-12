// A at a jump on the Wild Mountain is a trick off it, every time: the Lead checks their speed to one that lands it,
// is held on the lip, pops a powder mogul or a ledge, and throws the trick as they leave the snow; and the trick is
// drawn on the figure. Played through the sim as a player plays it, stick, brake and A, and nothing scripted.
import { describe, expect, it } from 'vitest';
import { trickPose } from '../src/game/characters/ride-motion';
import { riderJoints, type RiderFit, type RiderMotionFit } from '../src/game/characters/rider-art';
import { add, closestPointOnPolyline, dist, normalize, pointAlong, polylineLength, rotate, scale, sub, type Vec } from '../src/sim/geometry';
import { HeliDropSim, checkTo, trickSpeed, trickThatFits } from '../src/sim/heli-drop';
import { CLEAN_IMPACT, EXPERT, forecastFlight, isDrop } from '../src/sim/heli-freeride';
import { TOMAS_LINES } from '../src/sim/heli-tomas';
import { featureById, featureCoordinates, type NaturalFeature } from '../src/sim/natural-features';
import { withRegion } from '../src/sim/region';
import { POP_SPEED, launchKick } from '../src/sim/ride-air';
import { RIDE_RULES } from '../src/sim/riding';
import { HELI_TOMAS_SEED } from '../src/sim/scenario';
import { TRICKS, startTrick, type TrickId, type TrickState } from '../src/sim/tricks';
import { WILD_MOGULS, WILD_TERRAIN } from '../src/sim/wild-mountain';
import { expectOk, stepFor, walkTo } from './heli-drive';

const STEP = 1 / 60;
const wild = <T,>(fn: () => T): T => withRegion(WILD_TERRAIN, fn);

/** The helipad on a Tomas day to the top of his first line, the Lead on skis. */
function toDescent(seed = HELI_TOMAS_SEED): HeliDropSim {
  const sim = new HeliDropSim(seed);
  stepFor(sim, 3);
  walkTo(sim, sim.state.moxie.pos, 20);
  expectOk(sim.readyMoxie(), 'ready Moxie');
  sim.dismissExplanation();
  walkTo(sim, sim.hd.heli.pos, 40);
  expectOk(sim.takeBriefing(), 'briefing');
  sim.dismissExplanation();
  expectOk(sim.board(), 'board');
  sim.dismissExplanation();
  expect(stepFor(sim, 400, () => sim.hd.stage === 'descent')).toBe(true);
  return sim;
}

/** The Lead put `back` short of `f`'s lip, `side` off its middle, heading over it at `speed`. */
function setUp(sim: HeliDropSim, f: NaturalFeature, back: number, speed: number, side = 0): void {
  const across = { x: f.forward.y, y: -f.forward.x };
  const at = add(add(f.lip, scale(f.forward, -back)), scale(across, side));
  const p = sim.state.player;
  p.pos = { ...at };
  const ride = p.ride!;
  ride.pos = { ...at };
  ride.heading = Math.atan2(f.forward.y, f.forward.x);
  ride.speed = speed;
  ride.air = null;
  ride.trick = null;
}

interface Inside {
  trickQueued: { feature: string; limit: number | null; check: number } | null;
  /** What the Lead's riding adds to the player's input this step: the speed check's brake among it. */
  leadRideStyle(): { brake?: boolean };
}
const inside = (sim: HeliDropSim): Inside => sim as unknown as Inside;

/** Over `f` on the stick held `hold`, A when the HUD offers the trick off it: the takeoff, and the air after it. */
function rideOver(sim: HeliDropSim, f: NaturalFeature, hold: Vec, pressA: boolean, dt = STEP) {
  const s = sim.state;
  let pressed = false;
  let takeoff: { feature: string | null; speed: number; braking: boolean } | null = null;
  let trick: TrickId | null = null;
  let landing: string | null = null;
  let airtime = 0;
  for (let t = 0; t < 6 && !landing; t += dt) {
    sim.setMoveInput(hold);
    if (pressA && !pressed && /^Jump \+ trick/.test(sim.rideAHint() ?? '')) pressed = sim.requestRideA();
    const braking = !!inside(sim).leadRideStyle().brake;
    sim.step(dt);
    const ride = s.player.ride!;
    if (ride.air && !takeoff) takeoff = { feature: ride.air.feature, speed: ride.speed, braking };
    if (ride.air) airtime += dt;
    if (ride.trick) trick = ride.trick.id;
    if (takeoff && !ride.air) landing = ride.lastLanding;
    if (!takeoff && wild(() => featureCoordinates(f, ride.pos)).along > 12) break;
  }
  return { pressed, takeoff, trick, landing, airtime };
}

describe('the trick drawn on the figure', () => {
  const at = (id: TrickId, phase: TrickState['phase'], t: number, dir: -1 | 1 = 1): TrickState => ({ ...startTrick(id, dir, 3), phase, t });

  it('eases into the pose through the entry, holds it through the trick, eases out through the recovery, and is gone after', () => {
    expect(trickPose(null)).toBeNull();
    expect(trickPose(undefined)).toBeNull();
    const g = TRICKS.grab;
    expect(trickPose(at('grab', 'entry', 0))).toBeNull();
    const halfIn = trickPose(at('grab', 'entry', g.entry / 2))!.grab;
    expect(halfIn).toBeGreaterThan(0);
    expect(halfIn).toBeLessThan(1);
    expect(trickPose(at('grab', 'execution', 0.05))).toEqual({ grab: 1, spread: 0, tweak: 0, spin: 0 });
    const halfOut = trickPose(at('grab', 'recovery', g.recovery / 2))!.grab;
    expect(halfOut).toBeGreaterThan(0);
    expect(halfOut).toBeLessThan(1);
    expect(trickPose(at('grab', 'prep', 0))).toBeNull();
  });

  it('a grab, a spread, a tweak either way, a shifty less far, a method both, and a 360 turns the figure', () => {
    expect(trickPose(at('indy', 'execution', 0))!.grab).toBe(1);
    expect(trickPose(at('spread', 'execution', 0))!.spread).toBe(1);
    expect(trickPose(at('tweak', 'execution', 0, 1))!.tweak).toBe(1);
    expect(trickPose(at('tweak', 'execution', 0, -1))!.tweak).toBe(-1);
    expect(trickPose(at('shifty', 'execution', 0, -1))!.tweak).toBeCloseTo(-0.8);
    expect(trickPose(at('method', 'execution', 0))).toMatchObject({ grab: 1, tweak: 1 });
    const spin = { ...at('spin', 'execution', 0.3, -1), yaw: 2 };
    expect(trickPose(spin)!.spin).toBeCloseTo(-2);
  });

  it('moves the joints: the knees up and a hand down to the boot for a grab, the arms out for a spread, the skis across for a tweak', () => {
    const fit = (m: Partial<RiderMotionFit>): RiderFit => ({
      scale: 1, skiHalf: 4.6, skiLead: 0, skiFan: 0, stance: 1, pace: 0.5, motion: { tuck: 0, side: 1, pitch: 0, gather: 0.3, press: 0, ...m },
    });
    const air = (m: Partial<RiderMotionFit>) => riderJoints('lead', 'ski', 0, 'air', 0, 0, fit(m));
    const plain = air({});
    const grab = air({ grab: 1 });
    // A hand at a boot: far nearer it than hanging at the side.
    const reach = (j: typeof plain): number => Math.min(...j.hands.flatMap((h) => j.soles.map((s) => Math.hypot(h.x - s.x, h.y - s.y, h.z - s.z))));
    expect(reach(grab)).toBeLessThan(reach(plain) * 0.6);
    expect(grab.hips.z).toBeLessThan(plain.hips.z);
    const spread = air({ spread: 1 });
    const width = (j: typeof plain): number => Math.abs(j.hands[0].y - j.hands[1].y);
    expect(width(spread)).toBeGreaterThan(width(plain) + 4);
    const tweak = air({ tweak: 1 });
    // The line from one boot to the other swung round with the skis.
    const feet = (j: typeof plain): number => Math.atan2(j.soles[1].y - j.soles[0].y, j.soles[1].x - j.soles[0].x);
    expect(Math.abs(feet(tweak) - feet(plain))).toBeGreaterThan(0.2);
    // On the snow none of it shows.
    expect(riderJoints('lead', 'ski', 0, 'ride', 0, 0, fit({ grab: 1, spread: 1, tweak: 1 }))).toEqual(riderJoints('lead', 'ski', 0, 'ride', 0, 0, fit({})));
  });
});

describe('the trick picked for the air there is', () => {
  const time = (id: TrickId): number => TRICKS[id].entry + TRICKS[id].execution + TRICKS[id].recovery + 0.04;

  it('the stick’s pick with room for it, otherwise the grab, then a shifty, and none in less air than that', () => {
    expect(trickThatFits('ski', { x: 1, y: 0 }, 2)?.id).toBe('spin');
    expect(trickThatFits('ski', { x: 0, y: 1 }, 2)?.id).toBe('spread');
    expect(trickThatFits('ski', { x: 1, y: 0 }, time('grab') + 0.01)?.id).toBe('grab');
    expect(trickThatFits('board', { x: 0, y: 0 }, time('indy') + 0.01)?.id).toBe('indy');
    const shifty = trickThatFits('ski', { x: -1, y: 0 }, time('shifty') + 0.01);
    expect(shifty).toEqual({ id: 'shifty', dir: -1 });
    expect(trickThatFits('ski', { x: 0, y: 0 }, time('shifty') - 0.02)).toBeNull();
  });

  it('the speed checked to into every jump on the mountain lands clean, either side of it, and is never faster than the run-in', () => wild(() => {
    for (const f of WILD_TERRAIN.features) {
      for (const speed of [40, 70, 100]) {
        const v = trickSpeed(f, speed);
        if (v === null) continue;
        expect(v, f.id).toBeLessThanOrEqual(Math.max(speed, f.minSpeed + 4) + 1);
        expect(v, f.id).toBeGreaterThanOrEqual(Math.max(f.minSpeed + 4, POP_SPEED + 1));
        for (const u of [v - 6, v, v + 2]) {
          // A ledge is popped (see HeliDropSim.armedPop); anything else is taken as the lip throws it.
          const flight = isDrop(f) ? forecastFlight(f, u, { back: 2.5 + u * RIDE_RULES.step + 0.1, kick: launchKick(u, null) }) : forecastFlight(f, u);
          expect(flight.impact, `${f.id} at ${u}`).toBeLessThanOrEqual(CLEAN_IMPACT * EXPERT.trickLanding + 1e-9);
        }
        // Checked down to before the lip, the slope runs the Lead on to it, never past it.
        expect(checkTo(f, v, 'ski'), f.id).toBeLessThanOrEqual(v);
      }
    }
  }));
});

describe('A at a jump: a trick off it, every time', () => {
  const mogul = (): NaturalFeature => WILD_MOGULS.find((m) => m.id.startsWith('mogul-glacier-bowl-'))!;

  it('fast at a powder mogul, A checks the speed late, lets the brake off for the takeoff, pops it, throws the trick and lands it', () => {
    const sim = toDescent();
    const m = mogul();
    setUp(sim, m, 140, 90);
    const run = rideOver(sim, m, m.forward, true);
    expect(run.pressed).toBe(true);
    expect(run.takeoff?.feature).toBe(m.id);
    expect(run.takeoff?.braking).toBe(false);
    const limit = wild(() => trickSpeed(m, 90))!;
    expect(run.takeoff!.speed).toBeLessThanOrEqual(limit + 3);
    expect(run.trick).not.toBeNull();
    expect(run.landing).toBe('clean');
  });

  it('the check is late: most of the way in is still ridden fast', () => {
    const sim = toDescent();
    const m = mogul();
    setUp(sim, m, 140, 90);
    sim.setMoveInput(m.forward);
    expect(sim.requestRideA()).toBe(true);
    const check = inside(sim).trickQueued!.check;
    expect(check).toBeLessThan(60);
    // Half way in, the Lead is still well above the speed checked to.
    stepFor(sim, 3, () => wild(() => featureCoordinates(m, sim.state.player.pos).along) > -70);
    expect(sim.state.player.ride!.speed).toBeGreaterThan(check + 25);
  });

  it('a little wide of a mogul, A holds the line onto it and pops it; without A the Lead runs past beside it', () => {
    for (const side of [5.8, -5.8]) {
      const sim = toDescent();
      const m = mogul();
      setUp(sim, m, 60, 40, side);
      const popped = rideOver(sim, m, m.forward, true);
      expect(popped.takeoff?.feature, `side ${side}`).toBe(m.id);
      expect(popped.trick).not.toBeNull();
    }
    const sim = toDescent();
    const m = mogul();
    setUp(sim, m, 60, 40, 9);
    expect(rideOver(sim, m, m.forward, false).takeoff).toBeNull();
  });

  it('turned off the jump after A, the trick is let go, and with it the speed check', () => {
    const sim = toDescent();
    const m = mogul();
    setUp(sim, m, 140, 90);
    sim.setMoveInput(m.forward);
    expect(sim.requestRideA()).toBe(true);
    expect(inside(sim).trickQueued?.feature).toBe(m.id);
    const away = rotate(m.forward, 1.1);
    stepFor(sim, 0.3, () => { sim.setMoveInput(away); return inside(sim).trickQueued === null; });
    expect(inside(sim).trickQueued).toBeNull();
    const v = sim.state.player.ride!.speed;
    sim.step(0.2);
    expect(sim.state.player.ride!.speed).toBeGreaterThan(v - 10);
  });

  it('off a ledge, A pops it: real air and a trick, where rolling off the same ledge barely leaves the snow', () => {
    const ledge = wild(() => featureById('glacier-step'))!;
    expect(isDrop(ledge)).toBe(true);
    const rolled = (() => {
      const sim = toDescent();
      setUp(sim, ledge, 90, 80);
      return rideOver(sim, ledge, ledge.forward, false);
    })();
    const sim = toDescent();
    setUp(sim, ledge, 90, 80);
    const popped = rideOver(sim, ledge, ledge.forward, true);
    expect(popped.pressed).toBe(true);
    expect(popped.takeoff?.feature).toBe('glacier-step');
    expect(popped.airtime).toBeGreaterThan(0.3);
    expect(popped.airtime).toBeGreaterThan(rolled.airtime + 0.2);
    expect(popped.trick).not.toBeNull();
    expect(popped.landing).toBe('clean');
  });

  it('nothing to jump ahead, A is the skate-hop it was, with no trick asked for', () => {
    const sim = toDescent();
    const line = TOMAS_LINES.find((l) => l.id === sim.hd.tomas?.line)!.line;
    let hint: string | null = null;
    for (let t = 0; t < 20 && hint !== 'Skate-hop'; t += STEP) {
      const at = closestPointOnPolyline(sim.state.player.pos, line).along;
      sim.setMoveInput(normalize(sub(pointAlong(line, at + 60), sim.state.player.pos)));
      sim.setBrake((sim.state.player.ride?.speed ?? 0) > 30);
      sim.step(STEP);
      hint = sim.rideAHint();
    }
    expect(hint).toBe('Skate-hop');
    expect(sim.requestRideA()).toBe(true);
    expect(inside(sim).trickQueued).toBeNull();
  });

  it('down his line on three days, A at every jump offered, at sixty and thirty frames a second: a trick off every one, and nobody down', () => {
    for (const dt of [1 / 60, 1 / 30]) {
      for (const [seed, cap] of [[HELI_TOMAS_SEED, 100], [`${HELI_TOMAS_SEED}-2`, 75], [`${HELI_TOMAS_SEED}-4`, 95]] as const) {
        const sim = toDescent(seed);
        const s = sim.state;
        const hd = sim.hd;
        const line = TOMAS_LINES.find((l) => l.id === hd.tomas?.line)!.line;
        const end = polylineLength(line) - 160;
        let airs = 0;
        let tricked = 0;
        let wasAir = false;
        let had = false;
        for (let t = 0; t < 600 && hd.stage === 'descent'; t += dt) {
          const at = closestPointOnPolyline(s.player.pos, line).along;
          sim.setMoveInput(normalize(sub(at > end ? hd.heli.pos : pointAlong(line, at + 200), s.player.pos)));
          sim.setBrake((s.player.ride?.speed ?? 0) > cap || dist(s.player.pos, hd.heli.pos) < 70);
          if (/^Jump \+ trick/.test(sim.rideAHint() ?? '')) sim.requestRideA();
          sim.step(dt);
          const ride = s.player.ride;
          const air = !!ride?.air;
          if (air && !wasAir) {
            airs++;
            had = false;
          }
          if (air && ride?.trick) had = true;
          if (!air && wasAir && had) tricked++;
          wasAir = air;
        }
        const label = `${seed} at ${Math.round(1 / dt)} fps`;
        expect(hd.stage, label).toBe('pickup');
        const tricks = hd.freeride.leadership.tricks;
        expect(airs, label).toBeGreaterThanOrEqual(12);
        expect(tricked, label).toBe(airs);
        expect(tricks.filter((x) => x.landing === 'fall'), label).toHaveLength(0);
        expect(tricks.filter((x) => x.landing === 'clean').length, label).toBeGreaterThanOrEqual(tricks.length - 1);
        expect(s.player.ride?.tumbles ?? 0, label).toBe(0);
      }
    }
  }, 240_000);
});
