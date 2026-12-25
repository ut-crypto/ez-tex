// 同期の入り口。設定があるときだけ Firebase の部分（engine）を読み込む。
import type { FirebaseOptions } from 'firebase/app';
import { FIREBASE_CONFIG } from '../firebase-config';
import { patchStatus } from './state';

type Engine = typeof import('./engine');
let engine: Promise<Engine> | null = null;

/** 開発用：手元（localhost）でエミュレーターを使うときだけ有効にする */
function emulatorConfig(): FirebaseOptions | null {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  let on = false;
  try { on = localStorage.getItem('ez-tex:emulator') === '1'; } catch { /* noop */ }
  return local && on ? { apiKey: 'demo-key', authDomain: 'localhost', projectId: 'demo-ez-tex', appId: 'demo-app' } : null;
}

export function syncConfigured(): boolean {
  return !!(FIREBASE_CONFIG || emulatorConfig());
}

export function startSync() {
  // 開発用：手元（localhost）でエミュレーターの印があるときは、本物より優先する
  const emu = emulatorConfig();
  const config = emu ?? FIREBASE_CONFIG;
  if (!config) { patchStatus({ phase: 'unconfigured' }); return; }
  if (engine) return;
  patchStatus({ phase: 'loading' });
  engine = import('./engine').then((m) => { m.init(config, !!emu); return m; });
  engine.catch(() => patchStatus({ phase: 'error', error: '同期の準備ができませんでした（通信を確かめてください）' }));
}

async function get(): Promise<Engine> {
  if (!engine) startSync();
  if (!engine) throw new Error('同期の設定がまだありません');
  return engine;
}

export async function signInWithGoogle() { return (await get()).signInGoogle(); }
export async function signInWithEmail(email: string, password: string) { return (await get()).signInEmail(email, password); }
export async function signUpWithEmail(email: string, password: string) { return (await get()).signUpEmail(email, password); }
export async function resetPassword(email: string) { return (await get()).resetPassword(email); }
export async function signOutSync() { return (await get()).signOutUser(); }
export async function syncNow() { return (await get()).syncNow(); }
export async function grantHelper(code: string) { return (await get()).grantHelper(code); }
export async function revokeHelper() { return (await get()).revokeHelper(); }
