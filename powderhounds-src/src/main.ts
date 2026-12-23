import Phaser from 'phaser';
import { App } from './app/app';
import { PadNavigation } from './app/gamepad-ui';
import { WorldScene } from './game/WorldScene';
import { padGlyph } from './ui/gamepad-panels';
import { Hud } from './ui/hud';
import { TitleScreen } from './ui/title';
import { goggles, leadAppearance, lens, lensLight } from './game/characters/appearance';
import './ui/hud.css';
import './ui/gamepad.css';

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
  const nav = new PadNavigation(() => {
    if (!app.controllerActive) return null;
    if (app.title) return document.getElementById('title');
    if (app.modal || app.sim.state.paused) return document.querySelector<HTMLElement>('.hud-overlay .overlay');
    return app.padHud ? document.getElementById('hud') : null;
  });
  app.padNavigate = (button) => nav.handle(button);
  app.padScroll = (value, dt) => nav.scroll(value, dt);
  const cursor = document.createElement('div');
  cursor.className = 'pad-cursor';
  cursor.hidden = true;
  cursor.setAttribute('aria-hidden', 'true');
  const cursorLabel = cursor.appendChild(document.createElement('span'));
  document.body.appendChild(cursor);
  const connection = document.createElement('div');
  connection.className = 'pad-status pad-connection';
  connection.hidden = true;
  connection.setAttribute('role', 'status');
  document.body.appendChild(connection);
  const startPrompt = document.createElement('span');
  startPrompt.className = 'pad-start-prompt';
  startPrompt.innerHTML = `${padGlyph('A')} Start Patrol`;
  startPrompt.setAttribute('aria-hidden', 'true');
  document.querySelector('#start-patrol')?.insertAdjacentElement('afterend', startPrompt);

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
  game.events.on(Phaser.Core.Events.POST_STEP, () => {
    hud.render();
    if (document.documentElement.dataset.input !== app.inputSource) document.documentElement.dataset.input = app.inputSource;
    nav.refresh();
    const at = app.padCursor;
    cursor.hidden = at === null;
    if (at) {
      cursor.style.left = `${Math.round(at.x)}px`;
      cursor.style.top = `${Math.round(at.y)}px`;
      if (cursorLabel.textContent !== at.label) cursorLabel.textContent = at.label;
    }
    const notice = app.title && app.toasts.find((t) => t.text.startsWith('Xbox Controller Connected') && t.until > app.now);
    connection.hidden = !notice;
    if (notice && connection.textContent !== notice.text) connection.textContent = notice.text;
  });
  // The loading line goes and Start Patrol comes alive once there is a frame behind the opening screen.
  game.events.once(Phaser.Core.Events.POST_STEP, () => title.ready());
  if (import.meta.env.DEV && new URLSearchParams(location.search).get('haptics') === '1') {
    void import('./dev/haptic-lab').then(({ hapticLab }) => {
      const render = hapticLab([
        ['Gentle carve', 'carve-gentle'], ['Aggressive carve', 'carve-aggressive'], ['Rough terrain', 'ride-rough'],
        ['Guest near boundary', 'guest-boundary-margin'], ['Guest separated', 'guest-separated'],
        ['Moxie alert', 'moxie-alert'], ['Moxie find', 'moxie-find'],
        ['Bounding', 'dog-bound'], ['Dog landing', 'dog-land'], ['Scent trace', 'moxie-scent'],
        ['Pawing at snow', 'dog-dig'], ['Dog bark', 'dog-bark'],
        ['Avalanche warning', 'avalanche-warning'], ['Active avalanche', 'avalanche-active'],
        ['Avalanche impact', 'avalanche-impact'], ['Rescue success', 'rescue-complete'],
      ], (event) => app.previewHaptics(event), () => app.hapticDiagnostics());
      window.setInterval(render, 150);
      render();
    });
  }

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
      const chase = cpu.chase?.active ? cpu.chase : null;
      const gpu = map.gpuMs === null ? 'unsupported/pending' : `${map.gpuMs.toFixed(2)} ms`;
      const longest = stalls.reduce((best, stall) => Math.max(best, stall.ms), 0);
      panel.textContent = (chase ? [
        `${chase.subject === 'cat' ? (chase.seat === 'cab' ? 'SNOWCAT CAB' : 'SNOWCAT') : chase.subject === 'lead' ? 'LEAD' : 'MOXIE'} FOLLOW · DEV PERF`,
        `Frame ${cpu.frameMs.toFixed(2)} ms · scene ${cpu.updateMs.toFixed(2)} ms · chase submit ${chase.drawMs.toFixed(2)} ms`,
        `GPU frame ${chase.gpuMs === null ? 'unsupported/pending' : `${chase.gpuMs.toFixed(2)} ms`}`,
        `${chase.drawCalls} draws · ${chase.triangles.toLocaleString()} triangles · ${chase.flakes} flakes`,
        `Camera rig ${(chase.rigMs ?? 0).toFixed(2)} ms · dog pose ${chase.poseMs.toFixed(2)} ms · ground overlay ${chase.overlayMs.toFixed(2)} ms`,
        `${chase.width} × ${chase.height} · first build ${chase.buildMs.toFixed(1)} ms`,
        `main-thread stalls (10 s) ${stalls.length} · longest ${longest.toFixed(1)} ms`,
        map.gpu || 'GPU renderer unavailable',
      ] : [
        'DIMENSIONAL MAP · DEV PERF',
        `CPU frame ${cpu.frameMs.toFixed(2)} ms · scene ${cpu.updateMs.toFixed(2)} ms · terrain submit ${map.drawMs.toFixed(2)} ms`,
        `GPU frame ${gpu}`,
        `${map.drawCalls} draws · ${map.triangles.toLocaleString()} terrain + ${map.sceneryTriangles.toLocaleString()} scenery triangles · ${map.sprites.toLocaleString()} tree instances`,
        `terrain build ${map.buildMs.toFixed(1)} ms · GPU resources ≈ ${(map.gpuBytes / 1048576).toFixed(1)} MiB`,
        `main-thread stalls (10 s) ${stalls.length} · longest ${longest.toFixed(1)} ms`,
        `${map.detail} detail · ${map.occludedActors} actors terrain-occluded`,
        map.gpu || 'GPU renderer unavailable',
      ]).join('\n');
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
    /** The sounds that have been played, most recent last: the checks cannot hear, but they can read this. */
    get heard() {
      return [...app.sound.heard];
    },
    /** Hold the hazard lights on, for a picture of them lit. */
    set holdLights(on: boolean) {
      app.holdLights = on;
    },
    /** True while the opening screen is up. */
    get title() {
      return app.title;
    },
    /** Choose Your Lead: the Lead saved in the settings, and the one the painters are drawing; and the patrol's goggles and lenses. */
    get lead() {
      return { chosen: app.settings.leadLook, drawn: leadAppearance(), goggles: app.settings.goggles, gogglesDrawn: goggles(), lens: app.settings.lens, lensDrawn: lens(), lensLight: lensLight() };
    },
    /** Which controls are showing, where the HUD leaves the world clear, and what the Riding HUD is doing. */
    get controls() {
      return { touch: app.touch, layout: app.layout, clear: { ...app.clear }, play: { ...app.play }, rideHud: { ...app.rideHud }, stick: { ...app.stick }, hold: app.holdInteract, targeting: app.targeting, riding: app.riding, selection: { ...app.selection } };
    },
    get controller() {
      return { active: app.controllerActive, hud: app.padHud, cursor: app.padCursor, guest: app.selectedGuest };
    },
    /** First-Person and bare eyes: what is being looked through, how hard bare eyes are finding it, and what is marked. */
    get eyes() {
      return { view: app.eyesView, bare: app.bareEyes, ...scene.eyesInfo() };
    },
    /** Moxie's nose as the HUD is drawing it on the snow round her: whether it shows, and what it says. */
    get scentHud() {
      return { ...app.scentHud };
    },
    /** The Lead's camera: which of the three is in use, whether the player picked it, and where the follow camera looks. */
    get leadCamera() {
      const rig = app.leadRig;
      return {
        mode: app.leadCamera, chosen: app.settings.cameraChosen, shown: app.leadFollowShown, mix: app.leadFollowMix, hold: app.leadFollowHold,
        yaw: rig.yaw, orbit: rig.orbit, pitch: rig.pitch, turned: rig.turned, glancing: rig.glancing, travel: rig.travel, swing: app.leadFollowSwing,
      };
    },
    /** The snowcat's camera: the one picked, the one in use, the one on screen, where the driver's head is turned, and the dash. */
    get catCamera() {
      const look = app.cabLook;
      const gauge = app.catGauge;
      return {
        picked: app.settings.catCamera, mode: app.catCamera, driving: app.drivingCat, shown: app.catViewShown, mix: app.catView.mix,
        yaw: look.yaw, pitch: look.pitch, looking: look.active, speed: gauge.speed, gear: gauge.gear,
      };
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
    /** Where the camera is this frame: see `WorldScene.cameraTrace`. */
    cameraTrace: () => scene.cameraTrace(),
    characterFrames: () => scene.characterInfo(),
    /** The pose each figure was drawn in this frame. */
    riderPoses: () => scene.riderPoses(),
    get fieldPerformance() {
      return { ...scene.performanceInfo(), simulationMs: app.simulationMs, characterAtlas: scene.characterInfo(), effects: scene.effectInfo(), wild: { buildMs: app.perf.wildBuildMs, props: app.perf.wildProps, drawn: app.perf.wildDrawn, chaseMs: app.perf.wildChaseMs }, follow: app.perf.follow, hunt: app.perf.hunt, point: app.perf.point };
    },
    get dogFacing() {
      return app.dogView.facing;
    },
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
  // Local browser scenario fixtures use the live simulation. This is absent from the shipped game.
  if (import.meta.env.DEV && new URLSearchParams(location.search).get('fixture') === 'moxie') {
    Object.defineProperty(window, '__powderhoundsFixture', { get: () => app.sim });
  }
} catch (error) {
  fail(`PowderHounds could not start: ${error instanceof Error ? error.message : String(error)}`);
  throw error;
}
