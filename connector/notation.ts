// チャットの Claude とやり取りするときの書き方（ふつうの文字）と、アプリの保存形式（小さな HTML）の変換。
//   $…$ 数式 ／ **太字** ／ __下線__ ／ ~~波線~~ ／ 改行
import { cleanTex, escapeHtml, MACROS } from '../src/math';
import type { Block, InnerBlock } from '../src/model';
import { computeSectionNumbers, listMarker, makeBlock, MAX_INDENT } from '../src/model';
import katex from 'katex';

export function toHtml(text: string): string {
  const math: string[] = [];
  const s = text.replace(/\$([^$]+)\$/g, (_, tex: string) => `\u0001${math.push(tex.trim()) - 1}\u0001`);
  return escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/gs, '<b>$1</b>')
    .replace(/__(.+?)__/gs, '<u>$1</u>')
    .replace(/~~(.+?)~~/gs, '<span class="wavy">$1</span>')
    .replace(/\r?\n/g, '<br>')
    .replace(/\u0001(\d+)\u0001/g, (_, i: string) => `<span class="m" data-tex="${escapeHtml(math[Number(i)])}"></span>`);
}

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

export function toText(html: string): string {
  const math: string[] = [];
  const s = html
    .replace(/<span class="m" data-tex="([^"]*)"><\/span>/g, (_, t: string) => `\u0001${math.push(unescape(t)) - 1}\u0001`)
    .replace(/<\/?b>/g, '**').replace(/<\/?u>/g, '__').replace(/<br>/g, '\n')
    .replace(/<span class="wavy">(.*?)<\/span>/gs, '~~$1~~')
    .replace(/<[^>]*>/g, '');
  return unescape(s).replace(/\u0001(\d+)\u0001/g, (_, i: string) => `$${math[Number(i)]}$`);
}

/** アプリで表示できない数式なら、その理由を返す */
export function texError(tex: string): string | null {
  try {
    (katex as unknown as { __parse: (t: string, o: object) => unknown }).__parse(cleanTex(tex), { throwOnError: true, strict: 'ignore', displayMode: true, macros: { ...MACROS } });
    return null;
  } catch (e) { return (e as Error).message.replace(/^KaTeX parse error: /, ''); }
}

export class InputError extends Error {}

function rich(text: unknown, where: string): string {
  if (typeof text !== 'string') throw new InputError(`${where}: 文字がありません`);
  if ((text.match(/\$/g)?.length ?? 0) % 2) throw new InputError(`${where}: $ の数が合いません（数式は $…$ で囲む）`);
  for (const m of text.matchAll(/\$([^$]+)\$/g)) {
    const err = texError(m[1]);
    if (err) throw new InputError(`${where}: 数式「${m[1]}」を表示できません（${err}）`);
  }
  return toHtml(text);
}
function mathTex(tex: unknown, where: string): string {
  if (typeof tex !== 'string' || !tex.trim()) throw new InputError(`${where}: tex がありません`);
  const t = tex.trim().replace(/^\$+|\$+$/g, '');
  const err = texError(t);
  if (err) throw new InputError(`${where}: 数式「${t}」を表示できません（${err}）`);
  return t;
}
function pick<T extends string>(v: unknown, ok: readonly T[], def: T, where: string): T {
  if (v === undefined || v === null) return def;
  if (!ok.includes(v as T)) throw new InputError(`${where}: 「${String(v)}」は使えません（${ok.join(' / ')}）`);
  return v as T;
}
const indentOf = (v: unknown) => { const n = Math.max(0, Math.min(MAX_INDENT, Math.round(Number(v) || 0))); return n ? { indent: n } : {}; };

export const BOX = ['titled', 'legend', 'shaded', 'problem', 'frame', 'bold', 'dashed'] as const;
export const HEAD = ['section', 'sub', 'band', 'tag', 'title'] as const;
export const LIST = ['bullet', 'num', 'paren', 'roman', 'circled'] as const;
export const KINDS = ['text', 'note', 'math', 'box', 'heading', 'list', 'table', 'rule'] as const;

export type Raw = Record<string, unknown>;

/** 二度届いても重ならないよう、番号は先に付けておく */
export const newId = () => 'c' + Date.now().toString(36) + crypto.randomUUID().replace(/-/g, '').slice(0, 10);

/** チャットから来た書き方を、アプリのブロックにする */
export function toBlock(r: Raw, where: string, inBox = false): Block {
  const id = newId();
  switch (r?.kind) {
    case 'text': return { ...makeBlock('para'), id, variant: 'plain', html: rich(r.text, where), ...indentOf(r.indent) } as Block;
    case 'note': return { ...makeBlock('para'), id, variant: 'note', html: rich(r.text, where), ...indentOf(r.indent) } as Block;
    case 'math': return { ...makeBlock('math'), id, tex: mathTex(r.tex, where), align: pick(r.align, ['left', 'center'], 'left', where) } as Block;
    case 'heading': {
      const level = pick(r.level, HEAD, 'section', where);
      return { ...makeBlock('heading'), id, level, numbered: level === 'section', html: rich(r.text, where) } as Block;
    }
    case 'list': {
      if (!Array.isArray(r.items) || !r.items.length) throw new InputError(`${where}: items がありません`);
      return { ...makeBlock('list'), id, style: pick(r.style, LIST, 'bullet', where), items: r.items.map((x, i) => rich(x, `${where} の項目${i + 1}`)) } as Block;
    }
    case 'table': {
      if (!Array.isArray(r.rows) || !r.rows.length || !r.rows.every(Array.isArray)) throw new InputError(`${where}: rows がありません`);
      const rows = r.rows as unknown[][];
      if (rows.some((x) => x.length !== rows[0].length)) throw new InputError(`${where}: 表の列の数がそろっていません`);
      return { ...makeBlock('table'), id, headerRow: r.header_row !== false, rows: rows.map((x, i) => x.map((c, j) => rich(String(c ?? ''), `${where} の${i + 1}行${j + 1}列`))) } as Block;
    }
    case 'rule': return { ...makeBlock('hr'), id } as Block;
    case 'box': {
      if (inBox) throw new InputError(`${where}: 枠の中に枠は入れられません`);
      if (!Array.isArray(r.blocks) || !r.blocks.length) throw new InputError(`${where}: 枠の中身（blocks）がありません`);
      return {
        ...makeBlock('box'), id, style: pick(r.style, BOX, 'titled', where), title: rich(r.title ?? '', `${where} の題`),
        ...(typeof r.sub === 'string' ? { sub: rich(r.sub, `${where} の出典`) } : {}),
        children: r.blocks.map((b, i) => toBlock(b as Raw, `${where} の中の${i + 1}番目`, true) as InnerBlock),
      } as Block;
    }
    default: throw new InputError(`${where}: kind は ${KINDS.join(' / ')} のどれかです`);
  }
}

/** ノートを、ブロックの番号つきの文字にする */
export function outline(blocks: Block[]): string {
  const nums = computeSectionNumbers(blocks);
  const out: string[] = [];
  const line = (b: Block, pad: string) => {
    const at = `${pad}[${b.id}] `;
    const ind = 'indent' in b && b.indent ? `(字下げ${b.indent})` : '';
    const body = (s: string) => toText(s).replace(/\n/g, `\n${pad}    `);
    switch (b.type) {
      case 'heading': out.push(`${at}heading(${b.level})${nums.has(b.id) ? ` 第${nums.get(b.id)}章` : ''}: ${body(b.html)}`); break;
      case 'para': out.push(`${at}${b.variant === 'note' ? 'note' : 'text'}${ind}: ${body(b.html)}`); break;
      case 'math': out.push(`${at}math(${b.align}): ${b.tex}`); break;
      case 'list': out.push(`${at}list(${b.style})${ind}:`, ...b.items.map((x, i) => `${pad}    ${listMarker(b.style, i)} ${body(x)}`)); break;
      case 'table': out.push(`${at}table:`, ...b.rows.map((r) => `${pad}    | ${r.map(body).join(' | ')} |`)); break;
      case 'box': out.push(`${at}box(${b.style}): ${body(b.title)}${b.sub ? `（${body(b.sub)}）` : ''}`); b.children.forEach((c) => line(c, pad + '  ')); break;
      case 'image': out.push(`${at}写真・図${b.caption ? `: ${body(b.caption)}` : ''}（中身は見えません）`); break;
      case 'space': out.push(`${at}余白・解答欄 ${b.label}`); break;
      default: out.push(`${at}${b.type}`);
    }
  };
  blocks.forEach((b) => line(b, ''));
  return out.join('\n');
}
