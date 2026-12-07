// 文書を印刷・プレビュー用の HTML にする（編集画面と同じクラス名を使う）
import { noteMark, computeSectionNumbers, computeTags, listMarker, MAX_INDENT, TEXT_SIZES, type Block, type Doc, type InnerBlock, type TextSize } from './model';
import { escapeHtml, renderMath } from './math';
import { renderRich } from './rich';

export interface RenderCtx { tags: Map<string, string>; nums: Map<string, number> }

export function makeCtx(doc: Doc): RenderCtx {
  return { tags: computeTags(doc.blocks), nums: computeSectionNumbers(doc.blocks) };
}

/** 字下げ・文字の大きさの指定（文章と箇条書き）。何も指定していなければ空 */
export function lookStyle(b: { indent?: number; size?: TextSize }): { marginLeft?: string; fontSize?: string } {
  const st: { marginLeft?: string; fontSize?: string } = {};
  const n = Math.max(0, Math.min(MAX_INDENT, Math.round(b.indent ?? 0)));
  if (n) st.marginLeft = `${n}em`;
  if (b.size && b.size !== 'm' && TEXT_SIZES[b.size]) st.fontSize = `${TEXT_SIZES[b.size]}em`;
  return st;
}
export function lookAttr(b: { indent?: number; size?: TextSize }): string {
  const st = lookStyle(b);
  const css = [st.marginLeft ? `margin-left:${st.marginLeft}` : '', st.fontSize ? `font-size:${st.fontSize}` : ''].filter(Boolean).join(';');
  return css ? ` style="${css}"` : '';
}

export function mathBlockHTML(tex: string, tag: string | undefined, align: 'center' | 'left'): string {
  const body = tex.trim() ? renderMath('\\displaystyle ' + tex) : '<span class="d-empty">（数式）</span>';
  return `<div class="d-math d-math-${align}"><span class="d-math-body">${body}</span>${tag ? `<span class="d-tag">……${escapeHtml(tag)}</span>` : ''}</div>`;
}

export function listItemHTML(style: Parameters<typeof listMarker>[0], i: number, html: string): string {
  return `<div class="d-li d-li-${style}"><span class="d-mk">${listMarker(style, i)}</span><div class="d-lt">${renderRich(html)}</div></div>`;
}

export function headingHTML(b: Extract<Block, { type: 'heading' }>, num: number | undefined): string {
  const body = renderRich(b.html);
  if (b.level === 'title') return `<h1 class="d-title">${body}</h1>`;
  if (b.level === 'section') return `<h2 class="d-sec">${num ? `<span class="d-num">${num}</span>` : ''}<span class="d-sec-t">${body}</span></h2>`;
  if (b.level === 'band') return `<h2 class="d-band"><span class="d-band-mk"></span><span class="d-band-t">${body}</span><span class="d-band-bar"></span></h2>`;
  if (b.level === 'tag') return `<h3 class="d-htag"><span class="d-htag-t">${body}</span></h3>`;
  return `<h3 class="d-sub">${body}</h3>`;
}

export function blockHTML(b: Block, ctx: RenderCtx): string {
  switch (b.type) {
    case 'heading': return headingHTML(b, ctx.nums.get(b.id));
    case 'para': return `<p class="d-p d-p-${b.variant}${b.variant === 'note' && !noteMark(b) ? ' no-mark' : ''}"${lookAttr(b)}>${renderRich(b.html) || '&#8203;'}</p>`;
    case 'math': return mathBlockHTML(b.tex, ctx.tags.get(b.id), b.align);
    case 'list': return `<div class="d-list"${lookAttr(b)}>${b.items.map((h, i) => listItemHTML(b.style, i, h)).join('')}</div>`;
    case 'table': return tableHTML(b);
    case 'box': return boxHTML(b, ctx);
    case 'space': return spaceHTML(b);
    case 'hr': return '<hr class="d-hr">';
    case 'image': return imageHTML(b);
    case 'pagebreak': case 'colbreak': return '';
  }
}

function tableHTML(b: Extract<Block, { type: 'table' }>): string {
  const rows = b.rows.map((r, i) => `<tr>${r.map((c, j) => {
    const th = (b.headerRow && i === 0) || (b.headerCol && j === 0);
    return `<${th ? 'th' : 'td'}>${renderRich(c)}</${th ? 'th' : 'td'}>`;
  }).join('')}</tr>`).join('');
  return `<div class="d-table-wrap"><table class="d-table">${rows}</table></div>`;
}

function boxHTML(b: Extract<Block, { type: 'box' }>, ctx: RenderCtx): string {
  const t = renderRich(b.title);
  let head = '';
  if (b.style === 'titled') head = `<div class="d-box-title">${t || '&#8203;'}</div>`;
  else if (b.style === 'problem') {
    const sub = renderRich(b.sub ?? '');
    head = `<div class="d-prob-head"><span class="d-prob-title">${t || '&#8203;'}</span>${sub ? `<span class="d-prob-sub">${sub}</span>` : ''}</div>`;
  } else if (b.style === 'legend' && t) head = `<div class="d-legend">${t}</div>`;
  const body = b.children.map((c: InnerBlock) => blockHTML(c, ctx)).join('');
  return `<div class="d-box d-box-${b.style}">${head}<div class="d-box-body">${body}</div></div>`;
}

/** 画像として表示してよい data URL か（読み込んだバックアップに細工があっても HTML を壊さない） */
export function safeImageSrc(src: string): string {
  return /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(src) ? src : '';
}

export function imageHTML(b: Extract<Block, { type: 'image' }>): string {
  const src = safeImageSrc(b.src);
  const w = Math.max(10, Math.min(100, Number(b.width) || 100));
  const ratio = `${Math.max(1, Number(b.w) || 1)} / ${Math.max(1, Number(b.h) || 1)}`;
  const img = src ? `<img class="d-img" src="${src}" alt="" style="width:${w}%;aspect-ratio:${ratio}">` : `<div class="d-img-empty" style="width:${w}%;aspect-ratio:${ratio}">（画像）</div>`;
  const cap = renderRich(b.caption ?? '');
  return `<figure class="d-fig d-fig-${b.align}">${img}${cap ? `<figcaption class="d-figcap">${cap}</figcaption>` : ''}</figure>`;
}

function spaceHTML(b: Extract<Block, { type: 'space' }>): string {
  const label = b.label.trim() ? `<span class="d-space-label">${escapeHtml(b.label)}</span>` : '';
  return `<div class="d-space d-space-${b.style}" style="height:${(b.lines * 2).toFixed(1)}em">${label}</div>`;
}
