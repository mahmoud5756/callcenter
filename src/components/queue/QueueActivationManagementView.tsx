import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { OrderStatus, QueueFileActivation } from '../../types';
import { PhoneCallIcon, ClockIcon, ShieldIcon, UserIcon, BuildingIcon, CheckCircleIcon, AlertCircleIcon } from '../icons/SvgIcons';
import {
  calculateActivationReport,
  createActivationNotification,
  listActivationDailyReports,
  listActivationNotifications,
  markActivationNotificationRead,
  QueueActivationDailyReport,
  QueueActivationNotification,
  saveActivationDailyReport,
  todayIso,
} from '../../services/activationReports';

const STATUS_OPTIONS: Array<{ value: OrderStatus; label: string }> = [
  { value: 'pending', label: 'لم يتم الاتصال' },
  { value: 'callback_requested', label: 'معاودة الاتصال' },
  { value: 'no_answer', label: 'لم يرد' },
  { value: 'unavailable', label: 'غير متاح' },
  { value: 'not_reached', label: 'لم يتم الوصول' },
  { value: 'in_progress', label: 'قيد الاتصال' },
];

const formatDate = (value?: string) => value
  ? new Intl.DateTimeFormat('ar-EG', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value))
  : '—';

const modeMeta = (mode: QueueFileActivation['mode']) => {
  if (mode === 'auto') return { label: 'تشغيل تلقائي', className: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' };
  if (mode === 'manual') return { label: 'تشغيل يدوي', className: 'bg-blue-50 text-blue-700 border-blue-200', dot: 'bg-blue-500' };
  return { label: 'متوقف', className: 'bg-slate-100 text-slate-500 border-slate-200', dot: 'bg-slate-400' };
};

export const QueueActivationManagementView: React.FC = () => {
  const {
    currentUser,
    allOrders,
    customerCalls,
    problems,
    importedFiles,
    queueActivations,
    users,
    branches,
    createQueueActivation,
    stopQueueActivation,
    setActiveTab,
  } = useApp();

  const openFiles = useMemo(() => importedFiles.filter((file) => file.status !== 'closed'), [importedFiles]);
  const liveActivations = useMemo(
    () => queueActivations.filter((activation) => !activation.endedAt && activation.mode !== 'stopped'),
    [queueActivations]
  );
  const activeFileIds = useMemo(() => new Set(liveActivations.map((activation) => activation.importedFileId)), [liveActivations]);

  const [fileId, setFileId] = useState(openFiles[0]?.id || '');
  const [branchName, setBranchName] = useState('');
  const [mode, setMode] = useState<'manual' | 'auto'>('manual');
  const [duration, setDuration] = useState('');
  const [priority, setPriority] = useState('0');
  const [allowedStatuses, setAllowedStatuses] = useState<OrderStatus[]>(['pending', 'callback_requested', 'no_answer', 'unavailable', 'not_reached']);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [filter, setFilter] = useState<'all' | 'live' | 'stopped'>('live');
  const [dailyReports, setDailyReports] = useState<QueueActivationDailyReport[]>([]);
  const [notifications, setNotifications] = useState<QueueActivationNotification[]>([]);
  const [savingReportId, setSavingReportId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [reportsResult, notificationsResult] = await Promise.all([listActivationDailyReports(todayIso(), todayIso()), listActivationNotifications()]);
      if (cancelled) return;
      if (!reportsResult.error) setDailyReports(reportsResult.data);
      if (!notificationsResult.error) setNotifications(notificationsResult.data);
    })();
    return () => { cancelled = true; };
  }, []);

  const reportFor = (activation: QueueFileActivation) => calculateActivationReport(activation, allOrders, customerCalls, problems);
  const visibleNotifications = notifications.filter((notification) => !currentUser || !(notification.readBy || []).includes(currentUser.id));
  const reportMap = useMemo(() => new Map(dailyReports.map((report) => [report.activationId, report])), [dailyReports]);

  const handleSaveReport = async (activation: QueueFileActivation) => {
    if (!currentUser) return;
    setSavingReportId(activation.id);
    const report = reportFor(activation);
    const result = await saveActivationDailyReport(report, currentUser.id);
    setSavingReportId(null);
    if (!result.success) setNotice({ type: 'error', text: result.error || 'تعذر حفظ التقرير اليومي.' });
    else {
      setDailyReports((current) => [report, ...current.filter((item) => item.activationId !== report.activationId)]);
      setNotice({ type: 'success', text: 'تم حفظ التقرير اليومي وربطه بالتفعيل والملف.' });
      await createActivationNotification({ activationId: activation.id, importedFileId: activation.importedFileId, notificationType: 'daily_summary', severity: 'success', title: 'تم حفظ تقرير يومي', message: `تم حفظ تقرير ${getFileName(activation.importedFileId)} بتاريخ ${report.reportDate}` });
    }
  };

  const handleMarkRead = async (notification: QueueActivationNotification) => {
    if (!notification.id || !currentUser) return;
    await markActivationNotificationRead(notification.id, currentUser.id, notification.readBy);
    setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, readBy: [...(item.readBy || []), currentUser.id] } : item));
  };

  const branchOptions = useMemo(() => {
    const names = new Set<string>();
    branches.forEach((branch) => names.add(branch.name));
    importedFiles.forEach(() => undefined);
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'ar'));
  }, [branches, importedFiles]);

  const filteredActivations = useMemo(() => queueActivations.filter((activation) => {
    if (filter === 'live') return !activation.endedAt && activation.mode !== 'stopped';
    if (filter === 'stopped') return Boolean(activation.endedAt) || activation.mode === 'stopped';
    return true;
  }), [queueActivations, filter]);

  const toggleStatus = (status: OrderStatus) => {
    setAllowedStatuses((current) => current.includes(status) ? current.filter((item) => item !== status) : [...current, status]);
  };

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setNotice(null);
    if (!fileId) return setNotice({ type: 'error', text: 'اختار ملف الشيفت الأول.' });
    if (!allowedStatuses.length) return setNotice({ type: 'error', text: 'اختار حالة واحدة على الأقل للظهور في الطابور.' });
    setSaving(true);
    const result = await createQueueActivation({
      importedFileId: fileId,
      branchName: branchName || undefined,
      mode,
      allowedStatuses,
      priority: Math.max(0, Number(priority) || 0),
      durationMinutes: duration ? Math.max(1, Number(duration)) : undefined,
    });
    setSaving(false);
    if (!result.success) return setNotice({ type: 'error', text: result.error || 'تعذر تشغيل الملف.' });
    setNotice({ type: 'success', text: `تم ${mode === 'manual' ? 'تشغيل' : 'جدولة'} الملف بنجاح، والطابور سيطبّق القواعد الجديدة فورًا.` });
    setDuration('');
    setPriority('0');
  };

  const getFileName = (id: string) => importedFiles.find((file) => file.id === id)?.fileName || 'ملف غير معروف';
  const roleLabel = currentUser?.role === 'admin' ? 'أدمن' : 'مدير';

  if (!currentUser || !['admin', 'manager'].includes(currentUser.role)) {
    return (
      <div className="rounded-3xl border border-red-100 bg-white p-10 text-center shadow-sm">
        <ShieldIcon size={36} className="mx-auto text-red-500" />
        <h2 className="mt-4 text-lg font-black text-slate-900">الشاشة متاحة للمدير والأدمن فقط</h2>
        <p className="mt-2 text-sm text-slate-500">لا تملك صلاحية التحكم في تشغيل ملفات الشيفت.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6" dir="rtl">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold text-red-600"><PhoneCallIcon size={16} /> مركز التحكم في الطابور</div>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900">إدارة تفعيلات الشيفتات</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">شغّل أي ملف مفتوح يدويًا أو تلقائيًا، حدّد ما يظهر للفريق، وأوقف التفعيل بدون تغيير حالة الأوردرات أو حذف المكالمات.</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-sm"><span className="text-slate-400">المتحكم الحالي</span><span className="mr-2 font-black text-slate-800">{currentUser.name} · {roleLabel}</span></div>
      </header>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-100 bg-gradient-to-br from-emerald-50 to-white p-4"><div className="flex items-center justify-between"><span className="text-xs font-bold text-emerald-700">تفعيلات نشطة</span><span className="rounded-xl bg-white p-2 text-emerald-600 shadow-sm"><CheckCircleIcon size={18} /></span></div><strong className="mt-3 block text-3xl font-black text-emerald-800">{liveActivations.length}</strong><span className="text-[11px] text-emerald-600">تظهر الآن في الطابور</span></div>
        <div className="rounded-2xl border border-blue-100 bg-gradient-to-br from-blue-50 to-white p-4"><div className="flex items-center justify-between"><span className="text-xs font-bold text-blue-700">تشغيل يدوي</span><span className="rounded-xl bg-white p-2 text-blue-600 shadow-sm"><UserIcon size={18} /></span></div><strong className="mt-3 block text-3xl font-black text-blue-800">{liveActivations.filter((a) => a.mode === 'manual').length}</strong><span className="text-[11px] text-blue-600">ملفات تحت تحكم الإدارة</span></div>
        <div className="rounded-2xl border border-violet-100 bg-gradient-to-br from-violet-50 to-white p-4"><div className="flex items-center justify-between"><span className="text-xs font-bold text-violet-700">تشغيل تلقائي</span><span className="rounded-xl bg-white p-2 text-violet-600 shadow-sm"><ClockIcon size={18} /></span></div><strong className="mt-3 block text-3xl font-black text-violet-800">{liveActivations.filter((a) => a.mode === 'auto').length}</strong><span className="text-[11px] text-violet-600">تعمل حسب قواعد النظام</span></div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex items-center justify-between"><span className="text-xs font-bold text-slate-600">ملفات مفتوحة</span><span className="rounded-xl bg-slate-50 p-2 text-slate-600"><BuildingIcon size={18} /></span></div><strong className="mt-3 block text-3xl font-black text-slate-800">{openFiles.length}</strong><span className="text-[11px] text-slate-500">جاهزة للتشغيل</span></div>
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.5fr)]">
        <form onSubmit={handleCreate} className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-3"><div><h2 className="text-lg font-black text-slate-900">تشغيل تفعيل جديد</h2><p className="mt-1 text-xs text-slate-500">الإعدادات هنا تتحكم في الظهور فقط، ولا تعدّل بيانات الأوردر.</p></div><span className="rounded-xl bg-red-50 px-3 py-1.5 text-[11px] font-black text-red-700">{mode === 'manual' ? 'تحكم يدوي' : 'تشغيل تلقائي'}</span></div>
          <div className="space-y-4">
            <label className="block"><span className="mb-1.5 block text-xs font-bold text-slate-600">ملف الشيفت</span><select value={fileId} onChange={(e) => setFileId(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-800 outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100"><option value="">اختار ملف مفتوح</option>{openFiles.map((file) => <option key={file.id} value={file.id}>{file.fileName} · شيفت {file.shiftDate || 'غير محدد'}{activeFileIds.has(file.id) ? ' · نشط' : ''}</option>)}</select></label>
            <div><span className="mb-1.5 block text-xs font-bold text-slate-600">وضع التشغيل</span><div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => setMode('manual')} className={`rounded-xl border px-3 py-3 text-right transition ${mode === 'manual' ? 'border-blue-400 bg-blue-50 text-blue-800 ring-2 ring-blue-100' : 'border-slate-200 bg-slate-50 text-slate-600'}`}><span className="block text-sm font-black">يدوي</span><span className="mt-1 block text-[10px] opacity-75">تشغيل الآن لمدة محددة</span></button><button type="button" onClick={() => setMode('auto')} className={`rounded-xl border px-3 py-3 text-right transition ${mode === 'auto' ? 'border-emerald-400 bg-emerald-50 text-emerald-800 ring-2 ring-emerald-100' : 'border-slate-200 bg-slate-50 text-slate-600'}`}><span className="block text-sm font-black">تلقائي</span><span className="mt-1 block text-[10px] opacity-75">حسب أولوية النظام</span></button></div></div>
            <div className="grid grid-cols-2 gap-3"><label className="block"><span className="mb-1.5 block text-xs font-bold text-slate-600">الفرع <span className="font-normal text-slate-400">(اختياري)</span></span><select value={branchName} onChange={(e) => setBranchName(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold text-slate-800 outline-none"><option value="">كل الفروع</option>{branchOptions.map((branch) => <option key={branch} value={branch}>{branch}</option>)}</select></label><label className="block"><span className="mb-1.5 block text-xs font-bold text-slate-600">الأولوية</span><input type="number" min="0" max="99" value={priority} onChange={(e) => setPriority(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold outline-none" /></label></div>
            <label className="block"><span className="mb-1.5 block text-xs font-bold text-slate-600">مدة التشغيل بالدقائق <span className="font-normal text-slate-400">(اختياري)</span></span><input type="number" min="1" placeholder="بدون انتهاء تلقائي" value={duration} onChange={(e) => setDuration(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-bold outline-none" /></label>
            <div><div className="mb-2 flex items-center justify-between"><span className="text-xs font-bold text-slate-600">الحالات التي تظهر</span><button type="button" onClick={() => setAllowedStatuses(STATUS_OPTIONS.map((item) => item.value))} className="text-[11px] font-bold text-red-600">تحديد الكل</button></div><div className="grid grid-cols-2 gap-2">{STATUS_OPTIONS.map((status) => <label key={status.value} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-2.5 py-2 text-[11px] font-bold ${allowedStatuses.includes(status.value) ? 'border-red-200 bg-red-50 text-red-800' : 'border-slate-200 bg-slate-50 text-slate-500'}`}><input type="checkbox" checked={allowedStatuses.includes(status.value)} onChange={() => toggleStatus(status.value)} className="accent-red-600" />{status.label}</label>)}</div></div>
            {notice && <div className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold ${notice.type === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-red-200 bg-red-50 text-red-700'}`}><AlertCircleIcon size={16} className="mt-0.5 shrink-0" />{notice.text}</div>}
            <button disabled={saving || !openFiles.length} className="w-full rounded-xl bg-red-600 px-4 py-3 text-sm font-black text-white shadow-sm hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50">{saving ? 'جاري حفظ التفعيل…' : mode === 'manual' ? 'تشغيل الملف يدويًا' : 'تشغيل الملف تلقائيًا'}</button>
          </div>
        </form>

        <section className="min-w-0 rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-5 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-lg font-black text-slate-900">سجل التفعيلات</h2><p className="mt-1 text-xs text-slate-500">تحكم مباشر في الملفات التي يسمح لها بالظهور داخل الطابور.</p></div><div className="flex rounded-xl bg-slate-100 p-1 text-[11px] font-bold"><button onClick={() => setFilter('live')} className={`rounded-lg px-3 py-1.5 ${filter === 'live' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500'}`}>النشطة ({liveActivations.length})</button><button onClick={() => setFilter('all')} className={`rounded-lg px-3 py-1.5 ${filter === 'all' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'}`}>الكل</button><button onClick={() => setFilter('stopped')} className={`rounded-lg px-3 py-1.5 ${filter === 'stopped' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'}`}>المتوقفة</button></div></div>
          {filteredActivations.length === 0 ? <div className="p-10 text-center"><PhoneCallIcon size={30} className="mx-auto text-slate-300" /><p className="mt-3 text-sm font-bold text-slate-600">لا توجد تفعيلات في هذا العرض</p><p className="mt-1 text-xs text-slate-400">شغّل ملفًا من النموذج لبدء التحكم في الطابور.</p></div> : <div className="divide-y divide-slate-100">{filteredActivations.map((activation) => { const meta = modeMeta(activation.mode); return <article key={activation.id} className="p-5 transition hover:bg-slate-50/70"><div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-black ${meta.className}`}><span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />{meta.label}</span><span className="text-[11px] font-bold text-slate-400">أولوية {activation.priority}</span>{activation.durationMinutes && <span className="text-[11px] font-bold text-slate-400">لمدة {activation.durationMinutes} دقيقة</span>}</div><h3 className="mt-2 truncate text-sm font-black text-slate-900">{getFileName(activation.importedFileId)}</h3><div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500"><span>شيفت مرتبط بالملف</span><span>{activation.branchName ? `فرع ${activation.branchName}` : 'كل الفروع'}</span><span>بدأ {formatDate(activation.startedAt)}</span></div></div><div className="flex shrink-0 items-center gap-2"><button onClick={() => setActiveTab('queue')} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-700 hover:border-red-200 hover:text-red-700">فتح الطابور</button>{!activation.endedAt && activation.mode !== 'stopped' && <button onClick={async () => { const result = await stopQueueActivation(activation.id); if (!result.success) setNotice({ type: 'error', text: result.error || 'تعذر إيقاف التفعيل.' }); else setNotice({ type: 'success', text: 'تم إيقاف التفعيل وإخفاء أوردراته من الطابور.' }); }} className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-black text-white hover:bg-slate-700">إيقاف التفعيل</button>}</div></div><div className="mt-3 flex flex-wrap gap-1.5">{activation.allowedStatuses.map((status) => <span key={status} className="rounded-lg bg-slate-100 px-2 py-1 text-[10px] font-bold text-slate-600">{STATUS_OPTIONS.find((item) => item.value === status)?.label || status}</span>)}</div></article>; })}</div>}
        </section>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)]">
        <section className="rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 p-5"><div><h2 className="text-lg font-black text-slate-900">التقرير التشغيلي اليومي</h2><p className="mt-1 text-xs text-slate-500">أرقام كل تفعيل اليوم: الإنجاز، المحاولات، والمتبقي.</p></div><span className="rounded-xl bg-slate-100 px-3 py-1.5 text-[11px] font-black text-slate-600">{todayIso()}</span></div>
          {liveActivations.length === 0 ? <div className="p-8 text-center text-sm font-bold text-slate-500">شغّل تفعيلًا لبدء متابعة تقريره اليومي.</div> : <div className="divide-y divide-slate-100">{liveActivations.map((activation) => { const report = reportFor(activation); const saved = reportMap.has(activation.id); return <article key={activation.id} className="p-5"><div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between"><div><h3 className="text-sm font-black text-slate-900">{getFileName(activation.importedFileId)}</h3><p className="mt-1 text-[11px] text-slate-500">{activation.branchName ? `فرع ${activation.branchName}` : 'كل الفروع'} · {saved ? 'تم حفظ نسخة اليوم' : 'لم يتم حفظ نسخة اليوم'}</p></div><button onClick={() => handleSaveReport(activation)} disabled={savingReportId === activation.id} className="rounded-xl bg-red-600 px-3 py-2 text-xs font-black text-white hover:bg-red-700 disabled:opacity-50">{savingReportId === activation.id ? 'جاري الحفظ…' : saved ? 'تحديث التقرير' : 'حفظ التقرير اليومي'}</button></div><div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6"><div className="rounded-xl bg-slate-50 p-2 text-center"><strong className="block text-lg font-black text-slate-800">{report.totalOrders}</strong><span className="text-[10px] text-slate-500">الإجمالي</span></div><div className="rounded-xl bg-emerald-50 p-2 text-center"><strong className="block text-lg font-black text-emerald-700">{report.tamam}</strong><span className="text-[10px] text-emerald-600">تمام</span></div><div className="rounded-xl bg-red-50 p-2 text-center"><strong className="block text-lg font-black text-red-700">{report.problems}</strong><span className="text-[10px] text-red-600">مشاكل</span></div><div className="rounded-xl bg-blue-50 p-2 text-center"><strong className="block text-lg font-black text-blue-700">{report.attempts}</strong><span className="text-[10px] text-blue-600">محاولات</span></div><div className="rounded-xl bg-amber-50 p-2 text-center"><strong className="block text-lg font-black text-amber-700">{report.callbacks + report.noAnswer + report.unavailable}</strong><span className="text-[10px] text-amber-600">متابعة</span></div><div className="rounded-xl bg-violet-50 p-2 text-center"><strong className="block text-lg font-black text-violet-700">{report.remaining}</strong><span className="text-[10px] text-violet-600">متبقي</span></div></div></article>; })}</div>}
        </section>

        <section className="rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 p-5"><div><h2 className="text-lg font-black text-slate-900">تنبيهات التشغيل</h2><p className="mt-1 text-xs text-slate-500">المتبقي والأحداث التي تحتاج متابعة.</p></div><span className="rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-black text-red-700">{visibleNotifications.length} جديد</span></div>
          <div className="divide-y divide-slate-100">{liveActivations.filter((activation) => reportFor(activation).remaining > 0).slice(0, 3).map((activation) => { const report = reportFor(activation); return <div key={`backlog-${activation.id}`} className="flex gap-3 p-4"><span className="mt-0.5 rounded-xl bg-amber-50 p-2 text-amber-600"><AlertCircleIcon size={16} /></span><div><p className="text-xs font-black text-slate-800">متبقي يحتاج متابعة</p><p className="mt-1 text-[11px] leading-5 text-slate-500">{getFileName(activation.importedFileId)} لديه {report.remaining} أوردر متبقي في التفعيل الحالي.</p></div></div>; })}{visibleNotifications.slice(0, 5).map((notification) => <button key={notification.id} onClick={() => handleMarkRead(notification)} className="flex w-full gap-3 p-4 text-right hover:bg-slate-50"><span className={`mt-0.5 rounded-xl p-2 ${notification.severity === 'critical' ? 'bg-red-50 text-red-600' : notification.severity === 'success' ? 'bg-emerald-50 text-emerald-600' : 'bg-blue-50 text-blue-600'}`}><AlertCircleIcon size={16} /></span><span><strong className="block text-xs font-black text-slate-800">{notification.title}</strong><span className="mt-1 block text-[11px] leading-5 text-slate-500">{notification.message}</span></span></button>)}{visibleNotifications.length === 0 && !liveActivations.some((activation) => reportFor(activation).remaining > 0) && <div className="p-8 text-center"><CheckCircleIcon size={30} className="mx-auto text-emerald-400" /><p className="mt-3 text-sm font-bold text-slate-600">لا توجد تنبيهات جديدة</p><p className="mt-1 text-xs text-slate-400">التشغيل مستقر حاليًا.</p></div>}</div>
        </section>
      </div>
    </div>
  );
};
