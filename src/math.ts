import katex from 'katex';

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

export function renderMath(tex: string, display = false): string {
  // □数字（\boxed{数字}）は、数式の四角（余白が広い）ではなく、文字の大きさの小さな四角で描く
  const boxed = !display && /^\s*\\boxed\{(\d{1,3})\}\s*$/.exec(tex);
  if (boxed) return `<span class="boxnum">${boxed[1]}</span>`;
  const key = (display ? 'D' : 'I') + tex;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const opts = { displayMode: display, throwOnError: true, strict: 'ignore' as const, output: 'html' as const, macros: { ...MACROS }, trust: false };
  const clean = cleanTex(tex);
  let html: string;
  try {
    html = katex.renderToString(addBreaks(clean), opts);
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
