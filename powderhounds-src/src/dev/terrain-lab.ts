// A bench for the Dimensional Map's terrain renderer on its own, without the game around it:
//   npm run dev, then /powderhounds/terrain-lab.html?x=1180&y=1080&zoom=0.4
// x and y are world coordinates; zoom is screen pixels per map unit; t blends top-down (0) to dimensional (1).

import { buildScenery } from '../sim/scenery';
import { buildAtlas } from '../game/art/atlas';
import { createTerrain } from '../game/terrain3d';

const q = new URLSearchParams(location.search);
const num = (name: string, fallback: number): number => (q.has(name) ? Number(q.get(name)) : fallback);

const started = performance.now();
const atlas = buildAtlas();
const terrain = createTerrain(buildScenery(), atlas.frames, q.get('detail') === 'low' ? 'low' : 'high');
const lab: Record<string, unknown> = { ready: false };
(window as unknown as { __lab: unknown }).__lab = lab;
if (!terrain) {
  document.body.textContent = 'WebGL2 is not available.';
  lab.failed = true;
} else {
  const { renderer, projection } = terrain;
  document.body.append(renderer.canvas);
  renderer.canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh';
  const t = num('t', 1);
  const fit = projection.resortBoxAt(t);
  const fitZoom = Math.min(innerWidth / (fit.maxX - fit.minX), innerHeight / (fit.maxY - fit.minY));
  const at = q.has('x') ? projection.warp(num('x', 1600), num('y', 2400), t) : { x: (fit.minX + fit.maxX) / 2, y: (fit.minY + fit.maxY) / 2 };
  const view = { x: at.x, y: at.y, zoom: num('zoom', fitZoom), t, width: innerWidth, height: innerHeight, storm: num('storm', 0) };
  renderer.render(view);
  lab.buildMs = Math.round(performance.now() - started);
  lab.terrainMs = Math.round(terrain.buildMs);
  lab.stats = renderer.stats;
  lab.view = view;
  lab.time = () => renderer.timeFrame(view);
  lab.ready = true;
}
