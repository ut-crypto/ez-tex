// 編集中の文書の状態・元に戻す／やり直す・自動保存
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { Doc } from './model';
import { saveDoc } from './storage';

const MAX_HISTORY = 150;
const COALESCE_MS = 1200;

export interface DocEditor {
  doc: Doc;
  /** coalesce に同じキーを渡した連続した変更（文字入力など）は、元に戻すときに一回分として扱う */
  apply: (fn: (d: Doc) => Doc, coalesce?: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  flush: () => Promise<void>;
  /** まだ端末に保存していない変更があるか */
  isDirty: () => boolean;
}

/** undoTo を渡すと、開いてすぐの「元に戻す」でその状態に戻せる（Claude が足す前など） */
export function useDocEditor(initial: Doc, undoTo?: Doc): DocEditor {
  const [doc, setDoc] = useState(initial);
  const cur = useRef(initial);
  const undoStack = useRef<Doc[]>(undoTo ? [undoTo] : []);
  const redoStack = useRef<Doc[]>([]);
  const lastKey = useRef<{ key: string; t: number } | null>(null);
  const timer = useRef(0);
  const dirty = useRef(false);
  const [, force] = useState(0);

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    await saveDoc(cur.current);
  }, []);

  const commit = (next: Doc) => {
    cur.current = next;
    setDoc(next);
    dirty.current = true;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 500);
  };

  const apply = useCallback((fn: (d: Doc) => Doc, coalesce?: string) => {
    const prev = cur.current;
    let next = fn(prev);
    if (next === prev) return;
    next = { ...next, updatedAt: Date.now() };
    const now = Date.now();
    const same = coalesce && lastKey.current && lastKey.current.key === coalesce && now - lastKey.current.t < COALESCE_MS;
    if (!same) {
      undoStack.current.push(prev);
      if (undoStack.current.length > MAX_HISTORY) undoStack.current.shift();
    }
    lastKey.current = coalesce ? { key: coalesce, t: now } : null;
    redoStack.current = [];
    commit(next);
  }, []);

  const undo = useCallback(() => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push(cur.current);
    lastKey.current = null;
    commit({ ...prev, updatedAt: Date.now() });
    force((x) => x + 1);
  }, []);

  const redo = useCallback(() => {
    const next = redoStack.current.pop();
    if (!next) return;
    undoStack.current.push(cur.current);
    lastKey.current = null;
    commit({ ...next, updatedAt: Date.now() });
    force((x) => x + 1);
  }, []);

  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'hidden') void flush(); };
    const onHide = () => void flush();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
      void flush();
    };
  }, [flush]);

  const isDirty = useCallback(() => dirty.current, []);
  return { doc, apply, undo, redo, canUndo: undoStack.current.length > 0, canRedo: redoStack.current.length > 0, flush, isDirty };
}
