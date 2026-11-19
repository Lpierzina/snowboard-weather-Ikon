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
import { DEFAULT_SEED } from '../sim/scenario';
import type { AbilityId, Result, SimEvent } from '../sim/types';
import type { SoundName } from './audio';
import { Sound } from './audio';
import type { CameraSubject } from './camera';
import { ABILITY_SUBJECT } from './camera';
import type { Layout } from './touch';

export type View = 'field' | 'ops';
export type Targeting = null | 'moxie' | 'cannon';
export type Overlay = null | 'stormboard' | 'help' | 'settings';

export interface Settings {
  sound: boolean;
  reducedMotion: boolean;
  shake: 'off' | 'subtle';
  hintSeen: boolean;
  touchHintSeen: boolean;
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
}

export interface MapHit {
  landmark: LandmarkId | null;
  zone: ZoneId | null;
}

const SETTINGS_KEY = 'powderhounds.settings.v1';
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

const query = (q: string): boolean => typeof window.matchMedia === 'function' && window.matchMedia(q).matches;

function loadSettings(): Settings {
  const prefersReduced = query('(prefers-reduced-motion: reduce)');
  const base: Settings = { sound: true, reducedMotion: prefersReduced, shake: prefersReduced ? 'off' : 'subtle', hintSeen: false, touchHintSeen: false };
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
  camera = { zoom: 1, x: 0, y: 0, blend: 1 };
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
  /** Opened with ?fixture=: the storm board also offers the one-, two- and three-person test shifts. */
  readonly qa: boolean;
  /** True when a mouse or trackpad is also attached, so the help can list both sets of controls. */
  readonly hybrid: boolean;
  /** Which arrangement of the HUD this screen gets. Set by the HUD every frame. */
  layout: Layout = 'wide';
  /** Direction held on the thumbstick. Added to the movement keys, so the two never fight. */
  stick: Vec = { x: 0, y: 0 };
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

  private keys = new Set<string>();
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
    this.settings = loadSettings();
    this.sound.enabled = this.settings.sound;
    this.touch = query('(pointer: coarse)') || (query('(hover: none)') && navigator.maxTouchPoints > 0);
    this.hybrid = query('(any-pointer: fine)');
    this.sim = new MissionSim(this.seed);
    this.sim.drainEvents();
    this.bindKeys();
    this.bindPointers();
  }

  // --- lifecycle -------------------------------------------------------------

  restart(seed: string): void {
    this.seed = seed.trim() || DEFAULT_SEED;
    this.sim = new MissionSim(this.seed);
    this.sim.drainEvents();
    this.view = 'ops';
    this.selection = { zone: null, landmark: null };
    this.targeting = null;
    this.dialog = null;
    this.overlay = 'stormboard';
    this.toasts = [];
    this.banner = null;
    this.route = [];
    this.riding = false;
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
    const move = this.modal ? { x: 0, y: 0 } : this.moveVector();
    if (length(move) > 0) {
      this.route = [];
      this.riding = false;
    }
    this.sim.setMoveInput(move);
    this.feedRoute(dt);
    if (this.riding && this.route.length === 0 && s.player.moveTarget === null) this.riding = false;
    if (!this.modal && (this.keys.has('KeyE') || this.holdInteract) && this.sim.currentInteraction()?.id === 'dig') this.sim.interact();
    this.sim.step(dt * this.speed);
    for (const event of this.sim.drainEvents()) this.handle(event);
    this.toasts = this.toasts.filter((t) => t.until > this.now);
    if (this.banner && this.banner.until < this.now) this.banner = null;
    if (this.targeting === 'moxie' && this.sim.checkMoxieSearch(null)) this.targeting = null;
    if (s.phase === 'debrief') this.targeting = null;
  }

  private moveVector(): Vec {
    const v = { x: this.stick.x, y: this.stick.y };
    for (const code of this.keys) {
      const d = MOVE_KEYS[code];
      if (d) {
        v.x += d.x;
        v.y += d.y;
      }
    }
    return v;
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
    for (const hook of this.releaseHooks) hook();
  }

  setTouch(touch: boolean): void {
    if (this.touch === touch) return;
    this.touch = touch;
    this.releaseHeld();
  }

  private feedRoute(dt: number): void {
    const p = this.sim.state.player;
    if (this.route.length === 0) {
      this.stall = 0;
      return;
    }
    if (this.sim.state.paused) return;
    if (p.moveTarget === null) {
      const next = this.route.shift() as Vec;
      this.sim.setMoveTarget(next);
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
      case 'delivered':
      case 'rescued':
      case 'stabilize-step':
        this.sound.play('good');
        break;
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
    this.sound.play('click');
  }

  toggleView(): void {
    this.setView(this.view === 'field' ? 'ops' : 'field');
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
  }

  selectLandmark(landmark: LandmarkId | null): void {
    this.selection = { zone: null, landmark };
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
        this.deny('Pick one of the preset zones: North Bowl or Kestrel Chutes');
        return;
      }
      this.targeting = null;
      this.selectZone(hit.zone);
      this.cannon(hit.zone);
      return;
    }
    if (this.view === 'ops') {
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
    if (this.attempt(result)) this.toast(`Waypoint set: ${this.sim.state.waypoint?.label}`, 'info');
  }

  /** Head for a point. Vehicles follow the route network; on foot it is a straight line unless roads are asked for. */
  travelTo(target: Vec, preferRoads: boolean): boolean {
    const s = this.sim.state;
    if (s.phase === 'briefing') return this.deny('Finish the briefing to head out');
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
    this.sim.setMoveTarget(best[0]);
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
    if (!s.waypoint) return 'Set a waypoint first';
    if (s.phase === 'briefing') return 'Finish the briefing to head out';
    if (s.paused) return 'Paused';
    return null;
  }

  rideToWaypoint(): void {
    if (this.modal) return;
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

  stopTravel(): void {
    this.route = [];
    this.riding = false;
    this.sim.setMoveTarget(null);
  }

  // --- commands --------------------------------------------------------------

  interact(): void {
    if (this.modal) return;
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
    if (this.modal) return;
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

    if (MOVE_KEYS[e.code] || /^(Key[EMGFH]|Space|Digit[1-8]|Numpad[1-8])$/.test(e.code)) this.setTouch(false);
    if (MOVE_KEYS[e.code]) {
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
    if (e.code === 'KeyH' || (e.code === 'Slash' && e.shiftKey)) {
      if (this.overlay === null) this.overlay = 'help';
      else if (this.overlay === 'help') this.overlay = null;
      return;
    }
    const digit = /^(Digit|Numpad)([1-8])$/.exec(e.code);
    if (digit) this.useAbility(ABILITY_ORDER[Number(digit[2]) - 1]);
  }
}
