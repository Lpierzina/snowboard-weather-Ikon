// The HTML HUD. It reads the shared simulation state through the App, renders
// markup every frame and patches it in, and turns clicks into App calls.

import type { App } from '../app/app';
import type { CameraFrame, CameraPreview, CameraSubject, PhotoSubject } from '../app/camera';
import { ABILITY_SUBJECT, CAMERA_TIMING, CameraDirector, SUBJECT_ORDER, shotFor } from '../app/camera';
import type { Layout } from '../app/touch';
import { layoutOf, stickVector } from '../app/touch';
import { spriteCanvas } from '../game/art/atlas';
import { PAL } from '../game/art/palette';
import { droneAirborne } from '../sim/drone';
import type { LandmarkId, ZoneId } from '../sim/resort';
import { EDGES, LANDMARKS, MANAGED_ZONE_IDS, WORLD, ZONES } from '../sim/resort';
import type { RideTuning } from '../sim/riding';
import type { AbilityId, StationId, TourMarkerKind } from '../sim/types';
import type { CameraForm, CameraPlacement } from './camera-view';
import { CAMERA_CARD_H, CAMERA_SHORT_H, CameraView, cameraPanelHeight } from './camera-view';
import { morph } from './morph';
import * as panels from './panels';
import { playgroundDeck, playgroundPanel, rideLine } from './playground-panels';
import { tourMusterPanel, tourPlanPanel, tourRosterPanel } from './tour-panels';

const MINIMAP = { w: 150, h: 225 };
/** A finger may slide this far on a button and still press it. */
const PRESS_SLOP = 14;

/** The camera's timers run on the wall clock: a hover should take as long on a slow frame as on a fast one. */
const camNow = (): number => performance.now() / 1000;

interface CameraTarget {
  el: HTMLElement;
  subject: CameraSubject;
  ability: AbilityId | null;
}

const PORTRAITS: Record<string, { sprite: string; focusY: number }> = {
  lead: { sprite: 'lead-f-0', focusY: 0.02 },
  moxie: { sprite: 'moxie-sit', focusY: 0.1 },
  tomas: { sprite: 'tomas-f-0', focusY: 0.02 },
  ines: { sprite: 'snowcat', focusY: 0.4 },
  flight: { sprite: 'heli', focusY: 0.5 },
  patient: { sprite: 'guest-1-sit', focusY: 0.1 },
  drone: { sprite: 'drone', focusY: 0.5 },
  people: { sprite: 'sheltered', focusY: 0.5 },
  group: { sprite: 'skier-4-f', focusY: 0.02 },
};

export class Hud {
  private readonly root: HTMLElement;
  private readonly slots: Record<string, HTMLElement> = {};
  private readonly minimap: HTMLCanvasElement;
  private readonly stick: HTMLElement;
  private readonly knob: HTMLElement;
  private trackerOpen: boolean;
  private radioOpen = false;
  /** Touch: the tray that holds every ability. */
  private trayOpen = false;
  /** Narrow screens: the briefing sheet folded down to its header. Remembered for the shift. */
  private briefingMin = false;
  /** Narrow screens: the zone or landmark sheet folded down. Opens again with each new selection. */
  private infoMin = false;
  private infoKey = '';
  private generation = -1;
  private minimapAt = -1;
  private overlayKey = '';
  private lastPhase = '';
  /** The pointer that holds the thumbstick, and the pointer that holds the action button. */
  private stickPointer: number | null = null;
  private holdPointer: number | null = null;
  /** Touch presses in progress on HUD buttons, by pointer, so two thumbs can press two things. */
  private readonly presses = new Map<number, { el: HTMLElement; x: number; y: number }>();
  private lastTouchPress = -1e9;
  /** Compact touch layouts: the newest radio call, shown until this time, and the last one the player has seen in the log. */
  private radioSeen = 0;
  private radioHeard = 0;
  private radioFreshUntil = 0;
  /** The Patrol Camera: what it shows, its panel, and what the pointer and the keyboard focus are resting on. */
  private readonly director = new CameraDirector();
  private readonly camera: CameraView;
  private camHover: CameraTarget | null = null;
  private camFocus: CameraTarget | null = null;
  private camFrame: CameraFrame | null = null;
  private camForm: CameraForm = 'none';
  private camHeight = 0;
  /** Compact card only: the photo is open. */
  private camOpen = false;
  /** Compact card only: no room beside the crew strip, so the card sits beside the objective. */
  private camDock = false;
  private camScene = '';
  private camCueSeen = 0;
  private camTapSeen = 0;
  /** Touch: the next tool pressed in the tray shows its photo and is not used. */
  private trayInfo = false;
  /** The pointer that holds the brake button. */
  private brakePointer: number | null = null;
  /** Riding Playground: the tuning numbers are showing. */
  private tuneOpen = false;

  constructor(
    private readonly app: App,
    root: HTMLElement,
  ) {
    this.root = root;
    this.trackerOpen = layoutOf(window.innerWidth, window.innerHeight, app.touch) === 'wide';
    for (const name of ['top', 'left', 'camera', 'right', 'bottom', 'radio', 'toasts', 'edges', 'maptools', 'deck', 'tray', 'overlay']) {
      const el = document.createElement('div');
      el.className = `hud-${name}`;
      root.appendChild(el);
      this.slots[name] = el;
    }
    this.camera = new CameraView(this.slots.camera);
    this.minimap = document.createElement('canvas');
    this.minimap.width = MINIMAP.w;
    this.minimap.height = MINIMAP.h;
    this.minimap.className = 'minimap__canvas';
    this.stick = document.createElement('div');
    this.stick.className = 'stick';
    this.stick.hidden = true;
    this.stick.setAttribute('role', 'group');
    this.stick.setAttribute('aria-label', 'Movement stick');
    this.stick.innerHTML = '<div class="stick__base"><div class="stick__knob"></div></div>';
    this.knob = this.stick.querySelector('.stick__knob') as HTMLElement;
    root.insertBefore(this.stick, this.slots.overlay);
    this.paintPortraits();
    this.bind();
    this.bindStick();
    app.onRelease(() => this.release());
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
    const root = this.root;
    const target = (e: Event): HTMLElement | null => (e.target as HTMLElement).closest<HTMLElement>('[data-act]');

    root.addEventListener('click', (e) => {
      const el = target(e);
      if (!el) return;
      // A touch has already pressed this button on its way up; the click the browser adds afterwards is not a second press.
      const fromTouch = (e as PointerEvent).pointerType === 'touch' || (e as PointerEvent).pointerType === 'pen' || (e.detail > 0 && performance.now() - this.lastTouchPress < 700);
      if (fromTouch) return;
      app.sound.unlock();
      this.act(el);
      // Mouse users should not leave focus parked on a HUD button, or the next Space or Enter would press it again.
      if (e.detail > 0 && !el.closest('.overlay')) el.blur();
    });

    root.addEventListener('pointerdown', (e) => {
      const el = target(e);
      if (!el) return;
      if (el.dataset.act === 'interact') {
        this.holdPointer = e.pointerId;
        app.holdInteract = true;
      }
      if (el.dataset.act === 'brake') {
        this.brakePointer = e.pointerId;
        app.holdBrake = true;
      }
      // Fingers press on the way up, each tracked on its own, so one thumb can use a tool while the other
      // holds the stick. The browser only promises a click to the first finger down.
      if (e.pointerType !== 'mouse') this.presses.set(e.pointerId, { el, x: e.clientX, y: e.clientY });
    });
    root.addEventListener('pointermove', (e) => {
      const press = this.presses.get(e.pointerId);
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > PRESS_SLOP) this.presses.delete(e.pointerId);
    });
    const lift = (e: PointerEvent, pressed: boolean): void => {
      if (e.pointerId === this.holdPointer) {
        this.holdPointer = null;
        app.holdInteract = false;
      }
      if (e.pointerId === this.brakePointer) {
        this.brakePointer = null;
        app.holdBrake = false;
      }
      const press = this.presses.get(e.pointerId);
      this.presses.delete(e.pointerId);
      if (!press || !pressed || !press.el.isConnected) return;
      const under = document.elementFromPoint(e.clientX, e.clientY);
      if (!under || !press.el.contains(under)) return;
      this.lastTouchPress = performance.now();
      app.sound.unlock();
      this.act(press.el);
      if (!press.el.closest('.overlay')) press.el.blur();
    };
    // On the window, so a finger that slides off a button before lifting still lets go of it.
    window.addEventListener('pointerup', (e) => lift(e, true));
    // The browser took the touch for a scroll or a system gesture: nothing was pressed.
    window.addEventListener('pointercancel', (e) => lift(e, false));
    root.addEventListener('contextmenu', (e) => e.preventDefault());

    // The Patrol Camera previews whatever a mouse rests on or the keyboard focuses. Neither presses anything.
    const camOf = (node: EventTarget | null): CameraTarget | null => {
      const el = node instanceof Element ? node.closest<HTMLElement>('[data-cam]') : null;
      return el ? { el, subject: el.dataset.cam as CameraSubject, ability: (el.dataset.camAbility as AbilityId | undefined) ?? null } : null;
    };
    root.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'mouse') this.camHover = camOf(e.target);
    });
    root.addEventListener('pointerout', (e) => {
      if (e.pointerType === 'mouse') this.camHover = camOf(e.relatedTarget);
    });
    root.addEventListener('focusin', (e) => {
      const hit = camOf(e.target);
      this.camFocus = hit && hit.el.matches(':focus-visible') ? hit : null;
    });
    root.addEventListener('focusout', () => {
      this.camFocus = null;
    });
  }

  /** The thumbstick feeds the same movement input as the keys. It lets go the moment its finger does. */
  private bindStick(): void {
    const app = this.app;
    const stick = this.stick;
    const steer = (e: PointerEvent): void => {
      const base = (stick.firstElementChild as HTMLElement).getBoundingClientRect();
      const radius = base.width / 2;
      const { move, knob } = stickVector(e.clientX - (base.left + radius), e.clientY - (base.top + radius), radius);
      app.stick = move;
      this.knob.style.transform = `translate(${knob.x.toFixed(1)}px, ${knob.y.toFixed(1)}px)`;
      stick.classList.toggle('is-held', true);
    };
    stick.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || this.stickPointer !== null || stick.hidden) return;
      e.preventDefault();
      this.stickPointer = e.pointerId;
      try {
        stick.setPointerCapture(e.pointerId);
      } catch {
        // Capture is a convenience; the window listeners below release the stick either way.
      }
      app.sound.unlock();
      steer(e);
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stickPointer) steer(e);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId === this.stickPointer) this.releaseStick();
    };
    stick.addEventListener('lostpointercapture', end);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  private releaseStick(): void {
    const id = this.stickPointer;
    this.stickPointer = null;
    this.app.stick = { x: 0, y: 0 };
    this.knob.style.transform = '';
    this.stick.classList.remove('is-held');
    if (id !== null && this.stick.hasPointerCapture(id)) this.stick.releasePointerCapture(id);
  }

  /** Everything held on the HUD is let go: the stick, the action button, and presses that have not landed yet. */
  private release(): void {
    this.releaseStick();
    this.holdPointer = null;
    this.brakePointer = null;
    this.presses.clear();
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
      case 'ability': {
        const id = d.id as AbilityId;
        if (this.trayInfo && el.closest('.tray')) {
          this.trayInfo = false;
          this.trayOpen = false;
          this.director.note(ABILITY_SUBJECT[id], camNow(), id, CAMERA_TIMING.info);
          this.camOpen = true;
          break;
        }
        // The tray gets out of the way once a tool is used. A locked tool leaves it open, with its reason on it.
        const ready = app.sim.abilities(app.selection.zone ?? app.sim.state.mark).find((a) => a.id === id)?.ok;
        app.useAbility(id);
        if (ready) this.trayOpen = false;
        break;
      }
      case 'tray-toggle':
        this.trayOpen = !this.trayOpen;
        if (this.trayOpen) this.radioOpen = false;
        break;
      case 'tray-info':
        this.trayInfo = !this.trayInfo;
        break;
      case 'cam-pin': {
        const subject = d.cam as CameraSubject;
        this.director.togglePin(subject, camNow());
        // A compact card has no room for the photo, so pinning from the crew strip opens it and unpinning puts it away.
        if (this.camForm === 'compact') this.camOpen = this.director.pin === subject;
        break;
      }
      case 'cam-pin-shown':
        if (this.camFrame) this.director.togglePin(this.camFrame.subject, camNow());
        break;
      case 'cam-next': {
        // The group has no photograph and is not in the set to step through: Next from it starts the set again.
        const at = this.camFrame ? SUBJECT_ORDER.indexOf(this.camFrame.subject as PhotoSubject) : -1;
        this.director.note(SUBJECT_ORDER[(at + 1) % SUBJECT_ORDER.length], camNow(), null, CAMERA_TIMING.info);
        break;
      }
      case 'cam-toggle':
        this.camOpen = !this.camOpen;
        if (this.camOpen) {
          this.trayOpen = false;
          this.radioOpen = false;
        }
        break;
      case 'cam-close':
        this.camOpen = false;
        break;
      case 'cancel-target':
        app.cancelTargeting();
        break;
      case 'stop-route':
        app.stopTravel();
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
        else if (d.key === 'camera') app.saveSettings({ camera: on ? 'cinematic' : 'classic' });
        break;
      }
      case 'hint-ok':
        app.saveSettings(app.touch ? { touchHintSeen: true } : { hintSeen: true });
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
        if (this.radioOpen) this.trayOpen = false;
        break;
      case 'minimap':
        app.setView('ops');
        break;
      case 'tour-tool':
        app.tourArm(d.kind as TourMarkerKind);
        break;
      case 'tour-tool-done':
        app.tourArm(null);
        break;
      case 'tour-marker':
        app.tourMarkerAction(d.action ?? '');
        break;
      case 'tour-preset':
        app.tourPreset(d.id ?? '');
        break;
      case 'tour-meet':
        app.meetGroup();
        break;
      case 'tour-beacons':
        app.confirmBeacons();
        break;
      case 'tour-lead-out':
        app.leadOut();
        break;
      case 'tour-hold':
        app.holdGroup();
        break;
      case 'tour-follow':
        app.followMe();
        break;
      case 'tour-slow':
        app.slowPace();
        break;
      case 'tour-cancel':
        app.cancelTour();
        break;
      case 'tour-alternate':
        app.alternateExit();
        break;
      case 'tour-hold-top':
        app.holdAtTop();
        break;
      case 'gear':
        app.setGear(d.kind === 'board' ? 'board' : 'ski');
        break;
      case 'pg-station':
        app.goStation(d.id as StationId);
        if (app.layout !== 'wide') this.briefingMin = true;
        break;
      case 'pg-tune':
        app.tuneRide(d.key as keyof RideTuning, Number(d.dir) < 0 ? -1 : 1);
        break;
      case 'pg-tune-reset':
        app.resetTuning();
        break;
      case 'pg-tune-toggle':
        this.tuneOpen = !this.tuneOpen;
        break;
      case 'pg-traffic':
        app.toggleTraffic();
        break;
      case 'brake':
        // Held, not pressed: pointerdown and the lift carry it.
        break;
      case 'select-zone':
        app.selectZone(d.zone as ZoneId);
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
    const touch = app.touch;
    const layout = layoutOf(width, height, touch);
    if (layout !== app.layout) {
      // The controls have moved out from under the thumbs: a rotated phone, a resized window.
      app.layout = layout;
      app.releaseHeld();
    }
    const narrow = layout !== 'wide';
    const compactTouch = touch && narrow;
    const ops = app.view === 'ops';
    // Planning: the briefing, and on a tour the stop at the summit. Nobody is on the move and the panel carries the steps.
    const briefing = s.phase === 'briefing' || s.phase === 'muster';
    const tour = app.tour !== null;
    const playground = app.playground !== null;

    if (app.generation !== this.generation) {
      this.generation = app.generation;
      // On a small screen the playground starts with its sheet folded: the snow first, the stations a tap away.
      this.briefingMin = playground && narrow;
      this.trayOpen = false;
      this.radioOpen = false;
      this.radioSeen = this.radioHeard = s.radio[s.radio.length - 1]?.id ?? 0;
      this.radioFreshUntil = 0;
      // A new shift starts with a clean camera: nothing pinned, nothing in progress, nothing open.
      this.director.reset();
      this.camOpen = false;
      this.trayInfo = false;
      this.camCueSeen = app.camCue?.serial ?? 0;
      this.camTapSeen = app.lastTap?.serial ?? 0;
    }
    const infoKey = app.selection.zone ?? app.selection.landmark ?? '';
    if (infoKey !== this.infoKey) {
      this.infoKey = infoKey;
      this.infoMin = false;
    }
    let panel = '';
    let folded = false;
    if (app.overlay !== 'stormboard' && s.phase !== 'debrief') {
      // While a marker is being placed or moved on a narrow screen the sheet folds itself, so the map can be tapped.
      const marking = app.tourTool !== null || app.tourMove !== null;
      const tourFold = narrow && (this.briefingMin || marking);
      if (ops && app.selection.zone) {
        folded = narrow && this.infoMin;
        panel = panels.zonePanel(app, app.selection.zone, folded);
      } else if (ops && app.selection.landmark) {
        folded = narrow && this.infoMin;
        panel = panels.landmarkPanel(app, app.selection.landmark, folded);
      } else if (playground) {
        folded = narrow && this.briefingMin;
        panel = playgroundPanel(app, folded, this.tuneOpen);
      } else if (tour && s.phase === 'muster') {
        // The roster is up in both views: the group is standing right there.
        folded = tourFold;
        panel = tourMusterPanel(app, folded);
      } else if (ops && tour && s.phase === 'briefing') {
        folded = tourFold;
        panel = tourPlanPanel(app, folded);
      } else if (ops && tour) {
        folded = tourFold;
        panel = tourRosterPanel(app, folded);
      } else if (ops && briefing) {
        folded = narrow && this.briefingMin;
        panel = panels.briefingPanel(app, folded);
      }
    }
    // A folded panel is one header row: the map, the ability bar and the map tools stay in use around it.
    const hasPanel = panel !== '' && !folded;
    // On a narrow screen the tracker folds back to its one-line objective whenever the phase changes.
    if (s.phase !== this.lastPhase) {
      // The roster opens for the stop at the summit, and on a narrow screen folds away once the group is moving.
      if (s.phase === 'muster') this.briefingMin = false;
      if (s.phase === 'tour' && this.lastPhase === 'muster') this.briefingMin = narrow;
      this.lastPhase = s.phase;
      if (narrow) this.trackerOpen = false;
    }

    const playing = !app.modal && !briefing && s.phase !== 'debrief';
    const targeting = touch && app.targeting !== null;
    const deckOn = touch && playing;
    if (!deckOn || targeting) this.trayOpen = false;
    if (!this.trayOpen) this.trayInfo = false;
    const stickOn = deckOn && !ops;
    if (this.stick.hidden === stickOn) {
      this.stick.hidden = !stickOn;
      if (!stickOn) this.releaseStick();
    }

    // Compact touch layouts keep the radio behind a button. A new call still shows itself for a few seconds.
    const lastRadio = s.radio[s.radio.length - 1]?.id ?? 0;
    if (lastRadio !== this.radioHeard) {
      this.radioHeard = lastRadio;
      this.radioFreshUntil = app.now + 9;
    }
    const logOpen = compactTouch && this.radioOpen && !app.modal;
    // An open photo is put away by anything that changes what the screen is for.
    const camScene = `${layout}|${app.view}|${app.targeting ?? ''}|${infoKey}|${s.phase}`;
    if (camScene !== this.camScene || app.modal || this.trayOpen || logOpen || this.camForm !== 'compact') this.camOpen = false;
    this.camScene = camScene;
    if (logOpen) this.radioSeen = lastRadio;
    const fresh = compactTouch && !logOpen && !hasPanel && !targeting && !this.trayOpen && lastRadio > this.radioSeen && app.now < this.radioFreshUntil;

    // The opening screen covers everything. Until Start Patrol, nothing under it can be focused or read out.
    if (this.root.inert !== app.title) this.root.inert = app.title;

    this.root.className = [
      'hud',
      app.title ? 'hud--title' : '',
      narrow ? 'hud--narrow' : 'hud--wide',
      `hud--${layout}`,
      touch ? 'hud--touch' : 'hud--mouse',
      `hud--${app.view}`,
      `hud--${s.phase}`,
      hasPanel ? 'hud--panel' : '',
      folded ? 'hud--panel-min' : '',
      targeting ? 'hud--targeting' : '',
      this.trayOpen ? 'hud--tray' : '',
      this.camDock ? 'hud--cam-dock' : '',
      app.settings.reducedMotion ? 'hud--still' : '',
      s.paused ? 'hud--paused' : '',
      playground ? 'hud--playground' : '',
    ]
      .filter(Boolean)
      .join(' ');

    morph(this.slots.top, panels.statusBar(app) + panels.topButtons(app, { open: logOpen, unread: lastRadio > this.radioSeen }));
    // On a phone the portraits are too small to press; everywhere else a crew card pins its photo.
    morph(this.slots.left, playground ? '' : panels.party(app, { pin: this.director.pin, press: !touch || !narrow }));

    const showTracker = !briefing && !playground && s.phase !== 'debrief';
    const showMinimap = !ops && !narrow && !briefing;
    const head = targeting && !app.modal ? panels.targetBar(app) : showTracker ? panels.tracker(app, this.trackerOpen && !(narrow && hasPanel)) : '';
    const strip = playground ? '' : compactTouch ? (fresh ? panels.radioFresh(app) : '') : narrow && !briefing && !hasPanel ? panels.radio(app, this.radioOpen) : '';
    morph(
      this.slots.right,
      `${head}${strip}${showMinimap ? `<button type="button" class="minimap" data-act="minimap" data-static aria-label="Open the operations map${touch ? '' : ' (M)'}"></button>` : ''}${panel}`,
    );
    if (showMinimap) {
      const holder = this.slots.right.querySelector('.minimap');
      if (holder && this.minimap.parentElement !== holder) holder.appendChild(this.minimap);
      if (app.now - this.minimapAt > 0.2 || app.now < this.minimapAt) {
        this.minimapAt = app.now;
        this.drawMinimap();
      }
    }

    const hintSeen = touch ? app.settings.touchHintSeen : app.settings.hintSeen;
    const hint = !hintSeen && playing && !this.trayOpen && !targeting ? panels.hintCard(app) : '';
    morph(this.slots.bottom, `${hint}${rideLine(app)}${panels.prompt(app)}${touch || playground ? '' : panels.abilityBar(app)}`);
    const mapTools = app.modal ? '' : panels.mapTools(app);
    morph(this.slots.radio, narrow ? (logOpen ? panels.radioLog(app) : '') : mapTools + (playground ? '' : panels.radio(app, this.radioOpen)));
    morph(this.slots.toasts, panels.toasts(app));
    morph(this.slots.edges, panels.edgeMarkers(app, width, height));
    morph(this.slots.maptools, narrow ? mapTools : '');
    morph(this.slots.deck, deckOn ? (playground ? playgroundDeck(app) : panels.deck(app, this.trayOpen)) : '');
    morph(this.slots.tray, deckOn && this.trayOpen ? panels.toolsTray(app, this.trayInfo) : '');

    let overlay = '';
    let key = '';
    if (app.title) {
      // The briefing is put on the page when the opening screen hands over to it, not before.
      key = 'title';
    } else if (app.dialog) {
      overlay = panels.dialogOverlay(app);
      key = `dialog:${app.dialog.title}`;
    } else if (app.overlay === 'stormboard') {
      overlay = panels.stormBoard(app);
      key = `board:${app.generation}`;
    } else if (app.overlay === 'help') {
      overlay = panels.helpOverlay(app);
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
      const fromTitle = this.overlayKey === 'title';
      this.overlayKey = key;
      if (key === 'title') {
        // Focus stays on Start Patrol.
      } else if (fromTitle) {
        // Start Patrol hands focus to the briefing, for fingers as well: to its heading, so a screen reader starts
        // at the top of the storm board and an Enter still held down cannot press Open the operations map.
        this.slots.overlay.querySelector<HTMLElement>('#board-title')?.focus({ preventScroll: true });
        this.slots.overlay.querySelector('.board')?.scrollTo(0, 0);
      } else if (key) {
        const first = this.slots.overlay.querySelector<HTMLElement>('.btn--primary');
        // A finger has no use for a focus ring, and focusing can scroll the sheet under it.
        if (!touch) first?.focus({ preventScroll: true });
        this.slots.overlay.querySelector('.debrief, .board, .sheet')?.scrollTo(0, 0);
      } else if (document.activeElement instanceof HTMLElement && this.root.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    }

    this.renderCamera();
    this.measure(layout, width, height, briefing);
    this.placeCamera(layout);
  }

  // --- patrol camera ---------------------------------------------------------

  /** The crew member or tool drawn at a point on the mountain, within a few screen pixels. */
  private subjectAt(world: { x: number; y: number }, reach: number): CameraSubject | null {
    const app = this.app;
    const s = app.sim.state;
    const at = app.project(world);
    const spots: [CameraSubject, { x: number; y: number }][] = [
      ['tomas', s.tomas.pos],
      ['drone', s.drone.pos],
      ['cannon', LANDMARKS['ridge-cannon'].pos],
      ['helicopter', LANDMARKS['bench-lz'].pos],
    ];
    // In the field view the pointer lives beside the patroller, steering. Resting there is not asking for a photo.
    if (app.view === 'ops') spots.push(['lead', s.player.pos]);
    if (!s.moxie.aboard) spots.push(['moxie', s.moxie.pos]);
    if (s.cat.state !== 'driven') spots.push(['ines', s.cat.pos]);
    if (s.heli.state === 'inbound' || s.heli.state === 'landed' || s.heli.state === 'departing') spots.push(['helicopter', s.heli.pos]);
    let best: CameraSubject | null = null;
    let bestD = reach;
    for (const [subject, pos] of spots) {
      const p = app.project(pos);
      const d = Math.hypot(p.x - at.x, p.y - at.y);
      if (d <= bestD) {
        bestD = d;
        best = subject;
      }
    }
    return best;
  }

  private renderCamera(): void {
    const app = this.app;
    const s = app.sim.state;
    const now = camNow();
    const director = this.director;

    // A tool that was just used, or a marker that was just tapped, brings its photo up afterwards. The press
    // itself has already been handled by the game.
    const cue = app.camCue;
    if (cue && cue.serial !== this.camCueSeen) {
      this.camCueSeen = cue.serial;
      director.note(cue.subject, now, cue.ability);
    }
    const tap = app.lastTap;
    if (tap && tap.serial !== this.camTapSeen) {
      this.camTapSeen = tap.serial;
      const hit = app.targeting === null ? this.subjectAt(tap.pos, app.touch ? 34 : 26) : null;
      if (hit) director.note(hit, now);
    }

    if (this.camHover && !this.camHover.el.isConnected) this.camHover = null;
    if (this.camFocus && document.activeElement !== this.camFocus.el) this.camFocus = null;
    let preview: CameraPreview | null = null;
    if (!app.modal) {
      const marker = !app.touch && !this.camHover && app.pointerWorld ? this.subjectAt(app.pointerWorld, 24) : null;
      if (this.camHover) preview = { subject: this.camHover.subject, ability: this.camHover.ability };
      else if (marker) preview = { subject: marker };
      else if (this.camFocus) preview = { subject: this.camFocus.subject, ability: this.camFocus.ability, immediate: true };
    }
    const landmark = app.selection.landmark;
    const context: CameraSubject | null = app.targeting === 'moxie' ? 'moxie' : app.targeting === 'cannon' ? 'cannon' : landmark === 'ridge-cannon' ? 'cannon' : landmark === 'bench-lz' ? 'helicopter' : null;

    const frame = director.update(s, { now, preview, context, abilities: () => app.sim.abilities(app.selection.zone ?? s.mark) });
    this.camFrame = frame;
    // The photo the pointer is settling on is fetched while it settles; no other photo loads before it is shown.
    const pending = director.pending(preview);
    if (pending) this.camera.prefetch(shotFor(s, pending).shot.file);
    this.camera.update(frame, this.camOpen);
  }

  /**
   * Find the camera its place. It takes the gap under the crew column on a wide screen and the end of the crew strip
   * on a narrow one, and never changes `insets`, so the map stays exactly where it was.
   */
  private placeCamera(layout: Layout): void {
    const frame = this.root.getBoundingClientRect();
    const rect = (el: Element | null | undefined): DOMRect | null => {
      const r = el?.getBoundingClientRect();
      return r && r.width > 0 && r.height > 0 ? r : null;
    };
    const all = (slot: HTMLElement, selector?: string): DOMRect[] => {
      const out: DOMRect[] = [];
      for (const el of Array.from(selector ? slot.querySelectorAll(selector) : slot.children)) {
        const r = rect(el);
        if (r) out.push(r);
      }
      return out;
    };
    const slots = this.slots;
    const stick = this.stick.hidden ? null : rect(this.stick);
    // What heads the screen, and what the panel has to stay above.
    const heads = [...all(slots.top, '.status, .topbtns'), ...all(slots.left, '.party'), ...all(slots.right, '.tracker, .targetbar, .radio-fresh, .radio')];
    const lowers = [...all(slots.right, '.panel, .minimap'), ...all(slots.bottom), ...all(slots.radio), ...all(slots.maptools), ...all(slots.deck, '.deck__quick, .deck__main'), ...all(slots.tray), ...(stick ? [stick] : [])];
    const gap = 6;
    const none: CameraPlacement = { form: 'none', x: 0, y: 0, w: 0, h: 0, thumbOnly: false, sheet: null };
    const party = rect(slots.left.querySelector('.party'));
    const statusBottom = rect(slots.top.querySelector('.status'))?.bottom ?? frame.top;
    let placement = none;
    let dock = false;

    if (this.app.playground) {
      // Nobody to photograph: the playground has no crew strip and no Patrol Camera.
    } else if (layout === 'wide') {
      const column = slots.left.getBoundingClientRect();
      if (party && column.width > 0) {
        const y0 = party.bottom + gap;
        let floor = frame.bottom - gap;
        for (const r of lowers) if (r.right > column.left && r.left < column.right && r.bottom > y0) floor = Math.min(floor, r.top - gap);
        const room = floor - y0;
        const need = cameraPanelHeight(column.width);
        // Two sizes of panel and no more: the whole 16:9 photo, or a shorter crop of it when the crew column has grown.
        // A few pixels of slack before changing size, so a radio line that wraps does not flip the panel back and forth.
        const slack = (h: number): number => (this.camHeight >= h ? 0 : 10);
        const full = room >= need + slack(need) ? need : room >= CAMERA_SHORT_H + slack(CAMERA_SHORT_H) ? CAMERA_SHORT_H : 0;
        const form: CameraForm = full ? 'full' : room >= CAMERA_CARD_H + (this.camForm === 'none' ? 6 : 0) ? 'compact' : 'none';
        if (form !== 'none') {
          const h = full || CAMERA_CARD_H;
          const sheetH = cameraPanelHeight(column.width);
          const sheetY = Math.max(statusBottom + gap, Math.min(y0 + h - sheetH, frame.bottom - sheetH - gap));
          placement = {
            form,
            x: Math.round(column.left - frame.left),
            y: Math.round(y0 - frame.top),
            w: Math.round(column.width),
            h,
            thumbOnly: false,
            sheet: form === 'compact' ? { x: Math.round(column.right + 8 - frame.left), y: Math.round(sheetY - frame.top), w: Math.round(column.width) } : null,
          };
        }
      }
    } else {
      // The compact card: at the end of the crew strip when there is room, beside the objective when there is not.
      const strip = rect(slots.left);
      const last = rect(slots.left.querySelector('.party')?.lastElementChild);
      let card: { x: number; y: number; w: number; h: number } | null = null;
      if (strip && last) {
        const free = strip.right - last.right - 4;
        if (free >= 48) {
          const w = Math.floor(free >= 150 ? Math.min(free, 210) : Math.min(free, 72));
          card = { x: strip.right - w, y: strip.top, w, h: Math.max(48, Math.min(Math.round(strip.height), 54)) };
        }
      }
      if (!card) {
        const y = slots.right.getBoundingClientRect().top;
        const panel = rect(slots.right.querySelector('.panel'));
        // A phone on its side gives that corner to the info sheet while one is open.
        if (!(layout === 'landscape' && panel && panel.top < y + 60 && panel.right > frame.right - 70)) {
          card = { x: frame.right - gap - 56, y, w: 56, h: 48 };
          dock = true;
        }
      }
      if (card) {
        const cardRight = card.x + card.w;
        const widest = Math.min(260, frame.width - 2 * gap);
        const side = (right: boolean): { x: number; y: number; w: number; room: number } => {
          const x0 = right ? frame.right - gap - widest : frame.left + gap;
          const x1 = x0 + widest;
          const over = (l: number, r: number): boolean => r > x0 && l < x1;
          let y0 = frame.top;
          for (const r of heads) if (over(r.left, r.right)) y0 = Math.max(y0, r.bottom);
          if (over(card.x, cardRight)) y0 = Math.max(y0, card.y + card.h);
          y0 += gap;
          let floor = frame.bottom - gap;
          for (const r of lowers) if (over(r.left, r.right) && r.bottom > y0) floor = Math.min(floor, r.top - gap);
          const room = floor - y0;
          // The widest photo whose panel fits the room, and never a thumbnail pretending to be a photo.
          let w = widest;
          while (w > 150 && cameraPanelHeight(w) > room) w -= 2;
          return { x: right ? frame.right - gap - w : frame.left + gap, y: y0, w, room };
        };
        const right = side(true);
        const pick = right.w >= 190 ? right : ((): typeof right => {
          const left = side(false);
          return left.w > right.w ? left : right;
        })();
        placement = {
          form: 'compact',
          x: Math.round(card.x - frame.left),
          y: Math.round(card.y - frame.top),
          w: Math.round(card.w),
          h: Math.round(card.h),
          thumbOnly: card.w < 150,
          sheet: { x: Math.round(pick.x - frame.left), y: Math.round(pick.y - frame.top), w: Math.round(pick.w) },
        };
      }
    }
    this.camForm = placement.form;
    this.camHeight = placement.form === 'full' ? placement.h : 0;
    this.camDock = dock;
    this.camera.place(placement);
  }

  /** For the browser checks: what the Patrol Camera is showing, in the words on screen. */
  cameraInfo(): Record<string, unknown> | null {
    const f = this.camFrame;
    if (!f) return null;
    return { subject: f.subject, state: f.state, mode: f.mode, caption: `${f.name} · ${f.status}`, why: f.why, file: f.shot.file, pin: this.director.pin, event: this.director.event?.key ?? null, form: this.camForm, open: this.camOpen, dock: this.camDock, ...this.camera.info };
  }

  /**
   * Tell the scene which part of the screen the HUD covers.
   *
   * `insets` is the frame the operations map fits the resort into. It does not depend on whether an info panel is
   * open, so opening or closing one never moves the map: a wide screen always reserves its right-hand column, a phone
   * on its side always reserves the side sheet, and an upright phone's bottom sheet folds away.
   *
   * `clear` is what is actually free of HUD right now, sheets and thumb controls included. The scene keeps the
   * patroller, the dog's search and a newly selected place inside it.
   */
  private measure(layout: Layout, width: number, height: number, briefing: boolean): void {
    const app = this.app;
    const insets = app.insets;
    const rect = (el: Element | null): DOMRect | null => {
      const r = el?.getBoundingClientRect();
      return r && r.width > 0 && r.height > 0 ? r : null;
    };
    const top = this.slots.top.getBoundingClientRect();
    const left = this.slots.left.getBoundingClientRect();
    const frame = this.root.getBoundingClientRect();
    const floating: App['hudRects'] = [];
    for (const slot of [this.slots.maptools, this.slots.radio, this.slots.deck, this.slots.tray]) {
      for (const el of Array.from(slot.children)) {
        const r = rect(el);
        if (r) floating.push({ x: r.left, y: r.top, w: r.width, h: r.height });
      }
    }
    app.hudRects = floating;
    app.mapAtTop = layout === 'portrait';
    const toasts = this.slots.toasts;
    if (layout === 'wide' || !app.touch) {
      if (toasts.style.top) toasts.style.top = '';
      delete toasts.dataset.side;
    }

    const panel = rect(this.slots.right.querySelector('.panel'));
    const headline = rect(this.slots.right.querySelector('.tracker, .targetbar'));
    const deck = rect(this.slots.deck.firstElementChild);
    const stick = this.stick.hidden ? null : rect(this.stick);
    const ops = app.view === 'ops';

    if (layout === 'wide') {
      insets.left = left.right;
      insets.right = Math.min(392, Math.max(0, width - left.right - 320));
      insets.top = top.bottom;
      insets.bottom = 96;
      app.clear = { l: insets.left, t: insets.top, r: width - insets.right, b: height - insets.bottom };
      app.markers = app.clear;
      if (app.touch) {
        const px = `${Math.round((headline?.bottom ?? top.bottom) - frame.top)}px`;
        if (this.root.style.getPropertyValue('--head-b') !== px) this.root.style.setProperty('--head-b', px);
      }
      return;
    }
    if (!app.touch) {
      insets.left = 0;
      insets.right = 0;
      // Below the status and crew strips, and below the one-line objective and radio once the shift is under way.
      insets.top = Math.max(top.bottom, left.bottom) + 4 + (briefing ? 0 : 68);
      insets.bottom = 70;
      app.clear = { l: 0, t: insets.top, r: width, b: panel ? panel.top - 4 : height - insets.bottom };
      app.markers = app.clear;
      return;
    }
    // Passing messages go under whatever heads the screen, and the off-screen markers keep out from under both them
    // and the prompts above the thumbs. Neither moves the camera: `clear` is only what stays put.
    const fresh = rect(this.slots.right.querySelector('.radio-fresh'));
    const toast = rect(toasts.querySelector('.toasts'));
    let prompts = height;
    if (!ops) for (const el of Array.from(this.slots.bottom.children)) prompts = Math.min(prompts, rect(el)?.top ?? height);
    const head = (bottom: number): void => {
      const px = `${Math.round(bottom - frame.top)}px`;
      if (this.root.style.getPropertyValue('--head-b') !== px) this.root.style.setProperty('--head-b', px);
    };
    const place = (top: number, side: 'left' | 'right' | ''): void => {
      const px = `${Math.round(top - frame.top)}px`;
      if (toasts.style.top !== px) toasts.style.top = px;
      if ((toasts.dataset.side ?? '') !== side) toasts.dataset.side = side;
    };
    const markers = (): void => {
      const c = app.clear;
      app.markers = { l: c.l, t: Math.max(c.t, (fresh?.bottom ?? 0) + 4, (toast?.bottom ?? 0) + 2), r: c.r, b: Math.min(c.b, prompts - 4) };
    };
    const strips = Math.max(top.bottom, left.height > 0 ? left.bottom : 0);
    if (layout === 'portrait') {
      insets.left = 0;
      insets.right = 0;
      // One objective row is always counted, so the map does not jump when the objective changes length.
      insets.top = strips + 4 + (briefing ? 0 : 56);
      insets.bottom = height - frame.bottom + 66;
      const under = headline ? headline.bottom + 4 : strips + 4;
      const floor = ops ? (panel ? panel.top : height - insets.bottom) : Math.min(panel?.top ?? height, deck?.top ?? height, stick?.top ?? height);
      app.clear = { l: frame.left, t: under, r: frame.right, b: floor - 4 };
      head(under);
      place(Math.max(under, (fresh?.bottom ?? 0) + 4) + 2, '');
      markers();
      return;
    }
    // A phone on its side: the thumbs take the two bottom corners, the sheet takes the right-hand side of the map.
    const sheet = Math.min(380, frame.width * 0.46);
    insets.left = frame.left;
    insets.right = width - frame.right + sheet + 12;
    insets.top = top.bottom + 4;
    insets.bottom = height - frame.bottom + 6;
    const under = headline ? headline.bottom + 4 : insets.top;
    app.clear = ops
      ? { l: frame.left + 6, t: under, r: panel ? panel.left - 6 : frame.right - 6, b: frame.bottom - 6 }
      : { l: stick ? stick.right + 4 : frame.left, t: under, r: panel ? panel.left - 6 : deck ? deck.left - 4 : frame.right, b: frame.bottom - 6 };
    // The sheet has the right-hand side when it is open, so messages move under the objective on the left.
    if (panel) place(under + 2, 'left');
    else place(Math.max(insets.top, (fresh?.bottom ?? 0) + 4) + 2, 'right');
    markers();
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
    // The drone's flight, the same one the scene draws: ground covered so far, the footprint, and the drone.
    const flight = s.drone.flight;
    if (flight && droneAirborne(s.drone)) {
      if (flight.swept > 0) {
        ctx.strokeStyle = 'rgba(73,214,196,0.38)';
        ctx.lineWidth = flight.footprint * 1.6;
        ctx.lineCap = 'butt';
        ctx.beginPath();
        let left = flight.swept;
        flight.sweep.forEach((p, i) => {
          if (i === 0) {
            ctx.moveTo(p.x, p.y);
            return;
          }
          if (left <= 0) return;
          const a = flight.sweep[i - 1];
          const len = Math.hypot(p.x - a.x, p.y - a.y);
          const t = len > 0 ? Math.min(1, left / len) : 1;
          ctx.lineTo(a.x + (p.x - a.x) * t, a.y + (p.y - a.y) * t);
          left -= len;
        });
        ctx.stroke();
      }
      if (flight.stage === 'scanning') {
        ctx.beginPath();
        ctx.arc(s.drone.pos.x, s.drone.pos.y, flight.footprint, 0, Math.PI * 2);
        ctx.strokeStyle = PAL.teal;
        ctx.lineWidth = 20;
        ctx.stroke();
      }
      dot(s.drone.pos, 40, PAL.teal, '#ffffff');
    }
    if (s.cat.state !== 'driven') dot(s.cat.pos, 52, PAL.catOrange);
    dot(s.tomas.pos, 44, PAL.heliBlue);
    if (!s.moxie.aboard) dot(s.moxie.pos, 44, PAL.moxieCoat);
    dot(s.player.pos, 62, PAL.patrolRed, '#ffffff');
  }
}
