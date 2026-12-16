import { supabase } from './supabase';

export interface DailyReportRow {
  agentId: string;
  agentName: string;
  calls: number;
  tamam: number;
  problems: number;
  noAnswer: number;
  unavailable: number;
  callbacks: number;
  newOrders: number;
  backlog: number;
  remaining: number;
  activeCalls: number;
}

export interface BranchUploadInfo {
  id: string;
  fileName: string;
  uploadedBy: string | null;
  uploadedByName: string;
  ordersCount: number;
  createdAt: string;
}

export interface DailyReportSnapshot {
  date: string;
  /** set on per-branch snapshots; legacy company-wide snapshots have no branch */
  branch?: string;
  uploads?: BranchUploadInfo[];
  totals: {
    newOrders: number;
    uniqueCustomers: number;
    attemptedCalls: number;
    tamam: number;
    problems: number;
    noAnswer: number;
    unavailable: number;
    callbacks: number;
    remainingNew: number;
    remainingBacklog: number;
    remainingTotal: number;
    activeCalls: number;
  };
  rows: DailyReportRow[];
  unassigned: {
    newOrders: number;
    backlog: number;
    remaining: number;
    activeCalls: number;
  };
}

export interface DailyReportArchiveItem {
  date: string;
  savedAt: string;
  snapshot: DailyReportSnapshot;
}

/** branch value used by the legacy company-wide snapshot */
export const ALL_BRANCHES = '__all__';

export const saveDailyReportSnapshot = async (
  snapshot: DailyReportSnapshot,
  userId?: string
): Promise<{ error?: string; savedAt?: string }> => {
  const { data, error } = await supabase
    .from('daily_report_snapshots')
    .upsert(
      {
        report_date: snapshot.date,
        branch: ALL_BRANCHES,
        snapshot,
        generated_by: userId || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'report_date,branch' }
    )
    .select('updated_at')
    .single();

  if (error) return { error: error.message };
  return { savedAt: data?.updated_at || new Date().toISOString() };
};

export const getDailyReportSnapshot = async (date: string): Promise<DailyReportArchiveItem | null> => {
  const { data, error } = await supabase
    .from('daily_report_snapshots')
    .select('report_date,snapshot,updated_at')
    .eq('report_date', date)
    .eq('branch', ALL_BRANCHES)
    .maybeSingle();
  if (error || !data || !data.snapshot) return null;
  return {
    date: data.report_date,
    savedAt: data.updated_at,
    snapshot: data.snapshot as DailyReportSnapshot,
  };
};

export const listDailyReportSnapshots = async (limit = 90): Promise<Array<{ date: string; savedAt: string }>> => {
  const { data, error } = await supabase
    .from('daily_report_snapshots')
    .select('report_date,updated_at')
    .eq('branch', ALL_BRANCHES)
    .order('report_date', { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return data.map((row) => ({ date: row.report_date, savedAt: row.updated_at }));
};

// ---------------------------------------------------------------------------
// Per-branch snapshots + day closing
// ---------------------------------------------------------------------------

export type DayStatus = 'open' | 'closed';

export interface BranchSnapshotItem {
  date: string;
  branch: string;
  status: DayStatus;
  savedAt: string;
  closedAt: string | null;
  closedBy: string | null;
  snapshot: DailyReportSnapshot;
}

const BRANCH_COLUMNS = 'report_date,branch,status,snapshot,updated_at,closed_at,closed_by';

const toBranchItem = (row: any): BranchSnapshotItem => ({
  date: row.report_date,
  branch: row.branch,
  status: row.status === 'closed' ? 'closed' : 'open',
  savedAt: row.updated_at,
  closedAt: row.closed_at || null,
  closedBy: row.closed_by || null,
  snapshot: row.snapshot as DailyReportSnapshot,
});

export const getBranchSnapshot = async (date: string, branch: string): Promise<BranchSnapshotItem | null> => {
  const { data, error } = await supabase
    .from('daily_report_snapshots')
    .select(BRANCH_COLUMNS)
    .eq('report_date', date)
    .eq('branch', branch)
    .maybeSingle();
  if (error || !data || !data.snapshot) return null;
  return toBranchItem(data);
};

export const listBranchSnapshots = async (opts: {
  branches?: string[];
  from?: string;
  to?: string;
  limit?: number;
} = {}): Promise<BranchSnapshotItem[]> => {
  let query = supabase
    .from('daily_report_snapshots')
    .select(BRANCH_COLUMNS)
    .neq('branch', ALL_BRANCHES)
    .order('report_date', { ascending: false })
    .limit(opts.limit ?? 200);
  if (opts.branches && opts.branches.length > 0) query = query.in('branch', opts.branches);
  if (opts.from) query = query.gte('report_date', opts.from);
  if (opts.to) query = query.lte('report_date', opts.to);
  const { data, error } = await query;
  if (error || !data) return [];
  return data.filter((row: any) => row.snapshot).map(toBranchItem);
};

const saveBranchRow = async (
  snapshot: DailyReportSnapshot,
  branch: string,
  userId: string | undefined,
  status: DayStatus
): Promise<{ error?: string; savedAt?: string; closedAt?: string }> => {
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('daily_report_snapshots')
    .upsert(
      {
        report_date: snapshot.date,
        branch,
        snapshot: { ...snapshot, branch },
        status,
        closed_at: status === 'closed' ? nowIso : null,
        closed_by: status === 'closed' ? userId || null : null,
        generated_by: userId || null,
        updated_at: nowIso,
      },
      { onConflict: 'report_date,branch' }
    )
    .select('updated_at')
    .single();
  if (error) return { error: error.message };
  return { savedAt: data?.updated_at || nowIso, closedAt: status === 'closed' ? nowIso : undefined };
};

/** Freeze a branch day: stores the snapshot and marks it closed (employees cannot edit it afterwards). */
export const closeDay = (snapshot: DailyReportSnapshot, branch: string, userId?: string) =>
  saveBranchRow(snapshot, branch, userId, 'closed');

/** Manager/admin only (enforced by RLS): put a closed day back to open. */
export const reopenDay = async (date: string, branch: string): Promise<{ error?: string }> => {
  const { data, error } = await supabase
    .from('daily_report_snapshots')
    .update({ status: 'open', closed_at: null, closed_by: null, updated_at: new Date().toISOString() })
    .eq('report_date', date)
    .eq('branch', branch)
    .select('report_date');
  if (error) return { error: error.message };
  if (!data || data.length === 0) return { error: 'ماتمش تعديل أي صف (غالباً مفيش صلاحية إعادة فتح).' };
  return {};
};
