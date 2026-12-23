import { describe, expect, it } from 'vitest';
import { AircraftMesh } from '../src/game/chase/aircraft';
import { crownBlocker } from '../src/game/chase/collision';
import { MACHINE_VERTEX } from '../src/game/chase/machine-mesh';
import { buildTitanStanding } from '../src/game/chase/titan-site';
import { treeForm } from '../src/game/chase/tree-mesh';
import { buildWildStanding, wildStandingOf } from '../src/game/chase/wild-site';
import { FIGURE } from '../src/game/figure-scale';
import { CROWN_FORMS, crownFamily } from '../src/game/terrain3d/crowns';
import { buildHeightfield } from '../src/game/terrain3d/heightfield';
import { buildStanding, type Standing } from '../src/game/terrain3d/standing';
import { CANOPY, treeTop, type TreeRegion } from '../src/sim/canopy';
import { HELI_HOME } from '../src/sim/evacuation';
import { HELI, HeliDropSim } from '../src/sim/heli-drop';
import { HELIPAD } from '../src/sim/heli-drop-plan';
import { withRegion, type RegionTerrain } from '../src/sim/region';
import { WORLD } from '../src/sim/resort';
import { normalize, sub } from '../src/sim/geometry';
import { HELI_POINT_SEED, HELI_TITAN_SEED, HELI_TOMAS_SEED } from '../src/sim/scenario';
import { buildScenery } from '../src/sim/scenery';
import { terrainHeight } from '../src/sim/terrain-height';
import { TITAN_PADS, TITAN_TERRAIN, type TitanPadId } from '../src/sim/titan-mountain';
import { LANDING_ZONES, WILD_TERRAIN } from '../src/sim/wild-mountain';
import { expectOk, stepFor, walkTo } from './heli-drive';

type Map3 = 'resort' | 'wild' | 'titan';
const TERRAIN: Record<Map3, RegionTerrain | null> = { resort: null, wild: WILD_TERRAIN, titan: TITAN_TERRAIN };
const groundOf = (region: Map3) => (x: number, y: number): number => withRegion(TERRAIN[region], () => terrainHeight(x, y));
const outside = (t: { x: number; y: number }): boolean => !(t.x > 0 && t.x < WORLD.width && t.y > 0 && t.y < WORLD.height);

/** Every tree the follow camera stands on each map: at the resort the rules' own, and the filler past its edges it draws. */
const stands = new Map<Map3, Standing[]>();
function standing(region: Map3): Standing[] {
  let list = stands.get(region);
  if (!list) {
    list = region === 'wild' ? buildWildStanding() : region === 'titan' ? buildTitanStanding() : buildStanding(buildScenery(), buildHeightfield()).filter((t) => t.fill === 0 || outside(t));
    stands.set(region, list);
  }
  return list;
}
/** How tall the follow camera draws a tree. */
const drawn = (t: Standing): number => CROWN_FORMS[crownFamily(t.name)].height * t.scale * (t.rise ?? 1) * FIGURE.trees;

const blockers = new Map<Map3, (x: number, y: number, h: number, margin: number) => boolean>();
const inCrown = (region: Map3) => {
  let b = blockers.get(region);
  if (!b) {
    b = crownBlocker(standing(region), groundOf(region));
    blockers.set(region, b);
  }
  return b;
};

/** The aircraft as drawn at (x, y), `agl` over the snow: the first of its points inside a drawn crown, or null. */
const mesh = new AircraftMesh();
function struck(region: Map3, x: number, y: number, heading: number, agl: number, rotor: number, every = 3): string | null {
  const ground = groundOf(region);
  const base = ground(x, y);
  mesh.build({ heading, pitch: 0, roll: 0, agl, blades: 0.3, tail: 0, rotor, door: false, low: false, ground: (dx, dy) => ground(x + dx, y + dy) - base });
  const blocked = inCrown(region);
  for (let i = 0; i < mesh.count; i += every) {
    const o = i * MACHINE_VERTEX;
    const px = x + mesh.data[o];
    const py = y + mesh.data[o + 1];
    const pz = base + mesh.data[o + 2];
    if (blocked(px, py, pz, 0)) return `${Math.round(px)},${Math.round(py)} at ${Math.round(pz - ground(px, py))} over the snow`;
  }
  return null;
}

describe('flying over the timber: how tall it is reckoned', () => {
  it('each kind of tree is reckoned at the size the camera draws it, the conifers as the tallest of the three', () => {
    expect(CANOPY.form.conifer).toBe(Math.max(CROWN_FORMS.spruce.height, CROWN_FORMS.fir.height, CROWN_FORMS.pine.height));
    expect(CANOPY.form.old).toBe(CROWN_FORMS.old.height);
    expect(CANOPY.form.young).toBe(CROWN_FORMS.young.height);
    expect(CANOPY.form.alpine).toBe(CROWN_FORMS.alpine.height);
    expect(CANOPY.drawn).toBe(FIGURE.trees);
  });

  it('every tree of the rules, giants and all, is reckoned at least as tall as the camera draws it, on every map', () => {
    const resort = new Map(standing('resort').filter((t) => t.fill === 0).map((t) => [`${t.x},${t.y}`, t]));
    for (const region of ['resort', 'wild', 'titan'] as const) {
      const props = region === 'resort' ? buildScenery() : TERRAIN[region]!.scenery();
      let tallest = 0;
      let reckoned = 0;
      let giants = 0;
      let checked = 0;
      withRegion(TERRAIN[region], () => {
        for (const p of props) {
          if (p.kind === 'rock') continue;
          const stood = region === 'resort' ? resort.get(`${p.pos.x},${p.pos.y}`) : { ...wildStandingOf(p, region), x: p.pos.x, y: p.pos.y, fill: 0 as const };
          expect(stood, `${region} ${p.pos.x},${p.pos.y}`).toBeDefined();
          const h = drawn(stood!);
          const top = treeTop(p, region as TreeRegion);
          expect(top, `${region} ${stood!.name} at ${p.pos.x},${p.pos.y}`).toBeGreaterThanOrEqual(h * (1 - 1e-9));
          // The kinds it knows exactly it reckons exactly: only a fir or a pine is reckoned as tall as a spruce.
          const family = crownFamily(stood!.name);
          if (family === 'spruce' || family === 'old' || family === 'young' || family === 'alpine') expect(top).toBeLessThanOrEqual(h * (1 + 1e-9));
          tallest = Math.max(tallest, h);
          reckoned = Math.max(reckoned, top);
          if ((stood!.rise ?? 1) > 1) giants++;
          checked++;
        }
      });
      expect(checked, region).toBeGreaterThan(200);
      // The giants are in it: a good share of the trees, and the tallest of them as tall as they are drawn.
      expect(giants / checked, region).toBeGreaterThan(0.15);
      expect(reckoned, region).toBeLessThanOrEqual(tallest * 1.05);
    }
  });

  it('the resort’s filler timber past its edges stands inside the box reckoned for it, none of it taller than reckoned', () => {
    const S = CANOPY.skirt;
    const filler = standing('resort').filter((t) => t.fill !== 0);
    expect(filler.length).toBeGreaterThan(100);
    let tallest = 0;
    for (const t of filler) {
      expect(t.x, t.name).toBeGreaterThanOrEqual(S.x0);
      expect(t.x, t.name).toBeLessThanOrEqual(S.x1);
      expect(t.y, t.name).toBeGreaterThanOrEqual(S.y0);
      expect(t.y, t.name).toBeLessThanOrEqual(S.y1);
      expect(drawn(t), `${t.name} at ${Math.round(t.x)},${Math.round(t.y)}`).toBeLessThanOrEqual(S.tallest);
      tallest = Math.max(tallest, drawn(t));
    }
    expect(tallest).toBeGreaterThan(S.tallest * 0.85);
  });

  it('looks out as far as any crown could reach under any part of the aircraft, rotor and tail and all', () => {
    mesh.build({ heading: 0.3, pitch: 0, roll: 0, agl: 0, blades: 0, tail: 0, rotor: 1, door: false, low: false, ground: () => 0 });
    let extent = 0;
    for (let i = 0; i < mesh.count; i++) extent = Math.max(extent, Math.hypot(mesh.data[i * MACHINE_VERTEX], mesh.data[i * MACHINE_VERTEX + 1]));
    let crown = 0;
    for (const region of ['resort', 'wild', 'titan'] as const) {
      for (const t of standing(region)) {
        const form = treeForm(t.name);
        if (form) crown = Math.max(crown, form.width * 0.5 * form.spread * t.scale);
      }
    }
    expect(extent).toBeGreaterThan(100);
    expect(HELI.canopy.reach).toBeGreaterThanOrEqual(extent + crown);
  });
});

describe('flying over the timber: what is flown', () => {
  it('sets down and lifts off straight up and down on every pad, through no tree at any height', () => {
    // Any way round on a pad in the backcountry, where it sets down however it came in; on the resort's own pad the
    // way the pad has it, nose up the valley, with the timber close behind it to the north and east.
    const round = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
    const pads: [Map3, string, { x: number; y: number }, readonly number[]][] = [
      ['resort', 'helipad', HELIPAD.pos, [Math.atan2(HELIPAD.facing.y, HELIPAD.facing.x)]],
      ['resort', 'medevac home', HELI_HOME, round],
      ...Object.values(LANDING_ZONES).map((z): [Map3, string, { x: number; y: number }, readonly number[]] => ['wild', z.id, z.pos, round]),
      ...(Object.keys(TITAN_PADS) as TitanPadId[]).map((id): [Map3, string, { x: number; y: number }, readonly number[]] => ['titan', id, TITAN_PADS[id].pos, round]),
    ];
    const hits: string[] = [];
    for (const [region, name, at, headings] of pads) {
      for (const heading of headings) {
        for (let agl = 0; agl <= 360; agl += 20) {
          const hit = struck(region, at.x, at.y, heading, agl, 1);
          if (hit) hits.push(`${name} heading ${heading.toFixed(2)} at ${agl}: ${hit}`);
        }
      }
    }
    expect(hits).toEqual([]);
  });

  /** Steps the day on, and checks the aircraft as drawn against the drawn trees every half second it is over a map. */
  function fly(sim: HeliDropSim, seconds: number, until: () => boolean, seen: { checks: number; high: number }, each?: (t: number) => void): void {
    for (let t = 0; t < seconds && !until(); t += 0.1) {
      each?.(t);
      sim.step(0.1);
      const h = sim.hd.heli;
      if (h.region === 'transit' || Math.round(t * 10) % 5 !== 0) continue;
      const region = h.region as Map3;
      if (!TERRAIN.hasOwnProperty(region)) continue;
      const hit = struck(region, h.pos.x, h.pos.y, h.heading, h.agl, h.rotor, 5);
      expect(hit, `${region} ${h.phase} (${h.status}) agl ${Math.round(h.agl)} at ${Math.round(h.pos.x)},${Math.round(h.pos.y)}: ${hit}`).toBeNull();
      seen.checks++;
      seen.high = Math.max(seen.high, h.agl);
    }
  }

  it('Keep Up with Tomas: off the resort pad, over the timber to the Wild Mountain, and down on its pad', () => {
    const sim = new HeliDropSim(HELI_TOMAS_SEED);
    stepFor(sim, 3);
    walkTo(sim, sim.state.moxie.pos, 20);
    expectOk(sim.readyMoxie(), 'Moxie');
    sim.dismissExplanation();
    walkTo(sim, sim.hd.heli.pos, 40);
    expectOk(sim.takeBriefing(), 'briefing');
    sim.dismissExplanation();
    expectOk(sim.board(), 'board');
    sim.dismissExplanation();
    const seen = { checks: 0, high: 0 };
    fly(sim, 600, () => sim.hd.stage === 'descent', seen);
    expect(sim.hd.stage).toBe('descent');
    expect(seen.checks).toBeGreaterThan(60);
    expect(seen.high).toBeGreaterThan(200);
  }, 300000);

  it('Moxie Takes Point: out to the Wild Mountain, the air search low along the tree line, and down by the slide', () => {
    const sim = new HeliDropSim(HELI_POINT_SEED);
    const seen = { checks: 0, high: 0 };
    // Moxie runs to the aircraft, which loads all three.
    for (let t = 0; t < 40 && sim.hd.stage === 'helipad'; t += 1 / 30) {
      sim.setDogInput({ ...normalize(sub(sim.hd.heli.pos, sim.state.moxie.pos)) });
      sim.step(1 / 30);
    }
    sim.setDogInput({ x: 0, y: 0 });
    expect(sim.hd.stage).toBe('flight-out');
    // She barks at the window along the tree line, as a player who is looking would, until the slide is found.
    fly(sim, 600, () => sim.hd.point?.phase === 'rescue', seen, (t) => sim.setDogInput({ x: 0, y: 0, bark: Math.floor(t * 2) % 2 === 0 }));
    expect(sim.hd.point?.phase).toBe('rescue');
    sim.setDogInput({ x: 0, y: 0 });
    fly(sim, 60, () => sim.hd.heli.phase === 'landed', seen);
    expect(seen.checks).toBeGreaterThan(60);
  }, 300000);

  it('Titan Mountain: off the lodge pad at first light, up past the giants, and down on the pad chosen', () => {
    const sim = new HeliDropSim(HELI_TITAN_SEED);
    const seen = { checks: 0, high: 0 };
    fly(sim, 900, () => !!sim.hd.titan?.board, seen);
    expect(sim.hd.titan?.board).toBeTruthy();
    expectOk(sim.chooseTitanPad('west-shoulder-lz' as TitanPadId), 'pad');
    fly(sim, 600, () => sim.hd.stage === 'descent', seen);
    expect(sim.hd.stage).toBe('descent');
    expect(seen.checks).toBeGreaterThan(60);
  }, 300000);
});
