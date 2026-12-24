// The opening screen: the poster and Start Patrol, before the briefing.
//
// Its markup is in index.html and its styles in title.css, so the poster is on screen before this script has
// loaded. This file wires it up: the button comes alive once the game underneath has drawn a frame, a poster
// that cannot be loaded gives way to the title as text, and Start Patrol hands over to the briefing.
//
// It starts nothing in the shift. The briefing it hands over to is the same storm board the game always opened
// with, on the seed the address asked for.
//
// Choose Your Lead: two cards above Start Patrol, the female Lead and the male Lead, each with the portrait the HUD
// will show. The choice is saved the moment it is made and Start Patrol carries on with it, so the button is the
// Continue and nothing is added between it and the briefing. Arrow keys move the choice between the cards (a radio
// group), Escape goes back to Start Patrol; on a controller left and right move between the cards, A chooses and B
// goes back to Start Patrol; a click or a tap chooses.
//
// Under the cards, the rest of the Lead's kit, each a row of its own and saved the same way: skis or a snowboard, the
// tint of the goggles' lenses (each swatch the colour the mountain is seen through from behind it), and the goggles
// down over the eyes, up on the helmet, or down only on the move.

import type { App } from '../app/app';
import { characterPortrait } from '../game/characters/atlas';
import { LEAD_APPEARANCES, gogglesOf, leadAppearanceOf, lensOf, lensView } from '../game/characters/appearance';

type Kit = 'gear' | 'lens' | 'goggles';

/**
 * The screens title.css shows the kit on as one line, a chip a row: a phone on its side, and an upright phone shorter
 * than the three rows and Start Patrol need under the picture.
 */
export const COMPACT_KIT = '(max-height: 500px) and (orientation: landscape), (max-width: 600px) and (orientation: portrait) and (max-height: 859px)';
const compact = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia(COMPACT_KIT).matches;

/** Matches the opacity transition in title.css. */
const FADE_MS = 180;

export class TitleScreen {
  private readonly button: HTMLButtonElement | null;
  private readonly cards: HTMLButtonElement[];
  private readonly kit: { row: HTMLElement; kit: Kit; chips: HTMLButtonElement[] }[];

  constructor(
    private readonly app: App,
    private readonly root: HTMLElement,
  ) {
    this.button = root.querySelector<HTMLButtonElement>('#start-patrol');
    this.button?.addEventListener('click', () => this.start());
    this.cards = [...root.querySelectorAll<HTMLButtonElement>('.lead-card')];
    for (const card of this.cards) {
      card.addEventListener('click', () => this.choose(card, false));
      card.addEventListener('keydown', (e) => this.cardKey(e, card));
    }
    this.kit = [...root.querySelectorAll<HTMLElement>('.kit-row')].map((row) => ({
      row, kit: row.dataset.kit as Kit, chips: [...row.querySelectorAll<HTMLButtonElement>('.kit-chip')],
    }));
    for (const group of this.kit) {
      for (const chip of group.chips) {
        chip.addEventListener('click', () => this.pick(group.kit, chip, false));
        chip.setAttribute('aria-label', `${group.row.querySelector('.kit-row__label')?.textContent ?? ''}: ${chip.textContent?.trim() ?? ''}`);
        chip.addEventListener('keydown', (e) => this.chipKey(e, group.kit, group.chips, chip));
        // Each lens's swatch is the colour the snow is seen in through it; the photochromic one from clear to dark.
        const swatch = chip.querySelector<HTMLElement>('.kit-swatch');
        if (swatch && group.kit === 'lens') {
          const tint = lensOf(chip.dataset.value);
          swatch.style.background = tint === 'photochromic'
            ? `linear-gradient(135deg, ${lensView(tint, 0).multiply} 30%, ${lensView(tint, 1).multiply} 70%)` : lensView(tint).multiply;
        }
      }
    }
    this.showChoice();
    app.titleBack = () => {
      if (app.title) this.button?.focus({ preventScroll: true });
    };

    // The copy and Start Patrol are kept on the screen: the poster rises as far as they need (see fit).
    const refit = (): void => this.fit();
    window.addEventListener('resize', refit);
    void document.fonts?.ready.then(refit);
    requestAnimationFrame(refit);

    // The poster may have failed before this script ran, and a turned phone asks for the other file.
    const art = root.querySelector<HTMLImageElement>('.title__img');
    if (art) {
      const missing = (on: boolean): void => {
        root.classList.toggle('is-art-missing', on);
      };
      art.addEventListener('error', () => missing(true));
      art.addEventListener('load', () => missing(false));
      if (art.complete && art.naturalWidth === 0) missing(true);
    }
  }

  /**
   * Lifts the poster, its lettering and the copy under it, as far as Start Patrol needs to stand a margin clear of the
   * foot of the screen, and no further than a fifth of the poster. The strip it leaves at the foot is the poster's own
   * snow, carried on (title.css). An upright phone, where the copy is laid out under the picture, is never lifted.
   */
  fit(): void {
    const stage = this.root.querySelector<HTMLElement>('.title__stage');
    const copy = this.root.querySelector<HTMLElement>('.title__copy');
    if (!stage || !copy || this.root.hidden) return;
    stage.style.setProperty('--lift', '0px');
    if (getComputedStyle(copy).position !== 'absolute') return;
    const view = window.visualViewport?.height ?? window.innerHeight;
    const margin = Math.max(24, view * 0.06);
    const bottom = Math.max(copy.getBoundingClientRect().bottom, this.button?.getBoundingClientRect().bottom ?? 0);
    const lift = Math.min(Math.max(0, bottom + margin - view), stage.getBoundingClientRect().height * 0.2);
    stage.style.setProperty('--lift', `${Math.round(lift)}px`);
    this.root.classList.toggle('is-lifted', lift > 0);
  }

  /** The game underneath has drawn its first frame, so there is a briefing to hand over to. */
  ready(): void {
    this.root.querySelector('#boot')?.remove();
    // The Riding Playground opens straight onto the snow: no poster, nothing to start.
    if (!this.app.title) {
      this.root.inert = true;
      this.root.setAttribute('aria-hidden', 'true');
      this.root.hidden = true;
      return;
    }
    // Each card shows its own Lead whichever is chosen: the HUD's portrait, the same rig and outfit as on the snow.
    for (const card of this.cards) {
      const portrait = card.querySelector<HTMLElement>('.lead-card__portrait');
      portrait?.style.setProperty('background-image', characterPortrait('lead', leadAppearanceOf(card.dataset.lead)));
    }
    const button = this.button;
    if (!button) return;
    button.disabled = false;
    // Enter or Space starts the patrol straight away. A finger has no use for a focus ring.
    if (this.app.title && !this.app.touch) button.focus({ preventScroll: true });
  }

  /** Chooses the Lead on this card, saved straight away. */
  private choose(card: HTMLButtonElement, focus: boolean): void {
    if (!this.app.title) return;
    this.app.sound.unlock();
    this.app.chooseLead(leadAppearanceOf(card.dataset.lead));
    this.showChoice();
    if (focus) card.focus({ preventScroll: true });
  }

  /** The chosen card is checked and is the group's one stop in the tab order, and so is each row's chosen chip. */
  private showChoice(): void {
    const chosen = this.app.settings.leadLook;
    for (const card of this.cards) {
      const on = card.dataset.lead === chosen;
      card.setAttribute('aria-checked', String(on));
      card.tabIndex = on ? 0 : -1;
      card.classList.toggle('is-chosen', on);
    }
    const st = this.app.settings;
    const now: Record<Kit, string> = { gear: st.gear, lens: st.lens, goggles: st.goggles };
    for (const group of this.kit) {
      for (const chip of group.chips) {
        const on = chip.dataset.value === now[group.kit];
        chip.setAttribute('aria-checked', String(on));
        chip.tabIndex = on ? 0 : -1;
        chip.classList.toggle('is-chosen', on);
      }
    }
  }

  /** Picks the kit on this chip, saved straight away. */
  private pick(kit: Kit, chip: HTMLButtonElement, focus: boolean): void {
    if (!this.app.title) return;
    this.app.sound.unlock();
    // Too short a screen for whole rows shows each row's chosen chip only: pressing it steps on to the next.
    const chips = this.kit.find((g) => g.kit === kit)?.chips ?? [];
    if (!focus && chip.classList.contains('is-chosen') && compact()) chip = chips[(chips.indexOf(chip) + 1) % chips.length] ?? chip;
    const value = chip.dataset.value;
    if (kit === 'gear') this.app.chooseGear(value === 'board' ? 'board' : 'ski');
    else if (kit === 'lens') this.app.chooseLens(lensOf(value));
    else this.app.chooseGoggles(gogglesOf(value));
    this.showChoice();
    if (focus) chip.focus({ preventScroll: true });
  }

  private chipKey(e: KeyboardEvent, kit: Kit, chips: HTMLButtonElement[], chip: HTMLButtonElement): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
    if (step) {
      e.preventDefault();
      const at = chips.indexOf(chip);
      this.pick(kit, chips[(at + step + chips.length) % chips.length], true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.button?.focus({ preventScroll: true });
    }
  }

  private cardKey(e: KeyboardEvent, card: HTMLButtonElement): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : 0;
    if (step) {
      e.preventDefault();
      const order = LEAD_APPEARANCES.map((look) => this.cards.find((c) => c.dataset.lead === look)).filter((c): c is HTMLButtonElement => !!c);
      const at = order.indexOf(card);
      this.choose(order[(at + step + order.length) % order.length], true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      this.button?.focus({ preventScroll: true });
    }
  }

  private start(): void {
    const app = this.app;
    if (!app.title) return;
    app.sound.unlock();
    app.startPatrol();

    const root = this.root;
    // Out of reach at once, for the keyboard and for screen readers; the HUD moves focus into the briefing.
    root.inert = true;
    root.setAttribute('aria-hidden', 'true');
    const done = (): void => {
      root.hidden = true;
      root.classList.remove('is-leaving');
    };
    const still = app.settings.reducedMotion || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (still) {
      done();
      return;
    }
    root.classList.add('is-leaving');
    window.setTimeout(done, FADE_MS + 40);
  }
}
