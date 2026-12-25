// Firebase の設定（Firebase コンソールの「アプリを追加 → ウェブ」で表示される firebaseConfig）。
// アプリに埋め込む公開用の値で、秘密の鍵ではない。読み書きできる人は Firestore のルールで決まる
// （自分のノート users/{自分}/… だけを読み書きできる）。
// 利用状況の解析（Analytics）は使わないので measurementId は入れていない。
import type { FirebaseOptions } from 'firebase/app';

export const FIREBASE_CONFIG: FirebaseOptions | null = {
  apiKey: 'AIzaSyAf-tp8u-SQdX6tm6uGM_XLkfGu7dyggnc',
  authDomain: 'ez-tex.firebaseapp.com',
  projectId: 'ez-tex',
  storageBucket: 'ez-tex.firebasestorage.app',
  messagingSenderId: '982627940619',
  appId: '1:982627940619:web:297707adb81df158aa4a0e',
};
