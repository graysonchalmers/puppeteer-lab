/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Small "Demos" menu in Face Puppet's header: jump to another demo or the all-demos
 * overview. On phones the other demos are listed with a quiet "desktop recommended"
 * hint (only Face Puppet has been ported to phones). Also carries the build stamp,
 * which the old hub footer used to be the only place to show.
 */
import Brand from './Brand';
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, LayoutGrid } from 'lucide-react';
import { AppMode } from '../types';

const ITEMS: { id: AppMode; label: string }[] = [
  { id: 'face', label: 'Face Puppet' },
  { id: 'telemetry', label: 'Hand Telemetry' },
  { id: 'aircanvas', label: 'Air Canvas' },
  { id: 'game', label: 'Tempo Strike' },
  { id: 'recorder', label: 'Motion Recorder' },
];

interface DemoSwitcherProps {
  current: AppMode;
  isPhone: boolean;
  onSelect: (mode: AppMode) => void;
}

const DemoSwitcher: React.FC<DemoSwitcherProps> = ({ current, isPhone, onSelect }) => {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (m: AppMode) => {
    setOpen(false);
    if (m !== current) onSelect(m);
  };

  return (
    <div ref={root} className="relative flex items-center gap-2">
      <Brand compact={isPhone} />
      <button
        type="button"
        data-testid="demo-switch"
        title="Switch demo"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 bg-raised hover:bg-hover px-3.5 py-1.5 rounded-lg border border-line transition-colors text-xs text-ink cursor-pointer min-h-[44px] md:min-h-0"
      >
        {ITEMS.find((i) => i.id === current)?.label} <ChevronDown size={14} />
      </button>
      {open && (
        <div
          role="menu"
          data-testid="demo-menu"
          className="absolute left-0 top-full mt-2 w-64 max-w-[80vw] bg-raised border border-line rounded-lg overflow-hidden z-[60] shadow-pop"
        >
          {ITEMS.map((it) => (
            <button
              key={it.id}
              type="button"
              role="menuitem"
              title={`Open ${it.label}`}
              onClick={() => pick(it.id)}
              className={`w-full text-left px-3 min-h-[44px] flex flex-col justify-center text-xs hover:bg-hover ${it.id === current ? 'text-ink font-semibold bg-raised' : 'text-muted'}`}
            >
              <span>{it.label}</span>
              {isPhone && it.id !== 'face' && <span className="text-[11px] font-normal text-subtle">Best on a desktop</span>}
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            title="See all demos"
            onClick={() => pick('home')}
            className="w-full text-left px-3 min-h-[44px] flex items-center gap-2 text-xs text-muted hover:bg-hover border-t border-line"
          >
            <LayoutGrid size={13} /> All demos
          </button>
          <div className="px-3 py-1.5 font-mono text-[11px] text-subtle border-t border-line" title="Build stamp (commit-derived)">
            {__BUILD_STAMP__}
          </div>
        </div>
      )}
    </div>
  );
};

export default DemoSwitcher;
