import katex from 'katex';
import type { FracSize } from './model';

// MathLive が出力しうるが KaTeX にない命令を、KaTeX で表示できる形に読み替える
export const MACROS: Record<string, string> = {
  '\\mleft': '\\left',
  '\\mright': '\\right',
  '\\differentialD': '\\mathrm{d}',
  '\\exponentialE': '\\mathrm{e}',
  '\\imaginaryI': '\\mathrm{i}',
  '\\imaginaryJ': '\\mathrm{j}',
  '\\placeholder': '\\square',
};

const cache = new Map<string, string>();

/** 文中の分数の大きさ。down は、拡大で上がった分数の横線を「＝」「−」の高さに戻す量（軸の高さ 0.25em ×（倍率−1）） */
const FRAC = { normal: null, large: { cmd: '\\large', down: 0.05, sub: '\\footnotesize', drop: 0.05 }, xlarge: { cmd: '\\Large', down: 0.11, sub: '\\small', drop: 0.1 } } as const;
let frac: FracSize = 'normal';
let printing = false;

/** この中で描く文中の数式は、分数を指定の大きさにする（印刷用のページを作るときに使う） */
export function withFractions<T>(size: FracSize, fn: () => T): T {
  const before = [frac, printing] as const;
  frac = size in FRAC ? size : 'normal';
  printing = true;
  try { return fn(); } finally { [frac, printing] = before; }
}

/** 命令1つ、または { } のまとまり1つの終わりの位置 */
function argEnd(t: string, start: number): number {
  let i = start;
  while (t[i] === ' ') i++;
  if (t[i] === '\\') {
    const name = /^\\[a-zA-Z]+/.exec(t.slice(i));
    return Math.min(t.length, i + (name ? name[0].length : 2));
  }
  if (t[i] !== '{') return Math.min(t.length, i + 1);
  let depth = 0;
  for (; i < t.length; i++) {
    if (t[i] === '\\') i++;
    else if (t[i] === '{') depth++;
    else if (t[i] === '}') { depth--; if (depth === 0) return i + 1; }
  }
  return t.length;
}

/** 二項係数などの左右の添字（{}_{n}\mathrm{C}_{k}）も、分数に合わせて大きくする（0.7倍 → 0.8倍・0.9倍） */
export function enlargeCombinations(tex: string, size: FracSize): string {
  const f = FRAC[size];
  if (!f) return tex;
  const arg = String.raw`(\{(?:[^{}]|\{[^{}]*\})*\}|[0-9a-zA-Z])`;
  return tex.replace(new RegExp(`_${arg}\\s*\\\\mathrm\\{([CPH])\\}\\s*_${arg}`, 'g'), (_, a: string, c: string, b: string) => {
    // \smash：背の高い k や n+1 だけが下がらず、左右の高さがそろうように。\raisebox：大きくした分だけ下げて、添字に見えるように。{+}：大きさを変えると＋の両側が広く空くのを防ぐ
    const big = (x: string) => `_{${f.sub}\\raisebox{-${f.drop}em}{$\\smash[t]{${(x.startsWith('{') ? x.slice(1, -1) : x).replace(/[+-]/g, '{$&}')}}$}}`;
    return `${big(a)}\\mathrm{${c}}${big(b)}`;
  });
}

/** P(k+2) の「+」のあとのような、短い ( ) の中では改行しないようにする */
export function keepParens(tex: string): string {
  let out = '';
  let i = 0;
  while (i < tex.length) {
    if (tex[i] === '\\') { const e = argEnd(tex, i); out += tex.slice(i, e); i = e; if (/\\(?:left|right|middle|[bB]igg?[lrm]?)$/.test(out) && i < tex.length) { const d = tex[i] === '\\' ? argEnd(tex, i) : i + 1; out += tex.slice(i, d); i = d; } continue; }
    if (tex[i] !== '(') { out += tex[i++]; continue; }
    let depth = 0;
    let j = i;
    for (; j < tex.length; j++) {
      if (tex[j] === '\\') j++;
      else if (tex[j] === '(' || tex[j] === '{') depth++;
      else if (tex[j] === ')' || tex[j] === '}') { depth--; if (depth <= 0) break; }
    }
    const inner = tex.slice(i + 1, j);
    const seen = inner.replace(/\\[a-zA-Z]+/g, 'x').replace(/[{}\s^_]/g, '').length;
    if (tex[j] !== ')' || depth !== 0 || !inner || seen > 12) { out += tex[i++]; continue; }
    out += `({${inner}})`;
    i = j + 1;
  }
  return out;
}

/** 「x=1, y=2」のように、「,」でつながった式の「,」のあとで改行できるようにする（x,y,z のような並びや、括弧の中は対象外） */
export function breakAtCommas(tex: string): string {
  const REL = /[=<>]|\\(?:leqq?|geqq?|neq?|equiv|sim|approx|in|to|perp|parallel|Rightarrow|Leftrightarrow)(?![a-zA-Z])/;
  const cuts: number[] = [];
  let depth = 0;
  let i = 0;
  while (i < tex.length) {
    let end = i + 1;
    if (tex[i] === '\\') {
      end = argEnd(tex, i);
      const cmd = tex.slice(i, end);
      if (/^\\(?:left|right)$/.test(cmd)) { depth += cmd === '\\left' ? 1 : -1; end = tex[end] === '\\' ? argEnd(tex, end) : end + 1; } // 区切り記号ごと読み飛ばす
      else if (/^\\(?:lbrace|\{|lbrack|langle)$/.test(cmd)) depth++;
      else if (/^\\(?:rbrace|\}|rbrack|rangle)$/.test(cmd)) depth--;
    } else if ('({['.includes(tex[i])) depth++;
    else if (')}]'.includes(tex[i])) depth--;
    else if (tex[i] === ',' && depth === 0) cuts.push(i);
    i = end;
  }
  const parts = [...cuts, tex.length].map((c, k) => tex.slice(k ? cuts[k - 1] + 1 : 0, c));
  return parts.reduce((out, part, k) => out + (REL.test(parts[k - 1]) && REL.test(part) ? ',\\allowbreak ' : ',') + part);
}

/** いちばん外側の分数だけを大きくする。指数・添え字の中と、分数の中の分数はそのまま */
export function enlargeFractions(tex: string, size: FracSize): string {
  const f = FRAC[size];
  if (!f || !tex.includes('\\frac')) return tex;
  let out = '';
  let i = 0;
  while (i < tex.length) {
    let end = i + 1;
    if (/^\\frac(?![a-zA-Z])/.test(tex.slice(i, i + 6))) {
      end = argEnd(tex, argEnd(tex, i + 5));
      out += '{\\raisebox{-' + f.down + 'em}{$' + f.cmd + tex.slice(i, end) + '$}}'; // 外側の { } がないと「＝」などとの空きが消える
    } else {
      if (tex[i] === '^' || tex[i] === '_') end = argEnd(tex, i + 1);
      else if (tex[i] === '\\') end = argEnd(tex, i);
      out += tex.slice(i, end);
    }
    i = end;
  }
  return out;
}

export function renderMath(tex: string, display = false): string {
  // □数字（\boxed{数字}）は、数式の四角（余白が広い）ではなく、文字の大きさの小さな四角で描く
  const boxed = !display && /^\s*\\boxed\{(\d{1,3})\}\s*$/.exec(tex);
  if (boxed) return `<span class="boxnum">${boxed[1]}</span>`;
  const inline = !display && !tex.startsWith('\\displaystyle');
  const size = inline ? frac : 'normal';
  const forPrint = inline && printing;
  const key = (display ? 'D' : 'I') + (forPrint ? 'P' : '') + size + tex;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const opts = { displayMode: display, throwOnError: true, strict: 'ignore' as const, output: 'html' as const, macros: { ...MACROS }, trust: false };
  const clean = cleanTex(tex);
  let html: string;
  try {
    const broken = addBreaks(clean);
    html = katex.renderToString(enlargeFractions(enlargeCombinations(forPrint ? breakAtCommas(keepParens(broken)) : broken, size), size), opts);
  } catch {
    // 改行の位置を足したせいで描けないとき（\text の中など）は、足さずに描く
    try {
      html = katex.renderToString(clean, opts);
    } catch {
      html = `<span class="tex-error">${escapeHtml(tex || '（数式）')}</span>`;
    }
  }
  if (cache.size > 500) cache.clear();
  cache.set(key, html);
  return html;
}

/**
 * 長い式を段の幅で折り返せるようにする。KaTeX は「＝」「＋」などの後でしか改行しないので、
 * 括弧のまとまりが並んでいるところ（…)(… や …)⋯(…）にも改行してよい位置（\allowbreak）を入れる。
 * 表示のときだけ使い、保存する式は変えない。
 */
export function addBreaks(tex: string): string {
  return tex
    .replace(/(\\right(?:\\\}|\\rbrace|\\rangle|\\rvert|\\rVert|[)\]|.]))(?=\s*(?:\\left|\\cdots|\\ldots|\\dots|\())/g, '$1\\allowbreak ')
    .replace(/(\)|\])(?=\s*(?:\(|\\left|\\cdots))/g, '$1\\allowbreak ')
    .replace(/(\\cdots|\\ldots|\\dots)(?=\s*(?:\\left|\())/g, '$1\\allowbreak ');
}

/** 入力途中の空欄（\placeholder{}）を消し、KaTeX が読めない書き方を直し、前後の空白を整える */
export function cleanTex(tex: string): string {
  return tex
    .replace(/\\placeholder(\[[^\]]*\])?\{\}/g, '')
    // MathLive は \middle{\vert} のように区切り記号を { } で囲むことがあるが、KaTeX は囲まない形しか読めない
    .replace(/\\(left|right|middle|bigg?l?r?|Bigg?l?r?)\s*\{\s*(\\[a-zA-Z]+|\\\{|\\\}|\\\||[^{}\s])\s*\}/g, '\\$1$2')
    .trim();
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
