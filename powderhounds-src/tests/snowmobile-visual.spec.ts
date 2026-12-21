// The follow camera's snowmobile as numbers: the mesh it is built into, the snow it throws and the track it
// leaves, and the actors that carry a pose from one frame to the next. Nothing here needs a browser.
import { describe, expect, it } from 'vitest';
import { ChaseRig, SLED_BOUND } from '../src/game/chase/rig';
import { SHEET, SpriteList } from '../src/game/chase/renderer';
import { SLED, SLED_MAX_VERTICES, SLED_VERTEX, SNOWMOBILE, SnowmobileMesh, snowmobileRack, type SnowmobileBuild, type SnowmobilePose } from '../src/game/chase/snowmobile';
import { FX, FX_BUDGET, FX_SHEET, FxTrace, SnowmobileEffects, fxPixels, type FxList, type FxSource } from '../src/game/chase/snowmobile-effects';
import { leadSnowmobileLoad, MAX_SLEDS, SLED_RANGE, SnowmobileVisuals } from '../src/game/chase/snowmobile-visuals';
import { newSnowmobile } from '../src/sim/snowmobile';
import { DEFAULT_GOGGLES, DEFAULT_LEAD_APPEARANCE, DEFAULT_LENS, lensShades, setGoggles, setLeadAppearance, setLens } from '../src/game/characters/appearance';

const flat = (): number => 0;
const FRAME = 1 / 60;

const build = (over: Partial<SnowmobileBuild> = {}): SnowmobileMesh => {
  const mesh = new SnowmobileMesh();
  mesh.build({
    heading: 0, pitch: 0, roll: 0, compression: 0, steer: 0, air: 0, track: 0, sink: 0, rider: 'lead', lean: 0, crouch: 0, flap: 0, brake: 0,
    lights: true, cargo: false, low: false, ground: flat, ...over,
  });
  return mesh;
};
const at = (mark: ArrayLike<number>): { x: number; y: number; z: number } => ({ x: mark[0], y: mark[1], z: mark[2] });
const apart = (a: ArrayLike<number>, b: ArrayLike<number>): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A sprite list that only remembers what it was asked to draw. */
class Recorder implements FxList {
  count = 0;
  readonly puffs: { x: number; y: number; z: number; size: number; alpha: number; sheet: number }[] = [];
  readonly patches: { corners: number[]; alpha: number; u0: number; v0: number; sheet: number }[] = [];
  upright(sheet: number, x: number, y: number, height: number, w: number, _h: number, _ox: number, _oy: number, _u0: number, _v0: number, _u1: number, _v1: number, _rotation: number, _tint: number, alpha: number): void {
    this.count++;
    this.puffs.push({ x, y, z: height, size: w, alpha, sheet });
  }
  patch(sheet: number, corners: ArrayLike<number>, from: number, u0: number, v0: number, _u1: number, _v1: number, _tint: number, alpha: number): void {
    this.count++;
    this.patches.push({ corners: Array.from({ length: 12 }, (_, k) => corners[from + k]), alpha, u0, v0, sheet });
  }
}
const FAR_EYE = [0, -400, 200];
const AHEAD = [0, 1, 0];

const source = (over: Partial<FxSource> = {}): FxSource => ({
  x: 0, y: 0, ground: 0, heading: 0, speed: 150, steer: 0, throttle: 0.7, powder: 0.6, air: 0, upright: true, trail: true, reduced: false, ...over,
});

/** Rides `effects` east for `seconds`, and reports the most it ever held and drew. */
const ride = (effects: SnowmobileEffects, trace: FxTrace, seconds: number, over: Partial<FxSource> = {}, from = { x: 0, time: 0 }): { particles: number; trail: number; quads: number; x: number; time: number } => {
  const most = { particles: 0, trail: 0, quads: 0, x: from.x, time: from.time };
  const s = source(over);
  for (let t = 0; t < seconds; t += FRAME) {
    most.x += s.speed * FRAME;
    most.time += FRAME;
    s.x = most.x;
    effects.feed(trace, s, FRAME, most.time, flat);
    effects.step(FRAME);
    const list = new Recorder();
    effects.draw(list, [trace], most.time, [s.x, -400, 200], AHEAD);
    most.particles = Math.max(most.particles, effects.stats.particles);
    most.trail = Math.max(most.trail, effects.stats.trail);
    most.quads = Math.max(most.quads, list.count);
  }
  return most;
};

describe('snowmobile mesh', () => {
  it('is a light, well-formed mesh with the glass at the end, and lighter still at low detail', () => {
    const high = build();
    const low = build({ low: true });
    const empty = build({ rider: null });
    expect(high.count % 3).toBe(0);
    expect(high.count).toBeLessThanOrEqual(SLED_MAX_VERTICES);
    expect(high.count / 3).toBeGreaterThan(900);
    expect(high.count / 3).toBeLessThan(1800);
    expect(low.count / 3).toBeLessThan(900);
    expect(low.count).toBeLessThan(high.count * 0.6);
    expect(empty.count).toBeLessThan(high.count);
    // With every option on, it still fits the buffer the renderer gives each machine.
    expect(build({ cargo: true, rider: 'tomas', brake: 1, steer: 1, compression: 1 }).count).toBeLessThan(SLED_MAX_VERTICES);

    for (const mesh of [high, low, empty]) {
      expect(mesh.opaque).toBeGreaterThan(0);
      expect(mesh.opaque % 3).toBe(0);
      expect(mesh.count - mesh.opaque).toBeGreaterThan(0);
      expect(mesh.count - mesh.opaque).toBeLessThanOrEqual(36);
      for (let i = 0; i < mesh.count; i++) {
        const o = i * SLED_VERTEX;
        const d = mesh.data;
        expect(Number.isFinite(d[o] + d[o + 1] + d[o + 2])).toBe(true);
        expect(Math.hypot(d[o + 3], d[o + 4], d[o + 5])).toBeCloseTo(1, 3);
        for (let k = 6; k < 9; k++) expect(d[o + k] >= 0 && d[o + k] <= 1).toBe(true);
        // Finish: matt to polished, or a lamp.
        expect((d[o + 9] >= 0 && d[o + 9] <= 1) || d[o + 9] === 2).toBe(true);
      }
    }
  });

  it('is the same mesh from the same numbers', () => {
    const a = build({ steer: 0.4, roll: 0.2, track: 31 });
    const b = build({ steer: 0.4, roll: 0.2, track: 31 });
    expect(a.count).toBe(b.count);
    expect(Array.from(a.data.subarray(0, a.count * SLED_VERTEX))).toEqual(Array.from(b.data.subarray(0, b.count * SLED_VERTEX)));
  });

  it('stands on the snow at the size of the machine, with its driver seated on it', () => {
    const mesh = build();
    expect(mesh.extent.low).toBeGreaterThan(-3);
    expect(mesh.extent.low).toBeLessThan(0.6);
    expect(mesh.extent.reach).toBeGreaterThan(40);
    // The sphere the camera frames a ridden machine by holds all of it, steered and leaning as well.
    for (const posed of [mesh, build({ steer: 1, roll: 0.5, lean: 0.4, cargo: true }), build({ steer: -1, pitch: 0.5, crouch: 1 })]) {
      let reach = 0;
      for (let i = 0; i < posed.count; i++) {
        const o = i * SLED_VERTEX;
        reach = Math.max(reach, Math.hypot(posed.data[o], posed.data[o + 1], posed.data[o + 2] - SLED_BOUND.height));
      }
      expect(reach).toBeLessThanOrEqual(SLED_BOUND.radius);
    }
    expect(at(mesh.marks.skiLeft).z).toBeCloseTo(0, 0);
    expect(at(mesh.marks.skiRight).z).toBeCloseTo(0, 0);
    const helmet = at(mesh.marks.helmet);
    expect(helmet.z).toBeGreaterThan(44);
    expect(helmet.z).toBeLessThan(60);
    expect(mesh.extent.high).toBeLessThan(62);
    expect(helmet.z).toBeGreaterThan(at(mesh.marks.seat).z + 18);
    // Both hands are on the bars.
    expect(apart(mesh.marks.handLeft, mesh.marks.gripLeft)).toBeLessThan(2.5);
    expect(apart(mesh.marks.handRight, mesh.marks.gripRight)).toBeLessThan(2.5);
    // The riders differ in their colours, not in their build: Tomas and the male Lead, figure for figure.
    setLeadAppearance('male');
    const lead = build();
    setLeadAppearance(DEFAULT_LEAD_APPEARANCE);
    const tomas = build({ rider: 'tomas' });
    expect(tomas.count).toBe(lead.count);
    let recoloured = 0;
    for (let i = 0; i < lead.count; i++) {
      const o = i * SLED_VERTEX;
      if (tomas.data[o + 6] !== lead.data[o + 6] || tomas.data[o + 7] !== lead.data[o + 7] || tomas.data[o + 8] !== lead.data[o + 8]) recoloured++;
    }
    expect(recoloured).toBeGreaterThan(150);
    expect(recoloured).toBeLessThan(lead.count * 0.5);
  });

  it('puts the driver\'s goggles up on the helmet with goggles off, the face under them, and nothing else moved', () => {
    // The lens's own colour, as the Lead's or Tomas's mirror is tinted: its vertices, and the highest of them.
    const lensOf = (m: SnowmobileMesh, coat: string): { count: number; top: number } => {
      const n = Number.parseInt(lensShades(coat).face.slice(1), 16);
      const want = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
      let count = 0;
      let top = -Infinity;
      for (let i = 0; i < m.count; i++) {
        const o = i * SLED_VERTEX;
        if (want.every((c, k) => Math.abs(m.data[o + 6 + k] - c) < 1e-6)) {
          count++;
          top = Math.max(top, m.data[o + 2]);
        }
      }
      return { count, top };
    };
    for (const [rider, coat] of [['lead', '#eca148'], ['tomas', '#eac06d']] as const) {
      setGoggles('on');
      const down = build({ rider });
      // Driving, auto has them down too.
      setGoggles('auto');
      expect(Array.from(build({ rider }).data.subarray(0, down.count * SLED_VERTEX))).toEqual(Array.from(down.data.subarray(0, down.count * SLED_VERTEX)));
      setGoggles('off');
      const up = build({ rider });
      setGoggles(DEFAULT_GOGGLES);
      // One box more, the face; the frame and the lens moved up the helmet.
      expect(up.count - down.count).toBe(36);
      for (const mark of ['helmet', 'seat', 'handLeft', 'handRight'] as const) expect(Array.from(up.marks[mark])).toEqual(Array.from(down.marks[mark]));
      const low = lensOf(down, coat);
      const high = lensOf(up, coat);
      expect(low.count).toBe(36);
      expect(high.count).toBe(36);
      expect(high.top).toBeGreaterThan(low.top + 1);
    }
  });

  it('tints the driver\'s lens as Settings have it and touches nothing else', () => {
    const mirror = build({ rider: 'tomas' });
    setLens('dark');
    const dark = build({ rider: 'tomas' });
    setLens(DEFAULT_LENS);
    expect(dark.count).toBe(mirror.count);
    let recoloured = 0;
    for (let i = 0; i < mirror.count; i++) {
      const o = i * SLED_VERTEX;
      for (let k = 0; k < 6; k++) expect(dark.data[o + k]).toBe(mirror.data[o + k]);
      if (dark.data[o + 6] !== mirror.data[o + 6] || dark.data[o + 7] !== mirror.data[o + 7] || dark.data[o + 8] !== mirror.data[o + 8]) recoloured++;
    }
    // The lens box, and only it.
    expect(recoloured).toBe(36);
  });

  it('seats either Lead the same: the female Lead is the male Lead with her long hair added, and nothing else moved', () => {
    setLeadAppearance('male');
    const male = build({ steer: 0.4, lean: 0.3 });
    setLeadAppearance('female');
    const female = build({ steer: 0.4, lean: 0.3 });
    setLeadAppearance(DEFAULT_LEAD_APPEARANCE);
    // Two boxes of hair, 36 vertices each, and every other vertex where it was.
    expect(female.count - male.count).toBe(72);
    const her = Array.from(female.data.subarray(0, female.count * SLED_VERTEX));
    const his = Array.from(male.data.subarray(0, male.count * SLED_VERTEX));
    let first = 0;
    while (first < male.count && her.slice(first * SLED_VERTEX, (first + 1) * SLED_VERTEX).every((n, k) => n === his[first * SLED_VERTEX + k])) first++;
    expect(first).toBeLessThan(male.count);
    expect(her.slice(0, first * SLED_VERTEX)).toEqual(his.slice(0, first * SLED_VERTEX));
    expect(her.slice((first + 72) * SLED_VERTEX)).toEqual(his.slice(first * SLED_VERTEX));
    // The hair is behind the driver's head, below the top of the helmet.
    for (const mark of ['helmet', 'seat', 'handLeft', 'handRight'] as const) expect(Array.from(female.marks[mark])).toEqual(Array.from(male.marks[mark]));
    for (let i = first; i < first + 72; i++) expect(female.data[i * SLED_VERTEX + 2]).toBeLessThan(female.marks.helmet[2]);
  });

  it('points where it is headed: east is forward at 0, and its left is to the north', () => {
    const east = build();
    expect(at(east.marks.nose).x).toBeGreaterThan(30);
    expect(at(east.marks.nose).y).toBeCloseTo(0, 6);
    expect(at(east.marks.tail).x).toBeLessThan(-40);
    expect(at(east.marks.skiLeft).y).toBeLessThan(-10);
    expect(at(east.marks.skiRight).y).toBeGreaterThan(10);
    const south = build({ heading: Math.PI / 2 });
    expect(at(south.marks.nose).y).toBeGreaterThan(30);
    expect(at(south.marks.nose).x).toBeCloseTo(0, 6);
    expect(at(south.marks.skiLeft).x).toBeGreaterThan(10);
    expect(at(south.marks.nose).z).toBeCloseTo(at(east.marks.nose).z, 6);
  });

  it('turns its skis and its bars with the steering', () => {
    const straight = build();
    const right = build({ steer: 1 });
    const left = build({ steer: -1 });
    // Heading east, right is south: the ski tips swing that way, by the same lock on both sides.
    for (const tip of ['tipLeft', 'tipRight'] as const) {
      expect(at(right.marks[tip]).y - at(straight.marks[tip]).y).toBeGreaterThan(6);
      expect(at(left.marks[tip]).y - at(straight.marks[tip]).y).toBeLessThan(-6);
    }
    const swing = Math.atan2(at(right.marks.tipLeft).y - at(right.marks.skiLeft).y, at(right.marks.tipLeft).x - at(right.marks.skiLeft).x);
    expect(swing).toBeCloseTo(SLED.lock.ski, 1);
    // The bars turn about their post: the left grip goes forward and the right one back, and the hands go with them.
    expect(at(right.marks.gripLeft).x).toBeGreaterThan(at(straight.marks.gripLeft).x + 2);
    expect(at(right.marks.gripRight).x).toBeLessThan(at(straight.marks.gripRight).x - 2);
    expect(apart(right.marks.handLeft, right.marks.gripLeft)).toBeLessThan(2.5);
    expect(apart(right.marks.handRight, right.marks.gripRight)).toBeLessThan(2.5);
    expect(apart(left.marks.handLeft, left.marks.gripLeft)).toBeLessThan(2.5);
  });

  it('runs its belt with the distance covered, and comes round to the same picture a lug later', () => {
    const lugs = (track: number, low = false): number[] => [...build({ track, low }).lugs];
    const start = lugs(10);
    expect(start.length).toBe(SLED.lugs.high * 2);
    expect(lugs(10, true).length).toBe(SLED.lugs.low * 2);
    const moved = lugs(10.5);
    // On the bottom run the belt lies still on the snow, so against the machine it goes back as the machine goes on.
    const floor = Math.min(...start.filter((_, i) => i % 2 === 1));
    let onSnow = 0;
    for (let i = 0; i < start.length; i += 2) {
      if (start[i + 1] > floor + 0.2 || start[i] > SLED.track.front - 6 || start[i] < SLED.track.rear + 6) continue;
      onSnow++;
      expect(moved[i] - start[i]).toBeCloseTo(-0.5, 3);
    }
    expect(onSnow).toBeGreaterThanOrEqual(4);
    // One lug's spacing on, every lug is where its neighbour was.
    const pitch = SLED.round / SLED.lugs.high;
    const next = lugs(10 + pitch);
    const sorted = (list: number[]): string[] => Array.from({ length: list.length / 2 }, (_, i) => `${list[i * 2].toFixed(2)},${list[i * 2 + 1].toFixed(2)}`).sort();
    expect(sorted(next)).toEqual(sorted(start));
    expect(sorted(lugs(10 + pitch / 2))).not.toEqual(sorted(start));
    // Backing up runs it the other way.
    expect(sorted(lugs(-10))).not.toEqual(sorted(start));
  });

  it('rides lower on its springs when they are loaded and higher when they hang, with the skis still on the snow', () => {
    const rest = build();
    const bottomed = build({ compression: 1 });
    const hanging = build({ compression: -1 });
    expect(at(rest.marks.seat).z - at(bottomed.marks.seat).z).toBeGreaterThan(2.5);
    expect(at(hanging.marks.seat).z - at(rest.marks.seat).z).toBeGreaterThan(2);
    for (const mesh of [bottomed, hanging]) {
      expect(at(mesh.marks.skiLeft).z).toBeCloseTo(0, 0);
      expect(at(mesh.marks.skiRight).z).toBeCloseTo(0, 0);
    }
  });

  it('pitches and leans as it is told to', () => {
    const level = build();
    const climbing = build({ pitch: 0.3 });
    expect(at(climbing.marks.nose).z).toBeGreaterThan(at(level.marks.nose).z + 8);
    expect(at(climbing.marks.tail).z).toBeLessThan(at(climbing.marks.nose).z);
    // Leaning right, the right bar end is the lower one.
    const leaning = build({ roll: 0.3 });
    expect(at(leaning.marks.gripRight).z).toBeLessThan(at(leaning.marks.gripLeft).z - 4);
    expect(at(build({ roll: -0.3 }).marks.gripLeft).z).toBeLessThan(at(build({ roll: -0.3 }).marks.gripRight).z - 4);
    // The driver leans against it, and comes forward over the bars at speed.
    const helmet = at(level.marks.helmet);
    expect(at(build({ lean: 0.4 }).marks.helmet).y).toBeGreaterThan(helmet.y + 2);
    expect(at(build({ crouch: 1 }).marks.helmet).x).toBeGreaterThan(helmet.x + 2);
  });

  it('keeps each ski on the snow under it over uneven ground, as far as its leg reaches', () => {
    // A rise under the left ski only (north of the middle, ahead of it).
    const bump = (height: number) => (dx: number, dy: number): number => (dx > 10 && dy < -8 ? height : 0);
    const small = build({ ground: bump(3) });
    expect(at(small.marks.skiLeft).z).toBeCloseTo(3, 0);
    expect(at(small.marks.skiRight).z).toBeCloseTo(0, 0);
    // A step taller than the leg's travel: the ski goes as far as it can and no further.
    const tall = build({ ground: bump(30) });
    expect(at(tall.marks.skiLeft).z).toBeLessThanOrEqual(SLED.ski.up + 0.6);
    // And a hollow: it reaches down, but not to the bottom of a pit.
    const pit = build({ ground: bump(-30) });
    expect(at(pit.marks.skiLeft).z).toBeGreaterThanOrEqual(-SLED.ski.down - 0.6);
    expect(at(pit.marks.skiLeft).z).toBeLessThan(-3);
  });

  it('rests on the slope it is on rather than in it or over it', () => {
    const slope = (dx: number): number => dx * 0.3;
    const mesh = build({ pitch: Math.atan(0.3), ground: slope });
    for (const mark of [mesh.marks.skiLeft, mesh.marks.skiRight]) expect(mark[2] - slope(mark[0])).toBeCloseTo(0, 0);
    // The rear lamp stands as far off its snow as it does on the level.
    const level = build();
    expect((mesh.marks.tail[2] - slope(mesh.marks.tail[0])) * Math.cos(Math.atan(0.3))).toBeCloseTo(level.marks.tail[2], 0);
  });

  it('lifts whole into the air, skis hanging', () => {
    const ground = build({ compression: -1 });
    const air = build({ compression: -1, air: 20 });
    expect(at(air.marks.seat).z - at(ground.marks.seat).z).toBeCloseTo(20, 4);
    expect(air.extent.low).toBeGreaterThan(8);
    expect(air.lift - ground.lift).toBeCloseTo(20, 6);
  });

  it('lies on its side on the snow when it is tipped over, either way', () => {
    for (const roll of [1.45, -1.45]) {
      const mesh = build({ roll });
      expect(mesh.extent.low).toBeGreaterThan(-3.5);
      expect(mesh.extent.low).toBeLessThan(3.5);
      expect(mesh.extent.high).toBeLessThan(50);
      for (let i = 0; i < mesh.count * SLED_VERTEX; i++) expect(Number.isFinite(mesh.data[i])).toBe(true);
    }
  });

  it('says where a passenger on the rack is', () => {
    const mesh = build({ rider: null });
    const rack = snowmobileRack({ x: 100, y: 50, heading: 0 }, 300);
    expect(rack.x - 100).toBeCloseTo(at(mesh.marks.rack).x, 1);
    expect(rack.y - 50).toBeCloseTo(at(mesh.marks.rack).y, 1);
    expect(Math.abs(rack.z - 300 - at(mesh.marks.rack).z)).toBeLessThan(2);
    expect(snowmobileRack({ x: 0, y: 0, heading: 0, airHeight: 12 }, 0).z - snowmobileRack({ x: 0, y: 0, heading: 0 }, 0).z).toBeCloseTo(12, 6);
    // Nose up, the rack behind the middle goes down.
    expect(snowmobileRack({ x: 0, y: 0, heading: 0, pitch: 0.3 }, 0).z).toBeLessThan(snowmobileRack({ x: 0, y: 0, heading: 0 }, 0).z);
    const south = snowmobileRack({ x: 0, y: 0, heading: Math.PI / 2 }, 0);
    expect(south.y).toBeCloseTo(SNOWMOBILE.rack.x, 6);
    expect(south.x).toBeCloseTo(0, 6);
  });
});

describe('snowmobile snow effects', () => {
  it('draws from a small sheet of premultiplied pictures', () => {
    const pixels = fxPixels();
    expect(pixels.length).toBe(FX.size * FX.size * 4);
    for (let i = 0; i < pixels.length; i += 4) {
      const a = pixels[i + 3];
      expect(pixels[i] <= a && pixels[i + 1] <= a && pixels[i + 2] <= a).toBe(true);
    }
    const alpha = (u: number, v: number): number => pixels[(Math.floor(v * FX.size) * FX.size + Math.floor(u * FX.size)) * 4 + 3];
    for (const cell of [FX.puff, FX.clod, FX.pool, FX.track]) {
      for (const edge of cell) expect(edge > 0 && edge < 1).toBe(true);
      expect(cell[2]).toBeGreaterThan(cell[0]);
      expect(cell[3]).toBeGreaterThan(cell[1]);
    }
    // Soft shapes: solid in the middle, gone at the corners, so no quad shows its edges.
    for (const cell of [FX.puff, FX.pool]) {
      expect(alpha((cell[0] + cell[2]) / 2, (cell[1] + cell[3]) / 2)).toBeGreaterThan(150);
      expect(alpha(cell[0], cell[1])).toBeLessThan(4);
      expect(alpha(cell[2], cell[3])).toBeLessThan(4);
    }
    // The track: a belt down the middle and a ski's groove at each edge, open snow between.
    const [u0, v0, u1, v1] = FX.track;
    const across = (f: number): number => alpha(u0 + (u1 - u0) * f, v0 + (v1 - v0) * 0.5);
    expect(across(0.5)).toBeGreaterThan(100);
    expect(across(0.08)).toBeGreaterThan(100);
    expect(across(0.92)).toBeGreaterThan(100);
    expect(across(0.22)).toBeLessThan(10);
    expect(FX_SHEET).toBe(SHEET.fx);
  });

  it('throws nothing and marks nothing while the machine stands still', () => {
    const effects = new SnowmobileEffects();
    const trace = new FxTrace();
    const seen = ride(effects, trace, 2, { speed: 0, throttle: 0 });
    expect(seen.particles).toBe(0);
    expect(seen.trail).toBe(0);
    expect(seen.quads).toBe(0);
  });

  it('never holds more than its pools allow, however long and hard it is ridden', () => {
    for (const low of [false, true]) {
      const budget = low ? FX_BUDGET.low : FX_BUDGET.high;
      const effects = new SnowmobileEffects();
      effects.low = low;
      const trace = new FxTrace();
      const seen = ride(effects, trace, 12, { speed: 190, throttle: 1, powder: 1, steer: 1 });
      for (let i = 0; i < 6; i++) effects.burst(source({ x: seen.x }), 1, seen.time, flat);
      effects.step(FRAME);
      const list = new Recorder();
      effects.draw(list, [trace], seen.time + FRAME, [seen.x, -400, 200], AHEAD);
      expect(effects.stats.peak).toBeLessThanOrEqual(budget.particles);
      expect(effects.stats.particles).toBeLessThanOrEqual(budget.particles);
      expect(seen.particles).toBeGreaterThan(budget.particles * 0.5);
      expect(seen.trail).toBeLessThanOrEqual(budget.trail);
      expect(seen.trail).toBeGreaterThan(budget.trail * 0.5);
      // Each length of track is two quads, with one more length still being laid.
      expect(Math.max(seen.quads, list.count)).toBeLessThanOrEqual(budget.particles + 2 * budget.trail + 2);
    }
    expect(FX_BUDGET.low.particles).toBeLessThan(FX_BUDGET.high.particles * 0.5);
    expect(FX_BUDGET.low.trail).toBeLessThan(FX_BUDGET.high.trail * 0.5);
  });

  it('throws more in deep snow and on the throttle than on packed snow at a crawl', () => {
    const count = (over: Partial<FxSource>): number => ride(new SnowmobileEffects(), new FxTrace(), 3, over).particles;
    expect(count({ powder: 1, throttle: 1 })).toBeGreaterThan(count({ powder: 0, throttle: 0.2, speed: 40 }) * 2);
    expect(count({ powder: 0, throttle: 0.2, speed: 40 })).toBeGreaterThan(0);
    // Reduced motion keeps the picture and thins the snow in the air.
    expect(count({ powder: 1, throttle: 1, reduced: true })).toBeLessThan(count({ powder: 1, throttle: 1 }) * 0.7);
  });

  it('throws its plume behind it, and a turning ski throws to the outside', () => {
    const effects = new SnowmobileEffects();
    const trace = new FxTrace();
    const s = source({ x: 0, speed: 150, throttle: 1, powder: 0.2 });
    effects.feed(trace, s, 0.1, 1, flat);
    effects.step(0.001);
    let list = new Recorder();
    effects.draw(list, [trace], 1, FAR_EYE, AHEAD);
    expect(list.puffs.length).toBeGreaterThan(0);
    for (const puff of list.puffs) expect(puff.x).toBeLessThan(-40);

    // Hard right, heading east: the spray comes off the loaded ski, the outside one, to the north.
    const turning = new SnowmobileEffects();
    const s2 = source({ steer: 1, throttle: 0, speed: 150, powder: 1 });
    for (let i = 0; i < 20; i++) turning.feed(new FxTrace(), s2, 0.1, 1, flat);
    turning.step(0.001);
    list = new Recorder();
    turning.draw(list, [], 1, FAR_EYE, AHEAD);
    const ahead = list.puffs.filter((puff) => puff.x > 10);
    expect(ahead.length).toBeGreaterThan(0);
    for (const puff of ahead) expect(puff.y).toBeLessThan(-10);
    // And hard left, off the other.
    const other = new SnowmobileEffects();
    for (let i = 0; i < 20; i++) other.feed(new FxTrace(), source({ steer: -1, throttle: 0, speed: 150, powder: 1 }), 0.1, 1, flat);
    other.step(0.001);
    list = new Recorder();
    other.draw(list, [], 1, FAR_EYE, AHEAD);
    for (const puff of list.puffs.filter((p) => p.x > 10)) expect(puff.y).toBeGreaterThan(10);
  });

  it('stops throwing and breaks its track in the air or on its side, and takes both up again on the snow', () => {
    for (const off of [{ air: 12 }, { upright: false }]) {
      const effects = new SnowmobileEffects();
      const trace = new FxTrace();
      let seen = ride(effects, trace, 1.5);
      expect(seen.particles).toBeGreaterThan(0);
      expect(trace.laying).toBe(true);
      seen = ride(effects, trace, 2.5, off, seen);
      expect(effects.stats.particles).toBe(0);
      expect(trace.laying).toBe(false);
      const before = effects.stats.trail;
      seen = ride(effects, trace, 0.5, {}, seen);
      expect(effects.stats.particles).toBeGreaterThan(0);
      expect(trace.laying).toBe(true);
      // No length of track bridges the gap.
      const list = new Recorder();
      effects.draw(list, [trace], seen.time, [seen.x, -400, 200], AHEAD);
      for (const patch of list.patches) expect(Math.hypot(patch.corners[0] - patch.corners[9], patch.corners[1] - patch.corners[10])).toBeLessThan(60);
      expect(effects.stats.trail).toBeGreaterThanOrEqual(Math.min(before, 1));
    }
  });

  it('lays its track on the ground behind it, each length joined to the last', () => {
    const effects = new SnowmobileEffects();
    const trace = new FxTrace();
    const hill = (x: number): number => 40 + x * 0.2;
    const s = source({ speed: 120 });
    let time = 0;
    for (let i = 0; i < 90; i++) {
      s.x += s.speed * FRAME;
      s.ground = hill(s.x);
      time += FRAME;
      effects.feed(trace, s, FRAME, time, hill);
      effects.step(FRAME);
    }
    const list = new Recorder();
    effects.draw(list, [trace], time, [s.x, -400, 200], AHEAD);
    expect(list.patches.length).toBeGreaterThan(8);
    for (const patch of list.patches) {
      expect(patch.sheet).toBe(FX_SHEET);
      expect(patch.alpha).toBeGreaterThan(0);
      expect(patch.alpha).toBeLessThanOrEqual(1);
      for (let k = 0; k < 4; k++) {
        const [x, , z] = patch.corners.slice(k * 3, k * 3 + 3);
        // On the snow, a hair above it, and behind the front of the machine.
        expect(z - hill(x)).toBeGreaterThan(0);
        expect(z - hill(x)).toBeLessThan(1);
        expect(x).toBeLessThan(s.x + 10);
      }
    }
    // The newest length ends where the machine is; the laid ones join end to end.
    const ends = list.patches.map((patch) => patch.corners[0]).sort((a, b) => a - b);
    expect(ends[ends.length - 1]).toBeGreaterThan(s.x - 5);
  });

  it('throws one ring of snow and leaves a hollow where it lands, harder for a harder landing', () => {
    const count = (strength: number, low = false): { puffs: number; marks: number } => {
      const effects = new SnowmobileEffects();
      effects.low = low;
      effects.burst(source({ speed: 0 }), strength, 1, flat);
      effects.step(0.001);
      const list = new Recorder();
      effects.draw(list, [], 1.1, FAR_EYE, AHEAD);
      return { puffs: effects.stats.particles, marks: list.patches.length };
    };
    const hard = count(1);
    const soft = count(0.2);
    expect(hard.puffs).toBeGreaterThan(soft.puffs);
    expect(hard.puffs).toBeLessThanOrEqual(FX_BUDGET.high.burst);
    expect(soft.puffs).toBeGreaterThan(0);
    expect(hard.marks).toBe(2);
    expect(count(1, true).puffs).toBeLessThanOrEqual(FX_BUDGET.low.burst);
  });

  it('fades everything out: puffs within a couple of seconds, the track within its life', () => {
    const effects = new SnowmobileEffects();
    const trace = new FxTrace();
    const seen = ride(effects, trace, 3, { powder: 1, throttle: 1 });
    effects.burst(source({ x: seen.x }), 1, seen.time, flat);
    trace.reset();
    let time = seen.time;
    let last = Infinity;
    for (let i = 0; i < 120; i++) {
      effects.step(FRAME);
      time += FRAME;
      // Thinning all the way: nothing pops in once the machine has gone.
      expect(effects.stats.particles).toBeLessThanOrEqual(last);
      last = effects.stats.particles;
    }
    expect(effects.stats.particles).toBe(0);
    const alphaAt = (when: number): number => {
      const list = new Recorder();
      effects.draw(list, [trace], when, [seen.x, -400, 200], AHEAD);
      return list.patches.reduce((sum, patch) => sum + patch.alpha, 0);
    };
    const fresh = alphaAt(time);
    expect(fresh).toBeGreaterThan(0);
    expect(alphaAt(time + FX_BUDGET.high.life * 0.8)).toBeLessThan(fresh * 0.6);
    expect(alphaAt(time + FX_BUDGET.high.life + 1)).toBe(0);
    effects.clear();
    expect(effects.stats.particles + effects.stats.trail).toBe(0);
  });

  it('thins snow thrown at the lens so it cannot fill the picture', () => {
    const effects = new SnowmobileEffects();
    effects.burst(source({ speed: 0 }), 1, 1, flat);
    effects.step(0.1);
    const far = new Recorder();
    effects.draw(far, [], 1.1, FAR_EYE, AHEAD);
    const near = new Recorder();
    effects.draw(near, [], 1.1, [0, -4, 6], AHEAD);
    expect(far.puffs.length).toBeGreaterThan(0);
    const weight = (list: Recorder): number => list.puffs.reduce((sum, puff) => sum + puff.alpha, 0);
    expect(weight(near)).toBeLessThan(weight(far) * 0.5);
  });

  it('goes through the follow camera\'s own sprite list, which is left as it was found', () => {
    const rig = new ChaseRig(flat);
    rig.step({ dt: FRAME, width: 1200, height: 760, clear: { l: 0, r: 1200, t: 0, b: 760 }, pos: { x: 0, y: 0 }, heading: 0, speed: 0, jump: 0, orbit: 0, distance: undefined, reduced: false, swoop: 1, field: { x: 0, y: 0, zoom: 1 } });
    const list = new SpriteList();
    list.begin(rig);
    const corners = new Float32Array([10, -5, 0.4, 10, 5, 0.4, -10, 5, 0.4, -10, -5, 0.4]);
    list.patch(SHEET.fx, corners, 0, FX.track[0], FX.track[1], FX.track[2], FX.track[3], 0x9db1cf, 0.5);
    expect(list.count).toBe(1);
    // Ground marks sort behind everything standing on the snow, and carry their alpha multiplied through.
    expect(list.quads[21]).toBeGreaterThan(1e5);
    expect(list.quads[19]).toBeCloseTo(0.5, 5);
    expect(list.quads[16]).toBeLessThanOrEqual(0.5);
    expect(list.quads[20]).toBe(SHEET.fx);

    const visuals = new SnowmobileVisuals();
    const pose: SnowmobilePose = { id: 'lead', x: 0, y: 0, heading: 0, speed: 150, throttle: 1, powder: 1, rider: 'lead' };
    for (let i = 0; i < 60; i++) {
      pose.x += 150 * FRAME;
      visuals.update([pose], i * FRAME, false, flat, rig.eye);
    }
    const own = list.count;
    visuals.draw(list, rig.eye, rig.forward);
    expect(list.count).toBeGreaterThan(own);
    expect(visuals.stats.quads).toBeGreaterThanOrEqual(list.count - own);
  });
});

describe('snowmobile actors', () => {
  const eye = [0, -300, 200];
  const run = (visuals: SnowmobileVisuals, pose: SnowmobilePose | SnowmobilePose[], frames: number, from = 0, ground: (x: number, y: number) => number = flat, low = false): number => {
    let time = from;
    for (let i = 0; i < frames; i++) {
      time += FRAME;
      visuals.update(Array.isArray(pose) ? pose : [pose], time, low, ground, eye);
    }
    return time;
  };
  const parked = (id: string, x = 0): SnowmobilePose => ({ id, x, y: 0, heading: 0, speed: 0 });

  it('uses the full suspension range and keeps a dismounted sled settled without spinning its track', () => {
    const motion = newSnowmobile({ x: 0, y: 0 });
    expect(leadSnowmobileLoad(motion, true)).toEqual({ suspension: 0, spin: 0, bog: 0 });
    expect(leadSnowmobileLoad({ ...motion, suspension: 1 }, true).suspension).toBe(1);
    const loaded = { suspension: 0, spin: .85, bog: 1 };
    expect(leadSnowmobileLoad(loaded, true)).toEqual({ suspension: -1, spin: .85, bog: 1 });
    expect(leadSnowmobileLoad(undefined, false)).toEqual({ suspension: 0, spin: 0, bog: 0 });

    const visuals = new SnowmobileVisuals();
    run(visuals, { ...parked('lead'), powder: 1, ...leadSnowmobileLoad(loaded, false) }, 120);
    expect(visuals.find('lead')!.dug).toBeCloseTo(1, 1);
    expect(visuals.find('lead')!.track).toBe(0);
    expect(visuals.effects.stats.particles).toBe(0);
  });

  it('draws a machine from no more than where it is, and builds one standing still only once', () => {
    const visuals = new SnowmobileVisuals();
    visuals.update([parked('a')], 0, false, flat, eye);
    expect(visuals.stats.vehicles).toBe(1);
    expect(visuals.stats.rebuilt).toBe(1);
    expect(visuals.stats.triangles).toBeGreaterThan(600);
    const actor = visuals.find('a')!;
    const version = actor.version;
    run(visuals, parked('a'), 30);
    expect(visuals.stats.rebuilt).toBe(0);
    expect(actor.version).toBe(version);
    expect(visuals.effects.stats.particles).toBe(0);
    const list = new Recorder();
    visuals.draw(list, eye, AHEAD);
    expect(list.count).toBe(0);
    expect(visuals.stats.quads).toBe(0);
    // Empty and parked: nobody on it and its lamp off; ridden, it has a driver.
    const ridden = new SnowmobileVisuals();
    ridden.update([{ ...parked('a'), rider: 'lead' }], 0, false, flat, eye);
    expect(ridden.stats.vertices).toBeGreaterThan(visuals.stats.vertices);
  });

  it('holds at most three machines, each in its own place for as long as it is in the picture', () => {
    const visuals = new SnowmobileVisuals();
    const five = ['a', 'b', 'c', 'd', 'e'].map((id, i) => parked(id, i * 120));
    visuals.update(five, 0, false, flat, eye);
    expect(visuals.stats.vehicles).toBe(MAX_SLEDS);
    expect(visuals.shown.map((actor) => actor.id)).toEqual(['a', 'b', 'c']);
    const slot = visuals.actors.indexOf(visuals.find('b')!);
    // The others go and come back in another order: b keeps its place and is not built again.
    const version = visuals.find('b')!.version;
    visuals.update([five[1]], FRAME, false, flat, eye);
    visuals.update([five[4], five[1], five[3]], 2 * FRAME, false, flat, eye);
    expect(visuals.actors.indexOf(visuals.find('b')!)).toBe(slot);
    expect(visuals.find('b')!.version).toBe(version);
    expect(visuals.shown.map((actor) => actor.id).sort()).toEqual(['b', 'd', 'e']);
    // The same id twice in one frame is one machine.
    visuals.update([five[0], five[0]], 3 * FRAME, false, flat, eye);
    expect(visuals.stats.vehicles).toBe(1);
    // Nonsense is left out rather than drawn.
    visuals.update([{ ...five[0], x: NaN }], 4 * FRAME, false, flat, eye);
    expect(visuals.stats.vehicles).toBe(0);
    visuals.update(undefined, 5 * FRAME, false, flat, eye);
    expect(visuals.stats.vehicles).toBe(0);
  });

  it('builds far machines coarser and leaves very far ones out', () => {
    const visuals = new SnowmobileVisuals();
    visuals.update([parked('near'), parked('mid', SLED_RANGE.detail + 100), parked('far', SLED_RANGE.far + 400)], 0, false, flat, eye);
    expect(visuals.shown.map((actor) => actor.id)).toEqual(['near', 'mid']);
    expect(visuals.find('mid')!.mesh.count).toBeLessThan(visuals.find('near')!.mesh.count * 0.7);
    const low = new SnowmobileVisuals();
    low.update([parked('near')], 0, true, flat, eye);
    expect(low.find('near')!.mesh.count).toBe(visuals.find('mid')!.mesh.count);
  });

  it('changes nothing when asked for the same moment twice', () => {
    const visuals = new SnowmobileVisuals();
    const pose: SnowmobilePose = { id: 'a', x: 0, y: 0, heading: 0, speed: 150, throttle: 1, powder: 1, steering: 0.6, rider: 'lead' };
    const time = run(visuals, pose, 40);
    const actor = visuals.find('a')!;
    const state = (): object => ({ track: actor.track, steer: actor.steer, roll: actor.roll, version: actor.version, particles: visuals.effects.stats.particles });
    const before = state();
    visuals.update([pose], time, false, flat, eye);
    visuals.update([pose], time, false, flat, eye);
    expect(state()).toEqual(before);
    expect(visuals.stats.rebuilt).toBe(0);
  });

  it('eases into what it is told rather than snapping, and settles there', () => {
    const visuals = new SnowmobileVisuals();
    const pose: SnowmobilePose = { id: 'a', x: 0, y: 0, heading: 0, speed: 60, rider: 'lead', steering: 0, roll: 0, pitch: 0, suspension: 0 };
    let time = run(visuals, pose, 5);
    const actor = visuals.find('a')!;
    Object.assign(pose, { steering: 1, roll: 0.4, pitch: 0.3, suspension: 1 });
    time = run(visuals, pose, 1, time);
    for (const [value, target] of [[actor.steer, 1], [actor.roll, 0.4], [actor.pitch, 0.3], [actor.compression, 1]]) {
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThan(target * 0.6);
    }
    run(visuals, pose, 90, time);
    expect(actor.steer).toBeCloseTo(1, 2);
    expect(actor.roll).toBeCloseTo(0.4, 2);
    expect(actor.pitch).toBeCloseTo(0.3, 2);
    expect(actor.compression).toBeCloseTo(1, 2);
    // And the mesh shows it: the right bar end is down and the ski tips are over to the right.
    expect(actor.mesh.marks.gripRight[2]).toBeLessThan(actor.mesh.marks.gripLeft[2]);
    expect(actor.mesh.marks.tipLeft[1] - actor.mesh.marks.skiLeft[1]).toBeGreaterThan(5);
    // A machine that has only just come into the picture is simply where it is.
    const fresh = new SnowmobileVisuals();
    fresh.update([pose], 0, false, flat, eye);
    expect(fresh.find('a')!.steer).toBe(1);
    expect(fresh.find('a')!.roll).toBeCloseTo(0.4, 6);
  });

  it('lies as the snow lies when it is not told how, and leans into its turns', () => {
    const climb = (x: number): number => x * 0.25;
    const visuals = new SnowmobileVisuals();
    run(visuals, { id: 'a', x: 0, y: 0, heading: 0, speed: 0 }, 60, 0, climb);
    expect(visuals.find('a')!.pitch).toBeCloseTo(Math.atan(0.25), 2);
    expect(visuals.find('a')!.roll).toBeCloseTo(0, 3);
    // Heading east across a slope that rises to the north, its left: the right side is the low one.
    const side = (_x: number, y: number): number => -y * 0.2;
    const across = new SnowmobileVisuals();
    run(across, { id: 'a', x: 0, y: 0, heading: 0, speed: 0 }, 60, 0, side);
    expect(across.find('a')!.roll).toBeCloseTo(Math.atan(0.2), 2);
    expect(across.find('a')!.pitch).toBeCloseTo(0, 3);
    const marks = across.find('a')!.mesh.marks;
    for (const ski of [marks.skiLeft, marks.skiRight]) expect(ski[2] - side(ski[0], ski[1])).toBeCloseTo(0, 0);
    // On the level, at speed, hard right: it leans right, and its driver further.
    const turning = new SnowmobileVisuals();
    run(turning, { id: 'a', x: 0, y: 0, heading: 0, speed: 170, steering: 1, rider: 'lead' }, 90);
    expect(turning.find('a')!.roll).toBeGreaterThan(0.08);
    expect(turning.find('a')!.roll).toBeLessThan(0.25);
    expect(turning.find('a')!.lean).toBeGreaterThan(0.1);
  });

  it('hangs on its springs in the air, breaks its track, and throws one burst where it comes down', () => {
    const visuals = new SnowmobileVisuals();
    const pose: SnowmobilePose = { id: 'a', x: 0, y: 0, heading: 0, speed: 0, throttle: 0, rider: 'lead' };
    let time = run(visuals, pose, 10);
    const actor = visuals.find('a')!;
    const seat = actor.mesh.marks.seat[2];
    pose.airHeight = 18;
    time = run(visuals, pose, 40, time);
    expect(actor.compression).toBeLessThan(-0.9);
    expect(actor.mesh.marks.seat[2]).toBeGreaterThan(seat + 18);
    expect(actor.trace.laying).toBe(false);
    expect(visuals.effects.stats.particles).toBe(0);
    // Down again with nothing said about the landing: the drop is taken for one.
    pose.airHeight = 0;
    time = run(visuals, pose, 1, time);
    const thrown = visuals.effects.stats.particles;
    expect(thrown).toBeGreaterThan(3);
    expect(thrown).toBeLessThanOrEqual(FX_BUDGET.high.burst);
    expect(actor.compression).toBeGreaterThan(0.3);
    time = run(visuals, pose, 8, time);
    expect(visuals.effects.stats.particles).toBeLessThanOrEqual(thrown);
    run(visuals, pose, 120, time);
    expect(actor.compression).toBeCloseTo(0, 2);
    expect(visuals.effects.stats.particles).toBe(0);
  });

  it('takes a blow from the rules once for each time it rises, and does not guess at landings it is told about', () => {
    const visuals = new SnowmobileVisuals();
    const pose: SnowmobilePose = { id: 'a', x: 0, y: 0, heading: 0, speed: 0, throttle: 0, impact: 0, airHeight: 12 };
    let time = run(visuals, pose, 20);
    // Told about its landings, it waits to be told.
    pose.airHeight = 0;
    time = run(visuals, pose, 10, time);
    expect(visuals.effects.stats.particles).toBe(0);
    pose.impact = 0.9;
    time = run(visuals, pose, 1, time);
    const thrown = visuals.effects.stats.particles;
    expect(thrown).toBeGreaterThan(3);
    // Held, it is still the one blow.
    time = run(visuals, pose, 12, time);
    expect(visuals.effects.stats.particles).toBeLessThanOrEqual(thrown);
    pose.impact = 0;
    time = run(visuals, pose, 150, time);
    expect(visuals.effects.stats.particles).toBe(0);
    // A touch too light to notice throws nothing; the next real one does.
    pose.impact = 0.05;
    time = run(visuals, pose, 2, time);
    expect(visuals.effects.stats.particles).toBe(0);
    pose.impact = 0.5;
    run(visuals, pose, 1, time);
    expect(visuals.effects.stats.particles).toBeGreaterThan(0);
  });

  it('spins its belt ahead of the ground when the track is slipping, and settles at the back when it digs in', () => {
    const gripping = new SnowmobileVisuals();
    run(gripping, { id: 'a', x: 0, y: 0, heading: 0, speed: 60, throttle: 0.5, spin: 0 }, 60);
    // The first frame covers no time: 59 frames of ground at 60 a second.
    expect(gripping.find('a')!.track).toBeCloseTo(59, 1);
    const slipping = new SnowmobileVisuals();
    run(slipping, { id: 'a', x: 0, y: 0, heading: 0, speed: 60, throttle: 1, spin: 1 }, 60);
    expect(slipping.find('a')!.track).toBeGreaterThan(150);
    // Backing up, it runs the other way.
    const backing = new SnowmobileVisuals();
    run(backing, { id: 'a', x: 0, y: 0, heading: 0, speed: -40, throttle: 0.4, spin: 0 }, 60);
    expect(backing.find('a')!.track).toBeCloseTo(-40 * 59 / 60, 1);

    const free = new SnowmobileVisuals();
    run(free, { id: 'a', x: 0, y: 0, heading: 0, speed: 0, throttle: 0, powder: 1 }, 120);
    const stuck = new SnowmobileVisuals();
    run(stuck, { id: 'a', x: 0, y: 0, heading: 0, speed: 0, throttle: 1, powder: 1, ...leadSnowmobileLoad({ suspension: .3, spin: 1, bog: 1 }, true) }, 120);
    expect(stuck.find('a')!.dug).toBeCloseTo(1, 1);
    expect(stuck.find('a')!.mesh.marks.tail[2]).toBeLessThan(free.find('a')!.mesh.marks.tail[2] - 2);
    // Going nowhere with the track spinning, it is still throwing snow.
    expect(stuck.effects.stats.particles).toBeGreaterThan(5);
    expect(free.effects.stats.particles).toBe(0);
  });

  it('starts its track afresh after a jump across the map, and lets the old one go when it leaves', () => {
    const visuals = new SnowmobileVisuals();
    const pose: SnowmobilePose = { id: 'a', x: 0, y: 0, heading: 0, speed: 150, throttle: 0.6 };
    let time = 0;
    const drive = (frames: number): void => {
      for (let i = 0; i < frames; i++) {
        pose.x += 150 * FRAME;
        time += FRAME;
        visuals.update([pose], time, false, flat, [pose.x, -300, 200]);
      }
    };
    drive(60);
    pose.x += 900;
    drive(30);
    const list = new Recorder();
    visuals.draw(list, [pose.x, -300, 200], AHEAD);
    expect(list.patches.length).toBeGreaterThan(4);
    for (const patch of list.patches) expect(Math.abs(patch.corners[0] - patch.corners[9])).toBeLessThan(60);
    // It asks for no effects: what it had thrown dies away and nothing new is laid.
    pose.effects = false;
    drive(120);
    expect(visuals.effects.stats.particles).toBe(0);
    expect(visuals.find('a')!.trace.laying).toBe(false);
    // Out of the picture altogether, the last of its track fades and the pools empty.
    for (let i = 0; i < 60 * (FX_BUDGET.high.life + 1); i += 6) {
      time += 0.1;
      visuals.update([], time, false, flat, eye);
    }
    const after = new Recorder();
    visuals.draw(after, eye, AHEAD);
    expect(after.count).toBe(0);
  });

  it('starts over when the clock goes back or the detail changes', () => {
    const visuals = new SnowmobileVisuals();
    const pose: SnowmobilePose = { id: 'a', x: 0, y: 0, heading: 0, speed: 150, throttle: 1, powder: 1 };
    const time = run(visuals, pose, 60);
    expect(visuals.effects.stats.particles).toBeGreaterThan(0);
    visuals.update([pose], time + FRAME, true, flat, eye);
    expect(visuals.effects.stats.peak).toBeLessThanOrEqual(FX_BUDGET.high.particles);
    expect(visuals.effects.stats.particles).toBeLessThanOrEqual(2);
    run(visuals, pose, 120, time + FRAME, flat, true);
    expect(visuals.effects.stats.particles).toBeLessThanOrEqual(FX_BUDGET.low.particles);
    expect(visuals.find('a')!.track).toBeGreaterThan(100);
    visuals.update([pose], 0.5, true, flat, eye);
    expect(visuals.find('a')!.track).toBe(0);
    expect(visuals.effects.stats.particles).toBe(0);
    visuals.reset();
    expect(visuals.shown.length).toBe(0);
  });

  it('stays cheap with three ridden machines in the picture', () => {
    const visuals = new SnowmobileVisuals();
    const poses: SnowmobilePose[] = ['a', 'b', 'c'].map((id, i) => ({ id, x: 0, y: i * 90, heading: 0, speed: 150, throttle: 0.8, powder: 0.7, steering: 0.3, rider: 'lead' as const }));
    let time = 0;
    const step = (): void => {
      time += FRAME;
      for (const pose of poses) pose.x += 150 * FRAME;
      visuals.update(poses, time, false, flat, [poses[0].x, -300, 200]);
    };
    for (let i = 0; i < 120; i++) step();
    // The best of several runs, so a busy machine does not fail it: the work itself is well under half a millisecond.
    let each = Infinity;
    for (let batch = 0; batch < 8; batch++) {
      const started = performance.now();
      for (let i = 0; i < 40; i++) step();
      each = Math.min(each, (performance.now() - started) / 40);
    }
    expect(visuals.stats.rebuilt).toBe(3);
    expect(visuals.stats.triangles).toBeLessThan(3 * 1800);
    expect(visuals.effects.stats.peak).toBeLessThanOrEqual(FX_BUDGET.high.particles);
    expect(each).toBeLessThan(3);
  });
});
