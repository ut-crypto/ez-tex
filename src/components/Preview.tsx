import { useEffect, useRef, useState } from 'preact/hooks';
import { compressToEncodedURIComponent } from 'lz-string';
import type { Doc, DocSettings } from '../model';
import { paginate, PAPERS } from '../paginate';
import { Seg } from './ui';
import { toast } from '../state';

interface Props {
  doc: Doc;
  onBack: () => void;
  onSettings?: (s: Partial<DocSettings>) => void;
  /** 共有リンクから開いたとき：端末に保存するボタンを出す */
  onSaveShared?: () => void;
}

const MM = 96 / 25.4;

function isIOSStandalone(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** 画像はリンクに入れるには大きすぎるので外す */
function withoutImages(doc: Doc): Doc {
  const strip = <T extends { type: string }>(b: T): T => (b.type === 'image' ? { ...b, src: '' } : b);
  return { ...doc, blocks: doc.blocks.map((b) => (b.type === 'box' ? { ...b, children: b.children.map(strip) } : strip(b))) };
}

function hasImages(doc: Doc): boolean {
  return doc.blocks.some((b) => b.type === 'image' || (b.type === 'box' && b.children.some((c) => c.type === 'image')));
}

export function shareUrl(doc: Doc): string {
  return location.href.split('#')[0] + '#share=' + compressToEncodedURIComponent(JSON.stringify(withoutImages(doc)));
}

/**
 * 印刷したときのページを、画面の幅に合わせて縮小して並べる。
 * delay を指定すると、文書が続けて変わる間（文字の入力中など）は組み直しを待つ。
 */
export function PagesView({ doc, delay = 0, onPages }: { doc: Doc; delay?: number; onPages?: (n: number) => void }) {
  const measure = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [out, setOut] = useState<{ html: string; pages: number } | null>(null);
  const [zoom, setZoom] = useState(0.5);
  const paper = PAPERS[doc.settings.paper];
  const cb = useRef(onPages);
  cb.current = onPages;

  useEffect(() => {
    let alive = true;
    // 組み直している間は前のページを出したままにする（ちらつかないように）
    const t = setTimeout(() => {
      paginate(doc, measure.current!).then((r) => { if (alive) { setOut(r); cb.current?.(r.pages); } });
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

  return (
    <>
      <div class="pages-wrap" ref={wrap}>
        {out ? (
          <div class="pages" style={{ zoom: String(zoom) }} dangerouslySetInnerHTML={{ __html: out.html }} />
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

  const print = () => {
    try {
      window.print();
    } catch {
      toast('印刷画面を開けませんでした。下の「Safariで開く」を試してください。');
    }
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl(doc));
      toast('リンクをコピーしました。Safari に貼り付けて開いてください。');
    } catch {
      toast('コピーできませんでした');
    }
  };

  const ios = isIOSStandalone();

  return (
    <div class="screen preview">
      <header class="topbar">
        <button class="icon-btn" aria-label="戻る" onClick={onBack}>‹</button>
        <div class="topbar-title">{onSaveShared ? '共有されたノート' : '印刷・PDF'}</div>
        {onSaveShared && <button class="btn small" onClick={onSaveShared}>保存</button>}
        <button class="btn primary small" disabled={pages === null} onClick={print}>印刷 / PDF</button>
      </header>
      <div class="preview-tools">
        {onSettings && (
          <div class="tools-row">
            <Seg value={s.paper} options={[['A4', 'A4'], ['B5', 'B5']]} onChange={(v) => onSettings({ paper: v as DocSettings['paper'] })} />
            <Seg value={String(s.columns)} options={[['1', '1段'], ['2', '2段']]} onChange={(v) => onSettings({ columns: v === '2' ? 2 : 1 })} />
            <Seg value={s.size} options={[['small', '小'], ['normal', '中'], ['large', '大']]} onChange={(v) => onSettings({ size: v as DocSettings['size'] })} />
          </div>
        )}
        <div class="hint">
          {pages !== null ? `${s.paper}・${s.columns}段組み・${pages}ページ。` : 'ページを組んでいます…'}
          「印刷 / PDF」→ 印刷画面で、プリンタで印刷するか、共有ボタンから「ファイルに保存」で PDF にできます。
        </div>
        {ios && (
          <div class="hint warn">
            ホーム画面から開いたアプリでは、印刷画面が出ないことがあります。その場合は Safari で開いて印刷してください。
            {hasImages(doc) && '（写真・図はリンクに含められないため、Safari 側では表示されません）'}
            <div class="tools-row">
              <a class="btn small" href={shareUrl(doc)} target="_blank" rel="noopener">Safariで開く</a>
              <button class="btn small" onClick={copyLink}>リンクをコピー</button>
            </div>
          </div>
        )}
      </div>
      <PagesView doc={doc} onPages={setPages} />
    </div>
  );
}
