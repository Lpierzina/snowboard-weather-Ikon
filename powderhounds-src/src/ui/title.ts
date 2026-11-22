// The opening screen: the poster and Start Patrol, before the briefing.
//
// Its markup is in index.html and its styles in title.css, so the poster is on screen before this script has
// loaded. This file wires it up: the button comes alive once the game underneath has drawn a frame, a poster
// that cannot be loaded gives way to the title as text, and Start Patrol hands over to the briefing.
//
// It starts nothing in the shift. The briefing it hands over to is the same storm board the game always opened
// with, on the seed the address asked for.

import type { App } from '../app/app';

/** Matches the opacity transition in title.css. */
const FADE_MS = 180;

export class TitleScreen {
  private readonly button: HTMLButtonElement | null;

  constructor(
    private readonly app: App,
    private readonly root: HTMLElement,
  ) {
    this.button = root.querySelector<HTMLButtonElement>('#start-patrol');
    this.button?.addEventListener('click', () => this.start());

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
    const button = this.button;
    if (!button) return;
    button.disabled = false;
    // Enter or Space starts the patrol straight away. A finger has no use for a focus ring.
    if (this.app.title && !this.app.touch) button.focus({ preventScroll: true });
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
