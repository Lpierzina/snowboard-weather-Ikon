import { describe, expect, it } from 'vitest';
import { CHARACTER_ATLAS } from '../src/game/characters/manifest';
import { directionAngle } from '../src/game/characters/pose';
import { STROKE } from '../src/game/characters/ride-motion';
import { drawRider, riderJoints, type RiderFit, type RiderMotionFit, type RiderPose } from '../src/game/characters/rider-art';

const fit = (motion: Partial<RiderMotionFit> = {}, stance = 1): RiderFit => ({
  scale: 1, skiHalf: 4.6, skiLead: 0, skiFan: 0, stance, pace: 0.5,
  motion: { tuck: 0, side: 1, pitch: 0, gather: 0, press: 0, ...motion },
});

// Heading east: ahead is +x and the rider's right is +y.
const EAST = 0;
const skier = (pose: RiderPose, phase = 0, motion: Partial<RiderMotionFit> = {}, angle = EAST) =>
  riderJoints('lead', 'ski', angle, pose, phase, 0, fit(motion));
const boarder = (pose: RiderPose, phase = 0, motion: Partial<RiderMotionFit> = {}, stance = 1) =>
  riderJoints('lead', 'board', EAST, pose, phase, 0, fit(motion, stance));

/** Everything `drawRider` asks a canvas for, with every point it draws to kept. */
function recorder() {
  const xs: number[] = [];
  const ys: number[] = [];
  const point = (x: number, y: number): void => { xs.push(x); ys.push(y); };
  const c = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, lineJoin: '', lineCap: '',
    save() {}, restore() {}, beginPath() {}, closePath() {}, fill() {}, stroke() {},
    moveTo: point, lineTo: point,
  };
  return { c: c as unknown as CanvasRenderingContext2D, xs, ys };
}

describe('the tuck', () => {
  it('is the ride pose at no depth and folds the rider steadily down from there', () => {
    expect(skier('tuck', 0.3, { tuck: 0 })).toEqual(skier('ride', 0.3));
    expect(boarder('tuck', 0.3, { tuck: 0 })).toEqual(boarder('ride', 0.3));
    for (const joints of [skier, boarder]) {
      let head = joints('tuck', 0, { tuck: 0 }).head.z;
      let hips = joints('tuck', 0, { tuck: 0 }).hips.z;
      for (const tuck of [0.25, 0.5, 0.75, 1]) {
        const now = joints('tuck', 0, { tuck });
        expect(now.head.z).toBeLessThan(head);
        expect(now.hips.z).toBeLessThan(hips);
        head = now.head.z;
        hips = now.hips.z;
      }
      // Seen from behind or from the side, a full tuck is clearly a lower figure: more than a quarter off the top of it.
      expect(head).toBeLessThan(joints('ride').head.z * 0.72);
    }
  });

  it('brings a skier’s hands together ahead of the chest and lays the poles back off the snow', () => {
    const ride = skier('ride');
    const tuck = skier('tuck', 0, { tuck: 1 });
    expect(Math.abs(tuck.hands[0].y - tuck.hands[1].y)).toBeLessThan(Math.abs(ride.hands[0].y - ride.hands[1].y) * 0.6);
    for (let i = 0; i < 2; i++) {
      const hand = tuck.hands[i];
      const tip = tuck.tips[i]!;
      expect(hand.x).toBeGreaterThan(tuck.hips.x);
      // The shaft runs back from the hand, close to level, and its tip is well clear of the snow.
      expect(tip.x).toBeLessThan(hand.x - 15);
      expect(tip.z).toBeGreaterThan(8);
      expect(Math.abs(tip.z - hand.z)).toBeLessThan(4);
    }
  });
});

describe('the pole plant', () => {
  const s = STROKE.ski;
  const mid = (s.down + s.up) / 2;

  it('holds the planted tip on the snow where the stroke says, all the while it is down', () => {
    for (const side of [-1, 1] as const) {
      const planted = side < 0 ? 0 : 1;
      let last = Number.POSITIVE_INFINITY;
      for (let u = s.down; u <= s.up; u += 0.03) {
        const now = skier('push', u, { side });
        const tip = now.tips[planted]!;
        expect(Math.abs(tip.z)).toBeLessThan(1e-9);
        // Outside the ski on its own side, and going back past the boots as the rider is driven forward.
        expect(tip.y * side).toBeGreaterThan(4.6 + 4);
        expect(tip.x).toBeLessThan(last);
        last = tip.x;
        // The other pole is carried.
        expect(now.tips[1 - planted]!.z).toBeGreaterThan(2);
      }
      expect(skier('push', s.down, { side }).tips[planted]!.x).toBeCloseTo(s.from, 6);
      expect(skier('push', s.up, { side }).tips[planted]!.x).toBeCloseTo(s.to, 6);
    }
  });

  it('alternates: the same stroke on the other side is the mirror of it', () => {
    const right = skier('push', mid, { side: 1 });
    const left = skier('push', mid, { side: -1 });
    expect(left.tips[0]!.x).toBeCloseTo(right.tips[1]!.x, 9);
    expect(left.tips[0]!.y).toBeCloseTo(-right.tips[1]!.y, 9);
    expect(left.hands[0].z).toBeCloseTo(right.hands[1].z, 9);
    expect(left.hips.y).toBeCloseTo(-right.hips.y, 9);
    expect(right.hips.y).toBeGreaterThan(0);
  });

  it('reaches, drives the body down over the pole, and comes back up into the ride', () => {
    const reach = skier('push', s.down * 0.5, { side: 1 });
    const drive = skier('push', s.up, { side: 1 });
    const done = skier('push', 1, { side: 1 });
    expect(reach.tips[1]!.z).toBeGreaterThan(0.5);
    expect(drive.chest.z).toBeLessThan(reach.chest.z);
    expect(drive.hands[1].z).toBeLessThan(reach.hands[1].z);
    expect(done.tips[1]!.z).toBeGreaterThan(2);
    // Either end of the stroke is the ride pose, give or take the ride's own small bob, so going in and out never pops.
    const ride = skier('ride', 0.25);
    for (const end of [skier('push', 0, { side: 1 }), done]) {
      expect(Math.abs(end.hips.z - ride.hips.z)).toBeLessThan(1);
      expect(Math.hypot(end.hands[1].x - ride.hands[1].x, end.hands[1].z - ride.hands[1].z)).toBeLessThan(2);
    }
  });

  it('keeps the pole a pole: the arm reaches it and the shaft never stretches', () => {
    for (let u = 0; u <= 1.0001; u += 0.05) {
      const now = skier('push', u, { side: 1 });
      const hand = now.hands[1];
      const tip = now.tips[1]!;
      const shaft = Math.hypot(hand.x - tip.x, hand.y - tip.y, hand.z - tip.z);
      expect(shaft).toBeGreaterThan(14);
      expect(shaft).toBeLessThan(27);
    }
  });
});

describe('the snowboard kick', () => {
  const s = STROKE.board;

  it('takes the back foot off the board and on to the snow beside it, toe side, sweeping back', () => {
    for (const stance of [1, -1]) {
      const ride = boarder('ride', 0, {}, stance);
      // Regular, the right foot is the back foot; goofy, the left.
      const back = stance > 0 ? 1 : 0;
      const front = 1 - back;
      expect(ride.soles[back].x).toBeLessThan(0);
      let last = Number.POSITIVE_INFINITY;
      for (let u = s.down; u <= s.up; u += 0.03) {
        const now = boarder('kick', u, {}, stance);
        const sole = now.soles[back];
        expect(Math.abs(sole.z)).toBeLessThan(1e-9);
        // Clear of the board's own line, on the side the chest faces.
        expect(sole.y * stance).toBeGreaterThan(6);
        expect(sole.x).toBeLessThan(last);
        last = sole.x;
        // The front foot never leaves its binding.
        expect(now.soles[front]).toEqual(ride.soles[front]);
        // The weight is over the front foot while the back one pushes.
        expect(now.hips.x).toBeGreaterThan(ride.hips.x + 2);
      }
    }
  });

  it('starts and ends with both feet on the board, and lifts the foot in between', () => {
    const ride = boarder('ride');
    for (const u of [0, 1]) {
      const now = boarder('kick', u);
      for (let i = 0; i < 2; i++) {
        expect(now.soles[i].x).toBeCloseTo(ride.soles[i].x, 9);
        expect(now.soles[i].y).toBeCloseTo(ride.soles[i].y, 9);
        expect(now.soles[i].z).toBeCloseTo(0, 9);
      }
    }
    expect(boarder('kick', s.down * 0.5).soles[1].z).toBeGreaterThan(0.3);
    expect(boarder('kick', (s.up + 1) / 2).soles[1].z).toBeGreaterThan(0.5);
  });

  it('is not a pole plant: a board has no poles, and skis are never kicked', () => {
    expect(boarder('kick', 0.4).tips).toEqual([null, null]);
    // Asked for the other one's pose, each is simply drawn riding.
    expect(skier('kick', 0.4).soles).toEqual(skier('ride', 0.4).soles);
    expect(boarder('push', 0.4).soles).toEqual(boarder('ride', 0.4).soles);
  });
});

describe('in the air', () => {
  it('draws the knees up under the rider as they gather', () => {
    for (const joints of [skier, boarder]) {
      const out = joints('air', 0, { gather: 0 });
      const up = joints('air', 0, { gather: 1 });
      expect(up.hips.z).toBeLessThan(out.hips.z - 5);
      // The boots stay where the skis or the board are: it is the body that comes down to them.
      expect(up.soles).toEqual(out.soles);
      for (let i = 0; i < 2; i++) expect(up.knees[i].z - up.hips.z).toBeGreaterThan(out.knees[i].z - out.hips.z);
    }
  });

  it('carries a board’s boots with the board: nose foot up and tail foot down, tips up, and the other way dropping', () => {
    const level = boarder('air', 0, { pitch: 0 });
    const up = boarder('air', 0, { pitch: 0.4 });
    const down = boarder('air', 0, { pitch: -0.4 });
    const nose = level.soles[0].x > level.soles[1].x ? 0 : 1;
    const tail = 1 - nose;
    expect(level.soles[nose].z).toBe(0);
    expect(up.soles[nose].z).toBeCloseTo(8 * Math.sin(0.4), 9);
    expect(up.soles[tail].z).toBeCloseTo(-8 * Math.sin(0.4), 9);
    expect(down.soles[nose].z).toBeCloseTo(-up.soles[nose].z, 9);
    // Tipped, the stance is as long as it ever was.
    const span = (j: typeof level): number => Math.hypot(j.soles[0].x - j.soles[1].x, j.soles[0].z - j.soles[1].z);
    expect(span(up)).toBeCloseTo(span(level), 9);
  });

  it('lays the body back along a climbing flight and forward along a dropping one', () => {
    for (const joints of [skier, boarder]) {
      const lean = (pitch: number): number => {
        const j = joints('air', 0, { pitch });
        return j.chest.x - j.hips.x;
      };
      expect(lean(0.5)).toBeLessThan(lean(0) - 2);
      expect(lean(-0.5)).toBeGreaterThan(lean(0) + 2);
    }
  });

  it('opens the arms for balance and carries a skier’s poles clear of the snow', () => {
    for (const pitch of [-0.62, 0, 0.62]) {
      const air = skier('air', 0.3, { pitch, gather: 0.6 });
      const ride = skier('ride', 0.3);
      expect(Math.abs(air.hands[0].y - air.hands[1].y)).toBeGreaterThan(Math.abs(ride.hands[0].y - ride.hands[1].y) + 4);
      for (const tip of air.tips) expect(tip!.z).toBeGreaterThan(6);
    }
  });
});

describe('landing', () => {
  it('folds the legs of anyone riding, as far as the ride says, and nobody standing about', () => {
    for (const joints of [skier, boarder]) {
      const tall = joints('ride', 0, { press: 0 });
      const half = joints('ride', 0, { press: 0.5 });
      const full = joints('ride', 0, { press: 1 });
      expect(half.hips.z).toBeLessThan(tall.hips.z - 2);
      expect(full.hips.z).toBeLessThan(half.hips.z - 2);
      expect(full.head.z).toBeLessThan(tall.head.z - 5);
      expect(full.soles).toEqual(tall.soles);
      // Never further than the legs go: the hips stay above the boots.
      expect(joints('tuck', 0, { tuck: 1, press: 1 }).hips.z).toBeGreaterThan(6);
      expect(joints('stand', 0, { press: 1 })).toEqual(joints('stand', 0, { press: 0 }));
    }
  });
});

describe('painting the new poses', () => {
  const A = CHARACTER_ATLAS;
  const cases: [RiderPose, Partial<RiderMotionFit>][] = [
    ['tuck', { tuck: 0.5 }], ['tuck', { tuck: 1 }], ['tuck', { tuck: 1, press: 1 }],
    ['push', { side: 1 }], ['push', { side: -1 }], ['kick', {}],
    ['air', { pitch: 0.62, gather: 0 }], ['air', { pitch: -0.62, gather: 1 }], ['air', { pitch: 0, gather: 0.5 }],
    ['ride', { press: 1 }], ['carve', { press: 1 }],
  ];

  it('draws every one of them from every direction with finite numbers, inside the rider’s cell of the atlas', () => {
    let drawn = 0;
    for (const gear of ['ski', 'board'] as const) {
      for (const [pose, motion] of cases) {
        for (let dir = 0; dir < A.directions; dir++) {
          for (const phase of [0.1, 0.45, 0.85]) {
            {
              const lean = (dir % 3) - 1;
              const { c, xs, ys } = recorder();
              drawRider(c, 'lead', gear, directionAngle(dir), pose, phase, lean, fit(motion));
              expect(xs.length).toBeGreaterThan(100);
              const label = `${gear} ${pose} ${JSON.stringify(motion)} dir ${dir} phase ${phase} lean ${lean}`;
              let left = 0, right = 0, top = 0, bottom = 0;
              for (let i = 0; i < xs.length; i++) {
                if (!Number.isFinite(xs[i]) || !Number.isFinite(ys[i])) throw new Error(`not a number: ${label}`);
                left = Math.min(left, xs[i]); right = Math.max(right, xs[i]);
                top = Math.min(top, ys[i]); bottom = Math.max(bottom, ys[i]);
              }
              expect(left, label).toBeGreaterThanOrEqual(-A.anchorX);
              expect(right, label).toBeLessThanOrEqual(A.logicalWidth - A.anchorX);
              expect(top, label).toBeGreaterThanOrEqual(-A.anchorY);
              expect(bottom, label).toBeLessThanOrEqual(A.logicalHeight - A.anchorY);
              drawn++;
            }
          }
        }
      }
    }
    expect(drawn).toBe(2 * cases.length * A.directions * 3);
  });

  it('leaves every pose there was exactly as it was drawn before, whatever the ride now reports', () => {
    const old: RiderPose[] = ['stand', 'walk', 'ready', 'regroup', 'assist', 'probe', 'shovel', 'fall', 'recover', 'radio', 'sled', 'inspect', 'seated', 'drive', 'stop'];
    const plain: RiderFit = { scale: 1, skiHalf: 4.6, skiLead: 0, skiFan: 0, stance: 1, pace: 0.5 };
    for (const gear of ['foot', 'ski', 'board'] as const) {
      for (const pose of old) {
        const before = riderJoints('lead', gear, 0.7, pose, 0.3, 0.4, plain);
        expect(riderJoints('lead', gear, 0.7, pose, 0.3, 0.4, fit({ tuck: 1, side: -1, pitch: 0.5, gather: 1, press: 1 })), `${gear} ${pose}`).toEqual(before);
      }
      // And a riding pose with nothing reported is the riding pose there always was.
      for (const pose of ['ride', 'turn', 'carve', 'brake'] as const) {
        expect(riderJoints('lead', gear, 0.7, pose, 0.3, 0.4, fit()), `${gear} ${pose}`).toEqual(riderJoints('lead', gear, 0.7, pose, 0.3, 0.4, plain));
      }
    }
  });
});
