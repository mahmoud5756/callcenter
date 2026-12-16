import type { Problem } from '../types';
import { normalizePhoneNumber } from './algorithms';
import { cleanBranchName, formatProblemType, isDenialProblem } from './problemLabels';
import { NO_TAKER_LABEL, denialStatsByTaker } from './phoneCorrections';
import type { StructuredPdfReport } from './reportPdf';
import { groupProblems } from './problemGroups';

/** Statuses that mean the complaint is still waiting for someone to act. */
const OPEN_STATUSES = new Set(['open', 'escalated', 'in_progress', 'pending_compensation']);

export const ALL_BRANCHES = 'all';

/** The call center is reported as a branch of its own: every call-center-side problem lands here, whatever branch took the order. */
export const CALL_CENTER_BRANCH = 'الكول سنتر';
export const isCallCenterBranch = (name: string) => name === CALL_CENTER_BRANCH;

/** Where the problem is reported: the call center row, or the branch that made the food. */
export const branchOf = (p: Problem) => (p.source === 'call_center' ? CALL_CENTER_BRANCH : cleanBranchName(p.branchName));
/** The branch the order itself belongs to (used to show where call-center mistakes happened). */
export const orderBranchOf = (p: Problem) => cleanBranchName(p.branchName);
export const customerKeyOf = (p: Problem) => normalizePhoneNumber(p.customerPhone) || p.customerPhone || p.customerName;

/**
 * One complaint = one call / one "تسجيل شكوى". A complaint with several problem types is stored as several rows,
 * so the report merges them back: ONE line per complaint, with all its types together.
 */
export interface Complaint {
  id: string;
  /** Row that carries the compensation (or the first row) - used for order / branch / customer data. */
  primary: Problem;
  items: Problem[];
  /** Distinct problem types of this complaint, in the order the agent picked them. */
  types: string[];
  source: Problem['source'];
  createdAt: string;
  status: string;
  open: boolean;
}

const uniq = (arr: string[]) => Array.from(new Set(arr.filter(Boolean)));

/** Merges problem rows into complaints. Rows from different sources (branch vs call center) are never merged: they belong to different report rows. */
export const toComplaints = (problems: Problem[]): Complaint[] => {
  const bySource = new Map<string, Problem[]>();
  problems.forEach((p) => {
    if (!bySource.has(p.source)) bySource.set(p.source, []);
    bySource.get(p.source)!.push(p);
  });
  const out: Complaint[] = [];
  bySource.forEach((rows) => {
    groupProblems(rows).forEach((g) => {
      const openItem = g.items.find((i) => OPEN_STATUSES.has(i.status));
      const status = (openItem || g.primary).status;
      out.push({
        id: g.id, primary: g.primary, items: g.items, types: uniq(g.items.map((i) => i.type)),
        source: g.primary.source, createdAt: g.items[0].createdAt, status, open: !!openItem,
      });
    });
  });
  return out;
};

export interface TypeStat { type: string; label: string; count: number; pct: number }

export interface ProblemStats {
  /** number of complaints (one per call), NOT problem rows */
  total: number;
  customers: number;
  restaurant: number;
  callCenter: number;
  open: number;
  resolved: number;
  /** customers with 2+ different complaints (orders) inside this scope */
  repeatCustomers: number;
  /** customers with problems from both the branch and the call center inside this scope */
  dualCustomers: number;
  /** "العميل يقول ماطلبتش" cases (wrong number / old number never removed) */
  denials: number;
  topTypes: TypeStat[];
}

export interface BranchSection {
  branch: string;
  problems: Problem[];
  stats: ProblemStats;
}

const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

export const computeStats = (problems: Problem[]): ProblemStats => {
  const complaints = toComplaints(problems);
  const perCustomer = new Map<string, { n: number; restaurant: number; callCenter: number }>();
  const perType = new Map<string, number>();
  let restaurant = 0;
  let callCenter = 0;
  let open = 0;

  complaints.forEach((cp) => {
    const key = customerKeyOf(cp.primary);
    const c = perCustomer.get(key) || { n: 0, restaurant: 0, callCenter: 0 };
    c.n++;
    if (cp.source === 'restaurant') { restaurant++; c.restaurant++; } else { callCenter++; c.callCenter++; }
    perCustomer.set(key, c);
    if (cp.open) open++;
    // every type counts once per complaint, so a complaint with two types shows up under both
    cp.types.forEach((t) => perType.set(t, (perType.get(t) || 0) + 1));
  });

  const customers = Array.from(perCustomer.values());
  const topTypes = Array.from(perType.entries())
    .map(([type, count]) => ({ type, label: formatProblemType(type), count, pct: pct(count, complaints.length) }))
    .sort((a, b) => b.count - a.count);

  return {
    total: complaints.length,
    customers: customers.length,
    restaurant,
    callCenter,
    open,
    resolved: complaints.length - open,
    repeatCustomers: customers.filter((c) => c.n >= 2).length,
    dualCustomers: customers.filter((c) => c.restaurant > 0 && c.callCenter > 0).length,
    denials: complaints.filter((cp) => cp.items.some(isDenialProblem)).length,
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

/** Customers who have problems from BOTH sides. Computed over the whole data set, because branches and the call center are separate rows now. */
export const dualCustomerKeys = (problems: Problem[]): Set<string> => {
  const sides = new Map<string, { r: boolean; c: boolean }>();
  problems.forEach((p) => {
    const k = customerKeyOf(p);
    const e = sides.get(k) || { r: false, c: false };
    if (p.source === 'restaurant') e.r = true; else e.c = true;
    sides.set(k, e);
  });
  return new Set(Array.from(sides.entries()).filter(([, e]) => e.r && e.c).map(([k]) => k));
};

/** Call-center mistakes grouped by the branch that took the order, biggest first. */
export const callCenterByOrderBranch = (problems: Problem[]): Array<{ branch: string; count: number }> => {
  const m = new Map<string, number>();
  toComplaints(problems.filter((p) => p.source === 'call_center')).forEach((cp) => { const b = orderBranchOf(cp.primary); m.set(b, (m.get(b) || 0) + 1); });
  return Array.from(m.entries()).map(([branch, count]) => ({ branch, count })).sort((a, b) => b.count - a.count);
};

/** Customers inside one set of problems, biggest first. */
export interface CustomerBucket { key: string; name: string; phone: string; items: Complaint[]; restaurant: number; callCenter: number }
export const groupCustomers = (problems: Problem[]): CustomerBucket[] => {
  const map = new Map<string, CustomerBucket>();
  toComplaints(problems).forEach((cp) => {
    const p = cp.primary;
    const key = customerKeyOf(p);
    if (!map.has(key)) map.set(key, { key, name: p.customerName, phone: p.customerPhone, items: [], restaurant: 0, callCenter: 0 });
    const g = map.get(key)!;
    g.items.push(cp);
    if (cp.source === 'restaurant') g.restaurant++; else g.callCenter++;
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

const TYPES_SEP = ' + ';
const complaintTypes = (c: Complaint) => c.types.map(formatProblemType).join(TYPES_SEP);
const joinDistinct = (vals: (string | undefined)[], sep = ' / ') => uniq(vals.map((v) => (v || '').trim())).join(sep);
const complaintDetails = (c: Complaint) => joinDistinct(c.items.map((p) => noDetails(p.details)));
const complaintResolution = (c: Complaint) => joinDistinct(c.items.map((p) => p.resolutionNotes));
const complaintResolvedBy = (c: Complaint) => joinDistinct(c.items.map((p) => p.resolvedByUserName));
const complaintCompensation = (c: Complaint) => {
  const row = c.items.find((p) => p.hasCompensation || p.compensationType);
  return row ? row.compensationDetails || row.compensationType || '' : '';
};
const complaintTaker = (c: Complaint) => c.items.find((p) => p.takerName)?.takerName || '';
const byNewest = (a: Complaint, b: Complaint) => (b.createdAt || '').localeCompare(a.createdAt || '');

/** CSV rows: one line per complaint (all its problem types in one cell), ordered branch → customer (most complaints first) → newest. */
export const customerProblemsCsvRows = (problems: Problem[], branch: string): (string | number)[][] => {
  const head = ['الفرع', 'إجمالي شكاوى العميل في الفرع', 'شكاوى مطعم', 'شكاوى كول سنتر', 'العميل', 'الهاتف', 'التاريخ', 'الأوردر', 'فرع الأوردر', 'الكاشير', 'المصدر', 'نوع المشكلة', 'التفاصيل', 'الحالة', 'تفاصيل الحل', 'تم الحل بواسطة', 'التعويض', 'سجّلها'];
  const rows = splitByBranch(filterByBranch(problems, branch)).flatMap((section) =>
    groupCustomers(section.problems).flatMap((g) =>
      [...g.items].sort(byNewest).map((c) => [
        section.branch, g.items.length, g.restaurant, g.callCenter, g.name, g.phone, when(c.createdAt), c.primary.orderNumber,
        orderBranchOf(c.primary), complaintTaker(c) || '-', SOURCE(c.primary), complaintTypes(c), complaintDetails(c), STATUS[c.status] || c.status, complaintResolution(c),
        complaintResolvedBy(c), complaintCompensation(c), c.primary.reportedByUserName,
      ])));
  return [head, ...rows];
};

/** Statistics-only CSV (one row per branch). */
export const branchStatsCsvRows = (problems: Problem[]): (string | number)[][] => {
  const totalComplaints = computeStats(problems).total;
  return [
  ['الفرع', 'إجمالي الشكاوى', 'نسبة من كل الشكاوى %', 'عدد العملاء', 'مفتوحة', 'تم حلها', 'عملاء تكررت مشاكلهم', 'مرات ماطلبتش', 'أكثر نوع مشكلة', 'عدده'],
  ...splitByBranch(problems).map(({ branch, stats: s }) => [
    branch, s.total, pct(s.total, totalComplaints), s.customers, s.open, s.resolved,
    s.repeatCustomers, s.denials, s.topTypes[0]?.label || '-', s.topTypes[0]?.count || 0,
  ]),
  ];
};

/** CSV: "ماطلبتش" per cashier (the employee who took the order). */
export const takerDenialCsvRows = (problems: Problem[]): (string | number)[][] => [
  ['الموظف (الكاشير)', 'عدد مرات ماطلبتش', 'رقم اتسجل غلط', 'رقم قديم ماتمسحش', 'نسبة من الإجمالي %', 'الفروع'],
  ...denialStatsByTaker(problems).map((t) => [t.taker, t.total, t.wrong, t.stale, t.share, t.branches.join('، ')]),
];

/** PDF: cover metrics → branch comparison (call center is one of the rows) → "ماطلبتش" per cashier → problem types → one section per branch. */
export const buildCustomerProblemsPdf = (problems: Problem[], branch: string, subtitle: string): StructuredPdfReport => {
  const scoped = filterByBranch(problems, branch);
  const sections = splitByBranch(scoped);
  const all = computeStats(scoped);
  const dualKeys = dualCustomerKeys(scoped);
  const dualCount = new Set(scoped.map(customerKeyOf).filter((k) => dualKeys.has(k))).size;
  const takers = denialStatsByTaker(scoped);
  const title = branch === ALL_BRANCHES ? 'تقرير مشاكل كل عميل — مقسّم حسب الفرع' : `تقرير مشاكل كل عميل — ${isCallCenterBranch(branch) ? branch : `فرع ${branch}`}`;

  const out: StructuredPdfReport['sections'] = [];
  if (branch === ALL_BRANCHES) {
    out.push({
      title: 'مقارنة الفروع',
      note: 'الكول سنتر ظاهر كفرع مستقل: كل خطأ سببه الكول سنتر بيتحسب عليه، وكل مشكلة سببها المطعم بتتحسب على فرعها. الأرقام بتعد الشكاوى: الشكوى الواحدة اللي فيها أكتر من نوع مشكلة بتتحسب مرة واحدة. «تكررت مشاكلهم» = عملاء عندهم شكويين أو أكتر (أوردرات مختلفة) في نفس الصف. الفروع مرتبة من الأكثر شكاوى للأقل.',
      headers: ['الفرع', 'الشكاوى', 'من الإجمالي', 'العملاء', 'مفتوحة', 'تم حلها', 'تكررت مشاكلهم', 'مرات ماطلبتش', 'أكثر نوع مشكلة'],
      rows: sections.map(({ branch: b, stats: s }) => [b, s.total, `${pct(s.total, all.total)}%`, s.customers, s.open, s.resolved, s.repeatCustomers, s.denials, s.topTypes[0] ? `${s.topTypes[0].label} (${s.topTypes[0].count})` : '-']),
    });
  }
  if (takers.length) {
    out.push({
      title: 'ماطلبتش — عدد المرات لكل موظف أخد الأوردر',
      note: 'كل مرة العميل بيقول فيها «ماطلبتش» بتتحسب على الكاشير اللي سجّل الأوردر (TAKER). «رقم اتسجل غلط» = تسجيل غلط، «رقم قديم ماتمسحش» = إهمال في تحديث أرقام العميل.',
      headers: ['الموظف (الكاشير)', 'عدد مرات ماطلبتش', 'رقم اتسجل غلط', 'رقم قديم ماتمسحش', 'من الإجمالي', 'الفروع'],
      rows: takers.map((t) => [t.taker, t.total, t.wrong, t.stale, `${t.share}%`, t.branches.join('، ') || '-']),
    });
  }
  out.push({
    title: 'أنواع المشاكل الأكثر تكراراً',
    note: `كل نوع بيتعد لوحده: الشكوى اللي فيها نوعين بتتحسب في النوعين، فمجموع الأنواع ممكن يزيد عن عدد الشكاوى (${all.total}) ومجموع النسب عن 100%.`,
    headers: ['نوع المشكلة', 'العدد', 'النسبة'],
    rows: all.topTypes.slice(0, 10).map((t) => [t.label, t.count, `${t.pct}%`]),
  });
  sections.forEach(({ branch: b, problems: items, stats: s }) => {
    const isCc = isCallCenterBranch(b);
    const ccSplit = isCc ? callCenterByOrderBranch(items) : [];
    out.push({
      title: isCc ? `${b} — ${s.total} شكوى · ${s.customers} عميل` : `فرع ${b} — ${s.total} شكوى · ${s.customers} عميل`,
      note: `مفتوحة ${s.open} · تم حلها ${s.resolved} · عملاء تكررت مشاكلهم ${s.repeatCustomers}${s.denials ? ` · ماطلبتش ${s.denials}` : ''}`
        + (isCc && ccSplit.length ? ` · على أوردرات: ${ccSplit.map((x) => `${x.branch} (${x.count})`).join('، ')}` : '')
        + (s.topTypes.length ? ` · الأكثر: ${s.topTypes.slice(0, 3).map((t) => `${t.label} (${t.count})`).join('، ')}` : ''),
      headers: ['العميل', 'الهاتف', isCc ? 'شكاويه' : 'شكاويه بالفرع', 'التاريخ', 'الأوردر', 'فرع الأوردر', 'الكاشير', 'نوع المشكلة', 'التفاصيل', 'الحالة', 'الحل', 'التعويض', 'سُجلت بواسطة'],
      rows: groupCustomers(items).flatMap((g) =>
        [...g.items].sort(byNewest).map((c) => [
          g.name, g.phone, g.items.length, when(c.createdAt), c.primary.orderNumber, orderBranchOf(c.primary), complaintTaker(c) || '-', complaintTypes(c),
          complaintDetails(c) || 'بدون تفاصيل', STATUS[c.status] || c.status, complaintResolution(c) || '-',
          complaintCompensation(c) || '-', c.primary.reportedByUserName,
        ])),
    });
  });

  const topTaker = takers.find((t) => t.taker !== NO_TAKER_LABEL) || takers[0];
  return {
    title,
    subtitle,
    metrics: [
      { label: 'إجمالي الشكاوى', value: all.total },
      { label: 'العملاء أصحاب الشكاوى', value: all.customers },
      { label: 'شكاوى المطعم / الفرع', value: all.restaurant },
      { label: 'شكاوى الكول سنتر', value: all.callCenter },
      { label: 'مرات «ماطلبتش»', value: all.denials },
      { label: 'أكثر موظف ماطلبتش', value: topTaker ? `${topTaker.taker} (${topTaker.total})` : '-' },
      { label: 'مفتوحة', value: all.open },
      { label: 'تم حلها', value: all.resolved },
      { label: 'عملاء تكررت مشاكلهم', value: all.repeatCustomers },
      { label: 'عملاء من الجهتين', value: dualCount },
    ],
    sections: out,
  };
};
