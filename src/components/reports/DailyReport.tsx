import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { DownloadIcon, CalendarIcon, CheckCircleIcon, ClockIcon, UsersIcon } from '../icons/SvgIcons';
import { printDailyFeedbackReport } from '../../services/reportPdf';

const PENDING_STATUSES = new Set(['pending', 'callback_requested', 'unavailable']);

const localDateIso = (value: Date | string) => {
  const date = typeof value === 'string' ? new Date(value) : value;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const csvCell = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;

export const DailyReport: React.FC = () => {
  const { users, customerCalls, allOrders } = useApp();
  const [selectedDate, setSelectedDate] = useState(localDateIso(new Date()));

  const agents = useMemo(() => users.filter((user) => user.role === 'customer_service'), [users]);

  const rows = useMemo(() => {
    return agents.map((agent) => {
      const dayCalls = customerCalls.filter(
        (call) => call.userId === agent.id && localDateIso(call.createdAt) === selectedDate
      );
      const remaining = allOrders.filter(
        (order) =>
          order.assignedToUserId === agent.id &&
          order.orderDate <= selectedDate &&
          PENDING_STATUSES.has(order.status)
      );

      return {
        agent,
        total: dayCalls.length,
        tamam: dayCalls.filter((call) => call.callResult === 'tamam').length,
        problems: dayCalls.filter((call) => call.callResult === 'problem').length,
        noAnswer: dayCalls.filter(
          (call) => call.callResult === 'no_answer' || call.callResult === 'unavailable'
        ).length,
        callbacks: dayCalls.filter((call) => call.callResult === 'callback_requested').length,
        remaining: remaining.length,
      };
    });
  }, [agents, customerCalls, allOrders, selectedDate]);

  const unassignedRemaining = useMemo(
    () =>
      allOrders.filter(
        (order) =>
          !order.assignedToUserId &&
          order.orderDate <= selectedDate &&
          PENDING_STATUSES.has(order.status)
      ).length,
    [allOrders, selectedDate]
  );

  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, row) => ({
          feedbacks: acc.feedbacks + row.total,
          remaining: acc.remaining + row.remaining,
          tamam: acc.tamam + row.tamam,
          problems: acc.problems + row.problems,
        }),
        { feedbacks: 0, remaining: 0, tamam: 0, problems: 0 }
      ),
    [rows]
  );

  const exportDailyCsv = () => {
    const header = ['التاريخ', 'اسم الموظف', 'إجمالي الـ Feedback', 'تمام', 'مشاكل', 'لم يرد/غير متاح', 'معاودة اتصال', 'المتبقي للغد'];
    const lines = [header, ...rows.map((row) => [
      selectedDate,
      row.agent.name,
      row.total,
      row.tamam,
      row.problems,
      row.noAnswer,
      row.callbacks,
      row.remaining,
    ])].map((line) => line.map(csvCell).join(','));
    lines.push(['', 'غير موزع', '', '', '', '', '', unassignedRemaining].map(csvCell).join(','));

    const blob = new Blob([`\ufeff${lines.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `daily-feedback-report-${selectedDate}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const printDailyPdf = () => {
    printDailyFeedbackReport({
      date: selectedDate,
      rows: rows.map((row) => ({
        agentName: row.agent.name,
        total: row.total,
        tamam: row.tamam,
        problems: row.problems,
        noAnswer: row.noAnswer,
        callbacks: row.callbacks,
        remaining: row.remaining,
      })),
      unassignedRemaining,
      totals,
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-900 text-base">التقرير اليومي لأداء الموظفين</h3>
          <p className="text-xs text-slate-500 mt-1">
            عدد الـ Feedback المسجل في اليوم، وما تبقى من الطلبات المعلقة للترحيل إلى اليوم التالي.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-bold text-slate-600" htmlFor="daily-report-date">التاريخ</label>
          <div className="relative">
            <CalendarIcon size={16} className="absolute right-3 top-2.5 text-slate-400 pointer-events-none" />
            <input
              id="daily-report-date"
              type="date"
              value={selectedDate}
              onChange={(event) => setSelectedDate(event.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white pr-9 pl-3 text-xs font-bold text-slate-700 outline-none focus:border-red-400"
            />
          </div>
          <button
            onClick={exportDailyCsv}
            className="inline-flex items-center gap-2 h-9 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors"
          >
            <DownloadIcon size={15} />
            تصدير
          </button>
          <button
            onClick={printDailyPdf}
            className="inline-flex items-center gap-2 h-9 px-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors"
          >
            <DownloadIcon size={15} />
            PDF / طباعة
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-blue-100 bg-blue-50 p-4">
          <div className="flex items-center gap-2 text-blue-700 text-xs font-bold"><UsersIcon size={16} /> إجمالي الـ Feedback</div>
          <div className="mt-2 text-2xl font-black text-blue-950">{totals.feedbacks}</div>
        </div>
        <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-4">
          <div className="flex items-center gap-2 text-emerald-700 text-xs font-bold"><CheckCircleIcon size={16} /> حالات تمام</div>
          <div className="mt-2 text-2xl font-black text-emerald-950">{totals.tamam}</div>
        </div>
        <div className="rounded-2xl border border-red-100 bg-red-50 p-4">
          <div className="flex items-center gap-2 text-red-700 text-xs font-bold">مشاكل مسجلة</div>
          <div className="mt-2 text-2xl font-black text-red-950">{totals.problems}</div>
        </div>
        <div className="rounded-2xl border border-amber-100 bg-amber-50 p-4">
          <div className="flex items-center gap-2 text-amber-700 text-xs font-bold"><ClockIcon size={16} /> المتبقي للغد</div>
          <div className="mt-2 text-2xl font-black text-amber-950">{totals.remaining + unassignedRemaining}</div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200">
        <table className="w-full min-w-[760px] text-right text-xs">
          <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
            <tr>
              <th className="p-3">الموظف</th>
              <th className="p-3">إجمالي الـ Feedback</th>
              <th className="p-3">تمام</th>
              <th className="p-3">مشاكل</th>
              <th className="p-3">لم يرد / غير متاح</th>
              <th className="p-3">معاودة اتصال</th>
              <th className="p-3 bg-amber-50">المتبقي لليوم التالي</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {rows.map((row) => (
              <tr key={row.agent.id} className="hover:bg-slate-50">
                <td className="p-3 font-bold text-slate-900">{row.agent.name}</td>
                <td className="p-3 font-black text-blue-700">{row.total}</td>
                <td className="p-3 font-bold text-emerald-600">{row.tamam}</td>
                <td className="p-3 font-bold text-red-600">{row.problems}</td>
                <td className="p-3 text-slate-600">{row.noAnswer}</td>
                <td className="p-3 text-slate-600">{row.callbacks}</td>
                <td className="p-3 font-black text-amber-700 bg-amber-50/60">{row.remaining}</td>
              </tr>
            ))}
            <tr className="bg-slate-50 font-bold">
              <td className="p-3">غير موزع</td>
              <td className="p-3" colSpan={5}>طلبات تحتاج توزيع</td>
              <td className="p-3 text-amber-700">{unassignedRemaining}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-2xs text-slate-500">
        المتبقي للغد = الطلبات المسندة للموظف التي تاريخها حتى التاريخ المحدد وما زالت تحتاج متابعة (معلق، غير متاح، أو معاودة اتصال صريحة). حالة «لم يرد» لا تعود للطابور.
      </p>
    </div>
  );
};
