// The HTML HUD. It reads the shared simulation state through the App, renders
// markup every frame and patches it in, and turns clicks into App calls.

import type { App } from '../app/app';
import type { Layout } from '../app/touch';
import { layoutOf, stickVector } from '../app/touch';
import { spriteCanvas } from '../game/art/atlas';
import { PAL } from '../game/art/palette';
import { droneAirborne } from '../sim/drone';
import type { LandmarkId, ZoneId } from '../sim/resort';
import { EDGES, LANDMARKS, MANAGED_ZONE_IDS, WORLD, ZONES } from '../sim/resort';
import type { AbilityId } from '../sim/types';
import { morph } from './morph';
import * as panels from './panels';

const MINIMAP = { w: 150, h: 225 };
/** A finger may slide this far on a button and still press it. */
const PRESS_SLOP = 14;

const PORTRAITS: Record<string, { sprite: string; focusY: number }> = {
  lead: { sprite: 'lead-f-0', focusY: 0.02 },
  moxie: { sprite: 'moxie-sit', focusY: 0.1 },
  tomas: { sprite: 'tomas-f-0', focusY: 0.02 },
  ines: { sprite: 'snowcat', focusY: 0.4 },
  flight: { sprite: 'heli', focusY: 0.5 },
  patient: { sprite: 'guest-1-sit', focusY: 0.1 },
  drone: { sprite: 'drone', focusY: 0.5 },
  people: { sprite: 'sheltered', focusY: 0.5 },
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

  constructor(
    private readonly app: App,
    root: HTMLElement,
  ) {
    this.root = root;
    this.trackerOpen = layoutOf(window.innerWidth, window.innerHeight, app.touch) === 'wide';
    for (const name of ['top', 'left', 'right', 'bottom', 'radio', 'toasts', 'edges', 'maptools', 'deck', 'tray', 'overlay']) {
      const el = document.createElement('div');
      el.className = `hud-${name}`;
      root.appendChild(el);
      this.slots[name] = el;
    }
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
    const briefing = s.phase === 'briefing';

    if (app.generation !== this.generation) {
      this.generation = app.generation;
      this.briefingMin = false;
      this.trayOpen = false;
      this.radioOpen = false;
      this.radioSeen = this.radioHeard = s.radio[s.radio.length - 1]?.id ?? 0;
      this.radioFreshUntil = 0;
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

    const playing = !app.modal && !briefing && s.phase !== 'debrief';
    const targeting = touch && app.targeting !== null;
    const deckOn = touch && playing;
    if (!deckOn || targeting) this.trayOpen = false;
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
    if (logOpen) this.radioSeen = lastRadio;
    const fresh = compactTouch && !logOpen && !hasPanel && !targeting && !this.trayOpen && lastRadio > this.radioSeen && app.now < this.radioFreshUntil;

    this.root.className = [
      'hud',
      narrow ? 'hud--narrow' : 'hud--wide',
      `hud--${layout}`,
      touch ? 'hud--touch' : 'hud--mouse',
      `hud--${app.view}`,
      `hud--${s.phase}`,
      hasPanel ? 'hud--panel' : '',
      folded ? 'hud--panel-min' : '',
      targeting ? 'hud--targeting' : '',
      this.trayOpen ? 'hud--tray' : '',
      app.settings.reducedMotion ? 'hud--still' : '',
      s.paused ? 'hud--paused' : '',
    ]
      .filter(Boolean)
      .join(' ');

    morph(this.slots.top, panels.statusBar(app) + panels.topButtons(app, { open: logOpen, unread: lastRadio > this.radioSeen }));
    morph(this.slots.left, panels.party(app));

    const showTracker = !briefing && s.phase !== 'debrief';
    const showMinimap = !ops && !narrow && !briefing;
    const head = targeting && !app.modal ? panels.targetBar(app) : showTracker ? panels.tracker(app, this.trackerOpen && !(narrow && hasPanel)) : '';
    const strip = compactTouch ? (fresh ? panels.radioFresh(app) : '') : narrow && !briefing && !hasPanel ? panels.radio(app, this.radioOpen) : '';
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
    morph(this.slots.bottom, `${hint}${panels.prompt(app)}${touch ? '' : panels.abilityBar(app)}`);
    const mapTools = app.modal ? '' : panels.mapTools(app);
    morph(this.slots.radio, narrow ? (logOpen ? panels.radioLog(app) : '') : mapTools + panels.radio(app, this.radioOpen));
    morph(this.slots.toasts, panels.toasts(app));
    morph(this.slots.edges, panels.edgeMarkers(app, width, height));
    morph(this.slots.maptools, narrow ? mapTools : '');
    morph(this.slots.deck, deckOn ? panels.deck(app, this.trayOpen) : '');
    morph(this.slots.tray, deckOn && this.trayOpen ? panels.toolsTray(app) : '');

    let overlay = '';
    let key = '';
    if (app.dialog) {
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
      this.overlayKey = key;
      if (key) {
        const first = this.slots.overlay.querySelector<HTMLElement>('.btn--primary');
        // A finger has no use for a focus ring, and focusing can scroll the sheet under it.
        if (!touch) first?.focus({ preventScroll: true });
        this.slots.overlay.querySelector('.debrief, .board, .sheet')?.scrollTo(0, 0);
      } else if (document.activeElement instanceof HTMLElement && this.root.contains(document.activeElement)) {
        document.activeElement.blur();
      }
    }

    this.measure(layout, width, height, briefing);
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
      const floor = ops ? (panel ? panel.top : height - insets.bottom) : Math.min(deck?.top ?? height, stick?.top ?? height);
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
      : { l: stick ? stick.right + 4 : frame.left, t: under, r: deck ? deck.left - 4 : frame.right, b: frame.bottom - 6 };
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
