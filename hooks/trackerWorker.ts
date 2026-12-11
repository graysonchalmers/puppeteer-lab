/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Tracking worker: owns the hand and face landmarkers and runs detectForVideo off the main thread, so drawing and
 * React never wait on inference. useTracker posts one camera frame at a time as a transferred ImageBitmap (latest
 * wins; it never queues) and builds the TrackedFrame from the raw results on its side, so smoothing, recording and
 * everything downstream are unchanged.
 *
 * Module-worker shim: MediaPipe Tasks loads its WASM glue with importScripts(), which throws in a module worker (and
 * Vite serves workers as modules in dev). The shim fetches the script synchronously and runs it at global scope,
 * which is what importScripts does in a classic worker. It is only installed when importScripts is unusable.
 */
/// <reference lib="webworker" />
import { createLandmarkers, Landmarkers } from './landmarkers';
import type { ToWorker, FromWorker } from './trackerProtocol';

declare const self: DedicatedWorkerGlobalScope;

(function installImportScriptsShim() {
  const g = self as unknown as { importScripts: (...urls: string[]) => void };
  try {
    g.importScripts(); // a no-op in a classic worker; throws in a module worker
  } catch {
    g.importScripts = (...urls: string[]) => {
      for (const url of urls) {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, false); // synchronous is allowed in workers, and importScripts is synchronous too
        xhr.send();
        if (xhr.status >= 400) throw new Error(`importScripts shim: ${url} answered ${xhr.status}`);
        (0, eval)(`${xhr.responseText}\n//# sourceURL=${url}`); // indirect eval = global scope, like importScripts
      }
    };
  }
})();

let models: Landmarkers | null = null;
let lastT = -Infinity;

const post = (m: FromWorker) => self.postMessage(m);

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'init') {
    let stage: 'hand' | 'face' | null = null;
    try {
      models = await createLandmarkers(m.spec, () => true, (s) => (stage = s));
      post({ type: 'ready', delegate: models!.delegate });
    } catch (err) {
      post({ type: 'init-error', message: (err as Error)?.message ?? String(err), stage });
    }
    return;
  }
  if (m.type === 'close') {
    models?.hand?.close();
    models?.face?.close();
    models = null;
    self.close();
    return;
  }
  // frame
  const { bitmap, id } = m;
  // MediaPipe's VIDEO mode needs strictly increasing timestamps.
  const t = m.t > lastT ? m.t : lastT + 0.001;
  lastT = t;
  try {
    const t0 = performance.now();
    const h = m.runHand && models?.hand ? models.hand.detectForVideo(bitmap, t) : null;
    const t1 = performance.now();
    const f = m.runFace && models?.face ? models.face.detectForVideo(bitmap, t) : null;
    const t2 = performance.now();
    post({
      type: 'result',
      id,
      t: m.t,
      hand: h ? { landmarks: h.landmarks, handedness: h.handedness } : null,
      face: f
        ? {
            faceLandmarks: f.faceLandmarks,
            faceBlendshapes: f.faceBlendshapes,
            facialTransformationMatrixes: f.facialTransformationMatrixes,
          }
        : null,
      handMs: h ? t1 - t0 : 0,
      faceMs: f ? t2 - t1 : 0,
    });
  } catch (err) {
    post({ type: 'result', id, t: m.t, hand: null, face: null, handMs: 0, faceMs: 0, error: (err as Error)?.message ?? String(err) });
  } finally {
    bitmap.close();
  }
};
