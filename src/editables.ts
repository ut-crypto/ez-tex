// 文章入力欄（contenteditable）の登録簿と、カーソル操作の小道具
import { createStore } from './state';
import { renderMath } from './math';

const registry = new Map<string, HTMLElement>();
/** いま入力中の欄のキー（なければ null） */
export const activeEditable = createStore<string | null>(null);
let savedRange: Range | null = null;

export function register(key: string, el: HTMLElement) {
  registry.set(key, el);
}
export function unregister(key: string, el: HTMLElement) {
  if (registry.get(key) === el) registry.delete(key);
}
export function getEditable(key: string) {
  return registry.get(key) ?? null;
}

document.addEventListener('selectionchange', () => {
  const key = activeEditable.get();
  if (!key) return;
  const el = registry.get(key);
  const sel = document.getSelection();
  if (!el || !sel || sel.rangeCount === 0) return;
  const r = sel.getRangeAt(0);
  if (el.contains(r.startContainer)) savedRange = r.cloneRange();
});

export function placeCaret(el: HTMLElement, at: 'start' | 'end') {
  const sel = document.getSelection();
  if (!sel) return;
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(at === 'start');
  sel.removeAllRanges();
  sel.addRange(r);
}

/** 描画が終わるのを少し待ってから、指定の欄にカーソルを移す */
export function focusKey(key: string, at: 'start' | 'end' = 'end', tries = 12) {
  const el = registry.get(key);
  if (el && el.isConnected) {
    el.focus({ preventScroll: true });
    placeCaret(el, at);
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    return;
  }
  if (tries > 0) requestAnimationFrame(() => focusKey(key, at, tries - 1));
}

/**
 * iPhone ではタップの処理中に入力欄へフォーカスしないとキーボードが出ない。
 * 新しいブロックを作る前に、隠し入力欄へ先にフォーカスしてキーボードを出しておく。
 */
export function primeKeyboard() {
  let p = document.getElementById('kbd-primer') as HTMLInputElement | null;
  if (!p) {
    p = document.createElement('input');
    p.id = 'kbd-primer';
    p.setAttribute('aria-hidden', 'true');
    p.tabIndex = -1;
    p.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;border:0;padding:0;pointer-events:none';
    document.body.appendChild(p);
  }
  p.focus({ preventScroll: true });
}

export function caretAtStart(el: HTMLElement): boolean {
  const sel = document.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
  const r = sel.getRangeAt(0);
  if (!el.contains(r.startContainer)) return false;
  const pre = document.createRange();
  pre.selectNodeContents(el);
  pre.setEnd(r.startContainer, r.startOffset);
  const frag = pre.cloneContents();
  if (frag.querySelector('.m, br')) return false;
  return (frag.textContent ?? '').replace(/​/g, '') === '';
}

/** カーソル位置で中身を二つに分け、後ろ側を取り出す（DOM からは取り除かれる） */
export function extractAfterCaret(el: HTMLElement): string {
  const sel = document.getSelection();
  if (!sel || sel.rangeCount === 0) return '';
  const r = sel.getRangeAt(0);
  if (!el.contains(r.endContainer)) return '';
  if (!sel.isCollapsed) r.deleteContents();
  const post = document.createRange();
  post.setStart(r.endContainer, r.endOffset);
  post.setEnd(el, el.childNodes.length);
  const frag = post.extractContents();
  const div = document.createElement('div');
  div.appendChild(frag);
  return div.innerHTML;
}

function makeChip(tex: string): HTMLElement {
  const chip = document.createElement('span');
  chip.className = 'm';
  chip.setAttribute('data-tex', tex);
  chip.setAttribute('contenteditable', 'false');
  chip.innerHTML = renderMath(tex);
  return chip;
}

/** 最後にカーソルがあった位置に文中数式を差し込む */
export function insertMathChip(key: string, tex: string): boolean {
  const el = registry.get(key);
  if (!el || !el.isConnected) return false;
  let r = savedRange && el.contains(savedRange.startContainer) ? savedRange : null;
  if (!r) {
    r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
  }
  r.deleteContents();
  const chip = makeChip(tex);
  const after = document.createTextNode('​');
  const frag = document.createDocumentFragment();
  frag.append(chip, after);
  r.insertNode(frag);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.focus({ preventScroll: true });
  const sel = document.getSelection();
  const c = document.createRange();
  c.setStart(after, after.length);
  c.collapse(true);
  sel?.removeAllRanges();
  sel?.addRange(c);
  savedRange = c.cloneRange();
  return true;
}

export function updateMathChip(el: HTMLElement, chip: HTMLElement, tex: string) {
  if (!tex.trim()) chip.remove();
  else {
    chip.setAttribute('data-tex', tex);
    chip.innerHTML = renderMath(tex);
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** 選択範囲を波線で囲む／外す */
export function toggleWavy(key: string) {
  const el = registry.get(key);
  const sel = document.getSelection();
  if (!el || !sel || sel.rangeCount === 0) return;
  const r = sel.getRangeAt(0);
  if (!el.contains(r.commonAncestorContainer)) return;
  const node = r.commonAncestorContainer;
  const host = (node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement)?.closest('span.wavy');
  if (host && el.contains(host)) {
    host.replaceWith(...Array.from(host.childNodes));
  } else {
    if (r.collapsed) return;
    const span = document.createElement('span');
    span.className = 'wavy';
    span.appendChild(r.extractContents());
    r.insertNode(span);
    sel.removeAllRanges();
    const nr = document.createRange();
    nr.selectNodeContents(span);
    sel.addRange(nr);
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/** 太字・下線（ブラウザ標準の機能を使う） */
export function toggleFormat(cmd: 'bold' | 'underline', key: string) {
  const el = registry.get(key);
  if (!el) return;
  document.execCommand(cmd);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export function insertTextAtCaret(text: string) {
  document.execCommand('insertText', false, text);
}
