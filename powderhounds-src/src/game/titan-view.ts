import type { Vec } from '../sim/geometry';
import { clamp, pointAlong } from '../sim/geometry';
import {
  LODGE,
  SNOW_BRIDGES,
  TITAN,
  TITAN_BUILDINGS,
  TITAN_CAT,
  TITAN_CREEK,
  TITAN_GLADES,
  TITAN_LINES,
  TITAN_PADS,
  TITAN_PAD_IDS,
  TITAN_PLAY,
  TITAN_ROAD,
  TITAN_ROAD_BERM,
  TITAN_SPINE_TOES,
  TITAN_TERRAIN,
  creekAt,
  creekHalf,
  titanDebris,
} from '../sim/titan-mountain';
import { TITAN_BANDS, TITAN_CLIFFS, TITAN_DROPS } from '../sim/titan-hazards';
import type { MountainSpec } from './wild-view';

const mix = (a: readonly number[], b: readonly number[], t: number): number[] => a.map((v, i) => v + (b[i] - v) * t);

/** The willow and alder along the creek, under the snow: a grey-brown cast that tells a rider to keep out of it. */
const BRUSH = [150, 146, 138];

function trace(ctx: CanvasRenderingContext2D, points: readonly Vec[], k: number): void {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x / k, p.y / k) : ctx.lineTo(p.x / k, p.y / k)));
}

/** The creek, a trickle at the top of the forest and a stream at the foot, drawn a stretch at a time as it widens. */
function paintCreek(ctx: CanvasRenderingContext2D, k: number): void {
  const line = TITAN_CREEK.line;
  let along = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    const step = Math.hypot(b.x - a.x, b.y - a.y);
    const half = creekHalf(along + step / 2);
    // The cut banks either side, then the water.
    ctx.strokeStyle = 'rgba(96, 104, 112, 0.55)';
    ctx.lineWidth = Math.max(2, (2 * half + 10) / k);
    trace(ctx, [a, b], k);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(52, 96, 132, 0.92)';
    ctx.lineWidth = Math.max(1, (2 * half) / k);
    trace(ctx, [a, b], k);
    ctx.stroke();
    along += step;
  }
  // The snow bridges the lines cross on: white spans across the water.
  for (const bridge of SNOW_BRIDGES) {
    const c = creekAt(bridge.at, 40);
    const half = (c?.half ?? 10) + 12;
    ctx.fillStyle = 'rgba(244, 248, 253, 0.95)';
    ctx.beginPath();
    ctx.ellipse(bridge.at.x / k, bridge.at.y / k, half / k, (bridge.half * 0.5) / k, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The snowcat road: its graded bed and the cut through the trees, switchbacking up the east side to the barn. */
function paintRoad(ctx: CanvasRenderingContext2D, k: number): void {
  ctx.strokeStyle = 'rgba(214, 222, 232, 0.9)';
  ctx.lineWidth = (2 * TITAN_ROAD.clear) / k;
  trace(ctx, TITAN_ROAD.line, k);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(196, 188, 176, 0.85)';
  ctx.lineWidth = (2 * TITAN_ROAD.half) / k;
  trace(ctx, TITAN_ROAD.line, k);
  ctx.stroke();
  // The cat's tread marks down its middle.
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = 'rgba(150, 140, 128, 0.6)';
  ctx.lineWidth = 1;
  trace(ctx, TITAN_ROAD.line, k);
  ctx.stroke();
  ctx.setLineDash([]);
  // The plow's berm along the low side, the lip anyone riding down across the road goes off: bright snow, and the
  // blue of the steep fill below it.
  for (const f of TITAN_ROAD_BERM) {
    const ax = -f.forward.y * f.width * 0.55;
    const ay = f.forward.x * f.width * 0.55;
    ctx.strokeStyle = 'rgba(120, 146, 184, 0.45)';
    ctx.lineWidth = 3;
    trace(ctx, [{ x: f.lip.x + f.forward.x * 8 - ax, y: f.lip.y + f.forward.y * 8 - ay }, { x: f.lip.x + f.forward.x * 8 + ax, y: f.lip.y + f.forward.y * 8 + ay }], k);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(252, 253, 255, 0.95)';
    ctx.lineWidth = 2;
    trace(ctx, [{ x: f.lip.x - ax, y: f.lip.y - ay }, { x: f.lip.x + ax, y: f.lip.y + ay }], k);
    ctx.stroke();
  }
  // The spines' toes down the lines through them: a white tick across each, its shadow below.
  for (const f of TITAN_SPINE_TOES) {
    const ax = -f.forward.y * f.width * 0.5;
    const ay = f.forward.x * f.width * 0.5;
    ctx.strokeStyle = 'rgba(112, 140, 184, 0.5)';
    ctx.lineWidth = 2;
    trace(ctx, [{ x: f.lip.x + f.forward.x * 6 - ax, y: f.lip.y + f.forward.y * 6 - ay }, { x: f.lip.x + f.forward.x * 6 + ax, y: f.lip.y + f.forward.y * 6 + ay }], k);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(252, 253, 255, 0.9)';
    ctx.lineWidth = 1.5;
    trace(ctx, [{ x: f.lip.x - ax, y: f.lip.y - ay }, { x: f.lip.x + ax, y: f.lip.y + ay }], k);
    ctx.stroke();
  }
}

/** The lodge's level ground, its buildings seen from above, and the snowcat's yard at the foot. */
function paintLodge(ctx: CanvasRenderingContext2D, k: number): void {
  ctx.fillStyle = 'rgba(236, 240, 246, 0.85)';
  ctx.beginPath();
  ctx.ellipse(LODGE.pos.x / k, LODGE.pos.y / k, LODGE.level.x / k, LODGE.level.y / k, 0, 0, Math.PI * 2);
  ctx.fill();
  for (const b of TITAN_BUILDINGS) {
    const x = (b.pos.x - b.w / 2) / k;
    const y = (b.pos.y - b.d / 2) / k;
    // The roof under its snow, a dark ridge line along it, and its shadow to the south-east.
    ctx.fillStyle = 'rgba(70, 78, 96, 0.35)';
    ctx.fillRect(x + 2, y + 3, b.w / k, b.d / k);
    ctx.fillStyle = b.id === 'first-aid' ? '#f3e9e9' : '#eef2f8';
    ctx.fillRect(x, y, b.w / k, b.d / k);
    ctx.strokeStyle = b.id === 'lodge' ? '#6b4a33' : b.id === 'cat-barn' ? '#8a3b2a' : '#b23a3a';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, b.w / k, b.d / k);
    ctx.beginPath();
    ctx.moveTo(x, y + b.d / k / 2);
    ctx.lineTo(x + b.w / k, y + b.d / k / 2);
    ctx.stroke();
    if (b.id === 'first-aid') {
      const cx = b.pos.x / k;
      const cy = b.pos.y / k;
      ctx.fillStyle = '#c62828';
      ctx.fillRect(cx - 4, cy - 1.2, 8, 2.4);
      ctx.fillRect(cx - 1.2, cy - 4, 2.4, 8);
    }
  }
  // The cat's parking place in front of the barn, and its yard at the foot of the road.
  ctx.strokeStyle = 'rgba(200, 120, 30, 0.7)';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.strokeRect((TITAN_CAT.park.x - 34) / k, (TITAN_CAT.park.y - 22) / k, 68 / k, 44 / k);
  ctx.beginPath();
  ctx.arc(TITAN_CAT.yard.x / k, TITAN_CAT.yard.y / k, TITAN_CAT.yard.r / k, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(214, 206, 196, 0.5)';
  ctx.fill();
  ctx.stroke();
  ctx.setLineDash([]);
}

function centroid(poly: readonly Vec[]): Vec {
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p.x;
    y += p.y;
  }
  return { x: x / poly.length, y: y / poly.length };
}

/** Titan Mountain on the Classic map: the creek and its brush, the snowcat road, the lodge, and Tomas's six lines. */
export const TITAN_VIEW: MountainSpec = {
  key: 'titan-ground',
  terrain: TITAN_TERRAIN,
  size: TITAN,
  play: TITAN_PLAY,
  tint: (x, y, c) => {
    const creek = creekAt({ x, y }, TITAN_CREEK.brush + 20);
    if (!creek) return c;
    // The brush thickens toward the water.
    const t = clamp(1 - (creek.distance - creek.half) / TITAN_CREEK.brush, 0, 1);
    return t > 0 ? mix(c, BRUSH, t * 0.5) : c;
  },
  lines: TITAN_LINES.map((l) => ({ line: l.line, red: l.rating === 'extreme' })),
  pads: TITAN_PAD_IDS.map((id) => TITAN_PADS[id]),
  paint: (ctx, k) => {
    paintCreek(ctx, k);
    paintRoad(ctx, k);
    paintLodge(ctx, k);
  },
  debris: titanDebris,
  cliffs: TITAN_CLIFFS,
  bands: TITAN_BANDS,
  bandName: (h) => `${h.name} · cliff band: huck it`,
  drops: TITAN_DROPS,
  names: () => [
    ...TITAN_BUILDINGS.map((b) => ({ text: b.name, at: { x: b.pos.x, y: b.pos.y - b.d / 2 - 24 }, major: b.id === 'lodge' })),
    // A pad's second line is named where it leaves the first one's track, not over the first one's name.
    ...TITAN_LINES.map((l) => ({ text: l.name, at: l.shares ? pointAlong(l.line, l.shares + 400) : l.line[Math.min(3, l.line.length - 1)], major: false })),
    ...TITAN_GLADES.map((g) => ({ text: g.name, at: centroid(g.polygon), major: false })),
    { text: 'Titan Creek', at: TITAN_CREEK.line[Math.floor(TITAN_CREEK.line.length * 0.45)], major: false },
    { text: 'Snowcat Road · berm: jump it', at: TITAN_ROAD.line[Math.floor(TITAN_ROAD.line.length * 0.5)], major: false },
    { text: 'Snowcat Yard', at: { x: TITAN_CAT.yard.x, y: TITAN_CAT.yard.y + TITAN_CAT.yard.r + 30 }, major: true },
  ],
};
