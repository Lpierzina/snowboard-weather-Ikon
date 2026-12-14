// The ride in to the Wild Mountain, as the follow camera shows it: the picture is carried, not shaken. The real flight
// is flown at sixty frames a second and the camera's own movement measured.
import { describe, expect, it } from 'vitest';
import { FLIGHT_EASE, FlightEase } from '../src/game/chase/flight-ease';
import { HELI_SHOT, HeliShot } from '../src/game/chase/heli-shot';
import { HeliDropSim, drawnCraft } from '../src/sim/heli-drop';
import { HELI_MOXIE_SEED } from '../src/sim/scenario';
import { terrainHeight } from '../src/sim/terrain-height';
import { WILD_TERRAIN } from '../src/sim/wild-mountain';
import { loadUp } from './moxie-hunt';

const F = 1 / 60;

interface Row { eye: number[]; craft: number[]; region: string; up: number; ahead: number }

function ride(): Row[] {
  const sim = new HeliDropSim(HELI_MOXIE_SEED);
  loadUp(sim);
  const ease = new FlightEase();
  const shot = new HeliShot();
  const rows: Row[] = [];
  let region = '';
  for (let t = 0; t < 400 && sim.hd.stage !== 'descent'; t += F) {
    sim.step(F);
    const hd = sim.hd;
    const flown = drawnCraft(hd.heli, hd.region);
    if (!flown) continue;
    if (hd.region !== region) { region = hd.region; ease.snap(); shot.snap(); }
    const ground = hd.region === 'wild' ? WILD_TERRAIN.terrainHeight : terrainHeight;
    const c = ease.step(F, flown, ground);
    shot.step({ dt: F, mode: 'exterior', x: c.x, y: c.y, heading: c.heading, agl: c.agl, ground, peak: null });
    const craft = [c.x, c.y, ground(c.x, c.y) + c.agl];
    const d = craft.map((v, k) => v - shot.eye[k]);
    const ahead = d[0] * shot.forward[0] + d[1] * shot.forward[1] + d[2] * shot.forward[2];
    rows.push({ eye: [...shot.eye], craft, region, up: (d[2] - ahead * shot.forward[2]) / ahead, ahead });
  }
  return rows;
}

describe('the camera on the helicopter ride', () => {
  const rows = ride();
  const same = (i: number): boolean => rows[i - 2].region === rows[i].region;
  const second = (pick: (r: Row) => number, i: number): number => Math.abs(pick(rows[i]) - 2 * pick(rows[i - 1]) + pick(rows[i - 2])) / (F * F);

  it('flies the whole ride in', () => {
    expect(rows.length).toBeGreaterThan(600);
    expect(new Set(rows.map((r) => r.region)).size).toBeGreaterThan(1);
  });

  it('is never kicked up or down: not at lift-off, not over a steep face, not at the landing', () => {
    let eye = 0;
    for (let i = 2; i < rows.length; i++) {
      if (!same(i)) continue;
      eye = Math.max(eye, second((r) => r.eye[2], i));
    }
    // Measured 80. Before the aircraft looked up its way and the camera's height was held softly: 3295 at lift-off
    // and 14064 over the steep face under the summit.
    expect(eye).toBeLessThan(160);
  });

  it('keeps the aircraft in the picture while its height is held softly', () => {
    for (const r of rows) {
      expect(r.ahead).toBeGreaterThan(40);
      expect(Math.abs(r.up)).toBeLessThan(0.75);
    }
  });

  it('is never left far behind the aircraft', () => {
    const most = HELI_SHOT.above * HELI_SHOT.slack * 2;
    let worst = 0;
    for (let i = 60; i < rows.length; i++) {
      if (rows[i - 60].region !== rows[i].region) continue;
      // Height of the eye over the aircraft stays within a band: it neither sinks to it nor is left hanging over it.
      const over = rows[i].eye[2] - rows[i].craft[2];
      worst = Math.max(worst, Math.abs(over - (rows[i - 60].eye[2] - rows[i - 60].craft[2])));
    }
    expect(worst).toBeLessThan(most);
  });
});

describe('the eased aircraft and a steep face', () => {
  it('starts up for a wall ahead of it rather than being thrown over it', () => {
    const wall = (x: number): number => (x < 1000 ? 0 : Math.min(150, (x - 1000) * 0.5));
    const ground = (x: number, _y: number): number => wall(x);
    const ease = new FlightEase();
    const agl = 120;
    let last = NaN;
    let rate = NaN;
    let jolt = 0;
    let early = false;
    for (let x = 0; x < 1500; x += 140 * F) {
      const c = ease.step(F, { x, y: 0, heading: 0, agl }, ground);
      const z = ground(c.x, c.y) + c.agl;
      // Never under its floor over the snow.
      expect(c.agl).toBeGreaterThan(agl * FLIGHT_EASE.floor - 1);
      if (c.x < 990 && z > agl + 12) early = true;
      if (!Number.isNaN(last)) {
        const r = (z - last) / F;
        if (!Number.isNaN(rate)) jolt = Math.max(jolt, Math.abs(r - rate) / F);
        rate = r;
      }
      last = z;
    }
    expect(early).toBe(true);
    expect(jolt).toBeLessThan(900);
  });
});
