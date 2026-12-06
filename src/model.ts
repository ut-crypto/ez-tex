// 文書のデータモデル。文章系のフィールド（html）は rich.ts で定義した
// ごく小さな HTML の部分集合（太字・下線・波線・文中数式・改行のみ）で持つ。

export type ParaVariant = 'body' | 'plain' | 'center' | 'note';
export type HeadingLevel = 'title' | 'section' | 'sub';
export type ListStyle = 'bullet' | 'num' | 'paren' | 'roman' | 'circled';
export type BoxStyle = 'titled' | 'shaded' | 'frame';
export type SpaceStyle = 'blank' | 'lines' | 'box';
export type TagMode = 'none' | 'auto' | 'custom';

export interface HeadingBlock { id: string; type: 'heading'; level: HeadingLevel; numbered: boolean; html: string }
export interface ParaBlock { id: string; type: 'para'; variant: ParaVariant; html: string }
export interface MathBlock { id: string; type: 'math'; tex: string; tag: TagMode; tagText: string; align: 'center' | 'left' }
export interface ListBlock { id: string; type: 'list'; style: ListStyle; items: string[] }
export interface TableBlock { id: string; type: 'table'; rows: string[][]; headerRow: boolean; headerCol: boolean }
export interface SpaceBlock { id: string; type: 'space'; lines: number; style: SpaceStyle; label: string }
export interface RuleBlock { id: string; type: 'hr' }
export interface PageBreakBlock { id: string; type: 'pagebreak' }
export interface ColBreakBlock { id: string; type: 'colbreak' }

/** 枠の中に入れられるブロック（枠の入れ子はしない） */
export type InnerBlock = HeadingBlock | ParaBlock | MathBlock | ListBlock | TableBlock | SpaceBlock | RuleBlock;

export interface BoxBlock { id: string; type: 'box'; style: BoxStyle; title: string; children: InnerBlock[] }

export type Block = InnerBlock | BoxBlock | PageBreakBlock | ColBreakBlock;
export type BlockType = Block['type'];

export type Paper = 'A4' | 'B5';
export type FontFamily = 'mincho' | 'gothic';
export type FontSize = 'small' | 'normal' | 'large';

export interface DocSettings {
  paper: Paper;
  columns: 1 | 2;
  font: FontFamily;
  size: FontSize;
  /** 用紙上部に入れる見出し（左右）。空なら出さない */
  headerLeft: string;
  headerRight: string;
  pageNumbers: boolean;
}

export interface Doc {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  settings: DocSettings;
  blocks: Block[];
}

export interface DocMeta { id: string; title: string; updatedAt: number; createdAt: number }

export const DEFAULT_SETTINGS: DocSettings = {
  paper: 'A4',
  columns: 1,
  font: 'mincho',
  size: 'normal',
  headerLeft: '',
  headerRight: '',
  pageNumbers: true,
};

export function uid(): string {
  const r = (globalThis.crypto && 'randomUUID' in crypto) ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return Date.now().toString(36) + r;
}

export function makeBlock(type: BlockType): Block {
  const id = uid();
  switch (type) {
    case 'heading': return { id, type, level: 'section', numbered: true, html: '' };
    case 'para': return { id, type, variant: 'body', html: '' };
    case 'math': return { id, type, tex: '', tag: 'none', tagText: '', align: 'center' };
    case 'list': return { id, type, style: 'bullet', items: [''] };
    case 'table': return { id, type, rows: [['', '', ''], ['', '', ''], ['', '', '']], headerRow: true, headerCol: false };
    case 'space': return { id, type, lines: 4, style: 'box', label: '' };
    case 'hr': return { id, type };
    case 'pagebreak': return { id, type };
    case 'colbreak': return { id, type };
    case 'box': return { id, type, style: 'titled', title: '', children: [{ id: uid(), type: 'para', variant: 'plain', html: '' }] };
  }
}

export function newDoc(title = '無題のノート'): Doc {
  const now = Date.now();
  return {
    id: uid(),
    title,
    createdAt: now,
    updatedAt: now,
    settings: { ...DEFAULT_SETTINGS },
    blocks: [{ id: uid(), type: 'heading', level: 'title', numbered: false, html: '' }, makeBlock('para')],
  };
}

/** ブロックの id を振り直したコピー（複製用） */
export function cloneBlock<T extends Block>(b: T): T {
  const c = structuredClone(b) as T;
  c.id = uid();
  if (c.type === 'box') c.children = c.children.map((x) => cloneBlock(x));
  return c;
}

/** 古いデータや壊れたデータを読み込んでも落ちないように整える */
export function normalizeDoc(raw: unknown): Doc {
  const d = (raw ?? {}) as Partial<Doc>;
  const base = newDoc(typeof d.title === 'string' ? d.title : '無題のノート');
  return {
    id: typeof d.id === 'string' && d.id ? d.id : base.id,
    title: base.title,
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : base.createdAt,
    updatedAt: typeof d.updatedAt === 'number' ? d.updatedAt : base.updatedAt,
    settings: { ...DEFAULT_SETTINGS, ...(d.settings ?? {}) },
    blocks: Array.isArray(d.blocks) ? (d.blocks.filter((b) => b && typeof b === 'object' && 'type' in b) as Block[]) : base.blocks,
  };
}

export const BLOCK_LABELS: Record<BlockType, string> = {
  heading: '見出し',
  para: '文章',
  math: '数式',
  list: '箇条書き',
  table: '表',
  box: '枠',
  space: '余白・解答欄',
  hr: '区切り線',
  pagebreak: '改ページ',
  colbreak: '段替え',
};

/** 数式ブロックの式番号を文書の順に ①②… と割り当てる */
export function computeTags(blocks: Block[]): Map<string, string> {
  const map = new Map<string, string>();
  let n = 0;
  const visit = (b: Block) => {
    if (b.type === 'math') {
      if (b.tag === 'auto') map.set(b.id, circled(++n));
      else if (b.tag === 'custom' && b.tagText.trim()) map.set(b.id, b.tagText.trim());
    } else if (b.type === 'box') b.children.forEach(visit);
  };
  blocks.forEach(visit);
  return map;
}

/** 番号付き見出しの番号（1始まり） */
export function computeSectionNumbers(blocks: Block[]): Map<string, number> {
  const map = new Map<string, number>();
  let n = 0;
  for (const b of blocks) if (b.type === 'heading' && b.level === 'section' && b.numbered) map.set(b.id, ++n);
  return map;
}

export function circled(n: number): string {
  if (n >= 1 && n <= 20) return String.fromCodePoint(0x2460 + n - 1);
  if (n >= 21 && n <= 35) return String.fromCodePoint(0x3251 + n - 21);
  if (n >= 36 && n <= 50) return String.fromCodePoint(0x32b1 + n - 36);
  return `(${n})`;
}

export function listMarker(style: ListStyle, i: number): string {
  const n = i + 1;
  switch (style) {
    case 'bullet': return '・';
    case 'num': return `${n}.`;
    case 'paren': return `(${n})`;
    case 'roman': return `(${toRoman(n).toLowerCase()})`;
    case 'circled': return circled(n);
  }
}

function toRoman(n: number): string {
  const t: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let s = '';
  for (const [v, r] of t) while (n >= v) { s += r; n -= v; }
  return s;
}
