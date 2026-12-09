import { beforeAll, describe, expect, test } from 'vitest';
import { SpriteList } from '../src/game/chase/renderer';
import type { BoardList, BoardView } from '../src/game/sign-boards';
import { BOARD_DETAIL, BOARD_LEVELS, BOARD_RANGE, FIELD_SIGN, SIGN_SHEET, boardKey, boardLevel, boardSheet, boardText, emitBoards, fieldSign, levelKey, titleLines } from '../src/game/sign-boards';
import type { Heightfield } from '../src/game/terrain3d/heightfield';
import { buildHeightfield } from '../src/game/terrain3d/heightfield';
import { BLADE_RGB, SIGN_VERTEX, bladeFrame, bladeRgb, signpostMesh } from '../src/game/terrain3d/signposts';
import { buildStanding } from '../src/game/terrain3d/standing';
import { buildStructures } from '../src/game/terrain3d/structures';
import { EDGES, NODES } from '../src/sim/resort';
import { buildScenery } from '../src/sim/scenery';
import type { RouteClosure } from '../src/sim/wayfinding';
import { SIGN, bladeBase, postHeight, signClearing, signpostAt, signposts } from '../src/sim/wayfinding';

const flat = (): number => 100;
const posts = signposts();
const blades = posts.reduce((n, p) => n + p.blades.length, 0);

describe('the solid signs', () => {
  const mesh = signpostMesh(flat);

  test('a post and a pointed board for every trail, as finite triangles in the buildings’ own layout', () => {
    expect(SIGN_VERTEX).toBe(10);
    expect(mesh.vertices.length % (SIGN_VERTEX * 3)).toBe(0);
    expect(mesh.triangles).toBe(mesh.vertices.length / (SIGN_VERTEX * 3));
    expect(mesh.triangles).toBe(posts.length * 10 + blades * 14);
    expect(mesh.vertices.every(Number.isFinite)).toBe(true);
    for (let i = 0; i < mesh.vertices.length; i += SIGN_VERTEX) {
      const [, , , nx, ny, nz, r, g, b, glow] = mesh.vertices.slice(i, i + SIGN_VERTEX);
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 5);
      for (const channel of [r, g, b]) expect(channel >= 0 && channel <= 1).toBe(true);
      expect(glow >= 0 && glow <= 0.3).toBe(true);
    }
    expect(mesh.shadows.length).toBe(posts.length);
    expect(mesh.shadows.every(({ half, height }) => half > 0 && height > 0)).toBe(true);
  });

  test('each post stands where its sign is, from under the snow to above its top board', () => {
    for (const post of posts) {
      let lo = Infinity;
      let hi = -Infinity;
      let found = 0;
      for (let i = 0; i < mesh.vertices.length; i += SIGN_VERTEX) {
        const [x, y, h] = mesh.vertices.slice(i, i + 3);
        if (Math.abs(x - post.pos.x) > SIGN.post || Math.abs(y - post.pos.y) > SIGN.post) continue;
        lo = Math.min(lo, h);
        hi = Math.max(hi, h);
        found++;
      }
      expect(found, post.id).toBeGreaterThan(0);
      expect(lo, post.id).toBeLessThan(100);
      expect(hi, post.id).toBeCloseTo(100 + postHeight(post.blades.length), 3);
    }
  });

  test('every board runs from its post down its own trail, at its own height, in its trail’s colour', () => {
    for (const post of posts) {
      for (const blade of post.blades) {
        const f = bladeFrame(post, blade, 100);
        expect(f.lo).toBe(100 + bladeBase(blade.tier, post.blades.length));
        expect(f.hi - f.lo).toBe(SIGN.blade.height);
        expect(f.tip[0]).toBeCloseTo(post.pos.x + blade.dir.x * SIGN.blade.length, 6);
        expect(f.tip[1]).toBeCloseTo(post.pos.y + blade.dir.y * SIGN.blade.length, 6);
        expect(f.across[0] * blade.dir.x + f.across[1] * blade.dir.y).toBeCloseTo(0, 6);
        // The point of the board is in the mesh, at mid height, in the board's colour.
        const mid = (f.lo + f.hi) / 2;
        // A rated run's board is black; every other board is its kind of trail's colour, as it always was.
        const [r, g, b] = bladeRgb(blade);
        if (!blade.rating) expect([r, g, b]).toEqual(BLADE_RGB[blade.kind]);
        let tip = false;
        for (let i = 0; i < mesh.vertices.length && !tip; i += SIGN_VERTEX) {
          const v = mesh.vertices;
          if (Math.hypot(v[i] - f.tip[0], v[i + 1] - f.tip[1]) > SIGN.blade.thick || Math.abs(v[i + 2] - mid) > 0.01) continue;
          tip = Math.abs(v[i + 6] - r) < 1e-6 && Math.abs(v[i + 7] - g) < 1e-6 && Math.abs(v[i + 8] - b) < 1e-6;
        }
        expect(tip, `${post.id} / ${blade.edgeId}`).toBe(true);
        // And it points down the trail, not back at the junction.
        const edge = EDGES.find((e) => e.id === blade.edgeId)!;
        const far = NODES[edge.a === post.node ? edge.b : edge.a];
        const here = NODES[post.node];
        expect((far.x - here.x) * blade.dir.x + (far.y - here.y) * blade.dir.y, `${post.id} / ${blade.edgeId}`).toBeGreaterThan(-edge.length * 0.5);
      }
    }
    // Boards on one post never share a height.
    for (const post of posts) expect(new Set(post.blades.map((b) => bladeBase(b.tier, post.blades.length))).size).toBe(post.blades.length);
  });

  describe('with the rest of the built mountain', () => {
    let field: Heightfield;
    beforeAll(() => { field = buildHeightfield(); });

    test('the signs go into the structures batch, inside its budget, standing on the real ground', () => {
      const props = buildScenery();
      const { vertices, shellVertices, shadows, cameraSolids } = buildStructures(field, props);
      const real = signpostMesh((x, y) => field.sample(x, y));
      expect(vertices.length % 30).toBe(0);
      // A few hundred triangles for every sign on the mountain.
      expect(real.triangles).toBeLessThan(700);
      // They are the last of the shells, which are always drawn, value for value.
      const end = shellVertices * SIGN_VERTEX;
      expect(end).toBeGreaterThanOrEqual(real.vertices.length);
      const tail = Array.from(vertices.subarray(end - real.vertices.length, end));
      expect(tail.length).toBe(real.vertices.length);
      expect(tail.every((v, i) => v === Math.fround(real.vertices[i]))).toBe(true);
      for (const post of posts) expect(shadows.some((s) => s.x === post.pos.x && s.y === post.pos.y), post.id).toBe(true);
      // The forest's filler keeps off the boards; the trees the rules placed are all still there, where they were.
      const trees = buildStanding(props, field);
      const filler = trees.filter((t) => t.fill !== 0);
      expect(filler.length).toBeGreaterThan(1000);
      expect(filler.some((t) => signClearing(t))).toBe(false);
      const placed = new Set(trees.filter((t) => t.fill === 0).map((t) => `${t.x},${t.y}`));
      for (const prop of props) if (prop.kind !== 'rock') expect(placed.has(`${prop.pos.x},${prop.pos.y}`)).toBe(true);
      // Nothing about a sign stops a camera or anything else: they add no solids.
      for (const post of posts) {
        for (const solid of cameraSolids) expect(post.pos.x > solid.x0 && post.pos.x < solid.x1 && post.pos.y > solid.y0 && post.pos.y < solid.y1, post.id).toBe(false);
      }
    });
  });
});

describe('what the boards say', () => {
  test('a board names where its trail leads, the trail, the distance, and who it is not for', () => {
    const plaza = signpostAt('plaza')!;
    const up = plaza.blades.find((b) => b.edgeId === 'homeward-base')!;
    expect(boardText(up)).toEqual({ title: 'TIMBERLINE CACHE', sub: 'HOMEWARD · 2.8 km' });
    const gate = signpostAt('bowl-gate')!;
    expect(boardText(gate.blades.find((b) => b.edgeId === 'bowl-traverse')!).sub).toMatch(/^BOWL TRAVERSE · \d+ m · NO SNOWCAT$/);
    const tower = signpostAt('tower-three')!;
    expect(boardText(tower.blades.find((b) => b.edgeId === 'tower-trail')!).sub).toMatch(/ · SKI TRAIL$/);
  });

  test('a long name goes on two lines of tall letters from far off, broken where the lines come out most even', () => {
    expect(titleLines('TIMBERLINE CACHE')).toEqual(['TIMBERLINE', 'CACHE']);
    expect(titleLines('BASE AID STATION')).toEqual(['BASE AID', 'STATION']);
    expect(titleLines('STORMLINE CHAIR BASE')).toEqual(['STORMLINE', 'CHAIR BASE']);
    expect(titleLines('SUMMIT')).toBeNull();
    // Every name on the mountain breaks into two lines no longer than its longest word and one more.
    for (const post of posts) {
      for (const blade of post.blades) {
        const title = boardText(blade).title;
        const lines = titleLines(title);
        if (!lines) expect(title).not.toContain(' ');
        else {
          expect(lines.join(' ')).toBe(title);
          expect(Math.max(lines[0].length, lines[1].length)).toBeLessThanOrEqual(12);
        }
      }
    }
  });

  test('the sheet has both sides of every board, the placard and the route band, at each size they are seen, none overlapping', () => {
    const sheet = boardSheet();
    expect(BOARD_LEVELS).toBe(3);
    expect(sheet.cells.size).toBe((blades * 2 + 3) * BOARD_LEVELS);
    for (const level of [0, 1, 2] as const) {
      for (const post of posts) for (const blade of post.blades) for (const side of ['L', 'R'] as const) expect(sheet.cells.has(boardKey(post.id, blade.edgeId, side, level))).toBe(true);
      for (const key of ['closed', 'route/L', 'route/R']) expect(sheet.cells.has(levelKey(key, level))).toBe(true);
    }
    // The close face keeps its plain name; each face further off is painted at half the size of the one before.
    const sample = posts[0];
    const near = sheet.cells.get(boardKey(sample.id, sample.blades[0].edgeId, 'R'))!;
    expect(boardKey(sample.id, sample.blades[0].edgeId, 'R', 0)).toBe(`${sample.id}/${sample.blades[0].edgeId}/R`);
    expect(levelKey('closed', 0)).toBe('closed');
    for (const level of [1, 2] as const) {
      const far = sheet.cells.get(boardKey(sample.id, sample.blades[0].edgeId, 'R', level))!;
      expect(Math.abs(far.w - near.w / 2 ** level)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(far.h - near.h / 2 ** level)).toBeLessThanOrEqual(0.5);
    }
    const cells = [...sheet.cells.values()];
    for (const c of cells) {
      expect(c.x >= 0 && c.y >= 0 && c.x + c.w <= sheet.width && c.y + c.h <= sheet.height).toBe(true);
      // The board's own shape, to within the whole pixels of the smallest faces.
      expect(Math.abs(c.w / c.h / ((SIGN.blade.length + SIGN.blade.tail) / SIGN.blade.height) - 1)).toBeLessThan(0.03);
    }
    for (let i = 0; i < cells.length; i++) {
      for (let j = i + 1; j < cells.length; j++) {
        const a = cells[i];
        const b = cells[j];
        expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
      }
    }
    // Small enough for any GPU the follow camera runs on.
    expect(sheet.width).toBeLessThanOrEqual(2048);
    expect(sheet.height).toBeLessThanOrEqual(2048);
  });

  interface Quad { sheet: number; corners: number[]; u0: number; v0: number; u1: number; v1: number; alpha: number }
  const record = (): { list: BoardList; quads: Quad[] } => {
    const quads: Quad[] = [];
    return { quads, list: { patch: (sheet, corners, at, u0, v0, u1, v1, _tint, alpha) => { quads.push({ sheet, corners: Array.from({ length: 12 }, (_, i) => corners[at + i]), u0, v0, u1, v1, alpha }); } } };
  };
  const sheet = boardSheet();
  const plaza = signpostAt('plaza')!;
  const view = (over: Partial<BoardView> = {}): BoardView => ({ eye: [plaza.pos.x, plaza.pos.y + 300, 180], at: { x: plaza.pos.x, y: plaza.pos.y + 200 }, ground: flat, closures: [], route: null, time: 0, still: true, ...over });
  const uvOf = (key: string) => {
    const c = sheet.cells.get(key)!;
    return { u0: c.x / sheet.width, v0: c.y / sheet.height };
  };
  const shut = (edgeId: string): RouteClosure => ({ edgeId, trail: 'x', reason: 'zone', zoneId: 'north-bowl', text: 'x closed', at: { x: 0, y: 0 } });

  test('each board near the camera gets one face, on the board, on the side the camera is', () => {
    const { list, quads } = record();
    const only = [plaza];
    expect(emitBoards(list, sheet, view(), only)).toBe(plaza.blades.length);
    expect(quads.length).toBe(plaza.blades.length);
    for (const blade of plaza.blades) {
      const f = bladeFrame(plaza, blade, 100);
      const eye = view().eye;
      const facing = (eye[0] - (f.tail[0] + f.tip[0]) / 2) * f.across[0] + (eye[1] - (f.tail[1] + f.tip[1]) / 2) * f.across[1] >= 0 ? 1 : -1;
      const side = facing > 0 ? 'R' : 'L';
      const uv = uvOf(boardKey(plaza.id, blade.edgeId, side));
      const q = quads.find((quad) => Math.abs(quad.u0 - uv.u0) < 1e-9 && Math.abs(quad.v0 - uv.v0) < 1e-9)!;
      expect(q, `${blade.edgeId} ${side}`).toBeTruthy();
      expect(q.sheet).toBe(SIGN_SHEET);
      expect(q.alpha).toBe(1);
      const [x0, y0, h0, x1, y1, h1, x2, y2, h2, x3, y3, h3] = q.corners;
      // Top edge then bottom edge, spanning the board from tail to tip and from its upper edge to its lower.
      expect([h0, h1, h2, h3]).toEqual([f.hi, f.hi, f.lo, f.lo]);
      expect(Math.hypot(x1 - x0, y1 - y0)).toBeCloseTo(SIGN.blade.length + SIGN.blade.tail, 2);
      expect([x3, y3, x2, y2]).toEqual([x0, y0, x1, y1]);
      // Lifted off the board toward the camera by a little more than half its thickness.
      const off = (x0 - (facing > 0 ? f.tail[0] : f.tip[0])) * f.across[0] + (y0 - (facing > 0 ? f.tail[1] : f.tip[1])) * f.across[1];
      expect(off * facing).toBeGreaterThan(SIGN.blade.thick / 2);
      expect(off * facing).toBeLessThan(SIGN.blade.thick / 2 + 1);
      // Read from the camera, the face runs left to right: its left corner is on the camera's left.
      const mid = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
      const look = { x: mid.x - eye[0], y: mid.y - eye[1] };
      const right = { x: -look.y, y: look.x };
      expect((x1 - x0) * right.x + (y1 - y0) * right.y, blade.edgeId).toBeGreaterThan(0);
    }
  });

  test('the same board seen from behind shows its other side, still reading left to right', () => {
    const blade = plaza.blades[0];
    const f = bladeFrame(plaza, blade, 100);
    const mid = { x: (f.tail[0] + f.tip[0]) / 2, y: (f.tail[1] + f.tip[1]) / 2 };
    const seen = (sign: 1 | -1) => {
      const { list, quads } = record();
      const eye = [mid.x + f.across[0] * 200 * sign, mid.y + f.across[1] * 200 * sign, 150];
      emitBoards(list, sheet, view({ eye }), [{ ...plaza, blades: [blade] }]);
      return { quad: quads[0], eye };
    };
    const front = seen(1);
    const back = seen(-1);
    expect(front.quad.u0).toBeCloseTo(uvOf(boardKey(plaza.id, blade.edgeId, 'R')).u0, 9);
    expect(back.quad.u0).toBeCloseTo(uvOf(boardKey(plaza.id, blade.edgeId, 'L')).u0, 9);
    // From the front the tail is on the left; from behind the tip is.
    expect(Math.hypot(front.quad.corners[0] - f.tail[0], front.quad.corners[1] - f.tail[1])).toBeLessThan(3);
    expect(Math.hypot(back.quad.corners[0] - f.tip[0], back.quad.corners[1] - f.tip[1])).toBeLessThan(3);
  });

  test('a board whose trail is shut carries CLOSED; the board to follow carries the band, unless it is shut', () => {
    const edgeId = plaza.blades[0].edgeId;
    const closed = uvOf('closed');
    const has = (quads: Quad[], uv: { u0: number; v0: number }) => quads.some((q) => Math.abs(q.u0 - uv.u0) < 1e-9 && Math.abs(q.v0 - uv.v0) < 1e-9);

    let rec = record();
    expect(emitBoards(rec.list, sheet, view({ closures: [shut(edgeId)] }), [plaza])).toBe(plaza.blades.length + 1);
    expect(has(rec.quads, closed)).toBe(true);
    const placard = rec.quads.find((q) => Math.abs(q.u0 - closed.u0) < 1e-9 && Math.abs(q.v0 - closed.v0) < 1e-9)!;
    const f = bladeFrame(plaza, plaza.blades[0], 100);
    // Hung within the board, not over its ends or edges.
    expect(placard.corners[2]).toBeLessThan(f.hi);
    expect(placard.corners[8]).toBeGreaterThan(f.lo);
    expect(Math.hypot(placard.corners[3] - placard.corners[0], placard.corners[4] - placard.corners[1])).toBeLessThan(SIGN.blade.length);

    rec = record();
    expect(emitBoards(rec.list, sheet, view({ route: { signpost: plaza.id, edgeId } }), [plaza])).toBe(plaza.blades.length + 1);
    expect(has(rec.quads, uvOf('route/R')) || has(rec.quads, uvOf('route/L'))).toBe(true);
    expect(has(rec.quads, closed)).toBe(false);

    // A band for another post's board is not drawn here, and a shut board is never the one to follow.
    rec = record();
    expect(emitBoards(rec.list, sheet, view({ route: { signpost: 'sign-cache', edgeId } }), [plaza])).toBe(plaza.blades.length);
    rec = record();
    emitBoards(rec.list, sheet, view({ route: { signpost: plaza.id, edgeId }, closures: [shut(edgeId)] }), [plaza]);
    expect(has(rec.quads, closed)).toBe(true);
    expect(has(rec.quads, uvOf('route/R')) || has(rec.quads, uvOf('route/L'))).toBe(false);
  });

  test('the band holds steady under reduced motion and breathes otherwise; far signs fade and then are left out', () => {
    const edgeId = plaza.blades[0].edgeId;
    const band = (time: number, still: boolean): number => {
      const rec = record();
      emitBoards(rec.list, sheet, view({ route: { signpost: plaza.id, edgeId }, time, still }), [plaza]);
      return rec.quads[rec.quads.length - plaza.blades.length + 0] ? Math.min(...rec.quads.map((q) => q.alpha)) : 1;
    };
    expect(band(0.2, true)).toBe(1);
    expect(band(1.1, true)).toBe(1);
    expect(band(1.1, false)).toBeLessThan(1);
    expect(band(1.1, false)).toBeGreaterThan(0.2);

    const from = (far: number): Quad[] => {
      const rec = record();
      emitBoards(rec.list, sheet, view({ at: { x: plaza.pos.x, y: plaza.pos.y + far } }), [plaza]);
      return rec.quads;
    };
    expect(from(BOARD_RANGE.near - 10).every((q) => q.alpha === 1)).toBe(true);
    const fading = from((BOARD_RANGE.near + BOARD_RANGE.far) / 2);
    expect(fading.length).toBe(plaza.blades.length);
    expect(fading.every((q) => q.alpha > 0 && q.alpha < 1)).toBe(true);
    expect(from(BOARD_RANGE.far + 10)).toEqual([]);
    // Across the whole mountain at once only the signs in range are written.
    const rec = record();
    const count = emitBoards(rec.list, sheet, view());
    expect(count).toBeGreaterThanOrEqual(plaza.blades.length);
    expect(count).toBeLessThan(blades);
  });

  test('a board seen small is given the face painted for that size: its placard and its band with it', () => {
    expect([boardLevel(BOARD_DETAIL[0]), boardLevel(BOARD_DETAIL[0] - 0.01), boardLevel(BOARD_DETAIL[1]), boardLevel(BOARD_DETAIL[1] - 0.01), boardLevel(0)]).toEqual([0, 1, 1, 2, 2]);
    const blade = plaza.blades[0];
    const only = [{ ...plaza, blades: [blade] }];
    const f = bladeFrame(only[0], blade, 100);
    const mid = { x: (f.tail[0] + f.tip[0]) / 2, y: (f.tail[1] + f.tip[1]) / 2, h: (f.lo + f.hi) / 2 };
    /** Looked at square-on from `far` units off, by a lens that puts `density` pixels on a unit one unit away. */
    const seen = (far: number, density: number | undefined, over: Partial<BoardView> = {}): Quad[] => {
      const rec = record();
      emitBoards(rec.list, sheet, view({ eye: [mid.x + f.across[0] * far, mid.y + f.across[1] * far, mid.h], density, ...over }), only);
      return rec.quads;
    };
    const cellOf = (q: Quad): string => [...sheet.cells.entries()].find(([, c]) => Math.abs(c.x / sheet.width - q.u0) < 1e-9 && Math.abs(c.y / sheet.height - q.v0) < 1e-9)![0];
    const face = (level: 0 | 1 | 2) => boardKey(plaza.id, blade.edgeId, 'R', level);
    // A lens that gives 600 pixels to a unit at one unit: the close face out to 600 / 2.6 units, the last past 600 / 1.3.
    const density = 600;
    expect(cellOf(seen(100, density)[0])).toBe(face(0));
    expect(cellOf(seen(density / BOARD_DETAIL[0] - 1, density)[0])).toBe(face(0));
    expect(cellOf(seen(density / BOARD_DETAIL[0] + 1, density)[0])).toBe(face(1));
    expect(cellOf(seen(density / BOARD_DETAIL[1] - 1, density)[0])).toBe(face(1));
    expect(cellOf(seen(density / BOARD_DETAIL[1] + 1, density)[0])).toBe(face(2));
    // The same board on a drawing surface held at a third of the size reads as three times as far off.
    expect(cellOf(seen(100, density / 3)[0])).toBe(face(1));
    expect(cellOf(seen(200, density / 3)[0])).toBe(face(2));
    // With no lens told, every board has its close face, however far.
    expect(cellOf(seen(700, undefined)[0])).toBe(face(0));
    // The face covers the same board whichever it is: only the picture changes.
    expect(seen(700, density)[0].corners).toEqual(seen(700, undefined)[0].corners);
    expect(seen(700, density)[0].u1 - seen(700, density)[0].u0).toBeLessThan((seen(700, undefined)[0].u1 - seen(700, undefined)[0].u0) / 3);

    const closed = seen(700, density, { closures: [shut(blade.edgeId)] });
    expect(closed.map(cellOf)).toEqual([face(2), levelKey('closed', 2)]);
    const marked = seen(300, density, { route: { signpost: plaza.id, edgeId: blade.edgeId } });
    expect(marked.map(cellOf)).toEqual([face(1), levelKey('route/R', 1)]);
  });

  test('the faces go through the follow camera’s own sprite list as depth-tested patches', () => {
    const list = new SpriteList();
    const rig = { eye: new Float64Array([plaza.pos.x, plaza.pos.y + 300, 280]), right: new Float64Array([1, 0, 0]), up: new Float64Array([0, 0, 1]), forward: new Float64Array([0, -1, 0]), origin: new Float64Array([plaza.pos.x, plaza.pos.y, 100]), matrix: undefined };
    list.begin(rig as unknown as Parameters<SpriteList['begin']>[0]);
    const before = list.count;
    const count = emitBoards(list, sheet, view({ eye: rig.eye }), [plaza]);
    expect(list.count - before).toBe(count);
  });
});

describe('the standing sign of the field view', () => {
  test('a finger for every board, pointing the way the trail runs on the map, inside its own picture', () => {
    for (const post of posts) {
      const sign = fieldSign(post);
      expect(sign.fingers.length).toBe(post.blades.length);
      expect(sign.w).toBeGreaterThan(0);
      expect(sign.h).toBeGreaterThan(FIELD_SIGN.foot);
      expect(sign.foot.x > 0 && sign.foot.x < sign.w && sign.foot.y > 0 && sign.foot.y <= sign.h).toBe(true);
      const roots = new Set<number>();
      for (const finger of sign.fingers) {
        expect(finger.angle).toBeCloseTo(Math.atan2(finger.blade.dir.y, finger.blade.dir.x), 9);
        expect(finger.length).toBeGreaterThanOrEqual(FIELD_SIGN.min);
        expect(finger.length).toBeLessThanOrEqual(FIELD_SIGN.max);
        expect(finger.label).toBe(finger.blade.to[0].name.toUpperCase());
        roots.add(finger.root.y);
        // Tip and tail both land inside the picture.
        for (const along of [-FIELD_SIGN.tail, finger.length]) {
          const x = sign.foot.x + finger.root.x + finger.blade.dir.x * along;
          const y = sign.foot.y + finger.root.y + finger.blade.dir.y * along;
          expect(x >= 0 && x <= sign.w && y >= 0 && y <= sign.h, `${post.id} / ${finger.blade.edgeId}`).toBe(true);
        }
        // The CLOSED tag sits on the finger.
        const along = (finger.tag.x - finger.root.x) * finger.blade.dir.x + (finger.tag.y - finger.root.y) * finger.blade.dir.y;
        expect(along).toBeGreaterThan(0);
        expect(along).toBeLessThan(finger.length);
      }
      expect(roots.size).toBe(post.blades.length);
    }
  });
});
