import { useEffect, useRef, useState } from 'preact/hooks';
import { decompressFromEncodedURIComponent } from 'lz-string';
import { Library } from './components/Library';
import { Settings } from './components/Settings';
import { Editor } from './components/Editor';
import { Preview } from './components/Preview';
import { MathSheet } from './components/MathSheet';
import { ConfirmHost, ToastHost } from './components/ui';
import { newDoc, normalizeDoc, uid, type Doc } from './model';
import { getMeta, loadDoc, requestPersist, saveDoc } from './storage';
import { sampleDoc } from './sample';
import { toast } from './state';
import { onSyncEvent, type HelperUndo } from './sync/state';

type Route =
  | { view: 'library' }
  | { view: 'settings' }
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
  if (h === '#/settings') return { view: 'settings' };
  const m = h.match(/^#\/(n|p)\/(.+)$/);
  if (m) return m[1] === 'n' ? { view: 'editor', id: m[2] } : { view: 'preview', id: m[2] };
  return { view: 'library' };
}

function go(hash: string) {
  if (location.hash !== hash) location.hash = hash;
}

/** 指定したブロックが描かれるのを待って、そこまで動かし、少しの間だけ色を付ける */
function reveal(blockId: string, tries = 40) {
  const el = document.querySelector<HTMLElement>(`.page-edit [data-id="${CSS.escape(blockId)}"]`);
  if (!el) { if (tries > 0) setTimeout(() => reveal(blockId, tries - 1), 100); return; }
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  el.classList.add('just-added');
  setTimeout(() => el.classList.remove('just-added'), 2600);
}

export function App() {
  const [route, setRoute] = useState<Route>(parseHash);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [undoTo, setUndoTo] = useState<Doc | undefined>(undefined);
  // 別の端末での変更を反映するとき、編集画面を作り直すための番号
  const [epoch, setEpoch] = useState(0);
  const routeRef = useRef(route);
  routeRef.current = route;

  // 同期からの知らせ：開いているノートが別の端末で変わった・消えた・同時に変えられた
  useEffect(() => onSyncEvent((e) => {
    const r = routeRef.current;
    const openId = r.view === 'editor' || r.view === 'preview' ? r.id : null;
    if (e.type === 'remote-update' && e.id === openId) {
      void loadDoc(e.id).then((d) => {
        if (!d) return;
        setDoc(d);
        setEpoch((n) => n + 1);
        toast('別の端末での変更を反映しました');
      });
    } else if (e.type === 'remote-delete' && e.id === openId) {
      toast('このノートは別の端末で削除されました');
      go('#/');
    } else if (e.type === 'conflict') {
      toast(`「${e.title}」が2つの端末で同時に変更されたため、片方を「（別の端末の版）」として残しました`, undefined, 6000);
    } else if (e.type === 'helper-added') {
      const what = e.summary ? `「${e.summary}」を` : '';
      const note = e.missed ? '（一部、場所が見つからなかったので確かめてください）' : '';
      const show = () => {
        go(`#/n/${e.id}`);
        if (e.blockId) reveal(e.blockId);
      };
      if (openId === e.id && !e.inEditor) void loadDoc(e.id).then((d) => { if (d) { setDoc(d); setEpoch((n) => n + 1); } });
      toast(`Claude が「${e.title}」に${what}入れました${note}`, { label: '見る', run: show }, 6000);
    }
  }), []);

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
    void (async () => {
      const d = await loadDoc(route.id);
      const u = d && await getMeta<HelperUndo>('helper-undo:' + d.id);
      if (!alive) return;
      setUndoTo(d && u && u.after === d.updatedAt ? u.before : undefined);
      if (!d) { toast('ノートが見つかりませんでした'); go('#/'); return; }
      setDoc(d);
    })();
    return () => { alive = false; };
  }, [route.view === 'editor' || route.view === 'preview' ? route.view + route.id : route.view]);

  const create = async (d: Doc) => {
    await saveDoc(d);
    go(`#/n/${d.id}`);
  };

  let screen = null;
  if (route.view === 'library') {
    screen = <Library onOpen={(id) => go(`#/n/${id}`)} onNew={() => create(newDoc())} onSample={() => create(sampleDoc())} onSettings={() => go('#/settings')} />;
  } else if (route.view === 'settings') {
    screen = <Settings onBack={() => go('#/')} />;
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
      <Editor key={`${doc.id}:${epoch}`} initial={doc} undoTo={undoTo} onBack={() => go('#/')} onPreview={(d) => { setDoc(d); go(`#/p/${d.id}`); }} />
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
