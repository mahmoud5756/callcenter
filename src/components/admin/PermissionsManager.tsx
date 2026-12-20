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
const TRI_LABEL: Record<Tri, string> = { inherit: 'حسب الافتراضي', allow: 'مسموح', deny: 'ممنوع' };
const TRI_STYLE: Record<Tri, string> = {
  inherit: 'bg-slate-50 text-slate-500 border-slate-200',
  allow: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  deny: 'bg-red-50 text-red-700 border-red-200',
};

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

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-sm text-slate-900">صلاحيات خدمة العملاء</h3>
          <p className="text-xs text-slate-500 mt-0.5 leading-6">
            انت اللي بتحدد كل موظف يقدر يعمل إيه. «الافتراضي» بيطبق على كل موظفين خدمة العملاء، وتقدر تغيّر لموظف بعينه بالضغط على خانته (حسب الافتراضي ← مسموح ← ممنوع).
            المدير والأدمن ليهم صلاحياتهم الكاملة دايماً.
          </p>
        </div>
        <button type="button" onClick={resetAll} className="text-xs font-bold text-slate-500 hover:text-red-600">
          رجوع للإعدادات الأصلية
        </button>
      </div>

      {agents.length === 0 ? (
        <p className="text-xs text-slate-500">لا يوجد موظفو خدمة عملاء حالياً.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs border-separate border-spacing-y-1">
            <thead>
              <tr className="text-slate-600 font-bold">
                <th className="p-2 min-w-56">الصلاحية</th>
                <th className="p-2 text-center">الافتراضي للكل</th>
                {agents.map((a) => (
                  <th key={a.id} className="p-2 text-center whitespace-nowrap">
                    {a.name}
                    {!a.isActive && <span className="block text-3xs text-slate-400 font-normal">معطّل</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERMISSION_DEFS.map((def) => {
                const defVal = defaultPermissionValue(def.key, draft);
                return (
                  <tr key={def.key} className="bg-slate-50/70">
                    <td className="p-2 rounded-r-xl">
                      <div className="font-bold text-slate-800">{def.label}</div>
                      <div className="text-2xs text-slate-500 leading-5">{def.description}</div>
                    </td>
                    <td className="p-2 text-center">
                      <button
                        type="button"
                        onClick={() => setDefault(def.key, !defVal)}
                        aria-pressed={defVal}
                        className={`px-3 py-1 rounded-full border font-bold ${defVal ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-red-50 text-red-700 border-red-200'}`}
                      >
                        {defVal ? 'مسموح' : 'ممنوع'}
                      </button>
                    </td>
                    {agents.map((a, i) => {
                      const t = triOf(a.id, def.key);
                      const effective = t === 'inherit' ? defVal : t === 'allow';
                      return (
                        <td key={a.id} className={`p-2 text-center ${i === agents.length - 1 ? 'rounded-l-xl' : ''}`}>
                          <button
                            type="button"
                            onClick={() => cycleUser(a.id, def.key)}
                            title={`الفعلي: ${effective ? 'مسموح' : 'ممنوع'}`}
                            className={`px-2.5 py-1 rounded-full border font-bold whitespace-nowrap ${TRI_STYLE[t]}`}
                          >
                            {TRI_LABEL[t]}
                            {t === 'inherit' && <span className="mr-1 opacity-70">({effective ? 'مسموح' : 'ممنوع'})</span>}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving || !dirty}
          className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-40"
        >
          {saving ? 'جاري الحفظ…' : 'حفظ الصلاحيات'}
        </button>
        {dirty && <span className="text-2xs font-bold text-amber-700">فيه تعديلات لسه متحفظتش</span>}
        {msg && <span className={`text-xs font-bold ${msg.ok ? 'text-emerald-700' : 'text-red-700'}`}>{msg.text}</span>}
      </div>
    </div>
  );
};
