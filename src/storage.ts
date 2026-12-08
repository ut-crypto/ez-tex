// 端末内（IndexedDB）への保存と、バックアップファイルの書き出し・読み込み
import { get, set, del, createStore, type UseStore } from 'idb-keyval';
import { normalizeDoc, type Doc, type DocMeta } from './model';

let store: UseStore | null = null;
let memoryOnly = false;
const memory = new Map<string, unknown>();

function db(): UseStore | null {
  if (memoryOnly) return null;
  if (!store) {
    try {
      store = createStore('ez-tex', 'kv');
    } catch {
      memoryOnly = true;
      return null;
    }
  }
  return store;
}

async function kget<T>(key: string): Promise<T | undefined> {
  const s = db();
  if (!s) return memory.get(key) as T | undefined;
  try {
    return await get<T>(key, s);
  } catch {
    memoryOnly = true;
    return memory.get(key) as T | undefined;
  }
}

async function kset(key: string, value: unknown): Promise<void> {
  memory.set(key, value);
  const s = db();
  if (!s) return;
  try {
    await set(key, value, s);
  } catch {
    memoryOnly = true;
  }
}

async function kdel(key: string): Promise<void> {
  memory.delete(key);
  const s = db();
  if (!s) return;
  try { await del(key, s); } catch { /* noop */ }
}

/** 保存先が使えず、データがメモリにしか残らない状態か */
export function isMemoryOnly(): boolean {
  return memoryOnly;
}

/** ブラウザに「このデータは勝手に消さないで」と頼む（対応ブラウザのみ） */
export async function requestPersist(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch { /* noop */ }
}

export async function listDocs(): Promise<DocMeta[]> {
  const idx = (await kget<DocMeta[]>('index')) ?? [];
  return [...idx].sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function loadDoc(id: string): Promise<Doc | undefined> {
  const d = await kget<Doc>('doc:' + id);
  return d ? normalizeDoc(d) : undefined;
}

let indexQueue: Promise<void> = Promise.resolve();

function updateIndex(fn: (idx: DocMeta[]) => DocMeta[]): Promise<void> {
  // 連続保存で目次が食い違わないよう直列に処理する
  indexQueue = indexQueue.then(async () => {
    const idx = (await kget<DocMeta[]>('index')) ?? [];
    await kset('index', fn(idx));
  });
  return indexQueue;
}

// ---- 変更の知らせ（同期用） ----
// この端末で保存・削除したときに知らせる。同期で受け取った変更を書き込むときは fromSync を付け、
// 送り返さないようにする。
export type LocalChange = { id: string; deleted: boolean };
const changeListeners = new Set<(c: LocalChange) => void>();
export function onLocalChange(fn: (c: LocalChange) => void): () => void {
  changeListeners.add(fn);
  return () => { changeListeners.delete(fn); };
}
/** 一覧（ノートの目次）が変わったときの知らせ。ノート一覧の画面を描き直すのに使う */
const indexListeners = new Set<() => void>();
export function onIndexChange(fn: () => void): () => void {
  indexListeners.add(fn);
  return () => { indexListeners.delete(fn); };
}

export async function saveDoc(doc: Doc, opts: { fromSync?: boolean } = {}): Promise<void> {
  await kset('doc:' + doc.id, doc);
  const meta: DocMeta = { id: doc.id, title: doc.title, updatedAt: doc.updatedAt, createdAt: doc.createdAt };
  await updateIndex((idx) => [meta, ...idx.filter((m) => m.id !== doc.id)]);
  indexListeners.forEach((f) => f());
  if (!opts.fromSync) changeListeners.forEach((f) => f({ id: doc.id, deleted: false }));
}

export async function deleteDoc(id: string, opts: { fromSync?: boolean } = {}): Promise<void> {
  await kdel('doc:' + id);
  await updateIndex((idx) => idx.filter((m) => m.id !== id));
  indexListeners.forEach((f) => f());
  if (!opts.fromSync) changeListeners.forEach((f) => f({ id, deleted: true }));
}

/** 同期の記録など、ノート以外の小さなデータの読み書き */
export async function getMeta<T>(key: string): Promise<T | undefined> {
  return kget<T>('meta:' + key);
}
export async function setMeta(key: string, value: unknown): Promise<void> {
  await kset('meta:' + key, value);
}

interface BackupFile {
  app: 'ez-tex';
  version: 1;
  exportedAt: string;
  docs: Doc[];
}

export async function exportBackup(ids?: string[]): Promise<{ json: string; count: number }> {
  const metas = await listDocs();
  const docs: Doc[] = [];
  for (const m of metas) {
    if (ids && !ids.includes(m.id)) continue;
    const d = await loadDoc(m.id);
    if (d) docs.push(d);
  }
  const file: BackupFile = { app: 'ez-tex', version: 1, exportedAt: new Date().toISOString(), docs };
  return { json: JSON.stringify(file), count: docs.length };
}

/** バックアップを読み込む。同じノートがある場合は、新しい方を残す */
export async function importBackup(text: string): Promise<{ added: number; updated: number; skipped: number }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('ファイルを読み取れませんでした（ez-tex のバックアップではないようです）');
  }
  const p = parsed as Partial<BackupFile>;
  if (!p || p.app !== 'ez-tex' || !Array.isArray(p.docs)) throw new Error('ez-tex のバックアップファイルではありません');
  let added = 0, updated = 0, skipped = 0;
  for (const raw of p.docs) {
    const doc = normalizeDoc(raw);
    const existing = await loadDoc(doc.id);
    if (!existing) { await saveDoc(doc); added++; }
    else if (doc.updatedAt > existing.updatedAt) { await saveDoc(doc); updated++; }
    else skipped++;
  }
  return { added, updated, skipped };
}

/** ファイルを端末に保存する。iPhone では共有シート（「ファイルに保存」など）を使う */
export async function saveFile(name: string, content: string | Blob, mime = 'application/json'): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  mime = blob.type || mime;
  const file = new File([blob], name, { type: mime });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  const isTouch = matchMedia('(pointer: coarse)').matches;
  if (isTouch && nav.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
      // 共有に失敗したら通常のダウンロードへ
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
