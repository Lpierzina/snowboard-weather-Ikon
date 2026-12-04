// Developer performance readout for the Dimensional Map. Not part of the game: it is loaded only when the page is
// opened with ?perf=1 (an overlay) or ?perf=log (the console), and without it nothing here runs and the terrain
// renderer asks nothing extra of the GPU.
//
// What it reads, and where each number comes from:
//   CPU frame time    main-thread time from the start of Phaser's step to the end of its render, HUD included
//   GPU frame time    EXT_disjoint_timer_query_webgl2 around the terrain's draw calls, where the browser has it
//   draw calls        counted: three for the terrain, and every draw call Phaser makes on the game canvas
//   triangles         the terrain's index count, and two per standing sprite
//   build time        the one-off terrain build, step by step
//   GPU memory        an estimate from the sizes uploaded (see TerrainMemory)
//   stalls            frames over 50 ms apart, and the browser's own long-task entries where it reports them
//
// Nothing is estimated where it cannot be measured: without the timer extension the GPU line says so.

import Phaser from 'phaser';
import type { TerrainCost } from '../game/terrain3d';

export type PerfMode = 'overlay' | 'log';

export interface PerfSources {
  game: Phaser.Game;
  /** The terrain's counters, or null until it has been built. */
  cost: () => TerrainCost | null;
  profiling: (on: boolean) => void;
  /** Moves the operations camera along the benchmark's path; null puts it back. False when the map is not up. */
  pose: (u: number | null) => boolean;
  /** One terrain frame timed to the end of the GPU's work, by reading a pixel back. Null on the classic map. */
  finishedFrame: () => number | null;
  mapMode: () => string;
}

export interface Summary {
  samples: number;
  mean: number;
  p50: number;
  p95: number;
  max: number;
}

export interface PerfSnapshot {
  when: string;
  userAgent: string;
  devicePixelRatio: number;
  window: { width: number; height: number };
  map: { mode: string; showing: boolean; detail: string | null; canvas: { width: number; height: number } | null };
  gpu: { renderer: string; software: boolean; timerQuery: boolean } | null;
  frame: { cpuMs: Summary | null; intervalMs: Summary | null; fps: number | null };
  terrain: {
    drawCalls: number;
    triangles: number;
    spriteInstances: number;
    spriteTriangles: number;
    framesDrawn: number;
    submitMs: Summary | null;
    /** Null where the browser has no timer query, or none has come back yet. Never estimated. */
    gpuMs: Summary | null;
  } | null;
  /** Draw calls Phaser made on the game canvas in the last frame: overlays, sprites, labels. Null on its canvas renderer. */
  overlayDrawCalls: number | null;
  build: { totalMs: number; steps: Record<string, number> } | null;
  /** Bytes, estimated from what was uploaded. `gameTextures` is Phaser's atlases, at four bytes a texel. */
  memory: { terrain: TerrainCost['memory'] | null; gameTextures: number };
  stalls: { overMs: number; frames: number; worstFrameMs: number; longTasks: number | null; worstLongTaskMs: number | null; watchedMs: number };
}

export interface BenchmarkReport extends PerfSnapshot {
  benchmark: {
    seconds: number;
    frames: number;
    /** A whole terrain frame to the end of the GPU's work, timed by reading a pixel back: median of five, in milliseconds. */
    finishedFrameMs: { fitted: number | null; zoomed: number | null };
    note: string;
  };
}

const STALL_MS = 50;
const WINDOW = 240;

function summarise(values: readonly number[]): Summary | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const round = (v: number): number => Math.round(v * 100) / 100;
  return { samples: sorted.length, mean: round(sorted.reduce((a, b) => a + b, 0) / sorted.length), p50: round(at(0.5)), p95: round(at(0.95)), max: round(sorted[sorted.length - 1]) };
}

const mb = (bytes: number): string => (bytes / 1048576).toFixed(1);
const ms = (v: number): string => (v >= 100 ? v.toFixed(0) : v.toFixed(1));

const STYLE = `
.perf { position: fixed; left: 8px; bottom: 8px; z-index: 90; max-width: min(560px, calc(100vw - 16px)); padding: 8px 10px;
  font: 11px/1.45 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: #dbe7f5; background: rgba(8, 14, 26, 0.88);
  border: 1px solid rgba(140, 170, 210, 0.35); border-radius: 6px; pointer-events: none; white-space: pre-wrap; }
.perf__warn { color: #ffb02e; }
.perf__keys { margin-top: 6px; display: flex; gap: 6px; flex-wrap: wrap; pointer-events: auto; }
.perf__keys button { font: inherit; color: inherit; background: rgba(60, 90, 130, 0.5); border: 1px solid rgba(140, 170, 210, 0.5);
  border-radius: 4px; padding: 3px 8px; cursor: pointer; }
.perf__keys button:disabled { opacity: 0.5; cursor: default; }
`;

export class PerfMonitor {
  /** The last benchmark, for the Copy button and for scripts. */
  report: BenchmarkReport | null = null;

  private readonly cpu: number[] = [];
  private readonly interval: number[] = [];
  private readonly submit: number[] = [];
  private readonly gpu: number[] = [];
  private frameStart = 0;
  private lastStart = 0;
  private stallFrames = 0;
  private worstFrame = 0;
  private longTasks: number | null = null;
  private worstLongTask: number | null = null;
  private watchedFrom = performance.now();
  private overlayCalls: number | null = null;
  private calls = 0;
  private seenFrames = -1;
  private seenGpu = -1;
  /** While a benchmark runs, every sample is kept, not only the last few seconds. */
  private keepAll = false;
  private bench: { start: number; seconds: number; done: () => void } | null = null;
  private status = '';
  private root: HTMLElement | null = null;
  private text: HTMLElement | null = null;
  private runButton: HTMLButtonElement | null = null;
  private copyButton: HTMLButtonElement | null = null;

  constructor(
    private readonly src: PerfSources,
    mode: PerfMode,
  ) {
    src.profiling(true);
    this.countDraws();
    this.watchLongTasks();
    const events = src.game.events;
    events.on(Phaser.Core.Events.PRE_STEP, () => this.begin());
    events.on(Phaser.Core.Events.POST_RENDER, () => this.end());
    if (mode === 'overlay') {
      this.buildOverlay();
      window.setInterval(() => this.paint(), 250);
    } else {
      window.setInterval(() => console.log('[powderhounds perf]', JSON.stringify(this.snapshot())), 5000);
    }
  }

  /** Counts Phaser's own draw calls by standing in front of the four WebGL2 draw functions on its context. */
  private countDraws(): void {
    const renderer = this.src.game.renderer as { gl?: WebGL2RenderingContext | WebGLRenderingContext };
    const gl = renderer.gl;
    if (!gl) return;
    this.overlayCalls = 0;
    const count = <K extends 'drawArrays' | 'drawElements' | 'drawArraysInstanced' | 'drawElementsInstanced'>(name: K): void => {
      const target = gl as unknown as Record<string, ((...args: unknown[]) => void) | undefined>;
      const original = target[name];
      if (!original) return;
      target[name] = (...args: unknown[]): void => {
        this.calls++;
        original.apply(gl, args);
      };
    };
    count('drawArrays');
    count('drawElements');
    count('drawArraysInstanced');
    count('drawElementsInstanced');
  }

  private watchLongTasks(): void {
    try {
      if (!PerformanceObserver.supportedEntryTypes.includes('longtask')) return;
      this.longTasks = 0;
      this.worstLongTask = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          this.longTasks = (this.longTasks ?? 0) + 1;
          this.worstLongTask = Math.max(this.worstLongTask ?? 0, entry.duration);
        }
      }).observe({ type: 'longtask', buffered: false });
    } catch {
      this.longTasks = null;
      this.worstLongTask = null;
    }
  }

  private push(list: number[], value: number): void {
    list.push(value);
    if (!this.keepAll && list.length > WINDOW) list.shift();
  }

  private begin(): void {
    const now = performance.now();
    if (this.lastStart > 0) {
      const gap = now - this.lastStart;
      this.push(this.interval, gap);
      if (gap > STALL_MS) {
        this.stallFrames++;
        this.worstFrame = Math.max(this.worstFrame, gap);
      }
    }
    this.lastStart = now;
    this.frameStart = now;
    const bench = this.bench;
    if (bench) {
      const u = (now - bench.start) / (bench.seconds * 1000);
      if (u >= 1 || !this.src.pose(u)) bench.done();
    }
  }

  private end(): void {
    this.push(this.cpu, performance.now() - this.frameStart);
    if (this.overlayCalls !== null) {
      this.overlayCalls = this.calls;
      this.calls = 0;
    }
    const stats = this.src.cost()?.stats;
    if (!stats) return;
    if (stats.frames !== this.seenFrames) {
      if (this.seenFrames >= 0) this.push(this.submit, stats.drawMs);
      this.seenFrames = stats.frames;
    }
    if (stats.gpuSamples !== this.seenGpu) {
      if (this.seenGpu >= 0 && stats.gpuMs !== null) this.push(this.gpu, stats.gpuMs);
      this.seenGpu = stats.gpuSamples;
    }
  }

  private reset(): void {
    this.cpu.length = 0;
    this.interval.length = 0;
    this.submit.length = 0;
    this.gpu.length = 0;
    this.stallFrames = 0;
    this.worstFrame = 0;
    if (this.longTasks !== null) {
      this.longTasks = 0;
      this.worstLongTask = 0;
    }
    this.watchedFrom = performance.now();
  }

  private gameTextures(): number {
    let bytes = 0;
    const list = this.src.game.textures.list as Record<string, Phaser.Textures.Texture>;
    for (const texture of Object.values(list)) {
      for (const source of texture.source) bytes += source.width * source.height * 4;
    }
    return bytes;
  }

  snapshot(): PerfSnapshot {
    const cost = this.src.cost();
    const interval = summarise(this.interval);
    return {
      when: new Date().toISOString(),
      userAgent: navigator.userAgent,
      devicePixelRatio: window.devicePixelRatio || 1,
      window: { width: window.innerWidth, height: window.innerHeight },
      map: { mode: this.src.mapMode(), showing: cost?.showing ?? false, detail: cost?.detail ?? null, canvas: cost ? { ...cost.canvas } : null },
      gpu: cost ? { renderer: cost.stats.gpu, software: cost.stats.software, timerQuery: cost.stats.gpuTimer } : null,
      frame: { cpuMs: summarise(this.cpu), intervalMs: interval, fps: interval ? Math.round(10000 / interval.mean) / 10 : null },
      terrain: cost
        ? {
            drawCalls: cost.stats.drawCalls,
            triangles: cost.stats.triangles,
            spriteInstances: cost.stats.sprites,
            spriteTriangles: cost.stats.sprites * 2,
            framesDrawn: cost.stats.frames,
            submitMs: summarise(this.submit),
            gpuMs: cost.stats.gpuTimer ? summarise(this.gpu) : null,
          }
        : null,
      overlayDrawCalls: this.overlayCalls,
      build: cost ? { totalMs: Math.round(cost.buildMs * 10) / 10, steps: Object.fromEntries(Object.entries(cost.buildSteps).map(([k, v]) => [k, Math.round(v * 10) / 10])) } : null,
      memory: { terrain: cost?.memory ?? null, gameTextures: this.gameTextures() },
      stalls: {
        overMs: STALL_MS,
        frames: this.stallFrames,
        worstFrameMs: Math.round(this.worstFrame * 10) / 10,
        longTasks: this.longTasks,
        worstLongTaskMs: this.worstLongTask === null ? null : Math.round(this.worstLongTask * 10) / 10,
        watchedMs: Math.round(performance.now() - this.watchedFrom),
      },
    };
  }

  /**
   * Flies the operations camera over a fixed path for `seconds`, so every frame is a new terrain picture, and
   * reports what those frames cost. The Dimensional Map has to be on screen. Resolves with the report, or with
   * the reason it could not run.
   */
  async benchmark(options: { seconds?: number } = {}): Promise<BenchmarkReport | { error: string }> {
    if (this.bench) return { error: 'A benchmark is already running.' };
    const seconds = Math.max(1, Math.min(120, options.seconds ?? 10));
    if (!this.src.cost()?.showing || !this.src.pose(0)) {
      this.src.pose(null);
      this.status = 'Benchmark needs the Dimensional Map on screen: open the operations map (M) and switch to 3D (P).';
      return { error: this.status };
    }
    const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
    this.status = `Benchmark running: ${seconds} s camera path…`;
    // Let the camera reach the start of the path before anything is counted.
    await frame();
    await frame();
    this.reset();
    this.keepAll = true;
    await new Promise<void>((resolve) => {
      this.bench = { start: performance.now(), seconds, done: resolve };
    });
    this.bench = null;
    // GPU times come back a frame or more after their frame: hold the last pose until they are in.
    for (let i = 0; i < 12; i++) {
      this.src.pose(1);
      await frame();
    }
    const snapshot = this.snapshot();
    this.keepAll = false;
    const finished = async (u: number): Promise<number | null> => {
      this.src.pose(u);
      await frame();
      await frame();
      const times: number[] = [];
      for (let i = 0; i < 5; i++) {
        const t = this.src.finishedFrame();
        if (t === null) return null;
        times.push(t);
      }
      return Math.round(times.sort((a, b) => a - b)[2] * 100) / 100;
    };
    const fitted = await finished(0);
    const zoomed = await finished(0.25);
    this.src.pose(null);
    const software = snapshot.gpu?.software ?? false;
    this.report = {
      ...snapshot,
      benchmark: {
        seconds,
        frames: snapshot.frame.cpuMs?.samples ?? 0,
        finishedFrameMs: { fitted, zoomed },
        note: software
          ? 'WebGL ran on the processor (software rendering): these are not measurements of graphics hardware.'
          : snapshot.gpu?.timerQuery
            ? 'GPU times are from EXT_disjoint_timer_query_webgl2. The frame rate is capped by the display; read the CPU and GPU times, not the fps.'
            : 'This browser has no GPU timer query: gpuMs is null. finishedFrameMs times a whole frame to the end of the GPU work instead.',
      },
    };
    this.reset();
    this.status = `Benchmark done: ${this.report.benchmark.frames} frames in ${seconds} s. Report is in the console and on the Copy button.`;
    console.log('[powderhounds perf] benchmark', JSON.stringify(this.report, null, 2));
    return this.report;
  }

  private buildOverlay(): void {
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.append(style);
    const root = document.createElement('div');
    root.className = 'perf';
    root.setAttribute('data-perf', '');
    const text = document.createElement('div');
    const keys = document.createElement('div');
    keys.className = 'perf__keys';
    const run = document.createElement('button');
    run.type = 'button';
    run.textContent = 'Run benchmark (10 s)';
    run.dataset.perf = 'run';
    run.addEventListener('click', () => {
      run.disabled = true;
      void this.benchmark().finally(() => (run.disabled = false));
    });
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = 'Copy report';
    copy.dataset.perf = 'copy';
    copy.addEventListener('click', () => {
      const body = JSON.stringify(this.report ?? this.snapshot(), null, 2);
      void navigator.clipboard?.writeText(body).then(
        () => (this.status = 'Copied to the clipboard.'),
        () => (this.status = 'Could not reach the clipboard: the report is in the console.'),
      );
      console.log('[powderhounds perf] report', body);
    });
    // The overlay sits over the map: a press on it is not a press on the mountain.
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend']) keys.addEventListener(type, (e) => e.stopPropagation());
    keys.append(run, copy);
    root.append(text, keys);
    document.body.append(root);
    this.root = root;
    this.text = text;
    this.runButton = run;
    this.copyButton = copy;
  }

  /** The overlay's lines, also what a script reads to see what a developer sees. */
  lines(): string[] {
    const s = this.snapshot();
    const out: string[] = [];
    const t = s.terrain;
    const size = s.map.canvas ? `${s.map.canvas.width}×${s.map.canvas.height} px, ×${s.devicePixelRatio} display` : `${s.window.width}×${s.window.height}`;
    out.push(`PERF   ${s.map.mode} map${s.map.showing ? '' : ' (terrain not on screen)'} · ${s.map.detail ?? 'terrain not built'} · ${size}`);
    if (s.gpu) out.push(`GPU    ${s.gpu.renderer || 'unknown'}`);
    const cpu = s.frame.cpuMs;
    const gap = s.frame.intervalMs;
    out.push(`frame  cpu ${cpu ? `${ms(cpu.mean)} ms (p95 ${ms(cpu.p95)}, max ${ms(cpu.max)})` : 'n/a'} · ${gap ? `${s.frame.fps} fps (${ms(gap.mean)} ms apart)` : 'n/a'}`);
    if (t) {
      const gpu = !s.gpu?.timerQuery ? 'gpu n/a: no timer query in this browser' : t.gpuMs ? `gpu ${ms(t.gpuMs.mean)} ms (p95 ${ms(t.gpuMs.p95)}, max ${ms(t.gpuMs.max)})` : 'gpu: waiting for a terrain frame';
      out.push(`terrain submit ${t.submitMs ? `${ms(t.submitMs.mean)} ms (max ${ms(t.submitMs.max)})` : 'n/a'} · ${gpu}`);
      out.push(`draws  terrain ${t.drawCalls} · overlay ${s.overlayDrawCalls ?? 'n/a'} · terrain frames drawn ${t.framesDrawn}`);
      out.push(`tris   ${t.triangles.toLocaleString('en-US')} terrain · ${t.spriteTriangles.toLocaleString('en-US')} in ${t.spriteInstances.toLocaleString('en-US')} sprite instances`);
    } else {
      out.push('terrain not built yet: open the operations map (M) and switch to 3D (P)');
    }
    if (s.build) out.push(`build  ${ms(s.build.totalMs)} ms (${Object.entries(s.build.steps).map(([k, v]) => `${k} ${ms(v)}`).join(' · ')})`);
    const m = s.memory.terrain;
    if (m) out.push(`memory est. ${mb(m.total)} MB terrain (mesh ${mb(m.vertices)} · index ${mb(m.indices)} · sprites ${mb(m.instances)} · textures ${mb(m.textures)} · framebuffer ${mb(m.framebuffer)}) · game atlases ${mb(s.memory.gameTextures)} MB`);
    out.push(`stalls ${s.stalls.frames} frames over ${s.stalls.overMs} ms${s.stalls.frames ? ` (worst ${ms(s.stalls.worstFrameMs)} ms)` : ''} · long tasks ${s.stalls.longTasks ?? 'n/a'}${s.stalls.longTasks ? ` (worst ${ms(s.stalls.worstLongTaskMs ?? 0)} ms)` : ''} · in ${(s.stalls.watchedMs / 1000).toFixed(0)} s`);
    return out;
  }

  private paint(): void {
    if (!this.root || !this.text) return;
    const software = this.src.cost()?.stats.software ?? false;
    const lines = this.lines().map((line) => document.createTextNode(`${line}\n`));
    this.text.replaceChildren(...lines);
    const warn = (text: string): void => {
      const span = document.createElement('span');
      span.className = 'perf__warn';
      span.textContent = `${text}\n`;
      this.text?.append(span);
    };
    if (software) warn('Software WebGL: the processor is drawing this. These are not GPU numbers.');
    if (this.status) warn(this.status);
    if (this.runButton) this.runButton.disabled = this.bench !== null;
    if (this.copyButton) this.copyButton.textContent = this.report ? 'Copy benchmark report' : 'Copy report';
  }
}
