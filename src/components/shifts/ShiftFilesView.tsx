import React, { useMemo, useState } from 'react';
import { hasPermission, usePermissionConfig } from '../../services/permissions';
import { useApp } from '../../context/AppContext';
import type { ImportedFile, Order } from '../../types';
import { confirmDialog, alertDialog } from '../../services/dialogs';

type Tab = 'open' | 'closed';

const fmtDateTime = (iso?: string) =>
  iso ? new Intl.DateTimeFormat('ar-EG', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '—';

const statsOf = (orders: Order[]) => {
  const s = { total: orders.length, remaining: 0, feedback: 0, notAnswered: 0, callback: 0, voids: 0 };
  orders.forEach((o) => {
    if (o.isVoid) s.voids++;
    if (o.status === 'pending' || o.status === 'in_progress') s.remaining++;
    else if (o.status === 'contacted_tamam' || o.status === 'contacted_problem') s.feedback++;
    else if (o.status === 'no_answer' || o.status === 'unavailable' || o.status === 'not_reached') s.notAnswered++;
    else if (o.status === 'callback_requested') s.callback++;
  });
  return s;
};

export const ShiftFilesView: React.FC = () => {
  const { currentUser, importedFiles, allOrders, customerCalls, users, updateImportedFileStatus, deleteImportedFile } = useApp();
  const [tab, setTab] = useState<Tab>('open');
  const [busyId, setBusyId] = useState<string | null>(null);
  const isManager = ['admin', 'manager'].includes(currentUser?.role || '');
  const isAdmin = currentUser?.role === 'admin';
  const permissionConfig = usePermissionConfig();
  const mayEndShift = hasPermission(currentUser, 'end_shift', permissionConfig);
  const mayReopenShift = hasPermission(currentUser, 'reopen_shift', permissionConfig);
  const mine = useMemo(() => new Set((currentUser?.assignedBranches || []).map((b) => b.trim())), [currentUser?.assignedBranches]);

  const ordersByFile = useMemo(() => {
    const m = new Map<string, Order[]>();
    allOrders.forEach((o) => { if (o.importedFileId) (m.get(o.importedFileId) || m.set(o.importedFileId, []).get(o.importedFileId)!).push(o); });
    return m;
  }, [allOrders]);

  const calledOrderIds = useMemo(() => new Set(customerCalls.map((c) => c.orderId).filter(Boolean)), [customerCalls]);
  const userName = (id?: string) => (id && users.find((u) => u.id === id)?.name) || '—';

  const rows = useMemo(() => {
    return importedFiles
      .filter((f) => {
        const os = ordersByFile.get(f.id);
        if (isManager || !os?.length) return true;
        return Array.from(new Set(os.map((o) => (o.branchName || 'الرئيسي').trim()))).every((b) => mine.has(b));
      })
      .filter((f) => (tab === 'open' ? f.status !== 'closed' : f.status === 'closed'))
      .sort((a, b) => String(b.shiftDate || '').localeCompare(String(a.shiftDate || '')) || String(b.importedAt).localeCompare(String(a.importedAt)));
  }, [importedFiles, ordersByFile, tab, isManager, mine]);

  const openCount = importedFiles.filter((f) => f.status !== 'closed').length;
  const closedCount = importedFiles.length - openCount;

  const endShift = async (f: ImportedFile, label: string) => {
    if (!await confirmDialog(`إنهاء الشيفت؟ ${label} (${f.shiftDate || ''}) هيتشال من الطابور.`)) return;
    setBusyId(f.id);
    const r = await updateImportedFileStatus(f.id, 'closed');
    setBusyId(null);
    if (!r.success) void alertDialog(r.error || 'تعذر إنهاء الشيفت');
  };
  const reopen = async (f: ImportedFile, label: string) => {
    if (!await confirmDialog(`إعادة فتح ${label} (${f.shiftDate || ''}) ورجوعه للطابور؟`)) return;
    setBusyId(f.id);
    const r = await updateImportedFileStatus(f.id, 'open');
    setBusyId(null);
    if (!r.success) void alertDialog(r.error || 'تعذر إعادة الفتح');
  };
  const remove = async (f: ImportedFile, label: string) => {
    if (!await confirmDialog(`مسح الملف نهائياً؟\n${label} — شيفت ${f.shiftDate || ''}\nهيتمسح الملف وكل أوردراته. لا يمكن التراجع.`)) return;
    setBusyId(f.id);
    const r = await deleteImportedFile(f.id);
    setBusyId(null);
    if (!r.success) void alertDialog(r.error || 'تعذر مسح الملف');
  };

  return (
    <div className="space-y-5" dir="rtl">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-xl font-black text-slate-900">ملفات الشيفتات</h1>
        <div className="flex bg-slate-100 rounded-2xl p-1 text-sm font-bold">
          <button type="button" onClick={() => setTab('open')} className={`px-4 py-1.5 rounded-xl ${tab === 'open' ? 'bg-white shadow text-emerald-700' : 'text-slate-500'}`}>شغّالة ({openCount})</button>
          <button type="button" onClick={() => setTab('closed')} className={`px-4 py-1.5 rounded-xl ${tab === 'closed' ? 'bg-white shadow text-slate-800' : 'text-slate-500'}`}>مقفولة ({closedCount})</button>
        </div>
      </div>

      {rows.length === 0 && (
        <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center text-slate-500 text-sm">
          {tab === 'open' ? 'مفيش ملفات شغّالة دلوقتي.' : 'مفيش ملفات مقفولة.'}
        </div>
      )}

      <div className="grid gap-3">
        {rows.map((f) => {
          const os = ordersByFile.get(f.id) || [];
          const st = statsOf(os);
          const branchLabel = Array.from(new Set(os.map((o) => (o.branchName || 'الرئيسي').trim()))).join('، ') || f.fileName;
          const hasData = os.length > 0;
          const used = os.some((o) => calledOrderIds.has(o.id));
          const canEnd = f.status !== 'closed' && mayEndShift; // the server re-checks branch ownership for customer service
          return (
            <div key={f.id} className="bg-white rounded-3xl border border-slate-200/90 shadow-xs p-4 space-y-3">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <div className="font-black text-slate-900">{branchLabel}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{f.fileName}</div>
                  <div className="text-xs text-slate-600 mt-1">
                    شيفت <b>{f.shiftDate || '—'}</b> · اترفع {fmtDateTime(f.importedAt)} بواسطة {f.importedByUserName}
                  </div>
                  {f.status === 'closed' && (
                    <div className="text-xs text-slate-500 mt-0.5">اتقفل {fmtDateTime(f.closedAt)} بواسطة {userName(f.closedByUserId)}</div>
                  )}
                </div>
                <div className="flex gap-2 flex-wrap">
                  {canEnd && <button type="button" disabled={busyId === f.id} onClick={() => endShift(f, branchLabel)} className="px-3 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-bold hover:bg-slate-700 disabled:opacity-50">إنهاء الشيفت</button>}
                  {f.status === 'closed' && mayReopenShift && <button type="button" disabled={busyId === f.id} onClick={() => reopen(f, branchLabel)} className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50">إعادة فتح</button>}
                  {isAdmin && !used && <button type="button" disabled={busyId === f.id} onClick={() => remove(f, branchLabel)} className="px-3 py-1.5 rounded-xl bg-red-50 text-red-700 border border-red-200 text-xs font-bold hover:bg-red-100 disabled:opacity-50" title="الملف ماحدش اتصل على أوردراته">مسح الملف</button>}
                </div>
              </div>
              {hasData ? (
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center text-[11px] font-bold">
                  <Stat label="الأوردرات" value={st.total} cls="bg-slate-50 text-slate-700" />
                  <Stat label="لسه متبقي" value={st.remaining} cls="bg-amber-50 text-amber-700" />
                  <Stat label="اتاخد فيدباك" value={st.feedback} cls="bg-emerald-50 text-emerald-700" />
                  <Stat label="لم يرد / غير متاح" value={st.notAnswered} cls="bg-slate-50 text-slate-600" />
                  <Stat label="معاودة اتصال" value={st.callback} cls="bg-blue-50 text-blue-700" />
                  <Stat label="VOID" value={st.voids} cls="bg-red-50 text-red-700" />
                </div>
              ) : (
                <div className="text-xs text-slate-400">ملف قديم — تفاصيل أوردراته مش محمّلة في الذاكرة ({f.totalRecords} سجل).</div>
              )}
            </div>
          );
        })}
      </div>
      {isAdmin && <p className="text-[11px] text-slate-400">زرار «مسح الملف» بيظهر للأدمن بس، ولو ماحدش اتصل على أي أوردر من الملف. السيرفر بيتأكد من ده تاني قبل المسح.</p>}
    </div>
  );
};

const Stat: React.FC<{ label: string; value: number; cls: string }> = ({ label, value, cls }) => (
  <div className={`rounded-2xl py-2 ${cls}`}><div className="text-base font-black">{value}</div><div>{label}</div></div>
);
