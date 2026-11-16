// One scene draws the one world. The field view and the operations map are the
// same scene with the camera in a different place: every landmark, zone,
// marker and debris field is a single object at a single world position.

import Phaser from 'phaser';
import type { App } from '../app/app';
import type { Vec } from '../sim/geometry';
import { clamp, dist, pointAlong, pointInPolygon, polygonBounds, polylineLength } from '../sim/geometry';
import { TUNING } from '../sim/mission';
import type { LandmarkId, ManagedZoneId, ZoneId } from '../sim/resort';
import { BUILDINGS, EDGES, LANDMARKS, LIFT, LIFT_TOWERS, MANAGED_ZONE_IDS, ROCKS, WORLD, ZONES, zoneAt } from '../sim/resort';
import { stream } from '../sim/rng';
import { MOXIE } from '../sim/search';
import type { MissionState, SimEvent, ZoneStatus } from '../sim/types';
import type { Frame } from './art/atlas';
import { SUPERSAMPLE, buildAtlas } from './art/atlas';
import { TEXEL, paintGround } from './art/ground';
import { PAL, hex } from './art/palette';
import { closed, hatchPolygon, samplePath, smoothPath } from './art/paths';
import { buildScenery } from './art/scenery';

const DEPTH = { ground: -1000, decal: -500, rope: -400, cable: 5200, ops: 6000, marker: 6400, label: 7000, fog: 8990, weather: 9000 } as const;
const CABLE_HEIGHT = 166;
const FLAKES = 240;

type Img = Phaser.GameObjects.Image;

interface Label {
  text: Phaser.GameObjects.Text;
  pos: Vec;
  offsetPx: number;
  minZoom: number;
  field: boolean;
  landmark: LandmarkId | null;
  zone: ZoneId | null;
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
  rechecked: 'RECHECKED · STILL CLOSED',
};

export class WorldScene extends Phaser.Scene {
  private frames = new Map<string, Frame>();
  private generation = -1;
  private animT = 0;
  private lastShift = 0;
  private chairPhase = 0;

  private blend = 1;
  private opsZoom = 0.15;
  private opsCenter: Vec = { x: WORLD.width / 2, y: WORLD.height / 2 };
  private opsAdjusted = false;
  private drag: { sx: number; sy: number; moved: boolean; button: number } | null = null;

  private decals!: Phaser.GameObjects.Graphics;
  private ropes!: Phaser.GameObjects.Graphics;
  private ops!: Phaser.GameObjects.Graphics;
  private fog!: Phaser.GameObjects.Rectangle;
  private ropeSignature = '';

  private labels: Label[] = [];
  private zoneLabels = new Map<ZoneId, Label>();
  private actorLabels = new Map<string, Phaser.GameObjects.Text>();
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
  private guests: { body: Img; chair: Img }[] = [];
  private waypointFlag!: Img;
  private markPin!: Img;
  private lastKnown!: Img;
  private strikeFlag!: Img;
  private clueSprites: Img[] = [];
  private facingX = { player: 1, moxie: 1, tomas: -1, cat: 1, snowmobile: -1 };

  constructor(private readonly app: App) {
    super('world');
  }

  // --- setup -----------------------------------------------------------------

  create(): void {
    const props = buildScenery();
    const ground = paintGround(props);
    this.app.ground = ground;
    this.textures.addCanvas('ground', ground);
    const atlas = buildAtlas();
    const texture = this.textures.addCanvas('atlas', atlas.canvas);
    if (!texture) throw new Error('Atlas texture failed');
    for (const f of atlas.frames) {
      texture.add(f.name, 0, f.x, f.y, f.w, f.h);
      this.frames.set(f.name, f);
    }

    this.cameras.main.setBackgroundColor('#0d1626');
    this.add.image(0, 0, 'ground').setOrigin(0, 0).setScale(TEXEL).setDepth(DEPTH.ground);

    this.decals = this.add.graphics().setDepth(DEPTH.decal);
    this.ropes = this.add.graphics().setDepth(DEPTH.rope);
    this.ops = this.add.graphics().setDepth(DEPTH.ops);

    for (const p of props) {
      const name = p.kind === 'old-spruce' ? 'old-spruce' : `${p.kind}-${p.variant}`;
      this.sprite(name, p.pos.x, p.pos.y).setScale(p.scale / SUPERSAMPLE);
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

  private buildLift(): void {
    for (const t of LIFT_TOWERS) this.sprite(`tower-${t.number}`, t.pos.x, t.pos.y);
    this.sprite('terminal', LIFT.base.x, LIFT.base.y, LIFT.base.y + 46);
    this.sprite('terminal', LIFT.top.x, LIFT.top.y, LIFT.top.y + 46);
    const cable = this.add.graphics().setDepth(DEPTH.cable);
    for (const side of [-1, 1]) {
      cable.lineStyle(5, hex(PAL.ink), 0.9);
      cable.strokePoints(this.cablePoints(side), false);
      cable.lineStyle(2, 0x9fb0c8, 1);
      cable.strokePoints(this.cablePoints(side), false);
    }
    for (let i = 0; i < 9; i++) this.chairs.push(this.sprite('chair', 0, 0));
  }

  private buildPlaces(): void {
    for (const b of BUILDINGS) {
      const l = LANDMARKS[b.id];
      this.sprite(b.id, l.pos.x, l.pos.y + b.height / 2);
    }
    for (const id of MANAGED_ZONE_IDS) {
      const cp = LANDMARKS[ZONES[id].controlPoint as LandmarkId];
      this.sprite('control-pole', cp.pos.x + 34, cp.pos.y - 22);
    }
    this.sprite('gate-sign', LANDMARKS['bowl-gate'].pos.x + 52, LANDMARKS['bowl-gate'].pos.y - 44);
    this.sprite('gate-sign', LANDMARKS['bowl-bench'].pos.x - 10, LANDMARKS['bowl-bench'].pos.y - 70);
    this.sprite('gate-sign', LANDMARKS['hourglass-toe'].pos.x + 52, LANDMARKS['hourglass-toe'].pos.y - 36);
    this.sprite('boundary-sign', LANDMARKS['rope-gate'].pos.x + 6, LANDMARKS['rope-gate'].pos.y - 48);
    this.sprite('boundary-sign', LANDMARKS['hourglass-toe'].pos.x - 44, LANDMARKS['hourglass-toe'].pos.y - 44);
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
    this.droneShadow = this.sprite('shadow', 0, 0, DEPTH.rope + 1);
    this.drone = this.sprite('drone', 0, 0, DEPTH.cable + 10);
    this.sled = this.sprite('sled', 0, 0);
    this.patient = this.sprite('patient', 0, 0);
    this.waypointFlag = this.sprite('flag-waypoint', 0, 0);
    this.markPin = this.sprite('pin-mark', 0, 0);
    this.lastKnown = this.sprite('last-known', 0, 0, DEPTH.rope + 2);
    this.strikeFlag = this.sprite('flag-strike', 0, 0);
    for (let i = 0; i < 12; i++) {
      this.guests.push({ chair: this.sprite('chair', 0, 0), body: this.sprite('guest-0-0', 0, 0) });
    }
    for (let i = 0; i < 4; i++) this.clueSprites.push(this.sprite(i % 2 ? 'clue-pole' : 'clue-glove', 0, 0).setVisible(false));
    for (let i = 0; i < 40; i++) this.puffs.push(this.sprite('puff', 0, 0).setVisible(false));
    for (let i = 0; i < 46; i++) this.paws.push(this.sprite('paw', 0, 0, DEPTH.rope + 3).setVisible(false));
  }

  private makeText(text: string, size: number, color = '#ffffff'): Phaser.GameObjects.Text {
    return this.add
      .text(0, 0, text, {
        fontFamily: '"Trebuchet MS", "Segoe UI", system-ui, sans-serif',
        fontSize: `${size}px`,
        fontStyle: 'bold',
        color,
        stroke: PAL.ink,
        strokeThickness: 4,
        align: 'center',
      })
      .setResolution(2)
      .setOrigin(0.5, 0)
      .setDepth(DEPTH.label);
  }

  private buildLabels(): void {
    for (const id of Object.keys(LANDMARKS) as LandmarkId[]) {
      const l = LANDMARKS[id];
      if (l.kind === 'zone') continue;
      const building = BUILDINGS.find((b) => b.id === id);
      const primary = l.memorable || id === 'aid-station';
      const tower = l.kind === 'tower' && !l.memorable;
      const text = this.makeText(tower ? `T${id === 'tower-one' ? 1 : id === 'tower-two' ? 2 : id === 'tower-four' ? 4 : 5}` : l.name, primary ? 13 : 11.5, l.memorable ? '#ffe2a8' : '#ffffff');
      this.labels.push({
        text,
        pos: { x: l.pos.x, y: l.pos.y + (building ? building.height / 2 : 0) },
        offsetPx: l.kind === 'treeline' ? 12 : 6,
        minZoom: primary ? 0 : tower ? 0.3 : 0.19,
        field: !tower,
        landmark: id,
        zone: null,
      });
    }
    for (const id of Object.keys(ZONES) as ZoneId[]) {
      const text = this.makeText(ZONES[id].name, 14).setOrigin(0.5, 0.5);
      const label: Label = { text, pos: ZONES[id].anchor, offsetPx: 0, minZoom: 0, field: false, landmark: null, zone: id };
      this.labels.push(label);
      this.zoneLabels.set(id, label);
    }
    for (const key of ['You', 'Moxie', 'Tomas', 'Snowcat', 'Helicopter', 'Patient', 'Search area', 'Last seen']) {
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
    this.tweens.killAll();
    for (const p of this.puffs) p.setVisible(false);
  }

  // --- input -----------------------------------------------------------------

  private bindInput(): void {
    this.input.mouse?.disableContextMenu();
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      this.app.sound.unlock();
      this.drag = { sx: pointer.x, sy: pointer.y, moved: false, button: pointer.button };
    });
    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const cam = this.cameras.main;
      const world = cam.getWorldPoint(pointer.x, pointer.y);
      this.app.pointerWorld = { x: world.x, y: world.y };
      if (!this.drag || !pointer.isDown) return;
      const dx = pointer.x - this.drag.sx;
      const dy = pointer.y - this.drag.sy;
      if (!this.drag.moved && Math.hypot(dx, dy) < 7) return;
      if (this.app.view !== 'ops' || this.app.modal) return;
      this.drag.moved = true;
      this.opsCenter.x = clamp(this.opsCenter.x - (pointer.x - pointer.prevPosition.x) / cam.zoom, 0, WORLD.width);
      this.opsCenter.y = clamp(this.opsCenter.y - (pointer.y - pointer.prevPosition.y) / cam.zoom, 0, WORLD.height);
      this.opsAdjusted = true;
    });
    this.input.on('pointerup', (pointer: Phaser.Input.Pointer) => {
      const drag = this.drag;
      this.drag = null;
      if (!drag || drag.moved) return;
      const cam = this.cameras.main;
      const world = cam.getWorldPoint(pointer.x, pointer.y);
      const pos = { x: world.x, y: world.y };
      const event = pointer.event as MouseEvent | undefined;
      const secondary = drag.button === 2 || !!event?.shiftKey;
      this.app.worldClick(pos, secondary, this.hitTest(pos));
      if (!secondary && this.app.view === 'field' && !this.app.modal && this.app.targeting === null) {
        this.rings.push({ pos, born: this.app.now, life: 0.5, color: 0xffffff, maxRadius: 26 });
      }
    });
    this.input.on('wheel', (pointer: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number) => {
      if (this.app.view !== 'ops' || this.app.modal) return;
      this.zoomOps(Math.exp(-dy * 0.0014), { x: pointer.x, y: pointer.y });
    });
  }

  private fitZoom(): number {
    const i = this.app.insets;
    const w = Math.max(160, this.scale.width - i.left - i.right - 28);
    const h = Math.max(160, this.scale.height - i.top - i.bottom - 28);
    return Math.min(w / WORLD.width, h / WORLD.height);
  }

  private zoomOps(factor: number, anchor: { x: number; y: number } | null): void {
    const cam = this.cameras.main;
    const before = anchor ? cam.getWorldPoint(anchor.x, anchor.y) : null;
    const fit = this.fitZoom();
    const next = clamp(this.opsZoom * factor, fit, 1.1);
    if (before && anchor) {
      // Keep the world point under the cursor where it is.
      const cx = this.scale.width / 2;
      const cy = this.scale.height / 2;
      const shift = this.opsShift(next);
      this.opsCenter.x = clamp(before.x - (anchor.x - cx) / next + shift.x, 0, WORLD.width);
      this.opsCenter.y = clamp(before.y - (anchor.y - cy) / next + shift.y, 0, WORLD.height);
    }
    this.opsZoom = next;
    this.opsAdjusted = next > fit * 1.02;
    if (!this.opsAdjusted) this.opsCenter = { x: WORLD.width / 2, y: WORLD.height / 2 };
  }

  /** How far the map's centre sits from the screen centre, in world units, because HUD panels cover part of the screen. */
  private opsShift(zoom: number): Vec {
    const i = this.app.insets;
    return { x: (i.left - i.right) / 2 / zoom, y: (i.top - i.bottom) / 2 / zoom };
  }

  private hitTest(pos: Vec): { landmark: LandmarkId | null; zone: ZoneId | null } {
    const zoom = this.cameras.main.zoom;
    let landmark: LandmarkId | null = null;
    let best = 26 / zoom;
    for (const id of Object.keys(LANDMARKS) as LandmarkId[]) {
      const l = LANDMARKS[id];
      if (l.kind === 'zone') continue;
      const building = BUILDINGS.find((b) => b.id === id);
      const reach = building ? Math.max(best, building.width / 2) : best;
      const d = dist(l.pos, pos);
      if (d < reach && (landmark === null || d < dist(LANDMARKS[landmark].pos, pos))) landmark = id;
    }
    if (landmark) best = 0;
    return { landmark, zone: zoneAt(pos)?.id ?? null };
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
    this.updateCamera(dt, s);
    this.syncActors(s);
    this.syncScenery(s);
    this.drawDecals(s);
    this.drawOps(s);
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
    if (!this.opsAdjusted) {
      this.opsZoom = fit;
      this.opsCenter = { x: WORLD.width / 2, y: WORLD.height / 2 };
    }
    this.opsZoom = Math.max(this.opsZoom, fit);
    const fz = this.fieldZoom();
    const zoom = Math.exp(Math.log(fz) * (1 - e) + Math.log(this.opsZoom) * e);

    const halfW = cam.width / 2 / fz;
    const halfH = cam.height / 2 / fz;
    const p = s.player.pos;
    // The HUD covers the top and bottom of the screen, so the camera may run that far past the
    // edge of the world. Otherwise the patroller ends up underneath the ability bar at the base.
    const narrow = cam.width < 720;
    const over = { top: (narrow ? 190 : 90) / fz, bottom: (narrow ? 210 : 150) / fz };
    const fx = WORLD.width > halfW * 2 ? clamp(p.x, halfW, WORLD.width - halfW) : WORLD.width / 2;
    const fy = WORLD.height > halfH * 2 ? clamp(p.y, halfH - over.top, WORLD.height - halfH + over.bottom) : WORLD.height / 2;
    const shift = this.opsShift(this.opsZoom);
    const ox = this.opsCenter.x - shift.x;
    const oy = this.opsCenter.y - shift.y;

    cam.setZoom(zoom);
    cam.centerOn(fx + (ox - fx) * e, fy + (oy - fy) * e);
    app.camera = { zoom, x: cam.midPoint.x, y: cam.midPoint.y, blend: e };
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
    } else {
      const frame = p.channel || digging ? 'lead-kneel' : `lead-${back ? 'b' : 'f'}-${p.moving ? step : 0}`;
      this.setFrame(this.player, frame);
      this.place(this.player, p.pos, k, f.player < 0);
    }
    this.player.setVisible(p.mode !== 'snowcat');
    this.playerShadow.setVisible(p.mode !== 'snowcat').setPosition(p.pos.x + 4, p.pos.y + 1).setScale((p.mode === 'snowmobile' ? 1.5 : 0.8) * k * 0.5);

    if (Math.abs(s.snowmobile.facing.x) > 0.25) f.snowmobile = s.snowmobile.facing.x > 0 ? 1 : -1;
    this.snowmobile.setVisible(p.mode !== 'snowmobile');
    this.place(this.snowmobile, s.snowmobile.pos, k, f.snowmobile < 0);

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
    this.moxieBubble.setVisible(!!bubble && !m.aboard);
    if (bubble) {
      this.setFrame(this.moxieBubble, bubble);
      const bob = this.app.settings.reducedMotion ? 0 : Math.sin(this.animT * 5) * 2;
      this.moxieBubble.setPosition(m.pos.x, m.pos.y - 40 * k + bob).setScale(k / SUPERSAMPLE);
    }
    this.moxieBark.setVisible(barking && !m.aboard && (m.state === 'alert' || m.state === 'interest'));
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
    const riding = t.state === 'traveling' || t.state === 'responding';
    const working = t.state === 'rechecking' || (t.state === 'on-scene' && !!s.search.strike && !s.patient && dist(t.pos, s.search.strike) < 80);
    this.setFrame(this.tomas, riding ? 'snowmobile-tomas' : working ? 'tomas-kneel' : `tomas-f-${t.state === 'on-scene' && dist(t.pos, s.search.strike ?? s.player.pos) > 64 ? step : 0}`);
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

    // Drone
    const d = s.drone.pos;
    this.drone.setVisible(!!d);
    this.droneShadow.setVisible(!!d);
    if (d) {
      const hover = this.app.settings.reducedMotion ? 0 : Math.sin(this.animT * 6) * 3;
      this.drone.setPosition(d.x, d.y - 96 + hover).setScale(Math.min(k, 2.6) / SUPERSAMPLE);
      this.droneShadow.setPosition(d.x + 12, d.y).setScale(0.45);
    }

    // Patient
    const patient = s.patient;
    this.patient.setVisible(!!patient && patient.carrier === 'snow');
    this.sled.setVisible(!!patient && patient.carrier === 'sled');
    if (patient?.carrier === 'snow') this.place(this.patient, patient.pos, k);
    if (patient?.carrier === 'sled') this.place(this.sled, patient.pos, k, f.player < 0);

    // Guests
    const gk = clamp(0.2 / this.cameras.main.zoom, 1, 2);
    s.guests.forEach((g, i) => {
      const view = this.guests[i];
      if (!view) return;
      const variant = g.variant % 4;
      const onLift = g.state === 'lift';
      view.chair.setVisible(onLift);
      if (onLift) {
        const lift = this.cableLift(g.pos.y);
        view.chair.setPosition(g.pos.x - 27, g.pos.y - lift).setDepth(g.pos.y + 1);
        this.setFrame(view.body, `guest-${variant}-sit`);
        view.body.setPosition(g.pos.x - 29, g.pos.y - lift + 62).setScale(0.82 / SUPERSAMPLE).setDepth(g.pos.y + 2);
        return;
      }
      const frame = g.state === 'shaken' ? `guest-${variant}-sit` : `guest-${variant}-${g.state === 'skiing' ? Math.floor(this.animT * 5 + i) % 2 : 0}`;
      this.setFrame(view.body, frame);
      this.place(view.body, g.pos, gk * 0.92, g.facing.x < 0);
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
      item.img.setVisible(visible);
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

    // Route being followed.
    const route = this.app.route;
    if (route.length > 0 && s.player.moveTarget) {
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

    // Short-lived rings: probe pings and click feedback.
    this.rings = this.rings.filter((ring) => this.app.now - ring.born < ring.life);
    for (const ring of this.rings) {
      const t = (this.app.now - ring.born) / ring.life;
      g.lineStyle(Math.max(4, 2.5 * px) * (1 - t * 0.5), ring.color, 1 - t);
      g.strokeCircle(ring.pos.x, ring.pos.y, 10 + ring.maxRadius * t);
    }
  }

  private zoneStyle(s: MissionState, id: ZoneId): ZoneStatus | 'boundary' {
    return ZONES[id].kind === 'boundary' ? 'boundary' : s.zones[id].status;
  }

  private drawOps(s: MissionState): void {
    const g = this.ops;
    g.clear();
    const e = this.app.camera.blend;
    if (e < 0.02) return;
    const zoom = this.cameras.main.zoom;
    const px = 1 / zoom;
    g.setAlpha(e);

    // Trails, drawn over the painted ground so the network reads at map scale.
    for (const edge of EDGES) {
      const pts = smoothPath(edge.points, 3);
      if (edge.kind === 'groomed') {
        g.lineStyle(5 * px, 0x23406f, 0.85);
        g.strokePoints(pts, false);
        g.lineStyle(2.4 * px, 0xffffff, 1);
        g.strokePoints(pts, false);
      } else if (edge.kind === 'cat-track') {
        g.lineStyle(4.4 * px, 0x23406f, 0.8);
        g.strokePoints(pts, false);
        g.lineStyle(2 * px, hex(PAL.amber), 1);
        this.dashedLine(g, pts, 9 * px, 5 * px);
      } else {
        g.lineStyle(1.8 * px, 0x23406f, 0.9);
        this.dashedLine(g, pts, 3 * px, 4 * px);
      }
    }
    g.lineStyle(2.4 * px, hex(PAL.ink), 0.95);
    g.lineBetween(LIFT.base.x, LIFT.base.y, LIFT.top.x, LIFT.top.y);
    for (const t of LIFT_TOWERS) {
      g.fillStyle(t.number === 3 ? hex(PAL.amber) : 0xf1f5fb, 1);
      g.fillCircle(t.pos.x, t.pos.y, (t.number === 3 ? 5.5 : 3.6) * px);
      g.lineStyle(1.6 * px, hex(PAL.ink), 1);
      g.strokeCircle(t.pos.x, t.pos.y, (t.number === 3 ? 5.5 : 3.6) * px);
    }

    for (const id of Object.keys(ZONES) as ZoneId[]) {
      const style = this.zoneStyle(s, id);
      const color = STATUS_COLOR[style];
      const pts = ZONES[id].polygon as Vec[];
      const hatch = this.hatches.get(id) as { a: [Vec, Vec][]; b: [Vec, Vec][] };
      const selected = this.app.selection.zone === id;
      const cannonTarget = this.app.targeting === 'cannon' && ZONES[id].cannonPreset;

      if (style !== 'open') {
        g.fillStyle(color, style === 'rechecked' ? 0.1 : 0.16);
        g.fillPoints(pts, true);
        // Pattern as well as colour: one direction for closed, crossed for unverified or out of bounds.
        g.lineStyle(1.3 * px, color, 0.8);
        if (style === 'rechecked') {
          hatch.a.forEach((line, i) => {
            if (i % 2 === 0) this.dashedLine(g, line, 5 * px, 7 * px);
          });
        } else {
          for (const line of hatch.a) g.lineBetween(line[0].x, line[0].y, line[1].x, line[1].y);
          if (style !== 'closed') for (const line of hatch.b) g.lineBetween(line[0].x, line[0].y, line[1].x, line[1].y);
        }
      }
      g.lineStyle((selected ? 6 : 4.5) * px, hex(PAL.ink), 0.9);
      g.strokePoints(pts, true);
      g.lineStyle((selected ? 3.6 : 2.4) * px, selected ? 0xffffff : color, 1);
      if (style === 'open' || style === 'boundary' || style === 'rechecked') g.strokePoints(pts, true);
      else this.dashedLine(g, closed(pts), (style === 'closed' ? 12 : 5) * px, 5 * px);

      if (cannonTarget) {
        const pulse = this.app.settings.reducedMotion ? 1 : 0.6 + 0.4 * Math.sin(this.animT * 5);
        g.lineStyle(5 * px, hex(PAL.amber), pulse);
        g.strokePoints(pts, true);
        const from = LANDMARKS['ridge-cannon'].pos;
        g.lineStyle(2 * px, hex(PAL.amber), 0.9);
        this.dashedLine(g, [from, ZONES[id].flowPath[0]], 6 * px, 5 * px);
      }
    }

    // Trails buried by dense debris.
    for (const debris of s.debris) {
      if (debris.coverage <= 0.5) continue;
      for (const edge of EDGES) {
        const hit = edge.points.find((p) => pointInPolygon(p, debris.polygon));
        if (!hit) continue;
        g.lineStyle(3 * px, 0xe5484d, 1);
        g.lineBetween(hit.x - 7 * px, hit.y - 7 * px, hit.x + 7 * px, hit.y + 7 * px);
        g.lineBetween(hit.x - 7 * px, hit.y + 7 * px, hit.x + 7 * px, hit.y - 7 * px);
      }
    }

    const sel = this.app.selection.landmark;
    if (sel) {
      const pos = LANDMARKS[sel].pos;
      g.lineStyle(3 * px, 0xffffff, 1);
      this.dashedCircle(g, pos, 20 * px, 10, this.app.settings.reducedMotion ? 0 : this.animT);
    }

    // You are here.
    const p = s.player.pos;
    const pulse = this.app.settings.reducedMotion ? 0.5 : (Math.sin(this.animT * 3) + 1) / 2;
    g.lineStyle(2.4 * px, 0xffffff, 0.95);
    g.strokeCircle(p.x, p.y - 8 * px, (17 + pulse * 5) * px);
    g.lineStyle(1.6 * px, hex(PAL.patrolRed), 1);
    g.strokeCircle(p.x, p.y - 8 * px, (14 + pulse * 5) * px);
  }

  private updateLabels(s: MissionState): void {
    const cam = this.cameras.main;
    const zoom = cam.zoom;
    const e = this.app.camera.blend;
    const px = 1 / zoom;
    for (const label of this.labels) {
      const chosen = (label.landmark !== null && (this.app.selection.landmark === label.landmark || s.waypoint?.landmarkId === label.landmark)) || (label.zone !== null && this.app.selection.zone === label.zone);
      const opsVisible = e > 0.5 && (zoom >= label.minZoom || chosen);
      const fieldVisible = e <= 0.5 && label.field;
      label.text.setVisible(opsVisible || fieldVisible);
      if (!label.text.visible) continue;
      label.text.setPosition(label.pos.x, label.pos.y + label.offsetPx * px).setScale(px);
      label.text.setAlpha(e > 0.5 ? 1 : 0.9);
    }
    // Zone names stay whole when the map runs to the edge of a narrow screen.
    const view = cam.worldView;
    for (const label of this.zoneLabels.values()) {
      const half = (label.text.width / 2 + 6) * px;
      if (view.width > half * 2) label.text.x = clamp(label.pos.x, view.x + half, view.right - half);
    }
    for (const id of Object.keys(ZONES) as ZoneId[]) {
      const label = this.zoneLabels.get(id) as Label;
      const z = s.zones[id];
      const boundary = ZONES[id].kind === 'boundary';
      const status = boundary ? 'OUT OF BOUNDS' : STATUS_TEXT[z.status];
      const icon = boundary ? '✕' : z.status === 'open' ? '○' : z.status === 'closed' ? '✕' : z.status === 'needs-recheck' ? '?' : '✓';
      const text = `${ZONES[id].name}\n${icon} ${status}`;
      if (label.text.text !== text) label.text.setText(text);
      const style = this.zoneStyle(s, id);
      label.text.setColor(style === 'open' ? '#c9fff5' : style === 'closed' ? '#ffd0d2' : style === 'needs-recheck' ? '#ffe2a8' : style === 'rechecked' ? '#cfe6ff' : '#ffc4c9');
    }

    // On a small map the long boundary label slides down its gully rather than sit on its neighbour's name.
    for (const [id, label] of this.zoneLabels) {
      if (ZONES[id].kind !== 'boundary' || !label.text.visible) continue;
      const mine = label.text.getBounds();
      const lowest = ZONES[id].anchor.y + 150;
      for (const [otherId, other] of this.zoneLabels) {
        if (otherId === id || !other.text.visible) continue;
        const theirs = other.text.getBounds();
        if (mine.right > theirs.x && mine.x < theirs.right && mine.bottom > theirs.y && mine.y < theirs.bottom) {
          label.text.y = Math.min(lowest, label.text.y + (theirs.bottom - mine.y) + 4 * px);
        }
      }
    }

    // Actor names sit above the figure, so they stay clear of the place names printed below buildings.
    const k = this.actorScale();
    const show = (key: string, pos: Vec | null, lift: number, above = 0): void => {
      const text = this.actorLabels.get(key);
      if (!text) return;
      const visible = !!pos && e > 0.5;
      text.setVisible(visible);
      if (!pos || !visible) return;
      if (above > 0) text.setOrigin(0.5, 1).setPosition(pos.x, pos.y - above * k - 2 * px).setScale(px);
      else text.setOrigin(0.5, 0).setPosition(pos.x, pos.y + lift * px).setScale(px);
    };
    show('You', s.player.pos, 0, s.player.mode === 'snowcat' ? 58 : 46);
    show('Moxie', s.moxie.aboard || dist(s.moxie.pos, s.player.pos) < 60 * px ? null : s.moxie.pos, 0, 30);
    show('Tomas', dist(s.tomas.pos, s.player.pos) < 60 * px ? null : s.tomas.pos, 0, 44);
    show('Snowcat', s.player.mode === 'snowcat' ? null : s.cat.pos, 0, 58);
    show('Helicopter', s.heli.state === 'inbound' || s.heli.state === 'landed' ? s.heli.pos : null, 0, 50);
    show('Patient', s.patient && (s.patient.carrier === 'snow' || s.patient.carrier === 'sled') && dist(s.patient.pos, s.player.pos) > 60 * px ? s.patient.pos : null, 0, 22);
    const area = s.incident && !s.patient ? s.incident.searchArea : null;
    show('Search area', area ? { x: area.center.x, y: area.center.y + area.radius } : null, 4);
    show('Last seen', s.incident && !s.patient ? s.incident.lastKnown : null, 14);
  }

  private updateWeather(s: MissionState, dt: number): void {
    const w = this.scale.width;
    const h = this.scale.height;
    const cam = this.cameras.main;
    const reduced = this.app.settings.reducedMotion;
    // Screen-space objects are scaled by the camera zoom, so undo it.
    const inv = 1 / cam.zoom;
    const fogAlpha = clamp((1 - s.weather.visibility) * 0.62, 0, 0.5);
    this.fog.setAlpha(fogAlpha);
    this.fog.setScale(inv).setPosition((w - w * inv) / 2, (h - h * inv) / 2);

    const active = Math.round(FLAKES * clamp(0.18 + s.weather.snowRate * 0.82, 0, 1) * (reduced ? 0.3 : 1));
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
      // Thin the snow on the operations map so it stays a map.
      const map = this.app.camera.blend;
      flake.img
        .setPosition(sx, sy)
        .setScale(flake.size * inv * (0.7 + s.weather.snowRate * 0.5) * (1 - map * 0.45))
        .setAlpha((0.55 + flake.size * 0.25) * (1 - map * 0.6));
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
        break;
      case 'vehicle':
        if (event.what === 'heli-landed') this.burst(this.app.sim.state.heli.pos, 10, 170, 3);
        break;
      default:
        break;
    }
  }
}
