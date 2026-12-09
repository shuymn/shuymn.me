---
title: "このサイトをVite + hono/jsxとCloudflare Static Assetsで作り直した"
description: "Astro・React・Tailwind CSSから移行し、フロンティアモデルによるフレームワーク選びの変化を書いた。静的ビルダーの出力設計とCloudflare Workers Static Assetsの_headers制約もまとめた。"
---

このサイトの構成を全面的に作り直した。

| 項目 | 変更前 | 変更後 |
| --- | --- | --- |
| ビルド・描画 | Astro / React | Vite 8 + hono/jsx |
| CSS | Tailwind CSS | 素のCSS |
| 配信基盤 | Cloudflare Workers | Cloudflare Workers Static Assets(assets-only) |

前の構成ではRSSフィードやPNGのOGP画像など、ブログとして欲しいものがいくつか欠けたままだった。そこに手を入れるついでに構成ごと見直した結果、フレームワークやCSSライブラリをすべて外して完全静的ファイルのみを配信する形に落ち着いた。

単なる技術スタックの入れ替えというより、やってみて一番感じたのは「フロンティアモデルの高性能化によって、フレームワークの選び方や価値そのものが変わっている」ということだ。そのあたりを含めて、今回の構成と実装上で踏んだ制約をまとめておく。

## フレームワーク選びの変化

最初に断っておくと、最初から「脱Astroをしよう」「Vite + hono/jsxで作ろう」と決めていたわけではない。要件と判断基準を渡してモデルに候補を出させ、比較して選んだ結果としてこの構成になった。

自分はフロントエンドエンジニアではない。これまでは「フレームワークのレールに乗れば、専門外で熟達していなくてもある程度どうにかなる」という恩恵を頼りにして、Gatsby、Next.js、Astroと選んできた([以前のリニューアル記事](/posts/2020-12-22-renewal)でも、フロントエンドがよくわからないからNext.jsに乗ったと書いている)。ルーティングやCSS、Markdown処理、デプロイ設定まで枠組みの規約に従えば形になるのは、専門外にとって大きな価値だった。

ただ、フロンティアモデルが高性能化した今、この前提が大きく変化している。もはや実装やテストコードを人間が手書きし続ける前提ではない。専門外であっても、判断基準さえ渡せば「フレームワークを使わない最小構成」が現実的な選択肢になり、そのまま実装から検証まで進められるようになった。

「フレームワークのバージョン追従や保守が大変だからやめる」という話でもない。移行作業自体は今のモデルならどうとでもなるし、逆に今からこのサイトをすべてAstroに戻すことだって数時間でできる。つまり、選定の可逆性が高くなったうえで、「熟達していないからとりあえずレールに乗っておく」という消極的な採用理由がなくなった、という感覚に近い。

そう見直してみると、完全静的でページ種別も5種類しかないこのサイトでは、AstroもReactもTailwind CSSもあえて使う理由がなかった。

## 素のTypeScriptと薄いビルダーの構成

フレームワークを外した結果、ビルドの中核はVite 8と`hono/jsx`の200行強のコードに収まった。

構成はシンプルで、`src/core/`と`src/design/`にドメインロジックとデザイントークンを閉じ、ViteやHono、DOMには依存しない素のTypeScriptとして分離している。`src/render.ts`がサイト全体の出力ファイルを`Map<string, string | Uint8Array>`として返し、開発サーバー(`vite.config.ts`)も本番ビルド(`scripts/build.ts`)も同じ関数を呼ぶ。

独自構文(`.astro`など)を挟まない分、普段の標準ツールチェーンがそのまま通るのも地味に心地よい。

- TypeScript 7(`tsc --noEmit`)と`oxlint --type-aware`、`oxfmt`で検証・整形を一本化できる
- `src/core/`と`src/design/`はNode.js 24の組み込み型ストリッピングと`node:test`でビルドなしにそのままテストが走る
- `dist/`に出力されたHTML・RSS・サイトマップ・`_headers`や、同じ入力から2回ビルドして全ファイルのSHA-256が一致すること(決定性)まで含めてテストで検証している

CSSは`src/design/tokens.ts`を正本にして、カスタムプロパティと`light-dark()`を使う素のCSSと、シンタックスハイライト用のShikiカスタムテーマを生成している。クライアントJSはテーマ切替とコードブロックのコピーボタンだけで、gzip圧縮後の合計サイズは1KB未満に収まっている。

本番のトップページをLighthouse(デスクトップ)で計測した結果は次のとおり。

![Lighthouse デスクトップ計測結果](https://den.shuymn.me/media/h3IvzNszoQ7LfrKdOTXs5R2tUZRVyi42l-w5pk2-ftE/full.png)

## 新しい静的ビルダーで出力しているもの

既存の`posts/YYYY-MM-DD-<slug>.md`をそのまま入力とし、ファイル名からslugと公開日を導出する。frontmatterはValibotのstrict schemaで検証し、投稿は`articles`と`notes`の2軸に分けた。RSSと`llms.txt`は`articles`のみを対象にしている。

単一の記事モデルから、HTML以外の出力もまとめて生成している。

### ページ用とフィード用の2系統Markdownレンダリング

Markdownはunified(remark / rehype)とShikiで処理しているが、HTML出力は`page`と`feed`の2系統に分けた。

Webページ向けの出力にはShikiのCSS変数(`--shiki-light` / `--shiki-dark`)やコピーボタン、見出しパーマリンクを含めている。これをそのままRSSの`content:encoded`に流すと、CSS変数を解釈しないフィードリーダーではコードブロックの配色が崩れたり、不要なUI要素が混入したりする。また、記事内の相対URLや`#fragment`リンクもフィード上では正しく解決されない。

そこで同じASTパイプラインの出口だけ分岐させ、`feed`向けでは素の`<pre><code>`を出しつつ、相対パスとフラグメントを記事のcanonical URL基準で絶対URLに解決するようにした。

### ビルド時のPNG OGP生成

OGP画像はSatoriと`@resvg/resvg-js`を使い、ビルド時に1200×630のPNGとして生成している。ビルド時に外部へフォントを取りに行かず再現性を保つため、サブセット化したNoto Sans JPとJetBrains Monoの静的TTFをリポジトリに同梱した。

日本語のタイトルをそのまま折り返すと文節の途中で不自然に切れるため、BudouXで文節単位に分割し、収まらない場合はフォントサイズを段階的に落とす。さらに、描画する文字列のコードポイントが同梱フォントの`cmap`に存在するかをビルド時に検査し、未収録のグリフ(いわゆる豆腐)が出そうな場合はビルドを落とすようにしている。

ファイル名にはPNGバイト列のSHA-256先頭8桁を含め(`/og/ja/<slug>-<hash8>.png`)、デザインやタイトルが変わったときにキャッシュ不整合が起きないようにした。

### 生Markdownと`llms.txt`の配信

各記事のURLに`.md`を付けた`/posts/<slug>.md`で生Markdownを配信し、HTML側の`<head>`には`<link rel="alternate" type="text/markdown">`を置いている。あわせて`articles`の一覧を`.md` URL付きでまとめた`/llms.txt`も同じ記事モデルから生成している。

## Cloudflare Workers Static Assetsで踏んだ制約と割り切り

配信基盤はCloudflare Workers Static Assetsのassets-only構成にした。Workerの実行コードはなく、`wrangler.jsonc`で静的アセットの配信設定を書くだけで済む。

ただ、静的アセット配信に振り切ったあとで、Cloudflare側の仕様に起因する細かい制約をいくつか踏んだ。ここはビルダー側をどれだけ単純にしても避けられない部分だった。

### `_headers`の100ルール上限

Cloudflare Workers Static Assetsでは、`_headers`に書けるルール数に100件の上限がある[^cf-headers-limit]。

最初は各記事の`.md`ファイルとOGP画像に対してファイルごとの完全一致ルールを生成していたが、記事1本あたり2ルール増える計算だと、記事が50本にも満たないうちに上限へ到達してしまう。

そのため、`.md`向けのルールはプレースホルダー構文(`/posts/:slug.md`)に1本化し、記事数が増えても`_headers`のルール数が一定のままになるよう作り直した。ビルド側でも100ルールを超えた場合は失敗するようにしている。

### `.md`と`.txt`の`charset`欠落

Cloudflareのデフォルト配信では、`.md`に対して`Content-Type: text/markdown`が返るものの`charset=utf-8`が付かず、ブラウザで日本語の`.md`を開くと文字化けする。`.txt`(`llms.txt`など)も同様だった。

そこで`_headers`で`.md`に`Content-Type: text/markdown; charset=utf-8`とHTML版を指す`Link: <https://shuymn.me/posts/:slug>; rel="canonical"`を、`.txt`には完全一致ルールで`Content-Type: text/plain; charset=utf-8`を明示した。

ここで1つトレードオフがある。Cloudflare Workers Static Assetsのプレースホルダールールは、存在しないパスの404フォールバック応答にも適用される。つまり存在しない`/posts/missing.md`への404 HTMLにも`text/markdown; charset=utf-8`と`Link`が付いてしまい、ブラウザ上では404ページのHTMLがテキストとして表示される。ただ、検索エンジンは非200応答のcanonicalリンクを無視するし、実在する日本語記事の`.md`が文字化けしないことのほうが重要なので、ここは割り切ることにした。

### ハッシュ付きアセットと404キャッシュ

コンテンツハッシュ付きのファイルには`Cache-Control: public, max-age=31536000, immutable`を付けたいが、これもワイルドカード(`/assets/*`や`/og/*`)で書いてしまうと、デプロイの反映途中やロールバック時に404応答まで1年間キャッシュされてしまうリスクがある。

そのため、種類が固定されている`/assets/*`(CSS・JS・WebPアバター)はビルド出力から定数個の完全一致ルールを生成して`immutable`を付け、記事数とともに増える`/og/*`には`immutable`を付けずデフォルトの再検証キャッシュに任せる判断にした。OGP画像は主にSNSのリンクプレビュークローラが取得するもので、ブラウザの長期キャッシュの恩恵が小さいためだ。

### CSPをあえて入れない判断

セキュリティヘッダは`X-Content-Type-Options: nosniff`と`Referrer-Policy: strict-origin-when-cross-origin`のみを設定し、`Content-Security-Policy`は入れないことにした。

自分が書く静的Markdownのみをビルドする構成で、訪問者からの入力を受け取るフォームもサーバー側の書き込み処理もない。この前提でハッシュベースの`script-src`や外部画像のリダイレクト先まで考慮した`img-src`を維持するのは運用コストに見合わないと判断した。外部入力を描画する機能やサードパーティスクリプトを追加するタイミングで再検討する方針にしている。

## おわりに

フレームワークやCSSライブラリ自体を否定したいわけではない。SSRや複雑なクライアント状態管理、複数人での開発における共通規約など、枠組みに乗る価値が大きい場面は変わらずある。

ただ、フロンティアモデルの高性能化によって、「専門外で熟達していないから、とりあえずレールに乗っておく」という選び方は以前ほど当たり前ではなくなっている。フレームワークを選ぶときの基準は「自分で書く手間を省けるか」から、「その枠組み固有の抽象やエコシステムを本当に使いたいかどうか」へ移っていると感じている。

このサイトのように要件が静的でシンプルな領域では、その基準で引き算していった結果、Vite + hono/jsxと素のCSSという薄い構成がいちばん妥当な選択だった。

[^cf-headers-limit]: Cloudflare Docs [Headers — Attach a header](https://developers.cloudflare.com/workers/static-assets/headers/#attach-a-header)
