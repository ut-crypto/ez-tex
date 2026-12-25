// 設定の画面：端末どうしの同期（アカウント）と、バックアップの書き出し・読み込み
import { useRef } from 'preact/hooks';
import { exportBackup, importBackup, saveFile } from '../storage';
import { toast, useStore } from '../state';
import { applyUpdate, BUILD_TIME, checkForUpdate, updateStore } from '../pwa';
import { SyncCard } from './SyncPanel';
import { HelperCard } from './HelperCard';

function fmtTime(t: number | string | null): string {
  if (!t) return '';
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** アプリの更新：新しい版があれば、好きなときに読み込み直して入れる */
function UpdateCard() {
  const u = useStore(updateStore);
  return (
    <section class={`set-card ${u.available ? 'has-update' : ''}`} aria-label="アプリの更新">
      <h2>アプリの更新</h2>
      {!u.supported ? (
        <p class="set-text">この画面では更新を確かめられません（公開中のアプリで使えます）。</p>
      ) : u.available ? (
        <>
          <p class="set-text"><span class="upd-dot" aria-hidden="true" />新しいバージョンがあります。</p>
          <div class="set-actions">
            <button class="btn update" onClick={() => void applyUpdate()}>更新する（読み込み直す）</button>
          </div>
          <p class="hint">画面が一度読み込み直されます。ノートは自動で保存されているので消えません。</p>
        </>
      ) : (
        <>
          <p class="set-text">最新の状態です{u.lastChecked ? `（確認：${fmtTime(u.lastChecked)}）` : ''}。</p>
          <div class="set-actions">
            <button class="btn" disabled={u.checking} onClick={async () => {
              await checkForUpdate();
              if (!updateStore.get().available) toast('最新の状態です');
            }}>{u.checking ? '確かめています…' : '更新を確認'}</button>
          </div>
        </>
      )}
      <p class="hint">
        この版：{fmtTime(BUILD_TIME)}
        {u.supported && (u.offlineReady ? '　・オフラインでも使えます' : '　・オフラインの準備中')}
      </p>
    </section>
  );
}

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
        <UpdateCard />
        <SyncCard />
        <HelperCard />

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
