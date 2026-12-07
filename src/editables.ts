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

// ---- 太字・下線・波線 ----
// 3つとも同じ仕組みで動かす：
//  ・何も選ばずに押す → これから入力する文字に効く（もう一度押すと解除）
//  ・文字を選んで押す → 選んだ部分に付ける／外す
export type Fmt = 'bold' | 'underline' | 'wavy';
export type FmtState = Record<Fmt, boolean>;
const ZW = '\u200B';

function isFmt(n: Node, f: Fmt): n is HTMLElement {
  if (n.nodeType !== Node.ELEMENT_NODE) return false;
  const e = n as HTMLElement;
  if (f === 'bold') return e.tagName === 'B' || e.tagName === 'STRONG';
  if (f === 'underline') return e.tagName === 'U';
  return e.tagName === 'SPAN' && e.classList.contains('wavy');
}

function makeFmt(f: Fmt): HTMLElement {
  if (f === 'bold') return document.createElement('b');
  if (f === 'underline') return document.createElement('u');
  const s = document.createElement('span');
  s.className = 'wavy';
  return s;
}

function fmtAncestor(node: Node | null, root: HTMLElement, f: Fmt): HTMLElement | null {
  for (let n = node; n && n !== root; n = n.parentNode) if (isFmt(n, f)) return n;
  return null;
}

const isChip = (n: Node) => n.nodeType === Node.ELEMENT_NODE && (n as HTMLElement).classList.contains('m');

/** カーソル位置にある（＝これから文字が入る）ノード */
function caretNode(r: Range): Node {
  const c = r.startContainer;
  if (c.nodeType === Node.TEXT_NODE) return c;
  let n: Node | undefined = c.childNodes[r.startOffset - 1];
  if (n) {
    while (n.lastChild && !isChip(n)) n = n.lastChild;
    return n;
  }
  return c.childNodes[r.startOffset] ?? c;
}

/** 選択範囲に含まれる、中身のある文字ノード（文中数式の中は除く） */
function textNodesIn(r: Range): Text[] {
  const ca = r.commonAncestorContainer;
  if (ca.nodeType === Node.TEXT_NODE) return (ca as Text).data.replace(/\u200B/g, '') ? [ca as Text] : [];
  const out: Text[] = [];
  const w = document.createTreeWalker(ca, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode() as Text | null; t; t = w.nextNode() as Text | null) {
    if (!r.intersectsNode(t) || !t.data.replace(/\u200B/g, '').trim()) continue;
    if (t.parentElement?.closest('.m')) continue;
    out.push(t);
  }
  return out;
}

function allFormatted(r: Range, root: HTMLElement, f: Fmt): boolean {
  const ts = textNodesIn(r);
  return ts.length > 0 && ts.every((t) => fmtAncestor(t, root, f));
}

/** いまのカーソル（選択範囲）で、太字・下線・波線が効いているか */
export function formatState(key: string | null): FmtState {
  const off: FmtState = { bold: false, underline: false, wavy: false };
  const el = key ? registry.get(key) : null;
  const sel = document.getSelection();
  if (!el || !sel || sel.rangeCount === 0) return off;
  const r = sel.getRangeAt(0);
  if (!el.contains(r.commonAncestorContainer)) return off;
  if (r.collapsed) {
    const n = caretNode(r);
    return { bold: !!fmtAncestor(n, el, 'bold'), underline: !!fmtAncestor(n, el, 'underline'), wavy: !!fmtAncestor(n, el, 'wavy') };
  }
  return { bold: allFormatted(r, el, 'bold'), underline: allFormatted(r, el, 'underline'), wavy: allFormatted(r, el, 'wavy') };
}

function hasContent(n: Node): boolean {
  if ((n.textContent ?? '').replace(/\u200B/g, '') !== '') return true;
  return n.nodeType !== Node.TEXT_NODE && !!(n as Element | DocumentFragment).querySelector?.('.m, br');
}

/**
 * 書式の要素 F を、カーソル位置（r は F の中の一点）で前・中・後ろに分ける。
 * 中は F の外になる。中に置いた見えない文字（ZW）のノードを返す（そこにカーソルを置く）。
 */
function splitOut(F: HTMLElement, r: Range): Text {
  const after = document.createRange();
  after.setStart(r.startContainer, r.startOffset);
  after.setEnd(F, F.childNodes.length);
  const fa = after.extractContents();
  const before = document.createRange();
  before.setStart(F, 0);
  before.setEnd(r.startContainer, r.startOffset);
  const fb = before.extractContents();
  // F に残るのは、カーソルを囲んでいた別の書式の「殻」だけ。その一番内側に ZW を置く
  let n: Node | null = F.lastChild;
  while (n && n.nodeType === Node.ELEMENT_NODE && !isChip(n) && n.lastChild) n = n.lastChild;
  let anchor: Text;
  if (n && n.nodeType === Node.TEXT_NODE) {
    anchor = n as Text;
    if (!anchor.data) anchor.data = ZW;
  } else {
    anchor = document.createTextNode(ZW);
    (n && n.nodeType === Node.ELEMENT_NODE && !isChip(n) ? n : F).appendChild(anchor);
  }
  const parts: Node[] = [];
  if (hasContent(fb)) { const b = F.cloneNode(false); b.appendChild(fb); parts.push(b); }
  parts.push(...Array.from(F.childNodes));
  if (hasContent(fa)) { const a = F.cloneNode(false); a.appendChild(fa); parts.push(a); }
  F.replaceWith(...parts);
  return anchor;
}

function setSel(fn: (r: Range) => void) {
  const sel = document.getSelection();
  if (!sel) return;
  const r = document.createRange();
  fn(r);
  sel.removeAllRanges();
  sel.addRange(r);
}

/** 太字・下線・波線を付ける／外す */
export function toggleFormat(f: Fmt, key: string) {
  const el = registry.get(key);
  const sel = document.getSelection();
  if (!el || !sel || sel.rangeCount === 0) return;
  const r = sel.getRangeAt(0);
  if (!el.contains(r.commonAncestorContainer)) return;

  if (r.collapsed) {
    const F = fmtAncestor(caretNode(r), el, f);
    if (F) {
      // 解除：書式の外に出て、続きを普通の文字で書けるようにする
      const anchor = splitOut(F, r);
      setSel((nr) => { nr.setStart(anchor, anchor.length); nr.collapse(true); });
    } else {
      // 開始：見えない文字を入れた書式の要素を置き、その中で書けるようにする
      const w = makeFmt(f);
      const t = document.createTextNode(ZW);
      w.appendChild(t);
      r.insertNode(w);
      setSel((nr) => { nr.setStart(t, 1); nr.collapse(true); });
    }
  } else {
    const remove = allFormatted(r, el, f);
    const frag = r.extractContents();
    // 選んだ部分の中にある同じ書式は、いったん外す（二重にしない）
    frag.querySelectorAll<HTMLElement>('*').forEach((e) => { if (isFmt(e, f)) e.replaceWith(...Array.from(e.childNodes)); });
    let node: Node;
    if (remove) node = frag;
    else { const w = makeFmt(f); w.appendChild(frag); node = w; }
    const first = node === frag ? frag.firstChild : node;
    const last = node === frag ? frag.lastChild : node;
    const F = remove ? fmtAncestor(caretNode(r), el, f) : null;
    if (F) {
      // 書式の中の一部を外す：その書式を前後に分けて、間に戻す
      const anchor = splitOut(F, r);
      anchor.parentNode!.insertBefore(node, anchor);
    } else {
      r.insertNode(node);
    }
    if (first && last) setSel((nr) => { nr.setStartBefore(first); nr.setEndAfter(last); });
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  formatTick.set(formatTick.get() + 1);
}

/** 書式ボタンの表示を更新するための合図 */
export const formatTick = createStore(0);


export function insertTextAtCaret(text: string) {
  document.execCommand('insertText', false, text);
}
