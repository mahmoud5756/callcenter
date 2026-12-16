// Replacement for window.confirm / alert / prompt: same call style, but rendered by <DialogHost/> in the app's own design.
export type DialogTone = 'default' | 'danger' | 'error' | 'success';

export type DialogRequest =
  | { id: number; kind: 'confirm'; message: string; title?: string; confirmLabel?: string; cancelLabel?: string; tone: DialogTone; resolve: (v: boolean) => void }
  | { id: number; kind: 'alert'; message: string; title?: string; confirmLabel?: string; tone: DialogTone; resolve: () => void }
  | { id: number; kind: 'prompt'; message: string; title?: string; defaultValue: string; confirmLabel?: string; tone: DialogTone; resolve: (v: string | null) => void };

type Listener = (queue: DialogRequest[]) => void;
let queue: DialogRequest[] = [];
let nextId = 1;
const listeners = new Set<Listener>();
const emit = () => listeners.forEach((l) => l(queue));

export const subscribeDialogs = (l: Listener) => {
  listeners.add(l);
  l(queue);
  return () => { listeners.delete(l); };
};
export const settleDialog = (id: number) => { queue = queue.filter((d) => d.id !== id); emit(); };

const DANGER_WORDS = /مسح|حظر|تفريغ|تصفير|حذف|لا يمكن التراجع/;
const ERROR_WORDS = /^(تعذر|تعذّر|اسمح|اكتب)/;
const toneFor = (message: string, tone?: DialogTone): DialogTone => tone || (ERROR_WORDS.test(message) ? 'error' : DANGER_WORDS.test(message) ? 'danger' : 'default');

export const confirmDialog = (message: string, opts: { title?: string; confirmLabel?: string; cancelLabel?: string; tone?: DialogTone } = {}) =>
  new Promise<boolean>((resolve) => {
    queue = [...queue, { id: nextId++, kind: 'confirm', message, title: opts.title, confirmLabel: opts.confirmLabel, cancelLabel: opts.cancelLabel, tone: toneFor(message, opts.tone), resolve }];
    emit();
  });

export const alertDialog = (message: string, opts: { title?: string; confirmLabel?: string; tone?: DialogTone } = {}) =>
  new Promise<void>((resolve) => {
    queue = [...queue, { id: nextId++, kind: 'alert', message, title: opts.title, confirmLabel: opts.confirmLabel, tone: opts.tone || (ERROR_WORDS.test(message) ? 'error' : 'default'), resolve }];
    emit();
  });

export const promptDialog = (message: string, defaultValue = '', opts: { title?: string; confirmLabel?: string; tone?: DialogTone } = {}) =>
  new Promise<string | null>((resolve) => {
    queue = [...queue, { id: nextId++, kind: 'prompt', message, title: opts.title, defaultValue, confirmLabel: opts.confirmLabel, tone: toneFor(message, opts.tone), resolve }];
    emit();
  });
