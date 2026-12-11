// Where the solid machines are and what they are doing, read from the shared state: Tomas's snowmobile and what
// it tows, the snowcat, the rescue sleds on their ropes and bars; and the same machines stood on the Dimensional
// Map at the size the map draws its figures. Numbers only: nothing here needs a browser.
import { describe, expect, it } from 'vitest';
import { RESCUE_SLED } from '../src/game/chase/rescue-sled';
import { SNOWCAT } from '../src/game/chase/snowcat';
import { SNOWMOBILE, snowmobileHitch } from '../src/game/chase/snowmobile';
import { MAX_SLEDS } from '../src/game/chase/snowmobile-visuals';
import { MAX_AIRCRAFT, MAX_SNOWCATS } from '../src/game/chase/machine-visuals';
import { VEHICLE_FRAG, VEHICLE_VERT } from '../src/game/terrain3d/shaders';
import { MAP_MACHINE_SLOTS, MAP_MACHINE_VERTICES, MAP_SHADOW_VERTICES, MapVehicles, type MapMachines } from '../src/game/terrain3d/vehicles';
import { SURFACE_POWDER, TOW, Trailer, VehiclePoser, type VehicleOptions } from '../src/game/vehicle-poses';
import type { MissionState } from '../src/sim/types';

const FRAME = 1 / 60;
const flat = (): number => 0;
const options = (over: Partial<VehicleOptions> = {}): VehicleOptions => ({ reduced: false, ground: flat, ...over });

interface Loose {
  phase: string;
  player: { pos: { x: number; y: number }; facing: { x: number; y: number }; mode: string; moving: boolean };
  moxie: { aboard: boolean };
  snowmobile: { pos: { x: number; y: number }; facing: { x: number; y: number }; motion?: unknown };
  tomas: { pos: { x: number; y: number }; facing: { x: number; y: number }; state: string };
  cat: { pos: { x: number; y: number }; facing: { x: number; y: number }; state: string; staged: boolean };
  patient: { pos: { x: number; y: number }; carrier: string } | null;
  tour: { parkedSled: { pos: { x: number; y: number }; name: string } | null; transport: { carrier: string; hauling: boolean; pos: { x: number; y: number }; facing: { x: number; y: number }; outfit: number } | null } | null;
}
/** Only what the poses are read from: the start of a shift, everyone where the morning leaves them. */
const shift = (): Loose => ({
  phase: 'patrol',
  player: { pos: { x: 1000, y: 1000 }, facing: { x: 1, y: 0 }, mode: 'foot', moving: false },
  moxie: { aboard: false },
  snowmobile: { pos: { x: 900, y: 1040 }, facing: { x: 0, y: 1 } },
  tomas: { pos: { x: 2000, y: 2000 }, facing: { x: 1, y: 0 }, state: 'posted' },
  cat: { pos: { x: 1500, y: 3000 }, facing: { x: 1, y: 0 }, state: 'parked', staged: false },
  patient: null,
  tour: null,
});
const as = (s: Loose): MissionState => s as unknown as MissionState;

/** Steps a poser through `seconds`, the state moved on before each frame. */
const run = (poser: VehiclePoser, s: Loose, seconds: number, each: (dt: number, time: number) => void, from = 0, opts = options()): number => {
  let time = from;
  for (let t = 0; t < seconds - 1e-9; t += FRAME) {
    each(FRAME, time);
    time += FRAME;
    poser.step(as(s), FRAME, time, opts);
  }
  return time;
};

describe('vehicle poses', () => {
  it('finds the machines of an ordinary morning: the Lead\'s snowmobile parked, Ines in a dark cat, no sleds out', () => {
    const poser = new VehiclePoser();
    const s = shift();
    const poses = poser.step(as(s), 0, 1, options());
    expect(poses.lead).toMatchObject({ id: 'lead', x: 900, y: 1040, rider: null, speed: 0 });
    expect(poses.lead?.heading).toBeCloseTo(Math.PI / 2, 6);
    expect(poses.tomas).toBeNull();
    expect(poses.snowmobiles).toEqual([poses.lead]);
    expect(poses.snowcats.length).toBe(1);
    expect(poses.snowcats[0]).toMatchObject({ id: 'cat', x: 1500, y: 3000, operator: 'ines', lights: false, beacon: false, patient: false, rearDoor: 0, speed: 0 });
    expect(poses.rescueSleds).toEqual([]);
    expect(poses.solid).toEqual({ lead: 'parked', tomas: false, cat: true, patientSled: false, tourSled: false, heli: false });

    // Mounted, the Lead is on it; with Moxie aboard her box is on the rack in place of the pack.
    s.player.mode = 'snowmobile';
    s.moxie.aboard = true;
    const riding = poser.step(as(s), FRAME, 2, options());
    expect(riding.lead).toMatchObject({ rider: 'lead', cargo: false });
    expect(riding.solid.lead).toBe('ridden');
    // On a tour it stays in the shed, unless Tomas has left his standing somewhere.
    s.player.mode = 'ski';
    s.tour = { parkedSled: null, transport: null };
    expect(poser.step(as(s), FRAME, 3, options()).lead).toBeNull();
    s.tour.parkedSled = { pos: { x: 1200, y: 1300 }, name: 'the glades' };
    expect(poser.step(as(s), FRAME, 4, options()).lead).toMatchObject({ id: 'tomas-parked', x: 1200, y: 1300, rider: null });
    s.phase = 'debrief';
    expect(poser.step(as(s), FRAME, 5, options()).lead).toBeNull();
  });

  it('answers the same for the same moment, so both solid views can ask', () => {
    const poser = new VehiclePoser();
    const s = shift();
    s.tomas.state = 'traveling';
    const first = poser.step(as(s), FRAME, 1, options());
    const speed = first.tomas?.speed;
    s.tomas.pos.x += 500;
    const again = poser.step(as(s), FRAME, 1, options());
    expect(again).toBe(first);
    expect(again.tomas?.x).toBe(2000);
    expect(again.tomas?.speed).toBe(speed);
  });

  it('starts afresh after a spell of not being asked, rather than taking the gap for a burst of speed', () => {
    const poser = new VehiclePoser();
    const s = shift();
    s.tomas.state = 'traveling';
    const time = run(poser, s, 1, (dt) => { s.tomas.pos.x += 130 * dt; });
    expect(poser.poses.tomas?.speed).toBeGreaterThan(100);
    // The field view from above has been up for a few seconds: nobody asked, and he has ridden on meanwhile.
    s.tomas.pos.x += 120;
    s.cat.pos.x += 90;
    const back = poser.step(as(s), FRAME, time + 3, options());
    expect(back.tomas?.speed).toBe(0);
    expect(back.tomas?.x).toBe(s.tomas.pos.x);
    expect(back.snowcats[0].speed).toBe(0);
  });

  it('puts Tomas on his snowmobile while he rides, at the speed he is seen to cover, and off it when he stops', () => {
    const poser = new VehiclePoser();
    const s = shift();
    s.tomas.state = 'traveling';
    const time = run(poser, s, 2, (dt) => { s.tomas.pos.x += 130 * dt; });
    const riding = poser.poses;
    expect(riding.tomas).toMatchObject({ id: 'tomas', rider: 'tomas', tow: false, cargo: true });
    expect(riding.tomas?.x).toBeCloseTo(s.tomas.pos.x, 6);
    expect(riding.tomas?.speed).toBeGreaterThan(115);
    expect(riding.tomas?.speed).toBeLessThan(135);
    expect(riding.tomas?.throttle).toBeGreaterThan(0.4);
    expect(Math.abs(riding.tomas?.steering ?? 1)).toBeLessThan(0.05);
    expect(riding.snowmobiles.map((p) => p.id)).toEqual(['lead', 'tomas']);
    expect(riding.solid.tomas).toBe(true);

    // Through a turn the machine comes round rather than snapping, and steers into it.
    s.tomas.facing = { x: 0, y: 1 };
    poser.step(as(s), FRAME, time + FRAME, options());
    expect(poser.poses.tomas?.heading).toBeGreaterThan(0);
    expect(poser.poses.tomas?.heading).toBeLessThan(0.4);
    const later = run(poser, s, 1.5, (dt) => { s.tomas.pos.y += 130 * dt; }, time + FRAME);
    expect(poser.poses.tomas?.heading).toBeCloseTo(Math.PI / 2, 2);

    // Answering a call he is still on it; on scene he is on foot and the machine is not drawn under him.
    s.tomas.state = 'responding';
    expect(poser.step(as(s), FRAME, later + FRAME, options()).tomas?.rider).toBe('tomas');
    s.tomas.state = 'on-scene';
    const stopped = poser.step(as(s), FRAME, later + 2 * FRAME, options());
    expect(stopped.tomas).toBeNull();
    expect(stopped.solid.tomas).toBe(false);
    expect(stopped.snowmobiles.map((p) => p.id)).toEqual(['lead']);
  });

  it('shows what the snowcat is doing: lit and turning its beacon under way, open at the back while it waits, loaded once it has someone', () => {
    const poser = new VehiclePoser();
    const s = shift();
    poser.step(as(s), 0, 0, options());
    s.cat.state = 'enroute';
    const time = run(poser, s, 2, (dt) => { s.cat.pos.x += 60 * dt; }, 0, options({ powder: () => 0.8 }));
    let cat = poser.poses.snowcats[0];
    expect(cat).toMatchObject({ operator: 'ines', lights: true, beacon: true, rearDoor: 0, powder: 0.8 });
    expect(cat.speed).toBeGreaterThan(50);
    expect(cat.speed).toBeLessThan(66);
    expect(cat.x).toBeCloseTo(s.cat.pos.x, 6);

    // A turn in the road: the cat comes round over a moment, so its belts have a turn to run through.
    s.cat.facing = { x: 0, y: -1 };
    cat = poser.step(as(s), FRAME, time + FRAME, options()).snowcats[0];
    expect(cat.heading).toBeLessThan(0);
    expect(cat.heading).toBeGreaterThan(-0.3);

    s.cat.state = 'waiting';
    cat = poser.step(as(s), FRAME, time + 2 * FRAME, options()).snowcats[0];
    expect(cat).toMatchObject({ lights: false, rearDoor: 1, patient: false });
    s.patient = { pos: { ...s.cat.pos }, carrier: 'snowcat' };
    cat = poser.step(as(s), FRAME, time + 3 * FRAME, options()).snowcats[0];
    expect(cat).toMatchObject({ rearDoor: 0, patient: true });
    expect(poser.poses.rescueSleds).toEqual([]);

    // The Lead at the sticks.
    s.cat.state = 'driven';
    s.player.mode = 'snowcat';
    cat = poser.step(as(s), FRAME, time + 4 * FRAME, options()).snowcats[0];
    expect(cat).toMatchObject({ operator: 'lead', lights: true });
    // A tour's guest in the back counts the same.
    s.patient = null;
    s.tour = { parkedSled: null, transport: { carrier: 'snowcat', hauling: false, pos: { ...s.cat.pos }, facing: { x: 1, y: 0 }, outfit: 2 } };
    cat = poser.step(as(s), FRAME, time + 5 * FRAME, options()).snowcats[0];
    expect(cat.patient).toBe(true);
    expect(poser.poses.solid.tourSled).toBe(false);
  });

  it('lays whatever the driving and the cab camera know over the cat\'s pose', () => {
    const poser = new VehiclePoser();
    const s = shift();
    s.cat.state = 'driven';
    const cat = poser.step(as(s), FRAME, 1, options({ cat: { view: 'cab', speed: 44, yawRate: 0.3, tracks: { left: 50, right: 38 }, blade: -1, door: 1, heading: 0.7 } })).snowcats[0];
    expect(cat).toMatchObject({ id: 'cat', x: 1500, y: 3000, view: 'cab', speed: 44, yawRate: 0.3, tracks: { left: 50, right: 38 }, blade: -1, door: 1, heading: 0.7, operator: 'lead' });
    // Left alone again, it is back to what the state says.
    const plain = poser.step(as(s), FRAME, 2, options()).snowcats[0];
    expect(plain.view).toBeUndefined();
    expect(plain.heading).toBeCloseTo(0, 6);
    expect(SURFACE_POWDER.deep).toBe(1);
    expect(SURFACE_POWDER.groomed).toBeLessThan(SURFACE_POWDER.tracked);
    expect(SURFACE_POWDER.tracked).toBeLessThan(SURFACE_POWDER.powder);
  });

  it('trails the patient\'s sled behind the Lead on its rope, swinging in behind through a turn', () => {
    const poser = new VehiclePoser();
    const s = shift();
    s.patient = { pos: { x: 960, y: 1000 }, carrier: 'sled' };
    s.player.mode = 'towing';
    let poses = poser.step(as(s), FRAME, 0, options({ ground: () => 20 }));
    expect(poses.rescueSleds.length).toBe(1);
    let sled = poses.rescueSleds[0];
    expect(sled).toMatchObject({ id: 'patient', patient: {}, anchor: { x: 1000, y: 1000 } });
    // Straight behind where the Lead faces, the rope's length from the hand, clear of their heels.
    expect(sled.heading).toBeCloseTo(0, 6);
    expect(sled.x).toBeCloseTo(1000 - TOW.reach - TOW.rope, 6);
    expect(sled.y).toBeCloseTo(1000, 6);
    expect(sled.tow).toMatchObject({ kind: 'rope', x: 1000 - TOW.reach, y: 1000, z: 20 + TOW.hand });
    expect(1000 - (sled.x + RESCUE_SLED.nose.x)).toBeGreaterThan(20);
    expect(poses.solid.patientSled).toBe(true);

    // The Lead walks off to the south: the sled is pulled round after them and never left behind or run over.
    s.player.facing = { x: 0, y: 1 };
    let most = 0;
    let least = Infinity;
    run(poser, s, 3, (dt) => { s.player.pos.y += 60 * dt; }, 0);
    for (let i = 0; i < 60; i++) {
      s.player.pos.y += 60 * FRAME;
      poses = poser.step(as(s), FRAME, 4 + i * FRAME, options());
      sled = poses.rescueSleds[0];
      const far = Math.hypot((sled.tow?.x ?? 0) - sled.x, (sled.tow?.y ?? 0) - sled.y);
      most = Math.max(most, far);
      least = Math.min(least, far);
    }
    expect(most).toBeLessThan(TOW.rope + 0.01);
    expect(least).toBeGreaterThan(TOW.rope - 1.5);
    expect(Math.abs(sled.heading - Math.PI / 2)).toBeLessThan(0.1);
    expect(Math.abs(sled.x - 1000)).toBeLessThan(6);
    expect(sled.y).toBeLessThan(s.player.pos.y - 40);

    // Set down (the rules have it on the sled but nobody towing), it lies where it is with no rope out.
    s.player.mode = 'foot';
    sled = poser.step(as(s), FRAME, 10, options()).rescueSleds[0];
    expect(sled.tow).toBeNull();
    // Loaded into the cat or flown, there is no sled on the snow.
    s.patient.carrier = 'snowcat';
    poses = poser.step(as(s), FRAME, 11, options());
    expect(poses.rescueSleds).toEqual([]);
    expect(poses.solid.patientSled).toBe(false);
  });

  it('hauls the tour\'s sled by hand to the snowmobile, then hitches it on its bars and tows it', () => {
    const poser = new VehiclePoser();
    const s = shift();
    s.tomas.state = 'transport';
    s.tour = { parkedSled: { pos: { x: 2600, y: 2000 }, name: 'the cat road' }, transport: { carrier: 'sled', hauling: true, pos: { x: 1960, y: 2000 }, facing: { x: 1, y: 0 }, outfit: 6 } };
    let time = run(poser, s, 1, (dt) => { s.tomas.pos.x += 40 * dt; });
    let poses = poser.poses;
    // On foot with the rope: no machine under him, the one he left still standing where it is.
    expect(poses.tomas).toBeNull();
    expect(poses.solid.tomas).toBe(false);
    expect(poses.lead).toMatchObject({ id: 'tomas-parked', x: 2600 });
    expect(poses.rescueSleds.length).toBe(1);
    let sled = poses.rescueSleds[0];
    expect(sled).toMatchObject({ id: 'tour', patient: { hat: 0xe5484d } });
    expect(sled.tow).toMatchObject({ kind: 'rope', z: TOW.hand });
    expect(sled.anchor).toEqual({ x: s.tomas.pos.x, y: s.tomas.pos.y });
    expect(s.tomas.pos.x - sled.x).toBeCloseTo(TOW.reach + TOW.rope, 1);
    expect(poses.solid.tourSled).toBe(true);

    // At the snowmobile: hitched and ridden.
    s.tour.transport!.hauling = false;
    s.tour.parkedSled = null;
    time = run(poser, s, 2, (dt) => { s.tomas.pos.x += 150 * dt; }, time);
    poses = poser.poses;
    expect(poses.tomas).toMatchObject({ id: 'tomas', rider: 'tomas', tow: true });
    expect(poses.tomas?.throttle).toBeGreaterThan(0.5);
    sled = poses.rescueSleds[0];
    const tomas = poses.tomas!;
    const hitch = snowmobileHitch(tomas, 0);
    expect(sled.tow).toMatchObject({ kind: 'bars' });
    expect(sled.tow?.x).toBeCloseTo(hitch.x, 6);
    expect(sled.tow?.y).toBeCloseTo(hitch.y, 6);
    expect(sled.tow?.z).toBeCloseTo(SNOWMOBILE.hitch.z, 6);
    // The bars hold its nose exactly their own length off the hitch: the sled is wholly behind the machine.
    expect(Math.hypot(hitch.x - sled.x, hitch.y - sled.y)).toBeCloseTo(TOW.bars, 6);
    expect(TOW.bars).toBe(RESCUE_SLED.nose.x + RESCUE_SLED.bars);
    expect(sled.x + RESCUE_SLED.nose.x).toBeLessThan(hitch.x - RESCUE_SLED.bars + 0.01);
    expect(sled.heading).toBeCloseTo(0, 2);

    // Round a bend it stays on its bars and swings in behind.
    s.tomas.facing = { x: 0, y: 1 };
    for (let i = 0; i < 180; i++) {
      s.tomas.pos.y += 150 * FRAME;
      time += FRAME;
      poses = poser.step(as(s), FRAME, time, options());
      const now = poses.rescueSleds[0];
      const at = snowmobileHitch(poses.tomas!, 0);
      expect(Math.hypot(at.x - now.x, at.y - now.y)).toBeCloseTo(TOW.bars, 6);
    }
    expect(poses.rescueSleds[0].heading).toBeCloseTo(Math.PI / 2, 1);

    // Handed to the snowcat or delivered, the sled is gone and his hitch is free.
    s.tour.transport!.carrier = 'delivered';
    s.tomas.state = 'traveling';
    poses = poser.step(as(s), FRAME, time + FRAME, options());
    expect(poses.rescueSleds).toEqual([]);
    expect(poses.tomas?.tow).toBe(false);
    expect(poses.solid.tourSled).toBe(false);
  });

  it('keeps a trailer where it lies while its rope is slack, and exactly on its bars', () => {
    const rope = new Trailer();
    rope.follow(100, 0, 60, 0, false);
    expect([rope.x, rope.y, rope.heading]).toEqual([40, 0, 0]);
    rope.follow(90, 0, 60, 0, false);
    expect(rope.x).toBe(40);
    rope.follow(120, 0, 60, 0, false);
    expect(rope.x).toBeCloseTo(60, 9);
    const bars = new Trailer();
    bars.follow(100, 0, 60, 0, true);
    bars.follow(90, 0, 60, 0, true);
    expect(bars.x).toBeCloseTo(30, 9);
    // Something that has jumped across the map is made fast afresh behind whoever has it.
    bars.follow(5000, 5000, 60, Math.PI / 2, true);
    expect(bars.x).toBeCloseTo(5000, 6);
    expect(bars.y).toBeCloseTo(4940, 6);
  });
});

describe('machines on the Dimensional Map', () => {
  const machines = (over: Partial<MapMachines> = {}): MapMachines => ({
    snowmobiles: [{ id: 'lead', x: 900, y: 1040, heading: 0.4, speed: 0, rider: 'lead' }],
    snowcats: [{ id: 'cat', x: 1500, y: 3000, heading: 0, speed: 0, operator: 'ines', lights: true }],
    rescueSleds: [{ id: 'patient', x: 700, y: 700, heading: 0, patient: {} }],
    scale: 1, time: 0, ...over,
  });

  it('has room in one buffer for every machine after the square its shadows are cut from', () => {
    expect(MAP_SHADOW_VERTICES).toBe(6);
    expect(MAP_MACHINE_SLOTS).toBe(MAX_SLEDS + MAX_SNOWCATS + 2 + MAX_AIRCRAFT);
    const map = new MapVehicles();
    map.stage(machines(), flat, 1.16, 1);
    const draws = [...map.draws].sort((a, b) => a.first - b.first);
    expect(draws.length).toBe(3);
    expect(draws[0].first).toBe(MAP_SHADOW_VERTICES);
    for (let i = 0; i < draws.length; i++) {
      expect(draws[i].machine.mesh.count).toBeLessThanOrEqual(draws[i].capacity);
      expect(draws[i].first + draws[i].capacity).toBeLessThanOrEqual(i + 1 < draws.length ? draws[i + 1].first : MAP_MACHINE_VERTICES);
    }
    expect(new Set(draws.map((d) => d.slot)).size).toBe(3);
    for (const name of ['uBase', 'uShadow', 'uPlane']) expect(VEHICLE_VERT).toContain(name);
    expect(VEHICLE_FRAG).toContain('uGlass');
  });

  it('stands each machine where it is on the mountain, on the map\'s own relief, at the size the map asks', () => {
    const height = (x: number, y: number): number => 500 + x * 0.1 - y * 0.05;
    const map = new MapVehicles();
    map.stage(machines({ scale: 3, catScale: 2.6 }), height, 1.16, 0.12);
    const cat = map.draws.find((d) => d.slot === MAX_SLEDS);
    const sled = map.draws.find((d) => d.slot === 0);
    expect(cat).toBeDefined();
    expect(sled).toBeDefined();
    if (!cat || !sled) return;
    expect(cat.x).toBeCloseTo(1500, 6);
    expect(cat.y).toBeCloseTo(3000, 6);
    expect(cat.scale).toBe(2.6);
    expect(cat.ground).toBeCloseTo(height(1500, 3000), 6);
    expect(sled.x).toBeCloseTo(900, 6);
    expect(sled.scale).toBe(3);
    expect(cat.shadow.length).toBeGreaterThan(SNOWCAT.length / 2);
    expect(cat.shadow.length).toBeGreaterThan(sled.shadow.length);

    // However large it is drawn it lies as the map's slope lies, with the map's taller relief: the cat heads east, up a rise of 0.1.
    for (const scale of [1, 2.6, 3.6]) {
      const one = new MapVehicles();
      for (let i = 0; i < 90; i++) one.stage(machines({ scale, time: i * FRAME }), height, 1.16, 0.12);
      const drawn = one.draws.find((d) => d.slot === MAX_SLEDS)?.machine as unknown as { pitch: number; plane: Float32Array };
      expect(drawn.pitch).toBeCloseTo(Math.atan(0.1 * 1.16), 2);
      expect(drawn.plane[0]).toBeCloseTo(0.1 * 1.16, 3);
    }
  });

  it('asks for the map to be drawn again only when a machine has changed', () => {
    const map = new MapVehicles();
    expect(map.stage(null, flat, 1.16, 0.2)).toBe('');
    const first = map.stage(machines({ time: 0 }), flat, 1.16, 0.2);
    expect(first).not.toBe('');
    // Standing still, with a beacon that the map holds steady: the same picture, frame after frame.
    for (let i = 1; i < 60; i++) expect(map.stage(machines({ time: i * FRAME }), flat, 1.16, 0.2)).toBe(first);
    const moved = machines({ time: 1 });
    (moved.snowcats as unknown as { x: number }[])[0].x += 4;
    const second = map.stage(moved, flat, 1.16, 0.2);
    expect(second).not.toBe(first);
    // Zoomed out, the figures grow: that is a new picture too.
    expect(map.stage({ ...moved, scale: 2, time: 1 + FRAME }, flat, 1.16, 0.2)).not.toBe(second);
    // Off the Dimensional Map there is nothing to draw, and nothing asked for.
    expect(map.stage(null, flat, 1.16, 0.2)).toBe('');
    expect(map.draws.length).toBe(0);
  });

  it('holds the machines still between updates for a renderer that cannot redraw every frame', () => {
    const map = new MapVehicles();
    const at = (x: number, time: number): MapMachines => machines({ snowcats: [{ id: 'cat', x, y: 3000, heading: 0, speed: 60, operator: 'ines' }], time });
    const first = map.stage(at(1500, 0), flat, 1.16, 0.2, 0.25);
    expect(map.stage(at(1506, 0.1), flat, 1.16, 0.2, 0.25)).toBe(first);
    expect(map.stage(at(1512, 0.2), flat, 1.16, 0.2, 0.25)).toBe(first);
    const next = map.stage(at(1518, 0.3), flat, 1.16, 0.2, 0.25);
    expect(next).not.toBe(first);
    expect(map.draws.find((d) => d.slot === MAX_SLEDS)?.x).toBeCloseTo(1518, 6);
  });

  it('draws the machines without their people while the map marks them with its own symbols, and coarser when small', () => {
    const manned = new MapVehicles();
    manned.stage(machines(), flat, 1.16, 1);
    const empty = new MapVehicles();
    empty.stage(machines({ unmanned: true }), flat, 1.16, 1);
    const count = (map: MapVehicles, slot: number): number => map.draws.find((d) => d.slot === slot)?.machine.mesh.count ?? 0;
    expect(count(empty, 0)).toBeLessThan(count(manned, 0));
    expect(count(empty, MAX_SLEDS)).toBeLessThan(count(manned, MAX_SLEDS));
    // Whoever is packaged in the sled is not a symbol: they stay.
    expect(count(empty, MAX_SLEDS + MAX_SNOWCATS)).toBe(count(manned, MAX_SLEDS + MAX_SNOWCATS));
    const small = new MapVehicles();
    small.stage(machines({ scale: 3 }), flat, 1.16, 0.1);
    expect(count(small, MAX_SLEDS)).toBeLessThan(count(manned, MAX_SLEDS) * 0.6);
    // The map never draws the cab's inside, whatever camera the field view is using.
    const inside = new MapVehicles();
    inside.stage(machines({ snowcats: [{ id: 'cat', x: 1500, y: 3000, heading: 0, speed: 0, operator: 'ines', lights: true, view: 'cab' }] }), flat, 1.16, 1);
    expect(count(inside, MAX_SLEDS)).toBe(count(manned, MAX_SLEDS));
  });

  it('keeps a towed sled clear of whatever pulls it as both are drawn larger', () => {
    const poser = new VehiclePoser();
    const s = shift();
    s.tomas.state = 'transport';
    s.tour = { parkedSled: null, transport: { carrier: 'sled', hauling: false, pos: { x: 1960, y: 2000 }, facing: { x: 1, y: 0 }, outfit: 1 } };
    run(poser, s, 1, (dt) => { s.tomas.pos.x += 120 * dt; });
    const poses = poser.poses;
    const tomas = poses.tomas!;
    const towed = poses.rescueSleds[0];
    for (const scale of [1, 3.6]) {
      const map = new MapVehicles();
      map.stage({ snowmobiles: poses.snowmobiles, rescueSleds: poses.rescueSleds, scale, time: 0 }, flat, 1.16, 0.1);
      const machine = map.draws.find((d) => d.machine.x * scale === tomas.x || Math.abs(d.x - tomas.x) < 1e-6);
      const sled = map.draws.find((d) => d.slot === MAX_SLEDS + MAX_SNOWCATS);
      expect(machine).toBeDefined();
      expect(sled).toBeDefined();
      if (!machine || !sled) continue;
      // The gap between them on the map is the life-size gap times the size they are drawn at.
      expect(tomas.x - sled.x).toBeCloseTo((tomas.x - towed.x) * scale, 4);
      expect(sled.y).toBeCloseTo(towed.y, 4);
      // Its bars still end on the machine's hitch, in the sled's own space.
      const mesh = sled.machine.mesh as unknown as { marks: { towEnd: Float64Array } };
      expect(mesh.marks.towEnd[0]).toBeCloseTo(TOW.bars, 3);
    }
  });
});
