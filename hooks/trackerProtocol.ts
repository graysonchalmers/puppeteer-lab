/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Messages between useTracker and the tracking worker (trackerWorker.ts). Results carry only what buildFrame reads,
 * as plain cloneable data.
 */
import type { RawHandResult, RawFaceResult } from '../components/shared/buildFrame';
import type { Delegate } from './cameraSupport';
import type { LandmarkerSpec } from './landmarkers';

export type ToWorker =
  | { type: 'init'; spec: LandmarkerSpec }
  | { type: 'frame'; id: number; t: number; bitmap: ImageBitmap; runHand: boolean; runFace: boolean }
  | { type: 'close' };

export type FromWorker =
  | { type: 'ready'; delegate: Delegate }
  | { type: 'init-error'; message: string; stage: 'hand' | 'face' | null }
  | {
      type: 'result';
      id: number;
      t: number;
      hand: RawHandResult | null;
      face: RawFaceResult | null;
      handMs: number;
      faceMs: number;
      error?: string;
    };

/**
 * Whether to try the worker at all. MediaPipe Tasks 0.10.x only builds its GPU context on an OffscreenCanvas outside
 * WebKit; on Safari (and every iOS browser) it reaches for `document`, which a worker does not have. `?worker=0|1` in
 * the URL forces it off or on.
 */
export function shouldUseWorker(env: {
  search: string;
  userAgent: string;
  hasWorker: boolean;
  hasOffscreenCanvas: boolean;
  hasCreateImageBitmap: boolean;
}): boolean {
  const forced = new URLSearchParams(env.search).get('worker');
  if (forced === '0') return false;
  const capable = env.hasWorker && env.hasOffscreenCanvas && env.hasCreateImageBitmap;
  if (forced === '1') return capable;
  const webkitOnly = /Safari/.test(env.userAgent) && !/Chrome/.test(env.userAgent); // MediaPipe's own test
  return capable && !webkitOnly;
}
