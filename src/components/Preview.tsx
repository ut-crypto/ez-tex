import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { compressToEncodedURIComponent } from 'lz-string';
import type { Doc, DocSettings } from '../model';
import { paginate, PAPERS } from '../paginate';
import { Seg } from './ui';
import { toast } from '../state';
import { makePdf } from '../pdf';
import { saveFile } from '../storage';

interface Props {
  doc: Doc;
  onBack: () => void;
  onSettings?: (s: Partial<DocSettings>) => void;
  /** 共有リンクから開いたとき：端末に保存するボタンを出す */
  onSaveShared?: () => void;
}

const MM = 96 / 25.4;

/** Safari（iPhone・iPad・Mac）。印刷のときに余白や URL を足すので、ページがずれやすい */
function isSafari(): boolean {
  const ua = navigator.userAgent;
  return /AppleWebKit/.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|Android/.test(ua) || /iPhone|iPad|iPod/.test(ua);
}

/** 画像はリンクに入れるには大きすぎるので外す */
function withoutImages(doc: Doc): Doc {
  const strip = <T extends { type: string }>(b: T): T => (b.type === 'image' ? { ...b, src: '' } : b);
  return { ...doc, blocks: doc.blocks.map((b) => (b.type === 'box' ? { ...b, children: b.children.map(strip) } : strip(b))) };
}

export function shareUrl(doc: Doc): string {
  return location.href.split('#')[0] + '#share=' + compressToEncodedURIComponent(JSON.stringify(withoutImages(doc)));
}

/**
 * 印刷したときのページを、画面の幅に合わせて縮小して並べる。
 * delay を指定すると、文書が続けて変わる間（文字の入力中など）は組み直しを待つ。
 */
export function PagesView({ doc, delay = 0, onPages }: { doc: Doc; delay?: number; onPages?: (n: number, html: string) => void }) {
  const measure = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [out, setOut] = useState<{ html: string; pages: number } | null>(null);
  const [zoom, setZoom] = useState(0.5);
  const pagesEl = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0); // 縮小する前の、全ページの高さ
  const paper = PAPERS[doc.settings.paper];
  const cb = useRef(onPages);
  cb.current = onPages;

  useEffect(() => {
    let alive = true;
    // 組み直している間は前のページを出したままにする（ちらつかないように）
    const t = setTimeout(() => {
      paginate(doc, measure.current!).then((r) => { if (alive) { setOut(r); cb.current?.(r.pages, r.html); } });
    }, delay);
    return () => { alive = false; clearTimeout(t); };
  }, [doc]);

  useEffect(() => {
    const el = wrap.current!;
    const fit = () => setZoom(Math.min(1, (el.clientWidth - 24) / (paper.w * MM)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [paper.w]);

  useLayoutEffect(() => { setHeight(pagesEl.current?.offsetHeight ?? 0); }, [out]);

  return (
    <>
      <div class="pages-wrap" ref={wrap}>
        {out ? (
          // CSS の zoom で縮めると、Safari では枠の細い線がところどころ太さ0になって消える。等倍で組んだものを transform で縮める
          <div class="pages-fit" style={{ height: `${height * zoom}px` }}>
            <div class="pages" ref={pagesEl} style={{ width: `${100 / zoom}%`, transform: `scale(${zoom})` }} dangerouslySetInnerHTML={{ __html: out.html }} />
          </div>
        ) : (
          <div class="loading">ページを組んでいます…</div>
        )}
      </div>
      <div class="measure-host" ref={measure} aria-hidden="true" />
    </>
  );
}

export function Preview({ doc, onBack, onSettings, onSaveShared }: Props) {
  const [pages, setPages] = useState<number | null>(null);
  const pagesHtml = useRef('');
  const [making, setMaking] = useState<string | null>(null);
  const s = doc.settings;
  const paper = PAPERS[s.paper];
  useEffect(() => { setPages(null); }, [doc]);

  // 用紙サイズの指定。共有メニューの「プリント」から印刷しても効くよう、表示している間ずっと入れておく
  useEffect(() => {
    const st = document.createElement('style');
    st.id = 'page-size';
    st.textContent = `@page { size: ${paper.w}mm ${paper.h}mm; margin: 0; }`;
    document.head.appendChild(st);
    return () => st.remove();
  }, [paper.w, paper.h]);

  // アプリの中で PDF を作る（Safari の印刷で文字が消える・ページがはみ出す問題を避ける）
  const makeAndSavePdf = async () => {
    if (!pagesHtml.current || making) return;
    setMaking('PDF を作っています…');
    try {
      const blob = await makePdf(pagesHtml.current, '', s.paper, (done, total) => setMaking(`PDF を作っています… ${Math.min(done + 1, total)}/${total}ページ`));
      const name = `${(doc.title || 'ノート').replace(/[\\/:*?"<>|]/g, '_')}.pdf`;
      const r = await saveFile(name, blob, 'application/pdf');
      if (r === 'downloaded') toast('PDF を保存しました');
    } catch (e) {
      console.error(e);
      toast('PDF を作れませんでした。「ブラウザで印刷」を試してください');
    } finally {
      setMaking(null);
    }
  };

  const print = () => {
    try {
      window.print();
    } catch {
      toast('印刷画面を開けませんでした。「PDF を作る」を試してください。');
    }
  };

  const safari = isSafari();

  return (
    <div class="screen preview">
      <header class="topbar">
        <button class="icon-btn" aria-label="戻る" onClick={onBack}>‹</button>
        <div class="topbar-title">{onSaveShared ? '共有されたノート' : '印刷・PDF'}</div>
        {onSaveShared && <button class="btn small" onClick={onSaveShared}>保存</button>}
        <button class="btn primary small" disabled={pages === null || !!making} onClick={() => void makeAndSavePdf()}>PDF を作る</button>
      </header>
      <div class="preview-tools">
        {onSettings && (
          <div class="tools-row">
            <Seg value={s.paper} options={[['A4', 'A4'], ['B5', 'B5']]} onChange={(v) => onSettings({ paper: v as DocSettings['paper'] })} />
            <Seg value={String(s.columns)} options={[['1', '1段'], ['2', '2段']]} onChange={(v) => onSettings({ columns: v === '2' ? 2 : 1 })} />
            <div class="seg-row"><span>文字</span><Seg value={s.size} options={[['small', '小'], ['normal', '中'], ['large', '大']]} onChange={(v) => onSettings({ size: v as DocSettings['size'] })} /></div>
            <div class="seg-row"><span>分数</span><Seg value={s.frac} options={[['normal', '標準'], ['large', '大'], ['xlarge', '特大']]} onChange={(v) => onSettings({ frac: v as DocSettings['frac'] })} /></div>
          </div>
        )}
        <div class="hint">
          {making ?? (pages !== null ? `${s.paper}・${s.columns}段組み・${pages}ページ。` : 'ページを組んでいます…')}
          {!making && '「PDF を作る」で、このとおりの PDF ができます（iPhone では共有の画面から「ファイルに保存」やプリンタへ）。'}
        </div>
        <div class="tools-row">
          <button class="btn small ghost" disabled={pages === null} onClick={print}>ブラウザで印刷</button>
          <span class="hint" style={{ margin: 0, alignSelf: 'center' }}>{safari ? '（Safari ではページがずれることがあります）' : '（パソコンの Chrome などでは、こちらでも印刷できます）'}</span>
        </div>
      </div>
      <PagesView doc={doc} onPages={(n, html) => { pagesHtml.current = html; setPages(n); }} />
    </div>
  );
}
