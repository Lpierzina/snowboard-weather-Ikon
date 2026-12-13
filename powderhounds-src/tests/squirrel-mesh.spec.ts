// The squirrels of Moxie's day off are solid in the follow camera: a mesh for each coat and each pose, built once,
// and set down in the batch the riders are drawn from, facing the way the squirrel faces.
import { describe, expect, it } from 'vitest';
import { FIGURE_MAX_VERTICES, FIGURE_VERTEX, FigureBatch } from '../src/game/chase/rider-mesh';
import { SQUIRREL_COATS, SQUIRREL_VERTEX, squirrelBounds, squirrelMesh, type SquirrelStance } from '../src/game/chase/squirrel-mesh';
import { SOLID_SQUIRRELS } from '../src/game/hunt-view';
import type { SquirrelKind } from '../src/sim/squirrels';

const KINDS: SquirrelKind[] = ['white', 'gray', 'brown'];
const STANCES: SquirrelStance[] = ['sit', 'run', 'nose', 'climb'];
const hex = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

describe('a solid squirrel', () => {
  it('is built for every coat in every pose, as lit triangles in the layout the riders use', () => {
    expect(SQUIRREL_VERTEX).toBe(9);
    expect(SQUIRREL_VERTEX).toBe(FIGURE_VERTEX);
    for (const kind of KINDS) for (const stance of STANCES) for (const phase of [0, 0.3, 0.5, 0.8]) {
      const mesh = squirrelMesh(kind, { stance, phase, flick: 0.5 });
      const label = `${kind} ${stance} ${phase}`;
      expect(mesh.count, label).toBeGreaterThan(900);
      expect(mesh.count % 3, label).toBe(0);
      expect(mesh.data.length, label).toBe(mesh.count * SQUIRREL_VERTEX);
      for (let i = 0; i < mesh.count; i++) {
        const o = i * SQUIRREL_VERTEX;
        const n = Math.hypot(mesh.data[o + 3], mesh.data[o + 4], mesh.data[o + 5]);
        if (n < 0.9 || n > 1.1) throw new Error(`${label}: a normal of length ${n} at vertex ${i}`);
        for (let c = 6; c < 9; c++) if (!(mesh.data[o + c] >= 0 && mesh.data[o + c] <= 1)) throw new Error(`${label}: a colour of ${mesh.data[o + c]}`);
        for (let c = 0; c < 3; c++) if (!Number.isFinite(mesh.data[o + c])) throw new Error(`${label}: a vertex is nowhere`);
      }
    }
  });

  it('is the size its painted figure is: thirty or so long, on its feet, the same either side', () => {
    for (const kind of KINDS) {
      const sit = squirrelBounds(squirrelMesh(kind, { stance: 'sit', phase: 0, flick: 0.5 }));
      const gathered = squirrelBounds(squirrelMesh(kind, { stance: 'run', phase: 0, flick: 0.5 }));
      const stretched = squirrelBounds(squirrelMesh(kind, { stance: 'run', phase: 0.5, flick: 0.5 }));
      const nose = squirrelBounds(squirrelMesh(kind, { stance: 'nose', phase: 0, flick: 0.5 }));
      for (const b of [sit, gathered, stretched, nose]) {
        // Its feet on the snow (in the air at the top of a bound, a little way into the snow with its nose down).
        expect(b.min[2]).toBeGreaterThan(-1.2);
        expect(b.min[2]).toBeLessThan(2);
        expect(b.max[1]).toBeCloseTo(-b.min[1], 4);
        expect(b.max[1]).toBeLessThan(6);
        expect(b.max[0]).toBeGreaterThan(6);
      }
      // Sat up it is taller than long; running it is longer than tall, and longest stretched out.
      expect(sit.max[2]).toBeGreaterThan(sit.max[0] - sit.min[0]);
      const long = (b: typeof sit): number => b.max[0] - b.min[0];
      expect(long(gathered)).toBeGreaterThan(24);
      expect(long(stretched)).toBeGreaterThan(long(gathered) + 4);
      expect(long(stretched)).toBeLessThan(42);
      expect(stretched.max[2]).toBeLessThan(gathered.max[2]);
    }
  });

  it('climbs stood on end, its belly to the trunk and its head up', () => {
    for (const kind of KINDS) for (const phase of [0, 0.5]) {
      const climb = squirrelMesh(kind, { stance: 'climb', phase, flick: 0.5 });
      const b = squirrelBounds(climb);
      // All of it on the near side of where it is put (the bark), and taller than it is deep.
      expect(b.max[0]).toBeLessThan(0.5);
      expect(b.min[0]).toBeLessThan(-9);
      expect(b.max[2] - b.min[2]).toBeGreaterThan((b.max[0] - b.min[0]) * 1.8);
      // The nose is the dark point furthest along a running squirrel: here it is the highest thing but the ears.
      let top = -Infinity;
      for (let i = 0; i < climb.count; i++) {
        const o = i * SQUIRREL_VERTEX;
        const dark = climb.data[o + 6] < 0.2 && climb.data[o + 7] < 0.2 && climb.data[o + 8] < 0.2;
        if (dark && climb.data[o + 2] > top) top = climb.data[o + 2];
      }
      expect(top).toBeGreaterThan(b.max[2] - 6);
    }
  });

  it('wears the coat its painted figure wears', () => {
    for (const kind of KINDS) {
      const mesh = squirrelMesh(kind, { stance: 'run', phase: 0.25, flick: 0.5 });
      const coat = hex(SQUIRREL_COATS[kind].coat);
      const brush = hex(SQUIRREL_COATS[kind].tail);
      let coated = 0;
      let brushed = 0;
      for (let i = 0; i < mesh.count; i++) {
        const o = i * SQUIRREL_VERTEX;
        const is = (c: number[]): boolean => Math.abs(mesh.data[o + 6] - c[0]) < 0.004 && Math.abs(mesh.data[o + 7] - c[1]) < 0.004 && Math.abs(mesh.data[o + 8] - c[2]) < 0.004;
        if (is(coat)) coated++;
        if (is(brush)) brushed++;
      }
      expect(coated, kind).toBeGreaterThan(mesh.count * 0.3);
      expect(brushed, kind).toBeGreaterThan(mesh.count * 0.08);
    }
    // A white one is white all over but for its eyes, nose and the inside of its ears, and shaded a little underneath.
    const white = squirrelMesh('white', { stance: 'sit', phase: 0, flick: 0.5 });
    let pale = 0;
    for (let i = 0; i < white.count; i++) if (white.data[i * SQUIRREL_VERTEX + 6] > 0.8) pale++;
    expect(pale).toBeGreaterThan(white.count * 0.9);
    expect(pale).toBeLessThan(white.count);
  });

  it('is built once for a pose and handed back after', () => {
    const a = squirrelMesh('gray', { stance: 'run', phase: 0.26, flick: 0.5 });
    expect(squirrelMesh('gray', { stance: 'run', phase: 0.26, flick: 0.5 })).toBe(a);
    // A bound is kept in eight steps, and goes round: a whole bound on is the same pose.
    expect(squirrelMesh('gray', { stance: 'run', phase: 0.3, flick: 0.1 })).toBe(a);
    expect(squirrelMesh('gray', { stance: 'run', phase: 1.26, flick: 0.5 })).toBe(a);
    expect(squirrelMesh('gray', { stance: 'run', phase: 0.51, flick: 0.5 })).not.toBe(a);
    expect(squirrelMesh('brown', { stance: 'run', phase: 0.26, flick: 0.5 })).not.toBe(a);
    const poses = new Set<object>();
    for (let k = 0; k < 200; k++) poses.add(squirrelMesh('gray', { stance: 'run', phase: k / 200, flick: 0.5 }));
    expect(poses.size).toBe(8);
    // Sat still, it is its tail that moves: five places for it.
    const rest = squirrelMesh('gray', { stance: 'sit', phase: 0, flick: 0.5 });
    expect(squirrelMesh('gray', { stance: 'sit', phase: 0.7, flick: 0.5 })).toBe(rest);
    const flicks = new Set<object>();
    for (let k = 0; k <= 100; k++) flicks.add(squirrelMesh('gray', { stance: 'sit', phase: 0, flick: k / 100 }));
    expect(flicks.size).toBe(5);
    const one = squirrelBounds(squirrelMesh('gray', { stance: 'sit', phase: 0, flick: 0 }));
    const other = squirrelBounds(squirrelMesh('gray', { stance: 'sit', phase: 0, flick: 1 }));
    expect(Math.abs(one.min[0] - other.min[0]) + Math.abs(one.max[2] - other.max[2])).toBeGreaterThan(0.5);
  });
});

describe('set down among the riders', () => {
  const mesh = squirrelMesh('brown', { stance: 'run', phase: 0.5, flick: 0.5 });
  const bounds = squirrelBounds(mesh);
  /** The vertex furthest along the squirrel: the tip of its nose. */
  const noseOf = (): number => {
    let at = 0;
    for (let i = 1; i < mesh.count; i++) if (mesh.data[i * SQUIRREL_VERTEX] > mesh.data[at * SQUIRREL_VERTEX]) at = i;
    return at;
  };

  it('stands where it is put, at the size asked, facing the way it is turned', () => {
    const batch = new FigureBatch();
    batch.begin(1000, 2000, 300);
    const nose = noseOf();
    for (const turn of [0, Math.PI / 2, Math.PI, -Math.PI / 3]) {
      const from = batch.count;
      expect(batch.addMesh(mesh.data, mesh.count, 1040, 1990, 310, 0.5, turn)).toBe(true);
      expect(batch.count).toBe(from + mesh.count);
      const o = (from + nose) * FIGURE_VERTEX;
      const m = nose * SQUIRREL_VERTEX;
      // Its nose is out along the way it faces, half as far as in its own space, measured from the batch's base.
      const along = mesh.data[m] * 0.5;
      const across = mesh.data[m + 1] * 0.5;
      expect(batch.data[o]).toBeCloseTo(40 + along * Math.cos(turn) - across * Math.sin(turn), 3);
      expect(batch.data[o + 1]).toBeCloseTo(-10 + along * Math.sin(turn) + across * Math.cos(turn), 3);
      expect(batch.data[o + 2]).toBeCloseTo(10 + mesh.data[m + 2] * 0.5, 3);
      // Turned with it: the light falls on the side that faces it. Its colours are its own.
      expect(batch.data[o + 3]).toBeCloseTo(mesh.data[m + 3] * Math.cos(turn) - mesh.data[m + 4] * Math.sin(turn), 4);
      expect(batch.data[o + 4]).toBeCloseTo(mesh.data[m + 3] * Math.sin(turn) + mesh.data[m + 4] * Math.cos(turn), 4);
      expect(batch.data[o + 5]).toBeCloseTo(mesh.data[m + 5], 5);
      for (let c = 6; c < 9; c++) expect(batch.data[o + c]).toBe(mesh.data[m + c]);
      // None of it under the snow it was set on, however it is turned.
      let low = Infinity;
      for (let i = 0; i < mesh.count; i++) low = Math.min(low, batch.data[(from + i) * FIGURE_VERTEX + 2]);
      expect(low).toBeCloseTo(10 + bounds.min[2] * 0.5, 3);
    }
    // A mesh is not a rider: the count of those is the people.
    expect(batch.figures).toBe(0);
  });

  it('leaves room for the people: every squirrel that can be solid at once is a third of the batch', () => {
    let most = 0;
    for (const kind of KINDS) for (const stance of STANCES) most = Math.max(most, squirrelMesh(kind, { stance, phase: 0, flick: 0.5 }).count);
    expect(SOLID_SQUIRRELS.most).toBe(16);
    expect(SOLID_SQUIRRELS.reach).toBeGreaterThan(300);
    expect(most * SOLID_SQUIRRELS.most).toBeLessThan(FIGURE_MAX_VERTICES * 0.35);
  });

  it('is refused when the batch is full, and nothing of it is written', () => {
    const batch = new FigureBatch();
    batch.begin(0, 0, 0);
    let added = 0;
    while (batch.addMesh(mesh.data, mesh.count, 0, 0, 0, 1, 0)) added++;
    expect(added).toBeGreaterThan(SOLID_SQUIRRELS.most * 2);
    expect(batch.count).toBe(added * mesh.count);
    expect(batch.count + mesh.count).toBeGreaterThan(FIGURE_MAX_VERTICES - 9000);
    expect(batch.count).toBeLessThanOrEqual(FIGURE_MAX_VERTICES - 9000);
    batch.begin(0, 0, 0);
    expect(batch.count).toBe(0);
    expect(batch.addMesh(mesh.data, mesh.count, 0, 0, 0, 1, 0)).toBe(true);
  });
});
