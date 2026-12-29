/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * The "Smoothing" panel shared by Air Canvas and Hand Telemetry.
 * Presentational only: it owns no state, renders `value`, and reports changes
 * back through `onChange`.
 */
import React from 'react';
import { Waves } from 'lucide-react';
import { SMOOTHING_PRESETS } from './smoothing';

interface SmoothingControlProps {
  value: number;
  onChange: (value: number) => void;
}

const SmoothingControl: React.FC<SmoothingControlProps> = ({ value, onChange }) => (
  <div className="bg-raised p-3.5 rounded border border-line">
    <div className="flex justify-between items-center mb-2.5">
      <h3 className="text-[11px] text-ink font-semibold flex items-center gap-1.5">
        <Waves size={12} /> Smoothing
      </h3>
      <span className="text-xs font-semibold text-accent">
        {(value * 100).toFixed(0)}%
      </span>
    </div>

    {/* Quick Presets */}
    <div className="grid grid-cols-4 gap-1 mb-3">
      {SMOOTHING_PRESETS.map((p) => (
        <button
          key={p.label}
          title={`${p.label}: ${Math.round(p.val * 100)}%`}
          onClick={() => onChange(p.val)}
          className={`py-1 text-[11px] rounded border transition-colors ${
            Math.abs(value - p.val) < 0.05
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
        <span>Direct</span>
        <span>Smooth</span>
      </div>
      <input
        type="range"
        min="0"
        max="1"
        step="0.05"
        value={value}
        title="Left follows the camera exactly. Right is calmer, with a little lag."
        aria-label="Smoothing"
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full pl-range"
      />
    </div>
  </div>
);

export default SmoothingControl;
