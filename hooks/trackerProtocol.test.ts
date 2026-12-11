import { describe, it, expect } from 'vitest';
import { shouldUseWorker } from './trackerProtocol';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const IOS_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
const full = { hasWorker: true, hasOffscreenCanvas: true, hasCreateImageBitmap: true };

describe('shouldUseWorker', () => {
  it('uses the worker on Chromium and Firefox when capable', () => {
    expect(shouldUseWorker({ search: '', userAgent: CHROME, ...full })).toBe(true);
    expect(shouldUseWorker({ search: '', userAgent: FIREFOX, ...full })).toBe(true);
  });
  it('stays on the main thread on WebKit (Safari, every iOS browser)', () => {
    expect(shouldUseWorker({ search: '', userAgent: SAFARI, ...full })).toBe(false);
    expect(shouldUseWorker({ search: '', userAgent: IOS_CHROME, ...full })).toBe(false);
  });
  it('stays on the main thread when a capability is missing', () => {
    expect(shouldUseWorker({ search: '', userAgent: CHROME, ...full, hasOffscreenCanvas: false })).toBe(false);
    expect(shouldUseWorker({ search: '', userAgent: CHROME, ...full, hasCreateImageBitmap: false })).toBe(false);
    expect(shouldUseWorker({ search: '', userAgent: CHROME, ...full, hasWorker: false })).toBe(false);
  });
  it('?worker=0 forces the main thread; ?worker=1 forces the worker only when capable', () => {
    expect(shouldUseWorker({ search: '?worker=0', userAgent: CHROME, ...full })).toBe(false);
    expect(shouldUseWorker({ search: '?debug&worker=1', userAgent: SAFARI, ...full })).toBe(true);
    expect(shouldUseWorker({ search: '?worker=1', userAgent: CHROME, ...full, hasWorker: false })).toBe(false);
  });
});
