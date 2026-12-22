// Titan Mountain's scripted shots for the follow camera: the boarding at the resort pad, the reveal on a top pad and
// lunch on the Après patio. Numbers only: nothing here needs a browser.
import { describe, expect, it } from 'vitest';
import { AIRCRAFT_CABIN } from '../src/game/chase/aircraft';
import { boardShot, craftPoint, lunchShot, revealShot } from '../src/game/chase/titan-shot';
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
    expect(cabin.eye[2] - craft.base).toBeGreaterThan(AIRCRAFT_CABIN.floor + 10);
    expect(cabin.eye[2] - craft.base).toBeLessThan(44);
    expect(Math.abs(side(cabin.eye))).toBeLessThan(16);
    const bench = craftPoint(craft, (AIRCRAFT_CABIN.bench.x0 + AIRCRAFT_CABIN.bench.x1) / 2, 0, AIRCRAFT_CABIN.bench.top + 6);
    expect(along(cabin.eye, cabin.forward, bench)).toBeGreaterThan(0.9);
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
