# 論証暗記

論文ナビゲートテキストの「論証」を覚えるためのウェブアプリ。GitHub Pages で公開し、パスワードを知っている人だけが中身を読めます。

## しくみ

- `tools/extract.mjs` が `source/` の md から論証を抜き出す（OCR の個別修正は `tools/fixes.mjs`）。
- `tools/build.mjs` が論証データを AES-GCM で暗号化して `docs/data.bin` を作る。鍵はパスワードから PBKDF2 で作る。
- 公開されるのは `docs/` だけ。原文（`source/`）と平文 JSON（`data/`）は `.gitignore` で除外している。
- 進捗は各端末のブラウザ（localStorage）に保存される。端末間の移動は設定画面の「書き出す／読み込む」で行う。

## データを作る

```
node tools/build.mjs
```

パスワードを2回聞かれます（8文字以上）。論証の本文を直したいときは `tools/fixes.mjs` に追記して、もう一度実行します。同じパスワードなら、各端末で再入力する必要はありません。

## GitHub Pages で公開する

1. GitHub で新しいリポジトリを作る（無料プランでは Pages を使うには Public にする必要があります。中身は暗号化済みです）。
2. このフォルダで:
   ```
   git init
   git add .
   git status          # source/ と data/ が含まれていないことを確認
   git commit -m "first commit"
   git branch -M main
   git remote add origin https://github.com/<ユーザー名>/<リポジトリ名>.git
   git push -u origin main
   ```
3. リポジトリの Settings → Pages → Build and deployment で、Source を「Deploy from a branch」、Branch を `main` / `/docs` にして Save。
4. 数分後に `https://<ユーザー名>.github.io/<リポジトリ名>/` で開けます。スマホではホーム画面に追加するとアプリのように使えます。

## 使い方

- 出題形式は2つ。「題名 → 全文」は題名を見て問題提起から結論まで、「問題提起 → 本文」は問題提起を見てその下の本文を言う。
- 頭の中で（または声に出して）言ってから「次の文」で1文ずつ答え合わせする。「ヒント」で各文の書き出し（「確かに、」「しかし、」など）が見える。
- 全文を見たら「言えなかった／あやふや／言えた」で自己評価する。言えた論証は 1→3→7→14→30→60 日の間隔で「今日の復習」に戻ってくる。言えなかった論証は同じ回の中で少し後にもう一度出る。
- PC ではキーボードでも操作できる（Space: 次の文、A: 全部、H: ヒント、1/2/3: 評価、Esc: 終了）。
