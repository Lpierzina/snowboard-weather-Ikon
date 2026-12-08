// The rescue sled as a solid figure, whoever is packaged in it, and what it is made fast to: a rope to a hand,
// or two bars to the hitch on a snowmobile's tail. Numbers only: nothing here needs a browser.
import { describe, expect, it } from 'vitest';
import { MACHINE_SLOTS, MAX_RESCUE_SLEDS, MAX_SNOWCATS, MachineVisuals, RESCUE_SLED_RANGE, RESCUE_SLED_SHAPE } from '../src/game/chase/machine-visuals';
import { RESCUE_SLED, RESCUE_SLED_MAX_VERTICES, RESCUE_SLED_VERTEX, RescueSledMesh, rescueSledLook, rescueSledNose, type RescueSledBuild, type RescueSledPose } from '../src/game/chase/rescue-sled';
import { SLED_MAX_VERTICES, SLED_VERTEX, SNOWMOBILE, SnowmobileMesh, snowmobileHitch, type SnowmobileBuild, type SnowmobilePose } from '../src/game/chase/snowmobile';
import { FX_GROOVE, FX_GROUND, type FxList } from '../src/game/chase/snowmobile-effects';
import { SnowmobileVisuals } from '../src/game/chase/snowmobile-visuals';

const flat = (): number => 0;
const FRAME = 1 / 60;
const LOOK = rescueSledLook({});

const build = (over: Partial<RescueSledBuild> = {}): RescueSledMesh => {
  const mesh = new RescueSledMesh();
  mesh.build({ heading: 0, pitch: 0, roll: 0, sink: 0, patient: null, tow: null, low: false, ground: flat, ...over });
  return mesh;
};
const bounds = (mesh: { data: Float32Array; count: number }, stride: number): { lo: number[]; hi: number[] } => {
  const out = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
  for (let i = 0; i < mesh.count; i++) {
    for (let k = 0; k < 3; k++) {
      out.lo[k] = Math.min(out.lo[k], mesh.data[i * stride + k]);
      out.hi[k] = Math.max(out.hi[k], mesh.data[i * stride + k]);
    }
  }
  return out;
};
/** How many vertices are painted close to a colour. */
const painted = (mesh: RescueSledMesh, colour: readonly number[]): number => {
  let n = 0;
  for (let i = 0; i < mesh.count; i++) {
    const o = i * RESCUE_SLED_VERTEX + 6;
    if (Math.abs(mesh.data[o] - colour[0]) + Math.abs(mesh.data[o + 1] - colour[1]) + Math.abs(mesh.data[o + 2] - colour[2]) < 0.02) n++;
  }
  return n;
};
const sled = (over: Partial<RescueSledPose> = {}): RescueSledPose => ({ id: 'patient', x: 0, y: 0, heading: 0, ...over });

class Recorder implements FxList {
  count = 0;
  readonly patches: { corners: number[]; u0: number; u1: number; v0: number; v1: number }[] = [];
  upright(): void {
    this.count++;
  }
  patch(_sheet: number, corners: ArrayLike<number>, from: number, u0: number, v0: number, u1: number, v1: number): void {
    this.count++;
    this.patches.push({ corners: Array.from({ length: 12 }, (_, k) => corners[from + k]), u0, u1, v0, v1 });
  }
}

describe('rescue sled mesh', () => {
  it('is a small, well-formed mesh lying on the snow at the size of the sled', () => {
    for (const mesh of [build(), build({ patient: LOOK }), build({ patient: LOOK, tow: { dx: 68, dy: 0, dz: 12, kind: 'bars' } }), build({ low: true, patient: LOOK })]) {
      expect(mesh.count % 3).toBe(0);
      expect(mesh.count).toBeGreaterThan(300);
      expect(mesh.count).toBeLessThanOrEqual(RESCUE_SLED_MAX_VERTICES);
      // Nothing of it is glass.
      expect(mesh.opaque).toBe(mesh.count);
      for (let i = 0; i < mesh.count * RESCUE_SLED_VERTEX; i++) expect(Number.isFinite(mesh.data[i])).toBe(true);
    }
    const b = bounds(build({ patient: LOOK }), RESCUE_SLED_VERTEX);
    expect(b.hi[0] - b.lo[0]).toBeGreaterThan(RESCUE_SLED.length - 4);
    expect(b.hi[0] - b.lo[0]).toBeLessThan(RESCUE_SLED.length + 6);
    expect(b.hi[1] - b.lo[1]).toBeGreaterThan(RESCUE_SLED.width - 2);
    expect(b.hi[1] - b.lo[1]).toBeLessThan(RESCUE_SLED.width + 6);
    expect(b.lo[2]).toBeGreaterThan(-2);
    expect(b.lo[2]).toBeLessThanOrEqual(0.5);
    expect(b.hi[2]).toBeLessThan(26);
    expect(build({ low: true, patient: LOOK }).count).toBeLessThan(build({ patient: LOOK }).count * 0.7);
    // In soft snow it sits deeper.
    expect(bounds(build({ sink: 1.3 }), RESCUE_SLED_VERTEX).lo[2]).toBeLessThan(bounds(build(), RESCUE_SLED_VERTEX).lo[2] - 1);
  });

  it('carries whoever is packaged in it: bagged, strapped down, their head at the nose in their own hat', () => {
    const empty = build();
    const hat = [0.9, 0.1, 0.4] as const;
    const bag = [0.1, 0.3, 0.9] as const;
    const loaded = build({ patient: { hat, bag } });
    expect(loaded.count).toBeGreaterThan(empty.count + 300);
    expect(painted(loaded, hat)).toBeGreaterThan(10);
    expect(painted(loaded, bag)).toBeGreaterThan(60);
    expect(painted(empty, hat)).toBe(0);
    expect(painted(empty, bag)).toBe(0);
    // Head toward the nose, above the deck; lower when there is only the rolled bag stowed there.
    expect(loaded.marks.head[0]).toBeGreaterThan(10);
    expect(loaded.marks.head[2]).toBeGreaterThan(empty.marks.head[2] + 3);
    // The colours come from the pose, with the patrol's own bag and hat when it does not say.
    expect(rescueSledLook(null)).toBeNull();
    expect(rescueSledLook(undefined)).toBeNull();
    expect(rescueSledLook({ hat: 0xff0000 })?.hat).toEqual([1, 0, 0]);
    expect(rescueSledLook({ hat: 0xff0000 })?.bag).toEqual(LOOK?.bag);
    expect(rescueSledLook({ bag: 0x0000ff })?.bag).toEqual([0, 0, 1]);
  });

  it('reaches whatever is pulling it: bars to a hitch, a rope to a hand, and the bars folded back when nothing is', () => {
    const free = build();
    expect(Array.from(free.marks.towEnd).map((v) => Math.round(v * 10) / 10)).toEqual([RESCUE_SLED.nose.x, 0, RESCUE_SLED.nose.z]);
    expect(bounds(free, RESCUE_SLED_VERTEX).hi[0]).toBeLessThan(RESCUE_SLED.nose.x + 2);

    const bars = build({ tow: { dx: RESCUE_SLED.nose.x + RESCUE_SLED.bars, dy: 5, dz: 12.4, kind: 'bars' } });
    expect(bars.marks.towEnd[0]).toBeCloseTo(RESCUE_SLED.nose.x + RESCUE_SLED.bars, 4);
    expect(bars.marks.towEnd[1]).toBeCloseTo(5, 4);
    expect(bars.marks.towEnd[2]).toBeCloseTo(12.4, 4);
    expect(bounds(bars, RESCUE_SLED_VERTEX).hi[0]).toBeGreaterThan(RESCUE_SLED.nose.x + RESCUE_SLED.bars - 1);

    const rope = build({ tow: { dx: 62, dy: -8, dz: 17, kind: 'rope' } });
    expect(rope.marks.towEnd[0]).toBeCloseTo(62, 4);
    expect(rope.marks.towEnd[1]).toBeCloseTo(-8, 4);
    expect(rope.marks.towEnd[2]).toBeCloseTo(17, 4);
    // A rope is less to draw than two bars.
    expect(rope.count).toBeLessThan(bars.count);

    // On any heading the tow still ends at the same place on the mountain.
    const turned = build({ heading: 2.2, tow: { dx: Math.cos(2.2) * 66, dy: Math.sin(2.2) * 66, dz: 14, kind: 'bars' } });
    expect(turned.marks.towEnd[0]).toBeCloseTo(Math.cos(2.2) * 66, 3);
    expect(turned.marks.towEnd[1]).toBeCloseTo(Math.sin(2.2) * 66, 3);
    // Never drawn back through the sled, wherever it is told the tow point is.
    const behind = build({ tow: { dx: -30, dy: 0, dz: 10, kind: 'rope' } });
    expect(behind.marks.towEnd[0]).toBeGreaterThan(RESCUE_SLED.nose.x);
    // The nose helper is where the mesh has its ring.
    const p = sled({ x: 100, y: 40, heading: 0.8 });
    const mesh = build({ heading: 0.8 });
    const nose = rescueSledNose(p, 0);
    expect(Math.hypot(nose.x - 100 - mesh.marks.nose[0], nose.y - 40 - mesh.marks.nose[1], nose.z - mesh.marks.nose[2])).toBeLessThan(0.6);
  });
});

describe('rescue sled actors', () => {
  it('holds two sleds beside the snowcat, each in its own place', () => {
    expect(MAX_RESCUE_SLEDS).toBe(2);
    for (let i = 0; i < MAX_RESCUE_SLEDS; i++) expect(MACHINE_SLOTS[MAX_SNOWCATS + i].capacity).toBe(RESCUE_SLED_MAX_VERTICES);
    const visuals = new MachineVisuals();
    visuals.update(undefined, [sled({ id: 'patient', patient: {} }), sled({ id: 'tour', x: 300 }), sled({ id: 'third', x: 600 })], 0, false, flat);
    expect(visuals.stats.rescueSleds).toBe(2);
    expect(visuals.shown.map((d) => d.slot)).toEqual([MAX_SNOWCATS, MAX_SNOWCATS + 1]);
    expect(visuals.rescueSled('patient')).toBe(visuals.sleds[0]);
    expect(visuals.rescueSled('tour')).toBe(visuals.sleds[1]);
    expect(visuals.rescueSled('third')).toBeNull();
    // The one still in the picture keeps its place when the other leaves.
    visuals.update(undefined, [sled({ id: 'tour', x: 300 })], FRAME, false, flat);
    expect(visuals.shown.map((d) => d.slot)).toEqual([MAX_SNOWCATS + 1]);
  });

  it('builds a sled lying still only once, and again when its patient or its tow changes', () => {
    const visuals = new MachineVisuals();
    let rebuilt = 0;
    for (let i = 0; i < 60; i++) {
      visuals.update(undefined, [sled()], i * FRAME, false, flat);
      rebuilt += visuals.stats.rebuilt;
    }
    expect(rebuilt).toBe(1);
    const empty = visuals.stats.vertices;
    visuals.update(undefined, [sled({ patient: {} })], 1, false, flat);
    expect(visuals.stats.rebuilt).toBe(1);
    expect(visuals.stats.vertices).toBeGreaterThan(empty);
    visuals.update(undefined, [sled({ patient: {} })], 1 + FRAME, false, flat);
    expect(visuals.stats.rebuilt).toBe(0);
    visuals.update(undefined, [sled({ patient: {}, tow: { x: 66, y: 0, z: 17, kind: 'rope' } })], 1 + 2 * FRAME, false, flat);
    expect(visuals.stats.rebuilt).toBe(1);
    // The tow is given as a place on the mountain: the mesh is built toward it from wherever the sled is.
    const actor = visuals.sleds[0];
    expect(actor.mesh.marks.towEnd[0]).toBeCloseTo(66, 3);
    visuals.update(undefined, [sled({ x: 10, patient: {}, tow: { x: 76, y: 0, z: 17, kind: 'rope' } })], 1 + 3 * FRAME, false, flat);
    expect(actor.mesh.marks.towEnd[0]).toBeCloseTo(66, 3);
    expect(actor.x).toBe(10);
  });

  it('lies as the snow lies, and leaves a smooth groove and a little snow behind it as it is pulled', () => {
    const slope = (x: number): number => x * 0.2;
    const visuals = new MachineVisuals();
    for (let i = 0; i < 90; i++) visuals.update(undefined, [sled()], i * FRAME, false, slope);
    expect(visuals.sleds[0].pitch).toBeCloseTo(Math.atan(0.2), 2);

    const pulled = new MachineVisuals();
    let x = 0;
    for (let i = 0; i < 180; i++) {
      x += 70 * FRAME;
      pulled.update(undefined, [sled({ x, powder: 0.8 })], i * FRAME, false, flat);
    }
    // Nobody told it its speed: it is what it has been seen to cover.
    expect(pulled.sleds[0].speed).toBeGreaterThan(55);
    expect(pulled.sleds[0].speed).toBeLessThan(80);
    const list = new Recorder();
    pulled.draw(list, [x, -500, 300], [0, 1, 0]);
    expect(list.patches.length).toBeGreaterThan(6);
    expect(RESCUE_SLED_SHAPE.trail.kind).toBe(FX_GROUND.groove);
    for (const p of list.patches) {
      // Narrower than the sled, behind it, and cut from one smooth row of the pressed-snow picture: no belt bars.
      const ys = [p.corners[1], p.corners[4], p.corners[7], p.corners[10]].map(Math.abs);
      expect(Math.max(...ys)).toBeLessThanOrEqual(RESCUE_SLED.width / 2);
      expect(Math.max(p.corners[0], p.corners[3], p.corners[6], p.corners[9])).toBeLessThan(x);
      expect(p.v0).toBeCloseTo(FX_GROOVE[1], 6);
      expect(p.v1).toBeCloseTo(FX_GROOVE[3], 6);
    }
    // Standing, nothing.
    const still = new MachineVisuals();
    for (let i = 0; i < 60; i++) still.update(undefined, [sled()], i * FRAME, false, flat);
    const none = new Recorder();
    still.draw(none, [0, -500, 300], [0, 1, 0]);
    expect(none.count).toBe(0);
  });

  it('builds a far sled coarser and leaves a very far one out', () => {
    const visuals = new MachineVisuals();
    visuals.update(undefined, [sled({ patient: {} })], 0, false, flat, [0, 0, 0]);
    const near = visuals.stats.vertices;
    visuals.update(undefined, [sled({ patient: {} })], FRAME, false, flat, [RESCUE_SLED_RANGE.detail + 20, 0, 0]);
    expect(visuals.stats.vertices).toBeLessThan(near * 0.7);
    visuals.update(undefined, [sled({ patient: {} })], 2 * FRAME, false, flat, [RESCUE_SLED_RANGE.far + 20, 0, 0]);
    expect(visuals.stats.rescueSleds).toBe(0);
  });
});

describe('snowmobile tow hitch', () => {
  const machine = (over: Partial<SnowmobileBuild> = {}): SnowmobileMesh => {
    const mesh = new SnowmobileMesh();
    mesh.build({
      heading: 0, pitch: 0, roll: 0, compression: 0, steer: 0, air: 0, track: 0, sink: 0, rider: 'tomas', lean: 0, crouch: 0, flap: 0, brake: 0,
      lights: true, cargo: true, low: false, ground: flat, ...over,
    });
    return mesh;
  };
  const rider = (over: Partial<SnowmobilePose> = {}): SnowmobilePose => ({ id: 'tomas', x: 0, y: 0, heading: 0, speed: 0, rider: 'tomas', ...over });

  it('has a hitch on its tail, low and behind everything else, with its pin dropped while it tows', () => {
    const free = machine();
    const towing = machine({ tow: true });
    expect(towing.count).toBeGreaterThan(free.count);
    expect(towing.count).toBeLessThanOrEqual(SLED_MAX_VERTICES);
    expect(free.marks.hitch[0]).toBeCloseTo(SNOWMOBILE.hitch.x, 1);
    expect(Math.abs(free.marks.hitch[1])).toBeLessThan(0.01);
    expect(free.marks.hitch[2]).toBeGreaterThan(6);
    expect(free.marks.hitch[2]).toBeLessThan(20);
    // The very back of the machine: nothing of it is behind where the bars are made fast, bar the pin itself.
    expect(bounds(free, SLED_VERTEX).lo[0]).toBeGreaterThan(SNOWMOBILE.hitch.x - 4);
    expect(Array.from(towing.marks.hitch)).toEqual(Array.from(free.marks.hitch));
  });

  it('says from a pose alone where the hitch is, on any heading and climbing', () => {
    for (const p of [rider(), rider({ x: 50, y: -20, heading: 2.4 }), rider({ heading: -0.7, pitch: 0.25 })]) {
      const cos = Math.cos(p.heading);
      const sin = Math.sin(p.heading);
      const mesh = machine({ heading: p.heading, pitch: p.pitch ?? 0, ground: (dx, dy) => Math.tan(p.pitch ?? 0) * (dx * cos + dy * sin) });
      const hitch = snowmobileHitch(p, 0);
      expect(Math.hypot(hitch.x - p.x - mesh.marks.hitch[0], hitch.y - p.y - mesh.marks.hitch[1], hitch.z - mesh.marks.hitch[2])).toBeLessThan(1.6);
    }
    // In the air the hitch goes up with the machine.
    expect(snowmobileHitch(rider({ airHeight: 12 }), 100).z).toBeCloseTo(100 + SNOWMOBILE.hitch.z + 12, 6);
  });

  it('builds the machine again when a sled is hitched on or taken off, and not while nothing changes', () => {
    const visuals = new SnowmobileVisuals();
    visuals.update([rider()], 0, false, flat);
    const free = visuals.stats.vertices;
    visuals.update([rider()], FRAME, false, flat);
    expect(visuals.stats.rebuilt).toBe(0);
    visuals.update([rider({ tow: true })], 2 * FRAME, false, flat);
    expect(visuals.stats.rebuilt).toBe(1);
    expect(visuals.stats.vertices).toBeGreaterThan(free);
    visuals.update([rider({ tow: true })], 3 * FRAME, false, flat);
    expect(visuals.stats.rebuilt).toBe(0);
    visuals.update([rider()], 4 * FRAME, false, flat);
    expect(visuals.stats.rebuilt).toBe(1);
    expect(visuals.stats.vertices).toBe(free);
  });
});
