import Phaser from 'phaser';
import { App } from './app/app';
import { WorldScene } from './game/WorldScene';
import { Hud } from './ui/hud';
import { TitleScreen } from './ui/title';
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
  const title = new TitleScreen(app, document.getElementById('title') as HTMLElement);
  const scene = new WorldScene(app);

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    // The canvas itself is clear and the scene's camera paints the background, so that on the Dimensional Map the
    // camera can stand aside and the terrain canvas underneath shows through. The colour is on #game, in hud.css.
    transparent: true,
    scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
    render: { antialias: true, roundPixels: false, powerPreference: 'high-performance' },
    audio: { noAudio: true },
    // The App reads the keyboard and the scene reads pointer events itself, so mouse, touch and pen share one path.
    input: { keyboard: false, mouse: false, touch: false },
    banner: false,
    scene,
  });

  // The scene steps the simulation in its update; the HUD reads the result afterwards, in the same frame.
  game.events.on(Phaser.Core.Events.POST_STEP, () => hud.render());
  // The loading line goes and Start Patrol comes alive once there is a frame behind the opening screen.
  game.events.once(Phaser.Core.Events.POST_STEP, () => title.ready());

  // A hidden tab stops rendering. Pause the shift rather than let a long frame skip ahead on return.
  document.addEventListener('visibilitychange', () => {
    const s = app.sim.state;
    if (document.hidden) app.releaseHeld();
    if (document.hidden && !s.paused && s.phase !== 'briefing' && s.phase !== 'debrief') app.sim.setPaused(true);
  });

  // Phaser measures its container again on a window resize. On a rotation it redraws at the size it measured before
  // the turn and only then records the new one, so nothing tells it to redraw; and a phone's toolbars can slide in and
  // out with no window resize at all. So the canvas is checked against its container here, now and once more when the
  // browser has settled.
  const holder = document.getElementById('game');
  const refit = (): void => {
    if (!holder || !game.canvas) return;
    const want = holder.getBoundingClientRect();
    const have = game.canvas.getBoundingClientRect();
    if (Math.abs(want.width - have.width) < 1 && Math.abs(want.height - have.height) < 1) return;
    game.scale.getParentBounds();
    game.scale.refresh();
  };
  const refitSoon = (): void => {
    refit();
    window.setTimeout(refit, 300);
  };
  window.addEventListener('orientationchange', refitSoon);
  window.addEventListener('resize', refitSoon);
  window.visualViewport?.addEventListener('resize', refitSoon);

  // Developer only: ?perf=1 or ?perf=log. The module is not fetched without it.
  let perf: import('./dev/perf').PerfMonitor | null = null;
  if (app.profiler !== 'off') {
    const mode = app.profiler;
    void import('./dev/perf').then(({ PerfMonitor }) => {
      perf = new PerfMonitor(
        {
          game,
          cost: () => scene.terrainCost(),
          profiling: (on) => scene.setProfiling(on),
          pose: (u) => scene.benchPose(u),
          finishedFrame: () => scene.timeTerrain(),
          mapMode: () => app.mapMode,
        },
        mode,
      );
    });
  }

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
    /** True while the opening screen is up. */
    get title() {
      return app.title;
    },
    /** Which controls are showing, where the HUD leaves the world clear, and what the Riding HUD is doing. */
    get controls() {
      return { touch: app.touch, layout: app.layout, clear: { ...app.clear }, play: { ...app.play }, rideHud: { ...app.rideHud }, stick: { ...app.stick }, hold: app.holdInteract, targeting: app.targeting, riding: app.riding, selection: { ...app.selection } };
    },
    get renderer() {
      return game.renderer.type === Phaser.WEBGL ? 'webgl' : 'canvas';
    },
    /** The Patrol Camera: subject, shot and caption on screen. */
    get patrolCamera() {
      return hud.cameraInfo();
    },
    /** Guided tour: which marker tool is armed or selected, and where each marker is drawn on screen. */
    get tourTools() {
      return { tool: app.tourTool, move: app.tourMove, marker: app.tourMarker };
    },
    tourMarkers: () => scene.tourMarkerInfo(),
    /** How much blown and thrown snow is on screen. */
    effects: () => scene.effectInfo(),
    project: (world: { x: number; y: number }) => app.project(world),
    /** Names of the labels on screen. */
    labels: () => scene.visibleLabels(),
    /** Map labels with their screen rectangles and zone status chips. */
    labelBoxes: () => scene.placedLabels(),
    /** The zoom that fits the whole resort, and the world rows it shows. */
    fit: () => scene.fitInfo(),
    /** Which map the operations view is showing, and what the Dimensional Map's terrain renderer is doing. */
    get map() {
      return { mode: app.mapMode, pinned: app.mapPin, saved: app.settings.mapMode, ...app.map };
    },
    /** The world point under a screen point: null above the skyline of the Dimensional Map. */
    unproject: (screen: { x: number; y: number }) => scene.screenToWorld(screen.x, screen.y),
    /** Milliseconds for one terrain frame, GPU work included. Null on the classic map. */
    terrainFrame: () => scene.timeTerrain(),
    /** Dimensional Map: every place the line of sight through a screen point meets the ground, nearest first. */
    sightline: (screen: { x: number; y: number }) => scene.sightline(screen.x, screen.y),
    /** The developer performance readout, when the page was opened with ?perf=. Null otherwise. */
    get perf() {
      return perf;
    },
    /** Dimensional Map: what the camera cannot see, what the mountain hid in the last frame, and who the HUD is pointing at behind a ridge. */
    occlusion: () => scene.occlusionInfo(),
  };
} catch (error) {
  fail(`PowderHounds could not start: ${error instanceof Error ? error.message : String(error)}`);
  throw error;
}
