/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { useEffect } from 'react';
import { VideoOff } from 'lucide-react';
import { IDLE_MS, resume, useIdlePaused } from './shared/idle';

/** Shown when the idle auto-pause has shut the camera off; click or any key resumes. */
const IdleOverlay: React.FC = () => {
  const paused = useIdlePaused();

  // Leaving the demo (back to the hub) never leaves a stale pause behind.
  useEffect(() => () => resume(), []);

  useEffect(() => {
    if (!paused) return;
    window.addEventListener('keydown', resume);
    return () => window.removeEventListener('keydown', resume);
  }, [paused]);

  if (!paused) return null;
  return (
    <button
      type="button"
      title="Resume the camera"
      onClick={resume}
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim cursor-pointer"
    >
      <div className="bg-raised border border-line rounded px-6 py-5 text-center">
        <VideoOff size={22} className="mx-auto mb-3 text-muted" />
        <div className="text-sm text-ink font-semibold">Camera paused</div>
        <div className="text-xs text-muted mt-1.5">
          No activity for {IDLE_MS / 1000} s. Click or press any key to resume.
        </div>
      </div>
    </button>
  );
};

export default IdleOverlay;
