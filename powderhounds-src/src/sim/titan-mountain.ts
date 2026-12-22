// Titan Mountain: the biggest mountain in the game, in its own coordinate frame, one and a half times the Wild
// Mountain each way (6,600 across, 15,000 down the fall line against 4,400 and 10,000).
//
// It is built like an Alaskan peak. The top third, from the summit ridge down to about y 5,000, is extremely steep
// (a grade of 0.8, nearly twice the resort's riding grade) and fluted into spines: knife-edged ridges of snow
// running down the fall line with sluff channels between them. Cliffs cross it on three scales: walls between the
// spines that nobody survives, medium bands the Lead and Tomas air onto faces steep enough to land on, and small
// drops in the timber (titan-hazards.ts). The forest starts a third of the way down, at the top of the tree line,
// where the one level place on the mountain holds the lodge: Titan Lodge, its helipad, the first-aid station and the
// snowcat barn. Below that are two thirds of the mountain in timber: thick forest, old-growth glades with room to ski
// between the trunks and tall canopy over them, and tree wells round the small and medium trees. A creek rises small
// at the top of the forest and drains down through it, growing as it goes, with brush and downfall along both banks
// and snow bridges where the lines cross it. The snowcat road winds up from the yard at the foot of the mountain to
// the lodge in long switchbacks: graded, a cut through the trees, and buried in snow until a blade has been along it.
//
// Coordinates are this mountain's own: x across, +y downhill, from 0,0 at the top-left. `enterRegion(TITAN_TERRAIN)`
// points every terrain query here while a party is on it.

import type { Vec } from './geometry';
import { closestPointOnPolyline, dist, distanceToPolygonEdge, pointAlong, pointInPolygon, polylineLength } from './geometry';
import type { NaturalFeature } from './natural-features';
import type { RegionDebris, RegionProp, RegionSurface, RegionTerrain, RegionWall } from './region';
import { SLOPE, fbm, smoothstep } from './relief';
import { AIR_GRAVITY, launchKick } from './ride-air';
import { stream } from './rng';
import { TITAN_BANDS, TITAN_CLIFFS, TITAN_DROPS } from './titan-hazards';
import { cliffRelief, cliffRock, dropRelief, dropRock, huckLips, huckRelief, huckRock } from './wild-hazards';

export const TITAN = { width: 6600, height: 15000 } as const;
export const TITAN_PLAY = { minX: 120, maxX: TITAN.width - 120, minY: 700, maxY: TITAN.height - 200 } as const;
export const TITAN_SKIRT = { left: 3200, right: 3200, top: 1600, bottom: 1800 } as const;

/** Height lost per unit of fall line: the steep top third, and the timber below it. */
const GRADE = { high: 0.8, low: 0.34, from: 4300, to: 5400 } as const;
/** The valley floor at the foot: the yard and the base pad sit on it. */
const FLOOR = { from: 14150, to: 14400 } as const;

// --- a quick nearest-segment lookup ------------------------------------------------

/** The nearest point of a long line, found from the few pieces of it near a point. */
class LineIndex {
  private readonly cell: number;
  private readonly grid = new Map<number, number[]>();
  private readonly starts: number[] = [];
  constructor(readonly lines: readonly (readonly Vec[])[], cell = 220) {
    this.cell = cell;
    for (const [li, l] of lines.entries()) {
      let along = 0;
      for (let i = 0; i < l.length - 1; i++) {
        const a = l[i];
        const b = l[i + 1];
        const id = (li << 16) | i;
        this.starts[id] = along;
        along += Math.hypot(b.x - a.x, b.y - a.y);
        const x0 = Math.floor(Math.min(a.x, b.x) / cell);
        const x1 = Math.floor(Math.max(a.x, b.x) / cell);
        const y0 = Math.floor(Math.min(a.y, b.y) / cell);
        const y1 = Math.floor(Math.max(a.y, b.y) / cell);
        for (let gx = x0; gx <= x1; gx++) {
          for (let gy = y0; gy <= y1; gy++) {
            const k = gy * 8192 + gx;
            const list = this.grid.get(k);
            if (list) list.push(id);
            else this.grid.set(k, [id]);
          }
        }
      }
    }
  }

  /** The nearest point within `reach`: its distance, how far along its own line it is, and which line. */
  nearest(p: Vec, reach: number): { distance: number; along: number; line: number; point: Vec } {
    let best = { distance: Infinity, along: 0, line: -1, point: p };
    const c = this.cell;
    const r = Math.ceil(reach / c);
    const cx = Math.floor(p.x / c);
    const cy = Math.floor(p.y / c);
    const seen = new Set<number>();
    for (let gx = cx - r; gx <= cx + r; gx++) {
      for (let gy = cy - r; gy <= cy + r; gy++) {
        for (const id of this.grid.get(gy * 8192 + gx) ?? []) {
          if (seen.has(id)) continue;
          seen.add(id);
          const li = id >> 16;
          const i = id & 0xffff;
          const a = this.lines[li][i];
          const b = this.lines[li][i + 1];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const len2 = dx * dx + dy * dy || 1;
          const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
          const qx = a.x + dx * t;
          const qy = a.y + dy * t;
          const d = Math.hypot(p.x - qx, p.y - qy);
          if (d < best.distance) best = { distance: d, along: this.starts[id] + Math.sqrt(len2) * t, line: li, point: { x: qx, y: qy } };
        }
      }
    }
    return best.distance <= reach ? best : { distance: Infinity, along: 0, line: -1, point: p };
  }
}

/** A smooth line through the bends: Catmull-Rom, `per` points to a span. */
function smooth(points: readonly Vec[], per = 8): Vec[] {
  const out: Vec[] = [];
  const at = (i: number): Vec => points[Math.max(0, Math.min(points.length - 1, i))];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * b.x + (c.x - a.x) * t + (2 * a.x - 5 * b.x + 4 * c.x - d.x) * t2 + (3 * b.x - a.x - 3 * c.x + d.x) * t3),
        y: 0.5 * (2 * b.y + (c.y - a.y) * t + (2 * a.y - 5 * b.y + 4 * c.y - d.y) * t2 + (3 * b.y - a.y - 3 * c.y + d.y) * t3),
      });
    }
  }
  out.push({ ...points[points.length - 1] });
  return out;
}

const pts = (...p: [number, number][]): Vec[] => p.map(([x, y]) => ({ x, y }));

/**
 * A line with its bends below `fromY` (the trees) rounded off: each corner of more than `least` radians becomes a
 * curve tangent to both legs, `radius` round where the legs are long enough for it and tighter where they are not, so
 * whoever rides it, looking a little ahead, keeps to its lane through the timber rather than cutting a corner into
 * the trees. Each leg keeps a straight middle: a run into a jump and away from it stays straight.
 */
function roundBends(points: readonly Vec[], { radius = 220, fromY = 4900, least = 0.2 } = {}): Vec[] {
  const out: Vec[] = [{ ...points[0] }];
  for (let i = 1; i < points.length - 1; i++) {
    const [a, v, b] = [points[i - 1], points[i], points[i + 1]];
    const la = dist(a, v);
    const lb = dist(v, b);
    const ua = { x: (v.x - a.x) / la, y: (v.y - a.y) / la };
    const ub = { x: (b.x - v.x) / lb, y: (b.y - v.y) / lb };
    const bend = Math.acos(Math.max(-1, Math.min(1, ua.x * ub.x + ua.y * ub.y)));
    if (v.y < fromY || bend < least) {
      out.push({ ...v });
      continue;
    }
    const cut = Math.min(radius * Math.tan(bend / 2), 0.45 * la, 0.45 * lb);
    const p0 = { x: v.x - ua.x * cut, y: v.y - ua.y * cut };
    const p1 = { x: v.x + ub.x * cut, y: v.y + ub.y * cut };
    // A quadratic curve from one leg to the other with the corner as its control point.
    const n = Math.max(2, Math.ceil(cut / 15));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const [w0, w1, w2] = [(1 - t) * (1 - t), 2 * (1 - t) * t, t * t];
      out.push({ x: w0 * p0.x + w1 * v.x + w2 * p1.x, y: w0 * p0.y + w1 * v.y + w2 * p1.y });
    }
  }
  out.push({ ...points[points.length - 1] });
  return out;
}

// --- places ------------------------------------------------------------------------

export type TitanPadId = 'titan-summit-lz' | 'west-shoulder-lz' | 'glacier-col-lz' | 'hanging-shelf-lz' | 'lodge-lz' | 'titan-base-lz';

export interface TitanPad {
  id: TitanPadId;
  name: string;
  pos: Vec;
  /** Flat, clear ground a skid sits on, and the cleared rotor circle round it. */
  pad: number;
  clear: number;
  /** 0..1: how much of the ridge wind reaches it. */
  exposure: number;
  /** A pad high on the mountain, to drop from; the lodge's and the base's are for picking up and parking. */
  top: boolean;
  /** In the guide's words. */
  where: string;
}

/** Where the helicopter may set down: four on the steep top third to drop from, the lodge's, and the base. */
export const TITAN_PADS: Record<TitanPadId, TitanPad> = {
  'titan-summit-lz': { id: 'titan-summit-lz', name: 'Titan Summit', pos: { x: 3300, y: 1000 }, pad: 46, clear: 120, exposure: 1, top: true, where: 'the summit, over the Summit Spines' },
  'west-shoulder-lz': { id: 'west-shoulder-lz', name: 'West Shoulder', pos: { x: 1250, y: 1750 }, pad: 46, clear: 120, exposure: 0.7, top: true, where: 'the West Face, over the flutes' },
  'glacier-col-lz': { id: 'glacier-col-lz', name: 'Glacier Col', pos: { x: 5350, y: 1500 }, pad: 46, clear: 120, exposure: 0.85, top: true, where: 'the col above the hanging glacier and the Keyhole' },
  'hanging-shelf-lz': { id: 'hanging-shelf-lz', name: 'Hanging Shelf', pos: { x: 2050, y: 3350 }, pad: 44, clear: 110, exposure: 0.5, top: true, where: 'a shelf in the middle of the face, over the Shelf Ledges' },
  'lodge-lz': { id: 'lodge-lz', name: 'Lodge Helipad', pos: { x: 3930, y: 5085 }, pad: 40, clear: 110, exposure: 0.25, top: false, where: 'beside Titan Lodge at the tree line' },
  'titan-base-lz': { id: 'titan-base-lz', name: 'Titan Base', pos: { x: 4300, y: 14600 }, pad: 60, clear: 200, exposure: 0.05, top: false, where: 'the valley floor at the foot of the mountain' },
};
export const TITAN_PAD_IDS = Object.keys(TITAN_PADS) as TitanPadId[];
export const TITAN_TOP_PADS = TITAN_PAD_IDS.filter((id) => TITAN_PADS[id].top);

/** The one level place on the mountain, at the top of the tree line: an ellipse of level ground, and a ramp round it. */
export const LODGE = { pos: { x: 3700, y: 5130 } as Vec, level: { x: 300, y: 160 }, ramp: 220 } as const;

export interface TitanBuilding {
  id: 'lodge' | 'first-aid' | 'cat-barn' | 'apres';
  name: string;
  /** Middle of its footprint, its size across (x) and down (y), and its height to the ridge. */
  pos: Vec;
  w: number;
  d: number;
  h: number;
}

export const TITAN_BUILDINGS: readonly TitanBuilding[] = [
  { id: 'lodge', name: 'Titan Lodge', pos: { x: 3640, y: 5080 }, w: 150, d: 84, h: 116 },
  { id: 'first-aid', name: 'First Aid Station', pos: { x: 3470, y: 5175 }, w: 54, d: 44, h: 88 },
  { id: 'cat-barn', name: 'Snowcat Barn', pos: { x: 3860, y: 5195 }, w: 84, d: 64, h: 100 },
  { id: 'apres', name: 'Après Restaurant & Bar', pos: { x: 3515, y: 5058 }, w: 74, d: 52, h: 92 },
];

/**
 * The Après Restaurant & Bar's patio: a timber deck along its south front, in the sun, over the drop of the whole
 * mountain below the lodge. One table out on it is the lunch scene's: the Lead on its west side and Tomas on its
 * east, facing each other across it, Moxie lying at their feet on the side toward the building, and the steps down
 * off the deck's south edge to the snow. Sizes are the people's (drawn at the follow camera's size): a person
 * stands about 26 tall.
 */
export const TITAN_APRES = (() => {
  const table: Vec = { x: 3522, y: 5108 };
  return {
    deck: { minX: 3466, maxX: 3568, minY: 5084, maxY: 5134, h: 3 },
    table,
    /** The other tables out on the deck, each with its umbrella. */
    tables: [{ x: 3484, y: 5100 }, { x: 3554, y: 5100 }, { x: 3484, y: 5124 }] as readonly Vec[],
    seats: { lead: { x: table.x - 9, y: table.y }, tomas: { x: table.x + 9, y: table.y } } as const,
    dog: { x: table.x - 2, y: table.y - 9 } as Vec,
    steps: { x: 3522, y: 5150 } as Vec,
  } as const;
})();

/**
 * The patio deck's top over the snow: level, at the deck's height over the highest snow under its corners and its
 * middle, so it never dips into the level ground's slight fall. The building and the scene on it both stand on this.
 */
export function apresDeckTop(ground: (x: number, y: number) => number): number {
  const d = TITAN_APRES.deck;
  let top = -Infinity;
  for (const [x, y] of [[d.minX, d.minY], [d.maxX, d.minY], [d.minX, d.maxY], [d.maxX, d.maxY], [(d.minX + d.maxX) / 2, (d.minY + d.maxY) / 2]]) top = Math.max(top, ground(x, y));
  return top + d.h;
}

/** The patio's furniture, in world units at the size people are drawn at in the follow camera. */
export const APRES_FURNITURE = { table: { top: 12.5, radius: 7.5 }, chair: { seat: 7.6, back: 16, half: 3.6 }, umbrella: { pole: 34, radius: 17 } } as const;

/** The snowcat: its yard on the valley floor where it waits, and its parking place in front of the barn at the lodge. */
export const TITAN_CAT = {
  yard: { x: 5000, y: 14470, r: 170 } as const,
  /** Where it stands waiting in the yard, and which way it points: up the road. */
  waits: { x: 4930, y: 14470 } as Vec,
  park: { x: 3860, y: 5270 } as Vec,
  /** Within this of the park is parked. */
  reach: 70,
} as const;

/** The foot of every line: beside the snowcat in the yard. "At the bottom" is within `reach` of it. */
export const TITAN_FINISH = { pos: { x: 4820, y: 14420 } as Vec, reach: 130 } as const;

// --- the lines -----------------------------------------------------------------------

export interface TitanLine {
  id: string;
  name: string;
  /** The pad it drops from. */
  from: TitanPadId;
  /** The way down, pad to the snowcat at the foot. */
  line: readonly Vec[];
  rating: 'expert' | 'extreme';
  /** Where on the mountain it goes, in a few words, for the pad board. */
  side: string;
  /** What Tomas says at the top. */
  says: string;
  /**
   * How far down it runs in the track of the pad's line before it, before it goes its own way: 0 for a pad's first.
   * What is placed along a line (kickers, moguls, the spines' toes) is placed along that stretch once, by the first.
   */
  shares: number;
}

const FOOT: [number, number][] = [[4870, 14420]];

/** Each top line's way down, pad to the foot, before its bends in the timber are rounded. */
const SUMMIT_SPINES: [number, number][] = [[3300, 1060], [3285, 1400], [3245, 1800], [3205, 2100], [3190, 2400], [3150, 2800], [3100, 3300], [3060, 3800], [3040, 4200], [3060, 4450],
  [3100, 4700], [3200, 5000], [3330, 5400], [3405, 5960], [3420, 6050], [3430, 6120], [3535, 6710], [3525, 6800], [3515, 6870], [3900, 7350],
  [4380, 7860], [4390, 7950], [4395, 8020], [4105, 8565], [4095, 8655], [4085, 8725], [3870, 9210], [3860, 9300], [3850, 9370], [4195, 10155],
  [4205, 10245], [4215, 10310], [4150, 11000], [4115, 11810], [4120, 11900], [4125, 11970], [4250, 12700], [4450, 13300], [4525, 13785], [4560, 13870],
  [4585, 13935]];
const WEST_FLUTES: [number, number][] = [[1250, 1810], [1290, 2050], [1330, 2300], [1400, 2700], [1470, 3100], [1560, 3500], [1680, 3900], [1780, 4300], [1830, 4650], [1900, 5200],
  [2000, 5900], [2100, 6700], [2175, 7310], [2170, 7400], [2165, 7470], [2000, 7900], [1700, 8500], [1450, 9150], [1380, 9800], [1500, 10450],
  [1750, 11050], [2100, 11650], [2500, 12200], [2900, 12650], [3250, 13000], [3600, 13300], [3950, 13600], [4400, 14050]];
const COL_KEYHOLE: [number, number][] = [[5340, 1560], [5300, 2000], [5240, 2500], [5190, 3000], [5180, 3300], [5180, 3460], [5180, 3580], [5160, 3900], [5050, 4300], [4900, 4700],
  [4750, 5100], [4600, 5500], [4720, 6000], [4950, 6600], [5200, 7150], [5480, 7650], [5700, 8100], [5850, 8750], [5690, 9005], [5575, 9100],
  [5455, 9195], [5450, 9700], [5480, 10150], [5551, 10430], [5662, 10530], [5773, 10630], [5820, 11150], [5820, 11600], [5565, 12035], [5445, 12130], [5330, 12220], [5300, 12700],
  [5150, 13200], [5000, 13750]];
const SHELF_LEDGES: [number, number][] = [[2060, 3410], [2090, 3650], [2130, 4000], [2200, 4400], [2300, 4800], [2420, 5200], [2500, 5700], [2450, 6300], [2440, 7000], [2460, 7710],
  [2455, 7800], [2455, 7870], [2380, 8450], [2280, 8910], [2290, 9000], [2295, 9070], [2550, 9500], [2900, 9800], [3238, 10040], [3400, 10155],
  [3600, 10450], [3720, 10750], [3800, 11300], [3815, 11710], [3805, 11800], [3800, 11870], [3950, 12600], [4250, 13300], [4525, 13785], [4560, 13870], [4585, 13935]];

/** A pad's second line: down its first line's track to the point `at` on it, then its own way. */
function branch(first: [number, number][], at: [number, number], ...own: [number, number][]): [number, number][] {
  const i = first.findIndex(([x, y]) => x === at[0] && y === at[1]);
  if (i < 0) throw new Error(`no point ${at} on the line`);
  return [...first.slice(0, i + 1), ...own];
}

const DRAWN: readonly Omit<TitanLine, 'shares'>[] = [
  // The four from the top each cover their own side of the mountain below the trees, and go jump to jump down it:
  // straight down into each pillow, drop and roll from above it, a traverse to the next, and a kicker in the snow
  // wherever the timber runs long between them (TITAN_KICKERS). Their bends in the timber are rounded (roundBends).
  {
    id: 'summit-spines', name: 'Summit Spines', from: 'titan-summit-lz', rating: 'extreme',
    side: 'Down the middle, every pillow in the Cathedral',
    says: 'Down the channel between the spines, over the Spine Steps and the Big Step, then every pillow in the Cathedral. Don’t lose me!',
    // The middle: the Lodge parkland's roll and pillow, then the Cathedral's roll, the Choir and Spruce steps and the
    // Organ drop, and the lower forest's roll to the run-out.
    line: roundBends(pts(...SUMMIT_SPINES, ...FOOT)),
  },
  {
    id: 'west-flutes', name: 'West Face Flutes', from: 'west-shoulder-lz', rating: 'extreme',
    side: 'Out west through the Ghost Pines',
    says: 'The flutes, then the band. Square to the lip and send it. Then we go wide: out west through the Ghost Pines, and over the creek low down.',
    // The west: the Ghost pillow, then out through the far side of the Ghost Pine glades and down the lower west
    // timber to fly the creek.
    line: roundBends(pts(...WEST_FLUTES, ...FOOT)),
  },
  {
    id: 'col-keyhole', name: 'The Keyhole', from: 'glacier-col-lz', rating: 'extreme',
    side: 'The east timber, off the cat road’s berm',
    says: 'Through the Keyhole. It’s one gap in the Teeth: stay in my track or you’re over the wall. Then the east timber, off the cat road’s berm every time we cross it!',
    // The east: across every leg of the cat road's switchbacks, square to its berm each time to go off it, back into
    // the timber below.
    line: roundBends(pts(...COL_KEYHOLE, ...FOOT)),
  },
  {
    id: 'shelf-ledges', name: 'Hanging Shelf Ledges', from: 'hanging-shelf-lz', rating: 'expert',
    side: 'Into the old growth, over the creek',
    says: 'Off the shelf, over the ledges, into the old growth: the Shelf pillow, the Ghost roll, then the creek. Cross where I cross.',
    // West of the middle: the Shelf pillow and the Ghost roll, over the creek, then the Old-growth step and the
    // run-out's roll.
    line: roundBends(pts(...SHELF_LEDGES, ...FOOT)),
  },
  {
    id: 'lodge-cathedral', name: 'Cathedral Glades', from: 'lodge-lz', rating: 'expert',
    side: 'Down the Cathedral Glades',
    says: 'Out past the barn, off the cat road’s berm and into the Cathedral. Big trees, big gaps: stay off the little ones, they’ve got wells.',
    line: pts([3930, 5150], [4120, 5185], [4320, 5225], [4400, 5285], [4410, 5450], [4320, 5900], [4150, 6600], [4250, 7400], [4150, 8200], [4050, 9000], [4150, 9800], [4250, 10600], [4350, 11400], [4450, 12200],
      [4550, 13000], [4650, 13700], ...FOOT),
  },
  {
    id: 'lodge-creek', name: 'Creekside Old Growth', from: 'lodge-lz', rating: 'expert',
    side: 'Down the creek’s east bank',
    says: 'Down the creek’s east bank, the whole way. Stay out of the brush, and don’t go swimming.',
    line: pts([3460, 5330], [3330, 5800], [3200, 6500], [3110, 7300], [3290, 8100], [3520, 8900], [3480, 9700], [3650, 10500], [3850, 11300], [3780, 12100],
      [3900, 12900], [4100, 13600], [4500, 14100], ...FOOT),
  },
  // And a second way down from each top pad: down its first line's track through the steep top third, then off on
  // ground none of the first lines ride, jump to jump down it.
  {
    id: 'west-outer', name: 'Far West Timber', from: 'west-shoulder-lz', rating: 'extreme',
    side: 'Way out to the far west timber',
    says: 'The flutes and the band, then we peel off west: way out to the far timber nobody rides, then the long way home over the creek.',
    // Out past the Ghost Pines to the far west timber, down it, then the lower west to fly the creek low down.
    line: roundBends(pts(...branch(WEST_FLUTES, [1830, 4650],
      [1720, 5150], [1500, 5700], [1200, 6350], [930, 7050], [760, 7800], [729, 8110], [720, 8200], [713, 8270], [690, 9000],
      [725, 9711], [735, 9800], [743, 9870], [960, 10950], [1068, 11193], [1105, 11275], [1134, 11339], [1250, 11600], [1650, 12150],
      [2100, 12650], [2600, 13050], [3100, 13350], [3600, 13560], [4050, 13820], [4450, 14100]), ...FOOT)),
  },
  {
    id: 'shelf-bank', name: 'West Bank Timber', from: 'hanging-shelf-lz', rating: 'expert',
    side: 'Down the creek’s west bank',
    says: 'Off the shelf, over the ledges, the Shelf pillow, then we stay on the creek’s west bank the whole way down and fly it at the bottom.',
    // Off the Shelf pillow down the creek's west bank, across the Flutes' way home, and over the creek low down.
    line: roundBends(pts(...branch(SHELF_LEDGES, [2455, 7870],
      [2640, 8380], [2690, 9000], [2684, 9386], [2695, 9475], [2703, 9544], [2740, 9850], [2800, 10600], [2850, 11350], [2880, 12050],
      [2898, 12260], [2905, 12350], [2911, 12420], [3050, 12650], [3330, 12830], [3610, 13020], [4100, 13450], [4450, 13950]), ...FOOT)),
  },
  {
    id: 'summit-east', name: 'The Transept', from: 'titan-summit-lz', rating: 'extreme',
    side: 'Under the lodge, inside the road’s bends',
    says: 'Same channel, same Spine Steps and Big Step, then we cut east under the lodge and go down inside the cat road’s bends.',
    // Under the lodge, across the Cathedral's head, and down the timber inside the switchbacks to the run-out.
    line: roundBends(pts(...branch(SUMMIT_SPINES, [3330, 5400],
      [3700, 5760], [4100, 6100], [4450, 6450], [4650, 6950], [4717, 7810], [4715, 7900], [4713, 7970], [4700, 8500], [4700, 9300],
      [4720, 10100], [4720, 10410], [4720, 10500], [4720, 10570], [4720, 10900], [4760, 11700], [4830, 12500], [4841, 12810], [4845, 12900],
      [4848, 12970], [4860, 13300], [4870, 13900]), ...FOOT)),
  },
  {
    id: 'col-east', name: 'The East Edge', from: 'glacier-col-lz', rating: 'extreme',
    side: 'Out to the mountain’s east edge',
    says: 'Through the Keyhole and down its spines, then hard left, out past the cat road’s bends to the east edge of the mountain, and off its berm square to finish.',
    // Out east under the Teeth, down the mountain's east edge beyond the road's bends, then across its last bend but
    // one, square to the berm, and home inside the last.
    line: roundBends(pts(...branch(COL_KEYHOLE, [5050, 4300],
      [5300, 4900], [5700, 5400], [6050, 5900], [6280, 6400], [6330, 7200], [6324, 8310], [6325, 8400], [6326, 8470], [6330, 8800],
      [6340, 9600], [6326, 10710], [6325, 10800], [6324, 10870], [6320, 11200], [6300, 11900], [6084, 12395], [5850, 12575], [5655, 12725],
      [5450, 13150], [5250, 13700], [5000, 14100]), ...FOOT)),
  },
];

/** How far down `l` runs in the track of any of `earlier`, before it leaves it. */
function sharedRun(l: readonly Vec[], earlier: readonly (readonly Vec[])[]): number {
  if (!earlier.length) return 0;
  const length = polylineLength(l);
  let s = 0;
  while (s + 5 <= length && earlier.some((o) => closestPointOnPolyline(pointAlong(l, s + 5), o).distance < 0.5)) s += 5;
  return s;
}

export const TITAN_LINES: readonly TitanLine[] = DRAWN.map((l, i) => ({
  ...l,
  shares: sharedRun(l.line, DRAWN.slice(0, i).filter((o) => o.from === l.from).map((o) => o.line)),
}));

const LINE_INDEX = new LineIndex(TITAN_LINES.map((l) => l.line), 220);

/** How far a point is from the nearest of Tomas's lines, up to `reach` (Infinity beyond). */
export function titanLineGap(p: Vec, reach = 240): number {
  return LINE_INDEX.nearest(p, reach).distance;
}

// --- the creek --------------------------------------------------------------------------

const CREEK_BENDS = pts([2600, 5450], [2700, 6000], [2900, 6700], [2850, 7400], [3050, 8200], [3300, 9000], [3200, 9800], [3400, 10600], [3600, 11400],
  [3500, 12200], [3650, 13000], [3550, 13700], [3450, 14300], [3400, 15400]);

export const TITAN_CREEK = (() => {
  const line = smooth(CREEK_BENDS, 10);
  /**
   * The ditch it runs in: its walls rise from the water to `wall` beyond the bank, `depth` deep at the top of the
   * forest and at the foot. Over a snow bridge the snow has filled all but `dip` of it, eased in over `ease` either side.
   */
  const ditch = { wall: 30, depth: [7, 17] as const, dip: 0, ease: 45 };
  return { line, length: polylineLength(line), bank: 26, brush: 74, ditch };
})();
const CREEK_INDEX = new LineIndex([TITAN_CREEK.line], 250);

/** Half the creek's width a share `t` of the way down it: a trickle at the top of the forest, a stream at the foot. */
export function creekHalf(along: number): number {
  return 3 + 15 * smoothstep(0, TITAN_CREEK.length * 0.9, along);
}

/** Where the lines cross it, the snow is bridged over the water: the along of each crossing, and how long it is. */
export const SNOW_BRIDGES: readonly { along: number; at: Vec; half: number; line: string }[] = (() => {
  const out: { along: number; at: Vec; half: number; line: string }[] = [];
  for (const l of TITAN_LINES) {
    const line = l.line;
    for (let i = 0; i < line.length - 1; i++) {
      const n = Math.ceil(dist(line[i], line[i + 1]) / 10);
      for (let k = 0; k <= n; k++) {
        const p = { x: line[i].x + ((line[i + 1].x - line[i].x) * k) / n, y: line[i].y + ((line[i + 1].y - line[i].y) * k) / n };
        const c = CREEK_INDEX.nearest(p, 40);
        if (c.distance < 6 && !out.some((b) => Math.abs(b.along - c.along) < 120)) out.push({ along: c.along, at: { ...c.point }, half: 60, line: l.id });
      }
    }
  }
  return out;
})();

/** The creek at a point: how far from its middle, how far along it, and its half width there. Null far from it. */
export function creekAt(p: Vec, reach = 700): { distance: number; along: number; half: number; point: Vec } | null {
  const c = CREEK_INDEX.nearest(p, reach);
  if (c.distance === Infinity) return null;
  return { distance: c.distance, along: c.along, half: creekHalf(c.along), point: c.point };
}

/** On a snow bridge over it. */
export function onSnowBridge(along: number): boolean {
  return SNOW_BRIDGES.some((b) => Math.abs(b.along - along) <= b.half);
}

/** 0..1: how far the snow of a bridge has filled the ditch here, easing out either side of it. */
export function bridgeFill(along: number): number {
  let most = 0;
  for (const b of SNOW_BRIDGES) most = Math.max(most, 1 - smoothstep(b.half, b.half + TITAN_CREEK.ditch.ease, Math.abs(b.along - along)));
  return most;
}

/** How deep the creek's ditch is cut a distance from its middle, at `along` down it with its water `half` wide. */
export function creekDitch(distance: number, along: number, half: number): number {
  const D = TITAN_CREEK.ditch;
  const deep = D.depth[0] + (D.depth[1] - D.depth[0]) * smoothstep(0, TITAN_CREEK.length, along);
  return deep * (1 - smoothstep(half * 0.6, half + D.wall, distance)) * (1 - (1 - D.dip) * bridgeFill(along));
}

/**
 * The creek jumps: where a line crosses the creek, a lip in the snow bridge on the uphill bank, `back` short of the
 * water, to fly the creek rather than ride over it. Either side of the bridge the ditch is open.
 */
export const CREEK_JUMP = { back: 6, rise: 4.2, width: 26, runup: 30, tail: 22, minSpeed: 55 } as const;
export const TITAN_CREEK_LIPS: readonly NaturalFeature[] = SNOW_BRIDGES.map((b) => {
  const l = TITAN_LINES.find((x) => x.id === b.line) as TitanLine;
  // Back up the line from the crossing until the bank is `back` behind: the line can cross the creek at a slant.
  let at = closestPointOnPolyline(b.at, l.line).along;
  for (let k = 0; k < 200; k++) {
    const c = CREEK_INDEX.nearest(pointAlong(l.line, at), 200);
    if (c.distance >= creekHalf(c.along) + CREEK_JUMP.back) break;
    at -= 1;
  }
  const lip = pointAlong(l.line, at);
  const ahead = pointAlong(l.line, at + 20);
  const back = pointAlong(l.line, at - 20);
  const n = dist(ahead, back) || 1;
  return {
    id: `titan-creek-jump-${l.id}`, name: 'Creek jump', lip: { x: lip.x, y: lip.y }, forward: { x: (ahead.x - back.x) / n, y: (ahead.y - back.y) / n },
    width: CREEK_JUMP.width, runup: CREEK_JUMP.runup, tail: CREEK_JUMP.tail, rise: CREEK_JUMP.rise, minSpeed: CREEK_JUMP.minSpeed, dog: false, rock: false,
  };
});

/** In the open water, where a rider goes in: inside its banks, off every snow bridge. */
export function inCreekWater(p: Vec): boolean {
  const c = creekAt(p, 40);
  return !!c && c.distance < c.half && !onSnowBridge(c.along);
}

// --- the snowcat road -------------------------------------------------------------------

/** The switchbacks, surveyed from the yard up to the barn at the lodge. */
const ROAD_BENDS = pts([4930, 14470], [5300, 14200], [5800, 13600], [6150, 13100], [6100, 12900], [5600, 12250], [5000, 11500], [4950, 11300],
  [5500, 10650], [6150, 9900], [6100, 9700], [5550, 9000], [5000, 8300], [4950, 8100], [5500, 7450], [6150, 6750], [6100, 6550], [5600, 6100],
  [5100, 5700], [4700, 5420], [4250, 5310], [3860, 5262]);

export const TITAN_ROAD = (() => {
  const line = smooth(ROAD_BENDS, 10);
  return {
    line,
    length: polylineLength(line),
    /** The graded bed either side of its middle, the blend back to the slope beyond it, and the cut through the trees. */
    half: 44,
    blend: 70,
    clear: 64,
  };
})();
const ROAD_INDEX = new LineIndex([TITAN_ROAD.line], 200);

/** The road at a point: how far from its middle and how far up it from the yard; null farther than `reach`. */
export function titanRoadAt(p: Vec, reach = 260): { distance: number; along: number; point: Vec } | null {
  const c = ROAD_INDEX.nearest(p, reach);
  return c.distance === Infinity ? null : { distance: c.distance, along: c.along, point: c.point };
}

/** How far from the road's middle a point is: far outside the cut is a large number. */
export function titanRoadGap(p: Vec): number {
  return titanRoadAt(p)?.distance ?? 1000;
}

/** The point `s` up the road from the yard. */
export function titanRoadPoint(s: number): Vec {
  return pointAlong(TITAN_ROAD.line, Math.max(0, Math.min(TITAN_ROAD.length, s)));
}

// --- relief -------------------------------------------------------------------------------

/** The fall line's own height, before anything shapes it: a table, so the change of grade is integrated once. */
const PROFILE = (() => {
  const step = 10;
  const from = -2000;
  const to = TITAN.height + 2400;
  const n = Math.ceil((to - from) / step) + 1;
  const h = new Float64Array(n);
  const grade = (y: number): number => GRADE.low + (GRADE.high - GRADE.low) * (1 - smoothstep(GRADE.from, GRADE.to, y));
  h[n - 1] = 0;
  for (let i = n - 2; i >= 0; i--) h[i] = h[i + 1] + grade(from + (i + 0.5) * step) * step;
  return { step, from, h };
})();

function profile(y: number): number {
  const u = (y - PROFILE.from) / PROFILE.step;
  const i = Math.max(0, Math.min(PROFILE.h.length - 2, Math.floor(u)));
  const k = Math.max(0, Math.min(1, u - i));
  return PROFILE.h[i] * (1 - k) + PROFILE.h[i + 1] * k;
}

/** The floor's height: what the profile is at the top of the valley floor. */
const FLOOR_H = profile(FLOOR.to) + 30;

function crestY(x: number): number {
  return 520 + 80 * Math.sin(x / 700) + 50 * fbm(x / 330, 7.3) + 0.000025 * (x - 3300) ** 2;
}

/** The hanging glacier under the col: a broad smooth bowl, no spines. */
function glacier(x: number, y: number): number {
  return 1 - smoothstep(0.5, 1.1, Math.hypot((x - 5150) / 760, (y - 2350) / 860));
}

/** The spines: knife-edged ridges down the fall line, with sluff channels between them, on the steep top third. */
function spines(x: number, y: number): number {
  const reach = smoothstep(820, 1250, y) * (1 - smoothstep(4100, 4850, y));
  if (reach <= 0) return 0;
  const p = { x, y };
  let a = 64 * reach * (1 - 0.8 * glacier(x, y));
  // Each line runs down a channel, and the pads sit on calm snow.
  a *= smoothstep(44, 170, LINE_INDEX.nearest(p, 180).distance);
  for (const id of TITAN_TOP_PADS) {
    const lz = TITAN_PADS[id];
    a *= smoothstep(lz.clear, lz.clear + 240, Math.hypot(x - lz.pos.x, y - lz.pos.y));
  }
  if (a < 0.5) return 0;
  const spacing = 175;
  const warp = x + 60 * Math.sin(y / 560 + x / 1500) + 38 * fbm(x / 400 + 3, y / 700 + 9);
  const phase = warp / spacing;
  const u = phase - Math.floor(phase) - 0.5;
  const t = 1 - 2 * Math.abs(u);
  return a * (t ** 1.6 - 0.42);
}

/** The mountain before the benches, the lodge, the road and the cliffs are cut into it. */
function rawElevation(x: number, y: number): number {
  let h = profile(y);
  // The summit massif, and the fall behind the skyline.
  h += 520 * Math.exp(-(((x - 3300) / 1500) ** 2) - ((y - 900) / 1300) ** 2);
  const sky = crestY(x);
  h += 140 * Math.exp(-(((y - sky - 60) / 130) ** 2));
  if (y < sky + 60) h -= (sky + 60 - y) * 1.4;
  h -= 150 * glacier(x, y) * (1 - smoothstep(2300, 3300, y));
  h += spines(x, y);
  // Noise: rougher high up, where it is rock and wind, smoother in the timber.
  const rough = 1 - 0.5 * smoothstep(4000, 6000, y);
  h += 90 * fbm(x / 700 + 13, y / 700 + 3) + rough * 26 * fbm(x / 180 + 2, y / 180 + 9) + 6 * fbm(x / 45 + 7, y / 45 + 1);
  // The creek: a draw the forest drains into, and the bed cut into the bottom of it, bridged where a line crosses.
  if (y > 5200) {
    const c = creekAt({ x, y }, 700);
    if (c) {
      const grow = smoothstep(0, TITAN_CREEK.length, c.along);
      h -= (18 + 34 * grow) * Math.exp(-((c.distance / 340) ** 2)) * smoothstep(5200, 5600, y);
      const deep = 2.5 + 7 * grow;
      const bank = c.half + 14;
      if (c.distance < bank && !onSnowBridge(c.along)) h -= deep * (1 - smoothstep(c.half * 0.4, bank, c.distance));
      // The ditch it has cut for itself, with walls you see from the trees, filled to a dip where a line bridges it.
      if (c.distance < c.half + TITAN_CREEK.ditch.wall) h -= creekDitch(c.distance, c.along, c.half) * smoothstep(5200, 5600, y);
    }
  }
  // The valley floor.
  const t = smoothstep(FLOOR.from, FLOOR.to, y);
  if (t > 0) h = h * (1 - t) + (FLOOR_H + 24 * fbm(x / 420 + 4, y / 420 + 8)) * t;
  // Beyond the rectangle the flanks fall away into neighbouring ridges, which are scenery.
  const out = Math.max(0, -x, x - TITAN.width);
  if (out > 0) h += (-0.12 * out + 300 * fbm(x / 520 + 19, y / 640 + 14)) * smoothstep(0, 900, out);
  return h;
}

const benchHeight = new Map<string, number>();
function benchOf(id: string, at: Vec): number {
  let h = benchHeight.get(id);
  if (h === undefined) {
    h = rawElevation(at.x, at.y);
    benchHeight.set(id, h);
  }
  return h;
}

/** The ground with the pads and the lodge cut level and the road graded into it, before the cliffs. */
function benched(x: number, y: number): number {
  let h = rawElevation(x, y);
  for (const id of TITAN_PAD_IDS) {
    if (id === 'lodge-lz') continue;
    const lz = TITAN_PADS[id];
    const d = Math.hypot(x - lz.pos.x, y - lz.pos.y);
    const outer = lz.clear + 200;
    if (d >= outer) continue;
    const level = benchOf(id, lz.pos) - (y - lz.pos.y) * 0.16;
    const w = 1 - smoothstep(lz.pad, outer, d);
    h = h * (1 - w) + level * w;
  }
  // The lodge: the one level place, with a slight fall to drain it.
  const e = Math.hypot((x - LODGE.pos.x) / LODGE.level.x, (y - LODGE.pos.y) / LODGE.level.y);
  const scaleOut = Math.min(LODGE.level.x, LODGE.level.y);
  const beyond = (e - 1) * scaleOut;
  if (beyond < LODGE.ramp) {
    const level = benchOf('lodge', LODGE.pos) - (y - LODGE.pos.y) * 0.05;
    const w = 1 - smoothstep(0, LODGE.ramp, beyond);
    h = h * (1 - w) + level * w;
  }
  return h;
}

/** The road's own bed height up its length: the ground under its middle, smoothed to a steady grade. */
const ROAD_BED = (() => {
  const step = 20;
  const n = Math.ceil(TITAN_ROAD.length / step) + 1;
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const p = titanRoadPoint(i * step);
    raw[i] = benched(p.x, p.y);
  }
  const out = new Float64Array(n);
  const w = 8;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let k = 0;
    for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) {
      sum += raw[j];
      k++;
    }
    out[i] = sum / k;
  }
  return { step, h: out };
})();

function roadBed(along: number): number {
  const u = along / ROAD_BED.step;
  const i = Math.max(0, Math.min(ROAD_BED.h.length - 2, Math.floor(u)));
  const k = Math.max(0, Math.min(1, u - i));
  return ROAD_BED.h[i] * (1 - k) + ROAD_BED.h[i + 1] * k;
}

/** The relief everyone rides: benches, lodge and road in, and the lethal cliffs cut down from their lips. */
export function titanElevation(x: number, y: number): number {
  let h = benched(x, y);
  if (y > 5000) {
    const r = ROAD_INDEX.nearest({ x, y }, TITAN_ROAD.half + TITAN_ROAD.blend);
    if (r.distance !== Infinity) {
      const w = 1 - smoothstep(TITAN_ROAD.half * 0.7, TITAN_ROAD.half + TITAN_ROAD.blend, r.distance);
      h = h * (1 - w) + roadBed(r.along) * w;
    }
  }
  return h - cliffRelief(x, y, TITAN_CLIFFS);
}

// --- rock ------------------------------------------------------------------------------

/** Rock towers on the face, off every line: impassable. */
export const TITAN_ROCKS: readonly { id: string; name: string; polygon: readonly Vec[] }[] = [
  { id: 'titan-horn', name: 'The Horn', polygon: pts([3540, 800], [3610, 770], [3660, 840], [3630, 930], [3560, 920]) },
  { id: 'titan-gendarme', name: 'The Gendarme', polygon: pts([5640, 1860], [5700, 1840], [5730, 1930], [5680, 1990], [5620, 1950]) },
  { id: 'shelf-buttress', name: 'Shelf Buttress', polygon: pts([2360, 3100], [2450, 3080], [2480, 3200], [2420, 3260], [2350, 3210]) },
  { id: 'flute-tower', name: 'Flute Tower', polygon: pts([920, 1860], [990, 1840], [1010, 1940], [960, 1990], [905, 1940]) },
];

const ROCK_BOX = TITAN_ROCKS.map((r) => {
  const xs = r.polygon.map((p) => p.x);
  const ys = r.polygon.map((p) => p.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
});

function insideRock(p: Vec, margin: number): boolean {
  return TITAN_ROCKS.some((r, i) => {
    const b = ROCK_BOX[i];
    if (p.x < b.minX - margin || p.x > b.maxX + margin || p.y < b.minY - margin || p.y > b.maxY + margin) return false;
    return pointInPolygon(p, r.polygon) || distanceToPolygonEdge(p, r.polygon) < margin;
  });
}

function inTitanRock(p: Vec): boolean {
  return TITAN_ROCKS.some((r, i) => {
    const b = ROCK_BOX[i];
    return p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY && pointInPolygon(p, r.polygon);
  });
}

/** The mountain's own bare rock: the towers, the summit block, and the crests of the highest spines. */
function mountainRock(x: number, y: number): number {
  const p = { x, y };
  let rock = 0;
  for (const [i, r] of TITAN_ROCKS.entries()) {
    const b = ROCK_BOX[i];
    if (x < b.minX - 60 || x > b.maxX + 60 || y < b.minY - 60 || y > b.maxY + 60) continue;
    if (pointInPolygon(p, r.polygon)) rock = 1;
    else rock = Math.max(rock, 1 - smoothstep(0, 50, distanceToPolygonEdge(p, r.polygon)));
  }
  const sky = crestY(x);
  if (y < sky + 160) rock = Math.max(rock, 0.6 * (1 - smoothstep(sky - 20, sky + 160, y)) * (0.7 + 0.5 * fbm(x / 90, y / 90)));
  // High on the face the spines' crests are blown to rock in places.
  if (y > 900 && y < 2800) {
    const s = spines(x, y);
    if (s > 26) rock = Math.max(rock, smoothstep(26, 40, s) * smoothstep(-0.1, 0.35, fbm(x / 120 + 5, y / 160 + 2)) * 0.7);
  }
  return Math.min(1, rock);
}

function titanRock(x: number, y: number): number {
  return Math.max(mountainRock(x, y), cliffRock(x, y, TITAN_CLIFFS), dropRock(x, y, TITAN_DROPS), huckRock(x, y, TITAN_BANDS));
}

// --- features ----------------------------------------------------------------------

const ROLL = (id: string, name: string, x: number, y: number, heading: number, width: number, rise: number, minSpeed: number): NaturalFeature => ({
  id, name, lip: { x, y }, forward: { x: Math.sin(heading), y: Math.cos(heading) }, width, runup: 26, tail: 34, rise, minSpeed, dog: true, rock: false,
});

/** A few natural rolls on the lines, in the timber and on the run-out. */
export const TITAN_ROLLS: readonly NaturalFeature[] = [
  ROLL('titan-cathedral-roll', 'Cathedral roll', 4390, 7950, 0.1, 22, 3.6, 32),
  ROLL('titan-ghost-roll', 'Ghost Pine roll', 2290, 9000, 0.1, 20, 3.4, 30),
  ROLL('titan-creek-roll', 'Creek roll', 3420, 6050, 0.15, 22, 3.2, 30),
  ROLL('titan-lower-roll', 'Lower forest roll', 4120, 11900, 0.05, 22, 3.8, 32),
  ROLL('titan-flats-roll', 'Run-out roll', 4560, 13870, 0.4, 24, 3.4, 30),
  ROLL('titan-far-west-roll', 'Far West roll', 1105, 11275, 0.42, 22, 3.4, 30),
  ROLL('titan-cloister-roll', 'Cloister roll', 4845, 12900, 0.04, 22, 3.6, 32),
];

/** The bands' lips, side by side along each one: airing a band is going off one of these. */
export const TITAN_BAND_LIPS = huckLips(TITAN_BANDS);

// --- forest ------------------------------------------------------------------------

/** The old-growth glades: room to ski between the trunks, and tall canopy over them. */
export const TITAN_GLADES: readonly { id: string; name: string; polygon: readonly Vec[]; old: number }[] = [
  { id: 'cathedral', name: 'Cathedral Glades', polygon: pts([3880, 5950], [4900, 5900], [5000, 9050], [4000, 9200]), old: 0.6 },
  { id: 'ghost-pines', name: 'Ghost Pine Glades', polygon: pts([1000, 7600], [2380, 7400], [2420, 10400], [1100, 10600]), old: 0.4 },
  { id: 'lodge-parkland', name: 'Lodge Parkland', polygon: pts([3250, 5500], [3820, 5440], [3860, 6450], [3260, 6520]), old: 0.55 },
  { id: 'lower-parkland', name: 'Lower Parklands', polygon: pts([3700, 10800], [4800, 10700], [4900, 13000], [3800, 13200]), old: 0.35 },
];

export function gladeAt(p: Vec): (typeof TITAN_GLADES)[number] | null {
  for (const g of TITAN_GLADES) if (pointInPolygon(p, g.polygon)) return g;
  return null;
}

/** Trees grow below this: about a third of the way down, a little higher where the lodge sits. */
export function titanTreeline(x: number): number {
  return 5000 + 170 * Math.sin(x / 820 + 0.4) + 70 * fbm(x / 300, 4.4) + 140 * Math.exp(-(((x - 3700) / 520) ** 2));
}

/** Cleared ground: the pads' rotor circles, the lodge, the road's cut and the yard. Positive inside, by how much. */
function clearance(p: Vec): number {
  let best = -Infinity;
  for (const id of TITAN_PAD_IDS) {
    const lz = TITAN_PADS[id];
    best = Math.max(best, lz.clear - dist(p, lz.pos));
  }
  const e = Math.hypot((p.x - LODGE.pos.x) / LODGE.level.x, (p.y - LODGE.pos.y) / LODGE.level.y);
  best = Math.max(best, (1 - e) * Math.min(LODGE.level.x, LODGE.level.y) + 40);
  best = Math.max(best, TITAN_CAT.yard.r - dist(p, TITAN_CAT.yard));
  if (p.y > 5000) best = Math.max(best, TITAN_ROAD.clear - titanRoadGap(p));
  return best;
}

export function titanForest(x: number, y: number): number {
  const below = y - titanTreeline(x);
  if (below < 40) return 0;
  const p = { x, y };
  const broad = fbm(x / 460 + 31, y / 460 + 17);
  const fine = fbm(x / 150 + 5, y / 150 + 23);
  const glade = gladeAt(p);
  let d: number;
  if (glade) d = 0.22 + 0.14 * smoothstep(-0.2, 0.3, fine);
  else d = (0.52 + 0.28 * smoothstep(-0.3, 0.35, broad)) * smoothstep(-0.48, -0.3, broad * 0.9 + fine * 0.4);
  d *= smoothstep(40, 260, below);
  // The valley floor is meadow.
  if (y > FLOOR.from + 60) d *= 0.12;
  // The creek's own banks are open; its brush is planted on its own (see titanScenery).
  const c = creekAt(p, TITAN_CREEK.brush + 30);
  if (c && c.distance < c.half + TITAN_CREEK.bank) return 0;
  // Each line is a lane through the trees, lighter either side of it.
  const lane = LINE_INDEX.nearest(p, 110).distance;
  if (lane < 34) return 0;
  if (lane < 110) d *= 0.45 + 0.55 * smoothstep(34, 110, lane);
  if (d > 0) d *= smoothstep(0, 50, -clearance(p));
  return d;
}

/** Open snow with nothing planted within `margin`: above the trees, or in a clearing. */
function titanOpenSnow(p: Vec, margin: number): boolean {
  if (clearance(p) >= margin) return true;
  if (gladeAt(p)) return false;
  return p.y < titanTreeline(p.x) - margin;
}

function nearDrop(p: Vec, margin: number): boolean {
  return TITAN_DROPS.some((d) => dist(p, d.lip) < d.width + d.runup + margin) || [...TITAN_ROLLS, ...TITAN_CREEK_LIPS, ...TITAN_KICKERS].some((d) => dist(p, d.lip) < d.width + d.runup + margin);
}

function onBand(p: Vec, margin: number): boolean {
  return TITAN_BANDS.some((b) => closestPointOnPolyline(p, b.edge).distance < b.face + b.landing + margin);
}

/**
 * The backcountry off Tomas's lines: no well within `wellsFrom` of one, so whoever keeps to his track through the
 * timber is never in one; and beyond `from` the downfall lies thicker, up to `downfall` times as thick by `to`. Making
 * your own line is where the wells and the downed timber are.
 */
export const OFF_LINE = { wellsFrom: 46, from: 120, to: 300, downfall: 1.8 } as const;

/**
 * Small and medium trees, in snow deep enough round them to hold a well: the ones a rider is not to brush past. Not
 * those along the lanes of Tomas's lines (OFF_LINE).
 */
export function hasWell(q: RegionProp): boolean {
  return q.kind === 'spruce' && q.scale < 1.12 && q.pos.y - titanTreeline(q.pos.x) > 140 && titanLineGap(q.pos, OFF_LINE.wellsFrom + 10) > OFF_LINE.wellsFrom;
}

let planted: RegionProp[] | null = null;

/** Trees, brush and boulders, planted once from a fixed stream: the same mountain every visit. */
export function titanScenery(): readonly RegionProp[] {
  if (planted) return planted;
  const rng = stream('titan-mountain', 'scenery');
  const out: RegionProp[] = [];
  const stepX = 90;
  const stepY = 70;
  for (let y = TITAN_PLAY.minY + 20; y < TITAN.height - 60; y += stepY) {
    for (let x = 50; x < TITAN.width - 50; x += stepX) {
      const p = { x: x + rng.range(-30, 30), y: y + rng.range(-24, 24) };
      const density = titanForest(p.x, p.y);
      const roll = rng.next();
      const kindRoll = rng.next();
      const scaleRoll = rng.next();
      const variant = rng.int(0, 3);
      if (density > 0 && roll < density) {
        if (titanOpenSnow(p, 18) || titanRock(p.x, p.y) > 0.2 || insideRock(p, 24) || nearDrop(p, 20) || titanRoadGap(p) < TITAN_ROAD.clear) continue;
        const near = p.y - titanTreeline(p.x);
        const glade = gladeAt(p);
        const old = glade ? glade.old : 0.16;
        const kind: RegionProp['kind'] = near < 160 ? (kindRoll < 0.5 ? 'krummholz' : 'spruce') : kindRoll < old ? 'old-spruce' : 'spruce';
        const scale = kind === 'old-spruce' ? 1.15 + 0.3 * scaleRoll : 0.8 + 0.35 * scaleRoll;
        out.push({ kind, variant, pos: p, scale });
        continue;
      }
      // Boulders on the open faces, off every line and pad.
      if (density === 0 && roll > 0.988 && p.y > crestY(p.x) + 200 && p.y < 4800 && !insideRock(p, 30) && !nearDrop(p, 40) && !onBand(p, 30)
        && titanLineGap(p) > 120 && clearance(p) < -40 && !lethalNear(p)) {
        out.push({ kind: 'rock', variant: variant % 2, pos: p, scale: 0.7 + 0.5 * scaleRoll });
      }
    }
  }
  // The creek's brush: willow and alder along both banks, thick, open only at the snow bridges.
  const brush = stream('titan-mountain', 'brush');
  for (let s = 120; s < TITAN_CREEK.length - 200; s += 24) {
    const at = pointAlong(TITAN_CREEK.line, s);
    if (at.y > FLOOR.from) break;
    const b = pointAlong(TITAN_CREEK.line, s + 2);
    const len = Math.hypot(b.x - at.x, b.y - at.y) || 1;
    const nx = -(b.y - at.y) / len;
    const ny = (b.x - at.x) / len;
    const half = creekHalf(s);
    for (const side of [-1, 1]) {
      const off = half + TITAN_CREEK.bank + brush.range(4, TITAN_CREEK.brush - TITAN_CREEK.bank);
      const p = { x: at.x + nx * side * off + brush.range(-6, 6), y: at.y + ny * side * off + brush.range(-6, 6) };
      const keep = brush.next();
      if (onSnowBridge(s) || keep < 0.22) continue;
      if (LINE_INDEX.nearest(p, 40).distance < 34 || titanRoadGap(p) < TITAN_ROAD.clear || clearance(p) > -20) continue;
      out.push({ kind: 'krummholz', variant: brush.int(0, 3), pos: p, scale: 0.6 + 0.3 * brush.next() });
    }
  }
  planted = out;
  return planted;
}

function lethalNear(p: Vec): boolean {
  return TITAN_CLIFFS.some((c) => closestPointOnPolyline(p, c.edge).distance < c.depth + 140);
}

/** The trees with wells, bucketed for a quick look round a rider. */
const WELL_CELL = 120;
let wells: Map<number, RegionProp[]> | null = null;

function wellGrid(): Map<number, RegionProp[]> {
  if (wells) return wells;
  wells = new Map();
  for (const q of titanScenery()) {
    if (!hasWell(q)) continue;
    const k = Math.floor(q.pos.y / WELL_CELL) * 4096 + Math.floor(q.pos.x / WELL_CELL);
    const list = wells.get(k);
    if (list) list.push(q);
    else wells.set(k, [q]);
  }
  return wells;
}

/** How far out from the trunk a tree's well runs, by the size of the tree. */
export function wellRadius(q: RegionProp): number {
  return 9 + 5 * q.scale;
}

/** The nearest tree whose well reaches within `extra` of a point, and how far into it the point is (negative: not in). */
export function titanWellAt(p: Vec, extra = 0): { tree: RegionProp; into: number } | null {
  const grid = wellGrid();
  const cx = Math.floor(p.x / WELL_CELL);
  const cy = Math.floor(p.y / WELL_CELL);
  let best: { tree: RegionProp; into: number } | null = null;
  for (let gx = cx - 1; gx <= cx + 1; gx++) {
    for (let gy = cy - 1; gy <= cy + 1; gy++) {
      for (const q of grid.get(gy * 4096 + gx) ?? []) {
        const into = wellRadius(q) + extra - Math.hypot(p.x - q.pos.x, p.y - q.pos.y);
        if (into >= 0 && (!best || into > best.into)) best = { tree: q, into };
      }
    }
  }
  return best;
}

/** The trees with a well within `reach` of a point, and how far out each well runs: what a pair of goggles picks out. */
export function titanWellsNear(p: Vec, reach: number): { pos: Vec; r: number }[] {
  const grid = wellGrid();
  const span = Math.ceil(reach / WELL_CELL);
  const cx = Math.floor(p.x / WELL_CELL);
  const cy = Math.floor(p.y / WELL_CELL);
  const out: { pos: Vec; r: number }[] = [];
  for (let gx = cx - span; gx <= cx + span; gx++) {
    for (let gy = cy - span; gy <= cy + span; gy++) {
      for (const q of grid.get(gy * 4096 + gx) ?? []) {
        if (Math.hypot(p.x - q.pos.x, p.y - q.pos.y) <= reach) out.push({ pos: q.pos, r: wellRadius(q) });
      }
    }
  }
  return out;
}

// --- downed timber ---------------------------------------------------------------------

let debris: RegionDebris[] | null = null;

/**
 * What the forest has dropped, and the creek most of all: fallen trunks, buried logs, leaners, branches, rocks and
 * stumps between the trees, and downfall thick along both banks of the creek. Never across a line's lane, the road
 * or a clearing.
 */
export function titanDebris(): readonly RegionDebris[] {
  if (debris) return debris;
  const rng = stream('titan-mountain', 'debris');
  const trees = titanScenery().filter((p) => p.kind !== 'rock');
  const cell = 80;
  const grid = new Map<number, Vec[]>();
  const key = (x: number, y: number): number => Math.floor(y / cell) * 4096 + Math.floor(x / cell);
  for (const t of trees) {
    const k = key(t.pos.x, t.pos.y);
    const list = grid.get(k);
    if (list) list.push(t.pos);
    else grid.set(k, [t.pos]);
  }
  const trunkGap = (a: Vec, b: Vec): number => {
    let best = Infinity;
    for (let gy = Math.floor((Math.min(a.y, b.y) - cell) / cell); gy <= Math.floor((Math.max(a.y, b.y) + cell) / cell); gy++) {
      for (let gx = Math.floor((Math.min(a.x, b.x) - cell) / cell); gx <= Math.floor((Math.max(a.x, b.x) + cell) / cell); gx++) {
        for (const t of grid.get(gy * 4096 + gx) ?? []) best = Math.min(best, closestPointOnPolyline(t, [a, b]).distance);
      }
    }
    return best;
  };
  const out: RegionDebris[] = [];
  const placed: Vec[] = [];
  const LANE = 34;
  const add = (p: Vec, kindRoll: number, angle: number, size: number, creek: boolean): void => {
    if (placed.some((q) => dist(p, q) < (creek ? 30 : 46))) return;
    const kind: RegionDebris['kind'] = creek
      ? (kindRoll < 0.6 ? 'log' : kindRoll < 0.78 ? 'leaning' : kindRoll < 0.92 ? 'branches' : 'stump')
      : kindRoll < 0.42 ? 'log' : kindRoll < 0.58 ? 'buried-log' : kindRoll < 0.68 ? 'leaning' : kindRoll < 0.8 ? 'branches' : kindRoll < 0.92 ? 'rock' : 'stump';
    const round = kind === 'rock' || kind === 'stump' || kind === 'branches';
    const half = round ? 0 : kind === 'leaning' ? 24 + size * 12 : 20 + size * 22;
    const a = { x: p.x - Math.cos(angle) * half, y: p.y - Math.sin(angle) * half };
    const b = { x: p.x + Math.cos(angle) * half, y: p.y + Math.sin(angle) * half };
    const r = kind === 'rock' ? 5 + size * 4 : kind === 'stump' ? 3.2 : kind === 'branches' ? 6 + size * 3 : kind === 'buried-log' ? 2.4 : 2.8 + size * 1.2;
    if (trunkGap(a, b) < r + 7) return;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (Math.min(LINE_INDEX.nearest(a, 80).distance, LINE_INDEX.nearest(b, 80).distance, LINE_INDEX.nearest(mid, 80).distance) < LANE + r) return;
    if (Math.min(titanRoadGap(a), titanRoadGap(b), titanRoadGap(mid)) < TITAN_ROAD.clear + 20) return;
    if (Math.max(clearance(a), clearance(b)) > -30) return;
    // Nothing lies across the water itself.
    if ([a, b, mid].some((q) => inCreekWater(q))) return;
    const height = kind === 'log' ? 2.2 + size * 1.6 : kind === 'buried-log' ? 1.1 : kind === 'leaning' ? 14 : kind === 'branches' ? 2.2 : kind === 'rock' ? 4 + size * 4 : 2.4;
    placed.push(p);
    out.push({ id: out.length, kind, a, b, r, height });
  };
  for (let y = 5300; y < FLOOR.from - 40; y += 70) {
    for (let x = 140; x < TITAN.width - 140; x += 70) {
      const p = { x: x + rng.range(-28, 28), y: y + rng.range(-28, 28) };
      const forest = titanForest(p.x, p.y);
      const roll = rng.next();
      const kindRoll = rng.next();
      const angle = rng.range(0, Math.PI);
      const size = rng.next();
      if (forest < 0.3) continue;
      // Thicker the further off any line of Tomas's (OFF_LINE), and never in a line's lane.
      const off = LINE_INDEX.nearest(p, OFF_LINE.to + 10).distance;
      if (roll > (gladeAt(p) ? 0.18 : 0.1) * forest * (1 + (OFF_LINE.downfall - 1) * smoothstep(OFF_LINE.from, OFF_LINE.to, off))) continue;
      if (off < LANE + 30 || insideRock(p, 30) || nearDrop(p, 40)) continue;
      add(p, kindRoll, angle, size, false);
    }
  }
  // Downfall along the creek: trunks that came down toward the water, lying along or slanting down the banks.
  const fall = stream('titan-mountain', 'creek-downfall');
  for (let s = 200; s < TITAN_CREEK.length - 300; s += 46) {
    const at = pointAlong(TITAN_CREEK.line, s);
    if (at.y > FLOOR.from - 60) break;
    const b = pointAlong(TITAN_CREEK.line, s + 2);
    const len = Math.hypot(b.x - at.x, b.y - at.y) || 1;
    const tx = (b.x - at.x) / len;
    const ty = (b.y - at.y) / len;
    const side = fall.chance(0.5) ? 1 : -1;
    const off = creekHalf(s) + TITAN_CREEK.bank + fall.range(14, 110);
    const p = { x: at.x - ty * side * off, y: at.y + tx * side * off };
    const along = Math.atan2(ty, tx) + fall.range(-0.6, 0.6);
    const kindRoll = fall.next();
    const size = fall.next();
    if (onSnowBridge(s) || fall.next() < 0.15) continue;
    add(p, kindRoll, along, size, true);
  }
  debris = out;
  return debris;
}

// --- kickers ----------------------------------------------------------------------------------

/**
 * Kickers in the timber: wherever one of Tomas's lines runs a long way through the trees with nothing on it to send,
 * a roll of snow across it, square to the line, so his way down goes jump to jump. One every `spacing` or so down a
 * line below the trees where nothing else to jump is within `apart`, the line runs straight (its heading turns no
 * more than `straight` either side), near enough the fall line (`fall` of the way straight down it), and the snow
 * below the lip, all the way down the landing, falls away at least as steep as it comes in above it. Never by the road, the creek, a pad, the lodge,
 * a cliff or a band, never across another line at an angle, and only where a flight off it at any speed anyone
 * rides comes down soft enough. A line's kickers are all one jump of his, as the spines' toes are.
 */
export const KICKER = {
  spacing: 650, apart: 250, width: 20, runup: 26, tail: 30, rise: 3.4, minSpeed: 30, straight: 0.3, fall: 0.75, below: 260,
  /** Flown straight off it at any of `speeds`, it comes down no harder than this (a Titan landing takes 72: TITAN_DAY). */
  impact: 62, speeds: [60, 90, 120, 150, 180, 210],
} as const;

/**
 * How hard a flight off a kicker at a speed comes down, the way forecastFlight works it out, on the bare slope with
 * only the kicker's own hump in it: everything else to jump is well clear of it.
 */
function kickerImpact(k: NaturalFeature, speed: number): number {
  const f = k.forward;
  const ground = (p: Vec): number => titanElevation(p.x, p.y) + featureHump(k, p.x, p.y);
  const grade = (p: Vec, back: number, ahead: number): number =>
    (ground({ x: p.x + f.x * ahead, y: p.y + f.y * ahead }) - ground({ x: p.x - f.x * back, y: p.y - f.y * back })) / (back + ahead);
  let pos = { x: k.lip.x - f.x * 1.5, y: k.lip.y - f.y * 1.5 };
  let z = ground(pos) + 0.025;
  let vertical = speed * grade(pos, 5, 0.5) + launchKick(speed, k);
  const dt = 1 / 60;
  for (let i = 0; i < 400; i++) {
    pos = { x: pos.x + f.x * speed * dt, y: pos.y + f.y * speed * dt };
    z += (vertical - (AIR_GRAVITY * dt) / 2) * dt;
    vertical -= AIR_GRAVITY * dt;
    if (z <= ground(pos)) break;
  }
  const land = grade(pos, 2, 2);
  return Math.max(0, land * speed - vertical) / Math.hypot(1, land);
}

function placeKickers(): NaturalFeature[] {
  const out: NaturalFeature[] = [];
  const fixed = [...TITAN_ROLLS, ...TITAN_DROPS, ...TITAN_CREEK_LIPS, ...TITAN_BAND_LIPS];
  const heading = (line: readonly Vec[], s: number): Vec => {
    const a = pointAlong(line, s - 25);
    const b = pointAlong(line, s + 25);
    const n = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / n, y: (b.y - a.y) / n };
  };
  // How far the snow drops along a stretch of the line, for each unit of it.
  const pitch = (line: readonly Vec[], from: number, to: number): number => {
    const a = pointAlong(line, from);
    const b = pointAlong(line, to);
    return (titanElevation(a.x, a.y) - titanElevation(b.x, b.y)) / Math.max(1, to - from);
  };
  const fits = (l: TitanLine, s: number, p: Vec, t: Vec): boolean => {
    if (p.y < titanTreeline(p.x) + KICKER.below || p.y > FLOOR.from - 250) return false;
    for (const d of [-70, -35, 35, 70]) {
      const u = heading(l.line, s + d);
      if (t.x * u.x + t.y * u.y < Math.cos(KICKER.straight)) return false;
    }
    const gx = (titanElevation(p.x + 8, p.y) - titanElevation(p.x - 8, p.y)) / 16;
    const gy = (titanElevation(p.x, p.y + 8) - titanElevation(p.x, p.y - 8)) / 16;
    const g = Math.hypot(gx, gy) || 1;
    if ((-gx * t.x - gy * t.y) / g < KICKER.fall) return false;
    const above = pitch(l.line, s - 90, s - 10);
    if (pitch(l.line, s + 20, s + 110) < 0.95 * above || pitch(l.line, s + 110, s + 240) < 0.95 * above || pitch(l.line, s + 240, s + 380) < 0.9 * above) return false;
    if ([...fixed, ...out].some((f) => dist(f.lip, p) < KICKER.apart)) return false;
    if (titanRoadGap(p) < TITAN_ROAD.clear + 120 || (creekAt(p, 400)?.distance ?? Infinity) < TITAN_CREEK.brush + 60) return false;
    if (clearance(p) > -60 || dist(p, LODGE.pos) < 600 || lethalNear(p) || onBand(p, 60)) return false;
    // Another line close by runs the same way through it, or keeps well off it.
    return TITAN_LINES.every((o) => {
      if (o === l) return true;
      const c = closestPointOnPolyline(p, o.line);
      if (c.distance > 70) return true;
      const u = heading(o.line, c.along);
      return t.x * u.x + t.y * u.y > 0.9;
    });
  };
  for (const l of TITAN_LINES) {
    const length = polylineLength(l.line);
    // Along its own stretch: down a track it shares, the first line's kickers are its.
    for (let s = Math.max(KICKER.spacing, l.shares); s < length - 300; s += 40) {
      const p = pointAlong(l.line, s);
      const t = heading(l.line, s);
      if (!fits(l, s, p, t)) continue;
      const probe = { lip: p, forward: t, width: KICKER.width, runup: KICKER.runup, tail: KICKER.tail, rise: KICKER.rise };
      if (KICKER.speeds.some((v) => kickerImpact(probe as NaturalFeature, v) > KICKER.impact)) continue;
      const glade = gladeAt(p);
      const name = glade ? `${glade.name.replace(/ Glades$/, '')} kicker` : p.x > 4800 ? 'East Timber kicker' : p.x < 2300 ? 'West Timber kicker' : 'Timber kicker';
      out.push({
        id: `titan-kicker-${out.length}`, name, lip: p, forward: t, width: KICKER.width, runup: KICKER.runup, tail: KICKER.tail, rise: KICKER.rise,
        minSpeed: KICKER.minSpeed, dog: true, rock: false, group: `titan-kickers-${l.id}`,
      });
      s += KICKER.spacing - 40;
    }
  }
  return out;
}

export const TITAN_KICKERS: readonly NaturalFeature[] = placeKickers();

// --- powder moguls ------------------------------------------------------------------------

const MOGUL = { spacing: 520, perField: 3, width: 13, runup: 22, tail: 26, rise: 4, minSpeed: 24, apart: 46, fromFeature: 150, fromPad: 130, fromCliff: 240 } as const;

function placeMoguls(): NaturalFeature[] {
  const out: NaturalFeature[] = [];
  const big = [...TITAN_ROLLS, ...TITAN_KICKERS, ...TITAN_DROPS];
  const pads = TITAN_PAD_IDS.map((id) => TITAN_PADS[id].pos);
  const fits = (p: Vec): boolean => titanOpenSnow(p, 36) && !insideRock(p, 40) && !nearDrop(p, 90) && !onBand(p, 90)
    && !lethalNear(p) && big.every((f) => dist(p, f.lip) > MOGUL.fromFeature) && pads.every((s) => dist(p, s) > MOGUL.fromPad)
    && titanRoadGap(p) > TITAN_ROAD.clear + 40 && out.every((m) => dist(p, m.lip) > MOGUL.apart);
  for (const l of TITAN_LINES) {
    const rng = stream('titan-mountain', `moguls-${l.id}`);
    const length = polylineLength(l.line);
    for (let at = 360; at < length - 200; at += MOGUL.spacing) {
      if (at < l.shares) continue;
      for (let k = 0; k < MOGUL.perField; k++) {
        const along = at + k * rng.range(40, 70);
        const side = k === 0 ? rng.range(-10, 10) : (k % 2 ? 1 : -1) * rng.range(36, 64);
        const a = pointAlong(l.line, along - 12);
        const b = pointAlong(l.line, along + 12);
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const t = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
        const mid = pointAlong(l.line, along);
        const p = { x: mid.x - t.y * side, y: mid.y + t.x * side };
        if (!fits(p)) continue;
        out.push({
          id: `titan-mogul-${l.id}-${out.length}`, name: 'Powder mogul', lip: p, forward: t, width: MOGUL.width, runup: MOGUL.runup, tail: MOGUL.tail,
          rise: MOGUL.rise * rng.range(0.85, 1.15), minSpeed: MOGUL.minSpeed, dog: true, rock: false, mogul: true,
        });
      }
    }
  }
  return out;
}

export const TITAN_MOGULS: readonly NaturalFeature[] = placeMoguls();

// --- the spines' toes --------------------------------------------------------------------------

/** How tall the spines stand at a point, before the lines' channels are cut down between them. */
function spineSize(x: number, y: number): number {
  const reach = smoothstep(820, 1250, y) * (1 - smoothstep(4100, 4850, y));
  if (reach <= 0) return 0;
  let a = 64 * reach * (1 - 0.8 * glacier(x, y));
  for (const id of TITAN_TOP_PADS) {
    const lz = TITAN_PADS[id];
    a *= smoothstep(lz.clear, lz.clear + 240, Math.hypot(x - lz.pos.x, y - lz.pos.y));
  }
  return a;
}

/**
 * Carving down a line through the spines, each turn rides up onto the toe of the spine beside the channel and off it
 * again: a small air, left and right in turn. A lip every `step` down the line, `offset` to one side of its middle and
 * turned `turn` off the fall line back across the channel, wherever the spines stand at least `least` tall. Each line's
 * run of them is one jump to anyone riding it (`group`), however many of them they air.
 *
 * A toe goes only where an air off it comes down on snow that takes it: ridden straight down the line from anywhere
 * across the lip (`sides`), at any of `speeds` up to the fastest the Lead or Tomas rides, the landing is forecast no
 * harder than `impact`, well short of the hit that puts the Lead down with no trick to set them up (45 times
 * TITAN_DAY.absorb). Where the snow below one would not, it is looked for `slide` up or down the line instead.
 */
export const SPINE_TOES = {
  step: 190, offset: 8, turn: 0.4, width: 26, runup: 30, tail: 12, rise: 2.8, minSpeed: 30, square: 0.8, least: 28,
  sides: [-12, -8, -4, 0, 4, 8, 12], speeds: [100, 130, 160, 180, 200], impact: 58, slide: [0, 35, -35, 70, -70],
} as const;

/**
 * The face with its rock, drops and bands, the humps `near` and the toe `f` itself: the snow an air off `f` is
 * forecast over, before the road's berm (far below the spines) is on it.
 */
function toeGround(f: NaturalFeature, near: readonly NaturalFeature[], x: number, y: number): number {
  let h = faceAndRock(x, y);
  for (const g of near) h += featureHump(g, x, y);
  return h + featureHump(f, x, y) + dropRelief(x, y, TITAN_DROPS) + huckRelief(x, y, TITAN_BANDS);
}

/** How hard an air off toe `f`, taking off at `from` heading `dir` at `speed`, comes down: forecastFlight's reckoning. */
function toeLanding(f: NaturalFeature, near: readonly NaturalFeature[], from: Vec, dir: Vec, speed: number): number {
  const ground = (p: Vec): number => toeGround(f, near, p.x, p.y);
  const step = (p: Vec, n: number): Vec => ({ x: p.x + dir.x * n, y: p.y + dir.y * n });
  // Negative downhill, as groundGrade reads it.
  const grade = (p: Vec, back: number, ahead: number): number => (ground(step(p, ahead)) - ground(step(p, -back))) / (back + ahead);
  let pos = step(from, -1.5);
  let z = ground(pos) + 0.025;
  let vertical = speed * grade(pos, 5, 0.5) + launchKick(speed, f);
  const dt = 1 / 60;
  for (let i = 0; i < 400; i++) {
    pos = step(pos, speed * dt);
    z += (vertical - (AIR_GRAVITY * dt) / 2) * dt;
    vertical -= AIR_GRAVITY * dt;
    if (z <= ground(pos)) break;
  }
  const land = grade(pos, 2, 2);
  return Math.max(0, land * speed - vertical) / Math.hypot(1, land);
}

/** Whether every air off `toe` down its line `t` lands no harder than SPINE_TOES.impact, over the humps in `humps`. */
function toeLands(toe: NaturalFeature, t: Vec, humps: readonly NaturalFeature[]): boolean {
  const b = SPINE_TOES;
  const near = humps.filter((g) => g !== toe && dist(g.lip, toe.lip) < 420);
  const across = { x: -toe.forward.y, y: toe.forward.x };
  return b.sides.every((o) => b.speeds.every((v) => toeLanding(toe, near, { x: toe.lip.x + across.x * o, y: toe.lip.y + across.y * o }, t, v) <= b.impact));
}

function placeSpineToes(): NaturalFeature[] {
  const out: { toe: NaturalFeature; t: Vec }[] = [];
  const b = SPINE_TOES;
  const others = [...TITAN_ROLLS, ...TITAN_MOGULS];
  for (const l of TITAN_LINES) {
    const length = polylineLength(l.line);
    // The toe at `s` down the line, on `side` of it, if one goes there.
    const toeAt = (s: number, side: number, id: string): { toe: NaturalFeature; t: Vec } | null => {
      const q = pointAlong(l.line, s);
      if (spineSize(q.x, q.y) < b.least) return null;
      const ahead = pointAlong(l.line, s + 30);
      const back = pointAlong(l.line, s - 30);
      const len = dist(ahead, back) || 1;
      const t = { x: (ahead.x - back.x) / len, y: (ahead.y - back.y) / len };
      const nrm = { x: -t.y, y: t.x };
      const lip = { x: q.x + nrm.x * side * b.offset, y: q.y + nrm.y * side * b.offset };
      if (TITAN_PAD_IDS.some((p) => dist(lip, TITAN_PADS[p].pos) < TITAN_PADS[p].clear + 150) || nearDrop(lip, 60) || onBand(lip, 60)
        || lethalNear(lip) || insideRock(lip, 20) || others.some((f) => dist(lip, f.lip) < 60)) return null;
      // Off the toe on this side, back across the channel toward the other.
      const c = Math.cos(b.turn);
      const k = Math.sin(b.turn) * -side;
      const forward = { x: t.x * c + nrm.x * k, y: t.y * c + nrm.y * k };
      const toe: NaturalFeature = {
        id, name: 'the spines', lip, forward, width: b.width, runup: b.runup, tail: b.tail, rise: b.rise, minSpeed: b.minSpeed,
        dog: true, rock: false, square: b.square, group: `titan-spines-${l.id}`,
      };
      return toeLands(toe, t, [...others, ...out.map((o) => o.toe)]) ? { toe, t } : null;
    };
    let side = 1;
    let n = 0;
    for (let s = b.step; s < length - b.step; s += b.step) {
      if (s < l.shares + b.step) continue;
      const id = `titan-spine-${l.id}-${n}`;
      const got = b.slide.map((d) => s + d).filter((at) => at > 60 && at < length - 60)
        .reduce<{ toe: NaturalFeature; t: Vec } | null>((found, at) => found ?? toeAt(at, side, id), null);
      if (!got) continue;
      out.push(got);
      n++;
      side = -side;
    }
  }
  // A toe placed further down can be what an air off one above it comes down on: each is weighed again with all of
  // them on the snow, and any that no longer lands is taken off until the rest all do.
  let kept = out;
  for (let pass = 0; pass < 6; pass++) {
    const humps = [...others, ...kept.map((o) => o.toe)];
    const next = kept.filter((o) => toeLands(o.toe, o.t, humps));
    if (next.length === kept.length) break;
    kept = next;
  }
  // Numbered down each line as they stand.
  const count = new Map<string, number>();
  return kept.map(({ toe }) => {
    const n = count.get(toe.group!) ?? 0;
    count.set(toe.group!, n + 1);
    return { ...toe, id: `${toe.group!.replace('titan-spines-', 'titan-spine-')}-${n}` };
  });
}

export const TITAN_SPINE_TOES: readonly NaturalFeature[] = placeSpineToes();

// --- the road's berm -------------------------------------------------------------------------

/**
 * The snowcat road is cut across the slope, and its plow throws a berm along the low side: anyone riding down across
 * the road goes off it, back into the trees below, where the fill falls away steep enough to land in. A run of lips
 * side by side along the bed's low edge, wherever the road traverses: not on the valley floor, not at the lodge's
 * level ground, and not round the hairpins, where there is no one low side. The road's middle stays flat for the cat.
 */
export const ROAD_BERM = { step: 36, width: 36, runup: 22, tail: 14, rise: 2.6, minSpeed: 26, square: 0.62, edge: TITAN_ROAD.half - 2, probe: 90, fall: 10 } as const;

function placeRoadBerm(): NaturalFeature[] {
  const out: NaturalFeature[] = [];
  const b = ROAD_BERM;
  for (let s = b.step * 4; s < TITAN_ROAD.length - b.step; s += b.step) {
    const q = titanRoadPoint(s);
    if (q.y > FLOOR.from - 100) continue;
    const ahead = titanRoadPoint(s + 40);
    const back = titanRoadPoint(s - 40);
    const len = dist(ahead, back) || 1;
    const t = { x: (ahead.x - back.x) / len, y: (ahead.y - back.y) / len };
    // A hairpin: the road turns back on itself within a few lengths of the cat.
    const before = titanRoadPoint(s - 120);
    const after = titanRoadPoint(s + 120);
    const tb = { x: q.x - before.x, y: q.y - before.y };
    const ta = { x: after.x - q.x, y: after.y - q.y };
    if ((tb.x * ta.x + tb.y * ta.y) / ((Math.hypot(tb.x, tb.y) || 1) * (Math.hypot(ta.x, ta.y) || 1)) < 0.75) continue;
    const n = { x: -t.y, y: t.x };
    const bed = titanElevation(q.x, q.y);
    const plus = titanElevation(q.x + n.x * b.probe, q.y + n.y * b.probe);
    const minus = titanElevation(q.x - n.x * b.probe, q.y - n.y * b.probe);
    const side = plus < minus ? 1 : -1;
    if (bed - Math.min(plus, minus) < b.fall) continue;
    const lip = { x: q.x + n.x * side * b.edge, y: q.y + n.y * side * b.edge };
    // Off the pads, the lodge's level ground and its ramp, and the yard.
    const e = Math.hypot((lip.x - LODGE.pos.x) / LODGE.level.x, (lip.y - LODGE.pos.y) / LODGE.level.y);
    if ((e - 1) * Math.min(LODGE.level.x, LODGE.level.y) < LODGE.ramp + 20 || dist(lip, TITAN_CAT.yard) < TITAN_CAT.yard.r + 100) continue;
    if (TITAN_PAD_IDS.some((id) => dist(lip, TITAN_PADS[id].pos) < TITAN_PADS[id].clear + 80) || nearDrop(lip, 40) || onBand(lip, 40) || lethalNear(lip)) continue;
    out.push({
      id: `titan-road-berm-${out.length}`, name: 'Cat Road Berm', lip, forward: { x: n.x * side, y: n.y * side }, width: b.width, runup: b.runup, tail: b.tail,
      rise: b.rise, minSpeed: b.minSpeed, dog: true, rock: false, square: b.square, group: 'titan-road-berm', lee: true,
    });
  }
  return out;
}

export const TITAN_ROAD_BERM: readonly NaturalFeature[] = placeRoadBerm();

const FEATURE_CELL = 200;
let featureBuckets: Map<number, NaturalFeature[]> | null = null;
const NONE: readonly NaturalFeature[] = [];

function featuresNear(x: number, y: number): readonly NaturalFeature[] {
  if (!featureBuckets) {
    featureBuckets = new Map();
    for (const f of [...TITAN_ROLLS, ...TITAN_KICKERS, ...TITAN_CREEK_LIPS, ...TITAN_MOGULS, ...TITAN_SPINE_TOES, ...TITAN_ROAD_BERM]) {
      const reach = f.width + Math.max(f.runup, f.tail);
      for (let cx = Math.floor((f.lip.x - reach) / FEATURE_CELL); cx <= Math.floor((f.lip.x + reach) / FEATURE_CELL); cx++) {
        for (let cy = Math.floor((f.lip.y - reach) / FEATURE_CELL); cy <= Math.floor((f.lip.y + reach) / FEATURE_CELL); cy++) {
          const k = cy * 4096 + cx;
          const list = featureBuckets.get(k);
          if (list) list.push(f);
          else featureBuckets.set(k, [f]);
        }
      }
    }
  }
  return featureBuckets.get(Math.floor(y / FEATURE_CELL) * 4096 + Math.floor(x / FEATURE_CELL)) ?? NONE;
}

/** Visible height: the relief, rock standing proud, the rolls and moguls, and the drops and bands. */
export function titanTerrainHeight(x: number, y: number): number {
  let h = faceAndRock(x, y);
  for (const f of featuresNear(x, y)) h += featureHump(f, x, y);
  return h + dropRelief(x, y, TITAN_DROPS) + huckRelief(x, y, TITAN_BANDS);
}

/** The face and the rock towers standing out of it. */
function faceAndRock(x: number, y: number): number {
  const h = titanElevation(x, y);
  const rock = mountainRock(x, y);
  return rock > 0 ? h + rock * (14 + 18 * fbm(x / 60 + 3, y / 70 + 1)) : h;
}

/** What a roll, a mogul, a toe or a lip of the berm raises the snow by at a point: a hump at its lip. */
function featureHump(f: NaturalFeature, x: number, y: number): number {
  const reach = f.width + Math.max(f.runup, f.tail);
  if (Math.abs(x - f.lip.x) > reach || Math.abs(y - f.lip.y) > reach) return 0;
  const ax = x - f.lip.x;
  const ay = y - f.lip.y;
  const along = ax * f.forward.x + ay * f.forward.y;
  const side = ax * f.forward.y - ay * f.forward.x;
  const u = Math.abs(along) / (along < 0 ? f.runup : f.tail);
  const v = side / f.width;
  if (u >= 1 || Math.abs(v) >= 1) return 0;
  return f.rise * (0.5 + 0.5 * Math.cos(Math.PI * u)) * (1 - v * v) ** 2;
}

// --- slope -----------------------------------------------------------------------------

const COLS = Math.ceil(TITAN.width / SLOPE.cell) + 1;
const ROWS = Math.ceil(TITAN.height / SLOPE.cell) + 1;
let slopeCache: Float32Array | null = null;

function rawSlope(x: number, y: number): { fx: number; fy: number; pitch: number } {
  const h = SLOPE.stencil;
  const gx = (titanElevation(x + h, y) - titanElevation(x - h, y)) / (2 * h);
  const gy = (titanElevation(x, y + h) - titanElevation(x, y - h)) / (2 * h);
  const down = Math.max(SLOPE.minGradient, -gy);
  const cross = Math.max(-SLOPE.maxCross * down, Math.min(SLOPE.maxCross * down, -gx));
  const mag = Math.hypot(cross, down);
  const flat = 1 - smoothstep(FLOOR.from, FLOOR.to + 60, y);
  return { fx: cross / mag, fy: down / mag, pitch: Math.min(1, mag / SLOPE.fullGradient) * flat };
}

function corner(ix: number, iy: number): number {
  slopeCache ??= new Float32Array(COLS * ROWS * 3).fill(Number.NaN);
  const at = (iy * COLS + ix) * 3;
  if (Number.isNaN(slopeCache[at])) {
    const s = rawSlope(ix * SLOPE.cell, iy * SLOPE.cell);
    slopeCache[at] = s.fx;
    slopeCache[at + 1] = s.fy;
    slopeCache[at + 2] = s.pitch;
  }
  return at;
}

export function titanSlope(p: Vec): { fall: Vec; pitch: number } {
  const u = Math.max(0, Math.min(COLS - 1.001, p.x / SLOPE.cell));
  const v = Math.max(0, Math.min(ROWS - 1.001, p.y / SLOPE.cell));
  const ix = Math.floor(u);
  const iy = Math.floor(v);
  const fx = u - ix;
  const fy = v - iy;
  const a = corner(ix, iy);
  const b = corner(ix + 1, iy);
  const c = corner(ix, iy + 1);
  const d = corner(ix + 1, iy + 1);
  const cache = slopeCache as Float32Array;
  const mix = (k: number): number => (cache[a + k] * (1 - fx) + cache[b + k] * fx) * (1 - fy) + (cache[c + k] * (1 - fx) + cache[d + k] * fx) * fy;
  const x = mix(0);
  const y = mix(1);
  const len = Math.hypot(x, y) || 1;
  return { fall: { x: x / len, y: y / len }, pitch: mix(2) };
}

// --- wind and snow -------------------------------------------------------------------

export function titanWindExposure(p: Vec): number {
  const below = p.y - crestY(p.x);
  if (below < 0) return 1;
  const crest = Math.exp(-(((below - 220) / 300) ** 2));
  const s = p.y < 4600 ? smoothstep(10, 34, spines(p.x, p.y)) * 0.8 : 0;
  const col = 0.75 * Math.exp(-((dist(p, TITAN_PADS['glacier-col-lz'].pos) / 320) ** 2));
  const shoulder = 0.6 * Math.exp(-((dist(p, TITAN_PADS['west-shoulder-lz'].pos) / 300) ** 2));
  const shelter = p.y > titanTreeline(p.x) ? 0.15 : 1;
  return Math.min(1, Math.max(crest, s, col, shoulder) * shelter);
}

function titanSurface(p: Vec, windKmh: number): RegionSurface {
  for (const id of TITAN_PAD_IDS) if (dist(p, TITAN_PADS[id].pos) < TITAN_PADS[id].pad) return 'wind-packed';
  if (inCreekWater(p)) return 'icy';
  if (p.y > FLOOR.from + 80) return 'powder';
  if (p.y > titanTreeline(p.x) || gladeAt(p)) return 'deep';
  if (windKmh >= 30 && titanWindExposure(p) >= 0.55) return 'wind-packed';
  return glacier(p.x, p.y) > 0.3 ? 'deep' : 'powder';
}

// --- walls -----------------------------------------------------------------------------

/** The buildings at the lodge are solid: nobody rides through a wall. */
const WALLS: readonly RegionWall[] = TITAN_BUILDINGS.map((b) => ({
  line: pts([b.pos.x - b.w / 2, b.pos.y - b.d / 2], [b.pos.x + b.w / 2, b.pos.y - b.d / 2], [b.pos.x + b.w / 2, b.pos.y + b.d / 2], [b.pos.x - b.w / 2, b.pos.y + b.d / 2], [b.pos.x - b.w / 2, b.pos.y - b.d / 2]),
  half: () => 4,
}));

/** Inside one of the lodge's buildings. */
export function inTitanBuilding(p: Vec, pad = 0): TitanBuilding | null {
  return TITAN_BUILDINGS.find((b) => Math.abs(p.x - b.pos.x) <= b.w / 2 + pad && Math.abs(p.y - b.pos.y) <= b.d / 2 + pad) ?? null;
}

// --- the region ---------------------------------------------------------------------------

export const TITAN_TERRAIN: RegionTerrain = {
  id: 'titan',
  name: 'Titan Mountain',
  width: TITAN.width,
  height: TITAN.height,
  playBounds: TITAN_PLAY,
  skirt: TITAN_SKIRT,
  elevation: titanElevation,
  terrainHeight: titanTerrainHeight,
  rockAt: titanRock,
  forestDensity: titanForest,
  slopeAt: titanSlope,
  windExposure: titanWindExposure,
  treelineY: titanTreeline,
  inRock: inTitanRock,
  rocks: TITAN_ROCKS,
  walls: () => WALLS,
  scenery: titanScenery,
  openSnow: titanOpenSnow,
  routeClearance: () => -1000,
  baseSurface: titanSurface,
  features: [...TITAN_ROLLS, ...TITAN_KICKERS, ...TITAN_CREEK_LIPS, ...TITAN_DROPS, ...TITAN_BAND_LIPS, ...TITAN_MOGULS, ...TITAN_SPINE_TOES, ...TITAN_ROAD_BERM],
  steepAt: () => false,
  debris: titanDebris,
};

/** Tomas's lines from a pad, his first from it first. */
export function titanLinesFrom(pad: TitanPadId): readonly TitanLine[] {
  return TITAN_LINES.filter((l) => l.from === pad);
}

/**
 * His line from a pad: the one of his from it that is asked for, or else his two from it turn and turn about, run
 * by run.
 */
export function titanLineFrom(pad: TitanPadId, run: number, id?: string | null): TitanLine {
  const from = titanLinesFrom(pad);
  if (!from.length) return TITAN_LINES[0];
  return from.find((l) => l.id === id) ?? from[(Math.max(1, run) - 1) % from.length];
}

/** Where a point on Titan Mountain is, in the guide's words. */
export function titanWhere(p: Vec): string {
  let best: { name: string; d: number } | null = null;
  const consider = (name: string, at: Vec, reach = 320): void => {
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    if (d < reach && (!best || d < best.d)) best = { name, d };
  };
  for (const id of TITAN_PAD_IDS) consider(TITAN_PADS[id].name, TITAN_PADS[id].pos);
  consider('Titan Lodge', LODGE.pos, 420);
  consider('the snowcat yard', TITAN_CAT.yard, 300);
  const found = best as { name: string; d: number } | null;
  if (found) return found.d < 100 ? `At ${found.name}` : `Near ${found.name}`;
  const c = creekAt(p, 160);
  if (c && c.distance < 160) return 'By the creek';
  if (titanRoadGap(p) < TITAN_ROAD.half + 10) return 'On the snowcat road';
  const g = gladeAt(p);
  if (g) return `In the ${g.name}`;
  return p.y > titanTreeline(p.x) ? 'In the Titan timber' : 'On the Titan spines';
}
