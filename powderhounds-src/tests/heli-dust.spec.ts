import { describe, expect, it } from 'vitest';
import { AIRCRAFT } from '../src/game/chase/aircraft';
import { AircraftActor, DUST_OFF, dustOff } from '../src/game/chase/machine-visuals';
import { FX_BUDGET, SnowmobileEffects, type FxList } from '../src/game/chase/snowmobile-effects';
import { CRAFT } from '../src/sim/craft';

class Recorder implements FxList {
  count = 0;
  readonly puffs: { x: number; y: number; z: number; alpha: number }[] = [];
  upright(_sheet: number, x: number, y: number, height: number, _w: number, _h: number, _ox: number, _oy: number, _u0: number, _v0: number, _u1: number, _v1: number, _r: number, _t: number, alpha: number): void {
    this.count++;
    this.puffs.push({ x, y, z: height, alpha });
  }
  patch(): void {
    this.count++;
  }
}

const FRAME = 1 / 60;
/** A gentle slope, so the snow under the aircraft is not all one height. */
const slope = (x: number, y: number): number => 400 + x * 0.08 - y * 0.05;

/**
 * Flies one aircraft through a whole lift-off: on its skids while the rotor spools up, off the pad and up at `climb`
 * a second to 600 over the snow, and on up there. Reports, for each stretch, the most snow in the air at once, and
 * where every puff drawn was against the aircraft.
 */
function liftOff(opts: { low?: boolean; reduced?: boolean; climb?: number } = {}) {
  const effects = new SnowmobileEffects();
  effects.low = !!opts.low;
  const actor = new AircraftActor();
  actor.take('heli');
  let time = 0;
  let agl = 0;
  let rotor = 0;
  const x = 200;
  const y = -150;
  const most = { spool: 0, lift: 0, high: 0 };
  let widest = 0;
  let highest = -Infinity;
  const eye = [x, y - 900, slope(x, y) + 150];
  const forward = [0, 1, 0];
  const frame = (stage: keyof typeof most): void => {
    actor.step({ id: 'heli', x, y, heading: 0.4, agl, rotor, reduced: opts.reduced }, FRAME, time, false, slope, effects);
    effects.step(FRAME);
    time += FRAME;
    most[stage] = Math.max(most[stage], effects.stats.particles);
    const list = new Recorder();
    effects.draw(list, [], time, eye, forward);
    for (const p of list.puffs) {
      widest = Math.max(widest, Math.hypot(p.x - x, p.y - y));
      highest = Math.max(highest, p.z - slope(p.x, p.y));
    }
  };
  // Spool-up on the pad: six seconds.
  for (let i = 0; i < 360; i++) {
    rotor = Math.min(1, rotor + FRAME / 6);
    frame('spool');
  }
  // Lift-off and the climb out.
  while (agl < 600) {
    agl += (opts.climb ?? 60) * FRAME;
    frame('lift');
  }
  // Up there, the last of the snow blown up settles before it is counted.
  for (let i = 0; i < 240; i++) frame('high');
  most.high = 0;
  for (let i = 0; i < 120; i++) frame('high');
  return { most, widest, highest };
}

describe('the dust-off: the rotor wash on the snow', () => {
  it('needs the rotor turning and the snow under it: none stopped, none from up high', () => {
    expect(dustOff(0, 0, 0)).toBe(0);
    expect(dustOff(0, 10, 60)).toBe(0);
    expect(dustOff(1, DUST_OFF.reach, 60)).toBe(0);
    expect(dustOff(1, 400, -60)).toBe(0);
    expect(dustOff(NaN, NaN, NaN)).toBe(0);
  });

  it('is thickest as it lifts off and as it settles, lighter sat on its skids, and thins the higher it is', () => {
    const lifting = dustOff(1, 4, 60);
    const settling = dustOff(1, 4, -60);
    const sat = dustOff(1, 0, 0);
    const hovering = dustOff(1, 20, 0);
    expect(lifting).toBeGreaterThan(0.95);
    expect(settling).toBeCloseTo(lifting, 9);
    expect(sat).toBeCloseTo(DUST_OFF.idle, 9);
    expect(hovering).toBeLessThan(lifting);
    expect(hovering).toBeGreaterThan(sat);
    let was = Infinity;
    for (const agl of [0, 15, 30, 50, 70, 90, 105]) {
      const k = dustOff(1, agl, 60);
      expect(k).toBeLessThan(was);
      was = k;
    }
    // A rotor only ticking over hardly stirs it.
    expect(dustOff(0.35, 0, 0)).toBeLessThan(0.05);
  });

  it('flown through a lift-off: a cloud on the pad and off it, all of it gone once it is high', () => {
    const { most, widest, highest } = liftOff();
    expect(most.spool).toBeGreaterThan(6);
    expect(most.lift).toBeGreaterThan(most.spool);
    expect(most.lift).toBeGreaterThan(FX_BUDGET.high.particles * 0.35);
    expect(most.high).toBe(0);
    // Blown out from under the disc and along the snow: round the aircraft, never thrown up into the sky.
    const disc = AIRCRAFT.rotor * CRAFT.size;
    expect(widest).toBeGreaterThan(disc);
    expect(widest).toBeLessThan(disc * 3);
    expect(highest).toBeLessThan(70);
  });

  it('keeps to the pool at full detail and at low, and is lighter with reduced motion', () => {
    const full = liftOff();
    const low = liftOff({ low: true });
    const calm = liftOff({ reduced: true });
    expect(full.most.lift).toBeLessThanOrEqual(FX_BUDGET.high.particles);
    expect(low.most.lift).toBeLessThanOrEqual(FX_BUDGET.low.particles);
    expect(low.most.lift).toBeLessThan(full.most.lift);
    expect(calm.most.lift).toBeLessThan(full.most.lift * 0.6);
  });

  it('a slow, careful lift-off raises as thick a cloud as a quick one, and the pool still holds it', () => {
    const quick = liftOff({ climb: 90 });
    const slow = liftOff({ climb: 30 });
    expect(slow.most.lift).toBeLessThanOrEqual(FX_BUDGET.high.particles);
    expect(slow.most.lift).toBeGreaterThan(quick.most.lift * 0.7);
  });
});
