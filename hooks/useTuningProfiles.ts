/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Face shape tuning profiles, one per performer, remembered per browser
 * (localStorage, wrapped in try/catch like facePrefs). Logic is in components/face/shapeTuning.ts.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  TuningProfile, TuningStore, BoostSeed, defaultProfile, parseTuningStore, parseProfile, uniqueName,
  TUNING_STORAGE_KEY, TUNING_FILE_KIND,
} from '../components/face/shapeTuning';

export interface TuningProfiles {
  profile: TuningProfile;
  names: string[];
  /** Replace the active profile (an edit, a capture, a reset). */
  update: (next: TuningProfile) => void;
  select: (name: string) => void;
  /** New profile from the defaults, made active. */
  create: () => void;
  /** Rename the active profile (made unique among the others). */
  rename: (name: string) => void;
  /** Delete the active profile (the last one is reset instead). */
  remove: () => void;
  /** Add a profile from exported JSON and make it active; returns an error message or null. */
  importJson: (text: string) => string | null;
}

export function useTuningProfiles(seed: BoostSeed): TuningProfiles {
  const [store, setStore] = useState<TuningStore>(() => {
    let raw: string | null = null;
    try { raw = localStorage.getItem(TUNING_STORAGE_KEY); } catch {}
    return parseTuningStore(raw, () => defaultProfile('Default', seed));
  });

  useEffect(() => {
    try { localStorage.setItem(TUNING_STORAGE_KEY, JSON.stringify(store)); } catch {}
  }, [store]);

  const profile = store.profiles.find((p) => p.name === store.active) ?? store.profiles[0];
  const names = useMemo(() => store.profiles.map((p) => p.name), [store.profiles]);

  const update = useCallback((next: TuningProfile) => {
    setStore((s) => ({ ...s, profiles: s.profiles.map((p) => (p.name === s.active ? { ...next, name: s.active } : p)) }));
  }, []);

  const select = useCallback((name: string) => {
    setStore((s) => (s.profiles.some((p) => p.name === name) ? { ...s, active: name } : s));
  }, []);

  const create = useCallback(() => {
    setStore((s) => {
      const name = uniqueName('Performer', s.profiles.map((p) => p.name));
      return { active: name, profiles: [...s.profiles, defaultProfile(name, seed)] };
    });
  }, [seed]);

  const rename = useCallback((wanted: string) => {
    setStore((s) => {
      const others = s.profiles.filter((p) => p.name !== s.active).map((p) => p.name);
      const got = uniqueName(wanted, others);
      return { active: got, profiles: s.profiles.map((p) => (p.name === s.active ? { ...p, name: got } : p)) };
    });
  }, []);

  const remove = useCallback(() => {
    setStore((s) => {
      if (s.profiles.length <= 1) return { active: s.active, profiles: [defaultProfile(s.active, seed)] };
      const rest = s.profiles.filter((p) => p.name !== s.active);
      return { active: rest[0].name, profiles: rest };
    });
  }, [seed]);

  const importJson = useCallback((text: string): string | null => {
    let j: unknown;
    try { j = JSON.parse(text); } catch { return 'That file is not JSON.'; }
    const kind = (j as { kind?: unknown })?.kind;
    if (kind !== undefined && kind !== TUNING_FILE_KIND) return 'That file is not a face tuning profile.';
    const p = parseProfile(j);
    if (!p) return 'That file is not a face tuning profile.';
    setStore((s) => {
      const name = uniqueName(p.name, s.profiles.map((q) => q.name));
      return { active: name, profiles: [...s.profiles, { ...p, name }] };
    });
    return null;
  }, []);

  return { profile, names, update, select, create, rename, remove, importJson };
}
