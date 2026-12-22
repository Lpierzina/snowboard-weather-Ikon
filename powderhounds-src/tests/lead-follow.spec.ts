import { describe, expect, it } from 'vitest';
import {
  CONTROL_RELATCH, ControlFrame, LEAD_CAMERAS, LEAD_CAMERA_NAME, LEAD_FOLLOW, LeadFollowRig, NORTH_UP, carveSide, leadCameraOf, leadCameraPatch,
  nextLeadCamera, onTheSnow, resolveLeadCamera, savedLeadCamera, steerToWorld, wrapAngle,
} from '../src/app/camera';
import type { LeadFollowInput, LeadTravel } from '../src/app/camera';
import { gamepadSettings } from '../src/app/gamepad';
import { ChaseRig, type RigInput, wrap } from '../src/game/chase/rig';

const DOWN = LEAD_FOLLOW.downhill;
const UP = NORTH_UP;
const HARDWARE = { available: true, software: false };
const SOFTWARE = { available: true, software: true };
const NONE = { available: false, software: false };
const unit = (angle: number) => ({ x: Math.cos(angle), y: Math.sin(angle) });

describe("The Lead's four cameras", () => {
  it('steps Third-Person, the two from above, First-Person and round again, and names each', () => {
    expect(LEAD_CAMERAS).toEqual(['follow', 'elevated', 'tactical', 'first']);
    expect(nextLeadCamera('follow')).toBe('elevated');
    expect(nextLeadCamera('elevated')).toBe('tactical');
    expect(nextLeadCamera('tactical')).toBe('first');
    expect(nextLeadCamera('first')).toBe('follow');
    expect(LEAD_CAMERA_NAME).toEqual({ follow: 'Third-Person Follow', elevated: 'Elevated Guided View', tactical: 'Tactical Top-Down', first: 'First-Person' });
  });

  it('steps over Third-Person Follow and First-Person where they cannot be drawn', () => {
    expect(nextLeadCamera('elevated', false)).toBe('tactical');
    expect(nextLeadCamera('tactical', false)).toBe('elevated');
    expect(nextLeadCamera('first', false)).toBe('elevated');
  });

  it('draws First-Person in the same 3-D picture as Third-Person, and stands a view from above in for it the same way', () => {
    expect(onTheSnow('follow')).toBe(true);
    expect(onTheSnow('first')).toBe(true);
    expect(onTheSnow('elevated')).toBe(false);
    expect(onTheSnow('tactical')).toBe(false);
    const first = savedLeadCamera({ leadView: 'first', camera: 'classic' });
    expect(first).toEqual({ leadView: 'first', camera: 'classic', cameraChosen: true });
    expect(resolveLeadCamera(first, HARDWARE)).toBe('first');
    expect(resolveLeadCamera(first, NONE)).toBe('tactical');
    expect(leadCameraPatch('first')).toEqual({ leadView: 'first', cameraChosen: true });
  });

  it('reads the mode out of the two settings older saves already hold, and writes it back as a choice', () => {
    expect(leadCameraOf({ leadView: 'follow', camera: 'classic' })).toBe('follow');
    expect(leadCameraOf({ leadView: 'elevated', camera: 'cinematic' })).toBe('elevated');
    expect(leadCameraOf({ leadView: 'elevated', camera: 'classic' })).toBe('tactical');
    for (const mode of LEAD_CAMERAS) {
      const patch = leadCameraPatch(mode);
      expect(patch.cameraChosen).toBe(true);
      expect(leadCameraOf({ leadView: 'elevated', camera: 'cinematic', ...patch })).toBe(mode);
    }
    // Picking follow or First-Person leaves the view from above as it was, for where it has to stand in.
    expect(leadCameraPatch('follow')).not.toHaveProperty('camera');
    expect(leadCameraPatch('first')).not.toHaveProperty('camera');
  });

  it('opens a new game on Third-Person Follow', () => {
    for (const saved of [null, undefined, {}]) {
      expect(savedLeadCamera(saved)).toEqual({ leadView: 'follow', camera: 'cinematic', cameraChosen: false });
    }
    expect(resolveLeadCamera(savedLeadCamera(null), HARDWARE)).toBe('follow');
  });

  it('keeps every camera a saved game shows the player picked', () => {
    // Follow and the top-down classic camera were never written by default: each is a choice.
    expect(savedLeadCamera({ leadView: 'follow', camera: 'cinematic' })).toEqual({ leadView: 'follow', camera: 'cinematic', cameraChosen: true });
    expect(savedLeadCamera({ leadView: 'elevated', camera: 'classic' })).toEqual({ leadView: 'elevated', camera: 'classic', cameraChosen: true });
    expect(savedLeadCamera({ camera: 'classic' })).toEqual({ leadView: 'elevated', camera: 'classic', cameraChosen: true });
    expect(resolveLeadCamera(savedLeadCamera({ camera: 'classic' }), HARDWARE)).toBe('tactical');
    // Anything picked since choices were recorded comes back as it was, the Elevated Guided View included.
    for (const mode of LEAD_CAMERAS) {
      const saved = { leadView: 'elevated', camera: 'cinematic', ...leadCameraPatch(mode) };
      const loaded = savedLeadCamera(JSON.parse(JSON.stringify(saved)));
      expect(loaded.cameraChosen).toBe(true);
      expect(resolveLeadCamera(loaded, HARDWARE)).toBe(mode);
    }
  });

  it('gives the new default to an old save holding only the old default', () => {
    // Every old save wrote this pair, picked or not, so it is not evidence of a choice.
    const old = savedLeadCamera(JSON.parse('{"leadView":"elevated","camera":"cinematic","sound":false}'));
    expect(old).toEqual({ leadView: 'follow', camera: 'cinematic', cameraChosen: false });
    expect(resolveLeadCamera(old, HARDWARE)).toBe('follow');
  });

  it('ignores a saved camera it does not know', () => {
    expect(savedLeadCamera({ leadView: 'orbit', camera: 7, cameraChosen: 'yes' })).toEqual({ leadView: 'follow', camera: 'cinematic', cameraChosen: false });
    expect(savedLeadCamera({ leadView: 'orbit', cameraChosen: true })).toEqual({ leadView: 'follow', camera: 'cinematic', cameraChosen: false });
  });

  it('stands a view from above in for Third-Person Follow where it cannot be drawn, without forgetting the choice', () => {
    const chosen = savedLeadCamera({ leadView: 'follow', camera: 'classic' });
    expect(resolveLeadCamera(chosen, NONE)).toBe('tactical');
    expect(resolveLeadCamera({ ...chosen, camera: 'cinematic' }, NONE)).toBe('elevated');
    expect(leadCameraOf(chosen)).toBe('follow');
    expect(resolveLeadCamera(chosen, HARDWARE)).toBe('follow');
  });

  it('does not open on Third-Person Follow without graphics hardware, but shows it once picked', () => {
    expect(resolveLeadCamera(savedLeadCamera(null), SOFTWARE)).toBe('elevated');
    expect(resolveLeadCamera({ ...savedLeadCamera(null), ...leadCameraPatch('follow') }, SOFTWARE)).toBe('follow');
  });
});

/** A Lead moving the way they face at `speed`, stepped for `seconds`. */
function travel(rig: LeadFollowRig, seconds: number, o: { travel: LeadTravel; angle: number; speed: number; from?: { x: number; y: number } } & Partial<LeadFollowInput>): { x: number; y: number } {
  const dt = 1 / 60;
  const pos = { ...(o.from ?? { x: 2000, y: 2000 }) };
  const facing = unit(o.angle);
  const { from: _from, angle: _angle, ...rest } = o;
  for (let t = 0; t < seconds; t += dt) {
    pos.x += facing.x * o.speed * dt;
    pos.y += facing.y * o.speed * dt;
    rig.step({ dt, reducedMotion: false, pos, facing, ...rest, speed: o.travel === 'ride' ? o.speed : undefined });
  }
  return pos;
}

describe('Third-Person Follow: where behind the Lead is', () => {
  it('starts straight behind, whichever way the Lead is going', () => {
    for (const [mode, angle, want] of [['walk', UP, UP], ['drive', 0.4, 0.4], ['ride', 0.4, DOWN]] as const) {
      const rig = new LeadFollowRig();
      rig.step({ dt: 1 / 60, reducedMotion: false, pos: { x: 0, y: 0 }, facing: unit(angle), travel: mode, speed: mode === 'ride' ? 0 : undefined });
      expect(rig.yaw).toBeCloseTo(want, 6);
      expect(rig.orbit).toBe(0);
    }
  });

  it('looks down the fall line for a rider and swings only part of the way with their line', () => {
    const rig = new LeadFollowRig();
    travel(rig, 3, { travel: 'ride', angle: DOWN, speed: 40 });
    expect(rig.yaw).toBeCloseTo(DOWN, 3);
    // A hard traverse to the east at speed: the camera leans with it, and stops well short of side-on.
    travel(rig, 4, { travel: 'ride', angle: 0, speed: 60 });
    expect(wrapAngle(rig.yaw - DOWN)).toBeCloseTo(-LEAD_FOLLOW.rideSwing, 2);
    // Slowly, it does not swing at all: a rider picking their way across is still seen from up the hill.
    travel(rig, 4, { travel: 'ride', angle: 0, speed: 2 });
    expect(rig.yaw).toBeCloseTo(DOWN, 2);
    expect(rig.reference).toBe(DOWN);
  });

  it('comes round behind a Lead walking back up the hill, so they are not seen from the front', () => {
    // The fault this replaces: the camera was pinned looking down the mountain, and anyone going up it walked at the lens.
    const rig = new LeadFollowRig();
    travel(rig, 1, { travel: 'walk', angle: DOWN, speed: 40 });
    expect(rig.yaw).toBeCloseTo(DOWN, 2);
    travel(rig, 6, { travel: 'walk', angle: UP + 0.3, speed: 40 });
    expect(Math.abs(wrapAngle(rig.yaw - (UP + 0.3)))).toBeLessThan(0.05);
    expect(Math.cos(wrapAngle(rig.yaw - (UP + 0.3)))).toBeGreaterThan(0.99);
  });

  it('follows a slow uphill hike too, and leaves a Lead who only turns on the spot alone', () => {
    const rig = new LeadFollowRig();
    const from = travel(rig, 1, { travel: 'walk', angle: DOWN, speed: 40 });
    // Turning to look at something, without walking that way.
    travel(rig, 3, { travel: 'walk', angle: 0, speed: 0, from });
    expect(rig.yaw).toBeCloseTo(DOWN, 2);
    travel(rig, 8, { travel: 'walk', angle: 0, speed: 9, from });
    expect(Math.abs(wrapAngle(rig.yaw))).toBeLessThan(0.06);
  });

  it('does not whip round through a Lead who turns straight back at the lens', () => {
    const rig = new LeadFollowRig();
    travel(rig, 1, { travel: 'walk', angle: DOWN, speed: 40 });
    const pos = travel(rig, 0.25, { travel: 'walk', angle: UP + 0.02, speed: 40 });
    // A quarter of a second on, it is not a fifth of the way round. Turning as fast as it follows a bend it would be half way.
    expect(Math.abs(wrapAngle(rig.yaw - DOWN))).toBeLessThan(0.6);
    expect(Math.abs(wrapAngle(rig.yaw - DOWN))).toBeGreaterThan(0);
    travel(rig, 9, { travel: 'walk', angle: UP + 0.02, speed: 40, from: pos });
    expect(Math.abs(wrapAngle(rig.yaw - UP))).toBeLessThan(0.08);
  });

  it('stays behind a snowmobile wherever it is pointed, moving or not', () => {
    const rig = new LeadFollowRig();
    travel(rig, 1, { travel: 'drive', angle: DOWN, speed: 0 });
    travel(rig, 4, { travel: 'drive', angle: UP, speed: 120 });
    expect(Math.abs(wrapAngle(rig.yaw - UP))).toBeLessThan(0.03);
    expect(rig.speed).toBeGreaterThan(100);
    // Stopped and swung round on the spot, it still comes round.
    travel(rig, 6, { travel: 'drive', angle: 0.5, speed: 0 });
    expect(Math.abs(wrapAngle(rig.yaw - 0.5))).toBeLessThan(0.05);
    expect(rig.reference).toBe(rig.yaw);
  });

  it('is put straight behind when the Lead is set down somewhere else or changes how they travel', () => {
    const rig = new LeadFollowRig();
    const at = travel(rig, 2, { travel: 'walk', angle: 0, speed: 40 });
    rig.step({ dt: 1 / 60, reducedMotion: false, pos: { x: at.x + 900, y: at.y - 700 }, facing: unit(2.2), travel: 'walk' });
    expect(rig.yaw).toBeCloseTo(2.2, 6);
    expect(rig.speed).toBe(0);
    // Mounting a sled that points another way: the camera is behind the sled, eased round to it.
    travel(rig, 4, { travel: 'drive', angle: -1, speed: 0, from: { x: at.x + 900, y: at.y - 700 } });
    expect(Math.abs(wrapAngle(rig.yaw + 1))).toBeLessThan(0.05);
  });

  it('cuts a wide turn with reduced motion, and eases a narrow one', () => {
    const rig = new LeadFollowRig();
    travel(rig, 1, { travel: 'drive', angle: DOWN, speed: 60 });
    rig.step({ dt: 1 / 60, reducedMotion: true, pos: { x: 0, y: 0 }, facing: unit(UP), travel: 'drive' });
    rig.step({ dt: 1 / 60, reducedMotion: true, pos: { x: 0, y: 0 }, facing: unit(UP), travel: 'drive' });
    expect(Math.abs(wrapAngle(rig.yaw - UP))).toBeLessThan(1e-6);
    rig.step({ dt: 1 / 60, reducedMotion: true, pos: { x: 0, y: 0 }, facing: unit(UP + 0.6), travel: 'drive' });
    expect(wrapAngle(rig.yaw - UP)).toBeGreaterThan(0);
    expect(wrapAngle(rig.yaw - UP)).toBeLessThan(0.1);
  });

  it('survives input that is not a number', () => {
    const rig = new LeadFollowRig();
    rig.step({ dt: NaN, reducedMotion: false, pos: { x: 0, y: 0 }, facing: { x: NaN, y: NaN }, travel: 'walk', look: { x: NaN, y: Infinity } });
    rig.step({ dt: 1 / 60, reducedMotion: false, pos: { x: 0, y: 0 }, facing: { x: 0, y: 0 }, travel: 'drive', speed: NaN });
    for (const n of [rig.yaw, rig.orbit, rig.pitch, rig.speed, rig.reference, rig.viewYaw]) expect(Number.isFinite(n)).toBe(true);
  });
});

describe('Third-Person Follow: the right stick', () => {
  const riding = { travel: 'ride' as const, angle: DOWN, speed: 40 };
  const standing = { travel: 'ride' as const, angle: DOWN, speed: 0 };

  it('turns and tips the view, and leaves it where it was let go', () => {
    const rig = new LeadFollowRig();
    travel(rig, 0.5, standing);
    travel(rig, 0.4, { ...standing, look: { x: 1, y: 0.5 } });
    travel(rig, 0.4, { ...standing, look: { x: 0, y: 0 } });
    const turned = rig.orbit;
    const tipped = rig.pitch;
    expect(turned).toBeCloseTo(0.4 * LEAD_FOLLOW.orbitRate, 1);
    expect(tipped).toBeCloseTo(0.4 * 0.5 * LEAD_FOLLOW.tiltRate, 1);
    expect(rig.turned).toBe(true);
    // Let go, standing still: nothing springs back.
    travel(rig, 5, { ...standing, look: { x: 0, y: 0 } });
    expect(rig.orbit).toBe(turned);
    expect(rig.pitch).toBe(tipped);
    // And it turns the other way just as well, all the way round to looking back up the hill.
    travel(rig, 4, { ...standing, look: { x: -1, y: 0 } });
    expect(rig.orbit).toBeCloseTo(-LEAD_FOLLOW.orbitMost, 2);
  });

  it('never changes which way the controls are read, however far it is turned', () => {
    const rig = new LeadFollowRig();
    travel(rig, 0.5, riding);
    const reference = rig.reference;
    travel(rig, 1, { ...riding, look: { x: 1, y: 0 } });
    expect(Math.abs(rig.orbit)).toBeGreaterThan(1.5);
    expect(rig.reference).toBe(reference);
    expect(rig.viewYaw).not.toBeCloseTo(reference, 1);
    // On foot the reference is the camera's own yaw, still without the stick's turn.
    const walk = new LeadFollowRig();
    travel(walk, 1, { travel: 'walk', angle: 0.7, speed: 30 });
    travel(walk, 0.5, { travel: 'walk', angle: 0.7, speed: 0, look: { x: 1, y: 0 } });
    expect(walk.orbit).toBeGreaterThan(1);
    expect(walk.reference).toBeCloseTo(0.7, 2);
  });

  it('goes back behind the Lead by itself once they are moving and the stick has been let go', () => {
    const rig = new LeadFollowRig();
    travel(rig, 0.5, riding);
    travel(rig, 0.4, { ...riding, look: { x: 1, y: 1 } });
    const turned = rig.orbit;
    // Not at once: the player gets to look.
    travel(rig, 0.3, { ...riding, look: null });
    expect(rig.orbit).toBeGreaterThan(turned * 0.95);
    travel(rig, 4, { ...riding, look: null });
    expect(rig.orbit).toBe(0);
    expect(rig.pitch).toBe(0);
    expect(rig.turned).toBe(false);
  });

  it('stays turned when automatic recentring is off, and while the stick is still held', () => {
    const off = new LeadFollowRig();
    travel(off, 0.5, riding);
    travel(off, 0.4, { ...riding, look: { x: 1, y: 0 } });
    travel(off, 0.4, { ...riding, look: null, autoRecenter: false });
    const turned = off.orbit;
    expect(turned).toBeGreaterThan(0.9);
    travel(off, 6, { ...riding, look: null, autoRecenter: false });
    expect(off.orbit).toBe(turned);

    const held = new LeadFollowRig();
    travel(held, 0.5, riding);
    travel(held, 6, { ...riding, look: { x: 0.2, y: 0 } });
    expect(held.orbit).toBeGreaterThan(1);
  });

  it('is put back at once by the recentre button, and a stick still held waits to be let go', () => {
    const rig = new LeadFollowRig();
    travel(rig, 0.5, { ...standing, recenter: 3 });
    travel(rig, 0.5, { ...standing, look: { x: 1, y: 1 }, recenter: 3 });
    expect(rig.turned).toBe(true);
    travel(rig, 0.6, { ...standing, look: { x: 1, y: 1 }, recenter: 4 });
    expect(rig.orbit).toBeCloseTo(0, 3);
    expect(rig.pitch).toBeCloseTo(0, 3);
    expect(rig.turned).toBe(false);
    // Let go and pushed again, it turns again.
    travel(rig, 0.1, { ...standing, look: null, recenter: 4 });
    travel(rig, 0.3, { ...standing, look: { x: 1, y: 0 }, recenter: 4 });
    expect(rig.orbit).toBeGreaterThan(0.5);
  });

  it('does not take the first recentre count it sees for a press', () => {
    const rig = new LeadFollowRig();
    travel(rig, 0.3, { ...standing, look: { x: 1, y: 0 } });
    travel(rig, 0.4, { ...standing, look: null, recenter: 12 });
    expect(rig.orbit).toBeCloseTo(0.3 * LEAD_FOLLOW.orbitRate, 1);
    expect(rig.turned).toBe(true);
  });

  it('turns more slowly with reduced motion, with no easing', () => {
    const rig = new LeadFollowRig();
    const slow = new LeadFollowRig();
    for (const [r, reducedMotion] of [[rig, false], [slow, true]] as const) {
      travel(r, 0.2, { ...standing, reducedMotion });
      travel(r, 0.5, { ...standing, reducedMotion, look: { x: 1, y: 0 } });
    }
    expect(slow.orbit).toBeGreaterThan(0.5);
    expect(slow.orbit).toBeLessThan(rig.orbit);
    expect(slow.orbit / (0.5 * LEAD_FOLLOW.orbitRate)).toBeCloseTo(LEAD_FOLLOW.reducedLook, 1);
  });
});

describe('Third-Person Follow: the rear glance', () => {
  const riding = { travel: 'ride' as const, angle: DOWN, speed: 40 };

  it('looks straight back while it is held and comes back to where the view was', () => {
    const rig = new LeadFollowRig();
    travel(rig, 0.5, riding);
    const reference = rig.reference;
    const yaw = rig.yaw;
    travel(rig, 0.8, { ...riding, rear: true });
    expect(Math.abs(rig.orbit)).toBeCloseTo(Math.PI, 3);
    expect(Math.abs(wrapAngle(rig.viewYaw - yaw))).toBeCloseTo(Math.PI, 2);
    expect(rig.glancing).toBe(true);
    // The picture is looking up the hill. Nothing the controls are read against has moved.
    expect(rig.reference).toBe(reference);
    expect(rig.yaw).toBeCloseTo(yaw, 6);
    travel(rig, 0.8, { ...riding, rear: false });
    expect(rig.orbit).toBe(0);
    expect(rig.glancing).toBe(false);
  });

  it('swings round, never cuts, and goes the shorter way from where the stick left the view', () => {
    const rig = new LeadFollowRig();
    travel(rig, 0.5, riding);
    travel(rig, 0.5, { ...riding, look: { x: -1, y: 0 } });
    travel(rig, 0.4, { ...riding, look: null, autoRecenter: false });
    const turned = rig.orbit;
    expect(turned).toBeLessThan(-1);
    let last = rig.orbit;
    let widest = 0;
    for (let i = 0; i < 40; i++) {
      travel(rig, 1 / 60, { ...riding, rear: true });
      widest = Math.max(widest, Math.abs(rig.orbit - last));
      expect(rig.orbit).toBeLessThanOrEqual(last + 1e-9);
      last = rig.orbit;
    }
    expect(widest).toBeLessThanOrEqual(LEAD_FOLLOW.rearSpeed / 60 + 1e-9);
    expect(rig.orbit).toBeCloseTo(-Math.PI, 2);
    // Let go, it is back where the stick had left it, not behind the Lead.
    travel(rig, 1, { ...riding, rear: false, autoRecenter: false });
    expect(rig.orbit).toBe(turned);
    expect(rig.glancing).toBe(false);
  });

  it('holds off the automatic recentring while the player is looking back', () => {
    const rig = new LeadFollowRig();
    travel(rig, 0.5, riding);
    travel(rig, 0.4, { ...riding, look: { x: 1, y: 0 } });
    travel(rig, 0.4, { ...riding, look: null, autoRecenter: false });
    const turned = rig.orbit;
    expect(turned).toBeGreaterThan(0.9);
    travel(rig, 3, { ...riding, rear: true });
    travel(rig, 1, { ...riding, rear: false, autoRecenter: false });
    expect(rig.orbit).toBe(turned);
  });

  it('is a cut with reduced motion', () => {
    const rig = new LeadFollowRig();
    travel(rig, 0.2, { ...riding, reducedMotion: true });
    travel(rig, 1 / 60, { ...riding, reducedMotion: true, rear: true });
    expect(Math.abs(rig.orbit)).toBe(Math.PI);
    travel(rig, 1 / 60, { ...riding, reducedMotion: true, rear: false });
    expect(rig.orbit).toBe(0);
  });
});

describe('What a direction on the stick means', () => {
  it('is the same axes under any view from above, and their exact opposites looking down the mountain', () => {
    const v = { x: 0.37, y: -0.81 };
    expect(steerToWorld(v, NORTH_UP)).toEqual(v);
    expect(steerToWorld(v, DOWN)).toEqual({ x: -v.x, y: -v.y });
    expect(Math.hypot(steerToWorld({ x: 0, y: 0 }, 1.1).x, steerToWorld({ x: 0, y: 0 }, 1.1).y)).toBe(0);
  });

  it('sends up on the stick away from the camera and right to its right, whichever way the picture faces', () => {
    for (const yaw of [0, 0.4, 1.2, DOWN, 2.6, -2.2, UP, -0.7]) {
      const ahead = steerToWorld({ x: 0, y: -1 }, yaw);
      expect(ahead.x).toBeCloseTo(Math.cos(yaw), 9);
      expect(ahead.y).toBeCloseTo(Math.sin(yaw), 9);
      // To the right of someone looking along `yaw`, with y down the map.
      const right = steerToWorld({ x: 1, y: 0 }, yaw);
      expect(right.x).toBeCloseTo(-Math.sin(yaw), 9);
      expect(right.y).toBeCloseTo(Math.cos(yaw), 9);
      const half = steerToWorld({ x: 0.3, y: 0.4 }, yaw);
      expect(Math.hypot(half.x, half.y)).toBeCloseTo(0.5, 9);
    }
  });

  it('puts a carve to the right of the stick on the right of the picture', () => {
    expect(carveSide(NORTH_UP)).toBe(1);
    expect(carveSide(DOWN)).toBe(-1);
    expect(carveSide(DOWN + 0.8)).toBe(-1);
    expect(carveSide(UP - 0.8)).toBe(1);
  });

  it('reads a new press against the picture on screen', () => {
    const frame = new ControlFrame();
    expect(frame.update(DOWN, 0, 0)).toBe(DOWN);
    expect(frame.update(DOWN, 0, -1)).toBe(DOWN);
    frame.update(NORTH_UP, 0, 0);
    expect(frame.update(NORTH_UP, 0, -1)).toBe(NORTH_UP);
  });

  it('keeps a held direction going the same way on the mountain when the picture changes under it', () => {
    // Riding down the hill in the follow view with W held, and the follow camera gives way to the view from above.
    const frame = new ControlFrame();
    const held = { x: 0, y: -1 };
    const before = steerToWorld(held, frame.update(DOWN, held.x, held.y));
    expect(before).toEqual({ x: 0, y: 1 });
    for (const picture of [NORTH_UP, DOWN, NORTH_UP, 0.3]) {
      expect(steerToWorld(held, frame.update(picture, held.x, held.y))).toEqual(before);
    }
  });

  it('does not stay reversed: the next direction the hands take is read against the picture as it is', () => {
    // The fault this replaces. The old frame was sampled only with every key up, so a player who kept one key or
    // another down across a camera change steered a mirror image of the screen until they let go of everything.
    const frame = new ControlFrame();
    frame.update(DOWN, 0, -1);
    // The picture is now the view from above, and W is still down. A is pressed as well: a new direction.
    const turned = frame.update(NORTH_UP, -Math.SQRT1_2, -Math.SQRT1_2);
    expect(turned).toBe(NORTH_UP);
    expect(steerToWorld({ x: -Math.SQRT1_2, y: -Math.SQRT1_2 }, turned)).toEqual({ x: -Math.SQRT1_2, y: -Math.SQRT1_2 });
    // W comes up, A stays: another new direction, still the screen's.
    expect(steerToWorld({ x: -1, y: 0 }, frame.update(NORTH_UP, -1, 0))).toEqual({ x: -1, y: 0 });
    // Rolling from one key to the next with never a moment of nothing held: every one of them agrees with the screen.
    for (const [x, y] of [[0, 1], [1, 0], [0, -1], [-1, 0]] as const) {
      expect(steerToWorld({ x, y }, frame.update(NORTH_UP, x, y))).toEqual({ x, y });
    }
  });

  it('lets a held stick wander a little without re-reading it, and re-reads it past that', () => {
    const frame = new ControlFrame();
    frame.update(DOWN, 0, -1);
    const small = CONTROL_RELATCH * 0.8;
    expect(frame.update(NORTH_UP, Math.sin(small), -Math.cos(small))).toBe(DOWN);
    const wide = CONTROL_RELATCH * 1.2;
    expect(frame.update(NORTH_UP, Math.sin(wide), -Math.cos(wide))).toBe(NORTH_UP);
  });

  it('keeps a walker going one way while the camera comes round behind them', () => {
    // Left on the stick, on foot, camera looking down the mountain: the Lead walks to screen-left and goes on that
    // way as the camera swings round to follow. Read against the camera every frame, they would walk in a circle.
    const rig = new LeadFollowRig();
    const frame = new ControlFrame();
    const pos = { x: 1000, y: 1000 };
    let facing = unit(DOWN);
    rig.step({ dt: 1 / 60, reducedMotion: false, pos, facing, travel: 'walk' });
    const first = steerToWorld({ x: -1, y: 0 }, frame.update(rig.reference, -1, 0));
    // Screen-left looking south is east.
    expect(first.x).toBeCloseTo(1, 9);
    for (let i = 0; i < 360; i++) {
      const move = steerToWorld({ x: -1, y: 0 }, frame.update(rig.reference, -1, 0));
      expect(move.x).toBeCloseTo(first.x, 9);
      expect(move.y).toBeCloseTo(first.y, 9);
      facing = move;
      pos.x += move.x * 40 / 60;
      pos.y += move.y * 40 / 60;
      rig.step({ dt: 1 / 60, reducedMotion: false, pos, facing, travel: 'walk' });
    }
    // The camera is behind them now, so letting go and pushing up carries straight on.
    expect(Math.abs(wrapAngle(rig.yaw))).toBeLessThan(0.05);
    frame.update(rig.reference, 0, 0);
    const on = steerToWorld({ x: 0, y: -1 }, frame.update(rig.reference, 0, -1));
    expect(on.x).toBeGreaterThan(0.99);
  });

  it('is not moved by the right stick or a rear glance', () => {
    const rig = new LeadFollowRig();
    const frame = new ControlFrame();
    travel(rig, 0.5, { travel: 'ride', angle: DOWN, speed: 40 });
    travel(rig, 1, { travel: 'ride', angle: DOWN, speed: 40, look: { x: 1, y: 0 }, rear: true });
    expect(Math.abs(rig.orbit)).toBeGreaterThan(3);
    expect(steerToWorld({ x: 1, y: 0 }, frame.update(rig.reference, 1, 0))).toEqual({ x: -1, y: 0 });
  });

  it('starts again from north up', () => {
    const frame = new ControlFrame();
    frame.update(DOWN, 1, 0);
    frame.reset();
    expect(frame.yaw).toBe(NORTH_UP);
    expect(frame.update(0.5, 1, 0)).toBe(0.5);
  });
});

describe('Controller settings for the follow camera', () => {
  it('recentres by default, does not invert X, and keeps what was saved', () => {
    expect(gamepadSettings(undefined)).toMatchObject({ invertX: false, autoRecenter: true });
    expect(gamepadSettings({ invertX: true, autoRecenter: false })).toMatchObject({ invertX: true, autoRecenter: false });
    expect(gamepadSettings({ invertX: 'yes', autoRecenter: 0 } as never)).toMatchObject({ invertX: false, autoRecenter: true });
  });

  it('keeps bounded Lead distance, recenter, and rear glance settings from storage', () => {
    expect(gamepadSettings(undefined)).toMatchObject({ followDistance: 1, recenterSpeed: 1, recenterDelay: 1, rearGlanceTime: 1 });
    expect(gamepadSettings({ followDistance: 1.3, recenterSpeed: .65, recenterDelay: 8, rearGlanceTime: 3 }))
      .toMatchObject({ followDistance: 1.3, recenterSpeed: .65, recenterDelay: 2.5, rearGlanceTime: 2 });
  });
});

const view: RigInput = {
  dt: 1 / 60, width: 1280, height: 800, clear: { l: 180, r: 1110, t: 85, b: 708 },
  pos: { x: 0, y: 0 }, heading: 0, speed: 0, jump: 0,
  orbit: 0, distance: undefined, reduced: false, swoop: 1,
  field: { x: 0, y: 0, zoom: 1 },
  lead: { pitch: 0, bank: 0, groupRoom: 0, groupSide: 0 },
};

describe("The Lead's camera on the snow", () => {
  // Under a roof with a wall close behind: no room straight back, and none by going higher. Open to either side.
  const wall = (x: number, y: number, h: number, pad: number): boolean =>
    (Math.abs(y) < 90 + pad && x > -40 - pad && x < -24 + pad) || (Math.abs(y) < 30 + pad && x < -8 + pad && x > -300 - pad && h > 60 - pad);

  it('looks where it is told when the heading is already worked out, with no second easing', () => {
    const rig = new ChaseRig(() => 0);
    const direct = { ...view, lead: { ...view.lead!, direct: true } };
    rig.step(direct);
    rig.step({ ...direct, heading: 2.4 });
    expect(rig.yaw).toBeCloseTo(2.4, 9);
    expect(rig.followYaw).toBeCloseTo(2.4, 9);
    rig.step({ ...direct, heading: 2.4, orbit: -0.5 });
    expect(rig.yaw).toBeCloseTo(1.9, 9);
    expect(rig.followYaw).toBeCloseTo(2.4, 9);
    // Left to itself it still eases, as Moxie's does.
    const eased = new ChaseRig(() => 0);
    eased.step(view);
    eased.step({ ...view, heading: 1.2 });
    expect(eased.yaw).toBeLessThan(0.2);
  });

  it('stands further back and lower behind a snowmobile, with all of it in the picture', () => {
    const rig = new ChaseRig(() => 0);
    for (let i = 0; i < 200; i++) rig.step({ ...view, speed: 70 });
    const rider = { boom: rig.boom, pitch: rig.pitch, fov: rig.fov };
    const sled = new ChaseRig(() => 0);
    const driving = { ...view, speed: 70, lead: { ...view.lead!, direct: true, vehicle: 1 } };
    for (let i = 0; i < 200; i++) sled.step(driving);
    expect(sled.boom).toBeGreaterThan(rider.boom + 20);
    expect(sled.pitch).toBeLessThan(rider.pitch);
    expect(sled.fov).toBeGreaterThan(rider.fov);
    expect(sled.safe).toBe(true);
    // Nose, tail and the rider's head.
    for (const [x, z] of [[62, 0], [-62, 0], [0, 58]] as const) expect(sled.project(x, 0, z).visible).toBe(true);
    // Getting off, it eases back to the rider's camera.
    for (let i = 0; i < 400; i++) sled.step({ ...view, speed: 70 });
    expect(sled.boom).toBeCloseTo(rider.boom, 0);
  });

  it('swings to one side when there is no room straight behind, and keeps the Lead in a safe shot', () => {
    const pinned = new ChaseRig(() => 0, () => 0, wall);
    pinned.step({ ...view, lead: undefined });
    // Moxie's camera is the player's to turn: it stays put, short.
    expect(pinned.swing).toBe(0);
    expect(pinned.boom).toBeLessThan(45);

    const rig = new ChaseRig(() => 0, () => 0, wall);
    rig.step(view);
    expect(rig.swing).not.toBe(0);
    expect(Math.abs(rig.swing)).toBeLessThanOrEqual(2);
    expect(rig.safe).toBe(true);
    expect(rig.boom).toBeGreaterThan(100);
    expect(wrap(rig.yaw - rig.followYaw)).toBeCloseTo(rig.swing, 9);
    expect(wall(rig.eye[0], rig.eye[1], rig.eye[2], 4)).toBe(false);
    expect(rig.lineVisible(view.pos, rig.focus[2], { x: rig.eye[0], y: rig.eye[1] }, rig.eye[2])).toBe(true);
    expect(rig.project(0, 0, 0).visible).toBe(true);

    // At speed whatever is behind is gone in a moment: the camera pulls in for it and does not jump aside.
    const fast = new ChaseRig(() => 0, () => 0, wall);
    fast.step({ ...view, speed: 40 });
    expect(fast.swing).toBe(0);
  });

  it('stays on the side it swung to while pinned, and comes back behind once there is room', () => {
    const rig = new ChaseRig(() => 0, () => 0, wall);
    rig.step(view);
    const side = Math.sign(rig.swing);
    for (let i = 0; i < 120; i++) {
      rig.step(view);
      expect(Math.sign(rig.swing)).toBe(side);
      expect(rig.safe).toBe(true);
    }
    // Clear of the wall.
    for (let i = 0; i < 400; i++) rig.step({ ...view, pos: { x: 600, y: 0 } });
    expect(rig.swing).toBe(0);
    expect(rig.yaw).toBeCloseTo(0, 6);
  });

  it('forgets the swing when it is snapped', () => {
    const rig = new ChaseRig(() => 0, () => 0, wall);
    rig.step(view);
    expect(rig.swing).not.toBe(0);
    rig.snap();
    expect(rig.swing).toBe(0);
  });
});
