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

export const BOX = ['titled', 'legend', 'shaded', 'problem', 'frame', 'bold', 'dashed'] as const;
export const HEAD = ['section', 'sub', 'band', 'tag', 'title'] as const;
export const LIST = ['bullet', 'num', 'paren', 'roman', 'circled'] as const;
export const SPACE = ['blank', 'lines', 'box'] as const;
export const SIZE = ['xs', 's', 'm', 'l', 'xl'] as const;
/** 枠の中には入れられない種類 */
export const OUTER = ['box', 'pagebreak', 'colbreak'] as const;
export const KINDS = ['text', 'note', 'math', 'box', 'heading', 'list', 'table', 'rule', 'space', 'pagebreak', 'colbreak'] as const;

export type Raw = Record<string, unknown>;

/** 二度届いても重ならないよう、番号は先に付けておく */
export const newId = () => 'c' + Date.now().toString(36) + crypto.randomUUID().replace(/-/g, '').slice(0, 10);

const int = (v: unknown, min: number, max: number, what: string, where: string) => {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw new InputError(`${where}: ${what} は ${min}〜${max} の整数にしてください`);
  return v as number;
};
const flag = (v: unknown, what: string, where: string) => {
  if (typeof v !== 'boolean') throw new InputError(`${where}: ${what} は true か false にしてください`);
  return v;
};

/** 種類ごとに使える見た目の指定。書かれているものだけを、アプリの項目に直す（追加と書き換えで共通） */
const LOOKS: Partial<Record<Block['type'], Record<string, (v: unknown, where: string) => Raw>>> = {
  para: {
    indent: (v, w) => ({ indent: int(v, 0, MAX_INDENT, 'indent', w) }),
    size: (v, w) => ({ size: pick(v, SIZE, 'm', w) }),
    mark: (v, w) => ({ mark: flag(v, 'mark', w) }),
    align: (v, w) => ({ variant: pick(v, ['left', 'center'], 'left', w) === 'center' ? 'center' : 'plain' }),
  },
  list: {
    indent: (v, w) => ({ indent: int(v, 0, MAX_INDENT, 'indent', w) }),
    size: (v, w) => ({ size: pick(v, SIZE, 'm', w) }),
    style: (v, w) => ({ style: pick(v, LIST, 'bullet', w) }),
  },
  math: {
    align: (v, w) => ({ align: pick(v, ['left', 'center'], 'left', w) }),
    number: (v, w) => {
      if (typeof v !== 'string') throw new InputError(`${w}: number は文字で入れてください（auto / none / (*) など）`);
      const t = v.trim();
      return t === 'auto' ? { tag: 'auto', tagText: '' } : t === 'none' || !t ? { tag: 'none', tagText: '' } : { tag: 'custom', tagText: t.slice(0, 20) };
    },
  },
  heading: {
    level: (v, w) => { const level = pick(v, HEAD, 'section', w); return { level, numbered: level === 'section' }; },
    numbered: (v, w) => ({ numbered: flag(v, 'numbered', w) }),
  },
  table: {
    header_row: (v, w) => ({ headerRow: flag(v, 'header_row', w) }),
    header_col: (v, w) => ({ headerCol: flag(v, 'header_col', w) }),
  },
  box: {
    style: (v, w) => ({ style: pick(v, BOX, 'titled', w) }),
    sub: (v, w) => ({ sub: rich(v, `${w} の出典`) }),
  },
  space: {
    style: (v, w) => ({ style: pick(v, SPACE, 'blank', w) }),
    lines: (v, w) => ({ lines: int(v, 1, 40, 'lines', w) }),
    label: (v, w) => { if (typeof v !== 'string') throw new InputError(`${w}: label は文字で入れてください`); return { label: v }; },
  },
  image: {
    width: (v, w) => ({ width: int(v, 10, 100, 'width', w) }),
    align: (v, w) => ({ align: pick(v, ['left', 'center', 'right'], 'center', w) }),
    cover: (v, w) => ({ cover: flag(v, 'cover', w) }),
  },
};
const LOOK_KEYS = ['indent', 'size', 'mark', 'align', 'style', 'number', 'level', 'numbered', 'header_row', 'header_col', 'sub', 'lines', 'label', 'width', 'cover', 'span'] as const;

export function looks(type: Block['type'], r: Raw, where: string, inBox: boolean): Raw {
  const set: Raw = {};
  for (const k of LOOK_KEYS) {
    const v = r[k];
    if (v === undefined || v === null) continue;
    if (k === 'span') {
      if (inBox || type === 'pagebreak' || type === 'colbreak') throw new InputError(`${where}: span（全幅）は、枠の外のブロックだけに使えます`);
      set.span = flag(v, 'span', where);
      continue;
    }
    const f = LOOKS[type]?.[k];
    if (!f) throw new InputError(`${where}: この種類のブロックに ${k} は使えません`);
    Object.assign(set, f(v, where));
  }
  return set;
}

/** チャットから来た書き方を、アプリのブロックにする */
export function toBlock(r: Raw, where: string, inBox = false): Block {
  const b = content(r, where, inBox);
  // 補足は中央寄せにできない（文章に変わってしまうため）
  if (r.kind === 'note' && r.align) throw new InputError(`${where}: note に align は使えません`);
  return { ...b, ...looks(b.type, r, where, inBox) } as Block;
}

function content(r: Raw, where: string, inBox: boolean): Block {
  const id = newId();
  if (inBox && (OUTER as readonly unknown[]).includes(r?.kind)) throw new InputError(`${where}: 枠の中に ${String(r.kind)} は入れられません`);
  switch (r?.kind) {
    case 'text': return { ...makeBlock('para'), id, variant: 'plain', html: rich(r.text, where) } as Block;
    case 'note': return { ...makeBlock('para'), id, variant: 'note', html: rich(r.text, where) } as Block;
    case 'math': return { ...makeBlock('math'), id, tex: mathTex(r.tex, where), align: 'left' } as Block;
    case 'heading': return { ...makeBlock('heading'), id, html: rich(r.text, where) } as Block;
    case 'space': return { ...makeBlock('space'), id } as Block;
    case 'pagebreak': case 'colbreak': return { ...makeBlock(r.kind), id } as Block;
    case 'list': {
      if (!Array.isArray(r.items) || !r.items.length) throw new InputError(`${where}: items がありません`);
      return { ...makeBlock('list'), id, items: r.items.map((x, i) => rich(x, `${where} の項目${i + 1}`)) } as Block;
    }
    case 'table': {
      if (!Array.isArray(r.rows) || !r.rows.length || !r.rows.every(Array.isArray)) throw new InputError(`${where}: rows がありません`);
      const rows = r.rows as unknown[][];
      if (rows.some((x) => x.length !== rows[0].length)) throw new InputError(`${where}: 表の列の数がそろっていません`);
      return { ...makeBlock('table'), id, rows: rows.map((x, i) => x.map((c, j) => rich(String(c ?? ''), `${where} の${i + 1}行${j + 1}列`))) } as Block;
    }
    case 'rule': return { ...makeBlock('hr'), id } as Block;
    case 'box': {
      if (!Array.isArray(r.blocks) || !r.blocks.length) throw new InputError(`${where}: 枠の中身（blocks）がありません`);
      return {
        ...makeBlock('box'), id, title: rich(r.title ?? '', `${where} の題`),
        children: r.blocks.map((b, i) => toBlock(b as Raw, `${where} の中の${i + 1}番目`, true) as InnerBlock),
      } as Block;
    }
    default: throw new InputError(`${where}: kind は ${KINDS.join(' / ')} のどれかです`);
  }
}

const SIZE_NAME = { xs: '特小', s: '小', m: '', l: '大', xl: '特大' } as const;
/** ふつうと違う見た目だけを短く書く */
function lookText(b: Block): string {
  const t: string[] = [];
  if ('indent' in b && b.indent) t.push(`字下げ${b.indent}`);
  if ('size' in b && b.size && SIZE_NAME[b.size]) t.push(`文字${SIZE_NAME[b.size]}`);
  if ('span' in b && b.span) t.push('全幅');
  if (b.type === 'para' && b.variant === 'center') t.push('中央');
  if (b.type === 'para' && b.variant === 'note' && b.mark !== undefined) t.push(b.mark ? '▶あり' : '▶なし');
  if (b.type === 'math' && b.tag !== 'none') t.push(`式番号 ${b.tag === 'auto' ? '自動' : b.tagText}`);
  if (b.type === 'heading' && b.level === 'section' && !b.numbered) t.push('番号なし');
  if (b.type === 'image' && b.cover) t.push('表紙・1ページ全面');
  return t.length ? `(${t.join('・')})` : '';
}

/** ノートを、ブロックの番号つきの文字にする。brief なら見出しと枠の題だけ。show で出すブロックを選べる（章の番号はノート全体で数える） */
export function outline(blocks: Block[], { brief = false, show = () => true }: { brief?: boolean; show?: (b: Block) => boolean } = {}): string {
  const nums = computeSectionNumbers(blocks);
  const out: string[] = [];
  const line = (b: Block, pad: string) => {
    const at = `${pad}[${b.id}] `;
    const ind = lookText(b);
    if (brief && b.type !== 'heading' && b.type !== 'box' && b.type !== 'image' && b.type !== 'pagebreak' && b.type !== 'colbreak') return;
    const body = (s: string) => toText(s).replace(/\n/g, `\n${pad}    `);
    switch (b.type) {
      case 'heading': out.push(`${at}heading(${b.level})${ind}${nums.has(b.id) ? ` 第${nums.get(b.id)}章` : ''}: ${body(b.html)}`); break;
      case 'para': out.push(`${at}${b.variant === 'note' ? 'note' : 'text'}${ind}: ${body(b.html)}`); break;
      case 'math': out.push(`${at}math(${b.align})${ind}: ${b.tex}`); break;
      case 'list': out.push(`${at}list(${b.style})${ind}:`, ...b.items.map((x, i) => `${pad}    ${listMarker(b.style, i)} ${body(x)}`)); break;
      case 'table': out.push(`${at}table${ind}:`, ...b.rows.map((r) => `${pad}    | ${r.map(body).join(' | ')} |`)); break;
      case 'box': out.push(`${at}box(${b.style})${ind}: ${body(b.title)}${b.sub ? `（${body(b.sub)}）` : ''}`); if (!brief) b.children.forEach((c) => line(c, pad + '  ')); break;
      case 'image': out.push(`${at}写真・図${ind}${b.caption ? `: ${body(b.caption)}` : ''}（中身は見えません）`); break;
      case 'space': out.push(`${at}space(${b.style})${ind} ${b.lines}行 ${b.label}`); break;
      case 'pagebreak': out.push(`${at}pagebreak（ここで改ページ）`); break;
      case 'colbreak': out.push(`${at}colbreak（ここで次の段へ）`); break;
      default: out.push(`${at}rule`);
    }
  };
  blocks.filter(show).forEach((b) => line(b, ''));
  return out.join('\n');
}
