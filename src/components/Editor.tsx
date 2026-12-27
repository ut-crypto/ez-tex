import type { CSSProperties } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { MAX_INDENT, TEXT_SIZES, noteMark, BLOCK_LABELS, computeSectionNumbers, computeTags, makeBlock, type Block, type BoxBlock, type Doc, type HeadingBlock, type ImageBlock, type ListBlock, type MathBlock, type ParaBlock, type SpaceBlock, type TableBlock, type DocSettings } from '../model';
import { useDocEditor } from '../useDoc';
import { BlockView, Ctx, addInsideBox, shiftIndent, type EditorCtx } from './Blocks';
import { activeEditable, focusKey, formatState, formatTick, getEditable, insertMathChip, insertTextAtCaret, primeKeyboard, toggleFormat, type FmtState } from '../editables';
import { confirmDialog, openMath, toast, useStore } from '../state';
import { chooseImageFile, pictureFromFile, rotatePicture } from '../image';
import { duplicateBlock, findBlock, insertAfter, locate, moveBlock, removeBlock, updateBlock } from '../ops';
import { Sheet, Seg } from './ui';
import { PagesView } from './Preview';
import { useBottomBarStyle } from '../viewport';
import { openEditor } from '../sync/state';

interface Props { initial: Doc; undoTo?: Doc; onBack: () => void; onPreview: (doc: Doc) => void }

/** 文字入力中のキーボードを閉じる（シートを開くとき） */
function blurActive() {
  const a = document.activeElement as HTMLElement | null;
  if (a && a.isContentEditable) a.blur();
  activeEditable.set(null);
}

export function Editor({ initial, undoTo, onBack, onPreview }: Props) {
  const ed = useDocEditor(initial, undoTo);
  const { doc } = ed;
  const docRef = useRef(doc);
  docRef.current = doc;
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState<null | 'add' | 'menu' | 'settings'>(null);
  const [addTarget, setAddTarget] = useState<{ after?: string; box?: string }>({});
  const active = useStore(activeEditable);
  const barStyle = useBottomBarStyle();

  const ctx = useMemo<EditorCtx>(() => ({
    apply: ed.apply,
    getDoc: () => docRef.current,
    select: (id) => setSelected(id),
    openMenu: (id) => { blurActive(); setSelected(id); setSheet('menu'); },
    openAdd: (t) => { blurActive(); setAddTarget(t); setSheet('add'); },
  }), [ed.apply]);

  // 同期側に「いま開いているノート」と「保存前の変更があるか」を知らせる
  useEffect(() => {
    const me = { id: doc.id, dirty: ed.isDirty, apply: (fn: (d: Doc) => Doc) => ed.apply(fn), flush: ed.flush };
    openEditor.current = me;
    return () => { if (openEditor.current === me) openEditor.current = null; };
  }, [doc.id, ed.isDirty, ed.apply, ed.flush]);

  const tags = useMemo(() => computeTags(doc.blocks), [doc.blocks]);
  const nums = useMemo(() => computeSectionNumbers(doc.blocks), [doc.blocks]);

  // パソコンのキーボードでの「元に戻す」
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return;
      if (document.body.classList.contains('math-open')) return;
      e.preventDefault();
      if (e.shiftKey) ed.redo(); else ed.undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ed.undo, ed.redo]);

  const add = (type: Block['type'], patch: Record<string, unknown> = {}) => {
    const blk = { ...makeBlock(type), ...patch } as Block;
    const target = addTarget;
    const place = (d: Doc, b: Block) => {
      if (target.box) return addInsideBox(d, target.box, b);
      const ref = target.after ?? selected ?? d.blocks[d.blocks.length - 1]?.id ?? null;
      return insertAfter(d, ref, b);
    };
    setSheet(null);
    if (blk.type === 'image') {
      // 写真・図：先に画像を選んでもらい、取り込めたら文書に入れる
      void chooseImageFile().then(async (file) => {
        if (!file) return;
        try {
          const pic = await pictureFromFile(file);
          const ib: ImageBlock = { ...blk, ...pic };
          ed.apply((d) => place(d, ib));
          setSelected(ib.id);
        } catch (e) {
          toast((e as Error).message || '画像を取り込めませんでした');
        }
      });
      return;
    }
    if (blk.type === 'math') {
      // 数式は「完了」を押したときに初めて文書に入れる（空の数式を残さない）
      openMath({
        tex: '',
        mode: 'block',
        tag: { mode: 'none', text: '' },
        onDone: (tex, t) => {
          if (!tex) return;
          const mb: MathBlock = { ...blk, tex, tag: t?.mode ?? 'none', tagText: t?.text ?? '' };
          ed.apply((d) => place(d, mb));
          setSelected(mb.id);
        },
      });
      return;
    }
    const titledBox = blk.type === 'box' && (blk.style === 'titled' || blk.style === 'problem' || blk.style === 'legend');
    const textual = blk.type === 'para' || blk.type === 'heading' || blk.type === 'list' || blk.type === 'table' || blk.type === 'box';
    if (textual) primeKeyboard();
    ed.apply((d) => place(d, blk));
    setSelected(blk.id);
    if (blk.type === 'para' || blk.type === 'heading') focusKey(blk.id, 'start');
    else if (blk.type === 'list') focusKey(`${blk.id}:0`, 'start');
    else if (blk.type === 'table') focusKey(`${blk.id}:0:0`, 'start');
    else if (blk.type === 'box') focusKey(titledBox ? `${blk.id}:title` : `${blk.children[0]?.id}`, 'end');
  };

  const editMath = (b: MathBlock) => {
    openMath({
      tex: b.tex,
      mode: 'block',
      tag: { mode: b.tag, text: b.tagText },
      onDone: (tex, t) => {
        if (!tex) { ed.apply((d) => removeBlock(d, b.id)); return; }
        ed.apply((d) => updateBlock(d, b.id, (x) => ({ ...(x as MathBlock), tex, tag: t?.mode ?? 'none', tagText: t?.text ?? '' })));
      },
    });
  };

  const insertInlineMath = () => {
    const key = activeEditable.get();
    if (!key) return;
    openMath({
      tex: '',
      mode: 'inline',
      onDone: (tex) => { if (tex) insertMathChip(key, tex); else getEditable(key)?.focus(); },
      onCancel: () => getEditable(key)?.focus(),
    });
  };

  const sel = selected ? findBlock(doc, selected) : null;

  return (
    <Ctx.Provider value={ctx}>
      <div class="screen editor">
        <header class="topbar">
          <button class="icon-btn" aria-label="ノート一覧に戻る" onClick={async () => { await ed.flush(); onBack(); }}>‹</button>
          <input
            class="title-input"
            value={doc.title}
            aria-label="ノートの名前"
            placeholder="ノートの名前"
            onInput={(e) => { const v = (e.target as HTMLInputElement).value; ed.apply((d) => ({ ...d, title: v }), 'title'); }}
          />
          <button class="icon-btn" aria-label="元に戻す" disabled={!ed.canUndo} onClick={ed.undo}>↶</button>
          <button class="icon-btn" aria-label="やり直す" disabled={!ed.canRedo} onClick={ed.redo}>↷</button>
          <button class="icon-btn" aria-label="用紙・段組みの設定" onClick={() => setSheet('settings')}>⚙</button>
          <button class="btn primary small" onClick={async () => { await ed.flush(); onPreview(docRef.current); }}>印刷</button>
        </header>

        <main
          class={`page-edit doc doc-${doc.settings.font}`}
          onPointerDown={(e) => { if (e.target === e.currentTarget) setSelected(null); }}
        >
          {doc.blocks.map((b) => (
            <BlockView key={b.id} block={b} selected={selected} tag={tags.get(b.id)} num={nums.get(b.id)} tags={tags} twoCol={doc.settings.columns === 2} />
          ))}
          {doc.blocks.length === 0 && <p class="empty-hint">下の「＋ 追加」から、見出し・文章・数式などを追加しましょう。</p>}
          <div class="tail-space" onPointerDown={() => setSelected(null)} />
        </main>

        {active ? (
          <FormatBar
            barStyle={barStyle}
            onMath={insertInlineMath}
            onAdd={() => ctx.openAdd({})}
            onIndent={(delta) => { const id = (activeEditable.get() ?? '').split(':')[0]; if (id) shiftIndent(ctx, id, delta); }}
          />
        ) : (
          <div class="bottombar" style={barStyle}>
            <button class="btn big" onClick={() => { setAddTarget({}); setSheet('add'); }}>＋ 追加</button>
            <button class="btn big accent" onClick={() => { setAddTarget({}); add('math'); }}>∑ 数式</button>
          </div>
        )}

        {sheet === 'add' && <AddSheet inBox={!!addTarget.box} twoCol={doc.settings.columns === 2} onClose={() => setSheet(null)} onAdd={add} />}
        {sheet === 'menu' && sel && (
          <BlockMenu
            b={sel}
            inBox={!!locate(doc, sel.id)?.boxId}
            twoCol={doc.settings.columns === 2}
            onClose={() => setSheet(null)}
            apply={ed.apply}
            onEditMath={() => { setSheet(null); editMath(sel as MathBlock); }}
            onDeleted={() => { setSheet(null); setSelected(null); }}
            onDuplicated={(id) => setSelected(id)}
          />
        )}
        {sheet === 'settings' && (
          <SettingsSheet doc={doc} onClose={() => setSheet(null)} onChange={(s, key) => ed.apply((d) => ({ ...d, settings: { ...d.settings, ...s } }), key)} />
        )}
      </div>
    </Ctx.Provider>
  );
}

const SYMBOLS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '▷', '▶', '■', '□', '◆', '●', '○', '△', '∴', '∵', '…'];
/** □数字（四角で囲んだ数字）。文字としては無いので、文中の数式（\boxed）として入れる */
const BOXED = Array.from({ length: 10 }, (_, i) => String(i + 1));

/** カーソル位置で効いている書式（ボタンの表示用）。カーソルが動くたびに更新する */
function useFormatState(): FmtState {
  const [st, setSt] = useState<FmtState>(() => formatState(activeEditable.get()));
  useEffect(() => {
    const upd = () => setSt(formatState(activeEditable.get()));
    document.addEventListener('selectionchange', upd);
    document.addEventListener('input', upd, true);
    const un1 = formatTick.subscribe(upd);
    const un2 = activeEditable.subscribe(upd);
    upd();
    return () => {
      document.removeEventListener('selectionchange', upd);
      document.removeEventListener('input', upd, true);
      un1();
      un2();
    };
  }, []);
  return st;
}

function FormatBar({ barStyle, onMath, onAdd, onIndent }: { barStyle: CSSProperties; onMath: () => void; onAdd: () => void; onIndent: (delta: number) => void }) {
  const [sym, setSym] = useState(false);
  const st = useFormatState();
  const keep = (e: Event) => e.preventDefault();
  const key = () => activeEditable.get() ?? '';
  return (
    <div class="formatbar" style={barStyle} onPointerDown={keep}>
      {sym && (
        <div class="symrow">
          {SYMBOLS.slice(0, 10).map((s) => <button class="sym" onPointerDown={keep} onClick={() => insertTextAtCaret(s)}>{s}</button>)}
          {BOXED.map((n) => <button class="sym" aria-label={`四角で囲んだ${n}`} onPointerDown={keep} onClick={() => insertMathChip(key(), `\\boxed{${n}}`)}><span class="sym-box">{n}</span></button>)}
          {SYMBOLS.slice(10).map((s) => <button class="sym" onPointerDown={keep} onClick={() => insertTextAtCaret(s)}>{s}</button>)}
        </div>
      )}
      <div class="fmtrow">
        <button class="fmt accent" onPointerDown={keep} onClick={onMath}>∑ 数式</button>
        <button class={`fmt ${st.bold ? 'on' : ''}`} aria-label="太字" aria-pressed={st.bold} onPointerDown={keep} onClick={() => toggleFormat('bold', key())}><b>B</b></button>
        <button class={`fmt ${st.underline ? 'on' : ''}`} aria-label="下線" aria-pressed={st.underline} onPointerDown={keep} onClick={() => toggleFormat('underline', key())}><u>U</u></button>
        <button class={`fmt ${st.wavy ? 'on' : ''}`} aria-label="波線" aria-pressed={st.wavy} onPointerDown={keep} onClick={() => toggleFormat('wavy', key())}><span class="wavy">波</span></button>
        <button class={`fmt ${sym ? 'on' : ''}`} aria-label="記号" onPointerDown={keep} onClick={() => setSym(!sym)}>①※</button>
        <button class="fmt" aria-label="字下げを戻す" title="字下げを戻す（Shift+Tab）" onPointerDown={keep} onClick={() => onIndent(-1)}>⇤</button>
        <button class="fmt" aria-label="1字下げる" title="1字下げる（Tab）" onPointerDown={keep} onClick={() => onIndent(1)}>⇥</button>
        <button class="fmt add" onPointerDown={keep} onClick={onAdd}>＋ 追加</button>
      </div>
    </div>
  );
}

interface AddItem { label: string; icon: string; type: Block['type']; patch?: Record<string, unknown>; note?: string; top?: boolean }
const ADD_ITEMS: AddItem[] = [
  { label: '文章', icon: '¶', type: 'para' },
  { label: '数式', icon: '∑', type: 'math' },
  { label: '見出し', icon: '❷', type: 'heading', patch: { level: 'section', numbered: true }, note: '番号付き' },
  { label: '小見出し', icon: 'H', type: 'heading', patch: { level: 'sub', numbered: false } },
  { label: '帯つき見出し', icon: '■▬', type: 'heading', patch: { level: 'band', numbered: false } },
  { label: 'タグ見出し', icon: '⟩', type: 'heading', patch: { level: 'tag', numbered: false }, note: '(3)について 等' },
  { label: 'タイトル', icon: 'T', type: 'heading', patch: { level: 'title', numbered: false } },
  { label: '写真・図', icon: '▣', type: 'image', note: '写真や画像' },
  { label: '問題の枠', icon: '▌', type: 'box', patch: { style: 'problem', span: true, title: '第1問' }, top: true, note: '2段組みでは全幅' },
  { label: 'タイトル付きの枠', icon: '▭', type: 'box', patch: { style: 'titled' }, top: true },
  { label: '見出し付きの枠', icon: '【】', type: 'box', patch: { style: 'legend', title: '【改題】' }, top: true, note: '枠線上に見出し' },
  { label: '網掛けの枠', icon: '▒', type: 'box', patch: { style: 'shaded' }, top: true },
  { label: '枠線だけ', icon: '□', type: 'box', patch: { style: 'frame' }, top: true },
  { label: '太枠', icon: '▢', type: 'box', patch: { style: 'bold' }, top: true },
  { label: '点線の枠', icon: '⬚', type: 'box', patch: { style: 'dashed' }, top: true },
  { label: '箇条書き', icon: '・', type: 'list', patch: { style: 'bullet' } },
  { label: '番号付き', icon: '(1)', type: 'list', patch: { style: 'paren' } },
  { label: '表', icon: '▦', type: 'table' },
  { label: '補足', icon: '▶', type: 'para', patch: { variant: 'note' } },
  { label: '余白・解答欄', icon: '▯', type: 'space' },
  { label: '区切り線', icon: '―', type: 'hr' },
  { label: '改ページ', icon: '⤓', type: 'pagebreak', top: true },
  { label: '段替え', icon: '⇥', type: 'colbreak', top: true, note: '2段組み用' },
];

function AddSheet({ inBox, twoCol, onClose, onAdd }: { inBox: boolean; twoCol: boolean; onClose: () => void; onAdd: (t: Block['type'], p?: Record<string, unknown>) => void }) {
  return (
    <Sheet title={inBox ? '枠の中に追加' : '追加する部品'} onClose={onClose}>
      {!inBox && twoCol && <p class="hint add-hint">2段組みで段をまたいで全幅にしたいときは、追加したあと「⋯」→「全幅」を選びます。</p>}
      <div class="add-grid">
        {ADD_ITEMS.filter((it) => !(inBox && it.top)).map((it) => (
          <button class="add-item" onClick={() => onAdd(it.type, it.patch)}>
            <span class="add-ic">{it.icon}</span>
            <span class="add-lb">{it.label}</span>
            {it.note && <small>{it.note}</small>}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

type TextStyle = 'title' | 'section' | 'section-nonum' | 'band' | 'sub' | 'tag' | 'body' | 'plain' | 'center' | 'note';
const TEXT_STYLES: { v: TextStyle; label: string }[] = [
  { v: 'title', label: 'タイトル' },
  { v: 'section', label: '見出し（番号付き）' },
  { v: 'section-nonum', label: '見出し（番号なし）' },
  { v: 'band', label: '見出し（■と帯）' },
  { v: 'sub', label: '小見出し' },
  { v: 'tag', label: 'タグ見出し' },
  { v: 'body', label: '本文（1字下げ）' },
  { v: 'plain', label: '本文（字下げなし）' },
  { v: 'center', label: '中央揃え' },
  { v: 'note', label: '補足（小さい字）' },
];

function textStyleOf(b: HeadingBlock | ParaBlock): TextStyle {
  if (b.type === 'heading') return b.level === 'section' ? (b.numbered ? 'section' : 'section-nonum') : b.level;
  return b.variant;
}

function convertText(b: HeadingBlock | ParaBlock, v: TextStyle): Block {
  if (v === 'title' || v === 'section' || v === 'section-nonum' || v === 'sub' || v === 'band' || v === 'tag') {
    const level = v === 'section-nonum' ? 'section' : v;
    return { id: b.id, type: 'heading', level, numbered: v === 'section', html: b.html, span: b.span };
  }
  return { id: b.id, type: 'para', variant: v, html: b.html, span: b.span, ...(b.type === 'para' ? { indent: b.indent, size: b.size, mark: b.mark } : {}) };
}

interface MenuProps {
  b: Block;
  inBox: boolean;
  twoCol: boolean;
  onClose: () => void;
  apply: (fn: (d: Doc) => Doc, coalesce?: string) => void;
  onEditMath: () => void;
  onDeleted: () => void;
  onDuplicated: (id: string) => void;
}

function BlockMenu({ b, inBox, twoCol, onClose, apply, onEditMath, onDeleted, onDuplicated }: MenuProps) {
  const up = (fn: (x: Block) => Block, key?: string) => apply((d) => updateBlock(d, b.id, fn), key);
  const spannable = !inBox && b.type !== 'pagebreak' && b.type !== 'colbreak' && !(b.type === 'image' && b.cover);
  const alwaysSpan = b.type === 'heading' && b.level === 'title';
  const replaceImage = () => {
    void chooseImageFile().then(async (file) => {
      if (!file) return;
      try {
        const pic = await pictureFromFile(file);
        up((x) => ({ ...(x as ImageBlock), ...pic }));
      } catch (e) {
        toast((e as Error).message || '画像を取り込めませんでした');
      }
    });
  };
  return (
    <Sheet title={BLOCK_LABELS[b.type]} onClose={onClose}>
      <div class="menu-actions">
        <button class="btn" onClick={() => apply((d) => moveBlock(d, b.id, -1))}>↑ 上へ</button>
        <button class="btn" onClick={() => apply((d) => moveBlock(d, b.id, 1))}>↓ 下へ</button>
        <button class="btn" onClick={() => { let id: string | null = null; apply((d) => { const r = duplicateBlock(d, b.id); id = r.newId; return r.doc; }); if (id) onDuplicated(id); }}>複製</button>
        <button class="btn danger" onClick={async () => {
          if (b.type === 'box' && b.children.length > 0 && !(await confirmDialog('枠と、その中身をまとめて削除しますか？', '削除', true))) return;
          apply((d) => removeBlock(d, b.id));
          onDeleted();
        }}>削除</button>
      </div>

      {spannable && (
        <div class="field">
          <div class="lbl">2段組みのときの幅</div>
          {alwaysSpan ? (
            <div class="hint">タイトルは、いつも2段をまたいで全幅になります。</div>
          ) : (
            <Seg
              value={'span' in b && b.span ? 'span' : 'col'}
              options={[['col', '段の中'], ['span', '全幅（2段をまたぐ）']]}
              onChange={(v) => up((x) => ({ ...x, span: v === 'span' }) as Block)}
            />
          )}
          {!twoCol && !alwaysSpan && <div class="hint">いまは1段組みです。用紙の設定で2段にしたときに効きます。</div>}
        </div>
      )}

      {(b.type === 'heading' || b.type === 'para') && (
        <div class="field">
          <div class="lbl">スタイル</div>
          <div class="opt-list">
            {TEXT_STYLES.map((s) => (
              <button class={`opt ${textStyleOf(b) === s.v ? 'on' : ''}`} onClick={() => up((x) => convertText(x as HeadingBlock | ParaBlock, s.v))}>{s.label}</button>
            ))}
          </div>
        </div>
      )}

      {b.type === 'math' && (
        <>
          <button class="btn primary wide" onClick={onEditMath}>数式を編集</button>
          <div class="field">
            <div class="lbl">配置</div>
            <Seg value={b.align} options={[['center', '中央'], ['left', '左寄せ']]} onChange={(v) => up((x) => ({ ...(x as MathBlock), align: v as MathBlock['align'] }))} />
          </div>
          <div class="field">
            <div class="lbl">式番号</div>
            <Seg value={b.tag} options={[['none', 'なし'], ['auto', '……① 自動'], ['custom', '指定']]} onChange={(v) => up((x) => ({ ...(x as MathBlock), tag: v as MathBlock['tag'] }))} />
            {b.tag === 'custom' && (
              <input class="input" value={b.tagText} placeholder="例：(*)、(A)" onInput={(e) => up((x) => ({ ...(x as MathBlock), tagText: (e.target as HTMLInputElement).value }), 'tag:' + b.id)} />
            )}
          </div>
        </>
      )}

      {(b.type === 'para' || b.type === 'list') && (
        <>
          <div class="field">
            <div class="lbl">字下げ（Tab／Shift+Tab でも変えられます）</div>
            <div class="stepper">
              <button class="btn" disabled={(b.indent ?? 0) <= 0} onClick={() => up((x) => ({ ...(x as ParaBlock), indent: Math.max(0, ((x as ParaBlock).indent ?? 0) - 1) }))}>－</button>
              <span>{b.indent ?? 0} 字</span>
              <button class="btn" disabled={(b.indent ?? 0) >= MAX_INDENT} onClick={() => up((x) => ({ ...(x as ParaBlock), indent: Math.min(MAX_INDENT, ((x as ParaBlock).indent ?? 0) + 1) }))}>＋</button>
            </div>
          </div>
          {b.type === 'para' && b.variant === 'note' && (
            <div class="field">
              <div class="lbl">先頭の ▶</div>
              <Seg value={noteMark(b) ? 'on' : 'off'} options={[['on', '付ける'], ['off', '付けない']]} onChange={(v) => up((x) => ({ ...(x as ParaBlock), mark: v === 'on' }))} />
              <div class="hint">決めていないときは、字下げした補足（例など）には付きません。</div>
            </div>
          )}
          <div class="field">
            <div class="lbl">文字の大きさ</div>
            <Seg value={b.size ?? 'm'} options={(Object.keys(TEXT_SIZES) as (keyof typeof TEXT_SIZES)[]).map((k) => [k, ({ xs: '特小', s: '小', m: 'ふつう', l: '大', xl: '特大' } as const)[k]])} onChange={(v) => up((x) => ({ ...(x as ParaBlock), size: v as ParaBlock['size'] }))} />
          </div>
        </>
      )}

      {b.type === 'list' && (
        <div class="field">
          <div class="lbl">記号</div>
          <Seg value={b.style} options={[['bullet', '・'], ['num', '1.'], ['paren', '(1)'], ['roman', '(i)'], ['circled', '①']]} onChange={(v) => up((x) => ({ ...(x as ListBlock), style: v as ListBlock['style'] }))} />
        </div>
      )}

      {b.type === 'table' && (
        <div class="field">
          <div class="lbl">見出しのセル（灰色）</div>
          <div class="opt-list">
            <button class={`opt ${b.headerRow ? 'on' : ''}`} onClick={() => up((x) => ({ ...(x as TableBlock), headerRow: !(x as TableBlock).headerRow }))}>1行目</button>
            <button class={`opt ${b.headerCol ? 'on' : ''}`} onClick={() => up((x) => ({ ...(x as TableBlock), headerCol: !(x as TableBlock).headerCol }))}>1列目</button>
          </div>
          <div class="hint">行・列の追加と削除は、表を選んだときに下に出るボタンでできます。</div>
        </div>
      )}

      {b.type === 'box' && (
        <div class="field">
          <div class="lbl">枠の種類</div>
          <div class="opt-list">
            {([['titled', 'タイトル付き'], ['problem', '問題（左に太線）'], ['legend', '枠線上に見出し'], ['shaded', '網掛け'], ['frame', '枠線だけ'], ['bold', '太枠'], ['dashed', '点線']] as const).map(([v, label]) => (
              <button class={`opt ${b.style === v ? 'on' : ''}`} onClick={() => up((x) => ({ ...(x as BoxBlock), style: v, title: (x as BoxBlock).title || (v === 'problem' ? '第1問' : v === 'legend' ? '【改題】' : '') }))}>{label}</button>
            ))}
          </div>
        </div>
      )}

      {b.type === 'image' && (
        <>
          {!inBox && (
            <div class="field">
              <div class="lbl">置き方</div>
              <Seg value={b.cover ? 'cover' : 'normal'} options={[['normal', 'ふつう'], ['cover', '表紙（1ページ全面）']]} onChange={(v) => up((x) => ({ ...(x as ImageBlock), cover: v === 'cover' }))} />
              {b.cover && <div class="hint">1ページいっぱいに置きます（印刷で切れないよう、周りに5mmの余白が付きます）。縦横比が用紙と違うときは、はみ出す分が切れます。ページ番号は付かず、次のページから数えます。</div>}
            </div>
          )}
          {!b.cover && <><div class="field">
            <div class="lbl">幅（段の幅に対して）</div>
            <Seg value={String(b.width)} options={[['25', '25%'], ['33', '33%'], ['50', '50%'], ['70', '70%'], ['100', '100%']]} onChange={(v) => up((x) => ({ ...(x as ImageBlock), width: Number(v) }))} />
          </div>
          <div class="field">
            <div class="lbl">配置</div>
            <Seg value={b.align} options={[['left', '左'], ['center', '中央'], ['right', '右']]} onChange={(v) => up((x) => ({ ...(x as ImageBlock), align: v as ImageBlock['align'] }))} />
          </div></>}
          <div class="field">
            <div class="lbl">画像</div>
            <div class="opt-list">
              <button class="opt" onClick={async () => { const p = await rotatePicture(b); up((x) => ({ ...(x as ImageBlock), ...p })); }}>↻ 右に90°回す</button>
              <button class="opt" onClick={replaceImage}>差し替える</button>
            </div>
            {!b.cover && <div class="hint">キャプションは、画像を選んだときに下に出る欄に書けます。</div>}
          </div>
        </>
      )}

      {b.type === 'space' && (
        <>
          <div class="field">
            <div class="lbl">高さ</div>
            <div class="stepper">
              <button class="btn" disabled={b.lines <= 1} onClick={() => up((x) => ({ ...(x as SpaceBlock), lines: Math.max(1, (x as SpaceBlock).lines - 1) }))}>－</button>
              <span>{b.lines} 行</span>
              <button class="btn" disabled={b.lines >= 40} onClick={() => up((x) => ({ ...(x as SpaceBlock), lines: Math.min(40, (x as SpaceBlock).lines + 1) }))}>＋</button>
            </div>
          </div>
          <div class="field">
            <div class="lbl">見た目</div>
            <Seg value={b.style} options={[['blank', '空白'], ['lines', '罫線'], ['box', '枠']]} onChange={(v) => up((x) => ({ ...(x as SpaceBlock), style: v as SpaceBlock['style'] }))} />
          </div>
          <div class="field">
            <div class="lbl">ラベル（任意）</div>
            <input class="input" value={b.label} placeholder="例：解答欄" onInput={(e) => up((x) => ({ ...(x as SpaceBlock), label: (e.target as HTMLInputElement).value }), 'label:' + b.id)} />
          </div>
        </>
      )}
    </Sheet>
  );
}

function SettingsSheet({ doc, onChange, onClose }: { doc: Doc; onChange: (s: Partial<DocSettings>, coalesce?: string) => void; onClose: () => void }) {
  const s = doc.settings;
  // 後ろに「印刷したときの見え方」を出し、設定を変えるとその場で組み直す。
  // 上端のつまみで高さを変えられ、その高さは次に開いたときも使う
  const behind = (
    <>
      <div class="behind-label">印刷したときの見え方（つまみを下げると広く見えます）</div>
      <PagesView doc={doc} delay={250} />
    </>
  );
  return (
    <Sheet title="用紙と文字の設定" onClose={onClose} resizable="settings" defaultRatio={0.55} behind={behind}>
      <div class="field"><div class="lbl">用紙</div><Seg value={s.paper} options={[['A4', 'A4'], ['B5', 'B5']]} onChange={(v) => onChange({ paper: v as DocSettings['paper'] })} /></div>
      <div class="field"><div class="lbl">段組み（印刷・PDF）</div><Seg value={String(s.columns)} options={[['1', '1段'], ['2', '2段']]} onChange={(v) => onChange({ columns: v === '2' ? 2 : 1 })} /></div>
      <div class="field"><div class="lbl">書体</div><Seg value={s.font} options={[['mincho', '明朝（参考書風）'], ['gothic', 'ゴシック']]} onChange={(v) => onChange({ font: v as DocSettings['font'] })} /></div>
      <div class="field"><div class="lbl">文字の大きさ（印刷）</div><Seg value={s.size} options={[['small', '小'], ['normal', '中'], ['large', '大']]} onChange={(v) => onChange({ size: v as DocSettings['size'] })} /></div>
      <div class="field"><div class="lbl">文中の分数の大きさ（印刷）</div><Seg value={s.frac} options={[['normal', '標準'], ['large', '大'], ['xlarge', '特大']]} onChange={(v) => onChange({ frac: v as DocSettings['frac'] })} /></div>
      <div class="field">
        <div class="lbl">ページ上部の共通の文字（任意）</div>
        <div class="two">
          <input class="input" value={s.headerLeft} placeholder="左（例：入試数学演習 第33回）" onInput={(e) => onChange({ headerLeft: (e.target as HTMLInputElement).value }, 'hl')} />
          <input class="input" value={s.headerRight} placeholder="右（例：第24回）" onInput={(e) => onChange({ headerRight: (e.target as HTMLInputElement).value }, 'hr')} />
        </div>
      </div>
      <div class="field">
        <div class="lbl">ページ番号</div>
        <Seg value={s.pageNumber} options={[['none', 'なし'], ['bottom', '下の中央'], ['top-left', '上の左（黒丸）'], ['top-outer', '上の外側（見開き）']]} onChange={(v) => onChange({ pageNumber: v as DocSettings['pageNumber'] })} />
        {s.pageNumber === 'top-outer' && <div class="hint">偶数ページは左上、奇数ページは右上に出ます（本と同じ並び）。</div>}
        {s.pageNumber !== 'none' && (
          <label class="inline-field">
            最初のページの番号
            <input class="input num" type="number" inputMode="numeric" min={0} max={9999} value={s.pageStart} onInput={(e) => { const n = parseInt((e.target as HTMLInputElement).value, 10); if (Number.isFinite(n)) onChange({ pageStart: Math.max(0, Math.min(9999, n)) }, 'ps'); }} />
          </label>
        )}
      </div>
      <div class="field"><div class="lbl">ページ下の横線</div><Seg value={s.footerRule ? 'on' : 'off'} options={[['off', 'なし'], ['on', 'あり']]} onChange={(v) => onChange({ footerRule: v === 'on' })} /></div>
    </Sheet>
  );
}
