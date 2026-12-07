// 同期の状態（画面に出すもの）と、同期からの知らせ。Firebase 本体は読み込まない軽い部分。
import { createStore } from '../state';

export interface SyncUser { uid: string; email: string | null; name: string | null; provider: string }
export type SyncPhase = 'unconfigured' | 'loading' | 'signed-out' | 'syncing' | 'synced' | 'offline' | 'error';
export interface SyncStatus { phase: SyncPhase; user: SyncUser | null; lastSyncedAt: number | null; error: string | null }

export const syncStatus = createStore<SyncStatus>({ phase: 'unconfigured', user: null, lastSyncedAt: null, error: null });
export function patchStatus(p: Partial<SyncStatus>) {
  syncStatus.set({ ...syncStatus.get(), ...p });
}

export type SyncEvent =
  | { type: 'remote-update'; id: string }
  | { type: 'remote-delete'; id: string }
  | { type: 'conflict'; id: string; copyId: string; title: string };
const listeners = new Set<(e: SyncEvent) => void>();
export function onSyncEvent(fn: (e: SyncEvent) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export function emitSyncEvent(e: SyncEvent) {
  listeners.forEach((f) => f(e));
}

/** いま編集画面で開いているノート（保存前の変更があるかを同期側が確かめるため） */
export const openEditor: { current: null | { id: string; dirty: () => boolean } } = { current: null };
