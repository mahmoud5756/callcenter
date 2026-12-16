import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { DownloadIcon, CalendarIcon, ClockIcon, UsersIcon } from '../icons/SvgIcons';
import { printDailyFeedbackReport } from '../../services/reportPdf';
import { isSupabaseConfigured, supabase } from '../../services/supabase';
import { DailyReportArchiveItem, DailyReportRow, DailyReportSnapshot, getDailyReportSnapshot, listDailyReportSnapshots, saveDailyReportSnapshot } from '../../services/dailyReportArchive';
import { phoneKey } from '../../services/customerHistory';
import { LoadingState } from '../common/LoadingState';
import { confirmDialog } from '../../services/dialogs';

interface DbOrderRow {
  id: string;
  order_date: string;
  assigned_to: string | null;
  status: string;
  customer_phone: string | null;
  alt_phone: string | null;
  is_void: boolean;
  locked_by: string | null;
  locked_at: string | null;
}

const localDateIso = (value: Date | string) => {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const csvCell = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
// Keep this list aligned with the live order_status enum; in_progress exists
// only in the UI and is represented by the order lock columns in Supabase.
const OPEN_DB_STATUSES = ['not_contacted', 'call_back_requested'];
// "No answer" / "not available" are final outcomes: they stay in the call log only and never come back as backlog on later days.
const PREVIOUS_ATTEMPT_STATUSES: string[] = [];
const PAGE_SIZE = 1000;

const fetchEveryPage = async (makeQuery: () => any): Promise<DbOrderRow[]> => {
  const rows: DbOrderRow[] = [];
  for (let start = 0; ; start += PAGE_SIZE) {
    const { data, error } = await makeQuery().range(start, start + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data || []) as DbOrderRow[]));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
};
const isOpenStatus = (status: string) => OPEN_DB_STATUSES.includes(status);
const isFailedPreviousAttempt = (order: DbOrderRow, selectedDate: string, failedTodayIds: Set<string>) =>
  order.order_date < selectedDate && PREVIOUS_ATTEMPT_STATUSES.includes(order.status) && !failedTodayIds.has(order.id);

export const DailyReport: React.FC = () => {
  const { users, customerCalls, currentUser, settings } = useApp();
  const [selectedDate, setSelectedDate] = useState(localDateIso(new Date()));
  const [dailyOrders, setDailyOrders] = useState<DbOrderRow[]>([]);
  const [openOrders, setOpenOrders] = useState<DbOrderRow[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(true);
  const [ordersError, setOrdersError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [savedArchive, setSavedArchive] = useState<DailyReportArchiveItem | null>(null);
  const [viewingSaved, setViewingSaved] = useState(false);
  const [savedDates, setSavedDates] = useState<Array<{ date: string; savedAt: string }>>([]);
  const agents = useMemo(() => users.filter((user) => user.role === 'customer_service'), [users]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoadingOrders(true);
      setOrdersError('');
      if (!isSupabaseConfigured()) {
        if (!cancelled) {
          setDailyOrders([]);
          setOpenOrders([]);
          setOrdersError('الاتصال بقاعدة البيانات غير مضبوط؛ لا يمكن حساب الأرشيف والمتبقي بالكامل.');
          setLoadingOrders(false);
        }
        return;
      }
      try {
        const daily = await fetchEveryPage(() => supabase.from('orders')
          .select('id,order_date,assigned_to,status,customer_phone,alt_phone,is_void,locked_by,locked_at')
          .eq('order_date', selectedDate).eq('is_void', false).order('id', { ascending: true }));
        const outstanding = await fetchEveryPage(() => supabase.from('orders')
          .select('id,order_date,assigned_to,status,customer_phone,alt_phone,is_void,locked_by,locked_at')
          .lte('order_date', selectedDate).eq('is_void', false).in('status', [...OPEN_DB_STATUSES, ...PREVIOUS_ATTEMPT_STATUSES])
          .order('order_date', { ascending: true }).order('id', { ascending: true }));
        if (!cancelled) {
          setDailyOrders(daily);
          setOpenOrders(outstanding);
        }
      } catch (error) {
        if (!cancelled) setOrdersError(error instanceof Error ? error.message : 'تعذر تحميل بيانات الطلبات.');
      } finally {
        if (!cancelled) setLoadingOrders(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [selectedDate]);

  useEffect(() => {
    let cancelled = false;
    setViewingSaved(false);
    setSaveMessage('');
    void getDailyReportSnapshot(selectedDate).then((item) => { if (!cancelled) setSavedArchive(item); });
    void listDailyReportSnapshots().then((dates) => { if (!cancelled) setSavedDates(dates); });
    return () => { cancelled = true; };
  }, [selectedDate]);

  const calculated = useMemo<DailyReportSnapshot>(() => {
    const timeoutMs = Math.max(1, settings.agentLockTimeoutMinutes || 5) * 60 * 1000;
    const now = Date.now();
    const activelyLocked = (order: DbOrderRow) => Boolean(
      selectedDate === localDateIso(new Date()) && order.locked_by && order.locked_at &&
      now - new Date(order.locked_at).getTime() < timeoutMs
    );
    const outstandingToday = openOrders.filter((order) => order.order_date === selectedDate && isOpenStatus(order.status));
    const dayCalls = customerCalls.filter((call) => localDateIso(call.createdAt) === selectedDate);
    const failedTodayIds = new Set(dayCalls.filter((call) => call.callResult === 'no_answer' || call.callResult === 'unavailable').map((call) => call.orderId));
    const outstandingBacklog = openOrders.filter((order) => order.order_date < selectedDate && (isOpenStatus(order.status) || isFailedPreviousAttempt(order, selectedDate, failedTodayIds)));
    const parent = dailyOrders.map((_, index) => index);
    const findRoot = (index: number): number => {
      if (parent[index] !== index) parent[index] = findRoot(parent[index]);
      return parent[index];
    };
    const phoneOwner = new Map<string, number>();
    dailyOrders.forEach((order, index) => {
      [order.customer_phone, order.alt_phone].map((phone) => phoneKey(phone || '')).filter((key) => key.length >= 8).forEach((key) => {
        const owner = phoneOwner.get(key);
        if (owner === undefined) phoneOwner.set(key, index);
        else parent[findRoot(index)] = findRoot(owner);
      });
    });
    const uniqueCustomers = new Set(dailyOrders.flatMap((order, index) =>
      [order.customer_phone, order.alt_phone].some((phone) => phoneKey(phone || '').length >= 8) ? [findRoot(index)] : []
    )).size;
    const rows: DailyReportRow[] = agents.map((agent) => {
      const agentCalls = dayCalls.filter((call) => call.userId === agent.id);
      const newOrders = dailyOrders.filter((order) => order.assigned_to === agent.id);
      const agentOpen = openOrders.filter((order) => order.assigned_to === agent.id && (isOpenStatus(order.status) || isFailedPreviousAttempt(order, selectedDate, failedTodayIds)));
      const activeCalls = agentOpen.filter(activelyLocked).length;
      return {
        agentId: agent.id,
        agentName: agent.name,
        calls: agentCalls.length,
        tamam: agentCalls.filter((call) => call.callResult === 'tamam').length,
        problems: agentCalls.filter((call) => call.callResult === 'problem').length,
        noAnswer: agentCalls.filter((call) => call.callResult === 'no_answer').length,
        unavailable: agentCalls.filter((call) => call.callResult === 'unavailable').length,
        callbacks: agentCalls.filter((call) => call.callResult === 'callback_requested').length,
        newOrders: newOrders.length,
        backlog: agentOpen.filter((order) => order.order_date < selectedDate && !activelyLocked(order)).length,
        remaining: agentOpen.filter((order) => !activelyLocked(order)).length,
        activeCalls,
      };
    });
    const unassignedOpen = openOrders.filter((order) => !order.assigned_to && (isOpenStatus(order.status) || isFailedPreviousAttempt(order, selectedDate, failedTodayIds)));
    const unassigned = {
      newOrders: dailyOrders.filter((order) => !order.assigned_to).length,
      backlog: unassignedOpen.filter((order) => order.order_date < selectedDate && !activelyLocked(order)).length,
      remaining: unassignedOpen.filter((order) => !activelyLocked(order)).length,
      activeCalls: unassignedOpen.filter(activelyLocked).length,
    };
    return {
      date: selectedDate,
      totals: {
        newOrders: dailyOrders.length,
        uniqueCustomers,
        attemptedCalls: dayCalls.length,
        tamam: dayCalls.filter((call) => call.callResult === 'tamam').length,
        problems: dayCalls.filter((call) => call.callResult === 'problem').length,
        noAnswer: dayCalls.filter((call) => call.callResult === 'no_answer').length,
        unavailable: dayCalls.filter((call) => call.callResult === 'unavailable').length,
        callbacks: dayCalls.filter((call) => call.callResult === 'callback_requested').length,
        remainingNew: outstandingToday.filter((order) => !activelyLocked(order)).length,
        remainingBacklog: outstandingBacklog.filter((order) => !activelyLocked(order)).length,
        remainingTotal: openOrders.filter((order) => (isOpenStatus(order.status) || isFailedPreviousAttempt(order, selectedDate, failedTodayIds)) && !activelyLocked(order)).length,
        activeCalls: openOrders.filter((order) => isOpenStatus(order.status) && activelyLocked(order)).length,
      },
      rows,
      unassigned,
    };
  }, [agents, customerCalls, dailyOrders, openOrders, selectedDate, settings.agentLockTimeoutMinutes]);

  const snapshot = viewingSaved && savedArchive ? savedArchive.snapshot : calculated;
  const saveSnapshot = async () => {
    if (loadingOrders || ordersError) return;
    if (savedArchive && !await confirmDialog(`يوجد تقرير محفوظ ليوم ${selectedDate}. هل تريد استبدال النسخة المحفوظة بالأرقام الحالية؟`)) return;
    setIsSaving(true);
    setSaveMessage('');
    const result = await saveDailyReportSnapshot(calculated, currentUser?.id);
    setIsSaving(false);
    if (result.error) {
      setSaveMessage(`تعذر حفظ النسخة. تأكد من تشغيل db/daily_report_snapshots.sql. التفاصيل: ${result.error}`);
      return;
    }
    const savedAt = result.savedAt || new Date().toISOString();
    setSavedArchive({ date: selectedDate, savedAt, snapshot: calculated });
    setSavedDates((previous) => [{ date: selectedDate, savedAt }, ...previous.filter((entry) => entry.date !== selectedDate)]);
    setViewingSaved(true);
    setSaveMessage('تم حفظ لقطة التقرير اليومية.');
  };

  const exportDailyCsv = () => {
    const header = ['التاريخ', 'نوع الصف', 'الاسم', 'الأوردرات الجديدة', 'أوردرات قديمة متبقية', 'محاولات الاتصال', 'راضي', 'مشكلة', 'لم يرد', 'غير متاح', 'معاودة اتصال', 'المتبقي للاتصال', 'قيد المحاولة'];
    const lines = [header, ...snapshot.rows.map((row) => [snapshot.date, 'موظف', row.agentName, row.newOrders, row.backlog, row.calls, row.tamam, row.problems, row.noAnswer, row.unavailable, row.callbacks, row.remaining, row.activeCalls])];
    lines.push([snapshot.date, 'غير موزع', '', snapshot.unassigned.newOrders, snapshot.unassigned.backlog, '', '', '', '', '', '', snapshot.unassigned.remaining, snapshot.unassigned.activeCalls]);
    const blob = new Blob([`\ufeff${lines.map((line) => line.map(csvCell).join(',')).join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `daily-call-center-report-${snapshot.date}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const printPdf = () => printDailyFeedbackReport(snapshot);
  const totalNewWork = snapshot.totals.newOrders + snapshot.totals.remainingBacklog;

  return (
    <div className="space-y-5">
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-red-50 px-3 py-1 text-[11px] font-bold text-red-700"><CalendarIcon size={14} /> تقرير تشغيلي بتاريخ محدد</div>
            <h3 className="text-lg font-black tracking-tight text-slate-950">ملخص يوم مركز خدمة العملاء</h3>
            <p className="mt-1 max-w-2xl text-xs leading-6 text-slate-500">نفصل الطلبات الجديدة عن المتبقي القديم، ونحسب المكالمات كمحاولات فعلية. «لم يرد» و«غير متاح» نتائج اتصال وليستا ضمن المتبقي.</p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="grid gap-1 text-[11px] font-bold text-slate-600" htmlFor="daily-report-date">التاريخ<input id="daily-report-date" type="date" value={selectedDate} onChange={(event) => setSelectedDate(event.target.value)} className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800 outline-none focus:border-red-400" /></label>
            {savedDates.length > 0 && <label className="grid gap-1 text-[11px] font-bold text-slate-600">نسخة محفوظة<select value={savedArchive?.date || ''} onChange={(event) => event.target.value && setSelectedDate(event.target.value)} className="h-10 min-w-40 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-800"><option value="">اختر تاريخاً محفوظاً</option>{savedDates.map((item) => <option key={item.date} value={item.date}>{item.date}</option>)}</select></label>}
            <button onClick={exportDailyCsv} className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-3 text-xs font-bold text-white hover:bg-slate-800"><DownloadIcon size={15} /> CSV</button>
            <button onClick={printPdf} className="inline-flex h-10 items-center gap-2 rounded-xl bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-700"><DownloadIcon size={15} /> PDF / طباعة</button>
            <button onClick={saveSnapshot} disabled={isSaving || loadingOrders || Boolean(ordersError)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">{isSaving ? 'جارٍ الحفظ…' : savedArchive ? 'تحديث النسخة المحفوظة' : 'حفظ نسخة اليوم'}</button>
          </div>
        </div>
        {savedArchive && <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"><span>توجد نسخة محفوظة بتاريخ {savedArchive.date} — آخر حفظ: {new Date(savedArchive.savedAt).toLocaleString('ar-EG')}</span><button type="button" onClick={() => setViewingSaved(!viewingSaved)} className="font-black underline">{viewingSaved ? 'عرض الأرقام الحالية' : 'عرض النسخة المحفوظة'}</button></div>}
        {saveMessage && <p className="mt-3 text-xs font-bold text-emerald-700">{saveMessage}</p>}
        {ordersError && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs font-bold leading-5 text-amber-800">{ordersError}</p>}
        {loadingOrders && <div className="mt-3"><LoadingState label="جاري تحميل بيانات التقرير…" detail="بنراجع أوردرات اليوم والمتبقي من الأيام السابقة" /></div>}
      </div>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi label="طلبات جديدة" value={snapshot.totals.newOrders} tone="blue" icon={<DownloadIcon size={16} />} />
        <Kpi label="عملاء فريدون ضمن الجديد" value={snapshot.totals.uniqueCustomers} tone="violet" icon={<UsersIcon size={16} />} />
        <Kpi label="محاولات اتصال مسجلة اليوم" value={snapshot.totals.attemptedCalls} tone="slate" icon={<PhoneIcon />} />
        <Kpi label="المتبقي للاتصال فعلاً" value={snapshot.totals.remainingTotal} tone="amber" icon={<ClockIcon size={16} />} />
        <Kpi label="قديم متبقٍ من أيام سابقة" value={snapshot.totals.remainingBacklog} tone="amber" icon={<ClockIcon size={16} />} />
        <Kpi label="لم يرد (نتيجة نهائية للمحاولة)" value={snapshot.totals.noAnswer} tone="slate" icon={<PhoneIcon />} />
        <Kpi label="غير متاح (نتيجة نهائية للمحاولة)" value={snapshot.totals.unavailable} tone="slate" icon={<PhoneIcon />} />
        <Kpi label="قيد الاتصال الآن" value={snapshot.totals.activeCalls} tone="blue" icon={<ClockIcon size={16} />} />
      </div>

      <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2"><div><h4 className="font-black text-slate-900">تفصيل الموظفين والحمل</h4><p className="mt-1 text-[11px] text-slate-500">الحمل المفتوح = طلبات غير متصلة بعد + طلبات طلبت معاودة الاتصال. المحاولات ذات نتيجة نهائية لا تدخل في المتبقي.</p></div><span className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600">{totalNewWork} طلباً ضمن حمل اليوم (الجديد + القديم المتبقي)</span></div>
        <div className="overflow-x-auto rounded-2xl border border-slate-200"><table className="w-full min-w-[1080px] text-right text-xs">
          <thead className="bg-slate-50 text-[11px] font-black text-slate-600"><tr><th className="p-3">الموظف</th><th className="p-3">طلبات جديدة</th><th className="p-3">قديم متبقٍ</th><th className="p-3">محاولات اليوم</th><th className="p-3">راضي</th><th className="p-3">مشكلة</th><th className="p-3">لم يرد</th><th className="p-3">غير متاح</th><th className="p-3">معاودة اتصال</th><th className="p-3">متبقي للاتصال</th><th className="p-3">قيد المحاولة</th></tr></thead>
          <tbody className="divide-y divide-slate-100 bg-white">{snapshot.rows.map((row) => <tr key={row.agentId} className="hover:bg-slate-50"><td className="p-3 font-bold text-slate-900">{row.agentName}</td><td className="p-3">{row.newOrders}</td><td className="p-3">{row.backlog}</td><td className="p-3 font-black text-blue-700">{row.calls}</td><td className="p-3 font-bold text-emerald-700">{row.tamam}</td><td className="p-3 font-bold text-red-700">{row.problems}</td><td className="p-3">{row.noAnswer}</td><td className="p-3">{row.unavailable}</td><td className="p-3">{row.callbacks}</td><td className="p-3 font-black text-amber-800">{row.remaining}</td><td className="p-3">{row.activeCalls}</td></tr>)}
            <tr className="bg-slate-50 font-bold"><td className="p-3">غير موزع</td><td className="p-3">{snapshot.unassigned.newOrders}</td><td className="p-3">{snapshot.unassigned.backlog}</td><td className="p-3" colSpan={6}>طلبات تحتاج توزيع أو استكمال إسناد</td><td className="p-3 text-amber-800">{snapshot.unassigned.remaining}</td><td className="p-3">{snapshot.unassigned.activeCalls}</td></tr>
          </tbody>
        </table></div>
        <p className="mt-3 text-[10px] leading-5 text-slate-500">{viewingSaved ? 'أنت تعرض لقطة محفوظة ثابتة؛ استخدم «عرض الأرقام الحالية» لمقارنة آخر حالة.' : 'الأرقام الحالية تُحمّل الطلبات المفتوحة من قاعدة البيانات عبر كل التواريخ، ولا تقتصر على نافذة الـ45 يوماً المعروضة في الشاشات التشغيلية.'} حالات «لم يرد» و«غير متاح» تظهران في نتائج المكالمات ولا تدخلان ضمن المتبقي للاتصال. الأوردرات تُعد طلبات مستقلة؛ عدد العملاء الفريدين محسوب منفصلاً على أساس الهاتف بعد التطبيع.</p>
      </div>
    </div>
  );
};

const PhoneIcon = () => <span aria-hidden="true" className="text-base leading-none">☎</span>;
const Kpi: React.FC<{ label: string; value: number; icon: React.ReactNode; tone: 'blue' | 'violet' | 'slate' | 'amber' }> = ({ label, value, icon, tone }) => {
  const tones = { blue: 'border-blue-100 bg-blue-50 text-blue-800', violet: 'border-violet-100 bg-violet-50 text-violet-800', slate: 'border-slate-200 bg-slate-50 text-slate-700', amber: 'border-amber-100 bg-amber-50 text-amber-800' };
  return <div className={`rounded-2xl border p-4 shadow-sm ${tones[tone]}`}><div className="flex items-center gap-2 text-[11px] font-black"><span>{icon}</span><span>{label}</span></div><div className="mt-3 text-2xl font-black tabular-nums">{value.toLocaleString('ar-EG')}</div></div>;
};
