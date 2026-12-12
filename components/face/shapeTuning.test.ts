/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, it, expect } from 'vitest';
import {
  remap, curveExponent, readShape, rawShapes, tuneShapes, defaultProfile, parseProfile, parseTuningStore,
  profileToJson, uniqueName, captureNeutral, captureMax, setParam, setLinked, resetShape, tuneParams,
  SHAPE_IDS, ShapeValues, MIN_SPAN, NEUTRAL_MARGIN, TUNING_FILE_KIND,
} from './shapeTuning';

const values = (fill: Partial<Record<keyof ShapeValues, [number, number]>> = {}): ShapeValues => {
  const v = {} as ShapeValues;
  for (const id of SHAPE_IDS) v[id] = fill[id] ?? [0, 0];
  return v;
};

describe('remap', () => {
  const p = { floor: 0.2, ceiling: 0.6, strength: 1, curve: 0 };
  it('ignores scores at or below the floor', () => {
    expect(remap(0, p)).toBe(0);
    expect(remap(0.2, p)).toBe(0);
  });
  it('reaches strength at the ceiling and holds there', () => {
    expect(remap(0.6, p)).toBeCloseTo(1, 6);
    expect(remap(0.95, p)).toBeCloseTo(1, 6);
    expect(remap(0.95, { ...p, strength: 1.5 })).toBeCloseTo(1.5, 6);
  });
  it('is linear in between at curve 0', () => {
    expect(remap(0.4, p)).toBeCloseTo(0.5, 6);
  });
  it('curve bends the middle: quick start is higher, soft start lower', () => {
    expect(remap(0.4, { ...p, curve: 1 })).toBeGreaterThan(0.5);
    expect(remap(0.4, { ...p, curve: -1 })).toBeLessThan(0.5);
    expect(curveExponent(0)).toBe(1);
  });
  it('strength 0 means the shape adds nothing', () => {
    expect(remap(0.9, { ...p, strength: 0 })).toBe(0);
  });
});

describe('readShape', () => {
  it('reads smile, frown and blink per side', () => {
    const bs = { mouthSmileLeft: 0.7, mouthSmileRight: 0.3, mouthFrownLeft: 0.2, eyeBlinkRight: 0.9 };
    expect(readShape(bs, 'smile', 'Left')).toBe(0.7);
    expect(readShape(bs, 'smile', 'Right')).toBe(0.3);
    expect(readShape(bs, 'frown', 'Left')).toBe(0.2);
    expect(readShape(bs, 'blink', 'Right')).toBe(0.9);
    expect(readShape(bs, 'jaw', 'Left')).toBeUndefined();
  });
  it('mixes inner and outer brow raise for brow up', () => {
    expect(readShape({ browInnerUp: 0.4, browOuterUpLeft: 0.8 }, 'browUp', 'Left')).toBeCloseTo(0.6, 6);
  });
  it('rawShapes fills missing shapes with 0', () => {
    const r = rawShapes({ jawOpen: 0.5 }, ['Left', 'Right']);
    expect(r.jaw).toEqual([0.5, 0.5]);
    expect(r.smile).toEqual([0, 0]);
  });
});

describe('defaultProfile', () => {
  it('passes jaw, brows and blink straight through with the old boosts as strength', () => {
    const p = defaultProfile('A', { browBoost: 0.6, jawBoost: 0.8, blinkBoost: 0.4 });
    expect(remap(0.37, tuneParams(p.shapes.jaw, 0))).toBeCloseTo(0.37 * 0.8, 6);
    expect(p.shapes.browUp.strength).toBeCloseTo(0.6, 6);
    expect(p.shapes.browDown.strength).toBeCloseTo(0.6, 6);
    expect(p.shapes.blink.strength).toBeCloseTo(0.7, 6);
  });
  it('gives smile a floor so a resting mouth does not grin', () => {
    const t = tuneShapes(values({ smile: [0.05, 0.05] }), defaultProfile());
    expect(t.smile).toEqual([0, 0]);
  });
});

describe('profiles in storage and files', () => {
  it('round-trips through the export JSON', () => {
    const p = setParam(defaultProfile('Gray'), 'smile', 0, 'strength', 1.4);
    const j = JSON.parse(profileToJson(p));
    expect(j.kind).toBe(TUNING_FILE_KIND);
    expect(parseProfile(j)).toEqual(p);
  });
  it('rejects junk and clamps bad numbers', () => {
    expect(parseProfile(null)).toBeNull();
    expect(parseProfile({ name: 'x' })).toBeNull();
    const p = parseProfile({ name: 'x', shapes: { smile: { floor: -3, ceiling: 9, strength: 50, curve: 'q' } } })!;
    expect(p.shapes.smile.floor).toBe(0);
    expect(p.shapes.smile.ceiling).toBe(1);
    expect(p.shapes.smile.strength).toBe(2);
    expect(p.shapes.smile.curve).toBe(0);
    expect(p.shapes.jaw).toEqual(defaultProfile('x').shapes.jaw);
  });
  it('keeps the floor below the ceiling', () => {
    const p = parseProfile({ shapes: { jaw: { floor: 0.8, ceiling: 0.3 } } })!;
    expect(p.shapes.jaw.ceiling).toBeGreaterThanOrEqual(p.shapes.jaw.floor + MIN_SPAN - 1e-9);
  });
  it('a corrupt or empty store starts with the seed profile', () => {
    const seed = () => defaultProfile('Seed');
    expect(parseTuningStore(null, seed)).toEqual({ active: 'Seed', profiles: [seed()] });
    expect(parseTuningStore('{oops', seed).active).toBe('Seed');
  });
  it('an unknown active name falls back to the first profile', () => {
    const raw = JSON.stringify({ active: 'Gone', profiles: [defaultProfile('A'), defaultProfile('B')] });
    expect(parseTuningStore(raw, () => defaultProfile()).active).toBe('A');
  });
  it('uniqueName counts up', () => {
    expect(uniqueName('Gray', [])).toBe('Gray');
    expect(uniqueName('Gray', ['Gray', 'Gray 2'])).toBe('Gray 3');
    expect(uniqueName('  ', [])).toBe('Performer');
  });
});

describe('captures', () => {
  it('capture neutral puts every floor just above the resting face', () => {
    const rest = [values({ smile: [0.12, 0.2], blink: [0.05, 0.08] }), values({ smile: [0.15, 0.1] })];
    const p = captureNeutral(defaultProfile(), rest);
    expect(p.shapes.smile.floor).toBeCloseTo(0.2 + NEUTRAL_MARGIN, 6); // linked: the higher side
    expect(p.shapes.blink.floor).toBeCloseTo(0.08 + NEUTRAL_MARGIN, 6);
    expect(tuneShapes(rest[0], p).smile).toEqual([0, 0]);
  });
  it('capture neutral keeps sides apart when unlinked', () => {
    const base = setLinked(defaultProfile(), 'smile', false);
    const p = captureNeutral(base, [values({ smile: [0.1, 0.3] })]);
    expect(p.shapes.smile.floor).toBeCloseTo(0.12, 6);
    expect(p.shapes.smile.second.floor).toBeCloseTo(0.32, 6);
  });
  it('capture max makes the biggest pull read as full strength', () => {
    const { profile, ok } = captureMax(defaultProfile(), [values({ smile: [0.5, 0.55] }), values({ smile: [0.6, 0.4] })], 'smile');
    expect(ok).toBe(true);
    expect(profile.shapes.smile.ceiling).toBeCloseTo(0.6, 6);
    expect(tuneShapes(values({ smile: [0.6, 0.6] }), profile).smile[0]).toBeCloseTo(1, 6);
  });
  it('capture max fails when the shape barely cleared the floor', () => {
    const p = defaultProfile();
    const res = captureMax(p, [values({ smile: [0.12, 0.12] })], 'smile');
    expect(res.ok).toBe(false);
    expect(res.profile).toBe(p);
  });
});

describe('editing', () => {
  it('a linked edit changes both sides', () => {
    const p = setParam(defaultProfile(), 'smile', 1, 'strength', 1.5);
    expect(p.shapes.smile.strength).toBe(1.5);
    expect(p.shapes.smile.second.strength).toBe(1.5);
  });
  it('an unlinked edit changes one side', () => {
    const p = setParam(setLinked(defaultProfile(), 'smile', false), 'smile', 1, 'strength', 1.5);
    expect(p.shapes.smile.strength).toBe(1);
    expect(p.shapes.smile.second.strength).toBe(1.5);
  });
  it('raising the floor past the ceiling pushes the ceiling up', () => {
    const p = setParam(defaultProfile(), 'smile', 0, 'floor', 0.9);
    expect(p.shapes.smile.ceiling).toBeGreaterThanOrEqual(0.9 + MIN_SPAN - 1e-9);
  });
  it('reset puts one shape back and leaves the rest', () => {
    const edited = setParam(setParam(defaultProfile(), 'smile', 0, 'curve', 0.7), 'jaw', 0, 'strength', 0.2);
    const r = resetShape(edited, 'smile');
    expect(r.shapes.smile).toEqual(defaultProfile().shapes.smile);
    expect(r.shapes.jaw.strength).toBe(0.2);
  });
});
