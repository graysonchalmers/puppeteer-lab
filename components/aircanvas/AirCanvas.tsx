/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Minimal Air Canvas demo: the bimanual mid-air drawing surface lifted out of
 * DebugView, running on the shared resolveHands + useHandRenderLoop engine.
 * Confidence gating is fixed at 0.5 (no slider on this demo).
 */
import React, { useRef, useEffect, useState, useCallback } from 'react';
import { ArrowLeft, Camera, PenTool, RotateCcw, Trash2 } from 'lucide-react';
import { useMediaPipe } from '../../hooks/useMediaPipe';
import { resolveHands } from '../shared/resolveHands';
import { useHandRenderLoop, RenderFrame } from '../shared/useHandRenderLoop';
import { calculatePinchDistance } from '../shared/gestureAnalysis';
import SmoothingControl from '../shared/SmoothingControl';
import { smoothingToLerp } from '../shared/smoothing';
import {
  StrokePoint,
  Stroke,
  TracerParticle,
  LeftHandGrabState,
  AirTouchDwellState,
  handleLeftHandStrokeInteraction,
  updateAndRenderParticles,
  renderStrokes,
  renderPinchReticle,
  renderPinchLine,
  pinchProximityColor,
  renderIdleInstructions,
  renderAirTouchControls
} from './pinchTracer';
import {
  reliabilityParams,
  resampleAndSmooth,
  relaxToward,
  bridgeGap
} from './lineReliability';

interface AirCanvasProps {
  onBack: () => void;
}

// Confidence gate is fixed for this demo: Air Canvas has no slider for it.
const CONFIDENCE_THRESHOLD = 0.5;

const AirCanvas: React.FC<AirCanvasProps> = ({ onBack }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { isCameraReady, lastResultsRef, error, setSmoothingFactor } = useMediaPipe(videoRef);

  const [smoothingAmount, setSmoothingAmount] = useState(0.4);

  // Line Reliability: 0 = raw passthrough (original behaviour), 1 = max smoothing,
  // densification, dropout tolerance and visible settling.
  const [lineReliabilityAmount, setLineReliabilityAmount] = useState(0.6);
  const lineReliabilityRef = useRef(0.6);
  useEffect(() => {
    lineReliabilityRef.current = lineReliabilityAmount;
  }, [lineReliabilityAmount]);

  const completedStrokesRef = useRef<Stroke[]>([]);
  const currentStrokeRef = useRef<StrokePoint[]>([]); // raw points of the active stroke
  const currentDisplayRef = useRef<StrokePoint[]>([]); // smoothed geometry drawn live
  const drawStateRef = useRef<{
    active: boolean;
    lastPt: StrokePoint | null;
    lastSeenMs: number;
    vel: { vx: number; vy: number };
  }>({ active: false, lastPt: null, lastSeenMs: 0, vel: { vx: 0, vy: 0 } });
  const particlesRef = useRef<TracerParticle[]>([]);
  const leftGrabStateRef = useRef<LeftHandGrabState>({
    grabbedStrokeIndex: null,
    lastPinchX: 0,
    lastPinchY: 0,
    holdAnchorX: 0,
    holdAnchorY: 0,
    holdDurationMs: 0,
    justDeleted: false
  });
  const airTouchStateRef = useRef<AirTouchDwellState>({
    undoProgress: 0,
    clearProgress: 0,
    undoTriggered: false,
    clearTriggered: false,
    lastTimeMs: performance.now()
  });

  // Dynamic Smoothing
  useEffect(() => {
    setSmoothingFactor(smoothingToLerp(smoothingAmount));
  }, [smoothingAmount, setSmoothingFactor]);

  // Per-frame draw: reads everything through refs so this callback stays
  // stable and useHandRenderLoop's effect never restarts.
  const drawFrame = useCallback(({ canvas, ctx, nowMs }: RenderFrame) => {
    const results = lastResultsRef.current;
    const { left: leftHandLandmarks, right: rightHandLandmarks } = resolveHands(
      results?.landmarks ?? [],
      results?.handedness ?? [],
      CONFIDENCE_THRESHOLD,
      false
    );

    if (!leftHandLandmarks && !rightHandLandmarks) {
      renderIdleInstructions(ctx, canvas.width, canvas.height);
    }

    const dtSeconds = 0.016;

    // 1. Right Hand: Vector Line Drawing (< 30px pinch threshold)
    // Line Reliability: tolerate brief tracking dropouts, bridge the gap
    // with a velocity-predicted curve, and smooth the trace. At slider 0
    // this collapses to the original commit-on-drop behaviour.
    const params = reliabilityParams(lineReliabilityRef.current);
    const ds = drawStateRef.current;

    const commitCurrentStroke = () => {
      const raw = currentStrokeRef.current;
      if (raw.length > 1) {
        const target = resampleAndSmooth(raw, params);
        completedStrokesRef.current.push({
          raw: raw.map((p) => ({ x: p.x, y: p.y })),
          display:
            currentDisplayRef.current.length > 1
              ? currentDisplayRef.current.map((p) => ({ x: p.x, y: p.y }))
              : target.map((p) => ({ x: p.x, y: p.y })),
          settleMsLeft: 700
        });
      }
      currentStrokeRef.current = [];
      currentDisplayRef.current = [];
    };

    let rightSample: StrokePoint | null = null;
    let rSampleDist = Infinity;
    if (rightHandLandmarks && rightHandLandmarks.length >= 9) {
      const rDist = calculatePinchDistance(rightHandLandmarks, canvas.width, canvas.height);
      const rThumb = rightHandLandmarks[4];
      const rIndex = rightHandLandmarks[8];
      const rMidX = ((1 - rThumb.x) + (1 - rIndex.x)) * 0.5 * canvas.width;
      const rMidY = (rThumb.y + rIndex.y) * 0.5 * canvas.height;
      renderPinchLine(
        ctx,
        (1 - rThumb.x) * canvas.width,
        rThumb.y * canvas.height,
        (1 - rIndex.x) * canvas.width,
        rIndex.y * canvas.height,
        pinchProximityColor(rDist, '#EE3B2B'),
        rDist < 30 ? '' : 'PINCH TO DRAW'
      );
      if (rDist < 30) {
        rightSample = { x: rMidX, y: rMidY };
        rSampleDist = rDist;
      }
    }

    if (rightSample) {
      const gapMs = ds.active ? nowMs - ds.lastSeenMs : 0;
      if (ds.active && ds.lastPt && gapMs > 40 && params.graceMs > 0) {
        // Frames were skipped mid-stroke: bridge the dropout, or start a
        // fresh stroke if the resume point is implausibly far.
        const bridge = bridgeGap(ds.lastPt, ds.vel, rightSample, gapMs, params);
        if (bridge) {
          for (const b of bridge) currentStrokeRef.current.push(b);
        } else {
          commitCurrentStroke();
          currentStrokeRef.current.push(rightSample);
        }
      } else {
        currentStrokeRef.current.push(rightSample);
      }

      if (ds.active && ds.lastPt) {
        const dt = Math.max(1, nowMs - ds.lastSeenMs);
        ds.vel = {
          vx: (rightSample.x - ds.lastPt.x) / dt,
          vy: (rightSample.y - ds.lastPt.y) / dt
        };
      }
      ds.active = true;
      ds.lastPt = rightSample;
      ds.lastSeenMs = nowMs;
      renderPinchReticle(ctx, rightSample.x, rightSample.y, rSampleDist, 'RIGHT: DRAW LINE', '#EE3B2B');
    } else if (ds.active) {
      // No sample this frame: hold the stroke open until the grace window
      // lapses, then commit it.
      if (nowMs - ds.lastSeenMs > params.graceMs) {
        commitCurrentStroke();
        ds.active = false;
        ds.lastPt = null;
      }
    }

    // 2. Left Hand: Object Manipulation (Grab & Move, Hold to Delete) or Gravity Particles
    let leftPinchPos: { x: number; y: number } | null = null;
    let leftHoldProgress = 0;

    if (leftHandLandmarks && leftHandLandmarks.length >= 9) {
      const lDist = calculatePinchDistance(leftHandLandmarks, canvas.width, canvas.height);
      const lThumb = leftHandLandmarks[4];
      const lIndex = leftHandLandmarks[8];
      const lMidX = ((1 - lThumb.x) + (1 - lIndex.x)) * 0.5 * canvas.width;
      const lMidY = (lThumb.y + lIndex.y) * 0.5 * canvas.height;
      const isLeftPinching = lDist < 30;

      renderPinchLine(
        ctx,
        (1 - lThumb.x) * canvas.width,
        lThumb.y * canvas.height,
        (1 - lIndex.x) * canvas.width,
        lIndex.y * canvas.height,
        pinchProximityColor(lDist, '#38BDF8'),
        lDist < 30 ? '' : 'PINCH TO GRAB'
      );

      leftPinchPos = { x: lMidX, y: lMidY };

      const interaction = handleLeftHandStrokeInteraction(
        lMidX,
        lMidY,
        isLeftPinching,
        completedStrokesRef.current,
        leftGrabStateRef.current,
        particlesRef.current,
        dtSeconds
      );

      leftHoldProgress = interaction.holdProgress || 0;

      if (isLeftPinching) {
        if (interaction.action === 'grab') {
          const label = leftHoldProgress > 0.05 ? 'HOLD TO DELETE' : 'MOVE LINE';
          renderPinchReticle(ctx, lMidX, lMidY, lDist, label, '#38BDF8');
        } else if (interaction.action === 'emit') {
          renderPinchReticle(ctx, lMidX, lMidY, lDist, 'GRAVITY PARTICLES', '#F59E0B');
        }
      }
    } else {
      leftGrabStateRef.current.grabbedStrokeIndex = null;
      leftGrabStateRef.current.holdDurationMs = 0;
    }

    // Live display for the active stroke: the smoothed target tracks the
    // hand directly (no easing, so the tail keeps up while drawing).
    if (currentStrokeRef.current.length > 1) {
      currentDisplayRef.current = resampleAndSmooth(currentStrokeRef.current, params);
    } else {
      currentDisplayRef.current = currentStrokeRef.current.map((p) => ({ x: p.x, y: p.y }));
    }

    // Recently-committed strokes keep easing toward their smoothed target
    // for a short window, so the trail visibly relaxes after you release.
    const frameMs = dtSeconds * 1000;
    for (const s of completedStrokesRef.current) {
      if (s.settleMsLeft > 0) {
        const target = resampleAndSmooth(s.raw, params);
        s.display = relaxToward(s.display, target, params.relaxAlpha);
        s.settleMsLeft -= frameMs;
        if (s.settleMsLeft <= 0) s.display = target;
      }
    }

    // Render accumulated strokes (with active grab aura & delete meter)
    renderStrokes(
      ctx,
      completedStrokesRef.current,
      currentDisplayRef.current,
      '#EE3B2B',
      leftGrabStateRef.current.grabbedStrokeIndex,
      leftHoldProgress,
      leftPinchPos
    );

    // Update & render kinetic particles with Drag and Gravity physics
    updateAndRenderParticles(ctx, particlesRef.current);

    // Hands-Free Air-Touch Dwell Controls: UNDO (1.2s) and CLEAR ALL (1.5s)
    const pointers: { x: number; y: number }[] = [];
    if (rightHandLandmarks && rightHandLandmarks[8]) {
      pointers.push({
        x: (1 - rightHandLandmarks[8].x) * canvas.width,
        y: rightHandLandmarks[8].y * canvas.height
      });
    }
    if (leftHandLandmarks && leftHandLandmarks[8]) {
      pointers.push({
        x: (1 - leftHandLandmarks[8].x) * canvas.width,
        y: leftHandLandmarks[8].y * canvas.height
      });
    }

    renderAirTouchControls(
      ctx,
      pointers,
      airTouchStateRef.current,
      canvas.width,
      nowMs,
      () => {
        // Hands-Free Air Touch Undo
        if (completedStrokesRef.current.length > 0) {
          completedStrokesRef.current.pop();
        }
      },
      () => {
        // Hands-Free Air Touch Clear
        completedStrokesRef.current = [];
        currentStrokeRef.current = [];
        currentDisplayRef.current = [];
        particlesRef.current = [];
        drawStateRef.current.active = false;
        drawStateRef.current.lastPt = null;
      }
    );
  }, []);

  useHandRenderLoop(canvasRef, videoRef, isCameraReady, isCameraReady, drawFrame);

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
            Air Canvas
          </span>
        </div>
        <div className="text-muted text-xs flex items-center gap-2 pointer-events-auto bg-raised border border-line px-3 py-1 rounded-lg">
          <span className="w-2 h-2 rounded-full bg-bad animate-pulse" />
          <span>{isCameraReady ? 'Camera on' : 'Camera starting'}</span>
        </div>
      </div>

      {/* Main Viewport */}
      <div className="relative flex-1 h-full bg-canvas flex items-center justify-center overflow-hidden">
        {!isCameraReady && (
          <div className="text-ink animate-pulse flex flex-col items-center">
            <Camera size={40} className="mb-3 text-muted" />
            <p className="text-xs">Starting Camera Tracking...</p>
          </div>
        )}
        {error && <p className="text-bad text-xs">{error}</p>}

        <video ref={videoRef} className="absolute opacity-0 pointer-events-none w-px h-px" autoPlay playsInline muted />
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full object-contain z-0" />
      </div>

      {/* Sidebar Panel - Monochromatic NASA Technical Layout */}
      <div className="w-full md:w-80 bg-surface border-l border-line flex flex-col overflow-hidden z-20">
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          <div className="flex items-center justify-between border-b border-line pb-3">
            <h2 className="text-ink font-semibold text-xs flex items-center gap-2">
              <PenTool size={15} className="text-ink" /> Settings
            </h2>
          </div>

          {/* Global Smoothing Controls */}
          <SmoothingControl value={smoothingAmount} onChange={setSmoothingAmount} />

          {/* Line Reliability Controls */}
          <div className="bg-raised p-3.5 rounded border border-line">
            <div className="flex justify-between items-center mb-2.5">
              <h3 className="text-[11px] text-ink font-semibold flex items-center gap-1.5">
                <PenTool size={12} /> Line reliability
              </h3>
              <span className="text-xs font-semibold text-accent">
                {(lineReliabilityAmount * 100).toFixed(0)}%
              </span>
            </div>

            {/* Quick Presets */}
            <div className="grid grid-cols-4 gap-1 mb-3">
              {[
                { label: 'Raw', val: 0.0 },
                { label: 'Even', val: 0.6 },
                { label: 'Smooth', val: 0.8 },
                { label: 'Max', val: 1.0 }
              ].map((p) => (
                <button
                  key={p.label}
                  title={`${p.label}: ${Math.round(p.val * 100)}%`}
                  onClick={() => setLineReliabilityAmount(p.val)}
                  className={`py-1 text-[11px] rounded border transition-colors ${
                    Math.abs(lineReliabilityAmount - p.val) < 0.05
                      ? 'bg-wash text-accent border-accent font-semibold'
                      : 'bg-raised border-line text-muted hover:text-ink hover:bg-hover'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-muted">
                <span>0% as drawn</span>
                <span>100% filled in</span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={lineReliabilityAmount}
                title="Fills gaps when tracking drops out and smooths the line"
                aria-label="Line reliability"
                onChange={(e) => setLineReliabilityAmount(parseFloat(e.target.value))}
                className="w-full pl-range"
              />
              <p className="text-[11px] text-subtle leading-snug pt-1">
                Interpolates sparse points, bridges tracking dropouts, and lets the drawn line relax smooth after you release.
              </p>
            </div>
          </div>

          {/* Manual Controls */}
          <div className="bg-raised p-3.5 rounded border border-line">
            <h3 className="text-[11px] text-ink font-semibold mb-2.5 flex items-center gap-1.5">
              <PenTool size={12} className="text-muted" /> Drawing
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => {
                  if (completedStrokesRef.current.length > 0) {
                    completedStrokesRef.current.pop();
                  }
                }}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-raised hover:bg-hover text-ink transition-colors cursor-pointer border border-line text-xs"
                title="Undo last stroke"
              >
                <RotateCcw size={11} /> Undo
              </button>
              <button
                onClick={() => {
                  completedStrokesRef.current = [];
                  currentStrokeRef.current = [];
                  currentDisplayRef.current = [];
                  particlesRef.current = [];
                  drawStateRef.current.active = false;
                  drawStateRef.current.lastPt = null;
                }}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-raised hover:bg-hover text-ink transition-colors cursor-pointer border border-line text-xs"
                title="Clear canvas strokes and particles"
              >
                <Trash2 size={11} /> Clear
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AirCanvas;
