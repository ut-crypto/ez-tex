// 編集画面の各ブロック
import { createContext } from 'preact';
import { memo } from 'preact/compat';
import { useContext } from 'preact/hooks';
import type { Block, BoxBlock, Doc, HeadingBlock, InnerBlock, ListBlock, MathBlock, ParaBlock, SpaceBlock, TableBlock } from '../model';
import { makeBlock } from '../model';
import { RichText } from './RichText';
import { mathBlockHTML } from '../render';
import { richIsEmpty, richToText } from '../rich';
import { focusKey } from '../editables';
import { openMath } from '../state';
import { editableKeys, findBlock, insertAfter, removeBlock, updateBlock, appendToBox } from '../ops';

export interface EditorCtx {
  apply: (fn: (d: Doc) => Doc, coalesce?: string) => void;
  getDoc: () => Doc;
  select: (id: string | null) => void;
  openMenu: (id: string) => void;
  openAdd: (target: { after?: string; box?: string }) => void;
}
export const Ctx = createContext<EditorCtx>(null as unknown as EditorCtx);

interface BlockProps { block: Block; selected: string | null; tag?: string; num?: number; tags: Map<string, string> }

function setHtml<T extends Block>(ctx: EditorCtx, id: string, patch: (b: T) => T, key: string) {
  ctx.apply((d) => updateBlock(d, id, (b) => patch(b as T)), key);
}

/** 前の入力欄へカーソルを移す */
function focusPrev(ctx: EditorCtx, key: string) {
  const keys = editableKeys(ctx.getDoc());
  const i = keys.indexOf(key);
  if (i > 0) focusKey(keys[i - 1], 'end');
}

export const BlockView = memo(function BlockView({ block, selected, tag, num, tags }: BlockProps) {
  const ctx = useContext(Ctx);
  const isSel = selected === block.id;
  const inner = (() => {
    switch (block.type) {
      case 'heading': return <HeadingView b={block} num={num} />;
      case 'para': return <ParaView b={block} />;
      case 'math': return <MathView b={block} tag={tag} />;
      case 'list': return <ListView b={block} />;
      case 'table': return <TableView b={block} selected={isSel} />;
      case 'box': return <BoxView b={block} selected={selected} tags={tags} />;
      case 'space': return <SpaceView b={block} />;
      case 'hr': return <hr class="d-hr" />;
      case 'pagebreak': return <div class="brk">改ページ</div>;
      case 'colbreak': return <div class="brk">段替え（2段組みのとき）</div>;
    }
  })();
  return (
    <div
      class={`blk blk-${block.type} ${isSel ? 'sel' : ''}`}
      data-id={block.id}
      onPointerDown={(e) => {
        // 枠の中のブロックを押したときは、内側のブロックを選ぶ
        if ((e.target as HTMLElement).closest('.blk') !== e.currentTarget) return;
        ctx.select(block.id);
      }}
    >
      {inner}
      {isSel && (
        <button class="blk-handle" aria-label="このブロックの操作" onPointerDown={(e) => e.stopPropagation()} onClick={() => ctx.openMenu(block.id)}>
          ⋯
        </button>
      )}
    </div>
  );
}, (a, b) => a.block === b.block && a.tag === b.tag && a.num === b.num && (a.selected === b.selected || (a.block.type !== 'box' && a.selected !== a.block.id && b.selected !== b.block.id)) && (a.block.type !== 'box' || a.tags === b.tags));

function HeadingView({ b, num }: { b: HeadingBlock; num?: number }) {
  const ctx = useContext(Ctx);
  const cls = b.level === 'title' ? 'd-title' : b.level === 'section' ? 'd-sec' : 'd-sub';
  const ph = b.level === 'title' ? 'タイトル（例：第24回 平面上の曲線）' : b.level === 'section' ? '見出し' : '小見出し';
  return (
    <div class={cls}>
      {b.level === 'section' && num ? <span class="d-num">{num}</span> : null}
      <RichText
        k={b.id}
        class="d-sec-t"
        html={b.html}
        placeholder={ph}
        onFocus={() => ctx.select(b.id)}
        onChange={(html) => ctx.apply((d) => {
          const nd = updateBlock(d, b.id, (x) => ({ ...x, html }) as Block);
          if (b.level !== 'title') return nd;
          // ノート名が未設定か、タイトル見出しと同じだったときは、ノート名も一緒に変える
          const prevText = richToText((findBlock(d, b.id) as HeadingBlock | null)?.html ?? '');
          if (d.title !== '無題のノート' && d.title !== prevText) return nd;
          return { ...nd, title: richToText(html) || '無題のノート' };
        }, 'text:' + b.id)}
        onEnter={(before, after) => {
          const p = { ...(makeBlock('para') as ParaBlock), html: after };
          ctx.apply((d) => insertAfter(updateBlock(d, b.id, (x) => ({ ...x, html: before }) as Block), b.id, p));
          focusKey(p.id, 'start');
        }}
        onBackspaceAtStart={(html) => {
          if (!richIsEmpty(html)) return;
          ctx.apply((d) => removeBlock(d, b.id));
          focusPrev(ctx, b.id);
        }}
      />
    </div>
  );
}

function ParaView({ b }: { b: ParaBlock }) {
  const ctx = useContext(Ctx);
  return (
    <RichText
      k={b.id}
      class={`d-p d-p-${b.variant}`}
      html={b.html}
      placeholder={b.variant === 'note' ? '補足（小さめの文字）' : '文章を入力。「∑ 数式」で文中に数式を入れられます'}
      onFocus={() => ctx.select(b.id)}
      onChange={(html) => setHtml<ParaBlock>(ctx, b.id, (x) => ({ ...x, html }), 'text:' + b.id)}
      onEnter={(before, after) => {
        const p: ParaBlock = { ...(makeBlock('para') as ParaBlock), variant: b.variant, html: after };
        ctx.apply((d) => insertAfter(updateBlock(d, b.id, (x) => ({ ...x, html: before }) as Block), b.id, p));
        focusKey(p.id, 'start');
      }}
      onBackspaceAtStart={(html) => {
        const d = ctx.getDoc();
        const keys = editableKeys(d);
        const prevKey = keys[keys.indexOf(b.id) - 1];
        const prev = prevKey ? findBlock(d, prevKey) : null;
        if (prev && (prev.type === 'para' || prev.type === 'heading')) {
          // 前の段落・見出しにつなげる
          const joined = prev.html + html;
          ctx.apply((dd) => removeBlock(updateBlock(dd, prev.id, (x) => ({ ...x, html: joined }) as Block), b.id));
          focusKey(prev.id, 'end');
        } else if (richIsEmpty(html)) {
          ctx.apply((dd) => removeBlock(dd, b.id));
          focusPrev(ctx, b.id);
        }
      }}
    />
  );
}

function MathView({ b, tag }: { b: MathBlock; tag?: string }) {
  const ctx = useContext(Ctx);
  const edit = () => {
    ctx.select(b.id);
    openMath({
      tex: b.tex,
      mode: 'block',
      tag: { mode: b.tag, text: b.tagText },
      onDone: (tex, t) => {
        if (!tex) { ctx.apply((d) => removeBlock(d, b.id)); return; }
        ctx.apply((d) => updateBlock(d, b.id, (x) => ({ ...(x as MathBlock), tex, tag: t?.mode ?? 'none', tagText: t?.text ?? '' })));
      },
    });
  };
  return (
    <div
      class="math-tap"
      role="button"
      tabIndex={0}
      aria-label="数式を編集"
      onClick={edit}
      onKeyDown={(e) => { if (e.key === 'Enter') edit(); }}
      dangerouslySetInnerHTML={{ __html: mathBlockHTML(b.tex, tag, b.align) }}
    />
  );
}

function ListView({ b }: { b: ListBlock }) {
  const ctx = useContext(Ctx);
  const setItems = (fn: (items: string[]) => string[], key?: string) => ctx.apply((d) => updateBlock(d, b.id, (x) => ({ ...(x as ListBlock), items: fn((x as ListBlock).items) })), key);
  return (
    <div class="d-list">
      {b.items.map((h, i) => (
        <div class={`d-li d-li-${b.style}`} key={i}>
          <span class="d-mk">{markerFor(b, i)}</span>
          <RichText
            k={`${b.id}:${i}`}
            class="d-lt"
            html={h}
            placeholder="項目"
            onFocus={() => ctx.select(b.id)}
            onChange={(html) => setItems((it) => it.map((v, j) => (j === i ? html : v)), `text:${b.id}:${i}`)}
            onEnter={(before, after) => {
              if (richIsEmpty(before) && richIsEmpty(after) && i === b.items.length - 1 && b.items.length > 1) {
                // 空の項目で改行 → 箇条書きを終えて、次に文章を作る
                const p = makeBlock('para') as ParaBlock;
                ctx.apply((d) => insertAfter(updateBlock(d, b.id, (x) => ({ ...(x as ListBlock), items: (x as ListBlock).items.slice(0, -1) })), b.id, p));
                focusKey(p.id, 'start');
                return;
              }
              setItems((it) => [...it.slice(0, i), before, after, ...it.slice(i + 1)]);
              focusKey(`${b.id}:${i + 1}`, 'start');
            }}
            onBackspaceAtStart={(html) => {
              if (i === 0) {
                if (b.items.length === 1 && richIsEmpty(html)) { ctx.apply((d) => removeBlock(d, b.id)); focusPrev(ctx, `${b.id}:0`); }
                return;
              }
              const prevHtml = b.items[i - 1];
              setItems((it) => [...it.slice(0, i - 1), prevHtml + html, ...it.slice(i + 1)]);
              focusKey(`${b.id}:${i - 1}`, 'end');
            }}
          />
        </div>
      ))}
    </div>
  );
}

function markerFor(b: ListBlock, i: number) {
  const n = i + 1;
  switch (b.style) {
    case 'bullet': return '・';
    case 'num': return `${n}.`;
    case 'paren': return `(${n})`;
    case 'roman': return `(${['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'][i] ?? n})`;
    case 'circled': return n <= 20 ? String.fromCodePoint(0x2460 + i) : `(${n})`;
  }
}

function TableView({ b, selected }: { b: TableBlock; selected: boolean }) {
  const ctx = useContext(Ctx);
  const set = (fn: (t: TableBlock) => TableBlock, key?: string) => ctx.apply((d) => updateBlock(d, b.id, (x) => fn(x as TableBlock)), key);
  const cols = b.rows[0]?.length ?? 0;
  return (
    <div>
      <div class="d-table-wrap">
        <table class="d-table">
          <tbody>
            {b.rows.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => {
                  const th = (b.headerRow && i === 0) || (b.headerCol && j === 0);
                  const Tag = th ? 'th' : 'td';
                  return (
                    <Tag key={j}>
                      <RichText
                        k={`${b.id}:${i}:${j}`}
                        html={c}
                        onFocus={() => ctx.select(b.id)}
                        onChange={(html) => set((t) => ({ ...t, rows: t.rows.map((row, ii) => (ii === i ? row.map((v, jj) => (jj === j ? html : v)) : row)) }), `text:${b.id}:${i}:${j}`)}
                      />
                    </Tag>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selected && (
        <div class="tbl-tools" onPointerDown={(e) => e.preventDefault()}>
          <button class="chip" onClick={() => set((t) => ({ ...t, rows: [...t.rows, Array(cols).fill('')] }))}>＋行</button>
          <button class="chip" onClick={() => set((t) => ({ ...t, rows: t.rows.map((r) => [...r, '']) }))}>＋列</button>
          <button class="chip" disabled={b.rows.length <= 1} onClick={() => set((t) => ({ ...t, rows: t.rows.slice(0, -1) }))}>－行</button>
          <button class="chip" disabled={cols <= 1} onClick={() => set((t) => ({ ...t, rows: t.rows.map((r) => r.slice(0, -1)) }))}>－列</button>
        </div>
      )}
    </div>
  );
}

function BoxView({ b, selected, tags }: { b: BoxBlock; selected: string | null; tags: Map<string, string> }) {
  const ctx = useContext(Ctx);
  const active = selected === b.id || b.children.some((c) => c.id === selected);
  return (
    <div class={`d-box d-box-${b.style}`}>
      {b.style === 'titled' && (
        <div class="d-box-title">
          <RichText
            k={`${b.id}:title`}
            html={b.title}
            singleLine
            placeholder="枠のタイトル"
            onFocus={() => ctx.select(b.id)}
            onChange={(html) => ctx.apply((d) => updateBlock(d, b.id, (x) => ({ ...(x as BoxBlock), title: html })), 'text:' + b.id + ':title')}
          />
        </div>
      )}
      <div class="d-box-body">
        {b.children.map((c: InnerBlock) => (
          <BlockView key={c.id} block={c} selected={selected} tag={tags.get(c.id)} tags={tags} />
        ))}
        {b.children.length === 0 && <div class="box-empty">（空の枠）</div>}
        {active && (
          <button class="box-add" onPointerDown={(e) => e.stopPropagation()} onClick={() => ctx.openAdd({ box: b.id })}>＋ 枠の中に追加</button>
        )}
      </div>
    </div>
  );
}

function SpaceView({ b }: { b: SpaceBlock }) {
  return (
    <div class={`d-space d-space-${b.style}`} style={{ height: `${(b.lines * 2).toFixed(1)}em` }}>
      {b.label.trim() ? <span class="d-space-label">{b.label}</span> : <span class="space-hint">余白 {b.lines}行</span>}
    </div>
  );
}

/** 枠の中に新しいブロックを入れる（appendToBox の型合わせ） */
export function addInsideBox(d: Doc, boxId: string, blk: Block): Doc {
  if (blk.type === 'box' || blk.type === 'pagebreak' || blk.type === 'colbreak') return insertAfter(d, boxId, blk);
  return appendToBox(d, boxId, blk);
}
