// アプリの更新（PWA）。新しい版が届いても勝手に知らせを出さず、状態だけを持つ。
// 設定の画面から好きなときに入れられるようにし、ノート一覧の ⚙ に青い点で知らせる。
import { registerSW } from 'virtual:pwa-register';
import { createStore } from './state';

export interface UpdateState {
  /** 使える環境か（本番の公開版で、サービスワーカーが使えるとき） */
  supported: boolean;
  /** 新しい版が届いていて、入れられる */
  available: boolean;
  /** オフラインでも開けるように準備できた */
  offlineReady: boolean;
  checking: boolean;
  lastChecked: number | null;
}

export const updateStore = createStore<UpdateState>({ supported: false, available: false, offlineReady: false, checking: false, lastChecked: null });
const patch = (p: Partial<UpdateState>) => updateStore.set({ ...updateStore.get(), ...p });

let applyFn: ((reload?: boolean) => Promise<void>) | null = null;
let registration: ServiceWorkerRegistration | undefined;
const AUTO_CHECK_MS = 30 * 60 * 1000; // アプリに戻ってきたとき、30分以上たっていれば確かめる

export function initPWA() {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  patch({ supported: true });
  applyFn = registerSW({
    onNeedRefresh() { patch({ available: true }); },
    onOfflineReady() { patch({ offlineReady: true }); },
    onRegisteredSW(_url, r) {
      registration = r;
      patch({ lastChecked: Date.now(), offlineReady: updateStore.get().offlineReady || !!r?.active });
    },
  });
  document.addEventListener('visibilitychange', () => {
    const last = updateStore.get().lastChecked ?? 0;
    if (document.visibilityState === 'visible' && Date.now() - last > AUTO_CHECK_MS) void checkForUpdate();
  });
}

/** 新しい版がないか確かめる（見つかると available が true になる） */
export async function checkForUpdate(): Promise<void> {
  if (!registration || updateStore.get().checking) return;
  patch({ checking: true });
  try {
    await registration.update();
    // 新しい版の取り込みが終わるまで少し待つ（終われば onNeedRefresh が呼ばれる）
    await new Promise((r) => setTimeout(r, 1500));
  } catch {
    /* オフラインなど */
  } finally {
    patch({ checking: false, lastChecked: Date.now() });
  }
}

/** 新しい版に切り替えて読み込み直す */
export async function applyUpdate(): Promise<void> {
  if (applyFn) await applyFn(true);
}

/** この版を作った日時（設定の画面に出す） */
export const BUILD_TIME: string = __BUILD_TIME__;
