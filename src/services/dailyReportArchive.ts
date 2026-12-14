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

export interface DailyReportSnapshot {
  date: string;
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

export const saveDailyReportSnapshot = async (
  snapshot: DailyReportSnapshot,
  userId?: string
): Promise<{ error?: string; savedAt?: string }> => {
  const { data, error } = await supabase
    .from('daily_report_snapshots')
    .upsert(
      {
        report_date: snapshot.date,
        snapshot,
        generated_by: userId || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'report_date' }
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
    .order('report_date', { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return data.map((row) => ({ date: row.report_date, savedAt: row.updated_at }));
};
