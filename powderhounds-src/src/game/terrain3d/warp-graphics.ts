// A Graphics object that draws in world coordinates, like every other one in the scene, and lands on
// the map wherever the map's projection puts those coordinates. The scene's drawing code does not
// change: it still strokes a zone polygon or a route in world units. On the classic map and in the
// field view the calls pass straight through. On the Dimensional Map each path is laid over the
// terrain, cut into short pieces so a long line follows the ground between its ends.
//
// A small symbol (a diamond for a control point, a ring round a waypoint) is not part of the ground.
// It is moved to where its centre lands and keeps its shape, so it reads the same in both views.
//
// The overlays are drawn over the terrain canvas, so the mountain cannot hide them itself. Where a
// line runs over ground the camera cannot see, it is drawn broken and faint instead: it is still
// there to be read, and it no longer looks as if it lay on the slope in front.

import Phaser from 'phaser';
import type { MapProjection } from './projection';
import { OCCLUSION } from './visibility';

/** What the scene's overlays need to know about the map this frame. One object, shared by all of them. */
export interface WarpState {
  /** 0 top-down, 1 dimensional. */
  t: number;
  /** Screen pixels per map unit. */
  zoom: number;
  projection: MapProjection | null;
  /** How far the ground at a world point is sunk behind nearer ground, in map units: 0 where it is seen. Null draws everything as seen. */
  cover: ((x: number, y: number) => number) | null;
}

/** Tunable: how a line reads where it runs behind the mountain. */
export const BEHIND = {
  /** Share of the line's own opacity. */
  alpha: 0.5,
} as const;

/** Longest piece of a line laid on the ground, in world units. */
const PIECE = 36;
/** Shapes smaller than `from` screen pixels keep their shape; larger than `to` they lie on the ground. */
const SYMBOL = { from: 48, to: 110 } as const;

const MOVE = 0;
const LINE = 1;
/** A piece that closes an outline back to its start. Only laid when the outline may have to be split. */
const CLOSE = 2;

export class WarpGraphics extends Phaser.GameObjects.Graphics {
  /** Height above the snow of what this object draws, in world units. Its y coordinates already have it taken off, as the scene draws them. */
  lift = 0;

  /** The path being collected: x, y, kind for each point. */
  private warpPath: number[] = [];
  private pathClosed = false;
  /** The path holds part of a circle: a dash of a dashed ring. It lies on the ground with the rest of its ring. */
  private pathDash = false;
  private readonly scratch = { x: 0, y: 0 };
  /** The styles last asked for, so a stretch behind the mountain can be drawn fainter and the style put back. */
  private readonly ink = { width: 1, line: 0, lineAlpha: 1, fill: 0, fillAlpha: 1 };
  /** Laid points: map x, map y, kind, and whether the piece that ends there is behind the mountain. */
  private readonly laid: number[] = [];

  constructor(
    scene: Phaser.Scene,
    private readonly warp: WarpState,
  ) {
    super(scene);
  }

  private get warped(): boolean {
    return this.warp.t > 0 && this.warp.projection !== null;
  }

  override lineStyle(lineWidth: number, color: number, alpha = 1): this {
    // Phaser sets its default styles from its own constructor, before this object's fields exist.
    const ink = this.ink as typeof this.ink | undefined;
    if (ink) {
      ink.width = lineWidth;
      ink.line = color;
      ink.lineAlpha = alpha;
    }
    return super.lineStyle(lineWidth, color, alpha);
  }

  override fillStyle(color: number, alpha = 1): this {
    const ink = this.ink as typeof this.ink | undefined;
    if (ink) {
      ink.fill = color;
      ink.fillAlpha = alpha;
    }
    return super.fillStyle(color, alpha);
  }

  override beginPath(): this {
    if (!this.warped) return super.beginPath();
    this.warpPath.length = 0;
    this.pathClosed = false;
    this.pathDash = false;
    return this;
  }

  override moveTo(x: number, y: number): this {
    if (!this.warped) return super.moveTo(x, y);
    this.warpPath.push(x, y, MOVE);
    return this;
  }

  override lineTo(x: number, y: number): this {
    if (!this.warped) return super.lineTo(x, y);
    this.warpPath.push(x, y, this.warpPath.length === 0 ? MOVE : LINE);
    return this;
  }

  override closePath(): this {
    if (!this.warped) return super.closePath();
    this.pathClosed = true;
    return this;
  }

  override arc(x: number, y: number, radius: number, startAngle: number, endAngle: number, anticlockwise = false, overshoot = 0): this {
    if (!this.warped) return super.arc(x, y, radius, startAngle, endAngle, anticlockwise, overshoot);
    let sweep = endAngle - startAngle;
    if (anticlockwise && sweep > 0) sweep -= Math.PI * 2;
    if (!anticlockwise && sweep < 0) sweep += Math.PI * 2;
    if (Math.abs(sweep) < Math.PI * 2 - 1e-3) this.pathDash = true;
    const n = Math.max(3, Math.min(64, Math.ceil((Math.abs(sweep) / (Math.PI * 2)) * (14 + Math.sqrt(radius * this.warp.zoom) * 3.2))));
    for (let i = 0; i <= n; i++) {
      const a = startAngle + (sweep * i) / n;
      this.warpPath.push(x + Math.cos(a) * radius, y + Math.sin(a) * radius, this.warpPath.length === 0 ? MOVE : LINE);
    }
    return this;
  }

  override slice(x: number, y: number, radius: number, startAngle: number, endAngle: number, anticlockwise = false, overshoot = 0): this {
    if (!this.warped) return super.slice(x, y, radius, startAngle, endAngle, anticlockwise, overshoot);
    this.beginPath();
    this.moveTo(x, y);
    this.arc(x, y, radius, startAngle, endAngle, anticlockwise, overshoot);
    this.pathDash = false;
    return this.closePath();
  }

  override fillRect(x: number, y: number, width: number, height: number): this {
    if (!this.warped) return super.fillRect(x, y, width, height);
    this.beginPath();
    this.warpPath.push(x, y, MOVE, x + width, y, LINE, x + width, y + height, LINE, x, y + height, LINE, x, y, LINE);
    return this.fillPath();
  }

  override fillTriangle(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number): this {
    if (!this.warped) return super.fillTriangle(x0, y0, x1, y1, x2, y2);
    this.beginPath();
    this.warpPath.push(x0, y0, MOVE, x1, y1, LINE, x2, y2, LINE, x0, y0, LINE);
    return this.fillPath();
  }

  override strokeTriangle(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number): this {
    if (!this.warped) return super.strokeTriangle(x0, y0, x1, y1, x2, y2);
    this.beginPath();
    this.warpPath.push(x0, y0, MOVE, x1, y1, LINE, x2, y2, LINE, x0, y0, LINE);
    return this.strokePath();
  }

  override fillPath(): this {
    if (!this.warped) return super.fillPath();
    const faint = this.lay(false);
    if (!faint) return super.fillPath();
    super.fillStyle(this.ink.fill, this.ink.fillAlpha * BEHIND.alpha);
    super.fillPath();
    return super.fillStyle(this.ink.fill, this.ink.fillAlpha);
  }

  override strokePath(): this {
    if (!this.warped) return super.strokePath();
    const faint = this.lay(true);
    if (!faint) return super.strokePath();
    super.lineStyle(this.ink.width, this.ink.line, this.ink.lineAlpha * BEHIND.alpha);
    super.strokePath();
    return super.lineStyle(this.ink.width, this.ink.line, this.ink.lineAlpha);
  }

  /** A world point as this object draws it, on the map. */
  private land(x: number, y: number): { x: number; y: number } {
    return (this.warp.projection as MapProjection).warp(x, y + this.lift, this.warp.t, this.scratch, this.lift);
  }

  /** True where what this object draws at a world point is behind nearer ground. */
  private behind(x: number, y: number): boolean {
    const cover = this.warp.cover;
    return cover !== null && cover(x, y + this.lift) * this.warp.t > OCCLUSION.seen + this.lift;
  }

  /**
   * Writes the collected path into the command buffer, on the map, ready for the stroke or fill that follows.
   * Returns true when that stroke or fill is to be drawn faint, because all of what is left in the buffer is
   * behind the mountain. A stroke that is partly behind it is split here: the part that is seen is stroked at
   * once, and the part that is not is left in the buffer, broken into dashes.
   */
  private lay(stroke: boolean): boolean {
    const path = this.warpPath;
    const count = path.length / 3;
    super.beginPath();
    if (count === 0) return false;

    // How much of the shape lies on the ground: all of a line, a dash or anything large; none of a small symbol.
    let ground = 1;
    let dx = 0;
    let dy = 0;
    let faint = false;
    if (count > 2 && !this.pathDash) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < path.length; i += 3) {
        if (path[i] < minX) minX = path[i];
        if (path[i] > maxX) maxX = path[i];
        if (path[i + 1] < minY) minY = path[i + 1];
        if (path[i + 1] > maxY) maxY = path[i + 1];
      }
      const size = Math.max(maxX - minX, maxY - minY) * this.warp.zoom;
      const k = Math.max(0, Math.min(1, (size - SYMBOL.from) / (SYMBOL.to - SYMBOL.from)));
      ground = k * k * (3 - 2 * k);
      if (ground < 1) {
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        const at = this.land(cx, cy);
        dx = at.x - cx;
        dy = at.y - cy;
        // A symbol is one thing: it is behind the mountain when the place it marks is.
        faint = this.behind(cx, cy);
      }
    }

    // Only a line laid on the ground is looked at piece by piece. A fill keeps its outline whole.
    const sorted = stroke && ground >= 1 && this.warp.cover !== null;
    const laid = this.laid;
    laid.length = 0;
    let hiddenPieces = 0;
    let pieces = 0;
    const put = (x: number, y: number, kind: number, fromX: number, fromY: number): void => {
      let px = x + dx;
      let py = y + dy;
      if (ground > 0) {
        const at = this.land(x, y);
        px += (at.x - px) * ground;
        py += (at.y - py) * ground;
      }
      let hidden = 0;
      if (sorted && kind !== MOVE) {
        pieces++;
        if (this.behind((x + fromX) / 2, (y + fromY) / 2)) {
          hidden = 1;
          hiddenPieces++;
        }
      }
      laid.push(px, py, kind, hidden);
    };

    let lastX = 0;
    let lastY = 0;
    for (let i = 0; i < path.length; i += 3) {
      const x = path[i];
      const y = path[i + 1];
      const kind = path[i + 2];
      if (kind === LINE && ground > 0) {
        const n = Math.min(48, Math.ceil(Math.hypot(x - lastX, y - lastY) / PIECE));
        for (let j = 1; j < n; j++) {
          const fx = lastX + ((x - lastX) * (j - 1)) / n;
          const fy = lastY + ((y - lastY) * (j - 1)) / n;
          put(lastX + ((x - lastX) * j) / n, lastY + ((y - lastY) * j) / n, LINE, fx, fy);
        }
        put(x, y, kind, lastX + ((x - lastX) * (n - 1)) / Math.max(1, n), lastY + ((y - lastY) * (n - 1)) / Math.max(1, n));
      } else {
        put(x, y, kind, lastX, lastY);
      }
      lastX = x;
      lastY = y;
    }
    if (sorted && this.pathClosed && count > 1) {
      // Closing the outline is a piece like any other once the outline may be split.
      const x = path[0];
      const y = path[1];
      const n = Math.min(48, Math.max(1, Math.ceil(Math.hypot(x - lastX, y - lastY) / PIECE)));
      for (let j = 1; j <= n; j++) put(lastX + ((x - lastX) * j) / n, lastY + ((y - lastY) * j) / n, CLOSE, lastX + ((x - lastX) * (j - 1)) / n, lastY + ((y - lastY) * (j - 1)) / n);
    }

    if (hiddenPieces === 0) {
      for (let i = 0; i < laid.length; i += 4) {
        if (laid[i + 2] === MOVE) super.moveTo(laid[i], laid[i + 1]);
        else if (laid[i + 2] === LINE) super.lineTo(laid[i], laid[i + 1]);
      }
      if (this.pathClosed) super.closePath();
      return faint;
    }

    // The pieces that are seen, stroked now in the line's own style.
    const run = (want: number, dashed: boolean): void => {
      let open = false;
      let index = 0;
      for (let i = 4; i < laid.length; i += 4) {
        if (laid[i + 2] === MOVE || laid[i + 3] !== want) {
          open = false;
          if (laid[i + 2] === MOVE) index = 0;
          continue;
        }
        const on = !dashed || index % 2 === 0;
        index++;
        if (!on) {
          open = false;
          continue;
        }
        if (!open) super.moveTo(laid[i - 4], laid[i - 3]);
        super.lineTo(laid[i], laid[i + 1]);
        open = true;
      }
    };
    if (hiddenPieces < pieces) {
      run(0, false);
      super.strokePath();
      super.beginPath();
    }
    run(1, true);
    return true;
  }
}
