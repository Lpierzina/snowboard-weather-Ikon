// The Wild Mountain's own minimap: centred on whoever is being played, in the Wild Mountain's own coordinates, with
// the line being ridden, the next regroup, the landings, the lethal cliffs, the Lead, Moxie and the guests. What it
// shows is worked out in `wildMinimapModel`, plain numbers a test can read; `drawWildMinimap` only paints it.
//
// It never shows what the party does not know: a guest buried in a slide is not drawn until the incident is located,
// and an incident's place appears only once someone has found it. On Moxie's day off the same goes for squirrels:
// one up a tree is on the map for good, one on the snow only while Moxie or the Lead has it in sight (and for a few
// seconds after, fading, where it was last seen), and one under the snow not at all. On a rescue the slide is on the
// map only once it has been seen from the air, and each of the four only once Moxie has marked where they lie.

import { onRescueGround } from '../sim/road-course';
import { RIVER } from '../sim/river-road';
import type { Vec } from '../sim/geometry';
import { closestPointOnPolyline, dist, polylineLength } from '../sim/geometry';
import type { HeliDropState } from '../sim/heli-drop';
import { toMetres } from '../sim/units';
import { LETHAL_CLIFFS, WILD_DROPS } from '../sim/wild-hazards';
import { LANDING_ZONES, LANDING_ZONE_IDS, WILD, WILD_ROUTES, WILD_ROUTE_IDS, WILD_TERRAIN, type LandingZoneId, type WildRouteId } from '../sim/wild-mountain';
import { TOMAS_LINES } from '../sim/heli-tomas';
import { TITAN, TITAN_FINISH, TITAN_LINES, TITAN_PAD_IDS, TITAN_PADS, TITAN_TERRAIN } from '../sim/titan-mountain';
import { TITAN_BANDS, TITAN_CLIFFS, TITAN_DROPS } from '../sim/titan-hazards';
import { HUNT, huntClock, known, type SquirrelKind } from '../sim/squirrels';
import { pointClock, pointer, type VictimStatus } from '../sim/point-rescue';

/** How far the minimap reaches either side of its centre at each zoom, in world units. */
export const WILD_MINIMAP_ZOOMS = [700, 1300, 2600] as const;

export interface WildMinimapModel {
  /** The world box shown, in the Wild Mountain's own coordinates. */
  window: { x: number; y: number; w: number; h: number };
  centre: Vec;
  /** The way the one being played faces, radians in map convention (0 east, +pi/2 south). */
  heading: number;
  lead: Vec;
  moxie: Vec | null;
  playing: 'lead' | 'moxie';
  guests: { id: number; pos: Vec; down: boolean }[];
  /** A found incident's place. Never one nobody has found. */
  incident: Vec | null;
  route: { id: WildRouteId; line: readonly Vec[] } | null;
  /** Lines not chosen, and whether each is closed today. */
  others: { id: WildRouteId; line: readonly Vec[]; closed: boolean }[];
  nextStop: { name: string; pos: Vec; distance: number } | null;
  landings: { id: LandingZoneId | string; pos: Vec; closed: boolean; summit: boolean; pickup: boolean }[];
  cliffs: { id: string; edge: readonly Vec[]; toward: Vec }[];
  drops: { id: string; lip: Vec }[];
  /** On the line: the distance and vertical left to the pickup, in world and height units. */
  remaining: { distance: number; vertical: number } | null;
  /** A Tomas day: how far he is from the Lead. His line is his to show, by riding it, so it is not drawn. */
  tomas: { distance: number } | null;
  /** Moxie's day off: the run's clock and counts, the squirrels that are known, the rocks and the flags. */
  hunt: WildMinimapHunt | null;
  /** How wide the country the ground picture covers is: the Wild Mountain, or the River Road's gorge. */
  world: number;
  /** The Night Avalanche: what is under the snow is cars, the sled stands on the road, and nobody is flown anywhere. */
  cars: boolean;
  /** The Snowcat Night: whoever is dug out goes to the machine, which is where the landing site would be. */
  cat?: boolean;
  /** Moxie Takes Point: the clock, the slide once it is found, and each of the four once Moxie has marked them. */
  rescue: WildMinimapRescue | null;
}

export interface WildMinimapRescue {
  clock: string;
  /** All four are aboard, or the search is called off. */
  over: boolean;
  calledOff: boolean;
  /** The slide and the landing site beside it: never before it has been seen from the air. */
  slide: { outline: readonly Vec[]; deposit: readonly Vec[]; lz: Vec } | null;
  /** Those Moxie has marked, where they are now. One nobody has found is not on the map. */
  victims: { id: number; name: string; pos: Vec; status: VictimStatus }[];
  /** In the tree wells: where the ones who are out last saw a friend riding, and where the one pointing is. */
  hints: { from: Vec; area: Vec; radius: number }[];
  found: number;
  saved: number;
  of: number;
  /** The aircraft, while it is over this mountain. */
  copter: { pos: Vec; landed: boolean } | null;
  /** Playing Moxie: which way her nose or her ears point her, and how strongly. */
  scent: { toward: Vec; strength: number; under: boolean } | null;
  /** How far the other one is, and the landing site, from whoever is being played. */
  partner: number;
  site: number | null;
}

export interface WildMinimapHunt {
  clock: string;
  over: boolean;
  /** The bonus round after a rescue: nothing to reach and no rocks, and the copter is the one at the slide. */
  bonus: boolean;
  /** The last minute of the run. */
  frenzy: boolean;
  treed: number;
  goal: number;
  flags: number;
  flagGoal: number;
  /** Moxie's fifteen at the foot of a lap with Tomas: no clock, only the count. */
  untimed: boolean;
  /** `fresh` is 1 for one in sight now, falling to 0 as a sighting ages; a treed one is always 1. */
  squirrels: { id: number; kind: SquirrelKind; pos: Vec; treed: boolean; fresh: number }[];
  /** Every flag; and, on the Lead's own map, the rocks by the line still wanting one. */
  rocks: { id: number; pos: Vec; flagged: boolean }[];
  /** Playing Moxie: which way her nose points her, and how strongly. */
  scent: { toward: Vec; strength: number; under: boolean } | null;
  /** How far the other one is, and the copter, from whoever is being played. */
  partner: number;
  copter: number;
}

/**
 * What the minimap shows this frame. `zoom` picks one of WILD_MINIMAP_ZOOMS; `aspect` is the minimap's height over
 * its width.
 */
export function wildMinimapModel(
  hd: HeliDropState,
  at: { lead: Vec; leadFacing: Vec; moxie: Vec; moxieFacing: Vec; playing: 'lead' | 'moxie' },
  zoom: number,
  aspect: number,
): WildMinimapModel {
  const centre = at.playing === 'moxie' ? at.moxie : at.lead;
  const facing = at.playing === 'moxie' ? at.moxieFacing : at.leadFacing;
  const half = WILD_MINIMAP_ZOOMS[Math.max(0, Math.min(WILD_MINIMAP_ZOOMS.length - 1, zoom))];
  const w = half * 2;
  const h = w * aspect;
  const window = { x: centre.x - w / 2, y: centre.y - h / 2, w, h };

  // The incident still open, if there is one. Its place is shown once it has been found, never before.
  const open = hd.incidents.find((i) => i.outcome === null) ?? null;
  const incident = open && open.located ? open.at : null;
  // Titan Mountain is a map of its own: its pads, its lines, its cliffs and its snowcat at the foot.
  const titan = hd.region === 'titan';
  const here = titan ? 'titan' : 'wild';
  const guests = hd.guests
    .filter((g) => g.region === here && g.mode !== 'seated' && g.mode !== 'evacuated' && g.mode !== 'boarding')
    // A guest under the snow is where nobody can see them until they are found.
    .filter((g) => g.mode !== 'buried' || (open?.guestId === g.id && !!open.located))
    .map((g) => ({ id: g.id, pos: { ...g.pos }, down: g.mode === 'buried' || g.mode === 'patient' }));

  // A Tomas day has no planned line on the map: he picks it, and the Lead follows him down it.
  const routeId = hd.tomasDay ? null : hd.route;
  const route = routeId ? { id: routeId, line: WILD_ROUTES[routeId].line } : null;
  const his = hd.tomasDay && hd.tomas ? (titan ? TITAN_LINES : TOMAS_LINES).find((l) => l.id === hd.tomas?.line)?.line ?? null : null;
  const rider = hd.tomasDay ? hd.guests.find((g) => g.region === here && (g.mode === 'riding' || g.mode === 'held' || g.mode === 'walking')) : undefined;
  const tomas = rider ? { distance: dist(at.lead, rider.pos) } : null;
  const offered = new Map(hd.routes.map((r) => [r.id, r.available]));
  const others = titan ? [] : WILD_ROUTE_IDS.filter((id) => id !== routeId).map((id) => ({ id, line: WILD_ROUTES[id].line, closed: offered.get(id) === false }));
  const stop = routeId ? WILD_ROUTES[routeId].stops[hd.stopIndex] ?? null : null;
  const nextStop = stop ? { name: stop.name, pos: stop.pos, distance: dist(at.lead, stop.pos) } : null;
  let remaining: WildMinimapModel['remaining'] = null;
  const way = route?.line ?? his;
  if (way) {
    const along = closestPointOnPolyline(at.lead, way);
    const end = way[way.length - 1];
    remaining = {
      distance: Math.max(0, polylineLength(way) - along.along),
      vertical: Math.max(0, (titan ? TITAN_TERRAIN : WILD_TERRAIN).elevation(at.lead.x, at.lead.y) - (titan ? TITAN_TERRAIN : WILD_TERRAIN).elevation(end.x, end.y)),
    };
  }
  const river = hd.region === 'river';
  const landings = river ? [] : titan
    ? TITAN_PAD_IDS.map((id) => ({ id, pos: TITAN_PADS[id].pos, closed: !!hd.titan?.pads[id], summit: id === 'titan-summit-lz', pickup: id === 'titan-base-lz' }))
    : LANDING_ZONE_IDS.map((id) => ({ id, pos: LANDING_ZONES[id].pos, closed: hd.lzs[id] !== null, summit: id === 'summit-lz', pickup: id === 'valley-lz' }));
  const run = hd.hunt;
  // In the tree wells the squirrels are not what she is after, and nothing of them is on her map until the four are out.
  const hunt: WildMinimapHunt | null = run && onRescueGround(hd) && !((hd.point?.wells || hd.cat) && hd.point?.phase === 'rescue') ? {
    // At the foot of a lap with Tomas there is no clock: the time she has taken, and no rocks to flag.
    // On the way down with Tomas, before she is told the job, there is no clock yet.
    clock: run.gate ? (run.briefAt === null || run.briefAt === undefined ? 'On the way' : huntClock(run.seconds)) : huntClock(run.left),
    over: run.over,
    bonus: run.bonus,
    frenzy: run.frenzy,
    treed: run.treed,
    goal: run.goal ?? HUNT.goal,
    flags: run.flags,
    flagGoal: titan || run.gate ? 0 : HUNT.flags,
    untimed: !!run.gate,
    squirrels: run.squirrels.filter((q) => known(q)).map((q) => ({
      id: q.id, kind: q.kind, pos: { ...(q.mode === 'treed' ? q.tree?.pos ?? q.pos : q.lastSeen ?? q.pos) }, treed: q.mode === 'treed',
      fresh: q.mode === 'treed' ? 1 : Math.max(0, 1 - Math.min(q.seenByMoxie, q.seenByLead) / HUNT.remember),
    })),
    rocks: run.rocks.filter((r) => r.flagged || at.playing === 'lead').map((r) => ({ id: r.id, pos: { ...r.pos }, flagged: r.flagged })),
    scent: at.playing === 'moxie' && !run.over && run.scent.strength > 0 && run.scent.toward ? { toward: { ...run.scent.toward }, strength: run.scent.strength, under: run.scent.under } : null,
    partner: dist(at.lead, at.moxie),
    copter: dist(centre, titan ? TITAN_FINISH.pos : run.bonus && hd.point ? hd.point.site.lz : LANDING_ZONES['valley-lz'].pos),
  } : null;
  const pt = hd.point && onRescueGround(hd) ? hd.point : null;
  const lead = pt ? pointer(pt.sense) : null;
  const rescue: WildMinimapRescue | null = pt ? {
    clock: pointClock(pt.left),
    over: pt.phase === 'bonus' || pt.phase === 'wrap-up' || pt.phase === 'over',
    calledOff: pt.calledOff,
    slide: pt.inSight ? { outline: pt.site.outline, deposit: pt.site.deposit, lz: pt.site.lz } : null,
    victims: pt.victims.filter((v) => v.foundAt !== null && v.status !== 'saved').map((v) => ({ id: v.id, name: v.name, pos: { ...(v.outAt === null ? v.hole : v.pos) }, status: v.status })),
    hints: (pt.hints ?? []).map((h) => ({ from: { ...pt.victims[h.from].hole }, area: { ...h.area }, radius: h.radius })),
    found: pt.victims.filter((v) => v.foundAt !== null).length,
    saved: pt.cars ? pt.victims.filter((v) => v.outAt !== null).length : pt.saved,
    of: pt.victims.length,
    copter: hd.heli.region === 'wild' ? { pos: { ...hd.heli.pos }, landed: hd.heli.phase === 'landed' } : null,
    scent: at.playing === 'moxie' && pt.phase === 'rescue' && lead && lead.toward && lead.strength > 0 ? { toward: { ...lead.toward }, strength: lead.strength, under: lead.under } : null,
    partner: dist(at.lead, at.moxie),
    site: pt.spotted ? dist(centre, pt.site.lz) : null,
  } : null;
  return {
    window,
    world: river ? RIVER.width : titan ? TITAN.width : WILD.width,
    cars: !!hd.point?.cars,
    cat: !!hd.cat,
    centre: { ...centre },
    heading: Math.atan2(facing.y, facing.x),
    lead: { ...at.lead },
    moxie: hd.moxieAboard ? null : { ...at.moxie },
    playing: at.playing,
    guests,
    incident: incident ? { ...incident } : null,
    route,
    others: river ? [] : others,
    nextStop,
    landings,
    cliffs: river ? [] : (titan ? [...TITAN_CLIFFS, ...TITAN_BANDS] : LETHAL_CLIFFS).map((c) => ({ id: c.id, edge: c.edge, toward: c.toward })),
    drops: river ? [] : (titan ? TITAN_DROPS : WILD_DROPS).map((d) => ({ id: d.id, lip: d.lip })),
    remaining,
    tomas,
    hunt,
    rescue,
  };
}

const INK = '#0f1a2c';
const RED = '#e5484d';
const TEAL = '#49d6c4';
const AMBER = '#ffb02e';
const LEAD_RED = '#d93b30';
const MOXIE = '#c8742c';
const GUEST = '#f3f6fb';
const SQUIRREL: Record<SquirrelKind, string> = { white: '#ffffff', gray: '#8f98a3', brown: '#8a5a2b' };
const TIMBER = '#1f4a36';
const FLAG = '#e5484d';

/** Paints the minimap. `ground` is the Wild Mountain's small overview, covering the whole mountain. */
export function drawWildMinimap(ctx: CanvasRenderingContext2D, size: { w: number; h: number }, m: WildMinimapModel, ground: HTMLCanvasElement | null): void {
  const k = size.w / m.window.w;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, size.w, size.h);
  ctx.fillStyle = '#7d8ea6';
  ctx.fillRect(0, 0, size.w, size.h);
  if (ground) {
    const gk = ground.width / m.world;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(ground, 0, 0, ground.width, ground.height, -m.window.x * k, -m.window.y * k, m.world * k, ground.height / gk * k);
  }
  ctx.save();
  ctx.scale(k, k);
  ctx.translate(-m.window.x, -m.window.y);
  const px = 1 / k;
  const path = (line: readonly Vec[]): void => {
    ctx.beginPath();
    line.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  };
  ctx.lineJoin = ctx.lineCap = 'round';
  for (const o of m.others) {
    path(o.line);
    ctx.strokeStyle = o.closed ? 'rgba(229,72,77,0.7)' : 'rgba(40,70,120,0.45)';
    ctx.lineWidth = 2 * px;
    ctx.setLineDash(o.closed ? [5 * px, 4 * px] : [3 * px, 4 * px]);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  if (m.route) {
    path(m.route.line);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 5 * px;
    ctx.stroke();
    ctx.strokeStyle = '#2f6fd6';
    ctx.lineWidth = 2.6 * px;
    ctx.stroke();
  }
  // Lethal cliffs: a red edge with ticks toward the drop, the way a map marks a cliff.
  for (const c of m.cliffs) {
    path(c.edge);
    ctx.strokeStyle = RED;
    ctx.lineWidth = 2.4 * px;
    ctx.stroke();
    for (let i = 0; i < c.edge.length - 1; i++) {
      const a = c.edge[i];
      const b = c.edge[i + 1];
      const n = Math.max(1, Math.round(dist(a, b) / (14 * px)));
      for (let j = 0; j <= n; j++) {
        const x = a.x + ((b.x - a.x) * j) / n;
        const y = a.y + ((b.y - a.y) * j) / n;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + c.toward.x * 6 * px, y + c.toward.y * 6 * px);
        ctx.stroke();
      }
    }
  }
  for (const d of m.drops) {
    ctx.fillStyle = AMBER;
    ctx.beginPath();
    ctx.moveTo(d.lip.x, d.lip.y - 4 * px);
    ctx.lineTo(d.lip.x + 4 * px, d.lip.y + 3 * px);
    ctx.lineTo(d.lip.x - 4 * px, d.lip.y + 3 * px);
    ctx.closePath();
    ctx.fill();
  }
  for (const l of m.landings) {
    ctx.beginPath();
    ctx.arc(l.pos.x, l.pos.y, (l.summit || l.pickup ? 6 : 4) * px, 0, Math.PI * 2);
    ctx.fillStyle = l.closed ? RED : l.pickup ? TEAL : '#f39a4a';
    ctx.fill();
    ctx.lineWidth = 1.4 * px;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
  if (m.nextStop) {
    ctx.beginPath();
    ctx.arc(m.nextStop.pos.x, m.nextStop.pos.y, 7 * px, 0, Math.PI * 2);
    ctx.strokeStyle = AMBER;
    ctx.lineWidth = 2.4 * px;
    ctx.stroke();
  }
  if (m.incident) {
    ctx.beginPath();
    ctx.arc(m.incident.x, m.incident.y, 8 * px, 0, Math.PI * 2);
    ctx.strokeStyle = RED;
    ctx.lineWidth = 2.4 * px;
    ctx.setLineDash([3 * px, 2 * px]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const dot = (p: Vec, r: number, fill: string): void => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * px, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 1.2 * px;
    ctx.strokeStyle = INK;
    ctx.stroke();
  };
  if (m.rescue) {
    const r = m.rescue;
    if (r.slide) {
      // The slide as it was seen from the air: the path, the debris, and the landing site beside its toe.
      path(r.slide.outline);
      ctx.closePath();
      ctx.fillStyle = 'rgba(219,229,245,0.55)';
      ctx.fill();
      path(r.slide.deposit);
      ctx.closePath();
      ctx.fillStyle = 'rgba(150,170,210,0.85)';
      ctx.fill();
      ctx.strokeStyle = '#3d5890';
      ctx.lineWidth = 1.6 * px;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(r.slide.lz.x, r.slide.lz.y, 6 * px, 0, Math.PI * 2);
      ctx.fillStyle = AMBER;
      ctx.fill();
      ctx.lineWidth = 1.4 * px;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
    for (const h of r.hints) {
      ctx.beginPath();
      ctx.arc(h.area.x, h.area.y, h.radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(79, 224, 198, 0.2)';
      ctx.fill();
      ctx.setLineDash([5 * px, 4 * px]);
      ctx.strokeStyle = TEAL;
      ctx.lineWidth = 1.8 * px;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(h.from.x, h.from.y);
      ctx.lineTo(h.area.x, h.area.y);
      ctx.lineWidth = 1.1 * px;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const v of r.victims) {
      const under = v.status === 'found' || v.status === 'digging' || v.status === 'lost';
      if (under) {
        // Moxie's mark: dig here.
        ctx.beginPath();
        ctx.arc(v.pos.x, v.pos.y, 6 * px, 0, Math.PI * 2);
        ctx.strokeStyle = RED;
        ctx.lineWidth = 2.2 * px;
        ctx.stroke();
        dot(v.pos, 2.2, v.status === 'digging' ? AMBER : RED);
      } else {
        dot(v.pos, 3, TEAL);
      }
    }
    if (r.copter) {
      // The aircraft: a disc and its rotor.
      const c = r.copter.pos;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 4.5 * px, 0, Math.PI * 2);
      ctx.fillStyle = r.copter.landed ? '#f39a4a' : '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.4 * px;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(c.x - 8 * px, c.y - 8 * px);
      ctx.lineTo(c.x + 8 * px, c.y + 8 * px);
      ctx.moveTo(c.x - 8 * px, c.y + 8 * px);
      ctx.lineTo(c.x + 8 * px, c.y - 8 * px);
      ctx.stroke();
    }
  }
  for (const g of m.guests) dot(g.pos, 3, g.down ? RED : GUEST);
  if (m.hunt) {
    // Rocks by the line: a grey diamond that wants a flag, a red pennant once it has one.
    for (const r of m.hunt.rocks) {
      if (r.flagged) {
        ctx.strokeStyle = INK;
        ctx.lineWidth = 1.4 * px;
        ctx.beginPath();
        ctx.moveTo(r.pos.x, r.pos.y + 3 * px);
        ctx.lineTo(r.pos.x, r.pos.y - 8 * px);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(r.pos.x, r.pos.y - 8 * px);
        ctx.lineTo(r.pos.x + 7 * px, r.pos.y - 5.5 * px);
        ctx.lineTo(r.pos.x, r.pos.y - 3 * px);
        ctx.closePath();
        ctx.fillStyle = FLAG;
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(r.pos.x, r.pos.y - 4.5 * px);
        ctx.lineTo(r.pos.x + 4.5 * px, r.pos.y);
        ctx.lineTo(r.pos.x, r.pos.y + 4.5 * px);
        ctx.lineTo(r.pos.x - 4.5 * px, r.pos.y);
        ctx.closePath();
        ctx.fillStyle = '#6f7885';
        ctx.fill();
        ctx.lineWidth = 1.2 * px;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      }
    }
    for (const q of m.hunt.squirrels) {
      if (q.treed) {
        // Up a tree: the tree, with the squirrel in it.
        ctx.beginPath();
        ctx.moveTo(q.pos.x, q.pos.y - 7 * px);
        ctx.lineTo(q.pos.x + 5 * px, q.pos.y + 3 * px);
        ctx.lineTo(q.pos.x - 5 * px, q.pos.y + 3 * px);
        ctx.closePath();
        ctx.fillStyle = TIMBER;
        ctx.fill();
        ctx.lineWidth = 1 * px;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        dot(add2(q.pos, 0, -2 * px), 2, SQUIRREL[q.kind]);
      } else {
        ctx.globalAlpha = 0.35 + 0.65 * q.fresh;
        dot(q.pos, 2.6, SQUIRREL[q.kind]);
        ctx.globalAlpha = 1;
      }
    }
  }
  if (m.moxie) dot(m.moxie, 3.2, MOXIE);
  dot(m.lead, 3.6, LEAD_RED);
  ctx.restore();
  // The one being played, with which way they face, at the centre.
  const cx = size.w / 2;
  const cy = size.h / 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(m.heading + Math.PI / 2);
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.lineTo(6, 6);
  ctx.lineTo(0, 3);
  ctx.lineTo(-6, 6);
  ctx.closePath();
  ctx.fillStyle = m.playing === 'moxie' ? MOXIE : LEAD_RED;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.restore();
  // Her nose: a fan from her toward what she smells, wider and paler the fainter it is.
  const scent = m.hunt?.scent ?? m.rescue?.scent;
  if (scent) {
    const a = Math.atan2(scent.toward.y, scent.toward.x);
    const spread = 0.2 + 0.5 * (1 - scent.strength);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.arc(0, 0, 30, a - spread, a + spread);
    ctx.arc(0, 0, 14, a + spread, a - spread, true);
    ctx.closePath();
    ctx.fillStyle = scent.under ? `rgba(73,214,196,${0.35 + 0.5 * scent.strength})` : `rgba(255,176,46,${0.3 + 0.55 * scent.strength})`;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(15,26,44,0.6)';
    ctx.stroke();
    ctx.restore();
  }
}

const add2 = (p: Vec, dx: number, dy: number): Vec => ({ x: p.x + dx, y: p.y + dy });

/** The minimap's lines of text: the next regroup, and what is left of the line. */
export function wildMinimapText(m: WildMinimapModel): string[] {
  const metres = toMetres;
  const out: string[] = [];
  if (m.tomas) out.push(`Tomas · ${Math.round(metres(m.tomas.distance))} m away`);
  if (m.hunt) {
    const far = (d: number): string => (metres(d) >= 1000 ? `${(metres(d) / 1000).toFixed(1)} km` : `${Math.round(metres(d))} m`);
    if (m.hunt.bonus) out.push(`${m.hunt.over ? 'Time to go' : `Bonus · ${m.hunt.clock}`} · treed ${m.hunt.treed} · ${m.cars ? 'all three cars open' : 'all four out'}`);
    else out.push(`${m.hunt.over ? (m.hunt.untimed ? 'Done!' : 'Time!') : m.hunt.clock}${m.hunt.frenzy ? ' · last minute' : ''} · treed ${m.hunt.treed}/${m.hunt.goal}${m.hunt.flagGoal ? ` · flags ${m.hunt.flags}/${m.hunt.flagGoal}` : ''}`);
    out.push(`${m.playing === 'moxie' ? 'Lead' : 'Moxie'} · ${far(m.hunt.partner)} · ${m.cars ? 'Sled' : m.hunt.bonus ? 'Landing site' : 'Copter'} · ${far(m.hunt.copter)}`);
    return out;
  }
  if (m.rescue) {
    const r = m.rescue;
    const far = (d: number): string => (metres(d) >= 1000 ? `${(metres(d) / 1000).toFixed(1)} km` : `${Math.round(metres(d))} m`);
    out.push(m.cars ? `${r.clock} · cars found ${r.found}/${r.of} · dug out ${r.saved}/${r.of}` : `${r.calledOff ? 'Called off' : r.over ? 'All aboard' : r.clock} · found ${r.found}/${r.of} · ${m.cat ? 'in the snowcat' : 'saved'} ${r.saved}/${r.of}`);
    out.push(r.slide ? `${m.playing === 'moxie' ? 'Lead' : 'Moxie'} · ${far(r.partner)}${r.site !== null ? ` · ${m.cars ? 'Sled' : m.cat ? 'Snowcat' : 'Landing site'} · ${far(r.site)}` : ''}` : 'Slide not found yet');
    return out;
  }
  if (m.nextStop) out.push(`${m.nextStop.name} · ${Math.round(metres(m.nextStop.distance))} m`);
  if (m.remaining) out.push(`To pickup · ${(metres(m.remaining.distance) / 1000).toFixed(1)} km · ${Math.round(metres(m.remaining.vertical))} m vert`);
  return out;
}
