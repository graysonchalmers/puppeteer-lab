/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Simulated look-ahead (D, 2026-12-11). The camera plus the model put every result about 60 ms behind the real hand,
 * so the test feeds the filter a hand that sweeps at 1 unit/s for a second and then stops dead, seen 60 ms late with
 * camera-like noise. It measures how far behind the real hand the output trails during the sweep, how far it shoots
 * past the stop, and how much a resting hand shivers. Look-ahead must cut the trail, damping must cut the overshoot,
 * and look-ahead 0 must be exactly the plain filter.
 */
import { describe, it, expect } from 'vitest';
import { createOneEuroBank, handSmoothingToMinCutoff, HAND_ONE_EURO_DEFAULTS, clampPredict, PredictParams } from './oneEuro';

const DT = 1000 / 30;
const PIPELINE_MS = 60;
const SPEED = 1; // units per second
const STOP_MS = 1000;

const truth = (t: number) => (SPEED * Math.min(Math.max(t, 0), STOP_MS)) / 1000;

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296) - 0.5;
}

function run(predict?: PredictParams, amount = 0.44) {
  const bank = createOneEuroBank({ ...HAND_ONE_EURO_DEFAULTS, minCutoff: handSmoothingToMinCutoff(amount), predict });
  const noise = rng(11);
  let lagSum = 0, lagN = 0, overshoot = 0, sq = 0, n = 0, prev = NaN;
  for (let i = 0; i < 90; i++) {
    const t = i * DT;
    const seen = truth(t - PIPELINE_MS) + noise() * 0.004;
    const x = bank.filter([{ x: seen, y: 0.5, z: 0 }], t)[0].x;
    if (t >= 300 && t < STOP_MS) { lagSum += ((truth(t) - x) / SPEED) * 1000; lagN++; }
    if (t >= STOP_MS) overshoot = Math.max(overshoot, ((x - truth(STOP_MS)) / SPEED) * 1000);
    if (t >= 2000) { if (!Number.isNaN(prev)) { sq += (x - prev) ** 2; n++; } prev = x; }
  }
  return { lagMs: lagSum / lagN, overshootMs: overshoot, jitter: Math.sqrt(sq / n) * 1000 };
}

describe('hand look-ahead (simulated, 30 fps, 60 ms pipeline)', () => {
  const off = run();
  const p = (lookAheadMs: number, damping: number) => run({ lookAheadMs, damping });

  it('look-ahead 0 is exactly the plain filter', () => {
    expect(p(0, 0.5)).toEqual(off);
  });

  it('look-ahead cuts the trail behind a moving hand', () => {
    expect(p(40, 0.5).lagMs).toBeLessThan(off.lagMs - 25);
    expect(p(60, 0.5).lagMs).toBeLessThan(p(40, 0.5).lagMs);
  });

  it('damping cuts the overshoot when the hand stops', () => {
    expect(p(60, 1).overshootMs).toBeLessThan(p(60, 0).overshootMs * 0.8);
  });

  it('a resting hand stays calm with look-ahead on', () => {
    expect(p(60, 0.5).jitter).toBeLessThan(off.jitter * 2 + 0.2);
  });

  it('clampPredict keeps values in range and treats junk as off', () => {
    expect(clampPredict({ lookAheadMs: 500, damping: 3 })).toEqual({ lookAheadMs: 150, damping: 1 });
    expect(clampPredict({ lookAheadMs: NaN, damping: NaN })).toEqual({ lookAheadMs: 0, damping: 0.5 });
    expect(clampPredict({ lookAheadMs: -5, damping: -1 })).toEqual({ lookAheadMs: 0, damping: 0 });
  });

  it('prints the table for the PR (vitest output)', () => {
    const rows: [string, ReturnType<typeof run>][] = [
      ['off', off],
      ['40 ms, damping 0', p(40, 0)],
      ['40 ms, damping 0.5', p(40, 0.5)],
      ['40 ms, damping 1', p(40, 1)],
      ['60 ms, damping 0', p(60, 0)],
      ['60 ms, damping 0.5', p(60, 0.5)],
      ['60 ms, damping 1', p(60, 1)],
    ];
    console.log(rows.map(([k, r]) => `${k.padEnd(20)} trail ${r.lagMs.toFixed(1).padStart(5)} ms  overshoot ${r.overshootMs.toFixed(1).padStart(5)} ms  rest jitter ${r.jitter.toFixed(2)}`).join('\n'));
    expect(rows).toHaveLength(7);
  });
});
