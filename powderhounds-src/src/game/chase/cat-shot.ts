// The camera for the Snowcat Night's scenes: where it stands and what it looks at while a scene plays. Each is a
// slow move about the machine, worked out from how far through the scene it is, so a scene skipped or paused is
// simply wherever it had got to. The morning's is the wide one: from high and far off, with the mountain falling
// away under a machine that is white from blade to beacon, down and round to its front quarter. Two are inside it:
// in the back with Tomas and Moxie going up in the night, and with everyone asleep there in the morning, both looking
// forward through the bulkhead to the Lead at the sticks.

import type { CatSceneId } from '../../sim/snowcat-night';
import { snowcatPoint, type SnowcatPose } from './snowcat';

export interface CatShot {
  eye: [number, number, number];
  forward: [number, number, number];
  fov: number;
  far: number;
}

interface Move { angle: [number, number]; radius: [number, number]; height: [number, number]; fov: [number, number]; look: number; from: 'heading' | 'downhill'; to?: 'heading' }

/**
 * Angles are from the way the machine points, or from straight down the hill it stands on: high on the mountain a
 * camera below the machine looks up at it with the mountain behind, where one above it would see only its roof.
 * Heights are over the snow the camera stands on.
 */
export type CabinSceneId = 'aboard' | 'wake';

export function isCabinScene(id: CatSceneId): id is CabinSceneId {
  return id === 'aboard' || id === 'wake';
}

export const CAT_SHOTS: Record<Exclude<CatSceneId, CabinSceneId>, Move> = {
  depart: { angle: [0.75, 0.45], radius: [330, 210], height: [70, 46], fov: [0.8, 0.8], look: 34, from: 'heading' },
  arrive: { angle: [1.15, 0.7], radius: [330, 250], height: [46, 40], fov: [0.8, 0.8], look: 40, from: 'downhill' },
  hunker: { angle: [-0.55, -1.0], radius: [210, 460], height: [38, 70], fov: [0.8, 0.8], look: 36, from: 'downhill' },
  // From far across the slope, the machine a white speck on the mountain, round and in to its front quarter from
  // just above it, with everything it has to go down falling away behind.
  dawn: { angle: [1.3, 0.55], radius: [1250, 225], height: [150, 46], fov: [0.9, 0.74], look: 44, from: 'downhill', to: 'heading' },
  home: { angle: [-0.5, -0.9], radius: [240, 330], height: [50, 80], fov: [0.8, 0.8], look: 34, from: 'heading' },
};

const smooth = (t: number): number => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

/** `k` is how far through the scene it is, 0..1; `ground` the height of the snow at a point of the map. */
export function catShot(id: Exclude<CatSceneId, CabinSceneId>, k: number, at: { x: number; y: number }, heading: number, ground: (x: number, y: number) => number, reduced = false): CatShot {
  const m = CAT_SHOTS[id];
  // With less motion asked for the camera stands where the move ends.
  const t = reduced ? 1 : smooth(k);
  const mix = (r: [number, number]): number => r[0] + (r[1] - r[0]) * t;
  const gx = ground(at.x - 40, at.y) - ground(at.x + 40, at.y);
  const gy = ground(at.x, at.y - 40) - ground(at.x, at.y + 40);
  const fall = Math.hypot(gx, gy) > 1 ? Math.atan2(gy, gx) : Math.PI / 2;
  const first = (m.from === 'downhill' ? fall : heading) + m.angle[0];
  const last = (m.to ?? m.from) === 'downhill' ? fall + m.angle[1] : heading + m.angle[1];
  // Round the short way.
  const angle = first + Math.atan2(Math.sin(last - first), Math.cos(last - first)) * t;
  const radius = mix(m.radius);
  const base = ground(at.x, at.y);
  const ex = at.x + Math.cos(angle) * radius;
  const ey = at.y + Math.sin(angle) * radius;
  // Stood on the snow where it is, and the hill between the camera and the machine is looked over.
  let ez = ground(ex, ey) + mix(m.height);
  for (let i = 1; i < 6; i++) {
    const f = i / 6;
    const g = ground(ex + (at.x - ex) * f, ey + (at.y - ey) * f) + 14;
    const sight = ez + (base + m.look - ez) * f;
    if (g > sight) ez += Math.min(40, (g - sight) / (1 - f));
  }
  const dx = at.x - ex;
  const dy = at.y - ey;
  const dz = base + m.look - ez;
  const n = Math.hypot(dx, dy, dz) || 1;
  return { eye: [ex, ey, ez], forward: [dx / n, dy / n, dz / n], fov: mix(m.fov), far: 15000 };
}

/**
 * In the back, in the machine's own frame (x forward, y left, z up from the snow under it; the cabin runs from -76 to
 * the bulkhead at 2, its floor at 30 and its roof at 68, and the Lead sits up front with eyes at about 78). Each ends
 * low, looking forward through the window in the bulkhead to the Lead at the sticks (the seat is only its frame from
 * back there).
 */
export const CABIN_SHOTS: Record<CabinSceneId, { eye: [[number, number, number], [number, number, number]]; look: [[number, number, number], [number, number, number]]; fov: number }> = {
  // From the back corner: Moxie lying at Tomas's boots, head up toward the Lead through the window, and Tomas geared up
  // on the right-hand bench; then in over her ears to the Lead and the storm on the glass.
  aboard: { eye: [[-66, 12, 62], [-34, 8, 52]], look: [[-20, -6, 40], [30, -2, 70]], fov: 1.1 },
  // From beside the bulkhead, back along the benches of sleepers under their blankets, Tomas and Moxie among them;
  // then round to the Lead up front at the dash.
  wake: { eye: [[0, -8, 56], [-22, -4, 42]], look: [[-40, 4, 40], [30, 1, 74]], fov: 1.1 },
};

type Seated = Pick<SnowcatPose, 'x' | 'y' | 'heading' | 'pitch' | 'roll'> & { ground: number };

/**
 * The camera for a scene in the back, from the machine as it is posed this frame, so it sits and leans with it.
 * `k` is how far through the scene it is.
 */
export function cabinShot(id: CabinSceneId, k: number, cat: Seated, reduced = false): CatShot {
  const m = CABIN_SHOTS[id];
  // A while on the people in the back, then round to the front.
  const t = reduced ? 1 : smooth((k - 0.3) / 0.5);
  const mix = (r: [[number, number, number], [number, number, number]], i: number): number => r[0][i] + (r[1][i] - r[0][i]) * t;
  const e = snowcatPoint(cat, cat.ground, { x: mix(m.eye, 0), y: mix(m.eye, 1), z: mix(m.eye, 2) });
  const look = snowcatPoint(cat, cat.ground, { x: mix(m.look, 0), y: mix(m.look, 1), z: mix(m.look, 2) });
  const d = [look.x - e.x, look.y - e.y, look.z - e.z];
  const n = Math.hypot(d[0], d[1], d[2]) || 1;
  return { eye: [e.x, e.y, e.z], forward: [d[0] / n, d[1] / n, d[2] / n], fov: m.fov, far: 4000 };
}
