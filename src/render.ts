// 文書を印刷・プレビュー用の HTML にする（編集画面と同じクラス名を使う）
import { computeSectionNumbers, computeTags, listMarker, type Block, type Doc, type InnerBlock } from './model';
import { escapeHtml, renderMath } from './math';
import { renderRich } from './rich';

export interface RenderCtx { tags: Map<string, string>; nums: Map<string, number> }

export function makeCtx(doc: Doc): RenderCtx {
  return { tags: computeTags(doc.blocks), nums: computeSectionNumbers(doc.blocks) };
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
  return `<h3 class="d-sub">${body}</h3>`;
}

export function blockHTML(b: Block, ctx: RenderCtx): string {
  switch (b.type) {
    case 'heading': return headingHTML(b, ctx.nums.get(b.id));
    case 'para': return `<p class="d-p d-p-${b.variant}">${renderRich(b.html) || '&#8203;'}</p>`;
    case 'math': return mathBlockHTML(b.tex, ctx.tags.get(b.id), b.align);
    case 'list': return `<div class="d-list">${b.items.map((h, i) => listItemHTML(b.style, i, h)).join('')}</div>`;
    case 'table': return tableHTML(b);
    case 'box': return boxHTML(b, ctx);
    case 'space': return spaceHTML(b);
    case 'hr': return '<hr class="d-hr">';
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
  const title = b.style === 'titled' ? `<div class="d-box-title">${renderRich(b.title) || '&#8203;'}</div>` : '';
  const body = b.children.map((c: InnerBlock) => blockHTML(c, ctx)).join('');
  return `<div class="d-box d-box-${b.style}">${title}<div class="d-box-body">${body}</div></div>`;
}

function spaceHTML(b: Extract<Block, { type: 'space' }>): string {
  const label = b.label.trim() ? `<span class="d-space-label">${escapeHtml(b.label)}</span>` : '';
  return `<div class="d-space d-space-${b.style}" style="height:${(b.lines * 2).toFixed(1)}em">${label}</div>`;
}
