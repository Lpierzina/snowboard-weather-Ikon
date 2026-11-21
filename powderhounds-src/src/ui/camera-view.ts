// The Patrol Camera's panel. The director in app/camera.ts says which still is up; this file
// owns the elements, loads each photo the first time it is wanted, and crossfades between two
// stacked images so a change never blanks the frame.
//
// The panel is built once and then only patched, so its buttons keep their identity and its
// box never changes size: the photo's aspect ratio is reserved in CSS whether or not an image
// has arrived, and a photo that cannot be loaded is replaced by the subject's game icon and
// the same status text.

import type { CameraFrame, CameraSubject } from '../app/camera';
import type { IconName } from './icons';
import { ICON } from './icons';

/** Built photo URLs by path. Vite fingerprints each file into the build's assets folder. */
const FILES = import.meta.glob<string>('../assets/camera/*.webp', { eager: true, query: '?url', import: 'default' });

export function shotUrl(file: string): string | null {
  return file === '' ? null : (FILES[`../assets/camera/${file}`] ?? null);
}

/** The existing game icon for each subject: a roster portrait where there is one, a tool icon where there is not. */
const FALLBACK: Record<CameraSubject, { portrait?: string; icon?: IconName }> = {
  lead: { portrait: 'lead' },
  moxie: { portrait: 'moxie' },
  tomas: { portrait: 'tomas' },
  ines: { portrait: 'ines' },
  helicopter: { portrait: 'flight' },
  drone: { portrait: 'drone' },
  cannon: { icon: 'ridge-cannon' },
  probe: { icon: 'probe' },
  group: { icon: 'group' },
};

/** Height of the compact card, and of the caption row under a photo. Both match hud.css. */
export const CAMERA_CARD_H = 52;
/** The shorter panel a wide screen falls back to when the crew column leaves less room: the photo is cropped, not squeezed. */
export const CAMERA_SHORT_H = 164;
const CAPTION_ROW_H = 56;

/** Height of the photo panel at a given width: frame, a 16:9 photo, the caption row. */
export function cameraPanelHeight(width: number): number {
  return Math.ceil(((width - 12) * 9) / 16) + CAPTION_ROW_H + 16;
}

export type CameraForm = 'full' | 'compact' | 'none';

export interface CameraPlacement {
  form: CameraForm;
  /** The panel, or the compact card, in HUD pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Compact card with room for the thumbnail only. */
  thumbOnly: boolean;
  /** Where the photo opens from a compact card, in HUD pixels. */
  sheet: { x: number; y: number; w: number } | null;
}

export class CameraView {
  private readonly section: HTMLElement;
  private readonly card: HTMLButtonElement;
  private readonly thumb: HTMLImageElement;
  private readonly sheet: HTMLElement;
  private readonly photo: HTMLButtonElement;
  private readonly layers: [HTMLImageElement, HTMLImageElement];
  private readonly caption: HTMLButtonElement;
  private readonly icons: HTMLElement[];
  private readonly texts: Record<'name' | 'status' | 'why' | 'tag' | 'cardName' | 'cardStatus' | 'missName' | 'missStatus', HTMLElement>;
  private readonly failed = new Set<string>();
  private readonly fetched = new Set<string>();
  private front = 0;
  private wanted = '';
  private token = 0;
  private missing = false;
  private iconFor: CameraSubject | null = null;
  private placed = '';
  private readonly last = new Map<Element, string>();

  constructor(private readonly slot: HTMLElement) {
    slot.hidden = true;
    slot.innerHTML = `<section class="cam" aria-label="Patrol Camera: illustrative stills, not a live feed">
      <button type="button" class="cam__card" data-act="cam-toggle" aria-expanded="false">
        <span class="cam__thumb"><img alt="" decoding="async" draggable="false" hidden><span class="cam__icon"></span><i class="cam__dot"></i></span>
        <span class="cam__brief"><b></b><span></span></span>
        <span class="cam__chev">${ICON.camera}</span>
      </button>
      <div class="cam__sheet">
        <button type="button" class="cam__photo" data-act="cam-next">
          <img class="cam__img" alt="" decoding="async" draggable="false">
          <img class="cam__img" alt="" decoding="async" draggable="false">
          <span class="cam__missing"><span class="cam__icon"></span><b></b><span></span></span>
          <span class="cam__label">${ICON.camera}Patrol Camera · still</span>
          <span class="cam__tag"></span>
          <span class="cam__more">Next</span>
        </button>
        <div class="cam__row">
          <button type="button" class="cam__cap" data-act="cam-pin-shown" aria-pressed="false">
            <span class="cam__pin">${ICON.pin}</span>
            <span class="cam__text"><b class="cam__name"></b><span class="cam__status"></span><span class="cam__why"></span></span>
          </button>
          <button type="button" class="tbtn cam__close" data-act="cam-close" aria-label="Close the Patrol Camera photo">${ICON.cross}</button>
        </div>
      </div>
    </section>`;
    const q = <T extends HTMLElement>(selector: string): T => slot.querySelector(selector) as T;
    this.section = q('.cam');
    this.card = q('.cam__card');
    this.thumb = q('.cam__thumb img');
    this.sheet = q('.cam__sheet');
    this.photo = q('.cam__photo');
    this.layers = Array.from(slot.querySelectorAll<HTMLImageElement>('.cam__img')) as [HTMLImageElement, HTMLImageElement];
    this.caption = q('.cam__cap');
    this.icons = Array.from(slot.querySelectorAll<HTMLElement>('.cam__icon'));
    this.texts = {
      name: q('.cam__name'),
      status: q('.cam__status'),
      why: q('.cam__why'),
      tag: q('.cam__tag'),
      cardName: q('.cam__brief b'),
      cardStatus: q('.cam__brief span'),
      missName: q('.cam__missing b'),
      missStatus: q('.cam__missing > span:last-child'),
    };
    this.thumb.addEventListener('error', () => {
      this.thumb.hidden = true;
    });
  }

  private text(el: HTMLElement, value: string): void {
    if (this.last.get(el) === value) return;
    this.last.set(el, value);
    el.textContent = value;
  }

  private attr(el: Element, name: string, value: string): void {
    if (el.getAttribute(name) !== value) el.setAttribute(name, value);
  }

  /** Start loading a photo that is about to be wanted. */
  prefetch(file: string): void {
    const url = shotUrl(file);
    if (!url || this.fetched.has(url) || this.failed.has(url)) return;
    this.fetched.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
  }

  private setIcon(subject: CameraSubject): void {
    if (this.iconFor === subject) return;
    this.iconFor = subject;
    const f = FALLBACK[subject];
    for (const el of this.icons) {
      el.className = `cam__icon${f.portrait ? ` portrait portrait--${f.portrait}` : ' cam__icon--tool'}`;
      el.innerHTML = f.icon ? ICON[f.icon] : '';
    }
  }

  private showMissing(): void {
    this.token++;
    this.missing = true;
    this.photo.classList.add('is-missing');
    this.thumb.hidden = true;
  }

  private setShot(frame: CameraFrame): void {
    const url = shotUrl(frame.shot.file);
    const key = url ?? `missing:${frame.shot.file}`;
    if (key === this.wanted) return;
    this.wanted = key;
    if (!url || this.failed.has(url)) {
      this.showMissing();
      return;
    }
    const back = this.layers[1 - this.front];
    const token = ++this.token;
    const swap = (): void => {
      if (token !== this.token) return;
      this.front = 1 - this.front;
      this.layers[this.front].classList.add('is-on');
      this.layers[1 - this.front].classList.remove('is-on');
      this.layers[this.front].alt = frame.shot.alt;
      this.layers[1 - this.front].alt = '';
      this.missing = false;
      this.photo.classList.remove('is-missing');
      this.thumb.hidden = false;
      if (this.thumb.getAttribute('src') !== url) this.thumb.src = url;
    };
    back.onload = swap;
    back.onerror = (): void => {
      this.failed.add(url);
      if (token === this.token) this.showMissing();
    };
    this.fetched.add(url);
    if (back.getAttribute('src') === url && back.complete && back.naturalWidth > 0) swap();
    else back.src = url;
  }

  update(frame: CameraFrame, open: boolean): void {
    this.setIcon(frame.subject);
    this.setShot(frame);
    const t = this.texts;
    this.text(t.name, frame.name);
    this.text(t.status, frame.status);
    this.text(t.why, frame.why);
    this.text(t.tag, frame.tag);
    this.text(t.cardName, frame.name);
    this.text(t.cardStatus, frame.why ? `Locked: ${frame.why}` : frame.status);
    this.text(t.missName, frame.name);
    this.text(t.missStatus, frame.status);
    const said = `${frame.name}: ${frame.status}${frame.why ? `. Locked: ${frame.why}` : ''}`;
    const s = this.section;
    this.attr(s, 'data-subject', frame.subject);
    this.attr(s, 'data-state', frame.state);
    this.attr(s, 'data-mode', frame.mode);
    this.attr(s, 'data-missing', String(this.missing));
    s.classList.toggle('is-open', open);
    s.classList.toggle('has-why', frame.why !== '');
    this.slot.classList.toggle('is-open', open);
    this.attr(this.card, 'aria-expanded', String(open));
    this.attr(this.card, 'aria-label', `Patrol Camera. ${said}. ${open ? 'Close the photo' : 'Open the photo'}`);
    this.attr(this.photo, 'aria-label', `${this.missing ? 'Photo unavailable' : frame.shot.alt}. Show the next subject`);
    this.attr(this.caption, 'aria-pressed', String(frame.pinned));
    this.attr(this.caption, 'aria-label', `${said}. ${frame.pinned ? 'Unpin this photo' : 'Pin this photo'}`);
  }

  place(p: CameraPlacement): void {
    const key = `${p.form}|${p.x}|${p.y}|${p.w}|${p.h}|${p.thumbOnly}|${p.sheet ? `${p.sheet.x}|${p.sheet.y}|${p.sheet.w}` : ''}`;
    if (key === this.placed) return;
    this.placed = key;
    const slot = this.slot;
    slot.hidden = p.form === 'none';
    if (p.form === 'none') return;
    slot.style.left = `${p.x}px`;
    slot.style.top = `${p.y}px`;
    slot.style.width = `${p.w}px`;
    slot.style.height = `${p.h}px`;
    this.section.className = `cam cam--${p.form}${p.thumbOnly ? ' cam--thumb' : ''}${this.section.classList.contains('is-open') ? ' is-open' : ''}${this.section.classList.contains('has-why') ? ' has-why' : ''}`;
    const sheet = this.sheet.style;
    if (p.form === 'compact' && p.sheet) {
      sheet.left = `${p.sheet.x - p.x}px`;
      sheet.top = `${p.sheet.y - p.y}px`;
      sheet.width = `${p.sheet.w}px`;
    } else {
      sheet.left = sheet.top = sheet.width = '';
    }
  }

  /** For the browser checks: what is on screen. */
  get info(): { missing: boolean; failed: number; fetched: number } {
    return { missing: this.missing, failed: this.failed.size, fetched: this.fetched.size };
  }
}
