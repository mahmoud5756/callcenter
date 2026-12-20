import { useEffect, useSyncExternalStore } from 'react';
import type { UserRole } from '../types';
import { supabase } from './supabase';

/**
 * Admin-controlled permissions for customer-service accounts.
 * - admin / manager: always allowed everything their role has (unchanged).
 * - customer_service: each permission below is resolved as
 *     per-user override  ->  global default set by the admin  ->  built-in default.
 * The config is stored in public.app_config (key 'cs_permissions') so it is shared by every device.
 */
export type PermissionKey =
  | 'assignment'
  | 'reports'
  | 'closing'
  | 'import'
  | 'end_shift'
  | 'reopen_shift'
  | 'blocklist'
  | 'see_all_orders'
  | 'add_problem_type';

export interface PermissionDef {
  key: PermissionKey;
  label: string;
  description: string;
  /** value for a customer-service account when the admin has not changed anything */
  defaultForCS: boolean;
}

export const PERMISSION_DEFS: PermissionDef[] = [
  { key: 'assignment', label: 'توزيع العملاء على الفريق', description: 'يفتح صفحة التوزيع ويقدر يخصص أوردرات لموظفين أو يوزعها بالتساوي.', defaultForCS: false },
  { key: 'reports', label: 'التقارير الإحصائية', description: 'يفتح صفحة التقارير وأداء الفريق.', defaultForCS: false },
  { key: 'closing', label: 'التقفيل الشهري والأرشيف', description: 'يفتح صفحة التقفيل الشهري.', defaultForCS: false },
  { key: 'import', label: 'رفع تقارير POS', description: 'يرفع ملفات الأوردرات لفروعه.', defaultForCS: true },
  { key: 'end_shift', label: 'إنهاء شيفت فرعه', description: 'يقفل الشيفت المفتوح لفروعه المحصصة له.', defaultForCS: true },
  { key: 'reopen_shift', label: 'إعادة فتح شيفت مقفول', description: 'يعيد فتح أي شيفت اتقفل (بيرجع أوردراته للطابور).', defaultForCS: false },
  { key: 'blocklist', label: 'إدارة قائمة الحظر', description: 'يقدر يلغي حظر عميل من شاشة العملاء.', defaultForCS: true },
  { key: 'add_problem_type', label: 'إضافة نوع مشكلة جديد', description: 'يظهر له زرار «+ مشكلة جديدة» وقت اختيار المشكلة ويضيف نوع جديد يظهر للكل.', defaultForCS: true },
  { key: 'see_all_orders', label: 'رؤية أوردرات كل الموظفين', description: 'يشوف في الطابور أوردرات الموظفين التانيين مش المخصصة له بس.', defaultForCS: false },
];

type PermMap = Partial<Record<PermissionKey, boolean>>;
export interface PermissionConfig {
  defaults: PermMap;
  users: Record<string, PermMap>;
}

const LS_KEY = 'cs_permissions_v1';
const CONFIG_KEY = 'cs_permissions';

const sanitizeMap = (raw: unknown): PermMap => {
  const out: PermMap = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const def of PERMISSION_DEFS) {
    const v = (raw as Record<string, unknown>)[def.key];
    if (typeof v === 'boolean') out[def.key] = v;
  }
  return out;
};

const sanitize = (raw: unknown): PermissionConfig => {
  const cfg: PermissionConfig = { defaults: {}, users: {} };
  if (!raw || typeof raw !== 'object') return cfg;
  const r = raw as { defaults?: unknown; users?: unknown };
  cfg.defaults = sanitizeMap(r.defaults);
  if (r.users && typeof r.users === 'object') {
    for (const [id, m] of Object.entries(r.users as Record<string, unknown>)) {
      const clean = sanitizeMap(m);
      if (Object.keys(clean).length) cfg.users[id] = clean;
    }
  }
  return cfg;
};

let config: PermissionConfig = (() => {
  try {
    return sanitize(JSON.parse(localStorage.getItem(LS_KEY) || 'null'));
  } catch {
    return { defaults: {}, users: {} };
  }
})();

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const getSnapshot = () => config;

let serverLoaded = false;
export const reloadPermissionConfig = async () => {
  try {
    const { data, error } = await supabase.from('app_config').select('value').eq('key', CONFIG_KEY).maybeSingle();
    if (error || !data) return;
    config = sanitize(data.value);
    try { localStorage.setItem(LS_KEY, JSON.stringify(config)); } catch { /* ignore */ }
    emit();
  } catch { /* ignore */ }
};
const loadFromServer = async () => {
  if (serverLoaded) return;
  serverLoaded = true;
  await reloadPermissionConfig();
};

/** Admin only (enforced by the UI + RLS on app_config). Returns whether it reached the shared database. */
export const savePermissionConfig = async (next: PermissionConfig): Promise<{ shared: boolean; error?: string }> => {
  config = sanitize(next);
  try { localStorage.setItem(LS_KEY, JSON.stringify(config)); } catch { /* ignore */ }
  emit();
  try {
    const { data, error } = await supabase
      .from('app_config')
      .upsert({ key: CONFIG_KEY, value: config, updated_at: new Date().toISOString() })
      .select('key');
    if (error) return { shared: false, error: error.message };
    // RLS can silently block a write: no error, but no row comes back.
    if (!data || data.length === 0) return { shared: false, error: 'لم يتم الحفظ في قاعدة البيانات (صلاحية الأدمن مطلوبة).' };
    return { shared: true };
  } catch (e: any) {
    return { shared: false, error: e?.message || 'تعذر الحفظ' };
  }
};

/** Subscribe a component to permission changes (call once near the top of any view that gates UI). */
export const usePermissionConfig = (): PermissionConfig => {
  useEffect(() => { void loadFromServer(); }, []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
};

type UserLike = { id: string; role: UserRole } | null | undefined;

/** Value a customer-service account gets for a permission, ignoring the per-user override. */
export const defaultPermissionValue = (key: PermissionKey, cfg: PermissionConfig = config): boolean => {
  const def = PERMISSION_DEFS.find((d) => d.key === key);
  return cfg.defaults[key] ?? def?.defaultForCS ?? false;
};

export const hasPermission = (user: UserLike, key: PermissionKey, cfg: PermissionConfig = config): boolean => {
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'manager') return true;
  const own = cfg.users[user.id]?.[key];
  if (typeof own === 'boolean') return own;
  return defaultPermissionValue(key, cfg);
};

// Which role-based tabs are controlled by a permission. Everything else keeps its fixed rule below.
const TAB_PERMISSION: Record<string, PermissionKey> = {
  assignment: 'assignment',
  reports: 'reports',
  closing: 'closing',
  import: 'import',
};

// Tabs that are fixed by role and cannot be delegated.
const TAB_ROLES: Record<string, UserRole[]> = {
  audit: ['admin'],
  settings: ['admin'],
};

export const canAccessTab = (user: UserLike, tab: string, cfg: PermissionConfig = config): boolean => {
  if (!user) return false;
  const fixed = TAB_ROLES[tab];
  if (fixed) return fixed.includes(user.role);
  const perm = TAB_PERMISSION[tab];
  if (perm) return hasPermission(user, perm, cfg);
  return true;
};
