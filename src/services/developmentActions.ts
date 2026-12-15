import { isSupabaseConfigured, supabase } from './supabase';
import { DEFAULT_THRESHOLDS, Thresholds } from './developmentReport';

export type ActionStatus = 'open' | 'done' | 'dismissed';

export interface ActionRecord {
  key: string;
  title: string;
  branch?: string;
  ownerName: string;
  dueDate: string; // YYYY-MM-DD or ''
  status: ActionStatus;
  note: string;
  firstSeenOn: string;
  doneAt?: string;
  updatedBy?: string;
}

const LS_ACTIONS = 'devReportActions.v1';
const LS_THRESHOLDS = 'devReportThresholds.v1';

const readLocal = (): ActionRecord[] => {
  try { const v = JSON.parse(localStorage.getItem(LS_ACTIONS) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
};
const writeLocal = (items: ActionRecord[]) => { try { localStorage.setItem(LS_ACTIONS, JSON.stringify(items)); } catch { /* ignore */ } };

const fromRow = (r: any): ActionRecord => ({
  key: r.action_key, title: r.title || '', branch: r.branch || undefined, ownerName: r.owner_name || '',
  dueDate: r.due_date || '', status: (r.status as ActionStatus) || 'open', note: r.note || '',
  firstSeenOn: r.first_seen_on || '', doneAt: r.done_at || undefined, updatedBy: r.updated_by || undefined,
});

export type StorageMode = 'cloud' | 'local';

/** Loads saved actions. Falls back to this browser when the Supabase table has not been created yet. */
export const loadActions = async (): Promise<{ items: ActionRecord[]; mode: StorageMode }> => {
  if (isSupabaseConfigured()) {
    const { data, error } = await supabase.from('development_actions').select('*');
    if (!error && data) return { items: data.map(fromRow), mode: 'cloud' };
  }
  return { items: readLocal(), mode: 'local' };
};

export const saveAction = async (record: ActionRecord, mode: StorageMode): Promise<{ mode: StorageMode }> => {
  if (mode === 'cloud') {
    const { error } = await supabase.from('development_actions').upsert({
      action_key: record.key, title: record.title, branch: record.branch || null, owner_name: record.ownerName || null,
      due_date: record.dueDate || null, status: record.status, note: record.note || null, first_seen_on: record.firstSeenOn || undefined,
      done_at: record.status === 'done' ? (record.doneAt || new Date().toISOString()) : null, updated_by: record.updatedBy || null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'action_key' });
    if (!error) return { mode: 'cloud' };
  }
  const all = readLocal().filter((r) => r.key !== record.key);
  writeLocal([...all, record]);
  return { mode: 'local' };
};

export const loadThresholds = (): Thresholds => {
  try { return { ...DEFAULT_THRESHOLDS, ...(JSON.parse(localStorage.getItem(LS_THRESHOLDS) || '{}')) }; } catch { return DEFAULT_THRESHOLDS; }
};
export const saveThresholds = (t: Thresholds) => { try { localStorage.setItem(LS_THRESHOLDS, JSON.stringify(t)); } catch { /* ignore */ } };
