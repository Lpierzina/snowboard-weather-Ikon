import { describe, expect, it } from 'vitest';
import { ACTING, DIG_STYLES, DogActing, digStyle, drawnAct, shakeTwist, type ActInput } from '../src/game/characters/dog-acting';
import { drawDog, type DogPose as Drawn } from '../src/game/characters/dog-art';
import { DOG_CLIPS } from '../src/game/characters/manifest';
import { DOG_VERTEX, DogMesh, type DogActPose, type DogPose } from '../src/game/chase/dog';

const FRAME = 1 / 60;

describe("Moxie's acting", () => {
  const base = (over: Partial<ActInput> = {}): ActInput => ({
    time: 0, dt: FRAME, reduced: false, gait: 'idle', speed: 0, heading: 0, at: { x: 0, y: 0 },
    quarry: null, heard: null, working: false, hole: null, allOut: false, under: false, ...over,
  });
  const run = (acting: DogActing, seconds: number, over: (t: number) => Partial<ActInput>, from = 0) => {
    let act = acting.step(base({ time: from, ...over(from) }));
    for (let t = from + FRAME; t < from + seconds; t += FRAME) act = acting.step(base({ time: t, ...over(t) }));
    return act;
  };

  it('creeps low on a squirrel that has not seen her, in front of her and while she is slow', () => {
    const near = { pos: { x: 90, y: 10 }, alarmed: false };
    expect(run(new DogActing(), 1.5, () => ({ gait: 'walk', speed: 30, quarry: near })).crouch).toBeGreaterThan(0.9);
    expect(run(new DogActing(), 1.5, () => ({ gait: 'walk', speed: 30, quarry: near })).drawn).toBe('stalk');
    expect(run(new DogActing(), 1.5, () => ({ speed: 0, quarry: near })).drawn).toBe('crouch');
    // Not on one already running, not at a run herself, not on one behind her, not one far off.
    expect(run(new DogActing(), 1.5, () => ({ gait: 'walk', speed: 30, quarry: { ...near, alarmed: true } })).crouch).toBeLessThan(0.05);
    expect(run(new DogActing(), 1.5, () => ({ gait: 'run', speed: 120, quarry: near })).crouch).toBeLessThan(0.05);
    expect(run(new DogActing(), 1.5, () => ({ gait: 'walk', speed: 30, quarry: { pos: { x: -90, y: 0 }, alarmed: false } })).crouch).toBeLessThan(0.05);
    expect(run(new DogActing(), 1.5, () => ({ gait: 'walk', speed: 30, quarry: { pos: { x: ACTING.stalk.near + 40, y: 0 }, alarmed: false } })).crouch).toBeLessThan(0.05);
  });

  it('turns her head to the squirrel she is on, and her head leads her round a turn', () => {
    const left = run(new DogActing(), 1.5, () => ({ gait: 'walk', speed: 30, quarry: { pos: { x: 80, y: -50 }, alarmed: false } }));
    // Up the map (north, -y) is to her left facing east.
    expect(left.look).toBeGreaterThan(0.3);
    const turning = run(new DogActing(), 0.6, (t) => ({ gait: 'trot', speed: 60, heading: -2 * t }));
    expect(turning.look).toBeGreaterThan(0.1);
  });

  it('stops on a sound and listens: head over to one side, then the other', () => {
    const acting = new DogActing();
    const one = run(acting, 1.2, () => ({ heard: { x: 0, y: 1 } }));
    expect(one.listen).toBeGreaterThan(0.9);
    expect(one.drawn).toBe('listen');
    const other = run(acting, ACTING.listen.flip, () => ({ heard: { x: 0, y: 1 } }), 1.2);
    expect(Math.sign(other.cock)).toBe(-Math.sign(one.cock));
    expect(Math.abs(other.cock)).toBeGreaterThan(0.2);
    // Not at a run.
    expect(run(new DogActing(), 1.2, () => ({ gait: 'run', speed: 120, heard: { x: 0, y: 1 } })).listen).toBeLessThan(0.05);
  });

  it('with nothing to go on and work to do, stands with her nose up into the wind', () => {
    const act = run(new DogActing(), 3, () => ({ working: true }));
    expect(act.wind).toBeGreaterThan(0.85);
    expect(act.drawn).toBe('wind');
    // Turned toward where the wind comes from: the north-west is ahead and to her left facing north.
    const north = run(new DogActing(), 3, () => ({ working: true, heading: -Math.PI / 2 }));
    expect(north.look).toBeGreaterThan(0.2);
    // Off duty she just stands; and not while she is moving.
    expect(run(new DogActing(), 3, () => ({ working: false })).wind).toBeLessThan(0.05);
    expect(run(new DogActing(), 3, () => ({ working: true, gait: 'trot', speed: 60 })).wind).toBeLessThan(0.05);
  });

  it('digs a different way every few seconds and at each hole: all four ways come round', () => {
    const seen = new Set<string>();
    for (let t = 0; t < 120; t += 1) seen.add(digStyle(7, t).style);
    expect([...seen].sort()).toEqual([...DIG_STYLES].sort());
    // Held for a while at once, not changed every frame.
    expect(digStyle(7, 0.1).style).toBe(digStyle(7, ACTING.dig.every - 0.1).style);
    const holes = new Set<string>();
    for (let h = 0; h < 12; h++) holes.add(`${digStyle(h, 0).style}/${digStyle(h, 0).side}`);
    expect(holes.size).toBeGreaterThan(2);
    const act = run(new DogActing(), 0.5, () => ({ gait: 'dig', hole: 3 }));
    expect(act.drawn).toBe(drawnAct({ ...act, shake: null }, 'dig', false));
    expect(['dig', 'dig-both', 'dig-side', 'dig-nose']).toContain(act.drawn);
  });

  it('shakes the snow off once everyone is out, when she next stands still, and throws it three times', () => {
    const acting = new DogActing();
    run(acting, 1, () => ({ gait: 'dig', hole: 1, working: true }));
    // The last one comes out while she is still at the hole: she finishes, then stands, then shakes.
    let started: number | null = null;
    let ended: number | null = null;
    let flings = 0;
    for (let t = 1; t < 9; t += FRAME) {
      const act = acting.step(base({ time: t, allOut: true, gait: t < 2 ? 'dig' : 'idle', hole: 1 }));
      if (act.fling) flings++;
      if (act.shake !== null && started === null) started = t;
      if (act.shake === null && started !== null && ended === null) ended = t;
      if (act.shake !== null) expect(act.drawn).toBe('shake');
    }
    expect(started).not.toBeNull();
    expect(started!).toBeGreaterThanOrEqual(2);
    expect(ended! - started!).toBeCloseTo(ACTING.shake.seconds, 1);
    expect(flings).toBe(3);
    // Once only: she does not shake again while everyone stays out.
    let again = false;
    for (let t = 9; t < 20; t += FRAME) again ||= acting.step(base({ time: t, allOut: true })).shake !== null;
    expect(again).toBe(false);
  });

  it('shakes off after coming up out of the powder, if she stops; not if she runs on', () => {
    const stops = new DogActing();
    run(stops, 0.5, () => ({ under: true, gait: 'bound', speed: 80 }));
    let shook = false;
    for (let t = 0.5; t < 3; t += FRAME) shook ||= stops.step(base({ time: t, speed: t < 1 ? 60 : 0 })).shake !== null;
    expect(shook).toBe(true);
    const runs = new DogActing();
    run(runs, 0.5, () => ({ under: true, gait: 'bound', speed: 80 }));
    let ran = false;
    for (let t = 0.5; t < 4; t += FRAME) ran ||= runs.step(base({ time: t, gait: 'run', speed: 120 })).shake !== null;
    expect(ran).toBe(false);
  });

  it('twists from her head back to her tail, building and dying away', () => {
    expect(shakeTwist(10, 0, 3.3, false)).toBeCloseTo(0, 6);
    expect(shakeTwist(10, 1, 3.3, false)).toBeCloseTo(0, 6);
    let most = 0;
    for (let t = 0; t < 1; t += 0.01) most = Math.max(most, Math.abs(shakeTwist(10, 0.5, t, false)));
    expect(most).toBeCloseTo(ACTING.shake.twist, 1);
    // Head and tail are not in step.
    expect(Math.abs(shakeTwist(14, 0.5, 0.31, false) - shakeTwist(-14, 0.5, 0.31, false))).toBeGreaterThan(0.1);
    // Gentler with reduced motion.
    expect(Math.abs(shakeTwist(10, 0.5, 0.05, true))).toBeLessThan(Math.abs(shakeTwist(10, 0.5, 0.05, false)) + 1e-9);
  });
});

describe('Moxie in the follow camera: her stride, her head and her acting', () => {
  const NONE: DogActPose = { crouch: 0, wind: 0, listen: 0, cock: 0, look: 0, shake: null, dig: { style: 'paws', side: 1 } };
  const pose = (over: Partial<DogPose> = {}): DogPose => ({
    gait: 'idle', phase: 0, speed: 0, jump: 0, rise: 0, time: 0, heading: 0, reduced: false, ground: () => 0, ...over,
  });
  /** Builds a second and a half of the same pose, so every eased part of her has settled, and returns the last. */
  const settled = (over: Partial<DogPose>, act: Partial<DogActPose> | null = null): DogMesh => {
    const mesh = new DogMesh();
    for (let i = 0; i <= 90; i++) mesh.build(pose({ ...over, time: i * FRAME, phase: (i * FRAME * 2) % 1, act: act ? { ...NONE, ...act } : null }));
    return mesh;
  };
  const top = (m: DogMesh): number => {
    let z = -Infinity;
    for (let i = 0; i < m.count * DOG_VERTEX; i += DOG_VERTEX) z = Math.max(z, m.data[i + 2]);
    return z;
  };
  const bottom = (m: DogMesh): number => {
    let z = Infinity;
    for (let i = 0; i < m.count * DOG_VERTEX; i += DOG_VERTEX) z = Math.min(z, m.data[i + 2]);
    return z;
  };

  it('eases from a walk into a trot: no paw jumps to its new place in the stride', () => {
    const mesh = new DogMesh();
    const at = (i: number, gait: 'walk' | 'trot'): Float32Array => {
      mesh.build(pose({ gait, speed: 40, time: i * FRAME, phase: (i * FRAME * 2.5) % 1 }));
      return mesh.data.slice(0, mesh.count * DOG_VERTEX);
    };
    let before = at(0, 'walk');
    for (let i = 1; i < 60; i++) before = at(i, 'walk');
    const after = at(60, 'trot');
    let moved = 0;
    for (let i = 0; i < Math.min(before.length, after.length); i += DOG_VERTEX) {
      moved = Math.max(moved, Math.hypot(after[i] - before[i], after[i + 1] - before[i + 1], after[i + 2] - before[i + 2]));
    }
    // A walk's and a trot's feet are as much as half a stride apart in their cycles; the change is spread over frames.
    expect(moved).toBeLessThan(1.6);
  });

  it('creeps low on a squirrel, stands tall with her nose up into the wind, and turns her head', () => {
    const plain = settled({ gait: 'idle' });
    const low = settled({ gait: 'idle' }, { crouch: 1 });
    expect(top(low)).toBeLessThan(top(plain) - 3);
    // Still on her feet on the snow, her tail out behind her: no lower in the snow than her booties stood up.
    expect(bottom(low)).toBeGreaterThan(bottom(plain) - 0.1);
    expect(bottom(settled({ gait: 'walk', speed: 25 }, { crouch: 1 }))).toBeGreaterThan(bottom(plain) - 0.1);
    const wind = settled({ gait: 'idle' }, { wind: 1 });
    expect(wind.nose.z).toBeGreaterThan(plain.nose.z + 3);
    const look = settled({ gait: 'idle' }, { look: 0.8 });
    // Her nose to her left (+y of her own axes is the map's -y facing east).
    expect(look.nose.y).toBeGreaterThan(2);
    expect(Math.abs(plain.nose.y)).toBeLessThan(1e-6);
  });

  it('cocks her head to listen: her head tips, her body does not', () => {
    const plain = settled({ gait: 'idle' });
    const cocked = settled({ gait: 'idle' }, { listen: 1, cock: 0.36 });
    expect(cocked.count).toBe(plain.count);
    let headMoved = 0;
    let bodyMoved = 0;
    for (let i = 0; i < plain.count * DOG_VERTEX; i += DOG_VERTEX) {
      const d = Math.abs(cocked.data[i + 1] - plain.data[i + 1]);
      if (plain.data[i] > 16) headMoved = Math.max(headMoved, d);
      if (plain.data[i] < 0) bodyMoved = Math.max(bodyMoved, d);
    }
    expect(headMoved).toBeGreaterThan(1);
    expect(bodyMoved).toBeLessThan(1e-6);
  });

  it('digs four ways: each its own shape, and from the side of the hole she comes round it', () => {
    const shapes = DIG_STYLES.map((style) => settled({ gait: 'dig', heading: 0 }, { dig: { style, side: 1 } }));
    for (let a = 0; a < shapes.length; a++) {
      for (let b = a + 1; b < shapes.length; b++) {
        let diff = 0;
        for (let i = 0; i < Math.min(shapes[a].count, shapes[b].count) * DOG_VERTEX; i += DOG_VERTEX) diff = Math.max(diff, Math.abs(shapes[a].data[i + 2] - shapes[b].data[i + 2]));
        expect(diff).toBeGreaterThan(0.5);
      }
    }
    // From the side she has come round: the long axis of her whole figure is turned off her heading. Her nose
    // point is in her own axes, so the turn is read off the figure as the map has it.
    const axis = (m: DogMesh): number => {
      let sx = 0, sy = 0, n = 0;
      for (let i = 0; i < m.count * DOG_VERTEX; i += DOG_VERTEX) { sx += m.data[i]; sy += m.data[i + 1]; n++; }
      const mx = sx / n, my = sy / n;
      let xx = 0, yy = 0, xy = 0;
      for (let i = 0; i < m.count * DOG_VERTEX; i += DOG_VERTEX) {
        const dx = m.data[i] - mx, dy = m.data[i + 1] - my;
        xx += dx * dx; yy += dy * dy; xy += dx * dy;
      }
      return 0.5 * Math.atan2(2 * xy, xx - yy);
    };
    expect(Math.abs(axis(shapes[DIG_STYLES.indexOf('paws')]))).toBeLessThan(0.08);
    expect(Math.abs(axis(shapes[DIG_STYLES.indexOf('side')]))).toBeGreaterThan(0.4);
  });

  it('shakes off with her paws planted: her coat twists, her feet stay on the snow', () => {
    const plain = settled({ gait: 'idle' });
    const mesh = new DogMesh();
    let most = 0;
    for (let i = 0; i <= 40; i++) {
      mesh.build(pose({ gait: 'idle', time: 2 + i * FRAME, act: { ...NONE, shake: i / 80 } }));
      expect(bottom(mesh)).toBeGreaterThan(bottom(plain) - 0.1);
      for (let v = 0; v < Math.min(mesh.count, plain.count) * DOG_VERTEX; v += DOG_VERTEX) most = Math.max(most, Math.abs(mesh.data[v + 1] - plain.data[v + 1]));
    }
    expect(most).toBeGreaterThan(2);
    expect(mesh.data.slice(0, mesh.count * DOG_VERTEX).every(Number.isFinite)).toBe(true);
  });
});

describe('Moxie on the field view: the new poses', () => {
  /** A canvas that takes every call and counts the round dots drawn. */
  const canvas = () => {
    let arcs = 0;
    const target: Record<string, unknown> = {};
    const ctx = new Proxy(target, {
      get(t, key: string) {
        if (key in t) return t[key];
        if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop: () => {} });
        if (key === 'arc') return () => { arcs++; };
        return () => {};
      },
      set(t, key: string, value) {
        t[key] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, arcs: () => arcs };
  };

  it('has a clip for each, and draws each from every side through its whole cycle', () => {
    const poses: Drawn[] = ['stalk', 'crouch', 'wind', 'listen', 'dig-both', 'dig-side', 'dig-nose', 'shake'];
    for (const pose of poses) {
      expect(DOG_CLIPS[pose]).toBeDefined();
      for (let dir = 0; dir < 8; dir++) {
        for (let k = 0; k < 1; k += 0.25) expect(() => drawDog(canvas().ctx, (dir / 8) * Math.PI * 2, pose, k)).not.toThrow();
      }
    }
  });

  it('throws snow off her coat in a shake-off and out of the hole as she digs', () => {
    const stand = canvas();
    drawDog(stand.ctx, 0.5, 'stand', 0.5);
    const shake = canvas();
    drawDog(shake.ctx, 0.5, 'shake', 0.5);
    expect(shake.arcs()).toBeGreaterThan(stand.arcs() + 10);
    const dig = canvas();
    drawDog(dig.ctx, 0.5, 'dig-side', 0.3);
    expect(dig.arcs()).toBeGreaterThan(stand.arcs() + 3);
  });
});
