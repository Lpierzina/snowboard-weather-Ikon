// HELI-DROP: the experts' riding. On the Wild Mountain A hops a fallen trunk, timed to the trunk, and the guests
// following the Lead's line hop the same one; on open snow it is a skate-hop that springs the Lead on; a tuck holds
// more of the speed. At the resort A and the tuck are what they always were. Everything here runs on the riding model.
import { describe, expect, it } from 'vitest';
import { closestPointOnPolyline, normalize, pointAlong, polylineLength, sub } from '../src/sim/geometry';
import type { Vec } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { EXPERT, hopKick, hopNow } from '../src/sim/heli-freeride';
import { MissionSim } from '../src/sim/mission';
import { OBSTACLE, clearAt, logAcross } from '../src/sim/obstacles';
import { withRegion } from '../src/sim/region';
import { slopeAt } from '../src/sim/relief';
import { HOP_SPEED } from '../src/sim/ride-air';
import { newRide, stepRide } from '../src/sim/riding';
import { HELI_DROP_SEED } from '../src/sim/scenario';
import { SnowField, type SnowConditions } from '../src/sim/snow';
import { WILD_ROUTES, WILD_TERRAIN, wildDebris } from '../src/sim/wild-mountain';
import { doChecklist, flyToRouteBoard, waitForDescent } from './heli-drive';

const STEP = 1 / 60;
const CONDITIONS: SnowConditions = {
  windKmh: 20,
  zones: {
    'north-bowl': { snowfallCm: 30, loadEstimate: 0.4 },
    'kestrel-chutes': { snowfallCm: 30, loadEstimate: 0.4 },
    'spruce-glades': { snowfallCm: 30, loadEstimate: 0.4 },
    hourglass: { snowfallCm: 30, loadEstimate: 0.4 },
  },
};

function onTheMountain(): HeliDropSim {
  const sim = new HeliDropSim(HELI_DROP_SEED);
  doChecklist(sim);
  flyToRouteBoard(sim, false);
  expect(sim.chooseRoute('glacier-bowl').ok).toBe(true);
  waitForDescent(sim);
  return sim;
}

interface LogLine {
  id: number;
  height: number;
  mid: Vec;
  /** Square across the trunk, downhill. */
  dir: Vec;
  at: (k: number) => Vec;
}

/** Fallen trunks low enough to hop, with clear snow on a straight line square across them, `back` up and 40 down. */
function hoppableLogs(back: number): LogLine[] {
  return withRegion(WILD_TERRAIN, () => {
    const out: LogLine[] = [];
    for (const d of wildDebris()) {
      if (d.kind !== 'log' || d.height > EXPERT.logUnder) continue;
      const mid = { x: (d.a.x + d.b.x) / 2, y: (d.a.y + d.b.y) / 2 };
      let dir = normalize({ x: -(d.b.y - d.a.y), y: d.b.x - d.a.x });
      if (dir.y < 0) dir = { x: -dir.x, y: -dir.y };
      const at = (k: number): Vec => ({ x: mid.x + dir.x * k, y: mid.y + dir.y * k });
      let clear = true;
      for (let k = -back; k <= 40 && clear; k += 4) if (Math.abs(k) > 10) clear = clearAt(at(k));
      if (clear) out.push({ id: d.id, height: d.height, mid, dir, at });
    }
    return out;
  });
}

/** How far past the trunk's middle, square across it, a point is. */
const past = (log: LogLine, p: Vec): number => (p.x - log.mid.x) * log.dir.x + (p.y - log.mid.y) * log.dir.y;

/** The Lead, 40 short of the log at 30, riding square at it; A pressed once it is offered, if `useA`. */
function leadAtLog(log: LogLine, useA: boolean) {
  const sim = onTheMountain();
  const ride = sim.state.player.ride!;
  sim.state.player.pos = log.at(-40);
  ride.pos = log.at(-40);
  ride.heading = Math.atan2(log.dir.y, log.dir.x);
  ride.speed = 30;
  let offered = false;
  let pressed = false;
  let logHits = 0;
  let landing: string | null = null;
  let seen = ride.bumps + ride.tumbles;
  for (let t = 0; t < 3 && landing === null; t += STEP) {
    sim.setMoveInput(log.dir);
    offered ||= sim.rideAHint() === 'Hop the log';
    if (useA && !pressed && sim.rideAHint() === 'Hop the log') pressed = sim.requestRideA();
    const wasAir = !!sim.state.player.ride?.air;
    sim.step(STEP);
    const r = sim.state.player.ride!;
    if (r.bumps + r.tumbles > seen && r.lastHit?.kind === 'log') logHits++;
    seen = r.bumps + r.tumbles;
    if (wasAir && !r.air) landing = r.lastLanding;
    if (!useA && t > 2) break;
  }
  return { sim, offered, pressed, logHits, landing, past: past(log, sim.state.player.pos) };
}

describe('A on the Wild Mountain: hopping a downfall', () => {
  const logs = hoppableLogs(60).slice(0, 4);

  it('there are hoppable trunks in the timber with clear snow across them', () => {
    expect(logs.length).toBe(4);
  });

  it('the Lead riding at a log is offered the hop, and with it clears the trunk; without it, the trunk stops them', () => {
    for (const log of logs) {
      const hop = leadAtLog(log, true);
      expect(hop.offered, `log ${log.id}`).toBe(true);
      expect(hop.pressed).toBe(true);
      expect(hop.logHits, `log ${log.id}`).toBe(0);
      expect(hop.landing, `log ${log.id}`).not.toBe('fall');
      expect(hop.landing).not.toBeNull();
      expect(hop.past, `log ${log.id}`).toBeGreaterThan(10);
      const into = leadAtLog(log, false);
      expect(into.logHits, `log ${log.id}`).toBeGreaterThan(0);
      expect(into.past).toBeLessThan(0);
    }
  });

  it('the hop is sprung at the trunk however early A is pressed, and only as high as the trunk needs', () => {
    withRegion(WILD_TERRAIN, () => {
      const log = logs[0];
      const from = log.at(-40);
      const found = logAcross(from, log.dir, 60, EXPERT.logUnder)!;
      expect(found.id).toBe(log.id);
      // Forty out is far too early to leave the snow; at the trunk it is time.
      expect(hopNow(found.gap, found.span, found.height, 30)).toBe(false);
      expect(hopNow(OBSTACLE.rider * (1 - OBSTACLE.overLog), found.span, found.height, 30)).toBe(true);
      // A taller trunk needs more spring; never less than the smallest hop.
      const k = (h: number, v: number, gap = 3): number => hopKick(h, gap, found.span, v, from, log.dir);
      expect(k(3.5, 30)).toBeGreaterThan(k(2.2, 30));
      expect(k(0.1, 60)).toBeGreaterThanOrEqual(EXPERT.hopMin);
      // Sprung when hopNow says, at any expert pace, the spring stays short of a landing that knocks a rider down.
      for (let v = 25; v <= 60; v += 5) {
        let gap = 40;
        while (gap > 0 && !hopNow(gap, found.span, found.height, v)) gap -= 0.5;
        expect(k(found.height, v, gap), `at ${v}`).toBeLessThan(42);
      }
    });
  });

  it('guests on the Lead’s line hop the trunk the Lead hopped: over it in the air, never into it', () => {
    let hopped = 0;
    for (const log of hoppableLogs(170).slice(0, 3)) {
      const sim = onTheMountain();
      const S = sim as unknown as {
        trail: Vec[]; trailArc: number[]; leadArc: number; leadPrev: Vec | null;
        riders: { arc: number; ride: ReturnType<typeof newRide> | null }[];
        activeGuests(): { id: number; pos: Vec; facing: Vec }[];
      };
      // The Lead's track so far, straight down at the trunk, and the guests strung out on it.
      S.trail = [];
      S.trailArc = [];
      for (let k = -170; k <= -40; k += 6) {
        S.trail.push(log.at(k));
        S.trailArc.push(k + 170);
      }
      S.leadArc = S.trailArc[S.trailArc.length - 1];
      S.leadPrev = log.at(-40);
      const ride = sim.state.player.ride!;
      sim.state.player.pos = log.at(-40);
      ride.pos = log.at(-40);
      ride.heading = Math.atan2(log.dir.y, log.dir.x);
      ride.speed = 30;
      const guests = S.activeGuests();
      guests.forEach((g, i) => {
        g.pos = log.at(-60 - i * 20);
        g.facing = log.dir;
        S.riders[g.id].arc = 110 - i * 20;
        S.riders[g.id].ride = null;
      });
      const hits = guests.map(() => 0);
      const air = guests.map(() => false);
      const seen = guests.map(() => -1);
      let pressed = false;
      for (let t = 0; t < 12; t += STEP) {
        sim.setMoveInput(log.dir);
        if (!pressed && sim.rideAHint() === 'Hop the log') pressed = sim.requestRideA();
        sim.step(STEP);
        guests.forEach((g, i) => {
          const r = S.riders[g.id].ride;
          if (!r) return;
          // In the air crossing the trunk's line.
          if (r.air && Math.abs(past(log, r.pos)) < 8) air[i] = true;
          const n = r.bumps + r.tumbles;
          if (seen[i] >= 0 && n > seen[i] && r.lastHit?.kind === 'log') hits[i]++;
          seen[i] = n;
        });
      }
      expect(pressed).toBe(true);
      guests.forEach((g, i) => {
        const r = S.riders[g.id].ride;
        expect(hits[i], `guest ${g.id} at log ${log.id}`).toBe(0);
        // Whoever got past the trunk went over it.
        if (r && past(log, r.pos) > 10) {
          expect(air[i], `guest ${g.id} at log ${log.id}`).toBe(true);
          hopped++;
        }
      });
      expect(sim.hd.incidents).toEqual([]);
    }
    expect(hopped).toBeGreaterThanOrEqual(4);
  });
});

describe('A on open snow: a skate-hop; and the expert tuck', () => {
  /** The flattest clear stretch of the Glacier Bowl line: in the run-out, where a skate is what keeps a rider going. */
  function flatStretch(): number {
    return withRegion(WILD_TERRAIN, () => {
      const line = WILD_ROUTES['glacier-bowl'].line;
      let best = { pitch: Infinity, at: 0 };
      for (let a = 0; a < polylineLength(line) - 150; a += 20) {
        let pitch = 0;
        let clear = true;
        for (let k = 0; k <= 150; k += 10) {
          const p = pointAlong(line, a + k);
          pitch = Math.max(pitch, slopeAt(p).pitch);
          clear &&= clearAt(p);
        }
        if (clear && pitch < best.pitch) best = { pitch, at: a };
      }
      expect(best.pitch).toBeLessThan(0.12);
      return best.at;
    });
  }

  /** The Lead on the Glacier Bowl line at `start`, at `speed`, riding it for `seconds`, A held down if `skate`. */
  function rideLine(skate: boolean, start: number, speed: number, seconds: number) {
    const sim = onTheMountain();
    const line = WILD_ROUTES['glacier-bowl'].line;
    const ride = sim.state.player.ride!;
    sim.state.player.pos = pointAlong(line, start);
    ride.pos = { ...sim.state.player.pos };
    const d = normalize(sub(pointAlong(line, start + 20), ride.pos));
    ride.heading = Math.atan2(d.y, d.x);
    ride.speed = speed;
    let hops = 0;
    let fastest = 0;
    let hint: string | null = null;
    for (let t = 0; t < seconds; t += STEP) {
      const at = closestPointOnPolyline(sim.state.player.pos, line).along;
      sim.setMoveInput(normalize(sub(pointAlong(line, at + 60), sim.state.player.pos)));
      if (skate) {
        hint ??= sim.rideAHint();
        if (sim.requestRideA()) hops++;
      }
      sim.step(STEP);
      fastest = Math.max(fastest, sim.state.player.ride?.speed ?? 0);
    }
    expect(sim.hd.stage).toBe('descent');
    return { sim, hops, hint, fastest, along: closestPointOnPolyline(sim.state.player.pos, line).along - start, tumbles: sim.state.player.ride?.tumbles ?? 0 };
  }

  it('skating with A on the flat springs the Lead on: further down the line, and never past the skate’s own top speed', () => {
    const flat = flatStretch();
    const glide = rideLine(false, flat, 14, 2);
    const skate = rideLine(true, flat, 14, 2);
    expect(skate.hint).toBe('Skate-hop');
    expect(skate.hops).toBeGreaterThan(0);
    expect(skate.along).toBeGreaterThan(glide.along + 5);
    expect(skate.tumbles).toBe(0);
    expect(skate.fastest).toBeLessThan(EXPERT.skate.to.ski + 25);
  });

  it('A does nothing new below a hop’s pace: a push at a crawl is still the push', () => {
    const sim = onTheMountain();
    sim.state.player.ride!.speed = HOP_SPEED - 2;
    expect(sim.rideAHint()).toBeNull();
    expect(sim.requestRideA()).toBe(false);
  });

  it('an expert tuck holds more speed than the standard one, straight down the same snow', () => {
    withRegion(WILD_TERRAIN, () => {
      const line = WILD_ROUTES['glacier-bowl'].line;
      const run = (boost: number): number => {
        const start = pointAlong(line, 500);
        const ride = newRide('ski', start, normalize(sub(pointAlong(line, 520), start)));
        ride.speed = 30;
        const snow = new SnowField(CONDITIONS);
        for (let i = 0; i < 240; i++) {
          const at = closestPointOnPolyline(ride.pos, line).along;
          stepRide(ride, { steer: sub(pointAlong(line, at + 60), ride.pos), brake: false, target: null, through: true, pace: 1, tuck: 1, tuckBoost: boost }, snow, STEP);
        }
        return ride.speed;
      };
      expect(run(EXPERT.tuck)).toBeGreaterThan(run(1) + 1);
    });
  });

  it('on the Wild Mountain the Lead rides with the expert tuck; the resort keeps the standard one and its old A', () => {
    const wild = onTheMountain() as unknown as { leadRideStyle(): { tuckBoost?: number } };
    expect(wild.leadRideStyle().tuckBoost).toBe(EXPERT.tuck);
    const resort = new MissionSim('STORMLINE-0412');
    expect((resort as unknown as { leadRideStyle(): { tuckBoost?: number } }).leadRideStyle()).toEqual({});
    expect(resort.requestRideA()).toBe(false);
    expect(resort.rideAHint()).toBeNull();
    // At the helipad, before the flight, the heli-drop is the resort too.
    const pad = new HeliDropSim(HELI_DROP_SEED);
    expect(pad.requestRideA()).toBe(false);
    expect((pad as unknown as { leadRideStyle(): { tuckBoost?: number } }).leadRideStyle()).toEqual({});
  });
});
