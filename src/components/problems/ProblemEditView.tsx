import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatProblemType } from '../../services/problemLabels';
import { STATUS_LABEL, fmt } from '../reports/ProblemReports';

export const ProblemEditView: React.FC = () => {
  const { problems, updateProblemDetails } = useApp();
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [resolution, setResolution] = useState('');
  const [message, setMessage] = useState('');
  const rows = useMemo(() => problems.filter((p) => !query.trim() || [p.customerName, p.customerPhone, p.orderNumber, p.branchName, p.details].some((v) => (v || '').includes(query.trim()))).sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [problems, query]);
  const selected = problems.find((p) => p.id === selectedId);
  const choose = (id: string) => {
    const p = problems.find((item) => item.id === id);
    if (!p) return;
    setSelectedId(id); setDetails(p.details === 'بدون تفاصيل' ? '' : p.details); setResolution(p.resolutionNotes || ''); setMessage('');
  };
  const save = async () => {
    if (!selected) return;
    const ok = await updateProblemDetails(selected.id, details, resolution);
    setMessage(ok ? 'تم حفظ التعديل وتسجيله في سجل العمليات.' : 'تعذر حفظ التعديل.');
  };
  return <div className="space-y-4">
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-black">تعديل وإضافة تفاصيل الشكاوى</h2>
      <p className="mt-1 text-xs text-slate-500">اختار شكوى وأضف أي معلومة اتنسيت. التعديل لا يحذف المكالمة الأصلية ولا يغير تاريخ الشكوى.</p>
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="بحث بالعميل أو رقم الأوردر أو الفرع" className="mt-4 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm" />
    </div>
    <div className="grid gap-4 lg:grid-cols-5">
      <div className="lg:col-span-2 max-h-[70vh] space-y-2 overflow-y-auto">
        {rows.map((p) => <button key={p.id} type="button" onClick={() => choose(p.id)} className={`w-full rounded-xl border bg-white p-3 text-right ${selectedId === p.id ? 'border-red-500 ring-1 ring-red-200' : 'border-slate-200'}`}>
          <div className="flex justify-between gap-2"><b>{p.customerName}</b><span className="text-[11px] text-slate-500">{STATUS_LABEL[p.status] || p.status}</span></div>
          <div className="mt-1 text-xs text-slate-500">#{p.orderNumber} · {p.branchName} · {formatProblemType(p.type)}</div><div className="mt-1 line-clamp-2 text-xs text-slate-600">{p.details}</div>
        </button>)}
        {!rows.length && <div className="rounded-xl bg-white p-8 text-center text-sm text-slate-400">لا توجد شكاوى</div>}
      </div>
      <div className="lg:col-span-3 rounded-2xl border border-slate-200 bg-white p-5">
        {!selected ? <div className="py-16 text-center text-slate-400">اختار شكوى من القائمة لتعديلها</div> : <div className="space-y-4">
          <div><h3 className="font-black">{selected.customerName}</h3><div className="mt-1 text-xs text-slate-500">شكوى #{selected.orderNumber} · {selected.branchName} · {fmt(selected.createdAt)}</div></div>
          <label className="grid gap-1 text-sm font-bold">تفاصيل الشكوى والمعلومة الجديدة<textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={8} className="rounded-xl border border-slate-200 p-3 text-sm font-normal" placeholder="اكتب التفاصيل كاملة..." /></label>
          <label className="grid gap-1 text-sm font-bold">تفاصيل الحل أو الإجراء (اختياري)<textarea value={resolution} onChange={(e) => setResolution(e.target.value)} rows={4} className="rounded-xl border border-slate-200 p-3 text-sm font-normal" /></label>
          <button type="button" onClick={save} className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700">حفظ التعديل</button>
          {message && <div className="rounded-lg bg-emerald-50 p-3 text-xs font-bold text-emerald-800">{message}</div>}
        </div>}
      </div>
    </div>
  </div>;
};
