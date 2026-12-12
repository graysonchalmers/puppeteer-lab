/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Shape Tuning panel (Face Puppet sidebar): a live meter per face shape plus floor, ceiling,
 * strength and curve, Capture neutral / Capture max, and per-performer profiles.
 * Meters and the curve dot update in their own rAF loop from `readingsRef`, written by the
 * Face Puppet render loop (live camera or a playing take), so no React render per frame.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Plus, Pencil, Trash2, Download, Upload, RotateCcw } from 'lucide-react';
import {
  SHAPES, ShapeId, ShapeValues, TuneParams, BoostSeed, PARAM_RANGE, curveExponent, tuneParams,
  setParam, setLinked, resetShape, captureNeutral, captureMax, profileToJson,
} from './shapeTuning';
import { PUPPET_SIDES } from './puppetState';
import { TuningProfiles } from '../../hooks/useTuningProfiles';
import { downloadBlob } from '../shared/download';

export interface ShapeReadings { raw: ShapeValues; tuned: ShapeValues }
export type ReadingSource = 'live' | 'take' | 'none';

interface Props {
  tuning: TuningProfiles;
  seed: BoostSeed;
  /** Latest frame's raw and tuned values; null when no face is in view. */
  readingsRef: React.MutableRefObject<ShapeReadings | null>;
  source: ReadingSource;
  /** Take playback only: the loop window (null = whole take) and a toggle that loops around the playhead. */
  loop?: { startMs: number; endMs: number } | null;
  onLoopToggle?: () => void;
}

const CAPTURE_MS = 1000;

const KNOBS: { key: keyof TuneParams; label: string; step: number; lo: string; hi: string; tip: string; fmt: (v: number) => string }[] = [
  { key: 'floor', label: 'Floor', step: 0.01, lo: 'IGNORE LESS', hi: 'IGNORE MORE', fmt: (v) => v.toFixed(2),
    tip: 'Scores at or below this are ignored, so a resting face keeps the puppet still. Capture neutral sets it for you.' },
  { key: 'ceiling', label: 'Ceiling', step: 0.01, lo: 'EASY TO MAX', hi: 'HARD TO MAX', fmt: (v) => v.toFixed(2),
    tip: 'The score where the puppet reaches full. Lower it if your biggest version never maxes out. Capture max sets it for you.' },
  { key: 'strength', label: 'Strength', step: 0.05, lo: 'RAW', hi: '200%', fmt: (v) => `${Math.round(v * 100)}%`,
    tip: 'How hard this shape pushes the puppet past your tracked face. 0% is raw tracking only; over 100% is a cartoon push.' },
  { key: 'curve', label: 'Curve', step: 0.05, lo: 'SOFT START', hi: 'QUICK START', fmt: (v) => (Math.abs(v) < 0.025 ? 'linear' : v > 0 ? `quick ${v.toFixed(2)}` : `soft ${(-v).toFixed(2)}`),
    tip: 'Left: small movements read softly and the shape builds late. Right: it snaps in early, good for a subtle face.' },
];

const SOURCE_BADGE: Record<ReadingSource, { text: string; tip: string }> = {
  live: { text: 'LIVE', tip: 'The meters read your camera right now.' },
  take: { text: 'TAKE', tip: 'The meters read the recorded take. Pause or scrub to a moment, then tune or capture on it.' },
  none: { text: 'NO FACE', tip: 'No face in view: start the camera or play a take to see the meters move.' },
};

const CURVE_SIZE = 96;

function curvePath(p: TuneParams): string {
  let d = '';
  for (let i = 0; i <= 48; i++) {
    const x = i / 48;
    const v = Math.min(1, Math.max(0, (x - p.floor) / Math.max(1e-3, p.ceiling - p.floor)));
    const y = Math.min(2, p.strength * v ** curveExponent(p.curve));
    d += `${i ? 'L' : 'M'}${(x * CURVE_SIZE).toFixed(1)} ${(CURVE_SIZE - (y / 2) * CURVE_SIZE).toFixed(1)}`;
  }
  return d;
}

const ShapeTuningPanel: React.FC<Props> = ({ tuning, seed, readingsRef, source, loop, onLoopToggle }) => {
  const { profile } = tuning;
  const [open, setOpen] = useState<ShapeId>('smile');
  const [side, setSide] = useState<0 | 1>(0);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [capture, setCapture] = useState<{ kind: 'neutral' | 'max'; id: ShapeId; left: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // DOM written by the meter loop.
  const rawBars = useRef(new Map<ShapeId, HTMLDivElement>());
  const outBars = useRef(new Map<ShapeId, HTMLDivElement>());
  const pcts = useRef(new Map<ShapeId, HTMLSpanElement>());
  const dotRef = useRef<SVGCircleElement>(null);

  // The loop reads these without re-subscribing.
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const openRef = useRef(open);
  openRef.current = open;
  const sideRef = useRef(side);
  sideRef.current = side;
  const captureRef = useRef<{ kind: 'neutral' | 'max'; id: ShapeId; until: number; samples: ShapeValues[] } | null>(null);
  const updateRef = useRef(tuning.update);
  updateRef.current = tuning.update;

  const flash = (msg: string) => setNote(msg);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 4500);
    return () => clearTimeout(t);
  }, [note]);

  useEffect(() => {
    let raf = 0;
    let lastLeft = -1;
    const tick = () => {
      const r = readingsRef.current;
      const prof = profileRef.current;
      for (const s of SHAPES) {
        const t = prof.shapes[s.id];
        const showSide = s.id === openRef.current && !t.linked ? sideRef.current : null;
        const raw = r ? (showSide === null ? Math.max(...r.raw[s.id]) : r.raw[s.id][showSide]) : 0;
        const out = r ? (showSide === null ? Math.max(...r.tuned[s.id]) : r.tuned[s.id][showSide]) : 0;
        const rb = rawBars.current.get(s.id), ob = outBars.current.get(s.id), pc = pcts.current.get(s.id);
        if (rb) rb.style.width = `${Math.min(1, raw) * 100}%`;
        if (ob) ob.style.width = `${Math.min(1, out / 2) * 100}%`;
        if (pc) pc.textContent = `${Math.round(out * 100)}%`;
        if (s.id === openRef.current && dotRef.current) {
          dotRef.current.setAttribute('cx', (Math.min(1, raw) * CURVE_SIZE).toFixed(1));
          dotRef.current.setAttribute('cy', (CURVE_SIZE - (Math.min(2, out) / 2) * CURVE_SIZE).toFixed(1));
          dotRef.current.style.opacity = r ? '1' : '0';
        }
      }
      const cap = captureRef.current;
      if (cap) {
        if (r) cap.samples.push(r.raw);
        const now = performance.now();
        const left = Math.max(0, Math.ceil((cap.until - now) / 100) / 10);
        if (left !== lastLeft) { lastLeft = left; setCapture({ kind: cap.kind, id: cap.id, left }); }
        if (now >= cap.until) {
          captureRef.current = null;
          setCapture(null);
          const label = SHAPES.find((s) => s.id === cap.id)!.label.toLowerCase();
          if (cap.samples.length < 5) {
            flash('No face seen during the capture. Get in view and try again.');
          } else if (cap.kind === 'neutral') {
            updateRef.current(captureNeutral(profileRef.current, cap.samples));
            flash(`Neutral captured from ${cap.samples.length} frames: every floor now sits just above your resting face.`);
          } else {
            const res = captureMax(profileRef.current, cap.samples, cap.id);
            if (res.ok) {
              updateRef.current(res.profile);
              flash(`Max ${label} captured: that's now 100% on the puppet.`);
            } else {
              flash(`That ${label} barely cleared the floor. Pull a bigger one and capture again.`);
            }
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [readingsRef]);

  const startCapture = (kind: 'neutral' | 'max') => {
    if (captureRef.current) return;
    captureRef.current = { kind, id: open, until: performance.now() + CAPTURE_MS, samples: [] };
    setCapture({ kind, id: open, left: CAPTURE_MS / 1000 });
  };

  const openMeta = SHAPES.find((s) => s.id === open)!;
  const openTune = profile.shapes[open];
  const editSide: 0 | 1 = openTune.linked ? 0 : side;
  const p = tuneParams(openTune, editSide);

  const exportProfile = () => {
    const slug = profile.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'profile';
    downloadBlob(new Blob([profileToJson(profile)], { type: 'application/json' }), `face-tuning-${slug}.json`);
  };

  const importFile = async (f: File | undefined) => {
    if (!f) return;
    const err = tuning.importJson(await f.text());
    flash(err ?? `Imported "${f.name}" as a new profile.`);
  };

  const iconBtn = 'min-h-[44px] min-w-[44px] md:min-h-[28px] md:min-w-[28px] flex items-center justify-center rounded bg-[#22242B] text-gray-300 hover:text-white hover:bg-[#2c2f38] disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#EE3B2B]';

  return (
    <div data-testid="shape-tuning" className="bg-[#111317] p-2.5 rounded border border-white/5 space-y-2.5">
      <div className="flex justify-between items-center">
        <span className="text-white font-bold text-[11px] tracking-wider" title="Hand-tune how each tracked face shape drives the puppet.">SHAPE TUNING</span>
        <span title={SOURCE_BADGE[source].tip} className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${source === 'none' ? 'bg-[#22242B] text-gray-500' : 'bg-[#EE3B2B]/20 text-[#EE3B2B]'}`}>
          {SOURCE_BADGE[source].text}
        </span>
      </div>

      {/* Profile */}
      <div className="flex items-center gap-1.5">
        {renaming ? (
          <input
            autoFocus
            value={nameDraft}
            maxLength={40}
            onChange={(e) => setNameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { tuning.rename(nameDraft); setRenaming(false); }
              if (e.key === 'Escape') setRenaming(false);
            }}
            onBlur={() => { if (nameDraft.trim()) tuning.rename(nameDraft); setRenaming(false); }}
            aria-label="Profile name"
            title="Type a name, then press Enter."
            className="flex-1 min-w-0 bg-[#22242B] text-white text-[16px] md:text-[11px] rounded px-2 min-h-[44px] md:min-h-[28px] outline-none focus:ring-1 focus:ring-[#EE3B2B]"
          />
        ) : (
          <select
            value={profile.name}
            onChange={(e) => tuning.select(e.target.value)}
            aria-label="Tuning profile"
            title="Saved tuning per performer. Each face reads differently, so each person gets a profile."
            className="flex-1 min-w-0 bg-[#22242B] text-white text-[16px] md:text-[11px] rounded px-2 min-h-[44px] md:min-h-[28px] outline-none focus:ring-1 focus:ring-[#EE3B2B]"
          >
            {tuning.names.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        )}
        <button type="button" className={iconBtn} onClick={tuning.create} aria-label="New profile" title="New profile from the defaults"><Plus size={14} /></button>
        <button type="button" className={iconBtn} onClick={() => { setNameDraft(profile.name); setRenaming(true); }} aria-label="Rename profile" title="Rename this profile"><Pencil size={13} /></button>
        <button
          type="button" className={iconBtn} aria-label="Delete profile" title="Delete this profile (the last one resets to defaults instead)"
          onClick={() => { if (window.confirm(`Delete the profile "${profile.name}"?`)) tuning.remove(); }}
        ><Trash2 size={13} /></button>
        <button type="button" className={iconBtn} onClick={exportProfile} aria-label="Export profile" title="Download this profile as a JSON file, to use in another browser or keep with a project"><Download size={13} /></button>
        <button type="button" className={iconBtn} onClick={() => fileRef.current?.click()} aria-label="Import profile" title="Load a profile JSON file exported from here"><Upload size={13} /></button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ''; }} />
      </div>

      {/* Capture */}
      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          disabled={capture !== null || source === 'none'}
          onClick={() => startCapture('neutral')}
          title="Relax your face and hold still for one second. Every floor is set just above what the tracker sees at rest, so idle jitter never moves the puppet."
          className="min-h-[44px] md:min-h-[30px] rounded bg-[#EE3B2B] text-white text-[10px] font-bold tracking-wider disabled:opacity-40"
        >
          {capture?.kind === 'neutral' ? `HOLD STILL ${capture.left.toFixed(1)}s` : 'CAPTURE NEUTRAL'}
        </button>
        <button
          type="button"
          disabled={capture !== null || source === 'none'}
          onClick={() => startCapture('max')}
          title={`Pull your biggest ${openMeta.label.toLowerCase()} and hold it for one second. The ceiling is set to it, so your max becomes the puppet's 100%.`}
          className="min-h-[44px] md:min-h-[30px] rounded bg-[#22242B] text-white text-[10px] font-bold tracking-wider disabled:opacity-40"
        >
          {capture?.kind === 'max' ? `HOLD IT ${capture.left.toFixed(1)}s` : `CAPTURE MAX: ${openMeta.label.toUpperCase()}`}
        </button>
      </div>
      {source === 'take' && onLoopToggle && (
        <button
          type="button"
          onClick={onLoopToggle}
          aria-pressed={!!loop}
          title={loop
            ? 'Stop looping this moment and play the whole take again.'
            : 'Replay two seconds around the playhead over and over, so you can tune or capture on one moment of the take. Scrub to the moment first.'}
          className={`w-full min-h-[44px] md:min-h-[30px] rounded text-[10px] font-bold tracking-wider ${loop ? 'bg-[#EE3B2B]/20 text-[#EE3B2B] border border-[#EE3B2B]/50' : 'bg-[#22242B] text-white'}`}
        >
          {loop ? `LOOPING ${(loop.startMs / 1000).toFixed(1)}s TO ${(loop.endMs / 1000).toFixed(1)}s · STOP` : 'LOOP 2s AROUND THE PLAYHEAD'}
        </button>
      )}
      {note && <div role="status" className="text-[10px] text-gray-300 leading-relaxed">{note}</div>}

      {/* Shapes */}
      <div className="space-y-1.5">
        {SHAPES.map((s) => {
          const t = profile.shapes[s.id];
          const isOpen = s.id === open;
          const shown = tuneParams(t, isOpen && !t.linked ? side : 0);
          return (
            <div key={s.id} className={`rounded border ${isOpen ? 'border-[#EE3B2B]/50 bg-[#15171C]' : 'border-white/5 bg-[#15171C]'}`}>
              <button
                type="button"
                onClick={() => { setOpen(s.id); if (s.id !== open) setSide(0); }}
                aria-expanded={isOpen}
                title={`${s.tip} Reads ${s.source}.`}
                className="w-full flex items-center gap-2 px-2 min-h-[44px] md:min-h-[30px] text-left"
              >
                <span className={`text-[11px] w-[68px] shrink-0 ${isOpen ? 'text-white font-bold' : 'text-gray-300'}`}>{s.label}</span>
                {s.isNew && <span className="text-[8px] font-bold text-[#EE3B2B] border border-[#EE3B2B]/50 rounded px-1" title="New: the puppet did not use this shape before tuning">NEW</span>}
                <span className="relative flex-1 h-3 bg-[#22242B] rounded-sm overflow-hidden" title="Grey: what the tracker sees. Red: what the puppet gets (full bar = 200%). Shaded: below the floor. Ticks: floor and ceiling.">
                  <span className="absolute inset-y-0 left-0 bg-black/45" style={{ width: `${shown.floor * 100}%` }} />
                  <span ref={(el) => { if (el) rawBars.current.set(s.id, el as unknown as HTMLDivElement); }} className="absolute left-0 top-0 h-1/2 bg-gray-500" style={{ width: 0 }} />
                  <span ref={(el) => { if (el) outBars.current.set(s.id, el as unknown as HTMLDivElement); }} className="absolute left-0 bottom-0 h-1/2 bg-[#EE3B2B]" style={{ width: 0 }} />
                  <span className="absolute inset-y-0 w-[2px] bg-white/70" style={{ left: `${shown.floor * 100}%` }} />
                  <span className="absolute inset-y-0 w-[2px] bg-white/70" style={{ left: `calc(${shown.ceiling * 100}% - 2px)` }} />
                </span>
                <span ref={(el) => { if (el) pcts.current.set(s.id, el); }} className="text-[10px] text-gray-400 tabular-nums w-9 text-right">0%</span>
              </button>

              {isOpen && (
                <div className="px-2 pb-2 space-y-2">
                  {s.paired && (
                    <div className="flex items-center justify-between gap-2 text-[10px] text-gray-400">
                      <label className="flex items-center gap-1.5 cursor-pointer min-h-[44px] md:min-h-0" title="On: both sides share one setting. Off: tune each side on its own, for a lopsided face.">
                        <input type="checkbox" checked={t.linked} onChange={(e) => { tuning.update(setLinked(profile, s.id, e.target.checked)); setSide(0); }} className="accent-[#EE3B2B]" />
                        Same for both sides
                      </label>
                      {!t.linked && (
                        <div className="flex gap-1">
                          {([0, 1] as const).map((i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => setSide(i)}
                              title={`Edit the side the tracker calls ${PUPPET_SIDES[i]}. If it moves the other corner of the puppet, use the other tab.`}
                              className={`px-2 min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:py-0.5 rounded text-[10px] font-bold ${side === i ? 'bg-[#EE3B2B] text-white' : 'bg-[#22242B] text-gray-400'}`}
                            >
                              {PUPPET_SIDES[i].toUpperCase()}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  <div className="flex gap-2.5">
                    <div className="flex-1 min-w-0 space-y-1.5">
                      {KNOBS.map((k) => (
                        <div key={k.key} title={k.tip}>
                          <div className="flex justify-between text-[10px]">
                            <span className="text-gray-400">{k.label}</span>
                            <span className="text-white font-bold tabular-nums">{k.fmt(p[k.key])}</span>
                          </div>
                          <input
                            type="range"
                            min={PARAM_RANGE[k.key][0]}
                            max={PARAM_RANGE[k.key][1]}
                            step={k.step}
                            value={p[k.key]}
                            aria-label={`${s.label} ${k.label}`}
                            onChange={(e) => tuning.update(setParam(profile, s.id, editSide, k.key, parseFloat(e.target.value)))}
                            className="w-full h-1.5 bg-[#22242B] rounded-lg appearance-none cursor-pointer accent-[#EE3B2B] pl-range"
                          />
                          <div className="flex justify-between text-[8px] text-gray-500"><span>{k.lo}</span><span>{k.hi}</span></div>
                        </div>
                      ))}
                    </div>
                    <div className="shrink-0 flex flex-col items-center gap-1">
                      <svg
                        width={CURVE_SIZE} height={CURVE_SIZE} viewBox={`0 0 ${CURVE_SIZE} ${CURVE_SIZE}`}
                        className="bg-[#0D0E12] rounded border border-white/10"
                        role="img" aria-label={`${s.label} response curve`}
                      >
                        <title>Response curve: the tracker's score runs left to right, the puppet's response runs up. The dashed line is 100%; the dot is this frame.</title>
                        <line x1={0} y1={CURVE_SIZE / 2} x2={CURVE_SIZE} y2={CURVE_SIZE / 2} stroke="#333" strokeDasharray="3 3" />
                        <path d={curvePath(p)} fill="none" stroke="#EE3B2B" strokeWidth={2} />
                        <circle ref={dotRef} r={3.5} fill="#fff" cx={0} cy={CURVE_SIZE} />
                      </svg>
                      <span className="text-[8px] text-gray-500">SCORE → PUPPET</span>
                      <button
                        type="button"
                        onClick={() => tuning.update(resetShape(profile, s.id, seed))}
                        title={`Put ${s.label.toLowerCase()} back to its default floor, ceiling, strength and curve`}
                        aria-label={`Reset ${s.label}`}
                        className="flex items-center justify-center gap-1 text-[9px] text-gray-400 hover:text-white min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 px-1"
                      >
                        <RotateCcw size={10} /> RESET
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default ShapeTuningPanel;
