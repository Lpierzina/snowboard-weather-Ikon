// Moxie as a solid figure for the follow camera: the same proportions, coat and harness as her drawn rig
// (characters/dog-art.ts), lofted into a small mesh that is rebuilt each frame from her gait. Each paw is set
// down on the rules' own ground, so she stands on a snowbank the way the simulation has her climb it.
// Pure numbers: no Phaser, no DOM, no WebGL.

import type { DogGait } from '../../sim/control';
import { shakeTwist, type DigStyle } from '../characters/dog-acting';

/** The acting over her gait (characters/dog-acting.ts): how low she is, her head, a shake-off, how she digs. */
export interface DogActPose {
  crouch: number;
  wind: number;
  listen: number;
  cock: number;
  look: number;
  shake: number | null;
  dig: { style: DigStyle; side: number };
}

export interface DogPose {
  gait: DogGait;
  /** 0..1 through one stride, in step with the ground she is covering. */
  phase: number;
  speed: number;
  /** Height above the snow, in world units, and whether she is on the way up (+) or down (-). */
  jump: number;
  rise: number;
  time: number;
  heading: number;
  reduced: boolean;
  /** The ground at a map offset from her, relative to the ground under her. */
  ground(dx: number, dy: number): number;
  /**
   * The size she is drawn at, as a share of her full size (see figure-scale.ts). Her paws still meet the snow under
   * them and she is still `jump` off it: only the dog is smaller. Left out, 1.
   */
  scale?: number;
  /**
   * A trick in the air (sim/dog-tricks.ts), `k` 0..1 through it: all four legs thrown out, a flat turn, a flip
   * backwards or a roll about her spine. Left out, none.
   */
  trick?: { id: 'superdog' | 'helicopter' | 'backflip' | 'roll'; k: number; dir: number } | null;
  /** Sat on the back of a moving sled (dog-ride.ts): leaning with it, tipped back or forward, sat down into a landing. Left out, still. */
  ride?: { lean: number; tip: number; squat: number } | null;
  /**
   * What her ears are turned to: the angle of the sound from the way she faces, in radians, positive toward +y of
   * the mesh (see `earTurn`). Her ears swivel as far as a dog's do and no further. Left out, forward.
   */
  ears?: number | null;
  /** What she is doing over her gait: creeping, nose up, listening, a shake-off, a way of digging. Left out, none. */
  act?: DogActPose | null;
}

type RGB = readonly [number, number, number];
const rgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
const TAN = rgb('#d9984f');
const TAN_DEEP = rgb('#b96e3e');
const CREAM = rgb('#f1d9ae');
const SABLE = rgb('#3b3431');
const SABLE_SOFT = rgb('#5c5148');
const MASK = rgb('#2a2325');
const INK = rgb('#17131a');
const ORANGE = rgb('#f87424');
const ORANGE_DEEP = rgb('#c34a1b');
const WEBBING = rgb('#2c3440');
const EYE_BROWN = rgb('#5b3517');
const GLINT = rgb('#fdfbf5');
const PINK = rgb('#e58a8f');
const EAR_INNER = rgb('#a9705a');
/** Where the sable saddle feathers into the tan of her flanks: a layer of coat between the two. */
const SADDLE_EDGE = rgb('#7a5434');
/** The tan pips over her eyes. */
const PIP = rgb('#e6aa62');
/** Her harness's reflective trim, its buckles and D-ring, its patch and the cross on it. */
const REFLECT = rgb('#dfe7ec');
const STEEL = rgb('#aeb8c2');
const PATCH = rgb('#f4f1ea');
const CROSS = rgb('#d4312c');
/** How far round her ears turn to a sound, in radians either side of straight ahead. */
export const EAR_SWING = 1.25;

/**
 * The turn of her ears for a sound that lies `toward` on the map while she faces along `heading`: the angle `DogPose.ears`
 * takes. A sound behind her is as far round as they go, on the side it is nearer.
 */
export function earTurn(toward: { x: number; y: number } | null, heading: number): number {
  if (!toward) return 0;
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  const angle = -Math.atan2(fx * toward.y - fy * toward.x, fx * toward.x + fy * toward.y);
  return Math.max(-EAR_SWING, Math.min(EAR_SWING, angle));
}

/**
 * Where an eye sits in her head's own frame (along her muzzle, out from the middle, up), and the way it looks out of
 * her face there: forward, out and up, a unit along the skull's own slope so the eye lies in it.
 */
const EYE = { along: 3.35, out: 3.08, up: 1.0, look: [0.6, 0.72, 0.36] } as const;
/**
 * Digging: rakes of a forepaw a second, how far each reaches along the snow, how high it comes off it going forward
 * and how far into it coming back, and how far her shoulders rock with it.
 */
const DIG = {
  rate: 6.2, reach: 4.6, lift: 4.2, bite: 1.4, rock: 0.9,
  /** How far round the hole she comes to dig at it from the side, radians. */
  side: 0.55,
  /** The pace and the rock of each way of digging, as shares of the rakes above. */
  pace: { paws: 1, both: 0.72, side: 1.12, nose: 0.5 },
  heave: { paws: 1, both: 1.8, side: 0.9, nose: 0.7 },
} as const;
/** How far up the lower leg a bootie comes, as a share of it. */
const BOOTIE = { cuff: 0.34 } as const;

/** Position, normal and colour: nine floats a vertex, relative to the snow under her. */
export const DOG_VERTEX = 9;
const SIDES = 10;
const MAX_VERTICES = 9000;
/**
 * Tufts of longer coat: her neck ruff, round under the jaw and over the shoulders, the cream ruff on her chest, and
 * the breeches at the back of her thighs. Each is a short tapering lock laid back along her: where it grows (along
 * her spine, out from it, up), which way it lies, its length and its thickness at the root.
 */
interface Tuft { x: number; y: number; z: number; dx: number; dy: number; dz: number; length: number; root: number; coat: RGB }

/** x along her spine (nose at +), half width, half height. */
const BODY: readonly (readonly [number, number, number])[] = [
  [-15.5, 0.28, 0.45], [-14.1, 2.9, 3.9], [-10.4, 4.7, 5.7], [-5.5, 4.1, 4.9], [0, 4.65, 5.4],
  [6.4, 5.65, 6.78], [10.5, 5.16, 6.22], [13.7, 3.25, 4.72], [15.1, 0.3, 0.5],
];
const HIP = { x: -10.6, z: 17.8 } as const;
const CHEST = { x: 9.2, z: 19.9 } as const;
const SIDE = 3.75;
const PAW = { fore: 10.1, hind: -10.3, side: 4.25 } as const;

interface Gait { stride: number; lift: number; duty: number; offsets: readonly [number, number, number, number]; bob: number }
// Phase offsets: hind left, fore left, hind right, fore right.
const WALK: Gait = { stride: 5.2, lift: 2.6, duty: 0.68, offsets: [0, 0.75, 0.5, 0.25], bob: 0.35 };
const TROT: Gait = { stride: 8.6, lift: 5.1, duty: 0.53, offsets: [0, 0.5, 0.5, 0], bob: 0.8 };
const RUN: Gait = { stride: 13.4, lift: 7.7, duty: 0.36, offsets: [0, 0.52, 0.14, 0.65], bob: 1.3 };
const BOUND: Gait = { stride: 14.6, lift: 9.0, duty: 0.37, offsets: [0, 0.48, 0.07, 0.55], bob: 2.4 };
const SNIFF: Gait = { stride: 5.8, lift: 2.7, duty: 0.71, offsets: WALK.offsets, bob: 0.25 };
const CLIMB: Gait = { stride: 6.4, lift: 5.4, duty: 0.6, offsets: WALK.offsets, bob: 0.6 };
const STEPS: Partial<Record<DogGait, Gait>> = { walk: WALK, trot: TROT, run: RUN, sprint: RUN, bound: BOUND, sniff: SNIFF, climb: CLIMB };

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const frac = (v: number): number => v - Math.floor(v);

export class DogMesh {
  readonly data = new Float32Array(MAX_VERTICES * DOG_VERTEX);
  /** Vertices written by the last build. */
  count = 0;
  poseMs = 0;
  /** Where her nose and her forepaws are, relative to the snow under her: the scent and the digging are drawn there. */
  readonly nose = { x: 0, y: 0, z: 0 };
  /** The highest and furthest she reaches, for the checks: the whole dog is inside these. */
  readonly extent = { front: 0, back: 0, top: 0 };
  private cos = 1;
  private sin = 0;
  private lift = 0;
  /** The height, off the snow under her, below which she is out of sight: the snow itself while she dives, else none. */
  get snowline(): number {
    return this.lift < 0 ? 0.4 : -1e4;
  }
  /** Eased between poses, so a change of gait is not a snap. */
  private hipZ: number = HIP.z;
  private chestZ: number = CHEST.z;
  private neck = 0.75;
  private nod = -0.25;
  /** Which way her ears are turned, eased: radians from straight ahead, toward +y of the mesh. */
  private ears = 0;
  private tail = -0.9;
  private amp = 0;
  private air = 0;
  private last = -1;
  /**
   * The stride she is in, eased from one gait's to the next: a walk turning into a trot, or a trot into a run, moves
   * each foot along to its new place in the stride instead of jumping it there.
   */
  private readonly stride = { stride: WALK.stride, lift: WALK.lift, duty: WALK.duty, bob: WALK.bob, offsets: [...WALK.offsets] as number[] };
  /** Her head turned on her neck and tipped to one side, set for the vertices of her head as they are written. */
  private readonly head = { on: false, roll: false, cy: 1, sy: 0, px: 0, cr: 1, sr: 0, ax: 1, az: 0, rx: 0, rz: 0 };
  /** Scratch for a vertex turned with her head. */
  private readonly turned = { x: 0, y: 0, z: 0 };
  private readonly turnedN = { x: 0, y: 0, z: 0 };
  /** The shake-off's twist along her, for every vertex as it is written; and where she twists about. */
  private shakeK: number | null = null;
  /** Round the side of a hole, radians, and how far through her rakes she is: both eased and counted on. */
  private digTurn = 0;
  private digBeat = 0;
  private shakeT = 0;
  private shakeZ = 0;
  private calmNow = 1;
  private readonly ringA = new Float64Array(SIDES * 6);
  private readonly ringB = new Float64Array(SIDES * 6);

  build(pose: DogPose): void {
    const started = performance.now();
    this.count = 0;
    const trick = pose.trick && pose.trick.k > 0 && pose.trick.k < 1 ? pose.trick : null;
    const act = pose.act ?? null;
    const gait = pose.gait;
    const dt = this.last < 0 ? 1 : clamp(pose.time - this.last, 0, 0.1);
    this.last = pose.time;
    const ease = (rate: number): number => (dt >= 1 ? 1 : 1 - Math.exp(-dt * rate));
    const t = pose.time;
    const calm = pose.reduced ? 0.4 : 1;
    this.calmNow = calm;
    const style: DigStyle = gait === 'dig' ? act?.dig.style ?? 'paws' : 'paws';
    // Come round the hole to dig at it from the side: eased, so she walks her forequarters round it.
    this.digTurn += ((gait === 'dig' && style === 'side' ? (act?.dig.side ?? 1) * DIG.side : 0) - this.digTurn) * ease(3.5);
    // Each way of digging has its own pace; the rakes are counted on, so a change of pace does not jump a paw.
    this.digBeat = (this.digBeat + dt * (gait === 'dig' ? DIG.rate * DIG.pace[style] : 0)) % 1000;
    // Eased in and out, so a turn starts and stops like a body and not like a dial.
    const through = trick ? trick.k * trick.k * (3 - 2 * trick.k) : 0;
    const turn = trick ? through * Math.PI * 2 * (trick.dir < 0 ? -1 : 1) : 0;
    const heading = pose.heading + (trick?.id === 'helicopter' ? turn : 0) + this.digTurn;
    this.cos = Math.cos(heading);
    this.sin = Math.sin(heading);
    const c = this.cos;
    const s = this.sin;
    // Built at full size and shrunk about the snow under her: a paw built at an offset lands at `size` of it, so the
    // ground is read where it will be and given back at full size.
    const size = pose.scale !== undefined && pose.scale > 0 ? pose.scale : 1;
    const ground = (lx: number, ly: number): number => pose.ground((lx * c + ly * s) * size, (lx * s - ly * c) * size) / size;
    const step = STEPS[gait];
    // The stride eased toward this gait's own, a foot at a time round the stride.
    const g = this.stride;
    if (step) {
      const k = this.amp < 0.02 ? 1 : ease(6);
      g.stride += (step.stride - g.stride) * k;
      g.lift += (step.lift - g.lift) * k;
      g.duty += (step.duty - g.duty) * k;
      g.bob += (step.bob - g.bob) * k;
      for (let i = 0; i < 4; i++) {
        let d = (step.offsets[i] - g.offsets[i]) % 1;
        if (d > 0.5) d -= 1;
        if (d < -0.5) d += 1;
        g.offsets[i] = frac(g.offsets[i] + d * k);
      }
    }
    const airborne = clamp(pose.jump / 1.1, 0, 1);
    this.air += (airborne - this.air) * ease(18);
    this.lift = pose.jump;

    // The pose the gait asks for.
    let hip: number = HIP.z;
    let chest: number = CHEST.z;
    let neck = 0.75;
    let nod = -0.25;
    let tail = -0.95;
    let wag = 0.12;
    if (gait === 'sit') {
      hip = 9.2; chest = 21.2; neck = 1.0; nod = -0.45; tail = -0.2; wag = 0.3;
      if (pose.ride) {
        // Down into the seat with the springs, head and ears coming down with her; up off it in the air.
        const q = pose.ride.squat;
        hip -= 1.3 * Math.max(0, q);
        chest -= 3.6 * q;
        nod -= 0.35 * Math.max(0, q);
        neck += 0.18 * Math.min(0, q) * -1;
        tail = -0.2 + 0.5 * Math.abs(pose.ride.lean) / 0.42;
        wag = 0.12;
      }
    } else if (gait === 'down') {
      // On her chest, the sphinx: forelegs out in front, hindquarters folded under her, head up and watching, and
      // her flanks going with her breathing.
      hip = 7.4; chest = 9.6 + Math.sin(t * 1.7) * 0.25 * calm; neck = 1.05; nod = -0.3; tail = -0.05; wag = 0.04;
    } else if (gait === 'sleep') {
      // Asleep: lower still, her head down along her forelegs with her chin on her paws, breathing slow.
      hip = 6.4; chest = 7.4 + Math.sin(t * 1.1) * 0.35 * calm; neck = -0.12; nod = -0.62; tail = -0.05; wag = 0;
    } else if (gait === 'dig') {
      // Forequarters down in a bow and hindquarters up and braced, her nose at the hole and her tail going.
      hip = 18.9; chest = 13.8; neck = -0.42; nod = -1.0; tail = 0.5; wag = 0.85;
      if (style === 'both') {
        // Both forepaws at once, a big scoop each time: hindquarters higher still and the tail going hard.
        hip = 19.7; chest = 12.9; neck = -0.36; nod = -0.95; tail = 0.65; wag = 1.05;
      } else if (style === 'side') {
        // Round at the side of the hole, digging across it, a little more upright.
        hip = 18.3; chest = 14.7; neck = -0.3; nod = -0.88; tail = 0.42; wag = 0.7;
      } else if (style === 'nose') {
        // Her nose shoved down into it, pushing the snow aside and pulling back out to breathe.
        hip = 17.6; chest = 12.0 + Math.sin(this.digBeat * Math.PI * 2) * 0.8 * calm; neck = -0.66; nod = -1.2; tail = 0.32; wag = 0.55;
      }
    } else if (gait === 'sniff') {
      chest = 17.8; neck = -0.5; nod = -1.0; tail = -0.35; wag = 0.35;
    } else if (gait === 'bark') {
      chest = 20.6 + Math.abs(Math.sin(t * 15)) * 0.9 * calm; neck = 1.0; nod = 0.15; tail = 0.45; wag = 0.2;
    } else if (gait === 'run' || gait === 'sprint' || gait === 'bound') {
      neck = 0.5; nod = -0.3; tail = -0.15; wag = 0.05;
    } else if (gait === 'trot' || gait === 'walk' || gait === 'climb') {
      neck = 0.68; tail = -0.55;
    } else if (gait === 'jump') {
      neck = 0.55; nod = -0.3; tail = 0.1; wag = 0;
    } else {
      chest += Math.sin(t * 2.1) * 0.22;
    }
    if (act) {
      // Down low on a squirrel: belly near the snow, head out level in front, tail straight out behind and still.
      const low = act.crouch;
      if (low > 0.001) {
        hip -= 5.2 * low; chest -= 6.4 * low;
        neck = mix(neck, 0.1, low); nod = mix(nod, -0.12, low); tail = mix(tail, -0.22, low); wag *= 1 - low;
      }
      // Up into the wind: stood tall, head up and her nose higher, twitching as she reads the air.
      const air = act.wind;
      if (air > 0.001) {
        chest += 1.3 * air;
        neck = mix(neck, 1.3, air); nod = mix(nod, 0.5 + Math.sin(t * 10.5) * 0.05 * calm, air); tail = mix(tail, -0.4, air);
      }
      // Listening: her head up a little, held level, while it tips to the sound.
      const ear = act.listen;
      if (ear > 0.001) {
        neck += 0.18 * ear; nod = mix(nod, -0.08, ear);
      }
      // Braced through a shake-off, head level and tail out.
      if (act.shake !== null) {
        neck = 0.55; nod = -0.2; tail = -0.5; wag = 0;
      }
    }
    const amp = step ? clamp(pose.speed / 18, 0, 1) : 0;
    this.amp += (amp - this.amp) * ease(10);
    // A creep is short steps, close to the snow.
    const creep = 1 - 0.4 * (act?.crouch ?? 0);
    const bob = step ? Math.sin(pose.phase * Math.PI * 4) * g.bob * this.amp * calm * creep : 0;
    this.hipZ += (hip - this.hipZ) * ease(9);
    this.chestZ += (chest - this.chestZ) * ease(9);
    this.neck += (neck - this.neck) * ease(8);
    this.nod += (nod - this.nod) * ease(8);
    // Her ears are turned on her head, and her head is already turned some of the way.
    const ears = clamp((pose.ears ?? 0) - (act?.look ?? 0), -EAR_SWING, EAR_SWING);
    this.ears = pose.reduced ? ears : this.ears + (ears - this.ears) * ease(7);
    this.tail += (tail - this.tail) * ease(6);

    // She stands on the ground she is on: forequarters and hindquarters each at the height of the snow under them.
    const gFore = ground(PAW.fore, 0);
    const gHind = ground(PAW.hind, 0);
    const tip = clamp(gFore - gHind, -13, 13);
    const mid = (gFore + gHind) / 2;
    const rock = step && (gait === 'run' || gait === 'sprint' || gait === 'bound') ? Math.sin(pose.phase * Math.PI * 2) * 1.5 * this.amp * calm : 0;
    const leap = this.air * (pose.rise >= 0 ? 2.4 : -1.6);
    // Digging, the whole of her rocks with each rake of a paw: shoulders down into it as the hips come up.
    const heave = gait === 'dig' ? Math.sin(this.digBeat * Math.PI * 4) * DIG.rock * DIG.heave[style] * calm : 0;
    const hipZ = this.hipZ + mid - tip / 2 + bob - rock - leap * 0.5 - heave * 0.5;
    const chestZ = this.chestZ + mid + tip / 2 + bob + rock + leap + heave;
    const spine = (x: number): number => hipZ + (chestZ - hipZ) * clamp((x - HIP.x) / (CHEST.x - HIP.x), -0.35, 1.3);

    // A shake-off twists her about her own spine, from her head back to the tip of her tail.
    this.shakeK = act?.shake ?? null;
    this.shakeT = t;
    this.shakeZ = (hipZ + chestZ) / 2;
    this.torso(spine);
    this.harness(spine);

    // Legs. Each foot is planted on the snow under it for its share of the stride, then swings forward.
    for (let i = 0; i < 4; i++) {
      const fore = i === 1 || i === 3;
      const side = i < 2 ? 1 : -1;
      const jointX = fore ? CHEST.x : HIP.x;
      const jointZ = spine(jointX) - (fore ? 3.2 : 2.6);
      let footX: number = fore ? PAW.fore : PAW.hind;
      let raise = 0;
      let wide = 1;
      if (step && this.amp > 0.01) {
        const phase = frac(pose.phase + g.offsets[i]);
        const reach = g.stride * this.amp * creep;
        if (phase < g.duty) footX += reach / 2 - reach * (phase / g.duty);
        else {
          const swing = (phase - g.duty) / (1 - g.duty);
          footX += -reach / 2 + reach * (swing * swing * (3 - 2 * swing));
          raise = Math.sin(swing * Math.PI) * g.lift * this.amp * (1 - 0.45 * (act?.crouch ?? 0));
        }
      } else if (gait === 'dig' && fore) {
        // Her forepaws rake the snow back under her, one and then the other: each reaches forward off the snow, bites
        // into it and drags back through it. Both together for a scoop; harder with the paw on the hole's side when she
        // digs from the side of it; and with her nose in it, her forepaws are planted and only now and then scrape.
        const scrape = (this.digBeat + (style === 'both' ? 0 : side > 0 ? 0 : 0.5)) * Math.PI * 2;
        const lifted = Math.cos(scrape);
        const strong = style === 'side' ? (side === (act?.dig.side ?? 1) ? 1.2 : 0.65) : style === 'both' ? 1.15 : 1;
        if (style === 'nose') {
          footX += 4.4 + Math.max(0, Math.sin(scrape)) * 1.6 * calm;
          raise = Math.pow(Math.max(0, lifted), 3) * 1.8 * calm;
          wide = 1.18;
        } else {
          footX += 3.0 + Math.sin(scrape) * DIG.reach * strong * (0.5 + 0.5 * calm);
          raise = lifted > 0 ? lifted * DIG.lift * strong * calm : lifted * DIG.bite;
          if (style === 'both') wide = 0.82;
        }
      } else if (gait === 'dig') {
        // And her hind feet are set back and wide to pull against: wider still coming round the side of the hole.
        footX -= 1.6;
        wide = style === 'side' ? 1.25 : 1.08;
      } else if (act?.shake !== null && act?.shake !== undefined) {
        // Feet planted wide to shake against.
        wide = 1.22;
      } else if (gait === 'sit' && !fore) {
        footX = -4.6;
      } else if (gait === 'down' || gait === 'sleep') {
        // Elbows down on the floor under her shoulders and the forearms flat out in front of her; hind feet drawn up
        // under her belly.
        footX = fore ? PAW.fore + (gait === 'sleep' ? 1.2 : 2.1) : HIP.x + 7.5;
      }
      let footZ = ground(footX, side * PAW.side * wide) + raise;
      if (this.air > 0.001) {
        // Off the ground: gathered on the way up, reaching for the landing on the way down.
        const up = pose.rise >= 0;
        const tuckX = jointX + (fore ? (up ? 6.5 : 4.5) : up ? -7.5 : 2.5);
        const tuckZ = jointZ - (fore ? (up ? 9.5 : 14.5) : up ? 10.5 : 9);
        footX = mix(footX, tuckX, this.air);
        footZ = mix(footZ, tuckZ, this.air);
      }
      if (trick && trick.id !== 'helicopter') {
        // Thrown out straight for the Superdog, and held there through its middle; gathered tight for a flip or a roll.
        const held = Math.sin(Math.min(1, trick.k * 1.6) * Math.PI / 2) * Math.sin(Math.min(1, (1 - trick.k) * 2.4) * Math.PI / 2);
        const outX = trick.id === 'superdog' ? jointX + (fore ? 15.5 : -16.5) : jointX + (fore ? 3 : -2);
        const outZ = trick.id === 'superdog' ? jointZ - 2.2 : jointZ - 7.5;
        footX = mix(footX, outX, held);
        footZ = mix(footZ, outZ, held);
      }
      this.leg(jointX, jointZ, footX, footZ, side, fore, wide);
    }

    // Her breeches: the long cream and tan coat at the back of each thigh.
    const thigh = spine(HIP.x);
    for (const side of [1, -1]) {
      this.tuft({ x: HIP.x - 3.4, y: side * (SIDE + 0.5), z: thigh - 3.2, dx: -1, dy: side * 0.15, dz: -1.05, length: 3.4, root: 1.25, coat: CREAM });
      this.tuft({ x: HIP.x - 2.2, y: side * (SIDE + 0.95), z: thigh - 5.4, dx: -0.75, dy: side * 0.2, dz: -1, length: 2.8, root: 1.05, coat: TAN });
      this.tuft({ x: HIP.x - 4.3, y: side * (SIDE - 0.6), z: thigh - 1.2, dx: -1, dy: side * 0.1, dz: -0.6, length: 2.6, root: 1.1, coat: TAN_DEEP });
    }

    this.headAndNeck(chestZ, t, calm, gait === 'bark', gait === 'run' || gait === 'sprint' || gait === 'bound' || gait === 'climb', gait === 'sleep', act);
    const lying = gait === 'down' || gait === 'sleep';
    this.brush(spine(-13.6) + 1.6, t, wag * calm, gait === 'sit' ? mid + 1.4 : lying ? mid + 1.2 : -Infinity);
    this.shakeK = null;

    this.extent.front = this.nose.x;
    this.extent.top = Math.max(chestZ, hipZ) + 20 + this.lift;
    if (trick && (trick.id === 'backflip' || trick.id === 'roll')) this.tumble(trick.id === 'roll', trick.id === 'roll' ? turn : Math.abs(turn), (chestZ + hipZ) / 2 - 1 + this.lift);
    if (gait === 'sit' && pose.ride) {
      // The whole of her goes over with the machine, about where she sits on it.
      if (Math.abs(pose.ride.lean) > 1e-3) this.tumble(true, pose.ride.lean, hipZ - 6 + this.lift);
      if (Math.abs(pose.ride.tip) > 1e-3) this.tumble(false, pose.ride.tip, hipZ - 6 + this.lift);
    }
    if (size !== 1) this.shrink(size);
    this.poseMs += (performance.now() - started - this.poseMs) * 0.1;
  }

  private torso(spine: (x: number) => number): void {
    const paint = (x: number): ((k: number, up: number) => RGB) => (_k, up) => {
      if (up > 0.5) return x > 11 ? SABLE_SOFT : SABLE;
      // The saddle's edge, between the black of her back and the tan of her sides, over the middle of her.
      if (up > 0.25) return x > 11 ? SABLE_SOFT : x < -12.5 ? SABLE : SADDLE_EDGE;
      if (up < -0.55) return CREAM;
      return x > 9 ? TAN : TAN_DEEP;
    };
    for (let i = 0; i < BODY.length; i++) {
      const [x, hw, hh] = BODY[i];
      this.ring(i % 2 ? this.ringB : this.ringA, x, 0, spine(x), 0, hw, 0, 0, 0, hh);
      if (i > 0) this.loft(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, paint(BODY[i - 1][0]), paint(x));
    }
  }

  /** The working harness: an orange vest round her chest, a dark strap behind it and the handle on top. */
  private harness(spine: (x: number) => number): void {
    const width = (x: number): [number, number] => {
      for (let i = 1; i < BODY.length; i++) {
        if (x <= BODY[i][0]) {
          const k = (x - BODY[i - 1][0]) / (BODY[i][0] - BODY[i - 1][0]);
          return [mix(BODY[i - 1][1], BODY[i][1], k), mix(BODY[i - 1][2], BODY[i][2], k)];
        }
      }
      return [1, 1];
    };
    const band = (from: number, to: number, grow: number, paint: (k: number, up: number) => RGB): void => {
      const [aw, ah] = width(from);
      const [bw, bh] = width(to);
      this.ring(this.ringA, from, 0, spine(from), 0, aw * grow, 0, 0, 0, ah * grow);
      this.ring(this.ringB, to, 0, spine(to), 0, bw * grow, 0, 0, 0, bh * grow);
      this.loft(this.ringA, this.ringB, paint, paint);
    };
    band(2.75, 9.05, 1.09, (_k, up) => (up > -0.2 ? ORANGE : ORANGE_DEEP));
    // Reflective trim round both edges of the vest, a step proud of it.
    band(2.2, 2.75, 1.115, () => REFLECT);
    band(9.05, 9.6, 1.115, () => REFLECT);
    band(0.6, 2.2, 1.06, () => WEBBING);
    band(9.6, 10.8, 1.06, () => WEBBING);
    for (const side of [1, -1]) {
      // A panel down each flank, a pocket stitched onto the vest: a reflective stripe along its foot, and the patch
      // on it, white with the red cross of a rescue dog.
      const mid = 5.9;
      const [hw, hh] = width(mid);
      const y = side * hw * 1.13;
      const zc = spine(mid) - hh * 0.04;
      this.box(mid, y, zc, 2.15, 0.22, hh * 0.4, ORANGE_DEEP, side);
      this.box(mid, y + side * 0.16, zc - hh * 0.3, 2.2, 0.08, hh * 0.07, REFLECT, side);
      this.box(mid + 0.15, y + side * 0.22, zc + hh * 0.06, 1.25, 0.06, 1.25, PATCH, side);
      this.box(mid + 0.15, y + side * 0.3, zc + hh * 0.06, 0.95, 0.04, 0.27, CROSS, side);
      this.box(mid + 0.15, y + side * 0.3, zc + hh * 0.06, 0.27, 0.04, 0.95, CROSS, side);
      // A side-release buckle on each strap, low on her flank, and its slider.
      for (const x of [1.4, 10.2]) {
        const [bw, bh] = width(x);
        this.box(x, side * bw * 1.04, spine(x) - bh * 0.5, 0.55, 0.3, 0.75, INK, side);
        this.box(x, side * (bw * 1.04 + 0.22), spine(x) - bh * 0.5, 0.32, 0.12, 0.42, STEEL, side);
      }
    }
    // The handle on top: a webbing loop, padded where a hand takes it, and the steel D-ring for a lead behind it.
    const z = spine(5.6) + width(5.6)[1] * 1.09;
    this.tube([3.4, 0, z - 0.4, 4.2, 0, z + 2.1, 7.0, 0, z + 2.1, 7.8, 0, z - 0.4], [0.75, 0.75, 0.75, 0.75], 5, [WEBBING, WEBBING, WEBBING, WEBBING]);
    this.tube([4.3, 0, z + 2.15, 5.6, 0, z + 2.35, 6.9, 0, z + 2.15], [1.15, 1.25, 1.15], 6, [INK, INK, INK]);
    const zr = spine(1.4) + width(1.4)[1] * 1.06;
    this.tube([0.6, 0, zr + 0.1, 0.9, 0, zr + 1.1, 1.9, 0, zr + 1.1, 2.2, 0, zr + 0.1], [0.32, 0.32, 0.32, 0.32], 4, [STEEL, STEEL, STEEL, STEEL]);
    // The chest strap: down from the front band between her forelegs.
    const [fw, fh] = width(10.2);
    const zf = spine(10.2);
    this.tube([11.2, 0, zf - fh * 0.15, 11.9, 0, zf - fh * 0.62, 10.6, 0, zf - fh * 1.02], [0.95, 0.95, 0.85], 5, [WEBBING, WEBBING, WEBBING]);
    this.box(11.75, 0, zf - fh * 0.42, 0.35, fw * 0.17, 0.6, REFLECT, 0);
  }

  /** A short tapering lock of longer coat. */
  private tuft(t: Tuft): void {
    const k = t.length / (Math.hypot(t.dx, t.dy, t.dz) || 1);
    const ex = t.x + t.dx * k;
    const ey = t.y + t.dy * k;
    const ez = t.z + t.dz * k;
    this.tube([t.x, t.y, t.z, mix(t.x, ex, 0.5), mix(t.y, ey, 0.5), mix(t.z, ez, 0.5) - t.length * 0.06, ex, ey, ez], [t.root, t.root * 0.72, 0.08], 5, [t.coat, t.coat, t.coat]);
  }

  /** A box in her own axes (forward, left, up) round a centre, by its half sizes; `side` keeps the face that shows to the outside. */
  private box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, coat: RGB, side: number): void {
    const x0 = cx - hx, x1 = cx + hx, y0 = cy - hy, y1 = cy + hy, z0 = cz - hz, z1 = cz + hz;
    // The face against her coat is never seen: on a flank the inner face is left off.
    if (side >= 0) this.quad(x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1, 0, 1, 0, coat);
    if (side <= 0) this.quad(x1, y0, z0, x0, y0, z0, x0, y0, z1, x1, y0, z1, 0, -1, 0, coat);
    this.quad(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1, 1, 0, 0, coat);
    this.quad(x0, y1, z0, x0, y0, z0, x0, y0, z1, x0, y1, z1, -1, 0, 0, coat);
    this.quad(x0, y0, z1, x0, y1, z1, x1, y1, z1, x1, y0, z1, 0, 0, 1, coat);
    this.quad(x0, y1, z0, x0, y0, z0, x1, y0, z0, x1, y1, z0, 0, 0, -1, coat);
  }

  private quad(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, nx: number, ny: number, nz: number, coat: RGB): void {
    this.point(ax, ay, az, nx, ny, nz, coat); this.point(bx, by, bz, nx, ny, nz, coat); this.point(cx, cy, cz, nx, ny, nz, coat);
    this.point(ax, ay, az, nx, ny, nz, coat); this.point(cx, cy, cz, nx, ny, nz, coat); this.point(dx, dy, dz, nx, ny, nz, coat);
  }

  private leg(jointX: number, jointZ: number, footX: number, footZ: number, side: number, fore: boolean, wide = 1): void {
    const upper = fore ? 8.6 : 8.8;
    const lower = fore ? 9.6 : 10.6;
    const ankleZ = footZ + 1.5;
    let dx = footX - jointX;
    let dz = ankleZ - jointZ;
    let d = Math.hypot(dx, dz) || 1e-3;
    const reach = clamp(d, Math.abs(upper - lower) + 0.2, upper + lower - 0.05);
    dx *= reach / d; dz *= reach / d; d = reach;
    const along = (upper * upper - lower * lower + d * d) / (2 * d);
    const out = Math.sqrt(Math.max(0, upper * upper - along * along));
    // The elbow bends back, the stifle forward.
    const bend = fore ? -1 : 1;
    const kneeX = jointX + (dx / d) * along + (-dz / d) * out * bend;
    const kneeZ = jointZ + (dz / d) * along + (dx / d) * out * bend;
    const endX = jointX + dx;
    const endZ = jointZ + dz;
    const y0 = side * SIDE;
    const y1 = side * PAW.side * wide;
    const pts: number[] = [jointX, y0, jointZ + 1.5, jointX, y0, jointZ, kneeX, mix(y0, y1, 0.5), kneeZ];
    const radii: number[] = [fore ? 2.5 : 3.3, fore ? 2.3 : 3.0, fore ? 1.7 : 1.9];
    const coat: RGB[] = [TAN_DEEP, TAN_DEEP, TAN];
    if (!fore) {
      // The hock: the backward joint that makes a dog's hind leg.
      pts.push(mix(kneeX, endX, 0.58) - 2.3, mix(y0, y1, 0.8), mix(kneeZ, endZ, 0.58));
      radii.push(1.35);
      coat.push(TAN);
    }
    // A snow bootie on every paw, for the ice and the cold: orange like her vest, cinched above the paw with a dark
    // strap, the leg going into it cream. The strap is a step out from the leg, so it reads as something she wears.
    const last = pts.length - 3;
    const up = (k: number): [number, number, number] => [mix(endX, pts[last], k), mix(y1, pts[last + 1], k), mix(endZ, pts[last + 2], k)];
    pts.push(...up(BOOTIE.cuff + 0.05), ...up(BOOTIE.cuff), ...up(BOOTIE.cuff - 0.12), endX, y1, endZ, endX + 1.5, y1, footZ + 1.05, endX + 3.0, y1, footZ + 0.8, endX + 3.5, y1, footZ + 0.75);
    radii.push(1.25, 1.75, 1.7, 1.7, 2.0, 1.2, 0.2);
    coat.push(CREAM, WEBBING, ORANGE, ORANGE, ORANGE, ORANGE_DEEP, WEBBING);
    this.tube(pts, radii, 6, coat);
  }

  /**
   * Her neck and head: a sable crown over a tan face with a cream throat and cheek ruff, a dark muzzle ending in a
   * round nose pad, dark brown eyes set in the fur, pricked ears with their lighter insides, and a lower jaw that
   * drops to show her tongue when she pants at a run or barks.
   */
  private headAndNeck(chestZ: number, t: number, calm: number, barking: boolean, panting: boolean, asleep = false, act: DogActPose | null = null): void {
    const baseX = 11.6;
    const baseZ = chestZ + 2.2;
    const neck = this.neck;
    const length = 7.6 + (neck < 0 ? -neck * 3.2 : 0);
    const hx = baseX + Math.cos(neck) * length;
    const hz = baseZ + Math.sin(neck) * length;
    // Her neck turns her head toward what she is on; her head, and only her head, tips over to a sound.
    const look = clamp(act?.look ?? 0, -1, 1);
    const h = this.head;
    h.on = Math.abs(look) > 1e-3;
    h.cy = Math.cos(look); h.sy = Math.sin(look); h.px = baseX - 2.5;
    h.roll = false;
    // The neck: the ruff is cream under her throat.
    const throat = (coat: RGB) => (_k: number, up: number): RGB => (up < -0.5 ? CREAM : up > 0.6 ? SABLE_SOFT : coat);
    const neckPts = [baseX - 3.2, 0, baseZ - 2.4, baseX, 0, baseZ, hx - Math.cos(neck) * 2.6, 0, hz - Math.sin(neck) * 2.6];
    const neckRadii = [4.9, 4.3, 3.5];
    const neckCoat: RGB[] = [TAN_DEEP, TAN, TAN];
    for (let i = 0; i < 3; i++) {
      const dx = Math.cos(neck);
      const dz = Math.sin(neck);
      const r = neckRadii[i];
      this.ring(i % 2 ? this.ringB : this.ringA, neckPts[i * 3], 0, neckPts[i * 3 + 2], 0, r, 0, -dz * r, 0, dx * r);
      if (i > 0) this.loft(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, throat(neckCoat[i - 1]), throat(neckCoat[i]));
    }
    // Her ruff: the longer coat round the base of her neck, laid back over her shoulders, sable over the top and tan
    // down the sides; and the cream ruff down the front of her chest.
    const mx = baseX - 1.1;
    const mz = baseZ - 1.1;
    for (const deg of [-35, -5, 25, 55, 80, 100, 125, 155, 185, 215]) {
      const a = (deg * Math.PI) / 180;
      const cy = Math.cos(a);
      const cz = Math.sin(a);
      // Laid close: back along her and down onto the shoulders, never standing off her like spines.
      this.tuft({ x: mx, y: cy * 4.3, z: mz + cz * 4.3, dx: -1, dy: cy * 0.22, dz: -0.35 + cz * 0.12, length: 2.7, root: 1.3, coat: cz > 0.7 ? SABLE_SOFT : cz > 0.2 ? SADDLE_EDGE : cz > -0.4 ? TAN : CREAM });
    }
    for (const [y, drop, len] of [[0, 0, 3.6], [1.6, 0.6, 3.1], [-1.6, 0.6, 3.1], [0.8, 2.4, 2.6], [-0.8, 2.4, 2.6]] as const) {
      this.tuft({ x: baseX + 0.9, y, z: baseZ - 4.6 - drop, dx: 0.35, dy: y * 0.12, dz: -1, length: len, root: 1.2, coat: CREAM });
    }

    const nod = this.nod + (barking ? Math.abs(Math.sin(t * 15)) * 0.3 * calm : 0);
    const cock = clamp(act?.cock ?? 0, -0.5, 0.5);
    if (Math.abs(cock) > 1e-3) {
      h.on = true;
      h.roll = true;
      h.cr = Math.cos(cock); h.sr = Math.sin(cock); h.ax = Math.cos(nod); h.az = Math.sin(nod); h.rx = hx; h.rz = hz;
    }
    const open = barking ? 0.25 + Math.abs(Math.sin(t * 15)) * 0.75 : panting ? 0.5 + Math.sin(t * 9) * 0.14 * calm : 0;
    const ax = Math.cos(nod);
    const az = Math.sin(nod);
    // Up, as her head has it.
    const ux = -az;
    const uz = ax;
    const at = (along: number, up: number): [number, number] => [hx + ax * along + ux * up, hz + az * along + uz * up];
    const skull: readonly (readonly [number, number, number, number, RGB])[] = [
      [-3.6, 0.2, 1.4, 1.5, TAN_DEEP], [-2.2, 0.3, 3.9, 3.8, TAN], [0.6, 0.2, 4.4, 4.1, TAN], [3.1, -0.2, 3.7, 3.3, TAN_DEEP],
      [4.7, -1.2, 2.5, 2.3, MASK], [8.9, -1.7, 1.9, 1.7, MASK], [9.7, -1.6, 1.6, 1.45, MASK], [10.4, -1.45, 1.4, 1.3, INK],
      [11.0, -1.4, 1.0, 0.95, INK], [11.3, -1.4, 0.15, 0.15, INK],
    ];
    // Crown sable, face tan, cream under the jaw; the muzzle keeps its dark mask.
    const face = (along: number, coat: RGB) => (_k: number, up: number): RGB => {
      if (along > 4) return coat;
      if (up > 0.5 && coat === TAN) return SABLE_SOFT;
      if (up < -0.55) return CREAM;
      return coat;
    };
    for (let i = 0; i < skull.length; i++) {
      const [along, up, hw, hh, coat] = skull[i];
      const [x, z] = at(along, up);
      this.ring(i % 2 ? this.ringB : this.ringA, x, 0, z, 0, hw, 0, ux * hh, 0, uz * hh);
      if (i > 0) this.loft(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, face(skull[i - 1][0], skull[i - 1][4]), face(along, coat));
    }
    const [nx, nz] = at(11.3, -1.4);
    this.nose.x = nx; this.nose.y = 0; this.nose.z = nz;
    if (h.on) this.turnHead(this.nose);

    // The lower jaw, hinged under her eyes, and her tongue over it when her mouth is open.
    const drop = open * 2.3;
    const [j0x, j0z] = at(4.2, -2.5);
    const [j1x, j1z] = at(7.4, -2.95 - drop * 0.55);
    const [j2x, j2z] = at(9.9, -3.0 - drop);
    this.tube([j0x, 0, j0z, j1x, 0, j1z, j2x, 0, j2z], [1.7, 1.35, 0.5], 6, [MASK, MASK, INK]);
    if (open > 0.05) {
      const [t0x, t0z] = at(6.0, -2.5 - drop * 0.3);
      const [t1x, t1z] = at(9.2, -2.55 - drop * 0.85);
      const [t2x, t2z] = at(11.0, -3.3 - drop * 1.25);
      this.tube([t0x, 0, t0z, t1x, 0, t1z, t2x, 0, t2z], [0.95, 0.95, 0.35], 5, [PINK, PINK, PINK]);
    }

    for (const side of [1, -1]) {
      // Ear, and the lighter inside of it facing forward.
      // Turned to a sound, each ear swings about its own root: the open inside of it faces the sound, and the tip
      // leans that way. The ear on the far side turns across her head, so it shows less of its inside.
      const turn = this.ears;
      const cosT = Math.cos(turn);
      const sinT = Math.sin(turn);
      const leanY = sinT * 1.7;
      const leanX = (cosT - 1) * 1.5;
      const [bx, bz] = at(-1.6, 3.3);
      const [tx, tz] = at(-2.3 + leanX, 9.6 - Math.abs(sinT) * 0.5);
      this.tube([bx, side * 2.5, bz, mix(bx, tx, 0.55), side * 3.0 + leanY * 0.45, mix(bz, tz, 0.55), tx, side * 3.3 + leanY, tz], [2.1, 1.5, 0.2], 5, [SABLE, SABLE, MASK]);
      // The inside of the ear sits a little off the back of it, toward whatever she is listening to.
      const [ibx, ibz] = at(-1.6 + 1.05 * cosT, 4.0);
      const [itx, itz] = at(-2.3 + leanX + 0.85 * cosT, 8.3 - Math.abs(sinT) * 0.5);
      const iy = sinT * 1.05;
      this.tube([ibx, side * 2.6 + iy, ibz, mix(ibx, itx, 0.5), side * 3.0 + iy + leanY * 0.45, mix(ibz, itz, 0.5), itx, side * 3.2 + iy * 0.8 + leanY, itz], [1.25, 0.95, 0.1], 5, [EAR_INNER, EAR_INNER, EAR_INNER]);
      // Eye: dark and soft, set in the face where her skull runs down to her muzzle, looking forward and a little
      // out. It lies in the fur, a dark rim round a deep brown iris, and does not stand out of her head; a point of
      // light on it is what makes it an eye from across the slope.
      const [ex, ez] = at(EYE.along, EYE.up);
      const ey = side * EYE.out;
      const ox = ax * EYE.look[0] + ux * EYE.look[2];
      const oy = side * EYE.look[1];
      const oz = az * EYE.look[0] + uz * EYE.look[2];
      const eye = (k: number): [number, number, number] => [ex + ox * k, ey + oy * k, ez + oz * k];
      if (asleep) {
        // Shut: the lid closed over it, a line of dark lashes along the fur.
        this.tube([...eye(-0.8), ...eye(0.06), ...eye(0.16)], [0.95, 0.92, 0.5], SIDES, [MASK, MASK, INK]);
      } else {
        this.tube([...eye(-0.8), ...eye(0.08), ...eye(0.2), ...eye(0.27), ...eye(0.29)], [0.95, 0.9, 0.7, 0.36, 0.04], SIDES, [INK, INK, EYE_BROWN, INK, INK]);
        const [gx, gy, gz] = eye(0.3);
        this.tube([gx + ux * 0.3, gy, gz + uz * 0.3, gx + ux * 0.3 + ox * 0.07, gy + oy * 0.07, gz + uz * 0.3 + oz * 0.07], [0.2, 0.03], 4, [GLINT, GLINT]);
      }
      // The tan pip over each eye, where a shepherd's brow would be.
      // A low dome in the fur, out along the way the eye looks, over and a little behind it.
      const [px, pz] = at(EYE.along - 0.45, EYE.up + 1.25);
      const py = side * (EYE.out + 0.2);
      this.tube([px - ox * 0.9, py - oy * 0.9, pz - oz * 0.9, px, py, pz, px + ox * 0.24, py + oy * 0.24, pz + oz * 0.24], [0.66, 0.56, 0.1], 6, [PIP, PIP, PIP]);
      // Cheek ruff: the tuft of longer coat behind her jaw.
      const [c0x, c0z] = at(-0.4, -1.2);
      const [c1x, c1z] = at(-2.2, -2.4);
      const [c2x, c2z] = at(-4.0, -3.9);
      this.tube([c0x, side * 3.1, c0z, c1x, side * 4.2, c1z, c2x, side * 4.5, c2z], [1.9, 1.9, 0.3], 5, [TAN, CREAM, CREAM]);
    }
    h.on = false;
  }

  /** A point of her head where her head is turned and tipped: the roll about her muzzle, then the turn on her neck. */
  private turnHead(p: { x: number; y: number; z: number }): void {
    const h = this.head;
    if (h.roll) {
      const vx = p.x - h.rx, vy = p.y, vz = p.z - h.rz;
      const dot = h.ax * vx + h.az * vz;
      p.x = h.rx + vx * h.cr + -h.az * vy * h.sr + h.ax * dot * (1 - h.cr);
      p.y = vy * h.cr + (h.az * vx - h.ax * vz) * h.sr;
      p.z = h.rz + vz * h.cr + h.ax * vy * h.sr + h.az * dot * (1 - h.cr);
    }
    const dx = p.x - h.px;
    p.x = h.px + dx * h.cy - p.y * h.sy;
    p.y = dx * h.sy + p.y * h.cy;
  }

  /** Her tail: a full brush, carried lower at rest and level at a run, with a wag when she is pleased with herself. */
  private brush(rootZ: number, t: number, wag: number, floor: number): void {
    const pts: number[] = [];
    // A full brush: thick with coat from the root most of the way to the tip.
    const radii = [1.9, 2.9, 3.15, 2.75, 1.95, 0.3];
    const coat: RGB[] = [SABLE, SABLE, SABLE_SOFT, TAN_DEEP, SABLE, MASK];
    let x = -14.2;
    let z = rootZ;
    let angle = this.tail;
    for (let i = 0; i < 6; i++) {
      const sway = Math.sin(t * 7.5 - i * 0.7) * wag * i * 1.6;
      pts.push(x, sway, Math.max(z, floor));
      x -= Math.cos(angle) * 4.1;
      z += Math.sin(angle) * 4.1;
      angle += 0.13 + (this.tail > 0 ? 0.12 : 0);
    }
    this.tube(pts, radii, 6, coat);
    this.extent.back = x;
  }

  /** A ring of points round a centre: `u` is the half axis across, `v` the half axis up. Position then outward normal. */
  private ring(out: Float64Array, cx: number, cy: number, cz: number, ux: number, uy: number, uz: number, vx: number, vy: number, vz: number): void {
    const lu = ux * ux + uy * uy + uz * uz || 1e-6;
    const lv = vx * vx + vy * vy + vz * vz || 1e-6;
    for (let k = 0; k < SIDES; k++) {
      const a = (k / SIDES) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const o = k * 6;
      out[o] = cx + ux * ca + vx * sa;
      out[o + 1] = cy + uy * ca + vy * sa;
      out[o + 2] = cz + uz * ca + vz * sa;
      const nx = (ux * ca) / lu + (vx * sa) / lv;
      const ny = (uy * ca) / lu + (vy * sa) / lv;
      const nz = (uz * ca) / lu + (vz * sa) / lv;
      const n = Math.hypot(nx, ny, nz) || 1;
      out[o + 3] = nx / n; out[o + 4] = ny / n; out[o + 5] = nz / n;
    }
  }

  private loft(a: Float64Array, b: Float64Array, paintA: (k: number, up: number) => RGB, paintB: (k: number, up: number) => RGB, sides = SIDES): void {
    const step = SIDES / sides;
    for (let i = 0; i < sides; i++) {
      const k0 = Math.round(i * step) % SIDES;
      const k1 = Math.round((i + 1) * step) % SIDES;
      const up = Math.sin(((i + 0.5) / sides) * Math.PI * 2);
      const ca = paintA(i, up);
      const cb = paintB(i, up);
      this.vertex(a, k0, ca); this.vertex(b, k0, cb); this.vertex(b, k1, cb);
      this.vertex(a, k0, ca); this.vertex(b, k1, cb); this.vertex(a, k1, ca);
    }
  }

  /** A limb through a run of points, round in section, tapering by `radii`. */
  private tube(pts: readonly number[], radii: readonly number[], sides: number, coat: readonly RGB[]): void {
    const n = radii.length;
    for (let i = 0; i < n; i++) {
      const p = Math.max(0, i - 1) * 3;
      const q = Math.min(n - 1, i + 1) * 3;
      let dx = pts[q] - pts[p];
      let dy = pts[q + 1] - pts[p + 1];
      let dz = pts[q + 2] - pts[p + 2];
      const d = Math.hypot(dx, dy, dz) || 1;
      dx /= d; dy /= d; dz /= d;
      // Across: level and square to the limb. Up: square to both.
      let ux = -dy;
      let uy = dx;
      let uz = 0;
      let lu = Math.hypot(ux, uy);
      if (lu < 0.2) { ux = 0; uy = 1; uz = 0; lu = 1; }
      ux /= lu; uy /= lu;
      const vx = uy * dz - uz * dy;
      const vy = uz * dx - ux * dz;
      const vz = ux * dy - uy * dx;
      const r = radii[i];
      const ring = i % 2 ? this.ringB : this.ringA;
      this.ring(ring, pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2], ux * r, uy * r, uz * r, vx * r, vy * r, vz * r);
      if (i > 0) {
        const from = coat[i - 1];
        const to = coat[i];
        this.loft(i % 2 ? this.ringA : this.ringB, ring, () => from, () => to, sides);
      }
    }
  }

  /** Everything just built, drawn at `size` about the snow under her, at the same height off it. */
  /**
   * The whole of her turned about her own middle: nose over tail (a backflip, nose going up and back), or about her
   * spine (a roll). Normals turn with her, so the light stays where it is.
   */
  private tumble(roll: boolean, angle: number, middle: number): void {
    const d = this.data;
    // The map axis the turn carries into height: forward for a flip, her side for a roll.
    const ax = roll ? this.sin : this.cos;
    const ay = roll ? -this.cos : this.sin;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    for (let at = 0; at < this.count * DOG_VERTEX; at += DOG_VERTEX) {
      for (let o = 0; o < 6; o += 3) {
        const z0 = o === 0 ? d[at + 2] - middle : d[at + 5];
        const f = d[at + o] * ax + d[at + o + 1] * ay;
        const f2 = f * ca - z0 * sa;
        const z2 = f * sa + z0 * ca;
        d[at + o] += (f2 - f) * ax;
        d[at + o + 1] += (f2 - f) * ay;
        d[at + o + 2] = o === 0 ? z2 + middle : z2;
      }
    }
  }

  private shrink(size: number): void {
    const d = this.data;
    for (let at = 0; at < this.count * DOG_VERTEX; at += DOG_VERTEX) {
      d[at] *= size;
      d[at + 1] *= size;
      d[at + 2] = (d[at + 2] - this.lift) * size + this.lift;
    }
    this.nose.x *= size; this.nose.y *= size; this.nose.z *= size;
    this.extent.front *= size;
    this.extent.back *= size;
    this.extent.top = (this.extent.top - this.lift) * size + this.lift;
  }

  private vertex(ring: Float64Array, k: number, coat: RGB): void {
    const o = k * 6;
    this.point(ring[o], ring[o + 1], ring[o + 2], ring[o + 3], ring[o + 4], ring[o + 5], coat);
  }

  private point(x: number, y: number, z: number, nx: number, ny: number, nz: number, coat: RGB): void {
    if (this.count >= MAX_VERTICES) return;
    if (this.head.on) {
      const p = this.turned;
      p.x = x; p.y = y; p.z = z;
      this.turnHead(p);
      x = p.x; y = p.y; z = p.z;
      // The normal turns with it, about no point.
      const h = this.head;
      const n = this.turnedN;
      const rx = h.rx, rz = h.rz, px = h.px;
      h.rx = 0; h.rz = 0; h.px = 0;
      n.x = nx; n.y = ny; n.z = nz;
      this.turnHead(n);
      h.rx = rx; h.rz = rz; h.px = px;
      nx = n.x; ny = n.y; nz = n.z;
    }
    if (this.shakeK !== null) {
      // The coat twists about her spine; her legs, below her belly, stay planted.
      const hold = clamp((z - (this.shakeZ - 9)) / 7, 0, 1);
      const a = shakeTwist(x, this.shakeK, this.shakeT, this.calmNow < 1) * hold;
      if (a !== 0) {
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const dz = z - this.shakeZ;
        const y2 = y * ca - dz * sa;
        z = this.shakeZ + y * sa + dz * ca;
        y = y2;
        const ny2 = ny * ca - nz * sa;
        nz = ny * sa + nz * ca;
        ny = ny2;
      }
    }
    const d = this.data;
    const at = this.count * DOG_VERTEX;
    const c = this.cos;
    const s = this.sin;
    // Her own axes (forward, left, up) onto the map's (east, south, up).
    d[at] = x * c + y * s;
    d[at + 1] = x * s - y * c;
    d[at + 2] = z + this.lift;
    d[at + 3] = nx * c + ny * s;
    d[at + 4] = nx * s - ny * c;
    d[at + 5] = nz;
    d[at + 6] = coat[0]; d[at + 7] = coat[1]; d[at + 8] = coat[2];
    this.count++;
  }
}
