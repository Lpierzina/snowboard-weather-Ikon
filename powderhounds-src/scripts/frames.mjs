// Waiting for the picture, counted in the game's own frames.
//
// A check that asks "has the camera stopped?" by reading it twice a fixed time apart is only right while a
// frame is shorter than that time. On the Dimensional Map in a browser without graphics hardware one frame of
// a moving map takes most of a second, so two reads 70 ms apart see the same frame and call a camera that is
// half way through a move still; and a press followed by a 150 ms pause is read before the frame that shows
// it. These helpers count frames as well as milliseconds, so they mean the same thing at any frame rate.

/** True when every page of this run is held on the Dimensional Map, which this machine draws on the processor. */
export const HELD_IN_RELIEF = process.env.POWDERHOUNDS_MAP === 'dimensional';

/** How much longer than usual a wait on the interface may run before the check gives up on it. */
export const PATIENCE = HELD_IN_RELIEF ? 8 : 1;

/** A timeout in milliseconds, stretched for a page whose moving frames are slow. Only the time allowed changes: what is waited for does not. */
export const patient = (ms) => ms * PATIENCE;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Let the page draw `count` more frames. */
export function frames(page, count = 2) {
  return page.evaluate(
    (count) =>
      new Promise((resolve) => {
        let left = count;
        const tick = () => (--left <= 0 ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
        setTimeout(resolve, 15000);
      }),
    count,
  );
}

/**
 * Wait until the camera has stopped, and return it.
 *
 * Two reads are compared when they are at least `span` ms and at least two frames apart, and the camera has
 * stopped when `need` comparisons in a row find no change. At an ordinary frame rate that is the fixed-interval
 * sampling these checks always did; when frames are slow it waits for frames instead of mistaking one for two.
 *
 * `pos`, when given, is a world point: the wait is then for that point to stop moving on screen, which is what
 * a tap on it needs, and the answer is its place on screen. The field camera follows a moving rider and never
 * stops, so the wait gives up after `tries` comparisons and returns what it last saw.
 */
export function steady(page, { pos = null, span = 70, need = 1, tries = 40 } = {}) {
  return page.evaluate(
    ({ pos, span, need, tries }) =>
      new Promise((resolve) => {
        const hook = window.__powderhounds;
        const read = () => {
          const c = hook.camera;
          return pos ? hook.project(pos) : { x: c.x, y: c.y, zoom: c.zoom, blend: c.blend ?? 0, tilt: c.tilt ?? 0 };
        };
        const same = (a, b) => (pos ? Math.hypot(a.x - b.x, a.y - b.y) < 0.5 : Math.abs(a.zoom - b.zoom) < 1e-5 && Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01 && Math.abs(a.blend - b.blend) < 1e-4 && Math.abs(a.tilt - b.tilt) < 1e-4);
        const answer = (last) => resolve(pos ? last : { ...hook.camera });
        let ref = read();
        let at = performance.now();
        let since = 0;
        let still = 0;
        let left = tries;
        const tick = () => {
          since++;
          if (since >= 2 && performance.now() - at >= span) {
            const next = read();
            still = same(next, ref) ? still + 1 : 0;
            ref = next;
            at = performance.now();
            since = 0;
            if (still >= need || --left <= 0) return answer(next);
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    { pos, span, need, tries },
  );
}

let watched = null;

/** Name the page whose frames `pause` counts: the one the check is driving. */
export function watch(page) {
  watched = page;
  return page;
}

/**
 * A pause of `ms`. On a page held in relief it is also never shorter than two frames, so whatever was pressed
 * before the pause has been drawn by the end of it. On any other page it is the plain pause it always was.
 */
export async function pause(ms) {
  await sleep(ms);
  if (!HELD_IN_RELIEF || !watched || watched.isClosed()) return;
  await frames(watched, 2).catch(() => {});
}
