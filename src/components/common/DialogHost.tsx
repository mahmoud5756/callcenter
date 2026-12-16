import React, { useEffect, useRef, useState } from 'react';
import { DialogRequest, DialogTone, settleDialog, subscribeDialogs } from '../../services/dialogs';

const TONES: Record<DialogTone, { icon: string; ring: string; btn: string; title: string }> = {
  default: { icon: '؟', ring: 'bg-slate-100 text-slate-600', btn: 'bg-slate-900 hover:bg-slate-800', title: 'تأكيد' },
  danger: { icon: '!', ring: 'bg-red-100 text-red-600', btn: 'bg-red-600 hover:bg-red-700', title: 'تأكيد الإجراء' },
  error: { icon: '!', ring: 'bg-amber-100 text-amber-600', btn: 'bg-slate-900 hover:bg-slate-800', title: 'تنبيه' },
  success: { icon: '✓', ring: 'bg-emerald-100 text-emerald-600', btn: 'bg-emerald-600 hover:bg-emerald-700', title: 'تم' },
};

const DialogCard: React.FC<{ d: DialogRequest }> = ({ d }) => {
  const [value, setValue] = useState(d.kind === 'prompt' ? d.defaultValue : '');
  const okRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const t = TONES[d.tone];
  const isAlert = d.kind === 'alert';
  const title = d.title || (isAlert && d.tone === 'default' ? 'تنبيه' : t.title);

  const finish = (ok: boolean) => {
    if (d.kind === 'confirm') d.resolve(ok);
    else if (d.kind === 'alert') d.resolve();
    else d.resolve(ok ? value : null);
    settleDialog(d.id);
  };

  useEffect(() => {
    (d.kind === 'prompt' ? inputRef.current : okRef.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); finish(isAlert); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[2px]" dir="rtl" onMouseDown={(e) => { if (e.target === e.currentTarget && isAlert) finish(true); }}>
      <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-slate-200/80 p-6 animate-[dlgIn_.14s_ease-out]">
        <div className="flex items-start gap-3">
          <div className={`shrink-0 w-10 h-10 rounded-2xl flex items-center justify-center text-lg font-black ${t.ring}`}>{t.icon}</div>
          <div className="min-w-0 flex-1">
            <div className="text-base font-black text-slate-900">{title}</div>
            <p className="mt-1.5 text-sm leading-7 text-slate-600 whitespace-pre-line break-words">{d.message}</p>
          </div>
        </div>
        {d.kind === 'prompt' && (
          <input ref={inputRef} value={value} onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); finish(true); } }}
            className="mt-4 w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500" />
        )}
        <div className="mt-6 flex items-center justify-start gap-2">
          <button ref={okRef} type="button" onClick={() => finish(true)} className={`px-5 py-2 rounded-xl text-sm font-bold text-white ${t.btn}`}>
            {d.confirmLabel || (isAlert ? 'تمام' : d.tone === 'danger' ? 'تأكيد' : 'موافق')}
          </button>
          {!isAlert && (
            <button type="button" onClick={() => finish(false)} className="px-4 py-2 rounded-xl text-sm font-bold text-slate-600 bg-slate-100 hover:bg-slate-200">
              {(d.kind === 'confirm' && d.cancelLabel) || 'إلغاء'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const DialogHost: React.FC = () => {
  const [queue, setQueue] = useState<DialogRequest[]>([]);
  useEffect(() => subscribeDialogs(setQueue), []);
  if (queue.length === 0) return null;
  const current = queue[0];
  return <DialogCard key={current.id} d={current} />;
};
