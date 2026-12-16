import React, { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { DownloadIcon, LockIcon, CalendarIcon, UploadCloudIcon } from '../icons/SvgIcons';
import { LoadingState } from '../common/LoadingState';
import { useBranchOptions } from './useBranchOptions';
import { computeBranchSnapshot, localDateIso } from '../../services/branchDailyReport';
import { BranchSnapshotItem, DailyReportSnapshot, closeDay, getBranchSnapshot } from '../../services/dailyReportArchive';
import { printDailyFeedbackReport } from '../../services/reportPdf';
import { confirmDialog } from '../../services/dialogs';

const Stat: React.FC<{ label: string; value: number; tone?: string }> = ({ label, value, tone = 'bg-slate-50 text-slate-800 border-slate-200' }) => (
  <div className={`rounded-2xl border p-4 ${tone}`}>
    <div className="text-[11px] font-black">{label}</div>
    <div className="mt-2 text-2xl font-black tabular-nums">{value.toLocaleString('ar-EG')}</div>
  </div>
);

export const BranchReportView: React.FC = () => {
  const { users, customerCalls, allOrders, importedFiles, currentUser, settings, addAuditLog, setActiveTab } = useApp();
  const { branches, isManager } = useBranchOptions();
  const [branch, setBranch] = useState('');
  const [date, setDate] = useState(localDateIso(new Date()));
  const [fileId, setFileId] = useState('all');
  const [saved, setSaved] = useState<BranchSnapshotItem | null>(null);
  const [live, setLive] = useState<DailyReportSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const reportFiles = importedFiles.filter((file) => !branch || allOrders.some((order) => order.importedFileId === file.id && order.branchName === branch));
  const selectedFile = reportFiles.find((file) => file.id === fileId);

  useEffect(() => {
    if (!branch && branches.length > 0) setBranch(branches[0]);
  }, [branches, branch]);

  useEffect(() => {
    if (!branch) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError('');
      setMessage('');
      try {
        const reportDate = selectedFile?.shiftDate || date;
        const item = await getBranchSnapshot(reportDate, branch);
        if (cancelled) return;
        setSaved(item);
        if (item?.status === 'closed') {
          setLive(null);
        } else {
          const snap = await computeBranchSnapshot({
            branch, date: reportDate, importedFileId: fileId === 'all' ? undefined : fileId, users, customerCalls, allOrders,
            lockTimeoutMinutes: settings.agentLockTimeoutMinutes,
          });
          if (!cancelled) setLive(snap);
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'تعذر تحميل التقرير.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
    // customerCalls/allOrders/users change often; the report is reloaded by branch/date/manual refresh only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branch, date, fileId, reloadKey, selectedFile?.shiftDate]);

  const closed = saved?.status === 'closed';
  const snapshot: DailyReportSnapshot | null = closed ? saved!.snapshot : live;
  const today = localDateIso(new Date());
  const myUploads = (snapshot?.uploads || []).filter((u) => u.uploadedBy === currentUser?.id);

  const handleClose = async () => {
    if (!live || closed || !branch) return;
    if (date > today) { setMessage('مينفعش تقفل يوم في المستقبل.'); return; }
    const left = live.totals.remainingTotal;
    const ok = await confirmDialog(
      `قفل يوم ${date} لفرع ${branch}؟\nالتقرير هيتثبت ومحدش من الموظفين يقدر يعدّله بعد كده (المدير بس يقدر يعيد فتحه).` +
      (left > 0 ? `\nالمتبقي للاتصال دلوقتي: ${left} أوردر.` : '')
    );
    if (!ok) return;
    setBusy(true);
    const result = await closeDay(live, branch, currentUser?.id);
    setBusy(false);
    if (result.error) {
      setMessage(`تعذر قفل اليوم: ${result.error}. تأكد إن ملف pos_uploads_branch_reports.sql اتشغل.`);
      return;
    }
    void addAuditLog('قفل يوم', 'تقارير', `تم قفل يوم ${date} لفرع ${branch} (المتبقي ${left})`);
    setMessage('تم قفل اليوم وتثبيت التقرير.');
    setReloadKey((k) => k + 1);
  };

  const printPdf = () => {
    if (!snapshot) return;
    printDailyFeedbackReport(snapshot, {
      branch,
      closed: Boolean(closed),
      closedAt: saved?.closedAt,
      uploads: snapshot.uploads,
    });
  };

  if (branches.length === 0) {
    return (
      <div className="rounded-3xl border border-amber-200 bg-amber-50 p-6 text-sm font-bold text-amber-800">
        مفيش فرع محصص لحسابك. اطلب من المدير يحصّص لك فرع من شاشة التوزيع.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-red-50 px-3 py-1 text-[11px] font-bold text-red-700"><CalendarIcon size={14} /> رفعاتي وتقرير الفرع</div>
            <h3 className="text-lg font-black text-slate-950">تقرير يوم الفرع</h3>
            <p className="mt-1 max-w-2xl text-xs leading-6 text-slate-500">
              التقرير بيجمع كل رفعات الفرع في اليوم. تقدر تحمّله PDF في أي وقت من غير ما تستنى المدير، وتقفل اليوم لما تخلص.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-[11px] font-bold text-slate-600">الفرع
              <select value={branch} onChange={(e) => setBranch(e.target.value)} className="h-10 min-w-40 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800">
                {branches.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-[11px] font-bold text-slate-600">التاريخ
              <input type="date" max={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800" />
            </label>
            <label className="grid gap-1 text-[11px] font-bold text-slate-600">ملف الشيفت
              <select value={fileId} onChange={(e) => setFileId(e.target.value)} className="h-10 max-w-[260px] rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800">
                <option value="all">كل ملفات الشيفت في التاريخ</option>
                {reportFiles.map((file) => <option key={file.id} value={file.id}>{file.fileName} — {file.shiftDate || file.uploadDate || 'غير محدد'}{file.status === 'closed' ? ' (مقفول)' : ''}</option>)}
              </select>
            </label>
            <button onClick={printPdf} disabled={!snapshot || loading} className="inline-flex h-10 items-center gap-2 rounded-xl bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"><DownloadIcon size={15} /> تحميل PDF</button>
            {!closed && (
              <button onClick={handleClose} disabled={!live || loading || busy} className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50"><LockIcon size={15} /> {busy ? 'جارٍ القفل…' : 'قفل اليوم'}</button>
            )}
            <button onClick={() => setActiveTab('import')} className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800"><UploadCloudIcon size={15} /> رفع ملف</button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
          <span className={`rounded-full px-3 py-1 font-black ${closed ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
            {closed ? 'اليوم مقفول' : 'اليوم مفتوح'}
          </span>
          {closed && saved?.closedAt && <span className="text-slate-500">اتقفل: {new Date(saved.closedAt).toLocaleString('ar-EG')}</span>}
          {closed && !isManager && <span className="text-slate-500">التقرير ثابت، تقدر تقراه وتحمّله بس.</span>}
        </div>
        {message && <p className="mt-3 text-xs font-bold text-emerald-700">{message}</p>}
        {error && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs font-bold leading-5 text-amber-800">{error}</p>}
        {loading && <div className="mt-3"><LoadingState label="جاري تحميل تقرير الفرع…" detail="بنجمع رفعات اليوم والمكالمات والمتبقي" /></div>}
      </div>

      {snapshot && !loading && (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Stat label="أوردرات اليوم" value={snapshot.totals.newOrders} tone="bg-blue-50 text-blue-800 border-blue-100" />
            <Stat label="محاولات اتصال" value={snapshot.totals.attemptedCalls} />
            <Stat label="تمام" value={snapshot.totals.tamam} tone="bg-emerald-50 text-emerald-800 border-emerald-100" />
            <Stat label="مشاكل" value={snapshot.totals.problems} tone="bg-red-50 text-red-800 border-red-100" />
            <Stat label="لم يرد" value={snapshot.totals.noAnswer} />
            <Stat label="غير متاح" value={snapshot.totals.unavailable} />
            <Stat label="المتبقي للاتصال" value={snapshot.totals.remainingTotal} tone="bg-amber-50 text-amber-800 border-amber-100" />
            <Stat label="متبقي من أيام سابقة" value={snapshot.totals.remainingBacklog} tone="bg-amber-50 text-amber-800 border-amber-100" />
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h4 className="font-black text-slate-900">الرفعات ({snapshot.uploads?.length || 0})</h4>
            <p className="mt-1 text-[11px] text-slate-500">
              {myUploads.length > 0 ? `منهم ${myUploads.length} رفعة باسمك.` : 'مفيش رفعات باسمك في اليوم ده.'} الأوردرات المكررة بتتتجاهل تلقائي.
            </p>
            <div className="mt-3 overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full min-w-[560px] text-right text-xs">
                <thead className="bg-slate-50 text-[11px] font-black text-slate-600"><tr><th className="p-3">الملف</th><th className="p-3">رفعه</th><th className="p-3">عدد الأوردرات</th><th className="p-3">الوقت</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {(snapshot.uploads || []).map((u) => (
                    <tr key={u.id} className={u.uploadedBy === currentUser?.id ? 'bg-red-50/40' : ''}>
                      <td className="p-3 font-bold text-slate-800">{u.fileName}</td>
                      <td className="p-3">{u.uploadedByName}{u.uploadedBy === currentUser?.id ? ' (إنت)' : ''}</td>
                      <td className="p-3 tabular-nums">{u.ordersCount}</td>
                      <td className="p-3 tabular-nums">{new Date(u.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</td>
                    </tr>
                  ))}
                  {(snapshot.uploads || []).length === 0 && <tr><td colSpan={4} className="p-4 text-center text-slate-400">مفيش رفعات مسجلة لليوم ده</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <h4 className="font-black text-slate-900">تفصيل الموظفين</h4>
            <div className="mt-3 overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full min-w-[860px] text-right text-xs">
                <thead className="bg-slate-50 text-[11px] font-black text-slate-600"><tr><th className="p-3">الموظف</th><th className="p-3">أوردرات</th><th className="p-3">محاولات</th><th className="p-3">تمام</th><th className="p-3">مشكلة</th><th className="p-3">لم يرد</th><th className="p-3">غير متاح</th><th className="p-3">معاودة اتصال</th><th className="p-3">متبقي</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {snapshot.rows.map((r) => (
                    <tr key={r.agentId}><td className="p-3 font-bold">{r.agentName}</td><td className="p-3">{r.newOrders}</td><td className="p-3 font-black text-blue-700">{r.calls}</td><td className="p-3 text-emerald-700 font-bold">{r.tamam}</td><td className="p-3 text-red-700 font-bold">{r.problems}</td><td className="p-3">{r.noAnswer}</td><td className="p-3">{r.unavailable}</td><td className="p-3">{r.callbacks}</td><td className="p-3 font-black text-amber-800">{r.remaining}</td></tr>
                  ))}
                  <tr className="bg-slate-50 font-bold"><td className="p-3">غير موزع</td><td className="p-3">{snapshot.unassigned.newOrders}</td><td className="p-3" colSpan={6}>أوردرات لسه محتاجة توزيع</td><td className="p-3 text-amber-800">{snapshot.unassigned.remaining}</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
