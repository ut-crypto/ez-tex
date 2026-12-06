import { useEffect, useRef, useState } from 'preact/hooks';
import type { DocMeta } from '../model';
import { deleteDoc, exportBackup, importBackup, isMemoryOnly, listDocs, loadDoc, saveDoc, saveFile } from '../storage';
import { confirmDialog, toast } from '../state';
import { cloneBlock, uid } from '../model';
import { Sheet } from './ui';

interface Props {
  onOpen: (id: string) => void;
  onNew: () => void;
  onSample: () => void;
}

function fmtDate(t: number): string {
  const d = new Date(t);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (sameDay) return `今日 ${hm}`;
  return `${d.getFullYear() !== now.getFullYear() ? d.getFullYear() + '/' : ''}${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

function isStandalone(): boolean {
  return matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function Library({ onOpen, onNew, onSample }: Props) {
  const [docs, setDocs] = useState<DocMeta[] | null>(null);
  const [menu, setMenu] = useState<DocMeta | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = () => listDocs().then(setDocs);
  useEffect(() => { void refresh(); }, []);

  const backupName = () => {
    const d = new Date();
    return `ez-tex-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
  };

  const exportAll = async () => {
    const { json, count } = await exportBackup();
    if (count === 0) { toast('書き出すノートがありません'); return; }
    const r = await saveFile(backupName(), json);
    if (r !== 'cancelled') toast(`${count}件のノートを書き出しました`);
  };

  const importFile = async (f: File) => {
    try {
      const r = await importBackup(await f.text());
      toast(`読み込み完了：追加 ${r.added}件・更新 ${r.updated}件${r.skipped ? `・変更なし ${r.skipped}件` : ''}`);
      void refresh();
    } catch (e) {
      toast((e as Error).message);
    }
  };

  const duplicate = async (m: DocMeta) => {
    const d = await loadDoc(m.id);
    if (!d) return;
    const now = Date.now();
    await saveDoc({ ...d, id: uid(), title: d.title + ' のコピー', createdAt: now, updatedAt: now, blocks: d.blocks.map((b) => cloneBlock(b)) });
    setMenu(null);
    void refresh();
  };

  const remove = async (m: DocMeta) => {
    setMenu(null);
    if (!(await confirmDialog(`「${m.title || '無題のノート'}」を削除しますか？ 元に戻せません。`, '削除', true))) return;
    await deleteDoc(m.id);
    void refresh();
  };

  const exportOne = async (m: DocMeta) => {
    const { json } = await exportBackup([m.id]);
    await saveFile(`${(m.title || 'note').replace(/[\\/:*?"<>|]/g, '_')}.json`, json);
    setMenu(null);
  };

  return (
    <div class="screen library">
      <header class="lib-head">
        <div class="brand">
          <span class="logo" aria-hidden="true">√x</span>
          <div>
            <h1>ez-tex</h1>
            <p>コードなしで、数式ノートとプリントを作る</p>
          </div>
        </div>
      </header>

      <div class="lib-actions">
        <button class="btn big primary" onClick={onNew}>＋ 新しいノート</button>
        <button class="btn big" onClick={onSample}>サンプルを開く</button>
      </div>

      {isMemoryOnly() && (
        <div class="notice warn">この画面では端末に保存できません（プライベートブラウズなど）。閉じる前にバックアップを書き出してください。</div>
      )}

      <section class="lib-list" aria-label="ノート一覧">
        {docs === null && <div class="loading">読み込み中…</div>}
        {docs && docs.length === 0 && (
          <div class="welcome">
            <h2>はじめに</h2>
            <ol>
              <li>「＋ 新しいノート」を押す</li>
              <li>下の「＋ 追加」で、見出し・文章・数式・枠・表を積み重ねる</li>
              <li>数式はボタンで入力。文章の途中に入れるときは「∑ 数式」</li>
              <li>右上の「印刷」から、A4/B5・1段/2段で印刷や PDF 保存</li>
            </ol>
            <p>まずは「サンプルを開く」で、どんなノートが作れるか見てみてください。</p>
          </div>
        )}
        {docs?.map((m) => (
          <div class="note-card" key={m.id}>
            <button class="note-open" onClick={() => onOpen(m.id)}>
              <span class="note-title">{m.title || '無題のノート'}</span>
              <span class="note-date">{fmtDate(m.updatedAt)}</span>
            </button>
            <button class="icon-btn" aria-label={`${m.title} の操作`} onClick={() => setMenu(m)}>⋯</button>
          </div>
        ))}
      </section>

      <section class="lib-foot">
        <h2>バックアップ</h2>
        <p>ノートはこの端末の中に自動で保存されます。機種変更や別の端末に移すときは、ここから書き出して、移した先で読み込んでください。</p>
        <div class="lib-actions">
          <button class="btn" onClick={exportAll}>すべて書き出す</button>
          <button class="btn" onClick={() => fileRef.current?.click()}>読み込む</button>
          <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => {
            const f = (e.target as HTMLInputElement).files?.[0];
            if (f) void importFile(f);
            (e.target as HTMLInputElement).value = '';
          }} />
        </div>
        {!isStandalone() && (
          <p class="install-hint">
            ホーム画面に追加すると、アプリのように全画面で使え、オフラインでも開けます。
            iPhone：Safari の共有ボタン →「ホーム画面に追加」／Android：Chrome のメニュー →「ホーム画面に追加」
          </p>
        )}
      </section>

      {menu && (
        <Sheet title={menu.title || '無題のノート'} onClose={() => setMenu(null)}>
          <div class="menu-actions col">
            <button class="btn" onClick={() => onOpen(menu.id)}>開く</button>
            <button class="btn" onClick={() => duplicate(menu)}>複製</button>
            <button class="btn" onClick={() => exportOne(menu)}>このノートだけ書き出す</button>
            <button class="btn danger" onClick={() => remove(menu)}>削除</button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
