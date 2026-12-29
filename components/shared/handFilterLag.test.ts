/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Simulated lag and jitter for the hand filters (2026-12-11 snappier tracking). A synthetic hand sweeps across the
 * frame at 1 normalized unit per second (a brisk swipe) at 30 fps, then holds still with camera-like noise. The One
 * Euro bank must trail the swipe far less than the old lerp at the same slider amount, and still calm a resting hand.
 */
import { describe, it, expect } from 'vitest';
import { smoothLandmarks, smoothingToLerp } from './smoothing';
import { createOneEuroBank, handSmoothingToMinCutoff, HAND_ONE_EURO_DEFAULTS } from './oneEuro';

const FPS = 30;
const DT = 1000 / FPS;

// Deterministic noise so the test never flakes.
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296) - 0.5;
}

/** Lag in ms while sweeping, and jitter (RMS frame-to-frame step) while still, for one filter. */
function measure(step: (raw: { x: number; y: number; z: number }[], t: number) => { x: number }[]) {
  const speed = 1; // normalized units per second
  let lagSum = 0;
  let lagN = 0;
  for (let i = 0; i < 60; i++) {
    const t = i * DT;
    const x = (speed * t) / 1000;
    const out = step([{ x, y: 0.5, z: 0 }], t);
    if (i >= 20) {
      lagSum += ((x - out[0].x) / speed) * 1000; // how far behind, in ms of motion
      lagN++;
    }
  }
  const noise = rng(7);
  const hold = (speed * 59 * DT) / 1000;
  let prev = NaN;
  let sq = 0;
  let n = 0;
  for (let i = 60; i < 150; i++) {
    const out = step([{ x: hold + noise() * 0.004, y: 0.5, z: 0 }], i * DT); // ~1-2 px of noise at 640 px
    if (i >= 90) {
      if (!Number.isNaN(prev)) {
        sq += (out[0].x - prev) ** 2;
        n++;
      }
      prev = out[0].x;
    }
  }
  return { lagMs: lagSum / lagN, jitter: Math.sqrt(sq / n) };
}

function lerpFilter(amount: number) {
  let prev: { x: number; y: number; z: number }[] | null = null;
  return (raw: { x: number; y: number; z: number }[]) => (prev = smoothLandmarks(prev, raw, smoothingToLerp(amount)) as typeof raw);
}

function euroFilter(amount: number) {
  const bank = createOneEuroBank({ ...HAND_ONE_EURO_DEFAULTS, minCutoff: handSmoothingToMinCutoff(amount) });
  return (raw: { x: number; y: number; z: number }[], t: number) => bank.filter(raw, t);
}

describe('hand filter lag (simulated, 30 fps)', () => {
  const amounts = [0.4, 0.44, 0.75, 0.95]; // BAL, the default, SMTH, MAX
  const rows = amounts.map((a) => ({ a, lerp: measure(lerpFilter(a)), euro: measure(euroFilter(a)) }));

  it('One Euro trails a swipe far less than the old lerp at every preset', () => {
    for (const r of rows) {
      expect(r.euro.lagMs).toBeLessThan(r.lerp.lagMs * 0.5);
    }
  });

  it('One Euro still calms a resting hand (jitter well under the raw noise)', () => {
    const raw = measure((p) => p);
    for (const r of rows) expect(r.euro.jitter).toBeLessThan(raw.jitter * 0.6);
  });

  it('prints the table for the PR (vitest output)', () => {
    const fmt = (n: number) => n.toFixed(1).padStart(6);
    const raw = measure((p) => p);
    const lines = rows.map(
      (r) => `amount ${r.a.toFixed(2)}  lerp lag ${fmt(r.lerp.lagMs)} ms jitter ${(r.lerp.jitter * 1000).toFixed(2)}  |  euro lag ${fmt(r.euro.lagMs)} ms jitter ${(r.euro.jitter * 1000).toFixed(2)}`
    );
    console.log(`raw jitter ${(raw.jitter * 1000).toFixed(2)} (x1000 normalized)\n` + lines.join('\n'));
    expect(lines).toHaveLength(4);
  });
});
