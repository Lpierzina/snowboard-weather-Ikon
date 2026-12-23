// Heli-Drop's camera through the trip: from above on the pad, down behind the Lead once the group boards, with the
// aircraft in the flight (outside it, or in its cabin behind Kai), the wide shot of the whole Wild Mountain on the way in,
// and Third-Person Follow again on the snow. The pictures themselves are checked in the browser (scripts/heli-check.mjs);
// here the shot is checked against where things are.
import { describe, expect, it } from 'vitest';
import { heliShotOf } from '../src/app/camera';
import { AIRCRAFT_CABIN, aircraftLift, liningHalfWidth } from '../src/game/chase/aircraft';
import { CRAFT } from '../src/sim/craft';
import { HELI_SHOT, HeliShot } from '../src/game/chase/heli-shot';
import { dist } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { HELI_DROP_SEED } from '../src/sim/scenario';
import { LANDING_ZONES, WILD_TERRAIN } from '../src/sim/wild-mountain';
import { TITAN_PADS, titanTerrainHeight } from '../src/sim/titan-mountain';
import { DT, doChecklist, flyToRouteBoard, stepFor, waitForDescent } from './heli-drive';

const ground = WILD_TERRAIN.terrainHeight;
const PEAK = LANDING_ZONES['summit-lz'].pos;

/** Where a point lands in the picture: across and up from the middle, as tangents of the angle off the line of sight. */
function view(shot: HeliShot, x: number, y: number, z: number): { ahead: number; across: number; up: number } {
  const f = shot.forward;
  const e = shot.eye;
  // Right is forward × world up; the camera's up is right × forward.
  let rx = f[1], ry = -f[0];
  const rn = Math.hypot(rx, ry) || 1;
  rx /= rn; ry /= rn;
  const ux = ry * f[2] - 0 * f[1], uy = 0 * f[0] - rx * f[2], uz = rx * f[1] - ry * f[0];
  const dx = x - e[0], dy = y - e[1], dz = z - e[2];
  const ahead = dx * f[0] + dy * f[1] + dz * f[2];
  return { ahead, across: (dx * rx + dy * ry) / ahead, up: (dx * ux + dy * uy + dz * uz) / ahead };
}

describe('the trip’s camera stages', () => {
  it('pad, then boarding once Board is pressed, aboard for the flight, and the snow at the drop', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    const seen: string[] = [];
    const note = (): void => {
      const stage = heliShotOf(sim.hd);
      if (seen[seen.length - 1] !== stage) seen.push(stage);
    };
    note();
    expect(seen).toEqual(['pad']);
    doChecklist(sim);
    note();
    expect(seen).toEqual(['pad', 'boarding']);
    // The group walks to the door with the Lead last; the camera's stage is boarding until the Lead is in.
    stepFor(sim, 60, () => {
      note();
      return sim.hd.leadAboard;
    });
    expect(sim.hd.guests.every((g) => g.mode === 'seated')).toBe(true);
    flyToRouteBoard(sim, false);
    note();
    expect(sim.chooseRoute('glacier-bowl').ok).toBe(true);
    stepFor(sim, 120, () => {
      note();
      return sim.hd.stage === 'descent';
    });
    waitForDescent(sim);
    note();
    expect(seen).toEqual(['pad', 'boarding', 'aboard', 'snow']);
  });
});

describe('the camera with the helicopter', () => {
  it('outside: behind and above the aircraft, looking past it, and round behind its nose after a turn', () => {
    const shot = new HeliShot();
    const at = { x: 2200, y: 5200 };
    const input = { dt: 1 / 60, mode: 'exterior' as const, x: at.x, y: at.y, heading: -Math.PI / 2, agl: 220, ground, peak: null };
    shot.step(input);
    const az = ground(at.x, at.y) + 220 + HELI_SHOT.body;
    expect(shot.eye[1]).toBeGreaterThan(at.y + HELI_SHOT.back * 0.9);
    expect(shot.eye[2]).toBeGreaterThan(az);
    const craft = view(shot, at.x, at.y, az);
    expect(craft.ahead).toBeGreaterThan(HELI_SHOT.back * 0.9);
    expect(Math.abs(craft.across)).toBeLessThan(0.05);
    expect(Math.abs(craft.up)).toBeLessThan(Math.tan(shot.fov / 2) * 0.6);
    // A turn to the east: the camera eases round, not in one frame.
    shot.step({ ...input, heading: 0 });
    expect(Math.abs(shot.yaw - -Math.PI / 2)).toBeLessThan(0.1);
    for (let t = 0; t < 6; t += 1 / 60) shot.step({ ...input, heading: 0 });
    expect(Math.abs(shot.yaw)).toBeLessThan(0.02);
    expect(shot.eye[0]).toBeLessThan(at.x - HELI_SHOT.back * 0.9);
  });

  it('never in the snow, even low over a slope rising behind the aircraft', () => {
    const shot = new HeliShot();
    for (let y = 1500; y < 9000; y += 250) {
      for (const heading of [Math.PI / 2, -Math.PI / 2, 0, Math.PI]) {
        shot.snap();
        shot.step({ dt: 1 / 60, mode: 'exterior', x: 2200, y, heading, agl: 10, ground, peak: null });
        expect(shot.eye[2]).toBeGreaterThanOrEqual(ground(shot.eye[0], shot.eye[1]) + HELI_SHOT.clearance - 1e-6);
      }
    }
  });

  it('in the cabin: behind the front seats, inside its walls and under its roof, looking the way it flies and a little down over the dash', () => {
    const C = AIRCRAFT_CABIN;
    for (const [x, y, agl] of [[3000, 5000, 200], [2400, 7000, 0], [3900, 6000, 35]] as const) {
      for (const heading of [0.7, -2.4, Math.PI]) {
        const shot = new HeliShot();
        shot.step({ dt: 1 / 60, mode: 'cabin', x, y, heading, agl, ground, peak: PEAK });
        // In the aircraft's own axes: x toward the nose, y its left (the map's turned the other way), z up off its skids.
        const dx = shot.eye[0] - x;
        const dy = shot.eye[1] - y;
        const base = ground(x, y);
        const lift = aircraftLift(heading, (ox, oy) => ground(x + ox, y + oy) - base);
        const ahead = (dx * Math.cos(heading) + dy * Math.sin(heading)) / CRAFT.size;
        const left = (dx * Math.sin(heading) - dy * Math.cos(heading)) / CRAFT.size;
        const up = (shot.eye[2] - base - lift - agl) / CRAFT.size;
        // Between the bench and the pilot's seat, not in either.
        expect(ahead).toBeGreaterThan(C.bench.x1 + 10);
        expect(ahead).toBeLessThan(22);
        // A seated rider's eye: over the floor, under the roof, in from the walls.
        expect(up).toBeGreaterThan(C.floor + 15);
        expect(Math.abs(left)).toBeLessThan(liningHalfWidth(ahead, up) - 4);
        // The roof at least a head over it, there.
        expect(Math.abs(left)).toBeLessThan(liningHalfWidth(ahead, up + 4));
        // Clear of Kai's seat, on the far side of the console from him.
        expect(left).toBeLessThan(C.pilot.y - 6);
        expect(Math.atan2(shot.forward[1], shot.forward[0])).toBeCloseTo(heading, 6);
        expect(shot.forward[2]).toBeLessThan(-0.1);
        expect(shot.grand).toBe(0);
        // The dash is in the picture, low down, and the windscreen over it.
        const dash = (u: number, v: number, w: number) => {
          const c = Math.cos(heading);
          const s = Math.sin(heading);
          return view(shot, x + (c * u + s * v) * CRAFT.size, y + (s * u - c * v) * CRAFT.size, base + lift + agl + w * CRAFT.size);
        };
        const panel = dash(34, 0, 24);
        expect(panel.ahead).toBeGreaterThan(0);
        expect(panel.up).toBeLessThan(-0.2);
        expect(panel.up).toBeGreaterThan(-Math.tan(HELI_SHOT.cabin.fov / 2));
        expect(dash(50, 0, 36).up).toBeGreaterThan(panel.up);
      }
    }
  });

  it('coming in up the Wild Mountain’s valley: well back, the aircraft low in the picture and the summit in it above', () => {
    const shot = new HeliShot();
    const at = { x: 2700, y: 9650 };
    const input = { dt: 1 / 60, mode: 'exterior' as const, x: at.x, y: at.y, heading: Math.atan2(6000 - 9650, 3900 - 2700), agl: 220, ground, peak: PEAK };
    for (let t = 0; t < 1; t += 1 / 60) shot.step(input);
    expect(shot.grand).toBeGreaterThan(0.99);
    const az = ground(at.x, at.y) + 220 + HELI_SHOT.body;
    // Three times as far back as the usual shot, and well above it.
    expect(Math.hypot(shot.eye[0] - at.x, shot.eye[1] - at.y)).toBeGreaterThan(HELI_SHOT.back * 2.9);
    expect(shot.eye[2] - az).toBeGreaterThan(HELI_SHOT.above * 4);
    const half = Math.tan(shot.fov / 2);
    const craft = view(shot, at.x, at.y, az);
    const peak = view(shot, PEAK.x, PEAK.y, ground(PEAK.x, PEAK.y));
    expect(craft.up).toBeLessThan(0);
    expect(craft.up).toBeGreaterThan(-half);
    expect(peak.up).toBeGreaterThan(0);
    expect(peak.up).toBeLessThan(half);
    expect(Math.abs(peak.across)).toBeLessThan(0.05);
    // The summit is inside what the camera draws, and the haze lets the eye carry to it.
    expect(peak.ahead).toBeLessThan(shot.far);
    expect(shot.haze).toBeGreaterThan(2);
  });

  it('closes in on the aircraft as the summit comes near', () => {
    const shot = new HeliShot();
    const input = { dt: 1 / 60, mode: 'exterior' as const, x: 2300, y: 2000, heading: -Math.PI / 2, agl: 120, ground, peak: PEAK };
    for (let t = 0; t < 12; t += 1 / 60) shot.step(input);
    expect(shot.grand).toBeLessThan(0.01);
    expect(Math.hypot(shot.eye[0] - 2300, shot.eye[1] - 2000)).toBeLessThan(HELI_SHOT.back * 1.05);
    expect(shot.haze).toBeCloseTo(1, 2);
  });

  it('hovering over the summit for the route board: it swings round to look down the mountain at the lines', () => {
    const shot = new HeliShot();
    const at = { x: 2200, y: 1060 };
    const base = { dt: 1 / 60, mode: 'exterior' as const, x: at.x, y: at.y, heading: -2.4, agl: 120, ground, peak: PEAK };
    for (let t = 0; t < 2; t += 1 / 60) shot.step(base);
    // Facing the way it flew in, uphill.
    expect(shot.forward[1]).toBeLessThan(0);
    for (let t = 0; t < 8; t += 1 / 60) shot.step({ ...base, overlook: true });
    // Now down the fall line (south), from uphill of the aircraft and above it, tipped down onto the mountain.
    expect(shot.forward[1]).toBeGreaterThan(0.75);
    expect(shot.forward[2]).toBeLessThan(-0.2);
    expect(shot.eye[1]).toBeLessThan(at.y);
    const az = ground(at.x, at.y) + 120 + HELI_SHOT.body;
    const craft = view(shot, at.x, at.y, az);
    expect(craft.ahead).toBeGreaterThan(0);
    expect(Math.abs(craft.up)).toBeLessThan(Math.tan(shot.fov / 2));
    // The first of the lines down, a long way below, is in the picture too.
    const below = view(shot, 2200, 2400, ground(2200, 2400));
    expect(below.ahead).toBeGreaterThan(0);
    expect(Math.abs(below.up)).toBeLessThan(Math.tan(shot.fov / 2));
  });

  it('through the real flight in: the shot is wide at the valley, close at the summit, and never jumps on the way', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    doChecklist(sim);
    const shot = new HeliShot();
    let wildest = 0;
    let lastEye: number[] | null = null;
    let worstMove = 0;
    let region = sim.hd.heli.region;
    stepFor(sim, 400, () => {
      const hd = sim.hd;
      const h = hd.heli;
      if (h.region !== region) {
        // The cut between the mountains starts the shot afresh, as the scene does.
        region = h.region;
        shot.snap();
        lastEye = null;
      }
      if (!hd.leadAboard || h.region !== 'wild') return false;
      shot.step({ dt: DT, mode: 'exterior', x: h.pos.x, y: h.pos.y, heading: h.heading, agl: h.agl, ground, peak: hd.stage === 'flight-out' ? PEAK : null });
      wildest = Math.max(wildest, shot.grand);
      if (lastEye) worstMove = Math.max(worstMove, Math.hypot(shot.eye[0] - lastEye[0], shot.eye[1] - lastEye[1], shot.eye[2] - lastEye[2]));
      lastEye = [...shot.eye];
      expect(shot.eye[2]).toBeGreaterThanOrEqual(ground(shot.eye[0], shot.eye[1]) + HELI_SHOT.clearance - 1e-6);
      if (hd.dialogue) {
        sim.chooseDialogue('direct');
        sim.dismissExplanation();
      }
      return hd.routes.length > 0 && h.phase === 'hover';
    });
    expect(sim.hd.routes.length).toBeGreaterThan(0);
    expect(wildest).toBeGreaterThan(0.6);
    expect(shot.grand).toBeLessThan(0.05);
    expect(dist(sim.hd.heli.pos, PEAK)).toBeLessThan(400);
    // At most a few hundred units in a tenth of a second while the wide shot gives way: a camera move, not a cut.
    expect(worstMove).toBeLessThan(300);
  });

  it('flying in to a picked pad on Titan: round the aircraft as it flies, from the side to ahead and on round, clear of the snow', () => {
    const shot = new HeliShot();
    // Over the face below the summit pad, flying across it.
    const at = { x: TITAN_PADS['titan-summit-lz'].pos.x + 400, y: TITAN_PADS['titan-summit-lz'].pos.y + 500 };
    const heading = Math.PI / 2;
    const titanGround = titanTerrainHeight;
    const base = { dt: 1 / 60, mode: 'exterior' as const, x: at.x, y: at.y, heading, agl: 160, ground: titanGround, peak: null };
    for (let t = 0; t < 3; t += 1 / 60) shot.step(base);
    const az = titanGround(at.x, at.y) + 160 + HELI_SHOT.body;
    // Behind the nose, the usual shot, until the pad is picked.
    const bearing = () => Math.atan2(shot.eye[1] - at.y, shot.eye[0] - at.x);
    const behind = bearing();
    expect(Math.abs(Math.cos(behind - (heading + Math.PI)))).toBeGreaterThan(0.95);
    // Then round it: half a turn and more in a dozen seconds, the camera never jumping between frames, looking at it
    // the whole way round, out at the radius and never in the snow.
    let turned = 0;
    let last = behind;
    let prev = [...shot.eye];
    for (let t = 0; t < 12; t += 1 / 60) {
      shot.step({ ...base, orbit: true });
      const b = bearing();
      turned += Math.atan2(Math.sin(b - last), Math.cos(b - last));
      last = b;
      expect(Math.hypot(shot.eye[0] - prev[0], shot.eye[1] - prev[1], shot.eye[2] - prev[2])).toBeLessThan(12);
      prev = [...shot.eye];
      expect(shot.eye[2]).toBeGreaterThanOrEqual(titanGround(shot.eye[0], shot.eye[1]) + HELI_SHOT.clearance - 1e-6);
      if (t > 3) {
        const craft = view(shot, at.x, at.y, az);
        expect(craft.ahead).toBeGreaterThan(HELI_SHOT.orbit.radius * 0.8);
        expect(Math.abs(craft.across)).toBeLessThan(0.05);
        expect(Math.abs(craft.up)).toBeLessThan(Math.tan(shot.fov / 2) * 0.6);
      }
    }
    expect(Math.abs(turned)).toBeGreaterThan(Math.PI);
    // Set down: it eases back round behind the nose.
    for (let t = 0; t < 8; t += 1 / 60) shot.step(base);
    expect(shot.round).toBe(0);
    expect(Math.abs(Math.cos(bearing() - (heading + Math.PI)))).toBeGreaterThan(0.95);
    // Fewer things moving: the same flight goes round slower.
    const calm = new HeliShot();
    const brisk = new HeliShot();
    for (let t = 0; t < 3; t += 1 / 60) { calm.step(base); brisk.step(base); }
    for (let t = 0; t < 6; t += 1 / 60) { calm.step({ ...base, orbit: true, reduced: true }); brisk.step({ ...base, orbit: true }); }
    const swept = (s: HeliShot) => Math.abs(Math.atan2(Math.sin(s.spin - (heading)), Math.cos(s.spin - heading)));
    expect(swept(calm)).toBeLessThan(swept(brisk));
  });
});
