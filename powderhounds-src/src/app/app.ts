// The controller between input, the simulation and the two renderers. It owns
// view-only state (which view is up, what is selected, toasts) and turns key
// presses, clicks and touches into simulation commands. Every input device ends
// in the same calls here, so there is one game and not a keyboard one and a
// touch one. It never changes mission state itself and never reads the
// simulation's hidden truth.

import { planDrive } from '../sim/autopilot';
import type { Vec } from '../sim/geometry';
import { closestPointOnPolyline, dist, length } from '../sim/geometry';
import { fixtureSeed } from '../sim/fixtures';
import { MissionSim, edgesUnderDebris } from '../sim/mission';
import type { LandmarkId, ManagedZoneId, TravelMode, ZoneId } from '../sim/resort';
import { LANDMARKS, ZONES, controlPointOf, nearestOnNetwork } from '../sim/resort';
import { PlaygroundSim, STATIONS } from '../sim/playground';
import type { RideTuning } from '../sim/riding';
import { resetRideTuning, tuneRide } from '../sim/riding';
import { DEFAULT_SEED, scenarioKind } from '../sim/scenario';
import { TourSim, isTour } from '../sim/tour';
import type { AbilityId, Result, RiderKind, SimEvent, StationId, TourCue, TourMarkerKind } from '../sim/types';
import type { SoundName } from './audio';
import { Sound } from './audio';
import type { CameraSubject } from './camera';
import { ABILITY_SUBJECT } from './camera';
import type { Layout } from './touch';
import { padSteer } from './touch';

export type View = 'field' | 'ops';
export type Targeting = null | 'moxie' | 'cannon';
export type Overlay = null | 'stormboard' | 'help' | 'settings';

export interface Settings {
  sound: boolean;
  reducedMotion: boolean;
  shake: 'off' | 'subtle';
  /** The field camera on a rider: looking ahead and pulling back with speed, or fixed on the Lead as it always was. */
  camera: 'cinematic' | 'classic';
  /** What the player rides on a tour and in the playground. */
  gear: RiderKind;
  hintSeen: boolean;
  touchHintSeen: boolean;
  /** Riding HUD: while the player is riding, everything that is not needed to ride steps back. Off keeps the whole HUD up. */
  rideHud: boolean;
  /**
   * The operations map: the mountain standing up in relief, or the classic top-down sheet. The field view is top-down
   * either way. Until the player picks one it is the Dimensional Map wherever there is graphics hardware to draw it.
   */
  mapMode: MapMode | 'auto';
  /** How much the Dimensional Map draws: every tree and the full mesh, or half of each for a slower machine. */
  terrain: 'high' | 'low';
}

export type MapMode = 'dimensional' | 'classic';

/** What the scene reports about the Dimensional Map, for the HUD and the browser checks. */
export interface MapStatus {
  /** False where WebGL2 could not be had, or its context has been lost: the classic map is the only map. */
  available: boolean;
  /** WebGL is being run on the processor. The Dimensional Map still works, a frame at a time, so the classic map is what opens. */
  software: boolean;
  /** 0 top-down, 1 dimensional, between while the view is changing. */
  tilt: number;
  detail: 'high' | 'low';
  triangles: number;
  sprites: number;
  /** Milliseconds the last terrain frame took to submit, and how many frames have been drawn. */
  drawMs: number;
  frames: number;
  /** One-off cost of building the mountain at start-up, in milliseconds. */
  buildMs: number;
  gpu: string;
}

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'warn' | 'good';
  until: number;
}

export interface ConfirmDialog {
  title: string;
  body: string;
  confirm: string;
  run: () => void;
  /** What the other button says, when "Cancel" would read as the action itself. */
  dismiss?: string;
}

export interface MapHit {
  landmark: LandmarkId | null;
  zone: ZoneId | null;
  /** Where on the screen the tap was, in screen pixels. Markers are found by where they are drawn. */
  screen?: Vec;
  /** Dimensional Map: the tap was on a route's broken line where it runs behind a ridge, and went to that route. Its name. */
  behind?: string | null;
  /** Dimensional Map: there is ground behind what was tapped that this camera cannot reach. */
  shadows?: boolean;
}

/** Someone or something the mountain is hiding on the Dimensional Map, for the HUD to point at. */
export interface HiddenThing {
  key: string;
  label: string;
  pos: Vec;
}

/** Seconds between two hints about ground behind a ridge. A hint, not a nag. */
const BEHIND_HINT_EVERY = 45;

const SETTINGS_KEY = 'powderhounds.settings.v1';
/** Held to brake on skis or a board. Nothing else in the game uses it. */
export const BRAKE_KEY = 'KeyB';
const MOVE_KEYS: Record<string, Vec> = {
  KeyW: { x: 0, y: -1 },
  ArrowUp: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  ArrowDown: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  ArrowLeft: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};
export const ABILITY_ORDER: readonly AbilityId[] = ['moxie-search', 'moxie-recall', 'probe', 'patrol-charge', 'ridge-cannon', 'drone', 'snowcat', 'helicopter'];

/** One simulation class per kind of scenario, picked by the seed, so a seed link opens the scenario it names. */
function createSim(seed: string, gear: RiderKind): MissionSim {
  const kind = scenarioKind(seed);
  // Numbers tuned in the playground stay in the playground.
  if (kind !== 'playground') resetRideTuning();
  const sim = kind === 'playground' ? new PlaygroundSim(seed) : kind === 'tour' ? new TourSim(seed) : new MissionSim(seed);
  if (kind !== 'shift' && gear === 'board') sim.setGear('board');
  return sim;
}

const TOUR_SOUND: Partial<Record<TourCue, SoundName>> = {
  muster: 'good',
  beacons: 'good',
  'lead-out': 'whistle',
  hold: 'whistle',
  follow: 'whistle',
  slow: 'click',
  gathered: 'good',
  warning: 'whine',
  'called-back': 'click',
  missing: 'bark',
  found: 'found',
  rejoined: 'good',
  handover: 'good',
  handoff: 'good',
  lodge: 'good',
  fall: 'deny',
};

const query = (q: string): boolean => typeof window.matchMedia === 'function' && window.matchMedia(q).matches;

function loadSettings(): Settings {
  const prefersReduced = query('(prefers-reduced-motion: reduce)');
  // A phone's GPU gets the lighter mountain to start with. Either can be changed in Settings.
  const handheld = query('(pointer: coarse)') && !query('(any-pointer: fine)');
  const base: Settings = {
    sound: true,
    reducedMotion: prefersReduced,
    shake: prefersReduced ? 'off' : 'subtle',
    camera: 'cinematic',
    gear: 'ski',
    hintSeen: false,
    touchHintSeen: false,
    rideHud: true,
    mapMode: 'auto',
    terrain: handheld ? 'low' : 'high',
  };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...base, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    // Storage can be blocked; the defaults still work.
  }
  return base;
}

export class App {
  sim: MissionSim;
  seed: string;
  /** Debug time multiplier from ?speed=. 1 in normal play. */
  readonly speed: number;
  /**
   * The opening screen is up: the poster and Start Patrol, in front of the briefing. Once per page load. Restarting
   * a shift, pausing or changing view never brings it back.
   */
  title = true;
  view: View = 'ops';
  selection: { zone: ZoneId | null; landmark: LandmarkId | null } = { zone: null, landmark: null };
  targeting: Targeting = null;
  dialog: ConfirmDialog | null = null;
  overlay: Overlay = 'stormboard';
  toasts: Toast[] = [];
  /** Name of the landmark the player just reached, shown briefly like an MMO zone title. */
  banner: { text: string; until: number } | null = null;
  /** Remaining auto-travel points. */
  route: Vec[] = [];
  settings: Settings;
  readonly sound = new Sound();
  /** Bumped on every restart so the renderers know to rebuild. */
  generation = 0;
  /** Real seconds since load, for view-only timers. */
  now = 0;
  /** Screen pixels the HUD covers, so the operations map can fit the resort into what is left. */
  insets = { left: 0, right: 0, top: 0, bottom: 0 };
  /** Narrow screens: sit the fitted resort at the top of the free space, clear of a bottom sheet. */
  mapAtTop = false;
  /** Screen rectangles of HUD pieces that float over the map area, so map labels can keep out from under them. */
  hudRects: { x: number; y: number; w: number; h: number }[] = [];
  /** Scene hook for effects tied to simulation events. */
  fx: ((event: SimEvent) => void) | null = null;
  /** Pointer position in world coordinates, set by the scene. */
  pointerWorld: Vec | null = null;
  /** World to screen pixels, set by the scene. Shared by the HUD's edge markers and the browser check. */
  project: (world: Vec) => Vec = (world) => world;
  /** The scene's camera: zoom, the map point at the middle of the screen, how far it has moved from the field view to the map, and how far the map has tilted. */
  camera = { zoom: 1, x: 0, y: 0, blend: 1, tilt: 0 };
  /** The Dimensional Map as the scene has it. Until the scene says otherwise there is only the classic map. */
  map: MapStatus = { available: false, software: false, tilt: 0, detail: 'high', triangles: 0, sprites: 0, drawMs: 0, frames: 0, buildMs: 0, gpu: '' };
  /** Dimensional Map: the crew and marks that are behind a ridge this frame. Set by the scene. */
  readonly hidden: HiddenThing[] = [];
  private behindHintAt = -Infinity;
  /** From ?map=classic or ?map=dimensional: hold the map in one mode for this visit, whatever is saved. For checks and screenshots. */
  readonly mapPin: MapMode | null;
  /** Zoom steps asked for by HUD buttons; the scene consumes them. */
  zoomSteps = 0;
  /** Bumped by Fit Resort; the scene brings the whole mountain back into view when it changes. */
  fitRequests = 0;
  /** The painted mountain, shared with the minimap. */
  ground: HTMLCanvasElement | null = null;
  /** True while the on-screen interact button is held down, the pointer's version of holding E. */
  holdInteract = false;
  /**
   * True while the player is using a touchscreen: the HUD shows the thumbstick and the action button
   * and words its hints for fingers. It follows whichever input was used last, so a laptop with a
   * touchscreen gets the controls for the hand that is actually on it.
   */
  touch: boolean;
  /** From ?fx=full or ?fx=low: hold the thrown snow at one level and do not adapt it to the frame rate. For tuning and screenshots. */
  readonly effects: 'auto' | 'full' | 'low';
  /** From ?perf=1 (an overlay) or ?perf=log (the console): the developer performance readout in src/dev/perf.ts. */
  readonly profiler: 'off' | 'overlay' | 'log';
  /** Opened with ?fixture=: the storm board also offers the one-, two- and three-person test shifts. */
  readonly qa: boolean;
  /** True when a mouse or trackpad is also attached, so the help can list both sets of controls. */
  readonly hybrid: boolean;
  /** Which arrangement of the HUD this screen gets. Set by the HUD every frame. */
  layout: Layout = 'wide';
  /** Direction held on the thumbstick. Added to the movement keys, so the two never fight. */
  stick: Vec = { x: 0, y: 0 };
  /** A game controller's left stick and brake, read every frame. Added to the keys and the thumbstick. */
  readonly pad = { x: 0, y: 0, brake: false, connected: false };
  /** True while the on-screen brake is held down. */
  holdBrake = false;
  /** What the scene measured last frame, for the playground's readout. View-only. */
  perf = { frameMs: 0, updateMs: 0, quality: 1, spray: 0, trackPoints: 0 };
  /** The part of the screen where the world shows with no HUD over it, in screen pixels. Set by the HUD. */
  clear = { l: 0, t: 0, r: 0, b: 0 };
  /** `clear`, less what passes over it for a moment: a radio call, a message, a prompt. Off-screen markers stay inside it. */
  markers = { l: 0, t: 0, r: 0, b: 0 };
  /** True from Follow Route until the trip ends or the player takes over. */
  riding = false;
  /**
   * The crew member or tool the player last acted on, and the last place they tapped on the mountain. The Patrol
   * Camera shows a photo as a consequence of the action; nothing here delays or changes the action itself.
   */
  camCue: { subject: CameraSubject; ability: AbilityId | null; serial: number } | null = null;
  lastTap: { pos: Vec; serial: number } | null = null;
  /** Guided tour: the marker the next tap on the map places, the marker the next tap moves, and the marker that is selected. */
  tourTool: TourMarkerKind | null = null;
  tourMove: number | null = null;
  tourMarker: number | null = null;

  /**
   * The Riding HUD. `focus` is how far the HUD has stepped back for the ride, 0 to 1, and `riding` whether it has: both
   * are set by the HUD every frame. `wakeUntil` holds the whole HUD up until then: a hover, a focused control, a
   * controller button or the Controls button asks for it. `tutorial` is the riding controls card, opened by hand.
   * `accel` is how the rider's speed is changing, smoothed, for the riding state the HUD words.
   */
  rideHud = { rider: false, focus: false, wakeUntil: 0, tutorial: false, accel: 0 };
  /**
   * Field view: the part of the screen left to the game by the panels round its edge, in screen pixels. The riding
   * camera keeps the Lead and the way ahead inside it. Set by the HUD.
   */
  play = { l: 0, t: 0, r: 0, b: 0 };

  private keys = new Set<string>();
  private padHeld = new Set<number>();
  private lastSpeed = 0;
  private nextToast = 1;
  private lastRadioSound = -10;
  private stall = 0;
  private lastTouchAt = -10;
  private heldKey = '';
  private readonly releaseHooks: (() => void)[] = [];

  constructor() {
    const params = new URLSearchParams(window.location.search);
    // ?fixture=one|two|three is shorthand for a seed known to draw that many buried people.
    this.seed = (params.get('seed') ?? '').trim() || fixtureSeed(params.get('fixture')) || DEFAULT_SEED;
    this.qa = params.has('fixture');
    const speed = Number(params.get('speed'));
    this.speed = Number.isFinite(speed) && speed >= 0.25 && speed <= 8 ? speed : 1;
    const fx = params.get('fx');
    this.effects = fx === 'full' || fx === 'low' ? fx : 'auto';
    const perf = params.get('perf');
    this.profiler = perf === null || perf === '0' || perf === 'off' ? 'off' : perf === 'log' ? 'log' : 'overlay';
    const map = params.get('map');
    this.mapPin = map === 'classic' || map === 'dimensional' ? map : null;
    this.settings = loadSettings();
    this.sound.enabled = this.settings.sound;
    this.touch = query('(pointer: coarse)') || (query('(hover: none)') && navigator.maxTouchPoints > 0);
    this.hybrid = query('(any-pointer: fine)');
    this.sim = createSim(this.seed, this.settings.gear);
    this.sim.drainEvents();
    this.enterPlayground();
    this.bindKeys();
    this.bindPointers();
  }

  // --- lifecycle -------------------------------------------------------------

  restart(seed: string): void {
    this.seed = seed.trim() || DEFAULT_SEED;
    this.sim = createSim(this.seed, this.settings.gear);
    this.sim.drainEvents();
    this.clearTourTools();
    this.view = 'ops';
    this.selection = { zone: null, landmark: null };
    this.targeting = null;
    this.dialog = null;
    this.overlay = 'stormboard';
    this.enterPlayground();
    this.toasts = [];
    this.banner = null;
    this.route = [];
    this.riding = false;
    this.rideHud = { rider: false, focus: false, wakeUntil: 0, tutorial: false, accel: 0 };
    this.lastSpeed = 0;
    this.camCue = null;
    this.lastTap = null;
    this.keys.clear();
    this.releaseHeld();
    this.generation++;
    const url = new URL(window.location.href);
    if (this.seed === DEFAULT_SEED) url.searchParams.delete('seed');
    else url.searchParams.set('seed', this.seed);
    url.searchParams.delete('fixture');
    window.history.replaceState(null, '', url);
  }

  saveSettings(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    this.sound.setEnabled(this.settings.sound);
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // Not persisted; still applies for this session.
    }
  }

  /**
   * Start Patrol on the opening screen: on to the briefing, which has been waiting underneath on the seed the address
   * asked for. Nothing in the shift starts here. That is still Head out, from the operations map.
   */
  startPatrol(): void {
    if (!this.title) return;
    this.title = false;
    this.sound.play('click');
  }

  /** The Riding Playground has no opening screen and no briefing: straight onto the snow, in the field view. */
  private enterPlayground(): void {
    if (!this.playground) return;
    this.title = false;
    this.overlay = null;
    this.view = 'field';
  }

  /** The Riding Playground, when that is what is open. */
  get playground(): PlaygroundSim | null {
    return this.sim instanceof PlaygroundSim ? this.sim : null;
  }

  // --- riding ----------------------------------------------------------------

  /** Skis or a snowboard, on a tour and in the playground. Remembered for next time. */
  setGear(kind: RiderKind): void {
    if (this.sim.state.player.gear === kind) return;
    if (!this.attempt(this.sim.setGear(kind))) return;
    this.saveSettings({ gear: kind });
    this.toast(kind === 'board' ? 'On the snowboard: wider arcs, deeper lean' : 'On skis: quick turns, tight lines', 'info');
  }

  /** Why Walk / Hike cannot be switched right now, or null. The same reason the V key gives. */
  checkHike(): string | null {
    if (!this.sim.canHike()) return 'Walk / Hike is for skis and a snowboard';
    return this.sim.checkHike();
  }

  /**
   * Walk / Hike: step out of the skis or off the board and carry them, or clip back in. The deliberate way back up to
   * a missed marker or a guest above: slow, and slower the steeper it climbs.
   */
  toggleHike(): void {
    if (this.modal || this.view !== 'field') return;
    const s = this.sim.state;
    if (s.phase === 'briefing' || s.phase === 'muster' || s.phase === 'debrief') return;
    const reason = this.checkHike();
    if (reason) {
      this.deny(reason);
      return;
    }
    const walking = s.player.hike !== null;
    this.stopTravel();
    if (!this.attempt(this.sim.toggleHiking())) return;
    const gear = s.player.gear === 'board' ? 'board' : 'skis';
    const key = this.touch ? 'Clip In' : 'V';
    this.toast(walking ? `Clipped in: back on your ${gear}` : `${gear === 'board' ? 'Board' : 'Skis'} off: walking, slower the steeper it climbs. ${key} to ride again`, 'info');
  }

  /** The Riding HUD setting: step back while riding, or keep everything up. Remembered. */
  toggleRideHud(): void {
    const on = !this.settings.rideHud;
    this.saveSettings({ rideHud: on });
    this.rideHud.wakeUntil = 0;
    this.toast(on ? 'Riding HUD: the panels step back while you ride' : 'Full HUD: every panel stays up while you ride', 'info');
    this.sound.play('click');
  }

  /** Bring the whole HUD up for a few seconds: a hover, a focused control or a controller button asked for it. */
  wakeHud(seconds = 3): void {
    this.rideHud.wakeUntil = Math.max(this.rideHud.wakeUntil, this.now + seconds);
  }

  goStation(id: StationId): void {
    const pg = this.playground;
    if (!pg || this.modal) return;
    this.stopTravel();
    if (this.attempt(pg.goStation(id))) this.view = 'field';
  }

  tuneRide(key: keyof RideTuning, direction: -1 | 1): void {
    if (!this.playground) return;
    tuneRide(this.sim.state.player.gear, key, direction);
    this.sound.play('click');
  }

  resetTuning(): void {
    if (!this.playground) return;
    resetRideTuning();
    this.toast('Tuning back to the shipped numbers', 'info');
    this.sound.play('click');
  }

  toggleTraffic(): void {
    const pg = this.playground;
    if (!pg) return;
    pg.setTraffic(!pg.state.playground?.traffic);
    this.sound.play('click');
  }

  /** The guided tour, when that is the scenario being played. */
  get tour(): TourSim | null {
    return isTour(this.sim) ? this.sim : null;
  }

  get modal(): boolean {
    return this.title || this.dialog !== null || this.overlay !== null || this.sim.state.phase === 'debrief';
  }

  // --- frame -----------------------------------------------------------------

  frame(dt: number): void {
    this.now += dt;
    // Nothing in the shift moves behind the opening screen.
    if (this.title) return;
    const s = this.sim.state;
    // Whatever changed the view, opened an overlay or paused the shift, nothing stays held across it.
    const heldKey = `${this.view}|${this.modal}|${s.paused}`;
    if (heldKey !== this.heldKey) {
      this.heldKey = heldKey;
      this.releaseHeld();
    }
    this.pollPad();
    const move = this.modal ? { x: 0, y: 0 } : this.moveVector();
    if (length(move) > 0) {
      this.route = [];
      this.riding = false;
    }
    this.sim.setMoveInput(move);
    this.sim.setBrake(!this.modal && (this.keys.has(BRAKE_KEY) || this.pad.brake || this.holdBrake));
    this.feedRoute(dt);
    if (this.riding && this.route.length === 0 && s.player.moveTarget === null) this.riding = false;
    if (!this.modal && (this.keys.has('KeyE') || this.holdInteract) && this.sim.currentInteraction()?.id === 'dig') this.sim.interact();
    this.sim.step(dt * this.speed);
    const speed = s.player.mode === 'ski' ? (s.player.ride?.speed ?? 0) : 0;
    if (dt > 0 && !s.paused) this.rideHud.accel += ((speed - this.lastSpeed) / (dt * this.speed) - this.rideHud.accel) * Math.min(1, dt * 5);
    this.lastSpeed = speed;
    for (const event of this.sim.drainEvents()) this.handle(event);
    this.toasts = this.toasts.filter((t) => t.until > this.now);
    if (this.banner && this.banner.until < this.now) this.banner = null;
    if (this.targeting === 'moxie' && this.sim.checkMoxieSearch(null)) this.targeting = null;
    if (s.phase === 'debrief') {
      this.targeting = null;
      this.clearTourTools();
    }
    if (this.tourMarker !== null && !this.tourMarkerInfo()) this.tourMarker = this.tourMove = null;
  }

  private moveVector(): Vec {
    const v = { x: this.stick.x + this.pad.x, y: this.stick.y + this.pad.y };
    for (const code of this.keys) {
      const d = MOVE_KEYS[code];
      if (d) {
        v.x += d.x;
        v.y += d.y;
      }
    }
    return v;
  }

  /**
   * A game controller, when one is plugged in: the left stick steers, as far over as it is pushed, the d-pad
   * steers like the arrow keys, and A, B or either trigger brakes. X is Walk / Hike and Y shows or hides the whole
   * HUD while riding. Everything else stays on the keys and the HUD.
   */
  private pollPad(): void {
    const pad = this.pad;
    pad.x = pad.y = 0;
    pad.brake = false;
    pad.connected = false;
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      pad.connected = true;
      const steer = padSteer(gp.axes[0] ?? 0, gp.axes[1] ?? 0);
      const pressed = (i: number): boolean => (gp.buttons[i]?.pressed ?? false) || (gp.buttons[i]?.value ?? 0) > 0.35;
      const dx = (pressed(15) ? 1 : 0) - (pressed(14) ? 1 : 0);
      const dy = (pressed(13) ? 1 : 0) - (pressed(12) ? 1 : 0);
      pad.x += steer.x + dx;
      pad.y += steer.y + dy;
      if (pressed(0) || pressed(1) || pressed(6) || pressed(7)) pad.brake = true;
      // X steps out of the skis and back in. Y brings the whole HUD up, or lets it step back again. The right stick wakes it for a moment.
      for (const [button, press] of [[2, () => this.toggleHike()], [3, () => this.toggleRideHud()]] as const) {
        const key = gp.index * 32 + button;
        const down = pressed(button);
        if (down && !this.padHeld.has(key)) press();
        if (down) this.padHeld.add(key);
        else this.padHeld.delete(key);
      }
      if (Math.hypot(gp.axes[2] ?? 0, gp.axes[3] ?? 0) > 0.5 || pressed(8) || pressed(9)) this.wakeHud(4);
    }
    // A controller in the hand is not a finger on the glass: the thumbstick and the touch hints step aside.
    if ((pad.x !== 0 || pad.y !== 0 || pad.brake) && this.touch && this.now - this.lastTouchAt > 0.8) this.setTouch(false);
  }

  // --- held input ------------------------------------------------------------

  /** Called with every release, so the thumbstick and the map gestures can forget the fingers that were on them. */
  onRelease(hook: () => void): void {
    this.releaseHooks.push(hook);
  }

  /**
   * Let go of everything a finger or a mouse button is holding: the thumbstick, the action button, a drag on the map.
   * Movement keys are left alone; the keyboard reports its own releases.
   */
  releaseHeld(): void {
    this.stick = { x: 0, y: 0 };
    this.holdInteract = false;
    this.holdBrake = false;
    for (const hook of this.releaseHooks) hook();
  }

  setTouch(touch: boolean): void {
    if (this.touch === touch) return;
    this.touch = touch;
    this.releaseHeld();
  }

  private feedRoute(dt: number): void {
    const p = this.sim.state.player;
    if (this.sim.state.paused) return;
    // A group gathered at the top of a climb on the Lead's behalf: wait there, and call them on once everyone is up.
    if (this.tour?.crestWait()) {
      if (p.moveTarget) {
        this.route.unshift({ ...p.moveTarget });
        this.sim.setMoveTarget(null);
      }
      this.stall = 0;
      return;
    }
    // A line followed for the player walks the stretches that will not ride, and clips back in where the hill takes over.
    if (p.moveTarget && !this.modal) this.sim.strideToward(p.moveTarget);
    if (this.route.length === 0) {
      this.stall = 0;
      return;
    }
    if (p.moveTarget === null) {
      const next = this.route.shift() as Vec;
      // More of the route to come: someone riding carries their speed through this point.
      this.sim.setMoveTarget(next, this.route.length > 0);
      this.stall = 0;
      return;
    }
    this.stall = p.moving ? 0 : this.stall + dt;
    if (this.stall > 1.2) {
      this.route = [];
      this.sim.setMoveTarget(null);
    }
  }

  private handle(event: SimEvent): void {
    switch (event.kind) {
      case 'toast':
        this.toast(event.text, event.tone);
        break;
      case 'radio':
        if (this.now - this.lastRadioSound > 0.5) {
          this.lastRadioSound = this.now;
          this.sound.play('radio');
        }
        break;
      case 'phase':
        if (event.phase === 'incident') this.sound.play('alarm');
        if (event.phase === 'evacuation') this.targeting = null;
        break;
      case 'landmark':
        this.banner = { text: event.name, until: this.now + 2.6 };
        break;
      case 'moxie':
        this.sound.play(({ send: 'whistle', resume: 'bark', recall: 'whistle', clue: 'whine', interest: 'whine', alert: 'bark', bark: 'bark', dig: 'dig', 'no-scent': 'whine', tired: 'whine', ready: 'click' } as const)[event.cue]);
        break;
      case 'probe':
        this.sound.play(event.reading.band === 'strike' ? 'strike' : (`ping-${Math.max(0, Math.min(4, event.reading.bars))}` as SoundName));
        break;
      case 'dig':
        this.sound.play('dig');
        break;
      case 'blast':
        this.sound.play('blast');
        break;
      case 'slide':
        this.sound.play('slide');
        break;
      case 'found':
        this.sound.play('found');
        break;
      case 'ride':
        this.sound.play(event.cue === 'hike' || event.cue === 'clip-in' ? 'click' : event.cue);
        break;
      case 'delivered':
      case 'rescued':
      case 'stabilize-step':
        this.sound.play('good');
        break;
      case 'tour': {
        const sound = TOUR_SOUND[event.cue];
        if (sound) this.sound.play(sound);
        if (event.cue === 'missing') this.cue('moxie');
        if (event.cue === 'handover') this.cue('tomas');
        break;
      }
      case 'vehicle':
        if (event.what === 'mount' || event.what === 'cat-loaded' || event.what === 'cat-called') this.sound.play('engine');
        if (event.what === 'heli-called' || event.what === 'heli-landed' || event.what === 'heli-departed') this.sound.play('rotor');
        break;
      default:
        break;
    }
    this.fx?.(event);
  }

  // --- feedback --------------------------------------------------------------

  toast(text: string, tone: Toast['tone'] = 'info'): void {
    const same = this.toasts.find((t) => t.text === text);
    if (same) {
      same.until = this.now + 3.2;
      return;
    }
    this.toasts.push({ id: this.nextToast++, text, tone, until: this.now + (tone === 'warn' ? 4.2 : 3.2) });
    if (this.toasts.length > 4) this.toasts.shift();
  }

  private cue(subject: CameraSubject, ability: AbilityId | null = null): void {
    this.camCue = { subject, ability, serial: (this.camCue?.serial ?? 0) + 1 };
  }

  private deny(reason: string): false {
    this.toast(reason, 'warn');
    this.sound.play('deny');
    return false;
  }

  private attempt(result: Result, sound: SoundName | null = 'click'): boolean {
    if (!result.ok) return this.deny(result.reason);
    if (sound) this.sound.play(sound);
    return true;
  }

  // --- view ------------------------------------------------------------------

  setView(view: View): void {
    if (this.overlay === 'stormboard' || this.sim.state.phase === 'debrief') return;
    if (view !== this.view) this.releaseHeld();
    this.view = view;
    if (view === 'field' && this.targeting === 'cannon') this.targeting = null;
    // Marker tools are for the map. The markers themselves stay where they are in both views.
    if (view === 'field') this.tourTool = this.tourMove = null;
    this.sound.play('click');
  }

  toggleView(): void {
    this.setView(this.view === 'field' ? 'ops' : 'field');
  }

  /** Which map the operations view shows. Classic wherever the Dimensional Map cannot be drawn. */
  get mapMode(): MapMode {
    if (!this.map.available) return 'classic';
    if (this.mapPin) return this.mapPin;
    const saved = this.settings.mapMode;
    return saved === 'classic' || saved === 'dimensional' ? saved : this.map.software ? 'classic' : 'dimensional';
  }

  /** Dimensional Map or Classic Top-Down Map. The choice is kept; the field view is not affected. */
  setMapMode(mode: MapMode): void {
    if (this.modal && this.overlay !== 'settings') return;
    if (!this.map.available || this.mapPin !== null) {
      this.toast(this.map.available ? 'The map view is fixed by this page’s address.' : 'The Dimensional Map needs WebGL 2, which this browser is not providing. The classic map is in use.', 'warn');
      return;
    }
    if (mode === this.mapMode) return;
    this.saveSettings({ mapMode: mode });
    if (mode === 'dimensional' && this.map.software) this.toast('Dimensional Map: this browser has no graphics hardware for it, so it will redraw slowly.', 'warn');
    this.sound.play('click');
  }

  toggleMapMode(): void {
    this.setMapMode(this.mapMode === 'dimensional' ? 'classic' : 'dimensional');
  }

  /** Fit Resort: put the whole mountain back in the map area. */
  fitResort(): void {
    if (this.modal || this.view !== 'ops') return;
    this.fitRequests++;
    this.sound.play('click');
  }

  togglePause(): void {
    if (this.sim.state.phase === 'debrief' || this.overlay === 'stormboard') return;
    this.releaseHeld();
    this.sim.togglePause();
    this.sound.play('click');
  }

  cancelTargeting(): void {
    if (this.targeting === null) return;
    this.targeting = null;
    this.sound.play('click');
  }

  closeOverlay(): void {
    if (this.overlay === 'stormboard') this.view = 'ops';
    this.overlay = null;
    this.sound.play('click');
  }

  selectZone(zone: ZoneId | null): void {
    this.selection = { zone, landmark: null };
    if (zone) this.tourMarker = this.tourMove = null;
  }

  selectLandmark(landmark: LandmarkId | null): void {
    this.selection = { zone: null, landmark };
    if (landmark) this.tourMarker = this.tourMove = null;
  }

  // --- map and world clicks --------------------------------------------------

  worldClick(pos: Vec, secondary: boolean, hit: MapHit): void {
    if (this.modal) return;
    this.lastTap = { pos: { x: pos.x, y: pos.y }, serial: (this.lastTap?.serial ?? 0) + 1 };
    if (secondary) {
      this.setWaypointAt(pos, hit);
      return;
    }
    if (this.targeting === 'moxie') {
      if (this.attempt(this.sim.sendMoxieTo(pos), null)) this.targeting = null;
      return;
    }
    if (this.targeting === 'cannon') {
      if (!hit.zone) {
        this.deny(`Pick ${this.tour ? `the preset zone: ${ZONES[this.tour.tourDef.controlZone].name}` : 'one of the preset zones: North Bowl or Kestrel Chutes'}`);
        return;
      }
      this.targeting = null;
      this.selectZone(hit.zone);
      this.cannon(hit.zone);
      return;
    }
    if (this.view === 'ops' && this.tourClick(pos, hit)) return;
    if (this.view === 'ops') {
      this.tourMarker = null;
      if (hit.landmark) this.selectLandmark(hit.landmark);
      else if (hit.zone) this.selectZone(hit.zone);
      else this.selection = { zone: null, landmark: null };
      this.sound.play('click');
      return;
    }
    this.riding = false;
    this.travelTo(pos, false);
  }

  setWaypointAt(pos: Vec, hit: MapHit): void {
    const result = hit.landmark
      ? this.sim.setWaypointToLandmark(hit.landmark)
      : this.sim.setWaypoint(pos, hit.zone ? ZONES[hit.zone].name : 'Map point');
    if (!this.attempt(result)) return;
    this.toast(`Waypoint set: ${this.sim.state.waypoint?.label}${hit.behind && !hit.landmark ? `, on ${hit.behind} behind the ridge` : ''}`, 'info');
    if (!hit.landmark) this.behindHint(hit);
  }

  /**
   * The Dimensional Map is seen from one place, so a ridge hides the ground behind it. When something was just
   * placed on a ridge with such ground behind it, say once in a while how that ground is reached.
   */
  private behindHint(hit: MapHit): void {
    if (!hit.shadows || hit.behind || this.now - this.behindHintAt < BEHIND_HINT_EVERY) return;
    this.behindHintAt = this.now;
    // A page held on one map by its address cannot turn: say where the ground can be reached, not which key.
    const how = this.mapPin ? 'the Classic map reaches it' : `${this.touch ? 'tap 2D' : 'press P'} for the Classic map to reach it`;
    this.toast(`That is the near slope. The ground behind this ridge is out of sight here: ${how}`, 'info');
  }

  /** Head for a point. Vehicles follow the route network; on foot it is a straight line unless roads are asked for. */
  travelTo(target: Vec, preferRoads: boolean): boolean {
    const s = this.sim.state;
    if (s.phase === 'briefing') return this.deny(this.tour ? `Meet the group at ${this.tour.tourDef.startName} first` : 'Finish the briefing to head out');
    if (s.phase === 'muster') return this.deny('Lead out to start the descent');
    if (s.paused) return this.deny('Paused');
    const p = s.player;
    this.route = [];
    const vehicle = p.mode === 'snowmobile' || p.mode === 'snowcat';
    const onRoad = (nearestOnNetwork(p.pos, 'snowmobile')?.distance ?? 999) < 130;
    if (!vehicle && !(preferRoads && onRoad && dist(p.pos, target) > 320)) {
      this.sim.setMoveTarget(target);
      return true;
    }
    const mode: TravelMode = p.mode === 'snowcat' ? 'snowcat' : 'snowmobile';
    const avoid = p.mode === 'snowmobile' ? new Set(edgesUnderDebris(s)) : undefined;
    const goal = nearestOnNetwork(target, mode, avoid);
    if (!goal) return this.deny('No route there');
    if (dist(p.pos, goal.point) < 260) {
      this.sim.setMoveTarget(goal.point);
      return true;
    }
    const ends = [goal.edge.a, goal.edge.b].map((node) => planDrive(p.pos, node, mode, avoid));
    let best: Vec[] | null = null;
    let bestLength = Infinity;
    for (const path of ends) {
      const hit = closestPointOnPolyline(goal.point, path);
      // Either the path already passes the goal, or it reaches the edge's end and runs along it.
      const total = hit.distance < 30 ? hit.along : this.pathLength(path) + dist(path[path.length - 1], goal.point);
      if (total < bestLength) {
        bestLength = total;
        best = hit.distance < 30 ? this.truncate(path, hit.along) : [...path, goal.point];
      }
    }
    if (!best || best.length === 0) return this.deny('No route there');
    this.route = best.slice(1);
    this.sim.setMoveTarget(best[0], this.route.length > 0);
    return true;
  }

  private pathLength(path: readonly Vec[]): number {
    let total = 0;
    for (let i = 1; i < path.length; i++) total += dist(path[i - 1], path[i]);
    return total;
  }

  private truncate(path: readonly Vec[], along: number): Vec[] {
    const out: Vec[] = [path[0]];
    let travelled = 0;
    for (let i = 1; i < path.length; i++) {
      const step = dist(path[i - 1], path[i]);
      if (travelled + step >= along) {
        const t = step > 0 ? (along - travelled) / step : 0;
        out.push({ x: path[i - 1].x + (path[i].x - path[i - 1].x) * t, y: path[i - 1].y + (path[i].y - path[i - 1].y) * t });
        return out;
      }
      travelled += step;
      out.push(path[i]);
    }
    return out;
  }

  /** Why Follow Route cannot start, or null. The same reasons the G key gives. */
  checkRide(): string | null {
    const s = this.sim.state;
    if (this.tour) return this.checkRideLine();
    if (!s.waypoint) return 'Set a waypoint first';
    if (s.phase === 'briefing') return 'Finish the briefing to head out';
    if (s.paused) return 'Paused';
    return null;
  }

  rideToWaypoint(): void {
    if (this.modal) return;
    if (this.tour) {
      this.rideLine();
      return;
    }
    const wp = this.sim.state.waypoint;
    if (!wp) {
      this.deny(this.touch ? 'Set a waypoint first: tap a zone or landmark on the map, then Set Waypoint' : 'Set a waypoint first: right-click the map, or use a zone or landmark panel');
      return;
    }
    if (this.travelTo(wp.pos, true)) {
      this.riding = true;
      const mode = this.sim.state.player.mode;
      this.toast(mode === 'snowmobile' || mode === 'snowcat' ? `Following the route toward ${wp.label}` : `Heading for ${wp.label}`, 'info');
      this.sound.play('click');
    }
  }

  // --- guided tour -----------------------------------------------------------

  private clearTourTools(): void {
    this.tourTool = null;
    this.tourMove = null;
    this.tourMarker = null;
  }

  /** The selected tour marker, as the panel shows it. */
  tourMarkerInfo(): { id: number; type: 'route' | 'hazard'; name: string; regroup: boolean; fixed: boolean } | null {
    const t = this.sim.state.tour;
    if (!t || this.tourMarker === null) return null;
    const point = t.route.find((p) => p.id === this.tourMarker);
    if (point) return { id: point.id, type: 'route', name: point.name, regroup: point.regroup, fixed: point.fixed };
    const hazard = t.hazards.find((h) => h.id === this.tourMarker);
    return hazard ? { id: hazard.id, type: 'hazard', name: hazard.name, regroup: false, fixed: false } : null;
  }

  /**
   * A tap on the operations map during a tour: it places the armed marker, drops the marker being moved, or selects
   * the marker under it. Returns false when the tap was not about a marker, so the map handles it as usual.
   */
  private tourClick(pos: Vec, tap: MapHit): boolean {
    const tour = this.tour;
    if (!tour || this.sim.state.phase === 'debrief') return false;
    const placed = (ok: boolean): void => {
      if (!ok) return;
      if (tap.behind) this.toast(`Marker set on ${tap.behind}, behind the ridge`, 'info');
      this.behindHint(tap);
    };
    if (this.tourMove !== null) {
      if (this.attempt(tour.moveMarker(this.tourMove, pos))) {
        this.tourMove = null;
        placed(true);
      }
      return true;
    }
    if (this.tourTool !== null) {
      placed(this.attempt(tour.placeMarker(this.tourTool, pos)));
      return true;
    }
    const hit = this.tourMarkerNear(pos, tap.screen ?? null);
    if (!hit) return false;
    this.tourMarker = hit.id;
    this.selection = { zone: null, landmark: null };
    this.sound.play('click');
    return true;
  }

  /**
   * The tour marker a tap is on. A marker is a symbol of one size on the screen, so the reach is measured on the
   * screen, from where the marker is drawn: the same few pixels on either map, at any zoom, wherever the map is panned.
   */
  private tourMarkerNear(pos: Vec, screen: Vec | null): { id: number; type: 'route' | 'hazard' } | null {
    const tour = this.tour;
    const t = this.sim.state.tour;
    if (!tour || !t) return null;
    const reach = this.touch ? 26 : 16;
    if (!screen) return tour.markerAt(pos, reach / Math.max(0.05, this.camera.zoom));
    let best: { id: number; type: 'route' | 'hazard' } | null = null;
    let bestD = reach;
    const look = (id: number, type: 'route' | 'hazard', at: Vec): void => {
      const on = this.project(at);
      const d = Math.hypot(on.x - screen.x, on.y - screen.y);
      if (d <= bestD) {
        bestD = d;
        best = { id, type };
      }
    };
    for (const p of t.route) look(p.id, 'route', p.pos);
    for (const h of t.hazards) look(h.id, 'hazard', h.pos);
    return best;
  }

  /** Arm a marker tool: every tap on the map places one until Done. Pressing the armed tool again puts it away. */
  tourArm(kind: TourMarkerKind | null): void {
    const tour = this.tour;
    if (!tour) return;
    const reason = kind === null ? null : tour.checkEdit();
    if (reason) {
      this.deny(reason);
      return;
    }
    this.tourTool = kind === null || this.tourTool === kind ? null : kind;
    this.tourMove = null;
    if (this.tourTool) {
      this.tourMarker = null;
      this.selection = { zone: null, landmark: null };
      this.targeting = null;
      this.view = 'ops';
    }
    this.sound.play('click');
  }

  tourMarkerAction(action: string): void {
    const tour = this.tour;
    const id = this.tourMarker;
    if (!tour || id === null) return;
    switch (action) {
      case 'move': {
        if (this.tourMove === id) {
          this.tourMove = null;
          this.sound.play('click');
          return;
        }
        const reason = tour.checkMoveMarker(id);
        if (reason) {
          this.deny(reason);
          return;
        }
        this.tourMove = id;
        this.tourTool = null;
        this.sound.play('click');
        return;
      }
      case 'remove':
        if (this.attempt(tour.removeMarker(id))) this.tourMarker = this.tourMove = null;
        return;
      case 'regroup':
        this.attempt(tour.toggleRegroup(id));
        return;
      default:
        this.tourMarker = this.tourMove = null;
        this.sound.play('click');
    }
  }

  tourPreset(id: string): void {
    const tour = this.tour;
    if (!tour) return;
    if (this.attempt(tour.applyPreset(id))) this.tourMarker = this.tourMove = null;
  }

  /** End the plan and ride up to the guests. The field view comes up on the group at the top of the lift. */
  meetGroup(): void {
    const tour = this.tour;
    if (!tour) return;
    if (this.attempt(tour.meetGroup(), null)) {
      this.clearTourTools();
      this.selection = { zone: null, landmark: null };
      this.targeting = null;
      this.view = 'field';
    }
  }

  confirmBeacons(): void {
    const tour = this.tour;
    if (tour) this.attempt(tour.confirmBeacons(), null);
  }

  leadOut(): void {
    const tour = this.tour;
    if (!tour) return;
    if (this.attempt(tour.leadOut(), null)) {
      this.clearTourTools();
      this.view = 'field';
    }
  }

  holdGroup(): void {
    const tour = this.tour;
    if (!tour || this.modal) return;
    // A Lead who calls a halt stops too: the group gathers where the Lead is standing, not where the line would have taken them.
    if (this.attempt(tour.hold(), null) && this.riding) this.stopTravel();
  }

  followMe(): void {
    const tour = this.tour;
    if (!tour || this.modal) return;
    this.attempt(tour.follow(), null);
  }

  slowPace(): void {
    const tour = this.tour;
    if (!tour || !tour.tourDef.pace || this.modal) return;
    this.attempt(tour.slow(), null);
  }

  /** Hold at the top: the group stays where it is and the Lead goes back to the map to work the sector the line crosses. */
  holdAtTop(): void {
    const tour = this.tour;
    if (!tour || this.modal || this.sim.state.phase !== 'muster') return;
    const zone = tour.tourDef.controlZone;
    this.clearTourTools();
    this.targeting = null;
    this.view = 'ops';
    this.selection = { zone, landmark: null };
    this.toast(`Holding at ${tour.tourDef.startName}. Work ${ZONES[zone].name} from here, or close this to go back to the group`, 'info');
  }

  /** Cancel the Traverse. It ends the tour, so it asks first. */
  cancelTour(): void {
    const tour = this.tour;
    if (!tour || this.modal) return;
    const reason = tour.checkCancel();
    if (reason) {
      this.deny(reason);
      return;
    }
    const up = this.sim.state.phase === 'muster';
    this.dialog = {
      title: 'Cancel the Traverse',
      body: up
        ? `Call the tour off at ${tour.tourDef.startName}? The group goes down by the chair and every guest is accounted for at Base Lodge. If the day does not support the gully, this is the right call and the debrief says so.`
        : 'Call the tour off before the group goes up? Every guest stays at Base Lodge and is accounted for there. If the day does not support the gully, this is the right call and the debrief says so.',
      confirm: 'Cancel the Traverse',
      dismiss: 'Keep the tour',
      run: () => this.attempt(tour.cancelTour(), null),
    };
  }

  alternateExit(): void {
    const tour = this.tour;
    if (!tour || this.modal) return;
    this.attempt(tour.takeAlternate(), null);
  }

  /** The marked points still ahead of the Lead, as far as the next place the group gathers. */
  private lineAhead(): Vec[] {
    const t = this.sim.state.tour;
    if (!t) return [];
    const out: Vec[] = [];
    for (const point of t.route) {
      if (point.reached) continue;
      out.push({ ...point.pos });
      if (point.regroup) break;
    }
    return out;
  }

  private checkRideLine(): string | null {
    const s = this.sim.state;
    if (s.phase === 'briefing') return `Meet the group at ${this.tour?.tourDef.startName ?? 'the top'} first`;
    if (s.phase === 'muster') return 'Lead out to start the descent';
    if (s.phase === 'incident') return 'Someone is missing: the line can wait';
    if (s.paused) return 'Paused';
    if (this.lineAhead().length === 0) return 'You are at the end of the marked line';
    return null;
  }

  /** Ride the Line: follow the markers to the next regroup point. The steering stays the player's to take back. */
  rideLine(): void {
    const reason = this.checkRideLine();
    if (reason) {
      this.deny(reason);
      return;
    }
    const line = this.lineAhead();
    this.route = line.slice(1);
    this.sim.setMoveTarget(line[0], this.route.length > 0);
    this.riding = true;
    this.sound.play('click');
  }

  stopTravel(): void {
    this.route = [];
    this.riding = false;
    this.sim.setMoveTarget(null);
  }

  // --- commands --------------------------------------------------------------

  interact(): void {
    if (this.modal || this.playground) return;
    this.stopTravel();
    const before = this.sim.state.player.mode;
    this.attempt(this.sim.interact(), null);
    // The thumbstick is in the field view. Stepping off the snowmobile on the map means walking next, and a
    // touch player has no other way to walk, so the view follows. The keyboard walks from either view.
    if (this.touch && this.view === 'ops' && before === 'snowmobile' && this.sim.state.player.mode === 'foot') this.setView('field');
  }

  private cannon(zone: ZoneId): void {
    const reason = this.sim.state.paused ? 'Paused' : this.sim.checkCannon(zone);
    if (reason) {
      // Goes through the simulation so a blocked attempt is on the record.
      this.attempt(this.sim.fireCannon(zone));
      return;
    }
    this.dialog = {
      title: 'Ridge Cannon',
      body: `Send the Ridge Cannon crew the preset for ${ZONES[zone].name}? The zone is closed and nobody is inside. Whatever the result, it will need a recheck before anyone calls it done.`,
      confirm: `Fire on ${ZONES[zone].name}`,
      run: () => this.attempt(this.sim.fireCannon(zone), null),
    };
  }

  useAbility(id: AbilityId): void {
    if (this.modal || this.playground) return;
    // A tool that is about to be refused brings its reason to the camera with it; one that works needs none.
    const refused = this.sim.abilities().some((a) => a.id === id && !a.ok);
    this.cue(ABILITY_SUBJECT[id], refused ? id : null);
    const s = this.sim.state;
    switch (id) {
      case 'moxie-search': {
        if (this.targeting === 'moxie') {
          this.targeting = null;
          return;
        }
        const reason = s.paused ? 'Paused' : this.sim.checkMoxieSearch(null);
        if (reason) {
          this.deny(reason);
          return;
        }
        this.targeting = 'moxie';
        // On touch the targeting bar is on screen with the same instruction and the way out.
        if (!this.touch) this.toast('Click where Moxie should search. She works a pattern around that point', 'info');
        this.sound.play('click');
        return;
      }
      case 'moxie-recall':
        this.targeting = null;
        this.attempt(this.sim.recallMoxie(), null);
        return;
      case 'probe':
        this.attempt(this.sim.ping(), null);
        return;
      case 'patrol-charge': {
        const reason = s.paused ? 'Paused' : this.sim.checkCharge();
        const zone = this.sim.controlPointZoneNear(s.player.pos);
        if (reason || !zone) {
          this.attempt(this.sim.useCharge());
          return;
        }
        this.dialog = {
          title: 'Patrol Charge',
          body: `Use a Patrol Charge on ${ZONES[zone].name} from ${controlPointOf(zone).name}? ${s.charges} left. The zone is closed and nobody is inside. Whatever the result, it will need a recheck.`,
          confirm: 'Use the charge',
          run: () => this.attempt(this.sim.useCharge(), null),
        };
        return;
      }
      case 'ridge-cannon': {
        const selected = this.selection.zone;
        if (selected && ZONES[selected].cannonPreset && this.view === 'ops') {
          this.cannon(selected);
          return;
        }
        const status = this.sim.abilities().find((a) => a.id === 'ridge-cannon');
        if (status && !status.ok) {
          this.deny(status.reason);
          return;
        }
        this.view = 'ops';
        this.targeting = 'cannon';
        if (!this.touch) this.toast('Ridge Cannon: pick a preset zone on the map', 'info');
        this.sound.play('click');
        return;
      }
      case 'drone': {
        const target: ZoneId | null = s.phase === 'incident' ? 'hourglass' : (this.selection.zone ?? s.mark);
        if (!target && !s.paused) this.view = 'ops';
        this.attempt(this.sim.launchDrone(target));
        return;
      }
      case 'snowcat':
        this.attempt(this.sim.callSnowcat(), null);
        return;
      case 'helicopter':
        this.attempt(this.sim.callHelicopter(), null);
        return;
    }
  }

  zoneAction(action: string, zone: ZoneId): void {
    if (this.dialog) return;
    const sim = this.sim;
    switch (action) {
      case 'mark':
        this.attempt(sim.markZone(sim.state.mark === zone ? null : zone));
        break;
      case 'waypoint':
        this.setWaypointAt(ZONES[zone].anchor, { landmark: zone as LandmarkId, zone });
        break;
      case 'field':
        this.attempt(sim.recon('field', zone));
        break;
      case 'drone':
        this.cue('drone');
        this.attempt(sim.launchDrone(zone));
        break;
      case 'close':
        this.attempt(sim.closeZone(zone));
        break;
      case 'reopen':
        this.attempt(sim.reopenZone(zone));
        break;
      case 'cannon':
        this.cue('cannon');
        this.cannon(zone);
        break;
      case 'tomas':
        this.cue('tomas');
        this.attempt(sim.sendTomas(zone as ManagedZoneId));
        break;
      default:
        break;
    }
  }

  landmarkWaypoint(id: LandmarkId): void {
    this.setWaypointAt(LANDMARKS[id].pos, { landmark: id, zone: null });
  }

  clearWaypoint(): void {
    this.attempt(this.sim.clearWaypoint());
  }

  decideSnowcat(staged: boolean): void {
    this.cue('ines');
    this.attempt(this.sim.decideSnowcat(staged));
  }

  headOut(): void {
    if (this.attempt(this.sim.headOut())) {
      this.view = 'field';
      this.selection = { zone: null, landmark: null };
    }
  }

  reportTerrainSet(): void {
    const reason = this.sim.state.paused ? 'Paused' : this.sim.checkReport();
    if (reason) {
      this.deny(reason);
      return;
    }
    const unchecked = (Object.keys(ZONES) as ZoneId[]).filter((id) => this.sim.state.zones[id].status === 'needs-recheck').map((id) => ZONES[id].name);
    this.dialog = {
      title: 'Report terrain set',
      body: `This ends the opening window now: the storm pulse arrives and no more control work is possible.${unchecked.length ? ` Still needing a recheck: ${unchecked.join(', ')}.` : ''}`,
      confirm: 'Report terrain set',
      run: () => this.attempt(this.sim.reportTerrainSet()),
    };
  }

  confirmDialog(): void {
    const dialog = this.dialog;
    if (!dialog) return;
    this.dialog = null;
    dialog.run();
  }

  cancelDialog(): void {
    this.dialog = null;
    this.sound.play('click');
  }

  // --- keyboard --------------------------------------------------------------

  private bindKeys(): void {
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.releaseHeld();
    });
  }

  /** Follow the input in use: a finger brings up the touch controls, a mouse button or a game key puts them away. */
  private bindPointers(): void {
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'mouse') {
          // Not right after a touch: some browsers follow a tap with a mouse event of their own.
          if (this.now - this.lastTouchAt > 0.8) this.setTouch(false);
        } else {
          this.lastTouchAt = this.now;
          this.setTouch(true);
        }
      },
      true,
    );
    // A rotated phone moves every control out from under the thumbs.
    window.addEventListener('orientationchange', () => this.releaseHeld());
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // On the opening screen the keys belong to the page: Enter and Space press Start Patrol, and no game key does anything.
    if (this.title) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
    this.sound.unlock();

    if (MOVE_KEYS[e.code] || /^(Key[EMGFHRTYBCVU]|Space|Digit[1-8]|Numpad[1-8])$/.test(e.code)) this.setTouch(false);
    if (MOVE_KEYS[e.code] || e.code === BRAKE_KEY) {
      e.preventDefault();
      this.keys.add(e.code);
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) this.togglePause();
      return;
    }
    if (e.code === 'Escape') {
      if (this.dialog) this.cancelDialog();
      else if (this.overlay === 'help' || this.overlay === 'settings') this.closeOverlay();
      else if (this.targeting) this.targeting = null;
      else if (this.tourMove !== null) this.tourMove = null;
      else if (this.tourTool !== null) this.tourTool = null;
      else if (this.tourMarker !== null) this.tourMarker = null;
      else if (this.selection.zone || this.selection.landmark) this.selection = { zone: null, landmark: null };
      return;
    }
    if (e.code === 'Enter' && this.dialog && !(target && target.tagName === 'BUTTON')) {
      e.preventDefault();
      this.confirmDialog();
      return;
    }
    if (e.repeat && e.code !== 'KeyE') return;
    if (e.code === 'KeyE') {
      this.keys.add(e.code);
      if (!e.repeat) this.interact();
      return;
    }
    if (e.code === 'KeyM') {
      this.toggleView();
      return;
    }
    if (e.code === 'KeyG') {
      this.rideToWaypoint();
      return;
    }
    if (e.code === 'KeyF') {
      this.fitResort();
      return;
    }
    if (e.code === 'KeyP' && this.view === 'ops' && !this.modal) {
      this.toggleMapMode();
      return;
    }
    if (e.code === 'KeyC' && (this.playground || this.tour) && !this.modal) {
      this.setGear(this.sim.state.player.gear === 'ski' ? 'board' : 'ski');
      return;
    }
    if (e.code === 'KeyV' && (this.playground || this.tour)) {
      this.toggleHike();
      return;
    }
    if (e.code === 'KeyU' && !this.modal) {
      this.toggleRideHud();
      return;
    }
    if (e.code === 'KeyR' && this.playground) {
      this.goStation(this.sim.state.playground?.station ?? 'groomed');
      return;
    }
    if (e.code === 'KeyR' && this.tour) {
      this.holdGroup();
      return;
    }
    if (e.code === 'KeyT' && this.tour) {
      this.followMe();
      return;
    }
    if (e.code === 'KeyY' && this.tour) {
      this.slowPace();
      return;
    }
    if (e.code === 'KeyH' || (e.code === 'Slash' && e.shiftKey)) {
      if (this.overlay === null) this.overlay = 'help';
      else if (this.overlay === 'help') this.overlay = null;
      return;
    }
    const digit = /^(Digit|Numpad)([1-8])$/.exec(e.code);
    if (digit && this.playground) {
      this.goStation(STATIONS[Number(digit[2]) - 1].id);
      return;
    }
    if (digit) this.useAbility(ABILITY_ORDER[Number(digit[2]) - 1]);
  }
}
