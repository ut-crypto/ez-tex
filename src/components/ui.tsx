import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { confirmStore, toastStore, useStore } from '../state';

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div class="sheet-wrap" role="dialog" aria-modal="true" aria-label={title}>
      <div class="sheet-backdrop" onClick={onClose} />
      <div class="sheet">
        <div class="sheet-head">
          <div class="sheet-title">{title}</div>
          <button class="btn ghost" onClick={onClose}>閉じる</button>
        </div>
        <div class="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function Seg({ value, options, onChange }: { value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <div class="seg" role="radiogroup">
      {options.map(([v, label]) => (
        <button role="radio" aria-checked={value === v} class={value === v ? 'on' : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  );
}

export function ToastHost() {
  const t = useStore(toastStore);
  if (!t) return null;
  return (
    <div class="toast" role="status" key={t.id}>
      <span>{t.text}</span>
      {t.action && <button class="btn ghost light" onClick={() => { t.action!.run(); toastStore.set(null); }}>{t.action.label}</button>}
    </div>
  );
}

export function ConfirmHost() {
  const c = useStore(confirmStore);
  if (!c) return null;
  const close = (ok: boolean) => { confirmStore.set(null); c.resolve(ok); };
  return (
    <div class="sheet-wrap center" role="alertdialog" aria-modal="true">
      <div class="sheet-backdrop" onClick={() => close(false)} />
      <div class="dialog">
        <p>{c.text}</p>
        <div class="dialog-actions">
          <button class="btn" onClick={() => close(false)}>キャンセル</button>
          <button class={`btn ${c.danger ? 'danger' : 'primary'}`} onClick={() => close(true)}>{c.ok}</button>
        </div>
      </div>
    </div>
  );
}
