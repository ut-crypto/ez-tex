// 画面の下に固定するバー（追加ボタン・書式バー）を、「いま見えている範囲」の下端に置く。
//
// iPhone では文字キーボードを出すと、見えている範囲（visual viewport）がページの枠
// （layout viewport）の中で上下にずれる。position: fixed はページの枠に対して固定されるので、
// 枠の下端に合わせるとキーボードの裏に隠れることがある（途中までスクロールしたときに起きやすい）。
// そこで「枠の上端から、見えている範囲の下端まで」の距離（offsetTop + height）を top にし、
// バー自身の高さぶん上にずらして置く。スクロール中も追いかけるよう、動いている間は毎フレーム測る。
import { useEffect, useState } from 'preact/hooks';
import type { CSSProperties } from 'preact';

export function useBottomBarStyle(): CSSProperties {
  const [bottomY, setBottomY] = useState<number | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    let last = -1;
    let raf = 0;
    let until = 0;
    const measure = () => {
      const y = Math.round((vv.offsetTop + vv.height) * 2) / 2;
      if (Math.abs(y - last) >= 0.5) { last = y; setBottomY(y); }
    };
    const loop = () => {
      measure();
      raf = performance.now() < until ? requestAnimationFrame(loop) : 0;
    };
    // 画面が動いている間（とその少し後）は毎フレーム測る
    const kick = () => {
      until = performance.now() + 600;
      if (!raf) raf = requestAnimationFrame(loop);
    };
    measure();
    const opts = { passive: true } as const;
    vv.addEventListener('resize', kick);
    vv.addEventListener('scroll', kick);
    window.addEventListener('scroll', kick, opts);
    window.addEventListener('touchmove', kick, opts);
    window.addEventListener('touchend', kick, opts);
    document.addEventListener('focusin', kick);
    document.addEventListener('focusout', kick);
    return () => {
      cancelAnimationFrame(raf);
      vv.removeEventListener('resize', kick);
      vv.removeEventListener('scroll', kick);
      window.removeEventListener('scroll', kick);
      window.removeEventListener('touchmove', kick);
      window.removeEventListener('touchend', kick);
      document.removeEventListener('focusin', kick);
      document.removeEventListener('focusout', kick);
    };
  }, []);
  if (bottomY === null) return { bottom: '0px' };
  return { top: `${bottomY}px`, bottom: 'auto', transform: 'translateY(-100%)' };
}

/** マウスとキーボードで使う PC か（タッチ操作が中心の端末なら false） */
export function isDesktop(): boolean {
  return matchMedia('(hover: hover) and (pointer: fine)').matches;
}
