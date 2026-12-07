import { describe, expect, it } from 'vitest';
import { groupAwareness, groupFrame, groupRiders, type NearbyRider } from '../src/game/chase/group';
import { ChaseRig, type RigInput, wrap } from '../src/game/chase/rig';
import { TourSim } from '../src/sim/tour';

const view = {
  dt: 1 / 60, width: 1280, height: 800, clear: { l: 180, r: 1110, t: 85, b: 708 },
  pos: { x: 0, y: 0 }, heading: 0, speed: 0, jump: 0,
  orbit: 0, distance: undefined, reduced: false, swoop: 1,
  field: { x: 0, y: 0, zoom: 1 },
  lead: { pitch: 0, bank: 0, groupRoom: 0, groupSide: 0 },
} satisfies RigInput;

const rider = (x: number, y: number, flags: Partial<NearbyRider> = {}): NearbyRider =>
  ({ pos: { x, y }, dog: false, lagging: false, offRoute: false, ...flags });

describe('Lead chase camera', () => {
  it('uses a standing-rider profile, giving speed more forward room and lens width', () => {
    const rig = new ChaseRig(() => 0);
    rig.step({ ...view, lead: undefined });
    const dog = rig.boom;
    rig.snap();
    rig.step(view);
    expect(rig.boom).toBeGreaterThan(dog);
    expect(rig.focus[2]).toBe(33);
    expect(rig.project(0, 0, 0).visible).toBe(true);
    expect(rig.project(0, 0, 64).visible).toBe(true);
    const slow = { fov: rig.fov, boom: rig.boom, anchor: rig.anchor.y };
    for (let i = 0; i < 80; i++) rig.step({ ...view, speed: 105 });
    expect(rig.fov).toBeGreaterThan(slow.fov);
    expect(rig.boom).toBeGreaterThan(slow.boom);
    expect(rig.anchor.y).toBeGreaterThan(slow.anchor);
    expect(rig.project(320, 0, 0).visible).toBe(true);
  });

  it('eases through sharp heading changes, caps banking, and looks back without changing its follow heading', () => {
    const rig = new ChaseRig(() => 0);
    rig.step(view);
    const turn = { ...view, heading: 1.24, speed: 94, lead: { ...view.lead!, bank: 0.9 } };
    rig.step(turn);
    expect(rig.yaw).toBeGreaterThan(0);
    expect(rig.yaw).toBeLessThan(0.13);
    for (let i = 0; i < 120; i++) rig.step(turn);
    const front = rig.yaw;
    expect(Math.abs(rig.right[2])).toBeLessThan(0.036);
    rig.step({ ...turn, orbit: Math.PI });
    expect(Math.abs(wrap(rig.yaw - front))).toBeCloseTo(Math.PI, 2);
    rig.step(turn);
    expect(rig.yaw).toBeCloseTo(front, 2);
    rig.step({ ...turn, reduced: true });
    expect(rig.right[2]).toBe(0);
    const still = rig.fov;
    rig.step({ ...turn, reduced: true, speed: 0 });
    expect(rig.fov).toBe(still);
  });

  it('avoids a solid between the intended eye and actor even if the intended eye itself is clear', () => {
    const wall = (x: number, _y: number, h: number, pad: number) => x > -92 - pad && x < -85 + pad && h < 190 + pad;
    for (const lead of [undefined, view.lead]) {
      const rig = new ChaseRig(() => 0, () => 0, wall);
      rig.step({ ...view, lead });
      expect(rig.safe).toBe(true);
      expect(wall(rig.eye[0], rig.eye[1], rig.eye[2], 4)).toBe(false);
      expect(rig.lineVisible(view.pos, rig.focus[2], { x: rig.eye[0], y: rig.eye[1] }, rig.eye[2])).toBe(true);
      expect(rig.lineVisible(view.pos, 30, { x: -180, y: 0 }, 30)).toBe(false);
    }
  });

  it('keeps the standing rider and working distance clear above a steep snowbank', () => {
    const bank = (x: number) => -x * 0.26 + 100 * Math.max(0, 1 - Math.abs(x + 95) / 37);
    const rig = new ChaseRig(bank);
    rig.step({ ...view, speed: 80 });
    expect(rig.safe).toBe(true);
    expect(rig.eye[2]).toBeGreaterThan(bank(rig.eye[0]) + 6);
    expect(rig.lineVisible(view.pos, rig.focus[2], { x: rig.eye[0], y: rig.eye[1] }, rig.eye[2])).toBe(true);
    expect(rig.project(0, 0, bank(0)).visible).toBe(true);
    expect(rig.project(0, 0, bank(0) + 60).visible).toBe(true);
    expect(rig.project(170, 0, bank(170)).visible).toBe(true);
  });

  it('does not draw a follow shot with the lens inside the newly mounted sled', () => {
    let enclosed = false;
    const chamber = (x: number, y: number, h: number, pad: number) =>
      enclosed && Math.hypot(x, y, h - 33) >= 60 - pad;
    const rig = new ChaseRig(() => 0, () => 0, chamber);
    rig.step(view);
    expect(rig.safe).toBe(true);
    enclosed = true;
    rig.step({ ...view, lead: { ...view.lead, vehicle: 1 } });
    expect(rig.boom).toBeGreaterThan(24); // Physically outside scenery, but still too close to the vehicle.
    expect(rig.safe).toBe(false);
    enclosed = false;
    rig.step({ ...view, lead: { ...view.lead, vehicle: 1 } });
    expect(rig.safe).toBe(true);
    expect(rig.boom).toBeGreaterThan(62 + rig.near);
  });

  it('gives the Lead lens clearance from a wall that the centre ray misses', () => {
    let active = false;
    const wall = (x: number, y: number, h: number, pad: number) =>
      active && x < -150 + pad && y > 13 - pad && h < 155 + pad;
    const rig = new ChaseRig(() => 0, () => 0, wall);
    rig.step(view);
    active = true;
    expect(wall(rig.eye[0], rig.eye[1], rig.eye[2], 6)).toBe(false);
    expect(wall(rig.eye[0], rig.eye[1], rig.eye[2], 24)).toBe(true);
    rig.step(view);
    expect(rig.safe).toBe(true);
    expect(wall(rig.eye[0], rig.eye[1], rig.eye[2], 24)).toBe(false);
  });

  it('keeps the eye outside an overlapping spawn column without tunnelling through the next solid', () => {
    const blocked = (x: number, _y: number, _h: number, pad: number) => Math.abs(x) < 6 + pad || (x < -56 + pad && x > -68 - pad);
    const rig = new ChaseRig(() => 0, () => 0, blocked);
    rig.step(view);
    expect(rig.safe).toBe(false);
    expect(rig.eye[0]).toBeLessThan(-12);
    expect(rig.eye[0]).toBeGreaterThan(-56);
    expect(blocked(rig.eye[0], rig.eye[1], rig.eye[2], 6)).toBe(false);
    rig.snap();
    rig.step({ ...view, pos: { x: 120, y: 0 } });
    expect(rig.safe).toBe(true);
    rig.snap();
    rig.step({ ...view, lead: undefined });
    expect(rig.safe).toBe(true);
    expect(rig.eye[0]).toBeLessThan(-12);
    expect(rig.eye[0]).toBeGreaterThan(-56);
    expect(blocked(rig.eye[0], rig.eye[1], rig.eye[2], 6)).toBe(false);
  });

  it('adds only moderate framing for nearby riders, leaving off-camera or hidden guests untracked', () => {
    const sim = new TourSim('HOURGLASS-TOUR-0801');
    const others = sim.state.guests;
    others[0].state = 'away';
    const visible = groupRiders(sim.state);
    expect(visible.some((r) => r.pos === others[0].pos)).toBe(false);
    const near = [rider(150, 100), rider(-150, 40, { dog: true }), rider(10, -5)];
    const frame = groupFrame(view.pos, 0, near);
    expect(frame.room).toBeGreaterThan(0);
    expect(Math.abs(frame.side)).toBeLessThan(1);
    expect(groupFrame(view.pos, 0, [...near, rider(800, 700)])).toEqual(frame);
    expect(groupAwareness([
      rider(-1, 0, { dog: true }), rider(-2, 0, { lagging: true }), rider(2, 2, { offRoute: true }),
      rider(-3, 0, { lagging: true, offRoute: true }),
    ], (p) => p.x === -3 ? null : p.x < 0 ? 'behind' : 'right')).toBe('Moxie behind · 1 guest behind · 1 guest right · 1 falling behind · 1 off route');
  });
});
