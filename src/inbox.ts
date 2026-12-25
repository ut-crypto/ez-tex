// Claude（許可した相手）から届いた「追加の依頼」を、ノートに反映する。
// ここは文書を書き換えるだけの部分で、受け取り（Firestore）は sync/engine.ts にある。
import { makeBlock, uid, type Block, type Doc, type InnerBlock } from './model';
import { appendToBox, findBlock, insertAfter, isInnerType, removeBlock, updateBlock } from './ops';
import { sanitize } from './rich';

export type InboxOp =
  /** after：このブロックの直後（null なら先頭）／before：直前／into：枠の中の末尾／どれもなければノートの末尾 */
  | { op: 'insert'; after?: string | null; before?: string; into?: string; blocks: Partial<Block>[] }
  /** was を付けると、その項目が今もそのとおりのときだけ書き換える */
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
  for (const k of RICH) if (typeof r[k] === 'string') r[k] = sanitize(r[k] as string);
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
      const box = op.into ? findBlock(d, op.into) : null;
      if (box?.type === 'box') {
        for (const b of blocks) d = isInnerType(b) ? appendToBox(d, box.id, b as InnerBlock) : insertAfter(d, box.id, b);
        continue;
      }
      if (op.after === null) { d = { ...d, blocks: [...blocks, ...d.blocks] }; continue; }
      const at = op.before ? d.blocks.findIndex((b) => b.id === op.before) : -1;
      if (at >= 0) { d = { ...d, blocks: [...d.blocks.slice(0, at), ...blocks, ...d.blocks.slice(at)] }; continue; }
      let ref = op.after && findBlock(d, op.after) ? op.after : null;
      if (!ref && (op.into || op.before || op.after)) missed++;
      for (const b of blocks) { d = insertAfter(d, ref, b); if (ref) ref = b.id; }
    } else if (op.op === 'patch') {
      const cur = findBlock(d, op.id) as unknown as Record<string, unknown> | null;
      const same = cur && Object.entries(op.was ?? {}).every(([k, v]) => JSON.stringify(cur[k]) === JSON.stringify(v));
      if (!same) { missed++; continue; }
      const { id: _id, type: _type, ...set } = cleanFields(op.set);
      void _id; void _type;
      d = updateBlock(d, op.id, (b) => ({ ...b, ...set }) as Block);
    } else if (op.op === 'remove') {
      for (const id of op.ids ?? []) { if (findBlock(d, id)) d = removeBlock(d, id); else missed++; }
    }
  }
  return { doc: d, added, missed };
}
