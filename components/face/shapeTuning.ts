/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Face shape tuning: each tracked shape (smile, jaw open, brow up...) goes
 * through floor -> ceiling -> curve -> strength before it drives the puppet,
 * so a performer can hand-tune how their own face reads. Profiles are saved
 * per performer. Pure: storage lives in hooks/useTuningProfiles.ts.
 *
 * Strength is the push ON TOP of the tracked face points: the puppet mesh is
 * the landmarks themselves, so strength 0 means "raw tracking only" (the old
 * Boost sliders at 0) and 1 matches the old Boost default.
 */

export type ShapeId = 'smile' | 'frown' | 'jaw' | 'browUp' | 'browDown' | 'blink';
export type BlendSide = 'Left' | 'Right';
/** Values per puppet side: index 0 is the LEFT_EYEBROW / landmark 61 side. */
export type Pair = [number, number];
export type ShapeValues = Record<ShapeId, Pair>;

export interface TuneParams {
  /** Raw scores at or below this read as 0. */
  floor: number;
  /** Raw score that reads as full (1 before strength). */
  ceiling: number;
  /** 0..2 multiplier on the result. */
  strength: number;
  /** -1 soft start .. 0 linear .. 1 quick start. */
  curve: number;
}

export interface ShapeTune extends TuneParams {
  /** Both sides share these params. When false, side index 1 uses `second`. */
  linked: boolean;
  second: TuneParams;
}

export interface TuningProfile {
  name: string;
  shapes: Record<ShapeId, ShapeTune>;
}

export interface ShapeMeta {
  id: ShapeId;
  label: string;
  /** The MediaPipe blendshapes it reads. */
  source: string;
  paired: boolean;
  /** Not driven by the puppet before tuning existed. */
  isNew: boolean;
  tip: string;
}

export const SHAPES: readonly ShapeMeta[] = [
  { id: 'smile', label: 'Smile', source: 'mouthSmileLeft / Right', paired: true, isNew: true,
    tip: 'Lifts the puppet\'s mouth corners up and out when you smile.' },
  { id: 'frown', label: 'Frown', source: 'mouthFrownLeft / Right', paired: true, isNew: true,
    tip: 'Pulls the puppet\'s mouth corners down when you frown.' },
  { id: 'jaw', label: 'Jaw open', source: 'jawOpen', paired: false, isNew: false,
    tip: 'Drops the lower lip and chin and parts the teeth when you open your mouth.' },
  { id: 'browUp', label: 'Brow up', source: 'browInnerUp + browOuterUpLeft / Right', paired: true, isNew: false,
    tip: 'Raises the puppet\'s brows and forehead when you raise yours.' },
  { id: 'browDown', label: 'Brow down', source: 'browDownLeft / Right', paired: true, isNew: false,
    tip: 'Lowers the puppet\'s brows when you scowl.' },
  { id: 'blink', label: 'Blink', source: 'eyeBlinkLeft / Right', paired: true, isNew: false,
    tip: 'Closes the puppet\'s lids. Past about half closed they snap shut.' },
];

export const SHAPE_IDS: readonly ShapeId[] = SHAPES.map((s) => s.id);

export const PARAM_RANGE: Record<keyof TuneParams, [number, number]> = {
  floor: [0, 1], ceiling: [0, 1], strength: [0, 2], curve: [-1, 1],
};
/** Ceiling always sits at least this far above the floor. */
export const MIN_SPAN = 0.05;
/** Capture neutral sets each floor this far above the highest resting score. */
export const NEUTRAL_MARGIN = 0.02;
/** Capture neutral keeps the ceiling at least this far above the new floor. */
export const NEUTRAL_HEADROOM = 0.1;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number) => Math.round(v * 1000) / 1000;

/** Curve -1..1 to the exponent on the normalized score: -1 -> ~3 (soft), 0 -> 1, 1 -> ~0.33 (quick). */
export const curveExponent = (curve: number) => 2 ** (-clamp(curve, -1, 1) * 1.6);

/** raw 0..1 -> tuned 0..strength. */
export function remap(raw: number, p: TuneParams): number {
  if (!Number.isFinite(raw)) return 0;
  const span = Math.max(1e-3, p.ceiling - p.floor);
  const v = clamp((raw - p.floor) / span, 0, 1);
  return p.strength * v ** curveExponent(p.curve);
}

export function tuneParams(t: ShapeTune, side: 0 | 1): TuneParams {
  return side === 1 && !t.linked ? t.second : t;
}

/** The raw score of one shape on one blendshape side; undefined when the tracker did not send it. */
export function readShape(bs: Record<string, number> | undefined, id: ShapeId, side: BlendSide): number | undefined {
  if (!bs) return undefined;
  switch (id) {
    case 'smile': return bs[`mouthSmile${side}`];
    case 'frown': return bs[`mouthFrown${side}`];
    case 'jaw': return bs.jawOpen;
    case 'browUp': {
      const inner = bs.browInnerUp, outer = bs[`browOuterUp${side}`];
      if (inner === undefined && outer === undefined) return undefined;
      return 0.5 * (inner ?? 0) + 0.5 * (outer ?? 0);
    }
    case 'browDown': return bs[`browDown${side}`];
    case 'blink': return bs[`eyeBlink${side}`];
  }
}

/** Every shape's raw score per puppet side (missing scores read 0). `sides` maps puppet side -> blendshape side. */
export function rawShapes(bs: Record<string, number> | undefined, sides: readonly [BlendSide, BlendSide]): ShapeValues {
  const out = {} as ShapeValues;
  for (const id of SHAPE_IDS) out[id] = [readShape(bs, id, sides[0]) ?? 0, readShape(bs, id, sides[1]) ?? 0];
  return out;
}

export function tuneShapes(raw: ShapeValues, profile: TuningProfile): ShapeValues {
  const out = {} as ShapeValues;
  for (const id of SHAPE_IDS) {
    const t = profile.shapes[id];
    out[id] = [remap(raw[id][0], tuneParams(t, 0)), remap(raw[id][1], tuneParams(t, 1))];
  }
  return out;
}

const shapeTune = (p: TuneParams): ShapeTune => ({ ...p, linked: true, second: { ...p } });

export interface BoostSeed { browBoost: number; jawBoost: number; blinkBoost: number }

/**
 * A fresh profile. Jaw, brows and blink start as pass-through (floor 0, ceiling 1, linear)
 * with strength taken from the old Boost sliders, so the puppet moves exactly as before
 * (blink: the renderer now runs at Blink Boost 1, gain 2, so strength = (1 + old) / 2).
 */
export function defaultProfile(name = 'Default', seed: BoostSeed = { browBoost: 1, jawBoost: 1, blinkBoost: 1 }): TuningProfile {
  const pass = (strength: number): TuneParams => ({ floor: 0, ceiling: 1, strength: round(clamp(strength, 0, 2)), curve: 0 });
  return {
    name,
    shapes: {
      smile: shapeTune({ floor: 0.1, ceiling: 0.8, strength: 1, curve: 0 }),
      frown: shapeTune({ floor: 0.1, ceiling: 0.7, strength: 1, curve: 0 }),
      jaw: shapeTune(pass(seed.jawBoost)),
      browUp: shapeTune(pass(seed.browBoost)),
      browDown: shapeTune(pass(seed.browBoost)),
      blink: shapeTune(pass((1 + seed.blinkBoost) / 2)),
    },
  };
}

/** Clamps every param into range and keeps ceiling >= floor + MIN_SPAN (moving the ceiling first). */
export function cleanParams(p: Partial<TuneParams> | undefined, fallback: TuneParams): TuneParams {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const out: TuneParams = {
    floor: clamp(num(p?.floor, fallback.floor), 0, 1 - MIN_SPAN),
    ceiling: clamp(num(p?.ceiling, fallback.ceiling), 0, 1),
    strength: clamp(num(p?.strength, fallback.strength), ...PARAM_RANGE.strength),
    curve: clamp(num(p?.curve, fallback.curve), ...PARAM_RANGE.curve),
  };
  if (out.ceiling < out.floor + MIN_SPAN) out.ceiling = round(out.floor + MIN_SPAN);
  return out;
}

/** A profile from untrusted JSON (storage or an imported file); null if it is not one. Missing shapes get defaults. */
export function parseProfile(j: unknown, fallbackName = 'Imported'): TuningProfile | null {
  if (!j || typeof j !== 'object') return null;
  const o = j as { name?: unknown; shapes?: unknown };
  if (!o.shapes || typeof o.shapes !== 'object') return null;
  const name = typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 40) : fallbackName;
  const def = defaultProfile(name);
  const src = o.shapes as Record<string, any>;
  const shapes = {} as Record<ShapeId, ShapeTune>;
  for (const id of SHAPE_IDS) {
    const s = src[id];
    const first = cleanParams(s, def.shapes[id]);
    shapes[id] = { ...first, linked: s?.linked !== false, second: cleanParams(s?.second, first) };
  }
  return { name, shapes };
}

export const TUNING_STORAGE_KEY = 'puppeteerlab.tuning';
export const TUNING_FILE_KIND = 'puppeteer-lab/face-tuning';

export interface TuningStore { active: string; profiles: TuningProfile[] }

export function parseTuningStore(raw: string | null, seed: () => TuningProfile): TuningStore {
  let profiles: TuningProfile[] = [];
  let active = '';
  try {
    const j = raw ? JSON.parse(raw) : null;
    if (Array.isArray(j?.profiles)) {
      for (const p of j.profiles) {
        const ok = parseProfile(p);
        if (ok && !profiles.some((q) => q.name === ok.name)) profiles.push(ok);
      }
    }
    if (typeof j?.active === 'string') active = j.active;
  } catch { /* corrupt: start over */ }
  if (profiles.length === 0) profiles = [seed()];
  if (!profiles.some((p) => p.name === active)) active = profiles[0].name;
  return { active, profiles };
}

/** The JSON a profile is exported as (and stored as). */
export function profileToJson(p: TuningProfile): string {
  return JSON.stringify({ kind: TUNING_FILE_KIND, version: 1, name: p.name, shapes: p.shapes }, null, 2);
}

/** A name not already in `taken`: "Base", "Base 2", "Base 3"... */
export function uniqueName(base: string, taken: readonly string[]): string {
  const b = base.trim().slice(0, 40) || 'Performer';
  if (!taken.includes(b)) return b;
  for (let i = 2; ; i++) if (!taken.includes(`${b} ${i}`)) return `${b} ${i}`;
}

const sideMax = (samples: readonly ShapeValues[], id: ShapeId, side: 0 | 1) =>
  samples.reduce((m, s) => Math.max(m, s[id][side]), 0);

/**
 * Capture neutral: from a second of the performer's resting face, each floor goes just above
 * the highest score seen (so idle jitter never moves the puppet), and the ceiling keeps headroom.
 * Linked shapes use the higher of the two sides. No samples: unchanged.
 */
export function captureNeutral(profile: TuningProfile, samples: readonly ShapeValues[]): TuningProfile {
  if (samples.length === 0) return profile;
  const shapes = { ...profile.shapes };
  for (const id of SHAPE_IDS) {
    const t = shapes[id];
    const fix = (p: TuneParams, rest: number): TuneParams => {
      const floor = round(clamp(rest + NEUTRAL_MARGIN, 0, 0.9));
      return { ...p, floor, ceiling: round(Math.max(p.ceiling, Math.min(1, floor + NEUTRAL_HEADROOM))) };
    };
    const a = sideMax(samples, id, 0), b = sideMax(samples, id, 1);
    shapes[id] = t.linked
      ? { ...t, ...fix(t, Math.max(a, b)), second: fix(t.second, Math.max(a, b)) }
      : { ...t, ...fix(t, a), second: fix(t.second, b) };
  }
  return { ...profile, shapes };
}

/**
 * Capture max for one shape: its ceiling becomes the highest score seen, so the performer's
 * biggest version reads as full. Fails (ok false, profile unchanged) when that is not at least
 * MIN_SPAN above the floor, i.e. the performer did not pull the shape.
 */
export function captureMax(profile: TuningProfile, samples: readonly ShapeValues[], id: ShapeId): { profile: TuningProfile; ok: boolean } {
  const t = profile.shapes[id];
  const a = sideMax(samples, id, 0), b = sideMax(samples, id, 1);
  const top0 = t.linked ? Math.max(a, b) : a;
  const ok0 = top0 >= t.floor + MIN_SPAN;
  const ok1 = t.linked || b >= t.second.floor + MIN_SPAN;
  if (samples.length === 0 || !ok0 || !ok1) return { profile, ok: false };
  const next: ShapeTune = { ...t, ceiling: round(Math.min(1, top0)) };
  next.second = t.linked ? { ...t.second, ceiling: next.ceiling } : { ...t.second, ceiling: round(Math.min(1, b)) };
  return { profile: { ...profile, shapes: { ...profile.shapes, [id]: next } }, ok: true };
}

/** Sets one param on one side (both when linked), keeping the floor/ceiling gap. */
export function setParam(profile: TuningProfile, id: ShapeId, side: 0 | 1, key: keyof TuneParams, value: number): TuningProfile {
  const t = profile.shapes[id];
  const apply = (p: TuneParams): TuneParams => {
    const n = { ...p, [key]: value };
    if (key === 'floor' && n.ceiling < n.floor + MIN_SPAN) n.ceiling = Math.min(1, n.floor + MIN_SPAN);
    if (key === 'ceiling' && n.floor > n.ceiling - MIN_SPAN) n.floor = Math.max(0, n.ceiling - MIN_SPAN);
    return cleanParams(n, p);
  };
  let next: ShapeTune;
  if (t.linked) { const p = apply(t); next = { ...t, ...p, second: { ...p } }; }
  else if (side === 0) next = { ...t, ...apply(t) };
  else next = { ...t, second: apply(t.second) };
  return { ...profile, shapes: { ...profile.shapes, [id]: next } };
}

/** Linking copies side 0's params onto side 1; unlinking starts side 1 as a copy. */
export function setLinked(profile: TuningProfile, id: ShapeId, linked: boolean): TuningProfile {
  const t = profile.shapes[id];
  const first: TuneParams = { floor: t.floor, ceiling: t.ceiling, strength: t.strength, curve: t.curve };
  return { ...profile, shapes: { ...profile.shapes, [id]: { ...t, linked, second: linked ? first : { ...t.second } } } };
}

export function resetShape(profile: TuningProfile, id: ShapeId, seed?: BoostSeed): TuningProfile {
  return { ...profile, shapes: { ...profile.shapes, [id]: defaultProfile(profile.name, seed).shapes[id] } };
}
