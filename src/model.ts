// 文書のデータモデル。文章系のフィールド（html）は rich.ts で定義した
// ごく小さな HTML の部分集合（太字・下線・波線・文中数式・改行のみ）で持つ。

export type ParaVariant = 'body' | 'plain' | 'center' | 'note';
/** title: タイトル / section: ❶番号付き見出し / sub: 小見出し / band: ■＋灰色の帯 / tag: タグ型（「(3)について」など） */
export type HeadingLevel = 'title' | 'section' | 'sub' | 'band' | 'tag';
export type ListStyle = 'bullet' | 'num' | 'paren' | 'roman' | 'circled';
/** titled: 黒い帯のタイトル / problem: 問題（灰色＋左の太線＋出典） / legend: 枠線上にタイトル（【改題】など）
 *  shaded: 網掛け / frame: 枠線 / bold: 太枠 / dashed: 点線 */
export type BoxStyle = 'titled' | 'problem' | 'legend' | 'shaded' | 'frame' | 'bold' | 'dashed';
export type SpaceStyle = 'blank' | 'lines' | 'box';
export type TagMode = 'none' | 'auto' | 'custom';

/** 2段組みのとき、段をまたいで全幅に置く（枠の中のブロックでは使わない） */
interface Spannable { span?: boolean }

export interface HeadingBlock extends Spannable { id: string; type: 'heading'; level: HeadingLevel; numbered: boolean; html: string }
/** 文章・箇条書きの見た目の調整：indent は字下げの段数（0〜4）、size は文字の大きさ */
export type TextSize = 'xs' | 's' | 'm' | 'l' | 'xl';
interface TextLook { indent?: number; size?: TextSize }
export const TEXT_SIZES: Record<TextSize, number> = { xs: 0.8, s: 0.9, m: 1, l: 1.15, xl: 1.3 };
export const MAX_INDENT = 4;

/** mark：補足の先頭の ▶ を出すか。決めていなければ、字下げしていないときだけ出す */
export interface ParaBlock extends Spannable, TextLook { id: string; type: 'para'; variant: ParaVariant; html: string; mark?: boolean }
export function noteMark(b: ParaBlock): boolean {
  return b.variant === 'note' && (b.mark ?? !(b.indent ?? 0));
}
export interface MathBlock extends Spannable { id: string; type: 'math'; tex: string; tag: TagMode; tagText: string; align: 'center' | 'left' }
export interface ListBlock extends Spannable, TextLook { id: string; type: 'list'; style: ListStyle; items: string[] }
export interface TableBlock extends Spannable { id: string; type: 'table'; rows: string[][]; headerRow: boolean; headerCol: boolean }
export interface SpaceBlock extends Spannable { id: string; type: 'space'; lines: number; style: SpaceStyle; label: string }
export interface RuleBlock extends Spannable { id: string; type: 'hr' }
/** 写真・図。src は縮小した画像の data URL、w/h はその画素数（縦横比に使う）、width は段の幅に対する %。
 *  cover にすると、1ページ全面に置く（表紙。ページ番号は付かず、数にも入れない） */
export interface ImageBlock extends Spannable { id: string; type: 'image'; src: string; w: number; h: number; width: number; align: 'left' | 'center' | 'right'; caption: string; cover?: boolean }
export interface PageBreakBlock { id: string; type: 'pagebreak' }
export interface ColBreakBlock { id: string; type: 'colbreak' }

/** 枠の中に入れられるブロック（枠の入れ子はしない） */
export type InnerBlock = HeadingBlock | ParaBlock | MathBlock | ListBlock | TableBlock | SpaceBlock | RuleBlock | ImageBlock;

/** sub は問題の枠の右上に小さく出す文字（出典など） */
export interface BoxBlock extends Spannable { id: string; type: 'box'; style: BoxStyle; title: string; sub?: string; children: InnerBlock[] }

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
  /** 文中の分数の大きさ（印刷のとき。独立した数式の分数は変えない） */
  frac: FracSize;
  /** 用紙上部に入れる見出し（左右）。空なら出さない */
  headerLeft: string;
  headerRight: string;
  /** ページ番号：なし／下中央／上の左／上の外側（見開きで左右交互） */
  pageNumber: PageNumberPos;
  /** 最初のページの番号 */
  pageStart: number;
  /** ページの下に横線を引く */
  footerRule: boolean;
}

/** 標準／1.2倍／1.44倍 */
export type FracSize = 'normal' | 'large' | 'xlarge';
export type PageNumberPos = 'none' | 'bottom' | 'top-left' | 'top-outer';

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
  pageNumber: 'bottom',
  pageStart: 1,
  footerRule: false,
  frac: 'normal',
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
    case 'image': return { id, type, src: '', w: 4, h: 3, width: 70, align: 'center', caption: '' };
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

/** 設定を整える（以前の「pageNumbers: true/false」も読めるようにする） */
function normalizeSettings(raw: unknown): DocSettings {
  const r = (raw ?? {}) as Partial<DocSettings> & { pageNumbers?: boolean };
  const s: DocSettings = { ...DEFAULT_SETTINGS, ...r };
  if (!('pageNumber' in r) && typeof r.pageNumbers === 'boolean') s.pageNumber = r.pageNumbers ? 'bottom' : 'none';
  if (!['none', 'bottom', 'top-left', 'top-outer'].includes(s.pageNumber)) s.pageNumber = 'bottom';
  s.pageStart = Number.isFinite(s.pageStart) ? Math.max(0, Math.min(9999, Math.round(s.pageStart))) : 1;
  delete (s as DocSettings & { pageNumbers?: boolean }).pageNumbers;
  return s;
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
    settings: normalizeSettings(d.settings),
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
  image: '写真・図',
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
