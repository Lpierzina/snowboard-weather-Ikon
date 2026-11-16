// The HTML HUD. It reads the shared simulation state through the App, renders
// markup every frame and patches it in, and turns clicks into App calls.

import type { App } from '../app/app';
import { spriteCanvas } from '../game/art/atlas';
import { PAL } from '../game/art/palette';
import type { LandmarkId, ZoneId } from '../sim/resort';
import { EDGES, LANDMARKS, MANAGED_ZONE_IDS, WORLD, ZONES } from '../sim/resort';
import type { AbilityId } from '../sim/types';
import { morph } from './morph';
import * as panels from './panels';

const NARROW = 720;
const MINIMAP = { w: 150, h: 225 };

const PORTRAITS: Record<string, { sprite: string; focusY: number }> = {
  lead: { sprite: 'lead-f-0', focusY: 0.02 },
  moxie: { sprite: 'moxie-sit', focusY: 0.1 },
  tomas: { sprite: 'tomas-f-0', focusY: 0.02 },
  ines: { sprite: 'snowcat', focusY: 0.4 },
  flight: { sprite: 'heli', focusY: 0.5 },
  patient: { sprite: 'guest-1-sit', focusY: 0.1 },
};

export class Hud {
  private readonly root: HTMLElement;
  private readonly slots: Record<string, HTMLElement> = {};
  private readonly minimap: HTMLCanvasElement;
  private trackerOpen = window.innerWidth >= NARROW;
  private radioOpen = false;
  /** Narrow screens: the briefing sheet folded down to its header. Remembered for the shift. */
  private briefingMin = false;
  /** Narrow screens: the zone or landmark sheet folded down. Opens again with each new selection. */
  private infoMin = false;
  private infoKey = '';
  private generation = -1;
  private minimapAt = -1;
  private overlayKey = '';
  private lastPhase = '';

  constructor(
    private readonly app: App,
    root: HTMLElement,
  ) {
    this.root = root;
    for (const name of ['top', 'left', 'right', 'bottom', 'radio', 'toasts', 'edges', 'maptools', 'overlay']) {
      const el = document.createElement('div');
      el.className = `hud-${name}`;
      root.appendChild(el);
      this.slots[name] = el;
    }
    this.minimap = document.createElement('canvas');
    this.minimap.width = MINIMAP.w;
    this.minimap.height = MINIMAP.h;
    this.minimap.className = 'minimap__canvas';
    this.paintPortraits();
    this.bind();
  }

  private paintPortraits(): void {
    const style = this.root.style;
    for (const [key, p] of Object.entries(PORTRAITS)) {
      try {
        const sprite = spriteCanvas(p.sprite, 1);
        const size = 96;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
        const wide = sprite.width > sprite.height;
        const scale = wide ? (size * 0.92) / sprite.width : (size * 1.5) / sprite.height;
        const w = sprite.width * scale;
        const h = sprite.height * scale;
        ctx.drawImage(sprite, (size - w) / 2, wide ? (size - h) / 2 : size * 0.1 - h * p.focusY, w, h);
        style.setProperty(`--portrait-${key}`, `url(${canvas.toDataURL()})`);
      } catch {
        // A missing sprite leaves the frame's plain backing colour.
      }
    }
  }

  private bind(): void {
    const app = this.app;
    this.root.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
      if (!el) return;
      app.sound.unlock();
      this.act(el);
      // Mouse users should not leave focus parked on a HUD button, or the next Space or Enter would press it again.
      if (e.detail > 0 && !el.closest('.overlay')) el.blur();
    });
    this.root.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('[data-act="interact"]')) app.holdInteract = true;
    });
    const release = (): void => {
      app.holdInteract = false;
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private act(el: HTMLElement): void {
    const app = this.app;
    const d = el.dataset;
    switch (d.act) {
      case 'view':
        app.toggleView();
        break;
      case 'pause':
        app.togglePause();
        break;
      case 'help':
        if (app.overlay !== 'stormboard') app.overlay = 'help';
        break;
      case 'settings':
        if (app.overlay !== 'stormboard') app.overlay = 'settings';
        break;
      case 'close-overlay':
        app.closeOverlay();
        break;
      case 'restart':
        app.restart(d.seed ?? app.seed);
        break;
      case 'ability':
        app.useAbility(d.id as AbilityId);
        break;
      case 'interact':
        app.interact();
        break;
      case 'report':
        app.reportTerrainSet();
        break;
      case 'zone':
        app.zoneAction(d.action ?? '', d.zone as ZoneId);
        break;
      case 'landmark-waypoint':
        app.landmarkWaypoint(d.id as LandmarkId);
        break;
      case 'deselect':
        app.selection = { zone: null, landmark: null };
        break;
      case 'stage':
        app.decideSnowcat(d.staged === '1');
        break;
      case 'head-out':
        app.headOut();
        break;
      case 'dialog-ok':
        app.confirmDialog();
        break;
      case 'dialog-cancel':
        app.cancelDialog();
        break;
      case 'set': {
        const on = d.value === '1';
        if (d.key === 'sound') app.saveSettings({ sound: on });
        else if (d.key === 'reducedMotion') app.saveSettings({ reducedMotion: on, ...(on ? { shake: 'off' as const } : {}) });
        else if (d.key === 'shake') app.saveSettings({ shake: on ? 'subtle' : 'off' });
        break;
      }
      case 'hint-ok':
        app.saveSettings({ hintSeen: true });
        break;
      case 'ride':
        app.rideToWaypoint();
        break;
      case 'clear-waypoint':
        app.clearWaypoint();
        break;
      case 'zoom':
        app.zoomSteps += Number(d.dir) || 0;
        break;
      case 'fit':
        app.fitResort();
        break;
      case 'panel-toggle':
        if (app.selection.zone || app.selection.landmark) this.infoMin = !this.infoMin;
        else this.briefingMin = !this.briefingMin;
        break;
      case 'tracker-toggle':
        this.trackerOpen = !this.trackerOpen;
        break;
      case 'radio-toggle':
        this.radioOpen = !this.radioOpen;
        break;
      case 'minimap':
        app.setView('ops');
        break;
      default:
        break;
    }
  }

  render(): void {
    const app = this.app;
    const s = app.sim.state;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const narrow = width < NARROW;
    const ops = app.view === 'ops';
    const briefing = s.phase === 'briefing';

    if (app.generation !== this.generation) {
      this.generation = app.generation;
      this.briefingMin = false;
    }
    const infoKey = app.selection.zone ?? app.selection.landmark ?? '';
    if (infoKey !== this.infoKey) {
      this.infoKey = infoKey;
      this.infoMin = false;
    }
    let panel = '';
    let folded = false;
    if (ops && app.overlay !== 'stormboard' && s.phase !== 'debrief') {
      if (app.selection.zone) {
        folded = narrow && this.infoMin;
        panel = panels.zonePanel(app, app.selection.zone, folded);
      } else if (app.selection.landmark) {
        folded = narrow && this.infoMin;
        panel = panels.landmarkPanel(app, app.selection.landmark, folded);
      } else if (briefing) {
        folded = narrow && this.briefingMin;
        panel = panels.briefingPanel(app, folded);
      }
    }
    // A folded panel is one header row: the map, the ability bar and the map tools stay in use around it.
    const hasPanel = panel !== '' && !folded;
    // On a narrow screen the tracker folds back to its one-line objective whenever the phase changes.
    if (s.phase !== this.lastPhase) {
      this.lastPhase = s.phase;
      if (narrow) this.trackerOpen = false;
    }

    this.root.className = `hud ${narrow ? 'hud--narrow' : 'hud--wide'} hud--${app.view} hud--${s.phase}${hasPanel ? ' hud--panel' : ''}${folded ? ' hud--panel-min' : ''}${app.settings.reducedMotion ? ' hud--still' : ''}${s.paused ? ' hud--paused' : ''}`;

    morph(this.slots.top, panels.statusBar(app) + panels.topButtons(app));
    morph(this.slots.left, panels.party(app));

    const showTracker = !briefing && s.phase !== 'debrief';
    const showMinimap = !ops && !narrow && !briefing;
    morph(
      this.slots.right,
      `${showTracker ? panels.tracker(app, this.trackerOpen && !(narrow && hasPanel)) : ''}${narrow && !briefing && !hasPanel ? panels.radio(app, this.radioOpen) : ''}${showMinimap ? '<button type="button" class="minimap" data-act="minimap" data-static aria-label="Open the operations map (M)"></button>' : ''}${panel}`,
    );
    if (showMinimap) {
      const holder = this.slots.right.querySelector('.minimap');
      if (holder && this.minimap.parentElement !== holder) holder.appendChild(this.minimap);
      if (app.now - this.minimapAt > 0.2 || app.now < this.minimapAt) {
        this.minimapAt = app.now;
        this.drawMinimap();
      }
    }

    const hint = !app.settings.hintSeen && !app.modal && !briefing ? panels.hintCard() : '';
    morph(this.slots.bottom, `${hint}${panels.prompt(app)}${panels.abilityBar(app)}`);
    const mapTools = app.modal ? '' : panels.mapTools(app);
    morph(this.slots.radio, narrow ? '' : mapTools + panels.radio(app, this.radioOpen));
    morph(this.slots.toasts, panels.toasts(app));
    morph(this.slots.edges, panels.edgeMarkers(app, width, height));
    morph(this.slots.maptools, narrow ? mapTools : '');

    let overlay = '';
    let key = '';
    if (app.dialog) {
      overlay = panels.dialogOverlay(app);
      key = `dialog:${app.dialog.title}`;
    } else if (app.overlay === 'stormboard') {
      overlay = panels.stormBoard(app);
      key = `board:${app.generation}`;
    } else if (app.overlay === 'help') {
      overlay = panels.helpOverlay();
      key = 'help';
    } else if (app.overlay === 'settings') {
      overlay = panels.settingsOverlay(app);
      key = 'settings';
    } else if (s.phase === 'debrief') {
      overlay = panels.debriefOverlay(app);
      key = `debrief:${app.generation}`;
    } else if (s.paused) {
      overlay = panels.pauseOverlay(app);
      key = 'pause';
    }
    morph(this.slots.overlay, overlay);
    if (key !== this.overlayKey) {
      this.overlayKey = key;
      if (key) {
        const first = this.slots.overlay.querySelector<HTMLElement>('.btn--primary');
        first?.focus({ preventScroll: true });
        this.slots.overlay.querySelector('.debrief, .board, .sheet')?.scrollTo(0, 0);
      } else if (document.activeElement instanceof HTMLElement && this.root.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    }

    this.measureInsets(narrow, width, briefing);
  }

  /**
   * Tell the scene which part of the screen the HUD covers so the operations map can fit the resort into what is left.
   * The insets do not depend on whether an info panel is open, so opening or closing one never moves the map:
   * the right-hand column is always reserved on a wide screen, and a narrow screen's bottom sheet can be folded away.
   */
  private measureInsets(narrow: boolean, width: number, briefing: boolean): void {
    const insets = this.app.insets;
    const top = this.slots.top.getBoundingClientRect();
    const left = this.slots.left.getBoundingClientRect();
    this.app.mapAtTop = narrow;
    const floating: App['hudRects'] = [];
    for (const slot of [this.slots.maptools, this.slots.radio]) {
      for (const el of Array.from(slot.children)) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) floating.push({ x: r.left, y: r.top, w: r.width, h: r.height });
      }
    }
    this.app.hudRects = floating;
    if (narrow) {
      insets.left = 0;
      insets.right = 0;
      // Below the status and crew strips, and below the one-line objective and radio once the shift is under way.
      insets.top = Math.max(top.bottom, left.bottom) + 4 + (briefing ? 0 : 68);
      insets.bottom = 70;
    } else {
      insets.left = left.right;
      insets.right = Math.min(392, Math.max(0, width - left.right - 320));
      insets.top = top.bottom;
      insets.bottom = 96;
    }
  }

  private drawMinimap(): void {
    const app = this.app;
    const s = app.sim.state;
    const ctx = this.minimap.getContext('2d') as CanvasRenderingContext2D;
    const k = MINIMAP.w / WORLD.width;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, MINIMAP.w, MINIMAP.h);
    if (app.ground) ctx.drawImage(app.ground, 0, 0, MINIMAP.w, MINIMAP.h);
    ctx.scale(k, k);
    ctx.lineJoin = 'round';

    for (const e of EDGES) {
      ctx.strokeStyle = e.kind === 'groomed' ? 'rgba(255,255,255,0.75)' : e.kind === 'cat-track' ? 'rgba(255,196,110,0.8)' : 'rgba(150,200,255,0.7)';
      ctx.lineWidth = 16;
      ctx.beginPath();
      e.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.stroke();
    }
    for (const id of Object.keys(ZONES) as ZoneId[]) {
      const z = ZONES[id];
      const status = s.zones[id].status;
      const managed = (MANAGED_ZONE_IDS as readonly string[]).includes(id);
      const color = !managed ? PAL.danger : status === 'open' ? PAL.teal : status === 'closed' ? PAL.danger : status === 'needs-recheck' ? PAL.amber : PAL.mark;
      ctx.beginPath();
      z.polygon.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.globalAlpha = status === 'open' && managed ? 0.12 : 0.34;
      ctx.fillStyle = color;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = color;
      ctx.lineWidth = 22;
      if (status !== 'open' || !managed) ctx.setLineDash([60, 40]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    for (const d of s.debris) {
      ctx.beginPath();
      d.polygon.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fillStyle = 'rgba(120,140,180,0.75)';
      ctx.fill();
    }
    const dot = (p: { x: number; y: number }, r: number, fill: string, stroke: string = PAL.ink): void => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 14;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    };
    for (const id of ['base-lodge', 'timberline-cache', 'tower-three'] as LandmarkId[]) {
      const p = LANDMARKS[id].pos;
      ctx.fillStyle = PAL.window;
      ctx.strokeStyle = PAL.ink;
      ctx.lineWidth = 12;
      ctx.fillRect(p.x - 34, p.y - 34, 68, 68);
      ctx.strokeRect(p.x - 34, p.y - 34, 68, 68);
    }
    if (s.incident && !s.patient) {
      ctx.beginPath();
      ctx.arc(s.incident.searchArea.center.x, s.incident.searchArea.center.y, s.incident.searchArea.radius, 0, Math.PI * 2);
      ctx.strokeStyle = PAL.danger;
      ctx.lineWidth = 24;
      ctx.setLineDash([50, 40]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (s.mark) dot(ZONES[s.mark].anchor, 60, PAL.mark);
    if (s.waypoint) {
      const p = s.waypoint.pos;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 110);
      ctx.lineTo(p.x + 80, p.y);
      ctx.lineTo(p.x, p.y + 110);
      ctx.lineTo(p.x - 80, p.y);
      ctx.closePath();
      ctx.fillStyle = PAL.amber;
      ctx.fill();
      ctx.lineWidth = 16;
      ctx.strokeStyle = PAL.ink;
      ctx.stroke();
    }
    if (s.cat.state !== 'driven') dot(s.cat.pos, 52, PAL.catOrange);
    dot(s.tomas.pos, 44, PAL.heliBlue);
    if (!s.moxie.aboard) dot(s.moxie.pos, 44, PAL.moxieCoat);
    dot(s.player.pos, 62, PAL.patrolRed, '#ffffff');
  }
}
