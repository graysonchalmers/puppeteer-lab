/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Full diagnostic Hand Telemetry demo: every analysis tool from DebugView
 * (skeleton, distances, confidence gate, smoothing, hologram, proximity
 * audio, and the recorder) lifted onto the shared resolveHands +
 * useHandRenderLoop engine, minus the Air Canvas drawing and air-touch
 * controls.
 */
import React, { useRef, useEffect, useState, useCallback } from 'react';
import { Canvas } from '@react-three/fiber';
import {
  ArrowLeft,
  Camera,
  Fingerprint,
  Activity,
  Ruler,
  Grab,
  Volume2,
  Compass,
  Box,
  MoveHorizontal,
  Rotate3D,
  Sliders
} from 'lucide-react';
import { useMediaPipe } from '../../hooks/useMediaPipe';
import { COLORS } from '../../types';
import { useRecorder } from '../../hooks/useRecorder';
import RecorderControls from '../RecorderControls';
import InteractiveObject from './InteractiveObject';
import {
  drawHudOverlay,
  drawConnectors,
  drawLandmarks,
  drawBoundingBox,
  drawPinchLine,
  drawInterHandDistance,
  drawCenterEstimate,
  drawHandStateLabel,
  drawBasisVectors
} from './drawingHelpers';
import { calculatePinchDistance, analyzeGesture } from '../shared/gestureAnalysis';
import { resolveHands } from '../shared/resolveHands';
import { useHandRenderLoop, RenderFrame } from '../shared/useHandRenderLoop';
import SmoothingControl from '../shared/SmoothingControl';
import { smoothingToLerp } from '../shared/smoothing';

interface HandTelemetryProps {
  onBack: () => void;
}

const HandTelemetry: React.FC<HandTelemetryProps> = ({ onBack }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { isCameraReady, lastResultsRef, error, handPositionsRef, setSmoothingFactor } = useMediaPipe(videoRef);

  const recorder = useRecorder('HAND');

  // Visualization Toggles (All analysis tools defaulted to ON except gesture emoji classifier)
  const [confidenceThreshold, setConfidenceThreshold] = useState(0.5);
  const [smoothingAmount, setSmoothingAmount] = useState(0.4);

  const [showPinchLine, setShowPinchLine] = useState(true);
  const [showHandState, setShowHandState] = useState(false);
  const [showBasisVectors, setShowBasisVectors] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [showHologram, setShowHologram] = useState(true);

  // Inter-hand measurement Toggles (defaulted to ON)
  const [showPalmDistance, setShowPalmDistance] = useState(true);
  const [showFingerDistance, setShowFingerDistance] = useState(true);
  const [showThumbGap, setShowThumbGap] = useState(true);
  const [showPinkyDistance, setShowPinkyDistance] = useState(true);
  const [showCenterEstimate, setShowCenterEstimate] = useState(true);

  // Audio Synth Refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const oscRef = useRef<OscillatorNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);

  const [metrics, setMetrics] = useState<any>({});
  const lastMetricsMsRef = useRef(0);

  // Dynamic Smoothing
  useEffect(() => {
    setSmoothingFactor(smoothingToLerp(smoothingAmount));
  }, [smoothingAmount, setSmoothingFactor]);

  // Proximity Audio Synthesizer
  useEffect(() => {
    if (soundEnabled && !audioCtxRef.current) {
      try {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioContextClass();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.value = 440;
        gain.gain.value = 0;

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();

        audioCtxRef.current = ctx;
        oscRef.current = osc;
        gainRef.current = gain;
      } catch (err) {
        console.warn("Could not start audio synth:", err);
      }
    } else if (!soundEnabled && audioCtxRef.current) {
      try {
        gainRef.current?.gain.setTargetAtTime(0, audioCtxRef.current.currentTime, 0.1);
        setTimeout(() => {
          audioCtxRef.current?.close().catch(() => {});
          audioCtxRef.current = null;
          oscRef.current = null;
          gainRef.current = null;
        }, 200);
      } catch (err) {
        audioCtxRef.current = null;
      }
    }
  }, [soundEnabled]);

  // Cleanup any live audio context when this demo unmounts.
  useEffect(() => {
    return () => {
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  // Per-frame draw: reads toggles as closure state but reads live/playback
  // landmark data and audio nodes through refs, so this callback only
  // changes identity when a toggle actually changes, not every frame.
  const drawFrame = useCallback(({ canvas, ctx, nowMs }: RenderFrame) => {
    const handPos = handPositionsRef.current;

    drawHudOverlay(ctx, canvas.width, canvas.height);

    let currentLandmarksList: any[][] = [];
    let currentHandedness: any[] = [];

    if (recorder.isPlaying) {
      const frame = recorder.getPlaybackFrame();
      if (frame && frame.landmarks) {
        currentLandmarksList = frame.landmarks;
      }
    } else {
      const results = lastResultsRef.current;
      if (results && results.landmarks) {
        currentLandmarksList = results.landmarks;
        currentHandedness = results.handedness;

        if (recorder.isRecording) {
          recorder.captureFrame({
            landmarks: results.landmarks,
            leftHand: handPos.left,
            rightHand: handPos.right
          });
        }
      }
    }

    const { hands, left: leftHandLandmarks, right: rightHandLandmarks, drawnCount } = resolveHands(
      currentLandmarksList,
      currentHandedness,
      confidenceThreshold,
      recorder.isPlaying
    );

    let minPinchDist = Infinity;

    hands.forEach(({ landmarks, isRight, score }) => {
      const color = isRight ? COLORS.right : COLORS.left;

      drawConnectors(ctx, landmarks, color, canvas.width, canvas.height);
      drawLandmarks(ctx, landmarks, canvas.width, canvas.height);
      drawBoundingBox(
        ctx,
        landmarks,
        color,
        score,
        canvas.width,
        canvas.height,
        isRight ? 'Right Hand' : 'Left Hand'
      );

      if (showPinchLine || soundEnabled) {
        const dist = calculatePinchDistance(landmarks, canvas.width, canvas.height);
        minPinchDist = Math.min(minPinchDist, dist);

        if (showPinchLine) {
          drawPinchLine(ctx, landmarks, dist, canvas.width, canvas.height);
        }
      }

      if (showHandState) {
        const gesture = analyzeGesture(landmarks);
        if (gesture) {
          drawHandStateLabel(ctx, landmarks, gesture, canvas.width, canvas.height);
        }
      }

      if (showBasisVectors) {
        drawBasisVectors(ctx, landmarks, canvas.width, canvas.height);
      }
    });

    if (leftHandLandmarks && rightHandLandmarks) {
      if (showPalmDistance) {
        drawInterHandDistance(ctx, leftHandLandmarks, rightHandLandmarks, 'palm', canvas.width, canvas.height);
      }
      if (showFingerDistance) {
        drawInterHandDistance(ctx, leftHandLandmarks, rightHandLandmarks, 'finger', canvas.width, canvas.height);
      }
      if (showThumbGap) {
        drawInterHandDistance(ctx, leftHandLandmarks, rightHandLandmarks, 'thumb', canvas.width, canvas.height);
      }
      if (showPinkyDistance) {
        drawInterHandDistance(ctx, leftHandLandmarks, rightHandLandmarks, 'pinky', canvas.width, canvas.height);
      }
    }

    if (showCenterEstimate) {
      drawCenterEstimate(ctx, leftHandLandmarks, rightHandLandmarks, canvas.width, canvas.height);
    }

    if (soundEnabled && audioCtxRef.current && oscRef.current && gainRef.current) {
      if (minPinchDist !== Infinity) {
        const normalized = Math.max(0, Math.min(1, minPinchDist / 300));
        const freq = 880 - normalized * 660;
        const now = audioCtxRef.current.currentTime;
        oscRef.current.frequency.setTargetAtTime(freq, now, 0.1);
        gainRef.current.gain.setTargetAtTime(0.1, now, 0.1);
      } else {
        gainRef.current.gain.setTargetAtTime(0, audioCtxRef.current.currentTime, 0.1);
      }
    }

    // 10 Hz: sidebar readout, not the render path
    if (!recorder.isPlaying && nowMs - lastMetricsMsRef.current >= 100) {
      lastMetricsMsRef.current = nowMs;
      setMetrics({
        handsDetected: drawnCount,
        leftPos: handPos.left
          ? { x: handPos.left.x.toFixed(2), y: handPos.left.y.toFixed(2), z: handPos.left.z.toFixed(2) }
          : null,
        rightPos: handPos.right
          ? { x: handPos.right.x.toFixed(2), y: handPos.right.y.toFixed(2), z: handPos.right.z.toFixed(2) }
          : null,
        leftVel: handPos.leftVelocity.length().toFixed(2),
        rightVel: handPos.rightVelocity.length().toFixed(2)
      });
    }
  }, [
    confidenceThreshold,
    showPinchLine,
    showHandState,
    showBasisVectors,
    soundEnabled,
    showPalmDistance,
    showFingerDistance,
    showThumbGap,
    showPinkyDistance,
    showCenterEstimate,
    recorder.isPlaying,
    recorder.isRecording,
    recorder.getPlaybackFrame,
    recorder.captureFrame
  ]);

  useHandRenderLoop(canvasRef, videoRef, isCameraReady || recorder.isPlaying, isCameraReady, drawFrame);

  return (
    <div className="relative w-full h-full bg-canvas flex flex-col md:flex-row text-ink select-none">
      {/* Navigation Header */}
      <div className="absolute top-0 left-0 z-50 p-4 w-full md:w-[calc(100%-20rem)] flex justify-between items-center pointer-events-none">
        <div className="flex items-center gap-3 pointer-events-auto">
          <button
            onClick={onBack} title="All demos" data-testid="back"
            className="flex items-center gap-2 bg-raised hover:bg-hover px-3.5 py-1.5 rounded-lg border border-line transition-colors text-xs text-ink cursor-pointer"
          >
            <ArrowLeft size={16} /> Demos
          </button>
          <span className="text-xs text-muted border-l border-line pl-3">
            Hand Telemetry
          </span>
        </div>
        <div className="text-muted text-xs flex items-center gap-2 pointer-events-auto bg-raised border border-line px-3 py-1 rounded-lg">
          <span className="w-2 h-2 rounded-full bg-bad animate-pulse" />
          <span>{isCameraReady ? 'Camera on' : 'Camera starting'}</span>
        </div>
      </div>

      {/* Main Viewport */}
      <div className="relative flex-1 h-full bg-canvas flex items-center justify-center overflow-hidden">
        {!isCameraReady && !recorder.isPlaying && (
          <div className="text-ink animate-pulse flex flex-col items-center">
            <Camera size={40} className="mb-3 text-muted" />
            <p className="text-xs">Starting Camera Tracking...</p>
          </div>
        )}
        {error && <p className="text-bad text-xs">{error}</p>}

        <video ref={videoRef} className="absolute opacity-0 pointer-events-none w-px h-px" autoPlay playsInline muted />
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full object-contain z-0" />

        {/* 3D Hologram (Compact Corner Gizmo, Grabbable via Pinch) */}
        {showHologram && isCameraReady && (
          <div className="absolute inset-0 z-10 pointer-events-none">
            <Canvas camera={{ position: [0, 1.8, 4], fov: 60 }} className="pointer-events-auto">
              <ambientLight intensity={0.7} />
              <pointLight position={[10, 10, 10]} intensity={1.2} />
              <InteractiveObject resultsRef={lastResultsRef} />
            </Canvas>
          </div>
        )}

        {/* Recorder Controls Overlay with Synchronized Audio & Multi-Format Export */}
        <div className="absolute bottom-8 right-8 pointer-events-auto z-30">
          <RecorderControls
            isRecording={recorder.isRecording}
            isPlaying={recorder.isPlaying}
            isPaused={recorder.isPaused}
            hasData={recorder.hasData}
            frameCount={recorder.frameCount}
            hasAudio={recorder.hasAudio}
            durationMs={recorder.durationMs}
            getPlaybackTimeMs={recorder.getPlaybackTimeMs}
            onScrubStart={recorder.beginScrub}
            onScrub={recorder.scrubTo}
            onScrubEnd={recorder.endScrub}
            onRecord={recorder.startRecording}
            onStop={recorder.stopRecording}
            onPlayToggle={recorder.togglePlayback}
            onStopPlayback={recorder.stopPlayback}
            onExport={recorder.exportData}
            onImport={recorder.loadData}
          />
        </div>
      </div>

      {/* Sidebar Panel - Monochromatic NASA Technical Layout */}
      <div className="w-full md:w-80 bg-surface border-l border-line flex flex-col overflow-hidden z-20">
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          <div className="flex items-center justify-between border-b border-line pb-3">
            <h2 className="text-ink font-semibold text-xs flex items-center gap-2">
              <Fingerprint size={15} className="text-ink" /> Settings
            </h2>
          </div>

          {/* Global Smoothing Controls */}
          <SmoothingControl value={smoothingAmount} onChange={setSmoothingAmount} />

          {/* Sensitivity */}
          <div className="bg-raised p-3.5 rounded border border-line">
            <div className="flex justify-between items-center mb-2">
              <h3 className="text-[11px] text-ink font-semibold flex items-center gap-1.5">
                <Sliders size={12} /> Confidence gate
              </h3>
              <span className="text-xs font-semibold text-muted">
                {(confidenceThreshold * 100).toFixed(0)}%
              </span>
            </div>
            <input
              type="range"
              min="0.1"
              max="0.9"
              step="0.05"
              value={confidenceThreshold}
              title="How sure the tracker must be before it shows a hand"
              aria-label="Confidence gate"
              onChange={(e) => setConfidenceThreshold(parseFloat(e.target.value))}
              className="w-full pl-range"
            />
          </div>

          {/* Analysis Tools */}
          <div className="bg-raised p-3.5 rounded border border-line">
            <h3 className="text-[11px] text-ink font-semibold mb-2 flex items-center gap-1.5">
              <Activity size={12} /> Overlays
            </h3>
            <div className="space-y-1.5">
              {[
                { label: 'Pinch distance', state: showPinchLine, set: setShowPinchLine, icon: <Ruler size={13} /> },
                { label: 'Gesture', state: showHandState, set: setShowHandState, icon: <Grab size={13} /> },
                { label: 'Hand axes', state: showBasisVectors, set: setShowBasisVectors, icon: <Rotate3D size={13} /> },
                { label: 'Body center', state: showCenterEstimate, set: setShowCenterEstimate, icon: <Compass size={13} /> },
                { label: 'Palm to palm', state: showPalmDistance, set: setShowPalmDistance, icon: <Ruler size={13} /> },
                { label: 'Index to index', state: showFingerDistance, set: setShowFingerDistance, icon: <Ruler size={13} /> },
                { label: 'Thumb to thumb', state: showThumbGap, set: setShowThumbGap, icon: <MoveHorizontal size={13} /> },
                { label: 'Pinky to pinky', state: showPinkyDistance, set: setShowPinkyDistance, icon: <MoveHorizontal size={13} /> }
              ].map((item, idx) => (
                <label key={idx} title={`Show or hide: ${item.label.toLowerCase()}`} className="flex items-center gap-2.5 cursor-pointer hover:bg-hover p-1.5 rounded transition-colors">
                  <input
                    type="checkbox"
                    checked={item.state}
                    onChange={(e) => item.set(e.target.checked)}
                    className="w-3.5 h-3.5 rounded border-strong text-ink focus:ring-0 bg-surface"
                  />
                  <div className="text-xs text-muted flex items-center gap-2">
                    <span className="text-muted">{item.icon}</span>
                    <span>{item.label}</span>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* Hologram & Audio Toggles */}
          <div className="grid grid-cols-2 gap-2">
            <label title="Show or hide the 3D cube" className="bg-raised p-2.5 rounded border border-line flex flex-col justify-between cursor-pointer hover:bg-hover transition-colors">
              <div className="flex items-center justify-between text-[11px] text-ink font-semibold">
                <span className="flex items-center gap-1"><Box size={12} /> 3D cube</span>
                <input
                  type="checkbox"
                  checked={showHologram}
                  onChange={(e) => setShowHologram(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-strong text-ink focus:ring-0 bg-surface"
                />
              </div>
              <p className="text-[11px] text-muted mt-1">Pinch to move it</p>
            </label>

            <label title="Turn the pitch sound on or off" className="bg-raised p-2.5 rounded border border-line flex flex-col justify-between cursor-pointer hover:bg-hover transition-colors">
              <div className="flex items-center justify-between text-[11px] text-ink font-semibold">
                <span className="flex items-center gap-1"><Volume2 size={12} /> Synth</span>
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => setSoundEnabled(e.target.checked)}
                  className="w-3.5 h-3.5 rounded border-strong text-ink focus:ring-0 bg-surface"
                />
              </div>
              <p className="text-[11px] text-muted mt-1">Hand distance plays a pitch</p>
            </label>
          </div>

          {/* Telemetry Stats Readout */}
          <div className="bg-raised p-3 rounded border border-line text-[11px]">
            <div className="flex justify-between items-center text-muted mb-1.5 pb-1 border-b border-line">
              <span>Hands in view</span>
              <span className="text-ink font-semibold">{metrics.handsDetected || 0} of 2</span>
            </div>
            {metrics.leftPos && (
              <div className="text-muted py-0.5">
                <span className="text-ink font-semibold">Left</span> [{metrics.leftPos.x}, {metrics.leftPos.y}, {metrics.leftPos.z}] ({metrics.leftVel} u/s)
              </div>
            )}
            {metrics.rightPos && (
              <div className="text-muted py-0.5">
                <span className="text-ink font-semibold">Right</span> [{metrics.rightPos.x}, {metrics.rightPos.y}, {metrics.rightPos.z}] ({metrics.rightVel} u/s)
              </div>
            )}
            {!metrics.leftPos && !metrics.rightPos && (
              <span className="text-subtle">No hands in view yet</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default HandTelemetry;
