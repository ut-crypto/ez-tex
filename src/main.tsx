import { render } from 'preact';
import 'katex/dist/katex.min.css';
import './styles/app.css';
import './styles/doc.css';
import { App } from './app';
import { initPWA } from './pwa';
import { startSync } from './sync';

render(<App />, document.getElementById('app')!);

// 端末どうしの同期（Firebase の設定があるときだけ動く）
startSync();

// アプリの更新：知らせは出さず、設定の画面から入れる（⚙ に青い点で知らせる）
initPWA();
