/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * One Euro filter (Casiez et al. 2012) over landmark arrays: an adaptive
 * low-pass that smooths heavily when a point is still and opens up (less
 * lag) when it moves fast. Used for face landmarks (Face Puppet) and, since
 * 2026-12-11, for hand landmarks too (one bank per side, owned by useTracker).
 * The old per-frame lerp in smoothing.ts lagged the hands by about a frame at
 * the default slider and about six frames at MAX, whether they moved or not.
 */
import { Landmark } from './trackerTypes';

export interface OneEuroParams {
  minCutoff: number; // Hz, smoothing at rest (lower = smoother, more lag)
  beta: number;      // speed coefficient (higher = less lag when moving)
  dCutoff: number;   // Hz, cutoff for the derivative estimate
  /** Optional lighter filtering for some points (the lips: speech is small and fast). */
  fast?: { points: readonly number[]; minCutoffScale: number; dCutoff: number };
  /** Optional look-ahead (D): push each output point ahead along its own recent velocity. Off when missing or 0 ms. */
  predict?: PredictParams;
}

/**
 * Look-ahead for the filtered points. Tracking always shows where the hand was one camera frame plus the model time
 * ago; extrapolating by lookAheadMs along the filtered velocity hides part of that. Extrapolation overshoots when a
 * hand stops or turns, so damping (0..1) cuts the push on axes that are slowing down: 0 = full push always, 1 = no
 * push while slowing. Velocity comes from the filtered output itself, so a still hand gets almost no push.
 */
export interface PredictParams {
  lookAheadMs: number; // 0 = off; 30-60 ms is the useful range
  damping: number;     // 0..1
}

export const PREDICT_OFF: PredictParams = { lookAheadMs: 0, damping: 0.5 };
/** Cutoff for the velocity that drives the look-ahead: fast enough to follow a swipe, slow enough to skip jitter. */
const PREDICT_VELOCITY_CUTOFF_HZ = 8;
/** Losing 1/SLOWING_GAIN of its speed in one frame counts as fully slowing (8: 12.5% per frame). */
const SLOWING_GAIN = 8;

/** Clamp look-ahead and damping into their safe ranges (0..150 ms, 0..1); NaN means off / the default damping. */
export function clampPredict(p: Partial<PredictParams>): PredictParams {
  const ms = Number(p.lookAheadMs);
  const d = Number(p.damping);
  return {
    lookAheadMs: Number.isFinite(ms) ? Math.max(0, Math.min(150, ms)) : 0,
    damping: Number.isFinite(d) ? Math.max(0, Math.min(1, d)) : PREDICT_OFF.damping,
  };
}

export const FACE_ONE_EURO_DEFAULTS: OneEuroParams = { minCutoff: 0.5, beta: 40, dCutoff: 1 };

/** Hands: same shape as the face. minCutoff comes from the hand Smoothing slider (handSmoothingToMinCutoff). */
export const HAND_ONE_EURO_DEFAULTS: OneEuroParams = { minCutoff: 1, beta: 40, dCutoff: 1 };

/**
 * Hand Smoothing slider (the same 0..1 amount SmoothingControl shows) to minCutoff, log scale:
 * 0 -> 5 Hz (light), 0.4 (BAL) -> ~0.8 Hz, 0.95 (MAX) -> ~0.06 Hz. The slider now sets how still a resting hand
 * stays; fast moves open the filter up (beta), so heavy smoothing no longer means a laggy swipe.
 */
export function handSmoothingToMinCutoff(amount01: number): number {
  const a = Math.max(0, Math.min(1, amount01));
  return 5 * Math.pow(0.01, a);
}

/** Face Smoothing slider (0..1) to minCutoff: 0 -> 5 Hz (light), 1 -> 0.05 Hz (heavy), log scale. */
export function faceSmoothingToMinCutoff(amount01: number): number {
  const a = Math.max(0, Math.min(1, amount01));
  return 5 * Math.pow(0.01, a);
}

export interface OneEuroBank {
  params: OneEuroParams;
  filter(points: Landmark[], tMs: number): Landmark[];
  reset(): void;
}

const smoothingFactor = (cutoffHz: number, dtS: number) => {
  const r = 2 * Math.PI * cutoffHz * dtS;
  return r / (r + 1);
};

export function createOneEuroBank(params: OneEuroParams = { ...FACE_ONE_EURO_DEFAULTS }): OneEuroBank {
  let x: Float64Array | null = null;  // filtered values, 3 per point
  let dx: Float64Array | null = null; // filtered derivatives
  let pv: Float64Array | null = null; // velocity of the filtered output, for the look-ahead
  let lastT = 0;
  let fastMask: Uint8Array | null = null;
  let fastMaskFor: OneEuroParams['fast'] | null = null;

  const bank: OneEuroBank = {
    params,
    reset() {
      x = null;
      dx = null;
      pv = null;
    },
    filter(points, tMs) {
      const n = points.length * 3;
      if (!x || !dx || x.length !== n) {
        x = new Float64Array(n);
        dx = new Float64Array(n);
        pv = new Float64Array(n);
        points.forEach((p, i) => {
          x![i * 3] = p.x;
          x![i * 3 + 1] = p.y;
          x![i * 3 + 2] = p.z;
        });
        lastT = tMs;
        return points.map((p) => ({ x: p.x, y: p.y, z: p.z }));
      }

      const dtS = Math.max(1e-3, (tMs - lastT) / 1000);
      lastT = tMs;
      const { minCutoff, beta, dCutoff, fast, predict } = bank.params;
      const leadS = predict && predict.lookAheadMs > 0 ? predict.lookAheadMs / 1000 : 0;
      const damping = predict ? Math.max(0, Math.min(1, predict.damping)) : 0;
      const aV = smoothingFactor(PREDICT_VELOCITY_CUTOFF_HZ, dtS);
      if (fast && (fastMaskFor !== fast || fastMask!.length !== points.length)) {
        fastMask = new Uint8Array(points.length);
        for (const i of fast.points) if (i < points.length) fastMask[i] = 1;
        fastMaskFor = fast;
      }
      const aD = smoothingFactor(dCutoff, dtS);
      const aDFast = fast ? smoothingFactor(fast.dCutoff, dtS) : aD;
      const minFast = fast ? minCutoff * fast.minCutoffScale : minCutoff;

      const out: Landmark[] = new Array(points.length);
      const step = (k: number, raw: number, ad: number, mc: number) => {
        const before = x![k];
        dx![k] += ad * ((raw - before) / dtS - dx![k]);
        x![k] += smoothingFactor(mc + beta * Math.abs(dx![k]), dtS) * (raw - before);
        // Look-ahead velocity is tracked even while off, so turning it on mid-run does not start from zero.
        const vOld = pv![k];
        const v = vOld + aV * ((x![k] - before) / dtS - vOld);
        pv![k] = v;
        if (leadS === 0) return x![k];
        // How fast this axis is losing speed (share of its speed lost this frame). Small wobble from camera noise
        // barely counts; a stop or a turn counts fully, and damping then pulls the push back.
        const lost = v !== 0 ? -(v - vOld) / v : 0;
        const brake = Math.max(0, Math.min(1, lost * SLOWING_GAIN));
        return x![k] + v * leadS * (1 - damping * brake);
      };
      for (let i = 0; i < points.length; i++) {
        const isFast = fast !== undefined && fastMask![i] === 1;
        const ad = isFast ? aDFast : aD;
        const mc = isFast ? minFast : minCutoff;
        const p = points[i];
        const k = i * 3;
        out[i] = { x: step(k, p.x, ad, mc), y: step(k + 1, p.y, ad, mc), z: step(k + 2, p.z, ad, mc) };
      }
      return out;
    },
  };
  return bank;
}
