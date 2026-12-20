import React, { useState, useMemo, useEffect } from 'react';
import { PhoneNumber } from '../common/PhoneNumber';
import { useApp } from '../../context/AppContext';
import {
  PhoneCallIcon,
  SearchIcon,
  ClockIcon,
  LockIcon,
  FlameIcon,
  SparklesIcon,
  LayoutGridIcon,
  LayoutListIcon,
  BuildingIcon,
  UserIcon,
  UtensilsIcon,
  PhoneIcon,
  EyeIcon,
  ShieldIcon,
} from '../icons/SvgIcons';
import { ZeroState } from '../common/ZeroState';
import { OrderItemsList } from '../common/OrderItemsList';
import { OrderStatus, Order } from '../../types';
import { formatItemName } from '../../services/arabicItemFixer';
import { formatCompensationType } from '../../services/compensationHelpers';
import { findReplacementOrder } from '../../services/archiveRules';
import { LoadingState } from '../common/LoadingState';
import { confirmDialog, alertDialog, promptDialog } from '../../services/dialogs';
import { hasPermission, usePermissionConfig } from '../../services/permissions';

const QUEUE_BATCH_SIZE = 24;

const QueueCardSkeleton: React.FC = () => (
  <div className="queue-skeleton rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4" aria-hidden="true">
    <div className="flex items-start justify-between gap-3">
      <div className="flex-1 space-y-2">
        <div className="queue-skeleton-line h-5 w-2/3 rounded-md" />
        <div className="queue-skeleton-line h-4 w-1/2 rounded-md" />
      </div>
      <div className="queue-skeleton-line h-6 w-24 rounded-full" />
    </div>
    <div className="queue-skeleton-line h-10 w-full rounded-xl" />
    <div className="flex items-center justify-between gap-3">
      <div className="queue-skeleton-line h-4 w-2/5 rounded-md" />
      <div className="queue-skeleton-line h-4 w-1/4 rounded-md" />
    </div>
    <div className="queue-skeleton-line h-9 w-full rounded-xl" />
  </div>
);

interface CallQueueViewProps {
  // 'today' = the live active queue (today's orders only, per spec).
  // 'previous' = older orders still awaiting their first/next call.
  scope?: 'today' | 'previous';
}

export const CallQueueView: React.FC<CallQueueViewProps> = ({ scope = 'today' }) => {
  const {
    orders,
    allOrders,
    customerCalls,
    problems,
    setActiveCallModalOrderId,
    triggerClickToCall,
    currentUser,
    settings,
    blockFeedbackCustomer,
    importedFiles,
    updateImportedFileStatus,
  } = useApp();

  const handleCallAndStart = (order: Order) => {
    // 1. Instantly trigger click-to-call for MicroSIP / softphone / mobile
    triggerClickToCall(order.id, order.customerPhone);
    // 2. Open call assessment & logging modal immediately
    setActiveCallModalOrderId(order.id);
  };

  const handleBlockCustomer = async (order: Order) => {
    const confirmed = await confirmDialog(`حظر العميل ${order.customerName || order.customerPhone} من المتابعة والاتصال مستقبلاً؟`);
    if (!confirmed) return;
    const reason = (await promptDialog('سبب الحظر (مثال: إساءة أو ألفاظ غير لائقة):', 'سلوك غير لائق أثناء المكالمة', { title: 'سبب الحظر', tone: 'danger', confirmLabel: 'حظر العميل' }))?.trim();
    if (!reason) return;
    const result = await blockFeedbackCustomer(order.customerPhone, order.customerName, reason);
    if (!result.success) void alertDialog(result.error || 'تعذر حظر العميل');
    else if (result.savedLocally) void alertDialog('تم الحظر في الجلسة الحالية فقط؛ شغّل db/feedback_blocklist.sql لحفظه في Supabase.');
  };

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('pending_all');
  const [branchFilter, setBranchFilter] = useState<string>('all');
  const [fileFilter, setFileFilter] = useState<string>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [sortMode, setSortMode] = useState<'pdf' | 'algorithm' | 'time' | 'amount'>('pdf');
  const [viewLayout, setViewLayout] = useState<'cards' | 'table'>('cards');
  const [visibleCount, setVisibleCount] = useState(QUEUE_BATCH_SIZE);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  // No-answer/unavailable are final outcomes for today's attempt. A matching
  // call-log entry suppresses the order from either queue for the rest of today,
  // even if the separate orders.status update has not synchronized yet.
  const [todayIso, setTodayIso] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  useEffect(() => {
    const refreshToday = () => {
      const now = new Date();
      setTodayIso(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`);
    };
    const interval = window.setInterval(refreshToday, 60_000);
    window.addEventListener('focus', refreshToday);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshToday);
    };
  }, []);
  const localDateIso = (value: string) => {
    const date = new Date(value);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  const failedAttemptsToday = useMemo(() => new Set(customerCalls
    .filter((call) => {
      const created = new Date(call.createdAt);
      const callDate = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}-${String(created.getDate()).padStart(2, '0')}`;
      return callDate === todayIso && (call.callResult === 'no_answer' || call.callResult === 'unavailable');
    })
    .map((call) => call.orderId)), [customerCalls, todayIso]);
  const permissionConfig = usePermissionConfig();
  const openFileIds = useMemo(
    () => new Set(importedFiles.filter((file) => file.status !== 'closed').map((file) => file.id)),
    [importedFiles]
  );
  const visibleFiles = useMemo(
    () => importedFiles.filter((file) => file.status !== 'closed'),
    [importedFiles]
  );
  const fileBranchMap = useMemo(() => {
    const m = new Map<string, Set<string>>();
    allOrders.forEach((o) => {
      if (!o.importedFileId) return;
      (m.get(o.importedFileId) || m.set(o.importedFileId, new Set()).get(o.importedFileId)!).add((o.branchName || 'الرئيسي').trim());
    });
    return m;
  }, [allOrders]);
  const fileOptions = useMemo(() => {
    const isManager = ['admin', 'manager'].includes(currentUser?.role || '');
    const mine = new Set((currentUser?.assignedBranches || []).map((b) => b.trim()));
    // Old files with no orders in memory (older than the loaded window) stay listed so they can still be ended.
    const base = isManager ? importedFiles : visibleFiles.filter((f) => {
      const br = fileBranchMap.get(f.id);
      return !br || Array.from(br).every((b) => mine.has(b));
    });
    return [...base].sort((a, b) =>
      Number(a.status === 'closed') - Number(b.status === 'closed') ||
      String(b.shiftDate || '').localeCompare(String(a.shiftDate || '')));
  }, [currentUser?.role, currentUser?.assignedBranches, importedFiles, visibleFiles, fileBranchMap]);
  const scopedActionableOrders = useMemo(
    () =>
      orders.filter(
        (order) =>
          !failedAttemptsToday.has(order.id) &&
          !order.phoneInvalid && // number was marked "not this customer's" (ماطلبتش) - never call it
          (!order.importedFileId || openFileIds.has(order.importedFileId)) &&
          (fileFilter === 'all' || order.importedFileId === fileFilter) &&
          (scope === 'today'
            ? // Orders of an open file stay in the queue until someone presses "End shift", whatever the date.
              (order.importedFileId ? true : (order.orderDate === todayIso || localDateIso(order.createdAt) === todayIso)) &&
              ['pending', 'in_progress', 'callback_requested'].includes(order.status)
            : order.orderDate < todayIso && order.status === 'callback_requested')
      ),
    [orders, todayIso, scope, failedAttemptsToday, openFileIds, fileFilter]
  );

  const branches = useMemo(() => {
    const set = new Set<string>();
    scopedActionableOrders.forEach((o) => {
      if (o.branchName && !/TOTAL|المجموع|الاجمالي|الإجمالي/i.test(o.branchName)) {
        set.add(o.branchName.replace(/[\[\]]/g, '').trim());
      }
    });
    return Array.from(set);
  }, [scopedActionableOrders]);

  const filteredOrders = useMemo(() => {
    let result = scopedActionableOrders.filter((order) => {
      const matchSearch =
        order.customerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        order.customerPhone.includes(searchTerm) ||
        order.orderNumber.includes(searchTerm) ||
        order.branchName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (order.takerName && order.takerName.toLowerCase().includes(searchTerm.toLowerCase()));

      const matchStatus =
        statusFilter === 'all'
          ? true
          : statusFilter === 'pending_all'
          ? order.status === 'pending' || order.status === 'callback_requested'
          : order.status === statusFilter;

      const matchBranch = branchFilter === 'all' ? true : order.branchName === branchFilter;
      const matchPriority =
        priorityFilter === 'all' ? true : order.priorityLevel === priorityFilter;

      return matchSearch && matchStatus && matchBranch && matchPriority;
    });

    if (sortMode === 'pdf') {
      // Files in upload order (oldest shift first), inside each file exactly the PDF order.
      const fileRank = new Map<string, number>();
      [...importedFiles]
        .sort((a, b) => String(a.shiftDate || '').localeCompare(String(b.shiftDate || '')) || String(a.importedAt || '').localeCompare(String(b.importedAt || '')))
        .forEach((f, i) => fileRank.set(f.id, i));
      const num = (v: string) => { const n = parseInt(String(v).replace(/\D/g, ''), 10); return Number.isNaN(n) ? 0 : n; };
      result.sort((a, b) =>
        (fileRank.get(a.importedFileId || '') ?? 1e9) - (fileRank.get(b.importedFileId || '') ?? 1e9) ||
        (a.pdfSeq ?? 1e9) - (b.pdfSeq ?? 1e9) ||
        // orders uploaded before this feature have no position: oldest time, then order number
        a.orderTime.localeCompare(b.orderTime) ||
        num(a.orderNumber) - num(b.orderNumber)
      );
    } else if (sortMode === 'algorithm') {
      result.sort((a, b) => (b.priorityScore || 0) - (a.priorityScore || 0));
    } else if (sortMode === 'time') {
      result.sort((a, b) => b.orderTime.localeCompare(a.orderTime));
    } else if (sortMode === 'amount') {
      result.sort((a, b) => b.totalAmount - a.totalAmount);
    }

    return result;
  }, [scopedActionableOrders, searchTerm, statusFilter, branchFilter, fileFilter, priorityFilter, sortMode, importedFiles]);

  useEffect(() => {
    setVisibleCount(QUEUE_BATCH_SIZE);
    setIsLoadingMore(false);
  }, [searchTerm, statusFilter, branchFilter, fileFilter, priorityFilter, sortMode, scope]);

  const visibleOrders = filteredOrders.slice(0, visibleCount);
  const loadMore = () => {
    if (isLoadingMore) return;
    setIsLoadingMore(true);
    window.setTimeout(() => {
      setVisibleCount((current) => Math.min(current + QUEUE_BATCH_SIZE, filteredOrders.length));
      setIsLoadingMore(false);
    }, 450);
  };

  const pendingCompensationByPhone = useMemo(() => {
    const map = new Map<string, typeof problems[number]>();
    problems.forEach((problem) => {
      if (problem.compensationStatus === 'pending_compensation' && !map.has(problem.customerPhone)) {
        map.set(problem.customerPhone, problem);
      }
    });
    return map;
  }, [problems]);

  if (orders.length === 0) {
    return <ZeroState title="لا توجد بيانات حتى الآن. ابدأ برفع ملف العملاء" />;
  }

  if (scopedActionableOrders.length === 0) {
    return scope === 'today' ? (
      <ZeroState
        title="طابور المكالمات الأساسي فارغ حالياً"
        description="يعرض هذا الطابور أوردرات الشيفت الحالي، وأي ملف تم رفعه اليوم حتى لو كان تاريخ الشيفت أقدم."
        actionText="رفع تقرير طلبات POS اليوم"
      />
    ) : (
      <ZeroState
        title="لا توجد طلبات سابقة معلقة حالياً"
        description="لا توجد طلبات قديمة بانتظار محاولة اتصال أو إعادة محاولة حالياً. الأوردرات التي لم يرد أصحابها أو كانت هواتفهم غير متاحة تعود لهذا القسم في اليوم التالي، وتبقى نتائج محاولة اليوم ظاهرة في سجل الطلبات."
        hideAction
      />
    );
  }

  const getStatusBadge = (status: OrderStatus, isRetryQueue = false) => {
    switch (status) {
      case 'contacted_tamam':
        return (
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
            تم التواصل - تمام
          </span>
        );
      case 'contacted_problem':
        return (
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-red-50 text-red-700 border border-red-200">
            عنده مشكلة
          </span>
        );
      case 'in_progress':
        return (
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
            قيد الاتصال
          </span>
        );
      case 'no_answer':
        if (isRetryQueue) return <span title="آخر محاولة مسجلة: لم يرد" className="px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">إعادة محاولة اليوم</span>;
        return (
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
            لم يرد
          </span>
        );
      case 'unavailable':
        if (isRetryQueue) return <span title="آخر محاولة مسجلة: غير متاح" className="px-3 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200">إعادة محاولة اليوم</span>;
        return (
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200">
            غير متاح
          </span>
        );
      case 'callback_requested':
        return (
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200">
            معاودة الاتصال
          </span>
        );
      case 'pending':
      default:
        return (
          <span className="px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
            بانتظار الاتصال
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Open shifts: one row per uploaded file, with an always-visible "End shift" button */}
      {visibleFiles.length > 0 && (
        <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs p-4 space-y-2">
          <div className="text-xs font-black text-slate-500">الشيفتات المفتوحة ({visibleFiles.length})</div>
          <div className="flex flex-wrap gap-2">
            {[...visibleFiles]
              .sort((a, b) => String(b.shiftDate || '').localeCompare(String(a.shiftDate || '')))
              .map((file) => {
                const canEnd = hasPermission(currentUser, 'end_shift', permissionConfig) && (['admin', 'manager'].includes(currentUser?.role || '') || fileOptions.some((f) => f.id === file.id));
                const label = Array.from(fileBranchMap.get(file.id) || []).join('، ') || file.fileName;
                return (
                  <div key={file.id} className="flex items-center gap-2 pl-1 pr-3 py-1 rounded-2xl bg-slate-50 border border-slate-200">
                    <button type="button" onClick={() => setFileFilter(fileFilter === file.id ? 'all' : file.id)}
                      className={`text-xs font-bold ${fileFilter === file.id ? 'text-red-600' : 'text-slate-700'}`} title="عرض أوردرات هذا الشيفت فقط">
                      {label} — {file.shiftDate || file.uploadDate || 'غير محدد'}
                    </button>
                    {canEnd && (
                      <button type="button" onClick={async () => {
                        if (!await confirmDialog(`إنهاء الشيفت؟ ${label} (${file.shiftDate || ''}) هيتشال من الطابور.`)) return;
                        const result = await updateImportedFileStatus(file.id, 'closed');
                        if (!result.success) void alertDialog(result.error || 'تعذر إنهاء الشيفت');
                        else if (fileFilter === file.id) setFileFilter('all');
                      }} className="px-2.5 py-1 rounded-xl bg-slate-800 text-white text-[11px] font-bold hover:bg-slate-700">
                        إنهاء الشيفت
                      </button>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Top Filter and Search Bar */}
      <div className="bg-white rounded-3xl border border-slate-200/90 shadow-xs p-5 space-y-4">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          {/* Search Box */}
          <div className="relative flex-1">
            <SearchIcon
              size={17}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="البحث باسم العميل، رقم الموبايل (01...)، رقم الأوردر، اسم الكاشير، أو الفرع..."
              className="w-full pl-4 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all"
            />
          </div>

          {/* Layout Toggle (Cards vs Table) */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-end lg:self-auto border border-slate-200/80">
            <button
              onClick={() => setViewLayout('cards')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewLayout === 'cards'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGridIcon size={15} />
              <span>كروت المتابعة</span>
            </button>
            <button
              onClick={() => setViewLayout('table')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewLayout === 'table'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutListIcon size={15} />
              <span>جدول تفصيلي</span>
            </button>
          </div>
        </div>

        {/* Filter Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-400 ml-1">تصفية:</span>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500/20"
            >
              <option value="all">جميع الحالات ({scopedActionableOrders.length})</option>
              <option value="pending_all">المتبقي للمتابعة</option>
              <option value="pending">بانتظار الاتصال</option>
              <option value="callback_requested">معاودة الاتصال</option>
              <option value="no_answer">لم يرد</option>
              <option value="unavailable">غير متاح</option>
              <option value="not_reached">لم يتم الوصول</option>
            </select>

            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500/20"
            >
              <option value="all">كافة مستويات الأولوية</option>
              <option value="critical">أولوية قصوى</option>
              <option value="high">أولوية مرتفعة</option>
              <option value="medium">أولوية متوسطة</option>
              <option value="normal">عادية</option>
            </select>

            {branches.length > 0 && (
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500/20"
              >
                <option value="all">جميع الفروع</option>
                {branches.map((b) => (
                  <option key={b} value={b}>
                    فرع {b}
                  </option>
                ))}
              </select>
            )}

            {fileOptions.length > 0 && (
              <div className="flex items-center gap-1">
                <select
                  value={fileFilter}
                  onChange={(e) => setFileFilter(e.target.value)}
                  className="max-w-[260px] px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-500/20"
                  title="اختيار ملف الشيفت"
                >
                  <option value="all">كل ملفات الشيفت المفتوحة</option>
                  {fileOptions.map((file) => (
                    <option key={file.id} value={file.id}>
                      {Array.from(fileBranchMap.get(file.id) || []).join('، ') || file.fileName} — شيفت {file.shiftDate || file.uploadDate || 'غير محدد'}{file.status === 'closed' ? ' (مقفول)' : ''}
                    </option>
                  ))}
                </select>
                {fileFilter !== 'all' && (() => {
                  const file = importedFiles.find((item) => item.id === fileFilter);
                  if (!file) return null;
                  const nextStatus = file.status === 'closed' ? 'open' : 'closed';
                  if (nextStatus === 'open' && !hasPermission(currentUser, 'reopen_shift', permissionConfig)) return null;
                  if (nextStatus === 'closed' && !hasPermission(currentUser, 'end_shift', permissionConfig)) return null;
                  return <button type="button" onClick={async () => {
                    const ok = await confirmDialog(nextStatus === 'closed' ? `إنهاء الشيفت؟ الملف ${file.fileName} هيتشال من الطابور.` : `إعادة فتح الملف ${file.fileName}؟`);
                    if (!ok) return;
                    const result = await updateImportedFileStatus(file.id, nextStatus);
                    if (!result.success) void alertDialog(result.error || 'تعذر تحديث حالة الملف');
                    else if (nextStatus === 'closed') setFileFilter('all');
                  }} className="px-2.5 py-1.5 rounded-xl bg-slate-800 text-white text-[11px] font-bold hover:bg-slate-700">
                    {nextStatus === 'closed' ? 'إنهاء الشيفت' : 'إعادة فتح'}
                  </button>;
                })()}
              </div>
            )}

            {(searchTerm || statusFilter !== 'all' || branchFilter !== 'all' || fileFilter !== 'all' || priorityFilter !== 'all') && (
              <button
                onClick={() => {
                  setSearchTerm('');
                  setStatusFilter('all');
                  setBranchFilter('all');
                  setFileFilter('all');
                  setPriorityFilter('all');
                }}
                className="px-2.5 py-1 text-xs font-bold text-red-600 hover:text-red-800 transition-colors cursor-pointer"
              >
                إلغاء التصفية
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-slate-400 font-bold text-xs">ترتيب:</span>
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as any)}
              className="px-3 py-1.5 bg-slate-50 text-slate-800 border border-slate-200 rounded-xl font-bold text-xs focus:outline-none"
            >
              <option value="pdf">ترتيب ملف الـPDF</option>
              <option value="algorithm">الخوارزمية الذكية</option>
              <option value="time">توقيت الطلب (الأحدث)</option>
              <option value="amount">قيمة الطلب (الأعلى)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Queue Container */}
      <div className="space-y-4">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-slate-900">
              {scope === 'today' ? 'طابور المكالمات الأساسي' : 'متابعة الطلبات السابقة'} ({filteredOrders.length})
            </h2>
            <span className="text-xs text-slate-500">
              {currentUser?.role === 'customer_service' && !hasPermission(currentUser, 'see_all_orders', permissionConfig)
                ? 'العملاء المسندين إليك'
                : 'جميع عملاء المنظومة'}
            </span>
          </div>
        </div>

        {filteredOrders.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center text-slate-400 text-sm font-semibold">
            لا توجد طلبات مطابقة لشروط البحث والتصفية.
          </div>
        ) : viewLayout === 'cards' ? (
          /* Cards Grid View: Compact, High-Density, Prominent Hierarchy */
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:gap-5">
            {visibleOrders.map((order, index) => {
              const replacementOrder = findReplacementOrder(order, allOrders);
              const isLockedByOther =
                order.lockedByUserId &&
                order.lockedByUserId !== currentUser?.id &&
                order.lockedAt &&
                Date.now() - new Date(order.lockedAt).getTime() <
                  (settings.agentLockTimeoutMinutes || 5) * 60 * 1000;

              const pendingCompensation = pendingCompensationByPhone.get(order.customerPhone);

              return (
                <div
                  key={order.id}
                  className={`queue-order-card bg-white rounded-2xl border border-slate-200 shadow-sm hover:border-slate-300 hover:shadow-md transition-all duration-200 flex flex-col justify-between overflow-hidden p-4 sm:p-5 space-y-3 ${
                    order.priorityLevel === 'critical' ? 'border-r-4 border-r-red-400' : ''
                  }`}
                  style={{ animationDelay: `${(index % 12) * 24}ms` }}
                >
                  {/* Re-order Top Banner (Prominent and distinct) */}
                  {order.replacementForOrderId && (
                    <div className="-mt-3.5 -mx-3.5 sm:-mt-4 sm:-mx-4 mb-1 bg-amber-500 text-slate-950 px-3 py-1 flex items-center justify-between text-2xs font-black tracking-wide border-b border-amber-600/30">
                      <div className="flex items-center gap-1.5">
                        <SparklesIcon size={12} className="text-slate-950" />
                        <span>أوردر بديل لطلب ملغي</span>
                      </div>
                      <span className="font-mono text-3xs bg-amber-600/30 px-1.5 py-0.5 rounded font-black">
                        #
                        {order.replacementForOrderNumber || replacementOrder?.orderNumber || 'رقم الأوردر غير متاح'}
                      </span>
                    </div>
                  )}

                  {/* Pending Compensation Top Banner (Requirement 2.1) */}
                  {pendingCompensation && (
                    <div className="-mt-3.5 -mx-3.5 sm:-mt-4 sm:-mx-4 mb-1 bg-gradient-to-r from-purple-800 via-indigo-900 to-purple-900 text-white px-3 py-1.5 flex items-center justify-between text-2xs font-bold border-b border-amber-400/40">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1 truncate">
                        <SparklesIcon size={12} className="text-amber-300 shrink-0" />
                        <span className="truncate">
                          تنبيه: العميل لديه تعويض مستحق: [{formatCompensationType(pendingCompensation.compensationType)}: {pendingCompensation.compensationDetails || 'تعويض'}] مسجل بتاريخ ({new Date(pendingCompensation.compensationPromisedAt || pendingCompensation.createdAt).toLocaleDateString('ar-EG')})
                        </span>
                      </div>
                      <span className="font-black text-3xs bg-amber-400 text-slate-950 px-1.5 py-0.5 rounded shrink-0 mr-1.5">
                        تعويض مستحق
                      </span>
                    </div>
                  )}

                  {/* Header Hierarchy: Prominent Customer Name & Monospace Phone Number */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1 space-y-1">
                      <h3
                        className="text-base sm:text-lg font-black text-slate-900 leading-snug truncate"
                        title={order.customerName}
                      >
                        {order.customerName}
                      </h3>

                      <div className="flex items-center gap-2" dir="ltr">
                        <div className="flex items-center gap-1.5 text-slate-900 font-mono text-sm sm:text-base font-black tracking-wider bg-slate-100 hover:bg-slate-200/80 px-2 py-0.5 rounded-lg border border-slate-200 transition-colors w-fit">
                          <PhoneIcon size={14} className="text-emerald-600 shrink-0" />
                          <span className="select-all"><PhoneNumber phone={order.customerPhone} /></span>
                        </div>
                        <span className="font-mono text-xs font-bold text-slate-400">
                          #{order.orderNumber}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {getStatusBadge(order.status, scope === 'previous')}
                      {order.priorityLevel === 'critical' && (
                        <span className="inline-flex items-center gap-1 text-3xs font-black text-red-600 bg-red-50 px-1.5 py-0.5 rounded-md border border-red-200">
                          <FlameIcon size={11} />
                          <span>أولوية قصوى</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Metadata Strip: Branch, Cashier, Time, Amount */}
                  <div className="flex flex-wrap items-center justify-between gap-y-1 gap-x-2 text-2xs bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200/70 text-slate-600">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <div className="flex items-center gap-1 font-bold text-slate-700">
                        <BuildingIcon size={11} className="text-slate-400 shrink-0" />
                        <span>فرع {order.branchName || 'الرئيسي'}</span>
                      </div>
                      <span className="text-slate-300">|</span>
                      <div className="flex items-center gap-1 text-slate-600">
                        <UserIcon size={11} className="text-slate-400 shrink-0" />
                        <span className="text-slate-400">الكاشير:</span>
                        <span className="font-bold text-slate-800">
                          {order.takerName || 'كاشير الفرع'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1 text-3xs text-slate-400 font-mono">
                        <ClockIcon size={10} />
                        <span>{order.orderTime}</span>
                      </div>
                      <span className="text-slate-300">|</span>
                      <div className="font-mono font-black text-slate-900 text-xs sm:text-sm">
                        {order.totalAmount.toFixed(2)}{' '}
                        <span className="text-3xs font-bold text-slate-500">ج.م</span>
                      </div>
                    </div>
                  </div>

                  {/* Compact Items Summary Line (No bulky list on card face) */}
                  <div className="flex items-center justify-between text-2xs text-slate-500 px-0.5">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1 truncate">
                      <UtensilsIcon size={12} className="text-slate-400 shrink-0" />
                      <span className="font-bold text-slate-700 shrink-0">
                        الأصناف ({order.items?.length || 0}):
                      </span>
                      <span
                        className="text-slate-500 truncate"
                        title={order.items?.map((i) => formatItemName(i.itemName)).join('، ')}
                      >
                        {order.items && order.items.length > 0
                          ? order.items
                              .slice(0, 2)
                              .map((i) => formatItemName(i.itemName))
                              .join('، ') +
                            (order.items.length > 2 ? ` (+${order.items.length - 2})` : '')
                          : 'تفاصيل الأصناف مسجلة'}
                      </span>
                    </div>
                    <span className="text-3xs text-slate-400 font-medium shrink-0 mr-1.5">
                      التفاصيل داخل شاشة المكالمة
                    </span>
                  </div>

                  {/* Conflict lock warning */}
                  {isLockedByOther && (
                    <div className="p-2 bg-amber-50 border border-amber-200 rounded-xl flex items-center gap-1.5 text-2xs text-amber-800 font-bold">
                      <LockIcon size={13} className="text-amber-600" />
                      <span>جاري الاتصال بواسطة الزميل: {order.lockedByUserName}</span>
                    </div>
                  )}

                  {/* Single Unified High-Speed Call & Follow-up Action */}
                  <div className="pt-1 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCallAndStart(order)}
                      disabled={Boolean(isLockedByOther)}
                      className={`flex-1 py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-xs transition-all cursor-pointer ${
                        isLockedByOther
                          ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                          : 'bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white shadow-emerald-600/20'
                      }`}
                      title="اتصال مباشر عبر MicroSIP وفتح شاشة تسجيل النتيجة بضغطة واحدة"
                    >
                      <PhoneCallIcon size={16} />
                      <span>اتصال وبدء المتابعة</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleBlockCustomer(order)}
                      className="p-2.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 transition-colors cursor-pointer shrink-0"
                      title="حظر العميل من المتابعة والاتصال مستقبلاً"
                    >
                      <ShieldIcon size={16} />
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveCallModalOrderId(order.id)}
                      disabled={Boolean(isLockedByOther)}
                      className="p-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                      title="عرض وتعديل النتيجة يدوياً بدون إجراء اتصال هاتفي"
                    >
                      <EyeIcon size={16} />
                    </button>
                  </div>
                </div>
              );
            })}
            {isLoadingMore && Array.from({ length: Math.min(6, filteredOrders.length - visibleOrders.length) }, (_, index) => (
              <QueueCardSkeleton key={`queue-skeleton-${visibleCount}-${index}`} />
            ))}
          </div>
        ) : (
          /* Table View: Fast, Compact, High-Volume Layout */
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200/80">
                  <tr>
                    <th className="p-3">رقم الأوردر</th>
                    <th className="p-3">العميل والموبايل</th>
                    <th className="p-3">الفرع والكاشير</th>
                    <th className="p-3">الأصناف والمبلغ</th>
                    <th className="p-3">الحالة والأولوية</th>
                    <th className="p-3">الوقت</th>
                    <th className="p-3 text-center">إجراء المتابعة السريع</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleOrders.map((order) => {
                    const replacementOrder = findReplacementOrder(order, allOrders);
                    const isLockedByOther =
                      order.lockedByUserId &&
                      order.lockedByUserId !== currentUser?.id &&
                      order.lockedAt &&
                      Date.now() - new Date(order.lockedAt).getTime() <
                        (settings.agentLockTimeoutMinutes || 5) * 60 * 1000;

                    const pendingCompensation = pendingCompensationByPhone.get(order.customerPhone);

                    return (
                      <tr key={order.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="p-3">
                          <div className="font-mono font-black text-slate-900">
                            #{order.orderNumber}
                          </div>
                          {order.replacementForOrderId && (
                            <span className="inline-block mt-0.5 text-3xs font-black text-amber-800 bg-amber-100 px-1 py-0.2 rounded">
                              بديل #
                                {order.replacementForOrderNumber || replacementOrder?.orderNumber || 'رقم الأوردر غير متاح'}
                            </span>
                          )}
                        </td>
                        <td className="p-3">
                          <div className="font-bold text-slate-900 text-xs sm:text-sm">
                            {order.customerName}
                          </div>
                          <div
                            className="font-mono tabular-nums text-emerald-700 font-bold text-xs"
                            dir="ltr"
                          >
                            <PhoneNumber phone={order.customerPhone} />
                          </div>
                          {pendingCompensation && (
                            <div className="mt-1 inline-flex items-center gap-1 text-3xs font-black bg-purple-100 text-purple-900 border border-purple-300 px-1.5 py-0.5 rounded-md">
                              <SparklesIcon size={10} className="text-purple-700" />
                              <span>تعويض مستحق: {formatCompensationType(pendingCompensation.compensationType)}</span>
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          <div className="font-bold text-slate-800">
                            فرع {order.branchName || 'الرئيسي'}
                          </div>
                          <div className="text-2xs text-slate-500">
                            الكاشير: {order.takerName || 'كاشير الفرع'}
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="font-mono tabular-nums font-black text-slate-900">
                            {order.totalAmount.toFixed(2)} ج.م
                          </div>
                          <div className="text-2xs text-slate-500">
                            {order.items?.length || 0} أصناف
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="flex flex-col items-start gap-1">
                            {getStatusBadge(order.status, scope === 'previous')}
                            {order.priorityLevel === 'critical' && (
                              <span className="inline-flex items-center gap-0.5 text-3xs font-black text-red-600 bg-red-50 px-1 py-0.2 rounded border border-red-200">
                                <FlameIcon size={10} />
                                <span>أولوية قصوى</span>
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3 font-mono text-slate-500 text-2xs">
                          {order.orderTime}
                        </td>
                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleCallAndStart(order)}
                              disabled={Boolean(isLockedByOther)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-2xs font-bold cursor-pointer disabled:opacity-40 shadow-xs transition-all active:scale-95"
                              title="اتصال مباشر ومتابعة بضغطة واحدة"
                            >
                              <PhoneCallIcon size={13} />
                              <span>اتصال وبدء المتابعة</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleBlockCustomer(order)}
                              className="p-1.5 bg-red-50 hover:bg-red-100 text-red-700 rounded-lg text-2xs border border-red-200 cursor-pointer"
                              title="حظر العميل من المتابعة والاتصال مستقبلاً"
                            >
                              <ShieldIcon size={13} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveCallModalOrderId(order.id)}
                              disabled={Boolean(isLockedByOther)}
                              className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg text-2xs border border-slate-200 cursor-pointer disabled:opacity-40"
                              title="فتح المودال بدون طلب هاتف"
                            >
                              <EyeIcon size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {filteredOrders.length > 0 && (
          <div className="flex flex-col items-center gap-2 pt-1">
            <span className="text-[11px] font-semibold text-slate-500">يتم عرض {Math.min(visibleOrders.length, filteredOrders.length).toLocaleString('ar-EG')} من {filteredOrders.length.toLocaleString('ar-EG')} طلباً</span>
            {visibleOrders.length < filteredOrders.length && (
              isLoadingMore ? (viewLayout === 'cards' ? <span className="text-xs font-bold text-slate-500">جاري تحميل البطاقات التالية…</span> : <LoadingState compact label="جاري تجهيز الدفعة التالية…" />) :
              <button type="button" onClick={loadMore} className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-xs font-extrabold text-slate-700 shadow-sm transition hover:border-red-200 hover:bg-red-50 hover:text-red-700">
                عرض {Math.min(QUEUE_BATCH_SIZE, filteredOrders.length - visibleOrders.length)} طلبات إضافية
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
