// One scene draws the one world. The field view and the operations map are the
// same scene with the camera in a different place: every landmark, zone,
// marker and debris field is a single object at a single world position.

import Phaser from 'phaser';
import type { App } from '../app/app';
import type { PointerKind } from '../app/gestures';
import { SurfaceGestures } from '../app/gestures';
import type { Vec } from '../sim/geometry';
import { clamp, dist, pointAlong, pointInPolygon, polygonBounds, polylineLength } from '../sim/geometry';
import { tourAlerting } from '../app/camera';
import { droneAirborne } from '../sim/drone';
import { TUNING } from '../sim/mission';
import type { EdgeKind, LandmarkId, ManagedZoneId, ZoneId } from '../sim/resort';
import { BUILDINGS, DRONE_PAD, EDGES, LANDMARKS, LIFT, LIFT_TOWERS, MANAGED_ZONE_IDS, NODES, ROCKS, WORLD, ZONES, gullyFloor, zoneAt } from '../sim/resort';
import { stream } from '../sim/rng';
import { GUEST_COUNT } from '../sim/guests';
import { MOXIE } from '../sim/search';
import type { GuestState, MissionState, Phase, SimEvent, TourState, ZoneStatus } from '../sim/types';
import type { Frame } from './art/atlas';
import { CHIP, SUPERSAMPLE, buildAtlas } from './art/atlas';
import { BACKDROP_INK, BACKDROP_TEXEL, OVERVIEW_PAD, OVERVIEW_TEXEL, TEXEL, paintGround } from './art/ground';
import { smoothstep } from './art/noise';
import { PAL, hex } from './art/palette';
import { closed, hatchPolygon, samplePath, smoothPath } from './art/paths';
import { buildScenery } from './art/scenery';
import { RESORT_BOUNDS, SURROUND } from './art/terrain';
import type { LabelSpec, PlacedLabel, Rect } from './labels';
import { layoutLabels } from './labels';

const DEPTH = { backdrop: -1100, ground: -1000, overview: -900, decal: -500, tracks: -480, trail: -450, rope: -400, cable: 5200, ops: 6000, marker: 6400, leader: 6990, label: 7000, fog: 8990, weather: 9000 } as const;
const CABLE_HEIGHT = 166;
const FLAKES = 240;
/** Clear screen pixels kept between the fitted resort and the HUD. */
const FIT_PAD = 14;
/** Below DETAIL.from the map shows forest masses and landmarks only; above DETAIL.to every tree, post and chair is drawn. */
const DETAIL = { from: 0.3, to: 0.52 } as const;

/**
 * What riders leave on the snow. Tracks fade out and are capped per rider, and
 * spray is a small fixed pool, both smaller on a touchscreen where the GPU is a phone's.
 */
const TRACKS = {
  desktop: { spacing: 8, points: 150, life: 8, spray: 30, perBite: 3 },
  touch: { spacing: 12, points: 56, life: 5, spray: 12, perBite: 2 },
} as const;
/**
 * Spindrift across Hourglass Gully on the tour that goes there: wind-blown snow coming off the west wall.
 * A small fixed pool, smaller on a touchscreen, and none at all with reduced motion.
 */
const DRIFT = { desktop: 16, touch: 7, tint: 0x8aa2da, alpha: 0.9, reach: 1.15 } as const;
const GULLY_BOUNDS = polygonBounds(ZONES.hourglass.polygon);
/** How far Moxie wades between the puffs she kicks up in deep snow. */
const MOXIE_WADE = 26;
/** How far a rider's body tips into a turn, in radians at full lean. */
const RIDER_TILT = 0.36;

type Img = Phaser.GameObjects.Image;

/** One point of a rider's track: where they were, which way is their right, and how hard they were on the edge. */
interface TrackPoint {
  x: number;
  y: number;
  /** Unit vector to the rider's right. */
  rx: number;
  ry: number;
  lean: number;
  born: number;
  /** First point after a break: nothing is drawn back to the one before it. */
  gap: boolean;
}

interface RiderView {
  body: Img;
  chair: Img;
  gear: Img;
  /** Snowboarders: whether the body is drawn side-on, and on which edge. Held between frames so it never flickers. */
  side: boolean;
  toe: boolean;
  /** The last edge change that threw snow. */
  edge: number;
  track: TrackPoint[];
  /** The track has a break before its next point. */
  broken: boolean;
}

interface Spray {
  img: Img;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
}

interface Drift {
  img: Img;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
}

interface Label {
  key: string;
  text: Phaser.GameObjects.Text;
  pos: Vec;
  offsetPx: number;
  minZoom: number;
  field: boolean;
  landmark: LandmarkId | null;
  zone: ZoneId | null;
  /** Lower is more important. Collisions are settled in this order. */
  rank: number;
  /** Shown at any zoom, taking the least bad spot if it has to. */
  required: boolean;
  /** The sprite standing at this place, if it has one. Labels keep off it. */
  icon: Img | null;
  alternates: Vec[];
}

/** A label as it was placed on screen this frame. */
export interface LabelBox extends Rect {
  id: string;
  text: string;
  /** For zones: the status the chip shows. Empty for an open zone, which carries a ring and no word. */
  status: string;
  leader: boolean;
}

/** A landmark sprite that grows on the overview so it can be picked out at a glance. */
interface Standout {
  img: Img;
  max: number;
}

interface FenceItem {
  img: Img;
  zone: ZoneId;
}

interface Chunk {
  img: Img;
  zone: ZoneId;
  order: number;
}

interface Ring {
  pos: Vec;
  born: number;
  life: number;
  color: number;
  maxRadius: number;
}

const STATUS_COLOR: Record<ZoneStatus | 'boundary', number> = {
  open: 0x2bb3a3,
  closed: 0xe5484d,
  'needs-recheck': 0xffb02e,
  rechecked: 0x4aa8ff,
  boundary: 0x8b1f2a,
};

export const STATUS_TEXT: Record<ZoneStatus, string> = {
  open: 'OPEN',
  closed: 'CLOSED',
  'needs-recheck': 'NEEDS RECHECK',
  rechecked: 'RECHECKED · CLOSED',
};

const ZONE_TINT: Record<ZoneStatus | 'boundary', string> = {
  open: '#ffffff',
  closed: '#ffd9da',
  'needs-recheck': '#ffe8b8',
  rechecked: '#d4e9ff',
  boundary: '#ffd0d4',
};

/** Places the current objective sends the player to. Their labels are promoted while it lasts. */
const OBJECTIVE_PLACES: Record<Phase, readonly LandmarkId[]> = {
  briefing: [],
  opening: ['bowl-shoulder', 'kestrel-notch', 'glades-gate'],
  storm: [],
  incident: ['hourglass-toe', 'rope-gate'],
  evacuation: ['bowl-bench', 'bench-lz', 'aid-station'],
  debrief: [],
  muster: ['summit-station'],
  tour: ['base-lodge', 'aid-station'],
};

/** Trail names worth printing on the overview; the rest appear on zoom. */
const MAIN_TRAILS: readonly string[] = ['Cache Road', 'Homeward', 'High Traverse'];

/** Route markers that stand on a named place do not need the name twice. */
const LANDMARK_NAMES = new Set<string>(Object.values(LANDMARKS).map((l) => l.name));

const inWorld = (p: Vec): boolean => p.x >= 0 && p.x <= WORLD.width && p.y >= 0 && p.y <= WORLD.height;

export class WorldScene extends Phaser.Scene {
  private frames = new Map<string, Frame>();
  private generation = -1;
  private animT = 0;
  private lastShift = 0;
  private chairPhase = 0;

  private blend = 1;
  private opsZoom = 0.15;
  private opsCenter: Vec = WorldScene.fitCenter();
  private opsAdjusted = false;
  /** Set while the camera eases back to the fitted view after Fit Resort. */
  private refitting = false;
  private fitSeen = 0;
  /** 0 on the overview, 1 once the camera is close enough for every tree and post. */
  private detail = 0;
  private detailShown = -1;
  /** Phones: where the map is sliding to so a newly selected place clears the sheet, and the selection it was for. */
  private reveal: Vec | null = null;
  private revealKey = '';
  private revealIn = 0;
  /** Phones: how far the field camera is leaning toward Moxie's search, in world units. */
  private look: Vec = { x: 0, y: 0 };

  private overview!: Img;
  private decals!: Phaser.GameObjects.Graphics;
  private trails!: Phaser.GameObjects.Graphics;
  private ropes!: Phaser.GameObjects.Graphics;
  private cable!: Phaser.GameObjects.Graphics;
  private ops!: Phaser.GameObjects.Graphics;
  private leaders!: Phaser.GameObjects.Graphics;
  private fog!: Phaser.GameObjects.Rectangle;
  private ropeSignature = '';

  /** Sprites that only matter up close: trees, rope posts, signs, chairs. They fade out toward the overview. */
  private fine: Img[] = [];
  private standouts: Standout[] = [];
  private trailLines: { kind: EdgeKind; pts: Vec[] }[] = [];

  private labels: Label[] = [];
  private zoneLabels = new Map<ZoneId, Label>();
  private zoneChips = new Map<ZoneId, Img>();
  private actorLabels = new Map<string, Phaser.GameObjects.Text>();
  private labelSlots = new Map<string, number>();
  private labelBoxes: LabelBox[] = [];
  private fences: FenceItem[] = [];
  private fenceLines = new Map<ZoneId, Vec[]>();
  private hatches = new Map<ZoneId, { a: [Vec, Vec][]; b: [Vec, Vec][] }>();
  private chunks: Chunk[] = [];
  private chairs: Img[] = [];
  private flakes: { img: Img; x: number; y: number; speed: number; drift: number; size: number }[] = [];
  private puffs: Img[] = [];
  private paws: Img[] = [];
  private trail: Vec[] = [];
  private rings: Ring[] = [];

  private player!: Img;
  private playerShadow!: Img;
  private snowmobile!: Img;
  private moxie!: Img;
  private moxieBubble!: Img;
  private moxieBark!: Img;
  private tomas!: Img;
  private cat!: Img;
  private heli!: Img;
  private rotor!: Img;
  private heliShadow!: Img;
  private drone!: Img;
  private droneShadow!: Img;
  private sled!: Img;
  private patient!: Img;
  private sheltered: Img[] = [];
  private guests: RiderView[] = [];
  private tracks!: Phaser.GameObjects.Graphics;
  private spray: Spray[] = [];
  private drift: Drift[] = [];
  private driftRoll = 0x9e3779b9;
  private moxieWade: Vec | null = null;
  private waypointFlag!: Img;
  private markPin!: Img;
  private lastKnown!: Img;
  private strikeFlag!: Img;
  private clueSprites: Img[] = [];
  private facingX = { player: 1, moxie: 1, tomas: -1, cat: 1, snowmobile: -1 };

  /** Guided tour: the marked line, its markers, the Lead's skis and track, and what shows over a guest's head. */
  private tourLine!: Phaser.GameObjects.Graphics;
  private tourMarkers: Img[] = [];
  private leadSkis!: Img;
  private leadRider!: RiderView;
  private leadLean = 0;
  private leadHeading = 0;
  private riderBubbles: Img[] = [];
  private tourSled!: Img;
  private cheerUntil = -1;
  private barkUntil = -1;

  constructor(private readonly app: App) {
    super('world');
  }

  // --- setup -----------------------------------------------------------------

  create(): void {
    const props = buildScenery();
    const art = paintGround(props);
    this.app.ground = art.minimap;
    this.textures.addCanvas('ground', art.ground);
    this.textures.addCanvas('overview', art.overview);
    this.textures.addCanvas('backdrop', art.backdrop);
    const atlas = buildAtlas();
    const texture = this.textures.addCanvas('atlas', atlas.canvas);
    if (!texture) throw new Error('Atlas texture failed');
    for (const f of atlas.frames) {
      texture.add(f.name, 0, f.x, f.y, f.w, f.h);
      this.frames.set(f.name, f);
    }

    this.cameras.main.setBackgroundColor(BACKDROP_INK);
    // Decorative foothills and sky. A picture under the world: it has no objects, so it can never take a click.
    this.add.image(-SURROUND.left, -SURROUND.top, 'backdrop').setOrigin(0, 0).setScale(BACKDROP_TEXEL).setDepth(DEPTH.backdrop);
    this.add.image(0, 0, 'ground').setOrigin(0, 0).setScale(TEXEL).setDepth(DEPTH.ground);
    this.overview = this.add.image(-OVERVIEW_PAD, -OVERVIEW_PAD, 'overview').setOrigin(0, 0).setScale(OVERVIEW_TEXEL).setDepth(DEPTH.overview);

    this.decals = this.add.graphics().setDepth(DEPTH.decal);
    this.tracks = this.add.graphics().setDepth(DEPTH.tracks);
    this.trails = this.add.graphics().setDepth(DEPTH.trail);
    this.ropes = this.add.graphics().setDepth(DEPTH.rope);
    this.ops = this.add.graphics().setDepth(DEPTH.ops);
    this.tourLine = this.add.graphics().setDepth(DEPTH.trail + 2);
    this.leaders = this.add.graphics().setDepth(DEPTH.leader);
    this.trailLines = EDGES.map((edge) => ({ kind: edge.kind, pts: smoothPath(edge.points, 3) }));

    for (const p of props) {
      const name = p.kind === 'old-spruce' ? 'old-spruce' : `${p.kind}-${p.variant}`;
      this.fine.push(this.sprite(name, p.pos.x, p.pos.y).setScale(p.scale / SUPERSAMPLE));
    }
    this.buildLift();
    this.buildPlaces();
    this.buildFences();
    this.buildDebris();
    this.buildActors();
    this.buildLabels();
    this.buildWeather();
    this.bindInput();

    this.app.project = (world) => this.worldToScreen(world);
    this.app.fx = (event) => this.onSimEvent(event);
    this.scale.on('resize', () => this.layoutFog());
    this.layoutFog();
    this.onRestart();
  }

  private sprite(name: string, x: number, y: number, depth?: number): Img {
    const f = this.frames.get(name);
    if (!f) throw new Error(`Missing sprite ${name}`);
    const img = this.add.image(x, y, 'atlas', name).setOrigin(f.ox, f.oy).setScale(1 / SUPERSAMPLE);
    img.setDepth(depth ?? y);
    img.setData('frame', name);
    return img;
  }

  private setFrame(img: Img, name: string): void {
    if (img.getData('frame') === name) return;
    const f = this.frames.get(name);
    if (!f) throw new Error(`Missing sprite ${name}`);
    img.setFrame(name);
    img.setOrigin(f.ox, f.oy);
    img.setData('frame', name);
  }

  private cablePoints(side: number): Vec[] {
    const pts: Vec[] = [{ x: LIFT.base.x + side * 27, y: LIFT.base.y - 96 }];
    for (const t of LIFT_TOWERS) pts.push({ x: t.pos.x + side * 27, y: t.pos.y - CABLE_HEIGHT });
    pts.push({ x: LIFT.top.x + side * 27, y: LIFT.top.y - 96 });
    return pts;
  }

  private placeIcons = new Map<LandmarkId, Img>();

  private buildLift(): void {
    for (const t of LIFT_TOWERS) {
      const img = this.sprite(`tower-${t.number}`, t.pos.x, t.pos.y);
      // Tower Three is a landmark and stays on the overview; the others are drawn there as ticks on the lift line.
      if (t.number === 3) {
        this.standouts.push({ img, max: 1.75 });
        this.placeIcons.set(t.id, img);
      } else this.fine.push(img);
    }
    this.standouts.push({ img: this.sprite('terminal', LIFT.base.x, LIFT.base.y, LIFT.base.y + 46), max: 1.25 });
    const top = this.sprite('terminal', LIFT.top.x, LIFT.top.y, LIFT.top.y + 46);
    this.standouts.push({ img: top, max: 1.25 });
    this.placeIcons.set('summit-station', top);
    this.cable = this.add.graphics().setDepth(DEPTH.cable);
    for (const side of [-1, 1]) {
      this.cable.lineStyle(5, hex(PAL.ink), 0.9);
      this.cable.strokePoints(this.cablePoints(side), false);
      this.cable.lineStyle(2, 0x9fb0c8, 1);
      this.cable.strokePoints(this.cablePoints(side), false);
    }
    for (let i = 0; i < 9; i++) {
      const chair = this.sprite('chair', 0, 0);
      this.chairs.push(chair);
      this.fine.push(chair);
    }
  }

  private buildPlaces(): void {
    const boost: Partial<Record<LandmarkId, number>> = { 'base-lodge': 1.15, 'patrol-hut': 1.7, 'aid-station': 1.6, 'timberline-cache': 1.9, 'ridge-cannon': 1.8 };
    for (const b of BUILDINGS) {
      const l = LANDMARKS[b.id];
      const img = this.sprite(b.id, l.pos.x, l.pos.y + b.height / 2);
      this.standouts.push({ img, max: boost[b.id] ?? 1.5 });
      this.placeIcons.set(b.id, img);
    }
    for (const id of MANAGED_ZONE_IDS) {
      const cp = LANDMARKS[ZONES[id].controlPoint as LandmarkId];
      this.fine.push(this.sprite('control-pole', cp.pos.x + 34, cp.pos.y - 22));
    }
    this.fine.push(this.sprite('gate-sign', LANDMARKS['bowl-gate'].pos.x + 52, LANDMARKS['bowl-gate'].pos.y - 44));
    this.fine.push(this.sprite('gate-sign', LANDMARKS['bowl-bench'].pos.x - 10, LANDMARKS['bowl-bench'].pos.y - 70));
    this.fine.push(this.sprite('gate-sign', LANDMARKS['hourglass-toe'].pos.x + 52, LANDMARKS['hourglass-toe'].pos.y - 36));
    this.fine.push(this.sprite('boundary-sign', LANDMARKS['rope-gate'].pos.x + 6, LANDMARKS['rope-gate'].pos.y - 48));
    this.fine.push(this.sprite('boundary-sign', LANDMARKS['hourglass-toe'].pos.x - 44, LANDMARKS['hourglass-toe'].pos.y - 44));
  }

  private buildFences(): void {
    const inRock = (p: Vec): boolean => ROCKS.some((r) => pointInPolygon(p, r.polygon));
    for (const id of Object.keys(ZONES) as ZoneId[]) {
      const zone = ZONES[id];
      // The boundary rope only runs down the resort side of the gully.
      const line = zone.kind === 'boundary' ? zone.polygon.slice(1, 8) : closed(zone.polygon);
      this.fenceLines.set(id, [...line]);
      const posts = samplePath(line, 96, 20);
      posts.forEach((post, i) => {
        if (inRock(post.pos)) return;
        if (EDGES.some((e) => e.points.some((p) => dist(p, post.pos) < 46))) return;
        const sign = i % 6 === 2;
        const img = this.sprite(sign ? (zone.kind === 'boundary' ? 'boundary-sign' : 'closed-sign') : 'rope-post', post.pos.x, post.pos.y);
        this.fences.push({ img, zone: id });
        this.fine.push(img);
      });
      this.hatches.set(id, { a: hatchPolygon(zone.polygon, 58, Math.PI / 4), b: hatchPolygon(zone.polygon, 58, -Math.PI / 4) });
    }
  }

  private buildDebris(): void {
    const rng = stream('stormline-ridge-art', 'debris');
    for (const id of Object.keys(ZONES) as ZoneId[]) {
      const polygon = ZONES[id].debrisPolygon;
      const b = polygonBounds(polygon);
      let placed = 0;
      for (let tries = 0; tries < 900 && placed < 54; tries++) {
        const p = { x: rng.range(b.minX, b.maxX), y: rng.range(b.minY, b.maxY) };
        if (!pointInPolygon(p, polygon)) continue;
        const img = this.sprite(`chunk-${rng.int(0, 2)}`, p.x, p.y);
        img.setScale((rng.range(0.7, 1.35) / SUPERSAMPLE) * (rng.chance(0.5) ? 1 : -1), rng.range(0.7, 1.25) / SUPERSAMPLE);
        img.setVisible(false);
        this.chunks.push({ img, zone: id, order: (p.y - b.minY) / (b.maxY - b.minY) });
        placed++;
      }
    }
  }

  private buildActors(): void {
    this.playerShadow = this.sprite('shadow', 0, 0, DEPTH.rope + 1);
    this.snowmobile = this.sprite('snowmobile', 0, 0);
    this.player = this.sprite('lead-f-0', 0, 0);
    this.moxie = this.sprite('moxie-stand', 0, 0);
    this.moxieBubble = this.sprite('bubble-clue', 0, 0, DEPTH.marker);
    this.moxieBark = this.sprite('bark', 0, 0, DEPTH.marker + 1);
    this.tomas = this.sprite('tomas-f-0', 0, 0);
    this.cat = this.sprite('snowcat', 0, 0);
    this.heliShadow = this.sprite('shadow', 0, 0, DEPTH.rope + 1);
    this.heli = this.sprite('heli', 0, 0);
    this.rotor = this.sprite('rotor-0', 0, 0);
    // The pad the drone launches from and lands on. Part of the ground, so it fades with the rest of the detail.
    this.fine.push(this.sprite('drone-pad', DRONE_PAD.pos.x, DRONE_PAD.pos.y, DEPTH.rope + 1));
    this.droneShadow = this.sprite('shadow', 0, 0, DEPTH.rope + 2);
    this.drone = this.sprite('drone', 0, 0, DEPTH.cable + 10);
    this.sled = this.sprite('sled', 0, 0);
    this.patient = this.sprite('patient', 0, 0);
    for (let i = 0; i < 3; i++) this.sheltered.push(this.sprite('sheltered', 0, 0).setVisible(false));
    this.waypointFlag = this.sprite('flag-waypoint', 0, 0);
    this.markPin = this.sprite('pin-mark', 0, 0);
    this.lastKnown = this.sprite('last-known', 0, 0, DEPTH.rope + 2);
    this.strikeFlag = this.sprite('flag-strike', 0, 0);
    for (let i = 0; i < GUEST_COUNT; i++) {
      this.guests.push({ chair: this.sprite('chair', 0, 0), gear: this.sprite('skis', 0, 0), body: this.sprite('skier-0-f', 0, 0), side: true, toe: true, edge: -1, track: [], broken: true });
      this.riderBubbles.push(this.sprite('bubble-warn', 0, 0, DEPTH.marker).setVisible(false));
    }
    // The Lead on a tour rides skis and leaves a track like anyone else. The body is the player sprite itself.
    this.leadSkis = this.sprite('skis', 0, 0).setVisible(false);
    this.leadRider = { chair: this.sprite('chair', 0, 0).setVisible(false), gear: this.leadSkis, body: this.player, side: true, toe: true, edge: -1, track: [], broken: true };
    this.tourSled = this.sprite('sled', 0, 0).setVisible(false);
    // The pool is the desktop size; a touchscreen uses only the first part of it.
    for (let i = 0; i < TRACKS.desktop.spray; i++) this.spray.push({ img: this.sprite('puff', 0, 0).setVisible(false), vx: 0, vy: 0, age: 0, life: 0, size: 1 });
    // Blown snow reads as a cool shadow moving over the bright floor of the gully, and as a pale haze against its rock.
    for (let i = 0; i < DRIFT.desktop; i++) this.drift.push({ img: this.sprite('puff', 0, 0).setTint(DRIFT.tint).setVisible(false), vx: 0, vy: 0, age: 0, life: 0, size: 1 });
    for (let i = 0; i < 4; i++) this.clueSprites.push(this.sprite(i % 2 ? 'clue-pole' : 'clue-glove', 0, 0).setVisible(false));
    for (let i = 0; i < 40; i++) this.puffs.push(this.sprite('puff', 0, 0).setVisible(false));
    for (let i = 0; i < 46; i++) this.paws.push(this.sprite('paw', 0, 0, DEPTH.rope + 3).setVisible(false));
  }

  private makeText(text: string, size: number, color = '#ffffff', style = 'bold'): Phaser.GameObjects.Text {
    return this.add
      .text(0, 0, text, {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: `${size}px`,
        fontStyle: style,
        color,
        stroke: PAL.ink,
        strokeThickness: 4,
        align: 'center',
      })
      .setResolution(2)
      .setOrigin(0, 0)
      .setDepth(DEPTH.label);
  }

  private buildLabels(): void {
    for (const id of Object.keys(LANDMARKS) as LandmarkId[]) {
      const l = LANDMARKS[id];
      if (l.kind === 'zone') continue;
      const building = BUILDINGS.find((b) => b.id === id);
      const primary = l.memorable || id === 'aid-station';
      const tower = l.kind === 'tower' && !l.memorable;
      const place = !!building || l.kind === 'station';
      const text = this.makeText(tower ? `T${id === 'tower-one' ? 1 : id === 'tower-two' ? 2 : id === 'tower-four' ? 4 : 5}` : l.name, primary ? 13 : 11.5, l.memorable ? '#ffe2a8' : '#ffffff');
      this.labels.push({
        key: id,
        text,
        pos: { x: l.pos.x, y: l.pos.y + (building ? building.height / 2 : 0) },
        offsetPx: l.kind === 'treeline' ? 12 : 6,
        // Named places show on the overview when there is room; gates, pads and control points wait for a closer look.
        minZoom: primary || place ? 0 : tower ? 0.3 : 0.24,
        field: !tower,
        landmark: id,
        zone: null,
        rank: l.memorable ? 3 : id === 'aid-station' ? 3.5 : place ? 5 : tower ? 7.5 : 6,
        required: primary,
        icon: this.placeIcons.get(id) ?? null,
        alternates: [],
      });
    }
    const zoneRank: Record<ZoneId, number> = { 'north-bowl': 2, 'kestrel-chutes': 2.1, 'spruce-glades': 2.2, hourglass: 2.3 };
    for (const id of Object.keys(ZONES) as ZoneId[]) {
      const text = this.makeText(ZONES[id].name, 14);
      // The gully is long and thin: its name can also sit in the lower bulb, clear of North Bowl's.
      const alternates = id === 'hourglass' ? [{ x: 430, y: 1840 }, { x: 395, y: 780 }] : [];
      const label: Label = { key: id, text, pos: ZONES[id].anchor, offsetPx: 0, minZoom: 0, field: false, landmark: null, zone: id, rank: zoneRank[id], required: true, icon: null, alternates };
      this.labels.push(label);
      this.zoneLabels.set(id, label);
      this.zoneChips.set(id, this.sprite(CHIP.open.name, 0, 0, DEPTH.label).setVisible(false));
    }
    // One name per trail, at the middle of its longest leg.
    const named = new Map<string, { length: number; pos: Vec }>();
    for (const edge of EDGES) {
      const length = polylineLength(edge.points);
      const best = named.get(edge.name);
      if (!best || length > best.length) named.set(edge.name, { length, pos: pointAlong(edge.points, length * 0.5) });
    }
    for (const [name, at] of named) {
      const main = MAIN_TRAILS.includes(name);
      const text = this.makeText(name, 10.5, '#dbe7ff', 'italic bold');
      this.labels.push({ key: `trail:${name}`, text, pos: at.pos, offsetPx: 4, minZoom: main ? 0 : 0.3, field: false, landmark: null, zone: null, rank: main ? 7 : 7.4, required: false, icon: null, alternates: [] });
    }
    for (const key of ['You', 'Moxie', 'Tomas', 'Snowcat', 'Helicopter', 'Drone', 'Patient', 'Search area', 'Last seen', 'Group', 'Sled', 'tour-selected', 'tour-next']) {
      this.actorLabels.set(key, this.makeText(key, 11.5, '#ffe2a8'));
    }
  }

  private buildWeather(): void {
    this.fog = this.add.rectangle(0, 0, 10, 10, 0xe4ecf8, 0).setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH.fog);
    const rng = stream('stormline-ridge-art', 'flakes');
    for (let i = 0; i < FLAKES; i++) {
      const img = this.add.image(0, 0, 'atlas', 'flake').setScrollFactor(0).setDepth(DEPTH.weather);
      this.flakes.push({ img, x: rng.next(), y: rng.next(), speed: rng.range(0.6, 1.4), drift: rng.range(0.6, 1.5), size: rng.range(0.5, 1.5) });
    }
  }

  private layoutFog(): void {
    // The camera zooms around its centre, so cover the unzoomed viewport generously.
    this.fog.setSize(this.scale.width, this.scale.height);
  }

  private onRestart(): void {
    this.generation = this.app.generation;
    this.trail = [];
    this.rings = [];
    this.ropeSignature = '';
    this.lastShift = 0;
    this.blend = 1;
    this.opsAdjusted = false;
    this.refitting = false;
    this.reveal = null;
    this.revealKey = '';
    this.look = { x: 0, y: 0 };
    this.fitSeen = this.app.fitRequests;
    this.labelSlots.clear();
    this.tweens.killAll();
    for (const p of this.puffs) p.setVisible(false);
    // Nothing a rider or the drone left behind carries into the new shift.
    for (const rider of [...this.guests, this.leadRider]) {
      rider.track = [];
      rider.broken = true;
      rider.edge = -1;
    }
    this.cheerUntil = -1;
    this.barkUntil = -1;
    this.leadLean = 0;
    this.tourLine.clear();
    for (const img of this.tourMarkers) img.setVisible(false);
    for (const img of this.riderBubbles) img.setVisible(false);
    for (const drop of [...this.spray, ...this.drift]) {
      drop.life = 0;
      drop.img.setVisible(false);
    }
    this.moxieWade = null;
    this.tracks.clear();
    for (const img of this.sheltered) img.setVisible(false);
  }

  // --- input -----------------------------------------------------------------

  /**
   * Mouse, touch and pen arrive as DOM pointer events and go through one gesture recogniser, so two fingers
   * can pinch, a cancelled touch does nothing, and every device ends in the same App calls.
   */
  private bindInput(): void {
    const canvas = this.game.canvas;
    const app = this.app;
    const at = (e: MouseEvent): Vec => {
      const r = canvas.getBoundingClientRect();
      return { x: ((e.clientX - r.left) * this.scale.width) / Math.max(1, r.width), y: ((e.clientY - r.top) * this.scale.height) / Math.max(1, r.height) };
    };
    const kind = (e: PointerEvent): PointerKind => (e.pointerType === 'touch' ? 'touch' : e.pointerType === 'pen' ? 'pen' : 'mouse');
    const usable = (): boolean => !app.modal;

    const gestures = new SurfaceGestures({
      dragMode: () => (!usable() ? 'none' : app.view === 'ops' ? 'pan' : app.targeting === 'moxie' ? 'aim' : 'none'),
      pan: (dx, dy) => {
        if (app.view !== 'ops' || !usable()) return;
        const zoom = this.cameras.main.zoom;
        this.opsCenter = this.clampOps({ x: this.opsCenter.x - dx / zoom, y: this.opsCenter.y - dy / zoom }, this.opsZoom);
        this.opsAdjusted = true;
        this.refitting = false;
        this.reveal = null;
      },
      pinch: (factor, x, y) => {
        if (app.view !== 'ops' || !usable()) return;
        this.reveal = null;
        this.zoomOps(factor, { x, y });
      },
      hover: (point) => {
        if (!point) {
          app.pointerWorld = null;
          return;
        }
        const world = this.cameras.main.getWorldPoint(point.x, point.y);
        app.pointerWorld = { x: world.x, y: world.y };
      },
      tap: (tap) => {
        const world = this.cameras.main.getWorldPoint(tap.x, tap.y);
        const pos = { x: world.x, y: world.y };
        if (app.view === 'ops' && !inWorld(pos)) {
          // The foothills around the resort are scenery. A click out there is a click on nothing: it can
          // clear the selection, but it never selects, targets or sets a waypoint.
          if (!tap.secondary && app.targeting === null) app.worldClick(pos, false, { landmark: null, zone: null });
          return;
        }
        const ordered = !tap.secondary && app.view === 'field' && usable() && app.targeting === null;
        app.worldClick(pos, tap.secondary, this.hitTest(pos, { x: tap.x, y: tap.y }, tap.kind !== 'mouse'));
        // The ring marks a place the patroller was sent. A tap that placed a target sent nobody.
        if (ordered) this.rings.push({ pos, born: app.now, life: 0.5, color: 0xffffff, maxRadius: 26 });
      },
    });
    app.onRelease(() => gestures.reset());

    canvas.addEventListener('pointerdown', (e) => {
      app.sound.unlock();
      // Keep the gesture when the pointer slides under a HUD panel, and keep the browser from starting one of its own.
      e.preventDefault();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointers cannot be captured. The gesture still works over the canvas.
      }
      const p = at(e);
      gestures.down(e.pointerId, kind(e), p.x, p.y, e.button);
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = at(e);
      gestures.move(e.pointerId, kind(e), p.x, p.y);
    });
    canvas.addEventListener('pointerup', (e) => {
      const p = at(e);
      gestures.up(e.pointerId, p.x, p.y, e.shiftKey);
    });
    canvas.addEventListener('pointercancel', (e) => gestures.cancel(e.pointerId));
    canvas.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse' && gestures.active === 0) app.pointerWorld = null;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    // Safari's own pinch events. `touch-action` already keeps the page still where it is honoured.
    for (const type of ['gesturestart', 'gesturechange']) canvas.addEventListener(type, (e) => e.preventDefault());
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (app.view !== 'ops' || !usable()) return;
        this.reveal = null;
        this.zoomOps(Math.exp(-e.deltaY * 0.0014), at(e));
      },
      { passive: false },
    );
  }

  /**
   * How far the map may be dragged. On the desktop the centre of the map frame can reach every edge of the world.
   * Where a sheet or the thumb controls cover part of that frame, the map can go far enough for any place on the
   * mountain to be brought into what is left.
   */
  private clampOps(center: Vec, zoom: number): Vec {
    const slack = this.clearOffset(zoom);
    return {
      x: clamp(center.x, Math.min(0, slack.x), WORLD.width + Math.max(0, slack.x)),
      y: clamp(center.y, Math.min(0, slack.y), WORLD.height + Math.max(0, slack.y)),
    };
  }

  /** From the middle of the clear part of the screen to the point the map is centred on, in world units. */
  private clearOffset(zoom: number): Vec {
    const c = this.app.clear;
    if (c.r - c.l < 40 || c.b - c.t < 40) return { x: 0, y: 0 };
    const shift = this.opsShift(zoom);
    return {
      x: (this.scale.width / 2 - (c.l + c.r) / 2) / zoom + shift.x,
      y: (this.scale.height / 2 - (c.t + c.b) / 2) / zoom + shift.y,
    };
  }

  /**
   * Phones only: a place that was just selected, and that the sheet which opened for it now covers,
   * slides into the part of the map that is still showing. The desktop never moves the map on a selection.
   */
  private revealSelection(dt: number): void {
    const app = this.app;
    const key = app.view === 'ops' && app.layout !== 'wide' ? (app.selection.landmark ?? app.selection.zone ?? '') : '';
    if (key !== this.revealKey) {
      this.revealKey = key;
      this.reveal = null;
      // The sheet is measured after it is drawn, so look again in a couple of frames.
      this.revealIn = key ? 3 : 0;
    }
    if (this.revealIn > 0 && --this.revealIn === 0 && key && this.blend > 0.95) {
      const place = app.selection.landmark ? LANDMARKS[app.selection.landmark].pos : app.selection.zone ? ZONES[app.selection.zone].anchor : null;
      const c = app.clear;
      if (place && c.r - c.l >= 40 && c.b - c.t >= 40) {
        const at = this.worldToScreen(place);
        const pad = 34;
        if (at.x < c.l + pad || at.x > c.r - pad || at.y < c.t + pad || at.y > c.b - pad) {
          const slack = this.clearOffset(this.opsZoom);
          this.reveal = this.clampOps({ x: place.x + slack.x, y: place.y + slack.y }, this.opsZoom);
        }
      }
    }
    if (!this.reveal) return;
    const k = app.settings.reducedMotion ? 1 : 1 - Math.exp(-dt * 12);
    this.opsCenter = { x: this.opsCenter.x + (this.reveal.x - this.opsCenter.x) * k, y: this.opsCenter.y + (this.reveal.y - this.opsCenter.y) * k };
    this.opsAdjusted = true;
    this.refitting = false;
    if (dist(this.opsCenter, this.reveal) * this.opsZoom < 0.6) {
      this.opsCenter = this.reveal;
      this.reveal = null;
    }
  }

  private static fitCenter(): Vec {
    return { x: (RESORT_BOUNDS.minX + RESORT_BOUNDS.maxX) / 2, y: (RESORT_BOUNDS.minY + RESORT_BOUNDS.maxY) / 2 };
  }

  /** The zoom at which the whole resort, summit ridge to valley road, fits the map area the HUD leaves free. */
  private fitZoom(): number {
    const i = this.app.insets;
    const w = Math.max(160, this.scale.width - i.left - i.right - FIT_PAD * 2);
    const h = Math.max(160, this.scale.height - i.top - i.bottom - FIT_PAD * 2);
    return Math.min(w / (RESORT_BOUNDS.maxX - RESORT_BOUNDS.minX), h / (RESORT_BOUNDS.maxY - RESORT_BOUNDS.minY));
  }

  /** For the browser checks: the fitted zoom and the world rows it has to show. */
  fitInfo(): { zoom: number; top: number; bottom: number; adjusted: boolean } {
    return { zoom: this.fitZoom(), top: RESORT_BOUNDS.minY, bottom: RESORT_BOUNDS.maxY, adjusted: this.opsAdjusted };
  }

  private zoomOps(factor: number, anchor: { x: number; y: number } | null): void {
    const cam = this.cameras.main;
    const before = anchor ? cam.getWorldPoint(anchor.x, anchor.y) : null;
    const fit = this.fitZoom();
    const next = clamp(this.opsZoom * factor, fit, 1.1);
    this.refitting = false;
    if (before && anchor) {
      // Keep the world point under the cursor where it is.
      const cx = this.scale.width / 2;
      const cy = this.scale.height / 2;
      const shift = this.opsShift(next);
      this.opsCenter = this.clampOps({ x: before.x - (anchor.x - cx) / next + shift.x, y: before.y - (anchor.y - cy) / next + shift.y }, next);
    }
    this.opsZoom = next;
    this.opsAdjusted = next > fit * 1.02;
    if (!this.opsAdjusted) this.opsCenter = WorldScene.fitCenter();
  }

  /** How far the map's centre sits from the screen centre, in world units, because HUD panels cover part of the screen. */
  private opsShift(zoom: number): Vec {
    const i = this.app.insets;
    let bottom = i.bottom;
    if (this.app.mapAtTop) {
      // On a narrow screen the fitted resort sits against the top of the free space, clear of a bottom sheet.
      const need = (RESORT_BOUNDS.maxY - RESORT_BOUNDS.minY) * this.fitZoom() + FIT_PAD * 2;
      bottom = Math.max(bottom, this.scale.height - i.top - need);
    }
    return { x: (i.left - i.right) / 2 / zoom, y: (i.top - bottom) / 2 / zoom };
  }

  private hitTest(pos: Vec, screen: Vec | null = null, finger = false): { landmark: LandmarkId | null; zone: ZoneId | null } {
    const zoom = this.cameras.main.zoom;
    let landmark: LandmarkId | null = null;
    // A fingertip is wider than a cursor, so a landmark's marker can be touched from a little further out.
    const best = (finger ? 30 : 26) / zoom;
    for (const id of Object.keys(LANDMARKS) as LandmarkId[]) {
      const l = LANDMARKS[id];
      if (l.kind === 'zone') continue;
      const building = BUILDINGS.find((b) => b.id === id);
      const reach = building ? Math.max(best, building.width / 2) : best;
      const d = dist(l.pos, pos);
      if (d < reach && (landmark === null || d < dist(LANDMARKS[landmark].pos, pos))) landmark = id;
    }
    // A landmark name that stands off on a leader line is part of its landmark.
    if (!landmark && screen && this.app.view === 'ops') {
      for (const box of this.labelBoxes) {
        if (!box.leader || !(box.id in LANDMARKS)) continue;
        if (screen.x >= box.x && screen.x <= box.x + box.w && screen.y >= box.y && screen.y <= box.y + box.h) landmark = box.id as LandmarkId;
      }
    }
    const zone = zoneAt(pos)?.id ?? null;
    // With the whole resort on a phone, a fingertip's reach around a marker covers a good part of the zone beside it.
    // A touch nearer the zone's own name than the marker is meant for the zone.
    if (finger && landmark && zone && !BUILDINGS.some((b) => b.id === landmark)) {
      const name = LANDMARKS[zone as LandmarkId];
      if (name && dist(name.pos, pos) < dist(LANDMARKS[landmark].pos, pos)) landmark = null;
    }
    return { landmark, zone };
  }

  worldToScreen(world: Vec): Vec {
    const cam = this.cameras.main;
    return { x: (world.x - cam.midPoint.x) * cam.zoom + cam.width / 2, y: (world.y - cam.midPoint.y) * cam.zoom + cam.height / 2 };
  }

  // --- frame -----------------------------------------------------------------

  update(_time: number, delta: number): void {
    const dt = Math.min(delta, 100) / 1000;
    const app = this.app;
    app.frame(dt);
    if (app.generation !== this.generation) this.onRestart();
    const s = app.sim.state;

    const simDt = Math.max(0, s.clock.shift - this.lastShift);
    this.lastShift = s.clock.shift;
    const frozen = s.paused;
    if (frozen) this.tweens.pauseAll();
    else this.tweens.resumeAll();
    if (!frozen) this.animT += dt;
    if (s.liftRunning) this.chairPhase = (this.chairPhase + simDt * 0.012) % 1;

    if (app.zoomSteps !== 0) {
      this.zoomOps(Math.pow(1.35, app.zoomSteps), null);
      app.zoomSteps = 0;
    }
    if (app.fitRequests !== this.fitSeen) {
      this.fitSeen = app.fitRequests;
      this.refitting = this.opsAdjusted;
      this.reveal = null;
    }
    this.revealSelection(dt);
    this.updateCamera(dt, s);
    this.syncDetail();
    this.syncActors(s);
    this.syncRiders(s, frozen ? 0 : dt);
    this.syncScenery(s);
    this.drawDecals(s);
    this.drawTrails(s);
    this.drawOps(s);
    this.syncTour(s, frozen ? 0 : dt);
    this.updateLabels(s);
    this.updateWeather(s, frozen ? 0 : dt);
  }

  private fieldZoom(): number {
    return clamp(Math.min(this.scale.width, this.scale.height * 1.3) / 780, 0.62, 1.3);
  }

  private updateCamera(dt: number, s: MissionState): void {
    const app = this.app;
    const cam = this.cameras.main;
    const target = app.view === 'ops' ? 1 : 0;
    if (app.settings.reducedMotion) this.blend = target;
    else this.blend = target > this.blend ? Math.min(target, this.blend + dt * 3.4) : Math.max(target, this.blend - dt * 3.4);
    const e = this.blend * this.blend * (3 - 2 * this.blend);

    const fit = this.fitZoom();
    if (this.refitting) {
      // Fit Resort: ease back to the whole mountain, then hand over to the fitted view.
      const home = WorldScene.fitCenter();
      const k = app.settings.reducedMotion ? 1 : 1 - Math.exp(-dt * 11);
      this.opsZoom = Math.exp(Math.log(this.opsZoom) + (Math.log(fit) - Math.log(this.opsZoom)) * k);
      this.opsCenter = { x: this.opsCenter.x + (home.x - this.opsCenter.x) * k, y: this.opsCenter.y + (home.y - this.opsCenter.y) * k };
      if (Math.abs(this.opsZoom / fit - 1) < 0.004 && dist(this.opsCenter, home) * fit < 0.6) {
        this.refitting = false;
        this.opsAdjusted = false;
      }
    }
    if (!this.opsAdjusted) {
      this.opsZoom = fit;
      this.opsCenter = WorldScene.fitCenter();
    }
    this.opsZoom = Math.max(this.opsZoom, fit);
    const fz = this.fieldZoom();
    const zoom = Math.exp(Math.log(fz) * (1 - e) + Math.log(this.opsZoom) * e);

    const halfW = cam.width / 2 / fz;
    const halfH = cam.height / 2 / fz;
    const p = s.player.pos;
    let fx: number;
    let fy: number;
    const c = app.clear;
    if (app.touch && app.layout !== 'wide' && c.r - c.l >= 40 && c.b - c.t >= 40) {
      // Thumb controls: the patroller stands in the middle of the snow that is actually showing, between the
      // objective strip and the thumbs, and the camera may run past the edge of the world by as much as they cover.
      const half = { x: (c.r - c.l) / 2 / fz, y: (c.b - c.t) / 2 / fz };
      const look = s.tour && s.phase !== 'incident' ? this.groupLook(dt, s, half) : this.moxieLook(dt, s, half);
      const cx = p.x + look.x + (cam.width / 2 - (c.l + c.r) / 2) / fz;
      const cy = p.y + look.y + (cam.height / 2 - (c.t + c.b) / 2) / fz;
      fx = clamp(cx, Math.min(halfW - c.l / fz, WORLD.width / 2), Math.max(WORLD.width - halfW + (cam.width - c.r) / fz, WORLD.width / 2));
      fy = clamp(cy, Math.min(halfH - c.t / fz, WORLD.height / 2), Math.max(WORLD.height - halfH + (cam.height - c.b) / fz, WORLD.height / 2));
    } else {
      // The HUD covers the top and bottom of the screen, so the camera may run that far past the
      // edge of the world. Otherwise the patroller ends up underneath the ability bar at the base.
      const narrow = cam.width < 720;
      const over = { top: (narrow ? 190 : 90) / fz, bottom: (narrow ? 210 : 150) / fz };
      // On a tour the camera leans back toward the group, so the people following are in the picture with the Lead.
      const room = { x: Math.max(0, halfW - app.insets.left / fz - 80), y: Math.max(0, halfH - over.top - 60) };
      const lean = !s.tour ? (this.look = { x: 0, y: 0 }) : s.phase !== 'incident' ? this.groupLook(dt, s, room) : this.alertLook(dt, s, room);
      fx = WORLD.width > halfW * 2 ? clamp(p.x + lean.x, halfW, WORLD.width - halfW) : WORLD.width / 2;
      fy = WORLD.height > halfH * 2 ? clamp(p.y + lean.y, halfH - over.top, WORLD.height - halfH + over.bottom) : WORLD.height / 2;
    }
    const shift = this.opsShift(this.opsZoom);
    const ox = this.opsCenter.x - shift.x;
    const oy = this.opsCenter.y - shift.y;

    cam.setZoom(zoom);
    cam.centerOn(fx + (ox - fx) * e, fy + (oy - fy) * e);
    app.camera = { zoom, x: cam.midPoint.x, y: cam.midPoint.y, blend: e };
    this.detail = smoothstep(DETAIL.from, DETAIL.to, zoom);
  }

  /**
   * While Moxie is out working, the camera leans toward her so the pattern she runs and the place she alerts
   * are on screen, clear of the thumbs. The patroller never leaves the clear part of the screen for it.
   * `half` is half the clear area, in world units.
   */
  private moxieLook(dt: number, s: MissionState, half: Vec): Vec {
    const m = s.moxie;
    let want = { x: 0, y: 0 };
    const working = s.phase === 'incident' && !s.patient && !m.aboard && (m.state === 'ranging' || m.state === 'clue' || m.state === 'interest' || m.state === 'alert');
    if (working) {
      const to = m.target && (m.state === 'ranging' || m.state === 'clue') ? m.target : m.pos;
      // Halfway puts the two of them the same distance from the middle. The margin keeps the patroller off the edge.
      const reach = { x: Math.max(0, half.x - 70 / this.fieldZoom()), y: Math.max(0, half.y - 70 / this.fieldZoom()) };
      want = { x: clamp((to.x - s.player.pos.x) / 2, -reach.x, reach.x), y: clamp((to.y - s.player.pos.y) / 2, -reach.y, reach.y) };
    }
    const k = 1 - Math.exp(-dt * 3.2);
    this.look = { x: this.look.x + (want.x - this.look.x) * k, y: this.look.y + (want.y - this.look.y) * k };
    return this.look;
  }

  /**
   * While Moxie is alerting that the group is not whole, the camera leans toward her so the Lead sees her break
   * from the back of the group. Then it settles back on the Lead, who has a search to run.
   */
  private alertLook(dt: number, s: MissionState, half: Vec): Vec {
    const m = s.moxie;
    let want = { x: 0, y: 0 };
    if (tourAlerting(s) && !m.aboard) {
      const reach = { x: half.x * 0.7, y: half.y * 0.7 };
      want = { x: clamp((m.pos.x - s.player.pos.x) / 2, -reach.x, reach.x), y: clamp((m.pos.y - s.player.pos.y) / 2, -reach.y, reach.y) };
    }
    const k = this.app.settings.reducedMotion ? 1 : 1 - Math.exp(-dt * 2.4);
    this.look = { x: this.look.x + (want.x - this.look.x) * k, y: this.look.y + (want.y - this.look.y) * k };
    return this.look;
  }

  /**
   * On a tour the camera leans from the Lead toward the middle of the group behind, so the guests dropping in and
   * the dog at the back are on screen. The Lead never leaves the clear part of the screen for it.
   */
  private groupLook(dt: number, s: MissionState, half: Vec): Vec {
    const t = s.tour;
    let want = { x: 0, y: 0 };
    if (t && (s.phase === 'muster' || s.phase === 'tour')) {
      let n = 0;
      let cx = 0;
      let cy = 0;
      t.guests.forEach((g, i) => {
        const gs = s.guests[i];
        if (g.status !== 'with-group' || !gs || gs.state === 'away' || dist(gs.pos, s.player.pos) > 420) return;
        cx += gs.pos.x;
        cy += gs.pos.y;
        n++;
      });
      if (n > 0) {
        const reach = { x: half.x * 0.5, y: half.y * 0.5 };
        want = { x: clamp((cx / n - s.player.pos.x) * 0.5, -reach.x, reach.x), y: clamp((cy / n - s.player.pos.y) * 0.5, -reach.y, reach.y) };
      }
    }
    const k = this.app.settings.reducedMotion ? 1 : 1 - Math.exp(-dt * 2.4);
    this.look = { x: this.look.x + (want.x - this.look.x) * k, y: this.look.y + (want.y - this.look.y) * k };
    return this.look;
  }

  /**
   * Cross-fade between the overview painting, where trees are forest masses, and the placed detail.
   * Landmark buildings and Tower Three grow a little on the overview so they can be picked out at a glance.
   */
  private syncDetail(): void {
    const detail = this.detail;
    if (Math.abs(detail - this.detailShown) > 0.004 || (detail === 0) !== (this.detailShown === 0) || (detail === 1) !== (this.detailShown === 1)) {
      this.detailShown = detail;
      const visible = detail > 0.01;
      this.overview.setAlpha(1 - detail).setVisible(detail < 0.99);
      for (const img of this.fine) img.setAlpha(detail).setVisible(visible);
      this.cable.setAlpha(detail).setVisible(visible);
      this.ropes.setAlpha(detail).setVisible(visible);
    }
    const zoom = this.cameras.main.zoom;
    for (const item of this.standouts) item.img.setScale(clamp(DETAIL.from / zoom, 1, item.max) / SUPERSAMPLE);
  }

  /** Figures and markers grow as the camera pulls back so they stay readable on the map. */
  private actorScale(): number {
    return clamp(0.36 / this.cameras.main.zoom, 1, 3.6);
  }

  private place(img: Img, pos: Vec, scale: number, flip = false, lift = 0): void {
    img.setPosition(pos.x, pos.y - lift);
    img.setScale((flip ? -scale : scale) / SUPERSAMPLE, scale / SUPERSAMPLE);
    img.setDepth(pos.y);
  }

  private syncActors(s: MissionState): void {
    const k = this.actorScale();
    const step = Math.floor(this.animT * 7) % 2;
    const p = s.player;
    const f = this.facingX;

    if (Math.abs(p.facing.x) > 0.25) f.player = p.facing.x > 0 ? 1 : -1;
    const back = p.facing.y < -0.45;
    const digging = !!s.search.strike && !s.patient && dist(p.pos, s.search.strike) < 50 && s.search.digProgress > 0;
    if (p.mode === 'snowmobile') {
      this.setFrame(this.player, 'snowmobile-ridden');
      this.place(this.player, p.pos, k, f.player < 0, p.moving ? Math.sin(this.animT * 30) * 0.8 : 0);
    } else if (p.mode === 'ski') {
      this.setFrame(this.player, `skier-lead-${p.facing.y < -0.4 ? 'b' : 'f'}`);
      this.place(this.player, p.pos, k);
    } else {
      const frame = p.channel || digging ? 'lead-kneel' : `lead-${back ? 'b' : 'f'}-${p.moving ? step : 0}`;
      this.setFrame(this.player, frame);
      this.place(this.player, p.pos, k, f.player < 0);
    }
    if (p.mode !== 'ski') this.player.setRotation(0);
    this.player.setVisible(p.mode !== 'snowcat');
    this.playerShadow.setVisible(p.mode !== 'snowcat').setPosition(p.pos.x + 4, p.pos.y + 1).setScale((p.mode === 'snowmobile' ? 1.5 : 0.8) * k * 0.5);

    if (Math.abs(s.snowmobile.facing.x) > 0.25) f.snowmobile = s.snowmobile.facing.x > 0 ? 1 : -1;
    // A tour starts at the top of the lift on skis: the snowmobile stays in the shed. The one out on a tour is
    // Tomas's, standing where its tracks ran out while he goes on from there on foot.
    const parked = s.tour?.parkedSled ?? null;
    this.snowmobile.setVisible(parked ? s.phase !== 'debrief' : p.mode !== 'snowmobile' && !s.tour);
    this.place(this.snowmobile, parked ? parked.pos : s.snowmobile.pos, k, parked ? false : f.snowmobile < 0);

    // Moxie
    const m = s.moxie;
    if (Math.abs(m.facing.x) > 0.2) f.moxie = m.facing.x > 0 ? 1 : -1;
    let dogFrame = 'moxie-stand';
    let bubble: string | null = null;
    const barking = m.barkAge < 0.55;
    if (m.state === 'alert') {
      dogFrame = barking ? 'moxie-bark' : `moxie-dig-${Math.floor(this.animT * 9) % 2}`;
      bubble = 'bubble-alert';
    } else if (m.state === 'clue') {
      dogFrame = m.moving ? `moxie-sniff-${step}` : 'moxie-sniff-0';
      bubble = 'bubble-clue';
    } else if (m.state === 'interest') {
      dogFrame = barking ? 'moxie-bark' : `moxie-sniff-${Math.floor(this.animT * 3) % 2}`;
      bubble = 'bubble-nose';
    } else if (m.moving) {
      dogFrame = `moxie-run-${Math.floor(this.animT * 11) % 2}`;
    } else if (m.state === 'recovering') {
      dogFrame = 'moxie-sit';
      bubble = 'bubble-rest';
    }
    this.setFrame(this.moxie, dogFrame);
    this.place(this.moxie, m.pos, k, f.moxie < 0);
    this.moxie.setVisible(!m.aboard);
    // On a tour her alert is leaving the back of the group. It stays over her head until the Lead has answered it.
    const tourAlert = tourAlerting(s);
    if (tourAlert && !bubble) bubble = 'bubble-alert';
    this.moxieBubble.setVisible(!!bubble && !m.aboard);
    if (bubble) {
      this.setFrame(this.moxieBubble, bubble);
      const bob = this.app.settings.reducedMotion ? 0 : Math.sin(this.animT * 5) * 2;
      this.moxieBubble.setPosition(m.pos.x, m.pos.y - 40 * k + bob).setScale(k / SUPERSAMPLE);
    }
    this.moxieBark.setVisible(!m.aboard && ((barking && (m.state === 'alert' || m.state === 'interest')) || this.app.now < this.barkUntil));
    this.moxieBark.setPosition(m.pos.x + f.moxie * 26 * k, m.pos.y - 26 * k).setScale(k / SUPERSAMPLE);

    // Her track while she works, so the pattern she ran stays readable.
    if (m.state === 'ranging' || m.state === 'clue') {
      const last = this.trail[this.trail.length - 1];
      if (!last || dist(last, m.pos) > 34) this.trail.push({ ...m.pos });
      if (this.trail.length > this.paws.length) this.trail.shift();
    } else if (m.state === 'heel' && this.trail.length && s.patient) {
      this.trail = [];
    }
    this.paws.forEach((paw, i) => {
      const t = this.trail[i];
      paw.setVisible(!!t);
      if (t) paw.setPosition(t.x, t.y).setAlpha(0.35 + 0.65 * (i / Math.max(1, this.trail.length)));
    });

    // Tomas
    const t = s.tomas;
    if (Math.abs(t.facing.x) > 0.25) f.tomas = t.facing.x > 0 ? 1 : -1;
    // Pulling the sled out by hand, he is on foot with the rope over his shoulder: the snowmobile is where he left it.
    const hauling = t.state === 'transport' && !!s.tour?.transport?.hauling;
    const riding = !hauling && (t.state === 'traveling' || t.state === 'responding' || t.state === 'transport');
    const working = t.state === 'rechecking' || (t.state === 'on-scene' && !!s.search.strike && !s.patient && dist(t.pos, s.search.strike) < 80);
    this.setFrame(this.tomas, riding ? 'snowmobile-tomas' : working ? 'tomas-kneel' : `tomas-f-${hauling || (t.state === 'on-scene' && dist(t.pos, s.search.strike ?? s.player.pos) > 64) ? step : 0}`);
    this.place(this.tomas, t.pos, k, f.tomas < 0);

    // Snowcat
    const cat = s.cat;
    if (Math.abs(cat.facing.x) > 0.25) f.cat = cat.facing.x > 0 ? 1 : -1;
    this.setFrame(this.cat, cat.state === 'driven' || cat.state === 'enroute' ? 'snowcat-lit' : 'snowcat');
    const rumble = (cat.state === 'enroute' || (cat.state === 'driven' && p.moving)) && !this.app.settings.reducedMotion ? Math.sin(this.animT * 26) * 0.9 : 0;
    this.place(this.cat, cat.pos, Math.min(k, 2.6), f.cat < 0, rumble);

    // Helicopter
    const h = s.heli;
    const flying = h.state === 'inbound' || h.state === 'landed' || h.state === 'departing';
    this.heli.setVisible(flying);
    this.rotor.setVisible(flying);
    this.heliShadow.setVisible(flying);
    if (flying) {
      const lift = h.altitude * 460;
      const hk = Math.min(k, 2.4);
      this.place(this.heli, h.pos, hk, false, lift);
      this.heli.setDepth(DEPTH.cable + 20);
      this.setFrame(this.rotor, `rotor-${Math.floor(this.animT * 18) % 2}`);
      this.rotor.setPosition(h.pos.x + 21 * hk, h.pos.y - lift - 84 * hk).setScale(hk / SUPERSAMPLE).setDepth(DEPTH.cable + 21);
      this.heliShadow.setPosition(h.pos.x + 30, h.pos.y + 6).setScale(hk * (2.2 - h.altitude * 0.9) * 0.5).setAlpha(1 - h.altitude * 0.6);
    }

    // Drone: on its pad at the Patrol Hut, or wherever the one flight in the shared state has it.
    const d = s.drone.pos;
    const alt = s.drone.altitude;
    const dk = Math.min(k, 2.6);
    const hover = alt > 0 && !this.app.settings.reducedMotion ? Math.sin(this.animT * 6) * 3 * alt : 0;
    this.drone
      .setPosition(d.x, d.y - (6 + alt * 90) * Math.min(dk, 1.6) + hover)
      .setScale(dk / SUPERSAMPLE)
      .setDepth(alt > 0.02 ? DEPTH.cable + 10 : d.y + 2);
    this.droneShadow
      .setPosition(d.x + 12 * alt, d.y + 2)
      .setScale(0.45 * dk * (1 - 0.3 * alt))
      .setAlpha(0.85 - 0.35 * alt);

    // Patient
    const patient = s.patient;
    this.patient.setVisible(!!patient && patient.carrier === 'snow');
    this.sled.setVisible(!!patient && patient.carrier === 'sled');
    if (patient?.carrier === 'snow') this.place(this.patient, patient.pos, k);
    if (patient?.carrier === 'sled') this.place(this.sled, patient.pos, k, f.player < 0);

    // Everyone already dug out and stabilised waits where they were found, sheltered, for the follow-up team.
    this.sheltered.forEach((img, i) => {
      const person = s.people[i];
      const show = !!person && person.status === 'rescued' && !!person.pos && patient?.personId !== person.id;
      img.setVisible(show);
      if (show && person.pos) this.place(img, person.pos, k);
    });

    // Markers
    const wp = s.waypoint;
    this.waypointFlag.setVisible(!!wp);
    if (wp) this.place(this.waypointFlag, wp.pos, k);
    this.markPin.setVisible(!!s.mark);
    if (s.mark) {
      const a = ZONES[s.mark].anchor;
      this.place(this.markPin, { x: a.x, y: a.y - 46 }, k);
    }
    const incident = s.incident;
    const searching = !!incident && !s.patient;
    this.lastKnown.setVisible(searching);
    if (incident) this.lastKnown.setPosition(incident.lastKnown.x, incident.lastKnown.y).setScale(k / SUPERSAMPLE);
    this.strikeFlag.setVisible(!!s.search.strike && !s.patient);
    if (s.search.strike) this.place(this.strikeFlag, { x: s.search.strike.x + 26, y: s.search.strike.y - 8 }, k);

    const clues: { pos: Vec; id: number }[] = [
      ...s.search.markers.filter((mk) => mk.kind === 'clue-found').map((mk) => ({ pos: mk.center, id: mk.id })),
      ...s.search.spottedClues.filter((c) => !c.investigated).map((c) => ({ pos: c.pos, id: c.id })),
    ];
    this.clueSprites.forEach((img, i) => {
      const c = clues[i];
      img.setVisible(!!c && !s.patient);
      if (c) this.place(img, c.pos, Math.min(k, 2.2));
    });

    // On the map, the crew and the marks the player set read above trails and zone outlines.
    const onMap = this.app.camera.blend > 0.5;
    this.lastKnown.setDepth(onMap ? DEPTH.marker : DEPTH.rope + 2);
    if (onMap) {
      for (const img of [this.snowmobile, this.cat, this.tomas, this.moxie, this.sled, this.tourSled, this.patient, ...this.sheltered, this.strikeFlag, this.markPin, this.waypointFlag, this.player]) {
        img.setDepth(DEPTH.marker + 1 + img.y / 10000);
      }
    }
  }

  // --- riders ------------------------------------------------------------------

  /**
   * Skiers and snowboarders. Each is a body over what they ride: the skis or the board turn to the
   * rider's heading on the snow, the body leans the way the sim says the turn is going, and the
   * track and the spray come from the same path. Nothing here decides where a rider goes.
   */
  private syncRiders(s: MissionState, dt: number): void {
    const zoom = this.cameras.main.zoom;
    const gk = clamp(0.2 / zoom, 1, 2) * 0.92;
    const budget = this.app.touch ? TRACKS.touch : TRACKS.desktop;
    const still = this.app.settings.reducedMotion;
    const view = this.cameras.main.worldView;
    const close = this.detail > 0.3;

    s.guests.forEach((g, i) => {
      const rider = this.guests[i];
      if (!rider) return;
      // Tour guests have an outfit each. The lift-line guests share the first four.
      const variant = g.outfit !== undefined ? g.outfit % 10 : g.variant % 4;
      const board = g.kind === 'board';
      const away = g.state === 'away';
      rider.body.setVisible(!away);
      rider.gear.setVisible(!away);
      if (away) {
        rider.chair.setVisible(false);
        this.breakTrack(rider);
        rider.edge = g.edge;
        return;
      }
      this.setFrame(rider.gear, board ? `deck-${variant}` : 'skis');
      rider.chair.setVisible(g.state === 'lift');
      if (g.state !== 'skiing') this.breakTrack(rider);

      if (g.state === 'lift') {
        const lift = this.cableLift(g.pos.y);
        rider.chair.setPosition(g.pos.x - 27, g.pos.y - lift).setDepth(g.pos.y + 1);
        this.setFrame(rider.body, `guest-${variant}-sit`);
        rider.body.setPosition(g.pos.x - 29, g.pos.y - lift + 62).setScale(0.82 / SUPERSAMPLE).setRotation(0).setDepth(g.pos.y + 2);
        // Skis or board hang under the boots on the way up.
        rider.gear.setPosition(g.pos.x - 21, g.pos.y - lift + 63).setScale(0.74 / SUPERSAMPLE).setRotation(board ? 0.5 : 0.22).setDepth(g.pos.y + 3);
        rider.edge = g.edge;
        return;
      }
      if (g.state === 'shaken') {
        this.setFrame(rider.body, `guest-${variant}-sit`);
        this.place(rider.body, g.pos, gk);
        rider.body.setRotation(0);
        rider.gear.setPosition(g.pos.x + 16 * gk, g.pos.y + 3).setScale(gk / SUPERSAMPLE).setRotation(0.5).setDepth(g.pos.y - 0.5);
        rider.edge = g.edge;
        return;
      }

      const fx = g.facing.x;
      const fy = g.facing.y;
      // Which way the lean points on screen: a rider coming down the screen leaning to their right tips screen-left.
      const leanX = -fy * g.lean;
      let frame: string;
      let flip = false;
      if (!board) {
        frame = `skier-${variant}-${fy < -0.4 ? 'b' : 'f'}`;
      } else {
        // Regular riders stand chest to the right of their line, goofy riders to the left.
        const chest = g.id % 3 === 0 ? -1 : 1;
        const chestX = -fy * chest;
        const chestY = fx * chest;
        rider.side = Math.abs(chestX) > (rider.side ? 0.42 : 0.58);
        if (rider.side) {
          // Over the toes when the lean is toward the chest. Held through the flat of the edge change.
          if (Math.abs(g.lean) > 0.14) rider.toe = g.lean * chest > 0;
          frame = `boarder-${variant}-${rider.toe ? 'toe' : 'heel'}`;
          flip = chestX < 0;
        } else {
          frame = `boarder-${variant}-${chestY > 0 ? 'f' : 'b'}`;
        }
      }
      this.setFrame(rider.body, frame);
      this.place(rider.body, g.pos, gk, flip);
      rider.body.setRotation(clamp(leanX, -1, 1) * RIDER_TILT);
      rider.gear
        .setPosition(g.pos.x, g.pos.y)
        .setScale(gk / SUPERSAMPLE)
        .setRotation(Math.atan2(fy, fx))
        .setDepth(g.pos.y - 0.5);

      if (g.state !== 'skiing') {
        rider.edge = g.edge;
        return;
      }
      this.layTrack(rider, g, budget.spacing, budget.points);
      if (rider.edge < 0) rider.edge = g.edge;
      if (g.edge !== rider.edge) {
        rider.edge = g.edge;
        const onScreen = g.pos.x > view.x - 40 && g.pos.x < view.right + 40 && g.pos.y > view.y - 40 && g.pos.y < view.bottom + 40;
        // Steep and confined, the snow comes off the edge in sheets: more of it, thrown further.
        const deep = this.deepSnow(g.pos);
        if (close && onScreen && !still && dt > 0) this.throwSnow(g, budget.perBite + (board ? 1 : 0) + (deep ? (this.app.touch ? 1 : 2) : 0), budget.spray, deep);
      }
    });

    for (let i = s.guests.length; i < this.guests.length; i++) {
      const rider = this.guests[i];
      rider.body.setVisible(false);
      rider.gear.setVisible(false);
      rider.chair.setVisible(false);
    }
    this.syncLeadSkis(s, dt, gk, budget, close && !still);
    this.syncMoxieSnow(s, dt, budget.spray, close && !still);
    this.syncDrift(s, dt, close && !still);

    this.stepSpray(dt);
    this.drawTracks(s, budget.life);
  }

  /** The Lead's skis, lean, track and spray on a tour, from the same path the guests follow. */
  private syncLeadSkis(s: MissionState, dt: number, gk: number, budget: { spacing: number; points: number; perBite: number; spray: number }, spray: boolean): void {
    const p = s.player;
    const rider = this.leadRider;
    const skiing = p.mode === 'ski';
    this.leadSkis.setVisible(skiing);
    if (!skiing) {
      this.breakTrack(rider);
      this.leadLean = 0;
      return;
    }
    const heading = Math.atan2(p.facing.y, p.facing.x);
    let turn = heading - this.leadHeading;
    if (turn > Math.PI) turn -= Math.PI * 2;
    if (turn < -Math.PI) turn += Math.PI * 2;
    this.leadHeading = heading;
    // Lean into the turn: how fast the heading is swinging, eased so a tap on a key does not twitch the figure.
    const want = p.moving && dt > 0 ? clamp((turn / dt) * 0.42, -0.85, 0.85) : 0;
    const before = this.leadLean;
    this.leadLean += (want - this.leadLean) * (dt > 0 ? 1 - Math.exp(-dt * 7) : 0);
    const k = this.actorScale();
    this.player.setRotation(clamp(-p.facing.y * this.leadLean, -1, 1) * RIDER_TILT);
    this.leadSkis
      .setPosition(p.pos.x, p.pos.y)
      .setScale(Math.max(k, gk) / SUPERSAMPLE)
      .setRotation(heading)
      .setDepth(this.player.depth - 0.0001);
    if (!p.moving || s.phase === 'muster') {
      this.breakTrack(rider);
      return;
    }
    const pseudo: GuestState = { id: 99, pos: p.pos, state: 'skiing', variant: 0, facing: p.facing, kind: 'ski', lean: this.leadLean, carve: 0, edge: rider.edge };
    this.layTrack(rider, pseudo, budget.spacing, budget.points);
    if (Math.sign(before) !== Math.sign(this.leadLean) && Math.abs(this.leadLean) > 0.12 && spray && dt > 0) {
      rider.edge++;
      const deep = this.deepSnow(p.pos);
      this.throwSnow({ ...pseudo, edge: rider.edge }, budget.perBite + (deep ? (this.app.touch ? 1 : 2) : 0), budget.spray, deep);
    }
  }

  /** Inside Hourglass Gully: the steep, confined pitch where a turn throws the most snow. */
  private deepSnow(pos: Vec): boolean {
    return pos.x < GULLY_BOUNDS.maxX && pos.y > GULLY_BOUNDS.minY && pos.y < GULLY_BOUNDS.maxY && pointInPolygon(pos, ZONES.hourglass.polygon);
  }

  /** On a tour that leaves the groomed mountain Moxie wades: a puff of snow every few strides, from the same small pool as the riders' spray. */
  private syncMoxieSnow(s: MissionState, dt: number, cap: number, on: boolean): void {
    const m = s.moxie;
    const wading = on && dt > 0 && !!this.app.tour?.tourDef.backcountry.length && (s.phase === 'tour' || s.phase === 'incident') && m.moving && !m.aboard;
    if (!wading) {
      this.moxieWade = null;
      return;
    }
    if (this.moxieWade && dist(this.moxieWade, m.pos) < MOXIE_WADE) return;
    const first = this.moxieWade === null;
    this.moxieWade = { ...m.pos };
    if (first) return;
    const view = this.cameras.main.worldView;
    if (m.pos.x < view.x - 40 || m.pos.x > view.right + 40 || m.pos.y < view.y - 40 || m.pos.y > view.bottom + 40) return;
    const stride = Math.round((m.pos.x + m.pos.y) / MOXIE_WADE);
    const facing = Math.hypot(m.facing.x, m.facing.y) > 0.1 ? m.facing : { x: 0, y: 1 };
    this.throwSnow({ id: 98, pos: m.pos, state: 'skiing', variant: 0, facing, kind: 'ski', lean: stride % 2 ? 0.4 : -0.4, carve: 0, edge: stride }, this.deepSnow(m.pos) ? 2 : 1, cap, false);
  }

  /** A cheap repeatable roll for where the next streak of spindrift starts. Decoration only: nothing in the game reads it. */
  /** For the browser checks: counts only. */
  effectInfo(): { drift: number; driftStray: number; spray: number; sledParked: boolean } {
    const live = this.drift.filter((d) => d.life > 0);
    const stray = live.filter((d) => {
      const floor = gullyFloor(d.img.y);
      return d.img.y < GULLY_BOUNDS.minY - 60 || d.img.y > GULLY_BOUNDS.maxY + 60 || Math.abs(d.img.x - floor.x) > floor.half * 1.5;
    });
    return { drift: live.length, driftStray: stray.length, spray: this.spray.filter((p) => p.life > 0).length, sledParked: !!this.app.sim.state.tour?.parkedSled };
  }

  private roll(): number {
    this.driftRoll = (Math.imul(this.driftRoll, 1664525) + 1013904223) >>> 0;
    return this.driftRoll / 4294967296;
  }

  /** Wind-blown snow streaming off the west wall of Hourglass Gully, wherever the gully is on screen. */
  private syncDrift(s: MissionState, dt: number, on: boolean): void {
    const view = this.cameras.main.worldView;
    const top = Math.max(view.y, GULLY_BOUNDS.minY);
    const bottom = Math.min(view.bottom, GULLY_BOUNDS.maxY);
    const blowing = on && dt > 0 && s.phase !== 'debrief' && !!this.app.tour?.tourDef.backcountry.includes('hourglass') && bottom - top > 60 && view.x < GULLY_BOUNDS.maxX && view.right > GULLY_BOUNDS.minX;
    const cap = this.app.touch ? DRIFT.touch : DRIFT.desktop;
    const wind = 0.75 + clamp(s.weather.windKmh / 60, 0, 1) * 0.6;
    this.drift.forEach((d, i) => {
      if (d.life > 0) {
        d.age += dt;
        const t = d.age / d.life;
        if (t >= 1 || !on) {
          d.life = 0;
          d.img.setVisible(false);
          return;
        }
        d.img
          .setPosition(d.img.x + d.vx * dt, d.img.y + d.vy * dt)
          .setScale((1.5 + t * 1.6) * d.size, 0.36 * d.size)
          .setAlpha(DRIFT.alpha * Math.sin(Math.PI * t));
        return;
      }
      // Idle streaks start a few at a time, so the gully never fills and empties in step.
      if (!blowing || i >= cap || this.roll() > dt * 1.6) return;
      const y = top + this.roll() * (bottom - top);
      const floor = gullyFloor(y);
      const from = floor.x - floor.half * (1.25 - this.roll() * 0.9);
      d.age = 0;
      d.size = 0.7 + this.roll() * 0.6;
      d.vx = (64 + this.roll() * 60) * wind;
      d.vy = 10 + this.roll() * 22;
      // A streak crosses the floor and dies at the far wall: the wind is funnelled by the gully, not loose on the mountain.
      d.life = Math.min(1.3 + this.roll() * 1.1, (floor.x + floor.half * DRIFT.reach - from) / d.vx);
      d.img
        .setPosition(from, y)
        .setRotation(Math.atan2(d.vy, d.vx))
        .setDepth(y + 2)
        .setAlpha(0)
        .setVisible(true);
    });
  }

  /** The rider left the snow (lift, queue, knocked down): the next track point starts a new line. */
  private breakTrack(rider: RiderView): void {
    rider.broken = true;
  }

  private layTrack(rider: RiderView, g: GuestState, spacing: number, cap: number): void {
    const track = rider.track;
    const last = track[track.length - 1];
    const gap = rider.broken || !last;
    const step = gap ? 0 : Math.hypot(g.pos.x - last.x, g.pos.y - last.y);
    if (!gap && step < spacing) return;
    rider.broken = false;
    // On a slow frame, or with the clock sped up, a rider covers several track points at once. The
    // stretch in between is filled in along the arc their heading describes, so a carve stays a
    // curve in the snow and never turns into a zigzag of straight chords.
    const extra = gap ? 0 : Math.min(8, Math.ceil(step / spacing) - 1);
    for (let i = 1; i <= extra; i++) {
      const t = i / (extra + 1);
      const h00 = 2 * t * t * t - 3 * t * t + 1;
      const h10 = t * t * t - 2 * t * t + t;
      const h01 = -2 * t * t * t + 3 * t * t;
      const h11 = t * t * t - t * t;
      // The heading at each end, as stored: the rider's right is (rx, ry), so forward is (ry, -rx).
      const x = h00 * last.x + h10 * step * last.ry + h01 * g.pos.x + h11 * step * g.facing.x;
      const y = h00 * last.y - h10 * step * last.rx + h01 * g.pos.y + h11 * step * g.facing.y;
      const rx = last.rx + (-g.facing.y - last.rx) * t;
      const ry = last.ry + (g.facing.x - last.ry) * t;
      const len = Math.hypot(rx, ry) || 1;
      track.push({ x, y, rx: rx / len, ry: ry / len, lean: last.lean + (g.lean - last.lean) * t, born: this.animT, gap: false });
    }
    track.push({ x: g.pos.x, y: g.pos.y, rx: -g.facing.y, ry: g.facing.x, lean: g.lean, born: this.animT, gap });
    while (track.length > cap) track.shift();
  }

  /** A short puff off the outside of the turn as the new edge bites. */
  private throwSnow(g: GuestState, count: number, cap: number, deep = false): void {
    const side = Math.sign(g.lean) || 1;
    const rx = -g.facing.y;
    const ry = g.facing.x;
    let made = 0;
    for (const drop of this.spray.slice(0, cap)) {
      if (made >= count) break;
      if (drop.life > 0) continue;
      const jitter = ((g.id * 7 + g.edge * 3 + made * 5) % 9) / 9 - 0.5;
      const reach = deep ? 1.3 : 1;
      drop.life = (0.42 + made * 0.07) * (deep ? 1.25 : 1);
      drop.age = 0;
      drop.size = (g.kind === 'board' ? 1 : 0.72) * (deep ? 1.35 : 1);
      // Snow leaves the edge away from the lean, and a little back along the track.
      drop.vx = (-rx * side * (54 + made * 14) - g.facing.x * 34 + jitter * 30) * reach;
      drop.vy = (-ry * side * (54 + made * 14) - g.facing.y * 34 - 22) * reach;
      drop.img
        .setPosition(g.pos.x - rx * side * 4, g.pos.y - ry * side * 4 - 2)
        .setDepth(g.pos.y + 1)
        .setVisible(true);
      made++;
    }
  }

  private stepSpray(dt: number): void {
    for (const drop of this.spray) {
      if (drop.life <= 0) continue;
      drop.age += dt;
      const t = drop.age / drop.life;
      if (t >= 1) {
        drop.life = 0;
        drop.img.setVisible(false);
        continue;
      }
      drop.img
        .setPosition(drop.img.x + drop.vx * dt, drop.img.y + drop.vy * dt)
        .setScale((0.22 + 0.5 * t) * drop.size)
        .setAlpha(0.9 * (1 - t));
    }
  }

  /**
   * Tracks, drawn from each rider's own path. Two narrow lines for a pair of skis. One broad band
   * for a board, with the trench of the working edge on whichever side the rider is leaning, so the
   * edge change shows in the snow. They fade with age and are only drawn up close.
   */
  private drawTracks(s: MissionState, life: number): void {
    const g = this.tracks;
    g.clear();
    const detail = this.detail;
    const riders = [...this.guests, this.leadRider];
    for (const rider of riders) {
      while (rider.track.length > 0 && this.animT - rider.track[0].born > life) rider.track.shift();
    }
    if (detail <= 0.01) return;
    const view = this.cameras.main.worldView;
    const seen = (p: TrackPoint): boolean => p.x > view.x - 30 && p.x < view.right + 30 && p.y > view.y - 30 && p.y < view.bottom + 30;
    riders.forEach((rider, i) => {
      const board = s.guests[i]?.kind === 'board';
      const track = rider.track;
      for (let k = 1; k < track.length; k++) {
        const a = track[k - 1];
        const b = track[k];
        if (b.gap || (!seen(a) && !seen(b))) continue;
        // Four steps of fade is plenty, and keeps the line styles few.
        const fade = Math.ceil(clamp(1 - (this.animT - b.born) / life, 0, 1) * 4) / 4;
        if (fade <= 0) continue;
        const alpha = fade * detail;
        const edge = Math.min(1, Math.abs(b.lean) * 1.4);
        if (board) {
          g.lineStyle(10, 0x9db6e0, 0.55 * alpha);
          g.lineBetween(a.x, a.y, b.x, b.y);
          if (edge > 0.15) {
            const side = Math.sign(b.lean) * 4.6;
            g.lineStyle(1.4 + 1.6 * edge, 0x6f8fc8, 0.8 * alpha * edge);
            g.lineBetween(a.x + a.rx * side, a.y + a.ry * side, b.x + b.rx * side, b.y + b.ry * side);
          }
        } else {
          g.lineStyle(1.5 + 1.1 * edge, 0x7f9fd4, 0.72 * alpha);
          for (const side of [-5, 5]) g.lineBetween(a.x + a.rx * side, a.y + a.ry * side, b.x + b.rx * side, b.y + b.ry * side);
        }
      }
    });
  }

  /** Height of the cable above the ground at a given point up the lift line. */
  private cableLift(y: number): number {
    const t = clamp((LIFT.base.y - y) / (LIFT.base.y - LIFT.top.y), 0, 1);
    const edge = Math.min(t, 1 - t) * 6;
    return 96 + (CABLE_HEIGHT - 96) * clamp(edge, 0, 1) - 4;
  }

  private syncScenery(s: MissionState): void {
    // Empty chairs coming back down the far cable.
    this.chairs.forEach((chair, i) => {
      const u = (i / this.chairs.length + this.chairPhase) % 1;
      const x = LIFT.top.x + (LIFT.base.x - LIFT.top.x) * u + 27;
      const y = LIFT.top.y + (LIFT.base.y - LIFT.top.y) * u;
      chair.setPosition(x, y - this.cableLift(y)).setDepth(y + 1);
    });

    for (const item of this.fences) {
      const visible = ZONES[item.zone].kind === 'boundary' || s.zones[item.zone].status !== 'open';
      item.img.setVisible(visible && this.detail > 0.01);
    }
    const signature = (Object.keys(ZONES) as ZoneId[]).map((id) => s.zones[id].status).join('|');
    if (signature !== this.ropeSignature) {
      this.ropeSignature = signature;
      this.ropes.clear();
      for (const id of Object.keys(ZONES) as ZoneId[]) {
        const boundary = ZONES[id].kind === 'boundary';
        if (!boundary && s.zones[id].status === 'open') continue;
        const line = (this.fenceLines.get(id) as Vec[]).map((p) => ({ x: p.x, y: p.y - 22 }));
        this.ropes.lineStyle(5, hex(PAL.ink), 0.55);
        this.ropes.strokePoints(line, false);
        this.ropes.lineStyle(2.5, boundary ? hex(PAL.amber) : 0xff6a3d, 1);
        this.ropes.strokePoints(line, false);
        for (const flag of samplePath(line, 32, 16)) {
          this.ropes.fillStyle(boundary ? hex(PAL.amber) : 0xff6a3d, 1);
          this.ropes.fillTriangle(flag.pos.x - 5, flag.pos.y, flag.pos.x + 5, flag.pos.y, flag.pos.x, flag.pos.y + 9);
        }
      }
    }

    for (const chunk of this.chunks) {
      const debris = s.debris.find((d) => d.zoneId === chunk.zone);
      chunk.img.setVisible(!!debris && debris.coverage > 0.08 + chunk.order * 0.9);
    }

    // Powder cloud at the front of each running slide.
    let used = 0;
    for (const slide of s.slides) {
      const path = ZONES[slide.zoneId].flowPath;
      const front = pointAlong(path, slide.progress * polylineLength(path));
      for (let i = 0; i < 12 && used < this.puffs.length; i++) {
        const puff = this.puffs[used++];
        const a = i * 2.4 + slide.id;
        const spread = 60 + 110 * slide.progress;
        const wobble = Math.sin(slide.progress * 14 + i) * 18;
        puff
          .setVisible(true)
          .setPosition(front.x + Math.cos(a) * spread * (0.4 + (i % 4) * 0.2), front.y - 30 + Math.sin(a) * 34 + wobble - (i % 3) * 40)
          .setScale(2.2 + (i % 4) * 0.9 + slide.progress * 2)
          .setAlpha(0.85 - (i % 4) * 0.12)
          .setDepth(front.y + 120);
      }
    }
    for (let i = used; i < this.puffs.length; i++) {
      if (!this.puffs[i].getData('burst')) this.puffs[i].setVisible(false);
    }
  }

  // --- drawing ---------------------------------------------------------------

  private dashedLine(g: Phaser.GameObjects.Graphics, pts: readonly Vec[], dash: number, gap: number): void {
    let draw = true;
    let left = dash;
    for (let i = 0; i < pts.length - 1; i++) {
      let a = pts[i];
      const b = pts[i + 1];
      let len = dist(a, b);
      while (len > 1e-6) {
        const stepLen = Math.min(left, len);
        const t = stepLen / len;
        const c = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        if (draw) g.lineBetween(a.x, a.y, c.x, c.y);
        a = c;
        len -= stepLen;
        left -= stepLen;
        if (left <= 1e-6) {
          draw = !draw;
          left = draw ? dash : gap;
        }
      }
    }
  }

  private dashedCircle(g: Phaser.GameObjects.Graphics, c: Vec, r: number, count: number, spin = 0): void {
    const stepAngle = (Math.PI * 2) / count;
    for (let i = 0; i < count; i++) {
      g.beginPath();
      g.arc(c.x, c.y, r, spin + i * stepAngle, spin + i * stepAngle + stepAngle * 0.6);
      g.strokePath();
    }
  }

  private drawDecals(s: MissionState): void {
    const g = this.decals;
    const zoom = this.cameras.main.zoom;
    const px = 1 / zoom;
    const spin = this.app.settings.reducedMotion ? 0 : this.animT * 0.35;
    g.clear();

    for (const debris of s.debris) {
      const pts = debris.polygon as Vec[];
      const a = clamp(debris.coverage * 1.4, 0, 1);
      g.fillStyle(0xcfdcf2, 0.92 * a);
      g.fillPoints(pts, true);
      g.lineStyle(Math.max(4, 2.5 * px), 0x5b78b0, 0.9 * a);
      g.strokePoints(pts, true);
      g.lineStyle(Math.max(2, 1.2 * px), 0xffffff, 0.8 * a);
      this.dashedLine(g, closed(pts), 26, 20);
    }

    for (const slide of s.slides) {
      const path = ZONES[slide.zoneId].flowPath;
      const total = polylineLength(path);
      const done: Vec[] = [];
      for (let d = 0; d <= slide.progress * total; d += 30) done.push(pointAlong(path, d));
      if (done.length > 1) {
        g.lineStyle(150, 0xffffff, 0.3);
        g.strokePoints(done, false);
        g.lineStyle(80, 0xeef4fd, 0.5);
        g.strokePoints(done, false);
      }
    }

    // Markings on the pads: the landing zone and the three control points. Up close only; the map draws its own symbols.
    if (this.detail > 0.01) {
      const lz = LANDMARKS['bench-lz'].pos;
      g.lineStyle(6, hex(PAL.amber), 0.9 * this.detail);
      g.strokeCircle(lz.x, lz.y, 70);
      g.lineStyle(9, hex(PAL.amber), 0.9 * this.detail);
      g.lineBetween(lz.x - 22, lz.y - 28, lz.x - 22, lz.y + 28);
      g.lineBetween(lz.x + 22, lz.y - 28, lz.x + 22, lz.y + 28);
      g.lineBetween(lz.x - 22, lz.y, lz.x + 22, lz.y);
      g.lineStyle(4, hex(PAL.amber), 0.85 * this.detail);
      for (const id of MANAGED_ZONE_IDS) this.dashedCircle(g, LANDMARKS[ZONES[id].controlPoint as LandmarkId].pos, 44, 12);
    }

    // Route being followed. On the map it is drawn above the trail network instead.
    const route = this.app.route;
    if (route.length > 0 && s.player.moveTarget && this.app.camera.blend <= 0.5) {
      g.lineStyle(Math.max(4, 3 * px), hex(PAL.amber), 0.85);
      this.dashedLine(g, [s.player.pos, s.player.moveTarget, ...route], 18 * Math.max(1, px * 0.5), 14 * Math.max(1, px * 0.5));
    }

    // Marked control points light up while control work is possible.
    if (s.phase === 'opening') {
      for (const id of MANAGED_ZONE_IDS) {
        const cp = LANDMARKS[ZONES[id].controlPoint as LandmarkId].pos;
        const near = dist(cp, s.player.pos) < TUNING.controlPointRange;
        g.lineStyle(Math.max(3, 2 * px), hex(PAL.amber), near ? 1 : 0.55);
        this.dashedCircle(g, cp, TUNING.controlPointRange, 18, spin);
      }
    }

    const wp = s.waypoint;
    if (wp) {
      g.lineStyle(Math.max(3, 2 * px), hex(PAL.amber), 0.9);
      g.strokeCircle(wp.pos.x, wp.pos.y, 20 * Math.max(1, px * 0.45));
      g.fillStyle(hex(PAL.amber), 0.2);
      g.fillCircle(wp.pos.x, wp.pos.y, 20 * Math.max(1, px * 0.45));
    }

    const incident = s.incident;
    if (incident && !s.patient) {
      const area = incident.searchArea;
      g.fillStyle(0xe5484d, 0.07);
      g.fillCircle(area.center.x, area.center.y, area.radius);
      g.lineStyle(Math.max(5, 3 * px), 0xe5484d, 0.95);
      this.dashedCircle(g, area.center, area.radius, 30, spin * 0.4);
      g.lineStyle(Math.max(2, 1.2 * px), 0xffffff, 0.9);
      this.dashedCircle(g, area.center, area.radius - Math.max(5, 3 * px), 30, spin * 0.4);
    }

    for (const marker of s.search.markers) {
      if (s.patient && marker.kind !== 'strike') continue;
      const c = marker.center;
      if (marker.kind === 'alert') {
        const pulse = this.app.settings.reducedMotion ? 0 : (Math.sin(this.animT * 4) + 1) * 0.5;
        g.fillStyle(0xe5484d, 0.14 + pulse * 0.06);
        g.fillCircle(c.x, c.y, marker.radius);
        g.lineStyle(Math.max(5, 3 * px), 0xe5484d, 1);
        g.strokeCircle(c.x, c.y, marker.radius);
        g.lineStyle(Math.max(2.5, 1.5 * px), 0xffffff, 1);
        this.dashedCircle(g, c, marker.radius + Math.max(7, 4 * px), 16, -spin);
      } else if (marker.kind === 'interest') {
        g.fillStyle(hex(PAL.amber), 0.16);
        g.fillCircle(c.x, c.y, marker.radius);
        g.lineStyle(Math.max(4, 2.5 * px), hex(PAL.amber), 1);
        this.dashedCircle(g, c, marker.radius, 10, spin);
      } else if (marker.kind === 'cleared') {
        g.fillStyle(0x4b5b7a, 0.16);
        g.fillCircle(c.x, c.y, marker.radius);
        g.lineStyle(Math.max(3, 2 * px), 0x4b5b7a, 0.85);
        g.strokeCircle(c.x, c.y, marker.radius);
        const r = marker.radius * 0.5;
        g.lineBetween(c.x - r, c.y - r, c.x + r, c.y + r);
        g.lineBetween(c.x - r, c.y + r, c.x + r, c.y - r);
      } else if (marker.kind === 'clue-found' && marker.flow) {
        const tip = { x: c.x + marker.flow.x * 74, y: c.y + marker.flow.y * 74 };
        const side = { x: -marker.flow.y, y: marker.flow.x };
        g.lineStyle(Math.max(6, 3 * px), hex(PAL.ink), 0.9);
        g.lineBetween(c.x + marker.flow.x * 22, c.y + marker.flow.y * 22, tip.x, tip.y);
        g.fillStyle(hex(PAL.amber), 1);
        g.fillTriangle(tip.x + marker.flow.x * 22, tip.y + marker.flow.y * 22, tip.x + side.x * 15, tip.y + side.y * 15, tip.x - side.x * 15, tip.y - side.y * 15);
        g.lineStyle(Math.max(3, 1.5 * px), hex(PAL.amber), 1);
        g.lineBetween(c.x + marker.flow.x * 22, c.y + marker.flow.y * 22, tip.x, tip.y);
      }
    }
    for (const clue of s.search.spottedClues) {
      if (clue.investigated || s.patient) continue;
      g.lineStyle(Math.max(4, 2.5 * px), hex(PAL.amber), 1);
      this.dashedCircle(g, clue.pos, 46, 10, spin);
    }

    // Where the player is digging.
    if (s.search.strike && !s.patient) {
      const c = s.search.strike;
      const r = 20 + 22 * s.search.digProgress;
      g.fillStyle(0x4d6aa6, 0.75);
      g.fillEllipse(c.x, c.y, r * 2.2, r * 1.1);
      g.fillStyle(0x2c4478, 0.85);
      g.fillEllipse(c.x, c.y + 2, r * 1.5, r * 0.7);
      g.lineStyle(Math.max(3, 2 * px), 0xffffff, 0.9);
      g.strokeEllipse(c.x, c.y, r * 2.2, r * 1.1);
    }

    // Moxie's tasking.
    const m = s.moxie;
    if (m.target && (m.state === 'ranging' || m.state === 'clue')) {
      g.lineStyle(Math.max(3, 2 * px), hex(PAL.amber), 0.9);
      this.dashedCircle(g, m.target, MOXIE.patternHalfWidth, 20, -spin);
      g.lineStyle(Math.max(2, 1.2 * px), hex(PAL.amber), 0.6);
      this.dashedLine(g, [m.pos, m.target], 12, 12);
    }
    if (this.app.targeting === 'moxie') {
      g.lineStyle(Math.max(3, 2 * px), hex(PAL.amber), 0.7);
      this.dashedCircle(g, s.player.pos, MOXIE.maxSendDistance, 48, spin * 0.2);
      const at = this.app.pointerWorld;
      if (at) {
        const ok = dist(at, s.player.pos) <= MOXIE.maxSendDistance;
        g.lineStyle(Math.max(4, 2.5 * px), ok ? hex(PAL.amber) : 0xe5484d, 1);
        this.dashedCircle(g, at, MOXIE.patternHalfWidth, 16, spin);
        g.lineBetween(at.x - 14, at.y, at.x + 14, at.y);
        g.lineBetween(at.x, at.y - 14, at.x, at.y + 14);
      }
    }

    // Sled rope.
    if (s.patient?.carrier === 'sled') {
      g.lineStyle(3, hex(PAL.ink), 0.9);
      g.lineBetween(s.player.pos.x, s.player.pos.y - 14, s.patient.pos.x, s.patient.pos.y - 8);
    }

    // The pickup and the pad announce themselves when something is coming.
    if (s.cat.state === 'enroute' || s.cat.state === 'waiting') {
      const bench = LANDMARKS['bowl-bench'].pos;
      g.lineStyle(Math.max(4, 2.5 * px), hex(PAL.catOrange), 0.95);
      this.dashedCircle(g, bench, 115, 18, spin);
    }
    if (s.heli.state === 'inbound' || s.heli.state === 'landed') {
      const lz = LANDMARKS['bench-lz'].pos;
      g.lineStyle(Math.max(4, 2.5 * px), hex(PAL.teal), 0.95);
      this.dashedCircle(g, lz, 110, 18, -spin);
    }
    if (s.phase === 'evacuation') {
      const aid = LANDMARKS['aid-station'].pos;
      g.lineStyle(Math.max(4, 2.5 * px), hex(PAL.teal), 0.95);
      this.dashedCircle(g, { x: aid.x - 50, y: aid.y - 68 }, 120, 18, spin);
    }

    this.drawDroneScan(g, s, px, spin);

    // Short-lived rings: probe pings and click feedback.
    this.rings = this.rings.filter((ring) => this.app.now - ring.born < ring.life);
    for (const ring of this.rings) {
      const t = (this.app.now - ring.born) / ring.life;
      g.lineStyle(Math.max(4, 2.5 * px) * (1 - t * 0.5), ring.color, 1 - t);
      g.strokeCircle(ring.pos.x, ring.pos.y, 10 + ring.maxRadius * t);
    }
  }

  /**
   * The drone's work, read straight from the one flight in the shared state: the line it will fly,
   * the ground already under the camera, and the footprint it is looking at now. Drawn in world
   * space, so the field view and the operations map show the same sweep at the same stage. With
   * reduced motion the footprint is a plain ring and the coverage simply fills in.
   */
  private drawDroneScan(g: Phaser.GameObjects.Graphics, s: MissionState, px: number, spin: number): void {
    const flight = s.drone.flight;
    if (!flight || !droneAirborne(s.drone)) return;
    const teal = hex(PAL.teal);
    const fp = flight.footprint;
    const sweep = flight.sweep;
    const scanning = flight.stage === 'scanning';

    if (flight.stage !== 'returning') {
      g.lineStyle(Math.max(2, 1.2 * px), teal, 0.7);
      this.dashedLine(g, sweep, 14, 12);
    }

    if (flight.swept > 0) {
      // Rows run across the slope. Each covered stretch is a band as wide as the footprint, trimmed where the next row takes over.
      const ys = [...new Set(sweep.map((p) => p.y))].sort((a, b) => a - b);
      const gap = ys.length > 1 ? (ys[1] - ys[0]) / 2 : fp;
      let acc = 0;
      for (let i = 0; i < sweep.length - 1; i++) {
        const a = sweep[i];
        const b = sweep[i + 1];
        const len = dist(a, b);
        const done = clamp(flight.swept - acc, 0, len);
        acc += len;
        if (done <= 0) break;
        if (Math.abs(a.y - b.y) > 1) continue;
        const end = a.x + ((b.x - a.x) * done) / len;
        const row = ys.indexOf(a.y);
        const top = a.y - (row > 0 ? Math.min(fp, gap) : fp);
        const bottom = a.y + (row < ys.length - 1 ? Math.min(fp, gap) : fp);
        const left = Math.min(a.x, end) - fp;
        const right = Math.max(a.x, end) + fp;
        g.fillStyle(teal, 0.13);
        g.fillRect(left, top, right - left, bottom - top);
        g.lineStyle(Math.max(1.5, px), teal, 0.5);
        g.strokeRect(left, top, right - left, bottom - top);
      }
    }

    if (scanning) {
      const at = s.drone.pos;
      g.fillStyle(teal, 0.12);
      g.fillCircle(at.x, at.y, fp);
      g.lineStyle(Math.max(4, 2.5 * px), teal, 0.95);
      if (this.app.settings.reducedMotion) g.strokeCircle(at.x, at.y, fp);
      else this.dashedCircle(g, at, fp, 22, spin * 4);
      g.lineStyle(Math.max(2, 1.2 * px), 0xffffff, 0.85);
      g.strokeCircle(at.x, at.y, Math.max(6, 4 * px));
    }
  }

  private zoneStyle(s: MissionState, id: ZoneId): ZoneStatus | 'boundary' {
    return ZONES[id].kind === 'boundary' ? 'boundary' : s.zones[id].status;
  }

  /**
   * The trail network and the lift, drawn live from the route data under every sprite.
   * Four line styles: a solid white run, an amber dashed cat track, a dotted patrol traverse, a green dashed ski trail.
   */
  private drawTrails(s: MissionState): void {
    const g = this.trails;
    g.clear();
    const e = this.app.camera.blend;
    if (e < 0.02) return;
    const px = 1 / this.cameras.main.zoom;
    g.setAlpha(e);

    for (const t of this.trailLines) {
      if (t.kind === 'traverse' || t.kind === 'trail') g.lineStyle(4 * px, 0xf4f8ff, 0.62);
      else g.lineStyle(5.2 * px, 0x1c3560, 0.85);
      g.strokePoints(t.pts, false);
    }
    for (const t of this.trailLines) {
      if (t.kind === 'groomed') {
        g.lineStyle(2.4 * px, 0xffffff, 1);
        g.strokePoints(t.pts, false);
      } else if (t.kind === 'cat-track') {
        g.lineStyle(2.8 * px, hex(PAL.amber), 1);
        this.dashedLine(g, t.pts, 8 * px, 4.5 * px);
      } else if (t.kind === 'trail') {
        // A ski line through the trees: long green dashes, so it is never taken for a road a vehicle can use.
        g.lineStyle(2.4 * px, 0x1f7a4d, 1);
        this.dashedLine(g, t.pts, 6 * px, 3 * px);
      } else {
        g.lineStyle(2.2 * px, 0x21488a, 1);
        this.dashedLine(g, t.pts, 2 * px, 3.6 * px);
      }
    }

    // Junctions: small round dots.
    for (const id of ['junction', 'spruce-gap', 'homeward-low', 'kestrel-exit', 'glades-exit', 'tower-three'] as const) {
      const n = NODES[id];
      g.fillStyle(0x1c3560, 1);
      g.fillCircle(n.x, n.y, 3.6 * px);
      g.fillStyle(0xffffff, 1);
      g.fillCircle(n.x, n.y, 2.3 * px);
    }

    // The chairlift: a dark cable with a bar across it at each tower, so towers never read as junctions.
    const dx = LIFT.top.x - LIFT.base.x;
    const dy = LIFT.top.y - LIFT.base.y;
    const len = Math.hypot(dx, dy);
    const across = { x: -dy / len, y: dx / len };
    g.lineStyle(3.4 * px, hex(PAL.ink), 0.95);
    g.lineBetween(LIFT.base.x, LIFT.base.y, LIFT.top.x, LIFT.top.y);
    g.lineStyle(1 * px, 0xaab8d0, 1);
    g.lineBetween(LIFT.base.x, LIFT.base.y, LIFT.top.x, LIFT.top.y);
    for (const t of LIFT_TOWERS) {
      const landmark = t.number === 3;
      const half = (landmark ? 7.5 : 5) * px;
      const ax = t.pos.x - across.x * half;
      const ay = t.pos.y - across.y * half;
      const bx = t.pos.x + across.x * half;
      const by = t.pos.y + across.y * half;
      g.lineStyle((landmark ? 6 : 4.4) * px, hex(PAL.ink), 1);
      g.lineBetween(ax, ay, bx, by);
      g.lineStyle((landmark ? 3.4 : 1.8) * px, landmark ? hex(PAL.amber) : 0xf1f5fb, 1);
      g.lineBetween(ax + across.x * px, ay + across.y * px, bx - across.x * px, by - across.y * px);
    }

    // Trails buried by dense debris.
    for (const debris of s.debris) {
      if (debris.coverage <= 0.5) continue;
      for (const edge of EDGES) {
        const hit = edge.points.find((p) => pointInPolygon(p, debris.polygon));
        if (!hit) continue;
        g.lineStyle(5 * px, hex(PAL.ink), 0.9);
        g.lineBetween(hit.x - 7 * px, hit.y - 7 * px, hit.x + 7 * px, hit.y + 7 * px);
        g.lineBetween(hit.x - 7 * px, hit.y + 7 * px, hit.x + 7 * px, hit.y - 7 * px);
        g.lineStyle(2.6 * px, 0xe5484d, 1);
        g.lineBetween(hit.x - 7 * px, hit.y - 7 * px, hit.x + 7 * px, hit.y + 7 * px);
        g.lineBetween(hit.x - 7 * px, hit.y + 7 * px, hit.x + 7 * px, hit.y - 7 * px);
      }
    }
  }

  /**
   * The gameplay overlay, weakest first so the strongest reads on top: terrain status,
   * landmark symbols, then the selection, the active route and where the player is.
   */
  private drawOps(s: MissionState): void {
    const g = this.ops;
    g.clear();
    const e = this.app.camera.blend;
    if (e < 0.02) return;
    const zoom = this.cameras.main.zoom;
    const px = 1 / zoom;
    const still = this.app.settings.reducedMotion;
    g.setAlpha(e);

    for (const id of Object.keys(ZONES) as ZoneId[]) {
      const style = this.zoneStyle(s, id);
      const color = style === 'boundary' ? 0xc8323f : STATUS_COLOR[style];
      const pts = ZONES[id].polygon as Vec[];
      const hatch = this.hatches.get(id) as { a: [Vec, Vec][]; b: [Vec, Vec][] };
      const selected = this.app.selection.zone === id;
      const cannonTarget = this.app.targeting === 'cannon' && ZONES[id].cannonPreset;

      // Status is carried by pattern and line style as well as colour. Open terrain gets no fill at all.
      if (style !== 'open') {
        g.fillStyle(STATUS_COLOR[style], style === 'rechecked' ? 0.05 : 0.08);
        g.fillPoints(pts, true);
        g.lineStyle(1.1 * px, color, style === 'boundary' ? 0.42 : 0.55);
        const sparse = (lines: [Vec, Vec][], dashed: boolean): void => {
          lines.forEach((line, i) => {
            if (i % 2 !== 0) return;
            if (dashed) this.dashedLine(g, line, 5 * px, 7 * px);
            else g.lineBetween(line[0].x, line[0].y, line[1].x, line[1].y);
          });
        };
        sparse(hatch.a, style === 'rechecked');
        if (style === 'needs-recheck' || style === 'boundary') sparse(hatch.b, false);
      }
      if (selected) {
        g.fillStyle(0xffffff, 0.07);
        g.fillPoints(pts, true);
      }

      // Thin outlines. Only the selected zone gets a heavy one.
      g.lineStyle((selected ? 5.6 : 3.4) * px, hex(PAL.ink), selected ? 0.9 : style === 'open' ? 0.32 : 0.5);
      g.strokePoints(pts, true);
      g.lineStyle((selected ? 2.6 : style === 'open' ? 1.5 : 2) * px, selected ? 0xffffff : color, 1);
      if (selected || style === 'open' || style === 'boundary' || style === 'rechecked') g.strokePoints(pts, true);
      else this.dashedLine(g, closed(pts), (style === 'closed' ? 9 : 4) * px, (style === 'closed' ? 5 : 4) * px);

      if (cannonTarget) {
        const pulse = still ? 1 : 0.6 + 0.4 * Math.sin(this.animT * 5);
        g.lineStyle(4 * px, hex(PAL.amber), pulse);
        g.strokePoints(pts, true);
        const from = LANDMARKS['ridge-cannon'].pos;
        g.lineStyle(2 * px, hex(PAL.amber), 0.9);
        this.dashedLine(g, [from, ZONES[id].flowPath[0]], 6 * px, 5 * px);
      }
    }

    // Landmark symbols for the places that have no building: each kind has its own shape.
    for (const id of Object.keys(LANDMARKS) as LandmarkId[]) {
      const l = LANDMARKS[id];
      const { x, y } = l.pos;
      if (l.kind === 'control-point') {
        const r = 5.4 * px;
        g.fillStyle(hex(PAL.ink), 1);
        g.fillPoints([{ x, y: y - r - 1.6 * px }, { x: x + r + 1.6 * px, y }, { x, y: y + r + 1.6 * px }, { x: x - r - 1.6 * px, y }], true);
        g.fillStyle(hex(PAL.amber), 1);
        g.fillPoints([{ x, y: y - r }, { x: x + r, y }, { x, y: y + r }, { x: x - r, y }], true);
      } else if (l.kind === 'gate' || l.kind === 'pickup') {
        const r = (l.kind === 'pickup' ? 4.6 : 3.6) * px;
        g.fillStyle(hex(PAL.ink), 1);
        g.fillRect(x - r - 1.5 * px, y - r - 1.5 * px, (r + 1.5 * px) * 2, (r + 1.5 * px) * 2);
        g.fillStyle(l.kind === 'pickup' ? hex(PAL.catOrange) : 0xf1f5fb, 1);
        g.fillRect(x - r, y - r, r * 2, r * 2);
      } else if (l.kind === 'lz') {
        g.fillStyle(hex(PAL.ink), 1);
        g.fillCircle(x, y, 7.4 * px);
        g.fillStyle(hex(PAL.teal), 1);
        g.fillCircle(x, y, 5.8 * px);
        g.lineStyle(1.5 * px, 0xffffff, 1);
        g.lineBetween(x - 2.2 * px, y - 3 * px, x - 2.2 * px, y + 3 * px);
        g.lineBetween(x + 2.2 * px, y - 3 * px, x + 2.2 * px, y + 3 * px);
        g.lineBetween(x - 2.2 * px, y, x + 2.2 * px, y);
      }
    }

    const sel = this.app.selection.landmark;
    if (sel) {
      const pos = LANDMARKS[sel].pos;
      g.lineStyle(5 * px, hex(PAL.ink), 0.7);
      this.dashedCircle(g, pos, 20 * px, 10, still ? 0 : this.animT);
      g.lineStyle(2.6 * px, 0xffffff, 1);
      this.dashedCircle(g, pos, 20 * px, 10, still ? 0 : this.animT);
    }

    // The route being followed: the one line on the map allowed to shout.
    const route = this.app.route;
    if (route.length > 0 && s.player.moveTarget && e > 0.5) {
      const line = [s.player.pos, s.player.moveTarget, ...route];
      g.lineStyle(7 * px, hex(PAL.ink), 0.9);
      g.strokePoints(line, false);
      g.lineStyle(4 * px, hex(PAL.amber), 1);
      g.strokePoints(line, false);
      g.lineStyle(1.4 * px, 0xfff4d6, 1);
      this.dashedLine(g, line, 7 * px, 7 * px);
    }

    // You are here.
    const p = s.player.pos;
    const pulse = still ? 0.5 : (Math.sin(this.animT * 3) + 1) / 2;
    g.lineStyle(2.4 * px, 0xffffff, 0.95);
    g.strokeCircle(p.x, p.y - 8 * px, (17 + pulse * 5) * px);
    g.lineStyle(1.6 * px, hex(PAL.patrolRed), 1);
    g.strokeCircle(p.x, p.y - 8 * px, (14 + pulse * 5) * px);
  }

  // --- guided tour -----------------------------------------------------------

  private groupCentre(s: MissionState, t: TourState): Vec | null {
    let n = 0;
    let x = 0;
    let y = 0;
    t.guests.forEach((g, i) => {
      const gs = s.guests[i];
      if (g.status !== 'with-group' || !gs || gs.state === 'away') return;
      x += gs.pos.x;
      y += gs.pos.y;
      n++;
    });
    return n > 0 ? { x: x / n, y: y / n } : null;
  }

  /** Where each tour marker is drawn, in screen pixels, for the browser checks. */
  tourMarkerInfo(): { id: number; kind: string; name: string; world: Vec; screen: Vec; visible: boolean }[] {
    const t = this.app.sim.state.tour;
    if (!t) return [];
    const out: { id: number; kind: string; name: string; world: Vec; screen: Vec; visible: boolean }[] = [];
    const add = (id: number, kind: string, name: string, index: number): void => {
      const img = this.tourMarkers[index];
      if (!img) return;
      out.push({ id, kind, name, world: { x: img.x, y: img.y }, screen: this.worldToScreen({ x: img.x, y: img.y }), visible: img.visible });
    };
    t.route.forEach((p, i) => add(p.id, p.regroup ? 'regroup' : 'waypoint', p.name, i));
    t.hazards.forEach((h, i) => add(h.id, h.kind, h.name, t.route.length + i));
    return out;
  }

  /**
   * The plan as the player marked it: the line, its waypoints and regroup points, and the hazard signs. One set of
   * sprites at world positions, so the operations map and the field view cannot disagree about where a marker is.
   */
  private syncTour(s: MissionState, dt: number): void {
    const g = this.tourLine;
    g.clear();
    const t = s.tour;
    const hide = (from: number): void => {
      for (let i = from; i < this.tourMarkers.length; i++) this.tourMarkers[i].setVisible(false);
    };
    if (!t) {
      hide(0);
      for (const img of this.riderBubbles) img.setVisible(false);
      this.tourSled.setVisible(false);
      return;
    }
    const zoom = this.cameras.main.zoom;
    const px = 1 / zoom;
    const map = this.app.camera.blend;
    const onMap = map > 0.5;
    const still = this.app.settings.reducedMotion;
    const k = this.actorScale();
    const done = s.phase === 'debrief';
    // Signs keep a readable size on the map and their own size on the snow.
    const sign = clamp(0.9 / zoom, 1, 7);
    const dot = clamp(0.8 / zoom, 1, 6);

    // The line. Legs the check has a problem with are red and broken, so the trouble is on the map and not only in a list.
    const bad = new Set(t.check.issues.map((i) => i.leg));
    const width = (onMap ? 3.6 : 4.2) * px;
    for (let i = 0; i < t.route.length - 1; i++) {
      const a = t.route[i];
      const b = t.route[i + 1];
      const ridden = b.reached;
      if (bad.has(i)) {
        g.lineStyle(width + 2.6 * px, hex(PAL.ink), 0.8);
        g.lineBetween(a.pos.x, a.pos.y, b.pos.x, b.pos.y);
        g.lineStyle(width, 0xffffff, 1);
        g.lineBetween(a.pos.x, a.pos.y, b.pos.x, b.pos.y);
        g.lineStyle(width, 0xe5484d, 1);
        this.dashedLine(g, [a.pos, b.pos], 8 * px, 6 * px);
      } else {
        g.lineStyle(width + 2.6 * px, hex(PAL.ink), ridden ? 0.35 : 0.75);
        g.lineBetween(a.pos.x, a.pos.y, b.pos.x, b.pos.y);
        g.lineStyle(width, hex(PAL.teal), ridden ? 0.45 : 1);
        g.lineBetween(a.pos.x, a.pos.y, b.pos.x, b.pos.y);
      }
    }

    // Where the group has been told to gather.
    if (t.hold && t.order === 'hold' && !done) {
      const pulse = still ? 0.5 : (Math.sin(this.animT * 3.2) + 1) / 2;
      g.lineStyle(3 * px, hex(PAL.ink), 0.6);
      const radius = (30 + pulse * 6) * Math.max(1, sign * 0.6);
      g.strokeCircle(t.hold.pos.x, t.hold.pos.y, radius);
      g.lineStyle(1.8 * px, hex(PAL.teal), 1);
      this.dashedCircle(g, t.hold.pos, radius, 12, still ? 0 : this.animT * 0.6);
    }

    // The selected marker, and the one being moved.
    const selected = this.app.tourMarker;
    const mark = selected === null ? null : (t.route.find((p) => p.id === selected) ?? t.hazards.find((h) => h.id === selected) ?? null);
    if (mark && onMap) {
      const moving = this.app.tourMove === selected;
      g.lineStyle(5 * px, hex(PAL.ink), 0.7);
      this.dashedCircle(g, mark.pos, 22 * px, 10, still ? 0 : this.animT);
      g.lineStyle(2.6 * px, moving ? hex(PAL.amber) : 0xffffff, 1);
      this.dashedCircle(g, mark.pos, 22 * px, 10, still ? 0 : this.animT);
      const at = this.app.pointerWorld;
      if (moving && at && !this.app.touch) {
        g.lineStyle(1.6 * px, hex(PAL.amber), 0.9);
        this.dashedLine(g, [mark.pos, at], 6 * px, 5 * px);
      }
    }

    // Markers: one sprite each from a pool that grows with the plan.
    let n = 0;
    const next = (frame: string): Img => {
      let img = this.tourMarkers[n];
      if (!img) {
        img = this.sprite(frame, 0, 0);
        this.tourMarkers.push(img);
      }
      n++;
      this.setFrame(img, frame);
      return img.setVisible(true);
    };
    const depth = (y: number): number => (onMap ? DEPTH.marker + y / 10000 : y - 1);
    const last = t.route.length - 1;
    t.route.forEach((p, i) => {
      const flag = p.regroup || i === 0 || i === last;
      const img = next(flag ? 'tour-regroup' : 'tour-waypoint');
      const scale = flag ? sign : dot;
      img
        .setPosition(p.pos.x, p.pos.y)
        .setScale(scale / SUPERSAMPLE)
        .setDepth(flag ? depth(p.pos.y) : onMap ? DEPTH.marker - 0.5 : DEPTH.trail + 3)
        .setAlpha(p.reached && !done ? 0.55 : 1);
    });
    for (const h of t.hazards) {
      next(`tour-${h.kind}`)
        .setPosition(h.pos.x, h.pos.y)
        .setScale(sign / SUPERSAMPLE)
        .setDepth(depth(h.pos.y))
        .setAlpha(1);
    }
    hide(n);

    // What is on a guest's mind, over their head: trouble while there is still time, a grin when the group is in.
    const cheering = this.app.now < this.cheerUntil;
    const bob = still ? 0 : Math.sin(this.animT * 5) * 2;
    this.riderBubbles.forEach((img, i) => {
      const guest = t.guests[i];
      const gs = s.guests[i];
      const gone = !guest || !gs || gs.state === 'away' || done;
      const trouble = !gone && guest.status === 'with-group' && guest.trouble !== null;
      // One or two grins at a time, passed round the group: a reaction, not a fireworks display.
      const happy = !gone && !trouble && cheering && guest.status === 'with-group' && guest.mood > 0.55 && (i + Math.floor(this.app.now * 1.5)) % 4 === 0;
      const shown = (trouble || happy) && (this.detail > 0.3 || trouble);
      img.setVisible(shown);
      if (!shown || !gs) return;
      this.setFrame(img, trouble ? 'bubble-warn' : 'bubble-grin');
      const bk = Math.min(k, 2.4) * (trouble ? 1 : 0.62);
      img.setPosition(gs.pos.x, gs.pos.y - (trouble ? 44 : 40) * Math.min(k, 2) + (trouble ? bob : 0)).setScale(bk / SUPERSAMPLE);
    });

    // Tomas's sled on its way to the aid station, on its rope.
    const tr = t.transport;
    const sledding = !!tr && tr.carrier === 'sled' && !done;
    this.tourSled.setVisible(sledding);
    if (tr && sledding) {
      this.place(this.tourSled, tr.pos, k, tr.facing.x < 0);
      if (onMap) this.tourSled.setDepth(DEPTH.marker + 1 + tr.pos.y / 10000);
      g.lineStyle(3 * px, hex(PAL.ink), 0.9);
      g.lineBetween(s.tomas.pos.x, s.tomas.pos.y - 10, tr.pos.x, tr.pos.y - 8);
    }
    void dt;
  }

  /** Names of every label on screen, for the browser checks. */
  visibleLabels(): string[] {
    const out: string[] = [];
    for (const label of this.labels) if (label.text.visible) out.push(label.text.text);
    for (const text of this.actorLabels.values()) if (text.visible) out.push(text.text);
    return out;
  }

  /** Map labels as placed on screen this frame, in screen pixels. Empty in the field view. */
  placedLabels(): LabelBox[] {
    return this.labelBoxes.map((box) => ({ ...box }));
  }

  private updateLabels(s: MissionState): void {
    const cam = this.cameras.main;
    const zoom = cam.zoom;
    const px = 1 / zoom;
    this.leaders.clear();
    this.labelBoxes = [];

    if (this.app.camera.blend <= 0.5) {
      // Field view: a name under each place, nothing else.
      for (const label of this.labels) {
        label.text.setVisible(label.field);
        if (label.field) label.text.setPosition(label.pos.x - (label.text.width / 2) * px, label.pos.y + label.offsetPx * px).setScale(px).setAlpha(0.9);
      }
      for (const chip of this.zoneChips.values()) chip.setVisible(false);
      for (const text of this.actorLabels.values()) text.setVisible(false);
      return;
    }

    // Operations map: lay the labels out in screen pixels, most important first.
    const i = this.app.insets;
    const bounds: Rect = { x: i.left + 4, y: i.top + 4, w: Math.max(60, this.scale.width - i.left - i.right - 8), h: Math.max(60, this.scale.height - i.top - i.bottom - 8) };
    const near = (p: Vec): boolean => p.x > bounds.x - 24 && p.x < bounds.x + bounds.w + 24 && p.y > bounds.y - 24 && p.y < bounds.y + bounds.h + 24;
    const selection = this.app.selection;
    const objective = new Set<LandmarkId>(OBJECTIVE_PLACES[s.phase]);
    const specs: LabelSpec[] = [];
    const obstacles: Rect[] = [...this.app.hudRects];

    for (const label of this.labels) {
      const chosen = (label.landmark !== null && (selection.landmark === label.landmark || s.waypoint?.landmarkId === label.landmark)) || (label.zone !== null && selection.zone === label.zone);
      const wanted = label.landmark !== null && objective.has(label.landmark);
      const anchor = this.worldToScreen(label.pos);
      if (!(zoom >= label.minZoom || chosen || wanted) || !near(anchor)) continue;
      const priority = chosen ? 1 : wanted ? 1.2 : label.rank;
      if (label.zone !== null) {
        const style = this.zoneStyle(s, label.zone);
        const chip = CHIP[style];
        const stacked = style !== 'open';
        label.text.setColor(ZONE_TINT[style]);
        // Markers on the anchor (flag, pin) stand above it, so the name goes below; nothing else may sit on the anchor.
        obstacles.push({ x: anchor.x - 8, y: anchor.y - 12, w: 16, h: 14 });
        specs.push({
          id: label.key,
          anchor,
          w: stacked ? Math.max(label.text.width, chip.w) : label.text.width + chip.w + 2,
          h: stacked ? label.text.height + chip.h - 3 : label.text.height,
          priority,
          required: true,
          clear: { up: 4, down: 4, side: 0 },
          sides: ['below', 'above', 'right', 'left'],
          alternates: label.alternates.map((p) => this.worldToScreen(p)).filter(near),
          slide: true,
        });
        continue;
      }
      let clear = label.landmark === null ? { up: 4, down: 4, side: 4 } : { up: 7, down: 7, side: 7 };
      if (label.icon?.visible) {
        const b = label.icon.getBounds();
        clear = { up: (label.pos.y - b.top) * zoom, down: Math.max(2, (b.bottom - label.pos.y) * zoom), side: (b.width / 2) * zoom };
      } else if (label.landmark !== null && LANDMARKS[label.landmark].kind === 'treeline') {
        clear = { up: 9, down: 5, side: 0 };
      }
      specs.push({
        id: label.key,
        anchor,
        w: label.text.width,
        h: label.text.height,
        priority,
        required: label.required || chosen || wanted,
        clear,
        sides: label.landmark === null ? ['right', 'left', 'above', 'below'] : undefined,
        leader: label.landmark !== null && LANDMARKS[label.landmark].kind !== 'treeline',
      });
    }

    // Crew and incident names. They sit above the figure so they stay clear of the place names below buildings.
    const k = this.actorScale();
    const actor = (key: string, pos: Vec | null, above: number, below: number, priority: number): void => {
      if (!pos) return;
      const text = this.actorLabels.get(key) as Phaser.GameObjects.Text;
      const anchor = this.worldToScreen(pos);
      if (!near(anchor)) return;
      specs.push({
        id: `actor:${key}`,
        anchor,
        w: text.width,
        h: text.height,
        priority,
        required: priority < 2,
        clear: { up: above * k * zoom, down: below, side: 14 * k * zoom },
        sides: above > 0 ? ['above', 'right', 'left', 'below'] : ['below'],
      });
    };
    const apart = 60 * px;
    const area = s.incident && !s.patient ? s.incident.searchArea : null;
    actor('Search area', area ? { x: area.center.x, y: area.center.y + area.radius } : null, 0, 4, 0);
    actor('Last seen', s.incident && !s.patient ? s.incident.lastKnown : null, 0, 14, 0.1);
    actor('Patient', s.patient && (s.patient.carrier === 'snow' || s.patient.carrier === 'sled') && dist(s.patient.pos, s.player.pos) > apart ? s.patient.pos : null, 22, 3, 0.2);
    actor('You', s.player.pos, s.player.mode === 'snowcat' ? 58 : 46, 3, 1.5);
    actor('Helicopter', s.heli.state === 'inbound' || s.heli.state === 'landed' ? s.heli.pos : null, 50, 3, 1.6);
    actor('Drone', droneAirborne(s.drone) ? s.drone.pos : null, 0, 8, 1.7);
    actor('Snowcat', s.player.mode === 'snowcat' ? null : s.cat.pos, 58, 3, 4);
    actor('Moxie', s.moxie.aboard || dist(s.moxie.pos, s.player.pos) < apart ? null : s.moxie.pos, 30, 3, 4.1);
    actor('Tomas', dist(s.tomas.pos, s.player.pos) < apart ? null : s.tomas.pos, 44, 3, 4.2);
    const tour = s.tour;
    if (tour) {
      const group = this.groupCentre(s, tour);
      actor('Group', group && dist(group, s.player.pos) > apart ? group : null, 30, 3, 1.4);
      actor('Sled', tour.transport?.carrier === 'sled' ? tour.transport.pos : null, 22, 3, 1.45);
      // Two marker names at most: the one that is selected, and the next place the group gathers.
      const selected = this.app.tourMarker === null ? null : (tour.route.find((p) => p.id === this.app.tourMarker) ?? tour.hazards.find((h) => h.id === this.app.tourMarker) ?? null);
      const next = s.phase === 'debrief' ? null : (tour.route.find((p) => !p.reached && p.regroup && p.id !== selected?.id) ?? null);
      const named = (key: string, marker: { name: string; pos: Vec } | null, priority: number): void => {
        const text = this.actorLabels.get(key) as Phaser.GameObjects.Text;
        if (marker && text.text !== marker.name) text.setText(marker.name);
        actor(key, marker ? marker.pos : null, 0, 12, priority);
      };
      named('tour-selected', selected, 0.3);
      named('tour-next', next && !LANDMARK_NAMES.has(next.name) ? next : null, 1.45);
    }

    for (const marker of [this.waypointFlag, this.markPin]) {
      if (!marker.visible) continue;
      const b = marker.getBounds();
      const at = this.worldToScreen({ x: b.x, y: b.y });
      obstacles.push({ x: at.x, y: at.y, w: b.width * zoom, h: b.height * zoom });
    }

    const placed = layoutLabels(specs, { bounds, obstacles, previous: this.labelSlots });
    this.labelSlots = new Map([...placed].map(([id, at]) => [id, at.slot]));

    const worldX = (x: number): number => (x - cam.width / 2) * px + cam.midPoint.x;
    const worldY = (y: number): number => (y - cam.height / 2) * px + cam.midPoint.y;
    const leader = (at: PlacedLabel): void => {
      if (!at.leader) return;
      const a = { x: worldX(at.leader.from.x), y: worldY(at.leader.from.y) };
      const b = { x: worldX(at.leader.to.x), y: worldY(at.leader.to.y) };
      this.leaders.lineStyle(3.2 * px, hex(PAL.ink), 0.85);
      this.leaders.lineBetween(a.x, a.y, b.x, b.y);
      this.leaders.lineStyle(1.2 * px, 0xffffff, 0.95);
      this.leaders.lineBetween(a.x, a.y, b.x, b.y);
    };

    for (const label of this.labels) {
      const at = placed.get(label.key);
      const chip = label.zone !== null ? (this.zoneChips.get(label.zone) as Img) : null;
      label.text.setVisible(!!at);
      chip?.setVisible(!!at);
      if (!at) continue;
      let status = '';
      if (label.zone !== null && chip) {
        const style = this.zoneStyle(s, label.zone);
        const frame = CHIP[style];
        this.setFrame(chip, frame.name);
        chip.setScale(px / SUPERSAMPLE);
        if (style === 'open') {
          chip.setPosition(worldX(at.x + frame.w / 2), worldY(at.y + at.h / 2));
          label.text.setPosition(worldX(at.x + frame.w + 2), worldY(at.y));
        } else {
          status = style === 'boundary' ? 'OUT OF BOUNDS' : STATUS_TEXT[style];
          label.text.setPosition(worldX(at.x + (at.w - label.text.width) / 2), worldY(at.y));
          chip.setPosition(worldX(at.x + at.w / 2), worldY(at.y + at.h - frame.h / 2));
        }
      } else {
        label.text.setPosition(worldX(at.x), worldY(at.y));
      }
      label.text.setScale(px).setAlpha(1);
      leader(at);
      this.labelBoxes.push({ id: label.key, text: label.text.text, status, leader: !!at.leader, x: at.x, y: at.y, w: at.w, h: at.h });
    }
    for (const [key, text] of this.actorLabels) {
      const at = placed.get(`actor:${key}`);
      text.setVisible(!!at);
      if (!at) continue;
      text.setPosition(worldX(at.x), worldY(at.y)).setScale(px);
      this.labelBoxes.push({ id: `actor:${key}`, text: text.text, status: '', leader: false, x: at.x, y: at.y, w: at.w, h: at.h });
    }
  }

  private updateWeather(s: MissionState, dt: number): void {
    const w = this.scale.width;
    const h = this.scale.height;
    const cam = this.cameras.main;
    const reduced = this.app.settings.reducedMotion;
    // Screen-space objects are scaled by the camera zoom, so undo it.
    const inv = 1 / cam.zoom;
    // Weather is atmosphere in the field and a distraction on the map: thin it out there so labels stay readable.
    const map = this.app.camera.blend;
    const fogAlpha = clamp((1 - s.weather.visibility) * 0.62, 0, 0.5) * (1 - map * 0.6);
    this.fog.setAlpha(fogAlpha);
    this.fog.setScale(inv).setPosition((w - w * inv) / 2, (h - h * inv) / 2);

    const active = Math.round(FLAKES * clamp(0.18 + s.weather.snowRate * 0.82, 0, 1) * (reduced ? 0.3 : 1) * (1 - map * 0.55));
    const wind = (30 + s.weather.windKmh * 3.2) * (reduced ? 0.35 : 1);
    const fall = (70 + s.weather.snowRate * 110) * (reduced ? 0.4 : 1);
    this.flakes.forEach((flake, i) => {
      const on = i < active;
      flake.img.setVisible(on);
      if (!on) return;
      flake.x += ((wind * flake.drift) / w) * dt;
      flake.y += ((fall * flake.speed) / h) * dt;
      if (flake.x > 1.05) flake.x -= 1.1;
      if (flake.y > 1.05) flake.y -= 1.1;
      const sx = (flake.x * w - w / 2) * inv + w / 2;
      const sy = (flake.y * h - h / 2) * inv + h / 2;
      flake.img
        .setPosition(sx, sy)
        .setScale(flake.size * inv * (0.7 + s.weather.snowRate * 0.5) * (1 - map * 0.45))
        .setAlpha((0.55 + flake.size * 0.25) * (1 - map * 0.82));
    });
  }

  // --- effects ---------------------------------------------------------------

  private shake(strength: number, duration: number): void {
    const settings = this.app.settings;
    if (settings.shake === 'off' || settings.reducedMotion) return;
    this.cameras.main.shake(duration, strength);
  }

  private burst(at: Vec, count: number, spread: number, scale: number): void {
    let made = 0;
    for (const puff of this.puffs) {
      if (made >= count) break;
      if (puff.visible) continue;
      const angle = (made / count) * Math.PI * 2;
      const reach = spread * (0.5 + (made % 3) * 0.3);
      puff.setData('burst', true).setVisible(true).setPosition(at.x, at.y).setScale(scale * 0.4).setAlpha(0.95).setDepth(at.y + 200);
      this.tweens.add({
        targets: puff,
        x: at.x + Math.cos(angle) * reach,
        y: at.y + Math.sin(angle) * reach * 0.6 - spread * 0.4,
        scale: scale * (1 + (made % 2) * 0.5),
        alpha: 0,
        duration: this.app.settings.reducedMotion ? 350 : 900,
        ease: 'Cubic.easeOut',
        onComplete: () => {
          puff.setData('burst', false).setVisible(false);
        },
      });
      made++;
    }
  }

  private onSimEvent(event: SimEvent): void {
    switch (event.kind) {
      case 'blast': {
        const crown = ZONES[event.zoneId as ManagedZoneId].flowPath[0];
        this.burst(crown, 10, 150, 4);
        this.rings.push({ pos: crown, born: this.app.now, life: 0.8, color: hex(PAL.amber), maxRadius: 220 });
        this.shake(0.004, 260);
        break;
      }
      case 'slide':
        this.shake(0.0025, 900);
        break;
      case 'probe': {
        const band = event.reading.band;
        const color = band === 'strike' ? 0xe5484d : band === 'none' ? 0x8a97ab : hex(PAL.amber);
        this.rings.push({ pos: event.reading.pos, born: this.app.now, life: 1, color, maxRadius: 50 + event.reading.bars * 34 });
        break;
      }
      case 'dig':
        if (this.app.sim.state.search.strike) this.burst(this.app.sim.state.search.strike, 2, 46, 1.1);
        break;
      case 'found':
        if (this.app.sim.state.search.strike) this.burst(this.app.sim.state.search.strike, 8, 90, 2);
        break;
      case 'moxie':
        if (event.cue === 'dig') this.burst(this.app.sim.state.moxie.pos, 2, 40, 0.9);
        // She is off again on her own: one ring where she leaves from, so the eye finds her.
        if (event.cue === 'resume') this.rings.push({ pos: { ...this.app.sim.state.moxie.pos }, born: this.app.now, life: 1.1, color: hex(PAL.amber), maxRadius: 90 });
        break;
      case 'tour': {
        const st = this.app.sim.state;
        const who = event.guestId !== undefined ? st.guests[event.guestId] : null;
        if (event.cue === 'hold' || event.cue === 'follow' || event.cue === 'lead-out') this.rings.push({ pos: { ...st.player.pos }, born: this.app.now, life: 0.9, color: hex(PAL.teal), maxRadius: 150 });
        if (event.cue === 'gathered' && !this.app.settings.reducedMotion) this.cheerUntil = this.app.now + 2.4;
        if (event.cue === 'missing') {
          this.barkUntil = this.app.now + 1.6;
          this.rings.push({ pos: { ...st.moxie.pos }, born: this.app.now, life: 1.2, color: 0xe5484d, maxRadius: 130 });
        }
        if (event.cue === 'fall' && who) this.burst(who.pos, 5, 60, 1.4);
        if (event.cue === 'called-back' && who) this.rings.push({ pos: { ...who.pos }, born: this.app.now, life: 0.8, color: hex(PAL.teal), maxRadius: 60 });
        break;
      }
      case 'vehicle':
        if (event.what === 'heli-landed') this.burst(this.app.sim.state.heli.pos, 10, 170, 3);
        // Rotor wash on the pad as the drone lifts off and as it settles.
        if ((event.what === 'drone-launch' || event.what === 'drone-back') && !this.app.settings.reducedMotion) this.burst(DRONE_PAD.pos, 3, 46, 0.8);
        break;
      default:
        break;
    }
  }
}
