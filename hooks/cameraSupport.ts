/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Pure camera/tracker support used by useTracker: facing resolution, readable
 * camera errors, and the GPU->CPU landmarker fallback.
 */
import { buildCameraIssue, classifyCameraError, issueSentence } from './cameraAccess';

export type Facing = 'user' | 'environment';
export type Delegate = 'GPU' | 'CPU';

/** The facing the stream really has. `ideal` constraints can silently return the other camera, so the track's own report wins. */
export function resolveFacing(requested: Facing, reported: string | undefined): Facing {
  if (reported === 'user' || reported === 'environment') return reported;
  return requested;
}

/** One human sentence per getUserMedia failure (title + message; steps live on the structured CameraIssue). */
export function describeCameraError(err: unknown): string {
  return issueSentence(buildCameraIssue(classifyCameraError(err)));
}

/** Moved to landmarkers.ts (worker-safe); re-exported so existing imports keep working. */
export { createWithDelegateFallback } from './landmarkers';
