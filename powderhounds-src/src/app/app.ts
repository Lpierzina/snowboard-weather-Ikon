// The controller between input, the simulation and the two renderers. It owns
// view-only state (which view is up, what is selected, toasts) and turns key
// presses, clicks and touches into simulation commands. Every input device ends
// in the same calls here, so there is one game and not a keyboard one and a
// touch one. It never changes mission state itself and never reads the
// simulation's hidden truth.

import { assistedSled, touchSledInput } from './touch';
import { planDrive } from '../sim/autopilot';
import type { Vec } from '../sim/geometry';
import { clamp, closestPointOnPolyline, dist, length } from '../sim/geometry';
import { fixtureSeed } from '../sim/fixtures';
import { LIFTS, findLiftRider } from '../sim/lifts';
import type { LiftId } from '../sim/lifts';
import { MissionSim } from '../sim/mission';
import type { SnowmobileMode } from '../sim/snowmobile';
import { catBayFor } from '../sim/snowcat-ground';
import { SNOWCAT_DRIVE } from '../sim/snowcat-drive';
import { CAT_NIGHT } from '../sim/snowcat-night';
import { AID_UNLOAD } from '../sim/evacuation';
import type { LandmarkId, ManagedZoneId, TravelMode, ZoneId } from '../sim/resort';
import { LANDMARKS, ZONES, controlPointOf, nearestOnNetwork } from '../sim/resort';
import { PlaygroundSim, STATIONS } from '../sim/playground';
import { DAY_OFF_LINES, DayOffSim } from '../sim/day-off';
import type { DayOffLine } from '../sim/day-off';
import type { RideTuning } from '../sim/riding';
import { resetRideTuning, RIDE_RULES, tuneRide } from '../sim/riding';
import { DEFAULT_SEED, canonicalSeed, isPointDay, isRoadDay, scenarioKind } from '../sim/scenario';
import { TourSim, isTour } from '../sim/tour';
import { SNOWMOBILE_MODE } from '../sim/snowmobile';
import { HeliDropSim, drawnCraft } from '../sim/heli-drop';
import type { GroupOrder } from '../sim/heli-drop';
import type { ExplanationId, GearCheck } from '../sim/heli-drop-plan';
import { WILD_TERRAIN } from '../sim/wild-mountain';
import { courseOf } from '../sim/road-course';
import type { WildRouteId } from '../sim/wild-mountain';
import { TITAN_TERRAIN, creekAt, type TitanPadId } from '../sim/titan-mountain';
import { enterRegion } from '../sim/region';
import { assistMove, moxieHears } from '../sim/moxie-hearing';
import { pointer } from '../sim/point-rescue';
import type { AbilityId, BonusRunState, Result, RiderKind, SimEvent, StationId, TourCue, TourMarkerKind } from '../sim/types';
import type { Character } from '../sim/control';
import type { SoundName } from './audio';
import { HAZARD_TICK, PLANKS, planksCrossed, riverLevel, tunnelEcho } from './night-sound';
import { carveVoice, creekLevel } from './titan-sound';
import { easeSpool, rotorHeard, type RotorState } from './heli-sound';
import { medevacCeiling } from '../game/vehicle-poses';
import { titanAir } from '../sim/titan-air';
import { hazardBlink } from '../sim/night-road';
import { RIVER_ROAD, riverCutAt, riverGap, underRoof } from '../sim/river-road';
import { Sound } from './audio';
import type { CameraSubject, HeliShotStage, LeadCameraMode, SnowcatCameraMode } from './camera';
import {
  ABILITY_SUBJECT, CabLook, ControlFrame, LEAD_CAMERAS, LEAD_CAMERA_NAME, LEAD_CAMERA_NOTE, LeadFollowRig, NORTH_UP, SNOWCAT_CAMERAS,
  SNOWCAT_CAMERA_NAME, SNOWCAT_CAMERA_NOTE, carveSide, heliShotOf, leadCameraPatch, nextLeadCamera, nextSnowcatCamera, onTheSnow, resolveLeadCamera,
  resolveSnowcatCamera, savedLeadCamera, savedSnowcatCamera, steerToWorld,
} from './camera';
import { DayOffStore, browserStorage } from './day-off-store';
import { loadLearned, nextPointPlay, resetLearned, saveLearned } from './heli-store';
import { CatGauge, catCompassMove, catEngaged, catMotion, compassCatInput, padCatInput, sendCatInput } from './cat-drive';
import type { DogAction, DogHold, DogIntent } from './character';
import { ChaseFrame, DOG_HELD_KEYS, DogPadReader, HoldSwitch, NORTH, dogIdle, dogInput, keyDogIntent, leadOnlyReason, touchDogIntent, withTaps } from './character';
import type { Layout } from './touch';
import { XB, XboxInput, browserGamepads, gamepadSettings } from './gamepad';
import type { GamepadSettings } from './gamepad';
import { GamepadRumble } from './haptics';
import { GameHaptics } from './haptic-events';
import { HAPTIC_PATTERNS } from './haptic-patterns';
import { ProbePad, probeTakesA } from './probe-pad';
import { dismissPadRideHelp } from './pad-ride-help';
import { DEFAULT_GOGGLES, DEFAULT_LEAD_APPEARANCE, DEFAULT_LENS, GOGGLES_NAME, nextGoggles, LEAD_APPEARANCE_NAME, LENS_NAME, gogglesOf, leadAppearanceOf, lensOf, setGoggles, setLeadAppearance, setLens, type GogglesMode, type LeadAppearance, type LensTint } from '../game/characters/appearance';

export type View = 'field' | 'ops';
export type Targeting = null | 'moxie' | 'cannon';
export type Overlay = null | 'stormboard' | 'help' | 'settings' | 'commands';
export type InputSource = 'keyboard' | 'touch' | 'gamepad';
export type MapPadAction = 'move' | 'select' | 'waypoint' | number;

const MARKER_ORDER: readonly TourMarkerKind[] = ['waypoint', 'regroup', 'cliff', 'rock', 'no-entry'];
const ZERO = { x: 0, y: 0 };
/** R3 held this long, in seconds, is a hold and not a click. */
const PAD_CAMERA_HOLD = 0.26;
/** A tap of the look-behind key looks behind for this long, in seconds. */
const REAR_TAP = 0.5;

export interface Settings {
  sound: boolean;
  reducedMotion: boolean;
  shake: 'off' | 'subtle';
  /** The field camera on a rider: looking ahead and pulling back with speed, or fixed on the Lead as it always was. */
  camera: 'cinematic' | 'classic';
  /**
   * With `camera`, which of the Lead's three cameras is in use: Third-Person Follow, or one of the two views from
   * above (`camera` says which). Read it through `App.leadCamera`, which knows where follow cannot be drawn.
   */
  leadView: 'elevated' | 'follow' | 'first';
  /**
   * Playing as Moxie, her follow camera is behind her or (true) her own eyes, with her nose in front of them. Her
   * camera itself, behind her or from above, is the shift's (`control.camera`); this says which of the two down on the
   * snow it is.
   */
  moxieEyes: boolean;
  /** True once the player has picked a camera. Until then it is the one the game opens on. */
  cameraChosen: boolean;
  /**
   * The camera at the snowcat's sticks: the driver's seat, or the view from outside. Its own setting: it never changes
   * which of the Lead's cameras is picked. Read it through `App.catCamera`, which knows where neither can be drawn.
   */
  catCamera: SnowcatCameraMode;
  /** What the player rides on a tour and in the playground. */
  gear: RiderKind;
  hintSeen: boolean;
  touchHintSeen: boolean;
  /** True once the controller's Echo Probe tutorial has been put away with B. */
  probePadHintSeen: boolean;
  /** True once the controller's First Tracks riding card has been put away with B. */
  padRideHintSeen: boolean;
  /** Riding HUD: while the player is riding, everything that is not needed to ride steps back. Off keeps the whole HUD up. */
  rideHud: boolean;
  /**
   * The operations map: the mountain standing up in relief, or the classic top-down sheet. The field view is top-down
   * either way. Until the player picks one it is the Dimensional Map wherever there is graphics hardware to draw it.
   */
  mapMode: MapMode | 'auto';
  /** How much the Dimensional Map draws: every tree and the full mesh, or half of each for a slower machine. */
  terrain: 'high' | 'low';
  gamepad: GamepadSettings;
  sledPreset: SnowmobileMode;
  sledVibration: number;
  /**
   * Which Lead the player plays: the female Lead or the male Lead, picked on the title screen or in Settings. How the
   * Lead looks and nothing else: the rig, the gear, the physics and every rule are the same for both.
   */
  leadLook: LeadAppearance;
  /**
   * The patrol's goggles, the Leads' and Tomas's: down over the eyes on the move and up on the helmet otherwise
   * (`auto`), or always down (`on`, the default) or always up (`off`). How they look and nothing else.
   */
  goggles: GogglesMode;
  /**
   * The tint of the patrol's goggle lenses: a mirror coat on rose-copper (the default), plain smoke, photochromic or ice blue,
   * darker the brighter the light. How they look and nothing else.
   */
  lens: LensTint;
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
  sceneryTriangles: number;
  sprites: number;
  drawCalls: number;
  /** Milliseconds the last terrain frame took to submit, and how many frames have been drawn. */
  drawMs: number;
  gpuMs: number | null;
  gpuBytes: number;
  /** Physical actor sprites currently hidden by nearer terrain; their HUD labels stay visible. */
  occludedActors: number;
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
  /** Explicit snapped targets disambiguate overlapping icons in the dimensional projection. */
  exact?: boolean;
  marker?: number;
  targetLabel?: string;
}

const SETTINGS_KEY = 'powderhounds.settings.v1';
/** Held to brake on skis or a board. Nothing else in the game uses it. */
export const BRAKE_KEY = 'KeyB';
/** Held on skis or a board, a tuck: either Shift. */
export const TUCK_KEYS = ['ShiftLeft', 'ShiftRight'] as const;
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
  const sim = kind === 'playground' ? new PlaygroundSim(seed) : kind === 'tour' ? new TourSim(seed)
    : kind === 'day-off' ? new DayOffSim()
      // A rescue is never the same twice: every play of it has the slide somewhere else along the tree line.
      : kind === 'heli-drop' ? new HeliDropSim(seed, { learned: loadLearned(browserStorage()), attempt: isPointDay(seed) || isRoadDay(seed) ? nextPointPlay(browserStorage()) : 0 }) : new MissionSim(seed);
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
  'bonus-unlocked': 'good',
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
    leadView: 'follow',
    moxieEyes: false,
    cameraChosen: false,
    catCamera: 'cab',
    gear: 'ski',
    hintSeen: false,
    touchHintSeen: false,
    probePadHintSeen: false,
    padRideHintSeen: false,
    rideHud: true,
    mapMode: 'auto',
    terrain: handheld ? 'low' : 'high',
    gamepad: gamepadSettings(),
    sledPreset: 'arcade',
    sledVibration: 1,
    leadLook: DEFAULT_LEAD_APPEARANCE,
    goggles: DEFAULT_GOGGLES,
    lens: DEFAULT_LENS,
  };
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Settings> | null;
      return {
        ...base, ...saved,
        // Third-Person Follow unless the save holds a camera the player picked. See `savedLeadCamera`.
        ...savedLeadCamera(saved),
        catCamera: savedSnowcatCamera(saved),
        gamepad: gamepadSettings(saved?.gamepad),
        sledPreset: saved?.sledPreset === 'sim-lite' ? 'sim-lite' : 'arcade',
        sledVibration: typeof saved?.sledVibration === 'number' ? clamp(saved.sledVibration, 0, 1) : 1,
        // Anything but one of the two (an old save, a hand-edited one) is the default Lead.
        leadLook: leadAppearanceOf(saved?.leadLook),
        goggles: gogglesOf(saved?.goggles),
        lens: lensOf(saved?.lens),
        moxieEyes: saved?.moxieEyes === true,
      };
    }
  } catch {
    // Storage can be blocked; the defaults still work.
  }
  return base;
}

/** What the toast says of the goggles when they are changed on the go. */
const GOGGLES_ON_THE_GO: Readonly<Record<GogglesMode, string>> = {
  on: 'down over your eyes',
  off: 'up on the helmet: your eyes are open to the wind and snow',
  auto: 'down to ride, up when you stop',
};

/** How far off a squirrel's chirp is heard by whoever is played, world units. */
const CHIRP_EARSHOT = 620;

export class App {
  sim: MissionSim;
  seed: string;
  /** Debug time multiplier from ?speed=. 1 in normal play. */
  readonly speed: number;
  /** Total simulation step time, isolated from the camera and rendering (only sampled with ?perf=1). */
  simulationMs = 0;
  private readonly profileSimulation: boolean;
  /**
   * The opening screen is up: the poster and Start Patrol, in front of the briefing. Once per page load. Restarting
   * a shift, pausing or changing view never brings it back.
   */
  title = true;
  /** For the browser checks: the hazard lights held on and not flashing, so a picture can be taken of them lit. */
  holdLights = false;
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
  /**
   * A point of the snow on the screen, at the height of the ground there, and whether it is in front of the lens.
   * Set by the scene. For what the HUD draws lying on the snow, which has to stop where the camera stands.
   */
  sight: (world: Vec) => { x: number; y: number; ahead: boolean } = (world) => ({ x: world.x, y: world.y, ahead: true });
  /** What Moxie's scent ring is showing, for the browser check and nobody else. */
  scentHud: { shown: boolean; mode: 'hunt' | 'search' | 'rescue' | null; presence: number; strength: number; pointing: boolean; inferred: boolean; trail: number; ears?: 'human' | 'squirrel' | null; heard?: number; title: string; detail: string } =
    { shown: false, mode: null, presence: 0, strength: 0, pointing: false, inferred: false, trail: 0, title: '', detail: '' };
  /** The scene's camera: zoom, the map point at the middle of the screen, how far it has moved from the field view to the map, and how far the map has tilted. */
  camera = { zoom: 1, x: 0, y: 0, blend: 1, tilt: 0 };
  /** The Dimensional Map as the scene has it. Until the scene says otherwise there is only the classic map. */
  map: MapStatus = { available: false, software: false, tilt: 0, detail: 'high', triangles: 0, sceneryTriangles: 0, sprites: 0, drawCalls: 0, drawMs: 0, gpuMs: null, gpuBytes: 0, occludedActors: 0, frames: 0, buildMs: 0, gpu: '' };
  /** Guards the map against a compatibility click from the same touch that changed views. */
  viewChangedAt = 0;
  /** From ?map=classic or ?map=dimensional: hold the map in one mode for this visit, whatever is saved. For checks and screenshots. */
  readonly mapPin: MapMode | null;
  /** Zoom steps asked for by HUD buttons; the scene consumes them. */
  zoomSteps = 0;
  /** Bumped by Fit Resort; the scene brings the whole mountain back into view when it changes. */
  fitRequests = 0;
  /** The painted mountain, shared with the minimap. */
  ground: HTMLCanvasElement | null = null;
  /** The Wild Mountain's small overview, for its minimap, while it is built. */
  wildGround: HTMLCanvasElement | null = null;
  /** Which of the Wild Mountain minimap's zooms is in use. */
  wildMinimapZoom = 1;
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
  /** Opened with ?fixture=: the storm board also offers the one-, two- and three-person test shifts. */
  readonly qa: boolean;
  /** True when a mouse or trackpad is also attached, so the help can list both sets of controls. */
  readonly hybrid: boolean;
  /** Which arrangement of the HUD this screen gets. Set by the HUD every frame. */
  layout: Layout = 'wide';
  /** Direction held on the touchscreen thumbstick. Only the active device supplies movement. */
  stick: Vec = { x: 0, y: 0 };
  /** Where the thumb is on the stick, -1..1 each way, however far out: the fast sled's handlebar reads it. */
  stickRaw: Vec = { x: 0, y: 0 };
  readonly pad = new XboxInput();
  // The haptic output consumes exactly the snapshot the input adapter already polled.
  private readonly padForRumble: [Gamepad | null] = [null];
  readonly haptics = new GameHaptics({ output: new GamepadRumble({ getGamepads: () => this.padForRumble }) });
  private hapticPreview: { pattern: string; until: number; result: string } | null = null;
  boundaryGuest: { id: number; until: number } | null = null;
  inputSource: InputSource = 'keyboard';
  padHud = false;
  padTool: AbilityId | null = null;
  /** The Echo Probe on a controller: the last ping the rules refused, for its card. See probe-pad.ts. */
  readonly probePad = new ProbePad();
  selectedGuest: number | null = null;
  private padGlide = false;
  /** DOM navigation, wired by the HUD; the scene uses the same spatial hit testing as the mouse. */
  padNavigate: ((button: number) => void) | null = null;
  padScroll: ((value: number, dt: number) => void) | null = null;
  padMap: ((action: MapPadAction, dt: number) => void) | null = null;
  padCursor: { x: number; y: number; label: string } | null = null;
  padCameraCenter = 0;
  /**
   * Third-Person Follow as the scene has it this frame. `leadFollowActive`: it is in the picture, wholly or on its
   * way in or out. `leadFollowMix`: how much of the picture it is, 0..1. `leadFollowSwing`: how far the camera has
   * swung round the Lead to get out from behind something. `leadFollowHold`: why it is wanted and not showing, in
   * words for the HUD, or empty. All four are the scene's to set; the picture the hands are read against comes from them.
   */
  leadFollowActive = false;
  leadFollowMix = 0;
  leadFollowSwing = 0;
  /** On Titan Mountain: 0..1, how far the follow camera has come in on the Lead at speed (see `ChaseRig.closeness`). */
  leadCloseIn = 0;
  /**
   * The helicopter as heard from the 3D picture's eye, set by the scene each frame it draws one (`null` with none
   * turning); `undefined` while there is no 3D picture, when it is heard where whoever is played stands.
   */
  rotorEar: RotorState | null | undefined = undefined;
  /** The rotor's speed as last heard, and how much the turbine is spooling (see heli-sound.ts `easeSpool`). */
  private rotorWas: number | null = null;
  private rotorSpool = 0;
  /**
   * First-Person, as the scene has it this frame: through the Lead's goggles, through the Lead's bare eyes with the
   * goggles up, or Moxie's eyes; null for any other camera. The HUD steps back for it: what it said is in the lens.
   */
  eyesView: 'goggles' | 'bare' | 'dog' | null = null;
  /** 0..1: how hard bare eyes in the wind are finding it to see, in any camera (the goggles up and riding). */
  bareEyes = 0;
  leadFollowHold = '';
  leadAwareness = '';
  /** Where the Lead's follow camera looks: behind the Lead, and what the right stick and a rear glance add. The scene draws from it. */
  readonly leadRig = new LeadFollowRig();
  /**
   * The snowcat's own camera as the scene has it this frame: which of its two is in the picture (null while neither
   * is: nobody driving, or the view from above standing in) and how much of the picture it is, 0..1. The scene's to
   * set. The outside one is Third-Person Follow on the machine, so `leadFollowActive` and the rest say so too.
   */
  catView: { mode: SnowcatCameraMode | null; mix: number } = { mode: null, mix: 0 };
  /** Where the driver's head is turned in the cab: what the right stick and a look behind add to the seat. The scene draws from it. */
  readonly cabLook = new CabLook();
  /** The snowcat's speed and direction of travel, for the dash. */
  readonly catGauge = new CatGauge();
  /** From ?camera=follow|elevated|tactical|first: open on that camera this visit, whatever is saved. For checks and screenshots. */
  readonly cameraPin: LeadCameraMode | null;
  /** From ?cat-camera=cab|exterior: the same for the snowcat's camera. */
  readonly catCameraPin: SnowcatCameraMode | null;
  private cameraPress: { at: number; held: boolean; rear: boolean } | null = null;
  private rearUntil = 0;
  /** The direction on the mountain that up on the stick means for the Lead just now. See `ControlFrame`. */
  private readonly leadFrame = new ControlFrame();
  private padFocused = true;
  private padNotified = false;
  private padDigHeld = false;
  private padPushHeld = false;
  private toolIndex = -1;
  /**
   * Playing as Moxie. The simulation owns who is being played (`sim.state.control`) and everything she does; these are
   * the hands. `switchHold` is how far a held D-pad Left has got toward changing places, 0 to 1, for the HUD's ring.
   * `dogHold` is what the thumbs are holding on a touchscreen, and `charNotice` the NOW PLAYING line while it shows.
   */
  switchHold = 0;
  dogHold: Record<DogHold, boolean> = { sprint: false, focus: false };
  charNotice: { text: string; until: number } | null = null;
  /**
   * The follow camera behind Moxie, as the sticks and the keys understand it: `facing` is the way it looks along the
   * snow, a world angle (atan2 of y over x, so -PI/2 is up the map), and up on the stick runs her that way. The scene
   * draws its follow camera from this, or says where its own camera faces with `reportDogCamera`.
   */
  dogView = { facing: NORTH };
  /** The chase renderer shares terrain data with the map but has its own WebGL context. */
  dogFollowAvailable = true;
  private reportedFacing: { facing: number; at: number } | null = null;
  private readonly switcher = new HoldSwitch();
  private guestBeforeHold: number | null = null;
  private readonly dogPad = new DogPadReader();
  private readonly chase = new ChaseFrame();
  private dogTaps: Partial<Record<DogAction, boolean>> = {};
  private noticeKey = '';
  private ownerSeen: Character = 'lead';
  /** The briefing at the foot of a lap with Tomas already acted on: its shift time, once a briefing. */
  private footBriefSeen: number | null = null;
  private dogAirborne = false;
  /** True while the on-screen brake is held down. */
  holdBrake = false;
  /** True while the on-screen Tuck is held down: on skis or a board, crouched low for less drag. */
  holdTuck = false;
  /** A search has already put her nose down on this touchscreen: it is the player's to lift after that. */
  private noseSet = false;
  /** The Gas pedal on a touchscreen is held down. */
  holdGas = false;
  /** On a touchscreen the fast sled's gas holds itself open and the sled leans into the road's bends: on until it is turned off. */
  autoGas = true;
  /** What the scene measured last frame, for the playground's readout. View-only. */
  perf = { frameMs: 0, updateMs: 0, quality: 1, spray: 0, trackPoints: 0, wildBuildMs: 0, wildProps: 0, wildDrawn: 0, wildChaseMs: 0, follow: { leftOut: 0, onTop: 0 }, hunt: { squirrels: 0, flags: 0, solid: 0 }, point: { flags: 0, bodies: 0, sleds: 0, loaded: 0, ground: false, solid: 0 } };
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
  private lastSpeed = 0;
  private nextToast = 1;
  private lastRadioSound = -10;
  private lastChirpSound = -10;
  private lastDigSound = -10;
  private stall = 0;
  private lastTouchAt = -10;
  private mouseStart: Vec | null = null;
  private heldKey = '';
  private readonly releaseHooks: (() => void)[] = [];

  constructor() {
    const params = new URLSearchParams(window.location.search);
    this.profileSimulation = params.get('perf') === '1';
    // ?fixture=one|two|three is shorthand for a seed known to draw that many buried people.
    this.seed = canonicalSeed(params.get('seed') ?? '') || fixtureSeed(params.get('fixture')) || DEFAULT_SEED;
    this.qa = params.has('fixture');
    const speed = Number(params.get('speed'));
    this.speed = Number.isFinite(speed) && speed >= 0.25 && speed <= 8 ? speed : 1;
    const fx = params.get('fx');
    this.effects = fx === 'full' || fx === 'low' ? fx : 'auto';
    const map = params.get('map');
    this.mapPin = map === 'classic' || map === 'dimensional' ? map : null;
    this.settings = loadSettings();
    // Browser regression runs need a repeatable opening view without disabling the player's real
    // Classic/Dimensional switch (the fallback for ground hidden behind a ridge).
    const mapStart = params.get('map-start');
    if (mapStart === 'classic' || mapStart === 'dimensional') this.settings = { ...this.settings, mapMode: mapStart };
    const camera = params.get('camera');
    this.cameraPin = LEAD_CAMERAS.find((mode) => mode === camera) ?? null;
    if (this.cameraPin) this.settings = { ...this.settings, ...leadCameraPatch(this.cameraPin) };
    const catCamera = params.get('cat-camera');
    this.catCameraPin = SNOWCAT_CAMERAS.find((mode) => mode === catCamera) ?? null;
    if (this.catCameraPin) this.settings = { ...this.settings, catCamera: this.catCameraPin };
    // ?lead=female|male, for the browser checks: that Lead for this visit, without touching the saved choice.
    const lead = params.get('lead');
    if (lead === 'female' || lead === 'male') this.settings = { ...this.settings, leadLook: lead };
    setLeadAppearance(this.settings.leadLook);
    // ?goggles=auto|on|off, the same way.
    const worn = params.get('goggles');
    if (worn === 'auto' || worn === 'on' || worn === 'off') this.settings = { ...this.settings, goggles: worn };
    setGoggles(this.settings.goggles);
    // ?lens=mirror|dark|photochromic|blue, the same way.
    const tint = params.get('lens');
    if (tint === 'mirror' || tint === 'dark' || tint === 'photochromic' || tint === 'blue') this.settings = { ...this.settings, lens: tint };
    setLens(this.settings.lens);
    this.sound.enabled = this.settings.sound;
    this.configureHaptics();
    this.haptics.engine.definePattern({
      id: 'settings.test', priority: 2, interrupt: 'lower-and-equal', duck: 0, cooldownMs: 250,
      segments: [{ ms: 90, weak: 0.6 }, { ms: 70 }, { ms: 120, strong: 0.6, weak: 0.25 }],
    });
    this.touch = query('(pointer: coarse)') || (query('(hover: none)') && navigator.maxTouchPoints > 0);
    if (this.touch) this.inputSource = 'touch';
    this.hybrid = query('(any-pointer: fine)');
    this.sim = createSim(this.seed, this.settings.gear);
    this.sim.setSnowmobilePreset(this.settings.sledPreset);
    this.sim.drainEvents();
    this.resetCharacter();
    this.enterRecreation();
    this.bindKeys();
    this.bindPointers();
  }

  get controllerActive(): boolean { return this.inputSource === 'gamepad'; }

  // --- lifecycle -------------------------------------------------------------

  restart(seed: string): void {
    this.sound.setChairWind(0);
    this.sound.setSledEngine(null);
    this.sound.setCatEngine(null);
    this.sound.setRotor(null);
    this.sound.setStormWind(0);
    this.sound.setCabRadio(false);
    this.seed = seed.trim() || DEFAULT_SEED;
    this.sim = createSim(this.seed, this.settings.gear);
    this.sim.setSnowmobilePreset(this.settings.sledPreset);
    this.sim.drainEvents();
    this.resetCharacter();
    this.clearTourTools();
    this.view = 'ops';
    this.selection = { zone: null, landmark: null };
    this.targeting = null;
    this.dialog = null;
    this.overlay = 'stormboard';
    this.enterRecreation();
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
    this.pad.suppress();
    this.clearHaptics();
    this.haptics.restart();
    this.boundaryGuest = null;
    this.padHud = false;
    this.padTool = null;
    this.toolIndex = -1;
    this.selectedGuest = null;
    this.padCursor = null;
    this.padDigHeld = false;
    this.generation++;
    const url = new URL(window.location.href);
    if (this.seed === DEFAULT_SEED) url.searchParams.delete('seed');
    else url.searchParams.set('seed', this.seed);
    url.searchParams.delete('fixture');
    window.history.replaceState(null, '', url);
  }

  /**
   * A scenario card, on the scenario board or a results screen: one click deals that scenario and goes straight into
   * it, with no stop at the board to open the operations map. The shift and the tours open on that map, as the
   * board's own button does; the others are already on the snow.
   */
  playScenario(seed: string): void {
    this.restart(seed);
    if (this.overlay === 'stormboard') this.closeOverlay();
  }

  saveSettings(patch: Partial<Settings>): void {
    if (patch.leadLook !== undefined) patch = { ...patch, leadLook: leadAppearanceOf(patch.leadLook) };
    if (patch.goggles !== undefined) patch = { ...patch, goggles: gogglesOf(patch.goggles) };
    if (patch.lens !== undefined) patch = { ...patch, lens: lensOf(patch.lens) };
    this.settings = { ...this.settings, ...patch };
    if (patch.leadLook) setLeadAppearance(patch.leadLook);
    if (patch.goggles) setGoggles(patch.goggles);
    if (patch.lens) setLens(patch.lens);
    if (patch.gamepad || patch.sledVibration !== undefined) this.configureHaptics();
    if (patch.sledPreset) this.sim.setSnowmobilePreset(patch.sledPreset);
    if (patch.gamepad && !patch.gamepad.enabled && this.controllerActive) this.setInputSource('keyboard');
    this.sound.setEnabled(this.settings.sound);
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // Not persisted; still applies for this session.
    }
  }

  saveGamepadSettings(patch?: Partial<GamepadSettings>): void {
    this.saveSettings({ gamepad: gamepadSettings(patch ? { ...this.settings.gamepad, ...patch } : undefined) });
  }

  private configureHaptics(): void {
    const gp = this.settings.gamepad;
    this.haptics.setEnabled(gp.enabled && gp.vibration);
    this.haptics.setIntensity(gp.intensity);
    this.haptics.sim.setIntensity(gp.ridingIntensity, gp.alertIntensity, this.settings.sledVibration);
    if (!gp.enabled || !gp.vibration) this.hapticPreview = null;
  }

  get vibrationStatus(): string {
    const state = this.haptics.diagnostics();
    if (!this.pad.device || state.support.api === 'none') return `Vibration unavailable (${state.support.note})`;
    if (state.acceptance === 'refused') return 'The browser refused vibration on this connection';
    return `Vibration supported (${state.support.api})${state.enabled ? '' : ' · Off'}`;
  }

  testVibration(): void {
    if (!this.settings.gamepad.enabled || !this.settings.gamepad.vibration) this.toast('Enable vibration to run the test', 'info');
    else if (!this.pad.device || this.haptics.diagnostics().support.api === 'none') this.toast(this.vibrationStatus, 'info');
    else this.previewHaptics('settings.test');
  }

  previewHaptics(pattern: string): void {
    if (!this.pad.device || !this.padFocused || document.hidden) return;
    this.haptics.engine.setSuspended(false);
    const result = this.haptics.engine.play(pattern);
    this.hapticPreview = { pattern, until: this.now + 3, result: result.ok ? 'requested from mixer' : result.reason };
  }

  hapticDiagnostics(): string {
    const d = this.haptics.diagnostics();
    const cue = this.haptics.recent.at(-1);
    const id = this.hapticPreview?.pattern ?? cue?.pattern;
    const def = id ? HAPTIC_PATTERNS[id as keyof typeof HAPTIC_PATTERNS] : undefined;
    const pad = this.pad.device;
    const support = d.support;
    const motors = support.api === 'pulse' ? 'single motor' : [support.dualRumble && 'dual rumble', support.triggerRumble && !d.triggersDemoted && 'trigger rumble'].filter(Boolean).join(', ');
    return [
      `Controller: ${pad?.id ?? 'None'} · Mapping: ${pad?.mapping || 'None'}`,
      `Vibration: ${support.api === 'none' ? 'unavailable' : `${support.api} (${motors})`}${support.note ? ` · ${support.note}` : ''}`,
      `Last event: ${id ?? 'None'} · Priority: ${def?.priority ?? '—'}`,
      `Mixer: ${this.hapticPreview?.result ?? (cue ? cue.played ? 'requested from mixer' : cue.refused : 'not requested')}`,
      `Actuator: ${d.calls.sent} sent · ${d.calls.pending} pending · API ${d.acceptance}${d.lastError ? ` (${d.lastError})` : ''}`,
    ].join('\n');
  }

  private clearHaptics(): void {
    this.hapticPreview = null;
    this.haptics.engine.cancelAll();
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

  /**
   * Choose Your Lead, on the title screen or in Settings: saved at once, so it holds after a reload, and drawn from
   * the next frame on. Only how the Lead looks changes. Nothing in the shift reads it.
   */
  chooseLead(look: LeadAppearance): void {
    const next = leadAppearanceOf(look);
    const changed = next !== this.settings.leadLook;
    // Saved even when it is already the Lead in use: choosing the default is still the player's choice.
    this.saveSettings({ leadLook: next });
    if (!changed) return;
    this.sound.play('click');
    if (!this.title) this.toast(`Lead appearance: ${LEAD_APPEARANCE_NAME[next]}`, 'info');
  }

  /** The patrol's goggles, from Settings: saved at once and drawn from the next frame on, like the Lead's looks. */
  chooseGoggles(mode: GogglesMode): void {
    const next = gogglesOf(mode);
    if (next === this.settings.goggles) return;
    this.saveSettings({ goggles: next });
    this.sound.play('click');
    if (!this.title) this.toast(`Goggles: ${GOGGLES_NAME[next]} · ${GOGGLES_ON_THE_GO[next]} · O to change`, 'info');
  }

  /** The tint of the patrol's lenses, from Settings: saved at once and drawn from the next frame on, like the goggles. */
  chooseLens(tint: LensTint): void {
    const next = lensOf(tint);
    if (next === this.settings.lens) return;
    this.saveSettings({ lens: next });
    this.sound.play('click');
    if (!this.title) this.toast(`Lens: ${LENS_NAME[next]}`, 'info');
  }

  /**
   * Skis or a snowboard, picked on the title screen: saved at once, and every ride from here on is on it. A scenario
   * already open changes over too where it can (standing still, not on a lift); a patrol shift has nothing to ride.
   */
  chooseGear(kind: RiderKind): void {
    const next: RiderKind = kind === 'board' ? 'board' : 'ski';
    const changed = next !== this.settings.gear;
    this.saveSettings({ gear: next });
    if (scenarioKind(this.seed) !== 'shift' && this.sim.state.player.gear !== next) this.sim.setGear(next);
    if (changed) this.sound.play('click');
  }

  /**
   * Goggles on the go, mid-run: O, or the controller's, steps Down, Up, Auto and round again, whoever is being played
   * and whatever they are doing. Saved like the choice on the title screen.
   */
  flipGoggles(): void {
    if (this.modal) return;
    this.chooseGoggles(nextGoggles(this.settings.goggles));
  }

  /** B on the title screen: back from the Lead cards to Start Patrol. Set by the title screen. */
  titleBack: (() => void) | null = null;

  /**
   * The Lead's camera for a day off or a Heli-Drop expedition: Third-Person Follow unless pinned, and whatever the
   * player picks during it. Patrol shifts keep the camera in the settings.
   */
  private dayOffCamera: LeadCameraMode | null = null;

  /** Recreation scenarios start straight on the snow. */
  private enterRecreation(): void {
    // A Heli-Drop starts from above, so the whole pad, the guests arriving and the aircraft are in view; the camera
    // comes down behind the Lead once the group is boarding (see `directHeliCamera`).
    // A road run starts at speed on the sled: behind it from the first frame.
    this.dayOffCamera = this.heli ? this.cameraPin ?? (this.heli.hd.road ? 'follow' : this.fromAbove) : this.dayOff ? this.cameraPin ?? 'follow' : null;
    this.heliShot = this.heli ? heliShotOf(this.heli.hd) : '';
    this.heliLearned = this.heli?.hd.learned.length ?? 0;
    if (!this.playground && !this.dayOff && !this.heli) return;
    this.title = false;
    this.overlay = null;
    this.view = 'field';
  }

  /** The Riding Playground, when that is what is open. */
  get playground(): PlaygroundSim | null {
    return this.sim instanceof PlaygroundSim ? this.sim : null;
  }

  get dayOff(): DayOffSim | null {
    return this.sim instanceof DayOffSim ? this.sim : null;
  }

  /** Heli-Drop, when that is the scenario being played. */
  get heli(): HeliDropSim | null {
    return this.sim instanceof HeliDropSim ? this.sim : null;
  }

  /** How many explanations storage holds, so a newly read one is saved once. */
  private heliLearned = 0;
  /** Where the Heli-Drop trip is, for its camera: on the pad, boarding, aboard, or on the snow. */
  private heliShot: HeliShotStage | '' = '';

  /** The view from above the player last used: the settings' riding camera. */
  private get fromAbove(): LeadCameraMode {
    return this.settings.camera === 'classic' ? 'tactical' : 'elevated';
  }

  /**
   * Heli-Drop's camera through the trip. Check-in is seen from above. Pressing Board brings the camera down behind
   * the Lead in Third-Person Follow, to watch the group walk to the aircraft; aboard, the scene's own flight camera
   * rides with the helicopter; and on the snow again at the drop the descent starts in Third-Person Follow. A
   * camera pinned in the address is left as it is, and so is any camera the player picks between these moments.
   */
  private directHeliCamera(): void {
    const hd = this.heli?.hd;
    if (!hd) return;
    const shot = heliShotOf(hd);
    const was = this.heliShot;
    if (shot === was) return;
    this.heliShot = shot;
    if (this.cameraPin || !this.dogFollowAvailable) return;
    const down = (was === 'pad' && shot === 'boarding') || (was === 'aboard' && shot === 'snow');
    // A Lead who rides in First-Person comes down into their own eyes, not behind themselves.
    if (!down || (this.dayOffCamera && onTheSnow(this.dayOffCamera))) return;
    this.dayOffCamera = 'follow';
    this.padCameraCenter++;
    this.rearUntil = 0;
    this.cameraToast('follow');
  }

  /**
   * Every Heli-Drop panel button comes here: the same sim command a test or the interact key reaches, with its reason
   * shown when it is refused. Choices that close a panel hand the controller back to the field.
   */
  heliCommand(cmd: string, a = '', b = ''): void {
    const sim = this.heli;
    if (!sim || this.menu) return;
    const id = Number(a);
    let result: Result;
    let closes = false;
    switch (cmd) {
      case 'meet': result = sim.meetGuest(id); break;
      case 'checkin': result = sim.checkIn(id); break;
      case 'check': result = sim.checkGuest(id, b as GearCheck); break;
      case 'fix': result = sim.fixGuest(id, b as GearCheck); break;
      case 'moxie': result = sim.readyMoxie(); break;
      case 'briefing': result = sim.takeBriefing(); break;
      case 'board': result = sim.boardNow(); closes = true; break;
      case 'explained': sim.dismissExplanation(); this.sound.play('click'); return;
      case 'explain-reset':
        resetLearned(browserStorage());
        this.toast('Heli-Drop explanations will show again on the next trip', 'info');
        return;
      case 'dialogue': result = sim.chooseDialogue(a); closes = true; break;
      case 'authorise': result = sim.requestAuthorisation(); break;
      case 'route': result = sim.chooseRoute(a as WildRouteId); closes = true; break;
      case 'abort': result = sim.abortDrop(); break;
      case 'skip': result = sim.skipFlight(); break;
      case 'skip-scene': result = sim.skipScene(); break;
      case 'camera': this.toast(`Flight camera: ${sim.cycleCamera()}`, 'info'); this.sound.play('click'); return;
      case 'decide': result = sim.decide(a); closes = true; break;
      case 'order': result = sim.orderGroup(a as GroupOrder); break;
      case 'board-pickup': result = sim.boardPickup(); break;
      case 'load-up': result = sim.loadUp(); closes = true; break;
      case 'send-moxie': result = sim.sendMoxie(); break;
      case 'flag': result = sim.flagRock(); break;
      case 'spot': result = sim.spotSlide(); break;
      case 'continue': result = sim.continueFromCompletion(); break;
      case 'bonus-yes': result = sim.acceptBonus(); closes = true; break;
      case 'bonus-no': result = sim.declineBonus(); closes = true; break;
      case 'end-expedition': result = sim.endExpedition(); closes = true; break;
      case 'titan-skip-scene': result = sim.skipTitanScene(); break;
      case 'titan-pad': result = sim.chooseTitanPad(a as TitanPadId, b || null); closes = true; break;
      case 'titan-skip-drive': result = sim.skipTitanDrive(); break;
      case 'titan-ski': result = sim.skiFromLodge(); closes = true; break;
      case 'titan-fly': result = sim.flyFromLodge(); closes = true; break;
      case 'titan-lunch': result = sim.lunchAtApres(); break;
      case 'titan-regroup-skip': result = sim.skipTitanRegroup(); break;
      case 'titan-onward': result = sim.titanOnward(a === 'fly' ? 'fly' : a === 'home' ? 'home' : 'cat'); closes = true; break;
      case 'titan-home': result = sim.flyHomeFromLodge(); closes = true; break;
      case 'cat-blade': result = sim.toggleCatBlade(); break;
      case 'switch': this.switchCharacter(); this.padHud = false; return;
      default: return;
    }
    if (this.attempt(result) && closes) this.padHud = false;
  }

  private heliChoice = '';

  /**
   * A question the trip cannot go on without (the pilot's, the route board, a call at a stop, the completion screen,
   * one more drop) puts the controller on the panel that asks it, once, as a dialog would.
   */
  private offerHeliChoice(): void {
    const hd = this.heli?.hd;
    if (!hd) return;
    const key = hd.dialogue ? `dialogue:${hd.dialogue.text}` : hd.decision ? `decision:${hd.decision.stopId}`
      : hd.routes.length && !hd.route && hd.heli.phase === 'hover' ? `routes:${hd.drops}` : hd.stage === 'complete' || hd.stage === 'bonus-offer' || hd.stage === 'lodge' ? hd.stage
        : hd.titan?.board ? `titan-pads:${hd.titan.run}:${hd.titan.attempt}` : '';
    if (key === this.heliChoice) return;
    this.heliChoice = key;
    if (key && this.controllerActive && !this.playingMoxie) this.padHud = true;
  }

  /** Keep newly read explanations, so the next trip skips them. The checks themselves are never kept. */
  private saveHeliLearned(): void {
    const learned: readonly ExplanationId[] = this.heli?.hd.learned ?? [];
    if (learned.length === this.heliLearned) return;
    this.heliLearned = learned.length;
    saveLearned(browserStorage(), learned);
  }

  chooseDayLine(id: DayOffLine): void {
    if (this.dayOff && this.attempt(this.dayOff.selectLine(id))) this.padHud = false;
  }

  finishDayOff(): void {
    if (this.dayOff && this.attempt(this.dayOff.finishDay())) this.padHud = false;
  }

  /** Day Off personal bests kept on this device. Only finished, validated runs ever reach it. */
  readonly dayRecords = new DayOffStore(browserStorage());

  replayDayRun(): void {
    if (this.dayOff && this.attempt(this.dayOff.replayRun())) this.padHud = false;
  }

  private trestleAt: number | null = null;
  private plankAt = 0;
  private hazardWas = false;

  /**
   * The Night Avalanche's own sounds, each frame: the river as near as it is, the trestle's planks as the sled
   * crosses them, and the click of the buried car's hazard lights when whoever is played is close enough to hear it.
   */
  /**
   * The Snowcat Night: the diesel for as long as the machine is running, the storm for as long as it blows, and the
   * radio on the dash from the driver's seat. Outside, the engine is as loud as it is near and the wind is all of it.
   */
  private catSounds(): void {
    const s = this.sim.state;
    const hd = this.heli?.hd;
    const c = hd?.cat;
    if (!hd || !c || s.phase === 'debrief' || s.phase === 'briefing' || s.paused || this.title || c.leg === 'done' && !c.scene) {
      this.sound.setCatEngine(null);
      // Titan Mountain's own wind is set by titanSounds.
      if (!hd?.titan) this.sound.setStormWind(0);
      this.sound.setCabRadio(false);
      this.sound.setChainsaw(null);
      return;
    }
    const m = s.cat.motion;
    // In the seat while it is driven from there, and for the scenes in the back and the night spent in it.
    const inside = c.scene?.id === 'hunker' || c.scene?.id === 'aboard' || c.scene?.id === 'wake';
    const cab = this.catViewShown === 'cab' || inside;
    const ear = this.playingMoxie ? s.moxie.pos : s.player.pos;
    const driving = c.leg === 'up' || c.leg === 'down';
    this.sound.setCatEngine({
      pace: driving && m ? m.speed / SNOWCAT_DRIVE.topSpeed : 0, throttle: driving && m && !c.scene ? m.throttle : 0, inDrift: c.inDrift !== null && !c.scene,
      turbo: c.turbo / CAT_NIGHT.turbo.seconds, cab, far: cab || s.player.mode === 'snowcat' ? 0 : dist(ear, s.cat.pos),
    });
    this.sound.setStormWind(hd.point?.storm.windKmh ?? 0, cab);
    this.sound.setCabRadio(this.catViewShown === 'cab' && !c.scene || c.scene?.id === 'aboard');
    // Tomas's saw, running while he is out with it and in the trunk while he stands at a cut.
    const saw = c.saw;
    const w = saw ? c.windfalls[saw.windfall] : null;
    this.sound.setChainsaw(saw && w ? { cutting: saw.at !== null ? 1 : 0, through: saw.at !== null ? saw.t / CAT_NIGHT.windfall.cut : 0, far: dist(ear, s.player.pos) } : null);
  }

  /**
   * The Lead's edges hissing in the snow at speed, on every mountain, louder the closer the follow camera has come
   * in; and Titan Mountain's air and snow, each frame, from wherever whoever is played is: the wind, hardest up top
   * and dulled in the timber, and the creek in its ditch as near as it is. Aboard the aircraft or the snowcat the wind
   * is heard through the shell. Nothing hisses while a replay is on.
   */
  private titanSounds(): void {
    const s = this.sim.state;
    const hd = this.heli?.hd;
    const field = s.phase !== 'debrief' && s.phase !== 'briefing' && !s.paused && !this.title && this.view === 'field';
    const riding = field && !this.playingMoxie && s.player.mode === 'ski' && !hd?.leadAboard && !hd?.replay ? s.player.ride : null;
    this.sound.setCarve(riding ? carveVoice({
      speed: riding.speed, turn: riding.turnRate, close: this.leadFollowShown ? this.leadCloseIn : 0, air: !!riding.air,
      soft: riding.surface === 'powder' || riding.surface === 'deep',
    }) : null);
    const live = !!hd?.titan && hd.heli.region === 'titan' && field;
    if (!live || !hd) {
      if (hd?.titan) {
        this.sound.setStormWind(0);
        this.sound.setRiver(0);
      }
      return;
    }
    const moxie = this.playingMoxie;
    const ear = moxie ? s.moxie.pos : s.player.pos;
    const inside = (moxie ? hd.moxieAboard : hd.leadAboard) || s.player.mode === 'snowcat';
    const air = titanAir(ear, s.weather.windKmh, this.now);
    this.sound.setStormWind(air.windKmh, inside, air.shelter);
    const creek = inside ? null : creekAt(ear, 700);
    this.sound.setRiver(creek ? creekLevel(creek.distance, creek.half) : 0);
  }

  /**
   * The helicopter, from wherever it is heard: from the 3D picture's eye while there is one, through the shell from
   * its cabin, and from where whoever is played stands on the map. The resort's medevac as much as the Heli-Drop's.
   */
  private rotorSounds(dt: number): void {
    const s = this.sim.state;
    if (s.phase === 'debrief' || s.phase === 'briefing' || s.paused || this.title) {
      this.sound.setRotor(this.spooling(null, dt));
      return;
    }
    if (this.rotorEar !== undefined) {
      this.sound.setRotor(this.spooling(this.rotorEar, dt));
      return;
    }
    const hd = this.heli?.hd;
    const moxie = this.playingMoxie;
    const ear = moxie ? s.moxie.pos : s.player.pos;
    const flying = !!s.heli && (s.heli.state === 'inbound' || s.heli.state === 'landed' || s.heli.state === 'departing');
    const drawn = hd ? drawnCraft(hd.heli, hd.region) : null;
    const craft = drawn && hd ? { x: drawn.x, y: drawn.y, z: drawn.agl, agl: drawn.agl, rotor: hd.heli.rotor }
      : !hd && flying && s.heli ? { x: s.heli.pos.x, y: s.heli.pos.y, z: s.heli.altitude * medevacCeiling(), agl: s.heli.altitude * medevacCeiling(), rotor: 1 }
        : null;
    const aboard = !!hd && (moxie ? hd.moxieAboard : hd.leadAboard);
    this.sound.setRotor(this.spooling(rotorHeard(craft, { x: ear.x, y: ear.y, z: 0 }, aboard), dt));
  }

  /** The helicopter as heard, with how much its turbine is spooling: singing out as the rotor's speed changes. */
  private spooling(state: RotorState | null, dt: number): RotorState | null {
    if (!state) {
      this.rotorWas = null;
      this.rotorSpool = 0;
      return null;
    }
    const rate = this.rotorWas === null || !(dt > 0) ? 0 : (state.rotor - this.rotorWas) / dt;
    this.rotorWas = state.rotor;
    this.rotorSpool = easeSpool(this.rotorSpool, rate, dt);
    return { ...state, spool: this.rotorSpool };
  }

  private nightSounds(night: boolean, onRoad: boolean, under: number): void {
    if (!night) {
      // On Titan Mountain the same water is its creek, set by titanSounds.
      if (!this.heli?.hd.titan) this.sound.setRiver(0);
      this.trestleAt = null;
      return;
    }
    const s = this.sim.state;
    const hd = this.heli?.hd;
    const ear = onRoad || !this.playingMoxie ? s.player.pos : s.moxie.pos;
    this.sound.setRiver(riverLevel(riverGap(ear.x, ear.y)) * tunnelEcho(under).river);
    // Planks: one knock for each crossed, harder the faster.
    const cut = onRoad && !hd?.road?.fell ? riverCutAt(ear.x, ear.y) : null;
    const span = RIVER_ROAD.cuts[cut?.cut ?? 0];
    const deck = cut && span.kind === 'bridge' && cut.d <= span.soft && riverGap(ear.x, ear.y) < RIVER_ROAD.river.at ? cut.t : null;
    if (deck !== null && this.trestleAt !== null && planksCrossed(this.trestleAt, deck) > 0 && this.now - this.plankAt >= 1 / PLANKS.most && s.snowmobile.motion?.status !== 'airborne') {
      this.plankAt = this.now;
      this.sound.plank(deck, (hd?.road?.speed ?? 0) / 220);
    }
    this.trestleAt = deck;
    // The relay under the dash: heard close to, quieter still through the snow.
    const lit = hd?.stage === 'descent' ? hd.point?.victims.find((v) => v.tell === 'lights') : undefined;
    const on = hazardBlink(this.now) > 0.5;
    if (lit && on !== this.hazardWas) {
      const far = dist(ear, lit.hole);
      if (far < HAZARD_TICK.earshot) this.sound.play(on ? 'hazard-on' : 'hazard-off', (1 - far / HAZARD_TICK.earshot) * (lit.outAt !== null ? 1 : 0.45));
    }
    this.hazardWas = on;
  }

  private recordDayRuns(): void {
    const day = this.sim.state.dayOff;
    if (!day) return;
    for (const note of this.dayRecords.sync(day)) {
      if (note.bests.includes('score')) this.toast(`Personal best on ${DAY_OFF_LINES[note.run.line].name}: ${note.run.score.toLocaleString()} points`, 'good');
    }
  }

  // --- riding ----------------------------------------------------------------

  /** Skis or a snowboard, on a tour and in the playground. Remembered for next time. */
  setGear(kind: RiderKind): void {
    // Nothing to change over on the snow (a patrol shift rides nothing, or it is already this): the choice is saved.
    if (this.sim.state.player.gear === kind || scenarioKind(this.seed) === 'shift') {
      this.chooseGear(kind);
      return;
    }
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
    if (this.leadOnly()) return;
    const reason = this.checkHike();
    if (reason) {
      this.deny(reason);
      return;
    }
    const walking = s.player.hike !== null;
    this.stopTravel();
    if (!this.attempt(this.sim.toggleHiking())) return;
    const gear = s.player.gear === 'board' ? 'board' : 'skis';
    const key = this.controllerActive ? 'L3' : this.touch ? 'Clip In' : 'V';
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

  /** The opening screen, a dialog, an overlay or the debrief has the screen. Nothing in the world is being decided. */
  private get menu(): boolean {
    return this.title || this.dialog !== null || this.overlay !== null || this.sim.state.phase === 'debrief';
  }

  get modal(): boolean {
    return this.menu || this.bonusDecision !== null;
  }

  /** The bonus run a clean tour can earn, in whatever stage it has reached. Null on a tour that did not earn one. */
  get bonus(): BonusRunState | null {
    return this.sim.state.tour?.bonus ?? null;
  }

  /**
   * The bonus run is waiting on the Lead at the top of a lift: which run from Summit Station, or the word to drop in
   * from a tow. The whole group is standing there, so the decision holds the screen until it is made.
   */
  get bonusDecision(): 'summit' | 'tow-top' | null {
    if (this.playingMoxie) return null;
    const stage = this.sim.state.phase === 'tour' ? this.bonus?.stage : null;
    return stage === 'summit' || stage === 'tow-top' ? stage : null;
  }

  // --- frame -----------------------------------------------------------------

  /**
   * Point every terrain query at the mountain the party is on, for the whole frame: the HUD's readouts, the scene's
   * drawing and the input all ask the same mountain the simulation is on. The resort when there is no heli trip.
   */
  enterPartyRegion(): void {
    const region = this.heli?.hd.region;
    enterRegion(region === 'wild' ? WILD_TERRAIN : region === 'titan' ? TITAN_TERRAIN : region ? courseOf(region)?.terrain ?? null : null);
  }

  frame(dt: number): void {
    this.enterPartyRegion();
    this.now += dt;
    // Whatever changed the view, opened an overlay or paused the shift, nothing stays held across it.
    const heldKey = this.controlContext();
    if (heldKey !== this.heldKey) {
      if (this.heldKey) this.pad.suppress();
      this.heldKey = heldKey;
      this.releaseHeld();
      this.padDigHeld = false;
    }
    this.pollPad(dt);
    const changedContext = this.controlContext() !== heldKey;
    if (changedContext) {
      this.pad.suppress();
      this.padDigHeld = false;
      this.releaseHeld();
      this.clearHaptics();
      this.heldKey = this.controlContext();
    }
    const s = this.sim.state;
    const preview = (this.hapticPreview?.until ?? 0) > this.now;
    const live = !!this.pad.device && this.controllerActive && this.padFocused && !s.paused && !this.title && !this.dialog && !this.overlay && !this.padHud;
    this.haptics.prepare(live, preview);
    // Nothing in the shift moves behind the opening screen, but the controller can press Start Patrol.
    if (this.title) {
      this.haptics.engine.update(dt);
      return;
    }
    if (this.modal || s.paused) this.keys.clear();
    const manual = !changedContext && !this.modal && !s.paused && (!this.controllerActive || (this.view === 'field' && !this.padHud));
    // One of them has the controls. The simulation drives the other.
    if (s.control.owner === 'moxie') this.driveMoxie(manual, dt);
    else this.driveLead(manual, dt);
    const simStart = this.profileSimulation ? performance.now() : 0;
    this.sim.step(dt * this.speed);
    if (s.dayOff) {
      const chair = s.lifts['summit-express'].passengers.some((p) => p.rider === 'lead');
      this.sound.setChairWind(chair && !s.paused && this.view === 'field' ? 0.045 + s.weather.windKmh / 1100 : 0);
      this.recordDayRuns();
    }
    // The fast sled's engine: heard for as long as it is on the valley road, driven, in a scene or waiting for Moxie.
    const road = this.heli?.hd.road;
    const onRoad = !!road && (this.heli?.hd.stage === 'road-out' || this.heli?.hd.stage === 'road-back') && s.phase !== 'debrief';
    const night = this.heli?.hd.region === 'river' && s.phase !== 'debrief' && !s.paused && !this.title;
    const under = night && onRoad ? underRoof(s.player.pos.x, s.player.pos.y) : 0;
    this.sound.setSledEngine(onRoad && road && !s.paused && !this.title && !road.fell ? { rev: road.speed / SNOWMOBILE_MODE.sport.topSpeed, throttle: road.throttle, over: road.over, dt: dt * this.speed, tunnel: under } : null);
    this.nightSounds(night, onRoad, under);
    this.catSounds();
    this.titanSounds();
    this.rotorSounds(dt);
    if (this.heli) {
      this.saveHeliLearned();
      this.offerHeliChoice();
      this.directHeliCamera();
    }
    if (this.profileSimulation) this.simulationMs = performance.now() - simStart;
    this.stepLeadCamera(dt);
    this.noteCharacter();
    const speed = s.player.mode === 'ski' ? (s.player.ride?.speed ?? 0) : 0;
    if (dt > 0 && !s.paused) this.rideHud.accel += ((speed - this.lastSpeed) / (dt * this.speed) - this.rideHud.accel) * Math.min(1, dt * 5);
    this.lastSpeed = speed;
    for (const event of this.sim.drainEvents()) this.handle(event);
    for (const cue of this.haptics.frame(s, dt)) {
      if (cue.guestId === undefined || (cue.pattern !== 'guest-boundary-outside' && cue.pattern !== 'guest-boundary-margin')) continue;
      const guest = s.tour?.guests.find((g) => g.id === cue.guestId);
      if (!guest) continue;
      this.boundaryGuest = { id: guest.id, until: this.now + 5 };
      this.toast(`${guest.name} ${cue.pattern === 'guest-boundary-outside' ? 'is outside the marked corridor' : 'is drifting toward the route boundary'}. Hold / Regroup to call them back.`, 'warn');
      if (cue.source === 'derived') this.sound.play('alarm');
    }
    this.toasts = this.toasts.filter((t) => t.until > this.now);
    if (this.banner && this.banner.until < this.now) this.banner = null;
    if (this.charNotice && this.charNotice.until < this.now) this.charNotice = null;
    if (this.targeting === 'moxie' && this.sim.checkMoxieSearch(null)) this.targeting = null;
    if (s.phase === 'debrief') {
      this.targeting = null;
      this.clearTourTools();
    }
    if (this.tourMarker !== null && !this.tourMarkerInfo()) this.tourMarker = this.tourMove = null;
  }

  private driveLead(manual: boolean, dt: number): void {
    const s = this.sim.state;
    const padManual = manual && this.controllerActive;
    if (s.player.mode === 'snowmobile') {
      this.driveSnowmobile(manual, padManual, dt);
      return;
    }
    if (s.player.mode === 'snowcat') {
      this.driveSnowcat(manual, padManual, dt);
      return;
    }
    const padRide = padManual && s.player.mode === 'ski' && !s.player.hike;
    this.sim.setRidePush(padRide ? this.padPushHeld && this.pad.down(XB.a) : manual && !padManual && this.keys.has('KeyZ'));
    const raw = manual ? padManual ? (padRide ? ZERO : this.pad.left) : this.moveVector() : ZERO;
    const padSteering = padRide && Math.abs(this.pad.steer) >= RIDE_RULES.carveDead;
    // What is held is read against the picture on screen when it was first held, never against the camera's orbit
    // or a rear glance, and it keeps that reading until the hands change direction. See `ControlFrame`.
    const facing = this.leadFrame.update(this.leadReference(), padSteering ? this.pad.steer : raw.x, padSteering ? 0 : raw.y);
    const move = steerToWorld(raw, facing);
    if (length(move) > 0 || padSteering) {
      this.route = [];
      this.riding = false;
    }
    // The automatic line still stops at its endpoint. A centered stick holds downhill momentum
    // only after the player deliberately takes the skis, not after arriving at a regroup.
    if (!padRide) this.padGlide = false;
    else if (padSteering) this.padGlide = true;
    else if (this.riding || s.player.moveTarget) this.padGlide = false;
    else if (this.pad.rt > 0) this.padGlide = true;
    // A tuck: RT on a controller, as far as it is pulled; Shift on a keyboard, or the Tuck button under a thumb, all the
    // way down while held.
    const handTuck = manual && !padManual && s.player.mode === 'ski' && !s.player.hike && this.tuckHeld();
    this.sim.setMoveInput(move, padRide ? { carve: this.padGlide ? this.pad.steer * carveSide(facing) : null, tuck: this.pad.rt } : handTuck ? { carve: null, tuck: 1 } : null);
    this.sim.setBrake(padManual ? this.pad.lt > 0 : manual && (this.holdBrake || this.keys.has(BRAKE_KEY)),
      padManual ? this.pad.lt : undefined);
    this.feedRoute(dt);
    if (this.riding && this.route.length === 0 && s.player.moveTarget === null) this.riding = false;
    if (manual && (this.controllerActive ? this.padDigHeld && this.pad.down(XB.a) && !this.pad.hit(XB.a) : this.holdInteract || this.keys.has('KeyE'))
      && this.sim.currentInteraction()?.id === 'dig') this.sim.interact();
  }

  rockSnowmobile(): boolean {
    const s = this.sim.state;
    if (this.view !== 'field' || this.modal || this.padHud || this.playingMoxie ||
        s.player.mode !== 'snowmobile' || !this.sim.requestSnowmobileRock()) return false;
    this.route = [];
    this.riding = false;
    return true;
  }

  callTomasRecovery(): void {
    if (this.attempt(this.sim.callTomasRecovery(), null)) {
      this.route = [];
      this.riding = false;
    }
  }

  /** The thumb's Jump button while riding: a trick in the air, the scenario's own A at a jump or a log, or a pop. The stick picks the trick. */
  rideJump(): boolean {
    if (this.modal || this.view !== 'field') return false;
    const stick = { x: this.stickRaw.x, y: -this.stickRaw.y };
    return this.sim.requestRideTrick(stick) || this.sim.requestRideA(stick) || this.sim.requestRidePop();
  }

  /** The fast sled on the valley road, on a touchscreen: a Gas pedal, a Brake and the stick as its handlebar. */
  get touchPedals(): boolean {
    const hd = this.heli?.hd;
    return this.inputSource === 'touch' && !!hd?.road && (hd.stage === 'road-out' || hd.stage === 'road-back') && this.sim.state.player.mode === 'snowmobile';
  }

  /** The fast sled under a thumb: the stick and the pedals, and with Auto on the gas held and a lean into the bends. */
  private touchSled(): { throttle: number; brake: number; steer: number } {
    const hand = touchSledInput(this.stickRaw.x, this.holdGas, this.holdBrake);
    if (!this.autoGas) return hand;
    const hd = this.heli?.hd;
    const m = this.sim.state.snowmobile.motion;
    const road = hd?.road;
    const course = hd ? courseOf(hd.region) : null;
    if (!hd || !road || !m || !course || road.scene || road.fell) return assistedSled(hand, null, false);
    const way = hd.stage === 'road-back' ? -1 : 1;
    const onRoad = course.wayAt(m.x, m.y).on === 'road';
    return assistedSled(hand, onRoad ? course.pilot({ x: m.x, y: m.y }, m.heading, m.speed, way, 1) : null, true);
  }

  private driveSnowmobile(manual: boolean, pad: boolean, dt: number): void {
    const raw = manual && !pad ? this.moveVector() : ZERO;
    const direct = pad
      ? { throttle: this.pad.rt, brake: this.pad.lt, steer: this.pad.left.x, pivot: this.pad.down(XB.x) }
      : manual && this.touchPedals ? { ...this.touchSled(), pivot: false }
      : manual && this.inputSource === 'keyboard'
        ? { throttle: Math.max(0, -raw.y), brake: Math.max(0, raw.y, this.keys.has(BRAKE_KEY) ? 1 : 0), steer: raw.x, pivot: this.keys.has('KeyX') }
        : manual && this.holdBrake ? { throttle: 0, brake: 1, steer: 0 } : null;
    const compass = manual && !direct ? raw : ZERO;
    if (length(compass) > .01 || (direct && (direct.pivot || Math.max(direct.throttle, direct.brake, Math.abs(direct.steer)) > .01))) {
      this.route = [];
      this.riding = false;
    }
    // A thumbstick's compass direction is read against the picture, as walking is. Pedals and handlebar are the sled's own.
    this.sim.setMoveInput(steerToWorld(compass, this.leadFrame.update(this.leadReference(), compass.x, compass.y)));
    this.sim.setSnowmobileControls(direct);
    this.sim.setBrake(false);
    this.feedRoute(dt);
  }

  /**
   * At the snowcat's sticks. A controller is the machine's own controls in every view: the left stick steers, the
   * right trigger is the throttle, the left one the brake and reverse. In the machine's own two cameras the keys and
   * the thumbstick are too (up the throttle, down the brake and reverse, left and right steer), because a compass
   * direction means nothing from the seat. They stay that through a moment when the view from above stands in for
   * the camera outside, so the hands never change meaning in the middle of a drive. On the Operations Map, and where
   * the machine's cameras cannot be drawn at all, they are what they always were: a direction on the map.
   *
   * With nothing held, a route being followed or a place tapped is left to the rules to drive to.
   */
  private driveSnowcat(manual: boolean, pad: boolean, dt: number): void {
    const s = this.sim.state;
    const raw = manual && !pad ? this.moveVector() : ZERO;
    const seated = this.catCameraOwned && this.view === 'field';
    const brake = manual && !pad && (this.holdBrake || this.keys.has(BRAKE_KEY));
    const direct = !manual ? null : pad ? padCatInput(this.pad) : seated ? compassCatInput(raw, brake) : brake ? compassCatInput(ZERO, true) : null;
    const engaged = catEngaged(direct);
    const compass = manual && !direct ? raw : ZERO;
    if (engaged || length(compass) > .01) {
      this.route = [];
      this.riding = false;
      if (engaged && s.player.moveTarget) this.sim.setMoveTarget(null);
    }
    const following = this.riding || this.route.length > 0 || s.player.moveTarget !== null;
    const input = direct && (engaged || !following) ? direct : null;
    const world = steerToWorld(compass, this.leadFrame.update(this.leadReference(), compass.x, compass.y));
    // Rules with no direct controls for the machine are driven by direction: the way it faces, turned by the steering.
    if (sendCatInput(this.sim, input)) this.sim.setMoveInput(world);
    else this.sim.setMoveInput(engaged ? catCompassMove(direct, s.cat.facing) : world);
    this.sim.setBrake(false);
    this.feedRoute(dt);
    if (this.riding && this.route.length === 0 && s.player.moveTarget === null) this.riding = false;
  }

  // --- playing as Moxie ------------------------------------------------------

  get playingMoxie(): boolean {
    return this.sim.state.control.owner === 'moxie';
  }

  /** Moxie is being played and the hands are on her: the field view, with nothing over it. */
  get dogDriving(): boolean {
    return this.playingMoxie && this.view === 'field' && !this.modal && !this.sim.state.paused && !this.padHud;
  }

  /** The scene's follow camera, when it keeps one of its own: the way it is facing, each frame it draws. See `dogView`. */
  reportDogCamera(facing: number): void {
    if (Number.isFinite(facing)) this.reportedFacing = { facing, at: this.now };
  }

  private resetCharacter(): void {
    const c = this.sim.state.control;
    this.cameraPress = null;
    this.rearUntil = 0;
    this.leadFrame.reset();
    this.leadRig.reset();
    this.cabLook.reset();
    this.catGauge.reset();
    this.catView = { mode: null, mix: 0 };
    this.switcher.reset();
    this.switchHold = 0;
    this.guestBeforeHold = null;
    this.dogHold = { sprint: false, focus: false };
    this.dogTaps = {};
    this.dogPad.reset();
    this.chase.reset();
    this.reportedFacing = null;
    this.dogView.facing = NORTH;
    this.charNotice = null;
    this.noticeKey = `${c.notice}|${c.noticeUntil}`;
    this.ownerSeen = c.owner;
    this.dogAirborne = false;
  }

  private driveMoxie(manual: boolean, dt: number): void {
    const c = this.sim.state.control;
    // On a touchscreen a search starts with her nose down: one thumb less to find someone. Nose lifts it again.
    const search = this.inputSource === 'touch' && this.heli?.hd.point?.phase === 'rescue';
    if (search && !this.noseSet) this.dogHold.focus = true;
    this.noseSet = !!search;
    // The follow camera is drawn in the mountain's own relief. Where that cannot be had, the tactical camera is the camera.
    if (c.camera === 'follow' && !this.dogFollowAvailable) c.camera = 'tactical';
    const own = this.chase.update(c, dt, this.settings.reducedMotion);
    const reported = this.reportedFacing && this.now - this.reportedFacing.at < 0.25 ? this.reportedFacing.facing : null;
    this.dogView.facing = reported ?? own;
    let intent: DogIntent = dogIdle();
    if (!manual) this.dogPad.reset();
    else {
      intent = this.controllerActive ? this.dogPad.read(this.pad, this.settings.gamepad)
        : this.inputSource === 'touch' ? touchDogIntent(this.stick, this.dogHold)
        : keyDogIntent(this.keys, this.moveVector());
      intent = withTaps(intent, this.dogTaps);
      this.dogTaps = {};
    }
    // A press from a menu lands on the frame the menu closes, when nothing is read. It is kept for the next one.
    if (this.modal || this.sim.state.paused) this.dogTaps = {};
    // Only the follow camera turns. The tactical camera and the map keep north up, as they do for the Lead.
    const follow = this.view === 'field' && c.camera === 'follow';
    let input = dogInput(intent, follow ? this.dogView.facing : NORTH);
    // North up, a stick held near what she hears or smells is bent the rest of the way to it (moxie-hearing.ts).
    if (!follow && manual && !intent.focus) input = { ...input, ...assistMove(input, this.dogAims()) };
    this.sim.setDogInput(input);
  }

  /** What Moxie is after, as bearings the rules give her: the scent or call of someone under the snow, a squirrel. */
  private dogAims(): Vec[] {
    const hd = this.heli?.hd;
    if (!hd) return [];
    const aims: Vec[] = [];
    const point = hd.point?.phase === 'rescue' ? hd.point : null;
    const nose = point ? pointer(point.sense) : null;
    if (nose?.toward) aims.push(nose.toward);
    const hunt = hd.hunt && !hd.hunt.over ? hd.hunt : null;
    if (hunt && hunt.scent.strength > 0 && hunt.scent.toward) aims.push(hunt.scent.toward);
    const call = point?.sense.heard ? { toward: point.sense.heard.toward, loud: point.sense.heard.loud } : null;
    for (const h of moxieHears(this.sim.state.moxie.pos, hunt?.squirrels ?? [], call)) aims.push(h.toward);
    return aims;
  }

  /**
   * Moxie handed over at the foot of a lap with Tomas: she is seen from behind, whatever camera she had last, and the
   * picture is the field, not the operations map. Once a briefing.
   */
  private noteFootBrief(): void {
    const at = this.heli?.hd.hunt?.gate ? this.heli.hd.hunt.briefAt ?? null : null;
    if (at === null || at === this.footBriefSeen) return;
    this.footBriefSeen = at;
    if (!this.playingMoxie) return;
    this.sim.state.control.camera = this.dogFollowAvailable ? 'follow' : 'tactical';
    if (this.settings.moxieEyes) this.saveSettings({ moxieEyes: false });
    this.chase.reset();
    if (this.view !== 'field') this.setView('field');
  }

  /** NOW PLAYING, from the simulation's own notice, for as long as it takes to read on the wall clock. */
  private noteCharacter(): void {
    const c = this.sim.state.control;
    const key = `${c.notice}|${c.noticeUntil}`;
    if (key !== this.noticeKey) {
      this.noticeKey = key;
      this.charNotice = c.notice ? { text: c.notice, until: this.now + 3 } : null;
    }
    // Changed places by the simulation itself, as when the shift ends: nothing of the other's is left held.
    if (c.owner !== this.ownerSeen) this.handOver();
    this.noteFootBrief();
    // Leaving the snow has no event of its own. The landing does.
    const airborne = c.owner === 'moxie' && c.moxie.jumpHeight > 0;
    if (airborne && !this.dogAirborne) this.sound.play('hop');
    this.dogAirborne = airborne;
  }

  private handOver(): void {
    this.ownerSeen = this.sim.state.control.owner;
    this.keys.clear();
    this.releaseHeld();
    this.pad.suppress();
    this.padDigHeld = false;
    this.route = [];
    this.riding = false;
    this.targeting = null;
    this.padTool = null;
    this.toolIndex = -1;
    this.selectedGuest = null;
    this.clearTourTools();
    this.dogHold = { sprint: false, focus: false };
    this.dogTaps = {};
    this.dogPad.reset();
    this.chase.reset();
    this.reportedFacing = null;
    this.switcher.reset();
    this.switchHold = 0;
  }

  /** Why the Lead and Moxie cannot change places right now, or null. The same reason Tab gives. */
  checkSwitch(): string | null {
    if (this.playground) return 'Moxie is not out on the playground';
    return this.sim.characterSwitchBlock();
  }

  /**
   * Change places: the Lead hands the controls to Moxie, or takes them back. Neither of them moves; whoever is left
   * carries on by themselves. Tab, a held D-pad Left, the commands menu and the HUD's button all end here.
   */
  switchCharacter(): boolean {
    if (this.title || this.menu) return false;
    const reason = this.checkSwitch();
    if (reason) return this.refuse(reason);
    if (!this.sim.switchCharacter().ok) return this.refuse(this.sim.characterSwitchBlock() ?? 'Not right now');
    this.handOver();
    this.wakeHud();
    this.sound.play('switch');
    return true;
  }

  /** A press that Moxie cannot make, or a switch that cannot happen: said, sounded and felt, like any other refusal. */
  private refuse(reason: string): false {
    if (!this.playingMoxie) this.haptics.sim.input('control-denied');
    return this.deny(reason);
  }

  /**
   * A patrol tool pressed while Moxie is being played. She has no hands for it: the press is refused, with the way
   * back to the Lead. True when it was refused.
   */
  private leadOnly(): boolean {
    if (!this.playingMoxie) return false;
    this.refuse(leadOnlyReason(this.inputSource));
    return true;
  }

  /** A press of one of Moxie's own buttons on the HUD. Good for one frame; the simulation takes the edge. */
  dogAction(action: DogAction): void {
    if (!this.playingMoxie || this.modal || this.sim.state.paused) return;
    this.dogTaps[action] = true;
  }

  /** Touch: nose down stays down until it is pressed again, so the stick thumb is free to work the patch. */
  toggleDogFocus(): void {
    if (!this.playingMoxie || this.modal) return;
    this.dogHold.focus = !this.dogHold.focus;
    this.sound.play('click');
  }

  /**
   * Moxie's camera, round in turn as the Lead's goes: behind her, then the tactical view from above with north up, then
   * her own eyes, and behind her again.
   */
  toggleDogCamera(): void {
    if (!this.playingMoxie || this.modal) return;
    const c = this.sim.state.control;
    if (c.camera === 'follow' && !this.settings.moxieEyes) c.camera = 'tactical';
    else if (!this.dogFollowAvailable) {
      this.deny('The WebGL follow camera is unavailable. The tactical view is in use.');
      return;
    } else if (c.camera === 'tactical') {
      c.camera = 'follow';
      this.saveSettings({ moxieEyes: true });
    } else {
      this.saveSettings({ moxieEyes: false });
    }
    this.chase.reset();
    this.toast(c.camera === 'tactical' ? 'Camera: Tactical, north up' : this.settings.moxieEyes ? "Camera: Moxie's eyes · her nose knows" : 'Camera: Follow Moxie', 'info');
    this.haptics.sim.input('camera-change');
    this.sound.play('click');
  }

  // --- the Lead's camera -----------------------------------------------------

  /**
   * The camera the Lead has: Third-Person Follow, the Elevated Guided View or the Tactical Top-Down view. It is the
   * one in the settings, except where Third-Person Follow cannot be drawn, where it is the view from above that
   * stands in for it. Everything that asks which camera is in use asks here.
   */
  get leadCamera(): LeadCameraMode {
    const preference = this.dayOffCamera ? { ...this.settings, ...leadCameraPatch(this.dayOffCamera) } : this.settings;
    return resolveLeadCamera(preference, { available: this.dogFollowAvailable, software: this.map.software });
  }

  /** Third-Person Follow is the picture the Lead is being seen in right now, not a view from above standing in for it. */
  get leadFollowShown(): boolean {
    return this.leadFollowActive && this.leadFollowMix > 0.5 && this.view === 'field' && !this.playingMoxie;
  }

  /**
   * The way the picture the Lead is seen in faces, for reading a direction off the stick: north for every view from
   * above, and under Third-Person Follow down the hill for a rider and the way the camera looks for anyone else.
   * It follows what is on screen, so when a view from above stands in for the follow camera the hands go with it.
   */
  private leadReference(): number {
    // From the seat the picture faces the way the machine does.
    if (this.catViewShown === 'cab') return Math.atan2(this.sim.state.cat.facing.y, this.sim.state.cat.facing.x);
    if (!this.leadFollowShown) return NORTH_UP;
    const rig = this.leadRig;
    return rig.travel === 'ride' ? rig.reference : rig.reference + this.leadFollowSwing;
  }

  /** Pick one of the Lead's cameras. Visual only: no simulation command is issued, and it is remembered. */
  setLeadCamera(mode: LeadCameraMode): boolean {
    if (onTheSnow(mode) && !this.dogFollowAvailable) {
      this.deny(`${LEAD_CAMERA_NAME[mode]} needs WebGL 2, which this browser is not providing. The view from above is in use.`);
      return false;
    }
    const changed = mode !== this.leadCamera;
    if (this.dayOff || this.heli) this.dayOffCamera = mode;
    this.saveSettings(leadCameraPatch(mode));
    this.padCameraCenter++;
    this.rearUntil = 0;
    this.cameraToast(mode);
    if (changed) {
      this.haptics.sim.input('camera-change');
      this.sound.play('click');
    }
    return true;
  }

  /**
   * The next of the Lead's cameras: C, a click of the right stick, and the Camera button all end here. At the
   * snowcat's sticks the same press switches between the machine's own two, and leaves the Lead's as it was.
   */
  cycleLeadCamera(): void {
    if (this.modal || this.sim.state.paused) return;
    if (this.playingMoxie) {
      this.toggleDogCamera();
      return;
    }
    if (this.drivingCat) {
      this.cycleCatCamera();
      return;
    }
    // Aboard the helicopter the camera is the flight's own: outside, the front seat, or from above.
    const heli = this.heli;
    if (heli?.hd.leadAboard) {
      this.toast(`Flight camera: ${heli.cycleCamera()}`, 'info');
      this.sound.play('click');
      return;
    }
    this.setLeadCamera(nextLeadCamera(this.leadCamera, this.dogFollowAvailable));
  }

  /** Third-Person Follow on or off, going back to whichever view from above was last in use. */
  toggleLeadView(): void {
    if (this.drivingCat) {
      this.cycleCatCamera();
      return;
    }
    this.setLeadCamera(onTheSnow(this.leadCamera) ? (this.settings.camera === 'classic' ? 'tactical' : 'elevated') : 'follow');
  }

  /** One line for the camera, replacing the last one: stepping through three cameras leaves one toast, not three. */
  private cameraToast(mode: LeadCameraMode | SnowcatCameraMode): void {
    this.toasts = this.toasts.filter((t) => !t.text.startsWith('Camera: '));
    const cat = mode === 'cab' || mode === 'exterior';
    this.toast(`Camera: ${cat ? SNOWCAT_CAMERA_NAME[mode] : LEAD_CAMERA_NAME[mode]} · ${cat ? SNOWCAT_CAMERA_NOTE[mode] : LEAD_CAMERA_NOTE[mode]}`, 'info');
  }

  // --- the snowcat's camera --------------------------------------------------

  /** The Lead is at the snowcat's sticks, and is the one being played. */
  get drivingCat(): boolean {
    return !this.playingMoxie && this.sim.state.player.mode === 'snowcat';
  }

  /**
   * The camera a driver has: the driver's seat or the view from outside, whichever is picked, or `above` where
   * neither can be drawn and the view from above stands in. Everything that asks which is in use asks here.
   */
  get catCamera(): SnowcatCameraMode | 'above' {
    return resolveSnowcatCamera(this.settings.catCamera, this.dogFollowAvailable);
  }

  /**
   * The camera controls are the snowcat's: the Lead is driving and one of its two cameras can be drawn. Where neither
   * can, the controls go on picking the Lead's view from above, as they always did there.
   */
  get catCameraOwned(): boolean {
    return this.drivingCat && this.catCamera !== 'above';
  }

  /** One of the snowcat's own cameras is the picture the driver is looking at right now: which, or null. */
  get catViewShown(): SnowcatCameraMode | null {
    return this.catView.mode !== null && this.catView.mix > 0.5 && this.view === 'field' && this.drivingCat ? this.catView.mode : null;
  }

  /** Pick one of the snowcat's cameras. Visual only: no simulation command is issued, and it is remembered. */
  setCatCamera(mode: SnowcatCameraMode): boolean {
    if (!this.dogFollowAvailable) {
      this.deny("The snowcat's cameras need WebGL 2, which this browser is not providing. The view from above is in use.");
      return false;
    }
    const changed = mode !== this.settings.catCamera;
    this.saveSettings({ catCamera: mode });
    this.padCameraCenter++;
    this.rearUntil = 0;
    this.cabLook.reset();
    this.cameraToast(mode);
    if (changed) {
      this.haptics.sim.input('camera-change');
      this.sound.play('click');
    }
    return true;
  }

  /** The driver's seat and the view from outside, turn about: C, a click of the right stick, and the Camera button while driving. */
  cycleCatCamera(): void {
    if (this.modal || this.sim.state.paused) return;
    this.setCatCamera(nextSnowcatCamera(this.settings.catCamera));
  }

  /** Look behind for a moment: the touch button, and a tap of J. J and a held R3 go on looking for as long as they are held. */
  glanceLead(seconds = 1.45): void {
    if ((this.leadFollowActive || this.catView.mode === 'cab') && !this.playingMoxie && this.view === 'field' && !this.modal && !this.sim.state.paused) {
      this.rearUntil = Math.max(this.rearUntil, this.now + seconds * this.settings.gamepad.rearGlanceTime);
    }
  }

  /** The player is looking behind the Lead. It turns the picture and nothing else: no direction held is read against it. */
  get leadRear(): boolean {
    return this.now < this.rearUntil || this.keys.has('KeyJ') || (!!this.cameraPress?.rear && this.pad.down(XB.rs));
  }

  /** Once a frame, after the simulation: where the Lead's follow camera looks. The scene draws from `leadRig`. */
  private stepLeadCamera(dt: number): void {
    const s = this.sim.state;
    if (s.paused) return;
    const p = s.player;
    const hands = this.view === 'field' && !this.modal && !this.padHud && !this.playingMoxie;
    const cfg = this.settings.gamepad;
    const driving = this.drivingCat;
    const cab = driving && this.catView.mode === 'cab';
    const stick = hands && this.controllerActive && (this.leadFollowShown || this.catViewShown === 'cab') ? this.pad.right : ZERO;
    const look = {
      x: clamp(stick.x * cfg.cameraSensitivity * (cfg.invertX ? -1 : 1), -1, 1),
      y: clamp(stick.y * cfg.cameraSensitivity * (cfg.invertY ? -1 : 1), -1, 1),
    };
    const riding = p.mode === 'ski' && !p.hike;
    // At the sticks it is the machine that is followed: where it stands and the way it points, whichever way it is
    // travelling. Backing up, the camera stays behind it and does not come round to the way it is going.
    this.leadRig.step({
      dt,
      reducedMotion: this.settings.reducedMotion,
      pos: driving ? s.cat.pos : p.pos,
      facing: driving ? s.cat.facing : p.facing,
      travel: riding ? 'ride' : p.mode === 'snowmobile' || driving ? 'drive' : 'walk',
      speed: riding ? (p.ride?.speed ?? 0) : undefined,
      look: cab ? ZERO : look,
      rear: hands && this.leadFollowActive && this.leadRear,
      recenter: this.padCameraCenter,
      autoRecenter: cfg.autoRecenter,
      recenterSpeed: cfg.recenterSpeed,
      recenterDelay: cfg.recenterDelay,
    });
    if (!driving) {
      this.cabLook.reset();
      this.catGauge.reset();
      return;
    }
    this.catGauge.step(s);
    this.cabLook.step({
      dt,
      reducedMotion: this.settings.reducedMotion,
      look: cab ? look : null,
      rear: hands && cab && this.leadRear,
      side: catMotion(s)?.yawRate ?? (this.controllerActive ? this.pad.left.x : 0),
    });
  }

  /** The keys held, as a trick stick: up on the screen is up. */
  private trickStickFromKeys(): Vec {
    const v = this.moveVector();
    return { x: v.x, y: -v.y };
  }

  private moveVector(): Vec {
    if (this.inputSource === 'touch') return this.stick;
    const v = { x: 0, y: 0 };
    for (const code of this.keys) {
      const d = MOVE_KEYS[code];
      if (d) {
        v.x += d.x;
        v.y += d.y;
      }
    }
    return v;
  }

  private controlContext(): string {
    return `${this.generation}|${this.title}|${this.view}|${this.sim.state.phase}|${this.sim.state.paused}|${this.overlay}|${!!this.dialog}|${this.padHud}|${this.targeting}|${this.bonusDecision ?? ''}|${this.sim.state.control.owner}`;
  }

  /** Poll exactly once per frame, even on the title screen. All discrete intents use existing App actions. */
  private pollPad(dt: number): void {
    if (!this.padFocused || document.hidden) return;
    const p = this.pad;
    p.poll(browserGamepads(), this.settings.gamepad, dt);
    const previous = this.padForRumble[0];
    if (previous && (p.disconnected || !p.device || p.device.index !== previous.index || p.device.id !== previous.id)) this.clearHaptics();
    this.padForRumble[0] = p.device;
    if (p.disconnected) {
      if (this.controllerActive) {
        this.setInputSource('keyboard');
        this.pad.suppress();
        this.pauseForLostInput();
        this.toast('Controller disconnected', 'warn');
      }
      this.padNotified = false;
    }
    if (p.intentional) {
      this.setInputSource('gamepad');
      this.sound.unlock();
      if (!this.padNotified) {
        this.padNotified = true;
        this.toast('Xbox Controller Connected — Ready to Ride', 'info');
      }
    }
    if (!this.controllerActive) return;
    // A scene is playing: A gets on with it, and does nothing else.
    if ((this.heli?.hd.road?.scene || this.heli?.hd.cat?.scene) && !this.modal && !this.overlay && !this.sim.state.paused && !this.padHud && p.hit(XB.a)) {
      this.heliCommand('skip-scene');
      p.suppress();
      return;
    }
    if (!p.down(XB.a)) this.padDigHeld = false;
    const paused = this.sim.state.paused;
    // Out on the snow with nothing over it: the only place a held D-pad Left changes places, and where B is Moxie's own.
    const afield = this.view === 'field' && !this.modal && !paused && !this.padHud;
    if (!p.down(XB.a) || !afield || this.playingMoxie) this.padPushHeld = false;
    if (!afield) {
      this.switcher.reset();
      this.switchHold = 0;
    }
    const dog = this.playingMoxie;
    if (!afield || dog) this.cameraPress = null;
    if (p.hit(XB.b) && !(dog && afield)) {
      if (!afield || this.targeting || this.padTool || !this.rockSnowmobile()) this.padBack();
      return;
    }
    // A bonus-run decision is made out on the hill with the lifts turning: Menu still stops the clock under it.
    if (p.hit(XB.menu) && !this.menu) {
      this.padHud = false;
      this.togglePause();
      return;
    }
    if (p.hit(XB.view) && !this.modal && !paused) {
      this.padHud = false;
      this.toggleView();
      return;
    }
    // R3 is the camera. Out on the snow as the Lead, a click steps to the next camera, or first puts a turned view
    // back behind them; held, it looks behind, or from above brings the camera down to Third-Person Follow.
    if (p.hit(XB.rs) && !this.modal && !paused && !this.padHud) {
      if (this.view === 'ops') this.setView('field');
      else if (dog) this.toggleDogCamera();
      else this.cameraPress = { at: this.now, held: false, rear: false };
      return;
    }
    const press = this.cameraPress;
    if (press) {
      if (!p.down(XB.rs)) {
        this.cameraPress = null;
        if (!press.held) {
          this.cyclePadCamera();
          return;
        }
      } else if (!press.held && this.now - press.at >= PAD_CAMERA_HOLD) {
        press.held = true;
        if (this.leadFollowActive || this.catView.mode === 'cab') press.rear = true;
        // The snowcat's cameras are its own: holding the stick there never changes the Lead's.
        else if (!this.catCameraOwned && !onTheSnow(this.leadCamera) && this.dogFollowAvailable) this.setLeadCamera('follow');
      }
    }
    if (this.modal || paused || this.padHud) {
      const direction = p.direction(this.now);
      if (p.hit(XB.a)) this.padNavigate?.(XB.a);
      else if (direction !== -1) this.padNavigate?.(direction);
      else if (p.hit(XB.lb)) this.padNavigate?.(this.settings.gamepad.swapBumpers ? XB.rb : XB.lb);
      else if (p.hit(XB.rb)) this.padNavigate?.(this.settings.gamepad.swapBumpers ? XB.lb : XB.rb);
      else if (p.right.y) this.padScroll?.(p.right.y, dt);
      return;
    }
    const bumper = p.hit(XB.lb) ? -1 : p.hit(XB.rb) ? 1 : 0;
    const cycle = this.settings.gamepad.swapBumpers ? -bumper : bumper;
    if (this.view === 'ops') {
      const direction = p.direction(this.now);
      this.padMap?.('move', dt);
      if (p.hit(XB.x)) this.padHud = true;
      else if (p.hit(XB.a)) this.padMap?.('select', dt);
      else if (p.hit(XB.y) && !this.targeting && this.tourTool === null && this.tourMove === null) this.padMap?.('waypoint', dt);
      else if (direction !== -1) this.padMap?.(direction, dt);
      else if (cycle) this.cycleMapTool(cycle);
      return;
    }
    // D-pad Left, held: change places. Its tap has already gone to the guest inspector, which is put back as it was.
    if (p.hit(XB.left)) this.guestBeforeHold = this.selectedGuest;
    const switching = this.switcher.update(p.down(XB.left), dt);
    this.switchHold = this.switcher.progress;
    if (switching) {
      if (!dog) this.selectedGuest = this.guestBeforeHold;
      this.switchCharacter();
      return;
    }
    if (dog) {
      // The sticks, the triggers and the face buttons are hers, read each frame in `driveMoxie`. No patrol tool is on any of them.
      if (cycle) this.toggleDogCamera();
      else if (p.hit(XB.up)) this.overlay = 'commands';
      return;
    }
    if (this.dayOff && p.hit(XB.rb) && this.sim.requestRidePop()) return;
    // In the air, X is the style button: a second set of tricks, picked by the same stick as A's.
    if (p.hit(XB.x) && !this.sim.currentInteraction() && this.sim.requestRideTrick({ x: this.pad.left.x, y: -this.pad.left.y }, true)) return;
    if (this.dayOff && (p.hit(XB.up) || p.hit(XB.x))) this.padHud = true;
    else if (this.heli && p.hit(XB.up)) this.padHud = true;
    else if (cycle && !this.playground && !this.dayOff) this.cycleTool(cycle);
    else if (p.hit(XB.up)) this.overlay = 'commands';
    else if (p.hit(XB.down)) this.slowPace();
    else if (p.hit(XB.left)) this.cycleGuest(-1);
    else if (p.hit(XB.right)) this.cycleGuest(1);
    else if (p.hit(XB.x)) {
      const offered: string | undefined = this.sim.currentInteraction()?.id;
      const { player, snowmobile } = this.sim.state;
      if (offered === 'recover-snowmobile' || (player.mode === 'snowmobile' && snowmobile.motion?.status === 'crashed'))
        this.attempt(this.sim.recoverSnowmobile(), null);
      else if (player.mode === 'snowmobile') return; // Hold X is read at the handlebars, without a tap action.
      // The snowcat stuck or stopped short: X frees it, as it rights the snowmobile.
      else if (offered === 'recover-snowcat') this.interact();
      else this.holdGroup();
    }
    else if (p.hit(XB.y)) this.followMe();
    else if (p.hit(XB.ls)) this.toggleHike();
    else if (p.hit(XB.a)) {
      if (this.padTool && this.sim.state.player.mode !== 'snowmobile') this.usePadTool();
      // In reach of a search, on foot, with no tool picked and nothing else asking for A, A is the Echo Probe.
      else if (probeTakesA(this)) this.useAbility('probe');
      // In the air, A is a trick, picked by the left stick. A rescue or anything else offered still comes first.
      else if (!this.sim.currentInteraction() && this.sim.requestRideTrick({ x: this.pad.left.x, y: -this.pad.left.y })) return;
      // On the Wild Mountain: a hop over a log, the pop at a lip, a skate-hop on open snow.
      else if (!this.sim.currentInteraction() && this.sim.requestRideA({ x: this.pad.left.x, y: -this.pad.left.y })) return;
      else if (!this.sim.currentInteraction() && this.sim.canPropelRide()) this.padPushHeld = true;
      else if (!this.sim.currentInteraction() && this.sim.requestRidePop()) return;
      else {
        this.padDigHeld = this.sim.currentInteraction()?.id === 'dig';
        this.interact();
      }
    }
  }

  /** The keyboard's Esc and the controller's B clear the same targeting and selection states. */
  cancelAction(): boolean {
    if (this.dialog) this.cancelDialog();
    else if (this.overlay === 'help' || this.overlay === 'settings' || this.overlay === 'commands') this.closeOverlay();
    else if (this.targeting) this.cancelTargeting();
    else if (this.sim.cancelLiftQueue()) return true;
    else if (this.tourMove !== null) this.tourMove = null;
    else if (this.tourTool !== null) this.tourTool = null;
    else if (this.tourMarker !== null) this.tourMarker = null;
    else if (this.selection.zone || this.selection.landmark) this.selection = { zone: null, landmark: null };
    else return false;
    return true;
  }

  private padBack(): void {
    if (this.title) {
      this.titleBack?.();
      return;
    }
    if (this.dialog || this.overlay === 'commands' || this.overlay === 'settings' || this.overlay === 'help') this.cancelAction();
    else if (this.overlay === 'stormboard') this.closeOverlay();
    // B on the invitation turns it down and leaves the debrief up. Only the B after that starts the tour again.
    else if (this.sim.state.phase === 'debrief') {
      if (this.bonus?.stage === 'offered') this.declineBonus();
      else this.restart(this.seed);
    }
    else if (this.sim.state.paused) this.togglePause();
    // The group is standing at the top waiting for the call. Backing out of it would leave them there.
    else if (this.bonusDecision) this.toast(this.bonusDecision === 'summit' ? 'The group is waiting on your call: choose a run, or return to Base Lodge' : 'The group is waiting on your call: lead out when you are ready', 'info');
    else if (this.padHud) this.padHud = false;
    else if (dismissPadRideHelp(this)) return;
    else if (this.probePad.dismissTutorial(this)) return;
    else if (this.padTool) this.padTool = null;
    else if (this.cancelAction()) return;
    else if (this.selectedGuest !== null && this.view === 'field') this.selectedGuest = null;
    else if (this.view === 'ops' && this.sim.state.phase !== 'briefing') this.setView('field');
    else this.padHud = true;
  }

  /** A click of R3: a view the right stick has left turned goes back behind the Lead; one already there steps to the next camera. */
  private cyclePadCamera(): void {
    // At the snowcat's sticks a click is always the other camera: the seat, or the view from outside.
    if (this.catCameraOwned) {
      this.cycleCatCamera();
      return;
    }
    if (this.leadFollowShown && this.leadRig.turned) {
      this.padCameraCenter++;
      this.rearUntil = 0;
      this.haptics.sim.input('camera-change');
      return;
    }
    this.cycleLeadCamera();
  }

  private cycleTool(direction: number): void {
    const count = ABILITY_ORDER.length;
    this.toolIndex = this.toolIndex < 0 ? (direction < 0 ? count - 1 : 0) : (this.toolIndex + direction + count) % count;
    this.padTool = ABILITY_ORDER[this.toolIndex];
    this.wakeHud();
  }

  usePadTool(id: AbilityId | null = this.padTool): void {
    this.padTool = null;
    if (!id) return;
    this.useAbility(id);
  }

  private cycleMapTool(direction: number): void {
    if (this.tour && !this.tour.checkEdit() && !this.targeting) {
      const index = this.tourTool ? MARKER_ORDER.indexOf(this.tourTool) : (direction < 0 ? 0 : -1);
      this.tourArm(MARKER_ORDER[(index + direction + MARKER_ORDER.length) % MARKER_ORDER.length]);
    } else if (direction < 0) this.fitResort();
    else this.toggleMapMode();
  }

  cycleGuest(direction: number): void {
    const g = this.sim.state.tour?.guests;
    if (!g?.length) return;
    const index = this.selectedGuest === null ? (direction < 0 ? 0 : -1) : g.findIndex((guest) => guest.id === this.selectedGuest);
    this.selectedGuest = g[(index + direction + g.length) % g.length].id;
    this.wakeHud();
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
  /** A tuck held by hand: Shift on a keyboard (as RT is on a controller, and Shift is Moxie's sprint), or the Tuck button. */
  tuckHeld(): boolean {
    return this.holdTuck || TUCK_KEYS.some((k) => this.keys.has(k));
  }

  releaseHeld(): void {
    this.stick = { x: 0, y: 0 };
    this.holdInteract = false;
    this.holdBrake = false;
    this.holdTuck = false;
    this.holdGas = false;
    this.padGlide = false;
    this.padPushHeld = false;
    this.dogHold.sprint = false;
    for (const hook of this.releaseHooks) hook();
  }

  private setInputSource(source: InputSource): void {
    if (this.inputSource === source) return;
    if (this.controllerActive) this.clearHaptics();
    this.inputSource = source;
    this.touch = source === 'touch';
    this.keys.clear();
    this.releaseHeld();
    if (source !== 'gamepad') {
      this.padHud = false;
      this.padCursor = null;
      this.padTool = null;
      this.padDigHeld = false;
    }
  }

  private pauseForLostInput(): void {
    const s = this.sim.state;
    if (!this.title && s.phase !== 'briefing' && s.phase !== 'debrief') this.sim.setPaused(true);
  }

  suspendInput(pause: boolean): void {
    this.keys.clear();
    this.releaseHeld();
    this.pad.suspend();
    this.clearHaptics();
    this.padDigHeld = false;
    if (pause) this.pauseForLostInput();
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
    this.haptics.event(event, this.sim.state);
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
      case 'day-off-rescue':
        if (event.cue === 'incident') this.sound.play('alarm');
        break;
      case 'landmark':
        this.banner = { text: event.name, until: this.now + 2.6 };
        break;
      case 'moxie-motion':
        // Only while she is played: by herself she makes her own sounds through her own cues.
        // The guest she signals is heard in her bark, which the rules send as her own cue.
        if (this.playingMoxie && event.cue !== 'guest') this.sound.play(({ bound: 'paw', land: 'paw', scent: 'sniff', dive: 'paw', surface: 'paw' } as const)[event.cue]);
        break;
      case 'moxie':
        this.sound.play(({ send: 'whistle', resume: 'bark', recall: 'whistle', clue: 'whine', interest: 'whine', alert: 'bark', bark: 'bark', dig: 'paw-dig', 'no-scent': 'whine', tired: 'whine', ready: 'click' } as const)[event.cue]);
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
        if (event.slideKind !== 'controlled') this.toast(`Avalanche active — ${ZONES[event.zoneId].name}`, 'warn');
        break;
      case 'found':
        this.sound.play('found');
        break;
      case 'ride':
        this.sound.play(event.cue === 'hard-land' || event.cue === 'land' ? 'bump'
          : event.cue === 'bump' || event.cue === 'tumble' ? event.cue : 'click');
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
      case 'titan':
        // Titan Mountain's scenes: the headsets keying up, the harness buckles, the glasses at lunch.
        this.sound.play(event.cue === 'intercom' ? 'radio' : event.cue === 'buckle' ? 'buckle' : 'clink');
        break;
      case 'vehicle':
        if (event.what === 'mount' || event.what === 'cat-called') this.sound.play('engine');
        if (event.what === 'heli-called' || event.what === 'heli-landed' || event.what === 'heli-departed') this.sound.play('rotor');
        break;
      case 'snowcat':
        if (event.cue === 'engine') this.sound.play('engine');
        break;
      case 'snowmobile':
        if (event.cue === 'shovel') this.sound.play('dig');
        else if (event.cue === 'plunge') this.sound.play('plunge');
        else if (event.cue === 'tow-attached') this.sound.play('click');
        else if (event.cue === 'tow-complete') this.sound.play('good');
        break;
      case 'hunt':
        if (event.cue === 'chirp') {
          // Heard as far as a chirp carries from whoever is played, and never a din: the mark by its head is the same
          // news for the eye.
          const state = this.sim.state;
          const ear = this.playingMoxie ? state.moxie.pos : state.player.pos;
          if (dist(ear, event.at) <= CHIRP_EARSHOT && this.now - this.lastChirpSound > 0.22) {
            this.lastChirpSound = this.now;
            this.sound.play('chirp');
          }
        } else if (event.cue === 'frenzy') {
          this.sound.play('chatter');
        }
        break;
      case 'point':
        // A whistle, a shout or a crackle from under the snow is as loud as whoever is played hears it: the sim has
        // already worked that out, Moxie's ears or a person's. The rest is the rescue's own news.
        if (event.cue === 'whistle' || event.cue === 'voice' || event.cue === 'radio') {
          // From a buried car it is the car's own: its horn, a phone ringing in it, shouting and fists on the roof.
          const cars = !!this.heli?.hd.point?.cars;
          this.sound.play(event.cue === 'whistle' ? (cars ? 'car-horn' : 'buried-whistle') : event.cue === 'voice' ? (cars ? 'car-shout' : 'buried-shout') : cars ? 'car-phone' : 'buried-radio', 0.25 + 0.75 * event.strength);
        } else if (event.cue === 'dig') {
          // One shovelful sounds at a time, however many shovels are going.
          if (this.now - this.lastDigSound > 0.55) {
            this.lastDigSound = this.now;
            this.sound.play('dig', 0.7);
          }
        } else if (event.cue === 'spotted' || event.cue === 'found') this.sound.play('found');
        else if (event.cue === 'staged') this.sound.play('click');
        else if (event.cue === 'lift') this.sound.play('rotor');
        else if (event.cue === 'saved' || event.cue === 'all-out') this.sound.play('good');
        else if (event.cue === 'minute') this.sound.play('radio');
        else if (event.cue === 'time') this.sound.play('alarm');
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
    // Played as Moxie, a refusal is felt as well as said: most of them are a tool she has no hands for.
    if (this.playingMoxie) this.haptics.sim.input('control-denied');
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
    if (view !== this.view) {
      this.padHud = false;
      this.releaseHeld();
      this.viewChangedAt = performance.now();
    }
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
    if (mode === 'dimensional' && (this.heli?.hd.region === 'wild' || this.heli?.hd.region === 'titan')) {
      this.toast(`The Dimensional Map is the resort’s. ${this.heli.hd.region === 'titan' ? 'Titan Mountain' : 'The Wild Mountain'} is drawn on its own Classic map.`, 'info');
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
    this.pad.suppress();
    this.padDigHeld = false;
    this.sim.togglePause();
    if (this.sim.state.paused) this.clearHaptics();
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
    if (this.modal || this.sim.state.paused) return;
    this.lastTap = { pos: { x: pos.x, y: pos.y }, serial: (this.lastTap?.serial ?? 0) + 1 };
    // Moxie is run with the stick and the keys. A click on the snow is the Lead's way of walking, and sends nobody.
    if (this.playingMoxie && this.view === 'field' && !secondary) return;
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
    if (this.view === 'ops' && hit.marker !== undefined && this.tourMove === null && this.tourTool === null) {
      this.tourMarker = hit.marker;
      this.selection = { zone: null, landmark: null };
      this.sound.play('click');
      return;
    }
    if (this.view === 'ops' && (!hit.exact || this.tourTool !== null || this.tourMove !== null) && this.tourClick(pos)) return;
    if (this.view === 'ops') {
      this.tourMarker = null;
      if (hit.landmark) this.selectLandmark(hit.landmark);
      else if (hit.zone) this.selectZone(hit.zone);
      else if (hit.targetLabel) {
        this.dialog = {
          title: 'Set waypoint',
          body: `Set a waypoint at ${hit.targetLabel}?`,
          confirm: 'Set waypoint',
          run: () => this.setWaypointAt(pos, hit),
          dismiss: 'Keep looking',
        };
      }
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
      : this.sim.setWaypoint(pos, hit.zone ? ZONES[hit.zone].name : hit.targetLabel ?? 'Map point');
    if (this.attempt(result)) this.toast(`Waypoint set: ${this.sim.state.waypoint?.label}`, 'info');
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
    const avoid = p.mode === 'snowmobile' ? this.sim.blockedSnowmobileEdges() : p.mode === 'snowcat' ? this.sim.blockedSnowcatEdges() : undefined;
    // Let the snowcat use the same bay course as the driver guidance, without snapping a closed bay to another road.
    if (p.mode === 'snowcat' && (catBayFor(target) || dist(target, AID_UNLOAD.center) <= AID_UNLOAD.radius)) {
      if (avoid?.has(AID_UNLOAD.road)) return this.deny('The Base Aid Station road is closed');
      return this.sim.setMoveTarget(AID_UNLOAD.center).ok;
    }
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
    const evacuation = s.player.mode === 'snowcat' && s.patient?.carrier === 'snowcat';
    if (evacuation && this.sim.blockedSnowcatEdges().has(AID_UNLOAD.road)) return 'The Base Aid Station road is closed';
    if (!evacuation && !s.waypoint) return 'Set a waypoint first';
    if (s.phase === 'briefing') return 'Finish the briefing to head out';
    if (s.paused) return 'Paused';
    return null;
  }

  rideToWaypoint(): void {
    if (this.modal || this.leadOnly()) return;
    if (this.tour) {
      this.rideLine();
      return;
    }
    const s = this.sim.state;
    const wp = s.player.mode === 'snowcat' && s.patient?.carrier === 'snowcat'
      ? { pos: AID_UNLOAD.center, label: 'Base Aid Station' } : s.waypoint;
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
  private tourClick(pos: Vec): boolean {
    const tour = this.tour;
    if (!tour || this.sim.state.phase === 'debrief') return false;
    if (this.tourMove !== null) {
      if (this.attempt(tour.moveMarker(this.tourMove, pos))) this.tourMove = null;
      return true;
    }
    if (this.tourTool !== null) {
      this.attempt(tour.placeMarker(this.tourTool, pos));
      return true;
    }
    // On the tilted map a pixel up the screen covers more ground than a pixel across it, so the reach grows with the tilt.
    const hit = tour.markerAt(pos, ((this.touch ? 26 : 16) * (1 + 0.7 * this.camera.tilt)) / Math.max(0.05, this.camera.zoom));
    if (!hit) return false;
    this.tourMarker = hit.id;
    this.selection = { zone: null, landmark: null };
    this.sound.play('click');
    return true;
  }

  /** Arm a marker tool: every tap on the map places one until Done. Pressing the armed tool again puts it away. */
  tourArm(kind: TourMarkerKind | null): void {
    const tour = this.tour;
    if (!tour) return;
    if (kind !== null && this.leadOnly()) return;
    const reason = kind === null ? null : tour.checkEdit();
    if (reason) {
      this.deny(reason);
      return;
    }
    this.tourTool = kind === null || this.tourTool === kind ? null : kind;
    this.tourMove = null;
    if (this.tourTool) {
      this.padHud = false;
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
        if (this.leadOnly()) return;
        const reason = tour.checkMoveMarker(id);
        if (reason) {
          this.deny(reason);
          return;
        }
        this.tourMove = id;
        this.padHud = false;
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
      this.padHud = false;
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
      this.padHud = false;
      this.clearTourTools();
      this.view = 'field';
    }
  }

  holdGroup(): void {
    if (this.heli) {
      // On Moxie's day off there is no group to hold: the same button plants a flag at the rock in reach.
      if (!this.modal && !this.leadOnly() && !this.heli.hd.pointDay) this.heliCommand(this.heli.hd.moxieDay ? 'flag' : 'order', 'hold');
      return;
    }
    const tour = this.tour;
    if (!tour || this.modal || this.leadOnly()) return;
    // A Lead who calls a halt stops too: the group gathers where the Lead is standing, not where the line would have taken them.
    if (this.attempt(tour.hold(), null) && this.riding) this.stopTravel();
  }

  followMe(): void {
    if (this.heli) {
      // On Moxie's day off, and in the bonus round after a rescue: send her after the squirrel the Lead can see.
      const bonus = !!this.heli.hd.hunt?.bonus;
      if (!this.modal && !this.leadOnly() && (bonus || !this.heli.hd.pointDay)) this.heliCommand(this.heli.hd.moxieDay || bonus ? 'send-moxie' : 'order', 'follow');
      return;
    }
    const tour = this.tour;
    if (!tour || this.modal || this.leadOnly()) return;
    this.attempt(tour.follow(), null);
  }

  slowPace(): void {
    if (this.heli) {
      if (!this.modal && !this.leadOnly() && !this.heli.hd.moxieDay && !this.heli.hd.pointDay) this.heliCommand('order', 'slow');
      return;
    }
    const tour = this.tour;
    if (!tour?.paceControl || this.modal || this.leadOnly()) return;
    this.attempt(tour.slow(), null);
  }

  /** Hold at the top: the group stays where it is and the Lead goes back to the map to work the sector the line crosses. */
  holdAtTop(): void {
    const tour = this.tour;
    if (!tour || this.modal || this.sim.state.phase !== 'muster' || this.leadOnly()) return;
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
    if (!tour || this.modal || this.leadOnly()) return;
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

  expertExit(): void {
    const tour = this.tour;
    if (!tour || this.modal) return;
    this.attempt(tour.takeExpertExit(), null);
  }

  // --- bonus run -------------------------------------------------------------

  /**
   * Bonus run: where the Lead walks the group next. The loading station of the lift they are transferring by; or,
   * while that lift is shut, the place to take them back to. Null once the lift crew has the group.
   */
  bonusWaypoint(): { pos: Vec; name: string; liftId: LiftId; retreat: boolean } | null {
    const bonus = this.bonus;
    const pos = this.sim.state.phase === 'tour' && bonus?.stage === 'transfer' && bonus.liftId ? this.tour?.bonusTarget() ?? null : null;
    if (!bonus?.liftId || !pos) return null;
    const lift = LIFTS[bonus.liftId];
    const retreat = dist(pos, lift.base) > 1;
    return { pos: { ...pos }, name: retreat ? (bonus.liftId === 'summit-express' ? 'Base Lodge' : 'Summit Station') : `${lift.name} loading`, liftId: bonus.liftId, retreat };
  }

  /** Take Another Run, on the debrief: the tour goes on from Base Lodge, on foot, toward Summit Express. */
  acceptBonus(): void {
    const tour = this.tour;
    if (!tour || this.title || this.dialog || this.overlay) return;
    if (!this.attempt(tour.acceptBonus(), null)) return;
    this.padHud = false;
    this.padTool = null;
    this.clearTourTools();
    this.selection = { zone: null, landmark: null };
    this.targeting = null;
    this.route = [];
    this.riding = false;
    this.view = 'field';
  }

  /** Finish Tour, on the debrief: the invitation goes and the debrief stays exactly as it was. */
  declineBonus(): void {
    const tour = this.tour;
    if (!tour || this.title || this.dialog || this.overlay) return;
    this.attempt(tour.declineBonus());
  }

  /** At Summit Station: one of the three runs. A tow means another transfer; the Summit Descent leads straight out. */
  chooseBonusRoute(id: LiftId): void {
    const tour = this.tour;
    if (!tour || this.menu || this.bonusDecision !== 'summit') return;
    if (this.attempt(tour.chooseBonusRoute(id), null)) this.enterBonusField();
  }

  /** At the top of a tow: lead the group out on the run that was chosen. */
  leadBonusOut(): void {
    const tour = this.tour;
    if (!tour || this.menu) return;
    if (this.attempt(tour.leadBonusOut(), null)) this.enterBonusField();
  }

  /**
   * Call the bonus run off. From Summit Station that is the Summit Descent home with the whole group; before the
   * chair it ends at the Base Lodge plaza. Anywhere else the simulation says what has to happen first.
   */
  cancelBonus(): void {
    const tour = this.tour;
    if (!tour || this.menu || !this.bonus) return;
    const reason = tour.checkCancelBonus();
    if (reason) {
      this.deny(reason);
      return;
    }
    // Asked for from the pause sheet: the call is made on the hill, so the clock starts again with it.
    if (this.sim.state.paused) this.sim.setPaused(false);
    if (!this.attempt(tour.cancelBonus(), null)) return;
    // From the top it is a descent to lead, and the whistle says so. At the plaza the debrief comes straight back.
    if (this.bonus?.stage === 'descent') this.enterBonusField();
    else this.sound.play('click');
  }

  private enterBonusField(): void {
    this.padHud = false;
    this.clearTourTools();
    this.stopTravel();
    this.view = 'field';
  }

  /** The marked points still ahead of the Lead, as far as the next place the group gathers. */
  private lineAhead(): Vec[] {
    const t = this.sim.state.tour;
    if (!t) return [];
    // Before the bonus descent there is no marked line to ride: only the walk to the loading station.
    if (this.bonusBusy) {
      const next = this.bonusWaypoint();
      return next ? [next.pos] : [];
    }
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
    if (this.bonusBusy && !this.bonusWaypoint()) {
      const lift = findLiftRider(s.lifts, 'lead');
      return lift ? `You are ${lift.passenger ? 'on' : 'in line for'} ${LIFTS[lift.id].name}` : this.bonusDecision ? 'The group is waiting on your call' : 'Wait here for the group';
    }
    if (this.lineAhead().length === 0) return 'You are at the end of the marked line';
    return null;
  }

  /** Bonus run, between the invitation and the descent: the transfer by lift and the decisions at the top. */
  private get bonusBusy(): boolean {
    const stage = this.sim.state.phase === 'tour' ? this.bonus?.stage : null;
    return stage === 'transfer' || stage === 'summit' || stage === 'tow-top';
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
    if (this.modal || this.playground || this.leadOnly()) return;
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
    if (this.modal || this.playground || this.dayOff || this.leadOnly()) return;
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
        if (this.controllerActive) {
          this.padHud = false;
          if (this.view === 'field') this.setView('ops');
          this.toast('Aim on the map and press A to send Moxie', 'info');
        }
        else if (!this.touch) this.toast('Click where Moxie should search. She works a pattern around that point', 'info');
        this.sound.play('click');
        return;
      }
      case 'moxie-recall':
        this.targeting = null;
        this.attempt(this.sim.recallMoxie(), null);
        return;
      case 'probe': {
        const result = this.sim.ping();
        this.attempt(result, null);
        // On a controller a refused ping is also shown on the probe's card and felt as the knock of a refused press.
        if (!result.ok && this.controllerActive) {
          this.probePad.refuse(this, result.reason);
          this.haptics.sim.input('control-denied');
        }
        return;
      }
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
        this.padHud = false;
        if (this.controllerActive) this.toast('Ridge Cannon: select a preset zone with A', 'info');
        else if (!this.touch) this.toast('Ridge Cannon: pick a preset zone on the map', 'info');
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
    if (this.dayOff && action !== 'mark' && action !== 'waypoint') return;
    // Marking a sector and setting a waypoint are the map's, whoever is being played. The rest is patrol work.
    if (action !== 'mark' && action !== 'waypoint' && this.leadOnly()) return;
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
      this.padHud = false;
      this.view = 'field';
      this.selection = { zone: null, landmark: null };
    }
  }

  reportTerrainSet(): void {
    if (this.leadOnly()) return;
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
      this.padFocused = false;
      this.suspendInput(this.controllerActive);
    });
    window.addEventListener('focus', () => { this.padFocused = true; });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.suspendInput(this.controllerActive);
    });
  }

  /** Follow the input in use: a finger brings up the touch controls, a mouse button or a game key puts them away. */
  private bindPointers(): void {
    window.addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'mouse') {
          // Not right after a touch: some browsers follow a tap with a mouse event of their own.
          if (this.now - this.lastTouchAt > 0.8) this.setInputSource('keyboard');
        } else {
          this.lastTouchAt = this.now;
          this.setInputSource('touch');
        }
      },
      true,
    );
    window.addEventListener('pointermove', (e) => {
      if (!this.controllerActive || e.pointerType !== 'mouse') {
        this.mouseStart = null;
        return;
      }
      this.mouseStart ??= { x: e.clientX, y: e.clientY };
      if (Math.hypot(e.clientX - this.mouseStart.x, e.clientY - this.mouseStart.y) > 8) this.setInputSource('keyboard');
    }, { passive: true });
    window.addEventListener('wheel', () => this.setInputSource('keyboard'), { passive: true });
    // A rotated phone moves every control out from under the thumbs.
    window.addEventListener('orientationchange', () => this.releaseHeld());
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!e.repeat && (e.key.length === 1 || /^(Arrow|Numpad|Escape|Enter|Tab|Space|Page)/.test(e.code))) this.setInputSource('keyboard');
    // On the opening screen the keys belong to the page: Enter and Space press Start Patrol, and no game key does anything.
    if (this.title) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
    this.sound.unlock();

    if ((this.heli?.hd.road?.scene || this.heli?.hd.cat?.scene) && !this.modal && !this.overlay && (e.code === 'Enter' || e.code === 'KeyE')) {
      e.preventDefault();
      if (!e.repeat) this.heliCommand('skip-scene');
      return;
    }
    if (e.code === 'Tab' && !e.shiftKey && this.tabSwitches()) {
      e.preventDefault();
      if (!e.repeat) this.switchCharacter();
      return;
    }
    if (MOVE_KEYS[e.code] || e.code === BRAKE_KEY) {
      e.preventDefault();
      if (!e.repeat || this.keys.has(e.code)) this.keys.add(e.code);
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) this.togglePause();
      return;
    }
    if (e.code === 'Escape') {
      if (this.cancelAction() || e.repeat) return;
      // Nothing to back out of. For Moxie it is her own cancel; otherwise it hands the keys back from a HUD button to the game.
      if (this.dogDriving) this.dogAction('cancel');
      else if (this.view === 'field' && !this.modal && this.focusParked()) (document.activeElement as HTMLElement).blur();
      return;
    }
    if (e.code === 'Enter' && this.dialog && !(target && target.tagName === 'BUTTON')) {
      e.preventDefault();
      this.confirmDialog();
      return;
    }
    if (e.repeat) return;
    if (e.code === 'KeyM') {
      this.toggleView();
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
    if (e.code === 'KeyH' || (e.code === 'Slash' && e.shiftKey)) {
      if (this.overlay === null) this.overlay = 'help';
      else if (this.overlay === 'help') this.overlay = null;
      return;
    }
    if (this.sim.state.paused) return;
    if (this.playingMoxie) {
      // Page Up and Page Down tip her camera: they do not scroll the page under it.
      if (e.code === 'PageUp' || e.code === 'PageDown') e.preventDefault();
      this.dogKey(e.code);
      return;
    }
    if (this.view === 'field' && !this.modal && this.sim.state.player.mode === 'snowmobile') {
      if (e.code === 'KeyZ') {
        this.rockSnowmobile();
        return;
      }
      if (e.code === 'KeyX') {
        this.keys.add(e.code);
        return;
      }
    }
    // O: goggles up or down, whoever is being played, for the Lead's own.
    if (e.code === 'KeyO' && !this.modal && !this.title) {
      this.flipGoggles();
      return;
    }
    if (e.code === 'KeyK' && this.view === 'field' && !this.modal) {
      this.toggleLeadView();
      return;
    }
    if (e.code === 'KeyC' && this.view === 'field' && !this.modal) {
      this.cycleLeadCamera();
      return;
    }
    if (e.code === 'KeyJ') {
      // Held, the look behind lasts as long as the key: `leadRear` reads it. A tap is long enough to see something.
      if (this.view === 'field' && !this.modal) this.keys.add(e.code);
      this.glanceLead(REAR_TAP);
      return;
    }
    if (e.code === 'KeyZ' && this.view === 'field' && !this.modal && this.sim.state.player.mode === 'ski') {
      this.keys.add(e.code);
      return;
    }
    if (e.code === 'KeyX' && this.view === 'field' && !this.modal && (this.sim.requestRideTrick(this.trickStickFromKeys()) || this.sim.requestRideA(this.trickStickFromKeys()) || this.sim.requestRidePop())) return;
    if (e.code === 'KeyV' && this.view === 'field' && !this.modal && this.sim.requestRideTrick(this.trickStickFromKeys(), true)) return;
    if (e.code === 'KeyE') {
      this.keys.add(e.code);
      this.interact();
      return;
    }
    if (e.code === 'KeyG') {
      this.rideToWaypoint();
      return;
    }
    // C is the camera, everywhere. The gear swap it used to be is on N.
    if (e.code === 'KeyN' && (this.playground || this.tour || this.dayOff) && !this.modal) {
      this.setGear(this.sim.state.player.gear === 'ski' ? 'board' : 'ski');
      return;
    }
    if (e.code === 'KeyV' && (this.playground || this.tour || this.dayOff)) {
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
    const digit = /^(Digit|Numpad)([1-8])$/.exec(e.code);
    if (digit && this.playground) {
      this.goStation(STATIONS[Number(digit[2]) - 1].id);
      return;
    }
    if (digit) this.useAbility(ABILITY_ORDER[Number(digit[2]) - 1]);
  }

  /** The keyboard focus is resting on a control: the player is working the HUD with Tab, not the mountain. */
  private focusParked(): boolean {
    const active = document.activeElement;
    return active instanceof HTMLElement && active !== document.body && active.matches('button, a[href], input, select, textarea, summary, [tabindex]');
  }

  /**
   * Whether Tab changes places just now, or is left to the browser to move the focus. It changes places out on the
   * mountain in the field view with nothing over it. On the map, in a menu, at the briefing, and wherever the focus
   * is already on a HUD control, it is the browser's as it always was; Shift+Tab is the browser's everywhere.
   */
  private tabSwitches(): boolean {
    const s = this.sim.state;
    if (this.view !== 'field' || this.modal || s.paused || this.playground) return false;
    if (s.phase === 'briefing' || s.phase === 'debrief') return false;
    return !this.focusParked();
  }

  /** A key pressed while Moxie is played. Held keys are read each frame; the rest are hers alone or refused. */
  private dogKey(code: string): void {
    if (DOG_HELD_KEYS.has(code)) {
      this.keys.add(code);
      return;
    }
    if (this.modal) return;
    if (code === 'KeyV') this.toggleDogCamera();
    else if (code === 'KeyG' || code === 'KeyR' || code === 'KeyT' || code === 'KeyY' || /^(Digit|Numpad)[1-8]$/.test(code)) this.leadOnly();
  }
}
