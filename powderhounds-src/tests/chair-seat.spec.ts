import { describe, expect, it } from 'vitest';
import { riderJoints } from '../src/game/characters/rider-art';
import { directionAngle, directionIndex } from '../src/game/characters/pose';
import {
  CARRIER_DROP, CHAIR_ART, CHAIR_SEAT, anchorForSeat, boardBlend, chairFrame, chairPlace, chairRiders, chairToWorld, chairWidth,
  gearPlace, pelvisPlace, seatAcross, seatedArt, unloadBlend,
} from '../src/game/chair-seat';
import { dist, normalize, pointAlong, sub } from '../src/sim/geometry';
import { LIFT_ROPE } from '../src/sim/lift-profile';
import { LIFTS, LiftNetwork, unloadPosition } from '../src/sim/lifts';
import type { LiftEvent, LiftOperation, LiftRider } from '../src/sim/lifts';
import { walkable } from '../src/sim/resort';
import { TOUR_SEED } from '../src/sim/scenario';
import { finishTour, guideDown, moveUntil, startTour, tourOf } from './tour';

const chair = LIFTS['summit-express'];
const frame = chairFrame(chair);
/** The field view from above draws the world as the screen: an angle in the world is the same angle on screen. */
const uphill = Math.atan2(frame.forward.y, frame.forward.x);
const LOOKS = ['lead', 0, 3, 7, 9] as const;

function seated(look: (typeof LOOKS)[number], angle = uphill) {
  const joints = riderJoints(look, 'foot', directionAngle(directionIndex(angle)), 'seated', 0, 0);
  return { joints, art: seatedArt(joints.hips, joints.soles) };
}

describe('Summit Express seating: where a rider sits', () => {
  it('faces every rider up the line the chair travels, from the line alone', () => {
    // Up the map is uphill on this mountain; the chair runs from the base terminal to the summit.
    expect(frame.forward.y).toBeLessThan(-0.99);
    expect(Math.hypot(frame.forward.x, frame.forward.y)).toBeCloseTo(1, 9);
    // The bench runs across the line, to a seated rider's right.
    expect(frame.forward.x * frame.across.x + frame.forward.y * frame.across.y).toBeCloseTo(0, 9);
    expect(frame.across.x).toBeGreaterThan(0.99);
    // Every section of the line: the chair's frame is the direction the chair is actually moving at that point.
    for (let t = 0; t < chair.duration - 0.05; t += chair.duration / 25) {
      const a = pointAlong(chair.path, t * chair.speed);
      const b = pointAlong(chair.path, (t + 0.05) * chair.speed);
      const moving = normalize(sub(b, a));
      expect(moving.x * frame.forward.x + moving.y * frame.forward.y).toBeGreaterThan(0.9999);
    }
  });

  it('paints a seated rider with their back to the base terminal: facing away from a camera behind the chair', () => {
    for (const look of LOOKS) {
      const { joints } = seated(look);
      const face = { x: joints.head.x - joints.chest.x, y: joints.head.y - joints.chest.y };
      // Knees and boots are ahead of the pelvis, up the line; never behind it, where a backward rider would have them.
      for (const knee of joints.knees) expect((knee.x - joints.hips.x) * frame.forward.x + (knee.y - joints.hips.y) * frame.forward.y, String(look)).toBeGreaterThan(4);
      for (const sole of joints.soles) expect((sole.x - joints.hips.x) * frame.forward.x + (sole.y - joints.hips.y) * frame.forward.y, String(look)).toBeGreaterThan(4);
      expect(face.x * frame.forward.x + face.y * frame.forward.y, String(look)).toBeGreaterThanOrEqual(-0.5);
    }
  });

  it('puts the pelvis exactly on the bench, with the legs hanging below it', () => {
    for (const look of LOOKS) {
      for (const angle of [uphill, uphill + 0.6, uphill - 1.2, Math.PI / 2]) {
        const { joints, art } = seated(look, angle);
        const scale = CHAIR_SEAT.body;
        const seat = { x: 12, y: CHAIR_ART.bench };
        const { anchor, boots } = anchorForSeat(seat, art, scale);
        expect(anchor.x + art.pelvis.x * scale).toBeCloseTo(seat.x, 9);
        expect(anchor.y + art.pelvis.y * scale).toBeCloseTo(seat.y, 9);
        // The pelvis is well above the boots: seated, not hanging under the chair by the hips.
        expect(joints.hips.z - Math.max(...joints.soles.map((s) => s.z)), String(look)).toBeGreaterThan(10);
        expect(boots.y).toBeGreaterThan(anchor.y - 20 * scale);
      }
    }
  });

  it('sits the pelvis on the bench in front of the backrest, and hangs skis below the boots inside the loaded-chair clearance', () => {
    for (let slot = 0; slot < chair.capacity; slot++) {
      const pelvis = pelvisPlace(chair.capacity, slot);
      const back = chairPlace();
      const gear = gearPlace(chair.capacity, slot, CHAIR_SEAT.body);
      expect(pelvis.drop).toBe(CHAIR_ART.bench);
      expect(back.along).toBeLessThan(pelvis.along);
      // Below the bench and in front of it: the skis hang from the boots, not through the seat or behind the backrest.
      expect(gear.drop).toBeGreaterThan(pelvis.drop + 5);
      expect(gear.along).toBeGreaterThan(pelvis.along);
      expect(gear.across).toBe(pelvis.across);
      // What the snowcat's clearance rules allow for: an empty chair, and a chair carrying riders and their skis.
      expect(CHAIR_ART.height).toBeLessThanOrEqual(LIFT_ROPE.chair);
      expect(gear.drop + 58 * CHAIR_SEAT.gear / 2 * 0.5).toBeLessThanOrEqual(CARRIER_DROP);
      expect(CARRIER_DROP).toBe(LIFT_ROPE.carrier);
    }
  });

  it('gives each seat of the quad its own place on the bench, wide enough that nobody overlaps', () => {
    const across = [0, 1, 2, 3].map((slot) => seatAcross(chair.capacity, slot));
    expect(across).toEqual([-21, -7, 7, 21]);
    // Seats are in bench order and evenly apart: no two riders share a place.
    for (let i = 1; i < across.length; i++) expect(across[i] - across[i - 1]).toBe(CHAIR_SEAT.pitch);
    // A seat is wider than the widest seated rider across the shoulders, at the size they are drawn.
    for (const look of LOOKS) {
      const { joints } = seated(look, 0);
      const width = Math.max(...joints.hands.map((h) => Math.abs(h.y)), ...joints.knees.map((k) => Math.abs(k.y))) * 2 * CHAIR_SEAT.body;
      expect(width, String(look)).toBeLessThan(CHAIR_SEAT.pitch);
    }
    // The outer seats are on the bench as drawn.
    const bench = (CHAIR_ART.width - 6) * chairWidth(chair.capacity);
    expect(Math.abs(across[0]) + CHAIR_SEAT.pitch / 2).toBeLessThanOrEqual(bench / 2 + 0.5);
    // Seats never move on to a seat that does not exist.
    expect(seatAcross(4, 9)).toBe(across[3]);
    expect(seatAcross(4, -3)).toBe(across[0]);
    expect(seatAcross(1, 0)).toBe(0);
  });

  it('turns chair-local places into world places along the line and across the bench', () => {
    const grip = { x: 1700, y: 2400 };
    const left = chairToWorld(frame, grip, pelvisPlace(4, 0));
    const right = chairToWorld(frame, grip, pelvisPlace(4, 3));
    expect(dist(left, right)).toBeCloseTo(CHAIR_SEAT.pitch * 3, 6);
    // Left to right across the bench is across the line, and both are the same way up it.
    const d = normalize(sub(right, left));
    expect(d.x * frame.across.x + d.y * frame.across.y).toBeCloseTo(1, 6);
    expect(left.drop).toBe(right.drop);
  });

  it('scoops a rider up at the bottom and stands them up at the top, and never stands them in mid-air', () => {
    expect(boardBlend(0)).toBe(0);
    expect(boardBlend(CHAIR_SEAT.board)).toBe(1);
    expect(unloadBlend(0, chair.duration)).toBe(0);
    expect(unloadBlend(chair.duration / 2, chair.duration)).toBe(0);
    expect(unloadBlend(chair.duration, chair.duration)).toBe(1);
    // Brought back down to the base after a stop, the rider stays seated until the base terminal itself.
    expect(unloadBlend(chair.duration, chair.duration, true)).toBe(0);
    // Standing only happens within the terminals, where the rope is at boarding height.
    const standingAt = [0, CHAIR_SEAT.board * 0.4, chair.duration - 0.2].map((t) => t * chair.speed);
    for (const d of standingAt) expect(Math.min(d, chair.length - d)).toBeLessThan(chair.speed * 1.2);
  });
});

describe('Summit Express seating: who sits where', () => {
  const op = (passengers: LiftOperation['passengers']): LiftOperation => ({ status: 'running', reason: '', queue: [], passengers, departureIn: 0 });

  it('keeps riders who boarded together on one chair, and the lowest seat taken draws it', () => {
    const passengers = [
      { rider: 'tour:3' as LiftRider, slot: 2, elapsed: 4, returning: false },
      { rider: 'lead' as LiftRider, slot: 0, elapsed: 4, returning: false },
      { rider: 'tour:5' as LiftRider, slot: 1, elapsed: 4, returning: false },
      { rider: 'tour:6' as LiftRider, slot: 0, elapsed: 0.5, returning: false },
    ];
    const lift = op(passengers);
    expect(chairRiders(lift, passengers[0])).toEqual({ first: false, slots: [0, 1, 2] });
    expect(chairRiders(lift, passengers[1])).toEqual({ first: true, slots: [0, 1, 2] });
    expect(chairRiders(lift, passengers[3])).toEqual({ first: true, slots: [0] });
  });

  it('seats riders by the network: at most four to a chair, each in a seat of their own that never changes', () => {
    const network = new LiftNetwork();
    network.operations['summit-express'].status = 'ready';
    const riders: LiftRider[] = ['lead', ...Array.from({ length: 8 }, (_, i) => `tour:${i}` as LiftRider)];
    for (const rider of riders) expect(network.join('summit-express', rider)).toBe(true);
    const events: LiftEvent[] = [];
    const seats = new Map<LiftRider, number>();
    let step = 0;
    while (events.filter((e) => e.cue === 'unloaded').length < riders.length && step++ < 4000) {
      network.step(1 / 30, () => null, (e) => events.push(e));
      const passengers = network.operations['summit-express'].passengers;
      for (const p of passengers) {
        const seat = seats.get(p.rider);
        if (seat === undefined) seats.set(p.rider, p.slot);
        else expect(p.slot, p.rider).toBe(seat);
        const together = chairRiders(network.operations['summit-express'], p);
        expect(together.slots.length).toBeLessThanOrEqual(chair.capacity);
        expect(new Set(together.slots).size, 'two riders in one seat').toBe(together.slots.length);
      }
    }
    expect(seats.size).toBe(riders.length);
    expect(events.filter((e) => e.cue === 'boarded').length).toBe(riders.length);
    // Off at the top, each where their seat lets them off, on snow, and nobody left aboard.
    const off = events.filter((e) => e.cue === 'unloaded');
    expect(off.length).toBe(riders.length);
    expect(network.operations['summit-express'].passengers).toEqual([]);
    for (const e of off) {
      expect(walkable(e.pos)).toBe(true);
      expect(e.pos).toEqual(unloadPosition(chair, seats.get(e.rider)!));
    }
  });
});

describe('Summit Express seating: a guided group on a bonus run', () => {
  it('seats the whole party on real seats, at most four to a chair, facing up the line, and lets them all off at the top', () => {
    const run = startTour(TOUR_SEED);
    guideDown(run);
    expect(finishTour(run)).toBe(true);
    const { sim, pilot } = run;
    const ids = sim.state.guests.map((g) => [g.id, g.kind, g.variant, g.outfit]);
    expect(sim.acceptBonus().ok).toBe(true);
    expect(moveUntil(run, chair.base, 16, () => false, 40)).toBe(true);
    expect(pilot.runUntil(() => sim.currentInteraction()?.ok === true, 30)).toBe(true);
    expect(sim.interact().ok).toBe(true);
    let seen = 0;
    const slotOf = new Map<string, number>();
    const done = pilot.runUntil(() => {
      const op = sim.state.lifts['summit-express'];
      for (const p of op.passengers) {
        seen = Math.max(seen, op.passengers.length);
        const before = slotOf.get(p.rider);
        if (before !== undefined) expect(before, p.rider).toBe(p.slot);
        slotOf.set(p.rider, p.slot);
        const together = chairRiders(op, p);
        expect(together.slots.length).toBeLessThanOrEqual(chair.capacity);
        expect(new Set(together.slots).size).toBe(together.slots.length);
      }
      return tourOf(sim).bonus?.stage === 'summit';
    }, 60);
    expect(done).toBe(true);
    expect(seen).toBeGreaterThan(0);
    // The Lead and every guest rode, each in a seat of their own; the group is the same people afterwards.
    expect(slotOf.has('lead')).toBe(true);
    expect([...slotOf.keys()].filter((r) => r.startsWith('tour:')).length).toBe(ids.length);
    expect(sim.state.guests.map((g) => [g.id, g.kind, g.variant, g.outfit])).toEqual(ids);
    expect(tourOf(sim).bonus?.gathered).toBe(ids.length);
    expect(sim.state.lifts['summit-express'].passengers).toEqual([]);
    // Moxie went up in the tracked shuttle, not on a chair, and is off it at the top.
    expect([...slotOf.keys()].some((r) => /moxie/.test(r))).toBe(false);
    expect(sim.state.moxie.aboard).toBe(false);
  });
});
