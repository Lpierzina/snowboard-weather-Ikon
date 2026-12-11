import { describe, expect, it } from 'vitest';
import { CHAIR_ART, CHAIR_SEAT, chairPlace, chairWidth, gearPlace, pelvisPlace, seatAcross } from '../src/game/chair-seat';
import { DOG_VERTEX, DogMesh } from '../src/game/chase/dog';
import { ChaseRig, DOG_BOUND, LEAD_BOUND, type RigInput } from '../src/game/chase/rig';
import { FIGURE, figureSize } from '../src/game/figure-scale';

const view = {
  dt: 1 / 60, width: 1280, height: 800, clear: { l: 180, r: 1110, t: 85, b: 708 },
  pos: { x: 0, y: 0 }, heading: 0, speed: 0, jump: 0,
  orbit: 0, distance: undefined, reduced: false, swoop: 1,
  field: { x: 0, y: 0, zoom: 1 },
  lead: { pitch: 0, bank: 0, groupRoom: 0, groupSide: 0, direct: true },
} satisfies RigInput;
const hill = (x: number, y: number): number => 400 - x * 0.18 + 6 * Math.sin(y / 70);

/** Where on the screen, in pixels from the top, the middle of a subject of `height` at `pos`, `jump` off the snow, is drawn. */
function drawnAt(input: RigInput, height: number, frames = 240): number {
  const rig = new ChaseRig(hill);
  for (let i = 0; i < frames; i++) rig.step(input);
  const { x, y } = input.pos;
  return rig.project(x, y, hill(x, y) + input.jump + height / 2).y;
}

/** How tall, in screen pixels, a subject of `height` world units at `pos`, `jump` off the snow, is drawn once the camera has settled. */
function drawnHeight(input: RigInput, height: number, frames = 240): number {
  const rig = new ChaseRig(hill);
  for (let i = 0; i < frames; i++) rig.step(input);
  const { x, y } = input.pos;
  const ground = hill(x, y);
  return rig.project(x, y, ground + input.jump).y - rig.project(x, y, ground + input.jump + height).y;
}

describe('people against the mountain', () => {
  it('draws people smaller in the follow camera, a little smaller on the field view up close, and full size on the map', () => {
    expect(figureSize(true)).toBe(FIGURE.follow);
    expect(FIGURE.follow).toBeGreaterThanOrEqual(0.55);
    expect(FIGURE.follow).toBeLessThanOrEqual(0.65);
    expect(figureSize(false, 1)).toBe(FIGURE.field);
    expect(FIGURE.field).toBeGreaterThan(0.8);
    // Pulled back far enough that figures are growing to stay readable, they are as big as they ever were.
    expect(figureSize(false, FIGURE.fieldFull[1])).toBe(1);
    expect(figureSize(false, 3.6)).toBe(1);
    let last = 0;
    for (let k = 1; k <= 3.6; k += 0.1) {
      const size = figureSize(false, k);
      expect(size).toBeGreaterThanOrEqual(last);
      last = size;
    }
  });

  it('grows the follow camera’s trees modestly', () => {
    expect(FIGURE.trees).toBeGreaterThan(1);
    expect(FIGURE.trees).toBeLessThanOrEqual(1.25);
  });
});

describe('the follow camera with smaller people', () => {
  for (const [what, extra] of [
    ['a rider standing', { speed: 0 }],
    ['a rider at speed', { speed: 140, lead: { ...view.lead, ride: { travel: 0, tuck: 0, compression: 0 } } }],
    ['a rider in the air', { speed: 120, jump: 24, lead: { ...view.lead, ride: { travel: 0, tuck: 0, compression: 0 } } }],
    ['a rider on a chair', { speed: 200, jump: 70 }],
  ] as const) {
    it(`stands in by as much, so ${what} fills the same share of the picture`, () => {
      const input = { ...view, ...extra } as RigInput;
      const full = drawnHeight(input, LEAD_BOUND.height);
      const small = drawnHeight({ ...input, figure: FIGURE.follow }, LEAD_BOUND.height * FIGURE.follow);
      expect(small / full).toBeGreaterThan(0.88);
      expect(small / full).toBeLessThan(1.12);
    });

    it(`keeps ${what} in the same place in the picture`, () => {
      const input = { ...view, ...extra } as RigInput;
      const full = drawnAt(input, LEAD_BOUND.height);
      const small = drawnAt({ ...input, figure: FIGURE.follow }, LEAD_BOUND.height * FIGURE.follow);
      expect(Math.abs(small - full)).toBeLessThan(view.height * 0.05);
      expect(small).toBeGreaterThan(view.clear.t);
      expect(small).toBeLessThan(view.clear.b);
    });
  }

  it('frames Moxie the same way', () => {
    const input = { ...view, lead: undefined, distance: 34, speed: 60 } as RigInput;
    const full = drawnHeight(input, DOG_BOUND.height);
    const small = drawnHeight({ ...input, figure: FIGURE.follow }, DOG_BOUND.height * FIGURE.follow);
    expect(small / full).toBeGreaterThan(0.88);
    expect(small / full).toBeLessThan(1.12);
  });

  it('shows more of the mountain round a smaller rider: the camera is nearer and the same snow is drawn bigger', () => {
    const full = new ChaseRig(hill);
    const small = new ChaseRig(hill);
    for (let i = 0; i < 240; i++) {
      full.step(view);
      small.step({ ...view, figure: FIGURE.follow });
    }
    expect(small.boom).toBeLessThan(full.boom * 0.75);
    // A tree's height of snow 300 units ahead is drawn taller, against a rider who is drawn the same.
    const tall = (rig: ChaseRig): number => rig.project(300, 0, hill(300, 0)).y - rig.project(300, 0, hill(300, 0) + 120).y;
    expect(tall(small)).toBeGreaterThan(tall(full));
  });

  it('leaves the framing of a machine alone: aboard the snowmobile the figure share changes nothing', () => {
    const a = new ChaseRig(hill);
    const b = new ChaseRig(hill);
    for (let i = 0; i < 120; i++) {
      const input = { ...view, pos: { x: i * 3, y: i }, heading: 0.4, speed: 150, lead: { ...view.lead, vehicle: 1 } };
      a.step(input);
      b.step({ ...input, figure: FIGURE.follow });
    }
    expect([...b.eye, b.pitch, b.boom]).toEqual([...a.eye, a.pitch, a.boom]);
  });

  it('frames exactly as before when no figure share is given', () => {
    const a = new ChaseRig(hill);
    const b = new ChaseRig(hill);
    for (let i = 0; i < 120; i++) {
      a.step({ ...view, speed: 90, pos: { x: i * 2, y: 0 } });
      b.step({ ...view, speed: 90, pos: { x: i * 2, y: 0 }, figure: 1 });
    }
    expect([...b.eye, ...b.focus, b.boom]).toEqual([...a.eye, ...a.focus, a.boom]);
  });
});

describe('Moxie drawn smaller', () => {
  const build = (scale: number | undefined, jump: number): DogMesh => {
    const mesh = new DogMesh();
    for (let k = 0; k < 3; k++) {
      mesh.build({ gait: 'run', phase: 0.3, speed: 90, jump, rise: 0, time: 4 + k, heading: 0.7, reduced: false, ground: () => 0, scale });
    }
    return mesh;
  };

  for (const jump of [0, 6]) {
    it(`is the same dog at ${FIGURE.follow} of her size, about the snow under her, ${jump ? 'at the same height off it in the air' : 'standing on it'}`, () => {
      const full = build(undefined, jump);
      const small = build(FIGURE.follow, jump);
      expect(small.count).toBe(full.count);
      for (let v = 0; v < full.count; v++) {
        const at = v * DOG_VERTEX;
        expect(small.data[at]).toBeCloseTo(full.data[at] * FIGURE.follow, 4);
        expect(small.data[at + 1]).toBeCloseTo(full.data[at + 1] * FIGURE.follow, 4);
        expect(small.data[at + 2]).toBeCloseTo((full.data[at + 2] - jump) * FIGURE.follow + jump, 4);
      }
      expect(small.nose.x).toBeCloseTo(full.nose.x * FIGURE.follow, 4);
      expect(small.extent.top).toBeCloseTo((full.extent.top - jump) * FIGURE.follow + jump, 4);
    });
  }

  it('still stands on a slope: her paws meet the snow where they are drawn', () => {
    const slope = (dx: number, dy: number): number => -dx * 0.3 + dy * 0.1;
    const mesh = new DogMesh();
    mesh.build({ gait: 'idle', phase: 0, speed: 0, jump: 0, rise: 0, time: 1, heading: 0.2, reduced: false, ground: slope, scale: FIGURE.follow });
    // The lowest point of the dog is never far under the snow at the place it is drawn.
    let deepest = Infinity;
    for (let v = 0; v < mesh.count; v++) {
      const at = v * DOG_VERTEX;
      deepest = Math.min(deepest, mesh.data[at + 2] - slope(mesh.data[at], mesh.data[at + 1]));
    }
    expect(deepest).toBeGreaterThan(-1.5);
    expect(deepest).toBeLessThan(1.5);
  });
});

describe('a chair sized for the people on it', () => {
  it('is the chair it always was at full size', () => {
    expect(pelvisPlace(4, 2, 1)).toEqual(pelvisPlace(4, 2));
    expect(gearPlace(4, 2, 0.88, 1)).toEqual(gearPlace(4, 2, 0.88));
    expect(chairPlace(1)).toEqual(chairPlace());
    expect(seatAcross(4, 3, 1)).toBe(seatAcross(4, 3));
  });

  it('keeps every rider in their own seat on the smaller chair, inside its bench, with nobody overlapping', () => {
    const c = FIGURE.follow;
    const half = (CHAIR_ART.width * chairWidth(4) * c) / 2;
    const seats = [0, 1, 2, 3].map((slot) => pelvisPlace(4, slot, c));
    for (const seat of seats) {
      expect(Math.abs(seat.across) + (CHAIR_SEAT.pitch * c) / 2).toBeLessThanOrEqual(half + 1e-9);
      expect(seat.drop).toBeCloseTo(CHAIR_ART.bench * c, 9);
      expect(seat.along).toBeCloseTo(CHAIR_SEAT.sit * c, 9);
    }
    for (let i = 1; i < seats.length; i++) expect(seats[i].across - seats[i - 1].across).toBeCloseTo(CHAIR_SEAT.pitch * c, 9);
    // The skis hang a smaller rider's lower leg below the smaller bench and a thigh in front of it.
    const body = CHAIR_SEAT.body * c;
    const gear = gearPlace(4, 1, body, c);
    expect(gear.drop - seats[1].drop).toBeCloseTo(CHAIR_SEAT.shin * body, 9);
    expect(gear.along - seats[1].along).toBeCloseTo(CHAIR_SEAT.thigh * body, 9);
    // The backrest is still behind the pelvis.
    expect(chairPlace(c).along).toBeLessThan(seats[0].along);
  });
});
