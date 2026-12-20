import React, { useEffect, useState } from 'react';
import type { ProblemSource } from '../../types';
import { PlusIcon, TrashIcon } from '../icons/SvgIcons';
import {
  ProblemCatalog,
  ProblemOption,
  defaultProblemCatalog,
  saveProblemCatalog,
  useProblemCatalog,
} from '../../services/problemCatalog';
import { alertDialog, confirmDialog } from '../../services/dialogs';

const GROUPS: { source: ProblemSource; title: string; hint: string }[] = [
  { source: 'call_center', title: 'خطأ الكول سنتر', hint: 'أخطاء بتحصل وقت تسجيل الأوردر أو التواصل' },
  { source: 'restaurant', title: 'مشكلة المطعم / التحضير', hint: 'مشاكل في الأكل أو التجهيز أو التوصيل' },
];

/** Admin only: what complaint types the customer-service team can pick. */
export const ProblemTypesManager: React.FC = () => {
  const saved = useProblemCatalog();
  const [draft, setDraft] = useState<ProblemCatalog>(saved);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => { if (!dirty) setDraft(saved); }, [saved, dirty]);

  const change = (source: ProblemSource, fn: (list: ProblemOption[]) => ProblemOption[]) => {
    setDraft((d) => ({ ...d, [source]: fn(d[source]) }));
    setDirty(true);
  };
  const update = (source: ProblemSource, id: string, patch: Partial<ProblemOption>) =>
    change(source, (l) => l.map((o) => (o.id === id ? { ...o, ...patch } : o)));
  const move = (source: ProblemSource, index: number, dir: -1 | 1) =>
    change(source, (l) => {
      const j = index + dir;
      if (j < 0 || j >= l.length) return l;
      const copy = [...l];
      [copy[index], copy[j]] = [copy[j], copy[index]];
      return copy;
    });
  const add = (source: ProblemSource) =>
    change(source, (l) => [...l, { id: `custom_${Date.now().toString(36)}`, label: '', active: true }]);
  const remove = (source: ProblemSource, id: string) => change(source, (l) => l.filter((o) => o.id !== id));

  const resetAll = async () => {
    if (!(await confirmDialog('إرجاع كل أنواع الشكاوى للوضع الأصلي؟ الأنواع اللي أضفتها هتتشال من الاختيار (التذاكر القديمة بتفضل زي ما هي).'))) return;
    setDraft(defaultProblemCatalog());
    setDirty(true);
  };

  const save = async () => {
    const cleaned: ProblemCatalog = {
      call_center: draft.call_center.filter((o) => o.label.trim()).map((o) => ({ ...o, label: o.label.trim() })),
      restaurant: draft.restaurant.filter((o) => o.label.trim()).map((o) => ({ ...o, label: o.label.trim() })),
    };
    if (!cleaned.call_center.some((o) => o.active) && !cleaned.restaurant.some((o) => o.active)) {
      setMsg({ ok: false, text: 'لازم يفضل نوع شكوى واحد مفعّل على الأقل.' });
      return;
    }
    setSaving(true);
    setMsg(null);
    const r = await saveProblemCatalog(cleaned);
    setSaving(false);
    if (r.shared) {
      setDirty(false);
      setMsg({ ok: true, text: 'تم الحفظ، وهيظهر لكل الموظفين.' });
    } else {
      setMsg({ ok: false, text: r.error || 'تعذر الحفظ' });
      void alertDialog(`${r.error || 'تعذر الحفظ'}\nشغّل db/cs_permissions.sql و db/problem_types.sql في Supabase ثم أعد المحاولة.`, { title: 'لم يتم الحفظ', tone: 'error' });
    }
  };

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h3 className="font-bold text-base text-slate-900">أنواع الشكاوى اللي بتظهر لخدمة العملاء</h3>
          <p className="text-xs text-slate-500 mt-1 leading-6">
            عدّل اسم أي نوع، أخفيه، أو ضيف نوع جديد، والترتيب هنا هو نفس ترتيب ظهورها للموظف. اخفاء نوع مش بيمسحه من التذاكر القديمة ولا من التقارير.
          </p>
        </div>
        <button type="button" onClick={resetAll} className="text-xs font-bold text-slate-500 hover:text-red-600">
          رجوع للأنواع الأصلية
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {GROUPS.map((g) => (
          <div key={g.source} className="rounded-2xl border border-slate-200 overflow-hidden">
            <div className="bg-slate-50 px-4 py-3 border-b border-slate-200">
              <div className="text-sm font-bold text-slate-900">{g.title}</div>
              <div className="text-3xs text-slate-500">{g.hint}</div>
            </div>
            <ul className="divide-y divide-slate-100">
              {draft[g.source].map((o, i) => {
                const custom = o.id.startsWith('custom_');
                return (
                  <li key={o.id} className={`flex items-center gap-2 px-3 py-2 ${o.active ? '' : 'bg-slate-50/70'}`}>
                    <div className="flex flex-col shrink-0">
                      <button type="button" aria-label="أعلى" onClick={() => move(g.source, i, -1)} className="text-slate-400 hover:text-slate-800 leading-none text-xs">▲</button>
                      <button type="button" aria-label="أسفل" onClick={() => move(g.source, i, 1)} className="text-slate-400 hover:text-slate-800 leading-none text-xs">▼</button>
                    </div>
                    <input
                      value={o.label}
                      onChange={(e) => update(g.source, o.id, { label: e.target.value })}
                      placeholder="اسم نوع الشكوى"
                      className={`flex-1 min-w-0 p-2 border border-slate-200 rounded-lg text-xs ${o.active ? 'bg-white text-slate-800' : 'bg-slate-100 text-slate-400'}`}
                    />
                    <button
                      type="button"
                      onClick={() => update(g.source, o.id, { active: !o.active })}
                      aria-pressed={o.active}
                      className={`shrink-0 px-2.5 py-1 rounded-full border text-2xs font-bold ${o.active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}
                    >
                      {o.active ? 'ظاهر' : 'مخفي'}
                    </button>
                    {custom ? (
                      <button type="button" onClick={() => remove(g.source, o.id)} className="shrink-0 p-1.5 text-red-600 hover:bg-red-50 rounded-lg" aria-label="حذف">
                        <TrashIcon size={14} />
                      </button>
                    ) : (
                      <span className="shrink-0 w-[30px]" title="نوع أساسي: ممكن تخفيه لكن مش تحذفه" />
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="p-3 border-t border-slate-100">
              <button type="button" onClick={() => add(g.source)} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1">
                <PlusIcon size={14} /> إضافة نوع
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
        <button type="button" onClick={save} disabled={saving || !dirty} className="px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-40">
          {saving ? 'جاري الحفظ…' : 'حفظ أنواع الشكاوى'}
        </button>
        {dirty && <span className="text-2xs font-bold text-amber-700">فيه تعديلات لسه متحفظتش</span>}
        {msg && <span className={`text-xs font-bold ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}>{msg.text}</span>}
      </div>
    </section>
  );
};
