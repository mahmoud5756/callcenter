import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { CustomerCall, Order, Problem, User } from '../../types';
import {
  ActionItem, DEFAULT_THRESHOLDS, DevelopmentReport as Report, SlotStat, THRESHOLD_LABEL, TREND_LABEL, Thresholds, Trend, buildDevelopmentReport, reportToText, ymd,
} from '../../services/developmentReport';
import {
  ActionRecord, ActionStatus, StorageMode, loadActions, loadThresholds, saveAction, saveThresholds,
} from '../../services/developmentActions';
import { buildDevelopmentPdf } from '../../services/developmentReportPdf';
import { printStructuredReport } from '../../services/reportPdf';
import { DownloadIcon, SettingsIcon } from '../icons/SvgIcons';

interface Props { orders: Order[]; problems: Problem[]; calls: CustomerCall[]; users: User[]; currentUserName: string }

const SEVERITY: Record<ActionItem['severity'], { label: string; cls: string }> = {
  high: { label: 'عالية', cls: 'bg-red-100 text-red-800' },
  medium: { label: 'متوسطة', cls: 'bg-amber-100 text-amber-800' },
  low: { label: 'منخفضة', cls: 'bg-slate-100 text-slate-700' },
};

const TrendBadge: React.FC<{ trend: Trend; text?: string }> = ({ trend, text }) => {
  const cls = trend === 'better' ? 'bg-emerald-100 text-emerald-800' : trend === 'worse' ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-600';
  const icon = trend === 'better' ? '▼' : trend === 'worse' ? '▲' : trend === 'same' ? '■' : '';
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-bold whitespace-nowrap ${cls}`}>{icon} {text || TREND_LABEL[trend]}</span>;
};

const Section: React.FC<{ id: string; n: number; title: string; hint?: string; children: React.ReactNode }> = ({ id, n, title, hint, children }) => (
  <section id={id} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4 scroll-mt-4">
    <div>
      <h3 className="font-black text-slate-900 text-base"><span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-red-600 text-white text-xs ml-2">{n}</span>{title}</h3>
      {hint && <p className="text-[11px] text-slate-500 mt-1">{hint}</p>}
    </div>
    {children}
  </section>
);

const Table: React.FC<{ head: string[]; rows: React.ReactNode[][]; empty?: string; min?: string }> = ({ head, rows, empty = 'لا توجد بيانات', min = 'min-w-[520px]' }) => (
  <div className="overflow-x-auto">
    <table className={`w-full text-right text-xs ${min}`}>
      <thead><tr className="text-slate-500 border-b border-slate-100">{head.map((h) => <th key={h} className="p-2 font-bold whitespace-nowrap">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-slate-50 align-top">{r.map((c, j) => <td key={j} className="p-2">{c}</td>)}</tr>)}</tbody>
    </table>
    {rows.length === 0 && <div className="p-5 text-center text-slate-400 text-xs">{empty}</div>}
  </div>
);

const Kpi: React.FC<{ label: string; value: React.ReactNode; sub?: React.ReactNode }> = ({ label, value, sub }) => (
  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
    <div className="text-[11px] text-slate-500 font-bold">{label}</div>
    <div className="text-xl font-black mt-0.5">{value}</div>
    {sub && <div className="mt-1">{sub}</div>}
  </div>
);

const SlotBars: React.FC<{ slots: SlotStat[] }> = ({ slots }) => {
  const max = Math.max(1, ...slots.map((s) => s.rate || 0));
  return (
    <div className="space-y-1">
      {slots.map((s) => (
        <div key={s.label} className="flex items-center gap-2 text-[11px]">
          <div className="w-16 shrink-0 font-bold text-slate-700">{s.label}</div>
          <div className="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full rounded-full ${s.peak ? 'bg-red-500' : 'bg-slate-400'}`} style={{ width: `${Math.max(2, ((s.rate || 0) / max) * 100)}%` }} /></div>
          <div className="w-28 shrink-0 text-slate-500" dir="ltr">{s.rate ?? 0}% · {s.issues}/{s.orders}{s.peak ? ' 🔥' : ''}</div>
        </div>
      ))}
    </div>
  );
};

const todayStr = () => ymd(new Date());

const ActionRow: React.FC<{
  action: { key: string; title: string; detail?: string; severity?: ActionItem['severity']; branch?: string };
  record?: ActionRecord; triggered: boolean; owners: string[];
  onSave: (r: ActionRecord) => void; currentUserName: string;
}> = ({ action, record, triggered, owners, onSave, currentUserName }) => {
  const [owner, setOwner] = useState(record?.ownerName || '');
  const [due, setDue] = useState(record?.dueDate || '');
  useEffect(() => { setOwner(record?.ownerName || ''); setDue(record?.dueDate || ''); }, [record?.ownerName, record?.dueDate]);

  const commit = (patch: Partial<ActionRecord>) => {
    const next: ActionRecord = {
      key: action.key, title: action.title, branch: action.branch, ownerName: owner, dueDate: due, status: record?.status || 'open',
      note: record?.note || '', firstSeenOn: record?.firstSeenOn || todayStr(), doneAt: record?.doneAt, updatedBy: currentUserName, ...patch,
    };
    if (patch.status === 'done') next.doneAt = new Date().toISOString();
    onSave(next);
  };

  const overdue = record?.status === 'open' && !!record.dueDate && record.dueDate < todayStr();
  let state: React.ReactNode = null;
  if (record?.status === 'done') state = triggered
    ? <span className="text-amber-700 font-bold">⚠ اتنفّذ، لكن المؤشر لسه فوق الحد — اتأكد إن الإجراء كان كفاية</span>
    : <span className="text-emerald-700 font-bold">✓ اتنفّذ والمؤشر رجع تحت الحد</span>;
  else if (record?.status === 'open' && !triggered) state = <span className="text-emerald-700 font-bold">المؤشر رجع تحت الحد — ممكن تقفل الإجراء</span>;
  else if (overdue) state = <span className="text-red-700 font-bold">⏰ عدّى الموعد ولسه متنفّذش</span>;

  return (
    <div className={`rounded-xl border p-3 space-y-2 ${record?.status === 'done' ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200'}`}>
      <div className="flex flex-wrap items-start gap-2">
        {action.severity && <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${SEVERITY[action.severity].cls}`}>{SEVERITY[action.severity].label}</span>}
        <div className="flex-1 min-w-[220px]">
          <div className="text-sm font-bold text-slate-900">{action.title}</div>
          {action.detail && <div className="text-[11px] text-slate-500 mt-0.5">{action.detail}</div>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <input list="dev-owners" value={owner} onChange={(e) => setOwner(e.target.value)} onBlur={() => owner !== (record?.ownerName || '') && commit({ ownerName: owner })} placeholder="المسؤول" className="border border-slate-200 rounded-lg px-2 py-1.5 w-36" />
        <input type="date" value={due} onChange={(e) => { setDue(e.target.value); commit({ dueDate: e.target.value }); }} className="border border-slate-200 rounded-lg px-2 py-1.5" />
        <select value={record?.status || 'open'} onChange={(e) => commit({ status: e.target.value as ActionStatus })} className="border border-slate-200 rounded-lg px-2 py-1.5 bg-white font-bold">
          <option value="open">مفتوح</option><option value="done">اتنفّذ</option><option value="dismissed">مستبعد</option>
        </select>
        {state && <span className="text-[11px]">{state}</span>}
      </div>
    </div>
  );
};

export const DevelopmentReport: React.FC<Props> = ({ orders, problems, calls, users, currentUserName }) => {
  const [days, setDays] = useState(7);
  const [thresholds, setThresholds] = useState<Thresholds>(() => loadThresholds());
  const [showThresholds, setShowThresholds] = useState(false);
  const [saved, setSaved] = useState<ActionRecord[]>([]);
  const [mode, setMode] = useState<StorageMode>('local');
  const [copied, setCopied] = useState(false);

  useEffect(() => { loadActions().then((r) => { setSaved(r.items); setMode(r.mode); }); }, []);

  const report: Report = useMemo(() => buildDevelopmentReport({ orders, problems, calls, days, thresholds }), [orders, problems, calls, days, thresholds]);
  const owners = useMemo(() => users.filter((u) => u.isActive).map((u) => u.name), [users]);
  const savedByKey = useMemo(() => new Map(saved.map((s) => [s.key, s])), [saved]);
  const triggeredKeys = useMemo(() => new Set(report.actions.map((a) => a.key)), [report]);

  const onSave = useCallback(async (record: ActionRecord) => {
    setSaved((prev) => [...prev.filter((p) => p.key !== record.key), record]);
    const res = await saveAction(record, mode);
    if (res.mode !== mode) setMode(res.mode);
  }, [mode]);

  const updateThreshold = (key: keyof Thresholds, value: number) => {
    const next = { ...thresholds, [key]: Number.isFinite(value) ? value : DEFAULT_THRESHOLDS[key] };
    setThresholds(next); saveThresholds(next);
  };

  const past = saved.filter((s) => !triggeredKeys.has(s.key) && s.status !== 'dismissed');
  const { totals, resolution: res, callCenter: cc } = report;
  const noData = totals.orders === 0 && problems.length === 0;

  const printPdf = () => printStructuredReport(buildDevelopmentPdf(report, saved));
  const copySummary = async () => { try { await navigator.clipboard.writeText(reportToText(report)); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* ignore */ } };

  return (
    <div className="space-y-4">
      <datalist id="dev-owners">{owners.map((o) => <option key={o} value={o} />)}</datalist>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-black text-lg text-slate-900">تقرير التطوير</h2>
            <p className="text-xs text-slate-500 mt-0.5">مش بس اللي حصل — إيه اللي تعمله. من {report.period.from} إلى {report.period.to}، ومقارن بـ {report.period.prevFrom} → {report.period.prevTo}.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold bg-white">
              <option value={7}>آخر 7 أيام</option><option value={14}>آخر 14 يوم</option><option value={21}>آخر 21 يوم</option><option value={30}>آخر 30 يوم</option>
            </select>
            <button type="button" onClick={() => setShowThresholds((v) => !v)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"><SettingsIcon size={14} />حدود التنبيه</button>
            <button type="button" onClick={copySummary} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">{copied ? 'اتنسخ ✓' : 'نسخ الملخص'}</button>
            <button type="button" onClick={printPdf} className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"><DownloadIcon size={14} />PDF للمدراء</button>
          </div>
        </div>

        {!report.period.coverageOk && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs p-3">
            الأوردرات المحمّلة في النظام بتبدأ من {report.period.earliestOrder || '—'} (آخر 45 يوم بس)، فمفيش بيانات كاملة للفترة السابقة. المقارنة هنا تقريبية. جرّب فترة أقصر.
          </div>
        )}
        {mode === 'local' && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 text-slate-600 text-[11px] p-3">
            المسؤول والموعد وحالة الإجراءات محفوظين على الجهاز ده بس. علشان يظهروا لكل المدراء شغّل ملف <span dir="ltr" className="font-mono">db/development_actions.sql</span> في Supabase مرة واحدة.
          </div>
        )}

        {showThresholds && (
          <div className="rounded-xl border border-slate-200 p-3 grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {(Object.keys(DEFAULT_THRESHOLDS) as (keyof Thresholds)[]).map((k) => (
              <label key={k} className="text-[11px] font-bold text-slate-600 space-y-1 block">
                <span>{THRESHOLD_LABEL[k]}</span>
                <input type="number" min={0} step="any" value={thresholds[k]} onChange={(e) => updateThreshold(k, parseFloat(e.target.value))} className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-normal" />
              </label>
            ))}
            <div className="sm:col-span-2 lg:col-span-3"><button type="button" onClick={() => { setThresholds(DEFAULT_THRESHOLDS); saveThresholds(DEFAULT_THRESHOLDS); }} className="text-[11px] font-bold text-red-700">رجوع للقيم الافتراضية</button> <span className="text-[11px] text-slate-400">· الحدود بتتحفظ على الجهاز ده.</span></div>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5 pt-1">
          {[['dev-1', '1 ملخص الإدارة'], ['dev-2', '2 جودة الفروع'], ['dev-3', '3 الكول سنتر'], ['dev-4', '4 سرعة الحل والتكلفة'], ['dev-5', '5 صوت العميل'], ['dev-6', '6 الإجراءات']].map(([id, label]) => (
            <a key={id} href={`#${id}`} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }); }} className="rounded-full bg-slate-100 hover:bg-slate-200 px-3 py-1 text-[11px] font-bold text-slate-700">{label}</a>
          ))}
        </div>
      </div>

      {noData && <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-400 text-sm">لا توجد بيانات كفاية لبناء التقرير.</div>}

      {!noData && (<>
        {/* 1 */}
        <Section id="dev-1" n={1} title="ملخص الإدارة" hint="أهم ما يتصلّح في الفترة دي، مرتبًا بعدد الأوردرات والشكاوى المتأثرة.">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Kpi label="أوردرات الفترة" value={totals.orders} sub={<span className="text-[11px] text-slate-500">السابقة: {totals.prevOrders}</span>} />
            <Kpi label="معدل الشكاوى" value={totals.rate === null ? '-' : `${totals.rate}%`} sub={<TrendBadge trend={totals.trend} text={totals.prevRate !== null ? `${TREND_LABEL[totals.trend]} (كان ${totals.prevRate}%)` : undefined} />} />
            <Kpi label="شكاوى الفترة" value={totals.tickets} sub={<span className="text-[11px] text-slate-500">السابقة: {totals.prevTickets}</span>} />
            <Kpi label="مفتوحة عدّت المهلة" value={<span className={res.overSla.length ? 'text-red-700' : 'text-emerald-700'}>{res.overSla.length}</span>} />
          </div>

          <div className="space-y-2">
            <div className="text-xs font-black text-slate-700">أهم 3 حاجات تتصلّح</div>
            {report.priorities.length === 0 && <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs p-3">مفيش حاجة عدّت حدود التنبيه الحالية في الفترة دي. 👏</div>}
            {report.priorities.map((a, i) => (
              <div key={a.key} className="flex gap-3 rounded-xl border border-slate-200 p-3">
                <div className="w-7 h-7 shrink-0 rounded-full bg-slate-900 text-white text-xs font-black flex items-center justify-center">{i + 1}</div>
                <div><div className="text-sm font-bold">{a.title}</div><div className="text-[11px] text-slate-500 mt-0.5">{a.detail}</div></div>
              </div>
            ))}
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <div>
              <div className="text-xs font-black text-slate-700 mb-2">مقارنة الفروع بالفترة اللي قبلها</div>
              <Table head={['الفرع', 'المعدل', 'السابق', 'الاتجاه']} rows={report.branches.map((b) => [<b key="n">{b.branch}</b>, b.rate === null ? '-' : `${b.rate}%`, b.prevRate === null ? '-' : `${b.prevRate}%`, <TrendBadge key="t" trend={b.trend} />])} min="min-w-[320px]" />
            </div>
            <div>
              <div className="text-xs font-black text-slate-700 mb-2">التغيّر في كل نوع مشكلة</div>
              <Table head={['النوع', 'الآن', 'قبل', 'التغيّر']} rows={report.typeTrends.slice(0, 10).map((t) => [<span key="l"><span className={`text-[10px] font-bold rounded px-1 ml-1 ${t.source === 'restaurant' ? 'bg-orange-100 text-orange-800' : 'bg-red-100 text-red-800'}`}>{t.source === 'restaurant' ? 'فرع' : 'كول'}</span>{t.label}</span>, t.cur, t.prev, <TrendBadge key="t" trend={t.trend} text={t.change === null ? (t.cur ? 'جديد' : '—') : `${t.change > 0 ? '+' : ''}${t.change}%`} />])} min="min-w-[320px]" />
            </div>
          </div>
        </Section>

        {/* 2 */}
        <Section id="dev-2" n={2} title="جودة الفروع (اللي على الفرع فعلاً)" hint="معدل الشكاوى = الأوردرات اللي فيها شكوى من الفرع ÷ كل أوردرات الفرع. شكاوى الكول سنتر مش محسوبة هنا.">
          {report.best && report.worst && (
            <div className="grid sm:grid-cols-2 gap-2">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs"><div className="font-bold text-emerald-800">أفضل فرع</div><div className="text-lg font-black">{report.best.branch} <span className="text-sm">{report.best.rate}%</span></div></div>
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs"><div className="font-bold text-red-800">أسوأ فرع</div><div className="text-lg font-black">{report.worst.branch} <span className="text-sm">{report.worst.rate}%</span></div></div>
            </div>
          )}
          <Table head={['الفرع', 'الأوردرات', 'أوردرات فيها شكوى', 'لكل 100 أوردر', 'أنواع الشكاوى (من أوردرات الفرع)']} rows={report.branches.map((b) => [
            <b key="n">{b.branch}</b>, b.orders, b.complaintOrders, b.rate === null ? '-' : b.rate,
            <div key="c" className="flex flex-wrap gap-1">{b.categories.filter((c) => c.orders > 0).map((c) => <span key={c.id} className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${c.rate !== null && c.rate >= thresholds.categoryRate ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-700'}`}>{c.label}: {c.orders} ({c.share}%)</span>)}</div>,
          ])} min="min-w-[640px]" />

          <div>
            <div className="text-xs font-black text-slate-700 mb-1">أصناف المنيو في الأوردرات المشتكى منها <span className="font-normal text-slate-400">({report.itemsLinked} أوردر مشتكى منه اتربط بأصنافه)</span></div>
            <p className="text-[11px] text-slate-500 mb-2">الشكوى مش بتتسجّل على صنف بعينه، فبنقارن وجود الصنف في الأوردر المشتكى بعدد مرات بيعه. «مشكلة حقيقية» = نسبته أعلى بوضوح من المتوسط. «مبيعات عالية» = بيتكرر لأنه بيتباع كتير.</p>
            <Table head={['الصنف', 'مرات البيع', 'أوردرات مشتكى منها', 'النسبة', 'التقييم']} rows={report.items.map((i) => [<b key="n">{i.name}</b>, i.sold, i.complaintOrders, `${i.rate}%`,
              <span key="v" className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${i.verdict === 'real' ? 'bg-red-100 text-red-800' : i.verdict === 'volume' ? 'bg-slate-100 text-slate-700' : 'bg-amber-100 text-amber-800'}`}>{i.verdict === 'real' ? 'مشكلة حقيقية' : i.verdict === 'volume' ? 'مبيعات عالية بس' : 'تحت المراقبة'}</span>])} empty="مفيش أصناف اتكررت في أوردرات مشتكى منها" />
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <div><div className="text-xs font-black text-slate-700 mb-2">أيام الأسبوع (تأخير / أكل بارد) <span className="font-normal text-slate-400">المعدل العام {report.peakOverallRate ?? 0}%</span></div><SlotBars slots={report.weekdays.filter((d) => d.orders > 0)} /></div>
            <div><div className="text-xs font-black text-slate-700 mb-2">ساعات اليوم</div><SlotBars slots={report.hours} /></div>
          </div>
          <p className="text-[11px] text-slate-500">🔥 = ذروة: المعدل أعلى من {thresholds.peakRatio}× المعدل العام (مع {thresholds.peakMinOrders}+ أوردر). ده بيشاور على ضغط تشغيل مش مشكلة في الأكل نفسه.</p>
        </Section>

        {/* 3 */}
        <Section id="dev-3" n={3} title="جودة الكول سنتر (اللي على الكول سنتر)" hint={`${cc.total} خطأ في الفترة (السابقة: ${cc.prevTotal}). مفيش نوع مستقل لـ«ماطلبتش» حالياً، فبيظهر تحت أنواع الأخطاء المسجّلة.`}>
          <div className="grid lg:grid-cols-2 gap-4">
            <div>
              <div className="text-xs font-black text-slate-700 mb-2">أنواع الأخطاء</div>
              <Table head={['النوع', 'الآن', 'قبل', 'التغيّر']} rows={cc.types.map((t) => [t.label, t.cur, t.prev, <TrendBadge key="t" trend={t.trend} text={t.change === null ? (t.cur ? 'جديد' : '—') : `${t.change > 0 ? '+' : ''}${t.change}%`} />])} min="min-w-[320px]" />
            </div>
            <div>
              <div className="text-xs font-black text-slate-700 mb-2">أكتر موظف أخد الأوردر وسجّل غلط</div>
              <Table head={['الموظف', 'أوردرات غلط', 'من أوردراته', 'النسبة', 'أكتر خطأ']} rows={cc.takers.slice(0, 8).map((t) => [<b key="n">{t.name}</b>, t.errors, t.orders, t.rate === null ? '-' : `${t.rate}%`, t.topType])} min="min-w-[380px]" empty="مفيش أخطاء مربوطة باسم موظف" />
              {cc.unlinked > 0 && <p className="text-[11px] text-slate-500 mt-1">{cc.unlinked} خطأ مش مربوط بأوردر فيه اسم موظف، فمش داخل في الترتيب.</p>}
            </div>
          </div>
        </Section>

        {/* 4 */}
        <Section id="dev-4" n={4} title="سرعة الحل والتكلفة">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Kpi label="متوسط وقت الحل" value={res.avgHours === null ? '-' : `${res.avgHours} س`} sub={<span className="text-[11px] text-slate-500">الوسيط: {res.medianHours ?? '-'} س</span>} />
            <Kpi label="اتحلّت / مفتوحة" value={`${res.resolved} / ${res.open}`} />
            <Kpi label="تعويضات معلّقة" value={<span className={res.compPending ? 'text-amber-700' : ''}>{res.compPending}</span>} sub={<span className="text-[11px] text-slate-500">منفّذة: {res.compDone}</span>} />
            <Kpi label="أكتر تعويض بيتكرر" value={<span className="text-sm">{res.topCompensation[0]?.label || '-'}</span>} sub={res.topCompensation[0] && <span className="text-[11px] text-slate-500">{res.topCompensation[0].count} مرة</span>} />
          </div>
          <p className="text-[11px] text-slate-500">قيمة التعويض بالجنيه مش متسجّلة في النظام، فالتكلفة هنا بالعدد والنوع بس.</p>
          <div>
            <div className="text-xs font-black text-slate-700 mb-2">مفتوحة وعدّت {thresholds.slaHours} ساعة ({res.overSla.length})</div>
            <Table head={['العميل', 'الهاتف', 'الفرع', 'المشكلة', 'بقالها']} rows={res.overSla.map((t) => [<b key="n">{t.customer}</b>, <span key="p" dir="ltr" className="font-mono">{t.phone}</span>, t.branch, t.type, <span key="a" className="font-bold text-red-700">{t.ageHours >= 48 ? `${Math.floor(t.ageHours / 24)} يوم` : `${t.ageHours} س`}</span>])} empty="مفيش شكاوى متأخرة 👏" />
          </div>
          <div>
            <div className="text-xs font-black text-slate-700 mb-2">عملاء اشتكوا أكتر من مرة — أولى بالمتابعة ({res.repeatCustomers.length})</div>
            <Table head={['العميل', 'الهاتف', 'عدد الشكاوى', 'الفروع']} rows={res.repeatCustomers.map((c) => [<b key="n">{c.name}</b>, <span key="p" dir="ltr" className="font-mono">{c.phone}</span>, c.tickets, c.branches.join('، ')])} empty="مفيش عملاء متكررين في الفترة دي" min="min-w-[400px]" />
          </div>
        </Section>

        {/* 5 */}
        <Section id="dev-5" n={5} title="صوت العميل" hint="التقييم والملاحظات دي بيسجّلها الموظف في المكالمة. لما نخلّص المكالمة الواردة بالفيد باك هتبقى رأي مباشر من العميل (مدح واقتراحات).">
          <div className="grid sm:grid-cols-3 gap-2">
            <Kpi label="متوسط تقييم الأوردرات" value={report.voice.avgRating === null ? '-' : `${report.voice.avgRating} / 5`} sub={<span className="text-[11px] text-slate-500">{report.voice.rated} أوردر متقيَّم</span>} />
          </div>
          <div className="grid lg:grid-cols-2 gap-4">
            {([['أحسن تعليقات', report.voice.best, 'border-emerald-200 bg-emerald-50/40'], ['أسوأ تعليقات', report.voice.worst, 'border-red-200 bg-red-50/40']] as const).map(([title, list, cls]) => (
              <div key={title} className="space-y-2">
                <div className="text-xs font-black text-slate-700">{title}</div>
                {list.map((v, i) => <div key={i} className={`rounded-xl border p-2.5 text-xs ${cls}`}><div className="whitespace-pre-wrap">{v.text}</div><div className="text-[11px] text-slate-500 mt-1">{v.customer} · فرع {v.branch}{v.rating ? ` · ${v.rating}/5` : ''} · {v.agent}</div></div>)}
                {list.length === 0 && <div className="text-xs text-slate-400">مفيش تعليقات مسجّلة في الفترة دي</div>}
              </div>
            ))}
          </div>
        </Section>

        {/* 6 */}
        <Section id="dev-6" n={6} title="قائمة الإجراءات المقترحة" hint="كل نقطة طالعة من قاعدة بحدّ تنبيه إنت اللي بتحدده (من «حدود التنبيه»). حدّد مسؤول وموعد، وفي التقارير الجاية هيظهر اتنفّذ ولا لأ.">
          {report.actions.length === 0 && <div className="rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs p-3">مفيش إجراءات جديدة مقترحة بالحدود الحالية.</div>}
          {report.actions.map((a) => <ActionRow key={a.key} action={a} record={savedByKey.get(a.key)} triggered owners={owners} onSave={onSave} currentUserName={currentUserName} />)}

          {past.length > 0 && (
            <div className="space-y-2 pt-2">
              <div className="text-xs font-black text-slate-700">إجراءات من تقارير سابقة (مش ظاهرة في الفترة دي)</div>
              {past.map((s) => <ActionRow key={s.key} action={{ key: s.key, title: s.title, branch: s.branch }} record={s} triggered={false} owners={owners} onSave={onSave} currentUserName={currentUserName} />)}
            </div>
          )}
        </Section>
      </>)}
    </div>
  );
};
