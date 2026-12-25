// 設定の画面の「Claude からの追加」：Claude の専用アカウントに、ノートを読む・追加を届ける許可を出す／取り消す
import { useState } from 'preact/hooks';
import { grantHelper, revokeHelper } from '../sync';
import { helperGranted, syncStatus } from '../sync/state';
import { confirmDialog, toast, useStore } from '../state';

export function HelperCard() {
  const st = useStore(syncStatus);
  const on = useStore(helperGranted);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [working, setWorking] = useState(false);
  if (st.phase === 'unconfigured') return null;

  const allow = async (e: Event) => {
    e.preventDefault();
    setErr('');
    setWorking(true);
    try {
      await grantHelper(code);
      setCode('');
      toast('許可しました');
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setWorking(false);
    }
  };

  const stop = async () => {
    if (!(await confirmDialog('Claude への許可を取り消しますか？ これまでに追加されたものは、そのまま残ります。', '取り消す', true))) return;
    try {
      await revokeHelper();
      toast('許可を取り消しました');
    } catch {
      toast('取り消せませんでした。通信を確かめてください');
    }
  };

  return (
    <section class="set-card" aria-label="Claude からの追加">
      <h2>Claude からの追加</h2>
      {!st.user ? (
        <p class="set-text">Claude とのチャットに写真を送ってノートへ自動で追加するには、先に上の「ログインして同期」からログインしてください。</p>
      ) : on ? (
        <>
          <p class="set-text"><span class="sync-dot synced" aria-hidden="true" />許可しています。チャットで頼んだ内容が、このアプリを開いているとき（または次に開いたとき）に入ります。</p>
          <div class="set-actions"><button class="btn" onClick={() => void stop()}>許可を取り消す</button></div>
        </>
      ) : (
        <>
          <p class="set-text">許可すると、Claude があなたのノートを読み、追加や直しを届けられるようになります。写真・図の画像は渡しません。Claude 側のアカウントが作り直されたときは、許可を自動で引き継ぎます。いつでも取り消せます。</p>
          <form class="helper-form" onSubmit={(e) => void allow(e)}>
            <input class="input" aria-label="合言葉" placeholder="チャットで伝えられた合言葉" autoComplete="off" autocapitalize="off" value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} required />
            <button class="btn primary" type="submit" disabled={working}>許可する</button>
          </form>
          {err && <p class="form-error" role="alert">{err}</p>}
        </>
      )}
    </section>
  );
}
