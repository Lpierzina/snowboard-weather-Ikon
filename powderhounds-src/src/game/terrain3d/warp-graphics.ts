// A Graphics object that draws in world coordinates, like every other one in the scene, and lands on
// the map wherever the map's projection puts those coordinates. The scene's drawing code does not
// change: it still strokes a zone polygon or a route in world units. On the classic map and in the
// field view the calls pass straight through. On the Dimensional Map each path is laid over the
// terrain, cut into short pieces so a long line follows the ground between its ends.
//
// A small symbol (a diamond for a control point, a ring round a waypoint) is not part of the ground.
// It is moved to where its centre lands and keeps its shape, so it reads the same in both views.

import Phaser from 'phaser';
import type { MapProjection } from './projection';

/** What the scene's overlays need to know about the map this frame. One object, shared by all of them. */
export interface WarpState {
  /** 0 top-down, 1 dimensional. */
  t: number;
  /** Screen pixels per map unit. */
  zoom: number;
  projection: MapProjection | null;
}

/** Longest piece of a line laid on the ground, in world units. */
const PIECE = 36;
/** Shapes smaller than `from` screen pixels keep their shape; larger than `to` they lie on the ground. */
const SYMBOL = { from: 48, to: 110 } as const;

const MOVE = 0;
const LINE = 1;

export class WarpGraphics extends Phaser.GameObjects.Graphics {
  /** Height above the snow of what this object draws, in world units. Its y coordinates already have it taken off, as the scene draws them. */
  lift = 0;

  /** The path being collected: x, y, kind for each point. */
  private warpPath: number[] = [];
  private pathClosed = false;
  /** The path holds part of a circle: a dash of a dashed ring. It lies on the ground with the rest of its ring. */
  private pathDash = false;
  private readonly scratch = { x: 0, y: 0 };

  constructor(
    scene: Phaser.Scene,
    private readonly warp: WarpState,
  ) {
    super(scene);
  }

  private get warped(): boolean {
    return this.warp.t > 0 && this.warp.projection !== null;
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
    if (this.warped) this.lay(false);
    return super.fillPath();
  }

  override strokePath(): this {
    if (this.warped) this.lay(true);
    return super.strokePath();
  }

  /** A world point as this object draws it, on the map. */
  private land(x: number, y: number): { x: number; y: number } {
    return (this.warp.projection as MapProjection).warp(x, y + this.lift, this.warp.t, this.scratch, this.lift);
  }

  /** Writes the collected path into the command buffer, on the map. */
  private lay(depthAware: boolean): void {
    const path = this.warpPath;
    const count = path.length / 3;
    super.beginPath();
    if (count === 0) return;

    // How much of the shape lies on the ground: all of a line, a dash or anything large; none of a small symbol.
    let ground = 1;
    let dx = 0;
    let dy = 0;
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
      }
    }

    let penDown = false;
    const put = (x: number, y: number, kind: number): void => {
      let px = x + dx;
      let py = y + dy;
      if (ground > 0) {
        const at = this.land(x, y);
        px += (at.x - px) * ground;
        py += (at.y - py) * ground;
      }
      // Ground strokes disappear behind a nearer ridge. Filled areas remain whole: splitting a
      // polygon command would fill each fragment back to its own start and create false wedges.
      const hidden = depthAware && ground > 0.9 && this.warp.t > 0.98 && !(this.warp.projection as MapProjection).visible(x, y + this.lift);
      if (kind === MOVE || hidden || !penDown) super.moveTo(px, py);
      else super.lineTo(px, py);
      penDown = !hidden;
    };

    let lastX = 0;
    let lastY = 0;
    for (let i = 0; i < path.length; i += 3) {
      const x = path[i];
      const y = path[i + 1];
      const kind = path[i + 2];
      if (kind === LINE && ground > 0) {
        const pieces = Math.min(48, Math.ceil(Math.hypot(x - lastX, y - lastY) / PIECE));
        for (let j = 1; j < pieces; j++) put(lastX + ((x - lastX) * j) / pieces, lastY + ((y - lastY) * j) / pieces, LINE);
      }
      put(x, y, kind);
      lastX = x;
      lastY = y;
    }
    if (this.pathClosed) super.closePath();
  }
}
