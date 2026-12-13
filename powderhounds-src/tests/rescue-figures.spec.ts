// What stands and lies on the debris of Moxie Takes Point is solid in the follow camera: her red flags, whoever
// has been dug out, the snow thrown out of each hole. And nothing that stands on the snow, on either mountain, is
// ever taken for a marker that is drawn over whatever is in front of it.
import { describe, expect, it } from 'vitest';
import { shovelStroke } from '../src/game/characters/rider-art';
import { RIDER_CLIPS } from '../src/game/characters/manifest';
import { FLAG, RESCUE_FIGURE_VERTEX, flagFigure, patientFigure, spoilFigure, type SolidFigure } from '../src/game/chase/rescue-figures';
import { FIGURE_VERTEX, FigureBatch } from '../src/game/chase/rider-mesh';
import { DEPTH, drawnOnTop } from '../src/game/depth';
import { PointView, type PointViewHost } from '../src/game/point-view';
import { wildPointWorld } from '../src/sim/heli-drop';
import { HELIPAD } from '../src/sim/heli-drop-plan';
import { markFound, newPointState } from '../src/sim/point-rescue';
import { WORLD } from '../src/sim/resort';
import { HELI_POINT_SEED } from '../src/sim/scenario';
import { WILD } from '../src/sim/wild-mountain';

const V = RESCUE_FIGURE_VERTEX;
const hex = (h: string): number[] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

/** The box a figure fills, and how many of its vertices are of a colour. */
function measure(mesh: SolidFigure, like?: (r: number, g: number, b: number) => boolean): { min: number[]; max: number[]; hits: number; hitMax: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const hitMax = [-Infinity, -Infinity, -Infinity];
  let hits = 0;
  for (let i = 0; i < mesh.count; i++) {
    const o = i * V;
    for (let c = 0; c < 3; c++) {
      min[c] = Math.min(min[c], mesh.data[o + c]);
      max[c] = Math.max(max[c], mesh.data[o + c]);
    }
    if (like?.(mesh.data[o + 6], mesh.data[o + 7], mesh.data[o + 8])) {
      hits++;
      for (let c = 0; c < 3; c++) hitMax[c] = Math.max(hitMax[c], mesh.data[o + c]);
    }
  }
  return { min, max, hits, hitMax };
}

/** Whole triangles, every vertex somewhere, every normal a direction, every colour a colour. */
function sound(mesh: SolidFigure, label: string): void {
  expect(mesh.count, label).toBeGreaterThan(100);
  expect(mesh.count % 3, label).toBe(0);
  expect(mesh.data.length, label).toBe(mesh.count * V);
  for (let i = 0; i < mesh.count; i++) {
    const o = i * V;
    const n = Math.hypot(mesh.data[o + 3], mesh.data[o + 4], mesh.data[o + 5]);
    if (n < 0.9 || n > 1.1) throw new Error(`${label}: a normal of length ${n} at vertex ${i}`);
    for (let c = 6; c < 9; c++) if (!(mesh.data[o + c] >= 0 && mesh.data[o + c] <= 1)) throw new Error(`${label}: a colour of ${mesh.data[o + c]}`);
    for (let c = 0; c < 3; c++) if (!Number.isFinite(mesh.data[o + c])) throw new Error(`${label}: a vertex is nowhere`);
  }
}

describe('what is drawn over what', () => {
  it('nothing standing on either mountain is ever a marker: the overlay bands start above the tallest map', () => {
    expect(WILD.height).toBeGreaterThan(WORLD.height);
    // A thing on the snow is drawn at its own y, a little either side of it; even off the bottom of the map.
    for (const y of [0, WORLD.height, 5200, 5201, 6400, 7000, 9000, WILD.height, WILD.height + 600]) expect(drawnOnTop(y), `y ${y}`).toBe(false);
    for (const band of ['cable', 'ops', 'marker', 'leader', 'label', 'fog', 'weather'] as const) {
      expect(DEPTH[band], band).toBeGreaterThan(WILD.height + 600);
      expect(drawnOnTop(DEPTH[band]), band).toBe(true);
    }
    // The bands keep their order.
    const order = [DEPTH.backdrop, DEPTH.ground, DEPTH.overview, DEPTH.decal, DEPTH.tracks, DEPTH.trail, DEPTH.rope, 0, DEPTH.cable, DEPTH.ops, DEPTH.marker, DEPTH.leader, DEPTH.label, DEPTH.fog, DEPTH.weather];
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1]);
    // What lies flat on the ground is under everything that stands on it.
    for (const band of ['backdrop', 'ground', 'overview', 'decal', 'tracks', 'trail', 'rope'] as const) expect(DEPTH[band]).toBeLessThan(0);
  });
});

describe('her flag, solid', () => {
  it('is a wand with a red pennant flying from the top of it, in the layout the riders are drawn in', () => {
    expect(V).toBe(FIGURE_VERTEX);
    const red = hex('#e0312c');
    const isRed = (r: number, g: number, b: number): boolean => r > 0.6 && g < 0.35 && b < 0.35;
    for (let step = 0; step < FLAG.steps; step++) {
      const mesh = flagFigure(step / FLAG.steps);
      sound(mesh, `flag ${step}`);
      const m = measure(mesh, isRed);
      // Stood on the snow, as tall as its wand and the knob on top of it.
      expect(m.min[2]).toBeGreaterThan(-1.5);
      expect(m.max[2]).toBeGreaterThan(FLAG.wand);
      expect(m.max[2]).toBeLessThan(FLAG.wand + 2);
      // The pennant: red, out along +x from the wand for its whole length, up at the top of the wand.
      expect(m.hits).toBeGreaterThan(90);
      expect(m.hitMax[0]).toBeGreaterThan(FLAG.pennant - 1);
      expect(m.hitMax[0]).toBeLessThan(FLAG.pennant + 2);
      expect(m.hitMax[2]).toBeLessThan(FLAG.wand);
      expect(m.max[0] - m.min[0]).toBeLessThan(FLAG.pennant + 6);
    }
    expect(red[0]).toBeGreaterThan(0.6);
  });

  it('waves: the pennant is somewhere else at each step of the cycle, and the cycle comes round with no jump', () => {
    const side = (phase: number): number => {
      const mesh = flagFigure(phase);
      let far = 0;
      let y = 0;
      for (let i = 0; i < mesh.count; i++) {
        const o = i * V;
        if (mesh.data[o] > far) {
          far = mesh.data[o];
          y = mesh.data[o + 1];
        }
      }
      return y;
    };
    const tips = Array.from({ length: FLAG.steps }, (_, i) => side(i / FLAG.steps));
    expect(Math.max(...tips) - Math.min(...tips)).toBeGreaterThan(3);
    for (let i = 0; i < FLAG.steps; i++) expect(Math.abs(tips[(i + 1) % FLAG.steps] - tips[i])).toBeLessThan(2.6);
    // Built once for each step, and a whole cycle on is the same flag.
    expect(flagFigure(0.25)).toBe(flagFigure(0.25));
    expect(flagFigure(1.25)).toBe(flagFigure(0.25));
    expect(flagFigure(-0.75)).toBe(flagFigure(0.25));
    expect(flagFigure(0)).not.toBe(flagFigure(0.5));
  });
});

describe('whoever has been dug out, solid', () => {
  it('lies on a mat under a foil blanket by the hole, head to +x, in their own jacket and hat', () => {
    const gold = hex('#f2c94e');
    const foil = (r: number, g: number, b: number): boolean => Math.abs(r - gold[0]) < 0.02 && Math.abs(g - gold[1]) < 0.02 && Math.abs(b - gold[2]) < 0.02;
    const seen = new Set<string>();
    for (const outfit of [0, 3, 4, 6]) {
      const mesh = patientFigure('lying', outfit);
      sound(mesh, `lying ${outfit}`);
      const m = measure(mesh, foil);
      // Longer than a person is wide, and low: nobody is stood up.
      expect(m.max[0] - m.min[0]).toBeGreaterThan(48);
      expect(m.max[1] - m.min[1]).toBeLessThan(22);
      expect(m.max[2]).toBeLessThan(13);
      expect(m.min[2]).toBeGreaterThan(-0.5);
      expect(m.hits).toBeGreaterThan(40);
      // The head is the +x end: past the blanket.
      expect(m.max[0]).toBeGreaterThan(m.hitMax[0] + 12);
      seen.add(Array.from(mesh.data.subarray(0, mesh.count * V)).filter((_, i) => i % V >= 6).slice(0, 4000).join(','));
      expect(patientFigure('lying', outfit)).toBe(mesh);
    }
    // The four of them are not the same figure four times.
    expect(seen.size).toBeGreaterThan(2);
  });

  it('sits up in a bivvy bag at the landing site, facing +x: taller than lying, and not as long', () => {
    for (const outfit of [0, 3, 4, 6]) {
      const lying = measure(patientFigure('lying', outfit));
      const mesh = patientFigure('sheltered', outfit);
      sound(mesh, `sheltered ${outfit}`);
      const m = measure(mesh, (r, g, b) => g > r + 0.12 && b > r + 0.05);
      expect(m.max[2]).toBeGreaterThan(26);
      expect(m.max[2]).toBeGreaterThan(lying.max[2] * 2);
      expect(m.max[0] - m.min[0]).toBeLessThan(lying.max[0] - lying.min[0]);
      // The bag is most of what there is to see of them.
      expect(m.hits).toBeGreaterThan(mesh.count * 0.3);
      expect(mesh).not.toBe(patientFigure('lying', outfit));
    }
  });

  it('the snow out of a hole is a low white heap one across, and two heaps side by side are not the same heap', () => {
    for (const kind of [0, 1, 2]) {
      const mesh = spoilFigure(kind);
      sound(mesh, `spoil ${kind}`);
      const m = measure(mesh, (r, g, b) => r > 0.75 && g > 0.8 && b > 0.85);
      expect(m.hits).toBe(mesh.count);
      for (const c of [0, 1]) {
        expect(m.max[c] - m.min[c]).toBeGreaterThan(0.8);
        expect(m.max[c] - m.min[c]).toBeLessThan(1.5);
      }
      expect(m.max[2]).toBeGreaterThan(0.2);
      expect(m.max[2]).toBeLessThan(0.6);
    }
    expect(spoilFigure(0)).not.toBe(spoilFigure(1));
    expect(spoilFigure(3)).toBe(spoilFigure(0));
    expect(spoilFigure(-1)).toBe(spoilFigure(2));
  });

  it('is set down in the riders’ batch where it stands, at its size and turned the way it faces', () => {
    const mesh = patientFigure('lying', 3);
    const own = measure(mesh);
    const batch = new FigureBatch();
    batch.begin(1000, 2000, 300);
    expect(batch.addMesh(mesh.data, mesh.count, 1040, 2010, 305, 0.5, Math.PI / 2)).toBe(true);
    expect(batch.count).toBe(mesh.count);
    const set = measure({ data: batch.data, count: batch.count });
    // A quarter turn: the figure's length now lies along the map's y, from 10 on from the batch's own origin.
    expect(set.max[1] - set.min[1]).toBeCloseTo((own.max[0] - own.min[0]) * 0.5, 3);
    expect(set.max[0] - set.min[0]).toBeCloseTo((own.max[1] - own.min[1]) * 0.5, 3);
    expect(set.max[1]).toBeCloseTo(10 + own.max[0] * 0.5, 3);
    expect(set.min[2]).toBeCloseTo(5 + own.min[2] * 0.5, 3);
    expect(set.max[2]).toBeCloseTo(5 + own.max[2] * 0.5, 3);
  });
});

describe('the rescue, as the follow camera is given it', () => {
  const stub = (): { made: Record<string, unknown>[]; host: PointViewHost } => {
    const made: Record<string, unknown>[] = [];
    const host = {
      sprite: (name: string, x: number, y: number) => {
        const o: Record<string, unknown> = { name, x, y, visible: true };
        o.setVisible = (v: boolean) => { o.visible = v; return o; };
        o.setPosition = (px: number, py: number) => { o.x = px; o.y = py; return o; };
        for (const call of ['setScale', 'setDepth', 'setAlpha', 'setRotation']) o[call] = () => o;
        o.destroy = () => {};
        made.push(o);
        return o;
      },
      setFrame: () => {},
      seen: (facing: { x: number; y: number }) => facing,
    } as unknown as PointViewHost;
    return { made, host };
  };
  const state = () => {
    const p = newPointState(HELI_POINT_SEED, 0, wildPointWorld(), HELIPAD.pos);
    p.phase = 'rescue';
    p.inSight = true;
    p.spotted = true;
    return p;
  };
  const frame = { figure: 0.6, machine: 0.5, solidSleds: true, onSnow: true, time: 1, still: false };

  it('stands a flag at each place she has marked, heaps the snow out of each hole, and lays out whoever is dug out', () => {
    const { host } = stub();
    const view = new PointView(host);
    const p = state();
    view.sync({ ...frame, point: p });
    // Nobody found: nothing on the debris yet.
    expect(view.solids).toHaveLength(0);

    markFound(p, 0);
    markFound(p, 1);
    view.sync({ ...frame, point: p, time: 1.02 });
    expect(view.drawn.flags).toBe(2);
    expect(view.solids).toHaveLength(2);
    for (const f of view.solids) {
      expect(f.mesh.count).toBe(flagFigure(0).count);
      expect(f.size).toBe(0.6);
      expect(f.lift).toBe(0);
      // The painted flag it stands for, so the follow camera leaves that one out.
      expect(f.img).not.toBeNull();
      expect(f.x).toBe((f.img as unknown as { x: number }).x);
    }
    // The two of them are not waving in step.
    expect(view.solids[0].mesh).not.toBe(view.solids[1].mesh);

    // Digging has started on one: two heaps beside the hole, growing as it goes down.
    p.victims[0].status = 'digging';
    p.victims[0].dig = 0.3;
    view.sync({ ...frame, point: p, time: 1.04 });
    const heaps = view.solids.filter((f) => f.img === null);
    expect(heaps).toHaveLength(2);
    const small = heaps.map((h) => h.size);
    for (const h of heaps) {
      expect(h.y).toBeGreaterThan(p.victims[0].hole.y);
      expect(Math.abs(h.x - p.victims[0].hole.x)).toBeGreaterThan(5);
    }
    expect(heaps[0].x).toBeGreaterThan(p.victims[0].hole.x);
    expect(heaps[1].x).toBeLessThan(p.victims[0].hole.x);
    p.victims[0].dig = 0.9;
    view.sync({ ...frame, point: p, time: 1.06 });
    const grown = view.solids.filter((f) => f.img === null).map((h) => h.size);
    expect(grown[0]).toBeGreaterThan(small[0] * 1.3);
    expect(grown[1]).toBeGreaterThan(small[1] * 1.3);

    // Out of the hole: the flag comes down, and they lie beside it.
    p.victims[0].status = 'out';
    p.victims[0].outAt = 200;
    view.sync({ ...frame, point: p, time: 1.08 });
    expect(view.drawn).toMatchObject({ flags: 1, bodies: 1 });
    const lying = view.solids.find((f) => f.mesh === patientFigure('lying', p.victims[0].outfit));
    expect(lying).toBeDefined();
    expect(lying!.y).toBeGreaterThan(p.victims[0].hole.y + 10);
    expect(lying!.img).not.toBeNull();
    expect(view.solids.filter((f) => f.img === null)).toHaveLength(2);

    // At the landing site: sat up in a bag, facing the pad.
    p.victims[0].status = 'staged';
    p.victims[0].pos = { x: p.site.lz.x - 40, y: p.site.lz.y + 34 };
    view.sync({ ...frame, point: p, time: 1.1 });
    const sat = view.solids.find((f) => f.mesh === patientFigure('sheltered', p.victims[0].outfit));
    expect(sat).toBeDefined();
    expect(sat!.x).toBe(p.site.lz.x - 40);
    expect(Math.cos(sat!.yaw)).toBeGreaterThan(0.5);
    expect(Math.sin(sat!.yaw)).toBeLessThan(0);

    // Aboard: nothing of them is left on the snow but the hole and what came out of it.
    p.victims[0].status = 'saved';
    view.sync({ ...frame, point: p, time: 1.12 });
    expect(view.drawn.bodies).toBe(0);
    expect(view.solids.filter((f) => f.img !== null)).toHaveLength(1);
  });

  it('gives nothing while the slide is out of sight, holds the pennants still with reduced motion, and clears', () => {
    const { host } = stub();
    const view = new PointView(host);
    const p = state();
    markFound(p, 2);
    view.sync({ ...frame, point: p, onSnow: false });
    expect(view.solids).toHaveLength(0);
    p.inSight = false;
    view.sync({ ...frame, point: p });
    expect(view.solids).toHaveLength(0);
    p.inSight = true;
    const seen = new Set<SolidFigure>();
    const yaws = new Set<number>();
    for (let i = 0; i < 40; i++) {
      view.sync({ ...frame, point: p, time: 2 + i * 0.05, still: true });
      seen.add(view.solids[0].mesh);
      yaws.add(view.solids[0].yaw);
    }
    expect(seen.size).toBe(1);
    expect(yaws.size).toBe(1);
    // Moving, it goes through its wave; and harder as the storm comes in.
    const moving = new Set<SolidFigure>();
    p.storm = { ...p.storm, k: 0 };
    view.sync({ ...frame, point: p, time: 5 });
    for (let i = 1; i <= 10; i++) {
      view.sync({ ...frame, point: p, time: 5 + i * 0.05 });
      moving.add(view.solids[0].mesh);
    }
    expect(moving.size).toBeGreaterThan(2);
    p.storm = { ...p.storm, k: 1 };
    const stormy = new Set<SolidFigure>();
    view.sync({ ...frame, point: p, time: 8 });
    for (let i = 1; i <= 10; i++) {
      view.sync({ ...frame, point: p, time: 8 + i * 0.05 });
      stormy.add(view.solids[0].mesh);
    }
    expect(stormy.size).toBeGreaterThan(moving.size);
    view.clear();
    expect(view.solids).toHaveLength(0);
    expect(view.drawn).toEqual({ flags: 0, bodies: 0, sleds: 0, loaded: 0 });
  });
});

describe('a shovelful', () => {
  it('goes in, comes up full, is thrown to the side and comes back empty', () => {
    const ready = shovelStroke(0);
    const driven = shovelStroke(0.24);
    const lifted = shovelStroke(0.46);
    const thrown = shovelStroke(0.68);
    const tipped = shovelStroke(0.82);
    // Driven in: the blade is under the snow, further out in front, and the digger is bent over it.
    expect(driven.blade[2]).toBeLessThan(0);
    expect(driven.blade[0]).toBeGreaterThan(ready.blade[0] + 4);
    expect(driven.bend).toBeGreaterThan(0.2);
    expect(driven.load).toBe(0);
    // Levered up with the snow on it.
    expect(lifted.blade[2]).toBeGreaterThan(driven.blade[2] + 8);
    expect(lifted.load).toBe(1);
    // Thrown: up and well out to one side, the body turned with it and straightened.
    expect(thrown.blade[1]).toBeGreaterThan(ready.blade[1] + 14);
    expect(thrown.blade[2]).toBeGreaterThan(lifted.blade[2] + 6);
    expect(thrown.turn).toBeGreaterThan(0.4);
    expect(thrown.bend).toBeLessThan(0);
    expect(thrown.load).toBe(1);
    // Tipped: the snow has left the blade.
    expect(tipped.load).toBe(0);
    // The grip stays above the blade through the dig, as hands on a shaft do.
    for (const s of [ready, driven, lifted]) expect(s.grip[2]).toBeGreaterThan(s.blade[2] + 10);
    // And round again, with no jump anywhere in it.
    expect(shovelStroke(1)).toEqual(ready);
    expect(shovelStroke(2.24)).toEqual(driven);
    let before = shovelStroke(0);
    for (let i = 1; i <= 200; i++) {
      const now = shovelStroke(i / 200);
      for (let c = 0; c < 3; c++) expect(Math.abs(now.blade[c] - before.blade[c])).toBeLessThan(1.2);
      expect(now.load).toBeGreaterThanOrEqual(0);
      expect(now.load).toBeLessThanOrEqual(1);
      before = now;
    }
  });

  it('takes about a second: a dig, not a twitch', () => {
    const [from, to, rate] = RIDER_CLIPS.shovel;
    const seconds = (to - from + 1) / rate;
    expect(seconds).toBeGreaterThan(0.9);
    expect(seconds).toBeLessThan(1.6);
  });
});
