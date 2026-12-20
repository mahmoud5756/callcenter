import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  PERMISSION_DEFS,
  PermissionConfig,
  PermissionKey,
  defaultPermissionValue,
  savePermissionConfig,
  usePermissionConfig,
} from '../../services/permissions';
import { alertDialog } from '../../services/dialogs';

type Tri = 'inherit' | 'allow' | 'deny';

const nextTri = (t: Tri): Tri => (t === 'inherit' ? 'allow' : t === 'allow' ? 'deny' : 'inherit');

/** Admin only: decides what each customer-service account is allowed to open / do. */
export const PermissionsManager: React.FC = () => {
  const { users } = useApp();
  const saved = usePermissionConfig();
  const [draft, setDraft] = useState<PermissionConfig>(saved);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // pick up the shared config once it arrives from the server, unless the admin already started editing
  useEffect(() => {
    if (!dirty) setDraft(saved);
  }, [saved, dirty]);

  const agents = useMemo(() => users.filter((u) => u.role === 'customer_service'), [users]);

  const setDefault = (key: PermissionKey, value: boolean) => {
    setDraft((d) => ({ ...d, defaults: { ...d.defaults, [key]: value } }));
    setDirty(true);
  };

  const triOf = (userId: string, key: PermissionKey): Tri => {
    const v = draft.users[userId]?.[key];
    return v === undefined ? 'inherit' : v ? 'allow' : 'deny';
  };

  const cycleUser = (userId: string, key: PermissionKey) => {
    const next = nextTri(triOf(userId, key));
    setDraft((d) => {
      const own = { ...(d.users[userId] || {}) };
      if (next === 'inherit') delete own[key];
      else own[key] = next === 'allow';
      const users = { ...d.users };
      if (Object.keys(own).length) users[userId] = own;
      else delete users[userId];
      return { ...d, users };
    });
    setDirty(true);
  };

  const resetAll = () => {
    setDraft({ defaults: {}, users: {} });
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    setMsg(null);
    const r = await savePermissionConfig(draft);
    setSaving(false);
    if (r.shared) {
      setDirty(false);
      setMsg({ ok: true, text: 'تم حفظ الصلاحيات، وهتتطبق على كل الأجهزة.' });
    } else {
      setMsg({ ok: false, text: r.error || 'تعذر الحفظ في قاعدة البيانات.' });
      void alertDialog(
        `${r.error || 'تعذر الحفظ'}\nشغّل ملف db/cs_permissions.sql في Supabase SQL Editor مرة واحدة ثم أعد المحاولة.`,
        { title: 'لم تُحفظ الصلاحيات', tone: 'error' }
      );
    }
  };

  const segBtn = (active: boolean, tone: 'neutral' | 'allow' | 'deny') =>
    `px-2.5 py-1 text-2xs font-bold transition ${
      active
        ? tone === 'allow'
          ? 'bg-emerald-600 text-white'
          : tone === 'deny'
          ? 'bg-red-600 text-white'
          : 'bg-slate-700 text-white'
        : 'bg-white text-slate-500 hover:bg-slate-50'
    }`;

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h3 className="font-bold text-base text-slate-900">صلاحيات خدمة العملاء</h3>
          <p className="text-xs text-slate-500 mt-1 leading-6">
            حدد الأول الإعداد الافتراضي لكل الموظفين، وبعدين غيّر لأي موظف بعينه لو محتاج. المدير والأدمن صلاحياتهم كاملة دايماً.
          </p>
        </div>
        <button type="button" onClick={resetAll} className="text-xs font-bold text-slate-500 hover:text-red-600">
          رجوع للإعدادات الأصلية
        </button>
      </div>

      {/* 1) Defaults for everybody */}
      <div>
        <h4 className="text-xs font-black text-slate-700 mb-2">الافتراضي لكل الموظفين</h4>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {PERMISSION_DEFS.map((def) => {
            const on = defaultPermissionValue(def.key, draft);
            return (
              <button
                key={def.key}
                type="button"
                onClick={() => setDefault(def.key, !on)}
                aria-pressed={on}
                className={`text-right rounded-xl border p-3 flex items-start gap-3 transition ${on ? 'bg-emerald-50/60 border-emerald-200' : 'bg-slate-50 border-slate-200'}`}
              >
                <span className={`mt-0.5 shrink-0 w-9 h-5 rounded-full relative transition ${on ? 'bg-emerald-500' : 'bg-slate-300'}`}>
                  <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${on ? 'right-0.5' : 'right-[1.1rem]'}`} />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs font-bold text-slate-800">{def.label}</span>
                  <span className="block text-2xs text-slate-500 leading-5 mt-0.5">{def.description}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2) Per employee */}
      <div>
        <h4 className="text-xs font-black text-slate-700 mb-2">تخصيص لموظف بعينه</h4>
        {agents.length === 0 ? (
          <p className="text-xs text-slate-500">لا يوجد موظفو خدمة عملاء حالياً.</p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
            {agents.map((a) => {
              const overrides = Object.keys(draft.users[a.id] || {}).length;
              return (
                <div key={a.id} className={`rounded-2xl border border-slate-200 overflow-hidden ${a.isActive ? '' : 'opacity-60'}`}>
                  <div className="flex items-center justify-between gap-2 bg-slate-50 px-4 py-3 border-b border-slate-200">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">{a.name}</div>
                      <div className="text-3xs font-mono text-slate-400 truncate" dir="ltr">{a.email}</div>
                    </div>
                    <div className="text-left shrink-0">
                      {!a.isActive && <span className="block text-3xs font-bold text-red-600">حساب معطّل</span>}
                      <span className="text-3xs font-bold text-slate-500">{overrides > 0 ? `${overrides} تخصيص` : 'كله افتراضي'}</span>
                    </div>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {PERMISSION_DEFS.map((def) => {
                      const t = triOf(a.id, def.key);
                      const defVal = defaultPermissionValue(def.key, draft);
                      const effective = t === 'inherit' ? defVal : t === 'allow';
                      const setTri = (target: Tri) => { while (triOf(a.id, def.key) !== target) cycleUser(a.id, def.key); };
                      return (
                        <li key={def.key} className="flex items-center justify-between gap-2 px-4 py-2.5">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-800 truncate">{def.label}</div>
                            <div className={`text-3xs font-bold ${effective ? 'text-emerald-600' : 'text-red-500'}`}>
                              الفعلي: {effective ? 'مسموح' : 'ممنوع'}
                            </div>
                          </div>
                          <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden shrink-0" role="group">
                            <button type="button" onClick={() => setTri('allow')} className={segBtn(t === 'allow', 'allow')}>مسموح</button>
                            <button type="button" onClick={() => setTri('inherit')} className={`border-x border-slate-200 ${segBtn(t === 'inherit', 'neutral')}`}>افتراضي</button>
                            <button type="button" onClick={() => setTri('deny')} className={segBtn(t === 'deny', 'deny')}>ممنوع</button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100">
        <button
          type="button"
          onClick={save}
          disabled={saving || !dirty}
          className="px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-40"
        >
          {saving ? 'جاري الحفظ…' : 'حفظ الصلاحيات'}
        </button>
        {dirty && <span className="text-2xs font-bold text-amber-700">فيه تعديلات لسه متحفظتش</span>}
        {msg && <span className={`text-xs font-bold ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}>{msg.text}</span>}
      </div>
    </section>
  );
};
