import type { MonthSnapshot } from '../types';
import { alertDialog } from './dialogs';

const escapeHtml = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

const buildHtml = (title: string, body: string, orientation: 'portrait' | 'landscape', autoPrint: boolean) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8" /><title>${escapeHtml(title)}</title>
    <style>
      @page { size: A4 ${orientation}; margin: 12mm; }
      * { box-sizing: border-box; }
      body { font-family: Arial, Tahoma, sans-serif; color: #172033; margin: 0; font-size: 11px; background: #fff; }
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
    ${autoPrint ? '<script>window.onload = function(){ window.focus(); window.print(); };</script>' : ''}</body></html>`;

const printDocument = (title: string, body: string, orientation: 'portrait' | 'landscape' = 'portrait') => {
  const printWindow = window.open('', '_blank', 'width=1100,height=800');
  if (!printWindow) {
    void alertDialog('اسمح بفتح النوافذ المنبثقة علشان تقدر تحفظ التقرير PDF.');
    return;
  }
  printWindow.opener = null;
  printWindow.document.write(buildHtml(title, body, orientation, true));
  printWindow.document.close();
};

/**
 * Renders the report body in a hidden iframe and saves it straight to a real .pdf file
 * (no print dialog). The page is rasterised by the browser, so Arabic shaping / RTL is exact.
 * Pages are cut only between rows/headings, never through a row.
 */
const downloadDocument = async (title: string, body: string, orientation: 'portrait' | 'landscape', filename: string) => {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')]);
  const landscape = orientation === 'landscape';
  const widthPx = landscape ? 1123 : 794;
  const iframe = document.createElement('iframe');
  iframe.style.cssText = `position:fixed;left:-20000px;top:0;width:${widthPx}px;height:1000px;border:0;`;
  document.body.appendChild(iframe);
  try {
    await new Promise<void>((resolve) => { iframe.onload = () => resolve(); iframe.srcdoc = buildHtml(title, body, orientation, false); });
    const doc = iframe.contentDocument!;
    try { await (doc as any).fonts?.ready; } catch { /* ignore */ }
    const fullHeight = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight);
    iframe.style.height = `${fullHeight + 50}px`;

    const margin = 8;
    const pageW = landscape ? 297 : 210;
    const pageH = landscape ? 210 : 297;
    const usableW = pageW - margin * 2;
    const usableH = pageH - margin * 2 - 6; // room for page number
    const pageHpx = Math.floor((widthPx * usableH) / usableW);

    const units = Array.from(doc.querySelectorAll('h1,.meta,.cards,h2,.section-note,thead,tbody tr,.warning,.footer')).map((el) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      const tag = el.tagName.toLowerCase();
      return { top: r.top, bottom: r.bottom, heading: tag === 'h2' || tag === 'thead' || el.classList.contains('section-note') };
    }).sort((a, b) => a.top - b.top);
    const totalHeight = Math.ceil(Math.max(fullHeight, ...units.map((u) => u.bottom)));

    const breaks: number[] = [0];
    let y0 = 0;
    let i = 0;
    while (i < units.length) {
      const u = units[i];
      if (u.bottom - y0 <= pageHpx) { i++; continue; }
      if (u.top - y0 < 1) { y0 += pageHpx; breaks.push(y0); continue; } // single block taller than a page
      let j = i;
      while (j > 0 && units[j - 1].heading && units[j - 1].top > y0 + 1) j--; // keep headings with their table
      y0 = units[j].top;
      breaks.push(y0);
    }

    const pdf = new jsPDF({ orientation: landscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4', compress: true });
    const pages = breaks.map((top, index) => ({ top, bottom: Math.min(index + 1 < breaks.length ? breaks[index + 1] : totalHeight, top + pageHpx) })).filter((p) => p.bottom - p.top > 2);
    for (let index = 0; index < pages.length; index++) {
      const { top, bottom } = pages[index];
      const height = bottom - top;
      const canvas = await html2canvas(doc.body, {
        scale: 1.6, backgroundColor: '#ffffff', x: 0, y: top, width: widthPx, height,
        windowWidth: widthPx, windowHeight: totalHeight, scrollX: 0, scrollY: 0, logging: false,
      });
      if (index > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', margin, margin, usableW, (height * usableW) / widthPx, undefined, 'FAST');
      pdf.setFontSize(8);
      pdf.setTextColor(148, 163, 184);
      pdf.text(`${index + 1} / ${pages.length}`, pageW / 2, pageH - 4, { align: 'center' });
    }
    pdf.save(filename);
  } finally {
    iframe.remove();
  }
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
  /** Adds a cover page before the report (print path only). */
  cover?: { heading: string; lines: string[] };
  /** Forces a new page after the section with this index (e.g. keeps the executive summary on one page). */
  breakAfterSection?: number;
}

const buildStructuredBody = ({ title, subtitle, metrics = [], sections, cover, breakAfterSection }: StructuredPdfReport) => {
  const cards = metrics.length
    ? `<div class="cards">${metrics.map((item) => `<div class="card"><div class="label">${escapeHtml(item.label)}</div><div class="value">${escapeHtml(item.value)}</div></div>`).join('')}</div>`
    : '';
  const content = sections.map((section, sectionIndex) => {
    const table = section.headers?.length
      ? `<table><thead><tr>${section.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead><tbody>${(section.rows || []).map((row) => `<tr>${section.headers!.map((_, index) => `<td>${escapeHtml(row[index] ?? '')}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${section.headers.length}">لا توجد بيانات</td></tr>`}</tbody></table>`
      : '';
    const pageBreak = sectionIndex === breakAfterSection ? ' style="page-break-after:always;break-after:page"' : '';
    return `<section${pageBreak}><h2>${escapeHtml(section.title)}</h2>${section.note ? `<div class="section-note">${escapeHtml(section.note)}</div>` : ''}${table}</section>`;
  }).join('');
  const coverHtml = cover
    ? `<div style="page-break-after:always;break-after:page;min-height:165mm;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:14px"><div style="font-size:12px;color:#94a3b8;letter-spacing:1px">نظام خدمة العملاء</div><div style="font-size:38px;font-weight:800;color:#991b1b">${escapeHtml(cover.heading)}</div><div style="width:90px;height:4px;background:#dc2626;border-radius:4px"></div>${cover.lines.map((line) => `<div style="font-size:15px;color:#334155">${escapeHtml(line)}</div>`).join('')}</div>`
    : '';
  return `${coverHtml}<h1>${escapeHtml(title)}</h1>${subtitle ? `<div class="meta">${escapeHtml(subtitle)}</div>` : ''}${cards}${content}`;
};

/** Shared printer for report tabs and the all-reports bundle. */
export const printStructuredReport = (report: StructuredPdfReport) =>
  printDocument(report.title, buildStructuredBody(report), report.orientation || 'landscape');

/** Same report, saved directly as a .pdf file (no print dialog). */
export const downloadStructuredReport = (report: StructuredPdfReport, filename: string) =>
  downloadDocument(report.title, buildStructuredBody(report), report.orientation || 'landscape', filename.endsWith('.pdf') ? filename : `${filename}.pdf`);

export interface DailyPdfRow { agentId: string; agentName: string; calls: number; tamam: number; problems: number; noAnswer: number; unavailable: number; callbacks: number; newOrders: number; backlog: number; remaining: number; activeCalls: number; }
export interface DailyPdfSnapshot {
  date: string; rows: DailyPdfRow[];
  totals: { newOrders: number; uniqueCustomers: number; attemptedCalls: number; tamam: number; problems: number; noAnswer: number; unavailable: number; callbacks: number; remainingNew: number; remainingBacklog: number; remainingTotal: number; activeCalls: number };
  unassigned: { newOrders: number; backlog: number; remaining: number; activeCalls: number };
}
export interface DailyPdfBranchOptions {
  branch: string;
  closed: boolean;
  closedAt?: string | null;
  uploads?: Array<{ fileName: string; uploadedByName: string; ordersCount: number; createdAt: string }>;
}
export const printDailyFeedbackReport = (snapshot: DailyPdfSnapshot, branchOptions?: DailyPdfBranchOptions) => {
  const { date, rows, totals, unassigned } = snapshot;
  const branchTitle = branchOptions ? ` - فرع ${escapeHtml(branchOptions.branch)}` : '';
  const branchMeta = branchOptions
    ? ` | الحالة: ${branchOptions.closed ? `مقفول${branchOptions.closedAt ? ' (' + escapeHtml(new Date(branchOptions.closedAt).toLocaleString('ar-EG')) + ')' : ''}` : 'مفتوح (أرقام حالية)'}`
    : '';
  const uploadsHtml = branchOptions
    ? `<h2>الرفعات</h2><table><thead><tr><th>الملف</th><th>رفعه</th><th>عدد الأوردرات</th><th>الوقت</th></tr></thead><tbody>${
        (branchOptions.uploads || []).map((u) => `<tr><td>${escapeHtml(u.fileName)}</td><td>${escapeHtml(u.uploadedByName)}</td><td>${u.ordersCount}</td><td>${escapeHtml(new Date(u.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }))}</td></tr>`).join('') || '<tr><td colspan="4">لا توجد رفعات مسجلة</td></tr>'
      }</tbody></table>`
    : '';
  const tableRows = rows.map((row) => `<tr><td>${escapeHtml(row.agentName)}</td><td>${row.newOrders}</td><td>${row.backlog}</td><td>${row.calls}</td><td>${row.tamam}</td><td>${row.problems}</td><td>${row.noAnswer}</td><td>${row.unavailable}</td><td>${row.callbacks}</td><td>${row.remaining}</td><td>${row.activeCalls}</td></tr>`).join('');
  printDocument(`التقرير اليومي${branchTitle} - ${date}`, `<h1>التقرير اليومي لمركز خدمة العملاء${branchTitle}</h1><div class="meta">التاريخ: ${escapeHtml(date)}${branchMeta} | المكالمات = محاولات مسجلة | لم يرد وغير متاح نتيجتان نهائيتان لمحاولة اليوم</div>
    <div class="cards"><div class="card"><div class="label">طلبات جديدة اليوم</div><div class="value">${totals.newOrders}</div></div><div class="card"><div class="label">عملاء فريدون ضمن الطلبات الجديدة</div><div class="value">${totals.uniqueCustomers}</div></div><div class="card"><div class="label">محاولات الاتصال المسجلة</div><div class="value">${totals.attemptedCalls}</div></div><div class="card"><div class="label">المتبقي للاتصال فعلاً</div><div class="value">${totals.remainingTotal}</div></div><div class="card"><div class="label">متبقي من طلبات اليوم</div><div class="value">${totals.remainingNew}</div></div><div class="card"><div class="label">متبقي من أيام سابقة</div><div class="value">${totals.remainingBacklog}</div></div><div class="card"><div class="label">لم يرد</div><div class="value">${totals.noAnswer}</div></div><div class="card"><div class="label">غير متاح</div><div class="value">${totals.unavailable}</div></div></div>
    <h2>تفصيل الموظفين</h2><table><thead><tr><th>الموظف</th><th>طلبات جديدة</th><th>قديم متبقٍ</th><th>محاولات</th><th>راضي</th><th>مشكلة</th><th>لم يرد</th><th>غير متاح</th><th>معاودة اتصال</th><th>متبقي</th><th>قيد المحاولة</th></tr></thead><tbody>${tableRows || '<tr><td colspan="11">لا توجد بيانات</td></tr>'}<tr><td>غير موزع</td><td>${unassigned.newOrders}</td><td>${unassigned.backlog}</td><td colspan="6">طلبات تحتاج توزيعاً أو استكمال إسناد</td><td>${unassigned.remaining}</td><td>${unassigned.activeCalls}</td></tr></tbody></table>${uploadsHtml}<div class="warning">المتبقي يشمل الطلبات غير المتصل بها وطلبات معاودة الاتصال فقط. لا يشمل «لم يرد» أو «غير متاح». الطلبات القديمة المفتوحة معروضة منفصلة عن طلبات اليوم. عدد الطلبات والعملاء الفريدين ومحاولات الاتصال مقاييس مستقلة.</div>`, 'landscape');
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
