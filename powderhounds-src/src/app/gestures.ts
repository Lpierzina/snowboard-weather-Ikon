// Pointer gestures on the game surface: mouse, touch and pen through one
// recogniser. It has no DOM in it, so the rules that matter (a pan or a pinch
// never ends as a tap, a cancelled pointer does nothing) can be tested directly.

export type PointerKind = 'mouse' | 'touch' | 'pen';

/**
 * What a drag means at the moment it starts.
 * pan: the operations map moves. aim: a target is being placed and the release sets it.
 * none: the field view, where only a deliberate tap is an order.
 */
export type DragMode = 'pan' | 'aim' | 'none';

export interface SurfaceTap {
  x: number;
  y: number;
  kind: PointerKind;
  /** Right button or Shift: the desktop shortcut for a waypoint. Never set by touch. */
  secondary: boolean;
}

export interface SurfaceHost {
  dragMode(): DragMode;
  pan(dx: number, dy: number): void;
  /** Two fingers: scale by `factor` about a screen point. */
  pinch(factor: number, x: number, y: number): void;
  tap(tap: SurfaceTap): void;
  /** Where the pointer is, for the targeting preview. A lifted finger leaves nothing behind. */
  hover(point: { x: number; y: number } | null): void;
}

interface Track {
  kind: PointerKind;
  button: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  moved: boolean;
  mode: DragMode;
}

/** How far a pointer may wander, in CSS pixels, and still count as a tap. Fingers get more room than a mouse. */
export const TAP_SLOP: Record<PointerKind, number> = { mouse: 7, touch: 10, pen: 10 };

export class SurfaceGestures {
  private readonly tracks = new Map<number, Track>();
  /** Set when a second pointer joins and held until every pointer has lifted, so no finger of a pinch can tap on its way out. */
  private multi = false;

  constructor(private readonly host: SurfaceHost) {}

  get active(): number {
    return this.tracks.size;
  }

  down(id: number, kind: PointerKind, x: number, y: number, button = 0): void {
    if (this.tracks.size > 0) this.multi = true;
    this.tracks.set(id, { kind, button, x, y, startX: x, startY: y, moved: false, mode: 'none' });
    this.host.hover(this.tracks.size === 1 ? { x, y } : null);
  }

  move(id: number, kind: PointerKind, x: number, y: number): void {
    const t = this.tracks.get(id);
    if (!t) {
      // A mouse hovers without a button down; a finger that is not tracked was dropped on purpose.
      if (kind === 'mouse' && this.tracks.size === 0) this.host.hover({ x, y });
      return;
    }
    const prev = { x: t.x, y: t.y };
    t.x = x;
    t.y = y;

    if (this.tracks.size >= 2) {
      const [a, b] = [...this.tracks.values()];
      if (t !== a && t !== b) return;
      const other = t === a ? b : a;
      const before = Math.hypot(prev.x - other.x, prev.y - other.y);
      const after = Math.hypot(t.x - other.x, t.y - other.y);
      const mid = { x: (t.x + other.x) / 2, y: (t.y + other.y) / 2 };
      if (this.host.dragMode() !== 'pan') return;
      this.host.pan(mid.x - (prev.x + other.x) / 2, mid.y - (prev.y + other.y) / 2);
      if (before > 12 && after > 12) this.host.pinch(after / before, mid.x, mid.y);
      return;
    }

    this.host.hover({ x, y });
    if (!t.moved) {
      // The finger left over from a pinch carries on as a drag without waiting for the slop again.
      if (!this.multi && Math.hypot(x - t.startX, y - t.startY) < TAP_SLOP[t.kind]) return;
      t.moved = true;
    }
    // Asked on every step, so a drag that began on the field pans once the map is up.
    if (t.mode !== 'pan') t.mode = this.host.dragMode();
    if (t.mode === 'pan') this.host.pan(x - prev.x, y - prev.y);
  }

  up(id: number, x: number, y: number, shift = false): void {
    const t = this.tracks.get(id);
    if (!t) return;
    this.tracks.delete(id);
    if (this.tracks.size > 0) return;
    const multi = this.multi;
    this.multi = false;
    if (t.kind !== 'mouse') this.host.hover(null);
    if (multi) return;
    // A drag that panned is never a tap. A drag that aimed sets the target where it was let go.
    // A mouse drag across the field still counts as a click there, as it always has; a swipe does not.
    const deliberate = !t.moved || t.mode === 'aim' || (t.mode === 'none' && t.kind === 'mouse');
    if (deliberate) this.host.tap({ x, y, kind: t.kind, secondary: t.kind === 'mouse' && (t.button === 2 || shift) });
  }

  /** The browser took the pointer away (a system gesture, a scroll, a call). Nothing happens. */
  cancel(id: number): void {
    const t = this.tracks.get(id);
    if (!t) return;
    this.tracks.delete(id);
    if (this.tracks.size === 0) {
      this.multi = false;
      if (t.kind !== 'mouse') this.host.hover(null);
    }
  }

  /** Forget every pointer that is down: the view changed or the game paused under them. Their release does nothing. */
  reset(): void {
    const touch = [...this.tracks.values()].some((t) => t.kind !== 'mouse');
    this.tracks.clear();
    this.multi = false;
    if (touch) this.host.hover(null);
  }
}
