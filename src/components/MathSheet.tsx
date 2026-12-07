import { MathfieldElement, type Selector } from 'mathlive';
import { useEffect, useRef, useState } from 'preact/hooks';
import { LAYOUTS, PALETTE, paletteLabelTex, type PaletteItem } from '../keyboard';
import { mathStore, useStore, type MathRequest } from '../state';
import { renderMath } from '../math';
import { isDesktop } from '../viewport';

// フォントは KaTeX の CSS で読み込み済みのものを使う。効果音は使わない。
MathfieldElement.fontsDirectory = null;
MathfieldElement.soundsDirectory = null;
MathfieldElement.locale = 'ja';

const PRESETS: { tex: string; label: string }[] = [
  { label: '解の公式', tex: 'x=\\dfrac{-b\\pm\\sqrt{b^{2}-4ac}}{2a}' },
  { label: '楕円', tex: '\\dfrac{x^{2}}{a^{2}}+\\dfrac{y^{2}}{b^{2}}=1' },
  { label: '双曲線', tex: '\\dfrac{x^{2}}{a^{2}}-\\dfrac{y^{2}}{b^{2}}=1' },
  { label: '放物線', tex: 'y^{2}=4px' },
  { label: '極座標', tex: '\\begin{cases}x=r\\cos\\theta\\\\y=r\\sin\\theta\\end{cases}' },
  { label: '二次曲線の極方程式', tex: 'r=\\dfrac{k}{1-e\\cos\\theta}' },
  { label: '扇形近似', tex: 'S=\\dfrac{1}{2}\\int_{\\alpha}^{\\beta}r^{2}\\,d\\theta' },
  { label: '三角関数', tex: '\\sin^{2}\\theta+\\cos^{2}\\theta=1' },
  { label: '加法定理', tex: '\\sin(\\alpha+\\beta)=\\sin\\alpha\\cos\\beta+\\cos\\alpha\\sin\\beta' },
  { label: '極限', tex: '\\lim_{x\\to 0}\\dfrac{\\sin x}{x}=1' },
  { label: '和の公式', tex: '\\sum_{k=1}^{n}k=\\dfrac{1}{2}n(n+1)' },
  { label: '定積分', tex: '\\int_{a}^{b}f(x)\\,dx' },
  { label: '内積', tex: '\\overrightarrow{a}\\cdot\\overrightarrow{b}=\\left|\\overrightarrow{a}\\right|\\left|\\overrightarrow{b}\\right|\\cos\\theta' },
  { label: '組合せ', tex: '{}_{n}\\mathrm{C}_{r}=\\dfrac{n!}{r!\\,(n-r)!}' },
];

const RECENT_KEY = 'ez-tex:recent-math';
const PALETTE_KEY = 'ez-tex:palette';
function loadFlag(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function saveFlag(key: string, v: string) {
  try { localStorage.setItem(key, v); } catch { /* noop */ }
}
function loadRecent(): string[] {
  try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); } catch { return []; }
}
function pushRecent(tex: string) {
  try {
    const list = [tex, ...loadRecent().filter((t) => t !== tex)].slice(0, 16);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch { /* noop */ }
}

/** \text{} の中で特別な意味を持つ文字を取り除く */
function textArg(s: string): string {
  return s.replace(/[\\{}$&#^_%~]/g, '');
}

export function MathSheet() {
  const req = useStore(mathStore);
  if (!req) return null;
  return <MathSheetInner req={req} />;
}

type Panel = null | 'text' | 'code' | 'presets';

function MathSheetInner({ req }: { req: MathRequest }) {
  const host = useRef<HTMLDivElement>(null);
  const mfRef = useRef<MathfieldElement | null>(null);
  const [latex, setLatex] = useState(req.tex);
  const [kbH, setKbH] = useState(0);
  const [panel, setPanel] = useState<Panel>(null);
  const [jp, setJp] = useState('');
  const [tag, setTag] = useState(req.tag ?? { mode: 'none' as const, text: '' });
  const [recent] = useState(loadRecent);
  // PC では画面キーボードを出さず、必要なときだけ記号パレットを開く
  const [pc] = useState(isDesktop);
  const [palette, setPalette] = useState(() => pc && loadFlag(PALETTE_KEY) === '1');
  const [group, setGroup] = useState(() => loadFlag(PALETTE_KEY + ':group') ?? PALETTE[0].id);
  const actions = useRef({ done: () => {}, cancel: () => {} });

  useEffect(() => {
    const mf = new MathfieldElement();
    mf.mathVirtualKeyboardPolicy = 'manual';
    mf.smartFence = true;
    mf.letterShapeStyle = 'tex';
    mf.value = req.tex;
    mf.setAttribute('aria-label', '数式');
    mf.addEventListener('input', () => setLatex(mf.value));
    mf.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); actions.current.cancel(); }
      // PC ではキーボードの Enter で「完了」
      if (pc && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); actions.current.done(); }
    });
    host.current!.appendChild(mf);
    mfRef.current = mf;

    const kbd = window.mathVirtualKeyboard;
    kbd.layouts = LAYOUTS as unknown as typeof kbd.layouts;
    // 右上の編集ボタン（元に戻す等）はタブと重なるので出さず、シート側にボタンを置く
    kbd.editToolbar = 'none';
    // キーボードの本当の高さ。boundingRect はキーの部分だけで、上の余白と
    // iPhone 下端（ホームバー）の余白を含まないので、背景の板の高さを測る
    const measure = () => {
      if (!kbd.visible) return 0;
      const bd = document.querySelector<HTMLElement>('.ML__keyboard > .MLK__backdrop');
      return Math.max(bd?.offsetHeight ?? 0, kbd.boundingRect.height);
    };
    const onGeo = () => setKbH(measure());
    kbd.addEventListener('geometrychange', onGeo);
    kbd.addEventListener('virtual-keyboard-toggle', onGeo);
    window.addEventListener('resize', onGeo);
    const t = setTimeout(() => { mf.focus(); if (!pc) kbd.show({ animate: true }); }, 30);
    // 表示アニメーションの後にもう一度測る
    const t2 = setTimeout(onGeo, 400);
    document.body.classList.add('math-open');
    return () => {
      clearTimeout(t);
      clearTimeout(t2);
      kbd.removeEventListener('geometrychange', onGeo);
      kbd.removeEventListener('virtual-keyboard-toggle', onGeo);
      window.removeEventListener('resize', onGeo);
      kbd.hide({ animate: false });
      mf.remove();
      document.body.classList.remove('math-open');
    };
  }, []);

  const refocus = () => setTimeout(() => mfRef.current?.focus(), 0);

  const done = () => {
    const mf = mfRef.current;
    const tex = (mf ? mf.getValue('latex-without-placeholders') : latex).trim();
    if (tex) pushRecent(tex);
    mathStore.set(null);
    req.onDone(tex, req.mode === 'block' ? tag : undefined);
  };
  const cancel = () => {
    mathStore.set(null);
    req.onCancel?.();
  };
  actions.current = { done, cancel };

  const insert = (tex: string) => {
    const mf = mfRef.current;
    if (!mf) return;
    mf.focus();
    mf.insert(tex, { format: 'latex', selectionMode: 'after' });
    setLatex(mf.value);
  };

  const insertJp = () => {
    const t = textArg(jp.trim());
    if (t) insert(`\\text{${t}}`);
    setJp('');
    setPanel(null);
    refocus();
  };

  // 記号パレットのボタン：数式の入力（画面キーボードと同じ動き）か、行列の行・列の操作
  const runItem = (it: PaletteItem) => {
    const mf = mfRef.current;
    if (!mf) return;
    mf.focus();
    if (it.cmd) mf.executeCommand(it.cmd as Selector);
    else if (it.tex) mf.executeCommand(['insert', it.tex, { focus: true, feedback: false, mode: 'math', format: 'latex', resetStyle: true }]);
    setLatex(mf.value);
  };
  const togglePalette = () => setPalette((v) => { saveFlag(PALETTE_KEY, v ? '0' : '1'); return !v; });
  const pickGroup = (id: string) => { setGroup(id); saveFlag(PALETTE_KEY + ':group', id); };

  // ボタンを押してもフォーカスが数式から外れないようにする
  const keep = (e: Event) => e.preventDefault();
  const toggle = (p: Panel) => setPanel((cur) => (cur === p ? null : p));

  return (
    <div class="msheet-wrap" role="dialog" aria-modal="true" aria-label={req.mode === 'block' ? '数式を入力' : '文中の数式を入力'}>
      <div class="msheet-backdrop" />
      <div class="msheet" style={{ bottom: `${kbH}px`, maxHeight: `calc(100dvh - ${kbH}px)` }}>
        <div class="msheet-head">
          <button class="btn ghost" onPointerDown={keep} onClick={cancel}>キャンセル</button>
          {/* 見出しの位置に「1つ戻す／やり直す」を置く（狭い画面でも1行に収まるように） */}
          <span class="msheet-undo">
            <button class="icon-btn small" aria-label="数式の入力を1つ戻す" onPointerDown={keep} onClick={() => { mfRef.current?.executeCommand('undo'); setLatex(mfRef.current?.value ?? ''); }}>↶</button>
            <button class="icon-btn small" aria-label="数式の入力をやり直す" onPointerDown={keep} onClick={() => { mfRef.current?.executeCommand('redo'); setLatex(mfRef.current?.value ?? ''); }}>↷</button>
          </span>
          <button class="btn primary" onPointerDown={keep} onClick={done}>完了</button>
        </div>
        <div class="mf-host" ref={host} />
        <div class="msheet-tools">
          {pc && <button class={`chip accent ${palette ? 'on' : ''}`} onPointerDown={keep} onClick={togglePalette} aria-expanded={palette}>∑ 記号パレット</button>}
          <button class={`chip ${panel === 'text' ? 'on' : ''}`} onPointerDown={keep} onClick={() => toggle('text')}>あ 日本語</button>
          <button class={`chip ${panel === 'presets' ? 'on' : ''}`} onPointerDown={keep} onClick={() => toggle('presets')}>定番・最近の式</button>
          <button class={`chip ${panel === 'code' ? 'on' : ''}`} onPointerDown={keep} onClick={() => toggle('code')}>LaTeX</button>
          {req.mode === 'block' && (
            <span class="seg small" role="group" aria-label="式番号">
              <button class={tag.mode === 'none' ? 'on' : ''} onPointerDown={keep} onClick={() => setTag({ ...tag, mode: 'none' })}>番号なし</button>
              <button class={tag.mode === 'auto' ? 'on' : ''} onPointerDown={keep} onClick={() => setTag({ ...tag, mode: 'auto' })}>……①</button>
              <button class={tag.mode === 'custom' ? 'on' : ''} onPointerDown={keep} onClick={() => { setTag({ ...tag, mode: 'custom' }); }}>指定</button>
            </span>
          )}
        </div>
        {pc && palette && (
          <div class="msheet-panel palette">
            <div class="pal-tabs" role="tablist">
              {PALETTE.map((g) => (
                <button role="tab" aria-selected={group === g.id} class={group === g.id ? 'on' : ''} onPointerDown={keep} onClick={() => pickGroup(g.id)}>{g.label}</button>
              ))}
            </div>
            <div class="pal-grid">
              {(PALETTE.find((g) => g.id === group) ?? PALETTE[0]).items.map((it) => (
                <button
                  class="pal-key"
                  title={`${it.name}${it.key ? `（キーボードで「${it.key}」と打っても入力できます）` : ''}`}
                  aria-label={it.name}
                  onPointerDown={keep}
                  onClick={() => runItem(it)}
                >
                  {it.label
                    ? <span class="pal-text">{it.label}</span>
                    : <span class="pal-tex" dangerouslySetInnerHTML={{ __html: renderMath(paletteLabelTex(it.tex ?? '')) }} />}
                  {it.key && <kbd class="pal-sc">{it.key}</kbd>}
                </button>
              ))}
            </div>
          </div>
        )}
        {pc && !palette && (
          <div class="msheet-panel pc-hint">
            キーボードでそのまま入力できます：<kbd>/</kbd> 分数　<kbd>^</kbd> 累乗　<kbd>_</kbd> 添字　<kbd>sqrt</kbd> ルート　<kbd>pi</kbd> π　<kbd>-&gt;</kbd> →　<kbd>Enter</kbd> 完了
          </div>
        )}
        {req.mode === 'block' && tag.mode === 'custom' && (
          <div class="msheet-panel row">
            <label class="lbl" for="tagtext">式番号</label>
            <input id="tagtext" class="input" value={tag.text} placeholder="例：(*)、(A)、②" onInput={(e) => setTag({ ...tag, text: (e.target as HTMLInputElement).value })} onBlur={refocus} />
          </div>
        )}
        {panel === 'text' && (
          <div class="msheet-panel row">
            <input
              class="input"
              autoFocus
              value={jp}
              placeholder="数式の中に入れる文字（例：のとき、楕円）"
              onInput={(e) => setJp((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); insertJp(); } }}
            />
            <button class="btn primary" onPointerDown={keep} onClick={insertJp}>入れる</button>
          </div>
        )}
        {panel === 'presets' && (
          <div class="msheet-panel presets">
            {recent.length > 0 && <div class="preset-h">最近使った式</div>}
            {recent.length > 0 && (
              <div class="preset-row">
                {recent.map((t) => (
                  <button class="preset" onPointerDown={keep} onClick={() => insert(t)} dangerouslySetInnerHTML={{ __html: renderMath(t) }} />
                ))}
              </div>
            )}
            <div class="preset-h">定番の式</div>
            <div class="preset-row">
              {PRESETS.map((p) => (
                <button class="preset" onPointerDown={keep} onClick={() => insert(p.tex)} aria-label={p.label}>
                  <span dangerouslySetInnerHTML={{ __html: renderMath(p.tex) }} />
                  <small>{p.label}</small>
                </button>
              ))}
            </div>
          </div>
        )}
        {panel === 'code' && (
          <div class="msheet-panel">
            <div class="hint">入力した数式の LaTeX コードです。ここを直接書き換えることもできます。</div>
            <textarea
              class="input code"
              rows={3}
              value={latex}
              spellcheck={false}
              autocapitalize="off"
              onInput={(e) => {
                const v = (e.target as HTMLTextAreaElement).value;
                setLatex(v);
                mfRef.current?.setValue(v, { silenceNotifications: true });
              }}
              onBlur={refocus}
            />
          </div>
        )}
      </div>
    </div>
  );
}
