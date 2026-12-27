// Claude（許可した相手）から届いた「追加の依頼」を、ノートに反映する。
// ここは文書を書き換えるだけの部分で、受け取り（Firestore）は sync/engine.ts にある。
import { makeBlock, uid, type Block, type Doc, type DocSettings, type InnerBlock } from './model';
import { appendToBox, findBlock, insertAfter, isInnerType, locate, removeBlock, updateBlock } from './ops';
import { sanitize } from './rich';

export type InboxOp =
  /** after：このブロックの直後（null なら先頭）／before：直前／into：枠の中の末尾／どれもなければノートの末尾 */
  | { op: 'insert'; after?: string | null; before?: string; into?: string; blocks: Partial<Block>[] }
  /** 今あるブロックを、並びを保って動かす（場所の決め方は insert と同じ） */
  | { op: 'move'; ids: string[]; after?: string | null; before?: string; into?: string }
  /** 用紙の設定と、ノートの名前 */
  | { op: 'settings'; set?: Partial<DocSettings>; title?: string }
  /** was を付けると、その項目が今もそのとおりのときだけ書き換える。id が level:2 のものは「この版より古いアプリなら知らせる」しるし */
  | { op: 'patch'; id: string; set: Record<string, unknown>; was?: Record<string, unknown> }
  | { op: 'remove'; ids: string[] };

export interface InboxBody {
  /** 画面に出す短い説明（「2-3 ◯◯の扱い」など） */
  summary?: string;
  ops?: InboxOp[];
  /** 新しいノートを作るとき */
  newDoc?: Partial<Doc>;
}

export interface ApplyResult {
  doc: Doc;
  /** 入れたブロック（画面をそこへ動かすのに使う） */
  added: string[];
  /** 場所が見つからず末尾に入れた・書き換えられなかった数 */
  missed: number;
}

const RICH = ['html', 'title', 'sub', 'caption'] as const;

/** 届いた中身を、許可したタグだけに整える */
function cleanFields(o: Record<string, unknown>): Record<string, unknown> {
  const r = { ...o };
  for (const k of RICH) if (typeof r[k] === 'string') r[k] = sanitize(r[k] as string).replace(/ {2}/g, ' \u00a0'); // 半角空白2つは、そのままだと1つ分に縮む
  if (Array.isArray(r.items)) r.items = r.items.map((x) => sanitize(String(x)));
  if (Array.isArray(r.rows)) r.rows = r.rows.map((row) => (Array.isArray(row) ? row.map((x) => sanitize(String(x))) : []));
  if (Array.isArray(r.children)) r.children = cleanBlocks(r.children as Partial<Block>[]).filter(isInnerType);
  return r;
}

const TYPES = new Set(['heading', 'para', 'math', 'list', 'table', 'box', 'space', 'hr', 'pagebreak', 'colbreak', 'image']);

export function cleanBlocks(raw: Partial<Block>[]): Block[] {
  return raw
    .filter((b) => b && typeof b === 'object' && TYPES.has(String(b.type)))
    .map((b) => ({ ...makeBlock(b.type!), ...cleanFields(b as Record<string, unknown>), id: typeof b.id === 'string' && b.id ? b.id : uid() }) as Block);
}

/** 依頼の形の版。新しい操作を増やしたら上げる（古いアプリが黙って読み飛ばさないように、依頼の側で確かめる） */
const LEVEL = 3;

const CHOICES: { [K in keyof DocSettings]?: readonly DocSettings[K][] } = {
  paper: ['A4', 'B5'], columns: [1, 2], font: ['mincho', 'gothic'], size: ['small', 'normal', 'large'], frac: ['normal', 'large', 'xlarge'], pageNumber: ['none', 'bottom', 'top-left', 'top-outer'],
};
function cleanSettings(raw: Record<string, unknown>): Partial<DocSettings> {
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    const ok = CHOICES[k as keyof DocSettings] as readonly unknown[] | undefined;
    if (ok ? ok.includes(v) : k === 'footerRule' ? typeof v === 'boolean' : k === 'pageStart' ? Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 9999 : false) r[k] = v;
    else if ((k === 'headerLeft' || k === 'headerRight') && typeof v === 'string') r[k] = v.slice(0, 200);
  }
  return r as Partial<DocSettings>;
}

interface Place { after?: string | null; before?: string; into?: string }

/** ブロックを場所に置く。場所が見つからなければ null */
function placeAt(d: Doc, at: Place, blocks: Block[]): Doc | null {
  if (at.into) {
    const box = findBlock(d, at.into);
    if (box?.type !== 'box') return null;
    let ref = box.id; // 枠に入れられない種類は、枠の後ろに順に置く
    for (const b of blocks) { if (isInnerType(b)) d = appendToBox(d, box.id, b as InnerBlock); else { d = insertAfter(d, ref, b); ref = b.id; } }
    return d;
  }
  if (at.before) {
    const loc = locate(d, at.before);
    if (!loc) return null;
    if (loc.boxId && blocks.every(isInnerType)) {
      return updateBlock(d, loc.boxId, (b) => (b.type === 'box' ? { ...b, children: [...b.children.slice(0, loc.index), ...(blocks as InnerBlock[]), ...b.children.slice(loc.index)] } : b));
    }
    const i = loc.boxId ? d.blocks.findIndex((b) => b.id === loc.boxId) : loc.index;
    return { ...d, blocks: [...d.blocks.slice(0, i), ...blocks, ...d.blocks.slice(i)] };
  }
  if (at.after === null) return { ...d, blocks: [...blocks, ...d.blocks] };
  if (at.after) {
    if (!findBlock(d, at.after)) return null;
    let ref = at.after;
    for (const b of blocks) { d = insertAfter(d, ref, b); ref = b.id; }
    return d;
  }
  return { ...d, blocks: [...d.blocks, ...blocks] };
}

export function applyOps(doc: Doc, ops: InboxOp[]): ApplyResult {
  let d = doc;
  const added: string[] = [];
  let missed = 0;
  for (const op of ops) {
    if (op.op === 'insert') {
      // 同じ依頼を二度受け取っても、二重に入らないようにする
      const blocks = cleanBlocks(op.blocks ?? []).filter((b) => !findBlock(d, b.id));
      if (!blocks.length) continue;
      added.push(...blocks.map((b) => b.id));
      const next = placeAt(d, op, blocks);
      if (!next) missed++;
      d = next ?? placeAt(d, {}, blocks)!;
    } else if (op.op === 'move') {
      const blocks = (op.ids ?? []).map((id) => findBlock(d, id)).filter((b): b is Block => !!b);
      missed += (op.ids ?? []).length - blocks.length;
      if (!blocks.length) continue;
      // 場所が見つからない（または、動かすもの自身の中の）ときは動かさない
      const rest = blocks.reduce((x, b) => removeBlock(x, b.id), d);
      const next = placeAt(rest, op, blocks);
      if (!next) { missed++; continue; }
      d = next;
      added.push(...blocks.map((b) => b.id));
    } else if (op.op === 'settings') {
      const title = typeof op.title === 'string' ? op.title.trim().slice(0, 200) : '';
      d = { ...d, ...(title ? { title } : {}), settings: { ...d.settings, ...cleanSettings(op.set ?? {}) } };
    } else if (op.op === 'patch') {
      if (op.id.startsWith('level:')) { if (Number(op.id.slice(6)) > LEVEL) missed++; continue; }
      const cur = findBlock(d, op.id) as unknown as Record<string, unknown> | null;
      const same = cur && Object.entries(op.was ?? {}).every(([k, v]) => JSON.stringify(cur[k]) === JSON.stringify(v));
      if (!same) { missed++; continue; }
      const { id: _id, type: _type, ...set } = cleanFields(op.set);
      void _id; void _type;
      d = updateBlock(d, op.id, (b) => ({ ...b, ...set }) as Block);
    } else if (op.op === 'remove') {
      for (const id of op.ids ?? []) { if (findBlock(d, id)) d = removeBlock(d, id); else missed++; }
    } else missed++;
  }
  return { doc: d, added, missed };
}
