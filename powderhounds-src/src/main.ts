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

  // Developer-only instrumentation. Add ?perf=1; it has no gameplay hooks and is never shown by default.
  if (new URLSearchParams(window.location.search).get('perf') === '1') {
    const panel = document.createElement('pre');
    panel.className = 'dev-perf';
    panel.setAttribute('aria-live', 'off');
    document.body.appendChild(panel);
    const stalls: { at: number; ms: number }[] = [];
    const noteStall = (ms: number): void => {
      if (ms >= 50) stalls.push({ at: performance.now(), ms });
    };
    if (PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) noteStall(entry.duration);
      }).observe({ type: 'longtask', buffered: true });
    } else {
      let last = performance.now();
      const watch = (now: number): void => {
        noteStall(now - last);
        last = now;
        requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    }
    window.setInterval(() => {
      const now = performance.now();
      while (stalls.length && stalls[0].at < now - 10000) stalls.shift();
      const map = app.map;
      const cpu = scene.performanceInfo();
      const gpu = map.gpuMs === null ? 'unsupported/pending' : `${map.gpuMs.toFixed(2)} ms`;
      const longest = stalls.reduce((best, stall) => Math.max(best, stall.ms), 0);
      panel.textContent = [
        'DIMENSIONAL MAP · DEV PERF',
        `CPU frame ${cpu.frameMs.toFixed(2)} ms · scene ${cpu.updateMs.toFixed(2)} ms · terrain submit ${map.drawMs.toFixed(2)} ms`,
        `GPU frame ${gpu}`,
        `${map.drawCalls} draws · ${map.triangles.toLocaleString()} terrain + ${map.sceneryTriangles.toLocaleString()} scenery triangles · ${map.sprites.toLocaleString()} tree instances`,
        `terrain build ${map.buildMs.toFixed(1)} ms · GPU resources ≈ ${(map.gpuBytes / 1048576).toFixed(1)} MiB`,
        `main-thread stalls (10 s) ${stalls.length} · longest ${longest.toFixed(1)} ms`,
        `${map.detail} detail · ${map.occludedActors} actors terrain-occluded`,
        map.gpu || 'GPU renderer unavailable',
      ].join('\n');
    }, 500);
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
    characterFrames: () => scene.characterInfo(),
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
  };
} catch (error) {
  fail(`PowderHounds could not start: ${error instanceof Error ? error.message : String(error)}`);
  throw error;
}
