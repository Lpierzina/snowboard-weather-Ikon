// Everything solid that stands on the mountain, as one batched mesh: the buildings and lift terminals raised
// from their plans, the lift towers and cables, the boulders and the trail signs. Both the Dimensional Map and
// the follow camera draw this mesh, keep the follow camera out of its solids, and lay its shadows and door
// light on the snow.

import { TERMINAL_PLANS } from '../../sim/buildings';
import { hash2 } from '../../sim/relief';
import type { Prop } from '../../sim/scenery';
import { raiseBuildings, raiseTerminal } from './buildings';
import type { Heightfield } from './heightfield';
import { CABLE_OFFSET, liftModel } from './lift-model';
import { SolidMesh, type CameraSolid, type Point, type RGB, type StructureDetail } from './mesh';
import type { StructureLight, StructureShadow } from './shadows';
import { signpostMesh } from './signposts';

export type { CameraSolid, StructureDetail } from './mesh';
export type { StructureLight, StructureShadow } from './shadows';

const STONE: RGB = [0.36, 0.37, 0.38];
const METAL: RGB = [0.27, 0.32, 0.35];
const SNOW: RGB = [0.88, 0.93, 0.97];
const FASCIA: RGB = [0.30, 0.37, 0.42];
const STEEL: RGB = [0.45, 0.51, 0.54];
const AMBER: RGB = [0.95, 0.53, 0.15];

export interface Structures {
  /** Position, face normal (east, up, south), sRGB albedo, emissive. Shells first, then each structure's fine work. */
  vertices: Float32Array;
  /** How many of the vertices are shells: walls, roofs, lit doors and windows, towers, cables, boulders and signs. Always drawn. */
  shellVertices: number;
  /** Trim, frames and fittings, a run of vertices per structure: worth drawing only from near it. */
  details: readonly StructureDetail[];
  shadows: StructureShadow[];
  /** Where door light falls on the snow. */
  lights: StructureLight[];
  cameraSolids: CameraSolid[];
  /** The chairlift, on the resort; a mountain with no lift has none. */
  lift: ReturnType<typeof liftModel> | null;
}

export function buildStructures(field: Heightfield, props: readonly Prop[]): Structures {
  const mesh = new SolidMesh();
  const shadows: StructureShadow[] = [];
  const lights: StructureLight[] = [];
  const ground = (x: number, y: number): number => field.sample(x, y);
  const grade = (x: number, y: number, w: number, d: number): [number, number] => {
    const corners = [-1, 1].flatMap((a) => [-1, 1].map((b) => field.sample(x + a * w / 2, y + b * d / 2)));
    corners.push(field.sample(x, y));
    return [Math.min(...corners) - 13, Math.max(...corners) + 2];
  };

  raiseBuildings(mesh, ground, shadows, lights);

  const lift = liftModel(field);
  for (const [i, { x, y, h, head }] of lift.supports.entries()) {
    if (i === 0 || i === lift.supports.length - 1) {
      // The terminals stand on the lift's own ends: the base first, the summit last.
      raiseTerminal(mesh, ground, TERMINAL_PLANS[i === 0 ? 0 : 1], { h, head }, shadows, lights);
    } else {
      const [below, floor] = grade(x, y, 23, 23);
      mesh.box(x, y, 25, 24, below, floor + 5, STONE);
      mesh.box(x, y, 10, 11, below, h + head - 6, i === 3 ? AMBER : STEEL);
      mesh.box(x, y, 64, 10, h + head - 9, h + head - 3, METAL);
      mesh.beam([x - 22, y, h + head - 6], [x, y, h + head - 30], 4, STEEL);
      mesh.beam([x + 22, y, h + head - 6], [x, y, h + head - 30], 4, STEEL);
      for (const side of [-1, 1]) mesh.box(x + side * CABLE_OFFSET, y, 12, 17, h + head - 4, h + head + 2, FASCIA);
      shadows.push({ x, y, half: 8, height: head });
    }
  }
  for (const side of [-1, 1]) for (let i = 1; i < lift.supports.length; i++) {
    const north = lift.supports[i].y, south = lift.supports[i - 1].y;
    let up = lift.cable(south, side);
    for (let k = 1; k <= 10; k++) {
      const down = lift.cable(south + (north - south) * k / 10, side);
      mesh.beam(up, down, 2.4, METAL);
      up = down;
    }
  }
  // Existing boulder sites retain their exact collision centres. The visual-only mesh
  // is sunk into its footing and has irregular facets and a comparatively flat snow cap.
  for (const prop of props) if (prop.kind === 'rock') raiseBoulder(mesh, field, prop, shadows);
  // The posted trail signs stand with the rest of the built mountain. Nothing collides with them and no camera minds them.
  const signs = signpostMesh((x, y) => field.sample(x, y));
  mesh.append(signs.vertices);
  for (const shadow of signs.shadows) shadows.push(shadow);
  return { ...mesh.finish(), shadows, lights, cameraSolids: mesh.cameraSolids, lift };
}

/**
 * A boulder at a scenery rock: sunk into its footing, with irregular facets and a flatter snow cap. Its collision
 * centre is the prop's, unchanged; the camera solid is the drawn rock.
 */
export function raiseBoulder(mesh: SolidMesh, field: Heightfield, prop: Pick<Prop, 'pos' | 'scale' | 'variant'>, shadows: StructureShadow[]): void {
  const start = mesh.mark;
  const { x, y } = prop.pos;
  const seed = Math.round(x * 13 + y * 7);
  const w = 19 + hash2(seed, 13) * 13;
  const h = (12 + hash2(seed, 31) * 17) * prop.scale;
  const floor = field.sample(x, y) - 3;
  const angle = hash2(seed, 44) * Math.PI * 2;
  const ring = Array.from({ length: 6 }, (_, i) => {
    const a = i * Math.PI / 3 + angle;
    const size = w * prop.scale * (0.77 + hash2(seed, i) * 0.42);
    return [Math.cos(a) * size, Math.sin(a) * size * 0.72] as const;
  });
  const lo: Point[] = ring.map(([dx, dy]) => [x + dx, y + dy, field.sample(x + dx, y + dy) - 8]);
  const mid: Point[] = ring.map(([dx, dy], i) => [x + dx * 0.79, y + dy * 0.81, floor + h * (0.38 + hash2(seed, 15 + i) * 0.35)]);
  const cap: Point[] = ring.map(([dx, dy], i) => [x + dx * 0.39 - 2, y + dy * 0.49, floor + h * (0.81 + hash2(seed, 65 + i) * 0.13)]);
  mesh.face(cap, SNOW);
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    const tone = 0.30 + hash2(seed, 80 + i) * 0.16;
    mesh.face([lo[i], lo[j], mid[j], mid[i]], [tone, tone * 0.94, tone * 0.88]);
    mesh.face([mid[i], mid[j], cap[j], cap[i]], i % 3 === prop.variant ? SNOW : [tone, tone * 0.95, tone * 0.91]);
  }
  shadows.push({ x, y, half: w * 0.72, height: h });
  mesh.solidSince(start);
}
