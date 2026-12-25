// The HTML HUD. It reads the shared simulation state through the App, renders
// markup every frame and patches it in, and turns clicks into App calls.

import { isRoadRegion, onRescueGround } from '../sim/road-course';
import type { App } from '../app/app';
import type { CameraFrame, CameraPreview, CameraSubject, PhotoSubject } from '../app/camera';
import { ABILITY_SUBJECT, CAMERA_TIMING, CameraDirector, LEAD_CAMERAS, SUBJECT_ORDER, shotFor } from '../app/camera';
import type { Layout } from '../app/touch';
import { layoutOf, stickVector } from '../app/touch';
import { spriteCanvas } from '../game/art/atlas';
import { PAL } from '../game/art/palette';
import { characterPortrait } from '../game/characters/atlas';
import { GOGGLES_MODES, LEAD_APPEARANCES, LENS_TINTS, appearanceStamp } from '../game/characters/appearance';
import { GUEST_COLORS } from '../game/characters/manifest';
import { droneAirborne } from '../sim/drone';
import { LIFT_IDS } from '../sim/lifts';
import type { LandmarkId, ZoneId } from '../sim/resort';
import { EDGES, LANDMARKS, MANAGED_ZONE_IDS, WORLD, ZONES } from '../sim/resort';
import type { RideTuning } from '../sim/riding';
import type { AbilityId, StationId, TourMarkerKind } from '../sim/types';
import type { CameraForm, CameraPlacement } from './camera-view';
import { CAMERA_CARD_H, CAMERA_SHORT_H, CameraView, cameraPanelHeight } from './camera-view';
import { bonusDebriefKey, bonusDecisionOverlay } from './bonus-panels';
import { dayOffDebrief, dayOffDeck, dayOffPanel, dayOffPanelNeeded } from './day-off-panels';
import { footBriefCard, heliDebrief, heliPanel, heliPanelNeeded } from './heli-panels';
import { roadHud, roadScene } from './road-panel';
import { catHud, catNav } from './cat-panel';
import type { DayOffLine } from '../sim/day-off';
import './bonus.css';
import './moxie.css';
import { esc, morph } from './morph';
import { characterNotice, moxieCommandsOverlay, moxieDeck, moxieHud, switchCommand, switchHoldStatus } from './moxie-panels';
import type { DogAction } from '../app/character';
import { DOG_ACTIONS } from '../app/character';
import { commandsOverlay, gamepadPrompts, gamepadStatus, PAD_RANGES, PAD_TOGGLES } from './gamepad-panels';
import * as panels from './panels';
import { playgroundDeck, playgroundPanel, rideLine, ridePanel, rideTutorial, riderOut } from './playground-panels';
import { tourMusterPanel, tourPlanPanel, tourRosterPanel } from './tour-panels';
import { navView, toggleNavAid } from '../app/cat-nav';
import { drawNavMinimap, minimapWindow } from '../game/nav-overlay';
import { WILD_MINIMAP_ZOOMS, drawWildMinimap, wildMinimapModel, wildMinimapText, type WildMinimapModel } from './wild-minimap';
import { ScentMemory, drawScentHud, scentHudModel } from './scent-hud';
import { toMetres } from '../sim/units';
import { atTheSlide, pointer } from '../sim/point-rescue';
import { moxieHears } from '../sim/moxie-hearing';
import { navCard, navRow } from './nav-panels';
import { catDashLine } from './cat-panels';
import './nav.css';
import './cat.css';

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
  flight: { sprite: 'heli', focusY: 0.5 },
  patient: { sprite: 'guest-1-sit', focusY: 0.1 },
  drone: { sprite: 'drone', focusY: 0.5 },
  people: { sprite: 'sheltered', focusY: 0.5 },
};

/**
 * The Riding HUD steps back once the rider is under way and comes back when they have all but stopped. Speeds are in
 * world units a second (24 is about 17 km/h on the readout); times are in seconds.
 */
const RIDE_HUD = { fast: 24, slow: 9, settle: 0.35, linger: 0.9, tutorial: 12 } as const;
/** Milliseconds after the folded dock opens during which a press on an ability there is taken to have been meant for the button that was in its place. */
const DOCK_GUARD_MS = 450;

export class Hud {
  private readonly root: HTMLElement;
  private readonly slots: Record<string, HTMLElement> = {};
  private readonly minimap: HTMLCanvasElement;
  /** Moxie's nose, drawn on the snow round her: see scent-hud.ts. `nose` is the ground she has sampled. */
  private readonly scent: HTMLCanvasElement;
  private readonly nose = new ScentMemory();
  private scentSize = { w: 0, h: 0, dpr: 0 };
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
  /** The Lead whose portrait is up: a change of Lead in Settings repaints it, so the HUD never shows the other one. */
  private leadDrawn = -1;
  /** The part of a heli day the panel was last drawn for. */
  private heliStage = '';
  private minimapAt = -1;
  private scentGeneration = -1;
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
  private tuckPointer: number | null = null;
  private gasPointer: number | null = null;
  /** Playing as Moxie: the pointer that holds Sprint, and when one of her buttons was last pressed on its way down. */
  private sprintPointer: number | null = null;
  private dogPressedAt = -1e9;
  /** Riding Playground: the tuning numbers are showing. */
  private tuneOpen = false;
  /**
   * The Riding HUD. `cruising` is the rider under way, with a moment's grace either side so a hockey stop or a slow
   * corner does not flick the panels up and down. The pointer resting on a panel, or the keyboard focus inside one,
   * holds everything up. The riding controls card shows itself once, for a few seconds, the first time someone rides.
   */
  private cruising = false;
  private rideFast = 0;
  private rideSlow = 0;
  private renderedAt = 0;
  private hudHover = false;
  private mouseAt: { x: number; y: number } | null = null;
  private hoverCheckedAt = 0;
  private hudFocus = false;
  /** Set when the folded dock was opened from the keyboard: the first ability takes the focus once it is drawn. */
  private dockFocus = false;
  private dockFolded = false;
  private dockOpenedAt = -Infinity;
  private riderWas = false;
  private tutorialAuto = false;
  private tutorialUntil = 0;

  constructor(
    private readonly app: App,
    root: HTMLElement,
  ) {
    this.root = root;
    this.trackerOpen = layoutOf(window.innerWidth, window.innerHeight, app.touch) === 'wide';
    for (const name of ['top', 'left', 'camera', 'right', 'bottom', 'ride', 'dock', 'radio', 'road', 'toasts', 'edges', 'maptools', 'deck', 'tray', 'overlay']) {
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
    this.scent = document.createElement('canvas');
    this.scent.className = 'scent-hud';
    this.scent.hidden = true;
    this.scent.setAttribute('aria-hidden', 'true');
    root.insertBefore(this.scent, root.firstChild);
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
    this.leadDrawn = appearanceStamp();
    for (const key of ['lead', 'moxie', 'tomas', 'ines'] as const) {
      style.setProperty(`--portrait-${key}`, characterPortrait(key));
    }
    GUEST_COLORS.forEach((_, outfit) => style.setProperty(`--portrait-guest-${outfit}`, characterPortrait(outfit)));
    style.setProperty('--portrait-group', characterPortrait(4));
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

    root.addEventListener('input', (e) => {
      if (!(e.target instanceof HTMLInputElement)) return;
      const key = e.target.dataset.padRange as keyof typeof PAD_RANGES | undefined;
      if (key && Object.hasOwn(PAD_RANGES, key)) app.saveGamepadSettings({ [key]: e.target.valueAsNumber });
    });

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
      if (el.dataset.act === 'tuck') {
        this.tuckPointer = e.pointerId;
        app.holdTuck = true;
      }
      if (el.dataset.act === 'gas') {
        this.gasPointer = e.pointerId;
        app.holdGas = true;
      }
      if (el.dataset.act === 'dog-sprint') {
        this.sprintPointer = e.pointerId;
        app.dogHold.sprint = true;
      }
      // A jump or a bark goes on the way down, under a finger or a mouse: it is a press of her own, not a choice from a menu.
      if (el.dataset.act === 'dog') {
        this.dogPressedAt = performance.now();
        app.sound.unlock();
        this.dog(el);
        return;
      }
      // The Lead's jump too: at a lip the moment is the touch, not the lift.
      if (el.dataset.act === 'ride-jump') {
        app.sound.unlock();
        app.rideJump();
        return;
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
      if (e.pointerId === this.tuckPointer) {
        this.tuckPointer = null;
        app.holdTuck = false;
      }
      if (e.pointerId === this.gasPointer) {
        this.gasPointer = null;
        app.holdGas = false;
      }
      if (e.pointerId === this.sprintPointer) {
        this.sprintPointer = null;
        app.dogHold.sprint = false;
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
    // The Riding HUD comes back up while a mouse rests on any panel, and while the keyboard focus is inside one.
    const onPanel = (node: EventTarget | null): boolean => this.onPanel(node);
    root.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.camHover = camOf(e.target);
      this.hudHover = onPanel(e.target);
    });
    root.addEventListener('pointerout', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.camHover = camOf(e.relatedTarget);
      this.hudHover = onPanel(e.relatedTarget);
    });
    // A panel that is taken away from under the mouse never says the mouse left it: where the mouse is gets remembered.
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType !== 'mouse') return;
        this.mouseAt = { x: e.clientX, y: e.clientY };
        this.hudHover = onPanel(e.target);
      },
      { passive: true },
    );
    document.documentElement.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.mouseAt = null;
      this.hudHover = false;
    });
    root.addEventListener('focusin', (e) => {
      const hit = camOf(e.target);
      // The controller's focus is drawn however it arrived, so it counts as one the player can see.
      const seen = (el: Element): boolean => app.controllerActive || el.matches(':focus-visible');
      this.camFocus = hit && seen(hit.el) ? hit : null;
      this.hudFocus = e.target instanceof Element && seen(e.target) && onPanel(e.target);
    });
    root.addEventListener('focusout', () => {
      this.camFocus = null;
      this.hudFocus = false;
    });
  }

  private onPanel(node: EventTarget | null): boolean {
    // The button that brings the whole HUD back does so when pressed, not when passed over: the abilities open where it was.
    return node instanceof Element && !node.closest('.stick, .hud-edges, .hud-toasts, .hud-overlay, .dock__more') && node.closest('.hud > div > *') !== null;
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
      app.stickRaw = { x: Math.max(-1, Math.min(1, (e.clientX - (base.left + radius)) / radius)), y: Math.max(-1, Math.min(1, (e.clientY - (base.top + radius)) / radius)) };
      // On the fast sled the stick is a handlebar: the knob goes left and right and nowhere else.
      const bar = app.touchPedals;
      const side = Math.max(-radius, Math.min(radius, e.clientX - (base.left + radius)));
      this.knob.style.transform = bar ? `translate(${side.toFixed(1)}px, 0px)` : `translate(${knob.x.toFixed(1)}px, ${knob.y.toFixed(1)}px)`;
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
    this.app.stickRaw = { x: 0, y: 0 };
    this.knob.style.transform = '';
    this.stick.classList.remove('is-held');
    if (id !== null && this.stick.hasPointerCapture(id)) this.stick.releasePointerCapture(id);
  }

  /** Everything held on the HUD is let go: the stick, the action button, and presses that have not landed yet. */
  private release(): void {
    this.releaseStick();
    this.holdPointer = null;
    this.brakePointer = null;
    this.tuckPointer = null;
    this.sprintPointer = null;
    this.presses.clear();
  }

  private dog(el: HTMLElement): void {
    const action = DOG_ACTIONS.find((a): a is DogAction => a === el.dataset.id);
    if (action) this.app.dogAction(action);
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
        if (app.overlay !== 'stormboard') {
          if (app.controllerActive && !app.sim.state.paused && app.sim.state.phase !== 'briefing') app.togglePause();
          app.overlay = 'settings';
        }
        break;
      case 'close-overlay':
        app.closeOverlay();
        break;
      case 'restart':
        app.restart(d.seed ?? app.seed);
        break;
      case 'play-scenario':
        app.playScenario(d.seed ?? app.seed);
        break;
      case 'pad-guest':
        app.cycleGuest(d.dir === '-1' ? -1 : 1);
        break;
      case 'pad-toggle': {
        const key = PAD_TOGGLES.find((k) => d.key === k);
        if (key) app.saveGamepadSettings({ [key]: d.value === '1' });
        break;
      }
      case 'pad-reset':
        app.saveGamepadSettings();
        break;
      case 'pad-vibration-test':
        app.testVibration();
        break;
      case 'pad-command':
        app.closeOverlay();
        switch (d.id) {
          case 'hold': app.holdGroup(); break;
          case 'follow': app.followMe(); break;
          case 'slow': app.slowPace(); break;
          case 'ride': app.rideToWaypoint(); break;
          case 'gear': app.setGear(app.sim.state.player.gear === 'board' ? 'ski' : 'board'); break;
          case 'hud': app.toggleRideHud(); break;
          case 'browse': app.padHud = app.controllerActive; break;
          case 'vehicle-recovery': app.callTomasRecovery(); break;
          case 'switch': app.switchCharacter(); break;
          case 'dog-camera': app.toggleDogCamera(); break;
          case 'dog-bark': app.dogAction('bark'); break;
          case 'dog-sit': app.dogAction('cancel'); break;
          default: app.usePadTool(d.id as AbilityId); break;
        }
        break;
      case 'ability': {
        const id = d.id as AbilityId;
        // The abilities have only just opened where the button for them was: a press on its way to that button is not one for a tool.
        if (el.closest('.dock') && performance.now() - this.dockOpenedAt < DOCK_GUARD_MS) break;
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
      case 'vehicle-recovery':
        app.callTomasRecovery();
        break;
      case 'rock-snowmobile':
        app.rockSnowmobile();
        break;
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
      case 'heli':
        app.heliCommand(d.cmd ?? '', d.a ?? '', d.b ?? '');
        break;
      case 'day-intro':
        app.dayOff?.dismissIntro();
        break;
      case 'day-line':
        app.chooseDayLine(d.id as DayOffLine);
        break;
      case 'day-finish':
        app.finishDayOff();
        break;
      case 'day-replay':
        app.replayDayRun();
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
      case 'lead-rear':
        app.glanceLead();
        break;
      case 'lead-camera-next':
        app.cycleLeadCamera();
        break;
      case 'goggles-flip':
        app.flipGoggles();
        break;
      case 'lead-camera': {
        const mode = LEAD_CAMERAS.find((m) => m === d.mode);
        if (mode) app.setLeadCamera(mode);
        break;
      }
      case 'lead-look': {
        const look = LEAD_APPEARANCES.find((l) => l === d.look);
        if (look) app.chooseLead(look);
        break;
      }
      case 'goggles': {
        const mode = GOGGLES_MODES.find((m) => m === d.mode);
        if (mode) app.chooseGoggles(mode);
        break;
      }
      case 'lens': {
        const tint = LENS_TINTS.find((t) => t === d.tint);
        if (tint) app.chooseLens(tint);
        break;
      }
      case 'ride-gear':
        if (d.kind === 'ski' || d.kind === 'board') {
          if (app.title) app.chooseGear(d.kind);
          else app.setGear(d.kind);
        }
        break;
      case 'sled-vibration':
        app.saveSettings({ sledVibration: app.settings.sledVibration >= .75 ? .5 : app.settings.sledVibration > 0 ? 0 : 1 });
        break;
      case 'set': {
        const on = d.value === '1';
        if (d.key === 'sound') app.saveSettings({ sound: on });
        else if (d.key === 'reducedMotion') app.saveSettings({ reducedMotion: on, ...(on ? { shake: 'off' as const } : {}) });
        else if (d.key === 'shake') app.saveSettings({ shake: on ? 'subtle' : 'off' });
        else if (d.key === 'sledPreset') app.saveSettings({ sledPreset: on ? 'sim-lite' : 'arcade' });
        else if (d.key === 'rideHud') app.saveSettings({ rideHud: on });
        else if (d.key === 'mapMode') app.setMapMode(on ? 'dimensional' : 'classic');
        else if (d.key === 'terrain') app.saveSettings({ terrain: on ? 'high' : 'low' });
        break;
      }
      case 'hint-ok':
        app.saveSettings(app.touch ? { touchHintSeen: true } : { hintSeen: true });
        app.rideHud.tutorial = false;
        this.tutorialUntil = 0;
        break;
      case 'hike':
        app.toggleHike();
        break;
      case 'ride-controls': {
        // The card is up, by itself or by hand: put it away. Otherwise bring it back.
        const up = app.rideHud.tutorial || app.now < this.tutorialUntil;
        app.rideHud.tutorial = !up;
        this.tutorialUntil = 0;
        if (!up) {
          this.trayOpen = false;
          this.radioOpen = false;
        }
        break;
      }
      case 'hud-toggle':
        app.toggleRideHud();
        break;
      case 'hud-show':
        app.wakeHud(8);
        // Pressed from the keyboard, focus goes on to the abilities it opens.
        this.dockFocus = app.controllerActive || el.matches(':focus-visible');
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
      case 'map-mode':
        app.toggleMapMode();
        break;
      case 'panel-toggle':
        if (app.selection.zone || app.selection.landmark) this.infoMin = !this.infoMin;
        else this.briefingMin = !this.briefingMin;
        break;
      case 'tracker-toggle':
        // Stepped back for the ride, the objectives are folded whatever this says: asking for them brings them up.
        if (app.rideHud.focus) {
          this.trackerOpen = true;
          app.wakeHud(6);
        } else this.trackerOpen = !this.trackerOpen;
        break;
      case 'radio-toggle':
        this.radioOpen = !this.radioOpen;
        if (this.radioOpen) this.trayOpen = false;
        break;
      case 'minimap':
        app.setView('ops');
        break;
      case 'wild-minimap':
        // Closer and further out on the Wild Mountain's minimap; the whole mountain is the map, on View.
        app.wildMinimapZoom = (app.wildMinimapZoom + 1) % WILD_MINIMAP_ZOOMS.length;
        this.minimapAt = -1;
        break;
      case 'nav-aid':
        toggleNavAid();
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
      case 'tour-expert':
        app.expertExit();
        break;
      case 'tour-hold-top':
        app.holdAtTop();
        break;
      case 'bonus-accept':
        app.acceptBonus();
        break;
      case 'bonus-decline':
        app.declineBonus();
        break;
      case 'bonus-route': {
        const id = LIFT_IDS.find((x) => x === d.id);
        if (id) app.chooseBonusRoute(id);
        break;
      }
      case 'bonus-lead-out':
        app.leadBonusOut();
        break;
      case 'bonus-play-moxie':
        app.switchCharacter();
        break;
      case 'bonus-cancel':
        app.cancelBonus();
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
      case 'ride-jump':
        // Pressed on the way down: pointerdown carries it.
        break;
      case 'brake':
      case 'tuck':
      case 'dog-sprint':
        // Held, not pressed: pointerdown and the lift carry it.
        break;
      case 'play-as':
        // The card of whoever is already played does nothing: there is no one to change places with.
        if ((d.who === 'moxie') !== app.playingMoxie) app.switchCharacter();
        this.trayOpen = false;
        break;
      case 'switch-character':
        app.switchCharacter();
        this.trayOpen = false;
        break;
      case 'dog':
        // A pointer pressed it on the way down. This is the keyboard's Enter or the controller's A on the focused button.
        if (performance.now() - this.dogPressedAt > 700) this.dog(el);
        break;
      case 'dog-nose':
        app.toggleDogFocus();
        break;
      case 'auto-gas':
        app.autoGas = !app.autoGas;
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
    const dayOff = app.dayOff !== null;
    const heliOn = app.heli !== null;

    // The Lead chosen again, or the patrol's goggles changed: the crew portraits with faces are drawn again.
    if (appearanceStamp() !== this.leadDrawn) {
      this.leadDrawn = appearanceStamp();
      for (const key of ['lead', 'tomas', 'ines'] as const) this.root.style.setProperty(`--portrait-${key}`, characterPortrait(key));
    }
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
      this.cruising = false;
      this.rideFast = this.rideSlow = 0;
      this.riderWas = false;
      this.tutorialAuto = false;
      this.tutorialUntil = 0;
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
      this.heliStage = '';
    }

    const playing = !app.modal && !briefing && s.phase !== 'debrief';
    // On a touchscreen a heli day's panel is open while it has to be read or pressed, and folded for the action. Each
    // new part of the day starts folded again.
    const foldable = app.heli !== null || app.dayOff !== null;
    const panelNeeded = app.heli !== null ? heliPanelNeeded(app.heli) : dayOffPanelNeeded(app);
    const heliStage = app.heli ? `${app.heli.hd.stage}|${app.heli.hd.point?.phase ?? ''}|${panelNeeded}` : app.dayOff ? `${app.dayOff.day.stage}|${panelNeeded}` : '';
    if (heliStage !== this.heliStage) {
      this.heliStage = heliStage;
      // Open when it has something to press, folded when it has not; from there the heading's own tap decides.
      if (touch && foldable) this.trackerOpen = panelNeeded;
    }
    // Moxie is being played: her HUD and her buttons stand where the Lead's tools were. None of those is drawn.
    const dog = app.playingMoxie;
    const targeting = touch && app.targeting !== null;
    const deckOn = touch && playing;
    if (!deckOn || targeting || dog) this.trayOpen = false;
    if (!this.trayOpen) this.trayInfo = false;
    const stickOn = deckOn && !ops;
    this.stick.classList.toggle('stick--bar', stickOn && app.touchPedals);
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
    const camScene = `${layout}|${app.view}|${app.targeting ?? ''}|${infoKey}|${s.phase}|${app.playingMoxie}`;
    if (camScene !== this.camScene || app.modal || this.trayOpen || logOpen || this.camForm !== 'compact') this.camOpen = false;
    this.camScene = camScene;
    if (logOpen) this.radioSeen = lastRadio;
    const fresh = compactTouch && !logOpen && !hasPanel && !targeting && !this.trayOpen && lastRadio > this.radioSeen && app.now < this.radioFreshUntil;

    // --- the Riding HUD -------------------------------------------------------
    // On skis or a board, or walking with them carried: the ride readout is up and the corners carry the controls.
    const rider = playing && !dog && riderOut(app);
    const dtR = Math.min(0.1, Math.max(0, app.now - this.renderedAt));
    this.renderedAt = app.now;
    const rideSpeed = rider && s.player.mode === 'ski' ? (s.player.ride?.speed ?? 0) : 0;
    if (rideSpeed >= RIDE_HUD.fast) {
      this.rideFast += dtR;
      this.rideSlow = 0;
    } else {
      this.rideFast = 0;
      if (rideSpeed < RIDE_HUD.slow) this.rideSlow += dtR;
    }
    if (!rider) this.cruising = false;
    else if (!this.cruising && this.rideFast > RIDE_HUD.settle) this.cruising = true;
    else if (this.cruising && this.rideSlow > RIDE_HUD.linger) this.cruising = false;
    // The riding controls: a few seconds the first time, then behind the Controls button.
    const hintSeen = touch ? app.settings.touchHintSeen : app.settings.hintSeen;
    if (rider && !this.riderWas && !hintSeen && !this.tutorialAuto) {
      this.tutorialAuto = true;
      this.tutorialUntil = app.now + RIDE_HUD.tutorial;
    }
    this.riderWas = rider;
    if (!rider) app.rideHud.tutorial = false;
    const tutorialOpen = !app.controllerActive && rider && !this.trayOpen && !targeting && (app.rideHud.tutorial || app.now < this.tutorialUntil);
    // Nothing steps back while there is something urgent on screen or someone to help within reach.
    const urgent = !!s.tour?.alert || (s.tour?.warnings.length ?? 0) > 0 || s.phase === 'incident' || s.phase === 'evacuation' || app.targeting !== null || s.player.channel !== null || app.sim.currentInteraction() !== null;
    // A hover that would hold the HUD up is looked at again now and then: the panel may have gone from under a still mouse.
    if (this.hudHover && rider && this.cruising) {
      const wall = performance.now();
      if (wall - this.hoverCheckedAt > 300) {
        this.hoverCheckedAt = wall;
        this.hudHover = this.mouseAt !== null && this.onPanel(document.elementFromPoint(this.mouseAt.x, this.mouseAt.y));
      }
    }
    const awake = app.padHud || app.now < app.rideHud.wakeUntil || this.hudHover || this.hudFocus || this.trayOpen || this.camOpen || logOpen || tutorialOpen;
    const calm = rider && app.settings.rideHud;
    const focus = calm && this.cruising && !urgent && !awake && !s.paused;
    const eyesQuiet = app.view === 'field' && !!app.eyesView && app.settings.rideHud && !urgent && !awake && !s.paused;
    app.rideHud.rider = rider;
    app.rideHud.focus = focus;
    const wide = layout === 'wide';
    // Field view on a wide screen with a mouse: the group commands and the abilities dock in the bottom right corner.
    const dockOn = wide && !touch && !ops && !playground && !dayOff && !hasPanel && s.phase !== 'debrief';
    // Field view on a wide screen: what needs saying goes under the status bar, not over the snow ahead.
    const linesTop = wide && !ops;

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
      rider ? 'hud--rider' : '',
      calm ? 'hud--calm' : '',
      focus ? 'hud--focus' : '',
      dockOn ? 'hud--dock' : '',
      deckOn ? 'hud--deck' : '',
      dog ? 'hud--moxie' : '',
      // First-Person: what the HUD said is in the Lead's goggles, or Moxie needs none of it. It steps right back, and
      // comes up again for anything urgent, a hand on it, or U for the whole HUD.
      eyesQuiet && app.eyesView !== 'dog' ? 'hud--eyes' : '',
      eyesQuiet && app.eyesView === 'dog' ? 'hud--eyes hud--eyes-dog' : '',
      // From the snowcat's seat the dash is in the picture: what sits along the foot of the screen keeps off it.
      app.view === 'field' && app.catViewShown === 'cab' && !app.heli?.hd.cat?.scene ? 'hud--cab' : '',
    ]
      .filter(Boolean)
      .join(' ');

    morph(this.slots.top, panels.statusBar(app) + panels.topButtons(app, { open: logOpen, unread: lastRadio > this.radioSeen }));
    // On a phone the portraits are too small to press; everywhere else a crew card pins its photo.
    morph(this.slots.left, playground || dayOff ? '' : panels.party(app, { pin: this.director.pin, press: !touch || !narrow, play: touch && playing && !ops ? (dog ? 'moxie' : 'lead') : null, locked: touch ? app.checkSwitch() : null }));

    const showTracker = !briefing && !playground && s.phase !== 'debrief';
    // The resort's minimap is its trails and zones; over the Wild Mountain the minimap is the Wild Mountain's own.
    const wildMap = !!app.heli && onRescueGround(app.heli.hd);
    // The valley road is one road: it has a bar over the picture, not a map.
    const valleyMap = !!app.heli && isRoadRegion(app.heli.hd.region) && !wildMap;
    const roadBar = briefing ? '' : roadHud(app) + catHud(app);
    this.root.classList.toggle('hud--roadbar', roadBar !== '');
    morph(this.slots.road, briefing ? '' : roadBar + roadScene(app));
    // Once an expedition has ended on a cliff, the panel's one remaining action needs the room more than the map.
    // A search is the one time a phone needs the map on the picture: where the Lead and the marks are, with her nose down.
    const searchMap = touch && narrow && wildMap && app.playingMoxie && app.heli?.hd.point?.phase === 'rescue' && app.view === 'field' && !this.trackerOpen;
    this.root.classList.toggle('hud--searchmap', !!searchMap);
    const showMinimap = !ops && (!narrow || searchMap) && !briefing && !valleyMap && !(wildMap && app.heli?.hd.freeride.fatal);
    const head = targeting && !app.modal ? panels.targetBar(app) : dayOff && s.phase !== 'debrief' ? (panel ? '' : dayOffPanel(app, !touch || this.trackerOpen))
      : heliOn && s.phase !== 'debrief' ? heliPanel(app, !touch || this.trackerOpen)
      : showTracker ? panels.tracker(app, this.trackerOpen && !(narrow && hasPanel) && !focus) : '';
    // On a phone the riding controls card takes the passing-message strip under the objective: clear of the rider and the thumbs.
    const strip = compactTouch && tutorialOpen ? rideTutorial(app) : playground ? '' : compactTouch ? (fresh ? panels.radioFresh(app) : '') : narrow && !briefing && !hasPanel ? panels.radio(app, this.radioOpen) : '';
    // The snowcat driver's navigation: beside the minimap on a wide screen, a single row under the objective on a narrow one.
    const nav = briefing ? '' : app.heli?.hd.cat ? catNav(app, narrow) : navCard(navView(app), { form: narrow ? 'compact' : showMinimap ? 'side' : 'full' });
    morph(
      this.slots.right,
      `${head}${narrow ? nav : ''}${strip}${navRow(narrow ? '' : nav, showMinimap ? (wildMap ? this.wildMinimapSlot() : `<button type="button" class="minimap" data-act="minimap" data-static aria-label="Open the operations map${touch ? '' : ' (M)'}"></button>`) : '')}${panel}`,
    );
    if (showMinimap) {
      const holder = this.slots.right.querySelector(wildMap ? '.minimap__zoom' : '.minimap');
      if (holder && this.minimap.parentElement !== holder) holder.appendChild(this.minimap);
      if (app.now - this.minimapAt > 0.2 || app.now < this.minimapAt) {
        this.minimapAt = app.now;
        if (wildMap) this.drawWildMinimap();
        else this.drawMinimap();
      }
    }

    // Someone riding has the riding controls card instead, in its own place.
    const hint = !dayOff && !app.controllerActive && !rider && !dog && !hintSeen && playing && !this.trayOpen && !targeting ? panels.hintCard(app) : '';
    const tutorial = tutorialOpen ? rideTutorial(app) : '';
    // A wide screen has a corner for the ride readout. A narrow one keeps it as a single line above the thumbs.
    morph(this.slots.ride, wide && rider ? `${tutorial}${ridePanel(app, tutorialOpen)}` : '');
    const dockShut = dockOn && focus && !app.sim.abilities(app.selection.zone ?? s.mark).some((a) => a.active);
    if (this.dockFolded && dockOn && !dockShut) this.dockOpenedAt = performance.now();
    this.dockFolded = dockShut;
    morph(this.slots.dock, !dockOn ? '' : dog ? `<div class="dock dock--moxie">${moxieHud(app, 'card')}</div>` : panels.dock(app, dockShut));
    if (this.dockFocus) {
      this.dockFocus = false;
      this.slots.dock.querySelector<HTMLElement>('.ab')?.focus({ preventScroll: true });
    }
    morph(
      this.slots.bottom,
      dog
        ? `${touch && playing ? panels.leadCameraStrip(app) : ''}${panels.prompt(app, { lines: !linesTop, commands: false })}${dockOn || !playing ? '' : `${moxieHud(app, 'line')}${touch ? '' : switchCommand(app)}`}`
        : `${hint}${!wide && !compactTouch ? tutorial : ''}${wide ? '' : rideLine(app, tutorialOpen)}${catDashLine(app)}${panels.leadCameraStrip(app)}${panels.prompt(app, { lines: !linesTop, commands: !dockOn })}${touch || playground || dayOff || dockOn ? '' : panels.abilityBar(app)}`,
    );
    const mapTools = app.modal ? '' : panels.mapTools(app);
    // Stepped back for the ride, the radio is one passing line when someone calls. The riding controls card takes its room while it is up.
    const wideRadio = playground || (wide && tutorialOpen) ? '' : focus ? (app.now < this.radioFreshUntil ? panels.radioFresh(app) : '') : panels.radio(app, this.radioOpen);
    morph(this.slots.radio, narrow ? (logOpen ? panels.radioLog(app) : '') : mapTools + wideRadio);
    const lines = linesTop ? panels.notices(app) : '';
    morph(this.slots.toasts, characterNotice(app) + footBriefCard(app) + panels.toasts(app) + gamepadStatus(app) + switchHoldStatus(app) + (lines ? `<div class="notices">${lines}</div>` : ''));
    morph(this.slots.edges, panels.edgeMarkers(app, width, height));
    morph(this.slots.maptools, narrow ? mapTools : '');
    morph(this.slots.deck, deckOn ? (playground ? playgroundDeck(app) : dog ? moxieDeck(app) : dayOff ? dayOffDeck(app) : panels.deck(app, this.trayOpen)) : '');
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
    } else if (app.overlay === 'commands') {
      overlay = dog ? moxieCommandsOverlay(app) : commandsOverlay(app);
      key = 'commands';
    } else if (s.phase === 'debrief') {
      overlay = dayOff ? dayOffDebrief(app) : heliOn ? heliDebrief(app) : panels.debriefOverlay(app);
      // The bonus section coming or going moves the main button, so the focus is put again.
      key = `debrief:${app.generation}:${bonusDebriefKey(app)}`;
    } else if (s.paused) {
      overlay = panels.pauseOverlay(app);
      key = 'pause';
    } else if (app.bonusDecision) {
      overlay = bonusDecisionOverlay(app);
      key = `bonus:${app.bonusDecision}`;
    }
    // Keep the compact legend out of the panes that define the camera's clear area.
    morph(this.slots.overlay, overlay + gamepadPrompts(app));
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
        const first = this.slots.overlay.querySelector<HTMLElement>('[data-pad-default], .btn--primary');
        // A finger has no use for a focus ring, and focusing can scroll the sheet under it.
        if (!touch) first?.focus({ preventScroll: true });
        this.slots.overlay.querySelector('.debrief, .board, .sheet')?.scrollTo(0, 0);
      } else if (document.activeElement instanceof HTMLElement && this.root.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    }

    this.renderCamera();
    this.measure(layout, width, height, briefing);
    if (layout !== 'wide') app.play = { ...app.clear };
    this.placeCamera(layout);
    this.renderScent(width, height);
  }

  /**
   * Moxie's nose on the snow round her, while she is the one being played and out on it: the ring, which way the
   * scent lies and the ground she has sampled. Her status panel says the same in words; this is the picture of it.
   */
  private renderScent(width: number, height: number): void {
    const app = this.app;
    const s = app.sim.state;
    const d = s.control.moxie;
    const canvas = this.scent;
    const report = app.scentHud;
    const hd = app.heli?.hd ?? null;
    // In the tree wells her nose has people and squirrels both: the ring shows whichever it is reporting.
    const mixed = !!hd?.road && hd.point?.phase === 'rescue' || !!hd?.cat && !!hd.point && atTheSlide(hd.point);
    const onSquirrel = mixed && app.heli?.noseSubject() === 'squirrel';
    // On the valley road her nose is only out during her squirrel break.
    const roadBreak = !!hd?.road?.chase;
    const hunt = hd?.hunt && (onRescueGround(hd) || roadBreak) && (!mixed || onSquirrel) ? hd.hunt : null;
    const point = hd?.point && onRescueGround(hd) && atTheSlide(hd.point) && !onSquirrel ? hd.point : null;
    const out = app.playingMoxie && app.view === 'field' && !app.modal && !app.title && s.phase !== 'briefing' && s.phase !== 'muster' && s.phase !== 'debrief'
      && !s.moxie.aboard && !(hd && (hd.moxieAboard || !onRescueGround(hd) && hd.region !== 'resort' && !roadBreak));
    if (!out) {
      if (!canvas.hidden) canvas.hidden = true;
      // A switch to the Lead and back keeps what she had sampled; a new shift does not.
      if (app.generation !== this.scentGeneration) this.nose.reset();
      this.scentGeneration = app.generation;
      report.shown = false;
      report.presence = 0;
      return;
    }
    if (app.generation !== this.scentGeneration) {
      this.scentGeneration = app.generation;
      this.nose.reset();
    }
    const now = s.clock.shift;
    const noseDown = d.gait === 'sniff' || d.gait === 'dig' || d.clue > 0 || d.digProgress > 0;
    // Only a search is remembered: a squirrel moves, and the rules already say where it is.
    if (!hunt && !point && noseDown && !s.paused) this.nose.note(s.moxie.pos, d.clue, now);
    const nose = point ? pointer(point.sense) : null;
    const model = scentHudModel({
      now, pos: s.moxie.pos, facing: s.moxie.facing, noseDown, clue: d.clue, dig: d.digProgress,
      investigate: /Investigate/.test(d.interaction),
      mixed,
      hunt: hunt ? { strength: hunt.scent.strength, toward: hunt.scent.toward, distance: hunt.scent.distance, under: hunt.scent.under, over: hunt.over } : null,
      rescue: point && nose ? {
        cars: !!point.cars, what: nose.what, strength: nose.strength, toward: nose.toward, distance: nose.distance, under: nose.under,
        left: point.victims.filter((v) => v.status === 'buried').length, over: point.phase !== 'rescue' && !/Digging for/.test(d.interaction),
        helping: /Digging for/.test(d.interaction),
      } : null,
      ears: app.heli?.moxieEars() ?? null,
      heard: moxieHears(s.moxie.pos, hunt && !hunt.over ? hunt.squirrels : [],
        point?.phase === 'rescue' && point.sense.heard ? { toward: point.sense.heard.toward, loud: point.sense.heard.loud } : null),
      memory: this.nose,
    });
    report.shown = model.presence > 0;
    this.root.classList.toggle('hud--scent', report.shown);
    report.mode = model.mode;
    report.presence = model.presence;
    report.strength = model.strength;
    report.pointing = model.toward !== null;
    report.inferred = model.inferred;
    report.trail = model.trail.length;
    report.ears = model.ears ? model.ears.on : null;
    report.heard = model.heard.length;
    report.title = model.title;
    report.detail = model.detail;
    if (!(model.presence > 0)) {
      if (!canvas.hidden) canvas.hidden = true;
      return;
    }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = this.scentSize;
    if (size.w !== width || size.h !== height || size.dpr !== dpr) {
      size.w = width; size.h = height; size.dpr = dpr;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
    }
    if (canvas.hidden) canvas.hidden = false;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawScentHud(ctx, {
      // The words keep out from under the passing messages and the buttons as well as the panels.
      width, height, time: performance.now() / 1000, still: app.settings.reducedMotion, clear: app.markers,
      project: (world) => {
        const on = app.sight(world);
        return on.ahead ? on : null;
      },
    }, model, s.moxie.pos);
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
    const heads = [...all(slots.top, '.status, .topbtns'), ...all(slots.left, '.party'), ...all(slots.right, '.tracker, .targetbar, .radio-fresh, .radio, .navcard')];
    const lowers = [...all(slots.right, '.panel, .minimap'), ...all(slots.bottom), ...all(slots.ride), ...all(slots.dock), ...all(slots.radio), ...all(slots.maptools), ...all(slots.deck, '.deck__quick, .deck__main'), ...all(slots.tray), ...(stick ? [stick] : [])];
    const gap = 6;
    const none: CameraPlacement = { form: 'none', x: 0, y: 0, w: 0, h: 0, thumbOnly: false, sheet: null };
    const party = rect(slots.left.querySelector('.party'));
    const statusBottom = rect(slots.top.querySelector('.status'))?.bottom ?? frame.top;
    let placement = none;
    let dock = false;

    if (this.app.playground || (this.app.playingMoxie && this.app.view === 'field')) {
      // The playground has no crew; Moxie's field view uses this space for terrain.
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
        // The Riding HUD folds the camera to its card for the ride. The card still opens the photo.
        const fold = this.app.rideHud.rider && this.app.settings.rideHud;
        const full = fold ? 0 : room >= need + slack(need) ? need : room >= CAMERA_SHORT_H + slack(CAMERA_SHORT_H) ? CAMERA_SHORT_H : 0;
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

    // Moxie's job card at the foot of a lap with Tomas, on a wide screen: in the clear between the roster and the
    // right-hand column, not over the minimap beside the panel.
    const footBrief = toasts.querySelector('.foot-brief');
    let briefW = '';
    let briefX = '';
    if (footBrief && layout === 'wide') {
      const edges = Array.from(this.slots.right.querySelectorAll('.minimap, .minimap__zoom, .panel, .tracker, .targetbar')).map(rect).filter((r): r is DOMRect => !!r);
      const right = edges.length ? Math.min(...edges.map((r) => r.left)) : frame.right;
      const room = right - left.right - 24;
      if (room > 0) {
        const center = (left.right + right) / 2;
        briefW = `${Math.round(Math.max(240, Math.min(460, room)))}px`;
        briefX = `${Math.round(center - (frame.left + frame.width / 2))}px`;
      }
    }
    if (this.root.style.getPropertyValue('--brief-w') !== briefW) this.root.style.setProperty('--brief-w', briefW || null);
    if (this.root.style.getPropertyValue('--brief-x') !== briefX) this.root.style.setProperty('--brief-x', briefX || null);

    // The ride readout's height, so the radio can sit on top of it.
    const rideH = `${Math.round(this.slots.ride.getBoundingClientRect().height)}px`;
    if (this.root.style.getPropertyValue('--ride-h') !== rideH) this.root.style.setProperty('--ride-h', rideH);

    if (layout === 'wide') {
      insets.left = left.right;
      insets.right = Math.min(392, Math.max(0, width - left.right - 320));
      insets.top = top.bottom;
      insets.bottom = 96;
      app.clear = { l: insets.left, t: insets.top, r: width - insets.right, b: height - insets.bottom };
      app.markers = app.clear;
      // The field view's playfield: between the crew column and the objective column, under the status bar. The same
      // whether the panels have stepped back or not, so the camera does not move when they do.
      const status = rect(this.slots.top.querySelector('.status'));
      const column = this.slots.right.getBoundingClientRect();
      app.play = ops ? { ...app.clear } : { l: left.right + 8, t: (status?.bottom ?? top.bottom) + 6, r: Math.max(left.right + 240, column.left - 8), b: height - 14 };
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
    // What runs along the bottom across the middle of the picture (Moxie's card, the ride's readout, the camera's row
    // of buttons): the one being played is framed above it, not behind it. Narrow buttons at a side, over a thumb, are
    // left out: the figure is framed in the middle.
    const bar = (l: number, r: number): number => {
      const from = l + (r - l) * 0.3;
      const to = r - (r - l) * 0.3;
      let at = height;
      if (ops) return at;
      for (const el of Array.from(this.slots.bottom.children)) {
        const b = rect(el);
        if (b && b.right > from && b.left < to && b.top > height * 0.45) at = Math.min(at, b.top);
      }
      return at;
    };
    const strips = Math.max(top.bottom, left.height > 0 ? left.bottom : 0);
    if (layout === 'portrait') {
      insets.left = 0;
      insets.right = 0;
      // One objective row is always counted, so the map does not jump when the objective changes length.
      insets.top = strips + 4 + (briefing ? 0 : 56);
      insets.bottom = height - frame.bottom + 66;
      const under = headline ? headline.bottom + 4 : strips + 4;
      const floor = ops ? (panel ? panel.top : height - insets.bottom) : Math.min(panel?.top ?? height, deck?.top ?? height, stick?.top ?? height, bar(frame.left, frame.right));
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
      : (() => {
        const l = stick ? stick.right + 4 : frame.left;
        const r = panel ? panel.left - 6 : deck ? deck.left - 4 : frame.right;
        return { l, t: under, r, b: Math.min(frame.bottom - 6, bar(l, r) - 4) };
      })();
    // The sheet has the right-hand side when it is open, so messages move under the objective on the left.
    if (panel) place(under + 2, 'left');
    else place(Math.max(insets.top, (fresh?.bottom ?? 0) + 4) + 2, 'right');
    markers();
  }

  /** The Wild Mountain's minimap, with the next regroup and what is left of the line under it. */
  private wildMinimapSlot(): string {
    const app = this.app;
    const lines = this.wildModel ? wildMinimapText(this.wildModel) : [];
    const zoom = WILD_MINIMAP_ZOOMS[app.wildMinimapZoom];
    return `<div class="minimap minimap--wild" data-key="wild-minimap">`
      + `<button type="button" class="minimap__zoom" data-act="wild-minimap" data-static aria-label="Minimap zoom: ${Math.round(toMetres(zoom * 2))} m across. Press for the next zoom; View opens the whole mountain."></button>`
      + `<p class="minimap__note">${lines.map((l) => `<span>${esc(l)}</span>`).join('')}<span class="minimap__hint">View · whole mountain</span></p></div>`;
  }

  private wildModel: WildMinimapModel | null = null;

  private drawWildMinimap(): void {
    const app = this.app;
    const sim = app.heli;
    if (!sim) return;
    const s = sim.state;
    this.wildModel = wildMinimapModel(sim.hd, {
      lead: s.player.pos, leadFacing: s.player.facing, moxie: s.moxie.pos, moxieFacing: s.moxie.facing, playing: s.control.owner === 'moxie' ? 'moxie' : 'lead',
    }, app.wildMinimapZoom, MINIMAP.h / MINIMAP.w);
    drawWildMinimap(this.minimap.getContext('2d') as CanvasRenderingContext2D, MINIMAP, this.wildModel, app.wildGround);
  }

  private drawMinimap(): void {
    const app = this.app;
    const s = app.sim.state;
    const ctx = this.minimap.getContext('2d') as CanvasRenderingContext2D;
    // The whole mountain, unless the player is driving the snowcat: then a closer window on the road ahead.
    const nav = navView(app);
    const win = minimapWindow(nav, MINIMAP);
    const k = win.k;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, MINIMAP.w, MINIMAP.h);
    if (app.ground) {
      const gk = app.ground.width / WORLD.width;
      ctx.drawImage(app.ground, win.x * gk, win.y * gk, win.w * gk, win.h * gk, 0, 0, MINIMAP.w, MINIMAP.h);
    }
    ctx.scale(k, k);
    ctx.translate(-win.x, -win.y);
    ctx.lineJoin = 'round';

    for (const e of EDGES) {
      ctx.strokeStyle = e.rating ? 'rgba(16,22,34,0.82)' : e.kind === 'groomed' ? 'rgba(255,255,255,0.75)' : e.kind === 'cat-track' ? 'rgba(255,196,110,0.8)' : 'rgba(150,200,255,0.7)';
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
    if (s.snowmobile.recovery) dot(s.tomas.pos, 78, PAL.teal, '#ffffff');
    else dot(s.tomas.pos, 44, PAL.heliBlue);
    // Aboard the patrol shuttle she is still a dot on the map: it is how the Lead sees her coming up.
    if (!s.moxie.aboard || s.moxie.shuttle) dot(s.moxie.pos, 44, PAL.moxieCoat);
    dot(s.player.pos, 62, PAL.patrolRed, '#ffffff');
    drawNavMinimap(ctx, nav, 1 / k);
  }
}
