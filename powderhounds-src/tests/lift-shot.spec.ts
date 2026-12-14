// The camera on the chairlift. The rope a chair hangs from sags between its towers and kinks over each one, and the
// camera used to take every kink, and every tower it passed, as a jolt. Here it is ridden up the real lift at sixty
// frames a second and held to it: the picture does not jump, the camera is never in the snow or in a tower, and the
// rider stays in it.
import { describe, expect, it } from 'vitest';
import { LIFT_SHOT, LiftShot } from '../src/game/chase/lift-shot';
import { FIGURE } from '../src/game/figure-scale';
import { LIFT_ROPE, liftProfile } from '../src/sim/lift-profile';
import { LIFTS } from '../src/sim/lifts';
import { LIFT_TOWERS } from '../src/sim/resort';
import { terrainHeight } from '../src/sim/terrain-height';

const F = 1 / 60;
const lift = LIFTS['summit-express'];
const profile = liftProfile(terrainHeight);
const heading = Math.atan2(lift.top.y - lift.base.y, lift.top.x - lift.base.x);
/** The rope going up is on the side of the line that -1 names; which side of travel that is. */
const up = profile.cable(lift.base.y, -1);
const back = profile.cable(lift.base.y, 1);
const out = (up[0] - back[0]) * -Math.sin(heading) + (up[1] - back[1]) * Math.cos(heading) >= 0 ? 1 : -1;

/** The rider's middle hangs this far under the rope. */
const HANG = LIFT_ROPE.chair * 0.6;
const SPEED = Math.hypot(lift.top.x - lift.base.x, lift.top.y - lift.base.y) / lift.duration;

interface Frame { t: number; seat: number[]; eye: number[]; forward: number[] }

function ride(figure = FIGURE.follow): Frame[] {
  const shot = new LiftShot();
  const frames: Frame[] = [];
  for (let t = 1.2; t <= lift.duration; t += F) {
    const y = lift.path[0].y + (lift.path[1].y - lift.path[0].y) * (t / lift.duration);
    const [x, cy, rope] = profile.cable(y, -1);
    const seat = [x, cy, rope - HANG];
    shot.step({ dt: F, x: seat[0], y: seat[1], height: (d) => profile.cable(y + Math.sin(heading) * d, -1)[2] - HANG, heading, out, speed: SPEED, ground: terrainHeight, aspect: 16 / 9, figure });
    frames.push({ t, seat, eye: [...shot.eye], forward: [...shot.forward] });
  }
  return frames;
}

/** The most a height changes its rate between one frame and the next, as an acceleration. */
function jolt(heights: number[]): number {
  let most = 0;
  for (let i = 2; i < heights.length; i++) most = Math.max(most, Math.abs(heights[i] - 2 * heights[i - 1] + heights[i - 2]) / (F * F));
  return most;
}

describe('the chairlift’s camera', () => {
  const frames = ride();

  it('rides the whole lift', () => {
    expect(frames.length).toBeGreaterThan(60 * 12);
  });

  it('takes the kink in the rope at each tower as a swell: a fraction of the jolt the chair itself gets', () => {
    const chair = jolt(frames.map((f) => f.seat[2]));
    const camera = jolt(frames.map((f) => f.eye[2]));
    // The chair's rope changes slope in one frame at a tower.
    expect(chair).toBeGreaterThan(1500);
    expect(camera).toBeLessThan(chair / 12);
    expect(camera).toBeLessThan(260);
  });

  it('tips its view slowly: never more than about a dozen degrees in a second', () => {
    let most = 0;
    let mostChange = 0;
    const pitch = frames.map((f) => Math.asin(f.forward[2]));
    for (let i = 1; i < pitch.length; i++) most = Math.max(most, Math.abs(pitch[i] - pitch[i - 1]) / F);
    for (let i = 2; i < pitch.length; i++) mostChange = Math.max(mostChange, Math.abs(pitch[i] - 2 * pitch[i - 1] + pitch[i - 2]) / (F * F));
    expect(most).toBeLessThan(0.25);
    expect(mostChange).toBeLessThan(1.2);
    // It looks up the line the whole way: it does not turn.
    for (const f of frames) expect(Math.atan2(f.forward[1], f.forward[0])).toBeCloseTo(Math.atan2(frames[0].forward[1], frames[0].forward[0]), 6);
  });

  it('is never in the snow, and passes every tower with room', () => {
    for (const f of frames) {
      expect(f.eye[2]).toBeGreaterThanOrEqual(terrainHeight(f.eye[0], f.eye[1]) + LIFT_SHOT.clearance - 1);
      for (const tower of LIFT_TOWERS) expect(Math.hypot(f.eye[0] - tower.pos.x, f.eye[1] - tower.pos.y)).toBeGreaterThan(LIFT_ROPE.offset + 12);
    }
  });

  it('keeps the rider in the picture, below the middle and ahead of the lens', () => {
    for (const f of frames) {
      const d = f.seat.map((v, i) => v - f.eye[i]);
      const ahead = d[0] * f.forward[0] + d[1] * f.forward[1] + d[2] * f.forward[2];
      expect(ahead).toBeGreaterThan(60);
      const off = Math.acos(Math.min(1, ahead / Math.hypot(d[0], d[1], d[2])));
      expect(off).toBeLessThan(0.36);
    }
  });

  it('sits where it is meant to on a steady pull: above the rider by its height, with nothing lagging', () => {
    const shot = new LiftShot();
    // A rope climbing at a steady one in two.
    const height = (d: number): number => 2000 + d * 0.5;
    shot.step({ dt: F, x: 1000, y: 1000, height, heading, out, speed: 200, ground: () => 0, aspect: 1.6 });
    for (let i = 1; i < 300; i++) shot.step({ dt: F, x: 1000, y: 1000, height: (d) => height(d + i * F * 200), heading, out, speed: 200, ground: () => 0, aspect: 1.6 });
    // A spring alone would hang about thirty below it on this climb.
    expect(Math.abs(shot.eye[2] - (2000 + 299 * F * 200 * 0.5 + LIFT_SHOT.above))).toBeLessThan(2);
    shot.snap();
    shot.step({ dt: F, x: 1000, y: 1000, height, heading, out, speed: 200, ground: () => 0, aspect: 1.6 });
    expect(shot.eye[2]).toBeCloseTo(2000 + LIFT_SHOT.above, 6);
    // And it looks at the rider's own height up the line, so the rider is below the middle of the picture.
    expect(shot.forward[2]).toBeLessThan(0);
  });

  it('rises early for snow coming up under it and comes back down slowly, eased both ways', () => {
    const shot = new LiftShot();
    const flat = { dt: F, x: 0, y: 0, height: () => 100, heading: 0, speed: 0, out: 1 as const, aspect: 1.6 };
    shot.step({ ...flat, ground: () => 0 });
    const rest = shot.eye[2];
    // A bank as high as the camera, all at once.
    const heights: number[] = [];
    for (let i = 0; i < 240; i++) {
      shot.step({ ...flat, ground: () => rest });
      heights.push(shot.eye[2]);
    }
    expect(heights[0] - rest).toBeLessThan(2);
    expect(heights[239]).toBeGreaterThan(rest + LIFT_SHOT.clearance);
    for (let i = 1; i < heights.length; i++) expect(heights[i]).toBeGreaterThanOrEqual(heights[i - 1] - 1e-9);
    shot.snap();
    shot.step({ ...flat, ground: () => rest });
    expect(shot.eye[2]).toBeGreaterThanOrEqual(rest + LIFT_SHOT.clearance);
  });
});
