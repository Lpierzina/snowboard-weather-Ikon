// The River Road as the Classic map and the follow camera's painted snow draw it: the river in its gorge, black
// water and white where it breaks; the half-plowed road on its bench; the old trestle's planks and the cut through
// the spur; and at the far end, what the slide left across the road and down the grade.

import type { Vec } from '../sim/geometry';
import { carSite } from '../sim/night-road';
import { RIVER, RIVER_CUTS, RIVER_END, RIVER_LENGTH, RIVER_PLAY, RIVER_ROAD, RIVER_START, riverForest, riverHeight, riverLine, riverPlankGaps, riverRoadLine, riverRoof, riverRoadPoint, riverScenery, riverSpot } from '../sim/river-road';
import type { RoadViewSpec } from './valley-view';

const R = RIVER_ROAD;

function trace(ctx: CanvasRenderingContext2D, points: readonly Vec[]): void {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
}

const frac = (v: number): number => v - Math.floor(v);
const noise = (a: number, b: number): number => frac(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);

/** Where a short cut is roofed by the mountain (the tunnel) or stands over a drop (the trestle): runs of its points. */
export function cutSpans(index: number): { from: number; to: number } {
  const cut = RIVER_CUTS[index];
  const C = R.cuts[index];
  const pts = cut.points;
  let from = -1;
  let to = -1;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const here = riverHeight(p.x, p.y);
    const side = (k: number): number => riverHeight(p.x - p.ty * k * (C.wall + 46), p.y + p.tx * k * (C.wall + 46)) - here;
    const a = side(1);
    const b = side(-1);
    const on = cut.kind === 'tunnel' ? a > 42 && b > 42 : a < -24 || b < -24;
    if (!on) continue;
    if (from < 0) from = i;
    to = i;
  }
  return { from: Math.max(0, from), to: Math.max(0, to) };
}

/** The road, the river and the short cuts, in world units, onto whatever the caller has set up. */
export function paintRiverRoad(ctx: CanvasRenderingContext2D, roofed = false): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // The river: a shadowed cut, ice along both banks, and black water down the middle going white where it breaks.
  const river = riverLine(30);
  trace(ctx, river);
  ctx.strokeStyle = 'rgba(64,86,118,0.55)';
  ctx.lineWidth = R.river.bank * 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(150,196,214,0.96)';
  ctx.lineWidth = R.river.half * 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(12,30,48,0.97)';
  ctx.lineWidth = R.river.half * 1.5;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(28,66,92,0.9)';
  ctx.lineWidth = R.river.half * 0.9;
  ctx.stroke();
  ctx.lineCap = 'butt';
  for (const [off, dash, alpha, wide] of [[-0.42, [26, 44, 12, 70], 0.9, 5], [0.1, [16, 58, 34, 46], 0.8, 6], [0.5, [22, 80, 10, 38], 0.85, 4]] as const) {
    ctx.beginPath();
    for (let i = 0; i < river.length; i++) {
      const a = river[Math.max(0, i - 1)];
      const b = river[Math.min(river.length - 1, i + 1)];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const k = off * R.river.half + 6 * Math.sin(i * 0.9 + off * 7);
      const x = river[i].x - ((b.y - a.y) / l) * k;
      const y = river[i].y + ((b.x - a.x) / l) * k;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(236,246,252,${alpha})`;
    ctx.lineWidth = wide;
    ctx.setLineDash(dash as unknown as number[]);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.lineCap = 'round';

  // What the slide left: its path off the mountain, scoured and grey, and the pile across the road and down the grade.
  const site = carSite();
  trace(ctx, site.outline);
  ctx.closePath();
  ctx.fillStyle = 'rgba(176,188,208,0.8)';
  ctx.fill();
  trace(ctx, site.deposit);
  ctx.closePath();
  ctx.fillStyle = 'rgba(160,173,198,0.95)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(84,100,138,0.9)';
  ctx.lineWidth = 5;
  ctx.stroke();
  const mid = RIVER_LENGTH + R.slide.middle;
  for (let i = 0; i < 260; i++) {
    const across = 70 - noise(i, 3) * (70 + R.river.at - R.river.half - 16);
    const reach = R.slide.half[0] + (R.slide.half[1] - R.slide.half[0]) * Math.min(1, Math.max(0, (R.wall.to - across) / (R.wall.to + R.river.at)));
    const at = riverSpot(mid + (noise(i, 7) * 2 - 1) * reach * 0.9, across);
    const r = 4 + 10 * noise(i, 11) ** 1.6;
    ctx.fillStyle = 'rgba(58,78,124,0.6)';
    ctx.beginPath();
    ctx.arc(at.x + r * 0.45, at.y + r * 0.5, r * 1.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = noise(i, 17) > 0.5 ? 'rgba(212,223,242,0.96)' : 'rgba(246,249,255,0.96)';
    ctx.beginPath();
    ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  trace(ctx, site.crownLine);
  ctx.strokeStyle = 'rgba(47,65,104,0.9)';
  ctx.lineWidth = 9;
  ctx.stroke();

  // The short cuts: packed snow to each, then planks over the drop or bare rock under the mountain.
  RIVER_CUTS.forEach((cut, index) => {
    const C = R.cuts[index];
    const line = cut.points;
    for (const [width, colour] of [[C.soft, 'rgba(214,224,236,0.9)'], [C.packed, 'rgba(196,208,224,1)']] as const) {
      trace(ctx, line);
      ctx.strokeStyle = colour;
      ctx.lineWidth = width * 2;
      ctx.stroke();
    }
    const span = cutSpans(index);
    const run = line.slice(span.from, span.to + 1);
    if (run.length < 2) return;
    ctx.lineCap = 'butt';
    if (cut.kind === 'bridge') {
      trace(ctx, run);
      ctx.strokeStyle = 'rgba(46,32,24,1)';
      ctx.lineWidth = C.soft * 2 + 6;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(134,98,66,1)';
      ctx.lineWidth = C.soft * 2;
      ctx.stroke();
      // Planks, and the gaps where one is gone.
      ctx.strokeStyle = 'rgba(64,44,30,0.85)';
      ctx.lineWidth = C.soft * 2;
      ctx.setLineDash([2.5, R.planks.every / 2 - 2.5]);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(232,238,247,0.75)';
      ctx.lineWidth = C.packed * 1.1;
      ctx.setLineDash([40, 22, 14, 30]);
      ctx.stroke();
      ctx.setLineDash([]);
      // Where the planks are gone: the black of the water under the deck, a splintered edge, and the stringers across it.
      for (const g of riverPlankGaps()) {
        trace(ctx, g.corners);
        ctx.closePath();
        ctx.fillStyle = 'rgba(8,18,30,1)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(232,206,160,0.9)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        const [a, b, c, d] = g.corners;
        // The orange rags on the rail either side of it.
        ctx.fillStyle = 'rgba(244,112,36,1)';
        for (const k of [-1.05, 2.05]) {
          ctx.beginPath();
          ctx.arc(d.x + (c.x - d.x) * k, d.y + (c.y - d.y) * k, 3.4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.strokeStyle = 'rgba(58,40,28,1)';
        ctx.lineWidth = 2.6;
        for (const k of [0.32, 0.8]) {
          ctx.beginPath();
          ctx.moveTo(a.x + (d.x - a.x) * k, a.y + (d.y - a.y) * k);
          ctx.lineTo(b.x + (c.x - b.x) * k, b.y + (c.y - b.y) * k);
          ctx.stroke();
        }
      }
    } else {
      trace(ctx, run);
      ctx.strokeStyle = 'rgba(30,34,44,1)';
      ctx.lineWidth = C.wall * 2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(74,80,94,1)';
      ctx.lineWidth = C.soft * 2;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(110,118,134,1)';
      ctx.lineWidth = C.packed * 1.4;
      ctx.stroke();
      // Under the roof no daylight reaches the floor.
      const roof = riverRoof();
      const under = line.slice(roof.from, roof.to + 1);
      trace(ctx, under);
      ctx.strokeStyle = 'rgba(16,18,26,0.62)';
      ctx.lineWidth = C.wall * 2;
      ctx.stroke();
      if (roofed) {
        // The Classic map looks down on the mountain over it: the roof, seen through, and a dark mouth at each end.
        ctx.strokeStyle = 'rgba(226,232,244,0.6)';
        ctx.lineWidth = C.wall * 2 + 16;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(92,100,120,0.5)';
        ctx.lineWidth = 3;
        ctx.setLineDash([18, 14]);
        for (const side of [-1, 1]) {
          ctx.beginPath();
          under.forEach((p, i) => {
            const x = p.x - p.ty * side * C.soft;
            const y = p.y + p.tx * side * C.soft;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          });
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(20,22,30,0.95)';
        ctx.lineWidth = 9;
        for (const p of [under[0], under[under.length - 1]]) {
          ctx.beginPath();
          ctx.moveTo(p.x - p.ty * (C.wall + 6), p.y + p.tx * (C.wall + 6));
          ctx.lineTo(p.x + p.ty * (C.wall + 6), p.y - p.tx * (C.wall + 6));
          ctx.stroke();
        }
      }
    }
    ctx.lineCap = 'round';
  });

  const road = riverRoadLine();
  trace(ctx, road);
  ctx.strokeStyle = 'rgba(214,224,236,0.9)';
  ctx.lineWidth = R.shoulder * 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(196,208,224,1)';
  ctx.lineWidth = R.packed * 2;
  ctx.stroke();
  ctx.fillStyle = 'rgba(204,215,230,1)';
  const yard = riverRoadPoint(0).pos;
  ctx.beginPath();
  ctx.arc(yard.x, yard.y, R.yard * 0.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(132,150,176,0.6)';
  ctx.lineWidth = 5;
  for (const side of [-13, 13]) {
    ctx.beginPath();
    for (let i = 0; i < road.length; i++) {
      const a = road[Math.max(0, i - 1)];
      const b = road[Math.min(road.length - 1, i + 1)];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const x = road[i].x - ((b.y - a.y) / l) * side;
      const y = road[i].y + ((b.x - a.x) / l) * side;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // Marker posts down the river's side of the road: orange, a sled's length of warning before the edge.
  ctx.fillStyle = 'rgba(240,112,40,0.95)';
  for (let s = 60; s < RIVER_LENGTH - R.slide.from; s += 160) {
    const at = riverSpot(s, -(R.packed + 14));
    ctx.beginPath();
    ctx.arc(at.x, at.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }
  // Where each short cut leaves the road and comes back to it: an orange line across its mouth.
  ctx.strokeStyle = 'rgba(240,112,40,0.95)';
  ctx.lineWidth = 6;
  RIVER_CUTS.forEach((cut, index) => {
    const C = R.cuts[index];
    for (const i of [14, cut.points.length - 15]) {
      const p = cut.points[Math.max(0, Math.min(cut.points.length - 1, i))];
      ctx.beginPath();
      ctx.moveTo(p.x - p.ty * C.soft, p.y + p.tx * C.soft);
      ctx.lineTo(p.x + p.ty * C.soft, p.y - p.tx * C.soft);
      ctx.stroke();
    }
  });
  // The road's snow goes on over what the slide left of it.
  const heap = [riverSpot(RIVER_LENGTH - R.slide.from + 6, -R.shoulder), riverSpot(RIVER_LENGTH - R.slide.from + 6, R.shoulder)];
  ctx.strokeStyle = 'rgba(84,100,138,0.9)';
  ctx.lineWidth = 6;
  trace(ctx, heap);
  ctx.stroke();
  ctx.restore();
}

export const RIVER_VIEW: RoadViewSpec = {
  key: 'river-ground',
  size: RIVER,
  play: RIVER_PLAY,
  height: riverHeight,
  forest: riverForest,
  scenery: riverScenery,
  paint: (ctx) => paintRiverRoad(ctx, true),
  names: () => [
    { text: 'The Resort', at: RIVER_START.pos },
    { text: 'The Slide', at: RIVER_END.pos },
    ...RIVER_CUTS.map((c) => ({ text: c.name, at: { x: c.points[c.points.length >> 1].x, y: c.points[c.points.length >> 1].y } })),
  ],
};
