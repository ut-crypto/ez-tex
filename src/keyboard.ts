// 数式入力用の画面キーボード（MathLive の仮想キーボードの配列定義）
// 高校〜大学初年の数学でよく使うものを、日本語の説明つきで並べる。
// latex に #@（直前の文字または選択範囲）, #0（選択範囲か空欄）, #?（空欄）を使うと、そこが入力欄になる。
//
// 各行は中央揃えで並ぶので、行ごとの幅（キー幅の合計）がそろっていないと列がずれる。
// そのため、すべての行をちょうど「キー10個分」の幅にしている（rowWidth で確認できる）。
import type { VirtualKeyboardLayout } from 'mathlive';

type Key = Record<string, unknown> | string;
const half = '[separator-5]';
const gap = '[separator]';
const gap2 = '[separator-20]';
// 標準の削除キーは幅 1.5 なので、1 にそろえる
const BK: Key = { label: '[backspace]', width: 1 };
const L = '[left]';
const R = '[right]';

// 入力欄つきの型（f(□) など）や長い命令は、ラベルを小さめにして狭い画面でも重ならないようにする
const isWide = (latex: string) => /#[@0?]|\\begin|\\(lim|sum|int|left|log|dfrac|mathrm|overrightarrow|overline|widetilde)/.test(latex) && latex !== '\\int';
const k = (latex: string, aside?: string, variants?: (string | Record<string, unknown>)[], extra: Record<string, unknown> = {}): Key => ({
  latex,
  ...(isWide(latex) ? { class: 'small' } : {}),
  ...(aside ? { aside } : {}),
  ...(variants ? { variants } : {}),
  ...extra,
});
const w2 = (key: Key): Key => ({ ...(key as Record<string, unknown>), width: 2 });
const cmd = (label: string, command: string, aside?: string): Key => ({ label, command, class: 'action small', width: 2, ...(aside ? { aside } : {}) });

const numeric: VirtualKeyboardLayout = {
  id: 'jp-num',
  label: '123',
  rows: [
    [k('x', undefined, ['y', 'z', 't', 'r', 's', 'n', 'k', 'm', 'p', 'q']), k('y', undefined, ['z', 'u', 'v', 'w', 'X', 'Y']), half, '[7]', '[8]', '[9]', k('\\div'), half, k('\\frac{#@}{#?}', '分数', ['\\dfrac{#@}{#?}', '\\frac{1}{#?}']), k('\\sqrt{#0}', 'ルート', ['\\sqrt[#?]{#0}']), BK],
    [k('a', undefined, ['b', 'c', 'd', 'k', 'l', 'm', 'A', 'B', 'C']), k('b', undefined, ['c', 'd', 'p', 'q']), half, '[4]', '[5]', '[6]', k('\\times', undefined, ['\\cdot']), half, k('#@^{2}', '2乗', ['#@^{3}', '#@^{-1}', "#@'"]), k('#@^{#?}', '累乗'), k('#@_{#?}', '添字')],
    ['[(]', '[)]', half, '[1]', '[2]', '[3]', k('-'), half, k('\\pm', undefined, ['\\mp']), k('\\pi'), k('\\theta', undefined, ['\\alpha', '\\beta', '\\varphi'])],
    [k('<', undefined, ['\\leqq', '\\le', '\\neq']), k('>', undefined, ['\\geqq', '\\ge']), half, '[0]', '[.]', k('='), k('+'), half, k(',', undefined, [';', ':']), L, R],
  ],
};

const functions: VirtualKeyboardLayout = {
  id: 'jp-func',
  label: '関数',
  rows: [
    [k('\\sin', undefined, ['\\sin^{2}', '\\sin^{-1}']), k('\\cos', undefined, ['\\cos^{2}', '\\cos^{-1}']), k('\\tan', undefined, ['\\tan^{2}', '\\tan^{-1}']), k('\\log', undefined, ['\\log_{10}', '\\ln']), k('\\log_{#?}#0', '底'), k('e'), k('e^{#?}', '指数'), k('\\infty'), k('\\to'), BK],
    [k('\\lim_{#?\\to #?}', '極限', ['\\lim_{x\\to\\infty}', '\\lim_{x\\to 0}', '\\lim_{n\\to\\infty}', '\\lim_{h\\to 0}']), k('\\sum_{#?}^{#?}', '和', ['\\sum_{k=1}^{n}']), k('\\int_{#?}^{#?}', '定積分', ['\\iint']), k('\\int', '不定積分'), k('\\,dx', undefined, ['\\,dt', '\\,dy', '\\,d\\theta', '\\,du']), k('\\left[#0\\right]_{#?}^{#?}', '代入'), k('f(#?)', undefined, ['g(#?)', 'h(#?)', 'F(#?)']), k("f'(#?)", '導関数', ["f''(#?)", "y'", "y''"]), k('\\dfrac{d}{dx}', '微分', ['\\dfrac{dy}{dx}', '\\dfrac{d^{2}y}{dx^{2}}', '\\dfrac{dx}{dt}']), k('!', '階乗')],
    [k('{}_{#?}\\mathrm{C}_{#?}', '組合せ'), k('{}_{#?}\\mathrm{P}_{#?}', '順列'), k('\\left|#0\\right|', '絶対値'), k('\\left(#0\\right)', '大きい()'), k('\\left\\{#0\\right\\}', '{ }'), k('\\left[#0\\right]', '[ ]'), k('\\theta'), k('\\pi'), k('\\alpha'), k('\\beta')],
    [k('x'), k('y'), k('n'), k('k'), k('t'), k('a'), k('b'), k('='), L, R],
  ],
};

const symbols: VirtualKeyboardLayout = {
  id: 'jp-sym',
  label: '記号',
  rows: [
    [k('\\leqq', undefined, ['\\le']), k('\\geqq', undefined, ['\\ge']), k('\\neq'), k('\\fallingdotseq', 'ほぼ等しい', ['\\approx', '\\simeq']), k('\\equiv', '合同'), k('\\propto', '比例'), k('^{\\circ}', '度'), k('\\cdots', undefined, ['\\ldots', '\\vdots', '\\ddots']), k('\\infty'), BK],
    [k('\\Rightarrow', undefined, ['\\Leftarrow', '\\Longrightarrow']), k('\\Leftrightarrow', undefined, ['\\iff']), k('\\to', undefined, ['\\leftarrow', '\\mapsto', '\\longrightarrow']), k('\\therefore', 'ゆえに'), k('\\because', 'なぜなら'), k('\\in', undefined, ['\\ni']), k('\\notin'), k('\\subset', undefined, ['\\subseteq', '\\supset', '\\supseteq']), k('\\cap'), k('\\cup')],
    [k('\\emptyset', '空集合', ['\\varnothing']), k('\\overline{#0}', '補集合'), k('\\angle', '角'), k('\\triangle', '三角形'), k('\\perp', '垂直'), k('/\\!/', '平行', ['\\parallel']), k('\\backsim', '相似'), k('\\forall', 'すべて'), k('\\exists', '存在'), k('\\%')],
    [k('!'), k('|'), k(':'), k(';'), k('='), k('<'), k('>'), k(','), L, R],
  ],
};

const structure: VirtualKeyboardLayout = {
  id: 'jp-struct',
  label: '行列',
  rows: [
    [w2(k('\\begin{cases}#?\\\\#?\\end{cases}', '場合分け')), w2(k('\\begin{aligned}#?&=#?\\\\&=#?\\end{aligned}', '式変形')), w2(k('\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}', '行列')), w2(k('\\begin{pmatrix}#?\\\\#?\\end{pmatrix}', '成分')), w2(k('\\begin{vmatrix}#?&#?\\\\#?&#?\\end{vmatrix}', '行列式'))],
    [k('\\overrightarrow{#0}', 'ベクトル'), k('\\vec{#0}', 'ベクトル'), k('\\overline{#0}', '線分・共役'), k('\\dot{#0}', '循環小数'), k('\\hat{#0}'), k('\\widetilde{#0}'), { label: '空白', insert: '\\quad', class: 'small' }, { label: '小空白', insert: '\\,', class: 'small' }, gap, BK],
    [cmd('行＋', 'addRowAfter', '行を追加'), cmd('列＋', 'addColumnAfter', '列を追加'), cmd('行－', 'removeRow', '行を削除'), cmd('列－', 'removeColumn', '列を削除'), gap2],
    [gap2, gap, '[up]', '[down]', L, R, gap, gap2],
  ],
};

const g = (latex: string, upper?: string): Key => (upper ? { latex, shift: upper, variants: [upper] } : { latex });
const greek: VirtualKeyboardLayout = {
  id: 'jp-greek',
  label: 'αℝ',
  rows: [
    [g('\\alpha'), g('\\beta'), g('\\gamma', '\\Gamma'), g('\\delta', '\\Delta'), g('\\varepsilon'), g('\\zeta'), g('\\eta'), g('\\theta', '\\Theta'), g('\\kappa'), g('\\lambda', '\\Lambda')],
    [g('\\mu'), g('\\nu'), g('\\xi', '\\Xi'), g('\\pi', '\\Pi'), g('\\rho'), g('\\sigma', '\\Sigma'), g('\\tau'), g('\\varphi', '\\Phi'), g('\\chi'), g('\\omega', '\\Omega')],
    [g('\\Delta'), g('\\Sigma'), g('\\Omega'), g('\\Gamma'), g('\\Theta'), g('\\Lambda'), g('\\Phi'), g('\\Pi'), g('\\phi'), g('\\epsilon')],
    // 白抜きの文字（数の集合）：自然数・整数・有理数・実数・複素数
    [k('\\mathbb{N}', '自然数'), k('\\mathbb{Z}', '整数'), k('\\mathbb{Q}', '有理数'), k('\\mathbb{R}', '実数'), k('\\mathbb{C}', '複素数'), gap2, L, R, BK],
  ],
};

const CUSTOM = [numeric, functions, symbols, structure, greek];
export const LAYOUTS = [numeric, functions, symbols, structure, 'alphabetic', greek] as const;

const NAMED_WIDTH: Record<string, number> = { '[separator-5]': 0.5, '[separator-15]': 1.5, '[separator-20]': 2, '[separator-50]': 5, '[backspace]': 1.5, '[shift]': 1.5 };
/** 1行の幅（キー何個分か）。すべて 10 になっていれば列がそろう */
export function rowWidth(row: readonly Key[]): number {
  return row.reduce<number>((a, key) => a + (typeof key === 'string' ? (NAMED_WIDTH[key] ?? 1) : ((key.width as number | undefined) ?? 1)), 0);
}
/** 自作の配列の、各行の幅の一覧（確認用） */
export function layoutWidths(): Record<string, number[]> {
  return Object.fromEntries(CUSTOM.map((l) => [String(l.id), ('rows' in l ? l.rows : []).map((r) => rowWidth(r as Key[]))]));
}

// ---- PC 用の「記号パレット」 ----
// PC では画面キーボードを出さず、物理キーボードで打てないもの（分数・ルート・積分・≦・ギリシャ文字など）
// だけをボタンで並べる。key は、そのまま PC のキーボードでも打てる書き方（MathLive の入力ショートカット）。
export interface PaletteItem { tex?: string; cmd?: string; label?: string; name: string; key?: string }
export interface PaletteGroup { id: string; label: string; items: PaletteItem[] }

export const PALETTE: PaletteGroup[] = [
  {
    id: 'struct', label: '分数・ルートなど', items: [
      { tex: '\\frac{#@}{#?}', name: '分数', key: '/' },
      { tex: '#@^{#?}', name: '累乗', key: '^' },
      { tex: '#@^{2}', name: '2乗' },
      { tex: '#@_{#?}', name: '添字', key: '_' },
      { tex: '\\sqrt{#0}', name: 'ルート', key: 'sqrt' },
      { tex: '\\sqrt[#?]{#0}', name: 'n乗根' },
      { tex: '\\left|#0\\right|', name: '絶対値' },
      { tex: '\\left(#0\\right)', name: '大きい( )' },
      { tex: '\\left\\{#0\\right\\}', name: '{ }' },
      { tex: '\\left[#0\\right]', name: '[ ]' },
      { tex: '\\overrightarrow{#0}', name: 'ベクトル' },
      { tex: '\\overline{#0}', name: '上線・補集合' },
      { tex: '{}_{#?}\\mathrm{C}_{#?}', name: '組合せ' },
      { tex: '{}_{#?}\\mathrm{P}_{#?}', name: '順列' },
      { tex: '\\dot{#0}', name: '循環小数' },
      { tex: '\\quad', label: '空白', name: '空白' },
    ],
  },
  {
    id: 'calc', label: '関数・微積', items: [
      { tex: '\\sin', name: 'sin', key: 'sin' },
      { tex: '\\cos', name: 'cos', key: 'cos' },
      { tex: '\\tan', name: 'tan', key: 'tan' },
      { tex: '\\log', name: 'log' },
      { tex: '\\log_{#?}#0', name: '底つき log', key: 'log' },
      { tex: 'e^{#?}', name: '指数' },
      { tex: '\\lim_{#?\\to #?}', name: '極限', key: 'lim' },
      { tex: '\\lim_{x\\to\\infty}', name: 'x→∞' },
      { tex: '\\sum_{#?}^{#?}', name: '和', key: 'sum' },
      { tex: '\\int_{#?}^{#?}', name: '定積分', key: 'int' },
      { tex: '\\int', name: '不定積分' },
      { tex: '\\,dx', name: 'dx', key: 'dx' },
      { tex: '\\,d\\theta', name: 'dθ' },
      { tex: '\\left[#0\\right]_{#?}^{#?}', name: '代入' },
      { tex: '\\dfrac{d}{dx}', name: '微分' },
      { tex: '\\dfrac{dy}{dx}', name: 'dy/dx' },
      { tex: '\\infty', name: '無限大', key: 'infty' },
    ],
  },
  {
    id: 'sym', label: '記号', items: [
      { tex: '\\leqq', name: '以下' },
      { tex: '\\geqq', name: '以上' },
      { tex: '\\neq', name: '等しくない', key: '!=' },
      { tex: '\\fallingdotseq', name: 'ほぼ等しい' },
      { tex: '\\equiv', name: '合同' },
      { tex: '\\pm', name: 'プラスマイナス', key: '+-' },
      { tex: '\\times', name: 'かける', key: 'xx' },
      { tex: '\\div', name: 'わる' },
      { tex: '\\cdot', name: '内積・積' },
      { tex: '\\propto', name: '比例' },
      { tex: '^{\\circ}', name: '度' },
      { tex: '\\cdots', name: '…' },
      { tex: '\\to', name: '矢印', key: '->' },
      { tex: '\\Rightarrow', name: 'ならば', key: '=>' },
      { tex: '\\Leftrightarrow', name: '同値', key: '<=>' },
      { tex: '\\therefore', name: 'ゆえに' },
      { tex: '\\because', name: 'なぜなら' },
      { tex: '\\in', name: '属する', key: 'in' },
      { tex: '\\notin', name: '属さない' },
      { tex: '\\subset', name: '部分集合' },
      { tex: '\\cap', name: '共通部分' },
      { tex: '\\cup', name: '和集合' },
      { tex: '\\emptyset', name: '空集合' },
      { tex: '\\angle', name: '角' },
      { tex: '\\triangle', name: '三角形' },
      { tex: '\\perp', name: '垂直' },
      { tex: '/\\!/', name: '平行' },
      { tex: '\\backsim', name: '相似' },
      { tex: '\\forall', name: 'すべての' },
      { tex: '\\exists', name: '存在する' },
    ],
  },
  {
    id: 'greek', label: 'ギリシャ文字・ℝ など', items: [
      ['alpha', 'α'], ['beta', 'β'], ['gamma', 'γ'], ['delta', 'δ'], ['varepsilon', 'ε'], ['theta', 'θ'], ['lambda', 'λ'], ['mu', 'μ'],
      ['pi', 'π'], ['rho', 'ρ'], ['sigma', 'σ'], ['tau', 'τ'], ['varphi', 'φ'], ['omega', 'ω'],
      ['Gamma', 'Γ'], ['Delta', 'Δ'], ['Theta', 'Θ'], ['Lambda', 'Λ'], ['Sigma', 'Σ'], ['Phi', 'Φ'], ['Omega', 'Ω'],
    ].map(([n, c]) => ({ tex: `\\${n}`, name: c, key: n } as PaletteItem)).concat(
      // 白抜きの文字（数の集合）。キーボードでは NN・ZZ・QQ・RR・CC と打っても入る
      [['N', '自然数'], ['Z', '整数'], ['Q', '有理数'], ['R', '実数'], ['C', '複素数']].map(([l, n]) => ({ tex: `\\mathbb{${l}}`, name: `${n}（${l}）`, key: l + l })),
    ),
  },
  {
    id: 'matrix', label: '場合分け・行列', items: [
      { tex: '\\begin{cases}#?\\\\#?\\end{cases}', name: '場合分け・連立' },
      { tex: '\\begin{aligned}#?&=#?\\\\&=#?\\end{aligned}', name: '式変形（＝をそろえる）' },
      { tex: '\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}', name: '行列' },
      { tex: '\\begin{pmatrix}#?\\\\#?\\end{pmatrix}', name: '成分' },
      { tex: '\\begin{vmatrix}#?&#?\\\\#?&#?\\end{vmatrix}', name: '行列式' },
      { cmd: 'addRowAfter', label: '行＋', name: '行を追加' },
      { cmd: 'addColumnAfter', label: '列＋', name: '列を追加' },
      { cmd: 'removeRow', label: '行－', name: '行を削除' },
      { cmd: 'removeColumn', label: '列－', name: '列を削除' },
    ],
  },
];

/** パレットのボタンに描く数式（入力欄の印 #@ #? #0 を □ にする） */
export function paletteLabelTex(tex: string): string {
  return tex.replace(/#[@?0]/g, '\\square');
}
