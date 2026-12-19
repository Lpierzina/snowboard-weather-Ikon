// Ines's snowcat as numbers: the mesh it is built into, the two belts that run it, what a camera in the seat can
// see, and the actor that carries a pose from one frame to the next. Nothing here needs a browser.
import { describe, expect, it } from 'vitest';
import { GROUND_FRAG } from '../src/game/chase/shaders';
import { MACHINE_SLOTS, MACHINE_VERTICES, MAX_AIRCRAFT, MAX_RESCUE_SLEDS, MAX_SNOWCATS, MachineVisuals, CAT_RANGE, CAT_SHAPE } from '../src/game/chase/machine-visuals';
import { CAT, CAT_MAX_VERTICES, CAT_VERTEX, SNOWCAT, SnowcatMesh, snowcatDoor, snowcatEye, snowcatHitch, snowcatRearDoor, type SnowcatBuild, type SnowcatPose } from '../src/game/chase/snowcat';
import { FX_BELT, FX_GROUND, FX_SHEET, type FxList } from '../src/game/chase/snowmobile-effects';
import { MAX_SLEDS } from '../src/game/chase/snowmobile-visuals';

const flat = (): number => 0;
const FRAME = 1 / 60;
/** How many of its vertices are Ines's orange, at the least: the tub, the cab, the rear cabin, the fenders. */
const ORANGE_LEAST = 150;

const input = (over: Partial<SnowcatBuild> = {}): SnowcatBuild => ({
  heading: 0, pitch: 0, roll: 0, compression: 0, bob: 0, trackLeft: 0, trackRight: 0, sink: 0, operator: 'ines', stickLeft: 0, stickRight: 0, sway: 0,
  blade: 0, door: 0, rearDoor: 0, brake: 0, lights: true, beacon: true, spin: 0, patient: false, towing: false, view: 'outside', low: false, ground: flat, ...over,
});
const build = (over: Partial<SnowcatBuild> = {}): SnowcatMesh => {
  const mesh = new SnowcatMesh();
  mesh.build(input(over));
  return mesh;
};
const pose = (over: Partial<SnowcatPose> = {}): SnowcatPose => ({ id: 'cat', x: 0, y: 0, heading: 0, speed: 0, operator: 'ines', ...over });
const apart = (a: ArrayLike<number>, b: { x: number; y: number; z: number }): number => Math.hypot(a[0] - b.x, a[1] - b.y, a[2] - b.z);

interface Bounds { lo: number[]; hi: number[]; lamps: number; orange: number }
const measure = (mesh: SnowcatMesh, from = 0, to = mesh.count): Bounds => {
  const out: Bounds = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], lamps: 0, orange: 0 };
  for (let i = from; i < to; i++) {
    const o = i * CAT_VERTEX;
    for (let k = 0; k < 3; k++) {
      out.lo[k] = Math.min(out.lo[k], mesh.data[o + k]);
      out.hi[k] = Math.max(out.hi[k], mesh.data[o + k]);
    }
    if (mesh.data[o + 9] > 1.5) out.lamps++;
    if (mesh.data[o + 6] > 0.8 && mesh.data[o + 7] > 0.3 && mesh.data[o + 7] < 0.62 && mesh.data[o + 8] < 0.3) out.orange++;
  }
  return out;
};

/** How far along a ray from `eye` the first solid triangle is, or Infinity. */
const sight = (mesh: SnowcatMesh, eye: ArrayLike<number>, dir: readonly number[]): number => {
  const d = mesh.data;
  let best = Infinity;
  for (let t = 0; t < mesh.opaque; t += 3) {
    const a = t * CAT_VERTEX;
    const b = a + CAT_VERTEX;
    const c = b + CAT_VERTEX;
    const e1 = [d[b] - d[a], d[b + 1] - d[a + 1], d[b + 2] - d[a + 2]];
    const e2 = [d[c] - d[a], d[c + 1] - d[a + 1], d[c + 2] - d[a + 2]];
    const p = [dir[1] * e2[2] - dir[2] * e2[1], dir[2] * e2[0] - dir[0] * e2[2], dir[0] * e2[1] - dir[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-9) continue;
    const s = [eye[0] - d[a], eye[1] - d[a + 1], eye[2] - d[a + 2]];
    const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
    if (u < 0 || u > 1) continue;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = (dir[0] * q[0] + dir[1] * q[1] + dir[2] * q[2]) / det;
    if (v < 0 || u + v > 1) continue;
    const along = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
    if (along > 0.01 && along < best) best = along;
  }
  return best;
};
const ray = (yaw: number, pitch: number): number[] => {
  const cp = Math.cos((pitch * Math.PI) / 180);
  return [cp * Math.cos((yaw * Math.PI) / 180), cp * Math.sin((yaw * Math.PI) / 180), Math.sin((pitch * Math.PI) / 180)];
};

class Recorder implements FxList {
  count = 0;
  readonly puffs: { x: number; y: number; z: number; tint: number; sheet: number }[] = [];
  readonly patches: { corners: number[]; u0: number; u1: number; tint: number; alpha: number }[] = [];
  upright(sheet: number, x: number, y: number, height: number, _w: number, _h: number, _ox: number, _oy: number, _u0: number, _v0: number, _u1: number, _v1: number, _rotation: number, tint: number): void {
    this.count++;
    this.puffs.push({ x, y, z: height, tint, sheet });
  }
  patch(_sheet: number, corners: ArrayLike<number>, from: number, u0: number, _v0: number, u1: number, _v1: number, tint: number, alpha: number): void {
    this.count++;
    this.patches.push({ corners: Array.from({ length: 12 }, (_, k) => corners[from + k]), u0, u1, tint, alpha });
  }
}

/** Drives one cat for `seconds`, the pose made afresh each frame from where it has got to. */
const drive = (visuals: MachineVisuals, seconds: number, each: (time: number, x: number) => Partial<SnowcatPose>, start = { x: 0, time: 0 }): { x: number; time: number } => {
  const at = { ...start };
  for (let t = 0; t < seconds - 1e-9; t += FRAME) {
    const over = each(at.time, at.x);
    at.x += (over.speed ?? 0) * FRAME;
    at.time += FRAME;
    visuals.update([pose({ x: at.x, ...over })], undefined, at.time, false, flat);
  }
  return at;
};

describe('snowcat mesh', () => {
  it('is a light, well-formed mesh with its glass at the end, and lighter still at low detail', () => {
    const high = build();
    const low = build({ low: true });
    expect(high.count % 3).toBe(0);
    expect(high.count).toBeLessThanOrEqual(CAT_MAX_VERTICES);
    expect(high.count / 3).toBeGreaterThan(1200);
    // The working detail (rims, dampers, sprocket teeth, lamp housings, seams, wear) raised its budget from 2400.
    expect(high.count / 3).toBeLessThan(3400);
    expect(low.count).toBeLessThan(high.count * 0.6);
    expect(high.opaque).toBeGreaterThan(0);
    expect(high.opaque).toBeLessThan(high.count);
    expect(high.opaque % 3).toBe(0);
    for (const mesh of [high, low]) {
      for (let i = 0; i < mesh.count * CAT_VERTEX; i++) expect(Number.isFinite(mesh.data[i])).toBe(true);
      for (let i = 0; i < mesh.count; i++) {
        const o = i * CAT_VERTEX;
        expect(Math.hypot(mesh.data[o + 3], mesh.data[o + 4], mesh.data[o + 5])).toBeCloseTo(1, 3);
      }
    }
    // The fullest it can be asked for still fits its place in the buffer.
    const full = build({ door: 1, rearDoor: 1, patient: true, towing: true, brake: 1, blade: -1 });
    expect(full.count).toBeLessThanOrEqual(CAT_MAX_VERTICES);
  });

  it('looks like a working machine kept up every day: tinted glass, a detailed running gear, its wear and fittings', () => {
    const high = build();
    const low = build({ low: true });
    const colours = (mesh: SnowcatMesh, from = 0, to = mesh.count): string[] => {
      const out: string[] = [];
      for (let i = from; i < to; i++) {
        const o = i * CAT_VERTEX;
        out.push(`${mesh.data[o + 6].toFixed(2)},${mesh.data[o + 7].toFixed(2)},${mesh.data[o + 8].toFixed(2)}`);
      }
      return out;
    };
    // The glass is tinted: darker than clear sky glass, and a touch green-blue, so it reads as glass from outside.
    const glass = colours(high, high.opaque);
    expect(glass.length).toBeGreaterThan(0);
    for (const c of glass) {
      const [r, g, bl] = c.split(',').map(Number);
      expect(Math.max(r, g, bl)).toBeLessThan(0.75);
      expect(bl).toBeGreaterThan(r);
    }
    // Mirror glass, primer through the chipped paint, and seams: there at full detail, left out at low.
    const has = (mesh: SnowcatMesh, rgb: string): number => colours(mesh, 0, mesh.opaque).filter((c) => c === rgb).length;
    for (const rgb of ['0.62,0.72,0.84', '0.42,0.44,0.45', '0.23,0.14,0.09']) {
      expect(has(high, rgb)).toBeGreaterThan(0);
      expect(has(low, rgb)).toBe(0);
    }
    // The sprocket's teeth turn with the belt: the mesh is not the same once it has run a little way.
    const moved = build({ trackLeft: 5, trackRight: 5 });
    expect(Array.from(moved.data.subarray(0, moved.count * CAT_VERTEX))).not.toEqual(Array.from(high.data.subarray(0, high.count * CAT_VERTEX)));
    // The running gear is wider than the belt: the rims, the dampers and the rollers stand out on its outer face.
    const belts = measure(high);
    expect(belts.hi[1]).toBeGreaterThan(SNOWCAT.gauge + SNOWCAT.track.half);
  });

  it('is the same mesh from the same numbers', () => {
    const a = build({ trackLeft: 41, trackRight: 17, heading: 0.7, door: 0.4 });
    const b = build({ trackLeft: 41, trackRight: 17, heading: 0.7, door: 0.4 });
    expect(b.count).toBe(a.count);
    expect(Array.from(b.data.subarray(0, b.count * CAT_VERTEX))).toEqual(Array.from(a.data.subarray(0, a.count * CAT_VERTEX)));
  });

  it('stands on the snow at the size of the machine: orange, with a cab, lamps and a blade', () => {
    const mesh = build();
    const all = measure(mesh);
    // Blade to hitch along it, belt to belt across it, snow to aerial.
    expect(all.hi[0] - all.lo[0]).toBeGreaterThan(SNOWCAT.length - 12);
    expect(all.hi[0] - all.lo[0]).toBeLessThan(SNOWCAT.length + 4);
    expect(all.hi[1] - all.lo[1]).toBeGreaterThan(SNOWCAT.width - 4);
    expect(all.hi[1] - all.lo[1]).toBeLessThan(SNOWCAT.width + 10);
    expect(all.hi[2]).toBeGreaterThanOrEqual(SNOWCAT.height);
    expect(all.hi[2]).toBeLessThan(SNOWCAT.height + 8);
    // On the snow, the bars of its belts bitten a little into it.
    expect(all.lo[2]).toBeLessThanOrEqual(0);
    expect(all.lo[2]).toBeGreaterThan(-3.2);
    expect(Math.hypot(all.hi[0], all.hi[1], all.hi[2] - SNOWCAT.bound.height)).toBeLessThan(SNOWCAT.bound.radius);
    // Ines's orange is most of what is painted, and the lamps are lit.
    expect(all.orange).toBeGreaterThan(ORANGE_LEAST);
    expect(all.lamps).toBeGreaterThan(100);
    expect(measure(build({ lights: false, beacon: false })).lamps).toBe(0);
    // The brake brightens the tail lamps even with the rest dark.
    expect(measure(build({ lights: false, beacon: false, brake: 1 })).lamps).toBeGreaterThan(0);
    // Someone in the seat is more to draw than an empty cab, and her head is where her eyes are.
    expect(mesh.count).toBeGreaterThan(build({ operator: null }).count);
    expect(Math.hypot(mesh.marks.helmet[0] - mesh.marks.eye[0], mesh.marks.helmet[1] - mesh.marks.eye[1], mesh.marks.helmet[2] - mesh.marks.eye[2])).toBeLessThan(12);
    // Glass only in the glass pass.
    const glass = measure(mesh, mesh.opaque);
    expect(glass.hi[2]).toBeGreaterThan(70);
    expect(glass.lo[2]).toBeGreaterThan(40);
  });

  it('points where it is headed: east is forward at 0, its left is to the north, and the marks agree with the pose', () => {
    const east = build();
    expect(east.marks.nose[0]).toBeGreaterThan(55);
    expect(east.marks.tail[0]).toBeLessThan(-70);
    expect(east.marks.door[1]).toBeLessThan(-20);
    expect(Array.from(east.forward).map((v) => Math.round(v * 1000) / 1000)).toEqual([1, 0, 0]);
    expect(Array.from(east.up).map((v) => Math.round(v * 1000) / 1000)).toEqual([0, 0, 1]);
    const south = build({ heading: Math.PI / 2 });
    expect(south.marks.nose[1]).toBeGreaterThan(55);
    expect(south.marks.door[0]).toBeGreaterThan(20);
    expect(south.forward[1]).toBeCloseTo(1, 6);

    // What the helpers say from a pose alone is where the mesh has them, on any heading and any slope.
    for (const p of [pose(), pose({ heading: 2.1 }), pose({ heading: -0.6, pitch: 0.2 }), pose({ heading: 0.9, roll: -0.12 })]) {
      // Lying as the snow lies: a slope that climbs along it by its pitch and falls away to its right by its roll.
      const cos = Math.cos(p.heading);
      const sin = Math.sin(p.heading);
      const ground = (dx: number, dy: number): number => Math.tan(p.pitch ?? 0) * (dx * cos + dy * sin) - Math.tan(p.roll ?? 0) * (-dx * sin + dy * cos);
      const mesh = build({ heading: p.heading, pitch: p.pitch ?? 0, roll: p.roll ?? 0, ground });
      for (const [mark, helper] of [[mesh.marks.eye, snowcatEye], [mesh.marks.hitch, snowcatHitch], [mesh.marks.door, snowcatDoor], [mesh.marks.rearDoor, snowcatRearDoor]] as const) {
        expect(apart(mark, helper(p, 0))).toBeLessThan(0.6);
      }
    }
    // The hitch is at the back and low, the eye high in the cab between the belts.
    expect(east.marks.hitch[0]).toBeCloseTo(SNOWCAT.hitch.x, 3);
    expect(east.marks.hitch[2]).toBeLessThan(26);
    expect(east.marks.eye[2]).toBeGreaterThan(70);
    expect(Math.abs(east.marks.eye[1])).toBeLessThan(1);
  });

  it('runs each belt by itself with the ground that side has covered', () => {
    const still = build();
    const left = build({ trackLeft: 9 });
    const right = build({ trackRight: 9 });
    expect(still.grousers[0].length).toBe(CAT.grousers.high * 2);
    expect(still.grousers[1]).toEqual(still.grousers[0]);
    // Only the belt that has run has moved.
    expect(left.grousers[0]).not.toEqual(still.grousers[0]);
    expect(left.grousers[1]).toEqual(still.grousers[1]);
    expect(right.grousers[1]).not.toEqual(still.grousers[1]);
    expect(right.grousers[0]).toEqual(still.grousers[0]);
    expect(right.grousers[1]).toEqual(left.grousers[0]);

    // Going forward the run on the snow goes backward along the machine, and stays on the snow.
    const low = (list: number[]): { x: number; z: number }[] => {
      const out = [];
      for (let i = 0; i < list.length; i += 2) if (list[i + 1] < 1 && Math.abs(list[i]) < 50) out.push({ x: list[i], z: list[i + 1] });
      return out.sort((a, b) => a.x - b.x);
    };
    const before = low(still.grousers[0]);
    const after = low(build({ trackLeft: 3 }).grousers[0]);
    expect(before.length).toBeGreaterThan(6);
    const nearest = (x: number): number => after.reduce((best, bar) => (Math.abs(bar.x - x) < Math.abs(best - x) ? bar.x : best), Infinity);
    for (const bar of before.slice(2, -2)) expect(nearest(bar.x - 3)).toBeCloseTo(bar.x - 3, 1);
    // A whole turn of the belt later it is the same picture.
    const round = build({ trackLeft: CAT.round, trackRight: -CAT.round });
    for (let i = 0; i < still.grousers[0].length; i++) {
      expect(round.grousers[0][i]).toBeCloseTo(still.grousers[0][i], 6);
      expect(round.grousers[1][i]).toBeCloseTo(still.grousers[1][i], 6);
    }
    // Fewer bars at low detail, still on both belts.
    expect(build({ low: true }).grousers[1].length).toBe(CAT.grousers.low * 2);
  });

  it('keeps every road wheel on the snow under it, as far as its arm reaches', () => {
    const level = build();
    for (const h of level.wheels) expect(h).toBeCloseTo(0, 6);
    // A mound under the middle of the left belt only.
    const mound = build({ ground: (dx, dy) => (dy < -18 ? 3 * Math.exp(-(dx * dx) / 180) : 0) });
    const left = Array.from(mound.wheels.subarray(0, CAT.wheels.length));
    const right = Array.from(mound.wheels.subarray(CAT.wheels.length));
    expect(Math.max(...left)).toBeGreaterThan(1.5);
    expect(left[2]).toBeGreaterThan(left[0]);
    expect(left[2]).toBeGreaterThan(left[4]);
    for (const h of right) expect(Math.abs(h)).toBeLessThan(0.3);
    for (const h of left) expect(h).toBeLessThanOrEqual(CAT.wheel.up + 1e-9);
    // Loaded, it sits lower on its belts; hanging, higher.
    expect(measure(build({ compression: 1 })).hi[2]).toBeLessThan(measure(build()).hi[2] - 2);
    expect(measure(build({ compression: -1 })).hi[2]).toBeGreaterThan(measure(build()).hi[2] + 2);
  });

  it('rests on the slope it is on, and sinks a little into soft snow', () => {
    const slope = 0.2;
    const mesh = build({ pitch: Math.atan(slope), ground: (dx) => dx * slope });
    // Uphill is east here: every corner of the belts is at the snow under it.
    for (const mark of [mesh.marks.frontLeft, mesh.marks.frontRight, mesh.marks.rearLeft, mesh.marks.rearRight]) {
      expect(Math.abs(mark[2] - mark[0] * slope)).toBeLessThan(1.5);
    }
    expect(mesh.marks.nose[2]).toBeGreaterThan(mesh.marks.tail[2]);
    expect(mesh.forward[2]).toBeGreaterThan(0.15);
    expect(measure(build({ sink: 2.4 })).lo[2]).toBeLessThan(measure(build()).lo[2] - 2);
  });

  it('moves what moves: the blade, both doors, the sticks and the beacon', () => {
    const carried = build();
    expect(build({ blade: -1 }).marks.blade[2]).toBeLessThan(carried.marks.blade[2] - 4);
    expect(build({ blade: 1 }).marks.blade[2]).toBeGreaterThan(carried.marks.blade[2] + 6);
    // The cab door swings out to the left (north, heading east); the rear door out behind.
    const open = build({ door: 1, rearDoor: 1 });
    expect(open.marks.doorEdge[1]).toBeLessThan(carried.marks.doorEdge[1] - 12);
    expect(open.marks.rearDoorEdge[0]).toBeLessThan(carried.marks.rearDoorEdge[0] - 10);
    expect(measure(open).lo[0]).toBeLessThan(measure(carried).lo[0] - 8);
    // Each stick with its own belt.
    const turning = build({ stickLeft: 1, stickRight: -1 });
    expect(turning.marks.stickLeft[0]).toBeGreaterThan(carried.marks.stickLeft[0] + 1);
    expect(turning.marks.stickRight[0]).toBeLessThan(carried.marks.stickRight[0] - 1);
    // The beacon's lamp goes round: the mesh differs, the count does not.
    const spun = build({ spin: 1.6 });
    expect(spun.count).toBe(carried.count);
    expect(Array.from(spun.data.subarray(0, spun.count * CAT_VERTEX))).not.toEqual(Array.from(carried.data.subarray(0, carried.count * CAT_VERTEX)));
    // Someone loaded in the back and a pin dropped on the hitch are both more to draw.
    expect(build({ patient: true }).count).toBeGreaterThan(carried.count);
    expect(build({ towing: true }).count).toBeGreaterThan(carried.count);
  });

  it('leaves the forward glass clear for a camera in the seat', () => {
    const cab = build({ view: 'cab' });
    const outside = build({ view: 'outside' });
    const open = build({ view: 'cab-open' });
    const eye = cab.marks.eye;
    expect(Array.from(eye)).toEqual(Array.from(outside.marks.eye));
    // From the seat, the whole windscreen: nothing solid for thirty degrees either side and from the dash to the header.
    for (let pitch = -20; pitch <= 15; pitch += 5) {
      for (let yaw = -30; yaw <= 30; yaw += 5) expect(sight(cab, eye, ray(yaw, pitch)), `${yaw} ${pitch}`).toBe(Infinity);
    }
    // No pane in front of the lens, no seat or driver round it: only the rear cabin keeps its windows.
    expect(cab.count - cab.opaque).toBeLessThan(outside.count - outside.opaque);
    expect(measure(cab, cab.opaque).hi[0]).toBeLessThan(0);
    // No driver is built round the lens: the helmet's mark stays parked where nobody is, as it is with the cab left out.
    // (The cab view now carries the full working dashboard, so it is no longer smaller than the outside one by count.)
    expect(Array.from(cab.marks.helmet)).toEqual([SNOWCAT.eye.x - 5, 0, SNOWCAT.eye.z + 4]);
    expect(apart(outside.marks.helmet, { x: SNOWCAT.eye.x - 5, y: 0, z: SNOWCAT.eye.z + 4 })).toBeGreaterThan(1);
    // The cab is still round the camera: pillars to each side, the dash below, the roof above.
    expect(sight(cab, eye, ray(-55, 0))).toBeLessThan(80);
    expect(sight(cab, eye, ray(55, 0))).toBeLessThan(80);
    expect(sight(cab, eye, ray(0, -45))).toBeLessThan(60);
    expect(sight(cab, eye, ray(0, 35))).toBeLessThan(60);
    // Nothing is nearer the lens than a near plane can clear.
    for (let pitch = -80; pitch <= 80; pitch += 20) {
      for (let yaw = -180; yaw < 180; yaw += 20) expect(sight(cab, eye, ray(yaw, pitch))).toBeGreaterThan(8);
    }
    // With the cab left to an overlay there is nothing round the seat at all, and the machine below is still there.
    for (const yaw of [-90, 0, 90]) expect(sight(open, eye, ray(yaw, 10))).toBe(Infinity);
    expect(sight(open, eye, ray(0, -60))).toBeLessThan(90);
    expect(measure(open).hi[2]).toBeLessThan(SNOWCAT.eye.z);
  });
});

describe('snowcat actor', () => {
  it('has a place of its own in the buffer and a shadow of its own on the snow', () => {
    expect(MACHINE_SLOTS.length).toBe(MAX_SNOWCATS + MAX_RESCUE_SLEDS + MAX_AIRCRAFT);
    let next = 0;
    for (const slot of MACHINE_SLOTS) {
      expect(slot.first).toBe(next);
      next += slot.capacity;
    }
    expect(next).toBe(MACHINE_VERTICES);
    expect(MACHINE_SLOTS[0].capacity).toBe(CAT_MAX_VERTICES);
    const pools = MAX_SLEDS + MAX_SNOWCATS + MAX_RESCUE_SLEDS + MAX_AIRCRAFT;
    expect(GROUND_FRAG).toContain(`uniform vec4 uSled[${pools}]`);
    expect(GROUND_FRAG).toContain(`uniform vec4 uSledAxis[${pools}]`);
    expect(GROUND_FRAG).toContain(`i < ${pools}; i++`);
  });

  it('builds a cat standing dark only once, and one with its beacon lit only as the lamp comes round', () => {
    const visuals = new MachineVisuals();
    let rebuilt = 0;
    for (let i = 0; i < 120; i++) {
      visuals.update([pose({ lights: false, beacon: false })], undefined, i * FRAME, false, flat);
      rebuilt += visuals.stats.rebuilt;
    }
    expect(rebuilt).toBe(1);
    expect(visuals.stats.snowcats).toBe(1);
    expect(visuals.snowcat('cat')).toBe(visuals.cats[0]);
    expect(visuals.snowcat('other')).toBeNull();
    const lit = new MachineVisuals();
    rebuilt = 0;
    for (let i = 0; i < 120; i++) {
      lit.update([pose({ lights: true })], undefined, i * FRAME, false, flat);
      rebuilt += lit.stats.rebuilt;
    }
    expect(rebuilt).toBeGreaterThan(8);
    expect(rebuilt).toBeLessThan(60);
    // Asked for less motion, the beacon holds steady and it is built once.
    const calm = new MachineVisuals();
    rebuilt = 0;
    for (let i = 0; i < 120; i++) {
      calm.update([pose({ lights: true, reduced: true })], undefined, i * FRAME, false, flat);
      rebuilt += calm.stats.rebuilt;
    }
    expect(rebuilt).toBe(1);
  });

  it('runs both belts alike going straight, and the outside one further through a turn', () => {
    const straight = new MachineVisuals();
    drive(straight, 2, () => ({ speed: 60 }));
    const a = straight.cats[0];
    expect(a.trackLeft).toBeGreaterThan(117);
    expect(a.trackLeft).toBeLessThanOrEqual(120.001);
    expect(a.trackRight).toBeCloseTo(a.trackLeft, 6);

    // Turning right (the heading growing), the left belt is the outside one.
    const turning = new MachineVisuals();
    drive(turning, 2, (time) => ({ speed: 60, heading: time * 0.5 }));
    const b = turning.cats[0];
    expect(b.yawRate).toBeGreaterThan(0.4);
    expect(b.trackLeft).toBeGreaterThan(b.trackRight + 40);
    expect(b.trackLeft - b.trackRight).toBeCloseTo(2 * 0.5 * SNOWCAT.gauge * 2, -1);
    expect(b.belts.left).toBeGreaterThan(b.belts.right);
    // The sticks follow the belts.
    expect(b.stickLeft).toBeGreaterThan(b.stickRight);

    // Turning on the spot, one belt runs forward and the other back.
    const spin = new MachineVisuals();
    drive(spin, 1.5, (time) => ({ speed: 0, heading: -time * 0.8 }));
    const c = spin.cats[0];
    expect(c.trackRight).toBeGreaterThan(10);
    expect(c.trackLeft).toBeLessThan(-10);

    // Told each belt's own speed, it takes them as they are.
    const told = new MachineVisuals();
    drive(told, 1, () => ({ speed: 30, tracks: { left: 10, right: 50 } }));
    expect(told.cats[0].trackLeft).toBeCloseTo(10, -0.5);
    expect(told.cats[0].trackRight).toBeCloseTo(50, -0.5);
  });

  it('says where the camera, the hitch and the cab axes are, as drawn', () => {
    const visuals = new MachineVisuals();
    const p = pose({ x: 400, y: 300, heading: 1.1, powder: 0 });
    visuals.update([p], undefined, 0, false, () => 50);
    const cat = visuals.snowcat('cat');
    expect(cat).not.toBeNull();
    if (!cat) return;
    expect(apart(cat.eye, snowcatEye(p, 50))).toBeLessThan(0.05);
    expect(apart(cat.hitch, snowcatHitch(p, 50))).toBeLessThan(0.05);
    expect(cat.forward[0]).toBeCloseTo(Math.cos(1.1), 4);
    expect(cat.forward[1]).toBeCloseTo(Math.sin(1.1), 4);
    expect(cat.up[2]).toBeCloseTo(1, 4);
    expect(cat.ground).toBe(50);
    expect(cat.view).toBe('outside');
    // In the seat the mesh is the cab's inside, and the eye has not moved.
    visuals.update([{ ...p, view: 'cab' }], undefined, FRAME, false, () => 50);
    expect(visuals.snowcat('cat')?.view).toBe('cab');
    expect(apart(cat.eye, snowcatEye(p, 50))).toBeLessThan(0.05);
  });

  it('lies as the snow lies when it is not told how, and takes an attitude it is given', () => {
    const slope = (x: number): number => x * 0.15;
    const visuals = new MachineVisuals();
    for (let i = 0; i < 90; i++) visuals.update([pose()], undefined, i * FRAME, false, slope);
    const cat = visuals.cats[0];
    expect(cat.pitch).toBeCloseTo(Math.atan(0.15), 2);
    expect(Math.abs(cat.roll)).toBeLessThan(0.01);
    expect(cat.plane[0]).toBeCloseTo(0.15, 3);
    for (let i = 90; i < 180; i++) visuals.update([pose({ pitch: -0.1, roll: 0.2 })], undefined, i * FRAME, false, slope);
    expect(cat.pitch).toBeCloseTo(-0.1, 2);
    expect(cat.roll).toBeCloseTo(0.2, 2);
  });

  it('eases its doors and its blade rather than snapping them, and settles', () => {
    const visuals = new MachineVisuals();
    visuals.update([pose({ lights: false, beacon: false })], undefined, 0, false, flat);
    const cat = visuals.cats[0];
    visuals.update([pose({ lights: false, beacon: false, door: 1, rearDoor: 1, blade: -1 })], undefined, FRAME, false, flat);
    expect(cat.door).toBeGreaterThan(0);
    expect(cat.door).toBeLessThan(0.3);
    expect(cat.blade).toBeLessThan(0);
    expect(cat.blade).toBeGreaterThan(-0.3);
    let rebuilt = 0;
    for (let i = 2; i < 400; i++) {
      visuals.update([pose({ lights: false, beacon: false, door: 1, rearDoor: 1, blade: -1 })], undefined, i * FRAME, false, flat);
      if (i > 300) rebuilt += visuals.stats.rebuilt;
    }
    expect(cat.door).toBe(1);
    expect(cat.rearDoor).toBe(1);
    expect(cat.blade).toBe(-1);
    expect(rebuilt).toBe(0);
  });

  it('takes a blow on its springs once, and throws one ring of snow', () => {
    const visuals = new MachineVisuals();
    const at = drive(visuals, 0.5, () => ({ speed: 40, lights: false, beacon: false }));
    const cat = visuals.cats[0];
    const rest = cat.compression;
    const before = visuals.effects?.stats.particles ?? 0;
    visuals.update([pose({ x: at.x, speed: 40, impact: 0.8, lights: false, beacon: false })], undefined, at.time + FRAME, false, flat);
    expect(cat.compression).toBeGreaterThan(rest + 0.4);
    expect(visuals.effects?.stats.particles ?? 0).toBeGreaterThan(before + 3);
    const held = visuals.effects?.stats.particles ?? 0;
    // Held, it is the same blow: no second ring.
    visuals.update([pose({ x: at.x, speed: 40, impact: 0.8, lights: false, beacon: false })], undefined, at.time + 2 * FRAME, false, flat);
    expect(visuals.effects?.stats.particles ?? 0).toBeLessThanOrEqual(held + 2);
  });

  it('presses a belt track under each side and throws snow behind it, and neither while it stands', () => {
    const visuals = new MachineVisuals();
    for (let i = 0; i < 60; i++) visuals.update([pose()], undefined, i * FRAME, false, flat);
    const still = new Recorder();
    visuals.draw(still, [0, -600, 300], [0, 1, 0]);
    expect(still.patches.filter((p) => p.tint !== 0xffe6a8).length).toBe(0);
    expect(visuals.stats.particles).toBe(0);

    const at = drive(visuals, 3, () => ({ speed: 80, powder: 0.8 }), { x: 0, time: 1 });
    const list = new Recorder();
    visuals.draw(list, [at.x, -600, 300], [0, 1, 0]);
    const pressed = list.patches.filter((p) => p.tint !== 0xffe6a8);
    expect(pressed.length).toBeGreaterThan(8);
    expect(visuals.stats.particles).toBeGreaterThan(6);
    // Two tracks, one under each belt, each a belt wide, and both cut from the belt's own print.
    const north = pressed.filter((p) => p.corners[1] < 0);
    const south = pressed.filter((p) => p.corners[1] > 0);
    expect(north.length).toBeGreaterThan(3);
    expect(south.length).toBeGreaterThan(3);
    for (const p of pressed) {
      const ys = [p.corners[1], p.corners[4], p.corners[7], p.corners[10]];
      expect(Math.min(...ys.map(Math.abs))).toBeGreaterThan(SNOWCAT.gauge - SNOWCAT.track.half - 0.5);
      expect(Math.max(...ys.map(Math.abs))).toBeLessThan(SNOWCAT.gauge + SNOWCAT.track.half + 0.5);
      expect(p.u0).toBeGreaterThanOrEqual(FX_BELT[0] - 1e-6);
      expect(p.u1).toBeLessThanOrEqual(FX_BELT[2] + 1e-6);
      // Behind the machine, never ahead of it.
      expect(Math.max(p.corners[0], p.corners[3], p.corners[6], p.corners[9])).toBeLessThan(at.x);
    }
    expect(CAT_SHAPE.trail.kind).toBe(FX_GROUND.belt);
    // The snow in the air is behind it too.
    const thrown = list.puffs.filter((p) => p.tint !== 0xffb040);
    expect(thrown.length).toBeGreaterThan(4);
    const behind = thrown.filter((p) => p.x < at.x - 40).length;
    expect(behind).toBeGreaterThan(thrown.length * 0.7);

    // Asked for none of it, it is the machine alone.
    const bare = new MachineVisuals();
    drive(bare, 2, () => ({ speed: 80, powder: 0.8, effects: false }));
    const none = new Recorder();
    bare.draw(none, [0, -600, 300], [0, 1, 0]);
    expect(none.count).toBe(0);
    const without = new MachineVisuals(false);
    drive(without, 1, () => ({ speed: 80 }));
    without.draw(none, [0, -600, 300], [0, 1, 0]);
    expect(none.count).toBe(0);
    expect(without.stats.snowcats).toBe(1);
  });

  it('rolls snow off the ends of a lowered blade, and lights the snow ahead and its beacon', () => {
    const carried = new MachineVisuals();
    const at = drive(carried, 2, () => ({ speed: 50, powder: 0.1, lights: false, beacon: false }));
    const down = new MachineVisuals();
    drive(down, 2, () => ({ speed: 50, powder: 0.1, lights: false, beacon: false, blade: -1 }));
    const a = new Recorder();
    const b = new Recorder();
    carried.draw(a, [at.x, -600, 300], [0, 1, 0]);
    down.draw(b, [at.x, -600, 300], [0, 1, 0]);
    const ahead = (list: Recorder): number => list.puffs.filter((p) => p.x > at.x + 60).length;
    expect(ahead(a)).toBe(0);
    expect(ahead(b)).toBeGreaterThan(2);
    expect(a.patches.some((p) => p.tint === 0xffe6a8)).toBe(false);
    expect(a.puffs.some((p) => p.tint === 0xffb040)).toBe(false);

    const lit = new MachineVisuals();
    lit.update([pose({ lights: true })], undefined, 0, false, flat);
    const list = new Recorder();
    lit.draw(list, [0, -600, 300], [0, 1, 0], 1);
    const beam = list.patches.filter((p) => p.tint === 0xffe6a8);
    expect(beam.length).toBe(1);
    // Ahead of the nose, on the snow.
    expect(Math.min(beam[0].corners[0], beam[0].corners[3], beam[0].corners[6], beam[0].corners[9])).toBeGreaterThan(60);
    const glow = list.puffs.filter((p) => p.tint === 0xffb040);
    expect(glow.length).toBe(1);
    expect(glow[0].sheet).toBe(FX_SHEET);
    expect(glow[0].z).toBeGreaterThan(SNOWCAT.height - 10);
    // Brighter in the dark of a storm than on a clear day.
    const clear = new Recorder();
    lit.draw(clear, [0, -600, 300], [0, 1, 0], 0);
    expect(clear.patches.filter((p) => p.tint === 0xffe6a8)[0].alpha).toBeLessThan(beam[0].alpha);
  });

  it('builds a far cat coarser, leaves a very far one out, and starts over when the clock goes back', () => {
    const visuals = new MachineVisuals();
    visuals.update([pose()], undefined, 0, false, flat, [0, 0, 0]);
    const near = visuals.stats.vertices;
    visuals.update([pose()], undefined, FRAME, false, flat, [CAT_RANGE.detail + 50, 0, 0]);
    expect(visuals.stats.vertices).toBeLessThan(near * 0.6);
    visuals.update([pose()], undefined, 2 * FRAME, false, flat, [CAT_RANGE.far + 50, 0, 0]);
    expect(visuals.stats.snowcats).toBe(0);
    expect(visuals.snowcat('cat')).toBeNull();

    drive(visuals, 1, () => ({ speed: 60 }), { x: 0, time: 1 });
    expect(visuals.cats[0].trackLeft).toBeGreaterThan(40);
    visuals.update([pose()], undefined, 0.5, false, flat);
    expect(visuals.cats[0].trackLeft).toBe(0);
    // A pose that is not a number anywhere is left out rather than drawn somewhere.
    visuals.update([pose({ x: NaN })], undefined, 0.6, false, flat);
    expect(visuals.stats.snowcats).toBe(0);
  });

  it('stays cheap while it is driven', () => {
    const visuals = new MachineVisuals();
    const started = performance.now();
    drive(visuals, 4, (time) => ({ speed: 70, heading: Math.sin(time) * 0.3, powder: 0.7 }));
    const each = (performance.now() - started) / 240;
    expect(each).toBeLessThan(4);
    expect(visuals.stats.triangles).toBeLessThan(3400);
  });
});
