// The helicopter as a solid figure: built inside its share of the buffer, standing on its skids or flying at
// its height, its blades turning with the rotor, its glass disc only while they spin; drawn by both solid views
// in place of the flat side-on sprite. Numbers only: nothing here needs a browser.
import { describe, expect, it } from 'vitest';
import { AIRCRAFT, AIRCRAFT_MAX_VERTICES, AircraftMesh, type AircraftBuild, type AircraftPose } from '../src/game/chase/aircraft';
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
  it('on Titan Mountain carries the gear in a basket on its left skid, and opens its cabin to a camera inside', () => {
    const plain = build({ door: true });
    const loaded = build({ door: true, basket: 2 });
    const inside = build({ door: true, basket: 2, interior: true, rotor: 1, agl: 120 });
    // Every one of them still fits the aircraft's share of the buffer, the blur of the blades included.
    for (const m of [plain, loaded, inside]) {
      expect(m.count).toBeLessThanOrEqual(AIRCRAFT_MAX_VERTICES);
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
