import { describe, expect, it } from 'vitest';
import {
  CAB_LOOK, CabLook, LeadFollowRig, SNOWCAT_CAMERAS, SNOWCAT_CAMERA_NAME, nextSnowcatCamera, resolveSnowcatCamera, savedSnowcatCamera,
} from '../src/app/camera';
import { ChaseRig, SEAT, SLED_BOUND, type RigInput, type SeatInput } from '../src/game/chase/rig';
import { SNOWCAT } from '../src/game/chase/snowcat';

const FRAME = 1 / 60;

function run(look: CabLook, seconds: number, input: Partial<Parameters<CabLook['step']>[0]> = {}): void {
  for (let t = 0; t < seconds; t += FRAME) look.step({ dt: FRAME, reducedMotion: false, ...input });
}

describe("the snowcat's two cameras", () => {
  it("opens on the driver's seat, and one button goes between the seat and the view outside", () => {
    expect(SNOWCAT_CAMERAS[0]).toBe('cab');
    expect(savedSnowcatCamera(null)).toBe('cab');
    expect(savedSnowcatCamera({})).toBe('cab');
    expect(savedSnowcatCamera({ catCamera: 'follow' })).toBe('cab');
    expect(savedSnowcatCamera({ catCamera: 'exterior' })).toBe('exterior');
    expect(nextSnowcatCamera('cab')).toBe('exterior');
    expect(nextSnowcatCamera('exterior')).toBe('cab');
    expect(SNOWCAT_CAMERA_NAME.cab).toBe("Driver's Seat");
  });

  it('draws the chosen vehicle view whenever WebGL is available and otherwise falls back', () => {
    expect(resolveSnowcatCamera('cab', true)).toBe('cab');
    expect(resolveSnowcatCamera('exterior', true)).toBe('exterior');
    expect(resolveSnowcatCamera('cab', false)).toBe('above');
    expect(resolveSnowcatCamera('exterior', false)).toBe('above');
  });
});

describe("the driver's head in the cab", () => {
  it('turns with the right stick, holds while it is held, and comes back to the road when it is let go', () => {
    const look = new CabLook();
    run(look, 1, { look: { x: 1, y: 0 } });
    expect(look.yaw).toBeCloseTo(CAB_LOOK.yaw, 2);
    expect(look.active).toBe(true);
    run(look, 1, { look: { x: 1, y: 0 } });
    expect(look.yaw).toBeCloseTo(CAB_LOOK.yaw, 3);
    run(look, 1.5);
    expect(look.yaw).toBe(0);
    expect(look.pitch).toBe(0);
    expect(look.active).toBe(false);
  });

  it('looks left for a stick pushed left, up for one pushed up, down toward the blade for one pulled back', () => {
    const look = new CabLook();
    run(look, 1, { look: { x: -0.5, y: -1 } });
    expect(look.yaw).toBeCloseTo(-0.5 * CAB_LOOK.yaw, 2);
    expect(look.pitch).toBeCloseTo(CAB_LOOK.pitch[1], 2);
    run(look, 1, { look: { x: 0, y: 1 } });
    expect(look.pitch).toBeCloseTo(CAB_LOOK.pitch[0], 2);
    expect(look.yaw).toBeCloseTo(0, 2);
  });

  it('never overshoots the stick and never turns past the look behind', () => {
    const look = new CabLook();
    let most = 0;
    for (let t = 0; t < 2; t += FRAME) {
      look.step({ dt: FRAME, reducedMotion: false, look: { x: 1, y: 0 } });
      most = Math.max(most, look.yaw);
    }
    expect(most).toBeLessThanOrEqual(CAB_LOOK.yaw + 1e-9);
    for (let t = 0; t < 2; t += FRAME) {
      look.step({ dt: FRAME, reducedMotion: false, rear: true });
      expect(Math.abs(look.yaw)).toBeLessThanOrEqual(CAB_LOOK.rear + 1e-9);
    }
  });

  it('looks behind over the shoulder the machine is turning toward, and faces front again afterwards', () => {
    const look = new CabLook();
    run(look, 1, { rear: true, side: -0.4 });
    expect(look.yaw).toBeCloseTo(-CAB_LOOK.rear, 3);
    expect(look.pitch).toBe(0);
    run(look, 1.5);
    expect(look.yaw).toBe(0);
    expect(look.active).toBe(false);
    // With nothing to say which, it is the shoulder used last.
    run(look, 1, { rear: true });
    expect(look.yaw).toBeCloseTo(-CAB_LOOK.rear, 3);
    look.reset();
    run(look, 1, { rear: true });
    expect(look.yaw).toBeCloseTo(CAB_LOOK.rear, 3);
  });

  it('turns the head a little each frame, not all at once, and takes the same path at any frame rate', () => {
    const fast = new CabLook();
    const slow = new CabLook();
    let widest = 0;
    let last = 0;
    for (let i = 0; i < 60; i++) {
      fast.step({ dt: 1 / 120, reducedMotion: false, look: { x: 1, y: 0 } });
      fast.step({ dt: 1 / 120, reducedMotion: false, look: { x: 1, y: 0 } });
      slow.step({ dt: 1 / 60, reducedMotion: false, look: { x: 1, y: 0 } });
      widest = Math.max(widest, slow.yaw - last);
      last = slow.yaw;
      expect(fast.yaw).toBeCloseTo(slow.yaw, 6);
    }
    expect(widest).toBeLessThan(0.12);
  });

  it('with reduced motion goes straight to where the stick asks, and straight back', () => {
    const look = new CabLook();
    look.step({ dt: FRAME, reducedMotion: true, look: { x: -1, y: 0 } });
    expect(look.yaw).toBe(-CAB_LOOK.yaw);
    look.step({ dt: FRAME, reducedMotion: true, rear: true });
    expect(look.yaw).toBe(-CAB_LOOK.rear);
    look.step({ dt: FRAME, reducedMotion: true });
    expect(look.yaw).toBe(0);
    expect(look.active).toBe(false);
  });

  it('is unmoved by a frame that took no time or a stick that reads nonsense', () => {
    const look = new CabLook();
    look.step({ dt: 0, reducedMotion: false, look: { x: 1, y: 1 } });
    look.step({ dt: NaN, reducedMotion: false, look: { x: NaN, y: Infinity } });
    expect(look.yaw).toBe(0);
    expect(Number.isFinite(look.pitch)).toBe(true);
  });
});

const seat: SeatInput = {
  width: 1280, height: 720,
  clear: { l: 0, t: 0, r: 1280, b: 720 },
  eye: [500, 300, 178], forward: [1, 0, 0], up: [0, 0, 1],
  yaw: 0, pitch: 0,
};

/** A point `ahead` of the eye along the seat's facing, `right` of it and `above` it, in the seat's own axes. */
function from(input: SeatInput, ahead: number, right: number, above: number): [number, number, number] {
  const f = input.forward as number[];
  const u = input.up as number[];
  const r = [u[1] * f[2] - u[2] * f[1], u[2] * f[0] - u[0] * f[2], u[0] * f[1] - u[1] * f[0]];
  const e = input.eye as number[];
  return [0, 1, 2].map((i) => e[i] + f[i] * ahead + r[i] * right + u[i] * above) as [number, number, number];
}

describe("the camera in the driver's seat", () => {
  it('puts the lens exactly at the eyes it is given, with nothing in front of it nearer than the cab is built', () => {
    const rig = new ChaseRig(() => 100);
    rig.seat(seat);
    expect([...rig.eye]).toEqual([500, 300, 178]);
    expect(rig.boom).toBe(0);
    expect(rig.safe).toBe(true);
    // The cab keeps everything at least 8 units from the eyes: the near plane has to be inside that.
    expect(rig.near).toBeLessThan(8);
    expect(rig.fov).toBeGreaterThanOrEqual(SEAT.fov[0]);
    expect(rig.fov).toBeLessThanOrEqual(SEAT.fov[1]);
  });

  it('looks out along the machine: the road dead ahead is in the middle of the picture, a little above the bonnet line', () => {
    const rig = new ChaseRig(() => 100);
    rig.seat(seat);
    expect(rig.followYaw).toBeCloseTo(0);
    expect(rig.viewYaw).toBeCloseTo(0);
    expect(rig.forward[0]).toBeGreaterThan(0.99);
    const ahead = rig.project(...from(seat, 400, 0, 0));
    expect(ahead.visible).toBe(true);
    expect(ahead.x).toBeCloseTo(640, 3);
    // The eyes rest a touch below level, so level sits just above the middle.
    expect(ahead.y).toBeLessThan(360);
    expect(ahead.y).toBeGreaterThan(300);
    const right = rig.project(...from(seat, 400, 120, 0));
    const high = rig.project(...from(seat, 400, 0, 80));
    expect(right.x).toBeGreaterThan(ahead.x);
    expect(high.y).toBeLessThan(ahead.y);
    // South is to the right of a machine facing east.
    expect(rig.project(900, 420, 178).x).toBeGreaterThan(640);
  });

  it('keeps straight ahead in the middle of what the HUD leaves clear', () => {
    const rig = new ChaseRig(() => 100);
    rig.seat({ ...seat, clear: { l: 0, t: 80, r: 900, b: 640 } });
    expect(rig.anchor.x).toBe(450);
    expect(rig.anchor.y).toBe(360);
    const ahead = rig.project(...from(seat, 400, 0, 400 * Math.tan(SEAT.rest)));
    expect(ahead.x).toBeCloseTo(450, 2);
    expect(ahead.y).toBeCloseTo(360, 2);
  });

  it('pitches and rolls with the machine, because the seat is bolted to it', () => {
    const rig = new ChaseRig(() => 100);
    const pitch = 0.3;
    const roll = 0.2;
    // Nose up a climb heading south-east, leaning to the right.
    const h = Math.PI / 4;
    const forward = [Math.cos(h) * Math.cos(pitch), Math.sin(h) * Math.cos(pitch), Math.sin(pitch)];
    const level = [-Math.cos(h) * Math.sin(pitch), -Math.sin(h) * Math.sin(pitch), Math.cos(pitch)];
    const side = [level[1] * forward[2] - level[2] * forward[1], level[2] * forward[0] - level[0] * forward[2], level[0] * forward[1] - level[1] * forward[0]];
    const up = level.map((v, i) => v * Math.cos(roll) - side[i] * Math.sin(roll));
    const tilted: SeatInput = { ...seat, forward, up };
    rig.seat(tilted);
    expect(rig.followYaw).toBeCloseTo(h);
    const ahead = rig.project(...from(tilted, 300, 0, 300 * Math.tan(SEAT.rest)));
    expect(ahead.x).toBeCloseTo(640, 2);
    expect(ahead.y).toBeCloseTo(360, 2);
    // Something off the machine's own right side is level with the middle of the picture: the horizon tilts, the cab does not.
    const right = rig.project(...from(tilted, 300, 90, 300 * Math.tan(SEAT.rest)));
    expect(right.x).toBeGreaterThan(700);
    expect(right.y).toBeCloseTo(360, 1);
    expect(rig.up[2]).toBeLessThan(0.97);
  });

  it('turns the head right for a positive glance and up for a positive tip, about the eyes', () => {
    const rig = new ChaseRig(() => 100);
    rig.seat({ ...seat, yaw: 0.6 });
    expect([...rig.eye]).toEqual([500, 300, 178]);
    expect(rig.viewYaw).toBeCloseTo(0.6, 2);
    // The way the machine faces is what a stick is read against, not where the driver is looking.
    expect(rig.followYaw).toBeCloseTo(0);
    expect(rig.project(...from(seat, 400, 0, 0)).x).toBeLessThan(640);
    rig.seat({ ...seat, pitch: 0.25 });
    expect(rig.forward[2]).toBeCloseTo(Math.sin(0.25 + SEAT.rest), 6);
    rig.seat({ ...seat, yaw: 2.3 });
    expect(rig.forward[0]).toBeLessThan(0);
    expect(rig.project(...from(seat, -400, 300, 0)).visible).toBe(true);
  });

  it('does not care which way the machine is travelling: backing up or standing, the picture is the one out of the windscreen', () => {
    const rig = new ChaseRig(() => 100);
    const pictures: number[][] = [];
    // The seat is given where the cab is and which way it faces. Moving backwards moves the eye and nothing else.
    for (const travelled of [0, -40, -80]) {
      const at: SeatInput = { ...seat, eye: [500 + travelled, 300, 178] };
      rig.seat(at);
      pictures.push([rig.viewYaw, rig.pitch, rig.forward[0], rig.eye[0] - at.eye[0]]);
    }
    expect(pictures[1]).toEqual(pictures[0]);
    expect(pictures[2]).toEqual(pictures[0]);
  });

  it('sits level on a seat that is given no up, and the follow camera starts clean after it', () => {
    const rig = new ChaseRig(() => 0);
    rig.seat({ ...seat, up: [0, 0, 0] });
    expect(rig.up[2]).toBeGreaterThan(0.99);
    rig.seat({ ...seat, forward: [NaN, 0, 0] });
    expect(Number.isFinite(rig.matrix[0])).toBe(true);
    rig.step(outside);
    expect(rig.boom).toBeGreaterThan(0);
    expect(rig.project(0, 0, SNOWCAT.bound.height).visible).toBe(true);
  });
});

const outside: RigInput = {
  dt: FRAME,
  width: 1280, height: 720,
  clear: { l: 0, t: 0, r: 1280, b: 720 },
  pos: { x: 0, y: 0 }, heading: 0, speed: 0, jump: 0,
  orbit: 0, distance: undefined, reduced: false, swoop: 1,
  field: { x: 0, y: 0, zoom: 1 },
  lead: { groupRoom: 0, groupSide: 0, groupAhead: 0, pitch: 0, bank: 0, direct: true, vehicle: 1, machine: SNOWCAT.bound },
};

describe('the camera outside the snowcat', () => {
  it('stands behind the machine and above it, with the whole of it in the picture', () => {
    const rig = new ChaseRig(() => 0);
    for (let i = 0; i < 30; i++) rig.step(outside);
    expect(rig.eye[0]).toBeLessThan(-SNOWCAT.length / 2);
    expect(rig.eye[2]).toBeGreaterThan(SNOWCAT.height * 0.6);
    expect(rig.safe).toBe(true);
    // Blade to hitch, belt to belt, snow to roof.
    for (const x of [-SNOWCAT.length / 2, SNOWCAT.length / 2]) {
      for (const y of [-SNOWCAT.width / 2, SNOWCAT.width / 2]) {
        for (const z of [0, SNOWCAT.height]) expect(rig.project(x, y, z).visible).toBe(true);
      }
    }
  });

  it('stands further back than it does for the snowmobile, because the machine is bigger', () => {
    const cat = new ChaseRig(() => 0);
    const sled = new ChaseRig(() => 0);
    for (let i = 0; i < 30; i++) {
      cat.step(outside);
      sled.step({ ...outside, lead: { ...outside.lead!, machine: undefined } });
    }
    expect(SNOWCAT.bound.radius).toBeGreaterThan(SLED_BOUND.radius);
    expect(cat.boom).toBeGreaterThan(sled.boom);
    // Never inside the machine: the eye is outside the sphere that holds all of it.
    expect(Math.hypot(cat.eye[0], cat.eye[1], cat.eye[2] - SNOWCAT.bound.height)).toBeGreaterThan(SNOWCAT.bound.radius);
  });

  it('fits the picture round the smaller sphere it is given, and still never comes inside the machine', () => {
    const whole = new ChaseRig(() => 0);
    const close = new ChaseRig(() => 0);
    const framed: RigInput = { ...outside, lead: { ...outside.lead!, machine: { ...SNOWCAT.bound, frame: 104 } } };
    for (let i = 0; i < 30; i++) {
      whole.step(outside);
      close.step(framed);
    }
    expect(close.boom).toBeLessThan(whole.boom);
    expect(close.safe).toBe(true);
    // The cab and the deck are in the picture, and the snow the belts stand on.
    for (const [x, y, z] of [[60, 0, SNOWCAT.height], [-SNOWCAT.length / 2, -SNOWCAT.width / 2, 0], [-SNOWCAT.length / 2, SNOWCAT.width / 2, 0], [SNOWCAT.length / 2, 0, 0]]) {
      expect(close.project(x, y, z).visible).toBe(true);
    }
    // Something hard up behind it: the camera comes in, and stops outside the sphere that holds the whole machine.
    const pinned = new ChaseRig(() => 0, () => 0, (x) => x < -150);
    for (let i = 0; i < 60; i++) pinned.step(framed);
    const away = Math.hypot(pinned.eye[0], pinned.eye[1], pinned.eye[2] - SNOWCAT.bound.height);
    if (pinned.safe) expect(away).toBeGreaterThan(SNOWCAT.bound.radius);
    else expect(pinned.boom).toBeLessThan(SNOWCAT.bound.radius + 20);
  });

  it('comes in rather than stand inside a building behind the machine', () => {
    let built = false;
    const wall = (x: number): boolean => built && x < -260 && x > -520;
    const rig = new ChaseRig(() => 0, () => 0, (x) => wall(x));
    for (let i = 0; i < 30; i++) rig.step(outside);
    const open = rig.boom;
    built = true;
    for (let i = 0; i < 60; i++) rig.step(outside);
    expect(wall(rig.eye[0])).toBe(false);
    if (rig.safe) expect(rig.boom).toBeLessThanOrEqual(open);
  });
});

describe('the camera behind a machine that is backing up or standing', () => {
  const drive = (rig: LeadFollowRig, seconds: number, pos: { x: number; y: number }, facing: { x: number; y: number }, speed: number): void => {
    // Travel is along the facing at `speed`: negative is backwards.
    for (let t = 0; t < seconds; t += FRAME) {
      pos.x += facing.x * speed * FRAME;
      pos.y += facing.y * speed * FRAME;
      rig.step({ dt: FRAME, reducedMotion: false, pos, facing, travel: 'drive' });
    }
  };

  it('stays behind the way the machine points, not the way it is going', () => {
    const rig = new LeadFollowRig();
    const pos = { x: 0, y: 0 };
    const east = { x: 1, y: 0 };
    drive(rig, 2, pos, east, 60);
    expect(rig.yaw).toBeCloseTo(0, 2);
    drive(rig, 3, pos, east, -40);
    expect(pos.x).toBeLessThan(60);
    expect(rig.yaw).toBeCloseTo(0, 2);
    expect(rig.orbit).toBeCloseTo(0, 3);
    drive(rig, 3, pos, east, 0);
    expect(rig.yaw).toBeCloseTo(0, 2);
  });

  it('comes round with the machine as it turns on the spot', () => {
    const rig = new LeadFollowRig();
    const pos = { x: 0, y: 0 };
    drive(rig, 1, pos, { x: 1, y: 0 }, 0);
    for (let i = 0; i <= 120; i++) {
      const h = (i / 120) * (Math.PI / 2);
      rig.step({ dt: FRAME, reducedMotion: false, pos, facing: { x: Math.cos(h), y: Math.sin(h) }, travel: 'drive' });
    }
    drive(rig, 2, pos, { x: 0, y: 1 }, 0);
    expect(rig.yaw).toBeCloseTo(Math.PI / 2, 1);
  });
});
