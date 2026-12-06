// 画面をまたいで共有する小さな状態（数式シート・トースト・入力中の欄）
import { useEffect, useState } from 'preact/hooks';

export interface Store<T> {
  get(): T;
  set(v: T): void;
  subscribe(fn: (v: T) => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let v = initial;
  const subs = new Set<(v: T) => void>();
  return {
    get: () => v,
    set(nv) { v = nv; subs.forEach((f) => f(v)); },
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}

export function useStore<T>(s: Store<T>): T {
  const [v, setV] = useState(s.get());
  useEffect(() => {
    setV(s.get());
    return s.subscribe(setV);
  }, [s]);
  return v;
}

// ---- トースト（画面下の短いお知らせ） ----
export interface Toast { id: number; text: string; action?: { label: string; run: () => void } }
export const toastStore = createStore<Toast | null>(null);
let toastTimer = 0;
export function toast(text: string, action?: Toast['action'], ms = 3200) {
  toastStore.set({ id: Date.now(), text, action });
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastStore.set(null), action ? ms * 2 : ms);
}

// ---- 数式入力シート ----
export interface MathRequest {
  tex: string;
  /** block: 独立した数式（式番号を選べる）／inline: 文中の数式 */
  mode: 'block' | 'inline';
  tag?: { mode: 'none' | 'auto' | 'custom'; text: string };
  onDone: (tex: string, tag?: { mode: 'none' | 'auto' | 'custom'; text: string }) => void;
  onCancel?: () => void;
}
export const mathStore = createStore<MathRequest | null>(null);
export function openMath(req: MathRequest) {
  mathStore.set(req);
}

// ---- 確認ダイアログ（window.confirm はホーム画面アプリで使えないことがあるため自前） ----
export interface ConfirmRequest { text: string; ok: string; danger?: boolean; resolve: (ok: boolean) => void }
export const confirmStore = createStore<ConfirmRequest | null>(null);
export function confirmDialog(text: string, ok = 'OK', danger = false): Promise<boolean> {
  return new Promise((resolve) => confirmStore.set({ text, ok, danger, resolve }));
}
