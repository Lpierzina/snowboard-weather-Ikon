// What the scene draws on the snow (debris, search areas, the route, tracks, the dig) is drawn once, in world
// coordinates, by the scene's own Graphics objects. The follow camera does not draw any of it again: it replays
// those same recorded drawing commands, onto a picture of the ground round Moxie that the terrain wears, or into
// line segments it can string above the snow. Whatever the field view shows on the ground, this shows too.

/** The part of a Phaser Graphics object this reads. */
export interface DrawnLayer {
  commandBuffer: readonly unknown[];
  visible: boolean;
  alpha: number;
  depth: number;
}

// Phaser.GameObjects.Graphics.Commands.
const ARC = 0, BEGIN_PATH = 1, CLOSE_PATH = 2, FILL_RECT = 3, LINE_TO = 4, MOVE_TO = 5, LINE_STYLE = 6, FILL_STYLE = 7, FILL_PATH = 8,
  STROKE_PATH = 9, FILL_TRIANGLE = 10, STROKE_TRIANGLE = 11, LINE_FX_TO = 12, MOVE_FX_TO = 13, SAVE = 14, RESTORE = 15, TRANSLATE = 16,
  SCALE = 17, ROTATE = 18, GRADIENT_FILL_STYLE = 21, GRADIENT_LINE_STYLE = 22;

const css = (color: number, alpha: number): string => `rgba(${(color >> 16) & 255},${(color >> 8) & 255},${color & 255},${alpha})`;

/** Draws one layer's commands into a 2D context whose transform already maps world units to its pixels. */
export function replay(ctx: CanvasRenderingContext2D, layer: DrawnLayer): void {
  const b = layer.commandBuffer as number[];
  ctx.beginPath();
  for (let i = 0; i < b.length; i++) {
    switch (b[i]) {
      case ARC: ctx.arc(b[i + 1], b[i + 2], b[i + 3], b[i + 4], b[i + 5], !!b[i + 6]); i += 7; break;
      case LINE_STYLE: ctx.lineWidth = b[i + 1]; ctx.strokeStyle = css(b[i + 2], b[i + 3]); i += 3; break;
      case FILL_STYLE: ctx.fillStyle = css(b[i + 1], b[i + 2]); i += 2; break;
      case BEGIN_PATH: ctx.beginPath(); break;
      case CLOSE_PATH: ctx.closePath(); break;
      case FILL_PATH: ctx.fill(); break;
      case STROKE_PATH: ctx.stroke(); break;
      case FILL_RECT: ctx.fillRect(b[i + 1], b[i + 2], b[i + 3], b[i + 4]); i += 4; break;
      case FILL_TRIANGLE:
      case STROKE_TRIANGLE:
        ctx.beginPath();
        ctx.moveTo(b[i + 1], b[i + 2]);
        ctx.lineTo(b[i + 3], b[i + 4]);
        ctx.lineTo(b[i + 5], b[i + 6]);
        ctx.closePath();
        if (b[i] === FILL_TRIANGLE) ctx.fill();
        else ctx.stroke();
        i += 6;
        break;
      case LINE_TO: ctx.lineTo(b[i + 1], b[i + 2]); i += 2; break;
      case MOVE_TO: ctx.moveTo(b[i + 1], b[i + 2]); i += 2; break;
      case LINE_FX_TO: ctx.lineTo(b[i + 1], b[i + 2]); i += 5; break;
      case MOVE_FX_TO: ctx.moveTo(b[i + 1], b[i + 2]); i += 5; break;
      case SAVE: ctx.save(); break;
      case RESTORE: ctx.restore(); break;
      case TRANSLATE: ctx.translate(b[i + 1], b[i + 2]); i += 2; break;
      case SCALE: ctx.scale(b[i + 1], b[i + 2]); i += 2; break;
      case ROTATE: ctx.rotate(b[i + 1]); i += 1; break;
      case GRADIENT_FILL_STYLE: i += 5; break;
      case GRADIENT_LINE_STYLE: i += 6; break;
      default: break;
    }
  }
}

/** x0, y0, x1, y1, width, colour, alpha for each stroked piece of a layer: a rope line, as the scene strung it. */
export function strokes(layer: DrawnLayer, out: number[]): void {
  const b = layer.commandBuffer as number[];
  let width = 1;
  let color = 0xffffff;
  let alpha = 1;
  let path: number[] = [];
  let closed = false;
  for (let i = 0; i < b.length; i++) {
    switch (b[i]) {
      case ARC: i += 7; break;
      case LINE_STYLE: width = b[i + 1]; color = b[i + 2]; alpha = b[i + 3]; i += 3; break;
      case FILL_STYLE: i += 2; break;
      case BEGIN_PATH: path = []; closed = false; break;
      case CLOSE_PATH: closed = true; break;
      case STROKE_PATH:
        for (let k = 3; k < path.length; k += 3) {
          if (path[k + 2]) out.push(path[k - 3], path[k - 2], path[k], path[k + 1], width, color, alpha);
        }
        if (closed && path.length >= 6) out.push(path[path.length - 3], path[path.length - 2], path[0], path[1], width, color, alpha);
        break;
      case FILL_RECT: i += 4; break;
      case FILL_TRIANGLE:
      case STROKE_TRIANGLE: i += 6; break;
      case LINE_TO: path.push(b[i + 1], b[i + 2], path.length ? 1 : 0); i += 2; break;
      case MOVE_TO: path.push(b[i + 1], b[i + 2], 0); i += 2; break;
      case LINE_FX_TO: path.push(b[i + 1], b[i + 2], 1); i += 5; break;
      case MOVE_FX_TO: path.push(b[i + 1], b[i + 2], 0); i += 5; break;
      case TRANSLATE:
      case SCALE: i += 2; break;
      case ROTATE: i += 1; break;
      case GRADIENT_FILL_STYLE: i += 5; break;
      case GRADIENT_LINE_STYLE: i += 6; break;
      default: break;
    }
  }
}

/** A square picture of the ground round a point, redrawn from the scene's layers as that point moves. */
export class GroundOverlay {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  /** World x and y of the picture's corner, and its side in world units. */
  x = 0;
  y = 0;
  span: number;
  /** Counts up each time the picture changes, so the texture is only sent to the GPU when it has. */
  version = 0;
  /** Milliseconds the last redraw took. */
  drawMs = 0;

  constructor(readonly pixels: number, span: number) {
    this.span = span;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = pixels;
    this.ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D;
  }

  draw(cx: number, cy: number, layers: readonly DrawnLayer[]): void {
    const started = performance.now();
    const texel = this.span / this.pixels;
    // Held to whole texels, so the picture does not shimmer as she moves.
    this.x = Math.round((cx - this.span / 2) / texel) * texel;
    this.y = Math.round((cy - this.span / 2) / texel) * texel;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.pixels, this.pixels);
    const sorted = layers.filter((l) => l.visible && l.alpha > 0.01 && l.commandBuffer.length > 0).sort((a, b) => a.depth - b.depth);
    for (const layer of sorted) {
      ctx.save();
      ctx.setTransform(1 / texel, 0, 0, 1 / texel, -this.x / texel, -this.y / texel);
      ctx.globalAlpha = layer.alpha;
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'miter';
      replay(ctx, layer);
      ctx.restore();
    }
    this.version++;
    this.drawMs = performance.now() - started;
  }
}
