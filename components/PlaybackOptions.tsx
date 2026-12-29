/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Playback options under the stage: the Clean up switch with its strength slider and gap badge, and the Orbit switch.
 */
import React from 'react';
import { CleanReport } from './shared/cleanTake';
import { reportLabel } from './shared/cleanupPrefs';

export interface PlaybackOptionsProps {
  cleanup: {
    enabled: boolean;
    strength: number;
    report: CleanReport | null;
    onEnabled(v: boolean): void;
    onStrength(v: number): void;
  };
  orbit?: { enabled: boolean; disabled?: boolean; onEnabled(v: boolean): void; onReset(): void };
  disabled?: boolean;
  className?: string;
}

const PlaybackOptions: React.FC<PlaybackOptionsProps> = ({ cleanup, orbit, disabled, className = '' }) => (
  <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted ${className}`}>
    <button
      data-testid="cleanup-toggle"
      title="Clean up: smooth out tracking glitches on playback"
      role="switch"
      aria-checked={cleanup.enabled}
      disabled={disabled}
      onClick={() => cleanup.onEnabled(!cleanup.enabled)}
      className={`min-h-[44px] md:min-h-0 px-3 py-1 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
        cleanup.enabled ? 'bg-wash text-accent font-semibold' : 'bg-raised text-muted hover:text-ink'
      }`}
    >
      Clean up
    </button>
    {cleanup.enabled && (
      <>
        <input
          data-testid="cleanup-strength"
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={cleanup.strength}
          aria-label="Cleanup strength"
          title="How strong the clean up is"
          onChange={(e) => cleanup.onStrength(parseFloat(e.target.value))}
          className="w-24 accent-accent"
        />
        <span data-testid="cleanup-badge" className="text-muted">
          {reportLabel(cleanup.report)}
        </span>
      </>
    )}
    {orbit && (
      <>
        <button
          data-testid="orbit-toggle"
          title="Orbit: drag to turn the puppet"
          role="switch"
          aria-checked={orbit.enabled}
          disabled={orbit.disabled}
          onClick={() => orbit.onEnabled(!orbit.enabled)}
          className={`min-h-[44px] md:min-h-0 px-3 py-1 rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
            orbit.enabled ? 'bg-wash text-accent font-semibold' : 'bg-raised text-muted hover:text-ink'
          }`}
        >
          Orbit
        </button>
        {orbit.enabled && (
          <button
            data-testid="orbit-reset"
            title="Back to the front view"
            onClick={orbit.onReset}
            className="min-h-[44px] md:min-h-0 px-3 py-1 rounded-lg bg-raised text-muted hover:text-ink"
          >
            Reset view
          </button>
        )}
      </>
    )}
  </div>
);

export default PlaybackOptions;
