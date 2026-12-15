// Procedural sound. Every cue here also has a visible counterpart in the HUD
// or the world, so the game reads the same with sound off.

import { SLED_SOUND, backfires, nextCrackle, sledVoice, stepBoost, stepChirp } from './sled-sound';

export type SoundName =
  | 'click'
  | 'deny'
  | 'radio'
  | 'bark'
  | 'whine'
  | 'dig'
  | 'paw-dig'
  | 'ping-0'
  | 'ping-1'
  | 'ping-2'
  | 'ping-3'
  | 'ping-4'
  | 'strike'
  | 'blast'
  | 'slide'
  | 'found'
  | 'good'
  | 'engine'
  | 'rotor'
  | 'whistle'
  | 'alarm'
  | 'bump'
  | 'tumble'
  | 'switch'
  | 'hop'
  | 'paw'
  | 'sniff'
  | 'chirp'
  | 'chatter'
  | 'buried-whistle'
  | 'buried-shout'
  | 'buried-radio';

export class Sound {
  enabled = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private chairWind: { source: AudioBufferSourceNode; gain: GainNode; level: number } | null = null;
  private sled: {
    sources: OscillatorNode[]; a: OscillatorNode; b: OscillatorNode; sub: OscillatorNode; tone: BiquadFilterNode; body: GainNode; lopeDepth: GainNode;
    whistle: OscillatorNode; whistleGain: GainNode; out: GainNode; boost: number; throttle: number; crackleIn: number;
    lope: OscillatorNode; subGain: GainNode; whine: OscillatorNode; whineGain: GainNode; chirp: number;
  } | null = null;
  /** How many shovelfuls and rakes of a paw have sounded, which is what makes each a little unlike the last. */
  private digs = 0;
  /** How loud whatever is being played now is, against its written level: something far off is the same sound, quieter. */
  private level = 1;

  /** Browsers only allow audio after a gesture, so this is called from the first key or click. */
  unlock(): void {
    if (this.ctx || !this.enabled) {
      if (this.ctx?.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AudioCtor = window.AudioContext;
    if (!AudioCtor) return;
    try {
      this.ctx = new AudioCtor();
    } catch {
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.32;
    this.master.connect(this.ctx.destination);
    const length = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.setChairWind(0);
    if (!on) this.setSledEngine(null);
    if (!on && this.ctx) void this.ctx.suspend();
    if (on) this.unlock();
  }

  /** One quiet, filtered wind bed during the off-duty chair ride. */
  setChairWind(level: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const now = ctx.currentTime;
    if (!this.enabled || level <= 0) {
      if (this.chairWind) {
        this.chairWind.gain.gain.setTargetAtTime(0, now, 0.1);
        this.chairWind.source.stop(now + 0.4);
        this.chairWind = null;
      }
      return;
    }
    if (ctx.state !== 'running') return;
    if (!this.chairWind) {
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 680;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(tone).connect(gain).connect(this.master);
      source.onended = () => { source.disconnect(); tone.disconnect(); gain.disconnect(); };
      source.start(now);
      this.chairWind = { source, gain, level: 0 };
    }
    if (Math.abs(level - this.chairWind.level) < 0.01) return;
    this.chairWind.level = level;
    this.chairWind.gain.gain.setTargetAtTime(level, now, 0.3);
  }

  /**
   * The fast sled's engine, while it is being driven: a continuous voice set each frame from its revs and throttle
   * (see sled-sound.ts), with bangs on the overrun. `null` shuts it off.
   */
  setSledEngine(state: { rev: number; throttle: number; over?: number; dt: number } | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const now = ctx.currentTime;
    if (!this.enabled || !state) {
      const e = this.sled;
      if (e) {
        e.out.gain.setTargetAtTime(0, now, 0.08);
        for (const node of e.sources) node.stop(now + 0.4);
        this.sled = null;
      }
      return;
    }
    if (ctx.state !== 'running') return;
    if (!this.sled) {
      // Two saws a fifth apart and a square an octave down, through one low-pass: the engine. A sine above: the turbo.
      const a = ctx.createOscillator();
      const b = ctx.createOscillator();
      const sub = ctx.createOscillator();
      a.type = 'sawtooth';
      b.type = 'sawtooth';
      sub.type = 'square';
      const mix = ctx.createGain();
      mix.gain.value = 0.5;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.6;
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.Q.value = 1.4;
      const lope = ctx.createOscillator();
      lope.type = 'sine';
      lope.frequency.value = SLED_SOUND.lope;
      const lopeDepth = ctx.createGain();
      lopeDepth.gain.value = 0;
      const body = ctx.createGain();
      body.gain.value = 0;
      const whistle = ctx.createOscillator();
      whistle.type = 'sine';
      const whistleGain = ctx.createGain();
      whistleGain.gain.value = 0;
      // The overboost's whine: a thin saw well above the engine's note, with the bottom taken off it.
      const whine = ctx.createOscillator();
      whine.type = 'sawtooth';
      const whineTone = ctx.createBiquadFilter();
      whineTone.type = 'highpass';
      whineTone.frequency.value = 700;
      const whineGain = ctx.createGain();
      whineGain.gain.value = 0;
      const out = ctx.createGain();
      out.gain.value = 0;
      whine.connect(whineTone).connect(whineGain).connect(out);
      a.connect(mix);
      b.connect(mix);
      sub.connect(subGain).connect(mix);
      mix.connect(tone).connect(body).connect(out);
      lope.connect(lopeDepth).connect(body.gain);
      whistle.connect(whistleGain).connect(out);
      out.connect(this.master);
      const sources = [a, b, sub, lope, whistle, whine];
      for (const node of sources) node.start(now);
      a.onended = () => { for (const n of [a, b, sub, lope, whistle, whine, whineTone, whineGain, mix, subGain, tone, lopeDepth, body, whistleGain, out]) n.disconnect(); };
      out.gain.setTargetAtTime(1, now, 0.15);
      this.sled = { sources, a, b, sub, tone, body, lopeDepth, whistle, whistleGain, out, boost: 0, throttle: 0, crackleIn: Infinity, lope, subGain, whine, whineGain, chirp: 0 };
    }
    const e = this.sled;
    const rev = Math.max(0, Math.min(1, state.rev));
    const had = e.boost;
    e.boost = stepBoost(e.boost, rev, state.throttle, state.dt);
    e.chirp = stepChirp(e.chirp, had, e.boost, state.dt);
    const v = sledVoice(Math.max(0, state.rev), state.throttle, e.boost, e.chirp, state.over ?? 0);
    const k = 0.06;
    e.a.frequency.setTargetAtTime(v.note, now, k);
    e.b.frequency.setTargetAtTime(v.note * 1.498, now, k);
    e.sub.frequency.setTargetAtTime(v.note / 2, now, k);
    e.tone.frequency.setTargetAtTime(v.cutoff, now, 0.09);
    e.body.gain.setTargetAtTime(v.gain, now, 0.07);
    e.lopeDepth.gain.setTargetAtTime(v.gain * v.lope, now, 0.1);
    e.whistle.frequency.setTargetAtTime(v.whistle, now, 0.12);
    e.whistleGain.gain.setTargetAtTime(v.whistleGain, now, 0.05);
    e.lope.frequency.setTargetAtTime(v.lopeRate, now, 0.2);
    e.subGain.gain.setTargetAtTime(v.sub, now, 0.15);
    e.whine.frequency.setTargetAtTime(v.whine, now, k);
    e.whineGain.gain.setTargetAtTime(v.whineGain, now, 0.12);
    // Let right off with the revs up: the blow-off valve, then it bangs; and it crackles for as long as it coasts.
    const bangs = backfires(e.throttle, state.throttle, rev, Math.random);
    if (bangs.length) {
      this.level = 1;
      if (e.boost > SLED_SOUND.blowOff) this.hiss(0.26, 5200, 1500, 0.16 * e.boost, 0, 0.7);
      for (const bang of bangs) this.backfire(bang.at, bang.hard);
      e.crackleIn = SLED_SOUND.over + nextCrackle(rev, state.throttle, Math.random);
    } else if (state.throttle > SLED_SOUND.shut || rev < SLED_SOUND.rev) e.crackleIn = Infinity;
    else {
      e.crackleIn -= state.dt;
      if (e.crackleIn <= 0) {
        this.level = 1;
        this.backfire(0, 0.25 + 0.3 * Math.random());
        e.crackleIn = nextCrackle(rev, state.throttle, Math.random);
      }
    }
    e.throttle = state.throttle;
  }

  /** One bang out of the exhaust: a crack of noise and a thump under it. */
  private backfire(delay: number, hard: number): void {
    this.hiss(0.05 + 0.04 * hard, 1900, 260, 0.5 * hard, delay, 0.6);
    this.tone(150, 46, 0.07 + 0.05 * hard, 'square', 0.22 * hard, delay);
  }

  private tone(freq: number, to: number, duration: number, type: OscillatorType, gain: number, delay = 0): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * this.level), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }

  private hiss(duration: number, from: number, to: number, gain: number, delay = 0, q = 0.8): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, to), t + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain * this.level), t + Math.min(0.05, duration * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + duration + 0.05);
  }

  /** `level` is how much of the sound arrives, 0..1: what is heard from far off, or from under the snow. */
  play(name: SoundName, level = 1): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.level = Math.min(1, Math.max(0.05, level));
    try {
      this.voice(name);
    } finally {
      this.level = 1;
    }
  }

  private voice(name: SoundName): void {
    switch (name) {
      case 'click':
        this.tone(880, 660, 0.06, 'triangle', 0.25);
        break;
      case 'deny':
        this.tone(220, 160, 0.16, 'square', 0.14);
        break;
      case 'radio':
        this.hiss(0.09, 2400, 1800, 0.18);
        this.tone(1250, 1250, 0.07, 'sine', 0.12, 0.08);
        break;
      case 'bark':
        this.tone(420, 250, 0.11, 'sawtooth', 0.4);
        this.hiss(0.1, 900, 500, 0.3);
        this.tone(460, 240, 0.12, 'sawtooth', 0.4, 0.2);
        this.hiss(0.1, 900, 500, 0.3, 0.2);
        break;
      case 'whine':
        this.tone(700, 1100, 0.22, 'sine', 0.2);
        this.tone(1100, 760, 0.2, 'sine', 0.16, 0.2);
        break;
      case 'dig': {
        // A shovelful: the blade bites into the debris, levers through it, and the load lands on the heap. No two
        // are quite the same, so a minute of digging is not one sound over and over.
        const v = 0.88 + 0.24 * ((this.digs++ * 0.618) % 1);
        this.hiss(0.05, 3200 * v, 1500 * v, 0.4, 0, 1.4);
        this.tone(150 * v, 68, 0.08, 'sine', 0.24, 0.015);
        this.hiss(0.17, 1500 * v, 420, 0.42, 0.04, 0.6);
        this.hiss(0.16, 760 * v, 220, 0.2, 0.3, 0.5);
        break;
      }
      case 'paw-dig': {
        // Moxie's own digging: quick rakes of her forepaws through loose snow, lighter and higher than a shovel.
        const v = 0.9 + 0.2 * ((this.digs++ * 0.618) % 1);
        for (let i = 0; i < 3; i++) this.hiss(0.06, 2700 * v, 1150 * v, 0.3 - 0.04 * i, i * 0.085, 1.1);
        this.hiss(0.12, 900, 300, 0.12, 0.2, 0.5);
        break;
      }
      case 'ping-0':
      case 'ping-1':
      case 'ping-2':
      case 'ping-3':
      case 'ping-4': {
        const level = Number(name.slice(-1));
        const f = 420 + level * 150;
        this.tone(f, f, 0.2, 'sine', 0.3);
        for (let i = 1; i <= level; i++) this.tone(f * 1.5, f * 1.5, 0.07, 'sine', 0.2, 0.1 + i * 0.09);
        break;
      }
      case 'strike':
        for (let i = 0; i < 4; i++) this.tone(1320, 1320, 0.09, 'square', 0.16, i * 0.1);
        break;
      case 'blast':
        this.tone(140, 34, 0.5, 'sine', 0.9);
        this.hiss(0.5, 700, 90, 0.6, 0, 0.4);
        break;
      case 'slide':
        this.hiss(3.6, 240, 70, 0.75, 0, 0.3);
        this.tone(64, 38, 3.2, 'sine', 0.5);
        break;
      case 'found':
        [523, 659, 784].forEach((f, i) => this.tone(f, f, 0.2, 'triangle', 0.3, i * 0.12));
        break;
      case 'good':
        this.tone(660, 660, 0.12, 'triangle', 0.25);
        this.tone(880, 880, 0.18, 'triangle', 0.25, 0.12);
        break;
      case 'engine':
        this.tone(92, 120, 0.3, 'sawtooth', 0.12);
        this.hiss(0.3, 300, 420, 0.1);
        break;
      case 'rotor':
        for (let i = 0; i < 6; i++) this.hiss(0.09, 180, 110, 0.5, i * 0.12, 1.2);
        break;
      case 'whistle':
        this.tone(1500, 2100, 0.14, 'sine', 0.22);
        this.tone(2100, 1600, 0.2, 'sine', 0.22, 0.14);
        break;
      case 'bump':
        this.tone(170, 90, 0.09, 'sine', 0.4);
        this.hiss(0.08, 900, 300, 0.25);
        break;
      case 'tumble':
        this.tone(150, 60, 0.2, 'sine', 0.6);
        this.hiss(0.34, 1400, 300, 0.5, 0.04, 0.5);
        break;
      case 'switch':
        this.tone(520, 780, 0.09, 'triangle', 0.26);
        this.tone(780, 1040, 0.12, 'triangle', 0.24, 0.09);
        break;
      case 'hop':
        this.tone(300, 620, 0.09, 'sine', 0.2);
        break;
      case 'paw':
        this.tone(130, 70, 0.07, 'sine', 0.3);
        this.hiss(0.09, 1100, 400, 0.22, 0, 0.5);
        break;
      case 'sniff':
        this.hiss(0.07, 2600, 3400, 0.16, 0, 1.4);
        this.hiss(0.09, 2800, 3600, 0.2, 0.11, 1.4);
        break;
      case 'chirp':
        // A squirrel spooked: three quick, thin notes, each falling away.
        this.tone(3500, 2500, 0.05, 'triangle', 0.13);
        this.tone(3800, 2700, 0.045, 'triangle', 0.12, 0.075);
        this.tone(3350, 2300, 0.06, 'triangle', 0.1, 0.15);
        break;
      case 'chatter':
        // The last minute: the whole timber at it, one after another.
        for (let i = 0; i < 7; i++) this.tone(3100 + ((i * 370) % 900), 2300 + ((i * 210) % 500), 0.05, 'triangle', 0.1, i * 0.085 + (i % 2) * 0.02);
        break;
      case 'buried-whistle':
        // A pea whistle blown under a metre of snow: thin, a little unsteady, and three of them, the way help is called.
        for (let i = 0; i < 3; i++) {
          this.tone(2350, 2280, 0.26, 'sine', 0.13, i * 0.36);
          this.tone(2420, 2330, 0.26, 'sine', 0.05, i * 0.36 + 0.01);
          this.hiss(0.24, 2600, 2300, 0.05, i * 0.36, 3);
        }
        break;
      case 'buried-shout':
        // A voice through snow has lost everything but its low end: two muffled calls.
        this.tone(250, 190, 0.34, 'sawtooth', 0.11);
        this.hiss(0.32, 520, 330, 0.13, 0, 1.6);
        this.tone(280, 170, 0.42, 'sawtooth', 0.1, 0.48);
        this.hiss(0.4, 560, 300, 0.12, 0.48, 1.6);
        break;
      case 'buried-radio':
        // A handset keyed under the snow: a burst of static, the squelch tail, and the click as it lets go.
        this.hiss(0.22, 3200, 2200, 0.13);
        this.tone(1250, 1250, 0.05, 'square', 0.05, 0.05);
        this.hiss(0.1, 2600, 1500, 0.11, 0.26);
        this.tone(900, 700, 0.04, 'square', 0.05, 0.37);
        break;
      case 'alarm':
        this.tone(740, 740, 0.16, 'square', 0.16);
        this.tone(554, 554, 0.2, 'square', 0.16, 0.18);
        this.tone(740, 740, 0.16, 'square', 0.16, 0.42);
        this.tone(554, 554, 0.2, 'square', 0.16, 0.6);
        break;
    }
  }
}
