import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { confirmStore, toastStore, useStore } from '../state';

const SHEET_MIN = 150;
const sheetMax = () => Math.round(window.innerHeight * 0.92);
function loadRatio(key: string): number | null {
  try {
    const v = parseFloat(localStorage.getItem('ez-tex:sheet:' + key) ?? '');
    return Number.isFinite(v) && v > 0 && v <= 1 ? v : null;
  } catch { return null; }
}
function saveRatio(key: string, ratio: number) {
  try { localStorage.setItem('ez-tex:sheet:' + key, ratio.toFixed(4)); } catch { /* noop */ }
}

interface SheetProps {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
  /** 指定すると、上端のつまみで高さを変えられる。値は高さを保存するときの名前 */
  resizable?: string;
  /** 高さを保存していないときの、画面の高さに対する割合 */
  defaultRatio?: number;
  /** シートの後ろに出すもの（指定すると暗い背景の代わりに表示し、触っても閉じない） */
  behind?: ComponentChildren;
}

export function Sheet({ title, onClose, children, resizable, defaultRatio, behind }: SheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const clamp = (h: number) => Math.round(Math.max(SHEET_MIN, Math.min(sheetMax(), h)));
  const initial = () => {
    if (!resizable) return null;
    const r = loadRatio(resizable) ?? defaultRatio ?? null;
    return r === null ? null : clamp(r * window.innerHeight);
  };
  const [height, setHeight] = useState<number | null>(initial);
  const drag = useRef<{ y: number; h: number; id: number } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // 画面の向きが変わったときなどは、保存した割合から高さを決め直す
  useEffect(() => {
    if (!resizable) return;
    const onResize = () => { const r = loadRatio(resizable); if (r !== null) setHeight(clamp(r * window.innerHeight)); };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [resizable]);

  // 後ろの表示がシートに隠れないよう、シートの高さを CSS 変数で渡す
  useEffect(() => {
    const el = sheetRef.current;
    const wrap = wrapRef.current;
    if (!el || !wrap) return;
    const set = () => wrap.style.setProperty('--sheet-h', `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const save = (h: number) => { if (resizable) saveRatio(resizable, h / window.innerHeight); };

  const onDown = (e: PointerEvent) => {
    if (!resizable || (e.target as HTMLElement).closest('button')) return;
    const el = sheetRef.current!;
    drag.current = { y: e.clientY, h: el.offsetHeight, id: e.pointerId };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    setHeight(clamp(d.h + (d.y - e.clientY)));
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    const h = clamp(d.h + (d.y - e.clientY));
    setHeight(h);
    save(h);
  };
  // キーボードでも動かせるように（↑↓で 40px ずつ）
  const onGrabKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const h = clamp((sheetRef.current?.offsetHeight ?? 300) + (e.key === 'ArrowUp' ? 40 : -40));
    setHeight(h);
    save(h);
  };
  const dragProps = resizable ? { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: onUp } : {};

  return (
    <div class="sheet-wrap" ref={wrapRef} role="dialog" aria-modal="true" aria-label={title}>
      {behind ? <div class="sheet-behind">{behind}</div> : <div class="sheet-backdrop" onClick={onClose} />}
      <div class={`sheet ${resizable ? 'resizable' : ''}`} ref={sheetRef} style={height !== null ? { height: `${height}px`, maxHeight: 'none' } : undefined}>
        {resizable && (
          <div
            class="sheet-grab"
            role="slider"
            tabIndex={0}
            aria-label="シートの高さ（上下に動かす）"
            aria-valuemin={SHEET_MIN}
            aria-valuemax={sheetMax()}
            aria-valuenow={height ?? undefined}
            onKeyDown={onGrabKey}
            {...dragProps}
          />
        )}
        <div class="sheet-head" {...dragProps}>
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
