// The field camera's look: what a controller's right stick asks of the view, on each camera setting.
import { describe, expect, it } from 'vitest';
import type { FieldCameraMode, LookInput } from '../src/app/camera';
import { FIELD_CAMERAS, FIELD_CAMERA_NAME, LOOK_PRESETS, LOOK_RULES, LookRig, leanWithLook, lookPreset, nextFieldCamera } from '../src/app/camera';

const MODES: FieldCameraMode[] = ['cinematic', 'classic'];

const ask = (x: number, y: number, more: Partial<LookInput> = {}): LookInput => ({ x, y, enabled: true, mode: 'cinematic', reducedMotion: false, ...more });

function hold(rig: LookRig, input: LookInput, seconds: number, dt = 1 / 60, each?: () => void): LookRig {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) {
    rig.update(dt, input);
    each?.();
  }
  return rig;
}

describe('the field camera settings', () => {
  it('step from one to the other and back, by the names the game shows', () => {
    expect(FIELD_CAMERAS).toEqual(['cinematic', 'classic']);
    expect(nextFieldCamera('cinematic')).toBe('classic');
    expect(nextFieldCamera('classic')).toBe('cinematic');
    expect(FIELD_CAMERA_NAME.cinematic).toBe('Guided Descent');
    expect(FIELD_CAMERA_NAME.classic).toBe('Classic follow');
  });

  it('reduced motion has one look whatever the setting: short, and with nothing that eases or pulls back', () => {
    for (const mode of MODES) {
      expect(lookPreset(mode, false)).toBe(LOOK_PRESETS[mode]);
      expect(lookPreset(mode, true)).toBe(LOOK_PRESETS.still);
      expect(LOOK_PRESETS[mode].reach).toBeLessThanOrEqual(LOOK_RULES.margin);
    }
    expect(LOOK_PRESETS.still.eased).toBe(false);
    expect(LOOK_PRESETS.still.widen).toBe(0);
    expect(LOOK_PRESETS.still.reach).toBeLessThan(LOOK_PRESETS.classic.reach * 0.5);
    // The classic camera stays one zoom and treats every direction alike.
    expect(LOOK_PRESETS.classic.widen).toBe(0);
    expect(LOOK_PRESETS.classic.behind).toBe(1);
    expect(LOOK_PRESETS.classic.settleFast).toBe(LOOK_PRESETS.classic.settle);
  });
});

describe.each(MODES)('the look on the %s camera', (mode) => {
  const preset = LOOK_PRESETS[mode];

  it('is at rest until the stick moves, and says so exactly', () => {
    const rig = new LookRig();
    hold(rig, ask(0, 0, { mode }), 1);
    expect(rig.look).toEqual({ x: 0, y: 0, zoom: 1, active: false });
  });

  it('springs toward where the stick points and settles at its reach without going past', () => {
    const rig = new LookRig();
    let most = 0;
    rig.update(1 / 60, ask(1, 0, { mode }));
    expect(rig.look.x).toBeGreaterThan(0);
    expect(rig.look.x).toBeLessThan(preset.reach * 0.1);
    expect(rig.look.active).toBe(true);
    hold(rig, ask(1, 0, { mode }), 2, 1 / 60, () => (most = Math.max(most, rig.look.x)));
    expect(rig.look.x).toBeCloseTo(preset.reach, 4);
    expect(rig.look.y).toBe(0);
    expect(most).toBeLessThanOrEqual(preset.reach + 1e-9);
    expect(rig.look.zoom).toBeCloseTo(1 - preset.widen, 4);
  });

  it('leans part of the way for part of the stick, and down the screen for a stick pulled down', () => {
    const half = hold(new LookRig(), ask(0, 0.5, { mode }), 2).look;
    expect(half.y).toBeCloseTo(preset.reach * 0.5, 4);
    expect(half.x).toBe(0);
    const up = hold(new LookRig(), ask(0, -0.5, { mode }), 2).look;
    expect(up.y).toBeCloseTo(-preset.reach * 0.5, 4);
    const inverted = hold(new LookRig(), ask(0, -0.5, { mode, invertY: true }), 2).look;
    expect(inverted.y).toBeCloseTo(preset.reach * 0.5, 4);
  });

  it('comes back to the middle when the stick is let go, and ends exactly there', () => {
    const rig = hold(new LookRig(), ask(-1, 0.4, { mode }), 2);
    let last = Math.hypot(rig.look.x, rig.look.y);
    hold(rig, ask(0, 0, { mode }), 0.25, 1 / 60, () => {
      const now = Math.hypot(rig.look.x, rig.look.y);
      expect(now).toBeLessThanOrEqual(last + 1e-12);
      last = now;
    });
    expect(last).toBeLessThan(preset.reach * 0.6);
    hold(rig, ask(0, 0, { mode }), 2);
    expect(rig.look).toEqual({ x: 0, y: 0, zoom: 1, active: false });
  });

  it('sensitivity gets to the reach sooner on the stick and never past it', () => {
    const quick = hold(new LookRig(), ask(0.5, 0, { mode, sensitivity: 2 }), 2).look;
    expect(quick.x).toBeCloseTo(preset.reach, 4);
    const over = hold(new LookRig(), ask(1, 0, { mode, sensitivity: 2 }), 2).look;
    expect(over.x).toBeCloseTo(preset.reach, 4);
    const gentle = hold(new LookRig(), ask(1, 0, { mode, sensitivity: 0.5 }), 2).look;
    expect(gentle.x).toBeCloseTo(preset.reach * 0.5, 4);
    const corner = hold(new LookRig(), ask(1, 1, { mode, sensitivity: 2 }), 2).look;
    expect(Math.hypot(corner.x, corner.y)).toBeLessThanOrEqual(preset.reach + 1e-9);
  });

  it('moves the same whatever the frame rate', () => {
    const path = (dt: number): { x: number; y: number }[] => {
      const rig = new LookRig();
      const marks: { x: number; y: number }[] = [];
      for (const [x, y, seconds] of [[1, 0, 0.2], [-0.6, 0.8, 0.3], [0, 0, 0.1], [0.3, -1, 0.2], [0, 0, 0.1]] as const) {
        hold(rig, ask(x, y, { mode, speed: 60, heading: { x: 0, y: 1 } }), seconds, dt);
        marks.push({ x: rig.look.x, y: rig.look.y });
      }
      return marks;
    };
    const at60 = path(1 / 60);
    for (const dt of [1 / 30, 1 / 120, 1 / 240]) {
      path(dt).forEach((mark, i) => {
        expect(mark.x).toBeCloseTo(at60[i].x, 9);
        expect(mark.y).toBeCloseTo(at60[i].y, 9);
      });
    }
  });

  it('a stick thrown from one side to the other never swings the view past its reach', () => {
    const rig = hold(new LookRig(), ask(1, 0, { mode }), 1);
    for (let k = 0; k < 8; k++) {
      hold(rig, ask(k % 2 ? 1 : -1, k % 3 ? 1 : -1, { mode, sensitivity: 2 }), 0.07, 1 / 240, () => {
        expect(Math.hypot(rig.look.x, rig.look.y)).toBeLessThanOrEqual(preset.reach + 1e-9);
      });
    }
  });

  it('goes back to the middle wherever the stick is not the camera’s', () => {
    const rig = hold(new LookRig(), ask(1, 1, { mode }), 1);
    expect(rig.look.active).toBe(true);
    hold(rig, ask(1, 1, { mode, enabled: false }), 2);
    expect(rig.look).toEqual({ x: 0, y: 0, zoom: 1, active: false });
    // And leans again as soon as it is.
    hold(rig, ask(1, 1, { mode }), 1);
    expect(rig.look.x).toBeGreaterThan(0.1);
  });

  it('asked to recentre, stays in the middle until the stick has been let go', () => {
    const rig = new LookRig();
    hold(rig, ask(1, 0, { mode, recenter: 4 }), 1);
    expect(rig.look.x).toBeCloseTo(preset.reach, 3);
    hold(rig, ask(1, 0, { mode, recenter: 5 }), 2);
    expect(rig.look).toEqual({ x: 0, y: 0, zoom: 1, active: false });
    hold(rig, ask(0.02, 0, { mode, recenter: 5 }), 0.5);
    expect(rig.look.x).toBe(0);
    hold(rig, ask(0, 0, { mode, recenter: 5 }), 1 / 60);
    hold(rig, ask(1, 0, { mode, recenter: 5 }), 1);
    expect(rig.look.x).toBeCloseTo(preset.reach, 3);
  });

  it('with reduced motion is where the thumb puts it: no spring, a short reach, one zoom', () => {
    const rig = new LookRig();
    const still = LOOK_PRESETS.still;
    rig.update(1 / 60, ask(1, 0, { mode, reducedMotion: true, speed: 90, heading: { x: -1, y: 0 } }));
    expect(rig.look).toEqual({ x: still.reach, y: 0, zoom: 1, active: true });
    rig.update(1 / 60, ask(0, -0.5, { mode, reducedMotion: true }));
    expect(rig.look.x).toBe(0);
    expect(rig.look.y).toBeCloseTo(-still.reach * 0.5, 12);
    rig.update(1 / 60, ask(0, 0, { mode, reducedMotion: true }));
    expect(rig.look).toEqual({ x: 0, y: 0, zoom: 1, active: false });
  });

  it('ignores a stick that is not a number, and time that does not pass', () => {
    const rig = new LookRig();
    rig.update(1 / 60, ask(Number.NaN, Number.POSITIVE_INFINITY, { mode, sensitivity: Number.NaN, speed: Number.NaN }));
    expect(Number.isFinite(rig.look.x) && Number.isFinite(rig.look.y)).toBe(true);
    rig.reset();
    rig.update(0, ask(1, 0, { mode }));
    rig.update(-1, ask(1, 0, { mode }));
    expect(rig.look.x).toBe(0);
  });

  it('forgets everything on reset', () => {
    const rig = hold(new LookRig(), ask(1, -1, { mode, recenter: 2 }), 0.3);
    rig.reset();
    expect(rig.look).toEqual({ x: 0, y: 0, zoom: 1, active: false });
    rig.update(1 / 60, ask(0, 0, { mode, recenter: 9 }));
    expect(rig.look).toEqual({ x: 0, y: 0, zoom: 1, active: false });
    // A new count after a reset is where the count starts, not a call to recentre.
    rig.reset();
    hold(rig, ask(1, 0, { mode, recenter: 10 }), 1);
    expect(rig.look.x).toBeGreaterThan(0.1);
  });
});

describe('the riding camera at speed', () => {
  const down = { x: 0, y: 1 };

  it('looks back up the hill only part of the way, and ahead and to the sides as far as ever', () => {
    const P = LOOK_PRESETS.cinematic;
    const fast = { speed: LOOK_RULES.fullSpeed, heading: down };
    const back = hold(new LookRig(), ask(0, -1, fast), 2).look;
    expect(back.y).toBeCloseTo(-P.reach * P.behind, 4);
    const ahead = hold(new LookRig(), ask(0, 1, fast), 2).look;
    expect(ahead.y).toBeCloseTo(P.reach, 4);
    const side = hold(new LookRig(), ask(1, 0, fast), 2).look;
    expect(side.x).toBeCloseTo(P.reach, 4);
    expect(side.y).toBeCloseTo(0, 9);
    // Standing, or slower than a rider who counts as going, there is nothing to keep in view ahead.
    const stood = hold(new LookRig(), ask(0, -1, { speed: LOOK_RULES.fromSpeed, heading: down }), 2).look;
    expect(stood.y).toBeCloseTo(-P.reach, 4);
    const between = hold(new LookRig(), ask(0, -1, { speed: (LOOK_RULES.fromSpeed + LOOK_RULES.fullSpeed) / 2, heading: down }), 2).look;
    expect(between.y).toBeLessThan(back.y);
    expect(between.y).toBeGreaterThan(stood.y);
  });

  it('follows the way the rider is going, not the way the map falls', () => {
    const P = LOOK_PRESETS.cinematic;
    const east = { speed: LOOK_RULES.fullSpeed, heading: { x: 3, y: 0 } };
    expect(hold(new LookRig(), ask(-1, 0, east), 2).look.x).toBeCloseTo(-P.reach * P.behind, 4);
    expect(hold(new LookRig(), ask(0, -1, east), 2).look.y).toBeCloseTo(-P.reach, 4);
    // With no heading given there is no behind.
    expect(hold(new LookRig(), ask(0, -1, { speed: LOOK_RULES.fullSpeed }), 2).look.y).toBeCloseTo(-P.reach, 4);
  });

  it('comes back to the way ahead sooner', () => {
    const left = (speed: number): number => {
      const rig = hold(new LookRig(), ask(1, 0, { speed, heading: down }), 2);
      hold(rig, ask(0, 0, { speed, heading: down }), 0.15);
      return rig.look.x;
    };
    expect(left(LOOK_RULES.fullSpeed)).toBeLessThan(left(0) * 0.7);
    expect(left(LOOK_RULES.fullSpeed)).toBeGreaterThan(0);
  });

  it('the classic camera does none of it', () => {
    const P = LOOK_PRESETS.classic;
    const fast = { mode: 'classic' as const, speed: LOOK_RULES.fullSpeed, heading: down };
    const back = hold(new LookRig(), ask(0, -1, fast), 2).look;
    expect(back.y).toBeCloseTo(-P.reach, 4);
    expect(back.zoom).toBe(1);
    const settle = (speed: number): number => {
      const rig = hold(new LookRig(), ask(1, 0, { ...fast, speed }), 2);
      hold(rig, ask(0, 0, { ...fast, speed }), 0.15);
      return rig.look.x;
    };
    expect(settle(LOOK_RULES.fullSpeed)).toBe(settle(0));
  });

  it('changing the setting with the stick held carries the view over without a jump', () => {
    const rig = hold(new LookRig(), ask(1, 0, { mode: 'cinematic' }), 1);
    const before = rig.look.x;
    rig.update(1 / 60, ask(1, 0, { mode: 'classic' }));
    expect(Math.abs(rig.look.x - before)).toBeLessThan(0.02);
  });
});

describe('adding the look to the scene’s own framing', () => {
  const room = { x: 400, y: 240 };

  it('at rest hands back the scene’s lean itself, so nothing changes without a controller', () => {
    const auto = { x: 37.5, y: -80 };
    expect(leanWithLook(auto, { x: 0, y: 0 }, room)).toBe(auto);
    const far = { x: 390, y: 239 };
    expect(leanWithLook(far, { x: 0, y: 0 }, room)).toBe(far);
  });

  it('adds the look in shares of the room the camera has', () => {
    expect(leanWithLook({ x: 10, y: -20 }, { x: 0.25, y: -0.5 }, room)).toEqual({ x: 110, y: -140 });
    expect(leanWithLook({ x: 0, y: 0 }, { x: 0.25, y: 0 }, { x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('never leans far enough to lose the player, whatever the scene had already asked for', () => {
    const edge = { x: LOOK_RULES.margin * room.x, y: LOOK_RULES.margin * room.y };
    for (const auto of [{ x: 0, y: 0 }, { x: 150, y: 100 }, { x: -180, y: 110 }, { x: 0, y: 184 }]) {
      for (const look of [{ x: 0.48, y: 0.48 }, { x: -0.48, y: 0.3 }, { x: 0.1, y: -0.48 }, { x: -0.48, y: -0.48 }]) {
        const at = leanWithLook(auto, look, room);
        expect(Math.abs(at.x)).toBeLessThanOrEqual(edge.x + 1e-9);
        expect(Math.abs(at.y)).toBeLessThanOrEqual(edge.y + 1e-9);
      }
    }
    // Riding flat out down the map with the view already leading: the stick pushed the same way stops at the margin.
    expect(leanWithLook({ x: 0, y: 110 }, { x: 0, y: 0.48 }, room).y).toBeCloseTo(edge.y, 9);
  });

  it('where the scene was already past the margin, the look brings it in and never takes it further out', () => {
    const auto = { x: 380, y: 0 };
    expect(leanWithLook(auto, { x: 0.3, y: 0 }, room).x).toBe(380);
    expect(leanWithLook(auto, { x: -0.3, y: 0 }, room).x).toBe(260);
    // A look that has all but settled does not snap the view back to the margin.
    expect(leanWithLook(auto, { x: 0.0001, y: 0 }, room).x).toBe(380);
  });
});
