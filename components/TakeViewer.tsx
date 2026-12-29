/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The page behind a share link (/t/<id>): plays the take back with the Face Puppet renderer, offers the JSON
 * as a download and shows when the link expires. No camera, no MediaPipe.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, Download } from 'lucide-react';
import { fetchTake, expiresLabel } from './shared/takeApi';
import { takeShape, TakeShape } from './shared/takeShape';
import { findFrameIndex } from '../hooks/useRecorder';
import { drawPuppet, disposePuppet } from './face/FaceMeshRenderer';
import { INITIAL_PUPPET_STATE, stepPuppetState } from './face/puppetState';
import { defaultProfile, parseTuningStore, TUNING_STORAGE_KEY, TuningProfile } from './face/shapeTuning';

/** This browser's active Shape Tuning profile (Face Puppet), or the defaults on a device that never tuned. */
function savedProfile(): TuningProfile {
  let raw: string | null = null;
  try { raw = localStorage.getItem(TUNING_STORAGE_KEY); } catch { /* storage blocked */ }
  const store = parseTuningStore(raw, () => defaultProfile());
  return store.profiles.find((p) => p.name === store.active) ?? store.profiles[0];
}
import PlaybackOptions from './PlaybackOptions';
import { useCleanedFrames, useCleanupPrefs } from '../hooks/useCleanedFrames';
import { FRONT_VIEW, OrbitView } from './face/orbitState';
import { useOrbitInput } from '../hooks/useOrbitInput';
import { useTakeDepth } from '../hooks/useTakeDepth';

type Loaded = TakeShape & { audioUrl: string | null; expiresAt: number | null };
type View = { kind: 'loading' } | { kind: 'expired' } | { kind: 'not-found' } | { kind: 'error' } | { kind: 'ready'; take: Loaded };

const fmt = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${Math.floor((ms % 1000) / 100)}`;
};

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="w-full h-full flex flex-col bg-canvas text-ink">
    <header className="flex items-center justify-between px-4 py-3 border-b border-line text-xs">
      <a title="Open Puppeteer Lab" href="/" className="font-semibold text-ink">Puppeteer Lab·g</a>
      <span className="text-muted">Shared take</span>
    </header>
    {children}
  </div>
);

const Message: React.FC<{ title: string; body: string; retry?: boolean }> = ({ title, body, retry }) => (
  <div data-testid="take-state" className="flex-1 flex flex-col items-center justify-center gap-3 px-6 text-center">
    <p className="text-ink text-sm font-semibold">{title}</p>
    <p className="text-muted text-xs max-w-sm leading-relaxed">{body}</p>
    <div className="flex gap-2 pt-2">
      {retry && <button title="Load this page again" onClick={() => window.location.reload()} className="min-h-[44px] px-5 rounded-lg bg-raised text-ink text-xs">Try again</button>}
      <a title="Open Puppeteer Lab" href="/" className="min-h-[44px] px-5 rounded-lg bg-accent text-accentink text-xs font-semibold inline-flex items-center">Make your own</a>
    </div>
  </div>
);

const Player: React.FC<{ id: string; take: Loaded }> = ({ id, take }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playingRef = useRef(false);
  const startRef = useRef(0); // performance.now() at take time 0 while playing
  const pausedAtRef = useRef(0);
  const stateRef = useRef(INITIAL_PUPPET_STATE);
  const [tuning] = useState(savedProfile);
  const [prefs, setPrefs] = useCleanupPrefs();
  const cleaned = useCleanedFrames(take.frames, '', prefs.enabled, prefs.strength);
  const framesRef = useRef(take.frames);
  framesRef.current = cleaned.frames; // read by the draw loop, which does not re-run when the switch flips
  const [orbitOn, setOrbitOn] = useState(false);
  const orbitViewRef = useRef<OrbitView>(FRONT_VIEW);
  const orbitOnRef = useRef(false);
  orbitOnRef.current = orbitOn;
  useOrbitInput(canvasRef, orbitOn, orbitViewRef);
  const depth = useTakeDepth(cleaned.frames, take.aspect, orbitOn);
  const depthRef = useRef(depth);
  depthRef.current = depth;
  const [playing, setPlaying] = useState(false);
  const [clockMs, setClockMs] = useState(0);
  const [nowWall, setNowWall] = useState(() => Date.now());

  const timeMs = () =>
    Math.max(0, Math.min(take.durationMs, playingRef.current ? performance.now() - startRef.current : pausedAtRef.current));

  useEffect(() => {
    if (!take.audioUrl) return;
    const a = new Audio(take.audioUrl);
    audioRef.current = a;
    return () => {
      a.pause();
      audioRef.current = null;
      URL.revokeObjectURL(take.audioUrl!);
    };
  }, [take.audioUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let raf = 0;
    const draw = () => {
      const parent = canvas.parentElement;
      if (parent && (canvas.width !== parent.clientWidth || canvas.height !== parent.clientHeight)) {
        canvas.width = parent.clientWidth;
        canvas.height = parent.clientHeight;
      }
      let t = timeMs();
      if (playingRef.current && take.durationMs > 0 && performance.now() - startRef.current > take.durationMs) {
        startRef.current = performance.now();
        t = 0;
        const a = audioRef.current;
        if (a) { a.currentTime = 0; a.play().catch(() => {}); }
      }
      const frames = framesRef.current;
      const idx = findFrameIndex(frames, t);
      const frame = frames[idx];
      stateRef.current = stepPuppetState(stateRef.current, frame.faceLandmarks, frame.blendshapes || {}, take.aspect, 1, tuning);
      const orbiting = orbitOnRef.current;
      drawPuppet(ctx, { face: frame.faceLandmarks ?? null, hands: frame.landmarks ?? [], state: stateRef.current, handR: orbiting ? depthRef.current.handR[idx] : undefined }, canvas.width, canvas.height, {
        showGazeRays: false, showMocapDots: false, videoAspect: take.aspect,
        browBoost: 1, jawBoost: 1, blinkBoost: 1, creaseAngle: 90, meshDetail: 'low',
        view: orbiting ? { ...orbitViewRef.current, pivot: depthRef.current.pivot } : null,
      });
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => { cancelAnimationFrame(raf); disposePuppet(canvas); };
  }, [take]);

  useEffect(() => {
    const id = setInterval(() => { setClockMs(timeMs()); setNowWall(Date.now()); }, 100);
    return () => clearInterval(id);
  }, [take]);

  const toggle = () => {
    if (playingRef.current) {
      pausedAtRef.current = timeMs();
      playingRef.current = false;
      setPlaying(false);
      audioRef.current?.pause();
      return;
    }
    const from = pausedAtRef.current >= take.durationMs ? 0 : pausedAtRef.current;
    startRef.current = performance.now() - from;
    playingRef.current = true;
    setPlaying(true);
    const a = audioRef.current;
    if (a) {
      try { a.currentTime = from / 1000; } catch { /* metadata not loaded yet */ }
      a.play().catch(() => {});
    }
  };

  const seek = (ms: number) => {
    playingRef.current = false;
    setPlaying(false);
    audioRef.current?.pause();
    pausedAtRef.current = ms;
    setClockMs(ms);
    try { if (audioRef.current) audioRef.current.currentTime = ms / 1000; } catch { /* not loaded yet */ }
  };

  return (
    <>
      <div className="flex-1 min-h-0 relative bg-canvas overflow-hidden">
        <canvas data-testid="take-canvas" ref={canvasRef} className="absolute inset-0 w-full h-full" />
      </div>
      <div className="px-4 pt-3 pb-14 md:pb-4 border-t border-line flex flex-col gap-3 text-xs text-muted">
        <div className="flex items-center gap-3">
          <button
            data-testid="take-play"
            onClick={toggle}
            aria-label={playing ? 'Pause' : 'Play'}
            title={playing ? 'Pause' : 'Play'}
            className="w-11 h-11 shrink-0 rounded-full bg-wash text-accent flex items-center justify-center"
          >
            {playing ? <Pause fill="currentColor" size={16} /> : <Play fill="currentColor" size={16} className="ml-0.5" />}
          </button>
          <input
            type="range" min={0} max={Math.max(1, take.durationMs)} step={16} value={clockMs}
            onChange={(e) => seek(parseFloat(e.target.value))}
            className="flex-1 pl-range" aria-label="Scrub" title="Scrub"
          />
          <span data-testid="take-clock" className="font-mono tabular-nums shrink-0">{fmt(clockMs)} / {fmt(take.durationMs)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <PlaybackOptions
            cleanup={{
              enabled: prefs.enabled,
              strength: prefs.strength,
              report: cleaned.report,
              onEnabled: (enabled) => setPrefs({ enabled }),
              onStrength: (strength) => setPrefs({ strength }),
            }}
            orbit={{
              enabled: orbitOn,
              onEnabled: (on) => { orbitViewRef.current = FRONT_VIEW; setOrbitOn(on); },
              onReset: () => { orbitViewRef.current = FRONT_VIEW; },
            }}
          />
          <a
            data-testid="take-download"
            title="Save the take as JSON"
            href={`/api/takes/${id}?download=1`}
            download
            className="min-h-[44px] md:min-h-0 px-4 rounded-lg bg-raised hover:bg-hover text-ink inline-flex items-center gap-1.5"
          >
            <Download size={13} /> Download JSON
          </a>
          <a title="Open Puppeteer Lab" href="/" className="min-h-[44px] md:min-h-0 inline-flex items-center text-accent font-semibold">Make your own</a>
          {take.expiresAt !== null && <span data-testid="take-expiry" className="text-subtle">Link {expiresLabel(take.expiresAt, nowWall)}</span>}
          {take.hasAudio && <span className="text-subtle">Tap play for sound</span>}
        </div>
      </div>
    </>
  );
};

/** `id` is null for a path under /t/ that is not a valid id (cut off or mistyped): not found, without asking the server. */
const TakeViewer: React.FC<{ id: string | null }> = ({ id }) => {
  const [view, setView] = useState<View>(() => (id === null ? { kind: 'not-found' } : { kind: 'loading' }));

  useEffect(() => {
    if (id === null) return;
    let alive = true;
    (async () => {
      const r = await fetchTake(id);
      if (!alive) return;
      if (r.status !== 'ok') return setView({ kind: r.status });
      const shape = takeShape(r.json);
      if (shape.frames.length === 0) return setView({ kind: 'error' });
      let audioUrl: string | null = null;
      if (shape.audioDataUrl) {
        try {
          audioUrl = URL.createObjectURL(await (await fetch(shape.audioDataUrl)).blob());
        } catch {
          /* play it silently */
        }
      }
      if (!alive) {
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        return;
      }
      setView({ kind: 'ready', take: { ...shape, audioUrl, expiresAt: r.expiresAt } });
    })();
    return () => { alive = false; };
  }, [id]);

  return (
    <Shell>
      {view.kind === 'loading' && <div className="flex-1 flex items-center justify-center text-muted text-xs animate-pulse">Loading take...</div>}
      {view.kind === 'expired' && <Message title="This link has expired" body="Links to a saved take work for 24 hours. Record a new one and save it again." />}
      {view.kind === 'not-found' && <Message title="We can't find that take" body="The link may be mistyped or cut off. Check that you copied all of it." />}
      {view.kind === 'error' && <Message title="Could not load this take" body="Something went wrong loading it. Check your connection and try again." retry />}
      {view.kind === 'ready' && id !== null && <Player id={id} take={view.take} />}
    </Shell>
  );
};

export default TakeViewer;
