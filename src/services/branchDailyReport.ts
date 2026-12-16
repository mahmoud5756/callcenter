import { supabase } from './supabase';
import { phoneKey } from './customerHistory';
import type { CustomerCall, Order, User } from '../types';
import type { BranchUploadInfo, DailyReportRow, DailyReportSnapshot } from './dailyReportArchive';

interface BranchOrderRow {
  id: string;
  order_date: string;
  assigned_to: string | null;
  status: string;
  customer_phone: string | null;
  alt_phone: string | null;
  locked_by: string | null;
  locked_at: string | null;
  upload_id: string | null;
  imported_file_id: string | null;
}

// Same open statuses as the company-wide DailyReport: "no answer"/"unavailable" are final call results, not backlog.
const OPEN_DB_STATUSES = ['not_contacted', 'call_back_requested'];
const PAGE_SIZE = 1000;
const COLUMNS = 'id,order_date,assigned_to,status,customer_phone,alt_phone,locked_by,locked_at,upload_id,imported_file_id';

export const localDateIso = (value: Date | string) => {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const fetchEveryPage = async (makeQuery: () => any): Promise<BranchOrderRow[]> => {
  const rows: BranchOrderRow[] = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    const { data, error } = await makeQuery().range(start, start + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data || []) as BranchOrderRow[]));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
};

/** Who uploaded for this branch on this day (from the pos_uploads log). */
export const fetchBranchUploads = async (branch: string, date: string, linkedUploadIds: string[] = []): Promise<BranchUploadInfo[]> => {
  const byId = new Map<string, BranchUploadInfo>();
  const add = (rows: any[] | null) =>
    (rows || []).forEach((r) =>
      byId.set(r.id, {
        id: r.id,
        fileName: r.file_name || '',
        uploadedBy: r.uploaded_by || null,
        uploadedByName: r.uploaded_by_name || 'غير معروف',
        ordersCount: Number(r.orders_count) || 0,
        createdAt: r.created_at,
      })
    );
  const cols = 'id,file_name,uploaded_by,uploaded_by_name,orders_count,created_at';
  const byDate = await supabase.from('pos_uploads').select(cols).eq('branch', branch).eq('upload_date', date);
  if (!byDate.error) add(byDate.data);
  const missing = linkedUploadIds.filter((id) => !byId.has(id));
  if (missing.length > 0) {
    const byLink = await supabase.from('pos_uploads').select(cols).in('id', missing);
    if (!byLink.error) add(byLink.data);
  }
  return Array.from(byId.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
};

/** Builds the report of ONE branch for ONE day, merging every upload of that branch. */
export const computeBranchSnapshot = async (args: {
  branch: string;
  date: string;
  users: User[];
  customerCalls: CustomerCall[];
  allOrders: Order[];
  lockTimeoutMinutes: number;
  importedFileId?: string;
}): Promise<DailyReportSnapshot> => {
  const { branch, date, users, customerCalls, allOrders } = args;
  const dailyOrders = await fetchEveryPage(() => {
    let query = supabase.from('orders').select(COLUMNS).eq('branch_name', branch).eq('order_date', date).eq('is_void', false);
    if (args.importedFileId) query = query.eq('imported_file_id', args.importedFileId);
    return query.order('id', { ascending: true });
  });
  const openOrders = await fetchEveryPage(() => {
    let query = supabase.from('orders').select(COLUMNS).eq('branch_name', branch).lte('order_date', date).eq('is_void', false)
      .in('status', OPEN_DB_STATUSES);
    if (args.importedFileId) query = query.eq('imported_file_id', args.importedFileId);
    return query.order('order_date', { ascending: true }).order('id', { ascending: true });
  });
  const uploads = await fetchBranchUploads(
    branch,
    date,
    Array.from(new Set(dailyOrders.map((o) => o.upload_id).filter((x): x is string => Boolean(x))))
  );

  const timeoutMs = Math.max(1, args.lockTimeoutMinutes || 5) * 60 * 1000;
  const now = Date.now();
  const isToday = date === localDateIso(new Date());
  const activelyLocked = (o: BranchOrderRow) =>
    Boolean(isToday && o.locked_by && o.locked_at && now - new Date(o.locked_at).getTime() < timeoutMs);

  // calls belong to the branch when their order belongs to it
  const branchOrderIds = new Set<string>([...dailyOrders.map((o) => o.id), ...openOrders.map((o) => o.id)]);
  allOrders.forEach((o) => { if (o.branchName === branch && (!args.importedFileId || o.importedFileId === args.importedFileId)) branchOrderIds.add(o.id); });
  const dayCalls = customerCalls.filter((c) => localDateIso(c.createdAt) === date && branchOrderIds.has(c.orderId));

  const parent = dailyOrders.map((_, i) => i);
  const findRoot = (i: number): number => {
    if (parent[i] !== i) parent[i] = findRoot(parent[i]);
    return parent[i];
  };
  const phoneOwner = new Map<string, number>();
  dailyOrders.forEach((o, i) => {
    [o.customer_phone, o.alt_phone].map((p) => phoneKey(p || '')).filter((k) => k.length >= 8).forEach((k) => {
      const owner = phoneOwner.get(k);
      if (owner === undefined) phoneOwner.set(k, i);
      else parent[findRoot(i)] = findRoot(owner);
    });
  });
  const uniqueCustomers = new Set(
    dailyOrders.flatMap((o, i) => ([o.customer_phone, o.alt_phone].some((p) => phoneKey(p || '').length >= 8) ? [findRoot(i)] : []))
  ).size;

  const remainingOpen = openOrders.filter((o) => !activelyLocked(o));
  const count = (r: string) => dayCalls.filter((c) => c.callResult === r).length;

  const rows: DailyReportRow[] = users
    .filter((u) => u.role === 'customer_service')
    .map((agent) => {
      const agentCalls = dayCalls.filter((c) => c.userId === agent.id);
      const agentOpen = openOrders.filter((o) => o.assigned_to === agent.id);
      return {
        agentId: agent.id,
        agentName: agent.name,
        calls: agentCalls.length,
        tamam: agentCalls.filter((c) => c.callResult === 'tamam').length,
        problems: agentCalls.filter((c) => c.callResult === 'problem').length,
        noAnswer: agentCalls.filter((c) => c.callResult === 'no_answer').length,
        unavailable: agentCalls.filter((c) => c.callResult === 'unavailable').length,
        callbacks: agentCalls.filter((c) => c.callResult === 'callback_requested').length,
        newOrders: dailyOrders.filter((o) => o.assigned_to === agent.id).length,
        backlog: agentOpen.filter((o) => o.order_date < date && !activelyLocked(o)).length,
        remaining: agentOpen.filter((o) => !activelyLocked(o)).length,
        activeCalls: agentOpen.filter(activelyLocked).length,
      };
    })
    // a branch report should only list agents who actually touched the branch that day
    .filter((r) => r.calls > 0 || r.newOrders > 0 || r.remaining > 0 || r.activeCalls > 0);

  const unassignedOpen = openOrders.filter((o) => !o.assigned_to);
  return {
    date,
    branch,
    uploads,
    totals: {
      newOrders: dailyOrders.length,
      uniqueCustomers,
      attemptedCalls: dayCalls.length,
      tamam: count('tamam'),
      problems: count('problem'),
      noAnswer: count('no_answer'),
      unavailable: count('unavailable'),
      callbacks: count('callback_requested'),
      remainingNew: remainingOpen.filter((o) => o.order_date === date).length,
      remainingBacklog: remainingOpen.filter((o) => o.order_date < date).length,
      remainingTotal: remainingOpen.length,
      activeCalls: openOrders.filter(activelyLocked).length,
    },
    rows,
    unassigned: {
      newOrders: dailyOrders.filter((o) => !o.assigned_to).length,
      backlog: unassignedOpen.filter((o) => o.order_date < date && !activelyLocked(o)).length,
      remaining: unassignedOpen.filter((o) => !activelyLocked(o)).length,
      activeCalls: unassignedOpen.filter(activelyLocked).length,
    },
  };
};
