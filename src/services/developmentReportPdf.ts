import type { StructuredPdfReport } from './reportPdf';
import type { ActionRecord } from './developmentActions';
import { DevelopmentReport, TREND_LABEL, Trend } from './developmentReport';

const arrow: Record<Trend, string> = { better: '▼ تحسّن', worse: '▲ تراجع', same: '■ ثابت', unknown: '—' };
const pct = (v: number | null) => (v === null ? '-' : `${v}%`);
const STATUS_AR = { open: 'مفتوح', done: 'اتنفّذ', dismissed: 'مستبعد' } as const;

/** Cover page + one-page executive summary + the detailed sections, ready to print / save as PDF. */
export const buildDevelopmentPdf = (r: DevelopmentReport, saved: ActionRecord[], restaurantName = 'المطعم'): StructuredPdfReport => {
  const savedByKey = new Map(saved.map((s) => [s.key, s]));
  const { totals, resolution: res } = r;

  const sections: StructuredPdfReport['sections'] = [
    {
      title: '1) أهم 3 حاجات تتصلّح في الفترة دي',
      note: 'مرتبة بعدد الأوردرات/الشكاوى المتأثرة.',
      headers: ['#', 'المطلوب', 'التفاصيل', 'الأولوية', 'المسؤول', 'الموعد'],
      rows: r.priorities.map((a, i) => {
        const s = savedByKey.get(a.key);
        return [i + 1, a.title, a.detail, a.severity === 'high' ? 'عالية' : a.severity === 'medium' ? 'متوسطة' : 'منخفضة', s?.ownerName || '-', s?.dueDate || '-'];
      }),
    },
    {
      title: 'مقارنة الفروع بالفترة اللي قبلها',
      note: `الفترة الحالية ${r.period.from} → ${r.period.to} · السابقة ${r.period.prevFrom} → ${r.period.prevTo}.${r.period.coverageOk ? '' : ' تنبيه: بيانات الأوردرات المحمّلة لا تغطي الفترة السابقة بالكامل، فالمقارنة تقريبية.'}`,
      headers: ['الفرع', 'الأوردرات', 'أوردرات فيها شكوى', 'المعدل', 'المعدل السابق', 'الاتجاه', 'أكتر نوع شكوى'],
      rows: r.branches.map((b) => [b.branch, b.orders, b.complaintOrders, pct(b.rate), pct(b.prevRate), arrow[b.trend], b.top ? `${b.top.label} (${b.top.share}% من شكاواه)` : '-']),
    },
    {
      title: 'التغيّر في كل نوع مشكلة',
      headers: ['المصدر', 'نوع المشكلة', 'الحالية', 'السابقة', 'التغيّر', 'الاتجاه'],
      rows: r.typeTrends.slice(0, 15).map((t) => [t.source === 'restaurant' ? 'فرع' : 'كول سنتر', t.label, t.cur, t.prev, t.change === null ? (t.cur ? 'جديد' : '-') : `${t.change > 0 ? '+' : ''}${t.change}%`, arrow[t.trend]]),
    },
    {
      title: '2) جودة الفروع — الشكاوى حسب النوع',
      note: r.best && r.worst ? `أفضل فرع: ${r.best.branch} (${pct(r.best.rate)}) · أسوأ فرع: ${r.worst.branch} (${pct(r.worst.rate)}) — معدل الشكاوى = أوردرات فيها شكوى ÷ كل الأوردرات.` : 'معدل الشكاوى = أوردرات فيها شكوى ÷ كل الأوردرات.',
      headers: ['الفرع', 'النوع', 'أوردرات', '% من أوردرات الفرع', '% من شكاواه', 'الفترة السابقة'],
      rows: r.branches.flatMap((b) => b.categories.map((c) => [b.branch, c.label, c.orders, pct(c.rate), `${c.share}%`, c.prevOrders])),
    },
    {
      title: 'الأصناف المتكررة في الأوردرات المشتكى منها',
      note: 'الصنف المشتكى منه مش متسجّل، فبنقارن وجوده في الأوردر المشتكى بعدد مرات بيعه. «مشكلة حقيقية» = نسبته أعلى بوضوح من المتوسط، «مبيعات عالية» = بيتكرر لأنه بيتباع كتير بس.',
      headers: ['الصنف', 'مرات البيع', 'أوردرات مشتكى منها', 'النسبة', 'التقييم'],
      rows: r.items.map((i) => [i.name, i.sold, i.complaintOrders, `${i.rate}%`, i.verdict === 'real' ? 'مشكلة حقيقية' : i.verdict === 'volume' ? 'مبيعات عالية بس' : 'تحت المراقبة']),
    },
    {
      title: 'أيام وساعات الذروة (تأخير / أكل بارد)',
      headers: ['اليوم / الساعة', 'الأوردرات', 'أوردرات فيها تأخير أو برودة', 'المعدل', 'ذروة؟'],
      rows: [...r.weekdays.filter((d) => d.orders), ...r.hours].map((s) => [s.label, s.orders, s.issues, pct(s.rate), s.peak ? 'نعم' : '']),
    },
    {
      title: '3) جودة الكول سنتر — أنواع الأخطاء',
      headers: ['نوع الخطأ', 'الحالية', 'السابقة', 'التغيّر', 'الاتجاه'],
      rows: r.callCenter.types.map((t) => [t.label, t.cur, t.prev, t.change === null ? (t.cur ? 'جديد' : '-') : `${t.change > 0 ? '+' : ''}${t.change}%`, arrow[t.trend]]),
    },
    {
      title: 'الموظفين الأكتر تسجيلاً غلط (حسب اسم من أخد الأوردر)',
      note: r.callCenter.unlinked ? `${r.callCenter.unlinked} خطأ مفيش أوردر مرتبط بيه أو اسم موظف، فمش داخل هنا.` : undefined,
      headers: ['الموظف', 'أوردرات غلط', 'أوردراته في الفترة', 'النسبة', 'أكتر خطأ'],
      rows: r.callCenter.takers.slice(0, 10).map((t) => [t.name, t.errors, t.orders, pct(t.rate), t.topType]),
    },
    {
      title: '4) سرعة الحل والتكلفة',
      headers: ['المؤشر', 'القيمة'],
      rows: [
        ['شكاوى الفترة', res.tickets], ['اتحلّت', res.resolved], ['لسه مفتوحة', res.open],
        ['متوسط وقت الحل (ساعة)', res.avgHours ?? '-'], ['الوسيط (ساعة)', res.medianHours ?? '-'],
        [`مفتوحة عدّت المهلة`, res.overSla.length], ['تعويضات معلّقة', res.compPending], ['تعويضات منفّذة', res.compDone],
        ['أكتر تعويض بيتكرر', res.topCompensation[0] ? `${res.topCompensation[0].label} (${res.topCompensation[0].count})` : '-'],
      ],
    },
    {
      title: 'الشكاوى المفتوحة المتأخرة',
      headers: ['العميل', 'الهاتف', 'الفرع', 'نوع المشكلة', 'بقالها (ساعة)'],
      rows: res.overSla.map((t) => [t.customer, t.phone, t.branch, t.type, t.ageHours]),
    },
    {
      title: 'عملاء اشتكوا أكتر من مرة (أولى بالمتابعة)',
      headers: ['العميل', 'الهاتف', 'عدد الشكاوى', 'الفروع'],
      rows: res.repeatCustomers.map((c) => [c.name, c.phone, c.tickets, c.branches.join('، ')]),
    },
    {
      title: '5) صوت العميل',
      note: `متوسط تقييم الأوردرات: ${r.voice.avgRating ?? '-'} من 5 (${r.voice.rated} أوردر). التقييم والملاحظات بيسجّلها الموظف أثناء المكالمة، مش رأي مباشر من العميل.`,
      headers: ['النوع', 'العميل', 'الفرع', 'التقييم', 'الملاحظة'],
      rows: [...r.voice.best.map((v) => ['إيجابي', v.customer, v.branch, v.rating ?? '-', v.text]), ...r.voice.worst.map((v) => ['سلبي', v.customer, v.branch, v.rating ?? '-', v.text])],
    },
    {
      title: '6) قائمة الإجراءات المقترحة',
      headers: ['الأولوية', 'الإجراء', 'المسؤول', 'الموعد', 'الحالة'],
      rows: r.actions.map((a) => {
        const s = savedByKey.get(a.key);
        return [a.severity === 'high' ? 'عالية' : a.severity === 'medium' ? 'متوسطة' : 'منخفضة', a.title, s?.ownerName || '-', s?.dueDate || '-', s ? STATUS_AR[s.status] : 'جديد'];
      }),
    },
  ];

  return {
    title: 'تقرير التطوير',
    subtitle: `${restaurantName} · ${r.period.from} → ${r.period.to} (${r.period.days} يوم) · تاريخ الإنشاء ${new Date().toLocaleString('ar-EG')}`,
    metrics: [
      { label: 'أوردرات الفترة', value: totals.orders },
      { label: 'معدل الشكاوى', value: pct(totals.rate) },
      { label: 'مقارنة بالسابقة', value: `${TREND_LABEL[totals.trend]}${totals.prevRate !== null ? ` (كان ${totals.prevRate}%)` : ''}` },
      { label: 'مفتوحة عدّت المهلة', value: res.overSla.length },
      { label: 'تعويضات معلّقة', value: res.compPending },
      { label: 'عملاء اشتكوا أكتر من مرة', value: res.repeatCustomers.length },
      { label: 'أفضل فرع', value: r.best ? `${r.best.branch} (${pct(r.best.rate)})` : '-' },
      { label: 'أسوأ فرع', value: r.worst ? `${r.worst.branch} (${pct(r.worst.rate)})` : '-' },
    ],
    sections,
    orientation: 'landscape',
    breakAfterSection: 1,
    cover: { heading: 'تقرير التطوير', lines: [restaurantName, `الفترة: ${r.period.from} → ${r.period.to}`, `قورنت بالفترة: ${r.period.prevFrom} → ${r.period.prevTo}`, `تاريخ الإنشاء: ${new Date().toLocaleDateString('ar-EG')}`] },
  };
};
