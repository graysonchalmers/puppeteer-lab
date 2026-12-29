/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * App mark, name and version. The version opens the About popover (House.tsx).
 */
import React from 'react';

const VERSION = /^v[\d.]+/.exec(__BUILD_STAMP__)?.[0] ?? 'dev';

const Brand: React.FC<{ compact?: boolean }> = ({ compact }) => (
  <div className="flex items-center gap-2 pointer-events-auto">
    <img src="/mark-24.svg" width={24} height={24} alt="" aria-hidden="true" className="shrink-0" style={{ imageRendering: 'pixelated' }} />
    <span className="text-sm font-semibold text-ink whitespace-nowrap">{compact ? 'Puppet' : 'Puppeteer Lab·g'}</span>
    <button
      type="button"
      data-about
      title="About Puppeteer Lab·g"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        window.dispatchEvent(new CustomEvent('house-about', { detail: { left: r.left, top: r.bottom + 8 } }));
      }}
      className={`${compact ? 'min-w-[44px] min-h-[44px]' : 'px-1 h-6 max-md:min-w-[44px] max-md:h-11'} rounded font-mono text-[11px] text-subtle hover:text-ink`}
    >
      {VERSION}
    </button>
  </div>
);

export default Brand;
