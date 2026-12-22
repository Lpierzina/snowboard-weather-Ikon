// THE REPLAY'S TAPE AND ITS HERO CAMERA: the last few seconds of the Lead, cut to a clip, played slowest at the
// peak, through a camera from the side, from below the landing or swinging round them, whichever sees them clearly.
import { describe, expect, it } from 'vitest';
import { REPLAY_RULES } from '../src/sim/replay-rules';
import { REPLAY, ReplayTape, clipAt, pickShot, replayLength, sampleAt, shotFrame, type ReplaySample, type ShotWorld } from '../src/game/replay';

/** A jump down a plain slope: off a lip at 2 s, a second and a half in the air, 36 high at the peak. */
function jump(): ReplaySample<number>[] {
  const out: ReplaySample<number>[] = [];
  for (let t = 0; t <= 4.5 + 1e-9; t += 1 / 60) {
    const air = t >= 2 && t <= 3.5 ? Math.sin(((t - 2) / 1.5) * Math.PI) * 36 : 0;
    out.push({ t, x: 160 * t, y: 0, h: air, heading: 0, speed: 160, pose: Math.round(t * 60) });
  }
  return out;
}
const slope: ShotWorld = { ground: (x) => 900 - x * 0.35, clear: () => true };

describe('the replay tape', () => {
  it('keeps the last few seconds and no more, and starts again if the clock goes back', () => {
    const tape = new ReplayTape<number>();
    for (let t = 0; t <= 8 + 1e-9; t += 1 / 60) tape.push({ t, x: 160 * t, y: 0, h: 0, heading: 0, speed: 160, pose: 0 });
    const span = tape.span()!;
    expect(span.to).toBeCloseTo(8, 5);
    expect(span.to - span.from).toBeLessThanOrEqual(REPLAY.keep + 1 / 60);
    expect(span.to - span.from).toBeGreaterThan(REPLAY.keep - 0.1);
    tape.push({ t: 0, x: 0, y: 0, h: 0, heading: 0, speed: 0, pose: 0 });
    expect(tape.length).toBe(1);
  });

  it('cuts a clip, and reads a place between samples with the pose of the nearer one', () => {
    const tape = new ReplayTape<number>();
    for (const s of jump()) tape.push(s);
    const clip = tape.clip(1.6, 4.1);
    expect(clip[0].t).toBeGreaterThanOrEqual(1.6 - 1e-6);
    expect(clip[clip.length - 1].t).toBeLessThanOrEqual(4.1 + 1e-6);
    const mid = sampleAt(clip, 0.5);
    expect(mid.x).toBeCloseTo(160 * mid.t, 3);
    expect(mid.pose).toBe(Math.round(mid.t * 60));
  });

  it('runs about three seconds on screen, the middle slower than life and the ends faster', () => {
    expect(replayLength(0.5)).toBe(REPLAY_RULES.length.shortest);
    expect(replayLength(2.5)).toBeGreaterThan(REPLAY_RULES.length.shortest);
    expect(replayLength(9)).toBe(REPLAY_RULES.length.longest.crash);
    expect(replayLength(9, 'jump')).toBe(REPLAY_RULES.length.longest.jump);
    expect(clipAt(0)).toBe(0);
    expect(clipAt(1)).toBeCloseTo(1, 9);
    expect(clipAt(0.5)).toBeCloseTo(0.5, 9);
    const rate = (u: number): number => (clipAt(u + 1e-4) - clipAt(u - 1e-4)) / 2e-4;
    expect(rate(0.5)).toBeLessThan(0.5);
    expect(rate(0.05)).toBeGreaterThan(1.3);
    // It never runs backwards.
    for (let u = 0; u < 1; u += 0.01) expect(clipAt(u + 0.01)).toBeGreaterThanOrEqual(clipAt(u));
  });
});

describe('the hero camera', () => {
  const clip = jump().filter((s) => s.t >= 1.6 && s.t <= 4.1);

  it('from the side stands off the peak across the line, still, above the snow, and turns to keep them', () => {
    const a = shotFrame('side', clip, 0, 1, slope);
    const b = shotFrame('side', clip, 1, 1, slope);
    expect(a.eye).toEqual(b.eye);
    expect(Math.abs(a.eye[1])).toBeGreaterThanOrEqual(REPLAY.side.near);
    expect(a.eye[0]).toBeCloseTo(160 * 2.75, -1);
    expect(a.eye[2]).toBeGreaterThan(slope.ground(a.eye[0], a.eye[1]));
    expect(a.focus[0]).toBeLessThan(b.focus[0]);
    // The other side is the other side.
    expect(Math.sign(shotFrame('side', clip, 0, -1, slope).eye[1])).toBe(-Math.sign(a.eye[1]));
  });

  it('from below stands on past the landing, low, looking back up at them, and the swing goes round them', () => {
    const below = shotFrame('below', clip, 0.5, 1, slope);
    expect(below.eye[0]).toBeGreaterThan(clip[clip.length - 1].x);
    expect(below.eye[2] - slope.ground(below.eye[0], below.eye[1])).toBeCloseTo(REPLAY.below.up, 5);
    const start = shotFrame('orbit', clip, 0, 1, slope);
    const end = shotFrame('orbit', clip, 1, 1, slope);
    const bearing = (f: typeof start): number => Math.atan2(f.eye[1] - f.focus[1], f.eye[0] - f.focus[0]);
    let turned = bearing(end) - bearing(start);
    while (turned > Math.PI) turned -= 2 * Math.PI;
    while (turned < -Math.PI) turned += 2 * Math.PI;
    expect(Math.abs(Math.abs(turned) - REPLAY.orbit.sweep)).toBeLessThan(0.05);
    for (const f of [start, end]) expect(Math.hypot(f.eye[0] - f.focus[0], f.eye[1] - f.focus[1])).toBeCloseTo(REPLAY.orbit.radius, 3);
  });

  it('takes the shot asked for when it sees them, the next one that does when not, and the high shot when none does', () => {
    expect(pickShot(clip, 'below', slope)).toEqual({ shot: 'below', side: 1 });
    // A wall of trees along one side of the line: the side shot goes to the other side.
    const wall: ShotWorld = { ground: slope.ground, clear: (from) => from[1] < 0 };
    expect(pickShot(clip, 'side', wall)).toEqual({ shot: 'side', side: -1 });
    // Nothing sees anything.
    expect(pickShot(clip, 'side', { ground: slope.ground, clear: () => false })).toEqual({ shot: 'high', side: 1 });
  });
});
