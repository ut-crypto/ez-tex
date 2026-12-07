// 設定の画面：端末どうしの同期（アカウント）と、バックアップの書き出し・読み込み
import { useRef } from 'preact/hooks';
import { exportBackup, importBackup, saveFile } from '../storage';
import { toast } from '../state';
import { SyncCard } from './SyncPanel';

function backupName(): string {
  const d = new Date();
  return `ez-tex-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
}

export function Settings({ onBack }: { onBack: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);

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
    } catch (e) {
      toast((e as Error).message);
    }
  };

  return (
    <div class="screen settings">
      <header class="topbar">
        <button class="icon-btn" aria-label="ノート一覧に戻る" onClick={onBack}>‹</button>
        <div class="topbar-title">設定</div>
      </header>
      <div class="settings-body">
        <SyncCard />

        <section class="set-card" aria-label="バックアップ">
          <h2>バックアップ</h2>
          <p class="set-text">ノートはこの端末の中に自動で保存されます。ファイルとして手元に残したいときや、同期を使わずに別の端末へ移すときは、ここから書き出して、移した先で読み込んでください。</p>
          <div class="set-actions">
            <button class="btn" onClick={exportAll}>すべて書き出す</button>
            <button class="btn" onClick={() => fileRef.current?.click()}>読み込む</button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(e) => {
              const f = (e.target as HTMLInputElement).files?.[0];
              if (f) void importFile(f);
              (e.target as HTMLInputElement).value = '';
            }} />
          </div>
          <p class="hint">1つのノートだけを書き出すときは、ノート一覧の「⋯」から選べます。</p>
        </section>
      </div>
    </div>
  );
}
