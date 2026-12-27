// 印刷用の段落の改行を整える。ブラウザ任せだと、数式の途中や単語の途中で行が変わって読みにくいので、
// 「離したくないところ」を改行しない印（.nw / .fg）で囲む。決まりは次のとおり。
//  1. 数式は途中で折らない。「,」でつながった式は、「,」のところでだけ折る。1行に入らない式は「＝」などのあとで折る
//  2. 「例:」「ex)」「・」「①」などと、そのすぐ後ろの式は離さない。式の前後の括弧や「、」も離さない
//  3. 「A → B」は、1行に入るなら同じ行に置く。入らないときは「→」と、その後ろを離さない
//  4. 最後の行に1〜2文字だけ残さない。単語の途中で切らない
// 測るときは、段落が左寄せになっている前提（.measure の中）。

const FORMULA = '\uFFFC'; // 文章の中の式1つを、この1文字で表す
const ARROW = '\uFFFB';
const BOX = '\uFFFA'; // □数字
const ARROWS = /^\s*\\(?:to|rightarrow|Rightarrow|Leftrightarrow|leftrightarrow|Leftarrow|iff|implies|longrightarrow|Longrightarrow)\s*$/;
const CLOSING = /^[、。，．,.」』）)\]】：:；;]+/;
const OPENING = /[「『（([【]+$/;
const LABEL = /(?:^|[\s。、,・)）])([^\s。、,・()（）:：\uFFFB\uFFFC]{1,6}[:：]|ex[)）]|[(（]\d[)）]|[①-⑳・\uFFFA])[\s\u00a0]*$/;
/** 行の頭の印だけ（「①」「□1」「・」「ex)」「(1)」など） */
const MARK = /^(?:[\s\u00a0・\uFFFA①-⑳]|ex[)）]|[(（]\d[)）])+$/;
const STOP = /[。、]/;

interface Line { left: number; right: number; text: number }

/** 段落の行を調べる。text は、その行の伸び縮みする文字の幅 */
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

/** 段落の中身を、文字と式の並びにする。印で囲んでも、並び（位置の番号）は変わらない */
interface Atom { ch: string; node: Text | HTMLElement; at: number }
function atomsOf(p: HTMLElement): Atom[] {
  const out: Atom[] = [];
  const walk = (node: Node) => {
    if (node instanceof Text) for (let i = 0; i < node.data.length; i++) out.push({ ch: /[→⇒⇔]/.test(node.data[i]) ? ARROW : node.data[i], node, at: i });
    else if (node instanceof HTMLElement) {
      if (node.classList.contains('m')) out.push({ ch: node.querySelector('.boxnum') ? BOX : ARROWS.test(node.getAttribute('data-tex') ?? '') ? ARROW : FORMULA, node, at: 0 });
      else if (node.tagName === 'BR') out.push({ ch: '\n', node, at: 0 });
      else node.childNodes.forEach(walk);
    }
  };
  p.childNodes.forEach(walk);
  return out;
}

const rightOf = (p: HTMLElement) => {
  const st = getComputedStyle(p);
  return p.getBoundingClientRect().right - parseFloat(st.paddingRight) - parseFloat(st.borderRightWidth);
};
const overflows = (p: HTMLElement, el: Element) => Array.from(el.getClientRects()).some((r) => r.right > rightOf(p) + 0.5);

function unwrap(el: Element) {
  el.replaceWith(...Array.from(el.childNodes));
}

/** from 文字目から to 文字目の手前までを、改行しない印で囲む。1行に入らなければ元に戻して null */
function bind(p: HTMLElement, from: number, to: number, cls = 'nw'): HTMLElement | null {
  const a = atomsOf(p);
  if (from < 0 || to > a.length || to - from < 2) return null;
  const range = document.createRange();
  const s = a[from];
  const e = a[to - 1];
  if (s.node instanceof Text) range.setStart(s.node, s.at); else range.setStartBefore(s.node);
  if (e.node instanceof Text) range.setEnd(e.node, e.at + 1); else range.setEndAfter(e.node);
  const span = document.createElement('span');
  span.className = cls;
  span.append(range.extractContents());
  range.insertNode(span);
  if (!overflows(p, span)) return span;
  unwrap(span);
  p.normalize();
  return null;
}

/** 式の中の、折ってよいまとまりを作る。atRelation なら「＝」などのあとでも折る */
function groupFormula(p: HTMLElement, m: HTMLElement, atRelation: boolean) {
  m.querySelectorAll('.fg').forEach(unwrap);
  m.classList.remove('multi');
  const bases = Array.from(m.querySelectorAll<HTMLElement>('.katex-base'));
  if (bases.length < 2) { m.classList.add('whole'); return; }
  const room = rightOf(p) - p.getBoundingClientRect().left;
  const width = (l: HTMLElement[]) => l.reduce((sum, b) => sum + b.getBoundingClientRect().width, 0);
  const endsWith = (b: HTMLElement, cls: string) => {
    const kids = Array.from(b.children).filter((c) => !c.classList.contains('mspace') && !c.classList.contains('katex-strut'));
    return !!kids.length && kids[kids.length - 1].classList.contains(cls);
  };
  const split = (l: HTMLElement[], cls: string) => {
    const out: HTMLElement[][] = [[]];
    l.forEach((b, i) => { out[out.length - 1].push(b); if (i < l.length - 1 && endsWith(b, cls)) out.push([]); });
    return out;
  };
  let groups = split(bases, 'mpunct');
  // 大きすぎるまとまりは「＝」「≦」などのあとで分ける
  groups = groups.flatMap((g) => (atRelation || width(g) > room ? split(g, 'mrel') : [g]));
  if (groups.length === 1 && width(groups[0]) <= room) { m.classList.add('whole'); return; }
  m.classList.remove('whole');
  m.classList.add('multi');
  for (const g of groups) {
    if (width(g) > room) continue; // それでも入らないときは、今までどおり「＋」などのあとで折る
    const span = document.createElement('span');
    span.className = 'fg';
    g[0].before(span);
    span.append(...g);
    span.after(document.createElement('wbr'));
  }
}

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;
/** 単語の始まる位置（式・矢印は、それだけで1語） */
function wordStarts(s: string): number[] {
  const out: number[] = [];
  let i = 0;
  for (const part of s.split(/([\uFFFA\uFFFB\uFFFC])/)) {
    if (segmenter) for (const w of segmenter.segment(part)) out.push(i + w.index);
    else for (let k = 0; k < part.length; k++) out.push(i + k);
    i += part.length;
  }
  return out.filter((w) => !/[0-9０-９]/.test(s[w - 1] ?? '')); // 「1次式」の「1」だけを離さない
}

/** 位置 i の式から、離したくない前の部分（始めの括弧・「例:」「ex)」・行の頭の印）までさかのぼった位置 */
function withLabel(s: string, i: number): number {
  if (MARK.test(s.slice(0, i))) return 0;
  const from = i - (OPENING.exec(s.slice(0, i))?.[0].length ?? 0);
  const label = LABEL.exec(s.slice(0, from));
  return label ? label.index + label[0].indexOf(label[1]) : from;
}

/** n 文字目の手前までが、段落の1行目に収まっているか */
function onFirstLine(p: HTMLElement, n: number): boolean {
  const a = atomsOf(p)[n];
  if (!a) return false;
  const range = document.createRange();
  range.setStart(p, 0);
  if (a.node instanceof Text) range.setEnd(a.node, a.at); else range.setEndBefore(a.node);
  const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0);
  return rects.every((r, i) => i === 0 || r.right > rects[0].left + 1 && r.top < rects[0].bottom);
}

/** 「A → B」をできるだけ同じ行に置く */
function keepArrows(p: HTMLElement, s: string, taken: boolean[]) {
  const starts = wordStarts(s);
  const room = rightOf(p) - p.getBoundingClientRect().left;
  const tie = (from: number, to: number, limit = 1, grow = true) => {
    for (let i = from; i < to; i++) if (taken[i]) return false;
    const height = p.getBoundingClientRect().height;
    const span = bind(p, from, to, 'nw all');
    if (!span) return false;
    if ((limit < 1 && span.getBoundingClientRect().width > room * limit) || (!grow && p.getBoundingClientRect().height > height + 1)) { unwrap(span); p.normalize(); return false; }
    for (let i = from; i < to; i++) taken[i] = true;
    return true;
  };
  const skip = (i: number, step: 1 | -1) => { let k = i; while (/\s/.test(s[k] ?? '')) k += step; return k; };
  let done = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== ARROW || i < done || /[とのはがをも]/.test(s[i + 1] ?? '')) continue; // 「⇒と⇐の両方が」のような、記号としての矢印は対象外
    let from = i;
    while (from > done && !STOP.test(s[from - 1]) && s[from - 1] !== '\n') from--;
    from = Math.min(i, skip(from, 1));
    // 「→」が続くときは、「。」「、」までをひと続きとみる
    let to = i + 1;
    while (to < s.length && !STOP.test(s[to]) && s[to] !== '\n') to++;
    if (STOP.test(s[to] ?? '')) to++;
    done = to;
    if (tie(from, to)) continue;
    // 「→」の前までで1行、「→」から段落の終わりまでで1行に入るなら、下の行は「→ B」だけにする
    const inParens = s.slice(0, i).replace(/[(（][^()（）]*[)）]/g, '').search(/[(（]/) >= 0;
    if (!inParens && onFirstLine(p, i) && tie(i, s.length)) return;
    let left = from;
    for (let k = i; k < to; k++) {
      if (s[k] !== ARROW) continue;
      let end = k + 1;
      while (end < to && s[end] !== ARROW) end++;
      // 全部は入らないときは、組ごとに同じ行に置く
      if (left < k && tie(left, end)) { left = end; continue; }
      // それも入らないときは、「→」のすぐ前の語（式が近ければ、その式から）と、すぐ後ろを離さない
      let near = k;
      if (left < k) {
        const last = skip(k - 1, -1);
        near = s[last] === FORMULA ? last : Math.max(left, ...starts.filter((w) => w <= last));
        const f = s.lastIndexOf(FORMULA, last);
        if (f >= left && last - f <= 5) near = f;
        else while (near > left && last - near < 6 && /[一-龥]/.test(s[near]) && /[一-龥]/.test(s[near - 1])) near--; // 「二次曲線」のような熟語は切らない
        near = Math.max(left, withLabel(s, near));
        while (near < k && taken[near]) near++;
      }
      const head = skip(k + 1, 1);
      const word = s[head] === FORMULA ? head + 1 : starts.find((w) => w > head) ?? end;
      const next = Math.min(end, word + (CLOSING.exec(s.slice(word, end))?.[0].length ?? 0));
      const short = end - next <= 5; // 「とおき、」くらいの短い残りは、行が増えないならいっしょに置く
      if (!tie(near, end, 0.6, !short) && !(short && tie(near, end, 1, false)) && !tie(near, next)) { if (!tie(k, end, 0.6)) tie(k, next); }
      left = end;
    }
  }
}

/** 式と、その前の「例:」や括弧、後ろの「、」や括弧を離さない */
function keepNeighbors(p: HTMLElement, s: string, taken: boolean[]) {
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== FORMULA || taken[i]) continue;
    let from = withLabel(s, i);
    while (from < i && taken[from]) from++;
    let to = i + 1 + (CLOSING.exec(s.slice(i + 1))?.[0].length ?? 0);
    for (let k = i + 1; k < to; k++) if (taken[k]) { to = k; break; }
    if (to - from < 2) continue;
    // 括弧で囲んだ式は、「,」があってもできるだけ括弧ごとまとめる
    let ok = (OPENING.test(s.slice(from, i)) && bind(p, from, to, 'nw all')) || bind(p, from, to);
    if (!ok) {
      groupFormula(p, atomsOf(p)[i].node as HTMLElement, true); // 印と合わせると1行に入らないときは、「＝」のあとで折ってよいことにする
      ok = bind(p, from, to);
    }
    if (ok) for (let k = from; k < to; k++) taken[k] = true;
    else groupFormula(p, atomsOf(p)[i].node as HTMLElement, false);
  }
}

/** 「1次式」「2直線」のように、数字とすぐ後ろの漢字が別の行に分かれていたら、まとめて送る */
function keepNumbers(p: HTMLElement, s: string, taken: boolean[]) {
  for (const hit of s.matchAll(/[0-9]+[一-龥つ]{1,2}/g)) {
    const from = hit.index;
    const to = from + hit[0].length;
    if (taken[from] || taken[to - 1]) continue;
    const range = document.createRange();
    const a = atomsOf(p);
    range.setStart(a[from].node, a[from].at);
    range.setEnd(a[to - 1].node, a[to - 1].at + 1);
    const lefts = Array.from(range.getClientRects()).filter((r) => r.width).map((r) => r.left);
    if (lefts.length > 1 && lefts[lefts.length - 1] < lefts[0] && bind(p, from, to)) for (let i = from; i < to; i++) taken[i] = true;
  }
}

/** 最後の行に1〜2文字だけ残るのを直す。字間を少し詰めて前の行に入れ、入らなければ、単語の切れ目から後ろをまとめて送る */
function fixLastLine(p: HTMLElement, s: string, taken: boolean[]) {
  const before = linesOf(p);
  const em = parseFloat(getComputedStyle(p).fontSize);
  const last = before[before.length - 1];
  if (before.length < 2 || last.right - last.left > em * 2.3) return;
  for (const k of [0.01, 0.02, 0.03, 0.04, 0.05]) {
    p.style.letterSpacing = `${-k}em`;
    if (linesOf(p).length < before.length) return;
  }
  p.style.letterSpacing = '';
  // 最後の行が何文字目から始まるか
  const atoms = atomsOf(p);
  let at = s.length;
  while (at > 0) {
    const a = atoms[at - 1];
    let r: DOMRect;
    if (a.node instanceof Text) { const g = document.createRange(); g.setStart(a.node, a.at); g.setEnd(a.node, a.at + 1); r = g.getBoundingClientRect(); } else r = a.node.getBoundingClientRect();
    if (r.width && r.top + r.bottom < 2 * p.getBoundingClientRect().bottom - em * 2.6 && r.left > last.right) break;
    at--;
  }
  const starts = wordStarts(s);
  if (s.length - at >= 2 && starts.includes(at) && !/[\uFFFA\uFFFC]/.test(s.slice(at))) return; // 2文字の単語が残るだけなら、そのまま
  for (const from of starts.filter((w) => w < at || (w === at && s.length - at >= 2)).reverse()) {
    if (s.length - from > 11) return;
    let k = from;
    while (k > 0 && taken[k] && taken[k - 1]) k--;
    if (s.length - k < 3 || /^[、。，．,.」』）)\]】〉》！？!?ー〜々ぁぃぅぇぉっゃゅょァィゥェォッャュョ\s]/.test(s.slice(k))) continue;
    const span = bind(p, k, s.length);
    if (!span) return;
    if (linesOf(p).length <= before.length) return;
    unwrap(span);
    p.normalize();
    return;
  }
}

/** 段落の改行を整える。変えたら true */
export function tidyLines(wrap: HTMLElement): boolean {
  let changed = false;
  wrap.querySelectorAll<HTMLElement>('.d-p:not(.d-p-center)').forEach((p) => {
    if (linesOf(p).length < 2) return;
    changed = true;
    p.normalize();
    const s = atomsOf(p).map((a) => a.ch).join('');
    const taken: boolean[] = [];
    p.querySelectorAll<HTMLElement>('.m').forEach((m) => groupFormula(p, m, false));
    keepArrows(p, s, taken);
    keepNeighbors(p, s, taken);
    keepNumbers(p, s, taken);
    fixLastLine(p, s, taken);
    // 数文字だけが行の幅いっぱいに引き伸ばされる段落は、左寄せにする
    const right = rightOf(p);
    if (linesOf(p).slice(0, -1).some((l) => right - l.right > l.text * 0.2)) p.classList.add('d-p-loose');
  });
  return changed;
}
