import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { hasPermission, usePermissionConfig } from '../../services/permissions';
import { alertDialog } from '../../services/dialogs';
import { CheckIcon } from '../icons/SvgIcons';
import { ProblemSource } from '../../types';
import { addProblemOption, useActiveProblemOptions } from '../../services/problemCatalog';

export interface ProblemItem {
  source: ProblemSource;
  type: string;
}

interface Props {
  value: ProblemItem[];
  onChange: (v: ProblemItem[]) => void;
}

/** Multi-select: pick as many problems as needed, from the call center and/or the restaurant. */
export const ProblemTypePicker: React.FC<Props> = ({ value, onChange }) => {
  const { currentUser } = useApp();
  const permissionConfig = usePermissionConfig();
  const canAdd = hasPermission(currentUser, 'add_problem_type', permissionConfig);
  const [adding, setAdding] = useState<ProblemSource | null>(null);
  const [newLabel, setNewLabel] = useState('');
  const [busy, setBusy] = useState(false);

  const submitNew = async (source: ProblemSource) => {
    if (busy) return;
    setBusy(true);
    const r = await addProblemOption(source, newLabel);
    setBusy(false);
    if (!r.ok || !r.id) {
      void alertDialog(r.error || 'تعذر إضافة المشكلة.', { title: 'لم تتم الإضافة', tone: 'error' });
      return;
    }
    // select the new type right away
    if (!value.some((v) => v.source === source && v.type === r.id)) onChange([...value, { source, type: r.id }]);
    setNewLabel('');
    setAdding(null);
  };

  const callCenterOptions = useActiveProblemOptions('call_center');
  const restaurantOptions = useActiveProblemOptions('restaurant');
  const has = (source: ProblemSource, type: string) => value.some((v) => v.source === source && v.type === type);
  const toggle = (source: ProblemSource, type: string) =>
    onChange(has(source, type) ? value.filter((v) => !(v.source === source && v.type === type)) : [...value, { source, type }]);

  const group = (title: string, source: ProblemSource, list: { id: string; label: string }[]) => {
    const count = value.filter((v) => v.source === source).length;
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="text-2xs font-black text-slate-700">{title}</label>
          {count > 0 && <span className="text-3xs font-bold bg-red-600 text-white rounded-full px-1.5 py-0.5">{count}</span>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {list.map((item) => {
            const on = has(source, item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => toggle(source, item.id)}
                aria-pressed={on}
                className={`px-2.5 py-1.5 rounded-full text-2xs font-semibold border transition-all cursor-pointer inline-flex items-center gap-1 ${
                  on ? 'bg-red-700 text-white border-red-800' : 'bg-white hover:bg-red-50 text-slate-700 border-slate-200'
                }`}
              >
                {on && <CheckIcon size={11} />}
                <span>{item.label}</span>
              </button>
            );
          })}
          {canAdd && adding !== source && (
            <button
              type="button"
              onClick={() => { setAdding(source); setNewLabel(''); }}
              className="px-2.5 py-1.5 rounded-full text-2xs font-bold border border-dashed border-red-300 text-red-700 hover:bg-red-50 cursor-pointer"
            >
              + مشكلة جديدة
            </button>
          )}
        </div>
        {canAdd && adding === source && (
          <div className="flex items-center gap-1.5">
            <input
              autoFocus
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void submitNew(source); } if (e.key === 'Escape') setAdding(null); }}
              placeholder="اكتب اسم المشكلة الجديدة"
              className="flex-1 min-w-0 p-2 bg-white border border-red-200 rounded-lg text-2xs"
            />
            <button type="button" onClick={() => void submitNew(source)} disabled={busy || !newLabel.trim()} className="px-3 py-2 rounded-lg bg-red-600 text-white text-2xs font-bold disabled:opacity-40">
              {busy ? '...' : 'إضافة'}
            </button>
            <button type="button" onClick={() => setAdding(null)} className="px-2 py-2 text-2xs font-bold text-slate-500">إلغاء</button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3">
      <p className="text-3xs text-slate-500">اختار أكتر من مشكلة لو لزم — كل واحدة تذكرة منفصلة، والتعويض على أول تذكرة.</p>
      {group('خطأ الكول سنتر', 'call_center', callCenterOptions)}
      <div className="border-t border-red-100" />
      {group('مشكلة المطعم / التحضير', 'restaurant', restaurantOptions)}
    </div>
  );
};
