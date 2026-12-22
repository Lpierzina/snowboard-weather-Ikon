// The helicopter as a solid figure: built inside its share of the buffer, standing on its skids or flying at
// its height, its blades turning with the rotor, its glass disc only while they spin; drawn by both solid views
// in place of the flat side-on sprite. Numbers only: nothing here needs a browser.
import { describe, expect, it } from 'vitest';
import { AIRCRAFT, AIRCRAFT_CABIN, AIRCRAFT_MAX_VERTICES, AircraftMesh, cabinSeat, doorGap, liningHalfWidth, sectionHalfWidth, type AircraftBuild, type AircraftPose } from '../src/game/chase/aircraft';
import { FIGURE_VERTEX, FigureBatch } from '../src/game/chase/rider-mesh';
import { riderJoints } from '../src/game/characters/rider-art';
import { FIGURE } from '../src/game/figure-scale';
import { TITAN_BOARD, titanDoorOpen } from '../src/sim/titan-day';
import { MACHINE_VERTEX } from '../src/game/chase/machine-mesh';
import { MACHINE_SLOTS, MACHINE_VERTICES, MAX_AIRCRAFT, MAX_RESCUE_SLEDS, MAX_SNOWCATS, MachineVisuals } from '../src/game/chase/machine-visuals';
import { MAP_MACHINE_SLOTS, MapVehicles } from '../src/game/terrain3d/vehicles';
import { VehiclePoser } from '../src/game/vehicle-poses';
import type { MissionState } from '../src/sim/types';

const build = (over: Partial<AircraftBuild> = {}): AircraftMesh => {
  const mesh = new AircraftMesh();
  mesh.build({ heading: 0, pitch: 0, roll: 0, agl: 0, blades: 0, tail: 0, rotor: 0, door: false, low: false, ground: () => 0, ...over });
  return mesh;
};
const pose = (over: Partial<AircraftPose> = {}): AircraftPose => ({ id: 'heli-drop', x: 1000, y: 1000, heading: 0, agl: 0, rotor: 0, ...over });

describe('the helicopter mesh', () => {
  it('seats the Lead and Tomas aboard: back on the backrest, thighs on the cushion, boots on the floor, clear of the cabin and each other', () => {
    const C = AIRCRAFT_CABIN;
    const B = C.bench;
    const cushion = B.top + B.cushion;
    // In the boarding cut-scene: their figures seated aboard, knees together, as the follow camera draws them.
    const size = FIGURE.follow;
    const widths: Record<string, [number, number]> = {};
    for (const look of ['lead', 'tomas'] as const) {
      const place = look === 'lead' ? C.lead : C.tomas;
      const j = riderJoints(look, 'foot', 0, 'aboard', 0, 0);
      const [hx, hy, hz] = cabinSeat(place, j.hips.z - Math.min(j.soles[0].z, j.soles[1].z), size);
      expect(hy).toBe(place);
      const figure = new FigureBatch();
      figure.begin(0, 0, 0);
      figure.add({ look, gear: 'foot', angle: 0, pose: 'aboard', phase: 0, lean: 0 }, 0, 0, 0, size, 0);
      let low = Infinity;
      let back = Infinity;
      let onCushion = Infinity;
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < figure.count; i++) {
        const at = i * FIGURE_VERTEX;
        const x = hx + figure.data[at] - j.hips.x * size;
        const dy = figure.data[at + 1] - j.hips.y * size;
        const z = hz + figure.data[at + 2] - j.hips.z * size;
        low = Math.min(low, z);
        min = Math.min(min, place - Math.abs(dy));
        max = Math.max(max, place + Math.abs(dy));
        // Nothing of them in the floor, the bench or its cushion, or the backrest...
        expect(z).toBeGreaterThan(C.floor - 0.05);
        if (x > B.x0 && x < B.x1) {
          const over = Math.abs(dy) < B.half && x > B.back + B.rest && x < B.x1 - 0.5;
          expect(z).toBeGreaterThan((over ? cushion : B.top) - 0.05);
          if (over) onCushion = Math.min(onCushion, z);
        }
        if (z > B.top) {
          expect(x).toBeGreaterThan(B.back + B.rest - 0.05);
          back = Math.min(back, x);
        }
        // ...nor in the cabin's sides, roof or the curve down to its floor, either way round.
        for (const y of [place + dy, place - dy]) {
          const wall = liningHalfWidth(x, z);
          expect(wall).toBeGreaterThan(0);
          expect(Math.abs(y)).toBeLessThan(wall - 0.05);
        }
      }
      widths[look] = [min, max];
      // And sat in the seat, not over it: boots down to the floor or thighs on the cushion, a finger off the other,
      // and their back to the backrest, the shoulder straps on it between.
      expect(Math.min(low - C.floor, onCushion - cushion)).toBeLessThan(0.3);
      expect(low - C.floor).toBeLessThan(0.8);
      expect(onCushion - cushion).toBeLessThan(0.8);
      expect(back - (B.back + B.rest)).toBeGreaterThan(0.4);
      expect(back - (B.back + B.rest)).toBeLessThan(1);
    }
    // Shoulder to shoulder, not through each other: the Lead by the door, Tomas on the other side.
    expect(widths.lead[0]).toBeGreaterThan(widths.tomas[1] + 1);
  });

  it('on Titan Mountain carries the gear in a basket on its left skid, and opens its cabin to a camera inside', () => {
    const plain = build({ door: true });
    const loaded = build({ door: true, basket: 2 });
    const inside = build({ door: true, basket: 2, interior: true, rotor: 1, agl: 120 });
    const shut = build({ door: false, basket: 2, interior: true, rotor: 1, agl: 120 });
    const sliding = build({ door: true, slide: 0.4, basket: 2, interior: true, rotor: 1, agl: 120 });
    // Every one of them fits the aircraft's share of the buffer, the blur of the blades included, with room to spare:
    // a mesh that filled it would have been cut short.
    for (const m of [plain, loaded, inside, shut, sliding]) {
      expect(m.count).toBeLessThan(AIRCRAFT_MAX_VERTICES);
      expect(m.count % 3).toBe(0);
    }
    expect(loaded.count).toBeGreaterThan(plain.count);
    expect(inside.opaque).toBeGreaterThan(loaded.count);
    // The basket hangs off the left side (+y in its own axes, the door's side: north on the map, heading east),
    // outside the skid; nothing is added on the right.
    const reach = (m: AircraftMesh, side: 1 | -1): number => {
      let most = -Infinity;
      // Down at the skids, under the blades that reach out over everything.
      for (let i = 0; i < m.opaque; i++) if (m.data[i * MACHINE_VERTEX + 2] < 12) most = Math.max(most, -side * m.data[i * MACHINE_VERTEX + 1]);
      return most;
    };
    expect(reach(loaded, 1)).toBeGreaterThan(reach(plain, 1) + 3);
    expect(reach(loaded, -1)).toBeCloseTo(reach(plain, -1), 3);
  });

  it('from inside is lined: walls, roof and floor just in from the hull, so its paint is never seen from in there', () => {
    const m = build({ door: false, interior: true });
    const C = AIRCRAFT_CABIN;
    // In its own axes (heading 0: the map's y is its right), the lining's own grey and pale.
    const lining = [[0x4b, 0x56, 0x67], [0x8a, 0x93, 0xa1]].map((c) => c.map((v) => v / 255));
    let walls = 0;
    for (let i = 0; i < m.count; i++) {
      const at = i * MACHINE_VERTEX;
      const rgb = [m.data[at + 6], m.data[at + 7], m.data[at + 8]];
      if (!lining.some((c) => c.every((v, k) => Math.abs(v - rgb[k]) < 1e-3))) continue;
      const x = m.data[at];
      const y = -m.data[at + 1];
      const z = m.data[at + 2];
      // On the lining, which is inside the hull everywhere, from the bulkhead to the dash.
      expect(x).toBeGreaterThanOrEqual(C.bench.back - 1e-6);
      expect(x).toBeLessThanOrEqual(C.lining.x1 + 1e-6);
      expect(Math.abs(y)).toBeLessThan(sectionHalfWidth(x, z, 1) + 1e-6);
      expect(Math.abs(Math.abs(y) - sectionHalfWidth(x, z, C.lining.scale))).toBeLessThan(0.05);
      walls++;
    }
    // Walls and roof in all three bays behind the windscreen, eight faces round each, six corners a face.
    expect(walls).toBeGreaterThanOrEqual(3 * 8 * 6);
  });

  it('from inside opens a real gap where the left door stands open, and closes it from the back as the door slides shut', () => {
    // Faces across the left door's opening, between the hull's skin and its lining: none while it is open there.
    const across = (m: AircraftMesh, x0: number, x1: number): number => {
      let n = 0;
      for (let i = 0; i < m.opaque; i += 3) {
        let x = 0;
        let y = 0;
        let z = 0;
        for (let k = 0; k < 3; k++) {
          const at = (i + k) * MACHINE_VERTEX;
          x += m.data[at] / 3;
          y -= m.data[at + 1] / 3;
          z += m.data[at + 2] / 3;
        }
        if (x > x0 && x < x1 && y > 12 && z > 21 && z < 34) n++;
      }
      return n;
    };
    const D = AIRCRAFT_CABIN.door;
    const open = build({ door: true, interior: true });
    expect(across(open, D.x0 + 0.5, D.x1 - 0.5)).toBe(0);
    // The right door never opens.
    const right = (m: AircraftMesh): number => {
      let n = 0;
      for (let i = 0; i < m.opaque; i++) {
        const at = i * MACHINE_VERTEX;
        if (m.data[at] > D.x0 + 0.5 && m.data[at] < D.x1 - 0.5 && m.data[at + 1] > 12 && m.data[at + 2] > 21 && m.data[at + 2] < 34) n++;
      }
      return n;
    };
    expect(right(open)).toBeGreaterThan(0);
    // Half shut: the back half is the door again, the front half still open.
    const half = build({ door: true, slide: 0.5, interior: true });
    const gap = doorGap(0.5)!;
    expect(gap[0]).toBeCloseTo((D.x0 + D.x1) / 2, 6);
    expect(across(half, gap[0] + 0.5, D.x1 - 0.5)).toBe(0);
    expect(across(half, D.x0 + 0.5, gap[0] - 0.5)).toBeGreaterThan(0);
    // Shut, it is all wall, and its window, again.
    const shut = build({ door: false, interior: true });
    expect(across(shut, D.x0 + 0.5, D.x1 - 0.5)).toBeGreaterThan(0);
    expect(doorGap(0)).toBe(null);
    // From outside it is never cut open: the door's dark hole is painted on, as before.
    expect(across(build({ door: true }), D.x0 + 0.5, D.x1 - 0.5)).toBeGreaterThan(0);
  });

  it('slides the left door shut over a second on Kai\'s word in the loading-up', () => {
    expect(titanDoorOpen(0)).toBe(1);
    expect(titanDoorOpen(TITAN_BOARD.door)).toBe(1);
    expect(titanDoorOpen(TITAN_BOARD.door + TITAN_BOARD.slide)).toBe(0);
    expect(titanDoorOpen(TITAN_BOARD.length)).toBe(0);
    let last = 1;
    for (let t = TITAN_BOARD.door; t <= TITAN_BOARD.door + TITAN_BOARD.slide; t += 0.05) {
      const k = titanDoorOpen(t);
      expect(k).toBeLessThanOrEqual(last + 1e-9);
      last = k;
    }
    // Shut before the scene is over, so the flight starts with it shut.
    expect(TITAN_BOARD.door + TITAN_BOARD.slide).toBeLessThan(TITAN_BOARD.length);
  });

  it('fits its share of the buffer, at full and at low detail, with the blur last', () => {
    for (const low of [false, true]) {
      const still = build({ low });
      const spinning = build({ low, rotor: 1, agl: 120 });
      for (const m of [still, spinning]) {
        expect(m.count).toBeGreaterThan(300);
        expect(m.count).toBeLessThanOrEqual(AIRCRAFT_MAX_VERTICES);
        expect(m.count % 3).toBe(0);
      }
      // Stopped: nothing but the solid aircraft. Turning: the disc of the blades, drawn after it.
      expect(still.opaque).toBe(still.count);
      expect(spinning.count).toBeGreaterThan(spinning.opaque);
      for (let i = 0; i < spinning.count * MACHINE_VERTEX; i++) expect(Number.isFinite(spinning.data[i])).toBe(true);
    }
    expect(build({ low: true }).count).toBeLessThan(build().count);
  });

  it('is as big as an aircraft: nose to tail, blades round, standing on its skids', () => {
    const m = build();
    expect(m.extent.low).toBeGreaterThanOrEqual(-0.5);
    expect(m.extent.low).toBeLessThan(1.5);
    expect(m.extent.high).toBeGreaterThan(AIRCRAFT.hub.z);
    expect(m.extent.reach).toBeGreaterThan(AIRCRAFT.rotor);
    expect(m.extent.reach).toBeLessThan(AIRCRAFT.length);
  });

  it('flies at its height, and on a slope stands on the higher snow', () => {
    expect(build({ agl: 200 }).extent.low).toBeGreaterThan(198);
    // Snow rising to the east: the skids rest where it is highest under them.
    const slope = build({ ground: (dx) => dx * 0.2 });
    expect(slope.lift).toBeGreaterThan(7);
  });

  it('turns where it is heading, and its blades turn with the rotor', () => {
    const east = build();
    const south = build({ heading: Math.PI / 2 });
    // The tail is the far end from the nose: west of the middle heading east, north of it heading south.
    const reachTo = (m: AircraftMesh, axis: 0 | 1): number => {
      let lo = Infinity;
      for (let i = 0; i < m.opaque; i++) lo = Math.min(lo, m.data[i * MACHINE_VERTEX + axis]);
      return lo;
    };
    expect(reachTo(east, 0)).toBeLessThan(-110);
    expect(reachTo(south, 1)).toBeLessThan(-110);
    const a = build({ blades: 0 });
    const b = build({ blades: 0.5 });
    let moved = 0;
    for (let i = 0; i < a.count * MACHINE_VERTEX; i++) moved = Math.max(moved, Math.abs(a.data[i] - b.data[i]));
    expect(moved).toBeGreaterThan(10);
  });
});

describe('the helicopter among the machines', () => {
  it('has its own place in the follow camera\'s buffer, after the snowcat and the rescue sleds', () => {
    expect(MACHINE_SLOTS.length).toBe(MAX_SNOWCATS + MAX_RESCUE_SLEDS + MAX_AIRCRAFT);
    const last = MACHINE_SLOTS[MACHINE_SLOTS.length - 1];
    expect(last.capacity).toBe(AIRCRAFT_MAX_VERTICES);
    expect(last.first + last.capacity).toBe(MACHINE_VERTICES);
  });

  it('spins its rotor up and is rebuilt each frame it turns; on the pad with the rotor stopped it is left alone', () => {
    const visuals = new MachineVisuals(false);
    const ground = (): number => 0;
    visuals.update(undefined, undefined, 0, false, ground, undefined, [pose({ rotor: 1, agl: 80 })]);
    const actor = visuals.flying('heli-drop');
    expect(actor).not.toBeNull();
    expect(visuals.shown.some((d) => d.machine === actor && d.slot === MAX_SNOWCATS + MAX_RESCUE_SLEDS)).toBe(true);
    let version = actor!.version;
    for (let t = 1; t <= 30; t++) {
      visuals.update(undefined, undefined, t / 60, false, ground, undefined, [pose({ rotor: 1, agl: 80 })]);
      expect(actor!.version).toBeGreaterThan(version);
      version = actor!.version;
    }
    expect(actor!.blades).not.toBe(0);
    // Parked, the rotor runs down and stops; then nothing changes from frame to frame.
    let time = 0.5;
    for (let i = 0; i < 600; i++) visuals.update(undefined, undefined, (time += 1 / 60), false, ground, undefined, [pose({ rotor: 0 })]);
    version = actor!.version;
    visuals.update(undefined, undefined, (time += 1 / 60), false, ground, undefined, [pose({ rotor: 0 })]);
    expect(actor!.version).toBe(version);
    expect(actor!.mesh.count).toBe(actor!.mesh.opaque);
  });

  it('goes on the Dimensional Map, with a shadow that fades the higher it flies', () => {
    const map = new MapVehicles();
    const height = (): number => 0;
    map.stage({ aircraft: [pose({ agl: 0, rotor: 0.2 })], scale: 2, aircraftScale: 2, time: 0 }, height, 1.5, 1);
    expect(map.draws).toHaveLength(1);
    const low = map.draws[0].shadow.strength;
    expect(map.draws[0].slot).toBe(MAP_MACHINE_SLOTS - 1);
    map.stage({ aircraft: [pose({ agl: 300, rotor: 1 })], scale: 2, aircraftScale: 2, time: 1 }, height, 1.5, 1);
    expect(map.draws[0].shadow.strength).toBeLessThan(low);
  });

  it('is posed from Heli-Drop\'s aircraft while it is over the party\'s mountain, and stands in for the sprite', () => {
    const poser = new VehiclePoser();
    const state = (here: boolean): MissionState => ({
      phase: 'patrol',
      player: { pos: { x: 0, y: 0 }, facing: { x: 1, y: 0 }, mode: 'foot', moving: false },
      moxie: { aboard: false },
      snowmobile: { pos: { x: 0, y: 0 }, facing: { x: 1, y: 0 } },
      tomas: { pos: { x: 0, y: 0 }, facing: { x: 1, y: 0 }, state: 'posted' },
      cat: { pos: { x: 0, y: 0 }, facing: { x: 1, y: 0 }, state: 'parked', staged: false },
      patient: null,
      tour: null,
      heli: { state: here ? 'inbound' : 'gone', pos: { x: 400, y: 500 }, altitude: 0.3, timer: 0, status: '' },
      heliDrop: { region: 'wild', heli: { region: here ? 'wild' : 'transit', pos: { x: 400, y: 500 }, heading: 1.2, agl: 140, rotor: 1, speed: 90, doorOpen: false } },
    }) as unknown as MissionState;
    const out = poser.step(state(true), 1 / 60, 1, { reduced: false, ground: () => 0 });
    expect(out.aircraft).toHaveLength(1);
    expect(out.aircraft[0]).toMatchObject({ x: 400, y: 500, heading: 1.2, agl: 140, rotor: 1 });
    expect(out.solid.heli).toBe(true);
    const away = poser.step(state(false), 1 / 60, 2, { reduced: false, ground: () => 0 });
    expect(away.aircraft).toHaveLength(0);
    expect(away.solid.heli).toBe(false);
  });
});
