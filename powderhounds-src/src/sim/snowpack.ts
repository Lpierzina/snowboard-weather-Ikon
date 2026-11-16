// PowderHounds' fictional snowpack model.
//
// This is a game rule set, not avalanche science. Four invented factors
// interact to give a hidden instability number. The player never sees that
// number: they see the range the model allows given what the crew has actually
// looked at. Looking closer narrows the range; nothing ever prints a score.

import type { SlopeCategory } from './resort';

export type HazardCategory = 0 | 1 | 2 | 3;
export const HAZARD_LABELS = ['Low', 'Moderate', 'Considerable', 'High'] as const;

export type TempTrend = 'cooling' | 'steady' | 'warming';

/** Hidden truth for one zone. */
export interface SnowpackTruth {
  /** New snow plus wind loading on this aspect, 0..1. */
  load: number;
  /** How reactive the buried frost layer is, 0..1. */
  weakLayer: number;
}

/** What the storm board shows before anyone looks at the slope. */
export interface PublicReadings {
  snowfallCm: number;
  /** Ridge-station estimate of loading. The slope itself can differ. */
  loadEstimate: number;
  slope: SlopeCategory;
  tempTrend: TempTrend;
}

/** What the crew has learned so far. */
export interface Knowledge {
  /** Surface loading seen directly (drone or on foot). */
  loadSeen: boolean;
  /** none: no look at the buried layer. hint: surface signs only. tested: hands in the snow. */
  weakLayer: 'none' | 'hint' | 'tested';
}

export interface HazardBand {
  min: HazardCategory;
  max: HazardCategory;
  confidence: 'uncertain' | 'narrowed' | 'confident';
}

const SLOPE_FACTOR: Record<SlopeCategory, number> = { 'low-angle': 0.4, moderate: 0.8, steep: 1 };
const TREND_FACTOR: Record<TempTrend, number> = { cooling: -0.5, steady: 0, warming: 1 };

/** How far the slope's real loading can sit from the ridge-station estimate. */
export const LOAD_UNCERTAINTY = 0.15;
/** How much a surface look narrows the buried-layer guess. */
export const HINT_WINDOW = 0.3;
/** Noise left after a hands-on test. */
export const TEST_WINDOW = 0.05;

/** A mitigation action only produces a release at or above this. */
export const RELEASE_THRESHOLD = 0.5;
/** The storm pulse releases anything still at or above this on its own. */
export const NATURAL_THRESHOLD = 0.65;

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/**
 * The interacting part: loading and the buried layer each matter a little on
 * their own and a lot together, and a warming trend leans on loaded slopes.
 */
export function instability(load: number, weakLayer: number, slope: SlopeCategory, trend: TempTrend): number {
  const core = 0.45 * load + 0.15 * weakLayer + 0.45 * load * weakLayer;
  const warming = TREND_FACTOR[trend] * 0.1 * (0.5 + 0.5 * load);
  return clamp01(SLOPE_FACTOR[slope] * core + warming * SLOPE_FACTOR[slope]);
}

export function categoryOf(value: number): HazardCategory {
  if (value < 0.25) return 0;
  if (value < 0.45) return 1;
  if (value < 0.65) return 2;
  return 3;
}

/** The range of categories still possible given what has been observed. */
export function estimateBand(readings: PublicReadings, truth: SnowpackTruth, knowledge: Knowledge): HazardBand {
  const loadMin = knowledge.loadSeen ? truth.load : clamp01(readings.loadEstimate - LOAD_UNCERTAINTY);
  const loadMax = knowledge.loadSeen ? truth.load : clamp01(readings.loadEstimate + LOAD_UNCERTAINTY);
  let weakMin = 0;
  let weakMax = 1;
  if (knowledge.weakLayer === 'hint') {
    weakMin = clamp01(truth.weakLayer - HINT_WINDOW);
    weakMax = clamp01(truth.weakLayer + HINT_WINDOW);
  } else if (knowledge.weakLayer === 'tested') {
    weakMin = clamp01(truth.weakLayer - TEST_WINDOW);
    weakMax = clamp01(truth.weakLayer + TEST_WINDOW);
  }
  // Instability rises with both inputs, so the corners bound the range.
  const min = categoryOf(instability(loadMin, weakMin, readings.slope, readings.tempTrend));
  const max = categoryOf(instability(loadMax, weakMax, readings.slope, readings.tempTrend));
  const span = max - min;
  return { min, max, confidence: span >= 2 ? 'uncertain' : span === 1 ? 'narrowed' : 'confident' };
}

export function bandLabel(band: HazardBand): string {
  if (band.min === band.max) return HAZARD_LABELS[band.min];
  return `${HAZARD_LABELS[band.min]} to ${HAZARD_LABELS[band.max]}`;
}

export function bandIncludesAtLeast(band: HazardBand, category: HazardCategory): boolean {
  return band.max >= category;
}

/** A release strips most of the load and flushes part of the buried layer. */
export function afterRelease(truth: SnowpackTruth): SnowpackTruth {
  return { load: truth.load * 0.3, weakLayer: truth.weakLayer * 0.5 };
}

export function loadLabel(load: number): string {
  if (load < 0.3) return 'Light';
  if (load < 0.6) return 'Moderate';
  return 'Heavy';
}

export function slopeLabel(slope: SlopeCategory): string {
  return slope === 'low-angle' ? 'Low-angle' : slope === 'moderate' ? 'Moderate' : 'Steep';
}

export function trendLabel(trend: TempTrend): string {
  return trend === 'cooling' ? 'Cooling' : trend === 'steady' ? 'Steady' : 'Warming';
}

/** Words for a hands-on look at the buried layer. */
export function describeWeakLayer(weakLayer: number): string {
  if (weakLayer >= 0.65) return 'buried frost layer is sharp and reacts easily';
  if (weakLayer >= 0.4) return 'buried frost layer is present and stubborn';
  return 'buried frost layer is rounded and hard to find';
}

/** Words for what a camera can see from above. */
export function describeSurface(load: number, weakLayer: number): string {
  const drift = load >= 0.6 ? 'fat fresh drifts under the ridge' : load >= 0.3 ? 'some fresh drifting' : 'little fresh drifting';
  const signs = weakLayer >= 0.65 ? 'shooting cracks in the new snow' : weakLayer >= 0.4 ? 'a few short cracks' : 'no cracking';
  return `${drift}, ${signs}`;
}
