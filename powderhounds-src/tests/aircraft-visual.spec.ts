// The helicopter as a solid figure: built inside its share of the buffer, standing on its skids or flying at
// its height, its blades turning with the rotor, its glass disc only while they spin; drawn by both solid views
// in place of the flat side-on sprite. Numbers only: nothing here needs a browser.
import { describe, expect, it } from 'vitest';
import { AIRCRAFT, AIRCRAFT_CABIN, AIRCRAFT_MAX_VERTICES, AircraftMesh, aircraftLift, cabinSeat, cabinSection as cabinSectionOf, doorGap, liningHalfWidth, sectionHalfWidth, cabinScale, type AircraftBuild, type AircraftPose } from '../src/game/chase/aircraft';
import { FIGURE_VERTEX, FigureBatch } from '../src/game/chase/rider-mesh';
import { riderJoints } from '../src/game/characters/rider-art';
import { FIGURE } from '../src/game/figure-scale';
import { TITAN_BOARD, titanDoorOpen } from '../src/sim/titan-day';
import { FINISH, MACHINE_VERTEX, rgb } from '../src/game/chase/machine-mesh';
import { CRAFT } from '../src/sim/craft';
import { MACHINE_SLOTS, MACHINE_VERTICES, MAX_AIRCRAFT, MAX_RESCUE_SLEDS, MAX_SNOWCATS, MachineVisuals } from '../src/game/chase/machine-visuals';
import { MAP_MACHINE_SLOTS, MapVehicles } from '../src/game/terrain3d/vehicles';
import { VehiclePoser } from '../src/game/vehicle-poses';
import type { MissionState } from '../src/sim/types';

const build = (over: Partial<AircraftBuild> = {}): AircraftMesh => {
  const mesh = new AircraftMesh();
  mesh.build({ heading: 0, pitch: 0, roll: 0, agl: 0, blades: 0, tail: 0, rotor: 0, door: false, low: false, ground: () => 0, ...over });
  return mesh;
};
/** The mesh is drawn CRAFT.size times the aircraft's own units: a vertex of it back in those units. */
const own = (m: AircraftMesh, i: number, axis: 0 | 1 | 2): number => m.data[i * MACHINE_VERTEX + axis] / CRAFT.size;
const pose = (over: Partial<AircraftPose> = {}): AircraftPose => ({ id: 'heli-drop', x: 1000, y: 1000, heading: 0, agl: 0, rotor: 0, ...over });
/** The vertices painted `hex` (and `finish`, if given), in the aircraft's own axes and units: +y its left. */
const painted = (m: AircraftMesh, hex: string, finish?: number): [number, number, number][] => {
  const c = rgb(hex);
  const out: [number, number, number][] = [];
  for (let i = 0; i < m.count; i++) {
    const at = i * MACHINE_VERTEX;
    if (Math.abs(m.data[at + 6] - c[0]) > 1e-3 || Math.abs(m.data[at + 7] - c[1]) > 1e-3 || Math.abs(m.data[at + 8] - c[2]) > 1e-3) continue;
    if (finish !== undefined && Math.abs(m.data[at + 9] - finish) > 1e-6) continue;
    // Heading 0: the map's y is its right.
    out.push([own(m, i, 0), -own(m, i, 1), own(m, i, 2)]);
  }
  return out;
};

describe('the helicopter mesh', () => {
  it('seats the Lead and Tomas aboard: back on the backrest, thighs on the cushion, boots on the floor, clear of the cabin and each other', () => {
    const C = AIRCRAFT_CABIN;
    const B = C.bench;
    const cushion = B.top + B.cushion;
    // In the boarding cut-scene: their figures seated aboard, knees together, as the follow camera draws them; in the
    // cabin's own units, which the aircraft is drawn CRAFT.size times on the map.
    const size = FIGURE.follow;
    const art = cabinScale(size);
    const widths: Record<string, [number, number]> = {};
    for (const look of ['lead', 'tomas'] as const) {
      const place = look === 'lead' ? C.lead : C.tomas;
      const j = riderJoints(look, 'foot', 0, 'aboard', 0, 0);
      const [hx, hy, hz] = cabinSeat(place, j.hips.z - Math.min(j.soles[0].z, j.soles[1].z), size);
      expect(hy).toBe(place);
      const figure = new FigureBatch();
      figure.begin(0, 0, 0);
      figure.add({ look, gear: 'foot', angle: 0, pose: 'aboard', phase: 0, lean: 0 }, 0, 0, 0, art, 0);
      let low = Infinity;
      let back = Infinity;
      let onCushion = Infinity;
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < figure.count; i++) {
        const at = i * FIGURE_VERTEX;
        const x = hx + figure.data[at] - j.hips.x * art;
        const dy = figure.data[at + 1] - j.hips.y * art;
        const z = hz + figure.data[at + 2] - j.hips.z * art;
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
      for (let i = 0; i < m.opaque; i++) if (own(m, i, 2) < 12) most = Math.max(most, -side * own(m, i, 1));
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
      const x = own(m, i, 0);
      const y = -own(m, i, 1);
      const z = own(m, i, 2);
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
          x += own(m, i + k, 0) / 3;
          y -= own(m, i + k, 1) / 3;
          z += own(m, i + k, 2) / 3;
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
        if (own(m, i, 0) > D.x0 + 0.5 && own(m, i, 0) < D.x1 - 0.5 && own(m, i, 1) > 12 && own(m, i, 2) > 21 && own(m, i, 2) < 34) n++;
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

  it('is as big as an aircraft: nose to tail, blades round, standing on its skids, and drawn bigger than its own units', () => {
    const m = build();
    const k = CRAFT.size;
    expect(k).toBeGreaterThan(1.1);
    expect(m.extent.low).toBeGreaterThanOrEqual(-0.5);
    expect(m.extent.low).toBeLessThan(1.5);
    expect(m.extent.high).toBeGreaterThan(AIRCRAFT.hub.z * k);
    expect(m.extent.reach).toBeGreaterThan(AIRCRAFT.rotor * k);
    expect(m.extent.reach).toBeLessThan(AIRCRAFT.length * k);
    expect(m.marks.hub[2]).toBeCloseTo(AIRCRAFT.hub.z * k, 0);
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
    expect(reachTo(east, 0)).toBeLessThan(-110 * CRAFT.size);
    expect(reachTo(south, 1)).toBeLessThan(-110 * CRAFT.size);
    const a = build({ blades: 0 });
    const b = build({ blades: 0.5 });
    let moved = 0;
    for (let i = 0; i < a.count * MACHINE_VERTEX; i++) moved = Math.max(moved, Math.abs(a.data[i] - b.data[i]));
    expect(moved).toBeGreaterThan(10);
  });
});

describe('a working aircraft, inside and out', () => {
  it('is fitted out: red light on the left of the tail\'s wing and green on the right, its registration on both sides of the boom, antennas and lamps', () => {
    const m = build();
    const green = painted(m, '#3cf07a');
    expect(green.length).toBeGreaterThan(0);
    for (const [, y] of green) expect(y).toBeLessThan(-15);
    const red = painted(m, '#ff4a3a').filter(([x, , z]) => Math.abs(x + 90.5) < 1.5 && z > 38 && z < 40.5);
    expect(red.length).toBeGreaterThan(0);
    for (const [, y] of red) expect(y).toBeGreaterThan(15);
    // The letters on the boom's sides, as many on the one as on the other, just off its faces.
    const letters = painted(m, '#f2f5fa').filter(([x, y, z]) => x < -36 && x > -49 && z > 30 && z < 40 && Math.abs(y) > 3 && Math.abs(y) < 7);
    const left = letters.filter(([, y]) => y > 0).length;
    expect(left).toBeGreaterThan(60);
    expect(letters.length - left).toBe(left);
    // The landing light under the nose, the lamps lit.
    expect(painted(m, '#fff4d6', FINISH.lamp).some(([x, , z]) => x > 40 && z < 14)).toBe(true);
    // Left off at low detail, with everything else small.
    const low = build({ low: true });
    expect(painted(low, '#3cf07a')).toHaveLength(0);
  });

  it('is worn: soot back from the exhaust, oil down its sides, paint chipped to the metal, grime along the belly; low detail leaves it clean', () => {
    const m = build();
    const soot = painted(m, '#15171b');
    expect(soot.length).toBeGreaterThan(0);
    for (const [x] of soot) expect(x).toBeLessThan(-19);
    expect(painted(m, '#7d5c3e').length).toBeGreaterThan(0);
    expect(painted(m, '#191c21').length).toBeGreaterThan(0);
    // The chips and the grime lie on the hull's own skin, not off it or under it.
    for (const hex of ['#c3c9d1', '#2b2c30', '#3a3a3c']) {
      const on = painted(m, hex).filter(([x]) => x > -24 && x < 50);
      expect(on.length, hex).toBeGreaterThan(0);
      for (const [x, y, z] of on) {
        const skin = sectionHalfWidth(x, z, 1);
        expect(Math.abs(y), `${hex} at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeGreaterThan(skin);
        expect(Math.abs(y) - skin).toBeLessThan(0.6);
      }
    }
    const low = build({ low: true });
    for (const hex of ['#15171b', '#191c21', '#c3c9d1', '#7d5c3e']) expect(painted(low, hex), hex).toHaveLength(0);
  });

  it('has the white band round its lower sides near to as well as far off, over the dark belly', () => {
    for (const low of [false, true]) {
      const band = painted(build({ low }), '#f2f5fa', FINISH.paint).filter(([x, , z]) => x > -24 && x < 46 && z < 24);
      expect(band.length, low ? 'far' : 'near').toBeGreaterThan(0);
      // On both sides, below the middle of the cabin and above its belly.
      expect(band.some(([, y]) => y > 5)).toBe(true);
      expect(band.some(([, y]) => y < -5)).toBe(true);
      for (const [x, , z] of band) {
        const [, hh, mid] = cabinSectionOf(x);
        expect(z).toBeLessThan(mid);
        expect(z).toBeGreaterThan(mid - hh - 0.01);
      }
    }
  });

  it('has the fittings of a working rescue aircraft: the hoist over the right door, mirrors at the nose, the searchlight, stripes by the tail rotor; and wears it', () => {
    const m = build();
    const C = AIRCRAFT_CABIN;
    // The hoist: dark, out past the right side of the cabin over the door, and its hook below it, above the door's top.
    const hoist = painted(m, '#0f1a2c', FINISH.metal).filter(([x, y, z]) => y < -19 && z > 38 && x > C.door.x0 - 3 && x < C.door.x1);
    expect(hoist.length).toBeGreaterThan(0);
    expect(painted(m, '#0f1a2c', FINISH.metal).filter(([x, y, z]) => y > 19 && z > 38 && x > C.door.x0 && x < C.door.x1)).toHaveLength(0);
    // The mirrors, either side of the nose, silvered; the searchlight's lamp under the chin, on the right.
    const mirrors = painted(m, '#c7d4e2');
    expect(mirrors.some(([x, y]) => x > 45 && y > 12)).toBe(true);
    expect(mirrors.some(([x, y]) => x > 45 && y < -12)).toBe(true);
    const lamps = painted(m, '#fff4d6', FINISH.lamp).filter(([x, y, z]) => x > 30 && x < 38 && y < 0 && z < 9);
    expect(lamps.length).toBeGreaterThan(0);
    // Red and white round the boom before the tail rotor.
    const stripes = painted(m, '#d8342c', FINISH.paint).filter(([x]) => x < -90 && x > -101);
    expect(stripes.length).toBeGreaterThan(0);
    // The left cowling panel a replacement, a shade off; the white yellowed aft; speed tape on the fin; snow on the skids.
    expect(painted(m, '#3b6aa1').every(([, y]) => y > 0)).toBe(true);
    expect(painted(m, '#3b6aa1').length).toBeGreaterThan(0);
    for (const [x] of painted(m, '#ddd3b8')) expect(x).toBeLessThan(-14);
    expect(painted(m, '#c4cbd4').every(([x]) => x < -100)).toBe(true);
    const packed = painted(m, '#e6edf5', FINISH.rime);
    expect(packed.length).toBeGreaterThan(0);
    for (const [, y, z] of packed) {
      expect(Math.abs(Math.abs(y) - 17)).toBeLessThan(1.6);
      expect(z).toBeLessThan(3);
    }
    // None of it far off, and none of the outside's fittings drawn into the cabin for a camera inside it.
    const low = build({ low: true });
    for (const hex of ['#c7d4e2', '#3b6aa1', '#ddd3b8', '#e6edf5']) expect(painted(low, hex), hex).toHaveLength(0);
    const inside = build({ interior: true, door: true });
    for (const hex of ['#c7d4e2', '#3b6aa1', '#e6edf5']) expect(painted(inside, hex), hex).toHaveLength(0);
  });

  it('carries the gear in a rack: its frame there empty, skis, poles and bindings then the board in it, strapped down, and all of it inside the basket the boarding keeps clear of', () => {
    const K = AIRCRAFT_CABIN.basket;
    const G = K.gear;
    for (const n of [0, 1, 2]) {
      const m = build({ basket: n, door: true });
      // Out past the skid's step and its shoes, below the blades: only the rack and what is in it.
      const out: [number, number, number][] = [];
      for (let i = 0; i < m.opaque; i++) {
        const v: [number, number, number] = [own(m, i, 0), -own(m, i, 1), own(m, i, 2)];
        if (v[1] > 21 && v[2] < 20) out.push(v);
      }
      expect(out.length).toBeGreaterThan(200);
      for (const [x, y, z] of out) {
        const frame = x > K.x0 - 0.5 && x < K.x1 + 0.5 && Math.abs(y - K.y) < K.half + 0.5 && z > K.low - 0.6 && z < K.high + 0.6;
        const gear = x >= G.x0 - 0.5 && x <= G.x1 + 0.5 && Math.abs(y - K.y) <= G.wide + 0.05 && z < K.high;
        expect(frame || gear, `${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)} with ${n} loaded`).toBe(true);
      }
      const rack = (hex: string): number => painted(m, hex).filter(([, y]) => y > 21).length;
      expect(rack('#b4bcc7')).toBeGreaterThan(100);
      expect(rack('#e5484d') > 0).toBe(n >= 1);
      expect(rack('#20252e') > 0).toBe(n >= 1);
      expect(rack('#1f9d8b') > 0).toBe(n >= 2);
      expect(rack('#ff8a2a') > 0).toBe(n >= 1);
    }
  });

  it('from the cockpit: the windscreen open to look out through and its frame round it, the dash, and Kai flying, hands on the stick and the lever', () => {
    const C = AIRCRAFT_CABIN;
    const P = C.pilot;
    // On its skids, so its heights are its own; the rotor turning, the blur of its blades drawn too.
    const outside = build({ rotor: 1 });
    const cabin = build({ rotor: 1, interior: true, basket: 2 });
    const cockpit = build({ rotor: 1, interior: true, cockpit: true, basket: 2 });
    // The windscreen's glass, seen from outside and from the cabin behind it; not from the cockpit, looking out.
    const glass = (m: AircraftMesh) => painted(m, '#6f9fc8', FINISH.glass).length;
    expect(glass(outside)).toBeGreaterThan(0);
    expect(glass(cabin)).toBe(glass(outside));
    expect(glass(cockpit)).toBe(0);
    expect(cockpit.count).toBeLessThan(AIRCRAFT_MAX_VERTICES * 0.95);
    // Kai only inside, in the pilot's seat and inside the cabin's lining.
    expect(painted(outside, '#34445e')).toHaveLength(0);
    const suit = painted(cockpit, '#34445e');
    expect(suit.length).toBeGreaterThan(200);
    for (const [x, y, z] of [...suit, ...painted(cockpit, '#1a2230'), ...painted(cockpit, '#b98262')]) {
      // From the seat's back to his boots on the pedals, under the dash (which runs to x 40).
      expect(x).toBeGreaterThan(20);
      expect(x).toBeLessThan(40);
      expect(y).toBeGreaterThan(1);
      expect(z).toBeGreaterThan(C.floor);
      expect(Math.abs(y), `Kai at ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(liningHalfWidth(x, z));
    }
    // His gloves on the grips.
    const gloves = painted(cockpit, '#15181e');
    const near = (p: readonly number[]) => Math.min(...gloves.map(([x, y, z]) => Math.hypot(x - p[0], y - p[1], z - p[2])));
    expect(near(P.stick)).toBeLessThan(1);
    expect(near(P.lever)).toBeLessThan(1);
  });

  it('stands on its skids where a camera riding in it reckons it does', () => {
    for (const heading of [0, 0.9, -2.2]) {
      const ground = (dx: number, dy: number) => dx * 0.15 - dy * 0.08;
      const m = build({ heading, ground });
      expect(aircraftLift(heading, ground)).toBeCloseTo(m.lift, 6);
    }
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
