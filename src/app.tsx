import { useEffect, useState } from 'preact/hooks';
import { decompressFromEncodedURIComponent } from 'lz-string';
import { Library } from './components/Library';
import { Editor } from './components/Editor';
import { Preview } from './components/Preview';
import { MathSheet } from './components/MathSheet';
import { ConfirmHost, ToastHost } from './components/ui';
import { newDoc, normalizeDoc, uid, type Doc } from './model';
import { loadDoc, requestPersist, saveDoc } from './storage';
import { sampleDoc } from './sample';
import { toast } from './state';

type Route =
  | { view: 'library' }
  | { view: 'editor'; id: string }
  | { view: 'preview'; id: string }
  | { view: 'shared'; doc: Doc };

function parseHash(): Route {
  const h = location.hash;
  if (h.startsWith('#share=')) {
    try {
      const json = decompressFromEncodedURIComponent(h.slice(7));
      if (json) return { view: 'shared', doc: normalizeDoc(JSON.parse(json)) };
    } catch { /* 壊れたリンク */ }
    toast('リンクを読み取れませんでした');
    return { view: 'library' };
  }
  const m = h.match(/^#\/(n|p)\/(.+)$/);
  if (m) return m[1] === 'n' ? { view: 'editor', id: m[2] } : { view: 'preview', id: m[2] };
  return { view: 'library' };
}

function go(hash: string) {
  if (location.hash !== hash) location.hash = hash;
}

export function App() {
  const [route, setRoute] = useState<Route>(parseHash);
  const [doc, setDoc] = useState<Doc | null>(null);

  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    void requestPersist();
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // 開くノートを読み込む
  useEffect(() => {
    if (route.view !== 'editor' && route.view !== 'preview') { setDoc(null); return; }
    let alive = true;
    loadDoc(route.id).then((d) => {
      if (!alive) return;
      if (!d) { toast('ノートが見つかりませんでした'); go('#/'); return; }
      setDoc(d);
    });
    return () => { alive = false; };
  }, [route.view === 'editor' || route.view === 'preview' ? route.view + route.id : route.view]);

  const create = async (d: Doc) => {
    await saveDoc(d);
    go(`#/n/${d.id}`);
  };

  let screen = null;
  if (route.view === 'library') {
    screen = <Library onOpen={(id) => go(`#/n/${id}`)} onNew={() => create(newDoc())} onSample={() => create(sampleDoc())} />;
  } else if (route.view === 'shared') {
    const d = route.doc;
    screen = (
      <Preview
        doc={d}
        onBack={() => go('#/')}
        onSaveShared={async () => {
          const copy = { ...d, id: uid(), updatedAt: Date.now() };
          await saveDoc(copy);
          toast('この端末に保存しました');
          go(`#/n/${copy.id}`);
        }}
      />
    );
  } else if (doc && doc.id === route.id) {
    screen = route.view === 'editor' ? (
      <Editor key={doc.id} initial={doc} onBack={() => go('#/')} onPreview={(d) => { setDoc(d); go(`#/p/${d.id}`); }} />
    ) : (
      <Preview
        doc={doc}
        onBack={() => go(`#/n/${doc.id}`)}
        onSettings={(s) => {
          const nd = { ...doc, settings: { ...doc.settings, ...s }, updatedAt: Date.now() };
          setDoc(nd);
          void saveDoc(nd);
        }}
      />
    );
  } else {
    screen = <div class="loading full">読み込み中…</div>;
  }

  return (
    <>
      {screen}
      <MathSheet />
      <ToastHost />
      <ConfirmHost />
    </>
  );
}
