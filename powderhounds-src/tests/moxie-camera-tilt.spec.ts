// Moxie's follow camera, tipped up and down by the player: what the simulation keeps of it, and what the camera that
// draws does with it. No browser: the rig is pure numbers, and the sim is driven through setDogInput.

import { describe, expect, it } from 'vitest';
import { ChaseRig, TIP, type RigInput } from '../src/game/chase/rig';
import { DOG_CAMERA_TILT } from '../src/sim/control';
import { MissionSim } from '../src/sim/mission';
import { DEFAULT_SEED } from '../src/sim/scenario';
import { DT, STILL, dogHold, dogOf, playLead, playMoxie } from './dog';

const view: RigInput = {
  dt: 1 / 60,
  width: 1200, height: 760,
  clear: { l: 220, r: 1000, t: 85, b: 695 },
  pos: { x: 0, y: 0 }, heading: 0, speed: 0, jump: 0,
  orbit: 0, distance: undefined, reduced: false, swoop: 1,
  field: { x: -40, y: 30, zoom: 1.15 },
};

/** How far above level the middle of the lens looks, in radians. */
const elevation = (rig: ChaseRig): number => Math.asin(rig.forward[2]);
/** The same along the top edge of the picture: how high into the trees the player can see. */
function topOfPicture(rig: ChaseRig): number {
  const b = (1 - rig.lens.oy) / rig.lens.sy;
  const z = rig.forward[2] + rig.up[2] * b;
  const flat = Math.hypot(rig.forward[0] + rig.up[0] * b, rig.forward[1] + rig.up[1] * b);
  return Math.atan2(z, flat);
}
const settle = (rig: ChaseRig, input: RigInput, frames = 240): void => {
  for (let i = 0; i < frames; i++) rig.step(input);
};

describe('what the simulation keeps of the tilt', () => {
  function afield(): MissionSim {
    const sim = new MissionSim(DEFAULT_SEED);
    expect(sim.decideSnowcat(false).ok).toBe(true);
    expect(sim.headOut().ok).toBe(true);
    playMoxie(sim);
    return sim;
  }

  it('starts level, tips with the stick at a steady rate, and stays where it is put', () => {
    const sim = afield();
    expect(dogOf(sim).cameraPitch ?? 0).toBe(0);
    dogHold(sim, { ...STILL, tilt: -1 }, 0.3);
    const up = dogOf(sim).cameraPitch as number;
    expect(up).toBeCloseTo(-DOG_CAMERA_TILT.rate * Math.ceil(0.3 / DT) * DT, 5);
    // Let go, stand, then run: nothing brings it back. A look up into the trees is held while she runs under them.
    dogHold(sim, STILL, 2);
    dogHold(sim, { x: 0, y: 1 }, 3);
    expect(dogOf(sim).cameraPitch).toBe(up);
    dogHold(sim, { ...STILL, tilt: 0.5 }, 0.2);
    expect(dogOf(sim).cameraPitch as number).toBeGreaterThan(up);
  });

  it('stops at the most it can look up and the most it can look down', () => {
    const sim = afield();
    dogHold(sim, { ...STILL, tilt: -1 }, 3);
    expect(dogOf(sim).cameraPitch).toBe(DOG_CAMERA_TILT.up);
    dogHold(sim, { ...STILL, tilt: 1 }, 4);
    expect(dogOf(sim).cameraPitch).toBe(DOG_CAMERA_TILT.down);
    // A stick reading past full is still only full.
    const sim2 = afield();
    dogHold(sim2, { ...STILL, tilt: -40 }, DT);
    expect(dogOf(sim2).cameraPitch as number).toBeCloseTo(-DOG_CAMERA_TILT.rate * DT, 6);
  });

  it('is hers alone: it moves nothing on the mountain, and the Lead never changes it', () => {
    const tipped = afield();
    const plain = afield();
    dogHold(tipped, { x: 1, y: 0, tilt: -1 }, 1.5);
    dogHold(plain, { x: 1, y: 0 }, 1.5);
    expect(dogOf(tipped).cameraPitch).not.toBe(dogOf(plain).cameraPitch ?? 0);
    const strip = (sim: MissionSim): string => JSON.stringify({ ...sim.state, control: { ...sim.state.control, moxie: { ...dogOf(sim), cameraPitch: 0 } } });
    expect(strip(tipped)).toBe(strip(plain));
    const kept = dogOf(tipped).cameraPitch;
    playLead(tipped);
    for (let i = 0; i < 60; i++) tipped.step(DT);
    expect(dogOf(tipped).cameraPitch).toBe(kept);
  });
});

describe('the follow camera, tipped', () => {
  const flat = (): number => 0;

  it('left alone is the camera it always was', () => {
    const a = new ChaseRig(flat);
    const b = new ChaseRig(flat);
    settle(a, view, 30);
    settle(b, { ...view, tilt: 0 }, 30);
    expect(Array.from(b.matrix)).toEqual(Array.from(a.matrix));
    expect(b.tip).toBe(0);
  });

  it('tipped down stands higher over her and looks down on the snow round her', () => {
    const rest = new ChaseRig(flat);
    settle(rest, view);
    const down = new ChaseRig(flat);
    settle(down, { ...view, tilt: DOG_CAMERA_TILT.down });
    expect(down.pitch).toBeGreaterThan(rest.pitch + 0.6);
    expect(down.eye[2]).toBeGreaterThan(rest.eye[2] + 40);
    expect(elevation(down)).toBeLessThan(elevation(rest) - 0.6);
    expect(down.tip).toBe(0);
    // She is still where the picture holds her, and the snow a few strides ahead of her is in it.
    const at = down.project(0, 0, down.focus[2]);
    expect(at.x).toBeCloseTo(down.anchor.x, 0);
    expect(at.y).toBeCloseTo(down.anchor.y, 0);
    expect(down.project(60, 0, 0).visible).toBe(true);
  });

  it('tipped up comes down behind her, then looks up from there, with her still in the picture', () => {
    const rest = new ChaseRig(flat);
    settle(rest, view);
    // A little: the boom comes down and the view is still straight along it.
    const low = new ChaseRig(flat);
    settle(low, { ...view, tilt: -0.25 });
    expect(low.pitch).toBeCloseTo(rest.pitch - 0.25, 2);
    expect(low.tip).toBe(0);
    expect(low.eye[2]).toBeLessThan(rest.eye[2] - 20);
    // All the way: the lens is as low as it goes and the view tips up from it.
    const up = new ChaseRig(flat);
    settle(up, { ...view, tilt: DOG_CAMERA_TILT.up });
    expect(up.pitch).toBeCloseTo(0.1, 2);
    expect(up.tip).toBeGreaterThan(0.2);
    expect(up.tip).toBeLessThanOrEqual(TIP.most);
    expect(up.eye[2]).toBeGreaterThan(6);
    expect(elevation(up)).toBeGreaterThan(0.1);
    expect(elevation(up)).toBeGreaterThan(elevation(rest) + 0.5);
    // The top of the picture is well up a tree that stands a few lengths off; at rest it barely clears the horizon.
    expect(topOfPicture(rest)).toBeLessThan(0.2);
    expect(topOfPicture(up)).toBeGreaterThan(0.6);
    // She has gone down the picture, not out of it: her back and her paws are both still on the screen.
    const at = up.project(0, 0, up.focus[2]);
    expect(at.visible).toBe(true);
    expect(at.y).toBeGreaterThan(up.anchor.y + 80);
    expect(at.x).toBeCloseTo(up.anchor.x, 0);
    const paws = up.project(0, 0, 0);
    expect(paws.y).toBeGreaterThan(at.y);
    // The margin under them is worked out at the boom's length, which is near enough: they are on the screen.
    expect(paws.y).toBeLessThanOrEqual(view.height - 6);
  });

  it('keeps her on any screen: the tip is only what there is room for under her', () => {
    for (const [width, height, clear] of [
      [1200, 760, { l: 0, r: 1200, t: 0, b: 760 }], [1200, 760, { l: 220, r: 1000, t: 85, b: 520 }],
      [390, 780, { l: 0, r: 390, t: 90, b: 560 }], [844, 390, { l: 120, r: 700, t: 50, b: 330 }], [2560, 1080, { l: 300, r: 2260, t: 90, b: 1000 }],
    ] as const) {
      const rig = new ChaseRig(flat);
      settle(rig, { ...view, width, height, clear, tilt: DOG_CAMERA_TILT.up });
      const at = rig.project(0, 0, rig.focus[2]);
      expect(at.visible, `${width}x${height}`).toBe(true);
      expect(at.y, `${width}x${height}`).toBeGreaterThanOrEqual(rig.anchor.y - 1);
      expect(rig.project(0, 0, 0).y, `${width}x${height} paws`).toBeLessThanOrEqual(height - 6);
    }
  });

  it('moves with the hand, not after it', () => {
    const rig = new ChaseRig(flat);
    settle(rig, view);
    const before = rig.pitch;
    // One frame of a full stick up, as the simulation would hand it on.
    const step = -DOG_CAMERA_TILT.rate * view.dt;
    rig.step({ ...view, tilt: step });
    expect(rig.pitch).toBeCloseTo(before + step, 4);
    rig.step({ ...view, tilt: step * 2 });
    expect(rig.pitch).toBeCloseTo(before + step * 2, 4);
  });

  it('on a slope still looks along it, and the tilt is added to that', () => {
    // She looks down a hill that drops away ahead of her.
    const hill = (x: number): number => -x * 0.3;
    const rest = new ChaseRig(hill);
    settle(rest, view);
    const up = new ChaseRig(hill);
    settle(up, { ...view, tilt: -0.3 });
    expect(up.pitch).toBeCloseTo(rest.pitch - 0.3, 2);
    expect(up.tip).toBe(0);
    // The lens never goes into the hill behind her.
    expect(up.eye[2]).toBeGreaterThan(hill(up.eye[0]) + 6);
  });

  it('is Moxie\'s only: the Lead\'s camera takes no notice of it', () => {
    const lead: RigInput['lead'] = { groupRoom: 0, groupSide: 0, pitch: 0, bank: 0 };
    const a = new ChaseRig(flat);
    const b = new ChaseRig(flat);
    settle(a, { ...view, lead }, 60);
    settle(b, { ...view, lead, tilt: DOG_CAMERA_TILT.up }, 60);
    expect(Array.from(b.matrix)).toEqual(Array.from(a.matrix));
    expect(b.tip).toBe(0);
  });

  it('comes back level when the tilt is taken off', () => {
    const rest = new ChaseRig(flat);
    settle(rest, view);
    const rig = new ChaseRig(flat);
    settle(rig, { ...view, tilt: DOG_CAMERA_TILT.up });
    // The stick brings it back a frame at a time, as it took it there.
    let tilt: number = DOG_CAMERA_TILT.up;
    while (tilt < 0) {
      tilt = Math.min(0, tilt + DOG_CAMERA_TILT.rate * view.dt);
      rig.step({ ...view, tilt });
    }
    settle(rig, view, 120);
    expect(rig.tip).toBe(0);
    expect(rig.pitch).toBeCloseTo(rest.pitch, 3);
    expect(elevation(rig)).toBeCloseTo(elevation(rest), 3);
  });
});
