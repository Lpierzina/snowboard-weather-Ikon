// Procedural sound. Every cue here also has a visible counterpart in the HUD
// or the world, so the game reads the same with sound off.

import { CAR_HORN, CAR_PHONE, HAZARD_TICK, PLANKS, PLUNGE, RIVER_SOUND, ROOF_BANG, TUNNEL_SOUND, phoneNotes, plankNote, tunnelEcho } from './night-sound';
import { SLED_SOUND, backfires, nextCrackle, sledVoice, stepBoost, stepChirp } from './sled-sound';
import { CAT_RADIO, SAW_SOUND, STORM_SOUND, catRev, catVoice, radioStep, sawVoice, stormVoice, type CatEngineState } from './cat-sound';
import type { CarveVoice } from './titan-sound';
import { HELI_SOUND, rotorVoice, type RotorState } from './heli-sound';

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
  | 'buried-radio'
  | 'car-horn'
  | 'car-horn-open'
  | 'car-phone'
  | 'car-shout'
  | 'hazard-on'
  | 'hazard-off'
  | 'plunge'
  | 'buckle'
  | 'clink';

export class Sound {
  enabled = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private chairWind: { source: AudioBufferSourceNode; gain: GainNode; level: number } | null = null;
  private river: { source: AudioBufferSourceNode; gain: GainNode; level: number } | null = null;
  private carve: { source: AudioBufferSourceNode; nodes: AudioNode[]; band: BiquadFilterNode; gain: GainNode } | null = null;
  /** Each sound that has been played, once, most recent last: for the browser checks, which cannot hear. */
  readonly heard: string[] = [];
  private note(name: string): void {
    const at = this.heard.indexOf(name);
    if (at >= 0) this.heard.splice(at, 1);
    this.heard.push(name);
  }
  private sled: {
    sources: OscillatorNode[]; a: OscillatorNode; b: OscillatorNode; sub: OscillatorNode; tone: BiquadFilterNode; body: GainNode; lopeDepth: GainNode;
    whistle: OscillatorNode; whistleGain: GainNode; out: GainNode; boost: number; throttle: number; crackleIn: number;
    lope: OscillatorNode; subGain: GainNode; whine: OscillatorNode; whineGain: GainNode; chirp: number; echo: GainNode;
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
    if (!on) this.setRiver(0);
    if (!on) this.setCarve(null);
    if (!on) this.setCatEngine(null);
    if (!on) this.setRotor(null);
    if (!on) this.setStormWind(0);
    if (!on) this.setCabRadio(false);
    if (!on) this.setChainsaw(null);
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
   * The Lead's edges in the snow on Titan Mountain (see titan-sound.ts): a hiss that rises with speed and a swish with
   * each turn, through a band of noise. Set each frame; null or no gain shuts it off.
   */
  setCarve(v: CarveVoice | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const now = ctx.currentTime;
    if (!this.enabled || !v || v.gain <= 0.0005) {
      const c = this.carve;
      if (c) {
        c.gain.gain.setTargetAtTime(0, now, 0.06);
        c.source.stop(now + 0.4);
        this.carve = null;
      }
      return;
    }
    if (ctx.state !== 'running') return;
    if (!this.carve) {
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = v.hiss;
      band.Q.value = v.q;
      // The low thump of the snow under the edge, under the hiss.
      const body = ctx.createBiquadFilter();
      body.type = 'lowpass';
      body.frequency.value = 320;
      const bodyGain = ctx.createGain();
      bodyGain.gain.value = 0.35;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(band).connect(gain);
      source.connect(body).connect(bodyGain).connect(gain);
      gain.connect(this.master);
      const nodes: AudioNode[] = [source, band, body, bodyGain, gain];
      source.onended = () => { for (const n of nodes) n.disconnect(); };
      source.start(now);
      this.carve = { source, nodes, band, gain };
    }
    this.note('carve');
    const c = this.carve;
    // Quick, so each turn's swish comes and goes with the edge.
    c.gain.gain.setTargetAtTime(v.gain, now, 0.05);
    c.band.frequency.setTargetAtTime(v.hiss, now, 0.08);
    c.band.Q.setTargetAtTime(v.q, now, 0.08);
  }

  /** The river in its gorge: a low roar and the hiss of white water over it, as loud as it is near. 0 shuts it off. */
  setRiver(level: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const now = ctx.currentTime;
    if (!this.enabled || level <= 0.004) {
      if (this.river) {
        this.river.gain.gain.setTargetAtTime(0, now, 0.25);
        this.river.source.stop(now + 1);
        this.river = null;
      }
      return;
    }
    if (ctx.state !== 'running') return;
    if (!this.river) {
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      const roar = ctx.createBiquadFilter();
      roar.type = 'lowpass';
      roar.frequency.value = RIVER_SOUND.roar;
      const hiss = ctx.createBiquadFilter();
      hiss.type = 'bandpass';
      hiss.frequency.value = RIVER_SOUND.hiss;
      hiss.Q.value = 0.5;
      const hissGain = ctx.createGain();
      hissGain.gain.value = 0.45;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(roar).connect(gain);
      source.connect(hiss).connect(hissGain).connect(gain);
      gain.connect(this.master);
      source.onended = () => { for (const n of [source, roar, hiss, hissGain, gain]) n.disconnect(); };
      source.start(now);
      this.river = { source, gain, level: 0 };
    }
    this.note('river');
    const want = RIVER_SOUND.gain * Math.min(1, level);
    if (Math.abs(want - this.river.level) < 0.002) return;
    this.river.level = want;
    this.river.gain.gain.setTargetAtTime(want, now, 0.4);
  }

  private cat: {
    sources: AudioScheduledSourceNode[]; nodes: AudioNode[]; a: OscillatorNode; b: OscillatorNode; sub: OscillatorNode; tone: BiquadFilterNode; body: GainNode;
    knock: OscillatorNode; knockDepth: GainNode; rumble: GainNode; rumbleTone: BiquadFilterNode; whistle: OscillatorNode; whistleGain: GainNode;
    muffle: BiquadFilterNode; out: GainNode;
  } | null = null;
  private rotor: {
    sources: AudioScheduledSourceNode[]; nodes: AudioNode[]; slapTone: BiquadFilterNode; slap: GainNode; beat: OscillatorNode; beatDepth: GainNode;
    whine: OscillatorNode; whineBreath: BiquadFilterNode; whinePulse: GainNode; whineGain: GainNode; tail: OscillatorNode; tailGain: GainNode; washTone: BiquadFilterNode;
    wash: GainNode; muffle: BiquadFilterNode; out: GainNode;
  } | null = null;
  private storm: {
    sources: AudioScheduledSourceNode[]; nodes: AudioNode[]; roar: GainNode; roarTone: BiquadFilterNode; howl: BiquadFilterNode; howlGain: GainNode;
    sweep: GainNode; gust: GainNode; muffle: BiquadFilterNode; out: GainNode;
  } | null = null;
  private radio: { bus: GainNode; speaker: BiquadFilterNode; next: number; step: number } | null = null;
  private saw: { sources: AudioScheduledSourceNode[]; nodes: AudioNode[]; a: OscillatorNode; b: OscillatorNode; tone: BiquadFilterNode; body: GainNode; rasp: BiquadFilterNode; raspGain: GainNode; wood: BiquadFilterNode; woodGain: GainNode; beat: OscillatorNode; swing: GainNode; hunt: GainNode; huntHigh: GainNode; out: GainNode } | null = null;

  /**
   * Tomas's chainsaw at a fallen tree on the Snowcat Night, set each frame (see cat-sound.ts): idling while he walks,
   * screaming and rasping while it is in the trunk. `null` shuts it off.
   */
  setChainsaw(state: { cutting: number; far: number; through?: number } | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const now = ctx.currentTime;
    if (!this.enabled || !state) {
      const w = this.saw;
      if (w) {
        w.out.gain.setTargetAtTime(0, now, 0.08);
        for (const node of w.sources) node.stop(now + 0.4);
        this.saw = null;
      }
      return;
    }
    if (ctx.state !== 'running') return;
    if (!this.saw) {
      // A square and a saw a fifth apart through a low-pass: the two-stroke. Band-passed noise: the chain on the wood.
      const a = ctx.createOscillator();
      const b = ctx.createOscillator();
      a.type = 'square';
      b.type = 'sawtooth';
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.Q.value = 3;
      const body = ctx.createGain();
      body.gain.value = 0;
      const chain = ctx.createBufferSource();
      chain.buffer = this.noise;
      chain.loop = true;
      const rasp = ctx.createBiquadFilter();
      rasp.type = 'bandpass';
      rasp.Q.value = SAW_SOUND.q;
      const raspGain = ctx.createGain();
      raspGain.gain.value = 0;
      const out = ctx.createGain();
      out.gain.value = 0;
      // The wood's chatter under the chain, from the same noise.
      const wood = ctx.createBiquadFilter();
      wood.type = 'bandpass';
      wood.Q.value = 2.2;
      const woodGain = ctx.createGain();
      woodGain.gain.value = 0;
      // One slow beat for the engine's unevenness: it swings the loudness (the idle's miss and catch) and hunts the
      // note (the bog under load).
      const beat = ctx.createOscillator();
      beat.type = 'triangle';
      const swing = ctx.createGain();
      swing.gain.value = 0;
      const hunt = ctx.createGain();
      hunt.gain.value = 0;
      const huntHigh = ctx.createGain();
      huntHigh.gain.value = 0;
      a.connect(tone);
      b.connect(tone);
      tone.connect(body).connect(out);
      chain.connect(rasp).connect(raspGain).connect(out);
      chain.connect(wood).connect(woodGain).connect(out);
      beat.connect(swing).connect(body.gain);
      beat.connect(hunt).connect(a.frequency);
      beat.connect(huntHigh).connect(b.frequency);
      out.connect(this.master);
      const sources = [a, b, chain, beat];
      const nodes = [...sources, tone, body, rasp, raspGain, wood, woodGain, swing, hunt, huntHigh, out];
      for (const node of sources) node.start(now);
      a.onended = () => { for (const n of nodes) n.disconnect(); };
      out.gain.setTargetAtTime(1, now, 0.1);
      this.saw = { sources, nodes, a, b, tone, body, rasp, raspGain, wood, woodGain, beat, swing, hunt, huntHigh, out };
      this.note('chainsaw');
    }
    const w = this.saw;
    const v = sawVoice(state.cutting, state.far, state.through ?? 0.5);
    if (state.cutting > 0) this.note('chainsaw-cut');
    w.a.frequency.setTargetAtTime(v.note, now, 0.06);
    w.b.frequency.setTargetAtTime(v.note * 1.5, now, 0.06);
    w.tone.frequency.setTargetAtTime(v.cutoff, now, 0.08);
    w.body.gain.setTargetAtTime(v.gain, now, 0.06);
    w.rasp.frequency.setTargetAtTime(v.rasp, now, 0.1);
    w.raspGain.gain.setTargetAtTime(v.raspGain, now, 0.05);
    w.wood.frequency.setTargetAtTime(v.chatter, now, 0.1);
    w.woodGain.gain.setTargetAtTime(v.chatterGain, now, 0.06);
    w.beat.frequency.setTargetAtTime(v.burbleRate, now, 0.1);
    w.swing.gain.setTargetAtTime(v.gain * v.burble, now, 0.08);
    w.hunt.gain.setTargetAtTime(v.wobble, now, 0.1);
    w.huntHigh.gain.setTargetAtTime(v.wobble * 1.5, now, 0.1);
  }

  /**
   * The snowcat's diesel on the Snowcat Night, set each frame (see cat-sound.ts): a low knocking idle, up under
   * load and in a drift, the turbo's whistle over it, and all of it behind the cab from the seat. `null` shuts it off.
   */
  setCatEngine(state: (CatEngineState & { cab: boolean; far?: number }) | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const now = ctx.currentTime;
    if (!this.enabled || !state) {
      const e = this.cat;
      if (e) {
        e.out.gain.setTargetAtTime(0, now, 0.1);
        for (const node of e.sources) node.stop(now + 0.5);
        this.cat = null;
      }
      return;
    }
    if (ctx.state !== 'running') return;
    if (!this.cat) {
      // Two saws an octave apart and a square an octave under, knocked by a slow saw: the diesel. Noise under it: the exhaust.
      const a = ctx.createOscillator();
      const b = ctx.createOscillator();
      const sub = ctx.createOscillator();
      a.type = 'sawtooth';
      b.type = 'sawtooth';
      sub.type = 'square';
      const mix = ctx.createGain();
      mix.gain.value = 0.5;
      const upper = ctx.createGain();
      upper.gain.value = 0.5;
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.Q.value = 2;
      const body = ctx.createGain();
      body.gain.value = 0;
      const knock = ctx.createOscillator();
      knock.type = 'sawtooth';
      const knockDepth = ctx.createGain();
      knockDepth.gain.value = 0;
      const exhaust = ctx.createBufferSource();
      exhaust.buffer = this.noise;
      exhaust.loop = true;
      const rumbleTone = ctx.createBiquadFilter();
      rumbleTone.type = 'lowpass';
      const rumble = ctx.createGain();
      rumble.gain.value = 0;
      const whistle = ctx.createOscillator();
      whistle.type = 'sine';
      const whistleGain = ctx.createGain();
      whistleGain.gain.value = 0;
      const muffle = ctx.createBiquadFilter();
      muffle.type = 'lowpass';
      muffle.frequency.value = 18000;
      const out = ctx.createGain();
      out.gain.value = 0;
      a.connect(mix);
      b.connect(upper).connect(mix);
      sub.connect(mix);
      mix.connect(tone).connect(body).connect(muffle);
      knock.connect(knockDepth).connect(body.gain);
      exhaust.connect(rumbleTone).connect(rumble).connect(muffle);
      whistle.connect(whistleGain).connect(muffle);
      muffle.connect(out).connect(this.master);
      const sources = [a, b, sub, knock, exhaust, whistle];
      const nodes = [...sources, mix, upper, tone, body, knockDepth, rumbleTone, rumble, whistleGain, muffle, out];
      for (const node of sources) node.start(now);
      a.onended = () => { for (const n of nodes) n.disconnect(); };
      out.gain.setTargetAtTime(1, now, 0.2);
      this.cat = { sources, nodes, a, b, sub, tone, body, knock, knockDepth, rumble, rumbleTone, whistle, whistleGain, muffle, out };
      this.note('cat-engine');
    }
    const e = this.cat;
    const r = catRev(state);
    const v = catVoice(r.rev, r.load, state.turbo, state.cab, state.far ?? 0);
    if (state.turbo > 0) this.note('cat-turbo');
    this.note(state.cab ? 'cat-engine-cab' : 'cat-engine-out');
    const k = 0.12;
    e.a.frequency.setTargetAtTime(v.note, now, k);
    e.b.frequency.setTargetAtTime(v.note * 2.01, now, k);
    e.sub.frequency.setTargetAtTime(v.note / 2, now, k);
    e.tone.frequency.setTargetAtTime(v.cutoff, now, 0.15);
    e.body.gain.setTargetAtTime(v.gain, now, 0.1);
    e.knock.frequency.setTargetAtTime(v.knock, now, 0.2);
    e.knockDepth.gain.setTargetAtTime(v.gain * v.knockDepth, now, 0.15);
    e.rumble.gain.setTargetAtTime(v.rumble, now, 0.12);
    e.rumbleTone.frequency.setTargetAtTime(v.rumbleTone, now, 0.15);
    e.whistle.frequency.setTargetAtTime(v.whistle, now, 0.25);
    e.whistleGain.gain.setTargetAtTime(v.whistleGain, now, 0.08);
    e.muffle.frequency.setTargetAtTime(v.muffle, now, 0.12);
  }

  /**
   * The helicopter, set each frame (see heli-sound.ts): the beat of its blades as they come round, the turbine's
   * whine, the tail rotor's buzz and the wash on the snow, as near as it is, or through the shell from its cabin.
   * `null`, or the rotor stopped, shuts it off.
   */
  setRotor(state: RotorState | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const now = ctx.currentTime;
    if (!this.enabled || !state || state.rotor <= 0) {
      const r = this.rotor;
      if (r) {
        r.out.gain.setTargetAtTime(0, now, 0.15);
        for (const node of r.sources) node.stop(now + 0.8);
        this.rotor = null;
      }
      return;
    }
    if (ctx.state !== 'running') return;
    if (!this.rotor) {
      // A band of noise beaten by a saw at the blades' rate: the beat. Noise under a low-pass: the wash. A sine and a
      // narrow band of noise at its note, wavering slowly and beaten a little by the blades: the turbine. A buzzing saw
      // through a band: the tail rotor.
      const slapNoise = ctx.createBufferSource();
      slapNoise.buffer = this.noise;
      slapNoise.loop = true;
      const slapTone = ctx.createBiquadFilter();
      slapTone.type = 'bandpass';
      slapTone.Q.value = 1.3;
      const slap = ctx.createGain();
      slap.gain.value = 0;
      const beat = ctx.createOscillator();
      beat.type = 'sawtooth';
      const beatDepth = ctx.createGain();
      beatDepth.gain.value = 0;
      const washNoise = ctx.createBufferSource();
      washNoise.buffer = this.noise;
      washNoise.loop = true;
      washNoise.playbackRate.value = 0.83;
      const washTone = ctx.createBiquadFilter();
      washTone.type = 'lowpass';
      const wash = ctx.createGain();
      wash.gain.value = 0;
      const whine = ctx.createOscillator();
      whine.type = 'sine';
      const whineNoise = ctx.createBufferSource();
      whineNoise.buffer = this.noise;
      whineNoise.loop = true;
      whineNoise.playbackRate.value = 1.17;
      const whineBreath = ctx.createBiquadFilter();
      whineBreath.type = 'bandpass';
      whineBreath.Q.value = 6;
      const breath = ctx.createGain();
      breath.gain.value = HELI_SOUND.breath;
      const whineGain = ctx.createGain();
      whineGain.gain.value = 0;
      // Beaten by the blades: the saw at their rate swings its loudness a little round its middle.
      const whinePulse = ctx.createGain();
      whinePulse.gain.value = 0;
      // Wavering: two slow sines on its pitch, never quite in step.
      const wobbles: OscillatorNode[] = [];
      const wobbleGains: GainNode[] = [];
      for (let i = 0; i < HELI_SOUND.wobble.rate.length; i++) {
        const lfo = ctx.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.value = HELI_SOUND.wobble.rate[i];
        const depth = ctx.createGain();
        depth.gain.value = HELI_SOUND.wobble.cents[i];
        lfo.connect(depth).connect(whine.detune);
        wobbles.push(lfo);
        wobbleGains.push(depth);
      }
      const tail = ctx.createOscillator();
      tail.type = 'sawtooth';
      const tailTone = ctx.createBiquadFilter();
      tailTone.type = 'bandpass';
      tailTone.frequency.value = 520;
      tailTone.Q.value = 2.2;
      const tailGain = ctx.createGain();
      tailGain.gain.value = 0;
      const muffle = ctx.createBiquadFilter();
      muffle.type = 'lowpass';
      muffle.frequency.value = 18000;
      const out = ctx.createGain();
      out.gain.value = 0;
      slapNoise.connect(slapTone).connect(slap).connect(muffle);
      beat.connect(beatDepth).connect(slap.gain);
      washNoise.connect(washTone).connect(wash).connect(muffle);
      whine.connect(whineGain);
      whineNoise.connect(whineBreath).connect(breath).connect(whineGain);
      beat.connect(whinePulse).connect(whineGain.gain);
      whineGain.connect(muffle);
      tail.connect(tailTone).connect(tailGain).connect(muffle);
      muffle.connect(out).connect(this.master);
      const sources = [slapNoise, beat, washNoise, whine, whineNoise, ...wobbles, tail];
      const nodes = [...sources, slapTone, slap, beatDepth, washTone, wash, whineBreath, breath, whinePulse, ...wobbleGains, whineGain, tailTone, tailGain, muffle, out];
      for (const node of sources) node.start(now);
      beat.onended = () => { for (const n of nodes) n.disconnect(); };
      out.gain.setTargetAtTime(1, now, 0.25);
      this.rotor = { sources, nodes, slapTone, slap, beat, beatDepth, whine, whineBreath, whinePulse, whineGain, tail, tailGain, washTone, wash, muffle, out };
      this.note('rotor-loop');
    }
    const r = this.rotor;
    const v = rotorVoice(state);
    this.note(state.cabin ? 'rotor-cabin' : 'rotor-out');
    if (state.agl < 70) this.note('rotor-wash');
    // The beat: a saw at the blades' rate swings the band's loudness round its middle, sharp as `slapDepth`.
    r.beat.frequency.setTargetAtTime(Math.max(0.5, v.slapRate), now, 0.2);
    r.slapTone.frequency.setTargetAtTime(v.slapTone, now, 0.2);
    r.slap.gain.setTargetAtTime(v.slapGain, now, 0.12);
    r.beatDepth.gain.setTargetAtTime(v.slapGain * v.slapDepth, now, 0.12);
    r.whine.frequency.setTargetAtTime(v.whine, now, 0.3);
    r.whineBreath.frequency.setTargetAtTime(v.whine, now, 0.3);
    r.whineGain.gain.setTargetAtTime(v.whineGain, now, 0.15);
    r.whinePulse.gain.setTargetAtTime(v.whineGain * HELI_SOUND.pulse, now, 0.15);
    r.tail.frequency.setTargetAtTime(Math.max(1, v.tail), now, 0.2);
    r.tailGain.gain.setTargetAtTime(v.tailGain, now, 0.15);
    r.wash.gain.setTargetAtTime(v.washGain, now, 0.2);
    r.washTone.frequency.setTargetAtTime(v.washTone, now, 0.2);
    r.muffle.frequency.setTargetAtTime(v.muffle, now, 0.15);
  }

  /** The storm's wind on the Snowcat Night: a roar with a howl in it, and gusts; a moan from inside the cab. 0 shuts it off. */
  setStormWind(windKmh: number, cab = false, shelter = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const now = ctx.currentTime;
    if (!this.enabled || windKmh <= 0) {
      const w = this.storm;
      if (w) {
        w.out.gain.setTargetAtTime(0, now, 0.3);
        for (const node of w.sources) node.stop(now + 1.2);
        this.storm = null;
      }
      return;
    }
    if (ctx.state !== 'running') return;
    if (!this.storm) {
      const source = ctx.createBufferSource();
      source.buffer = this.noise;
      source.loop = true;
      const roarTone = ctx.createBiquadFilter();
      roarTone.type = 'lowpass';
      const roar = ctx.createGain();
      roar.gain.value = 0;
      const howl = ctx.createBiquadFilter();
      howl.type = 'bandpass';
      howl.Q.value = STORM_SOUND.q;
      const howlGain = ctx.createGain();
      howlGain.gain.value = 0;
      // The howl's rise and fall, and the gusts: two slow sines.
      const sweeper = ctx.createOscillator();
      sweeper.frequency.value = STORM_SOUND.sweepRate;
      const sweep = ctx.createGain();
      sweep.gain.value = 0;
      const guster = ctx.createOscillator();
      guster.frequency.value = STORM_SOUND.gustRate;
      const gust = ctx.createGain();
      gust.gain.value = 0;
      const blow = ctx.createGain();
      blow.gain.value = 1;
      const muffle = ctx.createBiquadFilter();
      muffle.type = 'lowpass';
      muffle.frequency.value = 18000;
      const out = ctx.createGain();
      out.gain.value = 0;
      source.connect(roarTone).connect(roar).connect(blow);
      source.connect(howl).connect(howlGain).connect(blow);
      sweeper.connect(sweep).connect(howl.frequency);
      guster.connect(gust).connect(blow.gain);
      blow.connect(muffle).connect(out).connect(this.master);
      const sources = [source, sweeper, guster];
      const nodes = [...sources, roarTone, roar, howl, howlGain, sweep, gust, blow, muffle, out];
      for (const node of sources) node.start(now);
      source.onended = () => { for (const n of nodes) n.disconnect(); };
      out.gain.setTargetAtTime(1, now, 0.6);
      this.storm = { sources, nodes, roar, roarTone, howl, howlGain, sweep, gust, muffle, out };
    }
    this.note(cab ? 'storm-wind-cab' : 'storm-wind');
    const w = this.storm;
    const v = stormVoice(windKmh, cab, shelter);
    w.roar.gain.setTargetAtTime(v.roar, now, 0.5);
    w.roarTone.frequency.setTargetAtTime(v.roarTone, now, 0.5);
    w.howl.frequency.setTargetAtTime(v.howl, now, 0.5);
    w.howlGain.gain.setTargetAtTime(v.howlGain, now, 0.5);
    w.sweep.gain.setTargetAtTime(v.sweep, now, 0.5);
    w.gust.gain.setTargetAtTime(v.gust, now, 0.5);
    w.muffle.frequency.setTargetAtTime(v.muffle, now, 0.15);
  }

  /** The radio on the snowcat's dash: its small tune on a loop while it is on (see cat-sound.ts). Call each frame. */
  setCabRadio(on: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    if (!this.enabled || !on) {
      if (this.radio) {
        const r = this.radio;
        r.bus.gain.setTargetAtTime(0, now, 0.08);
        setTimeout(() => { r.bus.disconnect(); r.speaker.disconnect(); }, 1500);
        this.radio = null;
      }
      return;
    }
    if (ctx.state !== 'running') return;
    if (!this.radio) {
      const speaker = ctx.createBiquadFilter();
      speaker.type = 'bandpass';
      speaker.frequency.value = CAT_RADIO.speaker;
      speaker.Q.value = CAT_RADIO.q;
      const bus = ctx.createGain();
      bus.gain.value = 0;
      bus.gain.setTargetAtTime(1, now, 0.3);
      speaker.connect(bus).connect(this.master);
      this.radio = { bus, speaker, next: now + 0.1, step: 0 };
      this.note('cab-radio');
    }
    const r = this.radio;
    // A page that was in the background does not play the bars it missed all at once.
    if (r.next < now - 1) r.next = now + 0.05;
    while (r.next < now + 0.25) {
      const at = radioStep(r.step);
      const ring = CAT_RADIO.step * CAT_RADIO.ring;
      for (const [freq, gain, type] of [[at.tune, CAT_RADIO.gain, 'triangle'], [at.bass, CAT_RADIO.bassGain, 'sawtooth']] as const) {
        if (freq === null) continue;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, r.next);
        g.gain.exponentialRampToValueAtTime(gain, r.next + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, r.next + ring);
        osc.connect(g).connect(r.speaker);
        osc.onended = () => { osc.disconnect(); g.disconnect(); };
        osc.start(r.next);
        osc.stop(r.next + ring + 0.05);
      }
      r.next += CAT_RADIO.step;
      r.step++;
    }
  }

  /** One plank of the trestle under the track, at a place along it. `level` is how hard: the speed it is crossed at. */
  plank(t: number, level: number): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.note('plank');
    this.level = Math.min(1, Math.max(0.2, level));
    const note = plankNote(t);
    this.tone(note, note * 0.62, PLANKS.long, 'triangle', PLANKS.gain);
    this.hiss(PLANKS.long * 0.7, 1100, 700, PLANKS.gain * 0.5, 0, 1.2);
    this.level = 1;
  }

  /**
   * The fast sled's engine, while it is being driven: a continuous voice set each frame from its revs and throttle
   * (see sled-sound.ts), with bangs on the overrun. `null` shuts it off.
   */
  setSledEngine(state: { rev: number; throttle: number; over?: number; dt: number; tunnel?: number } | null): void {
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
      // Under the tunnel's roof it comes back off the rock: a short delay fed back on itself, duller each time round.
      const echo = ctx.createGain();
      echo.gain.value = 0;
      const delay = ctx.createDelay(0.5);
      delay.delayTime.value = TUNNEL_SOUND.delay;
      const back = ctx.createGain();
      back.gain.value = TUNNEL_SOUND.feedback;
      const dull = ctx.createBiquadFilter();
      dull.type = 'lowpass';
      dull.frequency.value = TUNNEL_SOUND.tone;
      out.connect(echo).connect(delay).connect(dull).connect(this.master);
      dull.connect(back).connect(delay);
      const sources = [a, b, sub, lope, whistle, whine];
      for (const node of sources) node.start(now);
      a.onended = () => { for (const n of [a, b, sub, lope, whistle, whine, whineTone, whineGain, mix, subGain, tone, lopeDepth, body, whistleGain, out, echo, delay, back, dull]) n.disconnect(); };
      out.gain.setTargetAtTime(1, now, 0.15);
      this.sled = { sources, a, b, sub, tone, body, lopeDepth, whistle, whistleGain, out, boost: 0, throttle: 0, crackleIn: Infinity, lope, subGain, whine, whineGain, chirp: 0, echo };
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
    e.echo.gain.setTargetAtTime(tunnelEcho(state.tunnel ?? 0).wet, now, 0.12);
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

  /**
   * Notes held at a steady pitch through one low-pass, each wave given its own share: a horn, or a phone's ring
   * heard through something. `cutoff` is what is in the way.
   */
  private held(notes: readonly number[], waves: readonly [OscillatorType, number][], at: number, long: number, gain: number, cutoff: number, attack: number, release: number): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + at;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    filter.Q.value = 0.7;
    const g = this.ctx.createGain();
    const peak = Math.max(0.0002, gain * this.level);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + Math.max(attack, long - release));
    g.gain.exponentialRampToValueAtTime(0.0001, t + long);
    filter.connect(g).connect(this.master);
    const nodes: AudioNode[] = [filter, g];
    let last: OscillatorNode | null = null;
    for (const freq of notes) {
      for (const [type, share] of waves) {
        const osc = this.ctx.createOscillator();
        osc.type = type;
        osc.frequency.value = freq;
        const part = this.ctx.createGain();
        part.gain.value = share / notes.length;
        osc.connect(part).connect(filter);
        osc.start(t);
        osc.stop(t + long + 0.05);
        nodes.push(osc, part);
        last = osc;
      }
    }
    if (last) last.onended = () => { for (const n of nodes) n.disconnect(); };
  }

  /** `level` is how much of the sound arrives, 0..1: what is heard from far off, or from under the snow. */
  play(name: SoundName, level = 1): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    this.level = Math.min(1, Math.max(0.05, level));
    this.note(name);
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
      case 'buckle':
        // A harness buckle: the tongue goes in with a scrape and latches with a sharp metal click.
        this.hiss(0.05, 5200, 3000, 0.12);
        this.tone(2600, 2100, 0.025, 'square', 0.16, 0.06);
        this.tone(1700, 1500, 0.04, 'triangle', 0.14, 0.075);
        break;
      case 'clink':
        // Two glasses touched together: a bright ring with a short shimmer after it.
        this.tone(2350, 2330, 0.32, 'sine', 0.14);
        this.tone(3520, 3490, 0.22, 'sine', 0.08, 0.005);
        this.tone(2410, 2400, 0.26, 'sine', 0.07, 0.03);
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
      case 'car-horn':
      case 'car-horn-open':
        // Both of a car's horns together, leaned on three times: under the snow only the low half of it gets out.
        for (const blast of CAR_HORN.blasts) {
          this.held(CAR_HORN.notes, [['sawtooth', CAR_HORN.saw], ['square', CAR_HORN.square]], blast.at, blast.long, CAR_HORN.gain, name === 'car-horn' ? CAR_HORN.muffle : CAR_HORN.open, CAR_HORN.attack, CAR_HORN.release);
        }
        break;
      case 'car-phone':
        for (const n of phoneNotes()) this.held([n.freq], [['sine', 0.7], ['triangle', 0.3]], n.at, CAR_PHONE.note, CAR_PHONE.gain, CAR_PHONE.muffle, 0.006, 0.05);
        break;
      case 'car-shout':
        // Two muffled calls, and then fists on the inside of the roof.
        this.tone(250, 190, 0.34, 'sawtooth', 0.11);
        this.hiss(0.32, 520, 330, 0.13, 0, 1.6);
        for (const at of ROOF_BANG.at) {
          this.tone(ROOF_BANG.from, ROOF_BANG.to, ROOF_BANG.long, 'sine', ROOF_BANG.gain, at);
          this.hiss(0.05, ROOF_BANG.rattle, ROOF_BANG.rattle * 0.6, ROOF_BANG.gain * 0.4, at, 1.4);
        }
        break;
      case 'hazard-on':
        this.tone(HAZARD_TICK.on, HAZARD_TICK.on * 0.8, HAZARD_TICK.long, 'square', HAZARD_TICK.gain);
        break;
      case 'hazard-off':
        this.tone(HAZARD_TICK.off, HAZARD_TICK.off * 0.8, HAZARD_TICK.long, 'square', HAZARD_TICK.gain);
        break;
      case 'plunge':
        this.hiss(PLUNGE.crack.long, PLUNGE.crack.from, PLUNGE.crack.to, PLUNGE.crack.gain, 0, 0.6);
        this.tone(PLUNGE.thump.from, PLUNGE.thump.to, PLUNGE.thump.long, 'square', PLUNGE.thump.gain);
        this.hiss(PLUNGE.splash.long, PLUNGE.splash.from, PLUNGE.splash.to, PLUNGE.splash.gain, PLUNGE.splash.at, 0.5);
        this.tone(110, 48, 0.3, 'sine', 0.22, PLUNGE.splash.at);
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
