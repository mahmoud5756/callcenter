import { useEffect, useSyncExternalStore } from 'react';
import type { ProblemSource } from '../types';
import { supabase } from './supabase';
import { CALL_CENTER_PROBLEM_OPTIONS, RESTAURANT_PROBLEM_OPTIONS } from './problemLabels';

/**
 * Admin-managed list of complaint / problem types shown to the team when logging a problem
 * (call modal + inbound complaint). Built-in types keep their id forever (reports and old tickets
 * depend on it): the admin can rename or hide them. New types the admin adds get a `custom_` id.
 */
export interface ProblemOption {
  id: string;
  label: string;
  active: boolean;
}
export type ProblemCatalog = Record<ProblemSource, ProblemOption[]>;

const LS_KEY = 'problem_types_v1';
const CONFIG_KEY = 'problem_types';

// computed lazily: problemLabels imports this module too
const defaultsFor = (source: ProblemSource): ProblemOption[] =>
  (source === 'call_center' ? CALL_CENTER_PROBLEM_OPTIONS : RESTAURANT_PROBLEM_OPTIONS).map((o) => ({ ...o, active: true }));

export const defaultProblemCatalog = (): ProblemCatalog => ({
  call_center: defaultsFor('call_center'),
  restaurant: defaultsFor('restaurant'),
});

const sanitizeList = (raw: unknown, source: ProblemSource): ProblemOption[] => {
  const defaults = defaultsFor(source);
  const saved: ProblemOption[] = [];
  if (Array.isArray(raw)) {
    for (const r of raw) {
      if (r && typeof r.id === 'string' && typeof r.label === 'string' && r.label.trim()) {
        saved.push({ id: r.id, label: r.label.trim(), active: r.active !== false });
      }
    }
  }
  // saved order first; built-ins the admin never saw yet are appended so nothing disappears by accident
  const ids = new Set(saved.map((o) => o.id));
  return [...saved, ...defaults.filter((d) => !ids.has(d.id))];
};

const sanitize = (raw: unknown): ProblemCatalog => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<ProblemSource, unknown>>;
  return { call_center: sanitizeList(r.call_center, 'call_center'), restaurant: sanitizeList(r.restaurant, 'restaurant') };
};

let catalog: ProblemCatalog | null = null;
const current = (): ProblemCatalog => {
  if (!catalog) {
    try {
      catalog = sanitize(JSON.parse(localStorage.getItem(LS_KEY) || 'null'));
    } catch {
      catalog = defaultProblemCatalog();
    }
  }
  return catalog;
};

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

let loaded = false;
const loadFromServer = async () => {
  if (loaded) return;
  loaded = true;
  try {
    const { data, error } = await supabase.from('app_config').select('value').eq('key', CONFIG_KEY).maybeSingle();
    if (error || !data) return;
    catalog = sanitize(data.value);
    try { localStorage.setItem(LS_KEY, JSON.stringify(catalog)); } catch { /* ignore */ }
    emit();
  } catch { /* ignore */ }
};

export const saveProblemCatalog = async (next: ProblemCatalog): Promise<{ shared: boolean; error?: string }> => {
  catalog = sanitize(next);
  try { localStorage.setItem(LS_KEY, JSON.stringify(catalog)); } catch { /* ignore */ }
  emit();
  try {
    const { data, error } = await supabase
      .from('app_config')
      .upsert({ key: CONFIG_KEY, value: catalog, updated_at: new Date().toISOString() })
      .select('key');
    if (error) return { shared: false, error: error.message };
    if (!data || data.length === 0) return { shared: false, error: 'لم يتم الحفظ في قاعدة البيانات (صلاحية الأدمن مطلوبة).' };
    return { shared: true };
  } catch (e: any) {
    return { shared: false, error: e?.message || 'تعذر الحفظ' };
  }
};

/** Used by agents: re-reads the shared list first so nobody's newer changes are overwritten, then appends. */
export const addProblemOption = async (
  source: ProblemSource,
  label: string
): Promise<{ ok: boolean; id?: string; error?: string }> => {
  const clean = label.trim();
  if (!clean) return { ok: false, error: 'اكتب اسم المشكلة.' };
  try {
    const { data } = await supabase.from('app_config').select('value').eq('key', CONFIG_KEY).maybeSingle();
    if (data) catalog = sanitize(data.value);
  } catch { /* keep local copy */ }
  const base = current();
  const existing = base[source].find((o) => o.label.trim() === clean);
  if (existing) {
    if (!existing.active) {
      const r = await saveProblemCatalog({ ...base, [source]: base[source].map((o) => (o.id === existing.id ? { ...o, active: true } : o)) });
      return r.shared ? { ok: true, id: existing.id } : { ok: false, error: r.error };
    }
    return { ok: true, id: existing.id };
  }
  const id = `custom_${Date.now().toString(36)}`;
  const r = await saveProblemCatalog({ ...base, [source]: [...base[source], { id, label: clean, active: true }] });
  return r.shared ? { ok: true, id } : { ok: false, error: r.error };
};

/** Whole catalog (active and hidden), reactive. */
export const useProblemCatalog = (): ProblemCatalog => {
  useEffect(() => { void loadFromServer(); }, []);
  return useSyncExternalStore(subscribe, current, current);
};

/** Only the types the team should see for one source. */
export const useActiveProblemOptions = (source: ProblemSource): ProblemOption[] => {
  const c = useProblemCatalog();
  return c[source].filter((o) => o.active);
};

/** Label the admin edited, or the label of an admin-created type. Built-in unchanged types return undefined. */
export const catalogLabelFor = (type: string): string | undefined => {
  const c = current();
  for (const source of ['call_center', 'restaurant'] as ProblemSource[]) {
    const item = c[source].find((o) => o.id === type);
    if (!item) continue;
    const builtin = defaultsFor(source).find((d) => d.id === type);
    if (!builtin || builtin.label !== item.label) return item.label;
  }
  return undefined;
};
