/**
 * lib/vitals-stats.ts
 *
 * Pure, testable statistics for the longitudinal vitals analytics + anomaly
 * detection (Task 3). No I/O — callers pass in the numbers.
 *
 * A reading is flagged abnormal when EITHER:
 *   • it falls outside a hard medical safe range (config.safeRange), OR
 *   • it deviates > sigma·σ from the patient's own rolling mean (μ) — but only
 *     once we have enough history for a baseline to be meaningful.
 */

import type { SafeRange } from './vitals-config';

export type Baseline = { mean: number; std: number; count: number };

/**
 * Sample mean + standard deviation of a series. Sample std (÷ n-1) avoids
 * underestimating spread on the small histories typical here, which would
 * otherwise make the σ-band too tight and over-flag. Empty/singleton → std 0.
 */
export function computeBaseline(values: number[]): Baseline {
  const n = values.length;
  if (n === 0) return { mean: 0, std: 0, count: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1 ? values.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0;
  return { mean, std: Math.sqrt(variance), count: n };
}

/** Outside a hard safe range. No range configured → never abnormal on this axis. */
export function isOutsideSafeRange(value: number, range?: SafeRange): boolean {
  if (!range) return false;
  if (range.min != null && value < range.min) return true;
  if (range.max != null && value > range.max) return true;
  return false;
}

/**
 * Outside the rolling baseline by more than `sigma` standard deviations. Needs a
 * minimum sample (and non-zero spread) so a sparse/flat history can't false-flag.
 */
export function isOutsideBaseline(value: number, baseline: Baseline, sigma = 2): boolean {
  if (baseline.count < MIN_BASELINE_SAMPLES || baseline.std <= 0) return false;
  return Math.abs(value - baseline.mean) > sigma * baseline.std;
}

export const MIN_BASELINE_SAMPLES = 5;
export const DEFAULT_SIGMA = 2;

/**
 * Decide whether a new reading is abnormal, combining hard thresholds with the
 * patient's history. history1/history2 are PRIOR readings for that metric (the
 * new value is not yet included).
 */
export function evaluateAnomaly(args: {
  value1: number;
  value2?: number | null;
  history1: number[];
  history2?: number[];
  safeRange?: SafeRange;
  value2Range?: SafeRange;
  sigma?: number;
}): boolean {
  const sigma = args.sigma ?? DEFAULT_SIGMA;

  if (isOutsideSafeRange(args.value1, args.safeRange)) return true;
  if (isOutsideBaseline(args.value1, computeBaseline(args.history1), sigma)) return true;

  if (args.value2 != null) {
    if (isOutsideSafeRange(args.value2, args.value2Range)) return true;
    if (args.history2 && args.history2.length) {
      if (isOutsideBaseline(args.value2, computeBaseline(args.history2), sigma)) return true;
    }
  }
  return false;
}
