import React, { useState, useMemo } from 'react';
import { useApp } from '../../context/AppContext';
import {
  PieChartIcon,
  DownloadIcon,
  BarChartIcon,
  CheckCircleIcon,
  AlertCircleIcon,
  BuildingIcon,
  UsersIcon,
  AlertTriangleIcon,
  ClockIcon,
} from '../icons/SvgIcons';
import { AllProblemsReport, DualSourceReport, CustomerProblemsReport, exportAllProblemsCsv, exportDualSourceCsv, exportCustomerProblemsCsv, exportBranchStatsCsv, buildGroups, SOURCE_LABEL, STATUS_LABEL, noDetails } from './ProblemReports';
import { ZeroState } from '../common/ZeroState';
import { formatProblemType } from '../../services/problemLabels';
import { DailyReport } from './DailyReport';
import { BranchIssuesReport } from './BranchIssuesReport';
import { DevelopmentReport } from './DevelopmentReport';
import { MonthlyAgentComparison, WeeklyReport } from './PerformanceReports';
import { printStructuredReport } from '../../services/reportPdf';
import { ALL_BRANCHES, buildCustomerProblemsPdf } from '../../services/customerBranchReport';

export const ReportsView: React.FC = () => {
  const { allOrders, voidOrders, problems, customerCalls, users, currentUser, exportCsvReport } = useApp();
  const [activeReportTab, setActiveReportTab] = useState<'daily' | 'development' | 'branch_issues' | 'weekly' | 'comparison' | 'calls' | 'problems' | 'agents' | 'branches' | 'voids' | 'all_problems' | 'dual' | 'customers'>('daily');

  const [customersBranch, setCustomersBranch] = useState<string>(ALL_BRANCHES);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const dateOf = (value: string) => value.length >= 10 ? value.slice(0, 10) : '';
  const inDateRange = (value: string) => {
    const date = dateOf(value);
    return (!fromDate || date >= fromDate) && (!toDate || date <= toDate);
  };
  const reportOrders = allOrders.filter((o) => inDateRange(o.orderDate));
  const reportCalls = customerCalls.filter((c) => inDateRange(c.createdAt));
  const reportProblems = problems.filter((p) => inDateRange(p.createdAt));
  const reportVoids = voidOrders.filter((o) => inDateRange(o.orderDate));
  const validOrders = reportOrders.filter((o) => !o.isVoid);

  // 1. Agent Productivity Report Data
  const agentStats = useMemo(() => {
    const agents = users.filter((u) => u.role === 'customer_service');
    return agents.map((agent) => {
      const calls = reportCalls.filter((c) => c.userId === agent.id);
      const tamamCount = calls.filter((c) => c.callResult === 'tamam').length;
      const problemCount = calls.filter((c) => c.callResult === 'problem').length;
      const totalDuration = calls.reduce((acc, c) => acc + (c.callDurationSeconds || 0), 0);
      const avgDuration = calls.length > 0 ? Math.round(totalDuration / calls.length) : 0;
      const satisfactionRate = calls.length > 0 ? Math.round((tamamCount / calls.length) * 100) : 0;

      return {
        agent,
        totalCalls: calls.length,
        tamamCount,
        problemCount,
        avgDuration,
        satisfactionRate,
      };
    });
  }, [reportCalls, users]);

  // 2. Branch Quality & Void Rate Data
  const branchStats = useMemo(() => {
    const branchMap = new Map<string, { total: number; voids: number; problems: number; tamam: number }>();
    
    reportOrders.forEach((o) => {
      const b = o.branchName || 'الفرع الرئيسي';
      if (!branchMap.has(b)) {
        branchMap.set(b, { total: 0, voids: 0, problems: 0, tamam: 0 });
      }
      const data = branchMap.get(b)!;
      data.total++;
      if (o.isVoid) data.voids++;
      if (o.status === 'contacted_problem') data.problems++;
      if (o.status === 'contacted_tamam') data.tamam++;
    });

    return Array.from(branchMap.entries()).map(([branchName, stats]) => {
      const voidRate = stats.total > 0 ? Math.round((stats.voids / stats.total) * 100) : 0;
      const problemRate = stats.total > 0 ? Math.round((stats.problems / stats.total) * 100) : 0;
      return {
        branchName,
        ...stats,
        voidRate,
        problemRate,
      };
    });
  }, [reportOrders]);

  // 3. Problem Types Ranking
  const problemTypeStats = useMemo(() => {
    const map = new Map<string, { count: number; source: string }>();
    reportProblems.forEach((p) => {
      const key = `${p.source}:${p.type}`;
      if (!map.has(key)) {
        map.set(key, { count: 0, source: p.source });
      }
      map.get(key)!.count++;
    });

    const totalProblems = problems.length || 1;
    return Array.from(map.entries())
      .map(([key, val]) => {
        const [source, type] = key.split(':');
        return {
          source,
          type,
          count: val.count,
          percentage: Math.round((val.count / totalProblems) * 1000) / 10,
        };
      })
      .sort((a, b) => b.count - a.count);
  }, [reportProblems]);

  const reportTitles: Record<typeof activeReportTab, string> = {
    daily: 'التقرير اليومي للموظفين',
    development: 'تقرير التطوير',
    branch_issues: 'مشاكل الفروع وتعليقات خدمة العملاء',
    weekly: 'الإحصائيات الأسبوعية',
    comparison: 'مقارنة الموظفين بالشهر السابق',
    calls: 'تقرير المكالمات والتواصل',
    problems: 'أنواع المشاكل الأكثر تكراراً',
    agents: 'إنتاجية وجودة موظفي الكول سنتر',
    branches: 'تحليل جودة الفروع ومعدل الإلغاء',
    voids: 'الأوردرات الملغية واسترجاع العملاء',
    all_problems: 'سجل كل المشاكل بالتفصيل',
    dual: 'عملاء مشاكلهم من المطعم والكول سنتر',
    customers: 'تقرير مشاكل كل عميل',
  };

  const issueRows = (items: typeof problems) => items.map((problem) => [
    new Date(problem.createdAt).toLocaleString('ar-EG'), problem.orderNumber, problem.customerName,
    problem.customerPhone, problem.branchName, SOURCE_LABEL[problem.source] || problem.source,
    formatProblemType(problem.type), noDetails(problem.details) || 'بدون تفاصيل',
    STATUS_LABEL[problem.status] || problem.status, problem.resolutionNotes || '-',
    problem.compensationDetails || problem.compensationType || '-', problem.reportedByUserName,
  ]);

  const exportCurrentPdf = () => {
    const subtitle = `تاريخ الإنشاء: ${new Date().toLocaleString('ar-EG')} · المصدر: بيانات التقارير المحمّلة في النظام`;
    if (activeReportTab === 'calls') {
      printStructuredReport({ title: reportTitles.calls, subtitle, sections: [{
        title: `سجل المكالمات (${customerCalls.length})`,
        headers: ['التوقيت', 'الأوردر', 'العميل', 'الهاتف', 'الموظف', 'النتيجة', 'المدة (ث)', 'ملاحظات'],
        rows: reportCalls.map((call) => [new Date(call.createdAt).toLocaleString('ar-EG'), call.orderNumber, call.customerName, call.customerPhone, call.userName, call.callResult === 'tamam' ? 'تمام' : call.callResult === 'problem' ? 'مشكلة' : call.callResult === 'no_answer' ? 'لم يرد' : call.callResult === 'unavailable' ? 'غير متاح' : 'معاودة الاتصال', call.callDurationSeconds || 0, call.notes || '-']),
      }] });
    } else if (activeReportTab === 'problems') {
      printStructuredReport({ title: reportTitles.problems, subtitle, sections: [{ title: 'ترتيب أنواع المشاكل', headers: ['الترتيب', 'المصدر', 'نوع المشكلة', 'العدد', 'النسبة'], rows: problemTypeStats.map((item, index) => [index + 1, item.source === 'call_center' ? 'كول سنتر' : 'مطعم / فرع', formatProblemType(item.type), item.count, `${item.percentage}%`]) }] });
    } else if (activeReportTab === 'agents') {
      printStructuredReport({ title: reportTitles.agents, subtitle, sections: [{ title: 'إنتاجية الموظفين', headers: ['الموظف', 'إجمالي المكالمات', 'تمام', 'مشاكل', 'نسبة الرضا', 'متوسط مدة المكالمة (ث)'], rows: agentStats.map(({ agent, totalCalls, tamamCount, problemCount, satisfactionRate, avgDuration }) => [agent.name, totalCalls, tamamCount, problemCount, `${satisfactionRate}%`, avgDuration]) }] });
    } else if (activeReportTab === 'branches') {
      printStructuredReport({ title: reportTitles.branches, subtitle, sections: [{ title: 'جودة الفروع', headers: ['الفرع', 'إجمالي الطلبات', 'الطلبات الملغية', 'معدل الإلغاء', 'المشاكل', 'معدل المشاكل', 'طلبات راضية'], rows: branchStats.map((branch) => [branch.branchName, branch.total, branch.voids, `${branch.voidRate}%`, branch.problems, `${branch.problemRate}%`, branch.tamam]) }] });
    } else if (activeReportTab === 'customers') {
      printStructuredReport({ ...buildCustomerProblemsPdf(reportProblems, customersBranch, subtitle), orientation: 'landscape' });
    } else if (activeReportTab === 'voids') {
      const replacements = allOrders.filter((order) => order.replacementForOrderId);
      printStructuredReport({ title: reportTitles.voids, subtitle, metrics: [{ label: 'الطلبات الملغية', value: reportVoids.length }, { label: 'طلبات بديلة', value: replacements.length }, { label: 'معدل الاسترجاع', value: `${reportVoids.length ? Math.round(replacements.length / reportVoids.length * 100) : 0}%` }], sections: [{ title: 'تفاصيل الطلبات الملغية', headers: ['التاريخ', 'الأوردر', 'العميل', 'الهاتف', 'الفرع', 'سبب الإلغاء', 'المتابعة'], rows: reportVoids.map((order) => [order.orderDate, order.orderNumber, order.customerName, order.customerPhone, order.branchName, order.voidReason || '-', order.voidFollowUpStatus || '-']) }, { title: 'الطلبات البديلة', headers: ['التاريخ', 'الأوردر البديل', 'الأوردر الملغي', 'العميل', 'الفرع', 'القيمة'], rows: replacements.map((order) => [order.orderDate, order.orderNumber, order.replacementForOrderNumber || order.replacementForOrderId || '-', order.customerName, order.branchName, order.totalAmount]) }] });
    } else {
      const groups = buildGroups(problems);
      const selectedGroups = activeReportTab === 'dual' ? groups.filter((group) => group.restaurant > 0 && group.callCenter > 0) : groups;
      const groupedRows = selectedGroups.flatMap((group) => group.items.map((problem) => [group.name, group.phone, group.items.length, group.restaurant, group.callCenter, ...issueRows([problem])[0]]));
      printStructuredReport({ title: reportTitles[activeReportTab], subtitle, sections: [{
        title: activeReportTab === 'dual' ? 'سجلات العملاء المتأثرين من المطعم والكول سنتر' : 'سجل المشاكل',
        headers: activeReportTab === 'dual' ? ['العميل', 'الهاتف', 'إجمالي المشاكل', 'مشاكل مطعم', 'مشاكل كول سنتر', 'التاريخ', 'الأوردر', 'اسم العميل', 'الهاتف', 'الفرع', 'المصدر', 'نوع المشكلة', 'التفاصيل', 'الحالة', 'الحل', 'التعويض', 'سُجلت بواسطة']
          : ['التاريخ', 'الأوردر', 'العميل', 'الهاتف', 'الفرع', 'المصدر', 'نوع المشكلة', 'التفاصيل', 'الحالة', 'الحل', 'التعويض', 'سُجلت بواسطة'],
        rows: activeReportTab === 'dual' ? groupedRows : issueRows(problems),
      }] });
    }
  };

  const exportComprehensivePdf = () => {
    const validSales = validOrders.reduce((sum, order) => sum + order.totalAmount, 0);
    const replacements = allOrders.filter((order) => order.replacementForOrderId);
    const currentDate = new Date();
    const dateIso = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}-${String(currentDate.getDate()).padStart(2, '0')}`;
    const todayCalls = customerCalls.filter((call) => {
      const date = new Date(call.createdAt);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` === dateIso;
    });
    const weekStartDate = new Date(currentDate);
    weekStartDate.setDate(weekStartDate.getDate() - 6);
    const weekStartIso = `${weekStartDate.getFullYear()}-${String(weekStartDate.getMonth() + 1).padStart(2, '0')}-${String(weekStartDate.getDate()).padStart(2, '0')}`;
    const monthKey = dateIso.slice(0, 7);
    const previousMonthDate = new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1);
    const previousMonthKey = `${previousMonthDate.getFullYear()}-${String(previousMonthDate.getMonth() + 1).padStart(2, '0')}`;
    const callDate = (call: typeof customerCalls[number]) => {
      const date = new Date(call.createdAt);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    };
    const dailyEmployeeRows = users.filter((user) => user.role === 'customer_service').map((user) => {
      const calls = todayCalls.filter((call) => call.userId === user.id);
      return [user.name, calls.length, calls.filter((call) => call.callResult === 'tamam').length,
        calls.filter((call) => call.callResult === 'problem').length,
        calls.filter((call) => call.callResult === 'no_answer').length,
        calls.filter((call) => call.callResult === 'unavailable').length,
        calls.filter((call) => call.callResult === 'callback_requested').length];
    });
    const weeklyEmployeeRows = users.filter((user) => user.role === 'customer_service').map((user) => {
      const calls = customerCalls.filter((call) => call.userId === user.id && callDate(call) >= weekStartIso && callDate(call) <= dateIso);
      const seconds = calls.reduce((sum, call) => sum + (call.callDurationSeconds || 0), 0);
      const remaining = validOrders.filter((order) => order.assignedToUserId === user.id && order.orderDate <= dateIso && ['pending', 'callback_requested'].includes(order.status)).length;
      return [user.name, calls.length, calls.filter((call) => call.callResult === 'tamam').length,
        calls.filter((call) => call.callResult === 'problem').length,
        calls.filter((call) => call.callResult === 'no_answer' || call.callResult === 'unavailable').length,
        calls.length ? Math.round(seconds / calls.length) : 0, remaining];
    });
    const monthEmployeeRows = users.filter((user) => user.role === 'customer_service').map((user) => {
      const current = customerCalls.filter((call) => call.userId === user.id && callDate(call).slice(0, 7) === monthKey);
      const previous = customerCalls.filter((call) => call.userId === user.id && callDate(call).slice(0, 7) === previousMonthKey);
      const change = previous.length ? Math.round((current.length - previous.length) / previous.length * 100) : current.length ? 100 : 0;
      return [user.name, current.length, previous.length, `${change}%`, current.filter((call) => call.callResult === 'tamam').length,
        current.filter((call) => call.callResult === 'problem').length];
    });
    const issueGroups = buildGroups(problems);
    const dualGroups = issueGroups.filter((group) => group.restaurant > 0 && group.callCenter > 0);
    const callLabel = (result: string) => result === 'tamam' ? 'تمام' : result === 'problem' ? 'مشكلة' : result === 'no_answer' ? 'لم يرد' : result === 'unavailable' ? 'غير متاح' : 'معاودة الاتصال';
    const statusCounts = ['tamam', 'problem', 'no_answer', 'unavailable', 'callback_requested'].map((result) => [callLabel(result), customerCalls.filter((call) => call.callResult === result).length]);
    const openCount = validOrders.filter((order) => ['pending', 'callback_requested'].includes(order.status)).length;
    const periodOrders = allOrders.map((order) => order.orderDate).filter(Boolean).sort();
    const subtitle = `تاريخ إعداد التقرير: ${dateIso} · يغطي بيانات النظام المتاحة؛ نطاق الطلبات من ${periodOrders[0] || '—'} إلى ${periodOrders[periodOrders.length - 1] || '—'}`;
    printStructuredReport({
      title: 'التقرير الشامل لمركز خدمة العملاء', subtitle,
      metrics: [
        { label: 'إجمالي الأوردرات المحملة', value: allOrders.length },
        { label: 'طلبات صحيحة', value: validOrders.length },
        { label: 'إجمالي المبيعات', value: `${validSales.toLocaleString('ar-EG')} ج.م` },
        { label: 'سجل المكالمات', value: customerCalls.length },
        { label: 'مكالمات اليوم', value: todayCalls.length },
        { label: 'المشاكل المسجلة', value: problems.length },
        { label: 'طلبات مفتوحة للمتابعة', value: openCount },
        { label: 'طلبات ملغية / بدائل', value: `${reportVoids.length} / ${replacements.length}` },
      ],
      sections: [
        { title: `ملخص اليوم (${dateIso})`, headers: ['الموظف', 'محاولات', 'تمام', 'مشاكل', 'لم يرد', 'غير متاح', 'معاودة اتصال'], rows: dailyEmployeeRows },
        { title: `ملخص آخر 7 أيام (${weekStartIso} إلى ${dateIso})`, headers: ['الموظف', 'محاولات', 'تمام', 'مشاكل', 'لم يرد / غير متاح', 'متوسط المدة (ث)', 'متبقي حالياً'], rows: weeklyEmployeeRows },
        { title: `مقارنة الموظفين (${monthKey} مقابل ${previousMonthKey})`, headers: ['الموظف', 'مكالمات الشهر الحالي', 'مكالمات الشهر السابق', 'التغير %', 'تمام الحالي', 'مشاكل الحالي'], rows: monthEmployeeRows },
        { title: 'ملخص نتائج التواصل', headers: ['النتيجة', 'العدد'], rows: statusCounts },
        { title: 'إنتاجية الموظفين', headers: ['الموظف', 'المكالمات', 'تمام', 'مشاكل', 'نسبة الرضا', 'متوسط المدة (ث)'], rows: agentStats.map(({ agent, totalCalls, tamamCount, problemCount, satisfactionRate, avgDuration }) => [agent.name, totalCalls, tamamCount, problemCount, `${satisfactionRate}%`, avgDuration]) },
        { title: 'تحليل جودة الفروع', headers: ['الفرع', 'الطلبات', 'الملغية', 'معدل الإلغاء', 'المشاكل', 'معدل المشاكل', 'تمام'], rows: branchStats.map((branch) => [branch.branchName, branch.total, branch.voids, `${branch.voidRate}%`, branch.problems, `${branch.problemRate}%`, branch.tamam]) },
        { title: 'أنواع المشاكل الأكثر تكراراً', headers: ['الترتيب', 'المصدر', 'نوع المشكلة', 'العدد', 'النسبة'], rows: problemTypeStats.map((item, index) => [index + 1, item.source === 'call_center' ? 'كول سنتر' : 'مطعم / فرع', formatProblemType(item.type), item.count, `${item.percentage}%`]) },
        { title: 'ملخص المشاكل مجمعة حسب العميل', headers: ['العميل', 'الهاتف', 'إجمالي المشاكل', 'مشاكل مطعم', 'مشاكل كول سنتر'], rows: issueGroups.map((group) => [group.name, group.phone, group.items.length, group.restaurant, group.callCenter]) },
        { title: 'العملاء أصحاب المشاكل من أكثر من جهة', headers: ['العميل', 'الهاتف', 'مشاكل المطعم', 'مشاكل الكول سنتر', 'إجمالي المشاكل'], rows: dualGroups.map((group) => [group.name, group.phone, group.restaurant, group.callCenter, group.items.length]) },
        { title: `تفاصيل سجل المشاكل (${problems.length})`, headers: ['التاريخ', 'الأوردر', 'العميل', 'الهاتف', 'الفرع', 'المصدر', 'نوع المشكلة', 'التفاصيل', 'الحالة', 'الحل', 'التعويض', 'سُجلت بواسطة'], rows: issueRows(problems) },
        { title: `الأوردرات الملغية (${reportVoids.length})`, headers: ['التاريخ', 'الأوردر', 'العميل', 'الهاتف', 'الفرع', 'سبب الإلغاء', 'المتابعة'], rows: reportVoids.map((order) => [order.orderDate, order.orderNumber, order.customerName, order.customerPhone, order.branchName, order.voidReason || '-', order.voidFollowUpStatus || '-']) },
        { title: `الطلبات البديلة (${replacements.length})`, headers: ['التاريخ', 'الأوردر البديل', 'الأوردر الملغي', 'العميل', 'الفرع', 'القيمة'], rows: replacements.map((order) => [order.orderDate, order.orderNumber, order.replacementForOrderNumber || order.replacementForOrderId || '-', order.customerName, order.branchName, order.totalAmount]) },
        { title: `سجل المكالمات (${customerCalls.length})`, headers: ['التوقيت', 'الأوردر', 'العميل', 'الهاتف', 'الموظف', 'النتيجة', 'المدة (ث)', 'ملاحظات'], rows: reportCalls.map((call) => [new Date(call.createdAt).toLocaleString('ar-EG'), call.orderNumber, call.customerName, call.customerPhone, call.userName, callLabel(call.callResult), call.callDurationSeconds || 0, call.notes || '-']) },
      ],
    });
  };

  if (allOrders.length === 0) {
    return <ZeroState title="لا توجد بيانات حتى الآن. ابدأ برفع ملف العملاء" />;
  }

  return (
    <div className="space-y-6">
      {/* Header and Report Selector */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900">
              التقارير الإحصائية والتحليلات المتقدمة
            </h1>
            <p className="text-slate-500 text-xs sm:text-sm mt-0.5">
              مؤشرات دقيقة لأداء الفروع، جودة الخدمة، وإنتاجية موظفي الكول سنتر مع إمكانية التصدير.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 self-start md:self-auto">
            {activeReportTab !== 'daily' && activeReportTab !== 'development' && activeReportTab !== 'branch_issues' && activeReportTab !== 'weekly' && activeReportTab !== 'comparison' && (
              <>
                <button type="button" onClick={exportCurrentPdf} className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-red-700">
                  <DownloadIcon size={15} /><span>PDF التقرير الحالي</span>
                </button>
                <button
                  onClick={() =>
                    activeReportTab === 'customers' ? exportCustomerProblemsCsv(reportProblems, customersBranch)
                    : activeReportTab === 'all_problems' ? exportAllProblemsCsv(reportProblems)
                    : activeReportTab === 'dual' ? exportDualSourceCsv(reportProblems)
                    : exportCsvReport(activeReportTab === 'calls' ? 'calls' : activeReportTab === 'problems' ? 'problems' : activeReportTab === 'voids' ? 'voids' : 'orders')
                  }
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                >
                  <DownloadIcon size={15} /><span>Excel / CSV</span>
                </button>
                {activeReportTab === 'customers' && (
                  <button type="button" onClick={() => exportBranchStatsCsv(problems)} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50">
                    <DownloadIcon size={15} /><span>إحصائيات الفروع CSV</span>
                  </button>
                )}
              </>
            )}
            <button type="button" onClick={exportComprehensivePdf} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-slate-700">
              <DownloadIcon size={15} /><span>PDF شامل</span>
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-3 rounded-2xl border border-red-100 bg-red-50/50 p-3">
          <div className="text-xs font-black text-red-800">فلتر تاريخ التقارير</div>
          <label className="grid gap-1 text-[11px] font-bold text-slate-600">من تاريخ<input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs" /></label>
          <label className="grid gap-1 text-[11px] font-bold text-slate-600">إلى تاريخ<input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs" /></label>
          {(fromDate || toDate) && <button type="button" onClick={() => { setFromDate(''); setToDate(''); }} className="h-9 rounded-xl px-3 text-xs font-bold text-red-700 hover:bg-red-100">مسح التاريخ</button>}
          <span className="text-[11px] font-bold text-slate-500">{fromDate || 'البداية'} إلى {toDate || 'النهاية'} — يتم استخدامه في التقرير والتصدير</span>
        </div>

        {/* Report Tabs */}
        <div className="flex flex-wrap gap-2 mt-5 pt-4 border-t border-slate-100">
          {[
            { id: 'daily', label: 'التقرير اليومي للموظفين' },
            { id: 'development', label: '🚀 تقرير التطوير' },
            { id: 'branch_issues', label: 'مشاكل الفروع وتعليقات خدمة العملاء' },
            { id: 'weekly', label: 'الإحصائيات الأسبوعية' },
            { id: 'comparison', label: 'مقارنة الموظفين بالشهر السابق' },
            { id: 'calls', label: 'تقرير المكالمات والتواصل' },
            { id: 'problems', label: 'أنواع المشاكل الأكثر تكراراً' },
            { id: 'agents', label: 'إنتاجية وجودة موظفي الكول سنتر' },
            { id: 'branches', label: 'تحليل جودة الفروع ومعدل الإلغاء' },
            { id: 'voids', label: 'الأوردرات الملغية واسترجاع العملاء' },
            { id: 'customers', label: 'تقرير مشاكل كل عميل' },
            { id: 'all_problems', label: 'سجل كل المشاكل بالتفصيل' },
            { id: 'dual', label: 'عملاء مشاكلهم من المطعم والكول سنتر' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveReportTab(tab.id as any)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeReportTab === tab.id
                  ? 'bg-red-600 text-white shadow-sm'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeReportTab === 'daily' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
          <DailyReport />
        </div>
      )}

      {activeReportTab === 'branch_issues' && <BranchIssuesReport />}
      {activeReportTab === 'development' && <DevelopmentReport orders={reportOrders} problems={reportProblems} calls={reportCalls} users={users} currentUserName={currentUser?.name || ''} />}

      {activeReportTab === 'weekly' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
          <WeeklyReport />
        </div>
      )}

      {activeReportTab === 'comparison' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
          <MonthlyAgentComparison />
        </div>
      )}

      {/* Tab 1: Calls Report */}
      {activeReportTab === 'calls' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <h3 className="font-bold text-slate-900 text-base">
            سجل المكالمات وحالات التواصل اليومية ({customerCalls.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                <tr>
                  <th className="p-3">الأوردر</th>
                  <th className="p-3">العميل</th>
                  <th className="p-3">الهاتف</th>
                  <th className="p-3">الموظف</th>
                  <th className="p-3">نتيجة المكالمة</th>
                  <th className="p-3">الملاحظات</th>
                  <th className="p-3">مدة المكالمة</th>
                  <th className="p-3">التوقيت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {reportCalls.map((call) => (
                  <tr key={call.id} className="hover:bg-slate-50 transition-colors">
                    <td className="p-3 font-mono font-bold text-slate-900">
                      #{call.orderNumber}
                    </td>
                    <td className="p-3 font-bold text-slate-800">{call.customerName}</td>
                    <td className="p-3 font-mono text-slate-600" dir="ltr">
                      {call.customerPhone}
                    </td>
                    <td className="p-3 font-medium text-slate-700">{call.userName}</td>
                    <td className="p-3">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-2xs font-extrabold ${
                          call.callResult === 'tamam'
                            ? 'bg-emerald-100 text-emerald-800'
                            : call.callResult === 'problem'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {call.callResult === 'tamam'
                          ? 'تمام'
                          : call.callResult === 'problem'
                          ? 'مشكلة'
                          : call.callResult === 'no_answer'
                          ? 'لم يرد'
                          : call.callResult === 'unavailable'
                          ? 'غير متاح'
                          : 'معاودة الاتصال'}
                      </span>
                    </td>
                    <td className="p-3 max-w-sm whitespace-pre-wrap [overflow-wrap:anywhere] text-slate-600">
                      {call.notes || '-'}
                    </td>
                    <td className="p-3 font-mono text-slate-500">
                      {call.callDurationSeconds || 0} ثانية
                    </td>
                    <td className="p-3 text-2xs text-slate-400">
                      {new Date(call.createdAt).toLocaleTimeString('ar-EG')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Problem Types Ranking */}
      {activeReportTab === 'problems' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <h3 className="font-bold text-slate-900 text-base">
            ترتيب أنواع المشاكل الأكثر تكراراً ونسبتها المئوية
          </h3>
          <div className="space-y-3">
            {problemTypeStats.map((item, idx) => (
              <div key={idx} className="p-3 bg-slate-50 rounded-xl space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-red-100 text-red-700 flex items-center justify-center font-bold text-2xs">
                      {idx + 1}
                    </span>
                    <span>{formatProblemType(item.type)}</span>
                    <span className="text-2xs text-slate-400">
                      ({item.source === 'call_center' ? 'كول سنتر' : 'مطعم'})
                    </span>
                  </span>
                  <span className="font-extrabold text-slate-900">
                    {item.count} حالة <span dir="ltr" className="inline-block text-slate-500">({item.percentage}%)</span>
                  </span>
                </div>
                {/* Progress bar */}
                <div className="w-full bg-slate-200 h-2 rounded-full overflow-hidden">
                  <div
                    className={`h-full ${
                      item.source === 'call_center' ? 'bg-red-500' : 'bg-orange-500'
                    }`}
                    style={{ width: `${Math.min(100, item.percentage)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Agents Productivity */}
      {activeReportTab === 'agents' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <h3 className="font-bold text-slate-900 text-base">
            إنتاجية ومؤشرات جودة موظفي الكول سنتر
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                <tr>
                  <th className="p-3">اسم الموظف</th>
                  <th className="p-3">إجمالي المكالمات المنجزة</th>
                  <th className="p-3">حالات تمام</th>
                  <th className="p-3">حالات المشاكل</th>
                  <th className="p-3">نسبة الرضا (تمام %)</th>
                  <th className="p-3">متوسط وقت المكالمة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {agentStats.map(({ agent, totalCalls, tamamCount, problemCount, satisfactionRate, avgDuration }) => (
                  <tr key={agent.id} className="hover:bg-slate-50 transition-colors">
                    <td className="p-3 font-bold text-slate-900">{agent.name}</td>
                    <td className="p-3 font-black text-slate-800">{totalCalls}</td>
                    <td className="p-3 text-emerald-600 font-bold">{tamamCount}</td>
                    <td className="p-3 text-red-600 font-bold">{problemCount}</td>
                    <td className="p-3">
                      <span className="px-2.5 py-0.5 rounded-full text-2xs font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {satisfactionRate}%
                      </span>
                    </td>
                    <td className="p-3 font-mono text-slate-500">{avgDuration} ثانية</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Branches Analysis */}
      {activeReportTab === 'branches' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <h3 className="font-bold text-slate-900 text-base">
            تحليل الفروع ومعدل المشاكل والإلغاء
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                <tr>
                  <th className="p-3">اسم الفرع</th>
                  <th className="p-3">إجمالي الطلبات</th>
                  <th className="p-3">الملغيات (VOID)</th>
                  <th className="p-3">معدل الإلغاء %</th>
                  <th className="p-3">الشكاوى المسجلة</th>
                  <th className="p-3">معدل الشكاوى %</th>
                  <th className="p-3">الطلبات الراضية (تمام)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {branchStats.map((b) => (
                  <tr key={b.branchName} className="hover:bg-slate-50 transition-colors">
                    <td className="p-3 font-bold text-slate-900">{b.branchName}</td>
                    <td className="p-3 font-black text-slate-800">{b.total}</td>
                    <td className="p-3 text-amber-600 font-bold">{b.voids}</td>
                    <td className="p-3 font-bold text-amber-700">{b.voidRate}%</td>
                    <td className="p-3 text-red-600 font-bold">{b.problems}</td>
                    <td className="p-3 font-bold text-red-700">{b.problemRate}%</td>
                    <td className="p-3 text-emerald-600 font-bold">{b.tamam}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 5: Voids & Re-orders */}
      {activeReportTab === 'voids' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <h3 className="font-bold text-slate-900 text-base">
            الأوردرات الملغية ومعدل استرجاع العملاء (Re-orders)
          </h3>
          <p className="text-xs text-slate-500">
            تحليل الأوردرات التي تم إلغاؤها ثم إعادة طلبها بنجاح لنفس العميل في نفس اليوم.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 bg-red-50 rounded-xl border border-red-100">
              <span className="text-xs font-bold text-red-700">إجمالي الطلبات الملغية</span>
              <div className="text-2xl font-black text-red-900 mt-1">{reportVoids.length}</div>
            </div>
            <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-100">
              <span className="text-xs font-bold text-emerald-700">أوردرات تم استرجاعها ببديل</span>
              <div className="text-2xl font-black text-emerald-900 mt-1">
                {allOrders.filter((o) => o.replacementForOrderId).length}
              </div>
            </div>
            <div className="p-4 bg-blue-50 rounded-xl border border-blue-100">
              <span className="text-xs font-bold text-blue-700">معدل الاسترجاع والإنقاذ</span>
              <div className="text-2xl font-black text-blue-900 mt-1">
                {reportVoids.length > 0
                  ? Math.round(
                      (allOrders.filter((o) => o.replacementForOrderId).length / reportVoids.length) * 100
                    )
                  : 0}
                %
              </div>
            </div>
          </div>
        </div>
      )}
      {activeReportTab === 'all_problems' && <AllProblemsReport problems={reportProblems} />}
      {activeReportTab === 'customers' && <CustomerProblemsReport problems={reportProblems} branch={customersBranch} onBranchChange={setCustomersBranch} />}
      {activeReportTab === 'dual' && <DualSourceReport problems={reportProblems} />}
    </div>
  );
};
