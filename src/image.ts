// 写真・図の取り込み。スマホの写真は大きいので、印刷に十分な大きさまで縮小して保存する
// （A4 の段の幅に置いて 300dpi 前後になる 1600px を上限にする）。

const MAX = 1600;

export interface Picture { src: string; w: number; h: number }

function loadImg(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('画像を読み込めませんでした'));
    img.src = url;
  });
}

function encode(canvas: HTMLCanvasElement, preferPng: boolean): string {
  const jpeg = canvas.toDataURL('image/jpeg', 0.85);
  if (!preferPng) return jpeg;
  // 図やスクリーンショット（PNG）は、PNG のほうが小さくきれいなことが多い
  const png = canvas.toDataURL('image/png');
  return png.length <= jpeg.length * 1.2 ? png : jpeg;
}

function draw(img: CanvasImageSource, w: number, h: number, rotate = 0): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const turned = rotate % 180 !== 0;
  c.width = turned ? h : w;
  c.height = turned ? w : h;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff'; // 透明な部分は白にする（印刷で黒くならないように）
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  return c;
}

/** ファイル（写真・画像）を読み込み、縮小した data URL にする */
export async function pictureFromFile(file: File): Promise<Picture> {
  if (!file.type.startsWith('image/') && !/\.(jpe?g|png|gif|webp|heic|heif)$/i.test(file.name)) throw new Error('画像ファイルを選んでください');
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url); // 写真の向き（EXIF）はブラウザが反映してくれる
    const scale = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = draw(img, w, h);
    return { src: encode(canvas, file.type === 'image/png' || file.type === 'image/gif'), w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 画像を 90° 右に回す */
export async function rotatePicture(p: Picture): Promise<Picture> {
  const img = await loadImg(p.src);
  const canvas = draw(img, p.w, p.h, 90);
  return { src: encode(canvas, p.src.startsWith('data:image/png')), w: p.h, h: p.w };
}

/** 画像を選ぶ画面を開く（iPhone では「写真ライブラリ」「写真を撮る」「ファイルを選択」が出る） */
export function chooseImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.display = 'none';
    let settled = false;
    const finish = (f: File | null) => { if (!settled) { settled = true; resolve(f); input.remove(); } };
    input.addEventListener('change', () => finish(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => finish(null));
    document.body.appendChild(input);
    input.click();
  });
}
