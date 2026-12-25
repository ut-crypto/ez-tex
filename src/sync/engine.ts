// 端末どうしの同期（Firebase：ログインと Firestore）。
//
// ・ノートはこれまでどおり端末の中（IndexedDB）にあり、画面はそちらを使う。同期はその裏で、
//   端末の中と Firestore（users/{ユーザー}/docs/{ノート}）を突き合わせる。
// ・最後に同期したときの「こちらの更新時刻」と「向こうの更新時刻」を覚えておき、
//   どちらが変わったかで動きを決める。両方が変わっていたら（同じノートを2台で同時に変えた）、
//   新しい方を残し、もう一方は「（別の端末の版）」として別のノートで残す。
// ・送るときは取引（トランザクション）で、向こうが知らないうちに変わっていないか確かめる。
// ・写真・図は 1 件 1MB の上限があるので、ノートとは分けて小分けにして入れる（同じ画像は1回だけ）。
import { initializeApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import {
  connectAuthEmulator, createUserWithEmailAndPassword, getAuth, GoogleAuthProvider, onAuthStateChanged,
  sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signOut, type Auth, type User,
} from 'firebase/auth';
import {
  collection, connectFirestoreEmulator, deleteDoc as deleteRemote, doc, getDoc, getDocs, initializeFirestore, memoryLocalCache,
  onSnapshot, runTransaction, setDoc, writeBatch, type Firestore, type Unsubscribe,
} from 'firebase/firestore';
import { normalizeDoc, uid as newId, type Block, type Doc } from '../model';
import { deleteDoc, getMeta, listDocs, loadDoc, onLocalChange, saveDoc, setMeta } from '../storage';
import { applyOps, cleanBlocks, type InboxBody } from '../inbox';
import { emitSyncEvent, helperGranted, openEditor, patchStatus, syncStatus, type HelperUndo } from './state';

interface RemoteDoc { title: string; updatedAt: number; createdAt: number; deleted: boolean; body: string; v: number }
interface Known { r: number; l: number }
interface Meta { uid: string; known: Record<string, Known>; images: Record<string, true> }

const CHUNK = 900_000; // Firestore の 1 件あたりの上限（1MiB）より少し小さく

let app: FirebaseApp;
let auth: Auth;
let db: Firestore;
let user: User | null = null;
let meta: Meta | null = null;
let unsub: Unsubscribe | null = null;
let unsubInbox: Unsubscribe | null = null;
let emulating = false;
let queue: Promise<unknown> = Promise.resolve();
let busy = 0;
let failed = false;
const pending = new Set<string>();
let pushTimer = 0;
const imageCache = new Map<string, string>();

class Conflict extends Error { constructor(public remote: RemoteDoc) { super('conflict'); } }

// ---------------------------------------------------------------- 準備・ログイン

export function init(config: FirebaseOptions, emulator: boolean) {
  app = initializeApp(config);
  auth = getAuth(app);
  auth.languageCode = 'ja';
  db = initializeFirestore(app, { localCache: memoryLocalCache() });
  if (emulator) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8085);
    emulating = true;
  }
  onAuthStateChanged(auth, (u) => { void onUser(u); });
  onLocalChange((c) => {
    if (!user) return;
    pending.add(c.id);
    clearTimeout(pushTimer);
    pushTimer = window.setTimeout(() => run(flushPending), 1500);
  });
  window.addEventListener('online', () => { if (user) run(fullSync); });
  window.addEventListener('offline', () => { if (user) patchStatus({ phase: 'offline' }); });
  // アプリに戻ってきたときにも確かめる（ホーム画面アプリは裏で止まっていることがあるため）
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && user) run(fullSync);
    if (document.visibilityState === 'hidden' && user && pending.size) run(flushPending);
  });
}

async function onUser(u: User | null) {
  unsub?.();
  unsub = null;
  unsubInbox?.();
  unsubInbox = null;
  helperGranted.set(null);
  user = u;
  if (!u) {
    meta = null;
    patchStatus({ phase: 'signed-out', user: null, error: null });
    return;
  }
  patchStatus({
    user: { uid: u.uid, email: u.email, name: u.displayName, provider: u.providerData[0]?.providerId ?? 'password' },
    error: null,
  });
  const saved = await getMeta<Meta>('sync');
  meta = saved && saved.uid === u.uid ? saved : { uid: u.uid, known: {}, images: {} };
  run(fullSync);
  run(async () => { listen(); listenInbox(); });
  void checkHelper();
}

function authMessage(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  const map: Record<string, string> = {
    'auth/invalid-email': 'メールアドレスの形が正しくありません',
    'auth/missing-password': 'パスワードを入れてください',
    'auth/invalid-credential': 'メールアドレスかパスワードが違います',
    'auth/wrong-password': 'メールアドレスかパスワードが違います',
    'auth/user-not-found': 'このメールアドレスは登録されていません',
    'auth/email-already-in-use': 'このメールアドレスはもう登録されています。「ログイン」から入ってください',
    'auth/weak-password': 'パスワードは6文字以上にしてください',
    'auth/too-many-requests': '何度も失敗したため、しばらく待ってからやり直してください',
    'auth/network-request-failed': '通信できませんでした。ネットにつながっているか確かめてください',
    'auth/popup-closed-by-user': 'ログインの画面が閉じられました',
    'auth/cancelled-popup-request': 'ログインの画面が閉じられました',
    'auth/popup-blocked': 'ログインの画面を開けませんでした。Safari で開くか、メールアドレスでログインしてください',
    'auth/operation-not-supported-in-this-environment': 'この画面では Google のログインを開けません。Safari で開くか、メールアドレスでログインしてください',
    'auth/unauthorized-domain': 'このアドレスからのログインが許可されていません（Firebase の「承認済みドメイン」に追加が必要です）',
    'auth/operation-not-allowed': 'このログイン方法が Firebase で有効になっていません',
    'auth/configuration-not-found': 'Firebase のログイン機能がまだ有効になっていません（Authentication の「始める」が必要です）',
    'auth/internal-error': 'ログインの途中で問題が起きました。少し待ってからやり直してください',
  };
  return map[code] ?? `ログインできませんでした（${code || '不明なエラー'}）`;
}

async function wrap<T>(p: Promise<T>): Promise<T> {
  try { return await p; } catch (e) { throw new Error(authMessage(e)); }
}

export function signInGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return wrap(signInWithPopup(auth, provider));
}
export function signInEmail(email: string, password: string) { return wrap(signInWithEmailAndPassword(auth, email.trim(), password)); }
export function signUpEmail(email: string, password: string) { return wrap(createUserWithEmailAndPassword(auth, email.trim(), password)); }
export function resetPassword(email: string) { return wrap(sendPasswordResetEmail(auth, email.trim())); }
export async function signOutUser() {
  await run(flushPending);
  await signOut(auth);
}
export function syncNow() { return run(fullSync); }

// ---------------------------------------------------------------- 順番に実行する

function run(fn: () => Promise<unknown>): Promise<unknown> {
  busy++;
  if (syncStatus.get().phase !== 'offline' || navigator.onLine) patchStatus({ phase: 'syncing' });
  const p = queue.then(fn).then((v) => { failed = false; return v; });
  queue = p.catch(() => undefined).finally(() => {
    busy--;
    if (busy === 0) settle();
  });
  return p.catch((e) => { report(e); });
}

function settle() {
  if (!user) return;
  if (!navigator.onLine) { patchStatus({ phase: 'offline' }); return; }
  if (failed) return;
  patchStatus({ phase: 'synced', lastSyncedAt: Date.now(), error: null });
}

function report(e: unknown) {
  failed = true;
  const msg = (e as Error)?.message ?? String(e);
  if (!navigator.onLine || /offline|unavailable|network/i.test(msg)) { patchStatus({ phase: 'offline' }); return; }
  patchStatus({ phase: 'error', error: '同期できませんでした。しばらくしてから「今すぐ同期」を押してください' });
  console.error('[sync]', e);
}

let metaTimer = 0;
function saveMeta() {
  clearTimeout(metaTimer);
  metaTimer = window.setTimeout(() => { if (meta) void setMeta('sync', meta); }, 300);
}

// ---------------------------------------------------------------- 突き合わせ

const docsCol = () => collection(db, 'users', user!.uid, 'docs');
const docRef = (id: string) => doc(db, 'users', user!.uid, 'docs', id);
const imgRef = (hash: string, i: number) => doc(db, 'users', user!.uid, 'images', `${hash}_${i}`);

async function fullSync() {
  if (!user || !meta) return;
  if (!navigator.onLine) { patchStatus({ phase: 'offline' }); return; }
  const snap = await getDocs(docsCol());
  const remote = new Map<string, RemoteDoc>();
  snap.forEach((d) => remote.set(d.id, d.data() as RemoteDoc));
  // 1) 向こうの変更を取り込む
  for (const [id, r] of remote) await applyRemote(id, r);
  // 2) こちらの変更を送る（新しく作ったもの・変えたもの）
  const locals = await listDocs();
  const localIds = new Set(locals.map((m) => m.id));
  for (const m of locals) {
    const k = meta.known[m.id];
    const r = remote.get(m.id);
    if (!r || !k || m.updatedAt > k.l || (r.deleted && m.updatedAt > k.l)) await pushDoc(m.id);
  }
  // 3) こちらで消したもの（前回の同期では両方にあった）
  for (const id of Object.keys(meta.known)) {
    if (!localIds.has(id)) await pushDoc(id);
  }
  // pending は消さない：照合の途中で増えた変更（削除など）を取りこぼさないため。
  // 二度送っても、同じ内容で上書きするだけで害はない
  saveMeta();
}

function listen() {
  if (!user) return;
  unsub = onSnapshot(docsCol(), (snap) => {
    snap.docChanges().forEach((ch) => {
      if (ch.doc.metadata.hasPendingWrites) return;
      const id = ch.doc.id;
      const r = ch.doc.data() as RemoteDoc;
      run(() => applyRemote(id, r));
    });
  }, (e) => report(e));
}

async function flushPending() {
  const ids = [...pending];
  pending.clear();
  for (const id of ids) await pushDoc(id);
  saveMeta();
}

function editorDirty(id: string): boolean {
  const ed = openEditor.current;
  return !!ed && ed.id === id && ed.dirty();
}

/** 比べるとき：更新時刻やノートの id は除いて、中身だけで同じかどうか */
function sameContent(a: Doc, b: Doc): boolean {
  return a.title === b.title && JSON.stringify(a.settings) === JSON.stringify(b.settings) && JSON.stringify(a.blocks) === JSON.stringify(b.blocks);
}

function asCopy(d: Doc): Doc {
  const now = Date.now();
  return { ...d, id: newId(), title: `${d.title}（別の端末の版）`, createdAt: now, updatedAt: now };
}

async function applyRemote(id: string, r: RemoteDoc) {
  if (!user || !meta) return;
  const k = meta.known[id];
  if (k && r.updatedAt <= k.r) return; // 前回から向こうは変わっていない
  const L = await loadDoc(id);
  const localChanged = (d: Doc | undefined) => !!d && (!k || d.updatedAt > k.l || editorDirty(id));

  if (r.deleted) {
    if (!L) { delete meta.known[id]; saveMeta(); return; }
    if (k && localChanged(L)) return; // こちらで書き換えていたら残す（あとで送り直す）
    if (!k) return; // 一度も同期していないノートは消さない
    await deleteDoc(id, { fromSync: true });
    delete meta.known[id];
    saveMeta();
    emitSyncEvent({ type: 'remote-delete', id });
    return;
  }

  const R = await materialize(id, r, L);
  if (!L) {
    await saveDoc(R, { fromSync: true });
    meta.known[id] = { r: r.updatedAt, l: R.updatedAt };
    saveMeta();
    emitSyncEvent({ type: 'remote-update', id });
    return;
  }
  if (sameContent(L, R)) {
    meta.known[id] = { r: r.updatedAt, l: L.updatedAt };
    saveMeta();
    return;
  }
  if (k && !localChanged(L)) {
    await saveDoc(R, { fromSync: true });
    meta.known[id] = { r: r.updatedAt, l: R.updatedAt };
    saveMeta();
    emitSyncEvent({ type: 'remote-update', id });
    return;
  }
  // 両方で変わっている（または初めての同期で中身が違う）→ 新しい方を残し、もう一方を別のノートに
  if (R.updatedAt >= L.updatedAt) {
    const copy = asCopy(L);
    await saveDoc(copy); // こちらの版は新しいノートとして送られる
    await saveDoc(R, { fromSync: true });
    meta.known[id] = { r: r.updatedAt, l: R.updatedAt };
    saveMeta();
    emitSyncEvent({ type: 'remote-update', id });
    emitSyncEvent({ type: 'conflict', id, copyId: copy.id, title: L.title });
  } else {
    const copy = asCopy(R);
    await saveDoc(copy);
    meta.known[id] = { r: r.updatedAt, l: k?.l ?? 0 };
    saveMeta();
    await pushDoc(id); // こちらの版で上書きする
    emitSyncEvent({ type: 'conflict', id, copyId: copy.id, title: R.title });
  }
}

async function pushDoc(id: string) {
  if (!user || !meta) return;
  const L = await loadDoc(id);
  const k = meta.known[id];
  if (!L) {
    // こちらで削除した：向こうがその後で変わっていなければ「削除済み」の印を置く
    if (!k) return;
    try {
      await runTransaction(db, async (tx) => {
        const cur = await tx.get(docRef(id));
        if (cur.exists()) {
          const c = cur.data() as RemoteDoc;
          if (c.updatedAt > k.r && !c.deleted) throw new Conflict(c);
        }
        tx.set(docRef(id), { title: '', updatedAt: Date.now(), createdAt: 0, deleted: true, body: '', v: 1 } satisfies RemoteDoc);
      });
      delete meta.known[id];
      saveMeta();
    } catch (e) {
      if (!(e instanceof Conflict)) throw e;
      delete meta.known[id]; // 向こうで書き換えられていた → 消さずに戻す
      await applyRemote(id, e.remote);
    }
    return;
  }
  const body = await dehydrate(L);
  try {
    await runTransaction(db, async (tx) => {
      const cur = await tx.get(docRef(id));
      if (cur.exists()) {
        const c = cur.data() as RemoteDoc;
        if (k) {
          // 前回の同期のあとで向こうが書き換えられていたら、上書きせずに突き合わせへ回す
          // （向こうで削除されていた場合は、こちらで書き換えた版で戻す）
          if (c.updatedAt > k.r && !c.deleted) throw new Conflict(c);
        } else if (!c.deleted && c.updatedAt > L.updatedAt) {
          throw new Conflict(c); // まだ同期したことがなく、向こうの方が新しい
        }
      }
      tx.set(docRef(id), { title: L.title, updatedAt: L.updatedAt, createdAt: L.createdAt, deleted: false, body, v: 1 } satisfies RemoteDoc);
    });
    meta.known[id] = { r: L.updatedAt, l: L.updatedAt };
    saveMeta();
  } catch (e) {
    if (!(e instanceof Conflict)) throw e;
    await applyRemote(id, e.remote);
  }
}

// ---------------------------------------------------------------- Claude からの追加
//
// 許可した相手（public/helper.json の専用アカウント）は users/{自分}/inbox に「追加の依頼」を置ける。それをこの端末が受け取り、
// 自分でノートに反映して、いつもの同期で送る。相手がノートを直接書き換えることはない。

interface InboxDoc { docId: string; body: string; at: number; status: 'pending' | 'claimed' | 'done'; by?: string; claimedAt?: number }
const CLAIM_MS = 60_000;
const INBOX_WAIT_MS = 3000;
const me = newId(); // この画面の印（2台が同時に受け取ったとき、片方だけが反映するため）

const grantRef = () => doc(db, 'grants', user!.uid);
const inboxCol = () => collection(db, 'users', user!.uid, 'inbox');

/** Claude の専用アカウント。uid は番号（秘密ではない）、n は何代目か（作り直すたびに増える） */
interface Helper { uid: string; n: number }
interface Grant { helper: string; code: string; at: number; n?: number }

/** アプリの更新を待たずに新しくできるよう、番号はアプリに埋め込まず、公開先のファイルから毎回読む */
async function loadHelper(): Promise<Helper | null> {
  try {
    const h = (emulating
      ? JSON.parse(localStorage.getItem('ez-tex:helper') ?? 'null')
      : await (await fetch('./helper.json', { cache: 'no-store' })).json()) as Helper | null;
    return h && /^[A-Za-z0-9]{10,128}$/.test(h.uid) && Number.isInteger(h.n) ? { uid: h.uid, n: h.n } : null;
  } catch { return null; }
}

async function checkHelper() {
  const u = user;
  try {
    const [g, helper] = await Promise.all([getDoc(grantRef()), loadHelper()]);
    if (user !== u) return;
    if (!g.exists()) { helperGranted.set(false); return; }
    const cur = g.data() as Grant;
    // 専用アカウントが作り直されていたら、許可を新しい方へ引き継ぐ（取り消してあれば記録がないので、ここには来ない）
    if (helper && helper.uid !== cur.helper && helper.n > (cur.n ?? 0)) {
      await setDoc(grantRef(), { ...cur, helper: helper.uid, n: helper.n } satisfies Grant);
    }
    if (user === u) helperGranted.set(true);
  } catch {
    if (user === u) helperGranted.set(false);
  }
}

export async function grantHelper(code: string) {
  if (!user) throw new Error('先にログインしてください');
  const helper = await loadHelper();
  if (!helper) throw new Error('許可できませんでした。通信を確かめてください');
  try {
    await setDoc(grantRef(), { helper: helper.uid, n: helper.n, code: code.trim(), at: Date.now() } satisfies Grant);
  } catch (e) {
    throw new Error((e as { code?: string }).code === 'permission-denied'
      ? 'Firebase のルールがまだ新しくなっていないようです（ルールを貼り替えて「公開」を押してください）'
      : '許可できませんでした。通信を確かめてください');
  }
  helperGranted.set(true);
}

export async function revokeHelper() {
  if (!user) return;
  await deleteRemote(grantRef());
  helperGranted.set(false);
}

function listenInbox() {
  if (!user) return;
  unsubInbox = onSnapshot(inboxCol(), (snap) => {
    snap.docChanges()
      .filter((ch) => ch.type !== 'removed' && (ch.doc.data() as InboxDoc).status === 'pending')
      .sort((a, b) => (a.doc.data() as InboxDoc).at - (b.doc.data() as InboxDoc).at)
      .forEach((ch) => {
        // そのノートを編集中の端末が先に受け取る（ほかの端末が先に反映すると、書きかけの版と分かれてしまうため）
        const wait = openEditor.current?.id === (ch.doc.data() as InboxDoc).docId ? 0 : INBOX_WAIT_MS;
        setTimeout(() => run(() => takeInbox(ch.doc.id)), wait);
      });
    // 途中で閉じられて止まったままの依頼は、もう一度受け取る
    snap.docs.forEach((d) => {
      const x = d.data() as InboxDoc;
      if (x.status === 'claimed' && x.by !== me && Date.now() - (x.claimedAt ?? 0) > CLAIM_MS) run(() => takeInbox(d.id));
    });
  }, (e) => console.error('[inbox]', e));
}

async function takeInbox(itemId: string) {
  if (!user || !meta) return;
  const ref = doc(db, 'users', user.uid, 'inbox', itemId);
  const item = await runTransaction(db, async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists()) return null;
    const x = s.data() as InboxDoc;
    if (x.status === 'done' || (x.status === 'claimed' && Date.now() - (x.claimedAt ?? 0) <= CLAIM_MS)) return null;
    tx.update(ref, { status: 'claimed', by: me, claimedAt: Date.now() });
    return x;
  });
  if (!item) return;
  const result = await applyInbox(item).catch((e) => { console.error('[inbox]', e); return 'error'; });
  await setDoc(ref, { docId: item.docId, body: '', at: item.at, status: 'done', by: me, doneAt: Date.now(), result });
}

async function applyInbox(item: InboxDoc): Promise<string> {
  const body = JSON.parse(item.body) as InboxBody;
  const summary = String(body.summary ?? '');
  const id = item.docId;
  if (body.newDoc) {
    if (await loadDoc(id)) return 'exists';
    const now = Date.now();
    const d = normalizeDoc({ ...body.newDoc, id, createdAt: now, updatedAt: now });
    d.blocks = cleanBlocks(d.blocks);
    await saveDoc(d);
    emitSyncEvent({ type: 'helper-added', id, title: d.title, summary, blockId: null, inEditor: false, missed: 0 });
    return 'ok';
  }
  const ops = body.ops ?? [];
  const ed = openEditor.current;
  if (ed && ed.id === id) {
    // 開いている編集画面に入れる（書きかけの内容を残したまま、「元に戻す」も効く）
    let res: ReturnType<typeof applyOps> | null = null;
    let title = '';
    ed.apply((d) => { res = applyOps(d, ops); title = d.title; return res.doc; });
    await ed.flush();
    const r = res as ReturnType<typeof applyOps> | null;
    emitSyncEvent({ type: 'helper-added', id, title, summary, blockId: r?.added[0] ?? null, inEditor: true, missed: r?.missed ?? 0 });
    return r?.missed ? `missed:${r.missed}` : 'ok';
  }
  const before = await loadDoc(id);
  if (!before) return 'no-doc';
  const r = applyOps(before, ops);
  if (r.doc !== before) {
    const next = { ...r.doc, updatedAt: Date.now() };
    await saveDoc(next);
    await setMeta('helper-undo:' + id, { before, after: next.updatedAt } satisfies HelperUndo);
  }
  emitSyncEvent({ type: 'helper-added', id, title: before.title, summary, blockId: r.added[0] ?? null, inEditor: false, missed: r.missed });
  return r.missed ? `missed:${r.missed}` : 'ok';
}

// ---------------------------------------------------------------- 写真・図

async function sha(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf).slice(0, 20), (b) => b.toString(16).padStart(2, '0')).join('');
}

function eachImage(blocks: Block[], fn: (b: Extract<Block, { type: 'image' }>) => void) {
  for (const b of blocks) {
    if (b.type === 'image') fn(b);
    else if (b.type === 'box') b.children.forEach((c) => { if (c.type === 'image') fn(c); });
  }
}

/** 送る形にする：画像は別に送り、ノートの中では「img:番号」に置き換える */
async function dehydrate(d: Doc): Promise<string> {
  const copy = structuredClone(d) as Doc;
  const jobs: Promise<void>[] = [];
  eachImage(copy.blocks, (b) => {
    if (!b.src.startsWith('data:')) return;
    const src = b.src;
    jobs.push(sha(src).then(async (h) => {
      b.src = 'img:' + h;
      imageCache.set(h, src);
      if (!meta!.images[h]) {
        const n = Math.ceil(src.length / CHUNK);
        const batch = writeBatch(db);
        for (let i = 0; i < n; i++) batch.set(imgRef(h, i), { d: src.slice(i * CHUNK, (i + 1) * CHUNK), n });
        await batch.commit();
        meta!.images[h] = true;
      }
    }));
  });
  await Promise.all(jobs);
  const { id: _id, ...rest } = copy;
  void _id;
  return JSON.stringify(rest);
}

/** 受け取った形から、端末の中のノートに戻す（画像を取りに行く） */
async function materialize(id: string, r: RemoteDoc, local: Doc | undefined): Promise<Doc> {
  let parsed: unknown = {};
  try { parsed = JSON.parse(r.body || '{}'); } catch { /* 壊れていたら空のノートとして扱う */ }
  const d = normalizeDoc({ ...(parsed as object), id, title: r.title, updatedAt: r.updatedAt, createdAt: r.createdAt });
  // 手元にある画像は取りに行かずに使う
  if (local) {
    const hs: Promise<void>[] = [];
    eachImage(local.blocks, (b) => { if (b.src.startsWith('data:')) hs.push(sha(b.src).then((h) => { imageCache.set(h, b.src); })); });
    await Promise.all(hs);
  }
  const jobs: Promise<void>[] = [];
  eachImage(d.blocks, (b) => {
    if (!b.src.startsWith('img:')) return;
    const h = b.src.slice(4);
    jobs.push(fetchImage(h).then((src) => { b.src = src; }));
  });
  await Promise.all(jobs);
  return d;
}

async function fetchImage(h: string): Promise<string> {
  const hit = imageCache.get(h);
  if (hit) return hit;
  const first = await getDoc(imgRef(h, 0));
  if (!first.exists()) return '';
  const { d, n } = first.data() as { d: string; n: number };
  const rest = await Promise.all(Array.from({ length: Math.max(0, n - 1) }, (_, i) => getDoc(imgRef(h, i + 1))));
  const src = d + rest.map((x) => (x.exists() ? (x.data() as { d: string }).d : '')).join('');
  imageCache.set(h, src);
  meta!.images[h] = true;
  return src;
}
