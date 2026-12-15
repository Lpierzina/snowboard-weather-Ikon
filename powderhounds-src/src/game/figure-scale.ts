// How big people are drawn against the mountain, as numbers.
//
// The mountain, its lifts and its trees are laid out in the rules' own world units, and they do not move. People
// are drawn on it at a size of their own. At their old size a standing rider was about a third of a pine tall, and a
// whole run was only some thirty of them laid end to end: the resort read as a toy hill.
//
// In the follow camera people are drawn smaller, the chair they ride with them, and the trees a little taller; the
// camera comes in by as much, so the rider fills the same share of the screen and the mountain around them grows.
// On the field view a figure has to stay readable at full-resort zoom, so it gives up only a little size up close
// and none once the view has pulled back far enough that figures are growing to stay legible.
//
// Nothing here changes where anybody is, how they ride, what they hit or where a lift loads and unloads: the rules
// never see these numbers. Pure numbers: no Phaser, no DOM, no WebGL.

import { smoothstep } from '../sim/geometry';

export const FIGURE = {
  /** A person, the dog and a chair in the follow camera, as a share of the size they are drawn at on the field view. */
  follow: 0.6,
  /** Moxie in the follow camera, against a person: she is drawn a touch smaller than her old size beside them. */
  dog: 0.9,
  /** A person on the field view with the camera in close. */
  field: 0.86,
  /**
   * The field view's own size for figures (`actorScale`, 1 up close and growing as the camera pulls back) over which
   * a figure comes back to its full size, so it stays as readable as it ever was on the full-resort map.
   */
  fieldFull: [1, 1.8] as const,
  /** Trees in the follow camera, against their size on the field view. */
  trees: 1.15,
} as const;

/** How big a person is drawn, as a share of their old size: `chasing` in the follow camera, else on the field view. */
export function figureSize(chasing: boolean, actorScale = 1): number {
  if (chasing) return FIGURE.follow;
  return FIGURE.field + (1 - FIGURE.field) * smoothstep(FIGURE.fieldFull[0], FIGURE.fieldFull[1], actorScale);
}

/** How big Moxie is drawn off the sled: full size beside the fast sled she was thrown from, her usual size anywhere else. */
export function roadDogScale(road: { thrown: unknown; chase: { t: number } | null } | null): number {
  const usual = FIGURE.follow * FIGURE.dog;
  if (road?.thrown) return 1;
  if (road?.chase) return 1 + (usual - 1) * smoothstep(0, 1.5, road.chase.t);
  return usual;
}
