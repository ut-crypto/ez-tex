// 数式入力用の画面キーボード（MathLive の仮想キーボードの配列定義）
// 高校〜大学初年の数学でよく使うものを、日本語の説明つきで並べる。
// latex に #@（直前の文字または選択範囲）, #0（選択範囲か空欄）, #?（空欄）を使うと、そこが入力欄になる。
import type { VirtualKeyboardLayout } from 'mathlive';

type Key = Record<string, unknown> | string;
const sep = '[separator-5]';
// 入力欄つきの型（f(□) など）や長い命令は、ラベルを小さめにして狭い画面でも重ならないようにする
const isWide = (latex: string) => /#[@0?]|\\begin|\\(lim|sum|int|left|log|dfrac|mathrm|overrightarrow|overline|widetilde)/.test(latex) && latex !== '\\int';
const k = (latex: string, aside?: string, variants?: (string | Record<string, unknown>)[], extra: Record<string, unknown> = {}): Key => ({
  latex,
  ...(isWide(latex) ? { class: 'small' } : {}),
  ...(aside ? { aside } : {}),
  ...(variants ? { variants } : {}),
  ...extra,
});
const cmd = (label: string, command: string, aside?: string): Key => ({ label, command, class: 'action small', ...(aside ? { aside } : {}) });

const numeric: VirtualKeyboardLayout = {
  id: 'jp-num',
  label: '123',
  tooltip: '数字・基本',
  rows: [
    [k('x', undefined, ['y', 'z', 't', 'r', 's', 'n', 'k', 'm', 'p', 'q']), k('y', undefined, ['z', 'u', 'v', 'w', 'X', 'Y']), sep, '[7]', '[8]', '[9]', k('\\div'), sep, k('\\frac{#@}{#?}', '分数', ['\\dfrac{#@}{#?}', '\\frac{1}{#?}']), '[backspace]'],
    [k('a', undefined, ['b', 'c', 'd', 'k', 'l', 'm', 'A', 'B', 'C']), k('b', undefined, ['c', 'd', 'p', 'q']), sep, '[4]', '[5]', '[6]', k('\\times', undefined, ['\\cdot']), sep, k('#@^{2}', '2乗', ['#@^{3}', '#@^{-1}', "#@'"]), k('#@^{#?}', '累乗')],
    ['[(]', '[)]', sep, '[1]', '[2]', '[3]', k('-'), sep, k('\\sqrt{#0}', 'ルート', ['\\sqrt[#?]{#0}']), k('#@_{#?}', '添字')],
    [k(',', undefined, [';', ':']), k('<', undefined, ['>', '\\leqq', '\\geqq', '\\neq']), sep, '[0]', '[.]', k('='), k('+', undefined, ['\\pm', '\\mp']), sep, '[left]', '[right]'],
  ],
};

const functions: VirtualKeyboardLayout = {
  id: 'jp-func',
  label: '関数',
  tooltip: '三角関数・対数・微積分',
  rows: [
    [k('\\sin', undefined, ['\\sin^{2}', '\\sin^{-1}']), k('\\cos', undefined, ['\\cos^{2}', '\\cos^{-1}']), k('\\tan', undefined, ['\\tan^{2}', '\\tan^{-1}']), k('\\theta', undefined, ['\\alpha', '\\beta', '\\varphi', '\\phi']), k('\\pi'), sep, k('\\log', undefined, ['\\log_{10}', '\\ln']), k('\\log_{#?}#0', '底'), k('e'), k('e^{#?}', '指数')],
    [k('\\lim_{#?\\to #?}', '極限', ['\\lim_{x\\to\\infty}', '\\lim_{x\\to 0}', '\\lim_{n\\to\\infty}', '\\lim_{h\\to 0}']), k('\\sum_{#?}^{#?}', '和', ['\\sum_{k=1}^{n}']), k('\\int_{#?}^{#?}', '定積分', ['\\int', '\\iint']), k('\\int', '不定積分'), k('\\,dx', undefined, ['\\,dt', '\\,dy', '\\,d\\theta', '\\,du']), k('\\left[#0\\right]_{#?}^{#?}', '代入')],
    [k('f(#?)', undefined, ['g(#?)', 'h(#?)', 'F(#?)']), k("f'(#?)", '導関数', ["f''(#?)", "y'", "y''"]), k('\\dfrac{d}{dx}', '微分', ['\\dfrac{dy}{dx}', '\\dfrac{d^{2}y}{dx^{2}}', '\\dfrac{dx}{dt}']), k('\\infty'), k('\\to'), sep, k('{}_{#?}\\mathrm{C}_{#?}', '組合せ'), k('{}_{#?}\\mathrm{P}_{#?}', '順列'), k('!', '階乗')],
    [k('\\left|#0\\right|', '絶対値'), k('\\left(#0\\right)', '大きい()'), k('\\left\\{#0\\right\\}', '{ }'), k('\\left[#0\\right]', '[ ]'), sep, '[left]', '[right]', '[backspace]'],
  ],
};

const symbols: VirtualKeyboardLayout = {
  id: 'jp-sym',
  label: '記号',
  tooltip: '不等号・矢印・集合・図形',
  rows: [
    [k('\\leqq', undefined, ['\\le']), k('\\geqq', undefined, ['\\ge']), k('\\neq'), k('\\fallingdotseq', 'ほぼ等しい', ['\\approx', '\\simeq']), k('\\equiv', '合同'), k('\\propto', '比例'), k('^{\\circ}', '度'), k('\\cdots', undefined, ['\\ldots', '\\vdots', '\\ddots'])],
    [k('\\Rightarrow', undefined, ['\\Leftarrow', '\\Longrightarrow']), k('\\Leftrightarrow', undefined, ['\\iff']), k('\\to', undefined, ['\\leftarrow', '\\mapsto', '\\longrightarrow']), k('\\therefore', 'ゆえに'), k('\\because', 'なぜなら'), sep, k('\\in', undefined, ['\\notin', '\\ni']), k('\\subset', undefined, ['\\subseteq', '\\supset', '\\supseteq'])],
    [k('\\cap'), k('\\cup'), k('\\emptyset', '空集合', ['\\varnothing']), k('\\overline{#0}', '補集合'), sep, k('\\angle', '角'), k('\\triangle', '三角形'), k('\\perp', '垂直'), k('/\\!/', '平行', ['\\parallel']), k('\\backsim', '相似')],
    [k('!'), k('|'), k(':'), k('\\%'), sep, k('\\forall', undefined, ['\\exists']), sep, '[left]', '[right]', '[backspace]'],
  ],
};

const structure: VirtualKeyboardLayout = {
  id: 'jp-struct',
  label: '行列',
  tooltip: '場合分け・式変形・行列・ベクトル',
  rows: [
    [k('\\begin{cases}#?\\\\#?\\end{cases}', '場合分け'), k('\\begin{aligned}#?&=#?\\\\&=#?\\end{aligned}', '式変形'), k('\\begin{pmatrix}#?&#?\\\\#?&#?\\end{pmatrix}', '行列'), k('\\begin{pmatrix}#?\\\\#?\\end{pmatrix}', '成分'), k('\\begin{vmatrix}#?&#?\\\\#?&#?\\end{vmatrix}', '行列式')],
    [k('\\overrightarrow{#0}', 'ベクトル'), k('\\vec{#0}', 'ベクトル'), k('\\overline{#0}', '線分・共役'), k('\\dot{#0}', '循環小数'), k('\\hat{#0}'), k('\\widetilde{#0}')],
    [cmd('行＋', 'addRowAfter', '行を追加'), cmd('列＋', 'addColumnAfter', '列を追加'), cmd('行－', 'removeRow', '行を削除'), cmd('列－', 'removeColumn', '列を削除'), sep, { label: '空白', insert: '\\quad', class: 'small' }, { label: '小空白', insert: '\\,', class: 'small' }],
    ['[up]', '[down]', '[left]', '[right]', '[backspace]'],
  ],
};

const g = (latex: string, upper?: string): Key => (upper ? { latex, shift: upper, variants: [upper] } : { latex });
const greek: VirtualKeyboardLayout = {
  id: 'jp-greek',
  label: 'αβ',
  tooltip: 'ギリシャ文字（長押しで大文字）',
  rows: [
    [g('\\alpha'), g('\\beta'), g('\\gamma', '\\Gamma'), g('\\delta', '\\Delta'), g('\\varepsilon'), g('\\zeta'), g('\\eta'), g('\\theta', '\\Theta'), g('\\kappa'), g('\\lambda', '\\Lambda')],
    [g('\\mu'), g('\\nu'), g('\\xi', '\\Xi'), g('\\pi', '\\Pi'), g('\\rho'), g('\\sigma', '\\Sigma'), g('\\tau'), g('\\varphi', '\\Phi'), g('\\chi'), g('\\omega', '\\Omega')],
    [g('\\Delta'), g('\\Sigma'), g('\\Omega'), g('\\Gamma'), g('\\Theta'), g('\\Lambda'), g('\\Phi'), g('\\Pi'), g('\\phi'), g('\\epsilon')],
    ['[left]', '[right]', '[backspace]'],
  ],
};

export const LAYOUTS = [numeric, functions, symbols, structure, 'alphabetic', greek] as const;
