// Skiers and snowboarders on the hill. The painted mountain and the riders read
// the same resort data, so these checks run against the real scenery props.

import { describe, expect, it } from 'vitest';
import { buildScenery } from '../src/game/art/scenery';
import type { Vec } from '../src/sim/geometry';
import { dist } from '../src/sim/geometry';
import { CARVE, GUEST_COUNT, riderLine } from '../src/sim/guests';
import { MissionSim } from '../src/sim/mission';
import type { ManagedZoneId } from '../src/sim/resort';
import { ITINERARIES, PLAY_BOUNDS, inBuilding, inRock, treelineY, zoneAt, openSnow } from '../src/sim/resort';
import type { GuestState } from '../src/sim/types';

const HZ = 30;
const props = buildScenery();

interface Sample {
  id: number;
  kind: GuestState['kind'];
  pos: Vec;
  facing: Vec;
  lean: number;
  carve: number;
  edge: number;
  state: GuestState['state'];
  stage: string;
}

/** Open the mountain, optionally with some zones roped off, and record every rider every frame. */
function ride(seed: string, seconds: number, close: ManagedZoneId[] = []): { sim: MissionSim; frames: Sample[][]; turnedBack: Set<number>; closedAt: number } {
  const sim = new MissionSim(seed);
  sim.decideSnowcat(false);
  sim.headOut();
  const brains = (sim as unknown as { guestBrains: { stage: string; travelled: number; itinerary: { zoneId: string | null } }[] }).guestBrains;
  let closedAt = -1;
  const turnedBack = new Set<number>();
  const frames: Sample[][] = [];
  for (let i = 0; i < seconds * HZ; i++) {
    // The ropes go up while somebody is already on the spur to Glades Gate.
    if (close.length > 0 && closedAt < 0 && brains.some((b) => b.stage === 'approach' && b.itinerary.zoneId === 'spruce-glades' && b.travelled > 400)) {
      for (const id of close) expect(sim.closeZone(id).ok, `close ${id}`).toBe(true);
      closedAt = i;
    }
    sim.step(1 / HZ);
    brains.forEach((b, k) => b.stage === 'bypass' && turnedBack.add(k));
    frames.push(sim.state.guests.map((g, k) => ({ stage: brains[k].stage, id: g.id, kind: g.kind, pos: { ...g.pos }, facing: { ...g.facing }, lean: g.lean, carve: g.carve, edge: g.edge, state: g.state })));
  }
  return { sim, frames, turnedBack, closedAt };
}

const onSnow = (s: Sample): boolean => s.state === 'skiing' || s.state === 'waiting' || s.state === 'held' || s.state === 'shaken';

describe('riders on the mountain', () => {
  const open = ride('STORMLINE-0412', 185);
  const roped = ride('CLEARING-0907', 185, ['north-bowl', 'kestrel-chutes', 'spruce-glades']);

  it('puts both skiers and snowboarders on the same runs', () => {
    const guests = open.sim.state.guests;
    expect(guests).toHaveLength(GUEST_COUNT);
    expect(guests.filter((g) => g.kind === 'ski').length).toBe(6);
    expect(guests.filter((g) => g.kind === 'board').length).toBe(6);
    for (const kind of ['ski', 'board'] as const) {
      const zones = new Set<string>();
      for (const frame of open.frames) for (const s of frame) if (s.kind === kind && s.state === 'skiing') zones.add(zoneAt(s.pos)?.id ?? 'piste');
      expect(zones.has('piste')).toBe(true);
      expect(zones.size).toBeGreaterThanOrEqual(3);
    }
  });

  it('keeps every rider on the ground the map says is there', () => {
    for (const run of [open, roped]) {
      for (const frame of run.frames) {
        for (const s of frame) {
          if (!onSnow(s)) continue;
          expect(inRock(s.pos), `rock at ${Math.round(s.pos.x)},${Math.round(s.pos.y)}`).toBe(false);
          expect(inBuilding(s.pos, 8), `building at ${Math.round(s.pos.x)},${Math.round(s.pos.y)}`).toBe(false);
          expect(s.pos.x > PLAY_BOUNDS.minX && s.pos.x < PLAY_BOUNDS.maxX && s.pos.y > PLAY_BOUNDS.minY && s.pos.y < PLAY_BOUNDS.maxY).toBe(true);
        }
      }
    }
  });

  it('never carves through a tree, a rock or the krummholz the scenery actually planted', () => {
    let nearest = Infinity;
    for (const run of [open, roped]) {
      for (let f = 0; f < run.frames.length; f += 2) {
        for (const s of run.frames[f]) {
          if (!onSnow(s)) continue;
          for (const prop of props) {
            if (Math.abs(prop.pos.x - s.pos.x) > 40 || Math.abs(prop.pos.y - s.pos.y) > 40) continue;
            nearest = Math.min(nearest, dist(prop.pos, s.pos));
          }
        }
      }
    }
    expect(nearest).toBeGreaterThan(24);
  });

  it('stays on cleared snow below the Spruce Line', () => {
    for (const run of [open, roped]) {
      for (const frame of run.frames) {
        for (const s of frame) {
          if (s.state !== 'skiing' || s.pos.y < treelineY(s.pos.x)) continue;
          expect(openSnow(s.pos, 12), `timber at ${Math.round(s.pos.x)},${Math.round(s.pos.y)}`).toBe(true);
        }
      }
    }
  });

  it('never crosses closed terrain: a roped gate turns riders round, and the gully stays empty', () => {
    for (const frame of open.frames) for (const s of frame) if (onSnow(s)) expect(zoneAt(s.pos)?.id).not.toBe('hourglass');
    // Anyone already through a gate when the rope went up rides out; nobody new goes in.
    const committed = new Set<number>();
    expect(roped.closedAt).toBeGreaterThan(0);
    roped.frames[roped.closedAt].forEach((s) => s.state === 'skiing' && s.stage === 'descent' && committed.add(s.id));
    for (let f = roped.closedAt + 1; f < roped.frames.length; f++) {
      for (const s of roped.frames[f]) {
        if (!onSnow(s)) continue;
        if (s.stage !== 'descent') committed.delete(s.id);
        if (zoneAt(s.pos)) expect(committed.has(s.id), `rider ${s.id} entered ${zoneAt(s.pos)?.id} after it closed`).toBe(true);
      }
    }
    const last = roped.frames[roped.frames.length - 1];
    for (const s of last) if (onSnow(s)) expect(zoneAt(s.pos)).toBeNull();
    expect(roped.turnedBack.size).toBeGreaterThan(0);
  });

  it('moves smoothly: no teleporting between lines, no spinning on the spot', () => {
    for (const run of [open, roped]) {
      for (let f = 1; f < run.frames.length; f++) {
        for (let k = 0; k < GUEST_COUNT; k++) {
          const a = run.frames[f - 1][k];
          const b = run.frames[f][k];
          if (b.state !== 'skiing' || a.state === 'lift') continue;
          const speed = dist(a.pos, b.pos) * HZ;
          expect(speed, `rider ${k} ${a.state}/${a.stage} → ${b.state}/${b.stage} at frame ${f}, from ${JSON.stringify(a.pos)} to ${JSON.stringify(b.pos)}`).toBeLessThan(340);
          if (a.state !== 'skiing') continue;
          const turn = Math.acos(Math.max(-1, Math.min(1, a.facing.x * b.facing.x + a.facing.y * b.facing.y))) * HZ;
          expect(turn).toBeLessThanOrEqual(CARVE.turnRate + 1e-6);
          // Heading follows travel, so a rider is always moving when they turn.
          if (turn > 1) expect(speed).toBeGreaterThan(40);
        }
      }
    }
  });

  it('links S-turns: skiers tighter and quicker, snowboarders wider with a longer arc', () => {
    // Distance travelled between successive edge changes, and how far the line swings, per kind.
    const spacing: Record<'ski' | 'board', number[]> = { ski: [], board: [] };
    const swing: Record<'ski' | 'board', number[]> = { ski: [], board: [] };
    for (let k = 0; k < GUEST_COUNT; k++) {
      let since = 0;
      let last = open.frames[0][k].edge;
      let peak = 0;
      for (let f = 1; f < open.frames.length; f++) {
        const a = open.frames[f - 1][k];
        const b = open.frames[f][k];
        if (b.state !== 'skiing' || a.state !== 'skiing') {
          since = 0;
          last = b.edge;
          continue;
        }
        since += dist(a.pos, b.pos);
        peak = Math.max(peak, Math.abs(b.lean));
        if (b.edge !== last) {
          if (b.carve > 0.95 && since > 60) {
            spacing[b.kind].push(since);
            swing[b.kind].push(peak);
          }
          since = 0;
          peak = 0;
          last = b.edge;
        }
      }
    }
    const mean = (v: number[]): number => v.reduce((s, x) => s + x, 0) / v.length;
    expect(spacing.ski.length).toBeGreaterThan(40);
    expect(spacing.board.length).toBeGreaterThan(25);
    expect(mean(spacing.board)).toBeGreaterThan(mean(spacing.ski) * 1.25);
    expect(CARVE.board.amplitude[0]).toBeGreaterThan(CARVE.ski.amplitude[1]);
    expect(CARVE.board.wavelength[0]).toBeGreaterThan(CARVE.ski.wavelength[1]);
    expect(mean(swing.ski)).toBeGreaterThan(0.9);
    expect(mean(swing.board)).toBeGreaterThan(0.9);
  });

  it('leans into each turn and stands straight at the edge change', () => {
    const brains = (open.sim as unknown as { guestBrains: unknown[] }).guestBrains;
    expect(brains).toHaveLength(GUEST_COUNT);
    let crossings = 0;
    let bites = 0;
    for (let k = 0; k < GUEST_COUNT; k++) {
      for (let f = 1; f < open.frames.length; f++) {
        const a = open.frames[f - 1][k];
        const b = open.frames[f][k];
        if (a.state !== 'skiing' || b.state !== 'skiing') continue;
        expect(Math.abs(b.lean)).toBeLessThanOrEqual(1);
        // The lean passes through upright between turns: it never flips from one side to the other in a frame.
        expect(Math.abs(b.lean - a.lean)).toBeLessThan(0.2);
        if (Math.sign(a.lean) !== Math.sign(b.lean) && b.carve > 0.5) crossings++;
        if (b.edge > a.edge) {
          bites++;
          // The puff comes as the new edge bites: just past upright, not at the apex.
          expect(Math.abs(b.lean)).toBeGreaterThan(0.1);
          expect(Math.abs(b.lean)).toBeLessThan(0.6);
        }
      }
    }
    expect(crossings).toBeGreaterThan(200);
    expect(bites).toBeGreaterThan(200);
  });

  it('leans toward the inside of the turn the path is actually making', () => {
    let agree = 0;
    let total = 0;
    for (let k = 0; k < GUEST_COUNT; k++) {
      for (let f = 6; f < open.frames.length; f++) {
        const a = open.frames[f - 6][k];
        const b = open.frames[f][k];
        if (a.state !== 'skiing' || b.state !== 'skiing' || Math.abs(b.lean) < 0.7 || b.carve < 0.95) continue;
        // Cross product of successive headings: positive is a turn to the rider's right in screen space.
        const turning = a.facing.x * b.facing.y - a.facing.y * b.facing.x;
        if (Math.abs(turning) < 0.02) continue;
        total++;
        if (Math.sign(turning) === Math.sign(b.lean)) agree++;
      }
    }
    expect(total).toBeGreaterThan(500);
    expect(agree / total).toBeGreaterThan(0.95);
  });

  it('varies speed, turn spacing and line so a group does not move in step', () => {
    const brains = (open.sim as unknown as { guestBrains: { speed: number; wavelength: number; amplitude: number; bias: number; phase: number }[] }).guestBrains;
    for (const key of ['speed', 'wavelength', 'amplitude', 'bias'] as const) {
      const values = brains.map((b) => Math.round(b[key] * 10000));
      expect(new Set(values).size, key).toBe(GUEST_COUNT);
    }
    // No two riders hold the same lean for any stretch of the shift.
    for (let a = 0; a < GUEST_COUNT; a++) {
      for (let b = a + 1; b < GUEST_COUNT; b++) {
        let together = 0;
        let both = 0;
        for (const frame of open.frames) {
          if (frame[a].state !== 'skiing' || frame[b].state !== 'skiing' || frame[a].carve < 0.9 || frame[b].carve < 0.9) continue;
          both++;
          if (Math.abs(frame[a].lean - frame[b].lean) < 0.08) together++;
        }
        if (both > 300) expect(together / both, `riders ${a} and ${b}`).toBeLessThan(0.35);
      }
    }
  });

  it('reproduces the same traffic from the same seed', () => {
    const again = ride('STORMLINE-0412', 60);
    for (const f of [0, 450, 900, 1799]) expect(again.frames[f]).toEqual(open.frames[f]);
    const other = ride('SOME-OTHER-SEED', 60);
    expect(other.frames[1799]).not.toEqual(open.frames[1799]);
  });

  it('builds every line from the resort: centre lines clear of buildings and rock, with room measured either side', () => {
    for (const it of ITINERARIES) {
      for (const stage of ['approach', 'descent', 'bypass'] as const) {
        if (it[stage].length < 2) continue;
        const line = riderLine(it, stage);
        expect(line.points.length).toBeGreaterThan(5);
        line.points.forEach((p, i) => {
          expect(inRock(p)).toBe(false);
          expect(inBuilding(p, 12), `${it.id}/${stage} at ${Math.round(p.x)},${Math.round(p.y)}`).toBe(false);
          expect(line.left[i]).toBeLessThanOrEqual(CARVE.maxHalfWidth);
          expect(line.right[i]).toBeLessThanOrEqual(CARVE.maxHalfWidth);
          if (i > 0) expect(Math.abs(line.left[i] - line.left[i - 1])).toBeLessThanOrEqual(3 + 1e-9);
        });
      }
    }
  });
});
