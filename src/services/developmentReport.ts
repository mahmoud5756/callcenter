import type { CustomerCall, Order, Problem } from '../types';
import { normalizePhoneNumber } from './algorithms';
import { formatCompensationType } from './compensationHelpers';
import { groupProblems } from './problemGroups';
import { cleanBranchName, formatProblemType } from './problemLabels';

/* ───────────────────────── thresholds ───────────────────────── */

export interface Thresholds {
  /** % of a branch's orders that complained about one category before we raise an action */
  categoryRate: number;
  /** a branch needs at least this many orders in the period before its rate is trusted */
  minBranchOrders: number;
  /** a category that is >= this % of a branch's complaints is flagged even under the rate limit */
  dominantShare: number;
  dominantMin: number;
  /** item complaint rate (% of the orders that contained it) */
  itemRate: number;
  itemMinOrders: number;
  /** call-center errors per taker */
  takerMinErrors: number;
  takerRate: number;
  /** open complaints older than this many hours break the SLA */
  slaHours: number;
  openOverSla: number;
  pendingComp: number;
  /** a weekday/hour slot is "peak" when its delay/cold rate is this many times the overall rate */
  peakRatio: number;
  peakMinOrders: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  categoryRate: 3, minBranchOrders: 20, dominantShare: 40, dominantMin: 4,
  itemRate: 8, itemMinOrders: 10, takerMinErrors: 3, takerRate: 2,
  slaHours: 48, openOverSla: 3, pendingComp: 5, peakRatio: 1.5, peakMinOrders: 15,
};

export const THRESHOLD_LABEL: Record<keyof Thresholds, string> = {
  categoryRate: 'حدّ شكاوى النوع الواحد في الفرع (% من أوردراته)',
  minBranchOrders: 'أقل عدد أوردرات للفرع عشان نحسب معدّله',
  dominantShare: 'نوع مشكلة يمثّل (% من شكاوى الفرع) يتنبّه له',
  dominantMin: 'أقل عدد شكاوى للتنبيه على النوع المسيطر',
  itemRate: 'حدّ شكاوى الصنف (% من الأوردرات اللي فيها الصنف)',
  itemMinOrders: 'أقل مرات بيع للصنف عشان نحكم عليه',
  takerMinErrors: 'أقل عدد أخطاء للموظف للتنبيه',
  takerRate: 'حدّ أخطاء الموظف (% من أوردراته)',
  slaHours: 'مهلة حل الشكوى (ساعات)',
  openOverSla: 'عدد المفتوح المتأخر اللي يستدعي تنبيه',
  pendingComp: 'عدد التعويضات المعلّقة اللي يستدعي تنبيه',
  peakRatio: 'الذروة = كام ضعف المعدل العام',
  peakMinOrders: 'أقل أوردرات في اليوم/الساعة عشان نحسبها ذروة',
};

/* ───────────────────────── categories ───────────────────────── */

export type CategoryId = 'packaging' | 'cold_quality' | 'missing_wrong' | 'delay' | 'quantity_bill' | 'other';

export const CATEGORY_LABEL: Record<CategoryId, string> = {
  packaging: 'تغليف', cold_quality: 'أكل بارد / جودة', missing_wrong: 'صنف ناقص أو غلط',
  delay: 'تأخير', quantity_bill: 'كمية أو فاتورة', other: 'أخرى',
};

const CATEGORY_RECOMMENDATION: Record<CategoryId, string> = {
  packaging: 'راجع المورّد وخامة التغليف',
  cold_quality: 'راجع زمن التسليم للدليفري وجودة التجهيز',
  missing_wrong: 'فعّل مراجعة الأوردر (checklist) قبل إقفال الكيس',
  delay: 'راجع توزيع العمالة على الورديات وقت الضغط',
  quantity_bill: 'راجع حجم الحصص ومطابقة الفاتورة',
  other: 'راجع تفاصيل الشكاوى',
};

const CATEGORY_OF: Record<string, CategoryId> = {
  packaging: 'packaging', packaging_issue: 'packaging',
  food_cold: 'cold_quality', food_quality: 'cold_quality',
  missing_item: 'missing_wrong', item_missing: 'missing_wrong', wrong_item: 'missing_wrong', item_wrong: 'missing_wrong',
  addon_missed: 'missing_wrong', removal_missed: 'missing_wrong', mismatched_order: 'missing_wrong',
  delay: 'delay', preparation_delay: 'delay',
  insufficient_quantity: 'quantity_bill', bill_issue: 'quantity_bill',
};
export const categoryOf = (type: string): CategoryId => CATEGORY_OF[type] || 'other';
const PEAK_TYPES = new Set(['delay', 'preparation_delay', 'food_cold']);
const OPEN_STATUSES = new Set(['open', 'escalated', 'in_progress', 'pending_compensation']);

/* ───────────────────────── dates ───────────────────────── */

const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const isoDay = (iso?: string) => (iso ? ymd(new Date(iso)) : '');
export const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const branchOf = (name: string) => cleanBranchName(name);
const r1 = (n: number) => Math.round(n * 10) / 10;
const pctOf = (n: number, d: number) => (d > 0 ? r1((n / d) * 100) : null);

/* ───────────────────────── output types ───────────────────────── */

export type Trend = 'better' | 'worse' | 'same' | 'unknown';

export interface CategoryStat { id: CategoryId; label: string; orders: number; prevOrders: number; rate: number | null; share: number }
export interface BranchQuality {
  branch: string; orders: number; prevOrders: number;
  complaints: number; complaintOrders: number; prevComplaintOrders: number;
  rate: number | null; prevRate: number | null; delta: number | null; trend: Trend;
  categories: CategoryStat[]; top?: CategoryStat;
}
export interface TypeTrend { source: 'restaurant' | 'call_center'; type: string; label: string; cur: number; prev: number; change: number | null; trend: Trend }
export interface ItemStat { name: string; sold: number; complaintOrders: number; rate: number; verdict: 'real' | 'volume' | 'watch' }
export interface SlotStat { label: string; orders: number; issues: number; rate: number | null; peak: boolean }
export interface TakerStat { name: string; errors: number; orders: number; rate: number | null; topType: string }
export interface OpenTicket { id: string; customer: string; phone: string; branch: string; type: string; ageHours: number; status: string }
export interface RepeatCustomer { name: string; phone: string; tickets: number; branches: string[] }
export interface VoiceNote { text: string; customer: string; branch: string; rating?: number; agent: string }

export type Severity = 'high' | 'medium' | 'low';
export interface ActionItem { key: string; rule: string; severity: Severity; branch?: string; title: string; detail: string; impact: number }

export interface DevelopmentReport {
  period: { days: number; from: string; to: string; prevFrom: string; prevTo: string; coverageOk: boolean; earliestOrder: string | null };
  totals: { orders: number; prevOrders: number; complaintOrders: number; prevComplaintOrders: number; rate: number | null; prevRate: number | null; trend: Trend; tickets: number; prevTickets: number };
  branches: BranchQuality[];
  best?: BranchQuality; worst?: BranchQuality;
  typeTrends: TypeTrend[];
  items: ItemStat[];
  itemsLinked: number;
  weekdays: SlotStat[]; hours: SlotStat[]; peakOverallRate: number | null;
  callCenter: { total: number; prevTotal: number; types: TypeTrend[]; takers: TakerStat[]; unlinked: number };
  resolution: {
    tickets: number; resolved: number; open: number; avgHours: number | null; medianHours: number | null;
    overSla: OpenTicket[];
    compPending: number; compDone: number; topCompensation: { label: string; count: number }[];
    repeatCustomers: RepeatCustomer[];
  };
  voice: { avgRating: number | null; rated: number; best: VoiceNote[]; worst: VoiceNote[] };
  actions: ActionItem[];
  priorities: ActionItem[];
}

export interface DevInput {
  orders: Order[]; problems: Problem[]; calls: CustomerCall[];
  days: number; now?: Date; thresholds?: Partial<Thresholds>;
}

const trendOf = (cur: number | null, prev: number | null, eps = 0.3): Trend => {
  if (cur === null || prev === null) return 'unknown';
  const d = cur - prev;
  return Math.abs(d) < eps ? 'same' : d < 0 ? 'better' : 'worse';
};

/* ───────────────────────── main ───────────────────────── */

export const buildDevelopmentReport = (input: DevInput): DevelopmentReport => {
  const T: Thresholds = { ...DEFAULT_THRESHOLDS, ...(input.thresholds || {}) };
  const now = input.now || new Date();
  const days = Math.max(1, input.days);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const from = ymd(addDays(today, -(days - 1)));
  const to = ymd(today);
  const prevTo = ymd(addDays(today, -days));
  const prevFrom = ymd(addDays(today, -(2 * days - 1)));
  const inCur = (d: string) => d >= from && d <= to;
  const inPrev = (d: string) => d >= prevFrom && d <= prevTo;

  const allOrders = input.orders;
  const ordersById = new Map(allOrders.map((o) => [o.id, o]));
  const valid = allOrders.filter((o) => !o.isVoid);
  const curOrders = valid.filter((o) => inCur(o.orderDate));
  const prevOrders = valid.filter((o) => inPrev(o.orderDate));
  const earliest = allOrders.reduce<string | null>((m, o) => (o.orderDate && (!m || o.orderDate < m) ? o.orderDate : m), null);

  const curProblems = input.problems.filter((p) => inCur(isoDay(p.createdAt)));
  const prevProblems = input.problems.filter((p) => inPrev(isoDay(p.createdAt)));
  const restCur = curProblems.filter((p) => p.source === 'restaurant');
  const restPrev = prevProblems.filter((p) => p.source === 'restaurant');
  const ccCur = curProblems.filter((p) => p.source === 'call_center');
  const ccPrev = prevProblems.filter((p) => p.source === 'call_center');

  /* ── 2. branch quality ── */
  const countOrdersBy = (list: Order[]) => { const m = new Map<string, number>(); list.forEach((o) => m.set(branchOf(o.branchName), (m.get(branchOf(o.branchName)) || 0) + 1)); return m; };
  const curOrdersBy = countOrdersBy(curOrders);
  const prevOrdersBy = countOrdersBy(prevOrders);

  // distinct (order) per branch, and per branch+category, so one angry order with three rows counts once
  const complaintSets = (list: Problem[]) => {
    const all = new Map<string, Set<string>>();
    const cat = new Map<string, Set<string>>();
    const rows = new Map<string, number>();
    list.forEach((p) => {
      const b = branchOf(p.branchName);
      const oid = p.orderId || `p:${p.id}`;
      if (!all.has(b)) all.set(b, new Set());
      all.get(b)!.add(oid);
      rows.set(b, (rows.get(b) || 0) + 1);
      const k = `${b}|${categoryOf(p.type)}`;
      if (!cat.has(k)) cat.set(k, new Set());
      cat.get(k)!.add(oid);
    });
    return { all, cat, rows };
  };
  const cs = complaintSets(restCur);
  const ps = complaintSets(restPrev);

  const branchNames = Array.from(new Set([...curOrdersBy.keys(), ...cs.all.keys()]));
  const CATS: CategoryId[] = ['packaging', 'cold_quality', 'missing_wrong', 'delay', 'quantity_bill', 'other'];
  const branches: BranchQuality[] = branchNames.map((branch) => {
    const orders = curOrdersBy.get(branch) || 0;
    const pOrders = prevOrdersBy.get(branch) || 0;
    const complaintOrders = cs.all.get(branch)?.size || 0;
    const prevComplaintOrders = ps.all.get(branch)?.size || 0;
    const rate = pctOf(complaintOrders, orders);
    const prevRate = pctOf(prevComplaintOrders, pOrders);
    const categories: CategoryStat[] = CATS.map((id) => {
      const n = cs.cat.get(`${branch}|${id}`)?.size || 0;
      return { id, label: CATEGORY_LABEL[id], orders: n, prevOrders: ps.cat.get(`${branch}|${id}`)?.size || 0, rate: pctOf(n, orders), share: Math.round(complaintOrders ? (n / complaintOrders) * 100 : 0) };
    }).filter((c) => c.orders > 0 || c.prevOrders > 0).sort((a, b) => b.orders - a.orders);
    return {
      branch, orders, prevOrders: pOrders, complaints: cs.rows.get(branch) || 0, complaintOrders, prevComplaintOrders,
      rate, prevRate, delta: rate !== null && prevRate !== null ? r1(rate - prevRate) : null, trend: trendOf(rate, prevRate),
      categories, top: categories.find((c) => c.id !== 'other') || categories[0],
    };
  }).sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.complaintOrders - a.complaintOrders);

  const trusted = branches.filter((b) => b.rate !== null && b.orders >= T.minBranchOrders);
  const best = trusted.length >= 2 ? [...trusted].sort((a, b) => a.rate! - b.rate!)[0] : undefined;
  const worst = trusted.length >= 2 ? [...trusted].sort((a, b) => b.rate! - a.rate!)[0] : undefined;

  const totalComplaintOrders = Array.from(cs.all.values()).reduce((s, x) => s + x.size, 0);
  const totalPrevComplaintOrders = Array.from(ps.all.values()).reduce((s, x) => s + x.size, 0);
  const totRate = pctOf(totalComplaintOrders, curOrders.length);
  const totPrevRate = pctOf(totalPrevComplaintOrders, prevOrders.length);

  /* ── 1. comparison by type ── */
  const typeMap = new Map<string, TypeTrend>();
  const bump = (p: Problem, k: 'cur' | 'prev') => {
    const key = `${p.source}|${formatProblemType(p.type)}`; // synonyms (packaging / packaging_issue) share one label
    if (!typeMap.has(key)) typeMap.set(key, { source: p.source, type: p.type, label: formatProblemType(p.type), cur: 0, prev: 0, change: null, trend: 'unknown' });
    typeMap.get(key)![k]++;
  };
  curProblems.forEach((p) => bump(p, 'cur'));
  prevProblems.forEach((p) => bump(p, 'prev'));
  const typeTrends = Array.from(typeMap.values()).map((t) => ({
    ...t,
    change: t.prev > 0 ? Math.round(((t.cur - t.prev) / t.prev) * 100) : null,
    trend: (t.prev === 0 && t.cur === 0 ? 'same' : t.cur === t.prev ? 'same' : t.cur < t.prev ? 'better' : 'worse') as Trend,
  })).sort((a, b) => b.cur - a.cur || b.prev - a.prev);

  /* ── 2b. menu items ── */
  const sold = new Map<string, number>();
  curOrders.forEach((o) => new Set((o.items || []).map((i) => (i.itemName || '').trim()).filter(Boolean)).forEach((n) => sold.set(n, (sold.get(n) || 0) + 1)));
  const complaintOrderIds = new Set(restCur.map((p) => p.orderId).filter(Boolean));
  const linked = Array.from(complaintOrderIds).map((id) => ordersById.get(id)).filter((o): o is Order => !!o && !o.isVoid && inCur(o.orderDate));
  const complaintsByItem = new Map<string, number>();
  linked.forEach((o) => new Set((o.items || []).map((i) => (i.itemName || '').trim()).filter(Boolean)).forEach((n) => complaintsByItem.set(n, (complaintsByItem.get(n) || 0) + 1)));
  const baseline = curOrders.length ? (linked.length / curOrders.length) * 100 : 0;
  const items: ItemStat[] = Array.from(complaintsByItem.entries()).map(([name, c]) => {
    const s = sold.get(name) || c;
    const rate = r1((c / s) * 100);
    const real = s >= T.itemMinOrders && c >= 2 && rate >= T.itemRate && rate >= baseline * 1.5;
    return { name, sold: s, complaintOrders: c, rate, verdict: (real ? 'real' : c >= 3 && rate < baseline * 1.5 ? 'volume' : 'watch') as ItemStat['verdict'] };
  }).filter((i) => i.complaintOrders >= 2).sort((a, b) => (a.verdict === 'real' ? 0 : 1) - (b.verdict === 'real' ? 0 : 1) || b.rate - a.rate || b.complaintOrders - a.complaintOrders).slice(0, 12);

  /* ── 2c. peak days / hours (delay + cold) ── */
  const wd = WEEKDAYS.map((label) => ({ label, orders: 0, issues: 0 }));
  const hrs = new Map<number, { orders: number; issues: number }>();
  const slotOf = (o: Order) => ({ day: new Date(`${o.orderDate}T00:00:00`).getDay(), hour: parseInt((o.orderTime || '').split(':')[0], 10) });
  curOrders.forEach((o) => {
    const { day, hour } = slotOf(o);
    if (!Number.isNaN(day)) wd[day].orders++;
    if (!Number.isNaN(hour)) { const h = hrs.get(hour) || { orders: 0, issues: 0 }; h.orders++; hrs.set(hour, h); }
  });
  const peakOrderIds = new Set(restCur.filter((p) => PEAK_TYPES.has(p.type)).map((p) => p.orderId).filter(Boolean));
  let peakIssues = 0;
  peakOrderIds.forEach((id) => {
    const o = ordersById.get(id);
    if (!o || o.isVoid || !inCur(o.orderDate)) return;
    const { day, hour } = slotOf(o);
    peakIssues++;
    if (!Number.isNaN(day)) wd[day].issues++;
    if (!Number.isNaN(hour)) { const h = hrs.get(hour); if (h) h.issues++; }
  });
  const peakOverallRate = pctOf(peakIssues, curOrders.length);
  const mkSlot = (label: string, orders: number, issues: number): SlotStat => {
    const rate = pctOf(issues, orders);
    return { label, orders, issues, rate, peak: !!(rate !== null && peakOverallRate && orders >= T.peakMinOrders && issues >= 3 && rate >= peakOverallRate * T.peakRatio) };
  };
  const weekdays = wd.map((d) => mkSlot(d.label, d.orders, d.issues));
  const hours = Array.from(hrs.entries()).sort((a, b) => a[0] - b[0]).map(([h, v]) => mkSlot(`${pad(h)}:00`, v.orders, v.issues));

  /* ── 3. call center ── */
  const ccTypeMap = new Map<string, TypeTrend>();
  const ccBump = (p: Problem, k: 'cur' | 'prev') => {
    const ck = formatProblemType(p.type);
    if (!ccTypeMap.has(ck)) ccTypeMap.set(ck, { source: 'call_center', type: p.type, label: formatProblemType(p.type), cur: 0, prev: 0, change: null, trend: 'unknown' });
    ccTypeMap.get(ck)![k]++;
  };
  ccCur.forEach((p) => ccBump(p, 'cur'));
  ccPrev.forEach((p) => ccBump(p, 'prev'));
  const ccTypes = Array.from(ccTypeMap.values()).map((t) => ({ ...t, change: t.prev > 0 ? Math.round(((t.cur - t.prev) / t.prev) * 100) : null, trend: (t.cur === t.prev ? 'same' : t.cur < t.prev ? 'better' : 'worse') as Trend })).sort((a, b) => b.cur - a.cur);

  const takenBy = new Map<string, number>();
  curOrders.forEach((o) => { const n = (o.takerName || '').trim(); if (n) takenBy.set(n, (takenBy.get(n) || 0) + 1); });
  const takerErr = new Map<string, { orders: Set<string>; types: Map<string, number> }>();
  let unlinked = 0;
  ccCur.forEach((p) => {
    const o = ordersById.get(p.orderId);
    const name = (o?.takerName || '').trim();
    if (!name) { unlinked++; return; }
    if (!takerErr.has(name)) takerErr.set(name, { orders: new Set(), types: new Map() });
    const t = takerErr.get(name)!;
    t.orders.add(p.orderId || p.id);
    t.types.set(p.type, (t.types.get(p.type) || 0) + 1);
  });
  const takers: TakerStat[] = Array.from(takerErr.entries()).map(([name, v]) => {
    const top = Array.from(v.types.entries()).sort((a, b) => b[1] - a[1])[0];
    return { name, errors: v.orders.size, orders: takenBy.get(name) || 0, rate: pctOf(v.orders.size, takenBy.get(name) || 0), topType: top ? formatProblemType(top[0]) : '-' };
  }).sort((a, b) => b.errors - a.errors);

  /* ── 4. speed & cost ── */
  const tickets = groupProblems(curProblems);
  const prevTickets = groupProblems(prevProblems);
  const ticketOpen = (items: Problem[]) => items.some((i) => OPEN_STATUSES.has(i.status));
  const hoursList: number[] = [];
  let resolved = 0;
  const overSla: OpenTicket[] = [];
  let openCount = 0;
  tickets.forEach((t) => {
    const created = new Date(t.items[0].createdAt).getTime();
    if (ticketOpen(t.items)) {
      openCount++;
      const age = (now.getTime() - created) / 3600000;
      if (age > T.slaHours) overSla.push({ id: t.id, customer: t.primary.customerName, phone: t.primary.customerPhone, branch: branchOf(t.primary.branchName), type: formatProblemType(t.primary.type), ageHours: Math.round(age), status: t.primary.status });
    } else {
      resolved++;
      const doneAt = t.items.map((i) => (i.resolvedAt ? new Date(i.resolvedAt).getTime() : 0)).reduce((a, b) => Math.max(a, b), 0);
      if (doneAt > created) hoursList.push((doneAt - created) / 3600000);
    }
  });
  overSla.sort((a, b) => b.ageHours - a.ageHours);
  const sorted = [...hoursList].sort((a, b) => a - b);
  const median = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : null;

  let compPending = 0; let compDone = 0;
  const compCount = new Map<string, number>();
  tickets.forEach((t) => {
    const c = t.compItem;
    if (!c) return;
    if (c.compensationStatus === 'compensated' || c.status === 'compensated') compDone++; else compPending++;
    const label = (c.compensationDetails || '').trim() || formatCompensationType(c.compensationType);
    if (label) compCount.set(label, (compCount.get(label) || 0) + 1);
  });

  const perCustomer = new Map<string, { name: string; phone: string; n: number; branches: Set<string> }>();
  tickets.forEach((t) => {
    const key = normalizePhoneNumber(t.primary.customerPhone) || t.primary.customerPhone || t.primary.customerName;
    const c = perCustomer.get(key) || { name: t.primary.customerName, phone: t.primary.customerPhone, n: 0, branches: new Set<string>() };
    c.n++; c.branches.add(branchOf(t.primary.branchName));
    perCustomer.set(key, c);
  });
  const repeatCustomers: RepeatCustomer[] = Array.from(perCustomer.values()).filter((c) => c.n >= 2)
    .map((c) => ({ name: c.name, phone: c.phone, tickets: c.n, branches: Array.from(c.branches) })).sort((a, b) => b.tickets - a.tickets).slice(0, 15);

  /* ── 5. customer voice (staff-entered; not direct CSAT) ── */
  const rated = curOrders.filter((o) => typeof o.customerRating === 'number' && o.customerRating! > 0);
  const avgRating = rated.length ? r1(rated.reduce((s, o) => s + (o.customerRating || 0), 0) / rated.length) : null;
  const curCalls = input.calls.filter((c) => inCur(isoDay(c.createdAt)));
  const note = (c: CustomerCall): VoiceNote | null => {
    const text = ((c.callResult === 'problem' ? c.problemDetails : '') || c.notes || '').trim();
    if (!text || text === 'بدون تفاصيل') return null;
    const o = ordersById.get(c.orderId);
    return { text, customer: c.customerName, branch: o ? branchOf(o.branchName) : '-', rating: o?.customerRating, agent: c.userName };
  };
  const best5 = curCalls.filter((c) => c.callResult === 'tamam').map((c) => note(c)).filter((n): n is VoiceNote => !!n).sort((a, b) => (b.rating || 0) - (a.rating || 0)).slice(0, 5);
  const worst5 = curCalls.filter((c) => c.callResult === 'problem').map((c) => note(c)).filter((n): n is VoiceNote => !!n).sort((a, b) => (a.rating || 9) - (b.rating || 9)).slice(0, 5);

  /* ── 6. rule-based actions ── */
  const actions: ActionItem[] = [];
  const sev = (value: number, limit: number): Severity => (value >= limit * 2 ? 'high' : value >= limit * 1.4 ? 'medium' : 'low');

  branches.forEach((b) => {
    if (b.orders < T.minBranchOrders) return;
    b.categories.forEach((c) => {
      if (c.id === 'other') return;
      const hitRate = c.rate !== null && c.rate >= T.categoryRate && c.orders >= 2;
      const hitShare = c.share >= T.dominantShare && c.orders >= T.dominantMin;
      if (!hitRate && !hitShare) return;
      actions.push({
        key: `cat:${c.id}:${b.branch}`, rule: 'category', branch: b.branch,
        severity: hitRate ? sev(c.rate!, T.categoryRate) : 'low',
        title: `فرع ${b.branch}: شكاوى ${c.label} ${c.rate}% من أوردراته (${c.orders} أوردر) — ${CATEGORY_RECOMMENDATION[c.id]}`,
        detail: `${c.share}% من شكاوى الفرع في الفترة دي. ${b.prevOrders ? `الفترة اللي قبلها: ${c.prevOrders} أوردر.` : ''}`.trim(),
        impact: c.orders,
      });
    });
  });
  items.filter((i) => i.verdict === 'real').forEach((i) => actions.push({
    key: `item:${i.name}`, rule: 'item', severity: sev(i.rate, T.itemRate),
    title: `صنف «${i.name}»: ${i.rate}% من أوردراته اتشتكى منها — راجع وصفته وتجهيزه`,
    detail: `اتباع في ${i.sold} أوردر، ${i.complaintOrders} منهم فيهم شكوى (المتوسط العام ${r1(baseline)}%).`, impact: i.complaintOrders,
  }));
  const bestSlot = (list: SlotStat[]) => list.filter((s) => s.peak).sort((a, b) => (b.rate || 0) - (a.rate || 0))[0];
  const pd = bestSlot(weekdays); const ph = bestSlot(hours);
  if (pd || ph) {
    actions.push({
      key: `peak:${pd?.label || '-'}:${ph?.label || '-'}`, rule: 'peak', severity: 'medium',
      title: `ضغط تشغيل${pd ? ` يوم ${pd.label}` : ''}${ph ? ` حوالي الساعة ${ph.label}` : ''}: تأخير/أكل بارد فوق ${T.peakRatio}× المعدل العام — زوّد العمالة أو الدليفري وقت الذروة`,
      detail: `${pd ? `يوم ${pd.label}: ${pd.rate}% (${pd.issues} من ${pd.orders}). ` : ''}${ph ? `الساعة ${ph.label}: ${ph.rate}% (${ph.issues} من ${ph.orders}).` : ''}`.trim(),
      impact: (pd?.issues || 0) + (ph?.issues || 0),
    });
  }
  takers.forEach((t) => {
    if (t.errors < T.takerMinErrors || !(t.rate !== null && t.rate >= T.takerRate)) return;
    actions.push({
      key: `taker:${t.name}`, rule: 'taker', severity: sev(t.rate, T.takerRate),
      title: `الموظف ${t.name}: ${t.errors} أوردر اتسجل غلط (${t.rate}% من أوردراته) — تدريب موجّه على «${t.topType}»`,
      detail: `أخد ${t.orders} أوردر في الفترة دي.`, impact: t.errors,
    });
  });
  if (overSla.length >= T.openOverSla) {
    actions.push({
      key: 'sla:open', rule: 'sla', severity: overSla.length >= T.openOverSla * 3 ? 'high' : 'medium',
      title: `${overSla.length} شكوى مفتوحة عدّت ${T.slaHours} ساعة — اقفلها أو صعّدها النهاردة`,
      detail: `أقدمهم بقاله ${overSla[0].ageHours} ساعة (${overSla[0].customer}، فرع ${overSla[0].branch}).`, impact: overSla.length,
    });
  }
  if (compPending >= T.pendingComp) {
    actions.push({
      key: 'comp:pending', rule: 'comp', severity: compPending >= T.pendingComp * 3 ? 'high' : 'medium',
      title: `${compPending} تعويض معلّق لسه متنفّذش — نفّذهم قبل ما العملاء يرجعوا يشتكوا`,
      detail: `المنفّذ في نفس الفترة: ${compDone}.`, impact: compPending,
    });
  }
  if (repeatCustomers.length > 0) {
    actions.push({
      key: 'repeat:customers', rule: 'repeat', severity: repeatCustomers.length >= 5 ? 'medium' : 'low',
      title: `${repeatCustomers.length} عميل اشتكوا أكتر من مرة — تواصل شخصي مع أعلاهم (${repeatCustomers[0].name}: ${repeatCustomers[0].tickets} شكاوى)`,
      detail: 'العميل المتكرر أقرب واحد يخسره المطعم.', impact: repeatCustomers.length,
    });
  }
  const weight: Record<Severity, number> = { high: 3, medium: 2, low: 1 };
  actions.sort((a, b) => weight[b.severity] - weight[a.severity] || b.impact - a.impact);
  const priorities = [...actions].sort((a, b) => b.impact - a.impact || weight[b.severity] - weight[a.severity]).slice(0, 3);

  return {
    period: { days, from, to, prevFrom, prevTo, coverageOk: !!earliest && earliest <= prevFrom, earliestOrder: earliest },
    totals: { orders: curOrders.length, prevOrders: prevOrders.length, complaintOrders: totalComplaintOrders, prevComplaintOrders: totalPrevComplaintOrders, rate: totRate, prevRate: totPrevRate, trend: trendOf(totRate, totPrevRate), tickets: tickets.length, prevTickets: prevTickets.length },
    branches, best, worst, typeTrends, items, itemsLinked: linked.length,
    weekdays, hours, peakOverallRate,
    callCenter: { total: ccCur.length, prevTotal: ccPrev.length, types: ccTypes, takers, unlinked },
    resolution: {
      tickets: tickets.length, resolved, open: openCount, avgHours: hoursList.length ? r1(hoursList.reduce((a, b) => a + b, 0) / hoursList.length) : null,
      medianHours: median === null ? null : r1(median), overSla: overSla.slice(0, 15), compPending, compDone,
      topCompensation: Array.from(compCount.entries()).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count).slice(0, 5),
      repeatCustomers,
    },
    voice: { avgRating, rated: rated.length, best: best5, worst: worst5 },
    actions, priorities,
  };
};

export const TREND_LABEL: Record<Trend, string> = { better: 'تحسّن', worse: 'تراجع', same: 'ثابت', unknown: 'لا بيانات للمقارنة' };

/** Plain-text digest for WhatsApp / e-mail. */
export const reportToText = (r: DevelopmentReport): string => {
  const L: string[] = [];
  L.push(`تقرير التطوير — ${r.period.from} إلى ${r.period.to}`);
  L.push(`المقارنة مع ${r.period.prevFrom} إلى ${r.period.prevTo}`);
  L.push('');
  L.push('أهم 3 حاجات تتصلّح:');
  if (!r.priorities.length) L.push('— مفيش حاجة عدّت حدود التنبيه الحالية.');
  r.priorities.forEach((a, i) => L.push(`${i + 1}. ${a.title}`));
  L.push('');
  L.push(`معدل الشكاوى العام: ${r.totals.rate ?? '-'}% من الأوردرات (${TREND_LABEL[r.totals.trend]}${r.totals.prevRate !== null ? `، كان ${r.totals.prevRate}%` : ''})`);
  if (r.best && r.worst) { L.push(`أفضل فرع: ${r.best.branch} (${r.best.rate}%) · أسوأ فرع: ${r.worst.branch} (${r.worst.rate}%)`); }
  L.push(`شكاوى مفتوحة عدّت مهلة الحل: ${r.resolution.overSla.length}`);
  return L.join('\n');
};
