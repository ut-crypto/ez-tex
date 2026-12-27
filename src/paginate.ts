// 文書をページに割り付ける。ブラウザ任せの段組み印刷は iPhone の Safari で崩れやすいので、
// ブロックごとに高さを測り、ページ・段を自分で決めてから固定サイズのページとして印刷する。
import type { Doc, DocSettings } from './model';
import { blockHTML, headingHTML, listItemHTML, lookAttr, makeCtx, safeImageSrc } from './render';
import { escapeHtml, withFractions } from './math';

export const PAPERS = {
  A4: { w: 210, h: 297, m: 15, gap: 8 },
  B5: { w: 182, h: 257, m: 13, gap: 7 },
} as const;

const MM = 96 / 25.4; // 1mm あたりの CSS px
const HEADER_MM = 9;
const EPS = 0.5;

interface Item { html: string; span: boolean; keep: boolean; kind: 'block' | 'pagebreak' | 'colbreak' | 'cover'; h: number }
interface SpanRegion { type: 'span'; items: Item[] }
interface ColRegion { type: 'cols'; cols: Item[][]; used: number[]; c: number; cap: number; height: number }
type Region = SpanRegion | ColRegion;
interface Page { regions: Region[]; cover?: string }

export function docClasses(s: DocSettings): string {
  return `doc doc-${s.font} doc-size-${s.size} paper-${s.paper} cols-${s.columns}`;
}

function buildItems(doc: Doc): Item[] {
  const ctx = makeCtx(doc);
  const twoCol = doc.settings.columns === 2;
  const items: Item[] = [];
  for (const b of doc.blocks) {
    if (b.type === 'pagebreak' || b.type === 'colbreak') { items.push({ html: '', span: false, keep: false, kind: b.type, h: 0 }); continue; }
    // 表紙の画像は、1ページ全面に置く（周りの余白は doc.css）
    if (b.type === 'image' && b.cover && safeImageSrc(b.src)) { items.push({ html: `<img class="pg-cover" src="${safeImageSrc(b.src)}" alt="">`, span: false, keep: false, kind: 'cover', h: 0 }); continue; }
    // 2段組みで「全幅」にしたブロックは、段をまたいでページの幅いっぱいに置く（タイトルは常に全幅）
    const span = twoCol && (!!b.span || (b.type === 'heading' && b.level === 'title'));
    if (b.type === 'list') {
      // 箇条書きは項目ごとに段・ページをまたげるようにする
      b.items.forEach((h, i) => items.push({ html: `<div class="d-list"${lookAttr(b)}>${listItemHTML(b.style, i, h)}</div>`, span, keep: false, kind: 'block', h: 0 }));
      continue;
    }
    if (b.type === 'heading') {
      items.push({ html: headingHTML(b, ctx.nums.get(b.id)), span, keep: true, kind: 'block', h: 0 });
      continue;
    }
    items.push({ html: blockHTML(b, ctx), span, keep: false, kind: 'block', h: 0 });
  }
  return items;
}

/** 幅からはみ出す表・数式に zoom をかける。変えたら true */
function shrinkToFit(wrap: HTMLElement): boolean {
  const box = wrap.getBoundingClientRect();
  let changed = false;
  wrap.querySelectorAll<HTMLElement>('.d-table, .d-math-body, .m').forEach((el) => {
    const r = el.getBoundingClientRect();
    // 数式の横に式番号があるときは、その分を引いた幅に収める
    const tag = el.classList.contains('d-math-body') ? el.parentElement?.querySelector<HTMLElement>('.d-tag') : null;
    // 文中の数式は、その段落（字下げを含む）や表のセルの幅に収める
    const parent = (el.parentElement?.closest('.d-p, .d-lt, td, th, .d-figcap, .d-box-body, .d-table-wrap, .d-math') as HTMLElement | null) ?? wrap;
    const pr = parent.getBoundingClientRect();
    const cs = getComputedStyle(parent);
    const avail = Math.min(box.right, pr.right - parseFloat(cs.paddingRight || '0')) - Math.max(box.left, pr.left + parseFloat(cs.paddingLeft || '0')) - (tag ? tag.getBoundingClientRect().width + 12 : 0);
    const width = el.scrollWidth > r.width ? el.scrollWidth : r.width;
    if (width > avail + 0.5 && avail > 20) {
      el.style.zoom = String(Math.max(0.5, Math.floor((avail / width) * 1000) / 1000));
      changed = true;
    }
  });
  return changed;
}

interface Line { left: number; right: number; text: number }

/** 段落の行を調べる。text は、その行の伸び縮みする文字の幅（測る間は左寄せにしてある） */
function linesOf(p: HTMLElement): Line[] {
  const lines: Line[] = [];
  let line: Line | null = null;
  const put = (r: DOMRect, isText: boolean) => {
    if (r.width === 0) return;
    if (!line || r.left < line.right - 2) { line = { left: r.left, right: r.right, text: 0 }; lines.push(line); } // 左へ戻った ＝ 次の行
    line.right = r.right;
    if (isText) line.text += r.width;
  };
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const range = document.createRange();
      range.selectNodeContents(node);
      Array.from(range.getClientRects()).forEach((r) => put(r, true));
    } else if (node instanceof HTMLElement) {
      if (node.tagName === 'BR') line = null;
      else if (node.classList.contains('m')) node.querySelectorAll('.katex-base, .boxnum').forEach((b) => put(b.getBoundingClientRect(), false));
      else node.childNodes.forEach(walk);
    }
  };
  p.childNodes.forEach(walk);
  return lines;
}

/** 途中で2行に分かれた数式は、段落の高さが変わらないなら、折らずにまるごと次の行へ送る */
function keepFormulas(p: HTMLElement): boolean {
  let changed = false;
  p.querySelectorAll<HTMLElement>('.m').forEach((m) => {
    const rects = Array.from(m.querySelectorAll('.katex-base')).map((b) => b.getBoundingClientRect());
    if (!rects.some((r, k) => k > 0 && r.left < rects[k - 1].right - 2)) return;
    if (rects.reduce((a, r) => a + r.width, 0) > p.getBoundingClientRect().width - 2) return;
    const before = p.getBoundingClientRect().height;
    m.style.whiteSpace = 'nowrap';
    if (p.getBoundingClientRect().height > before + 1) m.style.whiteSpace = '';
    else changed = true;
  });
  return changed;
}

const CLOSING = /^[、。，．,.」』）)\]】：:；;]/;

/** 式のすぐ後ろの「」」「)」「、」などだけが次の行の頭に落ちるとき、（始めの括弧と）式といっしょに次の行へ送る */
function keepClosing(p: HTMLElement): boolean {
  let changed = false;
  p.querySelectorAll<HTMLElement>('.m').forEach((m) => {
    const next = m.nextSibling;
    if (!(next instanceof Text) || !CLOSING.test(next.data)) return;
    const bases = m.querySelectorAll('.katex-base, .boxnum');
    if (!bases.length) return;
    const range = document.createRange();
    range.setStart(next, 0);
    range.setEnd(next, 1);
    if (range.getBoundingClientRect().left >= bases[bases.length - 1].getBoundingClientRect().right - 2) return;
    const before = p.getBoundingClientRect().height;
    const prev = m.previousSibling;
    const open = prev instanceof Text && /[「『（(\[【]$/.test(prev.data) ? prev.data.slice(-1) : '';
    const span = document.createElement('span');
    span.style.whiteSpace = 'nowrap';
    m.before(span);
    if (open) (prev as Text).data = (prev as Text).data.slice(0, -1);
    span.append(open, m, next.data.slice(0, 1));
    next.data = next.data.slice(1);
    if (span.getBoundingClientRect().width <= p.getBoundingClientRect().width && p.getBoundingClientRect().height <= before + 1) { changed = true; return; }
    next.data = span.lastChild!.textContent + next.data;
    if (open) (prev as Text).data += open;
    span.replaceWith(m);
  });
  return changed;
}

const words = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;

/** 文の終わりから、単語の切れ目で n 文字より長く（3文字以上）取ったときの文字数 */
function tailLength(text: string, n: number): number {
  const parts = words ? Array.from(words.segment(text), (x) => x.segment) : Array.from(text);
  let len = 0;
  while (parts.length) {
    const w = parts.pop()!;
    len += w.length;
    // 「、」や「)」などから行が始まらないようにする
    if (len > n && len >= 3 && !/^[、。，．,.」』）)\]】〉》！？!?ー〜々ぁぃぅぇぉっゃゅょァィゥェォッャュョ]/.test(w)) return len;
    if (len > 10) return 0;
  }
  return len > n ? len : 0; // 式のすぐ後ろの「など」のような短い語は、語ごと送る
}

/** 最後の行に1〜2文字だけ残るのを直す。字間を少し詰めて前の行に入れ、入らなければ、単語の切れ目から後ろをまとめて送る */
function fixLastLine(p: HTMLElement): boolean {
  const before = linesOf(p);
  const em = parseFloat(getComputedStyle(p).fontSize);
  const last = before[before.length - 1];
  if (before.length < 2 || last.right - last.left > em * 2.3) return false;
  for (const k of [0.01, 0.02, 0.03, 0.04, 0.05]) {
    p.style.letterSpacing = `${-k}em`;
    if (linesOf(p).length < before.length) return true;
  }
  p.style.letterSpacing = '';
  // 最後が □数字 や短い式なら、その前の文字といっしょに送る
  const end = p.lastChild;
  const formula = end instanceof HTMLElement && end.classList.contains('m') ? end : null;
  let text: Node | null = formula ? formula.previousSibling : end;
  while (!formula && text && text.nodeType !== Node.TEXT_NODE) text = text.lastChild;
  if (!(text instanceof Text)) return false;
  const full = text.data;
  const n = formula ? 0 : Math.round((last.right - last.left) / em);
  if (n >= 2 && words && Array.from(words.segment(full)).some((x) => x.index === full.length - n)) return false; // 2文字の単語が残るだけなら、そのまま
  const send = tailLength(full, n);
  if (!send) return false;
  const span = document.createElement('span');
  span.style.whiteSpace = 'nowrap';
  span.textContent = full.slice(full.length - send);
  text.data = full.slice(0, full.length - send);
  text.after(span);
  if (formula) span.append(formula);
  if (linesOf(p).length <= before.length) return true;
  if (formula) span.after(formula);
  span.remove();
  text.data = full;
  return false;
}

/** 段落の改行を整える。変えたら true */
function tidyLines(wrap: HTMLElement): boolean {
  let changed = false;
  wrap.querySelectorAll<HTMLElement>('.d-p:not(.d-p-center)').forEach((p) => {
    if (keepFormulas(p)) changed = true;
    if (keepClosing(p)) changed = true;
    if (fixLastLine(p)) changed = true;
    // 数文字だけが行の幅いっぱいに引き伸ばされる段落は、左寄せにする
    const right = p.getBoundingClientRect().right;
    if (linesOf(p).slice(0, -1).some((l) => right - l.right > l.text * 0.2)) { p.classList.add('d-p-loose'); changed = true; }
  });
  return changed;
}

/** 画像の読み込み（デコード）が終わるまで待つ */
async function waitImages(root: HTMLElement) {
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(imgs.map((img) => (img.complete ? Promise.resolve() : img.decode().catch(() => undefined))));
}

/** ページ番号を上に出すとき、左右どちらに置くか */
function numberSide(s: DocSettings, num: number): 'left' | 'right' | null {
  if (s.pageNumber === 'top-left') return 'left';
  if (s.pageNumber === 'top-outer') return num % 2 === 0 ? 'left' : 'right'; // 見開きの外側（偶数は左ページ）
  return null;
}

async function waitFonts() {
  try {
    await Promise.all(['KaTeX_Main', 'KaTeX_Math', 'KaTeX_AMS', 'KaTeX_Size1', 'KaTeX_Size2'].map((f) => document.fonts.load(`16px ${f}`)));
    await document.fonts.ready;
  } catch { /* noop */ }
}

export async function paginate(doc: Doc, host: HTMLElement): Promise<{ html: string; pages: number }> {
  const s = doc.settings;
  const paper = PAPERS[s.paper];
  const ncol = s.columns;
  const contentW = paper.w - paper.m * 2;
  const colW = ncol === 2 ? (contentW - paper.gap) / 2 : contentW;
  const hasHeader = !!(s.headerLeft.trim() || s.headerRight.trim() || s.pageNumber === 'top-left' || s.pageNumber === 'top-outer');
  const cap = (paper.h - paper.m * 2 - (hasHeader ? HEADER_MM : 0)) * MM - 2;

  const items = withFractions(s.frac, () => buildItems(doc));

  // ---- 高さを測る ----
  // 実行ごとに別の入れ物で測る（プレビューの描き直しが重なっても互いに壊さない）
  const box = document.createElement('div');
  box.className = `${docClasses(s)} measure`;
  box.innerHTML = items.map((it) => `<div class="pi" style="width:${it.span ? contentW : colW}mm">${it.kind === 'cover' ? '' : it.html}</div>`).join('');
  host.appendChild(box);
  void box.offsetHeight;
  await Promise.all([waitFonts(), waitImages(box)]);
  const wrappers = box.querySelectorAll<HTMLElement>(':scope > .pi');
  items.forEach((it, i) => {
    if (it.kind !== 'block') return;
    const w = wrappers[i];
    // 段の幅に入りきらない表・数式は、縮小して収める
    const shrunk = shrinkToFit(w);
    if (tidyLines(w) || shrunk) it.html = w.innerHTML;
    it.h = w.getBoundingClientRect().height;
  });
  box.remove();

  // ---- 割り付け ----
  const pages: Page[] = [];
  let page!: Page;
  let remaining = 0;
  let region: ColRegion | null = null;
  const newPage = () => { page = { regions: [] }; pages.push(page); remaining = cap; region = null; };
  const ensureRegion = (): ColRegion => {
    if (!region) {
      region = { type: 'cols', cols: Array.from({ length: ncol }, () => []), used: Array(ncol).fill(0), c: 0, cap: remaining, height: 0 };
      page.regions.push(region);
    }
    return region;
  };
  const finishPage = () => {
    if (region) region.height = region.cap;
    newPage();
  };
  const closeBalanced = () => {
    if (!region) return;
    const r: ColRegion = region;
    if (ncol === 2) {
      const all = [...r.cols[0], ...r.cols[1]];
      const total = all.reduce((a, x) => a + x.h, 0);
      let best = 0, bestMax = Infinity, acc = 0;
      for (let k = 0; k <= all.length; k++) {
        const m = Math.max(acc, total - acc);
        if (m < bestMax && acc <= r.cap + EPS && total - acc <= r.cap + EPS) { bestMax = m; best = k; }
        if (k < all.length) acc += all[k].h;
      }
      r.cols = [all.slice(0, best), all.slice(best)];
      r.used = [r.cols[0].reduce((a, x) => a + x.h, 0), r.cols[1].reduce((a, x) => a + x.h, 0)];
    }
    r.height = Math.max(...r.used);
    remaining -= r.height;
    region = null;
  };
  // 見出しの直後のブロック（見出しだけが段の最後に取り残されないよう、一緒に入るかを見る）
  const nextHeight = (i: number) => {
    for (let j = i + 1; j < items.length; j++) {
      if (items[j].kind !== 'block') return 0;
      return items[j].h <= cap ? items[j].h : 0; // 次のブロックはどうせ分割されないので、入らなければ見出しごと次へ送る
    }
    return 0;
  };

  newPage();
  items.forEach((it, i) => {
    if (it.kind === 'cover') {
      if (page.regions.length > 0) finishPage();
      page.cover = it.html;
      newPage();
      return;
    }
    if (it.kind === 'pagebreak') {
      if (page.regions.length > 0) finishPage();
      return;
    }
    if (it.kind === 'colbreak') {
      if (ncol === 1) return;
      const r = ensureRegion();
      if (r.c < ncol - 1) r.c++;
      else finishPage();
      return;
    }
    const need = it.h + (it.keep ? nextHeight(i) : 0);
    if (it.span) {
      closeBalanced();
      if (need > remaining + EPS && page.regions.length > 0) newPage();
      page.regions.push({ type: 'span', items: [it] });
      remaining -= it.h;
      return;
    }
    for (let guard = 0; guard < 1000; guard++) {
      const r = ensureRegion();
      const c = r.c;
      const empty = r.cols[c].length === 0;
      if (r.used[c] + need <= r.cap + EPS || (empty && r.used[c] + it.h <= r.cap + EPS) || (empty && r.cap >= cap - EPS)) {
        r.cols[c].push(it);
        r.used[c] += it.h;
        return;
      }
      if (c < ncol - 1) { r.c++; continue; }
      finishPage();
    }
  });
  if (region) {
    const r: ColRegion = region;
    r.height = Math.max(...r.used);
  }
  // 最後の空ページを消す
  while (pages.length > 1 && !pages[pages.length - 1].cover && pages[pages.length - 1].regions.every((g) => g.type === 'cols' ? g.cols.every((c) => c.length === 0) : g.items.length === 0)) pages.pop();

  // ---- HTML にする ----
  let num = s.pageStart - 1;
  const html = pages.map((pg) => {
    const open = `<section lang="ja" class="page ${docClasses(s)}" style="--pw:${paper.w}mm;--ph:${paper.h}mm;--pm:${paper.m}mm;padding:${paper.m}mm">`;
    if (pg.cover) return `${open}${pg.cover}</section>`;
    num++;
    const side = numberSide(s, num);
    const badge = `<span class="pg-num">${num}</span>`;
    const head = hasHeader
      ? `<div class="pg-head">${side === 'left' ? badge : ''}<span class="pg-head-l">${escapeHtml(s.headerLeft)}</span><span class="pg-head-r">${escapeHtml(s.headerRight)}</span>${side === 'right' ? badge : ''}</div>`
      : '';
    const body = pg.regions.map((g) => {
      if (g.type === 'span') return `<div class="pg-span">${g.items.map((x) => `<div class="pi">${x.html}</div>`).join('')}</div>`;
      const cols = g.cols.map((col) => `<div class="pg-col">${col.map((x) => `<div class="pi">${x.html}</div>`).join('')}</div>`).join(ncol === 2 ? '<div class="pg-rule"></div>' : '');
      return `<div class="pg-cols n${ncol}" style="height:${Math.ceil(g.height)}px">${cols}</div>`;
    }).join('');
    const foot = (s.pageNumber === 'bottom' ? `<div class="pg-foot">${num}</div>` : '') + (s.footerRule ? '<div class="pg-footrule"></div>' : '');
    return `${open}${head}<div class="pg-body">${body}</div>${foot}</section>`;
  }).join('');
  return { html, pages: pages.length };
}
