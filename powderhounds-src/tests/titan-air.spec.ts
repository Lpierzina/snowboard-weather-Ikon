// Titan Mountain's air and its sounds, as numbers: the wind and the light snow worst on the summit ridge and eased by
// the timber, the edges' hiss with speed and with the camera in close, and the creek as near as it is.
import { describe, expect, it } from 'vitest';
import { carveVoice, creekLevel, TITAN_SOUND } from '../src/app/titan-sound';
import { stormVoice } from '../src/app/cat-sound';
import { TITAN_AIR, titanAir, titanExposure, titanGust, titanShelter } from '../src/sim/titan-air';
import { TITAN_PADS } from '../src/sim/titan-mountain';
import { titanSky } from '../src/sim/titan-day';

describe('the air on Titan Mountain', () => {
  it('snows lightly all day, with wind on the summit, both runs', () => {
    for (const run of [1, 2]) {
      const sky = titanSky(run, 120);
      expect(sky.snowRate).toBeGreaterThan(0.08);
      expect(sky.snowRate).toBeLessThan(0.3);
      expect(sky.visibility).toBeGreaterThan(0.9);
      expect(sky.label).toMatch(/snow/i);
    }
  });

  it('blows hardest and snows thickest on the ridge, less at the tree line, least on the valley floor', () => {
    expect(titanExposure(TITAN_PADS['titan-summit-lz'].pos.y)).toBe(1);
    let last = Infinity;
    for (let y = 1000; y <= 15000; y += 500) {
      const e = titanExposure(y);
      expect(e).toBeLessThanOrEqual(last + 1e-9);
      last = e;
    }
    expect(titanExposure(5000)).toBeCloseTo(TITAN_AIR.exposure.atTreeline, 5);
    expect(titanExposure(14600)).toBeCloseTo(TITAN_AIR.exposure.atFoot, 5);
    const top = titanAir(TITAN_PADS['glacier-col-lz'].pos, 48, 0);
    const lodge = titanAir(TITAN_PADS['lodge-lz'].pos, 48, 0);
    const base = titanAir(TITAN_PADS['titan-base-lz'].pos, 48, 0);
    expect(top.windKmh).toBeGreaterThan(lodge.windKmh * 1.6);
    expect(lodge.windKmh).toBeGreaterThan(base.windKmh);
    expect(top.snow).toBeGreaterThan(2);
    expect(top.snow).toBeGreaterThan(lodge.snow);
    expect(top.blow).toBeGreaterThan(lodge.blow);
    expect(base.snow).toBeLessThan(1.2);
  });

  it('is muffled in the timber: the thicker the stand round a rider, the less of the wind, and the open snow beside it not', () => {
    // A thick stand, and open snow the same way down the mountain (as exposed, before the trees).
    let thick: { x: number; y: number } | null = null;
    for (let y = 7000; y < 9000 && !thick; y += 40) {
      for (let x = 800; x < 6000 && !thick; x += 40) if (titanShelter({ x, y }) > TITAN_AIR.shelter.most * 0.9) thick = { x, y };
    }
    expect(thick).not.toBeNull();
    let open: { x: number; y: number } | null = null;
    for (let x = 600; x < 6200 && !open; x += 20) if (titanShelter({ x, y: thick!.y }) === 0) open = { x, y: thick!.y };
    expect(open).not.toBeNull();
    const inTrees = titanAir(thick!, 48, 0);
    const inOpen = titanAir(open!, 48, 0);
    expect(inTrees.exposure).toBe(inOpen.exposure);
    expect(inTrees.shelter).toBeGreaterThan(0.5);
    expect(inOpen.shelter).toBe(0);
    expect(inTrees.windKmh).toBeLessThan(inOpen.windKmh * 0.5);
    expect(inTrees.snow).toBeLessThan(inOpen.snow);
    // The muffled wind as heard: quieter, and its hiss gone.
    const out = stormVoice(40, false);
    const under = stormVoice(40, false, inTrees.shelter);
    expect(under.roar).toBeLessThan(out.roar);
    expect(under.howlGain).toBeLessThan(out.howlGain * 0.6);
    expect(under.muffle).toBeLessThan(3000);
    expect(out.muffle).toBe(18000);
    // The snowcat's cab is as it was.
    expect(stormVoice(40, true)).toEqual(stormVoice(40, true, 0));
  });

  it('gusts, slowly, never to nothing and never past a third again', () => {
    let lo = Infinity;
    let hi = -Infinity;
    let fastest = 0;
    let last = titanGust(0);
    for (let t = 0.05; t < 120; t += 0.05) {
      const g = titanGust(t);
      lo = Math.min(lo, g);
      hi = Math.max(hi, g);
      fastest = Math.max(fastest, Math.abs(g - last) / 0.05);
      last = g;
    }
    expect(lo).toBeGreaterThan(0.6);
    expect(hi).toBeLessThan(1.34);
    expect(hi - lo).toBeGreaterThan(0.3);
    // Slow: it takes a couple of seconds at least to come up or die away, never a flutter.
    expect(fastest).toBeLessThan(0.45);
  });
});

describe('the sounds of riding fast on Titan', () => {
  const ride = { speed: 0, turn: 0, close: 0, air: false, soft: false };
  it('hisses louder and higher the faster the Lead goes, and nothing at a crawl or in the air', () => {
    expect(carveVoice({ ...ride, speed: 30 }).gain).toBe(0);
    let last = -1;
    let pitch = -1;
    for (let v = TITAN_SOUND.carve.from; v <= 240; v += 15) {
      const c = carveVoice({ ...ride, speed: v, close: 1 });
      expect(c.gain).toBeGreaterThanOrEqual(last);
      expect(c.hiss).toBeGreaterThanOrEqual(pitch);
      last = c.gain;
      pitch = c.hiss;
    }
    expect(carveVoice({ ...ride, speed: 220, close: 1, air: true }).gain).toBe(0);
  });

  it('swishes on an edge, and is far louder with the camera in close than well back', () => {
    const straight = carveVoice({ ...ride, speed: 200, close: 1 });
    const carving = carveVoice({ ...ride, speed: 200, close: 1, turn: 1.6 });
    expect(carving.gain).toBeGreaterThan(straight.gain * 1.8);
    expect(carving.hiss).toBeGreaterThan(straight.hiss);
    expect(carving.q).toBeGreaterThan(straight.q);
    const back = carveVoice({ ...ride, speed: 200, close: 0, turn: 1.6 });
    expect(back.gain).toBeCloseTo(carving.gain * TITAN_SOUND.carve.far, 6);
    expect(carveVoice({ ...ride, speed: 200, close: 1, turn: 1.6, soft: true }).gain).toBeLessThan(carving.gain);
    for (const bad of [NaN, Infinity]) expect(Number.isFinite(carveVoice({ ...ride, speed: bad, turn: bad, close: bad }).gain)).toBe(true);
  });

  it('hears the creek from its bank out to the far reach, louder near and louder for the stream at the foot', () => {
    expect(creekLevel(Infinity, 10)).toBe(0);
    expect(creekLevel(10 + TITAN_SOUND.creek.far + 1, 10)).toBe(0);
    expect(creekLevel(10, 10)).toBeGreaterThan(creekLevel(200, 10));
    expect(creekLevel(200, 10)).toBeGreaterThan(creekLevel(400, 10));
    expect(creekLevel(20, 18)).toBeGreaterThan(creekLevel(5, 3));
    expect(creekLevel(18, 18)).toBeLessThanOrEqual(1);
  });
});
