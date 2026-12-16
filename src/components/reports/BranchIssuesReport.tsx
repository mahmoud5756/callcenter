import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { DownloadIcon } from '../icons/SvgIcons';
import { cleanBranchName, formatProblemType, isProblemUnresolved } from '../../services/problemLabels';
import { groupProblems } from '../../services/problemGroups';
import { denialStatsByTaker } from '../../services/phoneCorrections';
import { downloadStructuredReport, printStructuredReport, StructuredPdfReport } from '../../services/reportPdf';
import { SOURCE_LABEL, STATUS_LABEL, download, fmt, noDetails } from './ProblemReports';
import { alertDialog } from '../../services/dialogs';

const localDateIso = (value: Date | string) => {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return localDateIso(d); };

const CALL_LABEL: Record<string, string> = {
  tamam: 'تمام', problem: 'مشكلة', no_answer: 'لم يرد', unavailable: 'غير متاح', callback_requested: 'معاودة اتصال',
};

interface CommentEntry {
  id: string;
  at: string;
  agent: string;
  orderNumber: string;
  customer: string;
  phone: string;
  kind: 'problem' | 'call';
  title: string;       // problem types, or call result
  text: string;        // what the agent wrote
  resolution?: string; // manager / agent resolution notes
  status?: string;
  compensation?: string;
  branchCaused?: boolean;
}

interface BranchData {
  name: string;
  orders: number;
  voids: number;
  complaints: number;      // tickets (one call = one ticket, even with several problem types)
  branchCaused: number;    // tickets that include a restaurant/branch-side problem
  callCenterOnly: number;  // tickets where ONLY the call center erred (food/branch were fine)
  unresolved: number;
  pendingComp: number;
  types: Map<string, { label: string; source: string; count: number }>;
  comments: CommentEntry[];
}

export const BranchIssuesReport: React.FC = () => {
  const { allOrders, problems, customerCalls } = useApp();
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(localDateIso(new Date()));
  const [branchFilter, setBranchFilter] = useState('all');
  const [includeCallNotes, setIncludeCallNotes] = useState(true);
  const [onlyBranchSide, setOnlyBranchSide] = useState(false);

  const branches = useMemo<BranchData[]>(() => {
    const map = new Map<string, BranchData>();
    const get = (name: string) => {
      if (!map.has(name)) map.set(name, { name, orders: 0, voids: 0, complaints: 0, branchCaused: 0, callCenterOnly: 0, unresolved: 0, pendingComp: 0, types: new Map(), comments: [] });
      return map.get(name)!;
    };
    const inRange = (iso: string) => { const d = localDateIso(iso); return d >= from && d <= to; };
    const orderMap = new Map(allOrders.map((o) => [o.id, o]));

    allOrders.forEach((o) => {
      if (o.orderDate < from || o.orderDate > to) return;
      const b = get(cleanBranchName(o.branchName));
      if (o.isVoid) b.voids++; else b.orders++;
    });

    const seenTexts = new Set<string>(); // orderId|text -> avoid showing the same comment twice (call note vs problem details)
    groupProblems(problems.filter((p) => inRange(p.createdAt))).forEach((t) => {
      const b = get(cleanBranchName(t.primary.branchName));
      const hasBranchSide = t.items.some((i) => i.source === 'restaurant');
      b.complaints++;
      if (hasBranchSide) b.branchCaused++; else b.callCenterOnly++;
      if (t.items.some((i) => isProblemUnresolved(i.status))) b.unresolved++;
      if (t.items.some((i) => i.status === 'pending_compensation' || i.compensationStatus === 'pending_compensation')) b.pendingComp++;
      t.items.forEach((i) => {
        const key = `${i.source}:${i.type}`;
        const entry = b.types.get(key) || { label: formatProblemType(i.type), source: i.source, count: 0 };
        entry.count++;
        b.types.set(key, entry);
      });
      const text = noDetails(t.primary.details);
      if (text) seenTexts.add(`${t.primary.orderId}|${text.trim()}`);
      const resolution = Array.from(new Set(t.items.map((i) => i.resolutionNotes).filter(Boolean))).join(' | ');
      const comp = t.compItem?.compensationDetails || t.compItem?.compensationType;
      b.comments.push({
        id: `p-${t.id}`,
        at: t.primary.createdAt,
        agent: t.primary.reportedByUserName,
        orderNumber: t.primary.orderNumber,
        customer: t.primary.customerName,
        phone: t.primary.customerPhone,
        kind: 'problem',
        title: t.items.map((i) => `${formatProblemType(i.type)} (${SOURCE_LABEL[i.source] || i.source})`).join(' + '),
        text,
        resolution: resolution || undefined,
        status: STATUS_LABEL[t.primary.status] || t.primary.status,
        compensation: comp ? String(comp) : undefined,
        branchCaused: hasBranchSide,
      });
    });

    if (includeCallNotes) {
      customerCalls.filter((c) => inRange(c.createdAt) && (c.notes || '').trim()).forEach((c) => {
        const note = (c.notes || '').trim();
        if (seenTexts.has(`${c.orderId}|${note}`)) return;
        const order = orderMap.get(c.orderId);
        const b = get(order ? cleanBranchName(order.branchName) : 'فرع غير محدد (الأوردر خارج الفترة المحمّلة)');
        b.comments.push({
          id: `c-${c.id}`, at: c.createdAt, agent: c.userName, orderNumber: c.orderNumber, customer: c.customerName, phone: c.customerPhone,
          kind: 'call', title: `مكالمة: ${CALL_LABEL[c.callResult] || c.callResult}`, text: note,
        });
      });
    }

    map.forEach((b) => b.comments.sort((x, y) => y.at.localeCompare(x.at)));
    return Array.from(map.values())
      .filter((b) => b.orders + b.voids + b.complaints + b.comments.length > 0)
      .sort((a, b) => b.branchCaused - a.branchCaused || b.voids - a.voids);
  }, [allOrders, problems, customerCalls, from, to, includeCallNotes]);

  const visible = useMemo(() => branches
    .filter((b) => branchFilter === 'all' || b.name === branchFilter)
    .map((b) => onlyBranchSide ? { ...b, comments: b.comments.filter((c) => c.kind === 'call' || c.branchCaused) } : b), [branches, branchFilter, onlyBranchSide]);

  // "ماطلبتش": how many times customers denied an order, per employee who took it (period + branch filter)
  const takerStats = useMemo(() => denialStatsByTaker(problems.filter((p) => {
    const d = localDateIso(p.createdAt);
    return d >= from && d <= to && (branchFilter === 'all' || cleanBranchName(p.branchName) === branchFilter);
  })), [problems, from, to, branchFilter]);
  const denialTotal = takerStats.reduce((n, t) => n + t.total, 0);

  const rate = (b: BranchData) => (b.orders > 0 ? Math.round((b.branchCaused / b.orders) * 1000) / 10 : 0);
  const topTypes = (b: BranchData) => Array.from(b.types.values()).sort((x, y) => y.count - x.count);
  const topBranchType = (b: BranchData) => topTypes(b).find((t) => t.source === 'restaurant');
  const insight = (b: BranchData) => {
    if (!b.complaints) return 'لا توجد شكاوى في هذه الفترة.';
    const parts: string[] = [];
    const top = topBranchType(b);
    parts.push(b.branchCaused ? `${b.branchCaused} شكوى سببها الفرع${top ? ` — أكثرها: ${top.label} (${top.count})` : ''}` : 'لا توجد شكاوى سببها الفرع');
    if (b.callCenterOnly) parts.push(`${b.callCenterOnly} خطأ كول سنتر فقط (الأكل والفرع سليمين، لا تُحسب على الفرع)`);
    if (b.unresolved) parts.push(`${b.unresolved} شكوى لسه مفتوحة`);
    if (b.pendingComp) parts.push(`${b.pendingComp} تعويض معلّق`);
    return parts.join(' · ');
  };

  const totals = visible.reduce((acc, b) => ({
    orders: acc.orders + b.orders, complaints: acc.complaints + b.complaints, branchCaused: acc.branchCaused + b.branchCaused,
    callCenterOnly: acc.callCenterOnly + b.callCenterOnly, unresolved: acc.unresolved + b.unresolved, comments: acc.comments + b.comments.length,
  }), { orders: 0, complaints: 0, branchCaused: 0, callCenterOnly: 0, unresolved: 0, comments: 0 });

  const commentRow = (b: BranchData, c: CommentEntry) => [
    b.name, fmt(c.at), c.agent, `#${c.orderNumber}`, c.customer, c.phone, c.kind === 'problem' && !c.branchCaused ? `${c.title} [خطأ كول سنتر فقط]` : c.title, c.text || '-', c.resolution || '-', c.status || '-', c.compensation || '-',
  ];
  const COMMENT_HEAD = ['الفرع', 'التاريخ', 'الموظف', 'الأوردر', 'العميل', 'الهاتف', 'النوع', 'تعليق خدمة العملاء', 'الحل / رد الإدارة', 'الحالة', 'التعويض'];

  const exportCsv = () => download([COMMENT_HEAD, ...visible.flatMap((b) => b.comments.map((c) => commentRow(b, c)))], 'branch-issues-comments');

  const buildPdfReport = (): StructuredPdfReport => ({
    title: 'تقرير مشاكل الفروع وتعليقات خدمة العملاء',
    subtitle: `الفترة: ${from} إلى ${to}${branchFilter !== 'all' ? ` · الفرع: ${branchFilter}` : ''} · تاريخ الإنشاء: ${new Date().toLocaleString('ar-EG')}`,
    metrics: [
      { label: 'الطلبات', value: totals.orders }, { label: 'شكاوى سببها الفرع', value: totals.branchCaused },
      { label: 'أخطاء كول سنتر فقط (الفرع سليم)', value: totals.callCenterOnly }, { label: 'شكاوى مفتوحة', value: totals.unresolved },
      { label: 'مرات «ماطلبتش»', value: denialTotal },
    ],
    sections: [
      {
        title: 'ترتيب الفروع (حسب الشكاوى التي سببها الفرع)',
        note: 'معدل شكاوى الفرع = الشكاوى التي سببها الفرع ÷ الطلبات الصحيحة في نفس الفترة. أخطاء الكول سنتر وحدها (الأكل سليم) لا تُحسب على الفرع.',
        headers: ['الفرع', 'الطلبات', 'VOID', 'شكاوى الفرع', 'معدل شكاوى الفرع %', 'أخطاء كول سنتر فقط', 'مفتوحة', 'تعويض معلّق', 'ملخص'],
        rows: visible.map((b) => [b.name, b.orders, b.voids, b.branchCaused, `${rate(b)}%`, b.callCenterOnly, b.unresolved, b.pendingComp, insight(b)]),
      },
      ...(takerStats.length ? [{
        title: 'ماطلبتش — لكل موظف أخد الأوردر',
        note: 'كل مرة العميل قال فيها «ماطلبتش» (رقم اتسجل غلط / رقم قديم ماتمسحش) بتتحسب على الكاشير اللي سجّل الأوردر.',
        headers: ['الموظف (الكاشير)', 'عدد المرات', 'رقم اتسجل غلط', 'رقم قديم ماتمسحش', 'من الإجمالي', 'الفروع'],
        rows: takerStats.map((t) => [t.taker, t.total, t.wrong, t.stale, `${t.share}%`, t.branches.join('، ') || '-']),
      }] : []),
      ...visible.filter((b) => b.complaints || b.comments.length).flatMap((b) => [
        {
          title: `فرع ${b.name} — أنواع المشاكل`,
          headers: ['نوع المشكلة', 'الجهة', 'العدد'],
          rows: topTypes(b).map((t) => [t.label, SOURCE_LABEL[t.source] || t.source, t.count]),
        },
        {
          title: `فرع ${b.name} — تعليقات خدمة العملاء (${b.comments.length})`,
          headers: COMMENT_HEAD.slice(1),
          rows: b.comments.map((c) => commentRow(b, c).slice(1)),
        },
      ]),
    ],
  });

  const [pdfBusy, setPdfBusy] = useState(false);
  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      await downloadStructuredReport(buildPdfReport(), `branch-issues-${from}_${to}.pdf`);
    } catch (error) {
      console.error('PDF export failed', error);
      void alertDialog('تعذر إنشاء ملف PDF. جرّب زر «طباعة» واختر Save as PDF.');
    } finally {
      setPdfBusy(false);
    }
  };
  const printPdf = () => printStructuredReport(buildPdfReport());

  const branchNames = branches.map((b) => b.name);

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-slate-900">مشاكل كل فرع وتعليقات خدمة العملاء</h3>
            <p className="mt-1 max-w-2xl text-xs leading-6 text-slate-500">لكل فرع: عدد الطلبات والشكاوى ومعدلها، أكثر المشاكل تكراراً، ما الذي سببه الفرع وما الذي سببه الكول سنتر، وتحتها كل تعليق كتبه موظف خدمة العملاء بتاريخه واسم الموظف ورقم الأوردر.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={downloadPdf} disabled={pdfBusy} className="inline-flex h-10 items-center gap-2 rounded-xl bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60"><DownloadIcon size={15} /> {pdfBusy ? 'جارٍ تجهيز الملف…' : 'تنزيل PDF'}</button>
            <button type="button" onClick={printPdf} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50">طباعة</button>
            <button type="button" onClick={exportCsv} className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800"><DownloadIcon size={15} /> CSV</button>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-[11px] font-bold text-slate-600">من<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800" /></label>
          <label className="grid gap-1 text-[11px] font-bold text-slate-600">إلى<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800" /></label>
          <label className="grid gap-1 text-[11px] font-bold text-slate-600">الفرع
            <select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} className="h-10 min-w-40 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800">
              <option value="all">كل الفروع</option>
              {branchNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <div className="flex gap-1.5">
            {[{ l: 'آخر 7 أيام', d: 6 }, { l: 'آخر 30 يوم', d: 29 }, { l: 'آخر 90 يوم', d: 89 }].map((r) => (
              <button key={r.d} type="button" onClick={() => { setFrom(daysAgo(r.d)); setTo(localDateIso(new Date())); }} className="h-10 rounded-xl bg-slate-100 px-3 text-[11px] font-bold text-slate-700 hover:bg-slate-200">{r.l}</button>
            ))}
          </div>
          <label className="flex h-10 items-center gap-2 text-xs font-bold text-slate-700"><input type="checkbox" checked={includeCallNotes} onChange={(e) => setIncludeCallNotes(e.target.checked)} /> ملاحظات المكالمات العادية</label>
          <label className="flex h-10 items-center gap-2 text-xs font-bold text-slate-700"><input type="checkbox" checked={onlyBranchSide} onChange={(e) => setOnlyBranchSide(e.target.checked)} /> مشاكل سببها الفرع فقط</label>
        </div>
        <p className="text-[10px] leading-5 text-slate-400">الطلبات المحمّلة في النظام تغطي آخر 45 يوماً؛ لو اخترت فترة أقدم قد تظهر الشكاوى بدون عدد طلبات، ومعدل الشكاوى يكون غير دقيق.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        {[{ l: 'طلبات صحيحة', v: totals.orders, c: 'bg-blue-50 text-blue-800 border-blue-100' }, { l: 'شكاوى سببها الفرع', v: totals.branchCaused, c: 'bg-orange-50 text-orange-800 border-orange-100' },
          { l: 'خطأ كول سنتر فقط', v: totals.callCenterOnly, c: 'bg-red-50 text-red-800 border-red-100' }, { l: 'لسه مفتوحة', v: totals.unresolved, c: 'bg-amber-50 text-amber-800 border-amber-100' },
          { l: 'مرات «ماطلبتش»', v: denialTotal, c: 'bg-amber-50 text-amber-900 border-amber-200' },
          { l: 'تعليقات الموظفين', v: totals.comments, c: 'bg-slate-50 text-slate-700 border-slate-200' }].map((k) => (
          <div key={k.l} className={`rounded-2xl border p-4 ${k.c}`}><div className="text-[11px] font-black">{k.l}</div><div className="mt-2 text-2xl font-black tabular-nums">{k.v.toLocaleString('ar-EG')}</div></div>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <h4 className="mb-3 font-black text-slate-900">ترتيب الفروع</h4>
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[860px] text-right text-xs">
            <thead className="bg-slate-50 text-[11px] font-black text-slate-600"><tr>{['الفرع', 'الطلبات', 'VOID', 'شكاوى الفرع', 'معدل شكاوى الفرع', 'أخطاء كول سنتر فقط', 'مفتوحة', 'تعويض معلّق', 'أكثر مشكلة في الفرع'].map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((b) => {
                const r = rate(b); const top = topBranchType(b);
                return (
                  <tr key={b.name} className="hover:bg-slate-50">
                    <td className="p-3 font-black text-slate-900">{b.name}</td>
                    <td className="p-3">{b.orders}</td>
                    <td className="p-3 text-amber-700">{b.voids}</td>
                    <td className="p-3 font-black text-orange-700">{b.branchCaused}</td>
                    <td className="p-3"><span className={`rounded-full px-2 py-0.5 font-black ${r >= 5 ? 'bg-red-100 text-red-800' : r >= 2 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>{r}%</span></td>
                    <td className="p-3 font-bold text-red-700">{b.callCenterOnly}</td>
                    <td className="p-3 font-bold text-amber-800">{b.unresolved}</td>
                    <td className="p-3">{b.pendingComp}</td>
                    <td className="p-3 text-slate-600">{top ? `${top.label} (${top.count})` : '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {visible.length === 0 && <div className="p-8 text-center text-slate-400">لا توجد بيانات في هذه الفترة</div>}
        </div>
      </div>

      {takerStats.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-white p-4 shadow-sm">
          <h4 className="mb-1 font-black text-slate-900">«ماطلبتش» لكل موظف أخد الأوردر</h4>
          <p className="mb-3 text-[11px] text-slate-500">رقم اتسجل غلط أو رقم قديم ماتمسحش — بتتحسب على الكاشير اللي سجّل الأوردر (TAKER).</p>
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[520px] text-right text-xs">
              <thead className="bg-slate-50 text-[11px] font-black text-slate-600"><tr>{['الموظف (الكاشير)', 'عدد المرات', 'رقم اتسجل غلط', 'رقم قديم ماتمسحش', 'من الإجمالي', 'الفروع'].map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {takerStats.map((t) => (
                  <tr key={t.taker} className="hover:bg-slate-50">
                    <td className="p-3 font-black text-slate-900">{t.taker}</td>
                    <td className="p-3 font-black text-amber-800">{t.total}</td>
                    <td className="p-3">{t.wrong}</td><td className="p-3">{t.stale}</td><td className="p-3">{t.share}%</td>
                    <td className="p-3 text-slate-600">{t.branches.join('، ') || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {visible.filter((b) => b.complaints || b.comments.length).map((b) => {
        const types = topTypes(b); const max = types[0]?.count || 1;
        return (
          <details key={b.name} open={visible.length <= 3} className="rounded-2xl border border-slate-200 bg-white shadow-sm">
            <summary className="cursor-pointer p-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-base font-black text-slate-900">فرع {b.name}</span>
                <span className="rounded-full bg-orange-100 px-2 py-0.5 font-bold text-orange-800">شكاوى الفرع: {b.branchCaused}</span>
                <span className="rounded-full bg-red-100 px-2 py-0.5 font-bold text-red-800">خطأ كول سنتر فقط: {b.callCenterOnly}</span>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 font-bold text-slate-700">{b.comments.length} تعليق</span>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">{insight(b)}</p>
            </summary>
            <div className="space-y-4 border-t border-slate-100 p-4">
              {types.length > 0 && (
                <div className="grid gap-2 md:grid-cols-2">
                  {types.map((t) => (
                    <div key={`${t.source}:${t.label}`} className="rounded-xl bg-slate-50 p-2.5">
                      <div className="flex justify-between text-xs"><span className="font-bold text-slate-800">{t.label} <span className="text-[10px] text-slate-400">({SOURCE_LABEL[t.source]})</span></span><span className="font-black">{t.count}</span></div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className={`h-full ${t.source === 'restaurant' ? 'bg-orange-500' : 'bg-red-500'}`} style={{ width: `${(t.count / max) * 100}%` }} /></div>
                    </div>
                  ))}
                </div>
              )}
              <div>
                <h5 className="mb-2 text-xs font-black text-slate-800">تعليقات موظفي خدمة العملاء</h5>
                {b.comments.length === 0 && <div className="rounded-xl bg-slate-50 p-4 text-center text-xs text-slate-400">لا توجد تعليقات</div>}
                <div className="space-y-2">
                  {b.comments.map((c) => (
                    <div key={c.id} className={`rounded-xl border p-3 text-xs [overflow-wrap:anywhere] ${c.kind === 'problem' ? 'border-red-100 bg-red-50/40' : 'border-slate-200 bg-white'}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-slate-900">{c.title}</span>
                        {c.kind === 'problem' && !c.branchCaused && <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800">الأكل والفرع سليمين — خطأ كول سنتر</span>}
                        {c.status && <span className="rounded-full bg-white px-2 py-0.5 font-bold text-slate-700 border border-slate-200">{c.status}</span>}
                        <span className="mr-auto text-[10px] text-slate-400">{fmt(c.at)}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">الموظف: <b className="text-slate-700">{c.agent}</b> · أوردر #{c.orderNumber} · {c.customer} · <span dir="ltr">{c.phone}</span></div>
                      {c.text ? <p className="mt-2 whitespace-pre-wrap rounded-lg bg-white p-2 leading-6 text-slate-800 border border-slate-100">“{c.text}”</p>
                        : <p className="mt-2 text-[11px] italic text-slate-400">الموظف لم يكتب تعليقاً على هذه الشكوى</p>}
                      {c.resolution && <p className="mt-1.5 whitespace-pre-wrap text-emerald-800">الحل / رد الإدارة: {c.resolution}</p>}
                      {c.compensation && <p className="mt-1 text-violet-800">التعويض: {c.compensation}</p>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </details>
        );
      })}
    </div>
  );
};
