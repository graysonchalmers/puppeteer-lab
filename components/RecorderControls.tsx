
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

import React, { useRef, useState, useEffect } from 'react';
import { Circle, Square, Play, Pause, Download, Upload, ChevronDown, Music, Activity, FileJson, Film } from 'lucide-react';

interface RecorderControlsProps {
    isRecording: boolean;
    isPlaying: boolean;
    isPaused: boolean;
    hasData: boolean;
    frameCount: number;
    hasAudio?: boolean;
    durationMs: number;
    getPlaybackTimeMs: () => number;
    onRecord: () => void;
    onStop: () => void;
    onPlayToggle: () => void;
    onStopPlayback: () => void;
    onScrubStart: () => void;
    onScrub: (ms: number) => void;
    onScrubEnd: () => void;
    onExport: (format?: 'full' | 'kinematics' | 'audio') => void;
    onImport: (file: File) => void;
    /** Replaces the primary Export button (default: Full JSON). */
    primaryExport?: { label: string; onSelect: () => void };
    /** Extra entries listed first in the export menu. */
    extraExports?: { id: string; label: string; hint: string; onSelect: () => void }[];
    /** Disables every control (e.g. while a video export renders). */
    busy?: boolean;
    /** Record needs a live camera (Face Puppet before Start / while the camera is down). */
    recordDisabled?: boolean;
    /** The take will include sound (title only). Default true. */
    withAudio?: boolean;
    /** Hide the record/play buttons (the phone bottom bar owns them). Default true. */
    showTransport?: boolean;
    /** Extra content at the bottom of the panel (Face Puppet's Save & get link). */
    footer?: React.ReactNode;
}

const fmt = (ms: number) => {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}.${Math.floor((ms % 1000) / 100)}`;
};

/** Samples the playback clock at 10 Hz so the render loop never calls setState. */
const PlaybackClock: React.FC<{ getTimeMs: () => number; durationMs: number; active: boolean }> = ({ getTimeMs, durationMs, active }) => {
    const [t, setT] = useState(0);
    useEffect(() => {
        if (!active) { setT(0); return; }
        const id = setInterval(() => setT(getTimeMs()), 100);
        return () => clearInterval(id);
    }, [active, getTimeMs]);
    return <span className="font-mono tabular-nums">{fmt(t)} / {fmt(durationMs)}</span>;
};

const RecorderControls: React.FC<RecorderControlsProps> = ({
    isRecording,
    isPlaying,
    isPaused,
    hasData,
    frameCount,
    hasAudio,
    durationMs,
    getPlaybackTimeMs,
    onRecord,
    onStop,
    onPlayToggle,
    onStopPlayback,
    onScrubStart,
    onScrub,
    onScrubEnd,
    onExport,
    onImport,
    primaryExport,
    extraExports,
    busy = false,
    recordDisabled = false,
    withAudio = true,
    showTransport = true,
    footer
}) => {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [showExportMenu, setShowExportMenu] = useState(false);

    return (
        <div className="flex flex-col gap-3 bg-canvas border border-line p-4 rounded-xl min-w-[280px]">
            {/* Header Stats */}
            <div className="flex justify-between items-center text-xs text-muted border-b border-line pb-2">
                <span className="flex items-center gap-1.5 font-semibold text-ink">
                    Recorder
                    {hasAudio && (
                        <span className="text-[11px] text-ink bg-raised border border-strong px-1 py-0.5 rounded">
                            With sound
                        </span>
                    )}
                </span>
                <div className="flex gap-2.5">
                    <span>Frames <span className="text-ink font-semibold">{frameCount}</span></span>
                    <span>
                        <span className={isRecording ? "text-bad font-semibold" : isPlaying ? "text-ink font-semibold" : "text-subtle"}>
                            {isRecording ? "Recording" : isPlaying ? "Playing" : "Ready"}
                        </span>
                    </span>
                </div>
            </div>

            {/* Main Transport Controls */}
            {showTransport && (
            <div className="flex items-center justify-center gap-4 my-1">
                {/* Record / Stop */}
                {!isRecording ? (
                    <button
                        onClick={onRecord}
                        disabled={isPlaying || busy || recordDisabled}
                        className="w-11 h-11 rounded-full bg-raised hover:bg-hover border border-strong hover:border-strong flex items-center justify-center group transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        title={withAudio ? "Start Recording (With Audio)" : "Start Recording (Motion Only)"}
                    >
                        <Circle fill="var(--bad)" className="text-bad transition-transform" size={16} />
                    </button>
                ) : (
                    <button 
                        onClick={onStop}
                        className="w-11 h-11 rounded-full bg-bad text-accentink flex items-center justify-center"
                        title="Stop Recording"
                    >
                        <Square fill="currentColor" size={16} />
                    </button>
                )}

                {/* Play / Pause */}
                <button
                    data-testid="play-toggle"
                    onClick={onPlayToggle}
                    disabled={!hasData || isRecording || busy}
                    className={`w-11 h-11 rounded-full border flex items-center justify-center transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${
                        isPlaying && !isPaused
                        ? 'bg-wash text-accent border-accent'
                        : 'bg-raised border-strong text-ink hover:bg-hover'
                    }`}
                    title={isPaused ? "Resume" : isPlaying ? "Pause" : "Play Replay"}
                >
                    {isPlaying && !isPaused ? <Pause fill="currentColor" size={16} /> : <Play fill="currentColor" size={16} className="ml-0.5" />}
                </button>

                {/* Stop playback: one-click exit back to live view */}
                {isPlaying && (
                    <button
                        onClick={onStopPlayback}
                        disabled={busy}
                        className="w-11 h-11 rounded-full bg-raised hover:bg-hover border border-strong text-ink flex items-center justify-center transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                        title="Stop playback, back to live"
                    >
                        <Square fill="currentColor" size={14} />
                    </button>
                )}
            </div>
            )}

            {/* Scrubber */}
            <div className="flex items-center gap-2 text-[11px] text-muted">
                <input
                    type="range"
                    min={0}
                    max={Math.max(1, durationMs)}
                    step={16}
                    defaultValue={0}
                    disabled={!hasData || isRecording || busy}
                    onPointerDown={onScrubStart}
                    onChange={(e) => onScrub(parseFloat(e.target.value))}
                    onPointerUp={onScrubEnd}
                    onPointerCancel={onScrubEnd}
                    className="flex-1 disabled:opacity-30 pl-range"
                    title="Scrub"
                />
                <PlaybackClock getTimeMs={getPlaybackTimeMs} durationMs={durationMs} active={isPlaying} />
            </div>

            {/* File Operations */}
            <div className="relative flex gap-2 mt-1">
                {/* Export Dropdown Group */}
                <div className="flex-1 flex rounded-lg overflow-hidden border border-line bg-raised">
                    <button
                        onClick={() => (primaryExport ? primaryExport.onSelect() : onExport('full'))}
                        disabled={!hasData || busy}
                        className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 hover:bg-hover text-xs text-ink transition-colors disabled:opacity-30 min-h-[44px] md:min-h-0"
                        title={primaryExport ? `Save the take: ${primaryExport.label}` : 'Save the whole take (.json)'}
                    >
                        <Download size={13} /> {primaryExport?.label ?? 'Export'}
                    </button>
                    <button
                        onClick={() => setShowExportMenu(!showExportMenu)}
                        disabled={!hasData || busy}
                        className="px-2 border-l border-line hover:bg-hover text-muted disabled:opacity-30 min-w-[44px] md:min-w-0"
                        title="More export formats"
                    >
                        <ChevronDown size={13} />
                    </button>
                </div>

                {/* Import Button */}
                <button
                    title="Open a take you saved as JSON"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={busy}
                    className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg bg-raised hover:bg-hover text-xs text-ink border border-line transition-colors disabled:opacity-30 min-h-[44px] md:min-h-0"
                >
                    <Upload size={13} /> Load JSON
                </button>
                <input 
                    ref={fileInputRef}
                    type="file" 
                    accept=".json" 
                    className="hidden"
                    onChange={(e) => {
                        if (e.target.files?.[0]) onImport(e.target.files[0]);
                        e.target.value = ''; 
                    }}
                />

                {/* Export Options Popover */}
                {showExportMenu && (
                    <div className="absolute bottom-full mb-2 left-0 right-0 bg-raised border border-strong rounded-lg p-1.5 z-50 shadow-pop flex flex-col gap-1 text-xs">
                        <div className="px-2 py-1 text-[11px] text-muted font-semibold border-b border-line">
                            Export as
                        </div>
                        {extraExports?.map((x) => (
                            <button
                                key={x.id}
                                title={`${x.label}: ${x.hint}`}
                                onClick={() => { x.onSelect(); setShowExportMenu(false); }}
                                className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-hover text-left text-ink min-h-[44px] md:min-h-0"
                            >
                                <Film size={13} className="text-muted" />
                                <div>
                                    <div className="font-semibold text-ink">{x.label}</div>
                                    <div className="text-[11px] text-muted">{x.hint}</div>
                                </div>
                            </button>
                        ))}
                        <button
                            title="Frames and sound in one file"
                            onClick={() => { onExport('full'); setShowExportMenu(false); }}
                            className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-hover text-left text-ink min-h-[44px] md:min-h-0"
                        >
                            <FileJson size={13} className="text-ink" />
                            <div>
                                <div className="font-semibold text-ink">Full Session (.json)</div>
                                <div className="text-[11px] text-muted">Frames + Audio Bundle</div>
                            </div>
                        </button>
                        <button
                            title="3D points only, for Blender or Maya"
                            onClick={() => { onExport('kinematics'); setShowExportMenu(false); }}
                            className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-hover text-left text-ink min-h-[44px] md:min-h-0"
                        >
                            <Activity size={13} className="text-muted" />
                            <div>
                                <div className="font-semibold text-ink">Animation Trackers (.json)</div>
                                <div className="text-[11px] text-muted">Pure 3D coordinates (Blender/Maya)</div>
                            </div>
                        </button>
                        {hasAudio && (
                            <button
                                title="Just the microphone track"
                                onClick={() => { onExport('audio'); setShowExportMenu(false); }}
                                className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-hover text-left text-ink border-t border-line mt-0.5 pt-1.5 min-h-[44px] md:min-h-0"
                            >
                                <Music size={13} className="text-ink" />
                                <div>
                                    <div className="font-semibold text-ink">Audio Track</div>
                                    <div className="text-[11px] text-muted">Clean microphone track</div>
                                </div>
                            </button>
                        )}
                    </div>
                )}
            </div>
            {footer}
        </div>
    );
};

export default RecorderControls;
