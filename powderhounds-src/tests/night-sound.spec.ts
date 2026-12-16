// What the Night Avalanche sounds like, as the recipes the audio is built from: a car's horn and not a whistle, a
// phone that rings and stops, planks under the track, the river by how near it is, the engine in the tunnel.
import { describe, expect, it } from 'vitest';
import { CAR_HORN, CAR_PHONE, HAZARD_TICK, PLANKS, PLUNGE, RIVER_SOUND, ROOF_BANG, TUNNEL_SOUND, phoneNotes, plankNote, planksCrossed, riverLevel, tunnelEcho } from '../src/app/night-sound';
import { HAZARD, hazardBlink, hazardGlow } from '../src/sim/night-road';

describe('the car horn', () => {
  it('is two notes a third apart sounded together, low in the ear and nothing like the pea whistle', () => {
    expect(CAR_HORN.notes).toHaveLength(2);
    const ratio = CAR_HORN.notes[1] / CAR_HORN.notes[0];
    // Between a minor third and a fourth: a major third, near enough, as a car's pair of horns is.
    expect(ratio).toBeGreaterThan(1.19);
    expect(ratio).toBeLessThan(1.3);
    // The whistle under the snow is up at 2,300 Hz; a horn is an octave and more below a spoken voice's top.
    for (const n of CAR_HORN.notes) {
      expect(n).toBeGreaterThan(300);
      expect(n).toBeLessThan(600);
    }
    expect(CAR_HORN.saw + CAR_HORN.square).toBeCloseTo(1, 5);
  });

  it('is leaned on for help: two short blasts and a long one that do not run into each other', () => {
    expect(CAR_HORN.blasts).toHaveLength(3);
    for (let i = 1; i < CAR_HORN.blasts.length; i++) {
      const before = CAR_HORN.blasts[i - 1];
      expect(CAR_HORN.blasts[i].at).toBeGreaterThan(before.at + before.long);
    }
    expect(CAR_HORN.blasts[2].long).toBeGreaterThan(CAR_HORN.blasts[0].long * 2);
  });

  it('is muffled under the snow and clear once the car is dug out', () => {
    expect(CAR_HORN.muffle).toBeLessThan(CAR_HORN.open / 2);
    expect(CAR_HORN.muffle).toBeGreaterThan(CAR_HORN.notes[1] * 2);
  });
});

describe('the phone in the buried car', () => {
  it('rings twice, the same rising figure run twice to a ring, each note after the one before', () => {
    const notes = phoneNotes();
    expect(notes).toHaveLength(CAR_PHONE.rings.length * CAR_PHONE.runs * CAR_PHONE.notes.length);
    for (let i = 1; i < notes.length; i++) expect(notes[i].at).toBeGreaterThan(notes[i - 1].at);
    const first = notes.slice(0, CAR_PHONE.notes.length).map((n) => n.freq);
    expect(first).toEqual([...CAR_PHONE.notes]);
    expect(first[1]).toBeGreaterThan(first[0]);
    expect(first[2]).toBeGreaterThan(first[1]);
    // There is quiet between the rings.
    const perRing = CAR_PHONE.runs * CAR_PHONE.notes.length;
    expect(notes[perRing].at - notes[perRing - 1].at).toBeGreaterThan(CAR_PHONE.note * 3);
  });

  it('is far above the horn and the radio’s voice band, so it is neither', () => {
    for (const n of CAR_PHONE.notes) expect(n).toBeGreaterThan(CAR_HORN.notes[1] * 2);
  });
});

describe('the other sounds of the slide and the road', () => {
  it('bangs on the roof low and dull, three and then two', () => {
    expect(ROOF_BANG.at).toHaveLength(5);
    expect(ROOF_BANG.at[3] - ROOF_BANG.at[2]).toBeGreaterThan((ROOF_BANG.at[1] - ROOF_BANG.at[0]) * 1.5);
    expect(ROOF_BANG.from).toBeLessThan(200);
    expect(ROOF_BANG.to).toBeLessThan(ROOF_BANG.from);
  });

  it('clicks a relay on and a lower one off, quietly, and only near the car', () => {
    expect(HAZARD_TICK.on).toBeGreaterThan(HAZARD_TICK.off);
    expect(HAZARD_TICK.gain).toBeLessThan(0.1);
    expect(HAZARD_TICK.earshot).toBeLessThan(400);
  });

  it('knocks once for each plank the sled crosses, the same plank always the same note', () => {
    expect(planksCrossed(0, PLANKS.every - 1)).toBe(0);
    expect(planksCrossed(0, PLANKS.every)).toBe(1);
    expect(planksCrossed(100, 100 + PLANKS.every * 5)).toBe(5);
    expect(planksCrossed(400, 300)).toBe(planksCrossed(300, 400));
    const seen = new Set<number>();
    for (let t = 0; t < PLANKS.every * 40; t += PLANKS.every) {
      const n = plankNote(t + 3);
      expect(n).toBe(plankNote(t + PLANKS.every - 1));
      expect(n).toBeGreaterThanOrEqual(PLANKS.pitch[0]);
      expect(n).toBeLessThanOrEqual(PLANKS.pitch[1]);
      seen.add(Math.round(n));
    }
    // Not one note over and over: an old deck is not in tune.
    expect(seen.size).toBeGreaterThan(5);
  });

  it('goes through the trestle with a crack, a thump, and the river a moment after', () => {
    expect(PLUNGE.crack.from).toBeGreaterThan(PLUNGE.crack.to);
    expect(PLUNGE.thump.from).toBeLessThan(PLUNGE.crack.to);
    expect(PLUNGE.splash.at).toBeGreaterThan(PLUNGE.crack.long + PLUNGE.thump.long);
  });

  it('has the river loud on the bank, fainter from the road and gone in the timber', () => {
    expect(riverLevel(0)).toBe(1);
    expect(riverLevel(RIVER_SOUND.near)).toBe(1);
    expect(riverLevel(RIVER_SOUND.far)).toBe(0);
    expect(riverLevel(RIVER_SOUND.far + 500)).toBe(0);
    expect(riverLevel(Infinity)).toBe(0);
    let last = 1;
    for (let gap = RIVER_SOUND.near; gap <= RIVER_SOUND.far; gap += 30) {
      const level = riverLevel(gap);
      expect(level).toBeLessThanOrEqual(last);
      last = level;
    }
  });

  it('brings the engine back off the tunnel’s walls and shuts the river out, by how far under the roof the sled is', () => {
    expect(tunnelEcho(0)).toEqual({ wet: 0, river: 1 });
    const half = tunnelEcho(0.5);
    const full = tunnelEcho(1);
    expect(half.wet).toBeGreaterThan(0);
    expect(full.wet).toBeGreaterThan(half.wet);
    expect(full.wet).toBeCloseTo(TUNNEL_SOUND.wet, 5);
    expect(full.river).toBeCloseTo(TUNNEL_SOUND.river, 5);
    expect(half.river).toBeLessThan(1);
    expect(tunnelEcho(3)).toEqual(full);
    // An echo that dies away: each return quieter than the last.
    expect(TUNNEL_SOUND.feedback).toBeLessThan(1);
  });
});

describe('the hazard lights', () => {
  it('flash about once a second: on for half of it, off for the rest, and never a hard cut', () => {
    expect(HAZARD.every).toBeGreaterThan(0.6);
    expect(HAZARD.every).toBeLessThan(1.2);
    let on = 0;
    let most = 0;
    let last = hazardBlink(0);
    const steps = 860;
    for (let i = 1; i <= steps; i++) {
      const now = hazardBlink((i / steps) * HAZARD.every);
      expect(now).toBeGreaterThanOrEqual(0);
      expect(now).toBeLessThanOrEqual(1);
      most = Math.max(most, Math.abs(now - last));
      if (now > 0.5) on++;
      last = now;
    }
    expect(on / steps).toBeGreaterThan(0.4);
    expect(on / steps).toBeLessThan(0.62);
    expect(most).toBeLessThan(0.05);
    expect(hazardBlink(HAZARD.every * 0.3)).toBe(1);
    expect(hazardBlink(HAZARD.every * 0.9)).toBe(0);
    expect(hazardBlink(HAZARD.every * 7.3)).toBeCloseTo(hazardBlink(HAZARD.every * 0.3), 5);
    expect(hazardBlink(-HAZARD.every * 0.7)).toBe(1);
  });

  it('glow dim and narrow through the snow, and wider and brighter as the car is dug out', () => {
    const lit = HAZARD.every * 0.3;
    const buried = hazardGlow(lit, 0);
    const half = hazardGlow(lit, 0.5);
    const open = hazardGlow(lit, 1);
    expect(buried.strength).toBeGreaterThan(0.5);
    expect(half.strength).toBeGreaterThan(buried.strength);
    expect(open.strength).toBeGreaterThan(buried.strength * 1.8);
    expect(open.radius).toBeGreaterThan(buried.radius * 1.5);
    expect(hazardGlow(lit, 4)).toEqual(open);
    // Between flashes there is no glow at all, buried or not.
    expect(hazardGlow(HAZARD.every * 0.9, 0).strength).toBe(0);
    expect(hazardGlow(HAZARD.every * 0.9, 1).strength).toBe(0);
  });
});
