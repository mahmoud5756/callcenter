import type { Problem } from '../types';
import { normalizePhoneNumber } from './algorithms';
import { cleanBranchName, formatProblemType } from './problemLabels';
import type { StructuredPdfReport } from './reportPdf';

/** Statuses that mean the complaint is still waiting for someone to act. */
const OPEN_STATUSES = new Set(['open', 'escalated', 'in_progress', 'pending_compensation']);

export const ALL_BRANCHES = 'all';

export const branchOf = (p: Problem) => cleanBranchName(p.branchName);
export const customerKeyOf = (p: Problem) => normalizePhoneNumber(p.customerPhone) || p.customerPhone || p.customerName;

export interface TypeStat { type: string; label: string; count: number; pct: number }

export interface ProblemStats {
  total: number;
  customers: number;
  restaurant: number;
  callCenter: number;
  open: number;
  resolved: number;
  /** customers with 2+ problems inside this scope */
  repeatCustomers: number;
  /** customers with problems from both the branch and the call center inside this scope */
  dualCustomers: number;
  topTypes: TypeStat[];
}

export interface BranchSection {
  branch: string;
  problems: Problem[];
  stats: ProblemStats;
}

const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

export const computeStats = (problems: Problem[]): ProblemStats => {
  const perCustomer = new Map<string, { n: number; restaurant: number; callCenter: number }>();
  const perType = new Map<string, number>();
  let restaurant = 0;
  let callCenter = 0;
  let open = 0;

  problems.forEach((p) => {
    const key = customerKeyOf(p);
    const c = perCustomer.get(key) || { n: 0, restaurant: 0, callCenter: 0 };
    c.n++;
    if (p.source === 'restaurant') { restaurant++; c.restaurant++; } else { callCenter++; c.callCenter++; }
    perCustomer.set(key, c);
    if (OPEN_STATUSES.has(p.status)) open++;
    perType.set(p.type, (perType.get(p.type) || 0) + 1);
  });

  const customers = Array.from(perCustomer.values());
  const topTypes = Array.from(perType.entries())
    .map(([type, count]) => ({ type, label: formatProblemType(type), count, pct: pct(count, problems.length) }))
    .sort((a, b) => b.count - a.count);

  return {
    total: problems.length,
    customers: customers.length,
    restaurant,
    callCenter,
    open,
    resolved: problems.length - open,
    repeatCustomers: customers.filter((c) => c.n >= 2).length,
    dualCustomers: customers.filter((c) => c.restaurant > 0 && c.callCenter > 0).length,
    topTypes,
  };
};

/** Splits the problems by (cleaned) branch name, biggest branch first. */
export const splitByBranch = (problems: Problem[]): BranchSection[] => {
  const map = new Map<string, Problem[]>();
  problems.forEach((p) => {
    const b = branchOf(p);
    if (!map.has(b)) map.set(b, []);
    map.get(b)!.push(p);
  });
  return Array.from(map.entries())
    .map(([branch, items]) => ({ branch, problems: items, stats: computeStats(items) }))
    .sort((a, b) => b.stats.total - a.stats.total || a.branch.localeCompare(b.branch, 'ar'));
};

export const listBranches = (problems: Problem[]): string[] => splitByBranch(problems).map((s) => s.branch);

export const filterByBranch = (problems: Problem[], branch: string): Problem[] =>
  branch === ALL_BRANCHES ? problems : problems.filter((p) => branchOf(p) === branch);

export const sharePct = pct;

/** Customers inside one set of problems, biggest first. */
export interface CustomerBucket { key: string; name: string; phone: string; items: Problem[]; restaurant: number; callCenter: number }
export const groupCustomers = (problems: Problem[]): CustomerBucket[] => {
  const map = new Map<string, CustomerBucket>();
  problems.forEach((p) => {
    const key = customerKeyOf(p);
    if (!map.has(key)) map.set(key, { key, name: p.customerName, phone: p.customerPhone, items: [], restaurant: 0, callCenter: 0 });
    const g = map.get(key)!;
    g.items.push(p);
    if (p.source === 'restaurant') g.restaurant++; else g.callCenter++;
  });
  return Array.from(map.values()).sort((a, b) => b.items.length - a.items.length);
};

const SOURCE = (p: Problem) => (p.source === 'restaurant' ? 'مطعم / فرع' : 'كول سنتر');
const STATUS: Record<string, string> = {
  open: 'مفتوحة', escalated: 'مصعّدة للإدارة', in_progress: 'قيد المتابعة',
  resolved_on_call: 'تم الحل في المكالمة', pending_compensation: 'تعويض معلّق',
  compensated: 'تم التعويض', resolved: 'تم الحل', closed: 'مغلقة',
};
const noDetails = (d?: string) => (!d || d === 'بدون تفاصيل' ? '' : d);
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) : '-');

/** CSV rows: one line per problem, ordered branch → customer (most problems first) → newest. */
export const customerProblemsCsvRows = (problems: Problem[], branch: string): (string | number)[][] => {
  const head = ['الفرع', 'إجمالي مشاكل العميل في الفرع', 'مشاكل مطعم', 'مشاكل كول سنتر', 'العميل', 'الهاتف', 'التاريخ', 'الأوردر', 'المصدر', 'نوع المشكلة', 'التفاصيل', 'الحالة', 'تفاصيل الحل', 'تم الحل بواسطة', 'التعويض', 'سجّلها'];
  const rows = splitByBranch(filterByBranch(problems, branch)).flatMap((section) =>
    groupCustomers(section.problems).flatMap((g) =>
      [...g.items].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).map((p) => [
        section.branch, g.items.length, g.restaurant, g.callCenter, g.name, g.phone, when(p.createdAt), p.orderNumber,
        SOURCE(p), formatProblemType(p.type), noDetails(p.details), STATUS[p.status] || p.status, p.resolutionNotes || '',
        p.resolvedByUserName || '', p.compensationDetails || p.compensationType || '', p.reportedByUserName,
      ])));
  return [head, ...rows];
};

/** Statistics-only CSV (one row per branch). */
export const branchStatsCsvRows = (problems: Problem[]): (string | number)[][] => [
  ['الفرع', 'إجمالي المشاكل', 'نسبة من كل المشاكل %', 'عدد العملاء', 'مشاكل مطعم', 'مشاكل كول سنتر', 'مفتوحة', 'تم حلها', 'عملاء تكررت مشاكلهم', 'عملاء من الجهتين', 'أكثر نوع مشكلة', 'عدده'],
  ...splitByBranch(problems).map(({ branch, stats: s }) => [
    branch, s.total, pct(s.total, problems.length), s.customers, s.restaurant, s.callCenter, s.open, s.resolved,
    s.repeatCustomers, s.dualCustomers, s.topTypes[0]?.label || '-', s.topTypes[0]?.count || 0,
  ]),
];

/** PDF: cover metrics → branch comparison → problem types → one section per branch. */
export const buildCustomerProblemsPdf = (problems: Problem[], branch: string, subtitle: string): StructuredPdfReport => {
  const scoped = filterByBranch(problems, branch);
  const sections = splitByBranch(scoped);
  const all = computeStats(scoped);
  const title = branch === ALL_BRANCHES ? 'تقرير مشاكل كل عميل — مقسّم حسب الفرع' : `تقرير مشاكل كل عميل — فرع ${branch}`;

  const out: StructuredPdfReport['sections'] = [];
  if (branch === ALL_BRANCHES) {
    out.push({
      title: 'مقارنة الفروع',
      note: 'الفروع مرتبة من الأكثر مشاكل للأقل. «تكررت مشاكلهم» = عملاء عندهم مشكلتين أو أكتر في نفس الفرع.',
      headers: ['الفرع', 'المشاكل', 'من الإجمالي', 'العملاء', 'مطعم', 'كول سنتر', 'مفتوحة', 'تم حلها', 'تكررت مشاكلهم', 'أكثر نوع مشكلة'],
      rows: sections.map(({ branch: b, stats: s }) => [b, s.total, `${pct(s.total, all.total)}%`, s.customers, s.restaurant, s.callCenter, s.open, s.resolved, s.repeatCustomers, s.topTypes[0] ? `${s.topTypes[0].label} (${s.topTypes[0].count})` : '-']),
    });
  }
  out.push({
    title: 'أنواع المشاكل الأكثر تكراراً',
    headers: ['نوع المشكلة', 'العدد', 'النسبة'],
    rows: all.topTypes.slice(0, 10).map((t) => [t.label, t.count, `${t.pct}%`]),
  });
  sections.forEach(({ branch: b, problems: items, stats: s }) => {
    out.push({
      title: `فرع ${b} — ${s.total} مشكلة · ${s.customers} عميل`,
      note: `مطعم ${s.restaurant} · كول سنتر ${s.callCenter} · مفتوحة ${s.open} · تم حلها ${s.resolved} · عملاء تكررت مشاكلهم ${s.repeatCustomers}`
        + (s.topTypes.length ? ` · الأكثر: ${s.topTypes.slice(0, 3).map((t) => `${t.label} (${t.count})`).join('، ')}` : ''),
      headers: ['العميل', 'الهاتف', 'مشاكله بالفرع', 'التاريخ', 'الأوردر', 'المصدر', 'نوع المشكلة', 'التفاصيل', 'الحالة', 'الحل', 'التعويض', 'سُجلت بواسطة'],
      rows: groupCustomers(items).flatMap((g) =>
        [...g.items].sort((a, c) => (c.createdAt || '').localeCompare(a.createdAt || '')).map((p) => [
          g.name, g.phone, g.items.length, when(p.createdAt), p.orderNumber, SOURCE(p), formatProblemType(p.type),
          noDetails(p.details) || 'بدون تفاصيل', STATUS[p.status] || p.status, p.resolutionNotes || '-',
          p.compensationDetails || p.compensationType || '-', p.reportedByUserName,
        ])),
    });
  });

  return {
    title,
    subtitle,
    metrics: [
      { label: 'إجمالي المشاكل', value: all.total },
      { label: 'العملاء أصحاب المشاكل', value: all.customers },
      { label: 'مشاكل المطعم / الفرع', value: all.restaurant },
      { label: 'مشاكل الكول سنتر', value: all.callCenter },
      { label: 'مفتوحة', value: all.open },
      { label: 'تم حلها', value: all.resolved },
      { label: 'عملاء تكررت مشاكلهم', value: all.repeatCustomers },
      { label: 'عملاء من الجهتين', value: all.dualCustomers },
    ],
    sections: out,
  };
};
