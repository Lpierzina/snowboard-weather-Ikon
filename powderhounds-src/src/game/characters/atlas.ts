import type Phaser from 'phaser';
import { drawDog, type DogPose } from './dog-art';
import { CHARACTER_ATLAS as A, DOG_CLIPS, RIDER_CLIPS, characterColor } from './manifest';
import { directionAngle, directionIndex } from './pose';
import { drawRider, lookStamp, type RiderFit, type RiderLook, type RiderPose } from './rider-art';
import { drawnAs, leadAppearance, type LeadAppearance } from './appearance';
import type { RiderShape } from '../chase/rider-mesh';

type Img = Phaser.GameObjects.Image;
type Look = RiderLook | 'moxie';
type Gear = 'foot' | 'ski' | 'board';
const S = A.resolution;
const W = A.logicalWidth * S;
const H = A.logicalHeight * S;
const PAD = 2; // transparent gutter for linear filtering
const OX = A.anchorX / A.logicalWidth;
const OY = A.anchorY / A.logicalHeight;

interface Slot {
  id: string;
  x: number;
  y: number;
  stamp: string;
  sample: number;
  state: string;
}

/**
 * One fixed slot per rendered actor; poses are rasterized from the bundled art rigs on demand.
 * The existing Phaser Images keep their origin, y order and terrain-occlusion registration.
 * No frame accumulation, texture churn, runtime network I/O, or independent animation clock.
 */
export class CharacterAtlas {
  private readonly texture: Phaser.Textures.CanvasTexture;
  private readonly slots = new Map<Img, Slot>();
  private dirty = false;
  private time = 0;
  /** The time unstepped, and a count of frames: what a solid figure is posed from (see `shape`). */
  private now = 0;
  private tick = 0;
  private readonly shapes = new Map<Img, RiderShape & { tick: number }>();
  private reduced = false;
  private icon = false;
  private painted = 0;
  private paintMs = 0;
  private uploadMs = 0;

  constructor(textures: Phaser.Textures.TextureManager, count: number) {
    const texture = textures.createCanvas(A.key, (W + PAD) * A.columns, (H + PAD) * Math.ceil(count / A.columns));
    if (!texture) throw new Error('Could not allocate the character atlas');
    this.texture = texture;
    for (let i = 0; i < count; i++) {
      texture.add(String(i), 0, (i % A.columns) * (W + PAD), Math.floor(i / A.columns) * (H + PAD), W, H);
    }
  }

  begin(time: number, reduced: boolean, icon: boolean, low: boolean): void {
    // Sample animation and body shape at a common cadence to coalesce GPU uploads.
    const hz = low ? 12 : 20;
    this.time = Math.floor(time * hz) / hz;
    this.now = time;
    this.tick++;
    this.reduced = reduced;
    this.icon = icon;
    this.painted = this.paintMs = this.uploadMs = 0;
  }

  rider(img: Img, look: RiderLook, gear: Gear, angle: number, pose: RiderPose, lean = 0, fraction?: number, fit?: RiderFit): void {
    const [first, last, fps] = RIDER_CLIPS[pose];
    const m = fit?.motion;
    // Each motion value is stepped only as finely as it can be seen, so a held tuck or a long flight repaints rarely.
    const fitKey = fit ? [fit.scale, fit.skiHalf, fit.skiLead, fit.skiFan * 10, fit.stance, fit.pace * 3,
      ...(m ? [m.tuck * 2, m.side, m.pitch * 3, m.gather * 1.5, m.press * 2, (m.grab ?? 0) * 2, (m.spread ?? 0) * 2, (m.tweak ?? 0) * 2] : [])]
      .map((n) => Math.round(n * 4)).join('/') : '';
    const frames = last - first + 1;
    const slot = this.slots.get(img);
    const cycle = this.reduced ? 0 : fraction === undefined ? ((this.now * fps + Number(slot?.id ?? 0) * 2.71) / frames) % 1 : Math.min(0.999, Math.max(0, fraction));
    this.shapes.set(img, { look, gear, angle, pose, phase: cycle, lean: Math.min(1, Math.max(-1, lean)), fit, tick: this.tick });
    this.draw(img, look, angle, pose, first, last, fps, fraction, lean, `${gear}/${fitKey}`,
      (c, a, p, l) => drawRider(c, look, gear, a, pose, p, l, fit));
  }

  /**
   * The rider this image was posed as this frame, exactly as asked for: the angle unrounded and the cycle unstepped.
   * The follow camera builds its solid figures from it. Null for an image that was not posed as a rider this frame.
   */
  /** Every image posed as a rider this frame. */
  *posed(): IterableIterator<Img> {
    if (this.icon) return;
    for (const [img, shape] of this.shapes) if (shape.tick === this.tick) yield img;
  }

  shape(img: Img): RiderShape | null {
    const shape = this.shapes.get(img);
    return shape && shape.tick === this.tick && !this.icon ? shape : null;
  }

  dog(img: Img, angle: number, pose: DogPose, fraction?: number): void {
    const [first, last, fps] = DOG_CLIPS[pose];
    this.draw(img, 'moxie', angle, pose, first, last, fps, fraction, 0, '', (c, a, p) => drawDog(c, a, pose, p));
  }

  private draw(
    img: Img, look: Look, angle: number, pose: string, first: number, last: number, fps: number,
    fraction: number | undefined, lean: number, gear: string,
    paint: (ctx: CanvasRenderingContext2D, angle: number, phase: number, lean: number) => void,
  ): void {
    let slot = this.slots.get(img);
    if (!slot) {
      const i = this.slots.size;
      slot = { id: String(i), x: (i % A.columns) * (W + PAD), y: Math.floor(i / A.columns) * (H + PAD), stamp: '', sample: -1, state: '' };
      this.slots.set(img, slot);
    }
    // A vehicle can temporarily use a different Phaser texture on the very same Image.
    if (img.texture !== this.texture) img.setTexture(A.key, slot.id).setOrigin(OX, OY);
    // The Lead's key names which Lead: a frame drawn as one is never shown as the other.
    const who = lookStamp(look);
    const state = `${who}/${gear.charAt(0)}/${pose}/${this.icon}/${this.reduced}`;
    if (slot.sample === this.time && slot.state === state) return;
    slot.sample = this.time;
    slot.state = state;
    const dir = directionIndex(angle);
    const frames = last - first + 1;
    const elapsed = Math.floor(this.time * fps + Number(slot.id) * 2.71);
    const frame = this.reduced ? first : first + (fraction === undefined ? elapsed % frames : Math.min(frames - 1, Math.floor(fraction * frames)));
    const edge = Math.round(lean * 10);
    const stamp = this.icon ? `${who}/icon/${typeof look === 'number' ? Math.round(dir / 4) % 8 : 0}`
      : `${who}/${gear}/${pose}/${dir}/${frame}/${edge}`;
    if (slot.stamp === stamp) return;
    const began = performance.now();
    const c = this.texture.context;
    c.save();
    c.beginPath();
    c.rect(slot.x, slot.y, W, H);
    c.clip();
    c.clearRect(slot.x, slot.y, W, H);
    c.translate(slot.x + A.anchorX * S, slot.y + A.anchorY * S);
    c.scale(S, S);
    if (this.icon) drawMapIcon(c, look, directionAngle(Math.round(dir / 4) * 4));
    else paint(c, directionAngle(dir), (frame - first) / frames, edge / 10);
    c.restore();
    slot.stamp = stamp;
    this.dirty = true;
    this.painted++;
    this.paintMs += performance.now() - began;
  }

  flush(): void {
    if (!this.dirty) return;
    const began = performance.now();
    this.texture.refresh();
    this.uploadMs = performance.now() - began;
    this.dirty = false;
  }

  info(): { painted: number; paintMs: number; uploadMs: number; icon: boolean; bytes: number } {
    return { painted: this.painted, paintMs: this.paintMs, uploadMs: this.uploadMs, icon: this.icon, bytes: this.texture.width * this.texture.height * 4 };
  }
}

function drawMapIcon(c: CanvasRenderingContext2D, look: Look, angle: number): void {
  const radius = typeof look === 'number' ? 14 : 19;
  c.translate(0, -radius);
  c.beginPath();
  c.arc(0, 0, radius, 0, Math.PI * 2);
  c.fillStyle = '#172943';
  c.fill();
  c.lineWidth = 2.8;
  c.strokeStyle = '#eef5ff';
  c.stroke();
  c.fillStyle = characterColor(look);
  if (look === 'lead' || look === 'tomas') {
    c.fillRect(-3, -9, 6, 18);
    c.fillRect(-9, -3, 18, 6);
  } else if (look === 'moxie') {
    for (const [x, y, r] of [[0, 3.5, 6], [-7.5, -2, 2.8], [-3.3, -7, 2.8], [3.3, -7, 2.8], [7.5, -2, 2.8]]) {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
  } else if (look === 'ines') {
    c.beginPath();
    c.roundRect(-10, 2, 20, 6, 3);
    c.fill();
    c.fillRect(-8, -4, 17, 5);
    c.beginPath();
    c.moveTo(-2, -4);
    c.lineTo(-2, -9);
    c.lineTo(4, -9);
    c.lineTo(9, -4);
    c.fill();
  } else {
    c.rotate(angle);
    c.beginPath();
    c.moveTo(radius * 0.72, 0);
    c.lineTo(-radius * 0.46, -radius * 0.53);
    c.lineTo(-radius * 0.28, 0);
    c.lineTo(-radius * 0.46, radius * 0.53);
    c.closePath();
    c.fill();
  }
}

const portraits = new Map<string, string>();

/**
 * The HUD uses the same outfit, lighting and rig as the snowfield, cached across restarts. The Lead's portrait is
 * of the Lead as chosen, or as `as` asks (the two cards on the title screen show both).
 */
export function characterPortrait(look: Look, as?: LeadAppearance): string {
  if (look === 'lead' && as && as !== leadAppearance()) return drawnAs(as, () => characterPortrait(look));
  const key = lookStamp(look);
  const cached = portraits.get(key);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const c = canvas.getContext('2d')!;
  if (look === 'moxie') {
    c.translate(22, 107);
    c.scale(2.64, 2.64);
    drawDog(c, 0.34, 'stand', 0);
  } else {
    c.translate(47, 170);
    c.scale(2.92, 2.92);
    drawRider(c, look, 'foot', Math.PI / 3, 'stand', 0, 0);
  }
  const url = `url(${canvas.toDataURL('image/png')})`;
  portraits.set(key, url);
  return url;
}
