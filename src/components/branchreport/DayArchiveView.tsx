import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { DownloadIcon, LockIcon } from '../icons/SvgIcons';
import { LoadingState } from '../common/LoadingState';
import { useBranchOptions } from './useBranchOptions';
import { fetchBranchUploads, localDateIso } from '../../services/branchDailyReport';
import { BranchSnapshotItem, listBranchSnapshots, reopenDay } from '../../services/dailyReportArchive';
import { printDailyFeedbackReport } from '../../services/reportPdf';
import { supabase } from '../../services/supabase';
import { confirmDialog } from '../../services/dialogs';

const daysAgoIso = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return localDateIso(d); };

export const DayArchiveView: React.FC = () => {
  const { addAuditLog, currentUser } = useApp();
  const { branches, isManager } = useBranchOptions();
  const [branchFilter, setBranchFilter] = useState('');
  const [from, setFrom] = useState(daysAgoIso(30));
  const [to, setTo] = useState(localDateIso(new Date()));
  const [items, setItems] = useState<BranchSnapshotItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  // manager comparison for one day
  const [cmpDate, setCmpDate] = useState(localDateIso(new Date()));
  const [cmpRows, setCmpRows] = useState<Array<{ branch: string; orders: number; item?: BranchSnapshotItem; uploaders: string[] }>>([]);
  const [cmpLoading, setCmpLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const allowed = branchFilter ? [branchFilter] : branches;
    void listBranchSnapshots({ branches: allowed, from, to }).then((rows) => {
      if (!cancelled) { setItems(rows); setLoading(false); }
    });
    return () => { cancelled = true; };
  }, [branchFilter, from, to, branches, reloadKey]);

  useEffect(() => {
    if (!isManager) return;
    let cancelled = false;
    const run = async () => {
      setCmpLoading(true);
      try {
        const orderCounts = new Map<string, number>();
        for (let start = 0; ; start += 1000) {
          const { data, error } = await supabase.from('orders').select('branch_name').eq('order_date', cmpDate).eq('is_void', false).order('id').range(start, start + 999);
          if (error) break;
          (data || []).forEach((r: any) => orderCounts.set(r.branch_name, (orderCounts.get(r.branch_name) || 0) + 1));
          if (!data || data.length < 1000) break;
        }
        const snaps = await listBranchSnapshots({ from: cmpDate, to: cmpDate });
        const names = Array.from(new Set([...orderCounts.keys(), ...snaps.map((s) => s.branch)])).filter(Boolean).sort((a, b) => a.localeCompare(b, 'ar'));
        const rows = await Promise.all(names.map(async (branch) => {
          const ups = await fetchBranchUploads(branch, cmpDate);
          return {
            branch,
            orders: orderCounts.get(branch) || 0,
            item: snaps.find((s) => s.branch === branch),
            uploaders: Array.from(new Set(ups.map((u) => u.uploadedByName))),
          };
        }));
        if (!cancelled) setCmpRows(rows);
      } finally {
        if (!cancelled) setCmpLoading(false);
      }
    };
    void run();
    return () => { cancelled = true; };
  }, [cmpDate, isManager, reloadKey]);

  const keyOf = (i: BranchSnapshotItem) => `${i.date}|${i.branch}`;
  const totals = useMemo(() => items.reduce((a, i) => ({
    orders: a.orders + i.snapshot.totals.newOrders,
    calls: a.calls + i.snapshot.totals.attemptedCalls,
    remaining: a.remaining + i.snapshot.totals.remainingTotal,
  }), { orders: 0, calls: 0, remaining: 0 }), [items]);

  const pdf = (i: BranchSnapshotItem) =>
    printDailyFeedbackReport(i.snapshot, { branch: i.branch, closed: i.status === 'closed', closedAt: i.closedAt, uploads: i.snapshot.uploads });

  const reopen = async (date: string, branch: string) => {
    if (!await confirmDialog(`إعادة فتح يوم ${date} لفرع ${branch}؟ الموظفين هيقدروا يعدلوا فيه تاني، وهتتسجل العملية في سجل العمليات.`)) return;
    const res = await reopenDay(date, branch);
    if (res.error) { setMessage(`تعذر إعادة الفتح: ${res.error}`); return; }
    void addAuditLog('إعادة فتح يوم', 'تقارير', `${currentUser?.name || 'مدير'} أعاد فتح يوم ${date} لفرع ${branch}`);
    setMessage(`تم إعادة فتح يوم ${date} لفرع ${branch}.`);
    setReloadKey((k) => k + 1);
  };

  return (
    <div className="space-y-5">
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <h3 className="text-lg font-black text-slate-950">أرشيف الأيام</h3>
        <p className="mt-1 text-xs leading-6 text-slate-500">{isManager ? 'كل الفروع. تقدر تعيد فتح يوم مقفول عند الحاجة.' : 'أيام فرعك بس. التقارير المقفولة للقراءة والتحميل.'}</p>
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-[11px] font-bold text-slate-600">الفرع
            <select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} className="h-10 min-w-40 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold">
              <option value="">{isManager ? 'كل الفروع' : 'كل فروعي'}</option>
              {branches.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-[11px] font-bold text-slate-600">من<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold" /></label>
          <label className="grid gap-1 text-[11px] font-bold text-slate-600">إلى<input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold" /></label>
          <span className="rounded-lg bg-slate-100 px-3 py-2 text-[11px] font-bold text-slate-600">{items.length} يوم | {totals.orders} أوردر | {totals.calls} محاولة</span>
        </div>
        {message && <p className="mt-3 text-xs font-bold text-emerald-700">{message}</p>}
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        {loading ? <LoadingState label="جاري تحميل الأرشيف…" detail="" /> : (
          <div className="overflow-x-auto rounded-2xl border border-slate-200">
            <table className="w-full min-w-[900px] text-right text-xs">
              <thead className="bg-slate-50 text-[11px] font-black text-slate-600"><tr><th className="p-3">التاريخ</th><th className="p-3">الفرع</th><th className="p-3">الحالة</th><th className="p-3">أوردرات</th><th className="p-3">محاولات</th><th className="p-3">تمام</th><th className="p-3">مشاكل</th><th className="p-3">لم يرد</th><th className="p-3">غير متاح</th><th className="p-3">متبقي</th><th className="p-3">رفع</th><th className="p-3">إجراء</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((i) => {
                  const t = i.snapshot.totals;
                  const open = expanded === keyOf(i);
                  return (
                    <React.Fragment key={keyOf(i)}>
                      <tr className="hover:bg-slate-50 cursor-pointer" onClick={() => setExpanded(open ? null : keyOf(i))}>
                        <td className="p-3 font-bold">{i.date}</td><td className="p-3">{i.branch}</td>
                        <td className="p-3"><span className={`rounded-full px-2 py-0.5 font-black ${i.status === 'closed' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{i.status === 'closed' ? 'مقفول' : 'مفتوح'}</span></td>
                        <td className="p-3">{t.newOrders}</td><td className="p-3">{t.attemptedCalls}</td><td className="p-3 text-emerald-700 font-bold">{t.tamam}</td><td className="p-3 text-red-700 font-bold">{t.problems}</td><td className="p-3">{t.noAnswer}</td><td className="p-3">{t.unavailable}</td><td className="p-3 font-black text-amber-800">{t.remainingTotal}</td>
                        <td className="p-3">{Array.from(new Set((i.snapshot.uploads || []).map((u) => u.uploadedByName))).join('، ') || '-'}</td>
                        <td className="p-3" onClick={(e) => e.stopPropagation()}>
                          <div className="flex gap-1">
                            <button onClick={() => pdf(i)} className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2 py-1 font-bold text-white"><DownloadIcon size={12} /> PDF</button>
                            {isManager && i.status === 'closed' && <button onClick={() => reopen(i.date, i.branch)} className="rounded-lg bg-slate-800 px-2 py-1 font-bold text-white">إعادة فتح</button>}
                          </div>
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-slate-50"><td colSpan={12} className="p-3">
                          <div className="grid gap-3 md:grid-cols-2">
                            <div><div className="mb-1 font-black text-slate-700">الرفعات</div>{(i.snapshot.uploads || []).length === 0 ? <div className="text-slate-400">مفيش رفعات مسجلة</div> : (i.snapshot.uploads || []).map((u) => <div key={u.id} className="text-slate-600">• {u.fileName} - {u.uploadedByName} ({u.ordersCount} أوردر)</div>)}</div>
                            <div><div className="mb-1 font-black text-slate-700">الموظفين</div>{i.snapshot.rows.length === 0 ? <div className="text-slate-400">لا يوجد نشاط</div> : i.snapshot.rows.map((r) => <div key={r.agentId} className="text-slate-600">• {r.agentName}: {r.calls} محاولة، تمام {r.tamam}، مشكلة {r.problems}، متبقي {r.remaining}</div>)}</div>
                          </div>
                        </td></tr>
                      )}
                    </React.Fragment>
                  );
                })}
                {items.length === 0 && <tr><td colSpan={12} className="p-6 text-center text-slate-400">مفيش أيام مقفولة في الفترة دي</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isManager && (
        <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div><h4 className="font-black text-slate-900">مقارنة الفروع في يوم</h4><p className="mt-1 text-[11px] text-slate-500">مين رفع، وأي فرع لسه ماقفلش يومه.</p></div>
            <label className="grid gap-1 text-[11px] font-bold text-slate-600">اليوم<input type="date" value={cmpDate} onChange={(e) => e.target.value && setCmpDate(e.target.value)} className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold" /></label>
          </div>
          {cmpLoading ? <div className="mt-3"><LoadingState label="جاري المقارنة…" detail="" /></div> : (
            <div className="mt-3 overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full min-w-[720px] text-right text-xs">
                <thead className="bg-slate-50 text-[11px] font-black text-slate-600"><tr><th className="p-3">الفرع</th><th className="p-3">أوردرات</th><th className="p-3">رفع</th><th className="p-3">الحالة</th><th className="p-3">محاولات</th><th className="p-3">تمام</th><th className="p-3">مشاكل</th><th className="p-3">متبقي</th><th className="p-3">إجراء</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {cmpRows.map((r) => {
                    const t = r.item?.snapshot.totals;
                    const closed = r.item?.status === 'closed';
                    return (
                      <tr key={r.branch}>
                        <td className="p-3 font-bold">{r.branch}</td><td className="p-3">{r.orders}</td><td className="p-3">{r.uploaders.join('، ') || '-'}</td>
                        <td className="p-3"><span className={`rounded-full px-2 py-0.5 font-black ${closed ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{closed ? 'مقفول' : 'لم يُقفل'}</span></td>
                        <td className="p-3">{t ? t.attemptedCalls : '-'}</td><td className="p-3">{t ? t.tamam : '-'}</td><td className="p-3">{t ? t.problems : '-'}</td><td className="p-3 font-black text-amber-800">{t ? t.remainingTotal : '-'}</td>
                        <td className="p-3">{closed && <button onClick={() => reopen(cmpDate, r.branch)} className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 font-bold text-white"><LockIcon size={12} /> إعادة فتح</button>}</td>
                      </tr>
                    );
                  })}
                  {cmpRows.length === 0 && <tr><td colSpan={9} className="p-6 text-center text-slate-400">مفيش بيانات لليوم ده</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
