// Claude の専用アカウントで、許可された人のノートを読み、「追加の依頼」を届ける道具（使い方は CLAUDE.md）。
//   node scripts/helper.mjs setup                      専用アカウントを作る（なければ作り直し、public/helper.json も書き換える）
//   node scripts/helper.mjs users                      許可してくれた人（このアプリの持ち主には「★持ち主」と付く）
//   node scripts/helper.mjs notes <uid>                ノートの一覧
//   node scripts/helper.mjs pull <uid> <ノートid> <保存先.json>
//   node scripts/helper.mjs preview <ノート.json> <依頼.json> <画像の保存先フォルダ>
//   node scripts/helper.mjs send <uid> <ノートid> <依頼.json>
//   node scripts/helper.mjs results <uid>              届いたかどうか（--clean で済んだものを消す）
// ログイン情報はリポジトリの外（~/.config/ez-tex-helper/）に置く。EZTEX_EMULATOR=1 で手元のエミュレーターを使う。
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Node の fetch は、指定しないとプロキシの設定を使わない
if (process.env.HTTPS_PROXY && !process.env.NODE_USE_ENV_PROXY) {
  try {
    execFileSync(process.execPath, process.argv.slice(1), { stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' } });
    process.exit(0);
  } catch (e) { process.exit(e.status ?? 1); }
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EMU = process.env.EZTEX_EMULATOR === '1';
const cfgText = readFileSync(join(ROOT, 'src/firebase-config.ts'), 'utf8');
const KEY = EMU ? 'demo-key' : /apiKey: '([^']+)'/.exec(cfgText)[1];
const PROJECT = EMU ? 'demo-ez-tex' : /projectId: '([^']+)'/.exec(cfgText)[1];
const AUTH = `${EMU ? 'http://127.0.0.1:9099/' : 'https://'}identitytoolkit.googleapis.com/v1/accounts`;
const STORE = `${EMU ? 'http://127.0.0.1:8085' : 'https://firestore.googleapis.com'}/v1/projects/${PROJECT}/databases/(default)/documents`;
const CRED = join(homedir(), '.config/ez-tex-helper', EMU ? 'emulator.json' : 'account.json');

async function http(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { 'content-type': 'application/json', ...opts.headers } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} ${(Array.isArray(j) ? j[0] : j)?.error?.message ?? ''}`);
  return j;
}

let session = null;
async function login() {
  if (session) return session;
  if (!existsSync(CRED)) throw new Error('専用アカウントの情報がありません（setup が必要です）');
  const { email, password } = JSON.parse(readFileSync(CRED, 'utf8'));
  const r = await http(`${AUTH}:signInWithPassword?key=${KEY}`, { method: 'POST', body: JSON.stringify({ email, password, returnSecureToken: true }) });
  return (session = { uid: r.localId, token: r.idToken });
}
async function store(path, opts = {}) {
  const { token } = await login();
  return http(STORE + path, { ...opts, headers: { authorization: `Bearer ${token}` } });
}

const dec = (v) => ('integerValue' in v ? Number(v.integerValue) : v.doubleValue ?? v.stringValue ?? v.booleanValue ?? null);
const enc = (v) => (typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'boolean' ? { booleanValue: v } : { stringValue: String(v) });
const read = (d) => ({ _id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields ?? {}).map(([k, v]) => [k, dec(v)])) });
async function list(path) {
  const out = [];
  let page = '';
  do {
    const r = await store(`${path}?pageSize=100${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`);
    out.push(...(r.documents ?? []).map(read));
    page = r.nextPageToken ?? '';
  } while (page);
  return out;
}
const HELPER_FILE = join(ROOT, 'public/helper.json');
const when = (t) => new Date(t).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });

const cmds = {
  async setup() {
    if (existsSync(CRED)) { console.log('もうあります。uid:', (await login()).uid); return; }
    const email = `claude-helper-${randomBytes(6).toString('hex')}@example.com`;
    const password = randomBytes(24).toString('base64url');
    const r = await http(`${AUTH}:signUp?key=${KEY}`, { method: 'POST', body: JSON.stringify({ email, password, returnSecureToken: true }) });
    mkdirSync(dirname(CRED), { recursive: true, mode: 0o700 });
    writeFileSync(CRED, JSON.stringify({ email, password, uid: r.localId }));
    chmodSync(CRED, 0o600);
    console.log('作りました。uid:', r.localId);
    if (!EMU) {
      const h = JSON.parse(readFileSync(HELPER_FILE, 'utf8'));
      writeFileSync(HELPER_FILE, JSON.stringify({ ...h, uid: r.localId, n: h.n + 1 }, null, 2) + '\n');
      console.log('public/helper.json を書き換えました。main に入れて公開すると、持ち主がアプリを開いたときに許可が引き継がれます');
    }
  },
  async users() {
    const { uid } = await login();
    const r = await store(':runQuery', {
      method: 'POST',
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'grants' }], where: { fieldFilter: { field: { fieldPath: 'helper' }, op: 'EQUAL', value: { stringValue: uid } } } } }),
    });
    const rows = r.filter((x) => x.document).map((x) => read(x.document));
    if (!rows.length) console.log('まだ誰も許可していません');
    const { owner } = JSON.parse(readFileSync(HELPER_FILE, 'utf8'));
    for (const g of rows) console.log(`${g._id}  ${createHash('sha256').update(g._id).digest('hex') === owner ? '★持ち主' : 'ほかの人（開かない）'}  ${when(g.at)}`);
  },
  async notes(uid) {
    for (const d of (await list(`/users/${uid}/docs`)).filter((x) => !x.deleted).sort((a, b) => b.updatedAt - a.updatedAt)) console.log(`${d._id}  ${when(d.updatedAt)}  ${d.title}`);
  },
  async pull(uid, id, out) {
    const d = read(await store(`/users/${uid}/docs/${id}`));
    writeFileSync(out, JSON.stringify({ ...JSON.parse(d.body), id, title: d.title, updatedAt: d.updatedAt, createdAt: d.createdAt }, null, 1));
    console.log(`${d.title} → ${out}（${when(d.updatedAt)} の版）`);
  },
  async send(uid, id, file) {
    const body = JSON.parse(readFileSync(file, 'utf8'));
    // 二度届いても重ならないよう、入れるブロックには先に番号を付けておく
    const mark = (b) => { b.id ??= 'c' + Date.now().toString(36) + randomBytes(5).toString('hex'); b.children?.forEach(mark); };
    body.ops?.forEach((o) => o.blocks?.forEach(mark));
    const text = JSON.stringify(body);
    if (Buffer.byteLength(text) > 1_000_000) throw new Error('大きすぎます（1MB まで）。画像を小さくしてください');
    const r = await store(`/users/${uid}/inbox`, { method: 'POST', body: JSON.stringify({ fields: { docId: enc(id), body: enc(text), at: enc(Date.now()), status: enc('pending') } }) });
    console.log('届けました：', r.name.split('/').pop());
  },
  async results(uid, flag) {
    const rows = (await list(`/users/${uid}/inbox`)).sort((a, b) => a.at - b.at);
    for (const x of rows) console.log(`${x._id}  ${when(x.at)}  ${{ pending: 'まだ受け取られていない', claimed: '反映中', done: `済み（${x.result}）` }[x.status]}`);
    if (!rows.length) console.log('依頼はありません');
    if (flag === '--clean') for (const x of rows.filter((r) => r.status === 'done')) await store(`/users/${uid}/inbox/${x._id}`, { method: 'DELETE' });
  },
  /** 届ける前に、反映した後の紙面を本物のアプリの部品で描いて画像にする */
  async preview(noteFile, bodyFile, outDir) {
    const { createServer } = await import('vite');
    const req = createRequire(join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'x.js'));
    const { chromium } = req('playwright');
    const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 5199 } });
    await server.listen();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1000, height: 1300 }, deviceScaleFactor: 2 });
      page.on('pageerror', (e) => console.log('エラー:', e.message));
      await page.goto(server.resolvedUrls.local[0]);
      await page.waitForSelector('.library');
      const r = await page.evaluate(async ({ note, body }) => {
        const [{ applyOps }, { normalizeDoc }, { saveDoc }] = await Promise.all([import('/src/inbox.ts'), import('/src/model.ts'), import('/src/storage.ts')]);
        const res = applyOps(normalizeDoc(note), body.ops ?? []);
        const after = JSON.stringify(res.doc);
        const blank = document.createElement('canvas').toDataURL('image/png');
        for (const b of res.doc.blocks) if (b.type === 'image' && b.src.startsWith('img:')) b.src = blank;
        await saveDoc(res.doc);
        location.hash = '#/p/' + res.doc.id;
        return { added: res.added.length, missed: res.missed, after };
      }, { note: JSON.parse(readFileSync(noteFile, 'utf8')), body: JSON.parse(readFileSync(bodyFile, 'utf8')) });
      await page.waitForSelector('.pages .page');
      await page.waitForTimeout(800);
      mkdirSync(outDir, { recursive: true });
      writeFileSync(resolve(outDir, 'after.json'), r.after);
      const pages = page.locator('.pages .page');
      const n = await pages.count();
      for (let i = 0; i < n; i++) await pages.nth(i).screenshot({ path: resolve(outDir, `page-${i + 1}.png`) });
      console.log(`入れた数 ${r.added}・場所が見つからない ${r.missed}・読めない数式 ${await page.locator('.pages .tex-error').count()}・${n}ページ → ${outDir}`);
    } finally {
      await browser.close();
      await server.close();
    }
  },
};

const [cmd, ...args] = process.argv.slice(2);
if (!cmds[cmd]) { console.log('使い方は CLAUDE.md を見てください：', Object.keys(cmds).join(' / ')); process.exit(1); }
await cmds[cmd](...args).catch((e) => { console.error('失敗:', e.message); process.exit(1); });
process.exit(0);
