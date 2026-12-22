import { XB } from './gamepad';

/**
 * Controller navigation of the DOM interface: the opening screen, every overlay and, while the player is browsing
 * it, the HUD itself.
 *
 * Nothing here knows what a control does. The navigator moves the browser's real focus between the controls that are
 * on screen, and A calls `click()` on the focused one, so a press arrives at the same handler as a mouse click or a
 * tap. A slider is stepped and then told about it with the `input` event a drag would have sent. No keyboard event
 * is ever made up.
 *
 * The HUD is redrawn every frame and patched in place, so a class or an attribute put on a control from here would
 * be wiped by the next frame. The focus is therefore the browser's own, drawn by CSS under `html[data-input=gamepad]`,
 * and `refresh()` puts it back when a redraw removes the control that had it.
 */

export type PadDir = 'up' | 'down' | 'left' | 'right';
export type PadFocusKind = 'button' | 'switch' | 'slider' | 'select' | 'link' | 'text';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What is remembered about the focused control, so it can be found again after a redraw or on the way back to a menu. */
export interface FocusMemo {
  sig: string;
  /** Which of the controls sharing `sig` it was, in document order. */
  nth: number;
  /** Where it stood among all the controls, for when it is gone and its neighbour has to do. */
  index: number;
}

/** The part of an element `signature` and `focusKind` read. An HTMLElement fits; so does a plain object in a test. */
export interface ControlLike {
  tagName: string;
  id: string;
  dataset: Readonly<Record<string, string | undefined>>;
  getAttribute(name: string): string | null;
}

export interface PadNavigatorOptions {
  /**
   * Where browsing starts when a scope holds one, most wanted first: the body of the panel for whatever was just
   * picked on the map, rather than its close button or the first button of the top bar. Tried after `[data-pad-default]`.
   */
  prefer?: readonly string[];
  /** Right stick at full deflection, in CSS pixels a second. */
  scrollSpeed?: number;
}

const CONTROLS = 'button, a[href], input, select, textarea, summary, [tabindex]';
/** Space kept between the focused control and the edge of the sheet it scrolled in. */
const MARGIN = 24;
/** A press of up or down that has run out of controls, or whose next control is far off, reads on by this much of a sheet. */
const PAGE = 0.8;
/** How far past the edge of the sheet, in sheets, the next control has to be before a press scrolls instead of jumping to it. */
const FAR = 0.5;
/** Changes with the state of a control rather than with which control it is. */
const VOLATILE = new Set(['value']);

export function padDir(button: number): PadDir | null {
  return button === XB.up ? 'up' : button === XB.down ? 'down' : button === XB.left ? 'left' : button === XB.right ? 'right' : null;
}

/** The next index in a list that runs round at both ends. -1 for an empty list. */
export function wrapIndex(count: number, index: number, delta: number): number {
  return count <= 0 ? -1 : (((index + delta) % count) + count) % count;
}

/**
 * Identifies a control across redraws: its tag, id, name and data attributes, without the ones that record its state.
 * Two buttons for different zones differ; the same toggle before and after it is flipped does not.
 */
export function signature(el: ControlLike): string {
  const data = Object.keys(el.dataset)
    .filter((k) => !VOLATILE.has(k) && el.dataset[k] !== undefined)
    .sort()
    .map((k) => `${k}=${el.dataset[k]}`)
    .join('&');
  return `${el.tagName.toLowerCase()}#${el.id}@${el.getAttribute('name') ?? ''}?${data}`;
}

/**
 * Where the remembered control is in a fresh list of signatures. The same control if it is there; failing that the
 * nearest one with the same signature. With `loose`, the control now standing where it stood. -1 otherwise.
 */
export function locate(sigs: readonly string[], memo: FocusMemo, loose = false): number {
  let seen = 0;
  let last = -1;
  for (let i = 0; i < sigs.length; i++) {
    if (sigs[i] !== memo.sig) continue;
    if (seen === memo.nth) return i;
    seen++;
    last = i;
  }
  if (last >= 0) return last;
  return loose && sigs.length > 0 ? Math.min(Math.max(memo.index, 0), sigs.length - 1) : -1;
}

/**
 * The control beside `from` in the same row, to the left (-1) or the right (1): the nearest one whose height overlaps
 * it by at least half. -1 when the row ends there.
 */
export function rowNeighbour(boxes: readonly Box[], from: number, dir: -1 | 1): number {
  const a = boxes[from];
  if (!a) return -1;
  const centre = (a.left + a.right) / 2;
  let best = -1;
  let bestGap = Infinity;
  for (let i = 0; i < boxes.length; i++) {
    if (i === from) continue;
    const b = boxes[i];
    const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (overlap < 0.5 * Math.min(a.bottom - a.top, b.bottom - b.top)) continue;
    const gap = ((b.left + b.right) / 2 - centre) * dir;
    if (gap > 0.5 && gap < bestGap) {
      best = i;
      bestGap = gap;
    }
  }
  return best;
}

/**
 * Up or down from control `from`: the next control in order, stepping over the rest of a radio group laid out as one
 * row and onto the checked option of the next such row, so each row is one stop, as it is one Tab stop. `group[i]`
 * names the row control i is in, null for none; `checked[i]` is whether it is its row's checked option. The index may
 * fall off either end, for the caller to run round.
 */
export function stepOverRows(group: readonly (string | null)[], checked: readonly boolean[], from: number, step: 1 | -1): number {
  let to = from + step;
  const own = group[from];
  if (own !== null && own !== undefined) while (to >= 0 && to < group.length && group[to] === own) to += step;
  if (to < 0 || to >= group.length) return to;
  const land = group[to];
  if (land === null || land === undefined) return to;
  const at = checked.findIndex((on, k) => on && group[k] === land);
  return at >= 0 ? at : to;
}

/** A slider's value one step along, kept on the step grid, inside the range and free of floating-point dust. */
export function stepValue(value: number, min: number, max: number, step: number, dir: -1 | 1): number {
  const size = step > 0 ? step : (max - min) / 20 || 1;
  const decimals = (n: number): number => (String(n).split('.')[1] ?? '').length;
  const next = min + (Math.round((value - min) / size) + dir) * size;
  return Number(Math.min(max, Math.max(min, next)).toFixed(Math.min(10, Math.max(decimals(size), decimals(min)))));
}

/** How far a sheet has to scroll for `box` to sit inside `view` with `margin` to spare. 0 when it already does. */
export function revealDelta(box: Box, view: Box, margin = MARGIN): number {
  const top = view.top + margin;
  const bottom = view.bottom - margin;
  if (box.top < top || box.bottom - box.top > bottom - top) return box.top - top;
  return box.bottom > bottom ? box.bottom - bottom : 0;
}

/** What left and right, and A, mean on a control. Drives the `data-pad-focus` attribute the legend is styled from. */
export function focusKind(el: ControlLike): PadFocusKind {
  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute('type') ?? '').toLowerCase();
  const role = el.getAttribute('role');
  if (role === 'slider' || (tag === 'input' && type === 'range')) return 'slider';
  if (tag === 'select') return 'select';
  if (role === 'switch' || (tag === 'input' && (type === 'checkbox' || type === 'radio'))) return 'switch';
  if (tag === 'a') return 'link';
  if (tag === 'textarea' || (tag === 'input' && !['button', 'submit', 'reset', 'image'].includes(type))) return 'text';
  return 'button';
}

/**
 * The controller button that does what a keyboard key does, for the keys that have one. Keys reached through the
 * D-pad Up commands menu instead (G, U, H, F, P, C and the ability numbers) are not here: their hint simply goes.
 */
export const PAD_KEYS: Readonly<Record<string, string>> = {
  M: 'View',
  Space: 'Menu',
  E: 'A',
  Esc: 'B',
  B: 'LT',
  V: 'L3',
  C: 'R3',
  R: 'X',
  T: 'Y',
  Y: 'D-pad ↓',
  WASD: 'LS',
  arrows: 'LS',
};

/** A controller button as it is drawn in a prompt. The same markup as the legend's, so one style covers both. */
export function padGlyph(button: string, cls = ''): string {
  return button.split('/').map((part) => {
    const face = /^[ABXY]$/.test(part) ? ` xbox-key--${part.toLowerCase()}` : '';
    return `<kbd class="xbox-key${face}${cls ? ` ${cls}` : ''}">${part}</kbd>`;
  }).join('');
}

/**
 * A key hint that follows the input in use without a redraw: the key, and beside it the controller button that does
 * the same. CSS under `html[data-input=gamepad]` shows one or the other. A key with no button of its own just hides.
 */
export function keyHint(key: string): string {
  const button = PAD_KEYS[key];
  return `<kbd>${key}</kbd>${button ? padGlyph(button, 'if-pad') : ''}`;
}

const boxOf = (el: Element): Box => el.getBoundingClientRect();

/** Tells one menu from the next when the redraw has reused the same element for both. */
function scopeKey(root: HTMLElement): string {
  return root.dataset.padScope || root.id || root.getAttribute('aria-labelledby') || root.className;
}

/** The nearest box around `el` that scrolls up and down and has something to scroll, no further out than `root`. */
function scrollerOf(el: Element, root: Element): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight + 1) {
      const flow = getComputedStyle(p).overflowY;
      if (flow === 'auto' || flow === 'scroll') return p;
    }
    if (p === root) break;
  }
  return null;
}

/**
 * For each control, the radio group it is an option of when that group is laid out as one row (the title screen's
 * Lead cards and kit rows), by a name of its own; null otherwise. A group stacked down the page is left as it is.
 */
function radioRows(controls: readonly HTMLElement[]): (string | null)[] {
  const names = new Map<Element, string | null>();
  return controls.map((el) => {
    if (el.getAttribute('role') !== 'radio') return null;
    const group = el.closest('[role="radiogroup"]');
    if (!group) return null;
    if (!names.has(group)) {
      const boxes = controls.filter((c) => c.getAttribute('role') === 'radio' && c.closest('[role="radiogroup"]') === group).map(boxOf);
      const one = boxes.every((b) => Math.min(b.bottom, boxes[0].bottom) - Math.max(b.top, boxes[0].top) >= 0.5 * Math.min(b.bottom - b.top, boxes[0].bottom - boxes[0].top));
      names.set(group, one ? `row${names.size}` : null);
    }
    return names.get(group) ?? null;
  });
}

function usable(el: HTMLElement): boolean {
  // Out of the tab order is out of reach, except an option of a radio group: the group is one Tab stop and the
  // arrow keys go between its options, so the controller goes between them too.
  if (!el.isConnected || (el.tabIndex < 0 && el.getAttribute('role') !== 'radio') || el.matches(':disabled')) return false;
  if (el instanceof HTMLInputElement && el.type === 'hidden') return false;
  if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  if (el.getClientRects().length === 0) return false;
  if (typeof el.checkVisibility === 'function' && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
  const style = getComputedStyle(el);
  // A panel that has stepped back is faded out and takes no pointer; it takes no controller either.
  return style.visibility === 'visible' && style.pointerEvents !== 'none';
}

export class PadNavigator {
  private root: HTMLElement | null = null;
  private key = '';
  private focused: HTMLElement | null = null;
  /** Where the focus last was in each scope, and whether that scope was a dialog. */
  private readonly memos = new Map<string, FocusMemo & { modal: boolean }>();
  private readonly prefer: readonly string[];
  private readonly scrollSpeed: number;
  /** The scope is new and nothing in it has been given the focus yet: it may not have drawn its controls. */
  private fresh = false;
  private carry = 0;
  private wide: { key: string; el: HTMLElement | null; at: number } | null = null;

  /**
   * @param scope The element the controller is navigating this frame: the opening screen, the open overlay, the HUD
   *   while it is being browsed, or null when the controller is driving the game rather than the interface.
   */
  constructor(private readonly scope: () => HTMLElement | null, options: PadNavigatorOptions = {}) {
    this.prefer = options.prefer ?? ['.panel__scroll', '.panel'];
    this.scrollSpeed = options.scrollSpeed ?? 1100;
  }

  /** The control the controller is on, if the focus is still where the navigator left it. */
  get current(): HTMLElement | null {
    return this.focused && this.focused === document.activeElement ? this.focused : null;
  }

  /**
   * Call once a frame, after the interface has been redrawn. Follows the scope as menus open and close, takes up a
   * focus the interface set itself, and puts the focus back when a redraw has removed or disabled the control under it.
   */
  refresh(): void {
    const root = this.scope();
    const key = root ? scopeKey(root) : '';
    const entered = root !== this.root || key !== this.key;
    if (entered) this.leave(root, key);
    if (!root) return;
    const active = document.activeElement;
    if (!entered && this.focused === active && usable(this.focused as HTMLElement)) return;
    const controls = this.controls(root);
    if (controls.length === 0) {
      this.focused = null;
      this.mark(null, root);
      return;
    }
    if (this.fresh) {
      this.enter(root, controls);
      return;
    }
    const at = controls.indexOf(active as HTMLElement);
    if (at >= 0) {
      // The keyboard or the interface moved the focus inside the scope: carry on from there.
      this.adopt(controls, at, root);
      return;
    }
    const memo = this.memos.get(key);
    const index = memo ? locate(controls.map(signature), memo, true) : 0;
    this.focus(controls, index, root, visibleIn(controls[index], root));
  }

  /** One controller press: A, a D-pad direction, or a bumper. Anything else is ignored. */
  handle(button: number): boolean {
    if (button === XB.a) return this.activate();
    if (button === XB.lb || button === XB.rb) return this.jump(button === XB.lb ? -1 : 1);
    const dir = padDir(button);
    return dir ? this.move(dir) : false;
  }

  /** Presses the focused control through its own click handler. A slider has nothing to press. */
  activate(): boolean {
    this.refresh();
    const el = this.current;
    if (!el || focusKind(el) === 'slider') return false;
    el.click();
    return true;
  }

  /**
   * Up and down go through every control in the scope in document order and run round at the ends, reading on through
   * a long sheet rather than jumping over it. Left and right change a slider or a select; anywhere else they move
   * along the row, or to the previous and next control when the row holds nothing else.
   */
  move(dir: PadDir): boolean {
    this.refresh();
    const root = this.root;
    if (!root) return false;
    const controls = this.controls(root);
    const step = dir === 'down' || dir === 'right' ? 1 : -1;
    if (controls.length === 0) return dir === 'up' || dir === 'down' ? this.page(this.widest(root), step) : false;
    const i = controls.indexOf(document.activeElement as HTMLElement);
    if (i < 0) {
      this.enter(root, controls);
      return true;
    }
    const from = controls[i];
    if (dir === 'left' || dir === 'right') {
      if (this.adjust(step)) return true;
      const boxes = controls.map(boxOf);
      let to = rowNeighbour(boxes, i, step);
      if (to < 0 && rowNeighbour(boxes, i, step === 1 ? -1 : 1) < 0) to = i + step;
      if (to < 0 || to >= controls.length) return false;
      this.focus(controls, to, root);
      return true;
    }
    const sheet = scrollerOf(from, root);
    const to = stepOverRows(radioRows(controls), controls.map((el) => el.getAttribute('aria-checked') === 'true'), i, step);
    if (to < 0 || to >= controls.length) {
      if (this.page(sheet ?? this.widest(root), step)) return true;
      this.focus(controls, wrapIndex(controls.length, i, step), root);
      return true;
    }
    const next = controls[to];
    if (sheet && sheet.contains(next)) {
      const view = boxOf(sheet);
      const box = boxOf(next);
      const beyond = step > 0 ? box.top - view.bottom : view.top - box.bottom;
      if (beyond > sheet.clientHeight * FAR && this.page(sheet, step)) return true;
    }
    this.focus(controls, to, root);
    return true;
  }

  /** Steps the focused slider or select and reports it with the events a pointer would have caused. False on anything else. */
  adjust(dir: -1 | 1): boolean {
    const el = this.current;
    if (el instanceof HTMLInputElement && el.type === 'range') {
      const next = stepValue(el.valueAsNumber, Number(el.min || 0), Number(el.max || 100), Number(el.step || 1), dir);
      if (next !== el.valueAsNumber) {
        el.value = String(next);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return true;
    }
    if (el instanceof HTMLSelectElement) {
      let at = el.selectedIndex + dir;
      while (el.options[at]?.disabled) at += dir;
      if (el.options[at]) {
        el.selectedIndex = at;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return true;
    }
    return false;
  }

  /**
   * To the first control of the next or previous group: a child of the scope, or a `[data-pad-group]`. In the HUD
   * that is one hop per corner of the screen. In a sheet, which is one group, it is the first and the last control.
   */
  jump(dir: -1 | 1): boolean {
    this.refresh();
    const root = this.root;
    if (!root) return false;
    const controls = this.controls(root);
    const i = controls.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return false;
    const group = (el: HTMLElement): Element | null => {
      const named = el.closest('[data-pad-group]');
      if (named && root.contains(named)) return named;
      let p: Element = el;
      while (p.parentElement && p.parentElement !== root) p = p.parentElement;
      return p;
    };
    const own = group(controls[i]);
    let to = i;
    while (controls[to + dir] && group(controls[to + dir]) === own) to += dir;
    if (dir === 1) to = controls[to + 1] ? to + 1 : to;
    else if (to === i && controls[to - 1]) {
      // Already on the first control of its group: on to the first control of the group before.
      const before = group(controls[to - 1]);
      to--;
      while (controls[to - 1] && group(controls[to - 1]) === before) to--;
    }
    if (to === i) return false;
    this.focus(controls, to, root);
    return true;
  }

  /**
   * The right stick: scrolls the sheet the focused control is in, or the scope's own when the control is outside
   * one. `value` is the stick's deflection, -1 up to 1 down; `dt` the frame time in seconds.
   */
  scroll(value: number, dt: number): boolean {
    const root = this.root;
    if (!root) return false;
    const sheet = (this.current && scrollerOf(this.current, root)) ?? this.widest(root);
    if (!sheet) return false;
    this.carry += value * dt * this.scrollSpeed;
    const whole = Math.trunc(this.carry);
    if (whole === 0) return true;
    this.carry -= whole;
    const before = sheet.scrollTop;
    sheet.scrollTop += whole;
    return sheet.scrollTop !== before;
  }

  private controls(root: HTMLElement): HTMLElement[] {
    const seen: HTMLElement[] = [];
    for (const el of root.querySelectorAll<HTMLElement>(CONTROLS)) {
      if (!usable(el)) continue;
      // Parked off the screen and not in anything that could scroll it back on: a folded sheet, a drawer that is shut.
      const box = el.getBoundingClientRect();
      const off = box.bottom <= 0 || box.right <= 0 || box.top >= window.innerHeight || box.left >= window.innerWidth;
      if (off && !scrollerOf(el, root)) continue;
      seen.push(el);
    }
    return seen;
  }

  private leave(root: HTMLElement | null, key: string): void {
    // Browsing the HUD ends with nothing focused, as a mouse leaves it. A dialog keeps its focus when the player puts
    // the controller down for the keyboard, and the interface moves it itself when the dialog closes.
    const kept = root?.contains(this.focused) || this.focused?.closest('[aria-modal="true"]');
    if (this.focused && this.focused === document.activeElement && !kept) this.focused.blur();
    // Menus remember their place only while the player is still inside the stack of them.
    if (!root || root.getAttribute('aria-modal') !== 'true') {
      for (const [k, memo] of this.memos) if (memo.modal) this.memos.delete(k);
    }
    this.root = root;
    this.key = key;
    this.focused = null;
    this.fresh = !!root;
    this.carry = 0;
    this.wide = null;
    if (!root) this.mark(null, null);
  }

  /** First focus in a scope: where the player left it, else what the scope asks for, else what the interface chose. */
  private enter(root: HTMLElement, controls: HTMLElement[]): void {
    const memo = this.memos.get(this.key);
    const back = memo ? controls[locate(controls.map(signature), memo)] : undefined;
    const asked = controls.find((el) => el.matches('[data-pad-default]'));
    const within = (el: HTMLElement | undefined): boolean => !!el && this.prefer.some((region) => el.closest(region));
    const region = this.prefer.map((q) => controls.find((el) => el.closest(q))).find((el) => el);
    const active = controls.find((el) => el === document.activeElement);
    const primary = controls.find((el) => el.matches('.btn--primary'));
    const pick =
      asked ??
      (region && !within(back) ? region : back) ??
      // A sheet opens at its top. Its main button takes the focus only when it is on show there.
      [active, primary, controls[0]].find((el) => el && visibleIn(el, root)) ??
      active ??
      primary ??
      controls[0];
    const shown = pick === asked || pick === back || pick === region || visibleIn(pick, root);
    this.fresh = false;
    this.focus(controls, controls.indexOf(pick), root, shown);
  }

  private adopt(controls: HTMLElement[], index: number, root: HTMLElement): void {
    const el = controls[index];
    this.focused = el;
    this.remember(controls, index, root);
    this.mark(el, root);
  }

  private focus(controls: HTMLElement[], index: number, root: HTMLElement, reveal = true): void {
    const el = controls[index];
    if (!el) return;
    el.focus({ preventScroll: true });
    if (document.activeElement !== el) return;
    this.focused = el;
    this.remember(controls, index, root);
    this.mark(el, root);
    if (!reveal) return;
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const sheet = scrollerOf(el, root);
    if (!sheet) return;
    const view = boxOf(sheet);
    const box = boxOf(el);
    const inside = controls.filter((c) => sheet.contains(c));
    const top = box.top - view.top + sheet.scrollTop;
    const bottom = box.bottom - view.top + sheet.scrollTop;
    // The first control brings the heading above it into view, and the last one the small print below it.
    if (el === inside[0] && bottom <= sheet.clientHeight - MARGIN) sheet.scrollTop = 0;
    else if (el === inside[inside.length - 1] && sheet.scrollHeight - top <= sheet.clientHeight - MARGIN) sheet.scrollTop = sheet.scrollHeight;
    else sheet.scrollTop += revealDelta(box, view);
  }

  private remember(controls: HTMLElement[], index: number, root: HTMLElement): void {
    const sig = signature(controls[index]);
    let nth = 0;
    for (let i = 0; i < index; i++) if (signature(controls[i]) === sig) nth++;
    this.memos.set(this.key, { sig, nth, index, modal: root.getAttribute('aria-modal') === 'true' });
  }

  /** Scrolls a sheet by most of its height. False when it is already at that end, or there is no sheet. */
  private page(sheet: HTMLElement | null, dir: number): boolean {
    if (!sheet) return false;
    const before = sheet.scrollTop;
    sheet.scrollTop += dir * Math.max(40, sheet.clientHeight * PAGE);
    return Math.abs(sheet.scrollTop - before) >= 1;
  }

  /** The scope's own sheet: the scrolling box in it with the most hidden. Looked for at most twice a second. */
  private widest(root: HTMLElement): HTMLElement | null {
    const now = performance.now();
    if (this.wide && this.wide.key === this.key && now - this.wide.at < 500 && (this.wide.el?.isConnected ?? true)) return this.wide.el;
    let best: HTMLElement | null = null;
    let most = 1;
    for (const el of [root, ...root.querySelectorAll<HTMLElement>('*')]) {
      const hidden = el.scrollHeight - el.clientHeight;
      if (hidden <= most) continue;
      const flow = getComputedStyle(el).overflowY;
      if (flow !== 'auto' && flow !== 'scroll') continue;
      best = el;
      most = hidden;
    }
    this.wide = { key: this.key, el: best, at: now };
    return best;
  }

  /**
   * Says on <html> what the focus is on and whether the right stick has anything to scroll, so a legend can change
   * with them in CSS alone: `data-pad-focus="slider"`, `data-pad-scroll`.
   */
  private mark(el: HTMLElement | null, root: HTMLElement | null): void {
    const html = document.documentElement;
    const kind = el ? focusKind(el) : null;
    if (kind === null) delete html.dataset.padFocus;
    else if (html.dataset.padFocus !== kind) html.dataset.padFocus = kind;
    const scrolls = !!root && !!((el && scrollerOf(el, root)) ?? this.widest(root));
    if (!scrolls) delete html.dataset.padScroll;
    else if (html.dataset.padScroll !== '1') html.dataset.padScroll = '1';
  }
}

/** Whether a control can be seen where its sheet is scrolled to now. True for a control outside any sheet. */
function visibleIn(el: HTMLElement, root: HTMLElement): boolean {
  const sheet = scrollerOf(el, root);
  if (!sheet) return true;
  const view = boxOf(sheet);
  const box = boxOf(el);
  return box.top >= view.top - 1 && box.bottom <= view.bottom + 1;
}

/** The name the first, simpler navigator went by: same constructor, `refresh()` and `handle()`. */
export { PadNavigator as PadNavigation };
