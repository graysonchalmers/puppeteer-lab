import { describe, it, expect } from 'vitest';
import { findFrameIndex, loopAround, wrapPlayback } from './useRecorder';

const frames = [{ timestamp: 16 }, { timestamp: 32 }, { timestamp: 50 }, { timestamp: 66 }];

describe('findFrameIndex', () => {
  it('before first returns 0', () => expect(findFrameIndex(frames, 0)).toBe(0));
  it('exact match returns that index', () => expect(findFrameIndex(frames, 50)).toBe(2));
  it('between returns the last frame at or before t', () => expect(findFrameIndex(frames, 40)).toBe(1));
  it('after last returns last index', () => expect(findFrameIndex(frames, 999)).toBe(3));
  it('empty returns 0', () => expect(findFrameIndex([], 10)).toBe(0));
});

describe('loopAround', () => {
  it('centres a window on the playhead', () => expect(loopAround(5000, 10000, 2000)).toEqual({ startMs: 4000, endMs: 6000 }));
  it('stays inside the start of the take', () => expect(loopAround(300, 10000, 2000)).toEqual({ startMs: 0, endMs: 2000 }));
  it('stays inside the end of the take', () => expect(loopAround(9900, 10000, 2000)).toEqual({ startMs: 8000, endMs: 10000 }));
  it('a take shorter than the window loops all of it', () => expect(loopAround(500, 1200, 2000)).toEqual({ startMs: 0, endMs: 1200 }));
});

describe('wrapPlayback', () => {
  it('loops the whole take without a window', () => {
    expect(wrapPlayback(500, 1000, null)).toEqual({ t: 500, wrapped: false });
    expect(wrapPlayback(1001, 1000, null)).toEqual({ t: 0, wrapped: true });
  });
  it('stays inside a window and jumps back to its start', () => {
    const r = { startMs: 400, endMs: 900 };
    expect(wrapPlayback(600, 2000, r)).toEqual({ t: 600, wrapped: false });
    expect(wrapPlayback(950, 2000, r)).toEqual({ t: 400, wrapped: true });
    expect(wrapPlayback(100, 2000, r)).toEqual({ t: 400, wrapped: true });
  });
});
