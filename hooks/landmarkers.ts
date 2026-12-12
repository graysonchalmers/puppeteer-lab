/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Builds the hand and face landmarkers with one set of options, so the main-thread path and the tracking worker
 * (trackerWorker.ts) can never drift apart. Safe to import inside a worker: it touches no DOM.
 */
import { HandLandmarker, FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import type { Delegate } from './cameraSupport';

/** Try the GPU delegate, then the CPU one. If both fail the CPU error is what the caller sees. */
export async function createWithDelegateFallback<T>(
  create: (delegate: Delegate) => Promise<T>,
  onFallback?: (gpuError: unknown) => void
): Promise<{ value: T; delegate: Delegate }> {
  try {
    return { value: await create('GPU'), delegate: 'GPU' };
  } catch (gpuError) {
    onFallback?.(gpuError);
    return { value: await create('CPU'), delegate: 'CPU' };
  }
}

export interface LandmarkerSpec {
  wasmPath: string;
  handModelPath: string;
  faceModelPath: string;
  hands: boolean;
  face: boolean;
  maxHands: 1 | 2;
}

export interface Landmarkers {
  hand: HandLandmarker | null;
  face: FaceLandmarker | null;
  /** 'CPU' if either model fell back to the CPU delegate. */
  delegate: Delegate;
}

/**
 * Load the WASM fileset and the requested models. `onStage` names the model being loaded, so a thrown error can say
 * which one failed. `isActive` lets a superseded run stop early; it returns null then (and closes what it made).
 */
export async function createLandmarkers(
  spec: LandmarkerSpec,
  isActive: () => boolean = () => true,
  onStage: (stage: 'hand' | 'face') => void = () => {}
): Promise<Landmarkers | null> {
  const vision = await FilesetResolver.forVisionTasks(spec.wasmPath);
  if (!isActive()) return null;

  let delegate: Delegate = 'GPU';
  let hand: HandLandmarker | null = null;
  let face: FaceLandmarker | null = null;
  if (spec.hands) {
    onStage('hand');
    const r = await createWithDelegateFallback(
      (d) =>
        HandLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: spec.handModelPath, delegate: d },
          runningMode: 'VIDEO',
          numHands: spec.maxHands,
          minHandDetectionConfidence: 0.5,
          minHandPresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        }),
      (e) => console.warn('Hand GPU delegate failed, using CPU', e)
    );
    if (!isActive()) { r.value.close(); return null; }
    hand = r.value;
    if (r.delegate === 'CPU') delegate = 'CPU';
  }
  if (spec.face) {
    onStage('face');
    const r = await createWithDelegateFallback(
      (d) =>
        FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: spec.faceModelPath, delegate: d },
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: true,
          runningMode: 'VIDEO',
          numFaces: 1,
          minFaceDetectionConfidence: 0.5,
          minFacePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        }),
      (e) => console.warn('Face GPU delegate failed, using CPU', e)
    );
    if (!isActive()) { r.value.close(); hand?.close(); return null; }
    face = r.value;
    if (r.delegate === 'CPU') delegate = 'CPU';
  }
  return { hand, face, delegate };
}
