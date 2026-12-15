import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { CalendarIcon, CheckCircleIcon, ClockIcon, RefreshCwIcon, TrendingUpIcon } from '../icons/SvgIcons';
import { currentMonthKey, fetchMonthData, MonthData } from '../../services/monthlyClosing';
import { printStructuredReport } from '../../services/reportPdf';

const localDateIso = (value: Date | string) => {
  const date = typeof value === 'string' ? new Date(value) : value;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const shiftDays = (dateIso: string, amount: number) => {
  const date = new Date(`${dateIso}T12:00:00`);
  date.setDate(date.getDate() + amount);
  return localDateIso(date);
};

const previousMonth = (month: string) => {
  const [year, monthNumber] = month.split('-').map(Number);
  const date = new Date(year, monthNumber - 2, 1);
  return currentMonthKey(date);
};

const monthLabel = (month: string) => {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(year, monthNumber - 1, 1).toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });
};

const percentChange = (current: number, previous: number) =>
  previous === 0 ? (current === 0 ? 0 : 100) : Math.round(((current - previous) / previous) * 100);

const Delta: React.FC<{ current: number; previous: number; suffix?: string }> = ({ current, previous, suffix = '' }) => {
  const change = percentChange(current, previous);
  const color = change > 0 ? 'text-emerald-600' : change < 0 ? 'text-red-600' : 'text-slate-400';
  return <span className={`font-bold ${color}`}>{change > 0 ? '▲' : change < 0 ? '▼' : '—'} {Math.abs(change)}%{suffix}</span>;
};

export const WeeklyReport: React.FC = () => {
  const { users, customerCalls, allOrders } = useApp();
  const [endDate, setEndDate] = useState(localDateIso(new Date()));
  const startDate = shiftDays(endDate, -6);
  const agents = useMemo(() => users.filter((user) => user.role === 'customer_service'), [users]);

  const rows = useMemo(() => agents.map((agent) => {
    const calls = customerCalls.filter((call) => {
      const date = localDateIso(call.createdAt);
      return call.userId === agent.id && date >= startDate && date <= endDate;
    });
    const assignedPending = allOrders.filter((order) =>
      order.assignedToUserId === agent.id && order.orderDate <= endDate &&
      ['pending', 'callback_requested', 'unavailable'].includes(order.status)
    ).length;
    const duration = calls.reduce((sum, call) => sum + (call.callDurationSeconds || 0), 0);
    return {
      agent,
      calls: calls.length,
      tamam: calls.filter((call) => call.callResult === 'tamam').length,
      problems: calls.filter((call) => call.callResult === 'problem').length,
      noAnswer: calls.filter((call) => call.callResult === 'no_answer' || call.callResult === 'unavailable').length,
      avgDuration: calls.length ? Math.round(duration / calls.length) : 0,
      remaining: assignedPending,
    };
  }), [agents, customerCalls, allOrders, startDate, endDate]);

  const totalCalls = rows.reduce((sum, row) => sum + row.calls, 0);
  const totalProblems = rows.reduce((sum, row) => sum + row.problems, 0);
  const totalRemaining = rows.reduce((sum, row) => sum + row.remaining, 0);
  const totalTamam = rows.reduce((sum, row) => sum + row.tamam, 0);
  const printWeeklyPdf = () => printStructuredReport({
    title: 'الإحصائيات الأسبوعية لمركز خدمة العملاء',
    subtitle: `الفترة: ${startDate} إلى ${endDate}`,
    metrics: [
      { label: 'إجمالي محاولات الاتصال', value: totalCalls },
      { label: 'تمام', value: totalTamam },
      { label: 'مشاكل', value: totalProblems },
      { label: 'متبقي للمتابعة', value: totalRemaining },
    ],
    sections: [{
      title: 'تفصيل الأداء حسب الموظف',
      headers: ['الموظف', 'المكالمات', 'تمام', 'مشاكل', 'لم يرد / غير متاح', 'متوسط مدة المكالمة (ث)', 'المتبقي'],
      rows: rows.map((row) => [row.agent.name, row.calls, row.tamam, row.problems, row.noAnswer, row.avgDuration, row.remaining]),
    }],
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-900 text-base">الإحصائيات الأسبوعية</h3>
          <p className="text-xs text-slate-500 mt-1">ملخص آخر 7 أيام حتى التاريخ المحدد، مع المتبقي الحالي لكل موظف.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={printWeeklyPdf} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-700"><span>PDF التقرير الأسبوعي</span></button>
          <label htmlFor="weekly-report-date" className="text-xs font-bold text-slate-600">نهاية الأسبوع</label>
          <div className="relative">
            <CalendarIcon size={16} className="absolute right-3 top-2.5 text-slate-400 pointer-events-none" />
            <input id="weekly-report-date" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="h-9 rounded-xl border border-slate-200 bg-white pr-9 pl-3 text-xs font-bold text-slate-700" />
          </div>
        </div>
      </div>
      <div className="text-2xs font-bold text-slate-500">الفترة: {startDate} إلى {endDate}</div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-blue-100 bg-blue-50 p-4"><div className="text-xs font-bold text-blue-700">إجمالي الـ Feedback</div><div className="mt-2 text-2xl font-black text-blue-950">{totalCalls}</div></div>
        <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-4"><div className="flex items-center gap-2 text-xs font-bold text-emerald-700"><CheckCircleIcon size={15} /> تمام</div><div className="mt-2 text-2xl font-black text-emerald-950">{totalTamam}</div></div>
        <div className="rounded-2xl border border-red-100 bg-red-50 p-4"><div className="text-xs font-bold text-red-700">مشاكل</div><div className="mt-2 text-2xl font-black text-red-950">{totalProblems}</div></div>
        <div className="rounded-2xl border border-amber-100 bg-amber-50 p-4"><div className="flex items-center gap-2 text-xs font-bold text-amber-700"><ClockIcon size={15} /> المتبقي</div><div className="mt-2 text-2xl font-black text-amber-950">{totalRemaining}</div></div>
      </div>
      <div className="overflow-x-auto rounded-2xl border border-slate-200">
        <table className="w-full min-w-[760px] text-right text-xs"><thead className="bg-slate-50 text-slate-700 font-bold"><tr><th className="p-3">الموظف</th><th className="p-3">Feedback</th><th className="p-3">تمام</th><th className="p-3">مشاكل</th><th className="p-3">لم يرد</th><th className="p-3">متوسط المكالمة</th><th className="p-3">المتبقي</th></tr></thead>
          <tbody className="divide-y divide-slate-100 bg-white">{rows.map((row) => <tr key={row.agent.id}><td className="p-3 font-bold">{row.agent.name}</td><td className="p-3 font-black text-blue-700">{row.calls}</td><td className="p-3 text-emerald-600 font-bold">{row.tamam}</td><td className="p-3 text-red-600 font-bold">{row.problems}</td><td className="p-3">{row.noAnswer}</td><td className="p-3">{row.avgDuration} ثانية</td><td className="p-3 text-amber-700 font-black">{row.remaining}</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  );
};

interface MonthAgentStats {
  calls: number;
  tamam: number;
  problems: number;
  avgDuration: number;
  problemRate: number;
}

const getMonthAgentStats = (data: MonthData, agentId: string): MonthAgentStats => {
  const calls = data.calls.filter((call) => call.userId === agentId);
  const duration = calls.reduce((sum, call) => sum + (call.callDurationSeconds || 0), 0);
  const problems = calls.filter((call) => call.callResult === 'problem').length;
  return {
    calls: calls.length,
    tamam: calls.filter((call) => call.callResult === 'tamam').length,
    problems,
    avgDuration: calls.length ? Math.round(duration / calls.length) : 0,
    problemRate: calls.length ? Math.round((problems / calls.length) * 100) : 0,
  };
};

export const MonthlyAgentComparison: React.FC = () => {
  const { users } = useApp();
  const [month, setMonth] = useState(currentMonthKey());
  const [data, setData] = useState<{ current: MonthData; previous: MonthData } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const previous = previousMonth(month);
  const agents = useMemo(() => users.filter((user) => user.role === 'customer_service'), [users]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([fetchMonthData(month, users), fetchMonthData(previous, users)])
      .then(([current, previousData]) => { if (!cancelled) setData({ current, previous: previousData }); })
      .catch((reason: any) => { if (!cancelled) setError(reason?.message || 'تعذر تحميل بيانات المقارنة الشهرية'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [month, previous, users]);

  const printComparisonPdf = () => {
    if (!data) return;
    printStructuredReport({
      title: 'مقارنة أداء الموظفين بالشهر السابق',
      subtitle: `${monthLabel(month)} مقابل ${monthLabel(previous)}`,
      sections: [{
        title: 'مؤشرات الموظفين',
        headers: ['الموظف', 'مكالمات الشهر الحالي', 'مكالمات الشهر السابق', 'التغير %', 'تمام الحالي / السابق', 'مشاكل الحالي / السابق', 'متوسط المدة الحالي / السابق (ث)', 'معدل المشاكل الحالي / السابق'],
        rows: agents.map((agent) => {
          const current = getMonthAgentStats(data.current, agent.id);
          const old = getMonthAgentStats(data.previous, agent.id);
          return [agent.name, current.calls, old.calls, `${percentChange(current.calls, old.calls)}%`, `${current.tamam} / ${old.tamam}`, `${current.problems} / ${old.problems}`, `${current.avgDuration} / ${old.avgDuration}`, `${current.problemRate}% / ${old.problemRate}%`];
        }),
      }],
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div><h3 className="font-bold text-slate-900 text-base">مقارنة أداء الموظفين بالشهر السابق</h3><p className="text-xs text-slate-500 mt-1">المقارنة تعتمد على كل مكالمات الشهر من قاعدة البيانات، وليس آخر عدد ظاهر على الشاشة.</p></div>
        <div className="flex items-center gap-2"><button type="button" onClick={printComparisonPdf} disabled={!data || loading} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">PDF المقارنة</button><label htmlFor="comparison-month" className="text-xs font-bold text-slate-600">الشهر</label><input id="comparison-month" type="month" value={month} onChange={(event) => setMonth(event.target.value)} className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700" /></div>
      </div>
      <div className="flex items-center gap-2 text-2xs font-bold text-slate-500"><span>{monthLabel(month)}</span><span>مقابل</span><span>{monthLabel(previous)}</span>{loading && <RefreshCwIcon size={13} className="animate-spin" />}</div>
      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">{error}</div>}
      {data && !loading && <div className="overflow-x-auto rounded-2xl border border-slate-200"><table className="w-full min-w-[980px] text-right text-xs"><thead className="bg-slate-50 text-slate-700 font-bold"><tr><th className="p-3">الموظف</th><th className="p-3">Feedback الحالي</th><th className="p-3">Feedback السابق</th><th className="p-3">التغيير</th><th className="p-3">تمام الحالي / السابق</th><th className="p-3">المشاكل الحالي / السابق</th><th className="p-3">متوسط المكالمة</th><th className="p-3">معدل المشاكل</th></tr></thead><tbody className="divide-y divide-slate-100 bg-white">{agents.map((agent) => { const current = getMonthAgentStats(data.current, agent.id); const old = getMonthAgentStats(data.previous, agent.id); return <tr key={agent.id}><td className="p-3 font-bold">{agent.name}</td><td className="p-3 font-black text-blue-700">{current.calls}</td><td className="p-3 text-slate-500">{old.calls}</td><td className="p-3"><Delta current={current.calls} previous={old.calls} /></td><td className="p-3">{current.tamam} / {old.tamam} <span className="mr-2"><Delta current={current.tamam} previous={old.tamam} /></span></td><td className="p-3 text-red-700">{current.problems} / {old.problems} <span className="mr-2"><Delta current={current.problems} previous={old.problems} /></span></td><td className="p-3">{current.avgDuration} / {old.avgDuration} ثانية</td><td className="p-3">{current.problemRate}% / {old.problemRate}%</td></tr>; })}</tbody></table></div>}
      {!data && !loading && !error && <div className="p-8 text-center text-xs text-slate-400">لا توجد بيانات للمقارنة.</div>}
      <p className="text-2xs text-slate-500">التغيير المعروض هو الفرق النسبي في العدد بين الشهرين. معدل المشاكل الأقل يعتبر أفضل.</p>
    </div>
  );
};
