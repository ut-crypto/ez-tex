import katex from 'katex';

// MathLive が出力しうるが KaTeX にない命令を、KaTeX で表示できる形に読み替える
const MACROS: Record<string, string> = {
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
  let html: string;
  try {
    html = katex.renderToString(cleanTex(tex), {
      displayMode: display,
      throwOnError: true,
      strict: 'ignore',
      output: 'html',
      macros: { ...MACROS },
      trust: false,
    });
  } catch {
    html = `<span class="tex-error">${escapeHtml(tex || '（数式）')}</span>`;
  }
  if (cache.size > 500) cache.clear();
  cache.set(key, html);
  return html;
}

/** 入力途中の空欄（\placeholder{}）を消し、前後の空白を整える */
export function cleanTex(tex: string): string {
  return tex.replace(/\\placeholder(\[[^\]]*\])?\{\}/g, '').trim();
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
