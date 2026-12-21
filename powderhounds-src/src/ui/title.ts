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

import type { App } from '../app/app';
import { characterPortrait } from '../game/characters/atlas';
import { LEAD_APPEARANCES, leadAppearanceOf } from '../game/characters/appearance';

/** Matches the opacity transition in title.css. */
const FADE_MS = 180;

export class TitleScreen {
  private readonly button: HTMLButtonElement | null;
  private readonly cards: HTMLButtonElement[];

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
    this.showChoice();
    app.titleBack = () => {
      if (app.title) this.button?.focus({ preventScroll: true });
    };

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

  /** The chosen card is checked and is the group's one stop in the tab order. */
  private showChoice(): void {
    const chosen = this.app.settings.leadLook;
    for (const card of this.cards) {
      const on = card.dataset.lead === chosen;
      card.setAttribute('aria-checked', String(on));
      card.tabIndex = on ? 0 : -1;
      card.classList.toggle('is-chosen', on);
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
