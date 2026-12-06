# ez-tex かんたん数式ノート

LaTeX のコードを覚えなくても、スマホで数式入りのノートやプリントを作れる Web アプリ（PWA）です。
ボタンで数式を「見たまま」入力し、参考書のような誌面（A4／B5、1段／2段組み）で印刷・PDF 保存できます。

## できること

- **ブロックを積んで書く**：見出し（❶ 番号付き）・文章・数式・タイトル付きの枠・網掛けの枠・表・箇条書き・補足・余白／解答欄・区切り線・改ページ・段替え
- **数式はボタンで入力**：分数・ルート・累乗・極限・積分・Σ・場合分け・行列・ベクトルなどを、日本語の説明つきの画面キーボードで入力（[MathLive](https://mathlive.io/)）
  - 文章の途中にも「∑ 数式」で数式を入れられる
  - 式番号（……①）を自動で付けられる
  - 数式の中に日本語（「のとき」など）も入れられる
  - 「LaTeX」ボタンでコードを見る・直接書き換えることもできる（覚えたくなったとき用）
  - 定番の式（解の公式・二次曲線・加法定理など）と、最近使った式をワンタップで入れられる
- **文字の飾り**：太字・下線・波線、①②や※などの記号
- **印刷・PDF**：A4／B5、1段／2段、文字サイズ小・中・大、ページ上部の文字、ページ番号。
  ページ割りはアプリが行い、表や長い数式は段の幅に合わせて自動で縮小します
- **保存**：端末内に自動保存（アカウント不要）。バックアップファイルの書き出し・読み込みで機種変更にも対応
- **オフライン**：一度開けば、ネットがなくても使えます。ホーム画面に追加するとアプリのように全画面で使えます
- 元に戻す／やり直す

## 使い方

1. 公開した URL をスマホのブラウザで開く
2. ホーム画面に追加する
   - iPhone：Safari の共有ボタン →「ホーム画面に追加」
   - Android：Chrome のメニュー →「ホーム画面に追加」
3. 「サンプルを開く」で見本のノートを開くと、できることがひと通り分かります
4. 右上の「印刷」→「印刷 / PDF」で、プリンタで印刷するか、共有ボタンから「ファイルに保存」で PDF にします

> iPhone でホーム画面から開いたときに印刷画面が出ない場合は、印刷画面の「Safariで開く」から Safari で開いて印刷してください（ノートの中身はリンクに入っているので、そのまま印刷できます）。

## 公開のしかた（GitHub Pages）

`main` ブランチに push すると、GitHub Actions（`.github/workflows/deploy.yml`）がビルドして GitHub Pages に公開します。最初に一度だけ次の設定が必要です。

1. GitHub の無料プランでは、Pages を使うにはリポジトリを **Public** にする必要があります（Settings → General → Danger Zone → Change visibility）。GitHub Pro なら Private のままで構いません。
   ノートの中身は各自の端末にだけ保存されるので、リポジトリを公開してもノートは公開されません。
2. Settings → Pages → Build and deployment → Source を **GitHub Actions** にする
3. このブランチを `main` にマージする（または Actions タブから「Deploy to GitHub Pages」を手動実行）

公開先の URL は `https://<ユーザー名>.github.io/ez-tex/` です。

## 開発

```bash
npm install
npm run dev      # 開発サーバー
npm run build    # 本番ビルド（dist/）
npm run preview  # ビルド結果の確認
node scripts/make-icons.mjs   # アイコン画像の作り直し（Playwright が必要）
```

構成：Vite + Preact + TypeScript、数式表示は KaTeX、数式入力は MathLive、保存は IndexedDB（idb-keyval）、PWA は vite-plugin-pwa。

| ファイル | 役割 |
| --- | --- |
| `src/model.ts` | 文書のデータ構造（ブロックの種類） |
| `src/components/Editor.tsx`, `Blocks.tsx` | ブロック編集画面 |
| `src/components/RichText.tsx`, `src/editables.ts`, `src/rich.ts` | 文中数式・太字などを含む文章入力 |
| `src/components/MathSheet.tsx`, `src/keyboard.ts` | 数式入力シートと日本語の数式キーボード |
| `src/render.ts`, `src/paginate.ts`, `src/styles/doc.css` | 誌面の見た目とページ割り（印刷・PDF） |
| `src/storage.ts` | 端末内保存とバックアップ |
