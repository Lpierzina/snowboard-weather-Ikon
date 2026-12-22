// Titan Mountain's small solid props for the follow camera's scenes: the skis on Tomas's shoulder and the board under
// the Lead's arm as they carry them to the basket, a harness buckled on over a seated figure, and lunch on the Après
// patio (a beer and a burger each, and Moxie's treat). Built in the figures' own units and space (+x the way the
// carrier faces, +y across, z up from the snow or the seat; a standing person is about fifty tall), once each, and
// set down by the scene where they are.
// Pure numbers: no Phaser, no DOM, no WebGL.

import { FigureBuild, type SolidFigure } from './rescue-figures';

type RGB = readonly [number, number, number];
const rgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
const plain = (c: RGB) => () => c;

const SKI = rgb('#e5484d');
const SKI_TIP = rgb('#f2f5fa');
const BINDING = rgb('#1b2233');
const BOARD = rgb('#1f9d8b');
const BOARD_TOP = rgb('#e8eef6');
const HARNESS = rgb('#ff8a2a');
const BUCKLE = rgb('#c8ccd4');
const GLASS = rgb('#e8a43a');
const FOAM = rgb('#fbf6e8');
const PLATE = rgb('#f4f1ea');
const BUN = rgb('#c98a3c');
const PATTY = rgb('#5a3420');
const LETTUCE = rgb('#5fbf4a');
const FRIES = rgb('#f2c94e');
const TREAT = rgb('#d9b98a');

export type TitanProp = 'skis' | 'board' | 'harness' | 'beer' | 'burger' | 'treat';

function build(kind: TitanProp): SolidFigure {
  const b = new FigureBuild();
  switch (kind) {
    case 'skis':
      // A pair on the right shoulder, tips forward and up, bound together at the bindings.
      for (const dy of [-1.1, 1.1]) {
        b.tube([-22, 6 + dy, 39], [18, 6 + dy, 47], 0.7, 0.7, SKI, 4);
        b.tube([18, 6 + dy, 47], [22, 6 + dy, 49.5], 0.7, 0.5, SKI_TIP, 4);
      }
      b.slab(-3, 3, 4.2, 7.8, 41.5, 43.5, BINDING, BINDING);
      break;
    case 'board':
      // Held upright under the left arm, nose to the sky.
      b.sheet([-4.5, -9, 6], [4.5, -9, 6], [4.5, -9, 40], [-4.5, -9, 40], BOARD, 1.4);
      b.slab(-3, 3, -10.2, -9.6, 14, 18, BINDING, BINDING);
      b.slab(-3, 3, -10.2, -9.6, 28, 32, BINDING, BINDING);
      b.blob(0, -9, 40, 4.5, 0.8, 2.5, 0, plain(BOARD_TOP), 6, 3);
      break;
    case 'harness':
      // Over a seated figure: two straps down from the shoulders to the lap belt, and the buckle in the middle.
      for (const dy of [-3.2, 3.2]) b.tube([-1.5, dy, 34], [3.2, dy * 0.4, 12], 0.75, 0.75, HARNESS, 4);
      b.tube([3.4, -7, 11], [3.4, 7, 11], 0.8, 0.8, HARNESS, 4);
      b.slab(2.8, 4.8, -1.6, 1.6, 10, 14, BUCKLE, BUCKLE);
      break;
    case 'beer':
      b.tube([0, 0, 0], [0, 0, 7.5], 2.2, 2.4, GLASS, 8);
      b.blob(0, 0, 7.8, 2.5, 2.5, 1.2, 0, plain(FOAM), 8, 4);
      b.tube([2.2, 0, 2], [3.8, 0, 4.5], 0.5, 0.5, GLASS, 4);
      break;
    case 'burger':
      b.tube([0, 0, 0], [0, 0, 0.5], 7, 7, PLATE, 12);
      b.blob(0, 0, 1.6, 3.6, 3.6, 1.1, 0, plain(BUN), 8, 4);
      b.tube([0, 0, 2.4], [0, 0, 3.2], 3.9, 3.9, LETTUCE, 10);
      b.tube([0, 0, 3.2], [0, 0, 4.3], 3.5, 3.5, PATTY, 10);
      b.blob(0, 0, 5.4, 3.7, 3.7, 1.9, 0, plain(BUN), 8, 4);
      for (const [x, y] of [[4.5, 2], [5, 0.5], [4.2, -1.2], [3.8, 3.2]]) b.tube([x, y, 0.6], [x + 1.6, y - 0.5, 1.4], 0.45, 0.45, FRIES, 4);
      break;
    case 'treat':
      // A bone-shaped biscuit on the deck in front of her paws.
      b.tube([-2.6, 0, 0.7], [2.6, 0, 0.7], 0.7, 0.7, TREAT, 6);
      for (const x of [-2.8, 2.8]) for (const y of [-0.8, 0.8]) b.blob(x, y, 0.8, 0.95, 0.95, 0.8, 0, plain(TREAT), 6, 3);
      break;
  }
  return b.done();
}

const built = new Map<TitanProp, SolidFigure>();

export function titanProp(kind: TitanProp): SolidFigure {
  let f = built.get(kind);
  if (!f) built.set(kind, (f = build(kind)));
  return f;
}
