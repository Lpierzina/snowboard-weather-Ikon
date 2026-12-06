import { describe, expect, it } from 'vitest';
import { XboxInput, XB, gamepadSettings, readStick } from '../src/app/gamepad';
import { mapTarget, type MapTarget } from '../src/app/gamepad-map';

const settings = gamepadSettings();
const dt = 1 / 60;
function device(index = 0, mapping: GamepadMappingType = 'standard') {
  const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false, touched: false }));
  const axes = [0, 0, 0, 0];
  const pad = { buttons, axes, mapping, id: `Xbox ${index}`, timestamp: 0, connected: true, index } as unknown as Gamepad;
  const press = (i: number, value = 1) => { buttons[i] = { value, pressed: value > 0.5, touched: !!value }; };
  return { pad, axes, press };
}

describe('Xbox input snapshots', () => {
  it('detects an already connected device on intentional standard input, not just API availability', () => {
    const raw = device();
    const unsupported = device(1, '');
    const input = new XboxInput();
    unsupported.press(XB.a);
    raw.axes[0] = 0.19;
    input.poll([raw.pad, unsupported.pad], settings, dt);
    expect(input.device).toBe(raw.pad);
    expect(input.intentional).toBe(false);
    raw.press(XB.a);
    input.poll([raw.pad, unsupported.pad], settings, dt);
    expect(input.joined).toBe(true);
    expect(input.hit(XB.a)).toBe(true);
    expect(input.intentional).toBe(true);
  });

  it('produces press, hold and release once; only direction can opt into repeat', () => {
    const raw = device();
    const input = new XboxInput();
    raw.press(XB.x);
    raw.press(XB.down);
    input.poll([raw.pad], settings, dt);
    expect(input.hit(XB.x)).toBe(true);
    expect(input.direction(0)).toBe(XB.down);
    input.poll([raw.pad], settings, dt);
    expect(input.hit(XB.x)).toBe(false);
    expect(input.down(XB.x)).toBe(true);
    expect(input.direction(0.34)).toBe(-1);
    expect(input.direction(0.35)).toBe(XB.down);
    expect(input.direction(0.4)).toBe(-1);
    raw.press(XB.x, 0);
    input.poll([raw.pad], settings, dt);
    expect(input.released & 1 << XB.x).toBe(1 << XB.x);
  });

  it('preserves radial magnitude and progressive trigger values', () => {
    const stick = { x: 0, y: 0 };
    readStick(stick, 0.1, -0.1, 0.2);
    expect(Math.hypot(stick.x, stick.y)).toBe(0);
    readStick(stick, 0.3, 0.4, 0.2);
    expect(stick.x).toBeCloseTo(0.225);
    expect(stick.y).toBeCloseTo(0.3);
    readStick(stick, 1, 1, 0.2);
    expect(Math.hypot(stick.x, stick.y)).toBeCloseTo(1);
    const raw = device();
    const input = new XboxInput();
    raw.press(XB.lt, 0.35);
    raw.press(XB.rt, 0.75);
    input.poll([raw.pad], settings, dt);
    expect(input.lt).toBeCloseTo((0.35 - 0.04) / 0.96);
    expect(input.rt).toBeCloseTo((0.75 - 0.04) / 0.96);
    expect(input.hit(XB.lt)).toBe(false);
    expect(input.hit(XB.rt)).toBe(true);
  });

  it('smooths steering consistently across frame rates and does not repeat intentional ownership', () => {
    const run = (fps: number) => {
      const input = new XboxInput();
      const raw = device();
      raw.axes[0] = -0.65;
      input.poll([raw.pad], settings, 1 / fps);
      expect(input.intentional).toBe(true);
      for (let frame = 1; frame < fps / 5; frame++) {
        input.poll([raw.pad], settings, 1 / fps);
        expect(input.intentional).toBe(false);
      }
      return input.steer;
    };
    expect(run(30)).toBeCloseTo(run(120), 9);
    expect(run(30)).toBeLessThan(-0.2);
  });

  it('drops held analog and buttons across a focus loss and waits for them to return to neutral', () => {
    const input = new XboxInput();
    const raw = device();
    raw.press(XB.a);
    input.poll([raw.pad], settings, dt);
    input.suspend();
    raw.press(XB.menu);
    raw.axes[0] = 0.7;
    input.poll([raw.pad], settings, dt);
    expect(input.hit(XB.menu)).toBe(false);
    expect(input.hit(XB.a)).toBe(false);
    expect(input.steer).toBe(0);
    raw.axes[0] = 0;
    raw.press(XB.a, 0);
    raw.press(XB.menu, 0);
    input.poll([raw.pad], settings, dt);
    raw.press(XB.a);
    input.poll([raw.pad], settings, dt);
    expect(input.hit(XB.a)).toBe(true);
  });

  it('releases inputs on disconnect, does not aggregate pads, and ignores devices when disabled', () => {
    const raw = device();
    const other = device(1);
    const input = new XboxInput();
    raw.press(XB.a);
    other.press(XB.b);
    raw.press(XB.lt, 0.9);
    raw.axes[0] = 1;
    input.poll([raw.pad, other.pad], settings, dt);
    expect(input.hit(XB.b)).toBe(false);
    input.poll([null, other.pad], settings, dt);
    expect(input.disconnected).toBe(true);
    expect(input.steer).toBe(0);
    expect(input.lt).toBe(0);
    expect(input.held).toBe(0);
    input.poll([raw.pad, other.pad], { ...settings, enabled: false }, dt);
    expect(input.device).toBeNull();
    expect(input.intentional).toBe(false);
  });

  it('repairs malformed/legacy settings without affecting other inputs', () => {
    expect(gamepadSettings({ steerSensitivity: Infinity, intensity: -5, rightDeadZone: 0.99 })).toMatchObject({
      enabled: true, steerSensitivity: 1, intensity: 0, rightDeadZone: 0.4,
    });
  });
});

it('snaps in the projected direction, excludes covered targets and respects the magnetic radius', () => {
  const make = (key: string, x: number, y: number): MapTarget => ({ key, pos: { x, y }, name: key, hit: { landmark: null, zone: null } });
  const targets = [make('near', 18, 19), make('east', 38, 0), make('hidden', 7, 0), make('left', -25, 0)];
  const visible = (p: { x: number }) => p.x !== 7;
  const from = { x: 0, y: 0 };
  expect(mapTarget(targets, (p) => p, from, XB.right, null, visible)?.key).toBe('east');
  expect(mapTarget(targets, (p) => p, from, XB.left, null, visible)?.key).toBe('left');
  expect(mapTarget(targets, (p) => p, from, -1, null, visible, 22)).toBeNull();
});
