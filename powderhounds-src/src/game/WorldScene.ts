// One scene draws the one world. The field view and the operations map are the
// same scene with the camera in a different place: every landmark, zone,
// marker and debris field is a single object at a single world position.

import Phaser from 'phaser';
import type { App, MapPadAction } from '../app/app';
import { mapTarget, mapTargets } from '../app/gamepad-map';
import type { MapTarget } from '../app/gamepad-map';
import type { PointerKind } from '../app/gestures';
import { SurfaceGestures } from '../app/gestures';
import type { Vec } from '../sim/geometry';
import { AID_UNLOAD, EVAC } from '../sim/evacuation';
import { CAT_HULL } from '../sim/snowcat-ground';
import { approach, clamp, dist, normalize, pointAlong, pointInPolygon, polygonBounds, polylineLength, sub } from '../sim/geometry';
import { leanWithLook, LookRig, onTheSnow, TACTICAL_ZOOM, tourAlerting, type SnowcatCameraMode } from '../app/camera';
import { catMotion } from '../app/cat-drive';
import { droneAirborne } from '../sim/drone';
import { findLiftRider, liftAccepting, liftPosition, liftStatusWord, LIFTS, unloadPosition } from '../sim/lifts';
import type { LiftDefinition, LiftId, LiftOperation, LiftPassenger, LiftRider } from '../sim/lifts';
import { snowParticleCount } from '../sim/weather';
import { titanAir, type TitanAir } from '../sim/titan-air';
import { TUNING } from '../sim/mission';
import type { EdgeKind, LandmarkId, ManagedZoneId, ZoneId } from '../sim/resort';
import { slopeAt } from '../sim/relief';
import { BUILDINGS, DRONE_PAD, EDGES, LANDMARKS, LIFT, LIFT_TOWERS, MANAGED_ZONE_IDS, NODES, ROCKS, WORLD, ZONES, gullyFloor, zoneAt } from '../sim/resort';
import { stream } from '../sim/rng';
import { GUEST_COUNT } from '../sim/guests';
import { OBSTACLE, nearestObstacle, obstaclesIn } from '../sim/obstacles';
import { headingVec, RIDE } from '../sim/riding';
import { MOXIE } from '../sim/search';
import type { Surface } from '../sim/snow';
import { SNOW } from '../sim/snow';
import { TIMBERLINE, timberlineShut } from '../sim/timberline';
import type { DogGait } from '../sim/control';
import type { HeliDropState } from '../sim/heli-drop';
import type { MissionState, Phase, RiderKind, SimEvent, TourState, ZoneStatus } from '../sim/types';
import type { Frame } from './art/atlas';
import { CHIP, SUPERSAMPLE, buildAtlas } from './art/atlas';
import { BACKDROP_INK, BACKDROP_TEXEL, OVERVIEW_PAD, OVERVIEW_TEXEL, TEXEL, paintGround } from './art/ground';
import { treeFrame } from './art/species';
import { WildView } from './wild-view';
import { TITAN_VIEW } from './titan-view';
import { ValleyView } from './valley-view';
import { RIVER_VIEW } from './river-view';
import { courseOf, isRoadRegion, onRescueGround } from '../sim/road-course';
import { VALLEY } from '../sim/valley-road';
import type { RegionId } from '../sim/region';
import { HuntView, SOLID_SQUIRRELS, SQUIRREL_FOLLOW } from './hunt-view';
import { PointView, drawPointGround, type PointSolid } from './point-view';
import { flagFigure } from './chase/rescue-figures';
import { DEPTH, drawnOnTop } from './depth';
import { LANDING_ZONE_IDS, LANDING_ZONES, WILD, WILD_PLAY, WILD_ROUTES } from '../sim/wild-mountain';
import { APRES_FURNITURE, TITAN, TITAN_APRES, TITAN_LINES, TITAN_PADS, TITAN_PLAY, apresDeckTop } from '../sim/titan-mountain';
import { TITAN_BOARD, titanBoarding, titanDoorOpen, titanOrbit, titanSceneShot } from '../sim/titan-day';
import { boardShot, boardStepHeight, craftFrame, craftPoint, lunchShot, revealShot, type CraftFrame, type TitanShot } from './chase/titan-shot';
import { CRAFT } from '../sim/craft';
import { titanProp, type TitanProp } from './chase/titan-props';
import { AIRCRAFT_CABIN, cabinSeat, underRotor, type TurningRotor } from './chase/aircraft';
import { rotorHeard } from '../app/heli-sound';
import { smoothstep } from './art/noise';
import { PAL, hex } from './art/palette';
import { closed, hatchPolygon, samplePath, smoothPath } from './art/paths';
import { buildScenery } from './art/scenery';
import { RESORT_BOUNDS, SURROUND } from './art/terrain';
import { ChaseBuilder, SHEET, chaseCamera, earTurn, strokes, wrap } from './chase';
import { DogActing, type DogAct } from './characters/dog-acting';
import { EYES, SteadyEyes, blendAngle, easeLook, eyeShot, type EyeShot, type EyesOf } from './chase/eyes';
import { GOGGLE_SCAN, goggleMarks, type GoggleMark } from './chase/goggle-marks';
import { dogSense, type SenseMark } from './chase/dog-sense';
import { bareEyes, bareEyesLook, drawBareEyes, drawDogEyes, drawGoggles, drawTips, easeBareEyes, type LensFrame, type Projected } from './chase/goggle-view';
import { activeTerrain } from '../sim/region';
import { NATURAL_FEATURES, type NaturalFeature } from '../sim/natural-features';
import { cliffsHere } from '../sim/wild-hazards';
import { CLEAN_IMPACT, forecastFlight } from '../sim/heli-freeride';
import { TITAN_FINISH, titanWellsNear } from '../sim/titan-mountain';
import { TITAN_DAY } from '../sim/titan-day';
import { kmh } from '../sim/units';
import { HeliShot } from './chase/heli-shot';
import { LiftShot } from './chase/lift-shot';
import { CAB_LAMP_REACH, lampFor, lensGlare, nightDaylight, rescueDaylight, rescueSight, rescueSnow, rescueVeil, catBlow, catSnow, catVeil, tomasDaylight, type Daylight } from './chase/daylight';
import { darkAt, hazardGlow } from '../sim/night-road';
import { cabinShot, catShot, isCabinScene, SAW_SHOT, sawShot, sawShotEye, inFallenBoughs, type CatShot } from './chase/cat-shot';
import { SAW_FOOT, sawStand, windfallFrame, windfallPoint, type CatNightState } from '../sim/snowcat-night';
import { drawCatGround } from './point-view';
import { RIVER_ROAD, nearRoof, riverCutAt, riverHeight, underRoof } from '../sim/river-road';
import { FlightEase } from './chase/flight-ease';
import { FigureBatch } from './chase/rider-mesh';
import { squirrelMesh } from './chase/squirrel-mesh';
import { drawnCraft } from '../sim/heli-drop';
import { POINT } from '../sim/point-rescue';
import type { Chase, ChaseFrame, ChaseRegion, ChaseStats, DrawnLayer } from './chase';
import { groupAwareness, groupFrame, groupRiders, type NearbyRider } from './chase/group';
import { SKI_SPEED_SNOW, SpeedSnow } from './speed-snow';
import { KICKED, PLUME, plumeRates } from './powder-plume';
import { ReplayTape, clipAt, pickShot, sampleAt, shotFrame, type HeroShot, type ReplaySample, type ShotWorld } from './replay';
import { tumblePose, type LeadTumble } from '../sim/replay-rules';
import type { RideState } from '../sim/riding';
import { stepDogRide } from './chase/dog-ride';
import { SNOWMOBILE_MODE } from '../sim/snowmobile';
import { snowmobileHitch, snowmobileRack, snowmobileTowEye, type SnowmobilePose } from './chase/snowmobile';
import { towStrap } from '../sim/snowmobile-recovery';
import { leadSnowmobileLoad } from './chase/snowmobile-visuals';
import { CABIN_FIGURE, SNOWCAT, cabinCast, snowcatPoint, wiperSweep, type SnowcatPose } from './chase/snowcat';
import type { MapMachines } from './terrain3d/vehicles';
import { SURFACE_POWDER, VehiclePoser, medevacCeiling, type VehiclePoses } from './vehicle-poses';
import { lensView, setLensLight } from './characters/appearance';
import { CharacterAtlas } from './characters/atlas';
import { CHARACTER_ATLAS } from './characters/manifest';
import { dogTrickProgress } from '../sim/dog-tricks';
import { dogPose, guestLean, guestRidingPose, ridingPose, useMapActors } from './characters/pose';
import { TWEAK_TURN, airGather, airPitch, pushContact, pushLands, rideMotion, trickPose } from './characters/ride-motion';
import type { RiderLook, RiderMotionFit, RiderPose } from './characters/rider-art';
import { riderJoints } from './characters/rider-art';
import { directionAngle, directionIndex } from './characters/pose';
import { CHAIR_ART, CHAIR_SEAT, anchorForSeat, boardBlend, chairFrame, gearPlace, chairPlace, chairRiders, chairWidth, pelvisPlace, seatedArt, unloadBlend, type SeatedArt } from './chair-seat';
import { FIGURE, figureSize, roadDogScale } from './figure-scale';
import type { LabelSpec, PlacedLabel, Rect } from './labels';
import { layoutLabels } from './labels';
import type { Prop } from '../sim/scenery';
import type { Terrain, TerrainProbe } from './terrain3d';
import { createTerrain, probeTerrain } from './terrain3d';
import { TOW_LINES, TowLifts, towHeading, towNear } from './tow-lifts';
import type { Box } from './terrain3d/projection';
import type { WarpState } from './terrain3d/warp-graphics';
import { WarpGraphics } from './terrain3d/warp-graphics';
import { navView } from '../app/cat-nav';
import { drawNavOverlay } from './nav-overlay';
import { TrailSigns } from './trail-signs';

/**
 * The flurry the helicopter flies through between the mountains: it starts `from` units short of the crossing and is
 * a whiteout by `white`, then clears over `clear` seconds on the far side.
 */
const FLURRY = { from: 620, white: 60, clear: 2.2, flakes: 90, rush: 1.9, veil: '#f3f7fd' } as const;
/** A flag by a rock on Moxie's day off, in the follow camera: world units to one of the figure's own, and the way its pennant streams. */
const ROCK_FLAG = { size: 0.85, yaw: 0.45 } as const;
const CABLE_HEIGHT = 166;
/**
 * A chair on the Summit Express. The cable going up runs this far to the left of the lift line as the field view
 * draws it. Where riders sit on it, and which way they face, is `chair-seat.ts`'s to say.
 */
const CHAIR = { cable: 27 } as const;
/** The Summit Express chair's own frame: up its line. */
const CHAIR_FRAME = chairFrame(LIFTS['summit-express']);
/** How a tow's name reads on the map while it is not taking riders. */
const TOW_TINT: Record<LiftOperation['status'], string> = {
  ready: '#d9f3ee',
  running: '#d9f3ee',
  closing: '#ffe8b8',
  suspended: '#ffe8b8',
  closed: '#ffd9da',
  'out-of-service': '#d5dbe6',
};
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
  desktop: { spacing: 8, points: 150, life: 8, spray: 240, perBite: 5, ruts: 720, prints: 30 },
  touch: { spacing: 12, points: 56, life: 5, spray: 64, perBite: 2, ruts: 220, prints: 12 },
} as const;
/** Trees in front of the player thin out: how far to each side and below the player they are looked for, their drawn half-width and height at scale 1, how thin they go and how fast. */
const COVER = { reach: 46, below: 150, half: 20, tall: 104, thin: 0.72, rate: 5 } as const;
/** Old tracks stay on the snow as faint ruts for this long, in seconds, and are redrawn this often. */
const RUTS = { life: 150, every: 0.5, alpha: 0.3 } as const;
/**
 * The field camera on a rider. It looks ahead along a blend of the way they are going, the fall line under them and
 * the marked line in front of them, so the snow they are about to ride is on screen whichever way downhill points,
 * and pulls back a little with speed and on steep pitches. Everything eases: nothing jumps.
 */
const CINEMA = {
  /** Look ahead by up to this share of the half-playfield, at `fullSpeed` or more. The Lead rides that far back from the middle. */
  ahead: 0.46,
  fullSpeed: 105,
  /** What the look is made of. The heading counts in proportion to speed, the fall line to the pitch, the marked line always. */
  heading: 0.5,
  fall: 0.28,
  line: 0.42,
  /** How far along the marked line the camera reads the way it bends: a turn, a traverse, a switchback. */
  lineReach: 340,
  /** Standing at the top of something, or walking, the camera still shows this much of the way on. */
  rest: 0.32,
  /** The group lean gives way to the look ahead by this share at full speed. */
  yield: 0.6,
  /** Pull back by up to this share at full speed, and this much more on the steepest pitches. */
  zoomOut: 0.14,
  steepOut: 0.05,
  /** How quickly the look and the zoom follow, per second. Low, so nothing jumps: not through a hard turn, not at a new leg of the line. */
  lookRate: 2.1,
  zoomRate: 1.3,
  /** How quickly the view settles into the playfield when a ride starts or ends, per second. */
  frameRate: 2.6,
} as const;
/** Frame time is watched so the snow thins out before the frame rate does. */
const QUALITY = { slowMs: 22, fastMs: 17.4, floor: 0.35, fall: 0.5, rise: 0.12 } as const;
/**
 * Spindrift across Hourglass Gully on the tour that goes there: wind-blown snow coming off the west wall.
 * A small fixed pool, smaller on a touchscreen, and none at all with reduced motion.
 */
const DRIFT = { desktop: 16, touch: 7, tint: 0x8aa2da, alpha: 0.9, reach: 1.15 } as const;
const GULLY_BOUNDS = polygonBounds(ZONES.hourglass.polygon);
/** How far Moxie wades between the puffs she kicks up in deep snow. */
const MOXIE_WADE = 26;
/** Her prints in soft snow: one every `stride` metres, each fading over `life` seconds. */
const MOXIE_PRINTS = { stride: 13, life: 7, side: 2.3 } as const;
/**
 * How wide one of her paw marks lies on the snow in the Follow view, in world units: a paw of the dog as she is drawn
 * there (dog.ts, at FIGURE.follow x FIGURE.dog), not the mark the elevated view enlarges to read from above.
 */
const PAW_FOLLOW = 1.7;
/** Half the gap between a skier's two skis, in metres. */
const SKI_STANCE = 4.6;
/** How high the Lead's hips stand above their feet in the follow camera, at a figure scale of 1: what a tumble turns them about. */
const LEAD_HIPS = 16;

/** `v` turned by `a` radians: a figure spun on the spot. */
function spun(v: Vec, a: number): Vec {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: v.x * c - v.y * s, y: v.x * s + v.y * c };
}
/** A tree a rider brushes past shivers for this long, in seconds. */
const SHIVER = 0.7;

type Img = Phaser.GameObjects.Image;

/** One point of a rider's track: where they were, which way is their right, and how hard they were on the edge. */
/** Who a Titan Mountain scene draws seated or lying where it puts them, and what is in their hands or on the table. */
interface TitanCast {
  /** The people's size, as the Lead is drawn on the snow, and the props' (in the figures' units). */
  size: number;
  prop: number;
  /** Each at their hips: 'aboard' on the aircraft's bench, three across, and 'seated' on a chair. */
  seats: { look: RiderLook; x: number; y: number; z: number; facing: number; harness: boolean; pose: 'seated' | 'aboard' }[];
  dog: { x: number; y: number; z: number; heading: number; gait: DogGait; shadow: number } | null;
  props: { kind: TitanProp; x: number; y: number; z: number; yaw: number }[];
}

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
  /** The snow it was laid in, and how hard the rider was skidding. */
  surface: Surface;
  skid: number;
}

/** What a rider is doing on the snow this frame, whoever decided it: the Lead's ride or a guest's carve. */
interface Pose {
  id: number;
  pos: Vec;
  facing: Vec;
  kind: RiderKind;
  /** -1..1, positive toward the rider's right. */
  lean: number;
  /** 0..1: how hard the edge is working. */
  intensity: number;
  /** 0..1: how hard the rider is skidding to a stop. */
  braking: number;
  speed: number;
  surface: Surface;
  edge: number;
  /** 0..1: how much of a snowplough a careful skier holds. */
  wedge: number;
}

/** A stretch of old track left on the snow after the fresh one has faded. */
interface Rut {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  board: boolean;
  born: number;
}

/** Something hung from the chairlift's rope, and where (see `chair-seat.ts` for the chair's own frame). */
interface Hung {
  /** Which rope: -1 going up, 1 coming back. */
  side: number;
  /** The picture's own offset across the screen from its anchor; and how far below the grip its anchor hangs. */
  dx: number;
  drop: number;
  /** In the chair's frame: up the line and along the bench, in world units. */
  along: number;
  across: number;
  /** The grip's place up the lift line (map y), for an object not drawn at the grip itself. */
  y?: number;
}

/** A rider's chair on the Summit Express, as `seatRider` draws it. */
interface ChairRide {
  over: Vec;
  slot: number;
  capacity: number;
  first: boolean;
  elapsed: number;
  duration: number;
  returning?: boolean;
  /** Where the network will let them off: null for a rider it does not carry. */
  unloadAt: Vec | null;
}

/** The Lead as the picture drew them one frame: what a replay poses them from again. */
interface LeadFrame {
  pos: Vec;
  facing: Vec;
  gear: MissionState['player']['gear'];
  ride: RideState;
  tumble: LeadTumble | null;
}

interface RiderView {
  body: Img;
  chair: Img;
  shadow: Img;
  /** The board, or one ski; and the other ski. */
  gear: Img;
  gear2: Img;
  /** Where the rider was last frame and how fast that makes them, for riders whose speed the rules do not publish. */
  last: Vec | null;
  speed: number;
  /** Part of a puff of snow owed to the plume. */
  owed: number;
  /** Puffs owed to the wake of a straight run in soft snow (see PLUME.wake). */
  wake?: number;
  /** Which way the skis or the board are thrown in a skidded stop. */
  skid: number;
  /** The tree last brushed, so it shivers once. */
  brushed: number | null;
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
  /** How quickly it slows, how much it swells, and how strongly it shows. */
  drag: number;
  grow: number;
  alpha: number;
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
  practice: [],
  'day-off': ['summit-station', 'base-lodge'],
  'heli-drop': [],
};

/** Trail names worth printing on the overview; the rest appear on zoom. */
const MAIN_TRAILS: readonly string[] = ['Cache Road', 'Homeward', 'High Traverse'];

/** Route markers that stand on a named place do not need the name twice. */
const LANDMARK_NAMES = new Set<string>(Object.values(LANDMARKS).map((l) => l.name));

const inWorld = (p: Vec): boolean => p.x >= 0 && p.x <= WORLD.width && p.y >= 0 && p.y <= WORLD.height;

/**
 * The Dimensional Map. How fast the map turns between its two views, how much taller a standing thing is drawn
 * there (the terrain renderer's own number for its trees and towers), and how soon the painted top-down ground
 * gives way to the terrain as the turn begins. `sheet` is the height of a folded sheet's one row on an upright screen.
 */
const TILT = { rate: 2.4, stand: 1.12, fade: 0.3, sheet: 82 } as const;
const EVERYWHERE = { x: -1e6, y: -1e6, right: 1e6, bottom: 1e6 } as const;
/**
 * Moxie's follow camera. `swoop` is the seconds the camera takes to come down behind her from the field view, and
 * `handover` the share of that flight by which its picture has fully replaced the field view's. `flakes` is how many
 * flakes fill the air round a ground-level camera for each one the top-down view lays over the screen, and `sprites`
 * how far from her, in world units, the scene's figures are still stood up.
 */
// A moment with no clean shot (a trunk at the lens) dims the follow picture rather than cutting it: `dim` a second.
// Only a shot lost for `blockedFor` sends the camera up to come back down, so riding through timber stays in 3D.
/**
 * The people built solid in the follow camera: the `max` nearest the camera within `range` of whoever it is following
 * (`maxLow` and `rangeLow` on low detail), with their stitching and patches when nearer the camera than `trim`.
 */
const FIGURES = { range: 700, rangeLow: 320, max: 10, maxLow: 5, trim: 300 } as const;
/** Under the tunnel's roof: how far the Lead's camera is brought down from its usual pitch, to be inside with the sled. */
const TUNNEL_SHOT = { pitch: 0.36, closer: 0.4 } as const;
const CHASE = { swoop: 0.9, handover: 0.34, flakes: 9, sprites: 1700, blockedFor: 1.2, clearFor: 0.35, reopen: 8, dim: 1.6 } as const;
/**
 * The snowcat as the camera outside it needs it: the sphere that holds all of it, which the camera stays out of, and
 * the smaller one the picture is fitted round. The cab and the deck fill the frame; the blade's ends may run out of it.
 */
const CAT_SHOT = { ...SNOWCAT.bound, frame: 104 } as const;

const EMPTY_CHASE = {
  drawMs: 0, gpuMs: null, triangles: 0, drawCalls: 0, chunks: 0, trees: 0, solidTrees: 0, sprites: 0, flakes: 0, figures: 0, morning: 0, noon: 0, night: 0, lamp: 0, beacon: 0, beaconWide: 0, beaconAt: [0, 0] as [number, number], samples: 0, sampleMs: 0, width: 0, height: 0, scale: 1, frames: 0,
  active: false, mix: 0, swoop: 0, yaw: 0, pitch: 0, tip: 0, boom: 0, fov: 0, close: 0, buildMs: 0, overlayMs: 0, poseMs: 0,
};
/** Height of a closure rope above the snow. */
const ROPE_HEIGHT = 22;
/** How the terrain renderer grows the lift on the overview (see standing.ts and the sprite shader). */
const FLAT_WORLD: Box = { minX: 0, maxX: WORLD.width, minY: 0, maxY: WORLD.height };
/** Anything with a place in the scene. */
type Placed = Phaser.GameObjects.GameObject & { x: number; y: number; visible: boolean; alpha: number; scrollFactorX: number };

/** Vertices of the follow camera's figure batch the rescue's solids leave free for the people drawn after them. */
const PEOPLE_RESERVE = 20000;

/** Tomas is at work on the trunk: in a cut, or between them with one made and more to make. */
function sawing(c: CatNightState): boolean {
  const out = c.saw;
  if (!out) return false;
  const w = c.windfalls[out.windfall];
  return out.at !== null || (w.done.some(Boolean) && !w.cleared);
}

export class WorldScene extends Phaser.Scene {
  private frames = new Map<string, Frame>();
  private generation = -1;
  private animT = 0;
  private lastShift = 0;
  private chairPhase = 0;

  private blend = 1;
  private opsZoom = 0.15;
  private opsCenter: Vec = { x: (RESORT_BOUNDS.minX + RESORT_BOUNDS.maxX) / 2, y: (RESORT_BOUNDS.minY + RESORT_BOUNDS.maxY) / 2 };
  private padMapPoint: Vec | null = null;
  private padSnap: MapTarget | null = null;
  private padMapTargeting: App['targeting'] = null;

  /**
   * The Dimensional Map. The terrain is built the first time it is wanted and stays null where it cannot be; the
   * scene never needs it. `tilt` is how far the map on screen has turned from top-down (0) to dimensional (1). It
   * is 0 for the whole of the field view, so riding is drawn exactly as it always was.
   */
  private terrain: Terrain | null = null;
  private terrainProbe: TerrainProbe = { available: false, software: false, gpu: '' };
  private terrainFailed = false;
  private terrainIn = 0;
  private sceneryProps: readonly Prop[] = [];
  private dimEase = 0;
  private tilt = 0;
  private tiltShown = -1;
  /** Shared with every overlay that draws in world coordinates. */
  private readonly warp: WarpState = { t: 0, zoom: 1, projection: null };
  /** Scenery the terrain renderer draws standing on the mountain. The scene's own copies sit out while the map is tilted. */
  private terrainArt: Img[] = [];
  /** The Wild Mountain's own ground and trees: built the first time the party is over it, released on restart. */
  private wild: WildView | null = null;
  /** Titan Mountain's map: the Wild Mountain's view, drawn from Titan's own spec. */
  private titan: WildView | null = null;
  private valley: ValleyView | null = null;
  /** Moxie's day off: the squirrels and the Lead's flags, while there is a hunt on. */
  private huntView: HuntView | null = null;
  private pointView: PointView | null = null;
  /** The squirrels the follow camera built solid this frame: their painted figures, which it then leaves out. */
  private readonly squirrelsMeshed = new Set<object>();
  /** The flags and the patients the follow camera built solid this frame: their painted figures are left out. */
  private readonly stoodSolid = new Set<object>();
  /** How many figures of a rescue (flags, patients, heaps of thrown snow) it built, for the browser checks. */
  private rescueSolids = 0;
  /** The rescue's solids near enough to the camera to stand up this frame, nearest first. */
  private readonly nearSolids: PointSolid[] = [];
  /** Shovelfuls thrown so far on a rescue, so that they land on one heap beside the hole and then the other. */
  private shovelfuls = 0;
  /** Which mountain the map is drawing. */
  private shownRegion: RegionId = 'resort';
  /** The resort's own art, with whether each was showing, while the Wild Mountain is drawn instead. */
  private resortHidden = new Map<Phaser.GameObjects.Components.Visible, boolean>();
  /** The painted top-down ground. It gives way to the terrain as the map tilts. */
  private painted: Img[] = [];
  /** Objects placed in map coordinates already: labels and their leader lines, the lift cable. */
  private flat = new Set<Phaser.GameObjects.GameObject>();
  /** How far above the snow an object is drawn: chairs on the cable, the helicopter, the drone. */
  private lifted = new WeakMap<object, number>();
  /**
   * What hangs from the chairlift's cable: which cable (-1 going up, 1 coming back), and where the object is drawn
   * from the grip, in map units. The Dimensional Map hangs these from the cable the terrain renderer draws.
   */
  private cabled = new WeakMap<object, Hung>();
  /** A seated figure's pelvis and boots in its own picture, for each look and direction it has been painted at. */
  private seatedArts = new Map<string, SeatedArt>();
  /** The surface tows: their supports, ropes and handles, and their marks on the map. */
  private tows!: TowLifts;
  private towLabels: { id: LiftId; label: Label; shown: string }[] = [];
  /** The tow under the pointer on a map, and the one last clicked: both drawn lit, their names placed first. */
  private towHover: LiftId | null = null;
  private towPicked: LiftId | null = null;
  private pointerScreen: Vec | null = null;
  /** Where the lift network has the Lead this frame: in a queue, aboard, or neither. */
  private leadTransit: ReturnType<typeof findLiftRider> = null;
  private guestRiders = new Map<number, { tour: LiftRider; patrol: LiftRider }>();
  private moved: Placed[] = [];
  private movedAt: number[] = [];
  /** Physical figures may be hidden by a nearer ridge; their map labels remain as the HUD cue. */
  private terrainActors = new Set<Placed>();
  private occluded: Placed[] = [];
  private occludedAlpha: number[] = [];
  private occludedActors = 0;
  private storm = 0;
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
  private ropes!: WarpGraphics;
  private cable!: Phaser.GameObjects.Graphics;
  private ops!: Phaser.GameObjects.Graphics;
  private leaders!: Phaser.GameObjects.Graphics;
  private fog!: Phaser.GameObjects.Rectangle;
  /** The snow flurry the helicopter flies through between the mountains: how thick it is now (0..1), its veil and its flakes. */
  private flurry = 0;
  /** Night over the Classic map on the Night Avalanche: dark everywhere but the pool of the sled's headlight or a head-torch. */
  private nightShade: Phaser.GameObjects.Image | null = null;
  nightShown = 0;
  /** 0..1: how far the sled is under the tunnel's roof, eased, for the camera, the snow in the air and the engine's echo. */
  underRoof = 0;
  /** The same with warning of it: what the camera goes by, so it is down before the mouth is. */
  nearRoof = 0;
  private flurryCanvas: HTMLCanvasElement | null = null;
  /** The light snow the sled drives into on the Valley Road, streaking with its speed: see speed-snow.ts. */
  private speedCanvas: HTMLCanvasElement | null = null;
  /** The bars and the caption over a replay. */
  private replayTag: HTMLDivElement | null = null;
  private replayTagShown = '';
  private readonly speedSnow = new SpeedSnow();
  private speedShow = 0;
  /** A replay of the Lead's jump or crash is on screen (see replay.ts): the live picture's speed effects stand down. */
  private replaying = false;
  /** The last few seconds of the Lead, a frame at a time, as the picture drew them. */
  private readonly tape = new ReplayTape<LeadFrame>();
  /** The replay on screen: its clip, the shot it is filmed from, and how far through it is. */
  private replayShown: { id: number; kind: 'jump' | 'crash'; what: string; clip: ReplaySample<LeadFrame>[]; shot: HeroShot; side: 1 | -1; t: number; length: number } | null = null;
  /** The frame of the clip on screen now, and the bounce of a tumble it was last at (to throw its snow again). */
  private replayNow: ReplaySample<LeadFrame> | null = null;
  private replayBounce = -1;
  /** The Lead's tumble, as drawn this frame: how far over, which way, and how high off the snow. */
  private leadTumbleNow: { axis: { x: number; y: number }; turn: number; lie: { x: number; y: number } | null; lift: number } | null = null;
  /**
   * First-Person: whose eyes the follow camera is at this frame, the Lead's or Moxie's, or null for the camera behind.
   * Their own figure is left out of the picture while it is (their shadow stays on the snow), and the overlay draws
   * what they see of themselves: ski or board tips and the goggles' frame, or her nose.
   */
  private eyesOf: EyesOf | null = null;
  /** Which way those eyes look, eased round as a head turns. Null starts it from where it is wanted. */
  private eyeYaw: number | null = null;
  /** The shot the eyes had this frame, for the overlay and a check from outside. */
  private eyeNow: EyeShot | null = null;
  /** Moxie's eyes on their springs: her look, height and tip carried from frame to frame (see eyes.ts). */
  private readonly dogEyes = new SteadyEyes();
  /** What Moxie is doing over her gait this frame, for her solid figure and her field-view figure alike. */
  private readonly acting = new DogActing();
  private dogAct: DogAct | null = null;
  /** Over the picture: the lens's colour, the smear of bare eyes in the wind, and the canvas the lens is drawn on. */
  private eyesTint: HTMLDivElement | null = null;
  private eyesBlur: HTMLDivElement | null = null;
  private eyesCanvas: HTMLCanvasElement | null = null;
  /** 0..1 eased: how hard bare eyes are finding it; and the flakes striking them. */
  private bareStrength = 0;
  private bareFlakes: { x: number; y: number; r: number; age: number; life: number }[] = [];
  /** What the goggles or her nose have picked out, looked for again a few times a second, and when it was last. */
  private lensMarks: GoggleMark[] = [];
  /** What the Lead last saw of their own gear at the foot of the First-Person view: two ski tips, a board, or nothing. */
  private tipsDrawn: 'ski' | 'board' | null = null;
  private senseMarks: SenseMark[] = [];
  /** The scent of someone under the snow a moment ago, eased, so her view can say warmer or colder. */
  private scentWas: number | null = null;
  private scentTrend = 0;
  private lensGuides: SenseMark[] = [];
  private marksAt = -Infinity;
  /** The forecast of a landing off a lip at a speed, kept: the same jump at the same speed lands the same way. */
  private landsAt = new Map<string, boolean>();
  /** Titan Mountain's air round whoever the picture is on, worked out once a frame (see titanAirNow). */
  private titanAirAt: { t: number; air: TitanAir } | null = null;
  /** Moxie on the back of the sled: how far she is leaning with it now (dog-ride.ts), and the speed it was last seen at. */
  private dogRide = { lean: 0, tip: 0, squat: 0 };
  private dogRideSpeed = 0;
  private dogRideAcc = 0;
  private flurryFlakes: { x: number; y: number; speed: number; rise: number; size: number }[] = [];
  private cloudShade: Img[] = [];
  private ropeSignature = '';

  /** Sprites that only matter up close: trees, rope posts, signs, chairs. They fade out toward the overview. */
  private fine: Img[] = [];
  /** The posted trail signs: standing sprites in the field view, written boards under the follow cameras. */
  private trailSigns!: TrailSigns;
  private standouts: Standout[] = [];
  private trailLines: { kind: EdgeKind; rated: boolean; pts: Vec[] }[] = [];

  private labels: Label[] = [];
  private zoneLabels = new Map<ZoneId, Label>();
  private zoneChips = new Map<ZoneId, Img>();
  private actorLabels = new Map<string, Phaser.GameObjects.Text>();
  private labelSlots = new Map<string, number>();
  private labelBoxes: LabelBox[] = [];
  private fences: FenceItem[] = [];
  private timberlineRope: Img[] = [];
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
  private dogShuttle!: Img;
  private heli!: Img;
  private rotor!: Img;
  private heliShadow!: Img;
  /** Which way the side-on helicopter sprite faces, and where it was last frame. */
  private heliWest = false;
  private heliSeenX = 0;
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
  /** Riding Playground: the gate poles, each sorted among the riders by where it stands, and what each was last drawn as. */
  private poles: Phaser.GameObjects.Graphics[] = [];
  private poleKey: string[] = [];
  /** Trees standing in front of the player, thinned so the rider shows through: how far each has faded, 0..1. */
  private cover = new Map<number, number>();
  private sprayLive = 0;
  private sprayCount = 0;
  private tourMarkers: Img[] = [];
  private leadRider!: RiderView;
  /** The scenery sprites, in the order the rules number them, and the ones shivering after a rider brushed past. */
  private props: Img[] = [];
  private shivers: { prop: number; born: number }[] = [];
  private ruts: Rut[] = [];
  private rutLayer!: Phaser.GameObjects.Graphics;
  private rutsDrawn = -1;
  private rutsDirty = false;
  /** Moxie's prints in soft snow: a small ring of them, the oldest reused. */
  private prints: { img: Img; born: number }[] = [];
  private printAt: Vec | null = null;
  private printNext = 0;
  /** How fast Moxie is actually covering ground, and where in her stride she is: her legs keep time with it. */
  private moxieLast: Vec | null = null;
  private moxieSpeed = 0;
  private moxieStride = 0;
  /** The field camera's look ahead of a rider, in world units, and how far it has pulled back (1 is not at all). */
  private ahead: Vec = { x: 0, y: 0 };
  private readonly lookRig = new LookRig();
  private pull = 1;
  /** 0 to 1: how far the wide field view has settled into the playfield the HUD leaves a rider. */
  private rideView = 0;
  /** 1 at full effects; lower while frames are running long. */
  private quality = 1;
  private frameMs = 16.7;
  /** Milliseconds this scene spends on one frame of rules and drawing commands, smoothed. For the browser checks. */
  private updateMs = 0;
  private riderBubbles: Img[] = [];
  private tourSled!: Img;
  private cheerUntil = -1;
  private barkUntil = -1;
  private characters!: CharacterAtlas;
  private mapActors = false;
  private dogShadow!: Img;
  private tomasShadow!: Img;
  private tomasLast: Vec | null = null;
  private dogLastMoveAt = -1;
  private tomasRadioUntil = -1;
  private guestContactUntil = -1;
  private boots: { img: Img; born: number }[] = [];
  private lastBoot: Vec | null = null;
  private bootNext = 0;

  /**
   * Moxie's follow camera: the mountain seen from behind her at ground level, on a canvas of its own under the
   * game's. Built the first time she is played with it. Null before that, and for good where WebGL2 cannot be had:
   * the field view then follows her from above, as it follows the Lead.
   */
  /** The follow camera of the mountain being shown. Each mountain has its own, built the first time it is wanted. */
  private chase: Chase | null = null;
  private chases: Partial<Record<ChaseRegion, Chase>> = {};
  private wildPrebuild: ChaseBuilder | null = null;
  private chaseBuilder: ChaseBuilder | null = null;
  private chaseFailed = false;
  /** 0 the field view's own picture, 1 the follow camera's: how far the one has given way to the other. */
  private chaseMix = 0;
  /** 0 looking straight down as the field view does, 1 down behind her: the camera's way between the two. */
  private chaseSwoop = 0;
  /** 0 the field camera frames the Lead, 1 it frames Moxie: the tactical view of her, and where the follow camera comes down from. */
  private dogFocus = 0;
  private chaseJump = 0;
  private chaseRise = 0;
  private chaseTick = 0;
  /** Where the solid machines are and what they are doing, for the follow camera and the Dimensional Map alike. */
  private readonly vehiclePoser = new VehiclePoser();
  /**
   * What the snowcat's driving and its cameras know better than its place and facing, laid over its pose each
   * frame: `view` ('cab' takes the cab's outside off for a camera in the seat), `speed`, `yawRate`, `tracks`,
   * `blade`, `door`, `suspension`, `impact`. Null leaves the pose as the shared state alone gives it.
   */
  catPose: Partial<SnowcatPose> | null = null;
  /** In a scene in the back of the snowcat: the machine as this frame draws it, and who is aboard where. */
  private cabinAboard: { cat: Pick<SnowcatPose, 'x' | 'y' | 'heading' | 'pitch' | 'roll'> & { ground: number }; cast: ReturnType<typeof cabinCast> } | null = null;
  /**
   * A Titan Mountain scene shot by its own camera (the boarding, the reveal on the pad, lunch on the patio): where it
   * looks, who is drawn seated by the scene rather than where the map has them, and the props in their hands.
   */
  private titanFocus: Vec | null = null;
  private titanCast: TitanCast | null = null;
  private readonly titanHidden = new Set<object>();
  private titanInterior = false;
  /** In the boarding's cabin shot, how far the left door stands open as it slides shut: 1 open, 0 shut. */
  private titanDoor = 1;
  /** Where the dome lamp's light is laid in a scene in the back of the snowcat, or null outside one. */
  private cabinLamp: { x: number; y: number; h: number } | null = null;
  private chaseSheet = -1;
  private chaseRopes: number[] = [];
  private chaseRopeKey = '';
  private chaseFrame: ChaseFrame | null = null;
  /** `?chase=1` shows the follow camera on Moxie whoever is being played, for the checks. */
  private readonly chaseForced = import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).get('chase') === '1';
  private chaseSubject: 'lead' | 'moxie' | 'cat' | 'heli' | 'titan' | 'replay' = 'moxie';
  /** Heli-Drop's camera with the aircraft: outside it or in the front seat, and the wide shot on the way in. */
  private readonly heliShot = new HeliShot();
  /** The camera that rides the chairlift with the Lead, and whether it was the one on screen last frame. */
  private readonly liftShot = new LiftShot();
  private liftShown = false;
  /** The people near the follow camera, built solid each frame from the poses the scene put them in. */
  private readonly figureBatch = new FigureBatch();
  /** Heli-Drop's aircraft as the follow camera draws it: the flight the rules fly, eased through its turns and over the bumps. */
  private readonly flightEase = new FlightEase();
  private flightEased = false;
  /** The time of day the follow camera is lit for, eased: a Keep Up with Tomas day turns from morning to midday. */
  private daylight: Daylight | null = null;
  /** Which of the snowcat's two cameras the follow camera is being, while the snowcat is its subject. */
  private catSeat: SnowcatCameraMode = 'cab';
  /** The follow camera sat in the driver's seat this frame: the cab is drawn from inside. */
  private catSeated = false;
  /** Where the saw shot's camera stands, for the trunk it was chosen for. */
  private sawEye: { id: number; eye: [number, number, number] } | null = null;
  /** When the map last blew snow up under the helicopter settling onto it. */
  private washedAt = -Infinity;
  /** The helicopters with their rotors turning this frame, for anyone on foot to duck under (see `ducked`). */
  private readonly rotorsTurning: TurningRotor[] = [];
  private rotorsAt = -1;
  /** Seconds the Lead's follow camera has had room behind them. Short of `CHASE.clearFor`, the view from above stands in. */
  private chaseClearFor = Infinity;
  /** Seconds in a row the follow camera has had no safe shot. */
  private chaseBlockedFor = 0;
  /** 0 on a frame with no safe shot, back to 1 over the next few: what the follow picture's share is multiplied by. */
  private chaseOpen = 1;
  /** How far the field camera has pulled back for the Tactical Top-Down view: 1 is not at all. */
  private tacticalZoom = 1;
  private nearbyRiders: NearbyRider[] = [];
  private groupSampleAt = -Infinity;
  private chaseRigMs = 0;
  private sledImpact = 0;
  private sledImpactAt = -Infinity;
  /** `?chase-quality=full` draws it at full quality on a software renderer too, so a headless check sees what a GPU would. */
  private readonly chaseFull = import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).get('chase-quality') === 'full';
  /** The scenery the follow camera stands up itself: trees, towers, buildings. */
  private solidArt = new Set<object>();
  /** Skis and boards lying on the snow under a rider, which the follow camera lays on the ground. */
  private groundArt = new WeakSet<object>();
  /** Things drawn up the screen from the place they are over: where that place is, how high, and how far to one side. */
  private aloft = new WeakMap<object, { x: number; y: number; h: number; aside: number }>();
  /** Skis and boards in the air under a rider: how far the follow camera tips them, tips up positive. */
  private pitched = new WeakMap<object, number>();
  /** How far through a push the Lead was last drawn, so the pole or the boot throws its snow once, as it goes down. */
  private leadPush = 0;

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
    this.characters = new CharacterAtlas(this.textures, GUEST_COUNT + 4);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.textures.remove(CHARACTER_ATLAS.key));

    this.sceneryProps = props;

    this.cameras.main.setBackgroundColor(BACKDROP_INK);
    // Decorative foothills and sky. A picture under the world: it has no objects, so it can never take a click.
    this.painted.push(this.add.image(-SURROUND.left, -SURROUND.top, 'backdrop').setOrigin(0, 0).setScale(BACKDROP_TEXEL).setDepth(DEPTH.backdrop));
    this.painted.push(this.add.image(0, 0, 'ground').setOrigin(0, 0).setScale(TEXEL).setDepth(DEPTH.ground));
    this.overview = this.add.image(-OVERVIEW_PAD, -OVERVIEW_PAD, 'overview').setOrigin(0, 0).setScale(OVERVIEW_TEXEL).setDepth(DEPTH.overview);

    // Everything drawn on the snow is drawn in world coordinates and laid on whichever map is showing.
    this.decals = this.overlay(DEPTH.decal);
    this.rutLayer = this.overlay(DEPTH.tracks - 1);
    this.tracks = this.overlay(DEPTH.tracks);
    this.trails = this.overlay(DEPTH.trail);
    this.ropes = this.overlay(DEPTH.rope);
    this.ropes.lift = ROPE_HEIGHT;
    this.ops = this.overlay(DEPTH.ops);
    this.tourLine = this.overlay(DEPTH.trail + 2);
    this.leaders = this.add.graphics().setDepth(DEPTH.leader);
    this.flat.add(this.leaders);
    this.trailLines = EDGES.map((edge) => ({ kind: edge.kind, rated: !!edge.rating, pts: smoothPath(edge.points, 3) }));

    for (const p of props) {
      const name = p.kind === 'old-spruce' ? 'old-spruce' : p.kind === 'spruce' ? treeFrame(p.pos, p.variant) : `${p.kind}-${p.variant}`;
      const img = this.sprite(name, p.pos.x, p.pos.y).setScale(p.scale / SUPERSAMPLE);
      this.fine.push(img);
      this.props.push(img);
      this.terrainArt.push(img);
    }
    this.buildLift();
    this.tows = new TowLifts(this, {
      warp: this.warp,
      stand: TILT.stand,
      groundDepth: DEPTH.tracks - 2,
      flat: (obj) => this.flat.add(obj),
      raise: (obj, height) => this.lifted.set(obj, height),
      onTerrain: (obj) => this.terrainActors.add(obj as Placed),
    });
    this.buildPlaces();
    this.buildFences();
    this.trailSigns = new TrailSigns(this, (img) => {
      this.fine.push(img);
      this.terrainArt.push(img);
    });
    this.buildDebris();
    this.buildActors();
    this.buildLabels();
    this.buildWeather();
    this.bindInput();

    this.app.project = (world) => this.worldToScreen(world);
    this.app.sight = (world) => this.groundSight(world);
    this.app.padMap = (action, dt) => this.controllerMap(action, dt);
    this.app.fx = (event) => this.onSimEvent(event);
    this.scale.on('resize', () => this.layoutFog());
    this.layoutFog();

    // The Dimensional Map. Asked for here so the HUD knows whether to offer it; built now if it is what the map opens on.
    this.terrainProbe = probeTerrain();
    this.app.dogFollowAvailable = this.terrainProbe.available;
    this.reportMap();
    if (this.app.mapMode === 'dimensional') this.buildTerrain();
    this.dimEase = this.terrain && this.app.mapMode === 'dimensional' ? 1 : 0;
    // Developer instrumentation for the follow camera: counters and timings only, nothing of the mission.
    if (import.meta.env.DEV) {
      (window as unknown as { __powderhoundsChase?: object }).__powderhoundsChase = {
        info: () => this.chaseInfo(),
        frame: () => this.timeChase(),
        get camera() { return { ...chaseCamera }; },
      };
    }
    this.events.on(Phaser.Scenes.Events.PRE_RENDER, () => this.toMap());
    this.events.on(Phaser.Scenes.Events.RENDER, () => this.fromMap());
    this.onRestart();
  }

  private overlay(depth: number): WarpGraphics {
    const g = new WarpGraphics(this, this.warp);
    this.add.existing(g);
    return g.setDepth(depth);
  }

  /** Builds the terrain renderer and puts its canvas under the game's. Leaves the classic map in charge if it cannot. */
  private buildTerrain(): void {
    if (this.terrain || this.terrainFailed || !this.terrainProbe.available) return;
    this.terrain = createTerrain(this.sceneryProps, this.app.settings.terrain === 'low' ? 'low' : 'high');
    if (!this.terrain) {
      this.terrainFailed = true;
      this.reportMap();
      return;
    }
    const canvas = this.terrain.renderer.canvas;
    canvas.style.visibility = 'hidden';
    this.game.canvas.parentElement?.insertBefore(canvas, this.game.canvas);
    this.warp.projection = this.terrain.projection;
    this.reportMap();
  }

  /** Tells the App what the Dimensional Map can do here and what it is doing. */
  private reportMap(): void {
    const renderer = this.terrain?.renderer ?? null;
    const stats = renderer?.stats;
    this.app.map = {
      available: this.terrainProbe.available && !this.terrainFailed && !renderer?.lost,
      software: this.terrainProbe.software,
      tilt: this.tilt,
      detail: renderer?.getDetail() ?? (this.app.settings.terrain === 'low' ? 'low' : 'high'),
      triangles: stats?.triangles ?? 0,
      sceneryTriangles: stats?.sceneryTriangles ?? 0,
      sprites: stats?.sprites ?? 0,
      drawCalls: stats?.drawCalls ?? 0,
      drawMs: stats?.drawMs ?? 0,
      gpuMs: stats?.gpuMs ?? null,
      gpuBytes: stats?.gpuBytes ?? 0,
      occludedActors: this.occludedActors,
      frames: stats?.frames ?? 0,
      buildMs: this.terrain?.buildMs ?? 0,
      gpu: this.terrainProbe.gpu,
    };
  }

  /** The terrain's own frame time, measured to the end of the GPU's work. For the browser checks; null on the classic map. */
  timeTerrain(): number | null {
    const terrain = this.terrain;
    if (!terrain || this.tilt <= 0) return null;
    const elapsed = terrain.renderer.timeFrame(this.terrainView());
    this.reportMap();
    return elapsed;
  }

  /** Developer instrumentation; no simulation state and no hidden mission information. */
  performanceInfo(): { frameMs: number; updateMs: number; chase: ReturnType<WorldScene['chaseInfo']>; speedSnow: ReturnType<WorldScene['speedSnowInfo']>; air: TitanAir | null; replay: ReturnType<WorldScene['replayInfo']>; tumble: WorldScene['leadTumbleNow']; spray: number } {
    return {
      frameMs: this.frameMs, updateMs: this.updateMs, chase: this.chaseInfo(), speedSnow: this.speedSnowInfo(), air: this.titanAirAt?.air ?? null,
      replay: this.replayInfo(), tumble: this.leadTumbleNow, spray: this.spray.filter((p) => p.life > 0).length,
    };
  }

  characterInfo(): ReturnType<CharacterAtlas['info']> {
    return this.characters.info();
  }

  /** For the browser checks: the pose each figure was drawn in this frame. */
  riderPoses(): string[] {
    const out: string[] = [];
    for (const img of this.characters.posed()) {
      const shape = this.characters.shape(img);
      if (shape) out.push(shape.pose);
    }
    return out;
  }

  private terrainView(): { x: number; y: number; zoom: number; t: number; width: number; height: number; storm: number; machines: MapMachines | null } {
    const cam = this.cameras.main;
    return { x: cam.midPoint.x, y: cam.midPoint.y, zoom: cam.zoom, t: this.tilt, width: this.scale.width, height: this.scale.height, storm: this.storm, machines: this.mapMachines() };
  }

  /** The machines of the shift as the solid views draw them: the snowmobiles, the snowcat, the rescue sleds. */
  private machinePoses(ground: (x: number, y: number) => number): VehiclePoses {
    const app = this.app;
    const s = app.sim.state;
    const at = { x: 0, y: 0 };
    return this.vehiclePoser.step(s, s.paused ? 0 : Math.min(0.1, this.game.loop.delta / 1000), this.animT, {
      reduced: app.settings.reducedMotion,
      ground,
      powder: (x, y) => {
        at.x = x;
        at.y = y;
        return SURFACE_POWDER[app.sim.snow.surfaceAt(at)];
      },
      cat: this.catPose ?? undefined,
    });
  }

  /** The same machines stood on the Dimensional Map, at the size the map draws its figures. Null on the classic map. */
  private mapMachines(): MapMachines | null {
    const terrain = this.terrain;
    if (!terrain || this.tilt <= 0) return null;
    const field = terrain.field;
    const poses = this.machinePoses((x, y) => field.sample(x, y));
    const k = this.actorScale();
    return {
      snowmobiles: poses.snowmobiles, snowcats: poses.snowcats, rescueSleds: poses.rescueSleds, aircraft: poses.aircraft,
      scale: k, catScale: Math.min(k, 2.6), aircraftScale: Math.min(k, 2.4), time: this.animT, unmanned: this.mapActors,
    };
  }

  /** Whether a sprite is one a solid machine stands in for. `figures`: the map is marking people with its own symbols, which stay. */
  private machineSprite(obj: unknown, solid: VehiclePoses['solid'], figures: boolean): boolean {
    if (obj === this.sled) return solid.patientSled;
    if (obj === this.tourSled) return solid.tourSled;
    if (obj === this.snowmobile) return solid.lead === 'parked';
    if (obj === this.heli || obj === this.rotor || obj === this.heliShadow) return solid.heli;
    if (figures) return false;
    if (obj === this.cat) return solid.cat;
    if (obj === this.tomas || obj === this.tomasShadow) return solid.tomas;
    return solid.lead === 'ridden' && (obj === this.player || obj === this.playerShadow);
  }

  /**
   * Just before the scene is drawn: everything with a place on the mountain is moved to where that place is on the
   * map now, and the terrain is drawn for the same camera. `fromMap` puts it all back, so the rest of the scene
   * only ever sees world coordinates.
   */
  private toMap(): void {
    this.drawChase();
    const terrain = this.terrain;
    const t = this.tilt;
    this.moved.length = 0;
    this.movedAt.length = 0;
    this.occluded.length = 0;
    this.occludedAlpha.length = 0;
    this.occludedActors = 0;
    if (!terrain) return;
    const canvas = terrain.renderer.canvas;
    const showing = t > 0 && !terrain.renderer.lost;
    if ((canvas.style.visibility !== 'hidden') !== showing) canvas.style.visibility = showing ? 'visible' : 'hidden';
    if (!showing) return;
    const projection = terrain.projection;
    const out = { x: 0, y: 0 };
    const view = this.terrainView();
    const solid = view.machines ? this.vehiclePoser.poses.solid : null;
    for (const child of this.children.list) {
      const obj = child as Placed;
      if (!obj.visible || obj.cameraFilter !== 0 || obj.scrollFactorX === 0 || obj instanceof WarpGraphics || this.flat.has(obj)) continue;
      const lift = this.lifted.get(obj) ?? 0;
      const gx = obj.x;
      const gy = obj.y + lift;
      projection.warp(gx, gy, t, out);
      this.moved.push(obj);
      this.movedAt.push(obj.x, obj.y);
      const hung = lift > 0 ? this.cabled.get(obj) : undefined;
      if (hung) {
        const [cx, cy, h] = terrain.lift.cable(hung.y ?? gy, hung.side);
        const x = cx + CHAIR_FRAME.forward.x * hung.along + CHAIR_FRAME.across.x * hung.across;
        const y = cy + CHAIR_FRAME.forward.y * hung.along + CHAIR_FRAME.across.y * hung.across;
        projection.project(x, y, h - 4, out);
        obj.x += (out.x + hung.dx - obj.x) * t;
        obj.y += (out.y + hung.drop - obj.y) * t;
        continue;
      }
      if (solid && this.machineSprite(obj, solid, this.mapActors)) {
        // Standing on the map as a solid machine, in the terrain's own picture.
        this.occluded.push(obj);
        this.occludedAlpha.push(obj.alpha);
        obj.alpha = 0;
      } else if (t > 0.98 && this.terrainActors.has(obj) && !projection.visible(gx, gy)) {
        this.occluded.push(obj);
        this.occludedAlpha.push(obj.alpha);
        obj.alpha = 0;
        this.occludedActors++;
      }
      obj.x = out.x;
      // Something in the air stands as far above its place on the snow as a tower of that height would.
      obj.y = lift > 0 ? out.y - lift * (1 + (projection.scaleAt(gx, gy) * TILT.stand - 1) * t) : out.y;
    }
    terrain.renderer.render(view);
  }

  private fromMap(): void {
    const moved = this.moved;
    const at = this.movedAt;
    for (let i = 0; i < moved.length; i++) {
      moved[i].x = at[i * 2];
      moved[i].y = at[i * 2 + 1];
    }
    moved.length = 0;
    at.length = 0;
    for (let i = 0; i < this.occluded.length; i++) this.occluded[i].alpha = this.occludedAlpha[i];
    this.occluded.length = 0;
    this.occludedAlpha.length = 0;
  }

  // --- Moxie's follow camera -------------------------------------------------

  /**
   * How far over the snow under them someone at (x, y) stands climbing into or out of the helicopter on Titan
   * Mountain, wherever it is down: nothing out on the snow, up on the skid as they cross it, and up to the cabin floor
   * in the doorway. The skid and the floor are the aircraft's own, where it stands on the highest snow under its skids
   * (aircraftBase), not the snow under them. They are drawn in the cabin once in.
   */
  private boardStep(x: number, y: number, ground: (x: number, y: number) => number): number {
    const hd = this.app.heli?.hd;
    if (!hd?.titan) return 0;
    const drawn = drawnCraft(hd.heli, hd.region);
    return drawn ? boardStepHeight(drawn, x, y, ground) : 0;
  }

  /** The ground and the clear looks the hero camera needs, from the follow camera's own world. */
  private shotWorld(chase: Chase): ShotWorld {
    return {
      ground: chase.ground,
      clear: (a, b) => chase.rig.lineVisible({ x: a[0], y: a[1] }, a[2], { x: b[0], y: b[1] }, b[2]),
    };
  }

  /**
   * The Lead's tape and the replay. While the day runs, the Lead on skis or a board goes on the tape a frame at a
   * time. When the rules hold the day for a replay, its clip is cut from the tape and played through the hero camera
   * the clip can be seen from; with no 3-D picture to play it in, or no tape, the day goes straight back.
   */
  private stepReplay(dt: number, s: MissionState): void {
    const heli = this.app.heli;
    const cue = heli?.hd.replay ?? null;
    const chase = this.chase;
    if (cue?.on) {
      if (this.replayShown?.id !== cue.id) {
        const now = s.clock.shift;
        const clip = this.tape.clip(now - cue.clip, now);
        if (chase && !this.chaseFailed && this.app.view === 'field' && clip.length >= 8) {
          this.replayShown = { id: cue.id, kind: cue.kind, what: cue.what, clip, ...pickShot(clip, cue.shot, this.shotWorld(chase)), t: 0, length: cue.length };
          this.replayBounce = -1;
        } else {
          this.replayShown = null;
          heli?.skipReplay();
        }
      }
    } else this.replayShown = null;
    const r = this.replayShown;
    this.replaying = !!r;
    const caption = r ? `${r.kind}|${r.what}` : '';
    if (this.replayTag && caption !== this.replayTagShown) {
      this.replayTagShown = caption;
      this.replayTag.hidden = !r;
      this.replayTag.dataset.kind = r?.kind ?? '';
      const what = this.replayTag.querySelector('.replay-frame__what');
      if (what) what.textContent = r?.what ?? '';
    }
    if (r) {
      if (!s.paused) r.t = Math.min(r.length, r.t + dt);
      this.replayNow = sampleAt(r.clip, clipAt(r.t / Math.max(0.1, r.length)));
      // A tumble played back throws its snow again at each bounce.
      const tb = this.replayNow.pose.tumble;
      const bounce = tb ? Math.floor((tb.t / tb.seconds) * 3) : -1;
      if (tb && bounce !== this.replayBounce && bounce < 3) this.kickSnow({ x: this.replayNow.x, y: this.replayNow.y }, tb.dir, tb.speed * 0.1, KICKED.crash, 1.1);
      this.replayBounce = bounce;
      return;
    }
    this.replayNow = null;
    const p = s.player;
    const ride = p.mode === 'ski' ? p.ride : null;
    if (!heli || !ride || s.paused || p.hike) return;
    const tb = heli.hd.tumble;
    const lift = tb ? tumblePose(tb.kind, tb.t, tb.seconds, tb.spin).lift : 0;
    this.tape.push({
      t: s.clock.shift, x: p.pos.x, y: p.pos.y, h: (ride.air?.height ?? 0) + lift, heading: Math.atan2(p.facing.y, p.facing.x), speed: ride.speed,
      pose: { pos: { ...p.pos }, facing: { ...p.facing }, gear: p.gear, ride: structuredClone(ride), tumble: tb ? { ...tb, dir: { ...tb.dir }, gear: tb.gear ? { ...tb.gear } : null } : null },
    });
  }

  /** What a replay on screen shows of itself, for the HUD and a check from outside. */
  replayInfo(): { id: number; kind: 'jump' | 'crash'; what: string; shot: HeroShot; t: number; length: number; tape: number } | null {
    const r = this.replayShown;
    return r ? { id: r.id, kind: r.kind, what: r.what, shot: r.shot, t: r.t, length: r.length, tape: this.tape.length } : null;
  }

  /**
   * The flight camera in the front seat, looking out past Kai: as picked, while the one played rides in the cabin. Once
   * out of it (on Titan the aircraft's shot stays up while the party gets out at the pad) the shot is from outside.
   */
  private frontSeat(hd: HeliDropState, s: MissionState): boolean {
    return hd.camera === 'cabin' && (hd.leadAboard || (hd.moxieAboard && s.control.owner === 'moxie'));
  }

  /** Whether the follow camera is what the player should be seeing now. Anywhere it is not, the field view follows her from above. */
  private chaseWanted(s: MissionState): 'lead' | 'moxie' | 'cat' | 'heli' | 'titan' | 'replay' | null {
    const m = s.moxie;
    if (this.chaseFailed || !this.terrainProbe.available || this.chase?.renderer.lost) return null;
    // A replay of the Lead is filmed in the 3-D picture from its hero angle, whatever camera was picked.
    if (this.replayShown && this.app.view === 'field') return 'replay';
    // A scene of Titan Mountain's with a shot of its own is filmed in the 3-D picture, whatever camera was picked.
    const scene = this.app.heli?.hd.titan?.scene;
    if (scene && titanSceneShot(scene.id) && this.app.view === 'field') return 'titan';
    // At the foot, while Moxie runs back down the mountain to the Lead, the camera runs with her.
    if (this.app.heli?.hd.titan?.regroup && this.app.view === 'field' && onTheSnow(this.app.leadCamera)) return 'moxie';
    // Aboard the helicopter nobody is on the snow: the 3D camera rides with the aircraft, outside it or in the front
    // seat, as the flight camera says. The tactical flight camera is the field view following it from above, and so
    // is the moment between the two mountains, while the aircraft is on neither.
    // On Titan the party getting out at the pad is watched on the aircraft's own shot until all are clear of it: the
    // Lead walks out of the door, and a camera behind the Lead would start out on the far side of the hull.
    const hd = this.app.heli?.hd;
    if (hd && (hd.leadAboard || (hd.moxieAboard && s.control.owner === 'moxie') || (!!hd.titan && hd.stage === 'drop'))) {
      return this.app.view === 'field' && hd.camera !== 'tactical' && drawnCraft(hd.heli, hd.region) ? 'heli' : null;
    }
    if (this.app.view !== 'field' || s.phase === 'briefing' || s.phase === 'debrief') return null;
    if (this.chaseForced || s.control.owner === 'moxie') {
      return !m.aboard && !m.shuttle && (this.chaseForced || s.control.camera === 'follow') ? 'moxie' : null;
    }
    // At the snowcat's sticks the camera is the machine's own, whichever of the Lead's is picked: the driver's seat
    // or the view from outside. The Lead's is what is on screen again when they step down.
    // A scene of the Snowcat Night is shot from outside the machine, whatever camera the driver had picked.
    if (s.player.mode === 'snowcat') return this.app.catCamera === 'above' && !s.heliDrop?.cat?.scene ? null : 'cat';
    // Tomas out with the chainsaw is followed on foot in the same 3-D picture the machine was driven in, whichever
    // camera the Lead had: only the view from above, picked for the snowcat, keeps the map.
    if (s.heliDrop?.cat?.saw) return this.app.catCamera === 'above' ? null : 'lead';
    const chair = this.leadTransit?.id === 'summit-express' ? this.leadTransit.passenger : null;
    const chairView = !!s.dayOff && !!chair && chair.elapsed > 1.2;
    if (s.dayOff && !chair && s.dayOff.stage === 'base' && dist(s.player.pos, LIFTS['summit-express'].base) < 100) return null;
    return onTheSnow(this.app.leadCamera) && (!this.leadTransit?.passenger || chairView) ? 'lead' : null;
  }

  /** The follow camera is in the picture this frame, wholly or on its way in or out. */
  private get chasing(): boolean {
    return this.chase !== null && this.chaseMix > 0;
  }

  /**
   * Once a frame, after the field camera has been placed: builds the follow camera the first time it is wanted,
   * moves the handover between the two pictures along, and puts the camera behind her for this frame.
   */
  private stepChase(dt: number, s: MissionState): void {
    const app = this.app;
    const c = s.control;
    const m = s.moxie;
    const reduced = app.settings.reducedMotion;
    this.stepReplay(dt, s);
    if (this.chase?.renderer.lost && !this.chaseFailed) {
      this.chaseFailed = true;
      app.dogFollowAvailable = false;
      c.camera = 'tactical';
      app.toast('The follow camera is not available here. Using the elevated view.', 'info');
    }
    const want = this.chaseWanted(s);
    this.flightEased = false;
    const seat = want === 'cat' && app.catCamera !== 'above' ? app.catCamera : this.catSeat;
    if (want && want !== this.chaseSubject) {
      // Stepping up to the snowcat's sticks from the Lead's own follow camera, or down to it again, is a cut inside
      // the same picture. Nothing flies up to the view from above and back down.
      const cut = want !== 'moxie' && this.chaseSubject !== 'moxie' && this.chaseMix > 0;
      this.chaseSubject = want;
      this.chase?.rig.snap();
      this.heliShot.snap();
      this.flightEase.snap();
      if (cut) this.chaseSwoop = 1;
      else this.chaseSwoop = this.chaseMix = 0;
      this.chaseClearFor = Infinity;
      this.chaseBlockedFor = 0;
      this.chaseOpen = 1;
      this.chaseTick = 0;
      this.groupSampleAt = -Infinity;
    } else if (want === 'cat' && seat !== this.catSeat) {
      // The seat and the view from outside, one for the other: a cut, as a camera on a machine is.
      this.chase?.rig.snap();
      if (this.chaseMix > 0) this.chaseSwoop = 1;
      this.chaseClearFor = Infinity;
      this.chaseBlockedFor = 0;
      this.chaseOpen = 1;
    }
    this.catSeat = seat;
    const cat = this.chaseSubject === 'cat';
    const cab = cat && seat === 'cab' && !s.heliDrop?.cat?.scene;
    const aloft = this.chaseSubject === 'heli';
    const scripted = this.chaseSubject === 'titan' || this.chaseSubject === 'replay';
    const detail = app.settings.terrain === 'low' ? 'low' : 'high';
    this.prebuildWildChase(detail);
    if (want && !this.chase) {
      // A step a frame, so the game keeps moving; the toast gets a frame to show before the first of them.
      if (this.wildPrebuild && this.shownRegion === this.wildPrebuild.region) {
        // The one started in the flight finishes first.
      } else if (!this.chaseBuilder) {
        const region = this.shownRegion;
        this.chaseBuilder = region !== 'resort'
          ? new ChaseBuilder([], null, detail, this.terrainProbe.software && !this.chaseFull, region)
          : new ChaseBuilder(this.sceneryProps, this.terrain?.field ?? null, detail, this.terrainProbe.software && !this.chaseFull);
        if (want === 'moxie') app.toast('Bringing the camera down behind Moxie…', 'info');
      } else {
        const built = this.chaseBuilder.step();
        if (built === 'failed') {
          this.chaseFailed = true;
          this.chaseBuilder = null;
          app.dogFollowAvailable = false;
          c.camera = 'tactical';
          app.toast('The follow camera is not available here. Using the elevated view.', 'info');
        } else if (built) {
          this.chase = built;
          this.chases[built.region] = built;
          this.chaseBuilder = null;
          this.game.canvas.parentElement?.insertBefore(built.renderer.canvas, this.game.canvas);
          built.renderer.setSheet(SHEET.atlas, this.textures.get('atlas').getSourceImage() as HTMLCanvasElement);
          this.solidArt = new Set<object>(this.terrainArt);
          this.chaseSheet = -1;
        }
      }
    }
    const chase = this.chase;
    // The Lead's camera, pushed out of the picture by something it could not get round, comes back down the way it
    // first came, once there has been room behind them for a moment. It does not blink back in.
    const held = (want === 'lead' || (want === 'cat' && !cab)) && chase !== null && this.chaseClearFor < CHASE.clearFor;
    const ready = want && chase !== null && !held;
    if (chase?.renderer.lost) this.chaseMix = this.chaseSwoop = 0;
    // The seat is never flown to: a camera coming down into the cab would come through its roof.
    else if (reduced || cab || aloft || scripted || (!ready && (app.view !== 'field' || m.aboard || !!m.shuttle))) {
      // No flight: one picture gives way to the other.
      this.chaseMix = ready ? Math.min(1, this.chaseMix + dt * 4) : Math.max(0, this.chaseMix - dt * (reduced ? 4 : 6));
      this.chaseSwoop = ready || this.chaseMix > 0 ? 1 : 0;
    } else {
      this.chaseSwoop = ready ? Math.min(1, this.chaseSwoop + dt / CHASE.swoop) : Math.max(0, this.chaseSwoop - dt / CHASE.swoop);
      this.chaseMix = smoothstep(0.02, CHASE.handover, this.chaseSwoop);
    }

    const cam = this.cameras.main;
    const played = c.owner === 'moxie';
    const lead = this.chaseSubject === 'lead';
    // The view from outside the snowcat is the Lead's follow camera on a bigger machine: the same boom, the same
    // way round whatever is behind it, the same giving way to the view from above where there is no room at all.
    const outside = cat && !cab;
    const follow = lead || outside;
    // What the rules know of how the machine is moving goes onto its pose: the belts, the lean, the dash.
    const moving = s.player.mode === 'snowcat' ? catMotion(s) : null;
    let catPose: Partial<SnowcatPose> | null = null;
    this.cabinAboard = null;
    if (moving) {
      catPose = {};
      if (moving.speed !== undefined) catPose.speed = moving.speed;
      if (moving.yawRate !== undefined) catPose.yawRate = moving.yawRate;
      if (moving.throttle !== undefined) catPose.throttle = moving.throttle;
      if (moving.brake !== undefined) catPose.brake = moving.brake;
      if (moving.impact !== undefined) catPose.impact = moving.impact;
      if (moving.heading !== undefined) catPose.heading = moving.heading;
      if (moving.tracks) catPose.tracks = moving.tracks;
    }
    // On the Snowcat Night the machine is lit whoever is or is not at its sticks, carries its blade where the driver
    // has put it, and has the storm's snow lying on it.
    const night = app.heli?.hd.cat ?? null;
    const catScene = cat ? night?.scene ?? null : null;
    if (!night?.saw) this.sawEye = null;
    if (night) {
      catPose = {
        ...(catPose ?? {}), lights: night.morning < 1 || !!moving, beacon: true, blade: night.blade ? -1 : 1, snow: night.snowed, patient: night.aboard.length > 0,
        wiper: night.morning <= 0 && night.leg !== 'done' ? wiperSweep(this.animT) : null,
        // The ice on the screen comes with the storm's snow, and the heater has most of it off by morning.
        frost: night.leg === 'done' ? 0 : night.morning > 0 ? Math.max(0, night.snowed - 0.1) : Math.min(1, 0.2 + night.snowed),
        turbo: night.turbo > 0,
        // Tomas out with the saw: the Lead is still at the sticks.
        operator: s.player.mode === 'snowcat' || night.saw ? 'lead' : null, rearDoor: s.player.mode === 'snowcat' || night.saw ? 0 : 1,
      };
    }
    // Titan's snowcat: by day, its blade where the Lead has put it, Tomas and Moxie in the back on the way up.
    const titanCat = app.heli?.hd.titan?.cat ?? null;
    if (titanCat && !night) {
      const driving = s.player.mode === 'snowcat';
      catPose = { ...(catPose ?? {}), lights: driving, beacon: driving, blade: titanCat.blade ? -1 : 1, operator: driving ? 'lead' : null, rearDoor: driving ? 0 : 1 };
    }
    this.catPose = catPose;
    this.catSeated = false;
    const rodeLift = this.liftShown;
    this.liftShown = false;
    this.titanCast = null;
    this.titanFocus = null;
    this.titanInterior = false;
    this.titanHidden.clear();
    const titanScene = this.chaseSubject === 'titan' ? app.heli?.hd.titan?.scene ?? null : null;
    const replay = this.chaseSubject === 'replay' ? this.replayShown : null;
    if (chase && replay && this.replayNow && (ready || this.chaseMix > 0)) {
      // The replay: the hero camera on the Lead as they were, a frame of the clip at a time.
      const rigStart = performance.now();
      chase.renderer.setDetail(detail);
      chase.renderer.adapt(this.frameMs);
      const k = clipAt(replay.t / Math.max(0.1, replay.length));
      const frame = shotFrame(replay.shot, replay.clip, k, replay.side, this.shotWorld(chase));
      const fx = frame.focus[0] - frame.eye[0], fy = frame.focus[1] - frame.eye[1], fz = frame.focus[2] - frame.eye[2];
      const fl = Math.hypot(fx, fy, fz) || 1;
      chase.rig.seat({
        width: this.scale.width, height: this.scale.height, clear: app.clear,
        eye: frame.eye, forward: [fx / fl, fy / fl, fz / fl], up: [0, 0, 1], yaw: 0, pitch: 0,
        rest: 0, fov: frame.fov, far: 16000,
      });
      this.titanFocus = { x: this.replayNow.x, y: this.replayNow.y };
      // Only the Lead is in a replay: everyone else is held where they stood when it began.
      for (const img of [this.moxie, this.dogShadow]) this.titanHidden.add(img);
      for (const g of this.guests) for (const img of [g.body, g.gear, g.gear2, g.shadow]) this.titanHidden.add(img);
      this.chaseOpen = 1;
      this.chaseBlockedFor = 0;
      this.chaseClearFor = Infinity;
      this.chaseRigMs = performance.now() - rigStart;
    } else if (chase && titanScene && (ready || this.chaseMix > 0)) {
      const rigStart = performance.now();
      chase.renderer.setDetail(detail);
      chase.renderer.adapt(this.frameMs);
      const shot = this.titanShot(titanScene.id, titanScene.t, titanScene.length ?? 10, chase.ground, reduced);
      chase.rig.seat({
        width: this.scale.width, height: this.scale.height, clear: app.clear,
        eye: shot.eye, forward: shot.forward, up: [0, 0, 1], yaw: 0, pitch: 0,
        rest: 0, fov: shot.fov, far: shot.far,
      });
      this.chaseOpen = 1;
      this.chaseBlockedFor = 0;
      this.chaseClearFor = Infinity;
      this.chaseRigMs = performance.now() - rigStart;
    } else if (chase && catScene && night && (ready || this.chaseMix > 0)) {
      // A scene: the camera is the scene's own, and nothing is asked of the follow rig. Most are outside the
      // machine; two are in the back of it, with the machine posed first so the camera sits in it as it lies.
      const rigStart = performance.now();
      chase.renderer.setDetail(detail);
      chase.renderer.adapt(this.frameMs);
      const id = catScene.id;
      const k = catScene.t / catScene.of;
      let shot: CatShot | null = null;
      if (isCabinScene(id)) {
        const morning = id === 'wake';
        this.catPose = {
          ...catPose, view: 'cabin', operator: 'lead', rearDoor: 0,
          cabin: { tomas: morning ? 1 : 0, moxie: morning ? 1 : 0, crew: morning ? [...night.aboard] : [], lead: morning ? 'readying' : 'driving', figures: true },
        };
        const poses = this.machinePoses(chase.ground);
        chase.renderer.poseMachines(poses.snowcats, poses.rescueSleds, this.animT, [s.cat.pos.x, s.cat.pos.y, 0], poses.aircraft);
        const actor = chase.renderer.machines.snowcat('cat');
        if (actor) shot = cabinShot(id, k, actor, reduced);
        // Everyone in the back is drawn solid, Moxie and the people as they are on the snow, where the machine seats them.
        this.cabinAboard = actor && this.catPose.cabin ? { cat: actor, cast: cabinCast(this.catPose.cabin) } : null;
      }
      // The dome lamp in the back: its light is laid a little ahead of the camera, over whoever is in the shot.
      this.cabinLamp = shot && isCabinScene(id) ? { x: shot.eye[0] + shot.forward[0] * 30, y: shot.eye[1] + shot.forward[1] * 30, h: shot.eye[2] + shot.forward[2] * 30 } : null;
      shot ??= catShot(isCabinScene(id) ? 'depart' : id, k, s.cat.pos, Math.atan2(s.cat.facing.y, s.cat.facing.x), chase.ground, reduced);
      chase.rig.seat({
        width: this.scale.width, height: this.scale.height, clear: app.clear,
        eye: shot.eye, forward: shot.forward, up: [0, 0, 1], yaw: 0, pitch: 0,
        rest: 0, fov: shot.fov, far: shot.far,
      });
      this.chaseOpen = 1;
      this.chaseBlockedFor = 0;
      this.chaseClearFor = Infinity;
      this.chaseRigMs = performance.now() - rigStart;
    } else if (chase && cab && (ready || this.chaseMix > 0)) {
      const rigStart = performance.now();
      chase.renderer.setDetail(detail);
      chase.renderer.adapt(this.frameMs);
      // The machine is posed for this frame first, with the cab open to a camera inside it, and the camera is then
      // put exactly where that pose has the driver's eyes: the same lean, the same lurch, not a frame behind them.
      this.catPose = { ...catPose, view: 'cab' };
      const poses = this.machinePoses(chase.ground);
      chase.renderer.poseMachines(poses.snowcats, poses.rescueSleds, this.animT, [s.cat.pos.x, s.cat.pos.y, 0], poses.aircraft);
      const actor = chase.renderer.machines.snowcat('cat');
      if (actor) {
        chase.rig.seat({
          width: this.scale.width,
          height: this.scale.height,
          clear: app.clear,
          eye: actor.eye,
          forward: actor.forward,
          up: actor.up,
          yaw: app.cabLook.yaw,
          pitch: app.cabLook.pitch,
        });
        this.catSeated = true;
        this.chaseOpen = 1;
        this.chaseBlockedFor = 0;
        this.chaseClearFor = Infinity;
      } else this.chaseMix = 0;
      this.chaseRigMs = performance.now() - rigStart;
    } else if (chase && aloft && (ready || this.chaseMix > 0) && app.heli) {
      const rigStart = performance.now();
      chase.renderer.setDetail(detail);
      chase.renderer.adapt(this.frameMs);
      const hd = app.heli.hd;
      const flown = drawnCraft(hd.heli, hd.region) ?? { ...hd.heli.pos, heading: hd.heli.heading, agl: hd.heli.agl };
      // Drawn, and followed, eased: the corners rounded and the bumps of the country under it taken out.
      const craft = this.flightEase.step(s.paused ? 0 : dt, flown, chase.ground);
      this.flightEased = true;
      // On Titan, once a pad is picked, the camera goes round the aircraft all the way in to it.
      const orbit = titanOrbit(hd);
      // The wide shot is for coming in to the Wild Mountain: from the far end of its valley until the summit is near.
      const peak = hd.stage !== 'flight-out' || orbit ? null : hd.region === 'wild' ? LANDING_ZONES['summit-lz'].pos : hd.region === 'titan' ? TITAN_PADS['titan-summit-lz'].pos : null;
      this.heliShot.step({
        dt: s.paused ? 0 : dt,
        mode: this.frontSeat(hd, s) ? 'cabin' : 'exterior',
        x: craft.x, y: craft.y, heading: craft.heading, agl: craft.agl,
        ground: chase.ground,
        peak,
        // Hovering at the summit for the route board: look down the mountain at the lines on offer.
        overlook: (hd.region === 'wild' && hd.stage === 'flight-out' && hd.routes.length > 0 && !hd.route && hd.heli.phase === 'hover') || (hd.region === 'titan' && !!hd.titan?.board),
        orbit,
        reduced,
      });
      const shot = this.heliShot;
      chase.rig.seat({
        width: this.scale.width, height: this.scale.height, clear: app.clear,
        eye: shot.eye, forward: shot.forward, up: [0, 0, 1], yaw: 0, pitch: 0,
        rest: 0, fov: shot.fov, far: shot.far,
      });
      this.chaseOpen = 1;
      this.chaseBlockedFor = 0;
      this.chaseClearFor = Infinity;
      this.chaseRigMs = performance.now() - rigStart;
    } else if (chase && chase.lift && lead && s.dayOff && this.leadTransit?.id === 'summit-express' && this.leadTransit.passenger && (ready || held || this.chaseMix > 0)) {
      // On the chair the camera is the lift's own: it rides behind the chair and clear of the towers, and does not go
      // looking for a way round each one as the follow camera on the snow would.
      const rigStart = performance.now();
      chase.renderer.setDetail(detail);
      chase.renderer.adapt(this.frameMs);
      const lift = LIFTS['summit-express'];
      const chair = this.leadTransit.passenger;
      const along = lift.path[0].y + (lift.path[1].y - lift.path[0].y) * clamp(chair.elapsed / lift.duration, 0, 1);
      const liftLine = chase.lift;
      const cableAt = (y: number): number => liftLine.cable(y, -1)[2];
      const [cx, cy, rope] = chase.lift.cable(along, -1);
      const far = chase.lift.cable(along, 1);
      const carrier = this.figureSize();
      const place = pelvisPlace(lift.capacity, chair.slot, carrier);
      const heading = Math.atan2(lift.top.y - lift.base.y, lift.top.x - lift.base.x);
      // The towers stand between the two ropes: the camera keeps to this rope's own side of them.
      const out = (cx - far[0]) * -Math.sin(heading) + (cy - far[1]) * Math.cos(heading) >= 0 ? 1 : -1;
      const shot = this.liftShot;
      if (!rodeLift) shot.snap();
      shot.step({
        dt: s.paused ? 0 : dt,
        x: cx + CHAIR_FRAME.forward.x * place.along + CHAIR_FRAME.across.x * place.across,
        y: cy + CHAIR_FRAME.forward.y * place.along + CHAIR_FRAME.across.y * place.across,
        // The rope ahead of the chair and behind it is known: the camera's height is taken along it.
        height: (d) => (d === 0 ? rope : cableAt(along + Math.sin(heading) * d)) - 4 - place.drop,
        heading, out,
        speed: Math.hypot(lift.top.x - lift.base.x, lift.top.y - lift.base.y) / lift.duration,
        ground: chase.ground,
        aspect: this.scale.width / Math.max(1, this.scale.height),
        figure: FIGURE.follow,
      });
      chase.rig.seat({
        width: this.scale.width, height: this.scale.height, clear: app.clear,
        eye: shot.eye, forward: shot.forward, up: [0, 0, 1], yaw: 0, pitch: 0,
        rest: 0, fov: shot.fov, far: shot.far,
      });
      this.liftShown = true;
      this.chaseOpen = 1;
      this.chaseBlockedFor = 0;
      this.chaseClearFor = Infinity;
      this.chaseRigMs = performance.now() - rigStart;
    } else if (chase && lead && night?.saw && sawing(night) && (ready || held || this.chaseMix > 0)) {
      // Tomas at the trunk with the saw: shot across the trunk from him, so he faces the camera over it, stood there
      // for the whole of each cut so the chain, the chips and the round coming off are all in it, never by the machine.
      const rigStart = performance.now();
      chase.renderer.setDetail(detail);
      chase.renderer.adapt(this.frameMs);
      const out = night.saw;
      const w = night.windfalls[out.windfall];
      // The cut he is in, or the next one he is walking to.
      const cut = out.at ?? Math.max(0, w.done.findIndex((d) => !d));
      const key = w.id * 64 + cut;
      if (this.sawEye?.id !== key) {
        const centre = windfallPoint(w, w.cuts[cut]);
        // Across the trunk from the side he is cutting from: he may have climbed over to the far side.
        const his = out.from ?? out.side;
        const away = -(his || Math.sign(windfallFrame(w, s.player.pos).u) || 1);
        const stand = sawStand(w, cut, his);
        const him = { ...stand, z: chase.ground(stand.x, stand.y) + SAW_SHOT.chest };
        // Room for the lens: out of the standing trees' crowns, and out of this pine's own limbs but where it is limbed bare.
        const room = (x: number, y: number, z: number): boolean => {
          if (!chase.rig.roomFor(x, y, z)) return false;
          if (w.cleared) return true;
          const f = windfallFrame(w, { x, y });
          return !inFallenBoughs(f.u, f.c, z - chase.ground(x, y), -w.open, w.far, w.cuts[cut]);
        };
        this.sawEye = { id: key, eye: sawShotEye(centre, { x: w.along.x * away, y: w.along.y * away }, { ...out.cat, heading: out.heading }, chase.ground, (a, h, b, z) => chase.rig.lineVisible(a, h, b, z), room, him) };
      }
      const at = out.at !== null ? windfallPoint(w, w.cuts[out.at]) : s.player.pos;
      const lookAt = { x: (at.x + s.player.pos.x) / 2, y: (at.y + s.player.pos.y) / 2 };
      const shot = sawShot(this.sawEye.eye, { ...lookAt, z: chase.ground(lookAt.x, lookAt.y) + SAW_SHOT.look });
      chase.rig.seat({
        width: this.scale.width, height: this.scale.height, clear: app.clear,
        eye: shot.eye, forward: shot.forward, up: [0, 0, 1], yaw: 0, pitch: 0,
        rest: 0, fov: shot.fov, far: shot.far,
      });
      this.chaseOpen = 1;
      this.chaseBlockedFor = 0;
      this.chaseClearFor = Infinity;
      this.chaseRigMs = performance.now() - rigStart;
    } else if (chase && (ready || held || this.chaseMix > 0)) {
      const rigStart = performance.now();
      const d = c.moxie;
      const dogJump = s.moxie.height ?? (played ? d.jumpHeight : 0);
      const jump = played && !lead ? Math.max(0, dogJump) : 0;
      if (dogJump !== this.chaseJump) this.chaseRise = dogJump - this.chaseJump;
      this.chaseJump = dogJump;
      chase.renderer.setDetail(detail);
      chase.renderer.adapt(this.frameMs);
      const p = s.player;
      // Where the Lead's camera looks is the App's to say (`LeadFollowRig`): behind the Lead whichever way they are
      // going, plus what the right stick and a rear glance add. It is drawn here as given, not worked out again.
      const view = app.leadRig;
      const driving = p.mode === 'snowmobile';
      const motion = driving ? s.snowmobile.motion : undefined;
      const chair = lead && s.dayOff && this.leadTransit?.id === 'summit-express' ? this.leadTransit.passenger : null;
      const lift = LIFTS['summit-express'];
      const speed = chair ? lift.speed : outside ? Math.abs(app.catGauge.speed)
        : lead ? (p.mode === 'ski' && !p.hike ? p.ride?.speed ?? 0 : motion?.speed ?? 0) : played ? d.speed : this.moxieSpeed;
      const heading = chair ? Math.atan2(lift.top.y - lift.base.y, lift.top.x - lift.base.x) : view.yaw;
      // Seated, the camera frames the Lead on their own seat of the chair: the boots hang about a lower leg under the bench.
      let seatAt: Vec | null = null;
      let chairClearance: number | null = null;
      if (chair && chase.lift) {
        const [cx, cy, rope] = chase.lift.cable(lift.path[0].y + (lift.path[1].y - lift.path[0].y) * clamp(chair.elapsed / lift.duration, 0, 1), -1);
        const carrier = this.figureSize();
        const place = pelvisPlace(lift.capacity, chair.slot, carrier);
        seatAt = { x: cx + CHAIR_FRAME.forward.x * place.along + CHAIR_FRAME.across.x * place.across, y: cy + CHAIR_FRAME.forward.y * place.along + CHAIR_FRAME.across.y * place.across };
        chairClearance = Math.max(0, rope - 4 - place.drop - 12 * CHAIR_SEAT.body * carrier - chase.ground(seatAt.x, seatAt.y));
      }
      // On skis or a board the Lead's own momentum frames the shot: how high they are, how low, and where they are going.
      const riding = lead && !chair && p.mode === 'ski' && !p.hike && p.ride ? rideMotion(p.ride) : null;
      const sampleGroup = lead && app.now >= this.groupSampleAt;
      let group = { room: 0, side: 0, ahead: 0 };
      if (lead) {
        if (sampleGroup) {
          this.groupSampleAt = app.now + 0.14;
          const h = chase.ground(p.pos.x, p.pos.y) + 35 * FIGURE.follow;
          const range = 350 + 330 * s.weather.visibility;
          this.nearbyRiders = groupRiders(s).filter(({ pos, dog }) =>
            dist(p.pos, pos) <= range && chase.rig.lineVisible(p.pos, h, pos, chase.ground(pos.x, pos.y) + (dog ? 17 : 32) * FIGURE.follow));
        }
        // A glance behind is a look, not a reframing: the group is framed for the way the camera will be looking again.
        group = groupFrame(p.pos, heading + (view.glancing ? 0 : view.orbit) + chase.rig.swing, this.nearbyRiders);
      }
      // Under the tunnel's roof the camera comes down behind the sled, inside with it.
      const onRiver = driving && s.heliDrop?.region === 'river';
      this.underRoof = onRiver ? underRoof(p.pos.x, p.pos.y) : 0;
      this.nearRoof += ((onRiver ? nearRoof(p.pos.x, p.pos.y) : 0) - this.nearRoof) * (1 - Math.exp(-dt * 9));
      // First-Person: the lens at the eyes of whoever is played, on foot, skis or a board, or Moxie on her own feet.
      // Not on a machine or a chair, not with the saw, and not down in a crash, which the camera behind films.
      const eyes: EyesOf | null = lead && !outside && !chair && !driving && want === 'lead' && app.leadCamera === 'first' && !this.leadTumbleNow && !(p.ride?.down ?? 0) ? 'lead'
        : played && !lead && want === 'moxie' && app.settings.moxieEyes && c.camera === 'follow' && !m.aboard ? 'moxie' : null;
      if (eyes !== this.eyesOf) {
        this.eyeYaw = null;
        this.dogEyes.reset();
      }
      this.eyesOf = eyes;
      if (eyes) {
        const rideHeading = p.ride && p.mode === 'ski' && !p.hike ? p.ride.heading : null;
        const wantYaw = eyes === 'moxie' ? d.heading + d.cameraYaw
          : (rideHeading !== null ? blendAngle(rideHeading, view.yaw, EYES.lead.toFall) : view.yaw) + view.orbit;
        const input = {
          who: eyes, x: eyes === 'lead' ? p.pos.x : m.pos.x, y: eyes === 'lead' ? p.pos.y : m.pos.y, ground: chase.ground,
          yaw: wantYaw, tilt: eyes === 'lead' ? -view.pitch : d.cameraPitch ?? 0,
          air: eyes === 'lead' ? riding?.air?.height ?? 0 : Math.max(0, dogJump),
          // Down a tree well the eyes are as low as a tuck's, just over the snow.
          tuck: eyes === 'lead' ? (this.leadSunk() > 0 ? 1 : riding?.tuck ?? 0) : 0, lean: eyes === 'lead' ? p.ride?.lean ?? 0 : 0,
          speed, time: this.animT, reduced,
        };
        let shot: EyeShot;
        if (eyes === 'moxie') {
          // Her eyes ride on springs: the turn, a bump in the snow and the tip down a slope are taken by her neck.
          shot = this.dogEyes.shot(input, s.paused ? 0 : dt);
          this.eyeYaw = this.dogEyes.look;
        } else {
          this.eyeYaw = this.eyeYaw === null || reduced ? wantYaw : easeLook(this.eyeYaw, wantYaw, dt);
          shot = eyeShot({ ...input, yaw: this.eyeYaw });
        }
        this.eyeNow = shot;
        chase.rig.seat({
          width: this.scale.width, height: this.scale.height, clear: app.clear,
          eye: shot.eye, forward: shot.forward, up: shot.up, yaw: 0, pitch: 0, rest: 0, fov: shot.fov, far: shot.far,
        });
      } else {
        this.eyeNow = null;
      }
      if (!eyes) chase.rig.step({
        dt,
        width: this.scale.width,
        height: this.scale.height,
        clear: app.clear,
        pos: outside ? s.cat.pos : lead ? seatAt ?? p.pos : m.pos,
        heading: follow ? heading : played ? d.heading : Math.atan2(m.facing.y, m.facing.x),
        speed,
        // Beside a hole in the trestle, and down one, the camera stays with the deck: the drawn snow dips there and the sled's runners do not.
        jump: outside ? 0 : lead ? chairClearance ?? (motion ? motion.clearance + this.deckOver(p.pos, chase.ground) : null) ?? riding?.air?.height ?? 0 : jump,
        orbit: follow ? view.orbit : played ? d.cameraYaw : 0,
        distance: !follow && played ? d.cameraDistance : undefined,
        tilt: !follow && played ? d.cameraPitch : undefined,
        lead: outside ? {
          groupRoom: 0, groupSide: 0, groupAhead: 0, pitch: view.pitch, bank: 0, direct: true, vehicle: 1, machine: CAT_SHOT,
          distance: app.settings.gamepad.followDistance,
        } : lead ? {
          groupRoom: group.room, groupSide: group.side, groupAhead: group.ahead, pitch: view.pitch - TUNNEL_SHOT.pitch * this.nearRoof,
          bank: driving ? 0 : (p.ride?.lean ?? 0) * 0.028, direct: true, vehicle: driving ? 1 : 0,
          distance: app.settings.gamepad.followDistance * (1 - TUNNEL_SHOT.closer * this.nearRoof),
          // On skis or a board the camera comes in on a fast Lead rather than standing back from them, on every mountain.
          close: riding && !driving ? 1 : 0,
          ...(riding && p.ride ? { ride: { travel: p.ride.heading, tuck: riding.tuck, compression: riding.compression } } : {}),
        } : undefined,
        reduced,
        swoop: this.chaseSwoop,
        field: { x: cam.midPoint.x, y: cam.midPoint.y, zoom: cam.zoom },
        // People are drawn smaller in the follow camera; it stands in by as much (see figure-scale.ts).
        figure: FIGURE.follow,
      });
      if (!chase.rig.safe) {
        // The picture fades a little; a reduced-motion one gives way at once as before. Moxie's used to give way at once
        // too, and hers is pinned far more often than the Lead's: she noses under leaning trunks and in among boulders,
        // and every pinned frame showed as a flash of the field view.
        this.chaseOpen = !reduced ? Math.max(0, this.chaseOpen - dt * CHASE.dim) : 0;
        // A trunk passing behind a rider is gone in a frame or two. Anything that lasts sends the camera up, to come back down properly.
        this.chaseBlockedFor += dt;
        if (follow && this.chaseBlockedFor >= CHASE.blockedFor) this.chaseSwoop = this.chaseClearFor = 0;
      } else {
        this.chaseBlockedFor = 0;
        // Back from a moment with no shot, the picture is let in over a few frames. It is never there one frame and gone the next.
        this.chaseOpen = !reduced ? Math.min(1, this.chaseOpen + dt * CHASE.reopen) : 1;
        if (follow) this.chaseClearFor += dt;
      }
      this.chaseMix *= this.chaseOpen;
      if (sampleGroup) app.leadAwareness = this.chaseSwoop > 0.85 && chase.rig.safe ? groupAwareness(this.nearbyRiders, (pos, dog) => {
        const rig = chase.rig;
        const z = chase.ground(pos.x, pos.y) + (dog ? 17 : 32);
        const projected = rig.project(pos.x, pos.y, z);
        if (projected.visible || !rig.lineVisible({ x: rig.eye[0], y: rig.eye[1] }, rig.eye[2], pos, z)) return null;
        const dx = pos.x - p.pos.x, dy = pos.y - p.pos.y;
        const c = Math.cos(rig.viewYaw), s = Math.sin(rig.viewYaw);
        if (dx * c + dy * s < 0) return 'behind';
        if (projected.x < 0) return 'left';
        return projected.x > rig.width ? 'right' : 'ahead';
      }) : '';
      this.chaseRigMs = performance.now() - rigStart;
    } else {
      chase?.rig.snap();
      this.eyesOf = null;
      this.eyeNow = null;
    }
    const on = this.chasing;
    // The view from outside the snowcat is Third-Person Follow on the machine: the right stick orbits it, a look
    // behind looks behind, and what the hands hold is read against it, all as they are for the Lead on foot.
    app.leadFollowActive = on && ((lead && want === 'lead') || (outside && want === 'cat'));
    app.leadFollowMix = app.leadFollowActive ? this.chaseMix : 0;
    app.leadFollowSwing = app.leadFollowActive && chase ? chase.rig.swing : 0;
    app.leadCloseIn = app.leadFollowActive && chase ? chase.rig.closeness : 0;
    app.catView = on && cat && want === 'cat' && (this.catSeated || outside) ? { mode: this.catSeat, mix: this.chaseMix } : { mode: null, mix: 0 };
    // Why the camera the player picked is not the one on screen, where that is so and is not about to change by itself.
    app.leadFollowHold = c.owner === 'moxie' || app.view !== 'field' ? ''
      : s.player.mode === 'snowcat' ? (want !== 'cat' ? ''
        : !chase && this.chaseBuilder ? "Preparing the snowcat's camera…"
        : held ? 'No room for the camera outside the snowcat here: it is back as soon as there is.' : '')
      : !onTheSnow(app.leadCamera) || want === 'heli' || want === 'replay' || want === 'titan' ? ''
      : want !== 'lead' ? (s.dayOff || s.phase === 'briefing' || s.phase === 'debrief' || this.chaseFailed ? '' : 'Riding along: the follow camera is back when you step off.')
      : !chase && this.chaseBuilder ? 'Preparing the follow camera…'
      : held ? 'No room for the follow camera here: it is back as soon as there is.' : '';
    if (!app.leadFollowActive || !lead) {
      app.leadAwareness = '';
      this.groupSampleAt = -Infinity;
    }
    cam.setAlpha(1 - this.chaseMix);
    chaseCamera.active = on;
    chaseCamera.yaw = on && chase ? chase.rig.viewYaw : -Math.PI / 2;
    chaseCamera.mapYaw = wrap(chaseCamera.yaw + Math.PI / 2);
    // The sticks are read against the picture the player is actually looking at: north up whenever it is the field view.
    if (played && app.view === 'field') app.reportDogCamera(lead ? -Math.PI / 2 : chaseCamera.yaw);
  }

  /**
   * A Titan Mountain scene's camera for this frame, and whatever it draws itself: on the resort pad the gear going
   * into the basket, everyone climbing in and buckling up on the bench; on the top pad the swing out over the fall
   * line and back; on the Après patio the two of them at lunch with Moxie at their feet.
   */
  private titanShot(id: string, t: number, length: number, ground: (x: number, y: number) => number, reduced: boolean): TitanShot {
    const app = this.app;
    const sim = app.heli!;
    const hd = sim.hd;
    const s = app.sim.state;
    const size = Math.abs(this.player.scaleY) * CHARACTER_ATLAS.resolution || 1;
    const prop = this.actorScale() * this.figureSize();
    const cast: TitanCast = { size, prop, seats: [], dog: null, props: [] };
    this.titanCast = cast;
    const tomasIndex = s.guests.findIndex((g) => g.look === 'tomas');
    const tomasView = tomasIndex >= 0 ? this.guests[tomasIndex] : undefined;
    const tomas = hd.guests.find((g) => g.name === 'Tomas');
    if (id === 'board') {
      const drawn = drawnCraft(hd.heli, hd.region);
      // On its skids where the hull is drawn standing, on the highest snow under them: the bench, who sits on it,
      // Moxie on the floor and the camera all go up with it, not on the snow under its middle.
      const craft: CraftFrame = craftFrame(drawn ?? { x: hd.heli.pos.x, y: hd.heli.pos.y, heading: hd.heli.heading, agl: 0 }, ground);
      const b = titanBoarding(t);
      const C = AIRCRAFT_CABIN;
      for (const who of ['tomas', 'lead'] as const) {
        if (!b.aboard[who]) continue;
        // Back on the backrest, thighs on the cushion, boots on the floor: placed by their own seated body.
        const j = riderJoints(who, 'foot', 0, 'aboard', 0, 0);
        const [hx, hy, hz] = cabinSeat(who === 'lead' ? C.lead : C.tomas, j.hips.z - Math.min(j.soles[0].z, j.soles[1].z), size);
        const [x, y, z] = craftPoint(craft, hx, hy, hz);
        cast.seats.push({ look: who, x, y, z, facing: craft.heading, harness: b.belted[who], pose: 'aboard' });
      }
      if (b.aboard.moxie) {
        const [x, y, z] = craftPoint(craft, C.dog.x, C.dog.y, C.floor);
        cast.dog = { x, y, z, heading: craft.heading + C.dog.heading, gait: C.dog.gait, shadow: 0 };
      }
      // Carried to the basket: Tomas's skis on his shoulder, the Lead's board under the arm.
      if (b.carrying.tomas && tomas) cast.props.push({ kind: 'skis', x: tomas.pos.x, y: tomas.pos.y, z: ground(tomas.pos.x, tomas.pos.y), yaw: Math.atan2(tomas.facing.y, tomas.facing.x) });
      if (b.carrying.lead) cast.props.push({ kind: 'board', x: s.player.pos.x, y: s.player.pos.y, z: ground(s.player.pos.x, s.player.pos.y), yaw: Math.atan2(s.player.facing.y, s.player.facing.x) });
      const shot = b.shot;
      const [from, to] = shot === 'gear' ? [0, TITAN_BOARD.shots[0]] : shot === 'door' ? [TITAN_BOARD.shots[0], TITAN_BOARD.shots[1]] : [TITAN_BOARD.shots[1], length];
      this.titanInterior = shot === 'cabin';
      this.titanDoor = titanDoorOpen(t);
      this.titanFocus = { x: craft.x, y: craft.y };
      return boardShot(shot, (t - from) / Math.max(0.1, to - from), craft, ground, reduced);
    }
    if (id === 'lunch') {
      const table = TITAN_APRES.table;
      const deck = apresDeckTop(ground);
      const F = APRES_FURNITURE;
      for (const [look, side] of [['lead', -1], ['tomas', 1]] as const) {
        cast.seats.push({ look, x: table.x + side * 9.4, y: table.y, z: deck + F.chair.seat, facing: side < 0 ? 0 : Math.PI, harness: false, pose: 'seated' });
      }
      const dog = { x: table.x - 2, y: table.y + 10 };
      cast.dog = { x: dog.x, y: dog.y, z: deck, heading: Math.PI / 2, gait: 'down', shadow: 0.6 };
      const top = deck + F.table.top;
      cast.props.push(
        { kind: 'beer', x: table.x - 4.2, y: table.y - 2.4, z: top, yaw: Math.PI },
        { kind: 'burger', x: table.x - 3.4, y: table.y + 2.6, z: top, yaw: 0 },
        { kind: 'beer', x: table.x + 4.2, y: table.y + 2.4, z: top, yaw: 0 },
        { kind: 'burger', x: table.x + 3.4, y: table.y - 2.6, z: top, yaw: Math.PI },
        { kind: 'treat', x: dog.x, y: dog.y + 8.5, z: deck, yaw: 0.4 },
      );
      for (const img of [this.player, this.playerShadow, this.moxie, this.dogShadow]) this.titanHidden.add(img);
      if (tomasView) for (const img of [tomasView.body, tomasView.gear, tomasView.gear2, tomasView.shadow]) this.titanHidden.add(img);
      this.titanFocus = { x: table.x, y: table.y };
      return lunchShot(t / Math.max(0.1, length), table, deck, reduced);
    }
    // The reveal on the top pad: the cast is on the snow where the map has them.
    this.titanCast = null;
    const t0 = hd.titan;
    const pad = t0?.pad ? TITAN_PADS[t0.pad].pos : s.player.pos;
    const line = TITAN_LINES.find((l) => l.id === t0?.line)?.line;
    let fall = Math.PI / 2;
    if (line?.length) {
      const ahead = line.find((p) => Math.hypot(p.x - line[0].x, p.y - line[0].y) > 150) ?? line[line.length - 1];
      fall = Math.atan2(ahead.y - line[0].y, ahead.x - line[0].x);
    }
    this.titanFocus = { ...s.player.pos };
    return revealShot(t / Math.max(0.1, length), pad, s.player.pos, fall, ground, reduced);
  }

  /** Her gait for the solid figure: the rules' own while she is played, read off her state while she works by herself. */
  private chaseGait(s: MissionState): DogGait {
    const m = s.moxie;
    if (s.control.owner === 'moxie') return s.control.moxie.gait;
    // Following on her own: in the air off a lip or a mogul, or bounding through the snow in a dive.
    if ((m.height ?? 0) > 0) return 'jump';
    if ((m.height ?? 0) < 0) return 'bound';
    const barking = m.barkAge < 0.55;
    if (m.state === 'alert') return barking ? 'bark' : 'dig';
    if (m.state === 'interest' || m.state === 'clue') return barking ? 'bark' : 'sniff';
    // Planted across the Lead's line above a cliff, barking the Lead off it.
    if (!m.moving && this.app.heli?.hd.guard) return barking ? 'bark' : 'idle';
    if (!m.moving) return this.animT - this.dogLastMoveAt > 1.65 ? 'sit' : 'idle';
    const surface = this.app.sim.snow.surfaceAt(m.pos);
    if (surface === 'deep' && this.moxieSpeed > 42) return 'bound';
    return this.moxieSpeed > 76 ? 'run' : this.moxieSpeed > 28 ? 'trot' : 'walk';
  }

  /** Just before the scene is drawn: the follow camera's picture of this frame, from the scene as it now stands. */
  private drawChase(): void {
    const chase = this.chase;
    if (!chase) return;
    const renderer = chase.renderer;
    const showing = this.chaseMix > 0 && !renderer.lost;
    if ((renderer.canvas.style.visibility !== 'hidden') !== showing) renderer.canvas.style.visibility = showing ? 'visible' : 'hidden';
    if (!showing) {
      this.chaseFrame = null;
      this.app.rotorEar = undefined;
      return;
    }
    const frame = this.composeChase(chase);
    renderer.resize(this.scale.width, this.scale.height, window.devicePixelRatio || 1);
    renderer.render(frame);
    this.chaseFrame = frame;
  }

  private composeChase(chase: Chase): ChaseFrame {
    const app = this.app;
    const s = app.sim.state;
    const m = s.moxie;
    const d = s.control.moxie;
    const played = s.control.owner === 'moxie';
    const reduced = app.settings.reducedMotion;
    const low = app.settings.terrain === 'low' || this.terrainProbe.software;
    const ground = chase.ground;
    const cat = this.chaseSubject === 'cat';
    const replayed = this.chaseSubject === 'replay';
    const lead = this.chaseSubject === 'lead' || cat || replayed;
    const hdNow = this.chaseSubject === 'heli' ? app.heli?.hd ?? null : null;
    const flownCraft = hdNow ? drawnCraft(hdNow.heli, hdNow.region) : null;
    const craft = flownCraft && this.flightEased ? this.flightEase : flownCraft;
    const at = (this.chaseSubject === 'titan' || replayed) && this.titanFocus ? this.titanFocus : craft ? { x: craft.x, y: craft.y } : cat ? s.cat.pos : lead ? s.player.pos : m.pos;
    const mounted = s.player.mode === 'snowmobile';
    const motion = s.snowmobile.motion;
    const parked = s.tour?.parkedSled ?? s.dayOff?.rescue?.parked;
    const sled = parked ?? s.snowmobile;
    const recoveryTow = s.snowmobile.recovery?.rope.hitched;
    const dig = s.player.channel?.kind === 'shovel-snowmobile' ? s.player.channel : null;
    const sledInView = (mounted || this.snowmobile.visible) && dist(at, sled.pos) < CHASE.sprites;
    // Through the trestle: nose down into the hole it went through.
    const fell = s.heliDrop?.road?.fell ? clamp(s.heliDrop.road.fell.t * 4, 0, 1) : 0;
    const pose: SnowmobilePose | null = sledInView ? {
      id: parked ? 'tomas-parked' : 'lead',
      x: sled.pos.x, y: sled.pos.y,
      heading: parked ? 0 : Math.atan2(s.snowmobile.facing.y, s.snowmobile.facing.x),
      speed: mounted || recoveryTow ? motion?.forward ?? 0 : 0, rider: mounted ? 'lead' : null,
      roll: parked || !motion ? undefined : fell ? 0.5 * fell : motion.status === 'tipped' ? motion.tipped * 1.48 : clamp(motion.roll, -.68, .68),
      pitch: parked || !motion ? undefined : fell ? -0.66 * fell : clamp(motion.pitch, -.66, .66),
      ...leadSnowmobileLoad(parked ? undefined : motion, mounted, dig ? dig.elapsed / dig.duration : 0),
      wheelie: mounted && !parked ? motion?.wheelie ?? 0 : 0,
      steering: mounted ? motion?.steer : 0, airHeight: mounted ? (motion?.clearance ?? 0) + (fell ? 0 : this.deckOver(sled.pos, ground)) : 0,
      throttle: mounted ? motion?.throttle : 0, brake: mounted ? motion?.brake : 0,
      powder: motion?.snow === 'deep' ? 1 : motion?.snow === 'soft' ? .5 : 0,
      impact: mounted && app.now - this.sledImpactAt < .16 ? this.sledImpact : 0,
      cargo: !m.aboard, reduced,
    } : null;
    const rack = m.aboard && mounted && pose ? snowmobileRack(pose, ground(pose.x, pose.y)) : null;
    const sledDog = !!rack;
    const base = rack?.z ?? ground(m.pos.x, m.pos.y) + this.boardStep(m.pos.x, m.pos.y, ground);
    const heading = rack && pose ? pose.heading : played ? d.heading : Math.atan2(m.facing.y, m.facing.x);
    // Clipped in aboard the helicopter she is not on the snow: nothing of her is drawn under it.
    // In the back of the snowcat she is drawn where the machine has her (below), not where the map has her.
    // Not in a replay of the Lead: she is wherever she is now, not where she was then.
    const solid = !this.cabinAboard && !this.titanCast?.dog && !replayed && (!m.aboard || sledDog) && !app.heli?.hd.moxieAboard && dist(at, m.pos) < CHASE.sprites && this.eyesOf !== 'moxie';
    // Over the snow in a leap, or under it (negative) in a dive: the solid dog is drawn there, and the snow hides her.
    const jump = m.height ?? (played ? d.jumpHeight : 0);
    const rideDt = s.paused ? 0 : Math.min(0.1, this.game.loop.delta / 1000);
    if (solid) {
      chase.mesh.build({
        gait: sledDog ? 'sit' : this.chaseGait(s),
        phase: this.moxieStride % 1,
        speed: played ? d.speed : this.moxieSpeed,
        jump,
        rise: this.chaseRise,
        time: this.animT,
        heading,
        reduced,
        ground: (dx, dy) => sledDog ? 0 : ground(m.pos.x + dx, m.pos.y + dy) - base,
        // The dog is drawn at the size people are against the mountain; on the sled's rack she sits as she always has.
        // Thrown off the fast sled she is the same dog she was on it a moment ago, not half of one; when she will
        // not ride and goes after squirrels instead, the picture eases back to the size she hunts at.
        scale: sledDog ? 1 : roadDogScale(app.heli?.hd.road ?? null),
        trick: d.trick ? { id: d.trick.id, k: dogTrickProgress(d.trick), dir: d.trick.dir } : null,
        // Her ears turn to whoever is calling from under the snow, and to squirrels once the job is done.
        ears: sledDog ? 0 : earTurn(app.heli?.moxieEars()?.toward ?? null, heading),
        act: sledDog ? null : this.dogAct,
        ride: sledDog && motion ? (this.dogRide = stepDogRide(this.dogRide, {
          steer: motion.steer, pace: Math.abs(motion.forward) / SNOWMOBILE_MODE[motion.mode].topSpeed, roll: clamp(motion.roll, -.68, .68), wheelie: motion.wheelie ?? 0,
          accel: this.dogRideAccel(motion.forward, rideDt), suspension: pose?.suspension ?? 0, airborne: motion.status === 'airborne',
        }, rideDt, reduced)) : null,
      });
    }
    // In the back of the snowcat she is the same Moxie she is on the snow, lying on its floor: up and watching
    // through the night, asleep with her chin on her paws in the morning.
    const aboard = this.cabinAboard;
    let cabinDog: { x: number; y: number; ground: number; heading: number; shadow: number; mesh: typeof chase.mesh } | null = null;
    if (aboard) {
      const { cat, cast } = aboard;
      const spot = snowcatPoint(cat, cat.ground, cast.dog.at);
      const facing = cat.heading - cast.dog.yaw;
      chase.mesh.build({
        gait: cast.dog.gait, phase: 0, speed: 0, jump: 0, rise: 0, time: this.animT, heading: facing, reduced,
        ground: () => 0, scale: CABIN_FIGURE.size, trick: null, ears: 0, ride: null,
      });
      cabinDog = { x: spot.x, y: spot.y, ground: spot.z, heading: facing, shadow: 0, mesh: chase.mesh };
    }
    // In a Titan Mountain scene she is where the scene has her: sat on the cabin floor, or lying at their feet on the patio.
    const castDog = this.titanCast?.dog;
    if (castDog && !cabinDog) {
      chase.mesh.build({
        gait: castDog.gait, phase: 0, speed: 0, jump: 0, rise: 0, time: this.animT, heading: castDog.heading, reduced,
        ground: () => 0, scale: FIGURE.follow * FIGURE.dog, trick: null, ears: 0, ride: null,
      });
      cabinDog = { x: castDog.x, y: castDog.y, ground: castDog.z, heading: castDog.heading, shadow: castDog.shadow, mesh: chase.mesh };
    }
    // The riders' picture is repainted as they change pose: it goes across again whenever it has been.
    if (this.chaseSheet < 0 || this.characters.info().painted > 0) {
      this.chaseSheet = 1;
      chase.renderer.setSheet(SHEET.characters, this.textures.get(CHARACTER_ATLAS.key).getSourceImage() as HTMLCanvasElement);
    }
    // Whatever the field view has drawn on the snow, laid on the ground round her.
    if (this.chaseTick++ % (low ? 4 : 2) === 0) {
      const layers = [this.decals, this.rutLayer, this.tracks, this.trails, this.tourLine].filter((layer) => layer.visible);
      chase.overlay.draw(at.x, at.y, layers as unknown as DrawnLayer[]);
    }
    const machines = this.machinePoses(ground);
    // The aircraft is drawn where the camera riding with it has it.
    const flownPose = flownCraft && this.flightEased ? machines.aircraft.find((a) => a.id === 'heli-drop') : undefined;
    if (flownPose) {
      const e = this.flightEase;
      flownPose.x = e.x; flownPose.y = e.y; flownPose.heading = e.heading; flownPose.agl = e.agl;
      // Riding in its cabin, looking forward past Kai: its inside drawn, and the windscreen open to look out through.
      if (hdNow && this.frontSeat(hdNow, s)) {
        flownPose.interior = true;
        flownPose.cockpit = true;
      }
    }
    const resort = chase.region === 'resort';
    const titanDay = app.heli?.hd.titan;
    if (titanDay) {
      const craftPose = machines.aircraft.find((a) => a.id === 'heli-drop');
      if (craftPose) {
        craftPose.interior = this.titanInterior || !!craftPose.cockpit;
        // Seen from inside, the left door slides shut on Kai's word, and until then the pad is out through its gap.
        if (this.titanInterior) {
          craftPose.door = this.titanDoor > 0;
          craftPose.slide = this.titanDoor;
        }
        craftPose.basket = app.heli!.hd.stage === 'flight-out' || app.heli!.hd.stage === 'drop' ? app.heli!.hd.heli.basket ?? 0 : 0;
      }
    }
    this.mirrorScene(chase, solid || !!this.cabinAboard || !!castDog, at, pose ? (mounted ? 'ridden' : 'parked') : null);
    // The helicopter as heard from where the picture is taken: through the shell when the eye is in its cabin.
    const heard = machines.aircraft[0];
    const eye = chase.rig.eye;
    app.rotorEar = rotorHeard(heard ? {
      x: heard.x, y: heard.y, z: ground(heard.x, heard.y) + heard.agl + AIRCRAFT_CABIN.floor * 2 * CRAFT.size, agl: heard.agl, rotor: heard.rotor,
    } : null, { x: eye[0], y: eye[1], z: eye[2] }, !!heard?.interior);

    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const nose = chase.mesh.nose.x;
    // On the Snowcat Night, until the morning, the storm is the weather: harder snow, and blown flat.
    const catStorm = s.heliDrop?.cat && s.heliDrop.cat.morning <= 0 && s.heliDrop.point && !resort ? s.heliDrop.point.storm : null;
    // On Titan Mountain the light snow is thicker and blown harder up top, and the timber takes the edge off both.
    const titanAirHere = resort ? null : this.titanAirNow(at);
    const wind = (catStorm ? catBlow(catStorm.windKmh) : 30 + (s.weather.windKmh + (s.weather.gustKmh ?? 0)) * 3.2) * (reduced ? 0.35 : 1) * (titanAirHere?.blow ?? 1);
    const fall = (70 + s.weather.snowRate * 110) * (reduced ? 0.4 : 1);
    const dt = s.paused ? 0 : Math.min(0.1, this.game.loop.delta / 1000);
    // On the rescue the air fills as the ten minutes go: more flakes, and bigger, until there is little else to see.
    const cabinScene = !!s.heliDrop?.cat?.scene && isCabinScene(s.heliDrop.cat.scene.id);
    const blizzard = catStorm ? catSnow(catStorm.k) : rescueSnow(s.heliDrop?.point && !resort ? s.heliDrop.point.storm.k : 0);
    const light = this.daylightNow(dt);
    // A photochromic lens darkens and clears with the light the patrol are out in; the figures take it next frame.
    setLensLight(lensGlare(light, this.storm));
    return {
      rig: chase.rig,
      time: this.animT,
      storm: this.storm,
      // On the rescue the snow closes in further than the weather's own figure says: the far side of the debris goes.
      visibility: s.weather.visibility * (s.heliDrop?.point && !resort ? rescueSight(s.heliDrop.point.storm.k) : 1),
      cloud: s.weather.cloudCover ?? 0,
      dawn: s.dayOff ? 1 - smoothstep(7.5, 8.5, s.dayOff.hour) : 0,
      light,
      lamp: this.lampNow(at, ground, lead, heading),
      beacon: this.beaconNow(at, ground),
      haze: craft ? this.heliShot.haze : 1,
      // No snow falls in the tunnel, nor in the back of the snowcat.
      flakes: Math.min(FLAKES * CHASE.flakes, snowParticleCount(FLAKES, s.weather, this.quality, low, reduced, 0) * CHASE.flakes * blizzard.count * (titanAirHere?.snow ?? 1)) * (1 - this.underRoof) * (cabinScene ? 0 : 1),
      // From the snowcat's cameras the eye is well back from what it looks at, and a flake drawn to scale is lost.
      flakeSize: blizzard.size * (catStorm && cat ? 2.3 : 1),
      drift: { x: wind * dt, y: wind * 0.22 * dt, z: -fall * dt },
      subject: { x: at.x, y: at.y, h: craft ? ground(at.x, at.y) + craft.agl : cat ? ground(at.x, at.y) + SNOWCAT.bound.height : lead ? ground(at.x, at.y) + 35 * FIGURE.follow : base + 16 * FIGURE.follow, through: (!craft && !cat && !lead) || !!this.sawEye },
      dog: cabinDog ?? { x: rack?.x ?? m.pos.x, y: rack?.y ?? m.pos.y, ground: base, heading, shadow: solid && !sledDog && jump > -2 ? Math.max(0.25, 1 - Math.max(0, jump) * 0.12) : 0, mesh: solid ? chase.mesh : null },
      scent: { x: m.pos.x + cos * nose, y: m.pos.y + sin * nose, strength: played && solid ? clamp(d.clue, 0, 1) : 0 },
      dig: { x: m.pos.x + cos * 13 * FIGURE.follow * FIGURE.dog, y: m.pos.y + sin * 13 * FIGURE.follow * FIGURE.dog, progress: played && solid ? clamp(d.digProgress, 0, 1) : 0 },
      overlay: chase.overlay,
      patch: { x: at.x + chase.rig.forward[0] * (lead ? 86 : 46), y: at.y + chase.rig.forward[1] * (lead ? 86 : 46) },
      // The snowcat and Tomas's machine stay at the resort: on another mountain their positions are the resort's.
      vehicles: machines.tomas && resort ? (pose ? [pose, machines.tomas] : [machines.tomas]) : pose ? [pose] : undefined,
      snowcats: resort || s.heliDrop?.road?.cat || s.heliDrop?.cat || s.heliDrop?.titan ? machines.snowcats : undefined,
      rescueSleds: machines.rescueSleds,
      aircraft: machines.aircraft,
      figures: this.figureBatch,
      gloom: this.storm,
    };
  }

  /**
   * The lamp this frame on the Night Avalanche: the sled's headlight down the road while it is being driven, and on
   * foot the Lead's head-torch or the light on Moxie's collar, a pool round whoever the camera is behind.
   */
  private lampNow(at: Vec, ground: (x: number, y: number) => number, lead: boolean, dogHeading: number): { x: number; y: number; h: number; radius: number; strength: number; reach: number } | null {
    const hd = this.app.heli?.hd;
    if (hd?.cat) {
      // In the back of the machine, the dome lamp: warm, close, over everyone in it, and the brighter the darker it is.
      const dome = hd.cat.scene && isCabinScene(hd.cat.scene.id) ? this.cabinLamp : null;
      if (dome) return { ...dome, radius: 36, strength: 0.5 + 0.9 * hd.cat.dark, reach: 260 };
      // The machine's own lamps down the road while it is driven; on the snow a head-torch, or the light on her collar.
      const dark = this.daylight?.night ?? hd.cat.dark;
      if (dark <= 0.02) return null;
      const st = this.app.sim.state;
      const driving = st.player.mode === 'snowcat';
      const lamp = lampFor(driving ? 'headlight' : 'torch', dark);
      const heading = driving ? Math.atan2(st.cat.facing.y, st.cat.facing.x) : lead ? Math.atan2(st.player.facing.y, st.player.facing.x) : dogHeading;
      const x = at.x + Math.cos(heading) * lamp.ahead;
      const y = at.y + Math.sin(heading) * lamp.ahead;
      // From the driver's seat the pool is the whole windscreen, so what tells night from day is how far the lamps
      // carry: the road and the trees beside it, and the dark standing behind them.
      const seat = driving && this.catSeated;
      return { x, y, h: ground(x, y) + 8, radius: lamp.radius * (driving ? 1.25 : 1), strength: lamp.strength * (seat ? 0.85 : 1), reach: seat ? CAB_LAMP_REACH : lamp.reach };
    }
    if (!hd?.point?.cars) return null;
    const s = this.app.sim.state;
    const dark = this.daylight?.night ?? darkAt(hd.point.seconds);
    const motion = s.snowmobile.motion;
    const driving = (hd.stage === 'road-out' || hd.stage === 'road-back') && !!motion;
    const lamp = lampFor(driving ? 'headlight' : 'torch', dark);
    const heading = driving && motion ? motion.heading : lead ? Math.atan2(s.player.facing.y, s.player.facing.x) : dogHeading;
    const x = at.x + Math.cos(heading) * lamp.ahead;
    const y = at.y + Math.sin(heading) * lamp.ahead;
    return { x, y, h: ground(x, y) + 8, radius: lamp.radius, strength: lamp.strength, reach: lamp.reach };
  }

  /** On the trestle: how far the deck a sled's runners are on stands over the snow as it is drawn there, which dips at the holes. Nothing anywhere else. */
  private deckOver(at: Vec, ground: (x: number, y: number) => number): number {
    if (this.app.sim.state.heliDrop?.region !== 'river') return 0;
    const cut = riverCutAt(at.x, at.y);
    if (!cut || RIVER_ROAD.cuts[cut.cut].kind !== 'bridge' || cut.d > RIVER_ROAD.cuts[cut.cut].wall) return 0;
    return Math.max(0, riverHeight(at.x, at.y, false) - ground(at.x, at.y));
  }

  /** The buried car with its hazard lights going: their glow on the snow this frame, dim from under it and bright once it is dug out. */
  private beaconNow(at: Vec, ground: (x: number, y: number) => number): { x: number; y: number; h: number; radius: number; strength: number } | null {
    const hd = this.app.heli?.hd;
    const p = hd?.point;
    if (hd?.cat) {
      // Parked beside the slide with its beacon turning: the amber of it on the snow is how the machine is found again.
      const st = this.app.sim.state;
      const dark = this.daylight?.night ?? hd.cat.dark;
      if (st.player.mode === 'snowcat' || dark <= 0.02 || dist(at, st.cat.pos) > 1400) return null;
      const still = this.app.settings.reducedMotion || this.app.holdLights;
      const turn = still ? 0.8 : 0.6 + 0.4 * Math.sin(this.animT * 5.4);
      return { x: st.cat.pos.x, y: st.cat.pos.y, h: ground(st.cat.pos.x, st.cat.pos.y) + 30, radius: 230, strength: turn * (0.35 + 0.65 * dark) };
    }
    if (!p?.cars || hd?.region !== 'river') return null;
    const v = p.victims.find((q) => q.tell === 'lights');
    if (!v || dist(at, v.hole) > 1400) return null;
    // Still, for anybody who has asked for less motion: lit and not flashing.
    const glow = hazardGlow(this.app.settings.reducedMotion || this.app.holdLights ? 0.2 : this.animT, v.outAt !== null ? 1 : v.dig);
    const dark = this.daylight?.night ?? darkAt(p.seconds);
    return { x: v.hole.x, y: v.hole.y, h: ground(v.hole.x, v.hole.y) + 3, radius: glow.radius, strength: glow.strength * (0.35 + 0.65 * dark) };
  }

  /**
   * The light this frame: morning for the first run of a Keep Up with Tomas day and a bright clear midday for the
   * runs after it, turning over some seconds on the flight back up; the end of the afternoon under a building storm
   * for Moxie Takes Point and the Valley Road Run; dusk into night for the Night Avalanche; and the snowcat's night
   * and morning. Any other day is lit as it always was.
   */
  private daylightNow(dt: number): Daylight | undefined {
    const hd = this.app.heli?.hd;
    if (hd?.cat) {
      // Dark from the valley road on; then the morning comes up over the scene that ends the night.
      const want: Daylight = { morning: hd.cat.morning, noon: 0, dusk: 0, night: hd.cat.dark };
      this.daylight = this.daylight ? { ...this.daylight } : { ...want };
      const k = 1 - Math.exp(-dt / 1.2);
      this.daylight.morning += (want.morning - this.daylight.morning) * k;
      this.daylight.noon += (want.noon - this.daylight.noon) * k;
      this.daylight.dusk = (this.daylight.dusk ?? 0) + ((want.dusk ?? 0) - (this.daylight.dusk ?? 0)) * k;
      this.daylight.night = (this.daylight.night ?? 0) + ((want.night ?? 0) - (this.daylight.night ?? 0)) * k;
      return this.daylight;
    }
    // The Night Avalanche: the light going all the way through, wherever the sled is.
    if (hd?.point?.cars) {
      // Dusk when the sled leaves and night by the time it is there: it follows the rescue's own clock.
      const want = nightDaylight(darkAt(hd.point.seconds));
      this.daylight = this.daylight ? { ...this.daylight } : { ...want };
      const k = 1 - Math.exp(-dt / 2);
      this.daylight.dusk = (this.daylight.dusk ?? 0) + ((want.dusk ?? 0) - (this.daylight.dusk ?? 0)) * k;
      this.daylight.night = (this.daylight.night ?? 0) + ((want.night ?? 0) - (this.daylight.night ?? 0)) * k;
      return this.daylight;
    }
    if (hd?.point) {
      // A rescue late in the afternoon: the light going all the way through, wherever the aircraft is.
      const want = rescueDaylight(hd.point.storm.k);
      if (!this.daylight) this.daylight = { ...want };
      this.daylight.dusk = (this.daylight.dusk ?? 0) + ((want.dusk ?? 0) - (this.daylight.dusk ?? 0)) * (1 - Math.exp(-dt / 3));
      return this.daylight;
    }
    if (!hd?.tomasDay) {
      this.daylight = null;
      return undefined;
    }
    const want = tomasDaylight(hd.drops, hd.runs.length > 0 || !!hd.tomas?.result);
    if (!this.daylight) this.daylight = { ...want };
    const k = 1 - Math.exp(-dt / 5);
    this.daylight.morning += (want.morning - this.daylight.morning) * k;
    this.daylight.noon += (want.noon - this.daylight.noon) * k;
    return this.daylight;
  }

  /**
   * Every sprite the scene has out goes into the follow camera's picture where it stands on the mountain: riders,
   * guests, vehicles, chairs, posts, flags, thrown snow, shadows and prints. Nothing is drawn a second way, so what
   * the field view shows of the shift, this shows.
   */
  private mirrorScene(chase: Chase, solidDog: boolean, at: Vec, solidSled: 'ridden' | 'parked' | null): void {
    const list = chase.renderer.sprites;
    const rig = chase.rig;
    const ground = chase.ground;
    list.begin(rig);
    const turn = rig.viewYaw + Math.PI / 2;
    const figures = this.figureBatch;
    figures.begin(at.x, at.y, ground(at.x, at.y));
    // The nearest few people are built solid; a crowd further off stays painted.
    const low = this.app.settings.terrain === 'low';
    const figureRange = low ? FIGURES.rangeLow : FIGURES.range;
    const nearest: { img: Img; far: number }[] = [];
    for (const img of this.characters.posed()) {
      if (!img.visible || img.alpha <= 0.98 || this.aloft.has(img)) continue;
      const lift = this.lifted.get(img) ?? 0;
      if (lift > 0 && this.cabled.has(img)) continue;
      const far = Math.hypot(img.x - rig.eye[0], img.y + lift - rig.eye[1]);
      if (Math.hypot(img.x - at.x, img.y + lift - at.y) < figureRange) nearest.push({ img, far });
    }
    nearest.sort((a, b) => a.far - b.far);
    nearest.length = Math.min(nearest.length, low ? FIGURES.maxLow : FIGURES.max);
    const solidFigures = new Map(nearest.map((n) => [n.img, n.far]));
    // Moxie's day off: the squirrels near whoever is played are solid too, each in the pose the hunt has it in.
    const meshed = this.squirrelsMeshed;
    meshed.clear();
    const squirrels = this.huntView?.solids;
    if (squirrels?.length) {
      const near = squirrels.map((q) => ({ q, far: Math.hypot(q.x - at.x, q.y - at.y) })).filter((n) => n.far < SOLID_SQUIRRELS.reach).sort((a, b) => a.far - b.far);
      near.length = Math.min(near.length, low ? SOLID_SQUIRRELS.most / 2 : SOLID_SQUIRRELS.most);
      for (const { q } of near) {
        const mesh = squirrelMesh(q.kind, q.pose);
        if (figures.addMesh(mesh.data, mesh.count, q.x, q.y, ground(q.x, q.y) + q.h, q.size, q.yaw)) meshed.add(q.img);
      }
    }
    // What stands and lies on the snow of a rescue, and the Lead's flags on her day off: solid as well, each in
    // place of its painted figure, so a flag is not a card turned to the lens and a patient is somebody lying there.
    // In the back of the snowcat: the Lead at the sticks, Tomas and the crew on the benches, built as they are on
    // the snow, each set down so their hips are on the seat the machine has for them.
    const aboard = this.cabinAboard;
    if (aboard) {
      for (const seat of aboard.cast.seats) {
        const look: RiderLook = seat.who === 'crew' ? seat.crew ?? 0 : seat.who;
        const facing = aboard.cat.heading - seat.yaw;
        const shape = { look, gear: 'foot' as const, angle: rig.screenAngle(facing), pose: seat.pose, phase: 0, lean: 0 };
        const hips = riderJoints(look, 'foot', 0, seat.pose, 0, 0).hips;
        const size = CABIN_FIGURE.size;
        const spot = snowcatPoint(aboard.cat, aboard.cat.ground, seat.hips);
        const c = Math.cos(facing);
        const sn = Math.sin(facing);
        figures.add(shape, spot.x - (hips.x * c - hips.y * sn) * size, spot.y - (hips.x * sn + hips.y * c) * size, spot.z - hips.z * size, size, turn);
      }
    }
    // A Titan Mountain scene's cast: seated on the cabin's bench or the patio's chairs, set down hips on the seat.
    const titanCast = this.titanCast;
    if (titanCast) {
      for (const seat of titanCast.seats) {
        const shape = { look: seat.look, gear: 'foot' as const, angle: rig.screenAngle(seat.facing), pose: seat.pose, phase: 0, lean: 0 };
        const hips = riderJoints(seat.look, 'foot', 0, seat.pose, 0, 0).hips;
        const c = Math.cos(seat.facing);
        const sn = Math.sin(seat.facing);
        const size = titanCast.size;
        figures.add(shape, seat.x - (hips.x * c - hips.y * sn) * size, seat.y - (hips.x * sn + hips.y * c) * size, seat.z - hips.z * size, size, turn);
        if (seat.harness) {
          const h = titanProp('harness');
          figures.addMesh(h.data, h.count, seat.x, seat.y, seat.z - 12 * titanCast.prop, titanCast.prop, seat.facing);
        }
      }
      for (const p of titanCast.props) {
        const f = titanProp(p.kind);
        figures.addMesh(f.data, f.count, p.x, p.y, p.z, titanCast.prop, p.yaw);
      }
    }
    const stood = this.stoodSolid;
    stood.clear();
    this.rescueSolids = 0;
    // Nearest first: when the batch is full it is what is far off that is left out, never the trunk in front of the
    // blade or the saw in Tomas's hands.
    const near = this.nearSolids;
    near.length = 0;
    for (const f of this.pointView?.solids ?? []) {
      if (Math.abs(f.x - at.x) > CHASE.sprites || Math.abs(f.y - at.y) > CHASE.sprites) continue;
      near.push(f);
    }
    near.sort((a, b) => (a.x - at.x) ** 2 + (a.y - at.y) ** 2 - ((b.x - at.x) ** 2 + (b.y - at.y) ** 2));
    for (const f of near) {
      // Room is kept for the people drawn after these: Tomas at the saw is never what the chips and logs crowd out.
      if (!figures.addMesh(f.mesh.data, f.mesh.count, f.x, f.y, ground(f.x, f.y) + f.lift, f.size, f.yaw, PEOPLE_RESERVE)) continue;
      this.rescueSolids++;
      if (f.img) stood.add(f.img);
    }
    for (const [id, img] of this.huntView?.standing ?? []) {
      if (!img.visible || Math.abs(img.x - at.x) > CHASE.sprites || Math.abs(img.y - at.y) > CHASE.sprites) continue;
      const still = this.app.settings.reducedMotion;
      const flag = flagFigure(still ? 0.2 : (this.animT * 1.1 + id * 0.37) % 1);
      if (figures.addMesh(flag.data, flag.count, img.x, img.y, ground(img.x, img.y), ROCK_FLAG.size, ROCK_FLAG.yaw + (still ? 0 : 0.16 * Math.sin(this.animT * 0.9 + id * 1.7)))) stood.add(img);
    }
    // The Wild Mountain's painted trees and rocks: this camera has stood every one of them up solid already.
    const standing = chase.region === 'wild' ? this.wild?.standing : chase.region === 'titan' ? this.titan?.standing : isRoadRegion(chase.region) ? this.valley?.standing : undefined;
    let leftOut = 0;
    let onTop = 0;
    for (const child of this.children.list) {
      const obj = child as Img;
      if (obj.type !== 'Image' || !obj.visible || obj.alpha <= 0.004 || obj.scrollFactorX === 0 || obj.cameraFilter !== 0) continue;
      if (standing?.has(obj)) {
        leftOut++;
        continue;
      }
      if (this.flat.has(obj) || this.solidArt.has(obj) || meshed.has(obj) || stood.has(obj) || this.titanHidden.has(obj)) continue;
      if (solidDog && (obj === this.moxie || obj === this.dogShadow)) continue;
      // From their own eyes nobody sees themselves: only their shadow on the snow.
      if ((this.eyesOf === 'lead' && (obj === this.player || obj === this.playerShadow)) || (this.eyesOf === 'moxie' && (obj === this.moxie || obj === this.dogShadow))) continue;
      if (obj !== this.snowmobile && obj !== this.player && obj !== this.playerShadow && this.machineSprite(obj, this.vehiclePoser.poses.solid, false)) continue;
      if (solidSled === 'parked' && obj === this.snowmobile ||
          solidSled === 'ridden' && (obj === this.player || obj === this.playerShadow)) continue;
      const key = obj.texture.key;
      const sheet = key === 'atlas' ? SHEET.atlas : key === CHARACTER_ATLAS.key ? SHEET.characters : -1;
      if (sheet < 0) continue;
      const lift = this.lifted.get(obj) ?? 0;
      const up = this.aloft.get(obj);
      const gx = up ? up.x : obj.x;
      const gy = up ? up.y : obj.y + lift;
      if (Math.abs(gx - at.x) > CHASE.sprites || Math.abs(gy - at.y) > CHASE.sprites) continue;
      // Someone near the camera is built solid, like Moxie, from the pose the scene just gave them. Riding a chair,
      // fading in or out, or too far off to tell, they stay the painted figure.
      const figureFar = sheet === SHEET.characters ? solidFigures.get(obj) : undefined;
      if (figureFar !== undefined) {
        const shape = this.characters.shape(obj);
        const first = figures.vertices;
        const sunk = obj === this.player ? this.leadSunk() : 0;
        if (shape && figures.add(shape, gx, gy, ground(gx, gy) + lift + this.boardStep(gx, gy, ground) - sunk, Math.abs(obj.scaleY) * CHARACTER_ATLAS.resolution, turn, figureFar < FIGURES.trim)) {
          // The Lead tumbling: the whole figure turned over about the hips, laid out first for a roll.
          const tb = obj === this.player ? this.leadTumbleNow : null;
          if (tb) {
            const hips = LEAD_HIPS * FIGURE.follow;
            if (tb.lie) figures.turnAbout(first, tb.lie.x, tb.lie.y, Math.PI / 2, hips);
            figures.turnAbout(first, tb.axis.x, tb.axis.y, tb.turn, hips);
          }
          continue;
        }
      }
      const frame = obj.frame;
      const tw = frame.source.width;
      const th = frame.source.height;
      let u0 = frame.cutX / tw;
      let u1 = (frame.cutX + frame.cutWidth) / tw;
      const v0 = frame.cutY / th;
      const v1 = (frame.cutY + frame.cutHeight) / th;
      // The elevated view exaggerates paw marks and spray to read at a distance. In perspective,
      // those same sizes would put a wall of snow in front of the camera as Moxie bounds.
      const puff = sheet === SHEET.atlas && (frame.name === 'puff' || frame.name === 'plume' || frame.name === 'clump');
      const effectScale = puff ? 0.53 : sheet === SHEET.atlas && frame.name === 'paw' ? PAW_FOLLOW / Math.max(frame.cutWidth * Math.abs(obj.scaleX), 1e-3) : 1;
      let w = frame.cutWidth * Math.abs(obj.scaleX) * effectScale;
      let h = frame.cutHeight * Math.abs(obj.scaleY) * effectScale;
      const sign = frame.name === 'boundary-sign' || frame.name === 'closed-sign' || frame.name === 'double-black-sign';
      if (sheet === SHEET.atlas && typeof frame.name === 'string' && (sign || frame.name.startsWith('bubble-'))) {
        const depth = rig.project(gx, gy, ground(gx, gy) + (up?.h ?? lift)).depth;
        const cap = sign ? clamp(Math.min(rig.width, rig.height) * 0.14, 48, 96) : 44;
        const scale = Math.min(1, cap / (Math.max(w, h) * rig.pixelsPerUnit(depth)));
        w *= scale;
        h *= scale;
      }
      let alpha = obj.alpha * (puff ? 0.66 : 1);
      if (obj === this.cat) {
        // The snowcat is a camera-facing sprite, not a solid mesh. At the lens a
        // whole side of it can fill the image even when the terrain boom is clear.
        // Thin just this foreground sprite; never fade buildings, ropes or signs.
        const depth = rig.project(gx, gy, ground(gx, gy) + h * .45).depth;
        alpha *= smoothstep(h * .52, h * 1.15, depth);
        if (alpha <= .004) continue;
      }
      let ox = obj.originX;
      if (obj.scaleX < 0 !== obj.flipX) {
        const swap = u0;
        u0 = u1;
        u1 = swap;
        ox = 1 - ox;
      }
      const tint = obj.isTinted ? obj.tintTopLeft : 0xffffff;
      const lying = this.groundArt.has(obj);
      const tipped = lying && lift > 0 ? this.pitched.get(obj) : undefined;
      if (!up && tipped !== undefined) {
        list.plank(sheet, gx, gy, ground(gx, gy) + lift, w, h, ox, obj.originY, u0, v0, u1, v1, obj.rotation + turn, tipped, tint, alpha, ground);
        continue;
      }
      if (!up && (lying || obj.depth < 0)) {
        list.flat(sheet, gx, gy, w, h, ox, obj.originY, u0, v0, u1, v1, obj.rotation + (lying ? turn : 0), tint, alpha, ground);
        continue;
      }
      const hung = lift > 0 && chase.lift ? this.cabled.get(obj) : undefined;
      if (hung && chase.lift) {
        // Placed in the chair's own frame from the rope the follow camera draws: along the line and across the bench in
        // the world, and down from the grip. Only `dx`, the picture's own offset from its anchor, is across the screen.
        const [cx, cy, height] = chase.lift.cable(hung.y ?? gy, hung.side);
        const x = cx + CHAIR_FRAME.forward.x * hung.along + CHAIR_FRAME.across.x * hung.across;
        const y = cy + CHAIR_FRAME.forward.y * hung.along + CHAIR_FRAME.across.y * hung.across;
        list.upright(sheet, x, y, height - 4 - hung.drop, w, h, ox, obj.originY, u0, v0, u1, v1, obj.rotation, tint, obj.alpha, false, hung.dx);
        continue;
      }
      list.upright(sheet, gx, gy, ground(gx, gy) + (up ? up.h : lift), w, h, ox, obj.originY, u0, v0, u1, v1, obj.rotation, tint, alpha, drawnOnTop(obj.depth), up ? up.aside : 0);
      if (drawnOnTop(obj.depth)) onTop++;
    }
    this.app.perf.follow = { leftOut, onTop };

    // Closure ropes: the lines the scene strung between its posts, hung at their height over the ground they cross.
    // The resort's ropes are put away over the Wild Mountain, and stay out of its follow camera too.
    const key = `${this.ropeSignature}|${this.ropes.commandBuffer.length}|${this.ropes.visible}`;
    if (key !== this.chaseRopeKey) {
      this.chaseRopeKey = key;
      const drawn: number[] = [];
      if (this.ropes.visible) strokes(this.ropes as unknown as DrawnLayer, drawn);
      const ropes: number[] = (this.chaseRopes = []);
      for (let i = 0; i < drawn.length; i += 7) {
        const ax = drawn[i];
        const ay = drawn[i + 1] + ROPE_HEIGHT;
        const bx = drawn[i + 2];
        const by = drawn[i + 3] + ROPE_HEIGHT;
        const pieces = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 36));
        for (let k = 0; k < pieces; k++) {
          const x0 = ax + ((bx - ax) * k) / pieces;
          const y0 = ay + ((by - ay) * k) / pieces;
          const x1 = ax + ((bx - ax) * (k + 1)) / pieces;
          const y1 = ay + ((by - ay) * (k + 1)) / pieces;
          ropes.push(x0, y0, ground(x0, y0) + ROPE_HEIGHT * 0.84, x1, y1, ground(x1, y1) + ROPE_HEIGHT * 0.84, drawn[i + 4] * 0.5, drawn[i + 5], drawn[i + 6]);
        }
      }
    }
    if (this.ropes.visible && this.ropes.alpha > 0.01) {
      const ropes = this.chaseRopes;
      for (let i = 0; i < ropes.length; i += 9) {
        if (Math.abs(ropes[i] - at.x) > 900 || Math.abs(ropes[i + 1] - at.y) > 900) continue;
        list.ribbon(ropes[i], ropes[i + 1], ropes[i + 2], ropes[i + 3], ropes[i + 4], ropes[i + 5], ropes[i + 6], ropes[i + 7], ropes[i + 8] * this.ropes.alpha);
      }
    }

    const work = this.app.sim.state.snowmobile;
    const poses = this.vehiclePoser.poses;
    if (work.recovery?.rope.hitched && poses.tomas && poses.lead &&
        dist(at, poses.lead) < CHASE.sprites) {
      const a = snowmobileHitch(poses.tomas, ground(poses.tomas.x, poses.tomas.y));
      const b = snowmobileTowEye(poses.lead, ground(poses.lead.x, poses.lead.y));
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const z = Math.max(ground(mid.x, mid.y) + 1, (a.z + b.z) / 2 - 2);
      list.ribbon(a.x, a.y, a.z, mid.x, mid.y, z, 1.1, hex(PAL.amber), .97);
      list.ribbon(mid.x, mid.y, z, b.x, b.y, b.z, 1.1, hex(PAL.amber), .97);
    }

    const shovel = work.shovelTarget;
    if (shovel && dist(at, shovel) < 120) {
      const r = TUNING.recoveryShovelReach;
      for (let i = 0; i < 8; i++) {
        const from = i * Math.PI / 4;
        const to = from + Math.PI / 6;
        const x = shovel.x + r * Math.cos(from), y = shovel.y + r * Math.sin(from);
        const xx = shovel.x + r * Math.cos(to), yy = shovel.y + r * Math.sin(to);
        list.ribbon(x, y, ground(x, y) + 2, xx, yy, ground(xx, yy) + 2, 1.4, hex(PAL.amber), .96);
      }
    }

    // The writing on the posted signs, and CLOSED over any whose trail is shut. The signs are the resort's: the Wild
    // Mountain has none.
    if (chase.region !== 'resort') return;
    const nav = navView(this.app);
    const step = nav.aid === 'guided' && nav.nav?.reachable ? nav.nav.next : null;
    this.trailSigns.mirror(chase.renderer, {
      eye: rig.eye,
      at,
      ground,
      closures: nav.closures,
      route: step?.signpost && step.ontoEdge ? { signpost: step.signpost, edgeId: step.ontoEdge } : null,
      time: this.animT,
      still: this.app.settings.reducedMotion,
      density: (rig.pixelsPerUnit(1000) * 1000 * chase.renderer.canvas.height) / rig.height,
    });
  }

  /** A direction on the mountain as the player sees it: itself in the field view, turned with the follow camera behind Moxie. */
  private seenFacing(facing: Vec): Vec {
    if (!this.chasing || !this.chase) return facing;
    const yaw = this.chase.rig.viewYaw;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return { x: -facing.x * s + facing.y * c, y: -(facing.x * c + facing.y * s) };
  }

  /** What the follow camera is doing, for the performance panel and the browser checks. Null until it has been built. */
  chaseInfo(): (ChaseStats & { heli?: Chase['renderer']['machines']['stats'] & { dust: number; rotor: number }; active: boolean; subject?: 'lead' | 'moxie' | 'cat' | 'heli' | 'titan' | 'replay'; seat?: SnowcatCameraMode; sawEye?: [number, number, number] | null; rigMs?: number; mix: number; swoop: number; yaw: number; pitch: number; tip: number; boom: number; fov: number; close: number; buildMs: number; overlayMs: number; poseMs: number; sled?: Chase['renderer']['vehicles']['stats'] & { drawCalls: number }; failed: boolean; eyes?: EyesOf | null; eye?: { at: number[]; pitch: number; roll: number; fov: number } | null }) | null {
    const chase = this.chase;
    if (!chase) return this.chaseFailed ? { ...EMPTY_CHASE, failed: true } : null;
    const rig = chase.rig;
    const vehicles = chase.renderer.vehicles;
    const sled = { ...vehicles.stats, drawCalls: vehicles.shown.reduce((n, { mesh }) => n + Number(mesh.opaque > 0) + Number(mesh.count > mesh.opaque), 0) };
    const machines = chase.renderer.machines;
    const heli = { ...machines.stats, dust: machines.shownAircraft[0]?.dust ?? 0, rotor: machines.shownAircraft[0]?.rotor ?? 0 };
    return { ...chase.renderer.stats, heli, active: this.chasing, subject: this.chaseSubject, seat: this.chaseSubject === 'cat' ? this.catSeat : undefined, sawEye: this.sawEye?.eye ?? null, rigMs: this.chaseRigMs, mix: this.chaseMix, swoop: this.chaseSwoop, yaw: rig.viewYaw, pitch: rig.pitch, tip: rig.tip, boom: rig.boom, fov: rig.fov, close: rig.closeness, buildMs: chase.buildMs, overlayMs: chase.overlay.drawMs, poseMs: chase.mesh.poseMs, sled, failed: this.chaseFailed, eyes: this.eyesOf, eye: this.eyeNow ? { at: this.eyeNow.eye.map((v) => Math.round(v * 10) / 10), pitch: this.eyeNow.pitch, roll: this.eyeNow.roll, fov: this.eyeNow.fov } : null };
  }

  /**
   * Where the camera is this frame, for the browser checks that measure how steadily it moves: the follow camera's eye
   * and the way it looks while it is on screen, and the middle and zoom of the view from above.
   */
  cameraTrace(): { subject: string | null; mix: number; eye: number[] | null; forward: number[] | null; field: { x: number; y: number; zoom: number } } {
    const rig = this.chase?.rig;
    const cam = this.cameras.main;
    const on = !!rig && this.chasing;
    return {
      subject: this.chaseSubject ?? null, mix: this.chaseMix,
      eye: on ? [rig.eye[0], rig.eye[1], rig.eye[2]] : null, forward: on ? [rig.forward[0], rig.forward[1], rig.forward[2]] : null,
      field: { x: cam.midPoint.x, y: cam.midPoint.y, zoom: cam.zoom },
    };
  }

  /** The follow camera's own frame time, measured to the end of the GPU's work. For the browser checks; null while it is not showing. */
  timeChase(): number | null {
    const frame = this.chaseFrame;
    if (!this.chase || !frame || !this.chasing) return null;
    return this.chase.renderer.timeFrame(frame);
  }

  /** A world point on the map that is showing: itself on the classic map and in the field view. */
  private onMap(world: Vec): Vec {
    return this.tilt > 0 && this.terrain ? this.terrain.projection.warp(world.x, world.y, this.tilt) : world;
  }

  /** The world point under a point of the screen. Null above the skyline of the Dimensional Map, where there is none. */
  screenToWorld(x: number, y: number): Vec | null {
    if (this.chase && this.chaseMix > 0.5) return this.chase.rig.unproject(x, y);
    const at = this.cameras.main.getWorldPoint(x, y);
    if (this.tilt > 0 && this.terrain) return this.terrain.projection.unwarp(at.x, at.y, this.tilt);
    return { x: at.x, y: at.y };
  }

  /** All terrain surfaces under a screen point, nearest first, for detecting overlapping slopes. */
  private screenToWorldHits(x: number, y: number): Vec[] {
    const at = this.cameras.main.getWorldPoint(x, y);
    if (this.tilt > 0.999 && this.terrain && !this.chasing) return this.terrain.projection.intersections(at.x, at.y);
    const one = this.screenToWorld(x, y);
    return one ? [one] : [];
  }

  /** A route marker is an explicit target even when its ground lies behind a nearer ridge. */
  private routeMarkerAtScreen(screen: Vec, finger: boolean): Vec | null {
    const tour = this.app.sim.state.tour;
    if (!tour || this.app.view !== 'ops') return null;
    const reach = finger ? 30 : 20;
    let best: Vec | null = null;
    let nearest = reach;
    for (const marker of [...tour.route, ...tour.hazards]) {
      const on = this.worldToScreen(marker.pos);
      const d = Math.hypot(on.x - screen.x, on.y - screen.y);
      if (d < nearest) {
        nearest = d;
        best = marker.pos;
      }
    }
    return best ? { ...best } : null;
  }

  /** The world rectangle and the resort, as they lie on the map that is showing. */
  private mapWorld(): Box {
    return this.tilt > 0 && this.terrain ? this.terrain.projection.worldBoxAt(this.tilt) : FLAT_WORLD;
  }

  private mapResort(): Box {
    if (this.shownRegion === 'wild') return WILD_PLAY;
    if (this.shownRegion === 'titan') return TITAN_PLAY;
    const course = courseOf(this.shownRegion);
    if (course) return course.play;
    return this.tilt > 0 && this.terrain ? this.terrain.projection.resortBoxAt(this.tilt) : RESORT_BOUNDS;
  }

  /** The size of the mountain being drawn, for the field camera's edges. */
  private worldSize(): { width: number; height: number } {
    return this.shownRegion === 'wild' ? WILD : this.shownRegion === 'titan' ? TITAN : isRoadRegion(this.shownRegion) ? VALLEY : WORLD;
  }

  /** What may be skipped as off screen. On the tilted map the screen is not a rectangle of the world, so nothing is. */
  private seen(): { x: number; y: number; right: number; bottom: number } {
    return this.tilt > 0 || this.chasing ? EVERYWHERE : this.cameras.main.worldView;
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
    if (img.texture.key === 'atlas' && img.getData('frame') === name) return;
    const f = this.frames.get(name);
    if (!f) throw new Error(`Missing sprite ${name}`);
    if (img.texture.key === 'atlas') img.setFrame(name);
    else img.setTexture('atlas', name);
    img.setOrigin(f.ox, f.oy);
    img.setData('frame', name);
  }

  /** Classic/field cable art. The dimensional renderer has its own depth-tested cable and towers. */
  private cablePoints(side: number): Vec[] {
    const at = (pos: Vec, height: number): Vec => ({ x: pos.x + side * 27, y: pos.y - height });
    return [at(LIFT.base, 96), ...LIFT_TOWERS.map((tower) => at(tower.pos, CABLE_HEIGHT)), at(LIFT.top, 96)];
  }

  private drawCable(): void {
    this.cable.clear();
    for (const side of [-1, 1]) {
      const pts = this.cablePoints(side);
      this.cable.lineStyle(5, hex(PAL.ink), 0.9);
      this.cable.strokePoints(pts, false);
      this.cable.lineStyle(2, 0x9fb0c8, 1);
      this.cable.strokePoints(pts, false);
    }
  }

  private placeIcons = new Map<LandmarkId, Img>();

  private buildLift(): void {
    for (const t of LIFT_TOWERS) {
      const img = this.sprite(`tower-${t.number}`, t.pos.x, t.pos.y);
      this.terrainArt.push(img);
      // Tower Three is a landmark and stays on the overview; the others are drawn there as ticks on the lift line.
      if (t.number === 3) {
        this.standouts.push({ img, max: 1.75 });
        this.placeIcons.set(t.id, img);
      } else this.fine.push(img);
    }
    const bottom = this.sprite('terminal', LIFT.base.x, LIFT.base.y, LIFT.base.y + 46);
    this.standouts.push({ img: bottom, max: 1.25 });
    const top = this.sprite('terminal', LIFT.top.x, LIFT.top.y, LIFT.top.y + 46);
    this.standouts.push({ img: top, max: 1.25 });
    this.terrainArt.push(bottom, top);
    this.placeIcons.set('summit-station', top);
    this.cable = this.add.graphics().setDepth(DEPTH.cable);
    this.flat.add(this.cable);
    this.drawCable();
    for (let i = 0; i < 9; i++) {
      const chair = this.sprite('chair', 0, 0);
      this.chairs.push(chair);
      this.fine.push(chair);
      this.cabled.set(chair, { side: 1, dx: 0, drop: 0, along: 0, across: 0 });
    }
  }

  private buildPlaces(): void {
    const boost: Partial<Record<LandmarkId, number>> = { 'base-lodge': 1.15, 'patrol-hut': 1.7, 'aid-station': 1.6, 'timberline-cache': 1.9, 'ridge-cannon': 1.8 };
    for (const b of BUILDINGS) {
      const l = LANDMARKS[b.id];
      const img = this.sprite(b.id, l.pos.x, l.pos.y + b.height / 2);
      this.terrainArt.push(img);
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
    this.buildTimberlineGate();
  }

  /**
   * The gate at the top of Hourglass Timberline. The double-black placard stands beside the line whatever the
   * day; the rope across it and its CLOSED sign are shown only while the run's own gate is shut.
   */
  private buildTimberlineGate(): void {
    const gate = TIMBERLINE.gate;
    const run = normalize(sub(TIMBERLINE.line[2], TIMBERLINE.line[0]));
    const across = { x: -run.y, y: run.x };
    const half = TIMBERLINE.halfWidth;
    this.fine.push(this.sprite('double-black-sign', gate.x + across.x * (half + 8), gate.y + across.y * (half + 8)));
    for (const k of [-1, -0.5, 0.5, 1]) this.timberlineRope.push(this.sprite('rope-post', gate.x + across.x * half * k, gate.y + across.y * half * k));
    this.timberlineRope.push(this.sprite('closed-sign', gate.x, gate.y));
    this.fine.push(...this.timberlineRope);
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
    this.dogShadow = this.sprite('shadow', 0, 0, DEPTH.rope + 1);
    this.tomasShadow = this.sprite('shadow', 0, 0, DEPTH.rope + 1);
    this.snowmobile = this.sprite('snowmobile', 0, 0);
    this.player = this.sprite('lead-f-0', 0, 0);
    this.moxie = this.sprite('moxie-stand', 0, 0);
    this.moxieBubble = this.sprite('bubble-clue', 0, 0, DEPTH.marker);
    this.moxieBark = this.sprite('bark', 0, 0, DEPTH.marker + 1);
    this.tomas = this.sprite('tomas-f-0', 0, 0);
    this.cat = this.sprite('snowcat', 0, 0);
    this.dogShuttle = this.sprite('snowcat-occupied-lit', 0, 0).setTint(0xc5d8ff).setVisible(false);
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
      this.guests.push(this.riderView(this.sprite('chair', 0, 0), this.sprite('skier-0-f', 0, 0)));
      this.riderBubbles.push(this.sprite('bubble-warn', 0, 0, DEPTH.marker).setVisible(false));
    }
    // The Lead on a tour rides skis or a board and leaves a track like anyone else. The body is the player sprite itself.
    this.leadRider = this.riderView(this.sprite('chair', 0, 0).setVisible(false), this.player);
    this.leadRider.gear.setVisible(false);
    this.leadRider.gear2.setVisible(false);
    this.tourSled = this.sprite('sled', 0, 0).setVisible(false);
    // The pool is the desktop size; a touchscreen uses only the first part of it.
    for (let i = 0; i < TRACKS.desktop.spray; i++) this.spray.push({ img: this.sprite('puff', 0, 0).setVisible(false), vx: 0, vy: 0, age: 0, life: 0, size: 1, drag: 0, grow: 0.5, alpha: 0.9 });
    for (let i = 0; i < TRACKS.desktop.prints; i++) this.prints.push({ img: this.sprite('paw', 0, 0, DEPTH.rope + 3).setScale(0.36).setVisible(false), born: -100 });
    for (let i = 0; i < 16; i++) this.boots.push({ img: this.sprite('boot-print', 0, 0, DEPTH.rope + 3).setScale(0.31).setVisible(false), born: -100 });
    // Blown snow reads as a cool shadow moving over the bright floor of the gully, and as a pale haze against its rock.
    for (let i = 0; i < DRIFT.desktop; i++) this.drift.push({ img: this.sprite('puff', 0, 0).setTint(DRIFT.tint).setVisible(false), vx: 0, vy: 0, age: 0, life: 0, size: 1 });
    for (let i = 0; i < 4; i++) this.clueSprites.push(this.sprite(i % 2 ? 'clue-pole' : 'clue-glove', 0, 0).setVisible(false));
    for (let i = 0; i < 40; i++) this.puffs.push(this.sprite('puff', 0, 0).setVisible(false));
    for (let i = 0; i < 46; i++) this.paws.push(this.sprite('paw', 0, 0, DEPTH.rope + 3).setVisible(false));

    const physical: Img[] = [
      this.playerShadow,
      this.dogShadow,
      this.tomasShadow,
      this.snowmobile,
      this.player,
      this.moxie,
      this.tomas,
      this.cat,
      this.dogShuttle,
      this.sled,
      this.patient,
      this.tourSled,
      ...this.sheltered,
      this.leadRider.gear,
      this.leadRider.gear2,
    ];
    for (const rider of this.guests) physical.push(rider.chair, rider.body, rider.shadow, rider.gear, rider.gear2);
    for (const img of physical) this.terrainActors.add(img);
  }

  private riderView(chair: Img, body: Img): RiderView {
    const shadow = body === this.player ? this.playerShadow : this.sprite('shadow', 0, 0, DEPTH.rope + 1);
    return { chair, shadow, gear: this.sprite('ski', 0, 0), gear2: this.sprite('ski', 0, 0), body, last: null, speed: 0, owed: 0, skid: 1, brushed: null, edge: -1, track: [], broken: true };
  }

  private makeText(text: string, size: number, color = '#ffffff', style = 'bold'): Phaser.GameObjects.Text {
    const label = this.add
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
    // Names are laid out on the screen and placed in map coordinates: they are never moved again.
    this.flat.add(label);
    return label;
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
      const chip = this.sprite(CHIP.open.name, 0, 0, DEPTH.label).setVisible(false);
      this.flat.add(chip);
      this.zoneChips.set(id, chip);
    }
    // One name per trail, at the middle of its longest leg.
    const named = new Map<string, { length: number; pos: Vec }>();
    for (const edge of EDGES) {
      const length = polylineLength(edge.points);
      const best = named.get(edge.name);
      if (!best || length > best.length) named.set(edge.name, { length, pos: pointAlong(edge.points, length * 0.5) });
    }
    const rated = new Set(EDGES.filter((edge) => edge.rating).map((edge) => edge.name));
    for (const [name, at] of named) {
      const main = MAIN_TRAILS.includes(name);
      const text = this.makeText(rated.has(name) ? `◆◆ ${name}` : name, 10.5, '#dbe7ff', 'italic bold');
      this.labels.push({ key: `trail:${name}`, text, pos: at.pos, offsetPx: 4, minZoom: main ? 0 : 0.3, field: false, landmark: null, zone: null, rank: main ? 7 : 7.4, required: false, icon: null, alternates: [] });
    }
    // The tows are named a little way past the middle of their lines, clear of the road they run beside at first.
    for (const { def } of TOW_LINES) {
      // Named with their state at every zoom, and in the field view too: a surface lift is easy to miss beside the chair.
      const text = this.makeText(`${def.name} · Operating`, 11, TOW_TINT.ready, 'italic bold');
      const label: Label = { key: `lift:${def.id}`, text, pos: pointAlong(def.path, def.length * 0.58), offsetPx: 4, minZoom: 0, field: true, landmark: null, zone: null, rank: 4.6, required: true, icon: null, alternates: [] };
      this.labels.push(label);
      this.towLabels.push({ id: def.id, label, shown: 'Operating' });
    }
    for (const key of ['You', 'Moxie', 'Tomas', 'Snowcat', 'Helicopter', 'Drone', 'Patient', 'Search area', 'Last seen', 'Group', 'Sled', 'tour-selected', 'tour-next']) {
      this.actorLabels.set(key, this.makeText(key, 11.5, '#ffe2a8'));
    }
  }

  private buildWeather(): void {
    this.fog = this.add.rectangle(0, 0, 10, 10, 0xe4ecf8, 0).setOrigin(0, 0).setScrollFactor(0).setDepth(DEPTH.fog);
    for (let i = 0; i < 3; i++) {
      this.cloudShade.push(this.add.image(0, 0, 'atlas', 'puff').setScrollFactor(0).setDepth(DEPTH.fog - 1).setTint(0x889ab5).setVisible(false));
    }
    const rng = stream('stormline-ridge-art', 'flakes');
    for (let i = 0; i < FLAKES; i++) {
      const img = this.add.image(0, 0, 'atlas', 'flake').setScrollFactor(0).setDepth(DEPTH.weather);
      this.flakes.push({ img, x: rng.next(), y: rng.next(), speed: rng.range(0.6, 1.4), drift: rng.range(0.6, 1.5), size: rng.range(0.5, 1.5) });
    }
    // The flurry between the mountains is laid over everything the game draws, the follow camera's picture included,
    // so it is a canvas of its own on top of the game's rather than something in the scene.
    for (let i = 0; i < FLURRY.flakes; i++) {
      this.flurryFlakes.push({ x: rng.next(), y: rng.next(), speed: rng.range(0.7, 1.6), rise: rng.range(-0.35, 0.5), size: rng.range(0.8, 2.6) });
    }
    const veil = document.createElement('canvas');
    veil.className = 'terrain3d flurry';
    Object.assign(veil.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', display: 'none' });
    this.game.canvas.parentElement?.appendChild(veil);
    this.flurryCanvas = veil;
    // The snow the sled drives into on the Valley Road: the same, a canvas of its own over the picture.
    const rush = document.createElement('canvas');
    rush.className = 'terrain3d speedsnow';
    Object.assign(rush.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', display: 'none' });
    this.game.canvas.parentElement?.appendChild(rush);
    this.speedCanvas = rush;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { rush.remove(); this.speedCanvas = null; });
    // First-Person and bare eyes: the lens's colour multiplied over the picture, the smear of wind and snow in eyes with
    // nothing over them, and the lens itself, in that order, over the snow streaming past and under the HUD.
    const tint = document.createElement('div');
    tint.className = 'terrain3d eyes-tint';
    Object.assign(tint.style, { position: 'absolute', inset: '0', pointerEvents: 'none', display: 'none', mixBlendMode: 'multiply' });
    const blur = document.createElement('div');
    blur.className = 'terrain3d eyes-blur';
    Object.assign(blur.style, { position: 'absolute', inset: '0', pointerEvents: 'none', display: 'none' });
    const lens = document.createElement('canvas');
    lens.className = 'terrain3d eyes-lens';
    Object.assign(lens.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', display: 'none' });
    for (const layer of [tint, blur, lens]) this.game.canvas.parentElement?.appendChild(layer);
    this.eyesTint = tint;
    this.eyesBlur = blur;
    this.eyesCanvas = lens;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const layer of [tint, blur, lens]) layer.remove();
      this.eyesTint = this.eyesBlur = null;
      this.eyesCanvas = null;
    });
    // A replay is framed as one: bars top and bottom, and what it is in the corner.
    const tag = document.createElement('div');
    tag.className = 'replay-frame';
    tag.setAttribute('aria-live', 'polite');
    tag.hidden = true;
    tag.innerHTML = '<div class="replay-frame__bar replay-frame__bar--top"></div><div class="replay-frame__bar replay-frame__bar--bottom"></div>'
      + '<div class="replay-frame__tag"><b><i></i>Replay</b><span class="replay-frame__what"></span><small>A · back to the run</small></div>';
    this.game.canvas.parentElement?.appendChild(tag);
    this.replayTag = tag;
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { tag.remove(); this.replayTag = null; });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => { veil.remove(); this.flurryCanvas = null; });
  }

  private layoutFog(): void {
    // The camera zooms around its centre, so cover the unzoomed viewport generously.
    this.fog.setSize(this.scale.width, this.scale.height);
  }

  /**
   * Draw the mountain the party is on. The resort's art is put away, as it was, while the Wild Mountain is shown,
   * and put back exactly as it was after. Each mountain is drawn in its own coordinates; nothing of one is moved
   * onto the other.
   */
  private switchRegion(): void {
    // The Wild Mountain is built while the aircraft is between the mountains, so its one-off cost (painting the
    // ground, planting its trees) falls in the flight rather than on arrival.
    if (this.app.heli?.hd.heli.region === 'transit') {
      // A Titan day flies to Titan Mountain, every other day to the Wild Mountain.
      if (this.app.heli.hd.titan) {
        if (!this.titan?.built) this.buildTitan().setVisible(false);
      } else if (!this.wild?.built) this.buildWild().setVisible(false);
    }
    // On a road run it is built while the opening scene plays, clear of the drive itself.
    const road = this.app.heli?.hd.road;
    if (road && this.app.heli?.hd.region === 'valley' && road.leg === 'out' && road.scene && road.scene.t > 2.5 && !this.wild?.built) this.buildWild().setVisible(false);
    const want = this.app.heli?.hd.region ?? 'resort';
    if (want === this.shownRegion) return;
    this.shownRegion = want;
    this.swapChase(want);
    if (want !== 'resort') {
      if (want === 'wild') this.buildWild().setVisible(true);
      else this.wild?.setVisible(false);
      if (want === 'titan') this.buildTitan().setVisible(true);
      else this.titan?.setVisible(false);
      if (isRoadRegion(want)) this.buildValley().setVisible(true);
      else this.valley?.setVisible(false);
      const resort: Phaser.GameObjects.Components.Visible[] = [
        ...this.painted, this.overview, ...this.terrainArt, ...this.fine, ...this.props, ...this.chunks.map((c) => c.img),
        ...this.labels.map((l) => l.text), ...this.zoneChips.values(), ...this.towLabels.map((t) => t.label.text), ...this.poles, ...this.tourMarkers,
        this.cable, this.trails, this.ropes, this.ops, this.tourLine, this.leaders,
      ];
      for (const obj of resort) if (!this.resortHidden.has(obj)) this.resortHidden.set(obj, obj.visible);
      for (const obj of this.resortHidden.keys()) obj.setVisible(false);
      this.tows.hideAll();
      this.trails.clear();
      this.ops.clear();
      this.tourLine.clear();
    } else this.showResort();
    this.opsAdjusted = false;
    this.cameras.main.setAlpha(1);
  }

  /**
   * The Wild Mountain's follow camera is built a stage a frame while the aircraft is between the mountains, so the
   * descent starts with it ready rather than paying for it on the summit.
   */
  private prebuildWildChase(detail: 'low' | 'high'): void {
    const region = this.app.heli?.hd.titan ? 'titan' : 'wild';
    if (this.chases[region] || this.chaseFailed || !this.terrainProbe.available) return;
    // Staged a piece a frame through the whole flight out, not only the moment between the mountains.
    const hd = this.app.heli?.hd;
    // A road run stages it on the way out, once the valley's own camera is standing.
    const transit = !!hd && (hd.heli.region === 'transit' || (hd.leadAboard && hd.stage !== 'return-flight') || (hd.stage === 'road-out' && hd.region === 'valley' && (!!this.chases.valley || this.chaseFailed)));
    if (!transit && this.wildPrebuild === null) return;
    this.wildPrebuild ??= new ChaseBuilder([], null, detail, this.terrainProbe.software && !this.chaseFull, region);
    const built = this.wildPrebuild.step();
    if (built === null) return;
    this.wildPrebuild = null;
    if (built === 'failed') return;
    this.chases[region] = built;
    built.renderer.canvas.style.visibility = 'hidden';
    this.game.canvas.parentElement?.insertBefore(built.renderer.canvas, this.game.canvas);
    built.renderer.setSheet(SHEET.atlas, this.textures.get('atlas').getSourceImage() as HTMLCanvasElement);
    this.app.perf.wildChaseMs = built.buildMs;
    if (this.shownRegion === region && !this.chase) {
      this.chase = built;
      this.chaseSheet = -1;
    }
  }

  /** The follow camera goes with the mountain: the one shown is put away, the other mountain's is brought out. */
  private swapChase(region: ChaseRegion): void {
    if (this.chase && this.chase.region !== region) this.chase.renderer.canvas.style.visibility = 'hidden';
    if (this.chaseBuilder && this.chaseBuilder.region !== region) this.chaseBuilder = null;
    this.chase = this.chases[region] ?? null;
    this.chaseSheet = -1;
    // Riding with the helicopter, the change of mountain is a cut from one picture to the other, not a fade through
    // the view from above.
    this.chaseMix = this.chaseSwoop = this.chaseSubject === 'heli' && this.chase ? 1 : 0;
    this.heliShot.snap();
    this.flightEase.snap();
    this.chaseFrame = null;
    this.chase?.rig.snap();
  }

  private buildWild(): WildView {
    this.wild ??= new WildView({ scene: this, sprite: (name, x, y, depth) => this.sprite(name, x, y, depth), groundDepth: DEPTH.ground, markDepth: DEPTH.ops, labelDepth: DEPTH.label });
    if (!this.wild.built) {
      this.wild.build();
      this.app.perf.wildBuildMs = this.wild.buildMs;
      this.app.perf.wildProps = this.wild.count;
    }
    this.app.wildGround = this.wild.minimap;
    return this.wild;
  }

  private buildTitan(): WildView {
    this.titan ??= new WildView({ scene: this, sprite: (name, x, y, depth) => this.sprite(name, x, y, depth), groundDepth: DEPTH.ground, markDepth: DEPTH.ops, labelDepth: DEPTH.label }, TITAN_VIEW);
    if (!this.titan.built) {
      this.titan.build();
      this.app.perf.wildBuildMs = this.titan.buildMs;
      this.app.perf.wildProps = this.titan.count;
    }
    this.app.wildGround = this.titan.minimap;
    return this.titan;
  }

  private buildValley(): ValleyView {
    this.valley ??= new ValleyView({ scene: this, sprite: (name, x, y, depth) => this.sprite(name, x, y, depth), groundDepth: DEPTH.ground, labelDepth: DEPTH.label }, this.app.heli?.hd.region === 'river' ? RIVER_VIEW : undefined);
    if (!this.valley.built) this.valley.build();
    // At the slide the minimap is this ground: the Night Avalanche never leaves the gorge.
    if (this.valley.spec === RIVER_VIEW) this.app.wildGround = this.valley.art;
    return this.valley;
  }

  private showResort(): void {
    this.shownRegion = 'resort';
    this.wild?.setVisible(false);
    this.titan?.setVisible(false);
    this.valley?.setVisible(false);
    for (const [obj, was] of this.resortHidden) obj.setVisible(was);
    this.resortHidden.clear();
    this.detailShown = -1;
    this.tiltShown = -1;
  }

  /** The resort's people and machines stay at the resort: Tomas on base radio, Ines and her snowcat, the lift. */
  private hideResortActors(): void {
    // A road run takes the new sled with it, and the snowcat follows it to the Wild Mountain.
    const road = this.app.heli?.hd.road ?? null;
    for (const obj of [this.tomas, this.tomasShadow, this.drone, this.droneShadow, this.dogShuttle, ...this.chairs]) obj.setVisible(false);
    if (!road) this.snowmobile.setVisible(false);
    // On Titan Mountain the snowcat is Titan's own, waiting in the yard at the foot or on the road to the lodge.
    if (!road?.cat && !(this.app.heli?.hd.titan && this.shownRegion === 'titan')) this.cat.setVisible(false);
  }

  private onRestart(): void {
    // A new scenario starts at the resort. The Wild Mountain is released, and built again if it is flown to.
    if (this.shownRegion !== 'resort') this.showResort();
    this.wild?.destroy();
    this.wild = null;
    this.titan?.destroy();
    this.titan = null;
    this.valley?.destroy();
    this.valley = null;
    for (const id of ['valley', 'river', 'titan'] as const) {
      const chase = this.chases[id];
      if (!chase) continue;
      chase.renderer.dispose();
      delete this.chases[id];
    }
    this.huntView?.clear();
    this.pointView?.clear();
    this.app.perf.point = { flags: 0, bodies: 0, sleds: 0, loaded: 0, ground: false, solid: 0 };
    this.app.wildGround = null;
    // The Wild Mountain's follow camera goes with it.
    if (this.chases.wild) {
      this.chases.wild.renderer.dispose();
      delete this.chases.wild;
    }
    if (this.chaseBuilder && this.chaseBuilder.region !== 'resort') this.chaseBuilder = null;
    this.wildPrebuild = null;
    this.chase = this.chases.resort ?? null;
    this.generation = this.app.generation;
    this.chaseMix = this.chaseSwoop = this.dogFocus = 0;
    this.chase?.rig.snap();
    this.cameras.main.setAlpha(1);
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
    // The light starts again from the new scenario's own. Left as it was, the night of a Night Avalanche or a Snowcat
    // Night stayed over the next scenario dealt from the board, since each kind of day only eases the parts of the
    // light it changes: Moxie Takes Point was played in the dark.
    this.daylight = null;
    this.fitSeen = this.app.fitRequests;
    this.labelSlots.clear();
    this.tweens.killAll();
    for (const p of this.puffs) p.setVisible(false);
    // Nothing a rider or the drone left behind carries into the new shift.
    for (const rider of [...this.guests, this.leadRider]) {
      rider.track = [];
      rider.broken = true;
      rider.edge = -1;
      rider.last = null;
      rider.speed = 0;
      rider.owed = 0;
      rider.brushed = null;
    }
    for (const shiver of this.shivers) this.props[shiver.prop]?.setRotation(0);
    this.shivers = [];
    this.ruts = [];
    this.rutsDirty = true;
    for (const prop of this.cover.keys()) this.props[prop]?.setAlpha(this.detailShown);
    this.cover.clear();
    for (const print of this.prints) {
      print.born = -100;
      print.img.setVisible(false);
    }
    this.printAt = null;
    this.moxieLast = null;
    this.dogLastMoveAt = this.animT;
    this.tomasLast = null;
    this.tomasRadioUntil = -1;
    this.guestContactUntil = -1;
    this.lastBoot = null;
    this.bootNext = 0;
    for (const boot of this.boots) {
      boot.born = -100;
      boot.img.setVisible(false);
    }
    this.moxieSpeed = 0;
    this.moxieStride = 0;
    this.ahead = { x: 0, y: 0 };
    this.lookRig.reset();
    this.pull = 1;
    this.cheerUntil = -1;
    this.barkUntil = -1;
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
        this.pointerScreen = point ? { x: point.x, y: point.y } : null;
        if (!point) {
          app.pointerWorld = null;
          return;
        }
        app.pointerWorld = this.screenToWorld(point.x, point.y);
      },
      tap: (tap) => {
        // Some touch browsers emit a compatibility click after the HUD button has switched views.
        // It must not land on the newly revealed map and replace the player's selection.
        if (performance.now() - app.viewChangedAt < 250) return;
        // Above the skyline of the Dimensional Map there is no mountain under the pointer: that is a click on nothing too.
        const screen = { x: tap.x, y: tap.y };
        const placing = tap.secondary || app.tourTool !== null || app.tourMove !== null;
        // Existing markers are explicit screen targets, except while a tool is waiting for a new
        // ground position—the requested destination must not snap back to a nearby marker.
        const marker = !placing ? this.routeMarkerAtScreen(screen, tap.kind !== 'mouse') : null;
        const hits = marker ? [marker] : this.screenToWorldHits(tap.x, tap.y);
        const pos = hits[0] ?? { x: -1e5, y: -1e5 };
        if (!marker && app.view === 'ops' && this.tilt > 0.999 && placing && hits.length > 1) {
          app.toast('Slopes overlap here. Press P for Classic 2D to place this point on hidden terrain.', 'warn');
          return;
        }
        if (app.view === 'ops' && !inWorld(pos)) {
          // The foothills around the resort are scenery. A click out there is a click on nothing: it can
          // clear the selection, but it never selects, targets or sets a waypoint.
          if (!tap.secondary && app.targeting === null) app.worldClick(pos, false, { landmark: null, zone: null });
          return;
        }
        const ordered = !tap.secondary && app.view === 'field' && usable() && app.targeting === null;
        const hit = this.hitTest(pos, screen, tap.kind !== 'mouse');
        // A click on a tow's line, clear of any landmark, picks the tow: it is lit and named with its state.
        if (app.view === 'ops' && !placing && !marker && !tap.secondary && app.targeting === null && usable() && !app.sim.state.paused) {
          const tow = hit.landmark ? null : towNear(screen, tap.kind !== 'mouse' ? 22 : 12, (p) => this.worldToScreen(p));
          if (tow) {
            this.pickTow(tow);
            return;
          }
          this.towPicked = null;
        }
        app.worldClick(pos, tap.secondary, hit);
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
    const box = this.mapWorld();
    return {
      x: clamp(center.x, box.minX + Math.min(0, slack.x), box.maxX + Math.max(0, slack.x)),
      y: clamp(center.y, box.minY + Math.min(0, slack.y), box.maxY + Math.max(0, slack.y)),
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
          const on = this.onMap(place);
          this.reveal = this.clampOps({ x: on.x + slack.x, y: on.y + slack.y }, this.opsZoom);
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

  private fitCenter(): Vec {
    const box = this.mapResort();
    return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
  }

  /** The zoom at which the whole resort, summit ridge to valley road, fits the map area the HUD leaves free. */
  private fitZoom(): number {
    const i = this.app.insets;
    const w = Math.max(160, this.scale.width - i.left - i.right - FIT_PAD * 2);
    const h = Math.max(160, this.scale.height - i.top - i.bottom - this.sheetRow() - FIT_PAD * 2);
    const box = this.mapResort();
    return Math.min(w / (box.maxX - box.minX), h / (box.maxY - box.minY));
  }

  /**
   * On an upright screen the flat sheet is narrow enough to clear the folded sheet's one row without being
   * asked to. The Dimensional Map is taller, with the peaks and the sky over them, so its fit leaves that row free.
   */
  private sheetRow(): number {
    return this.app.mapAtTop ? TILT.sheet * this.tilt : 0;
  }

  /** For the browser checks: the fitted zoom, the world rows it has to show, and the same resort as a box on the map that is showing. */
  fitInfo(): { zoom: number; top: number; bottom: number; adjusted: boolean; box: Box } {
    return { zoom: this.fitZoom(), top: RESORT_BOUNDS.minY, bottom: RESORT_BOUNDS.maxY, adjusted: this.opsAdjusted, box: { ...this.mapResort() } };
  }

  private zoomOps(factor: number, anchor: { x: number; y: number } | null, continuous = false): void {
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
    this.opsAdjusted = next > fit * (continuous ? 1 : 1.02);
    if (!this.opsAdjusted) this.opsCenter = this.fitCenter();
  }

  private controllerMap(action: MapPadAction, dt: number): void {
    const app = this.app;
    if (app.camera.blend < 0.96) return;
    const p = app.pad;
    const c = app.clear;
    const l = c.r - c.l > 48 ? c.l + 14 : 14;
    const r = c.r - c.l > 48 ? c.r - 14 : this.scale.width - 14;
    const t = c.b - c.t > 48 ? c.t + 14 : 14;
    const b = c.b - c.t > 48 ? c.b - 14 : this.scale.height - 14;
    const visible = (at: Vec): boolean => at.x >= l && at.x <= r && at.y >= t && at.y <= b;
    if (!this.padMapPoint || app.targeting !== this.padMapTargeting) {
      this.padMapTargeting = app.targeting;
      const here = app.targeting === 'moxie' ? this.worldToScreen(app.sim.state.player.pos) : null;
      this.padMapPoint = here && visible(here) ? here : { x: (l + r) / 2, y: (t + b) / 2 };
      this.padSnap = null;
    }
    let at = this.padMapPoint;
    if (this.padSnap) {
      const snapped = this.worldToScreen(this.padSnap.pos);
      if (visible(snapped)) at = this.padMapPoint = snapped;
      else this.padSnap = null;
    }
    at.x = clamp(at.x, l, r);
    at.y = clamp(at.y, t, b);
    const placing = app.tourTool !== null || app.tourMove !== null;
    if (action === 'move') {
      const pan = p.left;
      const look = p.right;
      const zoom = p.rt - p.lt;
      if (zoom) this.zoomOps(Math.exp(zoom * dt * 1.6), at, true);
      if (pan.x || pan.y) {
        const k = dt * 420 / this.opsZoom;
        this.opsCenter = this.clampOps({ x: this.opsCenter.x + pan.x * k, y: this.opsCenter.y + pan.y * k }, this.opsZoom);
        this.opsAdjusted = true;
        this.refitting = false;
        this.reveal = null;
        this.padSnap = null;
      }
      if (look.x || look.y) {
        at.x = clamp(at.x + look.x * dt * 420, l, r);
        at.y = clamp(at.y + look.y * dt * 420, t, b);
        this.padSnap = null;
      }
      app.padCursor = { x: at.x, y: at.y, label: this.padSnap?.name ?? '' };
      return;
    }
    const candidates = mapTargets(app.sim.state, placing, app.targeting === 'cannon');
    const project = (pos: Vec): Vec => this.worldToScreen(pos);
    if (typeof action === 'number') {
      const next = mapTarget(candidates, project, at, action, this.padSnap?.key ?? null, visible);
      if (!next) return;
      this.padSnap = next;
      const on = this.padMapPoint = project(next.pos);
      app.padCursor = { x: on.x, y: on.y, label: next.name };
      return;
    }
    // Explicit D-pad targets are not ambiguous through a ridge; free placement uses the same
    // unprojection and overlap guard as a pointer placement.
    const snapped = this.padSnap && candidates.find((candidate) => candidate.key === this.padSnap?.key)
      || (!placing && app.targeting !== 'moxie' ? mapTarget(candidates, project, at, -1, null, visible, 22) : null);
    const hits = snapped ? [snapped.pos] : this.screenToWorldHits(at.x, at.y);
    if (!snapped && (placing || action === 'waypoint') && this.tilt > 0.999 && hits.length > 1) {
      app.toast('Slopes overlap here. Open HUD controls (X) and switch to Classic 2D to place this point.', 'warn');
      return;
    }
    const pos = hits[0];
    if (!pos || !inWorld(pos)) {
      app.toast('Aim at a point on the mountain', 'info');
      return;
    }
    const hit = snapped?.hit ?? this.hitTest(pos, at);
    app.worldClick(pos, action === 'waypoint', hit);
  }

  /** How far the map's centre sits from the screen centre, in world units, because HUD panels cover part of the screen. */
  private opsShift(zoom: number): Vec {
    const i = this.app.insets;
    let bottom = i.bottom;
    if (this.app.mapAtTop) {
      // On a narrow screen the fitted resort sits against the top of the free space, clear of a bottom sheet.
      const box = this.mapResort();
      const need = (box.maxY - box.minY) * this.fitZoom() + FIT_PAD * 2;
      bottom = Math.max(bottom, this.scale.height - i.top - need);
    }
    return { x: (i.left - i.right) / 2 / zoom, y: (i.top - bottom) / 2 / zoom };
  }

  private hitTest(pos: Vec, screen: Vec | null = null, finger = false): { landmark: LandmarkId | null; zone: ZoneId | null } {
    const zoom = this.cameras.main.zoom;
    let landmark: LandmarkId | null = null;
    // A fingertip is wider than a cursor, so a landmark's marker can be touched from a little further out.
    const best = (finger ? 30 : 26) / zoom;
    // On the tilted map the reach is measured where it is seen, on the map, so a marker is as easy to hit from above as from the side.
    const tilted = this.tilt > 0 && screen !== null;
    const from = tilted ? this.cameras.main.getWorldPoint((screen as Vec).x, (screen as Vec).y) : pos;
    const away = (id: LandmarkId): number => dist(tilted ? this.onMap(LANDMARKS[id].pos) : LANDMARKS[id].pos, from);
    for (const id of Object.keys(LANDMARKS) as LandmarkId[]) {
      const l = LANDMARKS[id];
      if (l.kind === 'zone') continue;
      const building = BUILDINGS.find((b) => b.id === id);
      const reach = building ? Math.max(best, building.width / 2) : best;
      const d = away(id);
      if (d < reach && (landmark === null || d < away(landmark))) landmark = id;
    }
    // A landmark name that stands off on a leader line is part of its landmark.
    if (!landmark && screen && this.app.view === 'ops') {
      for (const box of this.labelBoxes) {
        if (!box.leader || !(box.id in LANDMARKS)) continue;
        if (screen.x >= box.x && screen.x <= box.x + box.w && screen.y >= box.y && screen.y <= box.y + box.h) landmark = box.id as LandmarkId;
      }
    }
    let zone = zoneAt(pos)?.id ?? null;
    if (tilted) {
      // The first terrain hit may be a ridge in front of the zone whose visible chip was pressed.
      // Resolve the explicit zone chip in screen space, just as landmarks are resolved above.
      let chip: ZoneId | null = null;
      let chipDistance = Infinity;
      for (const id of Object.keys(ZONES) as ZoneId[]) {
        const d = dist(this.onMap(ZONES[id].anchor), from);
        if (d < best && d < chipDistance) {
          chip = id;
          chipDistance = d;
        }
      }
      if (chip) {
        zone = chip;
        if (landmark && chipDistance <= away(landmark)) landmark = null;
      }
      // A displaced zone name is also an accessible control for terrain behind a ridge.
      if (screen) {
        for (const box of this.labelBoxes) {
          if (!(box.id in ZONES) || screen.x < box.x || screen.x > box.x + box.w || screen.y < box.y || screen.y > box.y + box.h) continue;
          // A precise landmark marker remains the more specific target when a displaced zone label
          // happens to overlap it; the zone's own chip is resolved by distance above.
          if (landmark) break;
          zone = box.id as ZoneId;
          break;
        }
      }
    }
    // With the whole resort on a phone, a fingertip's reach around a marker covers a good part of the zone beside it.
    // A touch nearer the zone's own name than the marker is meant for the zone.
    if (finger && landmark && zone && !BUILDINGS.some((b) => b.id === landmark)) {
      const name = LANDMARKS[zone as LandmarkId];
      if (name && dist(name.pos, pos) < dist(LANDMARKS[landmark].pos, pos)) landmark = null;
    }
    return { landmark, zone };
  }

  worldToScreen(world: Vec): Vec {
    if (this.chase && this.chaseMix > 0.5) {
      const on = this.chase.rig.project(world.x, world.y, this.chase.ground(world.x, world.y));
      return { x: on.x, y: on.y };
    }
    const cam = this.cameras.main;
    const at = this.onMap(world);
    return { x: (at.x - cam.midPoint.x) * cam.zoom + cam.width / 2, y: (at.y - cam.midPoint.y) * cam.zoom + cam.height / 2 };
  }

  /** A point of the snow on the screen, and whether it is in front of the lens: the follow camera stands on the snow too. */
  groundSight(world: Vec): { x: number; y: number; ahead: boolean } {
    if (this.chase && this.chaseMix > 0.5) {
      const rig = this.chase.rig;
      const on = rig.project(world.x, world.y, this.chase.ground(world.x, world.y));
      return { x: on.x, y: on.y, ahead: on.depth >= rig.near };
    }
    const on = this.worldToScreen(world);
    return { x: on.x, y: on.y, ahead: true };
  }

  // --- frame -----------------------------------------------------------------

  update(_time: number, delta: number): void {
    const began = performance.now();
    const dt = Math.min(delta, 100) / 1000;
    const app = this.app;
    app.frame(dt);
    // The step may have carried the party to the other mountain: draw the one they are on now.
    app.enterPartyRegion();
    if (app.generation !== this.generation) this.onRestart();
    const s = app.sim.state;

    const simDt = Math.max(0, s.clock.shift - this.lastShift);
    this.lastShift = s.clock.shift;
    const frozen = s.paused;
    if (frozen) this.tweens.pauseAll();
    else this.tweens.resumeAll();
    if (!frozen) this.animT += dt;
    this.watchFrames(dt);
    this.paceMoxie(s, frozen ? 0 : dt);
    this.stepActing(s, frozen ? 0 : dt);
    const express = s.lifts['summit-express'];
    if (liftAccepting(express) || express.status === 'closing') {
      const direction = express.passengers.some((p) => p.returning) ? -1 : 1;
      this.chairPhase = (1 + this.chairPhase + direction * simDt / LIFTS['summit-express'].duration) % 1;
    }

    if (app.zoomSteps !== 0) {
      this.zoomOps(Math.pow(1.35, app.zoomSteps), null);
      app.zoomSteps = 0;
    }
    if (app.fitRequests !== this.fitSeen) {
      this.fitSeen = app.fitRequests;
      this.refitting = this.opsAdjusted;
      this.reveal = null;
    }
    // The Dimensional Map is built the first time it is asked for. The toast gets a frame to show before the build holds one up.
    if (!this.terrain && !this.terrainFailed && this.terrainProbe.available && app.mapMode === 'dimensional') {
      if (this.terrainIn === 0) {
        this.terrainIn = 3;
        app.toast('Building the Dimensional Map…', 'info');
      } else if (--this.terrainIn === 0) this.buildTerrain();
    }
    this.terrain?.renderer.setDetail(app.settings.terrain === 'low' ? 'low' : 'high');
    this.switchRegion();
    const titan = this.shownRegion === 'titan';
    const wild = this.shownRegion === 'wild' || titan;
    const away = this.shownRegion !== 'resort';
    this.revealSelection(dt);
    this.leadTransit = findLiftRider(s.lifts, 'lead');
    this.updateCamera(dt, s);
    this.stepChase(dt, s);
    if (!app.controllerActive || app.view !== 'ops') {
      this.padMapPoint = this.padSnap = app.padCursor = null;
    } else if (app.modal || s.paused || app.padHud) app.padCursor = null;
    this.syncDetail();
    this.mapActors = useMapActors(this.mapActors, app.camera.blend, this.cameras.main.zoom);
    this.characters.begin(this.animT, app.settings.reducedMotion, this.mapActors, app.touch || app.settings.terrain === 'low');
    this.syncActors(s);
    this.syncRiders(s, frozen ? 0 : dt);
    this.characters.flush();
    if (wild) {
      this.hideResortActors();
      const hd = app.heli!.hd;
      const stop = !titan && hd.route && hd.stage === 'descent' ? WILD_ROUTES[hd.route]?.stops[hd.stopIndex] ?? null : null;
      const view = titan ? this.titan : this.wild;
      view?.sync({
        zoom: this.cameras.main.zoom,
        seen: this.cameras.main.worldView,
        closed: titan ? [] : LANDING_ZONE_IDS.filter((id) => hd.lzs[id] !== null).map((id) => LANDING_ZONES[id].pos),
        next: stop?.pos ?? null,
        map: app.view === 'ops',
      });
      app.perf.wildDrawn = view?.drawn ?? 0;
      this.syncHunt(hd, s, dt, frozen);
    } else if (isRoadRegion(this.shownRegion) && app.heli) {
      // The squirrels along the road.
      this.syncHunt(app.heli.hd, s, dt, frozen);
    } else if (this.huntView) {
      this.huntView.clear();
      app.perf.hunt = { squirrels: 0, flags: 0, solid: 0 };
    }
    if (isRoadRegion(this.shownRegion)) {
      this.hideResortActors();
      this.valley?.sync({ zoom: this.cameras.main.zoom, seen: this.cameras.main.worldView });
    }
    // The rescue's marks, the dug-out and the two sleds: on the Wild Mountain only, and only once the slide is in sight.
    const point = app.heli?.hd.point ?? null;
    if (point) {
      this.pointView ??= new PointView({
        sprite: (name, x, y, depth) => this.sprite(name, x, y, depth),
        setFrame: (img, name) => this.setFrame(img, name),
        seen: (facing) => this.seenFacing(facing),
      });
      const cat = wild ? app.heli?.hd.cat ?? null : null;
      this.pointView.sync({ point, cat, saw: cat?.saw ? { pos: app.sim.state.player.pos, facing: app.sim.state.player.facing, lift: this.lifted.get(this.player) ?? 0 } : null, snowcat: cat ? app.sim.state.cat.motion ?? null : null, figure: this.actorScale() * this.figureSize(), machine: this.actorScale(), solidSleds: this.chasing, onSnow: wild, time: this.animT, still: app.settings.reducedMotion || app.holdLights });
      app.perf.point = { ...this.pointView.drawn, ground: wild && point.inSight, solid: this.chasing ? this.rescueSolids : 0 };
    } else if (this.pointView) {
      this.pointView.clear();
      this.pointView = null;
    }
    if (!away) this.syncScenery(s);
    if (!away) this.tows.sync({
      lifts: s.lifts,
      simDt,
      detail: this.detail,
      zoom: this.cameras.main.zoom,
      seen: this.tilt > 0 ? null : this.cameras.main.worldView,
      reducedMotion: app.settings.reducedMotion,
    });
    this.thinCover(s, dt);
    this.drawDecals(s);
    if (!away) {
      this.drawTrails(s);
      this.drawOps(s);
      this.trailSigns.sync(navView(app).closures);
      this.syncTour(s, frozen ? 0 : dt);
      this.syncPlayground(s);
      this.updateLabels(s);
    }
    this.updateWeather(s, frozen ? 0 : dt);
    this.updateMs += (performance.now() - began - this.updateMs) * 0.06;
    const perf = app.perf;
    perf.frameMs = this.frameMs;
    perf.updateMs = this.updateMs;
    perf.quality = this.quality;
    perf.spray = this.sprayLive;
    perf.trackPoints = this.leadRider.track.length;
  }

  /**
   * Trees are drawn tall and the view looks down the hill, so a rider in the timber would disappear behind the
   * crowns below them. The few trees standing over the player thin out while they do, and fill back in after.
   */
  private thinCover(s: MissionState, dt: number): void {
    const p = s.player;
    const on = this.app.camera.blend < 0.5 && s.phase !== 'briefing' && s.phase !== 'debrief' && (p.mode === 'ski' || p.mode === 'foot');
    const over = new Set<number>();
    if (on) {
      for (const o of obstaclesIn(p.pos.x - COVER.reach, p.pos.y + 1, p.pos.x + COVER.reach, p.pos.y + COVER.below)) {
        if (o.kind !== 'tree') continue;
        const img = this.props[o.prop];
        if (!img) continue;
        const scale = img.scaleY * SUPERSAMPLE;
        if (Math.abs(o.pos.x - p.pos.x) < COVER.half * scale + 8 && o.pos.y - p.pos.y < COVER.tall * scale) over.add(o.prop);
      }
    }
    for (const prop of over) if (!this.cover.has(prop)) this.cover.set(prop, 0);
    const step = this.app.settings.reducedMotion ? 1 : dt * COVER.rate;
    for (const [prop, amount] of this.cover) {
      const next = clamp(amount + (over.has(prop) ? step : -step), 0, 1);
      const img = this.props[prop];
      if (img) img.setAlpha(this.detailShown * (1 - COVER.thin * next));
      if (next <= 0 && !over.has(prop)) this.cover.delete(prop);
      else this.cover.set(prop, next);
    }
  }

  /**
   * The Riding Playground's course: a pair of poles for each gate and the stopping area painted on the snow. Drawn
   * on the marked-line layer, which a tour is not using here.
   */
  private syncPlayground(s: MissionState): void {
    const pg = s.playground;
    if (!pg) {
      for (const pole of this.poles) pole.setVisible(false);
      return;
    }
    const g = this.tourLine;
    const px = 1 / this.cameras.main.zoom;
    const onMap = this.app.camera.blend > 0.5;
    const tall = onMap ? Math.max(30, 16 * px) : 30;
    pg.gates.forEach((gate, i) => {
      const tone = gate.state === 'cleared' ? 0x2bb3a3 : gate.state === 'missed' ? 0xe5484d : i % 2 === 0 ? 0xd8452e : 0x2f6fd0;
      g.lineStyle(Math.max(1.4, 1.6 * px), tone, gate.state === 'ahead' ? 0.5 : 0.8);
      g.lineBetween(gate.left.x, gate.left.y, gate.right.x, gate.right.y);
      [gate.left, gate.right].forEach((at, side) => {
        const n = i * 2 + side;
        let pole = this.poles[n];
        if (!pole) {
          pole = this.add.graphics();
          this.poles[n] = pole;
          this.poleKey[n] = '';
        }
        const key = `${tone}|${Math.round(tall)}`;
        if (this.poleKey[n] !== key) {
          this.poleKey[n] = key;
          const w = tall / 30;
          pole.clear();
          pole.fillStyle(0x24345c, 0.26);
          pole.fillEllipse(3 * w, 0, 13 * w, 5 * w);
          pole.fillStyle(0x1c2740, 1);
          pole.fillRect(-1.6 * w, -tall, 3.2 * w, tall);
          pole.fillStyle(tone, 1);
          pole.fillRect(-1 * w, -tall, 2 * w, tall - 2 * w);
          pole.fillStyle(0xffffff, 0.9);
          pole.fillRect(-1 * w, -tall * 0.62, 2 * w, tall * 0.2);
          // The flag points into the gate, so each pair reads as one opening.
          const dir = side === 0 ? 1 : -1;
          pole.fillStyle(tone, 1);
          pole.fillTriangle(dir * w, -tall, dir * 11 * w, -tall + 4 * w, dir * w, -tall + 8 * w);
        }
        pole.setPosition(at.x, at.y).setDepth(onMap ? DEPTH.marker : at.y).setVisible(true);
      });
    });
    for (let n = pg.gates.length * 2; n < this.poles.length; n++) this.poles[n].setVisible(false);

    const stop = pg.stop;
    const across = normalize(sub(stop.b, stop.a));
    const down = { x: -across.y, y: across.x };
    const sign = down.y >= 0 ? 1 : -1;
    const far = { x: down.x * sign * stop.length, y: down.y * sign * stop.length };
    const tone = stop.state === 'stopped' ? ((stop.distance ?? 0) <= stop.length ? 0x2bb3a3 : 0xffb02e) : stop.state === 'stopping' ? 0xffb02e : 0xd8452e;
    g.fillStyle(tone, 0.07);
    g.fillPoints([stop.a, stop.b, { x: stop.b.x + far.x, y: stop.b.y + far.y }, { x: stop.a.x + far.x, y: stop.a.y + far.y }], true);
    g.lineStyle(Math.max(3, 3 * px), tone, 0.85);
    g.lineBetween(stop.a.x, stop.a.y, stop.b.x, stop.b.y);
    g.lineStyle(Math.max(1.2, 1.4 * px), tone, 0.45);
    g.lineBetween(stop.a.x + far.x, stop.a.y + far.y, stop.b.x + far.x, stop.b.y + far.y);
    // A tick every 25 m down both sides, so a stop can be read off the snow.
    for (let d = 25; d < stop.length; d += 25) {
      const off = { x: down.x * sign * d, y: down.y * sign * d };
      for (const [end, into] of [[stop.a, 1], [stop.b, -1]] as const) {
        g.lineBetween(end.x + off.x, end.y + off.y, end.x + off.x + across.x * into * (d % 50 === 0 ? 16 : 9), end.y + off.y + across.y * into * (d % 50 === 0 ? 16 : 9));
      }
    }
  }

  private fieldZoom(): number {
    const base = clamp(Math.min(this.scale.width, this.scale.height * 1.3) / 780, 0.62, 1.3);
    // Seen from above, the valley road at speed needs the road ahead in the picture: the faster, the higher.
    const road = this.app.heli?.hd.road;
    if (road && isRoadRegion(this.shownRegion) && this.app.heli?.hd.stage !== 'descent') {
      const want = 1 / (1 + Math.max(0, road.speed) / 190);
      this.roadZoom += (want - this.roadZoom) * 0.04;
      return base * this.roadZoom;
    }
    this.roadZoom = 1;
    return base;
  }

  private roadZoom = 1;

  /** Frame time, smoothed. When frames run long the thrown snow thins out first, and comes back when they recover. */
  private watchFrames(dt: number): void {
    // The unsmoothed time since the last frame: the scene's own delta is evened out and would hide a slow machine.
    const delta = this.game.loop.rawDelta;
    if (!(delta > 0) || delta > 250) return;
    this.frameMs += (delta - this.frameMs) * 0.06;
    const pinned = this.app.effects;
    if (pinned !== 'auto') this.quality = pinned === 'full' ? 1 : QUALITY.floor;
    else if (this.frameMs > QUALITY.slowMs) this.quality = Math.max(QUALITY.floor, this.quality - QUALITY.fall * dt);
    else if (this.frameMs < QUALITY.fastMs) this.quality = Math.min(1, this.quality + QUALITY.rise * dt);
  }

  /**
   * Moxie's acting this frame: low on a squirrel that has not seen her, nose up into the wind, head cocked to a sound,
   * how she digs, and the shake-off once everyone is out of the snow (dog-acting.ts). The rules are untouched.
   */
  private stepActing(s: MissionState, dt: number): void {
    const m = s.moxie;
    const hd = this.app.heli?.hd ?? null;
    const played = s.control.owner === 'moxie';
    const d = s.control.moxie;
    if (m.aboard || hd?.moxieAboard) {
      this.acting.reset();
      this.dogAct = null;
      return;
    }
    const hunt = hd?.hunt && !hd.hunt.over ? hd.hunt : null;
    let quarry: { pos: Vec; alarmed: boolean } | null = null;
    let gap = 400;
    for (const q of hunt?.squirrels ?? []) {
      if (q.mode === 'treed' || q.mode === 'tunnel') continue;
      const far = dist(q.pos, m.pos);
      if (far < gap) {
        gap = far;
        quarry = { pos: q.pos, alarmed: q.mode !== 'forage' };
      }
    }
    const point = hd?.point ?? null;
    const victims = point?.victims ?? [];
    const allOut = victims.length > 0 && victims.some((v) => v.outAt !== null)
      && victims.every((v) => v.status !== 'buried' && v.status !== 'found' && v.status !== 'digging');
    const heard = this.app.heli?.moxieEars()?.toward ?? null;
    const gait = this.chaseGait(s);
    this.dogAct = this.acting.step({
      time: this.animT, dt, reduced: this.app.settings.reducedMotion, gait,
      speed: played ? d.speed : this.moxieSpeed,
      heading: played ? d.heading : Math.atan2(m.facing.y, m.facing.x),
      at: m.pos, quarry, heard,
      working: !!hunt || point?.phase === 'rescue' || m.state === 'ranging' || m.state === 'clue' || m.state === 'interest',
      // One hole from another: where she is, to the nearest few metres.
      hole: gait === 'dig' ? Math.round(m.pos.x / 30) * 7 + Math.round(m.pos.y / 30) * 13 : null,
      allOut, under: (m.height ?? 0) < -1,
    });
    // The snow comes off her coat, all round her.
    if (this.dogAct.fling) this.kickSnow(m.pos, m.facing, 0, KICKED.shake, 1);
  }

  /** How fast Moxie is covering ground, from where the rules put her. Her gait is drawn from it. */
  private paceMoxie(s: MissionState, dt: number): void {
    const m = s.moxie;
    if (dt <= 0) return;
    const moved = this.moxieLast && !m.aboard ? Math.min(240, dist(this.moxieLast, m.pos) / dt) : 0;
    this.moxieLast = { x: m.pos.x, y: m.pos.y };
    this.moxieSpeed += (moved - this.moxieSpeed) * Math.min(1, dt * 9);
    // One full stride every 17 metres at a run; shorter, quicker ones as she slows to a trot.
    this.moxieStride += (this.moxieSpeed * dt) / (9 + 8 * clamp(this.moxieSpeed / 110, 0, 1));
  }

  /** Whether the player is out riding or walking with their gear carried: the views the riding camera frames. */
  private riderOut(s: MissionState): boolean {
    const p = s.player;
    return (s.phase === 'tour' || s.phase === 'practice' || s.phase === 'day-off') && (p.hike !== null || (p.mode === 'ski' && p.ride !== null));
  }

  /**
   * Which way the line being followed goes from here, read `lineReach` along it: through the markers still to come
   * on a tour, or along a route being ridden. Null when there is no line, or none of it left.
   */
  private wayAhead(s: MissionState): Vec | null {
    const p = s.player.pos;
    const pts: Vec[] = [p];
    if (s.tour && s.phase === 'tour') {
      for (const m of s.tour.route) if (!m.reached) pts.push(m.pos);
    } else if (s.player.moveTarget) pts.push(s.player.moveTarget, ...this.app.route);
    if (pts.length < 2) return null;
    let left: number = CINEMA.lineReach;
    let at = p;
    for (let i = 1; i < pts.length && left > 0; i++) {
      const d = dist(pts[i - 1], pts[i]);
      if (d >= left) {
        const k = left / d;
        at = { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * k };
        left = 0;
      } else {
        at = pts[i];
        left -= d;
      }
    }
    const d = dist(p, at);
    return d < 30 ? null : { x: (at.x - p.x) / d, y: (at.y - p.y) / d };
  }

  /**
   * The riding camera. It looks ahead of a rider along a blend of three things: the way they are going, more the
   * faster they go; the fall line under them, more the steeper it is; and the marked line in front of them, read far
   * enough along to see a turn or a switchback coming. So the snow about to be ridden is on screen whether downhill
   * points down the screen, left or right. It pulls back a little with speed and on steep pitches. Both ease slowly:
   * nothing jumps, not through a hard turn and not when the line starts a new leg. The classic view, reduced motion
   * and the operations map leave it out altogether.
   */
  private rideLook(dt: number, s: MissionState): void {
    const app = this.app;
    const p = s.player;
    const ride = p.mode === 'ski' ? p.ride : null;
    const hike = p.hike;
    const on = (!!ride || !!hike) && app.settings.camera === 'cinematic' && !app.settings.reducedMotion;
    if (!on) {
      const k = app.settings.reducedMotion || app.settings.camera !== 'cinematic' ? 1 : 1 - Math.exp(-dt * CINEMA.lookRate);
      this.ahead = { x: this.ahead.x * (1 - k), y: this.ahead.y * (1 - k) };
      this.pull += (1 - this.pull) * k;
      return;
    }
    const pace = ride ? (ride.down > 0 ? 0 : smoothstep(16, CINEMA.fullSpeed, ride.speed)) : 0;
    const slope = slopeAt(p.pos);
    const steep = smoothstep(0.05, 0.4, slope.pitch);
    const heading = ride ? { x: Math.cos(ride.heading), y: Math.sin(ride.heading) } : p.facing;
    // Standing with the group, or meeting it, the camera is for the people. Out on the hill it is for the way on.
    const leading = this.riderOut(s) && !(s.tour && s.tour.order === 'hold');
    const way = leading ? this.wayAhead(s) : null;
    // A line that doubles back counts for less the harder it points against the way the rider is going.
    const agree = way ? clamp(1 + (way.x * heading.x + way.y * heading.y) * pace, 0.25, 1) : 0;
    const wh = CINEMA.heading * (ride ? pace : hike && hike.speed > 1 ? 0.6 : 0);
    const wf = ride && leading ? CINEMA.fall * steep : 0;
    const wl = way ? CINEMA.line * agree : 0;
    let dx = heading.x * wh + slope.fall.x * wf + (way ? way.x * wl : 0);
    let dy = heading.y * wh + slope.fall.y * wf + (way ? way.y * wl : 0);
    const len = Math.hypot(dx, dy);
    // How far: all the way at speed; a little when stopped above a slope or walking, so the way on is never off screen.
    const rest = leading ? CINEMA.rest * Math.max(ride ? steep : 0, way ? 1 : 0, hike ? 0.6 : 0) : 0;
    const reach = len < 0.001 ? 0 : Math.max(pace, rest * (1 - pace));
    if (len >= 0.001) {
      dx = (dx / len) * reach;
      dy = (dy / len) * reach;
    } else dx = dy = 0;
    const pull = 1 - CINEMA.zoomOut * pace - CINEMA.steepOut * pace * smoothstep(0.55, 0.95, ride ? ride.pitch : 0);
    const kl = 1 - Math.exp(-dt * CINEMA.lookRate);
    const kz = 1 - Math.exp(-dt * CINEMA.zoomRate);
    this.ahead = { x: this.ahead.x + (dx - this.ahead.x) * kl, y: this.ahead.y + (dy - this.ahead.y) * kl };
    this.pull += (pull - this.pull) * kz;
  }

  /** A lean toward the group or the dog, giving way to the look ahead of a rider at speed. `room` is how far the camera may lean, in world units. */
  private withAhead(lean: Vec, room: Vec): Vec {
    const m = Math.min(1, Math.hypot(this.ahead.x, this.ahead.y));
    if (m < 0.001) return leanWithLook(lean, this.lookRig.look, room);
    const keep = 1 - CINEMA.yield * m;
    return leanWithLook({
      x: lean.x * keep + this.ahead.x * room.x * CINEMA.ahead,
      y: lean.y * keep + this.ahead.y * room.y * CINEMA.ahead,
    }, this.lookRig.look, room);
  }

  /** The controller looks relative to the existing follow camera; it never detaches it. */
  private lookWithController(dt: number, s: MissionState): void {
    const app = this.app;
    const enabled = app.controllerActive && !app.modal && !s.paused && !app.padHud && app.view === 'field';
    const ride = enabled && s.player.mode === 'ski' ? s.player.ride : null;
    this.lookRig.update(dt, {
      x: app.pad.right.x, y: app.pad.right.y, enabled,
      sensitivity: app.settings.gamepad.cameraSensitivity, invertY: app.settings.gamepad.invertY,
      recenter: app.padCameraCenter, mode: app.settings.camera, reducedMotion: app.settings.reducedMotion,
      speed: ride?.speed, heading: ride && (app.pad.right.x || app.pad.right.y) ? headingVec(ride) : null,
    });
  }

  private updateCamera(dt: number, s: MissionState): void {
    const app = this.app;
    const cam = this.cameras.main;
    const target = app.view === 'ops' ? 1 : 0;
    if (app.settings.reducedMotion) this.blend = target;
    else this.blend = target > this.blend ? Math.min(target, this.blend + dt * 3.4) : Math.max(target, this.blend - dt * 3.4);
    const e = this.blend * this.blend * (3 - 2 * this.blend);
    this.stepTilt(dt, e, s);

    const W = this.worldSize();
    const fit = this.fitZoom();
    if (this.refitting) {
      // Fit Resort: ease back to the whole mountain, then hand over to the fitted view.
      const home = this.fitCenter();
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
      this.opsCenter = this.fitCenter();
    }
    this.opsZoom = Math.max(this.opsZoom, fit);
    this.rideLook(dt, s);
    this.lookWithController(dt, s);
    // The Tactical Top-Down camera stands further off than the guided one, to show the ground round the Lead.
    const stood = s.control.owner !== 'moxie' && !this.chaseForced && app.leadCamera === 'tactical' ? TACTICAL_ZOOM : 1;
    this.tacticalZoom = app.settings.reducedMotion ? stood : this.tacticalZoom + (stood - this.tacticalZoom) * (1 - Math.exp(-dt * 5));
    const fz = this.fieldZoom() * this.pull * this.lookRig.look.zoom * this.tacticalZoom;
    const zoom = Math.exp(Math.log(fz) * (1 - e) + Math.log(this.opsZoom) * e);

    const halfW = cam.width / 2 / fz;
    const halfH = cam.height / 2 / fz;
    // Whoever is being played is who the field view frames: the Lead, exactly as ever, or Moxie from above.
    const dogward = s.control.owner === 'moxie' || this.chaseForced ? 1 : 0;
    this.dogFocus = app.settings.reducedMotion ? dogward : approach(this.dogFocus, dogward, dt * 1.9);
    const toDog = smoothstep(0, 1, this.dogFocus);
    const lead = s.player.pos;
    let p = toDog <= 0 ? lead : { x: lead.x + (s.moxie.pos.x - lead.x) * toDog, y: lead.y + (s.moxie.pos.y - lead.y) * toDog };
    // Aboard the helicopter the view flies with the aircraft as it is drawn: lifted off the snow by its height, so it
    // stays in the picture as it climbs out rather than leaving the camera behind at the pad.
    const hdView = app.heli?.hd;
    if (hdView?.leadAboard && (s.heli.state === 'inbound' || s.heli.state === 'landed' || s.heli.state === 'departing')) {
      const lift = this.tilt > 0 ? 0 : s.heli.altitude * 460 * 0.85;
      p = { x: s.heli.pos.x, y: s.heli.pos.y - lift };
    }
    let fx: number;
    let fy: number;
    const thumbs = app.touch && app.layout !== 'wide';
    // Framed in what the HUD leaves clear, the camera may run past the edge of the world by as much as the HUD covers.
    const framed = (c: { l: number; t: number; r: number; b: number }, look: Vec): Vec => {
      const cx = p.x + look.x + (cam.width / 2 - (c.l + c.r) / 2) / fz;
      const cy = p.y + look.y + (cam.height / 2 - (c.t + c.b) / 2) / fz;
      return {
        x: clamp(cx, Math.min(halfW - c.l / fz, W.width / 2), Math.max(W.width - halfW + (cam.width - c.r) / fz, W.width / 2)),
        y: clamp(cy, Math.min(halfH - c.t / fz, W.height / 2), Math.max(W.height - halfH + (cam.height - c.b) / fz, W.height / 2)),
      };
    };
    const c = app.clear;
    if (thumbs && c.r - c.l >= 40 && c.b - c.t >= 40) {
      // Thumb controls: the patroller stands in the middle of the snow that is actually showing, between the
      // objective strip and the thumbs.
      const half = { x: (c.r - c.l) / 2 / fz, y: (c.b - c.t) / 2 / fz };
      const at = framed(c, this.withAhead(s.tour && s.phase !== 'incident' ? this.groupLook(dt, s, half) : this.moxieLook(dt, s, half), half));
      fx = at.x;
      fy = at.y;
    } else {
      // The HUD covers the top and bottom of the screen, so the camera may run that far past the
      // edge of the world. Otherwise the patroller ends up underneath the ability bar at the base.
      const narrow = cam.width < 720;
      const over = { top: (narrow ? 190 : 90) / fz, bottom: (narrow ? 210 : 150) / fz };
      // Someone riding is framed in the playfield the Riding HUD leaves them: the middle of it, less the look ahead,
      // so they sit in its upper half coming down the screen and the snow ahead has the room. The view eases into
      // that framing when a ride starts and out of it when it ends.
      const f = app.play;
      const fits = !narrow && f.r - f.l >= 240 && f.b - f.t >= 200;
      const want = fits && this.riderOut(s) ? 1 : 0;
      this.rideView = app.settings.reducedMotion ? want : this.rideView + (want - this.rideView) * (1 - Math.exp(-dt * CINEMA.frameRate));
      const w = fits ? this.rideView : 0;
      const half = { x: (f.r - f.l) / 2 / fz, y: (f.b - f.t) / 2 / fz };
      // On a tour the camera leans back toward the group, so the people following are in the picture with the Lead.
      const legacy = { x: Math.max(0, halfW - app.insets.left / fz - 80), y: Math.max(0, halfH - over.top - 60) };
      const room = { x: legacy.x + (half.x - legacy.x) * w, y: legacy.y + (half.y - legacy.y) * w };
      const lean = this.withAhead(!s.tour ? (this.look = { x: 0, y: 0 }) : s.phase !== 'incident' ? this.groupLook(dt, s, room) : this.alertLook(dt, s, room), room);
      fx = W.width > halfW * 2 ? clamp(p.x + lean.x, halfW, W.width - halfW) : W.width / 2;
      fy = W.height > halfH * 2 ? clamp(p.y + lean.y, halfH - over.top, W.height - halfH + over.bottom) : W.height / 2;
      if (w > 0.001) {
        const at = framed(f, lean);
        fx += (at.x - fx) * w;
        fy += (at.y - fy) * w;
      }
    }
    const shift = this.opsShift(this.opsZoom);
    const ox = this.opsCenter.x - shift.x;
    const oy = this.opsCenter.y - shift.y;

    // The field camera's point is a place on the mountain; the map's is a place on the map. While the map is tilted
    // the two are joined on the map.
    const field = this.onMap({ x: fx, y: fy });
    cam.setZoom(zoom);
    cam.centerOn(field.x + (ox - field.x) * e, field.y + (oy - field.y) * e);
    // The camera paints the background on the classic map and stands aside for the terrain canvas on the tilted one.
    const under = this.tilt > 0 || this.chaseMix > 0;
    if (cam.transparent !== under) cam.setBackgroundColor(under ? 'rgba(0,0,0,0)' : BACKDROP_INK);
    app.camera = { zoom, x: cam.midPoint.x, y: cam.midPoint.y, blend: e, tilt: this.tilt };
    this.warp.t = this.tilt;
    this.warp.zoom = zoom;
    this.detail = smoothstep(DETAIL.from, DETAIL.to, zoom);
    this.reportMap();
  }

  /**
   * Turns the map between top-down and dimensional. The turn only ever happens on the operations map: the tilt is
   * tied to the second half of the move from the field view, so the field view is top-down whatever the map is set to.
   */
  private stepTilt(dt: number, e: number, s: MissionState): void {
    const app = this.app;
    const terrain = this.terrain;
    // The Dimensional Map is the resort's: over the Wild Mountain the map stays flat.
    const on = terrain !== null && !terrain.renderer.lost && app.mapMode === 'dimensional' && this.shownRegion === 'resort' ? 1 : 0;
    // With no graphics hardware every frame of the turn is a wait, so there the map changes in one step.
    if (app.settings.reducedMotion || this.terrainProbe.software) this.dimEase = on;
    else this.dimEase = on > this.dimEase ? Math.min(on, this.dimEase + dt * TILT.rate) : Math.max(on, this.dimEase - dt * TILT.rate);
    const arrived = this.terrainProbe.software ? (e >= 0.999 ? 1 : 0) : smoothstep(0.5, 1, e);
    const next = terrain ? smoothstep(0, 1, this.dimEase) * arrived : 0;
    // The weather the terrain is lit by: flat grey light in a storm. Stepped, so a slow change is not a redraw every frame.
    const steps = this.terrainProbe.software ? 8 : 40;
    this.storm = Math.round(clamp((1 - s.weather.visibility) + (s.weather.cloudCover ?? 0) * 0.21, 0, 1) * steps) / steps;
    if (next === this.tilt) return;
    if (this.opsAdjusted && terrain) {
      // Keep the place the player was looking at in the middle, and as much of the mountain on screen.
      const fitBefore = this.fitZoom();
      const world = terrain.projection.unwarp(this.opsCenter.x, this.opsCenter.y, this.tilt);
      this.tilt = next;
      if (world) this.opsCenter = terrain.projection.warp(world.x, world.y, next);
      this.opsZoom = (this.opsZoom / fitBefore) * this.fitZoom();
      if (this.reveal) this.reveal = null;
    }
    this.tilt = next;
    // Ropes and old tracks are drawn once and kept: lay them again on the map as it is now.
    this.ropeSignature = '';
    this.rutsDirty = true;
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
    // The resort's painting and detail stay put away while the Wild Mountain is shown; showResort makes this redo it.
    if (this.shownRegion !== 'resort') return;
    const detail = this.detail;
    const tilt = this.tilt;
    const turned = tilt !== this.tiltShown;
    if (turned || Math.abs(detail - this.detailShown) > 0.004 || (detail === 0) !== (this.detailShown === 0) || (detail === 1) !== (this.detailShown === 1)) {
      this.detailShown = detail;
      const visible = detail > 0.01;
      // The painted ground gives way to the terrain as the map starts to tilt, and is gone for the rest of the turn.
      const paint = 1 - smoothstep(0, TILT.fade, tilt);
      this.overview.setAlpha((1 - detail) * paint).setVisible(detail < 0.99 && paint > 0);
      for (const img of this.painted) img.setAlpha(paint).setVisible(paint > 0);
      for (const img of this.fine) img.setAlpha(detail).setVisible(visible);
      this.cable.setAlpha(detail).setVisible(visible && tilt <= 0);
      this.ropes.setAlpha(detail).setVisible(visible);
    }
    if (turned) {
      // The terrain renderer stands the trees, the buildings and the lift on the mountain: the scene's own copies sit out.
      const filter = tilt > 0 ? this.cameras.main.id : 0;
      if (this.terrainArt[0]?.cameraFilter !== filter) for (const img of this.terrainArt) img.cameraFilter = filter;
      this.tiltShown = tilt;
    }
    const zoom = this.cameras.main.zoom;
    for (const item of this.standouts) item.img.setScale(clamp(DETAIL.from / zoom, 1, item.max) / SUPERSAMPLE);
  }

  /** Figures and markers grow as the camera pulls back so they stay readable on the map. */
  private actorScale(): number {
    return clamp(0.36 / this.cameras.main.zoom, 1, 3.6);
  }

  /** The Lead down a Titan tree well: how far their solid figure is in the snow, to the shoulders. */
  private leadSunk(): number {
    return this.app.heli?.hd.titan?.stuck?.kind === 'well' && !this.replaying ? LEAD_HIPS * FIGURE.follow * 1.5 : 0;
  }

  /** People against the mountain: a share of `actorScale`, smaller in the follow camera (see figure-scale.ts). */
  private figureSize(): number {
    return figureSize(this.chasing, this.actorScale());
  }

  private place(img: Img, pos: Vec, scale: number, flip = false, lift = 0): void {
    img.setPosition(pos.x, pos.y - lift);
    img.setScale((flip ? -scale : scale) / SUPERSAMPLE, scale / SUPERSAMPLE);
    img.setDepth(pos.y);
    if (lift > 0) this.lifted.set(img, lift);
    else this.lifted.delete(img);
  }

  /** Map heading is a tangent of the same warp that places the actor's anchor. */
  private actorHeading(pos: Vec, facing: Vec): number {
    if (this.chasing && this.chase) return this.chase.rig.screenAngle(Math.atan2(facing.y, facing.x));
    if (this.tilt <= 0 || !this.terrain) return Math.atan2(facing.y, facing.x);
    const a = this.onMap(pos);
    const b = this.onMap({ x: pos.x + facing.x * 12, y: pos.y + facing.y * 12 });
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  private actorInView(pos: Vec): boolean {
    if (this.chasing) {
      const s = this.app.sim.state;
      const hd = this.chaseSubject === 'heli' ? this.app.heli?.hd : null;
      const craft = hd ? drawnCraft(hd.heli, hd.region) : null;
      return dist(pos, craft ? craft : this.chaseSubject === 'cat' ? s.cat.pos : this.chaseSubject === 'lead' ? s.player.pos : s.moxie.pos) < CHASE.sprites;
    }
    const view = this.cameras.main.worldView;
    const at = this.onMap(pos);
    return at.x > view.x - 160 && at.x < view.right + 160 && at.y > view.y - 160 && at.y < view.bottom + 160;
  }

  private contactShadow(img: Img, pos: Vec, k: number, width: number, shade: number, show = true): void {
    img.setVisible(show && !this.mapActors);
    if (img.visible) img.setPosition(pos.x + 2 * k, pos.y + 1).setScale(width * k / SUPERSAMPLE, 0.62 * k / SUPERSAMPLE).setAlpha(shade);
  }

  private syncActors(s: MissionState): void {
    const k = this.actorScale();
    // People and the dog are drawn at their own size against the mountain (see figure-scale.ts); machines and markers keep theirs.
    const fk = k * this.figureSize();
    const p = s.player;
    const f = this.facingX;
    const rescue = s.dayOff?.rescue;

    const playerSide = this.seenFacing(p.facing).x;
    if (Math.abs(playerSide) > 0.25) f.player = playerSide > 0 ? 1 : -1;
    const digging = !!s.search.strike && !s.patient && dist(p.pos, s.search.strike) < 50 && s.search.digProgress > 0;
    if (p.mode === 'snowmobile' && !this.mapActors) {
      this.setFrame(this.player, 'snowmobile-ridden');
      this.place(this.player, p.pos, k, f.player < 0, p.moving ? Math.sin(this.animT * 30) * 0.8 : 0);
    } else if (p.mode === 'ski') {
      // Posed with the riders, from the ride itself.
      this.place(this.player, p.pos, fk);
    } else {
      const lastProbe = s.search.lastReading;
      const probing = !!lastProbe && s.clock.shift - lastProbe.at < 0.65 && dist(p.pos, lastProbe.pos) < 25;
      // In line for a lift the rules walk the Lead up to where it loads; aboard one, the riders' pass poses the figure.
      const transit = this.leadTransit;
      const queueing = !!transit && !transit.passenger && dist(p.pos, LIFTS[transit.id].base) >= 1;
      // On a rescue the Lead digs where Moxie has marked, and packs whoever comes out into the sled.
      const crew = s.heliDrop?.point && !p.moving ? s.heliDrop.point.rescuers.lead.task : null;
      const pose: RiderPose = p.channel?.kind === 'shovel-snowmobile' || crew === 'dig' ? 'shovel' : digging || probing ? 'probe'
        : crew === 'pack' || p.channel?.kind === 'stabilize' || (!p.moving && !queueing && this.animT < this.guestContactUntil) ? 'assist'
          : p.channel ? 'inspect'
            : p.moving || queueing ? (p.mode === 'towing' ? 'sled' : 'walk') : 'stand';
      // Digging or packing, the Lead is turned to the hole whichever way they walked up to it.
      const hole = crew === 'dig' || crew === 'pack' ? s.heliDrop?.point?.victims[s.heliDrop.point.rescuers.lead.victim ?? -1]?.hole : undefined;
      const look = hole && dist(p.pos, hole) > 1 ? normalize(sub(hole, p.pos)) : p.facing;
      // Out of the snowcat with the chainsaw at a fallen tree, the figure on the snow is Tomas: the Lead is at the sticks.
      const saw = this.app.heli?.hd.cat?.saw;
      if (saw) this.characters.rider(this.player, 'tomas', 'foot', this.actorHeading(p.pos, look), saw.at !== null ? 'saw' : saw.hop ? 'assist' : p.moving ? 'walk' : 'stand');
      else if (!transit?.passenger) this.characters.rider(this.player, 'lead', 'foot', this.actorHeading(p.pos, look), this.ducked(pose, p.pos));
      // Climbing over the trunk: up onto it and down the far side.
      const hop = saw?.hop ? Math.min(1, saw.hop.t / SAW_FOOT.hop) : 0;
      this.place(this.player, p.pos, fk, false, saw?.hop ? 4 * hop * (1 - hop) * SAW_FOOT.height * fk : 0);
    }
    if (p.mode !== 'ski') this.player.setRotation(0);
    this.player.setVisible(!rescue && p.mode !== 'snowcat' && !this.app.heli?.hd.leadAboard);
    this.contactShadow(this.playerShadow, p.pos, p.mode === 'snowmobile' ? k : fk, p.mode === 'snowmobile' ? 1.5 : 0.8, 0.95, this.player.visible);

    const sledSide = this.seenFacing(s.snowmobile.facing).x;
    if (Math.abs(sledSide) > 0.25) f.snowmobile = sledSide > 0 ? 1 : -1;
    // A tour starts at the top of the lift on skis: the snowmobile stays in the shed. The one out on a tour is
    // Tomas's, standing where its tracks ran out while he goes on from there on foot.
    const parked = s.tour?.parkedSled ?? rescue?.parked ?? null;
    this.snowmobile.setVisible(parked ? s.phase !== 'debrief' : p.mode !== 'snowmobile' && !s.tour && !rescue);
    this.place(this.snowmobile, parked ? parked.pos : s.snowmobile.pos, k, parked ? false : f.snowmobile < 0);

    // Moxie
    const m = s.moxie;
    const dogSide = this.seenFacing(m.facing).x;
    if (Math.abs(dogSide) > 0.2) f.moxie = dogSide > 0 ? 1 : -1;
    const barking = m.barkAge < 0.55;
    // Across the Lead's line above a cliff she stands square and barks, the way she does at a find.
    const tourAlert = tourAlerting(s) || this.app.heli?.hd.guard?.state === 'holding';
    const bubble = m.state === 'alert' || tourAlert ? 'bubble-alert'
      : m.state === 'clue' ? 'bubble-clue'
        : m.state === 'interest' ? 'bubble-nose'
          : m.state === 'recovering' ? 'bubble-rest' : null;
    // Moxie in the snowcat, or clipped in on the helicopter's cabin floor, is not drawn on the snow.
    const seated = m.aboard || !!this.app.heli?.hd.moxieAboard;
    const surface = m.moving && !seated ? this.app.sim.snow.surfaceAt(m.pos) : 'groomed';
    if (m.moving) this.dogLastMoveAt = this.animT;
    const settled = s.phase === 'muster' || s.tour?.order === 'hold' || this.animT - this.dogLastMoveAt > 1.65;
    const ruled = dogPose(m.state, m.moving, this.moxieSpeed, surface, barking, tourAlert, settled);
    // Her acting over the pose the rules give: never over a bark, nor over her sitting or resting.
    const acted = this.dogAct?.drawn ?? null;
    const dog = acted && ruled !== 'alert' && ruled !== 'rest' && (ruled !== 'sit' || acted === 'shake') ? acted : ruled;
    if (!seated && this.actorInView(m.pos)) {
      const stepping = m.moving && (dog === 'stalk' || (dog !== 'alert' && dog !== 'investigate' && !dog.startsWith('dig') && dog !== 'shake' && dog !== 'crouch' && dog !== 'listen' && dog !== 'wind'));
      this.characters.dog(this.moxie, this.actorHeading(m.pos, m.facing), dog, stepping ? this.moxieStride % 1 : undefined);
    }
    // Off her feet: over the snow in a leap, and under it, out of sight, in a dive.
    const dogHeight = m.height ?? 0;
    const under = dogHeight < -4;
    this.place(this.moxie, m.pos, fk, false, Math.max(0, dogHeight));
    this.moxie.setVisible(!seated && !under);
    this.dogShuttle.setVisible(!!m.shuttle);
    if (m.shuttle) this.place(this.dogShuttle, m.pos, Math.min(k, 2.6) * 0.72, f.moxie < 0);
    this.contactShadow(this.dogShadow, m.pos, m.shuttle ? k : fk, m.shuttle ? 1.5 : 0.86, dog === 'bound' ? 0.58 : 0.82, (!seated && !under) || !!m.shuttle);
    this.moxieBubble.setVisible(!!bubble && !seated);
    if (bubble) {
      this.setFrame(this.moxieBubble, bubble);
      const bob = this.app.settings.reducedMotion ? 0 : Math.sin(this.animT * 5) * 2;
      this.place(this.moxieBubble, m.pos, k, false, (this.mapActors ? 38 : 32) * fk - bob);
      this.moxieBubble.setDepth(DEPTH.marker);
    }
    this.moxieBark.setVisible(!m.aboard && !this.mapActors && ((barking && (m.state === 'alert' || m.state === 'interest')) || this.app.now < this.barkUntil));
    if (this.moxieBark.visible) {
      // Keep the readable word on either side of the dog's silhouette, not over her face.
      this.place(this.moxieBark, { x: m.pos.x + (f.moxie < 0 ? -62 : 22) * fk, y: m.pos.y }, 0.61 * k, false, 35 * fk);
      this.moxieBark.setDepth(DEPTH.marker + 1);
    }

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
    const tomasSide = this.seenFacing(t.facing).x;
    if (Math.abs(tomasSide) > 0.25) f.tomas = tomasSide > 0 ? 1 : -1;
    // Pulling the sled out by hand, he is on foot with the rope over his shoulder: the snowmobile is where he left it.
    const hauling = t.state === 'transport' && !!(rescue?.hauling || s.tour?.transport?.hauling);
    const riding = rescue ? rescue.travel === 'snowmobile' && !hauling
      : !hauling && (t.state === 'traveling' || t.state === 'responding' || t.state === 'transport' || t.state === 'vehicle-recovery');
    const walked = this.tomasLast !== null && dist(this.tomasLast, t.pos) > 0.04;
    this.tomasLast = { ...t.pos };
    if (riding && !this.mapActors) this.setFrame(this.tomas, 'snowmobile-tomas');
    else if (this.actorInView(t.pos)) {
      const working = rescue?.stage === 'stabilizing' || rescue?.stage === 'packaging' || rescue?.stage === 'extricating'
        || (t.state === 'on-scene' && !!s.search.strike && !s.patient && dist(t.pos, s.search.strike) < 80);
      const pose: RiderPose = hauling ? 'sled' : walked ? 'walk' : working ? 'assist'
        : t.state === 'rechecking' ? 'inspect' : this.animT < this.tomasRadioUntil ? 'radio' : 'stand';
      this.characters.rider(this.tomas, 'tomas', 'foot', this.actorHeading(t.pos, t.facing), this.ducked(pose, t.pos));
    }
    const tk = riding && !this.mapActors ? k : fk;
    this.place(this.tomas, t.pos, tk, riding && !this.mapActors && f.tomas < 0);
    this.contactShadow(this.tomasShadow, t.pos, tk, riding ? 1.45 : 0.73, 0.86);
    // On his day off he is out riding with the Lead, drawn with the party: not also at the radio.
    if (s.heliDrop?.tomasDay) for (const obj of [this.tomas, this.tomasShadow]) obj.setVisible(false);

    // Snowcat
    const cat = s.cat;
    const catSide = this.seenFacing(cat.facing).x;
    if (Math.abs(catSide) > 0.25) f.cat = catSide > 0 ? 1 : -1;
    if (this.mapActors) this.characters.rider(this.cat, cat.state === 'driven' ? 'lead' : 'ines', 'foot', this.actorHeading(cat.pos, cat.facing), 'seated');
    else this.setFrame(this.cat, cat.state === 'driven' ? 'snowcat-lit' : cat.state === 'enroute' ? 'snowcat-occupied-lit' : 'snowcat-occupied');
    const rumble = (cat.state === 'enroute' || (cat.state === 'driven' && p.moving)) && !this.app.settings.reducedMotion ? Math.sin(this.animT * 26) * 0.9 : 0;
    this.place(this.cat, cat.pos, Math.min(k, 2.6), !this.mapActors && f.cat < 0, this.mapActors ? 0 : rumble);

    // Helicopter
    const h = s.heli;
    const flying = h.state === 'inbound' || h.state === 'landed' || h.state === 'departing';
    this.heli.setVisible(flying);
    this.rotor.setVisible(flying);
    this.heliShadow.setVisible(flying);
    if (flying) {
      const lift = h.altitude * 460;
      const hk = Math.min(k, 2.4) * CRAFT.size;
      // Drawn from the side, nose first the way it is going: Heli-Drop's aircraft says its heading, the resort's is seen to move.
      const craft = this.app.heli?.hd.heli;
      const east = craft ? Math.cos(craft.heading) : h.pos.x - this.heliSeenX;
      if (Math.abs(east) > 0.02) this.heliWest = east < 0;
      this.heliSeenX = h.pos.x;
      const side = this.heliWest ? -1 : 1;
      this.place(this.heli, h.pos, hk, this.heliWest, lift);
      this.heli.setDepth(DEPTH.cable + 20);
      this.setFrame(this.rotor, `rotor-${Math.floor(this.animT * 18) % 2}`);
      this.rotor.setPosition(h.pos.x + side * 21 * hk, h.pos.y - lift - 84 * hk).setScale(hk / SUPERSAMPLE).setDepth(DEPTH.cable + 21);
      this.aloft.set(this.rotor, { x: h.pos.x, y: h.pos.y, h: lift + 84 * hk, aside: side * 21 * hk });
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
    this.aloft.set(this.drone, { x: d.x, y: d.y, h: (6 + alt * 90) * Math.min(dk, 1.6) - hover, aside: 0 });
    this.droneShadow
      .setPosition(d.x + 12 * alt, d.y + 2)
      .setScale(0.45 * dk * (1 - 0.3 * alt))
      .setAlpha(0.85 - 0.35 * alt);

    // Patient
    const patient = s.patient;
    this.patient.setVisible(!!patient && patient.carrier === 'snow');
    this.sled.setVisible(!!patient && patient.carrier === 'sled');
    if (patient?.carrier === 'snow') this.place(this.patient, patient.pos, fk);
    if (patient?.carrier === 'sled') this.place(this.sled, patient.pos, k, (rescue ? f.tomas : f.player) < 0);

    // Everyone already dug out and stabilised waits where they were found, sheltered, for the follow-up team.
    this.sheltered.forEach((img, i) => {
      const person = s.people[i];
      const show = !!person && person.status === 'rescued' && !!person.pos && patient?.personId !== person.id;
      img.setVisible(show);
      if (show && person.pos) this.place(img, person.pos, fk);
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
    const lastKnown = !s.patient ? s.incident?.lastKnown ?? rescue?.at : null;
    this.lastKnown.setVisible(!!lastKnown);
    if (lastKnown) this.lastKnown.setPosition(lastKnown.x, lastKnown.y).setScale(k / SUPERSAMPLE);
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
   * Skiers and snowboarders. Each is a body over what they ride: two skis or one board turn to the
   * rider's heading on the snow, the body leans the way the sim says the turn is going, and the
   * track and the spray come from the same path. Nothing here decides where a rider goes.
   */
  private syncRiders(s: MissionState, dt: number): void {
    const zoom = this.cameras.main.zoom;
    // Guests are people: drawn at the size people are against the mountain (see figure-scale.ts).
    const gk = clamp(0.2 / zoom, 1, 2) * 0.92 * this.figureSize();
    const budget = this.app.touch ? TRACKS.touch : TRACKS.desktop;
    const still = this.app.settings.reducedMotion;
    const close = this.detail > 0.3;
    const snow = this.app.sim.snow;
    const cap = Math.max(6, Math.round(budget.spray * this.quality));
    const fx = close && !still && dt > 0;

    // The Lead first: when the pool runs short it is the guests' plumes that thin out.
    this.syncLead(s, dt, gk, budget, cap, fx);

    s.guests.forEach((g, i) => {
      const rider = this.guests[i];
      if (!rider) return;
      // Tour guests have an outfit each. The lift-line guests share the first four.
      // Tomas, riding with the Lead on his day off, is drawn as himself.
      const variant: RiderLook = g.look ?? (g.outfit !== undefined ? g.outfit % 10 : g.variant % 4);
      const board = g.kind === 'board';
      const away = g.state === 'away';
      rider.body.setVisible(!away);
      rider.gear.setVisible(!away);
      rider.gear2.setVisible(false);
      // A guest going up is wherever the lift network has them: on a chair of the Summit Express, on a tow, or in
      // line for either. The lift-line guests the network does not carry ride the chair as they always have.
      const transit = g.state === 'lift' ? this.guestTransit(s, g.id) : null;
      const aboard = transit?.passenger ?? null;
      const seated = g.state === 'lift' && (!transit || (!!aboard && LIFTS[transit.id].kind === 'chair'));
      const towed = !seated && !!transit && !!aboard;
      const at = towed ? liftPosition(LIFTS[transit.id], aboard.elapsed, aboard.slot) : g.pos;
      this.contactShadow(rider.shadow, at, gk, 0.68, 0.77, !away && !seated);
      if (!seated) this.unseat(rider);
      if (away) {
        this.breakTrack(rider);
        rider.edge = g.edge;
        rider.last = null;
        return;
      }
      if (g.state !== 'skiing') this.breakTrack(rider);

      if (seated) {
        const lift = LIFTS[transit?.id ?? 'summit-express'];
        const chair = this.chairRide(lift, transit && aboard ? s.lifts[transit.id] : null, aboard, g.pos);
        // Seated on their own seat of the bench, skis or board hanging from the boots on the way up.
        const standing = this.seatRider(rider, variant, board ? `deck-${variant}` : 'skis', board ? 0.35 : 0, chair, g.pos, CHAIR_SEAT.body * 0.93 * this.figureSize(), gk);
        if (standing) {
          // Getting on or off: on their own feet, facing up the line, as the chair scoops them up or lets them go.
          this.poseRider(rider, {
            id: g.id, pos: standing, facing: CHAIR_FRAME.forward, kind: g.kind, lean: 0, intensity: 0, braking: 0,
            speed: 0, surface: 'groomed', edge: g.edge, wedge: 0,
          }, variant, gk, gk, g.id % 3 === 0 ? -1 : 1, 'ready', 0, undefined, this.actorInView(standing));
        }
        rider.edge = g.edge;
        rider.last = null;
        return;
      }
      if (towed) {
        // Pulled up a tow: standing on their own skis or board on the snow, holding a handle.
        const lift = LIFTS[transit.id];
        this.poseRider(rider, {
          id: g.id, pos: at, facing: towHeading(lift, aboard.elapsed), kind: g.kind, lean: 0, intensity: 0, braking: 0,
          speed: lift.speed * 0.4, surface: 'groomed', edge: g.edge, wedge: 0,
        }, variant, gk, gk, g.id % 3 === 0 ? -1 : 1, 'ready', 0, undefined, this.actorInView(at));
        rider.edge = g.edge;
        rider.owed = 0;
        rider.last = null;
        return;
      }
      if (g.state === 'shaken') {
        if (this.actorInView(g.pos)) this.characters.rider(rider.body, variant, 'foot', this.actorHeading(g.pos, g.facing), 'seated');
        this.place(rider.body, g.pos, gk);
        if (this.mapActors) rider.body.setDepth(DEPTH.marker + g.pos.y / 10000);
        rider.body.setRotation(0);
        this.setFrame(rider.gear, board ? `deck-${variant}` : 'skis');
        rider.gear.setPosition(g.pos.x + 16 * gk, g.pos.y + 3).setScale(gk / SUPERSAMPLE).setRotation(0.5).setDepth(g.pos.y - 0.5).setVisible(!this.mapActors);
        rider.edge = g.edge;
        rider.last = null;
        return;
      }

      // The rules publish where a guest is and how they lean; how fast that is comes from the last frame.
      if (dt > 0) {
        const moved = rider.last ? dist(rider.last, g.pos) / dt : 0;
        rider.speed += (Math.min(moved, 220) - rider.speed) * Math.min(1, dt * 8);
        rider.last = { x: g.pos.x, y: g.pos.y };
      }
      const onScreen = this.actorInView(g.pos);
      if (g.hiking && g.state === 'skiing') {
        // Walking a climb or a flat with the skis or the board carried: upright, no edge, no track, no thrown snow.
        this.breakTrack(rider);
        rider.edge = g.edge;
        rider.owed = 0;
        const walking = rider.speed > 3;
        // On a rescue their hands are full or free, never carrying a board: digging, packing a sled, or hauling one.
        const work: RiderPose | null = !g.work ? null : walking ? (g.work === 'tow' ? 'sled' : 'walk') : g.work === 'dig' ? 'shovel' : g.work === 'pack' ? 'assist' : 'stand';
        if (onScreen) this.characters.rider(rider.body, variant, 'foot', this.actorHeading(g.pos, g.facing), this.ducked(work ?? (walking ? 'walk' : 'stand'), g.pos));
        this.place(rider.body, g.pos, gk);
        if (this.mapActors) rider.body.setDepth(DEPTH.marker + g.pos.y / 10000);
        if (work) {
          rider.body.setRotation(0);
          rider.gear.setVisible(false);
          rider.gear2.setVisible(false);
        } else this.poseHiker(rider, g.pos, g.facing, g.kind, variant, gk, gk);
        return;
      }
      const guest = s.tour?.guests[i];
      const ability = guest?.ability ?? 0.6;
      const lean = Math.abs(g.lean);
      // Off a lip or a mogul: drawn in the air their own ride has them in, and in any trick they throw, as the Lead is.
      const air = g.state === 'skiing' && g.air && !this.mapActors ? g.air : null;
      const trick = air ? trickPose(air.trick, g.kind) : null;
      const pose: Pose = {
        id: g.id,
        pos: g.pos,
        facing: trick?.spin ? spun(g.facing, trick.spin) : g.facing,
        kind: g.kind,
        lean: g.lean,
        intensity: clamp(lean * (0.4 + 0.6 * clamp(rider.speed / RIDE[g.kind].down, 0, 1.2)), 0, 1),
        braking: 0,
        speed: rider.speed,
        surface: onScreen || g.state === 'skiing' ? snow.surfaceAt(g.pos) : 'groomed',
        edge: g.edge,
        // A careful skier holds a snowplough, opening it wider the slower and the less sure they are.
        wedge: !board && g.state === 'skiing' ? clamp((0.42 - ability) / 0.3, 0, 1) * (1 - 0.5 * lean) : 0,
      };
      this.poseRider(rider, pose, variant, gk, gk, g.id % 3 === 0 ? -1 : 1,
        air ? 'air' : guestRidingPose(g.state === 'skiing', g.state === 'held' || (rider.speed < 4 && s.tour?.order === 'hold'), rider.speed, g.lean, ability),
        guestLean(g.lean, ability, guest?.confidence ?? 0.6), undefined, onScreen,
        air ? { tuck: 0, side: 1, pitch: airPitch(air), gather: airGather(air), press: 0, ...(trick ? { grab: trick.grab, spread: trick.spread, tweak: trick.tweak } : {}) } : undefined,
        air ? air.height : 0);
      if (air && rider.shadow.visible) {
        const near = 1 - 0.6 * clamp(air.height / KICKED.shadow, 0, 1);
        rider.shadow.setScale(rider.shadow.scaleX * near, rider.shadow.scaleY * near).setAlpha(rider.shadow.alpha * near);
      }

      // Nothing on the snow under someone in the air: no track, no thrown snow, until they are down again.
      if (g.state !== 'skiing' || air) {
        if (air) this.breakTrack(rider);
        rider.edge = g.edge;
        rider.owed = 0;
        return;
      }
      this.layTrack(rider, pose, budget.spacing, budget.points);
      if (rider.edge < 0) rider.edge = g.edge;
      const bit = g.edge !== rider.edge;
      rider.edge = g.edge;
      if (fx && onScreen) {
        this.feedPlume(rider, pose, dt, cap, PLUME.guestShare, bit ? budget.perBite : 0);
        this.brushTrees(rider, pose);
      }
    });

    for (let i = s.guests.length; i < this.guests.length; i++) {
      const rider = this.guests[i];
      rider.body.setVisible(false);
      rider.shadow.setVisible(false);
      rider.gear.setVisible(false);
      rider.gear2.setVisible(false);
      rider.chair.setVisible(false);
    }
    this.syncMoxieSnow(s, dt, cap, fx);
    this.syncBootPrints(s, dt);
    this.syncDrift(s, dt, close && !still);

    this.stepSpray(dt);
    this.stepShivers();
    this.drawTracks(s, budget.life, budget.ruts);
  }

  /**
   * Put a rider's body and gear where the pose says. A skier stands on two skis, the inside one a little ahead and
   * both rolled on to their edges; a snowboarder stands across one board and goes much further over. Stopping, the
   * skis or the board are thrown across the hill. `chest` is which way a snowboarder faces: 1 regular, -1 goofy.
   */
  private poseRider(rider: RiderView, pose: Pose, variant: RiderLook, bodyScale: number, gearScale: number, chest: number,
    action: RiderPose, bodyLean: number, fraction?: number, onScreen = true, motion?: RiderMotionFit, height = 0): void {
    const board = pose.kind === 'board';
    const fx = pose.facing.x;
    const fy = pose.facing.y;
    // The rider's right on the snow. Coming down the screen leaning right, they tip screen-left.
    const rx = -fy;
    const ry = fx;
    const lean = clamp(pose.lean, -1, 1);
    const over = Math.abs(lean);
    const heading = Math.atan2(fy, fx);

    // The skid of a stop: the gear swings across the line of travel, to whichever side the rider was last turning.
    if (over > 0.2) rider.skid = lean > 0 ? 1 : -1;
    const swing = rider.skid * pose.braking * (board ? 1.25 : 1.05);
    const steer = { x: Math.cos(heading + swing), y: Math.sin(heading + swing) };
    const angle = this.actorHeading(pose.pos, steer);
    // In the air a trick moves the gear with the legs (see trickPose): a spread opens the skis wide, a tweak kicks them
    // or the board round across the flight.
    const wide = height > 0 && !board ? clamp(motion?.spread ?? 0, 0, 1) : 0;
    const kicked = height > 0 ? TWEAK_TURN * clamp(motion?.tweak ?? 0, -1, 1) : 0;
    const stance = SKI_STANCE * gearScale * (1 + 0.5 * pose.wedge + 1.6 * wide);
    const lead = 3.4 * lean * gearScale;
    const fan = action === 'fall' ? 0.8 : -0.34 * pose.wedge;
    // Both boots and equipment rotate into the skid; the position and track still follow real travel.
    const feet = { x: pose.pos.x - rx * lean * 1.4 * gearScale, y: pose.pos.y - ry * lean * 1.4 * gearScale };
    if (onScreen) this.characters.rider(rider.body, variant, pose.kind, angle, this.ducked(action, pose.pos), bodyLean, fraction, {
      scale: gearScale / bodyScale,
      skiHalf: stance / bodyScale,
      skiLead: lead / bodyScale,
      skiFan: fan,
      stance: chest,
      pace: clamp(pose.speed / RIDE[pose.kind].down, 0, 1),
      ...(motion ? { motion } : {}),
    });
    this.place(rider.body, feet, bodyScale, false, height);
    rider.body.setRotation(0);
    if (this.mapActors) {
      rider.body.setDepth(DEPTH.marker + pose.pos.y / 10000);
      rider.gear.setVisible(false);
      rider.gear2.setVisible(false);
      return;
    }

    const gs = gearScale / SUPERSAMPLE;
    // Seen from above, an edged ski or board shows less of its base.
    const edged = 1 - (board ? 0.42 : 0.5) * over;
    const depth = rider.body.depth - 0.0001;
    // Off the snow the skis or the board go up with the boots, tipped along the line of the flight.
    const tip = height > 0 ? motion?.pitch ?? 0 : 0;
    const long = gs * Math.cos(tip);
    for (const gear of [rider.gear, rider.gear2]) {
      this.groundArt.add(gear);
      this.aloft.delete(gear);
      if (height > 0) {
        this.lifted.set(gear, height);
        this.pitched.set(gear, tip);
      } else {
        this.lifted.delete(gear);
        this.pitched.delete(gear);
      }
    }
    rider.gear.setVisible(true);
    if (board) {
      this.setFrame(rider.gear, `deck-${variant}`);
      rider.gear.setPosition(feet.x, feet.y - height).setScale(long, gs * edged).setRotation(angle + kicked).setDepth(depth);
      rider.gear2.setVisible(false);
      return;
    }
    this.setFrame(rider.gear, 'ski');
    this.setFrame(rider.gear2, 'ski');
    rider.gear2.setVisible(true);
    // The inside ski leads through the turn; in a snowplough the tips come together. A spread splays the tips out.
    const set = kicked ? { x: Math.cos(heading + swing + kicked), y: Math.sin(heading + swing + kicked) } : steer;
    const splay = 0.35 * wide;
    rider.gear
      .setPosition(feet.x - set.y * stance + set.x * lead, feet.y + set.x * stance + set.y * lead - height)
      .setScale(long, gs * edged)
      .setRotation(angle + kicked + fan - splay)
      .setDepth(depth);
    rider.gear2
      .setPosition(feet.x + set.y * stance - set.x * lead, feet.y - set.x * stance - set.y * lead - height)
      .setScale(long, gs * edged)
      .setRotation(angle + kicked - fan + splay)
      .setDepth(depth);
  }

  /**
   * Someone on foot with their skis or board carried: gear against the shoulder of their walking rig.
   */
  private poseHiker(rider: RiderView, pos: Vec, facing: Vec, kind: RiderKind, variant: RiderLook, bodyScale: number, gearScale: number): void {
    if (this.mapActors) {
      rider.gear.setVisible(false);
      rider.gear2.setVisible(false);
      return;
    }
    rider.body.setRotation(0);
    const seen = this.seenFacing(facing);
    const side = seen.x >= 0 ? -1 : 1;
    const away = seen.y < -0.4;
    const gs = gearScale / SUPERSAMPLE;
    const at = { x: pos.x + side * 7 * bodyScale, y: pos.y - 22 * bodyScale };
    for (const gear of [rider.gear, rider.gear2]) {
      this.groundArt.delete(gear);
      this.aloft.set(gear, { x: pos.x, y: pos.y + (away ? -0.5 : 0.5), h: 22 * bodyScale, aside: (side * 7 + (gear === rider.gear2 ? side * 2.2 : 0)) * bodyScale });
    }
    // Carried on the back going away up the hill, in front of the shoulder coming toward the camera.
    const depth = rider.body.depth + (away ? 0.0001 : -0.0001);
    const lean = -Math.PI / 2 + side * 0.24;
    rider.gear.setVisible(true);
    if (kind === 'board') {
      this.setFrame(rider.gear, `deck-${variant}`);
      rider.gear.setPosition(at.x, at.y).setScale(gs * 0.9, gs * 0.7).setRotation(lean).setDepth(depth);
      rider.gear2.setVisible(false);
      return;
    }
    this.setFrame(rider.gear, 'ski');
    this.setFrame(rider.gear2, 'ski');
    rider.gear2.setVisible(true);
    rider.gear.setPosition(at.x, at.y).setScale(gs, gs * 0.95).setRotation(lean).setDepth(depth);
    rider.gear2.setPosition(at.x + side * 2.2 * bodyScale, at.y + 1.2 * bodyScale).setScale(gs, gs * 0.95).setRotation(lean + side * 0.09).setDepth(depth);
  }

  /** Where the lift network has a guest: a tour's guests ride as `tour:<id>`, the lift-line guests as `patrol:<id>`. */
  private guestTransit(s: MissionState, id: number): ReturnType<typeof findLiftRider> {
    let riders = this.guestRiders.get(id);
    if (!riders) {
      riders = { tour: `tour:${id}`, patrol: `patrol:${id}` };
      this.guestRiders.set(id, riders);
    }
    return findLiftRider(s.lifts, s.tour ? riders.tour : riders.patrol) ?? findLiftRider(s.lifts, s.tour ? riders.patrol : riders.tour);
  }

  /**
   * A rider aboard the Summit Express, as the view needs them: the place on the lift line their chair is over, their
   * seat on its bench (the network's own `slot`), whether they draw the chair (the lowest seat taken does), and how far
   * up the line they are, to get on and off.
   */
  private chairRide(lift: LiftDefinition, op: LiftOperation | null, passenger: LiftPassenger | null, ground: Vec): ChairRide {
    if (!op || !passenger) {
      // The lift-line guests the network does not carry ride a chair of their own, wherever the rules have them.
      return { over: ground, slot: 1, capacity: lift.capacity, first: true, elapsed: lift.duration / 2, duration: lift.duration, unloadAt: null };
    }
    const over = pointAlong(lift.path, clamp(passenger.elapsed * lift.speed, 0, lift.length));
    return {
      over, slot: passenger.slot, capacity: lift.capacity, first: chairRiders(op, passenger).first,
      elapsed: passenger.elapsed, duration: lift.duration, returning: passenger.returning,
      unloadAt: unloadPosition(lift, passenger.slot, passenger.returning ? lift.base : lift.top),
    };
  }

  /** A seated figure's pelvis and boots in its own picture: the rig's joints for the direction the atlas paints. */
  private seatedArt(look: RiderLook, angle: number): SeatedArt {
    const dir = directionIndex(angle);
    const key = `${look}/${dir}`;
    let art = this.seatedArts.get(key);
    if (!art) {
      const joints = riderJoints(look, 'foot', directionAngle(dir), 'seated', 0, 0);
      art = seatedArt(joints.hips, joints.soles);
      this.seatedArts.set(key, art);
    }
    return art;
  }

  /**
   * Sit a rider on their chair of the Summit Express. Everything is placed in the chair's own frame (`chair-seat.ts`):
   * the chair hangs from its grip on the rope going up, the rider's pelvis rests on their own seat of the bench and
   * they face up the line, and their skis or board hang from their boots in front of the bench. The backrest is on
   * the far side of the rider from wherever the picture is seen. On the overview a rider is a marker at `ground`,
   * where the rules have them.
   *
   * Getting on and getting off, the rider stands: returned is where, on the snow under their seat, and the caller
   * poses them standing there. Null while they are sitting.
   */
  private seatRider(rider: RiderView, look: RiderLook, gear: string, gearTurn: number, ride: ChairRide,
    ground: Vec, bodyScale: number, markerScale: number): Vec | null {
    const board = boardBlend(ride.elapsed);
    const unload = unloadBlend(ride.elapsed, ride.duration, ride.returning);
    const grip = { x: ride.over.x - CHAIR.cable, y: ride.over.y };
    const hang = this.cableLift(ride.over.y);
    // The chair is sized for the people on it: drawn at their share of full size (see figure-scale.ts).
    const carrier = this.figureSize();
    const seat = pelvisPlace(ride.capacity, ride.slot, carrier);
    const at = {
      x: grip.x + CHAIR_FRAME.forward.x * seat.along + CHAIR_FRAME.across.x * seat.across,
      y: grip.y + CHAIR_FRAME.forward.y * seat.along + CHAIR_FRAME.across.y * seat.across,
    };
    if (this.mapActors) {
      if (this.actorInView(ground)) this.characters.rider(rider.body, look, 'foot', this.actorHeading(ground, CHAIR_FRAME.forward), 'seated');
      rider.body.setRotation(0);
      rider.chair.setVisible(false);
      rider.gear.setVisible(false);
      this.place(rider.body, ground, markerScale);
      rider.body.setDepth(DEPTH.marker + (look === 'lead' ? 1 : 0) + ground.y / 10000);
      return null;
    }

    // The chair, drawn once for everyone on it, hung by its bench so a view sorts its backrest behind the pelvis.
    rider.chair.setVisible(ride.first);
    if (ride.first) {
      const place = chairPlace(carrier);
      const p = { x: grip.x + CHAIR_FRAME.forward.x * place.along, y: grip.y + CHAIR_FRAME.forward.y * place.along };
      this.place(rider.chair, p, 1, false, hang - CHAIR_ART.bench * carrier);
      rider.chair.setOrigin(0.5, CHAIR_ART.bench / CHAIR_ART.height).setScale(chairWidth(ride.capacity) * carrier / SUPERSAMPLE, carrier / SUPERSAMPLE);
      this.cabled.set(rider.chair, { side: -1, dx: 0, drop: CHAIR_ART.bench * carrier, along: place.along, across: 0, y: grip.y });
    }

    if (board < 0.5 || unload > 0.5) {
      // Standing on the snow under the seat while the chair comes round behind them, or stood up at the top and
      // sliding down the ramp to where the network lets them off.
      this.cabled.delete(rider.body);
      this.cabled.delete(rider.gear);
      this.lifted.delete(rider.gear);
      if (unload <= 0.5 || !ride.unloadAt) return at;
      const k = (unload - 0.5) * 2;
      return { x: at.x + (ride.unloadAt.x - at.x) * k, y: at.y + (ride.unloadAt.y - at.y) * k };
    }

    // Seated, facing up the line. The picture's pelvis is put on the seat; the anchor hangs below it by as much.
    const angle = this.actorHeading(at, CHAIR_FRAME.forward);
    if (this.actorInView(ground)) this.characters.rider(rider.body, look, 'foot', angle, 'seated');
    rider.body.setRotation(0);
    const art = this.seatedArt(look, angle);
    const pelvis = anchorForSeat({ x: 0, y: seat.drop }, art, bodyScale);
    const dx = pelvis.anchor.x;
    const drop = pelvis.anchor.y;
    this.place(rider.body, { x: at.x + dx, y: at.y }, bodyScale, false, hang - drop);
    const depth = ride.over.y + 2 + ride.slot * 0.01;
    rider.body.setDepth(depth);
    this.cabled.set(rider.body, { side: -1, dx, drop, along: seat.along, across: seat.across, y: grip.y });

    // Skis or the board hang from the boots in front of the bench, pointed the way the rider faces.
    const hangs = gearPlace(ride.capacity, ride.slot, bodyScale, carrier);
    const away = Math.sin(angle) < 0;
    this.setFrame(rider.gear, gear);
    this.groundArt.delete(rider.gear);
    this.aloft.delete(rider.gear);
    const gx = { x: at.x + CHAIR_FRAME.forward.x * (hangs.along - seat.along), y: at.y + CHAIR_FRAME.forward.y * (hangs.along - seat.along) };
    this.place(rider.gear, gx, CHAIR_SEAT.gear * carrier, false, hang - hangs.drop);
    rider.gear.setRotation(angle + gearTurn).setDepth(depth + (away ? -0.004 : 0.004)).setVisible(true);
    this.cabled.set(rider.gear, { side: -1, dx: 0, drop: hangs.drop, along: hangs.along, across: seat.across, y: grip.y });
    if (ride.first) rider.chair.setDepth(depth + (away ? 0.006 : -0.006));
    return null;
  }

  /** Off the chair: no chair, and the skis or the board are back on the snow, where the riding pose puts them. */
  private unseat(rider: RiderView): void {
    rider.chair.setVisible(false);
    this.lifted.delete(rider.gear);
    // Otherwise the next airborne pose's positive lift puts the body back on the chair cable in Follow.
    this.cabled.delete(rider.body);
    this.cabled.delete(rider.gear);
    this.cabled.delete(rider.chair);
  }

  /** The Lead on a tour: the body, the skis or the board, the track and the plume, all from the ride the rules step. */
  private syncLead(s: MissionState, dt: number, gk: number, budget: { spacing: number; points: number; perBite: number }, cap: number, fx: boolean): void {
    // A replay on screen: the Lead as the tape has them, not as the held day has them.
    const shown = this.replayNow?.pose ?? null;
    const p = shown ? { ...s.player, pos: shown.pos, facing: shown.facing, gear: shown.gear, mode: 'ski' as const, ride: shown.ride, hike: null } : s.player;
    const tumbling = shown ? shown.tumble : this.app.heli?.hd.tumble ?? null;
    this.leadTumbleNow = null;
    const rider = this.leadRider;
    if (s.dayOff?.rescue) {
      // The patient or their sled is drawn by syncActors. A buried Lead has no surface figure.
      this.unseat(rider);
      rider.gear.setVisible(false);
      rider.gear2.setVisible(false);
      this.breakTrack(rider);
      rider.owed = 0;
      return;
    }
    const transit = this.leadTransit;
    const aboard = transit?.passenger ?? null;
    const lift = transit && aboard ? LIFTS[transit.id] : null;
    if (lift && aboard && transit && lift.kind === 'chair') {
      rider.gear2.setVisible(false);
      const chair = this.chairRide(lift, s.lifts[transit.id], aboard, p.pos);
      const standing = this.seatRider(rider, 'lead', p.gear === 'board' ? 'deck-lead' : 'skis', p.gear === 'board' ? 0.35 : 0,
        chair, p.pos, CHAIR_SEAT.body * this.figureSize(), this.actorScale());
      if (standing) {
        // Getting on or off: on their own skis or board, facing up the line, as the chair scoops them up or lets them go.
        const k = this.actorScale() * this.figureSize();
        this.poseRider(rider, {
          id: 99, pos: standing, facing: CHAIR_FRAME.forward, kind: p.gear, lean: 0, intensity: 0, braking: 0,
          speed: 0, surface: 'groomed', edge: rider.edge, wedge: 0,
        }, 'lead', k, Math.max(k, gk), 1, 'ready', 0);
      }
      this.breakTrack(rider);
      return;
    }
    this.unseat(rider);
    if (lift && aboard) {
      // On a tow the Lead stands on their own skis or board, on the snow, and is pulled up by the handle.
      const k = this.actorScale() * this.figureSize();
      this.poseRider(rider, {
        id: 99, pos: p.pos, facing: towHeading(lift, aboard.elapsed), kind: p.gear, lean: 0, intensity: 0, braking: 0,
        speed: lift.speed * 0.4, surface: 'groomed', edge: rider.edge, wedge: 0,
      }, 'lead', k, Math.max(k, gk), 1, 'ready', 0);
      if (this.app.camera.blend > 0.5) {
        this.player.setDepth(DEPTH.marker + 1 + this.player.y / 10000);
        rider.gear.setDepth(this.player.depth - 0.0001);
        rider.gear2.setDepth(this.player.depth - 0.0001);
      }
      this.breakTrack(rider);
      rider.owed = 0;
      return;
    }
    const ride = p.mode === 'ski' ? p.ride : null;
    if (!ride) {
      rider.gear.setVisible(false);
      rider.gear2.setVisible(false);
      // Walk / Hike: the walking figure syncActors has drawn, with the skis or the board over a shoulder.
      if (p.hike && p.mode === 'foot') this.poseHiker(rider, p.pos, p.facing, p.gear, 'lead', this.actorScale() * this.figureSize(), Math.max(this.actorScale() * this.figureSize(), gk));
      this.breakTrack(rider);
      rider.owed = 0;
      rider.edge = -1;
      return;
    }
    const k = this.actorScale() * this.figureSize();
    // A trick under way shows on the figure: a spin turns all of it on the spot, a grab or a tweak is a held pose.
    const trick = ride.air ? trickPose(ride.trick, s.player.gear) : null;
    const pose: Pose = {
      id: 99,
      pos: p.pos,
      facing: trick?.spin ? spun(p.facing, trick.spin) : p.facing,
      kind: ride.kind,
      lean: ride.lean,
      intensity: ride.intensity,
      braking: ride.braking,
      speed: ride.speed,
      surface: ride.surface,
      edge: ride.edge,
      wedge: 0,
    };
    const onMap = this.app.camera.blend > 0.5;
    // Momentum and air, as the ride reports them. A ride that reports none of it is drawn as it always was.
    const motion = rideMotion(ride);
    const action: RiderPose = (this.animT < this.guestContactUntil && ride.speed < 3 && ride.down === 0) ? 'assist'
      : ridingPose(ride, s.tour?.order === 'hold', s.phase === 'muster');
    const air = action === 'air' ? motion.air : null;
    const pushing = action === 'push' || action === 'kick';
    // Only what the pose in hand shows goes to the painter, so a value it ignores never costs a repaint.
    const shape: RiderMotionFit = {
      tuck: action === 'tuck' ? motion.tuck : 0,
      side: action === 'push' ? motion.pushSide : 1,
      pitch: air ? airPitch(air) : 0,
      gather: air ? airGather(air) : 0,
      press: air || ride.down > 0 ? 0 : motion.compression,
      ...(air && trick ? { grab: trick.grab, spread: trick.spread, tweak: trick.tweak } : {}),
    };
    if (tumbling) {
      // Tumbling: spread-eagled for a cartwheel, balled up head over heels, laid out for a roll, and the whole
      // figure turned over as the tumble has it (see mirrorScene), bouncing off the snow.
      const tp = tumblePose(tumbling.kind, tumbling.t, tumbling.seconds, tumbling.spin);
      const along = tumbling.dir;
      const across = { x: -along.y, y: along.x };
      this.leadTumbleNow = { axis: tp.axis === 'along' ? along : across, turn: tp.turn, lie: tumbling.kind === 'barrel' ? across : null, lift: tp.lift };
      const tumbleShape: RiderMotionFit = { tuck: 0, side: 1, pitch: 0, gather: tumbling.kind === 'tomahawk' ? 1 : 0.3, press: 0, spread: tumbling.kind === 'cartwheel' || tumbling.kind === 'yard-sale' ? 1 : 0.4 };
      this.poseRider(rider, pose, 'lead', k, Math.max(k, gk), 1, tp.flat > 0.99 && tumbling.kind !== 'barrel' ? 'fall' : 'air', 0, undefined, true, tumbleShape, onMap ? 0 : tp.lift);
      // The skis stay on for all but a yard sale, where they are left lying where the Lead went down.
      const lying = tumbling.kind === 'yard-sale' && tumbling.gear;
      rider.gear.setVisible(!!lying);
      rider.gear2.setVisible(!!lying && ride.kind === 'ski');
      if (lying && tumbling.gear) {
        rider.gear.setPosition(tumbling.gear.x - 6, tumbling.gear.y + 3).setRotation(0.9);
        rider.gear2.setPosition(tumbling.gear.x + 9, tumbling.gear.y - 4).setRotation(-0.4);
      }
    } else {
      this.poseRider(rider, pose, 'lead', k, Math.max(k, gk), 1, action, ride.lean,
        ride.down > 0 ? clamp(1 - ride.down / 0.3, 0, 1) : pushing ? motion.push : undefined, true, shape, air && !onMap ? air.height : 0);
    }
    if (onMap) {
      this.player.setDepth(DEPTH.marker + 1 + this.player.y / 10000);
      rider.gear.setDepth(this.player.depth - 0.0001);
      rider.gear2.setDepth(this.player.depth - 0.0001);
    }
    if (this.leadSunk() > 0) {
      // Down a tree well to the shoulders: the skis or the board are under the snow, and so is their shadow.
      rider.gear.setVisible(false);
      rider.gear2.setVisible(false);
      this.playerShadow.setVisible(false);
    }
    if (air && this.playerShadow.visible) {
      // The shadow stays on the snow under them, smaller and fainter the higher they are.
      const near = 1 - 0.6 * clamp(air.height / KICKED.shadow, 0, 1);
      this.playerShadow.setScale(this.playerShadow.scaleX * near, this.playerShadow.scaleY * near).setAlpha(this.playerShadow.alpha * near);
    }
    // The pole or the kicking boot throws its bit of snow as it goes down, from where it is drawn going down.
    const before = pushing && motion.push >= this.leadPush ? this.leadPush : 0;
    this.leadPush = pushing ? motion.push : 0;
    if (pushing && fx && pushLands(ride.kind, before, motion.push)) {
      const at = pushContact(ride.kind, ride.kind === 'ski' ? motion.pushSide : 1, ride.kind === 'ski' ? (SKI_STANCE * Math.max(k, gk)) / k : 0);
      this.kickSnow({
        x: p.pos.x + (p.facing.x * at.along - p.facing.y * at.across) * k,
        y: p.pos.y + (p.facing.y * at.along + p.facing.x * at.across) * k,
      }, p.facing, -(10 + ride.speed * 0.3), KICKED.push, 1);
    }
    if (ride.speed < 1.5 || s.phase === 'muster' || ride.down > 0 || air || shown || tumbling) {
      // In the air nothing is cut into the snow and nothing comes off an edge: the line starts again where they land.
      // A replay cuts nothing either: the snow has the track the run itself left.
      this.breakTrack(rider);
      rider.edge = ride.edge;
      rider.owed = 0;
      return;
    }
    this.layTrack(rider, pose, budget.spacing, budget.points);
    if (rider.edge < 0) rider.edge = ride.edge;
    const bit = ride.edge !== rider.edge;
    rider.edge = ride.edge;
    if (!fx) return;
    this.feedPlume(rider, pose, dt, cap, 1, bit ? budget.perBite : 0);
    if (ride.brushed !== null && ride.brushed !== rider.brushed) this.shiver(ride.brushed, pose.speed);
    rider.brushed = ride.brushed;
  }

  /** A guest passing close under a tree sets it shivering, the way the Lead's own ride reports for the Lead. */
  private brushTrees(rider: RiderView, pose: Pose): void {
    if (pose.speed < 24) {
      rider.brushed = null;
      return;
    }
    const near = nearestObstacle(pose.pos, OBSTACLE.brush);
    const prop = near && near.obstacle.kind !== 'boulder' ? near.obstacle.prop : null;
    if (prop !== null && prop !== rider.brushed) this.shiver(prop, pose.speed);
    rider.brushed = prop;
  }

  /** Start a tree shivering and drop the snow off its branches. */
  private shiver(prop: number, speed: number): void {
    const img = this.props[prop];
    if (!img || this.shivers.some((sh) => sh.prop === prop)) return;
    this.shivers.push({ prop, born: this.animT });
    const cap = Math.max(6, Math.round((this.app.touch ? TRACKS.touch.spray : TRACKS.desktop.spray) * this.quality));
    const tall = img.displayHeight;
    const count = this.app.touch ? 2 : 3 + (speed > 70 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const drop = this.freeSpray(cap);
      if (!drop) return;
      const jitter = ((prop * 13 + i * 7) % 11) / 11 - 0.5;
      this.setFrame(drop.img, i % 2 ? 'puff' : 'clump');
      drop.age = 0;
      drop.life = 0.5 + 0.12 * i;
      drop.size = i % 2 ? 0.9 : 0.8;
      drop.drag = 0.4;
      drop.grow = i % 2 ? 0.7 : 0;
      drop.alpha = 0.95;
      drop.vx = jitter * 30;
      // Falling: down the screen from the branches to the snow at the foot of the tree.
      drop.vy = tall * (0.9 + 0.3 * (i % 3)) * 1.1;
      drop.img
        .setPosition(img.x + jitter * img.displayWidth * 0.6, img.y - tall * (0.45 + 0.12 * (i % 3)))
        .setRotation(0)
        .setDepth(img.y + 1)
        .setVisible(true);
    }
  }

  private stepShivers(): void {
    this.shivers = this.shivers.filter((sh) => {
      const img = this.props[sh.prop];
      const t = (this.animT - sh.born) / SHIVER;
      if (t >= 1 || t < 0) {
        img.setRotation(0);
        return false;
      }
      img.setRotation(Math.sin(t * 26) * 0.055 * (1 - t));
      return true;
    });
  }

  /** Inside Hourglass Gully: the steep, confined pitch where a turn throws the most snow. */
  private deepSnow(pos: Vec): boolean {
    return pos.x < GULLY_BOUNDS.maxX && pos.y > GULLY_BOUNDS.minY && pos.y < GULLY_BOUNDS.maxY && pointInPolygon(pos, ZONES.hourglass.polygon);
  }

  private syncBootPrints(s: MissionState, dt: number): void {
    const p = s.player;
    const count = this.app.touch ? 8 : this.boots.length;
    const near = this.detail > 0.35 && !this.mapActors;
    for (let i = 0; i < this.boots.length; i++) {
      const { img, born } = this.boots[i];
      const age = this.animT - born;
      img.setVisible(near && i < count && age < 8);
      if (img.visible) img.setAlpha(0.9 * (1 - age / 8));
    }
    if (!near || (p.mode !== 'foot' && p.mode !== 'towing') || !p.moving) {
      this.lastBoot = null;
      return;
    }
    if (dt <= 0) return;
    const snow = this.app.sim.snow.surfaceAt(p.pos);
    if (snow !== 'deep' && snow !== 'powder' && snow !== 'tracked') {
      this.lastBoot = null;
      return;
    }
    if (!this.lastBoot || dist(this.lastBoot, p.pos) > 85) {
      this.lastBoot = { ...p.pos };
      return;
    }
    if (dist(this.lastBoot, p.pos) < 14) return;
    const boot = this.boots[this.bootNext % count];
    this.bootNext++;
    // Alternate left and right off the actual path, with toes in the actual direction of motion.
    const facing = normalize(sub(p.pos, this.lastBoot));
    const side = this.bootNext % 2 ? 3.5 : -3.5;
    boot.born = this.animT;
    boot.img.setVisible(true).setAlpha(0.9).setPosition(p.pos.x - facing.y * side, p.pos.y + facing.x * side);
    boot.img.setRotation(this.actorHeading(p.pos, facing) + Math.PI / 2);
    this.lastBoot = { ...p.pos };
  }

  /**
   * Moxie in the snow. Where it is soft she leaves prints behind her; where it is deep she bounds and kicks up a puff
   * every few strides, from the same small pool as the riders' spray. Decoration only: where she goes is the rules'.
   */
  private syncMoxieSnow(s: MissionState, dt: number, cap: number, on: boolean): void {
    const m = s.moxie;
    const budget = this.app.touch ? TRACKS.touch : TRACKS.desktop;
    // Prints fade where they lie.
    for (let i = 0; i < this.prints.length; i++) {
      const print = this.prints[i];
      const age = this.animT - print.born;
      const show = i < budget.prints && age < MOXIE_PRINTS.life && this.detail > 0.3;
      print.img.setVisible(show);
      if (show) print.img.setAlpha(0.7 * (1 - age / MOXIE_PRINTS.life) * this.detail);
    }
    const out = !m.aboard && m.moving && s.phase !== 'debrief' && s.phase !== 'briefing';
    if (!out || dt <= 0) {
      this.moxieWade = null;
      this.printAt = null;
      return;
    }
    // Off the snow in a jump she leaves no prints and wades through nothing; both pick up again where she lands.
    if (s.control.moxie.jumpHeight > 0 || (s.moxie.height ?? 0) !== 0) return;
    const surface = this.app.sim.snow.surfaceAt(m.pos);
    const soft = surface === 'powder' || surface === 'deep' || surface === 'tracked';
    const facing = Math.hypot(m.facing.x, m.facing.y) > 0.1 ? m.facing : { x: 0, y: 1 };
    if (soft && this.detail > 0.3) {
      if (!this.printAt) this.printAt = { ...m.pos };
      else if (dist(this.printAt, m.pos) >= MOXIE_PRINTS.stride) {
        this.printAt = { ...m.pos };
        const print = this.prints[this.printNext % budget.prints];
        this.printNext++;
        // Left and right feet fall either side of her line.
        const side = this.printNext % 2 ? MOXIE_PRINTS.side : -MOXIE_PRINTS.side;
        print.born = this.animT;
        print.img
          .setPosition(m.pos.x - facing.y * side, m.pos.y + facing.x * side)
          .setRotation(Math.atan2(facing.y, facing.x) + Math.PI / 2)
          .setVisible(true);
      }
    } else {
      this.printAt = null;
    }
    const wading = on && (surface === 'deep' || surface === 'powder' || this.deepSnow(m.pos))
      && (s.phase === 'tour' || s.phase === 'incident' || s.phase === 'muster' || s.phase === 'practice' || s.phase === 'day-off');
    if (!wading) {
      this.moxieWade = null;
      return;
    }
    if (this.moxieWade && dist(this.moxieWade, m.pos) < MOXIE_WADE * (surface === 'deep' ? 0.7 : 1)) return;
    const first = this.moxieWade === null;
    this.moxieWade = { ...m.pos };
    if (first) return;
    const view = this.seen();
    if (m.pos.x < view.x - 40 || m.pos.x > view.right + 40 || m.pos.y < view.y - 40 || m.pos.y > view.bottom + 40) return;
    const stride = Math.round((m.pos.x + m.pos.y) / MOXIE_WADE);
    const pose: Pose = { id: 98, pos: m.pos, facing, kind: 'ski', lean: stride % 2 ? 0.4 : -0.4, intensity: 0.4, braking: 0, speed: this.moxieSpeed, surface, edge: stride, wedge: 0 };
    this.throwSnow(pose, this.deepSnow(m.pos) || surface === 'deep' ? 2 : 1, cap, 0.8);
  }

  /** For the browser checks: counts only. */
  effectInfo(): { drift: number; driftStray: number; spray: number; sledParked: boolean; quality: number; frameMs: number; updateMs: number; ruts: number; shivers: number; prints: number; trackPoints: number; snowfall: number } {
    const live = this.drift.filter((d) => d.life > 0);
    const stray = live.filter((d) => {
      const floor = gullyFloor(d.img.y);
      return d.img.y < GULLY_BOUNDS.minY - 60 || d.img.y > GULLY_BOUNDS.maxY + 60 || Math.abs(d.img.x - floor.x) > floor.half * 1.5;
    });
    return {
      drift: live.length,
      driftStray: stray.length,
      spray: this.spray.filter((p) => p.life > 0).length,
      sledParked: !!this.app.sim.state.tour?.parkedSled,
      quality: this.quality,
      snowfall: this.flakes.filter((f) => f.img.visible).length,
      frameMs: this.frameMs,
      updateMs: this.updateMs,
      ruts: this.ruts.length,
      shivers: this.shivers.length,
      prints: this.prints.filter((p) => p.img.visible).length,
      trackPoints: [...this.guests, this.leadRider].reduce((sum, r) => sum + r.track.length, 0),
    };
  }

  /** A cheap repeatable roll for where the next streak of spindrift starts. Decoration only: nothing in the game reads it. */
  private roll(): number {
    this.driftRoll = (Math.imul(this.driftRoll, 1664525) + 1013904223) >>> 0;
    return this.driftRoll / 4294967296;
  }

  /** Wind-blown snow streaming off the west wall of Hourglass Gully, wherever the gully is on screen. */
  private syncDrift(s: MissionState, dt: number, on: boolean): void {
    const view = this.seen();
    const top = Math.max(view.y, GULLY_BOUNDS.minY);
    const bottom = Math.min(view.bottom, GULLY_BOUNDS.maxY);
    const blowing = on && dt > 0 && s.phase !== 'debrief' && !!this.app.tour?.tourDef.backcountry.includes('hourglass') && bottom - top > 60 && view.x < GULLY_BOUNDS.maxX && view.right > GULLY_BOUNDS.minX;
    const cap = this.app.touch ? DRIFT.touch : DRIFT.desktop;
    const wind = 0.75 + clamp((s.weather.windKmh + (s.weather.gustKmh ?? 0)) / 60, 0, 1.3) * 0.6;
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
      // The floor bends and narrows on the way down: a streak that would end outside the gully it started in is cut short.
      for (let k = 0; k < 6; k++) {
        const endY = y + d.vy * d.life;
        const end = gullyFloor(endY);
        if (endY <= GULLY_BOUNDS.maxY + 40 && Math.abs(from + d.vx * d.life - end.x) <= end.half * 1.35) break;
        d.life *= 0.8;
      }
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

  private layTrack(rider: RiderView, g: Pose, spacing: number, cap: number): void {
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
      track.push({ x, y, rx: rx / len, ry: ry / len, lean: last.lean + (g.lean - last.lean) * t, born: this.animT, gap: false, surface: g.surface, skid: last.skid + (g.braking - last.skid) * t });
    }
    track.push({ x: g.pos.x, y: g.pos.y, rx: -g.facing.y, ry: g.facing.x, lean: g.lean, born: this.animT, gap, surface: g.surface, skid: g.braking });
    while (track.length > cap) this.retire(rider, g.kind === 'board');
  }

  /** The oldest point of a track leaves it. Every other one stays on the snow as a faint rut: tracked snow looks tracked. */
  private retire(rider: RiderView, board: boolean): void {
    const old = rider.track.shift();
    const next = rider.track[0];
    if (!old || !next || next.gap) return;
    const budget = this.app.touch ? TRACKS.touch : TRACKS.desktop;
    // Corduroy takes no lasting mark, and hard wind-pack barely any.
    if (SNOW[old.surface].trench < 0.25 || Math.round((old.x + old.y) / 4) % 2 !== 0) return;
    this.ruts.push({ ax: old.x, ay: old.y, bx: next.x, by: next.y, board, born: this.animT });
    if (this.ruts.length > budget.ruts) this.ruts.splice(0, this.ruts.length - budget.ruts);
    this.rutsDirty = true;
  }

  private freeSpray(cap: number): Spray | null {
    for (let i = 0; i < cap && i < this.spray.length; i++) if (this.spray[i].life <= 0) return this.spray[i];
    return null;
  }

  /**
   * Snow off a working edge. Nothing in a straight line; a thin crisp fan off a firm run; a cloud that hangs in
   * deep powder. A snowboard's one long edge throws more than a ski's. `bite` is a burst as a new edge goes in.
   */
  private feedPlume(rider: RiderView, pose: Pose, dt: number, cap: number, share: number, bite: number): void {
    const feel = SNOW[pose.surface];
    const board = pose.kind === 'board';
    const drive = pose.intensity > PLUME.from ? (pose.intensity - PLUME.from) / (1 - PLUME.from) : 0;
    const { carving, stopping, wake } = plumeRates({ intensity: pose.intensity, speed: pose.speed, braking: pose.braking, spray: feel.spray, kind: pose.kind === 'board' ? 'board' : 'ski' });
    rider.owed = Math.min(4, rider.owed + (carving + stopping) * share * this.quality * dt);
    if (bite > 0 && drive > 0) rider.owed += (bite + (board ? 1 : 0)) * feel.spray * (0.5 + drive) * share;
    // The wake of a straight run in soft snow: a few puffs up and back from between the skis.
    rider.wake = Math.min(3, (rider.wake ?? 0) + wake * share * this.quality * dt);
    const wakes = Math.floor(rider.wake);
    if (wakes > 0) {
      rider.wake -= wakes;
      this.wakeSnow(pose, wakes, cap);
    }
    const count = Math.floor(rider.owed);
    if (count <= 0) return;
    rider.owed -= count;
    this.throwSnow(pose, count, cap, 0.45 + 0.55 * Math.max(drive, pose.braking));
  }

  /** Snow ploughed up by skis running straight through powder: low, up and back off the tails, and it hangs. */
  private wakeSnow(g: Pose, count: number, cap: number): void {
    const feel = SNOW[g.surface];
    const rx = -g.facing.y;
    const ry = g.facing.x;
    for (let made = 0; made < count; made++) {
      const drop = this.freeSpray(cap);
      if (!drop) return;
      const fan = ((g.id * 3 + made * 7 + Math.round(this.animT * 53)) % 9) / 9 - 0.5;
      this.setFrame(drop.img, 'plume');
      drop.age = 0;
      drop.life = PLUME.life * (0.8 + 0.4 * Math.abs(fan)) * feel.billow;
      drop.size = (g.kind === 'board' ? PLUME.size.board : PLUME.size.ski) * (0.6 + 0.3 * feel.billow);
      drop.drag = PLUME.drag / Math.sqrt(feel.billow);
      drop.grow = 0.5 + 0.4 * feel.billow;
      drop.alpha = 0.6 + 0.25 * Math.min(1, feel.spray);
      // Back along the track at a share of the speed, spread a little to either side.
      const back = -(14 + g.speed * 0.18);
      drop.vx = g.facing.x * back + rx * fan * 40;
      drop.vy = g.facing.y * back + ry * fan * 40 - 16 * feel.billow;
      drop.img
        .setPosition(g.pos.x - g.facing.x * 6 + rx * fan * 6, g.pos.y - g.facing.y * 6 + ry * fan * 6 - 1)
        .setRotation(0)
        .setDepth(g.pos.y + 1)
        .setVisible(true);
    }
  }

  /** Puffs off the outside of the turn, or ahead of a skidded stop. `power` is 0..1: how hard they are thrown. */
  private throwSnow(g: Pose, count: number, cap: number, power: number): void {
    const feel = SNOW[g.surface];
    const side = Math.sign(g.lean) || 1;
    const rx = -g.facing.y;
    const ry = g.facing.x;
    const board = g.kind === 'board';
    const steep = 1 + 0.25 * Math.max(this.deepSnow(g.pos) ? 1 : 0, clamp((slopeAt(g.pos).pitch - 0.35) / 0.65, 0, 1));
    for (let made = 0; made < count; made++) {
      const drop = this.freeSpray(cap);
      if (!drop) return;
      const jitter = ((g.id * 7 + g.edge * 3 + made * 5 + Math.round(this.animT * 60)) % 9) / 9 - 0.5;
      const fan = ((g.id * 5 + made * 11 + Math.round(this.animT * 47)) % 7) / 7;
      const chunk = (this.sprayCount++ % PLUME.chunkEvery) === PLUME.chunkEvery - 1;
      this.setFrame(drop.img, chunk ? 'clump' : 'plume');
      drop.age = 0;
      // Firm snow comes off as a quick fine fan. Deep snow comes off as a cloud: bigger, slower, and it hangs.
      drop.life = PLUME.life * (0.7 + 0.5 * fan) * feel.billow * steep * (chunk ? 0.8 : 1);
      drop.size = chunk ? 0.5 + 0.5 * fan : (board ? PLUME.size.board : PLUME.size.ski) * (0.55 + 0.45 * feel.billow) * (0.7 + 0.5 * power) * steep;
      drop.drag = (PLUME.drag / Math.sqrt(feel.billow)) * (chunk ? 0.75 : 1);
      drop.grow = chunk ? 0 : 0.42 + 0.42 * feel.billow;
      drop.alpha = chunk ? 1 : 0.7 + 0.3 * Math.min(1, feel.spray);
      const out = PLUME.throw * (0.5 + 0.7 * power) * (0.45 + 1.1 * fan) * (board ? 1.2 : 1) * steep * (chunk ? 1.35 : 1);
      // Carving, snow leaves the edge away from the lean and a little back along the track. Stopping, it goes ahead.
      const along = g.braking > 0.3 ? g.speed * 0.55 + 30 : -(18 + g.speed * 0.12);
      drop.vx = -rx * side * out * (g.braking > 0.3 ? 0.45 : 1) + g.facing.x * along + jitter * 34;
      drop.vy = -ry * side * out * (g.braking > 0.3 ? 0.45 : 1) + g.facing.y * along - 14 * feel.billow;
      const off = board ? 6 : 5;
      drop.img
        .setPosition(g.pos.x - rx * side * off + g.facing.x * jitter * 10, g.pos.y - ry * side * off + g.facing.y * jitter * 10 - 2)
        .setRotation(0)
        .setDepth(g.pos.y + 1)
        .setVisible(true);
    }
  }

  /**
   * Loose snow knocked up from one spot: a pole going in, a boot kicking, skis leaving a lip, a rider or Moxie
   * coming down. It goes out all round and `carry` world units a second along `dir`; how much and how far is the
   * snow's own doing, as it is for an edge. From the riders' pool, so it shows in the field view and behind the
   * follow camera alike, and never more of it than the pool has free.
   */
  private kickSnow(at: Vec, dir: Vec, carry: number, kind: { count: number; power: number; out: number }, strength: number): void {
    if (this.app.settings.reducedMotion || this.mapActors || this.detail <= 0.3) return;
    const view = this.seen();
    if (at.x < view.x - 40 || at.x > view.right + 40 || at.y < view.y - 40 || at.y > view.bottom + 40) return;
    const budget = this.app.touch ? TRACKS.touch : TRACKS.desktop;
    const cap = Math.max(6, Math.round(budget.spray * this.quality));
    const feel = SNOW[this.app.sim.snow.surfaceAt(at)];
    const force = clamp(strength, 0.3, 1.3);
    const count = Math.max(1, Math.round(kind.count * force * clamp(feel.spray, 0.45, 1.2) * (this.app.touch ? 0.6 : 1)));
    const turn = Math.atan2(dir.y, dir.x);
    for (let i = 0; i < count; i++) {
      const drop = this.freeSpray(cap);
      if (!drop) return;
      const fan = ((i * 5 + Math.round(this.animT * 47)) % 7) / 7;
      const chunk = (this.sprayCount++ % PLUME.chunkEvery) === PLUME.chunkEvery - 1;
      // Evenly round the spot, started from the line of travel so both sides of it get their share.
      const a = turn + ((i + 0.5) / count) * Math.PI * 2;
      const out = kind.out * force * (0.55 + 0.75 * fan) * (chunk ? 1.3 : 1);
      this.setFrame(drop.img, chunk ? 'clump' : 'plume');
      drop.age = 0;
      drop.life = PLUME.life * (0.65 + 0.45 * fan) * feel.billow * (chunk ? 0.8 : 1);
      drop.size = chunk ? 0.45 + 0.4 * fan : PLUME.size.ski * (0.55 + 0.45 * feel.billow) * (0.6 + 0.6 * kind.power * force);
      drop.drag = (PLUME.drag / Math.sqrt(feel.billow)) * (chunk ? 0.75 : 1);
      drop.grow = chunk ? 0 : 0.42 + 0.42 * feel.billow;
      drop.alpha = chunk ? 1 : 0.7 + 0.3 * Math.min(1, feel.spray);
      drop.vx = Math.cos(a) * out + dir.x * carry;
      drop.vy = Math.sin(a) * out * 0.8 + dir.y * carry - 14 * feel.billow;
      drop.img
        .setPosition(at.x + Math.cos(a) * 3, at.y + Math.sin(a) * 3 - 1)
        .setRotation(0)
        .setDepth(at.y + 1)
        .setVisible(true);
    }
  }

  /** What the Lead's momentum does to the snow: off a lip, down again, and a pole plant or a kick nothing was drawn for. */
  private rideSnow(cue: string, at: Vec): void {
    const p = this.app.sim.state.player;
    const ride = p.mode === 'ski' ? p.ride : null;
    const speed = ride?.speed ?? 0;
    const motion = rideMotion(ride);
    if (cue === 'takeoff') {
      // The tails flick the lip's snow back along the track.
      this.kickSnow(at, p.facing, -(16 + speed * 0.16), KICKED.takeoff, 0.6 + speed / 200);
    } else if (cue === 'land' || cue === 'hard-land') {
      const hard = cue === 'hard-land';
      // As hard as the legs were folded by it, where the ride says; a landing it says nothing of is a fair one.
      this.kickSnow(at, p.facing, 8 + speed * 0.22, hard ? KICKED.hard : KICKED.land, hard ? 1 : 0.6 + 0.4 * motion.compression);
      if (hard) this.shake(KICKED.hard.shake[0], KICKED.hard.shake[1]);
    } else if (cue === 'push' && !motion.pushing) {
      // No stroke to draw it from: the snow comes up beside the boots as the push is made.
      this.kickSnow(at, p.facing, -(10 + speed * 0.3), KICKED.push, 1);
    }
  }

  private stepSpray(dt: number): void {
    let live = 0;
    for (const drop of this.spray) {
      if (drop.life <= 0) continue;
      live++;
      drop.age += dt;
      const t = drop.age / drop.life;
      if (t >= 1) {
        drop.life = 0;
        drop.img.setVisible(false);
        continue;
      }
      // Thrown snow slows and settles where it is: it never drifts off across the mountain.
      const keep = Math.exp(-drop.drag * dt);
      drop.vx *= keep;
      drop.vy *= keep;
      drop.img
        .setPosition(drop.img.x + drop.vx * dt, drop.img.y + drop.vy * dt)
        .setDepth(drop.img.y + drop.vy * dt - 6)
        .setScale(drop.grow > 0 ? (0.28 + drop.grow * Math.sqrt(t)) * drop.size : drop.size * (1 - 0.4 * t))
        .setAlpha(drop.alpha * (1 - t * t * t));
    }
    this.sprayLive = live;
  }

  /**
   * Tracks, drawn from each rider's own path. Two narrow lines for a pair of skis. One broad band
   * for a board, with the trench of the working edge on whichever side the rider is leaning, so the
   * edge change shows in the snow. The snow decides the rest: crisp and thin on a groomed run, a soft
   * trough in powder, deeper still in deep snow, broken on wind-pack. They fade with age and are only
   * drawn up close; what is left of an old one stays on as a rut.
   */
  private drawTracks(s: MissionState, life: number, rutCap: number): void {
    const g = this.tracks;
    g.clear();
    const detail = this.detail;
    const riders = [...this.guests, this.leadRider];
    const kinds: boolean[] = riders.map((_, i) => (i < this.guests.length ? s.guests[i]?.kind === 'board' : s.player.ride?.kind === 'board'));
    riders.forEach((rider, i) => {
      while (rider.track.length > 0 && this.animT - rider.track[0].born > life * SNOW[rider.track[0].surface].linger) this.retire(rider, kinds[i]);
    });
    this.drawRuts(rutCap);
    if (detail <= 0.01) return;
    const view = this.seen();
    const seen = (p: TrackPoint): boolean => p.x > view.x - 30 && p.x < view.right + 30 && p.y > view.y - 30 && p.y < view.bottom + 30;
    riders.forEach((rider, i) => {
      const board = kinds[i];
      const track = rider.track;
      for (let k = 1; k < track.length; k++) {
        const a = track[k - 1];
        const b = track[k];
        if (b.gap || (!seen(a) && !seen(b))) continue;
        const feel = SNOW[b.surface];
        // Four steps of fade is plenty, and keeps the line styles few.
        const fade = Math.ceil(clamp(1 - (this.animT - b.born) / (life * feel.linger), 0, 1) * 4) / 4;
        if (fade <= 0) continue;
        const alpha = fade * detail;
        const edge = Math.min(1, Math.abs(b.lean) * 1.4);
        const soft = feel.trench;
        // On wind-pack the edge chatters: the line is there and gone.
        const chatter = feel.chop > 0.5 && k % 3 === 0;
        if (b.skid > 0.25) {
          // A skidded stop scrapes a pale smear across the track.
          g.lineStyle((board ? 15 : 13) * (0.6 + 0.4 * b.skid), 0xc4d3ee, 0.4 * alpha * b.skid);
          g.lineBetween(a.x, a.y, b.x, b.y);
        }
        if (board) {
          if (!chatter) {
            g.lineStyle(7.5 + 6 * soft, 0x9db6e0, (0.3 + 0.3 * soft) * alpha);
            g.lineBetween(a.x, a.y, b.x, b.y);
          }
          if (edge > 0.15 && !chatter) {
            const side = Math.sign(b.lean) * (3.2 + 2.6 * soft);
            g.lineStyle(1.3 + (1.2 + 1.4 * soft) * edge, 0x6283c2, (0.55 + 0.35 * (1 - soft)) * alpha * edge);
            g.lineBetween(a.x + a.rx * side, a.y + a.ry * side, b.x + b.rx * side, b.y + b.ry * side);
            if (soft > 0.6) {
              // Soft snow is pushed up into a lip on the outside of the turn.
              const lip = -Math.sign(b.lean) * (5 + 4 * soft);
              g.lineStyle(1.6, 0xffffff, 0.6 * alpha * edge);
              g.lineBetween(a.x + a.rx * lip, a.y + a.ry * lip, b.x + b.rx * lip, b.y + b.ry * lip);
            }
          }
        } else {
          if (soft > 0.45 && !chatter) {
            // In soft snow the two skis plough one shallow trough between them.
            g.lineStyle(7 + 8 * soft, 0xa9bfe6, 0.34 * soft * alpha);
            g.lineBetween(a.x, a.y, b.x, b.y);
          }
          if (chatter) continue;
          g.lineStyle((1.15 + 0.9 * edge) * (0.85 + 0.75 * soft), soft < 0.4 ? 0x6283c2 : 0x7f9fd4, (0.62 + 0.26 * (1 - soft)) * alpha);
          for (const side of [-SKI_STANCE, SKI_STANCE]) g.lineBetween(a.x + a.rx * side, a.y + a.ry * side, b.x + b.rx * side, b.y + b.ry * side);
        }
      }
    });
  }

  /** What old tracks leave behind. They change slowly, so the layer is redrawn a couple of times a second, not every frame. */
  private drawRuts(cap: number): void {
    if (this.ruts.length > cap) {
      this.ruts.splice(0, this.ruts.length - cap);
      this.rutsDirty = true;
    }
    const shown = this.detail > 0.01;
    this.rutLayer.setVisible(shown).setAlpha(this.detail);
    if (!shown) return;
    if (!this.rutsDirty && this.animT - this.rutsDrawn < RUTS.every * 4) return;
    if (this.animT - this.rutsDrawn < RUTS.every && this.rutsDrawn >= 0) return;
    this.rutsDrawn = this.animT;
    this.rutsDirty = false;
    while (this.ruts.length > 0 && this.animT - this.ruts[0].born > RUTS.life) this.ruts.shift();
    const g = this.rutLayer;
    g.clear();
    for (const rut of this.ruts) {
      const fade = Math.ceil(clamp(1 - (this.animT - rut.born) / RUTS.life, 0, 1) * 3) / 3;
      g.lineStyle(rut.board ? 8 : 6, 0xa9bfe6, RUTS.alpha * fade);
      g.lineBetween(rut.ax, rut.ay, rut.bx, rut.by);
    }
  }

  /** Height of the cable above the ground at a given point up the lift line. */
  private cableLift(y: number): number {
    const t = clamp((LIFT.base.y - y) / (LIFT.base.y - LIFT.top.y), 0, 1);
    const edge = Math.min(t, 1 - t) * 6;
    return 96 + (CABLE_HEIGHT - 96) * clamp(edge, 0, 1) - 4;
  }

  private syncScenery(s: MissionState): void {
    // Empty chairs coming back down the far cable, the size of the chairs people ride up on.
    const carrier = this.figureSize();
    this.chairs.forEach((chair, i) => {
      const u = (i / this.chairs.length + this.chairPhase) % 1;
      const x = LIFT.top.x + (LIFT.base.x - LIFT.top.x) * u + 27;
      const y = LIFT.top.y + (LIFT.base.y - LIFT.top.y) * u;
      const lift = this.cableLift(y);
      chair.setPosition(x, y - lift).setDepth(y + 1).setScale(carrier / SUPERSAMPLE);
      this.lifted.set(chair, lift);
    });

    for (const item of this.fences) {
      const visible = ZONES[item.zone].kind === 'boundary' || s.zones[item.zone].status !== 'open';
      item.img.setVisible(visible && this.detail > 0.01);
    }
    const roped = timberlineShut(s.timberline) && this.detail > 0.01;
    for (const img of this.timberlineRope) img.setVisible(roped);
    const signature = (Object.keys(ZONES) as ZoneId[]).map((id) => s.zones[id].status).join('|');
    if (signature !== this.ropeSignature) {
      this.ropeSignature = signature;
      this.ropes.clear();
      for (const id of Object.keys(ZONES) as ZoneId[]) {
        const boundary = ZONES[id].kind === 'boundary';
        if (!boundary && s.zones[id].status === 'open') continue;
        const line = (this.fenceLines.get(id) as Vec[]).map((p) => ({ x: p.x, y: p.y - ROPE_HEIGHT }));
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

    // Moxie Takes Point: the slide above the trees, the landing site beside it, her marks and the holes dug at them.
    const point = s.heliDrop?.point;
    if (s.heliDrop?.cat && this.shownRegion === 'wild') drawCatGround(g, s.heliDrop.cat, px);
    if (point && point.inSight && (this.shownRegion === 'wild' || this.shownRegion === 'river') && this.pointView) {
      drawPointGround(g, point, { time: this.animT, px, still: this.app.settings.reducedMotion, blocks: this.pointView.blocks(point.site), noPad: !!this.app.heli?.hd.cat });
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

    if (s.player.mode === 'snowcat' && s.patient?.carrier === 'snowcat' && s.facts.deliveredAt === null &&
      dist(s.cat.pos, AID_UNLOAD.center) < 650) {
      const { x, y } = AID_UNLOAD.center;
      const { heading, radius } = AID_UNLOAD;
      const f = { x: Math.cos(heading), y: Math.sin(heading) };
      const at = (u: number, v: number) => ({ x: x + u * f.x - v * f.y, y: y + u * f.y + v * f.x });
      const front = CAT_HULL.length / 2 + 4;
      const side = CAT_HULL.width / 2 + 4;
      const outline = [at(front, -side), at(front, side), at(-front, side), at(-front, -side), at(front, -side)];
      const stopped = dist(s.cat.pos, AID_UNLOAD.center) <= AID_UNLOAD.radius &&
        Math.abs(s.cat.motion?.speed ?? 0) <= EVAC.unloadSpeed;
      g.lineStyle(9, 0x17424a, 0.8);
      this.dashedLine(g, outline, 24, 10);
      g.lineStyle(5, stopped ? 0x64ffe1 : 0x87ddd3, 0.96);
      this.dashedLine(g, outline, 24, 10);
      g.lineStyle(5, 0x197e7e, 0.9);
      g.strokeCircle(x, y, radius);
      g.lineBetween(x - 9, y, x + 9, y);
      g.lineBetween(x, y - 9, x, y + 9);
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

    // The vehicle shovel's track target is not a probe strike or rescue marker.
    const shovel = s.snowmobile.shovelTarget;
    if (shovel && dist(s.player.pos, shovel) < 120) {
      const work = s.player.channel?.kind === 'shovel-snowmobile' ? s.player.channel : null;
      const cleared = work ? work.elapsed / work.duration : 0;
      g.fillStyle(0x456482, cleared * .64);
      g.fillEllipse(shovel.x, shovel.y, 36, 22);
      g.lineStyle(Math.max(2.5, 2 * px), hex(PAL.amber), .95);
      this.dashedCircle(g, shovel, TUNING.recoveryShovelReach, 8, 0);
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
      const cursor = this.app.padCursor;
      const at = this.app.controllerActive
        ? cursor ? this.padSnap?.pos ?? this.screenToWorld(cursor.x, cursor.y) : null
        : this.app.pointerWorld;
      if (at) {
        const ok = dist(at, s.player.pos) <= MOXIE.maxSendDistance;
        g.lineStyle(Math.max(4, 2.5 * px), ok ? hex(PAL.amber) : 0xe5484d, 1);
        this.dashedCircle(g, at, MOXIE.patternHalfWidth, 16, spin);
        g.lineBetween(at.x - 14, at.y, at.x + 14, at.y);
        g.lineBetween(at.x, at.y - 14, at.x, at.y + 14);
      }
    }
    // Roster selection highlights only a guest still known to be with the group, never a hidden rescue target.
    const warning = this.app.boundaryGuest;
    const warned = warning && warning.until > this.app.now ? warning.id : null;
    const id = warned ?? (this.app.controllerActive ? this.app.selectedGuest : null);
    const guest = id !== null && s.tour?.guests.find((g) => g.id === id);
    if (guest && guest.status === 'with-group') {
      const actor = s.guests[guest.id];
      if (actor && actor.state !== 'away') {
        g.lineStyle(Math.max(3, 2.5 * px), hex(warned !== null ? PAL.amber : PAL.teal), 0.9);
        g.strokeCircle(actor.pos.x, actor.pos.y, Math.max(17, 9 * px));
      }
    }

    // Sled rope.
    if (s.patient?.carrier === 'sled') {
      g.lineStyle(3, hex(PAL.ink), 0.9);
      g.lineBetween(s.player.pos.x, s.player.pos.y - 14, s.patient.pos.x, s.patient.pos.y - 8);
    }
    if (s.snowmobile.recovery) {
      const t = s.tomas;
      g.lineStyle(Math.max(3, 2 * px), hex(PAL.teal), .9);
      this.dashedCircle(g, t.pos, Math.max(24, 11 * px), 12, 0);
      const strap = towStrap(s.snowmobile.recovery);
      if (strap) {
        g.lineStyle(Math.max(2.5, 1.8 * px), hex(PAL.amber), .95);
        g.lineBetween(strap.from.x, strap.from.y, strap.to.x, strap.to.y);
      }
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
  /** A tow picked on the map: lit, its name placed first, and what it is said once. Nothing else is selected with it. */
  private pickTow(id: LiftId): void {
    const app = this.app;
    const def = LIFTS[id];
    const op = app.sim.state.lifts[id];
    const top = (Object.keys(LANDMARKS) as LandmarkId[]).find((l) => dist(LANDMARKS[l].pos, def.top) < 1);
    this.towPicked = id;
    app.selection = { zone: null, landmark: null };
    app.tourMarker = null;
    app.toast(`${def.name} · ${liftStatusWord(op)} · surface tow: load at the foot, unload at ${top ? LANDMARKS[top].name : 'the top'}${op.reason && !liftAccepting(op) ? ` · ${op.reason}` : ''}`, liftAccepting(op) ? 'info' : 'warn');
    app.sound.play('click');
  }

  private drawTrails(s: MissionState): void {
    const g = this.trails;
    g.clear();
    const e = this.app.camera.blend;
    // The tow under the pointer is looked for only on the map, and only while nothing is held over it.
    this.towHover = this.app.view === 'ops' && this.pointerScreen && !this.app.modal ? towNear(this.pointerScreen, 12, (p) => this.worldToScreen(p)) : null;
    if (this.towPicked && (this.app.view !== 'ops' || this.app.selection.zone || this.app.selection.landmark)) this.towPicked = null;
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
      } else if (t.rated) {
        // A double black: black dashes, as its diamonds are, so it is never taken for an easy trail.
        g.lineStyle(2.8 * px, 0x10161f, 1);
        this.dashedLine(g, t.pts, 6 * px, 3 * px);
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

    // The tows: a line of handles in each tow's state colour, running while its rope is turning.
    this.tows.drawMap(g, s.lifts, px, this.detail, this.app.settings.reducedMotion, new Set([this.towHover, this.towPicked].filter((id): id is LiftId => id !== null)));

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

    // The driver's navigation: the road ahead, the next junction, what is shut. Nothing unless the snowcat is being driven.
    drawNavOverlay(g, navView(this.app), px, this.animT, still);

    // You are here.
    const p = s.dayOff?.rescue ? s.moxie.pos : s.player.pos;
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
  tourMarkerInfo(): { id: number; kind: string; name: string; world: Vec; screen: Vec; visible: boolean; terrainVisible: boolean }[] {
    const t = this.app.sim.state.tour;
    if (!t) return [];
    const out: { id: number; kind: string; name: string; world: Vec; screen: Vec; visible: boolean; terrainVisible: boolean }[] = [];
    const add = (id: number, kind: string, name: string, index: number): void => {
      const img = this.tourMarkers[index];
      if (!img) return;
      out.push({
        id,
        kind,
        name,
        world: { x: img.x, y: img.y },
        screen: this.worldToScreen({ x: img.x, y: img.y }),
        visible: img.visible,
        terrainVisible: this.tilt <= 0 || !this.terrain || this.terrain.projection.visible(img.x, img.y),
      });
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

    this.drawGuide(g, s, t, px, onMap, still);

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

  /**
   * The way on, drawn on the snow while the Lead is leading: the leg to the next marker lit up with chevrons that run
   * along it, a ring on the marker itself, and, with the marker left uphill, the walk back to it and the place further
   * down the line that can be ridden to instead. Marks on the snow, in the world: nothing here covers the view.
   */
  private drawGuide(g: Phaser.GameObjects.Graphics, s: MissionState, t: TourState, px: number, onMap: boolean, still: boolean): void {
    const nav = t.nav;
    if (!nav || s.phase !== 'tour' || onMap) return;
    const p = s.player.pos;
    const amber = hex(PAL.amber);
    const teal = hex(PAL.teal);
    const pulse = still ? 0.5 : (Math.sin(this.animT * 4) + 1) / 2;
    const chevrons = (from: Vec, to: Vec, color: number, every: number): void => {
      const len = dist(from, to);
      if (len < 70) return;
      const d = { x: (to.x - from.x) / len, y: (to.y - from.y) / len };
      const n = { x: -d.y, y: d.x };
      const run = still ? 0 : (this.animT * 46) % every;
      for (let at = 44 + run; at < len - 34; at += every) {
        const c = { x: from.x + d.x * at, y: from.y + d.y * at };
        const fade = clamp(Math.min(at - 40, len - 30 - at) / 40, 0, 1);
        const w = 7 * Math.max(1, px);
        const tip = { x: c.x + d.x * w, y: c.y + d.y * w };
        for (const [width, tint, alpha] of [[5.2 * px, hex(PAL.ink), 0.55 * fade], [2.6 * px, color, 0.95 * fade]] as const) {
          g.lineStyle(width, tint, alpha);
          g.lineBetween(c.x + n.x * w, c.y + n.y * w, tip.x, tip.y);
          g.lineBetween(c.x - n.x * w, c.y - n.y * w, tip.x, tip.y);
        }
      }
    };
    const ring = (at: Vec, color: number, radius: number): void => {
      g.lineStyle(5 * px, hex(PAL.ink), 0.5);
      g.strokeCircle(at.x, at.y, radius);
      g.lineStyle(2.4 * px, color, 0.95);
      this.dashedCircle(g, at, radius, 14, still ? 0 : this.animT * 0.8);
    };
    // The next marker: a ring that breathes, amber when it has been left above.
    ring(nav.pos, nav.uphill ? amber : teal, 26 + pulse * 7);
    if (nav.uphill && nav.distance > 60) {
      // Left above: the walk back is a broken amber line, and the rejoin point further down a solid invitation.
      g.lineStyle(2.4 * px, amber, 0.85);
      this.dashedLine(g, [p, nav.pos], 7 * px, 7 * px);
      if (nav.rejoin) {
        ring(nav.rejoin.pos, teal, 22 + pulse * 6);
        chevrons(p, nav.rejoin.pos, teal, 58);
      }
      return;
    }
    // Off the marked line: the way back on to it, to the marker.
    chevrons(p, nav.pos, nav.warn ? amber : 0xffffff, 58);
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

    // Each tow's name carries its state, on the map and in the field view alike.
    for (const tow of this.towLabels) {
      const op = s.lifts[tow.id];
      const shown = liftStatusWord(op);
      if (shown === tow.shown) continue;
      tow.shown = shown;
      tow.label.text.setText(`${LIFTS[tow.id].name} · ${shown}`).setColor(TOW_TINT[liftAccepting(op) ? 'ready' : op.status]);
    }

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
      const towLit = label.key === `lift:${this.towHover}` || label.key === `lift:${this.towPicked}`;
      const priority = chosen || towLit ? 1 : wanted ? 1.2 : label.rank;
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
        // The icon's own box, about its foot. The Dimensional Map draws the same building a little taller.
        const b = label.icon.getBounds();
        clear = { up: (label.pos.y - b.top) * zoom * (1 + (TILT.stand - 1) * this.tilt), down: Math.max(2, (b.bottom - label.pos.y) * zoom), side: (b.width / 2) * zoom };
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
    const rescueMark = !s.patient ? s.dayOff?.rescue : null;
    actor(rescueMark?.located ? 'Moxie’s alert' : 'Last seen', !s.patient ? s.incident?.lastKnown ?? rescueMark?.at ?? null : null, 0, 14, 0.1);
    const rescueDog = s.dayOff?.rescue ? s.moxie.pos : null;
    actor('Patient', s.patient && (s.patient.carrier === 'snow' || s.patient.carrier === 'sled') && dist(s.patient.pos, rescueDog ?? s.player.pos) > apart ? s.patient.pos : null, 22, 3, 0.2);
    actor('You', rescueDog ?? s.player.pos, s.player.mode === 'snowcat' ? 58 : 46, 3, 1.5);
    actor('Helicopter', s.heli.state === 'inbound' || s.heli.state === 'landed' ? s.heli.pos : null, 50, 3, 1.6);
    actor('Drone', droneAirborne(s.drone) ? s.drone.pos : null, 0, 8, 1.7);
    actor('Snowcat', s.player.mode === 'snowcat' ? null : s.cat.pos, 58, 3, 4);
    actor('Moxie', rescueDog || s.moxie.aboard || dist(s.moxie.pos, s.player.pos) < apart ? null : s.moxie.pos, 30, 3, 4.1);
    actor('Tomas', dist(s.tomas.pos, rescueDog ?? s.player.pos) < apart ? null : s.tomas.pos, 44, 3, 4.2);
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
      // Where the marker stands on the map, and its box about that point.
      const b = marker.getBounds();
      const at = this.worldToScreen({ x: marker.x, y: marker.y });
      obstacles.push({ x: at.x + (b.x - marker.x) * zoom, y: at.y + (b.y - marker.y) * zoom, w: b.width * zoom, h: b.height * zoom });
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
    const cloud = s.weather.cloudCover ?? 0;
    const fogAlpha = clamp((1 - s.weather.visibility) * 0.62 + cloud * 0.08, 0, 0.58) * (1 - map * 0.65);
    this.fog.setAlpha(fogAlpha);
    this.fog.setScale(inv).setPosition((w - w * inv) / 2, (h - h * inv) / 2);
    this.cloudShade.forEach((img, i) => {
      const visible = cloud > 0.15 && (!reduced || i === 0) && (this.app.settings.terrain !== 'low' || i === 0);
      img.setVisible(visible);
      if (!visible) return;
      const phase = ((reduced ? 0 : s.clock.shift * 0.009) + i * 0.45) % 1;
      const x = w * (phase * 1.9 - 0.45);
      const y = h * (0.25 + 0.24 * i + Math.cos(i * 3 + phase * 7) * 0.12);
      img.setPosition((x - w / 2) * inv + w / 2, (y - h / 2) * inv + h / 2)
        .setDisplaySize(w * inv * 1.1, h * inv * 0.68)
        .setAlpha(cloud * 0.16 * (1 - map * 0.66));
    });

    // In the follow camera under the tunnel's roof, or in the back of the snowcat, nothing falls across the picture either.
    const indoors = this.chasing && !!s.heliDrop?.cat?.scene && isCabinScene(s.heliDrop.cat.scene.id);
    const titanHere = this.titanAirNow(this.app.playingMoxie ? s.moxie.pos : s.player.pos);
    const active = Math.min(FLAKES, snowParticleCount(FLAKES, s.weather, this.quality, this.app.settings.terrain === 'low', reduced, map) * (titanHere?.snow ?? 1)) * (this.chasing ? 1 - this.underRoof : 1) * (indoors ? 0 : 1);
    const wind = (30 + (s.weather.windKmh + (s.weather.gustKmh ?? 0)) * 3.2) * (reduced ? 0.35 : 1) * (titanHere?.blow ?? 1);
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

    // Between the mountains the helicopter flies into a flurry: the snow thickens to a whiteout, the mountain under
    // it changes inside that, and it clears over the other one.
    // On the rescue the storm itself is across the picture, thicker by the minute; the map is left readable.
    const point = s.heliDrop?.point;
    // On the Snowcat Night it blows from the valley road on, the drive up included, until the morning.
    const catNight = s.heliDrop?.cat && s.heliDrop.cat.morning <= 0 && s.heliDrop.cat.leg !== 'done' ? s.heliDrop.cat : null;
    // Not in the back of the snowcat, where the scenes inside it are shot.
    const blown = point && s.heliDrop && onRescueGround(s.heliDrop) && !indoors && (catNight ? point.phase !== 'over' || catNight.leg === 'night' : point.phase !== 'standby' && point.phase !== 'over')
      ? (catNight ? catVeil(point.storm.k, this.catSeated) : rescueVeil(point.storm.k)) * (1 - map) : 0;
    this.drawFlurry(Math.max(this.stepFlurry(dt), blown), dt, reduced);
    this.drawSpeedSnow(dt, reduced);
    this.drawEyes(dt, reduced);
    this.drawNight(map);
  }

  /** How hard the sled Moxie is sat on is gaining speed, smoothed, from one frame's speed to the next. */
  /** The squirrels of a hunt, on whichever mountain it is on: drawn while there is one, cleared when there is not. */
  private syncHunt(hd: HeliDropState, s: MissionState, dt: number, frozen: boolean): void {
    const app = this.app;
    if (hd.hunt) {
      this.huntView ??= new HuntView({
        sprite: (name, x, y, depth) => this.sprite(name, x, y, depth),
        setFrame: (img, name) => this.setFrame(img, name),
        raise: (img, height) => void (height > 0 ? this.lifted.set(img, height) : this.lifted.delete(img)),
        place: (img, at) => void (at ? this.aloft.set(img, at) : this.aloft.delete(img)),
        lay: (img) => void this.groundArt.add(img),
        seen: (facing) => this.seenFacing(facing),
      });
      this.huntView.sync({ hunt: hd.hunt, dt: frozen ? 0 : dt, time: this.animT, centre: s.control.owner === 'moxie' ? s.moxie.pos : s.player.pos, still: app.settings.reducedMotion, size: this.actorScale() * this.figureSize() * (this.chasing ? SQUIRREL_FOLLOW : 1) });
      app.perf.hunt = { squirrels: this.huntView.drawn, flags: this.huntView.flagged, solid: this.chasing ? this.squirrelsMeshed.size : 0 };
    } else if (this.huntView) {
      this.huntView.clear();
      app.perf.hunt = { squirrels: 0, flags: 0, solid: 0 };
    }
  }

  private dogRideAccel(speed: number, dt: number): number {
    if (dt > 0) this.dogRideAcc += ((speed - this.dogRideSpeed) / dt - this.dogRideAcc) * Math.min(1, dt * 6);
    this.dogRideSpeed = speed;
    return this.dogRideAcc;
  }

  /**
   * Night on the Classic map: one picture, dark with a soft hole in it, laid over the scene with the hole on the
   * sled's headlight (thrown ahead of it) or on whoever is on foot with a torch. The Ops map is left readable.
   */
  private drawNight(map: number): void {
    const hd = this.app.heli?.hd;
    const s = this.app.sim.state;
    const dark = hd?.point?.cars && hd.region === 'river' && s.phase !== 'debrief' ? darkAt(hd.point.seconds) : 0;
    this.nightShown = dark * (1 - map * 0.75);
    if (dark <= 0.01) {
      this.nightShade?.setVisible(false);
      return;
    }
    if (!this.nightShade) {
      const size = 512;
      if (!this.textures.exists('night-shade')) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const c = canvas.getContext('2d') as CanvasRenderingContext2D;
        const g = c.createRadialGradient(size / 2, size / 2, size * 0.02, size / 2, size / 2, size * 0.115);
        g.addColorStop(0, 'rgba(6,10,24,0)');
        g.addColorStop(0.55, 'rgba(6,10,24,0.5)');
        g.addColorStop(1, 'rgba(6,10,24,1)');
        c.fillStyle = g;
        c.fillRect(0, 0, size, size);
        this.textures.addCanvas('night-shade', canvas);
      }
      this.nightShade = this.add.image(0, 0, 'night-shade').setScrollFactor(0).setDepth(DEPTH.weather - 0.5);
    }
    const cam = this.cameras.main;
    const w = this.scale.width;
    const h = this.scale.height;
    const inv = 1 / cam.zoom;
    const motion = s.snowmobile.motion;
    const driving = !!motion && (hd?.stage === 'road-out' || hd?.stage === 'road-back');
    const who = driving || s.control.owner !== 'moxie' ? s.player.pos : s.moxie.pos;
    const ahead = driving && motion ? 150 : 0;
    const wx = who.x + (motion ? Math.cos(motion.heading) : 0) * ahead;
    const wy = who.y + (motion ? Math.sin(motion.heading) : 0) * ahead;
    const sx = (wx - cam.worldView.x) * cam.zoom;
    const sy = (wy - cam.worldView.y) * cam.zoom;
    // Big enough to cover the screen wherever the hole is; the hole is a share of the screen, wider for a headlight.
    const cover = Math.max(w, h) * (driving ? 2.5 : 2.1);
    this.nightShade
      .setVisible(true)
      .setPosition((sx - w / 2) * inv + w / 2, (sy - h / 2) * inv + h / 2)
      .setDisplaySize(cover * inv, cover * inv)
      .setAlpha(0.86 * this.nightShown);
  }

  /**
   * Titan Mountain's air round a point this frame: null anywhere else. Worked out once a frame for the place the
   * picture is on, which both the follow camera's flakes and the overlay's read.
   */
  private titanAirNow(at: Vec): TitanAir | null {
    const hd = this.app.heli?.hd;
    if (!hd?.titan || hd.heli.region !== 'titan') return null;
    const cached = this.titanAirAt;
    if (cached && cached.t === this.animT) return cached.air;
    const air = titanAir(at, this.app.sim.state.weather.windKmh, this.app.sim.state.clock.shift);
    this.titanAirAt = { t: this.animT, air };
    return air;
  }

  /**
   * The snow rushing past: on the Valley Road the sled drives into it, only while the road is being driven; on skis or
   * a board, on any mountain, the Lead rides into it once they are going fast. Only from the follow camera, on the Lead.
   */
  private drawSpeedSnow(dt: number, reduced: boolean): void {
    const canvas = this.speedCanvas;
    if (!canvas) return;
    const s = this.app.sim.state;
    const hd = this.app.heli?.hd;
    const road = hd?.road;
    const motion = s.snowmobile.motion;
    const ride = s.player.ride;
    const driving = !!road && !!motion && (hd?.stage === 'road-out' || hd?.stage === 'road-back') && this.chasing && this.chaseSubject === 'lead' && s.phase !== 'debrief' && !this.app.title;
    const skiRide = !driving && !hd?.titan?.scene && !this.replaying && !!ride && s.player.mode === 'ski' && this.chasing && this.chaseSubject === 'lead' && s.phase !== 'debrief' && !this.app.title;
    const fast = skiRide && ride ? smoothstep(SKI_SPEED_SNOW.from, SKI_SPEED_SNOW.to, ride.speed) * (ride.air ? 0.6 : 1) : 0;
    const want = driving ? this.chaseMix * (1 - this.underRoof) : skiRide ? this.chaseMix * fast : 0;
    this.speedShow += (want - this.speedShow) * Math.min(1, dt * 4 + (driving || skiRide ? 0 : 1));
    const on = this.speedShow > 0.01 && ((!!road && !!motion) || skiRide);
    if ((canvas.style.display !== 'none') !== on) canvas.style.display = on ? 'block' : 'none';
    if (!on) return;
    const w = Math.max(240, Math.round(this.scale.width / 2));
    const h = Math.max(150, Math.round(this.scale.height / 2));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const c = canvas.getContext('2d');
    if (!c) return;
    const rig = this.chase?.rig;
    const heading = road && motion && !skiRide ? motion.heading : ride?.heading ?? 0;
    let off = rig ? heading - rig.viewYaw : 0;
    while (off > Math.PI) off -= Math.PI * 2;
    while (off < -Math.PI) off += Math.PI * 2;
    const pace = skiRide ? (ride?.speed ?? 0) / SKI_SPEED_SNOW.top : road ? road.speed / SNOWMOBILE_MODE.sport.topSpeed : 0;
    const accel = skiRide ? Math.max(0, this.app.rideHud.accel) : road?.accel ?? 0;
    this.speedSnow.step(s.paused ? 0 : dt, { pace, accel, off, show: this.speedShow, reduced });
    this.speedSnow.draw(c, w, h);
  }

  /**
   * What the Lead and Moxie see of their own faces. With the goggles up and riding, in any camera, the wind and snow
   * get in the Lead's eyes: the picture smears and goes white, worse the faster, the windier and the snowier. In
   * First-Person the Lead looks through the lens they picked, its colour over everything, with what it picks out on
   * it and the speed at its foot; with the goggles up there is no lens, only bare eyes. Moxie sees her nose, and what
   * her nose has.
   */
  private drawEyes(dt: number, reduced: boolean): void {
    const tint = this.eyesTint;
    const blur = this.eyesBlur;
    const canvas = this.eyesCanvas;
    if (!tint || !blur || !canvas) return;
    const app = this.app;
    const s = app.sim.state;
    const hd = app.heli?.hd;
    const live = !app.title && app.view === 'field' && s.phase !== 'debrief' && s.phase !== 'briefing' && !this.replaying && !hd?.titan?.scene && !hd?.cat?.scene && !hd?.road?.scene;
    const p = s.player;
    const motion = s.snowmobile.motion;
    const skiing = p.mode === 'ski' && !p.hike && !!p.ride && p.ride.speed > 4;
    const sledding = p.mode === 'snowmobile' && !!motion && Math.abs(motion.forward) > 4;
    const speed = skiing ? p.ride!.speed : sledding ? Math.abs(motion!.forward) : 0;
    const air = this.titanAirNow(p.pos);
    const goggles = app.settings.goggles;
    const want = live && s.control.owner !== 'moxie' ? bareEyes({
      up: goggles === 'off', riding: skiing || sledding, speed,
      windKmh: air?.windKmh ?? s.weather.windKmh + (s.weather.gustKmh ?? 0), snow: clamp(s.weather.snowRate * (air?.snow ?? 1), 0, 1),
    }) : 0;
    // Moxie played, or no field view, the Lead's eyes are nobody's to see through.
    if (!s.paused) this.bareStrength = live && s.control.owner !== 'moxie' ? easeBareEyes(this.bareStrength, want, dt) : 0;
    app.bareEyes = this.bareStrength;
    const look = bareEyesLook(this.bareStrength);
    const blurOn = look.blur > 0;
    if ((blur.style.display !== 'none') !== blurOn) blur.style.display = blurOn ? 'block' : 'none';
    if (blurOn) {
      const filter = `blur(${look.blur.toFixed(1)}px)`;
      blur.style.backdropFilter = filter;
      blur.style.setProperty('-webkit-backdrop-filter', filter);
      blur.style.background = `rgba(242,247,255,${look.haze.toFixed(3)})`;
    }

    const fade = this.chasing ? this.chaseMix : 0;
    const eyes = live && fade > 0.02 ? this.eyesOf : null;
    // Down over the eyes: always, or on Auto with skis or a board on. Up, there is no lens to look through.
    const down = goggles === 'on' || (goggles === 'auto' && p.mode === 'ski' && !p.hike);
    const lensOn = eyes === 'lead' && down;
    app.eyesView = eyes === 'lead' ? (lensOn ? 'goggles' : 'bare') : eyes === 'moxie' ? 'dog' : null;
    if ((tint.style.display !== 'none') !== lensOn) tint.style.display = lensOn ? 'block' : 'none';
    if (lensOn) {
      tint.style.background = lensView(app.settings.lens).multiply;
      tint.style.opacity = (0.72 * fade).toFixed(3);
    }

    this.tipsDrawn = null;
    const drawn = !!eyes || this.bareStrength > 0.01;
    if ((canvas.style.display !== 'none') !== drawn) canvas.style.display = drawn ? 'block' : 'none';
    if (!drawn) return;
    const scale = Math.min(1.5, window.devicePixelRatio || 1);
    const w = Math.max(240, Math.round(this.scale.width * scale));
    const h = Math.max(150, Math.round(this.scale.height * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const c = canvas.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, w, h);
    // Bare eyes first, under whatever else is on them: flakes striking at the speed the Lead is going.
    if (this.bareStrength > 0.01) {
      if (!s.paused && !reduced) this.stepBareFlakes(dt, speed);
      drawBareEyes(c, w, h, this.bareStrength, this.bareFlakes, reduced);
    }
    const chase = this.chase;
    if (!eyes || !chase) return;
    if (app.now - this.marksAt > 0.12) {
      this.marksAt = app.now;
      this.lookAround(eyes);
    }
    const rig = chase.rig;
    const k = w / Math.max(1, rig.width);
    const out: Projected = { x: 0, y: 0, depth: 0, visible: false };
    const frame: LensFrame = {
      width: w, height: h, scale, time: this.animT, reduced,
      project: (x, y, over) => {
        const q = rig.project(x, y, chase.ground(x, y) + over);
        out.x = q.x * k; out.y = q.y * k; out.depth = q.depth; out.visible = q.visible;
        return out;
      },
    };
    if (eyes === 'moxie') {
      drawDogEyes(c, frame, this.senseMarks, fade);
      return;
    }
    // Looking down the hill on skis or a board, the Lead sees them: two ski tips, or the board's nose, at the foot of the
    // view, under whatever the lens picks out.
    const ride = p.ride;
    if (p.mode === 'ski' && !p.hike && ride) {
      const gear = p.gear === 'board' ? 'board' : 'ski';
      drawTips(c, frame, {
        gear, lean: ride.lean, tuck: this.leadSunk() > 0 ? 1 : ride.tuck, air: ride.air?.height ?? 0, speed: ride.speed,
      }, lensOn ? lensView(app.settings.lens).multiply : null, fade);
      this.tipsDrawn = gear;
    }
    if (lensOn) {
      // In the air, or down in a tuck: said small beside the speed, so a rider with only the lens to go by knows.
      const note = !ride ? '' : ride.air ? 'AIR' : ride.tuck > 0.5 ? 'TUCK' : '';
      drawGoggles(c, frame, this.lensMarks, lensView(app.settings.lens).multiply, fade, this.lensGuides, { kmh: kmh(ride?.speed ?? 0), note });
    }
  }

  /** The flakes striking bare eyes: more and bigger the faster the Lead goes, each melting off in a moment. */
  private stepBareFlakes(dt: number, speed: number): void {
    const flakes = this.bareFlakes;
    for (let i = flakes.length - 1; i >= 0; i--) {
      const f = flakes[i];
      f.age += dt / f.life;
      if (f.age >= 1) flakes.splice(i, 1);
    }
    const rate = (2 + 14 * this.bareStrength) * (0.4 + Math.min(1, speed / 150));
    let n = rate * dt;
    while (n > 0 && flakes.length < 40) {
      if (n < 1 && Math.random() > n) break;
      n -= 1;
      // Mostly towards the edges of the eyes, where the wind curls round them.
      const a = Math.random() * Math.PI * 2;
      const r = 0.2 + 0.35 * Math.sqrt(Math.random());
      flakes.push({ x: 0.5 + Math.cos(a) * r, y: 0.5 + Math.sin(a) * r * 0.9, r: 0.004 + 0.012 * Math.random() * (0.5 + this.bareStrength), age: 0, life: 0.25 + 0.5 * Math.random() });
    }
  }

  /** What the goggles pick out ahead of the Lead, or what Moxie's nose has, and who each of them keeps track of. */
  private lookAround(eyes: EyesOf): void {
    const s = this.app.sim.state;
    const hd = this.app.heli?.hd;
    const terrain = activeTerrain();
    const titan = terrain?.id === 'titan';
    const tomasGuest = hd?.tomasDay ? hd.guests[0] : undefined;
    const tomas = tomasGuest && tomasGuest.mode !== 'seated' && tomasGuest.mode !== 'boarding' ? tomasGuest.pos : null;
    const bottom = titan ? TITAN_FINISH.pos : terrain?.id === 'wild' && hd?.tomasDay ? LANDING_ZONES['valley-lz'].pos : s.dayOff && !terrain ? LIFTS['summit-express'].base : null;
    if (eyes === 'lead') {
      const p = s.player;
      const ride = p.ride;
      const absorb = hd?.titan ? TITAN_DAY.absorb : 1;
      const lands = (f: NaturalFeature, v: number): boolean => {
        const key = `${f.id}:${Math.round(v / 2)}`;
        let ok = this.landsAt.get(key);
        if (ok === undefined) {
          const flight = forecastFlight(f, v);
          ok = !flight.blocked && flight.impact <= CLEAN_IMPACT * absorb;
          if (this.landsAt.size > 400) this.landsAt.clear();
          this.landsAt.set(key, ok);
        }
        return ok;
      };
      const look = this.eyeYaw ?? this.chase?.rig.viewYaw ?? 0;
      this.lensMarks = goggleMarks({
        at: p.pos, look, heading: ride?.heading ?? look, speed: ride?.speed ?? 0,
        wells: titan ? titanWellsNear(p.pos, GOGGLE_SCAN.reach.well) : [],
        debris: terrain?.debris?.() ?? [],
        cliffs: terrain?.id === 'wild' || titan ? cliffsHere() : [],
        features: terrain ? terrain.features : NATURAL_FEATURES,
        lands, kmh,
        obstacles: obstaclesIn(p.pos.x - GOGGLE_SCAN.line.far, p.pos.y - GOGGLE_SCAN.line.far, p.pos.x + GOGGLE_SCAN.line.far, p.pos.y + GOGGLE_SCAN.line.far),
        rockAt: terrain ? (q) => terrain.inRock(q) : undefined,
        tomasHit: hd?.tomasDay && hd.tomas ? new Set(hd.tomas.jumps.map((j) => j.id)) : undefined,
      });
      this.lensGuides = dogSense({ at: p.pos, squirrels: [], victims: [], lead: null, tomas, bottom });
      return;
    }
    const m = s.moxie;
    const hunt = hd?.hunt;
    const point = hd?.point;
    const victims = point?.victims ?? [];
    // What her ears have, as the rules give it: a bearing, never a place.
    const ears = this.app.heli?.moxieEars() ?? null;
    const call = point?.phase === 'rescue' ? point.sense.heard : null;
    const heard = ears ? {
      toward: ears.toward,
      loud: call ? call.loud * (1 - call.age / POINT.hear.hold * 0.6) : 0.6,
      word: ears.on === 'squirrel' ? 'Chirp' : call?.kind === 'whistle' ? 'Whistle' : call?.kind === 'radio' ? 'Radio' : 'A shout',
    } : null;
    // And her nose, on a search: how strong, and a bearing once it is strong enough; warmer or colder as she goes.
    const sense = point?.phase === 'rescue' ? point.sense : null;
    const dt = Math.min(0.1, this.game.loop.delta / 1000);
    if (sense && sense.scent > 0) {
      if (this.scentWas !== null && dt > 0) this.scentTrend += ((sense.scent - this.scentWas) / dt - this.scentTrend) * Math.min(1, dt * 1.5);
      this.scentWas = sense.scent;
    } else {
      this.scentWas = null;
      this.scentTrend = 0;
    }
    const d = s.control.moxie;
    this.senseMarks = dogSense({
      at: m.pos,
      squirrels: (hunt?.squirrels ?? []).filter((q) => q.mode !== 'tunnel').map((q) => ({
        id: q.id, pos: q.pos, treed: q.mode === 'treed', height: q.tree ? 40 * q.up * q.climbed : Math.max(0, q.height),
        running: q.mode === 'flee' || q.mode === 'to-tree', goal: q.mode === 'to-tree' && q.tree ? q.tree.pos : q.goal,
      })),
      victims: victims.filter((v) => v.status === 'buried' && !v.car).map((v) => ({ id: v.id, pos: v.pos, showing: !!v.tell, name: v.name })),
      lead: s.player.pos, tomas, bottom,
      facing: s.control.owner === 'moxie' ? { x: Math.cos(d.heading), y: Math.sin(d.heading) } : m.facing,
      heard,
      scent: sense ? { strength: sense.scent, toward: sense.toward, under: sense.under, trend: this.scentTrend } : null,
    });
  }

  /** What the goggles and Moxie's nose have picked out, for a check from outside. */
  eyesInfo(): { lens: { kind: string; label: string; far: number }[]; sense: { kind: string; label: string; far: number }[]; tips: 'ski' | 'board' | null } {
    const brief = (m: { kind: string; label: string; far: number }) => ({ kind: m.kind, label: m.label, far: Math.round(m.far) });
    return { lens: [...this.lensMarks, ...this.lensGuides].map(brief), sense: this.senseMarks.map(brief), tips: this.tipsDrawn };
  }

  /** What the snow over the road is showing, for a check from outside. */
  speedSnowInfo(): { shown: number; streaks: number; longest: number } {
    return { shown: this.speedShow, streaks: this.speedShow > 0.01 ? this.speedSnow.streaks.length : 0, longest: this.speedSnow.longest };
  }

  /** The flurry over the picture: a veil of white that thickens to a whiteout, and the snow streaming past in it. */
  private drawFlurry(thick: number, dt: number, reduced: boolean): void {
    const canvas = this.flurryCanvas;
    if (!canvas) return;
    const veil = thick * thick * (3 - 2 * thick);
    const on = veil > 0.003;
    if ((canvas.style.display !== 'none') !== on) canvas.style.display = on ? 'block' : 'none';
    if (!on) return;
    // Soft white needs no detail: a small canvas, stretched.
    const w = Math.max(160, Math.round(this.scale.width / 3));
    const h = Math.max(100, Math.round(this.scale.height / 3));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const c = canvas.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, w, h);
    c.globalAlpha = Math.min(1, veil * 1.04);
    c.fillStyle = FLURRY.veil;
    c.fillRect(0, 0, w, h);
    // The flakes show most while it is building and clearing; in the thick of it there is only white. With reduced
    // motion there are none: the picture fades to white and back.
    const shown = reduced ? 0 : Math.sin(Math.min(1, thick * 1.15) * Math.PI) * 0.9 + thick * 0.1;
    if (shown <= 0.02) return;
    c.fillStyle = '#ffffff';
    for (const flake of this.flurryFlakes) {
      // Streaming past the aircraft: fast across the picture, a little up or down.
      flake.x -= flake.speed * FLURRY.rush * dt;
      flake.y += flake.rise * FLURRY.rush * 0.4 * dt;
      if (flake.x < -0.08) flake.x += 1.16;
      if (flake.y > 1.08) flake.y -= 1.16;
      if (flake.y < -0.08) flake.y += 1.16;
      c.globalAlpha = Math.min(1, shown * (0.5 + flake.size * 0.19));
      c.beginPath();
      c.ellipse(flake.x * w, flake.y * h, flake.size * (1.2 + thick * 2.6), flake.size * (0.7 + thick * 0.5), Math.atan2(flake.rise * 0.4, -flake.speed), 0, Math.PI * 2);
      c.fill();
    }
  }

  /**
   * How thick the flurry between the mountains is this frame. It builds over the last stretch before the crossing,
   * is a whiteout through it (which is when the picture changes mountain), and clears over the first seconds beyond.
   * Only for whoever is riding in the aircraft: from the ground the helicopter just flies away.
   */
  private stepFlurry(dt: number): number {
    const heli = this.app.heli;
    const hd = heli?.hd;
    const aboard = !!hd && (hd.leadAboard || (hd.moxieAboard && this.app.sim.state.control.owner === 'moxie'));
    const ahead = aboard && heli ? heli.crossingAhead() : null;
    const want = ahead === null ? 0 : ahead <= 0 ? 1 : smoothstep(FLURRY.from, FLURRY.white, ahead);
    if (want >= this.flurry) this.flurry = want;
    else this.flurry = Math.max(want, this.flurry - dt / FLURRY.clear);
    if (!aboard) this.flurry = 0;
    return this.flurry;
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

  /** Every helicopter with its rotor turning, where it is on the map this frame: Heli-Drop's own and the resort's medevac. */
  private turningRotors(): readonly TurningRotor[] {
    if (this.rotorsAt === this.animT) return this.rotorsTurning;
    this.rotorsAt = this.animT;
    const out = this.rotorsTurning;
    out.length = 0;
    const s = this.app.sim.state;
    const hd = s.heliDrop;
    const drawn = hd ? drawnCraft(hd.heli, hd.region) : null;
    if (hd && drawn && hd.heli.rotor > 0) out.push({ x: drawn.x, y: drawn.y, heading: drawn.heading, agl: drawn.agl, rotor: hd.heli.rotor });
    const h = s.heli;
    if (!hd && h && (h.state === 'inbound' || h.state === 'landed' || h.state === 'departing')) {
      out.push({ x: h.pos.x, y: h.pos.y, heading: 0, agl: h.altitude * medevacCeiling(), rotor: 1 });
    }
    return out;
  }

  /**
   * On foot under a helicopter's turning rotor, walking becomes ducking under it and standing a crouch with a hand on
   * the helmet; waiting on skis or a board by it, the same crouch. Anything else they are doing goes on as it was.
   */
  private ducked(pose: RiderPose, at: Vec): RiderPose {
    const low = pose === 'walk' ? 'duck' : pose === 'stand' || pose === 'radio' || pose === 'regroup' || pose === 'ready' ? 'crouch' : null;
    return low && underRotor(at.x, at.y, this.turningRotors()) ? low : pose;
  }

  private onSimEvent(event: SimEvent): void {
    switch (event.kind) {
      case 'heli': {
        // The dust-off on the map: snow blown out from under the rotor as it lifts off and as it settles.
        const hd = this.app.sim.state.heliDrop;
        if (!event.at || !hd || hd.heli.region !== hd.region || this.app.settings.reducedMotion) break;
        if (event.cue === 'liftoff' || event.cue === 'touchdown') this.burst(event.at, 10, 150, 2.4);
        else if (event.cue === 'downwash' && this.animT - this.washedAt > 0.35) {
          this.washedAt = this.animT;
          this.burst(event.at, 4, 50 + 90 * event.strength, 1.5);
        }
        break;
      }
      case 'radio':
        if (event.message.from === 'Tomas') this.tomasRadioUntil = this.animT + 1.4;
        break;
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
      case 'ride': {
        // Leaving the snow, coming back to it and pushing along it throw their own snow, from the riders' pool.
        const cue: string = event.cue;
        if (cue === 'takeoff' || cue === 'land' || cue === 'hard-land' || cue === 'push') {
          this.rideSnow(cue, event.at);
          break;
        }
        // A tumble at speed: the snow goes up at every bounce, carried on the way they are going.
        if (cue === 'tumble-bounce') {
          const tb = this.app.heli?.hd.tumble;
          this.kickSnow(event.at, tb?.dir ?? this.app.sim.state.player.facing, (tb?.speed ?? 80) * 0.1, KICKED.crash, 1.1);
          if (!this.app.settings.reducedMotion) this.shake(0.0022, 120);
          break;
        }
        // Into a tree, a boulder or the rock: snow off whatever was hit, and a jolt for a real fall.
        if (this.app.settings.reducedMotion || event.cue === 'hike' || event.cue === 'clip-in') break;
        if (event.cue === 'tumble') this.kickSnow(event.at, this.app.sim.state.player.facing, 20, KICKED.crash, 1);
        this.burst(event.at, event.cue === 'tumble' ? 6 : 2, event.cue === 'tumble' ? 54 : 26, event.cue === 'tumble' ? 1.5 : 0.9);
        if (event.cue === 'tumble') this.shake(0.003, 180);
        break;
      }
      case 'moxie-motion':
        // Down from a jump on her own four feet: a little snow where she lands, carried the way she is going.
        if (event.cue === 'land') {
          const m = this.app.sim.state.moxie;
          this.kickSnow(m.pos, m.facing, 6 + this.moxieSpeed * 0.2, KICKED.moxie, 0.8);
        }
        // Nose first into the powder, and up out of it again: a burst of it each time.
        if (event.cue === 'dive' || event.cue === 'surface') {
          const m = this.app.sim.state.moxie;
          this.burst(m.pos, this.app.settings.reducedMotion ? 1 : 3, event.cue === 'dive' ? 46 : 36, 1.1);
          this.kickSnow(m.pos, m.facing, 10 + this.moxieSpeed * 0.25, KICKED.moxie, 1.2);
        }
        break;
      case 'snowmobile':
        if (event.cue === 'shovel') {
          this.burst(event.at, this.app.settings.reducedMotion ? 1 : 3, 32, 1.05);
        }
        if (event.cue === 'impact' || event.cue === 'tip' || event.cue === 'landing' || event.cue === 'bounce') {
          this.sledImpact = event.strength;
          this.sledImpactAt = this.app.now;
          if (!this.app.settings.reducedMotion) {
            if (!this.chasing) this.burst(event.at, event.cue === 'tip' ? 5 : 3, 32, 1.15);
            if (event.cue === 'tip') this.shake(0.002, 170);
          }
        }
        break;
      case 'moxie':
        if (event.cue === 'dig') {
          // What her forepaws rake out goes back between her hind legs; digging from the side of the hole it goes
          // out past her flank, and with her nose in it, it is pushed up and aside, not thrown.
          const dog = this.app.sim.state.moxie;
          const style = this.dogAct?.dig.style ?? 'paws';
          const side = this.dogAct?.dig.side ?? 1;
          const across = { x: -dog.facing.y * side, y: dog.facing.x * side };
          const back = style === 'side' ? normalize({ x: across.x - dog.facing.x * 0.4, y: across.y - dog.facing.y * 0.4 }) : { x: -dog.facing.x, y: -dog.facing.y };
          const throwOf = style === 'nose' ? 0.45 : style === 'both' ? 1.3 : 0.9;
          this.burst(dog.pos, 1, 26, 0.7);
          this.kickSnow({ x: dog.pos.x + back.x * 6, y: dog.pos.y + back.y * 6 }, back, KICKED.paws.carry * (style === 'nose' ? 0.4 : 1), KICKED.paws, throwOf);
        }
        // Barking the Lead off a line over a cliff: the word over her and a red ring, every bark.
        if (event.cue === 'bark' && this.app.heli?.hd.guard) {
          this.barkUntil = this.app.now + 1.2;
          this.rings.push({ pos: { ...this.app.sim.state.moxie.pos }, born: this.app.now, life: 1, color: 0xe5484d, maxRadius: 110 });
        }
        // She is off again on her own: one ring where she leaves from, so the eye finds her.
        if (event.cue === 'resume') this.rings.push({ pos: { ...this.app.sim.state.moxie.pos }, born: this.app.now, life: 1.1, color: hex(PAL.amber), maxRadius: 90 });
        break;
      case 'point':
        if (event.cue === 'dig') {
          // A shovelful out of the hole and onto one heap beside it, then the other.
          const side = this.shovelfuls++ % 2 === 0 ? 1 : -1;
          const toss = normalize({ x: side, y: 0.5 });
          this.kickSnow({ x: event.at.x + toss.x * 8, y: event.at.y + toss.y * 4 }, toss, KICKED.shovel.carry, KICKED.shovel, 0.6 + 0.8 * event.strength);
        }
        break;
      case 'tour': {
        const st = this.app.sim.state;
        const who = event.guestId !== undefined ? st.guests[event.guestId] : null;
        if (event.cue === 'hold' || event.cue === 'follow' || event.cue === 'lead-out') this.rings.push({ pos: { ...st.player.pos }, born: this.app.now, life: 0.9, color: hex(PAL.teal), maxRadius: 150 });
        if (event.cue === 'gathered' && !this.app.settings.reducedMotion) this.cheerUntil = this.app.now + 2.4;
        if (event.cue === 'beacons' || event.cue === 'handover' || event.cue === 'rejoined') this.guestContactUntil = this.animT + 1.1;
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
