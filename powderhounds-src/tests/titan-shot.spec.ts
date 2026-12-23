// Titan Mountain's scripted shots for the follow camera: the boarding at the resort pad, the reveal on a top pad and
// lunch on the Après patio. Numbers only: nothing here needs a browser.
import { describe, expect, it } from 'vitest';
import { AIRCRAFT_CABIN, cabinScale, cabinSection, liningHalfWidth } from '../src/game/chase/aircraft';
import { DOG_VERTEX, DogMesh } from '../src/game/chase/dog';
import { FIGURE } from '../src/game/figure-scale';
import { boardShot, craftLocal, craftPoint, lunchShot, revealShot } from '../src/game/chase/titan-shot';
import { withRegion } from '../src/sim/region';
import { TITAN_APRES, TITAN_BUILDINGS, TITAN_PADS, TITAN_TERRAIN, apresDeckTop, inTitanBuilding, titanTerrainHeight } from '../src/sim/titan-mountain';

const flat = (): number => 100;
const craft = { x: 2200, y: 4380, heading: 0.4, base: 100 };
const along = (eye: number[], forward: number[], to: number[]): number => {
  const d = [to[0] - eye[0], to[1] - eye[1], to[2] - eye[2]];
  const n = Math.hypot(d[0], d[1], d[2]);
  return (d[0] * forward[0] + d[1] * forward[1] + d[2] * forward[2]) / n;
};

describe('Titan Mountain’s scenes on camera', () => {
  it('films the boarding by the basket on the left, at the door, and from inside the cabin looking at the bench', () => {
    const basket = craftPoint(craft, AIRCRAFT_CABIN.basket.x, AIRCRAFT_CABIN.basket.y, 8);
    const gear = boardShot('gear', 0.5, craft, flat, false);
    // Out on the left of the aircraft, the door's side, and the basket in front of the lens.
    const side = (p: number[]): number => (p[0] - craft.x) * Math.sin(craft.heading) - (p[1] - craft.y) * Math.cos(craft.heading);
    expect(side(gear.eye)).toBeGreaterThan(60);
    expect(along(gear.eye, gear.forward, basket)).toBeGreaterThan(0.9);
    const door = boardShot('door', 0.5, craft, flat, false);
    expect(side(door.eye)).toBeGreaterThan(60);
    // Inside: under the roof, over the floor, and the bench ahead.
    const cabin = boardShot('cabin', 0.5, craft, flat, false);
    const inside = craftLocal(craft, cabin.eye[0], cabin.eye[1], cabin.eye[2] - craft.base);
    expect(inside.z).toBeGreaterThan(AIRCRAFT_CABIN.floor + 10);
    expect(inside.z).toBeLessThan(44);
    expect(Math.abs(inside.y)).toBeLessThan(16);
    const bench = craftPoint(craft, (AIRCRAFT_CABIN.bench.x0 + AIRCRAFT_CABIN.bench.x1) / 2, 0, AIRCRAFT_CABIN.bench.top + 6);
    expect(along(cabin.eye, cabin.forward, bench)).toBeGreaterThan(0.9);
  });

  it('films the cabin from well in from its walls, roof and floor, so the lens never cuts one away at the edge of the picture', () => {
    // Into the aircraft's own axes and units: x to the nose, y to its left, z up from the skids.
    const local = (p: number[]) => craftLocal(craft, p[0], p[1], p[2] - craft.base);
    // How far a point is from the lining's twelve faces round the cabin, across it where it is.
    const clear = (x: number, y: number, z: number): number => {
      const [hw, hh, mid] = cabinSection(x);
      const s = AIRCRAFT_CABIN.lining.scale;
      let near = Infinity;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const b = ((k + 1) / 12) * Math.PI * 2;
        const p = [hw * s * Math.cos(a), mid + hh * s * Math.sin(a)];
        const q = [hw * s * Math.cos(b), mid + hh * s * Math.sin(b)];
        const d = [q[0] - p[0], q[1] - p[1]];
        const t = Math.max(0, Math.min(1, ((y - p[0]) * d[0] + (z - p[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1])));
        near = Math.min(near, Math.hypot(y - p[0] - d[0] * t, z - p[1] - d[1] * t));
      }
      return near;
    };
    // The lens's near plane is 4 world units out; a wall nearer than that would be cut away and the snow seen through it.
    const room = 5;
    for (let k = 0; k <= 1.0001; k += 0.05) {
      const eye = local(boardShot('cabin', k, craft, flat, false).eye);
      expect(Math.abs(eye.y), `at ${k.toFixed(2)}: ${JSON.stringify(eye)}`).toBeLessThan(liningHalfWidth(eye.x, eye.z));
      expect(clear(eye.x, eye.y, eye.z), `at ${k.toFixed(2)}: ${JSON.stringify(eye)}`).toBeGreaterThan(room);
      expect(eye.z - room).toBeGreaterThan(AIRCRAFT_CABIN.floor);
      expect(eye.x + room).toBeLessThan(AIRCRAFT_CABIN.lining.x1);
      expect(eye.x - room).toBeGreaterThan(AIRCRAFT_CABIN.bench.x1);
    }
  });

  it('on the top pad goes from behind the Lead out over the fall line and back up the face, clear of the snow, and ends behind the Lead again', () => {
    withRegion(TITAN_TERRAIN, () => {
      const pad = TITAN_PADS['glacier-col-lz'].pos;
      const lead = { x: pad.x + 10, y: pad.y + 20 };
      const fall = Math.PI / 2;
      const ground = (x: number, y: number): number => titanTerrainHeight(x, y);
      let farthest = 0;
      let lookedUp = false;
      for (let k = 0; k <= 1.0001; k += 0.02) {
        const shot = revealShot(k, pad, lead, fall, ground, false);
        expect(shot.eye[2]).toBeGreaterThanOrEqual(ground(shot.eye[0], shot.eye[1]) + 13.9);
        farthest = Math.max(farthest, Math.hypot(shot.eye[0] - pad.x, shot.eye[1] - pad.y));
        // Out below the pad, looking back up toward it.
        if ((shot.eye[1] - pad.y) > 200 && shot.forward[1] < 0) lookedUp = true;
      }
      expect(farthest).toBeGreaterThan(400);
      expect(lookedUp).toBe(true);
      for (const k of [0, 1]) {
        const shot = revealShot(k, pad, lead, fall, ground, false);
        // Behind the Lead (up the fall line from them), close, looking down it.
        expect(shot.eye[1]).toBeLessThan(lead.y);
        expect(Math.hypot(shot.eye[0] - lead.x, shot.eye[1] - lead.y)).toBeLessThan(90);
        expect(shot.forward[1]).toBeGreaterThan(0.5);
      }
    });
  });

  it('at lunch looks across the patio at the table, from over the deck', () => {
    const shot = lunchShot(0.5, TITAN_APRES.table, 300, false);
    expect(shot.eye[2]).toBeGreaterThan(300);
    expect(along(shot.eye, shot.forward, [TITAN_APRES.table.x, TITAN_APRES.table.y, 310])).toBeGreaterThan(0.98);
  });

  it('puts the Après Restaurant & Bar on the lodge’s level ground, solid, with its patio deck over the snow in front', () => {
    const apres = TITAN_BUILDINGS.find((b) => b.id === 'apres')!;
    expect(apres.name).toBe('Après Restaurant & Bar');
    expect(inTitanBuilding(apres.pos)?.id).toBe('apres');
    const d = TITAN_APRES.deck;
    // The deck is in front of its south wall, and the table, the seats and the steps are on it or at its edge.
    expect(d.minY).toBeGreaterThanOrEqual(apres.pos.y + apres.d / 2 - 1);
    for (const p of [TITAN_APRES.table, TITAN_APRES.seats.lead, TITAN_APRES.seats.tomas, TITAN_APRES.dog]) {
      expect(p.x).toBeGreaterThan(d.minX);
      expect(p.x).toBeLessThan(d.maxX);
      expect(p.y).toBeGreaterThan(d.minY);
      expect(p.y).toBeLessThan(d.maxY);
      expect(inTitanBuilding(p)).toBeNull();
    }
    withRegion(TITAN_TERRAIN, () => {
      const top = apresDeckTop((x, y) => titanTerrainHeight(x, y));
      for (const [x, y] of [[d.minX, d.minY], [d.maxX, d.maxY], [TITAN_APRES.table.x, TITAN_APRES.table.y]]) expect(top).toBeGreaterThanOrEqual(titanTerrainHeight(x, y) + d.h - 1e-6);
    });
  });
});

describe('Moxie in the cabin', () => {
  it('lies on the floor between the two places, every part of her inside the cabin and clear of the bench, their boots and the pilot’s seat', () => {
    const C = AIRCRAFT_CABIN;
    const mesh = new DogMesh();
    // Built a few times over, so the pose has settled; at her size as the cabin measures it, in its own units.
    for (let i = 0; i < 90; i++) {
      mesh.build({ gait: C.dog.gait, phase: 0, speed: 0, jump: 0, rise: 0, time: i / 30, heading: C.dog.heading, reduced: false, ground: () => 0, scale: cabinScale(FIGURE.follow * FIGURE.dog), trick: null, ears: 0, ride: null });
    }
    expect(mesh.count).toBeGreaterThan(500);
    let tail = Infinity;
    let nose = -Infinity;
    for (let i = 0; i < mesh.count; i++) {
      const at = i * DOG_VERTEX;
      // The mesh is built turned on the map; the cabin's own +y is the aircraft's left, the map's turned the other way.
      const x = C.dog.x + mesh.data[at];
      const y = C.dog.y - mesh.data[at + 1];
      const z = mesh.data[at + 2];
      tail = Math.min(tail, x);
      nose = Math.max(nose, x);
      // Inside the cabin's floor, side to side, and in from its walls: nothing of her through the lining.
      expect(Math.abs(y)).toBeLessThan(C.room.y);
      expect(Math.abs(y), `at ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(liningHalfWidth(x, C.floor + Math.max(0, z)) - 0.3);
      // In front of the bench, not in it.
      expect(x).toBeGreaterThan(C.bench.x1);
      // Clear of the pilot's seat, and of the console between the front seats.
      expect(x < C.room.pilot.x || y < C.room.pilot.y).toBe(true);
      expect(x < C.room.console.x || Math.abs(y) > C.room.console.y || C.floor + z > C.room.console.z).toBe(true);
      // Clear of the Lead's boots and Tomas's: their places, out to the front edge of where their feet are.
      if (x < C.room.boots && z < 12) for (const place of [C.lead, C.tomas]) expect(Math.abs(y - place)).toBeGreaterThan(3.2);
    }
    // And she is all there: tail to nose, longer than the cabin is wide.
    expect(nose - tail).toBeGreaterThan(C.room.y * 2 - 4);
  });
});
