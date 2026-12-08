import { afterEach, describe, expect, test } from 'vitest';
import type { NavHost, NavView } from '../src/app/cat-nav';
import { navAid, navView, setNavAid, toggleNavAid } from '../src/app/cat-nav';
import type { MiniCtx, NavInk } from '../src/game/nav-overlay';
import { MINIMAP_ZOOM, NAV_COLOR, drawNavMinimap, drawNavOverlay, minimapWindow, wedge } from '../src/game/nav-overlay';
import { dist, pointAlong } from '../src/sim/geometry';
import { MissionSim } from '../src/sim/mission';
import { EDGES, NODES, WORLD } from '../src/sim/resort';
import { DEFAULT_SEED } from '../src/sim/scenario';
import { nodeTarget, signposts } from '../src/sim/wayfinding';
import { TURN_ARROW, navCard, navLines, navNote, navRow, steerText } from '../src/ui/nav-panels';

afterEach(() => setNavAid('guided'));

const LODGE_APPROACH = pointAlong(EDGES.find((edge) => edge.id === 'base-flats-hut')!.points, 60);

function host(over: { driving?: boolean; target?: 'waypoint' | 'none' } = {}): NavHost & { sim: MissionSim } {
  const sim = new MissionSim(DEFAULT_SEED);
  const s = sim.state;
  for (const id of Object.keys(s.zones) as (keyof typeof s.zones)[]) s.zones[id].status = 'open';
  s.debris = [];
  s.player.mode = over.driving === false ? 'foot' : 'snowcat';
  s.cat.pos = { ...LODGE_APPROACH };
  s.cat.facing = { x: 0, y: -1 };
  s.waypoint = over.target === 'none' ? null : ({ pos: { ...NODES['bowl-bench'] }, label: 'Bowl Bench', landmarkId: null } as unknown as typeof s.waypoint);
  return { sim, now: 0 };
}

const burial = (edgeId: string) => {
  const road = EDGES.find((e) => e.id === edgeId)!;
  const at = road.points[Math.floor(road.points.length / 2)];
  return { zoneId: 'north-bowl', kind: 'natural', coverage: 0.9, polygon: [{ x: at.x - 60, y: at.y - 60 }, { x: at.x + 60, y: at.y - 60 }, { x: at.x + 60, y: at.y + 60 }, { x: at.x - 60, y: at.y + 60 }] };
};

describe('the shared readout', () => {
  test('nothing to navigate unless the player is driving the snowcat, but closures are always known', () => {
    const h = host({ driving: false });
    h.sim.state.zones['north-bowl'].status = 'closed';
    const view = navView(h);
    expect(view.driving).toBe(false);
    expect(view.nav).toBeNull();
    expect(view.closures.map((c) => c.edgeId)).toEqual(['bowl-traverse']);
  });

  test('driving: the readout is for the snowcat, to the driver’s target, from where the machine is', () => {
    const h = host();
    const view = navView(h);
    expect(view.driving).toBe(true);
    expect(view.aid).toBe('guided');
    expect(view.nav).toMatchObject({ mode: 'snowcat', reachable: true });
    expect(view.nav!.target.name).toBe('Bowl Bench');
    expect(view.nav!.next!.text).toBe('Sharp left onto Homeward');
    expect(view.cat.pos).toEqual(LODGE_APPROACH);
    expect(view.cat.pos).not.toBe(h.sim.state.cat.pos);
  });

  test('it is worked out a few times a second, and at once when the machine moves, turns, or anything shuts', () => {
    const h = host();
    const first = navView(h);
    h.now = 0.1;
    expect(navView(h)).toBe(first);
    h.now = 0.3;
    const second = navView(h);
    expect(second).not.toBe(first);
    expect(navView(h)).toBe(second);

    h.sim.state.cat.pos = { x: LODGE_APPROACH.x - 8, y: LODGE_APPROACH.y };
    const moved = navView(h);
    expect(moved).not.toBe(second);
    expect(moved.cat.pos.x).toBe(LODGE_APPROACH.x - 8);

    h.sim.state.cat.facing = { x: 1, y: 0 };
    const turned = navView(h);
    expect(turned).not.toBe(moved);
    expect(turned.nav!.heading.cardinal).toBe('E');

    h.sim.state.zones['spruce-glades'].status = 'closed';
    const closed = navView(h);
    expect(closed).not.toBe(turned);
    expect(closed.closures.map((c) => c.edgeId)).toEqual(['cache-cutoff']);

    h.sim.state.player.mode = 'foot';
    expect(navView(h).driving).toBe(false);

    // A new shift starts clean, even with the clock back at zero.
    const other = host();
    expect(navView(other)).not.toBe(first);
  });

  test('the mission can name the target itself', () => {
    const h: NavHost = { ...host({ target: 'none' }), catTarget: () => nodeTarget('aid') };
    expect(navView(h).nav!.target).toMatchObject({ name: 'Base Aid Station', node: 'aid' });
    const none: NavHost = { ...host(), catTarget: () => null };
    expect(navView(none).nav).toBeNull();
  });

  test('the marker preference: guided by default, signs only on request, and the readout follows it', () => {
    const h = host();
    expect(navAid()).toBe('guided');
    const guided = navView(h);
    expect(toggleNavAid()).toBe('signs');
    expect(navAid()).toBe('signs');
    const signs = navView(h);
    expect(signs).not.toBe(guided);
    expect(signs.aid).toBe('signs');
    // Either way the readout itself is whole: only what is drawn changes.
    expect(signs.nav!.next).toEqual(guided.nav!.next);
    expect(toggleNavAid()).toBe('guided');
  });
});

// A record of everything drawn, in order, with the style it was drawn in.
type Mark = { op: string; color: number; width: number; points: { x: number; y: number }[]; r?: number };
function ink(): { g: NavInk; marks: Mark[] } {
  const marks: Mark[] = [];
  let line = { width: 0, color: 0 };
  let fill = 0;
  const g: NavInk = {
    lineStyle: (width, color) => { line = { width, color }; },
    fillStyle: (color) => { fill = color; },
    strokePoints: (points) => { marks.push({ op: 'strokePoints', color: line.color, width: line.width, points: points.map((p) => ({ ...p })) }); },
    fillPoints: (points) => { marks.push({ op: 'fillPoints', color: fill, width: 0, points: points.map((p) => ({ ...p })) }); },
    lineBetween: (x1, y1, x2, y2) => { marks.push({ op: 'line', color: line.color, width: line.width, points: [{ x: x1, y: y1 }, { x: x2, y: y2 }] }); },
    strokeCircle: (x, y, r) => { marks.push({ op: 'strokeCircle', color: line.color, width: line.width, points: [{ x, y }], r }); },
    fillCircle: (x, y, r) => { marks.push({ op: 'fillCircle', color: fill, width: 0, points: [{ x, y }], r }); },
  };
  return { g, marks };
}

describe('the Operations Map overlay', () => {
  test('on foot it draws nothing at all: the map is as it was', () => {
    const { g, marks } = ink();
    drawNavOverlay(g, navView(host({ driving: false })), 1, 0, true);
    expect(marks).toEqual([]);
  });

  test('driving, guided: the road ahead, the next junction and its way out, the destination, the signs, the snowcat', () => {
    const view = navView(host());
    const nav = view.nav!;
    const { g, marks } = ink();
    drawNavOverlay(g, view, 2, 0, true);

    const route = marks.filter((m) => m.op === 'strokePoints');
    expect(route.length).toBe(2);
    expect(route[0].points).toEqual(nav.path);
    expect(route.map((m) => m.color)).toEqual([NAV_COLOR.ink, NAV_COLOR.route]);
    expect(route[0].width).toBeGreaterThan(route[1].width);

    const rings = marks.filter((m) => m.op === 'strokeCircle');
    expect(rings.length).toBe(2);
    for (const ring of rings) expect(ring.points[0]).toEqual(nav.next!.pos);

    // The pointer out of the junction lies down the road that is taken, not the one arrived by.
    const pointers = marks.slice(0, -2).filter((m) => m.op === 'fillPoints' && m.points.length === 4 && dist(m.points[2], nav.next!.pos) < 60);
    expect(pointers.length).toBe(2);
    const out = pointers[0].points[0];
    const homeward = EDGES.find((e) => e.id === 'homeward-base')!;
    const along = homeward.a === 'plaza' ? homeward.points[1] : homeward.points[homeward.points.length - 2];
    expect((out.x - NODES.plaza.x) * (along.x - NODES.plaza.x) + (out.y - NODES.plaza.y) * (along.y - NODES.plaza.y)).toBeGreaterThan(0);

    // The destination is marked where it is.
    const end = marks.filter((m) => m.op === 'fillCircle' && dist(m.points[0], NODES['bowl-bench']) < 1);
    expect(end.length).toBe(1);

    // A glyph for every posted sign: a staff and two pennant fills each.
    for (const post of signposts()) {
      expect(marks.some((m) => m.op === 'line' && m.points[0].x === post.pos.x && Math.abs(m.points[0].y - post.pos.y) < 4), post.id).toBe(true);
    }

    // Last of all, the snowcat's pointer, aimed the way it faces (north).
    const last = marks[marks.length - 1];
    expect(last).toMatchObject({ op: 'fillPoints', color: NAV_COLOR.route });
    expect(last.points[0].x).toBeCloseTo(view.cat.pos.x, 6);
    expect(last.points[0].y).toBeLessThan(view.cat.pos.y);

    // Marks keep their size on the glass: drawn at twice the pixel size, the route is twice as wide.
    const one = ink();
    drawNavOverlay(one.g, view, 1, 0, true);
    expect(one.marks.filter((m) => m.op === 'strokePoints')[1].width * 2).toBeCloseTo(route[1].width, 6);
  });

  test('signs only: the signs, the destination and the snowcat are drawn, the road and the junction ring are not', () => {
    setNavAid('signs');
    const view = navView(host());
    const { g, marks } = ink();
    drawNavOverlay(g, view, 1, 0, true);
    expect(marks.filter((m) => m.op === 'strokePoints')).toEqual([]);
    expect(marks.filter((m) => m.op === 'strokeCircle')).toEqual([]);
    expect(marks.some((m) => m.op === 'fillCircle' && dist(m.points[0], NODES['bowl-bench']) < 1)).toBe(true);
    expect(marks[marks.length - 1]).toMatchObject({ op: 'fillPoints', color: NAV_COLOR.route });
    expect(marks.filter((m) => m.op === 'line').length).toBeGreaterThanOrEqual(signposts().length);
  });

  test('a closed trail is dashed in red along its length with a no-entry mark on it, in either mode', () => {
    for (const aid of ['guided', 'signs'] as const) {
      setNavAid(aid);
      const h = host();
      h.sim.state.zones['north-bowl'].status = 'closed';
      const view = navView(h);
      const { g, marks } = ink();
      drawNavOverlay(g, view, 1, 0, true);
      const closure = view.closures[0];
      const traverse = EDGES.find((e) => e.id === 'bowl-traverse')!;
      const dashes = marks.filter((m) => m.op === 'line' && m.color === NAV_COLOR.closed);
      expect(dashes.length).toBeGreaterThan(10);
      // Every dash lies on the closed trail.
      for (const d of dashes) {
        const near = Math.min(...traverse.points.map((p) => dist(p, d.points[0])));
        expect(near).toBeLessThan(traverse.length);
      }
      const total = dashes.reduce((sum, d) => sum + dist(d.points[0], d.points[1]), 0);
      expect(total).toBeGreaterThan(traverse.length * 0.4);
      expect(total).toBeLessThan(traverse.length * 0.8);
      expect(marks.some((m) => m.op === 'fillCircle' && m.color === NAV_COLOR.closed && dist(m.points[0], closure.at) < 1e-6), aid).toBe(true);
    }
  });

  test('the junction ring breathes, and holds still under reduced motion', () => {
    const view = navView(host());
    const radius = (time: number, still: boolean): number => {
      const { g, marks } = ink();
      drawNavOverlay(g, view, 1, time, still);
      return marks.find((m) => m.op === 'strokeCircle')!.r!;
    };
    expect(radius(0.1, true)).toBe(radius(0.6, true));
    expect(radius(0.1, false)).not.toBe(radius(0.6, false));
  });

  test('a pointer has its tip ahead and its barbs behind, whichever way it points', () => {
    for (const dir of [{ x: 1, y: 0 }, { x: 0, y: -1 }, { x: -0.6, y: 0.8 }]) {
      const [tip, left, notch, right] = wedge({ x: 10, y: 20 }, dir, 10, 4);
      expect(tip.x).toBeCloseTo(10 + dir.x * 10, 6);
      expect(tip.y).toBeCloseTo(20 + dir.y * 10, 6);
      for (const p of [left, notch, right]) expect((p.x - 10) * dir.x + (p.y - 20) * dir.y).toBeLessThan(0);
      expect(dist(left, right)).toBeCloseTo(8, 6);
    }
    // No heading at all still draws something sensible.
    expect(wedge({ x: 0, y: 0 }, { x: 0, y: 0 }, 10, 4)[0]).toEqual({ x: 0, y: -10 });
  });
});

describe('the minimap', () => {
  const size = { w: 150, h: 225 };

  test('on foot it shows the whole mountain, exactly as before', () => {
    expect(minimapWindow(navView(host({ driving: false })), size)).toEqual({ x: 0, y: 0, w: WORLD.width, h: WORLD.height, k: size.w / WORLD.width });
  });

  test('driving, it closes in on the snowcat and the road ahead, north up, never off the mountain', () => {
    const h = host();
    const view = navView(h);
    const win = minimapWindow(view, size);
    expect(win.w).toBe(WORLD.width / MINIMAP_ZOOM);
    expect(win.h).toBe(WORLD.height / MINIMAP_ZOOM);
    expect(win.k).toBeCloseTo((size.w / WORLD.width) * MINIMAP_ZOOM, 9);
    expect(win.k * win.h).toBeCloseTo(size.h, 6);
    expect(win.x).toBeGreaterThanOrEqual(0);
    expect(win.y).toBeGreaterThanOrEqual(0);
    expect(win.x + win.w).toBeLessThanOrEqual(WORLD.width);
    expect(win.y + win.h).toBeLessThanOrEqual(WORLD.height);
    const inside = (p: { x: number; y: number }) => p.x >= win.x && p.x <= win.x + win.w && p.y >= win.y && p.y <= win.y + win.h;
    expect(inside(view.cat.pos)).toBe(true);
    expect(inside(view.nav!.next!.pos)).toBe(true);

    // Wherever the machine is on the road network the window holds it.
    for (const edge of EDGES) {
      for (const p of edge.points) {
        h.sim.state.cat.pos = { ...p };
        h.now += 1;
        const at = navView(h);
        const w = minimapWindow(at, size);
        expect(p.x >= w.x && p.x <= w.x + w.w && p.y >= w.y && p.y <= w.y + w.h, edge.id).toBe(true);
        expect(w.x >= 0 && w.y >= 0 && w.x + w.w <= WORLD.width && w.y + w.h <= WORLD.height, edge.id).toBe(true);
      }
    }
  });

  type Stroke = { kind: 'stroke' | 'fill'; style: string; width: number; dash: number[]; path: [string, ...number[]][] };
  function canvas(): { ctx: MiniCtx; drawn: Stroke[] } {
    const drawn: Stroke[] = [];
    let path: [string, ...number[]][] = [];
    let dash: number[] = [];
    const ctx = {
      lineWidth: 1, strokeStyle: '', fillStyle: '', lineJoin: 'miter', lineCap: 'butt',
      beginPath: () => { path = []; },
      moveTo: (x: number, y: number) => { path.push(['M', x, y]); },
      lineTo: (x: number, y: number) => { path.push(['L', x, y]); },
      closePath: () => { path.push(['Z']); },
      arc: (x: number, y: number, r: number) => { path.push(['A', x, y, r]); },
      setLineDash: (d: number[]) => { dash = [...d]; },
      stroke: () => { drawn.push({ kind: 'stroke', style: String(ctx.strokeStyle), width: ctx.lineWidth, dash, path: [...path] }); },
      fill: () => { drawn.push({ kind: 'fill', style: String(ctx.fillStyle), width: 0, dash, path: [...path] }); },
    };
    return { ctx: ctx as unknown as MiniCtx, drawn };
  }
  const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

  test('on foot nothing is added to it', () => {
    const { ctx, drawn } = canvas();
    drawNavMinimap(ctx, navView(host({ driving: false })), 10);
    expect(drawn).toEqual([]);
  });

  test('driving, guided: the road, the junction ring, the destination and the heading pointer', () => {
    const view = navView(host());
    const nav = view.nav!;
    const { ctx, drawn } = canvas();
    drawNavMinimap(ctx, view, 10);
    const road = drawn.filter((d) => d.kind === 'stroke' && d.path.length === nav.path.length && d.path[0][1] === nav.path[0].x);
    expect(road.map((d) => d.style)).toEqual([css(NAV_COLOR.ink), css(NAV_COLOR.route)]);
    expect(road[0].width).toBeGreaterThan(road[1].width);
    expect(drawn.some((d) => d.kind === 'stroke' && d.path[0][0] === 'A' && d.path[0][1] === nav.next!.pos.x && d.path[0][2] === nav.next!.pos.y)).toBe(true);
    expect(drawn.some((d) => d.kind === 'fill' && d.style === css(NAV_COLOR.route) && d.path.length === 5 && Math.abs((d.path[1][1] as number) - 10 * 4.6 - nav.target.pos.x) < 1e-6)).toBe(true);
    const pointer = drawn.filter((d) => d.kind === 'fill').pop()!;
    expect(pointer.path[0][1]).toBeCloseTo(view.cat.pos.x, 6);
    expect(pointer.path[0][2]).toBeCloseTo(view.cat.pos.y - 85, 6);
    expect(drawn.every((d) => d.dash.length === 0)).toBe(true);
  });

  test('signs only: no road and no ring, but the destination and the pointer stay', () => {
    setNavAid('signs');
    const view = navView(host());
    const { ctx, drawn } = canvas();
    drawNavMinimap(ctx, view, 10);
    expect(drawn.some((d) => d.path.length === view.nav!.path.length && d.path.length > 5)).toBe(false);
    expect(drawn.some((d) => d.path[0][0] === 'A')).toBe(false);
    expect(drawn.filter((d) => d.kind === 'fill').length).toBe(2);
  });

  test('a closed trail is dashed in red and crossed out', () => {
    const h = host();
    h.sim.state.zones['spruce-glades'].status = 'needs-recheck';
    const view = navView(h);
    const { ctx, drawn } = canvas();
    drawNavMinimap(ctx, view, 10);
    const cutoff = EDGES.find((e) => e.id === 'cache-cutoff')!;
    const dashed = drawn.filter((d) => d.dash.length > 0);
    expect(dashed.length).toBe(1);
    expect(dashed[0].style).toBe(css(NAV_COLOR.closed));
    expect(dashed[0].path.length).toBe(cutoff.points.length);
    const cross = drawn.filter((d) => d.kind === 'stroke' && d.path.length === 4 && d.path[0][0] === 'M' && d.path[2][0] === 'M');
    expect(cross.length).toBe(2);
    const at = view.closures[0].at;
    expect(((cross[0].path[0][1] as number) + (cross[0].path[1][1] as number)) / 2).toBeCloseTo(at.x, 6);
  });
});

describe('the navigation card', () => {
  const count = (html: string, needle: string): number => html.split(needle).length - 1;

  test('on foot there is no card', () => {
    const view = navView(host({ driving: false }));
    expect(navCard(view)).toBe('');
    expect(navLines(view)).toEqual([]);
  });

  test('driving: the next junction and its turn, the destination and distance, the heading, and the preference', () => {
    const view = navView(host());
    const nav = view.nav!;
    const html = navCard(view);
    expect(html).toContain('Sharp left onto Homeward');
    expect(html).toContain('in 60 m');
    expect(html).toContain('Bowl Bench');
    expect(html).toContain('4.2 km');
    expect(html).toContain('<b>N</b> 000°');
    expect(html).toContain('On Base Flats');
    expect(html).toContain('Signposted');
    expect(html).toContain(`rotate(${TURN_ARROW['sharp-left']})`);
    expect(html).toContain('data-act="nav-aid"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('Route line on');
    expect(html).not.toContain('navcard__closures');
    expect(count(html, '<section')).toBe(1);
    expect(count(html, '</section>')).toBe(1);
    expect(navLines(view)).toEqual(['Sharp left onto Homeward · 60 m', 'Bowl Bench · 4.2 km', `Heading N 000° · ${steerText(nav)}`]);
  });

  test('the steering line: on the line, a correction, or turn round', () => {
    const h = host();
    const road = EDGES.find((e) => e.id === 'homeward-mid')!;
    const mid = Math.floor(road.points.length / 2);
    const here = road.points[mid];
    // Homeward runs from the junction down to the lodge: back up it is toward the earlier point.
    const up = { x: road.points[mid - 1].x - here.x, y: road.points[mid - 1].y - here.y };
    const set = (facing: { x: number; y: number }): NavView => {
      h.sim.state.cat.pos = { ...here };
      h.sim.state.cat.facing = facing;
      h.now += 1;
      return navView(h);
    };
    expect(steerText(set(up).nav!)).toBe('On the line');
    const right = steerText(set({ x: up.x + up.y * 0.9, y: up.y - up.x * 0.9 }).nav!);
    expect(right).toMatch(/^Road bears \d+° (left|right)$/);
    const away = set({ x: -up.x, y: -up.y });
    expect(away.nav!.reversed).toBe(true);
    expect(steerText(away.nav!)).toBe('Turn round: the road runs behind you');
    expect(navCard(away)).toContain('is-reversed');
    expect(navCard(away, { form: 'compact' })).toContain('Turn round');
  });

  test('closures are listed as the maps show them, and the one that turned the drive aside stands out', () => {
    const h = host();
    h.sim.state.zones['north-bowl'].status = 'closed';
    h.sim.state.debris = [burial('homeward-mid')] as unknown as typeof h.sim.state.debris;
    const view = navView(h);
    const html = navCard(view);
    expect(view.nav!.detour).toBe(true);
    expect(html).toContain('Detour: the short way is shut.');
    expect(html).toContain('Bowl Traverse closed: North Bowl');
    expect(html).toContain('Homeward buried');
    expect(count(html, 'navcard__shut')).toBe(2);
    expect(count(html, 'is-detour')).toBe(1);
    expect(html).toMatch(/is-detour" data-key="homeward-mid"/);
    expect(navLines(view)).toContain('Detour: the short way is shut');
  });

  test('a road that stops short, and no road at all', () => {
    const h = host();
    h.sim.state.debris = [burial('high-traverse-west')] as unknown as typeof h.sim.state.debris;
    const short = navView(h);
    expect(short.nav!.reachable).toBe(true);
    expect(navCard(short)).toMatch(/The road stops \d+ m short of Bowl Bench\./);
    expect(short.nav!.next!.turn).not.toBe('arrive');

    h.sim.state.debris = [burial('high-traverse-east')] as unknown as typeof h.sim.state.debris;
    h.now += 1;
    const blocked = navView(h);
    expect(blocked.nav!.reachable).toBe(false);
    const html = navCard(blocked);
    expect(html).toContain('navcard--blocked');
    expect(html).toContain('No open cat road to Bowl Bench');
    expect(html).toContain('High Traverse buried');
    expect(html).toContain('<b>N</b> 000°');
  });

  test('no destination yet: the card says how to set one', () => {
    const view = navView(host({ target: 'none' }));
    expect(view.nav).toBeNull();
    const html = navCard(view);
    expect(html).toContain('No destination set');
    expect(html).toContain('data-act="nav-aid"');
    expect(navLines(view)[0]).toBe('No destination set');
  });

  test('signs only says so, and drops the hint that the junction’s board is lit', () => {
    setNavAid('signs');
    const html = navCard(navView(host()));
    expect(html).toContain('Signs only');
    expect(html).toContain('aria-pressed="false"');
    expect(html).not.toContain('Signposted');
    expect(html).toContain('Sharp left onto Homeward');
  });

  test('the narrow form is one row: the turn, both distances, the compass, the preference', () => {
    const html = navCard(navView(host()), { form: 'compact' });
    expect(html).toContain('navcard--compact');
    expect(html).toContain('Sharp left onto Homeward');
    expect(html).toContain('60 m · Bowl Bench 4.2 km');
    expect(html).toContain('<b>N</b> 000°');
    expect(html).toContain('data-act="nav-aid"');
    expect(html).not.toContain('navcard__head');
    expect(html).not.toContain('navcard__closures');
  });

  test('beside the minimap: a tall card with the turn, the destination, the heading, one note and the preference', () => {
    const h = host();
    h.sim.state.zones['north-bowl'].status = 'closed';
    const view = navView(h);
    const html = navCard(view, { form: 'side' });
    expect(html).toContain('navcard--side');
    expect(html).toContain('<b class="navcard__far">60 m</b>');
    expect(html).toContain('Sharp left onto Homeward');
    expect(html).toMatch(/<i>To<\/i> <b>Bowl Bench<\/b> <span>4\.2 km<\/span>/);
    expect(html).toContain('<b>N</b> 000°');
    expect(html).toContain(`<p class="navcard__note">${steerText(view.nav!)}</p>`);
    // The map beside it shows which trail: the card only says that one is shut.
    expect(html).toContain('Bowl Traverse closed</p>');
    expect(html).toContain('title="Bowl Traverse closed: North Bowl"');
    expect(html).not.toContain('navcard__closures');
    expect(html).not.toContain('navcard__head');
    expect(html).toContain('data-act="nav-aid"');
    expect(count(html, '<section')).toBe(1);
    expect(count(html, '</section>')).toBe(1);

    h.sim.state.zones['spruce-glades'].status = 'closed';
    h.now += 1;
    expect(navCard(navView(h), { form: 'side' })).toContain('2 trails closed');

    // No destination, and no road: the side card still stands, with the preference at its foot.
    const idle = navCard(navView(host({ target: 'none' })), { form: 'side' });
    expect(idle).toContain('navcard--side');
    expect(idle).toContain('No destination set');
    expect(idle).toContain('data-act="nav-aid"');
    h.sim.state.debris = [burial('high-traverse-east')] as unknown as typeof h.sim.state.debris;
    h.now += 1;
    const blocked = navCard(navView(h), { form: 'side' });
    expect(blocked).toContain('navcard--side navcard--blocked');
    expect(blocked).toContain('No open cat road to Bowl Bench');
  });

  test('the one note: turn round, then a road that stops short, then a detour, else how the road bears', () => {
    const h = host();
    const open = navView(h).nav!;
    expect(navNote(open)).toEqual({ text: steerText(open), warn: false });
    expect(navNote({ ...open, detour: true })).toEqual({ text: 'Detour: short way shut', warn: true });
    expect(navNote({ ...open, detour: true, beyond: 310 })).toEqual({ text: 'Road stops 310 m short', warn: true });
    expect(navNote({ ...open, detour: true, beyond: 310, reversed: true })).toEqual({ text: 'Turn round', warn: true });
    expect(navCard({ ...navView(h), nav: { ...open, detour: true } }, { form: 'compact' })).toContain('Detour: short way shut');
  });

  test('the card stands beside the minimap when there are both, and alone otherwise', () => {
    expect(navRow('<section></section>', '<button></button>')).toBe('<div class="navrow" data-key="navrow"><section></section><button></button></div>');
    expect(navRow('', '<button></button>')).toBe('<button></button>');
    expect(navRow('<section></section>', '')).toBe('<section></section>');
    expect(navRow('', '')).toBe('');
  });

  test('names are escaped', () => {
    const h = host();
    h.sim.state.waypoint = { pos: { ...NODES.cache }, label: '<b>"Cache" & co</b>', landmarkId: null } as unknown as typeof h.sim.state.waypoint;
    const html = navCard(navView(h));
    expect(html).not.toContain('<b>"Cache"');
    expect(html).toContain('&lt;b&gt;&quot;Cache&quot; &amp; co&lt;/b&gt;');
  });
});
