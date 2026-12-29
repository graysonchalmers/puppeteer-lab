/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * What every page shares: tooltips (they show each control's title), the About popover and the
 * shortcuts sheet (?).
 */
import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

/** The browser's own tooltip is slow and unstyled, so the title steps aside while ours shows and comes back after. */
let shown: HTMLElement | null = null;
let named = false;
function take(el: HTMLElement): string {
  const title = el.getAttribute('title') ?? '';
  shown = el;
  named = !el.getAttribute('aria-label') && !el.textContent?.trim();
  if (named) el.setAttribute('aria-label', title);
  el.removeAttribute('title');
  return title;
}
function giveBack(title: string): void {
  if (!shown) return;
  if (!shown.hasAttribute('title')) shown.setAttribute('title', title);
  if (named) shown.removeAttribute('aria-label');
  shown = null;
}

function installTips(tip: HTMLElement): () => void {
  let timer = 0;
  let swallow = false;
  const target = (e: Event) => (e.target as Element | null)?.closest?.('[title]') as HTMLElement | null;
  const show = (el: HTMLElement) => {
    giveBack(tip.textContent ?? '');
    tip.textContent = take(el);
    tip.classList.add('on');
    const r = el.getBoundingClientRect();
    const below = r.bottom + 6 + tip.offsetHeight < innerHeight - 4;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.left + r.width / 2 - tip.offsetWidth / 2))}px`;
    tip.style.top = `${below ? r.bottom + 6 : r.top - 6 - tip.offsetHeight}px`;
  };
  const hide = () => { clearTimeout(timer); tip.classList.remove('on'); giveBack(tip.textContent ?? ''); };
  const later = (el: HTMLElement | null, ms: number, after?: () => void) => {
    clearTimeout(timer);
    if (el) timer = window.setTimeout(() => { show(el); after?.(); }, ms);
  };
  const over = (e: PointerEvent) => { if (e.pointerType !== 'mouse' || shown?.contains(e.target as Node)) return; hide(); later(target(e), 350); };
  const down = (e: PointerEvent) => { hide(); if (e.pointerType === 'touch' || e.pointerType === 'pen') later(target(e), 500, () => { swallow = true; }); };
  const up = () => { clearTimeout(timer); };
  const click = (e: MouseEvent) => { if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); setTimeout(hide, 1500); } };
  const focus = (e: FocusEvent) => { if ((e.target as Element).matches?.(':focus-visible')) later(target(e), 350); };
  document.addEventListener('pointerover', over);
  document.addEventListener('pointerdown', down);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', hide);
  document.addEventListener('click', click, true);
  document.addEventListener('focusin', focus);
  document.addEventListener('focusout', hide);
  return () => {
    hide();
    document.removeEventListener('pointerover', over);
    document.removeEventListener('pointerdown', down);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', hide);
    document.removeEventListener('click', click, true);
    document.removeEventListener('focusin', focus);
    document.removeEventListener('focusout', hide);
  };
}

const House: React.FC = () => {
  const tip = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const about = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => installTips(tip.current!), []);
  useEffect(() => {
    const open = (e: Event) => setAt((v) => (v ? null : (e as CustomEvent).detail));
    const down = (e: PointerEvent) => { if (!about.current?.contains(e.target as Node) && !(e.target as Element).closest?.('[data-about]')) setAt(null); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAt(null);
      if (e.key !== '?' || (e.target as Element).matches?.('input:not([type=range]):not([type=checkbox]),select')) return;
      e.preventDefault();
      sheet.current?.open ? sheet.current.close() : sheet.current?.showModal();
    };
    window.addEventListener('house-about', open);
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('house-about', open);
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, []);

  return (
    <>
      {at && (
        <div ref={about} role="dialog" aria-label="About" className="fixed z-[70] w-80 max-w-[calc(100vw-24px)] p-4 bg-raised border border-strong rounded-xl shadow-pop text-[13px]" style={{ left: Math.max(12, Math.min(innerWidth - 332, at.left)), top: at.top }}>
          <b className="font-semibold text-ink">Puppeteer Lab·g</b>
          <p className="mt-1 text-muted">Your face and hands drive a puppet, right in the browser.</p>
          <p className="mt-2 font-mono text-[11px] text-subtle">{__BUILD_STAMP__}</p>
          <p className="mt-2 flex gap-4">
            <a className="underline underline-offset-2 text-ink" href="https://github.com/graysonchalmers/puppeteer-lab/blob/main/CHANGELOG.md" target="_blank" rel="noopener" title="Open the list of changes">What changed</a>
            <button type="button" className="underline underline-offset-2 text-ink" title="Shortcuts · ?" onClick={() => { setAt(null); sheet.current?.showModal(); }}>Shortcuts</button>
          </p>
        </div>
      )}
      <dialog ref={sheet} aria-label="Shortcuts" onClick={(e) => { if (e.target === sheet.current) sheet.current?.close(); }}>
        <h2>Shortcuts<button type="button" aria-label="Close" title="Close · Esc" className="w-11 h-11 md:w-8 md:h-8 flex items-center justify-center rounded-md text-muted hover:text-ink hover:bg-hover" onClick={() => sheet.current?.close()}><X size={16} strokeWidth={1.5} /></button></h2>
        <dl>
          <dt>Drag</dt><dd>Turn the view when Orbit is on</dd>
          <dt><kbd>Esc</kbd></dt><dd>Close a menu</dd>
          <dt>Any key</dt><dd>Resume after the idle pause</dd>
          <dt><kbd>?</kbd></dt><dd>Shortcuts</dd>
        </dl>
      </dialog>
      <div id="tip" ref={tip} role="tooltip" />
    </>
  );
};

export default House;
