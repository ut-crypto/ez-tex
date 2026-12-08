// PDF をアプリの中で作る。ブラウザの印刷（特に Safari）は、文字が消えたり、ヘッダ・フッタの余白で
// ページがはみ出したりすることがあるので、画面に出しているページをそのまま画像にして PDF にまとめる。
// （文字は画像になるので、PDF の中で選んだり検索したりはできない）
import type { Paper } from './model';
import { PAPERS } from './paginate';

const MM = 96 / 25.4;
/** 画像の細かさ。A4 で約 240dpi（印刷に十分）。大きすぎると iPhone の画像の上限を超える */
const SCALE = 2.5;

export async function makePdf(pagesHtml: string, docClass: string, paper: Paper, onProgress?: (done: number, total: number) => void): Promise<Blob> {
  const [{ toCanvas }, { jsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')]);
  const size = PAPERS[paper];
  const wPx = Math.round(size.w * MM);
  const hPx = Math.round(size.h * MM);

  // 画面用の縮小（zoom）がかからない場所に、等倍のページを置いてから画像にする
  const host = document.createElement('div');
  host.className = docClass;
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-30000px;top:0;width:auto;';
  host.innerHTML = `<div class="pages pdf-pages">${pagesHtml}</div>`;
  document.body.appendChild(host);
  try {
    await document.fonts.ready;
    const pages = Array.from(host.querySelectorAll<HTMLElement>('.page'));
    const pdf = new jsPDF({ unit: 'mm', format: [size.w, size.h], orientation: size.w > size.h ? 'landscape' : 'portrait', compress: true });
    const opts = { width: wPx, height: hPx, pixelRatio: SCALE, backgroundColor: '#ffffff', cacheBust: false, style: { boxShadow: 'none', margin: '0' } };
    // Safari は1回目に書体や画像が間に合わないことがあるので、最初に一度空振りさせる
    if (pages[0]) await toCanvas(pages[0], { ...opts, pixelRatio: 0.3 }).catch(() => undefined);
    for (let i = 0; i < pages.length; i++) {
      onProgress?.(i, pages.length);
      const canvas = await toCanvas(pages[i], opts);
      if (i > 0) pdf.addPage([size.w, size.h], size.w > size.h ? 'landscape' : 'portrait');
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, size.w, size.h, undefined, 'FAST');
      canvas.width = canvas.height = 0; // メモリを早めに返す
    }
    onProgress?.(pages.length, pages.length);
    return pdf.output('blob');
  } finally {
    host.remove();
  }
}
