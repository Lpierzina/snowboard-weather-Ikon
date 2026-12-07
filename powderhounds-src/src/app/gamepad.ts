/** Browser-standard Xbox layout. No device ID matching: Chromium may omit the Xbox name over Bluetooth. */
export const XB = {
  a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7,
  view: 8, menu: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15,
} as const;

export interface GamepadSettings {
  enabled: boolean;
  steerSensitivity: number;
  leftDeadZone: number;
  rightDeadZone: number;
  cameraSensitivity: number;
  invertY: boolean;
  /** Stick right turns the follow camera left. */
  invertX: boolean;
  /** The follow camera goes back behind the Lead by itself once the stick is let go and they are moving. */
  autoRecenter: boolean;
  followDistance: number;
  recenterSpeed: number;
  recenterDelay: number;
  rearGlanceTime: number;
  vibration: boolean;
  intensity: number;
  ridingIntensity: number;
  alertIntensity: number;
  swapBumpers: boolean;
}

export const GAMEPAD_DEFAULTS: Readonly<GamepadSettings> = {
  enabled: true, steerSensitivity: 1, leftDeadZone: 0.18, rightDeadZone: 0.2,
  cameraSensitivity: 1, invertY: false, invertX: false, autoRecenter: true, vibration: true, intensity: 0.7,
  followDistance: 1, recenterSpeed: 1, recenterDelay: 1, rearGlanceTime: 1,
  ridingIntensity: 0.65, alertIntensity: 1, swapBumpers: false,
};

const clamp = (n: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, n));
const finite = (n: unknown, fallback = 0): number => typeof n === 'number' && Number.isFinite(n) ? n : fallback;

export function gamepadSettings(saved?: Partial<GamepadSettings>): GamepadSettings {
  const d = GAMEPAD_DEFAULTS;
  return {
    enabled: typeof saved?.enabled === 'boolean' ? saved.enabled : d.enabled,
    steerSensitivity: clamp(finite(saved?.steerSensitivity, d.steerSensitivity), 0.5, 1.6),
    leftDeadZone: clamp(finite(saved?.leftDeadZone, d.leftDeadZone), 0.05, 0.4),
    rightDeadZone: clamp(finite(saved?.rightDeadZone, d.rightDeadZone), 0.05, 0.4),
    cameraSensitivity: clamp(finite(saved?.cameraSensitivity, d.cameraSensitivity), 0.5, 1.6),
    invertY: saved?.invertY === true,
    invertX: saved?.invertX === true,
    autoRecenter: typeof saved?.autoRecenter === 'boolean' ? saved.autoRecenter : d.autoRecenter,
    followDistance: clamp(finite(saved?.followDistance, d.followDistance), .8, 1.45),
    recenterSpeed: clamp(finite(saved?.recenterSpeed, d.recenterSpeed), .5, 1.6),
    recenterDelay: clamp(finite(saved?.recenterDelay, d.recenterDelay), .5, 2.5),
    rearGlanceTime: clamp(finite(saved?.rearGlanceTime, d.rearGlanceTime), 1, 2),
    vibration: typeof saved?.vibration === 'boolean' ? saved.vibration : d.vibration,
    intensity: clamp(finite(saved?.intensity, d.intensity)),
    ridingIntensity: clamp(finite(saved?.ridingIntensity, d.ridingIntensity)),
    alertIntensity: clamp(finite(saved?.alertIntensity, d.alertIntensity)),
    swapBumpers: saved?.swapBumpers === true,
  };
}

interface Stick { x: number; y: number }

/** Radial dead zone, rescaled to retain the full analog range. Reuse output objects in the frame loop. */
export function readStick(out: Stick, x: number, y: number, deadZone: number): void {
  x = clamp(finite(x), -1, 1);
  y = clamp(finite(y), -1, 1);
  const m = Math.hypot(x, y);
  const scale = m > deadZone ? (Math.min(1, m) - deadZone) / ((1 - deadZone) * m) : 0;
  out.x = x * scale;
  out.y = y * scale;
}

function trigger(button: GamepadButton | undefined): number {
  // Some digital devices do not report an analog value. Real Xbox triggers supply one even before pressed.
  return clamp(finite(button?.value, button?.pressed ? 1 : 0));
}

export function browserGamepads(): ArrayLike<Gamepad | null> {
  try {
    return navigator.getGamepads?.() ?? [];
  } catch {
    // Permission policy (for example an embedded game) may prohibit the API.
    return [];
  }
}

/** The first intentionally used standard device owns the input until released/disconnected.
 * Button edges never repeat; only menu/selection code opts into a separate directional repeat. */
export class XboxInput {
  device: Gamepad | null = null;
  left = { x: 0, y: 0 };
  right = { x: 0, y: 0 };
  steer = 0;
  lt = 0;
  rt = 0;
  pressed = 0;
  released = 0;
  held = 0;
  intentional = false;
  joined = false;
  disconnected = false;

  private readonly rawLeft = { x: 0, y: 0 };
  private readonly rawRight = { x: 0, y: 0 };
  private previous = 0;
  private block = 0;
  private blockAxes = false;
  private sampleBlockedButtons = false;
  private repeatBit = 0;
  private repeatAt = 0;
  private lastLeftX = 0;
  private lastLeftY = 0;
  private lastRightX = 0;
  private lastRightY = 0;
  private lastLt = 0;
  private lastRt = 0;
  private claimed = false;
  private readonly blockedDevices = new Set<number>();

  down(button: number): boolean { return (this.held & (1 << button)) !== 0; }
  hit(button: number): boolean { return (this.pressed & (1 << button)) !== 0; }

  /** Across view/focus boundaries, do not deliver held controls until they are physically released. */
  suppress(): void {
    this.block |= this.previous;
    this.blockAxes = true;
    this.pressed = this.held = this.released = this.repeatBit = 0;
    this.clearAxes();
  }

  /** After focus loss, button changes made while backgrounded are not fresh presses. */
  suspend(): void {
    this.suppress();
    this.sampleBlockedButtons = true;
  }

  private clearAxes(): void {
    this.left.x = this.left.y = this.right.x = this.right.y = this.steer = this.lt = this.rt = 0;
  }

  private read(pad: Gamepad, s: GamepadSettings): number {
    readStick(this.rawLeft, pad.axes[0], pad.axes[1], s.leftDeadZone);
    readStick(this.rawRight, pad.axes[2], pad.axes[3], s.rightDeadZone);
    let bits = 0;
    for (let i = 0; i <= XB.right; i++) {
      if (pad.buttons[i]?.pressed || pad.buttons[i]?.value > 0.5) bits |= 1 << i;
    }
    return bits;
  }

  poll(pads: ArrayLike<Gamepad | null>, s: GamepadSettings, dt: number): void {
    this.joined = this.disconnected = this.intentional = false;
    const active = this.device;
    let device: Gamepad | null = null;
    let idle: Gamepad | null = null;
    let bits = 0;
    let lt = 0;
    let rt = 0;
    for (let i = 0; s.enabled && i < pads.length; i++) {
      const pad = pads[i];
      if (!pad?.connected || pad.mapping !== 'standard') continue;
      idle ??= pad;
      if (active && this.claimed && (pad.index !== active.index || pad.id !== active.id)) continue;
      const input = this.read(pad, s);
      const lo = trigger(pad.buttons[XB.lt]);
      const hi = trigger(pad.buttons[XB.rt]);
      const neutral = !input && Math.hypot(this.rawLeft.x, this.rawLeft.y) < 0.025 && Math.hypot(this.rawRight.x, this.rawRight.y) < 0.025 && Math.max(lo, hi) <= 0.04;
      // While waiting for the first intentional input (or a new device after disconnect), a pad held across a
      // context change must get its own neutral observation. Another idle pad cannot arm it by proxy.
      if (!this.claimed && this.blockAxes && !neutral) this.blockedDevices.add(pad.index);
      if (neutral) this.blockedDevices.delete(pad.index);
      const deliberate = !!input || Math.max(Math.hypot(this.rawLeft.x, this.rawLeft.y), Math.hypot(this.rawRight.x, this.rawRight.y), lo, hi) > 0.075;
      if (!this.claimed && (!deliberate || this.blockedDevices.has(pad.index))) continue;
      device = pad;
      bits = input;
      lt = lo;
      rt = hi;
      break;
    }
    if (!device) {
      this.disconnected = !!active && this.claimed;
      this.device = idle;
      this.claimed = false;
      this.released = this.held;
      this.previous = this.pressed = this.held = this.block = this.repeatBit = 0;
      this.lastLeftX = this.lastLeftY = this.lastRightX = this.lastRightY = this.lastLt = this.lastRt = 0;
      this.clearAxes();
      this.blockAxes = false;
      if (idle) this.sampleBlockedButtons = false;
      if (!idle) this.blockedDevices.clear();
      return;
    }
    this.device = device;
    this.joined = !this.claimed;
    this.claimed = true;
    const before = this.held;
    this.previous = bits;
    if (this.sampleBlockedButtons) {
      this.sampleBlockedButtons = false;
      this.block |= bits;
    }
    this.block &= bits;
    this.held = bits & ~this.block;
    this.pressed = this.held & ~before;
    this.released = before & ~this.held;
    if (this.blockAxes) {
      if (Math.hypot(this.rawLeft.x, this.rawLeft.y) < 0.025 && Math.hypot(this.rawRight.x, this.rawRight.y) < 0.025 && Math.max(lt, rt) <= 0.04) this.blockAxes = false;
      this.clearAxes();
    } else {
      this.left.x = this.rawLeft.x;
      this.left.y = this.rawLeft.y;
      this.right.x = this.rawRight.x;
      this.right.y = this.rawRight.y;
      this.lt = lt <= 0.04 ? 0 : (lt - 0.04) / 0.96;
      this.rt = rt <= 0.04 ? 0 : (rt - 0.04) / 0.96;
      const target = clamp(this.left.x * (0.65 + 0.35 * Math.abs(this.left.x)) * s.steerSensitivity, -1, 1);
      this.steer += (target - this.steer) * -Math.expm1(-Math.max(0, dt) * (target ? 22 : 30));
      if (!target && Math.abs(this.steer) < 0.005) this.steer = 0;
    }
    // A held stick or trigger doesn't steal control back after an intentional keyboard or mouse action.
    this.intentional = this.joined || !!this.pressed ||
      Math.max(Math.abs(this.left.x - this.lastLeftX), Math.abs(this.left.y - this.lastLeftY),
        Math.abs(this.right.x - this.lastRightX), Math.abs(this.right.y - this.lastRightY),
        this.lt - this.lastLt, this.rt - this.lastRt) > 0.075;
    if (this.intentional || this.left.x === 0 && this.left.y === 0 && this.right.x === 0 && this.right.y === 0 && this.lt === 0 && this.rt === 0) {
      this.lastLeftX = this.left.x;
      this.lastLeftY = this.left.y;
      this.lastRightX = this.right.x;
      this.lastRightY = this.right.y;
      this.lastLt = this.lt;
      this.lastRt = this.rt;
    }
  }

  /** Explicit opt-in; hold repeats only navigation, never A/B, a tool or a group command. */
  direction(now: number): number {
    const d = this.held & (0b1111 << XB.up);
    if (!d) {
      this.repeatBit = 0;
      return -1;
    }
    const bit = d & -d;
    if (bit !== this.repeatBit) {
      this.repeatBit = bit;
      this.repeatAt = now + 0.35;
    } else if (now >= this.repeatAt) this.repeatAt = now + 0.12;
    else return -1;
    return 31 - Math.clz32(bit);
  }
}
