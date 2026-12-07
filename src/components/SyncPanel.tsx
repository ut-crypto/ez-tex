// ノート一覧に出す「同期」のカードと、ログインの画面
import { useState } from 'preact/hooks';
import { syncStatus } from '../sync/state';
import { resetPassword, signInWithEmail, signInWithGoogle, signOutSync, signUpWithEmail, syncNow } from '../sync';
import { useStore, toast, confirmDialog } from '../state';
import { Seg, Sheet } from './ui';

function hm(t: number | null): string {
  if (!t) return '';
  const d = new Date(t);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function isIOSStandalone(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function SyncCard() {
  const st = useStore(syncStatus);
  const [sheet, setSheet] = useState(false);
  if (st.phase === 'unconfigured') return null;

  let body;
  if (st.phase === 'loading') {
    body = <p class="sync-text">同期を準備しています…</p>;
  } else if (!st.user) {
    body = (
      <>
        <p class="sync-text">ログインすると、スマホと PC など、ほかの端末でも同じノートを使えます。</p>
        <button class="btn primary" onClick={() => setSheet(true)}>ログインして同期</button>
      </>
    );
  } else {
    const who = st.user.name || st.user.email || 'ログイン中';
    const status = {
      syncing: '同期しています…',
      synced: `同期済み（${hm(st.lastSyncedAt)}）`,
      offline: 'オフライン：つながったら自動で同期します',
      error: st.error ?? '同期できませんでした',
    }[st.phase as 'syncing' | 'synced' | 'offline' | 'error'] ?? '';
    body = (
      <>
        <p class="sync-text"><span class={`sync-dot ${st.phase}`} aria-hidden="true" />{status}</p>
        <p class="sync-who">{who}</p>
        <div class="sync-actions">
          <button class="btn small" disabled={st.phase === 'syncing'} onClick={() => void syncNow()}>今すぐ同期</button>
          <button class="btn small ghost" onClick={() => setSheet(true)}>アカウント</button>
        </div>
      </>
    );
  }
  return (
    <section class="sync-card" aria-label="同期">
      <h2>端末どうしの同期</h2>
      {body}
      {sheet && <AccountSheet onClose={() => setSheet(false)} />}
    </section>
  );
}

function AccountSheet({ onClose }: { onClose: () => void }) {
  const st = useStore(syncStatus);
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [working, setWorking] = useState(false);

  if (st.user) {
    return (
      <Sheet title="アカウント" onClose={onClose}>
        <p>{st.user.name ? `${st.user.name}（${st.user.email ?? ''}）` : st.user.email}</p>
        <p class="hint">ログイン方法：{st.user.provider === 'google.com' ? 'Google' : 'メールアドレス'}</p>
        <div class="menu-actions col">
          <button class="btn danger" onClick={async () => {
            if (!(await confirmDialog('ログアウトしますか？ この端末のノートは消えずに残ります（同期だけが止まります）。', 'ログアウト'))) return;
            await signOutSync();
            toast('ログアウトしました');
            onClose();
          }}>ログアウト</button>
        </div>
      </Sheet>
    );
  }

  const go = async (fn: () => Promise<unknown>, done: string) => {
    setErr('');
    setWorking(true);
    try {
      await fn();
      toast(done);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setWorking(false);
    }
  };

  const submit = (e: Event) => {
    e.preventDefault();
    if (mode === 'login') void go(() => signInWithEmail(email, password), 'ログインしました。同期を始めます');
    else void go(() => signUpWithEmail(email, password), '登録しました。同期を始めます');
  };

  return (
    <Sheet title="ログインして同期" onClose={onClose}>
      <p class="hint">同じアカウントでログインした端末どうしで、ノートが自動で同じになります。</p>
      <button class="btn wide google" disabled={working} onClick={() => void go(() => signInWithGoogle(), 'ログインしました。同期を始めます')}>
        <span class="g-mark" aria-hidden="true">G</span> Google でログイン
      </button>
      {isIOSStandalone() && <p class="hint">ホーム画面から開いたアプリでは、Google のログイン画面が開けないことがあります。そのときはメールアドレスでログインしてください。</p>}
      <div class="or"><span>またはメールアドレスで</span></div>
      <Seg value={mode} options={[['login', 'ログイン'], ['signup', '新しく登録']]} onChange={(v) => { setMode(v as 'login' | 'signup'); setErr(''); }} />
      <form class="login-form" onSubmit={submit}>
        <label>メールアドレス
          <input class="input" type="email" inputMode="email" autoComplete="email" autocapitalize="off" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} required />
        </label>
        <label>パスワード{mode === 'signup' && '（6文字以上）'}
          <input class="input" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={6} value={password} onInput={(e) => setPassword((e.target as HTMLInputElement).value)} required />
        </label>
        {err && <p class="form-error" role="alert">{err}</p>}
        <button class="btn primary wide" type="submit" disabled={working}>{working ? '処理しています…' : mode === 'login' ? 'ログイン' : '登録して同期をはじめる'}</button>
      </form>
      {mode === 'login' && (
        <button class="btn ghost small" disabled={working} onClick={() => {
          if (!email.trim()) { setErr('パスワードを再設定するメールアドレスを入れてください'); return; }
          void go(() => resetPassword(email), 'パスワード再設定のメールを送りました');
        }}>パスワードを忘れたとき</button>
      )}
    </Sheet>
  );
}
