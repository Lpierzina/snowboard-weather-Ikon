import { describe, expect, it } from 'vitest';
import { DOG_VERTEX, DogMesh } from '../src/game/chase/dog';
import { SHEET, SpriteList } from '../src/game/chase/renderer';
import { CLOSE_IN, ChaseRig, DOG_BOUND, LEAD_BOUND, type RigInput } from '../src/game/chase/rig';

const view = {
  dt: 1 / 60, width: 1280, height: 800, clear: { l: 180, r: 1110, t: 85, b: 708 },
  pos: { x: 0, y: 0 }, heading: 0, speed: 0, jump: 0,
  orbit: 0, distance: undefined, reduced: false, swoop: 1,
  field: { x: 0, y: 0, zoom: 1 },
  lead: { pitch: 0, bank: 0, groupRoom: 0, groupSide: 0, direct: true },
} satisfies RigInput;
const still = { travel: 0, tuck: 0, compression: 0 };
const round = (n: number): number => Math.round(n * 1000) / 1000;
const settle = (rig: ChaseRig, input: RigInput, frames = 240): void => {
  for (let i = 0; i < frames; i++) rig.step(input);
};

describe('Moxie’s low camera and her jump, as they were', () => {
  const hill = (x: number, y: number): number => 400 - x * 0.22 + 14 * Math.sin(x / 60) + 9 * Math.cos(y / 45);

  it('follows her over a rolling hill and through a jump to the same numbers as before the Lead’s momentum', () => {
    const rig = new ChaseRig(hill);
    const rows: number[][] = [];
    for (let i = 0; i < 90; i++) {
      const t = i / 60;
      rig.step({
        ...view,
        lead: undefined,
        pos: { x: i * 2.4, y: i * 0.7 },
        heading: 0.3,
        speed: 150,
        distance: 30,
        jump: i >= 30 && i <= 65 ? Math.max(0, 25 * (t - 0.5) - 35 * (t - 0.5) ** 2) : 0,
        orbit: i > 60 ? 0.2 : 0,
      });
      if (i % 15 === 14) rows.push([...rig.eye, ...rig.focus, rig.pitch, rig.boom, rig.fov, rig.anchor.x, rig.anchor.y, rig.yaw].map(round));
    }
    expect(rows).toEqual([
      [-82.184, -26.016, 479.285, 33.6, 9.8, 426.986, 0.407, 132, 0.88, 645, 458.8, 0.3],
      [-44.382, -14.959, 481.215, 69.6, 20.3, 424.745, 0.442, 132, 0.88, 645, 458.8, 0.3],
      [-4.206, -3.167, 484.607, 105.6, 30.8, 419.701, 0.514, 132, 0.88, 645, 458.8, 0.3],
      [38.064, 9.272, 483.725, 141.6, 41.3, 408.37, 0.608, 132, 0.88, 645, 458.8, 0.3],
      [88.566, 3.161, 474.653, 177.6, 51.8, 390.207, 0.694, 132, 0.88, 645, 458.8, 0.5],
      [128.817, 15.983, 461.899, 213.6, 62.3, 371.952, 0.75, 132, 0.88, 645, 458.8, 0.5],
    ]);
    // Low behind her: the lens is nearer the snow than a standing rider's shoulder is, and never raised for a sightline.
    expect(rig.rise).toBe(0);
    expect(rig.boom).toBeLessThan(140);
  });

  it('leaves a machine’s framing its own: a snowmobile carries no rider’s tuck', () => {
    const sled = new ChaseRig(hill);
    const offered = new ChaseRig(hill);
    for (let i = 0; i < 60; i++) {
      const input = { ...view, pos: { x: i * 3, y: i }, heading: 0.4, speed: 190, jump: i > 20 && i < 40 ? 9 : 0 };
      sled.step({ ...input, lead: { ...view.lead, vehicle: 1 } });
      offered.step({ ...input, lead: { ...view.lead, vehicle: 1, ride: { travel: 0.4, tuck: 1, compression: 1 } } });
      expect([...offered.eye, offered.pitch, offered.fov]).toEqual([...sled.eye, sled.pitch, sled.fov]);
    }
    expect(offered.rise).toBe(0);
  });

  it('builds her in the air, rising and coming down, vertex for vertex', () => {
    const mesh = new DogMesh();
    const rows: number[][] = [];
    for (const [jump, rise] of [[0.6, 1], [2.4, 1], [3.8, -1], [0.3, -1]]) {
      for (let k = 0; k < 3; k++) {
        mesh.build({ gait: 'jump', phase: 0.25, speed: 120, jump, rise, time: 10 + k, heading: 0.4, reduced: false, ground: (dx, dy) => -dx * 0.1 + dy * 0.05 });
      }
      let sum = 0;
      let weighted = 0;
      for (let i = 0; i < mesh.count * DOG_VERTEX; i++) {
        sum += mesh.data[i];
        weighted += mesh.data[i] * ((i % 97) + 1);
      }
      rows.push([mesh.count, sum, weighted, mesh.nose.x, mesh.nose.z, mesh.extent.front, mesh.extent.back, mesh.extent.top].map(round));
    }
    expect(rows).toEqual([
      // Her body and tail are as they were (the same back, the same height, the same nose and reach: the last five
      // figures have not moved). Her head carries more: eyes set in the fur with a glint in each, the insides of her
      // ears, a nose pad, her ruff and her lower jaw. And each leg ends in a snow bootie now, strapped above the paw.
      // Her coat is layered (the neck and chest ruffs, her breeches, the saddle's edge, a fuller brush, the tan pips
      // over her eyes) and her harness is the working one: reflective trim, the flank panels with their patch and
      // cross, buckles, a padded handle, the D-ring and the chest strap. Still the same nose, reach and height.
      [6222, 184789.077, 9053983.465, 28.461, 21.971, 28.461, -30.978, 41.075],
      [6222, 200860.23, 9841632.079, 28.461, 23.032, 28.461, -30.978, 43.937],
      [6222, 201159.405, 9857820.46, 28.461, 19.063, 28.461, -30.978, 43.148],
      [6222, 177608.2, 8704244.216, 28.461, 20.194, 28.461, -30.978, 39.082],
    ]);
  });
});

describe('the Lead’s camera with nothing reported', () => {
  it('is the camera it was: a ride at rest changes no number of the framing', () => {
    const ground = (x: number, y: number): number => 300 - x * 0.18 + 10 * Math.sin(y / 50);
    const before = new ChaseRig(ground);
    const after = new ChaseRig(ground);
    for (let i = 0; i < 180; i++) {
      // Up to the speed the pace framing already covered, on the snow, upright, with flat snow ahead to see.
      const input = { ...view, pos: { x: i * 1.5, y: 20 }, heading: 0.1, speed: Math.min(100, i) };
      before.step(input);
      after.step({ ...input, lead: { ...view.lead, ride: { ...still, travel: 0.1 } } });
      expect([...after.eye, ...after.focus, after.pitch, after.boom, after.fov, after.anchor.y]).toEqual(
        [...before.eye, ...before.focus, before.pitch, before.boom, before.fov, before.anchor.y]);
    }
    expect(after.rise).toBe(0);
  });
});

describe('speed past what the pace framing covered', () => {
  const at = (speed: number, ride = still, reduced = false): ChaseRig => {
    const rig = new ChaseRig(() => 0);
    settle(rig, { ...view, speed, reduced, lead: { ...view.lead, ride } });
    return rig;
  };

  it('stands further back, opens the lens and leaves more of the picture ahead, and stops giving at a real top speed', () => {
    const cruise = at(106);
    const fast = at(140);
    const flat = at(175);
    const beyond = at(260);
    for (const [slower, faster] of [[cruise, fast], [fast, flat]]) {
      expect(faster.boom).toBeGreaterThan(slower.boom);
      expect(faster.fov).toBeGreaterThan(slower.fov);
      expect(faster.anchor.y).toBeGreaterThan(slower.anchor.y);
    }
    expect(beyond.boom).toBeCloseTo(flat.boom, 6);
    expect(beyond.fov).toBeCloseTo(flat.fov, 6);
    // Bounded: a little more of everything, not another camera.
    expect(flat.boom - cruise.boom).toBeLessThan(40);
    expect(flat.fov - cruise.fov).toBeLessThan(0.05);
    // The Lead and the snow well ahead of them are in the picture at every speed.
    for (const rig of [cruise, fast, flat]) {
      expect(rig.project(0, 0, 0).visible).toBe(true);
      expect(rig.project(0, 0, 64).visible).toBe(true);
      expect(rig.project(360, 0, 0).visible).toBe(true);
      expect(rig.safe).toBe(true);
    }
  });

  it('gives none of it with motion reduced', () => {
    const slow = at(0, still, true);
    const fast = at(175, still, true);
    expect(fast.fov).toBe(slow.fov);
    expect(fast.boom).toBeCloseTo(slow.boom, 6);
    expect(fast.anchor.y).toBe(slow.anchor.y);
  });

  it('comes down a little with a tucked rider and with a landing, and not at all with motion reduced', () => {
    const up = at(120);
    const tucked = at(120, { ...still, tuck: 1 });
    const landed = at(120, { ...still, compression: 1 });
    expect(tucked.focus[2]).toBeLessThan(up.focus[2]);
    expect(landed.focus[2]).toBeLessThan(up.focus[2]);
    expect(up.focus[2] - tucked.focus[2]).toBeLessThan(6);
    // Never under the rider's own waist, both at once or not.
    const both = at(120, { ...still, tuck: 1, compression: 1 });
    expect(both.focus[2]).toBeGreaterThanOrEqual(LEAD_BOUND.height * 0.7);
    expect(both.project(0, 0, 50).visible).toBe(true);
    expect(at(120, { ...still, tuck: 1, compression: 1 }, true).focus[2]).toBe(at(120, still, true).focus[2]);
    // A value that is not a number is no tuck at all.
    expect(at(120, { ...still, tuck: Number.NaN, compression: Number.NaN }).focus[2]).toBe(up.focus[2]);
  });
});

describe('the Lead in the air', () => {
  const flying = (jump: number, frames = 240): ChaseRig => {
    const rig = new ChaseRig(() => 0);
    settle(rig, { ...view, speed: 90, jump, lead: { ...view.lead, ride: still } }, frames);
    return rig;
  };

  it('lifts the focus for a hop as far as it always did, and goes up with the rider on a long drop', () => {
    const old = new ChaseRig(() => 0);
    settle(old, { ...view, speed: 90, jump: 20 });
    expect(flying(20).focus[2]).toBeCloseTo(old.focus[2], 9);
    expect(flying(36).focus[2]).toBeCloseTo(LEAD_BOUND.height + 36 * 0.55, 9);
    // Above a hop's height every further unit of air is a unit of focus: the rider is never left out of the top.
    expect(flying(136).focus[2] - flying(36).focus[2]).toBeCloseTo(100, 6);
    for (const jump of [0, 12, 36, 80, 160, 300]) {
      const rig = flying(jump);
      const feet = rig.project(0, 0, jump);
      const head = rig.project(0, 0, jump + 60);
      expect(feet.visible, `feet at ${jump}`).toBe(true);
      expect(head.visible, `head at ${jump}`).toBe(true);
      // Inside what the HUD leaves clear, top to bottom.
      expect(head.y).toBeGreaterThan(view.clear.t);
      expect(feet.y).toBeLessThan(view.clear.b);
      // And the lens is never inside the sphere that holds them.
      expect(Math.hypot(rig.eye[0], rig.eye[1], rig.eye[2] - (LEAD_BOUND.height + jump))).toBeGreaterThan(LEAD_BOUND.radius);
      expect(rig.safe).toBe(true);
    }
  });

  it('follows a drop off a cliff without the focus lurching as the ground falls away', () => {
    // A bench, then a 120-unit drop the rider flies off level and falls from.
    const cliff = (x: number): number => (x < 200 ? 400 : 280);
    const rig = new ChaseRig((x) => cliff(x));
    let altitude = 400;
    let fall = 0;
    let last = Number.NaN;
    let worst = 0;
    for (let i = 0; i < 200; i++) {
      const x = i * 2.2;
      if (x >= 200 && altitude > 280) {
        fall += 260 / 60;
        altitude = Math.max(280, altitude - fall / 60);
      }
      rig.step({ ...view, pos: { x, y: 0 }, speed: 132, jump: altitude - cliff(x), lead: { ...view.lead, ride: still } });
      if (i > 40 && Number.isFinite(last)) worst = Math.max(worst, Math.abs(rig.focus[2] - last));
      last = rig.focus[2];
      // The rider is in the picture the whole way down.
      expect(rig.project(x, 0, altitude + 30).visible, `frame ${i}`).toBe(true);
      expect(rig.eye[2]).toBeGreaterThan(cliff(rig.eye[0]) + 4);
    }
    // The focus moves no faster than the rider falls, give or take the hop's own lag: no jump as the edge goes by.
    expect(worst).toBeLessThan(6);

    // Without the ride, the same drop pulls the focus down 54 units in the frame the ground goes: the old lurch.
    const old = new ChaseRig((x) => cliff(x));
    let jolt = 0;
    last = Number.NaN;
    for (let i = 0; i < 100; i++) {
      const x = i * 2.2;
      old.step({ ...view, pos: { x, y: 0 }, speed: 132, jump: x >= 200 ? 120 : 0 });
      if (i > 40 && Number.isFinite(last)) jolt = Math.max(jolt, Math.abs(old.focus[2] - last));
      last = old.focus[2];
    }
    expect(jolt).toBeGreaterThan(worst * 1.5);
  });

  it('never puts the lens under the snow or inside scenery behind an airborne Lead', () => {
    // Taking off over a bank with a wall behind it: the boom is cut short of both, at every height.
    const bank = (x: number): number => (x < -60 ? 30 + (-60 - x) * 0.9 : 30);
    const wall = (x: number, _y: number, h: number, pad: number): boolean => x > -150 - pad && x < -140 + pad && h < 260 + pad;
    const rig = new ChaseRig(bank, bank, wall);
    for (let i = 0; i < 180; i++) {
      const jump = Math.max(0, 70 * Math.sin((i / 180) * Math.PI));
      rig.step({ ...view, speed: 100, jump, lead: { ...view.lead, ride: still } });
      expect(rig.eye[2]).toBeGreaterThan(bank(rig.eye[0]));
      expect(wall(rig.eye[0], rig.eye[1], rig.eye[2], 0)).toBe(false);
      expect(rig.project(0, 0, 30 + jump + 30).depth).toBeGreaterThan(rig.near);
    }
  });
});

describe('the sightline to the snow ahead', () => {
  // A bench that rolls over into a steep face just ahead of where the Lead is: from low behind, the face is hidden.
  const roll = (x: number): number => {
    const d = Math.min(1, Math.max(0, (x - 40) / 60));
    return 500 - 25.5 * d * d - Math.max(0, x - 100) * 0.85;
  };
  const coming = { ...view, speed: 120, lead: { ...view.lead, ride: still } };
  /** Is the snow the Lead will be on in a moment in plain sight of the lens? */
  const sees = (rig: ChaseRig, x: number): boolean => rig.lineVisible({ x: rig.eye[0], y: rig.eye[1] }, rig.eye[2], { x, y: 0 }, roll(x) + 5);

  it('raises the shot over a roll that hides the landing, by no more than its limit, and lets it down after', () => {
    const blind = new ChaseRig(roll);
    settle(blind, { ...coming, lead: view.lead });
    expect(sees(blind, 114)).toBe(false);

    const rig = new ChaseRig(roll);
    settle(rig, coming);
    expect(rig.rise).toBeGreaterThan(0.05);
    expect(rig.rise).toBeLessThanOrEqual(0.28 + 1e-9);
    expect(rig.pitch).toBeGreaterThan(blind.pitch);
    expect(rig.pitch - blind.pitch).toBeLessThanOrEqual(0.28 + 1e-6);
    expect(sees(rig, 114)).toBe(true);
    // The Lead is still whole in the picture, and the boom was not given up for it.
    expect(rig.project(0, 0, roll(0)).visible).toBe(true);
    expect(rig.project(0, 0, roll(0) + 64).visible).toBe(true);
    expect(rig.boom).toBeGreaterThan(blind.boom * 0.8);
    expect(rig.safe).toBe(true);

    // On open snow again it comes back down, gently.
    const flat = { ...coming, pos: { x: -4000, y: 0 } };
    rig.step(flat);
    expect(rig.rise).toBeGreaterThan(0.04);
    settle(rig, flat, 300);
    expect(rig.rise).toBeLessThan(0.005);
  });

  it('comes in and goes out smoothly, never as a jump of the picture', () => {
    const rig = new ChaseRig(roll);
    settle(rig, { ...coming, pos: { x: -400, y: 0 } });
    let last = rig.pitch;
    let step = 0;
    // Riding up to the roll, over it and on down the face.
    for (let i = 0; i < 400; i++) {
      rig.step({ ...coming, pos: { x: -400 + i * 2, y: 0 } });
      step = Math.max(step, Math.abs(rig.pitch - last));
      last = rig.pitch;
    }
    expect(step).toBeLessThan(0.03);
  });

  it('looks further ahead the faster the Lead is going, and not at all at a walk or looking back at them', () => {
    // A roll 150 units ahead: out of reach of a slow rider's next moment, inside a fast one's.
    const far = (x: number): number => roll(x - 80);
    const ride = (speed: number, orbit = 0): ChaseRig => {
      const rig = new ChaseRig(far);
      settle(rig, { ...view, speed, orbit, lead: { ...view.lead, ride: still } });
      return rig;
    };
    expect(ride(60).rise).toBe(0);
    expect(ride(185).rise).toBeGreaterThan(0.05);
    expect(ride(10).rise).toBe(0);
    const near = new ChaseRig(roll);
    settle(near, { ...coming, speed: 10 });
    expect(near.rise).toBe(0);
    // Orbited round to look back up the hill at the Lead, the snow ahead of them is behind the lens.
    const back = new ChaseRig(roll);
    settle(back, { ...coming, orbit: Math.PI });
    expect(back.rise).toBe(0);
  });

  it('does not reach for a sightline at the price of the shot', () => {
    // A roof just over the boom: any higher and the camera would have to come in on the rider.
    const roof = (x: number, _y: number, h: number, pad: number): boolean => x < -40 && h > 500 + 150 - pad;
    const rig = new ChaseRig(roll, roll, roof);
    settle(rig, coming);
    const blind = new ChaseRig(roll, roll, roof);
    settle(blind, { ...coming, lead: view.lead });
    expect(rig.boom).toBeGreaterThanOrEqual(blind.boom * 0.8);
    expect(roof(rig.eye[0], rig.eye[1], rig.eye[2], 0)).toBe(false);
  });
});

describe('skis and a board off the snow, in the follow camera’s picture', () => {
  const rig = new ChaseRig(() => 100);
  rig.step({ ...view, lead: undefined });
  const corners = (list: SpriteList, quad = 0): number[][] => [0, 1, 2, 3].map((k) =>
    [0, 1, 2].map((j) => list.quads[quad * 22 + k * 3 + j] + rig.origin[j]));
  // A ski 40 long and 4 wide, held at its middle, pointing east.
  const lay = (list: SpriteList, height: number, pitch: number, rotation = 0, ground: (x: number, y: number) => number = () => 100): void =>
    list.plank(SHEET.atlas, 0, 0, height, 40, 4, 0.5, 0.5, 0, 0, 1, 1, rotation, pitch, 0xffffff, 1, ground);

  it('lies as `flat` lays it when it is level, only higher', () => {
    const list = new SpriteList();
    list.begin(rig);
    list.flat(SHEET.atlas, 0, 0, 40, 4, 0.5, 0.5, 0, 0, 1, 1, 0.6, 0xffffff, 1, () => 100, 0);
    lay(list, 130, 0, 0.6);
    expect(list.count).toBe(2);
    const on = corners(list, 0);
    const off = corners(list, 1);
    for (let k = 0; k < 4; k++) {
      expect(off[k][0]).toBeCloseTo(on[k][0], 4);
      expect(off[k][1]).toBeCloseTo(on[k][1], 4);
      expect(on[k][2]).toBeCloseTo(100, 4);
      expect(off[k][2]).toBeCloseTo(130, 4);
    }
  });

  it('tips about its middle, nose up for a positive pitch, without getting any longer', () => {
    const list = new SpriteList();
    list.begin(rig);
    lay(list, 140, 0.5);
    lay(list, 140, -0.5);
    const [tl, tr, br, bl] = corners(list, 0);
    const rise = 20 * Math.sin(0.5);
    // Top left and bottom left are the tail (-x of the picture); top right and bottom right the nose.
    for (const nose of [tr, br]) expect(nose[2]).toBeCloseTo(140 + rise, 3);
    for (const tail of [tl, bl]) expect(tail[2]).toBeCloseTo(140 - rise, 3);
    expect(Math.hypot(tr[0] - tl[0], tr[1] - tl[1], tr[2] - tl[2])).toBeCloseTo(40, 3);
    expect(Math.hypot(bl[0] - tl[0], bl[1] - tl[1], bl[2] - tl[2])).toBeCloseTo(4, 3);
    const down = corners(list, 1);
    expect(down[1][2]).toBeCloseTo(140 - rise, 3);
    expect(down[0][2]).toBeCloseTo(140 + rise, 3);
  });

  it('never goes under the snow, on a slope or at touchdown', () => {
    const slope = (x: number): number => 100 + x * 0.5;
    const list = new SpriteList();
    list.begin(rig);
    lay(list, 101, -0.6, 0, slope);
    lay(list, 100, 0, 0, slope);
    for (const quad of [0, 1]) {
      for (const [x, , z] of corners(list, quad)) expect(z).toBeGreaterThanOrEqual(slope(x) + 0.35 - 1e-3);
    }
  });

  it('is drawn among the standing things, just behind the rider standing on it', () => {
    const list = new SpriteList();
    list.begin(rig);
    list.upright(SHEET.characters, 0, 0, 130, 30, 60, 0.5, 0.7, 0, 0, 1, 1, 0, 0xffffff, 1, false);
    lay(list, 130, 0.3);
    list.flat(SHEET.atlas, 0, 0, 40, 4, 0.5, 0.5, 0, 0, 1, 1, 0, 0xffffff, 1, () => 100);
    const key = (quad: number): number => list.quads[quad * 22 + 21];
    // Sprites are drawn in falling order of key: what lies on the snow first, then standing things from the back.
    expect(key(2)).toBeGreaterThan(5e5);
    expect(Math.abs(key(1))).toBeLessThan(5e5);
    expect(key(1)).toBeGreaterThan(key(0));
    expect(key(1) - key(0)).toBeLessThan(1);
  });
});

describe('what the two cameras are sized for', () => {
  it('still holds Moxie in a smaller, lower sphere than the Lead', () => {
    expect(DOG_BOUND.height).toBeLessThan(LEAD_BOUND.height);
    expect(DOG_BOUND.radius).toBeLessThan(LEAD_BOUND.radius);
  });
});

describe('on skis, on any mountain: the camera comes in on a fast Lead', () => {
  const slope = (x: number): number => 900 - x * 0.35;
  const at = (speed: number, close: number, reduced = false, frames = 240): ChaseRig => {
    const rig = new ChaseRig((x) => slope(x));
    settle(rig, { ...view, speed, reduced, lead: { ...view.lead, close, ride: still } }, frames);
    return rig;
  };

  it('is closer in and wider the faster they go, and changes nothing slow, without it, on a machine or with reduced motion', () => {
    for (const speed of [30, 80, CLOSE_IN.from]) {
      const asked = at(speed, 1);
      const plain = at(speed, 0);
      expect(round(asked.boom)).toBe(round(plain.boom));
      expect(asked.closeness).toBe(0);
    }
    let last = { boom: Infinity, fov: 0 };
    for (const speed of [120, 150, 180, CLOSE_IN.to, 230]) {
      const asked = at(speed, 1);
      const plain = at(speed, 0);
      expect(asked.boom).toBeLessThan(plain.boom);
      expect(asked.fov).toBeGreaterThan(plain.fov);
      expect(asked.boom).toBeLessThanOrEqual(last.boom + 1e-6);
      expect(asked.fov).toBeGreaterThanOrEqual(last.fov - 1e-6);
      last = { boom: asked.boom, fov: asked.fov };
    }
    const flat = at(230, 1);
    expect(flat.closeness).toBeCloseTo(1, 3);
    // Nearer than with the Lead stood still, not only nearer than speed would have stood the camera back.
    expect(flat.boom).toBeLessThan(at(230, 0).boom * 0.65);
    expect(flat.boom).toBeLessThan(at(0, 1).boom * 0.8);
    // Reduced motion, a sled, or no ride: as before.
    expect(at(230, 1, true).closeness).toBe(0);
    expect(round(at(230, 1, true).boom)).toBe(round(at(230, 0, true).boom));
    const sled = new ChaseRig((x) => slope(x));
    settle(sled, { ...view, speed: 230, lead: { ...view.lead, close: 1, vehicle: 1, ride: still } });
    expect(sled.closeness).toBe(0);
  });

  it('comes in over about half a second and goes back out more slowly', () => {
    const rig = new ChaseRig((x) => slope(x));
    settle(rig, { ...view, speed: 60, lead: { ...view.lead, close: 1, ride: still } }, 60);
    let frames = 0;
    while (rig.closeness < 0.63 && frames < 600) {
      rig.step({ ...view, speed: 230, lead: { ...view.lead, close: 1, ride: still } });
      frames++;
    }
    const inTime = frames / 60;
    settle(rig, { ...view, speed: 230, lead: { ...view.lead, close: 1, ride: still } });
    frames = 0;
    while (rig.closeness > 0.37 && frames < 600) {
      rig.step({ ...view, speed: 60, lead: { ...view.lead, close: 1, ride: still } });
      frames++;
    }
    const outTime = frames / 60;
    expect(inTime).toBeGreaterThan(0.25);
    expect(inTime).toBeLessThan(0.7);
    expect(outTime).toBeGreaterThan(inTime * 1.4);
  });

  it('is well in at the Wild Mountain\'s own pace, not only at Titan\'s', () => {
    // A Lead flat out on the Wild Mountain runs about 115 to 160.
    expect(at(140, 1).closeness).toBeGreaterThan(0.5);
    expect(at(160, 1).closeness).toBeGreaterThan(0.8);
    expect(at(140, 1).boom).toBeLessThan(at(140, 0).boom * 0.75);
  });

  it('shivers flat out as the skis chatter, a little and never in a beat, and not at all slow or with reduced motion', () => {
    const shake = (speed: number, reduced = false): number[] => {
      const rig = at(speed, 1, reduced);
      const rolls: number[] = [];
      for (let i = 0; i < 120; i++) {
        rig.step({ ...view, speed, reduced, lead: { ...view.lead, close: 1, ride: still } });
        rolls.push(rig.chatter);
      }
      return rolls;
    };
    const flat = shake(230);
    const most = Math.max(...flat.map(Math.abs));
    expect(most).toBeGreaterThan(CLOSE_IN.chatter * 0.5);
    expect(most).toBeLessThanOrEqual(CLOSE_IN.chatter + 1e-9);
    // It goes both ways, and does not repeat every few frames.
    expect(flat.some((r) => r > 0) && flat.some((r) => r < 0)).toBe(true);
    expect(new Set(flat.map((r) => r.toFixed(5))).size).toBeGreaterThan(60);
    expect(Math.max(...shake(60).map(Math.abs))).toBe(0);
    expect(Math.max(...shake(230, true).map(Math.abs))).toBe(0);
  });
});
