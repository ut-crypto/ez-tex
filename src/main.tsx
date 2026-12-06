import { render } from 'preact';
import 'katex/dist/katex.min.css';
import './styles/app.css';
import './styles/doc.css';
import { App } from './app';
import { toast } from './state';
import { registerSW } from 'virtual:pwa-register';

render(<App />, document.getElementById('app')!);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const updateSW = registerSW({
    onNeedRefresh() {
      toast('新しいバージョンがあります', { label: '更新する', run: () => void updateSW(true) }, 8000);
    },
    onOfflineReady() {
      toast('オフラインでも使えるようになりました');
    },
  });
}
