import React, { useMemo, useState } from 'react';
import { Problem } from '../../types';
import { normalizePhoneNumber } from '../../services/algorithms';
import { formatProblemType } from '../../services/problemLabels';
import { PhoneNumber } from '../common/PhoneNumber';
import {
  ALL_BRANCHES, ProblemStats, branchStatsCsvRows, computeStats, customerProblemsCsvRows, filterByBranch,
  groupCustomers, sharePct, splitByBranch, CustomerBucket, isCallCenterBranch, dualCustomerKeys, orderBranchOf,
  callCenterByOrderBranch, takerDenialCsvRows,
} from '../../services/customerBranchReport';
import { denialStatsByTaker } from '../../services/phoneCorrections';

export const STATUS_LABEL: Record<string, string> = {
  open: 'مفتوحة', escalated: 'مصعّدة للإدارة', in_progress: 'قيد المتابعة',
  resolved_on_call: 'تم الحل في المكالمة', pending_compensation: 'تعويض معلّق',
  compensated: 'تم التعويض', resolved: 'تم الحل', closed: 'مغلقة',
};
export const SOURCE_LABEL: Record<string, string> = { restaurant: 'مطعم / فرع', call_center: 'كول سنتر' };
export const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' }) : '-');
export const noDetails = (d?: string) => (!d || d === 'بدون تفاصيل' ? '' : d);

interface Group { key: string; name: string; phone: string; items: Problem[]; restaurant: number; callCenter: number; }

export const buildGroups = (problems: Problem[]): Group[] => {
  const map = new Map<string, Group>();
  problems.forEach((p) => {
    const key = normalizePhoneNumber(p.customerPhone) || p.customerPhone || p.customerName;
    if (!map.has(key)) map.set(key, { key, name: p.customerName, phone: p.customerPhone, items: [], restaurant: 0, callCenter: 0 });
    const g = map.get(key)!;
    g.items.push(p);
    if (p.source === 'restaurant') g.restaurant++; else g.callCenter++;
  });
  return Array.from(map.values());
};

export const download = (rows: (string | number | undefined)[][], name: string) => {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const blob = new Blob(['\uFEFF' + rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name}-${new Date().toISOString().split('T')[0]}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
};

export const problemRow = (p: Problem) => [
  fmt(p.createdAt), p.orderNumber, p.customerName, p.customerPhone, p.branchName, SOURCE_LABEL[p.source] || p.source,
  formatProblemType(p.type), noDetails(p.details), STATUS_LABEL[p.status] || p.status, p.resolutionNotes, p.resolvedByUserName,
  p.compensationDetails || p.compensationType, p.reportedByUserName, p.oldOrderNumber, p.newOrderNumber,
];
export const HEAD = ['التاريخ', 'الأوردر', 'العميل', 'الهاتف', 'الفرع', 'المصدر', 'نوع المشكلة', 'التفاصيل', 'الحالة', 'تفاصيل الحل', 'تم الحل بواسطة', 'التعويض', 'سجّلها', 'الأوردر القديم', 'الأوردر الجديد'];

export const exportAllProblemsCsv = (problems: Problem[]) => download([HEAD, ...problems.map(problemRow)], 'all-problems');
export const exportDualSourceCsv = (problems: Problem[]) =>
  download([HEAD, ...buildGroups(problems).filter((g) => g.restaurant && g.callCenter).flatMap((g) => g.items.map(problemRow))], 'dual-source-customers');

export const AllProblemsReport: React.FC<{ problems: Problem[] }> = ({ problems }) => {
  const [q, setQ] = useState('');
  const [source, setSource] = useState('all');
  const dualKeys = useMemo(() => new Set(buildGroups(problems).filter((g) => g.restaurant && g.callCenter).map((g) => g.key)), [problems]);
  const rows = useMemo(() => problems
    .filter((p) => (source === 'all' || p.source === source) &&
      (!q || [p.customerName, p.customerPhone, p.orderNumber, p.details, p.resolutionNotes, formatProblemType(p.type)].some((v) => (v || '').includes(q))))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')), [problems, q, source]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <h3 className="font-bold text-slate-900 text-base">سجل كل المشاكل ({rows.length})</h3>
        <div className="flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث..." className="border border-slate-200 rounded-xl px-3 py-2 text-xs" />
          <select value={source} onChange={(e) => setSource(e.target.value)} className="border border-slate-200 rounded-xl px-3 py-2 text-xs bg-white">
            <option value="all">كل المصادر</option><option value="restaurant">مطعم / فرع</option><option value="call_center">كول سنتر</option>
          </select>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-right text-xs min-w-[900px]">
          <thead><tr className="text-slate-500 border-b border-slate-100">
            {['التاريخ', 'الأوردر / العميل', 'الفرع', 'المصدر', 'نوع المشكلة والتفاصيل', 'الحالة', 'تفاصيل الحل'].map((h) => <th key={h} className="p-2 font-bold">{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((p) => {
              const key = normalizePhoneNumber(p.customerPhone) || p.customerPhone || p.customerName;
              return (
                <tr key={p.id} className="border-b border-slate-50 align-top">
                  <td className="p-2 whitespace-nowrap text-slate-500">{fmt(p.createdAt)}</td>
                  <td className="p-2"><div className="font-bold">{p.customerName}</div><div className="text-slate-500">#{p.orderNumber}</div><PhoneNumber phone={p.customerPhone} />
                    {dualKeys.has(key) && <div className="mt-1 inline-block bg-amber-100 text-amber-800 font-bold rounded px-1.5 py-0.5 text-[10px]">⚠ مشاكل من المطعم والكول سنتر</div>}</td>
                  <td className="p-2">{p.branchName}</td>
                  <td className="p-2"><span className={`rounded-full px-2 py-0.5 font-bold ${p.source === 'restaurant' ? 'bg-orange-100 text-orange-800' : 'bg-red-100 text-red-800'}`}>{SOURCE_LABEL[p.source]}</span></td>
                  <td className="p-2 max-w-xs"><div className="font-bold">{formatProblemType(p.type)}</div><div className="whitespace-pre-wrap text-slate-600">{noDetails(p.details) || <span className="text-slate-400 italic">لم تُسجَّل تفاصيل</span>}</div></td>
                  <td className="p-2 whitespace-nowrap">{STATUS_LABEL[p.status] || p.status}</td>
                  <td className="p-2 max-w-xs whitespace-pre-wrap text-emerald-800">{p.resolutionNotes || '-'}{p.resolvedByUserName && <div className="text-slate-500">{p.resolvedByUserName}</div>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <div className="p-8 text-center text-slate-400">لا توجد مشاكل</div>}
      </div>
    </div>
  );
};

export const DualSourceReport: React.FC<{ problems: Problem[] }> = ({ problems }) => {
  const groups = useMemo(() => buildGroups(problems).filter((g) => g.restaurant && g.callCenter).sort((a, b) => b.items.length - a.items.length), [problems]);
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
      <div>
        <h3 className="font-bold text-slate-900 text-base">عملاء عندهم مشاكل من المطعم والكول سنتر ({groups.length})</h3>
        <p className="text-xs text-slate-500 mt-0.5">العميل هنا اتضرر من الفرع وكمان من طريقة التعامل معاه، فهو الأولى بالمتابعة الإدارية.</p>
      </div>
      {groups.length === 0 && <div className="p-8 text-center text-slate-400">مفيش عملاء عندهم مشاكل من الجهتين</div>}
      {groups.map((g) => (
        <div key={g.key} className="border border-amber-200 bg-amber-50/40 rounded-xl p-3 space-y-2">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <div><span className="font-black text-sm">{g.name}</span> <span className="text-xs"><PhoneNumber phone={g.phone} /></span></div>
            <div className="flex gap-2 text-[11px] font-bold">
              <span className="bg-orange-100 text-orange-800 rounded-full px-2 py-0.5">مطعم: {g.restaurant}</span>
              <span className="bg-red-100 text-red-800 rounded-full px-2 py-0.5">كول سنتر: {g.callCenter}</span>
            </div>
          </div>
          {[...g.items].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).map((p) => (
            <div key={p.id} className="text-xs bg-white rounded-lg border border-slate-100 p-2 [overflow-wrap:anywhere]">
              <div className="flex flex-wrap gap-2 items-center">
                <span className={`rounded-full px-2 py-0.5 font-bold ${p.source === 'restaurant' ? 'bg-orange-100 text-orange-800' : 'bg-red-100 text-red-800'}`}>{SOURCE_LABEL[p.source]}</span>
                <span className="font-bold">{formatProblemType(p.type)}</span>
                <span className="text-slate-500">فرع {p.branchName} · #{p.orderNumber} · {fmt(p.createdAt)}</span>
                <span className="mr-auto font-bold">{STATUS_LABEL[p.status] || p.status}</span>
              </div>
              {noDetails(p.details) && <div className="text-slate-600 whitespace-pre-wrap mt-1">{p.details}</div>}
              {p.resolutionNotes && <div className="text-emerald-800 whitespace-pre-wrap mt-1">الحل: {p.resolutionNotes}</div>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};

export const exportCustomerProblemsCsv = (problems: Problem[], branch: string = ALL_BRANCHES) =>
  download(customerProblemsCsvRows(problems, branch), branch === ALL_BRANCHES ? 'customers-problems-by-branch' : `customers-problems-${branch}`);
export const exportBranchStatsCsv = (problems: Problem[]) => download(branchStatsCsvRows(problems), 'branches-problems-stats');
export const exportTakerDenialCsv = (problems: Problem[]) => download(takerDenialCsvRows(problems), 'taker-denials');

const Stat: React.FC<{ label: string; value: React.ReactNode; tone?: string }> = ({ label, value, tone = 'text-slate-900' }) => (
  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
    <div className="text-[11px] text-slate-500 font-bold">{label}</div>
    <div className={`text-xl font-black mt-0.5 ${tone}`}>{value}</div>
  </div>
);

const StatsCards: React.FC<{ stats: ProblemStats }> = ({ stats }) => (
  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-2">
    <Stat label="إجمالي الشكاوى" value={stats.total} />
    <Stat label="العملاء" value={stats.customers} />
    <Stat label="مطعم / فرع" value={stats.restaurant} tone="text-orange-700" />
    <Stat label="كول سنتر" value={stats.callCenter} tone="text-red-700" />
    <Stat label="ماطلبتش" value={stats.denials} tone="text-amber-800" />
    <Stat label="مفتوحة" value={stats.open} tone="text-amber-700" />
    <Stat label="تم حلها" value={stats.resolved} tone="text-emerald-700" />
    <Stat label="تكررت مشاكلهم" value={stats.repeatCustomers} />
    <Stat label="من الجهتين" value={stats.dualCustomers} tone="text-amber-800" />
  </div>
);

const TypeBars: React.FC<{ stats: ProblemStats; limit?: number }> = ({ stats, limit = 6 }) => {
  const top = stats.topTypes.slice(0, limit);
  const max = top[0]?.count || 1;
  if (!top.length) return null;
  return (
    <div className="space-y-1.5">
      {top.map((t) => (
        <div key={t.type} className="flex items-center gap-2 text-xs">
          <div className="w-40 shrink-0 font-bold text-slate-700 truncate" title={t.label}>{t.label}</div>
          <div className="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-red-400" style={{ width: `${Math.max(4, (t.count / max) * 100)}%` }} /></div>
          <div className="w-16 shrink-0 text-slate-500 text-left" dir="ltr">{t.count} · {t.pct}%</div>
        </div>
      ))}
    </div>
  );
};

const CustomerCard: React.FC<{ g: CustomerBucket; dual?: boolean }> = ({ g, dual = false }) => {
  return (
    <details className={`rounded-xl border ${dual ? 'border-amber-300 bg-amber-50/40' : 'border-slate-200'}`}>
      <summary className="cursor-pointer p-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="font-black text-sm">{g.name}</span>
        <span className="font-mono text-slate-500" dir="ltr">{g.phone}</span>
        <span className="bg-slate-100 rounded-full px-2 py-0.5 font-bold">{g.items.length} شكوى</span>
        <span className="bg-orange-100 text-orange-800 rounded-full px-2 py-0.5 font-bold">مطعم: {g.restaurant}</span>
        <span className="bg-red-100 text-red-800 rounded-full px-2 py-0.5 font-bold">كول سنتر: {g.callCenter}</span>
        {dual && <span className="bg-amber-200 text-amber-900 rounded-full px-2 py-0.5 font-bold">⚠ من الجهتين</span>}
      </summary>
      <div className="p-3 pt-0 space-y-2">
        {[...g.items].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).map((c) => {
          const p = c.primary;
          const details = Array.from(new Set(c.items.map((i) => noDetails(i.details)).filter(Boolean))).join(' / ');
          const resolution = Array.from(new Set(c.items.map((i) => (i.resolutionNotes || '').trim()).filter(Boolean))).join(' / ');
          const taker = c.items.find((i) => i.takerName)?.takerName;
          return (
            <div key={c.id} className="text-xs bg-white rounded-lg border border-slate-100 p-2 [overflow-wrap:anywhere]">
              <div className="flex flex-wrap gap-2 items-center">
                <span className={`rounded-full px-2 py-0.5 font-bold ${c.source === 'restaurant' ? 'bg-orange-100 text-orange-800' : 'bg-red-100 text-red-800'}`}>{SOURCE_LABEL[c.source]}</span>
                {c.types.map((t) => <span key={t} className="rounded-full bg-slate-100 px-2 py-0.5 font-bold">{formatProblemType(t)}</span>)}
                <span className="text-slate-500">#{p.orderNumber} · {orderBranchOf(p)} · {fmt(c.createdAt)}</span>
                {taker && <span className="text-slate-500">الكاشير: <b className="text-slate-700">{taker}</b></span>}
                <span className="mr-auto font-bold">{STATUS_LABEL[c.status] || c.status}</span>
              </div>
              {details && <div className="text-slate-600 whitespace-pre-wrap mt-1">{details}</div>}
              {resolution && <div className="text-emerald-800 whitespace-pre-wrap mt-1">الحل: {resolution}</div>}
            </div>
          );
        })}
      </div>
    </details>
  );
};

interface CustomerReportProps { problems: Problem[]; branch: string; onBranchChange: (branch: string) => void }

export const CustomerProblemsReport: React.FC<CustomerReportProps> = ({ problems, branch, onBranchChange }) => {
  const [onlyDual, setOnlyDual] = useState(false);
  const [q, setQ] = useState('');
  const [view, setView] = useState<'split' | 'flat'>('split');

  const allBranchSections = useMemo(() => splitByBranch(problems), [problems]);
  const branches = useMemo(() => allBranchSections.map((x) => x.branch), [allBranchSections]);
  // A branch that disappeared from the data (e.g. after a refresh) falls back to "all".
  const activeBranch = branch === ALL_BRANCHES || branches.includes(branch) ? branch : ALL_BRANCHES;
  const scoped = useMemo(() => filterByBranch(problems, activeBranch), [problems, activeBranch]);
  const stats = useMemo(() => computeStats(scoped), [scoped]);
  const sections = useMemo(() => splitByBranch(scoped), [scoped]);

  // Branches and the call center are separate rows, so "from both sides" is decided over all the data, not per row
  const dualKeys = useMemo(() => dualCustomerKeys(problems), [problems]);
  const takers = useMemo(() => denialStatsByTaker(scoped), [scoped]);
  const maxTaker = takers[0]?.total || 1;
  const pickGroups = (items: Problem[]) => groupCustomers(items)
    .filter((g) => (!onlyDual || dualKeys.has(g.key)) && (!q || g.name.includes(q) || g.phone.includes(q)));
  const split = activeBranch === ALL_BRANCHES && view === 'split';
  const flatGroups = useMemo(() => (split ? [] : pickGroups(scoped)), [split, scoped, onlyDual, q, dualKeys]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-bold text-slate-900 text-base">
              مشاكل كل عميل {activeBranch === ALL_BRANCHES ? '— كل الفروع' : isCallCenterBranch(activeBranch) ? `— ${activeBranch}` : `— فرع ${activeBranch}`}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">الإحصائيات دي بتتحسب على الفرع المختار بس، ومش بتتأثر بالبحث.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select value={activeBranch} onChange={(e) => onBranchChange(e.target.value)} className="border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold bg-white">
              <option value={ALL_BRANCHES}>كل الفروع والكول سنتر ({allBranchSections.reduce((n, x) => n + x.stats.total, 0)})</option>
              {allBranchSections.map((x) => <option key={x.branch} value={x.branch}>{isCallCenterBranch(x.branch) ? x.branch : `فرع ${x.branch}`} ({x.stats.total})</option>)}
            </select>
            {activeBranch === ALL_BRANCHES && (
              <div className="flex rounded-xl border border-slate-200 overflow-hidden text-xs font-bold">
                <button type="button" onClick={() => setView('split')} className={`px-3 py-2 ${view === 'split' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}`}>مقسّم لكل فرع</button>
                <button type="button" onClick={() => setView('flat')} className={`px-3 py-2 ${view === 'flat' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}`}>قائمة واحدة</button>
              </div>
            )}
          </div>
        </div>

        <StatsCards stats={stats} />

        <div className="grid lg:grid-cols-2 gap-4">
          <div>
            <div className="text-xs font-black text-slate-700 mb-0.5">أكتر أنواع المشاكل</div>
            <p className="text-[11px] text-slate-400 mb-2">كل نوع بيتعد لوحده، والشكوى اللي فيها نوعين بتتحسب في النوعين.</p>
            <TypeBars stats={stats} />
            {!stats.topTypes.length && <div className="text-xs text-slate-400">لا توجد بيانات</div>}
          </div>
          {activeBranch === ALL_BRANCHES && (
            <div className="overflow-x-auto">
              <div className="text-xs font-black text-slate-700 mb-2">مقارنة الفروع <span className="font-normal text-slate-400">(الكول سنتر صف مستقل · اضغط على صف لعرضه لوحده)</span></div>
              <table className="w-full text-right text-xs min-w-[420px]">
                <thead><tr className="text-slate-500 border-b border-slate-100">
                  {['الفرع', 'الشكاوى', '%', 'العملاء', 'مفتوحة', 'ماطلبتش'].map((h) => <th key={h} className="p-1.5 font-bold">{h}</th>)}
                </tr></thead>
                <tbody>
                  {sections.map(({ branch: b, stats: s }) => (
                    <tr key={b} onClick={() => onBranchChange(b)} className={`border-b border-slate-50 hover:bg-slate-50 cursor-pointer ${isCallCenterBranch(b) ? 'bg-red-50/60' : ''}`}>
                      <td className="p-1.5 font-bold">{isCallCenterBranch(b) ? `🎧 ${b}` : b}</td><td className="p-1.5">{s.total}</td><td className="p-1.5 text-slate-500">{sharePct(s.total, stats.total)}%</td>
                      <td className="p-1.5">{s.customers}</td><td className="p-1.5 text-amber-700">{s.open}</td><td className="p-1.5 text-amber-800 font-bold">{s.denials}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {takers.length > 0 && (
        <div className="bg-white rounded-2xl border border-amber-200 shadow-sm p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-black text-slate-900 text-sm">«ماطلبتش» لكل موظف أخد الأوردر</h4>
              <p className="text-[11px] text-slate-500 mt-0.5">كل مرة العميل بيقول ماطلبتش بتتحسب على الكاشير اللي سجّل الأوردر — ده أوضح مؤشر على مين بيسجّل أرقام غلط.</p>
            </div>
            <button type="button" onClick={() => exportTakerDenialCsv(scoped)} className="text-xs font-bold rounded-xl bg-slate-900 text-white px-3 py-2">CSV</button>
          </div>
          <div className="space-y-1.5">
            {takers.map((t) => (
              <div key={t.taker} className="flex items-center gap-2 text-xs">
                <div className="w-44 shrink-0 font-bold text-slate-800 truncate" title={t.taker}>{t.taker}</div>
                <div className="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-amber-500" style={{ width: `${Math.max(4, (t.total / maxTaker) * 100)}%` }} /></div>
                <div className="w-52 shrink-0 text-slate-600">
                  <b className="text-slate-900">{t.total}</b> · غلط {t.wrong} · قديم {t.stale} · {t.share}%
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="بحث بالاسم أو الرقم" className="border border-slate-200 rounded-xl px-3 py-2 text-xs" />
          <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <input type="checkbox" checked={onlyDual} onChange={(e) => setOnlyDual(e.target.checked)} /> مشاكل من المطعم والكول سنتر معاً
          </label>
        </div>

        {split ? sections.map(({ branch: b, problems: items, stats: s }) => {
          const groups = pickGroups(items);
          return (
            <details key={b} className="rounded-2xl border border-slate-300" open={sections.length <= 3}>
              <summary className="cursor-pointer p-3 bg-slate-100 rounded-2xl flex flex-wrap items-center gap-2 text-xs">
                <span className="font-black text-sm">{isCallCenterBranch(b) ? `🎧 ${b}` : `فرع ${b}`}</span>
                <span className="bg-white rounded-full px-2 py-0.5 font-bold">{s.total} شكوى</span>
                <span className="bg-white rounded-full px-2 py-0.5 font-bold">{s.customers} عميل</span>
                {s.denials > 0 && <span className="bg-amber-200 text-amber-900 rounded-full px-2 py-0.5 font-bold">ماطلبتش: {s.denials}</span>}
                <span className="bg-amber-100 text-amber-800 rounded-full px-2 py-0.5 font-bold">مفتوحة: {s.open}</span>
                {isCallCenterBranch(b) && callCenterByOrderBranch(items).slice(0, 4).map((x) => (
                  <span key={x.branch} className="bg-red-100 text-red-800 rounded-full px-2 py-0.5 font-bold">على أوردرات {x.branch}: {x.count}</span>
                ))}
                {s.topTypes[0] && <span className="text-slate-600">الأكثر: {s.topTypes[0].label} ({s.topTypes[0].count})</span>}
              </summary>
              <div className="p-3 space-y-2">
                {groups.map((g) => <CustomerCard key={g.key} g={g} dual={dualKeys.has(g.key)} />)}
                {groups.length === 0 && <div className="p-4 text-center text-xs text-slate-400">لا يوجد عملاء مطابقين</div>}
              </div>
            </details>
          );
        }) : (
          <>
            <div className="text-xs font-bold text-slate-500">{flatGroups.length} عميل</div>
            {flatGroups.map((g) => <CustomerCard key={g.key} g={g} dual={dualKeys.has(g.key)} />)}
          </>
        )}
        {!split && flatGroups.length === 0 && <div className="p-8 text-center text-slate-400">لا يوجد عملاء</div>}
        {split && sections.length === 0 && <div className="p-8 text-center text-slate-400">لا يوجد عملاء</div>}
      </div>
    </div>
  );
};
