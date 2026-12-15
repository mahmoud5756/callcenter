import type { MonthSnapshot } from '../types';

const escapeHtml = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

const printDocument = (title: string, body: string, orientation: 'portrait' | 'landscape' = 'portrait') => {
  const printWindow = window.open('', '_blank', 'width=1100,height=800');
  if (!printWindow) {
    window.alert('اسمح بفتح النوافذ المنبثقة علشان تقدر تحفظ التقرير PDF.');
    return;
  }
  printWindow.opener = null;

  printWindow.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8" /><title>${escapeHtml(title)}</title>
    <style>
      @page { size: A4 ${orientation}; margin: 12mm; }
      * { box-sizing: border-box; }
      body { font-family: Arial, Tahoma, sans-serif; color: #172033; margin: 0; font-size: 11px; }
      h1 { font-size: 22px; margin: 0 0 5px; color: #991b1b; }
      h2 { font-size: 14px; margin: 18px 0 8px; color: #334155; border-bottom: 2px solid #fecaca; padding-bottom: 5px; }
      .meta { color: #64748b; margin-bottom: 16px; }
      .cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 12px 0 18px; }
      .card { border: 1px solid #dbe3ef; border-radius: 8px; padding: 9px; background: #f8fafc; }
      .card .label { color: #64748b; font-size: 10px; }
      .card .value { font-size: 18px; font-weight: 700; margin-top: 4px; }
      table { width: 100%; border-collapse: collapse; margin: 6px 0 14px; }
      th { background: #f1f5f9; font-weight: 700; }
      th, td { border: 1px solid #cbd5e1; padding: 6px 7px; text-align: right; }
      .muted { color: #64748b; }
      .warning { background: #fffbeb; border: 1px solid #fcd34d; padding: 9px; border-radius: 7px; }
      .section-note { color: #64748b; font-size: 10px; margin: -2px 0 8px; }
      td { vertical-align: top; overflow-wrap: anywhere; }
      thead { display: table-header-group; }
      tr { break-inside: avoid; }
      .footer { margin-top: 20px; color: #94a3b8; font-size: 9px; border-top: 1px solid #e2e8f0; padding-top: 7px; }
      @media print { .no-print { display: none; } tr { break-inside: avoid; } }
    </style></head><body>${body}<div class="footer">تم إنشاء التقرير من نظام خدمة العملاء — ${new Date().toLocaleString('ar-EG')}</div>
    <script>window.onload = function(){ window.focus(); window.print(); };</script></body></html>`);
  printWindow.document.close();
};

export interface StructuredPdfSection {
  title: string;
  headers?: string[];
  rows?: Array<Array<string | number>>;
  note?: string;
}

export interface StructuredPdfReport {
  title: string;
  subtitle?: string;
  metrics?: Array<{ label: string; value: string | number }>;
  sections: StructuredPdfSection[];
  orientation?: 'portrait' | 'landscape';
}

/** Shared printer for report tabs and the all-reports bundle. */
export const printStructuredReport = ({ title, subtitle, metrics = [], sections, orientation = 'landscape' }: StructuredPdfReport) => {
  const cards = metrics.length
    ? `<div class="cards">${metrics.map((item) => `<div class="card"><div class="label">${escapeHtml(item.label)}</div><div class="value">${escapeHtml(item.value)}</div></div>`).join('')}</div>`
    : '';
  const content = sections.map((section) => {
    const table = section.headers?.length
      ? `<table><thead><tr>${section.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${(section.rows || []).map((row) => `<tr>${section.headers!.map((_, index) => `<td>${escapeHtml(row[index] ?? '')}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${section.headers.length}">لا توجد بيانات</td></tr>`}</tbody></table>`
      : '';
    return `<section><h2>${escapeHtml(section.title)}</h2>${section.note ? `<div class="section-note">${escapeHtml(section.note)}</div>` : ''}${table}</section>`;
  }).join('');
  printDocument(title, `<h1>${escapeHtml(title)}</h1>${subtitle ? `<div class="meta">${escapeHtml(subtitle)}</div>` : ''}${cards}${content}`, orientation);
};

export interface DailyPdfRow { agentId: string; agentName: string; calls: number; tamam: number; problems: number; noAnswer: number; unavailable: number; callbacks: number; newOrders: number; backlog: number; remaining: number; activeCalls: number; }
export interface DailyPdfSnapshot {
  date: string; rows: DailyPdfRow[];
  totals: { newOrders: number; uniqueCustomers: number; attemptedCalls: number; tamam: number; problems: number; noAnswer: number; unavailable: number; callbacks: number; remainingNew: number; remainingBacklog: number; remainingTotal: number; activeCalls: number };
  unassigned: { newOrders: number; backlog: number; remaining: number; activeCalls: number };
}
export const printDailyFeedbackReport = (snapshot: DailyPdfSnapshot) => {
  const { date, rows, totals, unassigned } = snapshot;
  const tableRows = rows.map((row) => `<tr><td>${escapeHtml(row.agentName)}</td><td>${row.newOrders}</td><td>${row.backlog}</td><td>${row.calls}</td><td>${row.tamam}</td><td>${row.problems}</td><td>${row.noAnswer}</td><td>${row.unavailable}</td><td>${row.callbacks}</td><td>${row.remaining}</td><td>${row.activeCalls}</td></tr>`).join('');
  printDocument(`التقرير اليومي - ${date}`, `<h1>التقرير اليومي لمركز خدمة العملاء</h1><div class="meta">التاريخ: ${escapeHtml(date)} | المكالمات = محاولات مسجلة | لم يرد وغير متاح نتيجتان نهائيتان لمحاولة اليوم</div>
    <div class="cards"><div class="card"><div class="label">طلبات جديدة اليوم</div><div class="value">${totals.newOrders}</div></div><div class="card"><div class="label">عملاء فريدون ضمن الطلبات الجديدة</div><div class="value">${totals.uniqueCustomers}</div></div><div class="card"><div class="label">محاولات الاتصال المسجلة</div><div class="value">${totals.attemptedCalls}</div></div><div class="card"><div class="label">المتبقي للاتصال فعلاً</div><div class="value">${totals.remainingTotal}</div></div><div class="card"><div class="label">متبقي من طلبات اليوم</div><div class="value">${totals.remainingNew}</div></div><div class="card"><div class="label">متبقي من أيام سابقة</div><div class="value">${totals.remainingBacklog}</div></div><div class="card"><div class="label">لم يرد</div><div class="value">${totals.noAnswer}</div></div><div class="card"><div class="label">غير متاح</div><div class="value">${totals.unavailable}</div></div></div>
    <h2>تفصيل الموظفين</h2><table><thead><tr><th>الموظف</th><th>طلبات جديدة</th><th>قديم متبقٍ</th><th>محاولات</th><th>راضي</th><th>مشكلة</th><th>لم يرد</th><th>غير متاح</th><th>معاودة اتصال</th><th>متبقي</th><th>قيد المحاولة</th></tr></thead><tbody>${tableRows || '<tr><td colspan="11">لا توجد بيانات</td></tr>'}<tr><td>غير موزع</td><td>${unassigned.newOrders}</td><td>${unassigned.backlog}</td><td colspan="6">طلبات تحتاج توزيعاً أو استكمال إسناد</td><td>${unassigned.remaining}</td><td>${unassigned.activeCalls}</td></tr></tbody></table><div class="warning">المتبقي يشمل الطلبات غير المتصل بها وطلبات معاودة الاتصال فقط. لا يشمل «لم يرد» أو «غير متاح». الطلبات القديمة المفتوحة معروضة منفصلة عن طلبات اليوم. عدد الطلبات والعملاء الفريدين ومحاولات الاتصال مقاييس مستقلة.</div>`, 'landscape');
};

export const printMonthlyPerformanceReport = (args: {
  month: string;
  snapshot: MonthSnapshot;
  carried: { openProblems: number; pendingVoids: number; pendingCompensations: number };
}) => {
  const { month, snapshot: s, carried } = args;
  const agentRows = s.byAgent.map((a) => `<tr><td>${escapeHtml(a.agent)}</td><td>${a.calls}</td><td>${a.problemsLogged}</td></tr>`).join('');
  const branchRows = s.byBranch.map((b) => `<tr><td>${escapeHtml(b.branch)}</td><td>${b.orders}</td><td>${b.voids}</td><td>${b.problems}</td><td>${b.sales.toLocaleString('en-US')}</td></tr>`).join('');
  const problemRows = s.problems.byType.slice(0, 12).map((p) => `<tr><td>${escapeHtml(p.label)}</td><td>${p.count}</td></tr>`).join('');

  printDocument(
    `التقرير الشهري - ${month}`,
    `<h1>التقرير الشهري لخدمة العملاء</h1><div class="meta">الشهر: ${escapeHtml(month)}</div>
      <div class="cards"><div class="card"><div class="label">الأوردرات الصحيحة</div><div class="value">${s.orders.valid}</div></div>
      <div class="card"><div class="label">إجمالي المبيعات</div><div class="value">${s.orders.totalSales.toLocaleString('en-US')}</div></div>
      <div class="card"><div class="label">إجمالي المكالمات</div><div class="value">${s.calls.total}</div></div>
      <div class="card"><div class="label">نسبة الوصول</div><div class="value">${s.contactedRate}%</div></div>
      <div class="card"><div class="label">إجمالي المشاكل</div><div class="value">${s.problems.total}</div></div>
      <div class="card"><div class="label">المشاكل المحلولة</div><div class="value">${s.problems.resolved}</div></div>
      <div class="card"><div class="label">أوردرات VOID</div><div class="value">${s.voids.total}</div></div>
      <div class="card"><div class="label">التعويضات المعلقة</div><div class="value">${s.compensation.pending}</div></div></div>
      <h2>نتائج التواصل</h2><table><thead><tr><th>تمام</th><th>مشكلة</th><th>لم يرد</th><th>غير متاح</th><th>معاودة اتصال</th><th>متوسط حل المشكلة (ساعة)</th></tr></thead><tbody><tr><td>${s.calls.ok}</td><td>${s.calls.problem}</td><td>${s.calls.noAnswer}</td><td>${s.calls.unavailable}</td><td>${s.calls.callback}</td><td>${s.problems.avgResolutionHours}</td></tr></tbody></table>
      <h2>أداء الموظفين</h2><table><thead><tr><th>الموظف</th><th>المكالمات</th><th>المشاكل المسجلة</th></tr></thead><tbody>${agentRows || '<tr><td colspan="3">لا توجد بيانات</td></tr>'}</tbody></table>
      <h2>أداء الفروع</h2><table><thead><tr><th>الفرع</th><th>الأوردرات</th><th>VOID</th><th>المشاكل</th><th>المبيعات</th></tr></thead><tbody>${branchRows || '<tr><td colspan="5">لا توجد بيانات</td></tr>'}</tbody></table>
      <h2>أكثر أنواع المشاكل</h2><table><thead><tr><th>نوع المشكلة</th><th>العدد</th></tr></thead><tbody>${problemRows || '<tr><td colspan="2">لا توجد بيانات</td></tr>'}</tbody></table>
      <div class="warning">المرحّل للشهر التالي: ${carried.openProblems} مشكلة مفتوحة، ${carried.pendingVoids} VOID معلّق، ${carried.pendingCompensations} تعويض معلّق.</div>`
  );
};
