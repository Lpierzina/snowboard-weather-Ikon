// Raises the resort's buildings and lift terminals from their plans in sim/buildings.ts.
//
// Each one keeps the identity the painted map gave it: the timber lodge with its lit great-hall gable, the red
// Patrol Hut with the amber shield and pennant, the white Base Aid Station with the teal plus, the stone cache
// under a slab of snow, the steel cannon shed. What this adds is the building itself, sized for a person: walls
// on a stone footing that follows the ground, a floor level with the snow at the door, a snow-loaded roof with
// eaves, and a lit doorway under a canopy facing the way people arrive.
//
// Walls, roofs, lit doors and windows are the shell. Trim, frames, brackets and fittings are fine work, filed
// per building so a view can leave them out from far away.

import type { Entrance, EntranceKind, GroundAt, PlanShape, Rect, Side, TerminalPlan } from '../../sim/buildings';
import { APRON, BUILDING_PLANS, SIDE_NORMAL, doorCentre, entranceApron, floorLevel, massRect, sillLevel } from '../../sim/buildings';
import { APRES_FURNITURE, TITAN_APRES, TITAN_BUILDINGS, apresDeckTop, type TitanBuilding } from '../../sim/titan-mountain';
import { PAL } from '../art/palette';
import { CABLE_OFFSET } from './lift-model';
import type { Point, RGB, SolidMesh } from './mesh';
import type { StructureLight, StructureShadow } from './shadows';

const rgb = (color: string): RGB => {
  const n = parseInt(color.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};

const TIMBER = rgb(PAL.timber);
const TIMBER_DARK = rgb(PAL.timberDark);
const TIMBER_LIGHT = rgb(PAL.timberLight);
const STONE = rgb(PAL.stone);
const STONE_DARK = rgb(PAL.stoneDark);
const STEEL = rgb(PAL.steel);
const STEEL_DARK = rgb(PAL.steelDark);
const AMBER = rgb(PAL.amber);
const AMBER_DARK = rgb(PAL.amberDark);
const TEAL = rgb(PAL.teal);
const TEAL_DARK = rgb(PAL.tealDark);
const RED = rgb(PAL.patrolRed);
const INK = rgb(PAL.ink);
const GLASS = rgb(PAL.window);
const LAMP = rgb(PAL.windowHot);
const HUT_RED = rgb('#8a3b2c');
const HUT_GABLE = rgb('#a4493a');
const AID_WHITE: RGB = [0.84, 0.87, 0.90];
const CANNON_BLUE = rgb('#5d6b82');
const CREAM = rgb('#f3ead2');
const SNOW: RGB = [0.88, 0.93, 0.97];
const SNOW_EDGE: RGB = [0.78, 0.85, 0.93];
const PACKED: RGB = [0.80, 0.86, 0.93];
const FASCIA: RGB = [0.30, 0.37, 0.42];
const METAL: RGB = [0.27, 0.32, 0.35];
const SOFFIT: RGB = [0.24, 0.17, 0.13];

/** How far fine work is worth drawing from, in world units: beyond it a door frame is under two pixels wide. */
export const DETAIL_REACH = 1000;
/** The stone course that shows under the siding. */
const FOOTING = 7;
/** How far a footing goes below the lowest snow at its walls: the ground model and the picture never part. */
const BURY = 14;

interface MassLook {
  siding: RGB;
  gable?: RGB;
  footing: RGB;
  trim?: RGB;
  /** A painted course above the footing. */
  band?: RGB;
  bandGlow?: number;
  /** Roof: snow depth, eave overhang, and the overhang past each gable end (0 where the end is inside another mass). */
  snow?: number;
  eave?: number;
  rake?: readonly [number, number];
}

interface DoorLook {
  /** The leaf: lit glass, or a solid door with a lit light over it. */
  leaf: RGB;
  glow: number;
  frame: RGB;
  frameGlow?: number;
  kick?: RGB;
  /** How far the canopy stands out over the door. 0 where an eave already covers it. */
  canopy: number;
  canopyEdge?: RGB;
  /** Wall lamps: -1 left of the door, 1 right, as seen from outside along the wall's own axis. */
  lamps: readonly number[];
}

const GLAZED: DoorLook = { leaf: GLASS, glow: 0.85, frame: TIMBER_DARK, kick: TIMBER_DARK, canopy: 13, lamps: [-1, 1] };

const OPPOSITE: Record<Side, Side> = { north: 'south', south: 'north', east: 'west', west: 'east' };

/** One wall as a plane to hang things on. `along` is a world coordinate: x on a north or south wall, y on an east or west one. */
class Wall {
  constructor(private readonly mesh: SolidMesh, readonly side: Side, readonly plane: number) {}

  point(along: number, h: number, out: number): Point {
    const n = SIDE_NORMAL[this.side];
    return n.x === 0 ? [along, this.plane + n.y * out, h] : [this.plane + n.x * out, along, h];
  }

  /** A flat shape standing `out` from the wall, from (along, height) corners. */
  shape(corners: readonly (readonly [number, number])[], out: number, color: RGB, glow = 0): void {
    const n = SIDE_NORMAL[this.side];
    this.mesh.face(corners.map(([a, h]) => this.point(a, h, out)), color, glow, [n.x, n.y, 0]);
  }

  panel(a0: number, a1: number, lo: number, hi: number, out: number, color: RGB, glow = 0): void {
    this.shape([[a0, lo], [a1, lo], [a1, hi], [a0, hi]], out, color, glow);
  }

  /** A block standing `depth` out from the wall, with an underside when it hangs in the air. */
  block(a0: number, a1: number, lo: number, hi: number, depth: number, color: RGB, glow = 0, under?: RGB): void {
    const n = SIDE_NORMAL[this.side];
    const c = this.point((a0 + a1) / 2, 0, depth / 2);
    const w = n.x === 0 ? a1 - a0 : depth;
    const d = n.x === 0 ? depth : a1 - a0;
    const [x0, x1, y0, y1] = [c[0] - w / 2, c[0] + w / 2, c[1] - d / 2, c[1] + d / 2];
    this.mesh.face([[x0, y0, hi], [x1, y0, hi], [x1, y1, hi], [x0, y1, hi]], color, glow);
    // The face against the wall is never seen.
    this.mesh.walls(x0, x1, y0, y1, lo, hi, color, glow, OPPOSITE[this.side]);
    if (under) this.mesh.face([[c[0] - w / 2, c[1] - d / 2, lo], [c[0] + w / 2, c[1] - d / 2, lo], [c[0] + w / 2, c[1] + d / 2, lo], [c[0] - w / 2, c[1] + d / 2, lo]], under, 0, [0, 0, -1]);
  }
}

/** One building going up: its plan, its floor, and the wall and roof work every building shares. */
class Site {
  readonly floor: number;

  constructor(
    readonly mesh: SolidMesh,
    readonly plan: PlanShape,
    readonly ground: GroundAt,
    private readonly shadows: StructureShadow[],
    private readonly lights: StructureLight[],
  ) {
    this.floor = floorLevel(plan, ground);
  }

  rect(mass: number): Rect {
    return massRect(this.plan, this.plan.masses[mass]);
  }

  wall(mass: number, side: Side): Wall {
    const r = this.rect(mass);
    return new Wall(this.mesh, side, side === 'north' ? r.minY : side === 'south' ? r.maxY : side === 'east' ? r.maxX : r.minX);
  }

  /** A wall coordinate from an offset measured off the anchor, the way the plan measures its doors. */
  along(side: Side, at: number): number {
    return SIDE_NORMAL[side].x === 0 ? this.plan.anchor.x + at : this.plan.anchor.y + at;
  }

  /** How far above the floor the snow outside this door stands. */
  step(entrance: Entrance): number {
    return sillLevel(this.plan, entrance, this.ground, this.floor) - this.floor;
  }

  /** Footing, walls, gables and roof of one mass, with the solid the follow camera keeps out of and the shadow it throws. */
  raise(index: number, look: MassLook): void {
    const { mesh, floor, ground } = this;
    const m = this.plan.masses[index];
    const r = this.rect(index);
    const cx = (r.minX + r.maxX) / 2;
    const cy = (r.minY + r.maxY) / 2;
    let lowest = floor;
    for (const fx of [0, 0.5, 1]) for (const fy of [0, 0.5, 1]) lowest = Math.min(lowest, ground(r.minX + m.w * fx, r.minY + m.d * fy));
    const foot = lowest - BURY;
    const eave = floor + m.wall;
    const top = eave + m.rise;

    mesh.walls(r.minX, r.maxX, r.minY, r.maxY, floor, eave, look.siding);
    mesh.walls(r.minX - 1.2, r.maxX + 1.2, r.minY - 1.2, r.maxY + 1.2, foot, floor + FOOTING, look.footing);
    if (look.band) mesh.walls(r.minX - 0.7, r.maxX + 0.7, r.minY - 0.7, r.maxY + 0.7, floor + FOOTING, floor + FOOTING + 12, look.band, look.bandGlow ?? 0);

    // Along the ridge is `u`, across it `v`.
    const place = (u: number, v: number, h: number): Point => (m.ridge === 'y' ? [cx + v, cy + u, h] : [cx + u, cy + v, h]);
    const toward = (u: number, v: number): Point => (m.ridge === 'y' ? [v, u, 0] : [u, v, 0]);
    const span = (m.ridge === 'y' ? m.w : m.d) / 2;
    const length = m.ridge === 'y' ? m.d : m.w;
    for (const end of [-1, 1]) {
      mesh.face([place(end * length / 2, -span, eave), place(end * length / 2, span, eave), place(end * length / 2, 0, top)], look.gable ?? look.siding, 0, toward(end, 0));
    }

    const pitch = m.rise / span;
    const over = look.eave ?? 8;
    const rake = look.rake ?? [6, 6];
    const depth = look.snow ?? 7;
    const low = eave - over * pitch;
    const ends = [-length / 2 - rake[0], length / 2 + rake[1]];
    const up = (p: Point, by: number): Point => [p[0], p[1], p[2] + by];
    for (const side of [-1, 1]) {
      const v = side * (span + over);
      const e0 = place(ends[0], v, low), e1 = place(ends[1], v, low), r0 = place(ends[0], 0, top), r1 = place(ends[1], 0, top);
      mesh.face([up(e0, depth), up(e1, depth), up(r1, depth), up(r0, depth)], SNOW, 0, [0, 0, 1]);
      mesh.face([e0, e1, r1, r0], SOFFIT, 0, [0, 0, -1]);
      mesh.face([e0, e1, up(e1, depth), up(e0, depth)], SNOW_EDGE, 0, toward(0, side));
      for (const end of [0, 1]) {
        if (rake[end] <= 0) continue;
        const out = end === 0 ? -1 : 1;
        const e = place(ends[end], v, low), ridge = place(ends[end], 0, top);
        mesh.face([e, ridge, up(ridge, depth), up(e, depth)], SNOW_EDGE, 0, toward(out, 0));
        mesh.detail(() => {
          const b = place(ends[end] + out * 0.7, v, low - 1.5), t = place(ends[end] + out * 0.7, 0, top - 1.5);
          mesh.face([b, t, up(t, depth * 0.5), up(b, depth * 0.5)], FASCIA, 0, toward(out, 0));
        });
      }
      mesh.detail(() => {
        const a = place(ends[0], v + side * 0.7, low - 1.5), b = place(ends[1], v + side * 0.7, low - 1.5);
        mesh.face([a, b, up(b, depth * 0.5), up(a, depth * 0.5)], FASCIA, 0, toward(0, side));
      });
    }

    const trim = look.trim;
    if (trim) {
      mesh.detail(() => {
        // Corner boards: a strip on each wall at each corner.
        for (const side of ['north', 'south', 'east', 'west'] as const) {
          const wall = this.wall(index, side);
          const [a0, a1] = SIDE_NORMAL[side].x === 0 ? [r.minX, r.maxX] : [r.minY, r.maxY];
          wall.panel(a0 - 0.9, a0 + 3.6, floor + FOOTING, eave, 0.9, trim);
          wall.panel(a1 - 3.6, a1 + 0.9, floor + FOOTING, eave, 0.9, trim);
        }
      });
    }

    // The camera keeps out of the walls and of a stepped stand-in for the roof, so it can still sit over an eave.
    mesh.solid(r.minX, r.maxX, r.minY, r.maxY, foot, eave);
    const half = (u0: number, u1: number, across: number, lo: number, hi: number): void => {
      const a = place(u0, -across, 0), b = place(u1, across, 0);
      mesh.solid(Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1]), lo, hi);
    };
    half(-length / 2, length / 2, span, eave, eave + m.rise * 0.5 + depth);
    half(-length / 2, length / 2, span * 0.5, eave + m.rise * 0.5, top + depth);
    this.shadows.push({ x: cx, y: cy, half: Math.max(m.w, m.d) * 0.4, height: m.wall + m.rise * 0.55, rect: { w: m.w + (m.ridge === 'y' ? over * 2 : 0), d: m.d + (m.ridge === 'x' ? over * 2 : 0), lift: 0 } });
  }

  /** Height of the roof deck over a point of a mass, `across` from its ridge. */
  deck(index: number, across: number): number {
    const m = this.plan.masses[index];
    const span = (m.ridge === 'y' ? m.w : m.d) / 2;
    return this.floor + m.wall + m.rise * (1 - Math.min(1, Math.abs(across) / span));
  }

  /** A lit window. `lo` is its sill above the floor. */
  window(mass: number, side: Side, at: number, w: number, lo: number, h: number, trim: RGB): void {
    const wall = this.wall(mass, side);
    const a = this.along(side, at);
    const sill = this.floor + lo;
    wall.panel(a - w / 2, a + w / 2, sill, sill + h, 2, GLASS, 0.8);
    this.mesh.detail(() => {
      wall.panel(a - w / 2 - 2.6, a + w / 2 + 2.6, sill - 2.6, sill + h + 2.6, 1.1, trim);
      wall.panel(a - 0.9, a + 0.9, sill, sill + h, 2.8, trim);
      wall.panel(a - w / 2, a + w / 2, sill + h * 0.56 - 0.8, sill + h * 0.56 + 0.8, 2.8, trim);
    });
  }

  /**
   * A doorway: the lit leaf, its frame, a canopy carrying snow, wall lamps, and a packed apron from the threshold
   * down to the snow, so the way in is a ramp and never a step. The light it spills is left for the ground.
   */
  doorway(entrance: Entrance, look: DoorLook): void {
    const { mesh, plan, ground } = this;
    const wall = this.wall(entrance.mass, entrance.side);
    const n = SIDE_NORMAL[entrance.side];
    const c = doorCentre(plan, entrance);
    const mid = n.x === 0 ? c.x : c.y;
    const a0 = mid - entrance.width / 2;
    const a1 = mid + entrance.width / 2;
    const sill = sillLevel(plan, entrance, ground, this.floor);
    const head = sill + entrance.height;
    const snowAt = (along: number, out: number): number => {
      const p = wall.point(along, 0, out);
      return ground(p[0], p[1]);
    };

    wall.panel(a0, a1, sill, head, 2.4, look.leaf, look.glow);
    for (const side of look.lamps) {
      const at = side < 0 ? a0 - 7 : a1 + 7;
      wall.panel(at - 2.8, at + 2.8, sill + 47, sill + 55, 3.2, LAMP, 1);
    }
    if (look.canopy > 0) {
      wall.block(a0 - 6, a1 + 6, head + 4, head + 8, look.canopy, look.canopyEdge ?? FASCIA, 0, SOFFIT);
      wall.block(a0 - 6.5, a1 + 6.5, head + 8, head + 12, look.canopy + 0.5, SNOW);
    }
    // The apron: from the threshold out to the snow, a little wider at its foot.
    const w0 = wall.point(a0 - 4, sill, 1), w1 = wall.point(a1 + 4, sill, 1);
    const f0 = wall.point(a0 - 9, snowAt(a0 - 9, APRON) - 0.8, APRON), f1 = wall.point(a1 + 9, snowAt(a1 + 9, APRON) - 0.8, APRON);
    mesh.face([w0, w1, f1, f0], PACKED, 0, [0, 0, 1]);
    const tangent: Point = n.x === 0 ? [1, 0, 0] : [0, 1, 0];
    mesh.face([w0, f0, wall.point(a0 - 4, snowAt(a0 - 4, 1) - 3, 1)], PACKED, 0, [-tangent[0], -tangent[1], 0.4]);
    mesh.face([w1, f1, wall.point(a1 + 4, snowAt(a1 + 4, 1) - 3, 1)], PACKED, 0, [tangent[0], tangent[1], 0.4]);

    mesh.detail(() => {
      const glow = look.frameGlow ?? 0;
      wall.panel(a0 - 3.5, a0, sill, head + 3.5, 3.4, look.frame, glow);
      wall.panel(a1, a1 + 3.5, sill, head + 3.5, 3.4, look.frame, glow);
      wall.panel(a0, a1, head, head + 3.5, 3.4, look.frame, glow);
      if (look.kick) wall.panel(a0, a1, sill, sill + entrance.height * 0.3, 3, look.kick);
      if (entrance.width > 36) wall.panel(mid - 1.3, mid + 1.3, sill, head, 3.4, look.frame, glow);
      if (look.canopy > 0) {
        for (const at of [a0 - 3, a1 + 3]) mesh.beam(wall.point(at, head - 12, 1), wall.point(at, head + 4, look.canopy - 2), 2.6, look.frame);
      }
      for (const side of look.lamps) {
        const at = side < 0 ? a0 - 7 : a1 + 7;
        wall.block(at - 2, at + 2, sill + 55, sill + 57.5, 4.5, look.frame);
      }
    });

    const apron = entranceApron(plan, entrance);
    this.lights.push({ x: apron.x, y: apron.y, radius: 30 + entrance.width * 0.6, strength: entrance.kind === 'main' || entrance.kind === 'medical' ? 1 : 0.6 });
  }

  /** A chimney or a flue through the roof of a mass: `u` along its ridge and `v` across it, from the mass's centre. */
  stack(index: number, u: number, v: number, w: number, d: number, tall: number, color: RGB): void {
    const m = this.plan.masses[index];
    const r = this.rect(index);
    const cx = (r.minX + r.maxX) / 2;
    const cy = (r.minY + r.maxY) / 2;
    const [x, y] = m.ridge === 'y' ? [cx + v, cy + u] : [cx + u, cy + v];
    const base = this.deck(index, Math.abs(v) + (m.ridge === 'y' ? w : d) / 2) - 2;
    const top = Math.max(this.floor + m.wall + m.rise + 10, base + tall);
    this.mesh.box(x, y, w, d, base, top, color, 0, false);
    this.mesh.detail(() => this.mesh.box(x, y, w + 3, d + 3, top, top + 3.5, SNOW, 0, false));
  }
}

function lodge(site: Site): void {
  const [slope, valley] = site.plan.entrances;
  site.raise(0, { siding: TIMBER_LIGHT, footing: STONE_DARK, trim: TIMBER_DARK, eave: 5 });
  site.raise(1, { siding: TIMBER, footing: STONE_DARK, trim: TIMBER_DARK, rake: [3, 0] });
  site.raise(2, { siding: TIMBER, footing: STONE_DARK, trim: TIMBER_DARK, rake: [0, 3] });
  site.doorway(slope, GLAZED);
  site.doorway(valley, { ...GLAZED, canopy: 11 });

  const hall = site.plan.masses[0];
  const eave = site.floor + hall.wall;
  for (const [entrance, half, rise] of [[slope, 26, 30], [valley, 40, 44]] as const) {
    // The great-hall gable window: the lodge is found by it from half the mountain.
    const wall = site.wall(0, entrance.side);
    const a = site.along(entrance.side, 0);
    wall.shape([[a - half, eave + 4], [a + half, eave + 4], [a, eave + 4 + rise]], 2, GLASS, 0.85);
    const lift = site.step(entrance);
    for (const at of [-48, 48]) site.window(0, entrance.side, at, 22, lift + 24, 36, TIMBER_DARK);
    site.mesh.detail(() => {
      wall.shape([[a - half - 4, eave + 1.5], [a + half + 4, eave + 1.5], [a, eave + 8 + rise]], 1.1, TIMBER_DARK);
      wall.panel(a - 1.1, a + 1.1, eave + 4, eave + 4 + rise, 2.8, TIMBER_DARK);
      // The name board over the door, where there is wall for it under the gable window.
      const head = site.floor + lift + entrance.height;
      if (head + 24 < eave) wall.panel(a - 27, a + 27, head + 15, head + 24, 1.6, CREAM, 0.3);
    });
  }
  for (const wing of [1, 2]) {
    const sign = wing === 1 ? -1 : 1;
    for (const side of ['north', 'south'] as const) {
      const lift = side === 'south' ? site.step(valley) : 0;
      for (const at of [100, 143, 186]) site.window(wing, side, sign * at, 24, lift + 24, 28, TIMBER_DARK);
    }
    site.window(wing, wing === 1 ? 'west' : 'east', -6, 26, 26, 28, TIMBER_DARK);
  }
  site.stack(1, -34, -16, 17, 14, 30, STONE);
  site.stack(2, 30, -18, 13, 11, 24, STONE);
}

function patrolHut(site: Site): void {
  const [entry] = site.plan.entrances;
  const m = site.plan.masses[0];
  const r = site.rect(0);
  site.raise(0, { siding: HUT_RED, gable: HUT_GABLE, footing: STONE_DARK, trim: TIMBER_DARK });
  site.doorway(entry, { ...GLAZED, canopy: 10, lamps: [1] });
  for (const at of [-38, 38]) site.window(0, 'south', at, 20, 26, 26, TIMBER_DARK);
  site.window(0, 'north', 22, 20, 26, 26, TIMBER_DARK);
  for (const side of ['east', 'west'] as const) site.window(0, side, -1, 22, 26, 26, TIMBER_DARK);

  // The patrol shield on the gable, and the mast with its pennant at the south-east corner.
  const eave = site.floor + m.wall;
  const south = site.wall(0, 'south');
  const a = site.along('south', 0);
  south.shape([[a, eave + 5], [a + 11, eave + 16], [a, eave + 27], [a - 11, eave + 16]], 1.5, AMBER, 0.35);
  const mast: Point = [r.maxX + 2.6, r.maxY - 6, site.floor];
  const top = site.floor + m.wall + m.rise + 44;
  site.mesh.beam(mast, [mast[0], mast[1], top], 2.4, STEEL_DARK);
  site.mesh.face([[mast[0], mast[1], top], [mast[0] + 22, mast[1], top - 7], [mast[0], mast[1], top - 15]], AMBER, 0.3);
  site.mesh.detail(() => {
    // The chevron on the shield.
    for (const side of [-1, 1]) south.shape([[a, eave + 19.5], [a + side * 6, eave + 13.5], [a + side * 6, eave + 16.5], [a, eave + 22.5]], 2.2, INK);
  });
  site.stack(0, -14, -30, 6, 6, 18, STEEL_DARK);
}

function aidStation(site: Site): void {
  const [receiving, walkIn] = site.plan.entrances;
  const m = site.plan.masses[0];
  const r = site.rect(0);
  site.raise(0, { siding: AID_WHITE, footing: STONE, trim: TEAL_DARK, band: TEAL, bandGlow: 0.12 });
  // The receiving door: wide, bright, framed in teal, squarely in front of where a patient is unloaded.
  site.doorway(receiving, { leaf: LAMP, glow: 0.9, frame: TEAL, frameGlow: 0.3, kick: AID_WHITE, canopy: 12, canopyEdge: TEAL_DARK, lamps: [1] });
  site.doorway(walkIn, { leaf: GLASS, glow: 0.85, frame: TEAL_DARK, kick: TEAL_DARK, canopy: 9, canopyEdge: TEAL_DARK, lamps: [1] });

  const eave = site.floor + m.wall;
  const cross = (side: Side, a: number, h: number, size: number, out = 1.6): void => {
    const wall = site.wall(0, side);
    wall.panel(a - size * 0.16, a + size * 0.16, h - size / 2, h + size / 2, out, TEAL, 0.35);
    wall.panel(a - size / 2, a + size / 2, h - size * 0.16, h + size * 0.16, out, TEAL, 0.35);
  };
  // The teal plus on both gables: toward the valley, and toward whoever is bringing a patient in.
  cross('south', site.along('south', 0), eave + 13, 22);
  cross('north', site.along('north', 0), eave + 13, 22);
  // And a lit board at eye level beside the receiving door, for someone too close to see the gable.
  const board = site.along('north', 0);
  site.wall(0, 'north').panel(board - 10, board + 10, site.floor + 34, site.floor + 54, 1.2, CREAM, 0.7);
  cross('north', board, site.floor + 44, 14, 2.4);
  const lift = site.step(walkIn);
  for (const at of [-44, 44]) site.window(0, 'south', at, 26, lift + 24, 28, TEAL_DARK);
  site.window(0, 'north', 30, 26, 26, 28, TEAL_DARK);
  for (const side of ['east', 'west'] as const) for (const at of [-22, 22]) site.window(0, side, at, 22, 28, 26, TEAL_DARK);
  // A red beacon on the ridge, so the station can be found in flat light.
  const top = eave + m.rise + 7;
  site.mesh.box((r.minX + r.maxX) / 2, (r.minY + r.maxY) / 2, 5, 5, top - 1, top + 6, RED, 0.9, false);
}

function cache(site: Site): void {
  const [gear] = site.plan.entrances;
  const r = site.rect(0);
  site.raise(0, { siding: STONE, footing: STONE_DARK, snow: 12, eave: 6, rake: [3, 3] });
  // Timber gear doors under the eave, a lamp beside them and the amber board on the other side.
  site.doorway(gear, { leaf: TIMBER, glow: 0, frame: TIMBER_DARK, canopy: 0, lamps: [1] });
  const south = site.wall(0, 'south');
  const c = doorCentre(site.plan, gear).x;
  const sill = site.floor;
  for (const side of [-1, 1]) south.panel(c + side * 11 - 5, c + side * 11 + 5, sill + 40, sill + 50, 3.2, GLASS, 0.85);
  south.panel(c - gear.width / 2 - 30, c - gear.width / 2 - 8, sill + 36, sill + 47, 1.6, AMBER, 0.3);
  site.window(0, 'south', 44, 16, 30, 20, TIMBER_DARK);
  site.mesh.detail(() => {
    for (const at of [-11, 0, 11]) south.panel(c + at - 0.8, c + at + 0.8, sill, sill + gear.height, 3, TIMBER_DARK);
    // Fuel drums against the wall, east of the doors.
    for (const [dx, color] of [[49, RED], [58, AMBER_DARK]] as const) {
      const x = site.plan.anchor.x + dx;
      site.mesh.box(x, r.maxY + 4, 7, 7, sill - 3, sill + 18, color, 0, false);
      site.mesh.box(x, r.maxY + 4, 8, 8, sill + 18, sill + 20.5, SNOW, 0, false);
    }
  });
}

function cannon(site: Site): void {
  const [hatch] = site.plan.entrances;
  const { mesh, plan, floor, ground } = site;
  const { x, y } = plan.anchor;
  const f = plan.footprint as Rect;
  let lowest = floor;
  for (const px of [f.minX, f.maxX]) for (const py of [f.minY, f.maxY]) lowest = Math.min(lowest, ground(px, py));
  // The concrete pad the shed and the turntable are bolted to.
  mesh.box(x, y, f.maxX - f.minX - 2, f.maxY - f.minY - 2, lowest - BURY, floor - 0.4, STONE_DARK, 0, false);
  site.raise(0, { siding: CANNON_BLUE, footing: STONE_DARK, band: AMBER, bandGlow: 0.15, snow: 5, eave: 4, rake: [1.5, 1.5] });
  site.doorway(hatch, { leaf: STEEL_DARK, glow: 0, frame: METAL, canopy: 0, lamps: [] });
  const south = site.wall(0, 'south');
  const c = doorCentre(plan, hatch).x;
  south.panel(c - 6, c + 6, floor + 40, floor + 50, 3.2, GLASS, 0.85);

  // A stubby tube on a turntable west of the shed, pointed up at the ridge.
  const tx = x - 19;
  mesh.box(tx, y + 2, 22, 22, floor - 2, floor + 13, METAL, 0, false);
  mesh.beam([tx + 6, y + 7, floor + 15], [tx - 4, y - 10, floor + 50], 9, STEEL);
  mesh.detail(() => mesh.beam([tx - 2.5, y - 7.5, floor + 45], [tx - 5, y - 11.5, floor + 53.5], 11, AMBER));
  mesh.solid(tx - 12, tx + 12, y - 18, y + 13, floor - 2, floor + 54);
}

function booth(site: Site): void {
  const [entry] = site.plan.entrances;
  const m = site.plan.masses[0];
  site.raise(0, { siding: TIMBER, footing: STONE_DARK, trim: TIMBER_DARK, band: AMBER_DARK, snow: 5, eave: 5, rake: [4, 4] });
  site.doorway(entry, { ...GLAZED, canopy: 0, lamps: [] });
  for (const side of ['east', 'west'] as const) site.window(0, side, m.dy, 18, 28, 24, TIMBER_DARK);
  site.window(0, 'north', m.dx, 18, 28, 24, TIMBER_DARK);
}

const RAISE: Record<string, (site: Site) => void> = {
  'base-lodge': lodge,
  'patrol-hut': patrolHut,
  'aid-station': aidStation,
  'timberline-cache': cache,
  'ridge-cannon': cannon,
};

/** The five buildings, each on the landmark the rules have it at. */
export function raiseBuildings(mesh: SolidMesh, ground: GroundAt, shadows: StructureShadow[], lights: StructureLight[]): void {
  for (const plan of BUILDING_PLANS) {
    const build = RAISE[plan.id];
    if (!build) continue;
    mesh.structure(plan.id, plan.anchor.x, plan.anchor.y, DETAIL_REACH, () => build(new Site(mesh, plan, ground, shadows, lights)));
  }
}

const titanDoor = (kind: EntranceKind, side: Side, at: number, width: number, height: number, mass = 0): Entrance => ({ kind, mass, side, at, width, height, node: null });

/**
 * A building of Titan Lodge as masses and doors, on the footprint the rules wall in. Its height to the ridge is the
 * rules' `h`, two thirds of it wall. The lodge crosses its long hall with a gable toward the slope, as the resort's
 * does, its door under the gable's window; the first aid station's door faces the pad a patient is carried from;
 * the barn's is wide and tall enough for the snowcat.
 */
export function titanPlan(b: TitanBuilding): PlanShape {
  const wall = Math.round(b.h * 0.66);
  const rise = b.h - wall;
  const hall = { dx: 0, dy: 0, w: b.w, d: b.d, wall, rise, ridge: 'x' as const };
  const plan = (masses: PlanShape['masses'], entrances: PlanShape['entrances']): PlanShape => ({
    id: b.id,
    name: b.name,
    anchor: b.pos,
    footprint: { minX: b.pos.x - b.w / 2, maxX: b.pos.x + b.w / 2, minY: b.pos.y - b.d / 2, maxY: b.pos.y + b.d / 2 },
    masses,
    entrances,
  });
  switch (b.id) {
    case 'lodge':
      return plan(
        [hall, { dx: 0, dy: 0, w: 60, d: b.d, wall, rise: rise + 14, ridge: 'y' }],
        [titanDoor('main', 'south', 0, 40, 66, 1), titanDoor('main', 'east', 0, 30, 64)],
      );
    case 'first-aid':
      return plan([{ ...hall, ridge: 'y' }], [titanDoor('medical', 'east', 0, 30, 64), titanDoor('main', 'south', 0, 26, 62)]);
    case 'apres':
      // Its long front to the south and the patio; the bar's door onto the deck, and the kitchen's at the back.
      return plan([hall], [titanDoor('main', 'south', 6, 30, 60), titanDoor('service', 'north', -20, 22, 56)]);
    default:
      return plan([{ ...hall, ridge: 'y' }], [titanDoor('service', 'south', 0, 58, 60)]);
  }
}

function titanLodge(site: Site): void {
  const [slope, pad] = site.plan.entrances;
  const hall = site.plan.masses[0];
  site.raise(0, { siding: TIMBER, footing: STONE_DARK, trim: TIMBER_DARK, eave: 6 });
  site.raise(1, { siding: TIMBER_LIGHT, footing: STONE_DARK, trim: TIMBER_DARK, eave: 6, rake: [4, 4] });
  site.doorway(slope, GLAZED);
  site.doorway(pad, { ...GLAZED, canopy: 10, lamps: [1] });
  // The cross gable's window over the door: lit, so the lodge is found from the top of the tree line.
  const eave = site.floor + hall.wall;
  const front = site.wall(1, 'south');
  const a = site.along('south', 0);
  const rise = site.plan.masses[1].rise;
  front.shape([[a - 22, eave + 4], [a + 22, eave + 4], [a, eave + rise - 6]], 2, GLASS, 0.85);
  site.mesh.detail(() => {
    front.shape([[a - 26, eave + 1.5], [a + 26, eave + 1.5], [a, eave + rise - 1]], 1.1, TIMBER_DARK);
    front.panel(a - 1.1, a + 1.1, eave + 4, eave + rise - 6, 2.8, TIMBER_DARK);
    // The name board under the window.
    if (site.floor + slope.height + 22 < eave) front.panel(a - 24, a + 24, site.floor + slope.height + 13, site.floor + slope.height + 21, 1.6, CREAM, 0.3);
  });
  // A row of lit windows down each long wall, and the gable ends.
  for (const side of ['south', 'north'] as const) {
    for (const at of [-58, -42, 42, 58]) site.window(0, side, at, 12, 24, 26, TIMBER_DARK);
  }
  site.window(0, 'west', 0, 20, 26, 28, TIMBER_DARK);
  for (const at of [-26, 26]) site.window(0, 'east', at, 14, 26, 26, TIMBER_DARK);
  site.stack(0, -52, -12, 14, 12, 24, STONE);
}

function titanAid(site: Site): void {
  const [receiving, walkIn] = site.plan.entrances;
  const m = site.plan.masses[0];
  const r = site.rect(0);
  site.raise(0, { siding: AID_WHITE, footing: STONE, trim: TEAL_DARK, band: TEAL, bandGlow: 0.12, eave: 5, rake: [4, 4] });
  site.doorway(receiving, { leaf: LAMP, glow: 0.9, frame: TEAL, frameGlow: 0.3, kick: AID_WHITE, canopy: 10, canopyEdge: TEAL_DARK, lamps: [1] });
  site.doorway(walkIn, { leaf: GLASS, glow: 0.85, frame: TEAL_DARK, kick: TEAL_DARK, canopy: 8, canopyEdge: TEAL_DARK, lamps: [] });
  const eave = site.floor + m.wall;
  // The teal plus on both gables, and a red beacon on the ridge for flat light.
  for (const side of ['south', 'north'] as const) {
    const wall = site.wall(0, side);
    const a = site.along(side, 0);
    wall.panel(a - 3, a + 3, eave + 3, eave + 17, 1.6, TEAL, 0.35);
    wall.panel(a - 7, a + 7, eave + 7, eave + 13, 1.6, TEAL, 0.35);
  }
  site.window(0, 'west', 0, 18, 26, 26, TEAL_DARK);
  site.window(0, 'north', 0, 16, 26, 26, TEAL_DARK);
  const top = eave + m.rise + 6;
  site.mesh.box((r.minX + r.maxX) / 2, (r.minY + r.maxY) / 2, 5, 5, top - 1, top + 6, RED, 0.9, false);
}

function catBarn(site: Site): void {
  const [bay] = site.plan.entrances;
  site.raise(0, { siding: HUT_RED, gable: HUT_GABLE, footing: STONE_DARK, trim: TIMBER_DARK, eave: 6, rake: [5, 5] });
  // The bay door: timber, unlit, with an amber lamp over it for the cat coming up the road at dusk.
  site.doorway(bay, { leaf: TIMBER_DARK, glow: 0, frame: TIMBER, canopy: 0, lamps: [1] });
  const south = site.wall(0, 'south');
  const c = doorCentre(site.plan, bay).x;
  south.panel(c - 8, c + 8, site.floor + bay.height + 4, site.floor + bay.height + 10, 2.4, AMBER, 0.6);
  site.mesh.detail(() => {
    for (const at of [-14.5, 0, 14.5]) south.panel(c + at - 0.8, c + at + 0.8, site.floor, site.floor + bay.height, 2.8, TIMBER);
  });
  for (const side of ['east', 'west'] as const) site.window(0, side, 0, 16, 30, 20, TIMBER_DARK);
}

const CANVAS_RED = rgb('#c2413a');
const CANVAS_CREAM = rgb('#efe3c4');
const HEATER = rgb('#6b7480');
const FLAME = rgb('#ff8a3c');
const BULB = rgb('#ffd27a');

/** A round table on its post, with a chair either side of it east and west, as the lunch table has. */
function patioTable(mesh: SolidMesh, x: number, y: number, deck: number, chairs: boolean): void {
  const F = APRES_FURNITURE;
  const r = F.table.radius;
  const top = deck + F.table.top;
  const ring: Point[] = [];
  for (let k = 0; k < 10; k++) ring.push([x + Math.cos((k / 10) * Math.PI * 2) * r, y + Math.sin((k / 10) * Math.PI * 2) * r, top]);
  mesh.face(ring, TIMBER_LIGHT, 0, [0, 0, 1]);
  for (let k = 0; k < 10; k++) {
    const a = ring[k], b = ring[(k + 1) % 10];
    mesh.face([[a[0], a[1], top - 1.2], [b[0], b[1], top - 1.2], b, a], TIMBER);
  }
  mesh.box(x, y, 1.6, 1.6, deck, top - 1.2, STEEL_DARK, 0, false);
  mesh.box(x, y, 7, 7, deck, deck + 0.6, STEEL_DARK, 0, false);
  if (!chairs) return;
  for (const side of [-1, 1]) {
    const cx = x + side * 9.4;
    const c = F.chair;
    mesh.box(cx, y, c.half * 2, c.half * 2, deck + c.seat - 1, deck + c.seat, TIMBER_DARK, 0, false);
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) mesh.box(cx + dx * (c.half - 0.6), y + dy * (c.half - 0.6), 0.9, 0.9, deck, deck + c.seat - 1, TIMBER_DARK, 0, false);
    // The back on the far side from the table.
    mesh.box(cx + side * (c.half - 0.4), y, 0.9, c.half * 2, deck + c.seat, deck + c.back, TIMBER_DARK, 0, false);
  }
}

/**
 * The Après Restaurant & Bar: a timber hall with its long front and glass to the south, the bar's door onto the
 * patio under a lit amber sign, and the patio itself, a deck along the front in the sun with a rail round it and
 * steps down to the snow, tables and chairs, red umbrellas, two heaters, and a string of lights along the rail.
 */
function apres(site: Site): void {
  const [front, back] = site.plan.entrances;
  const m = site.plan.masses[0];
  const r = site.rect(0);
  site.raise(0, { siding: TIMBER, gable: TIMBER_LIGHT, footing: STONE_DARK, trim: TIMBER_DARK, eave: 8, rake: [5, 5] });
  site.doorway(front, { ...GLAZED, canopy: 0, lamps: [-1, 1] });
  site.doorway(back, { leaf: TIMBER_DARK, glow: 0, frame: TIMBER, canopy: 8, lamps: [1] });
  const eave = site.floor + m.wall;
  const south = site.wall(0, 'south');
  // The bar's glass wall onto the patio, either side of the door, and the sign over it.
  for (const at of [-27, -15, 21, 31]) site.window(0, 'south', at, 9, 14, 34, TIMBER_DARK);
  const a = site.along('south', 6);
  south.panel(a - 22, a + 22, eave - 13, eave - 3, 2.2, AMBER, 0.75);
  site.mesh.detail(() => south.panel(a - 24, a + 24, eave - 14.5, eave - 1.5, 1.4, TIMBER_DARK));
  for (const side of ['east', 'west'] as const) site.window(0, side, 0, 16, 26, 24, TIMBER_DARK);
  site.window(0, 'north', 14, 14, 26, 22, TIMBER_DARK);
  site.stack(0, 24, -10, 10, 10, 22, STONE);

  // The deck, on posts down to the snow.
  const mesh = site.mesh;
  const d = TITAN_APRES.deck;
  const deck = apresDeckTop(site.ground);
  const low = Math.min(site.ground(d.minX, d.maxY), site.ground(d.maxX, d.maxY)) - 3;
  mesh.box((d.minX + d.maxX) / 2, (d.minY + d.maxY) / 2, d.maxX - d.minX, d.maxY - d.minY, deck - 1.6, deck, TIMBER_LIGHT, 0, false);
  mesh.walls(d.minX + 1, d.maxX - 1, r.maxY, d.maxY - 1, low, deck - 1.6, TIMBER_DARK, 0, 'north');
  // The steps down off the south edge, in the middle, to the snow.
  const sx = TITAN_APRES.steps.x;
  for (let i = 0; i < 3; i++) {
    const h = deck - 1.6 - (i + 1) * ((deck - 1.6 - low - 3) / 3);
    mesh.box(sx, d.maxY + 2.5 + i * 4, 22, 4, low, h, TIMBER_LIGHT, 0, false);
  }
  // The rail round the deck, open at the steps, and the lights along it.
  const railTop = deck + 10;
  const rail = (x0: number, y0: number, x1: number, y1: number): void => {
    mesh.beam([x0, y0, railTop], [x1, y1, railTop], 1.2, TIMBER_DARK);
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 12));
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n, y = y0 + ((y1 - y0) * i) / n;
      mesh.box(x, y, 1.4, 1.4, deck, railTop, TIMBER_DARK, 0, false);
      if (i < n) mesh.detail(() => {
        // A sagging string of bulbs to the next post.
        for (let k = 1; k < 4; k++) {
          const u = k / 4;
          const bx = x + ((x1 - x0) / n) * u, by = y + ((y1 - y0) / n) * u;
          mesh.box(bx, by, 0.9, 0.9, railTop + 6 - Math.sin(u * Math.PI) * 3, railTop + 6.9 - Math.sin(u * Math.PI) * 3, BULB, 1, false);
        }
      });
    }
  };
  rail(d.minX + 1, r.maxY + 1, d.minX + 1, d.maxY - 1);
  rail(d.maxX - 1, r.maxY + 1, d.maxX - 1, d.maxY - 1);
  rail(d.minX + 1, d.maxY - 1, sx - 12, d.maxY - 1);
  rail(sx + 12, d.maxY - 1, d.maxX - 1, d.maxY - 1);
  mesh.detail(() => {
    for (const x of [d.minX + 1, sx - 12, sx + 12, d.maxX - 1]) mesh.box(x, d.maxY - 1, 1.6, 1.6, railTop, railTop + 7, TIMBER_DARK, 0, false);
  });

  // The lunch table in the sun with nothing over it, and the others under their umbrellas.
  patioTable(mesh, TITAN_APRES.table.x, TITAN_APRES.table.y, deck, true);
  const U = APRES_FURNITURE.umbrella;
  for (const [i, t] of TITAN_APRES.tables.entries()) {
    patioTable(mesh, t.x, t.y, deck, true);
    mesh.box(t.x, t.y, 0.9, 0.9, deck + APRES_FURNITURE.table.top, deck + U.pole, STEEL, 0, false);
    const apex: Point = [t.x, t.y, deck + U.pole + 4];
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2;
      mesh.face([apex, [t.x + Math.cos(a0) * U.radius, t.y + Math.sin(a0) * U.radius, deck + U.pole - 3], [t.x + Math.cos(a1) * U.radius, t.y + Math.sin(a1) * U.radius, deck + U.pole - 3]],
        (k + i) % 2 ? CANVAS_RED : CANVAS_CREAM, 0, [0, 0, 1]);
    }
  }
  // Two heaters, lit: a post with the glow under its hood.
  for (const [hx, hy] of [[d.minX + 14, r.maxY + 10], [d.maxX - 14, r.maxY + 10]]) {
    mesh.box(hx, hy, 1.6, 1.6, deck, deck + 30, HEATER, 0, false);
    mesh.box(hx, hy, 6, 6, deck, deck + 1.2, HEATER, 0, false);
    mesh.box(hx, hy, 3, 3, deck + 26, deck + 30, FLAME, 0.9, false);
    mesh.box(hx, hy, 10, 10, deck + 30, deck + 31.5, HEATER, 0, false);
  }
}

const TITAN_RAISE: Record<TitanBuilding['id'], (site: Site) => void> = { lodge: titanLodge, 'first-aid': titanAid, 'cat-barn': catBarn, apres };

/** Titan Lodge's three buildings, on the level ground at the top of the tree line, where the rules wall them in. */
export function raiseTitanBuildings(mesh: SolidMesh, ground: GroundAt, shadows: StructureShadow[], lights: StructureLight[]): void {
  for (const b of TITAN_BUILDINGS) {
    mesh.structure(b.id, b.pos.x, b.pos.y, DETAIL_REACH, () => TITAN_RAISE[b.id](new Site(mesh, titanPlan(b), ground, shadows, lights)));
  }
}

/**
 * A lift terminal on its support: four legs to the snow they each stand on, an open canopy over the bullwheel,
 * the amber board on its valley side, and the operator's booth beside it. Nothing stands in the lanes under it.
 */
export function raiseTerminal(mesh: SolidMesh, ground: GroundAt, plan: TerminalPlan, support: { h: number; head: number }, shadows: StructureShadow[], lights: StructureLight[]): void {
  const { x, y } = plan.anchor;
  const { w, d } = plan;
  const cable = support.h + support.head;
  const under = cable + 7;
  const top = cable + 26;
  mesh.structure(plan.id, x, y, DETAIL_REACH, () => {
    for (const leg of plan.legs) {
      const lx = x + leg.x, ly = y + leg.y;
      const snow = ground(lx, ly);
      mesh.box(lx, ly, 10, 10, snow - BURY, under, METAL, 0, false);
      mesh.detail(() => {
        mesh.box(lx, ly, 17, 17, snow - BURY, snow + 4, STONE_DARK, 0, false);
        // A knee brace in toward the lift line, where the canopy reaches out over the lanes.
        mesh.beam([lx, ly, under - 30], [lx - Math.sign(leg.x) * 28, ly, under - 1], 4.5, METAL);
      });
    }
    mesh.box(x, y, w, d, under, top, FASCIA);
    mesh.face([[x - w / 2, y - d / 2, under], [x + w / 2, y - d / 2, under], [x + w / 2, y + d / 2, under], [x - w / 2, y + d / 2, under]], METAL, 0, [0, 0, -1]);
    mesh.box(x, y, w + 1, d + 1, top - 1, top + 5, SNOW, 0, false);
    mesh.box(x, y + d / 2 + 0.6, w * 0.4, 2, cable + 11, cable + 20, AMBER, 0.56, false);

    // The bullwheel the cable turns on, hung from the canopy.
    const rim = Array.from({ length: 8 }, (_, i): [number, number] => {
      const a = (i + 0.5) * Math.PI / 4;
      return [x + Math.cos(a) * CABLE_OFFSET, y + Math.sin(a) * CABLE_OFFSET];
    });
    mesh.face(rim.map(([px, py]): Point => [px, py, cable + 2]), STEEL_DARK, 0, [0, 0, 1]);
    mesh.face(rim.map(([px, py]): Point => [px, py, cable - 2]), STEEL_DARK, 0, [0, 0, -1]);
    mesh.box(x, y, 9, 9, cable + 2, under, METAL, 0, false);
    mesh.detail(() => {
      for (let i = 0; i < rim.length; i++) {
        const a = rim[i], b = rim[(i + 1) % rim.length];
        mesh.face([[a[0], a[1], cable - 2], [b[0], b[1], cable - 2], [b[0], b[1], cable + 2], [a[0], a[1], cable + 2]], AMBER_DARK, 0, [(a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - y, 0]);
      }
      for (const side of [-1, 1]) mesh.beam([x + side * (w / 2 - 2), y - d / 2 + 8, under - 3], [x + side * (w / 2 - 2), y + d / 2 - 8, under - 3], 5, METAL);
    });
    shadows.push({ x, y, half: w * 0.44, height: top - support.h, rect: { w, d, lift: under - support.h } });
    booth(new Site(mesh, plan.booth, ground, shadows, lights));
  });
}
