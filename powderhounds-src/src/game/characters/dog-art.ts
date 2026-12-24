export type DogPose =
  | 'stand' | 'sit' | 'walk' | 'trot' | 'run' | 'bound' | 'scan'
  | 'search' | 'investigate' | 'alert' | 'dig' | 'return' | 'rest'
  // Her acting (dog-acting.ts): creeping low and crouched still on a squirrel, nose up into the wind, head cocked
  // to a sound, three more ways of digging, and the shake-off.
  | 'stalk' | 'crouch' | 'wind' | 'listen' | 'dig-both' | 'dig-side' | 'dig-nose' | 'shake';

type V = readonly [x: number, y: number, z: number];
type P = readonly [x: number, y: number];
type Coat = readonly [light: string, mid: string, dark: string];
type Leg = { front: boolean; side: number; hip: V; paw: V; curl: number };
type Gait = { stride: number; lift: number; duty: number; offsets: readonly number[] };

const TAU = Math.PI * 2;
const GROUND = 0.43;
const TAN: Coat = ['#eab16e', '#b96e3e', '#633923'];
const HONEY: Coat = ['#ffe1a1', '#d99956', '#885133'];
const CREAM: Coat = ['#fff2d6', '#e5c193', '#9d7554'];
const SABLE: Coat = ['#686056', '#3b3431', '#251f22'];
const MASK: Coat = ['#776250', '#483831', '#272326'];
const FAR: Coat = ['#be925f', '#895c3e', '#49352e'];
const FAR_PAW: Coat = ['#d5af80', '#a97d54', '#684936'];
// Her snow booties, the orange of her vest: the ones on her far side are in her own shade.
const FAR_BOOT: Coat = ['#cf8a45', '#b25a26', '#73301c'];
const ORANGE: Coat = ['#ffb74f', '#f87424', '#a83519'];
const WEBBING: Coat = ['#65534e', '#373338', '#25202a'];
const INK: Coat = ['#595554', '#2d2728', '#181922'];

// Offsets are hind-left, fore-left, hind-right, fore-right. Walk lands in
// lateral sequence, trot in diagonal pairs; the faster gaits gather in pairs.
const WALK: Gait = { stride: 5.2, lift: 2.6, duty: 0.68, offsets: [0, 0.75, 0.5, 0.25] };
const TROT: Gait = { stride: 8.6, lift: 5.1, duty: 0.53, offsets: [0, 0.5, 0.5, 0] };
const RUN: Gait = { stride: 13.4, lift: 7.7, duty: 0.36, offsets: [0, 0.52, 0.14, 0.65] };
const BOUND: Gait = { stride: 14.6, lift: 9.0, duty: 0.37, offsets: [0, 0.48, 0.07, 0.55] };
const SNIFF: Gait = { stride: 5.8, lift: 2.7, duty: 0.71, offsets: WALK.offsets };
// A creep: short, slow steps, each paw set down before the next comes up.
const CREEP: Gait = { stride: 4.2, lift: 1.5, duty: 0.76, offsets: WALK.offsets };

const clamp = (n: number, a: number, b: number): number => Math.max(a, Math.min(b, n));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const loop = (n: number): number => n - Math.floor(n);
const smooth = (n: number): number => n * n * (3 - 2 * n);
const offset = (v: V, x: number, y: number, z: number): V => [v[0] + x, v[1] + y, v[2] + z];

function blendCoat(far: Coat, near: Coat, light: number): Coat {
  const blend = (i: number): string => {
    const a = Number.parseInt(far[i].slice(1), 16), b = Number.parseInt(near[i].slice(1), 16);
    const chan = (bit: number): number => Math.round(lerp((a >> bit) & 255, (b >> bit) & 255, light));
    return `rgb(${chan(16)},${chan(8)},${chan(0)})`;
  };
  return [blend(0), blend(1), blend(2)];
}

function path(c: CanvasRenderingContext2D, points: readonly P[], curved = false): void {
  c.beginPath();
  if (!curved) {
    c.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) c.lineTo(...points[i]);
  } else {
    const last = points[points.length - 1];
    c.moveTo((last[0] + points[0][0]) / 2, (last[1] + points[0][1]) / 2);
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      c.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
  }
  c.closePath();
}

function gradient(c: CanvasRenderingContext2D, points: readonly P[], colors: Coat): CanvasGradient {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const [x, y] of points) {
    l = Math.min(x, l); r = Math.max(x, r);
    t = Math.min(y, t); b = Math.max(y, b);
  }
  // The key stays upper left on the screen as Moxie turns.
  const ramp = c.createLinearGradient(lerp(l, r, 0.33), t, lerp(l, r, 0.67), Math.max(t + 0.01, b));
  ramp.addColorStop(0, colors[0]);
  ramp.addColorStop(0.52, colors[1]);
  ramp.addColorStop(1, colors[2]);
  return ramp;
}

function hull(points: P[]): P[] {
  const turn = (a: P, b: P, t: P): number =>
    (b[0] - a[0]) * (t[1] - a[1]) - (b[1] - a[1]) * (t[0] - a[0]);
  const edge = (ordered: P[]): P[] => {
    const out: P[] = [];
    for (const p of ordered) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const lower = edge(points);
  return lower.concat(edge(points.reverse()));
}

/** Paint one lit, articulated dog in projected ground space. No ground effects. */
export function drawDog(c: CanvasRenderingContext2D, angle: number, pose: DogPose, phase: number): void {
  const cs = Math.cos(angle), sn = Math.sin(angle);
  const p = loop(phase), a = p * TAU;
  const project = ([x, y, z]: V): P => [x * cs - y * sn, GROUND * (x * sn + y * cs) - z];
  const depth = ([x, y, z]: V): number => x * sn + y * cs + GROUND * z;
  const groundDepth = ([x, y]: V): number => x * sn + y * cs;

  const poly = (vertices: readonly V[], colors: Coat | string, curved = false): void => {
    const points = vertices.map(project);
    path(c, points, curved);
    c.fillStyle = typeof colors === 'string' ? colors : gradient(c, points, colors);
    c.fill();
  };
  const stroke = (vertices: readonly V[], color: string, width: number): void => {
    c.beginPath();
    c.moveTo(...project(vertices[0]));
    for (let i = 1; i < vertices.length; i++) c.lineTo(...project(vertices[i]));
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke();
  };
  // Exact projected ellipsoid: the two matrix rows contain the projected
  // radius vectors. Their covariance gives the screen axes and orientation.
  const oval = (center: V, axes: readonly V[], colors: Coat | string): void => {
    const [x, y] = project(center);
    let xx = 0, yy = 0, xy = 0;
    for (const axis of axes) {
      const [u, v] = project(axis);
      xx += u * u; yy += v * v; xy += u * v;
    }
    const eigen = Math.hypot(xx - yy, 2 * xy);
    const r = Math.sqrt((xx + yy + eigen) / 2);
    const s = Math.sqrt(Math.max(0.001, (xx + yy - eigen) / 2));
    c.beginPath();
    c.ellipse(x, y, r, s, Math.atan2(2 * xy, xx - yy) / 2, 0, TAU);
    c.fillStyle = typeof colors === 'string' ? colors
      : gradient(c, [[x - Math.sqrt(xx), y - Math.sqrt(yy)], [x + Math.sqrt(xx), y + Math.sqrt(yy)]], colors);
    c.fill();
  };
  const ball = (v: V, x: number, y: number, z: number, colors: Coat | string): void =>
    oval(v, [[x, 0, 0], [0, y, 0], [0, 0, z]], colors);

  // A soft tapered contour through the projected joints, with no outline.
  const ribbon = (vertices: readonly V[], widths: readonly number[], colors: Coat): void => {
    const points = vertices.map(project);
    const left: P[] = [], right: P[] = [];
    for (let i = 0; i < points.length; i++) {
      const prev = points[Math.max(0, i - 1)], next = points[Math.min(i + 1, points.length - 1)];
      const dx = next[0] - prev[0], dy = next[1] - prev[1];
      const length = Math.hypot(dx, dy) || 1;
      const u = -dy * widths[i] / length, v = dx * widths[i] / length;
      left.push([points[i][0] + u, points[i][1] + v]);
      right.push([points[i][0] - u, points[i][1] - v]);
    }
    const contour = left.concat(right.reverse());
    path(c, contour, true);
    c.fillStyle = gradient(c, contour, colors);
    c.fill();
  };

  const sit = pose === 'sit', rest = pose === 'rest';
  const digBoth = pose === 'dig-both', digSide = pose === 'dig-side', digNose = pose === 'dig-nose';
  const dig = pose === 'dig' || digBoth || digSide || digNose;
  const alert = pose === 'alert', searching = pose === 'search', investigate = pose === 'investigate';
  const stalk = pose === 'stalk', crouch = pose === 'crouch', creeping = stalk || crouch;
  const wind = pose === 'wind', listen = pose === 'listen', shake = pose === 'shake';
  const flight = pose === 'run' || pose === 'bound';
  const gait = pose === 'walk' ? WALK : pose === 'trot' || pose === 'return' ? TROT
    : pose === 'run' ? RUN : pose === 'bound' ? BOUND : searching ? SNIFF : stalk ? CREEP : null;
  const breath = Math.sin(a) * 0.34;
  const bounce = flight ? 1.0 + 1.65 * Math.cos(a - 0.7)
    : creeping ? breath * 0.4 : gait ? Math.cos(a * 2 - 0.5) * (gait === TROT ? 0.85 : 0.42) : breath;
  const rock = flight ? Math.sin(a + 0.45) * 2.7 : creeping ? 0 : gait ? Math.sin(a) * 0.65 : 0;
  // A shake-off is a twist that runs from her head down to her tail: her chest goes one way as her hips go the other.
  const twist = shake ? Math.sin(a * 4) * Math.sin(p * Math.PI) : 0;
  const bodyX = sit ? -1.6 : rest ? -1.1 : dig ? 0.9 : creeping ? 0.6 : 0;
  const hipZ = (sit ? 9.3 : rest ? 7.3 : digBoth ? 16.8 : digNose ? 14.6 : dig ? 15.5 : creeping ? 12.4 : 17.8) + bounce - rock * 0.65
    // Crouched still, her hindquarters wriggle as she gathers to spring.
    + (crouch ? Math.max(0, Math.sin(a * 3)) * 0.6 : 0);
  const chestZ = (sit ? 20.2 : rest ? 8.3 : digBoth ? 13.9 : digNose ? 12.6 : dig ? 15.1 : creeping ? 13.2 : wind ? 21.2 : searching ? 18.1 : 19.9) + bounce + rock * 0.65;
  const bodyY = gait && !creeping ? 0.45 * Math.sin(a) : shake ? twist * 1.4 : crouch ? Math.sin(a * 3) * 0.35 : 0;

  const feet: Leg[] = [];
  for (const side of [-1, 1]) {
    for (const front of [false, true]) {
      const hip: V = [bodyX + (front ? 9.2 : -10.6), bodyY + side * (front ? 3.75 : 3.78), front ? chestZ : hipZ];
      let x = front ? 10.1 : -10.3, y = side * 4.25, z = 0, curl = 0;
      if (gait) {
        const beat = loop(p + gait.offsets[(side > 0 ? 2 : 0) + (front ? 1 : 0)]);
        if (beat < gait.duty) {
          x += gait.stride * (0.5 - beat / gait.duty);
        } else {
          const swing = (beat - gait.duty) / (1 - gait.duty);
          x += gait.stride * (smooth(swing) - 0.5);
          const lift = Math.sin(swing * Math.PI);
          z = gait.lift * lift;
          curl = lift;
        }
      } else if (sit) {
        x += front ? 0.1 : 2.1; y *= front ? 0.85 : 1.27;
      } else if (rest) {
        x += front ? 6.8 : 2.9; y *= front ? 1.13 : 1.36;
      } else if (digNose && front) {
        // Nose in the snow: forepaws planted wide either side of the hole, a scrape now and then.
        const scrape = Math.max(0, Math.sin(a + (side > 0 ? 0 : Math.PI)));
        x += 4.6 + 1.4 * scrape; z = scrape * scrape * 1.8; y *= 1.32; curl = z / 3;
      } else if (dig && front) {
        // Both forepaws together for a scoop; from the side of the hole the near paw reaches across it.
        const beat = loop(p + (digBoth ? 0 : side > 0 ? 0.5 : 0));
        const reach = beat < 0.54;
        const travel = reach ? smooth(beat / 0.54) : 1 - (beat - 0.54) / 0.46;
        const strong = digSide ? (side > 0 ? 1.15 : 0.7) : digBoth ? 1.1 : 1;
        x += -1.5 + travel * 12.5 * strong;
        z = reach ? Math.sin(beat / 0.54 * Math.PI) * 5.4 * strong : 0;
        y *= digSide ? (side > 0 ? 0.7 : 1.3) : digBoth ? 0.9 : 1.13; curl = z / 5.4;
        if (digSide) y += 2.2 * travel;
      } else if (creeping && !gait) {
        // Crouched: elbows out, hind feet drawn up under her ready to go.
        x += front ? 1.8 : 3.0; y *= front ? 1.18 : 1.1;
      } else if (shake) {
        // Braced wide against the twist.
        x += front ? 0.8 : -0.8; y *= 1.3;
      } else if (dig || alert) {
        x += front ? 2.6 : -2.6; y *= 1.16;
      } else if (investigate && front && side === 1) {
        const sniff = Math.max(0, Math.sin(a));
        x += 2.0 * sniff; z = 3.7 * sniff; curl = sniff * 0.68;
      }
      feet.push({ front, side, hip, paw: [x, y, z], curl });
    }
  }
  feet.sort((one, two) => depth(one.paw) - depth(two.paw));

  const paintLeg = ({ front, side, hip, paw, curl }: Leg): void => {
    const [x, y, z] = paw;
    const light = smooth(clamp(0.5 + groundDepth(hip) / 18, 0, 1));
    const wrist: V = [x - (front ? 0.85 : 2.35) - curl * 1.25, y, z + (front ? 3.6 : 5.7)];
    const joint: V = [
      lerp(hip[0], wrist[0], front ? 0.40 : 0.51) + (front ? -2.05 : 4.65) - curl * (front ? 1.2 : 0.2),
      lerp(hip[1], y, 0.63) + side * (sit || rest ? 0.45 : 0.18),
      lerp(hip[2], wrist[2], front ? 0.56 : 0.54),
    ];
    const toe: V = [x + 0.95 - curl * 0.9, y, z + 1.35];
    const mid: V = [lerp(joint[0], wrist[0], 0.56), lerp(joint[1], wrist[1], 0.58), lerp(joint[2], wrist[2], 0.56)];
    ribbon([hip, joint, mid, wrist, toe], [front ? 2.85 : 4.3, front ? 2.2 : 3.0, 1.55, 1.05, 0.7], blendCoat(FAR, TAN, light));
    ribbon([mid, wrist, toe], [1.32, 1.1, 0.8], blendCoat(FAR_PAW, HONEY, light));
    // A snow bootie on every paw, for the ice and the cold: orange, cinched above the paw with a dark strap.
    const boot = blendCoat(FAR_BOOT, ORANGE, light);
    const cuff: V = [lerp(wrist[0], mid[0], 0.42), lerp(wrist[1], mid[1], 0.42), lerp(wrist[2], mid[2], 0.42)];
    ribbon([cuff, wrist, toe], [1.5, 1.42, 1.1], boot);
    ball(toe, front ? 2.2 : 2.0, 1.56, 1.45, boot);
    ball(cuff, 1.62, 1.62, 0.6, blendCoat(INK, WEBBING, light));
    if (light > 0) {
      c.save();
      c.globalAlpha *= light;
      stroke([offset(joint, front ? -0.5 : 0.3, side * 1.1, 1.2), offset(mid, -0.2, side * 0.8, 0)], '#ffdb9a72', 0.58);
      stroke([offset(toe, 1.15, -0.45, 0.57), offset(toe, 1.54, -0.45, 0.02)], '#8f3a1588', 0.52);
      stroke([offset(toe, 1.15, 0.4, 0.57), offset(toe, 1.54, 0.4, 0.02)], '#8f3a1588', 0.52);
      c.restore();
    }
  };

  const tailRoot: V = [bodyX - 13.25, bodyY, hipZ + 3.1];
  const wag = shake ? Math.sin(a * 4 - 2.2) * 7.5 * Math.sin(p * Math.PI)
    : creeping ? Math.sin(a * 3) * 0.6 : Math.sin(a + 0.95) * (alert || pose === 'return' ? 5.6 : searching ? 3.3 : digBoth ? 4.2 : 2.25);
  const tailUp = alert ? 14.5 : flight ? 6.7 : sit ? -3.1 : dig ? 8.1 : rest ? -3.1 : creeping ? -1.8 : wind ? 3.2 : listen ? 2.4 : -0.2;
  const tail: V[] = [
    tailRoot, offset(tailRoot, -3.2, wag * 0.17, 0.4 + tailUp * 0.23),
    offset(tailRoot, -7.0, wag * 0.52, -1.5 + tailUp * 0.53),
    offset(tailRoot, -10.9, wag * 0.85, -3.15 + tailUp * 0.84),
    offset(tailRoot, alert ? -11.8 : creeping ? -16.4 : -15.1, wag, -2.6 + tailUp + (creeping ? 0 : Math.sin(a + 0.3))),
  ];
  const paintTail = (): void => {
    ribbon(tail, [1.5, 2.65, 2.76, 2.0, 0.1], SABLE);
    const fringe = tail.map((v, i) => offset(v, 0, 0, i === 4 ? -0.15 : -1.05));
    ribbon(fringe.slice(1), [1.38, 1.65, 1.15, 0.06], ['#b98859', '#8e6448', '#534036']);
    stroke([offset(tail[1], 0, 0, 1.2), offset(tail[2], 0, 0, 1.22), offset(tail[3], 0, 0, 0.8)], '#eed1a660', 0.65);
  };

  const noseDown = searching || investigate || dig;
  const headCenter: V = [
    bodyX + (sit ? 13.1 : rest ? 15.9 : digNose ? 21.6 + Math.sin(a) * 0.9 : noseDown ? 20.2 : creeping ? 19.4 : 16.8) + (investigate ? Math.sin(a) * 0.65 : 0),
    bodyY + (shake ? -twist * 2.4 : 0),
    digNose ? 7.2 + Math.max(0, Math.sin(a)) * 1.4
      : noseDown ? (dig ? 10.75 : 12.4) + Math.cos(a * 2) * 0.84 : rest ? 10.8 + breath
      : creeping ? chestZ + 2.0
      : chestZ + (alert ? 9.0 + 1.1 * Math.sin(a) : wind ? 10.6 : listen ? 8.6 : sit ? 9.6 : 6.8 - Number(flight) * 2.9),
  ];
  // Nose up into the wind, quivering as she reads it; level and out in front, creeping; level, listening.
  const pitch = digNose ? -0.92 + 0.06 * Math.sin(a * 2) : noseDown ? -0.67 + 0.08 * Math.sin(a * 2) : alert ? 0.35 + 0.14 * Math.sin(a)
    : wind ? 0.5 + 0.05 * Math.sin(a * 6) : creeping ? -0.06 : listen ? 0.08
    : rest ? -0.18 : (flight ? -0.12 + Math.sin(a) * 0.1 : 0.03);
  const yaw = pose === 'scan' ? Math.sin(a) * 0.57
    : searching ? Math.sin(a) * 0.27 : investigate ? Math.cos(a) * 0.24
      : wind ? Math.sin(a) * 0.3 : shake ? -twist * 0.5 : digSide ? 0.42
      : pose === 'return' ? Math.sin(a) * 0.095 : 0;
  // Her head tipped to one side listening, then over to the other; shaken side to side in a shake-off.
  const roll = listen ? (Math.sin(a) > 0 ? 0.36 : -0.36) * Math.min(1, Math.abs(Math.sin(a)) * 3) : shake ? -twist * 0.45 : 0;
  const pc = Math.cos(pitch), ps = Math.sin(pitch), yc = Math.cos(yaw), ys = Math.sin(yaw), rc = Math.cos(roll), rs = Math.sin(roll);
  const turnHead = ([x0, y0, z0]: V): V => {
    // Rolled about her muzzle, then tipped, then turned.
    const y = y0 * rc - z0 * rs, z = y0 * rs + z0 * rc, x = x0;
    const f = pc * x - ps * z;
    return [f * yc - y * ys, f * ys + y * yc, ps * x + pc * z];
  };
  const head = (x: number, y: number, z: number): V => {
    const [u, v, w] = turnHead([x, y, z]);
    return offset(headCenter, u, v, w);
  };
  const faceOval = (x: number, y: number, z: number, rx: number, ry: number, rz: number, colors: Coat | string): void =>
    oval(head(x, y, z), [turnHead([rx, 0, 0]), turnHead([0, ry, 0]), turnHead([0, 0, rz])], colors);
  const face = (points: readonly V[], color: Coat | string, curved = false): void =>
    poly(points.map(([x, y, z]) => head(x, y, z)), color, curved);

  const paintHead = (): void => {
    const neckRoot: V = [bodyX + 8.0, bodyY, chestZ + (sit ? 1.7 : 0.6)];
    const neckEnd = head(-2.2, 0, -0.9);
    const neck: V[] = [
      offset(neckRoot, -2.3, 0, -0.65), neckRoot,
      [lerp(neckRoot[0], neckEnd[0], 0.51), lerp(neckRoot[1], neckEnd[1], 0.54), lerp(neckRoot[2], neckEnd[2], 0.48)],
      neckEnd, head(1.0, 0, -0.3),
    ];
    ribbon(neck, [3.8, 6.4, 5.95, 4.0, 2.3], TAN);
    // Cream bib and the torn edge of the neck ruff.
    const viewSide = Math.tanh(Math.cos(angle + yaw) * 5);
    const bib = [
      offset(neckRoot, 1.9, 3.8 * viewSide, -5.8), offset(neckRoot, 6.0, 2.9 * viewSide, -4.4),
      head(-1.3, 3.7 * viewSide, -4.35), head(1.8, 2.65 * viewSide, -3.2),
      head(-0.2, 3.4 * viewSide, -1.9), offset(neckRoot, 2.3, 4.3 * viewSide, 0.7),
      offset(neckRoot, 3.7, 4.3 * viewSide, -2.15), offset(neckRoot, 0.7, 4.0 * viewSide, -1.8),
    ] as const;
    poly(bib, CREAM);
    stroke([offset(neckRoot, -0.5, 4.1 * viewSide, 1.3), offset(neckRoot, 1.6, 4.2 * viewSide, 2.2),
      head(-3.2, 3.8 * viewSide, 0.45)], '#e6a764a4', 0.75);

    const ears = [-1, 1].sort((l, r) => depth(head(-0.5, l * 3, 4)) - depth(head(-0.5, r * 3, 4)));
    const ear = (side: number): void => {
      const flick = shake ? Math.sin(a * 4 + side * 2.2) * 2.1 * Math.sin(p * Math.PI)
        : listen || creeping ? side * 0.25 : (pose === 'scan' || noseDown ? Math.sin(a * 2 + side * 1.6) : Math.sin(a + side)) * 0.43;
      // Pricked forward and up to listen and to creep; flat back when she is low and stalking close.
      const topX = -2.5 - Number(flight) * 1.3 + flick + (listen ? 0.9 : 0) - (stalk ? 0.7 : 0);
      const topZ = 11.6 - Number(flight) * 1.4 - Number(rest) * 1.1 + Number(alert) * 0.7 + (listen || wind ? 0.9 : 0) - (stalk ? 0.6 : 0);
      face([[-4.3, side * 1.8, 2.4], [-4.25, side * 3.0, 6.6], [topX, side * 4.0, topZ],
        [1.1, side * 3.9, 6.3], [1.55, side * 3.3, 2.7]], SABLE);
      const inner = Math.sin(angle + yaw) * 0.6 + side * Math.cos(angle + yaw) * 0.38;
      if (inner > -0.16) {
        face([[-3.4, side * 2.35, 3.3], [topX + 0.15, side * 3.9, topZ - 1.45],
          [0.23, side * 3.72, 5.8], [0.36, side * 3.08, 3.6]], ['#dfa377', '#ac7158', '#60413d']);
      }
    };
    const faceFront = Math.sin(angle + yaw);
    const mouth = alert ? 1.9 + 1.6 * Math.max(0, Math.sin(a)) : flight ? 1.35 : shake ? 0.7
      : pose === 'return' || pose === 'trot' ? 0.65 + 0.44 * Math.sin(a) : 0.12;
    // The lower jaw is its own hinge, under the black muzzle and nose.
    const paintMuzzle = (): void => {
      faceOval(4.6, 0, -2.45 - mouth * 0.43, 4.8, 2.25, 1.05, CREAM);
      faceOval(4.9, 0, -2.1 - mouth * 0.42, 4.15, 2.32, 0.28 + mouth * 0.43, INK);
      if (mouth > 1.15) {
        faceOval(6.6, 0, -2.55 - mouth * 0.62, 1.94, 1.26, Math.min(0.56, (mouth - 1.15) * 0.5),
          ['#efaa9c', '#ce756e', '#893f42']);
      }
      faceOval(5.43, 0, -0.95, 5.0, 2.48, 2.07, MASK);
      faceOval(9.42, 0, -0.45, 1.51, 2.04, 1.37, INK);
      stroke([head(9.34, -0.78, 0.48), head(10.08, 0.45, 0.43)], '#d8d1c28c', 0.63);
    };
    const muzzleNear = depth(head(5.43, 0, -0.95)) > depth(head(0, 0, -0.75));
    ear(ears[0]);
    if (!muzzleNear) paintMuzzle();
    faceOval(-0.05, 0, 0.15, 5.3, 4.34, 4.97, HONEY);
    ear(ears[1]);
    if (muzzleNear) paintMuzzle();
    for (const side of ears) {
      const visible = side * Math.cos(angle + yaw) * 0.80 + faceFront * 0.53;
      if (visible <= -0.12) continue;
      face([[-3.75, side * 2.85, -0.8], [-1.6, side * 4.15, -0.14],
        [1.55, side * 3.95, -0.55], [5.0, side * 2.27, -1.48],
        [1.8, side * 3.20, -3.55], [-0.5, side * 3.68, -3.55]], CREAM, true);
      face([[-2.65, side * 3.1, 3.13], [0.3, side * 3.28, 4.1],
        [3.95, side * 2.85, 1.85], [4.62, side * 2.65, -0.5],
        [2, side * 3.95, -0.55], [0, side * 4.2, 0.58]], MASK, true);
      if (visible > 0.06) {
        faceOval(1.86, side * 3.83, 1.19, 1.15, 0.4, 0.64, '#262027');
        faceOval(2.07, side * 4.02, 1.20, 0.56, 0.22, 0.4, '#7a4a22');
        faceOval(2.23, side * 4.12, 1.36, 0.25, 0.15, 0.22, '#fff0d4');
        stroke([head(0.6, side * 3.87, 2.08), head(1.64, side * 3.81, 2.28), head(2.66, side * 3.6, 2.0)],
          '#ecb575b5', 0.65);
      }
    }
  };

  // Ring loft for the ribs and pelvis. Back, saddle and harness are painted
  // in the same surface coordinates, so the markings stay wrapped in turns.
  const rings = [
    [-15.5, 0.28, 0.45], [-14.1, 2.9, 3.9], [-10.4, 4.7, 5.7], [-5.5, 4.1, 4.9],
    [0, 4.65, 5.4], [6.4, 5.65, 6.78], [10.5, 5.16, 6.22], [13.7, 3.25, 4.72], [15.1, 0.3, 0.5],
  ] as const;
  const surface = (x: number, theta: number): V => {
    let i = 0;
    while (i < rings.length - 2 && rings[i + 1][0] < x) i++;
    const [x0, w0, h0] = rings[i], [x1, w1, h1] = rings[i + 1];
    const t = clamp((x - x0) / (x1 - x0), 0, 1);
    const z = lerp(hipZ, chestZ, clamp((x + 10.5) / 19.7, 0, 1));
    return [bodyX + x, bodyY + Math.sin(theta) * lerp(w0, w1, t), z + Math.cos(theta) * lerp(h0, h1, t)];
  };
  const points: P[] = [];
  for (const [x] of rings) {
    for (let i = 0; i < 16; i++) points.push(project(surface(x, i * TAU / 16)));
  }
  const silhouette = hull(points);
  const viewTheta = Math.atan2(cs, GROUND * 0.83);
  const low = viewTheta - Math.PI / 2, high = viewTheta + Math.PI / 2;

  const patch = (uv: readonly P[], color: Coat | string, curved = false): void => {
    // Clip to the visible half of the rings before projecting onto Canvas.
    let rim: P[] = [...uv];
    for (const [bound, sign] of [[low, 1], [high, -1]]) {
      const visible: P[] = [];
      for (let i = 0; i < rim.length; i++) {
        const v = rim[i], w = rim[(i + 1) % rim.length];
        const dv = (v[1] - bound) * sign, dw = (w[1] - bound) * sign;
        if (dv >= 0) visible.push(v);
        if ((dv >= 0) !== (dw >= 0)) visible.push([lerp(v[0], w[0], dv / (dv - dw)), bound]);
      }
      rim = visible;
    }
    if (rim.length < 3) return;
    const vertices: V[] = [];
    for (let i = 0; i < rim.length; i++) {
      const v = rim[i], w = rim[(i + 1) % rim.length];
      const count = Math.ceil(Math.max(1, Math.abs(w[0] - v[0]) / 3.3, Math.abs(w[1] - v[1]) / 0.27));
      for (let n = 0; n < count; n++) vertices.push(surface(lerp(v[0], w[0], n / count), lerp(v[1], w[1], n / count)));
    }
    poly(vertices, color, curved);
  };
  const band = (x0: number, x1: number, t0: number, t1: number, color: Coat | string): void =>
    patch([[x0, t0], [x1, t0], [x1, t1], [x0, t1]], color);

  const paintBody = (): void => {
    path(c, silhouette, true);
    c.fillStyle = gradient(c, silhouette, TAN);
    c.fill();
    c.save();
    c.clip();
    patch([[-15.3, 0], [-13, -1.18], [-10.9, -1.57], [-7.2, -1.28], [-3.1, -1.53], [1, -1.41],
      [7, -1.08], [11.8, -0.74], [13.25, 0.14], [10.6, 0.94], [6.3, 1.49],
      [2.4, 1.51], [-1.0, 1.92], [-4.5, 1.83], [-6.9, 1.43], [-10.1, 1.61], [-13.4, 1.14]], SABLE, true);
    for (const side of [-1, 1]) {
      patch([[-14.6, side * 1.95], [-10.1, side * 2.10], [-7.35, side * 2.42],
        [-10.8, side * 2.65], [-14.3, side * 2.67]], HONEY, true);
      patch([[-12.75, side * 0.57], [-7, side * 0.50], [-5.7, side * 0.61],
        [-10.8, side * 0.77]], '#e4b47c47', true);
      patch([[-13.0, side * 1.08], [-9.1, side * 1.18], [-7.8, side * 1.28],
        [-11.4, side * 1.28]], '#dfc0a147', true);
    }
    c.restore();
  };
  const paintHarness = (): void => {
    c.save();
    path(c, silhouette, true);
    c.clip();
    patch([[-3.9, -2.38], [5.72, -2.40], [10.9, -1.51], [11.3, -0.3],
      [10.9, 1.51], [5.72, 2.40], [-3.9, 2.38], [-5.1, 1.63], [-4.4, 0], [-5.1, -1.63]], WEBBING);
    patch([[-3.6, -2.22], [5.56, -2.26], [10.54, -1.46], [10.9, 0],
      [10.54, 1.46], [5.56, 2.26], [-3.6, 2.22], [-4.66, 1.6], [-3.97, 0], [-4.66, -1.6]], ORANGE);
    // Reflective trim round the back and front edges of the vest.
    band(-4.15, -2.99, -2.14, 2.14, '#e6edf1c8');
    band(9.75, 10.35, -1.5, 1.5, '#e6edf1c8');
    band(7.5, 9.08, -2.2, 2.2, WEBBING);
    band(7.63, 7.91, -2.0, 2.0, '#f3bb7bad');
    band(-2.1, 5.0, -0.33, 0.33, '#ffc364');
    // The panel on each flank, the white patch on it with a rescue dog's red cross, a reflective stripe along its
    // foot, and the buckle and slider on the strap.
    for (const side of [-1, 1]) {
      band(-2.5, 4.65, side * 1.13, side * 2.10, '#ab431c9e');
      band(-2.2, 4.3, side * 1.18, side * 2.04, '#d55725');
      band(-2.2, 4.3, side * 1.94, side * 2.04, '#e6edf1');
      band(-0.45, 2.45, side * 1.28, side * 1.9, '#f4f1ea');
      band(0.6, 1.4, side * 1.36, side * 1.82, '#d4312c');
      band(-0.05, 2.05, side * 1.53, side * 1.65, '#d4312c');
      band(7.22, 9.35, side * 1.55, side * 1.91, '#332d31');
      band(7.52, 9.09, side * 1.58, side * 1.69, '#b6b9b5');
    }
    c.restore();
    const handleZ = surface(1.7, 0)[2];
    stroke([[bodyX - 0.8, bodyY, handleZ - 0.2], [bodyX + 0.15, bodyY, handleZ + 1.5],
      [bodyX + 3.55, bodyY, handleZ + 1.8], [bodyX + 4.7, bodyY, handleZ + 0.45]], '#474044', 1.55);
    // The padded grip where a hand takes it.
    stroke([[bodyX + 0.55, bodyY, handleZ + 1.62], [bodyX + 3.1, bodyY, handleZ + 1.86]], '#1c181d', 2.1);
    stroke([[bodyX + 0.25, bodyY, handleZ + 1.65], [bodyX + 3.35, bodyY, handleZ + 1.95]], '#c79664', 0.54);
  };

  c.save();
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const tailNear = groundDepth(tail[2]) > 0;
  const headNear = groundDepth(headCenter) > -2.5;
  for (const leg of feet) if (groundDepth(leg.hip) <= 0) paintLeg(leg);
  if (!tailNear) paintTail();
  if (!headNear) paintHead();
  paintBody();
  for (const leg of feet) if (groundDepth(leg.hip) > 0) paintLeg(leg);
  paintHarness();
  if (tailNear) paintTail();
  if (headNear) paintHead();
  if (shake) paintFlecks();
  else if (dig) paintThrown();
  c.restore();

  /** Snow coming off her coat in a shake-off: flecks thrown out sideways from her back, most at the height of it. */
  function paintFlecks(): void {
    const swell = Math.sin(p * Math.PI);
    c.fillStyle = '#f4f8ff';
    for (let i = 0; i < 14; i++) {
      const along = -13 + (i % 7) * 4.2;
      const side = i < 7 ? 1 : -1;
      const out = 6 + ((i * 37) % 11) * (0.4 + 0.9 * swell) + twist * side * 3;
      const up = 18 + ((i * 53) % 7) + swell * 4;
      const [x, y] = project([bodyX + along, bodyY + side * out, up + Math.sin(a * 2 + i) * 1.5]);
      c.globalAlpha = 0.85 * swell;
      c.beginPath();
      c.arc(x, y, 0.75 + ((i * 13) % 5) * 0.18, 0, TAU);
      c.fill();
    }
    c.globalAlpha = 1;
  }

  /** What her paws rake out: clods flung back between her hind legs, or off to the side when she digs from the side. */
  function paintThrown(): void {
    c.fillStyle = '#eef4fb';
    for (let i = 0; i < 6; i++) {
      const k = loop(p * 2 + i / 6);
      const back = digNose ? 4 + k * 6 : digSide ? -4 - k * 6 : -14 - k * 10;
      const out = digSide ? 6 + k * 10 : (i % 2 ? 1 : -1) * (1 + k * 3);
      const [x, y] = project([bodyX + back, bodyY + out, 2 + Math.sin(k * Math.PI) * (digBoth ? 10 : 7)]);
      c.globalAlpha = 0.9 * (1 - k);
      c.beginPath();
      c.arc(x, y, 0.9 + (i % 3) * 0.3, 0, TAU);
      c.fill();
    }
    c.globalAlpha = 1;
  }
}

/** Three-quarter view for UI crops, at the same scale and paw anchor. */
export function drawDogPortrait(c: CanvasRenderingContext2D): void {
  drawDog(c, 0.62, 'stand', 0);
}
