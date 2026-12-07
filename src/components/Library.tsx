import { useEffect, useState } from 'preact/hooks';
import type { DocMeta } from '../model';
import { deleteDoc, exportBackup, isMemoryOnly, listDocs, loadDoc, onIndexChange, saveDoc, saveFile } from '../storage';
import { syncStatus } from '../sync/state';
import { updateStore } from '../pwa';
import { useStore } from '../state';
import { confirmDialog } from '../state';
import { cloneBlock, uid } from '../model';
import { Sheet } from './ui';

interface Props {
  onOpen: (id: string) => void;
  onNew: () => void;
  onSample: () => void;
  onSettings: () => void;
}

function fmtDate(t: number): string {
  const d = new Date(t);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (sameDay) return `今日 ${hm}`;
  return `${d.getFullYear() !== now.getFullYear() ? d.getFullYear() + '/' : ''}${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

export function Library({ onOpen, onNew, onSample, onSettings }: Props) {
  const [docs, setDocs] = useState<DocMeta[] | null>(null);
  const [menu, setMenu] = useState<DocMeta | null>(null);
  const sync = useStore(syncStatus);
  const upd = useStore(updateStore);

  const refresh = () => listDocs().then(setDocs);
  useEffect(() => {
    void refresh();
    // 同期でノートが増えたり変わったりしたら、一覧を描き直す
    return onIndexChange(() => { void refresh(); });
  }, []);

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
        {/* 同期・バックアップ・更新は設定の画面へ。新しい版があれば青い点、同期に問題があれば赤い点 */}
        <button
          class="icon-btn lib-gear"
          aria-label={['設定', upd.available ? '（新しいバージョンがあります）' : '', sync.phase === 'error' ? '（同期に問題があります）' : ''].join('')}
          onClick={onSettings}
        >
          ⚙
          {upd.available && <span class="gear-dot update" aria-hidden="true" />}
          {sync.phase === 'error' && <span class="gear-dot alert" aria-hidden="true" />}
        </button>
      </header>

      <div class="lib-actions">
        <button class="btn big primary" onClick={onNew}>＋ 新しいノート</button>
        <button class="btn big" onClick={onSample}>サンプルを開く</button>
      </div>

      {isMemoryOnly() && (
        <div class="notice warn">この画面では端末に保存できません（プライベートブラウズなど）。閉じる前に、設定（⚙）の「バックアップ」から書き出してください。</div>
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
