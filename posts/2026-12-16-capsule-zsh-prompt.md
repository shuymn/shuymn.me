---
title: "Rust製のzshプロンプトcapsuleの設計と使い方"
description: "zshプロンプトcapsuleのv1.3.1について、共有デーモンからシェルごとのシングルスレッドワーカーへ刷新した理由、Starshipとの体感遅延比較、専用モジュールを持たない設計方針をまとめた。"
---

2026年3月にZennで公開した[capsuleの紹介記事](https://zenn.dev/shuymn/articles/bda1b7b51cccbf)から設計が大きく変わったため、現在のv1.3.1にあわせて内容を書き直す。

[capsule](https://github.com/shuymn/capsule)はmacOSとLinuxで動くRust製のzsh専用プロンプトである。普段使っていたStarshipはプロンプトを表示するたびにプロセスを起動し、`git status`やツール情報の取得がすべて終わるまで待つ仕組みのため、大きなリポジトリではEnterのあとに一瞬引っかかることがあった。capsuleではまずプロンプトを先に表示して重い取得処理はバックグラウンドのワーカーへ逃がし、結果が揃った時点で差し替えることでこの待ちを避けている。

旧記事の0.x系と現行のv1.3.1では、実行モデルと導入体験が大きく変わった。

| 項目 | 旧版(0.x系) | 現行版(v1.3.1) |
| --- | --- | --- |
| 実行モデル | 共有の常駐デーモン | シェルごとの専用ワーカー |
| 導入手順 | デーモン登録と`.zshrc`設定 | `.zshrc`設定のみ |
| 表示の保持 | 共有LRUキャッシュ | 直近の確定表示を保持 |

## 導入

常駐デーモンの登録は不要になり、バイナリを入れて`.zshrc`に初期化行を足すだけで動く(Nixのflakeモジュールも用意している)。設定ファイルがなくてもディレクトリ・Git・実行時間・プロンプト文字はそのまま表示される。

```sh
brew install shuymn/tap/capsule
# または
mise use -g github:shuymn/capsule
```

```zsh
eval "$(capsule init zsh)"
```

## 共有デーモンをやめてシングルスレッドワーカーにした理由

Starshipのように`precmd`のたびにプロセスを起動してすべてのモジュールを同期評価する構成では、`git status`や外部コマンドが重いリポジトリにいるとプロンプトが出るまで少し待たされる。capsuleは当初、OS上で1つの常駐デーモンを動かし、Unixソケット越しにキャッシュと非同期更新を共有する構成でこの問題に対処していた。

ただ、いったん作り終えてから出来上がった構成をフラットに見直したとき、そもそも常駐デーモンである必要がないのではないか、という結論になった。実際のコードには、launchdやsystemdのサービス管理、OSごとのソケット受け渡し、バイナリ更新時の再起動検知、複数シェル間で共有するLRUキャッシュと進行中リクエストの合流制御といった仕組みが積み上がっており、プロンプト表示そのものよりも共有デーモンを維持するためのコードが大きく膨らんでいた。

そこで共有デーモンを廃止し、対話的zshセッションごとにシングルスレッドの専用ワーカーを1つパイプで繋ぐ構成へ作り直した[^adr-session-worker]。非同期ランタイムも使わず、環境変数や設定の再読み込み、進行中タスクのキャンセルがすべて1つのシェルの中で完結し、シェルを閉じればワーカーもそのまま終了する。シェルごとに1プロセス増える代わりに、常駐サービスを管理する手間も、複数シェル間で状態を共有する複雑さもなくなった。

現在のワーカーはコマンド出力のキャッシュすら持たず、プロンプトのたびに状態を取り直す。それでも表示がちらつかないよう、ディレクトリや環境変数・設定・`.git/HEAD`が変わっていない間は前回確定した表示を保ったまま裏で再取得し、揃った時点でまとめて差し替える。逆にディレクトリ移動やブランチ切り替えがあったときは古い表示を即座に捨て、`git status`の完了を待たずに`.git/HEAD`から読んだ新しいブランチ名や環境変数の値を最初の応答でそのまま描画する設計にしている[^architecture]。

## Starshipとの体感遅延の比較

0.x系の記事で載せていたローカル計測を見直し、現在は実PTY上で対話的zshを動かしてユーザー体感の遅延を測っている[^benchmarking]。測っているのは、Enterを押してから再びキー入力を受け付けるまでの時間(入力再開まで)と、別端末でブランチを切り替えた直後に空Enterを押して新しいブランチ名が画面に出るまでの時間(新ブランチ表示まで)の2つだ。

![GitHub-hosted runnerでのStarshipとのプロンプト遅延比較](https://raw.githubusercontent.com/shuymn/capsule/v1.3.1/assets/benchmarks/prompt-latency.svg)

変更ファイルや未追跡ファイルを含む大規模なGitリポジトリで、capsuleとStarshipを既定設定のまま比べた結果(p50 / p90)は次のとおりである[^bench-v1-3]。

| Runner | ツール | 入力再開まで | 新ブランチ表示まで |
| --- | --- | --- | --- |
| ubuntu-latest | capsule (v1.3) | 1.2 / 1.4 ms | 1.5 / 1.7 ms |
| ubuntu-latest | starship 1.26.0 | 70.1 / 78.0 ms | 70.0 / 77.9 ms |
| macos-latest | capsule (v1.3) | 2.5 / 5.7 ms | 3.4 / 6.1 ms |
| macos-latest | starship 1.26.0 | 216.8 / 320.2 ms | 216.7 / 320.2 ms |

※GitHub-hosted runner上でツールを交互に計測した相対比較であり、絶対性能を示すものではない。素のzshプロンプトの入力再開までは0.4〜0.8ms程度。

リポジトリが大きくなっても入力再開までは数ミリ秒に収まっており、Enterの直後からそのまま打ち始められる。また、作業ツリー全体を走査する`git status`の完了を待たずに`.git/HEAD`からブランチ名を先に描画するため、切り替わったブランチ名が画面に出るまでの時間も数ミリ秒で済んでいる。

## 専用モジュールを持たない設定

Starshipは言語やクラウドツールごとの専用モジュールを本体に豊富に備えている。一方でcapsuleはツール専用のビルトインモジュールを持たず、環境変数・ファイル・コマンド出力を汎用的なTOML設定で組み合わせる方針にした[^extending]。設定ファイル自体をコーディングエージェントに書かせやすくなった今、専用モジュールを本体へ足し続ける利便性よりも、capsule本体をシンプルに保ちつつ自由に拡張できることを優先したためだ。

`capsule preset`で設定例を出力できるので、必要なものだけを残して`~/.config/capsule/config.toml`へ保存して使う。たとえば、2行目のコンテキスト枠にAWSプロファイルとNixシェルを置き、両方有効なときは優先度の高い一方だけを出す設定もTOMLだけで書ける。`region`は2つの環境変数を順に試し、どちらも未設定なら括弧ごと省かれる。

```toml
schema_version = 2

[[module]]
name = "aws"
when.env = ["AWS_PROFILE"]
slot = "line2"
arbitration = { group = "context", priority = 10 }
format = "{profile}[ ({region})]"
connector = "as"
style = { fg = "yellow" }

[module.values]
profile = [{ env = "AWS_PROFILE" }]
region = [{ env = "AWS_REGION" }, { env = "AWS_DEFAULT_REGION" }]

[[module]]
name = "nix_shell"
when.env = ["IN_NIX_SHELL"]
slot = "line2"
arbitration = { group = "context", priority = 20 }
format = "nix ({kind})"
connector = "in"
style = { fg = "blue" }

[module.values]
kind = [{ env = "IN_NIX_SHELL" }]
```

環境変数だけでなく、ファイルの中身や外部コマンドの実行結果から正規表現で値を取り出して組み合わせることもできる。

## 安全性と継続保守のための見直し

プロンプトは他人が作ったリポジトリのブランチ名やファイル内容、外部コマンドの出力をそのまま端末へ描画する。こうした文字列に`$()`や端末制御シーケンスが紛れ込んでいると、プロンプト展開時に意図せずコマンドが実行されたり表示が崩れたりするおそれがある。そこで実行時の信頼境界を整理し、表示するデータがzshのオプション設定にかかわらずシェルコードや端末制御として解釈されないようにしたほか、クローンしただけのリポジトリから設定や相対パスの実行ファイルを読まない設計にしている[^threat-model]。

また、旧記事を書いた時点では「コーディングエージェント100%で作ったが保守の見通しはない」と書いていた。コーディングエージェント任せで手を入れていくとコードはすぐに膨らむため、1人で継続保守できる状態へ持っていくにあたっては段階的に仕組みを削ぎ落としていった。

![capsuleのRustコード量の変遷](https://den.shuymn.me/media/sNNZ6K5DKmnnR1tUIlycIA503m0ThI661wJH_e84T60/full.png)

共有デーモンをシェルごとのワーカーへ置き換えた段階(v1.2)でもコード量は減ったが、非同期ランタイムを前提にした複数クレート構成や周辺コードがまだ1万行以上残っていた。そこでv1.3では非同期ランタイムやクレート分割ごと外して単一クレート・シングルスレッドの実装へ作り直し、再び肥大化しないよう依存クレートやコード規模の上限までテストで縛ったうえで、実PTYテストで振る舞いを検証し続ける形に整えている[^testing]。

## おわりに

capsuleは「1人で保守できる規模を保つこと」と「zsh専用に絞ること」を方針にして作り直した。共有デーモンや専用モジュール、非同期ランタイムまで削ぎ落とした結果、見通しのよい規模に収まり、普段使いのプロンプトとしても満足いく仕上がりになった。表示したい情報がシンプルで、プロンプトの応答速度を重視するzshユーザーに合えば使ってみてほしい。

[^adr-session-worker]: capsule ADR [0001: One single-threaded worker per zsh session](https://github.com/shuymn/capsule/blob/v1.3.1/docs/adr/0001-session-worker.md)
[^architecture]: capsule docs [Architecture](https://github.com/shuymn/capsule/blob/v1.3.1/docs/architecture.md)
[^benchmarking]: capsule docs [Benchmarking — User-visible prompt latency](https://github.com/shuymn/capsule/blob/v1.3.1/docs/benchmarking.md#user-visible-prompt-latency)
[^bench-v1-3]: capsule docs [Prompt latency (2026-12-15, 91a80b5)](https://github.com/shuymn/capsule/blob/v1.3.1/docs/benchmarks/2026-12-15-91a80b5.md)
[^extending]: capsule docs [Configuration semantics](https://github.com/shuymn/capsule/blob/v1.3.1/docs/extending.md)
[^threat-model]: capsule docs [Runtime boundaries](https://github.com/shuymn/capsule/blob/v1.3.1/docs/threat-model.md)
[^testing]: capsule docs [Testing](https://github.com/shuymn/capsule/blob/v1.3.1/docs/testing.md)
