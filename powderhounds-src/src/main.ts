import Phaser from 'phaser';
import { App } from './app/app';
import { WorldScene } from './game/WorldScene';
import { Hud } from './ui/hud';
import './ui/hud.css';

const boot = document.getElementById('boot');

function fail(message: string): void {
  if (boot) {
    boot.textContent = message;
    boot.classList.add('is-error');
  }
}

try {
  const app = new App();
  const hud = new Hud(app, document.getElementById('hud') as HTMLElement);
  const scene = new WorldScene(app);

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#0f1a2c',
    scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
    render: { antialias: true, roundPixels: false, powerPreference: 'high-performance' },
    audio: { noAudio: true },
    input: { keyboard: false },
    banner: false,
    disableContextMenu: true,
    scene,
  });

  // The scene steps the simulation in its update; the HUD reads the result afterwards, in the same frame.
  game.events.on(Phaser.Core.Events.POST_STEP, () => hud.render());
  game.events.once(Phaser.Core.Events.POST_STEP, () => boot?.remove());

  // A hidden tab stops rendering. Pause the shift rather than let a long frame skip ahead on return.
  document.addEventListener('visibilitychange', () => {
    const s = app.sim.state;
    if (document.hidden && !s.paused && s.phase !== 'briefing' && s.phase !== 'debrief') app.sim.setPaused(true);
  });

  // For the browser checks: public state and the camera projection only. The buried position is not reachable from here.
  (window as unknown as Record<string, unknown>).__powderhounds = {
    get state() {
      return app.sim.state;
    },
    get view() {
      return app.view;
    },
    get camera() {
      return app.camera;
    },
    get seed() {
      return app.seed;
    },
    get renderer() {
      return game.renderer.type === Phaser.WEBGL ? 'webgl' : 'canvas';
    },
    project: (world: { x: number; y: number }) => app.project(world),
    /** Names of the labels on screen. */
    labels: () => scene.visibleLabels(),
    /** Map labels with their screen rectangles and zone status chips. */
    labelBoxes: () => scene.placedLabels(),
    /** The zoom that fits the whole resort, and the world rows it shows. */
    fit: () => scene.fitInfo(),
  };
} catch (error) {
  fail(`PowderHounds could not start: ${error instanceof Error ? error.message : String(error)}`);
  throw error;
}
