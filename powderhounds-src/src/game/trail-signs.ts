// The posted trail signs in the scene. In the field view each is a small standing sign whose fingers point the way
// the trails run. Under the follow cameras the solid posts and boards are part of the mountain (terrain3d/signposts.ts)
// and this lays their writing on them. Either way a trail that is shut shows it on its own board.

import Phaser from 'phaser';
import type { RouteClosure, Signpost } from '../sim/wayfinding';
import { signposts } from '../sim/wayfinding';
import { SUPERSAMPLE } from './art/atlas';
import type { BoardList, BoardSheet, BoardView, FieldSign } from './sign-boards';
import { FIELD_TAG, SIGN_SHEET, boardSheet, emitBoards, fieldSign, paintBoardSheet, paintFieldSign, paintFieldTag } from './sign-boards';

type Img = Phaser.GameObjects.Image;

const KEY = 'trail-signs';
const TAG = 'closed-tag';
const GUTTER = 4;
/** The widest the picture of all the standing signs is let get, in pixels. */
const SHEET_WIDTH = 1400;

/** As much of the follow camera's renderer as the signs use. */
export interface BoardRenderer {
  lost: boolean;
  sprites: BoardList;
  setSheet(which: number, source: TexImageSource): void;
}

export class TrailSigns {
  private readonly signs: { post: Signpost; layout: FieldSign; img: Img }[] = [];
  private readonly tags = new Map<string, Img>();
  private readonly sheet: BoardSheet = boardSheet();
  private boards: HTMLCanvasElement | null = null;
  private readonly sent = new WeakSet<object>();
  /** Faces laid on boards in the last follow-camera frame. */
  faces = 0;

  /** `adopt` is given each standing sign, for the scene to fade with its other fine detail and to hide under a solid view. */
  constructor(private readonly scene: Phaser.Scene, adopt: (img: Img) => void) {
    const layouts = signposts().map(fieldSign);
    const S = SUPERSAMPLE;
    // One picture for all of them, packed in rows: the tag first, then each sign.
    const boxes = [{ name: TAG, w: FIELD_TAG.w * S, h: FIELD_TAG.h * S }, ...layouts.map((l) => ({ name: l.post.id, w: l.w * S, h: l.h * S }))];
    const slots = new Map<string, { x: number; y: number; w: number; h: number }>();
    let x = GUTTER;
    let y = GUTTER;
    let row = 0;
    let width = 0;
    for (const box of boxes) {
      if (x > GUTTER && x + box.w + GUTTER > SHEET_WIDTH) {
        x = GUTTER;
        y += row + GUTTER;
        row = 0;
      }
      slots.set(box.name, { x, y, w: box.w, h: box.h });
      x += box.w + GUTTER;
      row = Math.max(row, box.h);
      width = Math.max(width, x);
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = y + row + GUTTER;
    const c = canvas.getContext('2d') as CanvasRenderingContext2D;
    const paint = (name: string, ox: number, oy: number, draw: () => void): void => {
      const slot = slots.get(name) as { x: number; y: number };
      c.save();
      c.translate(slot.x + ox * S, slot.y + oy * S);
      c.scale(S, S);
      draw();
      c.restore();
    };
    paint(TAG, 0, 0, () => paintFieldTag(c));
    for (const layout of layouts) paint(layout.post.id, layout.foot.x, layout.foot.y, () => paintFieldSign(c, layout));
    if (scene.textures.exists(KEY)) scene.textures.remove(KEY);
    const texture = scene.textures.addCanvas(KEY, canvas);
    if (!texture) throw new Error('Trail sign texture failed');
    for (const [name, slot] of slots) texture.add(name, 0, slot.x, slot.y, slot.w, slot.h);

    for (const layout of layouts) {
      const { pos } = layout.post;
      const img = scene.add.image(pos.x, pos.y, KEY, layout.post.id).setOrigin(layout.foot.x / layout.w, layout.foot.y / layout.h).setScale(1 / S).setDepth(pos.y);
      adopt(img);
      this.signs.push({ post: layout.post, layout, img });
    }
    // Developer instrumentation for the browser checks: where the signs stand and what they show. Nothing of the mission.
    if (import.meta.env.DEV) {
      (window as unknown as { __powderhoundsSigns?: object }).__powderhoundsSigns = { info: () => this.info(), faces: () => this.faces };
    }
  }

  /** Hangs a CLOSED tag on every finger whose trail is shut, and takes it down when the trail reopens. */
  sync(closures: readonly RouteClosure[]): void {
    const shut = new Set(closures.map((c) => c.edgeId));
    for (const { post, layout, img } of this.signs) {
      for (const finger of layout.fingers) {
        const id = `${post.id}/${finger.blade.edgeId}`;
        let tag = this.tags.get(id);
        const on = shut.has(finger.blade.edgeId) && img.visible;
        if (!tag) {
          if (!on) continue;
          tag = this.scene.add.image(post.pos.x + finger.tag.x, post.pos.y + finger.tag.y, KEY, TAG).setScale(1 / SUPERSAMPLE).setDepth(post.pos.y + 0.5);
          this.tags.set(id, tag);
        }
        tag.setVisible(on);
        if (!on) continue;
        tag.setAlpha(img.alpha);
        if (tag.cameraFilter !== img.cameraFilter) tag.cameraFilter = img.cameraFilter;
      }
    }
  }

  /** The follow camera's frame: the writing for every board near whoever it follows. */
  mirror(renderer: BoardRenderer, view: BoardView): void {
    this.faces = 0;
    if (renderer.lost) return;
    if (!this.sent.has(renderer)) {
      if (!this.boards) {
        this.boards = document.createElement('canvas');
        paintBoardSheet(this.boards, this.sheet);
      }
      renderer.setSheet(SIGN_SHEET, this.boards);
      this.sent.add(renderer);
    }
    this.faces = emitBoards(renderer.sprites, this.sheet, view);
  }

  /** For the browser checks: where each sign stands and which of its boards read CLOSED. */
  info(): { id: string; x: number; y: number; visible: boolean; boards: number; closed: string[] }[] {
    return this.signs.map(({ post, img }) => ({
      id: post.id,
      x: post.pos.x,
      y: post.pos.y,
      visible: img.visible && img.alpha > 0.01,
      boards: post.blades.length,
      closed: post.blades.filter((b) => this.tags.get(`${post.id}/${b.edgeId}`)?.visible).map((b) => b.edgeId),
    }));
  }
}
