// 文章（見出し・段落・箇条書き・表のセル・枠のタイトル）の中身は、
// 次のタグだけを使った小さな HTML で保存する：
//   <b> 太字, <u> 下線, <span class="wavy"> 波線, <br> 改行,
//   <span class="m" data-tex="..."></span> 文中の数式
import { escapeHtml, renderMath } from './math';

const ZWSP = /​/g;

function escAttr(s: string): string {
  return escapeHtml(s);
}

/** 任意の HTML（編集中の DOM・貼り付け・読み込んだデータ）を許可したタグだけに整える */
export function sanitize(html: string): string {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  let out = '';
  const walk = (node: Node, isFirst: boolean) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += escapeHtml((node.textContent ?? '').replace(ZWSP, ''));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName;
    if (tag === 'SPAN' && el.classList.contains('m')) {
      const tex = el.getAttribute('data-tex') ?? '';
      if (tex.trim()) out += `<span class="m" data-tex="${escAttr(tex)}"></span>`;
      return;
    }
    if (tag === 'BR') { out += '<br>'; return; }
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEMPLATE' || tag === 'KATEX') return;
    const kids = () => { let first = true; el.childNodes.forEach((c) => { walk(c, first); first = false; }); };
    const weight = el.style?.fontWeight;
    if (tag === 'B' || tag === 'STRONG' || (tag === 'SPAN' && (weight === 'bold' || weight === '700'))) {
      out += '<b>'; kids(); out += '</b>'; return;
    }
    if (tag === 'U') { out += '<u>'; kids(); out += '</u>'; return; }
    if (tag === 'SPAN' && el.classList.contains('wavy')) { out += '<span class="wavy">'; kids(); out += '</span>'; return; }
    if (tag === 'DIV' || tag === 'P' || tag === 'LI') {
      // contenteditable が改行のたびに作る <div> は <br> に直す
      if (!isFirst && !out.endsWith('<br>')) out += '<br>';
      kids();
      return;
    }
    kids();
  };
  let first = true;
  tpl.content.childNodes.forEach((c) => { walk(c, first); first = false; });
  // 空の装飾タグと末尾の改行を取り除く
  let prev = '';
  while (prev !== out) {
    prev = out;
    out = out.replace(/<(b|u)><\/\1>/g, '').replace(/<span class="wavy"><\/span>/g, '');
  }
  return out.replace(/(<br>)+$/, '');
}

/** 表示用：数式を KaTeX で描画した HTML にする。editable なら編集用の印も付ける */
export function renderRich(html: string, editable = false): string {
  if (!html.includes('class="m"')) return html;
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  tpl.content.querySelectorAll<HTMLElement>('span.m').forEach((el) => {
    el.innerHTML = renderMath(el.getAttribute('data-tex') ?? '');
    if (editable) {
      el.setAttribute('contenteditable', 'false');
      // 数式の直後にカーソルを置けるよう、見えない文字を挟む（保存時には消える）
      const next = el.nextSibling;
      if (!next || next.nodeType !== Node.TEXT_NODE) el.after(document.createTextNode('​'));
    }
  });
  if (editable) {
    const first = tpl.content.firstChild as HTMLElement | null;
    if (first && first.nodeType === Node.ELEMENT_NODE && first.classList?.contains('m')) first.before(document.createTextNode('​'));
  }
  return tpl.innerHTML;
}

export function richIsEmpty(html: string): boolean {
  if (!html) return true;
  if (html.includes('class="m"')) return false;
  return html.replace(/<[^>]*>/g, '').replace(ZWSP, '').trim() === '';
}

/** 検索・タイトル表示用のプレーンテキスト（数式は LaTeX のまま） */
export function richToText(html: string): string {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  tpl.content.querySelectorAll('span.m').forEach((el) => { el.textContent = ` ${el.getAttribute('data-tex') ?? ''} `; });
  tpl.content.querySelectorAll('br').forEach((el) => el.replaceWith(' '));
  return (tpl.content.textContent ?? '').replace(ZWSP, '').replace(/\s+/g, ' ').trim();
}

export function textToRich(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, '<br>');
}

export function mathChip(tex: string): string {
  return `<span class="m" data-tex="${escAttr(tex)}"></span>`;
}
