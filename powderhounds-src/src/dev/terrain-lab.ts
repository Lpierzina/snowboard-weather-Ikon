// A bench for the Dimensional Map's terrain renderer on its own, without the game around it:
//   npm run dev, then /powderhounds/terrain-lab.html?x=1180&y=1080&zoom=0.4
// x and y are world coordinates; zoom is screen pixels per map unit; t blends top-down (0) to dimensional (1).

import { buildScenery } from '../sim/scenery';
import { buildAtlas } from "../game/art/atlas";
import { createTerrain } from '../game/terrain3d';
import { DAYLIGHT } from '../game/terrain3d/light';
import { CAMERA_PRESETS, VIEW, type MapCamera } from '../game/terrain3d/projection';

const q = new URLSearchParams(location.search);
const num = (name: string, fallback: number, min = -Infinity, max = Infinity): number => {
  const raw = q.get(name);
  const value = raw?.trim() ? Number(raw) : fallback;
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
};
const presets = Object.keys(CAMERA_PRESETS) as (keyof typeof CAMERA_PRESETS)[];
const preset = presets.find((name) => name === q.get('camera'));
const base = preset ? CAMERA_PRESETS[preset] : VIEW;
const camera: MapCamera = {
  pitch: num('pitch', base.pitch, 16, 55),
  exaggeration: num('ex', base.exaggeration, 0.7, 2.1),
  distance: num('distance', base.distance, 10500, 60000),
  focus: { x: num('focusX', base.focus.x, 700, 2500), y: num('focusY', base.focus.y, 1000, 3600) },
  headroom: num('headroom', base.headroom, 100, 800),
};
const light = {
  azimuth: num('sunAz', DAYLIGHT.azimuth, 0, 360),
  altitude: num('sunAlt', DAYLIGHT.altitude, 12, 72),
};

const started = performance.now();
const atlas = buildAtlas();
const terrain = createTerrain(buildScenery(), atlas.frames, q.get('detail') === 'low' ? 'low' : 'high', camera, light);
const lab: Record<string, unknown> = { ready: false };
(window as unknown as { __lab: unknown }).__lab = lab;
if (!terrain) {
  document.body.textContent = 'WebGL2 is not available.';
  lab.failed = true;
} else {
  const { renderer, projection } = terrain;
  document.body.append(renderer.canvas);
  renderer.canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh';
  const t = num('t', 1, 0, 1);
  const getView = () => {
    const fit = projection.resortBoxAt(t);
    const fitZoom = Math.min(innerWidth / (fit.maxX - fit.minX), innerHeight / (fit.maxY - fit.minY));
    const at = q.has('x') ? projection.warp(num('x', 1600), num('y', 2400), t) : { x: (fit.minX + fit.maxX) / 2, y: (fit.minY + fit.maxY) / 2 };
    return { x: at.x, y: at.y, zoom: num('zoom', fitZoom, 0.02, 4), t, width: innerWidth, height: innerHeight, storm: num('storm', 0, 0, 1) };
  };
  const draw = (): void => {
    const view = getView();
    renderer.render(view);
    lab.view = view;
  };
  draw();
  window.addEventListener('resize', draw);
  lab.buildMs = Math.round(performance.now() - started);
  lab.terrainMs = Math.round(terrain.buildMs);
  lab.stats = renderer.stats;
  lab.camera = camera;
  lab.light = light;
  lab.time = () => renderer.timeFrame(getView());
  lab.ready = true;

  if (q.get('controls') === '1') {
    const form = document.createElement('form');
    form.style.cssText = 'position:fixed;top:12px;left:12px;max-width:210px;padding:12px;background:#102338ed;color:#fff;font:14px system-ui;border-radius:8px';
    const retain = (next: URLSearchParams): void => { location.search = next.toString(); };
    for (const name of presets) {
      const link = document.createElement('a');
      const next = new URLSearchParams(q);
      for (const key of ['pitch', 'ex', 'distance', 'focusX', 'focusY', 'headroom']) next.delete(key);
      next.set('camera', name);
      link.href = `?${next}`;
      link.textContent = name;
      link.style.cssText = 'color:#a7e4ff;margin-right:8px';
      form.append(link);
    }
    for (const [key, label, value] of [
      ['pitch', 'Pitch °', camera.pitch], ['ex', 'Elevation scale', camera.exaggeration],
      ['distance', 'Distance', camera.distance], ['focusX', 'Focus east', camera.focus.x],
      ['focusY', 'Focus south', camera.focus.y], ['headroom', 'Sky headroom', camera.headroom],
      ['sunAz', 'Sun azimuth °', light.azimuth], ['sunAlt', 'Sun altitude °', light.altitude],
      ['storm', 'Storm 0–1', num('storm', 0)],
    ] as const) {
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;justify-content:space-between;margin-top:5px';
      const input = document.createElement('input');
      input.type = 'number';
      input.step = 'any';
      input.name = key;
      input.value = String(value);
      input.style.width = '68px';
      row.append(label, input);
      form.append(row);
    }
    const submit = document.createElement('button');
    submit.textContent = 'Apply view';
    form.append(submit);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const next = new URLSearchParams(q);
      for (const [key, value] of new FormData(form)) next.set(key, String(value));
      retain(next);
    });
    document.body.append(form);
  }
}
